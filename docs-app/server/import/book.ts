// Bringing pages in from other programs. Every source fills the same "book" of pages and databases, which is then
// written in one go with the top pages last, so nobody ever sees half an import.
import { generateNKeysBetween } from 'fractional-indexing'
import type { Color, DbSettings, Icon, Cover, Opt, PageOpt, Prop, PropType, ViewCfg, ViewType } from '../../shared/types.ts'
import { walkDoc, B, N, type J } from '../../shared/schema.ts'
import { fold } from '../../shared/engine.ts'
import { guessColumn, isYes, readDate, statusGroup, type Order } from '../../shared/guess.ts'
import { parseNumber } from '../../shared/numbers.ts'
import { compile, toStored } from '../../shared/formula.ts'
import { newId, tx } from '../db.ts'
import { dbs, dropPage, dropView, kids, pages, roles, saveDb, users } from '../store.ts'
import { between, listKey, makePage } from '../pages.ts'
import { newView, nextColor } from '../data.ts'
import { addChildBlock } from '../docs.ts'
import { saveFile } from '../files.ts'
import { touch } from '../rt.ts'

export interface NewV { type: ViewType; name?: string; icon?: Icon; cfg?: ViewCfg; dash?: string; key?: string; db?: string }
export interface Item {
  key: string; id: string; kind: 'page' | 'db' | 'sync'; up: string | null; title: string
  icon?: Icon | (() => Icon); cover?: Cover | (() => Cover); opt?: PageOpt; ct?: number; et?: number; by?: string | null; tpl?: boolean; num?: number | null; verify?: any
  /** A row's values by column id. Files wait as functions, so nothing is saved before the person says go. */
  vals?: Record<string, any>
  /** Relations and people point at names in the book until it is written. */
  rel?: Record<string, string[]>
  who?: Record<string, string[]>
  body?: () => J[]
  db?: { props: Prop[]; settings: DbSettings; views: NewV[]; next?: number }
}
export interface Person { key: string; name: string; email?: string; n: number; uid: string | null }
export interface Dest { ws: string; parent: string | null; space: string | null }
const now0 = (x: any) => (typeof x === 'function' ? x() : x)
export const pause = () => new Promise<void>((ok) => setImmediate(ok))

export class Book {
  ws: string
  uid: string
  items = new Map<string, Item>()
  /** Views of a database shown inside other pages, by the block that shows them. */
  linked: { block: string; db: string; views: NewV[] }[] = []
  notes = new Map<string, { n: number; of: string[] }>()
  people = new Map<string, Person>()
  files: string[] = []
  constructor(ws: string, uid: string) { this.ws = ws; this.uid = uid }

  add(x: Omit<Item, 'id'> & { id?: string }): Item { const i: Item = { ...x, id: x.id || newId() }; this.items.set(i.key, i); return i }
  /** Something the person should know when the import ends, with a few names of where it happened. */
  note(kind: string, of = '') { const n = this.notes.get(kind) || { n: 0, of: [] }; n.n++; if (of && n.of.length < 12 && !n.of.includes(of)) n.of.push(of.slice(0, 120)); this.notes.set(kind, n) }
  /** Someone named in the import. Matched to a member by email or by the same name. */
  person(name: string, email = '', id = ''): string {
    const key = id || fold(email || name).trim()
    let p = this.people.get(key)
    if (!p) {
      const near = [...(roles.get(this.ws)?.keys() || [])].map((u) => users.get(u)!).filter(Boolean)
      const hit = near.find((u) => email && u.email === email.toLowerCase()) || near.find((u) => fold(u.name).trim() === fold(name).trim())
      p = { key, name: name || email, ...(email ? { email } : {}), n: 0, uid: hit?.id || null }
      this.people.set(key, p)
    }
    p.n++
    return key
  }
  uidOf(key: string): string | null { return this.people.get(key)?.uid || null }
  save(name: string, data: Uint8Array, page: string | null = null) { const f = saveFile(this.ws, page, name, data, this.uid); this.files.push(f.id); return f }

  roots(): Item[] { return [...this.items.values()].filter((i) => !i.up || !this.items.has(i.up)) }
  count() { let p = 0, d = 0, r = 0; for (const i of this.items.values()) { if (i.kind === 'db') d++; else if (i.kind === 'page') { if (i.up && this.items.get(i.up)?.kind === 'db') r++; else p++ } } return { pages: p, dbs: d, rows: r } }

  /** Writes everything. Pages under others go first; the ones people will see go last. */
  async write(to: Dest, o: { wrap?: string | null; step?: (n: number, of: number) => void; stopped?: () => boolean } = {}): Promise<string[]> {
    if (o.wrap) { const w = this.add({ key: '\u0000wrap', kind: 'page', up: null, title: o.wrap, icon: { t: 'icon', v: 'download', c: 'gray' } }); for (const r of this.roots()) if (r !== w) r.up = w.key }
    const under = new Map<string, Item[]>()
    for (const i of this.items.values()) { const k = i.up && this.items.has(i.up) ? i.up : ''; if (k !== i.key) { const l = under.get(k); if (l) l.push(i); else under.set(k, [i]) } }
    const pos = new Map<string, string>()
    for (const [k, l] of under) if (k) generateNKeysBetween(null, null, l.length).forEach((p, n) => pos.set(l[n].key, p))
    const idOf = (k: string) => this.items.get(k)?.id
    const made: string[] = [], views: string[] = []
    const roots = under.get('') || []
    const rest = [...this.items.values()].filter((i) => !roots.includes(i))
    const of = this.items.size
    const now = Date.now()
    try {
      for (const i of this.items.values()) if (i.db) this.finish(i, under.get(i.key) || [])
      const one = (i: Item, dest?: Dest & { pos: string }) => {
        const up = i.up ? this.items.get(i.up) : null
        const row = up?.kind === 'db'
        const props: Record<string, any> = {}
        for (const k in i.vals || {}) props[k] = now0(i.vals![k])
        for (const k in i.rel || {}) { const l = [...new Set(i.rel![k].map(idOf).filter((x): x is string => !!x))]; if (l.length) props[k] = l }
        for (const k in i.who || {}) { const l = [...new Set(i.who![k].map((x) => this.uidOf(x)).filter((x): x is string => !!x))]; if (l.length) props[k] = l }
        for (const k in props) if (props[k] == null || props[k] === false || props[k] === '' || (Array.isArray(props[k]) && !props[k].length)) delete props[k]
        const by = i.by === undefined ? this.uid : i.by
        const blocks = i.kind === 'db' ? undefined : this.placed(i, i.body?.() || [], (under.get(i.key) || []).filter((k) => k.kind !== 'sync'))
        // Sub-pages found in a synced block's body belong to the page that holds the block.
        makePage(this.uid, {
          id: i.id, ws: to.ws, kind: i.kind, parent: dest ? dest.parent : up!.id, space: dest && !dest.parent ? dest.space : null, owner: this.uid, title: i.title, icon: now0(i.icon), cover: now0(i.cover), opt: i.opt, props: row ? props : {}, tpl: !!i.tpl,
          pos: dest ? dest.pos : pos.get(i.key), num: row && !i.tpl ? i.num ?? null : null, verify: i.verify, ct: i.ct || now, et: i.et || i.ct || now, cb: by, eb: by, blocks,
        })
        made.push(i.id)
        if (i.db) {
          saveDb({ id: i.id, props: i.db.props, settings: i.db.settings, next: i.db.next || 1 })
          this.views(i.id, i.id, i.db.views, views)
        }
      }
      for (let k = 0; k < rest.length; k += 20) {
        if (o.stopped?.()) throw new Error('stopped')
        tx(() => { for (const i of rest.slice(k, k + 20)) one(i) })
        o.step?.(Math.min(rest.length, k + 20), of)
        await pause()
      }
      const key = listKey({ parent: to.parent, space: to.space, ws: to.ws })
      const sibs = kids(key).filter((x) => to.parent || to.space || x.owner === this.uid)
      let last = sibs[sibs.length - 1]?.pos || null
      tx(() => { for (const r of roots) { last = between(last, null); one(r, { ...to, pos: last }) } })
      tx(() => { for (const l of this.linked) { const d = idOf(l.db); if (d && dbs.has(d)) this.views(l.block, d, l.views, views) } })
      if (to.parent && !dbs.has(to.parent)) for (const r of roots) addChildBlock(to.parent, pages.get(r.id)!, this.uid)
      for (const r of roots) touch(r.id, false)
      if (to.parent) touch(to.parent, false)
      o.step?.(of, of)
      return roots.map((r) => r.id)
    } catch (e) {
      tx(() => { for (const v of views) dropView(v); for (const id of made.reverse()) dropPage(id) })
      throw e
    }
  }
  private views(owner: string, db: string, list: NewV[], made: string[]) {
    let p: string | null = null
    const ids = new Map<string, string>()
    const go = (v: NewV, dash?: string) => { p = between(p, null); const d = v.db ? this.items.get(v.db)?.id : null; const x = newView(owner, d && dbs.has(d) ? d : db, v.type, { name: v.name, cfg: v.cfg, icon: v.icon, by: this.uid, pos: p, dash }); made.push(x.id); if (v.key) ids.set(v.key, x.id); return x }
    for (const v of list) if (!v.dash) {
      const inside = v.key ? list.filter((x) => x.dash === v.key) : []
      const x = go(v.type === 'dashboard' ? { ...v, cfg: { ...v.cfg, dash: { rows: [] } } } : v)
      if (v.type !== 'dashboard') continue
      for (const w of inside) go(w, x.id)
      x.cfg.dash = { rows: (v.cfg?.dash?.rows || []).map((r) => ({ ...r, items: r.items.map((q) => ({ ...q, view: ids.get(q.view) || '' })).filter((q) => q.view) })).filter((r) => r.items.length) }
      newViewSave(x)
    }
  }
  /** Each sub-page sits in its parent once; every other mention of it is a link. Sub-pages the text never mentions go at the end. */
  private placed(i: Item, bs: J[], own: Item[]): J[] {
    const mine = new Set(own.map((k) => k.id)), seen = new Set<string>()
    walkDoc({ type: 'doc', content: bs }, (n) => {
      if (n.type !== 'page' && n.type !== 'db') return
      const id = n.type === 'page' ? n.attrs!.pid : n.attrs!.db
      if (n.type === 'db' && n.attrs!.link) return
      const first = mine.has(id) && !seen.has(id)
      if (first) seen.add(id); else if (n.type === 'db') { n.attrs!.link = true; const src = [...this.items.values()].find((x) => x.id === id); if (src) this.linked.push({ block: n.attrs!.id, db: src.key, views: src.db?.views.filter((v) => !v.dash && v.type !== 'dashboard').slice(0, 1).map((v) => structuredClone(v)) || [{ type: 'table' }] }) }
      if (n.type === 'page') n.attrs!.link = !first
    })
    const left = own.filter((k) => !seen.has(k.id))
    return left.length ? [...bs, ...left.map((k) => (k.kind === 'db' && k.db?.settings.inline ? N('db', { db: k.id, link: false }) : N('page', { pid: k.id, link: false })))] : bs
  }
  /** Last checks on a database: what relations point at, formulas that do not read, and numbers for its rows. */
  private finish(i: Item, rows: Item[]) {
    const d = i.db!
    for (const p of d.props) {
      if (p.type === 'relation') {
        const t = this.items.get(p.relation!.db)
        if (t?.db) p.relation!.db = t.id
        else if (!dbs.has(p.relation!.db)) { p.type = 'text'; delete p.relation; this.note('relation_out', `${i.title}: ${p.name}`) }
      }
      if (p.type === 'formula') {
        try { p.formula = { src: toStored(p.formula!.src, d.props) }; compile(p.formula.src) } catch { this.note('formula', `${i.title}: ${p.name}`) }
      }
    }
    for (const p of d.props) if (p.type === 'rollup' && !d.props.some((q) => q.id === p.rollup?.rel && q.type === 'relation')) { p.type = 'text'; delete p.rollup }
    let n = Math.max(0, ...rows.map((r) => r.num || 0))
    for (const r of rows) if (!r.tpl && r.num == null) r.num = ++n
    d.next = n + 1
    if (!d.views.length) d.views.push({ type: 'table' })
  }
}
import { saveView } from '../store.ts'
const newViewSave = saveView

/* ---------- columns and values ---------- */
export function col(type: PropType, name: string, extra: Partial<Prop> = {}): Prop { return { id: type === 'title' ? 'title' : newId(6), name: name.slice(0, 200), type, ...(['select', 'multi', 'status'].includes(type) ? { opts: [] } : {}), ...extra } }
export function optIn(p: Prop, name: string, color?: Color | null): string {
  const t = name.trim().slice(0, 200), l = (p.opts ||= [])
  const f = l.find((o) => fold(o.name) === fold(t))
  if (f) { if (color && f.color === 'default') f.color = color; return f.id }
  const o: Opt = { id: newId(6), name: t, color: color || nextColor(l), ...(p.type === 'status' ? { group: statusGroup(t) } : {}) }
  l.push(o)
  return o.id
}
/** Puts one text value from a file into a row, the way its column holds it. */
export function putText(b: Book, i: Item, p: Prop, raw: string, o: { order?: Order; now?: number } = {}) {
  const v = raw.trim()
  if (p.type === 'title') { i.title = v.replace(/\s*\n\s*/g, ' '); return }
  if (!v) return
  const vals = (i.vals ||= {})
  switch (p.type) {
    case 'number': { const n = parseNumber(v); if (n != null) vals[p.id] = p.num?.fmt === 'percent' && !/[%٪]/.test(v) ? n / 100 : /^\(.*\)$/.test(v) ? -n : n; break }
    case 'checkbox': if (isYes(v) || v === '1') vals[p.id] = true; break
    case 'select': case 'status': vals[p.id] = optIn(p, v); break
    case 'multi': vals[p.id] = [...new Set(v.split(/\s*[,،]\s*/).filter(Boolean).map((x) => optIn(p, x)))]; break
    case 'date': { const d = readDate(v, o); if (d) vals[p.id] = d; else b.note('date', `${p.name}: ${v}`); break }
    case 'person': (i.who ||= {})[p.id] = v.split(/\s*[,،]\s*/).filter(Boolean).map((x) => b.person(x, x.includes('@') ? x : '')); break
    case 'files': vals[p.id] = v.split(/\s*,\s*(?=https?:)|\s+/).filter((x) => /^https?:/.test(x)).map((u) => ({ url: u, name: decodeURIComponent(u.split(/[?#]/)[0].split('/').pop() || u).slice(0, 200) })); break
    default: vals[p.id] = v
  }
}
export interface Sheet { name: string; head: string[]; rows: string[][] }
export interface ColPlan { name: string; type: PropType | 'skip'; fmt?: string; order?: Order; sample: string[]; title?: boolean }
/** What each column of a plain table looks like. One column becomes the page titles. */
export function planSheet(s: Sheet, names: Set<string> = new Set(), order: Order = 'dmy'): ColPlan[] {
  const used = new Set<string>()
  const head = s.head.map((h, i) => { const base = h.replace(/\s+/g, ' ').trim().slice(0, 200) || String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : ''); let n = base; for (let k = 1; used.has(n); k++) n = `${base} ${k}`; used.add(n); return n })
  const vals = head.map((_, i) => s.rows.map((r) => r[i] ?? ''))
  const full = vals.map((v) => v.filter((x) => x.trim()).length)
  const want = head.findIndex((h, i) => /^(name|title|task( name)?|item|subject|الاسم|اسم.*|العنوان|عنوان.*|المهمة|البند)$/i.test(h) && full[i] > s.rows.length / 2)
  const guess = head.map((h, i) => guessColumn(h, vals[i], { order }))
  // A code names a row too, but a person looks for its name, so the first column of words that hardly repeats comes before it.
  const texts = guess.flatMap((g, i) => (['text', 'select'].includes(g.type) && full[i] > s.rows.length * 0.6 ? [i] : []))
  const code = (i: number) => /^(id|key|code|ref|reference|no\.?|number|sku|#|م|(ال)?(كود|رقم|معرف)( .*)?)$/i.test(head[i]) || vals[i].filter((x) => x.trim()).slice(0, 100).every((x) => /^[\p{L}#]{0,8}[-_/ ]?\d[\d_/-]*$/u.test(x.trim()))
  const words = texts.filter((i) => !code(i)), text = words.find((i) => new Set(vals[i].filter((x) => x.trim())).size > full[i] * 0.7) ?? words[0] ?? texts[0]
  const t = want >= 0 ? want : text ?? 0
  return head.map((name, i) => {
    let type: PropType = guess[i].type
    if (names.size && ['text', 'select', 'multi'].includes(type)) { const f = vals[i].flatMap((v) => v.split(/\s*[,،]\s*/)).filter(Boolean); if (f.length && f.every((x) => names.has(fold(x).trim()))) type = 'person' }
    return { name, type: i === t ? 'title' : type, ...(guess[i].fmt ? { fmt: guess[i].fmt } : {}), ...(guess[i].order ? { order: guess[i].order } : {}), sample: vals[i].filter((v) => v.trim()).slice(0, 4).map((v) => v.slice(0, 80)) }
  })
}
export function sheetToDb(b: Book, s: Sheet, plan: ColPlan[], o: { key: string; up?: string | null; title: string; icon?: Icon; inline?: boolean }): Item {
  if (!plan.some((c) => c.type === 'title')) { const i = plan.findIndex((c) => c.type !== 'skip'); if (i >= 0) plan[i].type = 'title' }
  const ps = plan.map((c) => (c.type === 'skip' ? null : col(c.type, c.name, c.type === 'number' && c.fmt ? { num: { fmt: c.fmt } } : {})))
  const real = ps.filter((p): p is Prop => !!p)
  const board = real.find((p) => p.type === 'status')
  const it = b.add({ key: o.key, kind: 'db', up: o.up ?? null, title: o.title, icon: o.icon || null, db: { props: [...real.filter((p) => p.type === 'title'), ...real.filter((p) => p.type !== 'title')], settings: o.inline ? { inline: true } : {}, views: [{ type: 'table', cfg: { order: real.map((p) => p.id) } }, ...(board ? [{ type: 'board' as const, cfg: { group: { p: board.id } } }] : [])] } })
  s.rows.forEach((r, n) => {
    if (!r.some((c) => c?.trim())) return
    const row = b.add({ key: `${o.key}/${n}`, kind: 'page', up: o.key, title: '' })
    ps.forEach((p, i) => { if (p) putText(b, row, p, r[i] ?? '', { order: plan[i].order }) })
  })
  return it
}
export const para = (t: string): J => B('p', t)
