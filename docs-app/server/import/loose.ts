// Files that did not come from Notion: spreadsheets, Word, Markdown notes, web pages and plain text.
import mammoth from 'mammoth'
import fs from 'node:fs'
import path from 'node:path'
import { decodeText, readCsv } from '../../shared/csv.ts'
import { fold } from '../../shared/engine.ts'
import { blocksOf, byTag, findEl, textOf } from '../../shared/html2blocks.ts'
import { B, T, type J } from '../../shared/schema.ts'
import { newId } from '../db.ts'
import { roles, users } from '../store.ts'
import { TMP } from '../zip.ts'
import { bare, baseOf, dirOf, extOf, type Files } from './files.ts'
import { planSheet, type Book, type ColPlan, type Item, type Sheet } from './book.ts'
import { treeOf } from './html.ts'
import { readXlsx, tableIn } from './xlsx.ts'

export interface Table { key: string; file: string; sheet: Sheet; plan: ColPlan[]; title: string; up: string | null }
const SHEETS = ['xlsx', 'xlsm', 'xltx', 'csv', 'tsv']
export const known = (p: string) => [...SHEETS, 'docx', 'md', 'markdown', 'mdown', 'html', 'htm', 'txt'].includes(extOf(p))

/** Tables are listed first, so the person can check the columns before anything is made. */
export function readTables(b: Book, f: Files): Table[] {
  const names = new Set([...(roles.get(b.ws)?.keys() || [])].map((u) => fold(users.get(u)?.name || '').trim()).filter(Boolean))
  const out: Table[] = []
  for (const p of f.paths(...SHEETS)) {
    const name = bare(baseOf(p)).replace(/\.\w+$/, '')
    try {
      if (['csv', 'tsv'].includes(extOf(p))) { const t = tableIn(readCsv(decodeText(f.read(p)))); if (t.head.length) out.push({ key: 's:' + p, file: p, title: name, up: null, sheet: { name, ...t }, plan: planSheet({ name, ...t }, names) }); continue }
      const tmp = path.join(TMP, newId() + '.xlsx')
      fs.writeFileSync(tmp, f.read(p))
      let list: Sheet[]
      try { list = readXlsx(tmp) } finally { fs.rmSync(tmp, { force: true }) }
      // A workbook with several sheets becomes a page that holds one database for each.
      const up = list.length > 1 ? b.add({ key: 'w:' + p, kind: 'page', up: null, title: name, icon: { t: 'icon', v: 'table', c: 'green' } }).key : null
      for (const s of list) out.push({ key: `s:${p}#${s.name}`, file: p, title: list.length > 1 || !/^(sheet|ورقة|feuil)\s*\d*$/i.test(s.name) && list.length > 1 ? s.name : name, up, sheet: s, plan: planSheet(s, names) })
    } catch { b.note('unread', baseOf(p)) }
  }
  return out
}
/** Word files, web pages and text. Markdown has its own reader. */
export async function readDocs(b: Book, f: Files, at: Map<string, Item>, step: (n: number, of: number) => void) {
  const list = f.paths('docx', 'html', 'htm', 'txt')
  let n = 0
  for (const p of list) {
    step(n++, list.length)
    const key = 'f:' + p, name = bare(baseOf(p)).replace(/\.\w+$/, '')
    try {
      if (extOf(p) === 'docx') {
        const r = await mammoth.convertToHtml({ buffer: f.read(p) }, { styleMap: ['p[style-name=\'Title\'] => h1.title:fresh', 'p[style-name=\'Subtitle\'] => p.subtitle:fresh', 'p[style-name=\'Quote\'] => blockquote:fresh', 'p[style-name=\'Intense Quote\'] => blockquote:fresh', 'u => u', 'strike => s', 'highlight => mark'], convertImage: mammoth.images.imgElement(async (im) => ({ src: `data:${im.contentType};base64,${await im.readAsBase64String()}` })) })
        const root = treeOf(r.value)
        const head = findEl(root, (e) => /^h1$/.test(e.tag) && textOf(e).trim() !== '')
        const body = byTag(root, 'body') || root
        const first = body.kids.find((k) => ('tag' in k ? true : k.text.trim()))
        const own = head && first === head ? textOf(head).trim() : ''
        at.set(p, b.add({ key, kind: 'page', up: null, title: own || name, body: () => blocksOf(own ? body.kids.filter((k) => k !== head) : body.kids, { file: (src) => dataFile(b, src, key) }) }))
      } else if (extOf(p) === 'txt') {
        const text = decodeText(f.read(p)).replace(/\r\n?/g, '\n').trim()
        at.set(p, b.add({ key, kind: 'page', up: null, title: name, body: (): J[] => text.split(/\n{2,}/).map((x) => B('p', x.split('\n').flatMap((l, i) => [...(i ? [{ type: 'br' }] : []), ...(l ? [T(l)] : [])]))) }))
      } else {
        const root = treeOf(decodeText(f.read(p)))
        const t = byTag(root, 'title'), h = byTag(root, 'h1'), title = (h && textOf(h).trim()) || (t && textOf(t).trim()) || name
        const body = findEl(root, (e) => e.tag === 'main' || e.tag === 'article') || byTag(root, 'body') || root
        const drop = h && textOf(h).trim() === title ? h : null
        at.set(p, b.add({ key, kind: 'page', up: null, title, body: () => { const me = at.get(p)!; if (drop) cut(body, drop); return blocksOf(body.kids, { page: (href) => { const q = f.find(dirOf(p), href), i = q ? at.get(q) : undefined; return i ? { id: i.id, title: i.title, kind: i.kind, child: i.up === me.key } : null }, file: (src) => (src.startsWith('data:') ? dataFile(b, src, key) : (() => { const q = f.find(dirOf(p), src); return q && !at.has(q) ? f.keep(q, me.id) : null })()) }) } }))
      }
    } catch { b.note('unread', baseOf(p)) }
  }
  step(list.length, list.length)
}
function cut(n: any, x: any): boolean { const i = n.kids?.indexOf(x) ?? -1; if (i >= 0) { n.kids.splice(i, 1); return true } return (n.kids || []).some((k: any) => cut(k, x)) }
/** A picture written inside the file itself. */
function dataFile(b: Book, src: string, key: string) {
  const m = /^data:([\w/+.-]+);base64,(.+)$/s.exec(src)
  if (!m) return null
  const ext = m[1].split('/')[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg').replace(/^x-/, '') || 'png'
  return b.save('image.' + ext, Buffer.from(m[2], 'base64'), b.items.get(key)?.id || null)
}
