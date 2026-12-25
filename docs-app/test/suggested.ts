// Pages with suggestions in them, written and read as plain lines, for the tests of suggested edits.
//
//   p:he{-llo-}{+y+}          "llo" is to go, "y" is new
//   +p:new                    a block that was added
//   -h2:old                   a block that is to go
//   h1(t=p):Title             a block that was a "p"
//   {+ali/word+} +ali/p:x     the same, from somebody called ali; "ali2" is a second suggestion of theirs
//
// Two spaces go one level in. "|" is the caret, "[" and "]" a selection, "⏎" a line break and "@name" a mention.
import { EditorState, TextSelection, type Command, type Transaction } from 'prosemirror-state'
import type { Node } from 'prosemirror-model'
import { schema, type J } from '../shared/schema.ts'
import { read, str, type Sug, type Who } from '../shared/suggest.ts'
import { backspace, blockSelection, del, enter, idKeeper, picked } from '../client/src/editor/pm.ts'
import { keys, offer, unstruck } from '../client/src/editor/offer.ts'

const who = (w = 'me'): Who => ({ by: w.replace(/\d+$/, ''), at: 1, id: w })
function words(s: string): J[] {
  const out: J[] = [], open: { k: 'ins' | 'del'; w: Who }[] = []
  for (const m of s.matchAll(/\{([+-])(?:([a-z]+\d*)\/)?|([+-])\}|⏎|@([\p{L}\d]+)|\*([^*]+)\*|[^{}+\-⏎@*]+|[\s\S]/gu)) {
    if (m[1]) { open.push({ k: m[1] === '+' ? 'ins' : 'del', w: who(m[2]) }); continue }
    if (m[3]) { open.pop(); continue }
    const marks = open.map((o) => ({ type: o.k as string, attrs: { ...o.w } as any }))
    if (m[0] === '⏎' || m[4]) { const g: Sug = {}; for (const o of open) g[o.k] = o.w; out.push(m[4] ? { type: 'mention', attrs: { k: 'user', id: m[4], text: '@' + m[4], uid: m[4], sug: str(g) } } : { type: 'br', attrs: { sug: str(g) } }); continue }
    out.push({ type: 'text', text: m[5] || m[0], ...(marks.length || m[5] ? { marks: [...(m[5] ? [{ type: 'b' }] : []), ...marks] } : {}) })
  }
  return out
}
const bare = (s: string) => s.replace(/\{[+-](?:[a-z]+\d*\/)?|[+-]\}|[|[\]]/g, '').trim()
/** Lines as a page. */
export function page(src: string): Node {
  const lines = src.split('\n').filter((l) => l.trim())
  const pad = Math.min(...lines.map((l) => /^ */.exec(l)![0].length))
  let i = 0
  const level = (d: number): J[] => {
    const out: J[] = []
    while (i < lines.length) {
      const m = /^( *)((?:[+-](?:[a-z]+\d*\/)?)*)([a-z0-9]+)(?:#(\w+))?(?:\(([^)]*)\))?(\*?)(?::(.*))?$/.exec(lines[i].slice(pad))
      if (!m) throw Error('line: ' + lines[i])
      const at = m[1].length / 2
      if (at < d) break
      i++
      const kids = level(d + 1), text = m[7] || ''
      const g: Sug = {}, was: any = {}
      for (const f of m[2].matchAll(/([+-])(?:([a-z]+\d*)\/)?/g)) g[f[1] === '+' ? 'ins' : 'del'] = who(f[2])
      if (m[5]) { const [list, w] = m[5].split('@'); for (const x of list.split(',')) { const [k, v] = x.split('='); was[k] = v === 'null' ? null : v === 'true' ? true : v === 'false' ? false : v } g.set = { ...who(w), was } }
      const id = m[4] || bare(text) || 'e' + i, attrs: any = { id, sug: str(g) }
      if (m[3] === 'col' || m[3] === 'tab') out.push({ type: m[3], attrs: m[3] === 'tab' ? { label: text } : { w: 1 }, content: kids })
      else if (m[3] === 'cols' || m[3] === 'tabs') out.push({ type: m[3], attrs, content: kids })
      else if (m[3] === 'pre') out.push({ type: 'pre', attrs, content: text ? [{ type: 'text', text }] : [] })
      else if (m[3] === 'table') out.push({ type: 'table', attrs, content: text.split(';').map((r) => ({ type: 'table_row', content: r.split(',').map((c) => ({ type: 'table_cell', content: [{ type: 'line', content: words(c) }] })) })) })
      else if (schema.nodes[m[3]]) out.push({ type: m[3], attrs: { ...attrs, ...(m[3] === 'media' ? { src: text } : m[3] === 'page' ? { pid: text } : {}) } })
      else out.push({ type: 'blk', attrs: { ...attrs, t: m[3], tog: !!m[6], chk: !!was && was.chk === false }, content: [{ type: 'line', content: words(text) }, ...(kids.length ? [{ type: 'kids', content: kids }] : [])] })
    }
    return out
  }
  const d = schema.nodeFromJSON({ type: 'doc', content: level(0) })
  d.check()
  return d
}
/** A page being written in, with the caret or selection where the lines have it. */
export function writing(src: string): EditorState {
  let s = EditorState.create({ doc: page(src), plugins: [blockSelection(), idKeeper(() => false)] })
  const at: Record<string, number> = {}
  for (const c of ['|', '[', ']']) { let p = -1; s.doc.descendants((n, pos) => { if (n.isText && n.text!.includes(c)) p = pos + n.text!.indexOf(c) }); if (p >= 0) { s = s.apply(s.tr.delete(p, p + 1)); at[c] = p } }
  if ('|' in at) s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, at['|'])))
  if ('[' in at) s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, at['['], at[']'])))
  return s
}
const name = (w: Who, ids: boolean) => (ids ? w.id + '/' : w.by === 'me' ? '' : w.by + '/')
/** The page as lines again. With "caret" its place is shown, with "ids" every suggestion's own name. */
export function lines(d: Node, o: { caret?: EditorState; ids?: boolean } = {}): string {
  const out: string[] = [], ids = !!o.ids
  const sel = o.caret?.selection, spot: [number, string][] = !sel ? [] : sel.empty ? [[sel.from, '|']] : [[sel.from, '['], [sel.to, ']']]
  const text = (l: Node, start: number) => {
    let s = '', p = start
    const put = (t: string, g: Sug) => { let r = t; if (g.ins) r = `{+${name(g.ins, ids)}${r}+}`; if (g.del) r = `{-${name(g.del, ids)}${r}-}`; s += r }
    const here = () => { for (const [q, c] of spot) if (q === p) s += c }
    here()
    l.forEach((n) => {
      const g: Sug = n.isText ? {} : read(n.attrs.sug) || {}
      if (n.isText) for (const k of ['ins', 'del'] as const) { const m = n.marks.find((x) => x.type.name === k); if (m) g[k] = m.attrs as Who }
      if (n.isText) {
        let t = n.text!
        // A caret inside a piece of text is shown inside it.
        for (const [q, c] of [...spot].reverse()) if (q > p && q < p + t.length) t = t.slice(0, q - p) + c + t.slice(q - p)
        put(n.marks.some((m) => m.type.name === 'b') ? `*${t}*` : t, g)
      } else put(n.type.name === 'br' ? '⏎' : n.type.name === 'mention' ? n.attrs.text : n.type.name, g)
      p += n.nodeSize
      here()
    })
    return s
  }
  const flags = (n: Node) => { const g = read(n.attrs.sug); return (g?.ins ? '+' + name(g.ins, ids) : '') + (g?.del ? '-' + name(g.del, ids) : '') }
  const was = (n: Node) => { const g = read(n.attrs.sug)?.set; return g ? `(${Object.keys(g.was).sort().map((k) => `${k}=${g.was[k]}`).join(',')}${g.by === 'me' && !ids ? '' : '@' + (ids ? g.id : g.by)})` : '' }
  const walk = (n: Node, start: number, d: number) => n.forEach((c, off) => {
    const pos = start + off, pad = '  '.repeat(d), t = c.type.name
    if (t === 'blk') {
      out.push(pad + flags(c) + c.attrs.t + was(c) + (c.attrs.tog ? '*' : '') + ':' + text(c.firstChild!, pos + 2))
      c.forEach((k, o) => { if (k.type.name === 'kids') walk(k, pos + 1 + o + 1, d + 1) })
    } else if (t === 'pre') out.push(pad + flags(c) + 'pre' + was(c) + ':' + text(c, pos + 1))
    else if (t === 'table') { const rows: string[] = []; c.forEach((r, ro) => { const cs: string[] = []; r.forEach((x, xo) => { const ls: string[] = []; x.forEach((l, lo) => { ls.push(text(l, pos + 1 + ro + 1 + xo + 1 + lo + 1)) }); cs.push(ls.join('¶')) }); rows.push(cs.join(',')) }); out.push(pad + flags(c) + 'table' + was(c) + ':' + rows.join(';')) } else if (t === 'cols' || t === 'tabs') { out.push(pad + flags(c) + t); walk(c, pos + 1, d + 1) } else if (t === 'col' || t === 'tab') { out.push(pad + t + (c.attrs.label ? ':' + c.attrs.label : '')); walk(c, pos + 1, d + 1) } else out.push(pad + flags(c) + t + was(c) + (c.attrs.src || c.attrs.pid ? ':' + (c.attrs.src || c.attrs.pid) : ''))
  })
  walk(d, 0, 0)
  return out.join('\n')
}
/** Lines written in a test, without the space they are set in by. */
export const flat = (s: string) => { const l = s.split('\n').filter((x) => x.trim()), pad = Math.min(...l.map((x) => /^ */.exec(x)![0].length)); return l.map((x) => x.slice(pad)).join('\n') }

/* ---------- writing suggestions ---------- */
let tick = 1000
/** What the editor does while somebody suggests: a command runs as always, and what it changed becomes a suggestion. */
export function suggest(s: EditorState, by: string, ...cs: Command[]): EditorState {
  const view = {
    get state() { return s },
    dispatch: (tr: Transaction) => {
      tick++
      const o = offer(s, tr, { by, at: tick, id: by + tick })
      if (typeof o === 'string') throw new Error('refused: ' + o)
      s = s.apply(o)
    },
  }
  for (const c of cs) { c(s, view.dispatch, view as any); s.doc.check() }
  return s
}
/** A key pressed by somebody who suggests: what it does first then, what it does for everybody, and what the browser does by itself. */
export const press = (k: 'Backspace' | 'Delete' | 'Enter'): Command => (s, d, v) => {
  if (keys[k](s, d, v) || { Backspace: backspace, Delete: del, Enter: enter }[k](s, d, v)) return true
  const { $from, $to, empty } = s.selection, inLine = $from.sameParent($to) && $from.parent.isTextblock
  if (k === 'Backspace') return inLine && (!empty || $from.parentOffset > 0) && rub(s, d)
  return k === 'Delete' && inLine && (!empty || $to.parentOffset < $to.parent.content.size) && rubNext(s, d)
}
/** What commands do to a page when nobody is suggesting, or null when they do nothing. */
export function plainly(s: EditorState, ...cs: Command[]): EditorState | null {
  const was = s, view = { get state() { return s }, dispatch: (tr: Transaction) => { s = s.apply(tr.docChanged ? unstruck(tr) : tr) } }
  for (const c of cs) { c(s, view.dispatch, view as any); s.doc.check() }
  return s === was ? null : s
}
/** Letters typed one by one. */
export const type = (t: string): Command[] => [...t].map((c) => (s, d) => { d?.(s.tr.insertText(c)); return true })
/** What the browser does by itself for Backspace and Delete inside a line. */
export const rub: Command = (s, d) => { const { from, to, empty } = s.selection; d?.(s.tr.delete(empty ? from - 1 : from, to)); return true }
export const rubNext: Command = (s, d) => { const { from, to, empty } = s.selection; d?.(s.tr.delete(from, empty ? to + 1 : to)); return true }
export const times = (n: number, c: Command): Command[] => Array.from({ length: n }, () => c)
export const pickedTexts = (s: EditorState) => picked(s).map((id) => { let t = ''; s.doc.descendants((n) => { if (n.attrs.id === id) t = (read(n.attrs.sug)?.ins ? '+' : '') + n.textContent; return !n.isTextblock }); return t })
