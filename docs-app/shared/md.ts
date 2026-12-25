// Markdown to HTML, with what people's notes add to it: maths, tasks, highlights, callouts and [[links]].
import MarkdownIt from 'markdown-it'

export interface MdO {
  html?: boolean
  /** Every line end is a line break, the way Notion and Obsidian show text. */
  breaks?: boolean
  /** Where a [[link]] goes. */
  wiki?: (name: string) => string | null
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
export function mdHtml(src: string, o: MdO = {}): string {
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
  md.renderer.rules.tex = (t, i) => `<span data-math="${esc(t[i].content)}"></span>`
  md.renderer.rules.texblock = (t, i) => `<figure class="equation"><annotation>${esc(t[i].content)}</annotation></figure>\n`
  return md.render(o.html ? airy(src) : src)
}
/** Tags that hold Markdown inside need an empty line around them for it to be read. */
function airy(src: string): string {
  let fence = ''
  return src.split('\n').flatMap((l) => {
    const f = /^\s*(`{3,}|~{3,})/.exec(l)?.[1]
    if (f) { if (!fence) fence = f; else if (f[0] === fence[0] && f.length >= fence.length) fence = '' }
    if (fence || !/^\s*<\/?(aside|details|div|section|figure)\b[^>]*>\s*$/i.test(l) && !/^\s*<summary>.*<\/summary>\s*$/i.test(l)) return [l]
    return ['', l, '']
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
