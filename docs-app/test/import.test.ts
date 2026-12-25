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
void http; void open
