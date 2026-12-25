import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { boot, invited, nap, Person, refused } from './kit.ts'

const app = await boot(4483)
const { pages } = await import('../server/store.ts')
let me: Person, dana: Person, space = ''

/* ---------- a site to save from ---------- */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
/** "أهلا بيك" the way many older Arabic sites still send it. */
const OLD = Buffer.concat([Buffer.from('<html><head><meta charset="windows-1256"><title>'), Buffer.from([0xc3, 0xe5, 0xe1, 0xc7, 0x20, 0xc8, 0xed, 0xdf]), Buffer.from('</title></head><body><p>x</p></body></html>')])
const asked: string[] = []
const site = http.createServer((q, r) => {
  const u = new URL(q.url!, 'http://x'), send = (type: string, body: string | Buffer, status = 200, more = {}) => { r.writeHead(status, { 'content-type': type, ...more }); r.end(body) }
  asked.push(u.pathname)
  switch (u.pathname) {
    case '/post': return send('text/html; charset=utf-8', '<html><head><title>Launch plan</title></head><body><article><p>Hello</p></article></body></html>')
    case '/short': return send('text/plain', '', 302, { location: '/post?utm_source=mail&id=7#part' })
    case '/old': return send('text/html', OLD)
    case '/photo.png': return send('image/png', PNG)
    case '/pic': return send('image/png', PNG)
    // Says it is a picture and is a page: a sign-in wall does this.
    case '/fake.jpg': return send('image/jpeg', '<html>Please sign in</html>')
    case '/report': return send('application/pdf', Buffer.from('%PDF-1.4 test'), 200, { 'content-disposition': "attachment; filename*=UTF-8''%D8%AE%D8%B7%D8%A9.pdf" })
    case '/closed': return send('text/html', '<title>Just a moment</title>', 403)
    case '/down': return send('text/html', 'no', 502)
    case '/empty': return send('text/html', '')
    case '/huge': return send('text/html', Buffer.alloc(13e6, 97))
    default: return send('text/html', 'no', 404)
  }
})
let at = ''
before(async () => {
  await new Promise<void>((ok) => site.listen(0, '127.0.0.1', ok))
  at = `http://127.0.0.1:${(site.address() as AddressInfo).port}`
  me = new Person(app.base)
  await me.post('/api/setup', { name: 'Omar', email: 'omar@example.com', password: 'password1', ws: 'DigiTell' })
  space = (await me.start()).spaces[0].id
  dana = await invited(me, 'Dana')
})
after(() => { site.close(); app.done() })

const line = (text: string) => ({ type: 'blk', attrs: { t: 'p' }, content: [{ type: 'line', content: [{ type: 'text', text }] }] })
const pic = (src: string) => ({ type: 'media', attrs: { k: 'image', src } })
const body = async (who: Person, id: string) => (await who.call('page.open', { id })).doc ?? (await import('../server/docs.ts')).readDoc(id)
/** Waits until what is asked is true: pictures come over after the page is made. */
async function until(f: () => Promise<boolean> | boolean, what: string) { for (let i = 0; i < 60; i++) { if (await f()) return; await nap(50) } assert.fail('never happened: ' + what) }

test('an address is read as the page it leads to', async () => {
  const r = await me.call('clip.read', { ws: me.ws, url: at + '/short' })
  // Marks that a campaign adds, and the part of the page, say nothing about which page it is.
  assert.equal(r.url, at + '/post?id=7')
  assert.equal(r.kind, 'page'); assert.match(r.html, /<title>Launch plan<\/title>/); assert.deepEqual(r.had, [])
  assert.match((await me.call('clip.read', { ws: me.ws, url: at + '/old' })).html, /<title>أهلا بيك<\/title>/)
  // People type addresses without the start, and paste them with a space after them. A site that is not on https is still found.
  assert.equal((await me.call('clip.read', { ws: me.ws, url: ` ${at.replace('http://', '')}/post ` })).url, at + '/post')
  assert.equal((await me.call('clip.read', { ws: me.ws, url: at.replace('http:', 'https:') + '/post' })).why, 'down')
})
test('an address that is a file says which', async () => {
  const p = await me.call('clip.read', { ws: me.ws, url: at + '/photo.png' })
  assert.deepEqual([p.kind, p.file.k, p.file.name, p.html], ['file', 'image', 'photo.png', undefined])
  const d = await me.call('clip.read', { ws: me.ws, url: at + '/report' })
  assert.deepEqual([d.kind, d.file.k, d.file.name], ['file', 'pdf', 'خطة.pdf'])
})
test('an address that cannot be read says why, and can still be kept as a link', async () => {
  const why = async (path: string) => { const r = await me.call('clip.read', { ws: me.ws, url: path.startsWith('/') ? at + path : path }); assert.equal(r.kind, 'none'); return r.why }
  assert.deepEqual([await why('/closed'), await why('/empty'), await why('/nothing'), await why('/down'), await why('/huge'), await why('http://127.0.0.1:9/')], ['closed', 'closed', 'gone', 'down', 'big', 'down'])
  await refused(() => me.call('clip.read', { ws: me.ws, url: 'javascript:alert(1)' }), 'bad_url')
  await refused(() => me.call('clip.read', { ws: me.ws, url: 'not an address' }), 'bad_url')
  delete process.env.ALLOW_LOCAL_FETCH
  try { asked.length = 0; assert.equal(await why('/post'), 'inside'); assert.deepEqual(asked, []) } finally { process.env.ALLOW_LOCAL_FETCH = '1' }
})
test('what someone chose becomes a page, and its pictures move here', async () => {
  const url = at + '/post?id=7'
  const r = await me.call('clip.save', { ws: me.ws, url: url + '&fbclid=abc#top', title: 'Launch plan', icon: { t: 'img', v: at + '/pic' }, blocks: [line('Hello'), pic(at + '/photo.png'), pic(at + '/fake.jpg'), pic(at + '/missing.png'), pic('data:image/png;base64,' + PNG.toString('base64')), { type: 'nonsense', content: [] }, { type: 'blk', attrs: { t: 'p' }, content: [{ type: 'line', content: [{ type: 'text', text: 'Go', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }] }] })
  assert.deepEqual([r.title, r.kind], ['Launch plan', 'page'])
  assert.equal(pages.get(r.id)!.opt.src, url)
  const srcs = async () => { const out: string[] = []; const { walkDoc } = await import('../shared/schema.ts'); walkDoc(await body(me, r.id), (n: any) => { if (n.type === 'media') out.push(n.attrs.src) }); return out }
  await until(async () => (await srcs())[0].startsWith('/f/') && (pages.get(r.id)!.icon as any)?.v.startsWith('/f/'), 'the picture and the icon are here')
  const [a, b, c, d] = await srcs()
  assert.match(a, /^\/f\/[0-9a-z]+\/photo\.png$/); assert.match(d, /^\/f\/[0-9a-z]+\/.+\.png$/)
  // What is not a picture, or is not there, keeps pointing at where it was.
  assert.deepEqual([b, c], [at + '/fake.jpg', at + '/missing.png'])
  const got = await fetch(app.base + a, { headers: { cookie: me.cookie } })
  assert.deepEqual([got.status, got.headers.get('content-type'), Buffer.from(await got.arrayBuffer()).equals(PNG)], [200, 'image/png', true])
  assert.equal((await fetch(app.base + a)).status, 404)
  const { toHtml } = await import('../shared/render.ts')
  assert.ok(!toHtml((await body(me, r.id)).content, {} as any).includes('javascript:'))
})
test('the same page is known again, by those who may see it', async () => {
  const again = await me.call('clip.read', { ws: me.ws, url: at + '/post?id=7&utm_campaign=x', known: true })
  assert.deepEqual([again.had.length, again.had[0].title, again.html], [1, 'Launch plan', undefined])
  assert.deepEqual((await dana.call('clip.read', { ws: dana.ws, url: at + '/post?id=7', known: true })).had, [])
  await me.call('page.trash', { ids: [again.had[0].id] })
  assert.deepEqual((await me.call('clip.read', { ws: me.ws, url: at + '/post?id=7', known: true })).had, [])
  await refused(() => me.call('clip.read', { ws: 'someone-elses', url: at + '/post' }), 'no_access')
})
test('a table gets a row with the address in its own column', async () => {
  const p = await me.call('page.create', { ws: me.ws, space, kind: 'db', title: 'Reading', props: [
    { id: 'title', name: 'Name', type: 'title' }, { id: 'link', name: 'Link', type: 'url' }, { id: 'tag', name: 'Tags', type: 'multi', opts: [{ id: 'a', name: 'Design', color: 'blue' }] }, { id: 'cost', name: 'Cost', type: 'number' }, { id: 'f', name: 'F', type: 'formula', expr: '1' }] })
  const c = await me.call('clip.cols', { db: p.id })
  assert.deepEqual(c.props.map((x: any) => x.id), ['link', 'tag', 'cost'])
  const r = await me.call('clip.save', { db: p.id, url: at + '/post', title: 'Launch plan', props: { tag: ['a'], f: 5 }, blocks: [line('Hello')] })
  const row = pages.get(r.id)!
  assert.deepEqual([row.parent, row.props.link, row.props.tag, row.props.f, r.kind], [p.id, at + '/post', ['a'], undefined, 'row'])
  assert.match(JSON.stringify(await body(me, r.id)), /Hello/)
  // The address somebody typed in themselves stays.
  assert.equal(pages.get((await me.call('clip.save', { db: p.id, url: at + '/post', title: 'x', props: { link: 'https://example.com' }, blocks: [] })).id)!.props.link, 'https://example.com')
  // Tables that start every row from a template keep it, and what was saved comes under it.
  const t = await me.call('row.add', { db: p.id, title: 'Note', isTpl: true, tpl: null, blocks: [line('My thoughts')] })
  await me.call('db.set', { id: p.id, settings: { defTpl: t.id } })
  const both = JSON.stringify(await body(me, (await me.call('clip.save', { db: p.id, url: at + '/post', title: 'y', blocks: [line('Hello')] })).id))
  assert.ok(both.indexOf('My thoughts') > 0 && both.indexOf('Hello') > both.indexOf('My thoughts'))
})
test('nobody saves where they may not write, or fills what is kept from them', async () => {
  const p = await me.call('page.create', { ws: me.ws, space, kind: 'db', title: 'Costs', props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'link', name: 'Link', type: 'url' }, { id: 'pay', name: 'Pay', type: 'number' }] })
  const own = await me.call('page.create', { ws: me.ws, title: 'Mine' })
  await refused(() => dana.call('clip.save', { parent: own.id, url: at + '/post', title: 'x', blocks: [] }), 'no_access')
  await refused(() => dana.call('clip.cols', { db: own.id }))
  await me.call('share.restrict', { id: p.id, on: true, keep: false })
  await refused(() => dana.call('clip.save', { db: p.id, url: at + '/post', title: 'x', blocks: [] }), 'no_access')
  await refused(() => dana.call('clip.cols', { db: p.id }), 'no_access')
  await me.call('share.set', { id: p.id, kind: 'user', sid: dana.id, level: 'edit' })
  await me.call('prop.set', { db: p.id, id: 'pay', patch: { access: { view: [me.id], edit: [me.id] } } })
  assert.deepEqual((await dana.call('clip.cols', { db: p.id })).props.map((x: any) => x.id), ['link'])
  const r = await dana.call('clip.save', { db: p.id, url: at + '/post', title: 'x', props: { pay: 5 }, blocks: [] })
  assert.deepEqual([pages.get(r.id)!.props.link, pages.get(r.id)!.props.pay], [at + '/post', undefined])
})
