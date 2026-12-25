// Filling in a form: the page behind a form's link, and the same thing as a preview inside the database.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, CalendarDays, Check, ChevronDown, CircleCheckBig, FileText, Lock, Moon, Paperclip, Sun, Upload, X } from 'lucide-react'
import type { Prop } from '../../shared/types.ts'
import { shown, wrong, type Answers, type AskOut, type FormOut } from '../../shared/forms.ts'
import { fmtDate } from '../../shared/dates.ts'
import { fold } from '../../shared/engine.ts'
import { ApiError, call, getJson, pickFiles } from './api.ts'
import { errText, fname, L, lang, setLang, size } from './i18n.ts'
import { env, local, setLocal, UNTITLED } from './store.ts'
import { isDark, setLook } from './look.ts'
import { cx, FG, Grow, Loading, PIcon, pop, Spin } from './ui.tsx'
import { coverStyle, DatePick } from './pickers.tsx'

const asProp = (q: AskOut): Prop => ({ id: q.p, name: q.name, type: q.type, opts: q.opts, num: q.num })
export interface FillO { f: FormOut; send?: (a: Answers) => Promise<void>; put?: (file: File, on: (n: number) => void) => Promise<any>; keep?: string }

export function Fill({ f, send, put, keep }: FillO) {
  const [a, setA] = useState<Answers>(() => (keep ? local<Answers>('form:' + keep, {}) : {})), [bad, setBad] = useState<Record<string, string>>({}), [st, setSt] = useState<'ask' | 'busy' | 'done'>('ask'), [err, setErr] = useState(''), trap = useRef<HTMLInputElement>(null), box = useRef<HTMLFormElement>(null)
  const props = useMemo(() => f.qs.map(asProp), [f]), qs = shown(f.qs, props, a, env())
  const set = (q: AskOut, v: any) => { const n = { ...a, [q.p]: v }; if (v == null || v === '') delete n[q.p]; setA(n); if (keep) setLocal('form:' + keep, n); if (bad[q.p]) { const b = { ...bad }; delete b[q.p]; setBad(b) } }
  const check = (q: AskOut) => { const w = wrong(q, asProp(q), a[q.p]); return w && w !== 'answer_needed' ? setBad((b) => ({ ...b, [q.p]: w })) : undefined }
  const go = async (e: React.FormEvent) => {
    e.preventDefault()
    const b: Record<string, string> = {}
    for (const q of qs) { const w = wrong(q, asProp(q), a[q.p]); if (w) b[q.p] = w }
    setBad(b); setErr('')
    const first = qs.find((q) => b[q.p])
    if (first) { const el = box.current!.querySelector<HTMLElement>(`[data-q="${first.p}"]`); el?.scrollIntoView({ block: 'center', behavior: 'smooth' }); (el?.querySelector('input,textarea,button') as HTMLElement)?.focus({ preventScroll: true }); return }
    if (!send) { setSt('done'); return }
    setSt('busy')
    try {
      const out: Answers = Object.fromEntries(qs.filter((q) => a[q.p] != null).map((q) => [q.p, a[q.p]]))
      if (trap.current?.value) out.site = trap.current.value
      await send(out)
      if (keep) setLocal('form:' + keep, null)
      if (f.thanks?.redirect && /^https?:\/\//.test(f.thanks.redirect)) { location.href = f.thanks.redirect; return }
      setSt('done'); scrollTo({ top: 0 })
    } catch (x: any) { setSt('ask'); setErr(x instanceof ApiError ? x.message : errText('')) }
  }
  const acc = f.color && f.color !== 'default' ? ({ '--acc': FG[f.color], '--acct': FG[f.color], '--accs': `color-mix(in srgb, ${FG[f.color]} 12%, var(--sheet))` } as React.CSSProperties) : undefined
  const head = <>{f.cover && <div className="fm-cover" style={coverStyle(f.cover)} />}<div className={cx('fm-head', !!f.cover && 'up')}>{f.icon && <span className="fm-icon"><PIcon icon={f.icon} s={f.icon.t === 'emoji' ? 40 : 44} /></span>}<h1 dir="auto">{f.title}</h1>{f.desc && <p dir="auto">{f.desc}</p>}</div></>
  if (f.shut) return <div className="fm" style={acc}>{head}<Say icon={<Lock size={24} />} t={L('الفورم اتقفل', 'This form is closed')} d={f.shut === 'full' ? L('وصل لأقصى عدد من الردود.', 'It has reached its limit of answers.') : f.shut === 'ended' ? L('معاد استقبال الردود خلص.', 'The time for answers has passed.') : L('مبقاش بيستقبل ردود.', 'It no longer takes answers.')} /></div>
  if (st === 'done') return <div className="fm" style={acc}>{head}<Say ok icon={<CircleCheckBig size={26} />} t={f.thanks?.title || L('وصلنا ردك، شكرًا', 'Thank you, we got your answer')} d={f.thanks?.desc}>{f.thanks?.again !== false && <button className="btn" onClick={() => { setA({}); setSt('ask') }}>{L('ابعت رد تاني', 'Send another answer')}</button>}</Say></div>
  return <form className="fm" style={acc} ref={box} onSubmit={go} noValidate>{head}
    {qs.map((q) => <Ask key={q.p} q={q} v={a[q.p]} set={(v) => set(q, v)} bad={bad[q.p]} put={put} blur={() => check(q)} />)}
    {!f.qs.length && <p className="mut">{L('مفيش أسئلة لسه.', 'There are no questions yet.')}</p>}
    <label className="fm-trap" aria-hidden="true">Website<input ref={trap} tabIndex={-1} autoComplete="off" /></label>
    {err && <p className="fm-err" role="alert">{err}</p>}
    {!!f.qs.length && <button className="btn main fm-go" disabled={st === 'busy'}>{st === 'busy' && <Spin size={16} />}{f.submit || L('ابعت', 'Submit')}</button>}
  </form>
}
const Say = ({ icon, t, d, ok, children }: { icon: ReactNode; t: string; d?: string; ok?: boolean; children?: ReactNode }) => <div className="fm-say"><span className={cx(ok && 'ok')}>{icon}</span><h2 dir="auto">{t}</h2>{d && <p dir="auto">{d}</p>}{children}</div>

function Ask({ q, v, set, bad, put, blur }: { q: AskOut; v: any; set: (v: any) => void; bad?: string; put?: FillO['put']; blur: () => void }) {
  const id = 'q-' + q.p, one = !['select', 'status', 'multi', 'files', 'checkbox'].includes(q.type)
  const T = one ? 'label' : 'div'
  return <div className={cx('fm-q', bad && 'bad')} data-q={q.p}><T className="fm-t" {...(one ? { htmlFor: id } : { id: id + 't' })} dir="auto">{q.title || q.name}{q.req && <i aria-label={L('مطلوب', 'required')}>*</i>}</T>{q.desc && <p dir="auto">{q.desc}</p>}
    <Field q={q} v={v} set={set} id={id} put={put} blur={blur} />{bad && <small role="alert">{errText(bad)}</small>}</div>
}
function Field({ q, v, set, id, put, blur }: { q: AskOut; v: any; set: (v: any) => void; id: string; put?: FillO['put']; blur: () => void }) {
  const text = { id, placeholder: ' ', className: 'inp', value: v ?? '', onBlur: blur, maxLength: q.max || 20000, 'aria-required': q.req || undefined }
  switch (q.type) {
    case 'title': case 'text': return q.long ? <Grow {...text} className="inp area" dir="auto" onChange={(e: any) => set(e.target.value)} /> : <input {...text} dir="auto" autoComplete={q.type === 'title' ? 'off' : undefined} onChange={(e) => set(e.target.value)} />
    case 'email': return <input {...text} type="email" inputMode="email" autoComplete="email" dir="ltr" placeholder="name@example.com" onChange={(e) => set(e.target.value)} />
    case 'phone': return <input {...text} type="tel" inputMode="tel" autoComplete="tel" dir="ltr" placeholder="+966" onChange={(e) => set(e.target.value)} />
    case 'url': return <input {...text} type="url" inputMode="url" dir="ltr" placeholder="https://" onChange={(e) => set(e.target.value)} />
    case 'number': return <Num {...text} v={v} set={set} />
    case 'checkbox': return <button type="button" role="checkbox" aria-checked={!!v} aria-labelledby={id + 't'} className={cx('fm-opt', v && 'on')} onClick={() => set(!v || null)}><i className="sq">{v && <Check size={13} strokeWidth={3} />}</i>{L('أيوه', 'Yes')}</button>
    case 'date': return <button type="button" id={id} className="inp fm-pick" onClick={(e) => pop(e.currentTarget, (close) => <DatePick value={v} set={(d) => { set(d); if (d && d.s.length === 10 && !v) close() }} close={close} reminder={false} />, { w: 288 })}><CalendarDays size={17} />{v ? <bdi>{fmtDate(v, env().now, lang, { fmt: 'full' })}</bdi> : <span className="ph">{L('اختار التاريخ', 'Choose a date')}</span>}<span className="sp" />{v && <span role="button" aria-label={L('امسح', 'Clear')} onClick={(e) => { e.stopPropagation(); set(null) }}><X size={15} /></span>}</button>
    case 'select': case 'status': case 'multi': return <Choose q={q} v={v} set={set} id={id} list={(q.opts || []).map((o) => ({ id: o.id, name: o.name, color: o.color }))} many={q.type === 'multi'} />
    case 'person': case 'relation': return <Choose q={q} v={v} set={(n) => set(n == null ? null : Array.isArray(n) ? n : [n])} id={id} list={q.list || []} many={!q.one} long />
    case 'files': return <Files v={v} set={set} put={put} id={id} />
  }
  return null
}
/** Keeps what is typed, so "1." or "-" can be on the way to a number. */
function Num({ v, set, onBlur, ...p }: any) {
  const [t, setT] = useState(v == null ? '' : String(v))
  useEffect(() => { if (v == null) setT((q) => (q && Number.isFinite(+q) ? '' : q)) }, [v])
  return <input {...p} value={t} inputMode="decimal" dir="ltr" onBlur={onBlur} onChange={(e) => { const s = e.target.value.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/٫/g, '.').replace(/[,٬\s]/g, ''); setT(s); set(s === '' ? null : Number.isFinite(+s) ? +s : s) }} />
}
type Opt1 = { id: string; name: string; color?: string; icon?: any; avatar?: string | null }
function Choose({ q, v, set, id, list, many, long }: { q: AskOut; v: any; set: (v: any) => void; id: string; list: Opt1[]; many: boolean; long?: boolean }) {
  const l: string[] = v == null ? [] : Array.isArray(v) ? v : [v], on = (k: string) => l.includes(k)
  const flip = (k: string) => { if (!many) set(on(k) ? null : k); else { const n = on(k) ? l.filter((x) => x !== k) : [...l, k]; set(n.length ? n : null) } }
  const pic = (o: Opt1) => (q.type === 'person' ? <span className="face" style={{ width: 22, height: 22, fontSize: 11, background: o.color }}>{o.avatar ? <img src={o.avatar} alt="" /> : o.name[0]}</span> : q.type === 'relation' ? <PIcon icon={o.icon} s={18} /> : null)
  if (!long && list.length <= 9) return <div className="fm-opts" role={many ? 'group' : 'radiogroup'} aria-labelledby={id + 't'}>{list.map((o) => <button type="button" key={o.id} role={many ? 'checkbox' : 'radio'} aria-checked={on(o.id)} className={cx('fm-opt', on(o.id) && 'on')} onClick={() => flip(o.id)}><i className={many ? 'sq' : 'rad'}>{on(o.id) && (many ? <Check size={13} strokeWidth={3} /> : <b />)}</i><span dir="auto">{o.name}</span></button>)}{!list.length && <span className="mut">{L('مفيش اختيارات.', 'There are no options.')}</span>}</div>
  return <><button type="button" id={id} aria-labelledby={id + 't'} className="inp fm-pick" onClick={(e) => pop(e.currentTarget, (close) => <Pick list={list} on={on} pic={pic} flip={(k) => { flip(k); if (!many) close() }} l={l} many={many} />, { match: true, w: 300 })}>{l.length ? <span className="fm-chips">{l.map((k) => { const o = list.find((x) => x.id === k); return o && <span key={k}>{pic(o)}<span dir="auto">{o.name || UNTITLED()}</span></span> })}</span> : <span className="ph">{L('اختار', 'Choose')}</span>}<span className="sp" /><ChevronDown size={16} /></button></>
}
function Pick({ list, on, pic, flip, many }: { list: Opt1[]; on: (k: string) => boolean; pic: (o: Opt1) => ReactNode; flip: (k: string) => void; l: string[]; many: boolean }) {
  const [t, setT] = useState(''), [mine, setMine] = useState<Set<string>>(() => new Set(list.filter((o) => on(o.id)).map((o) => o.id))), f = fold(t.trim())
  return <><div className="msearch">{<input autoFocus value={t} onChange={(e) => setT(e.target.value)} placeholder={L('ابحث', 'Search')} />}</div><div className="mlist" role="listbox">{list.filter((o) => !f || fold(o.name).includes(f)).slice(0, 300).map((o) => <button type="button" key={o.id} role="option" aria-selected={mine.has(o.id)} className="mi" onClick={() => { const n = new Set(many ? mine : []); if (mine.has(o.id)) n.delete(o.id); else n.add(o.id); setMine(n); flip(o.id) }}>{pic(o)}<span className="sp ell" dir="auto">{o.name || UNTITLED()}</span>{mine.has(o.id) && <Check size={16} className="acc" />}</button>)}</div></>
}
interface F1 { url: string; name: string; size?: number; mime?: string }
function Files({ v, set, put, id }: { v?: F1[]; set: (v: F1[] | null) => void; put?: FillO['put']; id: string }) {
  const [busy, setBusy] = useState<{ k: number; name: string; n: number; bad?: string }[]>([]), [over, setOver] = useState(false), now = useRef<F1[]>(v || [])
  now.current = v || []
  const add = async (fs: File[]) => {
    for (const f of fs.slice(0, 20)) {
      const k = Math.random()
      setBusy((b) => [...b, { k, name: f.name, n: 0 }])
      try { const r = put ? await put(f, (n) => setBusy((b) => b.map((x) => (x.k === k ? { ...x, n } : x)))) : { url: '#', name: f.name, size: f.size }; now.current = [...now.current, { url: r.url, name: r.name, size: r.size, mime: r.mime }]; set(now.current); setBusy((b) => b.filter((x) => x.k !== k)) } catch (e: any) { setBusy((b) => b.map((x) => (x.k === k ? { ...x, bad: e?.message || errText('') } : x))) }
    }
  }
  return <div className="fm-files">{(v || []).map((f, i) => <div key={f.url + i} className="fm-file"><Paperclip size={15} /><span className="ell sp" dir="auto">{fname(f.name)}</span><small>{f.size ? size(f.size) : ''}</small><button type="button" aria-label={L('شيل', 'Remove')} onClick={() => { const n = v!.filter((_, k) => k !== i); set(n.length ? n : null) }}><X size={15} /></button></div>)}
    {busy.map((b) => <div key={b.k} className={cx('fm-file', b.bad && 'bad')}>{b.bad ? <X size={15} /> : <Spin size={15} />}<span className="ell sp" dir="auto">{b.name}</span><small>{b.bad || Math.round(b.n * 100) + '%'}</small>{b.bad && <button type="button" aria-label={L('شيل', 'Remove')} onClick={() => setBusy((l) => l.filter((x) => x.k !== b.k))}><X size={15} /></button>}</div>)}
    <button type="button" id={id} className={cx('fm-drop', over && 'over')} onClick={async () => add(await pickFiles('', true))} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]) }}><Upload size={18} />{L('اختار ملفات أو اسحبها هنا', 'Choose files or drop them here')}</button></div>
}

/* ---------- the page behind the link ---------- */
export const putFile = (id: string) => (f: File, on: (n: number) => void) => new Promise<any>((ok, no) => {
  const x = new XMLHttpRequest()
  x.open('POST', `/api/form/${id}/upload?name=${encodeURIComponent(f.name)}`)
  x.setRequestHeader('content-type', 'application/octet-stream')
  x.upload.onprogress = (e) => e.lengthComputable && on(e.loaded / e.total)
  x.onload = () => { let r: any = {}; try { r = JSON.parse(x.responseText) } catch { /* not ours */ } if (x.status < 300) ok(r); else no(new ApiError(r.error || (x.status === 413 ? 'file_too_big' : 'server'), x.status)) }
  x.onerror = () => no(new ApiError('offline', 0))
  x.send(f)
})
export function FillPage({ id }: { id: string }) {
  const [f, setF] = useState<FormOut | null>(null), [err, setErr] = useState(''), [, re] = useState(0)
  useEffect(() => { Promise.all([call<FormOut>('form.open', { id }), getJson('/api/public').catch(() => null)]).then(([x]) => { setF(x); document.title = x.title || 'DigiTell Docs' }, (e) => setErr(e?.message || errText(''))) }, [id])
  return <div className="fm-page"><header className="row"><span className="sp" /><button className="btn sm ghost" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} lang={lang === 'ar' ? 'en' : 'ar'}>{lang === 'ar' ? 'English' : 'العربية'}</button><button className="ib" aria-label={L('فاتح أو غامق', 'Light or dark')} onClick={() => { setLook({ mode: isDark() ? 'light' : 'dark' }); re((n) => n + 1) }}>{isDark() ? <Sun size={17} /> : <Moon size={17} />}</button></header>
    {err ? <div className="fm"><Say icon={<FileText size={24} />} t={L('الفورم مش متاح', 'This form is not available')} d={err} /></div> : !f ? <Loading /> : f.need ? <div className="fm"><div className="fm-head"><h1 dir="auto">{f.title}</h1></div><Say icon={<Lock size={24} />} t={L('الفورم ده لأعضاء الفريق', 'This form is for team members')} d={f.ws ? L(`ادخل بحسابك في ${f.ws} وارجع للينك.`, `Sign in to ${f.ws}, then open the link again.`) : undefined}><a className="btn main" href="/">{L('ادخل', 'Sign in')}<ArrowRight size={16} className={lang === 'ar' ? 'turn' : undefined} /></a></Say></div>
      : <>{f.draft && <p className="fm-draft">{L('معاينة: الفورم لسه مش متشارك، وانت بس اللي شايفه.', 'Preview: this form is not shared yet, so only your team can see it.')}</p>}<Fill f={f} keep={id} put={putFile(id)} send={async ({ site, ...vals }) => { await call('form.send', { id, vals, site }) }} />{f.me && !f.shut && !f.anon && <p className="fm-foot">{L(`هتتبعت باسم ${f.me}`, `You are answering as ${f.me}`)}</p>}</>}
    <footer className="fm-by"><img src="/logo.png" alt="DigiTell" height={18} /><span>Docs</span></footer></div>
}
