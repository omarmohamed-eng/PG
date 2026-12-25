// What an export holds: the pages this person may see, in their places, with the rows and columns open to them.
import type { AggFn, DbData, Prop, Row, View } from '../../shared/types.ts'
import { aggregate, filterOk, groupRows, sortRows, type Env } from '../../shared/engine.ts'
import { AGG_NAMES, AGG_SHORT } from '../../shared/words.ts'
import { dirOf, walkDoc, type J } from '../../shared/schema.ts'
import { can, levelFor } from '../access.ts'
import { envFor } from '../compute.ts'
import { openDb } from '../data.ts'
import { readDoc } from '../docs.ts'
import { dbs, kids, pages, spaces, users, viewList, wss, type PRec } from '../store.ts'
import { bad } from '../rpc.ts'

/** A page that comes along. "own" is whether it gets a place of its own: a row that holds nothing but its columns is already whole in its table. */
export interface Leaf { p: PRec; up: Leaf | null; kids: Leaf[]; row: boolean; own: boolean; path: string; dir: string }
export interface Table { id: string; title: string; view?: string; props: Prop[]; rows: Row[]; env: Env; more: number; groups?: { name: string; color?: string; rows: Row[] }[]; calc?: Record<string, AggFn>; sum?: (p: Prop, rows: Row[]) => string }
const MAX = 20000

/** Whether a page may leave the app at all. */
export function mayLeave(p: PRec): boolean {
  if (wss.get(p.ws)?.settings.noExport) return false
  for (let x: PRec | undefined = p, n = 0; x && n < 200; n++, x = x.parent ? pages.get(x.parent) : undefined) if (x.space && spaces.get(x.space)?.settings.noExport) return false
  return true
}
export class Take {
  uid: string | null
  ws: string
  sub: boolean
  env: Env
  origin: string
  all = new Map<string, Leaf>()
  /** For showing on the web rather than taking away. */
  web: boolean
  private got = new Map<string, ReturnType<typeof openDb> | null>()
  constructor(uid: string | null, ws: string, o: { sub: boolean; origin: string; web?: boolean }) { this.web = !!o.web; this.uid = uid; this.ws = ws; this.sub = o.sub; this.origin = o.origin; this.env = envFor(ws, uid) }

  sees(id: string) { return can(levelFor(this.uid, id, { link: true }), 'view') }
  /** The pages from these down, in the order people see them. */
  tree(roots: PRec[]): Leaf[] {
    const go = (p: PRec, up: Leaf | null): Leaf | null => {
      if (this.all.has(p.id) || p.trashed || p.kind === 'sync' || !this.sees(p.id) || !(this.web || mayLeave(p))) return null
      if (this.all.size >= MAX) return bad('too_many')
      const l: Leaf = { p, up, kids: [], row: !!up && up.p.kind === 'db', own: true, path: '', dir: '' }
      this.all.set(p.id, l)
      if (this.sub) for (const k of kids(p.id)) { const x = go(k, l); if (x) l.kids.push(x) }
      if (l.row && p.empty && !l.kids.length) l.own = false
      return l
    }
    return roots.map((p) => go(p, null)).filter((l): l is Leaf => !!l)
  }
  open(id: string) {
    if (!this.got.has(id)) this.got.set(id, dbs.has(id) && pages.has(id) && (this.sees(id) || kids(id).some((r) => this.sees(r.id))) ? openDb(id, this.uid) : null)
    return this.got.get(id)!
  }
  /** A whole database: every row and every column that means something outside the app. */
  whole(id: string): Table | null {
    const d = this.open(id)
    return d && { id, title: pages.get(id)!.title, props: order(d.db, viewList(id).find((x) => x.type === 'table')).filter((p) => p.type !== 'button'), rows: d.rows, env: this.env, more: 0 }
  }
  /** A database as the first of its views on this page shows it, with its groups and totals. */
  view(id: string, owner: string, max = 5000): Table | null {
    const d = this.open(id)
    if (!d) return null
    const v = viewList(owner).filter((x) => !x.dash && x.db === id && !['dashboard', 'form', 'chart'].includes(x.type))[0] || viewList(id).find((x) => x.type === 'table')
    const cfg = v?.cfg || {}
    let rows = d.rows.filter((r) => filterOk(cfg.filter, d.db.props, r, this.env))
    if (cfg.sorts?.length) rows = sortRows(rows, cfg.sorts, d.db.props, this.env)
    const more = Math.max(0, rows.length - max)
    if (more) rows = rows.slice(0, max)
    const hid = new Set(cfg.hidden || []), all = order(d.db, v).filter((p) => p.type !== 'button')
    const props = v && v.type !== 'table' && !cfg.shown ? all.slice(0, 7) : cfg.shown && !cfg.hidden ? all.filter((p) => p.type === 'title' || cfg.shown!.includes(p.id)) : all.filter((p) => p.type === 'title' || !hid.has(p.id))
    const groups = cfg.group?.p ? groupRows(rows, cfg.group, d.db.props, this.env).filter((g) => g.rows.length).map((g) => ({ name: g.name || (this.env.lang === 'ar' ? 'من غير قيمة' : 'No value'), color: g.color, rows: g.rows })) : undefined
    const sum = (p: Prop, rs: Row[]) => { const f = cfg.calc?.[p.id]; if (!f || f === 'none') return ''; const t = aggregate(rs, p, f, this.env).text, n = AGG_SHORT[f] || AGG_NAMES[f]; return t ? `${n ? n[this.env.lang === 'ar' ? 0 : 1] + ' ' : ''}${t}` : '' }
    return { id, title: pages.get(id)!.title, view: v?.name, props, rows, env: this.env, more, groups: groups?.length ? groups : undefined, calc: cfg.calc, sum }
  }
  /** A row's own columns with what is in them, for the top of its page. */
  row(p: PRec): { props: Prop[]; row: Row } | null {
    const d = p.parent && dbs.has(p.parent) ? this.open(p.parent) : null, r = d?.rows.find((x) => x.id === p.id)
    return d && r ? { props: order(d.db, viewList(p.parent!).find((x) => x.type === 'table')).filter((x) => x.type !== 'title' && x.type !== 'button'), row: r } : null
  }
  /** Where the text of a page comes from. A published page has some of it taken out first. */
  read: (id: string) => J = readDoc
  body(id: string): J[] { return this.read(id).content || [] }
  synced(id: string): J | null { const p = pages.get(id); return p && !p.trashed && this.sees(id) ? this.read(id) : null }
  user(id: string, text: string) { return users.get(id)?.name || text }
  name(p: PRec) { return p.title || (this.env.lang === 'ar' ? 'من غير عنوان' : 'Untitled') }
  /** The direction a page is read in. */
  dir(p: PRec): 'rtl' | 'ltr' { return p.opt.dir === 'rtl' || p.opt.dir === 'ltr' ? p.opt.dir : dirOf(p.title) || (this.env.lang === 'ar' ? 'rtl' : 'ltr') }
  /** Files a page shows, with their addresses in the app. */
  files(bs: J[]): Set<string> { const s = new Set<string>(); walkDoc({ type: 'doc', content: bs }, (n) => { const u = n.type === 'media' || n.type === 'emoji' ? n.attrs?.src : null; if (typeof u === 'string' && u.startsWith('/f/')) s.add(u) }); return s }
}
const order = (d: DbData, v?: View): Prop[] => { const o = v?.cfg.order || [], at = (p: Prop) => (p.type === 'title' && !o.includes(p.id) ? -1 : o.includes(p.id) ? o.indexOf(p.id) : 1e6); return [...d.props].map((p, i) => [p, i] as const).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map(([p]) => p) }
