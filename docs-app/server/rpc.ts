// The list of things the browser can ask for, and small checks on what it sends.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { lookup } from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { isIP, type LookupFunction } from 'node:net'
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib'
import { run } from './db.ts'
import { Deny } from './access.ts'

export interface Ctx { uid: string; ip: string; ua: string; /** An agent is somewhere behind this change, so it starts no agent: two of them could keep each other busy for ever. */ bot?: boolean; /** The sign-in the call came with. */ sid?: string; /** Set when the call comes from the public API, an automation, a public form or the outside source of a table. */ via?: 'api' | 'auto' | 'form' | 'feed'; /** With "feed": the person who connected the source, whom its columns filled by the assistant work for. */ host?: string; /** The program that asked, such as Claude, for the activity log. */ app?: string; origin: string; /** A mark for someone reading a published page, new every day. */ visitor?: string }
export const methods: Record<string, (c: Ctx, a: any) => any> = {}
export const def = (m: Record<string, (c: Ctx, a: any) => any>) => { Object.assign(methods, m) }

export const bad = (code: string): never => { throw new Deny(code, 400) }
export const str = (v: any, max = 2000, name = 'text'): string => { if (typeof v !== 'string') return bad('need_' + name); if (v.length > max) return bad('too_long'); return v }
export const optStr = (v: any, max = 2000): string | null => (v == null || v === '' ? null : str(v, max))
export const oneOf = <T extends string>(v: any, list: readonly T[], d?: T): T => (list.includes(v) ? v : d !== undefined ? d : bad('bad_value'))
export const obj = (v: any, max = 200000): any => { if (!v || typeof v !== 'object') return bad('need_object'); if (JSON.stringify(v).length > max) return bad('too_long'); return v }
export const arr = (v: any, max = 1000): any[] => { if (!Array.isArray(v)) return bad('need_list'); if (v.length > max) return bad('too_many'); return v }
export const email = (v: any): string => { const s = str(v, 200, 'email').trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return bad('bad_email'); return s }

export function audit(c: { uid: string | null; ip?: string; app?: string }, ws: string | null, kind: string, page: string | null = null, data: any = null) {
  run('INSERT INTO audit(ws,user,kind,page,data,ip,ct,via) VALUES(?,?,?,?,?,?,?,?)', ws, c.uid, kind, page, data == null ? null : JSON.stringify(data), c.ip || null, Date.now(), c.app || null)
}

/* ---------- passwords and secrets ---------- */
const scrypt = promisify(scryptCb) as (p: string, s: Buffer, n: number) => Promise<Buffer>
export async function hashPass(p: string): Promise<string> { const s = randomBytes(16); return `scrypt$${s.toString('base64')}$${(await scrypt(p, s, 64)).toString('base64')}` }
export async function checkPass(p: string, h: string | null): Promise<boolean> {
  const [k, s, d] = (h || '').split('$')
  if (k !== 'scrypt' || !s || !d) return false
  const want = Buffer.from(d, 'base64')
  const got = await scrypt(p, Buffer.from(s, 'base64'), want.length)
  return timingSafeEqual(want, got)
}
export const sha = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex')
export const secret = (n = 32) => randomBytes(n).toString('base64url')

/* ---------- slowing down guesses ---------- */
const hits = new Map<string, number[]>()
export function limit(key: string, max: number, ms: number) {
  const now = Date.now()
  const a = (hits.get(key) || []).filter((t) => now - t < ms)
  if (a.length >= max) throw new Deny('slow_down', 429)
  a.push(now)
  hits.set(key, a)
  if (hits.size > 20000) for (const [k, v] of hits) if (now - v[v.length - 1] > 3600000) hits.delete(k)
}
export const unlimit = (key: string) => hits.delete(key)

/* ---------- calling other addresses safely ---------- */
/** The eight parts of an IPv6 address, however short it is written. */
function parts6(ip: string): number[] {
  const s = ip.replace(/%.*$/, '').replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_m, a, b, c, d) => ((+a << 8) | +b).toString(16) + ':' + ((+c << 8) | +d).toString(16))
  const [h, t] = s.split('::'), first = h ? h.split(':') : [], last = t ? t.split(':') : []
  return (t === undefined ? first : [...first, ...Array(8 - first.length - last.length).fill('0'), ...last]).map((x) => parseInt(x, 16))
}
/** Whether an address belongs to our own network, or is anything but an ordinary public one. */
export function privateIp(ip: string): boolean {
  if (isIP(ip) === 6) {
    const g = parts6(ip)
    // An IPv4 address written as IPv6 is judged as what it is.
    if (g[5] === 0xffff && g.slice(0, 5).every((x) => !x)) return privateIp([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join('.'))
    // Public ones start with 2 or 3, except for tunnels that end at an IPv4 address.
    return (g[0] & 0xe000) !== 0x2000 || g[0] === 0x2002 || (g[0] === 0x2001 && g[1] < 0x200)
  }
  if (!isIP(ip)) return true
  const [a, b] = ip.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19))
}
/** Looks a name up and refuses it when it leads into our own network. The connection then goes to the very address that was checked. */
const outside: LookupFunction = (host, opts, done) => {
  lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return done(err, '', 4)
    if (!list.length || list.some((x) => privateIp(x.address))) return done(Object.assign(new Error('blocked_address'), { code: 'blocked_address' }), '', 4)
    if (opts.all) (done as any)(null, list); else done(null, list[0].address, list[0].family)
  })
}
/** The address behind a name, or a refusal when it is one of ours. */
export const outerIp = (host: string) => new Promise<string>((ok, no) => { if (process.env.ALLOW_LOCAL_FETCH) return ok(host); outside(host.replace(/^\[|\]$/g, ''), { all: false }, (e, a) => (e ? no(new Deny((e as any).code === 'blocked_address' ? 'blocked_address' : 'no_such_address', 400)) : ok(String(a)))) })
type Got = { status: number; headers: Headers; body: Buffer; url: string }
function once(u: URL, o: { method?: string; headers: Record<string, string>; body?: any; max: number; hard: boolean; ms: number }, safe: boolean): Promise<Got> {
  return new Promise((ok, no) => {
    const r = (u.protocol === 'https:' ? https : http).request(u, { method: o.method || 'GET', headers: { 'accept-encoding': 'gzip, br', ...o.headers }, signal: AbortSignal.timeout(o.ms), ...(safe ? { lookup: outside } : {}) }, (res) => {
      const headers = new Headers()
      for (const [k, v] of Object.entries(res.headers)) if (v != null) for (const x of [v].flat()) headers.append(k, x)
      const chunks: Buffer[] = []
      let n = 0
      const end = () => {
        let body = Buffer.concat(chunks)
        const how = headers.get('content-encoding') || ''
        const cap = { maxOutputLength: o.max * 4 }
        try { if (body.length) body = /gzip/.test(how) ? gunzipSync(body, cap) : /br/.test(how) ? brotliDecompressSync(body, cap) : /deflate/.test(how) ? inflateSync(body, cap) : body } catch (e) { if (o.hard) return no(e) }
        ok({ status: res.statusCode || 0, headers, body, url: u.href })
      }
      res.on('data', (c: Buffer) => { n += c.length; if (n > o.max) { if (o.hard) { res.destroy(); no(new Deny('too_big', 400)) } else { res.destroy(); end() } return } chunks.push(c) })
      res.on('end', end)
      res.on('error', no)
    })
    r.on('error', (e: any) => no(e.code === 'blocked_address' ? new Deny('blocked_address', 400) : e.code === 'ENOTFOUND' ? new Deny('no_such_address', 400) : e))
    r.end(o.body == null ? undefined : typeof o.body === 'string' || Buffer.isBuffer(o.body) ? o.body : String(o.body))
  })
}
/** Fetch for addresses people type in. Refuses our own network, follows few redirects, and stops at a size. */
export async function safeFetch(url: string, o: { method?: string; headers?: Record<string, string>; body?: any; max?: number; ms?: number; hops?: number } = {}): Promise<Got> {
  let u = new URL(url)
  const free = !!process.env.ALLOW_LOCAL_FETCH
  for (let hop = 0; ; hop++) {
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return bad('bad_url')
    const host = u.hostname.replace(/^\[|\]$/g, '')
    if (!free && ((isIP(host) && privateIp(host)) || /^localhost$|\.local$|\.internal$/i.test(host))) return bad('blocked_address')
    const headers = { 'user-agent': 'Mozilla/5.0 (compatible; DocsBot/1.0)', ...o.headers }
    let r: Got
    if (process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY && !free) {
      // Behind an outgoing proxy, names may only resolve there; the proxy then decides.
      const f = await fetch(u, { method: o.method || 'GET', headers, body: o.body, redirect: 'manual', signal: AbortSignal.timeout(o.ms || 15000) })
      const body = Buffer.from(await f.arrayBuffer())
      if (o.max && body.length > o.max) return bad('too_big')
      r = { status: f.status, headers: f.headers, body, url: u.href }
    } else r = await once(u, { method: o.method, headers, body: o.body, max: o.max || 5e6, hard: !!o.max, ms: o.ms || 15000 }, !free)
    if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.get('location') && hop < (o.hops ?? 5)) {
      const to = new URL(r.headers.get('location')!, u)
      // Keys are meant for the address they were given for, not for wherever it points to, whatever header they travel in.
      if (to.host !== u.host) o = { ...o, headers: Object.fromEntries(Object.entries(o.headers || {}).filter(([k]) => /^(accept|accept-language|content-type|user-agent)$/i.test(k))) }
      u = to
      continue
    }
    return r
  }
}
