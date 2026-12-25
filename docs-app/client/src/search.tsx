// Ctrl+K: finding anything, and doing common things by name.
import { useEffect, useRef, useState } from 'react'
import { ArrowUpDown, Calendar, CaseSensitive, CornerDownLeft, FileText, Folder, Globe, Inbox, LayoutTemplate, Moon, Plus, Search, Settings, Sparkles, Table2, User, X } from 'lucide-react'
import { call } from './api.ts'
import { ago, L } from './i18n.ts'
import { isGuest, nameOf, oops, S, UNTITLED } from './store.ts'
import { cx, menu, modal, PIcon, pop, Spin } from './ui.tsx'
import { go, openPage } from './route.ts'
import { newPage, spaceIcon } from './actions.tsx'
import { isDark, setLook } from './look.ts'
import { aiOn } from './aistore.ts'
import { fullUrl, isUrl } from './editor/embeds.ts'
import { PagePick, PeoplePick } from './pickers.tsx'

let shut: (() => void) | null = null
export function openSearch(q = '') { if (shut) { shut(); return } shut = modal((close) => <SearchWin close={close} q0={q} />, { cls: 'search', onClose: () => { shut = null } }) }
/** Matches are marked by the server with two control characters. */
export const Hit = ({ t }: { t: string }) => <>{t.split('\u0001').flatMap((s, i) => { if (!i) return [s]; const [a, b] = s.split('\u0002'); return [<mark key={i}>{a}</mark>, b] })}</>
type F = { titles?: boolean; kind?: 'page' | 'db'; by?: string[]; in?: string; inName?: string; since?: number; sort?: string }
function SearchWin({ close, q0 }: { close: () => void; q0: string }) {
  const [q, setQ] = useState(q0), [f, setF] = useState<F>({}), [list, setList] = useState<any[] | null>(null), [at, setAt] = useState(0), [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    setBusy(true)
    const { inName, ...o } = f
    const t = setTimeout(() => { call('search', { ws: S.ws.id, q, ...o }).then((r) => { if (live) { setList(r.list); setAt(0) } }).catch(oops).finally(() => live && setBusy(false)) }, q ? 130 : 0)
    return () => { live = false; clearTimeout(t) }
  }, [q, JSON.stringify(f)])
  useEffect(() => { box.current?.querySelector('.at')?.scrollIntoView({ block: 'nearest' }) }, [at])
  const plain = !q && !Object.values(f).some(Boolean), page = isUrl(q)
  const web = { t: page ? L('احفظ الصفحة دي من الويب', 'Save this page from the web') : L('احفظ صفحة من الويب', 'Save a page from the web'), k: 'web clipper save link url ويب لينك رابط موقع مقال ' + (page && q), i: <Globe size={17} />, f: () => { import('./clipper.tsx').then((m) => m.clipWin({ url: page ? fullUrl(q) : '' })).catch(oops) } }
  const acts = [
    ...(isGuest() ? [] : [
      ...(page ? [web] : []),
      { t: q ? L(`صفحة جديدة باسم "${q}"`, `New page called "${q}"`) : L('صفحة جديدة', 'New page'), k: 'new page جديد', i: <Plus size={17} />, f: () => newPage({}, { title: q }) },
      { t: L('جدول جديد', 'New database'), k: 'new database table', i: <Table2 size={17} />, f: () => newPage({}, { kind: 'db', title: '' }) },
      ...(page ? [] : [web]),
      { t: L('القوالب', 'Templates'), k: 'templates', i: <LayoutTemplate size={17} />, f: () => go('/templates') },
    ]),
    { t: L('الوارد', 'Inbox'), k: 'inbox notifications', i: <Inbox size={17} />, f: () => go('/inbox') },
    { t: L('الإعدادات', 'Settings'), k: 'settings', i: <Settings size={17} />, f: () => { import('./settings.tsx').then((m) => m.openSettings()) } },
    { t: isDark() ? L('وضع فاتح', 'Light mode') : L('وضع غامق', 'Dark mode'), k: 'dark light theme', i: <Moon size={17} />, f: () => setLook({ mode: isDark() ? 'light' : 'dark' }) },
    ...(aiOn() && q ? [{ t: L(`اسأل المساعد: ${q}`, `Ask the assistant: ${q}`), k: q, i: <Sparkles size={17} />, f: () => go('/ai?q=' + encodeURIComponent(q)) }] : []),
  ].filter((a, i) => (i === 0 && !isGuest() ? true : !!q && (a.t + ' ' + a.k).toLowerCase().includes(q.toLowerCase())))
  const rows: any[] = [...(plain ? S.recents.slice(0, 8).map((r) => ({ ...r, rec: true })) : list || []), ...acts.map((a) => ({ act: a }))]
  const run = (r: any, e?: any) => { if (!r) return; close(); if (r.act) r.act.f(); else openPage(r.id, e) }
  const chip = (on: any, icon: any, text: string, fn: (e: any) => void, clear?: () => void) => <button className={cx('chip', on && 'on')} onClick={fn}>{icon}<span className="ell">{text}</span>{on && clear && <span className="x" onClick={(e) => { e.stopPropagation(); clear() }}><X size={13} /></span>}</button>
  const day = (n?: number) => ({ 1: L('آخر يوم', 'Past day'), 7: L('آخر أسبوع', 'Past week'), 30: L('آخر شهر', 'Past month'), 365: L('آخر سنة', 'Past year') } as any)[n || 0]
  return <div className="sw-in" onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt((n) => Math.min(rows.length - 1, n + 1)) } if (e.key === 'ArrowUp') { e.preventDefault(); setAt((n) => Math.max(0, n - 1)) } if (e.key === 'Enter' && !(e.target as Element).closest('.chip')) { e.preventDefault(); run(rows[at], e) } }}>
    <div className="sw-q">{busy && !plain ? <Spin size={20} /> : <Search size={20} />}<input autoFocus value={q} dir="auto" onChange={(e) => setQ(e.target.value)} placeholder={L(`ابحث في ${S.ws.name}`, `Search ${S.ws.name}`)} />{q && <button className="ib" aria-label={L('امسح', 'Clear')} onClick={() => setQ('')}><X size={17} /></button>}</div>
    <div className="chips">
      {chip(f.sort, <ArrowUpDown size={14} />, f.sort === 'edited' ? L('آخر تعديل', 'Last edited') : f.sort === 'created' ? L('الأحدث', 'Newest') : L('الأقرب', 'Best match'), (e) => menu(e.currentTarget, [['', L('الأقرب', 'Best match')], ['edited', L('آخر تعديل', 'Last edited')], ['created', L('الأحدث', 'Newest')]].map(([k, t]) => ({ text: t, on: (f.sort || '') === k, f: () => setF({ ...f, sort: k || undefined }) }))))}
      {chip(f.titles, <CaseSensitive size={15} />, L('العنوان بس', 'Title only'), () => setF({ ...f, titles: !f.titles }))}
      {chip(f.by?.length, <User size={14} />, f.by?.length ? (f.by.length === 1 ? nameOf(f.by[0]) : L(`${f.by.length} أشخاص`, `${f.by.length} people`)) : L('مين عملها', 'Created by'), (e) => pop(e.currentTarget, (cl) => <PeoplePick value={f.by || []} close={cl} set={(by) => setF((x) => ({ ...x, by: by.length ? by : undefined }))} />, { w: 280 }), () => setF({ ...f, by: undefined }))}
      {chip(f.in, <Folder size={14} />, f.inName || L('جوه', 'In'), (e) => pop(e.currentTarget, (cl) => <PagePick close={cl} pick={(p) => setF((x) => ({ ...x, in: p.id, inName: p.title || UNTITLED() }))} spaces={S.spaces.map((s) => ({ text: s.name, icon: spaceIcon(s, 18), f: () => setF((x) => ({ ...x, in: s.id, inName: s.name })) }))} />, { w: 300 }), () => setF({ ...f, in: undefined, inName: undefined }))}
      {chip(f.since, <Calendar size={14} />, day(f.since) || L('التاريخ', 'Date'), (e) => menu(e.currentTarget, [1, 7, 30, 365].map((n) => ({ text: day(n), on: f.since === n, f: () => setF({ ...f, since: n }) }))), () => setF({ ...f, since: undefined }))}
      {chip(f.kind, <FileText size={14} />, f.kind === 'db' ? L('جداول', 'Databases') : f.kind === 'page' ? L('صفحات', 'Pages') : L('النوع', 'Type'), (e) => menu(e.currentTarget, [{ text: L('صفحات', 'Pages'), icon: <FileText />, on: f.kind === 'page', f: () => setF({ ...f, kind: 'page' }) }, { text: L('جداول', 'Databases'), icon: <Table2 />, on: f.kind === 'db', f: () => setF({ ...f, kind: 'db' }) }]), () => setF({ ...f, kind: undefined }))}
    </div>
    <div className="sw-l" ref={box}>
      {plain && !!S.recents.length && <h6>{L('فتحتها قريب', 'Recently opened')}</h6>}
      {!plain && !!list?.[0]?.near && <h6>{L('مفيش نتيجة بالظبط. دي الأقرب:', 'No exact match. These come closest:')}</h6>}
      {rows.map((r, i) => r.act ? <div key={'a' + i} className={cx('sr is-act', i === at && 'at', (rows[i - 1] && !rows[i - 1].act) && 'first')} onPointerMove={() => at !== i && setAt(i)} onClick={(e) => run(r, e)}><span className="mic">{r.act.i}</span><span className="sp ell" dir="auto">{r.act.t}</span></div>
        : <div key={r.id} className={cx('sr', i === at && 'at')} onPointerMove={() => at !== i && setAt(i)} onClick={(e) => run(r, e)}>
          <span className="mic"><PIcon icon={r.icon} kind={r.kind} s={20} /></span>
          <span className="sp"><span className="row" style={{ gap: 6 }}><b className="ell" dir="auto">{r.title || UNTITLED()}</b>{!!r.crumbs?.length && <small className="dim ell" dir="auto">{r.crumbs.map((x: string) => x || UNTITLED()).join(' / ')}</small>}</span>{r.snip && <small className="snip" dir="auto"><Hit t={r.snip} /></small>}</span>
          {i === at ? <CornerDownLeft size={15} className="dim flip" /> : <small className="dim num">{ago(r.et)}</small>}
        </div>)}
      {!plain && list && !list.length && <div className="mempty">{L('مفيش نتايج بالكلام ده. جرب كلمة تانية أو شيل فلتر.', 'Nothing matches. Try another word or remove a filter.')}</div>}
    </div>
    <div className="sw-f"><span><kbd>↑↓</kbd> {L('تنقل', 'Move')}</span><span><kbd>↵</kbd> {L('افتح', 'Open')}</span><span><kbd>Ctrl ↵</kbd> {L('تاب جديد', 'New tab')}</span></div>
  </div>
}
