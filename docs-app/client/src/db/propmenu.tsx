// Column menus: rename, change type, settings of each type, who may see it, and the list for a new column.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowDownAZ, ArrowLeftToLine, ArrowRightLeft, ArrowRightToLine, ArrowUp, Copy, EyeOff, GripVertical, Info, Layers, ListFilter, Lock, MoreHorizontal, Plus, Settings2, Sigma, Snowflake, Sparkles, SquareFunction, Table2, Trash2, WrapText } from 'lucide-react'
import { COLORS, type AggFn, type Prop, type PropType } from '../../../shared/types.ts'
import { aggsFor, columnKind } from '../../../shared/engine.ts'
import { NUM_FORMATS } from '../../../shared/numbers.ts'
import { fmtDate, wallDay } from '../../../shared/dates.ts'
import { call } from '../api.ts'
import { env, loadDb, nameOf, refOf, S, tryIt, useT } from '../store.ts'
import { L, lang } from '../i18n.ts'
import { ask, bots, cx, Face, Ib, Loading, Menu, menu, people, pop, Seg, Sw, Tag, touch, type Anchor, type Item } from '../ui.tsx'
import { cname, PagePick, pickIcon } from '../pickers.tsx'
import { aiOn } from '../aistore.ts'
import { feedName } from '../feedkinds.tsx'
import { addOpt, addProp, dropProp, setProp, titleOf, toggleShown, type Vw } from './core.tsx'
import { dragOpt, Num, optPop } from './cells.tsx'
import { addQuick, addSort, kindFor } from './filter.tsx'
import { aggName, PropIcon, TypeIcon, typeName, typeRow, TYPES } from './types.tsx'

type Host = { db: string; x?: Vw }
const AI_TYPES = new Set<PropType>(['text', 'select', 'multi', 'status', 'number', 'checkbox', 'date', 'url', 'email', 'phone'])
/** Columns that come with something for the assistant to write. */
const AI_NEW: [string, PropType, string, string, string, string][] = [['summary', 'text', 'ملخص', 'Summary', 'سطر أو اتنين عن كل صف', 'A line or two about each row'], ['keywords', 'multi', 'كلمات مهمة', 'Keywords', 'أهم المواضيع في كل صف', 'The main subjects of each row'], ['translate', 'text', 'ترجمة', 'Translation', 'العنوان والكلام بلغة تانية', 'The title and text in another language'], ['custom', 'text', 'طلب خاص', 'Your own request', 'اكتب إنت عايز إيه من كل صف', 'Say what you want from each row']]
const propOf = (db: string, id: string) => S.dbs.get(db)?.db.props.find((p) => p.id === id)
/** Types whose value can turn into another type and keep its meaning. */
const TURN: PropType[] = ['text', 'number', 'select', 'multi', 'status', 'date', 'person', 'files', 'checkbox', 'url', 'email', 'phone', 'formula', 'relation', 'rollup', 'button', 'uid', 'place', 'created_time', 'created_by', 'edited_time', 'edited_by']

/** Name, icon and description, at the top of both menus. */
function Head({ db, p, start }: { db: string; p: Prop; start?: boolean }) {
  const [t, setT] = useState(p.name), [info, setInfo] = useState(!!p.desc)
  const last = useRef(t); last.current = t
  const save = () => { const v = last.current.trim(); if (v && v !== propOf(db, p.id)?.name) setProp(db, p.id, { name: v }) }
  useEffect(() => save, [])
  return <div className="phd"><div className="row"><button className="ib line" aria-label={L('أيقونة العمود', 'Column icon')} onClick={(e) => pickIcon(e.currentTarget, (icon) => { setProp(db, p.id, { icon }) })}><PropIcon p={p} s={17} /></button><input className="inp sm" dir="auto" autoFocus={start} value={t} onFocus={(e) => start && e.target.select()} onChange={(e) => setT(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') { save(); (e.target as HTMLElement).blur() } if (e.key !== 'Escape') e.stopPropagation() }} /><Ib tip={L('وصف العمود', 'Description')} on={info} onClick={() => setInfo(!info)}><Info size={16} /></Ib></div>
    {info && <textarea className="inp" rows={2} dir="auto" defaultValue={p.desc || ''} placeholder={L('العمود ده بيقول إيه؟ بيظهر لما حد يقف على اسمه.', 'What is this column for? Shown when someone points at its name.')} onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()} onBlur={(e) => e.target.value !== (p.desc || '') && setProp(db, p.id, { desc: e.target.value })} />}</div>
}

/** Says where the values of a synced column are changed. */
function FromNote({ db, p }: { db: string; p: Prop }) {
  const s = S.dbs.get(db)?.db.settings.sync
  return s && p.sync ? <p className="from-n"><Lock size={13} />{L(`قيمه بتيجي من ${feedName(s.kind)}، فبتتعدّل هناك.`, `Its values come from ${feedName(s.kind)}, so they are edited there.`)}</p> : null
}

/* ---------- the menu of a table column ---------- */
export function propMenu(a: Anchor, x: Vw, p: Prop) { pop(a, (close) => <ColMenu x={x} id={p.id} close={close} el={a} />, { w: 258, id: 'col:' + p.id }) }
function ColMenu({ x, id, close, el }: { x: Vw; id: string; close: () => void; el: Anchor }) {
  useT('db:' + x.db)
  const p = propOf(x.db, id)
  if (!p) return null
  const { cfg } = x, title = p.type === 'title', sortable = p.type !== 'button'
  const at = x.shown.findIndex((q) => q.id === id), wrapped = typeof cfg.wrap === 'object' ? cfg.wrap[id] ?? false : !!cfg.wrap
  const later = (f: (el: Anchor) => void) => () => setTimeout(() => f(el instanceof Element && !el.isConnected ? null : el))
  const items: Item[] = [
    ...(x.mayDb ? [
      ...(p.type === 'formula' ? [{ text: L('عدّل المعادلة', 'Edit formula'), icon: <SquareFunction />, f: later((e) => import('./formula.tsx').then((m) => m.formulaPop(e, x.db, p))) } as Item] : []),
      ...(!title ? [{ text: L('إعدادات العمود', 'Edit property'), icon: <Settings2 />, f: later((e) => editProp(e, x, id)) } as Item, turnItem(x, p)] : []),
      ...(aiOn() && AI_TYPES.has(p.type) && !p.sync ? [{ text: L('مليه بالذكاء الاصطناعي', 'AI autofill'), icon: <Sparkles />, on: !!p.ai, f: later((e) => import('./aifill.tsx').then((m) => m.fillPop(e, x.db, id))) } as Item] : []), { sep: true } as Item] : []),
    ...(sortable ? [
      { text: L('فلتر', 'Filter'), icon: <ListFilter />, f: later((e) => addQuick(x, e, p)) },
      { text: L('ترتيب تصاعدي', 'Sort ascending'), icon: <ArrowUp />, on: cfg.sorts?.some((s) => s.p === id && s.d === 'asc'), f: () => addSort(x, id, 'asc') },
      { text: L('ترتيب تنازلي', 'Sort descending'), icon: <ArrowDown />, on: cfg.sorts?.some((s) => s.p === id && s.d === 'desc'), f: () => addSort(x, id, 'desc') },
      ...(x.mayView && !title && p.type !== 'files' && p.type !== 'place' ? [{ text: cfg.group?.p === id ? L('فك التجميع', 'Ungroup') : L('جمّع بالعمود ده', 'Group by this'), icon: <Layers />, f: () => x.set({ group: cfg.group?.p === id ? undefined : { p: id, ...(kindFor(x, p) === 'date' ? { by: 'month' as const } : {}) } }) }] : []),
    ] as Item[] : []),
    ...(x.mayView && sortable ? [{ text: L('احسب', 'Calculate'), icon: <Sigma />, sub: () => <CalcMenu x={x} p={p} close={close} />, subW: 230 } as Item] : []),
    ...(x.mayView && x.v.type === 'table' ? [
      { text: (cfg.frozen ?? 1) === at + 1 ? L('فك التثبيت', 'Unfreeze columns') : L('ثبّت لحد هنا', 'Freeze up to here'), icon: <Snowflake />, f: () => x.set({ frozen: (cfg.frozen ?? 1) === at + 1 ? 0 : at + 1 }) },
      ...(!title ? [{ text: L('اخفيه من العرض', 'Hide in view'), icon: <EyeOff />, f: () => toggleShown(x, id, false) }] : []),
      { text: L('لف الكلام الطويل', 'Wrap content'), icon: <WrapText />, sw: wrapped, f: () => x.set({ wrap: { ...(typeof cfg.wrap === 'object' ? cfg.wrap : Object.fromEntries(x.props.map((q) => [q.id, !!cfg.wrap]))), [id]: !wrapped } }) },
    ] as Item[] : []),
    ...(x.mayDb ? [{ sep: true } as Item,
      ...(!title ? [{ text: L('ضيف عمود قبله', 'Insert before'), icon: lang === 'ar' ? <ArrowRightToLine /> : <ArrowLeftToLine />, f: later((e) => newProp(e, x, { after: id, left: true })) } as Item] : []),
      { text: L('ضيف عمود بعده', 'Insert after'), icon: lang === 'ar' ? <ArrowLeftToLine /> : <ArrowRightToLine />, f: later((e) => newProp(e, x, { after: id })) },
      ...(!title ? [{ text: L('كرر العمود', 'Duplicate property'), icon: <Copy />, f: () => { tryIt(call('prop.dup', { db: x.db, id })) } }, { text: L('امسح العمود', 'Delete property'), icon: <Trash2 />, danger: true, f: () => { dropProp(x.db, p) } }] as Item[] : [])] : []),
  ]
  return <Menu items={items} close={close} top={x.mayDb ? <><Head db={x.db} p={p} /><FromNote db={x.db} p={p} /></> : <div className="mhead"><PropIcon p={p} s={14} /> {p.name}{p.desc && <p>{p.desc}</p>}</div>} />
}
export function CalcMenu({ x, p, close, now, set }: { x: Pick<Vw, 'cfg' | 'set' | 'd'>; p: Prop; close: () => void; now?: AggFn; set?: (f: AggFn) => void }) {
  const cur = now ?? x.cfg.calc?.[p.id] ?? 'none'
  const put = set || ((f: AggFn) => { const c = { ...(x.cfg.calc || {}) }; if (f === 'none') delete c[p.id]; else c[p.id] = f; x.set({ calc: c }) })
  const l = aggsFor(columnKind(p, [...x.d.rows.values()].slice(0, 60)))
  const item = (f: AggFn): Item => ({ id: f, text: aggName(f), on: cur === f, f: () => { put(f); close() } })
  const more = l.filter((f) => !['none', 'count_all', 'count_values', 'count_unique', 'count_empty', 'count_not_empty', 'percent_empty', 'percent_not_empty'].includes(f))
  return <Menu close={close} items={[item('none'), ...(more.length ? [{ sep: true } as Item, ...more.map(item)] : []), { sep: true }, ...l.filter((f) => f !== 'none' && !more.includes(f)).map(item)]} />
}
export const calcPop = (a: Anchor, x: Vw, p: Prop) => pop(a, (close) => <CalcMenu x={x} p={p} close={close} />, { w: 230, side: 'top-start' })
const turnItem = (h: Host, p: Prop): Item => ({
  text: L('غيّر النوع', 'Change type'), icon: <ArrowRightLeft />, hint: undefined, subW: 250,
  sub: () => <Turn h={h} p={p} />,
})
/** A column that an outside source fills can only become something that source can fill. */
function Turn({ h, p }: { h: Host; p: Prop }) {
  const [can, setCan] = useState<PropType[] | null>(p.sync ? null : TURN)
  useEffect(() => { if (p.sync) call('feed.get', { db: h.db }).then((f) => setCan(f.cols.find((c: any) => c.prop === p.id)?.can || [p.type])).catch(() => setCan([p.type])) }, [])
  const go = async (t: PropType) => {
    if (t === p.type) return
    if (t === 'relation') { pop(null, (close) => <RelNew h={h} done={async (r) => { close(); await setProp(h.db, p.id, { type: 'relation', relation: { db: r.db, ...(r.limit ? { limit: 1 } : {}) } }, r.two ? { two: true, backName: r.name } : {}) }} />, { w: 320 }); return }
    const loses = ['formula', 'rollup', 'button', 'uid', 'place', 'created_time', 'created_by', 'edited_time', 'edited_by'].includes(t) && !['formula', 'rollup', 'button', 'uid'].includes(p.type)
    if (loses && !(await ask({ title: L('تغيير النوع هيمسح القيم اللي في العمود', 'Changing the type clears this column'), text: L(`القيم اللي في "${p.name}" مش هتنفع مع النوع الجديد.`, `The values in "${p.name}" cannot be kept with the new type.`), yes: L('غيّر النوع', 'Change type'), danger: true }))) return
    await setProp(h.db, p.id, { type: t })
  }
  if (!can) return <Loading />
  return <Menu close={() => { document.dispatchEvent(new Event('x')) }} search={can.length > 8} items={can.map((t) => ({ id: t, ...typeRow(t), desc: undefined, on: t === p.type, f: () => { go(t) } }))} />
}

/* ---------- settings of a column ---------- */
export function editProp(a: Anchor, h: Host, id: string, start = false) { pop(a, (close) => <PropPanel h={{ db: h.db, x: h.x }} id={id} close={close} start={start} />, { w: 300, cls: 'ppanel' }) }
export const Line = ({ t, children, tip }: { t: ReactNode; children?: ReactNode; tip?: string }) => <div className="pl" data-tip={tip}><span>{t}</span><div>{children}</div></div>
export const Pick = ({ now, set, list }: { now: string; set: (v: string) => void; list: [string, string][] }) => <select className="sel" value={now} onChange={(e) => set(e.target.value)}>{list.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
export function PropPanel({ h, id, close, start }: { h: Host; id: string; close: () => void; start?: boolean }) {
  useT('db:' + h.db)
  const p = propOf(h.db, id), d = S.dbs.get(h.db)
  if (!p || !d) return null
  const set = (patch: Partial<Prop>, more?: any) => setProp(h.db, id, patch, more)
  const title = p.type === 'title'
  return <div className="pp"><Head db={h.db} p={p} start={start} /><FromNote db={h.db} p={p} />
    {!title && <button className="pl but" onClick={(e) => pop(e.currentTarget, () => <Turn h={h} p={p} />, { w: 250 })}><span>{L('النوع', 'Type')}</span><div className="row"><TypeIcon t={p.type} />{typeName(p.type)}</div></button>}
    <TypeSets h={h} p={p} set={set} />
    {!title && <Line t={L('في صفحة الصف', 'On the row’s page')}><Pick now={p.hideIn || 'never'} set={(v) => set({ hideIn: v as 'never' })} list={[['never', L('ظاهر دايما', 'Always show')], ['empty', L('اخفيه لو فاضي', 'Hide when empty')], ['always', L('مخفي', 'Always hide')]]} /></Line>}
    {d.level === 'full' && !title && <button className="pl but" onClick={(e) => pop(e.currentTarget, () => <Access h={h} id={id} />, { w: 300 })}><span>{L('مين يشوفه ويعدله', 'Who can see and edit')}</span><div className="row">{p.access?.view || p.access?.edit ? <><Lock size={14} />{L('محدد', 'Limited')}</> : L('الكل', 'Everyone')}</div></button>}
    {!title && <><div className="msep" /><div className="menu"><div className="mlist"><div className="mi" onClick={() => { tryIt(call('prop.dup', { db: h.db, id })); close() }}><span className="mic"><Copy /></span><span className="mtx"><span>{L('كرر العمود', 'Duplicate property')}</span></span></div><div className="mi danger" onClick={() => { dropProp(h.db, p); close() }}><span className="mic"><Trash2 /></span><span className="mtx"><span>{L('امسح العمود', 'Delete property')}</span></span></div></div></div></>}
  </div>
}
const SHOWS: [string, string, string][] = [['number', 'رقم', 'Number'], ['bar', 'شريط', 'Bar'], ['ring', 'حلقة', 'Ring']]
const ColorPick = ({ now, set }: { now: string; set: (c: any) => void }) => <button className="btn sm ghost" onClick={(e) => menu(e.currentTarget, COLORS.filter((c) => c !== 'default').map((c): Item => ({ text: cname(c), icon: <span className={'odot c-' + c} />, on: c === now, f: () => set(c) })), { w: 180 })}><span className={'odot c-' + now} />{cname(now)}</button>
function TypeSets({ h, p, set }: { h: Host; p: Prop; set: (x: Partial<Prop>, more?: any) => Promise<any> }): ReactNode {
  const db = h.db
  switch (p.type) {
    case 'select': case 'multi': case 'status': return <OptList db={db} p={p} />
    case 'number': return <NumSets p={p} set={set} />
    case 'date': case 'created_time': case 'edited_time': return <DateSets p={p} set={set} />
    case 'person': return <><Line t={L('العدد', 'Limit')}><Pick now={p.person?.limit === 1 ? '1' : '0'} set={(v) => set({ person: { ...p.person, limit: v === '1' ? 1 : 0 } })} list={[['1', L('شخص واحد', '1 person')], ['0', L('من غير حد', 'No limit')]]} /></Line><Line t={L('يوصله إشعار لما يتحط', 'Notify when added')}><Sw on={p.person?.notify !== false} set={(v) => set({ person: { ...p.person, notify: v } })} /></Line><Line t={L('حط اللي عمل الصف تلقائي', 'Fill in who made the row')}><Sw on={p.person?.def === 'me'} set={(v) => set({ person: { ...p.person, def: v ? 'me' : '' } })} /></Line></>
    case 'formula': return <><button className="btn wide" onClick={(e) => { const el = e.currentTarget; import('./formula.tsx').then((m) => m.formulaPop(el, db, p)) }}><SquareFunction size={16} />{p.formula?.src ? L('عدّل المعادلة', 'Edit formula') : L('اكتب المعادلة', 'Write the formula')}</button>{kind(db, p) === 'number' && <NumSets p={p} set={set} />}{kind(db, p) === 'date' && <DateSets p={p} set={set} />}</>
    case 'relation': return <RelSets db={db} p={p} set={set} />
    case 'rollup': return <RollSets db={db} p={p} set={set} />
    case 'uid': return <Line t={L('الحروف قبل الرقم', 'Prefix')}><input className="inp sm" dir="ltr" defaultValue={p.uid?.prefix || ''} placeholder="TASK" style={{ width: 110 }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); if (e.key !== 'Escape') e.stopPropagation() }} onBlur={(e) => { const v = e.target.value.trim().slice(0, 12); if (v !== (p.uid?.prefix || '')) set({ uid: { prefix: v } }) }} /></Line>
    case 'button': return <><Line t={L('الكلام على الزرار', 'Label')}><input className="inp sm" dir="auto" defaultValue={p.button?.label || ''} placeholder={p.name} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); if (e.key !== 'Escape') e.stopPropagation() }} onBlur={(e) => { if (e.target.value !== (p.button?.label || '')) set({ button: { ...(p.button || { actions: [] }), label: e.target.value } }) }} /></Line><Line t={L('اللون', 'Colour')}><ColorPick now={p.button?.color || 'default'} set={(c) => set({ button: { ...(p.button || { actions: [] }), color: c } })} /></Line><button className="btn wide" onClick={() => import('./acts.tsx').then((m) => m.buttonWin({ label: p.button?.label || p.name, c: p.button?.color, acts: p.button?.actions || [], page: db, db }, (v: any) => { set({ button: { label: v.label, color: v.c, actions: v.acts } }) }))}><Settings2 size={15} />{p.button?.actions?.length ? L('عدّل الخطوات', 'Edit steps') : L('ضيف خطوات الزرار', 'Add steps')}</button></>
  }
  return null
}
const kind = (db: string, p: Prop) => columnKind(p, [...(S.dbs.get(db)?.rows?.values() || [])].slice(0, 60))
function NumSets({ p, set }: { p: Prop; set: (x: Partial<Prop>) => void }) {
  const n = p.num || {}, put = (o: any) => set({ num: { ...n, ...o } }), pct = n.fmt === 'percent'
  return <><Line t={L('الشكل', 'Format')}><Pick now={n.fmt || 'number'} set={(v) => put({ fmt: v })} list={NUM_FORMATS.map(([k, ar, en]) => [k, L(ar, en)])} /></Line>
    <Line t={L('بعد العلامة', 'Decimal places')}><Pick now={n.dec == null ? '' : String(n.dec)} set={(v) => put({ dec: v === '' ? undefined : +v })} list={[['', L('تلقائي', 'Default')], ...['0', '1', '2', '3', '4', '5'].map((x): [string, string] => [x, x])]} /></Line>
    <div className="shows">{SHOWS.map(([k, ar, en]) => <button key={k} className={cx((n.show || 'number') === k && 'on')} onClick={() => put({ show: k })}><Num n={pct ? 0.42 : 42} num={{ ...n, show: k as 'bar', hideNum: k !== 'number', max: pct ? 1 : 100 }} /><small>{L(ar, en)}</small></button>)}</div>
    {n.show && n.show !== 'number' && <><Line t={L('اللون', 'Colour')}><ColorPick now={n.color || 'green'} set={(c) => put({ color: c })} /></Line><Line t={L('اقسم على', 'Divide by')}><input className="inp sm" type="number" style={{ width: 90 }} defaultValue={pct ? (n.max || 1) * 100 : n.max || 100} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur() }} onBlur={(e) => { const v = +e.target.value; if (v > 0) put({ max: pct ? v / 100 : v }) }} /></Line><Line t={L('اعرض الرقم', 'Show number')}><Sw on={!n.hideNum} set={(v) => put({ hideNum: !v })} /></Line></>}</>
}
function DateSets({ p, set }: { p: Prop; set: (x: Partial<Prop>) => void }) {
  const d = p.date || {}, put = (o: any) => set({ date: { ...d, ...o } }), now = env().now, day = { s: wallDay(now) }
  return <><Line t={L('شكل التاريخ', 'Date format')}><Pick now={d.fmt || 'short'} set={(v) => put({ fmt: v })} list={(['short', 'full', 'dmy', 'mdy', 'ymd', 'relative'] as const).map((k) => [k, k === 'relative' ? L('النهارده وبكرة', 'Relative') : fmtDate(day, k === 'short' ? now : now, lang, { fmt: k })])} /></Line><Line t={L('الساعة', 'Time format')}><Pick now={d.h24 ? '24' : '12'} set={(v) => put({ h24: v === '24' })} list={[['12', L('12 ساعة', '12 hour')], ['24', L('24 ساعة', '24 hour')]]} /></Line><Line t={L('التاريخ الهجري جنبه', 'Show the Hijri date')}><Sw on={!!d.hijri} set={(v) => put({ hijri: v })} /></Line></>
}
/** The list of choices, with their order, colours and the one new rows start with. */
function OptList({ db, p }: { db: string; p: Prop }) {
  const [q, setQ] = useState(''), l = p.opts || [], st = p.type === 'status'
  const add = async () => { const t = q.trim(); setQ(''); if (t && !l.some((o) => o.name === t)) await addOpt(db, p, t) }
  const row = (o: any) => <div key={o.id} className="mi opt" data-o={o.id} onClick={(e) => optPop(e.currentTarget, db, p.id, o.id)}><span className="gr" onPointerDown={(e) => { e.stopPropagation(); dragOpt(e, db, p, o.id) }}><GripVertical size={14} /></span><span className="mtx"><span><Tag c={o.color} dot={st}>{o.name}</Tag></span></span>{o.def && <small className="dim">{L('الأساسي', 'Default')}</small>}{st && !o.def && <button className="btn sm ghost opt-d" onClick={(e) => { e.stopPropagation(); setProp(db, p.id, { opts: l.map((x) => { const { def: _d, ...r } = x as any; return x.id === o.id ? { ...r, def: true } : r }) }) }}>{L('خليه الأساسي', 'Make default')}</button>}<MoreHorizontal size={15} className="dim" /></div>
  return <div className="ol"><div className="row mhead"><span className="sp">{L('الاختيارات', 'Options')}</span>{!st && l.length > 1 && <Ib className="s" tip={L('رتب أبجدي', 'Sort A to Z')} onClick={() => setProp(db, p.id, { opts: [...l].sort((a, b) => a.name.localeCompare(b.name)) })}><ArrowDownAZ size={15} /></Ib>}</div>
    <div className="olist">{st ? (['todo', 'doing', 'done'] as const).map((g) => <div key={g}><div className="mhead">{{ todo: L('لسه', 'To-do'), doing: L('شغالة', 'In progress'), done: L('خلصت', 'Complete') }[g]}</div>{l.filter((o) => (o.group || 'todo') === g).map(row)}</div>) : l.map(row)}</div>
    <form className="row" onSubmit={(e) => { e.preventDefault(); add() }}><input className="inp sm" dir="auto" value={q} placeholder={L('اختيار جديد', 'New option')} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()} /><button className="btn sm" disabled={!q.trim()}><Plus size={14} />{L('ضيف', 'Add')}</button></form></div>
}
function RelSets({ db, p, set }: { db: string; p: Prop; set: (x: Partial<Prop>, more?: any) => Promise<any> }) {
  const r = p.relation!, far = refOf(r.db) || (S.dbs.get(r.db)?.page as any)
  useT('page:' + r.db)
  const back = r.back ? S.dbs.get(r.db)?.db.props.find((q) => q.id === r.back)?.name : ''
  useEffect(() => { loadDb(r.db, S.views.has(r.db) ? r.db : 'none').catch(() => {}) }, [r.db])
  useT('db:' + r.db)
  return <><Line t={L('مرتبط بـ', 'Related to')}><button className="btn sm ghost" onClick={(e) => pop(e.currentTarget, (close) => <PagePick kind="db" close={close} pick={async (d) => { if (d.id !== r.db && (await ask({ title: L('تغيير الجدول هيفك كل الروابط الحالية', 'Changing the database removes the current links'), yes: L('غيّر', 'Change'), danger: true }))) set({ relation: { ...r, db: d.id, back: undefined } }) }} />, { w: 300 })}><Table2 size={15} /><span className="ell" dir="auto">{titleOf(far)}</span></button></Line>
    <Line t={L('العدد', 'Limit')}><Pick now={r.limit === 1 ? '1' : '0'} set={(v) => set({ relation: { ...r, limit: v === '1' ? 1 : 0 } })} list={[['1', L('صفحة واحدة', '1 page')], ['0', L('من غير حد', 'No limit')]]} /></Line>
    <Line t={L('يظهر في الجدول التاني', 'Show on the other database')}><Sw on={!!r.back} set={async (v) => { if (!v && !(await ask({ title: L('العمود اللي في الجدول التاني هيتمسح', 'The column on the other side will be deleted'), yes: L('امسحه', 'Delete it'), danger: true }))) return; set({}, { two: v, backName: S.dbs.get(db)?.page.title }) }} /></Line>
    {back && <p className="dim vnote">{L(`اسمه هناك: ${back}`, `Its name there: ${back}`)}</p>}</>
}
function RollSets({ db, p, set }: { db: string; p: Prop; set: (x: Partial<Prop>) => void }) {
  const d = S.dbs.get(db)!, r = p.rollup || ({ rel: '', prop: '', fn: 'show_original' } as NonNullable<Prop['rollup']>)
  const rels = d.db.props.filter((q) => q.type === 'relation'), rel = rels.find((q) => q.id === r.rel), far = rel?.relation?.db || ''
  useEffect(() => { if (far) loadDb(far, S.views.has(far) ? far : 'none').catch(() => {}) }, [far])
  useT('db:' + (far || '-'))
  const fp = (far && S.dbs.get(far)?.db.props) || [], t = fp.find((q) => q.id === r.prop)
  const put = (o: any) => set({ rollup: { ...r, ...o } })
  const k = t ? kind(far, t) : 'text', num = ['sum', 'average', 'median', 'min', 'max', 'range'].includes(r.fn) || r.fn.startsWith('percent')
  if (!rels.length) return <p className="vnote mut">{L('التجميع بيجيب قيم من صفحات مرتبطة، فلازم يكون في الجدول عمود علاقة الأول.', 'A rollup reads values from linked pages, so the database needs a relation column first.')}</p>
  return <><Line t={L('العلاقة', 'Relation')}><Pick now={r.rel} set={(v) => put({ rel: v, prop: '' })} list={[['', L('اختار', 'Choose')], ...rels.map((q): [string, string] => [q.id, q.name])]} /></Line>
    {far && <Line t={L('العمود', 'Property')}><Pick now={r.prop} set={(v) => put({ prop: v })} list={[['', L('اختار', 'Choose')], ...fp.filter((q) => q.type !== 'button').map((q): [string, string] => [q.id, q.name])]} /></Line>}
    {t && <Line t={L('الحساب', 'Calculate')}><Pick now={r.fn} set={(v) => put({ fn: v })} list={(['show_original', 'show_unique', ...aggsFor(k).filter((f) => f !== 'none')] as AggFn[]).map((f) => [f, aggName(f)])} /></Line>}
    {t && num && <><Line t={L('شكل العرض', 'Show as')}><Seg value={r.show || 'number'} set={(v) => put({ show: v })} list={SHOWS.map(([a, ar, en]) => [a as 'bar', L(ar, en)])} /></Line>{r.show && r.show !== 'number' && <Line t={L('اللون', 'Colour')}><ColorPick now={r.color || 'green'} set={(c) => put({ color: c })} /></Line>}</>}</>
}
/** Limits who sees or changes one column. */
function Access({ h, id }: { h: Host; id: string }) {
  useT('db:' + h.db); useT('team')
  const p = propOf(h.db, id)!, a = p.access || {}
  const put = (k: 'view' | 'edit', v: string[] | undefined) => { const n = { ...a, [k]: v }; if (!v) delete n[k]; setProp(h.db, id, { access: n }) }
  const box = (k: 'view' | 'edit', t: string) => { const l = a[k]; return <section><Line t={t}><Pick now={l ? 'some' : 'all'} set={(v) => put(k, v === 'all' ? undefined : [S.me.id])} list={[['all', L('كل اللي يفتح الجدول', 'Everyone with access')], ['some', L('ناس محددة', 'Specific people')]]} /></Line>{l && <div className="chipsx">{l.map((q) => <span key={q} className="chipx">{q.startsWith('g:') ? S.groups.find((g: any) => g.id === q.slice(2))?.name : <><Face id={q} s={18} tip={false} />{nameOf(q)}</>}<button aria-label={L('شيل', 'Remove')} onClick={() => put(k, l.filter((x) => x !== q))}>×</button></span>)}<button className="btn sm ghost" onClick={(e) => menu(e.currentTarget, [...S.groups.map((g: any): Item => ({ id: g.id, text: g.name, icon: <Layers />, on: l.includes('g:' + g.id), f: () => put(k, [...new Set([...l, 'g:' + g.id])]) })), ...people().map((u): Item => ({ id: u.id, text: u.name, icon: <Face p={u} s={20} tip={false} />, on: l.includes(u.id), f: () => put(k, [...new Set([...l, u.id])]) })), ...(bots().length ? [{ head: L('مساعدين', 'Agents') } as Item, ...bots().map((u): Item => ({ id: u.id, text: u.name, icon: <Face id={u.id} s={20} tip={false} />, on: l.includes(u.id), f: () => put(k, [...new Set([...l, u.id])]) }))] : [])], { search: true, w: 240 })}><Plus size={14} />{L('ضيف', 'Add')}</button></div>}</section> }
  return <div className="pp">{box('view', L('يشوفه', 'Can see'))}{box('edit', L('يعدله', 'Can edit'))}<p className="dim vnote">{L('اللي معاه صلاحية كاملة على الجدول بيشوف ويعدل كل الأعمدة.', 'People with full access always see and edit every column.')}</p></div>
}
/* ---------- a new column ---------- */
export interface NewP { after?: string; left?: boolean; anchor?: (id: string) => Element | null; done?: (p: Prop) => void; only?: PropType[] }
export function newProp(a: Anchor, x: Pick<Vw, 'db' | 'v' | 'props'>, o: NewP = {}) { pop(a, (close) => <NewProp x={x} o={o} close={close} el={a} />, { w: 286 }) }
function NewProp({ x, o, close, el }: { x: Pick<Vw, 'db' | 'v' | 'props'>; o: NewP; close: () => void; el: Anchor }) {
  const [name, setName] = useState('')
  const [rel, setRel] = useState(false)
  const make = async (type: PropType, more: any = {}, ai?: string) => {
    close()
    const p = await addProp(x, type, { name: name.trim() || undefined, after: o.after, left: o.left, ...more })
    if (!p) return
    o.done?.(p)
    // Straight on to the settings that this kind of column cannot do without.
    setTimeout(() => {
      const at = o.anchor?.(p.id) || document.querySelector(`[data-vw="${x.v?.id}"] [data-col="${p.id}"]`) || (el instanceof Element && el.isConnected ? el : null)
      at?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      if (ai) import('./aifill.tsx').then((m) => m.fillPop(at, x.db, p.id, ai as 'custom')); else if (type === 'formula') import('./formula.tsx').then((m) => m.formulaPop(at, x.db, p)); else editProp(at, { db: x.db }, p.id, !name.trim())
    }, 80)
  }
  if (rel) return <RelNew h={{ db: x.db }} title={name} done={(r) => make('relation', { name: name.trim() || r.title, prop: { relation: { db: r.db, ...(r.limit ? { limit: 1 } : {}) } }, two: r.two, backName: r.name })} />
  return <Menu close={close} search={L('ابحث عن نوع', 'Search types')} top={<div className="phd"><input className="inp sm" dir="auto" autoFocus={!touch} value={name} placeholder={L('اسم العمود', 'Property name')} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); make('text') } if (e.key !== 'Escape' && !e.key.startsWith('Arrow')) e.stopPropagation() }} /></div>} items={[{ head: L('النوع', 'Type') }, ...TYPES.filter(([t]) => !o.only || o.only.includes(t as PropType)).map(([t, ar, en]): Item => ({ id: t, ...typeRow(t), find: ar + ' ' + en, keep: t === 'relation', f: () => (t === 'relation' ? setRel(true) : make(t)) })), ...(aiOn() && !o.only ? [{ head: L('بيتملا بالذكاء الاصطناعي', 'Filled by AI') } as Item, ...AI_NEW.map(([k, t, ar, en, da, de]): Item => ({ id: 'ai:' + k, text: L(ar, en), desc: L(da, de), icon: <Sparkles />, find: ar + ' ' + en + ' ai ذكاء', f: () => make(t, { name: name.trim() || L(ar, en) }, k) }))] : [])]} />
}
/** Which database to link to, how many pages, and whether it shows on both sides. */
export function RelNew({ h, done, title }: { h: Host; done: (r: { db: string; title: string; limit: boolean; two: boolean; name: string }) => void; title?: string }) {
  const [t, setT] = useState<any>(null), [one, setOne] = useState(false), [two, setTwo] = useState(true), [name, setName] = useState(S.dbs.get(h.db)?.page.title || '')
  if (!t) return <PagePick kind="db" close={() => {}} pick={setT} place={L('اربط بأي جدول؟', 'Link to which database?')} />
  const self = t.id === h.db
  return <div className="pp"><Line t={L('الجدول', 'Database')}><button className="btn sm ghost" onClick={() => setT(null)}><Table2 size={15} /><span className="ell" dir="auto">{titleOf(t)}</span></button></Line>
    <Line t={L('صفحة واحدة بس', 'Limit to 1 page')}><Sw on={one} set={setOne} /></Line>
    <Line t={self ? L('عمود منفصل للاتجاه التاني', 'Separate column for the other direction') : L('يظهر في الجدول التاني', 'Show on the other database')}><Sw on={two} set={setTwo} /></Line>
    {two && <Line t={L('اسمه هناك', 'Its name there')}><input className="inp sm" dir="auto" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()} /></Line>}
    <button className="btn main wide" onClick={() => done({ db: t.id, title: title || t.title, limit: one, two, name })}>{L('ضيف العلاقة', 'Add relation')}</button></div>
}
