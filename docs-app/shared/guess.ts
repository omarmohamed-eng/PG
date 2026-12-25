// Reads dates and column types out of plain text, for files that come from other programs.
import type { DateVal, PropType, StatusGroup } from './types.ts'
import { addMonths, DAY, startOfDay, wallDay, wallTime } from './dates.ts'
import { fold } from './engine.ts'

export type Order = 'mdy' | 'dmy'
const MONTHS: string[][] = [
  ['january', 'jan', 'يناير', 'كانون الثاني', 'جانفي'], ['february', 'feb', 'فبراير', 'شباط', 'فيفري'], ['march', 'mar', 'مارس', 'اذار'], ['april', 'apr', 'ابريل', 'نيسان', 'افريل'], ['may', 'مايو', 'ايار', 'ماي'], ['june', 'jun', 'يونيو', 'يونيه', 'حزيران', 'جوان'],
  ['july', 'jul', 'يوليو', 'يوليه', 'تموز', 'جويليه'], ['august', 'aug', 'اغسطس', 'اب', 'اوت'], ['september', 'sep', 'sept', 'سبتمبر', 'ايلول'], ['october', 'oct', 'اكتوبر', 'تشرين الاول'], ['november', 'nov', 'نوفمبر', 'تشرين الثاني'], ['december', 'dec', 'ديسمبر', 'كانون الاول'],
]
const MONTH = new Map(MONTHS.flatMap((l, i) => l.map((x) => [fold(x), i] as [string, number])))
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))

const TIME = String.raw`(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*([ap]\.?m\.?|ص|م|صباحا|مساء)?`
const RE_ISO = new RegExp(String.raw`^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ,]+${TIME})?\s*(?:Z|[+-]\d\d:?\d\d)?$`, 'iu')
const RE_NUM = new RegExp(String.raw`^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:[ ,]+${TIME})?$`, 'iu')
const RE_WORD = new RegExp(String.raw`^(?:[\p{L}]+,? +)?(\p{L}[\p{L}\p{M}.]*(?: \p{L}[\p{L}\p{M}]*)?) (\d{1,2})(?:st|nd|rd|th)?(?:,? +(\d{4}))?(?:,? +(?:at )?${TIME})?$`, 'iu')
const RE_DAY = new RegExp(String.raw`^(?:[\p{L}]+,? +)?(\d{1,2})(?:st|nd|rd|th)?[ -](\p{L}[\p{L}\p{M}.]*(?: \p{L}[\p{L}\p{M}]*)?)[ -]?,? *(\d{4})?(?:,? +(?:at )?${TIME})?$`, 'iu')
const RE_TIME = new RegExp(`^${TIME}$`, 'iu')

const make = (y: number, m: number, d: number, h?: string, mi?: string, ap?: string): string | null => {
  if (m < 0 || m > 11 || d < 1 || d > 31) return null
  const day = Date.UTC(y, m, d)
  if (new Date(day).getUTCDate() !== d) return null
  if (h == null) return wallDay(day)
  let H = +h
  const pm = /^(p|م)/i.test(ap || ''), am = /^(a|ص)/i.test(ap || '')
  if (pm && H < 12) H += 12
  if (am && H === 12) H = 0
  return H > 23 || +mi! > 59 ? null : wallTime(day + H * 3600000 + +mi! * 60000)
}
function one(raw: string, now: number, order: Order, base?: string): string | null {
  const s = raw.trim()
  if (!s) return null
  let m: RegExpExecArray | null
  if ((m = RE_ISO.exec(s))) return make(+m[1], +m[2] - 1, +m[3], m[4], m[5], m[6])
  if ((m = RE_NUM.exec(s))) {
    const a = +m[1], b = +m[2], y = +m[3] < 100 ? 2000 + +m[3] : +m[3]
    const [mo, d] = a > 12 ? [b, a] : b > 12 ? [a, b] : order === 'mdy' ? [a, b] : [b, a]
    return make(y, mo - 1, d, m[4], m[5], m[6])
  }
  if ((m = RE_TIME.exec(s)) && base) { const d = new Date(Date.parse(base.slice(0, 10))); return make(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), m[1], m[2], m[3]) }
  const month = (x: string) => MONTH.get(fold(x.replace(/\.$/, ''))) ?? MONTH.get(fold(x.split(' ').pop()!.replace(/\.$/, '')))
  const year = (y: string | undefined, mo: number, d: number) => { if (y) return +y; const n = new Date(now), g = Date.UTC(n.getUTCFullYear(), mo, d); return n.getUTCFullYear() + (g - now > 183 * DAY ? -1 : now - g > 183 * DAY ? 1 : 0) }
  if ((m = RE_WORD.exec(s)) && month(m[1]) != null) { const mo = month(m[1])!; return make(year(m[3], mo, +m[2]), mo, +m[2], m[4], m[5], m[6]) }
  if ((m = RE_DAY.exec(s)) && month(m[2]) != null) { const mo = month(m[2])!; return make(year(m[3], mo, +m[1]), mo, +m[1], m[4], m[5], m[6]) }
  // Notion writes days near today in words.
  const w = /^(today|tomorrow|yesterday|now|(last|next|this) (\w+))(?:,? (?:at )?(\d{1,2}):(\d{2})\s*([ap]m)?)?$/i.exec(s)
  if (w) {
    const today = startOfDay(now), k = w[1].toLowerCase()
    let d: number | null = k === 'today' || k === 'now' ? today : k === 'tomorrow' ? today + DAY : k === 'yesterday' ? today - DAY : null
    if (d == null) {
      const i = DAYS.indexOf(w[3].toLowerCase()), dow = new Date(today).getUTCDay(), dir = w[2].toLowerCase()
      if (i >= 0) d = dir === 'last' ? today - (((dow - i + 7) % 7) || 7) * DAY : today + (((i - dow + 7) % 7) || (dir === 'next' ? 7 : 0)) * DAY
      else if (/^month$/i.test(w[3])) d = addMonths(today, dir === 'last' ? -1 : dir === 'next' ? 1 : 0)
    }
    if (d != null) { const x = new Date(d); return make(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate(), w[4], w[5], w[6]) }
  }
  return null
}
export function readDate(text: string, o: { now?: number; order?: Order } = {}): DateVal | null {
  const now = o.now ?? Date.now(), order = o.order || 'mdy'
  const s = digits(String(text || '')).replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/^@/, '').replace(/\((?:GMT|UTC)?[^)]*\)|\b(?:GMT|UTC)[+-]?\d*\b/gi, '').replace(/\s+/g, ' ').trim()
  if (!s || s.length > 90 || !/\d|day|now/i.test(s)) return null
  const whole = one(s, now, order)
  if (whole) return { s: whole }
  for (const re of [/\s*(?:→|←|⟶|⇒|->)\s*/, /\s+(?:–|—|-|to|until|الي|إلى|حتى)\s+/i, /\s*–\s*/]) {
    const p = s.split(re)
    if (p.length !== 2) continue
    // "3 – 5 August 2027" and "3 August – 5 August 2027": the first half borrows what it leaves out.
    const end = one(p[1], now, order)
    const a = end && /^\d{1,2}$/.test(p[0]) ? make(+end.slice(0, 4), +end.slice(5, 7) - 1, +p[0]) : one(end && /\p{L}/u.test(p[0]) && !/\d{4}/.test(p[0]) && /\d{4}/.test(p[1]) ? p[0] + ' ' + end.slice(0, 4) : p[0], now, order)
    const b = a && (end || one(p[1], now, order, a))
    if (a && b) return a <= b || a.slice(0, 10) === b.slice(0, 10) ? { s: a, ...(b !== a ? { e: b } : {}) } : { s: b, e: a }
  }
  return null
}
/** Whether 03/04/2027 in this column means March or April, from the rows that can only be read one way. */
export function dayOrder(vals: string[], d: Order = 'dmy'): Order {
  let mdy = 0, dmy = 0
  for (const v of vals) { const m = /^\s*(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(digits(v)); if (m) { if (+m[1] > 12) dmy++; else if (+m[2] > 12) mdy++ } }
  return mdy === dmy ? d : mdy > dmy ? 'mdy' : 'dmy'
}

const YES = /^(yes|true|نعم|صح|✓|✔|☑|x)$/i, NO = /^(no|false|لا|غلط|☐)$/i
const URL_ = /^(https?:\/\/|www\.)\S+$/i, MAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/
const NUM = /^\(?[-+]?\s?(?:[$€£¥₹]|SAR|SR|EGP|AED|USD|EUR|ر\.?س\.?|ج\.?م\.?)?\s?[-+]?(\d{1,3}([,٬]\d{3})+|\d+)([.٫]\d+)?\s?(%|٪|SAR|SR|EGP|AED|USD|EUR|ر\.?س\.?|ج\.?م\.?|ريال|جنيه)?\)?$/i
const NAMES = {
  phone: /phone|mobile|whats?app|\btel\b|تليفون|تلفون|موبايل|جوال|هاتف|واتس/i, status: /^(status|stage|state|progress|phase)$|^(ال)?حالة|^(ال)?مرحلة|^(ال)?وضع$/i, multi: /tags?$|labels?$|categories|skills|channels|topics|types$|وسوم|تصنيفات|قنوات|كلمات|مهارات/i,
  select: /^(priority|type|category|channel|team|department|level|severity|source|city|country|gender|plan|size|area|project|client|section)$|^(ال)?(أولوية|اولوية|نوع|تصنيف|فئة|قناة|فريق|قسم|مستوى|مصدر|مدينة|دولة|جنس|خطة|عميل|مشروع)$/i,
}
const DONE = /\b(done|complete[d]?|finished|closed|shipped|published|sent|paid|approved|delivered|resolved|won|lost|cancell?ed|archived|launched|live)\b|^(خلص|تم|منته|مكتمل|اتبعت|اتقفل|مقفول|نشر|منشور|مدفوع|ملغ|اتلغى|وصل)/i
const TODO = /\b(not started|to[- ]?do|backlog|open|new|idea|planned|upcoming|pending|next up|draft|inbox|not yet)\b|^(لسه|جديد|فكرة|مخطط|معلق|في الانتظار|لم يبدأ|قادم|مسودة)/i
export const statusGroup = (n: string): StatusGroup => (TODO.test(n) ? 'todo' : DONE.test(n) ? 'done' : 'doing')

export interface Guess { type: PropType; fmt?: string; order?: Order; opts?: string[] }
/** The column type that fits every value, or plain text when nothing does. */
export function guessColumn(name: string, vals: string[], o: { order?: Order } = {}): Guess {
  const f = vals.map((v) => digits(String(v ?? '')).trim()).filter(Boolean)
  if (!f.length) return { type: 'text' }
  const every = (re: RegExp) => f.every((v) => re.test(v))
  if (f.every((v) => YES.test(v) || NO.test(v)) && (f.length === vals.length || f.some((v) => NO.test(v))) && !(f.length < 3 && f.length < vals.length)) return { type: 'checkbox' }
  if (every(URL_)) return { type: 'url' }
  if (every(MAIL)) return { type: 'email' }
  if (every(/^\+?[\d\s().-]{7,20}$/) && (NAMES.phone.test(name) || f.every((v) => /^(\+|00|0\d)/.test(v) && v.replace(/\D/g, '').length >= 9))) return { type: 'phone' }
  if (every(NUM) && !f.some((v) => /^0\d/.test(v))) {
    const cur: [RegExp, string][] = [[/%|٪/, 'percent'], [/\$|USD/i, 'usd'], [/€|EUR/i, 'eur'], [/£/, 'gbp'], [/SAR|SR|ر\.?س|ريال/i, 'sar'], [/EGP|ج\.?م|جنيه/i, 'egp'], [/AED/i, 'aed'], [/₹/, 'inr']]
    const c = cur.find(([re]) => f.filter((v) => re.test(v)).length > f.length / 2)
    return { type: 'number', fmt: c?.[1] || (f.some((v) => /\d[,٬]\d{3}/.test(v)) ? 'commas' : undefined) }
  }
  const order = dayOrder(f, o.order)
  if (f.filter((v) => readDate(v, { order })).length >= f.length * 0.95) return { type: 'date', order }
  if (f.some((v) => v.length > 200 || v.includes('\n'))) return { type: 'text' }
  const parts = f.map((v) => v.split(/\s*[,،]\s*/).filter(Boolean)), flat = parts.flat(), uniq = new Set(flat.map(fold)), whole = new Set(f.map(fold))
  const short = (l: string[], n: number) => l.every((x) => x.length <= n)
  if (parts.some((p) => p.length > 1) && short(flat, 40) && uniq.size <= 60 && (NAMES.multi.test(name) || (f.length >= 4 && uniq.size <= flat.length * 0.6))) return { type: 'multi', opts: once(flat) }
  if (short(f, 60) && whole.size <= 40 && (NAMES.status.test(name) || NAMES.select.test(name) || (f.length >= 4 && whole.size <= f.length * 0.5))) return { type: NAMES.status.test(name) ? 'status' : 'select', opts: once(f) }
  return { type: 'text' }
}
const once = (l: string[]) => { const m = new Map<string, string>(); for (const x of l) if (!m.has(fold(x))) m.set(fold(x), x); return [...m.values()] }
export const isYes = (v: string) => YES.test(v.trim())
