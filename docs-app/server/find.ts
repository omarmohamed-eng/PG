// Finding pages by their words, in the order in which they are likely meant.
import { fold } from '../shared/engine.ts'
import { fits, slips, stem, wordsOf } from '../shared/seek.ts'
import { all, get, sql } from './db.ts'
import { can, levelFor } from './access.ts'
import { chain, inTrash, isRow, pages, spaces, type PRec } from './store.ts'
import { lite } from './pages.ts'

const quoted = (w: string, open: boolean) => `"${w}"${open ? '*' : ''}`
/** A word as it was typed, or without its article. A very short rest counts only as a whole word, or "الحج" would bring everything that begins with those two letters. */
const either = (w: string) => { const s = stem(w); return s === w ? quoted(w, true) : `(${quoted(w, true)} OR ${quoted(s, s.length > 2)})` }

let vocab = false
/** Words that stand in some page and look like this one, the closest first. */
function nearWords(word: string): string[] {
  const w = stem(word), max = /\p{N}/u.test(w) || w.length < 4 ? 0 : w.length < 8 ? 1 : 2
  if (!max) return []
  if (!vocab) { sql.exec("CREATE VIRTUAL TABLE IF NOT EXISTS temp.vocab USING fts5vocab('main','fts','row')"); vocab = true }
  const l: [number, number, string][] = []
  // Only words that begin with its first letter, or with its second when the first is too much or the two are swapped: reading all words would hold everybody up.
  for (const c of new Set([w[0], w[1]])) for (const r of all('SELECT term,doc FROM temp.vocab WHERE term>=? AND term<? AND length(term) BETWEEN ? AND ?', c, String.fromCharCode(c.charCodeAt(0) + 1), w.length - max, w.length + 6)) { const n = slips(w, r.term, true, max); if (n <= max) l.push([n, r.doc, r.term]) }
  return l.sort((a, b) => a[0] - b[0] || b[1] - a[1]).slice(0, 8).map((x) => x[2])
}

/** "plain" is for small lists to pick from: no words around the match, and only what fits exactly. */
export interface Look { titles?: boolean; plain?: boolean; kind?: string; by?: string[]; in?: string; since?: number; on?: string; sort?: string; n?: number }
export function search(uid: string | null, ws: string, q: string, o: Look = {}): any[] {
  const words = wordsOf(fold(q)).slice(0, 12), now = Date.now()
  const keep = (id: string) => {
    const p = pages.get(id)
    if (!p || p.ws !== ws || p.tpl || p.kind === 'sync' || inTrash(id)) return null
    if (o.kind === 'page' && p.kind !== 'page') return null
    if (o.kind === 'db' && p.kind !== 'db') return null
    if (o.by?.length && !o.by.includes(p.cb!)) return null
    if (o.in && !chain(id).some((x) => x.id === o.in || x.space === o.in)) return null
    if (o.since && (o.on === 'created' ? p.ct : p.et) < now - o.since * 864e5) return null
    return can(levelFor(uid, id, { link: false }), 'view') ? p : null
  }
  if (!words.length) {
    const res: any[] = []
    for (const p of [...pages.values()].filter((p) => p.ws === ws && !isRow(p)).sort((a, b) => b.et - a.et)) { if (keep(p.id)) res.push({ ...lite(p), et: p.et, crumbs: crumbs(p.id) }); if (res.length >= 20) break }
    return res
  }
  const fq = fold(q).trim(), bq = words.map(stem).join(' '), seen = new Map<string, number>()
  if (uid) for (const r of all('SELECT page,at FROM recents WHERE user=?', uid)) seen.set(r.page, r.at)
  const like = (t: string, x: string) => (t === x ? 60 : t.startsWith(x) ? 30 : t.includes(x) ? 15 : 0)
  const look = (match: string) => {
    const l: { p: PRec; s: number }[] = []
    for (const h of all('SELECT id,bm25(fts,0,12,1) r FROM fts WHERE fts MATCH ? ORDER BY r LIMIT 1500', o.titles ? `title:(${match})` : match)) {
      const p = keep(h.id)
      if (!p) continue
      const t = fold(p.title)
      let s = -h.r + Math.max(like(t, fq), 0.9 * like(wordsOf(t).map(stem).join(' '), bq))
      s += Math.max(0, 6 - (now - p.et) / 864e5 / 10)
      if (seen.has(p.id)) s += Math.max(1, 8 - (now - seen.get(p.id)!) / 864e5 / 4)
      if (isRow(p)) s -= 2
      l.push({ p, s })
    }
    return l
  }
  let l = look(words.map(either).join(' AND ')), near = false, marks = words
  if (!l.length && !o.plain) {
    // A word that stands nowhere is taken for a slip of the finger. What then has every word comes first, and otherwise what has most of them.
    // Only pages that this person may open count here, or the answer would give away what the others say.
    const known = words.map((w) => (all('SELECT id FROM fts WHERE fts MATCH ? LIMIT 1500', either(w)).some((h) => keep(h.id)) ? [w] : nearWords(w))).filter((x) => x.length)
    const any = known.map((x) => (x.length > 1 || !words.includes(x[0]) ? `(${x.map((y) => quoted(y, false)).join(' OR ')})` : either(x[0])))
    if (known.length === words.length && words.length > 1) l = look(any.join(' AND '))
    if (!l.length && any.length) { l = look(any.join(' OR ')); const top = Math.max(...l.map((x) => x.s)); l = l.filter((x) => x.s >= top / 3) }
    near = true; marks = known.flat()
  }
  const sort = o.sort || 'best'
  l.sort((a, b) => (sort === 'edited' ? b.p.et - a.p.et : sort === 'created' ? b.p.ct - a.p.ct : b.s - a.s))
  return l.slice(0, near ? Math.min(8, o.n || 8) : o.n || 40).map(({ p }) => ({ ...lite(p), et: p.et, eb: p.eb, crumbs: crumbs(p.id), snip: o.plain ? undefined : snippet(get('SELECT txt FROM docs WHERE id=?', p.id)?.txt || '', marks), ...(near ? { near } : {}) }))
}
const crumbs = (id: string) => { const c = chain(id), r = c[c.length - 1], s = r.space ? spaces.get(r.space)?.name : ''; return [...(s ? [s] : []), ...c.slice(1).reverse().map((x) => x.title)].slice(-4) }

/** A few words around the first match, with the matches marked by \u0001 and \u0002. */
export function snippet(txt: string, words: string[]): string {
  if (!txt) return ''
  const marks: [number, number][] = []
  let first = -1
  for (const m of txt.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
    const f = fold(m[0])
    if (words.some((w) => fits(f, w))) { if (first < 0) first = m.index; if (m.index < first + 200) marks.push([m.index, m.index + m[0].length]); else break } else if (first >= 0 && m.index > first + 200) break
  }
  const a = first < 0 ? 0 : Math.max(0, first - 50), b = Math.min(txt.length, a + 180)
  let out = '', at = a
  for (const [s, e] of marks) if (s >= a && e <= b) { out += txt.slice(at, s) + '\u0001' + txt.slice(s, e) + '\u0002'; at = e }
  return ((a ? '…' : '') + out + txt.slice(at, b) + (b < txt.length ? '…' : '')).replace(/\s+/g, ' ')
}
