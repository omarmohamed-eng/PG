// Agents: assistants with a job of their own. All of them on one page, and a page for each with what it is told and what it did.
import './css/ai.css'
import './css/agents.css'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AtSign, BellRing, Bot, CalendarCheck, CalendarClock, ChartColumn, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Copy, FilePlus2, Globe, HandHelping, History, Inbox, Lightbulb, MessageSquare, Minus, MoreHorizontal, PencilLine, Play, Plus, RotateCcw, Sparkles, SpellCheck, Square, Table2, Trash2, TriangleAlert, X, Zap } from 'lucide-react'
import { MAYS, REACHES, type Agent, type AgentCard, type AgentRun, type AgentWhen, type May, type Reach } from '../../shared/agents.ts'
import { atLeast, type Trigger } from '../../shared/types.ts'
import { call } from './api.ts'
import { ago, count, errText, iso, L, rtl, when as whenText } from './i18n.ts'
import { isAdmin, loadDb, nameOf, on, oops, refOf, S, toast, tryIt, UNTITLED, useT } from './store.ts'
import { ask, BotPic, cx, Face, Grow, Ib, Loading, menu, modal, people, PIcon, pop, Seg, Spin, Sw, touch, type Item } from './ui.tsx'
import { agentPath, go, parse, queryOf, setQuery, useRoute } from './route.ts'
import { PagePick, pickIcon } from './pickers.tsx'
import { spaceIcon } from './actions.tsx'
import { levelName } from './spaces.tsx'
import { AiSeg, NoKey, RefB } from './ai.tsx'
import { aiOn } from './aistore.ts'
import { MAY, Money, money, sayCause, soon } from './agentwords.tsx'
import { Changed, EVERY, EveryBox, fresh, sayEvery } from './db/auto.tsx'
import { pickProp } from './db/filter.tsx'

type Some = Agent | AgentCard
/** What its owner and administrators get, against the few words everybody else does. */
const whole = (a: Some): a is Agent => 'job' in a
/** What the assistant that drafted an agent said it still needs. */
const needs = new Map<string, string>()
const seen: { v: { make: boolean; list: Some[] } | null; ws: string } = { v: null, ws: '' }
let said = ''

/** Looks again a moment after there is news, once for news that comes together. */
function useNews(f: () => void, ...topics: string[]) {
  const g = useRef(f)
  g.current = f
  useEffect(() => { let t: any; const l = topics.map((k) => on(k, () => { clearTimeout(t); t = setTimeout(() => g.current(), 200) })); return () => { clearTimeout(t); l.forEach((off) => off()) } }, [topics.join()])
}
export const talkTo = (id: string) => go('/ai?agent=' + encodeURIComponent(id))

/* ---------- where one stands ---------- */
function stand(a: Agent): [string, '' | 'bad' | 'run'] {
  if (a.busy) return [L('شغّال دلوقتي', 'Working now'), 'run']
  if (!a.on) return [L('متوقف', 'Switched off'), '']
  if (a.stop) return [errText(a.stop), 'bad']
  if (a.err) return [L(`آخر مرة ماكمّلش: ${errText(a.err)}`, `Did not finish last time: ${errText(a.err)}`), 'bad']
  if (a.next) return [L(`المرة الجاية ${soon(a.next)}`, `Next time ${soon(a.next)}`), '']
  if (a.last && Date.now() - a.last < 60_000) return [L('لسه مخلّص شغل', 'Worked just now'), '']
  if (a.last) return [L(`آخر مرة اشتغل ${ago(a.last)}`, `Last worked ${ago(a.last)}`), '']
  return [L('مستني اللي يشغّله', 'Waiting to be started'), '']
}
const placeName = (a: Agent, id: string) => iso(a.places.find((p) => p.id === id)?.title || refOf(id)?.title || UNTITLED())
/** What starts it, each in a few words. */
const upper = (s: string) => s[0].toUpperCase() + s.slice(1)
const starts = (a: Agent): [any, string][] => (a.when.length ? a.when.map((t): [any, string] => (t.k === 'every' ? [CalendarClock, upper(sayEvery(t))] : t.k === 'rows' ? [Table2, L(`صفوف ${placeName(a, t.db)}`, `Rows of ${placeName(a, t.db)}`)] : [MessageSquare, L(`تعليقات ${placeName(a, t.page)}`, `Comments on ${placeName(a, t.page)}`)])) : [[AtSign, L('لما حد يناديه', 'When somebody calls it')]])

/* ---------- things to do with one ---------- */
const drop = async (a: AgentCard, then?: () => void) => {
  if (!(await tryIt(call('agent.drop', { id: a.id })))) return
  then?.()
  toast(L(`«${a.name}» اتمسح`, `“${a.name}” was deleted`), { ms: 9000, act: { label: L('رجّعه', 'Undo'), f: () => { tryIt(call('agent.keep', { id: a.id })) } } })
}
const twin = async (a: Agent) => {
  const r = await tryIt(call('agent.set', { ws: S.ws.id, name: L(`${a.name} (نسخة)`, `${a.name} (copy)`).slice(0, 60), icon: a.icon, about: a.about, job: a.job, places: a.places.filter((p) => p.most !== 'none').map(({ k, id, level }) => ({ k, id, level })), when: a.when, may: a.may, web: a.web, deep: a.deep, model: a.model, tell: a.tell, cap: a.cap || (isAdmin() ? 0 : 10) }))
  if (r) go(agentPath(r.id))
}
const giveTo = (el: Element, a: Agent, then: (r: any) => void) => menu(el, people().filter((p) => p.id !== a.by && p.role !== 'guest').sort((x, y) => x.name.localeCompare(y.name)).map((p): Item => ({ id: p.id, text: p.name, find: p.email, icon: <Face p={p} s={22} tip={false} />, f: async () => {
  if (!(await ask({ title: L(`تسلّم «${a.name}» لـ${iso(p.name)}؟`, `Hand “${a.name}” to ${iso(p.name)}?`), text: L('هيشتغل بعد كده بصلاحيات الشخص ده مش بصلاحياتك. وهيفضل متوقف لحد ما يراجعه ويشغّله بنفسه.', 'From then on it works with their access and not yours. It stays switched off until they have read it and switched it on.'), yes: L('سلّمه', 'Hand it over') }))) return
  try { const r = await call('agent.give', { id: a.id, to: p.id }); toast(L(`${p.name} هيوصله إشعار بيه`, `${p.name} is told in the inbox`)); then(r) } catch (e) { oops(e) }
} })), { search: L('ابحث عن شخص', 'Search people'), w: 270 })
function RunNow({ a, close }: { a: Agent; close: () => void }) {
  const [s, setS] = useState(''), [busy, setBusy] = useState(false)
  const start = async () => { setBusy(true); if (await tryIt(call('agent.run', { id: a.id, note: s }))) { toast(L('بدأ. لما يخلص، تقريره هيوصلك في الوارد.', 'Started. Its report comes to your inbox when it is done.')); close() } else setBusy(false) }
  return <form className="pform" onSubmit={(e) => { e.preventDefault(); if (!busy) start() }}><h4>{L('يشتغل مرة دلوقتي', 'Work once, now')}</h4>
    <Grow className="inp" autoFocus={!touch} value={s} maxLength={4000} placeholder={L('عايز تقوله حاجة للمرة دي؟ (اختياري)', 'Anything to tell it for this time? (optional)')} onChange={(e: any) => setS(e.target.value)} onKeyDown={(e: any) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy) start() } }} />
    <div className="row end"><button className="btn sm main" disabled={busy}>{busy ? <Spin size={14} /> : <Play size={14} />}{L('شغّله', 'Start')}</button></div></form>
}
const runNow = (el: Element, a: Agent) => pop(el, (close) => <RunNow a={a} close={close} />, { w: 330 })

/* ---------- all of them ---------- */
const EX: [any, string, string, string, string, string][] = [
  [ChartColumn, 'orange', 'ملخص الأسبوع', 'Weekly summary', 'كل يوم حد الساعة 9 الصبح، اقرا اللي اتغير في صفحات الفريق وجداوله آخر أسبوع، واكتب صفحة ملخص فيها: إيه اللي خلص، وإيه المتأخر، وإيه اللي محتاج قرار.', 'Every Sunday at 9 in the morning, read what changed in the team’s pages and databases over the last week and write a summary page: what is done, what is late, and what needs a decision.'],
  [Inbox, 'blue', 'فرز الطلبات الجديدة', 'Sort new requests', 'لما طلب جديد يتضاف في جدول الطلبات، اقراه وحدد نوعه وأولويته، واكتب ملخصه في سطر. ولو ناقصه معلومة، اكتب تعليق باللي ناقص.', 'When a new request is added to the requests database, read it, set its type and priority, and sum it up in one line. If something is missing, write a comment that says what.'],
  [BellRing, 'red', 'متابعة المتأخر', 'Chase what is late', 'كل يوم الساعة 10 الصبح، شوف المهام اللي ميعادها فات ولسه ماخلصتش، وابعت لكل مسؤول رسالة قصيرة بالحاجات المتأخرة عنده.', 'Every day at 10 in the morning, find the tasks whose date has passed and that are not done, and send each person a short message with what is late on their side.'],
  [CalendarCheck, 'green', 'تجهيز الاجتماعات', 'Prepare meetings', 'كل يوم الساعة 8 الصبح، شوف اجتماعات النهارده في جدول الاجتماعات، واكتب في صفحة كل اجتماع: آخر اللي اتفقنا عليه، والنقط المفتوحة، وأسئلة مقترحة.', 'Every day at 8 in the morning, look up today’s meetings in the meetings database and write in the page of each one: what was agreed last time, what is still open, and questions to ask.'],
  [CircleHelp, 'purple', 'يجاوب أسئلة الفريق', 'Answer the team’s questions', 'لما حد من الفريق يناديك بسؤال، دوّر على إجابته في صفحات السياسات وطرق الشغل، واكتب اسم الصفحة اللي جبتها منها. ولو الإجابة مش مكتوبة عندنا، قول كده بوضوح.', 'When somebody in the team calls you with a question, look for the answer in our policies and how-to pages and name the page it came from. If we have not written it down, say so clearly.'],
  [Lightbulb, 'yellow', 'ترتيب الأفكار', 'Tidy up ideas', 'لما فكرة جديدة تتضاف في جدول الأفكار، شوف لو فيه فكرة شبهها واربطهم ببعض، وحط لها تصنيف مناسب، واكتب أول خطوة عملية ليها.', 'When a new idea is added to the ideas database, look for ones like it and link them, give it a fitting category, and write the first practical step for it.'],
  [SpellCheck, 'pink', 'مراجعة الكتابة', 'Review writing', 'لما حد يناديك على صفحة، راجع اللغة والوضوح والأرقام، واكتب ملاحظاتك في تعليق من غير ما تعدّل في الصفحة نفسها.', 'When somebody calls you on a page, check its language, its clarity and its numbers, and write your notes in a comment without changing the page itself.'],
  [Table2, 'gray', 'أرقام الشهر', 'Numbers of the month', 'أول يوم في كل شهر الساعة 9 الصبح، احسب من جدول المبيعات إجمالي الشهر اللي فات وقارنه باللي قبله، واكتب النتيجة في صفحة فيها جدول وسطرين شرح.', 'On the first day of every month at 9 in the morning, work out last month’s total from the sales database, compare it with the month before, and write a page with a table and two lines of explanation.'],
]
export function AgentsPage({ id }: { id?: string }) {
  useT('me')
  if (!aiOn()) return <><div className="topbar thin" /><div className="scroller"><NoKey /></div></>
  return id ? <One key={id} id={id} /> : <Hub />
}
function Hub() {
  useT('team')
  const [d, setD] = useState(seen.ws === S.ws.id ? seen.v : null), [text, setText] = useState(said), [busy, setBusy] = useState(false), box = useRef<HTMLFormElement>(null)
  const load = () => call('agent.list', { ws: S.ws.id }).then((r) => { seen.v = r; seen.ws = S.ws.id; setD(r) }).catch(oops)
  useEffect(() => { load() }, [])
  useNews(load, 'botnews', 'bots', 'again')
  const type = (s: string) => { said = s; setText(s) }
  const build = async () => {
    const t = text.trim()
    if (!t || busy) return
    setBusy(true)
    try {
      const { missing, ...q } = await call('agent.draft', { ws: S.ws.id, text: t }), a = await call('agent.set', { ws: S.ws.id, ...q })
      needs.set(a.id, missing || ''); type('')
      const r = parse()
      if (r.name === 'agents' && !r.id) go(agentPath(a.id)); else toast(L(`«${a.name}» جاهز عشان تراجعه`, `“${a.name}” is ready for you to look over`), { ms: 12000, act: { label: L('افتحه', 'Open'), f: () => go(agentPath(a.id)) } })
    } catch (e) { oops(e) }
    setBusy(false)
  }
  const blank = async () => { const a = await tryIt(call('agent.set', { ws: S.ws.id, name: L('مساعد جديد', 'New agent') })); if (a) go(agentPath(a.id)) }
  const like = (s: string) => { type(s); const e = box.current?.querySelector('textarea'); setTimeout(() => { box.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (e && !touch) { e.focus(); e.setSelectionRange(s.length, s.length) } }) }
  const mine = (d?.list || []).filter((a) => a.by === S.me.id) as Agent[], team = (d?.list || []).filter((a) => a.by !== S.me.id && a.open === 'team'), rest = (d?.list || []).filter((a) => a.by !== S.me.id && a.open !== 'team') as Agent[]
  return <><div className="topbar"><AiSeg at="agents" /></div><div className="scroller"><div className="plainpage bo">
    <header><h1>{L('مساعدين بيشتغلوا لوحدهم', 'Agents that work by themselves')}</h1><p className="mut">{L('كل واحد ليه شغلانة: يشتغل في ميعاد، أو لما حاجة تتغير، أو لما حد يناديه. وبيوصل للأماكن اللي تديهاله بس.', 'Each has a job. It works at a set time, when something changes, or when somebody calls it, and reaches only the places you give it.')}</p></header>
    {!d ? <Loading /> : <>
      {d.make && <form ref={box} className="ai-box bo-ask" onSubmit={(e) => { e.preventDefault(); build() }}>
        <Grow value={text} disabled={busy} rows={2} maxLength={4000} aria-label={L('وصف المساعد', 'What the agent should do')} placeholder={L('اوصف اللي محتاجه بكلامك. مثلا: كل يوم الصبح شوف المهام المتأخرة وابعت لكل واحد اللي عليه.', 'Describe what you need in your own words. For example: every morning, find what is late and tell each person what is theirs.')} onChange={(e: any) => type(e.target.value)} onKeyDown={(e: any) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !touch) { e.preventDefault(); build() } }} />
        <div className="ai-bar">{busy ? <div className="ai-think"><Sparkles size={15} /><span className="ai-shine">{L('بقرا جداولكم وبجهّز إعداداته', 'Reading your databases and setting it up')}</span></div> : <button type="button" className="btn sm ghost" onClick={blank}>{L('أو ابدأ من صفحة فاضية', 'Or start from nothing')}</button>}<span className="sp" /><button className="btn main" disabled={busy || !text.trim()}>{busy ? <Spin size={15} /> : <Sparkles size={15} />}{L('جهّزه', 'Set it up')}</button></div>
      </form>}
      {!!mine.length && <section><h2>{L('مساعديني', 'My agents')}</h2><div className="bo-l">{mine.map((a) => <Mine key={a.id} a={a} load={load} make={d.make} />)}</div></section>}
      {!!team.length && <section><h2>{L('مساعدين الفريق', 'The team’s agents')}</h2><div className="bo-cards">{team.map((a) => <Theirs key={a.id} a={a} />)}</div></section>}
      {d.make && <section><h2>{mine.length ? L('أفكار تانية', 'More ideas') : L('ابدأ من مثال', 'Start from an example')}</h2><div className="bo-ex">{EX.map(([I, c, ar, en, tar, ten]) => <button key={en} disabled={busy} onClick={() => like(L(tar, ten))}><span className={'im-t s c-' + c}><I size={17} /></span><b>{L(ar, en)}</b><span>{L(tar, ten)}</span></button>)}</div></section>}
      {!!rest.length && <section><h2>{L('مساعدين خاصين بناس تانية', 'Other people’s own agents')}</h2><p className="mut bo-p1">{L('ظاهرين لك عشان إنت مدير مساحة العمل. تقدر توقفهم وتحدد صرفهم، واللي مكتوب جواهم بيشوفه صاحبهم بس.', 'You see these as an administrator. You can switch them off and limit what they spend. Only their owners can read what they are told.')}</p><div className="bo-l">{rest.map((a) => <Mine key={a.id} a={a} load={load} />)}</div></section>}
      {!d.make && !mine.length && !team.length && <div className="empty"><Bot size={34} strokeWidth={1.5} /><h3>{L('لسه مفيش مساعدين للفريق', 'The team has no agents yet')}</h3><p>{L('مدير مساحة العمل محدد مين يعملهم. أول ما حد يعمل واحد ويفتحه للفريق هيظهر هنا.', 'A workspace admin has limited who can make them. When somebody makes one and opens it to the team, it appears here.')}</p></div>}
    </>}
  </div></div></>
}
function Mine({ a, load, make }: { a: Agent; load: () => void; make?: boolean }) {
  const [t, k] = stand(a), open = () => go(agentPath(a.id))
  const items = (el: Element): Item[] => [
    ...(a.call ? [{ text: L('كلّمه', 'Talk to it'), icon: <MessageSquare />, f: () => talkTo(a.id) }] : []), ...(a.mine ? [{ text: L('شغّله دلوقتي', 'Run it now'), icon: <Play />, f: () => { setTimeout(() => runNow(el, a)) } }] : []),
    ...(a.mine && make ? [{ text: L('كرّره', 'Duplicate'), icon: <Copy />, f: () => { twin(a) } }] : []), { text: L('سلّمه لحد تاني', 'Hand it over'), icon: <HandHelping />, f: () => { setTimeout(() => giveTo(el, a, load)) } }, { sep: true }, { text: L('امسحه', 'Delete'), icon: <Trash2 />, danger: true, f: () => { drop(a, load) } }]
  return <div className={cx('bo-r', !a.on && 'is-off')} role="button" tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open() }}>
    <BotPic icon={a.icon} s={40} />
    <div className="sp"><b className="ell"><bdi>{a.name}</bdi></b>{a.mine ? <small className="bo-w1">{starts(a).slice(0, 2).map(([I, s], i) => <span key={i}><I size={13} /><span className="ell">{s}</span></span>)}{a.when.length > 2 && <span className="num">+{a.when.length - 2}</span>}</small> : <small className="bo-w1"><span><Face id={a.by} s={15} tip={false} /><span className="ell">{nameOf(a.by)}</span></span></small>}</div>
    <small className={cx('bo-s', k && 'is-' + k)}>{k === 'run' && <Spin size={13} />}<span>{t}</span></small>
    <span className="row" onClick={(e) => e.stopPropagation()}><Sw on={a.on} set={async (v) => { await tryIt(call('agent.set', { id: a.id, on: v })); load() }} /><Ib tip={L('خيارات', 'Options')} onClick={(e: any) => { const el = e.currentTarget; menu(el, items(el), { w: 210 }) }}><MoreHorizontal size={17} /></Ib></span>
  </div>
}
function Theirs({ a }: { a: Some }) {
  return <div className={cx('bo-c', !a.on && 'is-off')} role="button" tabIndex={0} onClick={() => go(agentPath(a.id))} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) go(agentPath(a.id)) }}>
    <div className="row"><BotPic icon={a.icon} s={34} /><b className="ell sp"><bdi>{a.name}</bdi></b></div>
    {a.about && <p dir="auto">{a.about}</p>}
    <div className="row"><Face id={a.by} s={18} tip={false} /><small className="mut ell sp">{nameOf(a.by)}</small>{a.on && a.call ? <button className="btn sm" onClick={(e) => { e.stopPropagation(); talkTo(a.id) }}><MessageSquare size={14} />{L('كلّمه', 'Talk')}</button> : <small className="dim">{L('متوقف', 'Off')}</small>}</div>
  </div>
}

/* ---------- one of them ---------- */
const squash = (s: string) => s.replace(/\s+/g, ' ').trim()
type Save = (p: Partial<Agent>, wait?: number) => void
function One({ id }: { id: string }) {
  useT('team'); useRoute()
  const [a, setA] = useState<Some | null>(null), [no, setNo] = useState(''), [st, setSt] = useState<'' | 'busy' | 'ok'>('')
  // What is typed goes to the server a moment later, one call after the other, and what comes back never takes away what was typed since.
  const w = useRef({ p: {} as any, t: 0 as any, n: 0, line: Promise.resolve() }).current
  const waits = () => w.n > 0 || Object.keys(w.p).length > 0
  const load = () => { if (!waits()) call('agent.get', { id }).then((r) => { if (!waits()) setA(r) }).catch((e) => { if (['agent_gone', 'agent_no', 'agent_own', 'not_member'].includes(e.code)) setNo(e.code); else oops(e) }) }
  const flush = () => {
    clearTimeout(w.t)
    const p = w.p
    if (!Object.keys(p).length) return
    w.p = {}; w.n++
    w.line = w.line.then(async () => {
      try {
        const r: Agent = await call('agent.set', { id, ...p })
        w.n--
        if (!waits()) { setA((x) => (x && whole(x) ? { ...r, name: squash(x.name) === r.name ? x.name : r.name, about: squash(x.about) === r.about ? x.about : r.about } : r)); setSt('ok') }
      } catch (e: any) {
        w.n--; oops(e); setSt('')
        if (['offline', 'server'].includes(e.code)) w.p = { ...p, ...w.p }; else load()
      }
    })
  }
  const save: Save = (p, wait = 0) => { setA((x) => x && ({ ...x, ...p } as Some)); Object.assign(w.p, p); setSt('busy'); clearTimeout(w.t); if (wait) w.t = setTimeout(flush, wait); else flush() }
  useEffect(() => { load(); return flush }, [])
  useNews(() => (waits() ? flush() : load()), 'bot:' + id, 'again')
  const Sep = rtl() ? ChevronLeft : ChevronRight, mine = !!a && whole(a) && a.mine, all = () => go(agentPath())
  const more = (el: Element, x: Agent): Item[] => [
    ...(x.mine ? [{ text: L('النسخ القديمة', 'Older versions'), icon: <History />, f: () => { flush(); modal((close) => <Olds id={id} close={close} back={setA} />, { cls: 'mid' }) } }, ...(seen.v?.make !== false ? [{ text: L('كرّره', 'Duplicate'), icon: <Copy />, f: () => { twin(x) } }] : [])] : []),
    { text: L('سلّمه لحد تاني', 'Hand it over'), icon: <HandHelping />, f: () => { setTimeout(() => giveTo(el, x, (r) => (r ? setA(r) : all()))) } }, { sep: true }, { text: L('امسحه', 'Delete'), icon: <Trash2 />, danger: true, f: () => { drop(x, all) } }]
  return <><div className="topbar"><div className="crumbs"><button onClick={all}>{L('المساعدين', 'Agents')}</button><span className="sep"><Sep size={14} /></span><button onClick={() => document.querySelector('.bo')?.parentElement?.scrollTo({ top: 0, behavior: 'smooth' })}><span className="ell"><bdi>{a?.name || '…'}</bdi></span></button></div><span className="sp" />
    {st && <small className="dim bo-saved">{st === 'busy' ? L('بيتحفظ…', 'Saving…') : L('اتحفظ', 'Saved')}</small>}{a && whole(a) && <Ib tip={L('خيارات', 'Options')} onClick={(e: any) => { const el = e.currentTarget; menu(el, more(el, a), { w: 210 }) }}><MoreHorizontal size={18} /></Ib>}</div>
    <div className="scroller"><div className="plainpage narrow bo">
      {no ? <div className="empty"><Bot size={34} strokeWidth={1.5} /><h3>{errText(no)}</h3><button className="btn" onClick={all}>{L('كل المساعدين', 'All agents')}</button></div> : !a ? <Loading /> : !whole(a) ? <Told a={a} /> : <Own a={a} save={save} flush={flush} mine={mine} />}
    </div></div></>
}
/** What the people who may call it see. */
function Told({ a }: { a: AgentCard }) {
  const l: [any, string][] = [[MessageSquare, L('كلّمه في محادثة، وهو يجاوب أو ينفّذ.', 'Talk to it in a conversation, and it answers or does it.')], [AtSign, L('اكتب @ واسمه في أي صفحة أو تعليق، وهو يرد عليك هناك.', 'Write @ and its name in any page or comment, and it answers there.')], [Table2, L('حطه في خانة شخص في أي جدول، وهو يبدأ في الصف ده.', 'Put it in a person column of a database, and it starts on that row.')]]
  return <><header className="bo-h"><BotPic icon={a.icon} s={56} /><div className="sp"><h1><bdi>{a.name}</bdi></h1><p className="mut" dir="auto">{a.about}</p></div></header>
    <div className="row wrap">{a.on && a.call ? <button className="btn main" onClick={() => talkTo(a.id)}><MessageSquare size={16} />{L('كلّمه', 'Talk to it')}</button> : <span className="note-b"><span>{L('متوقف دلوقتي. صاحبه يقدر يشغّله تاني.', 'It is switched off at the moment. Its owner can switch it on again.')}</span></span>}<span className="sp" /><span className="row mut"><Face id={a.by} s={22} tip={false} />{nameOf(a.by)}</span></div>
    <section className="bo-sec"><h2>{L('إزاي تشغّله', 'How to use it')}</h2>{l.map(([I, t], i) => <div key={i} className="bo-w"><span className="bo-wi"><I size={17} /></span><div className="sp">{t}</div></div>)}</section>
    <p className="mut">{L('بيوصل للي صاحبه إداهوله، وللي إنت تقدر تفتحه بس.', 'It reaches only what its owner gave it and what you can open yourself.')}</p></>
}
function Own({ a, save, flush, mine }: { a: Agent; save: Save; flush: () => void; mine: boolean }) {
  const [t, k] = stand(a), tab = queryOf('t') === 'work' ? 'work' : 'set', [need, setNeed] = useState(needs.get(a.id)), was = useRef(a.name)
  if (squash(a.name)) was.current = a.name
  const turn = (v: boolean) => { flush(); save({ on: v }) }
  return <>
    <header className="bo-h">
      {mine ? <button className="bo-i" aria-label={L('غيّر الأيقونة', 'Change the icon')} onClick={(e) => pickIcon(e.currentTarget, (icon) => save({ icon }), { none: !!a.icon })}><BotPic icon={a.icon} s={56} /></button> : <BotPic icon={a.icon} s={56} />}
      <div className="sp">{mine ? <><input className="bo-n" dir="auto" value={a.name} maxLength={60} aria-label={L('الاسم', 'Name')} placeholder={L('اسم المساعد', 'Name of the agent')} onChange={(e) => save({ name: e.target.value }, 800)} onBlur={() => { if (!squash(a.name)) save({ name: was.current }); else flush() }} />
        <Grow className="bo-a" value={a.about} maxLength={300} aria-label={L('وصف في سطر', 'One line about it')} placeholder={L('سطر واحد يقول للفريق بيعمل إيه', 'One line that tells the team what it does')} onChange={(e: any) => save({ about: e.target.value.replace(/\n/g, ' ') }, 800)} onKeyDown={(e: any) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }} onBlur={flush} /></> : <><h1><bdi>{a.name}</bdi></h1><p className="mut" dir="auto">{a.about}</p></>}</div>
    </header>
    <div className="bo-st"><label className="row"><Sw on={a.on} set={turn} /><b>{a.on ? L('شغّال', 'On') : L('متوقف', 'Off')}</b></label>
      <small className={cx('sp', k && 'is-' + k)}>{k === 'run' && <Spin size={13} />}{a.on || a.busy ? t : L('مش هيشتغل لوحده لحد ما تشغّله', 'It does nothing by itself until you switch it on')}</small>
      <span className="row">{a.busy ? <button className="btn sm" onClick={() => tryIt(call('agent.stop', { id: a.id }))}><Square size={13} />{L('وقّفه', 'Stop')}</button> : mine && <button className="btn sm" disabled={!a.job.trim()} onClick={(e) => { flush(); runNow(e.currentTarget, a) }}><Play size={14} />{L('شغّله دلوقتي', 'Run now')}</button>}{a.call && <button className="btn sm" disabled={mine && !a.job.trim()} onClick={() => { flush(); talkTo(a.id) }}><MessageSquare size={14} />{L('كلّمه', 'Talk to it')}</button>}</span></div>
    {need !== undefined && <div className="note-b bo-need"><Sparkles size={17} /><div className="sp"><span>{L('اتجهّز من وصفك. راجع اللي تحت، وجرّبه مرة، وبعدها شغّله.', 'This was set up from what you wrote. Look it over, try it once, and then switch it on.')}</span>{need && <p dir="auto">{need}</p>}</div><Ib className="s" tip={L('إخفاء', 'Hide')} onClick={() => { needs.delete(a.id); setNeed(undefined) }}><X size={15} /></Ib></div>}
    {!mine && <div className="note-b"><Face id={a.by} s={22} tip={false} /><span className="sp">{L(`بيشتغل بصلاحيات ${iso(nameOf(a.by))}. اللي مكتوب جواه والأماكن اللي بيوصلها بيشوفها صاحبه بس، وإنت كمدير تقدر توقفه أو تحدد صرفه أو تسلّمه لحد تاني.`, `It works with the access of ${iso(nameOf(a.by))}. Only its owner can read what it is told and which places it reaches. As an administrator you can switch it off, limit what it spends, or hand it to somebody.`)}</span></div>}
    {mine && <Seg value={tab} set={(v) => setQuery({ t: v === 'work' ? v : null }, true)} list={[['set', L('الإعدادات', 'Settings')], ['work', L('شغله', 'What it did')]]} />}
    {mine && tab === 'set' ? <Settings a={a} save={save} flush={flush} /> : <>{!mine && <section className="bo-sec"><h2>{L('الحد الشهري', 'Monthly limit')}</h2><Cap a={a} save={save} /></section>}{!mine && <h2>{L('شغله', 'What it did')}</h2>}<Work a={a} /></>}
  </>
}

/* ---------- its settings ---------- */
function Settings({ a, save, flush }: { a: Agent; save: Save; flush: () => void }) {
  return <>
    <section className="bo-sec"><h2>{L('شغلانته', 'Its job')}</h2>
      <Grow className="inp bo-job" value={a.job} maxLength={10_000} aria-label={L('شغلانته', 'Its job')} placeholder={L('اكتبها زي ما تشرحها لزميل جديد: يعمل إيه بالخطوات، ويكتب النتيجة فين، وإيه اللي مايعملوش.', 'Write it the way you would explain it to a new colleague: what to do step by step, where to write the result, and what not to do.')} onChange={(e: any) => save({ job: e.target.value }, 800)} onBlur={flush} /></section>
    <section className="bo-sec"><h2>{L('بيشتغل إمتى', 'When it works')}</h2><Whens a={a} save={save} /></section>
    <section className="bo-sec"><h2>{L('بيوصل لإيه', 'What it can reach')}</h2><Places a={a} save={save} /></section>
    <Fold t={L('مسموح له من غير ما يستأذن', 'What it may do without asking')} sum={a.may.length ? a.may.map((m) => L(MAY[m][0], MAY[m][1])).join(L('، ', ', ')) : L('ولا حاجة من اللي الناس بتاخد بالها منها', 'None of the steps that others notice')}>
      <p className="mut">{L('وهو شغّال لوحده محدش بيبقى موجود يوافق، فاللي مش متعلم عليه هنا مش هيعمله، وهيكتب لك في تقريره. ولو بتكلّمه إنت، بيستأذنك الأول.', 'Nobody is there to say yes while it works by itself, so it leaves out whatever is not ticked here and tells you in its report. When you talk to it, it asks you first.')}</p>
      {MAYS.map((m) => <Line key={m} t={L(MAY[m][0], MAY[m][1])} d={L(MAY[m][2], MAY[m][3])}><Sw on={a.may.includes(m)} set={(v) => save({ may: MAYS.filter((x) => (x === m ? v : a.may.includes(x))) as May[] })} /></Line>)}</Fold>
    <Fold t={L('الصرف والتقارير', 'Spending and reports')} sum={[a.cap ? L(`${iso(money(a.cap))} في الشهر بالكتير`, `At most ${money(a.cap)} a month`) : L('من غير حد خاص بيه', 'No limit of its own'), a.tell === 'all' ? L('كل تقرير بيوصلك', 'every report reaches you') : L('بيوصلك المشاكل بس', 'only problems reach you')].join(L('، ', ', '))}>
      <Cap a={a} save={save} />
      <Line t={L('تقاريره في الوارد', 'Reports in your inbox')} d={L('لما يشتغل لوحده.', 'When it works by itself.')}><Seg value={a.tell} set={(tell) => save({ tell })} list={[['all', L('كلها', 'All')], ['bad', L('المشاكل بس', 'Problems only')]]} /></Line>
      <Line t={L('أنهي Claude', 'Which Claude')} d={L('الأدق بيكلف أكتر.', 'The more careful ones cost more.')}><select className="sel" value={a.model} onChange={(e) => save({ model: e.target.value })}><option value="">{L('زي مساحة العمل', 'As in the workspace')}</option><option value="claude-opus-5-6">Opus 5.6</option><option value="claude-sonnet-5-6">Sonnet 5.6</option><option value="claude-haiku-5-5">Haiku 5.5</option></select></Line>
      <Line t={L('تفكير أعمق', 'Think deeper')} d={L('للشغل الصعب. بياخد وقت أطول وبيكلف أكتر.', 'For hard work. Slower, and costs more.')}><Sw on={a.deep} set={(deep) => save({ deep })} /></Line></Fold>
  </>
}
const Line = ({ t, d, children }: { t: ReactNode; d?: ReactNode; children: ReactNode }) => <div className="bo-line"><div className="sp"><div>{t}</div>{d && <small>{d}</small>}</div>{children}</div>
function Fold({ t, sum, children }: { t: string; sum: string; children: ReactNode }) {
  const [o, setO] = useState(false)
  return <section className={cx('bo-f', o && 'is-open')}><button aria-expanded={o} onClick={() => setO(!o)}><div className="sp"><b>{t}</b>{!o && <small className="ell">{sum}</small>}</div><ChevronDown size={17} className={cx('ai-ch', o && 'up')} /></button>{o && <div className="bo-fb">{children}</div>}</section>
}
function Cap({ a, save }: { a: Agent; save: Save }) {
  const [v, setV] = useState(a.cap ? String(a.cap) : ''), boss = isAdmin()
  useEffect(() => { setV(a.cap ? String(a.cap) : '') }, [a.cap])
  const done = () => { const n = Math.round(Math.max(0, Math.min(1000, +v || 0)) * 100) / 100; if (n === a.cap) return; if (!n && !boss) { setV(String(a.cap)); toast(L('الشغل من غير حد خاص بيه لمدير مساحة العمل بس', 'Only a workspace admin can take the limit away')); return } save({ cap: n }) }
  return <><Line t={L('الحد في الشهر', 'Limit for a month')} d={L('لما يوصله، بيقف لأول الشهر الجاي. وبيوصلك تنبيه عند 80%.', 'It stops there until next month. You are told at 80%.')}><label className="aimod-c" dir="ltr"><span>$</span><input className="inp sm" type="number" min={0} max={1000} step={5} dir="ltr" value={v} placeholder={boss ? '∞' : ''} aria-label={L('الحد في الشهر بالدولار', 'Limit for a month in dollars')} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur() }} onBlur={done} /></label></Line>
    <div className={cx('aic', a.cap > 0 && a.spent >= a.cap && 'full')}>{a.cap > 0 && <i><i style={{ width: `${Math.min(100, (100 * a.spent) / a.cap)}%` }} /></i>}<small>{L('اتصرف الشهر ده ', 'Spent this month: ')}<Money n={a.spent} />{a.cap > 0 && <>{L(' من ', ' of ')}<Money n={a.cap} /></>}</small></div></>
}

/* ---------- when it works ---------- */
function Whens({ a, save }: { a: Agent; save: Save }) {
  const put = (i: number, t: AgentWhen | null, wait = 0) => save({ when: a.when.flatMap((q, k) => (k === i ? (t ? [t] : []) : [q])) }, wait), more = (t: AgentWhen) => save({ when: [...a.when, t] })
  const add = (el: Element) => menu(el, [
    { text: L('في ميعاد', 'At a set time'), desc: L('كل يوم أو أسبوع أو شهر', 'Every day, week or month'), icon: <CalendarClock />, f: () => more({ ...EVERY, unit: 'day' } as AgentWhen) },
    { text: L('لما صف يتضاف أو يتغير', 'When a row is added or changed'), desc: L('في جدول تختاره', 'In a database you choose'), icon: <Table2 />, f: () => { setTimeout(() => pop(el, (close) => <PagePick kind="db" close={close} place={L('في أنهي جدول؟', 'In which database?')} pick={(p) => { more({ k: 'rows', db: p.id, any: 'any', on: [{ k: 'added' }] }) }} />, { w: 320 })) } },
    { text: L('لما حد يكتب تعليق', 'When somebody comments'), desc: L('على صفحة أو أي حاجة جواها', 'On a page or anything inside it'), icon: <MessageSquare />, f: () => { setTimeout(() => pop(el, (close) => <PagePick close={close} place={L('على أنهي صفحة؟', 'On which page?')} pick={(p) => more({ k: 'talk', page: p.id })} />, { w: 320 })) } },
  ], { w: 270 })
  return <>
    {a.when.map((t, i) => <div className="bo-w" key={i}><span className="bo-wi">{t.k === 'every' ? <CalendarClock size={17} /> : t.k === 'rows' ? <Table2 size={17} /> : <MessageSquare size={17} />}</span>
      <div className="sp">{t.k === 'every' ? <EveryBox t={t} set={(q) => put(i, { ...q, k: 'every', next: undefined }, 500)} /> : t.k === 'rows' ? <RowsWhen t={t} set={(q) => put(i, q, 300)} /> : <div className="trg"><span>{L('لما حد يكتب تعليق على', 'When somebody comments on')}</span><PageB id={t.page} set={(page) => put(i, { k: 'talk', page })} /><span className="mut">{L('أو أي حاجة جواها', 'or anything inside it')}</span></div>}</div>
      <Ib className="s" tip={L('شيله', 'Remove')} onClick={() => put(i, null)}><X size={15} /></Ib></div>)}
    <div className="bo-w"><span className="bo-wi"><AtSign size={17} /></span><div className="sp"><div className="trg"><span>{L('لما يناديه أو يكلّمه', 'When it is called or talked to by')}</span><Seg value={a.open} set={(open) => save({ open })} list={[['me', L('أنا بس', 'Only me')], ['team', L('أي حد في الفريق', 'Anyone in the team')]]} /></div>{a.open === 'team' && <small className="mut">{L('ومحدش بيوصل عن طريقه لحاجة مش مفتوحة له أصلا.', 'Nobody reaches through it what they could not open themselves.')}</small>}</div></div>
    {a.when.length < 10 && <button className="btn sm ghost st-add" onClick={(e) => add(e.currentTarget)}><Plus size={14} />{L('حاجة تانية تشغّله', 'Something else that starts it')}</button>}
  </>
}
/** A page or database, and a way to choose another. */
function PageB({ id, set, kind }: { id: string; set: (id: string) => void; kind?: 'db' }) {
  useT('page:' + id)
  const p = S.pages.get(id) || refOf(id)
  return <button className="btn sm line vin" onClick={(e) => pop(e.currentTarget, (close) => <PagePick kind={kind} close={close} pick={(x) => set(x.id)} />, { w: 320 })}><PIcon icon={p?.icon} kind={kind || p?.kind} s={16} /><span className="ell"><bdi>{!p ? '…' : (p as any).none ? L('مش متاحة ليك', 'Not open to you') : p.title || UNTITLED()}</bdi></span><ChevronDown size={13} /></button>
}
type Rows = Extract<AgentWhen, { k: 'rows' }>
function RowsWhen({ t, set }: { t: Rows; set: (t: Rows) => void }) {
  useT('db:' + t.db)
  const d = S.dbs.get(t.db), [no, setNo] = useState(false)
  useEffect(() => { setNo(false); if (!S.dbs.get(t.db)?.rows) loadDb(t.db, S.views.has(t.db) ? t.db : 'none').catch(() => setNo(true)) }, [t.db])
  const x = d && { db: t.db, d, props: d.db.props }, put = (on: Trigger[]) => set({ ...t, on: on as Rows['on'] }), at = (i: number, q: Trigger | null) => put(t.on.flatMap((o, k) => (k === i ? (q ? [q] : []) : [o])) as Trigger[])
  const add = (el: Element) => menu(el, [
    ...(t.on.some((q) => q.k === 'added') ? [] : [{ text: L('صف يتضاف', 'A row is added'), icon: <FilePlus2 />, f: () => put([...t.on, { k: 'added' }]) }]),
    { text: L('خانة تتغير', 'A property changes'), icon: <PencilLine />, off: !x, f: () => { setTimeout(() => pickProp(el, { props: x!.props.filter((p) => !['formula', 'rollup', 'uid', 'created_time', 'created_by', 'edited_time', 'edited_by', 'button'].includes(p.type)) }, (p) => put([...t.on, fresh(p)]))) } },
    ...(t.on.some((q) => q.k === 'edited' && q.p === '*') ? [] : [{ text: L('أي حاجة تتغير', 'Anything changes'), icon: <Zap />, f: () => put([...t.on, { k: 'edited', p: '*' }]) }]),
  ], { w: 230 })
  return <><div className="trg"><span>{L('في جدول', 'In the database')}</span><PageB id={t.db} kind="db" set={(db) => set({ k: 'rows', db, any: 'any', on: [{ k: 'added' }] })} /><span>{L('لما', 'when')}</span></div>
    {no ? <small className="bad">{L('مابقتش تقدر تفتح الجدول ده، فالمساعد كمان مابيشوفوش.', 'You can no longer open this database, so the agent cannot see it either.')}</small> : t.on.map((q, i) => <div className="trg" key={i}>{i > 0 && (i === 1 ? <select className="sel" value={t.any || 'any'} aria-label={L('أي واحدة أو كلهم', 'Any or all')} onChange={(e) => set({ ...t, any: e.target.value as 'any' })}><option value="any">{L('أو', 'or')}</option><option value="all">{L('ومعاها', 'and')}</option></select> : <span className="mut">{t.any === 'all' ? L('ومعاها', 'and') : L('أو', 'or')}</span>)}
      {q.k === 'added' ? <span className="trg-t"><FilePlus2 size={15} />{L('صف يتضاف', 'a row is added')}</span> : q.p === '*' ? <span className="trg-t"><Zap size={15} />{L('أي حاجة تتغير', 'anything changes')}</span> : x ? <Changed x={x} t={q} set={(n) => at(i, n)} /> : <Spin size={15} />}
      {t.on.length > 1 && <Ib className="s" tip={L('شيلها', 'Remove')} onClick={() => at(i, null)}><X size={14} /></Ib>}</div>)}
    {!no && <button className="btn sm ghost st-add" onClick={(e) => add(e.currentTarget)}><Plus size={14} />{L('أو لما', 'Or when')}</button>}</>
}

/* ---------- what it can reach ---------- */
function Places({ a, save }: { a: Agent; save: Save }) {
  const put = (places: Agent['places']) => save({ places }), has = (id: string) => a.places.some((p) => p.id === id)
  const add = (el: Element) => pop(el, (close) => <PagePick close={close} skip={(p) => has(p.id)} place={L('فريق أو صفحة أو جدول', 'A teamspace, page or database')} pick={(p) => put([...a.places, { k: 'page', id: p.id, level: 'view', title: p.title, icon: p.icon, kind: p.kind, most: 'full' }])}
    spaces={S.spaces.filter((s) => s.role && !has(s.id)).map((s): Item => ({ text: s.name, icon: spaceIcon(s, 18), f: () => put([...a.places, { k: 'space', id: s.id, level: 'view', title: s.name, icon: s.icon, kind: 'page', most: s.level || 'full' } as Agent['places'][0]]) }))} />, { w: 330 })
  return <>
    <p className="mut">{a.places.length ? L('الأماكن دي وكل اللي جواها، وصلاحيتك إنت هي أقصى حاجة يوصلها. واللي بره القايمة مايعرفش إنه موجود.', 'These places and everything inside them, never more than you can do there yourself. It does not know that anything else exists.') : L('مش شايف ولا صفحة لسه، غير اللي حد يناديه عليها. اديله الأماكن اللي محتاجها لشغلانته بس.', 'It sees no pages yet, except one that somebody calls it on. Give it only the places its job needs.')}</p>
    {!!a.places.length && <div className="bo-l">{a.places.map((p) => <div className="bo-pl" key={p.id}><span className="bo-pi">{p.k === 'space' ? spaceIcon({ name: p.title || '?', icon: p.icon } as any, 19) : <PIcon icon={p.icon} kind={p.kind} s={19} />}</span>
      <div className="sp"><span className="ell">{p.most === 'none' ? L('مكان مابقتش تقدر تفتحه', 'A place you can no longer open') : <bdi>{p.title || UNTITLED()}</bdi>}</span>{p.k === 'space' && p.most !== 'none' && <small className="mut">{L('الفريق كله', 'The whole teamspace')}</small>}{p.most !== 'none' && !atLeast(p.most, p.level) && <small className="bad">{L(`صلاحيتك هناك ${levelName(p.most)} بس، وهو زيك`, `You can only ${levelName(p.most).toLowerCase().replace(/^can /, '')} there, and so can it`)}</small>}</div>
      {p.most !== 'none' && <select className="sel" value={p.level} aria-label={L('صلاحيته هنا', 'What it may do here')} onChange={(e) => put(a.places.map((q) => (q.id === p.id ? { ...q, level: e.target.value as Reach } : q)))}>{REACHES.map((l) => <option key={l} value={l} disabled={!atLeast(p.most, l)}>{levelName(l)}</option>)}</select>}
      <Ib className="s" tip={L('شيله', 'Remove')} onClick={() => put(a.places.filter((q) => q.id !== p.id))}><X size={15} /></Ib></div>)}</div>}
    {a.places.length < 40 && <button className="btn sm ghost st-add" onClick={(e) => add(e.currentTarget)}><Plus size={14} />{L('ضيف مكان', 'Add a place')}</button>}
    <Line t={<span className="row"><Globe size={16} className="dim" />{L('يدوّر على الويب', 'Search the web')}</span>} d={a.net ? L('لما يحتاج معلومة مش عندكم.', 'When it needs something you do not have.') : L('مدير مساحة العمل قافل البحث على الويب.', 'A workspace admin has turned searching the web off.')}><Sw on={a.web && a.net} off={!a.net} set={(web) => save({ web })} /></Line>
  </>
}

/* ---------- what it did ---------- */
function Work({ a }: { a: Agent }) {
  const [d, setD] = useState<{ more: boolean; list: AgentRun[] } | null>(null)
  const load = () => call('agent.runs', { id: a.id }).then((r) => setD((x) => { const last = r.list.at(-1), old = (x?.list || []).filter((q) => last && q.ct < last.ct); return { list: [...r.list, ...old], more: old.length ? x!.more : r.more } })).catch(oops)
  const older = async () => { const r = await tryIt(call('agent.runs', { id: a.id, before: d!.list.at(-1)!.ct })); if (r) setD({ list: [...d!.list, ...r.list], more: r.more }) }
  useEffect(() => { load() }, [a.id])
  useNews(load, 'bot:' + a.id, 'again')
  if (!d) return <Loading />
  if (!d.list.length) return <div className="empty"><History size={32} strokeWidth={1.5} /><h3>{L('لسه ما اشتغلش', 'It has not worked yet')}</h3><p>{L('كل مرة يشتغل فيها هتتسجل هنا: إيه اللي شغّله، وعمل إيه، واتكلف كام.', 'Each time it works is written down here: what started it, what it did, and what it cost.')}</p></div>
  return <div className="bo-l bo-runs">{d.list.map((r) => <RunRow key={r.id} r={r} />)}{d.more && <button className="btn wide ghost" onClick={older}>{L('هات الأقدم', 'Show older')}</button>}</div>
}
function RunRow({ r }: { r: AgentRun }) {
  const bad = !r.live && r.end !== 'ok', cut = r.end === 'ai_stopped', open = () => { if (r.mine) go('/ai?c=' + r.id) }
  return <div className={cx('bo-run', r.mine && 'is-open')} role={r.mine ? 'button' : undefined} tabIndex={r.mine ? 0 : undefined} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open() }}>
    <span className={cx('bo-ri', r.live ? 'is-live' : bad && !cut ? 'is-bad' : r.quiet || cut ? '' : 'is-ok')}>{r.live ? <Spin size={15} /> : cut ? <Square size={13} /> : bad ? <TriangleAlert size={15} /> : r.quiet ? <Minus size={15} /> : <Check size={15} />}</span>
    <div className="sp"><div className="row"><b className="ell sp">{sayCause(r.cause)}</b><small className="dim num">{ago(r.ct)}</small></div>
      {r.cause.s && r.cause.k !== 'assign' && <p className="bo-q ell"><bdi>«{r.cause.s}»</bdi></p>}
      {r.live ? <p className="mut">{L('شغّال على ده دلوقتي', 'Working on it now')}</p> : bad ? <p className={cut ? 'mut' : 'bad'}>{cut ? L('اتوقّف قبل ما يخلص', 'Stopped before the end') : errText(r.end!)}</p> : r.quiet ? <p className="mut">{L('مفيش حاجة كانت محتاجة تتعمل', 'There was nothing to do')}</p> : r.text ? <p className="ell2" dir="auto">{r.text}</p> : !r.mine && <p className="dim">{L('المكتوب فيها بيشوفه صاحبها بس', 'Only the person it was for can read it')}</p>}
      {!!r.on.length && <div className="bo-refs" onClick={(e) => e.stopPropagation()}>{r.on.slice(0, 4).map((x) => <RefB key={x.id} r={x} />)}{r.on.length > 4 && <span className="mut num">+{r.on.length - 4}</span>}</div>}</div>
    {r.usd > 0 && <small className="mut"><Money n={r.usd} /></small>}
  </div>
}

/* ---------- older versions ---------- */
function Olds({ id, close, back }: { id: string; close: () => void; back: (a: Agent) => void }) {
  const [l, setL] = useState<any[] | null>(null), [cur, setCur] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { call('agent.olds', { id }).then((r) => { setL(r); setCur(r[0]?.id || '') }).catch(oops) }, [])
  const put = async (old: string) => { setBusy(true); const r = await tryIt(call('agent.back', { id, old })); setBusy(false); if (r) { back(r); toast(L('رجعت النسخة دي، واللي كانت قبلها محفوظة هنا', 'This version is back, and the one before it is kept here')); close() } }
  return <><header className="wh"><b className="sp">{L('النسخ القديمة', 'Older versions')}</b><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header>
    <div className="wb">{!l ? <Loading /> : !l.length ? <p className="mempty">{L('لسه مفيش نسخ أقدم. كل ما تغيّر حاجة، اللي قبلها بيتحفظ هنا.', 'There are no older versions yet. Whenever something changes, what was there before is kept here.')}</p>
      : l.map((v) => <div key={v.id} className={cx('bo-old', cur === v.id && 'is-open')}><button aria-expanded={cur === v.id} onClick={() => setCur(cur === v.id ? '' : v.id)}><BotPic icon={v.icon} s={30} /><span className="sp"><b className="ell"><bdi>{v.name}</bdi></b><small className="mut">{whenText(v.at)}</small></span><ChevronDown size={16} className={cx('ai-ch', cur === v.id && 'up')} /></button>
        {cur === v.id && <div><p className="bo-oj" dir="auto">{v.job || L('من غير شغلانة', 'No job written')}</p><div className="row"><small className="mut sp">{[L(count(v.places, ['مكان واحد', 'مكانين', 'أماكن', 'مكان'], ['', '']), `${v.places} place${v.places === 1 ? '' : 's'}`), L(v.when ? count(v.when, ['حاجة واحدة بتشغّله', 'حاجتين بيشغّلوه', 'حاجات بتشغّله', 'حاجة بتشغّله'], ['', '']) : 'بالنداء بس', v.when ? `${v.when} thing${v.when === 1 ? '' : 's'} that start it` : 'only when called')].join(L('، ', ', '))}</small><button className="btn sm" disabled={busy} onClick={() => put(v.id)}>{busy ? <Spin size={14} /> : <RotateCcw size={14} />}{L('رجّع دي', 'Use this one')}</button></div></div>}</div>)}</div></>
}
