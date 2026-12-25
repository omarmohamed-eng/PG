// Everything another program can do here, as one list. Claude and ChatGPT see it as tools, the REST API as routes,
// and the assistant inside the app uses it too. Each one goes through the same calls the browser makes, so a program
// can never do more than the person who connected it.
import type { AggFn, Prop, Row, ViewType } from '../../shared/types.ts'
import { isBot } from '../../shared/agents.ts'
import { AGGS, aggregate, cellText, columnKind, filterOk, fold, groupRows, rowsIn, sortRows } from '../../shared/engine.ts'
import type { J } from '../../shared/schema.ts'
import { can, canSeeSpace, hiddenProps, levelFor, spaceLevel } from '../access.ts'
import { all as rowsOf, get, newId } from '../db.ts'
import { agents, dbs, isRow, kids, pages, roles, someone, spaces, users, viewList, type PRec } from '../store.ts'
import { methods } from '../rpc.ts'
import { Calc } from '../compute.ts'
import { nextColor, openDb } from '../data.ts'
import { loose } from '../docs.ts'
import { peopleOf, sharedWith } from '../pages.ts'
import { rowOut } from '../rt.ts'
import { bodyText } from '../social.ts'
import { search } from '../find.ts'
import { changeText, pageText, readBlocks } from './text.ts'
import { columnBy, columnIn, columnOut, filterIn, find, findDb, iconIn, iconOut, kindName, pageOut, personOut, rowOutApi, rowPropsOut, say, seenProps, sortsIn, titleOf, TYPES_IN, urlOf, valuesIn, viewOut, whereIs, type Api } from './shape.ts'

export interface Schema { type?: string | string[]; description?: string; properties?: Record<string, Schema>; required?: string[]; items?: Schema; enum?: any[]; minimum?: number; maximum?: number; maxItems?: number; default?: any; additionalProperties?: boolean | Schema; examples?: any[] }
export interface Op { name: string; title: string; desc: string; input: Schema; write?: boolean; bins?: boolean; again?: boolean; run: (c: Api, a: any) => any }

export const S = (description: string, more: Schema = {}): Schema => ({ type: 'string', description, ...more })
const Num = (description: string, minimum = 1, maximum = 100): Schema => ({ type: 'integer', description, minimum, maximum })
const Yes = (description: string): Schema => ({ type: 'boolean', description })
export const List = (items: Schema, description: string, maxItems = 100): Schema => ({ type: 'array', items, description, maxItems })
export const O = (properties: Record<string, Schema>, required: string[] = [], description?: string): Schema => ({ type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false, ...(description ? { description } : {}) })
const Any = (description: string): Schema => ({ description })
const call = (c: Api, m: string, a: any) => methods[m](c, a)

/* ---------- checking what was sent ---------- */
const kindOf = (v: any) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v)
export function check(s: Schema, v: any, at = ''): void {
  const here = at || 'The input'
  if (s.type) {
    const want = Array.isArray(s.type) ? s.type : [s.type], got = kindOf(v)
    if (!want.some((t) => t === got || (t === 'integer' && got === 'number' && Number.isInteger(v)))) say('bad_input', `${here} should be ${want.map((t) => (t === 'array' ? 'a list' : t === 'integer' ? 'a whole number' : /^[ao]/.test(t) ? 'an ' + t : 'a ' + t)).join(' or ')}, not ${got === 'array' ? 'a list' : got}.`)
  }
  if (s.enum && !s.enum.includes(v)) say('bad_input', `${here} should be one of: ${s.enum.join(', ')}.`)
  if (typeof v === 'number' && ((s.minimum != null && v < s.minimum) || (s.maximum != null && v > s.maximum))) say('bad_input', `${here} should be between ${s.minimum} and ${s.maximum}.`)
  if (Array.isArray(v)) {
    if (s.maxItems != null && v.length > s.maxItems) say('too_many', `${here} can have up to ${s.maxItems} items in one call; ${v.length} were sent.`)
    if (s.items) v.forEach((x, i) => check(s.items!, x, `${at || 'item'}[${i}]`))
  } else if (v && typeof v === 'object' && s.properties) {
    for (const k of s.required || []) if (v[k] === undefined) say('bad_input', `${at ? at + '.' : ''}${k} is missing.`)
    for (const k in v) {
      if (v[k] === undefined) continue
      if (s.properties[k]) { if (v[k] !== null || !s.properties[k].type) check(s.properties[k], v[k], at ? `${at}.${k}` : k) } else if (s.additionalProperties === false) say('bad_input', `${at ? at + '.' : ''}${k} is not known here. Use: ${Object.keys(s.properties).join(', ')}.`)
    }
  }
}

/* ---------- places ---------- */
/** Where a new page goes: inside a page, in a team, or in the person's private pages. */
function placeOf(c: Api, v: any): { parent?: string; space?: string; ws?: string } {
  if (v == null || v === '' || v === 'private') return isBot(c.uid) ? say('need_place', `You have no private pages. Say where it goes with "in" or "to": one of your places, or a page inside them. Your places: ${given(c).map((p) => `${p.title} (${p.id})`).join(', ') || 'none'}.`) : { ws: c.ws }
  const s = String(v).trim()
  const team = spaces.get(s) || [...spaces.values()].find((x) => x.ws === c.ws && !x.arch && canSeeSpace(c.uid, x) && fold(x.name) === fold(s))
  if (team && team.ws === c.ws && canSeeSpace(c.uid, team)) return { space: team.id }
  if (!/\/p\/|^[\w-]{12,40}$/.test(s)) return say('no_such_place', `"${s}" is neither a page id or link, nor a team. Teams: ${teams(c).map((t) => t.title).join(', ') || 'none'}. Leave it out to use the private pages.`)
  return { parent: find(c, s, 'page', 'content').id }
}
/** The pages an agent was given one by one. */
const given = (c: Api) => (agents.get(c.uid)?.places || []).filter((x) => x.k === 'page').map((x) => pages.get(x.id)).filter((p): p is PRec => !!p && seen(c, p)).map((p) => listed(c, p))
const teams = (c: Api) => [...spaces.values()].filter((x) => x.ws === c.ws && !x.arch && canSeeSpace(c.uid, x)).sort((a, b) => (a.pos < b.pos ? -1 : 1)).map((x) => ({ id: x.id, title: x.name, type: 'team', ...(can(spaceLevel(c.uid, x), 'content') ? {} : { read_only: true }) }))
const seen = (c: Api, p: PRec) => !p.trashed && !p.tpl && p.kind !== 'sync' && can(levelFor(c.uid, p.id, { link: true }), 'view')
const listed = (c: Api, p: PRec) => ({ id: p.id, type: kindName(p), title: titleOf(p), ...(p.icon ? { icon: iconOut(p.icon) } : {}), ...(p.kind === 'db' ? { rows: kids(p.id).length } : kids(p.id).some((k) => seen(c, k)) ? { has_pages: true } : {}) })

/* ---------- databases ---------- */
interface Open { p: PRec; props: Prop[]; fixed: Set<string>; rows: Row[] }
const read = (c: Api, id: string): Open => { const o = openDb(id, c.uid); return { p: pages.get(id)!, props: o.db.props, fixed: new Set(o.db.fixed || []), rows: o.rows } }
const describe = (c: Api, o: Open) => ({
  columns: seenProps(o.props).map((x) => columnOut(c, x, o.props, o.fixed)),
  views: viewList(o.p.id).filter((v) => !v.dash).map((v) => viewOut(c, v, o.props)),
})
const viewBy = (id: string, name: any) => {
  const vs = viewList(id).filter((v) => !v.dash), s = String(name).trim()
  return vs.find((v) => v.id === s) || vs.find((v) => fold(v.name || v.type) === fold(s)) || say('no_such_view', `There is no view called "${s}". Views: ${vs.map((v) => `"${v.name || v.type}"`).join(', ')}.`)
}
const FNS = Object.values(AGGS).flat().concat(['count_all'] as AggFn[])
const fnIn = (v: any): AggFn => { const s = fold(String(v || 'count_all')).replace(/[\s-]+/g, '_'); const f = ({ count: 'count_all', avg: 'average', mean: 'average', total: 'sum' } as Record<string, AggFn>)[s] || (s as AggFn); return FNS.includes(f) ? f : say('bad_calc', `"${v}" is not a calculation. Use: ${[...new Set(FNS)].join(', ')}.`) }
function query(c: Api, a: any): any {
  const o = read(c, findDb(c, a.id).id)
  const { props } = o
  let rows = o.rows
  const v = a.view ? viewBy(o.p.id, a.view) : null
  if (v) rows = rowsIn({ filter: v.cfg.filter, quick: v.cfg.quick }, props, rows, c.env)
  const f = filterIn(c, a.filter, props, o.rows)
  if (f) rows = rows.filter((r) => filterOk(f, props, r, c.env))
  if (a.search) { const ws = fold(a.search).split(/\s+/).filter(Boolean); rows = rows.filter((r) => { const t = fold(seenProps(props).map((x) => cellText(x, r, c.env)).join(' ')); return ws.every((w) => t.includes(w)) }) }
  const total = rows.length
  const only = a.columns?.length ? new Set<string>(a.columns.map((n: string) => columnBy(props, n).id)) : null
  const calcs = (a.calculate || []).map((q: any) => { const fn = fnIn(q.fn ?? q.function); return { fn, x: fn === 'count_all' && q.property == null ? undefined : columnBy(props, q.property) } })
  const work = (rs: Row[]) => Object.fromEntries(calcs.map((q: any) => { const r = aggregate(rs, q.x, q.fn, c.env); return [q.x ? `${q.fn}(${q.x.name})` : q.fn, r.n ?? (r.text || null)] }))
  if (a.group_by) {
    const x = columnBy(props, a.group_by), k = columnKind(x, o.rows)
    const by = a.group_dates_by || (k === 'date' ? 'month' : undefined)
    const gs = groupRows(sortRows(rows, sortsIn(a.sort, props), props, c.env), { p: x.id, ...(by ? { by } : {}), hideEmpty: true }, props, c.env)
    return { total, groups: gs.filter((g) => g.rows.length).map((g) => ({ name: g.name, count: g.rows.length, ...work(g.rows) })), ...(calcs.length ? { all: work(rows) } : {}) }
  }
  const sorts = sortsIn(a.sort, props)
  rows = sortRows(rows, sorts.length ? sorts : v?.cfg.sorts, props, c.env)
  const from = a.cursor ? Math.max(0, parseInt(String(a.cursor), 10) || 0) : 0
  const n = Math.min(a.limit || 50, 200)
  const page = rows.slice(from, from + n)
  return { total, rows: page.map((r) => rowOutApi(c, props, r, only)), ...(from + n < rows.length ? { next_cursor: String(from + n) } : {}), ...(calcs.length ? { calculated: work(rows) } : {}) }
}
const lines = (a: any, c: Api, page: string | null): J[] | undefined => (a.content ? readBlocks(c, a.content, page) : undefined)
/** Options that were asked for by name and do not exist yet are added once, and the values point to them. */
function makeOpts(c: Api, db: string, list: Record<string, any>[]) {
  for (const x of dbs.get(db)!.props) {
    if (!['select', 'multi', 'status'].includes(x.type)) continue
    const have = new Set((x.opts || []).map((o) => o.id)), opts = [...(x.opts || [])], ids = new Map<string, string>()
    const one = (v: any) => {
      if (v == null || have.has(v)) return v
      const k = fold(String(v))
      if (!ids.has(k)) { const o = { id: newId(6), name: String(v).slice(0, 200), color: nextColor(opts), ...(x.type === 'status' ? { group: 'todo' as const } : {}) }; opts.push(o); ids.set(k, o.id) }
      return ids.get(k)
    }
    for (const v of list) if (v[x.id] != null) v[x.id] = Array.isArray(v[x.id]) ? v[x.id].map(one) : one(v[x.id])
    if (ids.size) call(c, 'prop.set', { db, id: x.id, patch: { opts }, addOnly: true })
  }
}
const nth = (many: boolean, i: number, f: () => any) => { try { return f() } catch (e: any) { if (many && e.text) e.text = `Row ${i + 1}: ${e.text}`; throw e } }
function addRows(c: Api, db: PRec, list: any[], make: boolean): PRec[] {
  const o = read(c, db.id)
  const tpls = kids(db.id, { tpl: true })
  // Everything is read before anything is saved, so a mistake in the last row does not leave the first ones behind.
  const ready = list.map((r, i) => nth(list.length > 1, i, () => {
    const v = valuesIn(c, o.props, r.properties, { make, fixed: o.fixed })
    const t = r.template ? tpls.find((x) => x.id === r.template || fold(x.title) === fold(String(r.template))) || say('no_such_template', `There is no template called "${r.template}". Templates: ${tpls.map((x) => x.title).join(', ') || 'none'}.`) : null
    return { title: String(r.title ?? v.title ?? ''), props: v.vals, tpl: t?.id, icon: r.icon ? iconIn(r.icon) : undefined, blocks: lines(r, c, null) }
  }))
  if (make) makeOpts(c, db.id, ready.map((r) => r.props))
  const out = (call(c, 'row.add', { db: db.id, rows: ready.map((r) => ({ ...r, blocks: r.tpl ? undefined : r.blocks })) }) as any[]).map((r) => pages.get(r.id)!)
  ready.forEach((r, i) => { if (r.tpl && list[i].content) changeText(c, out[i].id, { append: list[i].content }) })
  return out
}
function setRows(c: Api, list: { p: PRec; r: any }[], make: boolean) {
  const ready = list.map(({ p, r }, i) => nth(list.length > 1, i, () => {
    const { hide, fixed } = hiddenProps(c.uid, p.parent!, levelFor(c.uid, p.parent!))
    if (p.opt?.lock) say('locked', `"${titleOf(p)}" is locked, so it cannot be changed.`, 403)
    const v = valuesIn(c, dbs.get(p.parent!)!.props.filter((x) => !hide.has(x.id)), r.properties, { make, was: p.props, fixed })
    const title = r.title ?? v.title
    return { id: p.id, db: p.parent!, props: { ...v.vals, ...(title != null ? { title: String(title) } : {}) } }
  }))
  if (make) for (const db of new Set(ready.map((r) => r.db))) makeOpts(c, db, ready.filter((r) => r.db === db).map((r) => r.props))
  const rows = ready.filter((r) => Object.keys(r.props).length)
  if (rows.length) { const { moved } = call(c, 'row.set', { rows: rows.map(({ id, props }) => ({ id, props })) }); c.moved?.push(...moved) }
}

/* ---------- comments ---------- */
export function commentIn(c: Api, text: string): any[] {
  const us = [...(roles.get(c.ws) || new Map()).keys()].map((id) => users.get(id)!).filter((u) => u?.name).sort((a, b) => b.name.length - a.name.length)
  const out: any[] = []
  let left = text
  for (;;) {
    const at = left.indexOf('@')
    if (at < 0) break
    const rest = left.slice(at + 1).toLowerCase()
    const u = us.find((x) => rest.startsWith(x.name.toLowerCase()) || (x.email && rest.startsWith(x.email.toLowerCase())))
    if (!u) { out.push(left.slice(0, at + 1)); left = left.slice(at + 1); continue }
    if (at) out.push(left.slice(0, at))
    out.push({ u: u.id, n: u.name })
    left = left.slice(at + 1 + (rest.startsWith(u.name.toLowerCase()) ? u.name.length : u.email!.length))
  }
  if (left) out.push(left)
  return out.reduce<any[]>((r, x) => { if (typeof x === 'string' && typeof r[r.length - 1] === 'string') r[r.length - 1] += x; else r.push(x); return r }, [])
}
const threadsOf = (c: Api, page: string, done: boolean) => rowsOf('SELECT * FROM threads WHERE page=? ORDER BY ct', page).filter((t) => done || !t.done).map((t) => ({
  thread: t.id, ...(t.quote ? { about: t.quote } : {}), ...(t.done ? { resolved: true } : {}),
  comments: rowsOf('SELECT * FROM comments WHERE thread=? ORDER BY ct', t.id).map((m) => ({ by: personOut(c, m.by), at: new Date(m.ct).toISOString(), text: bodyText(JSON.parse(m.body)) })),
}))

/* ---------- pictures ---------- */
const coverIn = (v: any) => (v == null || v === '' || v === 'none' ? null : /^(\/|https?:)/.test(v) ? { t: 'img', v } : { t: 'grad', v: String(v) })

const MD = 'Content is Markdown. Besides the usual signs it may use: <callout icon="💡" color="blue_background">…</callout>, <details><summary>…</summary>…</details> for a toggle, <columns><column>…</column><column>…</column></columns>, <tabs><tab title="…">…</tab></tabs>, <toc/>, - [ ] tasks, $$maths$$, ```mermaid diagrams, <mention user="name or email"/>, <mention date="2027-01-31"/>, {color="red"} after a block\'s text, <span color="blue">…</span>, <embed src="https://…"> and <bookmark url="https://…"/>. Tags that open and close stand on lines of their own.'
const FILTER = 'A filter, or a list of filters that must all match: {"property": "Status", "op": "equals", "value": "Done"}. ops: equals, not_equals, contains, not_contains, starts_with, ends_with, any_of, none_of, >, <, >=, <=, before, after, on_or_before, on_or_after, between, this_week, past_7_days, next_2_weeks, is_empty, is_not_empty. People accept "me"; status accepts the groups to_do, in_progress and done. Combine with {"or": [ … ]} or {"and": [ … ]}.'
const PROPS = 'Values by column name: {"Status": "In progress", "Due": "2027-01-31", "Owner": "sara@…", "Tags": ["A", "B"], "Budget": 1200, "Done": true}. Dates may be a range "2027-01-31/2027-02-03" or carry a time "2027-01-31T14:30". People go by name, email or "me"; links to other rows by id or exact title. null empties a cell. {"add": [ … ]} or {"remove": [ … ]} changes part of a list.'
const COLUMN = O({
  name: S('The column\'s name'), type: S('What it holds', { enum: TYPES_IN }), description: S('A note about the column'),
  options: List(Any('A name, or {"name", "color", "group"}'), 'For select, multi_select and status. Status options have a group: to_do, in_progress or done.', 200),
  format: S('For numbers: number, commas, percent, sar, egp, usd, eur, aed…'), decimals: Num('For numbers: how many decimals', 0, 8), formula: S('For formulas, such as prop("Price") * prop("Count")'),
  database: S('For relations: the id of the other database'), two_way: Any('For relations: true, or the name of the column to add on the other side'), limit: Num('1 allows one person or one linked row only', 0, 1),
  relation: S('For rollups: the name of the relation column here'), column: S('For rollups: the name of the column on the other side'), calculate: S('For rollups: sum, average, count_all, percent_checked, show_original…'), prefix: S('For unique_id: letters before the number'),
}, ['name'])
const VIEW = O({
  type: S('How it looks', { enum: ['table', 'board', 'list', 'gallery', 'calendar', 'timeline', 'chart', 'form', 'map', 'feed'] }), name: S('The view\'s name'),
  group_by: S('Column to group by (boards need a status, select or person column)'), date: S('Date column, for calendars and timelines'), end_date: S('Column with the end date, for timelines'),
  filter: Any(FILTER), sort: Any('A column name, "-Column" for descending, or a list of them'), columns: List(S(''), 'The columns to show; the others are hidden', 200),
}, ['type'])
function viewIn(c: Api, db: PRec, v: any): any {
  const o = read(c, db.id)
  const id = (n: any) => columnBy(o.props, n).id
  const cfg: any = {}
  if (v.group_by) cfg.group = { p: id(v.group_by) }
  if (v.type === 'chart' && v.group_by) { cfg.chart = { kind: 'column', x: { p: id(v.group_by) }, y: { fn: 'count_all' }, height: 'm', labels: true, grid: 'y' }; delete cfg.group }
  if (v.date) cfg.dateProp = id(v.date)
  if (v.end_date) cfg.endProp = id(v.end_date)
  if (v.filter) cfg.filter = filterIn(c, v.filter, o.props, o.rows)
  if (v.sort) cfg.sorts = sortsIn(v.sort, o.props)
  if (v.columns) { const show: string[] = v.columns.map(id); cfg.order = [...new Set(['title', ...show])]; if (v.type === 'table') cfg.hidden = o.props.filter((x) => x.type !== 'title' && !show.includes(x.id)).map((x) => x.id); else cfg.shown = show }
  return { type: v.type as ViewType, name: v.name || '', cfg }
}
const EDITS = List(O({ find: S('Text that is in the page now, copied exactly'), replace: S('What takes its place'), all: Yes('Change every place it is found') }, ['find', 'replace']), 'Changes to parts of the page. Better than content when most of the page stays.', 50)

export const OPS: Op[] = [
  {
    name: 'search', title: 'Search', desc: 'Find pages, databases and database rows by the words in their titles and text. Returns the best matches first, with a few words around each match. An empty query gives the pages changed last. Then use fetch to read one.',
    input: O({ query: S('Words to look for, in Arabic or English'), type: S('Only pages or only databases', { enum: ['page', 'database'] }), in: S('Id of a page or team to look inside'), edited_within_days: Num('Only what changed lately', 1, 3650), limit: Num('How many results, 20 unless said otherwise', 1, 50) }, ['query']),
    run: (c, a) => {
      const l = search(c.uid, c.ws, a.query, { kind: a.type === 'database' ? 'db' : a.type, in: a.in ? (spaces.has(a.in) ? a.in : find(c, a.in).id) : undefined, since: a.edited_within_days, n: a.limit || 20 })
      return {
        ...(l[0]?.near ? { note: 'No page has all of these words. These come closest, so check that they are what was meant.' } : {}),
        results: l.map((r: any) => {
          const p = pages.get(r.id)!
          return { id: p.id, title: titleOf(p), url: urlOf(c, p.id), type: kindName(p), path: whereIs(c, p).path, ...(r.snip ? { text: r.snip.replace(/[\u0001\u0002]/g, '') } : {}), edited_time: new Date(p.et).toISOString() }
        }),
      }
    },
  },
  {
    name: 'fetch', title: 'Read a page or database', desc: 'Read one page, database or row by its id or link. A page comes back as Markdown with its properties; long pages come in pieces (use "from" with the "next" number). A database comes back with its columns, views and first rows; use query_database for the rest. Tags such as <block id="…"> stand for things text cannot show: leave them as they are when you write the page back.',
    input: O({ id: S('The id or link'), from: Num('Where to go on reading a long page', 0, 1e9) }, ['id']),
    run: (c, a) => {
      const p = find(c, a.id)
      if (dbs.has(p.id)) {
        const o = read(c, p.id), top = query(c, { id: p.id, limit: 10 })
        const d = describe(c, o), desc = dbs.get(p.id)!.settings.desc
        const text = [desc || '', `Columns: ${d.columns.map((x) => `${x.name} (${x.type}${x.options ? ': ' + x.options.map((q: any) => q.name || q).join(', ') : ''})`).join('; ')}`, `Views: ${d.views.map((v) => `${v.name} (${v.type})`).join('; ')}`, `First ${top.rows.length} of ${top.total} rows:`, ...top.rows.map((r: any) => `- ${r.title} [${r.id}] ${JSON.stringify(r.properties)}`)].filter(Boolean).join('\n')
        return { id: p.id, title: titleOf(p), text, url: urlOf(c, p.id), metadata: { ...meta(c, p), rows: top.total } }
      }
      const t = pageText(c, p.id, a.from || 0)
      const extra = a.from ? [] : loose(p.id).filter((k) => seen(c, k)).map((k) => ({ id: k.id, title: titleOf(k), type: kindName(k) }))
      return { id: p.id, title: titleOf(p), text: t.text, url: urlOf(c, p.id), metadata: { ...meta(c, p), ...(isRow(p) ? { properties: rowProps(c, p) } : {}), ...(extra.length ? { more_pages: extra } : {}), ...(t.next ? { next: t.next, length: t.length } : {}) } }
    },
  },
  {
    name: 'list_pages', title: 'Browse pages', desc: 'See how the workspace is arranged. Without "in" it lists the teams, their top pages and the private pages. With "in" it lists what is directly inside that page or team.',
    input: O({ in: S('Id or link of a page, or id of a team') }),
    run: (c, a) => {
      if (a.in && !spaces.has(a.in)) { const p = find(c, a.in); if (dbs.has(p.id)) return say('is_db', `"${titleOf(p)}" is a database: use query_database.`); return { in: { id: p.id, title: titleOf(p) }, pages: kids(p.id).filter((k) => seen(c, k)).slice(0, 300).map((k) => listed(c, k)) } }
      const inside = (key: string) => kids(key).filter((k) => seen(c, k)).slice(0, 200).map((k) => listed(c, k))
      const ts = teams(c).filter((t) => !a.in || t.id === a.in)
      if (a.in && !ts.length) return say('not_found', 'There is no such team here, or this account cannot see it.', 404)
      return { teams: ts.map((t) => ({ ...t, pages: inside('s:' + t.id) })), ...(a.in ? {} : isBot(c.uid) ? { your_pages: given(c) } : { private: inside('w:' + c.ws).filter((k) => pages.get(k.id)!.owner === c.uid), shared: sharedWith(c.uid, c.ws).filter((p) => seen(c, p)).slice(0, 100).map((p) => listed(c, p)) }) }
    },
  },
  {
    name: 'get_database', title: 'Read a database\'s columns', desc: 'The columns of a database with their types and options, its views and its row templates. Read this before adding or changing rows, to use the right column names and options.',
    input: O({ id: S('The id or link of the database') }, ['id']),
    run: (c, a) => { const o = read(c, findDb(c, a.id).id), desc = dbs.get(o.p.id)!.settings.desc; const ts = kids(o.p.id, { tpl: true }); return { ...pageOut(c, o.p), ...(desc ? { description: desc } : {}), rows: o.rows.length, ...describe(c, o), ...(ts.length ? { templates: ts.map((t) => ({ id: t.id, name: titleOf(t) })) } : {}) } },
  },
  {
    name: 'query_database', title: 'Read rows', desc: 'Read the rows of a database, filtered, sorted and searched, or counted and added up by group. Prefer calculate and group_by to reading every row when only totals are needed. Cells that are empty are left out.',
    input: O({
      id: S('The id or link of the database'), view: S('Start from the filters and order of this view (its name or id)'), filter: Any(FILTER), sort: Any('A column name, "-Column" for descending, or a list of them'), search: S('Only rows with these words in any column'),
      columns: List(S('Column name'), 'Only these columns', 100), limit: Num('Rows in one answer, 50 unless said otherwise', 1, 200), cursor: S('next_cursor of the answer before, for the next rows'),
      group_by: S('Answer with groups by this column instead of rows'), group_dates_by: S('For a date column', { enum: ['day', 'week', 'month', 'quarter', 'year'] }), calculate: List(O({ property: S('Column name'), fn: S('sum, average, median, min, max, count_all, count_values, count_unique, count_empty, percent_checked, earliest, latest…') }, ['fn']), 'Work these out for all matching rows, or for each group', 20),
    }, ['id']),
    run: query,
  },
  {
    name: 'list_comments', title: 'Read comments', desc: 'The comment threads of a page, open ones unless include_resolved is true.',
    input: O({ page: S('The id or link of the page'), include_resolved: Yes('Also the threads marked as done') }, ['page']),
    run: (c, a) => ({ threads: threadsOf(c, find(c, a.page).id, !!a.include_resolved) }),
  },
  {
    name: 'list_people', title: 'List people', desc: 'The people of this workspace with their emails, for person columns, mentions and comments.',
    input: O({ query: S('Part of a name or email') }),
    run: (c, a) => { const q = fold(a.query || ''); return { me: someone(c.uid)?.name, people: (peopleOf(c.ws, c.uid) as any[]).filter((u) => !q || fold(u.name).includes(q) || (u.email || '').toLowerCase().includes(q)).map((u) => ({ id: u.id, name: u.name, ...(u.email ? { email: u.email } : {}), ...(u.title ? { title: u.title } : {}), role: u.role })) } },
  },
  {
    name: 'create_page', title: 'Create a page', write: true, desc: `Create a page, in a team, inside another page, or in the private pages of the person when "in" is left out. For a row of a database use add_rows. ${MD}`,
    input: O({ title: S('The title'), content: S('The body, in Markdown. Do not repeat the title in it.'), in: S('Id or link of the page to put it in, or the name or id of a team'), icon: S('An emoji such as 📌, or "none"'), cover: S('Address of a picture') }, ['title']),
    run: (c, a) => {
      const to = placeOf(c, a.in)
      if (to.parent && dbs.has(to.parent)) return pageOut(c, addRows(c, pages.get(to.parent)!, [a], false)[0])
      const m = call(c, 'page.create', { ...to, title: a.title, icon: a.icon ? iconIn(a.icon) : null, cover: a.cover ? coverIn(a.cover) : null, blocks: lines(a, c, null) })
      return pageOut(c, pages.get(m.id)!)
    },
  },
  {
    name: 'update_page', title: 'Change a page', write: true, desc: `Change a page or a row: its title, icon, values, or text. For text use "edits" for small changes, "append" or "prepend" to add, and "content" only to write the whole page again. An earlier version is kept, so changes can be undone from the page's history. Sub-pages are never removed by changing text. ${MD}`,
    input: O({ id: S('The id or link of the page'), title: S('A new title'), icon: S('An emoji, or "none"'), cover: S('Address of a picture, or "none"'), properties: Any('For a row. ' + PROPS), edits: EDITS, append: S('Markdown to add at the end'), prepend: S('Markdown to add at the start'), content: S('Markdown that takes the place of the whole body'), create_options: Yes('Add select options that do not exist yet') }, ['id']),
    run: (c, a) => {
      const p = find(c, a.id, 'page', 'content')
      if (a.properties && !isRow(p)) return say('not_a_row', `"${titleOf(p)}" is not a row of a database, so it has no properties.`)
      if (a.icon !== undefined || a.cover !== undefined || (a.title !== undefined && !isRow(p))) call(c, 'page.set', { id: p.id, ...(a.title !== undefined && !isRow(p) ? { title: a.title } : {}), ...(a.icon !== undefined ? { icon: iconIn(a.icon) } : {}), ...(a.cover !== undefined ? { cover: coverIn(a.cover) } : {}) })
      if (isRow(p) && (a.properties || a.title !== undefined)) setRows(c, [{ p, r: a }], !!a.create_options)
      const text = ['content', 'append', 'prepend', 'edits'].some((k) => a[k] !== undefined) ? changeText(c, p.id, a) : null
      return { ...pageOut(c, p), ...(isRow(p) ? { properties: rowProps(c, p) } : {}), ...(text ? { text_changed: text.changed, ...(text.kept.length ? { note: `${text.kept.length} sub-page(s) were missing from the new text and were kept at the end. Use move_to_trash to remove a page.` } : {}) } : {}) }
    },
  },
  {
    name: 'add_rows', title: 'Add rows', write: true, desc: `Add up to 100 rows to a database in one call. Read get_database first for the column names and options. ${PROPS}`,
    input: O({ database: S('The id or link of the database'), rows: List(O({ title: S('The row\'s name'), properties: Any(PROPS), content: S('The body of the row\'s page, in Markdown'), icon: S('An emoji'), template: S('Start from this row template (name or id)') }), 'The rows', 100), create_options: Yes('Add select options that do not exist yet. Otherwise an unknown option is refused.') }, ['database', 'rows']),
    run: (c, a) => {
      if (!a.rows.length) return say('empty', '"rows" is empty.')
      const db = findDb(c, a.database, 'content')
      const made = addRows(c, db, a.rows, !!a.create_options)
      return { added: made.length, rows: made.map((p) => ({ id: p.id, title: titleOf(p), url: urlOf(c, p.id) })) }
    },
  },
  {
    name: 'update_rows', title: 'Change rows', write: true, again: true, desc: `Change values in up to 200 rows in one call; columns that are not named stay as they are. ${PROPS}`,
    input: O({ rows: List(O({ id: S('The row\'s id or link'), title: S('A new name'), properties: Any(PROPS) }, ['id']), 'The rows to change', 200), create_options: Yes('Add select options that do not exist yet') }, ['rows']),
    run: (c, a) => {
      const list = a.rows.map((r: any) => { const p = find(c, r.id, 'row', 'content'); return isRow(p) ? { p, r } : say('not_a_row', `"${titleOf(p)}" is a page, not a row: use update_page.`) })
      setRows(c, list, !!a.create_options)
      return { changed: list.length, rows: list.slice(0, 50).map(({ p }: any) => ({ id: p.id, title: titleOf(p), url: urlOf(c, p.id), properties: rowProps(c, p) })) }
    },
  },
  {
    name: 'create_database', title: 'Create a database', write: true, desc: 'Create a database with its columns, and optionally its views and first rows. Every database has a title column already: do not list it. For tasks, use a status column, a person column and a date column.',
    input: O({ title: S('The title'), in: S('Id or link of the page to put it in, or the name or id of a team. Private pages when left out.'), icon: S('An emoji'), description: S('What it is for'), title_column: S('The name of the title column, "Name" unless said otherwise'), inline: Yes('Show the table inside the page rather than as a link'), columns: List(COLUMN, 'The columns besides the title', 100), views: List(VIEW, 'Views to add. A table is always there.', 20), rows: List(O({ title: S('The row\'s name'), properties: Any(PROPS), content: S('Markdown'), icon: S('An emoji') }), 'First rows', 100) }, ['title']),
    run: (c, a) => {
      const to = placeOf(c, a.in)
      if (to.parent && dbs.has(to.parent)) return say('in_db', 'A database cannot be made directly inside another database. Put it in a row\'s page, or in a page.')
      // Columns are read before anything is made, so a mistake leaves nothing half done.
      const cols = (a.columns || []).filter((x: any) => fold(x.name) !== fold(a.title_column || '') || !a.title_column)
      cols.forEach((x: any) => { if (!['formula', 'rollup'].includes(String(x.type))) columnIn(c, x, []) })
      const m = call(c, 'page.create', { ...to, kind: 'db', title: a.title, icon: a.icon ? iconIn(a.icon) : null, inline: !!a.inline, props: [{ type: 'title', name: a.title_column || (c.env.lang === 'en' ? 'Name' : 'الاسم') }], settings: a.description ? { desc: a.description } : {} })
      const db = pages.get(m.id)!
      try {
        for (const x of cols) addColumn(c, db, x)
        for (const v of a.views || []) { const w = viewIn(c, db, v); if (w.type === 'table' && !v.name && !Object.keys(w.cfg).length) continue; call(c, 'view.add', { owner: db.id, db: db.id, ...w }) }
        if (a.rows?.length) addRows(c, db, a.rows, true)
      } catch (e) { call(c, 'page.trash', { ids: [db.id] }); throw e }
      const o = read(c, db.id)
      return { ...pageOut(c, db), rows: o.rows.length, ...describe(c, o) }
    },
  },
  {
    name: 'update_database', title: 'Change a database', write: true, desc: 'Change a database itself: its title, description, columns and views. Removing a column also removes its values, so ask the person first.',
    input: O({
      id: S('The id or link of the database'), title: S('A new title'), icon: S('An emoji, or "none"'), description: S('What it is for'), add_columns: List(COLUMN, 'Columns to add', 50),
      change_columns: List(O({ ...COLUMN.properties, new_name: S('A new name for the column') }, ['name']), 'Columns to change, by their present name. "options" is the whole new list: options left out are removed from the rows too.', 50),
      remove_columns: List(S('Column name'), 'Columns to remove, with everything in them', 50), add_views: List(VIEW, 'Views to add', 20), remove_views: List(S('View name or id'), 'Views to remove', 20),
    }, ['id']),
    run: (c, a) => {
      const db = findDb(c, a.id, 'edit'), d = dbs.get(db.id)!
      if (d.settings.locked) return say('locked', `"${titleOf(db)}" is locked, so its columns and views cannot be changed.`, 403)
      if (a.title !== undefined || a.icon !== undefined) call(c, 'page.set', { id: db.id, ...(a.title !== undefined ? { title: a.title } : {}), ...(a.icon !== undefined ? { icon: iconIn(a.icon) } : {}) })
      if (a.description !== undefined) call(c, 'db.set', { id: db.id, settings: { desc: a.description || null } })
      const gone = (a.remove_columns || []).map((n: string) => { const x = columnBy(d.props, n); return x.type === 'title' ? say('is_title', 'The title column cannot be removed.') : x })
      for (const x of a.add_columns || []) addColumn(c, db, x)
      for (const x of a.change_columns || []) {
        const was = columnBy(d.props, x.name), { name: _n, new_name, ...rest } = x
        const w = columnIn(c, { ...rest, ...(new_name !== undefined ? { name: new_name } : {}) }, d.props, was)
        call(c, 'prop.set', { db: db.id, id: was.id, patch: { ...(w.name !== undefined ? { name: w.name } : {}), ...w.prop, ...(w.type && w.type !== was.type ? { type: w.type } : {}) }, ...(w.two ? { two: true, backName: w.backName } : {}) })
      }
      for (const x of gone) call(c, 'prop.drop', { db: db.id, id: x.id })
      for (const v of a.add_views || []) call(c, 'view.add', { owner: db.id, db: db.id, ...viewIn(c, db, v) })
      for (const n of a.remove_views || []) call(c, 'view.drop', { id: viewBy(db.id, n).id })
      const o = read(c, db.id)
      return { ...pageOut(c, db), rows: o.rows.length, ...describe(c, o) }
    },
  },
  {
    name: 'add_comment', title: 'Comment', write: true, desc: 'Comment on a page, or answer in a thread. "@Full Name" tells that person. Comments are for people to read: do not use them for content that belongs in the page.',
    input: O({ page: S('The id or link of the page'), text: S('The comment'), thread: S('Answer in this thread (from list_comments)'), about: S('Words from the page that the comment is about') }, ['page', 'text']),
    run: (c, a) => {
      const p = find(c, a.page, 'page', 'comment'), body = commentIn(c, a.text)
      if (a.thread) { const t = get('SELECT page FROM threads WHERE id=?', String(a.thread)); if (t?.page !== p.id) return say('no_such_thread', 'There is no such thread on this page. Read list_comments.') }
      const t = a.thread ? call(c, 'comment.add', { thread: a.thread, body }) : call(c, 'thread.add', { page: p.id, body, quote: a.about })
      return { thread: t.id, page: { id: p.id, title: titleOf(p), url: urlOf(c, p.id) } }
    },
  },
  {
    name: 'move_page', title: 'Move a page', write: true, again: true, desc: 'Move a page or database into another page, a team, or the private pages. Who can open it changes with the place, so ask the person before moving something out of a team or into one.',
    input: O({ id: S('The id or link of the page to move'), to: S('Id or link of the new parent page, the name or id of a team, or "private"') }, ['id', 'to']),
    run: (c, a) => { const p = find(c, a.id, 'page', 'full'); call(c, 'page.move', { id: p.id, ...placeOf(c, a.to) }); return pageOut(c, p) },
  },
  {
    name: 'move_to_trash', title: 'Move to trash', write: true, bins: true, again: true, desc: 'Move pages, databases or rows to the trash, or bring them back with restore: true. They stay in the trash until somebody empties it. Ask the person before moving anything to the trash.',
    input: O({ ids: List(S('Id or link'), 'What to move', 200), restore: Yes('Bring them back from the trash') }, ['ids']),
    run: (c, a) => { const list = a.ids.map((x: any) => find(c, x, 'page', 'content')); const ids = list.map((p: PRec) => p.id); if (a.restore) call(c, 'page.restore', { ids }); else call(c, 'page.trash', { ids }); return { [a.restore ? 'restored' : 'moved_to_trash']: list.map((p: PRec) => ({ id: p.id, title: titleOf(p) })) } },
  },
]
function addColumn(c: Api, db: PRec, x: any) {
  const w = columnIn(c, x, dbs.get(db.id)!.props)
  if (!w.name) return say('need_name', 'Every column needs a name.')
  if (dbs.get(db.id)!.props.some((q) => fold(q.name) === fold(w.name!))) return say('same_name', `There is already a column called "${w.name}".`)
  call(c, 'prop.add', { db: db.id, type: w.type, name: w.name, prop: w.prop, ...(w.two ? { two: true, backName: w.backName } : {}) })
}
const meta = (c: Api, p: PRec) => { const { id: _i, title: _t, url: _u, ...m } = pageOut(c, p); return m }
function rowProps(c: Api, p: PRec): any {
  const { hide } = hiddenProps(c.uid, p.parent!, levelFor(c.uid, p.parent!, { link: true }))
  return rowPropsOut(c, dbs.get(p.parent!)!.props.filter((x) => !hide.has(x.id)), rowOut(p, new Calc(c.env), hide))
}
export const opBy = (name: string): Op | undefined => OPS.find((o) => o.name === name)
