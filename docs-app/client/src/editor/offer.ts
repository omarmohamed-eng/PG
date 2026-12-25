// Suggesting instead of changing: every command runs as it always does, and what it did to the page becomes a suggestion.
// Nothing here touches the screen, so all of it can be tested without a browser.
import { NodeSelection, Selection, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { ReplaceStep, type Transform } from 'prosemirror-transform'
import { Slice, type Node } from 'prosemirror-model'
import { LISTY, schema } from '../../../shared/schema.ts'
import { letters, propose, said, sugOf, waits, type No, type Who } from '../../../shared/suggest.ts'
import { backspaceWhen, blockAt, caretIn, cutLines, delWhen, enter, going, inCell, isOpen, isText, kidsOf, lineBreak, lineOf, newBlk, pickBlocks, picked, remains, selKey } from './pm.ts'

/** Makes the page of a change another one, touching only what is different. */
export function become<T extends Transform>(tr: T, next: Node): T {
  const a = tr.doc.content, b = next.content, start = a.findDiffStart(b)
  if (start == null) return tr
  let { a: enda, b: endb } = a.findDiffEnd(b)!
  const over = start - Math.min(enda, endb)
  if (over > 0) { enda += over; endb += over }
  const steps = tr.steps.length
  try { tr.step(new ReplaceStep(start, enda, next.slice(start, endb))) } catch { /* the whole page below */ }
  if (tr.steps.length === steps || !tr.doc.eq(next)) tr.step(new ReplaceStep(0, tr.doc.content.size, new Slice(b, 0, 0)))
  return tr
}
/** Where a change put words into a line, as places in the page after it. */
function written(trs: readonly Transaction[]): [number, number][] {
  const out: [number, number][] = [], steps = trs.flatMap((t) => t.steps), maps = steps.map((s) => s.getMap())
  steps.forEach((s, i) => {
    if (!(s instanceof ReplaceStep) || !s.slice.content.firstChild?.isInline) return
    let from = s.from, to = s.from + s.slice.size
    for (const m of maps.slice(i + 1)) { from = m.map(from, 1); to = m.map(to, -1) }
    if (to > from) out.push([from, to])
  })
  return out
}
/** An ordinary change by somebody who may edit the page. Letters in the middle of struck words take their style on, but nobody means them to be struck. */
export function unstruck(tr: Transaction): Transaction {
  const del = (pos: number) => schema.marks.del.isInSet(tr.doc.resolve(pos).nodeAfter?.marks || [])
  for (const [from, to] of written([tr])) { const m = del(from); if (m && tr.doc.resolve(from).parentOffset && del(from - 1)?.eq(m) && del(to)?.eq(m)) tr.removeMark(from, to, m) }
  return tr
}
/** The same change as a suggestion, or why it cannot be one. */
export function offer(s: EditorState, tr: Transaction, me: Who): Transaction | No {
  const { state: now, transactions } = s.applyTransaction(tr)
  if (now.doc === s.doc || now.doc.eq(s.doc)) return tr
  const sel = now.selection, ids = picked(now)
  const node = sel instanceof NodeSelection
  // What a command says it moved, or else what was chosen before it: that is what was moved, not the blocks around it.
  const about: string[] = tr.getMeta('moved') || [...picked(s)]
  if (!about.length) s.doc.nodesBetween(s.selection.from, s.selection.to, (n) => { if (n.type.spec.group === 'block') about.push(n.attrs.id); return !n.isTextblock })
  // Words that a command took out itself count as if they had been selected, so the caret goes on after them.
  const [from, to] = tr.getMeta('over') || [s.selection.from, s.selection.to]
  const o = propose(s.doc, now.doc, me, { was: { from, to }, now: node ? [sel.from] : [sel.head, sel.anchor], hot: about, fresh: written(transactions) })
  if (typeof o === 'string') return o
  const out = become(s.tr, o.doc), [h, a] = o.at, d = out.doc
  if (h != null) {
    if (node) out.setSelection(NodeSelection.isSelectable(d.nodeAt(h)!) ? NodeSelection.create(d, h) : Selection.near(d.resolve(h)))
    else out.setSelection(sel instanceof TextSelection && a != null ? TextSelection.create(d, a, h) : Selection.near(d.resolve(h)))
  }
  if (ids.length) { const b = selKey.getState(now)!, n = (x: string) => o.names.get(x) || x; pickBlocks(out, ids.map(n), n(b.a), n(b.h)) } else if (picked(s).length) pickBlocks(out, null)
  const marks = now.storedMarks?.filter((m) => m.type.name !== 'ins' && m.type.name !== 'del')
  if (marks) out.setStoredMarks(marks)
  if (transactions.some((t) => t.scrolledIntoView)) out.scrollIntoView()
  if (tr.getMeta('addToHistory') === false) out.setMeta('addToHistory', false)
  return out
}

/** What is suggested about whole blocks, and about things in a line that are not text, as classes for them on the screen. */
export type Marked = [from: number, to: number, is: string]
const drawn = new WeakMap<Node, Marked[]>()
export function marked(doc: Node): Marked[] {
  const had = drawn.get(doc)
  if (had) return had
  const out: Marked[] = []
  doc.descendants((n, pos) => {
    if (n.isText || !waits(n)) return false
    const g = sugOf(n)
    if (g) out.push([pos, pos + n.nodeSize, [g.ins && 's-ins', g.del && 's-del', g.set && 's-set'].filter(Boolean).join(' ')])
    return true
  })
  drawn.set(doc, out)
  return out
}

/* ---------- what keys do first while somebody suggests ---------- */
/** What is selected over several lines or cells is struck where it stands, so that no lines are joined by it. */
export const strikeFirst: Command = (s, d) => {
  const sel = s.selection
  if (sel.empty || sel instanceof NodeSelection || (!('$anchorCell' in sel) && sel.$from.sameParent(sel.$to))) return false
  d?.(cutLines(s.tr).scrollIntoView())
  return true
}
/** A line in which everything is struck counts as empty. */
const spent = (n: Node) => !lineOf(n).content.content.some((c) => !said(c).del) && !kidsOf(n).some(remains)
const backUp = backspaceWhen(spent), delOn = delWhen(spent)
/** Backspace and Delete go past what is struck already, and on with the nearest letter that is not. */
const past = (back: boolean): Command => (s, d, v) => {
  const { $from, empty } = s.selection, l = $from.parent, side = (o: number) => (back ? l.childBefore(o) : l.childAfter(o))
  if (!empty || l.type !== schema.nodes.line) return false
  const f = blockAt($from), all = !!f && going(f.node), struck = (n: Node) => { const g = said(n); return !!g.del || (all && !g.ins) }
  let at = $from.parentOffset
  for (let c = side(at); c.node && struck(c.node); c = side(at)) at = back ? c.offset : c.offset + c.node.nodeSize
  if (at === $from.parentOffset) return false
  // First the caret goes there, so that the change is about that place.
  const go = s.tr.setSelection(TextSelection.create(s.doc, $from.start() + at))
  d?.(go)
  const now = d && v ? v.state : s.apply(go), c = side(at)
  if (!c.node) return (back ? backUp : delOn)(now, d, v), true
  const o = at - c.offset, t = c.node.text, size = !t ? c.node.nodeSize : back ? letters(t.slice(0, o)).pop()!.length : letters(t.slice(o))[0].length, a = go.selection.from - (back ? size : 0)
  d?.(now.tr.delete(a, a + size).scrollIntoView())
  return true
}
/** A line with more under it is split by putting its first half above it, so that all of that stays where it is. */
const splitAbove: Command = (s, d) => {
  const tr = s.tr.deleteSelection(), $c = tr.selection.$from, to = s.selection.to, f = blockAt($c), n = f?.node, off = $c.parentOffset
  if (!f || !isText(n) || going(n) || !off || off === lineOf(n).content.size || !kidsOf(n).some(remains) || !isOpen(n) || n.attrs.chk || (n.attrs.t !== 'p' && !LISTY.has(n.attrs.t))) return false
  tr.delete($c.start(), $c.pos).insert(f.pos, newBlk(n.attrs.t, lineOf(n).content.cut(0, off), { c: n.attrs.c })).setMeta('over', [$c.start(), to])
  d?.(caretIn(tr, n.attrs.id, 'start').scrollIntoView())
  return true
}
export const keys: Record<'Backspace' | 'Delete' | 'Enter', Command> = {
  Backspace: (s, d, v) => strikeFirst(s, d) || past(true)(s, d, v) || backUp(s, d, v),
  Delete: (s, d, v) => strikeFirst(s, d) || past(false)(s, d, v) || delOn(s, d, v),
  // A second line in a cell would make another table of it, so there it is a line break.
  Enter: (s, d, v) => {
    const many = s.selection instanceof TextSelection && strikeFirst(s, d), now = many && d && v ? v.state : s
    return inCell(now.selection.$from) ? lineBreak(now, d, v) : splitAbove(now, d, v) || (many && (enter(now, d, v), true))
  },
}
