// The shape of a page. One "blk" node holds every kind of text block, so turning a paragraph into a
// heading or a to-do is a single attribute change and never collides with someone else's typing.
import { Schema, type MarkSpec, type NodeSpec } from 'prosemirror-model'

export const TEXT_TYPES = ['p', 'h1', 'h2', 'h3', 'h4', 'bullet', 'number', 'todo', 'toggle', 'quote', 'callout'] as const
export type TextType = (typeof TEXT_TYPES)[number]
export const LISTY = new Set<string>(['bullet', 'number', 'todo', 'toggle'])

const atom = (attrs: Record<string, any>, extra: Partial<NodeSpec> = {}): NodeSpec => ({
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  attrs: Object.fromEntries(Object.entries({ id: null, sug: null, ...attrs }).map(([k, v]) => [k, { default: v }])),
  ...extra,
})
/** What is suggested about a block or about something in a line that is not text, see suggest.ts. In text it is the marks "ins" and "del". */
const sug = { sug: { default: null } }

const nodes: Record<string, NodeSpec> = {
  doc: { content: 'block+' },
  blk: {
    group: 'block',
    // Two people can nest the first child at the same moment, which leaves two "kids". Both must stay readable.
    content: 'line kids*',
    defining: true,
    attrs: {
      id: { default: null },
      t: { default: 'p' },
      c: { default: null },
      chk: { default: false },
      tog: { default: false },
      icon: { default: null },
      st: { default: null },
      al: { default: null },
      ...sug,
    },
    toDOM: (n) => ['div', { 'data-t': n.attrs.t }, 0],
  },
  line: {
    content: 'inline*',
    toDOM: () => ['div', { class: 'line' }, 0],
    parseDOM: [{ tag: 'div.line' }, { tag: 'p' }],
  },
  kids: { content: 'block+', toDOM: () => ['div', { class: 'kids' }, 0], parseDOM: [{ tag: 'div.kids' }] },
  pre: {
    group: 'block',
    content: 'text*',
    marks: '',
    code: true,
    defining: true,
    attrs: { id: { default: null }, lang: { default: 'plain' }, cap: { default: '' }, wrap: { default: true }, view: { default: 'code' }, ...sug },
    toDOM: () => ['pre', ['code', 0]],
  },
  divider: atom({}, { toDOM: () => ['hr'] }),
  media: atom({ k: 'image', src: '', name: '', size: 0, mime: '', w: null, al: null, cap: '', alt: '' }, { toDOM: (n) => ['figure', { 'data-src': n.attrs.src }] }),
  bookmark: atom({ url: '', title: '', desc: '', img: '', fav: '', cap: '' }, { toDOM: (n) => ['a', { href: n.attrs.url }] }),
  embed: atom({ url: '', kind: '', h: null, w: null, cap: '' }, { toDOM: (n) => ['figure', { 'data-embed': n.attrs.url }] }),
  math: atom({ tex: '' }, { toDOM: () => ['div', { 'data-math': '' }] }),
  toc: atom({ c: null }, { toDOM: () => ['nav'] }),
  crumbs: atom({}, { toDOM: () => ['nav'] }),
  page: atom({ pid: null, link: false }, { toDOM: (n) => ['div', { 'data-page': n.attrs.pid }] }),
  db: atom({ db: null, link: false }, { toDOM: (n) => ['div', { 'data-db': n.attrs.db }] }),
  button: atom({ label: '', icon: null, c: 'default', acts: [] }, { toDOM: (n) => ['div', { 'data-button': n.attrs.label }] }),
  synced: atom({ sid: null }, { toDOM: (n) => ['div', { 'data-synced': n.attrs.sid }] }),
  cols: { group: 'block', content: 'col+', isolating: true, attrs: { id: { default: null }, ...sug }, toDOM: () => ['div', { class: 'cols' }, 0] },
  col: { content: 'block+', isolating: true, attrs: { w: { default: 1 } }, toDOM: (n) => ['div', { class: 'col', style: `flex-grow:${+n.attrs.w || 1}` }, 0] },
  tabs: { group: 'block', content: 'tab+', isolating: true, attrs: { id: { default: null }, k: { default: null }, meta: { default: null }, ...sug }, toDOM: () => ['div', { class: 'tabs' }, 0] },
  tab: { content: 'block+', isolating: true, attrs: { label: { default: '' }, icon: { default: null } }, toDOM: () => ['div', { class: 'tab' }, 0] },
  table: {
    group: 'block',
    content: 'table_row+',
    tableRole: 'table',
    isolating: true,
    attrs: { id: { default: null }, head: { default: false }, hcol: { default: false }, fit: { default: false }, ...sug },
    toDOM: () => ['table', ['tbody', 0]],
  },
  table_row: { content: 'table_cell*', tableRole: 'row', toDOM: () => ['tr', 0] },
  table_cell: {
    content: 'line+',
    tableRole: 'cell',
    isolating: true,
    attrs: { colspan: { default: 1 }, rowspan: { default: 1 }, colwidth: { default: null }, bg: { default: null }, al: { default: null } },
    toDOM: (n) => ['td', { colspan: n.attrs.colspan, rowspan: n.attrs.rowspan, ...(n.attrs.bg ? { 'data-bg': n.attrs.bg } : {}), ...(n.attrs.al ? { style: 'text-align:' + n.attrs.al } : {}) }, 0],
  },
  text: { group: 'inline' },
  br: { inline: true, group: 'inline', selectable: false, linebreakReplacement: true, attrs: { ...sug }, toDOM: () => ['br'], parseDOM: [{ tag: 'br' }] },
  mention: {
    inline: true,
    group: 'inline',
    atom: true,
    selectable: true,
    attrs: { k: { default: 'page' }, id: { default: null }, text: { default: '' }, d: { default: null }, uid: { default: null }, ...sug },
    toDOM: (n) => ['span', { 'data-mention': n.attrs.k, 'data-id': n.attrs.id }, n.attrs.text || ''],
  },
  imath: { inline: true, group: 'inline', atom: true, selectable: true, attrs: { tex: { default: '' }, ...sug }, toDOM: (n) => ['span', { 'data-math': n.attrs.tex }, n.attrs.tex] },
  emoji: { inline: true, group: 'inline', atom: true, attrs: { src: { default: '' }, name: { default: '' }, ...sug }, toDOM: (n) => ['img', { class: 'cemoji', src: n.attrs.src, alt: n.attrs.name }] },
}

/** Whose suggestion words belong to, and which. Words that only show a difference between versions have none. */
const sugName = (a: Record<string, any>) => (a.id ? a.by + ':' + a.id : null)
const marks: Record<string, MarkSpec> = {
  link: {
    attrs: { href: { default: '' } },
    inclusive: false,
    toDOM: (m) => ['a', { href: safeLink(m.attrs.href), class: 'lnk' }, 0],
    parseDOM: [{ tag: 'a[href]', getAttrs: (d: any) => ({ href: d.getAttribute('href') }) }],
  },
  b: { toDOM: () => ['strong', 0], parseDOM: [{ tag: 'strong' }, { tag: 'b' }] },
  i: { toDOM: () => ['em', 0], parseDOM: [{ tag: 'em' }, { tag: 'i' }] },
  u: { toDOM: () => ['u', 0], parseDOM: [{ tag: 'u' }] },
  s: { toDOM: () => ['s', 0], parseDOM: [{ tag: 's' }, { tag: 'del' }, { tag: 'strike' }] },
  code: { excludes: '', inclusive: false, toDOM: () => ['code', 0], parseDOM: [{ tag: 'code' }] },
  fg: { attrs: { c: { default: 'gray' } }, toDOM: (m) => ['span', { class: 'fg-' + m.attrs.c }, 0] },
  bg: { attrs: { c: { default: 'yellow' } }, toDOM: (m) => ['span', { class: 'bg-' + m.attrs.c }, 0] },
  cm: { attrs: { id: { default: null } }, excludes: '', inclusive: false, toDOM: (m) => ['span', { class: 'cm', 'data-cm': m.attrs.id }, 0] },
  ins: { attrs: { by: { default: null }, at: { default: 0 }, id: { default: null } }, inclusive: false, toDOM: (m) => ['ins', { 'data-sug': sugName(m.attrs) }, 0] },
  del: { attrs: { by: { default: null }, at: { default: 0 }, id: { default: null } }, inclusive: false, toDOM: (m) => ['del', { 'data-sug': sugName(m.attrs) }, 0] },
}

export const schema = new Schema({ nodes, marks })

export function safeLink(u: string): string {
  const s = String(u || '').trim()
  if (/^(https?:|mailto:|tel:|\/|#)/i.test(s)) return s
  if (!s || /^[a-z][a-z0-9+.-]*:/i.test(s)) return s && /^[\w-]+(\.[\w-]+)+:\d+/.test(s) ? 'https://' + s : '#'
  return 'https://' + s
}

/* ---------- small builders, used by templates, imports and the server ---------- */
export type J = { type: string; attrs?: Record<string, any>; content?: J[]; text?: string; marks?: { type: string; attrs?: Record<string, any> }[] }

let seq = 0
export function bid(): string {
  const r = globalThis.crypto?.randomUUID?.()
  return r ? r.replace(/-/g, '').slice(0, 16) : Date.now().toString(36) + (seq++).toString(36)
}
export const T = (text: string, ...marks: (string | [string, any])[]): J => ({
  type: 'text',
  text,
  ...(marks.length ? { marks: marks.map((m) => (Array.isArray(m) ? { type: m[0], attrs: m[1] } : { type: m })) } : {}),
})
/** Inline shorthand: **bold**, _italic_, `code`, ~~strike~~ and [text](url). */
export function inl(s: string | J[] | undefined): J[] {
  if (!s) return []
  if (Array.isArray(s)) return s
  const out: J[] = []
  const re = /\*\*(.+?)\*\*|`([^`]+)`|~~(.+?)~~|\[([^\]]+)\]\(([^)\s]+)\)|(?<![\p{L}\p{N}])_([^_]+)_(?![\p{L}\p{N}])|\n/gu
  let at = 0
  for (const m of s.matchAll(re)) {
    if (m.index > at) out.push(T(s.slice(at, m.index)))
    if (m[1] != null) out.push(...inl(m[1]).map((x) => ({ ...x, marks: [...(x.marks || []), { type: 'b' }] })))
    else if (m[2] != null) out.push(T(m[2], 'code'))
    else if (m[3] != null) out.push(T(m[3], 's'))
    else if (m[4] != null) out.push(T(m[4], ['link', { href: m[5] }]))
    else if (m[6] != null) out.push(T(m[6], 'i'))
    else out.push({ type: 'br' })
    at = m.index + m[0].length
  }
  if (at < s.length) out.push(T(s.slice(at)))
  return out
}
export function B(t: TextType, s?: string | J[], kids?: J[] | null, attrs: Record<string, any> = {}): J {
  return {
    type: 'blk',
    attrs: { id: bid(), t, ...attrs },
    content: [{ type: 'line', content: inl(s) }, ...(kids?.length ? [{ type: 'kids', content: kids }] : [])],
  }
}
export const N = (type: string, attrs: Record<string, any> = {}, content?: J[]): J => ({ type, attrs: { id: bid(), ...attrs }, ...(content ? { content } : {}) })
export const cols = (...cs: (J[] | { w: number; b: J[] })[]): J =>
  N('cols', {}, cs.map((c) => (Array.isArray(c) ? { type: 'col', attrs: { w: 1 }, content: c } : { type: 'col', attrs: { w: c.w }, content: c.b })))
export const table = (rows: (string | J[])[][], attrs: Record<string, any> = { head: true }): J =>
  N('table', attrs, rows.map((r) => ({ type: 'table_row', content: r.map((c) => ({ type: 'table_cell', content: [{ type: 'line', content: inl(c) }] })) })))
export const emptyDoc = (): J => ({ type: 'doc', content: [B('p')] })

/** Makes any block list safe to load: right nesting, no empty containers, an id on every block. */
export function cleanDoc(content: J[]): J {
  const fixInline = (xs?: J[]): J[] =>
    (xs || []).flatMap((x) => {
      if (x.type === 'text') return x.text ? [x] : []
      return ['br', 'mention', 'imath', 'emoji'].includes(x.type) ? [x] : []
    })
  const fix = (b: J): J[] => {
    const at = { ...(b.attrs || {}) }
    switch (b.type) {
      case 'blk': {
        at.id ||= bid()
        const line = b.content?.find((x) => x.type === 'line')
        const kids = (b.content?.find((x) => x.type === 'kids')?.content || []).flatMap(fix)
        return [{ type: 'blk', attrs: at, content: [{ type: 'line', content: fixInline(line?.content) }, ...(kids.length ? [{ type: 'kids', content: kids }] : [])] }]
      }
      case 'cols': {
        at.id ||= bid()
        const cs = (b.content || []).map((c) => ({ type: 'col', attrs: c.attrs || { w: 1 }, content: (c.content || []).flatMap(fix) })).filter((c) => c.content.length)
        return cs.length > 1 ? [{ type: 'cols', attrs: at, content: cs }] : cs.length ? cs[0].content : []
      }
      case 'tabs': {
        at.id ||= bid()
        const ts = (b.content || []).map((c) => { const k = (c.content || []).flatMap(fix); return { type: 'tab', attrs: c.attrs || {}, content: k.length ? k : [B('p')] } })
        return ts.length ? [{ type: 'tabs', attrs: at, content: ts }] : []
      }
      case 'table': {
        at.id ||= bid()
        const w = Math.max(0, ...(b.content || []).map((r) => (r.content || []).reduce((a, c) => a + (c.attrs?.colspan || 1), 0)))
        if (!w) return []
        const spans = (b.content || []).some((r) => (r.content || []).some((c) => (c.attrs?.rowspan || 1) > 1))
        const rows = (b.content || []).map((r) => {
          const cs: J[] = (r.content || []).map((c) => ({ type: 'table_cell', attrs: c.attrs || {}, content: (c.content || []).filter((l) => l.type === 'line').map((l) => ({ type: 'line', content: fixInline(l.content) })) }))
          for (const c of cs) if (!c.content!.length) c.content!.push({ type: 'line', content: [] })
          if (!spans) for (let n = cs.reduce((a, c) => a + (c.attrs?.colspan || 1), 0); n < w; n++) cs.push({ type: 'table_cell', attrs: {}, content: [{ type: 'line', content: [] }] })
          return { type: 'table_row', content: cs }
        })
        return [{ type: 'table', attrs: at, content: rows }]
      }
      case 'pre': {
        at.id ||= bid()
        const text = (b.content || []).map((x) => x.text || '').join('')
        return [{ type: 'pre', attrs: at, content: text ? [{ type: 'text', text }] : [] }]
      }
      default:
        if (!schema.nodes[b.type]?.isAtom || !schema.nodes[b.type].isBlock) return []
        at.id ||= bid()
        return [{ type: b.type, attrs: at }]
    }
  }
  const out = (content || []).flatMap(fix)
  return { type: 'doc', content: out.length ? out : [B('p')] }
}

/** Every readable word in a page, for search and previews. */
export function docText(j: J | null | undefined, max = 200000): string {
  const out: string[] = []
  let n = 0
  const walk = (x: J) => {
    if (n > max) return
    if (x.type === 'text') { out.push(x.text || ''); n += x.text?.length || 0; return }
    if (x.type === 'br') { out.push('\n'); return }
    if (x.type === 'mention') { out.push(x.attrs?.text || ''); return }
    if (x.type === 'imath' || x.type === 'math') out.push(x.attrs?.tex || '')
    if (x.type === 'media' || x.type === 'embed' || x.type === 'bookmark') out.push([x.attrs?.name, x.attrs?.title, x.attrs?.desc, x.attrs?.cap].filter(Boolean).join(' '))
    if (x.type === 'button') out.push(x.attrs?.label || '')
    if (x.type === 'tab') out.push((x.attrs?.label || '') + '\n')
    x.content?.forEach(walk)
    if (['line', 'pre', 'media', 'embed', 'bookmark', 'button', 'math'].includes(x.type)) out.push('\n')
  }
  if (j) walk(j)
  return out.join('').replace(/\n{3,}/g, '\n\n').trim()
}
export function walkDoc(j: J | null | undefined, f: (n: J, block: J | null) => void, block: J | null = null): void {
  if (!j) return
  const b = j.attrs && 'id' in j.attrs && schema.nodes[j.type]?.isBlock ? j : block
  f(j, b)
  j.content?.forEach((c) => walkDoc(c, f, b))
}

const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/, LTR = /[A-Za-z\u00C0-\u02AF\u0370-\u052F\u1E00-\u1FFF\u2C60-\u2C7F\uA720-\uA7FF]/
/** The direction of a text by its first letter that has one. */
export function dirOf(s: string): 'rtl' | 'ltr' | '' { for (const c of s) { if (RTL.test(c)) return 'rtl'; if (LTR.test(c)) return 'ltr' } return '' }
