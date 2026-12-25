// The first screen: where people left off, what is due, and quick ways to start something.
import { useEffect, useState } from 'react'
import { CalendarClock, CalendarSync, Download, FileText, LayoutTemplate, ListChecks, RotateCcw, Search, Table2, Trash2, X } from 'lucide-react'
import { call } from './api.ts'
import { ago, L, lang } from './i18n.ts'
import { env, isGuest, nameOf, oops, S, tryIt, UNTITLED, useT, putPage, toast } from './store.ts'
import { ask, cx, Ib, Loading, PIcon, Tag, pop } from './ui.tsx'
import { go, openPage } from './route.ts'
import { newPage } from './actions.tsx'
import { coverStyle, PagePick, PeoplePick } from './pickers.tsx'
import { dayName, fmtDate, fmtDay, hijri, startOfDay, parseWall } from '../../shared/dates.ts'

export function HomePage() {
  useT('recents'); useT('minute'); useT('tree')
  const [mine, setMine] = useState<any[] | null>(null)
  useEffect(() => { call('page.recents', { ws: S.ws.id }).then((l) => { S.recents = l; setN((x) => x + 1) }).catch(() => {}); call('home.mine', { ws: S.ws.id }).then(setMine).catch(() => setMine([])) }, [S.ws.id])
  const [, setN] = useState(0)
  const e = env(), teams = S.spaces.filter((s) => s.role)
  const h = new Date(e.now).getUTCHours()
  const hi = h < 5 ? L('سهرة سعيدة', 'Good night') : h < 12 ? L('صباح الخير', 'Good morning') : h < 17 ? L('مساء الخير', 'Good afternoon') : L('مساء الخير', 'Good evening')
  const late = (d?: string) => { const t = parseWall(d); return t != null && startOfDay(t) < startOfDay(e.now) }
  const quick: [any, string, () => void][] = [[<FileText />, L('صفحة فاضية', 'Blank page'), () => newPage()], [<Table2 />, L('جدول', 'Database'), () => newPage({}, { kind: 'db' })], [<LayoutTemplate />, L('من قالب', 'From a template'), () => go('/templates')], [<Download />, L('استيراد من Notion', 'Import from Notion'), () => go('/import')]]
  return <div className="plainpage home">
    <header><h1>{hi}{L('، ', ', ')}<span dir="auto">{S.me.name.split(' ')[0]}</span></h1><p className="mut">{dayName(new Date(e.now).getUTCDay(), lang)} {fmtDay(e.now, e.now, lang, { fmt: 'full' })} · {hijri(e.now, lang)}</p></header>
    {!isGuest() && <div className="quick">{quick.map(([i, t, f]) => <button key={t} onClick={f}>{i}<span>{t}</span></button>)}</div>}
    <h2>{L('آخر حاجات فتحتها', 'Recently opened')}</h2>
    {S.recents.length ? <div className="recs">{S.recents.slice(0, 8).map((r) => <button key={r.id} className="rec" onClick={(ev) => openPage(r.id, ev)} onAuxClick={(ev) => openPage(r.id, ev)}><span className="rec-c" style={r.cover ? coverStyle(r.cover) : r.img ? { backgroundImage: `url("${r.img}")`, backgroundPosition: 'center' } : undefined} /><span className="rec-i"><PIcon icon={r.icon} kind={r.kind} s={26} /></span><b className="hug" dir="auto">{r.title || UNTITLED()}</b><small className="dim">{ago(r.at)}</small></button>)}</div> : <p className="mut">{L('أول ما تفتح صفحات هتلاقيها هنا.', 'Pages you open will show up here.')}</p>}
    <div className="h-two"><section><h2><ListChecks size={18} />{L('اللي عليك', 'On your plate')}{!!mine?.some((r) => r.due) && <Ib className="h-cal" tip={L('المواعيد في تقويمك', 'Dates in your calendar')} onClick={() => { import('./callink.tsx').then((m) => m.calWin()) }}><CalendarSync size={17} /></Ib>}</h2>
      {!mine ? <Loading /> : !mine.length ? <p className="mut">{L('مفيش حاجة باسمك دلوقتي في الجداول.', 'No rows are assigned to you right now.')}</p> : <div className="mine">{mine.map((r) => <button key={r.id} onClick={(ev) => openPage(r.id, ev)}><PIcon icon={r.icon} s={18} /><span className="sp ell" dir="auto">{r.title || UNTITLED()}</span>{r.status && <Tag c={r.status.color} dot>{r.status.name}</Tag>}{r.due && <small className={cx('num', late(r.due.e || r.due.s) ? 'late' : 'dim')}>{fmtDate(r.due, e.now, lang, { fmt: 'relative' })}</small>}<small className="dim ell db" dir="auto">{r.dbTitle}</small></button>)}</div>}
    </section>{!!teams.length && <section><h2><CalendarClock size={18} />{L('فرق العمل', 'Teamspaces')}</h2><div className="mine">{teams.slice(0, 8).map((s) => { const ids = S.kids.get('s:' + s.id) || []; return <div key={s.id} className="h-sp"><b className="hug" dir="auto">{s.name}</b>{ids.slice(0, 4).map((i) => { const p = S.pages.get(i); return p && <button key={i} onClick={(ev) => openPage(i, ev)}><PIcon icon={p.icon} kind={p.kind} s={16} /><span className="ell" dir="auto">{p.title || UNTITLED()}</span></button> })}{!ids.length && <small className="dim">{L('لسه فاضي', 'Nothing here yet')}</small>}</div> })}</div></section>}</div>
  </div>
}

export function TrashPage() {
  const [q, setQ] = useState(''), [by, setBy] = useState<string[]>([]), [inn, setIn] = useState<any>(null), [l, setL] = useState<any[] | null>(null)
  const load = () => call('trash.list', { ws: S.ws.id, q, by: by[0], in: inn?.id }).then(setL).catch(oops)
  useEffect(() => { const t = setTimeout(load, q ? 150 : 0); return () => clearTimeout(t) }, [q, by, inn])
  const back = async (id: string) => { const r = await tryIt(call('page.restore', { ids: [id] })); if (r) { r.forEach(putPage); toast(L('رجعت مكانها', 'Restored'), { act: { label: L('افتحها', 'Open'), f: () => openPage(id) } }); load() } }
  const kill = async (ids: string[]) => { if (await ask({ title: ids.length > 1 ? L(`تمسح ${ids.length} صفحات للأبد؟`, `Delete ${ids.length} pages for good?`) : L('تمسح الصفحة دي للأبد؟', 'Delete this page for good?'), text: L('مش هينفع ترجع بعد كده، ولا أي حاجة جواها.', 'It cannot be brought back, nor anything inside it.'), yes: L('امسح للأبد', 'Delete for good'), danger: true })) { await tryIt(call('page.purge', { ids })); load() } }
  return <div className="plainpage narrow"><header className="row"><h1 className="sp">{L('المهملات', 'Trash')}</h1>{!!l?.length && <button className="btn sm red" onClick={() => kill(l.map((x) => x.id))}>{L('فضّي المهملات', 'Empty trash')}</button>}</header>
    <div className="row wrap"><div className="msearch" style={{ maxWidth: 340, margin: 0 }}><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('ابحث في المهملات', 'Search trash')} /></div>
      <button className={cx('chip', by.length && 'on')} onClick={(e) => pop(e.currentTarget, (c) => <PeoplePick one value={by} set={setBy} close={c} />, { w: 280 })}>{by.length ? nameOf(by[0]) : L('مين مسحها', 'Deleted by')}{!!by.length && <span className="x" onClick={(e) => { e.stopPropagation(); setBy([]) }}><X size={13} /></span>}</button>
      <button className={cx('chip', inn && 'on')} onClick={(e) => pop(e.currentTarget, (c) => <PagePick close={c} pick={setIn} />, { w: 300 })}>{inn ? inn.title || UNTITLED() : L('كانت جوه', 'Was in')}{inn && <span className="x" onClick={(e) => { e.stopPropagation(); setIn(null) }}><X size={13} /></span>}</button></div>
    {!l ? <Loading /> : !l.length ? <div className="empty"><Trash2 size={34} strokeWidth={1.5} /><h3>{L('المهملات فاضية', 'Trash is empty')}</h3><p>{L('الصفحات اللي تتمسح بتفضل هنا لحد ما ترجعها أو تمسحها للأبد.', 'Deleted pages stay here until you restore them or delete them for good.')}</p></div>
      : <div className="tlist">{l.map((p) => <div key={p.id} className="tl" onClick={(e) => openPage(p.id, e)}><PIcon icon={p.icon} kind={p.kind} s={20} /><div className="sp"><b className="ell" dir="auto">{p.title || UNTITLED()}</b><small className="dim ell" dir="auto">{[p.crumbs.map((x: string) => x || UNTITLED()).join(' / '), p.tby && nameOf(p.tby), ago(p.at)].filter(Boolean).join(' · ')}</small></div><span className="row" style={{ gap: 2 }} onClick={(e) => e.stopPropagation()}><Ib tip={L('رجّعها', 'Restore')} onClick={() => back(p.id)}><RotateCcw size={16} /></Ib><Ib tip={L('امسح للأبد', 'Delete for good')} onClick={() => kill([p.id])}><Trash2 size={16} /></Ib></span></div>)}</div>}
  </div>
}
