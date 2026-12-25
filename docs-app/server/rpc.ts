// The list of things the browser can ask for, and small checks on what it sends.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { run } from './db.ts'
import { Deny } from './access.ts'

export interface Ctx { uid: string; ip: string; ua: string; /** Set when the call comes from the public API, an automation or a public form. */ via?: 'api' | 'auto' | 'form'; origin: string; /** A mark for someone reading a published page, new every day. */ visitor?: string }
export const methods: Record<string, (c: Ctx, a: any) => any> = {}
export const def = (m: Record<string, (c: Ctx, a: any) => any>) => { Object.assign(methods, m) }

export const bad = (code: string): never => { throw new Deny(code, 400) }
export const str = (v: any, max = 2000, name = 'text'): string => { if (typeof v !== 'string') return bad('need_' + name); if (v.length > max) return bad('too_long'); return v }
export const optStr = (v: any, max = 2000): string | null => (v == null || v === '' ? null : str(v, max))
export const oneOf = <T extends string>(v: any, list: readonly T[], d?: T): T => (list.includes(v) ? v : d !== undefined ? d : bad('bad_value'))
export const obj = (v: any, max = 200000): any => { if (!v || typeof v !== 'object') return bad('need_object'); if (JSON.stringify(v).length > max) return bad('too_long'); return v }
export const arr = (v: any, max = 1000): any[] => { if (!Array.isArray(v)) return bad('need_list'); if (v.length > max) return bad('too_many'); return v }
export const email = (v: any): string => { const s = str(v, 200, 'email').trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return bad('bad_email'); return s }

export function audit(c: { uid: string | null; ip?: string }, ws: string | null, kind: string, page: string | null = null, data: any = null) {
  run('INSERT INTO audit(ws,user,kind,page,data,ip,ct) VALUES(?,?,?,?,?,?,?)', ws, c.uid, kind, page, data == null ? null : JSON.stringify(data), c.ip || null, Date.now())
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
export function privateIp(ip: string): boolean {
  if (ip.startsWith('::ffff:')) ip = ip.slice(7)
  if (isIP(ip) === 6) { const l = ip.toLowerCase(); return l === '::1' || l === '::' || /^f[cd]/.test(l) || /^fe[89ab]/.test(l) || l.startsWith('64:ff9b') || l.startsWith('2002:') }
  const [a, b] = ip.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19))
}
/** Fetch for addresses people type in. Refuses our own network, follows few redirects, and stops at a size. */
export async function safeFetch(url: string, o: { method?: string; headers?: Record<string, string>; body?: any; max?: number; ms?: number; hops?: number } = {}): Promise<{ status: number; headers: Headers; body: Buffer; url: string }> {
  let u = new URL(url)
  for (let hop = 0; ; hop++) {
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return bad('bad_url')
    const host = u.hostname.replace(/^\[|\]$/g, '')
    if (!process.env.ALLOW_LOCAL_FETCH) {
      const ips = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((x) => x.address)
      // Behind an outgoing proxy, names may only resolve there; the proxy then decides.
      if (!ips.length && !process.env.HTTPS_PROXY) return bad('no_such_address')
      if (ips.some(privateIp) || /^localhost$|\.local$|\.internal$/i.test(host)) return bad('blocked_address')
    }
    const r = await fetch(u, { method: o.method || 'GET', headers: { 'user-agent': 'Mozilla/5.0 (compatible; DocsBot/1.0)', ...o.headers }, body: o.body, redirect: 'manual', signal: AbortSignal.timeout(o.ms || 15000) })
    if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.get('location') && hop < (o.hops ?? 5)) { u = new URL(r.headers.get('location')!, u); continue }
    const max = o.max || 5e6
    const chunks: Uint8Array[] = []
    let n = 0
    if (r.body) for await (const c of r.body as any) { n += c.length; if (n > max) { if (o.max) return bad('too_big'); break } chunks.push(c) }
    return { status: r.status, headers: r.headers, body: Buffer.concat(chunks), url: u.href }
  }
}
