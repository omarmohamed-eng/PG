// One page on screen: its bar, cover, title, body and talk, the panel beside it, and a page opened on top of it.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Activity, AlignLeft, ArrowDown, ArrowUp, BadgeCheck, BellRing, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Clock, Copy, CornerUpRight, Download, FileClock, Globe, Image as Pic, LayoutTemplate, Link2, ListChecks, ListTree, Lock, LockOpen, Maximize2, MessageSquare, MoreHorizontal, MoveHorizontal, MoveVertical, PanelRight, PencilLine, PictureInPicture2, Presentation, RotateCcw, Share2, SmilePlus, Sparkles, SquareKanban, Star, Table2, Trash2, Type, Upload, X } from 'lucide-react'
import { atLeast, type Cover, type PageMeta, type PageOpt, type Row } from '../../shared/types.ts'
import { B, docText } from '../../shared/schema.ts'
import { call, copyText } from './api.ts'
import { ago, count, keyOf, L, rtl, when } from './i18n.ts'
import { addRefs, atWork, bump, knowPeople, loadDb, local, nameOf, on, oops, person, putPage, S, sawPage, setLocal, toast, tryIt, UNTITLED, useT } from './store.ts'
import { ask, cx, drag, Face, Faces, Grow, Ib, keys, Loading, menu, onPhone, PIcon, pop, popOpen, Safe, Seg, Sw, touch, useSize, winOpen, type Item, MenuOf } from './ui.tsx'
import { closeDoc, openDoc, presence, unwatch, watch } from './live.ts'
import { go, leaving, openPage, pagePath, setQuery, useRoute } from './route.ts'
import { copyLink, dup, fresh, mayEdit, mayFull, movePop, setPage, setTitle, spaceIcon, star, trash, pageDir } from './actions.tsx'
import { CoverPick, coverStyle, pickIcon, randomCover } from './pickers.tsx'
import { look } from './look.ts'
import { EMBED, SITE, texts as texts0 } from './sitecfg.ts'
import { SiteTop } from './sitebar.tsx'
import { side } from './shell.tsx'
import { sharePop } from './share.tsx'
import { followOf, followItems, historyWin, Updates } from './history.tsx'
import { PageViews } from './daily.tsx'
import { loadThreads, openThread, PageTalk, threadsOf } from './comments.tsx'
import { CommentsPanel, Marks } from './beside.tsx'
import { cannot, openSugs, setSuggesting, suggesting, waitingOn } from './suggested.tsx'
import { agreed, sugOf } from '../../shared/suggest.ts'
import { Body } from './editor/body.tsx'
import { headings, jump, useEd } from './editor/blocks.tsx'
import { caretIn, fromJ, isText, kidsOf, lineOf, newBlk, toTitle } from './editor/pm.ts'
import type { Ed } from './editor/ed.ts'
import { marquee } from './editor/handle.tsx'
import { mdBlocks, texts } from './editor/clip.ts'
import { DbFull } from './db/index.tsx'
import { newDb } from './editor/menus.tsx'
import { RowChips, RowProps, type RowOf } from './db/props.tsx'
import { peekList } from './db/open.ts'
import { tplName } from './db/core.tsx'
import { dropKept, KeptBar, keepWin } from './kept.tsx'
import { aiOn, askInPage } from './aistore.ts'

interface Open { page: PageMeta; crumbs: any[]; space: string | null; mine: boolean; binned: boolean; follow: string | null; loose: PageMeta[]; back: number; row?: Row; db?: any }
const opened = new Map<string, Open>()
type Panel = '' | 'talk' | 'news' | 'views' | 'ai'
const AiSide = lazy(() => import('./ai.tsx').then((m) => ({ default: m.AiSide })))

/** A published page brings its first answer with it. */
function first(id: string, peek?: boolean): Promise<any> { const o = SITE?.open; if (o?.page.id === id) { SITE!.open = undefined; return Promise.resolve(o) } return call('page.open', { id, peek }) }
/** Fetches a page and keeps it current while it is on screen. */
export function usePage(id: string, peek?: boolean) {
  useT('page:' + id)
  const [, re] = useState(0), [err, setErr] = useState<any>(null)
  const load = useCallback(() => first(id, peek).then((r: Open) => {
    addRefs((r as any).refs); knowPeople((r as any).people)
    if ((r as any).doc) texts0.set(id, (r as any).doc)
    opened.set(id, r)
    followOf.set(id, r.follow as any)
    if (r.row) { S.pages.set(id, { ...r.page, ...r.row, level: r.page.level }); S.refs.delete(id); bump('page:' + id) } else putPage(r.page)
    if (!peek && !SITE && !EMBED) sawPage(r.page)
    setErr(null); re((n) => n + 1)
  }).catch((e) => { if (e?.code === 'offline' && opened.has(id)) return; setErr(e) }), [id, peek])
  useEffect(() => { load(); return on('again', load) }, [load])
  const o = opened.get(id)
  const p = S.pages.get(id) || o?.page
  return { o, p: o && p ? p : undefined, err, load }
}

export function PageScreen({ id }: { id: string }) {
  const r = useRoute() as any
  useT('page:' + id)
  const p = S.pages.get(id)
  useEffect(() => { if (SITE) { document.title = (p?.title || UNTITLED()) + (id !== SITE.root && SITE.title ? ' · ' + SITE.title : ''); return } document.title = (p?.title || UNTITLED()) + ' · DigiTell Docs'; return () => { document.title = 'DigiTell Docs' } }, [p?.title])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && keyOf(e) === 'u' && p?.parent) { e.preventDefault(); go(pagePath(p.parent)) } }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [p?.parent])
  return <div className="pv"><View id={id} thread={r.thread} hash={r.hash} view={r.view} beside={!!r.peek && r.peek !== id && r.mode !== 'center'} />{r.peek && r.peek !== id && <Peek key={r.peek} id={r.peek} mode={r.mode === 'center' ? 'center' : 'side'} />}</div>
}

const spots = new Map<string, number>()
/** The page as slides. The screen is asked to go full at once, because browsers allow that only right after a press. */
const showPage = (id: string, ed: Ed) => { document.documentElement.requestFullscreen?.().catch(() => {}); import('./present.tsx').then((m) => m.present(id, ed)).catch(oops) }
function View({ id, peek, beside, thread, hash, view, bar }: { id: string; peek?: boolean; /** Another page is open next to it. */ beside?: boolean; thread?: string; hash?: string; view?: string; bar?: ReactNode }) {
  const { o, p, err, load } = usePage(id, peek)
  useT('look'); useT('suggest')
  const [ed, setEd] = useState<Ed | null>(null), [panel, setP] = useState<Panel>(() => (peek || touch || EMBED || SITE ? '' : local<Panel>('panel', ''))), [talk, setTalk] = useState(false)
  const sc = useRef<HTMLDivElement>(null), put = useRef<Panel>('')
  // The side panel makes room for a page opened next to this one, and comes back after it.
  useLayoutEffect(() => { if (!beside) return; setP((x) => { put.current = x; return '' }); return () => setP((x) => x || put.current) }, [beside])
  const setPanel = (x: Panel) => { setP(x); if (!peek) setLocal('panel', x || null) }
  useEffect(() => { if (peek) return; const f = () => setPanel('ai'); addEventListener('ai-open', f); return () => removeEventListener('ai-open', f) }, [])
  useEffect(() => { if (peek || !ed || SITE) return; const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.altKey && (keyOf(e) === 'p' || e.code === 'KeyP')) { e.preventDefault(); showPage(id, ed) } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [ed, id, peek])
  // Turned on and off from the keyboard, on the page that is on top.
  const can0 = useRef(false)
  useEffect(() => { const f = (e: KeyboardEvent) => { if (!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey || !(keyOf(e) === 'x' || e.code === 'KeyX') || !can0.current || e.defaultPrevented || (!peek && document.querySelector('.in-peek'))) return; e.preventDefault(); setSuggesting(id, !suggesting(id)) }; addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [id, peek])
  const db = p && o?.db ? p.parent! : null
  useEffect(() => { if (!db) return; watch(db); loadDb(db).catch(() => {}); return () => unwatch(db) }, [db])
  // Coming back to a page puts it where it was.
  const key = (peek ? 'k' : '') + id
  useEffect(() => { const keep = () => { if (sc.current) spots.set(key, sc.current.scrollTop) }; leaving.f.push(keep); return () => { keep(); leaving.f = leaving.f.filter((f) => f !== keep) } }, [key])
  const ready = !!ed || p?.kind === 'db'
  useLayoutEffect(() => { if (ready && !hash && !thread && sc.current && spots.get(key)) sc.current.scrollTop = spots.get(key)! }, [ready, key])
  useEffect(() => { if (ed && hash) { const t = setTimeout(() => jump(ed, hash), 60); return () => clearTimeout(t) } }, [ed, hash])
  useEffect(() => {
    if (!thread || !p || (p.kind !== 'db' && !ed)) return
    if (thread === 'open' || thread === 'done') { setPanel('talk'); return }
    loadThreads(id).then(() => {
      const t = threadsOf(id).find((x) => x.id === thread)
      if (!t) return
      // A suggestion that still waits opens where it stands, with what is said about it.
      if (t.sug) { const i = waitingOn(ed).find((x) => x.by + ':' + x.id === t.sug), b = i && ed?.el(i.block); if (b) { b.scrollIntoView({ block: 'center' }); setTimeout(() => { if (ed && !ed.dead) openSugs(ed, [t.sug!], b) }, 250) } else setPanel('talk'); return }
      const el = t.quote ? ed?.view.dom.querySelector(`.cm[data-cm="${t.id}"]`) : t.block ? ed?.el(t.block) : null
      if (t.done || (!el && t.block)) { setPanel('talk'); return }
      if (el) { el.scrollIntoView({ block: 'center' }); setTimeout(() => openThread(id, t.id, el, { ed }), 250) } else sc.current?.querySelector('.talk')?.scrollIntoView({ block: 'center' })
    }).catch(() => {})
  }, [thread, ed, !p])
  if (err && !o) return <Gate id={id} code={err.code} bar={bar} retry={load} />
  if (err && ['no_access', 'not_found'].includes(err.code)) return <Gate id={id} code={err.code} bar={bar} retry={load} />
  if (!o || !p) return <section className="view"><div className="topbar">{bar}</div><div className="scroller"><article className="pg"><div className="skel head" aria-hidden><i /><i /><i /><i /></div></article></div></section>
  if ((S.refs.get(id) as any)?.none && !S.pages.has(id)) return <Gate id={id} code="no_access" bar={bar} retry={load} />
  const lock = !!p.opt.lock, bin = o.binned || !!p.trashed
  const isDb = p.kind === 'db'
  const talkOk = atLeast(p.level, 'comment') && !!S.me?.id && !bin
  const may = mayEdit(p) && !lock && !bin
  // While somebody suggests, only the text can be written in: a title or a column has no place for a suggestion.
  const can = talkOk && !lock && !isDb && !SITE && !EMBED, mode = can && suggesting(id)
  can0.current = can
  const head = may && !mode && (!isDb || atLeast(p.level, 'edit'))
  const dir = pageDir(p.title, p)
  const tail = () => {
    if (!ed || !(may || mode)) return
    const l = ed.state.doc.lastChild!
    if (isText(l) && !sugOf(l)?.del && l.attrs.t === 'p' && !lineOf(l).content.size && !kidsOf(l).length) { ed.focus(l.attrs.id); return }
    const n = newBlk()
    ed.edit((tr) => { tr.insert(tr.doc.content.size, n); caretIn(tr, n.attrs.id); return true }, { focus: true })
  }
  return <section className={cx('view', peek && 'in-peek')} onFocusCapture={() => { toTitle.f = () => { const h = sc.current?.querySelector('.p-title') as HTMLElement | null; if (!h?.isContentEditable) return false; h.focus(); getSelection()?.selectAllChildren(h); getSelection()?.collapseToEnd(); return true } }}>
    <Top id={id} p={p} o={o} ed={ed} panel={panel} setPanel={setPanel} bar={bar} peek={peek} sug={can ? { on: mode, only: !may } : undefined} />
    {p.opt.template && !EMBED && !SITE && !bin && <KeptBar p={p} />}
    {bin && <div className="banner"><Trash2 size={16} /><span className="sp">{L('الصفحة دي في المهملات.', 'This page is in the trash.')}</span>{p.trashed && <><button className="btn sm" onClick={async () => { const l = await tryIt(call('page.restore', { ids: [id] })); if (l) { l.forEach(putPage); load() } }}><RotateCcw size={14} />{L('رجّعها', 'Restore')}</button>{mayFull(p) && <button className="btn sm" onClick={async () => { if (await ask({ title: L('تمسحها نهائي؟', 'Delete it for good?'), text: L('الصفحة وكل اللي جواها هيتمسحوا ومش هينفع يرجعوا.', 'The page and everything inside it will be gone for good.'), yes: L('امسح نهائي', 'Delete'), danger: true })) if (await tryIt(call('page.purge', { ids: [id] }))) go('/') }}>{L('امسح نهائي', 'Delete forever')}</button>}</>}</div>}
    <div className="v-mid">
      <div className="scroller" ref={sc} onPointerDown={(e) => marquee(e, isDb ? null : ed, tail)}>
        <article className={cx('pg', 'f-' + (p.opt.font || 'sans'), p.opt.small && 'small', (p.opt.full || isDb) && 'full', p.opt.numHeads && 'nums', isDb && 'is-db', p.cover && 'has-cover', p.icon && 'has-icon')} dir={dir} inert={(!!EMBED && !SITE) || undefined} onClickCapture={mode && may ? (e) => { if ((e.target as Element).closest('.p-title, .p-icon, .rp-v')) cannot(id, L('العنوان والأعمدة مابيتغيروش باقتراح', 'The title and the columns cannot be changed by a suggestion'), true) } : undefined}>
          {p.cover && <CoverBox p={p} may={head} />}
          <Head p={p} o={o} ed={ed} may={head} talkOk={talkOk} onTalk={() => setTalk(true)} row={db ? { id, db, def: o.db, may: may && !mode } : undefined} />
          {db && <Safe><RowProps id={id} db={db} def={o.db} may={may && !mode} /></Safe>}
          {p.opt.comments !== 'off' && !SITE && <Safe><PageTalk key={String(talk)} page={id} may={talkOk} force={talk} /></Safe>}
          {isDb ? <Safe><DbPage id={id} view={view} /></Safe> : <div className="body-a">
            <Body id={id} edit={may || mode} offer={mode} only={mode && !may} comment={talkOk} dir={dir} onEd={setEd} />
            {ed && !SITE && <Marks ed={ed} off={p.opt.comments === 'off'} />}
            {ed && may && !mode && <Starters ed={ed} p={p} db={db} />}
            {ed && <Loose o={o} id={id} ed={ed} />}
            <div className="tail" onPointerDown={(e) => { if (touch && e.target === e.currentTarget) { e.preventDefault(); tail() } }} />
          </div>}
        </article>
      </div>
      {!isDb && !peek && ed && p.opt.outline !== false && !panel && <Outline ed={ed} sc={sc.current} />}
      {panel === 'ai' && aiOn() && <Safe><Suspense fallback={<aside className="panel" />}><AiSide page={id} ed={ed} close={() => setPanel('')} /></Suspense></Safe>}
      {panel && panel !== 'ai' && <aside className="panel"><header className="row"><Seg value={panel} set={(x) => setPanel(x as Panel)} list={[['talk', L('التعليقات', 'Comments')], ['news', L('النشاط', 'Activity')], ['views', L('المشاهدات', 'Views')]]} /><span className="sp" /><Ib tip={L('إغلاق', 'Close')} onClick={() => setPanel('')}><X size={17} /></Ib></header>{panel === 'talk' ? <CommentsPanel page={id} ed={ed} may={talkOk} first={thread === 'done' ? 'done' : 'open'} /> : panel === 'views' ? <PageViews id={id} /> : <Updates id={id} />}</aside>}
    </div>
  </section>
}
/** A database by itself has no text, but people in it still see each other and its comments. */
function DbPage({ id, view }: { id: string; view?: string }) {
  useEffect(() => { const d = openDoc(id); if (S.me?.id) d.aw.setLocalStateField('user', { id: S.me.id, name: S.me.name, color: S.me.color }); return () => closeDoc(d) }, [id])
  return <DbFull id={id} view={view} />
}

/* ---------- the bar ---------- */
function Top({ id, p, o, ed, panel, setPanel, bar, peek, sug }: { id: string; p: PageMeta; o: Open; ed: Ed | null; panel: Panel; setPanel: (x: Panel) => void; bar?: ReactNode; peek?: boolean; /** Whether edits can be suggested here, are now, and whether that is all this person can do. */ sug?: { on: boolean; only: boolean } }) {
  useT('tree'); useT('threads:' + id)
  const me = !!S.me?.id
  const n = threadsOf(id).filter((t) => !t.done && !t.sug).length + (ed ? waitingOn(ed).length : 0)
  if (SITE && !peek) return <SiteTop id={id} crumbs={<Crumbs p={p} o={o} />} />
  if (EMBED && !SITE) return null
  if (SITE) return <div className="topbar">{bar}</div>
  return <div className="topbar">{bar || <Crumbs p={p} o={o} />}
    {p.opt.lock && <button className="chip is-lock" onClick={() => { if (mayEdit(p)) setPage(id, { opt: { lock: false } }).then((r) => r && toast(L('القفل اتفتح', 'Unlocked'), { act: { label: L('اقفلها تاني', 'Lock again'), f: () => { setPage(id, { opt: { lock: true } }) } } })) }}><Lock size={13} />{L('مقفولة', 'Locked')}</button>}
    {sug?.on ? <button className="chip is-sug" data-tip={L('اللي بتكتبه بيبقى اقتراح لحد ما يتقبل. دوس عشان تقفل الوضع', 'What you write is a suggestion until somebody accepts it. Press to stop')} onClick={() => setSuggesting(id, false)}><PencilLine size={13} /><span>{L('بتقترح', 'Suggesting')}</span><X size={13} /></button> : sug?.only && <button className="chip is-sug hide-xs" onClick={() => setSuggesting(id, true)}><PencilLine size={13} />{L('اقترح تعديل', 'Suggest edits')}</button>}
    {p.verify && <span className="vf" data-tip={L('موثقة من ', 'Verified by ') + nameOf(p.verify.by) + '\n' + (p.verify.until ? L('لحد ', 'Until ') + when(p.verify.until) : when(p.verify.at))}><BadgeCheck size={17} /></span>}
    {p.pub?.on && <a className="ib web" href={'/s/' + (p.pub.slug || id)} target="_blank" rel="noopener" data-tip={L('منشورة على الويب، افتحها', 'Published to the web. Open it')}><Globe size={16} /></a>}
    <span className="sp" />
    <Present id={id} />
    {me && aiOn() && <Ib tip={L('المساعد', 'Assistant') + '|Mod+J'} on={panel === 'ai'} onClick={() => setPanel(panel === 'ai' ? '' : 'ai')}><Sparkles size={18} /></Ib>}
    {me && <><Ib tip={L('التعليقات والنشاط', 'Comments and activity')} on={!!panel && panel !== 'ai'} className="hide-xs" onClick={() => setPanel(panel && panel !== 'ai' ? '' : 'talk')}><span className="tb-c"><MessageSquare size={18} />{!!n && (!panel || panel === 'ai') && <i>{n > 9 ? '9+' : n}</i>}</span></Ib>
      <Ib tip={S.favs.includes(id) ? L('شيل من المفضلة', 'Remove from favourites') : L('ضيف للمفضلة', 'Add to favourites')} className="hide-xs" onClick={() => star(id, !S.favs.includes(id))}><Star size={18} fill={S.favs.includes(id) ? '#e8a33d' : 'none'} color={S.favs.includes(id) ? '#e8a33d' : 'currentColor'} /></Ib></>}
    <Ib tip={L('خيارات الصفحة', 'Page options')} onClick={(e: any) => pageMenu(e.currentTarget, id, { ed, o, setPanel, sug })}><MoreHorizontal size={19} /></Ib>
    {me && <button className={cx('btn t-share', peek ? 'sm' : 'main')} onClick={(e) => sharePop(e.currentTarget, id)}><Share2 size={16} /><span>{L('مشاركة', 'Share')}</span></button>}
  </div>
}
function Crumbs({ p, o }: { p: PageMeta; o: Open }) {
  const [r, w] = useSize<HTMLDivElement>()
  const up = o.crumbs.map((c) => S.pages.get(c.id) || c)
  const s = o.space ? S.spaces.find((x) => x.id === o.space) : null
  const first = s ? { icon: spaceIcon(s, 17), t: s.name } : o.mine ? { icon: null, t: L('الخاص بيا', 'Private') } : null
  const room = Math.max(1, Math.floor((w || 700) / 150))
  const cut = up.length + 1 > room
  const shown = cut ? up.slice(up.length - Math.max(0, room - 2)) : up
  const gone = cut ? up.slice(0, up.length - shown.length) : []
  return <div className="crumbs" ref={r}>
    {first && room > 2 && <><button className="cr-s" onClick={() => side.set(true)}>{first.icon}<span className="ell" dir="auto">{first.t}</span></button><Sep /></>}
    {!!gone.length && <><button onClick={(e) => menu(e.currentTarget, gone.map((c): Item => ({ text: c.title || UNTITLED(), icon: <PIcon icon={c.icon} kind={c.kind} />, f: (ev) => openPage(c.id, ev) })))}>…</button><Sep /></>}
    {shown.map((c) => <span className="cr" key={c.id}><button onClick={(e) => openPage(c.id, e)} onAuxClick={(e) => openPage(c.id, e)}>{c.icon && <PIcon icon={c.icon} s={16} />}<span className="ell" dir="auto">{c.title || UNTITLED()}</span></button><Sep /></span>)}
    <button className="cr-l" onClick={() => document.querySelector('.view .scroller')?.scrollTo({ top: 0, behavior: 'smooth' })}>{p.icon && look.look === 'classic' && <PIcon icon={p.icon} s={16} />}<span className="ell" dir="auto">{p.title || UNTITLED()}</span></button>
  </div>
}
const Sep = () => <span className="sep">{rtl() ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}</span>
function Present({ id }: { id: string }) {
  useT('doc:' + id); useT('work:' + id)
  const d = presence(id), [, re] = useState(0)
  useEffect(() => { if (!d) return; const f = () => re((n) => n + 1); d.aw.on('change', f); return () => d.aw.off('change', f) }, [d])
  const ids = [...new Set([...(d?.aw.getStates().values() || [])].map((s: any) => s.user?.id).filter((u) => u && u !== S.me?.id)), ...(atWork.get(id) || []).map((w) => w.id)]
  return ids.length ? <span className="here-now"><Faces ids={ids} s={28} max={4} /></span> : null
}

/* ---------- the page's own menu ---------- */
const FONTS: ['sans' | 'serif' | 'mono', string, string][] = [['sans', 'عادي', 'Default'], ['serif', 'كتاب', 'Serif'], ['mono', 'كود', 'Mono']]
function pageMenu(a: Element, id: string, x: { ed: Ed | null; o: Open; setPanel: (p: Panel) => void; sug?: { on: boolean } }) {
  menu(a, (): Item[] => {
    const p = S.pages.get(id)
    if (!p) return []
    const full = mayFull(p), can = mayEdit(p), bin = x.o.binned, isDb = p.kind === 'db', may = can && !p.opt.lock && !bin
    const opt = (o: PageOpt) => { setPage(id, { opt: o }) }
    // The rows of a table that follows an outside source come and go there. The table itself is a page like any other.
    const from = (isDb ? S.dbs.get(id)?.db : x.o.db)?.settings?.sync, fed = !isDb && !!from
    const text = () => agreed(x.ed!.json())
    const words = x.ed && !x.ed.dead ? docText(text()) : ''
    const nw = (words.match(/[\p{L}\p{N}\p{M}_]+/gu) || []).length
    return [
      ...(!isDb && can && !p.opt.lock ? [{ id: 'fonts', node: <div className="fonts">{FONTS.map(([k, ar, en]) => <button key={k} className={cx('f-' + k, (p.opt.font || 'sans') === k && 'on')} onClick={() => opt({ font: k })}><b>{L('أبجد', 'Ag')}</b><small>{L(ar, en)}</small></button>)}</div> },
        { text: L('خط أصغر', 'Small text'), icon: <Type />, sw: !!p.opt.small, f: () => opt({ small: !p.opt.small }) }, { text: L('عرض الشاشة كله', 'Full width'), icon: <MoveHorizontal />, sw: !!p.opt.full, f: () => opt({ full: !p.opt.full }) },
        { text: L('خصص الصفحة', 'Customise page'), icon: <ListTree />, sub: () => <Custom id={id} />, subW: 270 }] as Item[] : []),
      ...(can && !bin ? [{ text: isDb ? L('اقفل شكل الجدول', 'Lock database') : L('اقفل الصفحة', 'Lock page'), icon: p.opt.lock ? <Lock /> : <LockOpen />, sw: isDb ? !!S.dbs.get(id)?.db.settings.locked : !!p.opt.lock, f: () => { if (isDb) tryIt(call('db.set', { id, settings: { locked: !S.dbs.get(id)?.db.settings.locked } })); else opt({ lock: !p.opt.lock }) } } as Item] : []),
      ...(x.sug ? [{ text: L('اقترح تعديلات', 'Suggest edits'), icon: <PencilLine />, sw: suggesting(id), f: () => setSuggesting(id, !suggesting(id)) } as Item] : []),
      { sep: true },
      { text: L('انسخ اللينك', 'Copy link'), icon: <Link2 />, f: () => { copyLink(id) } },
      ...(S.me?.id ? [{ text: S.favs.includes(id) ? L('شيل من المفضلة', 'Remove from favourites') : L('ضيف للمفضلة', 'Add to favourites'), icon: <Star />, f: () => { star(id, !S.favs.includes(id)) } } as Item,
        { text: L('اعمل نسخة', 'Duplicate'), icon: <Copy />, f: () => { dup(id, { open: true }) } } as Item] : []),
      ...(can && !bin && !p.tpl && (!x.o.db || isDb) ? [{ text: p.opt.template ? L('شيلها من قوالب الفريق', 'Remove from team templates') : L('احفظها كقالب للفريق', 'Save as a team template'), icon: <LayoutTemplate />, f: () => { p.opt.template ? dropKept(id) : keepWin(id) } } as Item] : []),
      ...(full && !bin && !fed ? [{ text: L('انقل لـ', 'Move to'), icon: <CornerUpRight />, f: () => { setTimeout(() => movePop(a, id)) } } as Item] : []),
      { sep: true },
      ...(!isDb && x.ed ? [{ text: L('انسخ المحتوى كـ Markdown', 'Copy page contents'), icon: <AlignLeft />, f: async () => { const t = texts({ bs: fromJ(text().content || []) }); if (await copyText('# ' + (p.title || UNTITLED()) + '\n\n' + t.md, t.html)) toast(L('المحتوى اتنسخ', 'Contents copied')) } } as Item] : []),
      ...(!isDb && x.ed ? [{ text: L('اعرضها كشرايح', 'Present'), icon: <Presentation />, hint: keys('Mod+Alt+P'), f: () => { showPage(id, x.ed!) } } as Item] : []),
      { text: L('نزّل الصفحة', 'Export'), icon: <Download />, desc: 'PDF · HTML · Markdown', f: () => { import('./export.tsx').then((m) => m.exportWin(id)) } },
      ...(may && !(isDb && from) ? [{ text: L('استورد جوه الصفحة', 'Import into this page'), icon: <Upload />, f: () => { go('/import?to=' + id) } } as Item] : []),
      { sep: true },
      ...(can ? [{ text: L('النسخ القديمة', 'Version history'), icon: <FileClock />, f: () => { historyWin(id) } } as Item] : []),
      ...(aiOn() ? [{ text: L('اسأل المساعد', 'Ask the assistant'), icon: <Sparkles />, hint: keys('Mod+J'), f: () => { x.setPanel('ai') } } as Item] : []),
      ...(S.me?.id && onPhone() ? [{ text: L('التعليقات', 'Comments'), icon: <MessageSquare />, right: <small className="dim num">{threadsOf(id).filter((t) => !t.done && !t.sug).length + waitingOn(x.ed).length || ''}</small>, f: () => { x.setPanel('talk') } } as Item] : []),
      ...(S.me?.id ? [{ text: L('النشاط ومين شافها', 'Activity and views'), icon: <Activity />, f: () => { x.setPanel('news') } } as Item, { text: L('يوصلني إيه', 'Notify me'), icon: <BellRing />, sub: () => <MenuOf items={followItems(id)} />, subW: 280 } as Item] : []),
      ...(full && !isDb ? [{ text: p.verify ? L('التوثيق', 'Verification') : L('وثّق الصفحة', 'Verify page'), icon: <BadgeCheck />, desc: p.verify ? L('من ', 'By ') + nameOf(p.verify.by) : undefined, sub: () => <MenuOf items={verifyItems(p)} />, subW: 230 } as Item] : []),
      ...(can && !bin && (!fed || from.keep) ? [{ sep: true } as Item, { text: L('انقل للمهملات', 'Move to trash'), icon: <Trash2 />, danger: true, f: () => { trash([id]) } } as Item] : []),
      { id: 'foot', node: <div className="pm-foot">{!!nw && <span>{count(nw, ['كلمة واحدة', 'كلمتين', 'كلمات', 'كلمة'], ['word', 'words'])} · {count(Math.max(1, Math.round(nw / 200)), ['دقيقة قراية', 'دقيقتين قراية', 'دقايق قراية', 'دقيقة قراية'], ['min read', 'min read'])}</span>}<span>{L('آخر تعديل: ', 'Last edited by ')}{nameOf(p.eb)}</span><span>{when(p.et)}</span></div> },
    ]
  }, { w: 264, side: 'bottom-end', search: false })
}
const DAYS: [number, string, string][] = [[7, 'أسبوع', '7 days'], [30, 'شهر', '30 days'], [90, '3 شهور', '90 days'], [365, 'سنة', '1 year'], [0, 'من غير نهاية', 'No end date']]
const verifyItems = (p: PageMeta): Item[] => [{ head: L('صالحة لمدة', 'Valid for') }, ...DAYS.map(([d, ar, en]): Item => ({ text: L(ar, en), f: async () => { const r = await tryIt(call('page.verify', { id: p.id, days: d || undefined })); if (r) { putPage(r); toast(L('الصفحة بقت موثقة', 'Page verified')) } } })), ...(p.verify ? [{ sep: true } as Item, { text: L('شيل التوثيق', 'Remove verification'), icon: <X />, danger: true, f: async () => { const r = await tryIt(call('page.verify', { id: p.id, on: false })); if (r) putPage(r) } } as Item] : [])]
function Custom({ id }: { id: string }) {
  useT('page:' + id)
  const p = S.pages.get(id)
  if (!p) return null
  const o = p.opt, set = (x: PageOpt) => setPage(id, { opt: x })
  return <div className="pform cust">
    <div className="fld"><span>{L('اتجاه الصفحة', 'Direction')}</span><Seg value={o.dir || 'auto'} set={(dir) => { set({ dir }) }} list={[['auto', L('تلقائي', 'Auto')], ['rtl', L('يمين', 'Right')], ['ltr', L('شمال', 'Left')]]} /></div>
    <div className="fld"><span>{L('الروابط اللي جاية للصفحة', 'Backlinks')}</span><Seg value={o.backlinks || 'pop'} set={(backlinks) => { set({ backlinks }) }} list={[['open', L('ظاهرة', 'Shown')], ['pop', L('زرار', 'Button')], ['off', L('مخفية', 'Hidden')]]} /></div>
    <div className="fld"><span>{L('التعليقات على الصفحة', 'Comments on the page')}</span><Seg value={o.comments === 'off' ? 'off' : 'open'} set={(comments) => { set({ comments: comments as 'open' }) }} list={[['open', L('ظاهرة', 'Shown')], ['off', L('مخفية', 'Hidden')]]} /></div>
    <label className="set-row"><span>{L('فهرس العناوين على الجنب', 'Outline at the side')}</span><Sw on={o.outline !== false} set={(outline) => { set({ outline }) }} /></label>
    <label className="set-row"><span>{L('رقّم العناوين', 'Number the headings')}</span><Sw on={!!o.numHeads} set={(numHeads) => { set({ numHeads }) }} /></label>
  </div>
}

/* ---------- cover, icon, title ---------- */
function CoverBox({ p, may }: { p: PageMeta; may: boolean }) {
  const [y, setY] = useState<number | null>(null)
  const c = p.cover!, img = c.t === 'img'
  const box = useRef<HTMLDivElement>(null)
  const set = (cover: Cover) => { setPage(p.id, { cover }) }
  const hold = (e: React.PointerEvent) => { if (y === null || (e.target as Element).closest('button')) return; e.preventDefault(); const from = y, h = box.current!.offsetHeight; drag(e, (_x, dy) => setY(Math.max(0, Math.min(100, from - (dy / h) * 60))), undefined, 1) }
  return <div ref={box} className={cx('cover nomarq', y !== null && 'moving')} style={coverStyle(y !== null && img ? { ...c, y } as Cover : c)} onPointerDown={hold}>
    {y !== null ? <><span className="cov-tip">{L('اسحب الصورة لفوق أو لتحت', 'Drag the picture up or down')}</span><div className="cov-b on"><button onClick={() => { set({ ...c, y: Math.round(y) } as Cover); setY(null) }}>{L('احفظ المكان', 'Save position')}</button><button onClick={() => setY(null)}>{L('إلغاء', 'Cancel')}</button></div></>
      : may && <div className="cov-b"><button onClick={(e) => pop(e.currentTarget, (close) => <CoverPick page={p.id} set={set} close={close} />, { side: 'bottom-end' })}><Pic size={14} />{L('غيّر الغلاف', 'Change cover')}</button>{img && <button onClick={() => setY((c as any).y ?? 50)}><MoveVertical size={14} />{L('اظبط المكان', 'Reposition')}</button>}<button aria-label={L('شيل الغلاف', 'Remove cover')} data-tip={L('شيل الغلاف', 'Remove cover')} onClick={() => set(null)}><X size={14} /></button></div>}
  </div>
}
function Head({ p, o, ed, may, talkOk, onTalk, row }: { p: PageMeta; o: Open; ed: Ed | null; may: boolean; talkOk: boolean; onTalk: () => void; row?: RowOf }) {
  const icon = (e: any) => pickIcon(e.currentTarget, (i) => { setPage(p.id, { icon: i }) }, { page: p.id })
  const acts = <div className="p-acts">
    {may && !p.icon && <button onClick={() => { const l = ['📄', '📝', '📌', '🚀', '🎯', '💡', '📚', '🗂️', '✨', '🌿', '🧭', '📊']; setPage(p.id, { icon: { t: 'emoji', v: l[Math.floor(Math.random() * l.length)] } }) }}><SmilePlus size={16} />{L('أيقونة', 'Add icon')}</button>}
    {may && !p.cover && <button onClick={() => { setPage(p.id, { cover: randomCover() }) }}><Pic size={16} />{L('غلاف', 'Add cover')}</button>}
    {talkOk && !p.tpl && p.opt.comments !== 'off' && <button onClick={onTalk}><MessageSquare size={16} />{L('تعليق', 'Add comment')}</button>}
  </div>
  // A finger has no hover, so these show while the title is being written, and a moment longer: what is tapped next must not move away.
  const [near, setNear] = useState(false), off = useRef(0)
  return <header className={cx('p-head', near && 'is-near')} onFocusCapture={(e) => { if ((e.target as Element).closest('.p-title, .p-acts')) { clearTimeout(off.current); setNear(true) } }} onBlurCapture={() => { off.current = window.setTimeout(() => setNear(false), 400) }}>
    {acts}
    <div className="p-t">
      {p.icon && <button className="p-icon" disabled={!may} aria-label={L('غيّر الأيقونة', 'Change icon')} onClick={icon}><PIcon icon={p.icon} s={look.look === 'classic' ? 62 : 36} /></button>}
      <div className="sp"><Title p={p} may={may && !(row && titleFixed(row))} ed={ed} />{p.kind === 'db' ? <Descr id={p.id} may={may} /> : row ? <Safe small><RowChips {...row} /></Safe> : SITE ? null : <Chips p={p} o={o} />}</div>
    </div>
  </header>
}
/** The name of a row can be closed like any other column, or come from an outside source. */
const titleFixed = (row: RowOf) => { const d = (S.dbs.get(row.db)?.db || row.def) as RowOf['def']; return !!d?.fixed?.includes(d.props.find((q) => q.type === 'title')?.id || '') }
function Title({ p, may, ed }: { p: PageMeta; may: boolean; ed: Ed | null }) {
  const r = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => { const e = r.current!; if (e.textContent !== p.title && (document.activeElement !== e || !typing.current)) e.textContent = p.title }, [p.title])
  const typing = useRef<any>(null)
  useEffect(() => { if (fresh.id === p.id && may) { fresh.id = ''; const e = r.current!; e.focus(); getSelection()?.selectAllChildren(e); getSelection()?.collapseToEnd() } }, [p.id, may])
  const write = () => { const t = (r.current!.textContent || '').replace(/[\r\n]+/g, ' '); clearTimeout(typing.current); typing.current = setTimeout(() => { typing.current = null }, 1500); setTitle(p.id, t) }
  const cut = () => {
    const e = r.current!, sel = getSelection()!
    if (!sel.rangeCount) return ''
    const g = sel.getRangeAt(0), rest = document.createRange()
    g.deleteContents()
    rest.setStart(g.startContainer, g.startOffset); rest.setEnd(e, e.childNodes.length)
    const t = rest.toString()
    rest.deleteContents()
    return t
  }
  const down = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') { e.preventDefault(); if (!ed || !ed.o.edit) { r.current!.blur(); return } const rest = e.shiftKey ? '' : cut(); write(); ed.fromTitle(rest) } else if ((e.key === 'ArrowDown' || e.key === 'Tab') && ed && !e.shiftKey) {
      const e1 = r.current!, s = getSelection()!, box = e1.getBoundingClientRect(), at = s.rangeCount ? s.getRangeAt(0).getBoundingClientRect() : null
      // Down moves within a long title first, and leaves it from the last line.
      if (e.key === 'ArrowDown' && at?.height && box.bottom - at.bottom > at.height) return
      e.preventDefault(); ed.focus('start')
    }
  }
  const paste = async (e: React.ClipboardEvent) => {
    e.preventDefault()
    const l = e.clipboardData.getData('text/plain').replace(/\r/g, '').split('\n')
    const i = l.findIndex((x) => x.trim()), rest = l.slice(i + 1).join('\n').trim()
    document.execCommand('insertText', false, (l[i] || '').replace(/^#+\s+/, ''))
    if (rest && ed?.o.edit) { const b = await mdBlocks(rest); ed.edit((tr) => { tr.insert(0, fromJ(b)) }) }
  }
  return <h1 ref={r} className="p-title" dir="auto" role="textbox" aria-label={L('عنوان الصفحة', 'Page title')} contentEditable={may ? 'plaintext-only' as any : undefined} suppressContentEditableWarning data-ph={UNTITLED()} spellCheck={false} onInput={write} onKeyDown={down} onPaste={paste} onBlur={() => { typing.current = null }} />
}
function Descr({ id, may }: { id: string; may: boolean }) {
  useT('db:' + id)
  const t = S.dbs.get(id)?.db.settings.desc || ''
  const [v, setV] = useState<string | null>(null)
  if (!t && !may) return null
  const save = () => { if (v !== null && v !== t) tryIt(call('db.set', { id, settings: { desc: v } })); setV(null) }
  return v === null ? <p className={cx('p-desc', !t && 'none')} dir="auto" onClick={() => may && setV(t)}>{t || L('ضيف وصف', 'Add a description')}</p> : <Grow autoFocus className="p-desc" value={v} onChange={(e: any) => setV(e.target.value)} onBlur={save} onKeyDown={(e: any) => { if (e.key === 'Escape') { e.stopPropagation(); setV(null) } if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save() } }} />
}
function Chips({ p, o }: { p: PageMeta; o: Open }) {
  useT('minute')
  const back = p.opt.backlinks === 'off' ? 0 : o.back
  if (p.empty && !back && !p.verify) return null
  const by = p.eb || p.cb
  return <div className="p-chips">
    {p.opt.backlinks !== 'open' && !!back && <button className="chip" onClick={(e) => pop(e.currentTarget, (close) => <Backlinks id={p.id} close={close} />, { w: 340 })}><CornerUpRight size={14} /><bdi>{count(back, ['صفحة بتشاور هنا', 'صفحتين بيشاوروا هنا', 'صفحات بتشاور هنا', 'صفحة بتشاور هنا'], ['backlink', 'backlinks'])}</bdi></button>}
    {by && person(by) && <span className="chip in-dt"><Face id={by} s={18} tip={false} /><span className="ell" dir="auto">{nameOf(by)}</span></span>}
    <span className="chip in-dt" title={when(p.et)}><Clock size={14} />{L('اتعدلت ', 'Edited ') + ago(p.et)}</span>
    {p.opt.backlinks === 'open' && !!back && <div className="p-back"><Backlinks id={p.id} close={() => {}} /></div>}
  </div>
}
function Backlinks({ id, close }: { id: string; close: () => void }) {
  const [l, setL] = useState<any[] | null>(null)
  useEffect(() => { call('page.backlinks', { id }).then(setL).catch(oops) }, [id])
  if (!l) return <Loading />
  return <div className="backs">{l.map((x, i) => <button key={i} className="tl" onClick={(e) => { close(); openPage(x.page.id, e, { block: x.block }) }}><PIcon icon={x.page.icon} kind={x.page.kind} s={18} /><span className="sp"><b className="ell" dir="auto">{x.page.title || UNTITLED()}</b>{x.txt && <small className="mut ell2" dir="auto">{x.txt}</small>}</span></button>)}</div>
}

/* ---------- under the text ---------- */
/** Quick ways to start an empty page. */
function Starters({ ed, p, db }: { ed: Ed; p: PageMeta; db: string | null }) {
  useEd(ed, 'doc'); useT('db:' + (db || ''))
  if (!ed.isBlank() || p.trashed) return null
  const tpls = db ? S.dbs.get(db)?.tpls || [] : []
  const list: [ReactNode, string, () => void][] = [[<LayoutTemplate />, L('قالب جاهز', 'Template'), () => go('/templates?to=' + p.id)], [<Table2 />, L('جدول', 'Table'), () => { newDb('table')(ed) }], [<SquareKanban />, L('لوحة', 'Board'), () => { newDb('board')(ed) }], [<ListChecks />, L('قايمة مهام', 'To-do list'), () => { const b = fromJ([B('todo'), B('todo'), B('todo')]); ed.insert(b, { focus: false }); ed.focus(b[0].attrs.id) }], [<Upload />, L('استيراد', 'Import'), () => go('/import?to=' + p.id)]]
  return <div className="starts nomarq">
    {!!tpls.length && <><small>{L('ابدأ من قالب الجدول', 'Start from a template of this database')}</small><div>{tpls.map((t) => <button key={t.id} onClick={() => tryIt(call('row.applyTpl', { id: p.id, tpl: t.id }))}><PIcon icon={t.icon} s={17} /><span dir="auto">{tplName(t, db!)}</span></button>)}</div></>}
    <small>{L('اكتب على طول، أو ابدأ بـ', 'Just start writing, or begin with')}</small>
    <div>{list.map(([i, t, f]) => <button key={t} onClick={f}>{i}<span>{t}</span></button>)}{aiOn() && <button onClick={() => askInPage(ed, 'write')}><Sparkles />{L('المساعد', 'AI')}</button>}</div>
  </div>
}
/** Pages that live inside this one without a line in its text. */
function Loose({ o, id, ed }: { o: Open; id: string; ed: Ed }) {
  useT('tree'); useEd(ed, 'doc')
  const all = o.loose.map((x) => S.pages.get(x.id) || x).filter((x) => x.parent === id && !x.trashed)
  if (!all.length) return null
  // Someone may have given one a line since the page was opened.
  const have = new Set<string>()
  ed.state.doc.descendants((n) => { if (n.attrs.pid || n.attrs.db) have.add(n.attrs.pid || n.attrs.db) })
  const l = all.filter((x) => !have.has(x.id))
  if (!l.length) return null
  return <nav className="loose">{l.map((x) => <button key={x.id} onClick={(e) => openPage(x.id, e)} onAuxClick={(e) => openPage(x.id, e)}><PIcon icon={x.icon} kind={x.kind} s={19} /><span className="ell" dir="auto">{x.title || UNTITLED()}</span></button>)}</nav>
}
/** The page's headings, as thin lines at the side that open into a list. */
function Outline({ ed, sc }: { ed: Ed; sc: HTMLElement | null }) {
  useEd(ed, 'doc')
  const l = headings(ed), [at, setAt] = useState('')
  const ids = l.map((x) => x.id).join()
  useEffect(() => {
    if (!sc) return
    let f = 0
    const see = () => { f = 0; const top = sc.getBoundingClientRect().top + 90; let c = l[0]?.id || ''; for (const x of l) { const e = ed.el(x.id); if (e && e.getBoundingClientRect().top <= top) c = x.id; else if (e) break } setAt(c) }
    const go = () => { f ||= requestAnimationFrame(see) }
    see(); sc.addEventListener('scroll', go, { passive: true })
    return () => { sc.removeEventListener('scroll', go); cancelAnimationFrame(f) }
  }, [sc, ids])
  if (l.length < 3) return null
  return <nav className="outl nomarq" aria-label={L('فهرس الصفحة', 'Outline')}><div className="outl-t" aria-hidden>{l.slice(0, 26).map((x) => <i key={x.id} className={cx('l' + x.l, at === x.id && 'on')} />)}</div><div className="outl-l">{l.map((x) => <button key={x.id} dir="auto" className={cx('l' + x.l, at === x.id && 'on')} onClick={() => jump(ed, x.id)}>{x.text}</button>)}</div></nav>
}

/* ---------- a page opened over another ---------- */
function Peek({ id, mode }: { id: string; mode: 'side' | 'center' }) {
  const [w, setW] = useState(() => local('peekw', 0) || Math.round(Math.max(460, Math.min(860, innerWidth * 0.46))))
  const wide = useRef(w)
  const close = () => setQuery({ peek: null, m: null })
  useEffect(() => { const k = (e: KeyboardEvent) => { const a = document.activeElement; if (e.key === 'Escape' && !e.defaultPrevented && !popOpen() && !winOpen() && (a?.matches('.in-peek .p-title') || !a?.closest('.ProseMirror,input,textarea,[contenteditable]'))) { e.preventDefault(); close() } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [])
  const i = peekList.ids.indexOf(id)
  const step = (d: number) => { const n = peekList.ids[i + d]; if (n) setQuery({ peek: n }, true) }
  const size = (e: React.PointerEvent) => { e.preventDefault(); const from = wide.current, s = rtl() ? 1 : -1; drag(e, (dx) => { wide.current = Math.max(400, Math.min(innerWidth - 380, from + dx * s)); setW(wide.current) }, () => setLocal('peekw', wide.current), 1) }
  const Shut = rtl() ? ChevronsLeft : ChevronsRight
  const bar = <div className="row pk-b"><Ib tip={L('اقفل', 'Close')} onClick={close}>{mode === 'side' ? <Shut size={18} /> : <X size={18} />}</Ib><Ib tip={L('افتحها صفحة كاملة', 'Open as full page')} onClick={() => go(pagePath(id))}><Maximize2 size={15} /></Ib><Ib tip={mode === 'side' ? L('افتحها في النص', 'Centre peek') : L('افتحها على الجنب', 'Side peek')} className="hide-s" onClick={() => setQuery({ m: mode === 'side' ? 'center' : 'side' }, true)}>{mode === 'side' ? <PictureInPicture2 size={16} /> : <PanelRight size={16} className="flip" />}</Ib>{i >= 0 && peekList.ids.length > 1 && <span className="row" style={{ gap: 0 }}><Ib tip={L('اللي قبلها', 'Previous')} disabled={i < 1} onClick={() => step(-1)}><ArrowUp size={16} /></Ib><Ib tip={L('اللي بعدها', 'Next')} disabled={i >= peekList.ids.length - 1} onClick={() => step(1)}><ArrowDown size={16} /></Ib></span>}</div>
  const v = <View id={id} peek bar={bar} />
  return mode === 'center' ? <div className="pk-veil" onPointerDown={(e) => { if (e.target === e.currentTarget) close() }}><div className="pk-c">{v}</div></div> : <aside className="pk-s" style={{ width: w }}><span className="pk-rs" onPointerDown={size} />{v}</aside>
}

/* ---------- when a page cannot be shown ---------- */
export const signIn = { f: () => { location.href = '/' } }
function Gate({ id, code, bar, retry }: { id: string; code: string; bar?: ReactNode; retry: () => void }) {
  const [sent, setSent] = useState(false), [msg, setMsg] = useState('')
  const out = !S.me?.id
  const none = code === 'not_found', no = code === 'no_access' || code === 'sign_in'
  return <section className="view"><div className="topbar">{bar}</div><div className="empty gate-p"><span className="gate-i">{none ? <Trash2 size={26} /> : no ? <Lock size={26} /> : <RotateCcw size={26} />}</span>
    <h3>{out && no ? L('الصفحة دي محتاجة حساب', 'This page needs an account') : none ? L('مش لاقيين الصفحة دي', 'We could not find this page') : no ? L('ماعندكش صلاحية للصفحة دي', 'You do not have access to this page') : L('الصفحة ماظهرتش', 'The page did not load')}</h3>
    <p>{out && no ? L('سجل دخولك الأول، ولو ليك صلاحية هتفتح على طول.', 'Sign in first. If you have access it opens right away.') : none ? L('ممكن تكون اتمسحت، أو اللينك ناقص.', 'It may have been deleted, or the link is not complete.') : no ? L('اطلب الصلاحية من صاحبها، وأول ما يوافق هيوصلك إشعار.', 'Ask its owner. You will get a note as soon as they agree.') : L('اتأكد من النت وجرب تاني.', 'Check your connection and try again.')}</p>
    {out && no ? <button className="btn main" onClick={() => signIn.f()}>{L('سجل دخول', 'Sign in')}</button> : no ? sent ? <p className="ok">{L('الطلب اتبعت', 'Request sent')}</p> : <form className="gate-a" onSubmit={async (e) => { e.preventDefault(); if (await tryIt(call('share.ask', { id, msg }))) setSent(true) }}><input className="inp" dir="auto" value={msg} placeholder={L('رسالة قصيرة (اختياري)', 'A short message (optional)')} onChange={(e) => setMsg(e.target.value)} /><button className="btn main">{L('اطلب صلاحية', 'Ask for access')}</button></form> : <div className="row">{!none && <button className="btn main" onClick={retry}>{L('جرب تاني', 'Try again')}</button>}<button className="btn" onClick={() => go('/')}>{L('ارجع للرئيسية', 'Go home')}</button></div>}
  </div></section>
}
