// Reading, filtering, sorting, grouping and adding up database rows. Runs in the browser and on the server.
import type { AggFn, DateVal, FilterGroup, FilterLeaf, GroupBy, Opt, Prop, Row, Sort, User, ViewCfg } from './types.ts'
import { DAY, addMonths, addUnit, dayName, fmtDate, fmtDay, monthName, parseWall, startOfDay, startOfMonth, startOfQuarter, startOfWeek, startOfYear, toWall, wallDay, wallTime } from './dates.ts'
import { fmtNumber, showNumber } from './numbers.ts'

export interface Env {
  me?: string | null
  now: number
  lang: string
  tz: string
  weekStart: number
  user(id: string): User | undefined
  page(id: string): { title: string; icon?: any } | undefined
}

/** What a column holds once worked out: formulas and rollups say it in their result, others by type. */
export type Kind = 'text' | 'number' | 'select' | 'multi' | 'status' | 'date' | 'person' | 'files' | 'checkbox' | 'relation' | 'none'

export function rawValue(p: Prop, r: Row): any {
  switch (p.type) {
    case 'title': return r.title
    case 'formula': case 'rollup': return r.c?.[p.id] ?? null
    case 'created_time': return { ts: r.ct }
    case 'edited_time': return { ts: r.et }
    case 'created_by': return r.cb ? [r.cb] : []
    case 'edited_by': return r.eb ? [r.eb] : []
    case 'uid': return r.num ?? null
    case 'verification': return r.verify && (!r.verify.until || r.verify.until > Date.now())
    default: return r.props?.[p.id] ?? null
  }
}

export function kindOf(p: Prop, v?: any): Kind {
  switch (p.type) {
    case 'number': case 'uid': return 'number'
    case 'select': return 'select'
    case 'status': return 'status'
    case 'multi': return 'multi'
    case 'date': case 'created_time': case 'edited_time': return 'date'
    case 'person': case 'created_by': case 'edited_by': return 'person'
    case 'files': return 'files'
    case 'checkbox': case 'verification': return 'checkbox'
    case 'relation': return 'relation'
    case 'button': return 'none'
    case 'formula': case 'rollup': {
      if (typeof v === 'number') return 'number'
      if (typeof v === 'boolean') return 'checkbox'
      if (v && v.k === 'date') return 'date'
      if (Array.isArray(v) && v[0]?.k === 'person') return 'person'
      return 'text'
    }
    default: return 'text'
  }
}
/** Kind of a formula or rollup column, read from its first filled row. */
export function columnKind(p: Prop, rows: Row[]): Kind {
  if (p.type !== 'formula' && p.type !== 'rollup') return kindOf(p)
  for (const r of rows) {
    const v = rawValue(p, r)
    if (v != null && v !== '') return kindOf(p, v)
  }
  return 'text'
}

export function dateOf(p: Prop, r: Row, env: Env): { s: number; e: number; time: boolean } | null {
  const v = rawValue(p, r)
  if (!v) return null
  if (v.ts != null) { const w = toWall(v.ts, env.tz); return { s: w, e: w, time: true } }
  if (v.k === 'date') return { s: v.s, e: v.e ?? v.s, time: !!v.t }
  if (v.s) {
    const s = parseWall(v.s)
    if (s == null) return null
    return { s, e: v.e ? parseWall(v.e) ?? s : s, time: v.s.length > 10 }
  }
  return null
}
export function dateValOf(p: Prop, r: Row, env: Env): DateVal | null {
  const d = dateOf(p, r, env)
  if (!d) return null
  const f = d.time ? wallTime : wallDay
  return d.e !== d.s ? { s: f(d.s), e: f(d.e) } : { s: f(d.s) }
}

export const optOf = (p: Prop, id: any): Opt | undefined => p.opts?.find((o) => o.id === id)

export function computedText(v: any, env: Env): string {
  if (v == null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number') return fmtNumber(v)
  if (typeof v === 'boolean') return v ? '✓' : ''
  if (Array.isArray(v)) return v.map((x) => computedText(x, env)).filter(Boolean).join(', ')
  if (v.k === 'date') { const f = v.t ? wallTime : wallDay; return fmtDate({ s: f(v.s), ...(v.e != null ? { e: f(v.e) } : {}) }, env.now, env.lang, {}) }
  if (v.k === 'person') return v.name
  if (v.k === 'page') return env.page(v.id)?.title || ''
  if (v.k === 'rich') return v.parts.map((p: any) => p.x).join('')
  if (v.k === 'opt') return v.name
  if (v.name) return v.name
  return ''
}

export function cellText(p: Prop, r: Row, env: Env): string {
  const v = rawValue(p, r)
  if (v == null) return ''
  switch (p.type) {
    case 'number': return fmtNumber(v, p.num?.fmt, p.num?.dec, env.lang)
    case 'select': case 'status': return optOf(p, v)?.name || ''
    case 'multi': return (v as string[]).map((x) => optOf(p, x)?.name || '').filter(Boolean).join(', ')
    case 'date': return fmtDate(v, env.now, env.lang, p.date)
    case 'created_time': case 'edited_time': { const w = toWall(v.ts, env.tz); return fmtDate({ s: wallTime(w) }, env.now, env.lang, p.date) }
    case 'person': case 'created_by': case 'edited_by': return (v as string[]).map((x) => env.user(x)?.name || '').filter(Boolean).join(', ')
    case 'files': return (v as any[]).map((x) => x.name).join(', ')
    case 'checkbox': case 'verification': return v ? '✓' : ''
    case 'relation': return (v as string[]).map((x) => env.page(x)?.title || '').filter(Boolean).join(', ')
    case 'uid': return p.uid?.prefix ? `${p.uid.prefix}-${v}` : String(v)
    case 'place': return v.name || v.addr || ''
    case 'formula': case 'rollup':
      if (typeof v === 'number') return fmtNumber(v, p.rollup?.fn.startsWith('percent') ? 'percent' : p.num?.fmt, p.num?.dec, env.lang)
      return computedText(v, env)
    default: return String(v)
  }
}

export function isBlank(p: Prop, r: Row): boolean {
  const v = rawValue(p, r)
  if (v == null || v === '') return true
  if (Array.isArray(v)) return !v.length
  if (p.type === 'checkbox' || p.type === 'verification') return !v
  if (v.k === 'rich') return v.parts.every((x: any) => !x.x)
  return false
}

/* ---------- filters ---------- */
export const CONDS: Record<Kind, string[]> = {
  text: ['is', 'is_not', 'contains', 'not_contains', 'starts', 'ends', 'empty', 'not_empty'],
  number: ['eq', 'neq', 'gt', 'lt', 'gte', 'lte', 'empty', 'not_empty'],
  select: ['in', 'not_in', 'empty', 'not_empty'],
  status: ['in', 'not_in', 'empty', 'not_empty'],
  multi: ['in', 'not_in', 'all', 'empty', 'not_empty'],
  date: ['on', 'before', 'after', 'on_before', 'on_after', 'between', 'rel', 'empty', 'not_empty'],
  person: ['in', 'not_in', 'empty', 'not_empty'],
  relation: ['in', 'not_in', 'empty', 'not_empty'],
  files: ['empty', 'not_empty'],
  checkbox: ['checked', 'unchecked'],
  none: [],
}

/** Dates in filters can be fixed ("2027-01-04") or move with the calendar ("today", "+7d", "week"). */
export function resolveDay(v: any, env: Env): [number, number] | null {
  if (v == null || v === '') return null
  const today = startOfDay(env.now)
  if (typeof v === 'object' && v.s) { const s = parseWall(v.s); return s == null ? null : [startOfDay(s), startOfDay(v.e ? parseWall(v.e) ?? s : s)] }
  if (typeof v !== 'string') return null
  switch (v) {
    case 'today': return [today, today]
    case 'tomorrow': return [today + DAY, today + DAY]
    case 'yesterday': return [today - DAY, today - DAY]
    case 'week_ago': return [today - 7 * DAY, today - 7 * DAY]
    case 'week_later': return [today + 7 * DAY, today + 7 * DAY]
    case 'month_ago': return [addMonths(today, -1), addMonths(today, -1)]
    case 'month_later': return [addMonths(today, 1), addMonths(today, 1)]
  }
  const s = parseWall(v)
  return s == null ? null : [startOfDay(s), startOfDay(s)]
}
export function relRange(v: any, env: Env): [number, number] {
  const today = startOfDay(env.now)
  const { dir = 'this', n = 1, unit = 'week' } = v || {}
  const start = unit === 'day' ? today : unit === 'week' ? startOfWeek(today, env.weekStart) : unit === 'month' ? startOfMonth(today) : unit === 'quarter' ? startOfQuarter(today) : startOfYear(today)
  if (dir === 'this') return [start, addUnit(start, 1, (unit + 's') as any) - DAY]
  if (dir === 'past') return [addUnit(today, -n, (unit + 's') as any), today]
  return [today, addUnit(today, n, (unit + 's') as any)]
}
const norm = (s: string) => fold(s)
/** Arabic and Latin letters without marks, and one kind of digits, so "احمد" finds "أحمد" and "2027" finds "٢٠٢٧". */
export function fold(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15))
}

/** Whether a rule says enough to be used. A filter with no value yet lets everything through; a colour rule must not. */
export const leafReady = (f: FilterLeaf) => ['empty', 'not_empty', 'checked', 'unchecked', 'rel'].includes(f.c) || !(f.v == null || f.v === '' || (Array.isArray(f.v) && !f.v.length))
export function leafOk(f: FilterLeaf, props: Prop[], r: Row, env: Env): boolean {
  const p = props.find((x) => x.id === f.p)
  if (!p) return true
  const raw = rawValue(p, r)
  if (f.c === 'empty') return isBlank(p, r)
  if (f.c === 'not_empty') return !isBlank(p, r)
  if (f.c === 'checked') return !!raw
  if (f.c === 'unchecked') return !raw
  let k = kindOf(p, raw)
  if (['formula', 'rollup'].includes(p.type) && raw == null && ['eq', 'neq', 'gt', 'lt', 'gte', 'lte'].includes(f.c)) k = 'number'
  const v = f.v
  if (['on', 'before', 'after', 'on_before', 'on_after', 'between', 'rel'].includes(f.c)) {
    if (f.c !== 'rel' && (v == null || v === '')) return true
    const d = dateOf(p, r, env)
    if (!d) return false
    const s = startOfDay(d.s), e = startOfDay(d.e)
    if (f.c === 'rel') { const [a, b] = relRange(v, env); return s <= b && e >= a }
    const q = resolveDay(v, env)
    if (!q) return true
    switch (f.c) {
      case 'on': return s <= q[0] && e >= q[0]
      case 'before': return s < q[0]
      case 'after': return s > q[0]
      case 'on_before': return s <= q[0]
      case 'on_after': return s >= q[0]
      case 'between': return s >= q[0] && s <= q[1]
    }
  }
  if (['eq', 'neq', 'gt', 'lt', 'gte', 'lte'].includes(f.c)) {
    if (v == null || v === '') return true
    const n = typeof raw === 'number' ? raw : raw == null || raw === '' ? null : Number(raw)
    const w = Number(v)
    if (f.c === 'neq') return n !== w
    if (n == null || Number.isNaN(n)) return false
    return f.c === 'eq' ? n === w : f.c === 'gt' ? n > w : f.c === 'lt' ? n < w : f.c === 'gte' ? n >= w : n <= w
  }
  if (['in', 'not_in', 'all'].includes(f.c)) {
    const want = (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]).map((x: any) => (x === 'me' ? env.me : x))
    if (!want.length) return true
    let have: any[] = Array.isArray(raw) ? raw.map((x: any) => (x && x.id && x.k === 'person' ? x.id : x)) : raw == null ? [] : [raw]
    if (k === 'text' && ['formula', 'rollup'].includes(p.type)) have = [computedText(raw, env)]
    if (p.type === 'status') {
      const o = optOf(p, raw)
      if (o?.group) have.push('g:' + o.group)
    }
    const any = want.some((x: any) => have.includes(x))
    return f.c === 'in' ? any : f.c === 'not_in' ? !any : want.every((x: any) => have.includes(x))
  }
  const q = v == null ? '' : norm(String(v))
  if (!q) return true
  const t = norm(cellText(p, r, env))
  switch (f.c) {
    case 'is': return t === q
    case 'is_not': return t !== q
    case 'contains': return t.includes(q)
    case 'not_contains': return !t.includes(q)
    case 'starts': return t.startsWith(q)
    case 'ends': return t.endsWith(q)
  }
  return true
}
export const isGroup = (f: any): f is FilterGroup => !!f && Array.isArray(f.items)
export function filterOk(f: FilterGroup | undefined | null, props: Prop[], r: Row, env: Env): boolean {
  if (!f || !f.items?.length) return true
  const t = (x: FilterLeaf | FilterGroup) => (isGroup(x) ? filterOk(x, props, r, env) : leafOk(x, props, r, env))
  return f.op === 'or' ? f.items.some(t) : f.items.every(t)
}

/** The rows a view shows, in its order: those that pass its filter and the chips above it. */
export function rowsIn(cfg: Pick<ViewCfg, 'filter' | 'quick' | 'sorts'>, props: Prop[], rows: Row[], env: Env): Row[] {
  const l = rows.filter((r) => filterOk(cfg.filter, props, r, env) && (cfg.quick || []).every((q) => leafOk(q, props, r, env)))
  return cfg.sorts?.length ? sortRows(l, cfg.sorts, props, env) : l
}

/* ---------- sorting ---------- */
export function sortKey(p: Prop, r: Row, env: Env): number | string | null {
  const v = rawValue(p, r)
  if (isBlank(p, r) && p.type !== 'checkbox') return null
  switch (kindOf(p, v)) {
    case 'number': return typeof v === 'number' ? v : Number(v)
    case 'checkbox': return v ? 1 : 0
    case 'date': return dateOf(p, r, env)?.s ?? null
    case 'select': case 'status': { const i = p.opts?.findIndex((o) => o.id === v) ?? -1; return i < 0 ? null : i }
    case 'multi': { const i = p.opts?.findIndex((o) => o.id === v[0]) ?? -1; return i < 0 ? null : i }
    default: return cellText(p, r, env)
  }
}
const coll = new Intl.Collator(['ar', 'en'], { numeric: true, sensitivity: 'base' })
export function sortRows(rows: Row[], sorts: Sort[] | undefined, props: Prop[], env: Env): Row[] {
  const ss = (sorts || []).map((s) => ({ p: props.find((x) => x.id === s.p), d: s.d })).filter((s) => s.p) as { p: Prop; d: 'asc' | 'desc' }[]
  const byPos = (a: Row, b: Row) => (a.pos < b.pos ? -1 : a.pos > b.pos ? 1 : a.ct - b.ct)
  if (!ss.length) return [...rows].sort(byPos)
  const keys = new Map(rows.map((r) => [r.id, ss.map((s) => sortKey(s.p, r, env))]))
  return [...rows].sort((a, b) => {
    const ka = keys.get(a.id)!, kb = keys.get(b.id)!
    for (let i = 0; i < ss.length; i++) {
      const x = ka[i], y = kb[i]
      // Empty cells stay at the end whichever way the column is sorted.
      if (x == null || y == null) { if (x === y) continue; return x == null ? 1 : -1 }
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : coll.compare(String(x), String(y))
      if (c) return ss[i].d === 'desc' ? -c : c
    }
    return byPos(a, b)
  })
}

/* ---------- groups ---------- */
export interface Group { key: string; name: string; color?: string; rows: Row[]; opt?: Opt; person?: string; page?: string; val?: any; icon?: any }

export function groupKeys(p: Prop, g: GroupBy, r: Row, env: Env): string[] {
  if (isBlank(p, r) && p.type !== 'checkbox' && p.type !== 'verification') return ['']
  const v = rawValue(p, r)
  switch (kindOf(p, v)) {
    case 'checkbox': return [v ? '1' : '0']
    case 'select': return [v]
    case 'status': return [g.by === 'group' ? 'g:' + (optOf(p, v)?.group || 'todo') : v]
    case 'multi': case 'relation': return v
    case 'person': return v.map((x: any) => x?.id || x)
    case 'number': {
      if (!g.range) return [String(v)]
      const { from, to, step } = g.range
      if (v < from) return ['<' + from]
      if (v >= to) return ['>' + to]
      const i = Math.floor((v - from) / step)
      return [`${from + i * step}..${Math.min(to, from + (i + 1) * step)}`]
    }
    case 'date': {
      const d = dateOf(p, r, env)!
      const s = startOfDay(d.s)
      switch (g.by) {
        case 'day': return [wallDay(s)]
        case 'week': return ['w' + wallDay(startOfWeek(s, env.weekStart))]
        case 'quarter': return ['q' + wallDay(startOfQuarter(s))]
        case 'year': return ['y' + wallDay(startOfYear(s)).slice(0, 4)]
        case 'month': return ['m' + wallDay(startOfMonth(s))]
        default: {
          const n = Math.round((s - startOfDay(env.now)) / DAY)
          const k = n < -30 ? 'r0' : n < -7 ? 'r1' : n < -1 ? 'r2' : n === -1 ? 'r3' : n === 0 ? 'r4' : n === 1 ? 'r5' : n <= 7 ? 'r6' : n <= 30 ? 'r7' : 'r8'
          return [k]
        }
      }
    }
    default: {
      const t = cellText(p, r, env)
      return [g.by === 'alpha' ? fold(t).trim().slice(0, 1).toUpperCase() : t]
    }
  }
}
const REL_AR = ['أقدم من شهر', 'آخر 30 يوم', 'آخر 7 أيام', 'امبارح', 'النهارده', 'بكرة', 'خلال 7 أيام', 'خلال 30 يوم', 'بعد كده']
const REL_EN = ['Older', 'Last 30 days', 'Last 7 days', 'Yesterday', 'Today', 'Tomorrow', 'Next 7 days', 'Next 30 days', 'Later']
const GROUP_AR = { todo: 'لسه', doing: 'شغالة', done: 'خلصت' }
const GROUP_EN = { todo: 'To-do', doing: 'In progress', done: 'Complete' }

export function groupName(p: Prop, key: string, env: Env): { name: string; color?: string; opt?: Opt; person?: string; page?: string; icon?: any } {
  const ar = env.lang === 'ar'
  if (key === '') return { name: ar ? `من غير ${p.name}` : `No ${p.name}` }
  const o = optOf(p, key)
  if (o) return { name: o.name, color: o.color, opt: o }
  if (key.startsWith('g:')) { const k = key.slice(2) as 'todo'; return { name: (ar ? GROUP_AR : GROUP_EN)[k], color: { todo: 'gray', doing: 'blue', done: 'green' }[k as string] } }
  if (p.type === 'checkbox' || p.type === 'verification' || key === '1' || key === '0') if (kindOf(p, true) === 'checkbox') return { name: key === '1' ? (ar ? 'متعلّم عليه' : 'Checked') : ar ? 'مش متعلّم عليه' : 'Unchecked' }
  if (['person', 'created_by', 'edited_by'].includes(p.type)) return { name: env.user(key)?.name || (ar ? 'شخص' : 'Someone'), person: key }
  if (p.type === 'relation') { const t = env.page(key); return { name: t?.title || (ar ? 'من غير عنوان' : 'Untitled'), page: key, icon: t?.icon } }
  if (/^r\d$/.test(key)) return { name: (ar ? REL_AR : REL_EN)[+key[1]] }
  if (/^\d{4}-\d\d-\d\d$/.test(key)) return { name: `${dayName(new Date(parseWall(key)!).getUTCDay(), env.lang, true)} ${fmtDay(parseWall(key)!, env.now, env.lang)}` }
  if (/^w\d{4}-/.test(key)) { const s = parseWall(key.slice(1))!; return { name: fmtDate({ s: wallDay(s), e: wallDay(s + 6 * DAY) }, env.now, env.lang) } }
  if (/^m\d{4}-/.test(key)) { const d = new Date(parseWall(key.slice(1))!); return { name: `${monthName(d.getUTCMonth(), env.lang)} ${d.getUTCFullYear()}` } }
  if (/^q\d{4}-/.test(key)) { const d = new Date(parseWall(key.slice(1))!); return { name: `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}` } }
  if (/^y\d{4}$/.test(key)) return { name: key.slice(1) }
  if (key.includes('..')) { const [a, b] = key.split('..'); return { name: `${fmtNumber(+a, p.num?.fmt, undefined, env.lang)} → ${fmtNumber(+b, p.num?.fmt, undefined, env.lang)}` } }
  if (/^[<>]-?\d/.test(key)) return { name: `${key[0]} ${fmtNumber(+key.slice(1), p.num?.fmt, undefined, env.lang)}` }
  if (p.type === 'number') return { name: fmtNumber(+key, p.num?.fmt, p.num?.dec, env.lang) }
  return { name: key }
}

export function groupRows(rows: Row[], g: GroupBy, props: Prop[], env: Env): Group[] {
  const p = props.find((x) => x.id === g.p)
  if (!p) return [{ key: '*', name: '', rows }]
  const m = new Map<string, Row[]>()
  const push = (k: string, r?: Row) => { let a = m.get(k); if (!a) m.set(k, (a = [])); if (r) a.push(r) }
  const k = columnKind(p, rows)
  if (k === 'select' || k === 'multi' || (k === 'status' && g.by !== 'group')) { if (k !== 'status') push(''); for (const o of p.opts || []) push(o.id) }
  if (k === 'status' && g.by === 'group') for (const x of ['g:todo', 'g:doing', 'g:done']) push(x)
  if (k === 'checkbox') { push('0'); push('1') }
  if (k === 'person' || k === 'relation' || k === 'date' || k === 'number' || k === 'text') push('')
  for (const r of rows) for (const x of new Set(groupKeys(p, g, r, env))) push(x, r)
  let out: Group[] = [...m].map(([key, rs]) => ({ key, rows: rs, ...groupName(p, key, env) }))
  const sort = g.sort || 'manual'
  if (sort === 'count') out.sort((a, b) => b.rows.length - a.rows.length)
  else if (k === 'date' || k === 'number' || k === 'text' || k === 'person' || k === 'relation') {
    const num = (s: string) => parseFloat(s.replace(/^[<>]/, '')) + (s[0] === '<' ? -0.5 : s[0] === '>' ? 0.5 : 0)
    out.sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : k === 'number' ? num(a.key) - num(b.key) : k === 'date' ? (a.key < b.key ? -1 : 1) : coll.compare(a.name, b.name)))
  }
  if (sort === 'desc') { const blank = out.filter((x) => x.key === ''); out = [...out.filter((x) => x.key !== '').reverse(), ...blank] }
  if (sort === 'asc' && (k === 'select' || k === 'multi' || k === 'status')) out.sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : coll.compare(a.name, b.name)))
  if (g.order?.length && sort === 'manual') {
    const at = (x: string) => { const i = g.order!.indexOf(x); return i < 0 ? 1e6 : i }
    out = out.map((x, i) => [x, i] as const).sort((a, b) => at(a[0].key) - at(b[0].key) || a[1] - b[1]).map((x) => x[0])
  }
  return out.filter((x) => (g.hideEmpty ? x.rows.length : x.key !== '' || x.rows.length || k === 'select' || k === 'multi'))
}
/** Value a new or moved row takes when it lands in a group. */
export function valueForGroup(p: Prop, g: GroupBy, key: string, old: any, from?: string): any {
  if (key === '') return p.type === 'checkbox' ? false : null
  switch (p.type) {
    case 'select': return key
    case 'status': return key.startsWith('g:') ? p.opts?.find((o) => o.group === key.slice(2))?.id ?? null : key
    case 'checkbox': return key === '1'
    case 'multi': case 'person': case 'relation': {
      const a = Array.isArray(old) ? old.filter((x) => x !== from && x !== key) : []
      return p.type === 'person' && p.person?.limit === 1 ? [key] : [...a, key]
    }
    case 'number': return key.includes('..') ? +key.split('..')[0] : Number.isNaN(+key) ? old : +key
    case 'date': {
      if (/^\d{4}-/.test(key)) return { ...(old || {}), s: key + (old?.s?.length > 10 ? old.s.slice(10) : ''), e: undefined }
      if (/^[wmq]\d{4}-/.test(key)) return { s: key.slice(1) }
      if (/^y\d{4}$/.test(key)) return { s: key.slice(1) + '-01-01' }
      return old
    }
    case 'text': case 'url': case 'email': case 'phone': return g.by === 'alpha' ? old : key
  }
  return old
}

/* ---------- totals ---------- */
export const AGGS: Record<string, AggFn[]> = {
  base: ['none', 'count_all', 'count_values', 'count_unique', 'count_empty', 'count_not_empty', 'percent_empty', 'percent_not_empty'],
  number: ['sum', 'average', 'median', 'min', 'max', 'range'],
  date: ['earliest', 'latest', 'date_range'],
  checkbox: ['checked', 'unchecked', 'percent_checked', 'percent_unchecked'],
}
export function aggsFor(k: Kind): AggFn[] {
  if (k === 'checkbox') return ['none', 'count_all', ...AGGS.checkbox]
  return [...AGGS.base, ...(k === 'number' ? AGGS.number : k === 'date' ? AGGS.date : [])]
}
export interface AggOut { n: number | null; text: string }

export function aggNumbers(ns: number[], fn: AggFn): number | null {
  if (fn === 'sum') return ns.reduce((a, b) => a + b, 0)
  if (!ns.length) return null
  switch (fn) {
    case 'average': return ns.reduce((a, b) => a + b, 0) / ns.length
    case 'median': { const s = [...ns].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
    case 'min': return Math.min(...ns)
    case 'max': return Math.max(...ns)
    case 'range': return Math.max(...ns) - Math.min(...ns)
  }
  return null
}

export function aggregate(rows: Row[], p: Prop | undefined, fn: AggFn, env: Env): AggOut {
  const n = rows.length
  const pct = (x: number) => ({ n: x, text: `${Math.round(x * 1000) / 10}%` })
  const num = (x: number | null) => ({ n: x, text: x == null ? '' : showNumber(Math.round(x * 100) / 100, p?.num?.fmt && p.num.fmt !== 'number' ? p.num.fmt : 'commas', p?.num?.dec, env.lang) })
  const cnt = (x: number) => ({ n: x, text: fmtNumber(x, 'commas') })
  if (fn === 'none') return { n: null, text: '' }
  if (fn === 'count_all' || !p) return cnt(n)
  const blank = rows.filter((r) => isBlank(p, r)).length
  switch (fn) {
    case 'count_values': return cnt(rows.reduce((a, r) => { const v = rawValue(p, r); return a + (isBlank(p, r) ? 0 : Array.isArray(v) ? v.length : 1) }, 0))
    case 'count_unique': {
      const s = new Set<string>()
      for (const r of rows) { if (isBlank(p, r)) continue; const v = rawValue(p, r); if (Array.isArray(v)) v.forEach((x) => s.add(JSON.stringify(x))); else s.add(JSON.stringify(v)) }
      return cnt(s.size)
    }
    case 'count_empty': return cnt(blank)
    case 'count_not_empty': return cnt(n - blank)
    case 'percent_empty': return pct(n ? blank / n : 0)
    case 'percent_not_empty': return pct(n ? (n - blank) / n : 0)
    // A formula that says "no" has a value, so looking for empty ones would count it as ticked.
    case 'checked': case 'unchecked': case 'percent_checked': case 'percent_unchecked': {
      const on = rows.filter((r) => { const v = rawValue(p, r); return v === true || (p.type !== 'formula' && p.type !== 'rollup' && !isBlank(p, r)) }).length, m = fn.endsWith('unchecked') ? n - on : on
      return fn.startsWith('percent') ? pct(n ? m / n : 0) : cnt(m)
    }
    case 'sum': case 'average': case 'median': case 'min': case 'max': case 'range':
      return num(aggNumbers(rows.map((r) => rawValue(p, r)).filter((v) => typeof v === 'number'), fn))
    case 'earliest': case 'latest': case 'date_range': {
      const ds = rows.map((r) => dateOf(p, r, env)).filter(Boolean) as { s: number; e: number }[]
      if (!ds.length) return { n: null, text: '' }
      const a = Math.min(...ds.map((d) => d.s)), b = Math.max(...ds.map((d) => d.e))
      if (fn === 'earliest') return { n: a, text: fmtDay(a, env.now, env.lang) }
      if (fn === 'latest') return { n: b, text: fmtDay(b, env.now, env.lang) }
      const days = Math.round((startOfDay(b) - startOfDay(a)) / DAY)
      return { n: days, text: env.lang === 'ar' ? `${days} يوم` : `${days} days` }
    }
  }
  return { n: null, text: '' }
}

/** Puts a filter's own values on a new row, so it does not vanish from the view it was added in. */
export function defaultsFromFilter(f: FilterGroup | undefined, props: Prop[], env: Env, quick?: FilterLeaf[]): Record<string, any> {
  const out: Record<string, any> = {}
  const leaf = (l: FilterLeaf) => {
    const p = props.find((x) => x.id === l.p)
    if (!p || out[l.p] !== undefined) return
    const first = Array.isArray(l.v) ? l.v[0] : l.v
    const val = first === 'me' ? env.me : first
    if (l.c === 'in' || l.c === 'all') {
      if (val == null) return
      if (p.type === 'select') out[p.id] = val
      else if (p.type === 'status') out[p.id] = String(val).startsWith('g:') ? p.opts?.find((o) => o.group === String(val).slice(2))?.id : val
      else if (p.type === 'multi' || p.type === 'person' || p.type === 'relation') out[p.id] = l.c === 'all' ? l.v.map((x: any) => (x === 'me' ? env.me : x)) : [val]
    } else if (l.c === 'checked') out[p.id] = true
    else if (l.c === 'on' && p.type === 'date') { const q = resolveDay(l.v, env); if (q) out[p.id] = { s: wallDay(q[0]) } }
    else if (l.c === 'rel' && p.type === 'date') out[p.id] = { s: wallDay(startOfDay(env.now)) }
    else if (l.c === 'eq' && p.type === 'number') out[p.id] = Number(l.v)
    else if (l.c === 'is' && ['text', 'url', 'email', 'phone'].includes(p.type)) out[p.id] = String(l.v ?? '')
  }
  const walk = (g?: FilterGroup) => {
    if (!g?.items) return
    if (g.op === 'or') { const x = g.items[0]; if (x && g.items.length) isGroup(x) ? walk(x) : leaf(x); return }
    for (const x of g.items) isGroup(x) ? walk(x) : leaf(x)
  }
  walk(f)
  for (const q of quick || []) leaf(q)
  return out
}
