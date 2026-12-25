// Turns collected pages into files: a folder of HTML pages, Markdown with CSV tables, or one long document to print.
import fs from 'node:fs'
import path from 'node:path'
import type { FileVal, Icon, Prop, Row } from '../../shared/types.ts'
import { csvText, writeCsv } from '../../shared/csv.ts'
import { fmtDate } from '../../shared/dates.ts'
import { esc, toMd } from '../../shared/render.ts'
import { fileFor } from '../files.ts'
import { pages, spaces } from '../store.ts'
import { safeName, type ZipOut } from '../zip.ts'
import { article, blocks, dbTable, hex32, iconHtml, page as doc, uuid, type PageDoc, type PageO } from './html.ts'
import type { Leaf, Table, Take } from './take.ts'

const breath = () => new Promise<void>((ok) => setImmediate(ok))
const APP = path.resolve(import.meta.dirname, '../..')
/** A file as this person may take it: something uploaded, or one of the covers that come with the app. */
export function fileAt(t: Take, src: string): { name: string; mime: string; size: number; path: string } | null {
  if (src.startsWith('/f/')) return fileFor(src, t.uid)
  const m = /^\/covers\/([\w-]+\.jpg)$/.exec(src)
  if (!m) return null
  const p = ['dist', 'client/public'].map((d) => path.join(APP, d, 'covers', m[1])).find((x) => fs.existsSync(x))
  return p ? { name: m[1], mime: 'image/jpeg', size: fs.statSync(p).size, path: p } : null
}
/** Every file a page needs: in its text, its columns, its cover and its icon. */
export function filesOf(t: Take, l: Leaf): string[] {
  const s = l.p.kind === 'db' ? new Set<string>() : t.files(t.body(l.p.id))
  if (l.p.cover?.t === 'img') s.add(l.p.cover.v)
  if (l.p.icon?.t === 'img') s.add(l.p.icon.v)
  const own = l.p.parent ? t.open(l.p.parent) : null
  for (const p of l.row && own ? own.db.props : []) if (p.type === 'files') for (const f of (l.p.props[p.id] as FileVal[]) || []) if (f?.url) s.add(f.url)
  return [...s].filter((x) => x.startsWith('/f/') || x.startsWith('/covers/'))
}

/* ---------- names and places ---------- */
class Places {
  taken = new Map<string, Set<string>>()
  free(dir: string, name: string, ext: string): string {
    let s = this.taken.get(dir)
    if (!s) this.taken.set(dir, (s = new Set()))
    for (let n = 1; ; n++) { const x = n === 1 ? name : `${name} (${n})`; if (!s.has((x + ext).toLowerCase()) && !s.has(x.toLowerCase() + '/')) { s.add((x + ext).toLowerCase()); if (ext && !/\.\w+$/.test(x)) s.add(x.toLowerCase() + '/'); return x } }
  }
}
const under = (dir: string, name: string) => (dir ? dir + '/' + name : name)
function place(t: Take, roots: Leaf[], at: Places, ext: (l: Leaf) => string, top = '') {
  const go = (l: Leaf, dir: string) => {
    // Windows cannot open very long paths, so names get shorter the deeper they are.
    const name = at.free(dir, safeName(t.name(l.p), dir.length > 130 ? 18 : dir.length > 80 ? 34 : 64) || 'page', ext(l))
    l.dir = under(dir, name)
    l.path = l.own ? l.dir + ext(l) : ''
    for (const k of l.kids) go(k, l.dir)
  }
  for (const r of roots) go(r, top)
}
/** The way from one file in the zip to another. */
export function rel(from: string, to: string): string {
  const a = from.split('/').slice(0, -1), b = to.split('/')
  let i = 0
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].map((x) => (x === '..' ? x : encodeURIComponent(x))).join('/')
}
/** Puts files beside the page that shows them. A file shown on many pages is kept once. */
class Copies {
  t: Take
  at: Places
  on: boolean
  to = new Map<string, string | null>()
  todo: { src: string; to: string }[] = []
  constructor(t: Take, at: Places, on: boolean) { this.t = t; this.at = at; this.on = on }
  path(src: string, dir: string): string | null {
    if (this.to.has(src)) return this.to.get(src)!
    const f = this.on ? fileAt(this.t, src) : null
    let to: string | null = null
    if (f) { const e = /\.\w{1,8}$/.exec(f.name)?.[0] || ''; const n = this.at.free(dir, safeName(e ? f.name.slice(0, -e.length) : f.name, 50) || 'file', e); to = under(dir, n + e); this.todo.push({ src, to }) }
    this.to.set(src, to)
    return to
  }
  /** The files met so far, written before the next page so that nothing piles up in memory. */
  async flush(z: ZipOut) { for (const x of this.todo.splice(0)) { const f = fileAt(this.t, x.src); if (f) await z.add(x.to, await fs.promises.readFile(f.path)); await breath() } }
}
const far = (t: Take, src: string) => (src.startsWith('/') ? t.origin + src : src)

/* ---------- HTML ---------- */
const kindOf = (t: Take, id: string) => { const p = pages.get(id); return p && !p.trashed && t.sees(id) ? p : null }
function opts(t: Take, o: Pick<PageO, 'page' | 'file'> & { href: (id: string) => string | undefined }): PageO {
  const lang = t.env.lang === 'ar' ? 'ar' : 'en'
  const r: PageO = {
    lang, env: t.env, page: o.page, file: o.file, sync: (id) => t.synced(id), user: (id, text) => t.user(id, text),
    table: (id, b) => { const v = t.view(id, b.attrs!.link ? b.attrs!.id : id); return v ? dbTable({ ...v, icon: pages.get(id)!.icon, href: o.href(id), own: !b.attrs!.link }, r) : '' },
  }
  return r
}
export function head(t: Take, l: Leaf, more: Partial<PageDoc> = {}): PageDoc {
  const p = l.p, f = l.row ? t.row(p) : null, d = p.kind === 'db' ? t.open(p.id) : null
  return { id: p.id, title: t.name(p), icon: p.icon, cover: p.cover, desc: d?.db.settings.desc || '', dir: t.dir(p), font: p.opt.font, small: p.opt.small, full: p.opt.full, nums: p.opt.numHeads, db: p.kind === 'db', props: f || undefined, ...more }
}
const trail = (t: Take, l: Leaf, link: (x: Leaf) => string) => { const up: Leaf[] = []; for (let x = l.up; x; x = x.up) up.unshift(x); return up.map((x) => `<a href="${esc(link(x))}">${esc(t.name(x.p))}</a>`).join(' / ') }

function htmlPage(t: Take, l: Leaf, file: (src: string) => string): string {
  const href = (id: string) => { const x = t.all.get(id); return x ? (x.own ? rel(l.path, x.path) : x.up?.own ? rel(l.path, x.up.path) + '#' + uuid(id) : undefined) : t.origin + '/p/' + id }
  const o = opts(t, { file, href, page: (id) => { const p = kindOf(t, id); return p && { title: t.name(p), icon: p.icon, href: href(id), db: p.kind === 'db', own: t.all.get(id)?.own } } })
  const h = head(t, l, { crumbs: trail(t, l, (x) => rel(l.path, x.path)) })
  const whole = l.p.kind === 'db' ? t.whole(l.p.id) : null
  return doc(h.title, h.dir, o.lang, article(h, whole ? dbTable({ ...whole, whole: true }, o) : blocks(t.body(l.p.id), o), o))
}
export async function htmlZip(t: Take, groups: { name: string; roots: Leaf[] }[], z: ZipOut, files: boolean) {
  const at = new Places(), many = groups.length > 1 || !!groups[0]?.name
  if (many) at.free('', 'index', '.html')
  for (const g of groups) place(t, g.roots, at, () => '.html', g.name ? at.free('', safeName(g.name), '') : '')
  const c = new Copies(t, at, files)
  if (many) await z.add('index.html', contents(t, groups))
  for (const l of t.all.values()) if (l.own) {
    const body = htmlPage(t, l, (src) => { const to = src.startsWith('/') ? c.path(src, l.dir) : null; return to ? rel(l.path, to) : far(t, src) })
    await z.add(l.path, body, { time: l.p.et })
    await c.flush(z)
    await breath()
  }
}
/** The first thing to open in the export of a whole workspace. */
function contents(t: Take, groups: { name: string; roots: Leaf[] }[]): string {
  const ar = t.env.lang === 'ar', o = opts(t, { file: (s) => far(t, s), href: () => undefined, page: () => null })
  const li = (l: Leaf): string => (l.own ? `<li>${iconHtml(l.p.icon?.t === 'img' ? null : l.p.icon, o, l.p.kind === 'db' ? 'db' : 'page')} <a href="${esc(rel('index.html', l.path))}">${esc(t.name(l.p))}</a>${l.kids.some((k) => k.own && !k.row) ? `<ul>${l.kids.filter((k) => !k.row).map(li).join('')}</ul>` : ''}</li>` : '')
  const title = ar ? 'محتويات مساحة العمل' : 'Workspace contents'
  return doc(title, ar ? 'rtl' : 'ltr', ar ? 'ar' : 'en', `<main class="page sans"><h1 class="page-title">${title}</h1><p class="page-description">${esc(fmtDate({ s: new Date(t.env.now).toISOString().slice(0, 10) }, 0, ar ? 'ar' : 'en', { fmt: 'full' }))}</p>${groups.filter((g) => g.roots.length).map((g) => `<h2>${esc(g.name)}</h2><ul class="idx">${g.roots.map(li).join('')}</ul>`).join('')}</main>`, '.idx,.idx ul{list-style:none;padding-inline-start:0}.idx ul{padding-inline-start:1.7em}.idx .icon{margin-inline-end:.35em}')
}
/** One page as one file, with its pictures inside it, so it can be sent to anyone as it is. */
export function htmlOne(t: Take, l: Leaf): string {
  l.path = 'page.html'
  return htmlPage(t, l, (src) => { const f = src.startsWith('/') ? fileAt(t, src) : null; return f && /^image\//.test(f.mime) ? `data:${f.mime};base64,${fs.readFileSync(f.path).toString('base64')}` : far(t, src) })
}

/* ---------- one document to print ---------- */
const PRINT = `body{font-size:10.5pt;line-height:1.55}[dir=rtl]{line-height:1.75}.sheet{break-before:page}.sheet:first-child{break-before:auto}.page-title{font-size:22pt}.page-cover-image{height:44mm;border-radius:3mm}.page-header-icon{font-size:34pt}.page-header-icon .icon,.page-header-icon img,.page-header-icon svg{width:44px;height:44px}video,audio{display:none}.many{font-size:8pt}.many th,.many td{padding:5px 6px!important}`
export async function printDoc(t: Take, roots: Leaf[], o: { size: string; wide: boolean }): Promise<string> {
  const list: Leaf[] = []
  // A database drawn inside its page is already there; only what is inside its rows still needs paper.
  const go = (l: Leaf) => { if (l.own && !(l.up && l.p.kind === 'db' && inlineDb(t, l.p.id))) list.push(l); l.kids.forEach(go) }
  roots.forEach(go)
  const has = new Set(list.map((l) => l.p.id)), anchor = (id: string) => 'p-' + hex32(id)
  const href = (id: string) => { const x = t.all.get(id); if (!x) return t.origin + '/p/' + id; return has.has(id) ? '#' + anchor(id) : x.row ? '#' + uuid(id) : undefined }
  const po = opts(t, { file: (s) => s, href, page: (id) => { const p = kindOf(t, id); return p && { title: t.name(p), icon: p.icon, href: href(id), db: p.kind === 'db', own: has.has(id) } } })
  const parts: string[] = []
  for (const l of list) {
    delete po.heads
    const h = head(t, l, { anchor: anchor(l.p.id), crumbs: trail(t, l, (x) => href(x.p.id) || '') })
    const v = l.p.kind === 'db' ? t.view(l.p.id, l.p.id) : null
    const s = article(h, v ? dbTable({ ...v, whole: true }, po) : blocks(t.body(l.p.id), po), po)
    parts.push(`<div class="sheet">${s}</div>`)
    if (parts.length % 10 === 0) await breath()
  }
  const h = head(t, roots[0])
  return doc(h.title, h.dir, po.lang, parts.join(''), `${PRINT}@page{size:${o.size} ${o.wide ? 'landscape' : 'portrait'};margin:16mm 15mm 17mm;@bottom-center{content:counter(page) " / " counter(pages);font:8.5pt Inter,sans-serif;color:#968d83}}`)
}
/** One page as it stands in the answer to a visitor, for search engines and for browsers without scripts. */
export function webBody(t: Take, l: Leaf, href: (id: string) => string): string {
  const o = opts(t, { file: (s) => s, href, page: (id) => { const p = kindOf(t, id); return p && { title: t.name(p), icon: p.icon, href: href(id), db: p.kind === 'db', own: true } } })
  const v = l.p.kind === 'db' ? t.view(l.p.id, l.p.id, 200) : null
  return article(head(t, l), v ? dbTable({ ...v, whole: true }, o) : blocks(t.body(l.p.id), o), o)
}
export const inlineDb = (t: Take, id: string) => !!t.open(id)?.db.settings.inline

/* ---------- Markdown and CSV ---------- */
const mdIcon = (i: Icon) => (i?.t === 'emoji' ? i.v + ' ' : '')
const fileCell = (p: Prop, r: Row, to: (src: string) => string) => (Array.isArray(r.props[p.id]) ? (r.props[p.id] as FileVal[]).map((f) => to(f.url)).join(', ') : '')
const line = (s: string) => s.replace(/\s*\n\s*/g, ' ')
function mdPage(t: Take, l: Leaf, file: (src: string, from: string) => string): string {
  const href = (id: string) => { const x = t.all.get(id); return x ? (x.own ? rel(l.path, x.path) : x.up?.own ? rel(l.path, x.up.path) : undefined) : t.origin + '/p/' + id }
  const f = l.row ? t.row(l.p) : null
  const facts = f ? f.props.map((p) => { const v = p.type === 'files' ? fileCell(p, f.row, (s) => file(s, l.path)) : line(csvText(p, f.row, t.env)); return v ? `${p.name}: ${v}` : '' }).filter(Boolean) : []
  const lang = t.env.lang === 'ar' ? 'ar' : 'en'
  const body = toMd(t.body(l.p.id), {
    page: (id) => { const p = kindOf(t, id); return p && { title: t.name(p), icon: p.icon, href: href(id) } },
    file: (s) => file(s, l.path), sync: (id) => t.synced(id), user: (id, x) => t.user(id, x), date: (d) => fmtDate(d, t.env.now, lang),
    db: (id, b) => { if (t.all.has(id)) return null; const v = t.view(id, b.attrs!.link ? b.attrs!.id : id, 200); return v ? `**${v.title}**\n\n${mdTable(v)}` : null },
  })
  return `# ${mdIcon(l.p.icon)}${t.name(l.p)}\n\n${facts.length ? facts.join('\n') + '\n\n' : ''}${body}\n`
}
function mdTable(v: Table): string {
  const c = (s: string) => line(s).replace(/\|/g, '\\|') || ' '
  return [v.props.map((p) => c(p.name)), v.props.map(() => '---'), ...v.rows.map((r) => v.props.map((p) => c(csvText(p, r, v.env))))].map((r) => `| ${r.join(' | ')} |`).join('\n')
}
export function csvOf(v: Table, file: (src: string) => string = (s) => s): string { return writeCsv([v.props.map((p) => p.name), ...v.rows.map((r) => v.props.map((p) => (p.type === 'files' ? fileCell(p, r, file) : csvText(p, r, v.env))))]) }
export async function mdZip(t: Take, groups: { name: string; roots: Leaf[] }[], z: ZipOut, files: boolean) {
  const at = new Places()
  for (const g of groups) place(t, g.roots, at, (l) => (l.p.kind === 'db' ? '.csv' : '.md'), g.name ? at.free('', safeName(g.name), '') : '')
  const c = new Copies(t, at, files)
  const dirOf = (id: string, dir: string) => t.all.get(id)?.dir || dir
  for (const l of t.all.values()) if (l.own) {
    const to = (src: string, dir: string, raw = false) => { const p = src.startsWith('/') ? c.path(src, dir) : null; return p ? (raw ? decodeURIComponent(rel(l.path, p)) : rel(l.path, p)) : far(t, src) }
    if (l.p.kind === 'db') {
      const w = t.whole(l.p.id)!
      // Files in a column sit beside the page of their row.
      await z.add(l.path, writeCsv([w.props.map((p) => p.name), ...w.rows.map((r) => w.props.map((p) => (p.type === 'files' ? fileCell(p, r, (s) => to(s, dirOf(r.id, l.dir), true)) : csvText(p, r, w.env))))]), { time: l.p.et })
    } else await z.add(l.path, mdPage(t, l, (s) => to(s, l.dir)), { time: l.p.et })
    await c.flush(z)
    await breath()
  }
}
export function mdOne(t: Take, l: Leaf): string { l.path = 'page.md'; return mdPage(t, l, (s) => far(t, s)) }
/** The top pages of a workspace, by the place people see them in. */
export function shelves(t: Take, tops: { shared: string; mine: string }): { name: string; roots: Leaf[] }[] {
  const out: { name: string; roots: Leaf[] }[] = []
  const roots = [...pages.values()].filter((p) => p.ws === t.ws && !p.trashed && p.kind !== 'sync' && !p.parent)
  const put = (name: string, l: typeof roots) => { const r = t.tree(l.sort((a, b) => (a.pos < b.pos ? -1 : 1))); if (r.length) out.push({ name, roots: r }) }
  for (const s of [...spaces.values()].filter((x) => x.ws === t.ws)) put(s.name, roots.filter((p) => p.space === s.id))
  put(tops.mine, roots.filter((p) => !p.space && p.owner === t.uid))
  put(tops.shared, [...pages.values()].filter((p) => p.ws === t.ws && !p.trashed && p.kind !== 'sync' && !p.tpl && !t.all.has(p.id) && t.sees(p.id) && !(p.parent && t.sees(p.parent))))
  return out
}
