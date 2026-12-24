import test from 'node:test'
import assert from 'node:assert/strict'
import { B, N, T, table, cols } from '../shared/schema.ts'
import { toHtml, toMd } from '../shared/render.ts'

test('Markdown out', () => {
  const md = toMd([B('h1', 'Plan'), B('p', 'Hello **big** [site](https://a.co)'), B('bullet', 'one', [B('bullet', 'deep')]), B('bullet', 'two'), B('number', 'a'), B('number', 'b'), B('todo', 'done', null, { chk: true }), B('quote', 'said'), N('pre', { lang: 'js' }, [{ type: 'text', text: 'a()\nb()' }]), table([['A', 'B'], ['1|2', '3']])])
  assert.equal(md, '# Plan\n\nHello **big** [site](https://a.co)\n\n- one\n    - deep\n- two\n1. a\n2. b\n- [x] done\n\n> said\n\n```js\na()\nb()\n```\n\n| A | B |\n| --- | --- |\n| 1\\|2 | 3 |')
})
test('HTML out: lists nest, text is safe, links to pages resolve', () => {
  const h = toHtml([B('bullet', 'a', [B('bullet', 'b')]), B('bullet', 'c'), B('p', [T('<script>')]), N('page', { pid: 'x' }), cols([B('p', '1')], [B('p', '2')])], { page: () => ({ title: 'T&T', href: 't.html' }) })
  assert.ok(h.startsWith('<ul><li dir="auto">a<ul><li dir="auto">b</li></ul></li><li dir="auto">c</li></ul>'))
  assert.ok(h.includes('&lt;script&gt;') && h.includes('<a href="t.html">T&amp;T</a>') && h.includes('class="cols"'))
  assert.ok(toHtml([B('p', [T('x', ['link', { href: 'javascript:alert(1)' }])])]).includes('href="#"'))
})
