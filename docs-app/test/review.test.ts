import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { boot, invited, nap, Person, refused, Y } from './kit.ts'
import { TextSelection, type Command } from 'prosemirror-state'
import { enter } from '../client/src/editor/pm.ts'
import { by, open } from './pageroom.ts'
import { lines, rub, type } from './suggested.ts'
import { B, schema, T, type J } from '../shared/schema.ts'
import { listSugs, resolve, waiting } from '../shared/suggest.ts'

const app = await boot(4407)
const { readDoc, upToDate } = await import('../server/docs.ts'), { pages } = await import('../server/store.ts'), { all, get } = await import('../server/db.ts'), { tick } = await import('../server/auto.ts')
let boss: Person, mona: Person, adam: Person, sp: string
before(async () => {
  boss = new Person(app.base)
  await boss.post('/api/setup', { name: 'Omar', email: 'omar@example.com', password: 'password1', ws: 'DigiTell' })
  sp = (await boss.start()).spaces[0].id
  mona = await invited(boss, 'Mona'); adam = await invited(boss, 'Adam')
})
after(app.done)

const now = (id: string) => lines(schema.nodeFromJSON(readDoc(id)))
/** A page Mona may comment on and Omar may change. */
async function paper(blocks: J[], more: any = {}) {
  const p = await boss.call('page.create', { space: sp, title: 'Paper', blocks, ...more })
  await boss.call('share.set', { id: p.id, kind: 'space', sid: sp, level: 'comment' })
  return p.id as string
}
/** Suggestions carry the ids of real people here, so they read as names. */
const named = (s: string) => s.replaceAll(mona.id + '/', 'mona/').replaceAll(boss.id + '/', 'omar/')

test('somebody who may only comment can write suggestions into a page, and nothing but suggestions', async () => {
  const id = await paper([B('p', 'hello world', null, { id: 'one' }), B('p', 'second line', null, { id: 'two' })])
  const o = await open(boss, id)
  let m = await open(mona, id)
  m.suggest(by('hello'), ...type(' dear'), by('second', true), rub)
  await nap(300)
  assert.equal(named(lines(o.node())), 'p:hello{+mona/ dear+} world\np:{-mona/second-} line'); assert.equal(m.denied(), 0)
  // What is refused is seen by nobody, and what follows it is refused too.
  const same = async (what: string, f: () => any) => { const was = now(id); f(); await nap(260); assert.equal(m.denied() > 0, true, what); assert.equal(now(id), was, what); assert.equal(lines(o.node()), was, what); m.close(); m = await open(mona, id) }
  await same('a direct change', () => m.edit(by('world'), ...type('!')))
  await same('accepting her own', () => m.write(resolve(m.node(), () => 'yes')))
  await same('a change in between her suggestions', () => { m.suggest(by('line'), ...type('s')); m.edit(by('world'), ...type('!')); m.suggest(by('line'), ...type('t')) })
  await same('a suggestion in the name of somebody else', () => m.write(schema.nodeFromJSON(JSON.parse(JSON.stringify(m.node().toJSON()).replace(/("by":")[^"]+("[^}]*}}\],"text":" dear")/, `$1${boss.id}$2`)))))
  o.suggest(by('world'), ...type(' of ours')); await nap(150)
  await same('answering the suggestion of somebody else', () => m.write(resolve(m.node(), (w) => (w.by === boss.id ? 'no' : null))))
  await same('something hidden beside the page', () => m.doc.getMap('other').set('x', 1))
  await same('a piece whose beginning is missing', () => { const far = new Y.Doc(); Y.applyUpdate(far, Y.encodeStateAsUpdate(m.doc)); const v = Y.encodeStateVector(far); (far.getXmlFragment('body').get(0) as any).get(0).get(0).insert(0, 'a'); const later = Y.encodeStateVector(far); (far.getXmlFragment('body').get(0) as any).get(0).get(0).insert(0, 'b'); assert.ok(v); m.raw(Y.encodeStateAsUpdate(far, later)) })
  // Her own she may take back.
  m.write(resolve(m.node(), (w) => (w.by === mona.id ? 'no' : null))); await nap(260)
  assert.equal(m.denied(), 0); assert.equal(named(now(id)), 'p:hello world{+omar/ of ours+}\np:second line')
  await boss.call('page.set', { id, opt: { lock: true } })
  await same('a locked page', () => m.suggest(by('line'), ...type('s')))
  await boss.call('page.set', { id, opt: { lock: false } }); await boss.call('share.set', { id, kind: 'space', sid: sp, level: 'view' })
  await same('somebody who may only read', () => m.suggest(by('line'), ...type('s')))
  o.close(); m.close()
})
test('somebody who only reads a page is not told that something was not saved', async () => {
  const id = await paper([B('p', 'some words', null, { id: 'one' }), B('p', 'to go', null, { id: 'two' })]), o = await open(boss, id)
  o.edit(by('some words', true), rub); await nap(120)
  const m = await open(mona, id); await nap(260)
  await boss.call('share.set', { id, kind: 'space', sid: sp, level: 'view' })
  const v = await open(mona, id); await nap(120)
  assert.deepEqual([lines(v.node()), m.denied(), v.denied()], ['p:\np:to go', 0, 0])
  o.close(); m.close(); v.close()
})
test('fast typing arrives whole, together with what others write meanwhile', async () => {
  const id = await paper([B('p', 'start', null, { id: 'one' }), B('p', 'mine', null, { id: 'two' })]), o = await open(boss, id), m = await open(mona, id)
  const text = 'New thought, typed letter by letter'
  for (const [i, c] of [...text].entries()) { m.suggest(i ? by(text.slice(0, i)) : by('start'), ...type(c)); if (i % 8 === 0) o.edit(by('mine' + '!'.repeat(i / 8)), ...type('!')); await nap(4) }
  await nap(400)
  assert.equal(m.denied(), 0); assert.equal(named(now(id)), `p:start{+mona/${text}+}\np:mine!!!!!`); assert.equal(lines(o.node()), lines(m.node()))
  o.close(); m.close()
})

/* ---------- what the page says meanwhile ---------- */
const without = (id: string): Command => (s, d) => { s.doc.descendants((n, p) => { if (n.attrs.id === id) d?.(s.tr.delete(p, p + n.nodeSize)) }); return true }
const put = (n: J): Command => (s, d) => { d?.(s.tr.replaceSelectionWith(schema.nodeFromJSON(n), false)); return true }
const found = async (q: string) => (await boss.call('search', { ws: boss.ws, q })).list.filter((x: any) => !x.near).map((x: any) => x.id)
const news = async (who: Person, kind: string, page: string) => (await who.call('notif.list', { ws: who.ws })).list.filter((n: any) => n.kind === kind && n.page === page)
const answer = async (id: string, who: Person, a: 'yes' | 'no') => { const o = await open(who, id); o.write(resolve(o.node(), () => a)); await nap(60); upToDate(id); o.close() }

test('what is only suggested is not yet what the page says', async () => {
  const soon = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)
  const id = await paper([B('p', 'The giraffe eats leaves', null, { id: 'one' }), B('p', [T('Call back on '), { type: 'mention', attrs: { k: 'date', d: { s: soon, rem: '0d' }, uid: 'r1' } }], null, { id: 'two' })])
  await boss.call('page.create', { parent: id, title: 'Kid' }); upToDate(id)
  const p = pages.get(id)!, kid = get("SELECT block FROM links WHERE src=? AND kind='child'", id)!.block
  const says = () => ({ et: p.et, eb: p.eb, img: p.img, versions: all('SELECT id FROM snaps WHERE page=?', id).length, links: all('SELECT dst,kind FROM links WHERE src=? ORDER BY kind,dst', id), calls: all('SELECT at,text FROM reminders WHERE page=?', id), text: get('SELECT txt FROM docs WHERE id=?', id)!.txt })
  const was = says(), m = await open(mona, id)
  assert.deepEqual([was.links.length, was.calls.length], [2, 1])
  m.suggest(by('leaves'), ...type(' and zebras '), put({ type: 'mention', attrs: { k: 'user', id: adam.id, text: 'Adam', uid: 'm1' } }), by('giraffe', true), rub, without(kid), by('Call back on', true), rub)
  await nap(260); upToDate(id)
  assert.equal(m.denied(), 0); assert.ok(waiting(readDoc(id))); assert.deepEqual(says(), was)
  assert.deepEqual([await found('giraffe'), await found('zebras')], [[id], []])
  assert.equal((await news(adam, 'mention', id)).length, 0)
  // Turned down, nothing has happened to the page.
  await answer(id, boss, 'no'); assert.equal(waiting(readDoc(id)), false); assert.deepEqual(says(), was)
  // Accepted, it is an edit of whoever accepted it.
  m.suggest(by('leaves'), ...type(' and zebras '), put({ type: 'mention', attrs: { k: 'user', id: adam.id, text: 'Adam', uid: 'm2' } }), by('giraffe', true), rub, without(kid))
  await nap(260); await answer(id, boss, 'yes')
  const now = says()
  assert.ok(now.et! > was.et!); assert.equal(now.eb, boss.id); assert.ok((await boss.call('page.history', { id })).length > was.versions); assert.ok(!now.links.some((l: any) => l.kind === 'child')); assert.equal(now.calls.length, 1)
  assert.deepEqual([await found('giraffe'), await found('zebras')], [[], [id]])
  assert.equal((await news(adam, 'mention', id)).length, 1)
  m.close()
})
test('somebody who suggests is not the one who edited, whoever writes at the same time', async () => {
  const id = await paper([B('p', 'first', null, { id: 'one' }), B('p', 'second', null, { id: 'two' })]), o = await open(boss, id), m = await open(mona, id)
  o.edit(by('first'), ...type('!')); m.suggest(by('second'), ...type('?')); await nap(260); upToDate(id)
  assert.equal(pages.get(id)!.eb, boss.id); assert.equal(named(now(id)), 'p:first!\np:second{+mona/?+}')
  o.close(); m.close()
})
test('the site, files, programs and copies give what was agreed', async () => {
  const id = await paper([B('p', 'old words here', null, { id: 'one' }), B('p', 'and this', null, { id: 'two' })]), o = await open(boss, id)
  o.suggest(by('words', true), ...type('ideas'), by('and this', true), rub); await nap(60); upToDate(id); o.close()
  const good = (what: string, s: string) => { assert.ok(s.includes('old words here') && s.includes('and this') && !s.includes('ideas') && !s.includes('"sug":"{'), `${what}: ${s.slice(0, 400)}`) }
  good('page.body', JSON.stringify(await boss.call('page.body', { id })))
  const token = (await boss.call('token.new', { ws: boss.ws, name: 'n8n', scope: 'write' })).token
  good('the API', ((await (await fetch(`${app.base}/v1/pages/${id}`, { headers: { authorization: 'Bearer ' + token } })).json()) as any).text)
  for (const as of ['md', 'html', 'print']) good(as, await (await fetch(`${app.base}/api/export?id=${id}&as=${as}`, { headers: { cookie: boss.cookie } })).text())
  await boss.call('page.publish', { id, on: true, pub: { slug: 'paper' } })
  good('the site', await (await fetch(app.base + '/s/paper')).text())
  good('a copy', JSON.stringify(readDoc((await boss.call('page.dup', { id })).id)))
  // Versions too, and what comes back with one.
  await boss.call('page.set', { id, title: 'Another title' })
  const v = (await boss.call('page.history', { id }))[0]
  good('a version', JSON.stringify(await boss.call('page.version', { id: v.id })))
  assert.ok(waiting(readDoc(id))); await boss.call('page.revert', { id: v.id })
  good('after going back', JSON.stringify(readDoc(id)))
})
test('a program that writes in a page leaves what waits on the rest of it', async () => {
  const id = await paper([B('p', 'one line', null, { id: 'one' }), B('p', 'two lines', null, { id: 'two' }), B('p', '', null, { id: 'end' })]), o = await open(boss, id)
  o.suggest(by('one', true), ...type('1'), by(' line'), enter, ...type('put in'), (s, d) => { d?.(s.tr.setSelection(TextSelection.atEnd(s.doc))); return true }, ...type('last words')); await nap(60); upToDate(id)
  const token = (await boss.call('token.new', { ws: boss.ws, name: 'writer', scope: 'write' })).token
  const api = async (body?: any) => { const r = await fetch(`${app.base}/v1/pages/${id}`, { method: body ? 'PATCH' : 'GET', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); assert.equal(r.status, 200, await r.clone().text()); await nap(60); return (await r.json()) as any }
  const page = () => lines(o.node()).replaceAll(boss.id + '/', '')
  await api({ edits: [{ find: 'two lines', replace: '2 lines' }], append: '### More' })
  assert.equal(page(), 'p:{-one-}{+1+} line\n+p:put in\np:2 lines\np:{+last words+}\nh3:More')
  // It finds the words it was given, not those that wait.
  await api({ edits: [{ find: 'one line', replace: 'one long line' }] })
  assert.equal(page(), 'p:{-one-}{+1+} long line\n+p:put in\np:2 lines\np:{+last words+}\nh3:More')
  // The same when it sends back everything it read, with a change.
  const { text } = await api()
  assert.equal(text, 'one long line\n\n2 lines\n\n<br>\n\n### More')
  await api({ content: text.replace('2 lines', 'two again') })
  assert.equal(page(), 'p:{-one-}{+1+} long line\n+p:put in\np:two again\np:{+last words+}\nh3:More')
  await api({ content: 'Something else' })
  assert.equal(page(), 'p:Something else\n+p:put in')
  o.close()
})

/* ---------- who hears about it ---------- */
const later = async (ms: number) => { await tick(Date.now() + ms) }
/** What waits on a page, each by its words. */
const items = (id: string) => listSugs(schema.nodeFromJSON(readDoc(id)))
const name = (id: string, words: string) => { const i = items(id).find((x) => x.was.includes(words) || x.now.includes(words)); assert.ok(i, 'not waiting: ' + words); return { by: i!.by, id: i!.id } }
/** Answers the suggestion with these words, as the editor does: the page changes, and the server is told what it was. */
const decide = async (who: Person, id: string, words: string, ok: boolean, first: 'page' | 'call' = 'page') => {
  const w = name(id, words), o = await open(who, id), change = async () => { o.write(resolve(o.node(), (x) => (x.by === w.by && x.id === w.id ? (ok ? 'yes' : 'no') : null))); await nap(40); upToDate(id) }
  if (first === 'page') await change()
  await who.call('sug.done', { page: id, list: [w], ok })
  if (first === 'call') await change()
  o.close()
  return w
}
const read = (who: Person) => who.call('notif.set', { ws: who.ws, all: true, read: true })

test('those a page belongs to hear about suggestions once, when whoever suggests has stopped', async () => {
  const id = await paper([B('p', 'one two', null, { id: 'one' }), B('p', 'three', null, { id: 'two' })]), m = await open(mona, id)
  await adam.call('page.follow', { id, lvl: 'all' })
  m.suggest(by('one'), ...type(' big'), by('three', true), ...type('3')); await nap(260); upToDate(id)
  await later(20000); assert.equal((await news(boss, 'sug', id)).length, 0)
  await later(70000)
  for (const who of [boss, adam]) { const l = await news(who, 'sug', id); assert.deepEqual(l.map((n: any) => [n.by, n.data.n, n.data.text]), [[mona.id, 2, ' big']]) }
  assert.equal((await news(mona, 'sug', id)).length, 0)
  await later(200000); assert.equal((await news(boss, 'sug', id)).length, 1)
  // More of them go on the same note as long as nobody has read it.
  m.suggest(by('two'), ...type('!')); await nap(260); upToDate(id); await later(70000)
  assert.deepEqual((await news(boss, 'sug', id)).map((n: any) => n.data.n), [3])
  await read(boss); m.suggest(by('two'), ...type('?')); await nap(260); upToDate(id); await later(70000)
  assert.equal((await news(boss, 'sug', id)).length, 1, 'writing on in a suggestion that was told is not news')
  m.close()
})
test('whoever suggested hears what became of it, whichever comes first, the change or the word about it', async () => {
  const id = await paper([B('p', 'one two', null, { id: 'one' }), B('p', 'three', null, { id: 'two' }), B('p', 'four', null, { id: 'three' })]), m = await open(mona, id)
  m.suggest(by('one'), ...type(' big'), by('three', true), ...type('3'), by('four'), ...type('ty')); await nap(260); upToDate(id)
  await decide(boss, id, ' big', true, 'page'); await decide(boss, id, 'three', false, 'call'); await decide(adam, id, 'ty', true).then(() => assert.fail('Adam may only comment'), () => {})
  assert.equal(named(now(id)), 'p:one big two\np:three\np:four{+mona/ty+}')
  await later(5000); assert.equal((await news(mona, 'sugdone', id)).length, 0)
  await later(30000)
  assert.deepEqual((await news(mona, 'sugdone', id)).map((n: any) => [n.by, n.data.yes, n.data.no]), [[boss.id, 1, 1]])
  await later(90000); assert.equal((await news(mona, 'sugdone', id)).length, 1); assert.deepEqual((await news(boss, 'sug', id)).map((n: any) => n.data.n), [1], 'only what still waits is news')
  const l = (await adam.call('sug.list', { page: id })).map((x: any) => [x.by, x.kind, x.was, x.now, x.ok, x.dby])
  assert.deepEqual(l.sort((a: any, b: any) => a[4] - b[4]), [[mona.id, 'swap', 'three', '3', 0, boss.id], [mona.id, 'add', '', ' big', 1, boss.id]])
  m.close()
})
test('whoever has the page open is told that something was answered', async () => {
  const id = await paper([B('p', 'one two', null, { id: 'one' })]), m = await open(mona, id), a = await open(adam, id), other = await open(adam, await paper([B('p', 'elsewhere')]))
  m.suggest(by('one'), ...type(' big')); await nap(260); upToDate(id)
  const told = (o: typeof m) => o.said.filter((x: any) => x.t === 'sugs' && x.page === id).length
  assert.deepEqual([told(m), told(a)], [0, 0])
  await decide(boss, id, ' big', true); await nap(40)
  assert.deepEqual([told(m), told(a), told(other)], [1, 1, 0])
  // Nothing was answered, so there is nothing to tell.
  await boss.call('sug.done', { page: id, list: [{ by: mona.id, id: 'nothing' }], ok: true }); await nap(40)
  assert.equal(told(m), 1)
  m.close(); a.close(); other.close()
})
test('an answer that is taken back at once was never given', async () => {
  const id = await paper([B('p', 'one two', null, { id: 'one' })]), m = await open(mona, id)
  m.suggest(by('one'), ...type(' big')); await nap(260); upToDate(id)
  const o = await open(boss, id), was = o.node()
  await decide(boss, id, ' big', true); o.write(was); await nap(60); upToDate(id)
  await later(30000); assert.equal((await news(mona, 'sugdone', id)).length, 0); assert.deepEqual(await boss.call('sug.list', { page: id }), [])
  await decide(boss, id, ' big', false); await later(30000)
  assert.deepEqual((await news(mona, 'sugdone', id)).map((n: any) => [n.data.yes, n.data.no]), [[0, 1]])
  // One that its own author takes back is nobody's news.
  await read(boss); m.suggest(by('two'), ...type('!')); await nap(260); upToDate(id)
  m.write(resolve(m.node(), () => 'no')); await nap(260); upToDate(id); await later(70000)
  assert.equal((await news(boss, 'sug', id)).length, 0); assert.equal((await boss.call('sug.list', { page: id })).length, 1)
  o.close(); m.close()
})
test('only those who may edit answer, and only for what waits there', async () => {
  const id = await paper([B('p', 'one two', null, { id: 'one' })]), m = await open(mona, id)
  m.suggest(by('one'), ...type(' big')); await nap(260); upToDate(id)
  const w = name(id, ' big')
  await refused(() => mona.call('sug.done', { page: id, list: [w], ok: true }), 'need_content')
  assert.deepEqual(await boss.call('sug.done', { page: id, list: [{ by: mona.id, id: 'nothing' }], ok: true }), { n: 0 })
  // Said to be answered while it still stands there, it is not.
  await boss.call('sug.done', { page: id, list: [w], ok: true }); const t = Date.now; Date.now = () => t() + 9000
  try { const o = await open(boss, id); o.edit(by('two'), ...type('.')); await nap(60); upToDate(id); o.close() } finally { Date.now = t }
  assert.deepEqual(await boss.call('sug.list', { page: id }), [])
  m.close()
})
test('people can talk about a suggestion until it is answered', async () => {
  const id = await paper([B('p', 'one two', null, { id: 'one' })]), m = await open(mona, id)
  m.suggest(by('one'), ...type(' big')); await nap(260); upToDate(id)
  const w = name(id, ' big'), t = await adam.call('thread.add', { page: id, sug: w, body: ['How big?'] })
  assert.deepEqual([t.sug, t.comments.length], [`${mona.id}:${w.id}`, 1])
  assert.equal((await news(mona, 'reply', id)).length, 1); assert.equal((await news(boss, 'comment', id)).length, 1)
  assert.equal((await mona.call('thread.add', { page: id, sug: w, body: ['Very'] })).id, t.id); assert.equal((await news(adam, 'reply', id)).length, 1)
  await refused(() => adam.call('thread.add', { page: id, sug: { by: mona.id, id: 'nothing' }, body: ['?'] }), 'not_found')
  const o = await open(boss, id), was = o.node(), there = async () => (await adam.call('thread.list', { page: id }))[0]
  await decide(boss, id, ' big', true); assert.equal((await there()).dby, boss.id); assert.ok((await there()).done)
  o.write(was); await nap(60); upToDate(id); assert.equal((await there()).done, null)
  o.close(); m.close()
})
