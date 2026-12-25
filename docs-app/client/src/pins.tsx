// A table or a page that somebody put on their first page, shown there as it is and worked in from there.
import { Suspense, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { HomePart } from '../../shared/custom.ts'
import type { View } from '../../shared/types.ts'
import { mayEdit, pageDir } from './actions.tsx'
import { homeNow, saveHome } from './custom.ts'
import { ChartV } from './db/chart.tsx'
import { makeView, titleOf, useDb, useHeld, useRows, type Vw } from './db/core.tsx'
import { SHOW } from './db/index.tsx'
import { viewName } from './db/settings.tsx'
import { Table } from './db/table.tsx'
import { Body } from './editor/body.tsx'
import { L } from './i18n.ts'
import { usePage } from './page.tsx'
import { openPage } from './route.ts'
import { S, UNTITLED, useT, type DbState } from './store.ts'
import { suggesting } from './suggested.tsx'
import { cx, Ib, PIcon, Safe } from './ui.tsx'

/** What stands here is gone or closed. The person who put it here is told; anyone who got it from the company sees nothing. */
function Gone({ p, text }: { p: HomePart; text: string }) {
  if (!S.me.prefs.homes?.[S.ws.id]) return null
  return <section className="dw pin-no"><span className="sp"><bdi>{text}</bdi></span><Ib className="s" tip={L('شيله من هنا', 'Remove it from here')} onClick={() => { const h = homeNow(); saveHome({ ...h, parts: h.parts.filter((q) => q.id !== p.id) }) }}><X size={16} /></Ib></section>
}
const Head = ({ icon, kind, title, small, open }: { icon: any; kind: 'db' | 'page'; title: string; small?: string; open: (e: any) => void }) => <header><button className="pin-t" onClick={open} onAuxClick={open} data-tip={L('افتحها', 'Open')}><PIcon icon={icon} kind={kind} s={18} /><b className="ell" dir="auto">{title}</b></button>{small && <small className="ell" dir="auto">{small}</small>}</header>

export function PinView({ p }: { p: HomePart }) {
  const { d, views, err, n } = useDb(p.db!), v = views?.find((q) => q.id === p.view)
  if (err && !d) return <Gone p={p} text={['no_access', 'sign_in'].includes(err.code) ? L('ماعندكش صلاحية للجدول ده.', 'You do not have access to this database.') : L('الجدول ده اتمسح أو اتنقل.', 'This database was deleted or moved.')} />
  if (!d || !views) return <section className="dw"><div className="db-wait" /></section>
  return v ? <Shown d={d} v={v} n={n} /> : <Gone p={p} text={L('العرض ده اتمسح من الجدول.', 'This view was deleted from its database.')} />
}
function Shown({ d, v, n }: { d: DbState; v: View; n: number }) {
  useHeld(v.id)
  const x = useRows(makeView({ d, v, owner: v.db, page: v.db, inline: true }), n) as Vw, V = SHOW[v.type] || Table
  // Rows are worked in from here, but the view itself belongs to its database: what is changed about it here is only for the person looking.
  x.mayView = false; x.open = (id, e) => openPage(id, e)
  const head = <Head icon={d.page?.icon} kind="db" title={titleOf(d.page)} small={viewName(v)} open={(e) => openPage(v.db, e, { view: v.id })} />
  if (v.type === 'dashboard') return <section className="pin-d">{head}<Safe><Suspense fallback={<div className="db-wait" />}><V x={x} /></Suspense></Safe></section>
  return <section className={cx('dw', 'dw-' + v.type)}>{head}<Safe small>{v.type === 'chart' ? <Suspense fallback={<div className="db-wait" />}><ChartV x={x} bare h={250} /></Suspense> : <div className={cx('dbv inl dw-b pin-b', 'is-' + v.type)} data-vw={v.id} data-live><Suspense fallback={<div className="db-wait" />}><V x={x} /></Suspense></div>}</Safe></section>
}
export function PinPage({ p }: { p: HomePart }) {
  const id = p.page!, { p: q, err } = usePage(id, true)
  useT('suggest')
  if (err && !q) return <Gone p={p} text={err.code === 'no_access' ? L('ماعندكش صلاحية للصفحة دي.', 'You do not have access to this page.') : L('الصفحة دي اتمسحت أو اتنقلت.', 'This page was deleted or moved.')} />
  if (q?.trashed) return <Gone p={p} text={L('الصفحة دي في المهملات.', 'This page is in the trash.')} />
  const dir = pageDir(q?.title || '', q)
  return <section className="dw pin-p"><Head icon={q?.icon} kind="page" title={q?.title || UNTITLED()} open={(e) => openPage(id, e)} />
    <div className="pin-in">{q ? <div className={cx('pg', 'f-' + (q.opt.font || 'sans'), q.opt.small && 'small')} dir={dir}><Body id={id} edit={mayEdit(q) && !q.opt.lock} offer={suggesting(id)} comment={false} dir={dir} /></div> : <div className="skel" aria-hidden><i /><i /><i /></div>}</div></section>
}
export const Pin = ({ p }: { p: HomePart }): ReactNode => <Safe small>{p.db ? <PinView p={p} /> : <PinPage p={p} />}</Safe>
