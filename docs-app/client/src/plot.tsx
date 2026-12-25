// Drawing charts. One place for every bar, line, donut and big number in the app, so they all read the same way.
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { L, lang } from './i18n.ts'
import { cx, touch, useSize } from './ui.tsx'

/** `s` is a shorter name for the axis, used where the full one is long: a week shows its first day. */
export interface Cat { key: string; name: string; c?: string; s?: string }
export interface Ser { key: string; name: string; c: string }
export interface PlotP {
  kind: 'column' | 'bar' | 'line' | 'donut'
  cats: Cat[]; series: Ser[]
  /** Values by series, then by category. null means there is nothing to show there. */
  v: (number | null)[][]
  h: number; fmt: (n: number) => string; whole?: boolean
  stack?: 'stack' | 'percent' | 'group'; smooth?: boolean; area?: boolean; labels?: boolean; legend?: boolean; grid?: 'none' | 'x' | 'y' | 'both'
  goal?: { v: number; name?: string }
  pick?: (at: DOMRect | { x: number; y: number }, cat: number, ser: number | null) => void
  name: string
}
/* The order of these colours was chosen so that neighbours stay different for colour-blind readers, in light and dark. */
export const SLOTS = ['var(--v1)', 'var(--v2)', 'var(--v3)', 'var(--v4)', 'var(--v5)', 'var(--v6)', 'var(--v7)', 'var(--v8)']
export const REST = 'var(--v0)'
export const HUE: Record<string, string> = { default: REST, gray: REST, brown: 'var(--vb)', orange: 'var(--vo)', yellow: 'var(--v4)', green: 'var(--v3)', blue: 'var(--vu)', purple: 'var(--v7)', pink: 'var(--v5)', red: 'var(--v8)' }

let pen: CanvasRenderingContext2D | null = null
export function wide(t: string, font = '12px'): number { pen ||= document.createElement('canvas').getContext('2d')!; pen.font = `${font} ${getComputedStyle(document.body).fontFamily}`; return pen.measureText(t).width }
/** Shortens a name so that it fits. */
export function fit(t: string, w: number, font?: string): string { if (wide(t, font) <= w) return t; let a = 0, b = t.length; while (a < b) { const m = (a + b + 1) >> 1; if (wide(t.slice(0, m) + '…', font) <= w) a = m; else b = m - 1 } return a ? t.slice(0, a).trimEnd() + '…' : '' }
export function steps(lo: number, hi: number, whole = false, n = 4): number[] {
  if (hi <= lo) hi = lo + 1
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p
  let s = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 && !(whole && p < 10) ? 2.5 : m <= 5 ? 5 : 10) * p
  if (whole) s = Math.max(1, Math.round(s))
  const out: number[] = []
  for (let v = Math.floor(lo / s + 1e-9) * s; ; v += s) { out.push(+v.toFixed(10)); if (v >= hi - 1e-9) break }
  return out
}
const short = new Intl.NumberFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en', { notation: 'compact', maximumFractionDigits: 1 })
const rnd = (n: number) => Math.round(n * 100) / 100
/** A bar with a soft far end and a flat foot. */
function barPath(x: number, y: number, w: number, h: number, end: 'up' | 'down' | 'left' | 'right' | null): string {
  const r = end ? Math.min(4, w / 2, h / 2, end === 'up' || end === 'down' ? h : w) : 0, X = rnd(x + w), Y = rnd(y + h)
  x = rnd(x); y = rnd(y)
  if (end === 'up') return `M${x} ${Y}V${y + r}Q${x} ${y} ${x + r} ${y}H${X - r}Q${X} ${y} ${X} ${y + r}V${Y}Z`
  if (end === 'down') return `M${x} ${y}V${Y - r}Q${x} ${Y} ${x + r} ${Y}H${X - r}Q${X} ${Y} ${X} ${Y - r}V${y}Z`
  if (end === 'right') return `M${x} ${y}H${X - r}Q${X} ${y} ${X} ${y + r}V${Y - r}Q${X} ${Y} ${X - r} ${Y}H${x}Z`
  if (end === 'left') return `M${X} ${y}H${x + r}Q${x} ${y} ${x} ${y + r}V${Y - r}Q${x} ${Y} ${x + r} ${Y}H${X}Z`
  return `M${x} ${y}H${X}V${Y}H${x}Z`
}
/** A smooth line that never swings past its points. */
function curve(p: [number, number][], smooth?: boolean): string {
  if (!p.length) return ''
  if (!smooth || p.length < 3) return 'M' + p.map((q) => `${rnd(q[0])} ${rnd(q[1])}`).join('L')
  const d = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0] || 1)), m = p.map((_, i) => (i === 0 ? d[0] : i === p.length - 1 ? d[i - 1] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])))
  let s = `M${rnd(p[0][0])} ${rnd(p[0][1])}`
  for (let i = 1; i < p.length; i++) { const h = (p[i][0] - p[i - 1][0]) / 3; s += `C${rnd(p[i - 1][0] + h)} ${rnd(p[i - 1][1] + m[i - 1] * h)} ${rnd(p[i][0] - h)} ${rnd(p[i][1] - m[i] * h)} ${rnd(p[i][0])} ${rnd(p[i][1])}` }
  return s
}
const Key = ({ s, line }: { s: Ser; line?: boolean }) => <i className={cx('vk', line && 'line')} style={{ background: s.c }} />
export const Legend = ({ series, line }: { series: Ser[]; line?: boolean }) => <div className="vlg">{series.map((s) => <span key={s.key}><Key s={s} line={line} /><span className="ell" dir="auto">{s.name}</span></span>)}</div>

interface Hot { c: number; s: number | null; x: number; y: number }
function Tip({ hot, p, sum }: { hot: Hot; p: PlotP; sum: boolean }) {
  const l = p.series.map((s, i) => ({ s, i, n: p.v[i][hot.c] })).filter((q) => q.n != null && (p.series.length < 9 || q.n !== 0)), all = l.reduce((a, q) => a + (q.n || 0), 0)
  const w = innerWidth, left = Math.max(8, Math.min(w - 248, hot.x + (hot.x > w - 270 ? -252 : 16)))
  return createPortal(<div className="vtip" role="status" style={{ left, top: Math.max(8, Math.min(innerHeight - 60 - l.length * 24, hot.y - 20)) }}><b dir="auto">{p.cats[hot.c].name}</b>
    {(p.stack === 'group' || p.kind === 'line' ? l : [...l].reverse()).slice(0, 12).map((q) => <div key={q.s.key} className={cx(hot.s === q.i && p.series.length > 1 && 'on')}><i style={{ background: p.series.length > 1 ? q.s.c : p.cats[hot.c].c || q.s.c }} /><strong>{p.fmt(q.n!)}</strong>{p.series.length > 1 && <span className="ell" dir="auto">{q.s.name}</span>}{(p.stack === 'percent' || p.kind === 'donut') && all > 0 && <small>{Math.round((q.n! / all) * 1000) / 10}%</small>}</div>)}
    {sum && l.length > 1 && <div className="sum"><i /><strong>{p.fmt(all)}</strong><span>{L('المجموع', 'Total')}</span></div>}{!l.length && <div className="dim">{L('مفيش بيانات', 'No data')}</div>}
    {p.goal && <div className="sum"><i className="gl" /><strong>{p.fmt(p.goal.v)}</strong><span>{p.goal.name || L('الهدف', 'Goal')}</span></div>}</div>, document.body)
}

export function Plot(p: PlotP) {
  const [box, w] = useSize<HTMLDivElement>()
  const [hot, setHot] = useState<Hot | null>(null)
  const rt = !!box.current && getComputedStyle(box.current).direction === 'rtl'
  if (p.kind === 'donut') return <div ref={box} className="plot"><Donut p={p} w={w} hot={hot} setHot={setHot} /></div>
  return <div ref={box} className="plot">{w > 0 && <Axes p={p} w={w} rt={rt} hot={hot} setHot={setHot} />}</div>
}
function Axes({ p, w, rt, hot, setHot }: { p: PlotP; w: number; rt: boolean; hot: Hot | null; setHot: (h: Hot | null) => void }) {
  const svg = useRef<SVGSVGElement>(null), { cats, series, v, kind } = p, flat = kind === 'bar', many = series.length > 1
  const mode = kind === 'line' ? 'group' : p.stack || 'stack', pct = mode === 'percent' && many
  const g = useMemo(() => {
    const tot = cats.map((_, i) => series.reduce((a, _s, k) => a + Math.max(0, v[k][i] || 0), 0))
    const one = v.flat().filter((n): n is number => n != null)
    let lo = Math.min(0, ...one), hi = mode === 'group' || !many ? Math.max(0, ...one) : Math.max(0, ...tot)
    if (p.goal) { hi = Math.max(hi, p.goal.v); lo = Math.min(lo, p.goal.v) }
    if (pct) { lo = 0; hi = 1 }
    const t = steps(lo, hi || (p.whole ? 4 : 1), p.whole && !pct), big = Math.max(...t.map(Math.abs)) >= 10000
    return { tot, t, lo: t[0], hi: t[t.length - 1], lab: t.map((n) => (pct ? Math.round(n * 100) + '%' : big ? short.format(n) : p.fmt(n))) }
  }, [cats, series, v, mode, p.goal, p.whole])
  const ends = kind === 'line' && many && series.length <= 4 && p.legend !== false
  const nameW = flat ? Math.min(w * 0.34, Math.max(30, ...cats.map((c) => wide(c.name) + 14))) : Math.max(...g.lab.map((t) => wide(t, '11.5px'))) + 14
  const H = flat ? Math.max(p.h, cats.length * (mode === 'group' && many ? Math.max(30, series.length * 13 + 12) : 32) + 34) : p.h
  const top = 20, foot = 27, x0 = nameW, x1 = w - (flat ? (p.labels ? 58 : 12) : 10), y1 = H - foot
  // Names at the ends of lines take the place of a legend when they stand well apart.
  const Y = (n: number) => y1 - ((n - g.lo) / (g.hi - g.lo)) * (y1 - top)
  const lastOf = (k: number) => { for (let i = cats.length - 1; i >= 0; i--) if (v[k][i] != null) return i; return -1 }
  const endY = ends ? series.map((_, k) => { const i = lastOf(k); return i < 0 ? null : Y(v[k][i]!) }) : []
  const apart = ends && w > 460 && [...endY].filter((q): q is number => q != null).sort((a, b) => a - b).every((q, i, l) => !i || q - l[i - 1] > 17)
  const endW = apart ? Math.min(130, Math.max(...series.map((s) => wide(s.name, '12px'))) + 14) : 0
  const xe = x1 - endW, X = (n: number) => x0 + ((n - g.lo) / (g.hi - g.lo)) * (x1 - x0)
  const m = (x: number) => (rt ? w - x : x), n = cats.length
  const band = flat ? (y1 - 6) / Math.max(1, n) : (xe - x0) / Math.max(1, kind === 'line' ? Math.max(1, n - 1) + 0.7 : n)
  const mid = (i: number) => (flat ? 6 + band * (i + 0.5) : kind === 'line' ? (n === 1 ? (x0 + xe) / 2 : x0 + band * (i + 0.35)) : x0 + band * (i + 0.5))
  const col = (i: number, k: number) => (!many && cats[i].c ? cats[i].c! : series[k].c)
  const at = (cx0: number, cy: number): { c: number; s: number | null } => { const b = svg.current!.getBoundingClientRect(), px = rt ? b.right - cx0 : cx0 - b.left, py = cy - b.top; let c = 0, d = 1e9; for (let i = 0; i < n; i++) { const k = Math.abs((flat ? py : px) - mid(i)); if (k < d) { d = k; c = i } } return { c, s: null } }
  const move = (e: React.PointerEvent) => { const q = at(e.clientX, e.clientY), t = (e.target as Element).getAttribute('data-k'); setHot({ ...q, s: t == null ? null : +t, x: e.clientX, y: e.clientY }) }
  const spotOf = (c: number) => { const b = svg.current!.getBoundingClientRect(); return flat ? { x: b.left + w / 2, y: b.top + mid(c) } : { x: b.left + m(mid(c)), y: b.top + H / 2 } }
  const key = (e: React.KeyboardEvent) => { const d = { ArrowRight: rt && !flat ? -1 : 1, ArrowLeft: rt && !flat ? 1 : -1, ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); const c = Math.max(0, Math.min(n - 1, (hot?.c ?? -1) + d)); setHot({ c, s: null, ...spotOf(c) }) } else if (e.key === 'Enter' && hot) p.pick?.(spotOf(hot.c), hot.c, null) }

  const marks: ReactNode[] = [], caps: ReactNode[] = []
  const room = (t: string) => wide(t, '11.5px')
  if (kind === 'line') {
    series.forEach((s, k) => {
      const runs: [number, number][][] = [[]]
      cats.forEach((_, i) => { const q = v[k][i]; if (q == null) { if (runs[runs.length - 1].length) runs.push([]) } else runs[runs.length - 1].push([m(mid(i)), Y(q)]) })
      const l = runs.filter((r) => r.length)
      if (p.area) l.forEach((r, i) => marks.push(<path key={s.key + 'a' + i} d={curve(r, p.smooth) + `L${r[r.length - 1][0]} ${Y(Math.max(0, g.lo))}L${r[0][0]} ${Y(Math.max(0, g.lo))}Z`} style={{ fill: s.c, opacity: 0.1 }} />))
      l.forEach((r, i) => marks.push(<path key={s.key + i} d={curve(r, p.smooth)} className="vline" style={{ stroke: s.c }} />))
      cats.forEach((_, i) => { const q = v[k][i]; if (q != null && (n <= 13 || hot?.c === i || i === lastOf(k))) marks.push(<circle key={s.key + 'd' + i} cx={m(mid(i))} cy={Y(q)} r={hot?.c === i ? 5 : 4} className="vdot" style={{ fill: s.c }} data-k={k} />) })
      if (apart && endY[k] != null) caps.push(<text key={s.key} x={m(mid(lastOf(k)) + 11)} y={endY[k]! + 4} textAnchor={rt ? 'end' : 'start'} className="vt1">{fit(s.name, endW - 12)}</text>)
    })
    if (p.labels && !many) { const idx = n <= 9 ? cats.map((_, i) => i) : [...new Set([lastOf(0), v[0].indexOf(Math.max(...v[0].map((q) => q ?? -Infinity)))])]; for (const i of idx) if (i >= 0 && v[0][i] != null) { const t = p.fmt(v[0][i]!), half = room(t) / 2; caps.push(<text key={i} x={Math.max(half + 2, Math.min(w - half - 2, m(mid(i))))} y={Y(v[0][i]!) - 11} textAnchor="middle" className="vt1">{t}</text>) } }
  } else cats.forEach((c, i) => {
    const G = 2, slot = Math.min(band * 0.72, mode === 'group' && many ? series.length * 26 : flat ? 20 : 24)
    if (mode === 'group' && many) {
      const bw = Math.max(2, slot / series.length - G)
      series.forEach((s, k) => { const q = v[k][i]; if (!q) return; const o = mid(i) - slot / 2 + k * (slot / series.length) + G / 2
        if (flat) { const a = X(Math.min(0, q)), b = X(Math.max(0, q)); marks.push(<path key={c.key + k} data-k={k} d={barPath(rt ? w - b : a, o, b - a, bw, (q > 0) !== rt ? 'right' : 'left')} style={{ fill: s.c }} />) } else { const a = Y(Math.max(0, q)), b = Y(Math.min(0, q)); marks.push(<path key={c.key + k} data-k={k} d={barPath(rt ? w - o - bw : o, a, bw, b - a, q > 0 ? 'up' : 'down')} style={{ fill: s.c }} />) } })
      return
    }
    let up = 0, dn = 0
    const lastK = series.reduce((z, _s, k) => ((v[k][i] || 0) > 0 ? k : z), -1)
    series.forEach((_s, k) => {
      const q0 = v[k][i]; if (!q0) return
      const q = pct ? q0 / (g.tot[i] || 1) : q0, from = q > 0 ? up : dn, to = from + q
      if (q > 0) up = to; else dn = to
      const gap = many && from !== 0 ? G : 0, o = mid(i) - slot / 2, tip0 = q < 0 || k === lastK
      if (flat) { const a = X(Math.min(from, to)) + (q > 0 ? gap : 0), b = X(Math.max(from, to)) - (q < 0 ? gap : 0); if (b > a) marks.push(<path key={c.key + k} data-k={k} d={barPath(rt ? w - b : a, o, b - a, slot, tip0 ? ((q > 0) !== rt ? 'right' : 'left') : null)} style={{ fill: col(i, k) }} />) } else { const a = Y(Math.max(from, to)) + (q < 0 ? gap : 0), b = Y(Math.min(from, to)) - (q > 0 ? gap : 0); if (b > a) marks.push(<path key={c.key + k} data-k={k} d={barPath((rt ? w - o - slot : o), a, slot, b - a, tip0 ? (q > 0 ? 'up' : 'down') : null)} style={{ fill: col(i, k) }} />) }
    })
    if (p.labels && !pct && (up || dn)) { const t = p.fmt(up + dn), wd = room(t); if (flat) caps.push(<text key={c.key} x={m(X(up || 0) + 7)} y={mid(i) + 4} textAnchor={rt ? 'end' : 'start'} className="vt1">{t}</text>); else if (wd < band - 3) caps.push(<text key={c.key} x={m(mid(i))} y={up ? Y(up) - 7 : Y(dn) + 14} textAnchor="middle" className="vt1">{t}</text>) }
  })
  /* Names along the axis: shortened when they are close, and every second or third one when they are closer still. */
  const each = flat ? 1 : Math.max(1, Math.ceil(Math.min(74, Math.max(...cats.map((c) => wide(c.s || c.name)), 20) + 8) / band)), long = Math.max(34, band * each - 8)
  const grid = p.grid || (flat ? 'x' : 'y'), lines = grid === 'both' || grid === (flat ? 'x' : 'y'), cross = grid === 'both' || grid === (flat ? 'y' : 'x')
  return <><svg ref={svg} width={w} height={H} className="vsvg" role="img" aria-label={p.name} tabIndex={0} onKeyDown={key} onBlur={() => setHot(null)} onPointerMove={(e) => !touch && move(e)} onPointerLeave={() => setHot(null)} onClick={(e) => { const q = at(e.clientX, e.clientY), t = (e.target as Element).getAttribute('data-k'); if (touch && hot?.c !== q.c) { move(e as any); return } setHot(null); p.pick?.({ x: e.clientX, y: e.clientY }, q.c, t == null ? null : +t) }}>
    {g.t.map((q, i) => { const o = flat ? m(X(q)) : Y(q); return <g key={q}>{(lines || q === 0) && (flat ? <line x1={o} x2={o} y1={6} y2={y1} className={cx('vg', q === 0 && 'base')} /> : <line x1={m(x0)} x2={m(x1)} y1={o} y2={o} className={cx('vg', q === 0 && 'base')} />)}<text x={flat ? o : m(x0 - 9)} y={flat ? y1 + 18 : o + 4} textAnchor={flat ? 'middle' : rt ? 'start' : 'end'} className="vt2">{g.lab[i]}</text></g> })}
    {cross && cats.map((c, i) => <line key={c.key} className="vg" {...(flat ? { x1: m(x0), x2: m(x1), y1: mid(i) + band / 2, y2: mid(i) + band / 2 } : { x1: m(mid(i)), x2: m(mid(i)), y1: top, y2: y1 })} />)}
    {hot && (kind === 'line' ? <line x1={m(mid(hot.c))} x2={m(mid(hot.c))} y1={top - 6} y2={y1} className="vcross" /> : <rect className="vhot" rx={7} {...(flat ? { x: 0, y: mid(hot.c) - band / 2, width: w, height: band } : { x: m(mid(hot.c)) - band / 2, y: 6, width: band, height: H - 8 })} />)}
    {cats.map((c, i) => (flat ? <text key={c.key} x={m(x0 - 9)} y={mid(i) + 4} textAnchor={rt ? 'start' : 'end'} className="vt3">{fit(c.name, nameW - 14)}</text> : i % each === 0 ? <text key={c.key} x={m(mid(i))} y={H - 8} textAnchor="middle" className="vt3">{fit(c.s || c.name, long)}</text> : null))}
    {marks}
    {p.goal && !pct && (flat ? <line x1={m(X(p.goal.v))} x2={m(X(p.goal.v))} y1={0} y2={y1} className="vgoal" /> : <line x1={m(x0)} x2={m(x1)} y1={Y(p.goal.v)} y2={Y(p.goal.v)} className="vgoal" />)}
    {p.goal && !pct && <text className="vt2 gl" x={flat ? m(X(p.goal.v) + 6) : m(x1)} y={flat ? 10 : Y(p.goal.v) - 6} textAnchor={flat ? (rt ? 'end' : 'start') : rt ? 'start' : 'end'}>{`${p.goal.name || L('الهدف', 'Goal')} ${p.fmt(p.goal.v)}`}</text>}
    {caps}
  </svg>{many && p.legend !== false && !apart && <Legend series={series} line={kind === 'line'} />}{hot && <Tip hot={hot} p={p} sum={mode === 'stack'} />}</>
}
function Donut({ p, w, hot, setHot }: { p: PlotP; w: number; hot: Hot | null; setHot: (h: Hot | null) => void }) {
  const vals = p.cats.map((_, i) => Math.max(0, p.v[0][i] || 0)), sum = vals.reduce((a, b) => a + b, 0), D = Math.min(p.h - 12, w * 0.62, 340), R = D / 2, r = R * 0.64
  let a = -Math.PI / 2
  const side = w > D + 220, pt = (q: number, k: number) => `${rnd(R + Math.cos(q) * k)} ${rnd(R + Math.sin(q) * k)}`
  const cut = vals.map((n) => { const s = a, e = a + (n / (sum || 1)) * Math.PI * 2; a = e; return { s, e } })
  const gap = vals.filter(Boolean).length > 1 ? 1 / R : 0
  const arc = (s: number, e: number) => { const z = Math.min(e, s + Math.PI * 2 - 1e-4), g1 = gap, g2 = (gap * R) / r, big = z - s > Math.PI ? 1 : 0; if (z - s < g2 * 2) return ''; return `M${pt(s + g1, R)}A${R} ${R} 0 ${big} 1 ${pt(z - g1, R)}L${pt(z - g2, r)}A${r} ${r} 0 ${big} 0 ${pt(s + g2, r)}Z` }
  const set = (e: React.PointerEvent, i: number) => !touch && setHot({ c: i, s: null, x: e.clientX, y: e.clientY })
  const total = p.fmt(sum), size = Math.min(34, (r * 1.5) / Math.max(1, wide(total, '600 10px') / 10))
  if (!w) return null
  return <><div className={cx('vdn', !side && 'under')}><svg width={D} height={D} className="vsvg" role="img" aria-label={p.name}>{sum ? cut.map((q, i) => (vals[i] ? <path key={p.cats[i].key} d={arc(q.s, q.e)} className={cx('vs1', hot && hot.c !== i && 'off')} style={{ fill: p.cats[i].c }} onPointerMove={(e) => set(e, i)} onPointerLeave={() => setHot(null)} onClick={(e) => { setHot(null); p.pick?.({ x: e.clientX, y: e.clientY }, i, null) }} /> : null)) : <circle cx={R} cy={R} r={(R + r) / 2} style={{ fill: 'none', stroke: 'var(--soft2)', strokeWidth: R - r }} />}
    {p.labels !== false && <><text x={R} y={R + size * 0.2} textAnchor="middle" className="vtot" style={{ fontSize: size }}>{total}</text><text x={R} y={R + size * 0.2 + 19} textAnchor="middle" className="vt2">{L('المجموع', 'Total')}</text></>}</svg>
    {p.legend !== false && <ul className="vdl">{p.cats.map((c, i) => (vals[i] ? <li key={c.key} className={cx(hot?.c === i && 'on')} onPointerEnter={() => !touch && setHot({ c: i, s: null, x: -999, y: 0 })} onPointerLeave={() => setHot(null)} onClick={(e) => p.pick?.(e.currentTarget.getBoundingClientRect(), i, null)}><i className="vk" style={{ background: c.c }} /><span className="ell" dir="auto">{c.name}</span><b className="num">{p.fmt(vals[i])}</b><small className="num">{Math.round((vals[i] / (sum || 1)) * 1000) / 10}%</small></li> : null))}</ul>}</div>{hot && hot.x > 0 && <Tip hot={hot} p={p} sum={false} />}</>
}
/** The numbers behind a chart, for reading them exactly or with a screen reader. */
export function PlotTable({ p }: { p: PlotP }) {
  return <div className="vtab"><table><thead><tr><th />{p.series.map((s) => <th key={s.key} dir="auto">{s.name}</th>)}</tr></thead><tbody>{p.cats.map((c, i) => <tr key={c.key}><th dir="auto">{c.name}</th>{p.series.map((s, k) => <td key={s.key} className="num">{p.v[k][i] == null ? '' : p.fmt(p.v[k][i]!)}</td>)}</tr>)}</tbody></table></div>
}
/** Saves what is drawn as a picture, with its name and legend. */
export async function savePlot(box: HTMLElement, name: string, p: PlotP) {
  const svg = box.querySelector<SVGSVGElement>('.vsvg')
  if (!svg) return
  const c = svg.cloneNode(true) as SVGSVGElement, from = [svg, ...svg.querySelectorAll<SVGElement>('*')], to = [c, ...c.querySelectorAll<SVGElement>('*')], root = getComputedStyle(document.documentElement)
  from.forEach((e, i) => { const s = getComputedStyle(e); for (const k of ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'font-size', 'font-weight', 'font-family', 'stroke-linejoin', 'stroke-linecap', 'direction', 'unicode-bidi']) to[i].style.setProperty(k, s.getPropertyValue(k)) })
  // What the pointer lights up on the screen is not part of the picture.
  c.querySelectorAll('.vhot,.vcross').forEach((e) => e.remove())
  c.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  const w = svg.clientWidth, h = svg.clientHeight, keys = p.kind === 'donut' ? p.cats.map((q) => ({ name: q.name, c: q.c || '' })) : p.series.length > 1 ? p.series : [], K = 2, pad = 22, font = root.getPropertyValue('--body')
  const img = new Image()
  img.src = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(c)], { type: 'image/svg+xml' }))
  await img.decode()
  const cv = document.createElement('canvas'), W = Math.max(w, 320) + pad * 2, x = cv.getContext('2d')!, rt = getComputedStyle(box).direction === 'rtl'
  const rows: { name: string; c: string; x: number; y: number }[] = []
  let lx = 0, ly = 0
  for (const q of keys) { const n = wide(q.name, '13px') + 34; if (lx + n > W - pad * 2) { lx = 0; ly += 24 } rows.push({ ...q, x: lx, y: ly }); lx += n }
  cv.width = W * K; cv.height = (h + pad * 2 + 34 + (keys.length ? ly + 34 : 0)) * K
  x.scale(K, K); x.fillStyle = root.getPropertyValue('--sheet'); x.fillRect(0, 0, cv.width, cv.height)
  x.fillStyle = root.getPropertyValue('--ink'); x.font = `600 16px ${font}`; x.direction = rt ? 'rtl' : 'ltr'; x.textAlign = 'start'; x.fillText(name, rt ? W - pad : pad, pad + 12)
  x.drawImage(img, (W - w) / 2, pad + 32, w, h)
  const col = (v: string) => { const e = document.createElement('i'); e.style.color = v; box.append(e); const r = getComputedStyle(e).color; e.remove(); return r }
  x.font = `13px ${font}`
  for (const q of rows) { const y = pad + 34 + h + 20 + q.y, a = rt ? W - pad - q.x : pad + q.x; x.fillStyle = col(q.c); x.fillRect(rt ? a - 11 : a, y - 10, 11, 11); x.fillStyle = root.getPropertyValue('--ink2'); x.fillText(q.name, rt ? a - 18 : a + 18, y) }
  URL.revokeObjectURL(img.src)
  const b = await new Promise<Blob | null>((ok) => cv.toBlob(ok, 'image/png'))
  if (!b) return
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name.replace(/[\\/:*?"<>|]/g, ' ') + '.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}
