import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import * as Y from 'yjs'
import { boot, invited, nap, Person, refused } from './kit.ts'
import { B, N, T, docText } from '../shared/schema.ts'

let app: Awaited<ReturnType<typeof boot>>, boss: Person, mona: Person, guest: Person
before(async () => {
  app = await boot(4311)
  boss = new Person(app.base)
  await boss.post('/api/setup', { name: 'Boss', email: 'boss@example.com', password: 'password1', ws: 'Team', lang: 'en' })
  await boss.start()
  mona = await invited(boss, 'Mona')
  guest = await invited(boss, 'Guest', 'guest')
})
after(() => app.done())

test('sign-in rules', async () => {
  const x = new Person(app.base)
  await refused(() => x.post('/api/login', { email: 'boss@example.com', password: 'nope' }), 'wrong_login')
  await x.post('/api/login', { email: 'BOSS@example.com', password: 'password1' })
  assert.equal((await x.call('boot')).me.name, 'Boss')
  await refused(() => new Person(app.base).call('boot'), 'sign_in')
  const r = await fetch(app.base + '/api/m/boot', { method: 'POST', headers: { cookie: x.cookie, origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' })
  assert.equal(r.status, 403)
  await refused(() => x.post('/api/setup', { name: 'x', email: 'x@x.xx', password: 'password1' }), 'already_set_up')
})
test('signing a device out ends its live connection, and never the one that asks', async () => {
  const at = async (p: Person) => { const s = await p.live(() => {}); const o = { s, code: 0 }; s.on('close', (c) => { o.code = c }); return o }
  const dev = async () => { const p = new Person(app.base); await p.post('/api/login', { email: 'mona@example.com', password: 'password1' }); await p.start(); return p }
  const desk = await dev(), phone = await dev(), old = await dev()
  const [a, b, c] = [await at(desk), await at(phone), await at(old)]
  // The one that asks is marked and comes first, whichever was seen last.
  const list = await desk.call('me.sessions')
  assert.deepEqual(list.map((s: any) => s.me), list.map((_: any, i: number) => i === 0))
  const other = (await phone.call('me.sessions'))[0]
  assert.notEqual(other.id, list[0].id)
  await desk.call('me.signout', { id: other.id })
  await nap(60)
  assert.deepEqual([a.code, b.code, c.code], [0, 4401, 0])
  await refused(() => phone.call('boot'), 'sign_in')
  await desk.call('me.signout')
  await nap(60)
  assert.deepEqual([a.code, c.code], [0, 4401])
  assert.equal((await desk.call('me.sessions')).length, 1)
  // A new password puts out whoever is in with the old one.
  const late = await dev(), l = await at(late)
  await desk.call('me.password', { old: 'password1', password: 'password2' })
  await nap(60)
  assert.deepEqual([a.code, l.code], [0, 4401])
  await desk.call('me.password', { old: 'password2', password: 'password1' })
  a.s.close()
  await mona.post('/api/login', { email: 'mona@example.com', password: 'password1' })
})
test('private pages stay private, shared ones do not leak upwards', async () => {
  const a = await boss.call('page.create', { ws: boss.ws, title: 'Secret plan' })
  const b = await boss.call('page.create', { parent: a.id, title: 'Shared child', blocks: [B('p', 'hello there')] })
  await refused(() => mona.call('page.open', { id: a.id }), 'no_access')
  await boss.call('share.set', { id: b.id, kind: 'user', sid: mona.id, level: 'view' })
  const o = await mona.call('page.open', { id: b.id })
  assert.equal(o.page.level, 'view'); assert.deepEqual(o.crumbs, [])
  await refused(() => mona.call('page.set', { id: b.id, title: 'x' }), 'need_content')
  await refused(() => mona.call('page.open', { id: a.id }), 'no_access')
  assert.ok((await mona.call('boot')).roots.shared.some((p: any) => p.id === b.id))
  assert.equal((await mona.call('search', { ws: mona.ws, q: 'Secret' })).list.length, 0)
  assert.equal((await mona.call('search', { ws: mona.ws, q: 'hello' })).list.length, 1)
  // Restricting a child cuts what it would take from above.
  await boss.call('share.set', { id: a.id, kind: 'user', sid: mona.id, level: 'full' })
  assert.equal((await mona.call('page.open', { id: b.id })).page.level, 'view')
  await boss.call('share.drop', { id: b.id, kind: 'user', sid: mona.id })
  assert.equal((await mona.call('page.open', { id: b.id })).page.level, 'full')
  await boss.call('share.restrict', { id: b.id, keep: false })
  await refused(() => mona.call('page.open', { id: b.id }), 'no_access')
  await refused(() => guest.call('page.create', { ws: guest.ws, title: 'x' }), 'need_member')
})
test('a link lets people in only at the level it gives', async () => {
  const p = await boss.call('page.create', { ws: boss.ws, title: 'Open page', blocks: [B('p', 'public words')] })
  const out = new Person(app.base)
  await refused(() => out.call('page.open', { id: p.id }), 'no_access')
  await boss.call('share.set', { id: p.id, kind: 'link', level: 'view' })
  assert.equal((await out.call('page.open', { id: p.id })).page.title, 'Open page')
  await refused(() => out.call('page.set', { id: p.id, title: 'x' }), 'sign_in')
  assert.equal((await mona.call('search', { ws: mona.ws, q: 'public words' })).list.length, 0)
})

test('a new database: a status column has choices from the start, and a column can lose what was added to it', async () => {
  const id = (await boss.call('page.create', { ws: boss.ws, kind: 'db', title: 'Quick', props: [{ type: 'title', name: 'Name' }, { type: 'status', name: 'State' }] })).id
  const col = async () => (await boss.call('db.open', { id })).db.props.find((p: any) => p.name === 'State')
  assert.deepEqual((await col()).opts.map((o: any) => o.group), ['todo', 'doing', 'done'])
  await boss.call('prop.set', { db: id, id: (await col()).id, patch: { desc: 'where it stands', hideIn: 'empty' } })
  assert.equal((await col()).desc, 'where it stands')
  await boss.call('prop.set', { db: id, id: (await col()).id, patch: { desc: null, hideIn: null } })
  assert.ok(!('desc' in (await col())) && !('hideIn' in (await col())))
})

let db: any, status: any
test('a table with Arabic columns reads from right to left, whatever its title', async () => {
  const mk = async (...names: string[]) => (await boss.call('page.create', { ws: boss.ws, kind: 'db', title: 'clients', props: names.map((name, i) => ({ type: i ? 'text' : 'title', name })) })).rtl
  assert.equal(await mk('العميل', 'المدينة', 'ID'), true)
  assert.equal(await mk('Client', 'المدينة', 'Budget'), undefined)
})
test('databases: rows, options, formulas, relations and rollups', async () => {
  const sp = (await boss.call('boot')).spaces[0].id
  db = await boss.call('page.create', { space: sp, kind: 'db', title: 'Projects', props: [{ type: 'title', name: 'Name' }, { type: 'number', name: 'Budget' }, { type: 'status', name: 'Status', opts: [{ id: 'st1', name: 'Todo', color: 'gray', group: 'todo' }, { id: 'st2', name: 'Done', color: 'green', group: 'done' }] }] })
  let o = await mona.call('db.open', { id: db.id })
  const budget = o.db.props.find((p: any) => p.name === 'Budget').id
  status = o.db.props.find((p: any) => p.name === 'Status').id
  const tasks = await boss.call('page.create', { space: sp, kind: 'db', title: 'Tasks' })
  const rel = (await boss.call('prop.add', { db: tasks.id, type: 'relation', name: 'Project', prop: { relation: { db: db.id } }, two: true, backName: 'Tasks' })).prop
  const pts = (await boss.call('prop.add', { db: tasks.id, type: 'number', name: 'Points' })).prop
  o = await boss.call('db.open', { id: db.id })
  const back = o.db.props.find((p: any) => p.name === 'Tasks')
  assert.equal(back.relation.back, rel.id)
  const roll = (await boss.call('prop.add', { db: db.id, type: 'rollup', name: 'Total', prop: { rollup: { rel: back.id, prop: pts.id, fn: 'sum' } } })).prop
  const f = (await boss.call('prop.add', { db: db.id, type: 'formula', name: 'Per point', prop: { formula: { src: 'if(prop("Total") > 0, round(prop("Budget") / prop("Total"), 2), 0)' } } })).prop
  assert.match(f.formula.src, /#/)
  const p1 = await mona.call('row.add', { db: db.id, title: 'Site', props: { [budget]: '1,200' } })
  assert.equal(p1.props[budget], 1200); assert.equal(p1.props[status], 'st1'); assert.equal(p1.num, 1)
  const t1 = await mona.call('row.add', { db: tasks.id, title: 'A', props: { [rel.id]: [p1.id], [pts.id]: 3 } })
  await mona.call('row.add', { db: tasks.id, title: 'B', props: { [rel.id]: [p1.id], [pts.id]: 5 } })
  o = await boss.call('db.open', { id: db.id })
  assert.equal(o.rows[0].props[back.id].length, 2); assert.equal(o.rows[0].c[roll.id], 8); assert.equal(o.rows[0].c[f.id], 150)
  await mona.call('row.set', { id: t1.id, props: { [rel.id]: [] } })
  assert.equal((await boss.call('db.open', { id: db.id })).rows[0].c[roll.id], 5)
  // Renaming a column keeps the formula working.
  await boss.call('prop.set', { db: db.id, id: roll.id, patch: { name: 'Sum' } })
  assert.equal((await boss.call('db.open', { id: db.id })).rows[0].c[f.id], 240)
  await refused(() => guest.call('db.open', { id: db.id }), 'no_access')
  const bad = await boss.call('formula.test', { db: db.id, src: 'prop("Budget") +' })
  assert.equal(bad.err, 'incomplete')
  assert.equal((await boss.call('formula.test', { db: db.id, src: 'prop("Budget") * 2' })).v, 2400)
})
test('changing a column type keeps what it can', async () => {
  const x = (await boss.call('prop.add', { db: db.id, type: 'text', name: 'Kind' })).prop
  const r = await boss.call('row.add', { db: db.id, title: 'Typed', props: { [x.id]: 'Web, App' } })
  let y = (await boss.call('prop.set', { db: db.id, id: x.id, patch: { type: 'multi' } })).prop
  assert.deepEqual(y.opts.map((o: any) => o.name), ['Web', 'App'])
  const row = (await boss.call('db.open', { id: db.id })).rows.find((q: any) => q.id === r.id)
  assert.equal(row.props[x.id].length, 2)
  y = (await boss.call('prop.set', { db: db.id, id: x.id, patch: { type: 'text' } })).prop
  assert.equal((await boss.call('db.open', { id: db.id })).rows.find((q: any) => q.id === r.id).props[x.id], 'Web, App')
  const drop = await boss.call('prop.drop', { db: db.id, id: x.id })
  assert.ok(!(await boss.call('db.open', { id: db.id })).db.props.some((p: any) => p.id === x.id))
  await boss.call('prop.back', { db: db.id, undo: drop.undo })
  assert.equal((await boss.call('db.open', { id: db.id })).rows.find((q: any) => q.id === r.id).props[x.id], 'Web, App')
})
test('saying again what a cell already says is no change', async () => {
  const db = await boss.call('page.create', { ws: boss.ws, kind: 'db', title: 'Boxes', props: [{ id: 'ok', type: 'checkbox', name: 'Paid' }, { id: 'n', type: 'number', name: 'N' }] })
  const r = await boss.call('row.add', { db: db.id, title: 'one', props: { n: 4 } }), et = async () => (await boss.call('db.open', { id: db.id })).rows[0].et, was = await et()
  await nap(5)
  await boss.call('row.set', { id: r.id, props: { ok: false, n: 4 } })
  assert.equal(await et(), was, 'an empty box left empty')
  await boss.call('row.set', { id: r.id, props: { ok: true } })
  assert.notEqual(await et(), was)
})
test('paid rules: columns and rows only some people see', async () => {
  const cost = (await boss.call('prop.add', { db: db.id, type: 'number', name: 'Cost' })).prop
  const who = (await boss.call('prop.add', { db: db.id, type: 'person', name: 'Owner' })).prop
  const r = await boss.call('row.add', { db: db.id, title: 'Hidden cost', props: { [cost.id]: 99, [who.id]: [guest.id] } })
  await boss.call('share.set', { id: db.id, kind: 'space', sid: (await boss.call('boot')).spaces[0].id, level: 'content' })
  await boss.call('prop.set', { db: db.id, id: cost.id, patch: { access: { view: [boss.id], edit: [boss.id] } } })
  const o = await mona.call('db.open', { id: db.id })
  assert.ok(!o.db.props.some((p: any) => p.id === cost.id)); assert.equal(o.rows.find((q: any) => q.id === r.id).props[cost.id], undefined)
  await refused(() => mona.call('row.set', { id: r.id, props: { [cost.id]: 1 } }), 'fixed_column')
  await refused(() => mona.call('prop.add', { db: db.id, type: 'text' }), 'need_edit')
  await refused(() => guest.call('page.open', { id: r.id }), 'no_access')
  await boss.call('db.set', { id: db.id, settings: { rowAccess: [{ prop: who.id, level: 'content' }] } })
  assert.equal((await guest.call('page.open', { id: r.id })).page.level, 'content')
  const go = await guest.call('db.open', { id: db.id })
  assert.deepEqual(go.rows.map((q: any) => q.title), ['Hidden cost'])
  // An earlier version does not give the column away, and bringing it back leaves the column as it is.
  const v = (await mona.call('page.history', { id: r.id }))[0].id
  assert.equal(cost.id in (await mona.call('page.version', { id: v })).props, false)
  assert.equal((await boss.call('page.version', { id: v })).props[cost.id], 99)
  await boss.call('row.set', { id: r.id, props: { [cost.id]: 120 } })
  await boss.call('share.set', { id: db.id, kind: 'space', sid: (await boss.call('boot')).spaces[0].id, level: 'edit' })
  await mona.call('page.revert', { id: v })
  assert.equal((await boss.call('db.open', { id: db.id })).rows.find((q: any) => q.id === r.id).props[cost.id], 120)
})
test('two people type in one page, and what they wrote is indexed', async () => {
  const sp = (await boss.call('boot')).spaces[0].id
  const p = await boss.call('page.create', { space: sp, title: 'Notes', blocks: [B('p', 'one')] })
  const mk = async (who: Person) => {
    const doc = new Y.Doc()
    const got: any[] = []
    const enc = (k: number, b: Uint8Array) => { const i = Buffer.from(p.id); return Buffer.concat([Buffer.from([i.length]), i, Buffer.from([k]), b]) }
    const s = await who.live((m) => { if (m instanceof Uint8Array) { const n = m[0], k = m[1 + n], b = m.subarray(2 + n); if (k === 1 || k === 2) Y.applyUpdate(doc, b, 'net'); if (k === 0) s.send(enc(1, Y.encodeStateAsUpdate(doc, b))); if (k === 4) got.push('denied') } else { got.push(m); if (m.t === 'joined') s.send(enc(0, Y.encodeStateVector(doc))) } })
    doc.on('update', (u: Uint8Array, o: any) => { if (o !== 'net') s.send(enc(2, u)) })
    s.send(JSON.stringify({ t: 'join', id: p.id }))
    await nap(150)
    return { doc, got, s, line: () => (doc.getXmlFragment('body').get(0) as Y.XmlElement).get(0) as Y.XmlElement }
  }
  const a = await mk(boss), b = await mk(mona)
  ;(a.line().get(0) as Y.XmlText).insert(3, ' two')
  await nap(80)
  ;(b.line().get(0) as Y.XmlText).insert(7, ' زرافة')
  await nap(1400)
  assert.equal(a.line().toString(), b.line().toString())
  assert.equal((await mona.call('search', { ws: mona.ws, q: 'زرافه' })).list[0]?.id, p.id)
  assert.ok(a.got.some((m) => m.t === 'page' && m.p.eb === mona.id))
  // A reader's changes are refused.
  await boss.call('share.set', { id: p.id, kind: 'space', sid: sp, level: 'view' })
  ;(b.line().get(0) as Y.XmlText).insert(0, 'bad ')
  await nap(100)
  assert.ok(b.got.includes('denied')); assert.ok(!a.line().toString().includes('bad'))
  a.s.close(); b.s.close()
})
test('mentions, comments and the inbox', async () => {
  const sp = (await boss.call('boot')).spaces[0].id
  const p = await boss.call('page.create', { space: sp, title: 'Talk', blocks: [B('p', 'discuss this line', null, { id: 'blk1' })] })
  const t = await mona.call('thread.add', { page: p.id, block: 'blk1', from: 0, to: 7, quote: 'discuss', body: ['Look ', { u: boss.id, n: 'Boss' }] })
  assert.equal(t.comments.length, 1)
  let n = await boss.call('notif.list', { ws: boss.ws })
  assert.equal(n.list[0].kind, 'mention'); assert.equal(n.unread >= 1, true)
  await boss.call('comment.add', { thread: t.id, body: ['ok'] })
  assert.equal((await mona.call('notif.list', { ws: mona.ws })).list[0].kind, 'reply')
  await boss.call('thread.done', { id: t.id })
  assert.ok((await boss.call('thread.list', { page: p.id }))[0].done)
  await refused(() => guest.call('comment.add', { thread: t.id, body: ['x'] }), 'no_access')
  await boss.call('notif.set', { ws: boss.ws, all: true })
  n = await boss.call('notif.list', { ws: boss.ws })
  assert.equal(n.unread, 0)
})
test('sub-pages follow their block: delete, copy, move', async () => {
  const a = await boss.call('page.create', { ws: boss.ws, title: 'Parent' })
  const k = await boss.call('page.create', { parent: a.id, title: 'Kid', blocks: [B('p', 'inside'), N('divider')] })
  const { readDoc } = await import('../server/docs.ts')
  assert.equal(readDoc(a.id).content!.at(-1)!.attrs!.pid, k.id)
  const c = await boss.call('page.dup', { id: a.id })
  assert.equal(c.title, 'Parent (1)')
  const kid2 = (await boss.call('page.kids', { id: c.id }))[0]
  assert.notEqual(kid2.id, k.id)
  assert.equal(readDoc(c.id).content!.at(-1)!.attrs!.pid, kid2.id); assert.equal(docText(readDoc(kid2.id)), 'inside')
  await boss.call('page.move', { id: k.id, parent: c.id })
  assert.ok(!readDoc(a.id).content!.some((b) => b.type === 'page'))
  await refused(() => boss.call('page.move', { id: c.id, parent: k.id }), 'inside_itself')
  await boss.call('page.trash', { id: c.id })
  assert.equal((await boss.call('page.open', { id: k.id })).binned, true)
  assert.equal((await boss.call('trash.list', { ws: boss.ws })).some((x: any) => x.id === c.id), true)
  await boss.call('page.restore', { id: c.id })
  assert.equal((await boss.call('page.open', { id: k.id })).binned, false)
})
test('a sub-page whose line was written a moment ago is not listed a second time', async () => {
  const { openRoom, readDoc, settle } = await import('../server/docs.ts')
  const { prosemirrorToYXmlFragment } = await import('y-prosemirror')
  const { schema } = await import('../shared/schema.ts')
  const a = await boss.call('page.create', { ws: boss.ws, title: 'Fast hands' })
  const k = await boss.call('page.create', { parent: a.id, title: 'Quick kid', block: false })
  assert.deepEqual((await boss.call('page.open', { id: a.id })).loose.map((x: any) => x.id), [k.id])
  // What another screen sends: the text changes, and the server has not had time to read it yet.
  const r = openRoom(a.id)
  prosemirrorToYXmlFragment(schema.nodeFromJSON({ type: 'doc', content: [B('p', 'first'), N('page', { pid: k.id, link: false })] }), r.doc.getXmlFragment('body'))
  assert.deepEqual((await boss.call('page.open', { id: a.id })).loose, [])
  const { addChildBlock } = await import('../server/docs.ts'), { pages } = await import('../server/store.ts')
  addChildBlock(a.id, pages.get(k.id)!, boss.id)
  assert.equal(readDoc(a.id).content!.filter((b) => b.type === 'page').length, 1)
  settle(r)
})
test('copying a database keeps its rows, views and relations inside the copy', async () => {
  const c = await boss.call('page.dup', { id: db.id })
  const o = await boss.call('db.open', { id: c.id })
  assert.ok(o.rows.length >= 3); assert.equal(o.views[0].db, c.id); assert.equal(o.views[0].owner, c.id)
})
test('automations run once per change and never set each other off', async () => {
  const log = (await boss.call('prop.add', { db: db.id, type: 'number', name: 'Runs' })).prop
  const a = await boss.call('auto.set', { db: db.id, name: 'When done', any: 'any', triggers: [{ k: 'edited', p: status, c: 'in', v: ['st2'] }], actions: [{ k: 'set', p: log.id, op: 'inc', v: 1 }, { k: 'notify', to: [mona.id], msg: '{{Name}} is {{Status}}' }] })
  const r = await boss.call('row.add', { db: db.id, title: 'Auto row' })
  await nap(80)
  await boss.call('row.set', { id: r.id, props: { [status]: 'st2' } })
  await nap(150)
  const row = (await boss.call('db.open', { id: db.id })).rows.find((q: any) => q.id === r.id)
  assert.equal(row.props[log.id], 1)
  assert.equal((await mona.call('notif.list', { ws: mona.ws })).list[0].data.text, 'Auto row is Done')
  assert.equal((await boss.call('auto.runs', { id: a.id })).length, 1)
  await refused(() => boss.call('auto.set', { db: db.id, triggers: [{ k: 'every', unit: 'day', time: '09:00' }, { k: 'added' }], actions: [] }), 'every_alone')
})
test('buttons, templates and dependent dates', async () => {
  const d = await boss.call('page.create', { ws: boss.ws, kind: 'db', title: 'Plan', props: [{ type: 'title', name: 'Name' }, { id: 'when', type: 'date', name: 'When' }] })
  await boss.call('db.feature', { id: d.id, k: 'dep' })
  const dep = (await boss.call('db.open', { id: d.id })).db.settings.dep
  const a = await boss.call('row.add', { db: d.id, title: 'A', props: { when: { s: '2027-01-04', e: '2027-01-06' } } })
  const b = await boss.call('row.add', { db: d.id, title: 'B', props: { when: { s: '2027-01-07', e: '2027-01-08' }, [dep.blockedBy]: [a.id] } })
  await boss.call('row.set', { id: a.id, props: { when: { s: '2027-01-04', e: '2027-01-10' } } })
  let rows = (await boss.call('db.open', { id: d.id })).rows
  assert.deepEqual(rows.find((q: any) => q.id === b.id).props.when, { s: '2027-01-11', e: '2027-01-12' })
  const tpl = await boss.call('row.add', { db: d.id, title: 'Weekly @today', isTpl: true, blocks: [B('todo', 'check')] })
  assert.equal(tpl.tpl, true)
  const made = await boss.call('row.add', { db: d.id, tpl: tpl.id })
  assert.match(made.title, /^Weekly \d{4}-/)
  const { readDoc } = await import('../server/docs.ts')
  assert.equal(readDoc(made.id).content![0].attrs!.t, 'todo')
  const p = await boss.call('page.create', { ws: boss.ws, title: 'With button', blocks: [N('button', { id: 'btn1', label: 'Add', acts: [{ k: 'addPage', db: d.id, title: 'From {{title}}' }, { k: 'insert', where: 'below', blocks: [B('p', [T('added')])] }] })] })
  const out = await boss.call('button.run', { page: p.id, block: 'btn1' })
  assert.equal(out.made.length, 1)
  rows = (await boss.call('db.open', { id: d.id })).rows
  assert.ok(rows.some((q: any) => q.title === 'From With button'))
  assert.equal(docText(readDoc(p.id)), 'Add\nadded')
})
test('a change that moves waiting tasks along can be taken back whole', async () => {
  const d = await boss.call('page.create', { ws: boss.ws, kind: 'db', title: 'Chain', props: [{ type: 'title', name: 'Name' }, { id: 'when', type: 'date', name: 'When' }] })
  await boss.call('db.feature', { id: d.id, k: 'dep' })
  const dep = (await boss.call('db.open', { id: d.id })).db.settings.dep
  const add = (title: string, when: any, after?: any) => boss.call('row.add', { db: d.id, title, props: { when, ...(after ? { [dep.blockedBy]: [after.id] } : {}) } })
  const a = await add('A', { s: '2027-02-01', e: '2027-02-03' }), b = await add('B', { s: '2027-02-04', e: '2027-02-05' }, a), c = await add('C', { s: '2027-02-06' }, b), kept = await add('Locked', { s: '2027-02-04' }, a)
  await boss.call('page.set', { id: kept.id, opt: { lock: true } })
  const dates = async () => { const { rows } = await boss.call('db.open', { id: d.id }); return [a, b, c, kept].map((x) => { const w = rows.find((q: any) => q.id === x.id).props.when; return w.s.slice(8) + (w.e ? '-' + w.e.slice(8) : '') }).join(' ') }
  assert.equal(await dates(), '01-03 04-05 06 04')
  const r = await boss.call('row.set', { rows: [{ id: a.id, props: { when: { s: '2027-02-01', e: '2027-02-08' } } }] })
  assert.equal(await dates(), '01-08 09-10 11 04', 'a locked task stays where it is')
  assert.deepEqual(r.moved, [
    { id: b.id, was: { when: { s: '2027-02-04', e: '2027-02-05' } }, now: { when: { s: '2027-02-09', e: '2027-02-10' } } },
    { id: c.id, was: { when: { s: '2027-02-06' } }, now: { when: { s: '2027-02-11' } } },
  ])
  const back = [{ id: a.id, props: { when: { s: '2027-02-01', e: '2027-02-03' } } }, ...r.moved.map((m: any) => ({ id: m.id, props: m.was }))]
  assert.deepEqual((await boss.call('row.set', { rows: back, still: true })).moved, [])
  assert.equal(await dates(), '01-03 04-05 06 04')
  await boss.call('row.set', { id: a.id, props: { when: { s: '2027-02-01', e: '2027-02-20' } }, still: true })
  assert.equal(await dates(), '01-20 04-05 06 04', 'nothing follows a change that is being taken back or made again')
})
test('search follows a page through a new name, the trash and back', async () => {
  const found = async (q: string) => (await boss.call('search', { ws: boss.ws, q })).list.map((x: any) => x.id)
  const p = await boss.call('page.create', { ws: boss.ws, title: 'Zebrafish', blocks: [B('p', 'quagmire')] })
  assert.deepEqual([await found('zebrafish'), await found('quagmire')], [[p.id], [p.id]])
  await boss.call('page.set', { id: p.id, title: 'Narwhal' })
  assert.deepEqual([await found('zebrafish'), await found('narwhal'), await found('quagmire')], [[], [p.id], [p.id]])
  await boss.call('page.trash', { ids: [p.id] })
  assert.deepEqual(await found('narwhal'), [])
  await boss.call('page.restore', { ids: [p.id] })
  assert.deepEqual(await found('narwhal'), [p.id])
  await boss.call('page.trash', { ids: [p.id] })
  await boss.call('page.purge', { ids: [p.id] })
  assert.deepEqual([await found('narwhal'), await found('quagmire')], [[], []])
})
test('earlier versions come back', async () => {
  const p = await boss.call('page.create', { ws: boss.ws, title: 'V1', blocks: [B('p', 'first')] })
  const { writeDoc, readDoc, snap } = await import('../server/docs.ts')
  const { pages } = await import('../server/store.ts')
  snap(pages.get(p.id)!, boss.id)
  writeDoc(p.id, { type: 'doc', content: [B('p', 'second')] }, boss.id)
  await boss.call('page.set', { id: p.id, title: 'V2' })
  const h = await boss.call('page.history', { id: p.id })
  const old = h.at(-1)
  await boss.call('page.revert', { id: old.id })
  assert.equal(docText(readDoc(p.id)), 'first')
  assert.equal((await boss.call('page.open', { id: p.id })).page.title, 'V1')
})
test('what a page said before a big change is kept', async () => {
  const { writeDoc } = await import('../server/docs.ts')
  const said = async (id: string) => Promise.all((await boss.call('page.history', { id })).map(async (h: any) => docText((await boss.call('page.version', { id: h.id })).doc)))
  const put = (id: string, ...lines: string[]) => writeDoc(id, { type: 'doc', content: lines.map((x) => B('p', x)) }, boss.id)
  // Made with its text in it, so nothing was kept before the first change.
  const p = await boss.call('page.create', { ws: boss.ws, title: 'Imported', blocks: [B('p', 'came with the page')] })
  put(p.id, 'something else')
  assert.deepEqual(await said(p.id), ['something else', 'came with the page'])
  // Written since the last kept version, then nearly all of it removed at once.
  const long = 'a line that says quite a lot about the plan for the spring campaign'
  put(p.id, 'something else', long, long)
  put(p.id, 'something else')
  const kept = await said(p.id)
  assert.deepEqual(kept.map((t) => t.includes(long)), [false, true, false, false])
  // Small changes do not pile up versions, and looking again adds none.
  for (const w of ['one', 'two', 'three']) put(p.id, 'something else', w)
  const now = await said(p.id)
  assert.equal(now.length, 5); assert.ok(now[0].includes('three')); assert.equal((await said(p.id)).length, 5)
  // A program can write twice within one millisecond: what stood in between is still kept, and so is the end.
  const clock = Date.now, q = await boss.call('page.create', { ws: boss.ws, title: 'Fast', blocks: [B('p', 'start')] }), t = clock() + 5
  try { Date.now = () => t; put(q.id, 'kept as it is'); put(q.id, long, long); put(q.id, 'the end') } finally { Date.now = clock }
  const quick = await said(q.id)
  assert.equal(quick[0], 'the end'); assert.ok(quick.some((x) => x.includes(long))); assert.equal((await said(q.id)).length, quick.length)
})
test('files are only for people who can see where they are used', async () => {
  const p = await boss.call('page.create', { ws: boss.ws, title: 'Files' })
  const r = await fetch(`${app.base}/api/upload?name=a%20b.svg&page=${p.id}`, { method: 'POST', headers: { cookie: boss.cookie, origin: app.base }, body: '<svg xmlns="http://www.w3.org/2000/svg"/>' })
  const f: any = await r.json()
  const ok = await fetch(app.base + f.url, { headers: { cookie: boss.cookie } })
  assert.equal(ok.status, 200); assert.match(ok.headers.get('content-security-policy')!, /sandbox/)
  assert.equal((await fetch(app.base + f.url)).status, 404)
  await boss.call('share.set', { id: p.id, kind: 'link', level: 'view' })
  assert.equal((await fetch(app.base + f.url)).status, 200)
})
test('forms: who may answer, conditions, limits and files', async () => {
  const d = await boss.call('page.create', { ws: boss.ws, kind: 'db', title: 'Requests', props: [{ id: 'title', type: 'title', name: 'Name' }, { id: 'ch', type: 'select', name: 'Channel', opts: [{ id: 'sms', name: 'SMS', color: 'blue' }, { id: 'push', name: 'Push', color: 'pink' }] }, { id: 'n', type: 'number', name: 'How many' }, { id: 'mail', type: 'email', name: 'Email' }, { id: 'doc', type: 'files', name: 'File' }, { id: 'who', type: 'person', name: 'Owner' }] })
  const v = await boss.call('view.add', { owner: d.id, db: d.id, type: 'form', name: 'Ask' })
  const form = { title: 'Ask us', who: 'none', qs: [{ p: 'title', req: true }, { p: 'ch', req: true }, { p: 'n', req: true, when: { op: 'and', items: [{ p: 'ch', c: 'in', v: ['sms'] }] } }, { p: 'mail' }, { p: 'doc' }, { p: 'who' }] }
  const put = (f: any) => boss.call('view.set', { id: v.id, cfg: { form: { ...form, ...f } } })
  await put({})
  const out = new Person(app.base), rows = async () => (await boss.call('db.open', { id: d.id })).rows as any[]
  await refused(() => out.call('form.open', { id: v.id }), 'no_form')
  assert.equal((await boss.call('form.open', { id: v.id })).draft, true)
  await put({ who: 'ws' })
  assert.deepEqual([(await out.call('form.open', { id: v.id })).need, (await out.call('form.open', { id: v.id })).qs.length], ['sign_in', 0])
  await refused(() => out.call('form.send', { id: v.id, vals: { title: 'x', ch: 'push' } }), 'sign_in')
  assert.ok((await mona.call('form.open', { id: v.id })).qs.find((q: any) => q.p === 'who').list.some((u: any) => u.name === 'Mona'))
  await put({ who: 'web' })
  // The team's names never reach someone outside.
  const o = await out.call('form.open', { id: v.id })
  assert.ok(!JSON.stringify(o).includes('Mona')); assert.ok(!o.qs.some((q: any) => q.p === 'who'))
  await refused(() => out.call('form.send', { id: v.id, vals: { title: 'x' } }), 'answer_needed')
  await refused(() => out.call('form.send', { id: v.id, vals: { title: 'x', ch: 'sms' } }), 'answer_needed')
  await refused(() => out.call('form.send', { id: v.id, vals: { title: 'x', ch: 'push', mail: 'nope' } }), 'bad_email')
  await out.call('form.send', { id: v.id, vals: { title: 'First', ch: 'push', n: 5, who: [boss.id], zz: 1, doc: [{ url: 'https://evil.example/x', name: 'x' }] } })
  const r = (await rows()).find((q) => q.title === 'First')
  assert.deepEqual([r.props.ch, r.props.n, r.props.who, r.props.doc, r.cb, r.opt.form], ['push', undefined, undefined, undefined, null, v.id])
  await out.call('form.send', { id: v.id, vals: { title: 'Bot', ch: 'push' }, site: 'spam' })
  assert.ok(!(await rows()).some((q) => q.title === 'Bot'))
  const up = await fetch(`${app.base}/api/form/${v.id}/upload?name=cv.pdf`, { method: 'POST', headers: { origin: app.base }, body: '%PDF' }), f: any = await up.json()
  await out.call('form.send', { id: v.id, vals: { title: 'With file', ch: 'sms', n: 3, doc: [f] } })
  assert.equal((await rows()).find((q) => q.title === 'With file').props.doc[0].name, 'cv.pdf')
  assert.equal((await fetch(app.base + f.url)).status, 404)
  await put({ who: 'web', maxAnswers: 2 })
  assert.equal((await out.call('form.open', { id: v.id })).shut, 'full')
  await refused(() => out.call('form.send', { id: v.id, vals: { title: 'late', ch: 'push' } }), 'form_closed')
  await put({ who: 'web', closeAt: '2020-01-01T00:00:00Z' })
  assert.equal((await out.call('form.open', { id: v.id })).shut, 'ended')
  await put({ who: 'ws', notify: [boss.id] })
  await mona.call('form.send', { id: v.id, vals: { title: 'From Mona', ch: 'push' } })
  assert.equal((await rows()).find((q) => q.title === 'From Mona').cb, mona.id)
  assert.ok((await boss.call('notif.list', { ws: boss.ws })).list.some((q: any) => q.kind === 'form' && q.title === 'From Mona'))
  // Filling a form in gives no right to change it, and an admin can stop open links altogether.
  await refused(() => mona.call('view.set', { id: v.id, cfg: { form } }), 'no_access')
  await put({ who: 'web' })
  await boss.call('ws.set', { id: boss.ws, settings: { noPublic: true } })
  assert.equal((await out.call('form.open', { id: v.id })).need, 'sign_in')
  await put({ who: 'none' })
  await refused(() => put({ who: 'web' }), 'not_allowed')
  await boss.call('ws.set', { id: boss.ws, settings: { noPublic: false } })
})
test('a linked view tells nobody about the page it is on, and gives no rights over the table it shows', async () => {
  const text = [{ id: 'title', type: 'title', name: 'Name' }, { id: 'pay', type: 'number', name: 'Pay' }]
  const team = await boss.call('page.create', { ws: boss.ws, space: (await boss.call('boot')).spaces[0].id, kind: 'db', title: 'People', props: text })
  await boss.call('share.set', { id: team.id, kind: 'space', sid: (await boss.call('boot')).spaces[0].id, level: 'view' })
  const secret = await boss.call('page.create', { ws: boss.ws, kind: 'db', title: 'Offers', props: text })
  const hr = await boss.call('page.create', { ws: boss.ws, title: 'HR only', blocks: [{ type: 'db', attrs: { id: 'hrblock001', db: team.id } }] })
  const heard: any[] = [], sock = await mona.live((m) => heard.push(m))
  for (const id of [team.id, secret.id]) sock.send(JSON.stringify({ t: 'watch', db: id }))
  await nap(60)
  await boss.call('view.link', { owner: 'hrblock001', db: team.id, page: hr.id, type: 'table', name: 'Leaving soon' })
  await boss.call('prop.add', { db: secret.id, type: 'text', name: 'Hidden column' })
  await boss.call('prop.add', { db: team.id, type: 'text', name: 'Seen column' })
  await nap(120)
  const all = JSON.stringify(heard)
  assert.match(all, /Seen column/); assert.doesNotMatch(all, /Leaving soon/); assert.doesNotMatch(all, /Hidden column/)
  assert.deepEqual((await mona.call('db.open', { id: team.id, owner: 'hrblock001' })).views, [])
  assert.deepEqual((await boss.call('db.open', { id: team.id, owner: 'hrblock001' })).views.map((v: any) => v.name), ['Leaving soon'])
  sock.close()

  // On a page of her own she may look at the table in any way, and change nothing about it.
  const own = await mona.call('page.create', { ws: mona.ws, title: 'Mine' })
  await refused(() => mona.call('view.add', { owner: team.id, db: team.id, page: own.id, type: 'table' }), 'need_edit')
  await refused(() => mona.call('view.link', { owner: secret.id, db: team.id, page: own.id, type: 'table' }), 'no_access')
  await refused(() => mona.call('view.add', { owner: 'hrblock001', db: team.id, page: own.id, type: 'table' }), 'no_access')
  await refused(() => mona.call('view.add', { owner: 'monablock1', db: team.id, page: own.id, type: 'calendar' }), 'need_col')
  assert.ok(!(await boss.call('db.open', { id: team.id })).db.props.some((p: any) => p.type === 'date'))
  assert.equal((await mona.call('view.link', { owner: 'monablock1', db: team.id, page: own.id, type: 'table', name: 'By pay' })).name, 'By pay')

  // A form adds rows, so opening one to others is for people who may edit the table.
  const ask = { title: 'Join us', qs: [{ p: 'title' }] }, f = await mona.call('view.add', { owner: 'monablock1', db: team.id, page: own.id, type: 'form', cfg: { form: { ...ask, who: 'web' } } })
  assert.equal(f.cfg.form.who, 'none')
  await refused(() => mona.call('view.set', { id: f.id, cfg: { form: { ...ask, who: 'web' } } }), 'need_edit')
  await refused(() => new Person(app.base).call('form.open', { id: f.id }), 'no_form')
  const open = await boss.call('view.add', { owner: team.id, db: team.id, type: 'form', cfg: { form: { ...ask, who: 'web' } } })
  assert.equal(open.cfg.form.who, 'web')
  // A copy is a form of its own: it opens when somebody opens it.
  assert.equal((await boss.call('view.dup', { id: open.id })).cfg.form.who, 'none')
  const gone = (await boss.call('view.drop', { id: open.id })).undo
  assert.equal((await boss.call('view.back', { view: gone })).cfg.form.who, 'web')
  await refused(() => mona.call('view.back', { view: { ...gone, id: 'madeupview0001' } }), 'need_edit')
})
test('a column kept from somebody stays kept in formulas, rollups, steps, previews and the activity', async () => {
  const space = (await boss.call('boot')).spaces[0].id, name = { id: 'title', type: 'title', name: 'Name' }
  const pay = await boss.call('page.create', { ws: boss.ws, space, kind: 'db', title: 'Pay', props: [name, { id: 'cost', type: 'number', name: 'Cost', access: { view: [boss.id], edit: [boss.id] } }, { id: 'note', type: 'text', name: 'Note' }, { id: 'twice', type: 'formula', name: 'Twice', formula: { src: 'prop("#cost") * 2' } }] })
  await boss.call('share.set', { id: pay.id, kind: 'space', sid: space, level: 'edit' })
  const r = await boss.call('row.add', { db: pay.id, title: 'One', props: { cost: 7331 } })
  // As a number of its own: the time of a notice can have the same digits in it.
  const none = (x: any) => assert.doesNotMatch(JSON.stringify(x), /\b7,?33[12]\b/)

  // What its owner chose to show through a formula is shown.
  assert.equal((await mona.call('db.open', { id: pay.id })).rows[0].c.twice, 14662)
  // What she writes herself cannot read it.
  for (const src of ['prop("Cost")', 'prop("#cost")', "prop('Cost') + 1"]) { const o = await mona.call('formula.test', { db: pay.id, src, row: r.id }); assert.match(o.err, /^no_prop/); none(o) }
  assert.equal((await boss.call('formula.test', { db: pay.id, src: 'prop("Cost")', row: r.id })).v, 7331)
  await refused(() => mona.call('prop.add', { db: pay.id, type: 'formula', prop: { formula: { src: 'prop("Cost") / 1' } } }), 'hidden_column')
  await refused(() => mona.call('prop.set', { db: pay.id, id: 'twice', patch: { formula: { src: 'prop("#cost")' } } }), 'hidden_column')
  await mona.call('prop.set', { db: pay.id, id: 'twice', patch: { name: 'Double' } })
  for (const m of ['prop.drop', 'prop.dup']) await refused(() => mona.call(m, { db: pay.id, id: 'cost' }), 'bad_value')
  await refused(() => mona.call('prop.set', { db: pay.id, id: 'cost', patch: { type: 'text' } }), 'not_found')

  // Nor can a table of her own that points at this one.
  const rel = { id: 'rel', type: 'relation', name: 'Pay row', relation: { db: pay.id } }, sum = { rel: 'rel', prop: 'cost', fn: 'sum' }
  const own = await mona.call('page.create', { ws: mona.ws, kind: 'db', title: 'Mine', props: [name, rel] })
  await mona.call('row.add', { db: own.id, title: 'x', props: { rel: [r.id] } })
  await refused(() => mona.call('prop.add', { db: own.id, type: 'rollup', prop: { rollup: sum } }), 'hidden_column')
  await mona.call('prop.add', { db: own.id, type: 'rollup', name: 'Notes', prop: { rollup: { ...sum, prop: 'note', fn: 'show_original' } } })
  const far = 'prop("Pay row").map(current.prop("Cost"))'
  await refused(() => mona.call('prop.add', { db: own.id, type: 'formula', prop: { formula: { src: far } } }), 'hidden_column')
  none(await mona.call('formula.test', { db: own.id, src: far }))
  await refused(() => mona.call('prop.back', { db: own.id, undo: { at: 1, vals: [], prop: { id: 'sneak', type: 'formula', name: 'Sneak', formula: { src: far } } } }), 'hidden_column')
  await refused(() => mona.call('page.create', { ws: mona.ws, kind: 'db', title: 'Mine 2', props: [name, rel, { id: 'sum', type: 'rollup', name: 'Sum', rollup: sum }] }), 'hidden_column')
  const secret = await boss.call('page.create', { ws: boss.ws, kind: 'db', title: 'Closed', props: [name] })
  await refused(() => mona.call('page.create', { ws: mona.ws, kind: 'db', title: 'Mine 3', props: [name, { ...rel, relation: { db: secret.id } }] }), 'no_access')
  await refused(() => mona.call('prop.set', { db: own.id, id: 'rel', patch: { relation: { db: secret.id } } }), 'no_access')

  // The list of what changed on the page leaves it out.
  await boss.call('row.set', { id: r.id, props: { cost: 7332, note: 'raise' } })
  const news = await mona.call('page.activity', { id: r.id })
  assert.match(JSON.stringify(news), /raise/); none(news)
  assert.match(JSON.stringify(await boss.call('page.activity', { id: r.id })), /7332/)

  // Steps read no more than the person who wrote them, whoever sets them off.
  const heard: string[] = [], hook = http.createServer((q, s) => { let t = String(q.headers['x-key'] || ''); q.on('data', (d) => { t += d }); q.on('end', () => { heard.push(t); s.end('ok') }) }).listen(0, '127.0.0.1')
  await new Promise((ok) => hook.once('listening', ok))
  const url = `http://127.0.0.1:${(hook.address() as any).port}/in`, send = { k: 'webhook', url, headers: [{ k: 'x-key', v: 'very-secret' }] }
  const tell = { k: 'notify', to: [mona.id], msg: 'now {{Cost}} {{= prop("Cost")}} {{Note}}' }
  await mona.call('auto.set', { db: pay.id, name: 'Any change', triggers: [{ k: 'edited', p: '*' }], actions: [send, tell] })
  await mona.call('auto.set', { db: pay.id, name: 'Cost only', triggers: [{ k: 'edited', p: 'cost' }], actions: [{ ...tell, msg: 'the cost moved' }] })
  await boss.call('row.set', { id: r.id, props: { cost: 7331, note: 'again' } })
  await nap(200)
  const got = JSON.stringify(await mona.call('notif.list', { ws: mona.ws }))
  assert.match(got, /now +again/); assert.doesNotMatch(got, /the cost moved/); none(got)
  assert.equal(heard.length, 1); assert.match(heard[0], /very-secret.*"again"/s); none(heard)
  const btn = (await mona.call('prop.add', { db: pay.id, type: 'button', name: 'Send', prop: { button: { label: 'Send', actions: [send], by: boss.id } } })).prop
  await boss.call('button.run', { page: r.id, prop: btn.id })
  assert.equal(heard.length, 2); none(heard)

  // An address and its key go only to people who can change the button.
  await boss.call('share.set', { id: pay.id, kind: 'space', sid: space, level: 'content' })
  assert.doesNotMatch(JSON.stringify(await mona.call('db.open', { id: pay.id })), /very-secret|127\.0\.0\.1/)
  await refused(() => mona.call('auto.list', { db: pay.id }), 'need_edit')
  assert.match(JSON.stringify(await boss.call('db.open', { id: pay.id })), /very-secret/)

  // In the text of a page, which every reader receives whole, the button holds a name for them.
  const p = await boss.call('page.create', { ws: boss.ws, space, title: 'Desk' })
  await boss.call('share.set', { id: p.id, kind: 'space', sid: space, level: 'view' })
  const kept = await boss.call('hook.put', { page: p.id, url, headers: send.headers })
  assert.deepEqual(await boss.call('hook.get', { id: kept.id }), { url, headers: send.headers })
  await refused(() => mona.call('hook.get', { id: kept.id }), 'need_content')
  await refused(() => mona.call('hook.put', { page: p.id, url }), 'need_content')
  const made = await boss.call('page.create', { ws: boss.ws, space, title: 'Desk 2', blocks: [{ type: 'button', attrs: { id: 'btnblock01', label: 'Go', acts: [{ k: 'webhook', url: new URL(url).origin, hook: kept.id }] } }] })
  await boss.call('share.set', { id: made.id, kind: 'space', sid: space, level: 'view' })
  await mona.call('button.run', { page: made.id, block: 'btnblock01' })
  assert.match(heard[2], /very-secret/)
  hook.close()
})
test('a guest finds what carries their name on the first page, as far as it is open to them', async () => {
  const db = await boss.call('page.create', { ws: boss.ws, parent: null, space: (await boss.call('boot')).spaces[0].id, kind: 'db', title: 'Visits', props: [{ id: 'who', name: 'Who', type: 'person' }, { id: 'when', name: 'When', type: 'date' }] })
  const a = await boss.call('row.add', { db: db.id, title: 'Open to the guest', props: { who: [guest.id], when: { s: '2027-01-04' } } }), b = await boss.call('row.add', { db: db.id, title: 'Closed', props: { who: [guest.id], when: { s: '2027-01-05' } } })
  await boss.call('share.set', { id: a.id, kind: 'user', sid: guest.id, level: 'view' })
  const l = (await guest.call('home.mine', { ws: guest.ws })).map((x: any) => x.title)
  assert.ok(l.includes('Open to the guest'), 'their row is there'); assert.ok(!l.includes('Closed'), b.id)
  await refused(() => new Person(app.base).call('home.mine', { ws: guest.ws }), 'sign_in')
})
