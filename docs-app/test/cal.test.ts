import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import ICAL from 'ical.js'
import { fold, writeIcs } from '../shared/ics.ts'
import { boot, invited, Person, refused } from './kit.ts'

process.env.TZ_NAME = 'Africa/Cairo'
const app = await boot(4481)
const { dbs, pages } = await import('../server/store.ts')
let me: Person, dana: Person, omar: Person
before(async () => { me = new Person(app.base); await me.post('/api/setup', { name: 'Omar', email: 'omar@example.com', password: 'password1', ws: 'DigiTell' }); await me.start(); omar = me; dana = await invited(me, 'Dana') })
after(() => app.done())

const read = async (url: string) => { const r = await fetch(url.replace(/^https?:\/\/[^/]+/, app.base)); return { status: r.status, type: r.headers.get('content-type') || '', tag: r.headers.get('etag') || '', text: await r.text() } }
const events = (text: string) => new ICAL.Component(ICAL.parse(text)).getAllSubcomponents('vevent').map((v) => new ICAL.Event(v)).map((e) => ({ t: e.summary, s: e.startDate.toString(), e: e.endDate.toString(), d: e.description || '', l: e.location || '', u: e.uid, day: e.startDate.isDate }))
const by = (l: ReturnType<typeof events>, t: string) => { const e = l.find((x) => x.t.includes(t)); assert.ok(e, `no "${t}" among ${l.map((x) => x.t).join(' | ')}`); return e }
const col = (db: string, n: string) => dbs.get(db)!.props.find((x) => x.name === n)!
/** A table of dates that the whole team can see. */
async function table(who: Person, title: string) {
  const space = (await who.call('boot')).spaces[0].id
  const p = await who.call('page.create', { ws: who.ws, space, kind: 'db', title, props: [
    { id: 'title', name: 'Name', type: 'title' }, { id: 'when', name: 'When', type: 'date' }, { id: 'till', name: 'Till', type: 'date' }, { id: 'st', name: 'Stage', type: 'status', opts: [{ id: 'a', name: 'Open', color: 'gray', group: 'todo' }, { id: 'z', name: 'Closed', color: 'green', group: 'done' }] },
    { id: 'who', name: 'People', type: 'person' }, { id: 'pay', name: 'Budget', type: 'number' }, { id: 'where', name: 'Place', type: 'place' }] })
  return p.id as string
}
/** Dana may change what is in this table, and is not one of those who run it. */
const lower = async (db: string) => { await me.call('share.restrict', { id: db, on: true, keep: false }); await me.call('share.set', { id: db, kind: 'user', sid: dana.id, level: 'edit' }) }
const near = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)

test('a calendar file keeps its words and its lines short', () => {
  const long = 'اجتماع مراجعة الربع الأول مع فريق التسويق، والمبيعات; والتقنية \\ وخطة كل فريق للشهرين الجايين 🌙🌙🌙'
  const text = writeIcs({ name: 'خطة, الفريق', about: 'سطر\nوسطر', host: 'docs.example', events: [
    { id: 'a1', title: long, s: Date.UTC(2027, 0, 4), e: Date.UTC(2027, 0, 6), day: true, text: 'Stage: Open\r\nhttps://docs.example/p/a1', et: Date.UTC(2026, 11, 25, 9, 5, 7) },
    { id: 'b2', title: 'Call', s: Date.UTC(2027, 0, 4, 8, 30), e: Date.UTC(2027, 0, 4, 9), day: false, place: 'Riyadh, KSA', at: [24.71, 46.67], url: 'https://docs.example/p/b2', et: 0 }] })
  for (const l of text.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75, `${Buffer.byteLength(l)} bytes: ${l}`)
  assert.ok(!/[^\r]\n/.test(text) && !text.includes('\ufffd') && text.endsWith('END:VCALENDAR\r\n'))
  const c = new ICAL.Component(ICAL.parse(text)), [a, b] = events(text)
  assert.deepEqual(['x-wr-calname', 'name', 'x-wr-caldesc'].map((k) => c.getFirstPropertyValue(k)), ['خطة\\, الفريق', 'خطة\\, الفريق', 'سطر\\nوسطر'])
  assert.deepEqual([a.t, a.s, a.e, a.day, a.d, a.u], [long, '2027-01-04', '2027-01-07', true, 'Stage: Open\nhttps://docs.example/p/a1', 'a1@docs.example'])
  assert.deepEqual([b.t, b.s, b.e, b.day, b.l], ['Call', '2027-01-04T08:30:00Z', '2027-01-04T09:00:00Z', false, 'Riyadh, KSA'])
  assert.equal(fold('x'.repeat(75)), 'x'.repeat(75)); assert.equal(fold('x'.repeat(76)), 'x'.repeat(75) + '\r\n x')
})

test('a view becomes an address that calendars can read without signing in', async () => {
  const db = await table(me, 'Launches'), d1 = near(3), d2 = near(5), rows: Record<string, string> = {}
  for (const [title, props] of [
    ['Banner', { when: { s: d1 }, st: 'a', who: [omar.id], pay: 900 }], ['Shoot', { when: { s: d1 + 'T10:30', e: d1 + 'T12:00' }, st: 'z', who: [dana.id], where: { name: 'Studio 5', addr: 'Olaya St', lat: 24.7, lon: 46.68 } }],
    ['Fair', { when: { s: d1, e: d2 }, st: 'a' }], ['Later', { st: 'a' }], ['Ping', { when: { s: d1 + 'T09:00' }, st: 'a' }]] as [string, any][]) rows[title] = (await me.call('row.add', { db, title, props })).id
  const v = await me.call('view.add', { owner: db, db, type: 'calendar', name: 'Plan', cfg: { dateProp: 'when' } })
  const was = await me.call('cal.get', { view: v.id })
  assert.deepEqual([was.link, was.why, was.n, was.mine], [null, null, 4, 1])
  const { link } = await me.call('cal.put', { view: v.id })
  assert.match(link.url, /\/cal\/[0-9a-z]+-[\w-]{32}\.ics$/)
  const got = await read(link.url)
  assert.equal(got.status, 200); assert.match(got.type, /^text\/calendar/)
  const l = events(got.text)
  assert.deepEqual(l.map((x) => x.t).sort(), ['Banner', 'Fair', 'Ping', '✓ Shoot'])
  assert.equal(new ICAL.Component(ICAL.parse(got.text)).getFirstPropertyValue('x-wr-calname'), 'Plan · Launches')
  assert.deepEqual([by(l, 'Fair').s, by(l, 'Fair').e], [d1, near(6)])
  // The clock on the page is the team's: Cairo, which is not the clock of the reader.
  const cairo = (t: string) => { const w = new Date(`${d1}T${t}:00Z`), off = new Date(w.toLocaleString('en-US', { timeZone: 'Africa/Cairo' })).getTime() - new Date(w.toLocaleString('en-US', { timeZone: 'UTC' })).getTime(); return new Date(+w - off).toISOString().replace('.000', '') }
  assert.deepEqual([by(l, 'Shoot').s, by(l, 'Shoot').e, by(l, 'Shoot').l], [cairo('10:30'), cairo('12:00'), 'Studio 5, Olaya St'])
  assert.deepEqual([by(l, 'Ping').s, by(l, 'Ping').e], [cairo('09:00'), cairo('09:30')])
  assert.ok(by(l, 'Banner').d.includes('Stage: Open') && by(l, 'Banner').d.includes('/p/' + rows.Banner))
  // Read again with nothing new, it says so; a change shows in the next reading.
  assert.equal((await fetch(link.url.replace(/^https?:\/\/[^/]+/, app.base), { headers: { 'if-none-match': got.tag, 'cache-control': 'max-age=0' } })).status, 304)
  await me.call('row.set', { id: rows.Banner, props: { when: { s: d2 } } })
  assert.equal(by(events((await read(link.url)).text), 'Banner').s, d2)
  assert.ok((await me.call('cal.get', { view: v.id })).link.seen > Date.now() - 60000)
  // The same address, with only what carries the maker's name.
  const only = await me.call('cal.put', { view: v.id, mine: true })
  assert.equal(only.link.url, link.url)
  assert.deepEqual(events((await read(link.url)).text).map((x) => x.t), ['Banner'])
})

test('filters, end columns and closed columns count in the address too', async () => {
  const db = await table(me, 'Hires'), d1 = near(2)
  await me.call('row.add', { db, title: 'Mona', props: { when: { s: d1 }, till: { s: near(9) }, st: 'a', pay: 7000 } }); await me.call('row.add', { db, title: 'Tarek', props: { when: { s: d1 }, st: 'z', pay: 8000 } })
  const v = await me.call('view.add', { owner: db, db, type: 'timeline', name: '', cfg: { dateProp: 'when', endProp: 'till', filter: { op: 'and', items: [{ p: 'st', c: 'in', v: ['a'] }] }, shown: ['title', 'pay', 'st'] } })
  await lower(db); await me.call('prop.set', { db, id: 'pay', patch: { access: { view: [me.id] } } })
  assert.deepEqual(col(db, 'Budget').access?.view, [me.id])
  const mine = events((await read((await me.call('cal.put', { view: v.id })).link.url)).text), hers = events((await read((await dana.call('cal.put', { view: v.id })).link.url)).text)
  assert.deepEqual([mine.length, mine[0].t, mine[0].s, mine[0].e], [1, 'Mona', d1, near(10)])
  assert.ok(/Budget: 7[,.]?000/.test(mine[0].d), mine[0].d); assert.ok(!hers[0].d.includes('Budget') && !hers[0].d.includes('7000'), hers[0].d)
  // A chip above the view narrows it as well.
  await me.call('view.set', { id: v.id, cfg: { quick: [{ p: 'title', c: 'contains', v: 'zzz' }] } })
  assert.equal((await me.call('cal.get', { view: v.id })).n, 0)
})

test('the address ends with the rights of whoever made it', async () => {
  const db = await table(me, 'Board days'), v = await me.call('view.add', { owner: db, db, type: 'calendar', name: 'Days', cfg: { dateProp: 'when' } })
  await me.call('row.add', { db, title: 'Vote', props: { when: { s: near(1) } } })
  const { link } = await dana.call('cal.put', { view: v.id }), other = (await me.call('cal.put', { view: v.id })).link
  assert.notEqual(link.url, other.url)
  assert.equal((await read(link.url)).status, 200)
  assert.equal((await read(link.url.replace(/.\.ics$/, (x: string) => (x[0] === 'A' ? 'B' : 'A') + '.ics'))).status, 404)
  assert.equal((await read(app.base + '/cal/x.ics')).status, 404)
  await me.call('share.restrict', { id: db, on: true, keep: false })
  assert.equal(pages.get(db)!.restricted, true)
  assert.equal((await read(link.url)).status, 404, 'she no longer sees the table')
  assert.equal((await read(other.url)).status, 200)
  await refused(() => dana.call('cal.get', { view: v.id }), 'no_access')
  // The team can close such addresses, and open them again.
  await me.call('ws.set', { id: me.ws, settings: { noPublic: true } })
  assert.equal((await read(other.url)).status, 404)
  assert.equal((await me.call('cal.get', { view: v.id })).why, 'cal_off')
  await refused(() => me.call('cal.put', { view: v.id }), 'cal_off')
  await me.call('ws.set', { id: me.ws, settings: { noPublic: false, noExport: true } })
  await refused(() => me.call('cal.put', { view: v.id }), 'no_export')
  await me.call('ws.set', { id: me.ws, settings: { noExport: false } })
  assert.equal((await read(other.url)).status, 200)
  // Only its maker and the admins may stop it.
  const all = await me.call('cal.list', { ws: me.ws })
  assert.ok(all.some((x: any) => x.by === dana.id) && all.some((x: any) => x.id === other.id))
  assert.ok((await dana.call('cal.list', { ws: me.ws })).every((x: any) => x.by === dana.id && !x.url))
  await refused(() => dana.call('cal.stop', { id: other.id }), 'no_access')
  await me.call('cal.stop', { id: other.id })
  assert.equal((await read(other.url)).status, 404)
  assert.notEqual((await me.call('cal.put', { view: v.id })).link.url, other.url, 'a new address after a stopped one')
})

test('one address for everything that carries a person’s name', async () => {
  const a = await table(me, 'Tasks A'), b = await table(me, 'Tasks B')
  await me.call('row.add', { db: a, title: 'Hers', props: { when: { s: near(2) }, who: [dana.id], st: 'a' } }); await me.call('row.add', { db: a, title: 'His', props: { when: { s: near(2) }, who: [me.id] } })
  await me.call('row.add', { db: b, title: 'Hers too', props: { when: { s: near(4) }, who: [me.id, dana.id], st: 'z' } }); await me.call('row.add', { db: b, title: 'No day', props: { who: [dana.id] } })
  const { link, n } = await dana.call('cal.put', { ws: me.ws }), l = events((await read(link.url)).text)
  assert.equal(n, l.length)
  assert.deepEqual(l.filter((x) => /Hers|His|No day/.test(x.t)).map((x) => x.t).sort(), ['Hers', '✓ Hers too'])
  assert.ok(by(l, 'Hers too').d.startsWith('Tasks B'))
})

test('the first page and the calendar say nothing about a closed column', async () => {
  const db = await table(me, 'Reviews'), secret = near(6)
  await me.call('row.add', { db, title: 'Yearly review', props: { when: { s: secret }, who: [dana.id], st: 'a' } })
  await lower(db); await me.call('prop.set', { db, id: 'when', patch: { access: { view: [me.id] } } })
  assert.ok(col(db, 'When').access?.view)
  const line = (await dana.call('home.mine', { ws: me.ws })).find((x: any) => x.title === 'Yearly review')
  assert.ok(!line || line.due?.s !== secret, 'the first page gave the date away')
  const text = (await read((await dana.call('cal.put', { ws: me.ws })).link.url)).text
  assert.ok(!text.includes(secret.replace(/-/g, '')) || !events(text).some((x) => x.t.includes('Yearly review')))
})

test('calendar programs that ask first are let in', async () => { assert.match((await read(app.base + '/robots.txt')).text, /Allow: \/cal\//) })

test('a synced table reads such an address like any other calendar', async () => {
  const { readIcs } = await import('../server/feeds/cal.ts')
  const db = await table(me, 'Fairs, 2027')
  await me.call('row.add', { db, title: 'Leap; day one', props: { when: { s: near(3) }, st: 'a' } })
  const v = await me.call('view.add', { owner: db, db, type: 'calendar', name: '', cfg: { dateProp: 'when' } })
  const r = await readIcs((await read((await me.call('cal.put', { view: v.id })).link.url)).text, { tz: 'Africa/Cairo', ar: false, conf: {} } as any)
  assert.equal(r.name, 'Fairs, 2027')
  assert.deepEqual([r.rows.length, r.rows[0].v.title, (r.rows[0].v.when as any).s], [1, 'Leap; day one', near(3)])
})
