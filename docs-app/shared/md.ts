// Markdown to HTML, with what people's notes add to it: maths, tasks, highlights, callouts and [[links]].
import MarkdownIt from 'markdown-it'

export interface MdO {
  html?: boolean
  /** Every line end is a line break, the way Notion and Obsidian show text. */
  breaks?: boolean
  /** Text written by toMd({rich}), with our own tags in it. */
  rich?: boolean
  /** Where a [[link]] goes. */
  wiki?: (name: string) => string | null
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
/** The reader by itself, for places that want to show some parts their own way. */
export function mdMaker(o: MdO = {}) {
  const md = new MarkdownIt({ html: !!o.html, linkify: true, breaks: !!o.breaks })
  md.inline.ruler.before('escape', 'tex', (st, silent) => {
    if (st.src[st.pos] !== '$' || st.src[st.pos - 1] === '\\') return false
    const mark = st.src[st.pos + 1] === '$' ? '$$' : '$', from = st.pos + mark.length
    let at = st.src.indexOf(mark, from)
    while (at > 0 && st.src[at - 1] === '\\') at = st.src.indexOf(mark, at + 1)
    if (at <= from || at + mark.length > st.posMax) return false
    const tex = st.src.slice(from, at)
    // "$5 and $10" is money.
    if (mark === '$' && (/^\s|\s$|\n\s*\n/.test(tex) || /\d/.test(st.src[at + 1] || ''))) return false
    if (!silent) st.push('tex', '', 0).content = tex
    st.pos = at + mark.length
    return true
  })
  md.block.ruler.before('fence', 'texblock', (st, from, to, silent) => {
    const line = (n: number) => st.src.slice(st.bMarks[n] + st.tShift[n], st.eMarks[n])
    const a = line(from).trim()
    if (!a.startsWith('$$') || st.sCount[from] - st.blkIndent >= 4) return false
    let n = from, text = a.slice(2)
    if (/\$\$$/.test(text) && text.length > 2) text = text.slice(0, -2)
    else { if (text.includes('$$')) return false; for (n = from + 1; n < to && !line(n).trim().endsWith('$$'); n++) text += '\n' + line(n); if (n >= to) return false; text += '\n' + line(n).trim().slice(0, -2) }
    if (silent) return true
    const t = st.push('texblock', '', 0)
    t.block = true; t.content = text.trim(); t.map = [from, n + 1]
    st.line = n + 1
    return true
  }, { alt: ['paragraph', 'blockquote', 'list'] })
  md.inline.ruler.before('link', 'mark', (st, silent) => {
    if (!st.src.startsWith('==', st.pos)) return false
    const at = st.src.indexOf('==', st.pos + 2)
    if (at < st.pos + 3 || at > st.posMax || /^\s|\s$/.test(st.src.slice(st.pos + 2, at))) return false
    if (!silent) { const max = st.posMax; st.push('mark_open', 'mark', 1); st.pos += 2; st.posMax = at; st.md.inline.tokenize(st); st.push('mark_close', 'mark', -1); st.posMax = max }
    st.pos = at + 2
    return true
  })
  if (o.wiki) md.inline.ruler.before('link', 'wiki', (st, silent) => {
    const m = /^(!?)\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/.exec(st.src.slice(st.pos, st.pos + 600))
    if (!m) return false
    if (!silent) {
      const to = o.wiki!(m[2].trim()), name = (m[3] || m[2].replace(/^.*\//, '')).trim()
      if (to && m[1]) { const t = st.push('image', 'img', 0); t.attrs = [['src', to], ['alt', '']]; t.children = []; t.content = /^\d+(x\d+)?$/.test(name) ? '' : name } else if (to) { st.push('link_open', 'a', 1).attrs = [['href', to]]; st.push('text', '', 0).content = name; st.push('link_close', 'a', -1) } else st.push('text', '', 0).content = name
    }
    st.pos += m[0].length
    return true
  })
  // What a block's text ends with when it has a colour or a side: {color="blue" align="center"}.
  if (o.rich) md.inline.ruler.before('escape', 'tail', (st, silent) => {
    if (st.src[st.pos] !== '{') return false
    const m = /^\{((?:\s*(?:color|align)="[\w-]*")+)\s*\}\s*$/.exec(st.src.slice(st.pos, st.pos + 120))
    if (!m) return false
    if (!silent) st.push('html_inline', '', 0).content = `<tail ${m[1].trim()}></tail>`
    st.pos += m[0].length
    return true
  })
  // "- [x] done": told apart here, where an escaped bracket can still be seen.
  md.core.ruler.push('tasks', (st) => {
    const ts = st.tokens
    for (let i = 2; i < ts.length; i++) {
      const m = ts[i].type === 'inline' && ts[i - 2].type === 'list_item_open' ? /^\[( |x|X)\](?:\s+|$)/.exec(ts[i].content) : null
      const first = ts[i].children?.[0]
      if (!m || first?.type !== 'text') continue
      first.content = first.content.replace(/^\[( |x|X)\]\s*/, '')
      ts[i - 2].attrSet('data-task', m[1] === ' ' ? '' : 'x')
    }
  })
  md.renderer.rules.tex = (t, i) => `<span data-math="${esc(t[i].content)}"></span>`
  md.renderer.rules.texblock = (t, i) => `<figure class="equation"><annotation>${esc(t[i].content)}</annotation></figure>\n`
  return md
}
export function mdHtml(src: string, o: MdO = {}): string {
  const md = mdMaker(o)
  return md.render(o.rich ? airy(src, (s) => md.renderInline(s)) : o.html ? airy(src) : src)
}
const HOLDS = 'aside|details|div|section|figure', OURS = HOLDS + '|callout|columns|column|tabs|tab|block'
/** Tags that hold Markdown inside need an empty line around them for it to be read. */
function airy(src: string, line?: (s: string) => string): string {
  let fence = ''
  const tag = new RegExp(`^\\s*</?(${line ? OURS : HOLDS})\\b[^>]*>\\s*$`, 'i')
  return src.split('\n').flatMap((l) => {
    const f = /^\s*(`{3,}|~{3,})/.exec(l)?.[1]
    if (f) { if (!fence) fence = f; else if (f[0] === fence[0] && f.length >= fence.length) fence = '' }
    if (fence) return [l]
    // <toc/> has no closing tag in HTML: what follows would end up inside it.
    if (line) l = l.replace(/<(toc|table_of_contents|breadcrumbs|mention|page|database|bookmark|block|file|pdf|callout)\b([^<>]*?)\s*\/>/gi, '<$1$2></$1>')
    // Nor may a mention that nobody closed take in the words after it.
    if (line) l = l.replace(/<mention\b[^<>]*>(?!(?:(?!<mention\b).)*?<\/mention>)/gi, '$&</mention>')
    const sum = /^(\s*)<summary>(.*)<\/summary>\s*$/i.exec(l)
    if (!sum && !tag.test(l)) return [l]
    return ['', sum && line ? `${sum[1]}<summary>${line(sum[2])}</summary>` : l, '']
  }).join('\n')
}
/** The settings some programs keep above a page, between two lines of dashes. */
export function frontMatter(src: string): { data: [string, string][]; body: string } {
  const m = /^\ufeff?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(src)
  if (!m || !/^[\w؀-ۿ][^\n:]*:/m.test(m[1])) return { data: [], body: src }
  const data: [string, string][] = []
  const plain = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, '$2')
  for (const l of m[1].split(/\r?\n/)) {
    const kv = /^([^\s:#-][^:]*):\s*(.*)$/.exec(l), li = /^\s*-\s+(.*)$/.exec(l), last = data[data.length - 1]
    if (kv) data.push([kv[1].trim(), /^\[.*\]$/.test(kv[2].trim()) ? kv[2].trim().slice(1, -1).split(',').map(plain).join(', ') : plain(kv[2])])
    else if (li && last) last[1] = last[1] ? `${last[1]}, ${plain(li[1])}` : plain(li[1])
    else if (l.trim() && last && /^\s/.test(l)) last[1] = `${last[1].replace(/^[>|][+-]?$/, '')} ${l.trim()}`.trim()
  }
  return { data, body: src.slice(m[0].length) }
}
