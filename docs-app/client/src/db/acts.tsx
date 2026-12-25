// The steps behind buttons and automations: what each does, how it is set up, and how it reads in one line.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Bell, Bot, ChevronDown, Copy, ExternalLink, FilePen, FilePlus2, GripVertical, Mail, MessageCircleQuestion, MoreHorizontal, MousePointerClick, PencilLine, Plus, Sigma, SquareCheckBig, SquareFunction, Table2, TextCursorInput, Trash2, Webhook, X } from 'lucide-react'
import { COLORS, type Action, type FilterGroup, type Prop } from '../../../shared/types.ts'
import { toShown, toStored } from '../../../shared/formula.ts'
import { fmtDate } from '../../../shared/dates.ts'
import { optOf } from '../../../shared/engine.ts'
import { call } from '../api.ts'
import { env, loadDb, nameOf, oops, S, useT, type DbState } from '../store.ts'
import { L, lang, iso } from '../i18n.ts'
import { bots, cx, Face, Ib, menu, modal, PIcon, pop, Seg, Spin, Sw, Tag, type Anchor, type Item } from '../ui.tsx'
import { cname, DatePick, PagePick, PeoplePick, pickIcon } from '../pickers.tsx'
import { LocalBody } from '../editor/body.tsx'
import { aiOn } from '../aistore.ts'
import { titleOf, tplName } from './core.tsx'
import { OptPick, PageTag, PlacePick, RelPick } from './cells.tsx'
import { GroupBox, newLeaf, pickProp } from './filter.tsx'
import { EDITABLE, PropIcon, TEXTY } from './types.tsx'
import { dragLine } from './settings.tsx'

/** Where the steps run: the database whose columns the page has, if any, and the page itself. */
export interface Scope { db?: string; page: string; kind: 'auto' | 'every' | 'row' | 'page' }
type Val1 = { p: string; op?: string; v?: any; f?: string }
type K = Action['k']

const KINDS: [K, any, string, string, string, string][] = [
  ['insert', TextCursorInput, 'حط محتوى في الصفحة', 'Insert blocks', 'نص أو قايمة مهام جاهزة', 'Text or a ready checklist'],
  ['set', PencilLine, 'غيّر خانة في الصفحة', 'Edit property', 'حالة أو مسؤول أو تاريخ', 'A status, owner or date'],
  ['addPage', FilePlus2, 'اعمل صفحة في جدول', 'Add page to', 'بخانات جاهزة أو من قالب', 'With values or from a template'],
  ['editPages', FilePen, 'عدّل صفحات في جدول', 'Edit pages in', 'كل الصفحات اللي ينطبق عليها شرط', 'Every page that matches a rule'],
  ['notify', Bell, 'ابعت إشعار', 'Send notification', 'لناس محددين أو للمسؤول', 'To people, or whoever owns it'],
  ['mail', Mail, 'ابعت إيميل', 'Send email', 'لأي عنوان', 'To any address'],
  ['task', SquareCheckBig, 'اعمل مهمة في DigiTell Tasks', 'Make a DigiTell task', 'ومعاها لينك الصفحة', 'With a link to the page'],
  ['agent', Bot, 'شغّل مساعد', 'Run an agent', 'مساعد يكمّل الشغل على الصفحة دي', 'An agent takes it from here'],
  ['webhook', Webhook, 'ابعت لبرنامج تاني', 'Send webhook', 'Webhook ببيانات الصفحة', 'The page’s values to any URL'],
  ['open', ExternalLink, 'افتح صفحة أو لينك', 'Open page or link', '', ''],
  ['confirm', MessageCircleQuestion, 'اسأل الأول', 'Show confirmation', 'رسالة تأكيد قبل باقي الخطوات', 'A question before the next steps'],
  ['archive', Trash2, 'انقل للمهملات', 'Move to trash', 'الصفحة دي أو صفحات بشرط', 'This page, or pages that match'],
  ['var', Sigma, 'احسب قيمة', 'Define a variable', 'تستخدمها في الخطوات اللي بعدها', 'To use in later steps'],
]
const NOT: Record<Scope['kind'], K[]> = { auto: ['open', 'confirm'], every: ['open', 'confirm', 'set', 'insert'], row: [], page: ['set'] }
const kindOf = (k: K) => KINDS.find((q) => q[0] === k)!
const canSet = (p: Prop) => (EDITABLE.has(p.type) || p.type === 'title') && p.type !== 'files'
const needsNo = new Set(['clear', 'toggle'])

/* ---------- words with values inside ---------- */
const WORDS = (): [string, string][] => [['title', L('عنوان الصفحة', 'Page title')], ['url', L('لينك الصفحة', 'Link to the page')], ['today', L('تاريخ النهارده', 'Today’s date')], ['me', L('اللي عمل التغيير', 'Who did it')]]
const propsOf = (db?: string): Prop[] => (db && S.dbs.get(db)?.db.props) || []
const wordName = (t: string, props: Prop[]) => { const b = t.slice(2, -2).trim(); if (b[0] === '=') return 'ƒ ' + toShown(b.slice(1).trim(), props); if (b[0] === '#') return props.find((p) => p.id === b.slice(1))?.name || L('خانة اتمسحت', 'Deleted property'); return WORDS().find((w) => w[0] === b)?.[1] || b }
/** A line of text for people to read, with the names of the values it uses. */
export const say = (s: string | undefined, db?: string) => (s || '').replace(/\{\{[\s\S]*?\}\}/g, (t) => '«' + wordName(t, propsOf(db)) + '»')
export function Tokens({ value, set, scope, vars = [], ph, multi, ltr }: { value: string; set: (s: string) => void; scope: Scope; vars?: string[]; ph: string; multi?: boolean; ltr?: boolean }) {
  useT('db:' + (scope.db || '-'))
  const el = useRef<HTMLDivElement>(null), at = useRef<Range | null>(null), last = useRef<string | null>(null), props = propsOf(scope.db)
  const chip = (t: string) => { const e = document.createElement('span'); e.className = 'tok'; e.contentEditable = 'false'; e.dataset.t = t; e.textContent = wordName(t, props); return e }
  const read = (n: Node): string => [...n.childNodes].map((c) => (c.nodeType === 3 ? (c as Text).data : (c as HTMLElement).dataset?.t || ((c as HTMLElement).tagName === 'BR' ? '\n' : read(c)))).join('')
  useLayoutEffect(() => { const e = el.current!; if (last.current === value) return; last.current = value; e.textContent = ''; for (const t of value.split(/(\{\{[\s\S]*?\}\})/)) if (t) e.append(t.startsWith('{{') ? chip(t) : t) }, [value, props.length])
  const write = () => { const s = read(el.current!).replace(/\n$/, ''); last.current = s; set(multi ? s : s.replace(/\n/g, ' ')) }
  const keep = () => { const s = getSelection(); if (s?.rangeCount && el.current!.contains(s.anchorNode)) at.current = s.getRangeAt(0).cloneRange() }
  const put = (t: string) => {
    const e = el.current!, r = at.current && e.contains(at.current.startContainer) ? at.current : (() => { const n = document.createRange(); n.selectNodeContents(e); n.collapse(false); return n })()
    r.deleteContents()
    const c = chip(t)
    r.insertNode(c)
    if (!c.nextSibling || c.nextSibling.nodeType !== 3 || !(c.nextSibling as Text).data) c.after(' ')
    write(); e.focus()
    const s = getSelection()!; s.collapse(c.nextSibling, 1); keep()
  }
  const more = (a: Anchor) => menu(a, [
    ...(scope.kind === 'every' ? [] : [{ head: scope.db ? L('من الصفحة', 'From the page') : undefined } as Item, ...props.filter((p) => p.type !== 'title' && p.type !== 'button').map((p): Item => ({ id: p.id, text: p.name, icon: <PropIcon p={p} />, f: () => put(`{{#${p.id}}}`) })), ...WORDS().slice(0, 2).map(([k, t]): Item => ({ text: t, f: () => put(`{{${k}}}`) }))]),
    ...(vars.length ? [{ head: L('من الخطوات اللي قبلها', 'From earlier steps') } as Item, ...vars.map((v): Item => ({ text: v, icon: <Sigma />, f: () => put(`{{${v}}}`) }))] : []),
    { sep: true }, ...WORDS().slice(2).map(([k, t]): Item => ({ text: t, f: () => put(`{{${k}}}`) })),
    { text: L('معادلة', 'Formula'), icon: <SquareFunction />, f: () => { setTimeout(() => openFormula(el.current, scope, '', vars, (s) => put(`{{= ${s}}}`))) } },
  ].filter((i: Item) => !('head' in i) || i.head) as Item[], { search: L('ابحث', 'Search'), w: 250 })
  return <div className={cx('inp tkn', multi && 'multi')} onClick={(e) => { if (e.target === e.currentTarget) el.current!.focus() }}><div ref={el} contentEditable={'plaintext-only' as any} suppressContentEditableWarning role="textbox" aria-label={ph} aria-multiline={!!multi} dir={ltr ? 'ltr' : 'auto'} data-ph={ph} className={cx(!value && 'none')} onInput={(e) => { write(); keep(); if ((e.nativeEvent as InputEvent).data === '@' && !ltr) { const r = at.current; if (r && r.startContainer.nodeType === 3 && r.startOffset) { r.setStart(r.startContainer, r.startOffset - 1) } more(el.current) } }} onKeyUp={keep} onPointerUp={() => setTimeout(keep)} onBlur={keep} onKeyDown={(e) => { if (e.key === 'Enter' && !multi) e.preventDefault(); if (e.key !== 'Escape') e.stopPropagation() }} /><Ib className="s" tip={L('ضيف قيمة من الصفحة', 'Insert a value')} onMouseDown={(e: any) => e.preventDefault()} onClick={(e: any) => more(e.currentTarget)}><Plus size={15} /></Ib></div>
}
/** A formula that belongs to a step. Columns are kept by id, so renaming one later breaks nothing. */
export function openFormula(a: Anchor, scope: Scope, src: string, vars: string[], save: (s: string) => void) { import('./formula.tsx').then((m) => pop(a, (close) => <m.Formula db={scope.db || ''} value={src} vars={vars} close={close} save={(s) => save(toStored(s, propsOf(scope.db)))} />, { w: 'min(720px, calc(100vw - 16px))', cls: 'fx-pop' })) }

/* ---------- a value for a column ---------- */
export function valueText(p: Prop, x: Val1, scope?: Scope): string {
  if (x.f) return 'ƒ ' + toShown(x.f, propsOf(scope?.db))
  const v = x.v
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return L('فاضية', 'empty')
  if (p.type === 'checkbox') return v ? L('متعلم عليها', 'checked') : L('مش متعلم عليها', 'unchecked')
  if (p.type === 'date') return v === 'today' ? L('النهارده', 'today') : v === 'now' ? L('دلوقتي', 'now') : fmtDate(v, env().now, lang)
  if (p.type === 'person') return v.map((q: string) => (q === 'me' ? L('اللي عملها', 'who did it') : nameOf(q))).join(L('، ', ', '))
  if (p.type === 'relation') return v.map((q: string) => titleOf(env().page(q))).join(L('، ', ', '))
  if (p.opts) return (Array.isArray(v) ? v : [v]).map((q: string) => optOf(p, q)?.name || '').filter(Boolean).join(L('، ', ', '))
  if (p.type === 'place') return v.name || v.addr || ''
  return say(String(v), scope?.db)
}
function ValueIn({ db, p, x, set, scope, vars }: { db: string; p: Prop; x: Val1; set: (o: { v?: any; f?: string }) => void; scope: Scope; vars: string[] }) {
  const v = x.v, btn = (body: ReactNode, open: (el: Element) => void, none = false) => <button className={cx('btn sm line wide vin', none && 'none')} onClick={(e) => open(e.currentTarget)}>{body}</button>
  const pick = L('اختار', 'Choose')
  const fx = <Ib className="s" tip={L('احسبها بمعادلة', 'Use a formula')} onClick={(e: any) => openFormula(e.currentTarget, scope, x.f || '', vars, (f) => set({ f }))}><SquareFunction size={15} /></Ib>
  if (x.f) return <div className="vin-w"><button className="btn sm line wide vin f" onClick={(e) => openFormula(e.currentTarget, scope, x.f!, vars, (f) => set({ f }))}><span className="ell" dir="ltr">{toShown(x.f, propsOf(scope.db))}</span></button><Ib className="s" tip={L('شيل المعادلة', 'Remove formula')} onClick={() => set({ v: null })}><X size={14} /></Ib></div>
  let body: ReactNode
  if (p.type === 'title' || (TEXTY.has(p.type) && p.type !== 'number')) return <Tokens value={v || ''} set={(s) => set({ v: s })} scope={scope} vars={vars} ph={L('اكتب القيمة', 'Type a value')} />
  switch (p.type) {
    case 'number': body = <input className="inp sm" type="number" step="any" value={v ?? ''} placeholder={L('رقم', 'Number')} onChange={(e) => set({ v: e.target.value === '' ? null : +e.target.value })} />; break
    case 'checkbox': body = <Seg value={v ? '1' : '0'} set={(k) => set({ v: k === '1' })} list={[['1', L('متعلم', 'Checked')], ['0', L('مش متعلم', 'Unchecked')]]} />; break
    case 'select': case 'multi': case 'status': { const l: string[] = Array.isArray(v) ? v : v ? [v] : []; body = btn(l.length ? l.map((q) => { const o = optOf(p, q); return o && <Tag key={q} c={o.color} dot={p.type === 'status'}>{o.name}</Tag> }) : pick, (el) => pop(el, (close) => <OptPick db={db} p={p} value={l} set={(n) => set({ v: p.type === 'multi' ? n : n[0] ?? null })} close={close} plain />, { w: 260 }), !l.length); break }
    case 'date': body = btn(v ? valueText(p, x) : pick, (el) => menu(el, [{ text: L('يوم ما الخطوة تتنفذ', 'The day it runs'), on: v === 'today', f: () => set({ v: 'today' }) }, { text: L('اليوم والساعة', 'The day and time'), on: v === 'now', f: () => set({ v: 'now' }) }, { sep: true }, { text: L('تاريخ محدد', 'A set date'), on: typeof v === 'object' && !!v, f: () => { setTimeout(() => pop(el, (close) => <DatePick value={typeof v === 'object' ? v : null} set={(d) => set({ v: d })} close={close} />)) } }], { w: 210 }), !v); break
    case 'person': { const l: string[] = v || []; body = btn(l.length ? <Whos l={l} /> : pick, (el) => pop(el, (close) => <PeoplePick me crew value={l} one={p.person?.limit === 1} set={(n) => set({ v: n })} close={close} />, { w: 270 }), !l.length); break }
    case 'relation': { const l: string[] = v || []; body = btn(l.length ? l.map((q) => <PageTag key={q} id={q} link={false} />) : pick, (el) => pop(el, (close) => <RelPick db={db} p={p} value={l} set={(n) => set({ v: n })} close={close} plain />, { w: 320 }), !l.length); break }
    case 'place': body = btn(v ? v.name || v.addr : pick, (el) => pop(el, (close) => <PlacePick value={v} set={(n) => set({ v: n })} close={close} />, { w: 330 }), !v); break
    default: return null
  }
  return <div className="vin-w">{body}{fx}</div>
}
const Whos = ({ l }: { l: string[] }) => <>{l.map((q) => <span key={q} className="vp">{q === 'me' ? <span className="who-me"><MousePointerClick size={13} /></span> : <Face id={q} s={19} tip={false} />}<span className="ell" dir="auto">{q === 'me' ? L('اللي عملها', 'Who did it') : nameOf(q)}</span></span>)}</>
const OPS: Record<string, [string, string]> = { set: ['خليها', 'Set to'], add: ['ضيف', 'Add'], remove: ['شيل', 'Remove'], clear: ['فضيها', 'Clear'], toggle: ['اعكسها', 'Toggle'], inc: ['زود عليها', 'Increase by'] }
const opsFor = (p?: Prop) => (!p ? ['set'] : p.type === 'number' ? ['set', 'inc', 'clear'] : ['multi', 'person', 'relation'].includes(p.type) ? ['set', 'add', 'remove', 'clear'] : p.type === 'checkbox' ? ['set', 'toggle'] : p.type === 'title' || p.type === 'status' ? ['set'] : ['set', 'clear'])
/** One "column becomes value" line. */
function Line1({ d, x, set, drop, scope, vars, ops, skip }: { d: DbState; x: Val1; set: (x: Val1) => void; drop?: () => void; scope: Scope; vars: string[]; ops?: boolean; skip?: string[] }) {
  const p = d.db.props.find((q) => q.id === x.p || (x.p === 'title' && q.type === 'title')), op = x.op || 'set', id = (q: Prop) => (q.type === 'title' ? 'title' : q.id), list = opsFor(p)
  return <div className="pvl"><button className={cx('btn sm line vin', !p && 'none')} onClick={(e) => pickProp(e.currentTarget, { props: d.db.props.filter(canSet) }, (q) => set({ p: id(q), v: q.type === 'checkbox' ? true : null }), { now: p?.id, skip: (q) => !!skip?.includes(id(q)) && id(q) !== x.p })}>{p ? <><PropIcon p={p} s={14} /><span className="ell" dir="auto">{p.name}</span></> : L('اختار الخانة', 'Choose a property')}</button>
    {ops && list.length > 1 && <select className="sel" value={op} aria-label={L('التغيير', 'Change')} onChange={(e) => set({ ...x, op: e.target.value })}>{list.map((k) => <option key={k} value={k}>{L(...OPS[k])}</option>)}</select>}
    {p && !needsNo.has(op) && <div className="pvl-v"><ValueIn db={d.id} p={p} x={x} scope={scope} vars={vars} set={(o) => set({ p: x.p, ...(x.op ? { op: x.op } : {}), ...o })} /></div>}
    {drop && <Ib className="s" tip={L('شيل', 'Remove')} onClick={drop}><X size={14} /></Ib>}</div>
}
function Lines({ d, l, set, ...o }: { d: DbState; l: Val1[]; set: (l: Val1[]) => void; scope: Scope; vars: string[]; ops?: boolean }) {
  const add = (e: any) => pickProp(e.currentTarget, { props: d.db.props.filter(canSet) }, (p) => set([...l, { p: p.type === 'title' ? 'title' : p.id, v: p.type === 'checkbox' ? true : null }]), { skip: (p) => l.some((q) => q.p === (p.type === 'title' ? 'title' : p.id)) })
  return <>{l.map((x, i) => <Line1 key={x.p + i} d={d} x={x} {...o} skip={l.map((q) => q.p)} set={(n) => set(l.map((q, k) => (k === i ? n : q)))} drop={() => set(l.filter((_, k) => k !== i))} />)}<button className="btn sm ghost st-add" onClick={add}><Plus size={14} />{L('خانة', 'Property')}</button></>
}
/** The database a step is about, loaded when the step is shown. */
function useDbOf(id?: string): DbState | undefined {
  useT('db:' + (id || '-'))
  useEffect(() => { if (id) loadDb(id, S.views.has(id) ? id : 'none').catch(() => {}) }, [id])
  const d = id ? S.dbs.get(id) : undefined
  return d?.rows ? d : undefined
}
const DbBtn = ({ id, set }: { id?: string; set: (id: string) => void }) => { const d = useDbOf(id), pg = d?.page || (id ? S.refs.get(id) : null); return <button className={cx('btn sm line vin', !id && 'none')} onClick={(e) => pop(e.currentTarget, (close) => <PagePick kind="db" close={close} pick={(p) => set(p.id)} place={L('ابحث عن جدول', 'Search databases')} />, { w: 300 })}>{id ? <><PIcon icon={pg?.icon} kind="db" s={16} /><span className="ell" dir="auto">{titleOf(pg)}</span></> : <><Table2 size={14} />{L('اختار الجدول', 'Choose a database')}</>}</button> }
const Row = ({ t, children, top }: { t: string; children: ReactNode; top?: boolean }) => <div className={cx('st-r', top && 'top')}><span>{t}</span><div>{children}</div></div>
function Which({ db, f, set }: { db: string; f?: FilterGroup; set: (f?: FilterGroup) => void }) {
  const d = useDbOf(db)
  if (!d) return <Spin size={16} />
  const x = { db, d, props: d.db.props }
  return f?.items.length ? <div className="st-f"><GroupBox x={x} g={f} set={(g) => set(g.items.length ? g : undefined)} top /></div> : <button className="btn sm ghost st-add" onClick={(e) => pickProp(e.currentTarget, x, (p) => set({ op: 'and', items: [newLeaf(x, p)] }))}><Plus size={14} />{L('كل الصفحات، أو ضيف شرط', 'Every page, or add a rule')}</button>
}

/* ---------- one step ---------- */
function Body({ a, set, scope, vars }: { a: Action; set: (a: Action) => void; scope: Scope; vars: string[] }) {
  const own = useDbOf(scope.db), far = useDbOf(a.k === 'addPage' || a.k === 'editPages' || a.k === 'archive' ? a.db : undefined), t = { scope, vars }
  switch (a.k) {
    case 'set': return own ? <Line1 d={own} x={a} set={(x) => set({ ...x, k: 'set' } as Action)} ops {...t} /> : <Spin size={16} />
    case 'addPage': return <><Row t={L('في جدول', 'In')}><DbBtn id={a.db} set={(db) => set({ k: 'addPage', db, title: a.title, open: a.open })} /></Row>{a.db && (far ? <>
      <Row t={L('العنوان', 'Title')}><Tokens value={a.title || ''} set={(title) => set({ ...a, title })} ph={L('عنوان الصفحة الجديدة', 'Title of the new page')} {...t} /></Row>
      <Lines d={far} l={a.vals || []} set={(vals) => set({ ...a, vals })} {...t} />
      {!!far.tpls.length && <Row t={L('من قالب', 'Template')}><select className="sel" value={a.tpl || ''} onChange={(e) => set({ ...a, tpl: e.target.value || undefined })}><option value="">{L('صفحة فاضية', 'Empty page')}</option>{far.tpls.map((q) => <option key={q.id} value={q.id}>{tplName(q, a.db!)}</option>)}</select></Row>}
      {['row', 'page'].includes(scope.kind) && <Row t={L('افتحها على طول', 'Open it')}><Sw on={!!a.open} set={(open) => set({ ...a, open })} /></Row>}</> : <Spin size={16} />)}</>
    case 'editPages': return <><Row t={L('في جدول', 'In')}><DbBtn id={a.db} set={(db) => set({ k: 'editPages', db, vals: [] })} /></Row>{a.db && (far ? <><Row t={L('الصفحات', 'Pages')} top><Which db={a.db} f={a.filter} set={(filter) => set({ ...a, filter })} /></Row><Lines d={far} l={a.vals} set={(vals) => set({ ...a, vals })} ops {...t} /></> : <Spin size={16} />)}</>
    case 'notify': { const cols = scope.kind === 'every' ? [] : (own?.db.props || []).filter((p) => p.type === 'person'); return <><Row t={L('لمين', 'To')}><button className={cx('btn sm line vin', !a.to.length && !a.toProp && 'none')} onClick={(e) => pop(e.currentTarget, (close) => <PeoplePick me value={a.to} set={(to) => set({ ...a, to })} close={close} />, { w: 270 })}>{a.to.length ? <Whos l={a.to} /> : L('اختار ناس', 'Choose people')}</button>{(!!cols.length || (own && scope.kind !== 'every')) && <select className="sel" value={a.toProp || ''} onChange={(e) => set({ ...a, toProp: e.target.value || undefined })}><option value="">{L('بس', 'Only them')}</option>{cols.map((p) => <option key={p.id} value={p.id}>{L(`وكمان اللي في «${p.name}»`, `And anyone in “${p.name}”`)}</option>)}<option value="cb">{L('وكمان اللي عمل الصفحة', 'And whoever made the page')}</option></select>}</Row><Row t={L('الرسالة', 'Message')}><Tokens value={a.msg} set={(msg) => set({ ...a, msg })} ph={L('اكتب الإشعار', 'What should it say?')} {...t} /></Row></> }
    case 'mail': return <><Row t={L('لمين', 'To')}><Tokens ltr value={a.to} set={(to) => set({ ...a, to })} ph="name@example.com" {...t} /></Row><Row t={L('العنوان', 'Subject')}><Tokens value={a.subject} set={(subject) => set({ ...a, subject })} ph={L('عنوان الرسالة', 'Subject')} {...t} /></Row><Row t={L('الرسالة', 'Message')} top><Tokens multi value={a.body} set={(body) => set({ ...a, body })} ph={L('اكتب الرسالة', 'Write the message')} {...t} /></Row></>
    case 'webhook': { const h = a.headers || []; return <><Row t="URL"><input className="inp sm" dir="ltr" type="url" value={a.url} placeholder="https://" onChange={(e) => set({ ...a, url: e.target.value })} /></Row>{own && scope.kind !== 'every' && <Row t={L('البيانات', 'Values')}><button className="btn sm line vin" onClick={(e) => menu(e.currentTarget, () => own.db.props.filter((p) => p.type !== 'button').map((p): Item => ({ id: p.id, text: p.name, icon: <PropIcon p={p} />, on: !!a.props?.includes(p.id), f: () => set({ ...a, props: a.props?.includes(p.id) ? a.props.filter((q) => q !== p.id) : [...(a.props || []), p.id] }) })), { w: 250, search: true })}>{a.props?.length ? L(`${a.props.length} خانات`, `${a.props.length} properties`) : L('كل الخانات', 'All properties')}</button></Row>}{h.map((q, i) => <Row key={i} t={i ? '' : 'Headers'}><input className="inp sm" dir="ltr" value={q.k} placeholder="X-Key" onChange={(e) => set({ ...a, headers: h.map((z, k) => (k === i ? { ...z, k: e.target.value } : z)) })} /><input className="inp sm" dir="ltr" value={q.v} placeholder="value" onChange={(e) => set({ ...a, headers: h.map((z, k) => (k === i ? { ...z, v: e.target.value } : z)) })} /><Ib className="s" tip={L('شيل', 'Remove')} onClick={() => set({ ...a, headers: h.filter((_, k) => k !== i) })}><X size={14} /></Ib></Row>)}<button className="btn sm ghost st-add" onClick={() => set({ ...a, headers: [...h, { k: '', v: '' }] })}><Plus size={14} />Header</button></> }
    case 'insert': return <><Row t={L('فين', 'Where')}><select className="sel" value={a.where || (scope.kind === 'page' ? 'below' : 'bottom')} onChange={(e) => set({ ...a, where: e.target.value as 'top' })}>{([...(scope.kind === 'page' ? [['above', L('فوق الزرار', 'Above the button')], ['below', L('تحت الزرار', 'Below the button')]] : []), ['top', L('أول الصفحة', 'Top of the page')], ['bottom', L('آخر الصفحة', 'Bottom of the page')]] as [string, string][]).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Row><div className="st-ed"><LocalBody page={scope.page} blocks={a.blocks} set={(blocks) => set({ ...a, blocks })} /></div></>
    case 'open': { const url = a.url != null; return <Row t={<Seg value={url ? 'url' : 'page'} set={(k) => set(k === 'url' ? { k: 'open', url: '' } : { k: 'open' })} list={[['page', L('صفحة', 'Page')], ['url', L('لينك', 'Link')]]} /> as any}>{url ? <Tokens ltr value={a.url!} set={(u) => set({ k: 'open', url: u })} ph="https://" {...t} /> : <button className={cx('btn sm line vin', !a.page && 'none')} onClick={(e) => pop(e.currentTarget, (close) => <PagePick close={close} pick={(p) => set({ k: 'open', page: p.id })} />, { w: 300 })}>{a.page ? <PageTag id={a.page} link={false} /> : L('اختار صفحة', 'Choose a page')}</button>}</Row> }
    case 'confirm': return <><Row t={L('السؤال', 'Question')}><input className="inp sm" dir="auto" value={a.msg} placeholder={L('متأكد إنك عايز تكمل؟', 'Are you sure?')} onChange={(e) => set({ ...a, msg: e.target.value })} /></Row><Row t={L('الزراير', 'Buttons')}><input className="inp sm" dir="auto" value={a.yes || ''} placeholder={L('أيوه', 'Continue')} onChange={(e) => set({ ...a, yes: e.target.value })} /><input className="inp sm" dir="auto" value={a.no || ''} placeholder={L('لأ', 'Cancel')} onChange={(e) => set({ ...a, no: e.target.value })} /></Row></>
    case 'archive': return <><Row t={L('إيه اللي يتنقل', 'What')}><Seg value={a.db ? 'db' : 'me'} set={(k) => set(k === 'db' ? { k: 'archive', db: scope.db || '' } : { k: 'archive' })} list={[...(scope.kind === 'every' ? [] : [['me', L('الصفحة دي', 'This page')] as ['me', string]]), ['db', L('صفحات من جدول', 'Pages in a database')]]} />{a.db != null && <DbBtn id={a.db} set={(db) => set({ k: 'archive', db })} />}</Row>{a.db && <Row t={L('الصفحات', 'Pages')} top><Which db={a.db} f={a.filter} set={(filter) => set({ ...a, filter })} /></Row>}</>
    case 'task': return <Row t={L('المهمة', 'Task')}><Tokens value={a.title} set={(title) => set({ ...a, title })} ph={L('اسم المهمة', 'Name of the task')} {...t} /></Row>
    case 'agent': return <><Row t={L('المساعد', 'Agent')}><button className={cx('btn sm line vin', !a.id && 'none')} onClick={(e) => { const l = bots(); menu(e.currentTarget, l.length ? l.map((b): Item => ({ id: b.id, text: b.name, desc: b.about || undefined, icon: <Face id={b.id} s={22} tip={false} />, on: b.id === a.id, f: () => set({ ...a, id: b.id }) })) : [{ text: L('مفيش مساعد شغّال تقدر تستخدمه', 'There is no agent you can use yet'), desc: L('اعمل واحد من صفحة المساعد', 'Make one on the assistant’s page'), icon: <Bot />, off: true }], { w: 280 }) }}>{a.id ? <><Face id={a.id} s={18} tip={false} /><span className="ell"><bdi>{nameOf(a.id)}</bdi></span></> : L('اختار مساعد', 'Choose an agent')}<ChevronDown size={13} /></button></Row>
      <Row t={L('تقوله إيه', 'Tell it')} top><Tokens multi value={a.note || ''} set={(note) => set({ ...a, note })} ph={L('اختياري. شغلانته عنده، وده كلام زيادة للخطوة دي', 'Optional. It knows its job, this is something extra for this step')} {...t} /></Row></>
    case 'var': return <Row t={L('الاسم', 'Name')}><input className="inp sm" dir="auto" style={{ width: 130, flex: 'none' }} value={a.name} placeholder="total" onChange={(e) => set({ ...a, name: e.target.value.replace(/[^\p{L}\p{N}_]/gu, '_').replace(/^\d+/, '') })} /><button className={cx('btn sm line vin f', !a.f && 'none')} onClick={(e) => openFormula(e.currentTarget, scope, a.f, vars, (f) => set({ ...a, f }))}><SquareFunction size={14} /><span className="ell" dir="ltr">{a.f ? toShown(a.f, propsOf(scope.db)) : L('اكتب المعادلة', 'Write the formula')}</span></button></Row>
  }
}
const start = (k: K, s: Scope): Action => {
  switch (k) {
    case 'set': return { k, p: '' }
    case 'addPage': return { k, db: '', vals: [] }
    case 'editPages': return { k, db: s.db || '', vals: [] }
    case 'notify': return { k, to: s.kind === 'every' ? [S.me.id] : [], msg: '' }
    case 'mail': return { k, to: '', subject: '', body: '' }
    case 'webhook': return { k, url: '' }
    case 'insert': return { k, blocks: [], where: s.kind === 'page' ? 'below' : 'bottom' }
    case 'open': return { k }
    case 'confirm': return { k, msg: '' }
    case 'archive': return s.kind === 'every' ? { k, db: s.db || '' } : { k }
    case 'task': return { k, title: s.kind === 'every' ? '' : '{{title}}' }
    case 'agent': return { k, id: '' }
    default: return { k: 'var', name: 'x', f: '' }
  }
}
/** What stops a step from working, if anything. */
export function lacks(a: Action): boolean {
  switch (a.k) {
    case 'set': return !a.p || (!needsNo.has(a.op || 'set') && !a.f && a.op !== undefined && ['add', 'remove', 'inc'].includes(a.op) && (a.v == null || a.v === '' || (Array.isArray(a.v) && !a.v.length)))
    case 'addPage': return !a.db
    case 'editPages': return !a.db || !a.vals.length
    case 'notify': return !a.to.length && !a.toProp
    case 'mail': return !a.to.trim() || !(a.subject + a.body).trim()
    case 'webhook': return !/^https?:\/\/\S+$/.test(a.url)
    case 'open': return !a.page && !a.url
    case 'archive': return a.db === ''
    case 'task': return !a.title.trim()
    case 'agent': return !a.id
    case 'var': return !a.name || !a.f
  }
  return false
}
/** The list of steps, in order. */
export function Acts({ list, set, scope, show }: { list: Action[]; set: (l: Action[]) => void; scope: Scope; show?: boolean }) {
  const keys = useRef<number[]>([]), n = useRef(0)
  while (keys.current.length < list.length) keys.current.push(++n.current)
  keys.current.length = list.length
  const reorder = (f: (l: { a: Action; k: number }[]) => { a: Action; k: number }[]) => { const l = f(list.map((a, i) => ({ a, k: keys.current[i] }))); keys.current = l.map((q) => q.k); set(l.map((q) => q.a)) }
  const at = (i: number, a: Action) => set(list.map((q, k) => (k === i ? a : q)))
  const kinds = KINDS.filter(([k]) => !NOT[scope.kind].includes(k) && (k !== 'task' || S.pub?.tasks) && (k !== 'agent' || aiOn()) && (k !== 'set' || scope.db))
  const add = (el: Element) => menu(el, kinds.map(([k, I, ar, en, da, de]): Item => ({ id: k, text: L(ar, en), desc: L(da, de) || undefined, icon: <I />, f: () => set([...list, start(k, scope)]) })), { w: 290 })
  return <div className="steps">{list.map((a, i) => {
    const [, I, ar, en] = kindOf(a.k)
    return <section key={keys.current[i]} className={cx('step', show && lacks(a) && 'lacks')} data-k={keys.current[i]}>
      <header>{list.length > 1 && <span className="gr" onPointerDown={(e) => dragLine(e, '.step', (f, t, after) => reorder((l) => { const m = l.find((q) => String(q.k) === f)!, o = l.filter((q) => q !== m); o.splice(o.findIndex((q) => String(q.k) === t) + (after ? 1 : 0), 0, m); return o }))}><GripVertical size={14} /></span>}<I size={16} /><b>{L(ar, en)}</b><span className="sp" /><Ib className="s" tip={L('خيارات', 'Options')} onClick={(e: any) => menu(e.currentTarget, [...(i ? [{ text: L('طلعها فوق', 'Move up'), icon: <ArrowUp />, f: () => reorder((l) => [...l.slice(0, i - 1), l[i], l[i - 1], ...l.slice(i + 1)]) }] : []), ...(i < list.length - 1 ? [{ text: L('نزلها تحت', 'Move down'), icon: <ArrowDown />, f: () => reorder((l) => [...l.slice(0, i), l[i + 1], l[i], ...l.slice(i + 2)]) }] : []), { text: L('كرر', 'Duplicate'), icon: <Copy />, f: () => { reorder((l) => [...l.slice(0, i + 1), { a: structuredClone(a), k: ++n.current }, ...l.slice(i + 1)]) } }, { text: L('امسح', 'Delete'), icon: <Trash2 />, danger: true, f: () => reorder((l) => l.filter((_, k) => k !== i)) }], { w: 180 })}><MoreHorizontal size={16} /></Ib></header>
      <div className="step-b"><Body a={a} set={(q) => at(i, q)} scope={scope} vars={list.slice(0, i).flatMap((q) => (q.k === 'var' && q.name ? [q.name] : []))} /></div>
    </section>
  })}<button className="fb-add" onClick={(e) => add(e.currentTarget)}><Plus size={17} />{list.length ? L('خطوة تانية', 'Another step') : L('ضيف خطوة', 'Add a step')}</button></div>
}
/** One step, in a few words. */
export function sayAct(a: Action, scope: Scope): string {
  const own = propsOf(scope.db), [, , ar, en] = kindOf(a.k), name = L(ar, en), far = 'db' in a && a.db ? titleOf(S.dbs.get(a.db)?.page || S.refs.get(a.db)) : ''
  switch (a.k) {
    case 'set': { const p = own.find((q) => q.id === a.p || (a.p === 'title' && q.type === 'title')); if (!p) return name; return a.op === 'clear' ? L(`فضي ${iso(p.name)}`, `clear ${iso(p.name)}`) : a.op === 'toggle' ? L(`اعكس ${iso(p.name)}`, `toggle ${iso(p.name)}`) : a.op === 'add' ? L(`ضيف ${iso(valueText(p, a, scope))} على ${iso(p.name)}`, `add ${iso(valueText(p, a, scope))} to ${iso(p.name)}`) : a.op === 'remove' ? L(`شيل ${iso(valueText(p, a, scope))} من ${iso(p.name)}`, `remove ${iso(valueText(p, a, scope))} from ${iso(p.name)}`) : a.op === 'inc' ? L(`زود ${iso(p.name)} بـ ${iso(valueText(p, a, scope))}`, `raise ${iso(p.name)} by ${iso(valueText(p, a, scope))}`) : L(`خلي ${iso(p.name)} ${iso(valueText(p, a, scope))}`, `set ${iso(p.name)} to ${iso(valueText(p, a, scope))}`) }
    case 'addPage': return L(`اعمل صفحة في ${iso(far)}`, `add a page to ${iso(far)}`)
    case 'editPages': return L(`عدّل صفحات في ${iso(far)}`, `edit pages in ${iso(far)}`)
    case 'notify': { const to = [...a.to.map((q) => (q === 'me' ? L('اللي عملها', 'whoever did it') : nameOf(q))), ...(a.toProp === 'cb' ? [L('اللي عمل الصفحة', 'whoever made it')] : a.toProp ? [own.find((p) => p.id === a.toProp)?.name || ''] : [])]; return L(`ابعت إشعار لـ ${to.map(iso).join('، ')}`, `notify ${to.map(iso).join(', ')}`) }
    case 'mail': return L(`ابعت إيميل لـ ${iso(say(a.to, scope.db))}`, `email ${iso(say(a.to, scope.db))}`)
    case 'webhook': { let h = a.url; try { h = new URL(a.url).host } catch { /* not finished yet */ } return L(`ابعت البيانات لـ ${iso(h)}`, `send the values to ${iso(h)}`) }
    case 'archive': return far ? L(`انقل صفحات من ${iso(far)} للمهملات`, `move pages from ${iso(far)} to trash`) : L('انقل الصفحة للمهملات', 'move the page to trash')
    case 'task': return L(`اعمل مهمة: ${iso(say(a.title, scope.db))}`, `make a task: ${iso(say(a.title, scope.db))}`)
    case 'agent': return L(`شغّل ${iso(nameOf(a.id))}`, `run ${iso(nameOf(a.id))}`)
    case 'var': return L(`احسب ${iso(a.name)}`, `work out ${iso(a.name)}`)
    default: return lang === 'ar' ? name : name.toLowerCase()
  }
}

/* ---------- the window behind a button ---------- */
export interface Btn { label?: string; icon?: any; c?: string; acts?: Action[]; page: string; db?: string }
type Hooked = Extract<Action, { k: 'webhook' }>
/** Everyone who reads a page receives its whole text, so a button there holds only the site of a webhook. The full address and its keys come from the server for whoever changes them, and go back there. */
const takeHooks = (l: Action[]) => Promise.all(l.map(async (a) => (a.k === 'webhook' && a.hook ? { ...a, ...((await call('hook.get', { id: a.hook }).catch(() => null)) || {}) } : a)))
const putHooks = (l: Action[], was: Action[], page: string) => Promise.all(l.map(async (a): Promise<Action> => {
  if (a.k !== 'webhook' || lacks(a)) return a
  const { headers, ...rest } = a, old = (was as Hooked[]).find((x) => x.hook && x.hook === a.hook)
  let hook = old?.url === a.url && JSON.stringify(old.headers || []) === JSON.stringify(headers || []) ? old.hook : undefined
  // One that could not be saved keeps its earlier address, or waits to be written again.
  if (!hook) try { hook = (await call('hook.put', { page, url: a.url, headers })).id } catch (e) { oops(e); if (!old) return { ...rest, url: '' }; hook = old.hook }
  return { ...rest, url: new URL(a.url).origin, hook }
}))
export async function buttonWin(b: Btn, set: (v: { label: string; icon?: any; c?: string; acts: Action[] }) => void) {
  const acts = b.db ? b.acts || [] : await takeHooks(b.acts || [])
  // A button in the text of a row can use the row's columns too.
  const up = b.db || (S.pages.get(b.page)?.parent && S.dbs.has(S.pages.get(b.page)!.parent!) ? S.pages.get(b.page)!.parent! : undefined)
  const now = { v: { label: b.label || '', icon: b.icon, c: b.c, acts } }, was = JSON.stringify(now.v)
  const save = async () => { if (JSON.stringify(now.v) !== was) set(b.db ? now.v : { ...now.v, acts: await putHooks(now.v.acts, acts, b.page) }) }
  modal((close) => <ButtonWin now={now} scope={{ db: up, page: b.page, kind: b.db ? 'row' : 'page' }} icons={!b.db} close={close} />, { cls: 'mid stw', onClose: save })
}
function ButtonWin({ now, scope, icons, close }: { now: { v: any }; scope: Scope; icons: boolean; close: () => void }) {
  const [v, setV] = useState(now.v), put = (o: any) => { now.v = { ...now.v, ...o }; setV(now.v) }
  return <><header className="wh"><b className="sp">{L('الزرار', 'Button')}</b><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header>
    <div className="wb"><div className="row bt-h">{icons && <button className="ib line" aria-label={L('أيقونة الزرار', 'Button icon')} onClick={(e) => pickIcon(e.currentTarget, (icon) => put({ icon }), { page: scope.page })}>{v.icon ? <PIcon icon={v.icon} s={18} /> : <MousePointerClick size={17} />}</button>}<input className="inp" dir="auto" autoFocus={!v.label} value={v.label} placeholder={L('الكلام اللي على الزرار', 'Label')} onChange={(e) => put({ label: e.target.value })} onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()} /><button className="btn line" aria-label={L('اللون', 'Colour')} onClick={(e) => menu(e.currentTarget, COLORS.map((c): Item => ({ text: cname(c), icon: <span className={cx('odot c-' + c, c === 'default' && 'hollow')} />, on: (v.c || 'default') === c, f: () => put({ c }) })), { w: 170 })}><span className={cx('odot c-' + (v.c || 'default'), (v.c || 'default') === 'default' && 'hollow')} />{cname(v.c || 'default')}</button></div>
      <h6>{L('لما حد يدوس عليه', 'When it is clicked')}</h6><Acts list={v.acts} set={(acts) => put({ acts })} scope={scope} /></div>
    <footer className="wf"><span className="sp" /><button className="btn main" onClick={close}>{L('تمام', 'Done')}</button></footer></>
}
