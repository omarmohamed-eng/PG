// Filters and sorts: the chips above a view, the window behind each chip, and rules inside rules.
import { useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Copy, FolderPlus, GripVertical, ListFilter, MoreHorizontal, Plus, Trash2, X } from 'lucide-react'
import type { FilterGroup, FilterLeaf, Prop, Sort } from '../../../shared/types.ts'
import { columnKind, CONDS, isGroup, optOf, type Kind } from '../../../shared/engine.ts'
import { fmtDate } from '../../../shared/dates.ts'
import { env, nameOf } from '../store.ts'
import { count, L, lang } from '../i18n.ts'
import { cx, drag, Ib, Menu, menu, pop, type Anchor, type Item } from '../ui.tsx'
import { DatePick, PeoplePick } from '../pickers.tsx'
import { dropOver, Live, saveForAll, titleOf, unsaved, type Vw } from './core.tsx'
import { RelPick } from './cells.tsx'
import { PropIcon } from './types.tsx'

const CN: Record<string, [string, string]> = {
  is: ['بيساوي', 'Is'], is_not: ['مش بيساوي', 'Is not'], contains: ['فيه', 'Contains'], not_contains: ['مافيهوش', 'Does not contain'], starts: ['بيبدأ بـ', 'Starts with'], ends: ['بينتهي بـ', 'Ends with'], empty: ['فاضي', 'Is empty'], not_empty: ['مش فاضي', 'Is not empty'],
  eq: ['=', '='], neq: ['≠', '≠'], gt: ['>', '>'], lt: ['<', '<'], gte: ['≥', '≥'], lte: ['≤', '≤'], in: ['واحد من', 'Is any of'], not_in: ['مش واحد من', 'Is none of'], all: ['فيه كل', 'Contains all of'],
  on: ['يوم', 'Is'], before: ['قبل', 'Is before'], after: ['بعد', 'Is after'], on_before: ['يوم أو قبله', 'Is on or before'], on_after: ['يوم أو بعده', 'Is on or after'], between: ['ما بين', 'Is between'], rel: ['في خلال', 'Is relative to today'], checked: ['متعلّم عليه', 'Is checked'], unchecked: ['مش متعلّم عليه', 'Is not checked'],
}
export const condName = (c: string) => L(...(CN[c] || [c, c]))
const NOVAL = new Set(['empty', 'not_empty', 'checked', 'unchecked'])
const DAYS: [string, string, string][] = [['today', 'النهارده', 'Today'], ['tomorrow', 'بكرة', 'Tomorrow'], ['yesterday', 'امبارح', 'Yesterday'], ['week_ago', 'من أسبوع', 'One week ago'], ['week_later', 'بعد أسبوع', 'One week from now'], ['month_ago', 'من شهر', 'One month ago'], ['month_later', 'بعد شهر', 'One month from now']]
const UNITS: [string, string, string][] = [['day', 'يوم', 'day'], ['week', 'أسبوع', 'week'], ['month', 'شهر', 'month'], ['quarter', 'ربع سنة', 'quarter'], ['year', 'سنة', 'year']]
const DIRS: [string, string, string][] = [['past', 'آخر', 'Past'], ['this', 'الحالي', 'This'], ['next', 'الجاي', 'Next']]
export const kindFor = (x: Pick<Vw, 'd'>, p: Prop): Kind => columnKind(p, [...x.d.rows.values()].slice(0, 60))
export const firstCond = (k: Kind) => (k === 'text' ? 'contains' : k === 'date' ? 'rel' : CONDS[k][0])
export const newLeaf = (x: Pick<Vw, 'd'>, p: Prop): FilterLeaf => { const c = firstCond(kindFor(x, p)); return { p: p.id, c, ...(c === 'rel' ? { v: { dir: 'this', n: 1, unit: 'week' } } : {}) } }

/** What a rule says, in a few words. */
export function leafText(x: Pick<Vw, 'props' | 'd'>, f: FilterLeaf): string {
  const p = x.props.find((q) => q.id === f.p)
  if (!p) return ''
  if (NOVAL.has(f.c)) return condName(f.c)
  const v: any = f.v
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return ''
  if (f.c === 'rel') { const d = DIRS.find((q) => q[0] === v.dir)!, u = UNITS.find((q) => q[0] === v.unit)!; return v.dir === 'this' ? L(`${u[1]} ${d[1]}`, `${d[2]} ${u[2]}`) : lang === 'ar' ? `${v.dir === 'past' ? 'آخر' : 'خلال'} ${v.n > 1 ? v.n + ' ' : ''}${u[1]}` : `${d[2]} ${v.n > 1 ? v.n + ' ' : ''}${u[2]}${v.n > 1 ? 's' : ''}` }
  if (['on', 'before', 'after', 'on_before', 'on_after', 'between'].includes(f.c)) { const q = DAYS.find((d) => d[0] === v); const t = q ? L(q[1], q[2]) : fmtDate(typeof v === 'string' ? { s: v } : v, env().now, lang); return f.c === 'on' || f.c === 'between' ? t : `${condName(f.c)} ${t}` }
  if (Array.isArray(v)) {
    const one = (i: string) => (i === 'me' ? L('أنا', 'Me') : i.startsWith('g:') ? { todo: L('لسه', 'To-do'), doing: L('شغالة', 'In progress'), done: L('خلصت', 'Complete') }[i.slice(2)] || i : p.opts ? optOf(p, i)?.name || '' : p.type === 'relation' ? titleOf(env().page(i)) : ['person', 'created_by', 'edited_by'].includes(p.type) ? nameOf(i) : i)
    const t = v.slice(0, 2).map(one).filter(Boolean).join(lang === 'ar' ? '، ' : ', ') + (v.length > 2 ? ` +${v.length - 2}` : '')
    return f.c === 'in' ? t : `${condName(f.c)} ${t}`
  }
  return ['contains', 'is', 'eq'].includes(f.c) ? String(v) : `${condName(f.c)} ${v}`
}

/** Picks a column from a list. */
export function pickProp(a: Anchor, x: Pick<Vw, 'props'>, f: (p: Prop) => void, o: { skip?: (p: Prop) => boolean; more?: Item[]; w?: number; now?: string } = {}) {
  menu(a, [...x.props.filter((p) => p.type !== 'button' && !o.skip?.(p)).map((p): Item => ({ id: p.id, text: p.name, icon: <PropIcon p={p} />, on: p.id === o.now, f: () => f(p) })), ...(o.more?.length ? [{ sep: true }, ...o.more] : [])], { search: L('ابحث عن عمود', 'Search properties'), w: o.w || 260 })
}
export function addQuick(x: Vw, a: Anchor, p: Prop) {
  const l = [...(x.cfg.quick || []), newLeaf(x, p)]
  x.set({ quick: l })
  leafPop(a, x, l.length - 1)
}
export const addSort = (x: Vw, p: string, d: 'asc' | 'desc') => x.set({ sorts: [...(x.cfg.sorts || []).filter((s) => s.p !== p), { p, d }] })

/* ---------- the value of a rule ---------- */
export function LeafValue({ x, f, set, wide }: { x: Pick<Vw, 'props' | 'd' | 'db'>; f: FilterLeaf; set: (f: FilterLeaf) => void; wide?: boolean }) {
  const p = x.props.find((q) => q.id === f.p)
  if (!p || NOVAL.has(f.c)) return null
  const v: any = f.v, k = kindFor(x, p)
  if (f.c === 'rel') {
    const r = { dir: 'this', n: 1, unit: 'week', ...(v || {}) }, put = (o: any) => set({ ...f, v: { ...r, ...o } })
    return <div className="row relv"><select className="sel" value={r.dir} onChange={(e) => put({ dir: e.target.value })}>{DIRS.map(([a, b, c]) => <option key={a} value={a}>{L(b, c)}</option>)}</select>{r.dir !== 'this' && <input className="inp sm" type="number" min={1} max={999} value={r.n} style={{ width: 62 }} onChange={(e) => put({ n: Math.max(1, +e.target.value || 1) })} />}<select className="sel" value={r.unit} onChange={(e) => put({ unit: e.target.value })}>{UNITS.map(([a, b, c]) => <option key={a} value={a}>{L(b, c)}</option>)}</select></div>
  }
  if (k === 'date') {
    const custom = typeof v === 'object' || /^\d/.test(v || '')
    if (f.c === 'between') return <button className="btn sm line wide" onClick={(e) => pop(e.currentTarget, (close) => <DatePick value={v} set={(d) => set({ ...f, v: d })} close={close} reminder={false} />)}>{v?.s ? fmtDate(v, env().now, lang) : L('اختار الفترة', 'Pick a range')}</button>
    return <button className="btn sm line wide" onClick={(e) => menu(e.currentTarget, [...DAYS.map(([a, b, c]): Item => ({ text: L(b, c), on: v === a, f: () => set({ ...f, v: a }) })), { sep: true }, { text: L('يوم محدد', 'Custom date'), on: custom, f: (el) => setTimeout(() => pop(el?.isConnected ? el : { x: innerWidth / 2 - 130, y: innerHeight / 3 }, (close) => <DatePick value={custom ? (typeof v === 'string' ? { s: v } : v) : null} set={(d) => set({ ...f, v: d?.s.slice(0, 10) })} close={close} range={false} reminder={false} />)) }], { w: 210 })}>{v ? leafText(x, { ...f, c: 'on' }) : L('اختار يوم', 'Pick a day')}<ChevronDown size={14} /></button>
  }
  if (['in', 'not_in', 'all'].includes(f.c)) {
    const l: string[] = Array.isArray(v) ? v : v ? [v] : []
    const pick = (close: () => void) => p.type === 'relation' ? <RelPick db={x.db} p={{ ...p, relation: { ...p.relation!, limit: 0 } }} value={l} set={(n) => set({ ...f, v: n })} close={close} plain /> : ['person', 'created_by', 'edited_by'].includes(p.type) || k === 'person' ? <PeoplePick value={l} set={(n) => set({ ...f, v: n })} close={close} me /> : <Choices p={p} l={l} set={(n) => set({ ...f, v: n })} />
    if (wide) return <div className="lv-in">{pick(() => {})}</div>
    return <button className="btn sm line wide" onClick={(e) => pop(e.currentTarget, pick, { w: 260 })}><span className="ell">{l.length ? leafText(x, { ...f, c: 'in' }) : L('اختار', 'Choose')}</span><ChevronDown size={14} /></button>
  }
  return <input className="inp sm" autoFocus={wide} type={k === 'number' ? 'number' : 'text'} dir="auto" step="any" value={v ?? ''} placeholder={k === 'number' ? L('رقم', 'Number') : L('اكتب', 'Type a value')} onChange={(e) => set({ ...f, v: e.target.value })} />
}
/** Choices with tick marks, and whole status groups first. */
function Choices({ p, l, set }: { p: Prop; l: string[]; set: (l: string[]) => void }) {
  const flip = (id: string) => set(l.includes(id) ? l.filter((q) => q !== id) : [...l, id])
  const g: Item[] = p.type === 'status' ? (['todo', 'doing', 'done'] as const).map((k) => ({ id: 'g:' + k, text: { todo: L('كل اللي لسه', 'All to-do'), doing: L('كل الشغالة', 'All in progress'), done: L('كل اللي خلصت', 'All complete') }[k], on: l.includes('g:' + k), keep: true, f: () => flip('g:' + k) })) : []
  return <Menu close={() => {}} search items={[...g, ...(g.length ? [{ sep: true }] : []), ...(p.opts || []).map((o): Item => ({ id: o.id, text: o.name, icon: <span className={cx('odot c-' + o.color)} />, on: l.includes(o.id), keep: true, f: () => flip(o.id) }))]} empty={L('مفيش اختيارات في العمود ده', 'This column has no options yet')} />
}

/* ---------- chips ---------- */
function leafPop(a: Anchor, x: Vw, i: number) { pop(a, (close) => <Live x={x}>{(n) => <LeafPop x={n} i={i} close={close} />}</Live>, { w: 290 }) }
function LeafPop({ x, i, close }: { x: Vw; i: number; close: () => void }) {
  const [f, setF] = useState<FilterLeaf | undefined>(x.cfg.quick?.[i])
  const p = x.props.find((q) => q.id === f?.p)
  if (!f || !p) return null
  const put = (n: FilterLeaf) => { setF(n); x.set({ quick: (x.cfg.quick || []).map((q, k) => (k === i ? n : q)) }) }
  const drop = () => { x.set({ quick: x.cfg.quick!.filter((_, k) => k !== i) }); close() }
  return <div className="lpop"><div className="row"><span className="mut ell">{p.name}</span><CondSel x={x} f={f} set={put} /><span className="sp" /><Ib className="s" tip={L('خيارات', 'Options')} onClick={(e: any) => menu(e.currentTarget, [{ text: L('امسح الفلتر', 'Delete filter'), icon: <Trash2 />, danger: true, f: drop }, { text: L('ضيفه للقواعد المتقدمة', 'Add to advanced filter'), icon: <FolderPlus />, f: () => { const g: FilterGroup = x.cfg.filter?.items?.length ? x.cfg.filter : { op: 'and', items: [] }; x.set({ quick: x.cfg.quick!.filter((_, k) => k !== i), filter: { ...g, items: [...g.items, f] } }); close() } }], { w: 220 })}><MoreHorizontal size={16} /></Ib></div><LeafValue x={x} f={f} set={put} wide /></div>
}
const CondSel = ({ x, f, set }: { x: Pick<Vw, 'props' | 'd'>; f: FilterLeaf; set: (f: FilterLeaf) => void }) => {
  const p = x.props.find((q) => q.id === f.p)!, k = kindFor(x, p)
  return <select className="sel" value={f.c} onChange={(e) => { const c = e.target.value; const fam = (q: string) => (NOVAL.has(q) ? 'n' : ['in', 'not_in', 'all'].includes(q) ? 'i' : q === 'rel' ? 'r' : q === 'between' ? 'b' : ['on', 'before', 'after', 'on_before', 'on_after'].includes(q) ? 'd' : 't'); set({ p: f.p, c, ...(fam(c) === fam(f.c) && f.v !== undefined ? { v: f.v } : c === 'rel' ? { v: { dir: 'this', n: 1, unit: 'week' } } : {}) }) }}>{CONDS[k].map((c) => <option key={c} value={c}>{condName(c)}</option>)}</select>
}
const rules = (g?: FilterGroup): number => (g?.items || []).reduce((n, i) => n + (isGroup(i) ? rules(i) : 1), 0)
export const hasRules = (x: Pick<Vw, 'cfg'>) => !!(x.cfg.quick?.length || x.cfg.filter?.items?.length || x.cfg.sorts?.length)
export function FilterBar({ x }: { x: Vw }) {
  const { cfg } = x, n = rules(cfg.filter), s = cfg.sorts || [], one = s.length === 1 ? x.props.find((p) => p.id === s[0].p) : null
  return <div className="fbar2">
    {!!s.length && <button className="fch on" onClick={(e) => sortPop(e.currentTarget, x)}>{one ? <>{s[0].d === 'asc' ? <ArrowUp size={14} /> : <ArrowDown size={14} />}<span className="ell">{one.name}</span></> : <><ArrowUpDown size={14} /><bdi>{count(s.length, ['ترتيب', 'ترتيبين', 'ترتيبات', 'ترتيب'], ['sort', 'sorts'])}</bdi></>}<ChevronDown size={13} /></button>}
    {!!n && <button className="fch on" onClick={(e) => advPop(e.currentTarget, x)}><ListFilter size={14} /><bdi>{count(n, ['قاعدة واحدة', 'قاعدتين', 'قواعد', 'قاعدة'], ['rule', 'rules'])}</bdi><ChevronDown size={13} /></button>}
    {(cfg.quick || []).map((f, i) => { const p = x.props.find((q) => q.id === f.p); if (!p) return null; const t = leafText(x, f); return <button key={i} className={cx('fch', t && 'on')} onClick={(e) => leafPop(e.currentTarget, x, i)}><PropIcon p={p} s={14} /><span className="ell">{p.name}{t && <>: <b>{t}</b></>}</span><ChevronDown size={13} /></button> })}
    <button className="fch add" onClick={(e) => filterMenu(e.currentTarget, x)}><Plus size={14} />{L('فلتر', 'Filter')}</button>
    <span className="sp" />
    {unsaved(x.v) && <><button className="btn sm ghost" onClick={() => dropOver(x.v)}>{L('الغي', 'Reset')}</button>{x.mayView && <button className="btn sm line" onClick={() => saveForAll(x.v)}>{L('احفظ للكل', 'Save for everyone')}</button>}</>}
  </div>
}
export const filterMenu = (a: Anchor, x: Vw) => pickProp(a, x, (p) => addQuick(x, a, p), { more: [{ text: x.cfg.filter?.items?.length ? L('القواعد المتقدمة', 'Advanced filter') : L('ضيف قواعد متقدمة', 'Add advanced filter'), icon: <Plus />, f: () => { if (!x.cfg.filter?.items?.length) x.set({ filter: { op: 'and', items: [newLeaf(x, x.props[0])] } }); setTimeout(() => advPop(a, x)) } }] })

/* ---------- rules inside rules ---------- */
export const advPop = (a: Anchor, x: Vw) => pop(a, (close) => <Live x={x}>{(n) => <Adv x={n} close={close} />}</Live>, { w: 'min(620px, calc(100vw - 16px))' })
function Adv({ x, close }: { x: Vw; close: () => void }) {
  const [g, setG] = useState<FilterGroup>(x.cfg.filter?.items ? x.cfg.filter : { op: 'and', items: [] })
  const put = (n: FilterGroup) => { setG(n); x.set({ filter: n.items.length ? n : undefined }) }
  return <div className="adv"><GroupBox x={x} g={g} set={put} top /><div className="adv-f"><button className="btn sm ghost red" onClick={() => { x.set({ filter: undefined }); close() }}><Trash2 size={14} />{L('امسح كل القواعد', 'Delete filter')}</button></div></div>
}
export function GroupBox({ x, g, set, top }: { x: Pick<Vw, 'props' | 'd' | 'db'>; g: FilterGroup; set: (g: FilterGroup) => void; top?: boolean }) {
  const at = (i: number, n: FilterLeaf | FilterGroup | null) => set({ ...g, items: g.items.flatMap((q, k) => (k === i ? n || [] : [q])) })
  return <div className={cx('gbox', !top && 'in')}>
    {g.items.map((f, i) => <div className="grow1" key={i}>
      <div className="gop">{i === 0 ? <span className="mut">{L('لما', 'Where')}</span> : i === 1 ? <select className="sel" value={g.op} onChange={(e) => set({ ...g, op: e.target.value as 'and' })}><option value="and">{L('وكمان', 'And')}</option><option value="or">{L('أو', 'Or')}</option></select> : <span className="mut">{g.op === 'and' ? L('وكمان', 'And') : L('أو', 'Or')}</span>}</div>
      {isGroup(f) ? <GroupBox x={x} g={f} set={(n) => at(i, n.items.length ? n : null)} /> : <div className="gleaf"><button className="btn sm line" onClick={(e) => pickProp(e.currentTarget, x, (p) => at(i, newLeaf(x, p)), { now: f.p })}>{(() => { const p = x.props.find((q) => q.id === f.p); return p ? <><PropIcon p={p} s={14} /><span className="ell">{p.name}</span></> : L('عمود اتمسح', 'Deleted') })()}</button>{x.props.some((q) => q.id === f.p) && <><CondSel x={x} f={f} set={(n) => at(i, n)} /><div className="gval"><LeafValue x={x} f={f} set={(n) => at(i, n)} /></div></>}</div>}
      <Ib className="s" tip={L('خيارات', 'Options')} onClick={(e: any) => menu(e.currentTarget, [{ text: L('امسح', 'Remove'), icon: <Trash2 />, danger: true, f: () => at(i, null) }, { text: L('كرر', 'Duplicate'), icon: <Copy />, f: () => set({ ...g, items: [...g.items.slice(0, i + 1), structuredClone(f), ...g.items.slice(i + 1)] }) }, isGroup(f) ? { text: L('فك المجموعة', 'Ungroup'), icon: <X />, f: () => set({ ...g, items: g.items.flatMap((q, k) => (k === i ? f.items : [q])) }) } : { text: L('حولها لمجموعة', 'Turn into group'), icon: <FolderPlus />, f: () => at(i, { op: 'and', items: [f] }) }], { w: 190 })}><MoreHorizontal size={15} /></Ib>
    </div>)}
    <div className="row"><button className="btn sm ghost" onClick={() => set({ ...g, items: [...g.items, newLeaf(x, x.props[0])] })}><Plus size={14} />{L('قاعدة', 'Add rule')}</button><button className="btn sm ghost" onClick={() => set({ ...g, items: [...g.items, { op: g.op === 'and' ? 'or' : 'and', items: [newLeaf(x, x.props[0])] }] })}><Plus size={14} />{L('مجموعة قواعد', 'Add group')}</button></div>
  </div>
}

/* ---------- sorting ---------- */
export const sortMenu = (a: Anchor, x: Vw) => (x.cfg.sorts?.length ? sortPop(a, x) : pickProp(a, x, (p) => { addSort(x, p.id, 'asc') }))
export const sortPop = (a: Anchor, x: Vw) => pop(a, (close) => <Live x={x}>{(n) => <Sorts x={n} close={close} />}</Live>, { w: 340 })
function Sorts({ x, close }: { x: Vw; close: () => void }) {
  const [l, setL] = useState<Sort[]>(x.cfg.sorts || [])
  const put = (n: Sort[]) => { setL(n); x.set({ sorts: n.length ? n : undefined }); if (!n.length) close() }
  const move = (e: React.PointerEvent, i: number) => { const box = (e.currentTarget as Element).closest('.sorts')!; let to = i; drag(e, (_x, _y, ev) => { const rs = [...box.querySelectorAll('.srt')]; to = rs.findIndex((r) => { const b = r.getBoundingClientRect(); return ev.clientY < b.bottom }); if (to < 0) to = rs.length - 1; rs.forEach((r, k) => r.classList.toggle('dt', k === to && to !== i)) }, (ok) => { box.querySelectorAll('.dt').forEach((r) => r.classList.remove('dt')); if (ok && to !== i) { const n = [...l]; const [s] = n.splice(i, 1); n.splice(to, 0, s); put(n) } }) }
  return <div className="sorts">{l.map((s, i) => <div key={s.p} className="row srt"><span className="gr" onPointerDown={(e) => move(e, i)}><GripVertical size={14} /></span><button className="btn sm line sp" onClick={(e) => pickProp(e.currentTarget, x, (p) => put(l.map((q, k) => (k === i ? { ...q, p: p.id } : q))), { skip: (p) => l.some((q) => q.p === p.id), now: s.p })}>{(() => { const p = x.props.find((q) => q.id === s.p); return p ? <><PropIcon p={p} s={14} /><span className="ell">{p.name}</span></> : L('عمود اتمسح', 'Deleted') })()}</button><select className="sel" value={s.d} onChange={(e) => put(l.map((q, k) => (k === i ? { ...q, d: e.target.value as 'asc' } : q)))}><option value="asc">{L('تصاعدي', 'Ascending')}</option><option value="desc">{L('تنازلي', 'Descending')}</option></select><Ib className="s" tip={L('شيل', 'Remove')} onClick={() => put(l.filter((_, k) => k !== i))}><X size={15} /></Ib></div>)}
    <div className="row"><button className="btn sm ghost" onClick={(e) => pickProp(e.currentTarget, x, (p) => put([...l, { p: p.id, d: 'asc' }]), { skip: (p) => l.some((q) => q.p === p.id) })}><Plus size={14} />{L('ترتيب تاني', 'Add sort')}</button><span className="sp" /><button className="btn sm ghost red" onClick={() => put([])}>{L('شيل الترتيب', 'Delete sort')}</button></div></div>
}
