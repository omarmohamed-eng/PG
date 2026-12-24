// Everything about a view in one small window: layout, columns, filter, sort, groups, colours, and the database's own settings.
import { useState, type ReactNode } from 'react'
import { ArrowDownUp, ArrowLeft, ArrowRight, CalendarDays, ChartColumn, Copy, Eye, EyeOff, FileSpreadsheet, GalleryVerticalEnd, GanttChart, GitBranch, GripVertical, Kanban, Layers, LayoutDashboard, LayoutGrid, Link2, List, ListFilter, ListTree, Lock, MapPinned, MoreHorizontal, Newspaper, Paintbrush, Plus, RefreshCw, Rows3, ShieldCheck, SquarePen, Table2, Trash2, Unlock, X, Zap } from 'lucide-react'
import { COLORS, LEVELS, type Color, type GroupBy, type Level, type Prop, type Row, type View, type ViewType } from '../../../shared/types.ts'
import { cellText, CONDS, groupRows, type Kind } from '../../../shared/engine.ts'
import { call } from '../api.ts'
import { S, toast, tryIt, UNTITLED, useT } from '../store.ts'
import { count, L, lang } from '../i18n.ts'
import { copyLink } from '../actions.tsx'
import { ask, cx, drag, Fwd, Ib, menu, PIcon, pop, Seg, Sw, type Anchor, type Item } from '../ui.tsx'
import { cname, pickIcon } from '../pickers.tsx'
import { addView, dropView, feature, makeView, orderProps, pickRows, putView, setDb, toggleShown, type Vw } from './core.tsx'
import { addSort, advPop, condName, filterMenu, firstCond, kindFor, LeafValue, pickProp, sortPop } from './filter.tsx'
import { GroupName } from './groups.tsx'
import { editProp, newProp } from './propmenu.tsx'
import { PropIcon, typeName } from './types.tsx'
import { look } from '../look.ts'
import { levelName } from '../spaces.tsx'

export const VIEWS: [ViewType, any, string, string, string, string][] = [
  ['table', Table2, 'جدول', 'Table', 'صفوف وأعمدة', 'Rows and columns'], ['board', Kanban, 'لوحة', 'Board', 'أعمدة وتسحب الكروت بينها', 'Drag cards between columns'], ['timeline', GanttChart, 'خط زمني', 'Timeline', 'المدد والاعتماد بين المهام', 'Durations and dependencies'], ['calendar', CalendarDays, 'تقويم', 'Calendar', 'كل حاجة في يومها', 'Everything on its day'], ['list', List, 'قايمة', 'List', 'بسيطة ومن غير زحمة', 'Simple and clean'], ['gallery', LayoutGrid, 'معرض', 'Gallery', 'كروت بالصور', 'Cards with pictures'],
  ['chart', ChartColumn, 'رسم بياني', 'Chart', 'أعمدة وخطوط ودواير وأرقام', 'Bars, lines, donuts and numbers'], ['dashboard', LayoutDashboard, 'لوحة مؤشرات', 'Dashboard', 'كذا رسم وجدول في شاشة', 'Several charts and tables together'], ['feed', Newspaper, 'آخر الأخبار', 'Feed', 'محتوى الصفحات ورا بعض', 'Page contents one after another'], ['map', MapPinned, 'خريطة', 'Map', 'الأماكن على الخريطة', 'Places on a map'], ['form', SquarePen, 'فورم', 'Form', 'ناس تملاه ويتسجل هنا', 'People fill it in, answers land here'],
]
export const viewMeta = (t: ViewType) => VIEWS.find((v) => v[0] === t)!
export const ViewIcon = ({ v, s = 16 }: { v: Pick<View, 'type' | 'icon'>; s?: number }) => { if (v.icon) return <PIcon icon={v.icon} s={s} />; const I = viewMeta(v.type)[1]; return <I size={s} strokeWidth={1.8} /> }
export const viewName = (v: Pick<View, 'type' | 'name'>) => v.name || L(viewMeta(v.type)[2], viewMeta(v.type)[3])

/** What a settings window needs to keep itself current while it is open. */
type Src = { db: string; owner: string; page: string; inline: boolean; vid: string; mayPage?: boolean; add?: any }
export const srcOf = (x: Vw): Src => ({ db: x.db, owner: x.owner, page: x.page, inline: x.inline, vid: x.v.id, mayPage: x.mayView })
export function useSrc(s: Src): Vw | null {
  useT('db:' + s.db); useT('views:' + s.owner)
  const d = S.dbs.get(s.db), v = S.views.get(s.owner)?.find((q) => q.id === s.vid)
  if (!d || !v) return null
  const x = makeView({ d, v, owner: s.owner, page: s.page, inline: s.inline, mayPage: s.mayPage }) as Vw
  x.rows = pickRows(x); x.all = d.rows.size
  return x
}
type Tab = 'root' | 'layout' | 'props' | 'group' | 'sub' | 'colors' | 'data' | 'access' | 'subitems' | 'deps'
export const viewPop = (a: Anchor, x: Vw, tab: Tab = 'root') => pop(a, (close) => <ViewSets src={srcOf(x)} start={tab} close={close} />, { w: 316, side: 'bottom-end', id: 'vset:' + x.v.id })

const Line = ({ icon, t, v, go, on, danger }: { icon?: ReactNode; t: string; v?: ReactNode; go?: (e: React.MouseEvent<HTMLElement>) => void; on?: boolean; danger?: boolean }) => <button className={cx('mi vl1', danger && 'danger')} onClick={go}>{icon && <span className="mic">{icon}</span>}<span className="mtx"><span>{t}</span></span>{v !== undefined && <span className="mut ell vl1-v">{v}</span>}{on !== undefined ? <span className={cx('sw', on && 'on')}><i /></span> : go && !danger && <span className="marr"><Fwd size={15} /></span>}</button>
const Row = ({ t, children }: { t: ReactNode; children?: ReactNode }) => <div className="pl"><span>{t}</span><div>{children}</div></div>
const Pick = ({ now, set, list }: { now: string; set: (v: string) => void; list: [string, string][] }) => <select className="sel" value={now} onChange={(e) => set(e.target.value)}>{list.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>

function ViewSets({ src, start, close }: { src: Src; start: Tab; close: () => void }) {
  const [tab, setTab] = useState<Tab>(start)
  const x = useSrc(src)
  if (!x) return null
  const { cfg, v } = x, by = (g?: GroupBy) => x.props.find((p) => p.id === g?.p)?.name
  const Back = lang === 'ar' ? ArrowRight : ArrowLeft
  const head = (t: string) => <header className="vs-h">{tab !== 'root' && <Ib className="s" tip={L('رجوع', 'Back')} onClick={() => setTab(['access', 'subitems', 'deps'].includes(tab) ? 'data' : 'root')}><Back size={16} /></Ib>}<b>{t}</b><span className="sp" /><Ib className="s" tip={L('إغلاق', 'Close')} onClick={close}><X size={16} /></Ib></header>
  const s = x.d.db.settings, data = x.mayDb || (x.full && s.locked)
  if (tab === 'layout') return <div className="vset">{head(L('الشكل', 'Layout'))}<Layout x={x} /></div>
  if (tab === 'props') return <div className="vset">{head(L('الأعمدة الظاهرة', 'Property visibility'))}<PropsList x={x} /></div>
  if (tab === 'group' || tab === 'sub') return <div className="vset">{head(tab === 'group' ? L('التجميع', 'Group') : L('تجميع فرعي', 'Sub-group'))}<GroupSets x={x} k={tab} /></div>
  if (tab === 'colors') return <div className="vset">{head(L('تلوين بشروط', 'Conditional colour'))}<Colours x={x} /></div>
  if (tab === 'access') return <div className="vset">{head(L('وصول على مستوى الصف', 'Row-level access'))}<RowAccess x={x} /></div>
  if (tab === 'subitems') return <div className="vset">{head(L('المهام الفرعية', 'Sub-items'))}<SubSets x={x} /></div>
  if (tab === 'deps') return <div className="vset">{head(L('الاعتماد بين المهام', 'Dependencies'))}<DepSets x={x} /></div>
  if (tab === 'data') return <div className="vset">{head(L('إعدادات الجدول', 'Database settings'))}<div className="menu">
    <Line icon={<Rows3 />} t={L('الأعمدة', 'Properties')} v={x.props.length} go={(e) => propsPop(e.currentTarget, x)} />
    {data && !s.locked && <><Line icon={<ListTree />} t={L('المهام الفرعية', 'Sub-items')} v={s.sub ? L('شغالة', 'On') : L('مقفولة', 'Off')} go={() => setTab('subitems')} />
      <Line icon={<GitBranch />} t={L('الاعتماد بين المهام', 'Dependencies')} v={s.dep ? L('شغال', 'On') : L('مقفول', 'Off')} go={() => setTab('deps')} />
      <Line icon={<Zap />} t={L('الأتمتة', 'Automations')} go={() => { close(); import('./auto.tsx').then((m) => m.autoWin(x.db)) }} />
      {x.full && <Line icon={<ShieldCheck />} t={L('وصول على مستوى الصف', 'Row-level access')} v={s.rowAccess?.length ? L('شغال', 'On') : L('مقفول', 'Off')} go={() => setTab('access')} />}
      {x.full && s.sync && <Line icon={<RefreshCw />} t={L('المزامنة', 'Sync')} v={s.sync.kind} go={() => { close(); import('../import.tsx').then((m) => (m as any).syncWin?.(x.db)) }} />}</>}
    {data && <Line icon={s.locked ? <Lock /> : <Unlock />} t={L('اقفل العروض والأعمدة', 'Lock views and properties')} on={!!s.locked} go={() => { setDb(x.db, { locked: s.locked ? null : true }) }} />}
    <Line icon={<FileSpreadsheet />} t={L('نزّله CSV', 'Export as CSV')} go={() => { close(); csv(x) }} />
    {data && !s.locked && <Line icon={<Plus />} t={L('ضيف صفوف من ملف', 'Merge with CSV')} go={() => { close(); import('../import.tsx').then((m) => (m as any).csvInto?.(x.db)) }} />}
  </div></div>
  const nShown = x.shown.length, nf = (cfg.quick?.length || 0) + (cfg.filter?.items?.length || 0), isChart = ['chart', 'form', 'dashboard'].includes(v.type)
  return <div className="vset">{head(L('إعدادات العرض', 'View settings'))}
    <div className="phd"><div className="row"><button className="ib line" disabled={!x.mayView} aria-label={L('أيقونة العرض', 'View icon')} onClick={(e) => pickIcon(e.currentTarget, (icon) => { tryIt(call('view.set', { id: v.id, icon })).then((n) => n && putView(n)) })}><ViewIcon v={v} s={17} /></button><input className="inp sm" dir="auto" disabled={!x.mayView} defaultValue={v.name} placeholder={viewName({ type: v.type, name: '' })} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); if (e.key !== 'Escape') e.stopPropagation() }} onBlur={(e) => { if (e.target.value !== v.name) tryIt(call('view.set', { id: v.id, name: e.target.value })).then((n) => n && putView(n)) }} /></div></div>
    <div className="menu">
      {x.mayView && <Line icon={<LayoutGrid />} t={L('الشكل', 'Layout')} v={L(viewMeta(v.type)[2], viewMeta(v.type)[3])} go={() => setTab('layout')} />}
      {!isChart && <Line icon={<Eye />} t={L('الأعمدة الظاهرة', 'Property visibility')} v={nShown} go={() => setTab('props')} />}
      {v.type !== 'form' && v.type !== 'dashboard' && <Line icon={<ListFilter />} t={L('الفلتر', 'Filter')} v={nf || L('مفيش', 'None')} go={(e) => (cfg.filter?.items?.length ? advPop : filterMenu)(e.currentTarget, x)} />}
      {!isChart && <Line icon={<ArrowDownUp />} t={L('الترتيب', 'Sort')} v={cfg.sorts?.length ? cfg.sorts.map((q) => x.props.find((p) => p.id === q.p)?.name).filter(Boolean).join(lang === 'ar' ? '، ' : ', ') : L('مفيش', 'None')} go={(e) => (cfg.sorts?.length ? sortPop(e.currentTarget, x) : pickProp(e.currentTarget, x, (p) => addSort(x, p.id, 'asc')))} />}
      {x.mayView && ['table', 'board', 'list', 'gallery', 'timeline'].includes(v.type) && <Line icon={<Layers />} t={L('التجميع', 'Group')} v={by(cfg.group) || L('مفيش', 'None')} go={() => setTab('group')} />}
      {x.mayView && v.type === 'board' && <Line icon={<GalleryVerticalEnd />} t={L('تجميع فرعي', 'Sub-group')} v={by(cfg.sub) || L('مفيش', 'None')} go={() => setTab('sub')} />}
      {x.mayView && !isChart && v.type !== 'map' && <Line icon={<Paintbrush />} t={L('تلوين بشروط', 'Conditional colour')} v={cfg.colors?.length || L('مفيش', 'None')} go={() => setTab('colors')} />}
      <Line icon={<Link2 />} t={L('انسخ لينك العرض', 'Copy link to view')} go={() => { copyLink(x.owner === x.db ? x.db : x.page, x.owner === x.db ? { view: v.id } : { block: x.owner }); close() }} />
      <div className="msep" />
      <Line icon={<Table2 />} t={L('إعدادات الجدول', 'Database settings')} v={x.title || UNTITLED()} go={() => setTab('data')} />
      {x.mayView && <><div className="msep" /><Line icon={<Copy />} t={L('كرر العرض', 'Duplicate view')} go={async () => { close(); const n = await tryIt(call('view.dup', { id: v.id })); if (n) { putView(n); pickView.f?.(x.owner, n.id) } }} />
        <Line icon={<Trash2 />} t={L('امسح العرض', 'Delete view')} danger go={() => { close(); dropView(v) }} /></>}
    </div></div>
}
/** Set by the bar, so that a new view opens once it is made. */
export const pickView: { f: null | ((owner: string, id: string) => void) } = { f: null }

/* ---------- layout ---------- */
export function setType(x: Vw, t: ViewType) { if (t !== x.v.type) tryIt(call('view.set', { id: x.v.id, type: t })).then((n) => n && putView(n)) }
export const Kinds = ({ now, set, skip = [] }: { now?: ViewType; set: (t: ViewType) => void; skip?: ViewType[] }) => <div className="kinds">{VIEWS.filter((v) => !skip.includes(v[0])).map(([t, I, ar, en]) => <button key={t} className={cx(t === now && 'on')} onClick={() => set(t)}><I size={20} strokeWidth={1.7} />{L(ar, en)}</button>)}</div>
function Layout({ x }: { x: Vw }) {
  const { cfg, v } = x, t = v.type, wrap = cfg.wrap === true
  const of = (...k: string[]): [string, string][] => x.props.filter((p) => k.includes(p.type) || (['formula', 'rollup'].includes(p.type) && k.includes(kindFor(x, p)))).map((p) => [p.id, p.name])
  const tog = (label: string, on: boolean, f: (v: boolean) => void) => <Row t={label}><Sw on={on} set={f} /></Row>
  const card = ['board', 'gallery'].includes(t), c = cfg.cover || { from: 'none' as const }
  const files = x.props.filter((p) => p.type === 'files')
  return <div className="vs-b"><Kinds now={t} set={(k) => setType(x, k)} />
    {['calendar', 'timeline'].includes(t) && <Row t={t === 'calendar' ? L('اعرض بتاريخ', 'Show calendar by') : L('بداية المدة', 'Show timeline by')}><Pick now={cfg.dateProp || ''} set={(p) => x.set({ dateProp: p })} list={of('date', 'created_time', 'edited_time')} /></Row>}
    {t === 'timeline' && <Row t={L('نهاية المدة', 'End date from')}><Pick now={cfg.endProp || ''} set={(p) => x.set({ endProp: p || undefined })} list={[['', L('نفس العمود', 'Same property')], ...of('date').filter((q) => q[0] !== cfg.dateProp)]} /></Row>}
    {t === 'timeline' && tog(L('الجدول جنب الخط الزمني', 'Show table'), cfg.tlTable !== false, (on) => x.set({ tlTable: on }))}
    {t === 'timeline' && !!x.d.db.settings.dep && tog(L('أسهم الاعتماد', 'Dependency arrows'), cfg.arrows !== 'off', (on) => x.set({ arrows: on ? undefined : 'off' }))}
    {t === 'calendar' && <Row t={L('العرض', 'Show as')}><Seg value={cfg.calMode || 'month'} set={(m) => x.set({ calMode: m })} list={[['month', L('شهر', 'Month')], ['week', L('أسبوع', 'Week')], ['day', L('يوم', 'Day')]]} /></Row>}
    {t === 'calendar' && tog(L('الجمعة والسبت', 'Show weekends'), cfg.weekends !== false, (on) => x.set({ weekends: on }))}
    {t === 'map' && <Row t={L('المكان من', 'Map by')}><Pick now={cfg.place || ''} set={(p) => x.set({ place: p })} list={of('place')} /></Row>}
    {card && <><Row t={L('صورة الكارت', 'Card preview')}><Pick now={c.from === 'prop' ? 'p:' + c.p : c.from} set={(k) => x.set({ cover: k.startsWith('p:') ? { ...c, from: 'prop', p: k.slice(2) } : { ...c, from: k as 'cover', p: undefined } })} list={[['none', L('من غير', 'None')], ['cover', L('غلاف الصفحة', 'Page cover')], ['content', L('أول صورة في الصفحة', 'Page content')], ...files.map((p): [string, string] => ['p:' + p.id, p.name])]} /></Row>
      <Row t={L('حجم الكارت', 'Card size')}><Seg value={c.size || 'm'} set={(s) => x.set({ cover: { ...c, size: s } })} list={[['s', L('صغير', 'S')], ['m', L('وسط', 'M')], ['l', L('كبير', 'L')]]} /></Row>
      {c.from !== 'none' && tog(L('اعرض الصورة كاملة', 'Fit image'), !!c.fit, (on) => x.set({ cover: { ...c, fit: on } }))}</>}
    {t === 'board' && tog(L('لوّن الأعمدة', 'Colour columns'), cfg.colorCols ?? look.v === 'classic', (on) => x.set({ colorCols: on }))}
    {['table', 'board', 'gallery', 'list', 'timeline'].includes(t) && tog(t === 'table' ? L('لف الكلام في كل الأعمدة', 'Wrap all content') : L('لف كل القيم', 'Wrap all content'), wrap, (on) => x.set({ wrap: on }))}
    {t === 'table' && tog(L('خطوط بين الأعمدة', 'Vertical lines'), cfg.lines !== false, (on) => x.set({ lines: on }))}
    {x.inline && tog(L('اسم الجدول فوق العرض', 'Show database title'), cfg.showTitle !== false, (on) => x.set({ showTitle: on }))}
    {!['chart', 'form', 'dashboard'].includes(t) && <Row t={L('الصفحات تفتح', 'Open pages in')}><Pick now={cfg.openIn || (['gallery', 'calendar', 'feed'].includes(t) ? 'center' : 'side')} set={(m) => x.set({ openIn: m as 'side' })} list={[['side', L('جنب الجدول', 'Side peek')], ['center', L('في النص', 'Centre peek')], ['full', L('صفحة كاملة', 'Full page')]]} /></Row>}
    {['table', 'board', 'list', 'gallery', 'feed'].includes(t) && <Row t={L('عدد الصفوف في الأول', 'Load limit')}><Pick now={String(cfg.limit || 50)} set={(n) => x.set({ limit: +n })} list={['10', '25', '50', '100', '200'].map((n) => [n, n])} /></Row>}
  </div>
}

/* ---------- which columns show ---------- */
/** Follows a dragged line in a short list and says where it was dropped. */
export function dragLine(e: React.PointerEvent, sel: string, done: (from: string, to: string, after: boolean) => void) {
  const el = (e.currentTarget as Element).closest(sel) as HTMLElement, box = el.parentElement!, key = el.dataset.k!
  let to = '', after = false
  const clear = () => box.querySelectorAll('.dt,.dbm').forEach((q) => q.classList.remove('dt', 'dbm'))
  e.stopPropagation()
  drag(e, (_x, _y, ev) => { clear(); to = ''; const q = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(sel) as HTMLElement | null; if (!q || q.parentElement !== box || q === el) return; const b = q.getBoundingClientRect(); after = ev.clientY > b.top + b.height / 2; to = q.dataset.k!; q.classList.add(after ? 'dbm' : 'dt') }, (ok) => { clear(); if (ok && to) done(key, to, after) })
}
const moved = (l: string[], k: string, to: string, after: boolean) => { const o = l.filter((q) => q !== k); o.splice(o.indexOf(to) + (after ? 1 : 0), 0, k); return o }
function PropsList({ x }: { x: Vw }) {
  const [q, setQ] = useState('')
  const all = orderProps(x.props, x.cfg.order).filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase())), on = new Set(x.shown.map((p) => p.id)), table = x.v.type === 'table'
  const line = (p: Prop) => <div key={p.id} className="mi pvis" data-k={p.id}>{x.mayView && !q && <span className="gr" onPointerDown={(e) => dragLine(e, '.pvis', (f, t, a) => x.set({ order: moved(orderProps(x.props, x.cfg.order).map((z) => z.id), f, t, a) }))}><GripVertical size={14} /></span>}<span className="mic"><PropIcon p={p} /></span><span className="mtx"><span dir="auto">{p.name}</span></span>{p.type === 'title' ? null : <Ib className="s" tip={on.has(p.id) ? L('اخفيه', 'Hide') : L('اظهره', 'Show')} onClick={() => toggleShown(x, p.id, !on.has(p.id))}>{on.has(p.id) ? <Eye size={16} /> : <EyeOff size={16} />}</Ib>}{x.mayDb && p.type !== 'title' && <Ib className="s" tip={L('إعدادات العمود', 'Edit property')} onClick={(e: any) => editProp(e.currentTarget, x, p.id)}><MoreHorizontal size={15} /></Ib>}</div>
  const a = all.filter((p) => on.has(p.id) || p.type === 'title'), b = all.filter((p) => !on.has(p.id) && p.type !== 'title')
  const set = (show: boolean) => x.set(table ? { hidden: show ? [] : x.props.filter((p) => p.type !== 'title').map((p) => p.id), shown: undefined } : { shown: show ? x.props.map((p) => p.id) : [] })
  return <div className="menu"><div className="msearch"><ListFilter size={15} /><input value={q} dir="auto" placeholder={L('ابحث عن عمود', 'Search properties')} onChange={(e) => setQ(e.target.value)} /></div><div className="mlist">
    <div className="mhead row"><span className="sp">{L('ظاهرة', 'Shown')}</span>{a.length > 1 && <button className="lnk" onClick={() => set(false)}>{L('اخفي الكل', 'Hide all')}</button>}</div>{a.map(line)}
    {!!b.length && <><div className="mhead row"><span className="sp">{L('مخفية', 'Hidden')}</span><button className="lnk" onClick={() => set(true)}>{L('اظهر الكل', 'Show all')}</button></div>{b.map(line)}</>}
    {x.mayDb && <><div className="msep" /><button className="mi" onClick={(e) => newProp(e.currentTarget, x)}><span className="mic"><Plus /></span><span className="mtx"><span>{L('عمود جديد', 'New property')}</span></span></button></>}</div></div>
}
/** The full list of the database's columns, with their order for every view. */
export const propsPop = (a: Anchor, x: Vw) => pop(a, () => <AllProps src={srcOf(x)} />, { w: 280 })
function AllProps({ src }: { src: Src }) {
  const x = useSrc(src)
  if (!x) return null
  return <div className="menu"><div className="mlist">{x.props.map((p) => <div key={p.id} className="mi pvis" data-k={p.id} onClick={(e) => x.mayDb && editProp(e.currentTarget, x, p.id)}>{x.mayDb && <span className="gr" onPointerDown={(e) => dragLine(e, '.pvis', (f, t, a) => { tryIt(call('prop.order', { db: x.db, ids: moved(x.props.map((z) => z.id), f, t, a) })) })}><GripVertical size={14} /></span>}<span className="mic"><PropIcon p={p} /></span><span className="mtx"><span dir="auto">{p.name}</span></span><small className="dim">{typeName(p.type)}</small></div>)}
    {x.mayDb && <><div className="msep" /><button className="mi" onClick={(e) => newProp(e.currentTarget, x)}><span className="mic"><Plus /></span><span className="mtx"><span>{L('عمود جديد', 'New property')}</span></span></button></>}</div></div>
}

/* ---------- groups ---------- */
export const byList = (k: Kind): [string, string][] => k === 'date' ? [['relative', L('بالقرب من النهارده', 'Relative')], ['day', L('يوم', 'Day')], ['week', L('أسبوع', 'Week')], ['month', L('شهر', 'Month')], ['quarter', L('ربع سنة', 'Quarter')], ['year', L('سنة', 'Year')]] : k === 'text' ? [['exact', L('نفس النص', 'Exact')], ['alpha', L('أول حرف', 'Alphabetical')]] : k === 'status' ? [['option', L('كل حالة', 'Option')], ['group', L('المجموعة (لسه، شغالة، خلصت)', 'Group')]] : []
export function ByFields({ x, g, set }: { x: Pick<Vw, 'props' | 'd'>; g: GroupBy; set: (g: GroupBy) => void }) {
  const p = x.props.find((q) => q.id === g.p)
  if (!p) return null
  const k = kindFor(x, p), l = byList(k), r = g.range
  return <>{!!l.length && <Row t={k === 'date' ? L('كل', 'Date by') : k === 'text' ? L('حسب', 'Text by') : L('حسب', 'Group by')}><Pick now={g.by || l[0][0]} set={(by) => set({ ...g, by: by as 'day' })} list={l} /></Row>}
    {k === 'number' && <><Row t={L('نطاقات أرقام', 'Number ranges')}><Sw on={!!r} set={(on) => { const ns = [...x.d.rows.values()].map((q) => q.props[p.id]).filter((n): n is number => typeof n === 'number'); const lo = Math.floor(Math.min(0, ...ns)), hi = Math.ceil(Math.max(100, ...ns)); set({ ...g, range: on ? { from: lo, to: hi, step: Math.max(1, Math.round((hi - lo) / 5)) } : undefined }) }} /></Row>
      {r && <Row t={L('من، لحد، كل', 'From, to, by')}><div className="row">{(['from', 'to', 'step'] as const).map((f) => <input key={f} className="inp sm" type="number" style={{ width: 66 }} value={r[f]} onChange={(e) => { const n = +e.target.value; if (f !== 'step' || n > 0) set({ ...g, range: { ...r, [f]: n } }) }} />)}</div></Row>}</>}</>
}
function GroupSets({ x, k }: { x: Vw; k: 'group' | 'sub' }) {
  const g = x.cfg[k], p = x.props.find((q) => q.id === g?.p), set = (n: GroupBy | undefined) => x.set({ [k]: n }), must = k === 'group' && x.v.type === 'board'
  const list = x.props.filter((q) => !['button', 'files', 'place', ...(k === 'sub' ? ['title'] : [])].includes(q.type))
  if (!g || !p) return <div className="menu"><div className="mlist">{list.map((q) => <button key={q.id} className="mi" onClick={() => set({ p: q.id, ...(kindFor(x, q) === 'date' ? { by: 'month' } : {}) })}><span className="mic"><PropIcon p={q} /></span><span className="mtx"><span dir="auto">{q.name}</span></span></button>)}</div></div>
  const all = groupRows(x.rows, { ...g, hideEmpty: false }, x.props, x.env), hid = new Set(g.hidden || []), kind = kindFor(x, p)
  const flip = (key: string) => set({ ...g, hidden: hid.has(key) ? g.hidden!.filter((q) => q !== key) : [...(g.hidden || []), key] })
  return <div className="vs-b"><Row t={L('جمّع بـ', 'Group by')}><button className="btn sm ghost" onClick={(e) => menu(e.currentTarget, [...(!must ? [{ text: L('من غير تجميع', 'None'), icon: <X />, f: () => set(undefined) } as Item, { sep: true } as Item] : []), ...list.map((q): Item => ({ id: q.id, text: q.name, icon: <PropIcon p={q} />, on: q.id === p.id, f: () => set({ p: q.id, ...(kindFor(x, q) === 'date' ? { by: 'month' } : {}) }) }))], { search: true, w: 240 })}><PropIcon p={p} s={15} /><span className="ell">{p.name}</span></button></Row>
    <ByFields x={x} g={g} set={set} />
    <Row t={L('الترتيب', 'Sort')}><Pick now={g.sort || 'manual'} set={(v) => set({ ...g, sort: v as 'asc' })} list={[...(['select', 'multi', 'status', 'person', 'relation', 'text'].includes(kind) ? [['manual', L('بإيدك', 'Manual')] as [string, string]] : []), ['asc', kind === 'date' ? L('الأقدم الأول', 'Oldest first') : L('تصاعدي', 'Ascending')], ['desc', kind === 'date' ? L('الأجدد الأول', 'Newest first') : L('تنازلي', 'Descending')], ['count', L('الأكتر صفحات', 'Most pages')]]} /></Row>
    <Row t={L('اخفي المجموعات الفاضية', 'Hide empty groups')}><Sw on={!!g.hideEmpty} set={(on) => set({ ...g, hideEmpty: on })} /></Row>
    <div className="menu"><div className="mhead row"><span className="sp">{L('المجموعات', 'Groups')}</span><button className="lnk" onClick={() => set({ ...g, hidden: hid.size ? [] : all.map((q) => q.key) })}>{hid.size ? L('اظهر الكل', 'Show all') : L('اخفي الكل', 'Hide all')}</button></div><div className="mlist">{all.map((q) => <div key={q.key} className="mi pvis" data-k={q.key}>{(g.sort || 'manual') === 'manual' && <span className="gr" onPointerDown={(e) => dragLine(e, '.pvis', (f, t, a) => set({ ...g, sort: 'manual', order: moved(all.map((z) => z.key), f, t, a) }))}><GripVertical size={14} /></span>}<span className="mtx"><span><GroupName g={q} tag /></span></span><small className="dim num">{q.rows.length}</small><Ib className="s" tip={hid.has(q.key) ? L('اظهرها', 'Show') : L('اخفيها', 'Hide')} onClick={() => flip(q.key)}>{hid.has(q.key) ? <EyeOff size={16} /> : <Eye size={16} />}</Ib></div>)}</div></div>
    {!must && <button className="btn sm ghost red" onClick={() => set(undefined)}><Trash2 size={14} />{L('شيل التجميع', 'Remove grouping')}</button>}</div>
}

/* ---------- colours by rule ---------- */
function Colours({ x }: { x: Vw }) {
  const l = x.cfg.colors || [], put = (i: number, o: any) => x.set({ colors: l.map((q, k) => (k === i ? { ...q, ...o } : q)) })
  return <div className="vs-b"><p className="note mut">{L('لوّن الصف أو الخلية لما قيمة معينة تتحقق. أول قاعدة تنطبق هي اللي بتشتغل.', 'Colour a row or a cell when a value matches. The first rule that fits wins.')}</p>
    {l.map((c, i) => { const p = x.props.find((q) => q.id === c.f.p); if (!p) return null; const k = kindFor(x, p); return <div key={i} className="crule c-" data-c={c.color}><div className="row"><button className="btn sm line sp" onClick={(e) => pickProp(e.currentTarget, x, (n) => put(i, { f: { p: n.id, c: firstCond(kindFor(x, n)) } }), { now: p.id })}><PropIcon p={p} s={14} /><span className="ell">{p.name}</span></button><select className="sel" value={c.f.c} onChange={(e) => put(i, { f: { p: p.id, c: e.target.value } })}>{CONDS[k].map((q) => <option key={q} value={q}>{condName(q)}</option>)}</select><Ib className="s" tip={L('امسح', 'Delete')} onClick={() => x.set({ colors: l.filter((_, n) => n !== i) })}><X size={15} /></Ib></div>
      <LeafValue x={x} f={c.f} set={(f) => put(i, { f })} /><div className="row"><button className="btn sm ghost" onClick={(e) => menu(e.currentTarget, COLORS.filter((q) => q !== 'default').map((q): Item => ({ text: cname(q), icon: <span className={'csq c-' + q} style={{ background: 'var(--tb)' }} />, on: q === c.color, f: () => put(i, { color: q as Color }) })), { w: 180 })}><span className={'csq c-' + c.color} style={{ background: 'var(--tb)', width: 16, height: 16 }} />{cname(c.color)}</button><span className="sp" /><Seg value={c.on} set={(on) => put(i, { on })} list={[['row', x.v.type === 'table' || x.v.type === 'list' ? L('الصف', 'Row') : L('الكارت', 'Card')], ['prop', L('القيمة', 'Value')]]} /></div></div> })}
    <button className="btn sm line wide" onClick={(e) => pickProp(e.currentTarget, x, (p) => x.set({ colors: [...l, { f: { p: p.id, c: firstCond(kindFor(x, p)) }, color: 'yellow', on: 'row' }] }))}><Plus size={14} />{L('قاعدة لون', 'New colour rule')}</button></div>
}

/* ---------- the database's own settings ---------- */
function SubSets({ x }: { x: Vw }) {
  const s = x.d.db.settings.sub
  return <div className="vs-b"><p className="note mut">{L('قسّم المهمة الكبيرة لمهام أصغر جواها. البرنامج بيضيف عمودين مربوطين ببعض: المهمة الأساسية والمهام الفرعية.', 'Break a big task into smaller ones inside it. Two linked columns are added: parent item and sub-items.')}</p>
    <Row t={L('شغّلها', 'Turn on')}><Sw on={!!s} set={async (on) => { if (on) { feature(x.db, 'sub', {}); return } const r = await ask({ title: L('نقفل المهام الفرعية؟', 'Turn off sub-items?'), text: L('الأعمدة وقيمها هتفضل موجودة.', 'The columns and their values stay.'), yes: L('اقفلها', 'Turn off') }); if (r) feature(x.db, 'sub', { on: false }) }} /></Row>
    {s && <Row t={L('طريقة العرض', 'Show in this view as')}><Pick now={x.cfg.subItems || 'nested'} set={(v) => x.set({ subItems: v as 'nested' })} list={[['nested', L('جوه الأساسية', 'Nested in toggle')], ['parents', L('الأساسية بس', 'Parents only')], ['flat', L('كلهم في قايمة واحدة', 'Flat list')]]} /></Row>}</div>
}
function DepSets({ x }: { x: Vw }) {
  const s = x.d.db.settings.dep, set = (o: any) => feature(x.db, 'dep', { set: o })
  return <div className="vs-b"><p className="note mut">{L('حدد مهمة مستنية مين تخلص قبلها. بتظهر أسهم في الخط الزمني، ولو مهمة اتأخرت اللي بعدها يتحرك معاها.', 'Say which task waits for which. Arrows show on the timeline, and when one slips the ones after it can move too.')}</p>
    <Row t={L('شغّله', 'Turn on')}><Sw on={!!s} set={(on) => { feature(x.db, 'dep', on ? {} : { on: false }) }} /></Row>
    {s && <><Row t={L('لما التواريخ تتغير', 'When dates change')}><Pick now={s.shift || 'overlap'} set={(v) => set({ shift: v })} list={[['overlap', L('حرّك اللي بعدها لو اتداخلوا', 'Shift only when they overlap')], ['keep', L('حرّك وسيب نفس المسافة', 'Shift and keep the gap')], ['none', L('ماتحركش حاجة', 'Do not shift')]]} /></Row><Row t={L('عدّي الجمعة والسبت', 'Skip Friday and Saturday')}><Sw on={s.weekends === false} set={(on) => set({ weekends: !on })} /></Row></>}</div>
}
function RowAccess({ x }: { x: Vw }) {
  const l = x.d.db.settings.rowAccess || [], ps = x.props.filter((p) => ['person', 'created_by'].includes(p.type)), put = (n: { prop: string; level: Level }[]) => setDb(x.db, { rowAccess: n.length ? n : null })
  return <div className="vs-b"><p className="note mut">{L('ادي الناس اللي اسمهم في عمود معين صلاحية على صفوفهم بس. مثلا كل مسؤول يعدل حملاته، والباقي يقرا.', 'Give the people named in a column access to their own rows. For example, each owner edits their campaigns and everyone else reads.')}</p>
    {l.map((r, i) => <div key={i} className="row"><Pick now={r.prop} set={(p) => put(l.map((q, k) => (k === i ? { ...q, prop: p } : q)))} list={ps.map((p) => [p.id, p.name])} /><Pick now={r.level} set={(v) => put(l.map((q, k) => (k === i ? { ...q, level: v as Level } : q)))} list={LEVELS.filter((q) => q !== 'none').map((q) => [q, levelName(q)])} /><Ib className="s" tip={L('شيل', 'Remove')} onClick={() => put(l.filter((_, k) => k !== i))}><X size={15} /></Ib></div>)}
    {ps.length ? <button className="btn sm line wide" onClick={() => put([...l, { prop: ps[0].id, level: 'edit' }])}><Plus size={14} />{L('ضيف قاعدة', 'Add a rule')}</button> : <p className="note dim">{L('محتاج عمود من نوع شخص الأول.', 'This needs a person column first.')}</p>}
    {!!l.length && <p className="note dim">{L('عشان الباقي مايشوفوش الصفوف التانية، خلي صلاحيتهم على الجدول "من غير وصول" من شباك المشاركة.', 'To hide other rows from everyone else, give them no access to the database in the share window.')}</p>}</div>
}

/* ---------- a file with what is on screen ---------- */
export function csv(x: Vw) {
  const ps = x.v.type === 'table' ? x.shown : orderProps(x.props, x.cfg.order).filter((p) => p.type !== 'button')
  const q = (s: string) => (/[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : /^[=+\-@\t]/.test(s) && !/^[-+]?[\d.,]+%?$/.test(s) ? "'" + s : s)
  // Dates are written the way every spreadsheet reads them.
  const text = (p: Prop, r: Row) => { const v = r.props[p.id] as any; return p.type === 'date' && v?.s ? [v.s, v.e].filter(Boolean).map((d) => d.replace('T', ' ')).join(' → ') : cellText(p, r, x.env) }
  const t = [ps.map((p) => q(p.name)).join(','), ...x.rows.map((r) => ps.map((p) => q(text(p, r))).join(','))].join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\ufeff' + t], { type: 'text/csv;charset=utf-8' }))
  a.download = (x.title || 'database').replace(/[\\/:*?"<>|]/g, ' ') + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  toast(L(`${count(x.rows.length, ['صف واحد', 'صفين', 'صفوف', 'صف'], ['row', 'rows'])} نزلوا في ملف CSV`, `${x.rows.length} rows saved as CSV`))
}

/* ---------- adding a view ---------- */
export function newView(a: Anchor, o: { owner: string; db: string; page: string; done: (v: View) => void }) {
  pop(a, (close) => <div className="vset"><header className="vs-h"><b>{L('عرض جديد', 'New view')}</b></header><Kinds set={async (t) => { close(); const v = await addView(o.owner, o.db, o.page, t); if (v) o.done(v) }} /></div>, { w: 330 })
}
