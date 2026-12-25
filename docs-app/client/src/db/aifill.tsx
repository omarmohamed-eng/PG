// A column that the assistant fills: what to write in it, for which rows, and a try on one row before the rest.
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, FileText, Hash, Languages, PenLine, Sparkles, Square, X } from 'lucide-react'
import type { Prop, PropType } from '../../../shared/types.ts'
import { isBlank } from '../../../shared/engine.ts'
import { call } from '../api.ts'
import { isAdmin, S, tryIt, UNTITLED, useT } from '../store.ts'
import { errText, L } from '../i18n.ts'
import { cx, Grow, Ib, Menu, pop, Spin, Sw, type Anchor } from '../ui.tsx'
import { ends, fills, watched } from '../aistore.ts'
import { setProp } from './core.tsx'
import { Val } from './cells.tsx'
import { Line, Pick } from './propmenu.tsx'
import { PropIcon, TypeIcon, typeName, typeRow } from './types.tsx'

type Ai = NonNullable<Prop['ai']>
/** The kinds of column that can be written this way. The server keeps the same list. */
export const FILLABLE: PropType[] = ['text', 'select', 'multi', 'status', 'number', 'checkbox', 'date', 'url', 'email', 'phone']
const KINDS: [Ai['kind'], any, string, string, PropType[] | null][] = [
  ['summary', FileText, 'ملخص', 'Summary', ['text']],
  ['keywords', Hash, 'كلمات', 'Keywords', ['text', 'multi']],
  ['translate', Languages, 'ترجمة', 'Translate', ['text']],
  ['custom', PenLine, 'طلبك إنت', 'Your own', null],
]
const LANGS: [string, string][] = [['ar', 'العربية'], ['eg', 'العربي المصري'], ['en', 'English'], ['fr', 'Français'], ['de', 'Deutsch'], ['es', 'Español'], ['tr', 'Türkçe'], ['ur', 'اردو'], ['hi', 'हिन्दी'], ['tl', 'Filipino'], ['id', 'Bahasa Indonesia']]
/** A few things to ask for, by the kind of answer the column takes. */
const TRY: Partial<Record<PropType, [string, string][]>> = {
  text: [['الخطوة الجاية إيه؟', 'What is the next step?'], ['رد قصير ومهذب للعميل', 'A short, polite reply to the customer'], ['أكتر حاجة ممكن تعطل الشغل', 'What is most likely to hold this up']],
  select: [['أنهي فريق يشتغل عليها؟', 'Which team should take it?'], ['العميل راضي ولا متضايق؟', 'Is the customer happy or upset?'], ['الأهمية حسب الكلام المكتوب', 'How urgent it is, going by the text']],
  multi: [['المنتجات اللي اتذكرت', 'The products mentioned'], ['المهارات المطلوبة', 'The skills it needs'], ['العملاء اللي اتذكروا', 'The customers mentioned']],
  number: [['المبلغ الكلي المكتوب في الصفحة', 'The total amount on the page'], ['الوقت المتوقع بالساعات', 'Estimated time in hours'], ['وضوح الوصف من 1 لـ 10', 'How clear the description is, 1 to 10']],
  checkbox: [['فيه ميعاد تسليم مكتوب؟', 'Is a deadline written?'], ['محتاج متابعة مع العميل؟', 'Does it need a follow-up?'], ['اتذكر فيه سعر؟', 'Is a price mentioned?']],
  date: [['ميعاد التسليم المكتوب في الصفحة', 'The deadline on the page'], ['تاريخ الاجتماع الجاي', 'The date of the next meeting'], ['ميعاد التجديد', 'The renewal date']],
  url: [['لينك موقع الشركة المكتوب', 'The company website mentioned'], ['لينك ملف التصميم', 'The link to the design file']],
  email: [['إيميل العميل', 'The customer’s email']],
  phone: [['رقم تليفون العميل', 'The customer’s phone number']],
}
TRY.status = TRY.select

export function fillPop(a: Anchor, db: string, id: string, start?: Ai['kind']) { pop(a, (close) => <FillBox db={db} id={id} close={close} start={start} />, { w: 368, id: 'fill:' + id }) }

function FillBox({ db, id, close, start }: { db: string; id: string; close: () => void; start?: Ai['kind'] }) {
  const k = db + ':' + id
  useT('db:' + db); useT('aif:' + k)
  const d = S.dbs.get(db), p = d?.db.props.find((q) => q.id === id)
  const allowed = KINDS.filter((q) => !q[4] || (p && q[4].includes(p.type)))
  const first = (): Ai => ({ ...(p?.ai || {}), kind: allowed.some((q) => q[0] === p?.ai?.kind) ? p!.ai!.kind : p?.ai ? 'custom' : start && allowed.some((q) => q[0] === start) ? start : allowed[0][0] })
  const [a, setA] = useState<Ai>(first), [all, setAll] = useState(false), [look, setLook] = useState<any>(null), [one, setOne] = useState(''), [busy, setBusy] = useState(false)
  const now = useRef(a), dirty = useRef(!p?.ai && !!start), box = useRef<HTMLDivElement>(null)
  now.current = a
  const job = fills.get(k), end = job ? null : ends.get(k)
  const ready = (x: Ai) => x.kind !== 'custom' || !!x.prompt?.trim()
  const put = (o: Partial<Ai>) => { dirty.current = true; setA({ ...now.current, ...o }) }
  const save = async (must = false) => { if (!(dirty.current || must) || !ready(now.current)) return true; dirty.current = false; const { prompt, ...r } = now.current; return !!(await setProp(db, id, { ai: { ...r, ...(prompt?.trim() ? { prompt: prompt.trim() } : {}) } })) }
  const count = () => call('ai.fill.look', { db, prop: id }).then(setLook).catch(() => {})
  useEffect(() => { ends.delete(k); watched.add(k); return () => { watched.delete(k); if (S.dbs.get(db)?.db.props.some((q) => q.id === id)) save() } }, [])
  useEffect(() => { count() }, [!!job, p?.type])
  // Another kind of answer may not go with what was chosen.
  useEffect(() => { if (!allowed.some((q) => q[0] === a.kind)) put({ kind: 'custom' }) }, [p?.type])
  if (!d || !p) return null
  const run = async (only?: string[]) => {
    setBusy(true); setOne(only?.[0] || ''); ends.delete(k)
    const r = (await save(!p.ai)) && (await tryIt(call('ai.fill', { db, prop: id, ...(only ? { only } : all ? { only: 'all' } : {}) })))
    if (!r) setOne('')
    setBusy(false)
  }
  const n = look ? (all ? look.rows : look.empty) : 0, rows = [...(d.rows?.values() || [])], sample = rows.find((r) => isBlank(p, r)) || rows[0], tried = one ? d.rows?.get(one) : undefined
  const usd = (look?.usd || 0) * n, cost = usd < 0.01 ? L('أقل من سنت', 'under one cent') : `$${usd.toFixed(usd < 10 ? 2 : 0)}`
  const ask = TRY[p.type] || [], good = end ? end.done - end.bad - end.none : 0
  return <div className="aif" ref={box}>
    <header className="aif-h"><span className="im-t s c-orange"><Sparkles size={17} /></span><div className="sp"><b>{L('ملء بالذكاء الاصطناعي', 'AI autofill')}</b><small><span className="ell"><bdi>{p.name}</bdi></span></small></div><Ib className="s" tip={L('إغلاق', 'Close')} onClick={close}><X size={16} /></Ib></header>
    {allowed.length > 1 && <div className="aif-k" role="tablist">{allowed.map(([q, I, ar, en]) => <button key={q} role="tab" aria-selected={a.kind === q} className={cx(a.kind === q && 'on')} onClick={() => { put({ kind: q }); if (q === 'custom') setTimeout(() => box.current?.querySelector('textarea')?.focus()) }}><I size={17} />{L(ar, en)}</button>)}</div>}
    <Grow className="inp aif-t" value={a.prompt || ''} maxLength={2000} autoFocus={a.kind === 'custom'} aria-label={L('المطلوب', 'What to write')} placeholder={a.kind === 'custom' ? L('عايزه يكتب إيه لكل صف؟', 'What should it write for each row?') : L('ملحوظة إضافية، زي: جملة واحدة بالمصري', 'Anything to add? For example: one sentence, plain words')} onChange={(e: any) => put({ prompt: e.target.value })} onKeyDown={(e: any) => e.key !== 'Escape' && e.stopPropagation()} />
    {a.kind === 'custom' && !a.prompt?.trim() && <div className="aif-x">{ask.map(([ar, en]) => <button key={en} onClick={() => put({ prompt: L(ar, en) })}>{L(ar, en)}</button>)}</div>}
    <div className="aif-l">
      {a.kind === 'translate' && <Line t={L('اللغة', 'Into')}><Pick now={a.lang || 'en'} set={(v) => put({ lang: v })} list={LANGS} /></Line>}
      <button className="pl but" disabled={!!job} onClick={(e) => pop(e.currentTarget, (shut) => <Menu close={shut} items={FILLABLE.map((t) => ({ id: t, ...typeRow(t), desc: undefined, on: t === p.type, f: () => { if (t !== p.type) setProp(db, id, { type: t }) } }))} />, { w: 220 })}><span>{L('شكل الإجابة', 'Answer as')}</span><div className="row"><TypeIcon t={p.type} />{typeName(p.type)}<ChevronDown size={14} /></div></button>
      <div className="pl"><span>{L('حدّثه لوحده', 'Keep it up to date')}<small>{L('بعد آخر تعديل في الصف بدقيقتين', 'Two minutes after a row’s last change')}</small></span><div><Sw on={!!a.auto} set={(v) => { put({ auto: v }); setTimeout(() => save()) }} /></div></div>
    </div>
    <footer className="aif-f">
      {tried && <div className="aif-o"><small><PropIcon p={{ type: 'title' } as Prop} s={13} /><span className="ell"><bdi>{tried.title || UNTITLED()}</bdi></span></small><div>{job || busy ? <Spin size={16} /> : isBlank(p, tried) && p.type !== 'checkbox' ? <span className="dim">{end?.err ? errText(end.err) : L('الصف مافيهوش المعلومة دي', 'The row does not say this')}</span> : <Val p={p} r={tried} db={db} />}</div></div>}
      {job && !one ? <div className="aif-g"><div className="row"><Spin size={16} /><span className="sp">{L('بيملا العمود', 'Filling the column')}</span><span className="num ltr mut">{job.done} / {job.of}</span><button className="btn sm" onClick={() => call('ai.fill.stop', { db, prop: id }).catch(() => {})}><Square size={12} fill="currentColor" />{L('وقّف', 'Stop')}</button></div><i><i style={{ width: `${(100 * job.done) / Math.max(1, job.of)}%` }} /></i></div> : <>
        {end && !one && <p className={cx('aif-e', end.err && 'red')}>{end.err ? errText(end.err) + ' ' : ''}{L(`اتملا ${good} من ${end.of}`, `${good} of ${end.of} filled`)}{end.none ? L(`، و${end.none} مافيهمش المعلومة`, `; ${end.none} do not say`) : ''}{end.bad ? L(`، و${end.bad} ماردش عليهم`, `; ${end.bad} got no answer`) : ''}</p>}
        {look && look.rows > 0 && <div className="seg" role="tablist">{[[false, L('الخانات الفاضية', 'Empty cells'), look.empty], [true, L('كل الصفوف', 'All rows'), look.rows]].map(([v, t, c]: any) => <button key={String(v)} role="tab" aria-selected={all === v} className={cx(all === v && 'on')} onClick={() => setAll(v)}>{t}<span className="num dim">{c}</span></button>)}</div>}
        <div className="row"><button className="btn main sp" disabled={busy || !!job || !n || !ready(a)} onClick={() => run()}>{busy && !one ? <Spin size={16} /> : <Sparkles size={16} />}{look && !n ? (look.rows ? L('مافيش خانات فاضية', 'No empty cells') : L('مافيش صفوف لسه', 'No rows yet')) : L('املا العمود', 'Fill the column')}</button>{sample && <button className="btn" disabled={busy || !!job || !ready(a)} data-tip={L('شوف النتيجة على صف واحد الأول', 'See the result on one row first')} onClick={() => run([sample.id])}>{L('جرّب صف', 'Try one')}</button>}</div>
        <p className="aif-c">{n > 0 && (isAdmin() || usd >= 1) && <span>{L(`التكلفة حوالي ${cost}`, `Costs about ${cost}`)}</span>}{p.ai && <button className="lnk" onClick={() => { dirty.current = false; setProp(db, id, { ai: null as any }); close() }}>{L('وقف الملء للعمود ده', 'Turn off for this column')}</button>}</p></>}
    </footer>
  </div>
}
