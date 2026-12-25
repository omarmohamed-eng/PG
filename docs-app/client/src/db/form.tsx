// Building a form: the questions as they will look, each with its own settings, and who may fill it in.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AlignLeft, Bell, CalendarClock, Code2, Copy, EllipsisVertical, ExternalLink, Eye, GitBranch, Globe, GripVertical, ImagePlus, Inbox, Link2, Lock, Plus, Settings2, Smile, Trash2, Users, UserX, X } from 'lucide-react'
import type { FilterGroup, FormCfg, FormQ, Prop } from '../../../shared/types.ts'
import { leafReady } from '../../../shared/engine.ts'
import { ASKABLE, INSIDE, shutBy, type AskOut, type FormOut } from '../../../shared/forms.ts'
import { call, copied, copyText } from '../api.ts'
import { S, toast, useT } from '../store.ts'
import { count, L } from '../i18n.ts'
import { cx, FG, Ib, Loading, menu, modal, PIcon, pop, Sw, type Anchor, type Item } from '../ui.tsx'
import { cname, CoverPick, coverStyle, PeoplePick, pickIcon } from '../pickers.tsx'
import { Fill, putFile } from '../fill.tsx'
import { type Vw } from './core.tsx'
import { condName, GroupBox, leafText, newLeaf } from './filter.tsx'
import { editProp, newProp } from './propmenu.tsx'
import { dragLine } from './settings.tsx'
import { PropIcon, typeName } from './types.tsx'
import { RowsPop } from './chart.tsx'

const lineOf = (x: Pick<Vw, 'props' | 'd'>, g: FilterGroup): string => g.items.map((f) => ('items' in f ? `(${lineOf(x, f)})` : `${x.props.find((p) => p.id === f.p)?.name || ''} ${leafText(x, f)}`.trim() || condName((f as any).c))).join(g.op === 'or' ? L(' أو ', ' or ') : L(' و', ' and '))
/** A condition with nothing chosen yet lets everyone through. */
const whole = (g: FilterGroup): boolean => g.items.some((f) => ('items' in f ? whole(f) : leafReady(f)))
/** The form as someone filling it in would get it. */
const outOf = (x: Vw, f: FormCfg): FormOut => ({
  id: x.v.id, title: f.title || x.title, desc: f.desc, cover: f.cover, icon: f.icon, color: f.color, submit: f.submit, thanks: f.thanks,
  qs: f.qs.flatMap((q) => { const p = x.props.find((y) => y.id === q.p); return p && ASKABLE.includes(p.type) ? [asOut(q, p)] : [] }),
})
const asOut = (q: FormQ, p: Prop): AskOut => ({ ...q, type: p.type, name: p.name, opts: p.opts, num: p.num, one: p.person?.limit === 1 || p.relation?.limit === 1 || undefined, list: p.type === 'person' ? [...S.people.values()].filter((u) => !u.off && u.role !== 'guest').map((u) => ({ id: u.id, name: u.name, avatar: u.avatar, color: u.color })) : p.type === 'relation' ? [...(S.dbs.get(p.relation?.db || '')?.rows.values() || [])].map((r) => ({ id: r.id, name: r.title, icon: r.icon })) : undefined })
export const formUrl = (id: string) => `${location.origin}/form/${id}`

export function FormV({ x }: { x: Vw }) {
  useT('people')
  const f: FormCfg = x.cfg.form || { qs: [] }, set = (p: Partial<FormCfg>) => x.set({ form: { ...f, ...p } }), box = useRef<HTMLDivElement>(null)
  if (!x.mayView) return <FillIn id={x.v.id} />
  const have = f.qs.filter((q) => x.props.some((p) => p.id === q.p)), got = [...x.d.rows.values()].filter((r) => r.opt?.form === x.v.id)
  const setQ = (id: string, p: Partial<FormQ>) => set({ qs: f.qs.map((q) => (q.p === id ? { ...q, ...p } : q)) })
  const add = (p: Prop, after?: string) => { const n = [...f.qs.filter((q) => q.p !== p.id)], i = after ? n.findIndex((q) => q.p === after) + 1 : n.length; n.splice(i, 0, { p: p.id }); set({ qs: n }) }
  const addMenu = (a: Anchor, after?: string) => { const l = x.props.filter((p) => ASKABLE.includes(p.type) && !f.qs.some((q) => q.p === p.id)); menu(a, [{ text: L('سؤال جديد', 'New question'), desc: L('بيضيف عمود جديد للجدول', 'Adds a property to the database'), icon: <Plus />, f: () => newProp(a, x, { only: ASKABLE.filter((t) => t !== 'title'), anchor: (id) => box.current?.querySelector(`[data-k="${id}"]`) || null, done: (p) => add(p, after) }) }, ...(l.length ? [{ head: L('من أعمدة الجدول', 'From your properties') } as Item, ...l.map((p): Item => ({ id: p.id, text: p.name, icon: <PropIcon p={p} />, f: () => add(p, after) }))] : [])], { w: 270, search: l.length > 8 }) }
  const st = shutBy(f, got.length, Date.now()), who = f.who || 'none', acc = f.color && f.color !== 'default' ? ({ '--acc': FG[f.color] } as React.CSSProperties) : undefined
  return <div className="fbuild" ref={box}><div className="fb-bar row">
    <button className="btn sm ghost" onClick={(e) => shareForm(e.currentTarget, x)}>{st ? <Lock size={15} /> : who === 'web' ? <Globe size={15} /> : who === 'ws' ? <Users size={15} /> : <Lock size={15} />}{st === 'closed' ? L('مقفول', 'Closed') : st === 'ended' ? L('معاده خلص', 'Ended') : st === 'full' ? L('اكتمل العدد', 'Full') : who === 'web' ? L('أي حد معاه اللينك', 'Anyone with the link') : who === 'ws' ? L('أعضاء الفريق', 'Team members') : L('لسه مش متشارك', 'Not shared yet')}</button>
    <button className="btn sm ghost" disabled={!got.length} onClick={(e) => pop(e.currentTarget, (close) => <RowsPop x={x} title={L('آخر الردود', 'Latest answers')} rows={[...got].sort((a, b) => b.ct - a.ct)} close={close} />, { w: 300 })}><Inbox size={15} /><bdi>{got.length ? count(got.length, ['رد واحد', 'ردين', 'ردود', 'رد'], ['answer', 'answers']) : L('مفيش ردود', 'No answers')}</bdi></button><span className="sp" />
    <button className="btn sm ghost" onClick={() => modal((close) => <><header className="row"><b className="sp">{L('معاينة', 'Preview')}</b><Ib tip={L('اقفل', 'Close')} onClick={close}><X size={18} /></Ib></header><div className="fm-page in"><Fill f={outOf(x, f)} /></div></>, { cls: 'tall fm-prev' })}><Eye size={15} /><span className="hide-xs">{L('معاينة', 'Preview')}</span></button>
    <button className="btn sm main" onClick={(e) => shareForm(e.currentTarget, x)}><Link2 size={15} />{L('شارك الفورم', 'Share form')}</button></div>
    <div className="fm build" style={acc}>
      {f.cover ? <div className="fm-cover" style={coverStyle(f.cover)}><span className="fb-ct"><button className="btn sm" onClick={(e) => pop(e.currentTarget, (close) => <CoverPick set={(c) => set({ cover: c || undefined })} close={close} page={x.db} />, { w: 400 })}>{L('غيّر الغلاف', 'Change cover')}</button><button className="btn sm" onClick={() => set({ cover: undefined })}>{L('شيله', 'Remove')}</button></span></div> : null}
      <div className={cx('fm-head', f.cover && 'up')}>{f.icon && <button className="fm-icon" onClick={(e) => pickIcon(e.currentTarget, (i) => set({ icon: i || undefined }), { page: x.db })}><PIcon icon={f.icon} s={f.icon.t === 'emoji' ? 40 : 44} /></button>}
        <div className="fb-ha row">{!f.icon && <button onClick={(e) => pickIcon(e.currentTarget, (i) => set({ icon: i || undefined }), { page: x.db, none: false })}><Smile size={15} />{L('أيقونة', 'Icon')}</button>}{!f.cover && <button onClick={(e) => pop(e.currentTarget, (close) => <CoverPick set={(c) => set({ cover: c || undefined })} close={close} page={x.db} />, { w: 400 })}><ImagePlus size={15} />{L('غلاف', 'Cover')}</button>}<button onClick={(e) => menu(e.currentTarget, (['orange', 'blue', 'green', 'purple', 'pink', 'red', 'brown', 'gray'] as const).map((k): Item => ({ text: cname(k), icon: <span className="csq" style={{ background: FG[k] }} />, on: (f.color || 'orange') === k, f: () => set({ color: k === 'orange' ? undefined : k }) })), { w: 180 })}><span className="csq" style={{ background: f.color ? FG[f.color] : 'var(--acc)', width: 13, height: 13 }} />{L('اللون', 'Colour')}</button></div>
        <Say cls="fb-tt" v={f.title ?? x.title} place={L('عنوان الفورم', 'Form title')} set={(t) => set({ title: t })} /><Say cls="fb-d" v={f.desc || ''} place={L('وصف قصير (اختياري)', 'Description (optional)')} set={(t) => set({ desc: t || undefined })} /></div>
      <div className="fb-qs">{have.map((q, i) => <Q key={q.p} x={x} q={q} p={x.props.find((p) => p.id === q.p)!} before={have.slice(0, i)} set={(p) => setQ(q.p, p)} drop={() => set({ qs: f.qs.filter((z) => z.p !== q.p) })} add={(a) => addMenu(a, q.p)} move={(from, to, after) => { const o = f.qs.filter((z) => z.p !== from), m = f.qs.find((z) => z.p === from)!; o.splice(o.findIndex((z) => z.p === to) + (after ? 1 : 0), 0, m); set({ qs: o }) }} />)}</div>
      <button className="fb-add" onClick={(e) => addMenu(e.currentTarget)}><Plus size={17} />{L('ضيف سؤال', 'Add a question')}</button>
      <div className="row fb-end"><Say cls="fb-go" v={f.submit || ''} place={L('ابعت', 'Submit')} set={(t) => set({ submit: t || undefined })} /><span className="sp" /><button className="btn sm ghost" onClick={(e) => pop(e.currentTarget, () => <After x={x} />, { w: 340 })}><Settings2 size={15} />{L('بعد الإرسال', 'After sending')}</button></div>
    </div></div>
}
/** Text that is edited where it stands, and saved a moment after typing stops. */
function Say({ v, set, place, cls }: { v: string; set: (t: string) => void; place: string; cls: string }) {
  const [t, setT] = useState(v), on = useRef(false), h = useRef<any>(0), last = useRef(set)
  last.current = set
  useEffect(() => { if (!on.current) setT(v) }, [v])
  return <textarea rows={1} dir="auto" className={cx('grow', cls)} ref={(e) => { if (e) { e.style.height = '0'; e.style.height = e.scrollHeight + 'px' } }} value={t} placeholder={place} onFocus={() => { on.current = true }} onChange={(e) => { const n = e.target.value.replace(/\n/g, cls === 'fb-d' ? '\n' : ' '); setT(n); clearTimeout(h.current); h.current = setTimeout(() => last.current(n), 500) }} onBlur={() => { on.current = false; clearTimeout(h.current); if (t !== v) last.current(t.trim()) }} onKeyDown={(e) => { if (e.key === 'Enter' && cls !== 'fb-d') { e.preventDefault(); (e.target as HTMLElement).blur() } }} />
}
const LONG = ['title', 'text']
function Q({ x, q, p, before, set, drop, add, move }: { x: Vw; q: FormQ; p: Prop; before: FormQ[]; set: (p: Partial<FormQ>) => void; drop: () => void; add: (a: Anchor) => void; move: (a: string, b: string, after: boolean) => void }) {
  const [desc, setDesc] = useState(false), pick = { ...x, props: x.props.filter((z) => before.some((b) => b.p === z.id)) }
  const when = (a: Anchor) => pop(a, (close) => <When x={pick} g={q.when} set={(g) => set({ when: g })} close={close} />, { w: 460 })
  const items = (el: Anchor): Item[] => [
    { text: L('مطلوب', 'Required'), sw: true, on: !!q.req, keep: true, f: () => set({ req: !q.req || undefined }) },
    ...(LONG.includes(p.type) ? [{ text: L('إجابة طويلة', 'Long answer'), sw: true, on: !!q.long, keep: true, f: () => set({ long: !q.long || undefined }) } as Item] : []),
    { sep: true }, { text: q.desc ? L('عدّل الوصف', 'Edit description') : L('ضيف وصف', 'Add a description'), icon: <AlignLeft />, f: () => setDesc(true) },
    ...(before.length ? [{ text: q.when?.items.length ? L('عدّل الشرط', 'Edit condition') : L('يظهر بشرط', 'Show on a condition'), icon: <GitBranch />, f: () => { setTimeout(() => when(el)) } } as Item] : []),
    { text: L('إعدادات العمود', 'Property settings'), icon: <Settings2 />, f: () => { setTimeout(() => editProp(el, { db: x.db, x }, p.id)) } },
    { text: L('ضيف سؤال تحته', 'Add a question below'), icon: <Plus />, f: () => { setTimeout(() => add(el)) } },
    { sep: true }, { text: L('شيله من الفورم', 'Remove from the form'), icon: <Trash2 />, danger: true, f: drop },
  ]
  return <section className="fb-q" data-k={p.id}><span className="gr" aria-label={L('حرّك السؤال', 'Move question')} onPointerDown={(e) => dragLine(e, '.fb-q', move)}><GripVertical size={16} /></span>
    <div className="fb-qh row"><Say cls="fb-qt" v={q.title || ''} place={p.name} set={(t) => set({ title: t || undefined })} />{q.req && <i className="req" data-tip={L('مطلوب', 'Required')}>*</i>}<span className="fb-ty" data-tip={typeName(p.type)}><PropIcon p={p} s={15} /></span><Ib className="s" tip={L('خيارات السؤال', 'Question options')} onClick={(e: any) => { const el = e.currentTarget; menu(el, () => items(el), { w: 240 }) }}><EllipsisVertical size={16} /></Ib></div>
    {(q.desc || desc) && <Say cls="fb-qd" v={q.desc || ''} place={L('وصف السؤال', 'Question description')} set={(t) => { set({ desc: t || undefined }); if (!t) setDesc(false) }} />}
    {!!q.when?.items.length && <button className="fb-when" onClick={(e) => when(e.currentTarget)}><GitBranch size={14} />{whole(q.when) ? <span className="ell" dir="auto">{L('يظهر لما: ', 'Shown when: ')}{lineOf(x, q.when)}</span> : <span className="ell">{L('كمّل الشرط، السؤال لسه بيظهر للكل', 'Finish the condition, everyone still sees this question')}</span>}</button>}
    <div className="fb-a" inert><Fill1 q={asOut(q, p)} /></div>
    {INSIDE.includes(p.type) && x.cfg.form?.who === 'web' && <small className="fb-n"><bdi>{L('السؤال ده بيظهر لأعضاء الفريق بس، عشان أسماءهم ماتظهرش لحد بره.', 'Only team members see this question, so your team\'s names stay inside.')}</bdi></small>}
  </section>
}
/** The answer box as it will look, but not one to fill in. */
const Fill1 = ({ q }: { q: AskOut }) => q.type === 'select' || q.type === 'multi' || q.type === 'status' ? (q.opts || []).length > 9 ? <span className="inp fm-pick ph">{L('اختار', 'Choose')}</span> : <div className="fm-opts">{(q.opts || []).map((o) => <span key={o.id} className="fm-opt"><i className={q.type === 'multi' ? 'sq' : 'rad'} /><span dir="auto">{o.name}</span></span>)}{!q.opts?.length && <span className="mut"><bdi>{L('ضيف الاختيارات من إعدادات العمود.', 'Add options in the property settings.')}</bdi></span>}</div>
  : q.type === 'checkbox' ? <span className="fm-opt"><i className="sq" />{L('أيوه', 'Yes')}</span> : q.type === 'files' ? <span className="fm-drop">{L('اختار ملفات أو اسحبها هنا', 'Choose files or drop them here')}</span>
    : <span className={cx('inp ph', q.long && 'area')}>{q.type === 'date' ? L('تاريخ', 'Date') : q.type === 'number' ? L('رقم', 'Number') : q.type === 'email' ? 'name@example.com' : q.type === 'phone' ? '+966' : q.type === 'url' ? 'https://' : INSIDE.includes(q.type) ? L('اختار', 'Choose') : q.long ? L('إجابة طويلة', 'Long answer') : L('إجابة قصيرة', 'Short answer')}</span>

function When({ x, g, set, close }: { x: Vw; g?: FilterGroup; set: (g?: FilterGroup) => void; close: () => void }) {
  const [now, setNow] = useState<FilterGroup>(g?.items.length ? g : { op: 'and', items: [newLeaf(x, x.props[0])] }), put = (n: FilterGroup) => { setNow(n); set(n.items.length ? n : undefined); if (!n.items.length) close() }
  return <div className="fadv"><p className="mut pp-n">{L('السؤال يظهر بس لما إجابات الأسئلة اللي قبله تبقى كده:', 'Show this question only when the answers before it match:')}</p><GroupBox x={x} g={now} set={put} top /><div className="row"><span className="sp" /><button className="btn sm ghost red" onClick={() => { set(undefined); close() }}>{L('شيل الشرط', 'Remove condition')}</button></div></div>
}
const Ln = ({ t, d, children }: { t: ReactNode; d?: string; children?: ReactNode }) => <div className="pl"><span>{t}{d && <small>{d}</small>}</span><div>{children}</div></div>
const useForm = (x: Vw): [FormCfg, (p: Partial<FormCfg>) => void] => { useT('db:' + x.db); const [f, setF] = useState<FormCfg>(x.cfg.form || { qs: [] }), now = useRef(f); return [f, (p) => { now.current = { ...now.current, ...p }; setF(now.current); x.set({ form: now.current }) }] }
function After({ x }: { x: Vw }) {
  const [f, set] = useForm(x), t = f.thanks || {}, put = (p: any) => set({ thanks: { ...t, ...p } })
  return <div className="pp"><h6>{L('الرسالة بعد الإرسال', 'After someone answers')}</h6><input className="inp sm" dir="auto" defaultValue={t.title || ''} placeholder={L('وصلنا ردك، شكرًا', 'Thank you, we got your answer')} onChange={(e) => put({ title: e.target.value || undefined })} /><textarea className="inp" rows={2} dir="auto" defaultValue={t.desc || ''} placeholder={L('سطر زيادة (اختياري)', 'More text (optional)')} onChange={(e) => put({ desc: e.target.value || undefined })} />
    <Ln t={L('زرار "ابعت رد تاني"', '"Send another answer" button')}><Sw on={t.again !== false} set={(v) => put({ again: v ? undefined : false })} /></Ln>
    <h6>{L('أو وديه لصفحة تانية', 'Or go to another page')}</h6><input className="inp sm" dir="ltr" defaultValue={t.redirect || ''} placeholder="https://" onChange={(e) => put({ redirect: /^https?:\/\/\S+\.\S+/.test(e.target.value.trim()) ? e.target.value.trim() : undefined })} /></div>
}
export const shareForm = (a: Anchor, x: Vw) => pop(a, () => <ShareForm x={x} />, { w: 360, side: 'bottom-end' })
function ShareForm({ x }: { x: Vw }) {
  const [f, set] = useForm(x), who = f.who || 'none', url = formUrl(x.v.id), off = S.ws?.settings?.noPublic
  const copy = async (t: string) => { if (await copyText(t)) toast(copied()) }
  const W = [['web', <Globe size={18} />, L('أي حد معاه اللينك', 'Anyone with the link'), off ? L('مدير مساحة العمل قافل اللينكات المفتوحة', 'Turned off by a workspace admin') : L('من غير حساب', 'No account needed')], ['ws', <Users size={18} />, L('أعضاء الفريق بس', 'Team members only'), L('لازم يدخل بحسابه', 'They sign in first')], ['none', <Lock size={18} />, L('محدش', 'Nobody'), L('اللينك مش شغال', 'The link does not work')]] as [NonNullable<FormCfg['who']>, ReactNode, string, string][]
  return <div className="pp"><h6>{L('مين يقدر يملا الفورم؟', 'Who can fill it in?')}</h6>
    {W.map(([k, i, t, d]) => <button key={k} role="radio" aria-checked={who === k} disabled={k === 'web' && off} className={cx('fb-w', who === k && 'on')} onClick={() => set({ who: k })}>{i}<span><b>{t}</b><small>{d}</small></span><i className="rad">{who === k && <b />}</i></button>)}
    {who !== 'none' && <div className="codeline"><code dir="ltr">{url.replace(/^https?:\/\//, '')}</code><Ib className="s" tip={L('انسخ اللينك', 'Copy link')} onClick={() => copy(url)}><Copy size={15} /></Ib><Ib className="s" tip={L('افتحه', 'Open')} onClick={() => open(url, '_blank')}><ExternalLink size={15} /></Ib>{who === 'web' && <Ib className="s" tip={L('كود لموقعك', 'Embed code')} onClick={() => copy(`<iframe src="${url}" width="100%" height="700" frameborder="0" style="border:0"></iframe>`)}><Code2 size={15} /></Ib>}</div>}
    <h6>{L('استقبال الردود', 'Taking answers')}</h6>
    <Ln t={<><Lock size={15} />{L('اقفل الفورم', 'Close the form')}</>}><Sw on={!!f.closed} set={(v) => set({ closed: v || undefined })} /></Ln>
    <Ln t={<><CalendarClock size={15} />{L('يتقفل لوحده في', 'Close on')}</>}><input type="datetime-local" dir="ltr" className="inp sm" defaultValue={f.closeAt ? new Date(Date.parse(f.closeAt) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''} onChange={(e) => set({ closeAt: e.target.value ? new Date(e.target.value).toISOString() : undefined })} /></Ln>
    <Ln t={<><Inbox size={15} />{L('أقصى عدد ردود', 'Limit of answers')}</>}><input type="number" min={1} dir="ltr" className="inp sm num" defaultValue={f.maxAnswers || ''} placeholder={L('من غير', 'None')} onChange={(e) => set({ maxAnswers: +e.target.value > 0 ? Math.floor(+e.target.value) : undefined })} /></Ln>
    <Ln t={<><UserX size={15} />{L('ردود من غير أسماء', 'Anonymous answers')}</>} d={L('مش هيتسجل مين اللي رد', 'Who answered is not recorded')}><Sw on={!!f.anon} set={(v) => set({ anon: v || undefined })} /></Ln>
    <Ln t={<><Bell size={15} />{L('بلّغ مع كل رد', 'Notify on each answer')}</>}><button className="btn sm ghost" onClick={(e) => pop(e.currentTarget, (close) => <PeoplePick value={f.notify || []} set={(l) => set({ notify: l.length ? l : undefined })} close={close} />, { w: 280 })}>{f.notify?.length ? count(f.notify.length, ['شخص', 'شخصين', 'أشخاص', 'شخص'], ['person', 'people']) : L('محدش', 'Nobody')}</button></Ln></div>
}
/** People who cannot change the form get the form itself. */
function FillIn({ id }: { id: string }) {
  const [f, setF] = useState<FormOut | null>(null), [bad, setBad] = useState('')
  useEffect(() => { call<FormOut>('form.open', { id }).then(setF, (e) => setBad(e.message)) }, [id])
  return bad ? <div className="empty small"><p>{bad}</p></div> : !f ? <Loading /> : <Fill f={f} keep={id} put={putFile(id)} send={async ({ site, ...vals }) => { await call('form.send', { id, vals, site }) }} />
}
