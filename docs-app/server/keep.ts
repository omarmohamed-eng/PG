// What a formula, a rollup or a button may read for the person who writes it: never more than that person sees.
import type { Action, Prop } from '../shared/types.ts'
import { columnsIn } from '../shared/formula.ts'
import { can, Deny, hiddenProps, levelFor, need } from './access.ts'
import { dbs, isRow, pages, type PRec } from './store.ts'

const every = (db: string) => new Set(dbs.get(db)?.props.map((x) => x.id))
/** The columns of a table someone does not see: all of them when the table is closed to them and they are not on one of its rows. */
export function keptFrom(uid: string | null, db: string, row?: string | null): Set<string> {
  let l = levelFor(uid, db, { link: true })
  if (!can(l, 'view') && row) l = levelFor(uid, row, { link: true })
  return can(l, 'view') ? hiddenProps(uid, db, l).hide : every(db)
}
/** Columns that only some people see, whoever is asking. */
export const limited = (db: string) => new Set(dbs.get(db)?.props.filter((x) => x.access?.view).map((x) => x.id))

type Table = { id: string; props: Prop[] }
const named = (t: Table | undefined, names: Set<string>) => (t?.props || []).filter((x) => names.has('#' + x.id) || names.has(x.name) || (x.type === 'title' && names.has('Name')))
/** The tables whose rows a column can hand on to a formula. */
function leadsTo(t: Table, x: Prop, deep: number): string[] {
  if (deep > 5) return []
  if (x.type === 'relation') return x.relation && dbs.has(x.relation.db) ? [x.relation.db] : []
  if (x.type === 'formula') return [...reads(t, x.formula?.src || '', deep + 1).into]
  if (x.type !== 'rollup') return []
  const far = dbs.get(t.props.find((q) => q.id === x.rollup?.rel)?.relation?.db || ''), y = far?.props.find((q) => q.id === x.rollup!.prop)
  return far && y ? leadsTo(far, y, deep + 1) : []
}
/** The columns a formula reads, in its own table and in the ones its relations lead to. */
function reads(t: Table, src: string, deep = 0): { uses: [string, string][]; into: Set<string> } {
  const { near, far } = columnsIn(src), into = new Set<string>(), uses: [string, string][] = [], todo: string[] = []
  const go = (at: Table, x: Prop) => { uses.push([at.id, x.id]); for (const d of leadsTo(at, x, deep)) if (!into.has(d)) { into.add(d); todo.push(d) } }
  for (const x of named(t, near)) go(t, x)
  while (todo.length) { const at = dbs.get(todo.pop()!); for (const x of named(at, far)) go(at!, x) }
  return { uses, into }
}
/** Refuses a column that would bring out something its writer cannot see. What it was before is left as it is. */
export function vet(uid: string, t: Table, x: Prop, was?: Prop) {
  const same = (k: 'relation' | 'rollup' | 'formula') => was?.type === x.type && JSON.stringify(was[k]) === JSON.stringify(x[k])
  const kept = (db: string) => (db === t.id && !dbs.has(db) ? new Set<string>() : keptFrom(uid, db))
  if (x.type === 'relation' && x.relation && x.relation.db !== t.id && !(was?.type === 'relation' && was.relation?.db === x.relation.db)) { if (!dbs.has(x.relation.db)) throw new Deny('need_db', 400); need(uid, x.relation.db, 'view') }
  if (x.type === 'rollup' && x.rollup && !same('rollup')) {
    const far = t.props.find((q) => q.id === x.rollup!.rel)?.relation?.db
    if (kept(t.id).has(x.rollup.rel) || (far && (far !== t.id || dbs.has(far)) && kept(far).has(x.rollup.prop))) throw new Deny('hidden_column')
  }
  if (x.type === 'formula' && x.formula?.src && !same('formula') && reads(t, x.formula.src).uses.some(([db, id]) => kept(db).has(id))) throw new Deny('hidden_column')
}

/** A webhook without its address and keys, for people who only use the button or read the table. */
const bare = (a: Action): Action => (a.k === 'webhook' ? { k: 'webhook', url: '' } : a)
export const plainButton = (x: Prop): Prop => (x.button?.actions?.some((a) => a.k === 'webhook') ? { ...x, button: { ...x.button, actions: x.button.actions.map(bare) } } : x)
/** What a change says to someone reading the activity: nothing about columns they do not see, and no words of a page that is closed to them. */
export function saidTo(uid: string, page: string | null, data: any): any {
  const p = page ? pages.get(page) : undefined
  if (!p || !data) return data
  if (!can(levelFor(uid, p.id, { link: true }), 'view')) { const { from: _f, to: _t, title: _n, name: _m, ...rest } = data; return rest }
  return isRow(p) && (data.from || data.to) ? { ...data, from: seenOf(uid, p, data.from), to: seenOf(uid, p, data.to) } : data
}
/** Values kept from an earlier day, for the columns that are still there and that this person sees. */
export function seenOf(uid: string | null, row: PRec, vals: Record<string, any> | null | undefined) {
  const hide = keptFrom(uid, row.parent!, row.id), now = new Set(dbs.get(row.parent!)?.props.map((x) => x.id))
  return vals && Object.fromEntries(Object.entries(vals).filter(([k]) => k === 'title' || (now.has(k) && !hide.has(k))))
}
