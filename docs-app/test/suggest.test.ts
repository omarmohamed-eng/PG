// Suggested edits: what a page says while suggestions wait, and what accepting or turning them down leaves.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Fragment, type Node } from 'prosemirror-model'
import { EditorState, TextSelection, type Command } from 'prosemirror-state'
import { B, schema, type J } from '../shared/schema.ts'
import { agreed, answered, copied, copiedWords, listSugs, onlySuggests, onto, read, resolve, taken, waits, type Pick } from '../shared/suggest.ts'
import { backspace, blockAt, cutLines, del, duplicate, enter, find, fromJ, going, indentCmd, insertBlocks, move, outdentCmd, pickBlocks, remains, removeIds, swap, toggleMark, turn } from '../client/src/editor/pm.ts'
import { marked, strikeFirst } from '../client/src/editor/offer.ts'
import { flat, lines, page, pickedTexts, plainly, press, rub, rubNext, suggest, times, type, writing } from './suggested.ts'

const is = (d: Node, want: string) => assert.equal(lines(d), flat(want))
const yes: Pick = () => 'yes', no: Pick = () => 'no'

/* ---------- reading a page while suggestions wait ---------- */
test('a page without suggestions is read as it is', () => {
  const j: J = { type: 'doc', content: [B('p', 'hello **you**'), B('todo', 'one', [B('p', 'two')])] }
  assert.equal(agreed(j), j)
  const d = page('p:hello')
  assert.equal(resolve(d, no), d)
})
test('what waits does not count until somebody accepts it', () => {
  const j = page(`
    h1(t=p):Title
    p:he{-llo-}{+y+} you
    +p:new
    -p:old
    todo:list
      +todo:new under
      -todo:old under`).toJSON() as J
  is(schema.nodeFromJSON(agreed(j)), `
    p:Title
    p:hello you
    p:old
    todo:list
      todo:old under`)
})
test('things in a line that are not text can be suggested too', () => {
  const d = page('p:a{+⏎+}b {-@omar-}{+@mai+}')
  is(resolve(d, no), 'p:ab @omar')
  is(resolve(d, yes), 'p:a⏎b @mai')
})

/* ---------- accepting and turning down ---------- */
test('accepting keeps what was added and lets go of what was struck', () => {
  is(resolve(page(`
    h1(t=p,c=null):Title
    p:he{-llo-}{+y+} you
    +p:new
    -p:old
    +cols:
      col:
        +p:left
      col:
        +p:right
    -divider`), yes), `
    h1:Title
    p:hey you
    p:new
    cols
      col
        p:left
      col
        p:right`)
})
test('one person\u2019s suggestions, or a single one, can be answered while the others wait', () => {
  const src = `
    p:he{-llo-}{+y+} {+ali/big +}you{+ali2/!+}
    +ali/p:new
    h1(t=p@ali):Title`
  is(resolve(page(src), (w) => (w.by === 'me' ? 'yes' : null)), `
    p:hey {+ali/big +}you{+ali/!+}
    +ali/p:new
    h1(t=p@ali):Title`)
  is(resolve(page(src), (w) => (w.id === 'ali2' ? 'no' : null)), `
    p:he{-llo-}{+y+} {+ali/big +}you
    +ali/p:new
    h1(t=p@ali):Title`)
})
test('an answer is only about the suggestions it names', () => {
  const d = page(`
    p:one {+two+}{-ali/three-}
    +ali2/p:four
    -p:five`)
  is(answered(d, [{ by: 'me', id: 'me' }], true), `
    p:one two{-ali/three-}
    +ali/p:four`)
  is(answered(d, [{ by: 'ali', id: 'ali' }, { by: 'ali', id: 'ali2' }], false), `
    p:one {+two+}three
    -p:five`)
  assert.equal(answered(d, [{ by: 'ali', id: 'me' }], true), d)
})
test('what waits is found wherever it is in a page', () => {
  const d = page(`
    p:agreed
    p:he{-llo-}
    p:over
      p:under
        -p:old
    h1(t=p):title
    table:a|b {+@mai+}
    p:x{+⏎+}y
    code:plain`)
  assert.deepEqual(d.content.content.map(waits), [false, true, true, true, true, true, false])
  assert.equal(waits(d), true)
  assert.equal(waits(answered(d, [{ by: 'me', id: 'me' }], true)), false)
})
test('words that one person added and another struck answer to both', () => {
  const d = page('p:a {-{+ali/big +}-}b')
  is(resolve(d, (w) => (w.by === 'ali' ? 'yes' : null)), 'p:a {-big -}b')
  is(resolve(d, (w) => (w.by === 'ali' ? 'no' : null)), 'p:a b')
  is(resolve(d, (w) => (w.by === 'me' ? 'yes' : null)), 'p:a b')
  is(resolve(d, (w) => (w.by === 'me' ? 'no' : null)), 'p:a {+ali/big +}b')
})
test('a block that goes leaves behind what was never part of it', () => {
  is(resolve(page(`
    +toggle:mine
      +p:mine too
      p:theirs
        +p:mine again
    p:end`), no), `
    p:theirs
    p:end`)
  is(resolve(page(`
    -toggle:old
      -p:old too
      p:written since
    p:end`), yes), `
    p:written since
    p:end`)
})
test('nothing empty stays behind', () => {
  // A list under a line, a column, a tab and the page itself.
  is(resolve(page(`
    p:a
      -p:under`), yes), 'p:a')
  is(resolve(page(`
    cols:
      col:
        p:left
      col:
        -p:right`), yes), 'p:left')
  is(resolve(page(`
    cols:
      col:
        p:one
      col:
        -p:two
      col:
        p:three`), yes), `
    cols
      col
        p:one
      col
        p:three`)
  is(resolve(page(`
    tabs:
      tab:First
        -p:one
      tab:Second
        p:two`), yes), `
    tabs
      tab:First
        p:
      tab:Second
        p:two`)
  is(resolve(page('-p:all there was'), yes), 'p:')
})
test('a block that was moved is the same block once the move is accepted', () => {
  const d = page(`
    -p#one:one
    p:two
    +p#copy:one`)
  // The copy remembers which block it stands for.
  const from = d.type.create(null, [d.child(0), d.child(1), d.child(2).type.create({ ...d.child(2).attrs, sug: d.child(2).attrs.sug.replace('"id":"me"', '"id":"me","from":"one"') }, d.child(2).content)])
  const y = resolve(from, yes)
  is(y, `
    p:two
    p:one`)
  assert.equal(y.child(1).attrs.id, 'one')
  assert.equal(resolve(from, no).child(0).attrs.id, 'one')
})
test('tables keep their shape', () => {
  const d = page('table:a{+1+},b;{-c-},d')
  is(resolve(d, yes), 'table:a1,b;,d')
  is(resolve(d, no), 'table:a,b;c,d')
  is(resolve(page('+table:a,b\np:x'), no), 'p:x')
})

/* ---------- writing suggestions ---------- */
const me = (src: string, ...cs: Command[]) => suggest(writing(src), 'me', ...cs)
const at = (s: EditorState, want: string) => assert.equal(lines(s.doc, { caret: s }), flat(want))
const refused = (f: () => any, why: string) => assert.throws(f, new RegExp('refused: ' + why))
/** How many suggestions there are, whoever made them. */
const names = (s: EditorState) => new Set([...lines(s.doc, { ids: true }).matchAll(/([a-z]+\d*)\//g)].map((m) => m[1])).size
/** The same without suggesting, as anybody who may edit the page does it. */
const edit = (src: string, ...cs: Command[]): EditorState => { const s = writing(src); return plainly(s, ...cs) || s }
const ed = (f: (tr: any) => any): Command => (s, d) => { const tr = s.tr; if (f(tr) === false) return false; d?.(tr); return true }

test('what is typed is marked as added, as one suggestion', () => {
  const s = me('p:hello| world', ...type(' big'))
  at(s, 'p:hello{+ big+}| world')
  assert.equal(names(s), 1)
})
test('Backspace strikes the letters and leaves the caret before them', () => {
  const s = me('p:hello wor|ld', ...times(3, rub))
  at(s, 'p:hello |{-wor-}ld')
  assert.equal(names(s), 1)
  at(suggest(s, 'me', ...type('x')), 'p:hello {+x+}|{-wor-}ld')
})
test('Delete strikes the letters and goes on after them', () => {
  const s = me('p:he|llo', ...times(2, rubNext))
  at(s, 'p:he{-ll-}|o')
  assert.equal(names(s), 1)
})
test('typing over words strikes them and puts the new ones after them', () => {
  const s = me('p:say [hello] now', ...type('hi'))
  at(s, 'p:say {-hello-}{+hi+}| now')
  assert.equal(names(s), 1)
})
test('which of two equal letters goes is where the caret was', () => {
  at(me('p:hel|lo', rub), 'p:he|{-l-}lo')
  at(me('p:hell|o', rub), 'p:hel|{-l-}o')
  at(me('p:hel|lo', ...type('l')), 'p:hel{+l+}|lo')
})
test('taking back what was only suggested really takes it out', () => {
  at(me('p:a{+bcd+}|e', rub), 'p:a{+bc+}|e')
  at(me('p:a{+[bcd]+}e', rub), 'p:a|e')
  at(me('p:x{-y-}[z{+w+}v]', rub), 'p:x{-yzv-}|')
})
test('what somebody else suggested is struck, not taken out', () => {
  at(me('p:a{+ali/bcd+}|e', rub), 'p:a{+ali/bc+}|{-{+ali/d+}-}e')
  at(me('p:a{-ali/bc-}|d', rub), 'p:a{-ali/b|c-}d')
})
test('writing inside somebody else\u2019s words is still one\u2019s own', () => {
  at(me('p:a{+ali/b|c+}d', ...type('x')), 'p:a{+ali/b+}{+x+}|{+ali/c+}d')
  at(me('p:a{-ali/b|c-}d', ...type('x')), 'p:a{-ali/b-}{+x+}|{-ali/c-}d')
  // Also when it is over struck words that have the same letter in them.
  at(me('p:a{-ali/[bcb]e-}d', ...type('b')), 'p:a{-ali/bcb-}{+b+}|{-ali/e-}d')
})
test('what an editor writes in the middle of struck words is not struck', () => {
  at(edit('p:a{-ali/b|c-}d', ...type('xy')), 'p:a{-ali/b-}xy|{-ali/c-}d')
  at(edit('p:a{-ali/bc-}|d', ...type('x')), 'p:a{-ali/bc-}x|d')
  // In words that somebody added it belongs to them.
  at(edit('p:a{+ali/b|c+}d', ...type('x')), 'p:a{+ali/bx|c+}d')
  // Struck words that come along from another line stay as they are.
  at(edit('p:a{-ali/b-}\np:|{-ali/cd-}', backspace), 'p:a{-ali/b|cd-}')
})
test('typing back what was struck leaves no suggestion', () => {
  at(me('p:say [hello] now', ...type('hello')), 'p:say hello| now')
  at(me('p:hello wor|ld', ...times(3, rub), ...type('wor')), 'p:hello wor|ld')
})
test('a different style is the same words in place of the old ones', () => {
  const s = me('p:say [hello] now', toggleMark('b'))
  at(s, 'p:say {-hello-}[{+*hello*+}] now')
  at(suggest(s, 'me', toggleMark('b')), 'p:say [hello] now')
  // What is struck already does not come back in another style.
  at(me('p:[a{-b-}{+c+}]', toggleMark('b')), 'p:{-ab-}[{+*ac*+}]')
  at(me('p:[a{-ali/b-}c]', toggleMark('b')), 'p:{-a-}{-ali/b-}{-c-}[{+*ac*+}]')
  // Nor does it keep the button from taking the style off again.
  at(me('p:[a{-ali/b-}c]', toggleMark('b'), toggleMark('b')), 'p:[a{-ali/b-}c]')
})
test('letters made of several signs are never cut in half', () => {
  at(me('p:a\u{1F600}|b', (s, d) => { d?.(s.tr.insertText('\u{1F603}', s.selection.from - 2, s.selection.from)); return true }), 'p:a{-\u{1F600}-}{+\u{1F603}+}|b')
  at(me('p:\u0628\u064E|\u062A', rub), 'p:{-\u0628\u064E-}{+\u0628+}|\u062A')
})
test('a long rewrite only touches the words that changed', () => {
  const s = me('p:[the meeting starts at nine in the big room]', (st, d) => { d?.(st.tr.insertText('the meeting starts at ten in the small room')); return true })
  at(s, 'p:the meeting starts at {-nine-}{+ten+} in the {-big-}{+small+} room|')
  assert.equal(names(s), 1)
})
test('Enter moves the rest of the line into a new block, and Backspace brings it back', () => {
  const s = me('p:hel|lo', enter)
  at(s, `
    p:hel{-lo-}
    +p:|lo`)
  assert.equal(names(s), 1)
  at(suggest(s, 'me', backspace), 'p:hel|lo')
})
test('a new block is one suggestion, with whatever is written in it', () => {
  const s = me('bullet:one|', enter, ...type('two'), enter, ...type('three'))
  at(s, `
    bullet:one
    +bullet:two
    +bullet:three|`)
  // Lines written in one go belong together.
  assert.equal(names(s), 1)
  at(suggest(s, 'me', ...times(5, rub), backspace, backspace), `
    bullet:one
    +bullet:two|`)
})
test('joining two blocks', () => {
  at(me('p:one\np:|two', backspace), `
    p:one|{+two+}
    -p:two`)
  at(me('p:one|\np:two', del), `
    p:one|{+two+}
    -p:two`)
})
test('words that somebody struck do not come along when their line is joined to another', () => {
  at(me(`
    p:one {-ali/two-}
    p:|{-ali/three-} four`, backspace), `
    p:one {-ali/two-}|{+ four+}
    -p:{-ali/three-} four`)
  at(me(`
    +p:one
    p:|{-ali/three-} four`, backspace), `
    +p:one| four
    -p:{-ali/three-} four`)
})
test('removing blocks strikes them with all they hold', () => {
  at(me(`
    toggle#a:list
      p:under
        p:deeper
    +p#b:mine
    p:end|`, ed((tr) => { removeIds(tr, ['a', 'b']) })), `
    -toggle:list
      -p:under
        -p:deeper
    p:end|`)
})
test('what others put inside something of mine does not go with it unseen', () => {
  at(me(`
    +toggle#a:mine
      +ali/p:his
      +p:mine too
    p:end|`, ed((tr) => { removeIds(tr, ['a']) })), `
    +ali/-p:his
    p:end|`)
})
test('changing what a block is remembers what it was', () => {
  const into = (t: any) => ed((tr) => { turn(tr, ['Title'], t) })
  const s = me('p:|Title', into('h1'))
  at(s, 'h1(t=p):|Title')
  at(suggest(s, 'me', into('h2')), 'h2(t=p):|Title')
  at(suggest(s, 'me', into('p')), 'p:|Title')
  at(me('+p:|Title', into('h1')), '+h1:|Title')
  at(me('todo:|Title', ed((tr) => { const f = find(tr.doc, 'Title')!; tr.setNodeMarkup(f.pos, null, { ...f.node.attrs, chk: true }) })), 'todo(chk=false):|Title')
})
test('turning a line into code takes its words as they would be, and what waits about the block stays', () => {
  at(me('p:say {-old-}{+new+} words|', ed((tr) => { turn(tr, tr.selection.$from.node(-1).attrs.id ? [tr.selection.$from.node(-1).attrs.id] : [], 'pre') })), `
    -p:say old words
    +pre:say new words|`)
  assert.equal(lines(suggest(writing('+-ali/p#x:mine'), 'me', ed((tr) => { turn(tr, ['x'], 'pre') })).doc), '+-ali/pre:mine')
})
test('a change on top of somebody else\u2019s change of the same block becomes a block of its own', () => {
  at(me('h1(t=p@ali):|Title', ed((tr) => { turn(tr, ['Title'], 'h2') })), `
    -h1(t=p@ali):Title
    +h2:|Title`)
})
test('blocks that are put in are marked as added', () => {
  at(me('p:one|', ed((tr) => { insertBlocks(tr, fromJ([B('h2', 'Two', [], { id: 'x1' }), B('p', '~~gone~~ x', [B('p', 'in')], { id: 'x2' }), { type: 'divider', attrs: { id: 'x3' } }])) })), `
    p:one
    +h2:Two
    +p:gone x
      +p:in
    +divider|`.replace('|', ''))
})
test('moving a block strikes it here and shows a copy there', () => {
  const down: Command = ed((tr) => { swap(tr, ['one'], false); pickBlocks(tr, ['one']) })
  const s = me('p:one\np:two\np:three', down)
  is(s.doc, `
    -p:one
    p:two
    +p:one
    p:three`)
  assert.deepEqual(pickedTexts(s), ['+one'])
  assert.equal(names(s), 1)
  // Moving on moves the copy.
  const id = s.doc.child(2).attrs.id
  const t = suggest(s, 'me', ed((tr) => { swap(tr, [id], false) }))
  is(t.doc, `
    -p:one
    p:two
    p:three
    +p:one`)
  const y = resolve(t.doc, yes)
  is(y, 'p:two\np:three\np:one')
  assert.equal(y.child(2).attrs.id, 'one')
})
test('going in and out of a list', () => {
  const s = me('bullet:one\nbullet:|two', indentCmd)
  at(s, `
    bullet:one
      +bullet:|two
    -bullet:two`)
  // Back where it was, there is nothing left to suggest.
  at(suggest(s, 'me', outdentCmd), `
    bullet:one
    bullet:|two`)
  const t = me('p:one\np:two|\n  p:under', ed((tr) => { swap(tr, ['two'], true) }))
  is(t.doc, `
    +p:two
      +p:under
    p:one
    -p:two
      -p:under`)
  const u = suggest(t, 'me', ed((tr) => { swap(tr, [t.doc.firstChild!.attrs.id], false) }))
  is(u.doc, 'p:one\np:two\n  p:under')
  assert.ok(u.doc.eq(writing('p:one\np:two\n  p:under').doc))
})
test('writing in a block of code makes a changed copy of it', () => {
  const s = me('pre#c:let a|', ...type(' = 1'))
  at(s, `
    -pre:let a
    +pre:let a = 1|`)
  assert.equal(names(s), 1)
})
test('writing in a table marks the words, and a new row makes a changed copy', () => {
  at(me('table:a|,b;c,d', ...type('1')), 'table:a{+1+}|,b;c,d')
  const row = ed((tr) => { const t = tr.doc.firstChild!; tr.insert(t.nodeSize - 1, t.lastChild!) })
  at(me('table:a|,b;c,d', row), `
    -table:a,b;c,d
    +table:a|,b;c,d;c,d`)
  at(me('+table:a|,b;c,d', row), '+table:a|,b;c,d;c,d')
})
test('columns', () => {
  at(me(`
    cols:
      col:
        p:left|
      col:
        p:right`, ...type('!'), enter), `
    cols
      col
        p:left{+!+}
        +p:|
      col
        p:right`)
})
test('a struck block does not come along into columns', () => {
  const s = me(`
    p:one
    -ali/p:two`, ed((tr) => { move(tr, ['one'], { id: 'two', how: 'left' }) }))
  assert.equal(lines(s.doc), flat(`
    -p:one
    -ali/p:two
    +p:one`))
  assert.equal(lines(me(`
    p:one
    -ali/table#t:a,b;c,d
    p:two`, ed((tr) => { move(tr, ['t'], { id: 'one', how: 'before' }) })).doc), flat(`
    p:one
    -ali/table:a,b;c,d
    p:two`))
})
test('taking the last block out of a column strikes it where it is', () => {
  const two = `
    cols:
      col:
        p:left|
      col:
        p:right`
  at(me(two, ed((tr) => { removeIds(tr, ['right']) })), `
    cols
      col
        p:left|
      col
        -p:right`)
  at(me(two.replace('left|', 'left|\n        p:more') + `
      col:
        p:third`, ed((tr) => { removeIds(tr, ['right']) })), `
    cols
      col
        p:left|
        p:more
      col
        -p:right
      col
        p:third`)
  // And a new column stands beside the others.
  const s = me(two + '\n    p:x', ed((tr) => { move(tr, ['x'], { id: 'right', how: 'right' }) }))
  at(s, `
    cols
      col
        p:left|
      col
        p:right
      col
        +p:x
    -p:x`)
  assert.ok(resolve(s.doc, no).eq(writing(two + '\n    p:x').doc))
})
test('how things look cannot be suggested, and nor can pages, databases and buttons', () => {
  const wide = ed((tr) => { tr.setNodeMarkup(1, null, { w: 2 }) })
  refused(() => me('cols:\n  col:\n    p:a\n  col:\n    p:b', wide), 'look')
  refused(() => me('table:a|,b', ed((tr) => { tr.setNodeMarkup(2, null, { ...tr.doc.nodeAt(2)!.attrs, colwidth: [90] }) })), 'look')
  for (const n of ['page', 'db', 'synced', 'button']) refused(() => me('p:a|', ed((tr) => { tr.insert(0, schema.nodes[n].create({ id: 'n' })) })), 'holds')
  refused(() => me('button#b:x\np:a|', ed((tr) => { tr.setNodeMarkup(0, null, { ...tr.doc.firstChild!.attrs, label: 'other' }) })), 'holds')
  // A link to a page only points at it, and what is there can be struck.
  at(me('p:a|', ed((tr) => { tr.insert(0, schema.nodes.page.create({ id: 'n', pid: 'x', link: true })) })), '+page:x\np:a|')
  at(me('page#b:x\np:a|', ed((tr) => { removeIds(tr, ['b']) })), '-page:x\np:a|')
})
test('names and line breaks', () => {
  const at1 = (n: any) => ed((tr) => { tr.replaceSelectionWith(n, false) })
  at(me('p:hi |', at1(schema.nodes.mention.create({ k: 'user', id: 'mai', text: '@mai', uid: 'u' })), ...type('!')), 'p:hi {+@mai+}{+!+}|')
  at(me('p:hi @omar|', rub), 'p:hi |{-@omar-}')
  at(me('p:hi {+@omar+}|', rub), 'p:hi |')
  at(me('p:one| two', at1(schema.nodes.br.create())), 'p:one{+⏎+}| two')
})
test('two people suggest side by side', () => {
  let s = suggest(writing('p:hello wor|ld'), 'ali', ...times(3, rub), ...type('W'))
  at(s, 'p:hello {+ali/W+}|{-ali/wor-}ld')
  s = suggest(s, 'me', ...type('!'), enter)
  at(s, `
    p:hello {+ali/W+}{+!+}{-{-ali/wor-}ld-}
    +p:|ld`.replace('{-{-ali/wor-}ld-}', '{-ali/wor-}{-ld-}'))
  // Mine go, his stay as they were.
  is(resolve(s.doc, (w) => (w.by === 'me' ? 'no' : null)), 'p:hello {+ali/W+}{-ali/wor-}ld')
})
test('a selection over several lines is struck without joining them', () => {
  const cut: Command = (s, d) => { d?.(cutLines(s.tr)); return true }
  at(me('p:he[llo\np:middle\np:wor]ld', cut), `
    p:he{-llo-}|
    -p:middle
    p:{-wor-}ld`)
  at(me('p:[one\np:two]\np:three', cut), `
    p:{-one-}|
    -p:two
    p:three`)
  at(me('p:a[b\nbullet:c\n  bullet:d]e\n  bullet:f', cut, ...type('x')), `
    p:a{-b-}{+x+}|
    bullet:{-c-}
      bullet:{-d-}e
      bullet:f`)
})
test('Backspace and Delete pass over what is struck and go on with the next letter', () => {
  at(me('p:he{-llo-}|', press('Backspace')), 'p:h|{-ello-}')
  at(me('p:|{-he-}llo', press('Delete')), 'p:{-hel-}|lo')
  at(me('p:ab{-ali/c-}{-d-}|', ...times(2, press('Backspace'))), 'p:|{-ab-}{-ali/c-}{-d-}')
  // Also from the middle of it, and over things that are not letters.
  at(me('p:a{-b|c-}d', press('Backspace')), 'p:|{-abc-}d')
  at(me('p:a{-b|c-}d', press('Delete')), 'p:a{-bcd-}|')
  at(me('p:ab{-@omar-}|', press('Backspace')), 'p:a|{-b-}{-@omar-}')
  // What one only suggested oneself goes, also when it stands before struck words.
  at(me('p:a{+bc+}{-d-}|', press('Backspace')), 'p:a{+b+}|{-d-}')
  // A letter made of several signs goes as one.
  at(me('p:a\u{1F468}\u200D\u{1F469}\u200D\u{1F467}{-b-}|', press('Backspace')), 'p:a|{-\u{1F468}\u200D\u{1F469}\u200D\u{1F467}b-}')
  // Without struck words beside the caret they do what they always do.
  at(me('p:he|llo', press('Backspace'), press('Delete'), press('Delete')), 'p:h{-ell-}|o')
})
test('when only struck words are left in a line, Backspace and Delete go on with the line beside it', () => {
  at(me('p:top\np:{-old-}|', press('Backspace')), 'p:top|\n-p:old')
  at(me('p:top\np:{-ali/old-}{-er-}|', press('Backspace')), 'p:top|\n-p:{-ali/old-}er')
  at(me('p:top\np:{-old-}|new', press('Backspace')), 'p:top|{+new+}\n-p:oldnew')
  at(me('p:top|{-old-}\np:new', press('Delete')), 'p:top{-old-}|{+new+}\n-p:new')
  // A heading becomes plain text first, as always.
  at(me('p:top\nh1:{-old-}|new', press('Backspace')), 'p:top\np(t=h1):|{-old-}new')
  // Nothing is before it. When it has nothing left to say, the first line goes too.
  at(me('p:{-old-}|new', press('Backspace')), 'p:|{-old-}new')
  at(me('p:{-ali/ol-}{-d-}|\np:new', press('Backspace')), '-p:{-ali/ol-}d\np:|new')
  at(me('p:{-old-}|', press('Backspace')), 'p:|{-old-}')
  at(me('table#t:a,{-b-}|;c,d', press('Backspace')), 'table:a,|{-b-};c,d')
})
test('Backspace and Delete leave a line that is about to go wherever the caret is in it', () => {
  at(me('p:top\n-p:ol|d\np:new', press('Backspace')), 'p:top|\n-p:old\np:new')
  at(me('p:top\n-ali/p:o|ld\np:new', press('Delete')), 'p:top\n-ali/p:old\np:|new')
  // Words that somebody wrote into it since are not struck.
  at(me('p:top\n-p:ol{+xy+}|d', press('Backspace')), 'p:top\n-p:ol{+x+}|d')
})
test('keys strike what is selected over several lines first, line by line', () => {
  const src = 'p:he[llo\np:mid\np:wor]ld'
  at(me(src, press('Backspace')), 'p:he{-llo-}|\n-p:mid\np:{-wor-}ld')
  at(me(src, press('Delete')), 'p:he{-llo-}|\n-p:mid\np:{-wor-}ld')
  at(me(src, press('Enter'), ...type('x')), 'p:he{-llo-}\n+p:x|\n-p:mid\np:{-wor-}ld')
  at(me(src, strikeFirst, ...type('x')), 'p:he{-llo-}{+x+}|\n-p:mid\np:{-wor-}ld')
})
test('Enter in a cell of a table starts a new line in it, so the table stays the same table', () => {
  at(me('table#t:a|b,c;d,e', press('Enter')), 'table:a{+⏎+}|b,c;d,e')
})
test('what is under a line stays where it is when the line is joined to another or split', () => {
  at(me('p:top\n-p:old\np:|new\n  p:kid', backspace), 'p:top|{+new+}\n-p:old\n-p:new\n  p:kid')
  at(me('p:top|\np:new\n  p:kid\n  p:two\np:end', del), 'p:top|{+new+}\n-p:new\n  p:kid\n  p:two\np:end')
  at(me('p:top|\n  p:new\n    p:kid', del), 'p:top|{+new+}\n  -p:new\n    p:kid')
  at(me('bullet:hel|lo\n  p:kid', press('Enter'), ...type('x')), '+bullet:hel\nbullet:{-hel-}{+x+}|lo\n  p:kid')
  // Below a heading comes plain text, so there the second half is the new one.
  at(me('h1:hel|lo\n  p:kid', press('Enter')), 'h1:hel{-lo-}\n  -p:kid\n+p:|lo\n  +p:kid')
})
test('what is about to go is no line above, below or under another one', () => {
  at(me('p:hello|\n  -p:old\np:end', enter), 'p:hello\n  -p:old\n+p:|\np:end')
  at(edit('p:hello|\n  -ali/p:old\np:end', enter), 'p:hello\n  -ali/p:old\np:|\np:end')
  at(me('p:hello|\n  -p:old\n    p:stays', enter), 'p:hello\n  +p:|\n  -p:old\n    p:stays')
  // Enter in the empty last line of a list still leaves the list.
  at(edit('bullet:a\n  p:|\n  -ali/p:old', enter), 'bullet:a\np:|\n  -ali/p:old')
  at(me('p:a\n-p:old\np:|b', indentCmd), 'p:a\n  +p:|b\n-p:old\n-p:b')
  at(edit('p:a\n-ali/p:old\np:|b', indentCmd), 'p:a\n  p:|b\n-ali/p:old')
  at(edit('-ali/p:old\np:|b', indentCmd), '-ali/p:old\np:|b')
  is(edit('p:a\n-ali/p:old\np:b', ed((tr) => swap(tr, ['b'], true))).doc, 'p:b\np:a\n-ali/p:old')
  is(edit('p:b\n-ali/p:old\np:c', ed((tr) => swap(tr, ['b'], false))).doc, '-ali/p:old\np:c\np:b')
})
test('lines are joined past what is about to go, and never into it', () => {
  // Words that went into a struck block would go with it.
  at(me('p:top\n-p:old\np:|new', backspace), 'p:top|{+new+}\n-p:old\n-p:new')
  at(me('p:top|\n-ali/p:old\n-p:older\np:new', del), 'p:top|{+new+}\n-ali/p:old\n-p:older\n-p:new')
  at(edit('p:top\n-ali/p:old\np:|new', backspace), 'p:top|new\n-ali/p:old')
  at(edit('p:top|\n-ali/p:old\np:new', del), 'p:top|new\n-ali/p:old')
  // What stays inside something that goes is what comes before.
  at(me(`
    p:top
    -p:old
      p:stays
      -p:goes too
    p:|new`, backspace), `
    p:top
    -p:old
      p:stays|{+new+}
      -p:goes too
    -p:new`)
  at(edit('p:top\n-ali/divider#x\np:|new', backspace), 'p:top|new\n-ali/divider')
  // Nothing that stays is there to join it with.
  at(me('-p:old\np:|new', backspace), '-p:old\np:|new')
  at(me('p:top|\n-p:old', del), 'p:top|\n-p:old')
})
test('a line that is about to go is passed over by Backspace and Delete', () => {
  at(me('p:top\n-h2:|old\np:new', backspace), 'p:top|\n-h2:old\np:new')
  at(me('p:top\n-p:old|\np:new', del), 'p:top\n-p:old\np:|new')
  at(edit('p:top\n-ali/p:|old\np:new', backspace), 'p:top|\n-ali/p:old\np:new')
  at(edit('p:top\n-ali/p:old|\n-ali/p:older\np:new', del), 'p:top\n-ali/p:old\n-ali/p:older\np:|new')
  at(me('-p:|old\np:new', backspace), '-p:|old\np:new')
})
test('Enter in a line that is about to go starts a new one after it', () => {
  at(me('-p:ol|d\np:new', enter, ...type('x')), '-p:old\n+p:x|\np:new')
  at(edit('-ali/h2:ol|d', enter), '-ali/h2:old\np:|')
  at(me('-p:|old', enter), '-p:old\n+p:|')
  at(me('-bullet:|\nbullet:b', enter), '-bullet:\n+bullet:|\nbullet:b')
})
test('what was only suggested stays so when an editor splits or joins its line', () => {
  at(edit('+ali/p:ne|w', enter), '+ali/p:ne\n+ali/p:|w')
  // An empty line after it is the editor\u2019s own.
  at(edit('+ali/p:new|', enter), '+ali/p:new\np:|')
  at(edit('p:a{+ali/b|c+}', enter, ...type('x')), 'p:a{+ali/b+}\np:x|{+ali/c+}')
  at(edit('p:top\n+ali/p:|new', backspace), 'p:top|{+ali/new+}')
  at(edit('p:top|\n+ali/p:new', del), 'p:top|{+ali/new+}')
  at(edit('+ali/p:one\n+ali2/p:|two', backspace), '+ali/p:one|two')
  // Agreed words do not become part of a suggestion that somebody may turn down.
  at(edit('+ali/p:top\np:|new', backspace), 'p:{+ali/top+}|new')
  at(edit('+ali/p:top|\np:new', del), 'p:{+ali/top+}|new')
  at(edit('+ali/p:t[op\np:ne]w', backspace), 'p:{+ali/t+}|w')
  at(edit('-ali/p:o[ld\np:ne]w', backspace), 'p:{-ali/o-}|w')
  at(edit('p:ne[w\n-ali/p:o]ld', backspace), 'p:ne|{-ali/ld-}')
  // An empty line has nothing to say about it.
  at(edit('+ali/p:top\np:|', backspace), '+ali/p:top|')
  at(edit('p:\n+ali/p:|new', backspace), '+ali/p:|new')
})
test('blocks that are put into a line leave what is suggested about the rest of it as it was', () => {
  const put = (join: boolean, ...bs: [any, string][]) => ed((tr) => { insertBlocks(tr, fromJ(bs.map(([t, s], i) => B(t, s, [], { id: 'n' + i }))), { join }) })
  at(edit('+ali/p:ne|w', put(true, ['p', 'x'], ['p', 'y'])), '+ali/p:nex\np:y|{+ali/w+}')
  at(edit('+ali/p:ne|w', put(false, ['h2', 'x'])), '+ali/p:ne\nh2:x\n+ali/p:|w')
  // Nothing is put into a line that is about to go.
  at(edit('-ali/p:ol|d', put(true, ['p', 'x'])), '-ali/p:old\np:x|')
  at(me('-p:ol|d\np:new', put(true, ['p', 'x'], ['p', 'y'])), '-p:old\n+p:x\n+p:y|\np:new')
})
test('lines of others are joined and split as a suggestion of one\u2019s own', () => {
  at(me('+ali/p:ne|w', enter), '+ali/p:ne{-w-}\n+p:|w')
  at(me('p:top\n+ali/p:|new', backspace), 'p:top|{+new+}\n+ali/-p:new')
  at(me('+ali/p:top\np:|new', backspace), '+ali/p:top|{+new+}\n-p:new')
  at(me('+ali/p:top|\np:new', del), '+ali/p:top|{+new+}\n-p:new')
  at(me('+p:top\np:|new', backspace), '+p:top|new\n-p:new')
  at(me('p:\n+ali/p:|new', backspace), 'p:|{+new+}\n+ali/-p:new')
})
test('the caret stays where a selection began, also when columns fall apart behind it', () => {
  at(edit(`
    p:top
    cols#c:
      col:
        p:he[llo
      col:
        p:gone
    p:wor]ld`, (s, d) => { d?.(cutLines(s.tr)); return true }), 'p:top\np:he|\np:ld')
})
test('blocks say on the screen what is suggested about them, and so do things in a line', () => {
  const d = page(`
    p:agreed
    +p:new
      +p:under it
    -h1(t=p):old
    p:a {+@mai+}{-⏎-}b
    cols:
      col:
        p:left
      col:
        +divider`)
  const said = marked(d).map(([from, to, is]) => { const n = d.nodeAt(from)!; assert.equal(from + n.nodeSize, to); return (n.type.name === 'blk' ? n.firstChild!.textContent : n.type.name) + ': ' + is })
  assert.deepEqual(said, ['new: s-ins', 'under it: s-ins', 'old: s-del s-set', 'mention: s-ins', 'br: s-del', 'divider: s-ins'])
  assert.equal(marked(d), marked(d), 'looked for once')
})
test('moving the caret changes nothing', () => {
  const s = writing('p:he{-l-}lo|')
  const o = suggest(s, 'me', (st, d) => { d?.(st.tr.setSelection((st.selection.constructor as any).create(st.doc, 3))); return true })
  assert.equal(o.doc, s.doc)
  at(o, 'p:h|e{-l-}lo')
})

/* ---------- what a person who may only suggest can do ---------- */
test('somebody who may only suggest can change nothing else', () => {
  const src = `
    h1#a:Title
    p#b:hello {+ali/big+} world{+!+}
    todo#c:task
      p#d:under
    +p#e:mine`
  const was = page(src), can = (want: boolean, d: Node, what: string) => assert.equal(onlySuggests(was, d, 'me'), want, what)
  can(true, was, 'nothing')
  can(true, suggest(writing(src.replace('hello', 'hel|lo')), 'me', ...type('x'), rub, rub, enter, ...type('y')).doc, 'suggestions')
  can(true, page(src.replace('+p#e:mine', '')), 'taking back a block')
  can(true, page(src.replace('{+!+}', '')), 'taking back a word')
  can(false, page(src.replace('hello', 'hell')), 'a letter less')
  can(false, page(src.replace('hello', 'hello,')), 'a letter more')
  can(false, page(src.replace('hello', '{-ali/hello-}')), 'in somebody else\u2019s name')
  can(false, page(src.replace('{+ali/big+}', 'big')), 'accepting what somebody else suggested')
  can(false, page(src.replace('{+ali/big+}', '')), 'turning it down')
  can(false, page(src.replace('{+!+}', '!')), 'accepting one\u2019s own')
  can(false, page(src.replace('+p#e:mine', 'p#e:mine')), 'accepting one\u2019s own block')
  can(false, page(src.replace('h1#a:', 'h2#a:')), 'a different kind of block')
  can(true, page(src.replace('h1#a:', 'h2#a(t=h1):')), 'the same, as a suggestion')
  can(false, page(src.replace('h1#a:', 'h2#a(t=p):')), 'a suggestion that lies about what was there')
  can(false, page(src.replace('  p#d:under', '').replace('h1#a:Title', 'h1#a:Title\n    p#d:under')), 'moving a block')
  // An added block that folds away what others wrote would hide it from everybody.
  can(false, page(`
    h1#a:Title
    +toggle:hidden
      p#b:hello {+ali/big+} world{+!+}
    todo#c:task
      p#d:under
    +p#e:mine`), 'putting agreed text inside something new')
  for (const n of ['page', 'db', 'synced', 'button']) can(false, page(src + `\n    +${n}#n:x`), n)
})
test('an editor\u2019s own words inside a suggestion do not stop the one who made it', () => {
  // Somebody who may edit wrote a block under one that is only suggested.
  const src = `
    p:one
    +toggle#a:mine
      p:theirs`
  assert.ok(onlySuggests(page(src), page(src.replace('mine', 'mine too')), 'me'))
})

test('a copy of blocks is the way they would be, and waits for nothing', () => {
  const d = page(`
    h1(t=p):Our {-old-}{+new+} plan
      -ali/p:gone
        p:stays
      +p:more
    -p:cut`)
  const copy = taken([d.child(0), d.child(1)])
  is(d.copy(Fragment.fromArray(copy)), `
    h1:Our new plan
      p:stays
      p:more`)
  const plain = page('p:a\np:b')
  assert.equal(taken([plain.child(0)])[0], plain.child(0))
  // Copying a block beside itself does the same.
  const s = writing('p#x:Our {-old-}{+new+} plan')
  const tr = s.tr, made = duplicate(tr, ['x'])
  assert.equal(made.length, 1)
  assert.equal(lines(tr.doc), 'p:Our {-old-}{+new+} plan\np:Our new plan')
  assert.deepEqual(duplicate(writing('-p#x:cut\np:b').tr, ['x']), [])
})

test('copied words and blocks are the way they would be, and only struck ones are copied as they are', () => {
  const text = (src: string) => { const d = page(src); return lines(d.copy(Fragment.from(d.firstChild!.copy(Fragment.from(d.firstChild!.firstChild!.copy(copiedWords(d.firstChild!.firstChild!.content))))))) }
  assert.equal(text('p:a{-b-}{+*c*+}@omar{-@ali-}'), 'p:a*c*@omar')
  assert.equal(text('p:{-ali/gone-}{-@omar-}'), 'p:gone@omar')
  assert.equal(text('p:plain'), 'p:plain')
  const blocks = (src: string) => { const d = page(src); return lines(d.copy(Fragment.fromArray(copied([...d.content.content])))) }
  assert.equal(blocks('p:a{-b-}\n-p:gone\n+table:a{+1+},b'), 'p:a\ntable:a1,b')
  assert.equal(blocks('-p:gone {-too-}{+!+}\n  -todo:under'), 'p:gone too!\n  todo:under')
})

/* ---------- the list of suggestions ---------- */
test('what others put inside something of mine goes where it goes, but stays as it is', () => {
  const was = page(`
    p#a:one
    +todo#b:mine
      +ali/p#c:theirs
    +ali/p#d:beside`)
  const can = (want: boolean, now: string, about: string) => assert.equal(onlySuggests(was, page(now), 'me'), want, about)
  can(true, `
    +todo#b:mine
      +ali/p#c:theirs
    p#a:one
    +ali/p#d:beside`, 'moving what is mine')
  can(true, `
    p#a:one
    -+ali/p#c:theirs
    +ali/p#d:beside`, 'taking back what is mine')
  can(false, `
    p#a:one
    +ali/p#d:beside`, 'theirs goes with it')
  can(false, `
    p#a:one
    +todo#b:mine
      +ali/p#c:changed
    +ali/p#d:beside`, 'other words')
  can(false, `
    +ali/p#d:beside
    p#a:one
    +todo#b:mine
      +ali/p#c:theirs`, 'moving theirs')
})
test('the list says what each suggestion is, in the order of the page', () => {
  let s = suggest(writing(`
    p#a:|Title
    p#b:hello world
    p#c:one
    p#d:two
    p#e:three`), 'me', ed((tr) => { turn(tr, ['a'], 'h1') }))
  const put = (id: string, from: number, to: number, t: string): Command => (st, d) => { const p = find(st.doc, id)!.pos + 2; d?.(t ? st.tr.insertText(t, p + from, p + to) : st.tr.delete(p + from, p + to)); return true }
  s = suggest(s, 'ali', put('b', 0, 5, 'dear'))
  s = suggest(s, 'me', put('b', 10, 10, '!'), ed((tr) => { removeIds(tr, ['c']) }), ed((tr) => { swap(tr, ['d'], false) }))
  s = suggest(s, 'ali', ed((tr) => { tr.insert(tr.doc.content.size, fromJ([B('h2', 'New', [], { id: 'n1' }), B('p', 'text', [], { id: 'n2' })])) }))
  const l = listSugs(s.doc)
  assert.deepEqual(l.map((x) => [x.by, x.kind, x.was, x.now, x.blocks.length]), [
    ['me', 'turn', 'Title', 'Title', 1],
    ['ali', 'swap', 'hello', 'dear', 1],
    ['me', 'add', '', '!', 1],
    ['me', 'cut', 'one', '', 1],
    ['me', 'move', 'two', 'two', 2],
    ['ali', 'add', '', 'New\ntext', 2],
  ])
  assert.deepEqual(l[0].set, { was: { t: 'p' }, now: { t: 'h1' } })
  assert.equal(l[1].block, 'b')
  assert.deepEqual(listSugs(page('p:nothing')), [])
})
test('the list says what a change of style puts on and takes off', () => {
  const style = (from: number, to: number, on: boolean, m: string, a?: any): Command => (s, d) => { d?.(on ? s.tr.addMark(from, to, schema.marks[m].create(a)) : s.tr.removeMark(from, to, schema.marks[m])); return true }
  let s = suggest(writing('p#a:|hello world'), 'me', style(2, 7, true, 'b'))
  assert.deepEqual(listSugs(s.doc).map((x) => [x.kind, x.was, x.style]), [['style', 'hello', { on: ['b'], off: [] }]])
  // Another colour is one thing, not one that goes and one that comes.
  s = writing('p#a:|hello world'); s = s.apply(s.tr.addMark(2, 7, schema.marks.fg.create({ c: 'red' })).addMark(2, 7, schema.marks.i.create()))
  s = suggest(s, 'me', (st, d) => { d?.(st.tr.removeMark(2, 7, schema.marks.i).addMark(2, 7, schema.marks.fg.create({ c: 'blue' }))); return true })
  assert.deepEqual(listSugs(s.doc).map((x) => x.style), [{ on: ['fg'], off: ['i'] }])
  assert.equal(listSugs(suggest(writing('p#a:|hello'), 'me', ...type('x')).doc)[0].style, undefined)
})

/* ---------- anything at all ---------- */
/** The page without what differs from one run to the next. */
const plain = (d: Node): string => {
  const walk = (n: Node): any => {
    const c: any[] = []
    n.forEach((x) => { const y = walk(x), l = c[c.length - 1]; if (x.type.name === 'kids' && l?.t === 'kids') l.c.push(...y.c); else c.push(y) })
    const { id: _i, uid: _u, sug: _s, w: _w, ...a } = n.attrs
    return n.isText ? { x: n.text, m: n.marks.map((m) => m.type.name + JSON.stringify(m.attrs)) } : { t: n.type.name, a, c }
  }
  return JSON.stringify(walk(d))
}
/** Random pages, and random things to do to them. */
function chance() {
  let seed = 7
  const r = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor((seed / 0x7fffffff) * n) % n }
  const one = <T,>(l: T[]): T => l[r(l.length)]
  const word = () => one(['one', 'two', 'three', 'aa', 'b', 'مرحبا', 'x y z'])
  const start = (): string => {
    let n = 0
    const list = (d: number): string => Array.from({ length: 1 + r(3) }, () => { const t = one(['p', 'p', 'bullet', 'todo', 'h1', 'toggle', 'quote']); return '  '.repeat(d) + `${t}#i${n++}:${one(['', word(), word() + ' ' + word() + ' ' + word()])}\n` + (d < 2 && r(3) === 0 ? list(d + 1) : '') }).join('')
    return list(0) + (r(3) === 0 ? `cols#i${n++}:\n  col:\n${list(2)}  col:\n${list(2)}` : '') + (r(3) === 0 ? `table#i${n++}:a,b;c,d\n` : '') + (r(3) === 0 ? `divider#i${n++}\n` : '') + (r(4) === 0 ? `pre#i${n++}:code\n` : '') + list(0)
  }
  const ids = (s: EditorState) => { const o: string[] = []; s.doc.descendants((n) => { if (n.type.spec.group === 'block') o.push(n.attrs.id); return !n.isTextblock }); return o }
  /** A place or a selection somewhere in the text. */
  const place = (s: EditorState) => {
    const places: number[] = []
    s.doc.descendants((n, p) => { if (n.isTextblock) { for (let i = 0; i <= n.content.size; i++) places.push(p + 1 + i); return false } return true })
    const a = one(places), b = r(3) ? a : one(places)
    return s.apply(s.tr.setSelection((s.selection.constructor as any).between ? (s.selection.constructor as any).between(s.doc.resolve(Math.min(a, b)), s.doc.resolve(Math.max(a, b))) : s.selection))
  }
  /** Something to do there: its name and the command. */
  const act = (s: EditorState) => {
    const some = [one(ids(s))], other = one(ids(s)), w1 = word(), w2 = word(), w3 = word(), join = !r(2), up = !r(2), how = one(['before', 'after', 'inside', 'left', 'right'] as const), into = one(['p', 'h1', 'h2', 'todo', 'bullet', 'quote', 'pre'] as const)
    const letter = one(['a', 'b', 'و'])
    const [what, c] = one<[string, Command]>([
      ['type', ed((tr) => tr.insertText(letter))], ['type word', ed((tr) => tr.insertText(w1))],
      ['rub', (st, d) => (st.selection.empty && !st.selection.$from.parentOffset ? false : !st.selection.empty && !st.selection.$from.sameParent(st.selection.$to) ? false : rub(st, d))],
      ['key Backspace', press('Backspace')], ['key Backspace', press('Backspace')], ['key Delete', press('Delete')], ['key Enter', press('Enter')],
      ['bold', toggleMark('b')], ['enter', enter], ['enter', enter], ['backspace', backspace], ['backspace', backspace], ['del', del], ['indent', indentCmd], ['outdent', outdentCmd],
      ['insert', ed((tr) => { insertBlocks(tr, fromJ([B('p', w1), B('todo', w2, [B('p', w3)])]), { join }) })],
      ['remove', ed((tr) => { removeIds(tr, some) })], ['remove two', ed((tr) => { removeIds(tr, [...some, other]) })], ['swap', ed((tr) => swap(tr, some, up))],
      ['move', ed((tr) => move(tr, some, { id: other, how }))],
      ['turn', ed((tr) => { turn(tr, some, into) })],
      ['cut', (st, d) => { d?.(cutLines(st.tr)); return true }],
    ])
    return { what, c, some, other }
  }
  return { r, one, start, ids, place, act }
}
const across = (s: EditorState, what: string) => !s.selection.$from.sameParent(s.selection.$to) && /^(type|rub|enter|back|del|insert|key Enter)/.test(what)
const cutFirst: Command = (st, d) => { d?.(cutLines(st.tr)); return true }
test('whatever people do, their suggestions can be told from the page and turned into it', () => {
  const { one, start, ids, place, act } = chance()
  let refusals = 0, done = 0
  for (let round = 0; round < 120; round++) {
    let s = writing(start())
    const first = s.doc
    for (let step = 0; step < 14; step++) {
      const by = one(['me', 'me', 'ali'])
      s = place(s)
      const { what, c, some, other } = act(s)
      const run = (what: string, c: Command) => {
        const was = s, now = plainly(was, c)?.doc
        if (!now) return
        const say = `round ${round} step ${step}: ${by} ${what}\n${lines(was.doc, { caret: was, ids: true })}\n--- some ${some} other ${other}\n--- normally\n${lines(now)}`
        try { s = suggest(was, by, c) } catch (e: any) { if (/^refused/.test(e.message)) { refusals++; return } throw new Error(e.stack + '\n' + say) }
        done++
        const full = say + '\n--- suggested\n' + lines(s.doc, { ids: true })
        const names = ids(s)
        assert.equal(new Set(names).size, names.length, 'a block with somebody else\u2019s name\n' + full)
        assert.ok(onlySuggests(was.doc, s.doc, by), 'more than a suggestion\n' + full)
        assert.equal(plain(resolve(s.doc, yes)), plain(resolve(now, yes)), 'not what was meant\n' + full + '\n--- accepted\n' + lines(resolve(s.doc, yes)))
      }
      // The editor takes a selection of several lines out first, line by line, and then does the rest.
      if (across(s, what)) { run('cut first', cutFirst); if (/^(rub|back|del)/.test(what)) continue }
      run(what, c)
    }
    // With everything turned down the page is what it was at the start.
    assert.ok(resolve(s.doc, no).eq(first), `round ${round}`)
  }
  assert.ok(done > 900 && refusals < done / 50, `${done} done, ${refusals} refused`)
})

test('Backspace and Delete do what they would do if everything was accepted already', () => {
  const { one, start, place, act } = chance()
  /** What the lines of a page say, wherever they stand. */
  const said = (d: Node) => { const o: string[] = []; d.descendants((n) => { if (n.type.name === 'blk') o.push(n.attrs.t + ':' + n.firstChild!.textContent); else if (n.type.name !== 'line' && n.type.name !== 'kids') o.push(n.type.name + ':' + n.textContent); return !n.isTextblock }); return o.join('\n') }
  let done = 0
  for (let round = 0; round < 250; round++) {
    let s = writing(start().replace(/cols[\s\S]*?\n(?=\S)/, ''))
    for (let step = 0; step < 8; step++) {
      s = place(s)
      const { what, c } = act(s), by = one(['me', 'me', 'ali'])
      try { s = suggest(s, by, ...(across(s, what) ? [cutFirst] : []), c) } catch (e: any) { if (!/^refused/.test(e.message)) throw e }
      const at = place(s), $f = at.selection.$from, f = blockAt($f)
      if (!at.selection.empty || !f || f.node.type.name !== 'blk' || !remains(f.node) || going(f.node)) continue
      let has = false
      at.doc.descendants((n) => { if (n.type.name === 'cols') has = true; return !has })
      if (has) continue
      let off = 0
      $f.parent.forEach((n, o) => { const z = Math.max(0, Math.min(n.nodeSize, $f.parentOffset - o)); if (z && !read(n.attrs.sug)?.del && !n.marks.some((m) => m.type.name === 'del')) off += z })
      const a = resolve(at.doc, yes), g = find(a, f.node.attrs.id) || find(a, read(f.node.attrs.sug)?.ins?.from || '')
      if (!g) continue
      const then = writing('p:x')
      const page = EditorState.create({ doc: a, plugins: then.plugins }), key = press(one(['Backspace', 'Delete'] as const))
      const want = plainly(page.apply(page.tr.setSelection(TextSelection.create(a, g.pos + 2 + off))), key)
      const got = resolve(suggest(at, 'me', key).doc, yes)
      done++
      assert.equal(said(got), said(want?.doc || a), `round ${round} step ${step}\n${lines(at.doc, { caret: at })}\n--- suggested\n${lines(suggest(at, 'me', key).doc)}`)
    }
  }
  assert.ok(done > 200, `${done} done`)
})

/* ---------- a page that is written again while suggestions wait ---------- */
test('a page written again by a program keeps the suggestions about everything it left as it was', () => {
  const was = page(`
    p#one:he{-llo-}{+y+} you
    +p#new:put behind it
    p#two:old text {+here +}of two{+ali/!+}
    -p#three:to go
      p#under:{-gone-} here
      +p#deep:deep
    h1#four(t=p):Title
    table#grid:a{+1+},b;c,d
    cols#side:
      col:
        p#left:left{+ly+}
      col:
        p#right:right`)
  is(onto(was, page(`
    p#zero:from the program
    p#one:hello you
    p#two:new text of two
    p#three:to go
      p#under:gone here
    p#four:Title
    table#grid:a,b;c,x
    cols#side:
      col:
        p#left:left
        p#more:more
      col:
        p#right:right`)), `
    p:from the program
    p:he{-llo-}{+y+} you
    +p:put behind it
    p:new text {+here +}of two{+ali/!+}
    -p:to go
      p:{-gone-} here
      +p:deep
    h1(t=p):Title
    table:a{+1+},b;c,x
    cols
      col
        p:left{+ly+}
        p:more
      col
        p:right`)
})
test('what is suggested about words or blocks that are gone goes with them', () => {
  is(onto(page(`
    +me2/p#top:first of all
    p#one:one {-two-}{+2+} three
    +me3/p#after:after one
    h2#two(t=p@me4):two
    p#three:three`), page(`
    p#one:one and three
    todo#two:two`)), `
    +p:first of all
    p:one and three
    +p:after one
    todo:two`)
  // A block that is not there any more leaves those behind it where they were.
  is(onto(page('p#one:one\n+p#x:x\np#two:two\n+me2/p#y:y\np#three:three'), page('p#one:one\np#three:three')), 'p:one\n+p:x\n+p:y\np:three')
})
test('whatever is written again, the page then says that and nothing else', () => {
  const { r, one, start, ids, place, act } = chance()
  let kept = 0, all = 0
  for (let round = 0; round < 120; round++) {
    const first = writing(start())
    let s = first, n = first
    for (let step = 0; step < 6; step++) {
      s = place(s)
      const { what, c } = act(s), by = one(['me', 'ali'])
      if (across(s, what)) s = suggest(s, by, cutFirst)
      try { s = suggest(s, by, c) } catch (e: any) { if (!/^refused/.test(e.message)) throw e }
    }
    for (let step = r(3); step >= 0; step--) { n = place(n); n = plainly(n, act(n).c) || n }
    // Nobody sends a page with columns that are only one.
    let single = false
    n.doc.descendants((x) => { if (x.type.name === 'cols' && x.childCount < 2) single = true })
    if (single) continue
    const say = () => `round ${round}\n${lines(s.doc)}\n--- written again\n${lines(n.doc)}\n--- together\n${lines(both)}`, both = onto(s.doc, n.doc)
    both.check()
    assert.ok(resolve(both, no).eq(n.doc), say())
    const names = ids({ doc: both } as EditorState)
    assert.equal(new Set(names).size, names.length, say())
    assert.equal(onto(s.doc, first.doc), s.doc)
    all += listSugs(s.doc).length; kept += listSugs(both).length
  }
  // A change in one place is no reason to lose what waits in the others.
  assert.ok(kept > all * 0.6, `${kept} of ${all} kept`)
})
