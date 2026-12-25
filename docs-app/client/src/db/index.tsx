// A database on screen, as a page of its own or inside another page.
import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react'
import { ArrowUpRight, Copy, Link2, MoreHorizontal, PencilLine, Plus, SearchX, Trash2 } from 'lucide-react'
import { schema } from '../../../shared/schema.ts'
import type { View, ViewType } from '../../../shared/types.ts'
import type { Ed } from '../editor/ed.ts'
import { find } from '../editor/pm.ts'
import { call } from '../api.ts'
import { bump, local, putPage, S, setLocal, tryIt, UNTITLED, useT, type DbState } from '../store.ts'
import { L } from '../i18n.ts'
import { copyLink, setTitle } from '../actions.tsx'
import { cx, Edit, Ib, Loading, menu, PIcon, Safe, type Item } from '../ui.tsx'
import { PagePick, pickIcon } from '../pickers.tsx'
import { openPage, setQuery } from '../route.ts'
import { makeView, useDb, useHeld, useRows, type Vw } from './core.tsx'
import { Bar } from './bar.tsx'
import { Board } from './board.tsx'
import { Table } from './table.tsx'

const later = (f: () => Promise<any>, k: string) => lazy(() => f().then((m) => ({ default: m[k] }))) as unknown as ComponentType<{ x: Vw }>
export const SHOW: Record<ViewType, ComponentType<{ x: Vw }>> = {
  table: Table, board: Board,
  list: later(() => import('./list.tsx'), 'ListV'), gallery: later(() => import('./list.tsx'), 'Gallery'), feed: later(() => import('./list.tsx'), 'Feed'),
  calendar: later(() => import('./calendar.tsx'), 'Calendar'), timeline: later(() => import('./timeline.tsx'), 'Timeline'),
  chart: later(() => import('./chart.tsx'), 'ChartV'), map: later(() => import('./map.tsx'), 'MapV'), form: later(() => import('./form.tsx'), 'FormV'), dashboard: later(() => import('./dash.tsx'), 'Dash'),
}
/** The database that was just made, so its name gets the cursor. */
export const freshDb = { id: '' }

export function DbFull({ id, view }: { id: string; view?: string }) {
  return <DbBox db={id} owner={id} page={id} view={view} full />
}
export function DbInline({ ed, id, db, link, fresh }: { ed: Ed; id: string; db: string; link?: boolean; fresh?: boolean }) {
  if (!db) return <Source ed={ed} id={id} open={!!fresh} />
  return <Safe><DbBox db={db} owner={link ? id : db} page={ed.id} mayPage={ed.o.edit && !ed.o.offer} ed={ed} block={id} link={link} /></Safe>
}
/** An empty linked view asks which database it should show. */
function Source({ ed, id }: { ed: Ed; id: string; open: boolean }) {
  const [busy, setBusy] = useState(false)
  const put = (attrs: any) => ed.edit((tr) => { const f = find(tr.doc, id); if (!f) return false; tr.setNodeMarkup(f.pos, undefined, { ...f.node.attrs, ...attrs }); return true })
  const use = async (p: any) => {
    setBusy(true)
    const r = await tryIt(call('db.open', { id: p.id, owner: p.id }))
    const v0: View | undefined = r?.views?.find((v: View) => !v.dash)
    const v = await tryIt(call('view.link', { owner: id, db: p.id, page: ed.id, ...(v0 ? { from: v0.id } : { type: 'table' }) }))
    if (v) { S.views.set(id, [v]); put({ db: p.id, link: true }) }
    setBusy(false)
  }
  const fresh = async () => { setBusy(true); const p = await tryIt(call('page.create', { parent: ed.id, kind: 'db', view: 'table', inline: true, block: false })); if (p) { putPage(p); freshDb.id = p.id; put({ db: p.id, link: false }) } setBusy(false) }
  if (!ed.o.edit || ed.o.offer) return null
  return <div className="dbsrc"><b><bdi>{L('اعرض بيانات من أي جدول؟', 'Which database should this show?')}</bdi></b>{busy ? <Loading /> : <PagePick kind="db" close={() => {}} pick={use} place={L('ابحث عن جدول', 'Search databases')} extra={[{ text: L('جدول جديد فاضي', 'New empty database'), icon: <Plus size={17} />, f: fresh }]} />}</div>
}

interface BoxO { db: string; owner: string; page: string; view?: string; full?: boolean; mayPage?: boolean; ed?: Ed; block?: string; link?: boolean }
function DbBox(o: BoxO) {
  const { d, views, err, n } = useDb(o.db, o.owner)
  const tabs = (views || []).filter((v) => !v.dash)
  if (err && !d) return <div className="broken row"><SearchX size={17} /><bdi>{['not_found'].includes(err.code) ? L('الجدول ده اتمسح أو اتنقل.', 'This database was deleted or moved.') : ['no_access', 'sign_in'].includes(err.code) ? L('ماعندكش صلاحية للجدول ده.', 'You do not have access to this database.') : err.message}</bdi></div>
  if (!d || !views) return <div className="db-wait" />
  // A linked view copied from elsewhere has no views of its own yet: it shows the database's.
  if (!tabs.length && o.owner !== o.db) return <DbBox {...o} owner={o.db} mayPage={false} />
  if (!tabs.length) return <div className="broken"><bdi>{L('مفيش عروض للجدول ده.', 'This database has no views.')}</bdi></div>
  return <DbShown o={o} d={d} tabs={tabs} n={n} />
}
function DbShown({ o, d, tabs, n }: { o: BoxO; d: DbState; tabs: View[]; n: number }) {
  const { owner, full } = o
  const [at, setAt] = useState<string>(() => o.view || local('at:' + owner, '')), [q, setQ] = useState('')
  const v = tabs.find((t) => t.id === (full && o.view ? o.view : at)) || tabs[0]
  const pick = (id: string) => { setAt(id); setLocal('at:' + owner, id); if (full) setQuery({ v: id }, true) }
  useHeld(v.id)
  const x = useRows(makeView({ d, v, owner, page: o.page, inline: !full, q, mayPage: o.mayPage }), n)
  const V = SHOW[v.type] || Table
  const ref = useRef<HTMLDivElement>(null)
  const [bleed, setBleed] = useState(!!full)
  // Wide layouts may use the whole width of the page, unless the block sits in a column or another block.
  useEffect(() => { if (!full && ref.current) setBleed(!ref.current.parentElement?.closest('.col, .kids, .tab, .syncb, td, th, .thr, .hist-p')) }, [])
  const none = !x.rows.length && x.all > 0 && !['form', 'chart', 'dashboard', 'calendar', 'timeline', 'map'].includes(v.type)
  return <div className={cx('dbv', full ? 'full' : 'inl', bleed && 'bleed', 'is-' + v.type)} data-vw={v.id} data-live ref={ref}>
    {!full && x.cfg.showTitle !== false && <Title o={o} d={d} x={x} />}
    <Bar x={x} views={tabs} pick={pick} q={q} setQ={setQ} />
    <Safe key={v.id + v.type}><Suspense fallback={<div className="db-wait" />}><V x={x} /></Suspense></Safe>
    {none && <div className="nores"><span><bdi>{L('مفيش صفحات بالفلتر أو البحث ده.', 'No pages match this filter or search.')}</bdi></span>{(q || x.cfg.quick?.length || x.cfg.filter?.items?.length) && <button className="btn sm line" onClick={() => { setQ(''); x.set({ quick: undefined, filter: undefined }) }}>{L('شيل الفلتر', 'Clear')}</button>}</div>}
  </div>
}
/** The name above a database that sits inside a page. */
function Title({ o, d, x }: { o: BoxO; d: DbState; x: Vw }) {
  useT('page:' + o.db)
  const p = S.pages.get(o.db) || d.page, may = x.mayDb || (x.full && !d.db.settings.locked)
  // A database that was just made starts with the cursor in its name.
  const [fresh] = useState(() => freshDb.id === o.db)
  useEffect(() => { if (fresh) freshDb.id = '' }, [])
  const del = () => { const ed = o.ed!; ed.edit((tr) => { const f = find(tr.doc, o.block!); if (!f) return false; const $p = tr.doc.resolve(f.pos); if ($p.parent.childCount > 1) tr.delete(f.pos, f.pos + f.node.nodeSize); else tr.replaceWith(f.pos, f.pos + f.node.nodeSize, schema.nodes.blk.createAndFill()!); return true }) }
  const items: Item[] = [
    { text: L('افتح كصفحة كاملة', 'Open as full page'), icon: <ArrowUpRight />, f: () => openPage(o.db) },
    { text: L('انسخ اللينك', 'Copy link'), icon: <Link2 />, f: () => { copyLink(o.db) } },
    ...(may && !o.link ? [{ text: L('كرر الجدول', 'Duplicate database'), icon: <Copy />, f: () => { tryIt(call('page.dup', { id: o.db, content: true })) } } as Item] : []),
    ...(may ? [{ text: L('غيّر الأيقونة', 'Edit icon'), icon: <PencilLine />, f: (el) => { const a = el; setTimeout(() => pickIcon(a?.isConnected ? a : null, (icon) => { tryIt(call('page.set', { id: o.db, icon })).then((r) => r && putPage(r)) })) } } as Item] : []),
    ...(o.ed?.o.edit && !o.ed.o.offer ? [{ sep: true } as Item, { text: o.link ? L('شيل العرض من هنا', 'Remove this view') : L('امسح الجدول', 'Delete database'), icon: <Trash2 />, danger: true, f: del } as Item] : []),
  ]
  return <div className="dbt">{p.icon && <button className="dbt-i" disabled={!may} onClick={(e) => pickIcon(e.currentTarget, (icon) => { tryIt(call('page.set', { id: o.db, icon })).then((r) => r && putPage(r)) })}><PIcon icon={p.icon} s={21} /></button>}
    {may && !o.link ? <Edit key={o.db} className="dbt-t" value={p.title} place={L('اسم الجدول', 'Untitled database')} start={fresh} set={(t) => { setTitle(o.db, t); bump('page:' + o.db) }} /> : <button className="dbt-t" onClick={(e) => openPage(o.db, e)}>{o.link && <span className="dbt-l"><ArrowUpRight size={16} /></span>}{p.title || UNTITLED()}</button>}
    <span className="dbt-b"><Ib className="s" tip={L('افتحه كصفحة', 'Open as page')} onClick={(e: any) => openPage(o.db, e)}><ArrowUpRight size={16} /></Ib><Ib className="s" tip={L('خيارات', 'Options')} onClick={(e: any) => menu(e.currentTarget, items, { w: 230 })}><MoreHorizontal size={16} /></Ib></span></div>
}
