import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { boot, nap, Person } from './kit.ts'

const app = await boot(4321)
const { htmlFiles, mdFiles, zipOf, PNG } = await import('./notion-sample.ts')
const { docText } = await import('../shared/schema.ts')
after(() => app.done())
const me = new Person(app.base)
await me.post('/api/setup', { name: 'Dana Reyes', email: 'dana@example.com', password: 'password1', ws: 'Test' })
await me.start()
const at = (n: string) => path.join(app.dir, n)
async function send(files: { name: string; data: Buffer }[]) {
  let j: any
  for (const [i, f] of files.entries()) {
    const r = await fetch(`${app.base}/api/import?ws=${me.ws}&name=${encodeURIComponent(f.name)}${j ? '&job=' + j.id : ''}${i < files.length - 1 ? '&more' : ''}`, { method: 'POST', body: new Uint8Array(f.data), headers: { cookie: me.cookie, origin: app.base, 'content-type': 'application/octet-stream' } })
    j = await r.json()
    if (!r.ok) throw new Error(j.error)
  }
  return until(j.id, ['ready', 'fail'])
}
async function until(id: string, states: string[]) { for (let i = 0; i < 200; i++) { const j = await me.call('import.get', { id }); if (states.includes(j.state)) return j; await nap(30) } throw new Error('too slow') }
async function run(id: string, a: any = {}) { await me.call('import.run', { id, ...a }); return until(id, ['done', 'fail', 'stop']) }
const open = (id: string) => me.call('page.open', { id })
const body = async (id: string) => JSON.parse((await import('../server/db.ts')).get('SELECT json FROM docs WHERE id=?', id)?.json || '{}')
const kidsBy = async (parent: string) => { const { pages } = await import('../server/store.ts'); return [...pages.values()].filter((p) => p.parent === parent && !p.trashed) }
const { pages, dbs, viewList } = await import('../server/store.ts')

/** Both of Notion's formats must give the same workspace. */
async function check(root: string, html: boolean) {
  const home = pages.get(root)!
  assert.equal(home.title, 'Team Home')
  const under = await kidsBy(root)
  assert.deepEqual(under.map((p) => p.title).sort(), ['Notes', 'Projects', 'Tasks'])
  const pr = under.find((p) => p.title === 'Projects')!, ta = under.find((p) => p.title === 'Tasks')!, no = under.find((p) => p.title === 'Notes')!
  assert.equal(pr.kind, 'db'); assert.equal(ta.kind, 'db'); assert.equal(no.kind, 'page')
  assert.deepEqual((await kidsBy(no.id)).map((p) => p.title), ['Deep page'])
  const P = dbs.get(pr.id)!, T = dbs.get(ta.id)!
  const p = (n: string) => P.props.find((x) => x.name === n)!, t = (n: string) => T.props.find((x) => x.name === n)!
  assert.deepEqual([p('Status').type, p('Priority').type, p('Dates').type, p('Owner').type, p('Brief').type, p('Tasks').type, p('Site').type, p('Tags').type], ['status', 'select', 'date', 'person', 'files', 'relation', 'url', 'multi'])
  assert.deepEqual([t('Done').type, t('Hours').type, t('Project').type], ['checkbox', 'number', 'relation'])
  assert.equal(p('Tasks').relation!.db, ta.id)
  assert.equal(p('Tasks').relation!.back, t('Project').id)
  assert.equal(t('Project').relation!.back, p('Tasks').id)
  const rows = await kidsBy(pr.id), web = rows.find((r) => r.title === 'Website redesign')!, mob = rows.find((r) => r.title === 'Mobile app')!
  assert.equal(rows.length, 2)
  assert.deepEqual(web.props[p('Dates').id], { s: '2027-01-11', e: '2027-01-25' })
  assert.deepEqual(mob.props[p('Dates').id], { s: '2027-02-02T10:00' })
  assert.equal(p('Status').opts!.find((o) => o.id === web.props[p('Status').id])!.name, 'In progress')
  assert.equal(p('Status').opts!.find((o) => o.id === mob.props[p('Status').id])!.group, 'todo')
  assert.deepEqual(web.props[p('Owner').id], [me.id])
  assert.equal(mob.props[p('Owner').id], undefined)
  assert.equal((web.props[p('Brief').id] as any)[0].name, 'brief.pdf')
  const tasks = await kidsBy(ta.id)
  assert.equal(tasks.length, 3)
  assert.deepEqual((web.props[p('Tasks').id] as string[]).map((x) => pages.get(x)!.title).sort(), ['Pick colours', 'Write copy'])
  assert.equal(tasks.find((x) => x.title === 'Write copy')!.props[t('Hours').id], 3.5)
  assert.equal(tasks.find((x) => x.title === 'Write copy')!.props[t('Done').id], true)
  const wb = await body(web.id)
  const pic = JSON.stringify(wb).match(/"src":"(\/f\/[^"]+)"/)![1]
  const got = await fetch(app.base + pic, { headers: { cookie: me.cookie } })
  assert.equal(got.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), PNG)
  assert.match(docText(wb), /Goal[\s\S]*Faster and clearer/)
  assert.doesNotMatch(docText(wb), /Priority: High/)
  const hb = await body(root), s = JSON.stringify(hb)
  assert.match(docText(hb), /Welcome everyone/)
  assert.ok(s.includes(`"k":"page","id":"${web.id}"`), 'a notion.so link to an imported page becomes a mention')
  assert.equal(hb.content.flatMap((x: any) => JSON.stringify(x).match(/"type":"db"/g) || []).length, html ? 1 : 2)
  return { pr, ta, web, wb, home, hb, no, P, T, p, t }
}

test('a Notion HTML export', async () => {
  await zipOf(htmlFiles(), at('n.zip'))
  const j = await send([{ name: 'Export-1.zip', data: fs.readFileSync(at('n.zip')) }])
  assert.equal(j.state, 'ready', j.err)
  assert.deepEqual(j.count, { pages: 3, dbs: 2, rows: 5 })
  assert.deepEqual(j.roots.map((r: any) => r.title), ['Team Home'])
  assert.deepEqual(j.people.map((p: any) => [p.name, !!p.uid]), [['Dana Reyes', true], ['Someone Else', false]])
  assert.ok(j.notes.find((n: any) => n.k === 'formula_flat'))
  const d = await run(j.id)
  assert.equal(d.state, 'done', d.err)
  const { P, T, p, t, wb, home, no, ta, hb } = await check(d.made[0], true)
  assert.deepEqual(home.icon, { t: 'emoji', v: '🏠' })
  assert.deepEqual(home.cover, { t: 'grad', v: 'lilac' })
  assert.equal(no.opt.font, 'serif')
  assert.deepEqual(no.icon, { t: 'icon', v: 'book', c: 'blue' })
  assert.equal(p('Priority').opts!.find((o) => o.name === 'High')!.color, 'red')
  assert.equal(p('Status').opts!.find((o) => o.name === 'In progress')!.color, 'blue')
  assert.equal(p('Progress').type, 'number')
  assert.ok(T.settings.dep && T.settings.dep.blockedBy === t('Blocked by').id && T.settings.dep.blocking === t('Blocking').id)
  assert.ok(T.settings.inline && !P.settings.inline)
  // The project page shows some of the tasks: a view of the same database, not a copy.
  const link = JSON.stringify(wb).match(/\{"id":"([0-9a-z]+)","db":"([0-9a-z]+)","link":true\}/)!
  assert.equal(link[2], ta.id)
  assert.equal(viewList(link[1]).length, 1)
  assert.equal(viewList(link[1])[0].name, 'Tasks of this project')
  const cols = hb.content.find((x: any) => x.type === 'cols')
  assert.equal(cols.content.length, 2)
  // Take it back.
  await me.call('import.undo', { id: j.id })
  assert.ok(pages.get(d.made[0])!.trashed)
})
test('a Notion Markdown and CSV export', async () => {
  await zipOf(mdFiles(), at('m.zip'))
  const j = await send([{ name: 'Export-2.zip', data: fs.readFileSync(at('m.zip')) }])
  assert.equal(j.state, 'ready', j.err)
  assert.deepEqual(j.count, { pages: 3, dbs: 2, rows: 5 })
  const d = await run(j.id)
  assert.equal(d.state, 'done', d.err)
  const { hb } = await check(d.made[0], false)
  assert.ok(JSON.stringify(hb).includes('"type":"imath","attrs":{"tex":"x^2"}'))
})
test('people who join later can still be matched', async () => {
  const j = (await me.call('import.jobs', { ws: me.ws })).find((x: any) => x.name === 'Export-2.zip')
  assert.equal(j.left, 1)
  const full = await me.call('import.get', { id: j.id })
  const k = full.people.find((p: any) => p.name === 'Someone Else').key
  const r = await me.call('import.people', { id: j.id, map: { [k]: me.id } })
  assert.equal(r.n, 1)
  const pr = [...pages.values()].find((p) => p.title === 'Mobile app' && !p.trashed && pages.get(p.parent!)?.title === 'Projects' && !pages.get(pages.get(p.parent!)!.parent!)!.trashed)!
  const own = dbs.get(pr.parent!)!.props.find((p) => p.name === 'Owner')!
  assert.deepEqual(pr.props[own.id], [me.id])
})

test('straight from Notion with a key', async () => {
  const { notionApi, stats } = await import('./notion-api.ts')
  Object.assign(process.env, { NOTION_URL: 'http://127.0.0.1:4322/v1', NOTION_GAP: '1' })
  const api = await notionApi(4322)
  try {
    await assert.rejects(me.call('import.notion', { ws: me.ws, token: 'ntn_wrong_key_wrong_key_0001' }), /notion_key/)
    const j = await until((await me.call('import.notion', { ws: me.ws, token: 'ntn_made_up_key_for_tests_0001' })).id, ['ready', 'fail'])
    assert.equal(j.state, 'ready', j.err); assert.equal(j.name, 'Acme')
    const it = (t: string) => j.tree.items.find((x: any) => x.title === t)
    assert.equal(it('Product hub').up, null); assert.equal(it('Handbook').up, it('Product hub').id); assert.equal(it('Projects').kind, 'db'); assert.equal(it('Projects').up, it('Product hub').id)
    assert.equal(it('Website redesign'), undefined, 'rows are not listed as pages')
    const d = await run(j.id, { pick: ['page:' + it('Product hub').id] })
    assert.equal(d.state, 'done', d.err)
    assert.ok(stats.limited > 0)
    const home = pages.get(d.made[0])!
    assert.equal(home.title, 'Product hub'); assert.deepEqual(home.icon, { t: 'emoji', v: '🚀' }); assert.equal(home.ct, Date.parse('2026-11-02T08:00:00Z'))
    const under = await kidsBy(home.id), by = (t: string) => under.find((p) => p.title === t)!
    const P = dbs.get(by('Projects').id)!, T = dbs.get(by('Tasks').id)!, pp = (n: string) => P.props.find((x) => x.name === n)!, tp = (n: string) => T.props.find((x) => x.name === n)!
    assert.equal(P.props[0].type, 'title')
    assert.equal(pp('Tasks').relation!.db, T.id); assert.equal(pp('Tasks').relation!.back, tp('Project').id); assert.equal(tp('Project').relation!.back, pp('Tasks').id)
    assert.deepEqual(pp('Status').opts!.map((o) => [o.name, o.group]), [['Not started', 'todo'], ['In progress', 'doing'], ['Shipped', 'done']])
    assert.deepEqual(pp('Done').rollup, { rel: pp('Tasks').id, prop: tp('Done').id, fn: 'percent_checked' })
    assert.equal(pp('Budget').num!.fmt, 'usd'); assert.deepEqual(pp('ID').uid, { prefix: 'PRJ' })
    const rows = await kidsBy(P.id), web = rows.find((r) => r.title === 'Website redesign')!, mob = rows.find((r) => r.title === 'Mobile app')!, tpl = rows.find((r) => r.tpl)!
    assert.equal(web.num, 7); assert.equal(P.next, 9)
    assert.deepEqual(web.props[pp('Owner').id], [me.id], 'matched by email')
    assert.deepEqual(mob.props[pp('Dates').id], { s: '2027-02-02T10:00' })
    assert.deepEqual((mob.props[pp('Tasks').id] as string[]).map((x) => pages.get(x)!.title), ['Fix login'])
    assert.match((web.props[pp('Files').id] as any)[0].url, /^\/f\//)
    assert.equal(tpl.title, 'New project'); assert.equal(P.settings.defTpl, tpl.id); assert.match(docText(await body(tpl.id)), /Agree on the brief/)
    // The formula reads and works here.
    const { envFor, Calc } = await import('../server/compute.ts')
    void envFor; void Calc
    const o = await me.call('db.open', { id: P.id })
    const live = o.rows.find((r: any) => r.id === web.id)
    assert.equal(live.c[pp('Done').id].v ?? live.c[pp('Done').id], 0.5)
    assert.equal(typeof (live.c[pp('Late').id]?.v ?? live.c[pp('Late').id]), 'boolean')
    const vs = viewList(P.id).filter((v) => !v.dash)
    assert.deepEqual(vs.map((v) => [v.type, v.name]), [['table', 'All'], ['board', 'By status'], ['timeline', 'Roadmap'], ['dashboard', 'Numbers']])
    assert.deepEqual(vs[0].cfg.sorts, [{ p: pp('Dates').id, d: 'desc' }]); assert.equal(vs[0].cfg.widths!.title, 320); assert.ok(vs[0].cfg.hidden!.includes(pp('Budget').id)); assert.equal(vs[0].cfg.wrap, true)
    assert.equal(vs[1].cfg.group!.p, pp('Status').id); assert.equal(vs[1].cfg.group!.hideEmpty, true)
    assert.deepEqual(vs[1].cfg.filter, { op: 'and', items: [{ p: pp('Status').id, c: 'not_in', v: [pp('Status').opts![2].id] }, { op: 'or', items: [{ p: pp('Dates').id, c: 'rel', v: { dir: 'this', n: 1, unit: 'month' } }, { p: pp('Budget').id, c: 'gt', v: 500 }] }] })
    assert.equal(vs[2].cfg.zoom, 'quarter'); assert.equal(vs[2].cfg.dateProp, pp('Dates').id)
    const widgets = viewList(P.id).filter((v) => v.dash === vs[3].id)
    assert.deepEqual(vs[3].cfg.dash!.rows[0].items.map((x) => x.view), widgets.map((w) => w.id)); assert.equal(widgets[0].cfg.chart!.kind, 'donut'); assert.deepEqual(widgets[1].cfg.chart!.y, { fn: 'sum', p: pp('Budget').id })
    const hb = await body(home.id), kinds = hb.content.map((x: any) => x.attrs?.t || x.type)
    assert.deepEqual(kinds, ['h1', 'p', 'callout', 'cols', 'todo', 'pre', 'media', 'embed', 'table', 'synced', 'page', 'page', 'db', 'button', 'tabs', 'bookmark', 'divider'])
    assert.match(hb.content[6].attrs.src, /^\/f\//)
    assert.equal(hb.content[13].attrs.acts[0].blocks[0].attrs.t, 'h2')
    const hand = await body(by('Handbook').id), hs = JSON.stringify(hand)
    assert.equal(hand.content[0].attrs.sid, hb.content[9].attrs.sid, 'the synced block is one block in two places')
    assert.ok(hs.includes(`/p/${web.id}`))
    const ln = hand.content.find((x: any) => x.type === 'db')
    assert.equal(ln.attrs.db, T.id); assert.equal(ln.attrs.link, true)
    assert.deepEqual(viewList(ln.attrs.id).map((v) => [v.type, v.name, v.cfg.filter]), [['list', 'Open ones', { op: 'and', items: [{ p: tp('Done').id, c: 'unchecked' }] }]])
    assert.deepEqual(d.notes.map((n: any) => n.k).sort(), ['block'])
  } finally { api.close() }
})

const X = (s: string) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + s
async function xlsx(to: string) {
  const cell = (r: string, v: any, s = 0) => (typeof v === 'string' ? `<c r="${r}" s="${s}" t="inlineStr"><is><t>${v}</t></is></c>` : `<c r="${r}" s="${s}"><v>${v}</v></c>`)
  await zipOf({
    '[Content_Types].xml': X('<Types/>'),
    'xl/workbook.xml': X('<workbook xmlns:r="r"><workbookPr/><sheets><sheet name="الحملات" sheetId="1" r:id="rId1"/><sheet name="Secret" sheetId="2" state="hidden" r:id="rId2"/><sheet name="Budget" sheetId="3" r:id="rId3"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': X('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Target="/xl/worksheets/sheet3.xml"/></Relationships>'),
    'xl/sharedStrings.xml': X('<sst><si><t>حملة العيد</t></si><si><r><t>حملة </t></r><r><t>الشتا</t></r></si></sst>'),
    'xl/styles.xml': X('<styleSheet><numFmts><numFmt numFmtId="164" formatCode="&quot;SAR&quot; #,##0"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy hh:mm"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="10"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>'),
    'xl/worksheets/sheet1.xml': X(`<worksheet><sheetData><row r="1">${cell('A1', 'تقرير الحملات 2027')}</row><row r="3">${cell('A3', 'الحملة')}${cell('B3', 'الحالة')}${cell('C3', 'البداية')}${cell('D3', 'نسبة الفتح')}${cell('E3', 'الميزانية')}${cell('F3', 'آخر تعديل')}${cell('G3', 'العميل')}</row>
      <row r="4"><c r="A4" t="s"><v>0</v></c>${cell('B4', 'شغالة')}${cell('C4', 46398, 1)}${cell('D4', 0.425, 2)}${cell('E4', 12000, 3)}${cell('F4', 46398.5, 4)}${cell('G4', 'Raha')}</row><row r="5"><c r="A5" t="s"><v>1</v></c>${cell('B5', 'خلصت')}${cell('C5', 46400, 1)}${cell('D5', 0.31, 2)}${cell('E5', 9000, 3)}</row><row r="6">${cell('A6', 'تالتة')}${cell('B6', 'شغالة')}</row></sheetData><mergeCells><mergeCell ref="G4:G5"/></mergeCells></worksheet>`),
    'xl/worksheets/sheet2.xml': X('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>no</t></is></c></row></sheetData></worksheet>'),
    'xl/worksheets/sheet3.xml': X(`<worksheet><sheetData><row r="1">${cell('A1', 'Item')}${cell('B1', 'Paid')}</row><row r="2">${cell('A2', 'Ads')}<c r="B2" t="b"><v>1</v></c></row><row r="3">${cell('A3', 'Tools')}<c r="B3" t="b"><v>0</v></c></row></sheetData></worksheet>`),
  }, to)
}
test('an Excel file with Arabic names, dates, money and merged cells', async () => {
  await xlsx(at('c.xlsx'))
  const j = await send([{ name: 'حملات.xlsx', data: fs.readFileSync(at('c.xlsx')) }])
  assert.equal(j.state, 'ready', j.err)
  assert.deepEqual(j.tables.map((t: any) => [t.title, t.rows, t.cols.map((c: any) => c.type + (c.fmt ? ':' + c.fmt : ''))]), [['الحملات', 3, ['title', 'status', 'date', 'number:percent', 'number:sar', 'date', 'select']], ['Budget', 2, ['title', 'checkbox']]])
  // The person leaves one column out and turns the client into tags.
  const cols = structuredClone(j.tables[0].cols)
  cols[6].type = 'multi'; cols[5].type = 'skip'
  const d = await run(j.id, { cols: { [j.tables[0].key]: cols } })
  assert.equal(d.state, 'done', d.err)
  const book = pages.get(d.made[0])!
  assert.equal(book.title, 'حملات')
  const first = (await kidsBy(book.id)).find((p) => p.title === 'الحملات')!, D = dbs.get(first.id)!, q = (n: string) => D.props.find((x) => x.name === n)!
  assert.deepEqual(D.props.map((p) => p.type), ['title', 'status', 'date', 'number', 'number', 'multi'])
  const r = (await kidsBy(first.id)).find((x) => x.title === 'حملة العيد')!, r2 = (await kidsBy(first.id)).find((x) => x.title === 'حملة الشتا')!
  assert.deepEqual(r.props[q('البداية').id], { s: '2027-01-11' }); assert.equal(r.props[q('نسبة الفتح').id], 0.425); assert.equal(r.props[q('الميزانية').id], 12000)
  assert.deepEqual(r2.props[q('العميل').id], r.props[q('العميل').id], 'the merged cell covers both rows')
  assert.equal(q('الحالة').opts!.find((o) => o.id === r2.props[q('الحالة').id])!.group, 'done')
})
test('a CSV from Arabic Windows, then more rows into the same database', async () => {
  const cp = (s: string) => Buffer.from([...s].map((c) => { const k = c.charCodeAt(0); if (k < 128) return k; for (let i = 128; i < 256; i++) if (new TextDecoder('windows-1256').decode(new Uint8Array([i])) === c) return i; return 63 }))
  const j = await send([{ name: 'عملاء.csv', data: cp('الاسم;المدينة;رقم الجوال\r\nأحمد;الرياض;0501234567\r\nمنى;جدة;0559876543\r\n') }])
  assert.deepEqual(j.tables[0].cols.map((c: any) => [c.name, c.type]), [['الاسم', 'title'], ['المدينة', 'select'], ['رقم الجوال', 'phone']])
  const d = await run(j.id)
  const id = d.made[0], D = dbs.get(id)!
  assert.deepEqual((await kidsBy(id)).map((r) => r.title), ['أحمد', 'منى'])
  const j2 = await send([{ name: 'more.csv', data: Buffer.from('المدينة,الاسم,ملاحظات\nالدمام,منى,اتنقلت\nأبها,سالم,جديد\n') }])
  const d2 = await run(j2.id, { into: id, key: true })
  assert.equal(d2.state, 'done', d2.err)
  const rows = await kidsBy(id), city = D.props.find((p) => p.name === 'المدينة')!, note = D.props.find((p) => p.name === 'ملاحظات')!
  assert.deepEqual(rows.map((r) => r.title), ['أحمد', 'منى', 'سالم'])
  assert.equal(city.opts!.find((o) => o.id === rows[1].props[city.id])!.name, 'الدمام')
  assert.equal(rows[2].props[note.id], 'جديد')
  // Taking it back also puts back what it changed, and the columns it brought, but not what somebody has written since.
  const j3 = await send([{ name: 'again.csv', data: Buffer.from('الاسم,المدينة,رقم الجوال,الفرع\nأحمد,تبوك,0500000000,شمال\nمنى,حائل,0511111111,غرب\n') }])
  assert.equal((await run(j3.id, { into: id, key: true })).added, 0)
  const now = await kidsBy(id), phone = D.props.find((p) => p.name === 'رقم الجوال')!, name = (r: any) => city.opts!.find((o) => o.id === r.props[city.id])?.name
  assert.deepEqual([name(now[0]), now[0].props[phone.id], name(now[1])], ['تبوك', '0500000000', 'حائل'])
  await me.call('row.set', { id: now[0].id, props: { [phone.id]: '0509999999' } })
  await me.call('import.undo', { id: j3.id })
  const after = await kidsBy(id)
  assert.deepEqual([name(after[0]), after[0].props[phone.id], name(after[1]), after[1].props[phone.id]], ['الرياض', '0509999999', 'الدمام', '0559876543'])
  assert.equal(D.props.some((p) => p.name === 'الفرع'), false)
  await me.call('import.undo', { id: j2.id })
  const end = await kidsBy(id)
  assert.deepEqual(end.map((r) => [r.title, name(r)]), [['أحمد', 'الرياض'], ['منى', 'جدة']])
  assert.equal(D.props.some((p) => p.name === 'ملاحظات'), false)
})
test('a folder of notes with links between them, and a Word file', async () => {
  await zipOf({ 'Vault/Start.md': '---\ntags: [a, b]\n---\nSee [[Alpha|the plan]] and [Beta](Projects/Beta.md).\n\n![[pic.png|200]]\n\n- [ ] call\n- [x] write\n\n```js\nlet a = 1\n```\n', 'Vault/Projects/Alpha.md': '# Alpha plan\n\n==Important== line one\nline two\n', 'Vault/Projects/Beta.md': 'Only text', 'Vault/pic.png': PNG, 'Vault/.obsidian/app.json': '{}' }, at('v.zip'))
  const j = await send([{ name: 'vault.zip', data: fs.readFileSync(at('v.zip')) }])
  assert.equal(j.state, 'ready', j.err)
  const d = await run(j.id)
  const v = pages.get(d.made[0])!
  assert.equal(v.title, 'Vault')
  const under = await kidsBy(v.id), st = under.find((p) => p.title === 'Start')!, pr = under.find((p) => p.title === 'Projects')!
  assert.deepEqual((await kidsBy(pr.id)).map((p) => p.title).sort(), ['Alpha plan', 'Beta'])
  const sb = JSON.stringify(await body(st.id)), alpha = (await kidsBy(pr.id)).find((p) => p.title === 'Alpha plan')!
  assert.ok(sb.includes(alpha.id) && /"src":"\/f\//.test(sb) && sb.includes('"lang":"javascript"') && sb.includes('"chk":true') && sb.includes('a, b'))
  await zipOf({
    '[Content_Types].xml': X('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels': X('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml': X('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>خطة يناير</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">كلام </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>مهم</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>'),
    'word/styles.xml': X('<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>'),
    'word/_rels/document.xml.rels': X('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
  }, at('w.docx'))
  const w = await send([{ name: 'plan.docx', data: fs.readFileSync(at('w.docx')) }])
  assert.equal(w.state, 'ready', w.err)
  const wd = await run(w.id), wp = pages.get(wd.made[0])!, wb = await body(wp.id)
  assert.equal(wp.title, 'خطة يناير')
  assert.deepEqual(wb.content.map((x: any) => x.attrs?.t || x.type), ['p', 'table'])
  assert.ok(JSON.stringify(wb).includes('"marks":[{"type":"b"}]'))
})
test('what cannot be read says why, and a stopped import leaves nothing behind', async () => {
  const bad = await send([{ name: 'x.zip', data: Buffer.from('not a zip at all, sorry') }])
  assert.equal(bad.state, 'fail'); assert.equal(bad.err, 'bad_zip')
  const none = await send([{ name: 'photo.png', data: PNG }])
  assert.equal(none.err, 'nothing_inside')
  const before = pages.size, files = (await import('../server/db.ts')).get('SELECT count(*) n FROM files')!.n
  const j = await send([{ name: 'Export-1.zip', data: fs.readFileSync(at('n.zip')) }])
  await me.call('import.stop', { id: j.id })
  assert.equal((await me.call('import.get', { id: j.id })).state, 'stop')
  assert.equal(pages.size, before); assert.equal((await import('../server/db.ts')).get('SELECT count(*) n FROM files')!.n, files)
  const guest = new Person(app.base)
  await assert.rejects(guest.call('import.get', { id: j.id }))
})
void http; void open
