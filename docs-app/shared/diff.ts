// What changed between two versions of a page, as one page: added words marked "ins", removed words marked "del".
import type { J } from './schema.ts'

export interface Diff { doc: J; ins: string[]; del: string[]; words: { ins: number; del: number } }

/** Longest common run of two lists, as pairs of positions. */
function common<T>(a: T[], b: T[], same: (x: T, y: T) => boolean): [number, number][] {
  let s = 0, e = 0
  const out: [number, number][] = [], end: [number, number][] = []
  while (s < a.length && s < b.length && same(a[s], b[s])) { out.push([s, s]); s++ }
  while (e < a.length - s && e < b.length - s && same(a[a.length - 1 - e], b[b.length - 1 - e])) { end.unshift([a.length - 1 - e, b.length - 1 - e]); e++ }
  const n = a.length - s - e, m = b.length - s - e
  if (n && m && n * m <= 6e6) {
    const w = m + 1, t = new Uint16Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i * w + j] = same(a[s + i], b[s + j]) ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1])
    for (let i = 0, j = 0; i < n && j < m;) if (same(a[s + i], b[s + j])) { out.push([s + i, s + j]); i++; j++ } else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++; else j++
  }
  return [...out, ...end]
}

/* ---------- words ---------- */
interface Tok { k: string; n: J }
const WORD = /[\p{L}\p{N}\p{M}_]+|\s+|[^\p{L}\p{N}\p{M}_\s]/gu
const toks = (c: J[] = []): Tok[] => c.flatMap((n): Tok[] => (n.type === 'text' ? [...(n.text!.match(WORD) || [])].map((w) => ({ k: w, n: { ...n, text: w } })) : [{ k: n.type + JSON.stringify(n.type === 'mention' ? { ...n.attrs, text: '', uid: null } : n.attrs || {}), n }]))
const mark = (n: J, m: 'ins' | 'del'): J => ({ ...n, marks: [...(n.marks || []).filter((x) => x.type !== 'ins' && x.type !== 'del'), { type: m, attrs: { by: null, at: 0, id: null } }] })
function glue(l: J[]): J[] {
  const out: J[] = []
  for (const n of l) { const p = out[out.length - 1]; if (p?.type === 'text' && n.type === 'text' && JSON.stringify(p.marks || []) === JSON.stringify(n.marks || [])) out[out.length - 1] = { ...p, text: p.text! + n.text }; else out.push(n) }
  return out
}
const isWord = (t: Tok) => /[\p{L}\p{N}]/u.test(t.k)

export function diffDocs(was: J, now: J): Diff {
  const d: Diff = { doc: now, ins: [], del: [], words: { ins: 0, del: 0 } }
  const line = (a: J[] = [], b: J[] = []): J[] => {
    const x = toks(a), y = toks(b)
    const keep = common(x, y, (p, q) => p.k === q.k)
    // When hardly anything is left of the old sentence, showing it whole reads better than scattered words.
    const kept = keep.filter(([i]) => isWord(x[i])).length, most = Math.min(x.filter(isWord).length, y.filter(isWord).length)
    const pairs = most > 3 && kept < most * 0.25 ? [] : keep
    const out: J[] = []
    let i = 0, j = 0
    const upTo = (p: number, q: number) => {
      for (; i < p; i++) { out.push(mark(x[i].n, 'del')); if (isWord(x[i])) d.words.del++ }
      for (; j < q; j++) { out.push(mark(y[j].n, 'ins')); if (isWord(y[j])) d.words.ins++ }
    }
    for (const [p, q] of pairs) { upTo(p, q); out.push(y[q].n); i++; j++ }
    upTo(x.length, y.length)
    return glue(out)
  }
  /** Marks everything in a block that is only in one of the versions. */
  const whole = (n: J, m: 'ins' | 'del'): J => {
    if (n.type === 'line' || n.type === 'pre') { if (m === 'ins') d.words.ins += toks(n.content).filter(isWord).length; else d.words.del += toks(n.content).filter(isWord).length; return n.type === 'pre' ? n : { ...n, content: (n.content || []).map((x) => mark(x, m)) } }
    return n.content ? { ...n, content: n.content.map((x) => whole(x, m)) } : n
  }
  const only = (n: J, m: 'ins' | 'del'): J => { if (n.attrs?.id) d[m].push(n.attrs.id); return whole(n, m) }
  const same = (a: J, b: J) => a.type === b.type && (a.attrs?.id ? a.attrs.id === b.attrs?.id : true)
  const list = (a: J[] = [], b: J[] = []): J[] => {
    const out: J[] = []
    let i = 0, j = 0
    const upTo = (p: number, q: number) => { for (; i < p; i++) out.push(only(a[i], 'del')); for (; j < q; j++) out.push(only(b[j], 'ins')) }
    for (const [p, q] of common(a, b, same)) { upTo(p, q); out.push(one(a[p], b[q])); i++; j++ }
    upTo(a.length, b.length)
    return out
  }
  const one = (a: J, b: J): J => {
    if (JSON.stringify(a) === JSON.stringify(b)) return b
    if (b.type === 'line') return { ...b, content: line(a.content, b.content) }
    if (b.type === 'pre' || !b.content) { if (JSON.stringify({ ...a.attrs, id: 0 }) !== JSON.stringify({ ...b.attrs, id: 0 }) || JSON.stringify(a.content) !== JSON.stringify(b.content)) d.ins.push(b.attrs?.id); return b }
    if (b.type === 'blk') {
      const kids = (n: J) => n.content?.find((x) => x.type === 'kids')?.content || []
      const l = one(a.content![0], b.content![0]), k = list(kids(a), kids(b))
      return { ...b, content: [l, ...(k.length ? [{ type: 'kids', content: k }] : [])] }
    }
    // Table rows and cells have no ids of their own, so they are compared by their words.
    if (b.type === 'table' || b.type === 'table_row') {
      const text = (n: J): string => (n.text || '') + (n.content || []).map(text).join('\u0001')
      const x = a.content || [], y = b.content!
      if (b.type === 'table_row' && x.length === y.length) return { ...b, content: y.map((c, i) => one(x[i], c)) }
      if (b.type === 'table_row') return b
      const out: J[] = []
      let i = 0, j = 0
      const upTo = (p: number, q: number) => { for (; i < p && j < q; i++, j++) out.push(one(x[i], y[j])); for (; j < q; j++) out.push(whole(y[j], 'ins')); if (i < p && x[i].content?.length === y[0]?.content?.length) for (; i < p; i++) out.push(whole(x[i], 'del')); i = p }
      for (const [p, q] of common(x, y, (r, s) => text(r) === text(s))) { upTo(p, q); out.push(y[q]); i++; j++ }
      upTo(x.length, y.length)
      return { ...b, content: out }
    }
    return { ...b, content: b.type === 'cols' || b.type === 'tabs' ? pairUp(a.content || [], b.content) : list(a.content, b.content) }
  }
  const pairUp = (a: J[], b: J[]) => b.map((c, i) => (a[i] ? { ...c, content: list(a[i].content, c.content) } : whole(c, 'ins')))
  d.doc = { ...now, content: list(was.content, now.content) }
  return d
}
