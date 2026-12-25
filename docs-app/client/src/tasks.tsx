// DigiTell Tasks from inside a page: a line becomes a task there, or points to one that is there already.
import { useEffect, useState, type FormEvent } from 'react'
import { CalendarDays, CircleCheckBig, Circle, ExternalLink, Search, X } from 'lucide-react'
import { fmtDate } from '../../shared/dates.ts'
import { ApiError, call } from './api.ts'
import { errText, L, lang } from './i18n.ts'
import { DatePick, PeoplePick } from './pickers.tsx'
import { bump, env, nameOf, S, toast, useT } from './store.ts'
import { cx, Face, pop, Seg, Spin, touch, type Anchor } from './ui.tsx'
import './css/tasks.css'

export interface TaskLink { title: string; url: string }
interface Found extends TaskLink { id: string; who: string; due: string; client: string; done: boolean }

/** `page` is where the line lives: a new task carries its link. */
export const taskPop = (a: Anchor, text: string, done: (t: TaskLink) => void, page?: string) =>
  pop(a, (close) => <Box text={text.trim().slice(0, 500)} page={page} done={(t) => { close(); done(t) }} />, { side: 'bottom-start', w: 'min(384px, calc(100vw - 24px))' })

function Box({ text, page, done }: { text: string; page?: string; done: (t: TaskLink) => void }) {
  useT('me')
  const [tab, setTab] = useState<'new' | 'old'>('new')
  if (!S.me.prefs.tasks) return <Key />
  return <div className="pform">
    <Seg value={tab} set={setTab} list={[['new', L('مهمة جديدة', 'New task')], ['old', L('موجودة في Tasks', 'Already in Tasks')]]} />
    {tab === 'new' ? <New text={text} page={page} done={done} /> : <Old done={done} />}
  </div>
}

function Key() {
  const [k, setK] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const save = async (e: FormEvent) => {
    e.preventDefault(); if (busy || !k.trim()) return
    setBusy(true); setErr('')
    try { await call('tasks.key', { key: k.trim() }); S.me.prefs.tasks = true; bump('me') } catch (x) { setErr(errText((x as ApiError).code)); setBusy(false) }
  }
  return <form className="pform" onSubmit={save}>
    <h4>{L('وصّل حسابك في DigiTell Tasks', 'Connect your DigiTell Tasks account')}</h4>
    <p className="mut">{L('مرة واحدة بس: من صفحتك الشخصية في Tasks، افتح الوصول للبرامج التانية، واعمل مفتاح وحطه هنا.', 'Only once: on your profile in Tasks, open access for other programs, make a key and put it here.')}</p>
    <input className="inp" dir="ltr" autoFocus={!touch} autoComplete="off" spellCheck={false} value={k} placeholder="tk_…" aria-label={L('مفتاح DigiTell Tasks', 'DigiTell Tasks key')} onChange={(e) => setK(e.target.value)} />
    {err && <p className="tk-e" role="alert">{err}</p>}
    <div className="tk-f">{S.pub?.tasksUrl && <a className="btn ghost" href={S.pub.tasksUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} />{L('افتح Tasks', 'Open Tasks')}</a>}<button className="btn main" disabled={busy || !k.trim()}>{busy ? <Spin size={16} /> : null}{L('وصّل', 'Connect')}</button></div>
  </form>
}

function New({ text, page, done }: { text: string; page?: string; done: (t: TaskLink) => void }) {
  const [title, setTitle] = useState(text), [who, setWho] = useState<string[]>([S.me.id]), [due, setDue] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const make = async (e: FormEvent) => {
    e.preventDefault(); if (busy || !title.trim()) return
    setBusy(true); setErr('')
    let t: Found
    try { t = await call('tasks.new', { title: title.trim(), assignee: who[0] ? nameOf(who[0]) : undefined, due_on: due || undefined, page }) } catch (x) { setErr(errText((x as ApiError).code)); setBusy(false); return }
    toast(L('المهمة اتعملت في DigiTell Tasks', 'The task is in DigiTell Tasks'), { act: { label: L('افتحها', 'Open'), f: () => { window.open(t.url, '_blank', 'noopener') } } })
    done({ title: t.title || title.trim(), url: t.url })
  }
  return <form className="tk" onSubmit={make}>
    <label className="fld"><span>{L('المهمة', 'Task')}</span><input className="inp" dir="auto" autoFocus={!touch} maxLength={500} value={title} placeholder={L('إيه المطلوب؟', 'What needs doing?')} onChange={(e) => setTitle(e.target.value)} /></label>
    <div className="tk-2">
      <div className="fld"><span>{L('المسؤول', 'Assignee')}</span><button type="button" className="inp tk-b" onClick={(e) => pop(e.currentTarget, (close) => <PeoplePick one value={who} set={setWho} close={close} />, { side: 'bottom-start', w: 260 })}>{who[0] ? <><Face id={who[0]} s={20} tip={false} /><span className="ell" dir="auto">{nameOf(who[0])}</span></> : <span className="dim">{L('من غير', 'No one')}</span>}</button></div>
      <div className="fld"><span>{L('التسليم', 'Due')}</span><button type="button" className="inp tk-b" onClick={(e) => pop(e.currentTarget, (close) => <DatePick day value={due ? { s: due } : null} set={(v) => setDue(v?.s.slice(0, 10) || '')} close={close} />, { side: 'bottom-end' })}><CalendarDays size={16} className="dim" />{due ? <span className="ell">{fmtDate({ s: due }, env().now, lang)}</span> : <span className="dim">{L('من غير تاريخ', 'No date')}</span>}{due && <X size={15} className="dim tk-x" role="button" aria-label={L('شيل التاريخ', 'Clear the date')} onClick={(e) => { e.stopPropagation(); setDue('') }} />}</button></div>
    </div>
    {err && <p className="tk-e" role="alert">{err}</p>}
    <div className="tk-f"><small className="mut sp">{page ? L('لينك الصفحة دي هيبقى جوه المهمة.', 'The task will carry a link to this page.') : ''}</small><button className="btn main" disabled={busy || !title.trim()}>{busy ? <Spin size={16} /> : null}{L('اعمل المهمة', 'Make the task')}</button></div>
  </form>
}

function Old({ done }: { done: (t: TaskLink) => void }) {
  const [q, setQ] = useState(''), [l, setL] = useState<Found[] | null>(null), [at, setAt] = useState(0), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  useEffect(() => {
    let live = true
    const t = setTimeout(() => { setBusy(true); call('tasks.find', { q: q.trim() }).then((r) => { if (live) { setL(r); setAt(0); setErr('') } }).catch((e) => { if (live) { setL([]); setErr(errText((e as ApiError).code)) } }).finally(() => { if (live) setBusy(false) }) }, q ? 220 : 0)
    return () => { live = false; clearTimeout(t) }
  }, [q])
  const keys = (e: React.KeyboardEvent) => {
    if (!l?.length) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((n) => Math.max(0, Math.min(l.length - 1, n + (e.key === 'ArrowDown' ? 1 : -1)))) }
    if (e.key === 'Enter') { e.preventDefault(); if (l[at]) done(l[at]) }
  }
  return <>
    <div className="msearch"><Search size={15} /><input autoFocus={!touch} dir="auto" value={q} placeholder={L('ابحث باسم المهمة', 'Search by the task’s name')} onChange={(e) => setQ(e.target.value)} onKeyDown={keys} />{busy && <Spin size={15} />}</div>
    <div className="tk-l">{!l ? <div className="mempty"><Spin /></div> : !l.length ? <div className="mempty">{err || L('مفيش مهام بالاسم ده', 'No tasks with that name')}</div>
      : l.map((t, n) => <button type="button" key={t.id} className={cx('mi tall', n === at && 'at')} onPointerMove={() => n !== at && setAt(n)} onClick={() => done(t)}>
        <span className="mic">{t.done ? <CircleCheckBig className="okc" /> : <Circle />}</span><span className="mtx"><span className="hug" dir="auto">{t.title}</span><small>{[t.who, t.client, t.due && fmtDate({ s: t.due }, env().now, lang)].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && ' · '}<bdi>{x}</bdi></span>)}</small></span></button>)}</div>
  </>
}
