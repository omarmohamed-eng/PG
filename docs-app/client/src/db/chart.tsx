// The chart view: turning the pages of a database into bars, lines, donuts and big numbers, and the settings for each.
import { useMemo, useState } from 'react'
import { ChartBar, ChartColumn, ChartLine, ChartPie, Download, Hash, Settings2, Table2, X } from 'lucide-react'
import type { AggFn, ChartCfg, Color, GroupBy, Prop, Row } from '../../../shared/types.ts'
import { aggregate, aggsFor, columnKind, groupName, groupRows, type Env, type Group } from '../../../shared/engine.ts'
import { addMonths, DAY, fmtDay, monthName, parseWall, wallDay } from '../../../shared/dates.ts'
import { showNumber } from '../../../shared/numbers.ts'
import { UNTITLED } from '../store.ts'
import { count, L, lang } from '../i18n.ts'
import { cx, Ib, Menu, MenuOf, menu, PIcon, pop, Seg, Sw, touch, useSize, type Anchor, type Item } from '../ui.tsx'
import { cname } from '../pickers.tsx'
import { HUE, Plot, PlotTable, REST, savePlot, SLOTS, type PlotP } from '../plot.tsx'
import { type Vw } from './core.tsx'
import { kindFor } from './filter.tsx'
import { ByFields, viewPop } from './settings.tsx'
import { aggName, aggShort, PropIcon } from './types.tsx'

/* ---------- from pages to numbers ---------- */
type Src = { rows: Row[]; props: Prop[]; env: Env }
export interface ChartD { plot: PlotP; cell: Row[][][]; cut: number; total: string; big: string }
const ADD = new Set<AggFn>(['count_all', 'count_values', 'count_empty', 'count_not_empty', 'sum', 'checked', 'unchecked'])
/** Empty days, weeks and months between two others still take their place. */
function fillDates(l: Group[], by: string | undefined, p: Prop, env: Env): Group[] {
  const k = by || '', pre = { week: 'w', month: 'm', quarter: 'q' }[k as 'week'] || '', real = l.filter((g) => g.key)
  if (!['day', 'week', 'month', 'quarter', 'year'].includes(k) || real.length < 2) return l
  const at = (s: string) => (k === 'year' ? Date.UTC(+s.slice(1), 0, 1) : parseWall(s.slice(pre.length))!), have = new Map(real.map((g) => [g.key, g]))
  const a = at(real[0].key), b = at(real[real.length - 1].key), out: Group[] = []
  for (let t = a, i = 0; t <= b && i < 400; i++) { const key = k === 'year' ? 'y' + new Date(t).getUTCFullYear() : pre + wallDay(t); out.push(have.get(key) || { key, rows: [], ...groupName(p, key, env) }); t = k === 'day' ? t + DAY : k === 'week' ? t + 7 * DAY : addMonths(t, k === 'month' ? 1 : k === 'quarter' ? 3 : 12) }
  return [...out, ...l.filter((g) => !g.key)]
}
/** Colours stay with what they stand for: a status keeps its own, everything else takes the next one in a fixed order. */
function paints(l: Group[], how: string | undefined, all: Group[]): string[] {
  if (how && how !== 'auto' && how !== 'theme') return l.map((_, i) => (l.length < 2 ? HUE[how] : `color-mix(in srgb, ${HUE[how]} ${Math.round(100 - (i * 62) / Math.max(1, l.length - 1))}%, var(--sheet))`))
  const own = l.filter((g) => g.key).map((g) => g.color || ''), named = how !== 'theme' && own.length > 0 && own.every(Boolean) && new Set(own.map((c) => (c === 'default' ? 'gray' : c))).size === own.length
  return l.map((g) => (g.key === '' || g.key === '…' ? REST : named ? HUE[g.color!] || REST : SLOTS[all.filter((q) => q.key).findIndex((q) => q.key === g.key) % SLOTS.length] || REST))
}
/** An amount written with Arabic letters keeps its order in a drawing on an English page. */
const whole = (s: string) => (/[\u0600-\u06ff]/.test(s) ? `\u2068${s}\u2069` : s)
export function chartData(x: Src, c: ChartCfg, name: string, h: number): ChartD | null {
  const { props, env } = x, yp = c.y?.p ? props.find((p) => p.id === c.y!.p) : undefined, fn: AggFn = yp ? c.y!.fn : 'count_all'
  const pct = fn.startsWith('percent'), num = (n: number) => (pct ? `${Math.round(n * 1000) / 10}%` : whole(showNumber(Math.round(n * 100) / 100, ADD.has(fn) && fn !== 'sum' ? 'commas' : yp?.num?.fmt && yp.num.fmt !== 'number' ? yp.num.fmt : 'commas', yp?.num?.dec, lang)))
  const val = (rs: Row[]) => (rs.length || ADD.has(fn) ? aggregate(rs, yp, fn, env).n : null)
  const big = aggregate(x.rows, yp, fn, env).text || '0'
  const xg = c.x || { p: 'title' }, xp = props.find((p) => p.id === xg.p)
  if (c.kind === 'number') return { plot: { kind: 'column', cats: [], series: [], v: [], h, fmt: num, name }, cell: [], cut: 0, total: big, big }
  if (!xp) return null
  let cats = groupRows(x.rows, { ...xg, sort: undefined }, props, env)
  const every = cats
  if (c.kind !== 'donut') cats = fillDates(cats, xg.by, xp, env)
  cats = cats.filter((g) => !xg.hidden?.includes(g.key))
  const sg = c.kind === 'donut' ? undefined : c.split, sp = sg && props.find((p) => p.id === sg.p)
  let split: (Group & { ids?: Set<string> })[] = sp ? groupRows(x.rows, { ...sg!, sort: undefined }, props, env).filter((g) => g.rows.length && !sg!.hidden?.includes(g.key)) : [{ key: '*', name: yp ? yp.name : L('الصفحات', 'Pages'), rows: x.rows }]
  const everyS = split
  if (split.length > 8) { const keep = new Set([...split].filter((g) => g.key).sort((a, b) => b.rows.length - a.rows.length).slice(0, 7).map((g) => g.key)), rest = split.filter((g) => !keep.has(g.key)); split = [...split.filter((g) => keep.has(g.key)), { key: '…', name: L('الباقي', 'Other'), rows: [...new Set(rest.flatMap((g) => g.rows))] }] }
  const sets = split.map((g) => new Set(g.rows.map((r) => r.id)))
  let rowsAt = split.map((_, k) => cats.map((g) => (sp ? g.rows.filter((r) => sets[k].has(r.id)) : g.rows)))
  let v = rowsAt.map((l) => l.map(val))
  const reorder = (o: number[]) => { cats = o.map((i) => cats[i]); rowsAt = rowsAt.map((l) => o.map((i) => l[i])); v = v.map((l) => o.map((i) => l[i])) }
  const tot = cats.map((_, i) => v.reduce((a, l) => a + (l[i] || 0), 0)), idx = cats.map((_, i) => i)
  // A split into parts leaves out what has no part; a time line keeps its empty months.
  if (c.omitZero ?? (c.kind === 'donut' || cats.length > 40)) reorder(idx.filter((i) => tot[i] !== 0))
  else if (cats.some((g) => g.key === '' && !g.rows.length)) reorder(idx.filter((i) => cats[i].key !== '' || cats[i].rows.length))
  if (c.sort === 'x_desc') reorder(cats.map((_, i) => i).reverse())
  if (c.sort === 'y_asc' || c.sort === 'y_desc') { const t = cats.map((_, i) => v.reduce((a, l) => a + (l[i] || 0), 0)); reorder(cats.map((_, i) => i).sort((a, b) => (c.sort === 'y_asc' ? t[a] - t[b] : t[b] - t[a]))) }
  if (c.cumulative && ADD.has(fn) && c.kind === 'line') v = v.map((l) => { let a = 0; return l.map((n) => (a += n || 0)) })
  let cut = 0
  if (c.kind === 'donut' && cats.length > 7) {
    // Thin slices cannot be told apart, so the small ones share one.
    const o = cats.map((_, i) => i).sort((a, b) => (v[0][b] || 0) - (v[0][a] || 0)), keep = new Set(o.slice(0, 6)), rest = cats.map((_, i) => i).filter((i) => !keep.has(i)), rows = [...new Set(rest.flatMap((i) => rowsAt[0][i]))], sum = ADD.has(fn) ? rest.reduce((a, i) => a + (v[0][i] || 0), 0) : val(rows)
    reorder(cats.map((_, i) => i).filter((i) => keep.has(i))); cats = [...cats, { key: '…', name: L(`الباقي (${rest.length})`, `Other (${rest.length})`), rows }]; rowsAt[0].push(rows); v[0].push(sum)
  } else if (cats.length > (c.kind === 'line' ? 400 : 100)) { cut = cats.length; reorder(cats.map((_, i) => i).slice(0, c.kind === 'line' ? 400 : 100)) }
  const cc = c.kind === 'donut' || (!sp && ['select', 'status', 'multi', 'checkbox'].includes(xp.type) && (!c.color || c.color === 'auto' || c.color === 'theme')) ? paints(cats, c.color, every) : null
  // One colour for every bar unless the bars stand for choices that already have their own.
  const one = c.kind !== 'donut' && cc && c.color !== 'theme' && cats.some((g, i) => g.key && cc[i] === REST && g.color !== 'gray' && g.color !== 'default')
  const sc = sp ? paints(split, c.color, everyS) : [c.color && HUE[c.color] ? HUE[c.color] : SLOTS[0]]
  const nm = (g: Group) => g.name || (g.key === '' ? L('فاضي', 'Empty') : UNTITLED())
  const near = { near: true }, brief = (k: string, i: number) => {
    const t = /^w?\d{4}-\d\d-\d\d$/.test(k) ? parseWall(k.replace('w', '')) : null
    if (t != null) return fmtDay(t, t, env.lang, near)
    // The year is written once, and again when it changes.
    if (k[0] === 'm') { const m = +k.slice(6, 8) - 1; return monthName(m, env.lang, true) + (i === 0 || m === 0 || cats[i - 1].key.slice(1, 5) !== k.slice(1, 5) ? ' ' + k.slice(1, 5) : '') }
  }
  return { plot: { kind: c.kind, cats: cats.map((g, i) => ({ key: g.key, name: nm(g), s: xp.type === 'date' || xg.by ? brief(g.key, i) : undefined, c: cc && !one ? cc[i] : undefined })), series: split.map((g, i) => ({ key: g.key, name: nm(g), c: sc[i] })), v, h, fmt: num, whole: fn.startsWith('count') || fn === 'checked' || fn === 'unchecked', stack: c.stack, smooth: c.smooth, area: c.area, labels: c.labels, legend: c.legend, grid: c.grid, goal: c.goal && Number.isFinite(c.goal.v) ? c.goal : undefined, name }, cell: rowsAt, cut, total: big, big }
}

/* ---------- the view ---------- */
export const CHART_H = { s: 210, m: 300, l: 400, xl: 540 }
export const chartOf = (x: Pick<Vw, 'cfg'>): ChartCfg => x.cfg.chart || { kind: 'column', x: { p: 'title' }, y: { fn: 'count_all' } }
export const yName = (c: ChartCfg, props: Prop[]) => { const p = props.find((q) => q.id === c.y?.p); return p ? `${aggName(c.y!.fn)} · ${p.name}` : L('عدد الصفحات', 'Number of pages') }
export function ChartV({ x, bare, h }: { x: Vw; bare?: boolean; h?: number }) {
  const [box, w] = useSize<HTMLDivElement>(), [table, setTable] = useState(false)
  const c = chartOf(x), name = x.v.name || c.caption || yName(c, x.props), H = h ?? CHART_H[c.height || 'm']
  const d = useMemo(() => chartData(x, c, name, H), [x.rows, x.d.db, JSON.stringify(c), x.env, name])
  const list = (at: Anchor, title: string, rows: Row[]) => rows.length && pop(at, (close) => <RowsPop x={x} title={title} rows={rows} close={close} />, { w: 300 })
  const pick: PlotP['pick'] = (at, i, k) => { if (!d) return; const l = k == null ? [...new Set(d.cell.flatMap((q) => q[i]))] : d.cell[k][i]; list(at as Anchor, d.plot.cats[i].name + (k != null && d.plot.series.length > 1 ? ` · ${d.plot.series[k].name}` : ''), l) }
  if (!d) return <div className="empty" ref={box}><ChartColumn size={30} /><h3>{L('اختار العمود اللي هيترسم', 'Choose a property to chart')}</h3>{x.mayView && <button className="btn main" onClick={(e) => viewPop(e.currentTarget, x, 'layout')}>{L('إعدادات الرسم', 'Chart settings')}</button>}</div>
  const plot = { ...d.plot, pick }
  return <div className={cx('chart', 'k-' + c.kind, bare && 'bare')} ref={box}>
    {c.kind === 'number' ? <button className="vnum" onClick={(e) => list(e.currentTarget, name, x.rows)}><b style={{ '--fit': `${(w || 300) / Math.max(3, d.big.length * 0.62)}px` } as any}><bdi>{d.big}</bdi></b><span dir="auto">{c.caption || yName(c, x.props)}</span></button>
      : !d.plot.cats.length ? <div className="empty small" style={{ minHeight: H * 0.7 }}><p><bdi>{L('مفيش بيانات تتعرض.', 'There is no data to show.')}</bdi></p></div> : table ? <PlotTable p={plot} /> : <Plot {...plot} />}
    {c.kind !== 'number' && <footer className="row"><span className="dim sp ell" dir="auto">{c.caption || (bare ? '' : yName(c, x.props))}{d.cut > 0 && ` (${L(`أول 100 من ${d.cut}`, `first 100 of ${d.cut}`)})`}</span>{!!d.plot.cats.length && <span className="vtools"><Ib className="s" on={table} tip={table ? L('اعرض الرسم', 'Show chart') : L('اعرض الأرقام في جدول', 'Show the numbers as a table')} onClick={() => setTable(!table)}><Table2 size={15} /></Ib>{!table && !touch && <Ib className="s" tip={L('نزّله صورة', 'Save as picture')} onClick={() => savePlot(box.current!, name, plot)}><Download size={15} /></Ib>}{x.mayView && !bare && <Ib className="s" tip={L('إعدادات الرسم', 'Chart settings')} onClick={(e: any) => viewPop(e.currentTarget, x, 'layout')}><Settings2 size={15} /></Ib>}</span>}</footer>}
  </div>
}
/** The pages behind one bar, slice or point. */
export function RowsPop({ x, title, rows, close }: { x: Pick<Vw, 'open'>; title: string; rows: Row[]; close: () => void }) {
  return <Menu close={close} search={rows.length > 8 ? true : undefined} top={<div className="mhead row"><b className="sp ell" dir="auto">{title}</b><span className="num">{count(rows.length, ['صفحة', 'صفحتين', 'صفحات', 'صفحة'], ['page', 'pages'])}</span></div>} items={rows.slice(0, 400).map((r): Item => ({ id: r.id, text: r.title || UNTITLED(), icon: <PIcon icon={r.icon} s={17} />, f: () => x.open(r.id, null) }))} />
}

/* ---------- settings ---------- */
const KINDS: [ChartCfg['kind'], any, string, string][] = [['column', ChartColumn, 'أعمدة', 'Vertical bar'], ['bar', ChartBar, 'شرايط', 'Horizontal bar'], ['line', ChartLine, 'خط', 'Line'], ['donut', ChartPie, 'دايرة', 'Donut'], ['number', Hash, 'رقم', 'Number']]
const Row1 = ({ t, children }: { t: string; children?: any }) => <div className="pl"><span>{t}</span><div>{children}</div></div>
export function ChartSets({ x }: { x: Vw }) {
  const c = chartOf(x), set = (p: Partial<ChartCfg>) => x.set({ chart: { ...c, ...p } }), [goal, setGoal] = useState(!!c.goal)
  const can = x.props.filter((p) => !['button', 'files', 'place'].includes(p.type)), P = (id?: string) => x.props.find((p) => p.id === id)
  const by = (p: Prop): GroupBy => ({ p: p.id, ...(kindFor(x, p) === 'date' ? { by: 'month' } : {}) })
  const pickP = (e: React.MouseEvent, now: string | undefined, f: (p: Prop | null) => void, none?: string) => menu(e.currentTarget, [...(none ? [{ text: none, icon: <X />, on: !now, f: () => f(null) } as Item, { sep: true } as Item] : []), ...can.map((p): Item => ({ id: p.id, text: p.name, icon: <PropIcon p={p} />, on: p.id === now, f: () => f(p) }))], { search: true, w: 240 })
  const Btn = ({ p, none, f }: { p?: Prop; none?: string; f: (e: React.MouseEvent) => void }) => <button className="btn sm ghost" onClick={f}>{p ? <><PropIcon p={p} s={15} /><span className="ell" dir="auto">{p.name}</span></> : <span className="mut">{none}</span>}</button>
  const yp = P(c.y?.p), xp = P(c.x?.p), sp = P(c.split?.p), Tog = ({ t, k }: { t: string; k: 'smooth' | 'area' | 'cumulative' }) => <Row1 t={t}><Sw on={!!c[k]} set={(on) => set({ [k]: on })} /></Row1>
  const pickY = (e: React.MouseEvent) => menu(e.currentTarget, [{ text: L('عدد الصفحات', 'Number of pages'), icon: <Hash />, on: !yp, f: () => set({ y: { fn: 'count_all' } }) }, { sep: true }, ...can.filter((p) => p.type !== 'title').map((p): Item => { const l = aggsFor(columnKind(p, x.rows.slice(0, 60))).filter((f) => !['none', 'count_all', 'earliest', 'latest', 'date_range', 'show_original', 'show_unique'].includes(f)); return { id: p.id, text: p.name, icon: <PropIcon p={p} />, on: yp?.id === p.id, hint: yp?.id === p.id ? aggShort(c.y!.fn) : undefined, sub: () => <MenuOf items={l.map((f): Item => ({ text: aggName(f), on: yp?.id === p.id && c.y!.fn === f, f: () => set({ y: { fn: f, p: p.id } }) }))} />, subW: 210 } })], { search: true, w: 250 })
  const num = c.kind === 'number'
  return <><div className="ckinds">{KINDS.map(([k, I, ar, en]) => <button key={k} className={cx(k === c.kind && 'on')} data-tip={L(ar, en)} aria-label={L(ar, en)} onClick={() => set({ kind: k })}><I size={19} strokeWidth={1.8} /></button>)}</div>
    {!num && <><Row1 t={c.kind === 'donut' ? L('القطع', 'Slices') : c.kind === 'bar' ? L('كل شريط', 'Each bar') : L('المحور الأفقي', 'X axis')}><Btn p={xp} none={L('اختار', 'Choose')} f={(e) => pickP(e, xp?.id, (p) => p && set({ x: by(p) }))} /></Row1>{c.x && <ByFields x={x} g={c.x} set={(g) => set({ x: g })} />}</>}
    <Row1 t={num ? L('الرقم', 'Number') : L('القيمة', 'Value')}><button className="btn sm ghost" onClick={pickY}>{yp ? <><PropIcon p={yp} s={15} /><span className="ell" dir="auto">{yp.name} · {aggShort(c.y!.fn)}</span></> : <><Hash size={15} />{L('عدد الصفحات', 'Number of pages')}</>}</button></Row1>
    {!num && c.kind !== 'donut' && <><Row1 t={L('قسّم بـ', 'Split by')}><Btn p={sp} none={L('من غير', 'None')} f={(e) => pickP(e, sp?.id, (p) => set({ split: p ? by(p) : undefined }), L('من غير', 'None'))} /></Row1>{sp && <ByFields x={x} g={c.split!} set={(g) => set({ split: g })} />}</>}
    {sp && (c.kind === 'column' || c.kind === 'bar') && <Row1 t={L('الأجزاء', 'Parts')}><select className="sel" value={c.stack || 'stack'} onChange={(e) => set({ stack: e.target.value as 'stack' })}><option value="stack">{L('فوق بعض', 'Stacked')}</option><option value="group">{L('جنب بعض', 'Side by side')}</option><option value="percent">{L('نسبة من 100%', 'Out of 100%')}</option></select></Row1>}
    {!num && <><Row1 t={L('الترتيب', 'Sort')}><select className="sel" value={c.sort || 'x_asc'} onChange={(e) => set({ sort: e.target.value as 'x_asc' })}><option value="x_asc">{L('ترتيب العمود', 'Property order')}</option><option value="x_desc">{L('معكوس', 'Reversed')}</option><option value="y_desc">{L('الأكبر الأول', 'Largest first')}</option><option value="y_asc">{L('الأصغر الأول', 'Smallest first')}</option></select></Row1>
      <Row1 t={L('الألوان', 'Colours')}><button className="btn sm ghost" onClick={(e) => menu(e.currentTarget, [{ text: L('تلقائي', 'Automatic'), on: !c.color || c.color === 'auto', f: () => set({ color: undefined }) }, { text: L('ألوان متعددة', 'Colourful'), on: c.color === 'theme', f: () => set({ color: 'theme' }) }, { sep: true }, ...(['orange', 'blue', 'green', 'yellow', 'pink', 'purple', 'red', 'brown', 'gray'] as Color[]).map((k): Item => ({ text: cname(k), icon: <span className="csq" style={{ background: HUE[k] }} />, on: c.color === k, f: () => set({ color: k }) }))], { w: 200 })}>{c.color && HUE[c.color] ? <><span className="csq" style={{ background: HUE[c.color], width: 15, height: 15 }} />{cname(c.color)}</> : c.color === 'theme' ? L('ألوان متعددة', 'Colourful') : L('تلقائي', 'Automatic')}</button></Row1>
      {c.kind === 'line' && <><Tog t={L('خط ناعم', 'Smooth line')} k="smooth" /><Tog t={L('لوّن تحت الخط', 'Fill below the line')} k="area" /><Tog t={L('مجموع تراكمي', 'Cumulative')} k="cumulative" /></>}
      <Row1 t={c.kind === 'donut' ? L('الإجمالي في النص', 'Total in the centre') : L('الأرقام على الرسم', 'Data labels')}><Sw on={c.kind === 'donut' ? c.labels !== false : !!c.labels} set={(on) => set({ labels: on })} /></Row1>
      {(sp || c.kind === 'donut') && <Row1 t={L('مفتاح الألوان', 'Legend')}><Sw on={c.legend !== false} set={(on) => set({ legend: on })} /></Row1>}
      <Row1 t={L('سيب القيم الصفر', 'Show zero values')}><Sw on={!(c.omitZero ?? c.kind === 'donut')} set={(on) => set({ omitZero: !on })} /></Row1>
      {c.kind !== 'donut' && <><Row1 t={L('خطوط الخلفية', 'Grid lines')}><select className="sel" value={c.grid || (c.kind === 'bar' ? 'x' : 'y')} onChange={(e) => set({ grid: e.target.value as 'y' })}><option value="none">{L('من غير', 'None')}</option><option value="y">{L('أفقية', 'Horizontal')}</option><option value="x">{L('رأسية', 'Vertical')}</option><option value="both">{L('الاتنين', 'Both')}</option></select></Row1>
        <Row1 t={L('خط هدف', 'Goal line')}><Sw on={goal} set={(on) => { setGoal(on); if (!on) set({ goal: undefined }) }} /></Row1>
        {goal && <div className="row"><input className="inp sm" type="number" placeholder={L('الرقم', 'Number')} defaultValue={c.goal?.v ?? ''} onChange={(e) => set({ goal: e.target.value === '' ? undefined : { ...c.goal, v: +e.target.value } })} /><input className="inp sm" dir="auto" placeholder={L('الاسم', 'Name')} defaultValue={c.goal?.name || ''} onChange={(e) => c.goal && set({ goal: { ...c.goal, name: e.target.value } })} /></div>}</>}
      <Row1 t={L('الارتفاع', 'Height')}><Seg value={c.height || 'm'} set={(height) => set({ height })} list={[['s', 'S'], ['m', 'M'], ['l', 'L'], ['xl', 'XL']]} /></Row1></>}
    <input className="inp sm" dir="auto" defaultValue={c.caption || ''} placeholder={L('جملة تحت الرسم', 'Caption')} onBlur={(e) => set({ caption: e.target.value.trim() || undefined })} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur() }} /></>
}
