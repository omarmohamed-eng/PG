import test from 'node:test'
import assert from 'node:assert/strict'
import { parse, parseFragment } from 'parse5'
import { fromParse5, htmlToDoc, blocksOf, embedKind } from '../shared/html2blocks.ts'
import { schema, docText, type J } from '../shared/schema.ts'

const doc = (h: string, o = {}) => { const d = htmlToDoc(fromParse5(parseFragment(h)), o); schema.nodeFromJSON(d).check(); return d }
/** Short text picture of a page, to compare structure at a glance. */
const pic = (d: J, ind = ''): string => (d.content || []).map((b) => {
  const line = b.content?.find((x) => x.type === 'line')
  const kids = b.content?.find((x) => x.type === 'kids')
  if (b.type === 'blk') return `${ind}${b.attrs!.t}${b.attrs!.chk ? '[x]' : ''}${b.attrs!.tog ? '>' : ''}: ${docText({ type: 'doc', content: [{ ...b, content: [line!] }] })}` + (kids ? '\n' + pic(kids, ind + '  ') : '')
  if (b.type === 'cols' || b.type === 'tabs') return `${ind}${b.type}\n` + b.content!.map((c) => `${ind}  ${c.type} ${c.attrs!.w ?? c.attrs!.label}\n` + pic(c, ind + '    ')).join('\n')
  if (b.type === 'table') return `${ind}table ${b.attrs!.head ? 'head' : ''} ` + b.content!.map((r) => r.content!.map((c) => docText(c)).join('|')).join(' / ')
  return `${ind}${b.type} ${b.attrs!.src || b.attrs!.url || b.attrs!.tex || b.attrs!.pid || b.attrs!.lang || ''}`.trimEnd()
}).join('\n')

test('Notion page body: every common block', () => {
  const h = `<div class="page-body">
  <h1 id="a">Plan</h1><p id="b" class="">Hello <strong>bold</strong> <mark class="highlight-red">red</mark> <mark class="highlight-yellow_background">hi</mark></p>
  <div class="indented"><p id="c">child</p></div>
  <ul id="d" class="bulleted_list"><li id="d1" style="list-style-type:disc">One<ul class="bulleted_list"><li>Nested</li></ul></li></ul>
  <ol type="1" id="e" class="numbered_list" start="3"><li id="e1">Third</li></ol>
  <ul id="f" class="to-do-list"><li><div class="checkbox checkbox-on"></div><span class="to-do-children-checked">Done it<div class="indented"><p id="fx">note</p></div></span></li></ul>
  <ul class="to-do-list"><li><div class="checkbox"></div>Not yet</li></ul>
  <ul id="g" class="toggle"><li><details open=""><summary>More</summary><p id="g1">inside</p></details></li></ul>
  <details open=""><summary style="font-weight:600;font-size:1.5em;line-height:1.3;margin:0">Big toggle</summary><div class="indented"><p id="h1">deep</p></div></details>
  <blockquote id="i" class="">Quoted</blockquote>
  <figure class="block-color-blue_background callout" style="white-space:pre-wrap;display:flex" id="j"><div style="font-size:1.5em"><span class="icon">💡</span></div><div style="width:100%"><p id="j1">Tip text</p><p id="j2">second</p></div></figure>
  <hr id="k"/>
  <pre id="l" class="code"><code class="language-JavaScript">let a = 1;\nlet b = 2;</code></pre>
  <figure id="m" class="image"><a href="Page/image.png"><img style="width:528px" src="Page/image.png"/></a><figcaption>Cap</figcaption></figure>
  <figure id="n"><a href="https://example.com" class="bookmark source"><div class="bookmark-info"><div class="bookmark-text"><div class="bookmark-title">Example</div><div class="bookmark-description">Desc</div></div></div></a></figure>
  <figure id="o"><div class="source"><a href="https://www.youtube.com/watch?v=abc">https://www.youtube.com/watch?v=abc</a></div></figure>
  <figure class="equation"><div class="equation-container"><span class="katex"><annotation encoding="application/x-tex">E = mc^2</annotation></span></div></figure>
  <div id="p" class="column-list"><div style="width:25%" class="column"><p id="p1">left</p></div><div style="width:75%" class="column"><p id="p2">right</p></div></div>
  <table id="q" class="simple-table"><thead class="simple-table-header"><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>
  <nav id="r" class="block-color-gray table_of_contents"><div>x</div></nav>
  <figure id="s" class="link-to-page"><a href="Sub%20abc.html"><span class="icon">📄</span>Sub</a></figure></div>`
  const d = doc(h, { file: (s: string) => (s.includes('image.png') ? { url: '/files/1', name: 'image.png', mime: 'image/png' } : null), page: (s: string) => (s.startsWith('Sub') ? { id: 'pg1', title: 'Sub', child: true } : null) })
  assert.equal(pic(d), `h1: Plan
p: Hello bold red hi
  p: child
bullet: One
  bullet: Nested
number: Third
todo[x]: Done it
  p: note
todo: Not yet
toggle: More
  p: inside
h2>: Big toggle
  p: deep
quote: Quoted
callout: Tip text
  p: second
divider
pre javascript
media /files/1
bookmark https://example.com
embed https://www.youtube.com/watch?v=abc
math E = mc^2
cols
  col 0.5
    p: left
  col 1.5
    p: right
table head A|B / 1|2
toc
page pg1`)
  assert.equal(d.content!.find((b) => b.type === 'media')!.attrs!.w, 528)
  assert.equal(d.content!.find((b) => b.attrs!.t === 'number')!.attrs!.st, 3)
  assert.equal(d.content!.find((b) => b.attrs!.t === 'callout')!.attrs!.c, 'blue_background')
})
test('callouts from the Markdown export', () => {
  assert.equal(pic(doc('<aside>\n🔥 Watch this\n\n</aside>')), 'callout: Watch this')
  const d = doc('<aside>\n🔥\n\n<p>Line</p></aside>')
  assert.equal(pic(d), 'callout: Line'); assert.equal(d.content![0].attrs!.icon, '🔥')
})
test('web pages and Google Docs', () => {
  assert.equal(pic(doc('<b style="font-weight:normal"><p><span style="font-weight:700">Title</span></p><ul><li><p>a</p></li><li><p>b</p><ul><li>c</li></ul></li></ul></b>')), 'p: Title\nbullet: a\nbullet: b\n  bullet: c')
  assert.equal(pic(doc('<div>plain <a href="https://x.com">link</a><br><br>next<script>bad()</script></div>')), 'p: plain link\np: next')
  assert.equal(pic(doc('<ul><li>[x] done</li><li>[ ] open</li></ul>')), 'todo[x]: done\ntodo: open')
  assert.deepEqual(blocksOf(fromParse5(parseFragment('<a href="javascript:alert(1)">x</a>')))[0].content![0].content, [{ type: 'text', text: 'x' }])
})
test('a whole HTML document only keeps its content', () => {
  const d = htmlToDoc(fromParse5(parse('<html><head><title>T</title><style>p{}</style></head><body><p>Hi</p></body></html>')))
  assert.equal(pic(d), 'p: Hi')
})
test('a site is known by its whole name', () => {
  const k = (u: string) => embedKind('https://' + u)
  assert.deepEqual(['x.com/a/status/1', 'mobile.twitter.com/a/status/1', 'www.youtube.com/watch?v=a', 'www.google.com.eg/maps/@30,31', 'docs.google.com/document/d/1'].map(k), ['x', 'x', 'youtube', 'gmaps', 'gdrive'])
  // They end with the same letters and are something else.
  assert.deepEqual(['www.dropbox.com/s/1', 'netflix.com/title/1', 'notfigma.com/file/1', 'www.google.com/search?q=maps'].map(k), ['', '', '', ''])
})
