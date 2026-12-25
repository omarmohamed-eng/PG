// How a value looks in a cell, card or page, and the small window that changes it.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, BadgeCheck, Bell, Check, Download, ExternalLink, FileText, GripVertical, MapPin, MoreHorizontal, MousePointerClick, Plus, Search, Trash2, TriangleAlert, Upload, X } from 'lucide-react'
import { COLORS, type FileVal, type Opt, type PlaceVal, type Prop, type Row } from '../../../shared/types.ts'
import { readPlace, shortLink } from '../../../shared/place.ts'
import { fold, optOf, rawValue } from '../../../shared/engine.ts'
import { fmtDate, toWall, wallDay, wallTime } from '../../../shared/dates.ts'
import { parseNumber, showNumber } from '../../../shared/numbers.ts'
import { safeLink } from '../../../shared/schema.ts'
import { call, pickFiles, upload } from '../api.ts'
import { env, loadDb, nameOf, oops, putRow, refOf, S, toast, tryIt, UNTITLED, useT, type Ref } from '../store.ts'
import { errText, fname, L, lang, size, when } from '../i18n.ts'
import { ask, bots, cx, drag, Face, Ib, menu, onPhone, people, PIcon, pop, Spin, Tag, touch, type Anchor, type Item } from '../ui.tsx'
import { cname, DatePick, PeoplePick, readDate } from '../pickers.tsx'
import { openPage } from '../route.ts'
import { addOpt, rowOf, setProp, setVal, setVals } from './core.tsx'
import { PropIcon, TEXTY } from './types.tsx'

/* ---------- showing ---------- */
const LINKS = /(https?:\/\/[^\s<>"]+|(?<![\w@])[\w.+-]+@[\w-]+\.[\w.]+)/g
/** Text whose web and email addresses can be clicked. */
export function Txt({ s }: { s: string }) {
  if (!/https?:|@/.test(s)) return <>{s}</>
  return <>{s.split(LINKS).map((t, i) => (i % 2 ? <a key={i} className="vl" href={t.startsWith('http') ? t : 'mailto:' + t} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()}>{t}</a> : t))}</>
}
const host = (u: string) => { try { const x = new URL(safeLink(u)); return (x.hostname.replace(/^www\./, '') + (x.pathname === '/' ? '' : x.pathname) + x.search).slice(0, 300) } catch { return u } }
export const Num = ({ n, num }: { n: number; num?: Prop['num'] }) => {
  const t = showNumber(n, num?.fmt, num?.dec, lang)
  if (!num?.show || num.show === 'number') return <bdi className="num">{t}</bdi>
  const k = Math.max(0, Math.min(1, n / (num.max || (num.fmt === 'percent' ? 1 : 100)))), c = 'c-' + (num.color || 'green')
  return <span className={cx('nb', c)}>{!num.hideNum && <bdi className="num">{t}</bdi>}{num.show === 'ring' ? <svg viewBox="0 0 20 20" width="18" height="18"><circle cx="10" cy="10" r="8" fill="none" stroke="var(--soft2)" strokeWidth="3.6" /><circle cx="10" cy="10" r="8" fill="none" stroke="var(--td)" strokeWidth="3.6" strokeDasharray={`${k * 50.27} 60`} transform="rotate(-90 10 10)" strokeLinecap={k > 0.02 ? 'round' : 'butt'} /></svg> : <i><b style={{ width: k * 100 + '%' }} /></i>}</span>
}
export const Box = ({ on, set, off, s }: { on: boolean; set?: (v: boolean) => void; off?: boolean; s?: number }) => <button type="button" className={cx('cbx', on && 'on')} role="checkbox" aria-checked={on} disabled={off || !set} style={s ? { width: s, height: s } : undefined} onClick={(e) => { e.stopPropagation(); set?.(!on) }}>{on && <Check size={12} strokeWidth={3.2} />}</button>
export const PersonTag = ({ id, name }: { id: string; name?: string }) => <span className="vp"><Face id={id} s={20} tip={false} /><span className="ell" dir="auto">{name || nameOf(id)}</span></span>
export function PageTag({ id, link = true }: { id: string; link?: boolean }) {
  useT('page:' + id)
  const p: Ref | undefined = env().page(id) as any || refOf(id)
  const off = !p || (p as any).none
  return <span className={cx('vr', off && 'gone')} onClick={link && !off ? (e) => { e.stopPropagation(); openPage(id, e) } : undefined}><PIcon icon={p?.icon} s={16} /><span className="ell" dir="auto">{!p ? '…' : off ? L('صفحة مش متاحة', 'Not available') : p.title || UNTITLED()}</span></span>
}
const isPic = (f: FileVal) => /^image\//.test(f.mime || '') || /\.(png|jpe?g|gif|webp|svg|avif)(\?|$)/i.test(f.url)
const FileTag = ({ f, big }: { f: FileVal; big?: boolean }) => <a className={cx('vf1', isPic(f) && 'pic', big && 'big')} href={f.url} target="_blank" rel="noopener" data-tip={fname(f.name)} onClick={(e) => e.stopPropagation()}>{isPic(f) ? <img src={f.url} alt={f.name} loading="lazy" /> : <><FileText size={14} /><span className="ell" dir="auto">{fname(f.name)}</span></>}</a>
/** A worked-out value: text, number, date, person, page, styled text, or a list of them. */
export function Fv({ v, p }: { v: any; p?: Partial<Prop> }): ReactNode {
  const e = env()
  if (v == null || v === '') return null
  if (typeof v === 'number') return <Num n={v} num={p?.num} />
  if (typeof v === 'boolean') return <Box on={v} off />
  if (typeof v === 'string') { const o = p?.opts?.find((q) => q.name === v); return o ? <Tag c={o.color} dot={p?.type === 'status'}>{o.name}</Tag> : <Txt s={v} /> }
  if (Array.isArray(v)) { const plain = v.every((x) => typeof x === 'string' && !p?.opts?.some((o) => o.name === x)); return plain ? <Txt s={v.join(', ')} /> : <span className="vs">{v.slice(0, 60).map((x, i) => <span key={i}><Fv v={x} p={p} />{typeof x === 'number' && i < v.length - 1 && ','}</span>)}</span> }
  switch (v.k) {
    case 'date': { const f = v.t ? wallTime : wallDay; return <bdi>{fmtDate({ s: f(v.s), ...(v.e != null ? { e: f(v.e) } : {}) }, e.now, lang, p?.date)}</bdi> }
    case 'person': return <PersonTag id={v.id} name={v.name} />
    case 'page': return <PageTag id={v.id} />
    case 'rich': return <span>{v.parts.map((x: any, i: number) => { const cls = cx(x.b && 'fb', x.i && 'fi', x.u && 'fu', x.s && 'fs', x.col && 'fg-' + x.col, x.bg && 'bg-' + x.bg + ' fbg'); const t = x.c ? <code>{x.x}</code> : x.x; return x.href ? <a key={i} className={cx('vl', cls)} href={x.href} target="_blank" rel="noopener" onClick={(ev) => ev.stopPropagation()}>{t}</a> : <span key={i} className={cls}>{t}</span> })}</span>
    case 'err': return <span className="ferr" data-tip={errText(v.code)}><TriangleAlert size={14} />{L('خطأ', 'Error')}</span>
  }
  return v.name ? <>{v.name}</> : null
}
/** One value, drawn the way its column asks. */
export const Val = memo(function Val({ p, r, db, may, link = true, near }: { p: Prop; r: Row; db: string; may?: boolean; link?: boolean; near?: boolean }): ReactNode {
  const v: any = rawValue(p, r), e = env()
  switch (p.type) {
    case 'title': return <span className="vt" dir="auto">{r.title || <i className="dim">{UNTITLED()}</i>}</span>
    case 'checkbox': return <Box on={!!v} set={may ? (n) => setVal(db, r.id, p, n) : undefined} off={!may} />
    case 'button': return <RowButton p={p} r={r} may={may} />
    case 'verification': return r.verify ? <span className={cx('vv', !v && 'old')}><BadgeCheck size={16} />{v ? L('موثقة', 'Verified') : L('التوثيق خلص', 'Expired')}</span> : null
  }
  if (v == null || v === '') return null
  switch (p.type) {
    case 'number': return <Num n={v} num={p.num} />
    case 'select': { const o = optOf(p, v); return o ? <Tag c={o.color}>{o.name}</Tag> : null }
    case 'status': { const o = optOf(p, v); return o ? <Tag c={o.color} dot>{o.name}</Tag> : null }
    case 'multi': return <span className="vs">{(v as string[]).map((q) => { const o = optOf(p, q); return o && <Tag key={q} c={o.color}>{o.name}</Tag> })}</span>
    case 'date': return <span className="vd"><bdi>{fmtDate(v, e.now, lang, near ? { ...p.date, near } : p.date)}</bdi>{v.rem && <Bell size={12} />}</span>
    case 'created_time': case 'edited_time': return <span className="vd"><bdi>{fmtDate({ s: wallTime(toWall(v.ts, e.tz)) }, e.now, lang, p.date)}</bdi></span>
    case 'person': case 'created_by': case 'edited_by': return <span className="vs">{(v as string[]).map((q) => <PersonTag key={q} id={q} />)}</span>
    case 'files': return <span className="vs">{(v as FileVal[]).map((f, i) => <FileTag key={i} f={f} />)}</span>
    case 'relation': return <span className="vs">{(v as string[]).map((q) => <PageTag key={q} id={q} link={link} />)}</span>
    case 'url': return <a className="vl" dir="ltr" href={safeLink(v)} target="_blank" rel="noopener" onClick={(ev) => ev.stopPropagation()}>{host(v)}</a>
    case 'email': return <a className="vl" dir="ltr" href={'mailto:' + v} onClick={(ev) => ev.stopPropagation()}>{v}</a>
    case 'phone': return <a className="vl" dir="ltr" href={'tel:' + String(v).replace(/\s/g, '')} onClick={(ev) => ev.stopPropagation()}>{v}</a>
    case 'uid': return <span className="num mut">{p.uid?.prefix ? p.uid.prefix + '-' : ''}{v}</span>
    case 'place': return <span className="vr"><MapPin size={14} /><span className="ell" dir="auto">{v.name || v.addr}</span></span>
    case 'formula': return <Fv v={v} p={p} />
    case 'rollup': return <Fv v={v} p={typeof v === 'number' && (p.rollup?.show || p.rollup?.fn.startsWith('percent')) ? { num: { fmt: p.rollup.fn.startsWith('percent') ? 'percent' : p.far?.num?.fmt || p.num?.fmt, show: p.rollup.show, color: p.rollup.color, max: p.rollup.max } } : p.far} />
    default: return <span dir="auto"><Txt s={String(v)} /></span>
  }
})
/** Runs a button's steps, asking first where one of them says to. */
export async function runActs(acts: any[], args: any): Promise<void> {
  for (const x of acts || []) if (x.k === 'confirm' && !(await ask({ title: x.msg || L('تأكيد', 'Are you sure?'), yes: x.yes, no: x.no }))) return
  try { const o = await call('button.run', args); if (o.open) openPage(o.open); else if (o.url) window.open(safeLink(o.url), '_blank', 'noopener'); else toast(L('تم', 'Done')) } catch (e) { oops(e) }
}
function RowButton({ p, r, may }: { p: Prop; r: Row; may?: boolean }) {
  const [busy, setBusy] = useState(false)
  const c = p.button?.color
  return <button className={cx('btn sm line rb c-' + (c || 'default'), c && c !== 'default' && 'tint')} disabled={busy || !may} onClick={async (e) => { e.stopPropagation(); if (!p.button?.actions?.length) { toast(L('الزرار ده لسه مالوش خطوات. ضيفها من إعدادات العمود.', 'This button has no steps yet. Add them in the column settings.')); return } setBusy(true); await runActs(p.button.actions, { page: r.id, prop: p.id }); setBusy(false) }}>{busy ? <Spin size={13} /> : <MousePointerClick size={13} />}<span className="ell" dir="auto">{p.button?.label || p.name}</span></button>
}

/* ---------- changing ---------- */
export type Dir = 'down' | 'up' | 'next' | 'prev' | 'stay'
export interface EditO { db: string; p: Prop; r: Row; el: Anchor; may?: boolean; mayDb?: boolean; init?: string; done?: (d: Dir) => void; over?: boolean; ids?: string[] }
/** Opens the right window for a column. Says whether there was one. */
export function editCell(o: EditO): boolean {
  const { db, p, r, el } = o
  if (!o.may) return false
  const ids = o.ids?.length ? o.ids : [r.id]
  const put = (v: any) => { if (ids.length === 1) setVal(db, ids[0], p, v); else setVals(db, ids.map((id) => ({ id, props: { [p.type === 'title' ? 'title' : p.id]: v } }))) }
  const now: any = p.type === 'title' ? r.title : r.props?.[p.id]
  const end = () => o.done?.('stay')
  if (p.type === 'checkbox') { put(!now); return true }
  if (TEXTY.has(p.type)) { pop(el, (close) => <TextEdit p={p} v={now == null ? '' : String(p.type === 'number' && p.num?.fmt === 'percent' ? +(now * 100).toFixed(8) : now)} init={o.init} set={(t) => put(p.type === 'number' ? numFrom(t, p) : t)} close={close} done={o.done} />, { over: o.over !== false, match: true, w: 240, cls: onPhone() ? 'cell-ed' : 'mini cell-ed', onClose: end }); return true }
  switch (p.type) {
    case 'select': case 'status': case 'multi': pop(el, (close) => <OptPick db={db} p={p} value={now == null ? [] : Array.isArray(now) ? now : [now]} init={o.init} set={(v) => put(p.type === 'multi' ? v : v[0] ?? null)} close={close} mayDb={o.mayDb} />, { over: o.over !== false, w: 280, onClose: end }); return true
    case 'date': pop(el, (close) => <DatePick value={now} set={put} close={close} />, { onClose: end }); return true
    case 'person': pop(el, (close) => <PeoplePick crew value={now || []} one={p.person?.limit === 1} set={(v) => put(v)} close={close} />, { w: 270, onClose: end }); return true
    case 'relation': pop(el, (close) => <RelPick db={db} p={p} r={r} value={now || []} set={put} close={close} />, { w: 340, over: o.over !== false, onClose: end }); return true
    case 'files': pop(el, () => <FilesPick db={db} p={p} id={r.id} put={put} />, { w: 330, onClose: end }); return true
    case 'place': pop(el, (close) => <PlacePick value={now} set={put} close={close} />, { w: 330, onClose: end }); return true
    case 'formula': if (o.mayDb) import('./formula.tsx').then((m) => m.formulaPop(el, db, p, r.id)); return true
    case 'rollup': if (o.mayDb) import('./propmenu.tsx').then((m) => m.editProp(el, { db }, p.id)); return true
    case 'verification': if (o.mayDb) menu(el, verifyItems(r), { w: 230 }); return true
  }
  return false
}
const numFrom = (t: string, p: Prop) => { const n = parseNumber(t); return n == null ? null : p.num?.fmt === 'percent' && !/%/.test(t) ? n / 100 : n }
/** What someone typed or pasted, as a value of the column. Names are matched by the server where it says so. */
export function fromText(p: Prop, t: string): any {
  const s = t.trim()
  if (!s) return p.type === 'checkbox' ? false : null
  switch (p.type) {
    case 'number': return numFrom(s, p)
    case 'multi': return s.split(/\s*[,،]\s*/).filter(Boolean)
    case 'date': { const [a, b] = s.split(/\s*(?:→|->| to )\s*/); const x = readDate(a, env().now), y = b ? readDate(b, env().now) : null; return x ? { s: x, ...(y ? { e: y } : {}) } : null }
    case 'person': { const l = s.split(/\s*[,،]\s*/).map(fold); return [...people().filter((u) => l.includes(fold(u.name)) || l.includes(u.email)), ...bots().filter((b) => l.includes(fold(b.name)))].map((u) => u.id) }
    case 'relation': { const l = s.split(/\s*[,،]\s*/).map(fold); return [...(S.dbs.get(p.relation?.db || '')?.rows?.values() || [])].filter((r) => l.includes(fold(r.title))).map((r) => r.id) }
    case 'files': return /^(https?:|\/f\/)/.test(s) ? [{ url: s, name: s.split('/').pop() || s }] : null
    case 'place': return null
    default: return t
  }
}
function TextEdit({ p, v, init, set, close, done }: { p: Prop; v: string; init?: string; set: (t: string) => void; close: () => void; done?: (d: Dir) => void }) {
  const [t, setT] = useState(init ?? v)
  const ref = useRef<HTMLTextAreaElement>(null), last = useRef(t)
  last.current = t
  useLayoutEffect(() => { const e = ref.current!; e.style.height = '0'; e.style.height = e.scrollHeight + 'px' }, [t])
  useEffect(() => { const e = ref.current!; e.focus({ preventScroll: true }); e.setSelectionRange(init != null ? 9e9 : 0, 9e9); return () => { if (last.current !== v) set(last.current) } }, [])
  // A phone shows it above the keyboard, under the name of its column. Its Enter key makes a new line where a text can have more than one.
  const small = onPhone(), box = <textarea ref={ref} rows={1} className="ted" enterKeyHint={small && p.type === 'text' ? 'enter' : 'done'} dir={['url', 'email', 'phone', 'number'].includes(p.type) ? 'ltr' : 'auto'} inputMode={p.type === 'number' ? 'decimal' : p.type === 'email' ? 'email' : p.type === 'phone' ? 'tel' : p.type === 'url' ? 'url' : undefined} value={t} onChange={(e) => setT(p.type === 'title' ? e.target.value.replace(/[\r\n]+/g, ' ') : e.target.value)} onKeyDown={(e) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter' && !e.shiftKey && !(small && p.type === 'text')) { e.preventDefault(); close(); done?.('down') } else if (e.key === 'Tab') { e.preventDefault(); close(); done?.(e.shiftKey ? 'prev' : 'next') }
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); close() }
  }} />
  return small ? <div className="ted-p"><div className="row"><PropIcon p={p} s={15} /><span className="ell sp" dir="auto">{p.name}</span><button className="btn sm main" onClick={close}>{L('تم', 'Done')}</button></div>{box}</div> : box
}

/* ---------- choices ---------- */
const GROUPS: [string, string, string][] = [['todo', 'لسه', 'To-do'], ['doing', 'شغالة', 'In progress'], ['done', 'خلصت', 'Complete']]
export function OptPick({ db, p: p0, value, set, close, mayDb, init, plain }: { db: string; p: Prop; value: string[]; set: (v: string[]) => void; close: () => void; mayDb?: boolean; init?: string; plain?: boolean }) {
  useT('db:' + db)
  const p = S.dbs.get(db)?.db.props.find((x) => x.id === p0.id) || p0
  const [v, setV] = useState(value), [q, setQ] = useState(init || ''), [at, setAt] = useState(0)
  const one = p.type !== 'multi', opts = p.opts || [], f = fold(q.trim())
  const put = (n: string[]) => { setV(n); set(n) }
  const pick = (id: string) => { setQ(''); if (one) { put([id]); close() } else put(v.includes(id) ? v.filter((x) => x !== id) : [...v, id]) }
  const hits = opts.filter((o) => !f || fold(o.name).includes(f))
  const groups = p.type === 'status' && !f ? GROUPS.map(([k, ar, en]) => ({ k, name: L(ar, en), l: hits.filter((o) => (o.group || 'todo') === k) })).filter((g) => g.l.length) : [{ k: '', name: '', l: hits }]
  const flat = groups.flatMap((g) => g.l)
  const make = !plain && !!f && !opts.some((o) => fold(o.name) === f)
  const create = async () => { const o = await addOpt(db, p, q); if (o) pick(o.id) }
  const key = (e: React.KeyboardEvent) => {
    const n = flat.length + (make ? 1 : 0)
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => (a + 1) % n) } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => (a - 1 + n) % n) } else if (e.key === 'Enter') { e.preventDefault(); if (flat[at]) pick(flat[at].id); else if (make) create(); else close() } else if (e.key === 'Backspace' && !q && v.length) put(v.slice(0, -1)); else if (e.key === 'Tab') { e.preventDefault(); close() }
    if (e.key !== 'Escape') e.stopPropagation()
  }
  const row = (o: Opt, n: number) => <div key={o.id} className={cx('mi opt', n === at && 'at')} data-o={o.id} onPointerMove={() => n !== at && setAt(n)} onClick={() => pick(o.id)}>
    {mayDb && !f && <span className="gr" onPointerDown={(e) => { e.stopPropagation(); dragOpt(e, db, p, o.id) }}><GripVertical size={14} /></span>}
    <span className="mtx"><span><Tag c={o.color} dot={p.type === 'status'}>{o.name}</Tag></span></span>{v.includes(o.id) && <Check size={15} className="mck" />}
    {mayDb && <button className="ib s" aria-label={L('عدّل الاختيار', 'Edit option')} onClick={(e) => { e.stopPropagation(); optPop(e.currentTarget, db, p.id, o.id) }}><MoreHorizontal size={15} /></button>}
  </div>
  let n = 0
  return <div className="menu opick"><div className="oin" onClick={(e) => (e.currentTarget.lastElementChild as HTMLElement).focus()}>{v.map((id) => { const o = optOf(p, id); return o && <Tag key={id} c={o.color} dot={p.type === 'status'}>{o.name}<button aria-label={L('شيل', 'Remove')} onClick={(e) => { e.stopPropagation(); put(v.filter((x) => x !== id)) }}><X size={11} /></button></Tag> })}<input autoFocus={!touch || !opts.length} value={q} dir="auto" placeholder={v.length ? '' : L('اختار أو اكتب جديد', 'Pick one or type a new one')} onChange={(e) => { setQ(e.target.value); setAt(0) }} onKeyDown={key} /></div>
    <div className="mlist olist">{!f && !flat.length && <div className="mempty">{L('اكتب اسم أول اختيار ودوس Enter', 'Type the first option and press Enter')}</div>}{groups.map((g) => <div key={g.k}>{g.name && <div className="mhead">{g.name}</div>}{g.l.map((o) => row(o, n++))}</div>)}
      {make && <div className={cx('mi', at === flat.length && 'at')} onPointerMove={() => setAt(flat.length)} onClick={create}><span className="mic"><Plus size={16} /></span><span className="mtx"><span>{L('اعمل ', 'Create ')}<Tag c="gray">{q.trim()}</Tag></span></span></div>}</div></div>
}
/** Dragging a choice to a new place in the list. */
export function dragOpt(e: React.PointerEvent, db: string, p: Prop, id: string) {
  const list = (e.currentTarget as Element).closest('.olist')!
  let to: string | null = null, before = true
  const clear = () => list.querySelectorAll('.dt,.dbm').forEach((x) => x.classList.remove('dt', 'dbm'))
  drag(e, (_dx, _dy, ev) => { clear(); const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-o]') as HTMLElement | null; if (!el || !list.contains(el)) { to = null; return } const b = el.getBoundingClientRect(); before = ev.clientY < b.top + b.height / 2; to = el.dataset.o!; el.classList.add(before ? 'dt' : 'dbm') }, (moved) => {
    clear()
    if (!moved || !to || to === id) return
    const all = [...(S.dbs.get(db)?.db.props.find((x) => x.id === p.id)?.opts || [])], from = all.findIndex((o) => o.id === id)
    const [o] = all.splice(from, 1); const i = all.findIndex((x) => x.id === to)
    all.splice(before ? i : i + 1, 0, p.type === 'status' ? { ...o, group: all[i].group } : o)
    setProp(db, p.id, { opts: all })
  })
}
export function optPop(a: Element, db: string, pid: string, oid: string) {
  const get = () => S.dbs.get(db)?.db.props.find((x) => x.id === pid)
  const put = (f: (o: Opt) => Opt | null) => { const p = get(); if (p) setProp(db, pid, { opts: (p.opts || []).flatMap((o) => (o.id === oid ? f(o) || [] : [o])) }) }
  pop(a, (close) => { const p = get(), o = p?.opts?.find((x) => x.id === oid); return o ? <OptEdit o={o} status={p!.type === 'status'} put={put} close={close} /> : null }, { w: 230 })
}
function OptEdit({ o, status, put, close }: { o: Opt; status: boolean; put: (f: (o: Opt) => Opt | null) => void; close: () => void }) {
  const [t, setT] = useState(o.name), [c, setC] = useState(o.color), [g, setG] = useState(o.group || 'todo')
  const last = useRef(t); last.current = t
  useEffect(() => () => { const v = last.current.trim(); if (v && v !== o.name) put((x) => ({ ...x, name: v })) }, [])
  return <div className="menu"><div className="msearch"><input autoFocus value={t} dir="auto" onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') close() }} /></div>
    <div className="mlist"><div className="mi danger" onClick={() => { last.current = o.name; put(() => null); close() }}><span className="mic"><Trash2 /></span><span className="mtx"><span>{L('امسح', 'Delete')}</span></span></div>
      {status && <><div className="mhead">{L('المجموعة', 'Group')}</div>{GROUPS.map(([k, ar, en]) => <div key={k} className="mi" onClick={() => { setG(k as 'todo'); put((x) => ({ ...x, group: k as 'todo' })) }}><span className="mtx"><span>{L(ar, en)}</span></span>{g === k && <Check size={15} className="mck" />}</div>)}</>}
      <div className="mhead">{L('اللون', 'Colour')}</div>{COLORS.map((k) => <div key={k} className="mi" onClick={() => { setC(k); put((x) => ({ ...x, color: k })) }}><span className={cx('csq c-' + k)} style={{ background: 'var(--tb)' }} /><span className="mtx"><span>{cname(k)}</span></span>{c === k && <Check size={15} className="mck" />}</div>)}</div></div>
}

/* ---------- pages in another database ---------- */
export function RelPick({ db, p, r, value, set, close, plain }: { db: string; p: Prop; r?: Row; value: string[]; set: (v: string[]) => void; close: () => void; plain?: boolean }) {
  const far = p.relation?.db || ''
  useT('db:' + far)
  const [v, setV] = useState(value), [q, setQ] = useState(''), [at, setAt] = useState(0), [err, setErr] = useState(false)
  const one = p.relation?.limit === 1
  useEffect(() => { loadDb(far, S.views.has(far) ? far : 'none').catch(() => setErr(true)) }, [far])
  const d = S.dbs.get(far), f = fold(q.trim())
  const all = useMemo(() => [...(d?.rows?.values() || [])].filter((x) => !(far === db && x.id === r?.id) && (!f || fold(x.title).includes(f))).sort((a, b) => b.et - a.et), [d?.rows?.size, f, d?.ready])
  const free = all.filter((x) => !v.includes(x.id)).slice(0, 80)
  const put = (n: string[]) => { setV(n); set(n) }
  const add = (id: string) => { put(one ? [id] : [...v, id]); setQ(''); if (one) close() }
  const make = !plain && !!f && !!d && !all.some((x) => fold(x.title) === f)
  const create = async () => { const n = await tryIt(call('row.add', { db: far, title: q.trim() })); if (n) { putRow(far, n); add(n.id) } }
  const line = (id: string, on: boolean, n = -1) => <div key={id} className={cx('mi', n === at && 'at')} onPointerMove={() => n >= 0 && n !== at && setAt(n)} onClick={(e) => (on ? openPage(id, e) : add(id))}><span className="mtx"><span><PageTag id={id} link={false} /></span></span>{on && <button className="ib s" aria-label={L('شيل', 'Remove')} onClick={(e) => { e.stopPropagation(); put(v.filter((x) => x !== id)) }}><X size={14} /></button>}</div>
  return <div className="menu"><div className="msearch"><input autoFocus={!touch} value={q} dir="auto" placeholder={d ? L(`ابحث في ${d.page.title || UNTITLED()}`, `Search ${d.page.title || UNTITLED()}`) : L('ابحث', 'Search')} onChange={(e) => { setQ(e.target.value); setAt(0) }} onKeyDown={(e) => { const n = free.length + (make ? 1 : 0); if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => (a + 1) % Math.max(1, n)) } if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => (a - 1 + n) % Math.max(1, n)) } if (e.key === 'Enter') { e.preventDefault(); if (free[at]) add(free[at].id); else if (make) create() } if (e.key === 'Backspace' && !q && v.length) put(v.slice(0, -1)); if (e.key !== 'Escape') e.stopPropagation() }} /></div>
    <div className="mlist">{!!v.length && <><div className="mhead">{L('مرتبطة', 'Linked')}</div>{v.map((id) => line(id, true))}<div className="msep" /></>}{err ? <div className="mempty">{L('ماعندكش صلاحية للجدول التاني.', 'You cannot open the other database.')}</div> : !d ? <div className="mempty"><Spin /></div> : <><div className="mhead">{L('اربط صفحة', 'Link a page')}</div>{free.map((x, n) => line(x.id, false, n))}{!free.length && !make && <div className="mempty">{L('مفيش صفحات تانية', 'No other pages')}</div>}</>}
      {make && <div className={cx('mi', at === free.length && 'at')} onClick={create}><span className="mic"><Plus size={16} /></span><span className="mtx"><span>{L('صفحة جديدة: ', 'New page: ')}<b>{q.trim()}</b></span></span></div>}</div></div>
}

/* ---------- files ---------- */
export function FilesPick({ db, p, id, put }: { db: string; p: Prop; id: string; put: (v: FileVal[] | null) => void }) {
  useT('db:' + db); useT('page:' + id)
  const l = (rowOf(db, id)?.props?.[p.id] as FileVal[]) || []
  const [busy, setBusy] = useState<number | null>(null), [u, setU] = useState('')
  const add = async (fs: File[]) => {
    if (!fs.length) return
    const out: FileVal[] = []
    for (const f of fs) { setBusy(0); try { const x = await upload(f, { ws: S.ws.id, page: id, on: setBusy }); out.push({ url: x.url, name: x.name, size: x.size, mime: x.mime }) } catch (e) { oops(e) } }
    setBusy(null)
    if (out.length) put([...((rowOf(db, id)?.props?.[p.id] as FileVal[]) || []), ...out])
  }
  const more = (el: Element, i: number) => menu(el, [
    { text: L('افتح', 'Open'), icon: <ExternalLink />, f: () => { window.open(l[i].url, '_blank', 'noopener') } },
    { text: L('نزّل', 'Download'), icon: <Download />, f: () => { const a = document.createElement('a'); a.href = l[i].url + (l[i].url.startsWith('/f/') ? '?dl' : ''); a.download = l[i].name; a.click() } },
    ...(i ? [{ text: L('خليه الأول', 'Move first'), icon: <ArrowUpRight />, f: () => { put([l[i], ...l.filter((_, k) => k !== i)]) } } as Item] : []),
    { text: L('امسح', 'Delete'), icon: <Trash2 />, danger: true, f: () => { put(l.filter((_, k) => k !== i)) } },
  ], { w: 190 })
  return <div className="fpick" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add([...e.dataTransfer.files]) }} onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); add(f) } }}>
    <div className="fl">{l.map((f, i) => <div key={i} className="mi">{isPic(f) ? <img src={f.url} alt="" /> : <span className="fi"><FileText size={17} /></span>}<span className="mtx"><span dir="auto">{fname(f.name)}</span>{!!f.size && <small>{size(f.size)}</small>}</span><Ib tip={L('خيارات', 'Options')} onClick={(e: any) => more(e.currentTarget, i)}><MoreHorizontal size={16} /></Ib></div>)}</div>
    <button className="btn wide" disabled={busy != null} onClick={async () => add(await pickFiles('', true))}>{busy != null ? <><Spin size={15} />{Math.round(busy * 100)}%</> : <><Upload size={15} />{L('ارفع ملفات', 'Upload files')}</>}</button>
    <form className="row" onSubmit={(e) => { e.preventDefault(); const x = u.trim(); if (x) { put([...l, { url: safeLink(x), name: x.split('/').filter(Boolean).pop() || x }]); setU('') } }}><input className="inp sm" dir="ltr" value={u} placeholder={L('أو الزق لينك', 'Or paste a link')} onChange={(e) => setU(e.target.value)} /><button className="btn sm">{L('ضيف', 'Add')}</button></form>
  </div>
}

/* ---------- places ---------- */
/** Reads a pasted map link or a pair of numbers. */
export function PlacePick({ value, set, close }: { value?: PlaceVal | null; set: (v: PlaceVal | null) => void; close: () => void }) {
  const [q, setQ] = useState(''), [l, setL] = useState<PlaceVal[] | null>(null), [busy, setBusy] = useState(false), [name, setName] = useState(value?.name || '')
  const t = q.trim(), own = readPlace(t), f = fold(t)
  // Places already used come up while typing. Looking further is one search at a time, as the free map service asks.
  const mine = useMemo(() => { const m = new Map<string, PlaceVal>(); for (const d of S.dbs.values()) for (const p of d.db.props) if (p.type === 'place') for (const r of d.rows.values()) { const v = r.props[p.id] as PlaceVal; if (v?.name) m.set(v.name, v) } return [...m.values()] }, [])
  const near = own ? [own] : l || (t ? mine.filter((v) => fold(v.name + ' ' + (v.addr || '')).includes(f)).slice(0, 6) : [])
  const find = async () => { if (!t || own) return; setBusy(true); const r = await tryIt(call<PlaceVal[]>('place.find', { q: t, lang })); setBusy(false); if (r) setL(r) }
  useEffect(() => { if (shortLink(t)) find() }, [t])
  return <div className="menu"><div className="msearch"><MapPin size={15} /><input autoFocus value={q} dir="auto" placeholder={L('اسم مكان، أو لينك خرايط', 'A place, or a map link')} onChange={(e) => { setQ(e.target.value); setL(null) }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (own || l?.length) { set(near[0]); close() } else find() } }} /></div>
    <div className="mlist">{busy ? <div className="mempty"><Spin /></div> : near.map((x, i) => <div key={i} className="mi tall" onClick={() => { set(x); close() }}><span className="mic"><MapPin /></span><span className="mtx"><span dir="auto">{x.name}</span>{x.addr && <small dir="auto">{x.addr}</small>}</span></div>)}
      {!busy && t && !own && !l && <div className="mi" onClick={find}><span className="mic"><Search /></span><span className="mtx"><span dir="auto">{L(`دوّر على "${t}" في الخريطة`, `Search the map for "${t}"`)}</span></span><kbd>Enter</kbd></div>}
      {l && !l.length && <div className="mempty">{L('مش لاقيين المكان ده. جرب اسم تاني، أو حط لينك خرايط جوجل.', 'We could not find that place. Try another name, or paste a Google Maps link.')}</div>}
      {value && !q && <><div className="pad"><input className="inp sm" value={name} dir="auto" onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== value.name && set({ ...value, name: name.trim() })} />{value.addr && <p className="dim" style={{ fontSize: 12.5, marginTop: 6 }} dir="auto">{value.addr}</p>}</div>
        <div className="mi" onClick={() => window.open(`https://www.google.com/maps/search/?api=1&query=${value.lat},${value.lon}`, '_blank', 'noopener')}><span className="mic"><ExternalLink /></span><span className="mtx"><span>{L('افتح في خرايط جوجل', 'Open in Google Maps')}</span></span></div>
        <div className="mi danger" onClick={() => { set(null); close() }}><span className="mic"><Trash2 /></span><span className="mtx"><span>{L('شيل المكان', 'Remove place')}</span></span></div></>}</div></div>
}
const DAYS: [number, string, string][] = [[7, 'أسبوع', '7 days'], [30, 'شهر', '30 days'], [90, '3 شهور', '90 days'], [0, 'من غير نهاية', 'No end date']]
const verifyItems = (r: Row): Item[] => [...(r.verify ? [{ head: L('وثّقها ', 'Verified by ') + nameOf(r.verify.by) + ' · ' + when(r.verify.at) }] : []), { head: L('صالحة لمدة', 'Valid for') }, ...DAYS.map(([d, ar, en]): Item => ({ text: L(ar, en), icon: <BadgeCheck />, f: () => { tryIt(call('page.verify', { id: r.id, days: d || undefined })) } })), ...(r.verify ? [{ sep: true } as Item, { text: L('شيل التوثيق', 'Remove verification'), icon: <X />, danger: true, f: () => { tryIt(call('page.verify', { id: r.id, on: false })) } } as Item] : [])]
