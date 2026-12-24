// Signing in: with a password kept here, with the company's Project Management login, by invitation, or through single sign-on.
import type { Request, Response } from 'express'
import { all, get, kvGet, kvSet, newId, run } from './db.ts'
import { Deny } from './access.ts'
import { audit, bad, checkPass, def, email, hashPass, limit, secret, sha, str, unlimit, type Ctx } from './rpc.ts'
import { roles, saveSpace, saveUser, saveWs, setRole, spaces, users, wss, type Role, type URec, type Ws } from './store.ts'

const COOKIE = 'dtd'
const DAYS = 60
const PALETTE = ['#d9572b', '#5b8def', '#3f9d6d', '#a06cd5', '#e0a526', '#d0587e', '#3a9fb0', '#8a6d52', '#5f6f86', '#c2604a']
const admins = () => (process.env.ADMIN_EMAILS || '').toLowerCase().split(/[,\s]+/).filter(Boolean)

export const byEmail = (e: string) => { for (const u of users.values()) if (u.email === e) return u; return undefined }
export function newUser(name: string, mail: string, pass: string | null = null): URec {
  const u: URec = { id: newId(12), name: name.trim() || mail.split('@')[0], email: mail, avatar: null, color: PALETTE[users.size % PALETTE.length], pass, prefs: {}, ct: Date.now(), seen: null, off: 0 }
  saveUser(u)
  return u
}
export function newWs(name: string, owner: string, o: { lang?: string } = {}): Ws {
  const w: Ws = { id: newId(12), name, icon: null, settings: { lang: o.lang || 'ar' }, ct: Date.now() }
  saveWs(w)
  setRole(w.id, owner, 'owner')
  saveSpace({ id: newId(12), ws: w.id, name: o.lang === 'en' ? 'General' : 'عام', icon: { t: 'icon', v: 'home', c: 'orange' }, descr: '', kind: 'open', pos: 'a0', arch: null, ct: Date.now(), settings: { def: true, member: 'full', ws: 'full' }, members: [{ k: 'user', id: owner, role: 'owner' }] })
  return w
}
/** Joins a workspace and the teamspaces everyone gets. */
export function join(ws: string, uid: string, role: Role) {
  setRole(ws, uid, role)
  if (role !== 'guest') for (const s of spaces.values()) if (s.ws === ws && s.settings.def && !s.members.some((m) => m.k === 'user' && m.id === uid)) { s.members.push({ k: 'user', id: uid, role: 'member' }); saveSpace(s) }
}
export const wsOf = (uid: string): string[] => [...roles].filter(([, r]) => r.has(uid)).map(([w]) => w)

function startSession(uid: string, req: Request, res: Response) {
  const t = secret()
  run('INSERT INTO sessions(id,user,ct,seen,ua,ip) VALUES(?,?,?,?,?,?)', sha(t), uid, Date.now(), Date.now(), String(req.headers['user-agent'] || '').slice(0, 300), req.ip)
  res.cookie(COOKIE, t, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: DAYS * 864e5, path: '/' })
}
export function cookieOf(h: string | undefined, name = COOKIE): string | null { const m = new RegExp('(?:^|;\\s*)' + name + '=([^;]+)').exec(h || ''); return m ? decodeURIComponent(m[1]) : null }
const seenAt = new Map<string, number>()
export function who(cookie: string | undefined): { uid: string; sid: string } | null {
  const t = cookieOf(cookie)
  if (!t) return null
  const id = sha(t)
  const s = get('SELECT user,seen FROM sessions WHERE id=?', id)
  if (!s || Date.now() - s.seen > DAYS * 864e5) return null
  const u = users.get(s.user)
  if (!u || u.off) return null
  if (Date.now() - (seenAt.get(id) || 0) > 300000) { seenAt.set(id, Date.now()); run('UPDATE sessions SET seen=? WHERE id=?', Date.now(), id); u.seen = Date.now(); run('UPDATE users SET seen=? WHERE id=?', u.seen, u.id) }
  return { uid: s.user, sid: id }
}

/** The company's Project Management app says whether an email and password are right: a redirect with its own cookie means yes. */
async function checkPM(mail: string, pass: string): Promise<boolean> {
  const url = process.env.PM_LOGIN_URL
  if (!url) return false
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email: mail, password: pass }), redirect: 'manual', signal: AbortSignal.timeout(8000) })
    return r.status >= 300 && r.status < 400 && (r.headers.getSetCookie?.() || []).some((c) => /(^|\s)sid=[^;]/.test(c))
  } catch { return false }
}
const mainWs = () => [...wss.values()].sort((a, b) => a.ct - b.ct)[0]

export async function login(req: Request, res: Response) {
  const mail = email(req.body?.email), pass = str(req.body?.password, 500, 'password')
  limit('ip:' + req.ip, 40, 15 * 60000)
  limit('in:' + mail, 10, 15 * 60000)
  let u = byEmail(mail)
  let ok = !!u?.pass && (await checkPass(pass, u.pass))
  if (!ok && (!u || !u.pass)) {
    ok = await checkPM(mail, pass)
    if (ok && !u) {
      u = newUser(mail.split('@')[0].split(/[._-]/).map((x) => x[0]?.toUpperCase() + x.slice(1)).join(' '), mail)
      const w = mainWs()
      const boss = admins().includes(mail)
      if (w) join(w.id, u.id, boss ? 'owner' : 'member'); else if (boss) newWs('DigiTell', u.id)
      audit({ uid: u.id, ip: req.ip }, w?.id || null, 'user.new', null, { by: 'pm' })
    }
  }
  if (!ok || !u || u.off) { audit({ uid: u?.id || null, ip: req.ip }, null, 'login.bad', null, { mail }); throw new Deny('wrong_login', 401) }
  unlimit('in:' + mail)
  startSession(u.id, req, res)
  audit({ uid: u.id, ip: req.ip }, wsOf(u.id)[0] || null, 'login')
  return { ok: true }
}
/** The very first account. On a server it needs the code printed in the log, so a stranger cannot claim the app. */
export function setupCode(): string | null {
  if (users.size) return null
  let c = process.env.SETUP_CODE || kvGet('setup')
  if (!c) { c = newId(8); kvSet('setup', c) }
  return c
}
export async function setup(req: Request, res: Response) {
  limit('setup:' + req.ip, 10, 15 * 60000)
  if (users.size) throw new Deny('already_set_up')
  if (process.env.NODE_ENV === 'production' && req.body?.code !== setupCode()) throw new Deny('wrong_code')
  const mail = email(req.body?.email), pass = str(req.body?.password, 500, 'password')
  if (pass.length < 8) bad('short_password')
  const u = newUser(str(req.body?.name, 100, 'name'), mail, await hashPass(pass))
  newWs(String(req.body?.ws || 'DigiTell').slice(0, 80), u.id, { lang: req.body?.lang })
  kvSet('setup', null)
  startSession(u.id, req, res)
  return { ok: true }
}
export function invite(token: string) {
  const i = get('SELECT * FROM invites WHERE id=?', sha(token))
  return i && !(i.until && i.until < Date.now()) && !(i.used && i.email) ? i : null
}
export async function accept(req: Request, res: Response) {
  limit('join:' + req.ip, 20, 15 * 60000)
  const i = invite(str(req.body?.token, 100, 'token'))
  if (!i) throw new Deny('bad_invite', 404)
  const me = who(req.headers.cookie)
  let u = me ? users.get(me.uid)! : null
  if (!u) {
    const mail = i.email || email(req.body?.email)
    const pass = str(req.body?.password, 500, 'password')
    u = byEmail(mail) || null
    if (u) { if (!(await checkPass(pass, u.pass)) && !(await checkPM(mail, pass))) throw new Deny('wrong_login', 401) } else {
      if (pass.length < 8) bad('short_password')
      const dom = wss.get(i.ws)?.settings.domains
      if (!i.email && i.role !== 'guest' && dom?.length && !dom.includes(mail.split('@')[1])) throw new Deny('wrong_domain')
      u = newUser(str(req.body?.name, 100, 'name'), mail, await hashPass(pass))
    }
    startSession(u.id, req, res)
  }
  const had = roles.get(i.ws)?.get(u.id)
  if (!had || (had === 'guest' && i.role !== 'guest')) join(i.ws, u.id, i.role)
  if (i.page) { const { setGrant } = await import('./store.ts'); setGrant({ page: i.page, kind: 'user', sid: u.id, level: i.level || 'view', until: null }, i.by) }
  run('UPDATE invites SET used=? WHERE id=?', Date.now(), i.id)
  audit({ uid: u.id, ip: req.ip }, i.ws, 'member.join', i.page, { role: i.role })
  return { ok: true, ws: i.ws, page: i.page }
}
export function logout(req: Request, res: Response) {
  const w = who(req.headers.cookie)
  if (w) run('DELETE FROM sessions WHERE id=?', w.sid)
  res.clearCookie(COOKIE, { path: '/' })
  return { ok: true }
}

/* ---------- single sign-on (OpenID Connect: Google, Microsoft Entra, Okta…) ---------- */
const flows = new Map<string, { ws: string; at: number; nonce: string; back: string }>()
const ssoWs = () => [...wss.values()].find((w) => w.settings.sso?.on && w.settings.sso.issuer && w.settings.sso.id)
export const ssoOn = () => !!ssoWs()
const discover = async (iss: string) => { const r = await fetch(iss.replace(/\/$/, '') + '/.well-known/openid-configuration', { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Deny('sso_failed', 502); return r.json() as any }
export async function ssoStart(req: Request, res: Response, origin: string) {
  const w = ssoWs()
  if (!w) throw new Deny('no_sso', 404)
  const c = await discover(w.settings.sso!.issuer!)
  const state = secret(), nonce = secret()
  for (const [k, v] of flows) if (Date.now() - v.at > 600000) flows.delete(k)
  flows.set(state, { ws: w.id, at: Date.now(), nonce, back: String(req.query.back || '/') })
  res.cookie('dtsso', state, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 600000 })
  const q = new URLSearchParams({ client_id: w.settings.sso!.id!, response_type: 'code', scope: 'openid email profile', redirect_uri: origin + '/api/sso/back', state, nonce })
  res.redirect(c.authorization_endpoint + '?' + q)
}
export async function ssoBack(req: Request, res: Response, origin: string) {
  const state = String(req.query.state || '')
  const f = flows.get(state)
  flows.delete(state)
  if (!f || cookieOf(req.headers.cookie, 'dtsso') !== state || Date.now() - f.at > 600000) throw new Deny('sso_failed', 400)
  const w = wss.get(f.ws)!
  const s = w.settings.sso!
  const c = await discover(s.issuer!)
  const r = await fetch(c.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: String(req.query.code || ''), redirect_uri: origin + '/api/sso/back', client_id: s.id!, client_secret: s.secret || '' }), signal: AbortSignal.timeout(10000) })
  const t: any = await r.json().catch(() => ({}))
  if (!r.ok || !t.access_token) throw new Deny('sso_failed', 502)
  // The answer came straight from the provider over TLS, so its user info endpoint is the source for who this is.
  const i: any = await (await fetch(c.userinfo_endpoint, { headers: { authorization: 'Bearer ' + t.access_token }, signal: AbortSignal.timeout(10000) })).json()
  if (!i.email || i.email_verified === false) throw new Deny('sso_no_email')
  const mail = String(i.email).toLowerCase()
  let u = byEmail(mail)
  if (!u) {
    const dom = w.settings.domains
    if (!dom?.includes(mail.split('@')[1])) throw new Deny('wrong_domain')
    u = newUser(i.name || mail.split('@')[0], mail)
  }
  if (u.off) throw new Deny('wrong_login', 401)
  if (!roles.get(w.id)?.has(u.id)) join(w.id, u.id, 'member')
  startSession(u.id, req, res)
  audit({ uid: u.id, ip: req.ip }, w.id, 'login', null, { by: 'sso' })
  res.redirect(f.back.startsWith('/') && !f.back.startsWith('//') ? f.back : '/')
}

/** A person's own settings, without the key to their tasks. */
export const prefsOut = (u: URec) => { const { tasksKey, ...p } = u.prefs || {}; return { ...p, tasks: !!tasksKey } }
export const userOut = (u: URec) => ({ id: u.id, name: u.name, email: u.email, avatar: u.avatar, color: u.color, ...(u.off ? { off: 1 } : {}) })
def({
  'me.set': (c: Ctx, a) => {
    const u = users.get(c.uid)!
    if (a.name != null) u.name = str(a.name, 100, 'name').trim() || u.name
    if (a.avatar !== undefined) u.avatar = a.avatar == null ? null : /^\/f\/[\w-]+/.test(a.avatar) ? a.avatar : bad('bad_value')
    if (a.color) u.color = /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : u.color
    if (a.prefs) { const { tasksKey: _k, tasks: _t, ...p } = a.prefs; u.prefs = { ...u.prefs, ...p }; if (JSON.stringify(u.prefs).length > 60000) bad('too_long') }
    saveUser(u)
    return { me: { ...userOut(u), prefs: prefsOut(u), hasPass: !!u.pass } }
  },
  'me.password': async (c, a) => {
    const u = users.get(c.uid)!
    limit('pw:' + u.id, 10, 15 * 60000)
    if (u.pass && !(await checkPass(String(a.old || ''), u.pass))) throw new Deny('wrong_password')
    const p = str(a.password, 500, 'password')
    if (p.length < 8) bad('short_password')
    u.pass = await hashPass(p)
    saveUser(u)
    audit(c, null, 'password')
    return { ok: true }
  },
  'me.sessions': (c) => all('SELECT id,ct,seen,ua,ip FROM sessions WHERE user=? ORDER BY seen DESC', c.uid).map((s) => ({ ...s, id: s.id.slice(0, 16) })),
  'me.signout': (c, a) => { run(a.id ? 'DELETE FROM sessions WHERE user=? AND substr(id,1,16)=?' : 'DELETE FROM sessions WHERE user=? AND substr(id,1,16)<>?', c.uid, a.id || a.keep || ''); return { ok: true } },
})
