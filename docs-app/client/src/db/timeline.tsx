// The timeline: pages as bars along the days. Bars move and stretch by dragging, and arrows join pages that wait for each other.
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Unlink } from 'lucide-react'
import type { Color, Prop, Row, ViewCfg } from '../../../shared/types.ts'
import { addMonths, clock, DAY, dayName, fmtDate, monthName, startOfDay, startOfMonth, startOfWeek, startOfYear, wallDay, wallTime } from '../../../shared/dates.ts'
import { local, setLocal, UNTITLED, useT } from '../store.ts'
import { L, lang } from '../i18n.ts'
import { cx, drag, Ib, menu, PIcon, touch, useSize } from '../ui.tsx'
import { setVals, useNow, type Vw } from './core.tsx'
import { lookKey } from './board.tsx'
import { CardProps, dragRows, dropInto, GrpHead, propsFor, rowMenu, RowTitle, toneOf } from './groups.tsx'
import { flipSub, layout, More, openSubs, type Line } from './table.tsx'
import { canMove, monthYear, NeedDate, NoDate, spanOf, spanVals, type Span } from './span.tsx'

type Zoom = NonNullable<ViewCfg['zoom']>
const HOUR = 3600000, RH = 42, GH = 46, AH = 38
const PX: Record<Zoom, number> = { hours: 1440, day: 190, week: 112, biweek: 62, month: 37, quarter: 13, year: 4.2 }
/** How long a page lasts when its place is chosen with one press. */
const LONG: Record<Zoom, number> = { hours: HOUR, day: DAY, week: DAY, biweek: 2 * DAY, month: 3 * DAY, quarter: 7 * DAY, year: 30 * DAY }
const ZOOMS: [Zoom, string, string][] = [['hours', 'ساعات', 'Hours'], ['day', 'يوم', 'Day'], ['week', 'أسبوع', 'Week'], ['biweek', 'أسبوعين', '2 weeks'], ['month', 'شهر', 'Month'], ['quarter', 'ربع سنة', 'Quarter'], ['year', 'سنة', 'Year']]
interface Tick { t: number; n: number; text: string; off?: boolean; big?: boolean }
function ticks(z: Zoom, a: number, b: number, ws: number): { up: Tick[]; low: Tick[] } {
  const up: Tick[] = [], low: Tick[] = [], num = (t: number) => new Date(t).getUTCDate(), dow = (t: number) => new Date(t).getUTCDay()
  if (z === 'hours') {
    for (let t = Math.floor(a / HOUR) * HOUR; t < b; t += HOUR) low.push({ t, n: HOUR, text: clock(t, lang).replace(':00', '') })
    for (let t = startOfDay(a); t < b; t += DAY) up.push({ t, n: DAY, text: `${dayName(dow(t), lang)} ${fmtDate({ s: wallDay(t) }, 0, lang, { fmt: 'full' })}` })
    return { up, low }
  }
  if (z === 'year') { for (let t = startOfMonth(a); t < b; t = addMonths(t, 1)) low.push({ t, n: addMonths(t, 1) - t, text: monthName(new Date(t).getUTCMonth(), lang, true) }); for (let t = startOfYear(a); t < b; t = addMonths(t, 12)) up.push({ t, n: addMonths(t, 12) - t, text: String(new Date(t).getUTCFullYear()) }); return { up, low } }
  if (z === 'quarter') for (let t = startOfWeek(a, ws); t < b; t += 7 * DAY) low.push({ t, n: 7 * DAY, text: String(num(t)) })
  else for (let t = startOfDay(a); t < b; t += DAY) low.push({ t, n: DAY, text: PX[z] > 100 ? `${dayName(dow(t), lang)} ${num(t)}` : PX[z] > 60 ? `${dayName(dow(t), lang, true).replace(/^ال/, '').slice(0, 3)} ${num(t)}` : String(num(t)), off: [5, 6].includes(dow(t)), big: dow(t) === ws })
  for (let t = startOfMonth(a); t < b; t = addMonths(t, 1)) up.push({ t, n: addMonths(t, 1) - t, text: monthYear(t) })
  return { up, low }
}
/** A line made of straight pieces with soft corners. */
function elbow(p: [number, number][]): string {
  let d = `M${p[0][0]} ${p[0][1]}`
  for (let i = 1; i < p.length - 1; i++) {
    const [x, y] = p[i], [ax, ay] = p[i - 1], [bx, by] = p[i + 1], r = Math.min(7, Math.hypot(x - ax, y - ay) / 2, Math.hypot(bx - x, by - y) / 2)
    const u = (qx: number, qy: number) => { const l = Math.hypot(qx - x, qy - y) || 1; return `${x + ((qx - x) / l) * r} ${y + ((qy - y) / l) * r}` }
    d += `L${u(ax, ay)}Q${x} ${y} ${u(bx, by)}`
  }
  return d + `L${p[p.length - 1][0]} ${p[p.length - 1][1]}`
}
type Drag = { id: string } & Span
type Kind = 'move' | 's' | 'e'

export function Timeline({ x }: { x: Vw }) {
  const [box, w] = useSize<HTMLDivElement>(), body = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), inn = useRef<HTMLDivElement>(null), gh = useRef<HTMLDivElement>(null), wire = useRef<SVGPathElement>(null)
  const now = useNow(x), { cfg, env } = x, today = env.now
  useT('minute')
  const p = x.props.find((q) => q.id === cfg.dateProp) || x.props.find((q) => q.type === 'date'), end = x.props.find((q) => q.id === cfg.endProp && q.id !== p?.id)
  const z: Zoom = cfg.zoom && PX[cfg.zoom] ? cfg.zoom : 'month', px = PX[z] / DAY
  const [more, setMore] = useState<Record<string, number>>({}), [ext, setExt] = useState([0, 0]), [at, setAt] = useState(0), [mv, setMv] = useState<Drag | null>(null), [, re] = useState(0), [tw, setTw] = useState(() => local('tlw:' + x.v.id, 236))
  const side = cfg.tlTable === false || (w > 0 && w < 640) ? 0 : tw
  const nest = !!x.d.db.settings.sub && (cfg.subItems || 'nested') === 'nested', subs = nest ? openSubs(x.v.id) : new Set<string>(), subKey = [...subs].join()
  const blocks = useMemo(() => layout({ ...x, cfg: { ...cfg, limit: Math.max(cfg.limit || 50, 60) } } as Vw, subs, more), [x.rows, x.d.db, JSON.stringify([cfg.group, cfg.subItems, cfg.limit]), subKey, more])
  const spans = useMemo(() => { const m = new Map<string, Span>(); if (p) for (const r of x.rows) { const s = spanOf(x, r, p, end); if (s) m.set(r.id, s) } return m }, [x.rows, x.d.db, p?.id, end?.id])
  const none = useMemo(() => x.rows.filter((r) => !spans.has(r.id)), [spans])
  // The days that can be reached: everything that has a date, some room around today, and more when someone keeps going.
  const room = Math.max(w, 900) / px
  const [lo, hi] = useMemo(() => { let a = today - room * 1.2, b = today + room * 1.8; for (const s of spans.values()) { a = Math.min(a, s.s - room * 0.7); b = Math.max(b, s.e + room * 0.7) } return [startOfWeek(a - ext[0] * room, env.weekStart), startOfDay(b + ext[1] * room)] }, [spans, z, ext, w > 0, startOfDay(today)])
  const full = (hi - lo) * px, rt = !!box.current && getComputedStyle(box.current).direction === 'rtl', dir = rt ? -1 : 1
  const X = (t: number) => (t - lo) * px
  const pos = () => Math.abs(body.current?.scrollLeft || 0), view = Math.max(0, w - side)
  const to = (v: number, soft?: boolean) => { body.current?.scrollTo({ left: dir * Math.max(0, v), behavior: soft ? 'smooth' : 'auto' }) }
  /* The moment in the middle of the screen stays there when the zoom or the first day changes. */
  const mid = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (!w || !p) return
    if (mid.current == null) { let t = today + room * 0.22; const l = [...spans.values()], a = today - room * 0.28, b = a + room; if (l.length && !l.some((s) => s.e > a && s.s < b)) { const n = l.reduce((q, s) => (Math.abs(s.s - today) < Math.abs(q.s - today) ? s : q)); t = n.s + room * 0.3 } mid.current = t }
    to(X(mid.current) - view / 2); setAt(pos())
  }, [z, lo, w > 0, side > 0])
  const roll = () => {
    const s = pos()
    if (head.current) head.current.scrollLeft = body.current!.scrollLeft
    mid.current = lo + (s + view / 2) / px
    if (s < 90 && ext[0] < 12) setExt([ext[0] + 1, ext[1]]); else if (s + w > full + side - 90 && ext[1] < 12) setExt([ext[0], ext[1] + 1])
    setAt(s)
  }
  const a = lo + at / px, b = a + view / px
  const coarse = Math.floor(at / 400)
  const tk = useMemo(() => ticks(z, Math.max(lo, lo + (coarse * 400 - 500) / px), Math.min(hi, lo + (coarse * 400 + 900 + view) / px), env.weekStart), [z, lo, hi, coarse, view, env.weekStart])
  if (!p) return <div ref={box}><NeedDate x={x} /></div>

  const may = canMove(x, p, end), look = lookKey(x) + z, dep = cfg.arrows !== 'off' ? x.d.db.settings.dep : undefined, mayDep = may && !!x.d.db.settings.dep && !touch
  const timeAt = (cx0: number) => { const q = inn.current!.getBoundingClientRect(); return lo + ((rt ? q.right - cx0 : cx0 - q.left) - side) / px }
  const snap = (t: number, time: boolean) => (time && px * DAY > 100 ? Math.round(t / (HOUR / 4)) * (HOUR / 4) : Math.round(t / DAY) * DAY)
  const edge = (cx0: number) => { const q = body.current!.getBoundingClientRect(), l = q.left + (rt ? 0 : side), r = q.right - (rt ? side : 0); if (cx0 < l + 36) body.current!.scrollLeft -= 12; if (cx0 > r - 36) body.current!.scrollLeft += 12 }
  const fns = useRef<BarFns>(null as any)
  const here = { grab: (e: React.PointerEvent, r: Row, k: Kind) => {
    const s = spans.get(r.id)
    if (e.button || !may || !s) return
    e.stopPropagation()
    const from = timeAt(e.clientX), whole = s.time ? 0 : DAY
    let n: Span = s
    drag(e, (_x, _y, q) => { edge(q.clientX); const d = timeAt(q.clientX) - from; if (k === 'move') { const st = snap(s.s + d, s.time); n = { ...s, s: st, e: st + (s.e - s.s) } } else if (k === 's') n = { ...s, s: Math.min(snap(s.s + d, s.time), s.e) }; else n = { ...s, e: Math.max(snap(s.e + whole + d, s.time) - whole, s.s) }; setMv({ id: r.id, ...n }) }, (ok) => { setMv(null); if (ok && (n.s !== s.s || n.e !== s.e)) setVals(x.db, [{ id: r.id, props: spanVals(r, p, end, n) }]) }, touch ? 9 : 3)
  }, link: (e: React.PointerEvent, r: Row) => {
    e.stopPropagation()
    const q = inn.current!.getBoundingClientRect(), d0 = (e.currentTarget as Element).getBoundingClientRect(), sx = d0.left + d0.width / 2 - (rt ? q.right : q.left), sy = d0.top + d0.height / 2 - q.top
    let on: Element | null = null
    drag(e, (_x, _y, ev) => { edge(ev.clientX); const c = inn.current!.getBoundingClientRect(); wire.current!.setAttribute('d', `M${sx} ${sy}L${ev.clientX - (rt ? c.right : c.left)} ${ev.clientY - c.top}`); on?.classList.remove('aim'); on = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.tlr[data-r]') || null; if ((on as HTMLElement)?.dataset.r === r.id) on = null; on?.classList.add('aim') }, (ok) => { wire.current!.removeAttribute('d'); on?.classList.remove('aim'); const id = (on as HTMLElement | null)?.dataset.r; const k = x.d.db.settings.dep!.blocking, old = (r.props[k] as string[]) || []; if (ok && id && !old.includes(id)) setVals(x.db, [{ id: r.id, props: { [k]: [...old, id] } }]) }, 3)
  }, order: (e: React.PointerEvent, r: Row) => { const from = (e.currentTarget as Element).closest<HTMLElement>('[data-g]')!.dataset.g; dragRows(e, now.current, [r.id], { root: body.current!, sel: '.tlr[data-r]', label: r.title || UNTITLED(), done: (s) => dropInto(now.current, s.ids, s, [[now.current.cfg.group, s.group, from]]) }) },
  flip: (id: string) => { flipSub(now.current.v.id, id); re((n) => n + 1) }, jump: (r: Row, t: number) => to(X(t) - view * (t < a ? 0.12 : 0.6), true) }
  fns.current = here
  const f = useRef<BarFns>({ grab: (...q) => fns.current.grab(...q), link: (...q) => fns.current.link(...q), order: (...q) => fns.current.order(...q), flip: (q) => fns.current.flip(q), jump: (...q) => fns.current.jump(...q) }).current

  /* An empty lane shows where the page would go, and a press puts it there. */
  const laneOf = (e: React.PointerEvent | React.MouseEvent) => { const l = (e.target as Element).closest('.tl-l') as HTMLElement | null; return l && l.dataset.none != null ? l : null }
  const start = (e: { clientX: number }) => (z === 'hours' ? Math.floor(timeAt(e.clientX) / (HOUR / 2)) * (HOUR / 2) : startOfDay(timeAt(e.clientX)))
  const hover = (e: React.PointerEvent) => { const l = !touch && !mv && laneOf(e), g = gh.current!; if (!l || document.body.classList.contains('dragging')) { g.style.display = 'none'; return } const s = start(e); g.style.display = 'flex'; g.style.top = l.getBoundingClientRect().top - inn.current!.getBoundingClientRect().top + 5 + 'px'; g.style.insetInlineStart = side + X(s) + 'px'; g.style.width = LONG[z] * px + 'px' }
  const put = async (e: React.MouseEvent) => {
    const l = laneOf(e)
    if (!l || !may) return
    gh.current!.style.display = 'none'
    const s = start(e), time = z === 'hours', n: Span = { s, e: s + LONG[z] - (time ? 0 : DAY), time }, id = l.closest<HTMLElement>('.tlr')!.dataset.r
    if (id) { const r = x.rows.find((q) => q.id === id)!; setVals(x.db, [{ id, props: spanVals(r, p, end, n) }]) } else { const k = l.closest<HTMLElement>('[data-g]')!.dataset.g; add(k, n) }
  }
  const add = (k: string | undefined, n?: Span) => x.add({ props: { ...propsFor(x, [[cfg.group, k === '*' ? undefined : k]]), ...(may ? spanVals({ props: {} } as Row, p, end, n || { s: startOfDay(today), e: startOfDay(today) + Math.max(0, LONG[z === 'hours' ? 'day' : z] - DAY), time: false }) : {}) }, open: true })

  /* Arrows run from the end of a page to the start of the one that waits for it. */
  const ys = new Map<string, number>()
  let y = 0
  for (const q of blocks) { if (q.g) y += GH; if (q.shut) continue; for (const l of q.lines) { if (!ys.has(l.r.id)) ys.set(l.r.id, y + RH / 2); y += RH } if (q.left) y += AH; if (x.mayAdd) y += AH }
  const sp = (id: string) => (mv?.id === id ? mv : spans.get(id)), stop = (s: Span) => (s.time ? Math.max(s.e, s.s + HOUR / 2) : s.e + DAY)
  const wires: { k: string; from: string; to: string; d: string; bad: boolean; tip: string }[] = []
  if (dep) for (const [id, y1] of ys) { const s1 = sp(id), r = x.d.rows.get(id); if (!s1 || !r) continue; for (const t of (r.props[dep.blocking] as string[]) || []) { const s2 = sp(t), y2 = ys.get(t); if (!s2 || y2 == null) continue; const x1 = side + X(stop(s1)), x2 = side + X(s2.s), g = 11, pts: [number, number][] = x2 - x1 > 2 * g ? [[x1, y1], [x1 + g, y1], [x1 + g, y2], [x2 - 2, y2]] : [[x1, y1], [x1 + g, y1], [x1 + g, y1 + (y2 > y1 ? RH / 2 : -RH / 2)], [x2 - g, y1 + (y2 > y1 ? RH / 2 : -RH / 2)], [x2 - g, y2], [x2 - 2, y2]]; wires.push({ k: id + t, from: id, to: t, d: elbow(pts.map(([m, n]) => [m * dir, n])), bad: stop(s1) > s2.s, tip: '' }) } }
  const unlink = (e: React.MouseEvent, q: { from: string; to: string }) => { if (!mayDep) return; const r = x.d.rows.get(q.from)!; menu({ x: e.clientX, y: e.clientY }, [{ text: L('شيل الاعتماد', 'Remove dependency'), icon: <Unlink />, danger: true, f: () => { setVals(x.db, [{ id: q.from, props: { [dep!.blocking]: ((r.props[dep!.blocking] as string[]) || []).filter((o) => o !== q.to) } }]) } }]) }
  const tip = mv && (() => { const i = ys.get(mv.id); return i == null ? null : <div className="tl-tip num" style={{ top: i - RH / 2 - 21, insetInlineStart: side + X(mv.s) }}>{fmtDate(mv.time ? { s: wallTime(mv.s), e: wallTime(mv.e) } : { s: wallDay(mv.s), e: wallDay(mv.e) }, env.now, lang)}</div> })()
  const cell = (q: Tick, cls: string) => <span key={q.t} className={cx(cls, q.off && 'off', q.big && 'big', q.t <= today && today < q.t + q.n && 'now')} style={{ insetInlineStart: side + X(q.t), width: q.n * px }}><b style={{ insetInlineStart: side + 9 }}>{q.text}</b></span>
  return <div className={cx('tln', 'z-' + z, side ? 'has-t' : 'no-t')} ref={box}>
    <div className="cal-h"><h3>{w > 0 && monthYear((a + b) / 2)}</h3><NoDate x={x} p={p} rows={none} /><span className="sp" />
      <button className="btn sm" onClick={(e) => menu(e.currentTarget, ZOOMS.map(([k, ar, en]) => ({ text: L(ar, en), on: k === z, f: () => x.set({ zoom: k }) })))}>{L(...(ZOOMS.find((q) => q[0] === z)!.slice(1) as [string, string]))}<ChevronRight size={14} className="down" /></button>
      <span className="cal-n"><Ib tip={L('اللي قبله', 'Earlier')} onClick={() => to(pos() - view * 0.7, true)}><ChevronRight size={18} className="flip" /></Ib><button className="btn sm ghost" onClick={() => to(X(today) - view * 0.28, true)}>{L('النهارده', 'Today')}</button><Ib tip={L('اللي بعده', 'Later')} onClick={() => to(pos() + view * 0.7, true)}><ChevronRight size={18} className="flip2" /></Ib></span></div>
    <div className="tl-hd" ref={head}><div style={{ width: side + full }}>{!!side && <div className="tl-c" style={{ width: side }}><span className="mut ell">{x.props.find((q) => q.type === 'title')?.name}</span><i className="tl-w" onPointerDown={(e) => { const w0 = tw; let n = tw; drag(e, (dx) => { n = Math.max(130, Math.min(560, w0 + dx * dir)); setTw(n) }, () => setLocal('tlw:' + x.v.id, n)) }} /></div>}{tk.up.map((q) => cell(q, 'tl-u'))}{tk.low.map((q) => cell(q, 'tl-d'))}</div></div>
    <div className="tl-b" ref={body} onScroll={roll} onPointerMove={hover} onPointerLeave={() => { gh.current!.style.display = 'none' }} onClick={put}><div className="tl-in" ref={inn} style={{ width: side + full }}>
      <div className="tl-bg" aria-hidden>{tk.low.map((q) => (q.off || z !== 'month' || q.big ? <i key={q.t} className={cx(q.off && 'off', (z !== 'month' || q.big) && 'ln')} style={{ insetInlineStart: side + X(q.t), width: q.n * px }} /> : null))}{today > lo && today < hi && <i className="tl-now" style={{ insetInlineStart: side + X(z === 'hours' || z === 'day' ? today : startOfDay(today) + DAY / 2) }} />}</div>
      {blocks.map((q) => { const k = q.g?.key ?? '*'; return <section key={k} data-g={k}>
        {q.g && <div className="tl-g"><GrpHead x={x} g={q.g} shut={q.shut} add={() => add(k)} /></div>}
        {!q.shut && <>{q.lines.map((l) => { const s = sp(l.r.id), z1 = s ? stop(s) : 0; return <TRow key={l.key} x={now} l={l} r={l.r} open={l.open} kids={l.kids} depth={l.depth} nest={nest} side={side} s={s} l0={s ? X(s.s) : 0} w0={s ? Math.max(6, (z1 - s.s) * px) : 0} far={!s ? 0 : z1 < a ? -1 : s.s > b ? 1 : 0} may={may} dep={mayDep} tint={toneOf(x, l.r)} look={look} drag={mv?.id === l.r.id} p={p} end={end} f={f} full={full} /> })}
          {q.left > 0 && <div className="tl-a"><div><More n={q.left} auto={false} on={() => setMore({ ...more, [k]: (more[k] || Math.max(cfg.limit || 50, 60)) + 60 })} /></div></div>}
          {x.mayAdd && <div className="tlr tl-a"><div style={side ? { width: side } : undefined}><button className="addl" onClick={(e) => { e.stopPropagation(); add(k) }}><Plus size={16} />{L('صفحة جديدة', 'New page')}</button></div>{may && <div className="tl-l" data-none="" style={{ width: full }} />}</div>}</>}</section> })}
      <svg className="tl-w1" aria-hidden><defs><marker id={'ah' + x.v.id} viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1L7 4L1 7" /></marker></defs>{wires.map((q) => <g key={q.k} className={cx(q.bad && 'bad')} onClick={(e) => { e.stopPropagation(); unlink(e, q) }}><path className="hit" d={q.d} /><path d={q.d} markerEnd={`url(#ah${x.v.id})`} /></g>)}<path ref={wire} className="live" /></svg>
      {tip}<div className="tl-gh" ref={gh}><Plus size={14} /></div></div></div>
  </div>
}
interface BarFns { grab: (e: React.PointerEvent, r: Row, k: Kind) => void; link: (e: React.PointerEvent, r: Row) => void; order: (e: React.PointerEvent, r: Row) => void; flip: (id: string) => void; jump: (r: Row, t: number) => void }
interface TRowP { x: { current: Vw }; l: Line; r: Row; open: boolean; kids: number; depth: number; nest: boolean; side: number; s?: Span; l0: number; w0: number; far: number; may: boolean; dep: boolean; tint?: Color; look: string; drag: boolean; p: Prop; end?: Prop; f: BarFns; full: number }
const TRow = memo(function TRow({ x, r, open, kids, depth, nest, side, s, l0, w0, far, may, dep, tint, drag: on, p, end, f, full }: TRowP) {
  const v = x.current, props = v.shown.filter((q) => q.type !== 'title' && q.id !== p.id && q.id !== end?.id)
  // A name that does not fit inside its bar stands beside it.
  const txt = useRef<HTMLSpanElement>(null), [out, setOut] = useState(false)
  useLayoutEffect(() => { if (txt.current) setOut(txt.current.offsetWidth > w0 + (out ? -10 : 1)) }, [r, w0, props.length])
  const menuAt = (e: React.MouseEvent) => { if (touch) return; e.preventDefault(); rowMenu({ x: e.clientX, y: e.clientY }, x.current, [r.id]) }
  return <div className={cx('tlr', on && 'on')} data-r={r.id} onContextMenu={menuAt}>
    {!!side && <div className="tl-c" style={{ width: side, paddingInlineStart: 10 + depth * 20 }} onPointerDown={(e) => { if (!touch && !(e.target as Element).closest('button')) f.order(e, r) }} onClick={(e) => { e.stopPropagation(); x.current.open(r.id, e) }}>{nest && (kids ? <button className={cx('ib s tgl', open && 'open')} aria-expanded={open} aria-label={L('المهام الفرعية', 'Sub-items')} onClick={(e) => { e.stopPropagation(); f.flip(r.id) }}><ChevronRight size={15} /></button> : <i className="lgap" />)}<RowTitle r={r} /></div>}
    <div className="tl-l" style={{ width: full }} data-none={s || !may ? undefined : ''}>{s && <div className={cx('tl-x', tint && 'c-' + tint + ' tinted', out && 'out')} role="button" tabIndex={0} aria-label={r.title} style={{ insetInlineStart: l0, width: w0 }} onPointerDown={(e) => { if (!(e.target as Element).closest('a,button,.cp')) f.grab(e, r, 'move') }} onClick={(e) => { e.stopPropagation(); x.current.open(r.id, e) }} onAuxClick={(e) => e.button === 1 && x.current.open(r.id, e)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) x.current.open(r.id, e) }}>
      <span className="tl-t" ref={txt} style={{ insetInlineStart: side + 1 }}>{r.icon && <PIcon icon={r.icon} s={16} />}<span className="tl-n" dir="auto">{r.title || UNTITLED()}</span>{!!props.length && <CardProps props={props} r={r} db={v.db} may={v.may} />}</span>
      {may && <><i className="tl-e hs" onPointerDown={(e) => f.grab(e, r, 's')} /><i className="tl-e he" onPointerDown={(e) => f.grab(e, r, 'e')} /></>}{dep && <i className="tl-k" data-tip={L('اسحب لمهمة تانية عشان تستنى دي', 'Drag to a page that waits for this one')} onPointerDown={(e) => f.link(e, r)} />}</div>}
      {!!far && s && <button className={cx('tl-far', far < 0 ? 'fs' : 'fe')} style={far < 0 ? { insetInlineStart: side + 6 } : { insetInlineEnd: 6 }} aria-label={L('روح للصفحة دي', 'Go to this page')} onClick={(e) => { e.stopPropagation(); f.jump(r, s.s) }}>{far < 0 ? <ChevronLeft size={15} className="flip2" /> : <ChevronRight size={15} className="flip2" />}</button>}</div></div>
})
