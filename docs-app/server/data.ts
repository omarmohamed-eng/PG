// Databases: columns, rows, views, templates, and everything that happens when a value changes.
import type { DbSettings, Opt, Prop, PropType, Row, View, ViewCfg, ViewType } from '../shared/types.ts'
import { cellText, fold, optOf } from '../shared/engine.ts'
import { compile, propsUsed, toStored } from '../shared/formula.ts'
import { parseWall, wallDay, wallTime, DAY } from '../shared/dates.ts'
import { parseNumber } from '../shared/numbers.ts'
import { newId, run, tx } from './db.ts'
import { can, Deny, hiddenProps, holders, levelFor, need, reaches, seesViews } from './access.ts'
import { agents, dbs, dropView, inTrash, isRow, kids, pages, propNew, relIn, saveDb, savePage, saveView, someone, users, viewList, views, type DbRec, type PRec, wss } from './store.ts'
import { copyTree, dbOut, hooks, makePage, metaOutOf, onNewDb, relRefs, slot, titleFed } from './pages.ts'
import { audit, bad, def, obj, oneOf, str, arr, type Ctx } from './rpc.ts'
import { dbChanged, rowOut, rowsStale, touch, viewsChanged } from './rt.ts'
import { Calc, envFor, wsTz } from './compute.ts'
import { indexTitle, readDoc, remindAt, setReminder, writeDoc } from './docs.ts'
import { hears, notify } from './notify.ts'
import { keptFrom, vet } from './keep.ts'

const L = (ws: string, ar: string, en: string) => (envFor(ws).lang === 'en' ? en : ar)
export const statusOpts = (ar: boolean) => [
  { id: newId(6), name: ar ? 'لسه ما بدأش' : 'Not started', color: 'default', group: 'todo' }, { id: newId(6), name: ar ? 'شغالين عليه' : 'In progress', color: 'blue', group: 'doing' }, { id: newId(6), name: ar ? 'خلص' : 'Done', color: 'green', group: 'done' },
] as NonNullable<Prop['opts']>
const COLORS = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const
export const nextColor = (opts: { color: string }[] = []) => { const n = COLORS.map((c) => opts.filter((o) => o.color === c).length); return COLORS[n.indexOf(Math.min(...n))] }

onNewDb((p, a) => {
  const ar = envFor(p.ws).lang !== 'en'
  const given: Prop[] | null = Array.isArray(a.props) ? a.props : null
  const props = given ? given.map(({ sync: _s, ...x }) => ({ ...x, id: x.id || (x.type === 'title' ? 'title' : newId(6)) }) as Prop) : [propNew('title', ar ? 'الاسم' : 'Name'), propNew('multi', ar ? 'وسوم' : 'Tags', { opts: [] })]
  if (!props.some((x) => x.type === 'title')) props.unshift(propNew('title', ar ? 'الاسم' : 'Name'))
  for (const x of props) { if (x.type === 'status' && !x.opts?.length) x.opts = statusOpts(ar); if (x.button) x.button = { ...x.button, by: p.cb || undefined } }
  saveDb({ id: p.id, props, settings: { inline: !!a.inline, ...(a.settings || {}), sync: undefined }, next: 1 })
  const list = Array.isArray(a.views) && a.views.length ? a.views : [{ type: a.view || 'table' }]
  let pos: string | null = null
  for (const v of list) { const x = newView(p.id, p.id, oneOf(v.type, VIEW_TYPES), { name: v.name, cfg: v.cfg, icon: v.icon, by: p.cb || undefined, pos: slot(pos ? [{ id: '', pos }] : []) }); pos = x.pos }
  if (a.rows) for (let i = 0; i < Math.min(50, a.rows); i++) addRow(p.id, {}, null)
})

/* ---------- views ---------- */
/** A new view, with the column it needs picked or made. */
export function newView(owner: string, db: string, type: ViewType, o: { name?: string; cfg?: ViewCfg; icon?: any; by?: string; pos?: string; dash?: string | null; after?: string; fixed?: boolean } = {}): View {
  const d = dbs.get(db)!
  const ws = pages.get(db)!.ws
  const cfg: ViewCfg = { ...(o.cfg || {}) }
  const has = (...t: PropType[]) => d.props.find((p) => t.includes(p.type))
  let added = false
  const make = (p: Prop) => { if (o.fixed) return bad('need_col'); d.props.push(p); added = true; return p }
  if (type === 'board' && !cfg.group) cfg.group = { p: (has('status') || has('select') || has('person', 'multi') || make(propNew('status', L(ws, 'الحالة', 'Status'), { opts: statusOpts(envFor(ws).lang !== 'en') }))).id }
  if (['calendar', 'timeline'].includes(type) && !cfg.dateProp) cfg.dateProp = (has('date') || make(propNew('date', L(ws, 'التاريخ', 'Date')))).id
  if (type === 'map' && !cfg.place) cfg.place = (has('place') || make(propNew('place', L(ws, 'المكان', 'Place')))).id
  if (type === 'gallery' && !cfg.cover) cfg.cover = { from: has('files') ? 'cover' : 'cover', size: 'm' }
  if (type === 'chart' && !cfg.chart) { const g = has('status', 'select', 'multi', 'person', 'date'); cfg.chart = { kind: 'column', x: g ? { p: g.id, ...(g.type === 'date' ? { by: 'month' } : {}) } : { p: 'title' }, y: { fn: 'count_all' }, height: 'm', labels: true, grid: 'y' } }
  if (type === 'form' && !cfg.form) cfg.form = { title: pages.get(db)!.title, qs: d.props.filter((p) => ['title', 'text', 'number', 'select', 'multi', 'date', 'person', 'files', 'checkbox', 'url', 'email', 'phone'].includes(p.type)).slice(0, 12).map((p) => ({ p: p.id, req: p.type === 'title' })), who: 'none' }
  if (type === 'dashboard' && !cfg.dash) cfg.dash = { rows: [] }
  if (added) { saveDb(d); dbChanged(db) }
  const v: View = { id: newId(), owner, db, name: o.name || '', type, icon: o.icon || null, cfg, pos: o.pos || slot(viewList(owner), { after: o.after }), by: o.by, dash: o.dash || null }
  saveView(v)
  return v
}
/** Changing the views of a database takes the right to edit it, and those of a linked block the right to write on the page holding it. */
function ownerNeed(c: Ctx, owner: string, db: string, o: { page?: any; by?: string } = {}) {
  if (dbs.has(owner)) { dbNeed(c, owner, 'edit'); return }
  const on = holders(owner)
  for (const p of on) need(c.uid, p, 'content')
  if (!on.length && !(o.by && o.by === c.uid)) need(c.uid, o.page ? str(o.page, 40) : db, 'content')
}
const mayEditDb = (c: Ctx, db: string) => can(levelFor(c.uid, db), 'edit') && !dbs.get(db)!.settings.locked && !pages.get(db)!.opt.lock
/** A form adds rows to its table, so only somebody who may edit the table opens one to others. */
const shutForm = (cfg?: ViewCfg) => (cfg?.form?.who && cfg.form.who !== 'none' ? { ...cfg, form: { ...cfg.form, who: 'none' as const } } : cfg)

/* ---------- values ---------- */
export function cleanVal(x: Prop, v: any, d: DbRec, o: { make?: boolean } = {}): any {
  if (v === null || v === undefined || v === '') return x.type === 'checkbox' ? false : null
  switch (x.type) {
    case 'title': case 'text': case 'url': case 'email': case 'phone': return String(v).slice(0, 20000)
    case 'number': { const n = typeof v === 'number' ? v : parseNumber(String(v)); return n == null || !Number.isFinite(n) ? null : n }
    case 'checkbox': return v === true || v === 1 || /^(true|yes|1|✓|x|نعم|صح)$/i.test(String(v))
    case 'select': case 'status': case 'multi': {
      const one = (q: any): string | null => {
        const s = String(q)
        const f = x.opts?.find((p) => p.id === s) || x.opts?.find((p) => fold(p.name) === fold(s.trim()))
        if (f) return f.id
        if (!o.make || !s.trim()) return null
        const n = { id: newId(6), name: s.trim().slice(0, 200), color: nextColor(x.opts), ...(x.type === 'status' ? { group: 'todo' as const } : {}) }
        x.opts = [...(x.opts || []), n]
        d.props = d.props.map((p) => (p.id === x.id ? x : p))
        saveDb(d); dbChanged(d.id)
        return n.id
      }
      if (x.type === 'multi') { const l = [...new Set((Array.isArray(v) ? v : [v]).map(one).filter(Boolean) as string[])]; return l.length ? l : null }
      return one(Array.isArray(v) ? v[0] : v)
    }
    case 'date': {
      const s = typeof v === 'string' ? { s: v } : v
      const ok = (t: any) => typeof t === 'string' && /^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$/.test(t) && parseWall(t) != null
      if (!ok(s?.s)) return null
      return { s: s.s, ...(ok(s.e) && s.e !== s.s ? { e: s.e } : {}), ...(typeof s.rem === 'string' && s.rem !== 'none' ? { rem: s.rem.slice(0, 20) } : {}) }
    }
    case 'person': { const l = [...new Set((Array.isArray(v) ? v : [v]).map(String))].filter((id) => users.has(id) || (agents.has(id) && agents.get(id)!.ws === pages.get(d.id)?.ws)); return l.length ? (x.person?.limit === 1 ? l.slice(-1) : l) : null }
    case 'relation': { const l = [...new Set((Array.isArray(v) ? v : [v]).map(String))].filter((id) => pages.get(id)?.parent === x.relation?.db); return l.length ? (x.relation?.limit === 1 ? l.slice(-1) : l) : null }
    case 'files': { const l = (Array.isArray(v) ? v : [v]).filter((f) => f?.url && /^(\/f\/|https?:)/.test(f.url)).map((f) => ({ url: String(f.url).slice(0, 3000), name: String(f.name || '').slice(0, 300), ...(f.size ? { size: +f.size } : {}), ...(f.mime ? { mime: String(f.mime).slice(0, 100) } : {}) })); return l.length ? l.slice(0, 200) : null }
    case 'place': return v?.lat != null && v?.lon != null ? { name: String(v.name || '').slice(0, 300), ...(v.addr ? { addr: String(v.addr).slice(0, 500) } : {}), lat: +v.lat, lon: +v.lon } : null
    default: return undefined
  }
}
export interface SetOpts { quiet?: boolean; make?: boolean; title?: string; noShift?: boolean; /** The outside source of the table is the one writing, so its own columns are open. */ sync?: boolean; /** Leaves the activity log alone, when very many rows change at once. */ mute?: boolean; /** Gathers the tasks that move along, so that the change can be taken back whole. */ moved?: Moved[] }
/** A row that changed because another one did. */
export interface Moved { id: string; was: Record<string, any>; now: Record<string, any> }
/** A value as it is told apart from another. A box that is not ticked is kept as nothing at all. */
const kept = (v: unknown) => JSON.stringify(v === false ? null : v ?? null)
/** Changes values on a row and does everything that follows from it. */
export function setVals(p: PRec, vals: Record<string, any>, c: Ctx, o: SetOpts = {}): boolean {
  const d = dbs.get(p.parent!)
  if (!d) return bad('not_a_row')
  const old: Record<string, any> = {}
  let any = false
  if (vals.title !== undefined && (o.sync || p.tpl || !d.props.some((x) => x.type === 'title' && x.sync))) { const t = String(vals.title ?? '').replace(/[\r\n]+/g, ' ').slice(0, 2000); if (t !== p.title) { old.title = p.title; p.title = t; any = true } }
  const next = { ...p.props }
  for (const k in vals) {
    if (k === 'title') continue
    const x = d.props.find((q) => q.id === k)
    if (!x || (x.sync && !o.sync)) continue
    const v = cleanVal(x, vals[k], d, o)
    if (v === undefined) continue
    if (kept(v) === kept(next[k])) continue
    if (x.type === 'relation' && d.settings.sub?.parent === k && Array.isArray(v) && v.some((q) => q === p.id || upOf(q, k).includes(p.id))) continue
    old[k] = next[k] ?? null
    if (v == null || v === false) delete next[k]; else next[k] = v
    any = true
  }
  if (!any) return false
  p.props = next
  p.et = Date.now(); p.eb = c.uid
  tx(() => {
    savePage(p)
    for (const k in old) { const x = d.props.find((q) => q.id === k); if (x?.type === 'relation') mirror(p, x, (old[k] as string[]) || [], (next[k] as string[]) || []) }
    if ('title' in old || Object.keys(old).some((k) => d.props.find((q) => q.id === k)?.type !== 'number')) indexTitle(p)
    if (!o.quiet && !o.mute && !p.tpl) audit(c, p.ws, 'row.set', p.id, { from: old, to: Object.fromEntries(Object.keys(old).map((k) => [k, k === 'title' ? p.title : next[k] ?? null])) })
  })
  touch(p.id)
  if (o.quiet || p.tpl) return true
  for (const k in old) {
    const x = d.props.find((q) => q.id === k)
    if (x?.type === 'person' && !o.sync) { const had = (old[k] as string[]) || []; for (const u of (next[k] as string[]) || []) if (!had.includes(u) && u !== c.uid && x.person?.notify !== false && hears(u, p.id)) notify(u, { kind: 'assign', page: p.id, by: c.uid, data: { prop: x.name } }) }
    if (x?.type === 'date') { const v: any = next[k]; const who = d.props.filter((q) => q.type === 'person').flatMap((q) => (p.props[q.id] as string[]) || []); for (const u of new Set(who.length ? who : [c.uid])) setReminder(p.id, `p:${k}:${u}`, u, v ? remindAt(v, wsTz(p.ws)) : null, x.name); if (!o.noShift) shift(p, d, k, old[k], v, c, o.moved) }
  }
  hooks.edited(p, old, c)
  return true
}
/** Ids above a row through a sub-item column. */
function upOf(id: string, prop: string): string[] { const out: string[] = []; let front = [id]; for (let n = 0; n < 50 && front.length; n++) { front = front.flatMap((i) => (pages.get(i)?.props[prop] as string[]) || []).filter((i) => !out.includes(i)); out.push(...front) } return out }
/** Two-way relations: the other side always says the same thing. */
function mirror(p: PRec, x: Prop, was: string[], now: string[]) {
  const back = x.relation?.back
  const td = x.relation ? dbs.get(x.relation.db) : null
  const bx = back ? td?.props.find((q) => q.id === back) : null
  if (!bx || !back) return
  for (const id of was) if (!now.includes(id)) { const t = pages.get(id); if (t) { const l = ((t.props[back] as string[]) || []).filter((q) => q !== p.id); if (l.length) t.props[back] = l; else delete t.props[back]; savePage(t); touch(t.id) } }
  for (const id of now) if (!was.includes(id)) {
    const t = pages.get(id)
    if (!t) continue
    const l = (t.props[back] as string[]) || []
    if (l.includes(p.id)) continue
    if (bx.relation?.limit === 1) for (const prev of l) { const q = pages.get(prev); if (q) { const r = ((q.props[x.id] as string[]) || []).filter((z) => z !== t.id); if (r.length) q.props[x.id] = r; else delete q.props[x.id]; savePage(q); touch(q.id) } }
    t.props[back] = bx.relation?.limit === 1 ? [p.id] : [...l, p.id]
    savePage(t); touch(t.id)
  }
}
/** Moving a task moves the tasks waiting for it, when the database says so. A locked task stays where it is. */
function shift(p: PRec, d: DbRec, k: string, was: any, now: any, c: Ctx, moved: Moved[] = [], seen = new Set<string>()) {
  const dep = d.settings.dep
  if (!dep || !dep.shift || dep.shift === 'none' || !now?.s || seen.size > 500) return
  const first = d.props.find((q) => q.type === 'date')?.id
  if (k !== first) return
  seen.add(p.id)
  const end = (v: any) => { const s = parseWall(v?.e || v?.s); return s == null ? null : s }
  const e1 = end(now), e0 = was ? end(was) : null
  if (e1 == null) return
  for (const id of (p.props[dep.blocking] as string[]) || []) {
    const t = pages.get(id)
    const v: any = t?.props[k]
    if (!t || t.trashed || t.opt.lock || !v?.s || seen.has(id)) continue
    const s = parseWall(v.s)!
    let move = 0
    if (dep.shift === 'keep' && e0 != null) move = e1 - e0
    else if (dep.shift === 'overlap') { const day = now.s.length <= 10; const need = day ? e1 + DAY : e1; if (s < need) move = need - s }
    if (!move) continue
    const f = (x: string) => { let n = parseWall(x)! + move; if (dep.weekends === false) while ([5, 6].includes(new Date(n).getUTCDay())) n += DAY; return x.length > 10 ? wallTime(n) : wallDay(n) }
    const nv = { ...v, s: f(v.s), ...(v.e ? { e: f(v.e) } : {}) }
    setVals(t, { [k]: nv }, c, { noShift: true })
    moved.push({ id, was: { [k]: v }, now: { [k]: nv } })
    shift(t, d, k, v, nv, c, moved, seen)
  }
}

/* ---------- rows ---------- */
export interface NewRow { title?: string; props?: Record<string, any>; tpl?: string | null; before?: string; after?: string; top?: boolean; icon?: any; cover?: any; blocks?: any[]; isTpl?: boolean; make?: boolean; quiet?: boolean; parentRow?: string; ct?: number; et?: number; /** The form view it came from. */ form?: string; cb?: string | null }
export function addRow(db: string, r: NewRow, c: Ctx | null): PRec {
  const d = dbs.get(db)!
  const host = pages.get(db)!
  if (d.settings.sync && !r.isTpl) throw new Deny('synced_rows')
  const uid = c?.uid || null
  let p!: PRec
  tx(() => {
    if (r.tpl && pages.get(r.tpl)?.parent === db) {
      const t = pages.get(r.tpl)!
      const id = copyTree(t.id, { ws: host.ws, parent: db, title: r.title || fillTitle(t.title, uid, host.ws) }, uid || host.cb || '', { all: true })
      p = pages.get(id)!
      p.cb = p.eb = uid
      p.pos = slot(kids(db), r, id)
      for (const k in p.props) { const x = d.props.find((q) => q.id === k); if (x?.type === 'relation') { const now = p.props[k] as string[]; delete p.props[k]; setTimeout(() => setVals(p, { [k]: now }, c || SYSTEM, { quiet: true })) } if (x?.type === 'person' && Array.isArray(p.props[k])) p.props[k] = [...new Set((p.props[k] as string[]).map((q) => (q === 'me' ? uid : q)).filter(Boolean) as string[])] }
      for (const [k, v] of Object.entries((t.opt as any).auto || {})) if (v === 'today') p.props[k] = { s: wallDay(envFor(host.ws, uid).now) }; else if (v === 'now') p.props[k] = { s: wallTime(envFor(host.ws, uid).now) }; else if (v === 'me' && uid) p.props[k] = [uid]
      if (r.icon) p.icon = r.icon
      const o: any = { ...p.opt }; delete o.auto; delete o.repeat; p.opt = o
      if (r.cb !== undefined) p.cb = p.eb = r.cb
    } else p = makePage(uid, { ws: host.ws, parent: db, owner: uid, title: r.title, icon: r.icon, cover: r.cover, tpl: r.isTpl, before: r.before, after: r.after, top: r.top, blocks: r.blocks, ct: r.ct, et: r.et, ...(r.cb !== undefined ? { cb: r.cb, eb: r.cb } : {}) })
    p.tpl = !!r.isTpl
    if (r.form) p.opt = { ...p.opt, form: r.form }
    p.num = r.isTpl ? null : d.next++
    if (!r.isTpl) {
      for (const x of d.props) {
        if (x.type === 'status' && p.props[x.id] == null) { const f = x.opts?.find((o) => (o as any).def) || x.opts?.find((o) => o.group === 'todo'); if (f) p.props[x.id] = f.id }
        if (x.type === 'person' && x.person?.def === 'me' && uid && p.props[x.id] == null) p.props[x.id] = [uid]
      }
      run('UPDATE dbs SET next=? WHERE id=?', d.next, db)
    }
    savePage(p)
  })
  const vals: Record<string, any> = { ...(r.props || {}) }
  if (r.parentRow && d.settings.sub) vals[d.settings.sub.parent] = [r.parentRow]
  if (Object.keys(vals).length) setVals(p, vals, c || SYSTEM, { quiet: true, make: r.make })
  touch(p.id)
  if (!r.quiet && !r.isTpl && c) {
    audit(c, p.ws, 'row.new', p.id, { title: p.title })
    for (const x of d.props) if (x.type === 'person') for (const u of (p.props[x.id] as string[]) || []) if (u !== c.uid && x.person?.notify !== false) notify(u, { kind: 'assign', page: p.id, by: c.uid, data: { prop: x.name } })
    hooks.added(p, c)
  }
  return p
}
export const SYSTEM: Ctx = { uid: '', ip: '', ua: '', via: 'auto', origin: '' }
/** Words in a template's title that become today's date or the person's name. */
export function fillTitle(t: string, uid: string | null, ws: string): string {
  const e = envFor(ws, uid)
  return t.replace(/@(today|النهارده|اليوم)/gi, wallDay(e.now)).replace(/@(now|دلوقتي|الآن)/gi, wallTime(e.now).replace('T', ' ')).replace(/@(me|أنا|انا)(?![\p{L}])/giu, someone(uid)?.name || '')
}

/* ---------- changing a column's type ---------- */
function convert(from: Prop, to: Prop, r: PRec, d: DbRec, ws: string): any {
  const v: any = r.props[from.id]
  if (v == null && !['formula', 'rollup', 'uid', 'created_time', 'edited_time', 'created_by', 'edited_by'].includes(from.type)) return null
  const env = envFor(ws)
  const text = () => cellText(from, rowOut(r, new Calc(env), new Set()) as Row, env)
  switch (to.type) {
    case 'text': case 'url': case 'email': case 'phone': return text() || null
    case 'number': return from.type === 'checkbox' ? (v ? 1 : 0) : parseNumber(text())
    case 'checkbox': return v === true || /^(yes|true|1|✓|نعم)$/i.test(text())
    case 'select': case 'status': return cleanVal(to, from.type === 'multi' ? optOf(from, v[0])?.name : ['select', 'status'].includes(from.type) ? optOf(from, v)?.name : text(), d, { make: true })
    case 'multi': return cleanVal(to, from.type === 'multi' ? (v as string[]).map((q) => optOf(from, q)?.name) : ['select', 'status'].includes(from.type) ? [optOf(from, v)?.name] : text().split(/\s*[,،]\s*/), d, { make: true })
    case 'date': { if (from.type === 'date') return v; const t = Date.parse(String(text())); return /^\d{4}-\d\d-\d\d/.test(String(v)) ? { s: String(v).slice(0, 10) } : Number.isNaN(t) ? null : { s: wallDay(t) } }
    case 'person': { const names = text().split(/\s*[,،]\s*/).map(fold); const l = [...users.values()].filter((u) => names.includes(fold(u.name)) || names.includes(u.email)).map((u) => u.id); return l.length ? l : null }
    case 'files': return /^https?:/.test(String(v)) ? [{ url: String(v), name: String(v).split('/').pop() || String(v) }] : null
  }
  return null
}

/** Filled by feeds/run.ts: what else a column written by an outside source can be, and reading that source again. */
export const fromFeed = { can: (_db: string, _prop: string): PropType[] => [], again: (_db: string) => {} }

/* ---------- what the browser can ask for ---------- */
const dbNeed = (c: Ctx, id: string, l: 'view' | 'content' | 'edit' | 'full') => { const p = need(c.uid, id, l, { link: l === 'view' }); const d = dbs.get(id); if (!d) return bad('not_a_db'); if (l === 'edit' && (d.settings.locked || p.opt.lock)) throw new Deny('locked'); return { p, d } }
const cleanCfg = (cfg: any): ViewCfg => obj(cfg, 100000)
const PROP_TYPES: PropType[] = ['title', 'text', 'number', 'select', 'multi', 'status', 'date', 'person', 'files', 'checkbox', 'url', 'email', 'phone', 'formula', 'relation', 'rollup', 'created_time', 'created_by', 'edited_time', 'edited_by', 'uid', 'button', 'place', 'verification']
const VIEW_TYPES: ViewType[] = ['table', 'board', 'list', 'gallery', 'calendar', 'timeline', 'chart', 'form', 'map', 'feed', 'dashboard']

export function openDb(id: string, uid: string | null) {
  const p = pages.get(id)!
  const l = levelFor(uid, id, { link: true })
  const { hide } = hiddenProps(uid, id, l)
  const calc = new Calc(envFor(p.ws, uid))
  const mixed = !!dbs.get(id)!.settings.rowAccess?.length
  const seen = kids(id).filter((r) => { if (can(l, 'view') && !r.restricted) return true; return can(levelFor(uid, r.id, { link: true }), 'view') })
  const rows = seen.map((r) => { const rl = mixed || r.restricted ? levelFor(uid, r.id, { link: true }) : undefined; return rowOut(r, calc, hide, rl && rl !== l ? rl : undefined) })
  return { db: dbOut(id, uid, l), page: metaOutOf(p, uid, l), rows, tpls: kids(id, { tpl: true }).map((r) => rowOut(r, calc, hide)), refs: relRefs(seen, id, uid), level: l }
}

/** The rows of a workspace that carry this person's name, table by table, with only the columns they see. */
export function* given(uid: string, ws: string): Generator<{ page: PRec; props: Prop[]; hide: Set<string>; rows: PRec[] }> {
  for (const [id, d] of dbs) {
    const page = pages.get(id)
    if (!page || page.ws !== ws || inTrash(id) || !d.props.some((p) => p.type === 'person')) continue
    const l = levelFor(uid, id)
    if (!can(l, 'view') && !d.settings.rowAccess?.length) continue
    const { hide } = hiddenProps(uid, id, l), props = d.props.filter((p) => !hide.has(p.id)), who = props.filter((p) => p.type === 'person')
    const rows = who.length ? kids(id).filter((r) => !r.tpl && !r.trashed && who.some((p) => (r.props[p.id] as string[] | undefined)?.includes?.(uid)) && can(levelFor(uid, r.id), 'view')) : []
    if (rows.length) yield { page, props, hide, rows }
  }
}

def({
  'db.open': (c, a) => {
    const id = str(a.id, 40)
    const p = pages.get(id)
    if (!p || !dbs.has(id)) throw new Deny('not_found', 404)
    const l = levelFor(c.uid, id, { link: true })
    // Someone can be given single rows without the database itself.
    if (!can(l, 'view') && !reaches(c.uid, id)) throw new Deny('no_access')
    const owner = a.owner ? str(a.owner, 40) : id
    return { ...openDb(id, c.uid), owner, views: owner === id || seesViews(c.uid, owner, id) ? viewList(owner).filter((v) => dbs.has(v.db)) : [] }
  },
  'db.set': (c, a) => {
    const id = str(a.id, 40)
    const p = need(c.uid, id, 'edit')
    const d = dbs.get(id) || bad('not_a_db')
    const s = obj(a.settings, 30000) as Partial<DbSettings>
    if (d.settings.locked && !('locked' in s)) throw new Deny('locked')
    if ('rowAccess' in s && !can(levelFor(c.uid, id), 'full')) throw new Deny('need_full')
    delete s.sync
    d.settings = { ...d.settings, ...s }
    for (const k of Object.keys(d.settings) as (keyof DbSettings)[]) if (d.settings[k] === null) delete d.settings[k]
    saveDb(d); audit(c, p.ws, 'db.set', id, Object.keys(s)); dbChanged(id); touch(id, false)
    if ('rowAccess' in s) rowsStale(id)
    return dbOut(id, c.uid, levelFor(c.uid, id))
  },
  /** Turns sub-items or dependencies on, making the pair of columns they need. */
  'db.feature': (c, a) => {
    const { p, d } = dbNeed(c, str(a.id, 40), 'edit')
    const ar = envFor(p.ws, c.uid).lang !== 'en'
    const pair = (n1: string, n2: string, limit?: 1) => {
      const x = propNew('relation', n1, { relation: { db: d.id, ...(limit ? { limit } : {}) } }), y = propNew('relation', n2, { relation: { db: d.id } })
      x.relation!.back = y.id; y.relation!.back = x.id
      d.props.push(x, y)
      return [x.id, y.id]
    }
    if (a.k === 'sub') { if (a.on === false) { const s = d.settings.sub; delete d.settings.sub; if (s && a.drop) dropProps(d, [s.parent, s.child]) } else if (!d.settings.sub) { const [x, y] = pair(ar ? 'المهمة الأساسية' : 'Parent item', ar ? 'المهام الفرعية' : 'Sub-items', 1); d.settings.sub = { parent: x, child: y } } } else if (a.k === 'dep') { if (a.on === false) { const s = d.settings.dep; delete d.settings.dep; if (s && a.drop) dropProps(d, [s.blockedBy, s.blocking]) } else if (!d.settings.dep) { const [x, y] = pair(ar ? 'مستنية' : 'Blocked by', ar ? 'موقّفة' : 'Blocking'); d.settings.dep = { blockedBy: x, blocking: y, shift: 'overlap' } } else d.settings.dep = { ...d.settings.dep, ...(a.set || {}) } } else return bad('bad_value')
    saveDb(d); audit(c, p.ws, 'db.feature', d.id, { k: a.k, on: a.on !== false }); dbChanged(d.id); rowsStale(d.id)
    return dbOut(d.id, c.uid, levelFor(c.uid, d.id))
  },
  'prop.add': (c, a) => {
    const { p, d } = dbNeed(c, str(a.db, 40), 'edit')
    if (d.props.length >= 500) return bad('too_many')
    const type = oneOf(a.type, PROP_TYPES)
    if (type === 'title') return bad('bad_value')
    const ar = envFor(p.ws, c.uid).lang !== 'en'
    let name = String(a.name || '').trim().slice(0, 200) || (PROP_NAMES[type] || ['عمود', 'Property'])[ar ? 0 : 1]
    for (let n = 1, base = name; d.props.some((x) => x.name === name); n++) name = `${base} ${n}`
    const x = propNew(type, name, checkProp(c, d, { ...(a.prop || {}), type }))
    if (type === 'status' && !x.opts?.length) x.opts = statusOpts(ar)
    if ((type === 'select' || type === 'multi') && !x.opts) x.opts = []
    if (type === 'relation') { const t = a.prop?.relation?.db; if (!t || !dbs.has(t)) return bad('need_db'); need(c.uid, t, 'view'); x.relation = { db: t, ...(a.prop.relation.limit ? { limit: 1 } : {}) }; if (a.two) twoWay(c, d, x, a.backName) }
    if (x.button) x.button.by = c.uid
    vet(c.uid, d, x)
    const i = a.after ? d.props.findIndex((q) => q.id === a.after) : -1
    if (i >= 0) d.props.splice(i + 1, 0, x); else d.props.push(x)
    saveDb(d)
    // The new column shows beside the one it was added from, in the view it was added in.
    const v = a.view ? views.get(a.view) : null
    if (v?.cfg.order && a.after) { const o = v.cfg.order.filter((q) => q !== x.id); const k = o.indexOf(a.after); o.splice(k < 0 ? o.length : a.left ? k : k + 1, 0, x.id); v.cfg.order = o; saveView(v); viewsChanged(v.owner, v.db) }
    audit(c, p.ws, 'prop.new', d.id, { name: x.name, type }); dbChanged(d.id); if (['formula', 'rollup'].includes(type)) rowsStale(d.id)
    return { prop: x, db: dbOut(d.id, c.uid, levelFor(c.uid, d.id)) }
  },
  'prop.set': (c, a) => {
    const id = str(a.db, 40)
    // Someone who can only fill in rows may still add a new option while choosing a value.
    const optsOnly = Object.keys(a.patch || {}).join() === 'opts' && !!a.addOnly
    const { p, d } = dbNeed(c, id, optsOnly ? 'content' : 'edit')
    const i = d.props.findIndex((x) => x.id === a.id)
    if (i < 0 || keptFrom(c.uid, id).has(a.id)) return bad('not_found')
    const x = d.props[i]
    const patch = checkProp(c, d, { ...obj(a.patch, 200000), type: a.patch.type || x.type })
    if (optsOnly && (x.opts || []).some((o) => !patch.opts?.some((q) => q.id === o.id))) throw new Deny('need_edit')
    if ('access' in patch && !can(levelFor(c.uid, id), 'full')) throw new Deny('need_full')
    if (x.sync && patch.opts && x.opts?.some((o) => !patch.opts!.some((q) => q.id === o.id) && kids(id).some((r) => { const v = r.props[x.id]; return Array.isArray(v) ? (v as string[]).includes(o.id) : v === o.id }))) throw new Deny('fixed_column')
    let stale = false
    if (patch.name !== undefined) { patch.name = String(patch.name).trim().slice(0, 200) || x.name; if (d.props.some((q) => q.id !== x.id && q.name === patch.name)) return bad('same_name') }
    const next: Prop = { ...x, ...patch, id: x.id, type: x.type }
    for (const k in patch) if ((patch as any)[k] === null) delete (next as any)[k]
    if (next.button && patch.button) next.button = { ...next.button, by: JSON.stringify(next.button.actions) === JSON.stringify(x.button?.actions) ? x.button?.by : c.uid }
    vet(c.uid, d, { ...next, type: (a.patch.type || x.type) as PropType }, x)
    if (a.patch.type && a.patch.type !== x.type) {
      const type = oneOf(a.patch.type as PropType, PROP_TYPES)
      if (x.type === 'title' || type === 'title') return bad('bad_value')
      if (x.sync && !fromFeed.can(d.id, x.id).includes(type)) throw new Deny('fixed_column')
      next.type = type
      const ar = envFor(p.ws, c.uid).lang !== 'en'
      if (type === 'status') next.opts = x.opts?.length ? x.opts.map((o) => ({ ...o, group: o.group || 'todo' })) : statusOpts(ar)
      else if (type === 'select' || type === 'multi') next.opts = x.opts?.map(({ group: _g, ...o }) => o) || []
      if (type === 'relation') { if (!next.relation?.db || !dbs.has(next.relation.db)) return bad('need_db') }
      if (x.type === 'relation') unlinkBack(x)
      d.props[i] = next
      tx(() => { for (const r of [...kids(id), ...kids(id, { tpl: true })]) { const v = ['formula', 'rollup', 'uid', 'created_time', 'edited_time', 'created_by', 'edited_by', 'button', 'verification', 'relation', 'place'].includes(type) ? null : convert(x, next, r, d, p.ws); if (v == null || v === false) delete r.props[x.id]; else r.props[x.id] = v; savePage(r) } })
      stale = true
    } else {
      d.props[i] = next
      if (patch.opts && x.opts) {
        const left = new Set(patch.opts.map((o) => o.id))
        const gone = x.opts.filter((o) => !left.has(o.id)).map((o) => o.id)
        if (gone.length) { tx(() => { for (const r of [...kids(id), ...kids(id, { tpl: true })]) { const v = r.props[x.id]; if (Array.isArray(v) ? (v as string[]).some((q) => gone.includes(q)) : gone.includes(v as string)) { const nv = Array.isArray(v) ? (v as string[]).filter((q) => !gone.includes(q)) : null; if (nv && nv.length) r.props[x.id] = nv; else delete r.props[x.id]; savePage(r) } } }); stale = true }
      }
      if (patch.formula || patch.rollup || patch.opts || patch.uid || patch.name) stale = stale || !!(patch.formula || patch.rollup) || usesComputed(d)
      if (patch.relation) { const was = x.relation, now = next.relation!; if (was?.db !== now.db) { if (!dbs.has(now.db)) return bad('need_db'); unlinkBack(x); delete now.back; tx(() => { for (const r of kids(id)) if (r.props[x.id]) { delete r.props[x.id]; savePage(r) } }); stale = true } }
    }
    if (a.two !== undefined && next.type === 'relation') { if (a.two && !next.relation!.back) { twoWay(c, d, next, a.backName); for (const r of kids(id)) if (r.props[next.id]) mirror(r, next, [], r.props[next.id] as string[]) } else if (!a.two && next.relation!.back) { const t = dbs.get(next.relation!.db); const b = next.relation!.back; delete next.relation!.back; if (t) { dropProps(t, [b]); dbChanged(t.id) } } }
    const names = (o?: Opt[]) => (o || []).map((q) => q.id + q.name).join('|')
    if ('access' in patch || next.type !== x.type || names(next.opts) !== names(x.opts)) tx(() => kids(id).forEach(indexTitle))
    saveDb(d); audit(c, p.ws, 'prop.set', id, { name: next.name, keys: Object.keys(patch) }); dbChanged(id); if (stale) rowsStale(id)
    // The source is read again, because its own words say more than what the old type kept of them.
    if (x.sync && next.type !== x.type) fromFeed.again(id)
    for (const r of new Set(kids(id).flatMap((q) => [...(relIn.get(q.id) || [])]).map((q) => pages.get(q)?.parent))) if (r && r !== id && stale) rowsStale(r)
    return { prop: next, db: dbOut(id, c.uid, levelFor(c.uid, id)) }
  },
  'prop.drop': (c, a) => {
    const { p, d } = dbNeed(c, str(a.db, 40), 'edit')
    const x = d.props.find((q) => q.id === a.id)
    if (!x || x.type === 'title' || keptFrom(c.uid, d.id).has(x.id)) return bad('bad_value')
    const vals = kids(d.id).filter((r) => r.props[x.id] != null).map((r) => [r.id, r.props[x.id]])
    const at = d.props.indexOf(x)
    dropProps(d, [x.id])
    audit(c, p.ws, 'prop.drop', d.id, { name: x.name }); dbChanged(d.id); rowsStale(d.id)
    return { undo: { prop: x, at, vals } }
  },
  'prop.back': (c, a) => {
    const { p, d } = dbNeed(c, str(a.db, 40), 'edit')
    const u = obj(a.undo, 5e6)
    if (d.props.some((q) => q.id === u.prop.id)) return bad('bad_value')
    const x: Prop = { ...checkProp(c, d, { ...u.prop, type: oneOf(u.prop.type, PROP_TYPES) }), id: str(u.prop.id, 40), name: str(u.prop.name, 200), ...(u.prop.relation ? { relation: { ...u.prop.relation, back: undefined } } : {}) }
    if (x.type === 'title' || (x.access && !can(levelFor(c.uid, d.id), 'full'))) return bad('bad_value')
    if (x.button) x.button.by = c.uid
    vet(c.uid, d, x)
    d.props.splice(u.at, 0, x)
    tx(() => { saveDb(d); for (const [id, v] of u.vals) { const r = pages.get(id); if (r?.parent === d.id) { const n = cleanVal(x, v, d); if (n != null) { r.props[x.id] = n; savePage(r) } } } })
    audit(c, p.ws, 'prop.back', d.id, { name: x.name }); dbChanged(d.id); rowsStale(d.id)
    return { ok: true }
  },
  'prop.order': (c, a) => { const { d } = dbNeed(c, str(a.db, 40), 'edit'); const o = arr(a.ids, 600); d.props = [...d.props].sort((x, y) => { const i = o.indexOf(x.id), k = o.indexOf(y.id); return (i < 0 ? 1e6 : i) - (k < 0 ? 1e6 : k) }); saveDb(d); dbChanged(d.id); return { ok: true } },
  'prop.dup': (c, a) => {
    const { d } = dbNeed(c, str(a.db, 40), 'edit')
    const x = d.props.find((q) => q.id === a.id)
    if (!x || x.type === 'title' || keptFrom(c.uid, d.id).has(x.id)) return bad('bad_value')
    const n: Prop = { ...structuredClone(x), id: newId(6), name: uniq(d, x.name) }
    delete n.sync
    if (n.relation) delete n.relation.back
    d.props.splice(d.props.indexOf(x) + 1, 0, n)
    tx(() => { saveDb(d); for (const r of kids(d.id)) if (r.props[x.id] != null) { r.props[n.id] = structuredClone(r.props[x.id]); savePage(r) } })
    dbChanged(d.id); rowsStale(d.id)
    return { prop: n }
  },
  /** Checks a formula before it is saved, and says what it gives for a real row. */
  'formula.test': (c, a) => {
    const { p, d } = dbNeed(c, str(a.db, 40), 'view')
    const calc = new Calc(envFor(p.ws, c.uid)), open = (q?: PRec) => !!q && can(levelFor(c.uid, q.id, { link: true }), 'view')
    const at = a.row ? pages.get(a.row) : undefined, r = at?.parent === d.id && open(at) ? at : kids(d.id).find(open)
    try {
      const src = toStored(str(a.src, 20000), d.props)
      compile(src)
      const me = d.props.find((x) => x.id === a.id)
      if (me && propsUsed(src).includes(me.id)) return { err: 'circle', at: 0 }
      return { ok: true, v: r ? calc.formula(r, src, (db) => keptFrom(c.uid, db)) : null, title: r?.title }
    } catch (e: any) { return { err: e.message, at: e.at ?? 0 } }
  },
  'row.add': (c, a) => {
    const db = str(a.db, 40)
    const { d } = dbNeed(c, db, 'content')
    const list = a.rows ? arr(a.rows, 2000) : [a]
    if (a.tpl || list[0].isTpl) if (list[0].isTpl) dbNeed(c, db, 'edit')
    const { fixed, hide } = hiddenProps(c.uid, db, levelFor(c.uid, db))
    const out = list.map((r) => { const props = { ...(r.props || {}) }; for (const k of fixed) delete props[k]; return addRow(db, { ...r, props, tpl: r.tpl === undefined ? (r.isTpl ? null : d.settings.defTpl) : r.tpl, icon: r.icon, ct: undefined, et: undefined, cb: undefined }, c) })
    const calc = new Calc(envFor(pages.get(db)!.ws, c.uid))
    const res = out.map((p) => rowOut(p, calc, hide))
    return a.rows ? res : res[0]
  },
  // "still" is for taking a change back or making it again: the caller names every row, so nothing else follows.
  'row.set': (c, a) => {
    const out: string[] = [], moved: Moved[] = []
    const list = a.rows ? arr(a.rows, 5000) : [{ id: a.id, props: a.props }]
    for (const r of list) {
      const p = need(c.uid, str(r.id, 40), 'content')
      if (!isRow(p)) return bad('not_a_row')
      if (p.opt.lock) throw new Deny('locked')
      const { hide, fixed } = hiddenProps(c.uid, p.parent!, levelFor(c.uid, p.parent!))
      const vals = { ...obj(r.props) }
      for (const k in vals) if (hide.has(k) || fixed.has(k)) throw new Deny('fixed_column')
      if (setVals(p, vals, c, { make: !!a.make, noShift: !!a.still, moved })) out.push(p.id)
    }
    return { ids: out, moved: moved.filter((m) => can(levelFor(c.uid, m.id), 'content')) }
  },
  'row.move': (c, a) => {
    const ids = arr(a.ids || [a.id], 2000)
    let after = a.after as string | undefined
    for (const id of ids) {
      const p = need(c.uid, id, 'content')
      if (!isRow(p)) return bad('not_a_row')
      p.pos = slot(kids(p.parent!), after ? { after } : { before: a.before, top: a.top }, id)
      after = id
      savePage(p); touch(id, false)
    }
    return { ok: true }
  },
  'view.add': (c, a) => {
    const owner = str(a.owner, 40), db = str(a.db, 40)
    if (!dbs.has(db)) throw new Deny('not_found', 404)
    ownerNeed(c, owner, db, a); if (owner !== db) need(c.uid, db, 'view')
    const may = mayEditDb(c, db), cfg = a.cfg ? cleanCfg(a.cfg) : undefined
    const v = newView(owner, db, oneOf(a.type, VIEW_TYPES), { fixed: !may, name: a.name ? str(a.name, 200) : '', cfg: may ? cfg : shutForm(cfg), icon: a.icon, by: c.uid, after: a.after, dash: a.dash })
    viewsChanged(owner, db)
    return v
  },
  'view.set': (c, a) => {
    const v = views.get(str(a.id, 40))
    if (!v) throw new Deny('not_found', 404)
    needView(c, v)
    if (a.name !== undefined) v.name = String(a.name || '').slice(0, 200)
    if (a.icon !== undefined) v.icon = a.icon
    if (a.type && a.type !== v.type) { const to = oneOf(a.type, VIEW_TYPES), t = newView('tmp', v.db, to, { cfg: v.cfg, fixed: !mayEditDb(c, v.db) }); v.type = to; v.cfg = t.cfg; dropView(t.id) }
    if (a.db && dbs.has(a.db)) { need(c.uid, a.db, 'view'); v.db = a.db }
    if (a.cfg?.form && v.owner !== v.db) dbNeed(c, v.db, 'edit')
    if (a.cfg?.form && (a.cfg.form.who || 'none') !== (v.cfg.form?.who || 'none')) {
      if (a.cfg.form.who === 'web' && wss.get(pages.get(v.db)!.ws)?.settings.noPublic) throw new Deny('not_allowed')
      audit(c, pages.get(v.db)!.ws, 'form.share', v.db, { form: a.cfg.form.title, who: a.cfg.form.who || 'none' })
    }
    if (a.cfg) { v.cfg = { ...v.cfg, ...cleanCfg(a.cfg) }; for (const k in v.cfg) if ((v.cfg as any)[k] === null) delete (v.cfg as any)[k] }
    if (a.before || a.after) v.pos = slot(viewList(v.owner), a, v.id)
    saveView(v); viewsChanged(v.owner, v.db)
    return v
  },
  'view.drop': (c, a) => {
    const v = views.get(str(a.id, 40))
    if (!v) return { ok: true }
    needView(c, v)
    if (!v.dash && viewList(v.owner).filter((x) => !x.dash).length < 2) return bad('last_view')
    for (const x of viewList(v.owner)) if (x.dash === v.id) dropView(x.id)
    dropView(v.id); viewsChanged(v.owner, v.db)
    return { undo: v }
  },
  'view.back': (c, a) => { const v = obj(a.view, 200000) as View; if (views.has(v.id) || !dbs.has(v.db)) return bad('bad_value'); ownerNeed(c, str(v.owner, 40), v.db); if (v.owner !== v.db) need(c.uid, v.db, 'view'); const back: View = { ...v, id: str(v.id, 40), type: oneOf(v.type, VIEW_TYPES), cfg: (mayEditDb(c, v.db) ? v.cfg : shutForm(v.cfg)) || {} }; saveView(back); viewsChanged(v.owner, v.db); return back },
  'view.dup': (c, a) => {
    const v = views.get(str(a.id, 40))
    if (!v) throw new Deny('not_found', 404)
    needView(c, v)
    const n = newView(v.owner, v.db, v.type, { name: v.name ? v.name + ' (1)' : '', cfg: shutForm(structuredClone(v.cfg)), icon: v.icon, by: c.uid, after: v.id })
    if (v.type === 'dashboard') { const m = new Map<string, string>(); for (const x of viewList(v.owner)) if (x.dash === v.id) m.set(x.id, newView(x.owner, x.db, x.type, { name: x.name, cfg: shutForm(structuredClone(x.cfg)), icon: x.icon, by: c.uid, dash: n.id }).id); n.cfg.dash!.rows.forEach((r) => r.items.forEach((i) => { i.view = m.get(i.view) || i.view })); saveView(n) }
    viewsChanged(v.owner, v.db)
    return n
  },
  /** Copies a view's columns, filters and look onto a linked block that shows the same database. */
  'view.link': (c, a) => {
    const owner = str(a.owner, 40), db = str(a.db, 40)
    need(c.uid, str(a.page, 40), 'content'); ownerNeed(c, owner, db, a); need(c.uid, db, 'view')
    const from = a.from ? views.get(a.from) : null, src = from && from.db === db && seesViews(c.uid, from.owner, db) ? from : null
    const v = newView(owner, db, src?.type || oneOf(a.type, VIEW_TYPES, 'table'), { fixed: !mayEditDb(c, db), name: a.name || src?.name || '', cfg: src ? shutForm(structuredClone(src.cfg)) : undefined, by: c.uid })
    viewsChanged(owner, db)
    return v
  },
  'row.applyTpl': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'content'), t = pages.get(str(a.tpl, 40))
    if (!t?.tpl || t.parent !== p.parent) return bad('bad_value')
    const tmp = copyTree(t.id, { ws: p.ws, parent: null, title: '' }, c.uid, { all: true })
    const n = pages.get(tmp)!
    for (const k of kids(tmp)) { k.parent = p.id; savePage(k) }
    writeDoc(p.id, readDoc(tmp), c.uid)
    if (!p.title && !titleFed(p)) p.title = fillTitle(t.title, c.uid, p.ws)
    if (!p.icon) p.icon = n.icon
    if (!p.cover) p.cover = n.cover
    savePage(p)
    setVals(p, Object.fromEntries(Object.entries(t.props).filter(([k]) => p.props[k] == null)), c, { quiet: true })
    pages.get(tmp) && purgeQuiet(tmp)
    touch(p.id)
    return { ok: true }
  },
  /** Databases a person can link to, for the pickers. */
  'db.list': (c, a) => {
    const q = fold(String(a.q || ''))
    return [...dbs.keys()].map((id) => pages.get(id)).filter((p): p is PRec => !!p && !p.trashed && p.ws === a.ws && (!q || fold(p.title).includes(q)) && can(levelFor(c.uid, p.id), 'view')).sort((x, y) => y.et - x.et).slice(0, 60).map((p) => ({ id: p.id, title: p.title, icon: p.icon, n: kids(p.id).length, up: p.parent ? pages.get(p.parent)?.title : '' }))
  },
  'row.list': (c, a) => {
    const id = str(a.db, 40)
    need(c.uid, id, 'view', { link: true })
    const q = fold(String(a.q || ''))
    return kids(id).filter((r) => (!q || fold(r.title).includes(q)) && can(levelFor(c.uid, r.id, { link: true }), 'view')).slice(0, a.n || 60).map((r) => ({ id: r.id, title: r.title, icon: r.icon, num: r.num }))
  },
})
import { purge } from './pages.ts'
const purgeQuiet = (id: string) => { const p = pages.get(id)!; p.trashed = 1; purge(id) }
function needView(c: Ctx, v: View) {
  ownerNeed(c, v.owner, v.db, { by: v.by })
}
const uniq = (d: DbRec, name: string) => { let n = name; for (let i = 1; d.props.some((x) => x.name === n); i++) n = `${name} ${i}`; return n }
const usesComputed = (d: DbRec) => d.props.some((x) => x.type === 'formula' || x.type === 'rollup')
/** Only the fields a column can have, with formulas kept by column id so renaming a column never breaks them. */
function checkProp(_c: Ctx, d: DbRec, x: any): Partial<Prop> & { type: PropType } {
  const out: any = {}
  for (const k of ['name', 'icon', 'desc', 'opts', 'num', 'date', 'person', 'formula', 'relation', 'rollup', 'uid', 'button', 'ai', 'access', 'hideIn', 'type']) if (x[k] !== undefined) out[k] = x[k]
  if (out.formula) out.formula = { src: toStored(String(out.formula.src || '').slice(0, 20000), d.props) }
  if (out.opts) out.opts = arr(out.opts, 1000).map((o: any) => ({ id: String(o.id || newId(6)).slice(0, 40), name: String(o.name || '').slice(0, 200), color: o.color || 'default', ...(o.group ? { group: o.group } : {}), ...(o.def ? { def: true } : {}) }))
  return out
}
function twoWay(c: Ctx, d: DbRec, x: Prop, name?: string) {
  const t = dbs.get(x.relation!.db)!
  need(c.uid, t.id, 'edit')
  const b = propNew('relation', uniq(t, String(name || pages.get(d.id)!.title || 'Relation').slice(0, 200)), { relation: { db: d.id, back: x.id } })
  x.relation!.back = b.id
  t.props.push(b)
  if (t.id !== d.id) { saveDb(t); dbChanged(t.id) }
}
function unlinkBack(x: Prop) { const t = x.relation?.back ? dbs.get(x.relation.db) : null; const b = t?.props.find((q) => q.id === x.relation!.back); if (t && b?.relation) { delete b.relation.back; saveDb(t); dbChanged(t.id) } }
export function dropProps(d: DbRec, ids: string[]) {
  for (const id of ids) { const x = d.props.find((q) => q.id === id); if (x?.type === 'relation') unlinkBack(x) }
  d.props = d.props.filter((q) => !ids.includes(q.id))
  if (d.settings.sub && (ids.includes(d.settings.sub.parent) || ids.includes(d.settings.sub.child))) delete d.settings.sub
  if (d.settings.dep && (ids.includes(d.settings.dep.blockedBy) || ids.includes(d.settings.dep.blocking))) delete d.settings.dep
  tx(() => { saveDb(d); for (const r of [...kids(d.id, { trashed: true }), ...kids(d.id, { tpl: true })]) { let hit = false; for (const id of ids) if (id in r.props) { delete r.props[id]; hit = true } if (hit) savePage(r) } })
}
export const PROP_NAMES: Partial<Record<PropType, [string, string]>> = {
  text: ['نص', 'Text'], number: ['رقم', 'Number'], select: ['اختيار', 'Select'], multi: ['وسوم', 'Tags'], status: ['الحالة', 'Status'], date: ['التاريخ', 'Date'], person: ['المسؤول', 'Person'], files: ['ملفات', 'Files'], checkbox: ['تم', 'Done'], url: ['لينك', 'URL'], email: ['إيميل', 'Email'], phone: ['تليفون', 'Phone'],
  formula: ['معادلة', 'Formula'], relation: ['علاقة', 'Relation'], rollup: ['تجميع', 'Rollup'], created_time: ['وقت الإنشاء', 'Created'], created_by: ['أنشأه', 'Created by'], edited_time: ['آخر تعديل', 'Last edited'], edited_by: ['آخر من عدّل', 'Edited by'], uid: ['الرقم المميز', 'ID'], button: ['زرار', 'Button'], place: ['المكان', 'Place'], verification: ['التوثيق', 'Verification'],
}
