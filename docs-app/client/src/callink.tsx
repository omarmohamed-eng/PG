// An address that puts the dates of a view, or everything with a person's name, in the calendar they already use.
import { useEffect, useState, type ReactNode } from 'react'
import { CalendarPlus, CalendarSync, ExternalLink, Globe, X } from 'lucide-react'
import { call } from './api.ts'
import { ago, count, errText, L } from './i18n.ts'
import { Line } from './links.tsx'
import { oops, S, toast, tryIt, UNTITLED } from './store.ts'
import { ask, Ib, Loading, modal, PIcon, Seg, Spin } from './ui.tsx'
import type { Icon } from '../../shared/types.ts'

interface State { why: string | null; n: number; mine: number; who: boolean; link: { id: string; url: string; mine: boolean; seen: number | null } | null }
/** What the address holds: a view, or everything with this person's name. */
export interface CalOf { view?: string; name?: string; icon?: Icon | null; kind?: 'db' }
export const calWin = (of: CalOf = {}) => modal((close) => <CalWin of={of} close={close} />, { cls: 'small' })
export async function stopCal(id: string, whose = ''): Promise<boolean> {
  const ok = await ask({ title: L('توقّف لينك التقويم؟', 'Stop this calendar link?'), text: whose ? L(`المواعيد هتختفي من التقويمات اللي ${whose} ضاف فيها اللينك.`, `The dates disappear from the calendars where ${whose} added it.`) : L('المواعيد هتختفي من كل تقويم اتضاف فيه اللينك ده. تقدر تعمل لينك جديد بعدها.', 'The dates disappear from every calendar it was added to. You can make a new link later.'), yes: L('وقّفه', 'Stop it'), danger: true })
  return ok ? !!(await tryIt(call('cal.stop', { id }))) : false
}
type To = 'google' | 'outlook' | 'apple'
/** The device someone is on says which calendar they most likely use. */
const guess = (): To => (/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? 'apple' : 'google')
const Key = ({ children }: { children: ReactNode }) => <span className="im-k">{children}</span>
function Ways({ url }: { url: string }) {
  const [to, setTo] = useState<To>(guess), web = url.replace(/^https?:/, 'webcal:'), e = encodeURIComponent
  const [at, text, how] = {
    google: [`https://calendar.google.com/calendar/r?cid=${e(web)}`, L('افتحه في تقويم جوجل', 'Open in Google Calendar'), <>{L('أول مرة بتكون من الكمبيوتر، وبعدها بيظهر في تطبيق الموبايل لوحده. ولو الزرار مافتحش، دوس + جنب ', 'The first time has to be on a computer. Then it shows in the phone app by itself. If the button does not open it, press + beside ')}<Key>Other calendars</Key>{L(' واختار ', ' and choose ')}<Key>From URL</Key>{L(' والصق اللينك.', ', then paste the link.')}</>],
    outlook: [`https://outlook.office.com/calendar/0/addfromweb?url=${e(web)}&name=${e(document.title)}`, L('افتحه في Outlook', 'Open in Outlook'), <>{L('الزرار ده لحساب الشغل. لو حسابك شخصي على Outlook.com، من التقويم دوس ', 'This button is for a work account. With a personal Outlook.com account, open the calendar, press ')}<Key>Add calendar</Key>{L(' وبعدين ', ' and then ')}<Key>Subscribe from web</Key>{L(' والصق اللينك.', ', and paste the link.')}</>],
    apple: [web, L('ضيفه على الجهاز ده', 'Add it on this device'), L('شغّال على iPhone وiPad وMac. افتح الشاشة دي من الجهاز اللي عايز المواعيد تظهر عليه.', 'Works on iPhone, iPad and Mac. Open this window on the device where you want the dates.')],
  }[to] as [string, string, ReactNode]
  return <div className="cln-w"><Seg value={to} set={setTo} list={[['google', 'Google'], ['outlook', 'Outlook'], ['apple', L('iPhone وMac', 'iPhone and Mac')]]} />
    <a className="btn main lg wide" href={at} {...(to === 'apple' ? {} : { target: '_blank', rel: 'noreferrer' })}>{to === 'apple' ? <CalendarPlus size={17} /> : <ExternalLink size={16} />}{text}</a>
    <p className="im-tip">{how}</p></div>
}
function CalWin({ of, close }: { of: CalOf; close: () => void }) {
  const [d, setD] = useState<State | null>(null), [mine, setMine] = useState(false), [busy, setBusy] = useState(false)
  const a = of.view ? { view: of.view } : { ws: S.ws.id }
  useEffect(() => { call('cal.get', a).then((x: State) => { setD(x); setMine(!!x.link?.mine) }).catch((e) => { oops(e); close() }) }, [])
  const put = async (m: boolean) => { setBusy(true); const x = await tryIt(call('cal.put', { ...a, mine: m })); setBusy(false); if (x) setD(x); return x }
  const n = d ? (mine ? d.mine : d.n) : 0, l = d?.link
  return <><header className="wh"><b className="sp">{of.view ? L('المواعيد دي في تقويمك', 'These dates in your calendar') : L('مواعيدك في تقويمك', 'Your dates in your calendar')}</b><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header>
    <div className="wb"><p className="mut">{of.view ? L('ضيفها مرة واحدة في التقويم اللي بتستخدمه، وأي تغيير هنا بيوصل هناك لوحده.', 'Add them once to the calendar you already use. Whatever changes here follows there by itself.') : L('كل صف باسمك وليه تاريخ، من كل الجداول. ضيفها مرة واحدة في التقويم اللي بتستخدمه، وأي جديد بيوصل لوحده.', 'Every row with your name and a date, from all databases. Add them once to the calendar you already use, and new ones follow by themselves.')}</p>
      {!d ? <Loading /> : <>
        <div className="cln-h">{of.view ? <PIcon icon={of.icon} kind={of.kind} s={20} /> : <CalendarSync size={19} />}<b className="ell sp" dir="auto">{of.view ? of.name || UNTITLED() : S.ws.name}</b><small className="dim num">{count(n, ['ميعاد واحد', 'ميعادين', 'مواعيد', 'ميعاد'], ['date', 'dates'])}</small></div>
        {d.who && !d.why && <Seg value={mine ? 'me' : 'all'} set={(v) => { const m = v === 'me'; setMine(m); if (l) put(m).then((x) => { if (!x) setMine(!m) }) }} list={[['all', L('كل المواعيد', 'All dates')], ['me', L('اللي باسمي بس', 'Only with my name')]]} />}
        {d.why && <div className="note-b"><Globe size={17} /><span>{errText(d.why)}{l ? ' ' + L('اللينك اللي عملته واقف لحد ما يتفتح تاني.', 'The link you made is paused until this is allowed again.') : ''}</span></div>}
        {!d.why && (l ? <><Line text={l.url} label={L('انسخ اللينك', 'Copy link')} /><Ways url={l.url} /><p className="im-tip">{L('أي حد معاه اللينك بيشوف المواعيد دي من غير حساب. والتقويمات بتقراه كل كام ساعة، فالتغيير مش بيظهر هناك في لحظته.', 'Anyone with the link sees these dates without an account. Calendars read it every few hours, so a change does not show there at once.')}</p></>
          : <button className="btn main lg wide" disabled={busy} onClick={() => put(mine)}>{busy ? <Spin /> : <><CalendarPlus size={17} />{L('اعمل اللينك', 'Make the link')}</>}</button>)}
      </>}</div>
    {l && <footer className="wf"><button className="btn ghost red" onClick={async () => { if (await stopCal(l.id)) { toast(L('اللينك وقف.', 'The link is stopped.')); close() } }}>{L('وقّف اللينك', 'Stop the link')}</button><small className="dim sp">{l.seen ? L(`آخر قراية ${ago(l.seen)}`, `Last read ${ago(l.seen)}`) : L('لسه مفيش تقويم قراه', 'No calendar has read it yet')}</small><button className="btn" onClick={close}>{L('تمام', 'Done')}</button></footer>}</>
}
/** All the addresses of a workspace, for the page of what is open on the web. */
export function CalList() {
  const [l, setL] = useState<any[] | null>(null)
  const load = () => call('cal.list', { ws: S.ws.id }).then(setL).catch(oops)
  useEffect(() => { load() }, [])
  if (!l?.length) return null
  return <><h3>{L('لينكات التقويم', 'Calendar links')}</h3><p className="mut">{L('كل لينك بيوري مواعيد عرض واحد أو شخص واحد لأي تقويم بيقراه.', 'Each one shows the dates of one view, or of one person, to the calendars that read it.')}</p>
    <div>{l.map((x) => { const who = S.people.get(x.by)?.name || L('شخص خرج', 'someone who left'), name = x.me ? L(`كل مواعيد ${who}`, `All dates of ${who}`) : x.page ? [x.name, x.page.title || UNTITLED()].filter(Boolean).join(' · ') : L('جدول مقفول عليك', 'A database closed to you')
      return <div className="st-row" key={x.id}>{x.page ? <PIcon icon={x.page.icon} kind="db" s={18} /> : <CalendarSync size={18} className="dim" />}<div className="sp"><div className="ell"><bdi>{name}</bdi></div><small>{x.me ? '' : <><bdi>{who}</bdi>{x.mine ? L('، مواعيده بس', ', only their own') : ''} · </>}{x.off ? L('واقف دلوقتي', 'paused') : x.seen ? L(`آخر قراية ${ago(x.seen)}`, `last read ${ago(x.seen)}`) : L('لسه ماتقراش', 'not read yet')}</small></div><button className="btn sm" onClick={async () => { if (await stopCal(x.id, x.by === S.me.id ? '' : who)) load() }}>{L('وقّفه', 'Stop')}</button></div> })}</div></>
}
