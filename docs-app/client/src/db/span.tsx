// Where a page sits in time, for the calendar and the timeline: reading its dates, changing them, and the pages that have none.
import { CalendarOff, CalendarPlus } from 'lucide-react'
import type { DateVal, Prop, Row } from '../../../shared/types.ts'
import { dateOf } from '../../../shared/engine.ts'
import { DAY, monthName, startOfDay, wallDay, wallTime } from '../../../shared/dates.ts'
import { UNTITLED } from '../store.ts'
import { L, lang } from '../i18n.ts'
import { Ib, menu, PIcon, type Item } from '../ui.tsx'
import { type Vw } from './core.tsx'
import { editCell } from './cells.tsx'
import { newProp } from './propmenu.tsx'
import { viewPop } from './settings.tsx'

export interface Span { s: number; e: number; time: boolean }
export interface Ev extends Span { r: Row; /** First and last day it covers. */ a: number; b: number }
export function spanOf(x: Pick<Vw, 'env'>, r: Row, p: Prop, end?: Prop): Span | null {
  const a = dateOf(p, r, x.env)
  if (!a) return null
  const b = end ? dateOf(end, r, x.env) : null
  return { s: a.s, e: Math.max(a.s, end ? b?.e ?? a.s : a.e), time: a.time }
}
/** The change that puts a page at a new time. What else its date holds, such as a reminder, stays. */
export function spanVals(r: Row, p: Prop, end: Prop | undefined, n: Span): Record<string, any> {
  const f = n.time ? wallTime : wallDay, old = (r.props[p.id] as DateVal) || {}
  if (!end) return { [p.id]: { ...old, s: f(n.s), e: n.e > n.s ? f(n.e) : undefined } }
  return { [p.id]: { ...old, s: f(n.s), e: undefined }, [end.id]: { ...((r.props[end.id] as DateVal) || {}), s: f(n.e), e: undefined } }
}
/** Splits the pages of a view into those with a date, in order, and those without. */
export function datedRows(x: Vw, p: Prop, end?: Prop): { evs: Ev[]; none: Row[] } {
  const evs: Ev[] = [], none: Row[] = []
  for (const r of x.rows) { const s = spanOf(x, r, p, end); if (s) evs.push({ r, ...s, a: startOfDay(s.s), b: startOfDay(s.time && s.e > s.s && s.e % DAY === 0 ? s.e - 1 : s.e) }); else none.push(r) }
  return { evs, none }
}
export const canMove = (x: Vw, p: Prop, end?: Prop) => x.may && p.type === 'date' && (!end || end.type === 'date') && ![p.id, end?.id].some((q) => q && x.d.db.fixed?.includes(q))
export const monthYear = (ms: number) => `${monthName(new Date(ms).getUTCMonth(), lang)} ${new Date(ms).getUTCFullYear()}`

/** The pages with no date yet. Each can be opened or given one. */
export function NoDate({ x, p, rows }: { x: Vw; p: Prop; rows: Row[] }) {
  if (!rows.length) return null
  return <button className="btn sm ghost nod" onClick={(e) => { const a = e.currentTarget; menu(a, () => rows.slice(0, 300).map((r): Item => ({ id: r.id, text: r.title || UNTITLED(), icon: r.icon ? <PIcon icon={r.icon} s={17} /> : <CalendarOff />, f: () => x.open(r.id, null), right: canMove(x, p) ? <Ib className="s" tip={L('حدد تاريخ', 'Set a date')} onClick={(q: any) => { q.stopPropagation(); editCell({ db: x.db, p, r, el: a, may: true, mayDb: x.mayDb, over: false }) }}><CalendarPlus size={15} /></Ib> : undefined })), { w: 290, search: L('ابحث', 'Search') }) }}><CalendarOff size={15} /><span>{L('من غير تاريخ', 'No date')}</span><span className="num">{rows.length}</span></button>
}
/** Shown when the view has no date column to work with. */
export function NeedDate({ x }: { x: Vw }) {
  return <div className="empty"><CalendarPlus size={30} /><h3>{L('العرض ده محتاج عمود تاريخ', 'This view needs a date property')}</h3>{x.mayDb && <div className="row"><button className="btn main" onClick={(e) => newProp(e.currentTarget, x, { done: (p) => { if (p) x.set({ dateProp: p.id }) } })}>{L('ضيف عمود', 'Add a property')}</button><button className="btn" onClick={(e) => viewPop(e.currentTarget, x, 'layout')}>{L('اختار عمود موجود', 'Choose an existing one')}</button></div>}</div>
}
