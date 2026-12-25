// Dates are kept as wall-clock text ("2027-01-04" or "2027-01-04T10:30") so a date never shifts
// when someone opens the page from another country. Arithmetic treats that text as if it were UTC.
import type { DateVal } from './types.ts'

export const DAY = 86400000

export function parseWall(s: string | undefined | null): number | null {
  if (!s) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s)
  if (!m) return null
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0))
}
const p2 = (n: number) => String(n).padStart(2, '0')
export function wallDay(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getUTCFullYear()).padStart(4, '0')}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`
}
export function wallTime(ms: number): string {
  const d = new Date(ms)
  return `${wallDay(ms)}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`
}
export const hasTime = (s?: string | null) => !!s && s.length > 10

/** Making a clock for a zone is slow, so each one is kept. */
const CLOCKS = new Map<string, Intl.DateTimeFormat | null>()
function clockOf(tz: string): Intl.DateTimeFormat | null {
  let f = CLOCKS.get(tz)
  if (f !== undefined) return f
  try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) } catch { f = null }
  if (CLOCKS.size > 700) CLOCKS.clear()
  CLOCKS.set(tz, f)
  return f
}
export const isZone = (tz: string) => !!clockOf(tz)
/** The wall clock of a real moment in a time zone. */
export function toWall(ts: number, tz: string): number {
  const f = clockOf(tz)
  if (!f || !Number.isFinite(ts)) return ts
  const p: Record<string, number> = {}
  for (const x of f.formatToParts(ts)) p[x.type] = +x.value
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
}
/** The real moment of a wall clock in a time zone. */
export function fromWall(wall: number, tz: string): number {
  let ts = wall - (toWall(wall, tz) - wall)
  ts = wall - (toWall(ts, tz) - ts)
  return ts
}

export const startOfDay = (ms: number) => Math.floor(ms / DAY) * DAY
/** First day of the week that holds this day. weekStart: 0 Sunday, 1 Monday, 6 Saturday. */
export function startOfWeek(ms: number, weekStart = 0): number {
  const d = startOfDay(ms)
  const dow = new Date(d).getUTCDay()
  return d - ((dow - weekStart + 7) % 7) * DAY
}
export function startOfMonth(ms: number): number {
  const d = new Date(ms)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)
}
export function startOfYear(ms: number): number {
  return Date.UTC(new Date(ms).getUTCFullYear(), 0, 1)
}
export function startOfQuarter(ms: number): number {
  const d = new Date(ms)
  return Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1)
}

export type Unit = 'years' | 'quarters' | 'months' | 'weeks' | 'days' | 'hours' | 'minutes'
export function normUnit(u: string): Unit {
  const k = String(u || 'days').toLowerCase().replace(/s$/, '')
  return ({ year: 'years', quarter: 'quarters', month: 'months', week: 'weeks', day: 'days', hour: 'hours', minute: 'minutes' } as any)[k] || 'days'
}
export function addMonths(ms: number, n: number): number {
  const d = new Date(ms)
  const day = d.getUTCDate()
  const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)
  const last = new Date(Date.UTC(new Date(first).getUTCFullYear(), new Date(first).getUTCMonth() + 1, 0)).getUTCDate()
  return first + (Math.min(day, last) - 1) * DAY + (ms - startOfDay(ms))
}
export function addUnit(ms: number, n: number, u: Unit): number {
  switch (u) {
    case 'years': return addMonths(ms, n * 12)
    case 'quarters': return addMonths(ms, n * 3)
    case 'months': return addMonths(ms, n)
    case 'weeks': return ms + n * 7 * DAY
    case 'days': return ms + n * DAY
    case 'hours': return ms + n * 3600000
    case 'minutes': return ms + n * 60000
  }
}
export function between(a: number, b: number, u: Unit): number {
  const diff = a - b
  switch (u) {
    case 'minutes': return Math.trunc(diff / 60000)
    case 'hours': return Math.trunc(diff / 3600000)
    case 'days': return Math.trunc(diff / DAY)
    case 'weeks': return Math.trunc(diff / (7 * DAY))
    default: {
      const sign = diff < 0 ? -1 : 1
      const [lo, hi] = diff < 0 ? [a, b] : [b, a]
      const x = new Date(lo), y = new Date(hi)
      let m = (y.getUTCFullYear() - x.getUTCFullYear()) * 12 + y.getUTCMonth() - x.getUTCMonth()
      if (addMonths(lo, m) > hi) m--
      const r = u === 'years' ? Math.trunc(m / 12) : u === 'quarters' ? Math.trunc(m / 3) : m
      return r ? sign * r : 0
    }
  }
}
export function isoWeek(ms: number): number {
  const d = new Date(startOfDay(ms))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const y0 = Date.UTC(d.getUTCFullYear(), 0, 1)
  return Math.ceil(((d.getTime() - y0) / DAY + 1) / 7)
}

const AR_M = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
const EN_M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const AR_D = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
const EN_D = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const monthName = (m: number, lang = 'ar', short = false) => (lang === 'ar' ? AR_M[m] : short ? EN_M[m].slice(0, 3) : EN_M[m])
export const dayName = (d: number, lang = 'ar', short = false) => (lang === 'ar' ? (short ? AR_D[d].slice(2) : AR_D[d]) : short ? EN_D[d].slice(0, 3) : EN_D[d])

export function clock(ms: number, lang = 'ar', h24 = false): string {
  const d = new Date(ms)
  const h = d.getUTCHours(), m = p2(d.getUTCMinutes())
  if (h24) return `${p2(h)}:${m}`
  const h12 = h % 12 || 12
  return lang === 'ar' ? `${h12}:${m} ${h < 12 ? 'ص' : 'م'}` : `${h12}:${m} ${h < 12 ? 'AM' : 'PM'}`
}

export function hijri(ms: number, lang = 'ar'): string {
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-islamic-umalqura-nu-latn' : 'en-u-ca-islamic-umalqura', {
      timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric',
    }).format(new Date(ms))
  } catch {
    return ''
  }
}

export function relDay(ms: number, now: number, lang = 'ar'): string | null {
  const n = Math.round((startOfDay(ms) - startOfDay(now)) / DAY)
  if (lang === 'ar') {
    if (n === 0) return 'النهارده'
    if (n === 1) return 'بكرة'
    if (n === -1) return 'امبارح'
    if (n > 1 && n < 7) return dayName(new Date(ms).getUTCDay(), 'ar') + ' الجاي'
    if (n < -1 && n > -7) return dayName(new Date(ms).getUTCDay(), 'ar') + ' اللي فات'
  } else {
    if (n === 0) return 'Today'
    if (n === 1) return 'Tomorrow'
    if (n === -1) return 'Yesterday'
    if (n > 1 && n < 7) return 'Next ' + dayName(new Date(ms).getUTCDay(), 'en')
    if (n < -1 && n > -7) return 'Last ' + dayName(new Date(ms).getUTCDay(), 'en')
  }
  return null
}

export interface DateFmt { fmt?: string; h24?: boolean; hijri?: boolean; /** On cards: leaves the year out when the date is close enough to be clear without it. */ near?: boolean }
export function fmtDay(ms: number, now: number, lang = 'ar', f: DateFmt = {}): string {
  const d = new Date(ms)
  const D = d.getUTCDate(), M = d.getUTCMonth(), Y = d.getUTCFullYear()
  let s: string
  switch (f.fmt) {
    case 'mdy': s = `${p2(M + 1)}/${p2(D)}/${Y}`; break
    case 'dmy': s = `${p2(D)}/${p2(M + 1)}/${Y}`; break
    case 'ymd': s = `${Y}/${p2(M + 1)}/${p2(D)}`; break
    case 'relative': s = relDay(ms, now, lang) || fmtDay(ms, now, lang, {}); break
    case 'full': s = lang === 'ar' ? `${D} ${AR_M[M]} ${Y}` : `${EN_M[M]} ${D}, ${Y}`; break
    default: {
      const sameYear = new Date(now).getUTCFullYear() === Y || (!!f.near && Math.abs(ms - now) < 200 * DAY)
      s = lang === 'ar' ? `${D} ${AR_M[M]}${sameYear ? '' : ' ' + Y}` : `${EN_M[M].slice(0, 3)} ${D}${sameYear ? '' : ', ' + Y}`
    }
  }
  return f.hijri ? `${s} (${hijri(ms, lang)})` : s
}
export function fmtDate(v: DateVal | null | undefined, now: number, lang = 'ar', f: DateFmt = {}): string {
  if (!v || !v.s) return ''
  const one = (s: string) => {
    const ms = parseWall(s)
    if (ms == null) return ''
    return fmtDay(ms, now, lang, f) + (hasTime(s) ? ' ' + clock(ms, lang, f.h24) : '')
  }
  if (!v.e || v.e === v.s) return one(v.s)
  const a = parseWall(v.s), b = parseWall(v.e), arrow = lang === 'ar' ? ' ← ' : ' → '
  if (hasTime(v.s) && hasTime(v.e) && v.s.slice(0, 10) === v.e.slice(0, 10)) return `${one(v.s)}${arrow}${clock(b!, lang, f.h24)}`
  if (a != null && b != null && !hasTime(v.s) && !hasTime(v.e) && !f.hijri && [undefined, '', 'short', 'full'].includes(f.fmt) && v.s.slice(0, 4) === v.e.slice(0, 4)) {
    // Days of one month share its name, and days of one year share the year: 11 – 13 January 2027.
    const x = new Date(a).getUTCDate(), y = new Date(b).getUTCDate(), last = fmtDay(b, now, lang, f), year = / ?,? \d{4}$/
    if (v.s.slice(0, 7) !== v.e.slice(0, 7)) return `${fmtDay(a, now, lang, f).replace(year, '')} – ${last}`
    return lang === 'ar' ? `${x} – ${last}` : last.replace(new RegExp(`\\b${y}\\b`), `${x} – ${y}`)
  }
  return `${one(v.s)}${arrow}${one(v.e)}`
}

/** formatDate() in formulas: the Moment-style tokens people use in Notion. */
export function fmtTokens(ms: number, fmt: string, lang = 'en'): string {
  const d = new Date(ms)
  const D = d.getUTCDate(), M = d.getUTCMonth(), Y = d.getUTCFullYear(), H = d.getUTCHours(), m = d.getUTCMinutes(), s = d.getUTCSeconds(), w = d.getUTCDay()
  const ord = (n: number) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th')
  const pre: Record<string, string> = { LLLL: 'dddd, MMMM D, YYYY h:mm A', LLL: 'MMMM D, YYYY h:mm A', LL: 'MMMM D, YYYY', L: 'MM/DD/YYYY', LTS: 'h:mm:ss A', LT: 'h:mm A' }
  fmt = fmt.replace(/\[[^\]]*\]|LTS|LT|L{1,4}/g, (x) => (x[0] === '[' ? x : pre[x] || x))
  return fmt.replace(/\[([^\]]*)\]|YYYY|YY|Y|MMMM|MMM|MM|Mo|M|Qo|Q|DDDD|DDDo|DDD|DD|Do|D|dddd|ddd|dd|do|d|E|e|WW|Wo|W|ww|w|HH|H|hh|h|kk|k|mm|m|ss|s|A|a|x|X/g, (t, lit) => {
    if (lit !== undefined) return lit
    const doy = Math.floor((startOfDay(ms) - Date.UTC(Y, 0, 1)) / DAY) + 1
    switch (t) {
      case 'YYYY': case 'Y': return String(Y)
      case 'YY': return p2(Y % 100)
      case 'MMMM': return monthName(M, lang)
      case 'MMM': return monthName(M, lang, true)
      case 'MM': return p2(M + 1)
      case 'M': return String(M + 1)
      case 'Mo': return ord(M + 1)
      case 'Q': return String(Math.floor(M / 3) + 1)
      case 'Qo': return ord(Math.floor(M / 3) + 1)
      case 'DDDD': return String(doy).padStart(3, '0')
      case 'DDD': return String(doy)
      case 'DDDo': return ord(doy)
      case 'DD': return p2(D)
      case 'D': return String(D)
      case 'Do': return ord(D)
      case 'dddd': return dayName(w, lang)
      case 'ddd': return dayName(w, lang, true)
      case 'dd': return lang === 'ar' ? dayName(w, 'ar') : dayName(w, 'en').slice(0, 2)
      case 'do': return ord(w)
      case 'd': case 'e': return String(w)
      case 'E': return String(w || 7)
      case 'W': case 'w': return String(isoWeek(ms))
      case 'WW': case 'ww': return p2(isoWeek(ms))
      case 'Wo': return ord(isoWeek(ms))
      case 'HH': return p2(H)
      case 'H': return String(H)
      case 'hh': return p2(H % 12 || 12)
      case 'h': return String(H % 12 || 12)
      case 'kk': return p2(H || 24)
      case 'k': return String(H || 24)
      case 'mm': return p2(m)
      case 'm': return String(m)
      case 'ss': return p2(s)
      case 's': return String(s)
      case 'A': return lang === 'ar' ? (H < 12 ? 'ص' : 'م') : H < 12 ? 'AM' : 'PM'
      case 'a': return lang === 'ar' ? (H < 12 ? 'ص' : 'م') : H < 12 ? 'am' : 'pm'
      case 'x': return String(ms)
      case 'X': return String(Math.floor(ms / 1000))
    }
    return t
  })
}
