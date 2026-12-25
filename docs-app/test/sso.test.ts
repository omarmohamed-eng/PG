// Company single sign-on, and what a workspace that someone makes for themselves must never be able to do to other people.
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { after, before, test } from 'node:test'
import { boot, invited, nap, Person, refused } from './kit.ts'

/** An OpenID provider that says whatever `says` holds. */
const says = { v: {} as any }, asked: any[] = []
const provider = http.createServer(async (q, r) => {
  let b = ''
  for await (const x of q) b += x
  const base = 'http://127.0.0.1:4422', end = (s: number, o: any) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (q.url === '/.well-known/openid-configuration') return end(200, { issuer: base, authorization_endpoint: base + '/in', token_endpoint: base + '/token', userinfo_endpoint: base + '/me' })
  if (q.url === '/token') { const f = Object.fromEntries(new URLSearchParams(b)); asked.push(f); return f.code === 'good' && f.client_secret === 'shh' ? end(200, { access_token: 'at', token_type: 'Bearer' }) : end(400, { error: 'invalid_grant' }) }
  if (q.url === '/me') return q.headers.authorization === 'Bearer at' ? end(200, says.v) : end(401, {})
  end(404, {})
})
const letters: string[] = []
const mailbox = net.createServer((s) => {
  let text = '', data = false
  s.write('220 hi\r\n')
  s.on('data', (d) => { text += d; if (data) { if (text.includes('\r\n.\r\n')) { letters.push(text); text = ''; data = false; s.write('250 ok\r\n') } return } while (text.includes('\r\n')) { const l = text.slice(0, text.indexOf('\r\n')); text = text.slice(l.length + 2); if (/^DATA/i.test(l)) { data = true; s.write('354 go\r\n') } else if (/^QUIT/i.test(l)) { s.end('221 bye\r\n') } else s.write('250 ok\r\n') } })
  s.on('error', () => {})
})
const app = await boot(4421)
await Promise.all([new Promise((r) => provider.listen(4422, '127.0.0.1', () => r(0))), new Promise((r) => mailbox.listen(4423, '127.0.0.1', () => r(0)))])
let omar: Person, mona: Person
before(async () => { omar = new Person(app.base); await omar.post('/api/setup', { name: 'Omar', email: 'omar@example.com', password: 'password1', ws: 'DigiTell' }); await omar.start(); mona = await invited(omar, 'Mona') })
after(() => { provider.close(); mailbox.close(); app.done() })

const SSO = { on: true, issuer: 'http://127.0.0.1:4422', id: 'docs', secret: 'shh' }
/** The whole trip: to the provider and back. Answers who came in, or the code of what went wrong. */
async function trip(o: { code?: string; state?: string; cookie?: string } = {}) {
  const a = await fetch(app.base + '/api/sso?back=/inbox', { redirect: 'manual' })
  if (a.status >= 400) return { err: (await a.json() as any).error }
  const to = new URL(a.headers.get('location')!), mark = a.headers.getSetCookie().find((x) => x.startsWith('dtsso='))!.split(';')[0]
  const b = await fetch(`${app.base}/api/sso/back?${new URLSearchParams({ code: o.code ?? 'good', state: o.state ?? to.searchParams.get('state')! })}`, { redirect: 'manual', headers: { cookie: o.cookie ?? mark } })
  if (b.status >= 400) return { err: (await b.json().catch(() => ({})) as any).error, to }
  const p = new Person(app.base); p.cookie = b.headers.getSetCookie().find((x) => x.startsWith('dtd='))!.split(';')[0]
  return { to, at: b.headers.get('location'), mail: (await p.start()).me.email as string, p }
}

test('a workspace someone makes for themselves cannot sign people in, or read their password links', async () => {
  const own = (await mona.call('ws.new', { name: 'Mona’s own' })).id
  await refused(() => mona.call('ws.set', { id: own, settings: { sso: SSO } }), 'main_only')
  says.v = { email: 'omar@example.com', email_verified: true, name: 'Not Omar' }
  assert.equal((await trip()).err, 'no_sso')
  // Written straight into the settings, it still does nothing.
  const { wss } = await import('../server/store.ts')
  wss.get(own)!.settings.sso = SSO as any
  assert.equal((await trip()).err, 'no_sso'); assert.equal((await (await fetch(app.base + '/api/public')).json() as any).sso, false)
  delete wss.get(own)!.settings.sso

  await mona.call('member.invite', { ws: own, emails: ['omar@example.com'], role: 'member' })
  await mona.call('ws.set', { id: own, settings: { smtp: { host: '127.0.0.1', port: 4423, from: 'mona@example.com' } } })
  await new Person(app.base).post('/api/forgot', { email: 'omar@example.com' }); await nap(300)
  assert.equal(letters.length, 0, 'the link went to the mail server of a workspace Omar was only added to')
  assert.equal((await (await fetch(app.base + '/api/public')).json() as any).mail, false)
  // The company's own mail server is the one that sends it, for everyone.
  await omar.call('ws.set', { id: omar.ws, settings: { smtp: { host: '127.0.0.1', port: 4423, from: 'docs@example.com' } } })
  await new Person(app.base).post('/api/forgot', { email: 'omar@example.com' })
  for (let i = 0; i < 40 && !letters.length; i++) await nap(25)
  assert.match(letters[0], /From: docs@example\.com/)
})
test('guests do not make workspaces', async () => {
  const gail = await invited(omar, 'Gail', 'guest')
  await refused(() => gail.call('ws.new', { name: 'Mine' }), 'need_member')
})
test('single sign-on lets in who the company’s provider names, and nobody on a broken trip', async () => {
  await refused(() => mona.call('ws.set', { id: omar.ws, settings: { sso: SSO } }), 'need_owner')
  await omar.call('ws.set', { id: omar.ws, settings: { sso: SSO } })
  says.v = { email: 'Mona@Example.com', email_verified: true, name: 'Mona' }
  const m = await trip()
  assert.deepEqual([m.mail, m.at], ['mona@example.com', '/inbox'])
  assert.deepEqual([m.to!.searchParams.get('client_id'), m.to!.searchParams.get('redirect_uri'), m.to!.searchParams.get('scope')], ['docs', app.base + '/api/sso/back', 'openid email profile'])
  assert.equal(asked.at(-1).redirect_uri, app.base + '/api/sso/back')
  assert.equal((await trip({ code: 'bad' })).err, 'sso_failed')
  assert.equal((await trip({ state: 'made-up' })).err, 'sso_failed')
  assert.equal((await trip({ cookie: 'dtsso=other' })).err, 'sso_failed')
  says.v = { email: 'omar@example.com', email_verified: false }; assert.equal((await trip()).err, 'sso_no_email')
  says.v = { email: 'someone@elsewhere.example', email_verified: true, name: 'Someone' }; assert.equal((await trip()).err, 'wrong_domain')
  await omar.call('ws.set', { id: omar.ws, settings: { domains: ['new.example'] } })
  says.v = { email: 'nora@new.example', email_verified: true, name: 'Nora' }
  const n = await trip(); assert.equal(n.mail, 'nora@new.example'); assert.equal((await n.p!.start()).ws.role, 'member')
  // The secret stays on the server.
  assert.equal(JSON.stringify(await omar.start()).includes('shh'), false); assert.equal(JSON.stringify(await mona.start()).includes('127.0.0.1:4422'), false)
})
test('an address inside our own network is known in every spelling', async () => {
  const { privateIp } = await import('../server/rpc.ts')
  const host = (u: string) => new URL(u).hostname.replace(/^\[|\]$/g, '')
  for (const u of ['http://127.0.0.1', 'http://2130706433', 'http://0x7f.1', 'http://10.1.2.3', 'http://172.18.0.4', 'http://192.168.1.1', 'http://169.254.169.254', 'http://100.64.0.1', 'http://0.0.0.0', 'http://[::1]', 'http://[::]', 'http://[::ffff:127.0.0.1]', 'http://[::ffff:7f00:1]', 'http://[::127.0.0.1]', 'http://[::ffff:0:172.18.0.4]', 'http://[64:ff9b::7f00:1]', 'http://[2002:7f00:1::]', 'http://[2001:0:4136:e378::]', 'http://[fc00::1]', 'http://[fe80::1]', 'http://[fec0::1]', 'http://[ff02::1]']) assert.equal(privateIp(host(u)), true, u)
  for (const u of ['http://8.8.8.8', 'http://93.184.216.34', 'http://172.32.0.1', 'http://[2606:4700:4700::1111]', 'http://[2001:4860:4860::8888]', 'http://[::ffff:8.8.8.8]']) assert.equal(privateIp(host(u)), false, u)
})
