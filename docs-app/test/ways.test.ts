// Coming in with a company account, links for a new password, the first page for a new person, and copies of the database.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, test } from 'node:test'
import { boot, invited, nap, Person, refused } from './kit.ts'

/* ---------- stand-ins for DigiTell Tasks, Project Management and a mail server ---------- */
const people: Record<string, any> = {
  'dana@example.com': { pass: 'dana-pass-1', me: { id: 7, name: 'Dana Samir', team: 'Data', photo: 1 } },
  'omar@example.com': { pass: 'omar-pass-1', me: { id: 1, name: 'Omar Salem', team: 'Data', photo: null } },
  'lina@example.com': { pass: 'lina-pass-1', me: { id: 9, name: 'Lina Adel', team: 'Marketing', photo: null } },
  'new@example.com': { pass: 'new-pass-12', me: { id: 11, name: 'New Person', team: '', photo: null } },
}
const seen: string[] = [], sent: string[] = []
const mode = { v: 'ok' as 'ok' | 'down' | 'busy' }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const house = http.createServer(async (req, res) => {
  let b = ''
  for await (const x of req) b += x
  seen.push(`${req.method} ${req.url}`)
  const end = (s: number, o: any = {}, h: any = {}) => { res.writeHead(s, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(o)) }
  if (req.url === '/pm/login') { const f = new URLSearchParams(b); return people[f.get('email')!]?.pass === f.get('password') ? end(302, {}, { location: '/', 'set-cookie': 'sid=abc; Path=/' }) : end(200) }
  if (mode.v === 'down') return end(502)
  if (req.url === '/api/login') { if (mode.v === 'busy') return end(429); const { email, password } = JSON.parse(b); return people[email]?.pass === password ? end(200, { ok: 1 }, { 'set-cookie': `tid=t-${email}; Path=/; HttpOnly` }) : end(401) }
  const me = people[/tid=t-([^;]+)/.exec(req.headers.cookie || '')?.[1] || '']?.me
  if (!me) return end(401)
  if (req.url === '/api/boot') return end(200, { me })
  if (req.url === `/photo/${me.id}`) { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(png) }
  end(200)
})
const post = net.createServer((s) => {
  let text = '', data = false
  s.write('220 hi\r\n')
  s.on('data', (d) => {
    text += d
    if (data) { if (text.includes('\r\n.\r\n')) { sent.push(text); text = ''; data = false; s.write('250 ok\r\n') } return }
    for (let i; (i = text.indexOf('\r\n')) >= 0;) { const l = text.slice(0, i); text = text.slice(i + 2); if (/^DATA/i.test(l)) { data = true; s.write('354 go\r\n'); return } if (/^QUIT/i.test(l)) { s.end('221 bye\r\n'); return } s.write('250 ok\r\n') }
  })
  s.on('error', () => {})
})

let app: Awaited<ReturnType<typeof boot>>, omar: Person
const inn = async (email: string, password: string) => { const p = new Person(app.base); await p.post('/api/login', { email, password }); await p.start(); return p }
const json = async (u: string) => { const r = await fetch(app.base + u); return { status: r.status, ...(await r.json() as any) } }
before(async () => {
  await new Promise<void>((r) => house.listen(4412, '127.0.0.1', r))
  await new Promise<void>((r) => post.listen(4413, '127.0.0.1', r))
  Object.assign(process.env, { TASKS_URL: 'http://127.0.0.1:4412', ADMIN_EMAILS: 'omar@example.com, sara.ali@example.com', KEEP_DAYS: '3' })
  app = await boot(4411)
})
after(() => { house.close(); house.closeAllConnections(); post.close(); app.done() })

test('the first owners are ready from the first start, and come in with their DigiTell password', async () => {
  const pub = await json('/api/public')
  assert.deepEqual([pub.setup, pub.company, pub.mail], [false, 'tasks', false])
  omar = await inn('omar@example.com', 'omar-pass-1')
  const b = await omar.call('boot')
  assert.deepEqual([b.me.name, b.ws.role, b.ws.name, b.ws.main], ['Omar Salem', 'owner', 'DigiTell', true])
  assert.equal(b.people.find((p: any) => p.email === 'sara.ali@example.com').name, 'Sara Ali')
  assert.equal((await json('/healthz')).ok, true)
})
test('a company account comes in by itself the first time, with its name, team and picture', async () => {
  await refused(() => inn('dana@example.com', 'wrong'), 'wrong_login')
  const dana = await inn('dana@example.com', 'dana-pass-1')
  const b = await dana.call('boot')
  assert.deepEqual([b.me.name, b.ws.role, b.me.hasPass], ['Dana Samir', 'member', false])
  assert.match(b.me.avatar, /^\/f\/\w+\/photo\.png$/)
  assert.equal((await fetch(app.base + b.me.avatar, { headers: { cookie: omar.cookie } })).status, 200)
  const g = b.groups.find((x: any) => x.name === 'Data')
  assert.deepEqual(g.users.map((id: string) => b.people.find((p: any) => p.id === id).name).sort(), ['Dana Samir', 'Omar Salem'])
  await nap(60)
  assert.ok(seen.includes('POST /api/logout'), 'the session opened over there is closed')
  // The second time nothing more is asked, and a name changed here stays.
  await dana.call('me.set', { name: 'Dana S.' })
  seen.length = 0
  const again = await inn('dana@example.com', 'dana-pass-1')
  assert.equal((await again.call('boot')).me.name, 'Dana S.')
  assert.ok(!seen.includes('GET /api/boot'))
})
test('when Tasks does not answer, people hear that, and Project Management can stand in', async () => {
  mode.v = 'busy'
  await refused(() => inn('lina@example.com', 'lina-pass-1'), 'slow_down')
  mode.v = 'down'
  await refused(() => inn('lina@example.com', 'lina-pass-1'), 'company_down')
  process.env.PM_LOGIN_URL = 'http://127.0.0.1:4412/pm/login'
  await refused(() => inn('lina@example.com', 'nope'), 'wrong_login')
  assert.equal((await (await inn('lina@example.com', 'lina-pass-1')).call('boot')).me.name, 'Lina')
  delete process.env.PM_LOGIN_URL
  mode.v = 'ok'
})
test('an owner can ask for an invitation first, and an admin cannot change that', async () => {
  const boss = await invited(omar, 'Adam', 'admin')
  await refused(() => boss.call('ws.set', { id: omar.ws, settings: { autoJoin: false } }), 'need_owner')
  await omar.call('ws.set', { id: omar.ws, settings: { autoJoin: false } })
  await refused(() => inn('new@example.com', 'new-pass-12'), 'not_invited')
  assert.ok(await inn('dana@example.com', 'dana-pass-1'), 'people already here still come in')
  await omar.call('ws.set', { id: omar.ws, settings: { autoJoin: true } })
  assert.ok(await inn('new@example.com', 'new-pass-12'))
})
test('an owner makes a link for a new password: once, for an hour, and it closes what was open', async () => {
  const mona = await invited(omar, 'Mona', 'guest'), adam = await inn('adam@example.com', 'password1')
  await refused(() => adam.call('member.link', { ws: omar.ws, id: mona.id }), 'need_owner')
  const old = (await omar.call('member.link', { ws: omar.ws, id: mona.id })).link.split('/link/')[1]
  const t = (await omar.call('member.link', { ws: omar.ws, id: mona.id })).link.split('/link/')[1]
  assert.equal((await json('/api/link/' + old)).status, 404, 'a newer link takes its place')
  assert.equal((await json('/api/link/' + t)).email, 'mona@example.com')
  const p = new Person(app.base)
  await refused(() => p.post('/api/link', { token: t, password: 'short' }), 'short_password')
  await p.post('/api/link', { token: t, password: 'a-new-password' })
  assert.equal((await p.start()).me.id, mona.id)
  await refused(() => mona.call('boot'), 'sign_in')
  await refused(() => p.post('/api/link', { token: t, password: 'another-password' }), 'bad_link')
  await refused(() => inn('mona@example.com', 'password1'), 'wrong_login')
  assert.ok((await p.call('notif.list', { ws: omar.ws, f: 'all' })).list.some((n: any) => n.kind === 'link'), 'the person is told')
  // Someone with a workspace of their own keeps it to themselves.
  await adam.call('ws.new', { name: 'Adam’s own' })
  await refused(() => omar.call('member.link', { ws: omar.ws, id: adam.id }), 'link_other_ws')
  const { run } = await import('../server/db.ts')
  const late = (await omar.call('member.link', { ws: omar.ws, id: mona.id })).link.split('/link/')[1]
  run('UPDATE pass_links SET until=?', Date.now() - 1)
  assert.equal((await json('/api/link/' + late)).error, 'bad_link')
})
test('a forgotten password is sent by email, and the answer never tells who has an account', async () => {
  const p = new Person(app.base)
  await omar.call('ws.set', { id: omar.ws, settings: { smtp: { host: '127.0.0.1', port: 4413, from: 'docs@example.com' } } })
  assert.equal((await json('/api/public')).mail, true)
  assert.deepEqual(await p.post('/api/forgot', { email: 'nobody@example.com' }), await p.post('/api/forgot', { email: 'mona@example.com' }))
  for (let i = 0; i < 40 && !sent.length; i++) await nap(25)
  assert.equal(sent.length, 1)
  const body = sent[0].split('\r\n\r\n').slice(1).join('\r\n\r\n'), plain = /base64/i.test(sent[0]) ? Buffer.from(body.replace(/\s/g, ''), 'base64').toString() : body.replace(/=\r\n/g, '')
  const t = /\/link\/([\w-]+)/.exec(plain)![1]
  await p.post('/api/link', { token: t, password: 'sent-by-mail-1' })
  assert.equal((await p.start()).me.email, 'mona@example.com')
  for (let i = 0; i < 3; i++) await p.post('/api/forgot', { email: 'mona@example.com' })
  await refused(() => p.post('/api/forgot', { email: 'mona@example.com' }), 'slow_down')
})
test('a new person finds one page to start from, in their language', async () => {
  const { page } = await omar.call('hello.page', { ws: omar.ws, lang: 'ar' })
  assert.equal(page.title, 'ابدأ من هنا')
  assert.equal((await omar.call('hello.page', { ws: omar.ws, lang: 'ar' })).page, null, 'only once')
  const lina = await inn('lina@example.com', 'lina-pass-1')
  const p = (await lina.call('hello.page', { ws: lina.ws, lang: 'en' })).page
  assert.equal(p.title, 'Start here')
  await refused(() => omar.call('page.open', { id: p.id }), 'no_access')
  const mona = await inn('mona@example.com', 'sent-by-mail-1')
  await refused(() => mona.call('hello.page', { ws: mona.ws, lang: 'ar' }), 'need_member') // guests come for one page, not for a tour
})
test('the database is copied by hand and every night, old copies go, and only owners get them', async () => {
  const dana = await inn('dana@example.com', 'dana-pass-1')
  await refused(() => dana.call('backup.list'), 'need_owner')
  await refused(() => dana.call('backup.now'), 'need_owner')
  const page = await omar.call('page.create', { ws: omar.ws, title: 'Before the copy' })
  const { list } = await omar.call('backup.now')
  assert.equal(list.length, 1)
  assert.match(list[0].name, /^hand-\d{12}-\d+\.db$/)
  const get = (who: Person, name: string) => fetch(app.base + '/api/backup/' + name, { headers: { cookie: who.cookie } })
  assert.equal((await get(dana, list[0].name)).status, 403)
  assert.equal((await get(omar, '..%2Fdocs.db')).status, 404)
  const r = await get(omar, list[0].name)
  assert.match(r.headers.get('content-disposition')!, /attachment/)
  const f = path.join(app.dir, 'got.db')
  fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()))
  const db = new DatabaseSync(f)
  assert.equal((db.prepare('SELECT title FROM pages WHERE id=?').get(page.id) as any).title, 'Before the copy')
  db.close()
  const { nightly } = await import('../server/backup.ts')
  const at = (d: string) => Date.parse(d + '+03:00') // Riyadh, the time zone when none is set
  assert.equal(await nightly(at('2027-01-05T02:50:00')), false, 'not yet')
  for (const d of ['05', '06', '07', '08']) { assert.equal(await nightly(at(`2027-01-${d}T03:05:00`)), true); await nap(15) }
  assert.equal(await nightly(at('2027-01-08T15:00:00')), false, 'once a night')
  const now = (await omar.call('backup.list')).list
  assert.deepEqual(now.filter((c: any) => c.kind === 'day').map((c: any) => c.name), ['day-2027-01-08.db', 'day-2027-01-07.db', 'day-2027-01-06.db'])
  assert.equal(now.filter((c: any) => c.kind === 'hand').length, 1)
  const kinds = (await omar.call('audit.list', { ws: omar.ws, kind: 'backup' })).map((a: any) => a.kind)
  assert.deepEqual(kinds, ['backup.get', 'backup.new'])
})
test('a copy that cannot be made is said out loud, and tried again later', async () => {
  const { nightly } = await import('../server/backup.ts')
  const dir = path.join(app.dir, 'backups')
  fs.renameSync(dir, dir + '-away')
  fs.writeFileSync(dir, 'in the way')
  const t = Date.parse('2027-01-09T04:00:00+03:00'), quiet = console.error
  console.error = () => {}
  try {
    assert.equal(await nightly(t), false)
    assert.equal(await nightly(t + 600000), false)
    await refused(() => omar.call('backup.now'), 'backup_failed')
  } finally { console.error = quiet }
  fs.rmSync(dir)
  fs.renameSync(dir + '-away', dir)
  assert.ok((await omar.call('backup.list')).err)
  assert.equal((await omar.call('notif.list', { ws: omar.ws, f: 'all' })).list.filter((n: any) => n.kind === 'backup').length, 1)
  assert.equal(await nightly(t + 3700000), true)
  assert.equal((await omar.call('backup.list')).err, null)
})
