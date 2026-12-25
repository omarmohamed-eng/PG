// How pages, columns and values look to other programs and to AI: plain names go out, plain names come in.
// Anything that cannot be understood is refused with a sentence that says what would have worked.
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { FilterGroup, FilterLeaf, Icon, Level, Opt, Prop, PropType, Row, Sort, View } from '../../shared/types.ts'
import { CONDS, columnKind, computedText, fold, optOf, rawValue, type Env, type Kind } from '../../shared/engine.ts'
import { parseWall, toWall, wallDay, wallTime } from '../../shared/dates.ts'
import { parseNumber } from '../../shared/numbers.ts'
import { readPlace } from '../../shared/place.ts'
import { compile, toStored, toShown } from '../../shared/formula.ts'
import { kvGet, kvSet } from '../db.ts'
import { can, Deny, levelFor, roleIn } from '../access.ts'
import { chain, dbs, isRow, pages, roles, spaces, users, type PRec } from '../store.ts'
import { secret, type Ctx } from '../rpc.ts'
import type { Moved } from '../data.ts'

export interface Api extends Ctx {
  via: 'api'
  ws: string
  scope: 'read' | 'write'
  /** The access key or connected program behind the call, and its name. */
  key: string
  app: string
  env: Env
  /** Answers for AI are kept short: people and links by name. */
  brief: boolean
  /** Tasks that moved along with the ones a step changed, for a step that can be taken back. */
  moved?: Moved[]
}
/** A refusal that explains itself. */
export class Say extends Deny {
  text: string
  constructor(code: string, text: string, status = 400) { super(code, status); this.text = text }
}
export const say = (code: string, text: string, status = 400): never => { throw new Say(code, text, status) }
const few = (xs: string[], n = 30) => xs.slice(0, n).map((x) => `"${x}"`).join(', ') + (xs.length > n ? ` and ${xs.length - n} more` : '')

/* ---------- pages ---------- */
export const urlOf = (c: Api, id: string) => `${c.origin}/p/${id}`
export const titleOf = (p: { title: string }) => p.title || 'Untitled'
/** An id, or any link that holds one. */
export function idIn(v: any, what = 'page'): string {
  const s = typeof v === 'string' ? v.trim() : typeof v?.id === 'string' ? v.id : typeof v?.url === 'string' ? v.url : ''
  const m = /\/p\/([\w-]{6,40})/.exec(s) || /^([\w-]{6,40})$/.exec(s)
  return m ? m[1] : say('need_id', `Give the ${what}'s id, or its link (…/p/<id>).`)
}
/** The page behind an id, when it is in this workspace and this person may see it. */
export function find(c: Api, v: any, what = 'page', lvl: Level = 'view'): PRec {
  const id = idIn(v, what)
  const p = pages.get(id)
  const l = p && p.ws === c.ws && p.kind !== 'sync' ? levelFor(c.uid, id, { link: true }) : 'none'
  if (!p || !can(l as Level, 'view')) return say('not_found', `There is no ${what} with the id "${id}" here, or this account cannot see it.`, 404)
  if (!can(l as Level, lvl)) return say('no_access', `This account can only ${l === 'comment' ? 'read and comment on' : 'read'} "${titleOf(p)}".`, 403)
  return p
}
export const findDb = (c: Api, v: any, lvl: Level = 'view'): PRec => { const p = find(c, v, 'database', lvl); return dbs.has(p.id) ? p : say('not_a_db', `"${titleOf(p)}" is a page, not a database.`) }

export const iconOut = (i?: Icon | null): string | null => (!i ? null : i.t === 'icon' ? i.v + (i.c && i.c !== 'default' ? ':' + i.c : '') : i.v)
export function iconIn(v: any): Icon {
  if (v == null || v === '' || v === 'none') return null
  const s = String(v).trim()
  if (/^(\/|https?:)/.test(s)) return { t: 'img', v: s }
  const m = /^([a-z][a-z0-9-]*)(?::([a-z]+))?$/.exec(s)
  return m ? { t: 'icon', v: m[1], ...(m[2] ? { c: m[2] as any } : {}) } : { t: 'emoji', v: s }
}
const iso = (ms?: number | null) => (ms ? new Date(ms).toISOString() : null)
export const kindName = (p: PRec) => (p.kind === 'db' ? 'database' : isRow(p) ? 'row' : 'page')
export function whereIs(c: Api, p: PRec): { path: string; parent: any } {
  const up = chain(p.id), root = up[up.length - 1], sp = root.space ? spaces.get(root.space) : null
  const names = up.slice(1).reverse().filter((x) => can(levelFor(c.uid, x.id, { link: true }), 'view')).map(titleOf)
  const above = p.parent ? pages.get(p.parent) : null
  return {
    path: [sp ? sp.name : root.owner ? 'Private' : '', ...names].filter(Boolean).join(' / '),
    parent: above && can(levelFor(c.uid, above.id, { link: true }), 'view') ? { type: kindName(above), id: above.id, title: titleOf(above) } : p.space && sp ? { type: 'team', id: sp.id, title: sp.name } : p.parent ? null : { type: 'private' },
  }
}
export function pageOut(c: Api, p: PRec): any {
  return {
    id: p.id, type: kindName(p), title: titleOf(p), url: urlOf(c, p.id), ...(p.icon ? { icon: iconOut(p.icon) } : {}), ...whereIs(c, p),
    ...(p.trashed ? { in_trash: true } : {}), ...(p.opt?.lock ? { locked: true } : {}), created_time: iso(p.ct), created_by: personOut(c, p.cb), edited_time: iso(p.et), edited_by: personOut(c, p.eb),
  }
}

/* ---------- people ---------- */
export function personOut(c: Api, id?: string | null): any {
  const u = id ? users.get(id) : null
  if (!u) return null
  return c.brief ? u.name : { id: u.id, name: u.name, ...(roleIn(c.uid, c.ws) === 'guest' ? {} : { email: u.email }) }
}
const members = (ws: string) => [...(roles.get(ws) || new Map()).keys()].map((id) => users.get(id)!).filter(Boolean)
export function personIn(c: Api, v: any): string {
  const s = (typeof v === 'string' ? v : v?.id || v?.email || v?.name || '').trim().replace(/^@/, '')
  if (s === 'me') return c.uid
  const all = members(c.ws)
  const by = (f: (u: any) => boolean) => all.filter(f)
  const hit = by((u) => u.id === s)[0] || by((u) => u.email?.toLowerCase() === s.toLowerCase())[0]
  if (hit) return hit.id
  const q = fold(s)
  const same = by((u) => fold(u.name) === q)
  const near = same.length ? same : q ? by((u) => fold(u.name).split(/\s+/).some((w) => w === q) || fold(u.name).startsWith(q)) : []
  if (near.length === 1) return near[0].id
  return near.length ? say('which_person', `"${s}" could be ${few(near.map((u) => `${u.name} (${u.email})`))}. Use the email.`) : say('no_such_person', `Nobody here is called "${s}". People: ${few(all.map((u) => u.name))}.`)
}

/* ---------- files ---------- */
let fileKey = ''
const mac = (path: string, until: number) => { fileKey ||= kvGet('file_key') || (() => { const k = secret(32); kvSet('file_key', k); return k })(); return createHmac('sha256', fileKey).update(`${path}|${until}`).digest('base64url').slice(0, 27) }
/** A link to one of our files that works for an hour without signing in. */
export function fileOut(c: { origin: string }, src: string): string {
  const m = /^\/f\/([\w-]+)\/([^?#]*)/.exec(src || '')
  if (!m) return src
  const until = (Math.floor(Date.now() / 6e5) + 7) * 600
  return `${c.origin}/f/${m[1]}/${m[2]}?k=${until}.${mac(m[1], until)}`
}
export function fileLinkOk(id: string, k: any): boolean {
  const m = /^(\d{9,11})\.([\w-]{27})$/.exec(String(k || ''))
  if (!m || +m[1] * 1000 < Date.now()) return false
  const a = Buffer.from(mac(id, +m[1])), b = Buffer.from(m[2])
  return a.length === b.length && timingSafeEqual(a, b)
}
/** Our own links come back as the short address they are saved under. */
export const fileIn = (c: { origin: string }, src: string): string => { const m = /^(https?:\/\/[^/]+)?(\/f\/[\w-]+\/[^?#\s]*)/.exec(src); return m && (!m[1] || m[1] === c.origin) ? m[2] : src }

/* ---------- columns ---------- */
const OUT: Partial<Record<PropType, string>> = { multi: 'multi_select', uid: 'unique_id' }
const IN: Record<string, PropType> = { multi_select: 'multi', multiselect: 'multi', tags: 'multi', unique_id: 'uid', id: 'uid', people: 'person', rich_text: 'text', string: 'text', phone_number: 'phone', last_edited_time: 'edited_time', last_edited_by: 'edited_by', file: 'files', files_and_media: 'files', boolean: 'checkbox', link: 'url', location: 'place' }
export const TYPES_IN = ['text', 'number', 'select', 'multi_select', 'status', 'date', 'person', 'files', 'checkbox', 'url', 'email', 'phone', 'formula', 'relation', 'rollup', 'created_time', 'created_by', 'edited_time', 'edited_by', 'unique_id', 'place']
export const typeOut = (t: PropType) => OUT[t] || t
export const typeIn = (v: any): PropType => { const s = String(v || 'text').trim().toLowerCase().replace(/[\s-]+/g, '_'); const t = IN[s] || s; return TYPES_IN.includes(typeOut(t as PropType)) ? (t as PropType) : say('bad_type', `"${v}" is not a column type. Types: ${TYPES_IN.join(', ')}.`) }
const SELF = new Set<PropType>(['formula', 'rollup', 'created_time', 'created_by', 'edited_time', 'edited_by', 'uid', 'button', 'verification'])
export const seenProps = (props: Prop[]) => props.filter((x) => x.type !== 'button')
export function columnOut(c: Api, x: Prop, all: Prop[], fixed?: Set<string> | string[]): any {
  const rel = x.relation ? pages.get(x.relation.db) : null
  const locked = SELF.has(x.type) || (fixed && [...fixed].includes(x.id))
  return {
    name: x.name, type: typeOut(x.type), ...(c.brief ? {} : { id: x.id }), ...(x.desc ? { description: x.desc } : {}),
    ...(x.opts ? { options: x.opts.map((o) => (c.brief && !o.group ? o.name : { name: o.name, ...(c.brief ? {} : { color: o.color }), ...(o.group ? { group: GROUP_OUT[o.group] } : {}) })) } : {}),
    ...(x.num?.fmt && x.num.fmt !== 'number' ? { format: x.num.fmt } : {}),
    ...(x.relation ? { database: rel && can(levelFor(c.uid, rel.id, { link: true }), 'view') ? { id: rel.id, title: titleOf(rel) } : null, ...(x.relation.limit ? { limit: 1 } : {}) } : {}),
    ...(x.rollup ? { relation: all.find((q) => q.id === x.rollup!.rel)?.name, column: dbs.get(all.find((q) => q.id === x.rollup!.rel)?.relation?.db || '')?.props.find((q) => q.id === x.rollup!.prop)?.name, calculate: x.rollup.fn } : {}),
    ...(x.formula ? { formula: toShown(x.formula.src, all) } : {}), ...(x.uid?.prefix ? { prefix: x.uid.prefix } : {}), ...(locked ? { read_only: true } : {}),
  }
}
export const GROUP_OUT = { todo: 'to_do', doing: 'in_progress', done: 'done' } as const
const groupIn = (v: any) => { const s = fold(String(v || '')).replace(/[\s_-]+/g, ''); return /^(done|complete|completed|finished|تم|خلص)$/.test(s) ? 'done' as const : /^(doing|inprogress|progress|started|جاري)$/.test(s) ? 'doing' as const : 'todo' as const }
/** What a program sends for a column, turned into what the column keeps. */
export function columnIn(c: Api, a: any, props: Prop[], was?: Prop): { type?: PropType; name?: string; prop: any; two?: boolean; backName?: string } {
  if (typeof a === 'string') a = { name: a }
  if (!a || typeof a !== 'object') return say('need_column', 'A column looks like {"name": "Budget", "type": "number"}.')
  const type = a.type !== undefined || !was ? typeIn(a.type) : undefined
  const t = type || was!.type
  const prop: any = {}
  if (a.description !== undefined) prop.desc = String(a.description || '').slice(0, 500)
  if (a.options !== undefined) {
    if (!['select', 'multi', 'status'].includes(t)) return say('no_options', `Only select, multi_select and status columns have options.`)
    if (!Array.isArray(a.options)) return say('need_list', '"options" is a list, like ["High", "Low"] or [{"name": "High", "color": "red"}].')
    prop.opts = a.options.map((o: any): Partial<Opt> => {
      const name = String(typeof o === 'object' ? o?.name : o ?? '').trim()
      const old = was?.opts?.find((q) => fold(q.name) === fold(name) || (o?.id && q.id === o.id))
      return { ...(old ? { id: old.id, group: old.group } : {}), name, color: o?.color || old?.color || 'default', ...(t === 'status' && (o?.group || !old) ? { group: groupIn(o?.group) } : {}) } as any
    }).filter((o: any) => o.name)
    const cols = ['gray', 'blue', 'green', 'yellow', 'orange', 'red', 'purple', 'pink', 'brown']
    prop.opts.forEach((o: any, i: number) => { if (o.color === 'default' && !was) o.color = cols[i % cols.length] })
  }
  if (a.format !== undefined || a.decimals !== undefined) prop.num = { ...was?.num, ...(a.format !== undefined ? { fmt: String(a.format) } : {}), ...(a.decimals !== undefined ? { dec: +a.decimals } : {}) }
  if (t === 'formula' && (a.formula !== undefined || !was)) {
    const src = toStored(String(a.formula || ''), props)
    try { if (src.trim()) compile(src) } catch (e: any) { say('bad_formula', `The formula of "${a.name || was?.name}" is wrong near character ${(e.at ?? 0) + 1} (${String(e.message).replace(/_/g, ' ')}). Columns are written prop("Name").`) }
    prop.formula = { src }
  }
  if (t === 'uid' && a.prefix !== undefined) prop.uid = { prefix: String(a.prefix).slice(0, 20) }
  if (t === 'person' && a.limit !== undefined) prop.person = { limit: a.limit === 1 ? 1 : 0 }
  if (t === 'relation' && (a.database !== undefined || !was)) prop.relation = { db: findDb(c, a.database ?? a.database_id).id, ...(a.limit === 1 ? { limit: 1 } : {}) }
  if (t === 'rollup' && (a.relation !== undefined || !was)) {
    const rel = columnBy(props, a.relation)
    if (rel.type !== 'relation') return say('need_relation', `"${rel.name}" is not a relation. A rollup needs "relation", "column" and "calculate".`)
    prop.rollup = { rel: rel.id, prop: columnBy(dbs.get(rel.relation!.db)!.props, a.column).id, fn: a.calculate || 'show_original' }
  }
  return { type, ...(a.name !== undefined || !was ? { name: String(a.name || '').trim() } : {}), prop, ...(t === 'relation' && a.two_way ? { two: true, backName: typeof a.two_way === 'string' ? a.two_way : a.back_name } : {}) }
}
/** A column by the name people see, or by its id. */
export function columnBy(props: Prop[], name: any): Prop {
  const s = String(name ?? '').trim(), q = fold(s)
  const x = props.find((p) => p.id === s) || props.find((p) => p.name === s) || props.find((p) => fold(p.name) === q) || (/^(title|name)$/i.test(s) ? props.find((p) => p.type === 'title') : undefined)
  return x || say('no_such_column', `There is no column called "${s}". Columns: ${few(seenProps(props).map((p) => p.name))}.`)
}

/* ---------- values out ---------- */
const wall = (ms: number, time?: boolean) => (time ? wallTime(ms) : wallDay(ms))
const pageRef = (c: Api, id: string): any => {
  const p = pages.get(id)
  const ok = p && !p.trashed && can(levelFor(c.uid, id, { link: true }), 'view')
  return { id, title: ok ? titleOf(p) : null }
}
function madeOut(c: Api, v: any): any {
  if (v == null || v === '') return null
  if (Array.isArray(v)) return v.map((x) => madeOut(c, x))
  if (typeof v !== 'object') return v
  switch (v.k) {
    case 'date': return wall(v.s, v.t) + (v.e != null ? '/' + wall(v.e, v.t) : '')
    case 'person': return personOut(c, v.id)
    case 'page': return pageRef(c, v.id)
    default: return computedText(v, c.env) || null
  }
}
export function valueOut(c: Api, x: Prop, r: Row): any {
  const v: any = rawValue(x, r)
  switch (x.type) {
    case 'title': return r.title || ''
    case 'checkbox': return !!v
    case 'select': case 'status': return optOf(x, v)?.name ?? null
    case 'multi': return ((v || []) as string[]).map((o) => optOf(x, o)?.name).filter((n) => n != null)
    case 'date': return v?.s ? (v.e ? `${v.s}/${v.e}` : v.s) : null
    case 'person': return ((v || []) as string[]).map((id) => personOut(c, id)).filter(Boolean)
    case 'created_by': case 'edited_by': return personOut(c, (Array.isArray(v) ? v[0] : v) || (x.type === 'created_by' ? r.cb : r.eb))
    case 'relation': return ((v || []) as string[]).map((id) => pageRef(c, id))
    case 'files': return ((v || []) as any[]).map((f) => ({ name: f.name || '', url: fileOut(c, f.url) }))
    case 'created_time': return iso(r.ct)
    case 'edited_time': return iso(r.et)
    case 'uid': return r.num != null ? (x.uid?.prefix ? `${x.uid.prefix}-${r.num}` : String(r.num)) : null
    case 'place': return v ? { name: v.name, ...(v.addr ? { address: v.addr } : {}), lat: v.lat, lon: v.lon } : null
    case 'verification': return r.verify ? { verified: !r.verify.until || r.verify.until > Date.now(), by: personOut(c, r.verify.by), ...(r.verify.until ? { until: iso(r.verify.until) } : {}) } : null
    case 'formula': case 'rollup': { const m = (r.c || {})[x.id]; return m?.err || m?.k === 'err' ? { error: String(m.err || m.msg || 'error') } : madeOut(c, m ?? null) }
    default: return v ?? null
  }
}
const blank = (v: any) => v == null || v === '' || (Array.isArray(v) && !v.length)
/** For AI, empty cells are left out: what is missing is empty. */
export function rowPropsOut(c: Api, props: Prop[], r: Row, only?: Set<string> | null): Record<string, any> {
  const out: Record<string, any> = {}
  for (const x of seenProps(props)) {
    if (x.type === 'title' || (only && !only.has(x.id))) continue
    const v = valueOut(c, x, r)
    if (!c.brief || !blank(v)) out[x.name] = v
  }
  return out
}
export const rowOutApi = (c: Api, props: Prop[], r: Row, only?: Set<string> | null): any => ({ id: r.id, title: titleOf(r), url: urlOf(c, r.id), ...(r.icon ? { icon: iconOut(r.icon) } : {}), properties: rowPropsOut(c, props, r, only), ...(c.brief ? {} : { created_time: iso(r.ct), edited_time: iso(r.et) }) })

/* ---------- values in ---------- */
const DAYS: Record<string, number> = { today: 0, tomorrow: 1, yesterday: -1 }
function momentIn(c: Api, v: any, name: string): string {
  const s = String(v ?? '').trim()
  if (s.toLowerCase() in DAYS) return wallDay(c.env.now + DAYS[s.toLowerCase()] * 864e5)
  const m = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d)(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/i.exec(s)
  if (m && parseWall(m[1] + (m[2] ? 'T' + m[2] : '')) != null) {
    if (!m[2]) return m[1]
    if (!m[3]) return `${m[1]}T${m[2]}`
    const at = Date.parse(`${m[1]}T${m[2]}:00${/z/i.test(m[3]) ? 'Z' : m[3].replace(/^([+-]\d\d):?(\d\d)$/, '$1:$2')}`)
    if (!Number.isNaN(at)) return wallTime(toWall(at, c.env.tz))
  }
  return say('bad_date', `"${name}" needs a date like 2027-01-31, 2027-01-31T14:30, or a range 2027-01-31/2027-02-03. Got "${s.slice(0, 60)}".`)
}
export function dateIn(c: Api, v: any, name: string): any {
  if (typeof v === 'string') { const [a, b] = v.split(/\s*(?:\/|→|\bto\b)\s*/); return { s: momentIn(c, a, name), ...(b ? { e: momentIn(c, b, name) } : {}) } }
  const s = v?.start ?? v?.s, e = v?.end ?? v?.e
  return { s: momentIn(c, s, name), ...(e ? { e: momentIn(c, e, name) } : {}), ...(v?.reminder ? { rem: String(v.reminder) } : {}) }
}
const listOf = (v: any): any[] => (Array.isArray(v) ? v : [v])
function optIn(x: Prop, v: any, make: boolean, isNew: (n: string) => void): string {
  const s = String(typeof v === 'object' ? v?.name ?? v?.id : v).trim()
  const o = x.opts?.find((p) => p.id === s) || x.opts?.find((p) => fold(p.name) === fold(s))
  if (o) return o.id
  if (make && s) { isNew(s); return s }
  return say('no_such_option', `"${x.name}" has no option "${s}". Options: ${few((x.opts || []).map((p) => p.name))}. To add it, send create_options: true.`)
}
function pageIn(c: Api, x: Prop, v: any): string {
  const s = String(typeof v === 'object' ? v?.id || v?.url || v?.title : v).trim(), db = x.relation!.db
  const id = /\/p\/([\w-]{6,40})/.exec(s)?.[1] || s
  if (pages.get(id)?.parent === db) return id
  const same = [...pages.values()].filter((p) => p.parent === db && !p.trashed && !p.tpl && fold(p.title) === fold(s) && can(levelFor(c.uid, p.id, { link: true }), 'view'))
  if (same.length === 1) return same[0].id
  const t = pages.get(db)
  return same.length ? say('which_row', `${same.length} rows in "${t ? titleOf(t) : ''}" are called "${s}". Use the id: ${same.slice(0, 5).map((p) => p.id).join(', ')}.`) : say('no_such_row', `"${x.name}" links to rows of "${t ? titleOf(t) : ''}", and none is called "${s}". Search that database (${db}) first.`)
}
export function valueIn(c: Api, x: Prop, v: any, o: { make?: boolean; was?: any } = {}): any {
  if (SELF.has(x.type)) return say('fills_itself', `"${x.name}" fills in by itself (${typeOut(x.type)}), so it cannot be set.`)
  if (v === null || v === undefined || v === '') return x.type === 'checkbox' ? false : null
  const many = (one: (q: any) => string) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && (v.add || v.remove)) {
      const out = new Set<string>(o.was || [])
      for (const q of listOf(v.add ?? [])) out.add(one(q))
      for (const q of listOf(v.remove ?? [])) out.delete(one(q))
      return [...out]
    }
    return [...new Set(listOf(v).map(one))]
  }
  switch (x.type) {
    case 'title': case 'text': case 'url': case 'email': case 'phone': return typeof v === 'object' ? say('need_text', `"${x.name}" needs text.`) : String(v)
    case 'number': { const n = typeof v === 'number' ? v : typeof v === 'string' ? parseNumber(v) : null; return n == null || !Number.isFinite(n) ? say('need_number', `"${x.name}" needs a number. Got "${String(v).slice(0, 60)}".`) : n }
    case 'checkbox': return v === true || /^(true|yes|1|x|✓|نعم|صح)$/i.test(String(v))
    case 'select': case 'status': return optIn(x, Array.isArray(v) ? v[0] : v, !!o.make, () => {})
    case 'multi': {
      if (typeof v === 'string' && v.includes(',') && !x.opts?.some((p) => fold(p.name) === fold(v))) v = v.split(',').map((s: string) => s.trim()).filter(Boolean)
      return many((q) => optIn(x, q, !!o.make, () => {}))
    }
    case 'date': return dateIn(c, v, x.name)
    case 'person': return many((q) => personIn(c, q))
    case 'relation': return many((q) => pageIn(c, x, q))
    case 'files': return listOf(v).map((f) => { const url = fileIn(c, String(typeof f === 'string' ? f : f?.url || '')); return /^(\/f\/|https?:)/.test(url) ? { url, name: String(f?.name || decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || '')) } : say('need_link', `"${x.name}" needs links to files (https://…), or files sent to POST /v1/files.`) })
    case 'place': { if (typeof v === 'object' && v.lat != null && v.lon != null) return { name: v.name || '', ...(v.address ? { addr: v.address } : {}), lat: +v.lat, lon: +v.lon }; const p = readPlace(String(v)); return p || say('need_place', `"${x.name}" needs {"name": "…", "lat": 24.7, "lon": 46.6} or a map link.`) }
    default: return v
  }
}
/** Values by column name, ready to be saved. The title may come under its own column's name. */
export function valuesIn(c: Api, props: Prop[], a: any, o: { make?: boolean; was?: Record<string, any>; fixed?: Set<string> } = {}): { title?: string; vals: Record<string, any> } {
  if (a == null) return { vals: {} }
  if (typeof a !== 'object' || Array.isArray(a)) return say('need_object', '"properties" is an object of column name to value, like {"Status": "Done", "Due": "2027-01-31"}.')
  const out: { title?: string; vals: Record<string, any> } = { vals: {} }
  for (const k in a) {
    const x = columnBy(props, k)
    if (x.type === 'title') { out.title = String(a[k] ?? ''); continue }
    if (o.fixed?.has(x.id)) return say('fixed_column', `This account may not change "${x.name}".`, 403)
    out.vals[x.id] = valueIn(c, x, a[k], { make: o.make, was: o.was?.[x.id] })
  }
  return out
}

/* ---------- filters ---------- */
const OPS: Record<string, string> = {
  '=': 'eq', '==': 'eq', equals: 'eq', equal: 'eq', is: 'eq', '!=': 'neq', '<>': 'neq', not_equals: 'neq', does_not_equal: 'neq', is_not: 'neq', '>': 'gt', greater_than: 'gt', more_than: 'gt', '<': 'lt', less_than: 'lt', '>=': 'gte', greater_than_or_equal_to: 'gte', at_least: 'gte', '<=': 'lte', less_than_or_equal_to: 'lte', at_most: 'lte',
  does_not_contain: 'not_contains', starts_with: 'starts', ends_with: 'ends', is_empty: 'empty', is_not_empty: 'not_empty', any_of: 'in', is_any_of: 'in', one_of: 'in', none_of: 'not_in', is_none_of: 'not_in', all_of: 'all', contains_all: 'all', on_or_before: 'on_before', on_or_after: 'on_after', is_before: 'before', is_after: 'after', is_checked: 'checked', is_unchecked: 'unchecked',
}
const PER: Record<Kind, Record<string, string>> = {
  text: { eq: 'is', neq: 'is_not', in: 'is', not_in: 'is_not' }, number: { in: 'eq', not_in: 'neq' }, select: { eq: 'in', neq: 'not_in', contains: 'in', not_contains: 'not_in' }, status: { eq: 'in', neq: 'not_in', contains: 'in', not_contains: 'not_in' },
  multi: { eq: 'all', neq: 'not_in', contains: 'in', not_contains: 'not_in' }, date: { eq: 'on', gt: 'after', lt: 'before', gte: 'on_after', lte: 'on_before', in: 'on' }, person: { eq: 'in', neq: 'not_in', contains: 'in', not_contains: 'not_in' }, relation: { eq: 'in', neq: 'not_in', contains: 'in', not_contains: 'not_in' }, files: {}, checkbox: {}, none: {},
}
const NAMES: Record<string, string> = { eq: 'equals', neq: 'not_equals', gt: '>', lt: '<', gte: '>=', lte: '<=', starts: 'starts_with', ends: 'ends_with', empty: 'is_empty', not_empty: 'is_not_empty', on_before: 'on_or_before', on_after: 'on_or_after', all: 'all_of', rel: 'this / past / next' }
export const opOut = (o: string) => NAMES[o] || o
const UNITS = ['day', 'week', 'month', 'quarter', 'year']
function leafIn(c: Api, f: any, props: Prop[], rows: Row[]): FilterLeaf {
  const x = columnBy(props, f.property ?? f.column ?? f.name)
  const k = x.type === 'verification' ? 'checkbox' : columnKind(x, rows)
  let v = f.value
  let op = String(f.op ?? f.operator ?? f.condition ?? (v === undefined ? 'is_not_empty' : 'eq')).trim().toLowerCase().replace(/[\s-]+/g, '_')
  const per = /^(this|past|last|next)(?:_(\d+))?_(day|week|month|quarter|year)s?$/.exec(op)
  if (k === 'checkbox') { const yes = ['neq', 'is_not', '!=', 'not_equals', 'unchecked', 'is_unchecked'].includes(op) ? !(v === undefined || v === true || v === 'true') : v === undefined || v === true || v === 'true'; return { p: x.id, c: yes ? 'checked' : 'unchecked' } }
  if (k === 'date' && (per || ['this', 'past', 'last', 'next', 'rel'].includes(op))) {
    const dir = per ? per[1] : op === 'rel' ? v?.dir || 'this' : op, unit = per ? per[3] : String(typeof v === 'string' ? v : v?.unit || 'week').replace(/s$/, '')
    if (!UNITS.includes(unit)) return say('bad_filter', `For "${op}", value is one of ${UNITS.join(', ')}, or {"n": 2, "unit": "week"}.`)
    return { p: x.id, c: 'rel', v: { dir: dir === 'last' ? 'past' : dir, n: +(per?.[2] || v?.n || 1), unit } }
  }
  op = OPS[op] || op
  op = PER[k][op] || op
  if (!CONDS[k].includes(op)) return say('bad_filter', `"${x.name}" (${typeOut(x.type)}) cannot be filtered with "${f.op ?? f.operator ?? f.condition}". Use: ${CONDS[k].map(opOut).join(', ')}.`)
  if (['empty', 'not_empty'].includes(op)) return { p: x.id, c: op }
  if (v === undefined || v === null || v === '') return say('need_value', `The filter on "${x.name}" needs a value.`)
  switch (k) {
    case 'number': { const n = typeof v === 'number' ? v : parseNumber(String(Array.isArray(v) ? v[0] : v)); if (n == null) return say('need_number', `The filter on "${x.name}" needs a number.`); v = n; break }
    case 'select': case 'multi': v = listOf(v).map((q) => optIn(x, q, false, () => {})); break
    case 'status': v = listOf(v).map((q) => { const g = { to_do: 'todo', in_progress: 'doing', done: 'done', complete: 'done' }[String(q).toLowerCase().replace(/[\s-]+/g, '_')]; const o = x.opts?.find((p) => p.id === q || fold(p.name) === fold(String(q))); return o ? o.id : g ? 'g:' + g : optIn(x, q, false, () => {}) }); break
    case 'person': v = listOf(v).map((q) => (q === 'me' ? 'me' : personIn(c, q))); break
    case 'relation': v = listOf(v).map((q) => pageIn(c, x, q)); break
    case 'date': {
      if (op === 'between') { const d = dateIn(c, Array.isArray(v) ? { start: v[0], end: v[1] } : v, x.name); v = { s: d.s.slice(0, 10), e: (d.e || d.s).slice(0, 10) } } else v = momentIn(c, Array.isArray(v) ? v[0] : v?.start ?? v, x.name).slice(0, 10)
      break
    }
    default: v = String(Array.isArray(v) ? v[0] : v)
  }
  return { p: x.id, c: op, v }
}
/** Filters as people write them: a list means "all of these"; {"or": […]} and {"and": […]} can be nested. */
export function filterIn(c: Api, f: any, props: Prop[], rows: Row[], depth = 0): FilterGroup | undefined {
  if (f == null) return undefined
  if (depth > 5) return say('bad_filter', 'Filters can be nested five deep.')
  const one = (x: any): FilterLeaf | FilterGroup => (x && typeof x === 'object' && !Array.isArray(x) ? (x.and || x.or ? filterIn(c, x, props, rows, depth + 1)! : leafIn(c, x, props, rows)) : say('bad_filter', 'A filter looks like {"property": "Status", "op": "equals", "value": "Done"}.'))
  if (Array.isArray(f)) return f.length ? { op: 'and', items: f.map(one) } : undefined
  if (Array.isArray(f.or)) return { op: 'or', items: f.or.map(one) }
  if (Array.isArray(f.and)) return { op: 'and', items: f.and.map(one) }
  return { op: 'and', items: [one(f)] }
}
export function sortsIn(s: any, props: Prop[]): Sort[] {
  return listOf(s ?? []).map((x) => { const t = typeof x === 'string' ? { property: x.replace(/^-/, ''), direction: x.startsWith('-') ? 'desc' : 'asc' } : x; return { p: columnBy(props, t.property ?? t.column).id, d: /^desc/i.test(String(t.direction || '')) ? 'desc' as const : 'asc' as const } })
}
export const viewOut = (c: Api, v: View, props: Prop[]): any => ({ id: v.id, name: v.name || v.type, type: v.type, ...(c.brief ? {} : { filtered: !!v.cfg.filter?.items?.length, sorted_by: (v.cfg.sorts || []).map((s) => props.find((p) => p.id === s.p)?.name).filter(Boolean) }), ...(v.cfg.group ? { grouped_by: props.find((p) => p.id === v.cfg.group!.p)?.name } : {}) })
