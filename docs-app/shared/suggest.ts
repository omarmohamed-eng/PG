// Suggested edits: changes that wait beside the agreed text until somebody who may edit the page accepts them.
//
// Nothing of the page is lost while a suggestion waits. Words that would go stay, marked "del", and new ones are marked
// "ins". A block says the same in its attribute "sug", and so does anything in a line that is not text. There it can also
// say what the other attributes were before somebody suggested changing them. So the agreed page is the page with every
// suggestion turned down, and everybody who only reads, from search to the published site, gets that one.
import { Fragment, Mark, type Node } from 'prosemirror-model'
import { bid, schema, type J } from './schema.ts'

/** Who suggested something, when, and the name of the suggestion: one can touch several places, such as a word and what takes its place. */
export interface Who { by: string; at: number; id: string }
/** The name of a suggestion among everybody's. */
export const tag = (w: { by: string; id: string }) => w.by + ':' + w.id
/** "from" is the block that an added one is a moved copy of, and "was" holds what changed attributes were. */
export interface Sug { ins?: Who & { from?: string }; del?: Who; set?: Who & { was: Record<string, any> } }
export type Kind = keyof Sug
/** The answer to a suggestion, or null to leave it waiting. */
export type Pick = (w: Who, k: Kind) => 'yes' | 'no' | null

const { blk, line: lineT, kids: kidsT, cols: colsT, tabs: tabsT, table: tableT, pre: preT } = schema.nodes
const { ins: insM, del: delM, cm: cmM } = schema.marks

/* ---------- what a block says about itself ---------- */
const known = new Map<string, Sug | null>()
const whole = (w: any): boolean => !!w && typeof w.by === 'string' && typeof w.id === 'string' && typeof w.at === 'number'
/** Reads the attribute. Whatever is not a suggestion counts as none. */
export function read(s: string | null | undefined): Sug | null {
  if (!s) return null
  let g = known.get(s)
  if (g !== undefined) return g
  g = null
  try {
    const x = JSON.parse(s), y: Sug = {}
    if (whole(x.ins)) y.ins = x.ins
    if (whole(x.del)) y.del = x.del
    if (whole(x.set) && x.set.was && typeof x.set.was === 'object') y.set = x.set
    if (y.ins || y.del || y.set) g = y
  } catch { /* not ours */ }
  if (known.size > 5000) known.clear()
  known.set(s, g)
  return g
}
export function str(g: Sug | null | undefined): string | null {
  if (!g || !(g.ins || g.del || g.set)) return null
  return JSON.stringify({ ...(g.ins ? { ins: g.ins } : {}), ...(g.del ? { del: g.del } : {}), ...(g.set ? { set: g.set } : {}) })
}
export const sugOf = (n: Node): Sug | null => read(n.attrs.sug)
/** What a block keeps when it becomes another kind of thing: that it was added, or is to go. */
export const stays = (n: Node): string | null => { const g = sugOf(n); return str(g && { ins: g.ins, del: g.del }) }

/* ---------- answering ---------- */
const partsOf = (n: Node): readonly Node[] => n.content.content
const blank = () => blk.create(null, lineT.create())
/** Changes the children of a node, or gives back the very same node when none of them changed. */
function each(n: Node, f: (c: Node) => Node): Node {
  let same = true
  const out = partsOf(n).map((c) => { const r = f(c); if (r !== c) same = false; return r })
  return same ? n : n.copy(Fragment.fromArray(out))
}
/** What is left of lines and blocks once suggestions are answered. */
function answering(pick: Pick) {
  const moved: [copy: string, from: string][] = []
  /** What is left of something that says itself what is suggested about it: its attributes, or null when it goes. */
  const attrsOf = (n: Node): Record<string, any> | null => {
    const g = sugOf(n)
    if (!g) return n.attrs
    const left = { ...g }
    let attrs: Record<string, any> = n.attrs
    if (g.ins) { const a = pick(g.ins, 'ins'); if (a === 'no') return null; if (a) { delete left.ins; if (g.ins.from) moved.push([n.attrs.id, g.ins.from]) } }
    if (g.del) { const a = pick(g.del, 'del'); if (a === 'yes') return null; if (a) delete left.del }
    if (g.set) { const a = pick(g.set, 'set'); if (a === 'no') attrs = { ...attrs, ...g.set.was, id: attrs.id }; if (a) delete left.set }
    const sug = str(left)
    return sug === n.attrs.sug ? n.attrs : { ...attrs, sug }
  }
  const piece = (n: Node): Node | null => {
    if (!n.isText) { const a = attrsOf(n); return !a ? null : a === n.attrs ? n : n.type.create(a, null, n.marks) }
    let marks = n.marks
    for (const m of n.marks) {
      if (m.type !== insM && m.type !== delM) continue
      const a = pick(m.attrs as Who, m.type === insM ? 'ins' : 'del')
      if (a === (m.type === insM ? 'no' : 'yes')) return null
      if (a) marks = m.removeFromSet(marks)
    }
    return marks === n.marks ? n : n.mark(marks)
  }
  const line = (l: Node): Node => {
    let same = true
    const out: Node[] = []
    l.forEach((n) => { const r = piece(n); if (r !== n) same = false; if (r) out.push(r) })
    return same ? l : l.copy(Fragment.fromArray(out))
  }
  const list = (ns: readonly Node[]): readonly Node[] => {
    const out = ns.flatMap(block)
    return out.length === ns.length && out.every((n, i) => n === ns[i]) ? ns : out
  }
  /** What stands in the place of a block. When it goes, what is inside it and does not go with it moves up into its place. */
  const block = (n: Node): readonly Node[] => {
    const attrs = attrsOf(n)
    if (n.type === blk) {
      const l = line(n.firstChild!), under = partsOf(n).slice(1).map(partsOf), left = under.map(list)
      if (!attrs) return left.flat()
      if (attrs === n.attrs && l === n.firstChild && left.every((x, i) => x === under[i])) return [n]
      const k = left.flat()
      return [blk.create(attrs, [l, ...(k.length ? [kidsT.create(null, k)] : [])])]
    }
    if (n.type === colsT || n.type === tabsT) {
      const under = partsOf(n).map(partsOf), left = under.map(list)
      if (!attrs) return left.flat()
      if (attrs === n.attrs && left.every((x, i) => x === under[i])) return [n]
      let parts = partsOf(n).map((c, i) => (left[i] === under[i] ? c : c.type.create(c.attrs, left[i].length || n.type === colsT ? Fragment.fromArray(left[i] as Node[]) : blank())))
      if (n.type === colsT) { parts = parts.filter((c) => c.childCount); if (parts.length < 2) return parts.flatMap(partsOf) }
      return [n.type.create(attrs, parts)]
    }
    if (!attrs) return []
    const in_ = n.type === tableT ? each(n, (r) => each(r, (c) => each(c, line))) : n
    return attrs === n.attrs ? [in_] : [n.type.create(attrs, in_.content)]
  }
  return { line, list, block, moved }
}
/** The page after answering suggestions. What nobody answered keeps waiting, and what did not change stays the same object. */
export function resolve(doc: Node, pick: Pick): Node {
  const { list, moved } = answering(pick), was = partsOf(doc), now = list(was)
  if (now === was) return doc
  const next = doc.copy(Fragment.fromArray(now.length ? (now as Node[]) : [blank()]))
  return moved.length ? named(next, moved) : next
}
/** The page once some of the suggestions on it are answered, all with the same answer. */
export function answered(doc: Node, list: readonly { by: string; id: string }[], ok: boolean): Node {
  const these = new Set(list.map(tag))
  return resolve(doc, (w) => (these.has(tag(w)) ? (ok ? 'yes' : 'no') : null))
}
/** A moved block takes its own name again once the one it was copied from is gone, so links and comments still find it. */
function named(doc: Node, moved: [copy: string, from: string][]): Node {
  const have = new Set<string>(), to = new Map<string, string>()
  doc.descendants((n) => { if (n.type.spec.group === 'block') have.add(n.attrs.id); return !n.isTextblock })
  for (const [copy, from] of moved) if (!have.has(from)) { have.add(from); to.set(copy, from) }
  if (!to.size) return doc
  const walk = (n: Node): Node => {
    if (n.isTextblock && !('id' in n.attrs)) return n
    const x = n.isLeaf ? n : each(n, walk), id = to.get(n.attrs.id)
    return id ? x.type.create({ ...x.attrs, id }, x.content) : x
  }
  return walk(doc)
}

/** Blocks as they read once everything in them is accepted, for a copy of them. */
export function taken(ns: readonly Node[]): Node[] {
  const d = schema.topNodeType.create(null, Fragment.fromArray(ns as Node[])), r = resolve(d, () => 'yes')
  return r === d ? [...ns] : ns.every((n) => resolve(d.copy(Fragment.from(n)), () => 'yes').textContent === '' && sugOf(n)?.del) ? [] : [...partsOf(r)]
}
/** What a copy of blocks holds: how they read once everything is accepted. When nothing would be left of them, somebody wants those very words. */
export function copied(ns: readonly Node[]): Node[] {
  const says = (n: Node): boolean => { let r = n.isLeaf; n.descendants((c) => { if (c.isLeaf) r = true; return !r }); return r }
  const t = taken(ns)
  return t.some(says) || !ns.some(says) ? t : [...partsOf(resolve(schema.topNodeType.create(null, Fragment.fromArray(ns as Node[])), (_w, k) => (k === 'del' ? 'no' : 'yes')))]
}
export const copiedWords = (f: Fragment): Fragment => copied([blk.create(null, lineT.create(null, f))])[0].firstChild!.content
/** The words of a line without those that are to go, for whatever can only hold plain text. */
export function wordsOf(l: Node): string {
  let s = ''
  l.forEach((n) => { if (!delM.isInSet(n.marks) && !sugOf(n)?.del) s += n.text ?? (n.type.name === 'mention' ? n.attrs.text : n.type.name === 'imath' ? n.attrs.tex : n.type.name === 'br' ? '\n' : '') })
  return s
}

/* ---------- the agreed page ---------- */
const looked = new WeakMap<Node, boolean>()
/** Whether anything in a node waits for an answer. What did not change since the last time is not looked at again. */
export function waits(n: Node): boolean {
  if (n.isText) return n.marks.some((m) => m.type === insM || m.type === delM)
  let w = looked.get(n)
  if (w === undefined) looked.set(n, (w = !!sugOf(n) || partsOf(n).some(waits)))
  return w
}
/** The same for a page that is only data. */
export function waiting(j: J): boolean {
  if (j.attrs?.sug) return true
  if (j.marks?.some((m) => m.type === 'ins' || m.type === 'del')) return true
  return !!j.content?.some(waiting)
}
/** The page without what is only suggested, for everybody who reads it as it stands. */
export const agreed = (j: J): J => (waiting(j) ? (resolve(schema.nodeFromJSON(j), () => 'no').toJSON() as J) : j)

/* ---------- suggesting ---------- */
/** What cannot be suggested: blocks that hold something of their own, such as a page or a database, and how wide or coloured things are. */
export type No = 'holds' | 'look'
class Refused extends Error { why: No; constructor(why: No) { super(why); this.why = why } }
/** Where the caret was, where it is after the change, which blocks the change was about, and where it put words into a line. */
export interface Spots { was: { from: number; to: number }; now: number[]; hot?: string[]; fresh?: [number, number][] }
/** The page with the change as a suggestion, where the places that were asked about are in it, and the new names of moved blocks. */
export interface Offer { doc: Node; at: (number | null)[]; names: Map<string, string> }

/** One letter, or one thing in a line that is not text. "z" is how much room it takes in the page. */
interface Tok { n: Node; s: string; z: number }
const PLAIN = /^[\x20-\x7e\u00a0-\u02af\u060c\u061b\u061f\u0621-\u064a\u0660-\u0669]*$/
const signs = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
export const letters = (s: string): string[] => (PLAIN.test(s) ? s.split('') : Array.from(signs.segment(s), (x) => x.segment))
const toks = (l: Node): Tok[] => partsOf(l).flatMap((n): Tok[] => (n.isText ? letters(n.text!).map((s) => ({ n, s, z: s.length })) : [{ n, s: '', z: n.nodeSize }]))
const same = (x: Tok, y: Tok) => x.s === y.s && (x.n === y.n || (x.s ? Mark.sameSet(x.n.marks, y.n.marks) : x.n.eq(y.n)))
const nodeOf = (t: Tok): Node => (t.s ? schema.text(t.s, t.n.marks) : t.n)
/** What is suggested about a piece of a line. */
export const said = (n: Node): { ins?: Who; del?: Who } => {
  if (!n.isText) return sugOf(n) || {}
  const o: { ins?: Who; del?: Who } = {}
  for (const m of n.marks) if (m.type === insM) o.ins = m.attrs as Who; else if (m.type === delM) o.del = m.attrs as Who
  return o
}
/** The same piece saying something else, or nothing. */
const say = (n: Node, g: { ins?: Who; del?: Who }): Node => {
  if (!n.isText) return n.type.create({ ...n.attrs, sug: str(g) }, null, n.marks)
  let marks = delM.removeFromSet(insM.removeFromSet(n.marks))
  if (g.ins) marks = insM.create(g.ins).addToSet(marks)
  if (g.del) marks = delM.create(g.del).addToSet(marks)
  return n.mark(marks)
}
/** The same suggestion about something smaller, which is no moved copy of anything. */
const about = (w?: Who): Who | undefined => w && { by: w.by, at: w.at, id: w.id }
/** What the second half of a split block says about itself: when the block was only suggested, so is its half. */
export const halfOf = (n: Node): string | null => str({ ins: about(sugOf(n)?.ins) })
/**
 * One block with words of its own and then words of another one. What is suggested about only one of the two goes on with
 * its words, so agreed words never come or go with somebody's suggestion. A block without words has nothing to go on with.
 */
export function joined(a: Node, x: Fragment, b: Node, y: Fragment): Node {
  const g = { ...sugOf(a) }, h = { ...sugOf(b) }, both: Sug = { set: g.set }
  for (const k of ['ins', 'del'] as const) if (!x.size || !y.size || g[k]?.by === h[k]?.by) { both[k] = (y.size && !x.size ? h : g)[k]; delete g[k]; delete h[k] }
  const words = (f: Fragment, w: Sug) => (w.ins || w.del ? f.content.map((n) => { const s = said(n); return say(n, { ins: s.ins || about(w.ins), del: s.del || about(w.del) }) }) : f.content)
  return blk.create({ ...a.attrs, sug: str(both) }, [lineT.create(null, Fragment.fromArray([...words(x, g), ...words(y, h)])), ...partsOf(a).slice(1)])
}
const inside = (n: Node): Node[] => (n.type === blk ? partsOf(n).slice(1).flatMap(partsOf) : n.type === colsT || n.type === tabsT ? partsOf(n).flatMap(partsOf) : [])
const byName = (d: Node) => { const m = new Map<string, Node>(); d.descendants((n) => { if (n.type.spec.group === 'block' && n.attrs.id) m.set(n.attrs.id, n); return !n.isTextblock }); return m }
const HOLDS = new Set(['db', 'synced', 'button'])
const holds = (n: Node) => HOLDS.has(n.type.name) || (n.type.name === 'page' && !n.attrs.link)
const eq = (a: any, b: any) => a === b || JSON.stringify(a) === JSON.stringify(b)
/** Lines written one after the other within this time are one suggestion. */
const GO = 10 * 60000

/** Pairs of places where two lists have the same thing, in order. Where not everything can stay in order, what weighs least counts as moved. */
function pairs(a: readonly Node[], b: readonly Node[], weight: (n: Node) => number): [number, number][] {
  const id = (n: Node) => n.attrs.id as string
  let s = 0, e = 0
  while (s < a.length && s < b.length && id(a[s]) === id(b[s])) s++
  while (e < a.length - s && e < b.length - s && id(a[a.length - 1 - e]) === id(b[b.length - 1 - e])) e++
  const where = new Map<string, number>()
  for (let i = s; i < a.length - e; i++) where.set(id(a[i]), i)
  // The heaviest run that goes up in both lists.
  const mid: { i: number; k: number; w: number; from: number }[] = []
  for (let k = s; k < b.length - e; k++) {
    const i = where.get(id(b[k]))
    if (i == null) continue
    let w = 0, from = -1
    mid.forEach((m, x) => { if (m.i < i && m.w > w) { w = m.w; from = x } })
    mid.push({ i, k, w: w + weight(a[i]), from })
  }
  const run: [number, number][] = []
  for (let x = mid.reduce((m, y, z) => (m < 0 || y.w > mid[m].w ? z : m), -1); x >= 0; x = mid[x].from) run.unshift([mid[x].i, mid[x].k])
  const out: [number, number][] = []
  for (let i = 0; i < s; i++) out.push([i, i])
  out.push(...run)
  for (let i = e; i > 0; i--) out.push([a.length - i, b.length - i])
  return out
}
/** Splits a long change of words into the parts that really changed, as [from, to, from, to] in the old and the new letters. */
function hunks(x: Tok[], y: Tok[]): [number, number, number, number][] {
  const all: [number, number, number, number][] = [[0, x.length, 0, y.length]]
  const words = (t: Tok[]) => { const o: [number, number][] = []; t.forEach((c, i) => { const w = /[\p{L}\p{N}\p{M}_]/u.test(c.s), l = o[o.length - 1]; if (w && l && l[1] === i && /[\p{L}\p{N}\p{M}_]/u.test(t[i - 1].s)) l[1]++; else o.push([i, i + 1]) }); return o }
  const a = words(x), b = words(y)
  const real = (t: Tok[], w: [number, number][]) => w.filter(([i]) => /[\p{L}\p{N}]/u.test(t[i].s)).length
  if (real(x, a) < 3 || real(y, b) < 3 || a.length * b.length > 4e6) return all
  const alike = ([i, j]: [number, number], [k, l]: [number, number]) => { if (j - i !== l - k) return false; for (let q = 0; q < j - i; q++) if (!same(x[i + q], y[k + q])) return false; return true }
  const w = b.length + 1, t = new Uint16Array((a.length + 1) * w)
  for (let i = a.length - 1; i >= 0; i--) for (let k = b.length - 1; k >= 0; k--) t[i * w + k] = alike(a[i], b[k]) ? t[(i + 1) * w + k + 1] + 1 : Math.max(t[(i + 1) * w + k], t[i * w + k + 1])
  const keep: [number, number][] = []
  for (let i = 0, k = 0; i < a.length && k < b.length;) if (alike(a[i], b[k])) keep.push([i++, k++]); else if (t[(i + 1) * w + k] >= t[i * w + k + 1]) i++; else k++
  // When hardly any word is left of the old text, one change reads better than many small ones.
  if (keep.filter(([i]) => /[\p{L}\p{N}]/u.test(x[a[i][0]].s)).length < Math.min(real(x, a), real(y, b)) * 0.4) return all
  const out: [number, number, number, number][] = []
  let i = 0, k = 0
  const upTo = (p: number, q: number) => { if (p > i || q > k) out.push([i, p, k, q]) }
  for (const [p, q] of keep) { upTo(a[p][0], b[q][0]); i = a[p][1]; k = b[q][1] }
  upTo(x.length, y.length)
  // A single space between two changes belongs to them.
  return out.reduce<[number, number, number, number][]>((l, h) => { const p = l[l.length - 1]; if (p && h[0] - p[1] === 1 && x[p[1]].s === ' ' && h[2] - p[3] === 1) { p[1] = h[1]; p[3] = h[3] } else l.push([...h]); return l }, [])
}

/** Turns a change into a suggestion: "now" is what a command made of "was", and the answer is a page that shows both. */
export function propose(was: Node, now: Node, me: Who, spots: Spots): Offer | No {
  let olds: Map<string, Node> | null = null, news: Map<string, Node> | null = null
  const old = (id: string) => (olds ||= byName(was)).get(id), has = (id: string) => (news ||= byName(now)).has(id)
  const names = new Map<string, string>(), hot = new Set(spots.hot || [])
  const found: ({ line: Node; off: number } | { id: string; off: number } | null)[] = spots.now.map(() => null)
  const $was = was.resolve(spots.was.from), $wasTo = was.resolve(spots.was.to), alone = spots.was.from === spots.was.to
  const own = (w?: Who | null): w is Who => w?.by === me.by
  /** The suggestion this change belongs to: the one it goes on with, or a new one. */
  let hand: Who | null = null
  const go = (w: Who): Who => (hand ||= { by: me.by, at: w.at, id: w.id })
  /** Blocks added or struck one after the other are one suggestion. Moving one is always a suggestion by itself. */
  let away: Set<string> | null = null
  const near = (n?: Node): Who | null => {
    const g = n && sugOf(n), w = own(g?.ins) ? g!.ins! : own(g?.del) ? g!.del! : null
    if (!w || Math.abs(me.at - w.at) >= GO || g!.ins?.from) return null
    if (!away) { away = new Set(); old(''); for (const o of olds!.values()) { const f = sugOf(o)?.ins?.from; if (f) away.add(f) } }
    return away.has(n!.attrs.id) ? null : w
  }
  /** A block that is only suggested moves without a trace, so it moves before anything else. Then what the change was about. */
  const weight = (n: Node) => (own(sugOf(n)?.ins) ? 1 : hot.has(n.attrs.id) ? 1e3 : 1e6)
  /** Places in a block that stays as it is. */
  const still = (id: string, pos: number, size: number) => spots.now.forEach((s, i) => { if (s >= pos && s < pos + size && !found[i]) found[i] = { id, off: s - pos } })

  /* ----- lines ----- */
  /** The words of a block that is new here: as they read once everything in them is accepted. */
  const clean = (l: Node, pos: number): Node => {
    const out: Node[] = []
    let p = pos + 1, z = 0
    const at: number[] = spots.now.map((s) => (s === p ? 0 : -1))
    for (const n of partsOf(l)) {
      const gone = !!said(n).del
      spots.now.forEach((s, i) => { if (s > p && s <= p + n.nodeSize) at[i] = z + (gone ? 0 : s - p) })
      if (!gone) { out.push(say(n, {})); z += n.nodeSize }
      p += n.nodeSize
    }
    const r = l.type.create(l.attrs, Fragment.fromArray(out))
    at.forEach((o, i) => { if (o >= 0) found[i] = { line: r, off: o } })
    return r
  }
  /** Whether struck words came from another line, one that is no longer as it was. */
  type Struck = { line: Node; w: Who; n: Node }
  let struck: Struck[] | null = null
  const lookUp = (): Struck[] => {
    const stay = new Set<Node>(), all: Struck[] = []
    now.descendants((l) => { if (l.type === lineT) stay.add(l); return !l.isTextblock })
    was.descendants((l) => { if (l.type === lineT && !stay.has(l)) l.forEach((c) => { const d = said(c).del; if (d) all.push({ line: l, w: d, n: c }) }); return !l.isTextblock })
    return all
  }
  const came = (to: Node, w: Who, n: Node): boolean => {
    struck ||= lookUp()
    return struck.some((x) => x.line !== to && x.w.by === w.by && x.w.id === w.id && x.n.type === n.type && (!n.isText || x.n.text!.includes(n.text!)))
  }
  /** One line before and after. In a block of one's own ("free") only what others wrote is kept. */
  const line = (a: Node, b: Node, pos: number, free: boolean): Node => {
    const here = spots.now.map((s) => (s > pos && s < pos + b.nodeSize ? s - pos - 1 : -1))
    if (a === b || a.eq(b)) { here.forEach((o, i) => { if (o >= 0) found[i] = { line: a, off: o } }); return a }
    const x = toks(a), y = toks(b)
    const slot = here.map((o) => { if (o < 0) return -1; let i = 0; for (let z = 0; i < y.length && z < o; i++) z += y[i].z; return i })
    let p = 0, q = 0
    while (p < x.length && p < y.length && same(x[p], y[p])) p++
    while (q < x.length && q < y.length && same(x[x.length - 1 - q], y[y.length - 1 - q])) q++
    // Writing over words is about all of them, even when some letters are the same.
    if (!alone && $was.parent === a && $was.sameParent($wasTo)) {
      const upTo = (o: number) => { let i = 0; for (let z = 0; i < x.length && z + x[i].z <= o; i++) z += x[i].z; return i }
      p = Math.min(p, upTo($was.parentOffset)); q = Math.min(q, x.length - upTo($wasTo.parentOffset))
    }
    // Of two equal letters next to each other, the caret says which one it is about.
    const least = Math.min(x.length, y.length)
    if (p + q > least) { const c = slot.find((s) => s >= 0) ?? -1, want = c < 0 ? p : y.length > x.length ? c - (y.length - x.length) : c; p = Math.max(least - q, Math.min(p, want)); q = least - p }
    const oldAt = alone && $was.parent === a ? $was.parentOffset : -1
    let z = 0
    const ends = x.map((t) => (z += t.z))
    z = pos + 1
    const starts = y.map((t) => (z += t.z) - t.z), fresh = (i: number) => !!spots.fresh?.some(([f, t]) => starts[i] >= f && starts[i] < t)
    const out: { n: Node; z: number }[] = [], spot = slot.map(() => -1)
    let yi = 0
    const mark = (move = false) => slot.forEach((s, i) => { if (s === yi && (move || spot[i] < 0)) spot[i] = out.length })
    const keep = (to: number) => { for (; yi < to; yi++) { mark(); out.push({ n: nodeOf(y[yi]), z: y[yi].z }) } }
    for (const [r0, r1, d0, d1] of hunks(x.slice(p, x.length - q), y.slice(p, y.length - q))) {
      keep(p + d0)
      mark()
      const start = out.length, R = x.slice(p + r0, p + r1), D = y.slice(p + d0, p + d1)
      const mine = (n?: Node) => { if (!n) return null; const g = said(n); return own(g.ins) ? g.ins : own(g.del) ? g.del : null }
      const who = () => go(hand || mine(out[start - 1]?.n) || mine(y[p + d1]?.n) || R.map((t) => mine(t.n)).find(Boolean) || me)
      for (const t of R) {
        const n = nodeOf(t), g = said(n)
        if (free ? !g.ins || own(g.ins) : own(g.ins)) continue
        out.push({ n: g.del ? n : say(n, { ...g, del: who() }), z: t.z })
      }
      // After Backspace the caret stands before what was struck, otherwise after it.
      if (oldAt < 0 || D.length || oldAt !== ends[p + r1 - 1]) mark(true)
      const cut = R.filter((t) => said(t.n).del)
      for (; yi < p + d1; yi++) {
        mark()
        const n = nodeOf(y[yi]), g = said(n)
        // Struck words do not come along from another line, and in a new style they are still struck. But words written in
        // the middle of them only look struck.
        if (g.del && came(a, g.del, n)) continue
        const c = g.del && !fresh(yi) ? cut.findIndex((t) => t.s === y[yi].s && t.n.type === n.type) : -1
        if (c >= 0) { cut.splice(0, c + 1); if (!free) continue }
        out.push({ n: say(n, !free ? { ins: who() } : c >= 0 ? { del: g.del } : {}), z: y[yi].z })
      }
      mark()
      // The same words struck and written again are no suggestion at all. What somebody else struck in between stays struck.
      let i = start, k = out.length
      const only = (n: Node) => { const g = said(n); return own(g.ins) ? !g.del : !!g.del && (!own(g.del) || !g.ins) }
      while (i > 0 && only(out[i - 1].n)) i--
      const next = (at: number): { n: Node; z: number } | null => { const t = y[yi + at]; return t ? { n: nodeOf(t), z: t.z } : null }
      let more = 0
      for (let t = next(0); t && yi + more < y.length && only(t.n); t = next(++more));
      const run = [...out.slice(i, k), ...Array.from({ length: more }, (_, m) => next(m)!)]
      const plus = run.filter((t) => own(said(t.n).ins)), rest = run.filter((t) => !own(said(t.n).ins)), less = rest.filter((t) => own(said(t.n).del))
      if (less.length && less.length === plus.length && less.every((t, m) => say(t.n, {}).eq(say(plus[m].n, {})))) {
        /** After as many of the words that stay as there were new ones before a place. */
        const at = (n: number) => { let c = run.slice(0, n).filter((t) => own(said(t.n).ins)).length, x = 0; for (; c && x < rest.length; x++) if (own(said(rest[x].n).del)) c--; return i + x }
        spot.forEach((s, m) => { if (s >= i) spot[m] = at(s - i) })
        slot.forEach((s, m) => { if (s > yi && s <= yi + more) spot[m] = at(k - i + s - yi) })
        out.splice(i, k - i, ...rest.map((t) => (own(said(t.n).del) ? { n: say(t.n, {}), z: t.z } : t)))
        yi += more
      }
    }
    keep(y.length)
    mark()
    const r = b.type.create(b.attrs, Fragment.fromArray(out.map((t) => t.n)))
    const size = (n: number) => out.slice(0, n).reduce((s, t) => s + t.z, 0)
    spot.forEach((s, i) => { if (s >= 0) found[i] = { line: r, off: size(s) } })
    return r.eq(a) ? (found.forEach((f, i) => { if (f && 'line' in f && f.line === r) found[i] = { line: a, off: f.off } }), a) : r
  }

  /* ----- blocks ----- */
  /** The blocks right inside one, with where each of them is. */
  const under = (n: Node, pos: number): [readonly Node[], number[]] => {
    const ns: Node[] = [], ps: number[] = []
    if (n.type === blk || n.type === colsT || n.type === tabsT) n.forEach((c, o) => { if (c.type !== lineT) c.forEach((k, ko) => { ns.push(k); ps.push(pos + 1 + o + 1 + ko) }) })
    return [ns, ps]
  }
  /** A block that is no longer here. It stays, struck, but what was only suggested by the same person goes. "keep" is what is still there of what was in it. */
  const gone = (n: Node, keep?: Node[]): Node[] => {
    const g = sugOf(n), all = (ns: readonly Node[]) => ns.flatMap((c) => gone(c))
    if (own(g?.ins)) return has(n.attrs.id) ? [] : all(inside(n))
    let attrs: Record<string, any> = n.attrs
    const left: Sug = { ...g }
    if (own(left.set)) { attrs = { ...attrs, ...left.set.was, id: attrs.id }; delete left.set }
    left.del ||= go(hand || me)
    attrs = { ...attrs, sug: str(left) }
    const back = (l: Node) => l.type.create(l.attrs, Fragment.fromArray(partsOf(l).flatMap((c) => { const s = said(c); return own(s.ins) ? [] : [own(s.del) ? say(c, { ...s, del: undefined }) : c] })))
    if (n.type === blk) { const k = keep || all(inside(n)); return [blk.create(attrs, [back(n.firstChild!), ...(k.length ? [kidsT.create(null, k)] : [])])] }
    if (n.type === colsT || n.type === tabsT) { const ps = partsOf(n).map((c) => c.type.create(c.attrs, all(partsOf(c)))).filter((c) => c.childCount); return ps.length ? [n.type.create(attrs, ps)] : [] }
    return [n.type.create(attrs, n.type === tableT ? each(n, (r) => each(r, (c) => each(c, back))).content : n.content)]
  }
  /** Puts new insides into a block and keeps its outside. */
  const fill = (n: Node, pos: number, f: { line: (l: Node, pos: number, i: number) => Node; list: (ns: readonly Node[], ps: number[], part: number) => Node[] }): Fragment => {
    if (n.type === blk) { const [ns, ps] = under(n, pos), k = f.list(ns, ps, 0); return Fragment.fromArray([f.line(n.firstChild!, pos + 1, 0), ...(k.length ? [kidsT.create(null, k)] : [])]) }
    if (n.type === colsT || n.type === tabsT) {
      const out: Node[] = []
      n.forEach((c, o, i) => { const ps: number[] = []; c.forEach((_k, ko) => { ps.push(pos + 1 + o + 1 + ko) }); out.push(c.type.create(c.attrs, f.list(partsOf(c), ps, i))) })
      return Fragment.fromArray(out)
    }
    if (n.type === tableT) {
      let i = 0
      const rows: Node[] = []
      n.forEach((r, ro) => { const cells: Node[] = []; r.forEach((c, co) => { const ls: Node[] = []; c.forEach((l, lo) => { ls.push(f.line(l, pos + 1 + ro + 1 + co + 1 + lo, i++)) }); cells.push(c.copy(Fragment.fromArray(ls))) }); rows.push(r.copy(Fragment.fromArray(cells))) })
      return Fragment.fromArray(rows)
    }
    return n.content
  }
  /** Nothing stays empty. An added column goes, as it would once everything is accepted, and anywhere else a new line stands in. */
  const filled = (n: Node, added: boolean): Node[] => {
    if ((n.type !== colsT && n.type !== tabsT) || partsOf(n).every((c) => c.childCount)) return [n]
    if (n.type === colsT && added) { const cs = partsOf(n).filter((c) => c.childCount); return cs.length < 2 ? cs.flatMap(partsOf) : [n.copy(Fragment.fromArray(cs))] }
    return [each(n, (c) => (c.childCount ? c : c.copy(Fragment.from(blk.create({ id: bid(), sug: str({ ins: go(hand || me) }) }, lineT.create())))))]
  }
  /** A block that was not here: new, or moved here from somewhere else. */
  const brought = (n: Node, pos: number): Node[] => {
    const id: string = n.attrs.id, o = id ? old(id) : undefined, g = sugOf(n)
    if (o && own(sugOf(o)?.ins)) return mine(o, n, pos)
    if (g?.del) { const [ns, ps] = under(n, pos); return ns.flatMap((k, i) => brought(k, ps[i])) }
    if (holds(n)) throw new Refused('holds')
    const nid = o || !id ? bid() : id
    if (o) names.set(id, nid)
    const attrs = { ...n.attrs, id: nid, sug: str({ ins: { ...go(hand || me), ...(o ? { from: id } : {}) } }) }
    const c = fill(n, pos, { line: clean, list: (ns, ps) => list([], ns, ps) })
    if (n.type !== blk || !n.childCount) still(nid, pos, n.type === preT ? n.nodeSize : 1); else still(nid, pos, 1)
    return filled(n.type.create(attrs, c), true)
  }
  /** A block this person is only suggesting to add. It can become anything without a word about it. */
  const mine = (a: Node, b: Node, pos: number): Node[] => {
    const attrs = { ...b.attrs, sug: a.attrs.sug }
    still(b.attrs.id, pos, b.type === preT ? b.nodeSize : 1)
    if (a.type !== b.type || (b.type === tableT && !alike(a, b))) {
      const kept = b.type === tableT ? (still(b.attrs.id, pos, b.nodeSize), b.content) : fill(b, pos, { line: clean, list: (ns, ps) => list(inside(a), ns, ps) })
      return [...filled(b.type.create(attrs, kept), true), ...(b.type === blk || b.type === colsT || b.type === tabsT ? [] : inside(a).filter((k) => !own(sugOf(k)?.ins)).flatMap((n) => gone(n)))]
    }
    const was = linesOf(a), last = b.childCount - 1
    const c = fill(b, pos, {
      line: (l, p, i) => line(was[i], l, p, true),
      list: (ns, ps, part) => (b.type === blk ? list(inside(a), ns, ps) : list(partsOf(a).slice(part, part === last ? undefined : part + 1).flatMap(partsOf), ns, ps)),
    })
    return filled(b.type.create(attrs, c), true)
  }
  const linesOf = (n: Node): Node[] => { const o: Node[] = []; if (n.type === blk) o.push(n.firstChild!); else if (n.type === tableT) n.descendants((c) => { if (c.type === lineT) o.push(c); return !c.isTextblock }); return o }
  /** Whether two tables have the same rows, cells and lines. How wide or coloured a cell is cannot be suggested. */
  const alike = (a: Node, b: Node): boolean => {
    if (a.childCount !== b.childCount) return false
    let look = false
    const ok = partsOf(a).every((r, i) => { const s = b.child(i); return r.childCount === s.childCount && partsOf(r).every((c, k) => { const d = s.child(k); if (c.childCount !== d.childCount || c.attrs.colspan !== d.attrs.colspan || c.attrs.rowspan !== d.attrs.rowspan) return false; if (!eq(c.attrs, d.attrs)) look = true; return true }) })
    if (ok && look && !own(sugOf(a)?.ins)) throw new Refused('look')
    return ok
  }
  /** The attributes after a change, remembering what they were. Null when somebody else already waits with a change of them. */
  const attrsOf = (a: Node, b: Node): Record<string, any> | null => {
    const g = sugOf(a) || {}, keys = Object.keys(b.attrs).filter((k) => k !== 'id' && k !== 'sug' && !eq(a.attrs[k], b.attrs[k]))
    if (!keys.length || g.del) return a.attrs
    if (holds(a)) throw new Refused('holds')
    if (a.type === tabsT) throw new Refused('look')
    if (g.set && !own(g.set)) return null
    const first = { ...g.set?.was }
    for (const k of keys) { if (!(k in first)) first[k] = a.attrs[k]; if (eq(first[k], b.attrs[k])) delete first[k] }
    const set = Object.keys(first).length ? { ...(g.set ? { by: g.set.by, at: g.set.at, id: g.set.id } : go(hand || me)), was: first } : undefined
    return { ...b.attrs, id: a.attrs.id, sug: str({ ...g, set }) }
  }
  /** A block that somebody else is only suggesting stays that, also when a command said it about the words instead. */
  const asWas = (a: Node, b: Node): Node => {
    const w = sugOf(a)?.ins
    if (!w || b.type !== blk || sugOf(b)?.ins) return b
    return b.copy(b.content.replaceChild(0, each(b.firstChild!, (n) => { const g = said(n); return g.ins?.id === w.id ? say(n, { del: g.del }) : n })))
  }
  /** One block before and after. */
  const one = (a: Node, c: Node, pos: number): Node[] => {
    const b = asWas(a, c)
    if (a === b || a.eq(b)) { still(a.attrs.id, pos, b.nodeSize); return [a] }
    if (own(sugOf(a)?.ins)) return mine(a, b, pos)
    const swapped = () => [...gone(a), ...brought(b, pos)]
    if (a.type !== b.type || (a.type === preT && !a.content.eq(b.content)) || (a.type === tableT && !alike(a, b)) || (a.type === tabsT && a.childCount !== b.childCount)) return swapped()
    if (a.type === colsT && a.childCount !== b.childCount) return [columns(a, b, pos)]
    if (a.type === colsT || a.type === tabsT) partsOf(a).forEach((c, i) => { if (!eq(c.attrs, b.child(i).attrs)) throw new Refused('look') })
    const attrs = attrsOf(a, b)
    if (!attrs) return swapped()
    still(a.attrs.id, pos, b.type === preT ? b.nodeSize : 1)
    const was = linesOf(a)
    return filled(a.type.create(attrs, fill(b, pos, { line: (l, p, i) => line(was[i], l, p, false), list: (ns, ps, part) => list(a.type === blk ? inside(a) : partsOf(a.child(part)), ns, ps) })), false)
  }
  /** Columns of which some went or came. A column is the same one as long as it still has one of its blocks. */
  const columns = (a: Node, b: Node, pos: number): Node => {
    const out: Node[] = [], at: number[] = []
    b.forEach((_c, o) => { at.push(pos + 1 + o) })
    const spotsOf = (k: number) => { const ps: number[] = []; b.child(k).forEach((_n, o) => { ps.push(at[k] + 1 + o) }); return ps }
    const add = (k: number) => { const c = b.child(k), ns = list([], partsOf(c), spotsOf(k)); if (ns.length) out.push(c.type.create(c.attrs, ns)) }
    let k = 0
    for (const c of partsOf(a)) {
      const ids = new Set(partsOf(c).map((n) => n.attrs.id))
      let m = k
      while (m < b.childCount && !partsOf(b.child(m)).some((n) => ids.has(n.attrs.id))) m++
      if (m === b.childCount) { const ns = partsOf(c).flatMap((n) => gone(n)); if (ns.length) out.push(c.type.create(c.attrs, ns)); continue }
      while (k < m) add(k++)
      out.push(c.type.create(c.attrs, list(partsOf(c), partsOf(b.child(m)), spotsOf(m))))
      k = m + 1
    }
    while (k < b.childCount) add(k++)
    return a.type.create(a.attrs, out)
  }
  /** What was under a line that is gone took its place, and so did the last column of several. Which part of the block that is, and where it starts now. */
  const freed = (c: Node, b: readonly Node[], from: number, to: number): [part: number, at: number] | null => {
    if ((c.type !== colsT && c.type !== blk) || has(c.attrs.id) || own(sugOf(c)?.ins)) return null
    const parts = c.type === blk ? [inside(c)] : partsOf(c).map(partsOf)
    for (const [i, ns] of parts.entries()) for (let k = from; ns.length && k + ns.length <= to; k++) if (ns.every((n, m) => n.attrs.id === b[k + m].attrs.id)) return [i, k]
    return null
  }
  /** A block that was moved and is back beside the place it was struck in: nothing is left to suggest about it. */
  const returned = (x: Node, y: Node): Node | null => {
    const g = sugOf(x), h = sugOf(y)
    const [s, c] = own(g?.del) && own(h?.ins) && h!.ins!.from === x.attrs.id ? [x, y] : own(h?.del) && own(g?.ins) && g!.ins!.from === y.attrs.id ? [y, x] : []
    if (!s || !c) return null
    const page = (n: Node, a: 'yes' | 'no') => resolve(was.copy(Fragment.from(n)), (w) => (own(w) ? a : null)), before = page(s, 'no')
    if (before.childCount !== 1 || !before.eq(page(c, 'yes'))) return null
    // Places in the copy are the same places in the block itself.
    c.descendants((n, p) => { if (n.type === lineT) found.forEach((f, i) => { if (f && 'line' in f && f.line === n) found[i] = { id: s.attrs.id, off: p + 2 + f.off } }); return !n.isTextblock })
    found.forEach((f, i) => { if (f && 'id' in f && f.id === c.attrs.id) found[i] = { id: s.attrs.id, off: f.off } })
    names.set(s.attrs.id, s.attrs.id); names.set(c.attrs.id, s.attrs.id)
    return before.firstChild
  }
  const list = (a: readonly Node[], b: readonly Node[], ps: number[]): Node[] => {
    const out: Node[] = []
    let i = 0, k = 0
    const put = (...ns: Node[]) => { for (const n of ns) { const r = out.length ? returned(out[out.length - 1], n) : null; if (r) out[out.length - 1] = r; else out.push(n) } }
    const upTo = (p: number, q: number) => {
      if (i === p && k === q) return
      if (!hand && !a.slice(i, p).some((n) => has(n.attrs.id)) && !b.slice(k, q).some((n) => old(n.attrs.id))) { const w = near(out[out.length - 1]) || near(b[q]); if (w) go(w) }
      for (; i < p; i++) {
        const f = freed(a[i], b, k, q)
        if (!f) { put(...gone(a[i])); continue }
        while (k < f[1]) { put(...brought(b[k], ps[k])); k++ }
        if (a[i].type === blk) { const ns = inside(a[i]), z = k + ns.length; put(...gone(a[i], list(ns, b.slice(k, z), ps.slice(k, z)))); k = z; continue }
        put(a[i].copy(Fragment.fromArray(partsOf(a[i]).map((c, m) => { if (m !== f[0]) return c.copy(Fragment.fromArray(partsOf(c).flatMap((n) => gone(n)))); const n = c.childCount; k += n; return c.copy(Fragment.fromArray(list(partsOf(c), b.slice(k - n, k), ps.slice(k - n, k)))) }).filter((c) => c.childCount))))
      }
      while (k < q) { put(...brought(b[k], ps[k])); k++ }
    }
    for (const [p, q] of pairs(a, b, weight)) { upTo(p, q); put(...one(a[p], b[q], ps[q])); i++; k++ }
    upTo(a.length, b.length)
    return out
  }

  try {
    const ps: number[] = []
    now.forEach((_n, o) => { ps.push(o) })
    let doc = now.copy(Fragment.fromArray(list(partsOf(was), partsOf(now), ps)))
    if (doc.eq(was)) doc = was
    const at: (number | null)[] = found.map(() => null)
    doc.descendants((n, pos) => {
      found.forEach((f, i) => { if (!f || at[i] != null) return; if ('line' in f ? f.line === n : n.type.spec.group === 'block' && n.attrs.id === f.id) at[i] = pos + ('line' in f ? 1 : 0) + f.off })
      return !n.isTextblock
    })
    return { doc, at, names }
  } catch (e) { if (e instanceof Refused) return e.why; throw e }
}

/* ---------- people who may only suggest ---------- */
/** Whether a change is nothing but somebody's own suggestions: with those turned down, the page is the same before and after. */
export function onlySuggests(was: Node, now: Node, by: string): boolean {
  const own = (w?: Who) => w?.by === by
  // Turning them down would bring back what is agreed, but until then it must not be hidden inside something new either.
  const odd = (d: Node) => {
    const o = new Set<string>()
    const walk = (n: Node, within: boolean) => {
      const g = n.type.spec.group === 'block' ? sugOf(n) : null, added = own(g?.ins)
      if (n.type.spec.group === 'block' && ((within && !g?.ins) || (added && holds(n)))) o.add(n.attrs.id)
      if (!n.isTextblock) n.forEach((c) => walk(c, within || added))
    }
    walk(d, false)
    return o
  }
  const had = odd(was)
  if ([...odd(now)].some((id) => !had.has(id))) return false
  /** Two lists under one block are one list. */
  const joined = (n: Node): Node => { if (n.isTextblock || n.isLeaf) return n; const c = each(n, joined); return c.type === blk && c.childCount > 2 ? c.copy(Fragment.fromArray([c.firstChild!, kidsT.create(null, inside(c))])) : c }
  const back = (d: Node) => joined(resolve(d, (w) => (own(w) ? 'no' : null)))
  const a = back(was), b = back(now)
  if (a.eq(b)) return true
  // What others put inside a block of one's own goes where that block goes, as long as it is still there and the same.
  const theirs = new Set<string>()
  const look = (n: Node, within: boolean): void => {
    const g = n.type.spec.group === 'block' ? sugOf(n) : null
    if (within && g?.ins && !own(g.ins)) { theirs.add(n.attrs.id); return }
    if (!n.isTextblock) n.forEach((c) => look(c, within || own(g?.ins)))
  }
  look(was, false)
  if (!theirs.size) return false
  const without = (d: Node): [Node, Map<string, Node>] => {
    const out = new Map<string, Node>()
    const walk = (n: Node): Node | null => {
      if (theirs.has(n.attrs.id)) { out.set(n.attrs.id, n); return null }
      if (n.isTextblock || n.isLeaf) return n
      const c = partsOf(n).map(walk).filter((x) => !!x)
      return c.length ? n.copy(Fragment.fromArray(c)) : null
    }
    return [d.copy(Fragment.fromArray(partsOf(d).map(walk).filter((x) => !!x))), out]
  }
  const [x, before] = without(a), [y, after] = without(b)
  return x.eq(y) && [...before].every(([id, n]) => after.get(id)?.eq(n))
}

/* ---------- a page that is written again ---------- */
/**
 * A page that a program has written again, knowing only what was agreed, together with what still waits on it.
 * Suggestions stay with the words and blocks that are as they were. One about something that has changed since is gone.
 */
export function onto(was: Node, now: Node): Node {
  if (resolve(was, () => 'no').eq(now)) return was
  const { line: plain, block } = answering(() => 'no'), here = byName(now)
  const old = new Map<string, { n: Node; said: Node }>(), behind = new Map<string, Node[]>(), adds = new Set<string>(), lost = new Set<string>()
  was.descendants((n) => { const g = n.isText || n.type.isInline || n.type.spec.group === 'block' ? said(n) : {}; if (g.ins) adds.add(tag(g.ins)) })
  /** Blocks that are there already, and behind which of them, or at the start of what, those stand that are only suggested. */
  const gather = (ns: readonly Node[], at: string): string => {
    for (const n of ns) {
      const id: string = n.attrs.id, r = block(n), own = r.length === 1 && r[0].type === n.type && r[0].attrs.id === id
      if (!r.length) { behind.set(at, [...(behind.get(at) || []), n]); continue }
      if (own) old.set(id, { n, said: r[0] })
      if (n.type === blk) { const x = gather(inside(n), own ? id + '>0' : at); if (!own) at = x } else if (n.type === colsT || n.type === tabsT) n.forEach((c, _o, i) => { const x = gather(partsOf(c), own ? `${id}>${i}` : at); if (!own) at = x })
      if (own && here.has(id)) at = id
    }
    return at
  }
  gather(partsOf(was), '')
  const asIt = (id: string, x = here.get(id), o = old.get(id)) => !!o && !!x && x.type === o.said.type && eq(o.said.attrs, x.attrs) && (x.type === blk ? o.said.firstChild!.eq(x.firstChild!) : x.type === colsT || x.type === tabsT || o.said.content.eq(x.content))
  const gone = (w?: Who) => { if (w && adds.has(tag(w))) lost.add(tag(w)) }
  for (const [id, { n }] of old) if (!asIt(id)) gone(sugOf(n)?.del)
  for (const n of [...behind.values()].flat()) { const look = (x: Node): void => { const g = x.type.spec.group === 'block' ? sugOf(x)?.ins : null; if (g?.from && !asIt(g.from)) lost.add(tag(g)); if (!x.isTextblock) x.forEach(look) }; look(n) }
  const line = (a: Node, b: Node): Node => {
    const l = plain(a)
    if (l.eq(b)) return a
    const all = toks(a), x = toks(l), y = toks(b), out: Node[] = []
    // A letter whose signs somebody wrote between cannot be found again.
    if (!eq(all.filter((t) => !said(t.n).ins).map((t) => t.s), x.map((t) => t.s))) return b
    let s = 0, e = 0, at = 0, i = 0
    while (s < x.length && s < y.length && same(x[s], y[s])) s++
    while (e < x.length - s && e < y.length - s && same(x[x.length - 1 - e], y[y.length - 1 - e])) e++
    const upTo = (to: number, f: (t: Tok) => void) => { for (; at < all.length && (i < to || said(all[at].n).ins); at++) { f(all[at]); if (!said(all[at].n).ins) i++ } }
    for (const [from, to, k, m] of hunks(x.slice(s, x.length - e), y.slice(s, y.length - e))) {
      upTo(s + from, (t) => out.push(nodeOf(t)))
      out.push(...y.slice(s + k, s + m).map(nodeOf))
      for (; i < s + to; at++) { const g = said(all[at].n); gone(g.del); if (!g.ins) i++ }
    }
    upTo(x.length, (t) => out.push(nodeOf(t)))
    return b.copy(Fragment.fromArray(out))
  }
  const again = (n: Node): Node => {
    const id: string = n.attrs.id, o = old.get(id), like = o?.n.type === n.type ? o!.n : null, attrs = like && asIt(id, n) ? like.attrs : n.attrs
    if (n.type === blk) { const k = build(inside(n), id + '>0'); return blk.create(attrs, [like ? line(like.firstChild!, n.firstChild!) : n.firstChild!, ...(k.length ? [kidsT.create(null, k)] : [])]) }
    if (n.type === colsT || n.type === tabsT) return n.type.create(attrs, partsOf(n).map((c, i) => c.copy(Fragment.fromArray(build(partsOf(c), `${id}>${i}`)))))
    const rows = like && n.type === tableT && like.childCount === n.childCount ? partsOf(like) : null
    return n.type.create(attrs, !rows ? n.content : partsOf(n).map((r, y) => r.copy(Fragment.fromArray(partsOf(r).map((c, x) => { const w = rows[y].maybeChild(x); return w && rows[y].childCount === r.childCount && w.childCount === c.childCount ? c.copy(Fragment.fromArray(partsOf(c).map((l, i) => line(w.child(i), l)))) : c })))))
  }
  const build = (ns: readonly Node[], at: string): Node[] => [...(behind.get(at) || []), ...ns.flatMap((n) => [again(n), ...(behind.get(n.attrs.id) || [])])]
  const both = now.copy(Fragment.fromArray(build(partsOf(now), '')))
  return lost.size ? resolve(both, (w) => (lost.has(tag(w)) ? 'no' : null)) : both
}

/* ---------- the list of suggestions ---------- */
/** "swap" puts words in the place of others, "style" only changes how they look, "lines" only where lines begin, and "turn" what a block is. */
export type Change = 'add' | 'cut' | 'swap' | 'style' | 'lines' | 'turn' | 'move'
export interface Item extends Who {
  kind: Change
  /** The words that go and the words that come. */
  was: string
  now: string
  /** Every block it touches, in the order of the page, and what the first one is. */
  blocks: string[]
  block: string
  what: string
  /** What a changed block was and is. */
  set?: { was: Record<string, any>; now: Record<string, any> }
  /** For a change of style: the marks that words get, and those they lose. */
  style?: { on: string[]; off: string[] }
}
export function listSugs(d: Node): Item[] {
  const all = new Map<string, Item & { ins: number; del: number; from: number; last: Record<'was' | 'now', { block: string; end: number } | undefined>; marks: Record<'was' | 'now', Map<string, Mark>> }>()
  const of = (w: Who, n: Node) => {
    const k = tag(w)
    let i = all.get(k)
    if (!i) all.set(k, (i = { by: w.by, at: w.at, id: w.id, kind: 'add', was: '', now: '', blocks: [], block: n.attrs.id, what: n.type.name, ins: 0, del: 0, from: 0, last: { was: undefined, now: undefined }, marks: { was: new Map(), now: new Map() } }))
    if (!i.blocks.includes(n.attrs.id)) i.blocks.push(n.attrs.id)
    return i
  }
  type I = ReturnType<typeof of>
  /** Words of one line follow each other, with a sign for what lies between them, and lines stand under each other. */
  const write = (i: I, k: 'was' | 'now', t: string, block: string, from: number, end: number) => {
    const l = i.last[k]
    if (t) i[k] += (!i[k] ? '' : l?.block !== block ? '\n' : l.end === from ? '' : ' \u2026 ') + t
    i.last[k] = { block, end }
  }
  const text = (n: Node): string => (n.isText ? n.text! : n.type.name === 'br' ? ' ' : [n.attrs.text, n.attrs.tex, n.attrs.name, n.attrs.title, n.attrs.label, n.attrs.url].find(Boolean) || partsOf(n).map(text).join(n.type === lineT ? '' : ' ').trim())
  const line = (l: Node, b: Node, pos: number) => l.forEach((n, o) => {
    const g = said(n)
    const looks = (i: I, k: 'was' | 'now') => { for (const m of n.marks) if (![insM, delM, cmM].includes(m.type)) i.marks[k].set(m.type.name, m) }
    if (g.ins) { const i = of(g.ins, b); i.ins++; looks(i, 'now'); write(i, 'now', text(n), b.attrs.id, pos + o, pos + o + n.nodeSize) }
    if (g.del) { const i = of(g.del, b); i.del++; looks(i, 'was'); write(i, 'was', text(n), b.attrs.id, pos + o, pos + o + n.nodeSize) }
  })
  d.descendants((n, pos) => {
    if (!waits(n)) return false
    if (n.type.spec.group !== 'block') return !n.isTextblock
    const g = sugOf(n), id: string = n.attrs.id
    const words = (skip: 'ins' | 'del') => (n.type === blk ? partsOf(n.firstChild!).filter((c) => !said(c)[skip]).map(text).join('') : n.type === colsT || n.type === tabsT ? '' : text(n))
    if (g?.ins) { const i = of(g.ins, n); i.ins++; if (g.ins.from) i.from++; write(i, 'now', words('del'), id, pos, pos) }
    if (g?.del) { const i = of(g.del, n); i.del++; write(i, 'was', words('ins'), id, pos, pos) }
    if (g?.set) { const i = of(g.set, n), was = g.set.was; if (!i.set) { i.set = { was, now: Object.fromEntries(Object.keys(was).map((k) => [k, n.attrs[k]])) }; if (!i.was && !i.now) i.was = i.now = words('ins') } }
    if (n.type === blk) line(n.firstChild!, n, pos + 2)
    else if (n.type === tableT) n.descendants((l, p) => { if (l.type === lineT) line(l, n, pos + 1 + p + 1); return !l.isTextblock })
    return n.type !== tableT && !n.isTextblock
  })
  return [...all.values()].map(({ ins, del, from, last: _l, marks: m, ...i }) => {
    const alike = i.was.replace(/\s/g, '') === i.now.replace(/\s/g, '')
    i.kind = from && from >= ins ? 'move' : ins && del ? (alike ? (i.blocks.length > 1 ? 'lines' : 'style') : 'swap') : ins ? 'add' : del ? 'cut' : 'turn'
    if (i.kind === 'style') i.style = { on: [...m.now].filter(([k, x]) => !m.was.get(k)?.eq(x)).map(([k]) => k), off: [...m.was.keys()].filter((k) => !m.now.has(k)) }
    return i
  })
}
