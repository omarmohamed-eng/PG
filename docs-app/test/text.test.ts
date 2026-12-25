import test from 'node:test'
import assert from 'node:assert/strict'
import { B, N, T, bid, cleanDoc, cols, table, type J } from '../shared/schema.ts'
import { toMd } from '../shared/render.ts'
import { mdHtml } from '../shared/md.ts'
import { blocksOf } from '../shared/html2blocks.ts'
import { treeOf } from '../server/import/html.ts'

const PAGES: Record<string, { title: string; kind: string }> = { pg1: { title: 'خطة [رمضان]', kind: 'page' }, db1: { title: 'Tasks & notes', kind: 'db' } }
const back = (md: string, was: J[] = []) => {
  const held = new Map<string, J>()
  const walk = (b: J) => { if (b.attrs?.id) held.set(b.attrs.id, b); b.content?.forEach(walk) }
  was.forEach(walk)
  return cleanDoc(blocksOf(treeOf(mdHtml(md, { html: true, breaks: true, rich: true })).kids, {
    rich: true,
    page: (h) => { const id = /\/p\/(\w+)$/.exec(h)?.[1]; return id && PAGES[id] ? { id, title: PAGES[id].title, kind: PAGES[id].kind, child: true } : null },
    user: (x) => (x === 'u1' || x === 'سارة أحمد' ? 'u1' : null),
    hold: (id) => held.get(id) || null,
  })).content!
}
const out = (bs: J[]) => toMd(bs, { rich: true, page: (id) => (PAGES[id] ? { title: PAGES[id].title, href: `https://docs.example.com/p/${id}` } : null) })
/** Everything that a reader can see, without the ids. */
const bare = (b: J): any => {
  const { id: _i, uid: _u, size: _s, mime: _m, name: _n, ...at } = b.attrs || {}
  const a = Object.fromEntries(Object.entries(at).filter(([k, v]) => v != null && v !== '' && v !== false && !(/span$/.test(k) && v === 1)))
  return { type: b.type, ...(Object.keys(a).length ? { a } : {}), ...(b.text ? { text: b.text } : {}), ...(b.marks?.length ? { m: b.marks.map((m) => m.type + (m.attrs ? JSON.stringify(m.attrs) : '')).sort() } : {}), ...(b.content?.length ? { c: b.content.map(bare) } : {}) }
}
const same = (bs: J[], note?: string) => { const a = cleanDoc(bs).content!; const md = out(a); assert.deepEqual(back(md, a).map(bare), a.map(bare), `${note || ''}\n${md}`) }

test('text blocks come back as they were', () => {
  same([B('h1', 'Plan'), B('p', 'Hello **big** _soft_ ~~old~~ `x < y` [site](https://a.co/x_y)'), B('p', 'سطر عربي **مهم** جداً'), B('h4', 'Small')], 'plain')
  same([B('p', [T('a'), { type: 'br' }, T('b')]), B('quote', [T('one'), { type: 'br' }, T('two')])], 'line breaks')
  same([B('p', 'blue', null, { c: 'blue' }), B('p', 'mid', null, { al: 'center' }), B('h2', 'both', null, { c: 'red_background', al: 'center' }), B('bullet', 'dot', null, { c: 'green' }), B('todo', 'done', null, { chk: true, c: 'gray' }), B('quote', 'said', null, { c: 'purple' })], 'colours')
})
test('lists, nesting and numbers', () => {
  same([B('bullet', 'one', [B('bullet', 'deep', [B('bullet', 'deeper')]), B('p', 'text under')]), B('bullet', 'two'), B('number', 'a'), B('number', 'b', [B('number', 'inner')]), B('number', 'c'), B('todo', 'open'), B('todo', 'shut', [B('todo', 'child', null, { chk: true })], { chk: true })])
  same([B('number', 'ten', [B('p', 'under ten')], { st: 10 }), B('number', 'eleven', [B('p', 'x')])], 'start')
  same([B('bullet', '', [B('p', 'under an empty dot')]), B('bullet', 'next')], 'empty item')
  same([B('number', 'a'), B('number', 'b'), B('number', 'again', null, { st: 1 + 4 })], 'restart')
  same([B('bullet', 'code under', [N('pre', { lang: 'javascript' }, [T('if (a) {\n    b()\n}\n\nc()')])])], 'code in list')
})
test('what Markdown has no sign for', () => {
  same([B('toggle', 'More **here**', [B('p', 'inside'), B('bullet', 'x')]), B('h2', 'Folded', [B('p', 'body')], { tog: true }), B('toggle', 'empty', null, { c: 'blue' })], 'toggles')
  same([B('callout', 'Careful', [B('bullet', 'one')], { icon: '⚠️', c: 'yellow_background' }), B('callout', 'Drawn', null, { icon: { t: 'icon', v: 'target', c: 'blue' }, c: 'gray_background' }), B('callout', 'Bare', null, { icon: 'none' }), B('callout', '', [B('p', 'under nothing')], { icon: '💡' })], 'callouts')
  same([cols([B('p', 'left'), B('bullet', 'a')], [B('callout', 'right', null, { icon: '✅' })]), cols({ w: 0.6, b: [B('p', '1')] }, { w: 1.4, b: [B('p', '2')] })], 'columns')
  same([N('tabs', {}, [{ type: 'tab', attrs: { label: 'أول & "آخر"' }, content: [B('p', 'x')] }, { type: 'tab', attrs: { label: 'Two' }, content: [B('h3', 'y')] }])], 'tabs')
  same([B('p', 'parent', [B('p', 'child'), B('p', 'grand', [B('p', 'deep')])]), B('quote', 'q', [B('p', 'q2'), B('p', 'q3'), B('bullet', 'q4')])], 'under text')
  same([N('toc'), N('crumbs'), N('divider'), N('math', { tex: 'a^2 + b_1' }), B('p', [T('in '), { type: 'imath', attrs: { tex: 'x_1' } }, T(' line')])], 'others')
  same([B('p', 'a'), B('p'), B('p'), B('p', 'b')], 'empty lines')
})
test('signs in the text stay text', () => {
  for (const t of ['a * b * c', '1. not a list', '1) nor this', '# not a title', '- dash', '+ plus', '> not a quote', '---', '===', '| a | b |', 'snake_case_name', '[x] box', '<b>tag</b> &amp; &lt;', '$5 and $6 or $x$', '==mark== ~~gone~~', '`tick`', 'back\\slash', '{color="red"}', 'a {color="red"} b', '1*2*3', '<toc></toc>', '![x](y)', '#', '-', '+', '* * *', '```', '$$', '~~~'])
    same([B('p', [T(t)]), B('bullet', [T(t)]), B('p', [T('x '), T(t, 'b'), T(' y')])], t)
  same([B('p', [T('a', 'code'), T('b', 'b'), T('c')]), B('p', [T('x`y', 'code')]), B('p', [T('كلمة'), T('،مهم', 'b'), T('ة')]), B('p', [T('both', 'b', 'i'), T(' then '), T('col', ['fg', { c: 'red' }], 'b'), T(' '), T('bg', ['bg', { c: 'blue' }])])], 'marks')
})
test('tables, pictures, links to pages and people', () => {
  same([table([['A', 'B'], ['1|2', '**3**']])], 'table')
  same([N('table', { head: false, hcol: true }, [['x', 'y'], ['1', '2']].map((r) => ({ type: 'table_row', content: r.map((c) => ({ type: 'table_cell', attrs: { colspan: 1, rowspan: 1 }, content: [{ type: 'line', content: [T(c)] }] })) })))], 'side head')
  same([N('table', { head: true }, [{ type: 'table_row', content: [{ type: 'table_cell', attrs: { colspan: 2, rowspan: 1 }, content: [{ type: 'line', content: [T('wide', 'b')] }] }] }, { type: 'table_row', content: ['1', '2'].map((c) => ({ type: 'table_cell', attrs: { colspan: 1, rowspan: 1, bg: 'blue' }, content: [{ type: 'line', content: [T(c)] }, { type: 'line', content: [T('l2')] }] })) }])], 'merged')
  same([N('media', { k: 'image', src: 'https://a.co/p.png', alt: 'pic' }), N('media', { k: 'image', src: 'https://a.co/p.png', w: 320, cap: 'Our "logo"', al: 'center' })], 'pictures')
  same([N('page', { pid: 'pg1', link: false }), N('db', { db: 'db1', link: false })], 'child pages')
  same([B('p', [{ type: 'mention', attrs: { k: 'page', id: 'pg1', text: 'خطة [رمضان]', d: null } }]), B('p', [T('ask '), { type: 'mention', attrs: { k: 'user', id: 'u1', text: 'سارة أحمد', d: null } }, T(' on '), { type: 'mention', attrs: { k: 'date', id: null, text: '2027-01-04', d: { s: '2027-01-04', e: '2027-01-06T10:30' } } }])], 'mentions')
})
test('blocks that text cannot hold keep their place', () => {
  const b = [N('button', { label: 'Go', acts: [{ k: 'x' }] }), N('media', { k: 'pdf', src: '/f/1/a.pdf', name: 'a.pdf', size: 3 }), N('bookmark', { url: 'https://a.co', title: 'A', desc: 'B' }), N('db', { db: 'db1', link: true, views: ['v'] }), N('synced', { sid: 's1', own: true }), B('bullet', 'x', [N('embed', { url: 'https://youtu.be/x', kind: 'youtube' })])]
  same(b, 'held')
  assert.deepEqual(back(out(b), b).map((x) => x.attrs!.id).slice(0, 5), b.map((x) => x.attrs!.id).slice(0, 5))
})
test('what a program may write by hand', () => {
  const bs = back('# T\n<toc/>\n<callout icon="🔥" color="red_bg">\nHot **thing**\n- a\n</callout>\n<columns>\n<column>\nL\n</column>\n<column width="2">\n## R\n</column>\n</columns>\n<details><summary>S</summary>\nbody\n</details>\n<embed src="https://youtu.be/abc">\n<mention user="u1"/> hi')
  assert.deepEqual(bs.map((b) => b.type + (b.attrs!.t ? ':' + b.attrs!.t : '')), ['blk:h1', 'toc', 'blk:callout', 'cols', 'blk:toggle', 'embed', 'blk:p'])
  assert.equal(bs[2].attrs!.c, 'red_background')
  assert.deepEqual(bs[2].content!.map((x) => x.type), ['line', 'kids'])
  assert.equal(bs[3].content![1].attrs!.w, 2)
  assert.equal(bs[6].content![0].content![0].attrs!.id, 'u1')
  // A mention that was not closed keeps to itself, and an unknown person stays as a name.
  const un = back('ask <mention user="u1">, before <mention date="2027-01-04"> or <mention user="Nobody Here">. <mention user="u1">Sara</mention> too')[0].content![0].content!
  assert.deepEqual(un.map((x) => (x.type === 'text' ? x.text : x.attrs!.id || x.attrs!.d.s)), ['ask ', 'u1', ', before ', '2027-01-04', ' or @Nobody Here. ', 'u1', ' too'])
  assert.ok(bid())
})
