// Tables that follow an outside source: connecting one, checking its columns first, and looking after it later.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronDown, CircleAlert, CircleCheck, ExternalLink, Eye, EyeOff, KeyRound, ListPlus, Lock, Plus, RefreshCw, Search, TriangleAlert, Unplug, X } from 'lucide-react'
import { EVERY, HISTORY, type FeedCol, type FeedConf, type FeedKey, type FeedKind, type FeedLook, type FeedRun } from '../../shared/feeds.ts'
import type { PropType } from '../../shared/types.ts'
import { fold } from '../../shared/engine.ts'
import { call } from './api.ts'
import { ago, count, errText, L, lang, rtl, when } from './i18n.ts'
import { bump, nameOf, oops, putPage, S, toast, tryIt, UNTITLED, useT } from './store.ts'
import { ask, cx, Face, Ib, Loading, menu, modal, Seg, Spin, Sw, type Item } from './ui.tsx'
import { placeOf, wherePop, type Spot } from './actions.tsx'
import { go, pagePath } from './route.ts'
import { bid, schema } from '../../shared/schema.ts'
import { K, Sheet, Steps, useSpot } from './import.tsx'
import { TypeIcon } from './db/types.tsx'
import { everyText, feedName, feedNow, FeedTile, KIND, rowsText } from './feedkinds.tsx'
import type { Ed } from './editor/ed.ts'
import './css/feed.css'

interface Draft { conf: FeedConf; key: FeedKey }
interface Trouble { err: string; detail?: string }
interface Looked extends FeedLook { look: string }
interface Info { list: FeedKind[]; tasksKey: boolean; urls: { sprint: string | null; tasks: string | null } }
const empty = (): Draft => ({ conf: {}, key: {} })
const Out = ({ to, children }: { to: string; children: ReactNode }) => <a className="lnk" href={to} target="_blank" rel="noopener noreferrer">{children}</a>
const Oops = ({ e }: { e: Trouble | null }) => (e ? <div className="fd-err" role="alert"><CircleAlert size={17} /><div><p>{errText(e.err)}</p>{e.detail && <small><bdi>{e.detail}</bdi></small>}</div></div> : null)
const Fld = ({ t, hint, children }: { t: ReactNode; hint?: ReactNode; children: ReactNode }) => <div className="fld"><span>{t}</span>{children}{hint && <small className="fd-hint">{hint}</small>}</div>

/* ---------- small inputs ---------- */
/** A key as it is pasted: hidden, with a way to look at it. */
function KeyIn({ value, set, place, auto, saved }: { value: string; set: (v: string) => void; place: string; auto?: boolean; saved?: boolean }) {
  const [show, setShow] = useState(false), hint = saved ? L('محفوظ. سيبه فاضي لو مش هتغيّره', 'Saved. Leave empty to keep it') : place
  // What is pasted runs left to right; a hint in Arabic does not.
  const words = !value && /[\u0600-\u06ff]/.test(hint)
  return <span className="inp fd-key"><KeyRound size={15} /><input autoFocus={auto} className={words ? 'words' : 'ltr'} type={show ? 'text' : 'password'} autoComplete="off" spellCheck={false} value={value} aria-label={L('المفتاح', 'Key')} placeholder={hint} onChange={(e) => set(e.target.value)} />{!!value && <button type="button" className="ib s" aria-label={show ? L('اخفيه', 'Hide') : L('وريه', 'Show')} onClick={() => setShow(!show)}>{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>}</span>
}
/** Names typed one after the other, or chosen from what the key can see. */
function Names({ value, set, place, pick, off, label, auto }: { auto?: boolean; value: string[]; set: (l: string[]) => void; place: string; pick: () => Promise<{ id: string; name: string; hint?: string }[] | null>; off?: boolean; label: string }) {
  const [t, setT] = useState(''), [busy, setBusy] = useState(false)
  const now = useRef(value); now.current = value
  const put = (l: string[]) => { now.current = l; set(l) }
  const add = (s: string) => { const l = s.split(/[\s,،]+/).map((x) => x.trim()).filter(Boolean); if (l.length) put([...new Set([...now.current, ...l])]); setT('') }
  const open = async (el: Element) => {
    setBusy(true)
    const l = await pick()
    setBusy(false)
    if (!l || !el.isConnected) return
    menu(el, () => l.map((x): Item => ({ id: x.id, text: x.name, hint: x.hint === x.name ? undefined : x.hint, on: now.current.includes(x.id), keep: true, f: () => put(now.current.includes(x.id) ? now.current.filter((q) => q !== x.id) : [...now.current, x.id]) })), { w: 320, search: true, empty: L('المفتاح ده مش شايف حاجة', 'This key cannot see anything') })
  }
  return <div className="fd-names"><div className="inp" onClick={(e) => (e.currentTarget.querySelector('input') as HTMLElement)?.focus()}>{value.map((v) => <span key={v} className="tag c-default"><bdi>{v}</bdi><button type="button" aria-label={L(`شيل ${v}`, `Remove ${v}`)} onClick={() => put(value.filter((q) => q !== v))}><X size={12} /></button></span>)}
    <input autoFocus={auto} className="ltr" value={t} placeholder={value.length ? '' : place} aria-label={label} spellCheck={false} onChange={(e) => (/[\s,،]$/.test(e.target.value) ? add(e.target.value) : setT(e.target.value))} onBlur={() => t.trim() && add(t)} onKeyDown={(e) => { if (e.key === 'Enter' && t.trim()) { e.preventDefault(); add(t) } if (e.key === 'Backspace' && !t && value.length) put(value.slice(0, -1)) }} /></div>
    <button type="button" className="btn line" disabled={off || busy} onClick={(e) => open(e.currentTarget)}>{busy ? <Spin size={15} /> : <ListPlus size={15} />}{L('اختار', 'Choose')}</button></div>
}
/** One thing out of what the key can see, or all of it. */
function One({ value, set, all, more = [], of, pick, off }: { value: string; set: (v: string) => void; all: string; more?: [string, string][]; of: string; pick: () => Promise<{ id: string; name: string; hint?: string }[] | null>; off?: boolean }) {
  const [busy, setBusy] = useState(false)
  const open = async (el: Element) => {
    setBusy(true)
    const l = await pick()
    setBusy(false)
    if (!l || !el.isConnected) return
    const item = (v: string, text: string, hint?: string): Item => ({ id: v, text, hint, on: value === v, f: () => set(v) })
    menu(el, [item('', all), ...more.map(([v, t]) => item(v, t)), { sep: true }, ...l.filter((x) => x.id.startsWith(of + ':')).map((x) => item(x.name, x.name, x.hint))], { w: 300, search: true })
  }
  return <button type="button" className="btn line fd-one" disabled={off || busy} onClick={(e) => open(e.currentTarget)}><span className="sp ell">{!value ? all : more.find(([v]) => v === value)?.[1] || <bdi>{value}</bdi>}</span>{busy ? <Spin size={15} /> : <ChevronDown size={15} />}</button>
}
const Days = ({ now, set, list, text }: { now: number; set: (n: number) => void; list: readonly number[]; text: (n: number) => string }) => <select className="sel" value={now} onChange={(e) => set(+e.target.value)}>{(list.includes(now) ? list : [...list, now]).map((n) => <option key={n} value={n}>{text(n)}</option>)}</select>
const span = (n: number) => (n === 0 ? L('كله', 'Everything') : n === 7 ? L('أسبوع', 'A week') : n === 30 ? L('شهر', 'A month') : n === 90 ? L('3 شهور', '3 months') : n === 180 ? L('6 شهور', '6 months') : n === 365 ? L('سنة', 'A year') : n === 730 ? L('سنتين', '2 years') : count(n, ['يوم', 'يومين', 'أيام', 'يوم'], ['day', 'days']))
const History = ({ conf, put }: { conf: FeedConf; put: (c: FeedConf) => void }) => <Fld t={L('يجيب المهام اللي اتغيرت في آخر', 'Bring what changed in the last')}><Days now={conf.days ?? 90} set={(days) => put({ days })} list={HISTORY} text={span} /></Fld>

/* ---------- what each source needs ---------- */
interface FormO { kind: FeedKind; d: Draft; set: (d: Draft) => void; info: Info; /** The table this belongs to, when something about it is being changed. */ db?: string; saved?: boolean; urls?: number; fail: (e: Trouble | null) => void; go: (d: Draft) => void; busy: boolean }
/** Things to choose from at the source, asked for once for each key. */
function usePick({ kind, d, db, fail }: FormO) {
  const kept = useRef<{ k: string; l: any[] } | null>(null)
  return async () => {
    const k = JSON.stringify([d.key.token, d.conf.site, d.conf.email])
    if (kept.current?.k === k) return kept.current.l
    fail(null)
    try {
      const r = await call('feed.pick', { kind, ...(db ? { db } : { ws: S.ws.id }), conf: d.conf.site ? { site: d.conf.site, email: d.conf.email } : {}, key: d.key })
      if (r.err) { fail(r); return null }
      kept.current = { k, l: r.list }
      return r.list as { id: string; name: string; hint?: string }[]
    } catch (e) { oops(e); return null }
  }
}
type Cal = 'google' | 'outlook' | 'apple'
function Form(o: FormO): ReactNode {
  const { kind, d, set, info, saved } = o, { conf, key } = d
  const put = (c: FeedConf) => set({ ...d, conf: { ...conf, ...c } }), tok = (token: string) => set({ ...d, key: { ...key, token } })
  const pick = usePick(o), ar = lang === 'ar', fresh = !o.db
  const [cal, setCal] = useState<Cal>('google'), [jql, setJql] = useState(!!conf.query && !conf.projects?.length), [bases, setBases] = useState<{ id: string; name: string }[] | null>(null), [busy, setBusy] = useState(false), [own, setOwn] = useState(false), [find, setFind] = useState('')
  const url = (p: string, auto = true) => <input className="inp ltr fd-url" dir="ltr" autoFocus={auto} spellCheck={false} aria-label={L('اللينك', 'Link')} placeholder={p} value={conf.url || ''} onChange={(e) => put({ url: e.target.value })} />
  switch (kind) {
    case 'sheet': return <>
      {fresh && <Steps list={ar ? [<>افتح الشيت، ومن <K>Share</K> خلي <K>General access</K> على <K>Anyone with the link</K>.</>, <>دوس <K>Copy link</K> والصق اللينك هنا:</>] : [<>Open the sheet. Under <K>Share</K>, set <K>General access</K> to <K>Anyone with the link</K>.</>, <>Press <K>Copy link</K> and paste it here:</>]} />}
      {url('https://docs.google.com/spreadsheets/d/…')}
      {!fresh && conf.tab !== undefined && <Fld t={L('اسم الشيت جوه الملف', 'The sheet inside the file')}><input className="inp" dir="auto" value={conf.tab} onChange={(e) => put({ tab: e.target.value })} /></Fld>}
      <p className="im-tip">{L('أي حد معاه اللينك بيقدر يفتح الشيت، فماتحطش فيه بيانات سرية. ملفات Excel وCSV على SharePoint أو Dropbox أو أي لينك مباشر بتنفع بنفس الطريقة.', 'Anyone who has the link can open the sheet, so keep private data out of it. Excel and CSV files on SharePoint, Dropbox or any direct link work the same way.')}</p></>
    case 'calendar': {
      const urls = key.urls?.length ? key.urls : [''], put1 = (i: number, v: string) => set({ ...d, key: { urls: urls.map((u, n) => (n === i ? v : u)) } })
      const how: Record<Cal, ReactNode[]> = ar ? {
        google: [<>من الكمبيوتر افتح إعدادات Google Calendar، واختار التقويم من <K>Settings for my calendars</K>.</>, <>تحت <K>Integrate calendar</K> انسخ <K>Secret address in iCal format</K>.</>],
        outlook: [<>من إعدادات Outlook افتح <K>Calendar</K> وبعدها <K>Shared calendars</K>.</>, <>تحت <K>Publish a calendar</K> اختار التقويم ودوس <K>Publish</K>، وانسخ لينك <K>ICS</K>.</>],
        apple: [<>في تطبيق Calendar دوس علامة المشاركة جنب اسم التقويم، وشغّل <K>Public Calendar</K>.</>, <>انسخ اللينك اللي بيظهر. بيبدأ بـ <K>webcal://</K></>],
      } : {
        google: [<>On a computer, open Google Calendar’s settings and pick the calendar under <K>Settings for my calendars</K>.</>, <>Under <K>Integrate calendar</K>, copy the <K>Secret address in iCal format</K>.</>],
        outlook: [<>In Outlook’s settings open <K>Calendar</K>, then <K>Shared calendars</K>.</>, <>Under <K>Publish a calendar</K> pick the calendar, press <K>Publish</K> and copy the <K>ICS</K> link.</>],
        apple: [<>In the Calendar app press the share sign beside the calendar and turn on <K>Public Calendar</K>.</>, <>Copy the link that appears. It starts with <K>webcal://</K></>],
      }
      return <>
        <Seg<Cal> value={cal} set={setCal} list={[['google', 'Google'], ['outlook', 'Outlook'], ['apple', 'iCloud']]} />
        <Steps list={how[cal]} />
        {!!o.urls && !key.urls?.some((u) => u.trim()) && <p className="note-b"><Lock size={16} /><span>{L('لينكات التقويم محفوظة. لو كتبت لينك هنا هياخد مكانها كلها.', 'The calendar links are saved. A link typed here takes the place of all of them.')}</span></p>}
        <div className="fd-urls">{urls.map((u, i) => <div key={i}><input className="inp ltr fd-url" dir="ltr" autoFocus={!i || i === urls.length - 1} spellCheck={false} aria-label={L('لينك التقويم', 'Calendar link')} placeholder="https://…/basic.ics" value={u} onChange={(e) => put1(i, e.target.value)} />{urls.length > 1 && <Ib tip={L('شيله', 'Remove')} onClick={() => set({ ...d, key: { urls: urls.filter((_, n) => n !== i) } })}><X size={16} /></Ib>}</div>)}
          {urls.length < 10 && !!urls[urls.length - 1].trim() && <button type="button" className="btn sm ghost" onClick={() => set({ ...d, key: { urls: [...urls, ''] } })}><Plus size={15} />{L('تقويم تاني', 'Another calendar')}</button>}</div>
        <div className="fd-two"><Fld t={L('من المواعيد اللي فاتت', 'Past events')}><Days now={conf.back ?? 30} set={(back) => put({ back })} list={[7, 30, 90, 365]} text={span} /></Fld><Fld t={L('من المواعيد الجاية', 'Coming events')}><Days now={conf.ahead ?? 180} set={(ahead) => put({ ahead })} list={[30, 90, 180, 365]} text={span} /></Fld></div>
        <Safely text={L('اللينك ده بيفتح مواعيدك لأي حد معاه، فبنحفظه مشفر ومابيظهرش لحد.', 'This link opens your events to whoever holds it, so it is stored encrypted and shown to nobody.')} /></>
    }
    case 'github': return <>
      <Fld t={L('المشاريع', 'Repositories')} hint={L('اكتب كل مشروع كده: company/project، أو اختارهم بعد ما تحط المفتاح.', 'Write each one like company/project, or choose them once a key is in.')}><Names auto={fresh} label={L('المشاريع', 'Repositories')} value={conf.repos || []} set={(repos) => put({ repos })} place="company/project" pick={pick} off={!key.token?.trim() && !saved} /></Fld>
      <Fld t={L('المفتاح (للمشاريع الخاصة)', 'Key (for private repositories)')} hint={ar ? <>من <Out to="https://github.com/settings/personal-access-tokens/new">صفحة المفاتيح في GitHub</Out> اختار المشاريع، ومن <K>Permissions</K> خلي <K>Issues</K> و<K>Pull requests</K> للقراية بس.</> : <>On <Out to="https://github.com/settings/personal-access-tokens/new">GitHub’s token page</Out> pick the repositories. Under <K>Permissions</K>, give <K>Issues</K> and <K>Pull requests</K> read access only.</>}><KeyIn value={key.token || ''} set={tok} place="github_pat_…" saved={saved} /></Fld>
      <div className="fd-two"><Fld t={L('يجيب إيه', 'What to bring')}><Seg value={conf.what || 'all'} set={(what) => put({ what })} list={[['all', L('الكل', 'Both')], ['issues', L('المشاكل', 'Issues')], ['pulls', 'Pull requests']]} /></Fld><History conf={conf} put={put} /></div>
      <Safely /></>
    case 'jira': return <>
      {fresh && <Steps list={ar ? [<>افتح <Out to="https://id.atlassian.com/manage-profile/security/api-tokens">صفحة المفاتيح في Atlassian</Out> ودوس <K>Create API token</K>.</>, <>انسخ المفتاح، واكتب بياناتك هنا:</>] : [<>Open <Out to="https://id.atlassian.com/manage-profile/security/api-tokens">Atlassian’s token page</Out> and press <K>Create API token</K>.</>, <>Copy the token and fill this in:</>]} />}
      <div className="fd-two"><Fld t={L('عنوان Jira', 'Jira address')}><input className="inp ltr" dir="ltr" autoFocus={fresh} spellCheck={false} placeholder="company.atlassian.net" value={conf.site || ''} onChange={(e) => put({ site: e.target.value })} /></Fld><Fld t={L('إيميلك هناك', 'Your email there')}><input className="inp ltr" dir="ltr" type="email" spellCheck={false} placeholder="name@company.com" value={conf.email || ''} onChange={(e) => put({ email: e.target.value })} /></Fld></div>
      <Fld t={L('المفتاح', 'Token')} hint={L('لو Jira عندكم على سيرفر الشركة، سيب الإيميل فاضي وحط Personal access token.', 'For Jira on your own server, leave the email empty and use a personal access token.')}><KeyIn value={key.token || ''} set={tok} place="ATATT…" saved={saved} /></Fld>
      <Fld t={<Seg value={jql ? 'q' : 'p'} set={(v) => { setJql(v === 'q'); put(v === 'q' ? { projects: [] } : { query: '' }) }} list={[['p', L('مشاريع كاملة', 'Whole projects')], ['q', L('بحث JQL', 'A JQL search')]]} />}>{jql ? <textarea className="inp ltr" dir="ltr" rows={2} spellCheck={false} placeholder="project = CRM AND status != Done" value={conf.query || ''} onChange={(e) => put({ query: e.target.value })} /> : <Names label={L('المشاريع', 'Projects')} value={conf.projects || []} set={(projects) => put({ projects })} place="CRM" pick={pick} off={!conf.site?.trim() || (!key.token?.trim() && !saved)} />}</Fld>
      <History conf={conf} put={put} /><Safely /></>
    case 'notion': {
      const list = async () => { setBusy(true); const l = await pick(); setBusy(false); if (l) setBases(l) }
      if (bases) return <><p className="mut">{bases.length ? L('اختار الجدول اللي هيفضل متزامن هنا:', 'Pick the database to keep in step here:') : L('المفتاح ده مش شايف أي جدول.', 'This key cannot see any database.')}</p>
        {bases.length > 8 && <label className="inp fd-find"><Search size={15} /><input autoFocus dir="auto" value={find} placeholder={L('ابحث باسم الجدول', 'Find a database')} onChange={(e) => setFind(e.target.value)} /></label>}
        <div className="fd-list">{bases.filter((b) => fold(b.name).includes(fold(find))).map((b) => <button type="button" key={b.id} className={cx(conf.base === b.id && 'on')} disabled={o.busy} onClick={() => { const n = { ...d, conf: { ...conf, base: b.id } }; set(n); if (fresh) o.go(n) }}><FeedTile k="notion" s /><span className="sp ell" dir="auto">{b.name}</span>{conf.base === b.id && (o.busy ? <Spin size={16} /> : <Check size={16} />)}</button>)}</div>
        <button type="button" className="lnk fd-back" onClick={() => setBases(null)}>{L('غيّر المفتاح', 'Use another key')}</button></>
      return <>
        <Steps list={ar ? [<>افتح <Out to="https://www.notion.so/developers/tokens">صفحة المفاتيح في Notion</Out> ودوس <K>New token</K>.</>, <>سيب صلاحية القراءة شغالة، واختار مدة طويلة. الجدول بيقف لما المفتاح يخلص.</>, <>انسخ المفتاح والصقه هنا:</>] : [<>Open <Out to="https://www.notion.so/developers/tokens">the tokens page in Notion</Out> and press <K>New token</K>.</>, <>Leave reading turned on and pick a long expiry. The table stops when the key ends.</>, <>Copy the key and paste it here:</>]} />
        <form className="im-key" onSubmit={(e) => { e.preventDefault(); if ((key.token?.trim() || saved) && !busy) list() }}><KeyRound size={17} /><input autoFocus className="ltr" type="password" autoComplete="off" spellCheck={false} aria-label={L('المفتاح', 'Key')} value={key.token || ''} placeholder={saved ? L('محفوظ. سيبه فاضي لو مش هتغيّره', 'Saved. Leave empty to keep it') : 'ntn_…'} onChange={(e) => tok(e.target.value)} /><button className={cx('btn', fresh && 'main')} disabled={busy || (!key.token?.trim() && !saved)}>{busy && <Spin size={16} />}{L('هات الجداول', 'List databases')}</button></form>
        <Safely /></>
    }
    case 'sprint': return <>
      {fresh && <Steps list={ar ? [<>افتح {info.urls.sprint ? <Out to={info.urls.sprint}>DigiTell Sprint</Out> : 'DigiTell Sprint'}، ومن صفحتك الشخصية ادخل على <K>Claude, ChatGPT and keys</K> واعمل مفتاح.</>, <>الصق المفتاح هنا:</>] : [<>Open {info.urls.sprint ? <Out to={info.urls.sprint}>DigiTell Sprint</Out> : 'DigiTell Sprint'}. From your profile go to <K>Claude, ChatGPT and keys</K> and make a key.</>, <>Paste the key here:</>]} />}
      <KeyIn value={key.token || ''} set={tok} place={L('المفتاح', 'Key')} auto={fresh} saved={saved} />
      <Fld t={L('يجيب إيه؟ (بحث JQL، ولو فاضي هييجي كل اللي بتشوفه)', 'What to bring? (a JQL search, or empty for all you can see)')}><input className="inp ltr" dir="ltr" spellCheck={false} placeholder="project = CLN ORDER BY key" value={conf.query || ''} onChange={(e) => put({ query: e.target.value })} /></Fld><Safely /></>
    case 'tasks': return <>
      {info.tasksKey && !own && !key.token ? <p className="note-b"><CircleCheck size={17} className="okc" /><span>{L('هنستخدم مفتاح DigiTell Tasks اللي حاطه في إعداداتك. ', 'Your DigiTell Tasks key from settings will be used. ')}<button type="button" className="lnk" onClick={() => setOwn(true)}>{L('استخدم مفتاح تاني', 'Use another key')}</button></span></p> : <>
        {fresh && <Steps list={ar ? [<>افتح {info.urls.tasks ? <Out to={info.urls.tasks}>DigiTell Tasks</Out> : 'DigiTell Tasks'}، ومن صفحتك الشخصية ادخل على <K>وصول للبرامج التانية</K> واعمل مفتاح.</>, <>الصق المفتاح هنا:</>] : [<>Open {info.urls.tasks ? <Out to={info.urls.tasks}>DigiTell Tasks</Out> : 'DigiTell Tasks'}. From your profile go to <K>Access for other programs</K> and make a key.</>, <>Paste the key here:</>]} />}
        <KeyIn value={key.token || ''} set={tok} place="tk_…" auto={fresh} saved={saved} /></>}
      <Fld t={L('يجيب إيه', 'What to bring')}><Days now={conf.days ?? 0} set={(days) => put({ days })} list={[0, 7, 30, 90]} text={(n) => (n ? L(`المفتوحة، واللي خلصت في آخر ${span(n)}`, `Open tasks, and those finished in the last ${n === 7 ? 'week' : n === 30 ? 'month' : '3 months'}`) : L('المهام المفتوحة بس', 'Open tasks only'))} /></Fld>
      <div className="fd-two"><Fld t={L('الفريق أو العميل', 'Team or client')}><One of="project" value={conf.project || ''} set={(project) => put({ project })} all={L('الكل', 'All')} pick={pick} off={!key.token?.trim() && !saved && !info.tasksKey} /></Fld><Fld t={L('المسؤول', 'Assignee')}><One of="person" value={conf.person || ''} set={(person) => put({ person })} all={L('أي حد', 'Anyone')} more={[['me', L('أنا', 'Me')]]} pick={pick} off={!key.token?.trim() && !saved && !info.tasksKey} /></Fld></div>
      <Fld t={L('كلمة في المهام (اختياري)', 'Words in the task (optional)')}><input className="inp" dir="auto" placeholder={L('مثلا: حملة رمضان', 'For example: Ramadan campaign')} value={conf.query || ''} onChange={(e) => put({ query: e.target.value })} /></Fld><Safely /></>
    case 'json': return <>
      <Fld t={L('العنوان', 'Address')} hint={L('لازم يرجّع قايمة JSON أو ملف CSV.', 'It must answer with a JSON list or a CSV file.')}>{url('https://api.example.com/orders', fresh)}</Fld>
      <div className="fd-two"><Fld t={L('المفتاح (لو محتاج)', 'Key (if it needs one)')}><KeyIn value={key.token || ''} set={tok} place={L('المفتاح', 'Key')} saved={saved} /></Fld><Fld t={L('اسم الـheader', 'Header name')}><input className="inp ltr" dir="ltr" spellCheck={false} placeholder="Authorization" value={conf.header || ''} onChange={(e) => put({ header: e.target.value })} /></Fld></div>
      <Safely text={L('المفتاح بيتبعت للعنوان ده بس، وبيتحفظ مشفر ومابيظهرش لحد.', 'The key goes to this address only. It is stored encrypted and shown to nobody.')} /></>
  }
}
const Safely = ({ text }: { text?: string }) => <p className="im-tip fd-safe"><Lock size={14} />{text || L('المفتاح بيتحفظ مشفر، ومابيظهرش لحد تاني. اللي بيفتح الجدول بيشوف الصفوف بس.', 'The key is stored encrypted and shown to nobody else. People who open the table see only its rows.')}</p>
/** Whether enough is filled in to go and look. */
function ready(kind: FeedKind, d: Draft, info: Info, saved = false): boolean {
  const { conf, key } = d, t = !!key.token?.trim() || saved
  switch (kind) {
    case 'sheet': case 'json': return !!conf.url?.trim()
    case 'calendar': return !!key.urls?.some((u) => u.trim()) || saved
    case 'github': return !!conf.repos?.length
    case 'jira': return !!conf.site?.trim() && t && (!!conf.projects?.length || !!conf.query?.trim())
    case 'notion': return t && !!conf.base
    case 'sprint': return t
    case 'tasks': return t || info.tasksKey
  }
}

/* ---------- connecting a new one ---------- */
/** Opens the window that connects a table. It lands in the page being written, or wherever the person says. */
export function newFeed(o: { ed?: Ed; to?: string | null; kind?: FeedKind } = {}) { modal((close) => <Connect o={o} close={close} />, { cls: 'mid tall fd' }) }
let known: Info | null = null
function useInfo(): Info | null {
  const [i, setI] = useState(known)
  useEffect(() => { call('feed.kinds', {}).then((r) => { known = r; setI(r) }).catch(oops) }, [])
  return i
}
function Connect({ o, close }: { o: { ed?: Ed; to?: string | null; kind?: FeedKind }; close: () => void }) {
  const info = useInfo()
  const [kind, setKind] = useState<FeedKind | null>(o.kind || null), [d, setD] = useState<Draft>(empty), [seen, setSeen] = useState<Looked | null>(null), [err, setErr] = useState<Trouble | null>(null), [busy, setBusy] = useState(false)
  const look = async (q: Draft): Promise<Looked | null> => {
    setBusy(true); setErr(null)
    try { const r = await call('feed.look', { ws: S.ws.id, kind, conf: q.conf, key: q.key }); if (r.err) { setErr(r); return null } return r } catch (e: any) { setErr({ err: e.code || 'server' }); return null } finally { setBusy(false) }
  }
  const first = async (q: Draft) => { const r = await look(q); if (r) setSeen(r) }
  const back = () => { setErr(null); if (seen) setSeen(null); else { setKind(null); setD(empty()) } }
  const Back = rtl() ? ArrowRight : ArrowLeft
  return <><header className="wh">{kind && <Ib tip={L('رجوع', 'Back')} onClick={back}><Back size={18} /></Ib>}{kind && <FeedTile k={kind} s />}<b className="sp">{!kind ? L('جدول بيتحدّث لوحده', 'A table that updates itself') : seen ? L('راجع قبل ما الجدول يتعمل', 'Check before the table is made') : feedName(kind)}<small>{!kind ? L('اختار البيانات بتيجي منين، والجدول هيفضل ماشي معاها.', 'Choose where the data lives, and the table keeps up with it.') : seen ? feedName(kind) : L(...KIND[kind].about)}</small></b><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header>
    {!info ? <div className="wb"><Loading /></div> : !kind ? <div className="wb"><div className="fd-kinds">{info.list.map((k) => <button key={k} className="im-card" onClick={() => { setKind(k); setErr(null) }}><FeedTile k={k} /><span className="sp"><b>{feedName(k)}</b><small>{L(...KIND[k].about)}</small></span></button>)}</div></div>
      : seen ? <Check1 kind={kind} d={d} seen={seen} o={o} busy={busy} err={err} look={look} back={back} close={close} />
        : <><div className="wb fd-form" key={kind} onKeyDown={(e) => { if (e.key === 'Enter' && !busy && (e.target as Element).matches('input:not(.fd-names input):not(.im-key input)') && ready(kind, d, info)) { e.preventDefault(); first(d) } }}><Form kind={kind} d={d} set={(n) => { setD(n); setErr(null) }} info={info} fail={setErr} go={first} busy={busy} /><Oops e={err} /></div>
          <footer className="wf"><span className="sp" /><button className="btn" onClick={close}>{L('إلغاء', 'Cancel')}</button>{kind !== 'notion' && <button className="btn main" disabled={busy || !ready(kind, d, info)} onClick={() => first(d)}>{busy && <Spin size={16} />}{busy ? L('بنقرا المصدر', 'Reading the source') : L('شوف البيانات', 'See the data')}</button>}</footer></>}</>
}
/** The columns as they will be kept, with the choices that matter, before anything is made. */
function Check1({ kind, d, seen: s0, o, busy, err, look, back, close }: { kind: FeedKind; d: Draft; seen: Looked; o: { ed?: Ed; to?: string | null }; busy: boolean; err: Trouble | null; look: (d: Draft) => Promise<Looked | null>; back: () => void; close: () => void }) {
  const [seen, setSeen] = useState(s0), [cols, setCols] = useState<FeedCol[]>(s0.cols), [name, setName] = useState(s0.title), [every, setEvery] = useState(60), [grow, setGrow] = useState(true), [keep, setKeep] = useState(false), [spot, setSpot] = useSpot(o.to || null), [making, setMaking] = useState(false)
  const conf = useRef(d.conf)
  /** Another sheet, or another way to tell rows apart, is another look. What was already changed by hand stays. */
  const again = async (c: FeedConf) => {
    const next = { ...conf.current, ...c }, r = await look({ ...d, conf: next })
    if (!r) return
    conf.current = next
    const old = new Map(cols.map((x) => [x.key, x])), top = cols.find((x) => x.type === 'title')?.key
    if ('tab' in c && name === seen.title) setName(r.title)
    setCols(r.cols.map((x) => { const w = 'tab' in c ? undefined : old.get(x.key); return w ? { ...x, name: w.name, type: x.key === top ? 'title' : w.type === 'title' ? x.type : w.type, order: w.order ?? x.order } : x })); setSeen(r)
  }
  const make = async () => {
    setMaking(true)
    const at = o.ed && !o.ed.dead ? { parent: o.ed.id, inline: true, block: false } : placeOf(spot)
    const p = await tryIt(call('feed.make', { look: seen.look, ...at, title: name, every, grow, keep, cols: cols.map(({ key, name, type, order }) => ({ key, name, type, order })) }))
    setMaking(false)
    if (!p) return
    putPage(p); close()
    const ed = o.ed
    if (ed && !ed.dead) { const id = ed.insert([schema.nodes.db.create({ id: bid(), db: p.id, link: false })]); setTimeout(() => ed.el(id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 200); return }
    go(pagePath(p.id))
  }
  const names = new Map(cols.map((c) => [c.key, c.name])), left = cols.filter((c) => c.type !== 'skip').length
  return <><div className={cx('wb fd-wide', busy && 'dimmed')}>
    <Sheet open t={{ key: 'x', title: seen.title, rows: seen.n, cols, top: seen.top }} tag={seen.more ? (seen.total ? L(`أول ${seen.n.toLocaleString('en')} من ${rowsText(seen.total)}`, `First ${seen.n.toLocaleString('en')} of ${rowsText(seen.total)}`) : L(`أول ${rowsText(seen.n)}`, `First ${rowsText(seen.n)}`)) : rowsText(seen.n)} icon={<FeedTile k={kind} s />} cols={cols} set={(c) => setCols(c as FeedCol[])} can={(i) => cols[i].can} name={name} setName={setName} />
    {seen.cut && <p className="note-b"><TriangleAlert size={16} /><span>{L('المصدر فيه أكتر من 10,000 صف. هنجيب أول 10,000 بس.', 'The source has more than 10,000 rows. The first 10,000 will come.')}</span></p>}
    <Oops e={err} />
    <div className="ex-sets">
      {!!seen.tabs?.length && <div><span><b>{L('الشيت', 'Sheet')}</b><small>{L('الملف فيه أكتر من شيت.', 'The file holds more than one.')}</small></span><select className="sel" value={seen.tab} disabled={busy} onChange={(e) => again({ tab: e.target.value, id: undefined })}>{seen.tabs.map((t) => <option key={t}>{t}</option>)}</select></div>}
      {!!seen.ids && <div><span><b>{L('إيه اللي بيميّز كل صف', 'What tells rows apart')}</b><small>{seen.id ? L('بيه بنعرف الصف حتى لو باقي بياناته اتغيرت.', 'It is how a row is recognised when the rest of it changes.') : L('من غير عمود مميز، أي صف يتغير هيتحسب صف جديد.', 'Without one, a row that changes counts as a new row.')}</small></span><select className="sel" value={seen.id} disabled={busy} onChange={(e) => again({ id: e.target.value })}>{seen.ids.map((k) => <option key={k} value={k}>{names.get(k) || k}</option>)}<option value="">{L('مفيش عمود مميز', 'No such column')}</option></select></div>}
      <div><span><b>{L('يتحدّث', 'Updates')}</b></span><select className="sel" value={every} onChange={(e) => setEvery(+e.target.value)}>{EVERY.map((n) => <option key={n} value={n}>{everyText(n)}</option>)}</select></div>
      <Leaving keep={keep} set={setKeep} />
      <label><span><b>{L('الأعمدة الجديدة تيجي لوحدها', 'New columns come along')}</b><small>{L('أي عمود يتضاف في المصدر يظهر هنا.', 'A column added at the source shows up here.')}</small></span><Sw on={grow} set={setGrow} /></label>
    </div>
    <p className="im-tip">{L('الأعمدة دي بتتعدّل عند المصدر بس. تقدر تضيف جنبها أعمدة بتاعتك وتكتب فيها براحتك.', 'These columns are edited at the source only. You can add your own columns beside them and write in those freely.')}</p></div>
    <footer className="wf">{!o.ed && <><span className="mut">{L('هيتحط في', 'Goes into')}</span><SpotBtn spot={spot} set={setSpot} /></>}<span className="sp" /><button className="btn" onClick={back}>{L('رجوع', 'Back')}</button><button className="btn main" disabled={making || busy || !left} onClick={make}>{making && <Spin size={16} />}{L('اعمل الجدول', 'Make the table')}</button></footer></>
}
const SpotBtn = ({ spot, set }: { spot: Spot; set: (s: Spot) => void }) => <button className="btn line fd-spot" onClick={(e) => wherePop(e.currentTarget, set, { place: L('يتحط فين؟', 'Where should it go?'), skip: (p) => p.kind === 'db' })}>{spot.icon}<span className="ell" dir="auto">{spot.text}</span><ChevronDown size={14} /></button>
const Leaving = ({ keep, set }: { keep: boolean; set: (k: boolean) => void }) => <div><span><b>{L('الصفوف اللي تتشال من المصدر', 'Rows that leave the source')}</b><small>{keep ? L('بتفضل هنا، وتقدر تمسحها بإيدك.', 'They stay here, and you can delete them yourself.') : L('ولو رجعت للمصدر بترجع هنا بكل اللي كتبته فيها.', 'If they return to the source, they come back with everything you wrote in them.')}</small></span><select className="sel" value={keep ? '1' : ''} onChange={(e) => set(!!e.target.value)}><option value="">{L('تروح المهملات', 'Move to the trash')}</option><option value="1">{L('تفضل موجودة', 'Stay in the table')}</option></select></div>

/* ---------- looking after one ---------- */
interface Feed { id: string; db: string; kind: FeedKind; every: number; by: string | null; mine: boolean; at: number | null; next: number | null; err: string | null; detail: string | null; fails: number; log: FeedRun[]; conf: FeedConf & { host?: string }; key: boolean; n: number; busy?: number; cols: { key: string; prop?: string; name: string; type: PropType; can: PropType[]; on: boolean; title: boolean; as?: string }[] }
export function syncWin(db: string) { modal((close) => <Manage db={db} close={close} />, { cls: 'mid tall fd' }) }
/** What a reading did, in a few words. */
const did = (r: FeedRun): string => r.err ? errText(r.err) : [r.add && L(`زاد ${rowsText(r.add)}`, `${r.add} new`), r.set && L(`اتعدّل ${rowsText(r.set)}`, `${r.set} changed`), r.back && L(`رجع ${rowsText(r.back)}`, `${r.back} returned`), r.gone && L(`اتشال ${rowsText(r.gone)}`, `${r.gone} left`), r.miss && L(`فاضل ${rowsText(r.miss)} في المصدر`, `${r.miss} still at the source`)].filter(Boolean).join(L('، ', ', ')) || L('مفيش جديد', 'Nothing new')
function Manage({ db, close }: { db: string; close: () => void }) {
  useT('db:' + db); useT('minute')
  const info = useInfo()
  const [f, setF] = useState<Feed | null>(null), [bad, setBad] = useState(''), [edit, setEdit] = useState(false), [all, setAll] = useState(false), [wait, setWait] = useState(false)
  const load = () => call('feed.get', { db }).then((r) => { setF(r); setBad('') }).catch((e) => setBad(e.code || 'server'))
  const live = S.dbs.get(db)?.db.settings.sync, sign = [live?.at, live?.err, live?.busy === undefined, live?.every].join()
  // Once the tie is cut there is nothing left to ask about.
  useEffect(() => { if (live || !f) load() }, [sign])
  // The table may not be open behind this window, so while it is being read its state is asked for.
  useEffect(() => { if (f?.busy === undefined) return; const t = setInterval(load, 1200); return () => clearInterval(t) }, [f?.busy === undefined])
  const set = async (p: any) => { setWait(true); const r = await tryIt(call('feed.set', { db, ...p })); setWait(false); if (r?.err) toast(errText(r.err), { bad: true }); else if (r) setF(r) }
  const page = S.pages.get(db), title = page?.title || S.dbs.get(db)?.page.title || UNTITLED()
  const head = (t: string, small?: ReactNode, back?: () => void) => { const B = rtl() ? ArrowRight : ArrowLeft; return <header className="wh">{back && <Ib tip={L('رجوع', 'Back')} onClick={back}><B size={18} /></Ib>}<b className="sp">{t}{small && <small>{small}</small>}</b><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header> }
  if (bad) return <>{head(L('المزامنة', 'Sync'))}<div className="wb"><Oops e={{ err: bad }} /></div></>
  if (!f || !info) return <>{head(L('المزامنة', 'Sync'))}<div className="wb"><Loading /></div></>
  if (edit) return <Change f={f} info={info} head={head(f.mine ? L('المصدر', 'Source') : L('اربطه بمفتاحك', 'Connect with your key'), feedName(f.kind), () => setEdit(false))} done={(r) => { setF(r); setEdit(false); toast(L('اتحفظ، والجدول بيتقرا من جديد', 'Saved. The table is being read again')) }} back={() => setEdit(false)} />
  const busy = f.busy !== undefined, link = live?.link, keyed = f.kind !== 'sheet', runs = f.log.slice(0, all ? 30 : 5)
  const where = f.conf.repos?.join(', ') || f.conf.projects?.join(', ') || [f.conf.project, f.conf.person === 'me' ? L('مهامك', 'Your tasks') : f.conf.person].filter(Boolean).join(', ') || f.conf.host || f.conf.site?.replace(/^https?:\/\//, '')
  const stop = async () => {
    if (!(await ask({ title: L('توقف المزامنة؟', 'Stop syncing?'), text: L('الجدول هيفضل بكل صفوفه، وأعمدته كلها هتتفتح للتعديل. بس مش هيتحدّث من المصدر تاني.', 'The table keeps all its rows, and every column opens for editing. It will no longer follow the source.'), yes: L('وقّفها', 'Stop'), danger: true }))) return
    if (await tryIt(call('feed.stop', { db }))) { close(); toast(L('الجدول بقى جدول عادي', 'It is an ordinary table now')); bump('feeds') }
  }
  return <>{head(L('المزامنة', 'Sync'), <bdi>{title}</bdi>)}<div className={cx('wb', wait && 'dimmed')}>
    <section className={cx('fd-now', !busy && f.err && 'bad')}><FeedTile k={f.kind} bad={!busy && !!f.err} /><div className="sp"><b>{feedName(f.kind)}{where && <small className="dim"> · <bdi>{where}</bdi></small>}</b>
      <p>{busy ? (f.busy ? L(`بيتحدّث دلوقتي، قرا ${rowsText(f.busy)}`, `Updating now, ${rowsText(f.busy)} so far`) : L('بيتحدّث دلوقتي', 'Updating now')) : f.err ? errText(f.err) : L(`${rowsText(f.n)}، اتحدّثت ${ago(f.at || Date.now())}`, `${rowsText(f.n)}, updated ${ago(f.at || Date.now())}`)}</p>
      {!busy && f.err && <small dir="auto">{f.detail && <>{f.detail} </>}{f.next ? L(`هنجرب تاني لوحدنا ${soon(f.next)}.`, `It will be tried again ${soon(f.next)}.`) : L('وقفنا المحاولات. دوس حدّثه دلوقتي بعد ما تصلّح المشكلة.', 'We stopped trying. Press Update now once it is fixed.')}</small>}</div>
      <div className="fd-acts"><button className="btn sm" disabled={busy} onClick={async () => { setF({ ...f, busy: 0 }); await feedNow(db); load() }}>{busy ? <Spin size={14} /> : <RefreshCw size={14} />}{L('حدّثه دلوقتي', 'Update now')}</button>{link && <a className="btn sm ghost" href={link} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} />{L('افتح المصدر', 'Open the source')}</a>}</div></section>
    {!busy && !f.err && !!f.log[0]?.miss && <p className="note-b"><TriangleAlert size={16} /><span>{L(`${feedName(f.kind)} بيدّي 100 مهمة بس في المرة، ومقدرناش نوصل لكل المهام. الناقص ${rowsText(f.log[0].miss)}. ${f.mine ? 'دوس "غيّره" واختار فريق أو مسؤول، والقايمة هتكمل.' : 'اللي ربط الجدول يقدر يختار فريق أو مسؤول، والقايمة هتكمل.'}`, `${feedName(f.kind)} gives only 100 tasks at a time, and some could not be reached: ${rowsText(f.log[0].miss)} are missing. ${f.mine ? 'Press Change and pick a team or a person to get a complete list.' : 'The person who connected it can pick a team or a person to get a complete list.'}`)}</span></p>}
    <div className="ex-sets">
      <div><span><b>{L('يتحدّث', 'Updates')}</b></span><select className="sel" value={f.every} onChange={(e) => set({ every: +e.target.value })}>{EVERY.map((n) => <option key={n} value={n}>{everyText(n)}</option>)}</select></div>
      <Leaving keep={!!f.conf.keep} set={(keep) => set({ keep })} />
      {f.mine && <label><span><b>{L('الأعمدة الجديدة تيجي لوحدها', 'New columns come along')}</b><small>{L('أي عمود يتضاف في المصدر يظهر هنا.', 'A column added at the source shows up here.')}</small></span><Sw on={f.conf.grow !== false} set={(grow) => { set({ grow }) }} /></label>}
      <div><span><b>{!f.mine ? L('مين ربطه', 'Who connected it') : f.key ? L('المصدر والمفتاح', 'Source and key') : L('المصدر', 'Source')}</b><small>{f.mine ? f.key ? L('إنت اللي ربطت الجدول ده، فبيتقرا بصلاحياتك هناك.', 'You connected this table, so it is read with your access there.') : L('إنت اللي ربطت الجدول ده.', 'You connected this table.') : <span className="row"><Face id={f.by} s={18} tip={false} /><bdi>{nameOf(f.by || '')}</bdi></span>}</small></span>{(f.mine || keyed) && <button className={cx('btn sm', f.err && f.mine && 'main')} onClick={() => setEdit(true)}>{f.mine ? L('غيّره', 'Change') : L('اربطه بمفتاحك', 'Use your key')}</button>}</div>
    </div>
    <h6>{L('الأعمدة اللي بتيجي من المصدر', 'Columns that come from the source')}</h6>
    <div className="fd-cols">{f.cols.map((c) => <label key={c.key} className={cx(!c.on && 'off')}><TypeIcon t={c.type} s={15} /><span className="sp ell"><bdi>{c.as || c.name}</bdi>{c.as && <small className="dim"> · <bdi>{c.name}</bdi></small>}</span>{c.title ? <small className="dim">{L('اسم الصف', 'Row name')}</small> : f.mine ? <Sw on={c.on} off={wait} set={async (on) => { if (!on && !(await ask({ title: L(`تشيل "${c.as || c.name}"؟`, `Remove "${c.as || c.name}"?`), text: L('العمود هيتشال من الجدول. لو رجّعته، قيمه بتيجي من المصدر من جديد.', 'The column leaves the table. If you turn it on again, its values come back from the source.'), yes: L('شيله', 'Remove') }))) return; set({ cols: { [c.key]: on } }) }} /> : null}</label>)}</div>
    {!!f.log.length && <><h6>{L('آخر التحديثات', 'Latest updates')}</h6><div className="fd-log">{runs.map((r) => <div key={r.at}>{r.err || r.miss ? <CircleAlert size={15} className="bad" /> : <CircleCheck size={15} className="okc" />}<span className="sp">{did(r)}{r.hand && <small className="dim"> · {L('يدوي', 'by hand')}</small>}</span><small className="dim" data-tip={when(r.at)}>{ago(r.at)}</small></div>)}{f.log.length > 5 && <button className="lnk" onClick={() => setAll(!all)}>{all ? L('اعرض أقل', 'Show fewer') : L('اعرض الباقي', 'Show the rest')}</button>}</div></>}
    <div className="fd-stop"><span className="sp"><b>{L('مش محتاج المزامنة؟', 'Done with syncing?')}</b><small>{L('الجدول يفضل زي ما هو ويتفتح كله للتعديل.', 'The table stays as it is and opens for editing.')}</small></span><button className="btn sm red" onClick={stop}><Unplug size={14} />{L('وقّف المزامنة', 'Stop syncing')}</button></div>
  </div></>
}
/** When something will happen, roughly. */
function soon(t: number): string { const m = Math.max(1, Math.round((t - Date.now()) / 60000)); return m < 60 ? L(`كمان ${count(m, ['دقيقة', 'دقيقتين', 'دقايق', 'دقيقة'], ['minute', 'minutes'])}`, `in ${m} min`) : m < 1440 ? L(`كمان ${count(Math.round(m / 60), ['ساعة', 'ساعتين', 'ساعات', 'ساعة'], ['hour', 'hours'])}`, `in ${Math.round(m / 60)} h`) : L('بكرة', 'tomorrow') }
/** Another key, another address or another choice for a table that already has its rows. */
function Change({ f, info, head, done, back }: { f: Feed; info: Info; head: ReactNode; done: (f: Feed) => void; back: () => void }) {
  const [d, setD] = useState<Draft>(() => { const { url, tab, id, header, back, ahead, repos, what, site, email, projects, project, person, query, days, base } = f.conf; return { conf: Object.fromEntries(Object.entries({ url, tab, id, header, back, ahead, repos, what, site, email, projects, project, person, query, days, base }).filter(([, v]) => v !== undefined)), key: {} } })
  const [err, setErr] = useState<Trouble | null>(f.err && f.mine ? { err: f.err, detail: f.detail || undefined } : null), [busy, setBusy] = useState(false)
  const typed = !!d.key.token?.trim() || !!d.key.urls?.some((u) => u.trim()), saved = f.mine && f.key
  const save = async () => {
    setBusy(true); setErr(null)
    try { const r = await call('feed.set', { db: f.db, conf: d.conf, ...(typed ? { key: d.key } : {}) }); if (r.err) setErr(r); else done(r) } catch (e: any) { setErr({ err: e.code || 'server' }) } finally { setBusy(false) }
  }
  const ids = useMemo(() => (['sheet', 'json'].includes(f.kind) && f.mine ? f.cols : []), [f])
  return <>{head}<div className="wb fd-form">
    {!f.mine && <p className="note-b"><KeyRound size={16} /><span>{L('الجدول هيتقرا بعد كده بمفتاحك وصلاحياتك إنت. اللي ربطه قبل كده مش هيقدر يغيّر المصدر.', 'From then on the table is read with your key and your access. The person who connected it before will no longer be able to change the source.')}</span></p>}
    <Form kind={f.kind} d={d} set={(n) => { setD(n); setErr(null) }} info={info} db={f.db} saved={saved} urls={f.kind === 'calendar' && saved ? 1 : 0} fail={setErr} go={setD} busy={busy} />
    {!!ids.length && <Fld t={L('إيه اللي بيميّز كل صف', 'What tells rows apart')}><select className="sel" value={d.conf.id || ''} onChange={(e) => setD({ ...d, conf: { ...d.conf, id: e.target.value } })}>{ids.map((c) => <option key={c.key} value={c.key}>{c.as || c.name}</option>)}<option value="">{L('مفيش عمود مميز', 'No such column')}</option></select></Fld>}
    <Oops e={err} /></div>
    <footer className="wf"><span className="sp" /><button className="btn" onClick={back}>{L('إلغاء', 'Cancel')}</button><button className="btn main" disabled={busy || !ready(f.kind, d, info, saved) || (!f.mine && !typed && f.kind !== 'sheet')} onClick={save}>{busy && <Spin size={16} />}{busy ? L('بنجرب الاتصال', 'Trying the connection') : L('احفظ', 'Save')}</button></footer></>
}
