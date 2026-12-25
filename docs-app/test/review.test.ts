import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { boot, invited, nap, Person, Y } from './kit.ts'
import { by, open } from './pageroom.ts'
import { lines, rub, type } from './suggested.ts'
import { B, schema, type J } from '../shared/schema.ts'
import { resolve } from '../shared/suggest.ts'

const app = await boot(4407)
const { readDoc } = await import('../server/docs.ts')
let boss: Person, mona: Person, sp: string
before(async () => {
  boss = new Person(app.base)
  await boss.post('/api/setup', { name: 'Omar', email: 'omar@example.com', password: 'password1', ws: 'DigiTell' })
  sp = (await boss.start()).spaces[0].id
  mona = await invited(boss, 'Mona')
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
