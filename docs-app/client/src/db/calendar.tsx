// The calendar: a month of days, or a week or one day by the hour. Pages move by dragging, and their edges change how long they last.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CalendarSync, ChevronRight, Plus } from 'lucide-react'
import type { Color, Prop, Row } from '../../../shared/types.ts'
import { addMonths, clock, DAY, dayName, fmtDate, hijri, startOfDay, startOfMonth, startOfWeek, wallDay, wallTime } from '../../../shared/dates.ts'
import { UNTITLED, useT } from '../store.ts'
import { L, lang } from '../i18n.ts'
import { cx, drag, Ib, PIcon, pop, Seg, touch, useSize } from '../ui.tsx'
import { ghost } from '../shell.tsx'
import { datesOut, outCal, setVals, useNow, type Vw } from './core.tsx'
import { lookKey } from './board.tsx'
import { CardProps, rowMenu, toneOf } from './groups.tsx'
import { canMove, datedRows, monthYear, NeedDate, NoDate, spanVals, type Ev } from './span.tsx'

const HOUR = 3600000, H = 48
const dnum = (ms: number) => new Date(ms).getUTCDate(), dow = (ms: number) => new Date(ms).getUTCDay()
const hourName = (h: number) => clock(h * HOUR, lang).replace(':00', '')
/** A time in as few letters as it takes, for a narrow column. */
const short = (ms: number, h24?: boolean) => (h24 ? clock(ms, lang, true) : clock(ms, lang).replace(':00', ''))
const weekend = (ms: number) => [5, 6].includes(dow(ms))
type Grab = (e: React.PointerEvent, v: Ev, k: 'move' | 's' | 'e') => void

export function Calendar({ x }: { x: Vw }) {
  const [box, w] = useSize<HTMLDivElement>(), now = useNow(x), today = startOfDay(x.env.now)
  const [at, setAt] = useState(today), [pick, setPick] = useState(today)
  const p = x.props.find((q) => q.id === x.cfg.dateProp) || x.props.find((q) => q.type === 'date')
  const { evs, none } = useMemo(() => { if (!p) return { evs: [], none: [] }; const l = datedRows(x, p); l.evs.sort((m, n) => m.a - n.a || n.b - n.a - (m.b - m.a) || +m.time - +n.time || m.s - n.s); return l }, [x.rows, x.d.db, p?.id])
  if (!p) return <div ref={box}><NeedDate x={x} /></div>
  const mode = x.cfg.calMode || 'month', small = w > 0 && w < 560, may = canMove(x, p), look = lookKey(x) + (p.date?.hijri ? 'h' : '')
  const work = (d: number) => x.cfg.weekends !== false || !weekend(d) || mode === 'day'
  const w0 = startOfWeek(at, x.env.weekStart), m0 = startOfMonth(at)
  const weeks: number[][] = []
  if (mode === 'month') for (let d = startOfWeek(m0, x.env.weekStart); d < addMonths(m0, 1); d += 7 * DAY) weeks.push(Array.from({ length: 7 }, (_, i) => d + i * DAY).filter(work))
  const days = mode === 'day' ? [at] : Array.from({ length: 7 }, (_, i) => w0 + i * DAY).filter(work)
  const go = (n: number) => { const t = mode === 'month' ? addMonths(m0, n) : at + n * (mode === 'week' ? 7 : 1) * DAY; setAt(t); setPick(mode === 'month' && startOfMonth(today) === t ? today : t) }
  const add = (s: string, e?: string) => now.current.add({ props: { [p.id]: { s, ...(e ? { e } : {}) } }, open: true })
  const title = mode === 'month' ? monthYear(at) : mode === 'week' ? fmtDate({ s: wallDay(days[0]), e: wallDay(days[days.length - 1]) }, 0, lang, { fmt: 'full' }) : `${dayName(dow(at), lang)} ${fmtDate({ s: wallDay(at) }, 0, lang, { fmt: 'full' })}`

  /* Which day is under the pointer, whatever is drawn over it. */
  const dayAt = (cx0: number, cy: number): number | null => { for (const q of box.current!.querySelectorAll<HTMLElement>('[data-day]')) { const b = q.getBoundingClientRect(); if (cx0 >= b.left && cx0 < b.right && cy >= b.top && cy < b.bottom) return +q.dataset.day! } return null }
  const lit = (a: number, b: number) => box.current!.querySelectorAll<HTMLElement>('[data-day]').forEach((q) => q.classList.toggle('lit', +q.dataset.day! >= a && +q.dataset.day! <= b))
  const grab: Grab = (e, v, k) => {
    if (e.button || !may) return
    e.stopPropagation()
    const from = dayAt(e.clientX, e.clientY) ?? v.a
    let to = from, g: ReturnType<typeof ghost> | null = null
    const el = (e.currentTarget as Element).closest('.cev')
    const span = (): [number, number] => { const d = to - from; return k === 'move' ? [v.a + d, v.b + d] : k === 's' ? [Math.min(to, v.b), v.b] : [v.a, Math.max(to, v.a)] }
    drag(e, (_x, _y, q) => { if (!g) { g = ghost(v.r.title || UNTITLED()); el?.classList.add('lifted') } if (k === 'move') g.at(q); to = dayAt(q.clientX, q.clientY) ?? to; lit(...span()) }, (ok) => {
      g?.end(); el?.classList.remove('lifted'); lit(1, 0)
      if (!ok || to === from) return
      const [a, b] = span()
      setVals(x.db, [{ id: v.r.id, props: spanVals(v.r, p, undefined, { s: v.s + (a - v.a), e: v.e + (b - v.b), time: v.time }) }])
    }, 4)
  }
  const more = (el: Element, d: number) => pop(el, () => <div className="calmore"><b>{dayName(dow(d), lang)} {fmtDate({ s: wallDay(d) }, x.env.now, lang)}</b><DayList x={now} d={d} evs={evs} p={p} look={look} /></div>, { w: 290 })
  const week = (l: number[], ev: Ev[], lim: number, nums: boolean) => <Week key={l[0]} x={now} p={p} days={l} evs={ev} lim={lim} nums={nums} month={mode === 'month' ? m0 : null} today={today} may={may} look={look} grab={grab} add={add} more={more} />
  const allDay = (v: Ev) => !v.time || v.a !== v.b
  return <div className={cx('cal', 'm-' + mode, small && 'small')} ref={box}>
    <div className="cal-h"><h3 aria-live="polite"><bdi>{title}</bdi></h3><NoDate x={x} p={p} rows={none} /><span className="sp" />
      <Seg value={mode} set={(m) => x.set({ calMode: m })} list={[['month', L('شهر', 'Month')], ['week', L('أسبوع', 'Week')], ['day', L('يوم', 'Day')]]} />
      <span className="cal-n"><Ib tip={L('اللي قبله', 'Previous')} onClick={() => go(-1)}><ChevronRight size={18} className="flip" /></Ib><button className="btn sm ghost" onClick={() => { setAt(today); setPick(today) }}>{L('النهارده', 'Today')}</button><Ib tip={L('اللي بعده', 'Next')} onClick={() => go(1)}><ChevronRight size={18} className="flip2" /></Ib>{datesOut(x, x.v) && <Ib className="cal-o" tip={L('المواعيد في تقويمك', 'Dates in your calendar')} onClick={() => outCal(x, x.v)}><CalendarSync size={17} /></Ib>}</span></div>
    {w > 0 && (mode === 'month' ? small
      ? <><div className="mm" style={{ gridTemplateColumns: `repeat(${weeks[0].length}, 1fr)` }}>{weeks[0].map((d) => <span key={'h' + d} className="mm-h">{dayName(dow(d), lang, true).slice(0, 3)}</span>)}{weeks.flat().map((d) => { const l = evs.filter((v) => v.a <= d && v.b >= d); return <button key={d} data-day={d} className={cx(d === pick && 'on', d === today && 'now', startOfMonth(d) !== m0 && 'out')} onClick={() => setPick(d)}><b className="num">{dnum(d)}</b><span>{l.slice(0, 3).map((v) => <i key={v.r.id} className={'c-' + (toneOf(x, v.r) || 'orange')} />)}</span></button> })}</div>
        <div className="agd"><h4>{dayName(dow(pick), lang)} {fmtDate({ s: wallDay(pick) }, x.env.now, lang)}</h4><DayList x={now} d={pick} evs={evs} p={p} look={look} add={x.mayAdd ? () => add(wallDay(pick)) : undefined} /></div></>
      : <div className="cal-m"><div className="cal-d" style={{ gridTemplateColumns: `repeat(${weeks[0].length}, minmax(0, 1fr))` }}>{weeks[0].map((d) => <span key={d}>{dayName(dow(d), lang)}</span>)}</div>{weeks.map((l) => week(l, evs, x.inline ? 3 : 4, true))}</div>
      : small && mode === 'week' ? <div className="agd">{days.map((d) => <section key={d} data-day={d}><h4 className={cx(d === today && 'now')}>{dayName(dow(d), lang)} {fmtDate({ s: wallDay(d) }, x.env.now, lang)}</h4><DayList x={now} d={d} evs={evs} p={p} look={look} add={x.mayAdd ? () => add(wallDay(d)) : undefined} /></section>)}</div>
        : <div className="cal-w"><div className="cal-d" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>{days.map((d) => <span key={d} className={cx(d === today && 'now')}>{dayName(dow(d), lang)} <b className="num">{dnum(d)}</b>{p.date?.hijri && <small>{hijri(d, lang).replace(/\s\d{4}.*$/, '')}</small>}</span>)}</div>
          <div className="cal-all"><small className="dim">{L('طول اليوم', 'All day')}</small>{week(days, evs.filter(allDay), 6, false)}</div>
          <Hours x={now} p={p} days={days} evs={evs.filter((v) => !allDay(v))} may={may} canAdd={x.mayAdd} look={look} add={add} key={mode} /></div>)}
  </div>
}

/* ---------- a week of days ---------- */
interface WeekP { x: { current: Vw }; p: Prop; days: number[]; evs: Ev[]; lim: number; nums: boolean; month: number | null; today: number; may: boolean; look: string; grab: Grab; add: (s: string) => void; more: (el: Element, d: number) => void }
function Week({ x, p, days, evs, lim, nums, month, today, may, look, grab, add, more }: WeekP) {
  const v = x.current, a = days[0], b = days[days.length - 1], busy: boolean[][] = [], left: number[] = days.map(() => 0)
  const bars: { e: Ev; i: number; n: number; lane: number }[] = []
  for (const e of evs) {
    if (e.b < a || e.a > b) continue
    const i = days.findIndex((d) => d >= e.a), j = days.findLastIndex((d) => d <= e.b)
    if (i < 0 || j < i) continue
    let lane = 0
    while (busy[lane]?.slice(i, j + 1).some(Boolean)) lane++
    ;(busy[lane] ||= days.map(() => false)).fill(true, i, j + 1)
    if (lane < lim) bars.push({ e, i, n: j - i + 1, lane }); else for (let k = i; k <= j; k++) left[k]++
  }
  const cols = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }
  return <div className={cx('wk', nums && 'nums')}>
    <div className="wk-bg" style={cols}>{days.map((d) => <div key={d} data-day={d} className={cx('cday', weekend(d) && 'off', month != null && startOfMonth(d) !== month && 'out', d === today && 'now')} onDoubleClick={() => v.mayAdd && add(wallDay(d))}>{nums && <span className="cday-n num"><bdi>{dnum(d) === 1 ? fmtDate({ s: wallDay(d) }, d, lang) : dnum(d)}</bdi></span>}{nums && p.date?.hijri && <small className="cday-h">{hijri(d, lang).split(' ').slice(0, dnum(d) === 1 || +hijri(d, 'en').match(/\d+/)![0] === 1 ? 2 : 1).join(' ')}</small>}{v.may && !touch && <button className="ib s" aria-label={L('صفحة جديدة في اليوم ده', 'New page on this day')} onClick={() => add(wallDay(d))}><Plus size={15} /></button>}</div>)}</div>
    <div className="wk-ev" style={cols}>{nums && <i style={{ gridRow: 1, gridColumn: 1, height: p.date?.hijri ? 42 : 30 }} />}{bars.map((q) => <CalEv key={q.e.r.id} x={x} v={q.e} r={q.e.r} col={`${q.i + 1} / span ${q.n}`} row={q.lane + 2} from={q.e.a >= days[q.i]} to={q.e.b <= days[q.i + q.n - 1]} may={may} tint={toneOf(v, q.e.r)} look={look} grab={grab} p={p} />)}
      {left.map((n, i) => (n ? <button key={i} className="cal-more" style={{ gridColumn: i + 1, gridRow: lim + 2 }} onClick={(e) => more(e.currentTarget, days[i])}><bdi>{L(`كمان ${n}`, `${n} more`)}</bdi></button> : null))}</div></div>
}
interface EvP { x: { current: Vw }; p: Prop; v: Ev; r: Row; col?: string; row?: number; from?: boolean; to?: boolean; may?: boolean; tint?: Color; look: string; grab?: Grab }
const CalEv = memo(function CalEv({ x, p, v, r, col, row, from = true, to = true, may, tint, grab }: EvP) {
  const q = x.current, props = q.shown.filter((o) => o.type !== 'title' && o.id !== p.id)
  return <div className={cx('cev', tint && 'c-' + tint + ' tinted', !from && 'nos', !to && 'noe')} data-r={r.id} role="button" tabIndex={0} style={{ gridColumn: col, gridRow: row }} onPointerDown={(e) => { if (grab && !(e.target as Element).closest('a,button')) grab(e, v, 'move') }} onClick={(e) => x.current.open(r.id, e)} onAuxClick={(e) => e.button === 1 && x.current.open(r.id, e)}
    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); rowMenu({ x: e.clientX, y: e.clientY }, x.current, [r.id]) }} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) x.current.open(r.id, e) }}>
    <span className="cev-t">{r.icon && <PIcon icon={r.icon} s={15} />}<span className="ell" dir="auto">{r.title || UNTITLED()}</span>{v.time && from && <small className="num">{clock(v.s, lang, p.date?.h24)}</small>}</span>
    {!!props.length && <CardProps props={props} r={r} db={q.db} may={q.may} wrap={q.cfg.wrap === true} />}
    {may && !touch && <>{from && <i className="cev-h hs" onPointerDown={(e) => grab?.(e, v, 's')} />}{to && <i className="cev-h he" onPointerDown={(e) => grab?.(e, v, 'e')} />}</>}</div>
})
/** Everything on one day, one under the other. */
function DayList({ x, d, evs, p, look, add }: { x: { current: Vw }; d: number; evs: Ev[]; p: Prop; look: string; add?: () => void }) {
  useT('db:' + x.current.db)
  const l = evs.filter((v) => v.a <= d && v.b >= d).sort((m, n) => +m.time - +n.time || m.s - n.s)
  return <div className="cal-l">{l.map((v) => <CalEv key={v.r.id} x={x} p={p} v={v} r={v.r} tint={toneOf(x.current, v.r)} look={look} />)}{!l.length && <p className="dim"><bdi>{L('مفيش حاجة في اليوم ده.', 'Nothing on this day.')}</bdi></p>}{add && <button className="addl" onClick={add}><Plus size={16} />{L('صفحة جديدة', 'New page')}</button>}</div>
}

/* ---------- days by the hour ---------- */
interface Block { v: Ev; col: number; n: number; z: number }
/** Pages at the same hour stand side by side. */
function sideBySide(l: Ev[]): Block[] {
  const out: Block[] = []
  let g: Block[] = [], end = -1
  const flush = () => { const n = Math.max(0, ...g.map((q) => q.col)) + 1; for (const q of g) q.n = n; out.push(...g); g = [] }
  for (const v of [...l].sort((m, n) => m.s - n.s || n.e - m.e)) {
    const z = Math.max(v.e, v.s + HOUR / 2)
    if (g.length && v.s >= end) { flush(); end = -1 }
    let c = 0
    while (g.some((q) => q.col === c && q.z > v.s)) c++
    g.push({ v, col: c, n: 1, z }); end = Math.max(end, z)
  }
  flush()
  return out
}
interface HoursP { x: { current: Vw }; p: Prop; days: number[]; evs: Ev[]; may: boolean; canAdd: boolean; look: string; add: (s: string, e?: string) => void }
function Hours({ x, p, days, evs, may, canAdd, look, add }: HoursP) {
  const root = useRef<HTMLDivElement>(null), [g, setG] = useState<{ id: string; s: number; e: number } | null>(null)
  const v = x.current, t = v.env.now, first = evs.filter((e) => days.includes(e.a)).reduce((m, e) => Math.min(m, e.s - e.a), 9 * HOUR)
  useT('minute')
  useLayoutEffect(() => { root.current!.scrollTop = Math.max(0, (first / HOUR - 1) * H) }, [])
  useEffect(() => setG(null), [evs])
  /* The moment under the pointer, to the quarter hour. */
  const timeAt = (cx0: number, cy: number) => { let best = days[0], d = 1e9; for (const q of root.current!.querySelectorAll<HTMLElement>('.hday')) { const b = q.getBoundingClientRect(), k = cx0 < b.left ? b.left - cx0 : cx0 > b.right ? cx0 - b.right : 0; if (k < d) { d = k; best = +q.dataset.day! } } const y = cy - root.current!.querySelector('.hrs-in')!.getBoundingClientRect().top; return best + Math.max(0, Math.min(DAY - HOUR / 4, Math.round((y / H) * 4) * (HOUR / 4))) }
  const edge = (y: number) => { const b = root.current!.getBoundingClientRect(); if (y < b.top + 40) root.current!.scrollTop -= 9; if (y > b.bottom - 40) root.current!.scrollTop += 9 }
  const grab: Grab = (e, q, k) => {
    if (e.button || !may) return
    e.stopPropagation()
    const len = Math.max(q.e - q.s, 0), off = timeAt(e.clientX, e.clientY) - q.s
    let n = { s: q.s, e: q.e }
    drag(e, (_x, _y, ev) => { edge(ev.clientY); const at = timeAt(ev.clientX, ev.clientY); n = k === 'move' ? { s: at - off, e: at - off + len } : { s: q.s, e: Math.max(q.s + HOUR / 4, q.a + (at % DAY)) }; if (k === 'move') { const d = startOfDay(at); n.s = Math.max(d, Math.min(d + DAY - HOUR / 4, n.s)); n.e = n.s + len } setG({ id: q.r.id, ...n }) }, (ok) => { if (!ok || (n.s === q.s && n.e === q.e)) return setG(null); setVals(v.db, [{ id: q.r.id, props: spanVals(q.r, p, undefined, { ...n, time: true }) }]) }, 4)
  }
  const draw = (e: React.PointerEvent) => {
    if (e.button || !canAdd || touch || p.type !== 'date' || (e.target as Element).closest('.cev')) return
    const a = timeAt(e.clientX, e.clientY); let n = { s: a, e: a + HOUR }
    drag(e, (_x, _y, ev) => { edge(ev.clientY); const b = startOfDay(a) + (timeAt(ev.clientX, ev.clientY) % DAY); n = { s: Math.min(a, b), e: Math.max(a, b, Math.min(a, b) + HOUR / 4) }; setG({ id: '+', ...n }) }, (ok) => { setG(null); if (ok) add(wallTime(n.s), wallTime(n.e)) }, 5)
  }
  const place = (s: number, e: number, d: number) => ({ top: ((s - d) / HOUR) * H, height: Math.max(22, ((Math.max(e, s + HOUR / 2) - s) / HOUR) * H - 2) })
  return <div className="hrs" ref={root}><div className="hrs-in" style={{ height: 24 * H, ['--h' as any]: H + 'px' }}><div className="hrs-t">{Array.from({ length: 23 }, (_, i) => <span key={i} style={{ top: (i + 1) * H }}>{hourName(i + 1)}</span>)}</div>
    {days.map((d) => <div key={d} className={cx('hday', weekend(d) && 'off')} data-day={d} onPointerDown={draw} onDoubleClick={(e) => { if (canAdd && !(e.target as Element).closest('.cev')) { const s = Math.floor(timeAt(e.clientX, e.clientY) / (HOUR / 2)) * (HOUR / 2); add(wallTime(s), wallTime(s + HOUR)) } }}>
      {sideBySide(evs.filter((q) => q.a === d && q.r.id !== g?.id)).map((b) => <div key={b.v.r.id} className="hev" style={{ ...place(b.v.s, b.v.e, d), insetInlineStart: `${(b.col / b.n) * 100}%`, width: `calc(${100 / b.n}% - 3px)` }}><CalEv x={x} p={p} v={b.v} r={b.v.r} tint={toneOf(v, b.v.r)} look={look} grab={may ? grab : undefined} />{may && <i className="hev-h" onPointerDown={(e) => grab(e, b.v, 'e')} />}</div>)}
      {g && startOfDay(g.s) === d && <div className="hev is-ghost" style={{ ...place(g.s, g.e, d), insetInlineStart: 0, width: 'calc(100% - 3px)' }}><div className="cev"><span className="cev-t"><span className="ell">{g.id === '+' ? L('صفحة جديدة', 'New page') : evs.find((q) => q.r.id === g.id)?.r.title}</span></span><small className="num">{short(g.s, p.date?.h24)} – {short(g.e, p.date?.h24)}</small></div></div>}
      {startOfDay(t) === d && <i className="hnow" style={{ top: ((t - d) / HOUR) * H }} />}</div>)}</div></div>
}
