// How much something is opened, day by day. The same picture for one page and for the whole workspace.
import { useEffect, useMemo, useState } from 'react'
import { call } from './api.ts'
import { ago, count, L, lang } from './i18n.ts'
import { Plot, SLOTS } from './plot.tsx'
import { nameOf, oops } from './store.ts'
import { Face, Loading, Seg } from './ui.tsx'

const num = (n: number) => n.toLocaleString('en')
export const viewsOf = (n: number) => count(n, ['مرة', 'مرتين', 'مرات', 'مرة'], ['view', 'views'])
export function Daily({ days, rows, h = 190 }: { days: number; rows: { d: string; views: number; uniq?: number }[]; h?: number }) {
  const p = useMemo(() => {
    const at = new Map(rows.map((r) => [r.d, r])), loc = lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'
    const list = Array.from({ length: days }, (_, i) => new Date(Date.now() - (days - 1 - i) * 864e5))
    return { cats: list.map((d) => ({ key: d.toISOString().slice(0, 10), name: d.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' }), s: d.toLocaleDateString(loc, { day: 'numeric', month: 'short' }) })), v: [list.map((d) => at.get(d.toISOString().slice(0, 10))?.views || 0)] }
  }, [days, rows])
  return <Plot kind={days > 31 ? 'line' : 'column'} area cats={p.cats} series={[{ key: 'v', name: L('مرات الفتح', 'Views'), c: SLOTS[0] }]} v={p.v} h={h} fmt={num} whole name={L('مرات الفتح كل يوم', 'Views per day')} legend={false} />
}
export const DAYS = (): [string, string][] => [['7', L('7 أيام', '7 days')], ['28', L('28 يوم', '28 days')], ['90', L('90 يوم', '90 days')]]

/** Who opened a page, and when. */
export function PageViews({ id }: { id: string }) {
  const [days, setDays] = useState('28'), [d, setD] = useState<any>(null)
  useEffect(() => { let on = true; call('page.stats', { id, days: +days }).then((r) => on && setD(r), oops); return () => { on = false } }, [id, days])
  if (!d) return <Loading />
  return <div className="side-l pv-l"><Seg value={days} set={setDays} list={DAYS()} />
    <div className="tiles">{[[L('مرات الفتح', 'Views'), d.views], [L('ناس فتحوها', 'People'), d.uniq], ...(d.web ? [[L('من على الويب', 'From the web'), d.web]] : [])].map(([t, n]) => <div key={t}><small>{t}</small><b className="num">{num(n)}</b></div>)}</div>
    {!!d.views && <Daily days={+days} rows={d.days} h={150} />}
    {!!d.who.length && <><h4>{L('مين فتحها', 'Who opened it')}</h4>{d.who.map((x: any) => <div className="who" key={x.u}><Face id={x.u} s={28} /><div className="sp"><b dir="auto">{nameOf(x.u)}</b><small>{ago(x.at)}</small></div><small className="dim num">{viewsOf(x.n)}</small></div>)}</>}
    <p className="dim">{L('اللي اختار يخفي مشاهداته من الإعدادات اسمه مش بيظهر هنا.', 'People who hide their page views in settings are not named here.')}</p></div>
}
