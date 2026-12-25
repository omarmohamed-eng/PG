import { test } from 'node:test'
import assert from 'node:assert/strict'
import { B, N, T, schema, docText } from '../shared/schema.ts'
import { diffDocs } from '../shared/diff.ts'

const doc = (...c: any[]) => ({ type: 'doc', content: c.map((x) => (x.toJSON ? x.toJSON() : x)) }) as any
const id = (b: any, i: string) => ({ ...b, attrs: { ...b.attrs, id: i } })
const marked = (d: any, m: string) => { let s = ''; const go = (n: any) => { if (n.type === 'text' && n.marks?.some((x: any) => x.type === m)) s += n.text; for (const c of n.content || []) go(c) }; go(d); return s }

test('one changed word is marked and the rest is left alone', () => {
  const a = doc(id(B('p', 'We send the offer on Monday morning'), 'a')), b = doc(id(B('p', 'We send the offer on Tuesday morning'), 'a'))
  const r = diffDocs(a, b)
  assert.equal(marked(r.doc, 'del'), 'Monday'); assert.equal(marked(r.doc, 'ins'), 'Tuesday')
  assert.deepEqual(r.words, { ins: 1, del: 1 }); assert.deepEqual([r.ins, r.del], [[], []])
  schema.nodeFromJSON(r.doc).check()
})
test('Arabic words with marks above letters stay whole', () => {
  const r = diffDocs(doc(id(B('p', 'هنبعت العرض يوم الاثنين الصبح'), 'a')), doc(id(B('p', 'هنبعت العرض يوم التلات الصبح'), 'a')))
  assert.equal(marked(r.doc, 'del'), 'الاثنين'); assert.equal(marked(r.doc, 'ins'), 'التلات')
})
test('blocks added, removed and nested are shown in their places', () => {
  const a = doc(id(B('p', 'one'), 'a'), id(B('p', 'two'), 'b'), id(B('p', 'three'), 'c'))
  const b = doc(id(B('p', 'one'), 'a'), id(B('p', 'three'), 'c'), id(B('todo', 'four'), 'd'))
  const r = diffDocs(a, b)
  assert.deepEqual(r.doc.content!.map((x: any) => x.attrs.id), ['a', 'b', 'c', 'd'])
  assert.deepEqual([r.ins, r.del], [['d'], ['b']])
  schema.nodeFromJSON(r.doc).check()
})
test('the same page twice has no changes', () => {
  const a = doc(id(B('h1', 'Title'), 'a'), id(N('divider'), 'x'), id(B('p', 'text'), 'b'))
  const r = diffDocs(a, JSON.parse(JSON.stringify(a)))
  assert.deepEqual([r.ins, r.del, r.words], [[], [], { ins: 0, del: 0 }]); assert.equal(docText(r.doc), docText(a))
})
test('a sentence rewritten from nothing is shown whole, not word by word', () => {
  const r = diffDocs(doc(id(B('p', 'the quick brown fox jumps over the lazy dog'), 'a')), doc(id(B('p', 'our team meets every Sunday to plan the week ahead'), 'a')))
  assert.equal(marked(r.doc, 'del'), 'the quick brown fox jumps over the lazy dog')
})
test('large pages are compared quickly', () => {
  const many = (n: number, f: (i: number) => string) => doc(...Array.from({ length: n }, (_, i) => id(B('p', f(i)), 'b' + i)))
  const t = performance.now()
  const r = diffDocs(many(3000, (i) => `line ${i} of the page with some words`), many(3000, (i) => `line ${i} of the page with ${i % 50 ? 'some' : 'other'} words`))
  assert.equal(r.words.ins, 60); assert.ok(performance.now() - t < 1500)
})
export { T }
