import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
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

let db: any, status: any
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
