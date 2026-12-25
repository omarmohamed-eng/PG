// A small language for ready-made templates: pages, databases with their columns, views and sample rows, in two
// languages. A template fills a "book", the same thing an import fills, so it is written in one go.
import type { Action, Automation, ChartCfg, Color, Cover, DateVal, DbSettings, FilterGroup, FilterLeaf, FormQ, Icon, PageOpt, Prop, PropType, StatusGroup, ViewCfg, ViewType } from '../../shared/types.ts'
import { bid, B, N, T, cols, table, type J } from '../../shared/schema.ts'
import { Book, type Item, type NewV } from '../import/book.ts'

export type Lang = 'ar' | 'en'
export type Two = [ar: string, en: string]
export const CATS = { marketing: ['التسويق', 'Marketing'], projects: ['المشاريع', 'Projects'], clients: ['العملاء والمبيعات', 'Clients & sales'], team: ['فريق العمل', 'Team'], ops: ['التشغيل والمالية', 'Operations'], personal: ['شخصي', 'Personal'] } as const satisfies Record<string, Two>
export type Cat = keyof typeof CATS
export interface Tpl {
  key: string; cat: Cat; icon: string; cover: string; name: Two; text: Two
  /** What is inside, in a few words each. */
  has: Two[]
  /** Wide pages suit templates that are mostly tables. */
  opt?: PageOpt
  make: (t: Kit) => J[]
}
/** Who appears in the samples. Number 0 is the person using the template. */
export const CAST: Record<Lang, string[]> = { ar: ['نورا سعيد', 'كريم فؤاد', 'هنا يوسف', 'تامر علي', 'ريم حسن', 'سيف منصور'], en: ['Nora Said', 'Karim Fouad', 'Hana Youssef', 'Tamer Ali', 'Reem Hassan', 'Seif Mansour'] }

type Choice = [id: string, name: string, color?: Color]
type Stage = [id: string, name: string, color: Color, group: StatusGroup]
/** Values as they are easiest to write: days from today for dates, numbers for people and for rows of another table. */
export type Vals = Record<string, any>
export interface RowO { icon?: string; cover?: string; body?: J[]; /** Part of the template itself, so it stays when someone asks for no samples. */ keep?: boolean; ago?: number; under?: number; /** Marked as checked and right, for this many days. */ sure?: number }
export type RowIn = [title: string, vals?: Vals, o?: RowO]
export interface DbO {
  icon?: string; up?: Item; inline?: boolean; props: Prop[]; views: NewV[]; rows?: RowIn[]
  tpls?: { title: string; icon?: string; vals?: Vals; body: J[]; def?: boolean }[]
  /** Sub-items and dependencies. */
  sub?: boolean; dep?: boolean
  autos?: Pick<Automation, 'name' | 'triggers' | 'actions'>[]
  settings?: DbSettings; body?: J[]; cover?: string
}

export const icon = (v?: string): Icon => (!v ? null : /^[a-z]/.test(v) ? { t: 'icon', v: v.split(':')[0], ...(v.includes(':') ? { c: v.split(':')[1] as Color } : {}) } : { t: 'emoji', v })
export const cover = (v?: string): Cover => (!v ? null : v.startsWith('g:') ? { t: 'grad', v: v.slice(2) } : { t: 'img', v: `/covers/${v.split(':')[0]}.jpg`, y: +(v.split(':')[1] || 50) })

/* ---------- columns ---------- */
const p = (type: PropType, id: string, name: string, more: Partial<Prop> = {}): Prop => ({ id, name, type, ...more })
export const C = {
  title: (name: string, o?: Partial<Prop>) => p('title', 'title', name, o),
  text: (id: string, name: string, o?: Partial<Prop>) => p('text', id, name, o),
  num: (id: string, name: string, fmt?: string, o: Prop['num'] & { desc?: string } = {}) => { const { desc, ...n } = o; return p('number', id, name, { ...(fmt || Object.keys(n).length ? { num: { ...(fmt ? { fmt } : {}), ...n } } : {}), ...(desc ? { desc } : {}) }) },
  sel: (id: string, name: string, list: Choice[]) => p('select', id, name, { opts: list.map(([i, n, c]) => ({ id: i, name: n, color: c || 'default' })) }),
  multi: (id: string, name: string, list: Choice[]) => p('multi', id, name, { opts: list.map(([i, n, c]) => ({ id: i, name: n, color: c || 'default' })) }),
  stage: (id: string, name: string, list: Stage[]) => p('status', id, name, { opts: list.map(([i, n, c, g]) => ({ id: i, name: n, color: c, group: g })) }),
  date: (id: string, name: string, o?: Prop['date']) => p('date', id, name, o ? { date: o } : {}),
  who: (id: string, name: string, one = true) => p('person', id, name, { person: { limit: one ? 1 : 0, notify: true } }),
  check: (id: string, name: string) => p('checkbox', id, name),
  url: (id: string, name: string) => p('url', id, name),
  mail: (id: string, name: string) => p('email', id, name),
  phone: (id: string, name: string) => p('phone', id, name),
  files: (id: string, name: string) => p('files', id, name),
  place: (id: string, name: string) => p('place', id, name),
  made: (id: string, name: string) => p('created_time', id, name),
  by: (id: string, name: string) => p('created_by', id, name),
  edited: (id: string, name: string) => p('edited_time', id, name),
  no: (id: string, name: string, prefix: string) => p('uid', id, name, { uid: { prefix } }),
  /** Points at another table by the key it was made with. "back" is the column over there that points back. */
  rel: (id: string, name: string, db: string, o: { back?: string; one?: boolean } = {}) => p('relation', id, name, { relation: { db, ...(o.back ? { back: o.back } : {}), ...(o.one ? { limit: 1 } : {}) } }),
  roll: (id: string, name: string, rel: string, prop: string, fn: NonNullable<Prop['rollup']>['fn'], o: { show?: 'number' | 'bar' | 'ring'; color?: Color } = {}) => p('rollup', id, name, { rollup: { rel, prop, fn, ...o } }),
  calc: (id: string, name: string, src: string, num?: Prop['num']) => p('formula', id, name, { formula: { src }, ...(num ? { num } : {}) }),
  button: (id: string, name: string, label: string, actions: Action[], color?: Color) => p('button', id, name, { button: { label, actions, ...(color ? { color } : {}) } }),
}
/* ---------- filters and views ---------- */
export const is = (id: string, c: string, v?: any): FilterLeaf => ({ p: id, c, ...(v !== undefined ? { v } : {}) })
export const all = (...items: (FilterLeaf | FilterGroup)[]): FilterGroup => ({ op: 'and', items })
export const any = (...items: (FilterLeaf | FilterGroup)[]): FilterGroup => ({ op: 'or', items })
export const view = (type: ViewType, name: string, cfg: ViewCfg = {}): NewV => ({ type, name, cfg })
export const chart = (name: string, c: ChartCfg, cfg: ViewCfg = {}): NewV => ({ type: 'chart', name, cfg: { chart: { height: 'm', ...c }, ...cfg } })
export const count = (name: string, filter?: FilterGroup, y: ChartCfg['y'] = { fn: 'count_all' }, color?: string): NewV => ({ type: 'chart', name, cfg: { chart: { kind: 'number', y, ...(color ? { color } : {}) }, ...(filter ? { filter } : {}) } })
export const form = (name: string, o: { title: string; desc?: string; qs: FormQ[]; submit?: string; thanks?: string; color?: Color; icon?: string; cover?: string; who?: 'web' | 'ws' | 'none' }): NewV => ({ type: 'form', name, cfg: { form: { title: o.title, desc: o.desc, qs: o.qs, submit: o.submit, color: o.color, icon: icon(o.icon), cover: cover(o.cover), who: o.who || 'none', ...(o.thanks ? { thanks: { title: o.thanks, again: true } } : {}) } } })
let nth = 0
/** Several views on one screen. Each row lists its views with how wide they are. */
export function dash(name: string, rows: { h?: number; of: [w: number, v: NewV][] }[]): NewV[] {
  const key = 'dash' + ++nth, out: NewV[] = []
  const list = rows.map((r) => ({ ...(r.h ? { h: r.h } : {}), items: r.of.map(([w, v]) => { const k = key + '/' + (out.length + 1); out.push({ ...v, key: k, dash: key }); return { view: k, w } }) }))
  return [{ type: 'dashboard', name, key, cfg: { dash: { rows: list } } }, ...out]
}

export class Kit {
  lang: Lang
  book: Book
  root: Item
  samples: boolean
  now: number
  autos: { db: Item; list: NonNullable<DbO['autos']> }[] = []
  sure: { id: string; days: number }[] = []
  constructor(tpl: Tpl, lang: Lang, book: Book, o: { samples?: boolean; now?: number } = {}) {
    this.lang = lang; this.book = book; this.samples = o.samples !== false; this.now = o.now || Date.now()
    this.root = book.add({ key: 'root', kind: 'page', up: null, title: this._(...tpl.name), icon: icon(tpl.icon), cover: cover(tpl.cover), opt: { ...tpl.opt } })
    const body = tpl.make(this)
    this.root.body = () => body
  }
  /** The words for this language. */
  _ = (ar: string, en: string): string => (this.lang === 'ar' ? ar : en)
  /** A date some days from today, with a time when one is given. */
  day(n: number, time?: string): string { return new Date(this.now + n * 864e5).toISOString().slice(0, 10) + (time ? 'T' + time : '') }
  at(n: number, from: string, to?: string): DateVal { return { s: this.day(n, from), ...(to ? { e: this.day(n, to) } : {}) } }
  /** Days until the next time this weekday comes, 0 being Sunday. */
  next(weekday: number, weeks = 0): number { return ((weekday - new Date(this.now).getUTCDay() + 7) % 7) + weeks * 7 }
  /** The made-up colleague's name, for text. */
  cast(n: number): string { return CAST[this.lang][(n - 1) % 6] }
  person(n: number): string { const key = 'cast' + n; if (!this.book.people.has(key)) this.book.people.set(key, { key, name: n ? CAST[this.lang][(n - 1) % 6] : '', n: 1, uid: null }); return key }

  page(title: string, o: { icon?: string; cover?: string; up?: Item; body?: J[] | (() => J[]); opt?: PageOpt } = {}): Item {
    const body = o.body
    return this.book.add({ key: 'page' + this.book.items.size, kind: 'page', up: (o.up || this.root).key, title, icon: icon(o.icon), cover: cover(o.cover), opt: { ...o.opt }, body: () => (typeof body === 'function' ? body() : body || []) })
  }
  db(key: string, title: string, o: DbO): Item {
    const settings: DbSettings = { ...(o.inline === false ? {} : { inline: true }), ...o.settings }, props = [...o.props]
    const pair = (a: string, an: string, b: string, bn: string, one: boolean) => props.push(C.rel(a, an, key, { back: b, one }), C.rel(b, bn, key, { back: a }))
    if (o.sub) { pair('up', this._('المهمة الأساسية', 'Parent item'), 'subs', this._('المهام الفرعية', 'Sub-items'), true); settings.sub = { parent: 'up', child: 'subs' } }
    if (o.dep) { pair('waits', this._('مستنية', 'Blocked by'), 'holds', this._('معطلة', 'Blocking'), false); settings.dep = { blockedBy: 'waits', blocking: 'holds', shift: 'overlap' } }
    const it = this.book.add({ key, kind: 'db', up: (o.up || this.root).key, title, icon: icon(o.icon), cover: cover(o.cover), db: { props, settings, views: o.views } })
    ;(o.rows || []).forEach(([t, vals, r = {}], n) => {
      const id = `${key}/${n}`
      if (!this.samples && !r.keep) return
      const row = this.book.add({ key: id, kind: 'page', up: key, title: t, icon: icon(r.icon), cover: cover(r.cover), body: r.body ? () => r.body! : undefined, ct: this.now - (r.ago ?? 0) * 864e5 - ((o.rows!.length - n) * 6e4) })
      this.fill(row, props, { ...vals, ...(r.under != null && o.sub ? { up: r.under } : {}) }, key)
      if (r.sure) this.sure.push({ id: row.id, days: r.sure })
    })
    ;(o.tpls || []).forEach((x, n) => {
      const row = this.book.add({ key: `${key}/tpl${n}`, kind: 'page', up: key, title: x.title, icon: icon(x.icon), tpl: true, body: () => x.body })
      this.fill(row, props, x.vals || {}, key)
      if (x.def) settings.defTpl = row.id
    })
    if (o.autos) this.autos.push({ db: it, list: o.autos })
    return it
  }
  private fill(row: Item, props: Prop[], vals: Vals, db: string) {
    for (const [k, v] of Object.entries(vals)) {
      const c = props.find((x) => x.id === k)
      if (!c) throw new Error(`${db}: no column "${k}"`)
      if (v == null) continue
      if (c.type === 'date') (row.vals ||= {})[k] = typeof v === 'number' ? { s: this.day(v) } : Array.isArray(v) ? { s: this.day(v[0]), e: this.day(v[1]) } : v
      else if (c.type === 'person') (row.who ||= {})[k] = (Array.isArray(v) ? v : [v]).map((x: number) => this.person(x))
      else if (c.type === 'relation') {
        const far = c.relation!.db, list = (Array.isArray(v) ? v : [v]).map((x: number) => `${far}/${x}`)
        ;(row.rel ||= {})[k] = [...(row.rel?.[k] || []), ...list]
        this.links.push({ from: row.key, col: k, far, back: c.relation!.back, to: list })
      } else if (c.type === 'place') (row.vals ||= {})[k] = { name: v[0], lat: v[1], lon: v[2], ...(v[3] ? { addr: v[3] } : {}) }
      else if (c.type === 'multi') (row.vals ||= {})[k] = Array.isArray(v) ? v : [v]
      else (row.vals ||= {})[k] = v
    }
  }
  private links: { from: string; col: string; far: string; back?: string; to: string[] }[] = []
  /** Both sides of a two-way relation say the same thing. */
  tie() { for (const l of this.links) if (l.back) for (const k of l.to) { const r = this.book.items.get(k); if (r && this.book.items.has(l.from)) { const cur = ((r.rel ||= {})[l.back] ||= []); if (!cur.includes(l.from)) cur.push(l.from) } } }

  /* ----- blocks ----- */
  /** A database where it lives, or another look at it somewhere else. */
  show(db: Item): J { return N('db', { db: db.id }) }
  look(db: Item, ...views: NewV[]): J { const n = N('db', { db: db.id, link: true }); this.book.linked.push({ block: n.attrs!.id, db: db.key, views }); return n }
  link(x: Item): J { return N('page', { pid: x.id }) }
  /** A page's name inside a sentence. */
  see(x: Item): J { return { type: 'mention', attrs: { k: 'page', id: x.id, text: x.title, d: null, uid: bid() } } }
  date(n: number): J { return { type: 'mention', attrs: { k: 'date', id: null, text: '', d: { s: this.day(n) }, uid: bid() } } }
  button(label: string, i: string, acts: Action[], c: Color = 'default'): J { return N('button', { label, icon: icon(i), c, acts: acts.map((a) => ({ id: bid(), ...a })) }) }
  /** A new row, opened straight away. */
  adds(db: Item, vals: { p: string; v: any }[] = [], title = ''): Action { return { k: 'addPage', db: db.id, title, vals, open: true } as Action }
  /** The short explanation every template starts with, folded away once read. */
  how(...steps: string[]): J { return B('toggle', this._('إزاي تستخدم القالب؟', 'How to use this template'), steps.map((s) => B('number', s)), { c: 'gray' }) }
}

/* ---------- blocks said shortly ---------- */
export const tip = (i: string, s: string | J[], c: Color = 'gray', kids: J[] = []): J => B('callout', s, kids, { icon: icon(i), c: `${c}_background` })
/** A quiet coloured box. Its first line of text is the box's own, so it has no empty line on top. */
export const card = (kids: J[], c: Color = 'gray', head = ''): J => { const [one, ...rest] = kids, own = !head && ['p', 'h3'].includes(one?.attrs?.t) && one.content?.length === 1
  const text = own ? (one.content![0].content || []).map((x) => (one.attrs!.t === 'h3' && x.type === 'text' ? T(x.text!, 'b') : x)) : head
  return B('callout', text, own ? rest : kids, { icon: 'none', c: `${c}_background` }) }
export const todo = (s: string | J[], on = false, kids: J[] = []): J => B('todo', s, kids, on ? { chk: true } : {})
export const li = (s: string | J[], kids: J[] = []): J => B('bullet', s, kids)
export const h2 = (s: string): J => B('h2', s)
export const h3 = (s: string): J => B('h3', s)
export const say = (s: string | J[] = ''): J => B('p', s)
export const fold = (s: string, kids: J[], t: 'toggle' | 'h2' | 'h3' = 'toggle'): J => (t === 'toggle' ? B('toggle', s, kids) : B(t, s, kids, { tog: true }))
export const tabs = (...list: [label: string, icon: string, kids: J[]][]): J => N('tabs', {}, list.map(([label, i, kids]) => ({ type: 'tab', attrs: { label, icon: icon(i) }, content: kids })))
export { B, N, T, cols, table }
export const line = (): J => N('divider')
