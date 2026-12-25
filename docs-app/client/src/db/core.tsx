// What every view of a database shares: its settings with this person's unsaved changes, its rows worked out,
// and the things people do to rows and columns. Changes show at once and are undone if the server refuses them.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { generateNKeysBetween } from 'fractional-indexing'
import { atLeast, type DbData, type Opt, type Prop, type PropType, type Row, type View, type ViewCfg, type ViewType } from '../../../shared/types.ts'
import { cellText, defaultsFromFilter, filterOk, fold, leafOk, sortRows, type Env } from '../../../shared/engine.ts'
import { call } from '../api.ts'
import { watch, unwatch } from '../live.ts'
import { bump, did, env, loadDb, local, oops, putRow, S, setLocal, toast, tryIt, UNTITLED, useT, type DbState, refOf } from '../store.ts'
import { count, errText, L } from '../i18n.ts'
import { setTitle } from '../actions.tsx'
import { touch } from '../ui.tsx'
import { openRow, peekList, type OpenMode } from './open.ts'
import { SITE } from '../sitecfg.ts'

/* ---------- a view's settings ---------- */
/** Filters and sorts stay with the person who changed them until they are saved for everyone. */
const LATER = new Set(['filter', 'quick', 'sorts'])
const overs = new Map<string, any>()
const sending = new Map<string, { patch: any; t: any }>()
const same = (a: any, b: any) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
export function overOf(v: string): any { let o = overs.get(v); if (!o) overs.set(v, (o = local<any>('v:' + v, {}))); return o }
export const unsaved = (v: View) => Object.keys(overOf(v.id)).length > 0
export const cfgOf = (v: View): ViewCfg => ({ ...v.cfg, ...sending.get(v.id)?.patch, ...overOf(v.id) })
function setOver(v: View, o: any) { overs.set(v.id, o); setLocal('v:' + v.id, Object.keys(o).length ? o : null); bump('views:' + v.owner) }
const folds = (c: any) => ({ ...c, group: c.group && { ...c.group, closed: 0 }, sub: c.sub && { ...c.sub, closed: 0 } })
export function setCfg(v: View, may: boolean, patch: Partial<ViewCfg>, now = false, quiet = false) {
  const old: any = cfgOf(v), was: any = Object.fromEntries(Object.keys(patch).map((k) => [k, old[k]]))
  // Opening and closing a group is a way of looking, not a change to undo.
  if (!quiet && !same(folds(was), folds(patch))) {
    const to = (p: any) => () => setCfg(S.views.get(v.owner)?.find((q) => q.id === v.id) || v, may, p, now, true)
    did({ key: 'view:' + v.id + Object.keys(patch), undo: to(was), redo: to({ ...patch }) })
  }
  const later: any = {}, save: any = {}
  for (const k in patch) (may && (now || !LATER.has(k)) ? save : later)[k] = (patch as any)[k] ?? null
  if (Object.keys(later).length) { const o = { ...overOf(v.id), ...later }; for (const k in o) if (same(o[k], (v.cfg as any)[k])) delete o[k]; setOver(v, o) }
  if (!Object.keys(save).length) return
  const w = sending.get(v.id) || { patch: {}, t: null }
  clearTimeout(w.t)
  w.patch = { ...w.patch, ...save }
  sending.set(v.id, w)
  bump('views:' + v.owner)
  w.t = setTimeout(async () => {
    const sent = w.patch
    try { const n = await call('view.set', { id: v.id, cfg: sent }); putView(n) } catch (e) { oops(e) }
    if (sending.get(v.id)?.patch === sent) sending.delete(v.id)
    bump('views:' + v.owner)
  }, 260)
}
export function putView(v: View) { const l = S.views.get(v.owner); if (!l) return; const i = l.findIndex((x) => x.id === v.id); S.views.set(v.owner, i < 0 ? [...l, v] : l.map((x) => (x.id === v.id ? v : x))); bump('views:' + v.owner) }
export const dropOver = (v: View) => setOver(v, {})
export async function saveForAll(v: View) { const o = overOf(v.id); if (await tryIt(call('view.set', { id: v.id, cfg: o }).then(putView))) toast(L('اتحفظ للكل', 'Saved for everyone')); else if (!unsaved(v)) return; setOver(v, {}) }

/* ---------- columns ---------- */
export const orderProps = (props: Prop[], order?: string[]) => { if (!order?.length) return props; const at = new Map(order.map((id, i) => [id, i])); return props.map((p, i) => [p, i] as const).sort((a, b) => (at.get(a[0].id) ?? 1e5 + a[1]) - (at.get(b[0].id) ?? 1e5 + b[1])).map((x) => x[0]) }
/** Tables show every column until it is hidden. Other layouts show only what was chosen, starting with the few that say most. */
export function shownProps(props: Prop[], v: View, cfg: ViewCfg): Prop[] {
  const l = orderProps(props, cfg.order)
  if (v.type === 'table') { const h = new Set(cfg.hidden || []); return l.filter((p) => !h.has(p.id) && (!cfg.shown || cfg.shown.includes(p.id) || p.type === 'title' || cfg.hidden)) }
  if (cfg.shown) { const s = new Set(cfg.shown); return l.filter((p) => s.has(p.id) && p.type !== 'title') }
  const skip = new Set([v.type === 'board' ? cfg.group?.p : '', cfg.dateProp, cfg.place])
  const main = (['status', 'select', 'multi', 'date', 'person'] as PropType[]).flatMap((t) => l.filter((p) => p.type === t && !skip.has(p.id)).slice(0, 1))
  return ['list', 'board', 'gallery', 'feed'].includes(v.type) ? l.filter((p) => main.slice(0, 3).includes(p)) : l.filter((p) => main.filter((x) => x.type === 'select' || x.type === 'status').slice(0, 1).includes(p))
}
export function toggleShown(x: Vw, id: string, on: boolean) {
  if (x.v.type === 'table') x.set({ hidden: on ? (x.cfg.hidden || []).filter((q) => q !== id) : [...(x.cfg.hidden || []), id], shown: undefined })
  else { const now = x.shown.map((p) => p.id); x.set({ shown: on ? [...now, id] : now.filter((q) => q !== id) }) }
}

/* ---------- its dates in another calendar ---------- */
/** Whether the dates of this view can be followed from the calendar someone uses elsewhere. */
export const datesOut = (x: Pick<Vw, 'props'>, v: View) => !SITE && !!S.me?.id && !['chart', 'form', 'dashboard'].includes(v.type) && x.props.some((p) => p.type === 'date' || p.id === v.cfg.dateProp)
export const outCal = (x: Pick<Vw, 'd' | 'title'>, v: View) => { import('../callink.tsx').then((m) => m.calWin({ view: v.id, name: [v.name, x.title || UNTITLED()].filter(Boolean).join(' · '), icon: x.d.page?.icon, kind: 'db' })) }

/* ---------- one view, ready to draw ---------- */
export interface NewRow { props?: Record<string, any>; title?: string; tpl?: string | null; before?: string; after?: string; top?: boolean; open?: boolean; parentRow?: string; icon?: any; blocks?: any[] }
export interface Vw {
  db: string; owner: string; page: string; d: DbState; v: View; cfg: ViewCfg; props: Prop[]; shown: Prop[]; rows: Row[]; all: number; env: Env; title: string
  /** May change rows, the database's columns, and this view. */
  may: boolean; mayDb: boolean; mayView: boolean; /** A table that follows an outside source gets its rows from there, and loses them there. */ mayAdd: boolean; mayDrop: boolean; full: boolean; inline: boolean; q: string; sorted: boolean
  set(patch: Partial<ViewCfg>, now?: boolean): void
  open(id: string, e?: any, isNew?: boolean): void
  add(o?: NewRow): Promise<Row | undefined>
}
/** Rows just made in a view stay on screen even when they do not match its filter yet. */
const held = new Map<string, Set<string>>()
export const openMode = (v: View, cfg: ViewCfg): OpenMode => (touch || innerWidth < 900 ? 'full' : cfg.openIn || (['gallery', 'calendar', 'feed'].includes(v.type) ? 'center' : 'side'))

export function useDb(db: string, owner = db) {
  const n = useT('db:' + db), m = useT('views:' + owner)
  useT('minute'); useT('refs')
  const [err, setErr] = useState<any>(null)
  useEffect(() => { let live = true; watch(db); loadDb(db, owner).then(() => live && setErr(null)).catch((e) => live && setErr(e)); return () => { live = false; unwatch(db) } }, [db, owner])
  const d = S.dbs.get(db)
  return { d: d?.rows ? d : undefined, views: S.views.get(owner), err, n, m }
}
export function makeView(o: { d: DbState; v: View; owner: string; page: string; inline: boolean; q?: string; mayPage?: boolean }): Omit<Vw, 'rows' | 'all'> {
  const { d, v, owner, page, inline } = o
  const cfg = cfgOf(v), lock = !!d.db.settings.locked || !!d.page?.opt?.lock, bin = !!d.page?.trashed
  const mayDb = atLeast(d.level, 'edit') && !lock && !bin, own = owner === v.db
  const mayView = own ? mayDb : !!o.mayPage
  const props = d.db.props, sync = d.db.settings.sync, may = atLeast(d.level, 'content') && !d.page?.opt?.lock && !bin
  const x: any = {
    db: v.db, owner, page, d, v, cfg, props, shown: shownProps(props, v, cfg), env: env(), title: d.page?.title || '', may, mayAdd: may && !sync, mayDrop: may && (!sync || !!sync.keep), mayDb, mayView, full: atLeast(d.level, 'full'), inline, q: o.q || '', sorted: !!cfg.sorts?.length,
    set: (p: any, now?: boolean) => setCfg(v, mayView, p, now),
    open: (id: string, e: any, isNew?: boolean) => { peekList.ids = x.rows?.map((r: Row) => r.id) || []; openRow(id, openMode(v, cfg), e, isNew) },
  }
  x.add = async (n: NewRow = {}) => { if (sync) { toast(errText('synced_rows'), { bad: true }); return } return addRow(x, n) }
  return x
}
export function pickRows(x: Pick<Vw, 'd' | 'v' | 'cfg' | 'props' | 'env' | 'q'>, more?: (r: Row) => boolean): Row[] {
  const { cfg, props, env: e } = x
  const keep = held.get(x.v.id), quick = cfg.quick || [], f = fold(x.q.trim())
  const l: Row[] = []
  for (const r of x.d.rows.values()) {
    if (keep?.has(r.id)) { l.push(r); continue }
    if (!filterOk(cfg.filter, props, r, e) || !quick.every((q) => leafOk(q, props, r, e)) || (more && !more(r))) continue
    if (f && !props.some((p) => fold(cellText(p, r, e)).includes(f))) continue
    l.push(r)
  }
  return sortRows(l, cfg.sorts, props, e)
}
/** The rows of a view, worked out again only when something they depend on changed. */
export function useRows(x: Omit<Vw, 'rows' | 'all'>, n: number, more?: (r: Row) => boolean, key = ''): Vw {
  const c = x.cfg
  const rows = useMemo(() => pickRows(x, more), [n, x.v.id, JSON.stringify([c.filter, c.quick, c.sorts]), x.q, x.env, key])
  const y = x as Vw
  y.rows = rows; y.all = x.d.rows.size
  return y
}
export const useHeld = (v: string) => useEffect(() => () => { held.delete(v) }, [v])
/** What a settings window needs to keep itself current while it is open. */
export type Src = { db: string; owner: string; page: string; inline: boolean; vid: string; mayPage?: boolean; add?: any }
export const srcOf = (x: Vw): Src => ({ db: x.db, owner: x.owner, page: x.page, inline: x.inline, vid: x.v.id, mayPage: x.mayView })
export function useSrc(s: Src): Vw | null {
  useT('db:' + s.db); useT('views:' + s.owner)
  const d = S.dbs.get(s.db), v = S.views.get(s.owner)?.find((q) => q.id === s.vid)
  if (!d || !v) return null
  const x = makeView({ d, v, owner: s.owner, page: s.page, inline: s.inline, mayPage: s.mayPage }) as Vw
  x.rows = pickRows(x); x.all = d.rows.size
  return x
}
/** Keeps a small window in step with the view it was opened from. */
export function Live({ x, children }: { x: Vw; children: (x: Vw) => ReactNode }) { const [src] = useState(() => srcOf(x)); const n = useSrc(src); return n ? <>{children(n)}</> : null }
/** Always the newest view, for parts that should not redraw each time it changes. */
export const useNow = <T,>(x: T) => { const r = useRef(x); r.current = x; return r }

/* ---------- rows ---------- */
export const rowOf = (db: string, id: string): Row | undefined => S.dbs.get(db)?.rows?.get(id) || S.dbs.get(db)?.tpls?.find((t) => t.id === id) || (S.pages.get(id) as Row | undefined)
type Change = { id: string; props: Record<string, any> }
const lite = (v: any) => (v === '' || v === undefined || (Array.isArray(v) && !v.length) ? null : v)
function show(db: string, l: Change[]) {
  for (const c of l) {
    const r = rowOf(db, c.id)
    if (!r) continue
    const props = { ...(r.props || {}) }
    let title = r.title
    for (const k in c.props) { const v = lite(c.props[k]); if (k === 'title') title = String(c.props[k] ?? ''); else if (v == null || v === false) delete props[k]; else props[k] = v }
    putRow(db, { ...r, title, props, et: Date.now(), eb: S.me.id })
  }
}
const oldVals = (db: string, l: Change[]): Change[] => l.map((c) => { const r = rowOf(db, c.id); return { id: c.id, props: Object.fromEntries(Object.keys(c.props).map((k) => [k, k === 'title' ? r?.title ?? '' : r?.props?.[k] ?? null])) } })
/** Changes together with the rows that moved along with them. What a change says itself wins, then what was named first. */
function along(l: Change[], more: Change[]): Change[] {
  const out = new Map<string, Change['props']>()
  for (const c of l) out.set(c.id, { ...out.get(c.id), ...c.props })
  for (const c of more) out.set(c.id, { ...c.props, ...out.get(c.id) })
  return [...out].map(([id, props]) => ({ id, props }))
}
/** Changes rows, and says how to take that back and make it again. Tasks waiting for one of them may move along on the server; taking it back then brings all of them home ("still": nothing follows from it). */
function change(db: string, l: Change[], o: { make?: boolean; still?: boolean } = {}): { sent: Promise<boolean>; undo: () => Promise<boolean>; redo: () => Promise<boolean> } {
  const was = oldVals(db, l)
  let back = was, again = l
  if (!o.make) show(db, l)
  const sent: Promise<boolean> = call('row.set', { rows: l, ...o }).then((r: { moved: { id: string; was: Change['props']; now: Change['props'] }[] }) => {
    back = along(was, r.moved.map((m) => ({ id: m.id, props: m.was })))
    again = along(l, r.moved.map((m) => ({ id: m.id, props: m.now })).reverse())
    return true
  }, (e) => { show(db, was); oops(e); return false })
  return { sent, undo: () => sent.then(() => change(db, back, { still: true }).sent), redo: () => change(db, again, { make: o.make, still: true }).sent }
}
export function setVals(db: string, l: Change[], o: { make?: boolean } = {}): Promise<boolean> {
  if (!l.length) return Promise.resolve(true)
  const { sent, undo, redo } = change(db, l, o)
  did({ undo, redo })
  return sent
}
export const setVal = (db: string, id: string, p: Prop, v: any) => { if (p.type === 'title') { const was = rowOf(db, id)?.title || ''; if (was === v) return; setTitle(id, v); did({ undo: () => setTitle(id, was), redo: () => setTitle(id, v) }) } else setVals(db, [{ id, props: { [p.id]: v } }]) }

export async function addRow(x: Omit<Vw, 'rows' | 'all'>, o: NewRow = {}): Promise<Row | undefined> {
  const { open, ...rest } = o
  const props = { ...defaultsFromFilter(x.cfg.filter, x.props, x.env, x.cfg.quick), ...(o.props || {}) }
  const r: Row | undefined = await tryIt(call('row.add', { db: x.db, ...rest, props }))
  if (!r) return
  let h = held.get(x.v.id)
  if (!h) held.set(x.v.id, (h = new Set()))
  h.add(r.id)
  putRow(x.db, r)
  did({ undo: () => dropRows(x.db, [r.id], true), redo: () => call('page.restore', { ids: [r.id] }) })
  if (open) x.open(r.id, null, true)
  return r
}
export function dropRows(db: string, ids: string[], quiet = false) {
  const d = S.dbs.get(db)
  const was = ids.map((id) => rowOf(db, id)).filter(Boolean) as Row[]
  for (const id of ids) d?.rows.delete(id)
  bump('db:' + db)
  const back = () => { was.forEach((r) => putRow(db, r)); return tryIt(call('page.restore', { ids })) }
  const p = call('page.trash', { ids }).catch((e) => { was.forEach((r) => putRow(db, r)); oops(e) })
  if (!quiet) {
    did({ undo: back, redo: () => dropRows(db, ids, true) })
    toast(ids.length > 1 ? L(`${count(ids.length, ['صفحة', 'صفحتين', 'صفحات', 'صفحة'], ['page', 'pages'])} راحت المهملات`, `${ids.length} pages moved to trash`) : L('راحت المهملات', 'Moved to trash'), { act: { label: L('رجّع', 'Undo'), f: back } })
  }
  return p
}
export async function dupRows(x: Pick<Vw, 'db' | 'v'>, ids: string[]) {
  for (const id of ids) { const p = await tryIt(call('page.dup', { id })); if (p) { let h = held.get(x.v.id); if (!h) held.set(x.v.id, (h = new Set())); h.add(p.id) } }
}
type Place = { before?: string; after?: string; top?: boolean }
const inOrder = (l: Iterable<Row>) => [...l].sort((a, b) => (a.pos < b.pos ? -1 : a.pos > b.pos ? 1 : a.ct - b.ct))
/** Puts rows between two others, first on screen and then on the server. */
function place(db: string, ids: string[], to: Place) {
  const d = S.dbs.get(db)
  if (!d) return call('row.move', { ids, ...to })
  const l = inOrder(d.rows.values()).filter((r) => !ids.includes(r.id)), was = ids.map((id) => d.rows.get(id)!).filter(Boolean)
  const i = to.top ? 0 : to.before ? l.findIndex((r) => r.id === to.before) : l.findIndex((r) => r.id === to.after) + 1
  let ks: string[] = []
  try { ks = generateNKeysBetween(l[i - 1]?.pos || null, l[i]?.pos || null, ids.length) } catch { /* two rows share a place; the server sorts it out */ }
  ids.forEach((id, n) => { const r = d.rows.get(id); if (r && ks[n]) putRow(db, { ...r, pos: ks[n] }) })
  return call('row.move', { ids, ...to }).catch((e) => { was.forEach((r) => { const n = rowOf(db, r.id); if (n) putRow(db, { ...n, pos: r.pos }) }); oops(e) })
}
/** Moves rows to another place, to other values, or both at once: one step to undo. */
export function moveRows(db: string, ids: string[], to: { before?: string; after?: string }, vals?: Record<string, any> | ((r: Row) => Record<string, any> | null)) {
  const d = S.dbs.get(db)!, rows = ids.map((id) => d.rows.get(id)!).filter(Boolean), go = !!(to.before || to.after)
  // Rows that sat together go back together, after the row that was above them.
  const back: { ids: string[]; to: Place }[] = []
  if (go) inOrder(d.rows.values()).forEach((r, i, l) => { if (!ids.includes(r.id)) return; const up = l[i - 1]; if (up && ids.includes(up.id)) back[back.length - 1].ids.push(r.id); else back.push({ ids: [r.id], to: up ? { after: up.id } : { top: true } }) })
  const next = vals ? rows.map((r) => ({ id: r.id, props: (typeof vals === 'function' ? vals(r) : vals) || {} })).filter((q) => Object.keys(q.props).length) : []
  if (!go && !next.length) return
  const put = async (l: { ids: string[]; to: Place }[]) => { for (const m of l) await place(db, m.ids, m.to) }
  const there = go ? [{ ids, to }] : [], c = next.length ? change(db, next) : null
  did({ undo: () => Promise.all([c?.undo(), put(back)]), redo: () => Promise.all([c?.redo(), put(there)]) })
  void put(there)
}

/* ---------- changing columns ---------- */
export function putDb(n: DbData) { const d = S.dbs.get(n.id); if (d) { d.db = n; bump('db:' + n.id) } }
/** What can be put back by itself. Types, formulas and links change the rows' values too. */
const PLAIN = new Set(['name', 'icon', 'desc', 'opts', 'num', 'date', 'hideIn'])
const ids = (l?: Opt[]) => (l || []).map((o) => o.id).sort().join()
/** Puts a column back as it was, leaving alone the choices added since. */
const propTo = (db: string, id: string, p: Partial<Prop>) => () => { const now = S.dbs.get(db)?.db.props.find((q) => q.id === id)?.opts || []; return setProp(db, id, p.opts ? { ...p, opts: [...p.opts.filter((o) => now.some((n) => n.id === o.id)), ...now.filter((n) => !p.opts!.some((o) => o.id === n.id))] } : p, {}, true) }
export async function setProp(db: string, id: string, patch: Partial<Prop>, more: any = {}, quiet = false): Promise<Prop | undefined> {
  const d = S.dbs.get(db)
  const was = d?.db, old: any = was?.props.find((p) => p.id === id), keys = Object.keys(patch)
  if (!quiet && old && !Object.keys(more).length && keys.every((k) => PLAIN.has(k)) && (!patch.opts || ids(patch.opts) === ids(old.opts))) did({ key: 'prop:' + id + keys, undo: propTo(db, id, Object.fromEntries(keys.map((k) => [k, old[k] ?? null]))), redo: propTo(db, id, patch) })
  // Names, options and formats show straight away; a new type waits for its values.
  if (d && !patch.type && !patch.formula && !patch.rollup && !patch.relation) putDb({ ...d.db, props: d.db.props.map((p) => (p.id === id ? { ...p, ...patch } : p)) })
  try { const r = await call('prop.set', { db, id, patch, ...more }); putDb(r.db); return r.prop } catch (e) { if (was) putDb(was); oops(e); return undefined }
}
export async function addProp(x: Pick<Vw, 'db' | 'v'>, type: PropType, o: { name?: string; prop?: Partial<Prop>; after?: string; left?: boolean; two?: boolean; backName?: string } = {}): Promise<Prop | undefined> {
  const r = await tryIt(call('prop.add', { db: x.db, type, view: x.v?.id, ...o }))
  if (!r) return
  putDb(r.db)
  did({ undo: () => call('prop.drop', { db: x.db, id: r.prop.id }), redo: () => call('prop.add', { db: x.db, type, view: x.v?.id, ...o }) })
  return r.prop
}
export async function dropProp(db: string, p: Prop) {
  const r = await tryIt(call('prop.drop', { db, id: p.id }))
  if (!r) return
  const back = () => tryIt(call('prop.back', { db, undo: r.undo }))
  did({ undo: back, redo: () => call('prop.drop', { db, id: p.id }) })
  toast(L(`عمود "${p.name}" اتمسح`, `"${p.name}" was deleted`), { act: { label: L('رجّعه', 'Undo'), f: back } })
}
const PAL = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const
/** Adds a choice to a column while someone is picking a value. */
export async function addOpt(db: string, p: Prop, name: string): Promise<Opt | undefined> {
  const now = S.dbs.get(db)?.db.props.find((q) => q.id === p.id)?.opts || p.opts || []
  const n = PAL.map((c) => now.filter((o) => o.color === c).length)
  const o: Opt = { id: crypto.randomUUID().slice(0, 8), name: name.trim(), color: PAL[n.indexOf(Math.min(...n))], ...(p.type === 'status' ? { group: 'todo' as const } : {}) }
  return (await setProp(db, p.id, { opts: [...now, o] }, { addOnly: true })) ? o : undefined
}
export const setDb = async (db: string, settings: any) => { const r = await tryIt(call('db.set', { id: db, settings })); if (r) putDb(r); return !!r }
export async function feature(db: string, k: 'sub' | 'dep', o: any) { const r = await tryIt(call('db.feature', { id: db, k, ...o })); if (r) putDb(r); return r as DbData | undefined }

/* ---------- views ---------- */
export async function addView(owner: string, db: string, page: string, type: ViewType, o: any = {}): Promise<View | undefined> { const v = await tryIt(call('view.add', { owner, db, page, type, ...o })); if (v) putView(v); return v }
export async function dropView(v: View) {
  const r = await tryIt(call('view.drop', { id: v.id }))
  if (!r) return false
  S.views.set(v.owner, (S.views.get(v.owner) || []).filter((x) => x.id !== v.id)); bump('views:' + v.owner)
  const back = () => tryIt(call('view.back', { view: r.undo || v }))
  did({ undo: back, redo: () => call('view.drop', { id: v.id }) })
  toast(L('العرض اتمسح', 'View deleted'), { act: { label: L('رجّعه', 'Undo'), f: back } })
  return true
}
export const titleOf = (r?: { title: string } | null) => r?.title || UNTITLED()
/** A template without a title leaves the title of each new page empty, so lists call it after its database. */
export const tplName = (t: { title: string }, db: string) => t.title || L(`قالب ${titleOf(refOf(db))}`, `${titleOf(refOf(db))} template`)
