// Who is calling from outside: an access key somebody made in the settings, or a program such as Claude or ChatGPT that
// somebody connected by signing in here (OAuth 2.1 with PKCE). Only hashes of keys are kept.
import type { Request, Response } from 'express'
import { createHash, timingSafeEqual } from 'node:crypto'
import { all, get, newId, run, tx } from '../db.ts'
import { Deny, roleIn } from '../access.ts'
import { users, wss } from '../store.ts'
import { audit, def, limit, safeFetch, secret, sha, str, type Ctx } from '../rpc.ts'
import { envFor } from '../compute.ts'
import { wsOf } from '../auth.ts'
import { Say, type Api } from './shape.ts'

export const SCOPES = ['read', 'write'] as const
const HOUR = 3600_000, DAY = 24 * HOUR
const ACCESS = HOUR, REFRESH = 90 * DAY, GRACE = 10 * 60_000

/* ---------- a call that carries a key ---------- */
export type Bad = { bad: string; status: number; text: string }
export function callerOf(req: Request, origin: string, brief: boolean): Api | Bad {
  const h = String(req.headers.authorization || '')
  const t = /^Bearer\s+(\S+)$/i.exec(h)?.[1]
  if (!t) return { bad: 'sign_in', status: 401, text: 'Send an access key in the header "Authorization: Bearer <key>".' }
  const none: Bad = { bad: 'invalid_token', status: 401, text: 'This access key is wrong, has expired, or was removed.' }
  const k = t.startsWith('dta_') ? get("SELECT token FROM app_keys WHERE hash=? AND kind='access' AND until>?", sha(t), Date.now()) : null
  const r = k ? get('SELECT * FROM tokens WHERE id=?', k.token) : t.startsWith('dtd_') ? get('SELECT * FROM tokens WHERE hash=?', sha(t)) : null
  const u = r && users.get(r.user), w = r && wss.get(r.ws)
  if (!r || !u || u.off || !w) return none
  const role = roleIn(u.id, w.id)
  if (!role || role === 'guest') return none
  if (w.settings.noApi) return { bad: 'api_off', status: 403, text: 'An administrator turned off access for other programs in this workspace.' }
  if (!r.used || Date.now() - r.used > 60_000) run('UPDATE tokens SET used=? WHERE id=?', Date.now(), r.id)
  return { uid: u.id, ip: req.ip || '', ua: String(req.headers['user-agent'] || ''), via: 'api', origin, ws: w.id, scope: r.scope === 'read' ? 'read' : 'write', key: r.id, app: r.name || 'API', env: { ...envFor(w.id, u.id) }, brief }
}
/** At most 300 calls a minute for one key, so a loop in somebody's script cannot slow the team down. */
export function pace(c: Api) { try { limit('api:' + c.key, 300, 60_000) } catch { throw new Say('slow_down', 'Too many calls. Wait a minute and go on.', 429) } }

/* ---------- programs that connect by signing in ---------- */
interface Client { id: string; name: string; uris: string[]; site?: string; logo?: string }
export const loopback = (u: URL) => u.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)
export function goodRedirect(s: any): boolean { try { const u = new URL(String(s)); return !u.hash && !u.username && (u.protocol === 'https:' || loopback(u)) } catch { return false } }
/** The address must be one the program registered. On the person's own computer the port may differ each time. */
export function sameRedirect(list: string[], uri: string): boolean {
  if (list.includes(uri)) return true
  try { const u = new URL(uri); return loopback(u) && list.some((x) => { try { const y = new URL(x); return loopback(y) && y.hostname === u.hostname && y.pathname === u.pathname && y.search === u.search } catch { return false } }) } catch { return false }
}
const web = (s: any): string | undefined => { try { const u = new URL(String(s)); return u.protocol === 'https:' ? u.href.slice(0, 500) : undefined } catch { return undefined } }
const fresh = new Map<string, number>()
/** A program is known by an id we gave it, or by an address on its own site where it describes itself. */
async function clientOf(id: string): Promise<Client | null> {
  const row = () => { const r = get('SELECT * FROM apps WHERE id=?', id); return r ? { id: r.id, name: r.name, uris: JSON.parse(r.uris), site: r.site || undefined, logo: r.logo || undefined } : null }
  if (!/^https:\/\//.test(id) && !(process.env.ALLOW_LOCAL_FETCH && /^http:\/\/127\.0\.0\.1/.test(id))) return row()
  if ((fresh.get(id) || 0) > Date.now()) { const r = row(); if (r) return r }
  const u = new URL(id)
  if (u.pathname === '/' || u.hash || u.username || id.length > 500) return null
  const r = await safeFetch(id, { hops: 0, max: 60_000, ms: 8000, headers: { accept: 'application/json' } }).catch(() => null)
  if (r?.status !== 200) return row()
  let j: any
  try { j = JSON.parse(r.body.toString('utf8')) } catch { return null }
  const uris = Array.isArray(j?.redirect_uris) ? j.redirect_uris.filter(goodRedirect).map(String).slice(0, 20) : []
  if (j?.client_id !== id || typeof j.client_name !== 'string' || !uris.length) return null
  run('INSERT INTO apps(id,name,uris,site,logo,ct) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,uris=excluded.uris,site=excluded.site,logo=excluded.logo', id, j.client_name.slice(0, 100), JSON.stringify(uris), web(j.client_uri) || u.origin, web(j.logo_uri) || null, Date.now())
  const age = +(/max-age=(\d+)/.exec(r.headers.get('cache-control') || '')?.[1] || 0) * 1000
  fresh.set(id, Date.now() + Math.min(DAY, Math.max(5 * 60_000, age)))
  if (fresh.size > 500) fresh.delete(fresh.keys().next().value!)
  return row()
}

interface Ask { client_id: string; redirect_uri: string; response_type?: string; code_challenge?: string; code_challenge_method?: string; scope?: string; state?: string; resource?: string }
const oauthBad = (error: string, text: string, status = 400) => Object.assign(new Say(error, text, status), { oauth: true })
/** Reads what a program asks for. Until the program and its address are known to match, nobody is sent anywhere. */
async function readAsk(c: Ctx, a: any): Promise<{ client: Client; q: Ask; err?: [string, string]; scope: 'read' | 'write' }> {
  const q = Object.fromEntries(['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'scope', 'state', 'resource'].map((k) => [k, typeof a[k] === 'string' ? a[k].slice(0, 4000) : undefined])) as any as Ask
  if (!q.client_id) throw new Deny('oauth_no_client', 400)
  const client = await clientOf(q.client_id)
  if (!client) throw new Deny('oauth_no_client', 400)
  if (!q.redirect_uri && client.uris.length === 1) q.redirect_uri = client.uris[0]
  if (!q.redirect_uri || !sameRedirect(client.uris, q.redirect_uri)) throw new Deny('oauth_bad_redirect', 400)
  const want = (q.scope || '').split(/\s+/).filter(Boolean)
  const err: [string, string] | undefined = q.response_type !== 'code' ? ['unsupported_response_type', 'Only "code" is supported.'] : q.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(q.code_challenge || '') ? ['invalid_request', 'PKCE with S256 is required.'] : q.resource && !ours(c.origin, q.resource) ? ['invalid_target', 'This server is ' + c.origin + '/mcp.'] : want.some((s) => ![...SCOPES, 'offline_access'].includes(s as any)) ? ['invalid_scope', 'Scopes: ' + SCOPES.join(' ')] : undefined
  return { client, q, err, scope: want.length && !want.includes('write') && want.includes('read') ? 'read' : 'write' }
}
export const ours = (origin: string, r: string) => r.replace(/\/+$/, '') === origin + '/mcp' || r.replace(/\/+$/, '') === origin
const backTo = (origin: string, uri: string, p: Record<string, string | undefined>) => { const u = new URL(uri); for (const k in p) if (p[k] != null) u.searchParams.set(k, p[k]!); u.searchParams.set('iss', origin); return u.href }

interface Code { client: string; uri: string; challenge: string; uid: string; ws: string; scope: 'read' | 'write'; name: string; until: number; token?: string }
const codes = new Map<string, Code>()
def({
  'oauth.ask': async (c, a) => {
    limit('oa:' + c.uid, 60, 10 * 60_000)
    const { client, q, err, scope } = await readAsk(c, a)
    if (err) return { to: backTo(c.origin, q.redirect_uri, { error: err[0], error_description: err[1], state: q.state }) }
    const u = new URL(q.redirect_uri)
    const me = users.get(c.uid)!
    return {
      me: { id: me.id, name: me.name, email: me.email, avatar: me.avatar, color: me.color },
      name: client.name, site: client.site ? new URL(client.site).hostname : null, logo: client.logo || null, host: u.host, local: loopback(u), known: /^https:/.test(client.id) ? new URL(client.id).hostname : null, scope,
      wss: wsOf(c.uid).filter((w) => roleIn(c.uid, w) !== 'guest').map((w) => { const x = wss.get(w)!; return { id: x.id, name: x.name, icon: x.icon, off: !!x.settings.noApi } }),
    }
  },
  'oauth.allow': async (c, a) => {
    limit('oa:' + c.uid, 60, 10 * 60_000)
    const { client, q, err, scope } = await readAsk(c, a.ask || {})
    if (err) return { to: backTo(c.origin, q.redirect_uri, { error: err[0], error_description: err[1], state: q.state }) }
    if (!a.ok) return { to: backTo(c.origin, q.redirect_uri, { error: 'access_denied', error_description: 'The person said no.', state: q.state }) }
    const ws = str(a.ws, 40), role = roleIn(c.uid, ws)
    if (!role || role === 'guest') throw new Deny('need_member')
    if (wss.get(ws)?.settings.noApi) throw new Deny('api_off')
    const code = secret(32)
    codes.set(sha(code), { client: client.id, uri: q.redirect_uri, challenge: q.code_challenge!, uid: c.uid, ws, scope: a.scope === 'read' || scope === 'read' ? 'read' : 'write', name: client.name, until: Date.now() + 5 * 60_000 })
    for (const [k, v] of codes) if (v.until < Date.now() - HOUR) codes.delete(k)
    return { to: backTo(c.origin, q.redirect_uri, { code, state: q.state }) }
  },
  'app.list': (c, a) => all('SELECT t.id,t.name,t.scope,t.ct,t.used,t.client,p.site,p.logo FROM tokens t LEFT JOIN apps p ON p.id=t.client WHERE t.user=? AND t.ws=? AND t.client IS NOT NULL ORDER BY t.ct DESC', c.uid, a.ws).map((x) => ({ ...x, client: undefined, site: x.site ? new URL(x.site).hostname : null })),
  'app.drop': (c, a) => { const t = get('SELECT * FROM tokens WHERE id=? AND user=? AND client IS NOT NULL', str(a.id, 40), c.uid); if (t) { cut(t.id); audit(c, t.ws, 'app.drop', null, { name: t.name }) } return { ok: true } },
})
/** Ends a connection: none of its keys work after this. */
function cut(token: string) { tx(() => { run('DELETE FROM app_keys WHERE token=?', token); run('DELETE FROM tokens WHERE id=? AND client IS NOT NULL', token) }) }
function issue(token: string, scope: string) {
  const access = 'dta_' + secret(32), refresh = 'dtr_' + secret(32), now = Date.now()
  run("INSERT INTO app_keys(hash,token,kind,until,ct) VALUES(?,?,'access',?,?)", sha(access), token, now + ACCESS, now)
  run("INSERT INTO app_keys(hash,token,kind,until,ct) VALUES(?,?,'refresh',?,?)", sha(refresh), token, now + REFRESH, now)
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS / 1000, refresh_token: refresh, scope: scope === 'read' ? 'read' : 'read write' }
}
const eq = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) }
function exchange(origin: string, ip: string, b: any): any {
  const client = String(b.client_id || '')
  if (b.resource && !ours(origin, String(b.resource))) throw oauthBad('invalid_target', 'This server is ' + origin + '/mcp.')
  if (b.grant_type === 'authorization_code') {
    const v = codes.get(sha(String(b.code || '')))
    if (!v || v.until < Date.now()) throw oauthBad('invalid_grant', 'The code is wrong or has expired.')
    // A code that comes back a second time may have been stolen: what the first one opened is closed.
    if (v.token) { cut(v.token); codes.delete(sha(String(b.code))); throw oauthBad('invalid_grant', 'The code was used before.') }
    if (v.client !== client || (b.redirect_uri ? b.redirect_uri !== v.uri : false)) throw oauthBad('invalid_grant', 'The code belongs to another program or address.')
    if (!/^[\w.~-]{43,128}$/.test(String(b.code_verifier || '')) || !eq(createHash('sha256').update(String(b.code_verifier)).digest('base64url'), v.challenge)) throw oauthBad('invalid_grant', 'The code verifier does not match.')
    const role = roleIn(v.uid, v.ws)
    if (!role || role === 'guest' || users.get(v.uid)?.off) throw oauthBad('invalid_grant', 'This account is no longer in the workspace.')
    const id = newId(), now = Date.now()
    v.token = id
    return tx(() => {
      run('INSERT INTO tokens(id,user,ws,name,scope,ct,used,client) VALUES(?,?,?,?,?,?,?,?)', id, v.uid, v.ws, v.name, v.scope, now, now, client)
      run('UPDATE apps SET used=? WHERE id=?', now, client)
      audit({ uid: v.uid, ip }, v.ws, 'app.new', null, { name: v.name, scope: v.scope })
      return issue(id, v.scope)
    })
  }
  if (b.grant_type === 'refresh_token') {
    const h = sha(String(b.refresh_token || '')), k = get("SELECT * FROM app_keys WHERE hash=? AND kind='refresh'", h), now = Date.now()
    const t = k && get('SELECT * FROM tokens WHERE id=?', k.token)
    if (!k || !t || k.until < now) throw oauthBad('invalid_grant', 'The refresh token is wrong or has expired.')
    if (client && client !== t.client) throw oauthBad('invalid_grant', 'The refresh token belongs to another program.')
    // The same key twice within minutes is a lost answer; later it is somebody else's copy.
    if (k.spent && now - k.spent > GRACE) { cut(t.id); audit({ uid: t.user, ip }, t.ws, 'app.cut', null, { name: t.name }); throw oauthBad('invalid_grant', 'The refresh token was used before.') }
    return tx(() => {
      if (!k.spent) run('UPDATE app_keys SET spent=? WHERE hash=?', now, h)
      run('DELETE FROM app_keys WHERE token=? AND until<?', t.id, now)
      return issue(t.id, t.scope)
    })
  }
  throw oauthBad('unsupported_grant_type', 'Use authorization_code or refresh_token.')
}
/** Keys that ran out, and programs that registered and never came back. */
export function sweep() {
  const now = Date.now()
  tx(() => {
    run('DELETE FROM app_keys WHERE until<?', now - DAY)
    run("DELETE FROM app_keys WHERE spent IS NOT NULL AND spent<?", now - 30 * DAY)
    run('DELETE FROM tokens WHERE client IS NOT NULL AND ct<? AND NOT EXISTS(SELECT 1 FROM app_keys k WHERE k.token=tokens.id)', now - DAY)
    run('DELETE FROM apps WHERE used IS NULL AND ct<?', now - 2 * DAY)
  })
}

/* ---------- the addresses programs look for ---------- */
export function oauthRoutes(app: any, originOf: (r: any) => string, body: any) {
  const open = (_q: Request, res: Response, next: () => void) => { res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type, mcp-protocol-version'); res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS'); next() }
  const pre = (_q: Request, res: Response) => { res.setHeader('Access-Control-Max-Age', '86400'); res.status(204).end() }
  const doc = (res: Response, j: any) => { res.setHeader('Cache-Control', 'public, max-age=3600'); res.json(j) }
  const RES = /^\/\.well-known\/oauth-protected-resource(\/mcp\/?)?$/, AS = /^\/\.well-known\/oauth-authorization-server(\/mcp\/?)?$/
  for (const p of [RES, AS, '/oauth/register', '/oauth/token', '/oauth/revoke']) app.options(p, open, pre)
  app.get(RES, open, (req: Request, res: Response) => { const o = originOf(req); doc(res, { resource: o + (/\/mcp\/$/.test(req.path) ? '/mcp/' : '/mcp'), authorization_servers: [o], scopes_supported: [...SCOPES], bearer_methods_supported: ['header'], resource_name: 'DigiTell Docs' }) })
  app.get(AS, open, (req: Request, res: Response) => {
    const o = originOf(req)
    doc(res, {
      issuer: o, authorization_endpoint: o + '/oauth/authorize', token_endpoint: o + '/oauth/token', registration_endpoint: o + '/oauth/register', revocation_endpoint: o + '/oauth/revoke',
      response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [...SCOPES, 'offline_access'], client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
    })
  })
  const answer = (f: (req: Request) => any, status = 200) => async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store')
    try { res.status(status).json(await f(req)) } catch (e: any) {
      if (!(e instanceof Deny)) console.error('oauth', e)
      const known = (e as any).oauth, slow = e.code === 'slow_down'
      if (slow) res.setHeader('Retry-After', '60')
      res.status(known ? e.status : slow ? 429 : 500).json({ error: known ? e.code : slow ? 'temporarily_unavailable' : 'server_error', error_description: e.text || 'Try again later.' })
    }
  }
  app.post('/oauth/register', open, body, answer((req) => {
    limit('oreg:' + req.ip, 30, HOUR)
    const b = req.body || {}
    const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.map(String) : []
    if (!uris.length || uris.length > 20 || !uris.every((u: string) => u.length < 1000 && goodRedirect(u))) throw oauthBad('invalid_redirect_uri', 'redirect_uris needs https addresses, or http://localhost.')
    const id = 'app_' + newId(20), now = Date.now(), name = String(b.client_name || new URL(uris[0]).hostname).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 100)
    run('INSERT INTO apps(id,name,uris,site,logo,ct) VALUES(?,?,?,?,?,?)', id, name, JSON.stringify(uris), web(b.client_uri) || null, web(b.logo_uri) || null, now)
    return { client_id: id, client_id_issued_at: Math.floor(now / 1000), client_name: name, redirect_uris: uris, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }
  }, 201))
  app.post('/oauth/token', open, body, answer((req) => { limit('otok:' + req.ip, 300, 10 * 60_000); return exchange(originOf(req), req.ip || '', req.body || {}) }))
  app.post('/oauth/revoke', open, body, answer((req) => {
    limit('otok:' + req.ip, 300, 10 * 60_000)
    const k = get('SELECT token FROM app_keys WHERE hash=?', sha(String(req.body?.token || '')))
    if (k) cut(k.token)
    return {}
  }))
}
