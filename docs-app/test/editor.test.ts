// How the page behaves under the keyboard, checked without a browser.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EditorState, TextSelection } from 'prosemirror-state'
import type { Command } from 'prosemirror-state'
import { flat, lines, writing } from './suggested.ts'
import { B, cleanDoc, cols, schema, type J } from '../shared/schema.ts'
import { backspace, between, blockSelection, cutSel, del, duplicate, enter, find, folds, idKeeper, indentCmd, insertBlocks, linkUrl, markWords, move, outdentCmd, outline, picked, pickBlocks, removeIds, swap, turn, fromJ } from '../client/src/editor/pm.ts'

// "bullet:text" lines, two spaces per level. "|" is the caret, "[" and "]" a selection.
function doc(src: string): EditorState {
  const lines = src.split('\n').filter((l) => l.trim())
  let i = 0
  const level = (d: number): J[] => {
    const out: J[] = []
    while (i < lines.length) {
      const m = /^( *)([a-z0-9]+)(\*?):(.*)$/.exec(lines[i])!
      const at = m[1].length / 2
      if (at < d) break
      i++
      const kids = level(d + 1)
      if (m[2] === 'divider') { out.push({ type: 'divider', attrs: { id: 'd' + i } }); continue }
      if (m[2] === 'pre') { out.push({ type: 'pre', attrs: { id: 'x' + i }, content: m[4] ? [{ type: 'text', text: m[4] }] : [] }); continue }
      const id = m[4].replace(/[|[\]]/g, '').trim() || 'e' + i
      out.push(B(m[2] as any, m[4] ? [{ type: 'text', text: m[4] }] : [], kids, { id, tog: !!m[3] }))
    }
    return out
  }
  let d = schema.nodeFromJSON(cleanDoc(level(0)))
  // Take the marks out again and remember where they were.
  let s = EditorState.create({ doc: d, plugins: [blockSelection(), idKeeper(() => false)] })
  const at: Record<string, number> = {}
  for (const c of ['|', '[', ']']) { let p = -1; s.doc.descendants((n, pos) => { if (n.isText && n.text!.includes(c)) p = pos + n.text!.indexOf(c) }); if (p >= 0) { s = s.apply(s.tr.delete(p, p + 1)); at[c] = p } }
  if ('|' in at) s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, at['|'])))
  if ('[' in at) s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, at['['], at[']'])))
  return s
}
function show(s: EditorState, caret = true): string {
  const out: string[] = []
  const { from, empty } = s.selection
  const walk = (n: any, start: number, d: number) => n.forEach((c: any, off: number) => {
    const pos = start + off, pad = '  '.repeat(d)
    if (c.type.name === 'blk') {
      let t = c.firstChild.textContent
      const a = pos + 2
      if (caret && empty && s.selection instanceof TextSelection && from >= a && from <= a + c.firstChild.content.size) t = t.slice(0, from - a) + '|' + t.slice(from - a)
      out.push(pad + c.attrs.t + (c.attrs.tog ? '*' : '') + ':' + t)
      c.forEach((k: any, o: number) => { if (k.type.name === 'kids') walk(k, pos + 1 + o + 1, d + 1) })
    } else if (c.type.name === 'cols') { out.push(pad + 'cols'); c.forEach((k: any, o: number) => { out.push(pad + ' col'); walk(k, pos + 1 + o + 1, d + 1) }) } else out.push(pad + c.type.name + (c.textContent ? ':' + c.textContent : ''))
  })
  walk(s.doc, 0, 0)
  return out.join('\n')
}
const run = (s: EditorState, ...cs: Command[]) => { for (const c of cs) c(s, (tr) => { s = s.apply(tr) }); s.doc.check(); return s }
const is = (s: EditorState, want: string) => assert.equal(show(s), want.split('\n').map((l) => l.replace(/^ {4}/, '')).filter((l) => l.trim()).join('\n'))

test('Enter splits text and keeps lists going', () => {
  is(run(doc('p:hel|lo'), enter), `
    p:hel
    p:|lo`)
  is(run(doc('bullet:one|'), enter), `
    bullet:one
    bullet:|`)
  is(run(doc('h2:Title|'), enter), `
    h2:Title
    p:|`)
  is(run(doc('todo:|do it'), enter), `
    todo:
    todo:|do it`)
  // An empty item ends the list.
  is(run(doc('bullet:one\nbullet:|'), enter), `
    bullet:one
    p:|`)
  // An empty nested item goes out one level first.
  is(run(doc('bullet:one\n  bullet:two\n  bullet:|'), enter), `
    bullet:one
      bullet:two
    bullet:|`)
})
test('Enter in a block with something under it', () => {
  is(run(doc('bullet:one|\n  bullet:under'), enter), `
    bullet:one
      bullet:|
      bullet:under`)
  is(run(doc('bullet:on|e\n  bullet:under'), enter), `
    bullet:on
    bullet:|e
      bullet:under`)
  folds.open.clear()
  is(run(doc('toggle:shut|\n  p:hidden'), enter), `
    toggle:shut
      p:hidden
    toggle:|`)
  folds.set('open', true)
  is(run(doc('toggle:open|\n  p:seen'), enter), `
    toggle:open
      p:|
      p:seen`)
  is(run(doc('callout:note|'), enter), `
    callout:note
      p:|`)
})
test('Backspace at the start: style first, then level, then joins', () => {
  is(run(doc('p:a\nbullet:|b'), backspace), `
    p:a
    p:|b`)
  is(run(doc('p:a\nbullet:|b'), backspace, backspace), `
    p:a|b`)
  is(run(doc('bullet:a\n  p:|b\n  p:c'), backspace), `
    bullet:a
    p:|b
      p:c`)
  // What was under the joined block stays, now under the block above.
  is(run(doc('p:a\np:|b\n  p:c'), backspace), `
    p:a|b
      p:c`)
  // It joins the last line people can see, not the parent.
  is(run(doc('bullet:a\n  bullet:deep\np:|b'), backspace), `
    bullet:a
      bullet:deep|b`)
  is(run(doc('p:a\ndivider:\np:|b'), backspace), `
    p:a
    p:|b`)
  is(run(doc('p:|only'), backspace), `
    p:|only`)
  is(run(doc('pre:code\np:|'), backspace), `
    pre:code`)
})
test('Delete at the end pulls the next block up', () => {
  is(run(doc('p:a|\np:b\n  p:c'), del), `
    p:a|b
    p:c`)
  is(run(doc('p:a|\ndivider:\np:b'), del), `
    p:a|
    p:b`)
})
test('Tab and Shift+Tab', () => {
  is(run(doc('bullet:a\nbullet:b|\nbullet:c'), indentCmd), `
    bullet:a
      bullet:b|
    bullet:c`)
  is(run(doc('bullet:a\n  bullet:b|\n  bullet:c'), outdentCmd), `
    bullet:a
    bullet:b|
      bullet:c`)
  is(run(doc('p:|first'), indentCmd), `
    p:|first`)
  const s = run(doc('p:a\np:[b\np:c]'), indentCmd)
  assert.equal(show(s, false), 'p:a\n  p:b\n  p:c')
  assert.equal(s.doc.textBetween(s.selection.from, s.selection.to, '/'), 'b/c')
})
test('deleting a selection over several blocks', () => {
  const cut = (x: string) => { let s = doc(x); s = s.apply(cutSel(s.tr)); s.doc.check(); return s }
  is(cut('p:he[llo\nbullet:x\n  p:deep\nh1:wor]ld'), `
    p:he|ld`)
  is(cut('p:a[a\nbullet:b\n  bullet:c]c\n    p:d\np:e'), `
    p:a|c
      p:d
    p:e`)
  is(cut('bullet:one\n  bullet:t[wo\np:th]ree\n  p:kid'), `
    bullet:one
      bullet:t|ree
      p:kid`)
})
test('moving, columns and copies', () => {
  let s = doc('p:a\np:b\np:c')
  let tr = s.tr
  assert.ok(move(tr, ['c'], { id: 'a', how: 'right' }))
  s = s.apply(tr); s.doc.check()
  assert.equal(show(s, false), 'cols\n col\n  p:a\n col\n  p:c\np:b')
  tr = s.tr; assert.ok(move(tr, ['b'], { id: 'c', how: 'right' })); s = s.apply(tr); s.doc.check()
  assert.equal(show(s, false), 'cols\n col\n  p:a\n col\n  p:c\n col\n  p:b')
  // Emptying columns until one is left puts its blocks back on the page.
  tr = s.tr; removeIds(tr, ['c']); s = s.apply(tr); s.doc.check()
  assert.equal(show(s, false), 'cols\n col\n  p:a\n col\n  p:b')
  tr = s.tr; removeIds(tr, ['a']); s = s.apply(tr); s.doc.check()
  assert.equal(show(s, false), 'p:b')
  s = doc('p:a\n  p:in\np:b')
  tr = s.tr; assert.equal(move(tr, ['a'], { id: 'in', how: 'before' }), false)
  tr = s.tr; assert.ok(move(tr, ['b'], { id: 'a', how: 'inside' })); s = s.apply(tr)
  assert.equal(show(s, false), 'p:a\n  p:in\n  p:b')
  tr = s.tr; swap(tr, ['b'], true); s = s.apply(tr)
  assert.equal(show(s, false), 'p:a\n  p:b\n  p:in')
  tr = s.tr; const ids = duplicate(tr, ['a']); s = s.apply(tr)
  assert.equal(show(s, false), 'p:a\n  p:b\n  p:in\np:a\n  p:b\n  p:in')
  assert.notEqual(ids[0], 'a')
  const seen = outline(s.doc, true).map((x) => x.node.attrs.id)
  assert.equal(new Set(seen).size, seen.length)
})
test('turning blocks into other kinds', () => {
  let s = doc('p:a\n  p:b\ntodo:c')
  let tr = turn(s.tr, ['a', 'c'], 'h2'); s = s.apply(tr)
  assert.equal(show(s, false), 'h2:a\n  p:b\nh2:c')
  s = s.apply(turn(s.tr, ['a'], 'th3')); assert.equal(show(s, false), 'h3*:a\n  p:b\nh2:c')
  s = s.apply(turn(s.tr, ['a'], 'pre')); s.doc.check(); assert.equal(show(s, false), 'pre:a\np:b\nh2:c')
  s = s.apply(turn(s.tr, ['a'], 'bullet')); s.doc.check(); assert.equal(show(s, false), 'bullet:a\np:b\nh2:c')
  assert.equal(find(s.doc, 'a')!.node.attrs.id, 'a')
})
test('choosing whole blocks', () => {
  let s = doc('p:a\nbullet:b\n  bullet:c\n  bullet:d\np:e')
  folds.open.clear()
  assert.deepEqual(between(s.doc, 'a', 'e'), ['a', 'b', 'e'])
  assert.deepEqual(between(s.doc, 'c', 'd'), ['c', 'd'])
  assert.deepEqual(between(s.doc, 'd', 'e'), ['d', 'e'].filter((x) => x !== 'z'))
  s = s.apply(pickBlocks(s.tr, ['a', 'b']))
  assert.deepEqual(picked(s), ['a', 'b'])
  const tr = s.tr; removeIds(tr, ['a']); s = s.apply(tr)
  assert.deepEqual(picked(s), ['b'])
  s = s.apply(pickBlocks(s.tr, null))
  assert.deepEqual(picked(s), [])
})
test('pasting blocks joins the text around the caret', () => {
  const put = (x: string, js: J[], join = true) => { let s = doc(x); s = s.apply(insertBlocks(s.tr, fromJ(js), { join })); s.doc.check(); return s }
  is(put('p:he|llo', [B('p', 'X')]), `
    p:heX|llo`)
  is(put('p:he|llo', [B('p', 'X'), B('bullet', 'Y')]), `
    p:heX
    bullet:Y|llo`)
  is(put('p:|', [B('h1', 'Big'), B('p', 'end')]), `
    h1:Big
    p:end|`)
  is(put('bullet:|', [B('p', 'plain')]), `
    bullet:plain|`)
  is(put('p:text|', [{ type: 'divider', attrs: { id: 'q' } }, B('p', 'z')], false), `
    p:text
    divider
    p:z|`)
  const s = put('p:a|', [cols([B('p', '1')], [B('p', '2')])], false)
  assert.equal(show(s, false), 'p:a\ncols\n col\n  p:1\n col\n  p:2')
})
test('two blocks never keep the same id', () => {
  let s = doc('p:a\np:b')
  s = s.apply(s.tr.insert(s.doc.content.size, s.doc.firstChild!))
  const ids = outline(s.doc, true).map((x) => x.node.attrs.id)
  assert.equal(ids.length, 3); assert.equal(new Set(ids).size, 3); assert.equal(ids[0], 'a')
})

test('a comment on some words marks them, and the caret stays after them', () => {
  const s = doc('p:one [two] three')
  const n = s.apply(markWords(s, s.selection.from, s.selection.to, 'c1'))
  const marked: string[] = []
  n.doc.descendants((x) => { if (x.marks.some((m) => m.type.name === 'cm' && m.attrs.id === 'c1')) marked.push(x.text!) })
  assert.deepEqual(marked, ['two'])
  assert.equal(n.selection.empty, true)
  assert.equal(n.selection.from, s.selection.to)
})

test('an address that was just typed becomes a link, without the punctuation after it', () => {
  const said = (src: string) => { const s = doc('p:' + src + '|'); const t = linkUrl(s); if (!t) return null; const out: string[] = []; s.apply(t).doc.descendants((n) => { const m = n.marks.find((x) => x.type.name === 'link'); if (m) out.push(n.text + ' > ' + m.attrs.href) }); return out }
  assert.deepEqual(said('see https://example.com/a?b=1'), ['https://example.com/a?b=1 > https://example.com/a?b=1'])
  assert.deepEqual(said('www.example.com.'), ['www.example.com > https://www.example.com'])
  assert.deepEqual(said('(https://example.com/x)'), ['https://example.com/x > https://example.com/x'])
  assert.deepEqual(said('https://example.com/a_(b)'), ['https://example.com/a_(b) > https://example.com/a_(b)'])
  assert.deepEqual(said('شوف https://example.com/a،'), ['https://example.com/a > https://example.com/a'])
  assert.equal(said('no address here'), null); assert.equal(said('https://'), null); assert.equal(said('https://example.com and more'), null)
})

test('Delete at the end of a column joins the text of the next one, whatever becomes of the columns', () => {
  const s = run(writing(`
    p:above
    cols:
      col:
        p:left|
      col:
        p:right`), del)
  assert.equal(lines(s.doc, { caret: s }), flat(`
    p:above
    p:left|right`))
})
