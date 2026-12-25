import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { boot, invited, nap, Person, refused } from './kit.ts'

const app = await boot(4341)
const { B, N, T, cols, docText, table } = await import('../shared/schema.ts')
const { readDoc, writeDoc } = await import('../server/docs.ts')
const { pages, dbs, viewList } = await import('../server/store.ts')
const { ZipIn } = await import('../server/zip.ts')
const { readCsv } = await import('../shared/csv.ts')
const { PNG } = await import('./notion-sample.ts')
after(() => app.done())
const me = new Person(app.base)
await me.post('/api/setup', { name: 'Dana Reyes', email: 'dana@example.com', password: 'password1', ws: 'Test' })
await me.start()
const at = (n: string) => path.join(app.dir, n)

/* ---------- a page with one of everything ---------- */
const up = async (name: string, data: Buffer) => (await (await fetch(`${app.base}/api/upload?ws=${me.ws}&name=${encodeURIComponent(name)}`, { method: 'POST', body: new Uint8Array(data), headers: { cookie: me.cookie, origin: app.base } })).json()) as any
const pic = await up('صورة المكتب.png', PNG), brief = await up('brief.pdf', Buffer.from('%PDF-1.4 test'))
const home = await me.call('page.create', { ws: me.ws, title: 'خطة الإطلاق', icon: { t: 'emoji', v: '🚀' } })
const sub = await me.call('page.create', { parent: home.id, title: 'Notes: A/B "test"?', icon: { t: 'icon', v: 'book', c: 'blue' } })
const base = await me.call('page.create', { parent: home.id, kind: 'db', title: 'المهام', inline: true })
const other = await me.call('page.create', { parent: home.id, kind: 'db', title: 'Clients' })
await me.call('page.set', { id: home.id, cover: { t: 'grad', v: 'lilac' }, opt: { font: 'serif' } })
const add = async (db: string, type: string, name: string, extra: any = {}) => { const r = await me.call('prop.add', { db, type, name, ...extra }); return (r.id || r.prop?.id || dbs.get(db)!.props.find((p) => p.name === name)!.id) as string }
const P = {
  st: await add(base.id, 'status', 'الحالة'), pr: await add(base.id, 'select', 'Priority'), due: await add(base.id, 'date', 'الميعاد'), n: await add(base.id, 'number', 'Hours'), who: await add(base.id, 'person', 'Owner'),
  ok: await add(base.id, 'checkbox', 'Done'), f: await add(base.id, 'files', 'Files'), web: await add(base.id, 'url', 'Link'), secret: await add(base.id, 'text', 'Salary'), cl: await add(base.id, 'relation', 'Client', { prop: { relation: { db: other.id } } }),
}
await me.call('prop.set', { db: base.id, id: P.pr, patch: { opts: [{ id: 'high', name: 'High', color: 'red' }, { id: 'low', name: 'Low', color: 'blue' }] } })
const opt = (p: string, i: number) => dbs.get(base.id)!.props.find((x) => x.id === p)!.opts![i].id
const cl = await me.call('row.add', { db: other.id, title: 'نخيل' })
const r1 = await me.call('row.add', { db: base.id, title: 'اكتب النص', props: { [P.st]: opt(P.st, 1), [P.pr]: opt(P.pr, 0), [P.due]: { s: '2027-01-04', e: '2027-01-09' }, [P.n]: 3.5, [P.who]: [me.id], [P.ok]: true, [P.f]: [{ url: brief.url, name: 'brief.pdf', size: 13 }], [P.web]: 'https://example.com/a', [P.secret]: '=HYPERLINK("x")', [P.cl]: [cl.id] } })
await me.call('row.add', { db: base.id, title: 'Empty row', props: { [P.due]: { s: '2027-02-01T10:30' } } })
writeDoc(r1.id, { type: 'doc', content: [B('p', 'تفاصيل الصف هنا')] }, me.id)
pages.get(r1.id)!.empty = false
await me.call('page.set', { id: cl.id, icon: { t: 'emoji', v: '🌴' } })
await me.call('page.set', { id: r1.id, icon: { t: 'icon', v: 'pencil', c: 'green' } })
const linked = N('db', { db: base.id, link: true })
writeDoc(home.id, { type: 'doc', content: [
  B('callout', 'الهدف: **12 ألف** عميل', [B('p', 'سطر جوه')], { icon: { t: 'icon', v: 'target', c: 'red' }, c: 'orange_background' }), B('callout', 'No icon here', null, { icon: 'none' }),
  B('h1', 'First heading'), B('p', [T('نص عادي '), T('bold', 'b'), T(' and '), T('red', ['fg', { c: 'red' }]), T(' '), T('marked', ['bg', { c: 'yellow' }]), T(' '), T('code()', 'code'), T(' '), T('site', ['link', { href: 'https://example.com/x?a=1&b=2' }]), { type: 'br' }, T('line two', 'i', 'u', 's')]),
  B('p', 'Parent', [B('p', 'Child', [B('bullet', 'Grandchild')])]), B('bullet', 'One', [B('bullet', 'Under one')]), B('bullet', 'Two', null, { c: 'blue' }), B('number', 'First', null, { st: 4 }), B('number', 'Second'), B('todo', 'Done thing', null, { chk: true }), B('todo', 'Open thing', [B('p', 'why')]),
  B('toggle', 'More', [B('p', 'hidden text')]), B('h2', 'Folding', [B('p', 'inside heading')], { tog: true }), B('quote', 'Said once', [B('p', 'and again')]), N('divider'), N('toc'),
  N('pre', { lang: 'javascript', cap: 'The code' }, [T('const a = "<b>" && 1\nreturn a')]), N('math', { tex: '\\frac{a}{b} = \\sqrt{x^2}' }), B('p', [T('So '), { type: 'imath', attrs: { tex: 'E=mc^2' } }, T(' holds, says '), { type: 'mention', attrs: { k: 'user', id: me.id, text: 'Dana Reyes' } }, T(' on '), { type: 'mention', attrs: { k: 'date', d: { s: '2027-01-04T10:30' }, text: '' } }, T(' in '), { type: 'mention', attrs: { k: 'page', id: sub.id, text: 'x' } }]),
  N('media', { k: 'image', src: pic.url, name: 'صورة المكتب.png', cap: 'المكتب الجديد', w: 320 }), N('media', { k: 'pdf', src: brief.url, name: 'brief.pdf', size: 13 }), N('bookmark', { url: 'https://example.com', title: 'Example', desc: 'A site' }), N('embed', { url: 'https://www.youtube.com/watch?v=abc', kind: 'youtube' }),
  cols([B('p', 'Left')], [B('p', 'Right')]), N('tabs', {}, [{ type: 'tab', attrs: { label: 'Tab A' }, content: [B('p', 'in A')] }, { type: 'tab', attrs: { label: 'Tab B' }, content: [B('p', 'in B')] }]),
  table([['Name', 'Value'], ['One', '1'], ['Two | three', '2']]), N('page', { pid: sub.id }), N('db', { db: base.id }), linked, N('db', { db: other.id }),
] }, me.id)
writeDoc(sub.id, { type: 'doc', content: [B('p', [T('Back to '), { type: 'mention', attrs: { k: 'page', id: home.id, text: '' } }]), N('media', { k: 'image', src: pic.url, name: 'صورة المكتب.png' })] }, me.id)

const get = async (q: string, p = me) => { const r = await fetch(`${app.base}/api/export?${q}`, { headers: { cookie: p.cookie } }); const b = Buffer.from(await r.arrayBuffer()); if (!r.ok) throw new Error(JSON.parse(b.toString()).error); return { b, type: r.headers.get('content-type')!, name: decodeURIComponent(/UTF-8''(.+)/.exec(r.headers.get('content-disposition') || '')?.[1] || '') } }
const unzip = (b: Buffer) => { fs.writeFileSync(at('x.zip'), b); const z = new ZipIn(at('x.zip')); const m = new Map(z.list.map((e) => [e.name, z.read(e)])); z.close(); return m }
/** The same page after a trip: ids differ, what is said does not. */
const bare = (id: string) => {
  const name = (x: string) => pages.get(x)?.title ?? x
  const f = (n: any): any => {
    if (Array.isArray(n)) return n.map(f)
    const a = { ...(n.attrs || {}) }
    delete a.id; delete a.uid
    if (n.type === 'mention') { a.name = a.k === 'date' ? '' : a.k === 'user' ? a.id : name(n.attrs.id); delete a.text; if (a.k === 'date') a.d = { s: a.d.s, ...(a.d.e ? { e: a.d.e } : {}) } }
    if (a.pid) a.pid = name(a.pid)
    if (a.db) a.db = name(a.db)
    if (n.type === 'media') { a.src = decodeURIComponent(a.src.split('/').pop()); delete a.size; delete a.mime; delete a.alt }
    if (n.type === 'pre') { delete a.view; delete a.wrap }
    if (a.t === 'callout') a.c ||= 'gray_background'
    for (const k of Object.keys(a)) if (a[k] == null || a[k] === '' || a[k] === false) delete a[k]
    return { type: n.type, ...(Object.keys(a).length ? { a } : {}), ...(n.text ? { text: n.text } : {}), ...(n.marks?.length ? { marks: n.marks.map((m: any) => m.type + (m.attrs?.c || m.attrs?.href || '')).sort() } : {}), ...(n.content ? { c: f(n.content) } : {}) }
  }
  return f(readDoc(id).content)
}
async function bring(b: Buffer) {
  const r: any = await (await fetch(`${app.base}/api/import?ws=${me.ws}&name=back.zip`, { method: 'POST', body: new Uint8Array(b), headers: { cookie: me.cookie, origin: app.base } })).json()
  const until = async (s: string[]) => { for (let i = 0; i < 200; i++) { const j = await me.call('import.get', { id: r.id }); if (s.includes(j.state)) return j; await nap(30) } throw new Error('too slow') }
  const j = await until(['ready', 'fail'])
  assert.equal(j.state, 'ready', j.err)
  await me.call('import.run', { id: r.id })
  const d = await until(['done', 'fail'])
  assert.equal(d.state, 'done', d.err)
  return d
}

test('HTML with everything under it, and back in again', async () => {
  const x = await get(`id=${home.id}&as=html&sub=1`)
  assert.equal(x.type, 'application/zip'); assert.equal(x.name, 'خطة الإطلاق.zip')
  const z = unzip(x.b)
  assert.deepEqual([...z.keys()].sort(), ['خطة الإطلاق.html', 'خطة الإطلاق/Clients.html', 'خطة الإطلاق/Notes A B test.html', 'خطة الإطلاق/brief.pdf', 'خطة الإطلاق/المهام.html', 'خطة الإطلاق/المهام/اكتب النص.html', 'خطة الإطلاق/صورة المكتب.png'].sort(), 'each file is there once')
  const h = z.get('خطة الإطلاق.html')!.toString()
  assert.ok(h.includes('href="' + ['خطة الإطلاق', 'Notes A B test.html'].map(encodeURIComponent).join('/') + '"'), 'links lead to the files beside it')
  assert.ok(!/\/f\/[0-9a-z]+\//.test(h), 'nothing points back at the app for a file that came along')
  assert.ok(h.includes('<annotation encoding="application/x-tex">\\frac{a}{b}'), 'equations are drawn')
  const d = await bring(x.b)
  assert.equal(d.made.length, 1)
  const n = pages.get(d.made[0])!, kids = [...pages.values()].filter((p) => p.parent === n.id && !p.trashed)
  assert.deepEqual([n.title, n.icon, n.cover, n.opt.font], ['خطة الإطلاق', { t: 'emoji', v: '🚀' }, { t: 'grad', v: 'lilac' }, 'serif'])
  assert.deepEqual(kids.map((k) => [k.kind, k.title]).sort(), [['db', 'Clients'], ['db', 'المهام'], ['page', 'Notes: A/B "test"?']])
  assert.deepEqual(kids.find((k) => k.kind === 'page')!.icon, { t: 'icon', v: 'book', c: 'blue' })
  assert.deepEqual(bare(n.id), bare(home.id))
  const D = dbs.get(kids.find((k) => k.title === 'المهام')!.id)!, p = (s: string) => D.props.find((q) => q.name === s)!, rows = [...pages.values()].filter((q) => q.parent === D.id && !q.trashed), a = rows.find((q) => q.title === 'اكتب النص')!, e = rows.find((q) => q.title === 'Empty row')!
  assert.ok(D.settings.inline); assert.equal(rows.length, 2)
  assert.deepEqual([p('الحالة').type, p('Priority').type, p('الميعاد').type, p('Hours').type, p('Owner').type, p('Done').type, p('Files').type, p('Link').type, p('Client').type], ['status', 'select', 'date', 'number', 'person', 'checkbox', 'files', 'url', 'relation'])
  assert.deepEqual([a.props[p('الميعاد').id], a.props[p('Hours').id], a.props[p('Owner').id], a.props[p('Done').id], a.props[p('Link').id], a.props[p('Salary').id]], [{ s: '2027-01-04', e: '2027-01-09' }, 3.5, [me.id], true, 'https://example.com/a', '=HYPERLINK("x")'])
  assert.deepEqual(e.props[p('الميعاد').id], { s: '2027-02-01T10:30' })
  assert.equal(p('Priority').opts!.find((o) => o.id === a.props[p('Priority').id])!.color, 'red')
  assert.deepEqual((a.props[p('Client').id] as string[]).map((i) => pages.get(i)!.title), ['نخيل'], 'a relation finds a row that has no page of its own')
  assert.equal((a.props[p('Files').id] as any)[0].name, 'brief.pdf')
  assert.match(docText(readDoc(a.id)), /تفاصيل الصف/)
  const palm = pages.get((a.props[p('Client').id] as string[])[0])!
  assert.deepEqual([a.icon, palm.title, palm.icon], [{ t: 'icon', v: 'pencil', c: 'green' }, 'نخيل', { t: 'emoji', v: '🌴' }], 'an icon goes beside the name, not into it')
  assert.equal(viewList(D.id).filter((v) => v.type === 'table').length, 1)
  await me.call('import.undo', { id: d.id })
})
test('Markdown with CSV tables', async () => {
  const z = unzip((await get(`id=${home.id}&as=md&sub=1`)).b)
  assert.deepEqual([...z.keys()].filter((k) => /\.(md|csv)$/.test(k)).sort(), ['خطة الإطلاق.md', 'خطة الإطلاق/Clients.csv', 'خطة الإطلاق/Notes A B test.md', 'خطة الإطلاق/المهام.csv', 'خطة الإطلاق/المهام/اكتب النص.md'].sort())
  const m = z.get('خطة الإطلاق.md')!.toString()
  assert.match(m, /^# 🚀 خطة الإطلاق\n/); for (const w of ['- [x] Done thing', '\n4. First\n5. Second', '```javascript\nconst a = "<b>" && 1', '$$\n\\frac', '| Two \\| three | 2 |']) assert.ok(m.includes(w), w)
  const c = readCsv(z.get('خطة الإطلاق/المهام.csv')!.toString())
  const row = Object.fromEntries(c[0].map((k, i) => [k, c[1][i]]))
  assert.deepEqual([row['الميعاد'], row.Hours, row.Done, row.Client, row.Owner], ['2027-01-04 → 2027-01-09', '3.5', '✓', 'نخيل', 'Dana Reyes'])
  assert.equal(row.Salary, `'=HYPERLINK("x")`, 'a spreadsheet must not run what someone typed')
  assert.ok(z.has('خطة الإطلاق/' + row.Files), row.Files)
  assert.match(z.get('خطة الإطلاق/المهام/اكتب النص.md')!.toString(), /الميعاد: 2027-01-04[\s\S]*تفاصيل الصف هنا/)
})
test('one page is one file, with its pictures inside it', async () => {
  const x = await get(`id=${sub.id}&as=html`)
  assert.equal(x.type, 'text/html; charset=utf-8'); assert.equal(x.name, 'Notes A B test.html')
  assert.ok(x.b.toString().includes('src="data:image/png;base64,' + PNG.toString('base64')))
  assert.ok((await get(`id=${home.id}&as=html`)).type === 'application/zip', 'a page with a document attached needs a folder')
  const c = await get(`id=${base.id}&as=csv`)
  assert.equal(c.name, 'المهام.csv'); assert.equal(readCsv(c.b.toString()).length, 3)
  const p = (await get(`id=${home.id}&as=print&sub=1&dir=wide`)).b.toString()
  assert.match(p, /@page\{size:A4 landscape/); assert.equal(p.match(/<article /g)!.length, 4, 'a database drawn in its page is not printed twice')
})
test('Word', async () => {
  const x = await get(`id=${home.id}&as=docx&sub=1`), z = unzip(x.b)
  assert.equal(x.name, 'خطة الإطلاق.docx')
  const doc = z.get('word/document.xml')!.toString()
  for (const [n, re] of Object.entries({ equation: /<m:f><m:num>/, heading: /<w:pStyle w:val="Heading1"\/>/, 'right to left': /<w:bidi\/>/, 'two columns': /<w:gridCol w:w="4819"\/><w:gridCol w:w="4819"\/>/ })) assert.ok(re.test(doc), n)
  assert.ok(z.get('word/numbering.xml')!.toString().includes('<w:startOverride w:val="4"/>'))
  const ids = [...doc.matchAll(/w:anchor="([^"]+)"/g)].map((m) => m[1]), marks = new Set([...doc.matchAll(/w:name="([^"]+)"/g)].map((m) => m[1]))
  for (const i of ids) assert.ok(marks.has(i), 'a link inside the file leads somewhere: ' + i)
  const rel = z.get('word/_rels/document.xml.rels')!.toString()
  for (const m of doc.matchAll(/r:(?:id|embed)="(rId\d+)"/g)) assert.ok(rel.includes(`Id="${m[1]}"`), m[1])
  const mammoth: any = (await import('mammoth')).default
  const t = (await mammoth.extractRawText({ buffer: x.b })).value
  for (const w of ['خطة الإطلاق', 'First heading', 'Grandchild', 'اكتب النص', 'تفاصيل الصف هنا', 'in B', 'Two | three', 'Dana Reyes']) assert.ok(t.includes(w), w)
})
test('nobody takes out more than they can see', async () => {
  const lee = await invited(me, 'Lee'), out = new Person(app.base)
  await refused(() => get(`id=${home.id}&as=html`, out), 'sign_in')
  await refused(() => get(`id=${home.id}&as=html`, lee), 'not_found').catch(() => refused(() => get(`id=${home.id}&as=html`, lee)))
  await me.call('share.set', { id: home.id, kind: 'user', sid: lee.id, level: 'view' })
  await me.call('share.restrict', { id: sub.id, on: true }).catch(() => {})
  await me.call('prop.set', { db: base.id, id: P.secret, patch: { access: { view: [me.id] } } })
  const x = unzip((await get(`id=${home.id}&as=html&sub=1`, lee)).b), all = [...x.values()].map((b) => b.toString()).join('\n')
  assert.ok(!all.includes('HYPERLINK') && !all.includes('Salary'), 'a hidden column stays hidden')
  assert.ok(!unzip((await get(`id=${home.id}&as=md&sub=1`, lee)).b).get('خطة الإطلاق/المهام.csv')!.toString().includes('Salary'))
  const i = await me.call('export.info', { id: home.id })
  assert.deepEqual([i.pages, i.dbs, i.rows, i.db], [2, 2, 3, false])
  await me.call('ws.set', { id: me.ws, settings: { noExport: true } })
  await refused(() => get(`id=${home.id}&as=html`), 'no_export')
  await refused(() => get(`ws=${me.ws}&as=html`), 'no_export')
  await me.call('ws.set', { id: me.ws, settings: { noExport: false } })
  const w = unzip((await get(`ws=${me.ws}&as=html`)).b)
  assert.ok(w.has('index.html') && [...w.keys()].some((k) => k.endsWith('/خطة الإطلاق.html')))
})
