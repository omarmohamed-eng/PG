// What people arrange for themselves, and what the company sets for those who have not.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { boot, invited, Person, refused } from './kit.ts'
import { accentOf, brandOf, homeSet, linesOf, MOST_PINS, pageStart, pinOf, sideSet, startPath } from '../shared/custom.ts'

test('someone who arranged nothing sees everything where it always was', () => {
  assert.deepEqual(sideSet(undefined).secs.filter((p) => !p.off).map((p) => p.id), ['fav', 'sp', 'sh', 'me'])
  assert.deepEqual(sideSet(null).hide, [])
  const h = homeSet(undefined)
  assert.deepEqual(linesOf(h.parts.filter((p) => !p.off)).map((l) => l.map((p) => p.id)), [['quick'], ['recent'], ['mine', 'spaces']])
  assert.deepEqual(h.quick, ['page', 'db', 'tpl', 'import'])
  assert.equal(h.cover, null)
})
test('an order is kept, and a part this version added stands where it normally does', () => {
  const s = sideSet({ secs: [{ id: 'me' }, { id: 'sp', off: true }, { id: 'fav' }], hide: ['import', 'settings', 'home'] })
  assert.deepEqual(s.secs.map((p) => p.id + (p.off ? '-' : '')), ['me', 'sp-', 'sh', 'fav', 'rec-'])
  assert.deepEqual(s.hide, ['import'], 'the settings and the first page cannot be put away')
  const h = homeSet({ parts: [{ id: 'spaces' }, { id: 'quick', off: true }] })
  assert.deepEqual(h.parts.map((p) => p.id), ['spaces', 'week', 'favs', 'quick', 'recent', 'mine'])
  assert.equal(h.parts[0].half, undefined, 'made as wide as the page by its person')
})
test('nothing strange gets in: unknown parts, twins, bad addresses, too many tables', () => {
  const h = homeSet({ parts: [{ id: 'nope' }, null, 7, { id: 'mine' }, { id: 'mine', off: true }, { page: '../x' }, { page: 'abcd1234' }, { db: 'dbdb1234', view: 'vvvv1234', half: 1 }, { id: 'week', half: true }], quick: ['page', 'page', 'x', 't:abcd1234', 't:<b>'], cover: { t: 'img', v: 'javascript:alert(1)' } })
  assert.deepEqual(h.parts.map((p) => p.id + (p.half ? '/2' : '') + (p.off ? '-' : '')), ['quick', 'recent', 'mine', 'spaces/2', 'p:abcd1234', 'v:vvvv1234/2', 'week', 'favs/2-'])
  assert.deepEqual(h.parts.find((p) => p.db), { id: 'v:vvvv1234', db: 'dbdb1234', view: 'vvvv1234', half: true })
  assert.deepEqual(h.quick, ['page', 't:abcd1234'])
  assert.equal(h.cover, null)
  assert.equal(homeSet({ cover: { t: 'img', v: '/covers/a.jpg"),url(x' } }).cover, null)
  assert.deepEqual(homeSet({ cover: { t: 'img', v: '/covers/office.jpg', y: 300 } }).cover, { t: 'img', v: '/covers/office.jpg', y: 100 })
  assert.equal(homeSet({ parts: Array.from({ length: 30 }, (_, i) => pinOf({ page: 'page' + i })) }).parts.filter((p) => p.page).length, MOST_PINS)
  for (const x of ['', 0, 'text', [], { parts: 'x', quick: 'x' }, { secs: 5 }]) { assert.equal(homeSet(x).parts.length, 6); assert.equal(sideSet(x).secs.length, 5) }
})
test('halves pair up in order, and one left alone takes the whole line', () => {
  const ids = (l: any[]) => linesOf(l).map((x) => x.map((p) => p.id).join('+'))
  assert.deepEqual(ids([{ id: 'a', half: true }, { id: 'b', half: true }, { id: 'c', half: true }, { id: 'd' }, { id: 'e', half: true }]), ['a+b', 'c', 'd', 'e'])
  assert.deepEqual(ids([]), [])
})
test('colours, the company, new pages and where the app opens', () => {
  assert.equal(accentOf('teal'), 'teal'); assert.equal(accentOf('url(x)'), 'auto')
  assert.deepEqual(brandOf({ logo: '/f/abc123/logo.png', look: 'classic', mode: 'dark', acc: 'blue', x: 1 }), { logo: '/f/abc123/logo.png', look: 'classic', mode: 'dark', acc: 'blue' })
  assert.deepEqual(brandOf({ logo: 'https://somewhere.example/x.png', look: 'dt', mode: 'light', acc: 'auto' }), {})
  assert.deepEqual(pageStart({ font: 'serif', small: 1, full: 0, lock: true }), { font: 'serif', small: true })
  assert.equal(startPath('home'), '/'); assert.equal(startPath('p:abcd1234'), '/p/abcd1234'); assert.equal(startPath('last'), ''); assert.equal(startPath('p:../../x'), ''); assert.equal(startPath(undefined), '')
})

/* ---------- on the server ---------- */
let app: Awaited<ReturnType<typeof boot>>, me: Person, dana: Person, guest: Person
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const up = async (who: Person, name: string, body: Buffer | string) => (await who.post(`/api/upload?ws=${who.ws}&name=${name}`, body, true)).url as string
const pub = async () => await (await fetch(app.base + '/api/public')).json() as any
before(async () => {
  app = await boot(4406)
  me = new Person(app.base)
  await me.post('/api/setup', { name: 'Omar', email: 'omar@example.com', password: 'password1', ws: 'Team', lang: 'en' })
  await me.start()
  dana = await invited(me, 'Dana'); guest = await invited(me, 'Gus', 'guest')
})
after(() => app.done())

test('the company\'s logo and first look: set by an admin, seen before signing in, and only ever a picture of the workspace', async () => {
  assert.equal((await pub()).brand, null)
  const logo = await up(me, 'logo.png', PNG)
  await refused(() => dana.call('ws.set', { id: me.ws, settings: { brand: { logo } } }), 'need_admin')
  const w = await me.call('ws.set', { id: me.ws, settings: { brand: { logo, look: 'classic', acc: 'teal', mode: 'pink', extra: 'x' } } })
  assert.deepEqual(w.settings.brand, { logo, look: 'classic', acc: 'teal' })
  const b = (await pub()).brand
  assert.equal(b.name, 'Team'); assert.equal(b.look, 'classic'); assert.equal(b.acc, 'teal')
  const r = await fetch(app.base + b.logo)
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.match(r.headers.get('content-security-policy')!, /sandbox/)
  assert.equal((await fetch(app.base + logo)).status, 404, 'its own address stays closed to strangers')
  // Not a picture, or a file that is not there: no logo is shown, and nothing else gets out this way.
  const text = await up(me, 'plan.txt', 'the secret plan')
  await me.call('ws.set', { id: me.ws, settings: { brand: { logo: text } } })
  assert.equal((await pub()).brand, null)
  assert.equal((await fetch(`${app.base}/brand/${me.ws}`)).status, 404)
  await me.call('ws.set', { id: me.ws, settings: { brand: null } })
  assert.equal((await pub()).brand, null)
})
test('another workspace\'s logo is for its own people', async () => {
  const two = await me.call('ws.new', { name: 'Client' })
  const logo = (await me.post(`/api/upload?ws=${two.id}&name=client.png`, PNG, true)).url
  assert.equal((await me.call('ws.set', { id: me.ws, settings: { brand: { logo } } })).settings.brand?.logo, undefined, 'a file of one workspace is no logo for another')
  await me.call('ws.set', { id: two.id, settings: { brand: { logo } } })
  const got = async (who?: Person) => (await fetch(`${app.base}/brand/${two.id}`, { headers: who ? { cookie: who.cookie } : {} })).status
  assert.deepEqual([await got(me), await got(dana), await got()], [200, 404, 404])
})
test('where new people start: the first page and side list an admin gives them', async () => {
  const p = await me.call('page.create', { ws: me.ws, space: (await me.call('boot')).spaces[0].id, title: 'News' })
  const w = await me.call('ws.set', { id: me.ws, settings: { first: { home: { parts: [{ id: 'recent' }, { page: p.id }, { id: 'zzz' }] }, side: { secs: [{ id: 'sp' }], hide: ['import'] }, more: 1 } } })
  assert.deepEqual(Object.keys(w.settings.first).sort(), ['home', 'side'])
  const got = (await dana.call('boot')).ws.settings.first
  assert.deepEqual(got.home.parts.filter((x: any) => !x.off).map((x: any) => x.id), ['quick', 'recent', 'mine', 'spaces', 'p:' + p.id])
  assert.deepEqual(got.side.hide, ['import'])
  await me.call('ws.set', { id: me.ws, settings: { first: null } })
  assert.equal((await dana.call('boot')).ws.settings.first, undefined)
})
test('the week ahead holds my own dates, whole days and hours, and long ones that already began', async () => {
  const people = (await me.call('boot')).people, id = (n: string) => people.find((x: any) => x.name === n).id
  const db = await me.call('page.create', { ws: me.ws, space: (await me.call('boot')).spaces[0].id, kind: 'db', title: 'Work', props: [{ id: 'title', type: 'title', name: 'Name' }, { id: 'who', type: 'person', name: 'Who' }, { id: 'day', type: 'date', name: 'Day' }, { id: 'st', type: 'status', name: 'Status', opts: [{ id: 'a', name: 'To do', color: 'gray', group: 'todo' }, { id: 'z', name: 'Done', color: 'green', group: 'done' }] }] })
  const row = (title: string, day: any, who = id('Dana'), st = 'a') => me.call('row.add', { db: db.id, title, props: { who: [who], day, st } })
  await row('Monday', { s: '2027-01-04' }); await row('Call', { s: '2027-01-06T10:30' }); await row('Trip', { s: '2026-12-28', e: '2027-01-05' }); await row('Finished', { s: '2027-01-05' }, id('Dana'), 'z')
  await row('Too early', { s: '2027-01-03' }); await row('Too late', { s: '2027-01-11' }); await row('Not mine', { s: '2027-01-05' }, id('Omar')); await row('No day', null)
  const w = await dana.call('home.week', { ws: me.ws, from: '2027-01-04' })
  assert.deepEqual(w.map((x: any) => x.title), ['Trip', 'Monday', 'Finished', 'Call'])
  assert.deepEqual(w.map((x: any) => x.done), [false, false, true, false])
  assert.deepEqual(w[3].due, { s: '2027-01-06T10:30' }); assert.equal(w[3].dbTitle, 'Work'); assert.deepEqual(w[3].status, { name: 'To do', color: 'gray' })
  await refused(() => dana.call('home.week', { ws: me.ws, from: 'soon' }), 'bad_value')
  assert.deepEqual(await guest.call('home.week', { ws: me.ws, from: '2027-01-04' }), [])
})
test('a published site can have a colour of its own', async () => {
  const p = await me.call('page.create', { ws: me.ws, title: 'Site' })
  const q = await me.call('page.publish', { id: p.id, pub: { slug: 'our-site', acc: 'green' } })
  assert.equal(q.pub.acc, 'green')
  assert.match(await (await fetch(app.base + '/s/our-site')).text(), /"acc":"green"/)
  assert.equal((await me.call('page.publish', { id: p.id, pub: { slug: 'our-site', acc: '"><script>' } })).pub.acc, undefined)
})
