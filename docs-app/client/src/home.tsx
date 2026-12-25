// The first screen: where people left off, what is due, quick ways to start something, and whatever else each person put there.
import { Fragment, lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { CalendarClock, CalendarDays, CalendarSync, ListChecks, RotateCcw, Search, SlidersHorizontal, Star, Trash2, X } from 'lucide-react'
import { linesOf, type HomePart } from '../../shared/custom.ts'
import { clock, DAY, dayName, fmtDate, fmtDay, hijri, startOfDay, parseWall, wallDay } from '../../shared/dates.ts'
import { aiOn } from './aistore.ts'
import { call } from './api.ts'
import { homeNow } from './custom.ts'
import { ago, L, lang } from './i18n.ts'
import { bump, env, isGuest, nameOf, oops, refOf, S, tryIt, UNTITLED, useT, putPage, toast } from './store.ts'
import { ask, cx, Ib, Loading, PIcon, Tag, pop } from './ui.tsx'
import { go, openPage } from './route.ts'
import { newPage } from './actions.tsx'
import { coverStyle, PagePick, PeoplePick } from './pickers.tsx'
import { QUICKS } from './quicks.ts'
import { openSearch } from './search.tsx'

/** The pages, buttons and lists that can stand on the first page. Each person chooses which, in what order and how wide. */
const Pin = lazy(() => import('./pins.tsx').then((m) => ({ default: m.Pin })))
const plate = { ws: '', rows: null as any[] | null }
function Quick({ keys }: { keys: string[] }) {
  useT('refs')
  const run: Record<string, () => void> = { page: () => newPage(), db: () => newPage({}, { kind: 'db' }), tpl: () => go('/templates'), import: () => go('/import'), ask: () => go('/ai'), web: () => { import('./clipper.tsx').then((m) => m.clipWin()).catch(oops) }, find: () => openSearch() }
  const own = async (id: string) => { const p = await tryIt(call('tpl.use', { page: id, to: { ws: S.ws.id } })); if (p) { putPage(p); openPage(p.id) } }
  // Up to five stand on one line; more than that make two lines that are as even as they can be.
  const n = keys.length, cols = n === 1 || n > 6 ? 4 : n === 6 ? 3 : n
  return <div className="quick" style={{ '--n': cols } as any}>{keys.map((k) => {
    if (k.startsWith('t:')) { const id = k.slice(2), p = refOf(id); return p?.none ? null : <button key={k} onClick={() => own(id)}><PIcon icon={p?.icon} kind={p?.kind} s={19} /><span className="ell" dir="auto">{p?.title || UNTITLED()}</span></button> }
    const [I, ar, en] = QUICKS[k]
    return <button key={k} onClick={run[k]}><I /><span>{L(ar, en)}</span></button>
  })}</div>
}
const Recent = () => <section className="h-rec"><h2>{L('آخر حاجات فتحتها', 'Recently opened')}</h2>
  {S.recents.length ? <div className="recs">{S.recents.slice(0, 8).map((r) => <button key={r.id} className="rec" onClick={(ev) => openPage(r.id, ev)} onAuxClick={(ev) => openPage(r.id, ev)}><span className="rec-c" style={r.cover ? coverStyle(r.cover) : r.img ? { backgroundImage: `url("${r.img}")`, backgroundPosition: 'center' } : undefined} /><span className="rec-i"><PIcon icon={r.icon} kind={r.kind} s={26} /></span><b className="hug" dir="auto">{r.title || UNTITLED()}</b><small className="dim">{ago(r.at)}</small></button>)}</div> : <p className="mut">{L('أول ما تفتح صفحات هتلاقيها هنا.', 'Pages you open will show up here.')}</p>}</section>
function Mine() {
  const ws = S.ws.id, [mine, setMine] = useState<any[] | null>(plate.ws === ws ? plate.rows : null), e = env()
  useEffect(() => { call('home.mine', { ws }).then((l) => { Object.assign(plate, { ws, rows: l }); setMine(l) }).catch(() => setMine([])) }, [ws])
  const late = (d?: string) => { const t = parseWall(d); return t != null && startOfDay(t) < startOfDay(e.now) }
  return <section><h2><ListChecks size={18} />{L('اللي عليك', 'On your plate')}{!!mine?.some((r) => r.due) && <Ib className="h-cal" tip={L('المواعيد في تقويمك', 'Dates in your calendar')} onClick={() => { import('./callink.tsx').then((m) => m.calWin()) }}><CalendarSync size={17} /></Ib>}</h2>
    {!mine ? <Loading /> : !mine.length ? <p className="mut">{L('مفيش حاجة باسمك دلوقتي في الجداول.', 'No rows are assigned to you right now.')}</p> : <div className="mine">{mine.map((r) => <button key={r.id} onClick={(ev) => openPage(r.id, ev)}><PIcon icon={r.icon} s={18} /><span className="sp ell" dir="auto">{r.title || UNTITLED()}</span>{r.status && <Tag c={r.status.color} dot>{r.status.name}</Tag>}{r.due && <small className={cx('num', late(r.due.e || r.due.s) ? 'late' : 'dim')}>{fmtDate(r.due, e.now, lang, { fmt: 'relative' })}</small>}<small className="dim ell db" dir="auto">{r.dbTitle}</small></button>)}</div>}
  </section>
}
const teams = () => S.spaces.filter((s) => s.role)
const Spaces = () => <section><h2><CalendarClock size={18} />{L('فرق العمل', 'Teamspaces')}</h2><div className="mine">{teams().slice(0, 8).map((s) => { const ids = S.kids.get('s:' + s.id) || []; return <div key={s.id} className="h-sp"><b className="hug" dir="auto">{s.name}</b>{ids.slice(0, 4).map((i) => { const p = S.pages.get(i); return p && <button key={i} onClick={(ev) => openPage(i, ev)}><PIcon icon={p.icon} kind={p.kind} s={16} /><span className="ell" dir="auto">{p.title || UNTITLED()}</span></button> })}{!ids.length && <small className="dim">{L('لسه فاضي', 'Nothing here yet')}</small>}</div> })}</div></section>
const Favs = () => <section><h2><Star size={18} />{L('المفضلة', 'Favourites')}</h2>
  {S.favs.length ? <div className="mine">{S.favs.slice(0, 12).map((i) => { const p = S.pages.get(i); return p && <button key={i} onClick={(ev) => openPage(i, ev)} onAuxClick={(ev) => openPage(i, ev)}><PIcon icon={p.icon} kind={p.kind} s={18} /><span className="sp ell" dir="auto">{p.title || UNTITLED()}</span></button> })}</div> : <p className="mut">{L('دوس على النجمة فوق أي صفحة وهتلاقيها هنا.', 'Press the star on any page and it shows here.')}</p>}</section>
/** Seven days from today, with what carries the person's name on each. */
function Week() {
  const ws = S.ws.id, e = env(), today = startOfDay(e.now), from = wallDay(today), [l, setL] = useState<any[] | null>(null)
  useEffect(() => { call('home.week', { ws, from }).then(setL).catch(() => setL([])) }, [ws, from])
  const days = Array.from({ length: 7 }, (_, i) => today + i * DAY)
  const on = (d: number) => (l || []).filter((r) => { const k = wallDay(d); return r.due.s.slice(0, 10) <= k && (r.due.e || r.due.s).slice(0, 10) >= k })
  return <section className="h-week"><h2><CalendarDays size={18} />{L('الأسبوع الجاي', 'The week ahead')}</h2>
    {!l ? <Loading /> : <div className="wa">{days.map((d, i) => { const r = on(d); return <div key={d} className={cx('wa-d', !i && 'is-now', !r.length && 'is-free')}><header><span>{i ? dayName(new Date(d).getUTCDay(), lang) : L('النهارده', 'Today')}</span><b className="num">{new Date(d).getUTCDate()}</b></header>
      {r.slice(0, 5).map((x) => <button key={x.id} className={cx('wa-r', 'c-' + (x.status?.color || 'default'), x.done && 'is-done')} title={x.dbTitle} onClick={(ev) => openPage(x.id, ev)} onAuxClick={(ev) => openPage(x.id, ev)}>{x.due.s.length > 10 && x.due.s.slice(0, 10) === wallDay(d) && <small className="num">{clock(parseWall(x.due.s)!, lang).replace(':00', '')}</small>}<span dir="auto">{x.title || UNTITLED()}</span></button>)}{r.length > 5 && <small className="dim">{L(`و${r.length - 5} كمان`, `${r.length - 5} more`)}</small>}</div> })}</div>}
    {l && !l.length && <p className="mut">{L('مفيش حاجة باسمك ليها ميعاد الأسبوع ده.', 'Nothing with your name has a date this week.')}</p>}</section>
}
const PARTS: Record<string, () => ReactNode> = { recent: () => <Recent />, mine: () => <Mine />, spaces: () => <Spaces />, favs: () => <Favs />, week: () => <Week /> }
/** Two halves on one line: a list of work needs more room than a list of names. */
const wide = (p: HomePart) => p.id === 'mine' || !!p.db || !!p.page

export function HomePage() {
  useT('recents'); useT('minute'); useT('tree'); useT('me')
  useEffect(() => { call('page.recents', { ws: S.ws.id }).then((l) => { S.recents = l; bump('recents') }).catch(() => {}) }, [S.ws.id])
  const e = env(), h = new Date(e.now).getUTCHours(), my = homeNow()
  const hi = h < 5 ? L('سهرة سعيدة', 'Good night') : h < 12 ? L('صباح الخير', 'Good morning') : h < 17 ? L('مساء الخير', 'Good afternoon') : L('مساء الخير', 'Good evening')
  const quick = isGuest() ? [] : my.quick.filter((k) => k !== 'ask' || aiOn())
  const parts = my.parts.filter((p) => !p.off && (p.id !== 'quick' || quick.length) && (p.id !== 'spaces' || teams().length))
  const draw = (p: HomePart) => <Fragment key={p.id}>{p.id === 'quick' ? <Quick keys={quick} /> : p.db || p.page ? <Suspense fallback={<section className="dw"><div className="db-wait" /></section>}><Pin p={p} /></Suspense> : PARTS[p.id]()}</Fragment>
  return <div className="plainpage home">
    {my.cover && <div className="h-cover" style={coverStyle(my.cover)} />}
    <header className="row h-top"><div className="sp"><h1>{hi}{L('، ', ', ')}<span dir="auto">{S.me.name.split(' ')[0]}</span></h1><p className="mut">{dayName(new Date(e.now).getUTCDay(), lang)} {fmtDay(e.now, e.now, lang, { fmt: 'full' })} · {hijri(e.now, lang)}</p></div>
      <button className="btn sm ghost" aria-label={L('خصّص', 'Customize')} onClick={(ev) => { const el = ev.currentTarget; import('./arrange.tsx').then((m) => m.homePop(el)).catch(oops) }}><SlidersHorizontal size={15} /><span>{L('خصّص', 'Customize')}</span></button></header>
    {linesOf(parts).map((l) => (l.length === 2 ? <div key={l[0].id + l[1].id} className={cx('h-two', wide(l[0]) !== wide(l[1]) && (wide(l[0]) ? 'is-a' : 'is-b'))}>{l.map(draw)}</div> : draw(l[0])))}
    {!parts.length && <p className="mut">{L('شلت كل حاجة من هنا. دوس "خصّص" عشان ترجع اللي تحبه.', 'Everything here is put away. Press Customize to bring back what you like.')}</p>}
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
