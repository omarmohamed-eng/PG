// Turns HTML into page blocks: Notion exports, web pages, Word files (through mammoth), Markdown (through
// markdown-it) and anything pasted. Works on a small tree so the browser and the server share it.
import { B, N, T, bid, cleanDoc, type J, type TextType } from './schema.ts'

export type HNode = { tag: string; at: Record<string, string>; kids: HNode[] } | { text: string }
export type HEl = Extract<HNode, { tag: string }>
export const isEl = (n: HNode | undefined | null): n is HEl => !!n && 'tag' in n

export interface HtmlOpts {
  /** A link to another page in the same import. */
  page?: (href: string) => { id: string; title: string; kind?: string; child?: boolean } | null | undefined
  /** Local file in the import to a saved address. */
  file?: (src: string) => { url: string; name: string; size?: number; mime?: string } | null | undefined
  /** An inline Notion database. */
  db?: (el: HEl) => J | null | undefined
  user?: (name: string) => string | null | undefined
}

/* ---------- reading the tree ---------- */
export const cls = (n: HEl) => (n.at.class || '').split(/\s+/).filter(Boolean)
export const has = (n: HEl, c: string) => cls(n).includes(c)
export function textOf(n: HNode): string {
  if (!isEl(n)) return n.text
  if (n.tag === 'style' || n.tag === 'script' || n.tag === 'svg') return ''
  if (n.tag === 'br') return '\n'
  return n.kids.map(textOf).join('')
}
export function findEl(n: HNode, f: (e: HEl) => boolean): HEl | null {
  if (!isEl(n)) return null
  if (f(n)) return n
  for (const k of n.kids) { const r = findEl(k, f); if (r) return r }
  return null
}
export function findAll(n: HNode, f: (e: HEl) => boolean, out: HEl[] = []): HEl[] {
  if (!isEl(n)) return out
  if (f(n)) out.push(n)
  for (const k of n.kids) findAll(k, f, out)
  return out
}
export const byClass = (n: HNode, c: string) => findEl(n, (e) => has(e, c))
export const byTag = (n: HNode, t: string) => findEl(n, (e) => e.tag === t)

/** From a browser DOM node. */
export function fromDom(d: any): HNode[] {
  if (d.nodeType === 3) return [{ text: d.nodeValue || '' }]
  if (d.nodeType === 11 || d.nodeType === 9) return [...d.childNodes].flatMap(fromDom)
  if (d.nodeType !== 1) return []
  const at: Record<string, string> = {}
  for (const a of d.attributes) at[a.name.toLowerCase()] = a.value
  return [{ tag: d.localName.toLowerCase(), at, kids: [...(d.localName === 'template' ? d.content : d).childNodes].flatMap(fromDom) }]
}
/** From a parse5 node. */
export function fromParse5(d: any): HNode[] {
  if (d.nodeName === '#text') return [{ text: d.value || '' }]
  if (d.nodeName === '#document' || d.nodeName === '#document-fragment') return d.childNodes.flatMap(fromParse5)
  if (!d.tagName) return []
  const at: Record<string, string> = {}
  for (const a of d.attrs) at[a.name.toLowerCase()] = a.value
  return [{ tag: d.tagName.toLowerCase(), at, kids: (d.content || d).childNodes.flatMap(fromParse5) }]
}

/* ---------- inline text ---------- */
const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'del', 'dfn', 'em', 'font', 'i', 'ins', 'kbd', 'label', 'mark', 'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'time', 'tt', 'u', 'var', 'br', 'style', 'math', 'svg', 'wbr', 'input', 'button'])
const SKIP = new Set(['script', 'style', 'head', 'meta', 'link', 'title', 'noscript', 'svg', 'template', 'object', 'colgroup', 'col', 'o:p'])
const COLOR_WORD = 'gray|brown|orange|yellow|teal|green|blue|purple|pink|red|default'

export function notionColor(c?: string | null): string | null {
  if (!c) return null
  const m = new RegExp(`(?:highlight-|block-color-|select-value-color-|^)(${COLOR_WORD})(_background)?`).exec(c)
  if (!m || m[1] === 'default') return null
  return (m[1] === 'teal' ? 'green' : m[1]) + (m[2] || '')
}
/** Closest palette colour for a CSS colour, or null for plain text colours. */
function cssColor(v: string, bg: boolean): string | null {
  const m = /#([0-9a-f]{3,8})\b|rgba?\(([^)]+)\)/i.exec(v)
  if (!m) return null
  let r: number, g: number, b: number, a = 1
  if (m[1]) {
    let h = m[1]
    if (h.length === 3 || h.length === 4) h = [...h].map((x) => x + x).join('')
    r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16)
    if (h.length === 8) a = parseInt(h.slice(6, 8), 16) / 255
  } else {
    const p = m[2].split(/[\s,/]+/).filter(Boolean).map(parseFloat)
    ;[r, g, b] = p
    if (p[3] != null) a = p[3]
  }
  if (a < 0.05) return null
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn
  if (d < (bg ? 10 : 40)) return null
  const h = (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60
  return h < 14 || h >= 345 ? 'red' : h < 38 ? 'orange' : h < 68 ? 'yellow' : h < 170 ? 'green' : h < 255 ? 'blue' : h < 300 ? 'purple' : 'pink'
}

type Mark = { type: string; attrs?: any }
const addMark = (ms: Mark[], m: Mark) => (ms.some((x) => x.type === m.type) ? ms : [...ms, m])

export function inlineOf(nodes: HNode[], o: HtmlOpts, ms: Mark[] = [], pre = false): J[] {
  const out: J[] = []
  const push = (j: J) => {
    const l = out[out.length - 1]
    if (j.type === 'text' && l?.type === 'text' && JSON.stringify(l.marks || []) === JSON.stringify(j.marks || [])) l.text += j.text!
    else out.push(j)
  }
  const mk = (t: string, m: Mark[]): J => ({ type: 'text', text: t, ...(m.length ? { marks: m } : {}) })
  for (const n of nodes) {
    if (!isEl(n)) {
      const t = pre ? n.text : n.text.replace(/[ \t\r\n\f]+/g, ' ')
      if (!t) continue
      if (pre && t.includes('\n')) t.split('\n').forEach((x, i) => { if (i) push({ type: 'br' }); if (x) push(mk(x, ms)) })
      else push(mk(t, ms))
      continue
    }
    if (n.tag === 'br') { push({ type: 'br' }); continue }
    if (SKIP.has(n.tag)) continue
    if (n.tag === 'input') continue
    if (has(n, 'notion-text-equation-token') || has(n, 'katex') || n.at['data-math'] != null) {
      const tex = n.at['data-math'] || (() => { const a = findEl(n, (e) => e.tag === 'annotation'); return a ? textOf(a) : '' })()
      if (tex) push({ type: 'imath', attrs: { tex: tex.trim() } })
      continue
    }
    if (n.at['data-mention']) {
      push({ type: 'mention', attrs: { k: n.at['data-mention'], id: n.at['data-id'] || null, text: textOf(n), d: null, uid: bid() } })
      continue
    }
    if (n.tag === 'time') {
      const t = textOf(n).replace(/^@/, '').trim()
      if (/^\d{4}-\d\d-\d\d/.test(n.at.datetime || '')) { push({ type: 'mention', attrs: { k: 'date', id: null, text: t, d: { s: n.at.datetime.slice(0, 16), ...(n.at['data-end'] ? { e: n.at['data-end'].slice(0, 16) } : {}) }, uid: bid() } }); continue }
      const ms1 = Date.parse(t + ' UTC')
      if (!Number.isNaN(ms1) && !/[→]/.test(t)) {
        const d = new Date(ms1).toISOString()
        push({ type: 'mention', attrs: { k: 'date', id: null, text: t, d: { s: /\d:\d\d/.test(t) ? d.slice(0, 16) : d.slice(0, 10) }, uid: bid() } })
      } else push(mk(t, ms))
      continue
    }
    if (n.tag === 'span' && has(n, 'user')) {
      const t = textOf(n).replace(/^@/, '').trim()
      const id = o.user?.(t)
      push(id ? { type: 'mention', attrs: { k: 'user', id, text: t, d: null, uid: bid() } } : mk('@' + t, ms))
      continue
    }
    if (n.tag === 'img') {
      if (has(n, 'cemoji') && n.at.src) { const f = o.file?.(n.at.src); push({ type: 'emoji', attrs: { src: f?.url || n.at.src, name: n.at.alt || '' } }); continue }
      const emoji = n.at.alt && /\p{Extended_Pictographic}/u.test(n.at.alt)
      if (emoji) push(mk(n.at.alt, ms))
      continue
    }
    let m = ms
    const st = n.at.style || ''
    switch (n.tag) {
      case 'b': case 'strong': if (!/font-weight:\s*(normal|400)/.test(st)) m = addMark(m, { type: 'b' }); break
      case 'i': case 'em': case 'cite': case 'dfn': case 'var': m = addMark(m, { type: 'i' }); break
      case 'u': case 'ins': m = addMark(m, { type: 'u' }); break
      case 's': case 'del': case 'strike': m = addMark(m, { type: 's' }); break
      case 'code': case 'kbd': case 'samp': case 'tt': m = addMark(m, { type: 'code' }); break
      case 'mark': { const c = notionColor(n.at.class); m = c ? addMark(m, c.endsWith('_background') ? { type: 'bg', attrs: { c: c.slice(0, -11) } } : { type: 'fg', attrs: { c } }) : addMark(m, { type: 'bg', attrs: { c: 'yellow' } }); break }
      case 'a': {
        const href = n.at.href || ''
        const pg = href && o.page?.(href)
        if (pg) { push({ type: 'mention', attrs: { k: 'page', id: pg.id, text: pg.title || textOf(n), d: null, uid: bid() } }); continue }
        if (/^(https?:|mailto:|tel:)/i.test(href)) m = [...m.filter((x) => x.type !== 'link'), { type: 'link', attrs: { href } }]
        break
      }
    }
    if (st && n.tag !== 'code') {
      if (/font-weight:\s*(bold|[6-9]00)/i.test(st)) m = addMark(m, { type: 'b' })
      if (/font-style:\s*italic/i.test(st)) m = addMark(m, { type: 'i' })
      if (/text-decoration[^;]*underline/i.test(st) || /border-bottom:\s*0\.05em solid/i.test(st)) if (n.tag !== 'a') m = addMark(m, { type: 'u' })
      if (/text-decoration[^;]*line-through/i.test(st)) m = addMark(m, { type: 's' })
      const fg = /(?:^|[;\s])color:\s*([^;]+)/i.exec(st), bg = /background(?:-color)?:\s*([^;]+)/i.exec(st)
      if (fg && n.tag !== 'a') { const c = cssColor(fg[1], false); if (c) m = addMark(m, { type: 'fg', attrs: { c } }) }
      if (bg) { const c = cssColor(bg[1], true); if (c) m = addMark(m, { type: 'bg', attrs: { c } }) }
    }
    for (const j of inlineOf(n.kids, o, m, pre || /white-space:\s*pre/i.test(st))) push(j)
  }
  return out
}
function trimInline(xs: J[]): J[] {
  const a = xs.map((x) => ({ ...x }))
  while (a.length && (a[0].type === 'br' || (a[0].type === 'text' && !a[0].text!.trim()))) a.shift()
  while (a.length && (a[a.length - 1].type === 'br' || (a[a.length - 1].type === 'text' && !a[a.length - 1].text!.trim()))) a.pop()
  if (a[0]?.type === 'text') a[0].text = a[0].text!.replace(/^\s+/, '')
  const l = a[a.length - 1]
  if (l?.type === 'text') l.text = l.text!.replace(/\s+$/, '')
  return a.filter((x) => x.type !== 'text' || x.text)
}
const blkI = (t: TextType, xs: J[], kids: J[] = [], attrs: any = {}): J => B(t, trimInline(xs), kids, attrs)

/* ---------- blocks ---------- */
const isBlockEl = (n: HNode): boolean => isEl(n) && !SKIP.has(n.tag) && (!INLINE.has(n.tag) || n.kids.some(isBlockEl) || (n.tag === 'a' && has(n, 'bookmark')))
const LANGS: Record<string, string> = { js: 'javascript', ts: 'typescript', py: 'python', sh: 'bash', shell: 'bash', 'c#': 'csharp', 'c++': 'cpp', html: 'xml', text: 'plain', 'plain text': 'plain', plaintext: 'plain', yml: 'yaml', md: 'markdown', rb: 'ruby', golang: 'go' }
export const langOf = (s?: string) => { const k = (s || 'plain').toLowerCase().trim(); return LANGS[k] || k || 'plain' }

export function embedKind(u: string): string {
  try {
    const h = new URL(u).hostname.replace(/^www\./, '')
    const t: [RegExp, string][] = [[/youtube\.com|youtu\.be/, 'youtube'], [/vimeo\.com/, 'vimeo'], [/loom\.com/, 'loom'], [/figma\.com/, 'figma'], [/docs\.google|drive\.google/, 'gdrive'], [/google\.[a-z.]+$|goo\.gl/, /\/maps/.test(u) ? 'gmaps' : ''], [/spotify\.com/, 'spotify'], [/soundcloud\.com/, 'soundcloud'], [/miro\.com/, 'miro'], [/codepen\.io/, 'codepen'], [/typeform\.com/, 'typeform'], [/airtable\.com/, 'airtable'], [/canva\.com/, 'canva'], [/twitter\.com|x\.com/, 'x'], [/instagram\.com/, 'instagram'], [/tiktok\.com/, 'tiktok'], [/lookerstudio\.google|datastudio\.google/, 'looker']]
    return t.find(([r, k]) => k && r.test(h))?.[1] || ''
  } catch { return '' }
}
const extKind = (name: string, mime = ''): string => {
  const e = name.toLowerCase().split(/[?#]/)[0].split('.').pop() || ''
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp'].includes(e)) return 'image'
  if (mime.startsWith('video/') || ['mp4', 'mov', 'webm', 'm4v'].includes(e)) return 'video'
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg', 'aac', 'oga'].includes(e)) return 'audio'
  if (mime === 'application/pdf' || e === 'pdf') return 'pdf'
  return 'file'
}
export { extKind }
function mediaFrom(src: string, o: HtmlOpts, extra: any = {}): J {
  const f = o.file?.(src)
  const url = f?.url || src
  const name = f?.name || decodeURIComponentSafe(src.split(/[?#]/)[0].split('/').pop() || '')
  return N('media', { k: extra.k || extKind(name, f?.mime), src: url, name, size: f?.size || 0, mime: f?.mime || '', ...extra })
}
export function decodeURIComponentSafe(s: string): string { try { return decodeURIComponent(s) } catch { return s } }

export function blocksOf(nodes: HNode[], o: HtmlOpts = {}): J[] {
  const out: J[] = []
  let run: HNode[] = []
  const flush = () => {
    const xs = trimInline(inlineOf(run, o))
    run = []
    if (!xs.length) return
    // Two line breaks in a row inside loose text mean a new paragraph.
    let cur: J[] = []
    for (let i = 0; i < xs.length; i++) {
      if (xs[i].type === 'br' && xs[i + 1]?.type === 'br') { if (cur.length) out.push(blkI('p', cur)); cur = []; while (xs[i + 1]?.type === 'br') i++ } else cur.push(xs[i])
    }
    if (cur.length) out.push(blkI('p', cur))
  }
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    if (!isEl(n) || !isBlockEl(n)) {
      if (isEl(n) && (n.tag === 'img')) { flush(); out.push(...one(n)); continue }
      run.push(n)
      continue
    }
    flush()
    const next = nodes.slice(i + 1).find((x) => isEl(x) || x.text.trim())
    const bs = one(n)
    // Notion writes a paragraph's children in a sibling <div class="indented">.
    if (isEl(next) && next.tag === 'div' && has(next, 'indented') && bs.length === 1 && bs[0].type === 'blk') {
      const kids = blocksOf(next.kids, o)
      if (kids.length) { const k = bs[0].content!.find((x) => x.type === 'kids'); if (k) k.content!.push(...kids); else bs[0].content!.push({ type: 'kids', content: kids }) }
      while (nodes[i + 1] !== next) i++
      i++
    }
    out.push(...bs)
  }
  flush()
  return out

  function split(n: HEl): { line: HNode[]; rest: HNode[] } {
    const line: HNode[] = [], rest: HNode[] = []
    let started = false
    // A wrapper such as <span class="to-do-children-checked"> can hold both the line and the blocks under it.
    const kids = n.kids.flatMap((k) => (isEl(k) && INLINE.has(k.tag) && k.tag !== 'a' && isBlockEl(k) ? k.kids : [k]))
    for (const k of kids) {
      if (!started && !isBlockEl(k) && !(isEl(k) && k.tag === 'img')) line.push(k)
      else if (!started && isEl(k) && k.tag === 'p' && !line.some((x) => (isEl(x) ? textOf(x).trim() || x.tag === 'img' : x.text.trim()))) { line.push(...k.kids); started = true } else { started = true; rest.push(k) }
    }
    return { line, rest }
  }
  function one(n: HEl): J[] {
    const color = notionColor(cls(n).find((c) => c.startsWith('block-color-')))
    const ca = color ? { c: color } : {}
    const al = /text-align:\s*(center|right|left|end|start)/i.exec(n.at.style || '')?.[1]
    if (n.tag === 'div' && (has(n, 'collection-content') || byClassShallow(n, 'collection-content'))) { const d = o.db?.(n); if (d) return [d] }
    if (n.tag === 'table' && has(n, 'collection-content')) { const d = o.db?.({ tag: 'div', at: {}, kids: [n] }); if (d) return [d] }
    switch (n.tag) {
      case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': {
        const lvl = Math.min(4, +n.tag[1]) as 1
        return [blkI(`h${lvl}` as TextType, inlineOf(n.kids, o), [], ca)]
      }
      case 'p': {
        const link = onlyLink(n)
        if (link) { const pg = o.page?.(link.at.href || ''); if (pg) return [pageBlock(pg)] }
        const imgs = findAll(n, (e) => e.tag === 'img' && !/\p{Extended_Pictographic}/u.test(e.at.alt || ''))
        const xs = trimInline(inlineOf(n.kids, o))
        const r: J[] = xs.length || !imgs.length ? [B('p', xs, [], { ...ca, ...(al === 'center' ? { al } : {}) })] : []
        return [...r, ...imgs.filter((x) => x.at.src).map((x) => mediaFrom(x.at.src, o, { k: 'image', alt: x.at.alt || '' }))]
      }
      case 'blockquote': { const { line, rest } = split(n); const l = trimInline(inlineOf(line, o)); const k = blocksOf(rest, o); if (!l.length && k.length && k[0].type === 'blk') return [B('quote', k[0].content![0].content, [...(k[0].content![1]?.content || []), ...k.slice(1)], ca)]; return [B('quote', l, k, ca)] }
      case 'aside': { const { icon, rest } = aside(n); const k = blocksOf(rest, o); const f = k[0]?.type === 'blk' && k[0].attrs!.t === 'p' ? k.shift()! : null; return [B('callout', f?.content?.[0]?.content || [], [...(f?.content?.[1]?.content || []), ...k], { icon, c: color || 'gray_background' })] }
      case 'ul': case 'ol': case 'menu': return listOf(n)
      case 'li': return listOf({ tag: 'ul', at: {}, kids: [n] })
      case 'dl': return n.kids.filter(isEl).map((k) => blkI(k.tag === 'dt' ? 'p' : 'bullet', inlineOf(k.kids, o, k.tag === 'dt' ? [{ type: 'b' }] : [])))
      case 'details': {
        const s = n.kids.find((k) => isEl(k) && k.tag === 'summary') as HEl | undefined
        const rest = n.kids.filter((k) => k !== s).flatMap((k) => (isEl(k) && k.tag === 'div' && has(k, 'indented') ? k.kids : [k]))
        const size = parseFloat(/font-size:\s*([\d.]+)em/.exec(s?.at.style || '')?.[1] || '0')
        const h = s?.kids.find((k) => isEl(k) && /^h[1-4]$/.test(k.tag)) as HEl | undefined
        const t: TextType = h ? (h.tag as TextType) : size >= 1.8 ? 'h1' : size >= 1.45 ? 'h2' : size >= 1.2 ? 'h3' : size > 1 ? 'h4' : 'toggle'
        return [blkI(t, inlineOf(s ? s.kids : [], o), blocksOf(rest, o), { ...ca, ...(t !== 'toggle' ? { tog: true } : {}) })]
      }
      case 'pre': {
        const c = byTag(n, 'code')
        const lang = /language-([^"]+)/.exec(c?.at.class || '')?.[1].replace(/\s+(hljs|code|line-numbers).*$/, '') || /language-(\S+)/.exec(n.at.class || '')?.[1] || n.at['data-lang']
        const text = textOf(c || n).replace(/\n$/, '')
        return [N('pre', { lang: langOf(lang) }, text ? [T(text)] : [])]
      }
      case 'hr': return [N('divider')]
      case 'img': return n.at.src ? [mediaFrom(n.at.src, o, { k: 'image', alt: n.at.alt || '', w: px(n) })] : []
      case 'video': case 'audio': { const s = n.at.src || byTag(n, 'source')?.at.src; return s ? [mediaFrom(s, o, { k: n.tag })] : [] }
      case 'iframe': return n.at.src && /^https?:/.test(n.at.src) ? [N('embed', { url: n.at.src, kind: embedKind(n.at.src) })] : []
      case 'table': return tableOf(n)
      case 'nav': return has(n, 'table_of_contents') ? [N('toc', { c: color })] : has(n, 'breadcrumbs') ? [N('crumbs')] : blocksOf(n.kids, o)
      case 'figure': return figure(n, color)
      case 'a': return has(n, 'bookmark') ? figure({ tag: 'figure', at: {}, kids: [n] }, color) : blocksOf(n.kids, o)
      case 'div': case 'section': case 'article': case 'main': {
        if (has(n, 'column-list')) {
          const cs = n.kids.filter((k): k is HEl => isEl(k) && has(k, 'column'))
          if (cs.length > 1) return [N('cols', {}, cs.map((c) => { const w = parseFloat(/width:\s*([\d.]+)%/.exec(c.at.style || '')?.[1] || '0'); const b = blocksOf(c.kids, o); return { type: 'col', attrs: { w: w ? +((w / 100) * cs.length).toFixed(3) : 1 }, content: b.length ? b : [B('p')] } }))]
        }
        if (has(n, 'callout')) return figure({ ...n, tag: 'figure' }, color)
        if (has(n, 'equation')) return figure({ ...n, tag: 'figure' }, color)
        if (has(n, 'tabs') || has(n, 'tab-list')) {
          const ts = n.kids.filter((k): k is HEl => isEl(k) && (has(k, 'tab') || has(k, 'tab-panel')))
          if (ts.length) return [N('tabs', {}, ts.map((t, i) => ({ type: 'tab', attrs: { label: t.at['data-label'] || t.at.title || textOf(byClass(t, 'tab-title') || { text: `${i + 1}` }) }, content: blocksOf(t.kids.filter((k) => !(isEl(k) && has(k, 'tab-title'))), o) })))]
        }
        return blocksOf(n.kids, o)
      }
      default: return blocksOf(n.kids, o)
    }
  }
  function byClassShallow(n: HEl, c: string): boolean {
    return n.kids.some((k) => isEl(k) && k.tag === 'table' && has(k, c))
  }
  function px(n: HEl): number | null { const m = /width:\s*([\d.]+)px/.exec(n.at.style || ''); return m ? Math.round(+m[1]) : null }
  function onlyLink(n: HEl): HEl | null {
    const k = n.kids.filter((x) => (isEl(x) ? !SKIP.has(x.tag) : x.text.trim()))
    return k.length === 1 && isEl(k[0]) && k[0].tag === 'a' ? k[0] : null
  }
  function pageBlock(pg: { id: string; kind?: string; child?: boolean }): J {
    return pg.kind === 'db' && pg.child ? N('db', { db: pg.id, link: false }) : N('page', { pid: pg.id, link: !pg.child })
  }
  function aside(n: HEl): { icon: string; rest: HNode[] } {
    // Notion's Markdown export writes callouts as <aside>💡 text</aside>.
    const rest = [...n.kids]
    let icon = '💡'
    for (let i = 0; i < rest.length; i++) {
      const k = rest[i]
      if (isEl(k) && k.tag === 'img' && /icon/i.test(k.at.src + k.at.alt)) { rest.splice(i, 1); break }
      const t = isEl(k) ? null : k.text
      if (t != null && !t.trim()) continue
      if (t != null) {
        const m = /^\s*(\p{Extended_Pictographic}[\p{Emoji_Modifier}\u200d\ufe0f\p{Extended_Pictographic}]*)\s*/u.exec(t)
        if (m) { icon = m[1]; rest[i] = { text: t.slice(m[0].length) } }
      } else if (isEl(k) && k.tag === 'p' && k.kids[0] && !isEl(k.kids[0])) {
        const m = /^\s*(\p{Extended_Pictographic}[\p{Emoji_Modifier}\u200d\ufe0f\p{Extended_Pictographic}]*)\s*/u.exec(k.kids[0].text)
        if (m) { icon = m[1]; const left = k.kids[0].text.slice(m[0].length); const kids = [...(left ? [{ text: left }] : []), ...k.kids.slice(1)]; if (kids.length) rest[i] = { ...k, kids }; else rest.splice(i, 1) }
      }
      break
    }
    return { icon, rest }
  }
  function listOf(n: HEl): J[] {
    const todo = has(n, 'to-do-list') || has(n, 'contains-task-list')
    const toggle = has(n, 'toggle')
    const res: J[] = []
    let num = 0
    for (const k of n.kids) {
      if (!isEl(k)) continue
      if (k.tag === 'ul' || k.tag === 'ol') { const sub = listOf(k); const l = res[res.length - 1]; if (l?.type === 'blk') { const kk = l.content!.find((x) => x.type === 'kids'); if (kk) kk.content!.push(...sub); else l.content!.push({ type: 'kids', content: sub }) } else res.push(...sub); continue }
      if (k.tag !== 'li') { res.push(...blocksOf([k], o)); continue }
      const color = notionColor(cls(k).find((c) => c.startsWith('block-color-')) || cls(n).find((c) => c.startsWith('block-color-')))
      const ca = color ? { c: color } : {}
      if (toggle) { const d = k.kids.find((x) => isEl(x) && x.tag === 'details') as HEl; if (d) { res.push(...one(d).map((b) => ({ ...b, attrs: { ...b.attrs, ...ca } }))); continue } }
      const box = findEl({ ...k, kids: k.kids.filter((x) => !(isEl(x) && (x.tag === 'ul' || x.tag === 'ol'))) }, (e) => has(e, 'checkbox') || (e.tag === 'input' && e.at.type === 'checkbox'))
      const { line, rest } = split({ ...k, kids: k.kids.filter((x) => !(isEl(x) && has(x, 'checkbox'))) })
      const xs = trimInline(inlineOf(line, o))
      const kids = blocksOf(rest.flatMap((r) => (isEl(r) && r.tag === 'div' && has(r, 'indented') ? r.kids : [r])), o)
      if (todo || box) {
        const on = !!box && (has(box, 'checkbox-on') || box.at.checked != null)
        res.push(B('todo', xs, kids, { chk: on, ...ca }))
      } else if (n.tag === 'ol') {
        const st = num++ === 0 && +(n.at.start || 1) !== 1 ? { st: +n.at.start } : {}
        res.push(B('number', xs, kids, { ...ca, ...st }))
      } else {
        // Plain Markdown writes tasks as "[ ] text".
        const f = xs[0]?.type === 'text' ? /^\[( |x|X)\]\s+/.exec(xs[0].text!) : null
        if (f) { xs[0] = { ...xs[0], text: xs[0].text!.slice(f[0].length) }; res.push(B('todo', xs, kids, { chk: f[1] !== ' ' })) } else res.push(B('bullet', xs, kids, ca))
      }
    }
    return res
  }
  function tableOf(n: HEl): J[] {
    const rows = findAll(n, (e) => e.tag === 'tr').filter((r) => !findAll(n, (e) => e.tag === 'table' && e !== n).some((t) => findAll(t, (x) => x === r).length))
    if (!rows.length) return []
    const cellsOf = (r: HEl) => r.kids.filter((c): c is HEl => isEl(c) && (c.tag === 'td' || c.tag === 'th'))
    const w = Math.max(...rows.map((r) => cellsOf(r).length))
    // Pages laid out with tables: one cell is not a table.
    if (rows.length === 1 && w === 1) return blocksOf(cellsOf(rows[0])[0].kids, o)
    const headRow = !!n.kids.find((k) => isEl(k) && k.tag === 'thead') || cellsOf(rows[0]).every((c) => c.tag === 'th')
    const headCol = rows.slice(headRow ? 1 : 0).length > 0 && rows.slice(headRow ? 1 : 0).every((r) => cellsOf(r)[0]?.tag === 'th')
    return [N('table', { head: headRow, hcol: headCol }, rows.map((r) => ({
      type: 'table_row',
      content: cellsOf(r).map((c) => {
        const paras = blocksOf(c.kids, o)
        const lines = paras.length > 1 && paras.every((p) => p.type === 'blk') ? paras.flatMap(flatLines) : [{ type: 'line', content: trimInline(inlineOf(c.kids, o)) }]
        const bg = notionColor(cls(c).concat(cls(r)).find((x) => x.startsWith('block-color-')))
        return { type: 'table_cell', attrs: { colspan: +(c.at.colspan || 1), rowspan: +(c.at.rowspan || 1), ...(bg ? { bg } : {}) }, content: lines }
      }),
    })))]
  }
  function flatLines(b: J): J[] {
    if (b.type !== 'blk') return []
    return [{ type: 'line', content: b.content![0].content }, ...(b.content![1]?.content || []).flatMap(flatLines)]
  }
  function figure(n: HEl, color: string | null): J[] {
    const capEl = findEl(n, (e) => e.tag === 'figcaption')
    const cap = capEl ? textOf(capEl).trim() : ''
    if (has(n, 'callout')) {
      const parts = n.kids.filter(isEl)
      const iconEl = parts[0] && parts.length > 1 ? parts[0] : null
      const body = iconEl ? parts.slice(1) : parts
      const img = iconEl && byTag(iconEl, 'img')
      const f = img && o.file?.(img.at.src)
      const own = iconEl && findEl(iconEl, (e) => !!e.at['data-icon'])?.at['data-icon'].split(':')
      const icon = own ? { t: 'icon', v: own[0], ...(own[1] ? { c: own[1] } : {}) } : f ? f.url : iconEl ? textOf(iconEl).trim() || (img && /^https?:/.test(img.at.src) ? img.at.src : null) : null
      const inner = body.length === 1 && body[0].tag === 'div' ? body[0].kids : body
      const ks = blocksOf(inner, o)
      const first = ks[0]?.type === 'blk' && ks[0].attrs!.t === 'p' ? ks.shift()! : null
      return [B('callout', first?.content?.[0]?.content || [], [...(first?.content?.[1]?.content || []), ...ks], { icon: icon || 'none', c: color || 'gray_background' })]
    }
    if (has(n, 'link-to-page')) {
      const a = byTag(n, 'a')
      const pg = a && o.page?.(a.at.href || '')
      if (pg) return [pageBlock(pg)]
      return a ? [B('p', trimInline(inlineOf([a], o)))] : []
    }
    if (has(n, 'equation') || byClass(n, 'equation-container')) {
      const a = findEl(n, (e) => e.tag === 'annotation')
      return a ? [N('math', { tex: textOf(a).trim() })] : []
    }
    const bm = byClass(n, 'bookmark')
    if (bm) {
      const t = byClass(bm, 'bookmark-title'), d = byClass(bm, 'bookmark-description'), im = byClass(bm, 'bookmark-image'), ic = byClass(bm, 'bookmark-icon')
      return [N('bookmark', { url: bm.at.href || '', title: t ? textOf(t).trim() : '', desc: d ? textOf(d).trim() : '', img: im?.at.src || '', fav: ic?.at.src || '', cap })]
    }
    const src = byClass(n, 'source')
    if (src) {
      const a = src.tag === 'a' ? src : byTag(src, 'a')
      const href = a?.at.href || ''
      if (href) {
        const f = o.file?.(href)
        if (f || !/^https?:/.test(href)) return [mediaFrom(href, o, { cap })]
        if (has(n, 'embed')) return [N('embed', { url: href, kind: embedKind(href), cap })]
        const k = embedKind(href)
        const ek = extKind(href)
        if (ek !== 'file') return [mediaFrom(href, o, { k: ek, cap })]
        return [k ? N('embed', { url: href, kind: k, cap }) : N('bookmark', { url: href, title: textOf(a!).trim() || href, cap })]
      }
    }
    const img = byTag(n, 'img')
    if (img?.at.src) return [mediaFrom(img.at.src, o, { k: 'image', cap, w: px(img), alt: img.at.alt || '', al: /text-align:\s*(center|right|left)/i.exec(n.at.style || '')?.[1] || null })]
    const rest = blocksOf(n.kids.filter((k) => k !== capEl), o)
    if (cap && rest.length === 1 && ['pre', 'media'].includes(rest[0].type)) rest[0].attrs!.cap = cap
    return rest
  }
}

export function htmlToDoc(nodes: HNode[], o: HtmlOpts = {}): J {
  return cleanDoc(blocksOf(nodes, o))
}
