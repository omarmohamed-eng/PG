// A page's body as text for other programs and AI, and back. Text goes out as Markdown with a few small tags, and
// comes back into the same blocks: what was not touched keeps its id, its comments and everything text cannot say.
import { bid, cleanDoc, schema, walkDoc, type J } from '../../shared/schema.ts'
import { agreed, onto, waiting } from '../../shared/suggest.ts'
import { mdParts, type MdPart, type RenderO } from '../../shared/render.ts'
import { mdHtml } from '../../shared/md.ts'
import { blocksOf } from '../../shared/html2blocks.ts'
import { treeOf } from '../import/html.ts'
import { can, levelFor } from '../access.ts'
import { get } from '../db.ts'
import { pages, roles, someone, users } from '../store.ts'
import { agreedDoc, readDoc, snap, writeDoc } from '../docs.ts'
import { fileIn, fileOut, find, personIn, say, titleOf, urlOf, type Api } from './shape.ts'

const MAX = 400_000
const sees = (c: Api, id: string) => can(levelFor(c.uid, id, { link: true }), 'view')

/* ---------- out ---------- */
function outO(c: Api): RenderO {
  return {
    rich: true,
    page: (id) => { const p = pages.get(id); return !p || p.ws !== c.ws ? null : { title: sees(c, id) ? titleOf(p) : 'No access', href: urlOf(c, id) } },
    file: (src) => fileOut(c, src),
    user: (id, text) => someone(id)?.name || text,
    date: (d) => (d?.s ? d.s + (d.e ? ' → ' + d.e : '') : ''),
    sync: (id) => (pages.has(id) && sees(c, id) ? agreedDoc(id) : null),
  }
}
export const partsOf = (c: Api, bs: J[]): MdPart[] => mdParts(bs, outO(c))
export const joined = (ps: MdPart[]) => ps.map((p) => p.sep + p.s).join('')
/** The page's text, cut into pieces when it is long. */
export function pageText(c: Api, id: string, from = 0, max = 60_000): { text: string; next?: number; length: number } {
  const all = joined(partsOf(c, agreedDoc(id).content || [])).trim()
  if (all.length <= max && !from) return { text: all, length: all.length }
  let to = Math.min(all.length, from + max)
  // Between two blocks rather than in the middle of a word.
  if (to < all.length) { const at = all.lastIndexOf('\n\n', to); if (at > from + max / 2) to = at }
  return { text: all.slice(from, to), length: all.length, ...(to < all.length ? { next: to } : {}) }
}

/* ---------- in ---------- */
export function readBlocks(c: Api, md: string, page: string | null, held: Map<string, J> = new Map()): J[] {
  if (typeof md !== 'string') return say('need_text', 'Page content is Markdown text.')
  if (md.length > MAX) return say('too_long', `Content can be up to ${MAX.toLocaleString('en')} characters in one call. Send the rest with "append".`)
  const nodes = treeOf(mdHtml(md.replace(/\r\n?/g, '\n'), { html: true, breaks: true, rich: true })).kids
  const own = (href: string) => { const m = /^(https?:\/\/[^/]+)?\/p\/([\w-]{6,40})(?:[?#].*)?$/.exec(href.trim()); return m && (!m[1] || m[1] === c.origin) ? m[2] : null }
  return cleanDoc(blocksOf(nodes, {
    rich: true,
    page: (href) => { const id = own(href), p = id ? pages.get(id) : null; return p && p.ws === c.ws ? { id: p.id, title: sees(c, p.id) ? p.title : '', kind: p.kind === 'db' ? 'db' : 'page', child: !!page && p.parent === page } : null },
    file: (src) => { const u = fileIn(c, src), id = /^\/f\/([\w-]+)\//.exec(u)?.[1]; if (!id) return null; const f = get('SELECT name,size,mime FROM files WHERE id=?', id); return f ? { url: u, name: f.name, size: f.size, mime: f.mime } : { url: u, name: u.split('/').pop()! } },
    user: (x) => { if (users.has(x) && roles.get(c.ws)?.has(x)) return x; try { return personIn(c, x) } catch { return null } },
    hold: (id) => held.get(id) || null,
  })).content!.filter((b, i, all) => all.length === 1 || !(i === all.length - 1 && blank(b) && !md.trim().endsWith('<br>')))
}
const blank = (b: J) => b.type === 'blk' && b.attrs!.t === 'p' && !b.content?.[0]?.content?.length && !b.content?.[1]

/* ---------- keeping what did not change ---------- */
/** A block without its ids and comment marks, to tell whether two are the same to a reader. */
function sig(b: J): string {
  const bare = (x: J): any => {
    const { id: _i, uid: _u, ...at } = x.attrs || {}
    const a = Object.entries(at).filter(([k, v]) => v != null && v !== '' && v !== false && !(/span$/.test(k) && v === 1) && !(x.type === 'mention' && k === 'text') && k !== 'tog')
    const ms = (x.marks || []).filter((m) => m.type !== 'cm').map((m) => m.type + JSON.stringify(m.attrs || {})).sort()
    return [x.type, a.sort((p, q) => (p[0] < q[0] ? -1 : 1)), x.text || '', ms, merged(x.content || []).map(bare)]
  }
  return JSON.stringify(bare(b))
}
/** Text that only a comment mark had cut in two reads as one piece. */
function merged(xs: J[]): J[] {
  const out: J[] = []
  const key = (x: J) => JSON.stringify((x.marks || []).filter((m) => m.type !== 'cm'))
  for (const x of xs) { const l = out[out.length - 1]; if (x.type === 'text' && l?.type === 'text' && key(l) === key(x)) out[out.length - 1] = { ...l, text: l.text! + x.text! }; else out.push(x) }
  return out
}
const same = (a: J, b: J) => a.type === b.type && a.attrs?.t === b.attrs?.t
const lineOf = (b: J) => b.content?.find((x) => x.type === 'line')
const under = (b: J): J[] => b.content?.find((x) => x.type === 'kids')?.content || []
/** The new blocks, with everything that can be carried over from the old ones. */
export function pair(old: J[], now: J[]): J[] {
  const a = old.map(sig), b = now.map(sig)
  let s = 0
  while (s < a.length && s < b.length && a[s] === b[s]) s++
  let e = 0
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++
  const n = a.length - s - e, m = b.length - s - e
  const out: J[] = old.slice(0, s)
  // The longest run of blocks that stayed, in order; the rest are matched by kind in the gaps.
  const L = n * m <= 4e6 ? Array.from({ length: n + 1 }, () => new Uint32Array(m + 1)) : null
  if (L) for (let i = n - 1; i >= 0; i--) for (let k = m - 1; k >= 0; k--) L[i][k] = a[s + i] === b[s + k] ? L[i + 1][k + 1] + 1 : Math.max(L[i + 1][k], L[i][k + 1])
  let i = 0, k = 0, gapO: J[] = [], gapN: J[] = []
  const close = () => {
    let at = 0
    for (const x of gapN) { const f = gapO.findIndex((o, q) => q >= at && same(o, x)); if (f >= 0) { out.push(merge(gapO[f], x)); at = f + 1 } else out.push(x) }
    gapO = []; gapN = []
  }
  while (i < n || k < m) {
    if (L && i < n && k < m && a[s + i] === b[s + k]) { close(); out.push(old[s + i]); i++; k++ } else if (k >= m || (i < n && (!L || L[i + 1][k] >= L[i][k + 1]))) gapO.push(old[s + i++]); else gapN.push(now[s + k++])
  }
  close()
  return [...out, ...old.slice(old.length - e)]
}
/** What each kind of block holds that its text does not show. */
const QUIET: Record<string, string[]> = { pre: ['cap', 'wrap', 'view'], table: ['fit'], media: ['size', 'mime', 'name', 'cap', 'w', 'al', 'alt'], tabs: ['k', 'meta'] }
function merge(was: J, now: J): J {
  const at: Record<string, any> = { ...now.attrs, id: was.attrs?.id || now.attrs?.id }
  for (const k of QUIET[now.type] || []) if ((at[k] == null || at[k] === '' || at[k] === 0) && was.attrs?.[k] != null) at[k] = was.attrs[k]
  if (now.type === 'blk') {
    const kids = under(now)
    return { ...now, attrs: at, content: [{ type: 'line', content: carry(lineOf(was)?.content || [], lineOf(now)?.content || []) }, ...(kids.length ? [{ type: 'kids', content: pair(under(was), kids) }] : [])] }
  }
  if (now.type === 'cols' || now.type === 'tabs') return { ...now, attrs: at, content: now.content!.map((x, i) => { const o = was.content?.[i]; return o ? { ...x, attrs: { ...o.attrs, ...x.attrs }, content: pair(o.content || [], x.content || []) } : x }) }
  if (now.type === 'table') {
    const w = was.content?.[0]?.content || []
    return { ...now, attrs: at, content: now.content!.map((r, y) => ({ ...r, content: r.content!.map((x, k) => { const o = was.content?.[y]?.content?.[k]; return { ...x, attrs: { ...x.attrs, colwidth: w[k]?.attrs?.colwidth ?? null, ...(o?.attrs?.al ? { al: o.attrs.al } : {}) }, content: x.content!.map((l, q) => ({ ...l, content: carry(o?.content?.[q]?.content || [], l.content || []) })) } }) })) }
  }
  return { ...now, attrs: at }
}
/** Comments stay on the words they were made on, and a person mentioned before is not told again. */
export function carry(was: J[], now: J[]): J[] {
  const free = was.filter((x) => x.type === 'mention')
  const out = now.map((x) => {
    if (x.type !== 'mention') return x
    const i = free.findIndex((o) => o.attrs!.k === x.attrs!.k && o.attrs!.id === x.attrs!.id && (x.attrs!.k !== 'date' || o.attrs!.d?.s === x.attrs!.d?.s))
    return i < 0 ? x : { ...x, attrs: { ...x.attrs, uid: free.splice(i, 1)[0].attrs!.uid || x.attrs!.uid } }
  })
  const flat = (xs: J[]) => xs.map((x) => (x.type === 'text' ? x.text! : '\ufffc')).join('')
  const cms: { from: number; to: number; id: string }[] = []
  let at = 0
  for (const x of was) { const n = x.type === 'text' ? x.text!.length : 1; for (const m of x.marks || []) if (m.type === 'cm') { const l = cms.find((q) => q.id === m.attrs!.id && q.to === at); if (l) l.to = at + n; else cms.push({ from: at, to: at + n, id: m.attrs!.id }) } at += n }
  if (!cms.length) return out
  const a = flat(was), b = flat(out)
  let p = 0
  while (p < a.length && p < b.length && a[p] === b[p]) p++
  let s = 0
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  const to = (x: number, end: boolean) => (x <= p ? x : x >= a.length - s ? x - a.length + b.length : end ? b.length - s : p)
  const spans = cms.map((c) => ({ id: c.id, from: to(c.from, false), to: to(c.to, true) })).filter((c) => c.to > c.from)
  const res: J[] = []
  at = 0
  for (const x of out) {
    const n = x.type === 'text' ? x.text!.length : 1
    const cuts = [...new Set([0, n, ...spans.flatMap((c) => [c.from - at, c.to - at]).filter((q) => q > 0 && q < n)])].sort((q, r) => q - r)
    for (let i = 0; i + 1 < cuts.length; i++) {
      const on = spans.filter((c) => c.from <= at + cuts[i] && c.to >= at + cuts[i + 1])
      res.push({ ...x, ...(x.type === 'text' ? { text: x.text!.slice(cuts[i], cuts[i + 1]) } : {}), ...(on.length ? { marks: [...(x.marks || []), ...on.map((c) => ({ type: 'cm', attrs: { id: c.id } }))] } : {}) })
    }
    at += n
  }
  return res
}
/** Sub-pages that the new text no longer mentions. They are kept: binning a page is a step of its own. */
function lost(old: J[], now: J[]): J[] {
  const id = (n: J) => (n.type === 'page' && !n.attrs?.link ? n.attrs?.pid : n.type === 'db' && !n.attrs?.link ? n.attrs?.db : null)
  const have = new Set<string>()
  walkDoc({ type: 'doc', content: now }, (n) => { const x = id(n); if (x) have.add(x) })
  const out: J[] = []
  walkDoc({ type: 'doc', content: old }, (n) => { const x = id(n); if (x && !have.has(x)) { have.add(x); out.push({ ...n, attrs: { ...n.attrs } }) } })
  return out
}
const heldOf = (bs: J[]) => { const m = new Map<string, J>(); walkDoc({ type: 'doc', content: bs }, (n) => { if (n.attrs?.id) m.set(n.attrs.id, n) }); return m }

/* ---------- changing a page ---------- */
export interface Edit { find: string; replace: string; all?: boolean }
export interface TextChange { content?: string; append?: string; prepend?: string; edits?: Edit[] }
/** The text with its escapes taken off and its spaces made even, and where each letter came from. */
function loose(s: string): { t: string; at: number[] } {
  let t = ''
  const at: number[] = []
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && /[!-/:-@[-`{-~]/.test(s[i + 1] || '')) continue
    if (/\s/.test(s[i])) { if (t.endsWith(' ')) continue; t += ' ' } else t += s[i]
    at.push(i)
  }
  return { t, at }
}
function places(text: string, what: string): [number, number][] {
  const out: [number, number][] = []
  for (let i = text.indexOf(what); i >= 0; i = text.indexOf(what, i + what.length)) out.push([i, i + what.length])
  if (out.length) return out
  const a = loose(text), b = loose(what.trim()).t
  if (b.length < 3) return out
  for (let i = a.t.indexOf(b); i >= 0; i = a.t.indexOf(b, i + b.length)) out.push([a.at[i], (a.at[i + b.length] ?? text.length) - (/\s/.test(text[(a.at[i + b.length] ?? text.length) - 1] || '') ? 1 : 0)])
  return out
}
function edit(c: Api, page: string, bs: J[], e: Edit, n: number): J[] {
  if (typeof e?.find !== 'string' || !e.find.trim() || typeof e.replace !== 'string') return say('bad_edit', `Edit ${n} needs "find" (text that is in the page now) and "replace".`)
  const ps = partsOf(c, bs)
  let pos = 0
  const at = ps.map((p) => { const from = pos + p.sep.length; pos = from + p.s.length; return [from, pos] as [number, number] })
  const text = joined(ps)
  const hits = places(text, e.find)
  if (!hits.length) return say('not_in_page', `Edit ${n}: the page does not contain "${e.find.slice(0, 120)}${e.find.length > 120 ? '…' : ''}". Read the page again and copy the text exactly as it is written there.`)
  if (hits.length > 1 && !e.all) return say('found_twice', `Edit ${n}: "${e.find.slice(0, 80)}" is in the page ${hits.length} times. Add the words around it to "find", or send "all": true.`)
  let out = bs
  // From the end, so the places found before stay right.
  for (const [from, to] of [...hits].reverse()) {
    let a = at.findIndex(([, z]) => z >= from), z = at.length - 1
    while (z > a && at[z][0] >= to) z--
    if (a < 0) a = at.length - 1
    const [s0] = at[a], [, e0] = at[z]
    const left = text.slice(Math.min(s0, from), from), right = text.slice(to, Math.max(e0, to))
    const old = bs.slice(a, z + 1)
    const next = left + e.replace + right
    const now = next.trim() ? pair(old, readBlocks(c, next, page, heldOf(old))) : []
    if (e.find !== e.replace && JSON.stringify(now.map(sig)) === JSON.stringify(old.map(sig))) return say('no_change', `Edit ${n} changed nothing: that text is part of a <block>, or of a tag that is written by the app, so it cannot be edited here.`)
    out = [...out.slice(0, a), ...now, ...out.slice(z + 1)]
  }
  return out
}
export function changeText(c: Api, v: any, a: TextChange): { changed: boolean; kept: string[] } {
  const p = find(c, v, 'page', 'content')
  if (p.trashed) return say('in_trash', `"${titleOf(p)}" is in the trash. Restore it first.`)
  if (p.opt?.lock) return say('locked', `"${titleOf(p)}" is locked, so its content cannot be changed.`, 403)
  // Programs read and change what was agreed. What only waits is not theirs to touch.
  const all = readDoc(p.id), old = agreed(all).content || [], asked = new Set<string>()
  if (waiting(all)) walkDoc(all, (n, b) => { if (b && waiting(n)) asked.add(b.attrs!.id) })
  let now = old
  const has = heldOf(old)
  if (a.content !== undefined) now = pair(old, readBlocks(c, a.content, p.id, has))
  ;(a.edits || []).forEach((e, i) => { now = edit(c, p.id, now, e, i + 1) })
  const bare = (bs: J[]) => bs.filter((b, i) => !(blank(b) && !asked.has(b.attrs!.id) && (bs.length === 1 || i === bs.length - 1)))
  if (a.prepend !== undefined) now = [...readBlocks(c, a.prepend, p.id, has), ...bare(now)]
  if (a.append !== undefined) now = [...bare(now), ...readBlocks(c, a.append, p.id, has)]
  const keep = lost(old, now)
  now = cleanDoc([...now, ...keep]).content!
  // Two blocks can end up with one id when a held block is written twice.
  const ids = new Set<string>()
  walkDoc({ type: 'doc', content: now }, (n) => { if (n.attrs?.id && !['mention', 'text'].includes(n.type)) { if (ids.has(n.attrs.id)) n.attrs = { ...n.attrs, id: bid() }; ids.add(n.attrs!.id) } })
  if (JSON.stringify(now) === JSON.stringify(old)) return { changed: false, kept: [] }
  snap(p, p.eb, null)
  writeDoc(p.id, onto(schema.nodeFromJSON(all), schema.nodeFromJSON({ type: 'doc', content: now })).toJSON() as J, c.uid)
  return { changed: true, kept: keep.map((k) => k.attrs!.pid || k.attrs!.db) }
}
