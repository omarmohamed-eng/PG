// How the page behaves under the keyboard: splitting, joining, nesting, moving and selecting blocks.
// Nothing here touches the screen, so all of it can be tested without a browser.
import { Fragment, type Mark, type Node, type ResolvedPos, Slice } from 'prosemirror-model'
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { LISTY, bid, schema, type J, type TextType } from '../../../shared/schema.ts'
import { halfOf, joined, stays, sugOf, taken, wordsOf } from '../../../shared/suggest.ts'

const { blk, line: lineT, kids: kidsT, pre, cols: colsT, col: colT } = schema.nodes
/** Turns an address that ends at the caret into a link. Punctuation after it stays out. */
export function linkUrl(s: EditorState): Transaction | null {
  const { $from, empty } = s.selection
  if (!empty || $from.parent.type !== lineT) return null
  const m = /(?:^|[\s(\ufffc])((?:https?:\/\/|www\.)[^\s\ufffc]{3,})$/i.exec($from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc'))
  if (!m) return null
  let t = m[1].replace(/[.,،؛;:!?؟'"”»]+$/, '')
  // A closing bracket is part of the address only when it was opened inside it.
  while (t.endsWith(')') && t.split(')').length > t.split('(').length) t = t.slice(0, -1).replace(/[.,،؛;:!?؟'"”»]+$/, '')
  if (!/^(https?:\/\/|www\.)[^/]{2,}/i.test(t)) return null
  const a = $from.pos - m[1].length, z = a + t.length
  if (s.doc.rangeHasMark(a, z, schema.marks.link) || s.doc.rangeHasMark(a, z, schema.marks.code)) return null
  return s.tr.addMark(a, z, schema.marks.link.create({ href: /^www/i.test(t) ? 'https://' + t : t }))
}
/** Ties words to a comment and leaves the caret after them. */
export const markWords = (s: EditorState, from: number, to: number, id: string): Transaction => { const tr = s.tr.addMark(from, to, schema.marks.cm.create({ id })); return tr.setSelection(TextSelection.create(tr.doc, to)) }
/** A text block. The extra mark in the type only helps the compiler tell the two kinds apart. */
export type TextBlock = Node & { readonly __text?: true; readonly attrs: any }
export const isText = (n?: Node | null): n is TextBlock => n?.type === blk
export const newBlk = (t: TextType = 'p', content?: Fragment | Node | Node[] | null, attrs: any = {}, kids?: Node[]): Node => blk.create({ id: bid(), t, ...attrs }, [lineT.create(null, content || undefined), ...(kids?.length ? [kidsT.create(null, kids)] : [])])
export const fromJ = (j: J[]): Node[] => j.map((b) => schema.nodeFromJSON(b))
export const childrenOf = (n: Node): Node[] => { const o: Node[] = []; n.forEach((c) => o.push(c)); return o }
export const kidsOf = (n: Node): Node[] => (isText(n) ? childrenOf(n).filter((c) => c.type === kidsT).flatMap(childrenOf) : [])
export const lineOf = (n: Node) => n.firstChild!

/** Open toggles are remembered on this device, not in the page, so opening one never moves it for others. */
export const folds = {
  open: new Set<string>((() => { try { return JSON.parse(localStorage.getItem('dt:open') || '[]') } catch { return [] } })()),
  set(id: string, on: boolean) { if (on) this.open.add(id); else this.open.delete(id); try { localStorage.setItem('dt:open', JSON.stringify([...this.open].slice(-3000))) } catch { /* private window */ } },
}
export const isToggle = (n: Node) => isText(n) && (n.attrs.t === 'toggle' || n.attrs.tog)
export const isOpen = (n: Node) => !isToggle(n) || folds.open.has(n.attrs.id)

/* ---------- finding blocks ---------- */
export interface Found { node: Node; pos: number }
export function find(doc: Node, id: string): Found | null {
  let r: Found | null = null
  doc.descendants((n, pos) => { if (r) return false; if (n.isBlock && n.attrs.id === id) { r = { node: n, pos }; return false } return !n.isTextblock })
  return r
}
/** The block the cursor is in: a text block, a code block, or the table around a cell. */
export function blockAt($p: ResolvedPos): (Found & { depth: number }) | null {
  for (let d = $p.depth; d > 0; d--) { const n = $p.node(d); if (n.type.spec.group === 'block') return { node: n, pos: $p.before(d), depth: d } }
  return null
}
export const inCell = ($p: ResolvedPos) => { for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === 'table_cell') return d; return 0 }
/** Every block, in reading order, with its depth. Closed toggles hide what is inside them. */
export function outline(doc: Node, hidden = false): (Found & { d: number; up: number })[] {
  const out: (Found & { d: number; up: number })[] = []
  const walk = (n: Node, start: number, d: number, up: number) => n.forEach((c, off) => {
    const pos = start + off
    if (c.type.spec.group === 'block') { out.push({ node: c, pos, d, up }); if (isText(c)) { if (hidden || isOpen(c)) c.forEach((k, o) => { if (k.type === kidsT) walk(k, pos + 1 + o + 1, d + 1, pos) }) } else if (c.type === colsT || c.type.name === 'tabs') c.forEach((k, o) => walk(k, pos + 1 + o + 1, d + 1, pos)) }
  })
  walk(doc, 0, 0, -1)
  return out
}

/** Whether somebody suggested taking a block out. Nothing goes into such a block, because it would go with it. */
export const going = (n: Node): boolean => !!sugOf(n)?.del
/** Whether anything is left of a block once what is to go is gone. */
export const remains = (n: Node): boolean => !going(n) || (n.type === blk ? kidsOf(n) : n.type === colsT || n.type.name === 'tabs' ? childrenOf(n).flatMap(childrenOf) : []).some(remains)
/** The nearest block on one side of a place between blocks, past those that are about to go. */
const beside = ($p: ResolvedPos, back: boolean): Node | undefined => { const ns = childrenOf($p.parent), i = $p.index(); return (back ? ns.slice(0, i).reverse() : ns.slice(i)).find(remains) }

/* ---------- flat lists: a nested run of blocks as rows with a depth ---------- */
export interface Flat { n: Node; d: number }
export function flatten(ns: Node[], d = 0, out: Flat[] = []): Flat[] {
  for (const n of ns) { if (isText(n)) { out.push({ n: n.copy(Fragment.from(lineOf(n))), d }); flatten(kidsOf(n), d + 1, out) } else out.push({ n, d }) }
  return out
}
export function build(fl: Flat[]): Node[] {
  let i = 0
  const level = (d: number): Node[] => {
    const out: Node[] = []
    while (i < fl.length && fl[i].d >= d) {
      const f = fl[i++]
      const under = i < fl.length && fl[i].d > d ? level(d + 1) : []
      if (under.length && isText(f.n)) out.push(f.n.copy(Fragment.fromArray([lineOf(f.n), kidsT.create(null, under)])))
      else out.push(f.n, ...under)
    }
    return out
  }
  return fl.length ? level(Math.min(...fl.map((f) => f.d))) : []
}

/* ---------- taking blocks out without leaving empty holes ---------- */
export function removeAt(tr: Transaction, pos: number): void {
  const $p = tr.doc.resolve(pos)
  const node = $p.nodeAfter
  if (!node) return
  const host = $p.parent
  if (host.childCount > 1) { tr.delete(pos, pos + node.nodeSize); return }
  if (host.type === kidsT) { tr.delete($p.before(), $p.after()); return }
  if (host.type === colT) {
    const cs = $p.node(-1), cpos = $p.before(-1), i = $p.index(-1)
    const left = childrenOf(cs).filter((_, k) => k !== i)
    if (left.length === 1) tr.replaceWith(cpos, cpos + cs.nodeSize, left[0].content)
    else if (left.length) tr.delete($p.before(), $p.after())
    else tr.replaceWith(pos, pos + node.nodeSize, newBlk())
    return
  }
  tr.replaceWith(pos, pos + node.nodeSize, newBlk())
}
/** Of the given blocks, those with no chosen block above them. */
export function roots(doc: Node, ids: Iterable<string>): Found[] {
  const want = new Set(ids)
  const out: Found[] = []
  doc.descendants((n, pos) => { if (n.isTextblock) return false; if (n.type.spec.group === 'block' && want.has(n.attrs.id)) { out.push({ node: n, pos }); return false } return true })
  return out
}
export function removeIds(tr: Transaction, ids: Iterable<string>): void { for (const r of roots(tr.doc, ids).reverse()) removeAt(tr, r.pos) }

/* ---------- caret ---------- */
export const caret = (tr: Transaction, pos: number, bias = 1) => tr.setSelection(Selection.near(tr.doc.resolve(Math.max(0, Math.min(pos, tr.doc.content.size))), bias))
export function caretIn(tr: Transaction, id: string, at: 'start' | 'end' | number = 'end'): Transaction {
  const f = find(tr.doc, id)
  if (!f) return tr
  if (isText(f.node)) { const s = f.pos + 2, e = s + lineOf(f.node).content.size; return tr.setSelection(TextSelection.create(tr.doc, at === 'start' ? s : at === 'end' ? e : Math.min(e, s + at))) }
  if (f.node.type === pre) return tr.setSelection(TextSelection.create(tr.doc, at === 'start' ? f.pos + 1 : f.pos + f.node.nodeSize - 1))
  return f.node.isAtom ? tr.setSelection(NodeSelection.create(tr.doc, f.pos)) : caret(tr, f.pos + 1)
}

/* ---------- deleting a selection that spans blocks ---------- */
export function cutSel(tr: Transaction): Transaction {
  const { $from, $to } = tr.selection
  if (tr.selection.empty) return tr
  if (tr.selection instanceof NodeSelection && tr.selection.node.isBlock) { const id = tr.selection.node.attrs.id; const at = tr.selection.from; removeAt(tr, at); return id ? caret(tr, at, -1) : tr }
  if ($from.sameParent($to)) return tr.deleteSelection()
  const a = blockAt($from), b = blockAt($to)
  if (!a || !b || !isText(a.node) || !isText(b.node) || a.pos === b.pos || inCell($from) || inCell($to)) return tr.deleteSelection()
  const d = $from.sharedDepth($to.pos)
  let host = d
  while (host > 0 && !['doc', 'kids', 'col', 'tab'].includes($from.node(host).type.name)) host--
  const box = $from.node(host), base = host ? $from.start(host) : 0
  const i = $from.index(host), k = $to.index(host)
  const span = childrenOf(box).slice(i, k + 1)
  const fl = flatten(span)
  const ia = fl.findIndex((f) => f.n.attrs.id === a.node.attrs.id), ib = fl.findIndex((f) => f.n.attrs.id === b.node.attrs.id)
  if (ia < 0 || ib < 0) return tr.deleteSelection()
  const n = joined(fl[ia].n, lineOf(a.node).content.cut(0, $from.parentOffset), b.node, lineOf(b.node).content.cut($to.parentOffset))
  const next = [...fl.slice(0, ia), { n, d: fl[ia].d }, ...fl.slice(ib + 1)]
  let s = base
  for (let q = 0; q < i; q++) s += box.child(q).nodeSize
  const e = s + span.reduce((x, n) => x + n.nodeSize, 0)
  tr.replaceWith(s, e, build(next))
  return caretIn(tr, a.node.attrs.id, $from.parentOffset)
}
/** Takes out what is selected and leaves every line where it is, instead of joining the first and the last. */
export function cutLines(tr: Transaction): Transaction {
  const sel = tr.selection, { $from, $to, from, to } = sel, cells = '$anchorCell' in sel
  if (sel.empty || sel instanceof NodeSelection || (!cells && $from.sameParent($to))) return cutSel(tr)
  const whole: string[] = [], parts: [number, number][] = []
  /** Where the last letter inside a block ends. */
  const end = (n: Node, pos: number): number => (n.isTextblock || n.isLeaf ? pos + n.nodeSize - (n.isLeaf ? 0 : 1) : end(n.lastChild!, pos + n.nodeSize - 1 - n.lastChild!.nodeSize))
  for (const r of sel.ranges) tr.doc.nodesBetween(r.$from.pos, r.$to.pos, (n, pos) => {
    if (!cells && n.type.spec.group === 'block' && pos > from && end(n, pos) <= to) { whole.push(n.attrs.id); return false }
    if (!n.isTextblock) return true
    const a = Math.max(r.$from.pos, pos + 1), b = Math.min(r.$to.pos, pos + n.nodeSize - 1)
    if (b > a) parts.push([a, b])
    return false
  })
  // Columns can fall apart when blocks go, so the place is looked up again by its block.
  const at = cells ? parts[0]?.[0] ?? from : from, f = blockAt(tr.doc.resolve(at))
  for (const [a, b] of parts.sort((x, y) => y[0] - x[0])) tr.delete(a, b)
  removeIds(tr, whole)
  const now = f && find(tr.doc, f.node.attrs.id)
  return caret(tr, now ? now.pos + at - f.pos : at)
}
/** Puts the words of one block behind those of another. */
function addWords(tr: Transaction, id: string, n: Node): void {
  const p = find(tr.doc, id)!, l = lineOf(p.node).content, j = joined(p.node, l, n, lineOf(n).content)
  if (j.attrs.sug === p.node.attrs.sug) tr.insert(p.pos + 2 + l.size, lineOf(j).content.cut(l.size)); else tr.replaceWith(p.pos, p.pos + p.node.nodeSize, j)
}

/* ---------- nesting ---------- */
/** Moves neighbouring blocks under the block above them. */
export function indent(tr: Transaction, ids: string[]): boolean {
  const rs = roots(tr.doc, ids)
  if (!rs.length) return false
  const $p = tr.doc.resolve(rs[0].pos)
  const prev = beside($p, true)
  if (!isText(prev)) return false
  const between = childrenOf($p.parent).slice(childrenOf($p.parent).indexOf(prev) + 1, $p.index())
  const run = [rs[0]]
  for (const r of rs.slice(1)) { const l = run[run.length - 1]; if (r.pos === l.pos + l.node.nodeSize) run.push(r) }
  const moved = run.map((r) => r.node)
  const end = run[run.length - 1].pos + run[run.length - 1].node.nodeSize
  const from = rs[0].pos - between.reduce((s, n) => s + n.nodeSize, prev.nodeSize)
  tr.replaceWith(from, end, [prev.copy(Fragment.fromArray([lineOf(prev), kidsT.create(null, [...kidsOf(prev), ...moved])])), ...between])
  if (isToggle(prev)) folds.set(prev.attrs.id, true)
  return true
}
/** Moves blocks out one level. Blocks that followed them stay below, now nested under the last one. */
export function outdent(tr: Transaction, ids: string[]): boolean {
  const rs = roots(tr.doc, ids)
  if (!rs.length) return false
  const $p = tr.doc.resolve(rs[0].pos)
  if ($p.parent.type !== kidsT) return false
  const up = $p.node(-1), upPos = $p.before(-1)
  const all = kidsOf(up)
  const want = new Set(rs.map((r) => r.node.attrs.id))
  const i = all.findIndex((n) => want.has(n.attrs.id))
  let k = i
  while (k + 1 < all.length && want.has(all[k + 1].attrs.id)) k++
  const before = all.slice(0, i), moved = all.slice(i, k + 1), after = all.slice(k + 1)
  const last = moved[moved.length - 1]
  if (after.length) { if (isText(last)) moved[moved.length - 1] = last.copy(Fragment.fromArray([lineOf(last), kidsT.create(null, [...kidsOf(last), ...after])])); else moved.push(...after) }
  if (after.length && isToggle(last)) folds.set(last.attrs.id, true)
  tr.replaceWith(upPos, upPos + up.nodeSize, [up.copy(Fragment.fromArray([lineOf(up), ...(before.length ? [kidsT.create(null, before)] : [])])), ...moved])
  return true
}
/** Runs a change that rebuilds blocks, then puts the caret back where it was. */
function keepCaret(state: EditorState, f: (tr: Transaction, ids: string[]) => boolean): Transaction | null {
  const { $from, $to } = state.selection
  const a = blockAt($from), b = blockAt($to)
  if (!a?.node.attrs.id || !b) return null
  const ids: string[] = []
  state.doc.nodesBetween($from.pos, $to.pos, (n) => { if (n.type.spec.group === 'block') ids.push(n.attrs.id); return !n.isTextblock })
  // Blocks that only hold the selection (its parents) stay where they are.
  const inside = ids.filter((id) => { const q = find(state.doc, id)!; return q.pos >= a.pos || id === a.node.attrs.id })
  const tr = state.tr
  if (!f(tr, inside)) return null
  const x = find(tr.doc, a.node.attrs.id), y = find(tr.doc, b.node.attrs.id)
  if (x && y) { const h = $from.pos - a.pos, k = $to.pos - b.pos; tr.setSelection(TextSelection.create(tr.doc, x.pos + h, y.pos + k)) }
  return tr
}
export const indentCmd: Command = (state, dispatch) => { if (inCell(state.selection.$from)) return false; const tr = keepCaret(state, indent); if (tr) dispatch?.(tr.scrollIntoView()); return true }
export const outdentCmd: Command = (state, dispatch) => { if (inCell(state.selection.$from)) return false; const tr = keepCaret(state, outdent); if (tr) dispatch?.(tr.scrollIntoView()); return true }

/* ---------- Enter ---------- */
export const enter: Command = (state, dispatch) => {
  const sel = state.selection
  if (sel instanceof NodeSelection && sel.node.isBlock) { const n = newBlk(); const tr = state.tr.insert(sel.to, n); dispatch?.(caretIn(tr, n.attrs.id, 'start').scrollIntoView()); return true }
  const { $from } = sel
  if ($from.parent.type === pre) return false
  if ($from.parent.type !== lineT) return false
  const tr = state.tr
  if (inCell($from)) { if (!sel.empty) tr.deleteSelection(); tr.split(tr.selection.from); dispatch?.(tr.scrollIntoView()); return true }
  if (!sel.empty) cutSel(tr)
  const $c = tr.selection.$from
  const f = blockAt($c)
  if (!f || !isText(f.node)) return false
  const n = f.node, t = n.attrs.t as TextType, text = lineOf(n), size = text.content.size
  // A line that is about to go is not split. A new one starts after it.
  const dead = going(n), off = dead ? size : $c.parentOffset, ks = kidsOf(n), left = ks.some(remains)
  const listy = LISTY.has(t)
  const nested = tr.doc.resolve(f.pos).parent.type === kidsT
  const done = () => { dispatch?.(tr.scrollIntoView()); return true }
  if (!size && !dead) {
    if (nested && (listy || t === 'p') && !left) {
      const last = !beside(tr.doc.resolve(f.pos + n.nodeSize), false)
      if (listy || last) { outdent(tr, [n.attrs.id]); caretIn(tr, n.attrs.id); if (t === 'p' || !listy) return done(); return done() }
    }
    if (t !== 'p') { tr.setNodeMarkup(f.pos, null, { ...n.attrs, t: 'p', chk: false, tog: false, icon: null, c: null, st: null }); return done() }
  }
  const same = listy ? { t, attrs: { c: n.attrs.c } } : { t: 'p' as TextType, attrs: {} }
  if (off === 0 && size) { const x = newBlk(same.t, null, same.attrs); tr.insert(f.pos, x); return done() }
  const tail = text.content.cut(off)
  const seen = isOpen(n) && (left || isToggle(n))
  if (off === size && (seen || t === 'callout')) {
    const first = ks.find(remains)
    const x = newBlk(isText(first) && LISTY.has(first.attrs.t) ? first.attrs.t : listy && t !== 'toggle' ? t : 'p')
    tr.replaceWith(f.pos, f.pos + n.nodeSize, n.copy(Fragment.fromArray([text, kidsT.create(null, [x, ...ks])])))
    caretIn(tr, x.attrs.id, 'start')
    return done()
  }
  // The second half keeps what was nested under the block, so nothing changes order on the page. A closed toggle keeps its own.
  const hold = (isToggle(n) && !isOpen(n)) || (off === size && !left)
  const x = newBlk(same.t, tail, { ...same.attrs, sug: tail.size ? halfOf(n) : null }, hold ? [] : ks)
  tr.replaceWith(f.pos, f.pos + n.nodeSize, [n.copy(Fragment.fromArray([lineT.create(null, text.content.cut(0, off)), ...(hold && ks.length ? [kidsT.create(null, ks)] : [])])), x])
  caretIn(tr, x.attrs.id, 'start')
  tr.setStoredMarks(state.storedMarks || $c.marks().filter((m) => !['link', 'code', 'cm', 'ins', 'del'].includes(m.type.name)))
  return done()
}

/* ---------- Backspace and Delete ---------- */
/** The last block people see before this one that is not about to go. */
function seenBefore(doc: Node, pos: number): Found | null {
  const last = (host: Node, start: number): Found | null => {
    for (let i = host.childCount - 1, at = start + host.content.size; i >= 0; i--) {
      const n = host.child(i), k = n.lastChild
      at -= n.nodeSize
      if (at >= pos) continue
      const under = isText(n) && isOpen(n) && k!.type === kidsT ? last(k!, at + n.nodeSize - k!.nodeSize) : null
      if (under || !going(n)) return under || { node: n, pos: at }
    }
    return null
  }
  const $p = doc.resolve(pos)
  return last($p.parent, $p.start())
}
/** From a line that is about to go the caret moves on to the nearest one that stays. */
function pass(state: EditorState, pos: number, back: boolean): Transaction | null {
  const seen = outline(state.doc).filter((x) => x.pos === pos || (!going(x.node) && x.node.type !== colsT && x.node.type.name !== 'tabs'))
  const to = seen[seen.findIndex((x) => x.pos === pos) + (back ? -1 : 1)]
  if (!to) return null
  return (to.node.type.name === 'table' && back ? caret(state.tr, to.pos + to.node.nodeSize - 1, -1) : caretIn(state.tr, to.node.attrs.id, back ? 'end' : 'start')).scrollIntoView()
}
export const toTitle = { f: null as null | (() => boolean) }
const blank = (n: Node) => !lineOf(n).content.size && !kidsOf(n).length
/** "empty" says which lines have nothing in them, and go as a whole. */
export const backspaceWhen = (empty: (n: Node) => boolean): Command => (state, dispatch, view) => {
  const sel = state.selection
  if (sel instanceof NodeSelection && sel.node.isBlock) { const tr = state.tr; removeAt(tr, sel.from); dispatch?.(caret(tr, sel.from, -1).scrollIntoView()); return true }
  if (!sel.empty) { if (sel.$from.sameParent(sel.$to) || !(sel instanceof TextSelection)) return false; dispatch?.(cutSel(state.tr).scrollIntoView()); return true }
  const { $from } = sel
  if ($from.parentOffset > 0) return false
  if ($from.parent.type === pre) { if ($from.parent.content.size) return true; const tr = state.tr; const at = $from.before(); tr.replaceWith(at, $from.after(), newBlk()); dispatch?.(caret(tr, at + 1)); return true }
  if ($from.parent.type !== lineT) return false
  const cell = inCell($from)
  if (cell) return $from.index(cell) === 0
  const f = blockAt($from)
  if (!f || !isText(f.node)) return false
  const n = f.node, tr = state.tr
  if (going(n)) { const t = pass(state, f.pos, true); if (t) dispatch?.(t); return true }
  if (n.attrs.t !== 'p') { tr.setNodeMarkup(f.pos, null, { ...n.attrs, t: 'p', chk: false, tog: false, icon: null, st: null, ...(n.attrs.t === 'callout' ? { c: null } : {}) }); dispatch?.(tr); return true }
  const $b = state.doc.resolve(f.pos)
  if ($b.parent.type === kidsT) { outdent(tr, [n.attrs.id]); dispatch?.(caretIn(tr, n.attrs.id, 'start').scrollIntoView()); return true }
  const none = empty(n), alone = !childrenOf($b.parent).some((x) => x !== n && remains(x))
  const p = seenBefore(state.doc, f.pos)
  if (!p) {
    if ($b.parent.type === colT && none && alone) { removeAt(tr, f.pos); dispatch?.(caret(tr, Math.max(1, f.pos - 2), -1).scrollIntoView()); return true }
    if ($b.parent.type.name === 'doc') { if (none && !alone) { removeAt(tr, f.pos); dispatch?.(tr) } if (view && toTitle.f?.()) return true }
    return true
  }
  if (isText(p.node)) {
    const at = lineOf(p.node).content.size
    const ks = kidsOf(n)
    const direct = p.pos + p.node.nodeSize === f.pos
    if (none) removeAt(tr, f.pos); else if (ks.length && !direct) tr.replaceWith(f.pos, f.pos + n.nodeSize, ks); else removeAt(tr, f.pos)
    addWords(tr, p.node.attrs.id, n)
    if (ks.length && direct && !none) { const q = find(tr.doc, p.node.attrs.id)!; tr.replaceWith(q.pos, q.pos + q.node.nodeSize, q.node.copy(Fragment.fromArray([lineOf(q.node), kidsT.create(null, [...kidsOf(q.node), ...ks])]))) }
    dispatch?.(caretIn(tr, p.node.attrs.id, at).scrollIntoView())
    return true
  }
  if (p.node.type.name === 'divider') { removeAt(tr, p.pos); dispatch?.(tr); return true }
  if (p.node.type === pre) { if (none) removeAt(tr, f.pos); tr.setSelection(TextSelection.create(tr.doc, p.pos + p.node.nodeSize - 1)); dispatch?.(tr); return true }
  if (none) removeAt(tr, f.pos)
  if (p.node.isAtom) tr.setSelection(NodeSelection.create(tr.doc, p.pos)); else caret(tr, p.pos + p.node.nodeSize - 1, -1)
  dispatch?.(tr.scrollIntoView())
  return true
}
export const backspace = backspaceWhen(blank)
export const delWhen = (empty: (n: Node) => boolean): Command => (state, dispatch) => {
  const sel = state.selection
  if (sel instanceof NodeSelection || !sel.empty) return backspace(state, dispatch)
  const { $from } = sel
  if ($from.parentOffset < $from.parent.content.size || $from.parent.type !== lineT) return $from.parent.type === pre && $from.parentOffset === $from.parent.content.size
  if (inCell($from)) { const c = inCell($from); return $from.index(c) === $from.node(c).childCount - 1 }
  const f = blockAt($from)
  if (!f) return false
  if (going(f.node)) { const t = pass(state, f.pos, false); if (t) dispatch?.(t); return true }
  const seen = outline(state.doc)
  const nx = seen.slice(seen.findIndex((x) => x.pos === f.pos) + 1).find((x) => !going(x.node))
  if (!nx) return true
  const tr = state.tr
  if (!isText(nx.node)) { if (nx.node.type.name === 'divider') removeAt(tr, nx.pos); else if (isText(f.node) && empty(f.node)) { removeAt(tr, f.pos); caretIn(tr, nx.node.attrs.id, 'start') } else if (nx.node.isAtom) tr.setSelection(NodeSelection.create(tr.doc, nx.pos)); dispatch?.(tr); return true }
  const ks = kidsOf(nx.node)
  if (ks.length) tr.replaceWith(nx.pos, nx.pos + nx.node.nodeSize, ks); else removeAt(tr, nx.pos)
  // Taking the last block out of a column can move everything before it, so the place is looked up again.
  addWords(tr, f.node.attrs.id, nx.node)
  dispatch?.(caretIn(tr, f.node.attrs.id, $from.parentOffset))
  return true
}

export const del = delWhen(blank)

/* ---------- changing what a block is ---------- */
export type Into = TextType | 'th1' | 'th2' | 'th3' | 'th4' | 'pre' | 'math'
export function turn(tr: Transaction, ids: string[], to: Into, attrs: any = {}): Transaction {
  const tog = /^th\d$/.test(to)
  const t = (tog ? to.slice(1) : to) as TextType
  for (const id of ids) {
    const f = find(tr.doc, id)
    if (!f) continue
    if (to === 'pre' || to === 'math') {
      const s = isText(f.node) ? wordsOf(lineOf(f.node)) : f.node.type === pre ? f.node.textContent : null
      if (s == null) continue
      const sug = stays(f.node)
      const n = to === 'pre' ? pre.create({ id, sug, lang: attrs.lang || 'plain' }, s ? schema.text(s) : null) : schema.nodes.math.create({ id, sug, tex: s })
      tr.replaceWith(f.pos, f.pos + f.node.nodeSize, [n, ...kidsOf(f.node)])
      continue
    }
    if (f.node.type === pre || f.node.type.name === 'math') {
      const lines = (f.node.type === pre ? f.node.textContent : f.node.attrs.tex).split('\n')
      tr.replaceWith(f.pos, f.pos + f.node.nodeSize, lines.map((l: string, i: number) => newBlk(t, l ? schema.text(l) : null, { ...(i ? {} : { id }), sug: stays(f.node), tog, ...attrs })))
      continue
    }
    if (!isText(f.node)) continue
    const o = f.node.attrs
    tr.setNodeMarkup(f.pos, null, { ...o, t, tog, chk: t === 'todo' ? o.chk : false, st: t === 'number' ? o.st : null, icon: t === 'callout' ? o.icon || '💡' : null, c: t === 'callout' ? o.c || 'gray_background' : o.t === 'callout' ? null : o.c, ...attrs })
    if (t === 'toggle' || tog) folds.set(id, true)
  }
  return tr
}
/** New ids for copied blocks, so a copy never answers for the original. */
export function fresh(n: Node): Node {
  if (n.isText) return n.marks.some((m) => m.type.name === 'cm') ? n.mark(n.marks.filter((m) => m.type.name !== 'cm')) : n
  const attrs = 'id' in n.attrs && n.type.spec.group === 'block' ? { ...n.attrs, id: bid() } : 'uid' in n.attrs ? { ...n.attrs, uid: bid() } : n.attrs
  return n.isLeaf ? n.type.create(attrs, null, n.marks) : n.type.create(attrs, Fragment.fromArray(childrenOf(n).map(fresh)), n.marks)
}

/* ---------- putting blocks in ---------- */
/** Drops blocks at the caret: an empty line is replaced, otherwise they go below and the first and last join the text around them. */
export function insertBlocks(tr: Transaction, bs: Node[], o: { join?: boolean } = {}): Transaction {
  if (!bs.length) return tr
  const sel = tr.selection
  if (!sel.empty && !(sel instanceof NodeSelection)) cutSel(tr)
  const $c = tr.selection.$from
  if (tr.selection instanceof NodeSelection && tr.selection.node.isBlock) { tr.insert(tr.selection.to, bs); return endOf(tr, bs[bs.length - 1]) }
  if (inCell($c)) {
    const text = bs.flatMap((b, i) => { const l: Node[] = []; b.descendants((n) => { if (n.type === lineT || n.type === pre) { if (l.length || i) l.push(schema.nodes.br.create()); n.forEach((x) => { l.push(x) }) } return !n.isTextblock }); return l })
    return tr.replaceWith($c.pos, $c.pos, text)
  }
  const f = blockAt($c)
  if (!f) { tr.insert(tr.doc.content.size, bs); return endOf(tr, bs[bs.length - 1]) }
  if (!isText(f.node) || going(f.node)) { tr.insert(f.pos + f.node.nodeSize, bs); return endOf(tr, bs[bs.length - 1]) }
  const text = lineOf(f.node).content, off = $c.parentOffset, ks = kidsOf(f.node)
  if (!text.size) {
    // Pasting into an empty bullet keeps the bullet when plain text arrives.
    const first = bs[0]
    const one = o.join && isText(first) && first.attrs.t === 'p' && f.node.attrs.t !== 'p'
    const list = one ? [f.node.copy(Fragment.fromArray([lineOf(first), ...(kidsOf(first).length || ks.length ? [kidsT.create(null, [...kidsOf(first), ...ks])] : [])])), ...bs.slice(1)] : [...bs, ...(ks.length ? ks : [])]
    tr.replaceWith(f.pos, f.pos + f.node.nodeSize, list)
    return endOf(tr, list[list.length - 1 - (one ? 0 : ks.length)])
  }
  let head = text.cut(0, off), list = [...bs]
  const tail = text.cut(off)
  let hk: Node[] = []
  if (o.join && isText(list[0]) && list[0].attrs.t === 'p') { head = head.append(lineOf(list[0]).content); hk = kidsOf(list[0]); list = list.slice(1) }
  let size = head.size
  let id = f.node.attrs.id
  if (tail.size) {
    const l = list[list.length - 1]
    if (!l) head = head.append(tail); else if (o.join && isText(l)) { size = lineOf(l).content.size; id = l.attrs.id; list[list.length - 1] = joined(l, lineOf(l).content, f.node, tail) } else { const x = newBlk('p', tail, { sug: halfOf(f.node) }); list.push(x); size = 0; id = x.attrs.id }
  } else if (list.length) { const l = list[list.length - 1]; id = l.attrs.id; size = isText(l) ? lineOf(l).content.size : 0 }
  const kk = [...hk, ...ks]
  tr.replaceWith(f.pos, f.pos + f.node.nodeSize, [f.node.copy(Fragment.fromArray([lineT.create(null, head), ...(kk.length ? [kidsT.create(null, kk)] : [])])), ...list])
  return caretIn(tr, id, size)
}
function endOf(tr: Transaction, n: Node): Transaction { return n.attrs.id ? caretIn(tr, n.attrs.id, 'end') : tr }

/* ---------- moving ---------- */
export interface Drop { id: string; how: 'before' | 'after' | 'inside' | 'left' | 'right' }
export function move(tr: Transaction, ids: string[], to: Drop): boolean {
  const rs = roots(tr.doc, ids)
  tr.setMeta('moved', rs.map((r) => r.node.attrs.id))
  if (!rs.length || rs.some((r) => { const t = find(tr.doc, to.id); return !t || (t.pos >= r.pos && t.pos < r.pos + r.node.nodeSize) })) return false
  return place(tr, rs.map((r) => r.node), to, () => removeIds(tr, ids))
}
/** Puts blocks next to, inside or beside another block. Beside makes columns. */
export function place(tr: Transaction, nodes: Node[], to: Drop, before?: () => void): boolean {
  before?.()
  const t = find(tr.doc, to.id)
  if (!t) return false
  const $t = tr.doc.resolve(t.pos)
  if (to.how === 'before') tr.insert(t.pos, nodes)
  else if (to.how === 'after') tr.insert(t.pos + t.node.nodeSize, nodes)
  else if (to.how === 'inside') { if (!isText(t.node)) return false; tr.replaceWith(t.pos, t.pos + t.node.nodeSize, t.node.copy(Fragment.fromArray([lineOf(t.node), kidsT.create(null, [...kidsOf(t.node), ...nodes])]))); if (isToggle(t.node)) folds.set(t.node.attrs.id, true) } else {
    const c = colT.create({ w: 1 }, nodes)
    // Beside a block that is already in a column: a new column next to it.
    for (let d = $t.depth; d > 0; d--) if ($t.node(d).type === colT) { const p = to.how === 'left' ? $t.before(d) : $t.after(d); tr.insert(p, c); evenOut(tr, $t.before(d - 1)); return true }
    let top = t, $q = $t
    while ($q.parent.type === kidsT) { top = { node: $q.node(-1), pos: $q.before(-1) }; $q = tr.doc.resolve(top.pos) }
    const o = colT.create({ w: 1 }, [top.node])
    tr.replaceWith(top.pos, top.pos + top.node.nodeSize, colsT.create({ id: bid() }, to.how === 'left' ? [c, o] : [o, c]))
  }
  return true
}
function evenOut(tr: Transaction, pos: number) { const n = tr.doc.nodeAt(pos); if (n?.type !== colsT) return; let p = pos + 1; n.forEach((c) => { tr.setNodeMarkup(p, null, { ...c.attrs, w: 1 }); p += c.nodeSize }) }
export function swap(tr: Transaction, ids: string[], up: boolean): boolean {
  const rs = roots(tr.doc, ids)
  if (!rs.length) return false
  const a = tr.doc.resolve(rs[0].pos), l = rs[rs.length - 1], b = tr.doc.resolve(l.pos + l.node.nodeSize)
  if (up) {
    const n = beside(a, true)
    if (n) return move(tr, ids, { id: n.attrs.id, how: 'before' })
    return a.parent.type === kidsT ? move(tr, ids, { id: a.node(-1).attrs.id, how: 'before' }) : false
  }
  const n = beside(b, false)
  if (n) return move(tr, ids, { id: n.attrs.id, how: 'after' })
  return b.parent.type === kidsT ? move(tr, ids, { id: b.node(-1).attrs.id, how: 'after' }) : false
}
export function duplicate(tr: Transaction, ids: string[]): string[] {
  const rs = roots(tr.doc, ids)
  if (!rs.length) return []
  const l = rs[rs.length - 1]
  const c = taken(rs.map((r) => r.node)).map(fresh)
  if (c.length) tr.insert(l.pos + l.node.nodeSize, c)
  return c.map((n) => n.attrs.id)
}

/* ---------- choosing whole blocks ---------- */
export interface Sel { ids: string[]; a: string; h: string }
export const selKey = new PluginKey<Sel | null>('blocks')
export const pickBlocks = (tr: Transaction, ids: string[] | null, a?: string, h?: string) => tr.setMeta(selKey, ids?.length ? { ids, a: a || ids[0], h: h || ids[ids.length - 1] } : 'none')
export const picked = (s: EditorState) => selKey.getState(s)?.ids || []
/** Everything between two blocks, as people see it. */
export function between(doc: Node, a: string, b: string): string[] {
  const o = outline(doc)
  let i = o.findIndex((x) => x.node.attrs.id === a), k = o.findIndex((x) => x.node.attrs.id === b)
  if (i < 0 || k < 0) return [b]
  if (i > k) [i, k] = [k, i]
  // Two blocks at different depths meet at the parent they share.
  const run = o.slice(i, k + 1)
  const min = Math.min(...run.map((x) => x.d))
  return run.filter((x) => x.d === min || !run.some((y) => y.d < x.d && y.pos < x.pos && y.pos + y.node.nodeSize > x.pos)).map((x) => x.node.attrs.id)
}
export function blockSelection(): Plugin<Sel | null> {
  return new Plugin<Sel | null>({
    key: selKey,
    state: {
      init: () => null,
      apply(tr, v) {
        const m = tr.getMeta(selKey)
        if (m === 'none') return null
        if (m) return m
        if (tr.selection instanceof NodeSelection && tr.selection.node.isBlock && (tr.selectionSet || tr.docChanged)) { const id = tr.selection.node.attrs.id; return { ids: [id], a: id, h: id } }
        if (!v) return null
        if (tr.selectionSet && !tr.getMeta('y-sync$')) return null
        if (tr.docChanged) { const ids = v.ids.filter((i) => find(tr.doc, i)); return ids.length ? { ...v, ids } : null }
        return v
      },
    },
  })
}

/* ---------- every block has its own id ---------- */
export function idKeeper(isRemote: (tr: Transaction) => boolean): Plugin {
  return new Plugin({
    appendTransaction(trs, _old, state) {
      if (!trs.some((t) => t.docChanged) || trs.every((t) => !t.docChanged || isRemote(t))) return null
      const seen = new Set<string>()
      let tr: Transaction | null = null
      state.doc.descendants((n, pos) => {
        if (n.isTextblock && n.type !== pre) return false
        if (n.type.spec.group === 'block' && 'id' in n.attrs) {
          if (!n.attrs.id || seen.has(n.attrs.id)) { tr ||= state.tr; const id = bid(); tr.setNodeMarkup(pos, null, { ...n.attrs, id }, n.marks); seen.add(id) } else seen.add(n.attrs.id)
        }
        return true
      })
      return tr ? (tr as Transaction).setMeta('addToHistory', false) : null
    },
  })
}

/* ---------- text styles ---------- */
export function toggleMark(name: string, attrs: any = null): Command {
  return (state, dispatch) => {
    const type = schema.marks[name]
    const { from, to, empty, $from } = state.selection
    if ($from.parent.type === pre) return false
    if (empty) { const on = (state.storedMarks || $from.marks()).some((m) => m.type === type && same(m, attrs)); dispatch?.(on ? state.tr.removeStoredMark(type) : state.tr.addStoredMark(type.create(attrs))); return true }
    const tr = state.tr
    if (allMarked(state, name, attrs)) tr.removeMark(from, to, type); else { if (name === 'fg' || name === 'bg') tr.removeMark(from, to, schema.marks.fg).removeMark(from, to, schema.marks.bg); tr.addMark(from, to, type.create(attrs)) }
    dispatch?.(tr)
    return true
  }
}
const same = (m: Mark, a: any) => !a || Object.keys(a).every((k) => m.attrs[k] === a[k])
export function allMarked(state: EditorState, name: string, attrs: any = null): boolean {
  const { from, to } = state.selection
  let any = false, all = true
  state.doc.nodesBetween(from, to, (n) => { if (n.isInline && n.type.name !== 'br' && !schema.marks.del.isInSet(n.marks)) { any = true; if (!n.marks.some((m) => m.type.name === name && same(m, attrs))) all = false } return true })
  return any && all
}
export const lineBreak: Command = (state, dispatch) => {
  const { $from } = state.selection
  if ($from.parent.type !== lineT) return false
  dispatch?.(state.tr.replaceSelectionWith(schema.nodes.br.create(), true).scrollIntoView())
  return true
}
export const plainSlice = (s: string) => new Slice(Fragment.from(s ? schema.text(s) : Fragment.empty), 0, 0)
export type { EditorView }
