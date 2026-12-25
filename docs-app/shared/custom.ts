// What people arrange for themselves: their colour, the side list and the parts of the first page. The company can set where new people start.
// Everything here may come from an older version, or from somebody's own hands, so it is always read through the functions below.
import type { Cover } from './types.ts'

export const ACCENTS = ['auto', 'orange', 'blue', 'teal', 'green', 'purple', 'pink', 'wine', 'graphite'] as const
export type Accent = (typeof ACCENTS)[number]
export const accentOf = (x: unknown): Accent => (ACCENTS.includes(x as Accent) ? (x as Accent) : 'auto')
export const SIZES = ['s', 'm', 'l', 'xl'] as const
export type TextSize = (typeof SIZES)[number]
export const sizeOf = (x: unknown): TextSize => (SIZES.includes(x as TextSize) ? (x as TextSize) : 'm')

/** One part of a list people put in their own order. */
export interface Part { id: string; off?: boolean }
const list = (x: any): any[] => (Array.isArray(x) ? x.slice(0, 60) : [])
/** Parts that came with a newer version stand where they normally do, instead of being lost or thrown at the end. */
function complete<T extends Part>(l: T[], all: readonly T[]): T[] {
  all.forEach((p, i) => {
    if (l.some((q) => q.id === p.id)) return
    const near = all.slice(0, i).reverse().find((q) => l.some((z) => z.id === q.id))
    l.splice(near ? l.findIndex((z) => z.id === near.id) + 1 : 0, 0, { ...p })
  })
  return l
}
const once = <T extends Part>(l: T[]) => l.filter((p, i) => l.findIndex((q) => q.id === p.id) === i)

/* ---------- the side list ---------- */
const SECS: Part[] = [{ id: 'fav' }, { id: 'rec', off: true }, { id: 'sp' }, { id: 'sh' }, { id: 'me' }]
/** Lines above and below the pages that can be put away. The first page, the inbox and the settings always stay. */
export const LINKS = ['ai', 'templates', 'import', 'trash']
export interface SideSet { secs: Part[]; hide: string[] }
export function sideSet(x: any): SideSet {
  const known = new Set(SECS.map((p) => p.id))
  return { secs: complete(once(list(x?.secs).filter((p) => known.has(p?.id)).map((p): Part => ({ id: p.id, ...(p.off ? { off: true } : {}) }))), SECS), hide: LINKS.filter((k) => list(x?.hide).includes(k)) }
}

/* ---------- the first page ---------- */
/** A part of the first page: one of ours, or a table ("v:" and its view) or a page ("p:") somebody put there. */
export interface HomePart extends Part { half?: boolean; db?: string; view?: string; page?: string }
export interface HomeSet { parts: HomePart[]; quick: string[]; cover: Cover | null }
const PARTS: HomePart[] = [{ id: 'quick' }, { id: 'recent' }, { id: 'mine', half: true }, { id: 'spaces', half: true }, { id: 'week', off: true }, { id: 'favs', off: true, half: true }]
/** The parts that never share their line with another. */
export const WIDE = ['quick', 'recent', 'week']
export const QUICK = ['page', 'db', 'tpl', 'import', 'ask', 'web', 'find']
const QUICK0 = ['page', 'db', 'tpl', 'import']
/** Each of these is a whole table or page to fetch, so there is a limit. */
export const MOST_PINS = 8
const isId = (x: unknown): x is string => typeof x === 'string' && /^[\w-]{4,40}$/.test(x)
export const pinOf = (o: { db: string; view: string } | { page: string }): HomePart => ('page' in o ? { id: 'p:' + o.page, page: o.page } : { id: 'v:' + o.view, db: o.db, view: o.view })
function partOf(p: any): HomePart[] {
  if (!p || typeof p !== 'object') return []
  const own = PARTS.find((q) => q.id === p.id), pin = own ? { id: own.id } : isId(p.page) ? pinOf({ page: p.page }) : isId(p.db) && isId(p.view) ? pinOf({ db: p.db, view: p.view }) : null
  return pin ? [{ ...pin, ...(p.off ? { off: true } : {}), ...(p.half && !WIDE.includes(pin.id) ? { half: true } : {}) }] : []
}
const coverOf = (x: any): Cover | null => (x?.t === 'grad' && /^[a-z]{2,12}$/.test(x.v) ? { t: 'grad', v: x.v } : x?.t === 'img' && /^(https?:\/\/|\/(f|covers)\/)[^\s"'<>\\]{1,900}$/.test(x.v) ? { t: 'img', v: x.v, ...(Number.isFinite(x.y) ? { y: Math.max(0, Math.min(100, x.y)) } : {}) } : null)
export function homeSet(x: any): HomeSet {
  let pins = 0
  const parts = once(list(x?.parts).flatMap(partOf)).filter((p) => !(p.db || p.page) || ++pins <= MOST_PINS)
  const quick = Array.isArray(x?.quick) ? [...new Set<string>(list(x.quick).filter((k) => QUICK.includes(k) || (typeof k === 'string' && k.startsWith('t:') && isId(k.slice(2)))))].slice(0, 8) : QUICK0
  return { parts: complete(parts, PARTS), quick, cover: coverOf(x?.cover) }
}
/** Which parts stand beside each other: two halves in a row share a line, and a half with nobody beside it takes all of it. */
export function linesOf<T extends HomePart>(parts: T[]): T[][] {
  const out: T[][] = []
  for (const p of parts) { const l = out[out.length - 1]; if (p.half && l?.length === 1 && l[0].half) l.push(p); else out.push([p]) }
  return out
}

/* ---------- what a new page starts with ---------- */
export interface PageStart { font?: 'serif' | 'mono'; small?: true; full?: true }
export const pageStart = (x: any): PageStart => ({ ...(x?.font === 'serif' || x?.font === 'mono' ? { font: x.font } : {}), ...(x?.small ? { small: true } : {}), ...(x?.full ? { full: true } : {}) })

/* ---------- the company ---------- */
/** The company's logo, and how the app looks for people who have not chosen anything themselves. */
export interface Brand { logo?: string; look?: 'dt' | 'classic'; mode?: 'light' | 'dark' | 'auto'; acc?: Accent }
export function brandOf(x: any): Brand {
  const acc = accentOf(x?.acc)
  return { ...(typeof x?.logo === 'string' && /^\/f\/[0-9a-z]+\/[^\s"'<>\\]{1,300}$/.test(x.logo) ? { logo: x.logo } : {}), ...(x?.look === 'classic' ? { look: 'classic' as const } : {}), ...(x?.mode === 'dark' || x?.mode === 'auto' ? { mode: x.mode } : {}), ...(acc !== 'auto' ? { acc } : {}) }
}
/** Which page the app opens on: where the person left off, the first page, or one page they chose. */
export const startPath = (x: unknown): string => (x === 'home' ? '/' : typeof x === 'string' && x.startsWith('p:') && isId(x.slice(2)) ? '/p/' + x.slice(2) : '')
