// Arranging one's own side list and first page: lines that are dragged into order, shown or put away, and tables or pages added to them.
import { useEffect, useState, type ReactNode } from 'react'
import { CalendarDays, Check, Clock, Columns2, Download, Eye, EyeOff, FileText, GripVertical, Image as ImageIcon, LayoutTemplate, ListChecks, Lock, MousePointerClick, RotateCcw, Share2, SlidersHorizontal, Sparkles, Square, Star, Table2, Trash2, UserRoundCheck, Users, X } from 'lucide-react'
import { MOST_PINS, pinOf, sideSet, homeSet, WIDE, type HomePart, type HomeSet, type Part, type SideSet } from '../../shared/custom.ts'
import type { View } from '../../shared/types.ts'
import { call } from './api.ts'
import { homeNow, saveHome, saveSide, sideNow } from './custom.ts'
import { dragLine, moved, ViewIcon, viewName } from './db/settings.tsx'
import { L } from './i18n.ts'
import { QUICKS } from './quicks.ts'
import { CoverPick, PagePick } from './pickers.tsx'
import { wsSet } from './settings.tsx'
import { isAdmin, isGuest, loadDb, refOf, S, toast, tryIt, UNTITLED, useT } from './store.ts'
import { cx, Ib, Loading, pop, PIcon, type Anchor } from './ui.tsx'

export const sidePop = (a: Anchor) => pop(a, () => <SideBox />, { w: 330, id: 'arrange' })
export const homePop = (a: Anchor) => pop(a, () => <HomeBox />, { w: 372, side: 'bottom-end', id: 'arrange' })

/** One line: a grip that also listens to the arrow keys, what it is, and an eye. */
function Line({ p, all, put, icon, text, sub, children, fixed }: { p: Part; all: Part[]; put: (l: any[]) => void; icon: ReactNode; text: string; sub?: string; children?: ReactNode; fixed?: boolean }) {
  const order = (ids: string[]) => put(ids.map((i) => all.find((q) => q.id === i)!)), ids = all.map((q) => q.id), i = ids.indexOf(p.id)
  const step = (n: number) => { const to = ids[i + n]; if (to) order(moved(ids, p.id, to, n > 0)) }
  return <div className={cx('mi arr', p.off && 'is-off')} data-k={p.id}>
    <button className="gr" aria-label={L('حرّك', 'Move')} onPointerDown={(e) => dragLine(e, '.arr', (f, t, a) => order(moved(ids, f, t, a)))} onKeyDown={(e) => { const n = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0; if (n) { e.preventDefault(); step(n) } }}><GripVertical size={14} /></button>
    <span className="mic">{icon}</span><span className="mtx"><span dir="auto">{text}</span>{sub && <small dir="auto">{sub}</small>}</span>{children}
    {!fixed && <Ib className="s" tip={p.off ? L('اظهره', 'Show') : L('اخفيه', 'Hide')} onClick={() => put(all.map((q) => (q === p ? { ...q, off: p.off ? undefined : true } : q)))}>{p.off ? <EyeOff size={16} /> : <Eye size={16} />}</Ib>}
  </div>
}
/** Under each list: going back to how it was, and for admins, giving this order to everyone who has none of their own. */
function Foot({ own, back, k, value }: { own: boolean; back: () => void; k: 'home' | 'side'; value: HomeSet | SideSet }) {
  const f = S.ws.settings.first || {}, give = async (v: HomeSet | SideSet | undefined, text: string) => { if (await wsSet({ settings: { first: { ...f, [k]: v } } })) toast(text) }
  return <><div className="msep" />
    {own && <button className="mi" onClick={back}><span className="mic"><RotateCcw /></span><span className="mtx"><span>{f[k] ? L('رجّع ترتيب الشركة', 'Back to the company’s order') : L('رجّع الترتيب الأصلي', 'Back to the usual order')}</span></span></button>}
    {isAdmin() && <button className="mi tall" onClick={() => give(value, L('أي حد ماغيّرش ترتيبه بنفسه هيشوف الترتيب ده.', 'Everyone who has not arranged their own now sees this one.'))}><span className="mic"><UserRoundCheck /></span><span className="mtx"><span>{L('خليه البداية لباقي الفريق', 'Make it the start for the team')}</span><small>{L('للي ماغيّرش ترتيبه بنفسه', 'For people who have not arranged their own')}</small></span></button>}
    {isAdmin() && f[k] && <button className="mi" onClick={() => give(undefined, L('رجعت البداية زي ما البرنامج جاي بيها.', 'The team starts with the usual order again.'))}><span className="mic"><X /></span><span className="mtx"><span>{L('شيل البداية دي', 'Remove the team’s start')}</span></span></button>}
  </>
}

/* ---------- the side list ---------- */
export const SEC: Record<string, [any, string, string]> = { fav: [Star, 'المفضلة', 'Favourites'], rec: [Clock, 'فتحتها قريب', 'Recent'], sp: [Users, 'فرق العمل', 'Teamspaces'], sh: [Share2, 'مشترك معايا', 'Shared'], me: [Lock, 'الخاص بيا', 'Private'] }
const LINK: Record<string, [any, string, string]> = { ai: [Sparkles, 'المساعد', 'Assistant'], templates: [LayoutTemplate, 'القوالب', 'Templates'], import: [Download, 'استيراد من Notion', 'Import from Notion'], trash: [Trash2, 'المهملات', 'Trash'] }
function SideBox() {
  useT('me')
  const s = sideNow(), guest = isGuest(), put = (secs: Part[]) => saveSide({ ...s, secs })
  const secs = s.secs.filter((p) => !guest || !['sp', 'me'].includes(p.id)), links = Object.keys(LINK).filter((k) => !guest || k === 'trash')
  return <div className="menu"><div className="mhead">{L('الأقسام: اسحب للترتيب', 'Sections: drag to reorder')}</div>
    <div className="mlist">{secs.map((p) => { const [I, ar, en] = SEC[p.id]; return <Line key={p.id} p={p} all={s.secs} put={put} icon={<I />} text={L(ar, en)} /> })}</div>
    <div className="mhead">{L('اللينكات', 'Links')}</div>
    {links.map((k) => { const [I, ar, en] = LINK[k], off = s.hide.includes(k); return <div key={k} className={cx('mi arr', off && 'is-off')}><span className="mic"><I /></span><span className="mtx"><span>{L(ar, en)}</span></span><Ib className="s" tip={off ? L('اظهره', 'Show') : L('اخفيه', 'Hide')} onClick={() => saveSide({ ...s, hide: off ? s.hide.filter((x) => x !== k) : [...s.hide, k] })}>{off ? <EyeOff size={16} /> : <Eye size={16} />}</Ib></div> })}
    <Foot own={!!S.me.prefs.side} back={() => saveSide(null)} k="side" value={sideSet(s)} /></div>
}

/* ---------- the first page ---------- */
export const PART: Record<string, [any, string, string]> = { quick: [MousePointerClick, 'زراير سريعة', 'Quick buttons'], recent: [Clock, 'آخر حاجات فتحتها', 'Recently opened'], mine: [ListChecks, 'اللي عليك', 'On your plate'], spaces: [Users, 'فرق العمل', 'Teamspaces'], week: [CalendarDays, 'الأسبوع الجاي', 'The week ahead'], favs: [Star, 'المفضلة', 'Favourites'] }
function HomeBox() {
  useT('me'); useT('refs'); useT('tree')
  const h = homeNow(), [step, setStep] = useState<'db' | 'page' | null>(null), [of, setOf] = useState<{ id: string; views: View[] } | null>(null)
  const put = (parts: HomePart[]) => saveHome({ ...h, parts }), pins = h.parts.filter((p) => p.db || p.page).length
  // What was just added shows at the top, right under the buttons, where it is seen at once.
  const add = (p: HomePart) => { const l = h.parts.filter((q) => q.id !== p.id), i = l[0]?.id === 'quick' && !l[0].off ? 1 : 0; put([...l.slice(0, i), p, ...l.slice(i)]); setStep(null); setOf(null) }
  const table = async (id: string) => {
    setOf({ id, views: [] })
    const ok = await tryIt(loadDb(id).then(() => true)), l = (ok && S.views.get(id)?.filter((v) => !v.dash && v.type !== 'form')) || []
    if (!l.length) { setOf(null); setStep(null) } else if (l.length === 1) add(pinOf({ db: id, view: l[0].id })); else setOf({ id, views: l })
  }
  if (of) return <div className="menu"><div className="mhead">{L('أنهي عرض منه؟', 'Which view of it?')}</div>{of.views.length ? of.views.map((v) => <button key={v.id} className="mi" onClick={() => add(pinOf({ db: of.id, view: v.id }))}><span className="mic"><ViewIcon v={v} s={17} /></span><span className="mtx"><span dir="auto">{viewName(v)}</span></span></button>) : <Loading />}</div>
  if (step) return <PagePick key={step} kind={step} close={() => {}} pick={(p) => (step === 'db' ? table(p.id) : add(pinOf({ page: p.id })))} place={step === 'db' ? L('ابحث عن جدول', 'Search databases') : L('ابحث عن صفحة', 'Search pages')} />
  const line = (p: HomePart) => {
    const half = !WIDE.includes(p.id) && !p.off && <Ib className="s a-half" tip={p.half ? L('خليه بعرض الصفحة', 'Make it full width') : L('خليه نص العرض', 'Make it half width')} onClick={() => put(h.parts.map((q) => (q === p ? { ...q, half: p.half ? undefined : true } : q)))}>{p.half ? <Columns2 size={16} /> : <Square size={15} />}</Ib>
    if (!p.db && !p.page) { const [I, ar, en] = PART[p.id]; return <Line key={p.id} p={p} all={h.parts} put={put} icon={<I />} text={L(ar, en)}>{p.id === 'quick' && !p.off && <Ib className="s" tip={L('اختار الزراير', 'Choose buttons')} onClick={(e: any) => { const el = e.currentTarget; pop(el, () => <QuickBox />, { w: 270, side: 'left-start' }) }}><SlidersHorizontal size={15} /></Ib>}{half}</Line> }
    const q = refOf(p.db || p.page!), v = p.view ? S.views.get(p.db!)?.find((x) => x.id === p.view) : undefined
    return <Line key={p.id} p={p} all={h.parts} put={put} fixed icon={<PIcon icon={q?.icon} kind={p.db ? 'db' : 'page'} s={17} />} text={q?.none ? L('مش متاحة ليك', 'Not available to you') : q?.title || UNTITLED()} sub={v ? viewName(v) : undefined}>{half}<Ib className="s" tip={L('شيله', 'Remove')} onClick={() => put(h.parts.filter((x) => x !== p))}><X size={16} /></Ib></Line>
  }
  const full = pins >= MOST_PINS, more = (k: 'db' | 'page', icon: ReactNode, t: string) => <button className={cx('mi', full && 'off')} disabled={full} onClick={() => setStep(k)}><span className="mic">{icon}</span><span className="mtx"><span>{t}</span></span></button>
  return <div className="menu"><div className="mhead">{L('اسحب للترتيب', 'Drag to reorder')}</div>
    <div className="mlist">{h.parts.filter((p) => !isGuest() || p.id !== 'quick').map(line)}</div><div className="msep" />
    {more('db', <Table2 />, L('حط جدول هنا', 'Put a table here'))}{more('page', <FileText />, L('حط صفحة هنا', 'Put a page here'))}
    {full && <p className="mhead">{L(`${MOST_PINS} جداول وصفحات هو الأقصى.`, `${MOST_PINS} tables and pages is the most.`)}</p>}
    <button className="mi" onClick={(e) => { const el = e.currentTarget; pop(el, (c) => <CoverPick set={(cover) => saveHome({ ...homeNow(), cover })} close={c} />, { w: 440 }) }}><span className="mic"><ImageIcon /></span><span className="mtx"><span>{h.cover ? L('غيّر الصورة اللي فوق', 'Change the picture on top') : L('صورة فوق', 'A picture on top')}</span></span></button>
    <Foot own={!!S.me.prefs.homes?.[S.ws.id]} back={() => saveHome(null)} k="home" value={homeSet(h)} /></div>
}
/** Which buttons stand on the first page: ours, and the team's own templates. */
function QuickBox() {
  useT('me')
  const [team, setTeam] = useState<any[] | null>(null), h = homeNow(), all = Object.keys(QUICKS)
  useEffect(() => { call('tpl.list', { ws: S.ws.id }).then((r) => setTeam(r.team)).catch(() => {}) }, [])
  const flip = (k: string) => { const on = h.quick.includes(k), l = on ? h.quick.filter((x) => x !== k) : [...h.quick, k]; saveHome({ ...h, quick: [...all.filter((x) => l.includes(x)), ...l.filter((x) => !all.includes(x))] }) }
  const line = (k: string, icon: ReactNode, text: string) => <button key={k} className="mi" role="menuitemcheckbox" aria-checked={h.quick.includes(k)} disabled={!h.quick.includes(k) && h.quick.length >= 8} onClick={() => flip(k)}><span className="mic">{icon}</span><span className="mtx"><span dir="auto">{text}</span></span>{h.quick.includes(k) && <span className="marr"><Check size={16} /></span>}</button>
  return <div className="menu">{all.filter((k) => k !== 'ask' || S.ws.settings.aiOn).map((k) => { const [I, ar, en] = QUICKS[k]; return line(k, <I />, L(ar, en)) })}
    {!!team?.length && <><div className="mhead">{L('قوالب الفريق', 'Team templates')}</div>{team.map((t) => line('t:' + t.id, <PIcon icon={t.icon} kind={t.kind} s={17} />, t.title || UNTITLED()))}</>}</div>
}
