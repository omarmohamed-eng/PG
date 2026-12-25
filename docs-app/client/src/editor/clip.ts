// Copying, cutting, pasting and dropping. Copies carry our own blocks, plus HTML and Markdown for other programs.
import { Fragment, Slice, type Node } from 'prosemirror-model'
import { NodeSelection, TextSelection } from 'prosemirror-state'
import { CellSelection, handlePaste as pasteCells } from 'prosemirror-tables'
import { schema, bid, cleanDoc, type J } from '../../../shared/schema.ts'
import { blocksOf, extKind, fromDom, textOf } from '../../../shared/html2blocks.ts'
import { toHtml, toMd, type RenderO } from '../../../shared/render.ts'
import { copied, copiedWords } from '../../../shared/suggest.ts'
import { fmtDate } from '../../../shared/dates.ts'
import { upload } from '../api.ts'
import { lang } from '../i18n.ts'
import { env, oops, person, refOf, S } from '../store.ts'
import { bots, people } from '../ui.tsx'
import { pagePath } from '../route.ts'
import { blockAt, build, cutSel, find, flatten, fresh, fromJ, inCell, insertBlocks, isText, lineOf, picked, place, plainSlice, roots, type Drop } from './pm.ts'
import { hooks, type Ed } from './ed.ts'
import { strikeFirst } from './offer.ts'
import { fullUrl, isUrl } from './embeds.ts'

export const MIME = 'application/x-digitell-docs'
let last: { text: string; json: string } | null = null
/** How our blocks read in other programs. */
export const outside = (): RenderO => ({
  page: (id) => { const r = refOf(id); return { title: r?.title || '', href: location.origin + pagePath(id), icon: r?.icon } },
  file: (s) => (s.startsWith('/') ? location.origin + s : s), user: (id, t) => person(id)?.name || t, date: (d) => fmtDate(d, env().now, lang),
})
/** Rows, blocks or words that are selected now. */
export function selected(ed: Ed): { bs?: Node[]; inl?: Fragment; cells?: Node } | null {
  const s = ed.state, sel = s.selection
  const ids = picked(s)
  if (ids.length) return { bs: roots(s.doc, ids).map((r) => r.node) }
  if (sel.empty) return null
  if (sel instanceof CellSelection) { const c = sel.content().content; const rows: Node[] = []; c.forEach((r) => { if (r.type.name === 'table_row') rows.push(r); else if (r.type.name === 'table') r.forEach((x) => { rows.push(x) }) }); return { cells: schema.nodes.table.create({ id: bid() }, rows) } }
  if (sel instanceof NodeSelection) return sel.node.isBlock ? { bs: [sel.node] } : { inl: Fragment.from(sel.node) }
  const { $from, $to } = sel
  if ($from.sameParent($to)) return { inl: $from.parent.content.cut($from.parentOffset, $to.parentOffset) }
  const a = blockAt($from), b = blockAt($to)
  if (!a || !b) return null
  let d = $from.sharedDepth($to.pos)
  while (d > 0 && !['doc', 'kids', 'col', 'tab'].includes($from.node(d).type.name)) d--
  const box = $from.node(d)
  const span: Node[] = []
  for (let i = $from.index(d); i <= $to.index(d) && i < box.childCount; i++) span.push(box.child(i))
  const fl = flatten(span)
  const i = Math.max(0, fl.findIndex((f) => f.n.attrs.id === a.node.attrs.id)), k = fl.findIndex((f) => f.n.attrs.id === b.node.attrs.id)
  const run = fl.slice(i, k < 0 ? fl.length : k + 1)
  const cut = (n: Node, from: number, to?: number) => (isText(n) ? n.copy(Fragment.from(lineOf(n).cut(from, to))) : n.type.name === 'pre' ? n.cut(from, to) : n)
  run[0] = { ...run[0], n: cut(a.node.copy(isText(a.node) ? Fragment.from(lineOf(a.node)) : a.node.content), $from.parentOffset) }
  if (run.length > 1) run[run.length - 1] = { ...run[run.length - 1], n: cut(run[run.length - 1].n, 0, $to.parentOffset) }
  return { bs: build(run) }
}
const asLinks = (n: Node): Node => { if ((n.type.name === 'page' || n.type.name === 'db') && !n.attrs.link) return n.type.create({ ...n.attrs, link: true }); if (n.isLeaf || n.isTextblock) return n; const c: Node[] = []; n.forEach((x) => { c.push(asLinks(x)) }); return n.copy(Fragment.fromArray(c)) }
/** A copy holds the words as they read once everything is accepted. Blocks that are cut take what waits on them along to where they go. */
export function texts(sel: { bs?: Node[]; inl?: Fragment; cells?: Node }, cut = false): { json: string; md: string; html: string } {
  const o = outside()
  if (sel.inl) { const j = (copiedWords(sel.inl).toJSON() || []) as J[]; const p: J = { type: 'blk', attrs: { t: 'p' }, content: [{ type: 'line', content: j }] }; const t = document.createElement('div'); t.innerHTML = toHtml([p], o); return { json: JSON.stringify({ inl: j }), md: toMd([p], o), html: t.firstElementChild?.innerHTML || '' } }
  if (sel.cells) { const j = copied([sel.cells])[0].toJSON() as J; return { json: JSON.stringify({ bs: [j], cells: true }), md: (j.content || []).map((r) => (r.content || []).map((c) => (c.content || []).map((l) => (l.content || []).map((x) => x.text || x.attrs?.text || '').join('')).join(' ')).join('\t')).join('\n'), html: toHtml([j], o) } }
  const json = (ns: Node[]) => ns.map((n) => n.toJSON() as J), read = copied(sel.bs!), bs = json(cut ? read : read.map(asLinks))
  return { json: JSON.stringify({ bs: cut ? json(sel.bs!) : bs, cut }), md: bs.length === 1 && bs[0].type === 'pre' ? (bs[0].content || []).map((x) => x.text).join('') : toMd(bs, o), html: toHtml(bs, o) }
}
hooks.copy = (ed, e, cut) => {
  const inner = (e.target as Element)?.closest?.('input,textarea')
  if (inner) return false
  const sel = selected(ed)
  if (!sel || !e.clipboardData) return false
  // While suggesting nothing leaves its place, so what is cut is a copy.
  const t = texts(sel, cut && ed.o.edit && !ed.o.offer)
  e.clipboardData.setData(MIME, t.json)
  e.clipboardData.setData('text/plain', t.md)
  e.clipboardData.setData('text/html', t.html)
  last = { text: t.md, json: t.json }
  e.preventDefault()
  if (cut && ed.o.edit) {
    const ids = ed.picked()
    ed.stop()
    if (ids.length) ed.remove(ids); else if (ed.o.offer && ed.run(strikeFirst)) ed.view.focus(); else if (sel.cells) import('prosemirror-tables').then((m) => ed.run(m.deleteCellSelection)); else ed.edit((tr) => cutSel(tr))
  }
  return true
}
/** Copy from a menu, where there is no copy event. */
export async function copyBlocks(ed: Ed, ids: string[]) {
  const t = texts({ bs: roots(ed.state.doc, ids).map((r) => r.node) })
  last = { text: t.md, json: t.json }
  const { copyText } = await import('../api.ts')
  return copyText(t.md, t.html)
}
/** Markdown as our blocks read when they are copied from a page. */
export async function mdTexts(md: string): Promise<{ md: string; html: string }> {
  const t = texts({ bs: fromJ(await mdBlocks(md)) })
  last = { text: t.md, json: t.json }
  return t
}

/* ---------- pasting ---------- */
/** A person by name, or an agent when no person has it. */
const named = (n: string) => (people().find((p) => p.name === n) || bots().find((b) => b.name === n))?.id
/** Blocks from HTML someone copied from a web page, Word, Google Docs, Notion or a sheet. */
export function htmlBlocks(html: string): J[] {
  const dom = new DOMParser().parseFromString(html, 'text/html')
  const page = (href: string) => { try { const u = new URL(href); const m = u.origin === location.origin && /^\/p\/([0-9a-z]+)$/.exec(u.pathname); if (m) { const r = refOf(m[1]); return { id: m[1], title: r?.title || '' } } } catch { /* not an address */ } return null }
  return cleanDoc(blocksOf(fromDom(dom.body), { page, user: named })).content || []
}
export async function mdBlocks(md: string): Promise<J[]> { const { mdHtml } = await import('../../../shared/md.ts'); return htmlBlocks(mdHtml(md, { breaks: true })) }
/** Blocks as text that can be read back into the same blocks, for the assistant to work on. */
export const richMd = (bs: J[]) => toMd(bs, { ...outside(), rich: true })
/** What the assistant wrote, as blocks. Things it was only shown a sign for are put back as they were. */
export async function richBlocks(md: string, hold?: (id: string) => J | null): Promise<J[]> {
  const { mdHtml } = await import('../../../shared/md.ts')
  const dom = new DOMParser().parseFromString(mdHtml(md.replace(/\r\n?/g, '\n'), { html: true, breaks: true, rich: true }), 'text/html')
  const page = (href: string) => { const m = /^(https?:\/\/[^/]+)?\/p\/([\w-]{6,40})(?:[?#].*)?$/.exec(href.trim()); if (!m || (m[1] && m[1] !== location.origin)) return null; const r = refOf(m[2]); return { id: m[2], title: r?.title || '', kind: r?.kind === 'db' ? 'db' : 'page' } }
  const user = (x: string) => (S.people.has(x) ? x : named(x) || people().find((p) => p.email === x)?.id)
  return cleanDoc(blocksOf(fromDom(dom.body), { rich: true, page, user, hold })).content || []
}
const looksMd = (t: string) => /^(#{1,4} \S|[-*+] \S|\d+[.)] \S|> \S|```|\|.+\|\s*$|- \[[ xX]\] )/m.test(t) || /\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:/.test(t)
/** Puts blocks at the cursor, sending any picture that came inside the text to our own server. */
export function pasteBlocks(ed: Ed, js: J[], o: { keep?: boolean } = {}) {
  const late: [string, File][] = []
  const fix = (b: J): J => {
    if (b.type === 'media' && String(b.attrs?.src).startsWith('data:')) { const id = bid(); const f = dataFile(b.attrs!.src); if (f) late.push([id, f]); return { ...b, attrs: { ...b.attrs, id, src: '' } } }
    return b.content && b.type !== 'line' ? { ...b, content: b.content.map(fix) } : b
  }
  let ns = fromJ(cleanDoc(js.map(fix)).content || [])
  if (!ns.length) return
  const clash = o.keep ? ns.some((n) => n.attrs.id && find(ed.state.doc, n.attrs.id)) : !late.length
  // What waits on a block goes along when the block itself does, and nowhere else.
  if (!o.keep || clash || ed.o.offer) ns = copied(ns)
  if (clash || !late.length) if (!o.keep || clash) ns = ns.map(fresh)
  const p = ed.picked()
  ed.edit((tr) => {
    if (p.length) { const r = roots(tr.doc, p); const l = r[r.length - 1]; tr.insert(l.pos + l.node.nodeSize, ns); return }
    const one = ns.length === 1 && isText(ns[0]) && ns[0].attrs.t === 'p' && ns[0].childCount === 1
    if (one && tr.selection.$from.parent.type.name === 'line') { if (!tr.selection.empty) cutSel(tr); const at = tr.selection.from; const c = lineOf(ns[0]).content; tr.replaceWith(at, at, c); tr.setSelection(TextSelection.create(tr.doc, at + c.size)); return }
    insertBlocks(tr, ns, { join: true })
  })
  ed.view.dispatch(ed.state.tr.scrollIntoView())
  for (const [id, f] of late) sendInto(ed, id, f)
}
const dataFile = (u: string): File | null => { const m = /^data:([^;,]+)[^,]*;base64,(.+)$/s.exec(u); if (!m) return null; try { const b = atob(m[2]); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new File([a], 'image.' + (m[1].split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg'), { type: m[1] }) } catch { return null } }

export const askUrl: { f: null | ((ed: Ed, url: string, from: number, to: number) => void) } = { f: null }
export const plainNext = { on: false }
hooks.paste = (ed, e) => {
  if ((e.target as Element)?.closest?.('input,textarea')) return false
  const cd = e.clipboardData
  if (!cd || !ed.o.edit) return false
  e.preventDefault()
  if (!(ed.state.selection instanceof CellSelection)) ed.strike()
  const raw = cd.getData('text/plain').replace(/\r\n?/g, '\n')
  const $f = ed.state.selection.$from
  const plain = plainNext.on
  plainNext.on = false
  if ($f.parent.type.spec.code) { ed.stop(); ed.view.dispatch(ed.state.tr.insertText(raw).scrollIntoView()); return true }
  const own = plain ? '' : cd.getData(MIME) || (last && last.text === raw ? last.json : '')
  if (own) {
    try {
      const j = JSON.parse(own)
      if (j.inl && $f.parent.type.name === 'line') { ed.edit((tr) => { if (!tr.selection.empty) cutSel(tr); const at = tr.selection.from; const ns = (j.inl as J[]).map((x) => fresh(schema.nodeFromJSON(x))); const f = Fragment.fromArray(ns); tr.replaceWith(at, at, f); tr.setSelection(TextSelection.create(tr.doc, at + f.size)); tr.scrollIntoView() }); return true }
      if (j.bs) { if (inCell($f) && j.bs.length === 1 && j.bs[0].type === 'table' && cellsIn(ed, j.bs[0])) return true; pasteBlocks(ed, j.bs, { keep: j.cut }); return true }
    } catch { /* read as ordinary text below */ }
  }
  const files = [...cd.files]
  const html = plain ? '' : cd.getData('text/html')
  if (files.length) { const words = html ? fromDom(new DOMParser().parseFromString(html, 'text/html').body).map(textOf).join('').trim() : ''; if (!words) { putFiles(ed, files); return true } }
  const code = cd.getData('vscode-editor-data')
  if (code && !plain && raw.includes('\n')) { let lang = 'plain'; try { lang = JSON.parse(code).mode || 'plain' } catch { /* plain text */ } pasteBlocks(ed, [{ type: 'pre', attrs: { id: bid(), lang }, content: raw ? [{ type: 'text', text: raw }] : [] }]); return true }
  const t = raw.trim()
  if (t && isUrl(t) && !/\s/.test(t)) {
    const url = fullUrl(t)
    const s = ed.state.selection
    if (!s.empty && s.$from.sameParent(s.$to)) { ed.edit((tr) => tr.addMark(s.from, s.to, schema.marks.link.create({ href: url }))); return true }
    ed.edit((tr) => { if (!tr.selection.empty) cutSel(tr); const at = tr.selection.from; tr.insert(at, schema.text(t, [...(tr.storedMarks || tr.selection.$from.marks()).filter((m) => m.type.name !== 'link' && m.type.name !== 'code'), schema.marks.link.create({ href: url })])); tr.setSelection(TextSelection.create(tr.doc, at + t.length)) })
    const to = ed.state.selection.from
    askUrl.f?.(ed, url, to - t.length, to)
    return true
  }
  if (html) {
    const bs = htmlBlocks(html)
    if (inCell($f) && bs.length === 1 && bs[0].type === 'table' && cellsIn(ed, bs[0])) return true
    // Some programs send HTML that says no more than the plain text does; Markdown in it is then worth reading.
    const flat = bs.every((b) => b.type === 'blk' && b.attrs!.t === 'p' && !(b.content?.[0].content || []).some((x) => x.marks?.length))
    if (bs.length && !(flat && looksMd(raw))) { pasteBlocks(ed, bs); return true }
  }
  if (!plain && looksMd(raw) && !inCell($f)) { mdBlocks(raw).then((b) => pasteBlocks(ed, b)); return true }
  const lines = raw.split('\n')
  if (lines.length === 1 || inCell($f)) { ed.stop(); if (inCell($f) && raw.includes('\t')) { const rows = raw.replace(/\n$/, '').split('\n').map((r) => r.split('\t')); if (cellsIn(ed, { type: 'table', content: rows.map((r) => ({ type: 'table_row', content: r.map((c) => ({ type: 'table_cell', content: [{ type: 'line', content: c ? [{ type: 'text', text: c }] : [] }] })) })) })) return true } ed.view.dispatch(ed.state.tr.replaceSelection(plainSlice(raw.replace(/\n+/g, ' '))).scrollIntoView()); return true }
  if (raw.includes('\t') && lines.filter((l) => l).every((l) => l.includes('\t'))) { const rows = lines.filter((l) => l).map((r) => r.split('\t')); pasteBlocks(ed, [{ type: 'table', attrs: { id: bid(), head: true }, content: rows.map((r) => ({ type: 'table_row', content: r.map((c) => ({ type: 'table_cell', content: [{ type: 'line', content: c ? [{ type: 'text', text: c }] : [] }] })) })) }]); return true }
  pasteBlocks(ed, lines.filter((l) => l.trim()).map((l) => ({ type: 'blk', attrs: { id: bid(), t: 'p' }, content: [{ type: 'line', content: l ? [{ type: 'text', text: l }] : [] }] })))
  return true
}
/** Cells pasted into a table fill the cells from the cursor on, adding rows and columns as needed. */
function cellsIn(ed: Ed, t: J): boolean {
  const n = fromJ(cleanDoc([{ ...t, attrs: { id: bid(), ...t.attrs } }]).content!)[0]
  if (n.type.name !== 'table') return false
  ed.stop()
  return pasteCells(ed.view, null as any, new Slice(Fragment.from(n), 0, 0))
}

/* ---------- files ---------- */
export async function sendInto(ed: Ed, id: string, f: File) {
  const raw = !ed.o.offer
  ed.ups.set(id, { p: 0, url: /^(image|video)\//.test(f.type) ? URL.createObjectURL(f) : undefined })
  ed.emit('ups')
  try {
    const r = await upload(f, { ws: S.ws.id, page: ed.id, on: (p) => { const u = ed.ups.get(id); if (u) { u.p = p; ed.emit('ups') } } })
    // It is a suggestion only if it was one when the file was chosen.
    if (!ed.dead) ed.attrs(id, { src: r.url, name: r.name, size: r.size, mime: r.mime, k: extKind(r.name, r.mime) }, raw)
  } catch (e) { oops(e); const b = !ed.dead && find(ed.state.doc, id); if (b && !b.node.attrs.src) ed.remove([id]) }
  const u = ed.ups.get(id)
  // The local copy stays a little longer, so the picture does not blink while the real one loads.
  setTimeout(() => { if (u?.url) URL.revokeObjectURL(u.url); ed.ups.delete(id); if (!ed.dead) ed.emit('ups') }, 1500)
}
export function putFiles(ed: Ed, files: File[], at?: Drop) {
  if (!files.length) return
  const ns = files.map((f) => schema.nodes.media.create({ id: bid(), k: extKind(f.name, f.type), name: f.name || 'image.png', size: f.size, mime: f.type }))
  if (at) ed.edit((tr) => place(tr, ns, at)); else ed.insert(ns)
  ns.forEach((n, i) => sendInto(ed, n.attrs.id, files[i]))
}
export const dropAt: { f: null | ((ed: Ed, x: number, y: number) => Drop | null); off: null | (() => void) } = { f: null, off: null }
hooks.drop = (ed, e) => {
  const files = [...(e.dataTransfer?.files || [])]
  if (!files.length) return false
  e.preventDefault(); e.stopPropagation()
  if (!ed.o.edit) return true
  const at = dropAt.f?.(ed, e.clientX, e.clientY) || undefined
  dropAt.off?.()
  putFiles(ed, files, at)
  return true
}
