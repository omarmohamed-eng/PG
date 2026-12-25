// Suggesting instead of changing: every command runs as it always does, and what it did to the page becomes a suggestion.
// Nothing here touches the screen, so all of it can be tested without a browser.
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import { ReplaceStep, type Transform } from 'prosemirror-transform'
import { Slice, type Node } from 'prosemirror-model'
import { propose, type No, type Who } from '../../../shared/suggest.ts'
import { pickBlocks, picked, selKey } from './pm.ts'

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
/** The same change as a suggestion, or why it cannot be one. */
export function offer(s: EditorState, tr: Transaction, me: Who): Transaction | No {
  const { state: now, transactions } = s.applyTransaction(tr)
  if (now.doc === s.doc || now.doc.eq(s.doc)) return tr
  const sel = now.selection, ids = picked(now)
  const node = sel instanceof NodeSelection
  // What a command says it moved, or else what was chosen before it: that is what was moved, not the blocks around it.
  const about: string[] = tr.getMeta('moved') || [...picked(s)]
  if (!about.length) s.doc.nodesBetween(s.selection.from, s.selection.to, (n) => { if (n.type.spec.group === 'block') about.push(n.attrs.id); return !n.isTextblock })
  const o = propose(s.doc, now.doc, me, { was: { from: s.selection.from, to: s.selection.to }, now: node ? [sel.from] : [sel.head, sel.anchor], hot: about, fresh: written(transactions) })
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
