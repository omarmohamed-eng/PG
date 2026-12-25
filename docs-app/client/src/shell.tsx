// The frame around every screen: the side list of pages, the open tabs, and the switch between looks.
import { useEffect, useRef, type PointerEvent as PE } from 'react'
import { ArrowLeft, ArrowRight, Bot, ChevronDown, ChevronRight, ChevronsUpDown, Download, Home, Inbox, Keyboard, Languages, LayoutTemplate, LogOut, Moon, MoreHorizontal, PanelRight, Plus, Search, Settings, Sparkles, SquarePen, Sun, Table2, Trash2, UserPlus, Users, X, Lock, Building2, Compass } from 'lucide-react'
import { atLeast } from '../../shared/types.ts'
import { bump, isAdmin, isGuest, loadKids, local, person, S, setLocal, UNTITLED, useT, refOf, tryIt, type SpaceOut } from './store.ts'
import { aiOn, talks } from './aistore.ts'
import { keysWin } from './keys.tsx'
import { L, lang, setLang, rtl } from './i18n.ts'
import { closeOthers, closeTab, go, moveTab, openPage, parse, pickTab, R, useRoute, type Tab } from './route.ts'
import { ctx, cx, drag, Face, Ib, menu, people, PIcon, Seg, touch, type Item } from './ui.tsx'
import { look, isDark, setLook, type Look } from './look.ts'
import { call, post } from './api.ts'
import { mayEdit, mayFull, moveTo, newPage, pageItems, quickNew, spaceIcon } from './actions.tsx'
import { openSearch } from './search.tsx'
import { openSettings } from './settings.tsx'
import { spaceMenu, newSpace } from './spaces.tsx'

export const side = { open: local('side', innerWidth > 900), set(v: boolean) { side.open = v; if (innerWidth > 900) setLocal('side', v); bump('side') } }
const opened = new Set<string>(local<string[]>('tree', []))
export const unfold = (id: string, on: boolean) => { if (on) opened.add(id); else opened.delete(id); setLocal('tree', [...opened].slice(-800)); bump('tree') }

/* ---------- moving pages by dragging them ---------- */
const line = { el: null as HTMLDivElement | null, on: null as Element | null }
function mark(r: DOMRect | null, inside?: Element | null) {
  line.on?.classList.remove('into'); line.on = null
  if (!line.el) { line.el = document.createElement('div'); line.el.className = 'dropline'; document.body.append(line.el) }
  if (inside) { inside.classList.add('into'); line.on = inside; line.el.style.display = 'none' } else if (r) Object.assign(line.el.style, { display: 'block', left: r.x + 'px', top: r.y + 'px', width: r.width + 'px', height: '3px' }); else line.el.style.display = 'none'
}
export function ghost(text: string) { const g = document.createElement('div'); g.className = 'sghost'; g.textContent = text; document.body.append(g); return { at: (e: PointerEvent) => { g.style.transform = `translate(${e.clientX + (rtl() ? -g.offsetWidth - 12 : 12)}px,${e.clientY + 10}px)` }, end: () => g.remove() } }
/** Lets other parts of the screen take a page dragged from the side list (the page body does). */
export const pageDrop: { over: ((ev: PointerEvent, id: string) => boolean) | null; drop: ((ev: PointerEvent, id: string) => void) | null; off: (() => void) | null } = { over: null, drop: null, off: null }
function dragLeaf(e: PE, id: string, fav: boolean) {
  if (e.button) return
  const p = S.pages.get(id)
  if (!p || (!fav && !mayFull(p))) return
  let to: null | (() => void) = null
  let g: ReturnType<typeof ghost> | null = null
  let body = false
  drag(e, (_x, _y, ev) => {
    g ||= ghost(p.title || UNTITLED()); g.at(ev)
    const el = document.elementFromPoint(ev.clientX, ev.clientY)
    const leaf = el?.closest('[data-leaf]') as HTMLElement | null
    const root = el?.closest('[data-root]') as HTMLElement | null
    to = null
    body = !leaf && !root && !!pageDrop.over?.(ev, id)
    if (!body) pageDrop.off?.()
    if (body) { mark(null); return }
    if (leaf && leaf.dataset.leaf !== id && (leaf.dataset.fav === '1') === fav) {
      const t = S.pages.get(leaf.dataset.leaf!)!
      const r = leaf.getBoundingClientRect(), y = (ev.clientY - r.y) / r.height
      const nest = !fav && t.kind === 'page' && y > 0.28 && y < 0.72 && mayEdit(t) && t.id !== p.parent
      if (nest) { mark(null, leaf); to = () => { moveTo(id, { parent: t.id }); unfold(t.id, true) } } else {
        const after = y > 0.5
        mark(new DOMRect(r.x + 8, (after ? r.bottom : r.y) - 1, r.width - 16, 3))
        const near = after ? { after: t.id } : { before: t.id }
        to = fav ? () => { tryIt(call('page.fav', { id, ...near }).then((l) => { S.favs = l.map((x: any) => x.id); bump('tree') })) } : () => { moveTo(id, t.parent ? { parent: t.parent, ...near } : t.space ? { space: t.space, ...near } : near) }
      }
    } else if (root && !fav) { mark(null, root); const k = root.dataset.root!; to = () => { moveTo(id, k === 'me' ? {} : { space: k }) } } else mark(null)
  }, (ok, ev) => { mark(null); g?.end(); pageDrop.off?.(); if (!ok || !ev) return; if (body) pageDrop.drop?.(ev, id); else to?.() }, 5)
}

/** Brings the open page's line into sight, unless it already shows somewhere in the list. The branches above it may still be coming in, so this is asked again for a moment. */
let since = 0
const hands = () => { since = 0 }
function inSight(now?: boolean) {
  if (now) since = Date.now()
  if (Date.now() - since > 3000) return
  const l = [...document.querySelectorAll<HTMLElement>('.s-scroll .leaf.on')], b = l[0]?.closest('.s-scroll')!.getBoundingClientRect()
  if (b?.height && !l.some((e) => { const r = e.getBoundingClientRect(); return r.top >= b.top && r.bottom <= b.bottom })) l[0].scrollIntoView({ block: 'nearest' })
}
function Leaf({ id, depth, fav }: { id: string; depth: number; fav?: boolean }) {
  useT('page:' + id)
  const r = useRoute()
  const p = S.pages.get(id)
  if (!p) return null
  const key = (fav ? 'f:' : '') + id
  const open = opened.has(key)
  const cur = r.name === 'page' && r.id === id
  useEffect(() => { if (cur) inSight(true) }, [cur])
  const db = p.kind === 'db'
  const more = (e: any) => { const el = e.currentTarget.closest('.leaf'); menu(e.currentTarget, pageItems(id, el), { w: 230 }) }
  return <>
    <div className={cx('leaf', cur && 'on')} data-leaf={id} data-fav={fav ? 1 : 0} style={{ paddingInlineStart: 8 + depth * 18 }} role="treeitem" aria-selected={cur}
      onPointerDown={(e) => dragLeaf(e, id, !!fav)} onClick={(e) => { openPage(id, e); if (innerWidth <= 900) side.set(false) }} onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); openPage(id, e) } }} onContextMenu={(e) => ctx(e, pageItems(id, e.currentTarget), { w: 230 })}>
      <button className={cx('tw', !p.kids && !db && 'none')} tabIndex={-1} aria-label={open ? L('اقفل', 'Close') : L('افتح', 'Open')} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); unfold(key, !open) }}><span className="tw-i"><PIcon icon={p.icon} kind={p.kind} s={18} empty={!p.kids} /></span><span className={cx('tw-a', open && 'open')}>{rtl() && !open ? <ChevronRight size={15} style={{ transform: 'scaleX(-1)' }} /> : <ChevronRight size={15} />}</span></button>
      <span className="ell sp" dir="auto">{p.title || UNTITLED()}</span>
      <span className="leaf-b" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}><Ib className="s" tip={L('خيارات', 'Options')} onClick={more}><MoreHorizontal size={15} /></Ib>{mayEdit(p) && <Ib className="s" tip={db ? L('صفحة جديدة في الجدول', 'New page in database') : L('صفحة جواها', 'Add a page inside')} onClick={() => { if (db) tryIt(call('row.add', { db: id, props: {} }).then((x: any) => openPage((x.row || x).id))); else { unfold(key, true); newPage({ parent: id }) } }}><Plus size={15} /></Ib>}</span>
    </div>
    {open && (db ? <DbViews id={id} depth={depth + 1} /> : <Branch k={id} depth={depth + 1} fav={fav} />)}
  </>
}
function DbViews({ id, depth }: { id: string; depth: number }) {
  useT('views:' + id)
  const vs = S.views.get(id)
  useEffect(() => { if (!vs) import('./store.ts').then((m) => m.loadDb(id)).catch(() => {}) }, [id])
  const r = useRoute()
  if (!vs) return <div className="leaf none" style={{ paddingInlineStart: 34 + depth * 18 }}>…</div>
  return <>{vs.filter((v) => !v.dash).map((v) => <div key={v.id} className={cx('leaf', r.name === 'page' && r.id === id && r.view === v.id && 'on')} style={{ paddingInlineStart: 14 + depth * 18 }} onClick={(e) => openPage(id, e, { view: v.id })}><Table2 size={14} className="dim" /><span className="ell sp" dir="auto">{v.name}</span></div>)}</>
}
function Branch({ k, depth, fav }: { k: string; depth: number; fav?: boolean }) {
  useT('tree')
  const ids = S.kids.get(k)
  useEffect(() => { if (!ids) loadKids(k).catch(() => {}); else inSight() }, [k, !ids])
  if (!ids) return null
  const list = ids.filter((i) => S.pages.has(i))
  if (!list.length) return <div className="leaf none" style={{ paddingInlineStart: 16 + depth * 18 }}>{L('مفيش صفحات جواها', 'No pages inside')}</div>
  return <>{list.map((i) => <Leaf key={i} id={i} depth={depth} fav={fav} />)}</>
}
function Section({ k, title, right, children }: { k: string; title: string; right?: any; children: any }) {
  const key = 'sec:' + k
  useT('tree')
  const shut = opened.has(key)
  return <section className="s-sec"><div className="s-head"><button onClick={() => unfold(key, !shut)}>{title}{shut && <ChevronDown size={13} />}</button><span className="leaf-b">{right}</span></div>{!shut && children}</section>
}
function Space({ s }: { s: SpaceOut }) {
  useT('tree')
  const key = 'sp:' + s.id
  const shut = opened.has(key)
  const ids = S.kids.get('s:' + s.id) || []
  return <>
    <div className="leaf space" data-root={s.id} onClick={() => unfold(key, !shut)} onContextMenu={(e) => ctx(e, spaceMenu(s), { w: 250 })}>
      {spaceIcon(s)}<span className="ell sp" dir="auto">{s.name}</span>{s.kind !== 'open' && <Lock size={12} className="dim" />}
      <span className="leaf-b" onClick={(e) => e.stopPropagation()}><Ib className="s" tip={L('خيارات الفريق', 'Teamspace options')} onClick={(e: any) => menu(e.currentTarget, spaceMenu(s), { w: 250 })}><MoreHorizontal size={15} /></Ib>{atLeast(s.level, 'content') && <Ib className="s" tip={L('صفحة جديدة', 'New page')} onClick={() => { unfold(key, false); newPage({ space: s.id }) }}><Plus size={15} /></Ib>}</span>
    </div>
    {!shut && (ids.length ? ids.map((i) => <Leaf key={i} id={i} depth={1} />) : atLeast(s.level, 'content') ? <button className="leaf none" style={{ paddingInlineStart: 34 }} onClick={() => newPage({ space: s.id })}><Plus size={14} />{L('أول صفحة للفريق', 'First page for the team')}</button> : null)}
  </>
}

const NavI = ({ icon, text, on, f, badge, kid }: { icon: any; text: string; on?: boolean; f: () => void; badge?: number; kid?: any }) => <button className={cx('s-nav', on && 'on')} onClick={() => { f(); if (innerWidth <= 900) side.set(false) }}>{icon}<span className="ell sp">{text}</span>{!!badge && <span className="badge num">{badge > 99 ? '99+' : badge}</span>}{kid}</button>
/** Shows from anywhere that an answer is being written, or waits for a yes. */
function AiDot() { useT('ais'); const l = [...talks.values()].map((t) => t.chat); return l.some((c) => c.live && c.ask) ? <span className="s-dot is-ask" /> : l.some((c) => c.live) ? <span className="s-dot" /> : null }
export function Side() {
  useT('tree'); useT('team'); useT('me'); useT('inbox'); useT('side')
  const r = useRoute()
  if (!S.ws) return null
  const mine = S.spaces.filter((s) => s.role)
  const shared = (S.kids.get('shared') || []).filter((i) => S.pages.has(i) && !S.pages.get(i)!.trashed)
  const privs = (S.kids.get('me') || []).filter((i) => S.pages.has(i))
  return <>
    {side.open && <div className="s-veil" onClick={() => side.set(false)} />}
    <aside className={cx('side', side.open && 'open')}>
      <div className="s-top">
        <button className="brand" onClick={(e) => menu(e.currentTarget, wsItems(), { w: 290 })}><span className="logo"><img src="/logo.png" alt="DigiTell" /></span><b>Docs</b><ChevronsUpDown size={14} className="dim" /></button>
        <span className="sp" />{!isGuest() && <Ib tip={L('صفحة جديدة', 'New page') + '|Alt+N'} onClick={quickNew}><SquarePen size={17} /></Ib>}<Ib tip={L('اخفي القايمة', 'Hide sidebar') + '|Mod+\\'} onClick={() => side.set(false)}><PanelRight size={17} className="flip" /></Ib>
      </div>
      <button className="s-search" onClick={() => openSearch()}><Search size={16} /><span className="sp">{L('ابحث في كل حاجة', 'Search everything')}</span><kbd>{navigator.platform.includes('Mac') ? '⌘K' : 'Ctrl K'}</kbd></button>
      <nav><NavI icon={<Home />} text={L('الرئيسية', 'Home')} on={r.name === 'home'} f={() => go('/')} /><NavI icon={<Inbox />} text={L('الوارد', 'Inbox')} on={r.name === 'inbox'} badge={S.unread} f={() => go('/inbox')} />{(aiOn() || (isAdmin() && S.ws.settings.ai?.on !== false)) && <NavI icon={<Sparkles />} text={L('المساعد', 'Assistant')} on={r.name === 'ai' || r.name === 'agents'} f={() => go('/ai')} kid={<AiDot />} />}</nav>
      <div className="s-scroll" role="tree" onWheel={hands} onPointerDown={hands}>
        {!!S.favs.length && <Section k="fav" title={L('المفضلة', 'Favourites')}>{S.favs.map((i) => <Leaf key={i} id={i} depth={0} fav />)}</Section>}
        {!isGuest() && <Section k="sp" title={L('فرق العمل', 'Teamspaces')} right={<><Ib className="s" tip={L('كل الفرق', 'Browse teamspaces')} onClick={() => go('/spaces')}><Compass size={14} /></Ib><Ib className="s" tip={L('فريق جديد', 'New teamspace')} onClick={() => newSpace()}><Plus size={15} /></Ib></>}>{mine.map((s) => <Space key={s.id} s={s} />)}</Section>}
        {!!shared.length && <Section k="sh" title={L('مشترك معايا', 'Shared')}>{shared.map((i) => <Leaf key={i} id={i} depth={0} />)}</Section>}
        {!isGuest() && <Section k="me" title={L('الخاص بيا', 'Private')} right={<Ib className="s" tip={L('صفحة جديدة', 'New page')} onClick={() => newPage()}><Plus size={15} /></Ib>}><div data-root="me" className="s-root">{privs.map((i) => <Leaf key={i} id={i} depth={0} />)}{!privs.length && <button className="leaf none" onClick={() => newPage()}><Plus size={14} />{L('صفحة جديدة', 'New page')}</button>}</div></Section>}
      </div>
      <nav className="s-foot">{!isGuest() && <><NavI icon={<LayoutTemplate />} text={L('القوالب', 'Templates')} on={r.name === 'templates'} f={() => go('/templates')} /><NavI icon={<Download />} text={L('استيراد من Notion', 'Import from Notion')} on={r.name === 'import'} f={() => go('/import')} /></>}<NavI icon={<Trash2 />} text={L('المهملات', 'Trash')} on={r.name === 'trash'} f={() => go('/trash')} /><NavI icon={<Settings />} text={L('الإعدادات', 'Settings')} f={() => openSettings()} /></nav>
    </aside>
  </>
}
function wsItems(): Item[] {
  return [
    { node: <div className="ws-now" key="now"><span className="tile big">{S.ws.icon ? <PIcon icon={S.ws.icon} s={26} /> : S.ws.name[0]}</span><div><b dir="auto">{S.ws.name}</b><small>{L(`${people().length} في مساحة العمل`, `${people().length} people`)}</small></div></div> },
    { text: L('إعدادات مساحة العمل', 'Workspace settings'), icon: <Settings />, f: () => openSettings('ws') },
    ...(isAdmin() || S.ws.settings.membersInvite !== false ? [{ text: L('ادعي ناس', 'Invite people'), icon: <UserPlus />, f: () => openSettings('people') } as Item] : []),
    { sep: true }, ...S.wss.map((w): Item => ({ id: w.id, text: w.name, icon: w.icon ? <PIcon icon={w.icon} /> : <Building2 />, on: w.id === S.ws.id, f: () => { if (w.id !== S.ws.id) switchWs(w.id) } })),
    ...(isGuest() ? [] : [{ text: L('مساحة عمل جديدة', 'New workspace'), icon: <Plus />, f: async () => { const { askText } = await import('./ui.tsx'); const n = await askText({ title: L('اسم مساحة العمل', 'Workspace name'), yes: L('اعملها', 'Create') }); if (n?.trim()) { const r = await tryIt(call('ws.new', { name: n.trim() })); if (r) switchWs(r.id) } } } as Item]),
  ]
}
export function switchWs(id: string, to = '/') { savePrefsWs(id).then(() => { setLocal('tabs', null); location.href = to }) }
const savePrefsWs = (id: string) => call('boot', { ws: id })
export function meItems(): Item[] {
  return [
    { node: <div className="ws-now" key="me"><Face id={S.me.id} s={36} tip={false} /><div><b dir="auto">{S.me.name}</b><small className="ltr">{S.me.email}</small></div></div> },
    { text: L('حسابي', 'My account'), icon: <Users />, f: () => openSettings('me') },
    { text: lang === 'ar' ? 'English' : 'العربية', icon: <Languages />, f: () => { call('me.set', { prefs: { lang: lang === 'ar' ? 'en' : 'ar' } }).finally(() => setLang(lang === 'ar' ? 'en' : 'ar')) } },
    { text: L('الوضع الغامق', 'Dark mode'), icon: <Moon />, sw: isDark(), f: () => setLook({ mode: isDark() ? 'light' : 'dark' }) },
    ...(touch ? [] : [{ text: L('اختصارات الكيبورد', 'Keyboard shortcuts'), icon: <Keyboard />, hint: '?', f: keysWin } as Item]),
    { sep: true }, { text: L('تسجيل الخروج', 'Sign out'), icon: <LogOut />, f: async () => { await post('/api/logout').catch(() => {}); setLocal('tabs', null); location.href = '/' } },
  ]
}

/* ---------- tabs ---------- */
const NAMES: Record<string, [any, string, string]> = { home: [Home, 'الرئيسية', 'Home'], inbox: [Inbox, 'الوارد', 'Inbox'], trash: [Trash2, 'المهملات', 'Trash'], templates: [LayoutTemplate, 'القوالب', 'Templates'], import: [Download, 'استيراد', 'Import'], ai: [Sparkles, 'المساعد', 'Assistant'], agents: [Bot, 'المساعدين', 'Agents'], spaces: [Compass, 'فرق العمل', 'Teamspaces'], join: [Users, 'دعوة', 'Invitation'] }
function TabB({ t }: { t: Tab }) {
  const r = parse(t.path)
  useT(r.name === 'page' ? 'page:' + r.id : r.name === 'agents' ? 'team' : 'tree')
  const p = r.name === 'page' ? refOf(r.id) : null, bot = r.name === 'agents' && r.id ? person(r.id) : null
  const N = r.name !== 'page' ? NAMES[r.name] : null
  const on = t.k === R.at
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => { if (on) el.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [on])
  const grab = (e: PE) => {
    if (e.button) return
    drag(e, (_x, _y, ev) => { const o = document.elementFromPoint(ev.clientX, el.current!.getBoundingClientRect().y + 8)?.closest('[data-tab]') as HTMLElement | null; if (o && +o.dataset.tab! !== t.k) { const q = o.getBoundingClientRect(), i = R.tabs.findIndex((x) => x.k === +o.dataset.tab!), me = R.tabs.indexOf(t); const past = (ev.clientX > q.x + q.width / 2) !== rtl(); if (past ? i > me : i < me) moveTab(t.k, i) } }, undefined, 6)
  }
  return <div ref={el} className={cx('tab', on && 'on')} data-tab={t.k} title={p?.title} onPointerDown={grab} onClick={() => pickTab(t.k)} onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); closeTab(t.k) } }} onContextMenu={(e) => ctx(e, [{ text: L('اقفل التاب', 'Close tab'), icon: <X />, f: () => closeTab(t.k) }, { text: L('اقفل الباقي', 'Close others'), icon: <X />, off: R.tabs.length < 2, f: () => closeOthers(t.k) }])}>
    {bot?.icon ? <PIcon icon={bot.icon} s={17} /> : N ? (() => { const I = N[0]; return <I size={16} /> })() : <PIcon icon={p?.icon} kind={p?.kind} s={17} />}<span className="ell" dir="auto">{bot ? bot.name : N ? L(N[1], N[2]) : p ? p.none ? L('مش متاحة', 'Not available') : p.title || UNTITLED() : '…'}</span>
    {(R.tabs.length > 1 || r.name !== 'home') && <button className="tab-x" aria-label={L('اقفل التاب', 'Close tab')} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); closeTab(t.k) }}><X size={14} /></button>}
  </div>
}
export function TabRow() {
  useT('route'); useT('look'); useT('me'); useT('side'); useT('online')
  const Bk = rtl() ? ArrowRight : ArrowLeft, Fw = rtl() ? ArrowLeft : ArrowRight
  return <div className="tabrow">
    {!side.open && <Ib tip={L('افتح القايمة', 'Show sidebar') + '|Mod+\\'} onClick={() => side.set(true)}><PanelRight size={17} className="flip" /></Ib>}
    <span className="nav-b"><Ib className="s" tip={L('رجوع', 'Back') + '|Alt+←'} onClick={() => history.back()}><Bk size={16} /></Ib><Ib className="s" tip={L('قدام', 'Forward')} onClick={() => history.forward()}><Fw size={16} /></Ib></span>
    <div className="tabs-in">{R.tabs.map((t) => <TabB key={t.k} t={t} />)}<Ib className="tab-new" tip={L('تاب جديد', 'New tab')} onClick={() => go('/', { tab: true })}><Plus size={17} /></Ib></div>
    <span className="sp" />
    {S.pub?.demo && <span className="off-chip hide-s" data-tip={L('الناس والبيانات هنا مثال. اعمل اللي إنت عايزه، وكل حاجة بترجع لأولها لوحدها.', 'The people and data here are examples. Do what you like, everything starts again by itself.')}>{L('نسخة للتجربة', 'Try-out copy')}</span>}
    {!S.online && <span className="off-chip" data-tip={L('اللي بتكتبه محفوظ هنا وهيتبعت أول ما النت يرجع.', 'What you write is kept here and sent when the connection is back.')}>{L('مفيش اتصال', 'Offline')}</span>}
    <Seg<Look> value={look.v} set={(v) => setLook({ v })} list={[['dt', 'DigiTell'], ['classic', L('كلاسيك', 'Classic')]]} />
    <Ib tip={isDark() ? L('وضع فاتح', 'Light mode') : L('وضع غامق', 'Dark mode')} onClick={() => setLook({ mode: isDark() ? 'light' : 'dark' })}>{isDark() ? <Sun size={17} /> : <Moon size={17} />}</Ib>
    <button className="me-b" aria-label={L('حسابي', 'My account')} onClick={(e) => menu(e.currentTarget, meItems, { w: 270, side: 'bottom-end' })}><Face id={S.me.id} s={30} tip={false} /></button>
  </div>
}
/** The bar people get at the bottom of the screen on a phone. */
export function PhoneBar() {
  useT('inbox'); useT('side')
  const r = useRoute()
  return <nav className="phonebar"><button className={cx(side.open && 'on')} onClick={() => side.set(!side.open)}><PanelRight size={21} className="flip" />{L('الصفحات', 'Pages')}</button><button className={cx(r.name === 'home' && !side.open && 'on')} onClick={() => { side.set(false); go('/') }}><Home size={21} />{L('الرئيسية', 'Home')}</button>{!isGuest() && <button className="plus" aria-label={L('صفحة جديدة', 'New page')} onClick={() => { side.set(false); quickNew() }}><Plus size={24} /></button>}<button onClick={() => { side.set(false); openSearch() }}><Search size={21} />{L('بحث', 'Search')}</button><button className={cx(r.name === 'inbox' && !side.open && 'on')} onClick={() => { side.set(false); go('/inbox') }}><span className="pb-i"><Inbox size={21} />{!!S.unread && <i>{S.unread > 9 ? '9+' : S.unread}</i>}</span>{L('الوارد', 'Inbox')}</button></nav>
}
