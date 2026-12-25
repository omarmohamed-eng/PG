// The inbox: what needs someone's attention, with replies in place.
import { useEffect, useState } from 'react'
import { Archive, AtSign, Bell, CheckCheck, ClipboardList, Clock, DatabaseBackup, HandHelping, KeyRound, Mail, MailOpen, MessageSquare, PencilLine, RefreshCw, Share2, Sparkles, UserCheck, UserPlus, Zap } from 'lucide-react'
import { call } from './api.ts'
import { ago, count, errText, iso, L } from './i18n.ts'
import { nameOf, oops, S, tryIt, UNTITLED, useT, bump, on } from './store.ts'
import { cx, Face, Ib, Loading, PIcon, Seg } from './ui.tsx'
import { agentPath, go, openPage } from './route.ts'
import { isBot } from '../../shared/agents.ts'
import { money } from './agentwords.tsx'
import { news } from './live.ts'
import { levelName } from './spaces.tsx'
import { feedName } from './feedkinds.tsx'

export function noteText(n: any): string {
  const w = n.by ? nameOf(n.by) : ''
  switch (n.kind) {
    case 'mention': return L(`${w} ذكرك`, `${w} mentioned you`)
    case 'comment': return L(`${w} كتب تعليق`, `${w} commented`)
    case 'reply': return L(`${w} رد على تعليق`, `${w} replied`)
    case 'reminder': return L('تذكير', 'Reminder')
    case 'share': return L(`${w} شارك معاك صفحة، صلاحيتك: ${levelName(n.data.level)}`, `${w} shared a page with you: ${levelName(n.data.level)}`)
    case 'ask': return L(`${w} طالب صلاحية على الصفحة`, `${w} is asking for access`)
    case 'assign': return L(`${w} حطك في "${n.data.prop || ''}"`, `${w} added you to "${n.data.prop || ''}"`)
    case 'form': return L(`رد جديد على فورم "${n.data.form || ''}"`, `New answer to "${n.data.form || ''}"`)
    case 'auto': return n.data.name || L('أتمتة', 'Automation')
    case 'feed': return L(`جدول ${feedName(n.data.src)} مابقاش بيتحدّث`, `A table from ${feedName(n.data.src)} stopped updating`)
    case 'link': return L(`${w} عمل لينك باسورد جديد لحسابك`, `${w} made a new password link for your account`)
    case 'backup': return L('النسخة الاحتياطية بتاعة الليلة ماتعملتش', 'Tonight’s backup was not made')
    case 'agent': { const d = n.data; return d.given ? L(`${w} سلّمك المساعد «${d.name}»`, `${w} handed you the agent “${d.name}”`) : d.taken ? L(`${w} سلّم مساعدك «${d.name}» لـ${nameOf(d.taken)}`, `${w} handed your agent “${d.name}” to ${nameOf(d.taken)}`) : d.gone ? L(`${w} مسح مساعدك «${d.gone}»`, `${w} deleted your agent “${d.gone}”`) : d.err ? L(`${w} ماكمّلش شغله`, `${w} could not finish`) : d.cap === 100 ? L(`${w} وصل للحد الشهري ووقف`, `${w} reached its monthly limit and stopped`) : d.cap ? L(`${w} قرّب من الحد الشهري`, `${w} is close to its monthly limit`) : d.chat ? L(`${w} خلّص شغله`, `${w} is done`) : L(`رسالة من ${w}`, `A message from ${w}`) }
    case 'sug': return count(n.data.n || 1, ['اقتراح جديد', 'اقتراحين جداد', 'اقتراحات جديدة', 'اقتراح جديد'], ['new suggestion', 'new suggestions']) + L(' من ', ' from ') + w
    case 'sugdone': { const { yes, no } = n.data, c = (x: number) => count(x, ['اقتراح واحد', 'اقتراحين', 'اقتراحات', 'اقتراح'], ['suggestion', 'suggestions']); return L(`رد من ${w}: `, `${w} answered: `) + (yes && no ? L(`اتقبل ${c(yes)} واترفض ${c(no)}`, `${c(yes)} accepted, ${c(no)} rejected`) : yes + no === 1 ? (yes ? L('اقتراحك اتقبل', 'your suggestion was accepted') : L('اقتراحك اترفض', 'your suggestion was rejected')) : yes ? L(`اتقبل ${c(yes)}`, `${c(yes)} accepted`) : L(`اترفض ${c(no)}`, `${c(no)} rejected`)) }
    case 'joined': return L(`${w} ضافك لمساحة ${n.data.ws || ''}`, `${w} added you to ${n.data.ws || ''}`)
  }
  return ''
}
/** The line under it: what was written, or what went wrong. */
export const noteBody = (n: any): string => n.data.text || n.data.msg || (n.kind !== 'agent' ? '' : n.data.err ? errText(n.data.err) : n.data.cap ? L(`اتصرف ${iso(money(n.data.usd))} من ${iso(money(n.data.of))}`, `Spent ${money(n.data.usd)} of ${money(n.data.of)}`) : n.data.given ? L('راجعه وشغّله لما تكون جاهز.', 'Look it over, and switch it on when you are ready.') : '')
/** Goes to what it is about. */
export function openNote(n: any, e: any) {
  const d = n.data
  if (n.kind === 'agent' && d.chat) go('/ai?c=' + d.chat)
  else if (n.page) openPage(n.page, e, { block: d.block, thread: n.kind === 'sug' ? 'open' : n.kind === 'sugdone' ? 'done' : d.thread })
  else if (n.kind === 'agent' && (d.given || isBot(n.by || ''))) go(agentPath(d.given || n.by))
  else return false
  return true
}
const ICON: Record<string, any> = { mention: AtSign, comment: MessageSquare, reply: MessageSquare, reminder: Clock, share: Share2, ask: HandHelping, assign: UserCheck, auto: Zap, form: ClipboardList, joined: UserPlus, feed: RefreshCw, link: KeyRound, backup: DatabaseBackup, agent: Sparkles, sug: PencilLine, sugdone: PencilLine }
export function InboxPage() {
  const [f, setF] = useState<'all' | 'unread' | 'arch'>('all'), [list, setList] = useState<any[] | null>(null), [more, setMore] = useState(false)
  useT('inbox')
  const load = (before?: number) => call('notif.list', { ws: S.ws.id, f, before }).then((r) => { setList((l) => (before && l ? [...l, ...r.list] : r.list)); setMore(r.list.length === 60); if (S.unread !== r.unread) { S.unread = r.unread; bump('inbox') } }).catch(oops)
  useEffect(() => { setList(null); load() }, [f])
  useEffect(() => { news.notif = () => load(); const off = on('again', () => load()); return () => { news.notif = () => {}; off() } }, [f])
  const set = async (ids: string[], p: any) => { setList((l) => l && (('arch' in p && f !== 'arch') || (!p.arch && 'arch' in p) || (f === 'unread' && p.read) ? l.filter((x) => !ids.includes(x.id)) : l.map((x) => (ids.includes(x.id) ? { ...x, ...('read' in p ? { read: p.read ? 1 : null } : {}) } : x)))); const r = await tryIt(call('notif.set', { ws: S.ws.id, ids, ...p })); if (r) { S.unread = r.unread; bump('inbox') } }
  const all = async (arch: boolean) => { await tryIt(call('notif.set', { ws: S.ws.id, all: true, arch })); load() }
  const open = (n: any, e: any) => { if (!n.read) set([n.id], { read: true }); openNote(n, e) }
  let last = ''
  return <div className="plainpage narrow"><header className="row"><h1 className="sp">{L('الوارد', 'Inbox')}</h1><Seg value={f} set={setF} list={[['all', L('الكل', 'All')], ['unread', L('مش مقروء', 'Unread')], ['arch', L('الأرشيف', 'Archive')]]} /><Ib tip={L('علّم الكل مقروء', 'Mark all as read')} onClick={() => all(false)}><CheckCheck size={18} /></Ib><Ib tip={L('أرشف الكل', 'Archive all')} onClick={() => all(true)}><Archive size={17} /></Ib></header>
    {!list ? <Loading /> : !list.length ? <div className="empty"><Bell size={34} strokeWidth={1.5} /><h3>{f === 'arch' ? L('الأرشيف فاضي', 'Nothing archived') : L('مفيش حاجة مستنياك', 'You are all caught up')}</h3><p>{L('المنشنات والردود والتذكيرات واللي بيتكتب باسمك في الجداول وتقارير مساعدينك هتظهر هنا.', 'Mentions, replies, reminders, rows assigned to you and what your agents report show up here.')}</p></div>
      : list.map((n) => { const I = ICON[n.kind] || Bell; const d = new Date(n.ct); const t = new Date(); const day = d.toDateString() === t.toDateString() ? L('النهارده', 'Today') : new Date(+t - 864e5).toDateString() === d.toDateString() ? L('امبارح', 'Yesterday') : +t - n.ct < 7 * 864e5 ? L('الأسبوع ده', 'This week') : L('أقدم', 'Older'); const h = day !== last ? (last = day) : null
        return <div key={n.id}>{h && <h6 className="day">{h}</h6>}<div className={cx('note', !n.read && 'new')} onClick={(e) => open(n, e)}>
          <span className="n-f">{n.by ? <Face id={n.by} s={34} tip={false} /> : <span className="tile round"><I size={17} /></span>}{n.by && <i className={'n-k k-' + n.kind}><I size={11} /></i>}</span>
          <div className="sp"><div className="row" style={{ gap: 6 }}><b className="ell">{noteText(n)}</b><small className="dim num" style={{ flex: 'none' }}>{ago(n.ct)}</small></div>{n.page && <div className="n-p"><PIcon icon={n.icon} s={15} /><span className="ell" dir="auto">{n.title || UNTITLED()}</span></div>}{noteBody(n) && <p className={cx('hug', n.kind === 'agent' && 'n-long')} dir="auto">{noteBody(n)}</p>}
            {n.kind === 'ask' && f !== 'arch' && <div className="row n-act" onClick={(e) => e.stopPropagation()}>{(['view', 'comment', 'edit'] as const).map((l) => <button key={l} className="btn sm" onClick={async () => { if (await tryIt(call('share.invite', { id: n.page, emails: [S.people.get(n.by)?.email], level: l }))) set([n.id], { arch: true }) }}>{levelName(l)}</button>)}</div>}</div>
          <span className="n-b" onClick={(e) => e.stopPropagation()}><Ib tip={n.read ? L('علّمه مش مقروء', 'Mark as unread') : L('علّمه مقروء', 'Mark as read')} onClick={() => set([n.id], { read: !n.read })}>{n.read ? <Mail size={16} /> : <MailOpen size={16} />}</Ib><Ib tip={f === 'arch' ? L('رجّعه', 'Move back') : L('أرشف', 'Archive')} onClick={() => set([n.id], { arch: f !== 'arch' })}><Archive size={16} /></Ib></span>
        </div></div> })}
    {more && <button className="btn wide" onClick={() => load(list![list!.length - 1].ct)}>{L('هات الأقدم', 'Show older')}</button>}
  </div>
}
