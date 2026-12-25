// The formula language: the same functions and dot notation people know from Notion formulas.
import { addUnit, between, fmtTokens, isoWeek, normUnit, parseWall, startOfDay, fmtDay, clock } from './dates.ts'
import { fmtNumber } from './numbers.ts'

export interface FDate { k: 'date'; s: number; e?: number; t?: boolean }
export interface FPerson { k: 'person'; id: string; name: string; email: string }
export interface FPage { k: 'page'; id: string }
export interface FPart { x: string; b?: 1; i?: 1; u?: 1; s?: 1; c?: 1; col?: string; bg?: string; href?: string }
export interface FRich { k: 'rich'; parts: FPart[] }
export type FV = null | number | string | boolean | FDate | FPerson | FPage | FRich | FV[]

export interface FCtx {
  now: number
  lang?: string
  page: FPage
  /** Value of a property on a page. Name or "#id". Throws FErr when there is no such property. */
  prop(page: FPage, name: string): FV
  title(id: string): string
}

export class FErr extends Error {
  at: number
  constructor(msg: string, at = 0) {
    super(msg)
    this.at = at
  }
}

/* ---------- reading ---------- */
type Tok = { t: 'num' | 'str' | 'id' | 'op' | 'end'; v: string; at: number }
const OPS = ['==', '!=', '>=', '<=', '&&', '||', '+', '-', '*', '/', '%', '^', '(', ')', '[', ']', ',', '.', '?', ':', '>', '<', '!', '=']
function lex(src: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (/\s/.test(c)) { i++; continue }
    if (src.startsWith('/*', i)) {
      const j = src.indexOf('*/', i + 2)
      i = j < 0 ? src.length : j + 2
      continue
    }
    if (src.startsWith('//', i)) {
      const j = src.indexOf('\n', i)
      i = j < 0 ? src.length : j + 1
      continue
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i))!
      // "1.add(2)" is a method call on 1, not the number "1."
      let v = m[0]
      if (v.endsWith('.')) v = v.slice(0, -1)
      out.push({ t: 'num', v, at: i })
      i += v.length
      continue
    }
    if (c === '"' || c === "'" || c === '“' || c === '”') {
      const close = c === '“' || c === '”' ? '”' : c
      let j = i + 1, s = ''
      while (j < src.length && src[j] !== close && !(close === '”' && src[j] === '"')) {
        if (src[j] === '\\' && j + 1 < src.length) {
          const n = src[j + 1]
          s += n === 'n' ? '\n' : n === 't' ? '\t' : n
          j += 2
        } else s += src[j++]
      }
      if (j >= src.length) throw new FErr('unclosed_text', i)
      out.push({ t: 'str', v: s, at: i })
      i = j + 1
      continue
    }
    const m = /^[\p{L}_$][\p{L}\p{N}_$]*/u.exec(src.slice(i))
    if (m) {
      out.push({ t: 'id', v: m[0], at: i })
      i += m[0].length
      continue
    }
    const op = OPS.find((o) => src.startsWith(o, i))
    if (!op) throw new FErr('bad_char:' + c, i)
    out.push({ t: 'op', v: op, at: i })
    i += op.length
  }
  out.push({ t: 'end', v: '', at: src.length })
  return out
}

export type Node =
  | { n: 'lit'; v: FV; at: number }
  | { n: 'list'; xs: Node[]; at: number }
  | { n: 'var'; v: string; at: number }
  | { n: 'prop'; of?: Node; v: string; at: number }
  | { n: 'call'; f: string; xs: Node[]; at: number }
  | { n: 'if'; c: Node; a: Node; b: Node; at: number }
  | { n: 'bin'; op: string; a: Node; b: Node; at: number }
  | { n: 'un'; op: string; a: Node; at: number }

const BIN: Record<string, [number, string, boolean?]> = {
  or: [1, 'or'], '||': [1, 'or'], and: [2, 'and'], '&&': [2, 'and'], '==': [3, '=='], '!=': [3, '!='],
  '>': [4, '>'], '<': [4, '<'], '>=': [4, '>='], '<=': [4, '<='], '+': [5, '+'], '-': [5, '-'], '*': [6, '*'], '/': [6, '/'], '%': [6, '%'], '^': [8, '^', true],
}

export function parseFormula(src: string): Node {
  const ts = lex(src)
  let i = 0
  const peek = () => ts[i]
  const eat = (v: string) => {
    if (ts[i].t !== 'str' && ts[i].v === v) { i++; return true }
    return false
  }
  const need = (v: string) => {
    if (!eat(v)) throw new FErr('expected:' + v, ts[i].at)
  }
  function expr(min = 0): Node {
    let a = unary()
    for (;;) {
      const t = peek()
      if (t.t === 'op' && t.v === '?' && min === 0) {
        i++
        const x = expr(0)
        need(':')
        const y = expr(0)
        a = { n: 'if', c: a, a: x, b: y, at: t.at }
        continue
      }
      const b = t.t === 'op' || t.t === 'id' ? BIN[t.v] : undefined
      if (!b || b[0] < min) return a
      i++
      const r = expr(b[2] ? b[0] : b[0] + 1)
      a = { n: 'bin', op: b[1], a, b: r, at: t.at }
    }
  }
  function unary(): Node {
    const t = peek()
    if (t.t === 'op' && (t.v === '-' || t.v === '+' || t.v === '!')) {
      i++
      return { n: 'un', op: t.v === '!' ? 'not' : t.v, a: expr(7), at: t.at }
    }
    if (t.t === 'id' && t.v === 'not') {
      i++
      return { n: 'un', op: 'not', a: expr(3), at: t.at }
    }
    return post(atom())
  }
  function args(): Node[] {
    const xs: Node[] = []
    if (eat(')')) return xs
    for (;;) {
      xs.push(expr(0))
      if (eat(')')) return xs
      need(',')
      if (eat(')')) return xs
    }
  }
  function atom(): Node {
    const t = ts[i++]
    if (t.t === 'num') return { n: 'lit', v: +t.v, at: t.at }
    if (t.t === 'str') return { n: 'lit', v: t.v, at: t.at }
    if (t.t === 'op' && t.v === '(') {
      const e = expr(0)
      need(')')
      return e
    }
    if (t.t === 'op' && t.v === '[') {
      const xs: Node[] = []
      if (eat(']')) return { n: 'list', xs, at: t.at }
      for (;;) {
        xs.push(expr(0))
        if (eat(']')) return { n: 'list', xs, at: t.at }
        need(',')
      }
    }
    if (t.t === 'id') {
      if (t.v === 'true') return { n: 'lit', v: true, at: t.at }
      if (t.v === 'false') return { n: 'lit', v: false, at: t.at }
      if (eat('(')) {
        if (t.v === 'prop') {
          const s = ts[i++]
          if (s.t !== 'str') throw new FErr('prop_name', s.at)
          need(')')
          return { n: 'prop', v: s.v, at: t.at }
        }
        return { n: 'call', f: t.v, xs: args(), at: t.at }
      }
      return { n: 'var', v: t.v, at: t.at }
    }
    if (t.t === 'end') throw new FErr('incomplete', t.at)
    throw new FErr('unexpected:' + t.v, t.at)
  }
  function post(a: Node): Node {
    while (peek().t === 'op' && peek().v === '.') {
      i++
      const t = ts[i++]
      if (t.t !== 'id') throw new FErr('method_name', t.at)
      if (!eat('(')) {
        // Page properties can be read as page.Name too.
        a = { n: 'prop', of: a, v: t.v, at: t.at }
        continue
      }
      if (t.v === 'prop') {
        const s = ts[i++]
        if (s.t !== 'str') throw new FErr('prop_name', s.at)
        need(')')
        a = { n: 'prop', of: a, v: s.v, at: t.at }
      } else a = { n: 'call', f: t.v, xs: [a, ...args()], at: t.at }
    }
    return a
  }
  const e = expr(0)
  if (peek().t !== 'end') throw new FErr('unexpected:' + peek().v, peek().at)
  return e
}

/* ---------- values ---------- */
const isDate = (v: any): v is FDate => !!v && v.k === 'date'
const isPage = (v: any): v is FPage => !!v && v.k === 'page'
const isPerson = (v: any): v is FPerson => !!v && v.k === 'person'
const isRich = (v: any): v is FRich => !!v && v.k === 'rich'

export function isEmpty(v: FV): boolean {
  if (v == null || v === '' || v === 0 || v === false) return true
  if (Array.isArray(v)) return v.length === 0
  if (isRich(v)) return v.parts.every((p) => !p.x)
  return false
}
export function truthy(v: FV): boolean {
  return typeof v === 'boolean' ? v : !isEmpty(v)
}
export function toText(v: FV, c: FCtx): string {
  if (v == null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number') return Number.isFinite(v) ? String(+v.toFixed(10)) : ''
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (Array.isArray(v)) return v.map((x) => toText(x, c)).join(', ')
  if (isDate(v)) return dateText(v, c)
  if (isPerson(v)) return v.name
  if (isPage(v)) return c.title(v.id)
  if (isRich(v)) return v.parts.map((p) => p.x).join('')
  return ''
}
export function dateText(v: FDate, c: FCtx): string {
  const one = (ms: number) => fmtDay(ms, c.now, c.lang || 'ar', { fmt: 'full' }) + (v.t ? ' ' + clock(ms, c.lang || 'ar') : '')
  return v.e != null && v.e !== v.s ? `${one(v.s)} → ${one(v.e)}` : one(v.s)
}
function toNum(v: FV, at: number): number {
  if (typeof v === 'number') return v
  if (typeof v === 'boolean') return v ? 1 : 0
  if (v == null || v === '') return 0
  if (typeof v === 'string') {
    const n = parseFloat(v.replace(/[,،]/g, ''))
    if (Number.isNaN(n)) throw new FErr('not_number', at)
    return n
  }
  if (isDate(v)) return v.s
  if (Array.isArray(v) && v.length === 1) return toNum(v[0], at)
  throw new FErr('not_number', at)
}
const parts = (v: FV, c: FCtx): FPart[] => (isRich(v) ? v.parts : [{ x: toText(v, c) }])
export function same(a: FV, b: FV): boolean {
  if (a == null || b == null) return (a == null || a === '') && (b == null || b === '')
  if (Array.isArray(a) && Array.isArray(b)) { const l = b; return a.length === l.length && a.every((x, i) => same(x, l[i])) }
  if (isRich(a)) a = a.parts.map((p) => p.x).join('')
  if (isRich(b)) b = b.parts.map((p) => p.x).join('')
  if (isDate(a) && isDate(b)) return a.s === b.s && (a.e ?? a.s) === (b.e ?? b.s)
  if ((isPage(a) && isPage(b)) || (isPerson(a) && isPerson(b))) return a.id === b.id
  return a === b
}
function cmp(a: FV, b: FV, c: FCtx): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (isDate(a) && isDate(b)) return a.s - b.s
  if (typeof a === 'boolean' && typeof b === 'boolean') return +a - +b
  if (a == null && b == null) return 0
  if (a == null) return -1
  if (b == null) return 1
  if (typeof a === 'number' || typeof b === 'number') {
    const x = Number(toText(a, c)), y = Number(toText(b, c))
    if (!Number.isNaN(x) && !Number.isNaN(y)) return x - y
  }
  return toText(a, c).localeCompare(toText(b, c), undefined, { numeric: true })
}
const list = (v: FV): FV[] => (Array.isArray(v) ? v : v == null ? [] : [v])
const flatNums = (xs: FV[], at: number): number[] => xs.flatMap((x) => (Array.isArray(x) ? flatNums(x, at) : x == null || x === '' ? [] : [toNum(x, at)]))
function needDate(v: FV, at: number): FDate {
  if (Array.isArray(v) && v.length) v = v[0]
  if (isDate(v)) return v
  if (typeof v === 'string') {
    const ms = parseWall(v)
    if (ms != null) return { k: 'date', s: ms, t: v.length > 10 }
  }
  throw new FErr('not_date', at)
}

const COLORS = new Set(['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red', 'default'])

/* ---------- running ---------- */
type Scope = { v: Record<string, FV>; up?: Scope }
const find = (s: Scope | undefined, k: string): FV | undefined => {
  for (; s; s = s.up) if (Object.prototype.hasOwnProperty.call(s.v, k)) return s.v[k]
  return undefined
}

type Fn = (a: FV[], c: FCtx, at: number) => FV
const num1 = (f: (n: number) => number): Fn => (a, _c, at) => (a[0] == null ? null : f(toNum(a[0], at)))
const datePart = (f: (ms: number) => number): Fn => (a, _c, at) => (a[0] == null || (Array.isArray(a[0]) && !a[0].length) ? null : f(needDate(a[0], at).s))

const FNS: Record<string, Fn> = {
  // With nothing between the brackets it is the blank value itself, as in if(x, 5, empty()).
  empty: (a) => (a.length ? isEmpty(a[0] ?? null) : null),
  length: (a, c) => (Array.isArray(a[0]) ? a[0].length : [...toText(a[0], c)].length),
  substring: (a, c, at) => [...toText(a[0], c)].slice(toNum(a[1], at), a[2] == null ? undefined : toNum(a[2], at)).join(''),
  contains: (a, c) => (Array.isArray(a[0]) ? a[0].some((x) => same(x, a[1])) : toText(a[0], c).includes(toText(a[1], c))),
  test: (a, c, at) => rx(a[1], '', c, at).test(toText(a[0], c)),
  match: (a, c, at) => [...toText(a[0], c).matchAll(rx(a[1], 'g', c, at))].map((m) => m[0]),
  replace: (a, c, at) => toText(a[0], c).replace(rx(a[1], '', c, at), toText(a[2], c)),
  replaceAll: (a, c, at) => toText(a[0], c).replace(rx(a[1], 'g', c, at), toText(a[2], c)),
  lower: (a, c) => toText(a[0], c).toLowerCase(),
  upper: (a, c) => toText(a[0], c).toUpperCase(),
  repeat: (a, c, at) => toText(a[0], c).repeat(Math.max(0, Math.min(5000, toNum(a[1], at)))),
  trim: (a, c) => toText(a[0], c).trim(),
  padStart: (a, c, at) => toText(a[0], c).padStart(Math.min(500, toNum(a[1], at)), a[2] == null ? ' ' : toText(a[2], c)),
  padEnd: (a, c, at) => toText(a[0], c).padEnd(Math.min(500, toNum(a[1], at)), a[2] == null ? ' ' : toText(a[2], c)),
  split: (a, c) => toText(a[0], c).split(a[1] == null ? /\s+/ : (toText(a[1], c) as any)),
  format: (a, c) => toText(a[0], c),
  formatDate: (a, c, at) => (a[0] == null ? '' : fmtTokens(needDate(a[0], at).s, a[1] == null ? 'LL' : toText(a[1], c), /[\u0600-\u06ff]/.test(toText(a[2] ?? '', c)) || toText(a[2] ?? '', c) === 'ar' ? 'ar' : c.lang === 'ar' && a[2] == null ? 'ar' : 'en')),
  formatNumber: (a, c, at) => (a[0] == null ? '' : fmtNumber(toNum(a[0], at), toText(a[1] ?? 'number', c), a[2] == null ? undefined : toNum(a[2], at), c.lang)),
  link: (a, c) => ({ k: 'rich', parts: parts(a[0], c).map((p) => ({ ...p, href: safeHref(toText(a[1], c)) })) }),
  style: (a, c) => {
    const o: any = {}
    for (const s of a.slice(1)) {
      const k = toText(s, c)
      if (['b', 'i', 'u', 's', 'c'].includes(k)) o[k] = 1
      else if (k.endsWith('_background') && COLORS.has(k.slice(0, -11))) o.bg = k.slice(0, -11)
      else if (COLORS.has(k)) o.col = k
    }
    return { k: 'rich', parts: parts(a[0], c).map((p) => ({ ...p, ...o })) }
  },
  unstyle: (a, c) => {
    if (a.length < 2) return toText(a[0], c)
    const drop = a.slice(1).map((x) => toText(x, c))
    return { k: 'rich', parts: parts(a[0], c).map((p) => { const q: any = { ...p }; for (const d of drop) { delete q[d]; if (q.col === d) delete q.col; if (q.bg + '_background' === d) delete q.bg } return q }) }
  },

  and: (a) => a.every(truthy),
  or: (a) => a.some(truthy),
  not: (a) => !truthy(a[0] ?? null),
  larger: (a, c) => a[0] != null && a[1] != null && cmp(a[0], a[1], c) > 0,
  largerEq: (a, c) => a[0] != null && a[1] != null && cmp(a[0], a[1], c) >= 0,
  smaller: (a, c) => a[0] != null && a[1] != null && cmp(a[0], a[1], c) < 0,
  smallerEq: (a, c) => a[0] != null && a[1] != null && cmp(a[0], a[1], c) <= 0,
  unaryMinus: (a, _c, at) => (a[0] == null ? null : -toNum(a[0], at)),
  unaryPlus: (a, _c, at) => (a[0] == null ? null : toNum(a[0], at)),
  splice: (a, _c, at) => { const l = [...list(a[0] ?? [])]; l.splice(toNum(a[1], at), a[2] == null ? l.length : toNum(a[2], at), ...a.slice(3)); return l },
  count: (a) => (Array.isArray(a[0]) ? a[0].length : a[0] == null ? 0 : 1),
  add: (a, c, at) => plus(a[0], a[1], c, at),
  subtract: (a, _c, at) => toNum(a[0], at) - toNum(a[1], at),
  multiply: (a, _c, at) => toNum(a[0], at) * toNum(a[1], at),
  divide: (a, _c, at) => toNum(a[0], at) / toNum(a[1], at),
  mod: (a, _c, at) => toNum(a[0], at) % toNum(a[1], at),
  pow: (a, _c, at) => toNum(a[0], at) ** toNum(a[1], at),
  min: (a, _c, at) => extreme(a, -1, at),
  max: (a, _c, at) => extreme(a, 1, at),
  sum: (a, _c, at) => flatNums(a, at).reduce((x, y) => x + y, 0),
  mean: (a, _c, at) => { const n = flatNums(a, at); return n.length ? n.reduce((x, y) => x + y, 0) / n.length : null },
  median: (a, _c, at) => { const n = flatNums(a, at).sort((x, y) => x - y); const m = n.length >> 1; return n.length ? (n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2) : null },
  abs: num1(Math.abs), sign: num1(Math.sign), ceil: num1(Math.ceil), floor: num1(Math.floor),
  sqrt: num1(Math.sqrt), cbrt: num1(Math.cbrt), exp: num1(Math.exp), ln: num1(Math.log), log10: num1(Math.log10), log2: num1(Math.log2),
  round: (a, _c, at) => { if (a[0] == null) return null; const p = 10 ** (a[1] == null ? 0 : toNum(a[1], at)); const n = toNum(a[0], at) * p; return (Math.sign(n) * Math.round(Math.abs(n) + 1e-9)) / p },
  toNumber: (a) => {
    const v = a[0]
    if (v == null) return null
    if (isDate(v)) return v.s
    if (typeof v === 'string') { const n = parseFloat(v.replace(/[,،]/g, '')); return Number.isNaN(n) ? null : n }
    return toNum(v, 0)
  },
  pi: () => Math.PI,
  e: () => Math.E,

  now: (_a, c) => ({ k: 'date', s: Math.floor(c.now / 60000) * 60000, t: true }),
  today: (_a, c) => ({ k: 'date', s: startOfDay(c.now) }),
  minute: datePart((m) => new Date(m).getUTCMinutes()),
  hour: datePart((m) => new Date(m).getUTCHours()),
  day: datePart((m) => new Date(m).getUTCDay() || 7),
  date: datePart((m) => new Date(m).getUTCDate()),
  week: datePart((m) => isoWeek(m)),
  month: datePart((m) => new Date(m).getUTCMonth() + 1),
  year: datePart((m) => new Date(m).getUTCFullYear()),
  dateAdd: (a, c, at) => (a[0] == null ? null : shift(needDate(a[0], at), toNum(a[1], at), toText(a[2] ?? 'days', c))),
  dateSubtract: (a, c, at) => (a[0] == null ? null : shift(needDate(a[0], at), -toNum(a[1], at), toText(a[2] ?? 'days', c))),
  dateBetween: (a, c, at) => (a[0] == null || a[1] == null ? null : between(needDate(a[0], at).s, needDate(a[1], at).s, normUnit(toText(a[2] ?? 'days', c)))),
  dateRange: (a, _c, at) => { const x = needDate(a[0], at), y = needDate(a[1], at); return { k: 'date', s: x.s, e: y.s, t: x.t || y.t } },
  dateStart: (a, _c, at) => { if (a[0] == null) return null; const d = needDate(a[0], at); return { k: 'date', s: d.s, t: d.t } },
  dateEnd: (a, _c, at) => { if (a[0] == null) return null; const d = needDate(a[0], at); return { k: 'date', s: d.e ?? d.s, t: d.t } },
  timestamp: (a, _c, at) => (a[0] == null ? null : needDate(a[0], at).s),
  fromTimestamp: (a, _c, at) => ({ k: 'date', s: Math.floor(toNum(a[0], at) / 60000) * 60000, t: true }),
  parseDate: (a, c, at) => { const s = toText(a[0], c); const ms = parseWall(s); if (ms == null) throw new FErr('not_date', at); return { k: 'date', s: ms, t: s.length > 10 } },

  name: (a) => (Array.isArray(a[0]) ? a[0].map((p) => (isPerson(p) ? p.name : '')) : isPerson(a[0]) ? a[0].name : ''),
  email: (a) => (Array.isArray(a[0]) ? a[0].map((p) => (isPerson(p) ? p.email : '')) : isPerson(a[0]) ? a[0].email : ''),

  at: (a, _c, at) => { const l = list(a[0]); const i = toNum(a[1], at); return l.at(i) ?? null },
  first: (a) => list(a[0])[0] ?? null,
  last: (a) => list(a[0]).at(-1) ?? null,
  slice: (a, _c, at) => list(a[0]).slice(toNum(a[1], at), a[2] == null ? undefined : toNum(a[2], at)),
  concat: (a, c) => (a.every((x) => !Array.isArray(x)) ? a.map((x) => toText(x, c)).join('') : a.flatMap((x) => list(x))),
  sort: (a, c) => [...list(a[0])].sort((x, y) => cmp(x, y, c)),
  reverse: (a) => [...list(a[0])].reverse(),
  unique: (a) => { const o: FV[] = []; for (const x of list(a[0])) if (!o.some((y) => same(x, y))) o.push(x); return o },
  flat: (a) => list(a[0]).flatMap((x) => (Array.isArray(x) ? x : [x])),
  join: (a, c) => {
    const l = list(a[0]), sep = toText(a[1] ?? ', ', c)
    if (!l.some(isRich)) return l.map((x) => toText(x, c)).join(sep)
    return { k: 'rich', parts: l.flatMap((x, i) => [...(i ? [{ x: sep }] : []), ...parts(x, c)]) }
  },
  includes: (a, c) => (Array.isArray(a[0]) ? a[0].some((x) => same(x, a[1])) : toText(a[0], c).includes(toText(a[1], c))),
  id: (a, c) => (isPage(a[0]) ? a[0].id : c.page.id),
  equal: (a) => same(a[0], a[1]),
  unequal: (a) => !same(a[0], a[1]),
}

function safeHref(u: string): string {
  if (/^(https?:|mailto:|tel:|\/)/i.test(u)) return u
  return u ? 'https://' + u.replace(/^[a-z]+:/i, '') : ''
}
function rx(v: FV, flags: string, c: FCtx, at: number): RegExp {
  const s = toText(v, c)
  if (s.length > 400) throw new FErr('bad_pattern', at)
  try {
    return new RegExp(s, flags + 'u')
  } catch {
    try { return new RegExp(s, flags) } catch { throw new FErr('bad_pattern', at) }
  }
}
function extreme(a: FV[], dir: number, at: number): FV {
  const all = a.flatMap((x) => (Array.isArray(x) ? x.flat() : [x])).filter((x) => x != null) as FV[]
  if (all.length && all.every(isDate)) return (all as FDate[]).reduce((x, y) => ((y.s - x.s) * dir > 0 ? y : x))
  const n = flatNums(a, at)
  return n.length ? (dir > 0 ? Math.max(...n) : Math.min(...n)) : null
}
function shift(d: FDate, n: number, unit: string): FDate {
  const u = normUnit(unit)
  const t = d.t || u === 'hours' || u === 'minutes'
  return { k: 'date', s: addUnit(d.s, n, u), ...(d.e != null ? { e: addUnit(d.e, n, u) } : {}), ...(t ? { t: true } : {}) }
}
function plus(a: FV, b: FV, c: FCtx, at: number): FV {
  if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b]
  if (isRich(a) || isRich(b)) return { k: 'rich', parts: [...parts(a, c), ...parts(b, c)].filter((p) => p.x) }
  const numish = (v: FV) => typeof v === 'number' || typeof v === 'boolean' || v == null
  if (numish(a) && numish(b)) return a == null && b == null ? null : toNum(a, at) + toNum(b, at)
  return toText(a, c) + toText(b, c)
}

const LAZY = new Set(['if', 'ifs', 'let', 'lets', 'map', 'filter', 'find', 'findIndex', 'some', 'every', 'sort', 'sum_by', 'ifEmpty'])
/** Older spellings are understood but not offered. */
const OLD = new Set(['larger', 'largerEq', 'smaller', 'smallerEq', 'unaryMinus', 'unaryPlus', 'and', 'or', 'not', 'count'])
export const FN_NAMES = [...Object.keys(FNS).filter((k) => !OLD.has(k)), 'if', 'ifs', 'let', 'lets', 'map', 'filter', 'find', 'findIndex', 'some', 'every', 'ifEmpty', 'prop']

export function runFormula(ast: Node, c: FCtx): FV {
  let steps = 0
  const ev = (n: Node, s?: Scope): FV => {
    if (++steps > 200000) throw new FErr('too_long', n.at)
    switch (n.n) {
      case 'lit': return n.v
      case 'list': return n.xs.map((x) => ev(x, s))
      case 'var': {
        const v = find(s, n.v)
        if (v !== undefined) return v
        if (FNS[n.v] && ['now', 'today', 'pi', 'e'].includes(n.v)) return FNS[n.v]([], c, n.at)
        throw new FErr('unknown:' + n.v, n.at)
      }
      case 'prop': {
        if (!n.of) return c.prop(c.page, n.v)
        const o = ev(n.of, s)
        if (Array.isArray(o)) return o.map((x) => (isPage(x) ? c.prop(x, n.v) : null))
        if (o == null) return null
        if (!isPage(o)) throw new FErr('not_page', n.at)
        return c.prop(o, n.v)
      }
      case 'if': return truthy(ev(n.c, s)) ? ev(n.a, s) : ev(n.b, s)
      case 'un': {
        if (n.op === 'not') return !truthy(ev(n.a, s))
        const v = ev(n.a, s)
        return v == null ? null : n.op === '-' ? -toNum(v, n.at) : toNum(v, n.at)
      }
      case 'bin': {
        if (n.op === 'and') return truthy(ev(n.a, s)) && truthy(ev(n.b, s))
        if (n.op === 'or') return truthy(ev(n.a, s)) || truthy(ev(n.b, s))
        const a = ev(n.a, s), b = ev(n.b, s)
        switch (n.op) {
          case '+': return plus(a, b, c, n.at)
          case '-': return isDate(a) && isDate(b) ? between(a.s, b.s, 'days') : a == null && b == null ? null : toNum(a, n.at) - toNum(b, n.at)
          case '*': return a == null || b == null ? null : toNum(a, n.at) * toNum(b, n.at)
          case '/': return a == null || b == null ? null : toNum(a, n.at) / toNum(b, n.at)
          case '%': return a == null || b == null ? null : toNum(a, n.at) % toNum(b, n.at)
          case '^': return a == null || b == null ? null : toNum(a, n.at) ** toNum(b, n.at)
          case '==': return same(a, b)
          case '!=': return !same(a, b)
          case '>': return a != null && b != null && cmp(a, b, c) > 0
          case '<': return a != null && b != null && cmp(a, b, c) < 0
          case '>=': return a != null && b != null && cmp(a, b, c) >= 0
          case '<=': return a != null && b != null && cmp(a, b, c) <= 0
        }
        return null
      }
      case 'call': return call(n, s)
    }
  }
  const call = (n: Extract<Node, { n: 'call' }>, s?: Scope): FV => {
    const x = n.xs
    const need = (k: number) => { if (x.length < k) throw new FErr('few_args:' + n.f, n.at) }
    if (LAZY.has(n.f)) {
      const item = (v: FV, i: number, e: Node) => ev(e, { v: { current: v, index: i }, up: s })
      switch (n.f) {
        case 'if': need(2); return truthy(ev(x[0], s)) ? ev(x[1], s) : x[2] ? ev(x[2], s) : null
        case 'ifs': {
          need(2)
          for (let i = 0; i + 1 < x.length; i += 2) if (truthy(ev(x[i], s))) return ev(x[i + 1], s)
          return x.length % 2 ? ev(x[x.length - 1], s) : null
        }
        case 'ifEmpty': { need(2); const v = ev(x[0], s); return v == null || v === '' || (Array.isArray(v) && !v.length) ? ev(x[1], s) : v }
        case 'let': case 'lets': {
          need(3)
          let sc: Scope | undefined = s
          for (let i = 0; i + 1 < x.length; i += 2) {
            const nm = x[i]
            if (nm.n !== 'var') throw new FErr('var_name', nm.at)
            sc = { v: { [nm.v]: ev(x[i + 1], sc) }, up: sc }
          }
          return ev(x[x.length - 1], sc)
        }
        case 'map': need(2); return list(ev(x[0], s)).map((v, i) => item(v, i, x[1]))
        case 'filter': need(2); return list(ev(x[0], s)).filter((v, i) => truthy(item(v, i, x[1])))
        case 'find': need(2); return list(ev(x[0], s)).find((v, i) => truthy(item(v, i, x[1]))) ?? null
        case 'findIndex': need(2); return list(ev(x[0], s)).findIndex((v, i) => truthy(item(v, i, x[1])))
        case 'some': need(2); return list(ev(x[0], s)).some((v, i) => truthy(item(v, i, x[1])))
        case 'every': need(2); return list(ev(x[0], s)).every((v, i) => truthy(item(v, i, x[1])))
        case 'sort': {
          need(1)
          const l = list(ev(x[0], s))
          if (!x[1]) return FNS.sort([l], c, n.at)
          const keyed = l.map((v, i) => [item(v, i, x[1]), v] as const)
          return keyed.sort((a, b) => cmp(a[0], b[0], c)).map((k) => k[1])
        }
      }
    }
    const f = FNS[n.f]
    if (!f) throw new FErr('no_function:' + n.f, n.at)
    return f(x.map((y) => ev(y, s)), c, n.at)
  }
  const out = ev(ast)
  return typeof out === 'number' && !Number.isFinite(out) ? null : out
}

/** A name nobody taught the language is an error right away, not only when a row reaches it. */
function known(n: any) {
  if (!n || typeof n !== 'object') return
  if (Array.isArray(n)) { n.forEach(known); return }
  if (n.n === 'call' && !FNS[n.f] && !LAZY.has(n.f)) throw new FErr('no_function:' + n.f, n.at)
  for (const k in n) if (typeof n[k] === 'object') known(n[k])
}
const cache = new Map<string, Node | FErr>()
export function compile(src: string): Node {
  let a = cache.get(src)
  if (!a) {
    try { a = parseFormula(src); known(a) } catch (e) { a = e instanceof FErr ? e : new FErr('error') }
    if (cache.size > 2000) cache.clear()
    cache.set(src, a)
  }
  if (a instanceof FErr) throw a
  return a
}

/** Names on this database are saved by id, so renaming a column never breaks a formula. */
export function toStored(src: string, props: { id: string; name: string }[]): string {
  return src.replace(/(\.\s*)?\bprop\(\s*(["“”])((?:\\.|[^"“”\\])*)["“”]\s*\)/g, (m, dot, _q, name) => {
    if (dot) return m
    const p = props.find((x) => x.name === name.replace(/\\(.)/g, '$1'))
    return p ? `prop("#${p.id}")` : m
  })
}
export function toShown(src: string, props: { id: string; name: string }[]): string {
  return src.replace(/prop\("#([^"]+)"\)/g, (m, id) => {
    const p = props.find((x) => x.id === id)
    return p ? `prop("${p.name.replace(/(["\\])/g, '\\$1')}")` : m
  })
}
/** The columns a formula names: on its own page, and on the pages it reaches from there. */
export function columnsIn(src: string): { near: Set<string>; far: Set<string> } {
  const near = new Set<string>(), far = new Set<string>()
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) { n.forEach(walk); return }
    if (n.n === 'prop') (n.of ? far : near).add(n.v)
    for (const k in n) if (typeof n[k] === 'object') walk(n[k])
  }
  try { walk(compile(src)) } catch { /* a broken formula reads nothing */ }
  return { near, far }
}
export function propsUsed(src: string): string[] {
  return [...src.matchAll(/prop\("#([^"]+)"\)/g)].map((m) => m[1])
}
