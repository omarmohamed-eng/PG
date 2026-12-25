// Starts a throwaway copy of the app for tests, and signs people in to it.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import WebSocket from 'ws'
import * as Y from 'yjs'

export async function boot(port: number) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dtdocs-'))
  Object.assign(process.env, { DATA_DIR: dir, PORT: String(port), AUTO_HOLD: '30', NODE_ENV: 'test', ALLOW_LOCAL_FETCH: '1' })
  const { server } = await import('../server/index.ts')
  if (!server.listening) await new Promise((r) => server.once('listening', r))
  const base = `http://127.0.0.1:${port}`
  return { base, dir, server, done: () => { server.close(); setTimeout(() => process.exit(process.exitCode || 0), 200) } }
}
export class Person {
  base: string; cookie = ''; ws = ''; id = ''
  constructor(base: string) { this.base = base }
  async post(url: string, body: any = {}, raw = false) {
    const r = await fetch(this.base + url, { method: 'POST', headers: { 'content-type': 'application/json', cookie: this.cookie, origin: this.base }, body: raw ? body : JSON.stringify(body) })
    const c = r.headers.getSetCookie?.().find((x) => x.startsWith('dtd='))
    if (c) this.cookie = c.split(';')[0]
    const j: any = await r.json()
    if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status })
    return j
  }
  call(m: string, a: any = {}) { return this.post('/api/m/' + m, a) }
  async start() { const b = await this.call('boot'); this.ws = b.ws.id; this.id = b.me.id; return b }
  live(on: (m: any) => void): Promise<WebSocket> { return new Promise((res) => { const s = new WebSocket(this.base.replace('http', 'ws') + '/live?ws=' + this.ws, { headers: { cookie: this.cookie, origin: this.base } }); s.on('message', (d: Buffer, b) => { if (b) { on(new Uint8Array(d)); return } const m = JSON.parse(d.toString()); if (m.t === 'hi') res(s); for (const x of m.t === 'many' ? m.m : [m]) on(x) }) }) }
}
export async function invited(boss: Person, name: string, role = 'member'): Promise<Person> {
  const mail = name.toLowerCase() + '@example.com'
  const r = await boss.call('member.invite', { ws: boss.ws, emails: [mail], role })
  const p = new Person(boss.base)
  await p.post('/api/join', { token: r.sent[0].link.split('/join/')[1], name, password: 'password1' })
  await p.start()
  return p
}
export const refused = async (f: () => Promise<any>, code?: string) => { try { await f() } catch (e: any) { if (code && e.message !== code) throw new Error(`refused with ${e.message}, not ${code}`); return } throw new Error('was allowed') }
export const nap = (ms: number) => new Promise((r) => setTimeout(r, ms))
export { Y }
