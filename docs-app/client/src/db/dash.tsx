// Dashboards: charts, numbers and other views from any database, side by side, with one set of filters above them all.
import { Suspense, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChartBar, ChartColumn, ChartLine, ChartPie, Copy, ExternalLink, GripVertical, Hash, LayoutDashboard, ListFilter, ListFilterPlus, MoreHorizontal, PencilLine, Plus, SlidersHorizontal, Sparkles, Table2, Trash2 } from 'lucide-react'
import type { ChartCfg, FilterGroup, FilterLeaf, Prop, Row, View, ViewCfg, ViewType } from '../../../shared/types.ts'
import { filterOk, fold, isGroup, leafOk, type Env } from '../../../shared/engine.ts'
import { loadDb, S, tryIt, useT } from '../store.ts'
import { call } from '../api.ts'
import { L } from '../i18n.ts'
import { cx, drag, Edit, Fwd, Ib, menu, pop, Safe, Spin, touch, usePhone, type Anchor, type Item } from '../ui.tsx'
import { PagePick } from '../pickers.tsx'
import { openPage } from '../route.ts'
import { addView, dropView, makeView, putView, titleOf, useDb, useRows, type Vw } from './core.tsx'
import { ChartV, chartOf, yName } from './chart.tsx'
import { SHOW } from './index.tsx'
import { viewMeta, viewName, viewPop, VIEWS } from './settings.tsx'

type DRow = NonNullable<ViewCfg['dash']>['rows'][number]
/** The saved layout, without cards that are gone and with any that it does not mention yet. */
function tidy(rows: DRow[], mine: View[]): DRow[] {
  const left = new Set(mine.map((v) => v.id)), out: DRow[] = []
  for (const r of rows) { const items = r.items.filter((q) => left.delete(q.view)); if (items.length) out.push({ ...r, items }) }
  for (const v of mine) if (left.has(v.id)) out.push({ items: [{ view: v.id, w: 1 }] })
  return out
}
/** A filter of one database, said in the columns of another: by the same name, kind and choices. */
function across(f: FilterLeaf, from: Prop[], to: Prop[]): FilterLeaf | null {
  const p = from.find((q) => q.id === f.p), t = p && (to.find((q) => q.id === p.id && q.name === p.name && q.type === p.type) || to.find((q) => q.type === p.type && fold(q.name) === fold(p.name)))
  if (!p || !t) return null
  if (!p.opts || !Array.isArray(f.v)) return { ...f, p: t.id }
  const v = f.v.map((id: string) => (id.startsWith('g:') ? id : t.opts?.find((o) => fold(o.name) === fold(p.opts!.find((q) => q.id === id)?.name || ''))?.id)).filter(Boolean)
  return f.v.length && !v.length ? { p: t.id, c: 'in', v: ['-'] } : { ...f, p: t.id, v }
}
function acrossAll(g: FilterGroup | undefined, from: Prop[], to: Prop[], lost: () => void): FilterGroup | undefined {
  if (!g?.items.length) return undefined
  return { op: g.op, items: g.items.flatMap((q): (FilterLeaf | FilterGroup)[] => { if (isGroup(q)) { const n = acrossAll(q, from, to, lost); return n ? [n] : [] } const n = across(q, from, to); if (!n) lost(); return n ? [n] : [] }) }
}
const live = (f: FilterLeaf) => ['empty', 'not_empty', 'checked', 'unchecked'].includes(f.c) || (f.v != null && f.v !== '' && !(Array.isArray(f.v) && !f.v.length))

export function Dash({ x }: { x: Vw }) {
  useT('views:' + x.owner)
  const box = useRef<HTMLDivElement>(null), phone = usePhone(), [wide, setWide] = useState<{ i: number; w: number[] } | null>(null), [tall, setTall] = useState<{ i: number; h: number } | null>(null), [busy, setBusy] = useState(false)
  const mine = (S.views.get(x.owner) || []).filter((v) => v.dash === x.v.id), rows = tidy(x.cfg.dash?.rows || [], mine), byId = new Map(mine.map((v) => [v.id, v]))
  const put = (r: DRow[]) => x.set({ dash: { rows: r.filter((q) => q.items.length) } })
  const isNum = (id: string) => { const v = byId.get(id); return v?.type === 'chart' && v.cfg.chart?.kind === 'number' }
  const place = (l: DRow[], v: View, num: boolean): DRow[] => { const z = l[l.length - 1]; return num && z && z.items.length < 4 && z.items.every((q) => isNum(q.view)) ? [...l.slice(0, -1), { ...z, items: [...z.items, { view: v.id, w: 1 }] }] : !num && z && z.items.length === 1 && !z.items.some((q) => isNum(q.view)) && v.type === 'chart' && byId.get(z.items[0].view)?.type === 'chart' ? [...l.slice(0, -1), { ...z, items: [...z.items, { view: v.id, w: 1 }] }] : [...l, { items: [{ view: v.id, w: 1 }] }] }
  const make = async (db: string, type: ViewType, cfg: ViewCfg, name = '') => addView(x.owner, db, x.page, type, { dash: x.v.id, cfg, name })
  const add = async (db: string, type: ViewType, kind?: ChartCfg['kind']) => {
    setBusy(true)
    const d = await tryIt(loadDb(db, db)), v = d && (await make(db, type, kind ? { chart: start(d.db.props, kind) } : {}))
    setBusy(false)
    if (!v) return
    put(place(rows, v, kind === 'number'))
    setTimeout(() => { const e = box.current?.querySelector(`[data-w="${v.id}"]`); e?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); (e?.querySelector('.dw-set') as HTMLElement)?.click() }, 160)
  }
  const ready = async () => {
    setBusy(true)
    const out: DRow[] = []
    for (const line of plan(x)) { const items: DRow['items'] = []; for (const [name, cfg] of line) { const v = await make(x.db, 'chart', cfg, name); if (v) items.push({ view: v.id, w: 1 }) } out.push({ items }) }
    setBusy(false); put(out)
  }
  const drop = (v: View) => { put(rows.map((r) => ({ ...r, items: r.items.filter((q) => q.view !== v.id) }))); dropView(v) }
  const twin = async (v: View) => { const n = await make(v.db, v.type, structuredClone(v.cfg), v.name); if (n) put(rows.map((r) => (r.items.some((q) => q.view === v.id) && r.items.length < 4 ? { ...r, items: r.items.flatMap((q) => (q.view === v.id ? [q, { view: n.id, w: q.w }] : [q])) } : r))) }
  /* Moving a card: to either side of another, or to a row of its own. */
  const move = (e: React.PointerEvent, id: string) => {
    const root = box.current!, rt = getComputedStyle(root).direction === 'rtl'
    let to: { id: string; how: 'before' | 'after' | 'over' | 'under' } | null = null
    const clear = () => root.querySelectorAll('[data-drop]').forEach((q) => q.removeAttribute('data-drop'))
    drag(e, (_x, _y, ev) => {
      clear(); to = null
      const q = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('.dw')
      if (!q || !root.contains(q) || q.dataset.w === id) return
      const b = q.getBoundingClientRect(), fx = (ev.clientX - b.left) / b.width, fy = (ev.clientY - b.top) / b.height, r = rows.find((l) => l.items.some((k) => k.view === q.dataset.w))!, room = r.items.length < 4 || r.items.some((k) => k.view === id)
      const how = room && (fx < 0.28 || fx > 0.72) ? (fx > 0.5 !== rt ? 'after' : 'before') : fy < 0.5 ? 'over' : 'under'
      to = { id: q.dataset.w!, how }; q.dataset.drop = how
    }, (ok) => {
      clear()
      if (!ok || !to) return
      const t = to, me = rows.flatMap((r) => r.items).find((q) => q.view === id)!, l = rows.map((r) => ({ ...r, items: r.items.filter((q) => q.view !== id) })), i = l.findIndex((r) => r.items.some((q) => q.view === t.id))
      if (t.how === 'before' || t.how === 'after') { const k = l[i].items.findIndex((q) => q.view === t.id); l[i].items.splice(k + (t.how === 'after' ? 1 : 0), 0, { ...me, w: l[i].items[k].w }) } else l.splice(i + (t.how === 'under' ? 1 : 0), 0, { items: [{ ...me, w: 1 }] })
      put(l)
    })
  }
  const stretch = (e: React.PointerEvent, i: number, k: number) => {
    const line = (e.currentTarget as Element).closest('.d-row') as HTMLElement, rt = getComputedStyle(line).direction === 'rtl', w0 = rows[i].items.map((q) => q.w), sum = w0.reduce((a, b) => a + b, 0), W = line.offsetWidth
    let w = w0
    e.preventDefault()
    drag(e, (dx) => { const d = ((rt ? -dx : dx) / W) * sum, min = sum * 0.18, m = Math.max(min - w0[k], Math.min(w0[k + 1] - min, d)); w = w0.map((q, j) => (j === k ? q + m : j === k + 1 ? q - m : q)); setWide({ i, w }) }, (ok) => { setWide(null); if (ok) put(rows.map((r, j) => (j === i ? { ...r, items: r.items.map((q, n) => ({ ...q, w: Math.round(w[n] * 100) / 100 })) } : r))) })
  }
  const grow = (e: React.PointerEvent, i: number, now: number) => { let h = now; e.preventDefault(); drag(e, (_x, dy) => { h = Math.max(170, Math.min(1000, Math.round((now + dy) / 10) * 10)); setTall({ i, h }) }, (ok) => { setTall(null); if (ok) put(rows.map((r, j) => (j === i ? { ...r, h } : r))) }) }
  const addBtn = (a: Anchor) => pop(a, (close) => <AddCard x={x} close={close} add={add} />, { w: 330 })
  if (!mine.length) return <div className="empty"><LayoutDashboard size={30} /><h3>{L('لوحة مؤشرات فاضية', 'An empty dashboard')}</h3><p><bdi>{L('حط أرقام ورسوم وجداول من أي مكان جنب بعض، وفلتر واحد فوقهم كلهم.', 'Put numbers, charts and tables from anywhere side by side, with one filter above them all.')}</bdi></p>{x.mayView && <div className="row">{busy ? <Spin /> : <><button className="btn main" onClick={ready}><Sparkles size={16} />{L('جهزها لي', 'Set it up for me')}</button><button className="btn" onClick={(e) => addBtn(e.currentTarget)}><Plus size={16} />{L('ضيف كارت', 'Add a card')}</button></>}</div>}</div>
  return <div className="dash" ref={box}>{rows.map((r, i) => {
    const w = wide?.i === i ? wide.w : r.items.map((q) => q.w || 1), nums = r.items.every((q) => isNum(q.view)), h = tall?.i === i ? tall.h : r.h || (nums ? 0 : r.items.some((q) => byId.get(q.view)?.type !== 'chart') ? 380 : 320)
    return <div key={r.items.map((q) => q.view).join()} className={cx('d-row', nums && 'nums')} style={{ gridTemplateColumns: phone ? (nums && r.items.length > 1 ? '1fr 1fr' : '1fr') : w.map((q) => `minmax(0, ${q}fr)`).join(' ') }}>
      {r.items.map((q, k) => <Card key={q.view} x={x} v={byId.get(q.view)!} h={h} move={(e) => move(e, q.view)} drop={() => drop(byId.get(q.view)!)} twin={() => twin(byId.get(q.view)!)}>{x.mayView && !phone && !touch && k < r.items.length - 1 && <span className="d-w" onPointerDown={(e) => stretch(e, i, k)} />}</Card>)}
      {x.mayView && !nums && !phone && !touch && <span className="d-h" onPointerDown={(e) => grow(e, i, h)} />}
    </div>
  })}{x.mayView && <button className="fb-add" disabled={busy} onClick={(e) => addBtn(e.currentTarget)}>{busy ? <Spin size={16} /> : <Plus size={17} />}{L('ضيف كارت', 'Add a card')}</button>}</div>
}

function Card({ x, v, h, move, drop, twin, children }: { x: Vw; v: View; h: number; move: (e: React.PointerEvent) => void; drop: () => void; twin: () => void; children?: ReactNode }) {
  const { d, err, n } = useDb(v.db, v.db), inner = d && <Body x={x} v={v} d={d} n={n} h={h} />, [name, setName] = useState(false)
  const auto = v.type === 'chart' && d ? v.cfg.chart?.caption || yName(chartOf({ cfg: v.cfg }), d.db.props) : viewName(v), title = v.name || auto
  const wx = () => { const y = makeView({ d: d!, v, owner: x.owner, page: x.page, inline: true, mayPage: x.mayView }) as Vw; y.mayView = x.mayView; y.rows = []; y.all = d!.rows.size; return y }
  const items = (el: Element): Item[] => [
    { text: L('غيّر الاسم', 'Rename'), icon: <PencilLine />, f: () => setName(true) }, { text: v.type === 'chart' ? L('إعدادات الرسم', 'Chart settings') : L('إعدادات العرض', 'View settings'), icon: <SlidersHorizontal />, f: () => { setTimeout(() => viewPop(el, wx(), 'layout')) } },
    { text: L('فلتر الكارت ده بس', 'Filter only this card'), icon: <ListFilter />, f: () => { setTimeout(() => import('./filter.tsx').then((m) => (v.cfg.filter?.items?.length ? m.advPop : m.filterMenu)(el, wx()))) } },
    { sep: true }, { text: L(`افتح ${titleOf(d?.page)}`, `Open ${titleOf(d?.page)}`), icon: <ExternalLink />, f: (e) => openPage(v.db, e) }, { text: L('كرر', 'Duplicate'), icon: <Copy />, f: twin }, { text: L('امسح الكارت', 'Delete card'), icon: <Trash2 />, danger: true, f: drop },
  ]
  return <section className={cx('dw', 'dw-' + v.type)} data-w={v.id}>
    <header>{x.mayView && !touch && <span className="gr" onPointerDown={move}><GripVertical size={15} /></span>}<b className="ell">{name ? <Edit start value={v.name} place={auto} set={(t) => tryIt(call('view.set', { id: v.id, name: t.trim() })).then((q) => q && putView(q))} onDone={() => setName(false)} /> : <span dir="auto">{title}</span>}</b>{v.db !== x.db && <small className="ell" dir="auto">{titleOf(d?.page || S.refs.get(v.db))}</small>}<span className="sp" />
      {x.mayView && d && <><Ib className="s dw-set" tip={L('إعدادات', 'Settings')} onClick={(e: any) => viewPop(e.currentTarget, wx(), 'layout')}><SlidersHorizontal size={15} /></Ib><Ib className="s" tip={L('خيارات', 'Options')} onClick={(e: any) => { const el = e.currentTarget; menu(el, () => items(el), { w: 230 }) }}><MoreHorizontal size={16} /></Ib></>}</header>
    <Safe small>{err && !d ? <p className="mut dw-no"><bdi>{['no_access', 'sign_in'].includes(err.code) ? L('ماعندكش صلاحية للجدول ده.', 'You do not have access to this database.') : L('الجدول ده اتمسح أو اتنقل.', 'This database was deleted or moved.')}</bdi></p> : inner || <div className="db-wait" />}</Safe>{children}</section>
}
function Body({ x, v, d, n, h }: { x: Vw; v: View; d: any; n: number; h: number }) {
  const key = JSON.stringify([x.cfg.quick, x.cfg.filter, x.q, x.props.length]), [more, lost] = useMemo(() => {
    let lost = false
    const miss = () => { lost = true }, own = v.db === x.db, to = d.db.props as Prop[], quick = (x.cfg.quick || []).filter(live).flatMap((f) => { const q = own ? f : across(f, x.props, to); if (!q) miss(); return q ? [q] : [] }), filter = own ? x.cfg.filter : acrossAll(x.cfg.filter, x.props, to, miss)
    return [(r: Row, e: Env) => quick.every((f) => leafOk(f, to, r, e)) && filterOk(filter, to, r, e), lost] as const
  }, [key, d.db])
  const y = useRows(makeView({ d, v, owner: x.owner, page: x.page, inline: true, mayPage: x.mayView, q: x.q }), n, (r) => more(r, x.env), key)
  const V = SHOW[v.type]
  return <>{lost && <span className="dw-lost" data-tip={L('الفلتر اللي فوق فيه عمود مش موجود في الجدول ده', 'The filter above uses a property this database does not have')}><ListFilterPlus size={14} /></span>}
    {v.type === 'chart' ? <ChartV x={y} bare h={h ? h - 104 : 90} /> : <div className={cx('dbv inl dw-b', 'is-' + v.type)} data-vw={v.id} data-live style={{ height: h - 52 }}><Suspense fallback={<div className="db-wait" />}><V x={y} /></Suspense></div>}</>
}

/* ---------- a new card ---------- */
const pick1 = (l: Prop[], ...t: string[]) => t.map((k) => l.find((p) => p.type === k)).find(Boolean)
function start(l: Prop[], kind: ChartCfg['kind']): ChartCfg {
  const y = { fn: 'count_all' as const }
  if (kind === 'number') return { kind, y }
  const d = pick1(l, 'date', 'created_time'), g = kind === 'line' ? d || pick1(l, 'status', 'select') : pick1(l, 'status', 'select', 'multi', 'person') || d
  return { kind, y, x: g ? { p: g.id, ...(g === d ? { by: 'month' as const } : {}) } : { p: 'title' }, labels: kind !== 'line', height: 'm' }
}
const CH: [ChartCfg['kind'], any, string, string][] = [['number', Hash, 'رقم', 'Number'], ['column', ChartColumn, 'أعمدة', 'Columns'], ['bar', ChartBar, 'شرايط', 'Bars'], ['line', ChartLine, 'خط', 'Line'], ['donut', ChartPie, 'دايرة', 'Donut']]
function AddCard({ x, close, add }: { x: Vw; close: () => void; add: (db: string, type: ViewType, kind?: ChartCfg['kind']) => void }) {
  const [db, setDb] = useState<{ id: string; title: string }>({ id: x.db, title: x.title }), [find, setFind] = useState(false)
  if (find) return <PagePick kind="db" close={() => setFind(false)} pick={(p) => { setDb({ id: p.id, title: titleOf(p) }); setFind(false) }} place={L('ابحث عن جدول', 'Search databases')} />
  const go = (t: ViewType, k?: ChartCfg['kind']) => { close(); add(db.id, t, k) }
  return <div className="vset"><button className="mi" onClick={() => setFind(true)}><span className="mic"><Table2 /></span><span className="mtx"><span dir="auto">{db.title}</span><small>{L('البيانات من', 'Data from')}</small></span><span className="marr"><Fwd size={15} /></span></button>
    <h6>{L('أرقام ورسوم', 'Numbers and charts')}</h6><div className="kinds">{CH.map(([k, I, ar, en]) => <button key={k} onClick={() => go('chart', k)}><I size={20} strokeWidth={1.7} /><span>{L(ar, en)}</span></button>)}</div>
    <h6>{L('عرض كامل', 'A whole view')}</h6><div className="kinds">{VIEWS.filter((q) => !['chart', 'dashboard', 'form'].includes(q[0])).map(([k]) => { const m = viewMeta(k), I = m[1]; return <button key={k} onClick={() => go(k)}><I size={20} strokeWidth={1.7} /><span>{L(m[2], m[3])}</span></button> })}</div></div>
}
/** A first dashboard out of whatever columns there are. */
function plan(x: Vw): [string, ViewCfg][][] {
  const l = x.props, st = l.find((p) => p.type === 'status'), sel = pick1(l, 'select', 'multi'), d = l.find((p) => p.type === 'date'), n = l.find((p) => p.type === 'number' && p.num?.fmt !== 'percent'), who = l.find((p) => p.type === 'person')
  const num = (y: ChartCfg['y'], filter?: FilterLeaf): ViewCfg => ({ chart: { kind: 'number', y }, ...(filter ? { filter: { op: 'and', items: [filter] } } : {}) }), all = { fn: 'count_all' as const }
  const a: [string, ViewCfg][] = [[L('الكل', 'Total'), num(all)]]
  if (st) a.push([L('شغالة دلوقتي', 'In progress'), num(all, { p: st.id, c: 'in', v: ['g:doing'] })], [L('خلصت', 'Done'), num(all, { p: st.id, c: 'in', v: ['g:done'] })])
  if (d && a.length < 4) a.push([L(`${d.name} الأسبوع ده`, `${d.name} this week`), num(all, { p: d.id, c: 'rel', v: { dir: 'this', n: 1, unit: 'week' } })])
  if (n && a.length < 4) a.push([L(`مجموع ${n.name}`, `Total ${n.name}`), num({ fn: 'sum', p: n.id })])
  const c: [string, ViewCfg][] = []
  if (st || sel) { const p = st || sel!; c.push([L(`حسب ${p.name}`, `By ${p.name}`), { chart: { kind: 'donut', x: { p: p.id }, y: all } }]) }
  if (d) c.push([L('على مدار الوقت', 'Over time'), { chart: { kind: 'column', x: { p: d.id, by: 'week' }, y: all, ...(sel?.type === 'select' ? { split: { p: sel.id } } : {}), labels: true } }])
  const e: [string, ViewCfg][] = []
  if (who) e.push([L(`حسب ${who.name}`, `By ${who.name}`), { chart: { kind: 'bar', x: { p: who.id }, y: n ? { fn: 'sum', p: n.id } : all, sort: 'y_desc', labels: true } }])
  if (sel && st) e.push([L(`${sel.name} و${st.name}`, `${sel.name} and ${st.name}`), { chart: { kind: 'column', x: { p: sel.id }, y: all, split: { p: st.id } } }])
  return [a, c, e].filter((q) => q.length)
}
