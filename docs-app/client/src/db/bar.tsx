// The bar above a database: its views, the tools, and the button that adds a page.
import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpDown, CalendarSync, ChevronDown, Copy, FileText, LayoutPanelTop, Link2, ListFilter, MoreHorizontal, PencilLine, Plus, Search, SlidersHorizontal, Trash2, X, Zap } from 'lucide-react'
import type { View } from '../../../shared/types.ts'
import { call } from '../api.ts'
import { S, tryIt, UNTITLED } from '../store.ts'
import { L } from '../i18n.ts'
import { copyLink } from '../actions.tsx'
import { askText, cx, drag, Ib, menu, MenuOf, PIcon, touch, usePhone, useSize, type Anchor, type Item } from '../ui.tsx'
import { openPage } from '../route.ts'
import { datesOut, dropView, outCal, putView, setDb, tplName, unsaved, type Vw } from './core.tsx'
import { FilterBar, filterMenu, hasRules, sortMenu } from './filter.tsx'
import { newView, pickView, ViewIcon, viewName, viewPop } from './settings.tsx'
import { SyncMark } from '../feedkinds.tsx'

/** A view's settings open beside their own button, so the start of the view stays in sight. */
const setsAt = (v: View, el: Anchor): Anchor => { const near = el instanceof Element ? el.closest('.dbar') : null, b = (near || document).querySelector<HTMLElement>('[data-vset]'); return b?.offsetParent && (near || b.dataset.vset === v.id) ? b : el }
/** The views as tabs. The ones that do not fit go into a list at the end. */
export function Tabs({ x, views, pick, tight }: { x: Vw; views: View[]; pick: (id: string) => void; tight?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [hid, setHid] = useState(0), phone = usePhone(), small = phone || !!tight
  useLayoutEffect(() => {
    const e = box.current
    if (!e) return
    const f = () => {
      const all = [...e.querySelectorAll<HTMLElement>('.vt')], on = e.querySelector<HTMLElement>('.vt.on')
      const out = () => { const t = all.filter((q) => q.offsetParent), top = Math.min(...t.map((q) => q.offsetTop)); return all.filter((q) => !q.offsetParent || q.offsetTop > top + 8) }
      all.forEach((q) => { q.style.order = '' })
      // The open view always shows, even when it is one of those that did not fit.
      if (on && out().includes(on)) on.style.order = '-1'
      setHid(out().length)
    }
    f()
    const o = new ResizeObserver(f)
    o.observe(e)
    return () => o.disconnect()
  }, [views.map((v) => v.id + v.name + v.type).join(), x.v.id, small])
  const items = (v: View, el: Anchor): Item[] => [
    ...(x.mayView ? [{ text: L('غيّر الاسم', 'Rename'), icon: <PencilLine />, f: async () => { const t = await askText({ title: L('اسم العرض', 'View name'), value: v.name, place: viewName({ type: v.type, name: '' }) }); if (t !== null) tryIt(call('view.set', { id: v.id, name: t.trim() })).then((n) => n && putView(n)) } }, { text: L('إعدادات العرض', 'Edit view'), icon: <SlidersHorizontal />, f: () => { pick(v.id); setTimeout(() => viewPop(setsAt(v, el), { ...x, v }), 60) } }] as Item[] : []),
    { text: L('انسخ لينك العرض', 'Copy link to view'), icon: <Link2 />, f: () => { copyLink(x.owner === x.db ? x.db : x.page, x.owner === x.db ? { view: v.id } : { block: x.owner }) } },
    ...(['calendar', 'timeline'].includes(v.type) && datesOut(x, v) ? [{ text: L('المواعيد في تقويمك', 'Dates in your calendar'), icon: <CalendarSync />, f: () => outCal(x, v) }] : []),
    ...(x.mayView ? [{ text: L('كرر العرض', 'Duplicate view'), icon: <Copy />, f: async () => { const n = await tryIt(call('view.dup', { id: v.id })); if (n) { putView(n); pick(n.id) } } }, ...(views.length > 1 ? [{ text: L('امسح العرض', 'Delete view'), icon: <Trash2 />, danger: true, f: () => { dropView(v) } }] : [])] as Item[] : []),
  ]
  const move = (e: React.PointerEvent, v: View) => {
    if (!x.mayView || e.button !== 0) return
    const root = box.current!
    let to = '', after = false
    const clear = () => root.querySelectorAll('.db1,.da1').forEach((q) => q.classList.remove('db1', 'da1'))
    const rt = getComputedStyle(root).direction === 'rtl'
    drag(e, (_x, _y, ev) => { clear(); to = ''; const q = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.vt') as HTMLElement | null; if (!q || !root.contains(q) || q.dataset.v === v.id) return; const b = q.getBoundingClientRect(); after = ev.clientX > b.left + b.width / 2 !== rt; to = q.dataset.v!; q.classList.add(after ? 'da1' : 'db1') }, (ok) => { clear(); if (ok && to) { const l = views.filter((q) => q.id !== v.id); l.splice(l.findIndex((q) => q.id === to) + (after ? 1 : 0), 0, v); S.views.set(x.owner, l); putView(v); tryIt(call('view.set', { id: v.id, ...(after ? { after: to } : { before: to }) })) } }, 6)
  }
  const add = (el: Anchor) => newView(el, { owner: x.owner, db: x.db, page: x.page, done: (v) => { pick(v.id); setTimeout(() => { const t = document.querySelector(`.vt[data-v="${v.id}"]`); if (t && !['form', 'dashboard'].includes(v.type)) viewPop(setsAt(v, t), { ...x, v }, v.type === 'chart' ? 'layout' : 'root') }, 120) } })
  // A phone or a narrow column has room for one tab, so the open view is a button that lists the others.
  if (small) return <div className="vtabs"><button className="vt on" onClick={(e) => { const el = e.currentTarget; menu(el, [...views.map((v): Item => ({ id: v.id, text: viewName(v), icon: <ViewIcon v={v} />, on: v.id === x.v.id, f: () => pick(v.id) })), ...(x.mayView ? [{ sep: true } as Item, { text: L('ضيف عرض', 'Add a view'), icon: <Plus />, f: () => add(el) } as Item, { text: L('العرض المفتوح', 'This view'), icon: <MoreHorizontal />, sub: () => <MenuOf items={items(x.v, el)} />, subW: 220 } as Item] : [])], { w: 250, search: views.length > 10 }) }}><ViewIcon v={x.v} /><span className="ell" dir="auto">{viewName(x.v)}</span>{views.length > 1 && <ChevronDown size={14} />}</button></div>
  return <div className="vtabs"><div className="vtabs-in" ref={box}>{views.map((v) => <button key={v.id} data-v={v.id} className={cx('vt', v.id === x.v.id && 'on')} aria-current={v.id === x.v.id} onPointerDown={(e) => move(e, v)} onClick={(e) => (v.id === x.v.id && !touch && x.mayView ? menu(e.currentTarget, items(v, e.currentTarget), { w: 220 }) : pick(v.id))} onContextMenu={(e) => { e.preventDefault(); menu({ x: e.clientX, y: e.clientY }, items(v, e.currentTarget), { w: 220 }) }}><ViewIcon v={v} s={17} /><span className="ell" dir="auto">{viewName(v)}</span></button>)}</div>
    {!!hid && <button className="btn sm ghost vmore" onClick={(e) => menu(e.currentTarget, views.map((v): Item => ({ id: v.id, text: viewName(v), icon: <ViewIcon v={v} />, on: v.id === x.v.id, f: () => pick(v.id) })), { w: 230, search: views.length > 8 })}><bdi>{L(`كمان ${hid}`, `${hid} more`)}</bdi><ChevronDown size={14} /></button>}
    {x.mayView && <Ib className="vadd" tip={L('ضيف عرض', 'Add a view')} onClick={(e: any) => add(e.currentTarget)}><Plus size={16} /></Ib>}</div>
}

/** The dark button. Its arrow lists the templates a new page can start from. */
export function NewButton({ x }: { x: Vw }) {
  if (!x.mayAdd || x.v.type === 'form' || x.v.type === 'dashboard') return null
  const start = (tpl?: string | null) => x.add({ top: true, open: true, ...(tpl !== undefined ? { tpl } : {}) })
  return <span className="newb"><button onClick={() => start()}>{L('جديد', 'New')}</button><button aria-label={L('القوالب', 'Templates')} onClick={(e) => tplMenu(e.currentTarget, x, start)}><ChevronDown size={15} /></button></span>
}
export function tplMenu(a: Anchor, x: Vw, start: (tpl: string | null) => void) {
  const def = x.d.db.settings.defTpl
  const more = (id: string) => (e: React.MouseEvent) => { e.stopPropagation(); menu(e.currentTarget, [
    { text: L('عدّل القالب', 'Edit template'), icon: <PencilLine />, f: () => openPage(id) },
    { text: def === id ? L('شيله من الأساسي', 'Remove as default') : L('خليه الأساسي', 'Set as default'), icon: <LayoutPanelTop />, f: () => { setDb(x.db, { defTpl: def === id ? null : id }) } },
    { text: L('اعمله لوحده كل فترة', 'Repeat'), icon: <Zap />, f: (el) => { const at = el?.isConnected ? el : a; setTimeout(() => import('./auto.tsx').then((m) => m.repeatPop(at, x.db, id))) } },
    { text: L('كرر', 'Duplicate'), icon: <Copy />, f: () => { tryIt(call('page.dup', { id })) } },
    { text: L('امسح', 'Delete'), icon: <Trash2 />, danger: true, f: () => { tryIt(call('page.trash', { ids: [id] })) } }], { w: 210 }) }
  menu(a, () => [{ head: L(`قوالب ${x.title || UNTITLED()}`, `Templates for ${x.title || UNTITLED()}`) },
    ...x.d.tpls.map((t): Item => ({ id: t.id, text: tplName(t, x.db), icon: <PIcon icon={t.icon} s={17} />, hint: def === t.id ? L('الأساسي', 'Default') : undefined, right: x.mayDb ? <button className="ib s" aria-label={L('خيارات', 'Options')} onClick={more(t.id)}><MoreHorizontal size={15} /></button> : (t as any).opt?.repeat ? <Zap size={14} className="dim" /> : undefined, f: () => start(t.id) })),
    { text: L('صفحة فاضية', 'Empty'), icon: <FileText />, hint: def ? undefined : L('الأساسي', 'Default'), f: () => start(null) },
    ...(x.mayDb ? [{ sep: true } as Item, { text: L('قالب جديد', 'New template'), icon: <Plus />, f: async () => { const r = await tryIt(call('row.add', { db: x.db, isTpl: true, title: '' })); if (r) openPage(r.id) } } as Item] : [])], { w: 280, side: 'bottom-end' })
}

/** One line: views on one side, tools on the other, and the chips under it when they are open. */
export function Bar({ x, views, pick, q, setQ, bare }: { x: Vw; views: View[]; pick: (id: string) => void; q: string; setQ: (q: string) => void; bare?: boolean }) {
  const [find, setFind] = useState(false), [open, setOpen] = useState<Record<string, boolean>>({})
  const { cfg, v } = x, rules = hasRules(x), plain = v.type === 'form', [bar, w] = useSize<HTMLDivElement>(), tight = w > 0 && w < 500
  // Saved rules stay folded behind their lit button; filters put on the bar on purpose, and changes not saved yet, show.
  const chips = open[v.id] ?? !!cfg.quick?.length, setChips = (on: boolean) => setOpen((o) => ({ ...o, [v.id]: on }))
  pickView.f = (o, id) => { if (o === x.owner) pick(id) }
  return <><div className="dbar" ref={bar}><Tabs x={x} views={views} pick={pick} tight={tight} /><span className="sp" />
    <div className="dtools"><SyncMark x={x} />{!plain && <><Ib tip={L('فلتر', 'Filter')} className={cx(!!(cfg.filter?.items?.length || cfg.quick?.length) && 'lit')} onClick={(e: any) => (rules && !(cfg.filter?.items?.length || cfg.quick?.length) ? (setChips(true), filterMenu(e.currentTarget, x)) : rules ? setChips(!chips) : (setChips(true), filterMenu(e.currentTarget, x)))}><ListFilter size={18} /></Ib>
      {!['chart', 'dashboard'].includes(v.type) && <Ib tip={L('ترتيب', 'Sort')} className={cx(!!cfg.sorts?.length && 'lit')} onClick={(e: any) => { setChips(true); sortMenu(e.currentTarget, x) }}><ArrowUpDown size={17} /></Ib>}</>}
      {x.mayDb && !tight && <Ib tip={L('الأتمتة', 'Automations')} className="hide-s" onClick={() => import('./auto.tsx').then((m) => m.autoWin(x.db))}><Zap size={17} /></Ib>}
      {!plain && (find || q ? <span className="dfind"><Search size={15} /><input autoFocus dir="auto" value={q} placeholder={L('ابحث هنا', 'Search here')} onChange={(e) => setQ(e.target.value)} onBlur={() => !q && setFind(false)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setQ(''); setFind(false) } }} /><button className="ib s" aria-label={L('امسح البحث', 'Clear search')} onClick={() => { setQ(''); setFind(false) }}><X size={14} /></button></span> : <Ib tip={L('ابحث في الجدول', 'Search')} onClick={() => setFind(true)}><Search size={17} /></Ib>)}
      <Ib tip={L('إعدادات العرض', 'View settings')} data-vset={v.id} onClick={(e: any) => viewPop(e.currentTarget, x)}><SlidersHorizontal size={17} /></Ib>
      <NewButton x={x} /></div></div>
    {!plain && !bare && (unsaved(v) || (rules && chips)) && <FilterBar x={x} />}</>
}

