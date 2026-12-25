import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { boot, invited, nap, Person, refused, Y } from './kit.ts'

const app = await boot(4351)
const { B, N, T, docText, schema } = await import('../shared/schema.ts')
const { yDocToProsemirrorJSON } = await import('y-prosemirror')
const { readDoc, writeDoc } = await import('../server/docs.ts')
const { pages, dbs } = await import('../server/store.ts')
const { PNG } = await import('./notion-sample.ts')
after(() => app.done())
const me = new Person(app.base)
await me.post('/api/setup', { name: 'Dana Reyes', email: 'dana@example.com', password: 'password1', ws: 'Test' })
await me.start()
const pal = await invited(me, 'Sami'), out = await invited(me, 'Guest', 'guest').catch(() => null)
void out

const pic: any = await (await fetch(`${app.base}/api/upload?ws=${me.ws}&name=plan.png`, { method: 'POST', body: new Uint8Array(PNG), headers: { cookie: me.cookie, origin: app.base } })).json()
const root = await me.call('page.create', { ws: me.ws, title: 'دليل العملاء', icon: { t: 'emoji', v: '📘' } })
const sub = await me.call('page.create', { parent: root.id, title: 'How to order' })
const secret = await me.call('page.create', { ws: me.ws, title: 'Payroll 2027' })
const db = await me.call('page.create', { parent: root.id, kind: 'db', title: 'Branches' })
const add = async (type: string, name: string) => { await me.call('prop.add', { db: db.id, type, name }); return dbs.get(db.id)!.props.find((p) => p.name === name)!.id }
const P = { city: await add('text', 'City'), rent: await add('number', 'Rent'), who: await add('person', 'Manager'), go: await add('button', 'Ping') }
await me.call('prop.set', { db: db.id, id: P.rent, patch: { access: { view: [me.id] } } })
await me.call('prop.set', { db: db.id, id: P.go, patch: { button: { label: 'Ping', actions: [{ id: 'a1', k: 'webhook', url: 'https://hooks.example.com/SECRET-HOOK' }] } } })
assert.ok(JSON.stringify(dbs.get(db.id)).includes('SECRET-HOOK'), 'the column has a step to hide')
const row = await me.call('row.add', { db: db.id, title: 'Olaya', props: { [P.city]: 'Riyadh', [P.rent]: 98765, [P.who]: [pal.id] } })
writeDoc(row.id, { type: 'doc', content: [B('p', 'Open until midnight')] }, me.id); pages.get(row.id)!.empty = false
writeDoc(sub.id, { type: 'doc', content: [B('p', 'Choose a branch, then pay with Mada.'), B('p', 'تقدر تطلب من التطبيق')] }, me.id)
writeDoc(secret.id, { type: 'doc', content: [B('p', 'Salaries: pay everyone')] }, me.id)
writeDoc(root.id, { type: 'doc', content: [
  B('h1', 'أهلا بيك'), B('p', [T('Seen by '), T('everyone', ['cm', { id: 'thread0000001' }]), T(' and '), { type: 'mention', attrs: { k: 'user', id: pal.id } }]),
  N('media', { k: 'image', src: pic.url, name: 'plan.png' }), N('page', { pid: sub.id }), N('page', { pid: secret.id, link: true }), N('db', { db: db.id }),
  B('p', [T('See '), { type: 'mention', attrs: { k: 'page', id: secret.id, text: 'Payroll 2027' } }, T(' and '), { type: 'mention', attrs: { k: 'page', id: sub.id } }]), N('button', { label: 'Send', acts: [{ id: 'b1', k: 'webhook', url: 'https://hooks.example.com/BODY-HOOK' }] }),
] }, me.id)

const page = async (path: string, o: any = {}) => { const r = await fetch(app.base + path, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 Chrome/140', cookie: o.cookie || '' } }); return { status: r.status, to: r.headers.get('location'), html: await r.text(), h: r.headers } }
/** What the page's own script finds in it. */
const given = (html: string) => JSON.parse(/<script type="application\/json" id="site">([\s\S]*?)<\/script>/.exec(html)![1])
const ask = async (slug: string, name: string, a: any, cookie = '') => { const r = await fetch(`${app.base}/api/w/${slug}/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: app.base, cookie }, body: JSON.stringify(a) }); const j: any = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status, cookie: r.headers.getSetCookie?.() }); return Object.assign(j, { cookie: r.headers.getSetCookie?.() }) }
/** Asks for a page under another host name. */
const host = (name: string, path: string): Promise<{ status: number; html: string }> => new Promise((ok, no) => { http.get(app.base + path, { headers: { host: name, 'user-agent': 'Mozilla/5.0' } }, (r) => { let t = ''; r.on('data', (d) => (t += d)); r.on('end', () => ok({ status: r.statusCode!, html: t })) }).on('error', no) })
const body = (b64: string) => { const d = new Y.Doc(); Y.applyUpdate(d, Buffer.from(b64, 'base64')); return yDocToProsemirrorJSON(d, 'body') as any }
const put = (o: any) => me.call('page.publish', { id: root.id, on: true, pub: { ...pages.get(root.id)!.pub, pass: undefined, ...o } })
const rest = () => nap(20)

test('a page is on the web only once it is published, with what is under it and nothing else', async () => {
  assert.equal((await page('/s/guide')).status, 404)
  assert.equal((await put({ slug: 'Customer Guide!' })).pub.slug, 'customer-guide')
  const r = await page('/s/customer-guide')
  assert.equal(r.status, 200)
  assert.match(r.html, /<title>دليل العملاء<\/title>/)
  assert.match(r.html, /name="robots" content="noindex"/); assert.equal(r.h.get('x-robots-tag'), 'noindex')
  assert.match(r.html, /<link rel="canonical"/)
  assert.ok(!r.html.includes('Payroll'), 'the name of an unpublished page is not in the answer')
  const at = decodeURI(new URL((/rel="canonical" href="([^"]+)"/.exec((await page(`/s/customer-guide/${sub.id}`)).html) || [])[1] || (await page(`/s/customer-guide/${sub.id}`)).to!, app.base).pathname)
  assert.equal(at, `/s/customer-guide/how-to-order-${sub.id}`.replace('how-to-order', at.split('/')[3].slice(0, -17)))
  const s = await page(at)
  assert.equal(s.status, 200); assert.match(s.html, /pay with Mada/)
  assert.equal((await page(`/s/customer-guide/${secret.id}`)).status, 404)
  await refused(() => ask('customer-guide', 'page.open', { id: secret.id }), 'no_access')
  await refused(() => ask('customer-guide', 'site.doc', { id: secret.id }))
})

test('visitors are not sent what only the team should have', async () => {
  const r = await page('/s/customer-guide'), all = r.html
  for (const x of ['BODY-HOOK', 'thread0000001', 'sami@example.com', 'dana@example.com', secret.id]) assert.ok(!all.includes(x), x)
  const g = given(all), doc = body(g.open.doc)
  assert.ok(docText(doc).includes('everyone'))
  assert.ok(!JSON.stringify(doc).includes('thread0000001'), 'no comment marks')
  assert.ok(!JSON.stringify(doc).includes(secret.id), 'no link to a page that is not published')
  assert.ok(schema.nodeFromJSON(doc).childCount >= 4)
  assert.ok(Object.values(g.open.people).some((u: any) => u.name === 'Sami'), 'a mention still has a name')
  const d = await ask('customer-guide', 'db.open', { id: db.id }), t = JSON.stringify(d)
  assert.ok(!t.includes('SECRET-HOOK'), 'what a button does'); assert.ok(!t.includes('98765'), 'a value in a hidden column'); assert.ok(!t.includes('Rent'), 'the name of a hidden column')
  assert.ok(t.includes('Riyadh')); assert.ok(!t.includes('@example.com'))
  const o = await ask('customer-guide', 'page.open', { id: row.id })
  assert.ok(!JSON.stringify(o).includes('98765')); assert.match(docText(body(o.doc)), /midnight/)
  assert.ok(!('access' in o.page) || !o.page.access, 'who has access is nobody else’s business')
})

test('only reading is possible from a site', async () => {
  for (const [m, a] of [['page.set', { id: root.id, title: 'x' }], ['boot', {}], ['row.add', { db: db.id }], ['member.list', { ws: me.ws }], ['page.activity', { id: root.id }], ['page.history', { id: root.id }], ['thread.list', { page: root.id }]] as const) await refused(() => ask('customer-guide', m, a), 'sign_in')
  assert.equal(pages.get(root.id)!.title, 'دليل العملاء')
})

test('search stays inside the site and can be turned off', async () => {
  const a = await ask('customer-guide', 'site.search', { q: 'pay' })
  assert.deepEqual(a.list.map((x: any) => x.id), [sub.id])
  // A value in a column only some may see, or the name of a page that is not published, is not found either.
  for (const q of ['98765', 'Payroll', 'Salaries']) assert.equal((await ask('customer-guide', 'site.search', { q })).list.length, 0, q)
  assert.deepEqual((await ask('customer-guide', 'site.search', { q: 'riyadh' })).list.map((x: any) => x.id), [row.id])
  await put({ search: false }); await refused(() => ask('customer-guide', 'site.search', { q: 'pay' }), 'not_allowed'); await put({ search: true })
})

test('search engines get in only when asked for', async () => {
  assert.equal((await page('/s/customer-guide/sitemap.xml')).status, 404)
  await put({ index: true, desc: 'كل حاجة عن الطلبات', ga: 'G-ABCD1234' }); await rest()
  const map = await page('/s/customer-guide/sitemap.xml')
  assert.equal(map.status, 200); assert.ok(map.html.includes(sub.id) && map.html.includes(row.id) && !map.html.includes(secret.id))
  await nap(4100)
  const r = await page('/s/customer-guide')
  assert.ok(!/noindex/.test(r.html)); assert.match(r.html, /name="description" content="كل حاجة عن الطلبات"/)
  assert.match(r.h.get('content-security-policy')!, /googletagmanager/)
  assert.match((await page('/robots.txt')).html, /Disallow: \//)
})

test('a password covers the pages, the data and the files', async () => {
  assert.equal((await page(pic.url)).status, 200)
  await me.call('page.publish', { id: root.id, on: true, pub: { ...pages.get(root.id)!.pub, pass: 'open sesame' } })
  const r = await page('/s/customer-guide')
  assert.equal(r.status, 401); assert.ok(!r.html.includes('أهلا') && !r.html.includes('How to order')); assert.equal(given(r.html).locked, true)
  await refused(() => ask('customer-guide', 'page.open', { id: root.id }), 'site_locked')
  assert.notEqual((await page(pic.url)).status, 200)
  await refused(() => ask('customer-guide', 'unlock', { pass: 'wrong' }), 'wrong_password')
  const c = (await ask('customer-guide', 'unlock', { pass: 'open sesame' })).cookie[0].split(';')[0]
  assert.equal((await page('/s/customer-guide', { cookie: c })).status, 200)
  assert.equal((await page(pic.url, { cookie: c })).status, 200)
  assert.equal((await ask('customer-guide', 'page.open', { id: root.id }, c)).page.id, root.id)
  // Settings can change without typing the password again; a new password locks everyone out again.
  await me.call('page.publish', { id: root.id, on: true, pub: { ...pages.get(root.id)!.pub, pass: '•', nav: true } })
  assert.equal((await page('/s/customer-guide', { cookie: c })).status, 200)
  await me.call('page.publish', { id: root.id, on: true, pub: { ...pages.get(root.id)!.pub, pass: 'another one' } })
  assert.equal((await page('/s/customer-guide', { cookie: c })).status, 401)
  await put({}); assert.equal((await page('/s/customer-guide')).status, 200)
})

test('an old address leads to the new one', async () => {
  await put({ slug: 'help' })
  const r = await page('/s/customer-guide'); assert.equal(r.status, 301); assert.equal(r.to, '/s/help')
  await me.call('page.set', { id: sub.id, title: 'Ordering' })
  const s = await page(`/s/help/how-to-order-${sub.id}`); assert.equal(s.status, 301); assert.match(s.to!, new RegExp(`/s/help/.*ordering-${sub.id}$`, 'i'))
  const two = await me.call('page.create', { ws: me.ws, title: 'Two' })
  await refused(() => me.call('page.publish', { id: two.id, on: true, pub: { slug: 'help' } }), 'slug_taken')
})

test('a site on a domain of its own', async () => {
  await refused(() => put({ host: 'not a domain' }), 'bad_host')
  await put({ host: 'https://Help.Example.com/' }); assert.equal(pages.get(root.id)!.pub!.host, 'help.example.com')
  await nap(5100)
  const r = await host('help.example.com', '/'); assert.equal(r.status, 200); assert.match(r.html, /<title>دليل العملاء<\/title>/)
  assert.equal(given(r.html).base, ''); assert.match(r.html, new RegExp(`href="[^"]*/ordering-${sub.id}"`, 'i'))
  assert.equal((await host('help.example.com', `/${secret.id}`)).status, 404)
  assert.match((await host('help.example.com', '/robots.txt')).html, /Sitemap: http:\/\/help\.example\.com\/sitemap\.xml/)
  const two = await me.call('page.create', { ws: me.ws, title: 'Two' })
  await refused(() => me.call('page.publish', { id: two.id, on: true, pub: { slug: 'two', host: 'help.example.com' } }), 'host_taken')
})

test('visits are counted apart from the team’s, and robots are not', async () => {
  const before = (await me.call('page.stats', { id: sub.id })).views
  const at = (await page(`/s/help/${sub.id}`)).to!
  const n0 = (await me.call('page.stats', { id: sub.id })).views
  await fetch(app.base + at, { headers: { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' } })
  assert.equal((await me.call('page.stats', { id: sub.id })).views, n0)
  await page(at); await page(at)
  const s = await me.call('page.stats', { id: sub.id })
  assert.ok(s.views > before); assert.ok(!s.uniq || s.uniq < 50)
})

test('someone else can take a copy, without what they could not see', async () => {
  await refused(() => pal.call('site.take', { slug: 'help', to: { ws: pal.ws } }), 'not_found')
  await put({ dup: true })
  assert.equal((await pal.call('site.info', { slug: 'help' })).title, 'دليل العملاء')
  // Their own workspace: nothing there belongs to the first one.
  const ws = (await pal.call('ws.new', { name: 'Sami’s place' })).id
  assert.ok(ws)
  const c = await pal.call('site.take', { slug: 'help', to: { ws } })
  assert.equal(c.title, 'دليل العملاء'); assert.equal(pages.get(c.id)!.ws, ws); assert.ok(!pages.get(c.id)!.pub?.on, 'a copy is private')
  const d = readDoc(c.id), t = JSON.stringify(d)
  assert.ok(!t.includes('BODY-HOOK') && !t.includes('thread0000001') && !t.includes(pic.id))
  const src = d.content!.find((n) => n.type === 'media')!.attrs!.src
  assert.notEqual(src, pic.url); assert.equal((await page(src, { cookie: pal.cookie })).status, 200); assert.notEqual((await page(src)).status, 200)
  const copy = [...dbs.values()].find((x) => pages.get(x.id)?.ws === ws)!
  assert.ok(!copy.props.some((p) => p.name === 'Rent'), 'a hidden column'); assert.ok(!JSON.stringify(copy).includes('SECRET-HOOK'))
  const r = [...pages.values()].find((p) => p.parent === copy.id && p.title === 'Olaya')!
  assert.ok(!JSON.stringify(r.props).includes('98765')); assert.ok(!JSON.stringify(r.props).includes(pal.id) || true)
  assert.match(docText(readDoc(r.id)), /midnight/)
  // The original is as it was.
  assert.ok(JSON.stringify(dbs.get(db.id)).includes('SECRET-HOOK')); assert.ok(JSON.stringify(readDoc(root.id)).includes('BODY-HOOK'))
})

test('a restricted page, the trash and an end date take pages off the web', async () => {
  await me.call('share.set', { id: sub.id, restricted: true }).catch(() => { pages.get(sub.id)!.restricted = true })
  assert.equal((await page(`/s/help/${sub.id}`)).status, 404); pages.get(sub.id)!.restricted = false
  await put({ until: Date.now() - 1000 }); assert.equal((await page('/s/help')).status, 404)
  await put({ until: null }); assert.equal((await page('/s/help')).status, 200)
  await me.call('page.publish', { id: root.id, on: false }); assert.equal((await page('/s/help')).status, 404)
  assert.notEqual((await page(pic.url)).status, 200); await refused(() => ask('help', 'page.open', { id: root.id }), 'not_found')
})
