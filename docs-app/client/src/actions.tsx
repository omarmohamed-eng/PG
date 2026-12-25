// What people do with pages from anywhere in the app: make, open, copy, move, bin, star, rename.
import { ArrowUpRight, Copy, CornerUpRight, Link2, Lock, PencilLine, Star, StarOff, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { PageMeta } from '../../shared/types.ts'
import { atLeast } from '../../shared/types.ts'
import { dirOf } from '../../shared/schema.ts'
import { call, copyText } from './api.ts'
import { L, rtl } from './i18n.ts'
import { freshOpt } from './custom.ts'
import { bump, did, isGuest, putPage, refOf, S, toast, tryIt, typed, UNTITLED, type SpaceOut } from './store.ts'
import { go, openPage, pagePath, parse } from './route.ts'
import { pop, PIcon, type Anchor, type Item } from './ui.tsx'
import { PagePick, pickIcon } from './pickers.tsx'

/** Which way a page runs: as its owner set it, or by its columns or its title, or like the menus. */
export const pageDir = (title: string, p?: PageMeta | null) => (p?.opt.dir === 'rtl' || p?.opt.dir === 'ltr' ? p.opt.dir : p?.rtl ? 'rtl' : dirOf(title) || (rtl() ? 'rtl' : 'ltr'))

export type Where = { parent?: string; space?: string; ws?: string; before?: string; after?: string; top?: boolean }
export const urlOf = (id: string, o: { view?: string; block?: string } = {}) => location.origin + pagePath(id, o)
export const mayEdit = (p?: { level?: any } | null) => !!p && atLeast(p.level, 'content')
export const mayFull = (p?: { level?: any } | null) => !!p && atLeast(p.level, 'full')

/** Makes a page and opens it with the cursor in its title. */
export async function newPage(w: Where = {}, o: { kind?: 'page' | 'db'; title?: string; open?: boolean; view?: any; blocks?: any[]; icon?: any; cover?: any } = {}): Promise<PageMeta | undefined> {
  const to = w.parent || w.space ? w : { ws: S.ws.id, ...w }
  const { open, ...rest } = o
  const p = await tryIt(call('page.create', { ...to, ...(o.kind === 'db' ? {} : freshOpt()), ...rest }))
  if (!p) return
  putPage(p)
  if (open !== false) { fresh.id = p.id; go(pagePath(p.id)) }
  return p
}
/** The page that was just made, so its title gets the cursor. */
export const fresh = { id: '' }
/** A page of one's own, straight away. Guests have no place for one. */
export const quickNew = () => { if (!isGuest()) newPage() }

export async function trash(ids: string[], o: { quiet?: boolean } = {}) {
  const r = await tryIt(call('page.trash', { ids }))
  if (!r) return false
  for (const id of ids) { const p = S.pages.get(id); if (p) putPage({ ...p, trashed: Date.now() }) }
  const back = () => call('page.restore', { ids }).then((l) => { l.forEach(putPage) })
  did({ undo: back, redo: () => call('page.trash', { ids }) })
  if (!o.quiet) toast(ids.length > 1 ? L(`${ids.length} صفحات راحت المهملات`, `${ids.length} pages moved to trash`) : L('الصفحة راحت المهملات', 'Moved to trash'), { act: { label: L('رجّعها', 'Undo'), f: () => tryIt(back()) } })
  const cur = parse()
  if (cur.name === 'page' && ids.includes(cur.id)) { const p = S.pages.get(cur.id); go(p?.parent ? pagePath(p.parent) : '/') }
  return true
}
export async function star(id: string, on: boolean) {
  const l = await tryIt(call('page.fav', { id, on }))
  if (!l) return
  for (const p of l) if (!S.pages.has(p.id)) S.pages.set(p.id, p)
  S.favs = l.map((p: PageMeta) => p.id)
  bump('tree', 'page:' + id)
}
export async function dup(id: string, o: { open?: boolean } = {}) {
  const t = toast(L('بننسخ الصفحة', 'Copying the page'), { busy: true })
  const p = await tryIt(call('page.dup', { id }))
  const { untoast } = await import('./store.ts')
  untoast(t)
  if (!p) return
  putPage(p)
  if (o.open) openPage(p.id); else toast(L('اتعملت نسخة', 'Copy made'), { act: { label: L('افتحها', 'Open'), f: () => openPage(p.id) } })
}
export async function moveTo(id: string, to: Where) {
  const was = S.pages.get(id)
  const p = await tryIt(call('page.move', { id, ...(to.parent || to.space ? to : { ws: S.ws.id, ...to }) }))
  if (!p) return
  putPage(p)
  if (was) { const back: Where = was.parent ? { parent: was.parent } : was.space ? { space: was.space } : { ws: S.ws.id }; did({ undo: () => call('page.move', { id, ...back }).then(putPage), redo: () => call('page.move', { id, ...(to.parent || to.space ? to : { ws: S.ws.id }) }).then(putPage) }) }
  return p
}
export async function copyLink(id: string, o: { view?: string; block?: string } = {}) { if (await copyText(urlOf(id, o))) toast(L('اللينك اتنسخ', 'Link copied')) }
export const setPage = async (id: string, patch: any) => { const p = await tryIt(call('page.set', { id, ...patch })); if (p) putPage(p); return p as PageMeta | undefined }

const wait = new Map<string, any>()
/** Shows a new title everywhere at once, and saves it when typing pauses. */
export function setTitle(id: string, v: string) {
  typed.set(id, v)
  const p = S.pages.get(id), r = S.refs.get(id)
  if (p) { S.pages.set(id, { ...p, title: v }); bump('page:' + id, 'tree') } else if (r) { S.refs.set(id, { ...r, title: v }); bump('page:' + id) }
  for (const d of S.dbs.values()) { const w = d.rows?.get(id); if (w) { d.rows.set(id, { ...w, title: v }); bump('db:' + d.id) } }
  clearTimeout(wait.get(id))
  wait.set(id, setTimeout(() => sendTitle(id), 350))
}
async function sendTitle(id: string) {
  clearTimeout(wait.get(id)); wait.delete(id)
  const v = typed.get(id)!
  const p = await tryIt(call('page.set', { id, title: v }))
  if (typed.get(id) === v && !wait.has(id)) { typed.delete(id); if (p && S.pages.has(id)) putPage(p) }
}
addEventListener('pagehide', () => { for (const id of wait.keys()) sendTitle(id) })

export const spaceIcon = (s: SpaceOut, z = 20) => (s.icon ? <PIcon icon={s.icon} s={z} /> : <span className="tile" style={{ width: z + 2, height: z + 2, fontSize: z * 0.56 }} data-c={s.name.charCodeAt(0) % 6}>{s.name.trim()[0]?.toUpperCase()}</span>)
export type Spot = { parent?: string; space?: string; text: string; icon: ReactNode; /** What the chosen page is: new pages in a database are rows of it. */ kind?: string }
export const mySpot = (): Spot => ({ text: L('الخاص بيا', 'Private'), icon: <Lock size={16} /> })
export const pageSpot = (p: { id: string; title: string; icon?: any; kind?: string }): Spot => ({ parent: p.id, text: p.title || UNTITLED(), icon: <PIcon icon={p.icon} kind={p.kind} s={17} />, kind: p.kind })
export const spaceSpot = (s: SpaceOut): Spot => ({ space: s.id, text: s.name, icon: spaceIcon(s, 17) })
/** The same place, the way the server wants to hear it. */
export const placeOf = (s: Spot) => (s.parent ? { parent: s.parent } : s.space ? { space: s.space } : { ws: S.ws.id })
/** Choosing a place: any page, any teamspace, or the person's own pages. */
export function wherePop(a: Anchor, set: (w: Spot) => void, o: { place?: string; skip?: (p: any) => boolean } = {}) {
  pop(a, (close) => <PagePick close={close} place={o.place} skip={o.skip} pick={(p) => set(pageSpot(p))}
    spaces={[...S.spaces.filter((s) => s.role && atLeast(s.level, 'content')).map((s): Item => ({ text: s.name, icon: spaceIcon(s, 18), f: () => set(spaceSpot(s)) })), ...(isGuest() ? [] : [{ text: mySpot().text, icon: mySpot().icon, f: () => set(mySpot()) }])]} />, { w: 320 })
}
export function movePop(a: Anchor, id: string, then?: () => void) {
  wherePop(a, (w) => { moveTo(id, { parent: w.parent, space: w.space }).then((r) => { if (r) { toast(w.parent ? L(`اتنقلت لـ "${w.text}"`, `Moved to "${w.text}"`) : w.space ? L(`اتنقلت لفريق ${w.text}`, `Moved to ${w.text}`) : L('بقت خاصة بيك', 'Moved to private')); then?.() } }) }, { place: L('انقل الصفحة لفين؟', 'Move page to…'), skip: (p) => p.id === id })
}
export function renamePop(a: Anchor, id: string) {
  const p = S.pages.get(id) || refOf(id)
  if (!p) return
  pop(a, (close) => <Rename p={p} close={close} />, { w: 330 })
}
function Rename({ p, close }: { p: any; close: () => void }) {
  return <form className="row pad rename" onSubmit={(e) => { e.preventDefault(); const v = (e.currentTarget.elements.namedItem('t') as HTMLInputElement).value; if (v !== p.title) setPage(p.id, { title: v }); close() }}>
    <button type="button" className="ib big" onClick={(e) => pickIcon(e.currentTarget, (icon) => { setPage(p.id, { icon }); close() }, { page: p.id })}><PIcon icon={p.icon} kind={p.kind} s={20} /></button>
    <input name="t" className="inp" autoFocus defaultValue={p.title} dir="auto" placeholder={UNTITLED()} onFocus={(e) => e.target.select()} /></form>
}
/** The menu people get by right-clicking a page, wherever it is listed. */
export function pageItems(id: string, a: Anchor, o: { more?: Item[]; fav?: boolean } = {}): Item[] {
  const p = S.pages.get(id)
  const fav = S.favs.includes(id)
  const ed = mayEdit(p), full = mayFull(p)
  return [
    ...(S.me ? [{ text: fav ? L('شيل من المفضلة', 'Remove from favourites') : L('ضيف للمفضلة', 'Add to favourites'), icon: fav ? <StarOff /> : <Star />, f: () => { star(id, !fav) } } as Item] : []),
    { sep: true },
    { text: L('انسخ اللينك', 'Copy link'), icon: <Link2 />, f: () => { copyLink(id) } },
    { text: L('اعمل نسخة', 'Duplicate'), icon: <Copy />, off: !ed, f: () => { dup(id) } },
    { text: L('غيّر الاسم', 'Rename'), icon: <PencilLine />, off: !ed, f: () => { setTimeout(() => renamePop(a, id)) } },
    { text: L('انقل لـ', 'Move to'), icon: <CornerUpRight />, off: !full, f: () => { setTimeout(() => movePop(a, id)) } },
    ...(o.more || []),
    { sep: true },
    { text: L('افتح في تاب جديد', 'Open in new tab'), icon: <ArrowUpRight />, f: () => { go(pagePath(id), { tab: true }) } },
    { sep: true },
    { text: L('انقل للمهملات', 'Move to trash'), icon: <Trash2 />, danger: true, off: !ed, f: () => { trash([id]) } },
  ]
}
