import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { boot, invited, nap, Person, refused } from './kit.ts'
import { issue, jiraIssue, KEYS, outside, task, world } from './outside.ts'

const PORT = 4401, OUT = 4402, NOTION = 4403, away = `http://127.0.0.1:${OUT}`
Object.assign(process.env, { TZ_NAME: 'Asia/Riyadh', GITHUB_API_URL: away + '/gh', SPRINT_URL: away + '/sprint', SPRINT_PUBLIC_URL: 'https://sprint.example', TASKS_URL: away + '/tasks', TASKS_PUBLIC_URL: 'https://tasks.example', NOTION_URL: `http://127.0.0.1:${NOTION}/v1`, NOTION_GAP: '1', FEED_TICK: '100' })
const app = await boot(PORT), far = await outside(OUT)
const { dbs, kids, pages, views } = await import('../server/store.ts'), { all, get, run } = await import('../server/db.ts')
const { sheetUrl } = await import('../server/feeds/table.ts'), { calUrl, readIcs } = await import('../server/feeds/cal.ts'), { pair } = await import('../server/feeds/pair.ts'), { fit, human } = await import('../server/feeds/kit.ts')
let me: Person, dana: Person
before(async () => { me = new Person(app.base); await me.post('/api/setup', { name: 'Omar', email: 'omar@example.com', password: 'password1', ws: 'DigiTell' }); await me.start(); dana = await invited(me, 'Dana') })
after(() => { far.close(); app.done() })

/** Waits for the reading that is under way, and for a new one when asked. */
const idle = async (db: string) => { for (let i = 0; i < 200; i++) { const f = await me.call('feed.get', { db }); if (f.busy === undefined) return f; await nap(25) } throw new Error('still reading') }
const again = async (db: string) => { await me.call('feed.run', { db }); return idle(db) }
async function make(kind: string, conf: any, key: any = {}, more: any = {}) {
  const l = await me.call('feed.look', { ws: me.ws, kind, conf, key })
  assert.equal(l.err, undefined, `${l.err}: ${l.detail}`)
  const p = await me.call('feed.make', { look: l.look, ws: me.ws, cols: l.cols, ...more })
  const f = await idle(p.id)
  assert.equal(f.err, null)
  return { id: p.id as string, look: l, f }
}
const prop = (db: string, n: string) => { const p = dbs.get(db)!.props.find((x) => x.name === n); assert.ok(p, 'no column ' + n); return p }
const rows = (db: string) => kids(db)
const row = (db: string, t: string) => { const p = rows(db).find((x) => x.title === t); assert.ok(p, 'no row ' + t); return p }
/** A cell in words. */
const cell = (db: string, t: string, n: string) => { const x = prop(db, n), v = row(db, t).props[x.id] as any; return x.opts && v ? (Array.isArray(v) ? v.map((i) => x.opts!.find((o) => o.id === i)?.name) : x.opts.find((o) => o.id === v)?.name) : v }

/* ---------- the pieces ---------- */
test('links people copy become links to the data', () => {
  const G = 'https://docs.google.com/spreadsheets/d/1AbC-_x9'
  assert.equal(sheetUrl(G + '/edit?gid=77#gid=77').url, G + '/export?format=csv&gid=77')
  assert.equal(sheetUrl(G + '/edit?usp=sharing').url, G + '/export?format=csv')
  assert.equal(sheetUrl('docs.google.com/spreadsheets/d/e/2PACX-1v/pubhtml?gid=5&single=true').url, 'https://docs.google.com/spreadsheets/d/e/2PACX-1v/pub?gid=5&single=true&output=csv')
  assert.equal(sheetUrl('https://www.dropbox.com/scl/fi/x/a.xlsx?rlkey=q&dl=0').url, 'https://www.dropbox.com/scl/fi/x/a.xlsx?rlkey=q&dl=1')
  assert.equal(sheetUrl('https://github.com/a/b/blob/main/x.csv').url, 'https://raw.githubusercontent.com/a/b/main/x.csv')
  assert.throws(() => sheetUrl('not a link'), /feed_url/)
  assert.equal(calUrl('webcal://p01-caldav.icloud.com/published/2/abc'), 'https://p01-caldav.icloud.com/published/2/abc')
  assert.equal(calUrl('https://calendar.google.com/calendar/embed?src=team%40example.com&ctz=Asia%2FRiyadh'), 'https://calendar.google.com/calendar/ical/team%40example.com/public/basic.ics')
  assert.equal(calUrl('https://calendar.google.com/calendar/u/0?cid=' + Buffer.from('team@example.com').toString('base64url')), 'https://calendar.google.com/calendar/ical/team%40example.com/public/basic.ics')
})
test('rows of a plain sheet are recognised after sorting, editing, adding and removing', () => {
  const r = (n: string, c: string, m: string) => ({ n, c, m }), old = [r('a', 'Riyadh', '10'), r('b', 'Jeddah', '20'), r('c', 'Dammam', '30'), r('d', 'Riyadh', '40')].map((cells, i) => ({ key: 'k' + i, cells }))
  assert.deepEqual(pair(old, [r('d', 'Riyadh', '40'), r('c', 'Dammam', '30'), r('b', 'Jeddah', '20'), r('a', 'Riyadh', '10')], 'n'), ['k3', 'k2', 'k1', 'k0'])
  assert.deepEqual(pair(old, [r('a', 'Riyadh', '11'), r('new', 'Abha', '5'), r('b', 'Taif', '20'), r('d', 'Riyadh', '40')], 'n'), ['k0', null, 'k1', 'k3'])
  assert.deepEqual(pair([{ key: 'x', cells: r('same', '', '') }, { key: 'y', cells: r('same', '', '') }], [r('same', '', ''), r('same', '', ''), r('same', '', '')], 'n'), ['x', 'y', null])
})
test('values take the shape of their column', () => {
  const o = { tz: 'Asia/Riyadh', ar: false, opt: (_x: any, n: string) => 'o:' + n, who: (s: string) => (s.includes('dana@example.com') || s === 'Dana' ? 'u1' : null) }, as = (type: string, v: any, x: any = {}) => fit({ id: 'p', name: 'p', type, ...x } as any, v, { ...o, ...x })
  assert.deepEqual(as('date', '2027-01-04T21:30:00Z'), { s: '2027-01-05T00:30' }); assert.deepEqual(as('date', '2026-12-01T10:00:00.000+0300'), { s: '2026-12-01T10:00' }); assert.deepEqual(as('date', '2027-01-04T00:00:00Z'), { s: '2027-01-04' })
  assert.equal(as('date', '3/2/2027', { order: 'dmy' }).s, '2027-02-03'); assert.equal(as('date', '3/2/2027', { order: 'mdy' }).s, '2027-03-02'); assert.equal(as('date', 'soon'), null)
  assert.equal(as('number', '1,250.5'), 1250.5); assert.equal(as('number', '(300)'), -300); assert.equal(as('number', '42%', { num: { fmt: 'percent' } }), 0.42); assert.equal(as('number', '42', { num: { fmt: 'percent' } }), 0.42)
  assert.deepEqual(as('person', [human('D. R.', 'Dana@example.com'), 'Nobody', 'Dana']), ['u1']); assert.deepEqual(as('multi', 'a, b، c'), ['o:a', 'o:b', 'o:c']); assert.equal(as('text', [human('Dana', 'dana@example.com'), 'X']), 'Dana, X')
  assert.equal(as('checkbox', 'TRUE'), true); assert.equal(as('checkbox', 'FALSE'), false); assert.deepEqual(as('files', 'https://x.example/a%20b.pdf'), [{ url: 'https://x.example/a%20b.pdf', name: 'a b.pdf' }])
})
const ICS = (body: string, name = 'Team') => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//x//EN\r\nX-WR-CALNAME:${name}\r\n${body.trim().replace(/\n\s*/g, '\r\n')}\r\nEND:VCALENDAR\r\n`
const EVENTS = `
  BEGIN:VEVENT\nUID:one\nDTSTART;TZID=Arab Standard Time:20270104T100000\nDTEND;TZID=Arab Standard Time:20270104T110000\nSUMMARY:Kick-off\\, with the client\nLOCATION:https://meet.google.com/abc-defg-hij\nORGANIZER;CN=Dana R.:mailto:dana@example.com\nATTENDEE;CN=Omar:mailto:omar@example.com\nATTENDEE;CUTYPE=ROOM;CN=Big room:mailto:room@example.com\nDESCRIPTION:<p>Bring <b>numbers</b></p>\nEND:VEVENT
  BEGIN:VEVENT\nUID:week\nDTSTART;TZID=Asia/Riyadh:20270103T090000\nDTEND;TZID=Asia/Riyadh:20270103T093000\nRRULE:FREQ=WEEKLY;COUNT=4\nEXDATE;TZID=Asia/Riyadh:20270110T090000\nSUMMARY:Stand-up\nEND:VEVENT
  BEGIN:VEVENT\nUID:week\nRECURRENCE-ID;TZID=Asia/Riyadh:20270117T090000\nDTSTART;TZID=Asia/Riyadh:20270118T130000\nDTEND;TZID=Asia/Riyadh:20270118T133000\nSUMMARY:Stand-up (moved)\nEND:VEVENT
  BEGIN:VEVENT\nUID:trip\nDTSTART;VALUE=DATE:20270120\nDTEND;VALUE=DATE:20270123\nSUMMARY:Trip\nEND:VEVENT
  BEGIN:VEVENT\nUID:off\nDTSTART:20270105T070000Z\nDTEND:20270105T080000Z\nSTATUS:CANCELLED\nSUMMARY:Gone\nEND:VEVENT
  BEGIN:VEVENT\nUID:priv\nDTSTART:20270106T070000Z\nDTEND:20270106T080000Z\nCLASS:PRIVATE\nSUMMARY:Doctor\nLOCATION:Clinic\nEND:VEVENT
  BEGIN:VEVENT\nUID:old\nDTSTART:20200106T070000Z\nDTEND:20200106T080000Z\nSUMMARY:Long ago\nEND:VEVENT`
test('calendars: repeats, moved times, whole days, zones, private and cancelled events', async () => {
  const now = Date.parse('2027-01-02T00:00:00Z'), r = await readIcs(ICS(EVENTS), { tz: 'Asia/Riyadh', ar: false, conf: { back: 30, ahead: 60 } }, now), by = (t: string) => r.rows.filter((x) => x.v.title === t)
  assert.equal(r.name, 'Team')
  assert.deepEqual(r.rows.map((x) => [x.v.title, (x.v.when as any).s]), [['Stand-up', '2027-01-03T09:00'], ['Kick-off, with the client', '2027-01-04T10:00'], ['Busy', '2027-01-06T10:00'], ['Stand-up (moved)', '2027-01-18T13:00'], ['Trip', '2027-01-20'], ['Stand-up', '2027-01-24T09:00']])
  const k = by('Kick-off, with the client')[0].v
  assert.equal(k.call, 'https://meet.google.com/abc-defg-hij'); assert.equal(k.where, null); assert.equal(k.about, 'Bring numbers'); assert.deepEqual(k.who, [human('Omar', 'omar@example.com')]); assert.equal(k.by, human('Dana R.', 'dana@example.com'))
  assert.deepEqual(by('Trip')[0].v.when, { s: '2027-01-20', e: '2027-01-22' }); assert.equal(by('Busy')[0].v.where, undefined)
  assert.equal(new Set(r.rows.map((x) => x.key)).size, r.rows.length)
  await assert.rejects(readIcs('hello', { tz: 'UTC', ar: false, conf: {} }), /cal_format/)
})

/* ---------- a sheet ---------- */
const csv = (l: string[][]) => l.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n')
const HEAD = ['Campaign', 'Client', 'Status', 'Start', 'Budget']
const DATA = [['Winter sale', 'Raha', 'Running', '2027-01-03', '12,000'], ['Eid offers', 'Yammak', 'Planned', '2027-03-01', '30,000'], ['App launch', 'Raha', 'Done', '2026-11-10', '8,500'], ['Loyalty', 'Yammak', 'Running', '2027-01-15', '5,000']]
const put = (l: string[][], head = HEAD) => { world.files['/sheet.csv'] = { body: csv([head, ...l]), head: { 'content-disposition': `attachment; filename="Campaigns 2027 - Sheet1.csv"` } } }
let S = ''
test('a sheet becomes a table that follows it, and what is written here stays here', async () => {
  put(DATA)
  const { id, look, f } = await make('sheet', { url: away + '/sheet.csv' })
  S = id
  assert.equal(look.title, 'Campaigns 2027'); assert.equal(look.n, 4); assert.equal(look.id, '', 'names are not taken for ids by themselves')
  assert.deepEqual(look.cols.map((c: any) => [c.name, c.type]), [['Campaign', 'title'], ['Client', 'select'], ['Status', 'status'], ['Start', 'date'], ['Budget', 'number']])
  assert.deepEqual(rows(S).map((r) => r.title), DATA.map((r) => r[0])); assert.equal(f.log.length, 1); assert.equal(f.log[0].add, 4); assert.equal(f.n, 4)
  assert.equal(cell(S, 'Eid offers', 'Budget'), 30000); assert.deepEqual(cell(S, 'Eid offers', 'Start'), { s: '2027-03-01' }); assert.equal(cell(S, 'Winter sale', 'Status'), 'Running')
  assert.deepEqual(prop(S, 'Status').opts!.map((o) => [o.name, o.group]), [['Running', 'doing'], ['Planned', 'todo'], ['Done', 'done']])
  const o = await me.call('db.open', { id: S })
  assert.equal(o.db.settings.sync.kind, 'sheet'); assert.equal(o.db.settings.sync.link, undefined, 'the address of the sheet is not for every reader'); assert.deepEqual(new Set(o.db.fixed), new Set(dbs.get(S)!.props.map((p) => p.id)))

  // What the source writes cannot be changed here, whoever asks. The table's own columns can.
  const w = row(S, 'Winter sale')
  await refused(() => me.call('row.set', { id: w.id, props: { [prop(S, 'Budget').id]: 1 } }), 'fixed_column'); await refused(() => me.call('row.set', { id: w.id, props: { title: 'x' } }), 'fixed_column'); await refused(() => me.call('page.set', { id: w.id, title: 'x' }), 'fixed_column')
  await refused(() => me.call('row.add', { db: S, title: 'mine' }), 'synced_rows'); await refused(() => me.call('page.trash', { ids: [w.id] }), 'synced_rows'); await refused(() => me.call('page.move', { id: w.id, ws: me.ws }), 'synced_rows')
  await refused(() => me.call('page.create', { parent: S, title: 'x' })); await me.call('db.set', { id: S, settings: { sync: null, desc: 'ours' } }); assert.equal(dbs.get(S)!.settings.sync!.kind, 'sheet')
  const note = (await me.call('prop.add', { db: S, type: 'text', name: 'Our note' })).prop
  await me.call('row.set', { id: w.id, props: { [note.id]: 'call them' } }); await me.call('page.set', { id: w.id, icon: { t: 'emoji', v: '❄️' } })

  // Sorted, edited, one gone, one new in the middle.
  const ids = Object.fromEntries(rows(S).map((r) => [r.title, r.id]))
  put([DATA[3], ['Winter sale', 'Raha', 'Done', '2027-01-03', '14,000'], ['White Friday', 'Nas', 'Idea', '2027-11-26', ''], DATA[1]])
  const g = await again(S)
  assert.deepEqual({ ...g.log[0], at: 0, ms: 0 }, { at: 0, ms: 0, hand: true, add: 1, set: 1, gone: 1 })
  assert.equal(row(S, 'Winter sale').id, ids['Winter sale']); assert.equal(cell(S, 'Winter sale', 'Budget'), 14000); assert.equal(cell(S, 'Winter sale', 'Status'), 'Done'); assert.equal(row(S, 'Winter sale').props[note.id], 'call them')
  assert.ok(pages.get(ids['App launch'])!.trashed); assert.equal(rows(S).length, 4)
  const order = rows(S).map((r) => r.title); assert.equal(order[order.indexOf('Winter sale') + 1], 'White Friday', 'a new row stands after the row it follows there')

  // It comes back to the source, so it comes back here, as the same page.
  put([DATA[0], DATA[1], DATA[2], DATA[3]])
  const b = await again(S)
  assert.equal(b.log[0].back, 1); assert.equal(row(S, 'App launch').id, ids['App launch']); assert.equal(pages.get(ids['App launch'])!.trashed, null)
})
test('headers renamed, added and removed at the source', async () => {
  const client = prop(S, 'Client').id, start = prop(S, 'Start').id
  await me.call('prop.set', { db: S, id: start, patch: { name: 'Begins' } })
  put(DATA, ['Campaign', 'Account', 'Status', 'Start date', 'Budget'])
  await again(S)
  assert.equal(prop(S, 'Account').id, client, 'the same column under its new name'); assert.equal(dbs.get(S)!.props.find((p) => p.id === start)!.name, 'Begins', 'a name given here stays'); assert.equal(prop(S, 'Begins').sync, 'Start date'); assert.equal(rows(S).length, 4)

  put(DATA.map((r, i) => [...r, ['Snap', 'TikTok', 'Snap', 'Meta'][i]]), ['Campaign', 'Account', 'Status', 'Start date', 'Budget', 'Channel'])
  await again(S)
  assert.equal(cell(S, 'Loyalty', 'Channel'), 'Meta'); assert.ok(prop(S, 'Channel').sync)

  put(DATA.map((r) => r.slice(0, 4)), ['Campaign', 'Account', 'Status', 'Start date'])
  await again(S)
  assert.equal(prop(S, 'Budget').sync, undefined, 'open to everyone now'); assert.equal(cell(S, 'Loyalty', 'Budget'), 5000, 'and its values are kept')
  await me.call('row.set', { id: row(S, 'Loyalty').id, props: { [prop(S, 'Budget').id]: 6000 } }); assert.equal(cell(S, 'Loyalty', 'Budget'), 6000)

  // Removed here on purpose, so it is not brought again.
  await me.call('prop.drop', { db: S, id: prop(S, 'Account').id })
  await again(S)
  assert.equal(dbs.get(S)!.props.some((p) => p.name === 'Account'), false)
  put(DATA)
  await again(S)
})
test('a column stands here where it stands at the source', async () => {
  const say = (head: string[], l: string[][]) => { world.files['/seats.csv'] = csv([head, ...l]) }
  say(['Name', 'Alpha', 'Gamma'], [['one', '1', '3'], ['two', '4', '6']])
  const { id } = await make('sheet', { url: away + '/seats.csv' }), names = () => dbs.get(id)!.props.map((p) => p.name)
  const ours = (await me.call('prop.add', { db: id, type: 'text', name: 'Ours', after: prop(id, 'Alpha').id })).prop.id
  const v = (await me.call('db.open', { id })).views[0], by = () => views.get(v.id)!.cfg.order!.map((i) => dbs.get(id)!.props.find((p) => p.id === i)?.name)
  await me.call('view.set', { id: v.id, cfg: { ...v.cfg, order: [prop(id, 'Gamma').id, prop(id, 'Name').id, prop(id, 'Alpha').id, ours] } })

  say(['Zero', 'Name', 'Alpha', 'Beta', 'Gamma', 'Delta'], [['0', 'one', '1', '2', '3', '4'], ['0', 'two', '4', '5', '6', '7']])
  await again(id)
  assert.deepEqual(names(), ['Name', 'Zero', 'Alpha', 'Beta', 'Ours', 'Gamma', 'Delta'])
  assert.deepEqual(by(), ['Gamma', 'Delta', 'Name', 'Zero', 'Alpha', 'Beta', 'Ours'], 'and in a view that has an order of its own')

  // Left out for a while, then wanted again.
  await me.call('feed.set', { db: id, cols: { Beta: false } }); await idle(id)
  assert.deepEqual(names(), ['Name', 'Zero', 'Alpha', 'Ours', 'Gamma', 'Delta'])
  await me.call('feed.set', { db: id, cols: { Beta: true } }); await idle(id)
  assert.deepEqual(names(), ['Name', 'Zero', 'Alpha', 'Beta', 'Ours', 'Gamma', 'Delta']); assert.equal(cell(id, 'two', 'Beta'), 5)
  assert.deepEqual(by().filter(Boolean), ['Gamma', 'Delta', 'Name', 'Zero', 'Alpha', 'Beta', 'Ours'])
})
test('pointed at another sheet, a column with another name is another column', async () => {
  world.files['/jan.csv'] = csv([['No', 'Item', 'Cost', 'Supplier'], ['1', 'Rent', '18000', 'Nile Co'], ['2', 'Ads', '9400', 'Delta Co']])
  world.files['/dec.csv'] = csv([['No', 'Item', 'Cost', 'Paid'], ['1', 'Rent', '18000', 'Yes'], ['2', 'Photos', '4200', 'No'], ['3', 'Canva', '650', 'Yes']])
  const { id } = await make('sheet', { url: away + '/jan.csv' }), old = prop(id, 'Supplier').id
  await me.call('feed.set', { db: id, conf: { url: away + '/dec.csv' } }); await idle(id)
  assert.equal(prop(id, 'Supplier').id, old); assert.equal(prop(id, 'Supplier').sync, undefined, 'what the other sheet does not have stays, and is ours now')
  assert.equal(prop(id, 'Paid').type, 'checkbox'); assert.ok(!cell(id, 'Photos', 'Paid')); assert.equal(cell(id, 'Canva', 'Paid'), true)
  // The same sheet with a header written differently is still the same column.
  world.files['/dec.csv'] = csv([['No', 'Item', 'Cost', 'Settled'], ['1', 'Rent', '18000', 'Yes'], ['2', 'Photos', '4200', 'Yes'], ['3', 'Canva', '650', 'Yes']])
  const paid = prop(id, 'Paid').id
  await again(id)
  assert.equal(prop(id, 'Settled').id, paid); assert.equal(cell(id, 'Photos', 'Settled'), true)
})
test('trouble at the source changes nothing here, and is said out loud', async () => {
  const had = rows(S).map((r) => r.id)
  world.files['/sheet.csv'] = csv([['Campaign', 'Client', 'Status', 'Start', 'Budget']])
  assert.equal((await again(S)).err, null); assert.deepEqual(rows(S).map((r) => r.id), had, 'an empty sheet clears nothing')
  world.files['/sheet.csv'] = { code: 500, body: 'oops' }
  const e = await again(S)
  assert.equal(e.err, 'feed_down'); assert.equal(e.fails, 1); assert.ok(e.next > Date.now()); assert.equal(dbs.get(S)!.settings.sync!.err, 'feed_down'); assert.deepEqual(rows(S).map((r) => r.id), had)
  world.files['/sheet.csv'] = { body: '<!doctype html><title>Sign in</title>', type: 'text/html' }
  assert.equal((await again(S)).err, 'feed_format')
  put(DATA)
  const ok = await again(S)
  assert.equal(ok.err, null); assert.equal(ok.fails, 0); assert.equal(dbs.get(S)!.settings.sync!.err, undefined); assert.deepEqual(rows(S).map((r) => r.id), had)
})
test('it reads by itself when its time comes, and tells the person who set it up when that fails', async () => {
  put(DATA.map((r) => (r[0] === 'Loyalty' ? ['Loyalty', 'Yammak', 'Done', '2027-01-15', '7'] : r)))
  run('UPDATE feeds SET next=1 WHERE db=?', S)
  await nap(400); await idle(S)
  assert.equal(cell(S, 'Loyalty', 'Status'), 'Done')
  delete world.files['/sheet.csv']
  run('UPDATE feeds SET next=1 WHERE db=?', S)
  await nap(400); await idle(S)
  const n = (await me.call('notif.list', { ws: me.ws })).list.filter((x: any) => x.kind === 'feed')
  assert.equal(n.length, 1); assert.deepEqual(n[0].data, { err: 'feed_none', src: 'sheet' }); assert.equal(n[0].page, S)
  put(DATA); await again(S)
})
test('a column that names the rows, chosen later', async () => {
  const H = ['Code', ...HEAD], D = DATA.map((r, i) => ['C-' + (i + 1), ...r])
  world.files['/ids.csv'] = csv([H, ...D])
  const { id, look } = await make('sheet', { url: away + '/ids.csv', id: '' }), was = Object.fromEntries(rows(id).map((r) => [r.title, r.id]))
  assert.ok(look.ids.includes('Code')); assert.equal(look.cols[1].type, 'title', 'the name is the title, not the code before it')
  const s = await me.call('feed.set', { db: id, conf: { id: 'Code' } })
  assert.equal(s.err, null); await idle(id)
  assert.deepEqual(Object.fromEntries(rows(id).map((r) => [r.title, r.id])), was, 'the same pages under their new names'); assert.ok(get('SELECT 1 x FROM feed_rows WHERE page=? AND key=?', was['Loyalty'], 'C-4'))
  // Everything about a row can change now, and it is still the same row.
  world.files['/ids.csv'] = csv([H, ['C-4', 'Points', 'Nas', 'Idea', '2027-09-09', '1'], ...D.slice(0, 3)])
  await again(id)
  assert.equal(row(id, 'Points').id, was['Loyalty'])
  world.files['/ids.csv'] = csv([['Ref', ...HEAD], ...D])
  await again(id); assert.equal(row(id, 'Loyalty').id, was['Loyalty'], 'also when that header is renamed')
  world.files['/ids.csv'] = csv([HEAD, ...DATA])
  const e = await again(id); assert.equal(e.err, 'feed_id'); assert.equal(e.detail, 'Ref'); assert.equal(rows(id).length, 4)
})
test('a synced column changes its kind among those that fit, and its words are read again', async () => {
  const c = prop(S, 'Status')
  await me.call('prop.set', { db: S, id: c.id, patch: { type: 'text' } }); await idle(S)
  assert.equal(row(S, 'Eid offers').props[c.id], 'Planned')
  await me.call('prop.set', { db: S, id: c.id, patch: { type: 'status' } }); await idle(S)
  assert.equal(cell(S, 'Eid offers', 'Status'), 'Planned'); assert.equal(prop(S, 'Status').opts!.find((o) => o.name === 'Done')!.group, 'done')
  await refused(() => me.call('prop.set', { db: S, id: c.id, patch: { type: 'formula', formula: { src: '1' } } }), 'fixed_column')
  // An option renamed here is still the source's word.
  const opts = prop(S, 'Status').opts!.map((o) => (o.name === 'Running' ? { ...o, name: 'Live now' } : o))
  await me.call('prop.set', { db: S, id: c.id, patch: { opts } }); await me.call('feed.set', { db: S, keep: true }); await me.call('feed.set', { db: S, keep: false }); await idle(S)
  assert.equal(cell(S, 'Winter sale', 'Status'), 'Live now'); assert.equal(prop(S, 'Status').opts!.some((o) => o.name === 'Running'), false)
  await refused(() => me.call('prop.set', { db: S, id: c.id, patch: { opts: opts.filter((o) => o.name !== 'Live now') } }), 'fixed_column')
})
test('rows that leave can stay, automations answer to news, and stopping gives an ordinary table', async () => {
  await me.call('feed.set', { db: S, keep: true })
  const note = prop(S, 'Our note').id, st = prop(S, 'Status')
  await me.call('auto.set', { db: S, name: 'x', on: true, any: 'any', triggers: [{ k: 'edited', p: st.id, c: 'in', v: [st.opts!.find((o) => o.name === 'Done')!.id] }], actions: [{ k: 'set', p: note, op: 'set', v: 'bravo' }] })
  put([['Winter sale', 'Raha', 'Done', '2027-01-03', '12,000'], ...DATA.slice(1, 3)])
  await again(S); await nap(250)
  assert.equal(row(S, 'Winter sale').props[note], 'bravo'); assert.equal(rows(S).length, 4); const l = row(S, 'Loyalty'); assert.equal(l.trashed, null)
  await me.call('page.trash', { ids: [l.id] }); assert.ok(pages.get(l.id)!.trashed, 'a row that left the source belongs to the people here')
  const copy = await me.call('page.dup', { id: S }); assert.equal(dbs.get(copy.id)!.settings.sync, undefined); assert.equal(dbs.get(copy.id)!.props.some((p) => p.sync), false)

  await me.call('feed.stop', { db: S })
  assert.equal(dbs.get(S)!.settings.sync, undefined); assert.equal(all('SELECT 1 FROM feed_rows WHERE page=?', row(S, 'Winter sale').id).length, 0)
  await me.call('row.set', { id: row(S, 'Winter sale').id, props: { title: 'Mine now', [prop(S, 'Budget').id]: 5 } }); await me.call('row.add', { db: S, title: 'Another' })
  await refused(() => me.call('feed.get', { db: S }), 'not_found')
})

/* ---------- other people ---------- */
test('keys and addresses stay with the person who gave them', async () => {
  world.list = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, fullName: 'Person ' + (i + 1), joined_at: 1767225600 + i * 86400, active: i % 2 === 0, city: { id: 4, name: ['Riyadh', 'Jeddah'][i % 2] }, tags: ['a', 'b'].slice(0, i % 3), score: i * 1.5 }))
  const bad = await me.call('feed.look', { ws: me.ws, kind: 'json', conf: { url: away + '/list', header: 'x-api-key' }, key: { token: 'wrong' } })
  assert.equal(bad.err, 'feed_auth')
  const { id, look } = await make('json', { url: away + '/list', header: 'x-api-key' }, { token: KEYS.list }, { title: 'People list' })
  assert.equal(look.more, true); assert.deepEqual(look.cols.map((c: any) => [c.name, c.type]), [['Id', 'number'], ['Full name', 'title'], ['Joined at', 'date'], ['Active', 'checkbox'], ['City', 'select'], ['Score', 'number'], ['Tags', 'multi']])
  assert.equal(rows(id).length, 8, 'every part of the list'); assert.deepEqual(cell(id, 'Person 3', 'Tags'), ['a', 'b']); assert.deepEqual(cell(id, 'Person 1', 'Joined at'), { s: '2026-01-01' }); assert.equal(cell(id, 'Person 2', 'City'), 'Jeddah')
  const secret = get('SELECT secret,conf FROM feeds WHERE db=?', id)!
  assert.ok(secret.secret.startsWith('s1.')); assert.ok(!JSON.stringify(secret).includes(KEYS.list)); assert.ok(!JSON.stringify(await me.call('feed.get', { db: id })).includes(KEYS.list))

  // A list that forgets a field when it is empty has not lost the column.
  world.list = world.list.map(({ tags: _t, ...x }) => x); await again(id)
  assert.ok(prop(id, 'Tags').sync); assert.equal(cell(id, 'Person 3', 'Tags'), undefined)

  await refused(() => dana.call('feed.get', { db: id }), 'no_access')
  await me.call('share.set', { id, kind: 'user', sid: dana.id, level: 'content' }); await refused(() => dana.call('feed.get', { db: id }), 'need_edit'); await dana.call('feed.run', { db: id }); await idle(id)
  await me.call('share.set', { id, kind: 'user', sid: dana.id, level: 'full' })
  const d = await dana.call('feed.get', { db: id })
  assert.equal(d.mine, false); assert.equal(d.conf.url, undefined); assert.equal(d.conf.host, '127.0.0.1')
  await refused(() => dana.call('feed.set', { db: id, conf: { url: away + '/steal' } }), 'feed_not_yours'); await refused(() => dana.call('feed.set', { db: id, cols: { score: false } }), 'feed_not_yours')
  // Not even the person who gave the key can send it somewhere else without giving it again.
  await refused(() => me.call('feed.set', { db: id, conf: { url: 'http://localhost:' + OUT + '/list' } }), 'feed_key'); assert.ok(!world.asked.some((q) => q.path === '/steal'))
  await dana.call('feed.set', { db: id, every: 1440 }); assert.equal(dbs.get(id)!.settings.sync!.every, 1440)
  assert.deepEqual((await me.call('feed.list', { ws: me.ws })).filter((x: any) => x.db === id).map((x: any) => [x.title, x.kind, x.every, x.by]), [['People list', 'json', 1440, me.id]])

  await me.call('feed.set', { db: id, cols: { score: false } }); assert.equal(dbs.get(id)!.props.some((p) => p.name === 'Score'), false); await idle(id); await again(id); assert.equal(dbs.get(id)!.props.some((p) => p.name === 'Score'), false)
  assert.ok(!(await dana.call('feed.get', { db: id })).cols.some((c: any) => c.key === 'score'), 'what was left out is not shown to others')
  await me.call('feed.set', { db: id, cols: { score: true } }); await idle(id); assert.equal(cell(id, 'Person 3', 'Score'), 3)
})

/* ---------- each service ---------- */
test('a calendar', async () => {
  const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10).replace(/-/g, ''), ev = (uid: string, d: string, t: string) => `BEGIN:VEVENT\nUID:${uid}\nDTSTART;TZID=Asia/Riyadh:${d}T100000\nDTEND;TZID=Asia/Riyadh:${d}T110000\nSUMMARY:${t}\nATTENDEE;CN=Dana:mailto:dana@example.com\nEND:VEVENT\n`
  world.files['/a.ics'] = { type: 'text/calendar', body: ICS(ev('a', day(2), 'Review') + ev('b', day(5), 'Planning') + ev('p', day(-3), 'Past one')) }; world.files['/b.ics'] = { type: 'text/calendar', body: ICS(ev('a', day(2), 'Review') + ev('c', day(6), 'Lunch'), 'Mine') }
  const { id } = await make('calendar', { back: 10, ahead: 30 }, { urls: [away + '/a.ics', away + '/b.ics'] })
  assert.deepEqual(rows(id).map((r) => r.title), ['Past one', 'Review', 'Planning', 'Lunch'], 'the same meeting in two calendars is one row'); assert.equal(cell(id, 'Lunch', 'التقويم'), 'Mine')
  const v = (await me.call('db.open', { id })).views; assert.deepEqual(v.map((x: any) => x.type), ['calendar', 'table']); assert.equal(v[0].cfg.dateProp, prop(id, 'الوقت').id)
  // Guests become people when the column is asked to hold people.
  await me.call('prop.set', { db: id, id: prop(id, 'المدعوين').id, patch: { type: 'person' } }); await idle(id); assert.deepEqual(row(id, 'Review').props[prop(id, 'المدعوين').id], [dana.id])
  world.files['/a.ics'] = { type: 'text/calendar', body: ICS(ev('a', day(3), 'Review')) }
  const past = row(id, 'Past one').id
  run('UPDATE feed_rows SET at=? WHERE page=?', Date.now() - 40 * 864e5, past); await again(id)
  assert.deepEqual(rows(id).map((r) => r.title).sort(), ['Lunch', 'Past one', 'Review'], 'an event that only grew old stays, one that was deleted goes')
  assert.ok(!JSON.stringify(await me.call('feed.get', { db: id })).includes('.ics'))
})
test('GitHub: issues and pull requests, news only between full readings', async () => {
  const L = (n: string, color: string) => ({ name: n, color })
  world.issues = [
    issue(1, 'Login fails', { labels: [L('bug', 'd73a4a')], assignees: [{ login: 'dana' }, { login: 'omar' }], updated_at: '2026-12-20T08:00:00Z', milestone: { title: 'v2' }, comments: 3 }), issue(2, 'Dark mode', { state: 'closed', state_reason: 'completed', closed_at: '2026-12-19T09:00:00Z', updated_at: '2026-12-19T09:00:00Z' }),
    issue(3, 'Fix login', { pull_request: { merged_at: '2026-12-21T09:00:00Z' }, state: 'closed', draft: false, updated_at: '2026-12-21T09:00:00Z', html_url: 'https://github.com/acme/app/pull/3' }), issue(4, 'Old idea', { state: 'closed', state_reason: 'not_planned', updated_at: '2026-12-02T09:00:00Z' }), issue(5, 'Draft work', { pull_request: { merged_at: null }, draft: true, updated_at: '2026-12-22T09:00:00Z' }),
  ]
  assert.equal((await me.call('feed.look', { ws: me.ws, kind: 'github', conf: { repos: ['acme/secret'] }, key: {} })).err, 'github_none'); assert.equal((await me.call('feed.pick', { ws: me.ws, kind: 'github', key: { token: 'nope' } })).err, 'feed_auth')
  assert.deepEqual((await me.call('feed.pick', { ws: me.ws, kind: 'github', key: { token: KEYS.github } })).list.map((x: any) => x.id), ['acme/app', 'acme/secret'])
  const { id, look } = await make('github', { repos: ['https://github.com/acme/app/issues'], what: 'all', days: 0 }, { token: KEYS.github })
  assert.equal(look.title, 'app'); assert.equal(look.more, true); assert.equal(rows(id).length, 5)
  const is = (t: string, n: string) => cell(id, t, n)
  assert.deepEqual(['Login fails', 'Dark mode', 'Fix login', 'Old idea', 'Draft work'].map((t) => is(t, 'الحالة')), ['مفتوحة', 'خلصت', 'اتدمجت', 'اتقفلت من غير تنفيذ', 'مسودة']); assert.deepEqual(is('Login fails', 'المسؤولين'), ['dana', 'omar']); assert.equal(prop(id, 'العلامات').opts!.find((o) => o.name === 'bug')!.color, 'red'); assert.equal(is('Fix login', 'النوع'), 'Pull request')
  assert.equal(dbs.get(id)!.settings.sync!.link, 'https://github.com/acme/app/issues'); assert.deepEqual((await me.call('db.open', { id })).views.map((v: any) => v.type), ['table', 'board'])
  // Only what changed since the last time is asked for, and nothing is taken for gone.
  world.issues = [issue(1, 'Login fails sometimes', { updated_at: '2026-12-23T08:00:00Z' })]; world.asked = []
  await again(id)
  assert.match(world.asked.find((q) => q.path.includes('/issues'))!.path, /since=2026-12-22T08:55:00Z/); assert.equal(rows(id).length, 5); assert.equal(rows(id).filter((r) => r.title === 'Login fails sometimes').length, 1)
  run('UPDATE feeds SET whole=1 WHERE db=?', id); await again(id); assert.equal(rows(id).length, 1, 'a full reading finds what is gone')
})
test('Jira: statuses with their groups, sprints, points and a query of one’s own', async () => {
  world.jira = [
    jiraIssue(1, 'Payment page', { status: { name: 'In Review', statusCategory: { key: 'indeterminate', colorName: 'yellow' } }, assignee: { displayName: 'Dana R.', emailAddress: 'dana@example.com' }, priority: { name: 'High' }, duedate: '2027-01-20', customfield_10020: [{ id: 1, name: 'Sprint 4', state: 'closed' }, { id: 2, name: 'Sprint 5', state: 'active' }], customfield_10016: 5, customfield_10050: { value: 'Raha' }, description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] } }),
    jiraIssue(2, 'Refunds', { status: { name: 'Shipped', statusCategory: { key: 'done', colorName: 'green' } }, labels: ['money'], updated: new Date().toISOString().replace('Z', '+0000') }), jiraIssue(3, 'Search'),
  ]
  const conf = { site: away + '/jira/browse/APP-1', email: 'dana@example.com', projects: ['APP'], days: 0 }, key = { token: KEYS.jira }
  assert.equal((await me.call('feed.look', { ws: me.ws, kind: 'jira', conf, key: { token: 'x' } })).err, 'feed_auth'); assert.deepEqual((await me.call('feed.pick', { ws: me.ws, kind: 'jira', conf, key })).list.map((x: any) => x.name), ['Mobile app', 'Website'])
  const wrong = await me.call('feed.look', { ws: me.ws, kind: 'jira', conf: { ...conf, query: 'nonsense = 1' }, key }); assert.equal(wrong.err, 'jira_query'); assert.match(wrong.detail, /nonsense/); assert.equal((await me.call('feed.look', { ws: me.ws, kind: 'jira', conf: { ...conf, projects: [] }, key })).err, 'jira_scope')
  const { id, look } = await make('jira', conf, key)
  assert.equal(look.title, 'Mobile app'); assert.equal(rows(id).length, 3)
  assert.equal(cell(id, 'Payment page', 'السبرنت'), 'Sprint 5'); assert.equal(cell(id, 'Payment page', 'النقاط'), 5); assert.deepEqual(prop(id, 'الحالة').opts!.map((o) => [o.name, o.group]).sort(), [['In Review', 'doing'], ['Shipped', 'done'], ['To Do', 'todo']]); assert.deepEqual(cell(id, 'Payment page', 'اتفتحت'), { s: '2026-12-01T10:00' }); assert.equal(cell(id, 'Payment page', 'الكود'), 'APP-1')
  assert.ok(!look.cols.some((c: any) => c.key === 'customfield_10019')); assert.equal(look.cols.find((c: any) => c.name === 'Client').type, 'skip')
  // A field left out at first is asked for once it is wanted.
  await me.call('feed.set', { db: id, cols: { customfield_10050: true, body: true } }); await idle(id); assert.equal(cell(id, 'Payment page', 'Client'), 'Raha'); assert.equal(cell(id, 'Payment page', 'الوصف'), 'Hello')
  world.asked = []; await again(id); assert.match(world.asked.find((q) => q.path.includes('/jql'))!.body.jql, /^project in \("APP"\) AND updated >= -\d+m ORDER BY updated DESC$/); assert.equal(rows(id).length, 3)
})
test('a Notion database, DigiTell Sprint and DigiTell Tasks', async () => {
  const { notionApi } = await import('./notion-api.ts'), api = await notionApi(NOTION)
  try {
    const key = { token: 'ntn_made_up_key_for_tests_0001' }, l = (await me.call('feed.pick', { ws: me.ws, kind: 'notion', key })).list
    assert.ok(l.some((x: any) => x.name === 'Projects'))
    const { id } = await make('notion', { base: l.find((x: any) => x.name === 'Projects').id }, key)
    assert.deepEqual(rows(id).map((r) => r.title), ['Website redesign', 'Mobile app']); assert.equal(cell(id, 'Website redesign', 'Status'), 'In progress'); assert.deepEqual(prop(id, 'Status').opts!.map((o) => [o.name, o.group]), [['Not started', 'todo'], ['In progress', 'doing'], ['Shipped', 'done']]); assert.deepEqual(cell(id, 'Website redesign', 'Dates'), { s: '2027-01-11', e: '2027-01-25' }); assert.equal(cell(id, 'Website redesign', 'Budget'), 12000)
    assert.equal((await me.call('feed.look', { ws: me.ws, kind: 'notion', conf: { base: l[0].id }, key: { token: 'ntn_wrong_key_wrong_key_0001' } })).err, 'feed_auth')
  } finally { api.close() }
  world.sprint = 'Key,Type,Summary,Status,Priority,Assignee,Reporter,Points,Sprint,Release,Component,Labels,Parent,Start,Due,Estimate,Spent,Resolution,Team,Project,Created,Updated,Resolved\r\nCLN-1,Bug,Crash on open,In progress,High,Dana,Omar,3,Sprint 2,1.0,API,ios crash,,2027-01-01,2027-01-05,120,30,,Core,Clinic,2026-12-24T08:00:00.000Z,2026-12-25T08:00:00.000Z,\r\nCLN-2,Story,Booking,Done,,,,,,,,,,,,,,Done,,Clinic,2026-12-24T08:00:00.000Z,2026-12-25T08:00:00.000Z,2026-12-25T08:00:00.000Z\r\n'
  const s = await make('sprint', { query: 'project = CLN ORDER BY key' }, { token: KEYS.sprint })
  assert.equal(cell(s.id, 'Crash on open', 'النقاط'), 3); assert.deepEqual(cell(s.id, 'Crash on open', 'العلامات'), ['ios', 'crash']); assert.equal(row(s.id, 'Booking').props[prop(s.id, 'اللينك').id], 'https://sprint.example/#/i/CLN-2'); assert.equal((await me.call('feed.look', { ws: me.ws, kind: 'sprint', conf: { query: 'nonsense = 1' }, key: { token: KEYS.sprint } })).detail, 'No field called nonsense')
})
const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString()
test('DigiTell Tasks fills a table with the open tasks, and with the ones finished lately when asked', async () => {
  world.tasks = [
    task(7, 'Send report', { assignee: 'Dana', also_on_it: ['Omar', 'Sara Ali'], status: 'In Progress', start_on: '2027-01-02', due_on: '2027-01-04', importance: 'Important', estimated: '2 H', total_time: '1.5 H', projects: ['Data Tasks', 'Raha'], comments: 3, files: 1 }),
    task(8, 'Draw banner', { assignee: 'Sara Ali', projects: ['Design Tasks'], parent_id: 7 }),
    task(9, 'Call Nas', { assignee: 'Omar', status: 'Done', completed_at: daysAgo(3), projects: ['Data Tasks', 'Nas'] }),
    task(10, 'Old visit', { assignee: 'Omar', status: 'Done', completed_at: daysAgo(20), projects: ['Data Tasks'] }),
  ]
  assert.equal((await me.call('feed.look', { ws: me.ws, kind: 'tasks', conf: {}, key: {} })).err, 'feed_auth')
  const t = await make('tasks', {}, { token: KEYS.tasks }), id = t.id
  assert.deepEqual(rows(id).map((r) => r.title).sort(), ['Draw banner', 'Send report'])
  assert.deepEqual(['الحالة', 'المسؤول', 'معاه', 'العميل', 'الفريق', 'الأهمية', 'الوقت المتوقع بالساعات', 'الوقت الفعلي بالساعات', 'التعليقات', 'الملفات'].map((n) => cell(id, 'Send report', n) ?? null), ['In Progress', 'Dana', ['Omar', 'Sara Ali'], 'Raha', 'Data Tasks', 'Important', 2, 1.5, 3, 1])
  // Nothing in it is finished, so it has no column that says so.
  assert.equal(dbs.get(id)!.props.some((x) => x.name === 'خلصت'), false)
  assert.deepEqual([cell(id, 'Send report', 'الميعاد'), cell(id, 'Send report', 'البداية')], [{ s: '2027-01-04' }, { s: '2027-01-02' }])
  assert.equal(row(id, 'Send report').props[prop(id, 'اللينك').id], 'https://tasks.example/#/t/7'); assert.equal(cell(id, 'Draw banner', 'تابعة لـ'), 'Send report')
  // Its statuses come in their own order, each on its side of the board, also the ones no task has now.
  assert.deepEqual(prop(id, 'الحالة').opts!.map((o) => [o.name, o.group, o.color]), [['Not Started', 'todo', 'gray'], ['In Progress', 'doing', 'blue'], ['Pending', 'todo', 'orange'], ['Done', 'done', 'green']])

  // Finished at the source: it leaves a table of open tasks.
  Object.assign(world.tasks[1], { completed_at: daysAgo(0), status: 'Done' }); await again(id)
  assert.deepEqual(rows(id).filter((r) => !r.trashed).map((r) => r.title), ['Send report'])

  const l = await make('tasks', { days: 7 }, { token: KEYS.tasks })
  assert.deepEqual(rows(l.id).map((r) => r.title).sort(), ['Call Nas', 'Draw banner', 'Send report']); assert.equal(cell(l.id, 'Call Nas', 'خلصت'), true); assert.equal(cell(l.id, 'Call Nas', 'خلصت يوم').s.slice(0, 10), daysAgo(3).slice(0, 10)); assert.equal(cell(l.id, 'Call Nas', 'العميل'), 'Nas')
  assert.deepEqual(rows((await make('tasks', { days: 30, project: 'Data Tasks' }, { token: KEYS.tasks })).id).map((r) => r.title).sort(), ['Call Nas', 'Old visit', 'Send report'])
  const mine = await make('tasks', { person: 'me' }, { token: KEYS.tasks }); assert.deepEqual(rows(mine.id).map((r) => r.title), ['Send report'])
  const pick = await me.call('feed.pick', { ws: me.ws, kind: 'tasks', key: { token: KEYS.tasks } })
  assert.deepEqual(pick.list.map((x: any) => x.id), ['project:Data Tasks', 'project:Design Tasks', 'project:Raha', 'person:Dana', 'person:Omar', 'person:Sara Ali'])
})
test('a list of tasks longer than one answer is read in parts, and says so when some stay out of reach', async () => {
  // 100 at most come at once, so 330 open ones and 150 finished ones have to be asked for piece by piece.
  const who = ['Dana', 'Omar', 'Sara Ali'], many = Array.from({ length: 330 }, (_, i) => task(1000 + i, 'Open ' + i, { assignee: i % 11 ? who[i % 3] : null, status: ['Not Started', 'In Progress', 'Pending'][i % 7 % 3], projects: [i % 2 ? 'Data Tasks' : 'Design Tasks'] }))
  world.tasks = [...many, ...Array.from({ length: 150 }, (_, i) => task(2000 + i, 'Finished ' + i, { assignee: who[i % 3], status: 'Done', completed_at: daysAgo(i % 25), projects: ['Data Tasks'] }))]
  world.asked = []
  const t = await make('tasks', { days: 30 }, { token: KEYS.tasks })
  assert.equal(t.look.n, 100); assert.equal(t.look.total, 480)
  assert.equal(rows(t.id).length, 480); assert.equal(t.f.log[0].miss, undefined)
  assert.ok(world.asked.length < 80, `${world.asked.length} calls`)
  assert.ok(world.asked.filter((q) => q.path.includes('/search_tasks')).every((q) => +new URL(q.path, away).searchParams.get('limit')! <= 100))
  // Tasks nothing tells apart cannot be reached past the first hundred. Those that came stay, and nothing is taken for gone.
  world.tasks = [...many, ...Array.from({ length: 130 }, (_, i) => task(3000 + i, 'Same ' + i, { assignee: 'Dana', projects: ['Data Tasks'] }))]
  await again(t.id)
  const f = await me.call('feed.get', { db: t.id }), left = rows(t.id).filter((r) => !r.trashed), some = (w: string) => left.filter((r) => r.title.startsWith(w)).length
  assert.ok(f.log[0].miss >= 30 && f.log[0].miss < 100, JSON.stringify(f.log[0])); assert.equal(f.err, null)
  assert.deepEqual([some('Finished'), some('Open'), some('Same')], [150, 330, 100])
})
test('a line of a page becomes a task in DigiTell Tasks, or points to one that is there', async () => {
  await refused(() => dana.call('tasks.new', { title: 'Call the printer' }), 'tasks_no_key')
  await refused(() => dana.call('tasks.key', { key: 'wrong' }), 'tasks_bad_key')
  await refused(() => dana.call('tasks.new', { title: 'Call the printer' }), 'tasks_no_key')
  await dana.call('tasks.key', { key: KEYS.tasks })
  const prefs = (await dana.start()).me.prefs; assert.equal(prefs.tasks, true); assert.equal(JSON.stringify(prefs).includes(KEYS.tasks), false)
  const page = (await dana.call('page.create', { ws: dana.ws, title: 'Launch' })).id
  world.tasks = [task(7, 'Send report', { assignee: 'Dana', due_on: '2027-01-04', projects: ['Data Tasks', 'Raha'] }), task(8, 'Call Nas', { assignee: 'Omar', completed_at: '2026-12-20T09:00:00.000Z', projects: ['Data Tasks', 'Nas'] })]; world.asked = []
  const t = await dana.call('tasks.new', { title: ' Call the printer ', assignee: 'Dana R.', due_on: '2026-12-30', page })
  assert.deepEqual([t.title, t.url, t.who, t.due], ['Call the printer', 'https://tasks.example/#/t/' + t.id, 'Dana R.', '2026-12-30'])
  assert.deepEqual(world.asked.at(-1)!.body, { title: 'Call the printer', assignee: 'Dana R.', due_on: '2026-12-30', description: `${app.base}/p/${page}` })
  assert.deepEqual((await dana.call('tasks.find', { q: 'call' })).map((x: any) => [x.id, x.title, x.who, x.due, x.done, x.where, x.url]), [['8', 'Call Nas', 'Omar', '', true, 'Data Tasks, Nas', 'https://tasks.example/#/t/8'], [String(t.id), 'Call the printer', 'Dana R.', '2026-12-30', false, '', t.url]])
  await refused(() => dana.call('tasks.new', { title: 'Paint', assignee: 'Nobody' }), 'tasks_refused')
  await refused(() => dana.call('tasks.new', { title: 'Paint', due_on: 'soon' }), 'bad_value')
  // A page the person cannot open is not named in the task.
  const mine = (await me.call('page.create', { ws: me.ws, title: 'Private' })).id
  await refused(() => dana.call('tasks.new', { title: 'Paint', page: mine }))
  await dana.call('tasks.key', {}); assert.equal((await dana.start()).me.prefs.tasks, false)
})
test('removing the table forgets the source', async () => {
  world.files['/x.csv'] = csv([HEAD, ...DATA])
  const { id } = await make('sheet', { url: away + '/x.csv' }), f = get('SELECT id FROM feeds WHERE db=?', id)!.id
  await me.call('page.trash', { ids: [id] }); await refused(() => me.call('feed.run', { db: id }), 'in_trash'); await me.call('page.restore', { ids: [id] }); assert.equal((await again(id)).n, 4)
  await me.call('page.trash', { ids: [id] }); await me.call('page.purge', { ids: [id] })
  assert.equal(all('SELECT 1 FROM feeds WHERE id=?', f).length + all('SELECT 1 FROM feed_rows WHERE feed=?', f).length, 0)
})
