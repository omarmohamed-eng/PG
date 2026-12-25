// Automations: when something happens in a database, do these steps. And templates that repeat by themselves.
import { useEffect, useState } from 'react'
import { ArrowLeft, Bell, CalendarClock, Check, ChevronDown, Copy, FilePlus2, History, ListFilter, MoreHorizontal, PencilLine, Plus, SquareCheckBig, Trash2, X, Zap } from 'lucide-react'
import type { Automation, Prop, Trigger } from '../../../shared/types.ts'
import { CONDS } from '../../../shared/engine.ts'
import { bump, loadDb, oops, S, toast, tryIt, UNTITLED, useT, type DbState } from '../store.ts'
import { call } from '../api.ts'
import { ago, errText, L, lang, when, iso } from '../i18n.ts'
import { ask, cx, Ib, Loading, menu, modal, pop, Spin, Sw, type Anchor, type Item } from '../ui.tsx'
import { openPage } from '../route.ts'
import { titleOf } from './core.tsx'
import { Acts, lacks, sayAct, type Scope } from './acts.tsx'
import { condName, kindFor, leafText, LeafValue, pickProp } from './filter.tsx'
import { viewName } from './settings.tsx'
import { PropIcon } from './types.tsx'

type Every = Extract<Trigger, { k: 'every' }>
type Draft = Omit<Automation, 'id' | 'by'> & { id?: string }
type Auto = Automation & { next?: number | null }

/* ---------- how often ---------- */
const DAYS: [string, string, string, string][] = [['حد', 'الحد', 'Sun', 'Sunday'], ['اتنين', 'الاتنين', 'Mon', 'Monday'], ['تلات', 'التلات', 'Tue', 'Tuesday'], ['أربع', 'الأربع', 'Wed', 'Wednesday'], ['خميس', 'الخميس', 'Thu', 'Thursday'], ['جمعة', 'الجمعة', 'Fri', 'Friday'], ['سبت', 'السبت', 'Sat', 'Saturday']]
const month = (i: number) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { month: 'long' }).format(new Date(2027, i, 1))
const clock = (t: string) => { const [h, m] = t.split(':').map(Number); return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(2027, 0, 1, h, m)) }
const UNIT: Record<Every['unit'], [string, string, string, string]> = { day: ['يوم', 'أيام', 'day', 'days'], week: ['أسبوع', 'أسابيع', 'week', 'weeks'], month: ['شهر', 'شهور', 'month', 'months'], year: ['سنة', 'سنين', 'year', 'years'] }
export function sayEvery(t: Omit<Every, 'k'>): string {
  const n = t.n || 1, u = UNIT[t.unit], every = n === 1 ? L(`كل ${u[0]}`, `every ${u[2]}`) : L(`كل ${n} ${n > 10 ? u[0] : u[1]}`, `every ${n} ${u[3]}`), at = L(`الساعة ${clock(t.time)}`, `at ${clock(t.time)}`), days = (t.days?.length ? [...t.days].sort() : [0]).map((d) => L(DAYS[d][1], DAYS[d][3]))
  if (t.unit === 'day') return `${every} ${at}`
  if (t.unit === 'week') return n === 1 ? L(`كل ${days.join(' و')} ${at}`, `every ${days.join(', ')} ${at}`) : L(`${every} يوم ${days.join(' و')} ${at}`, `${every} on ${days.join(', ')} ${at}`)
  if (t.unit === 'month') return L(`${every} يوم ${t.date || 1} ${at}`, `${every} on day ${t.date || 1} ${at}`)
  return L(`${every} يوم ${t.date || 1} ${month(t.days?.[0] ?? 0)} ${at}`, `${every} on ${t.date || 1} ${month(t.days?.[0] ?? 0)} ${at}`)
}
export function EveryBox({ t, set }: { t: Omit<Every, 'k'>; set: (t: any) => void }) {
  const put = (o: any) => set({ ...t, ...o }), flip = (d: number) => { const l = t.days || [0]; put({ days: l.includes(d) ? (l.length > 1 ? l.filter((q) => q !== d) : l) : [...l, d] }) }
  return <div className="evry"><div className="row"><span className="mut">{L('كل', 'Every')}</span><input className="inp sm" type="number" min={1} max={60} value={t.n || 1} style={{ width: 60 }} onChange={(e) => put({ n: Math.max(1, Math.min(60, +e.target.value || 1)) })} /><select className="sel" value={t.unit} onChange={(e) => put({ unit: e.target.value, days: e.target.value === 'year' ? [0] : [0], date: 1 })}>{(Object.keys(UNIT) as Every['unit'][]).map((k) => <option key={k} value={k}>{L(UNIT[k][0], UNIT[k][2])}</option>)}</select>
    {t.unit === 'month' && <><span className="mut">{L('يوم', 'on day')}</span><select className="sel" value={t.date || 1} onChange={(e) => put({ date: +e.target.value })}>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i === 30 ? L('آخر يوم', 'Last day') : i + 1}</option>)}</select></>}
    {t.unit === 'year' && <><span className="mut">{L('يوم', 'on')}</span><select className="sel" value={t.date || 1} onChange={(e) => put({ date: +e.target.value })}>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select><select className="sel" value={t.days?.[0] ?? 0} onChange={(e) => put({ days: [+e.target.value] })}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i}>{month(i)}</option>)}</select></>}
    <span className="mut">{L('الساعة', 'at')}</span><input className="inp sm" type="time" value={t.time} style={{ width: 118 }} onChange={(e) => e.target.value && put({ time: e.target.value })} /></div>
    {t.unit === 'week' && <div className="wdays">{DAYS.map((d, i) => <button key={i} className={cx((t.days || [0]).includes(i) && 'on')} aria-pressed={(t.days || [0]).includes(i)} onClick={() => flip(i)}>{L(d[0], d[2])}</button>)}</div>}</div>
}
export const EVERY: Every = { k: 'every', unit: 'week', n: 1, days: [0], time: '09:00' }

/* ---------- in words ---------- */
function sayTrig(t: Trigger, d: DbState): string {
  if (t.k === 'added') return L('صفحة تتضاف', 'a page is added')
  if (t.k === 'every') return sayEvery(t)
  if (t.p === '*') return L('أي حاجة تتغير', 'anything changes')
  const p = d.db.props.find((q) => q.id === t.p)
  if (!p) return L('خانة اتمسحت', 'a deleted property changes')
  if (!t.c) return L(`${iso(p.name)} تتغير`, `${iso(p.name)} changes`)
  const v = leafText({ props: d.db.props, d }, { p: t.p, c: t.c, v: t.v })
  return t.c === 'in' ? L(`${iso(p.name)} تبقى ${iso(v)}`, `${iso(p.name)} becomes ${iso(v)}`) : `${iso(p.name)} ${iso(v)}`
}
export function sayAuto(a: Draft, d: DbState): string {
  const sc: Scope = { db: d.id, page: d.id, kind: a.triggers[0]?.k === 'every' ? 'every' : 'auto' }
  const w = a.triggers.map((t) => sayTrig(t, d)).join(a.any === 'all' ? L(' و', ' and ') : L(' أو ', ' or ')), s = a.actions.map((q) => sayAct(q, sc)).join(L('، وبعدها ', ', then '))
  if (!w && !s) return L('أتمتة جديدة', 'New automation')
  return a.triggers[0]?.k === 'every' ? L(`${w}: ${s}`, `${w[0].toUpperCase() + w.slice(1)}: ${s}`) : L(`لما ${w}، ${s}`, `When ${w}, ${s}`)
}

/* ---------- the window ---------- */
export function autoWin(db: string) { modal((close) => <Autos db={db} close={close} />, { cls: 'mid tall stw' }) }
function Autos({ db, close }: { db: string; close: () => void }) {
  useT('db:' + db); useT('refs')
  const [l, setL] = useState<Auto[] | null>(null), [cur, setCur] = useState<Draft | null>(null), [runs, setRuns] = useState<Auto | null>(null), d = S.dbs.get(db)
  const load = () => call('auto.list', { db }).then((q: Auto[]) => { setL(q); for (const id of new Set(q.flatMap((a) => a.actions.flatMap((s) => ('db' in s && s.db ? [s.db] : []))))) if (!S.dbs.get(id)?.rows) loadDb(id, S.views.has(id) ? id : 'none').catch(() => {}) }).catch(oops)
  useEffect(() => { load() }, [db])
  if (!d) return <Loading />
  if (cur) return <Edit d={d} a={cur} back={() => setCur(null)} done={() => { setCur(null); load() }} close={close} />
  if (runs) return <Runs a={runs} d={d} back={() => setRuns(null)} close={close} />
  const put = async (a: Auto, o: Partial<Auto>) => { setL((q) => q!.map((x) => (x.id === a.id ? { ...x, ...o } : x))); if (!(await tryIt(call('auto.set', { db, id: a.id, ...o })))) load(); else load() }
  const more = (a: Auto): Item[] => [{ text: L('عدّل', 'Edit'), icon: <PencilLine />, f: () => setCur(a) }, { text: L('سجل التشغيل', 'Run history'), icon: <History />, f: () => setRuns(a) }, { text: L('كرر', 'Duplicate'), icon: <Copy />, f: () => { tryIt(call('auto.set', { db, name: a.name, on: false, any: a.any, triggers: a.triggers, view: a.view, actions: a.actions })).then(load) } }, { text: L('امسح', 'Delete'), icon: <Trash2 />, danger: true, f: async () => { if (await ask({ title: L('تمسح الأتمتة دي؟', 'Delete this automation?'), yes: L('امسح', 'Delete'), danger: true })) { await tryIt(call('auto.drop', { id: a.id })); load() } } }]
  return <><header className="wh"><b className="sp">{L('الأتمتة', 'Automations')}<small className="mut" dir="auto">{titleOf(d.page)}</small></b><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header>
    <div className="wb">{!l ? <Loading /> : <>
      {l.map((a) => <div key={a.id} className={cx('au', !a.on && 'off')} role="button" tabIndex={0} onClick={() => setCur(a)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) setCur(a) }}><span className="au-i">{a.triggers[0]?.k === 'every' ? <CalendarClock size={18} /> : <Zap size={18} />}</span><div className="sp">{a.name && <b dir="auto">{a.name}</b>}<p dir="auto">{sayAuto(a, d)}</p>
        <small className={cx(a.err && 'bad')}>{!a.on ? L('واقفة', 'Off') : a.err ? L(`آخر مرة ما نفعتش: ${errText(a.err)}`, `Last run failed: ${errText(a.err)}`) : a.next ? L(`المرة الجاية ${when(a.next)}`, `Next run ${when(a.next)}`) : a.last ? L(`اشتغلت ${ago(a.last)}`, `Ran ${ago(a.last)}`) : L('شغالة، ولسه ما حصلش اللي يشغلها', 'On, and waiting')}</small></div>
        <span onClick={(e) => e.stopPropagation()} className="row"><Sw on={a.on} set={(on) => put(a, { on })} /><Ib className="s" tip={L('خيارات', 'Options')} onClick={(e: any) => menu(e.currentTarget, more(a), { w: 190 })}><MoreHorizontal size={16} /></Ib></span></div>)}
      {!l.length && <p className="mut au-p">{L('خلي الجدول يعمل الشغل المتكرر لوحده. ابدأ من واحدة جاهزة وعدّل عليها، أو اعمل واحدة من الأول.', 'Let the database do the repeated work. Start from one of these and change it, or make your own.')}</p>}
      {(!l.length ? recipes(d) : []).map(([I, a], i) => <button key={i} className="au au-r" onClick={() => setCur(a)}><span className="au-i">{I}</span><span className="sp"><p dir="auto">{sayAuto(a, d)}</p></span><Plus size={16} className="dim" /></button>)}
      <button className="fb-add" onClick={() => setCur({ db, name: '', on: true, any: 'any', triggers: [], actions: [] })}><Plus size={17} />{L('أتمتة جديدة', 'New automation')}</button></>}</div></>
}
/** Ready-made ones that fit the columns this database has. */
function recipes(d: DbState): [any, Draft][] {
  const st = d.db.props.find((p) => p.type === 'status'), base = { db: d.id, name: '', on: true, any: 'any' as const }
  const l: [any, Draft][] = [[<Bell size={18} />, { ...base, triggers: [{ k: 'added' }], actions: [{ k: 'notify', to: [S.me.id], msg: L('صفحة جديدة: {{title}}', 'New page: {{title}}') }] }]]
  if (st) l.push([<Check size={18} />, { ...base, triggers: [{ k: 'edited', p: st.id, c: 'in', v: ['g:done'] }], actions: [{ k: 'notify', to: [], toProp: 'cb', msg: L('{{title}} خلصت', '{{title}} is done') }] }])
  if (st && S.pub?.tasks) l.push([<SquareCheckBig size={18} />, { ...base, triggers: [{ k: 'edited', p: st.id, c: 'in', v: ['g:doing'] }], actions: [{ k: 'task', title: '{{title}}' }] }])
  l.push([<FilePlus2 size={18} />, { ...base, triggers: [EVERY], actions: [{ k: 'addPage', db: d.id, title: L('متابعة {{today}}', 'Review {{today}}'), vals: [] }] }])
  return l
}

/* ---------- one automation ---------- */
function Edit({ d, a, back, done, close }: { d: DbState; a: Draft; back: () => void; done: () => void; close: () => void }) {
  const [v, setV] = useState<Draft>(() => structuredClone(a)), [busy, setBusy] = useState(false), [tried, setTried] = useState(false)
  const put = (o: Partial<Draft>) => setV((q) => ({ ...q, ...o })), every = v.triggers[0]?.k === 'every', x = { db: d.id, d, props: d.db.props }
  const setT = (i: number, t: Trigger | null) => put({ triggers: v.triggers.flatMap((q, k) => (k === i ? (t ? [t] : []) : [q])) })
  const views = (S.views.get(d.id) || []).filter((q) => q.cfg.filter?.items?.length && !q.dash), sc: Scope = { db: d.id, page: d.id, kind: every ? 'every' : 'auto' }
  const bad = !v.triggers.length || !v.actions.length || v.actions.some(lacks) || v.triggers.some((t) => t.k === 'edited' && !t.p)
  const save = async () => { setTried(true); if (bad) return; setBusy(true); try { await call('auto.set', { db: d.id, id: v.id, name: v.name.trim(), on: v.on, any: v.any, triggers: v.triggers, view: v.view || null, actions: v.actions }); toast(v.on ? L('الأتمتة شغالة', 'The automation is on') : L('اتحفظت وهي واقفة', 'Saved, and off')); done() } catch (e) { oops(e); setBusy(false) } }
  const leave = async () => { if (JSON.stringify(v) === JSON.stringify(a) || (await ask({ title: L('تخرج من غير حفظ؟', 'Leave without saving?'), yes: L('اخرج', 'Leave'), no: L('كمل تعديل', 'Keep editing'), danger: true }))) back() }
  const add = (el: Element) => { const props = { props: d.db.props.filter((p) => !['formula', 'rollup', 'uid', 'created_time', 'created_by', 'edited_time', 'edited_by'].includes(p.type)) }; menu(el, [
    { text: L('صفحة تتضاف', 'A page is added'), icon: <FilePlus2 />, f: () => put({ triggers: [...v.triggers, { k: 'added' }] }) },
    { text: L('خانة تتغير', 'A property changes'), icon: <PencilLine />, f: () => { setTimeout(() => pickProp(el, props, (p) => put({ triggers: [...v.triggers, fresh(p)] }))) } },
    { text: L('أي حاجة تتغير', 'Anything changes'), icon: <Zap />, f: () => put({ triggers: [...v.triggers, { k: 'edited', p: '*' }] }) },
    ...(v.triggers.length ? [] : [{ text: L('كل فترة', 'On a schedule'), desc: L('كل يوم أو أسبوع أو شهر', 'Every day, week or month'), icon: <CalendarClock />, f: () => put({ triggers: [EVERY], actions: v.actions.filter((q) => q.k !== 'set' && q.k !== 'insert') }) } as Item])], { w: 240 }) }
  return <><header className="wh"><Ib tip={L('رجوع', 'Back')} onClick={leave}><ArrowLeft size={18} className="flip2" /></Ib><input className="wh-in sp" dir="auto" value={v.name} placeholder={L('اسم الأتمتة (اختياري)', 'Name (optional)')} onChange={(e) => put({ name: e.target.value })} onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()} /><label className="row mut"><Sw on={v.on} set={(on) => put({ on })} />{v.on ? L('شغالة', 'On') : L('واقفة', 'Off')}</label><Ib tip={L('إغلاق', 'Close')} onClick={async () => { if (JSON.stringify(v) === JSON.stringify(a) || (await ask({ title: L('تقفل من غير حفظ؟', 'Close without saving?'), yes: L('اقفل', 'Close'), no: L('كمل تعديل', 'Keep editing'), danger: true }))) close() }}><X size={18} /></Ib></header>
    <div className="wb"><h6>{L('لما', 'When')}</h6>
      {v.triggers.map((t, i) => <div key={i} className="trg">{i > 0 && (i === 1 ? <select className="sel" value={v.any} aria-label={L('أي واحدة أو كلهم', 'Any or all')} onChange={(e) => put({ any: e.target.value as 'any' })}><option value="any">{L('أو', 'or')}</option><option value="all">{L('ومعاها', 'and')}</option></select> : <span className="mut">{v.any === 'all' ? L('ومعاها', 'and') : L('أو', 'or')}</span>)}
        {t.k === 'every' ? <EveryBox t={t} set={(q) => setT(i, q)} /> : t.k === 'added' ? <span className="trg-t"><FilePlus2 size={15} />{L('صفحة تتضاف', 'A page is added')}</span> : t.p === '*' ? <span className="trg-t"><Zap size={15} />{L('أي حاجة تتغير', 'Anything changes')}</span> : <Changed x={x} t={t} set={(q) => setT(i, q)} />}
        <span className="sp" /><Ib className="s" tip={L('شيل', 'Remove')} onClick={() => setT(i, null)}><X size={15} /></Ib></div>)}
      {!every && <button className={cx('btn sm ghost st-add', tried && !v.triggers.length && 'red')} onClick={(e) => add(e.currentTarget)}><Plus size={14} />{v.triggers.length ? L('حاجة تانية', 'Another trigger') : L('إيه اللي يشغلها؟', 'What starts it?')}</button>}
      {!every && !!views.length && <div className="trg"><ListFilter size={15} className="dim" /><span className="mut">{L('على', 'For')}</span><select className="sel" value={v.view || ''} onChange={(e) => put({ view: e.target.value || null })}><option value="">{L('كل صفحات الجدول', 'every page in the database')}</option>{views.map((q) => <option key={q.id} value={q.id}>{L(`الصفحات اللي في عرض «${viewName(q)}»`, `pages in the view “${viewName(q)}”`)}</option>)}</select></div>}
      <h6>{L('اعمل', 'Do')}</h6><Acts list={v.actions} set={(actions) => put({ actions })} scope={sc} show={tried} /></div>
    <footer className="wf">{tried && bad && <small className="bad">{!v.triggers.length ? L('حدد إيه اللي يشغلها.', 'Say what starts it.') : !v.actions.length ? L('ضيف خطوة واحدة على الأقل.', 'Add at least one step.') : L('في خطوة ناقصة، متعلم عليها بالأحمر.', 'A step is not finished. It is marked in red.')}</small>}<span className="sp" /><button className="btn main" disabled={busy} onClick={save}>{busy && <Spin size={15} />}{L('احفظ', 'Save')}</button></footer></>
}
export const fresh = (p: Prop): Trigger => (p.type === 'status' ? { k: 'edited', p: p.id, c: 'in', v: ['g:done'] } : p.type === 'checkbox' ? { k: 'edited', p: p.id, c: 'checked' } : { k: 'edited', p: p.id })
export function Changed({ x, t, set }: { x: { db: string; d: DbState; props: Prop[] }; t: Extract<Trigger, { k: 'edited' }>; set: (t: Trigger) => void }) {
  const p = x.props.find((q) => q.id === t.p)
  return <><button className="btn sm line vin" onClick={(e) => pickProp(e.currentTarget, x, (q) => set(fresh(q)), { now: t.p })}>{p ? <><PropIcon p={p} s={14} /><span className="ell" dir="auto">{p.name}</span></> : L('خانة اتمسحت', 'Deleted property')}<ChevronDown size={13} /></button>
    {p && <><select className="sel" value={t.c || ''} aria-label={L('الشرط', 'Rule')} onChange={(e) => { const c = e.target.value; set({ k: 'edited', p: t.p, ...(c ? { c, ...(c === 'rel' ? { v: { dir: 'this', n: 1, unit: 'week' } } : ['in', 'not_in', 'all'].includes(c) && Array.isArray(t.v) ? { v: t.v } : {}) } : {}) }) }}><option value="">{L('تتغير بأي شكل', 'changes at all')}</option>{CONDS[kindFor(x, p)].map((c) => <option key={c} value={c}>{c === 'in' ? L('تبقى', 'becomes') : condName(c)}</option>)}</select>{t.c && <div className="trg-v"><LeafValue x={x} f={{ p: t.p, c: t.c, v: t.v }} set={(f) => set({ ...t, v: f.v })} /></div>}</>}</>
}
function Runs({ a, d, back, close }: { a: Auto; d: DbState; back: () => void; close: () => void }) {
  const [l, setL] = useState<any[] | null>(null)
  useEffect(() => { call('auto.runs', { id: a.id }).then(setL).catch(oops) }, [a.id])
  return <><header className="wh"><Ib tip={L('رجوع', 'Back')} onClick={back}><ArrowLeft size={18} className="flip2" /></Ib><b className="sp ell">{L('سجل التشغيل', 'Run history')}<small className="mut" dir="auto">{a.name || sayAuto(a, d)}</small></b><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header>
    <div className="wb">{!l ? <Loading /> : !l.length ? <p className="mut au-p">{L('لسه ما اشتغلتش ولا مرة.', 'It has not run yet.')}</p> : l.map((r) => <div key={r.id} className="run">{r.ok ? <Check size={16} className="okc" /> : <X size={16} className="bad" />}<span className="sp">{r.page ? <button className="lnk" dir="auto" onClick={(e) => { close(); openPage(r.page, e) }}>{r.title || UNTITLED()}</button> : L('الجدول كله', 'The whole database')}{!r.ok && <small className="bad">{errText(r.msg)}</small>}</span><small className="mut">{when(r.ct)}</small></div>)}</div></>
}

/* ---------- templates that repeat ---------- */
export function repeatPop(a: Anchor, db: string, id: string) { pop(a, (close) => <Repeat db={db} id={id} close={close} />, { w: 'min(430px, calc(100vw - 16px))' }) }
function Repeat({ db, id, close }: { db: string; id: string; close: () => void }) {
  useT('db:' + db)
  const t = S.dbs.get(db)?.tpls.find((q) => q.id === id), was = (t?.opt as any)?.repeat, [v, setV] = useState<Omit<Every, 'k'>>({ unit: 'week', n: 1, days: [0], time: '09:00', ...(was || {}) })
  const send = async (repeat: any) => { const r = await tryIt(call('tpl.repeat', { id, repeat })); if (!r) return; if (t) { t.opt = r.opt; bump('db:' + db) } toast(repeat ? L(`هتتعمل لوحدها ${sayEvery(v)}`, `It will be made ${sayEvery(v)}`) : L('التكرار وقف', 'It no longer repeats')); close() }
  return <div className="pp rpt"><b dir="auto">{L('اعمل صفحة من القالب ده لوحدها', 'Make a page from this template by itself')}</b><EveryBox t={v} set={setV} /><div className="row">{was && <button className="btn sm ghost red" onClick={() => send(null)}>{L('وقف التكرار', 'Stop repeating')}</button>}<span className="sp" /><button className="btn sm main" onClick={() => send(v)}>{L('احفظ', 'Save')}</button></div></div>
}
