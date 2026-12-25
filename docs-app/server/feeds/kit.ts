// What every outside source has in common: how its columns and rows are described, how it is asked, and how its words become values.
import type { Color, DateVal, Prop, PropType, StatusGroup } from '../../shared/types.ts'
import type { FeedConf, FeedKey } from '../../shared/feeds.ts'
import { isYes, readDate, type Order } from '../../shared/guess.ts'
import { parseNumber } from '../../shared/numbers.ts'
import { isZone, toWall, wallDay, wallTime } from '../../shared/dates.ts'
import { Deny } from '../access.ts'
import { safeFetch } from '../rpc.ts'

export interface Choice { name: string; color?: Color; group?: StatusGroup }
export type Raw = string | number | boolean | null | undefined | string[] | DateVal | { url: string; name: string }[]
export interface Field {
  key: string
  /** Arabic, then English. A sheet's own headers are the same in both. */
  name: [string, string]
  type: PropType
  /** The other types its values also make sense as. */
  can?: PropType[]
  opts?: Choice[]
  /** Left out unless the person asks for it. */
  off?: boolean
  /** Brought, but folded away in the first view. */
  low?: boolean
  fmt?: string
  order?: Order
}
export interface Rec { key: string; v: Record<string, Raw>; /** The moment that decides whether the row is old news. */ at?: number; ct?: number; et?: number }
export interface Haul {
  title: string
  fields: Field[]
  rows: Rec[]
  /** Everything there is, so a row that is not here has left the source. */
  all: boolean
  /** With "all": rows older than this were not asked for, so their absence says nothing. */
  from?: number
  /** Where the next reading starts. */
  mark?: string
  link?: string
  /** There was more than we keep. */
  cut?: boolean
  /** How many there are at the source, when it says so. */
  total?: number
  /** Rows the source has and would not give. */
  miss?: number
  /** An empty list is an answer here, and not trouble at the source. */
  sure?: boolean
  /** Rows have no key of their own and are matched by what they say. */
  loose?: boolean
  /** The order at the source means something. */
  ordered?: boolean
  /** A field that no row fills is not mentioned at all, so a missing one is empty and not gone. */
  sparse?: boolean
  /** Only for the preview. */
  more?: boolean
  tabs?: string[]
  tab?: string
  ids?: string[]
  id?: string
}
export interface Ask {
  ws: string; uid: string; tz: string; ar: boolean
  conf: FeedConf; key: FeedKey
  /** Only enough for a look. */
  peek?: boolean
  /** Where the last reading ended, when only news is wanted. */
  mark?: string
  /** Column names the source had last time. */
  known?: string[]
  /** Fields the person wants, for sources that must be asked for each one. */
  want?: string[]
  step?: (n: number) => void
  stopped?: () => boolean
}
export interface Source { read: (a: Ask) => Promise<Haul>; /** Things to choose from before anything is read. */ pick?: (a: Ask) => Promise<{ id: string; name: string; hint?: string }[]>; /** Checks and tidies what the person typed. */ clean: (c: FeedConf, k: FeedKey) => { conf: FeedConf; key: FeedKey } }

/** What went wrong at the source, in a word the app knows, with the source's own words when they help. */
export class FeedErr extends Deny {
  detail?: string
  until?: number
  constructor(code: string, o: { detail?: string; until?: number } = {}) { super(code, 400); this.detail = o.detail; this.until = o.until }
}

/* ---------- asking ---------- */
export type Got = Awaited<ReturnType<typeof safeFetch>>
interface AskO { method?: string; headers?: Record<string, string>; body?: string; max?: number; ms?: number; /** An address from our own settings, on our own network. */ inside?: boolean }
export async function ask(url: string, o: AskO = {}): Promise<Got> {
  let r: Got
  const { inside, ...more } = o
  try {
    if (inside) {
      const f = await fetch(url, { method: o.method || 'GET', headers: o.headers, body: o.body, signal: AbortSignal.timeout(o.ms || 60000) })
      r = { status: f.status, headers: f.headers, body: Buffer.from(await f.arrayBuffer()), url }
    } else r = await safeFetch(url, { max: 30e6, ms: 45000, ...more })
  } catch (e) { if (e instanceof Deny) throw e; throw new FeedErr('feed_down') }
  if (r.status >= 200 && r.status < 300) return r
  const spent = r.headers.get('x-ratelimit-remaining') === '0', wait = +(r.headers.get('retry-after') || NaN), reset = +(r.headers.get('x-ratelimit-reset') || NaN)
  if (r.status === 429 || (r.status === 403 && (spent || Number.isFinite(wait)))) throw new FeedErr('feed_limit', { until: Number.isFinite(wait) ? Date.now() + wait * 1000 : Number.isFinite(reset) && reset > 1e9 ? reset * 1000 : undefined })
  if (r.status === 401 || r.status === 403) throw new FeedErr('feed_auth')
  if (r.status === 404 || r.status === 410) throw new FeedErr('feed_none')
  if (r.status >= 500) throw new FeedErr('feed_down')
  throw new FeedErr('feed_refused', { detail: said(r) })
}
/** The source's own explanation, as one plain line. */
function said(r: Got): string {
  try {
    const j = JSON.parse(r.body.toString('utf8'))
    const t = j.errorMessages?.join(' ') || (j.errors && !Array.isArray(j.errors) ? Object.values(j.errors).join(' ') : '') || j.message || j.error?.message || j.error || ''
    return String(t).replace(/\s+/g, ' ').trim().slice(0, 300)
  } catch { return '' }
}
export async function askJson(url: string, o: AskO = {}): Promise<{ j: any; r: Got }> {
  const r = await ask(url, { ...o, headers: { accept: 'application/json', ...o.headers } })
  try { return { j: JSON.parse(r.body.toString('utf8')), r } } catch { throw new FeedErr('feed_format') }
}
/** A web address the way people paste it: with or without https, and never with spaces around it. */
export function webUrl(s: string | undefined): URL {
  const t = String(s || '').trim().replace(/^webcals?:\/\//i, 'https://')
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t)
    if (!u.hostname.includes('.') && !process.env.ALLOW_LOCAL_FETCH) throw 0
    return u
  } catch { throw new FeedErr('feed_url') }
}
/** The address of the next part of a list, as many services give it in a header. */
export const nextLink = (h: Headers): string | null => /<([^>]+)>\s*;[^,]*\brel="?next"?/i.exec(h.get('link') || '')?.[1] || null

/* ---------- words into values ---------- */
/** A person as the source knows them. The email travels behind the name, to find the same person here. */
export const human = (name: string | null | undefined, email?: string | null) => (name || email || '').trim() + (email ? '\u0001' + email.trim().toLowerCase() : '')
const bare = (s: string) => s.replace(/\u0001.*$/, '')
const REAL = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d([.,]\d+)?)?\s?(Z|[+-]\d\d:?\d\d)$/
/** A moment given with its zone, as our own wall clock. Midnight in London is how many programs write a plain day. */
export function wallOf(raw: string | number, tz: string): string | null {
  const ms = typeof raw === 'number' ? (raw > 1e11 ? raw : raw * 1000) : Date.parse(raw.replace(/([+-]\d\d)(\d\d)$/, '$1:$2'))
  if (!Number.isFinite(ms) || ms <= 0 || ms > 4e12) return null
  if (ms % 86400000 === 0 && !(typeof raw === 'string' && /[+-](?!00:?00$)\d\d:?\d\d$/.test(raw))) return wallDay(ms)
  return wallTime(toWall(ms, isZone(tz) ? tz : 'UTC'))
}
export function whenOf(raw: Raw, o: { tz: string; order?: Order }): DateVal | null {
  if (raw == null || raw === '' || typeof raw === 'boolean' || Array.isArray(raw)) return null
  if (typeof raw === 'object') return raw.s ? raw : null
  if (typeof raw === 'number' || REAL.test(raw.trim())) { const s = wallOf(typeof raw === 'number' ? raw : raw.trim(), o.tz); return s ? { s } : null }
  return readDate(raw, { order: o.order })
}
export const inDays = (n: number) => wallDay(Date.now() + n * 86400000)
export function textOf(raw: Raw, ar: boolean): string {
  if (raw == null) return ''
  if (Array.isArray(raw)) return raw.map((x) => (typeof x === 'string' ? bare(x) : x.name || x.url)).join(ar ? '، ' : ', ')
  if (typeof raw === 'boolean') return raw ? (ar ? 'نعم' : 'Yes') : ar ? 'لا' : 'No'
  // An hour on the same day needs its date said once.
  if (typeof raw === 'object') return (raw.e && raw.e !== raw.s ? `${raw.s} → ${raw.e.slice(0, 10) === raw.s.slice(0, 10) ? raw.e.slice(11) : raw.e}` : raw.s).replace(/T/g, ' ')
  return bare(String(raw))
}
const parts = (raw: Raw, ar: boolean): string[] => (Array.isArray(raw) ? raw.map((x) => (typeof x === 'string' ? x : x.name)) : typeof raw === 'string' ? raw.split(/\s*[,،;\n]\s*/) : raw == null ? [] : [textOf(raw, ar)]).map((x) => x.trim()).filter(Boolean)
const words = (raw: Raw, ar: boolean) => parts(raw, ar).map(bare).filter(Boolean)
export interface FitO { tz: string; ar: boolean; order?: Order; /** The option for a word, by the word the source uses. */ opt: (x: Prop, name: string) => string | null; /** A member of the workspace, for a person written by human(). */ who: (s: string) => string | null }
/** One value from the source, the way its column here holds it. */
export function fit(x: Prop, raw: Raw, o: FitO): any {
  if (raw == null || raw === '' || (Array.isArray(raw) && !raw.length)) return null
  switch (x.type) {
    case 'title': return textOf(raw, o.ar).replace(/\s*\n\s*/g, ' ').slice(0, 2000)
    case 'text': case 'phone': return textOf(raw, o.ar).slice(0, 20000)
    case 'url': case 'email': { const t = Array.isArray(raw) && typeof raw[0] === 'object' ? raw[0].url : textOf(raw, o.ar); return t.trim().slice(0, 3000) }
    case 'number': {
      if (typeof raw === 'number') return raw
      if (typeof raw === 'boolean') return raw ? 1 : 0
      const t = textOf(raw, o.ar).trim(), n = parseNumber(t)
      return n == null ? null : x.num?.fmt === 'percent' && !/[%٪]/.test(t) ? n / 100 : /^\(.*\)$/.test(t) && n > 0 ? -n : n
    }
    case 'checkbox': return raw === true || (typeof raw === 'number' ? raw !== 0 : typeof raw === 'string' && (isYes(raw) || raw.trim() === '1'))
    case 'select': case 'status': { const w = Array.isArray(raw) ? words(raw, o.ar)[0] : textOf(raw, o.ar).trim(); return w ? o.opt(x, w) : null }
    case 'multi': { const l = [...new Set(words(raw, o.ar).map((w) => o.opt(x, w)).filter((w): w is string => !!w))]; return l.length ? l.slice(0, 100) : null }
    case 'date': return whenOf(raw, o)
    case 'person': { const l = [...new Set(parts(raw, o.ar).map(o.who).filter((w): w is string => !!w))]; return l.length ? l : null }
    case 'files': { const l = Array.isArray(raw) && typeof raw[0] === 'object' ? (raw as { url: string; name: string }[]) : words(raw, o.ar).flatMap((w) => w.split(/\s+/)).filter((w) => /^https?:/.test(w)).map((url) => ({ url, name: nameIn(url) })); return l.length ? l.slice(0, 100) : null }
  }
  return null
}
export const nameIn = (url: string) => { const t = url.split(/[?#]/)[0].split('/').pop() || url; try { return decodeURIComponent(t).slice(0, 200) } catch { return t.slice(0, 200) } }
/** Words made of tags, the way calendars and trackers send descriptions, as plain text. */
export function plain(s: string | null | undefined, max = 8000): string {
  let t = String(s || '')
  if (/<[a-z!/][^>]*>/i.test(t)) t = t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, '\n').replace(/<li[^>]*>/gi, '• ').replace(/<[^>]+>/g, '')
  t = t.replace(/&(nbsp|amp|lt|gt|quot|#39|#x27);/g, (_, e) => ({ nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"' } as Record<string, string>)[e] ?? "'")
  return t.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max)
}
/** The nearest of our colours to one written as #rrggbb. */
export function nearColor(hex: string | null | undefined): Color {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '')
  if (!m) return 'default'
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16)), top = Math.max(r, g, b), low = Math.min(r, g, b)
  if (top - low < 26) return 'gray'
  const hue = top === r ? ((g - b) / (top - low) + 6) % 6 : top === g ? (b - r) / (top - low) + 2 : (r - g) / (top - low) + 4, deg = hue * 60
  if (deg < 16 || deg >= 345) return 'red'
  if (deg < 42) return top < 160 ? 'brown' : 'orange'
  if (deg < 68) return 'yellow'
  if (deg < 170) return 'green'
  if (deg < 250) return 'blue'
  return deg < 292 ? 'purple' : 'pink'
}
