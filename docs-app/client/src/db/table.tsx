// The table: rows and columns with the keyboard, copy and paste, and fill handle people know from spreadsheets.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronRight, Copy, GripVertical, MoreHorizontal, PanelRight, PencilLine, Plus, Trash2, X } from 'lucide-react'
import type { Color, FileVal, Prop, PropType, Row } from '../../../shared/types.ts'
import { aggregate, cellText, rawValue, type Group } from '../../../shared/engine.ts'
import { showNumber } from '../../../shared/numbers.ts'
import { call, upload } from '../api.ts'
import { local, oops, putRow, S, setLocal, tryIt, UNTITLED } from '../store.ts'
import { count, keyOf, L, lang } from '../i18n.ts'
import { ask, cx, drag, Ib, menu, PIcon, pop, touch } from '../ui.tsx'
import { dropRows, dupRows, setVal, setVals, useNow, type Vw } from './core.tsx'
import { Box, editCell, fromText, Val, type Dir } from './cells.tsx'
import { AddLine, dragRows, dropInto, GrpHead, groupsOf, propsFor, propTint, PropList, rowMenu, rowTint, seenGroups } from './groups.tsx'
import { dragColumn } from './board.tsx'
import { calcPop, newProp, propMenu } from './propmenu.tsx'
import { viewPop } from './settings.tsx'
import { aggShort, EDITABLE, PropIcon, PropName, TEXTY } from './types.tsx'
import { CellFill, FillMark } from './aimark.tsx'
import { aiOn } from '../aistore.ts'

const W: Partial<Record<PropType, number>> = { title: 290, text: 220, number: 130, select: 150, multi: 200, status: 145, date: 185, person: 175, files: 170, checkbox: 110, url: 200, email: 200, phone: 150, formula: 160, relation: 210, rollup: 170, button: 150, uid: 100, place: 190 }
export const widthOf = (x: Pick<Vw, 'cfg'>, p: Prop) => Math.max(56, Math.min(1200, x.cfg.widths?.[p.id] ?? W[p.type] ?? 160))
const MIME = 'application/x-dtdocs-cells'

export interface Line { key: string; r: Row; depth: number; kids: number; open: boolean; up: string }
interface Block { g: Group | null; shut: boolean; lines: Line[]; roots: number; left: number }
interface Meta { p: Prop; style: CSSProperties; cls: string }
interface Sel { r1: string; c1: number; r2: string; c2: number }

/** Works out the lines on screen: groups, rows, and the sub-items under rows that are open. */
export function layout(x: Vw, open: Set<string>, more: Record<string, number>): Block[] {
  const s = x.d.db.settings.sub, mode = s ? x.cfg.subItems || 'nested' : 'off', step = x.cfg.limit || 50
  let roots = x.rows
  const kids = new Map<string, Row[]>()
  if (s && (mode === 'nested' || mode === 'parents')) {
    const here = new Set(x.rows.map((r) => r.id))
    roots = []
    for (const r of x.rows) { const up = (r.props[s.parent] as string[])?.[0]; if (up && (mode === 'parents' ? x.d.rows.has(up) : here.has(up))) { let l = kids.get(up); if (!l) kids.set(up, (l = [])); l.push(r) } else roots.push(r) }
  }
  const g = x.cfg.group, on = g && x.props.some((p) => p.id === g.p)
  const groups: (Group | null)[] = on ? seenGroups(groupsOf(x, g, roots), g) : [null]
  return groups.map((q) => {
    const k = q?.key ?? '*', rows = q ? q.rows : roots, n = more[k] || step, shut = !!q && !!g!.closed?.includes(q.key), lines: Line[] = []
    const put = (r: Row, depth: number, up: string, seen: string[]) => {
      const l = mode === 'nested' ? kids.get(r.id) || [] : [], o = mode === 'nested' && open.has(r.id)
      lines.push({ key: k + '/' + r.id, r, depth, kids: l.length, open: o, up })
      if (o && depth < 12) for (const c of l) if (!seen.includes(c.id)) put(c, depth + 1, r.id, [...seen, r.id])
    }
    if (!shut) rows.slice(0, n).forEach((r) => put(r, 0, '', []))
    return { g: q, shut, lines, roots: rows.length, left: Math.max(0, rows.length - n) }
  })
}

/** Keeps which cells are chosen and does what the keyboard, clipboard and mouse ask. It lives outside React so moving around stays instant. */
class Grid {
  x!: Vw
  lines: Line[] = []
  at = new Map<string, number>()
  cols: Prop[] = []
  sel: Sel | null = null
  picked = new Set<string>()
  want: { id: string; c: number; edit: boolean } | null = null
  wrap!: HTMLDivElement; body!: HTMLDivElement; head!: HTMLDivElement; foot: HTMLDivElement | null = null; box!: HTMLDivElement; sum: HTMLDivElement | null = null
  redraw: () => void = () => {}
  /** Whether the page this table sits in runs from right to left. */
  get rt() { return getComputedStyle(this.wrap).direction === 'rtl' }
  cell(k: string, c: number): HTMLElement | null { return this.body.querySelector(`.tr[data-k="${CSS.escape(k)}"] > [data-c="${c}"]`) }
  range(): { r1: number; r2: number; c1: number; c2: number } | null {
    const s = this.sel
    if (!s) return null
    const a = this.at.get(s.r1), b = this.at.get(s.r2)
    if (a === undefined || b === undefined) return null
    return { r1: Math.min(a, b), r2: Math.max(a, b), c1: Math.min(s.c1, s.c2), c2: Math.max(s.c1, s.c2, 0) }
  }
  set(s: Sel | null) { this.sel = s; this.draw() }
  /** Draws the frame around the chosen cells. */
  draw() {
    const q = this.range(), b = this.box
    if (!b) return
    if (!q) { b.style.display = 'none'; if (this.sum) this.sum.style.display = 'none'; return }
    const a = this.cell(this.lines[q.r1].key, q.c1), z = this.cell(this.lines[q.r2].key, q.c2)
    if (!a || !z) { b.style.display = 'none'; return }
    const o = b.parentElement!.getBoundingClientRect(), r1 = a.getBoundingClientRect(), r2 = z.getBoundingClientRect(), l = Math.min(r1.left, r2.left), r = Math.max(r1.right, r2.right)
    Object.assign(b.style, { display: 'block', left: l - o.left - 1 + 'px', top: r1.top - o.top - 1 + 'px', width: r - l + 1 + 'px', height: r2.bottom - r1.top + 1 + 'px', zIndex: a.classList.contains('fz') ? '4' : '1' })
    b.classList.toggle('many', q.r1 !== q.r2 || q.c1 !== q.c2)
    this.total(q)
  }
  /** Sum and average of the chosen numbers. */
  total(q: { r1: number; r2: number; c1: number; c2: number }) {
    if (!this.sum) return
    const ns: number[] = []
    let n = 0, fmt: string | undefined
    if (q.r1 !== q.r2 || q.c1 !== q.c2) for (let i = q.r1; i <= q.r2; i++) for (let c = q.c1; c <= q.c2; c++) { const p = this.cols[c], v = rawValue(p, this.lines[i].r); n++; if (typeof v === 'number') { ns.push(v); fmt ??= p.num?.fmt || (p.type === 'rollup' ? p.far?.num?.fmt : undefined) } }
    this.sum.style.display = ns.length > 1 ? '' : 'none'
    if (ns.length > 1) { const t = ns.reduce((a, b) => a + b, 0), f = (v: number) => showNumber(Math.round(v * 100) / 100, fmt && fmt !== 'number' ? fmt : 'commas', undefined, lang); this.sum.innerHTML = ''; for (const [k, v] of [[L('المجموع', 'Sum'), f(t)], [L('المتوسط', 'Average'), f(t / ns.length)], [L('العدد', 'Count'), String(n)]]) { const e = document.createElement('span'); e.textContent = k + ' '; const b = document.createElement('b'); b.textContent = v; e.append(b); this.sum.append(e) } }
  }
  show(k: string, c: number) {
    const e = this.cell(k, c)
    if (!e) return
    e.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    // Frozen columns cover the start of the table, so a cell under them is moved out.
    const fz = this.body.querySelector('.tr .td.fzl') as HTMLElement | null
    if (fz && !e.classList.contains('fz')) { const f = fz.getBoundingClientRect(), b = e.getBoundingClientRect(); const rt = this.rt; if (rt ? b.right > f.left : b.left < f.right) this.body.scrollLeft += rt ? b.right - f.left : b.left - f.right }
  }
  move(dr: number, dc: number, grow = false) {
    const s = this.sel
    if (!s || !this.lines.length) return
    const i = Math.max(0, Math.min(this.lines.length - 1, (this.at.get(s.r2) ?? 0) + dr)), c = Math.max(0, Math.min(this.cols.length - 1, s.c2 + dc)), k = this.lines[i].key
    this.set(grow ? { ...s, r2: k, c2: c } : { r1: k, c1: c, r2: k, c2: c })
    this.show(k, c)
  }
  focus() { this.wrap.focus({ preventScroll: true }) }
  /** Copy and paste arrive where the text caret was last, so the table asks whether it holds the keyboard. */
  mine() { return document.activeElement === this.wrap }
  can(p?: Prop) { return this.x.may && !!p && EDITABLE.has(p.type) && !((S.dbs.get(this.x.db)?.db.fixed || []).includes(p.id)) }
  edit(k: string, c: number, init?: string) {
    const l = this.lines[this.at.get(k) ?? -1], p = this.cols[c], el = this.cell(k, c)
    if (!l || !p || !el) return
    if (this.sel?.r1 !== k || this.sel.c1 !== c || this.sel.r2 !== k || this.sel.c2 !== c) this.set({ r1: k, c1: c, r2: k, c2: c })
    if (!this.x.may || (S.dbs.get(this.x.db)?.db.fixed || []).includes(p.id)) return
    const done = (d: Dir) => { this.focus(); if (d === 'down') this.move(1, 0); if (d === 'up') this.move(-1, 0); if (d === 'next') this.step(1); if (d === 'prev') this.step(-1) }
    editCell({ db: this.x.db, p, r: l.r, el, may: true, mayDb: this.x.mayDb, init, done })
  }
  /** Tab goes along the row and on to the next one. */
  step(d: number) { const s = this.sel; if (!s) return; const c = s.c2 + d; if (c < 0) { if ((this.at.get(s.r2) ?? 0) > 0) this.move(-1, this.cols.length) } else if (c >= this.cols.length) { if ((this.at.get(s.r2) ?? 0) < this.lines.length - 1) this.move(1, -this.cols.length) } else this.move(0, d) }
  clear() {
    const q = this.range()
    if (!q) return
    const ch = this.lines.slice(q.r1, q.r2 + 1).map((l) => ({ id: l.r.id, props: Object.fromEntries(this.cols.slice(q.c1, q.c2 + 1).filter((p) => this.can(p)).map((p) => [p.type === 'title' ? 'title' : p.id, p.type === 'title' ? '' : null])) })).filter((l) => Object.keys(l.props).length)
    setVals(this.x.db, ch)
  }
  key = (e: React.KeyboardEvent) => {
    if (e.target !== this.wrap) return
    const mod = e.ctrlKey || e.metaKey, s = this.sel, rt = this.rt, fwd = rt ? 'ArrowLeft' : 'ArrowRight', back = rt ? 'ArrowRight' : 'ArrowLeft'
    const stop = () => { e.preventDefault(); e.stopPropagation() }
    if (this.picked.size) {
      if (e.key === 'Escape') { stop(); this.picked = new Set(); this.redraw(); return }
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.x.mayDrop) { stop(); const ids = [...this.picked]; this.picked = new Set(); this.redraw(); dropRows(this.x.db, ids); return }
      if (mod && keyOf(e) === 'd' && this.x.mayAdd) { stop(); dupRows(this.x, [...this.picked]); return }
    }
    if (mod && keyOf(e) === 'a') { stop(); this.picked = new Set(this.x.rows.map((r) => r.id)); this.redraw(); return }
    if (!s) return
    const one = s.r1 === s.r2 && s.c1 === s.c2, p = this.cols[s.c2]
    if (e.key === 'ArrowDown') { stop(); this.move(mod ? 1e6 : 1, 0, e.shiftKey) } else if (e.key === 'ArrowUp') { stop(); this.move(mod ? -1e6 : -1, 0, e.shiftKey) } else if (e.key === fwd) { stop(); this.move(0, mod ? 1e6 : 1, e.shiftKey) } else if (e.key === back) { stop(); this.move(0, mod ? -1e6 : -1, e.shiftKey) } else if (e.key === 'Tab') { stop(); this.step(e.shiftKey ? -1 : 1) } else if (e.key === 'Home') { stop(); this.move(mod ? -1e6 : 0, -1e6, e.shiftKey) } else if (e.key === 'End') { stop(); this.move(mod ? 1e6 : 0, 1e6, e.shiftKey) } else if (e.key === 'PageDown') { stop(); this.move(12, 0, e.shiftKey) } else if (e.key === 'PageUp') { stop(); this.move(-12, 0, e.shiftKey) } else if (e.key === 'Enter' && mod) { stop(); this.x.open(this.lines[this.at.get(s.r2)!].r.id) } else if (e.key === 'Enter' && e.shiftKey && this.x.may) { stop(); addNear(this, s.r2) } else if (e.key === 'Enter' || e.key === 'F2') { stop(); this.edit(s.r2, s.c2) } else if (e.key === 'Escape') { stop(); this.set(null); this.wrap.blur() } else if (e.key === 'Delete' || e.key === 'Backspace') { stop(); if (this.x.may) this.clear() } else if (e.key === ' ' && e.shiftKey) { stop(); const q = this.range()!; this.picked = new Set(this.lines.slice(q.r1, q.r2 + 1).map((l) => l.r.id)); this.redraw() } else if (e.key === ' ' && one) { stop(); if (p.type === 'checkbox') this.edit(s.r2, s.c2); else this.x.open(this.lines[this.at.get(s.r2)!].r.id) } else if (e.key.length === 1 && !mod && !e.altKey && this.can(p)) { stop(); this.edit(s.r2, s.c2, TEXTY.has(p.type) || ['select', 'multi', 'status'].includes(p.type) ? e.key : undefined) }
  }
  copy = (e: React.ClipboardEvent, cut = false) => {
    if (!this.mine()) return
    const q = this.range()
    const rows = this.picked.size ? this.x.rows.filter((r) => this.picked.has(r.id)) : q ? this.lines.slice(q.r1, q.r2 + 1).map((l) => l.r) : []
    const cols = this.picked.size ? this.cols : q ? this.cols.slice(q.c1, q.c2 + 1) : []
    if (!rows.length) return
    e.preventDefault()
    const t = rows.map((r) => cols.map((p) => cellText(p, r, this.x.env)))
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>'), whole = this.picked.size > 0
    e.clipboardData.setData('text/plain', [...(whole ? [cols.map((p) => p.name)] : []), ...t].map((l) => l.map((s) => (/[\t\n"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s)).join('\t')).join('\n'))
    e.clipboardData.setData('text/html', `<table>${whole ? `<tr>${cols.map((p) => `<th>${esc(p.name)}</th>`).join('')}</tr>` : ''}${t.map((l) => `<tr>${l.map((s) => `<td>${esc(s)}</td>`).join('')}</tr>`).join('')}</table>`)
    if (!whole) e.clipboardData.setData(MIME, JSON.stringify({ db: this.x.db, cols: cols.map((p) => ({ id: p.id, type: p.type, rel: p.relation?.db })), rows: rows.map((r, i) => cols.map((p, c) => ({ t: t[i][c], v: p.type === 'title' ? r.title : r.props[p.id] ?? null }))) }))
    if (cut && this.x.may && !whole) this.clear()
  }
  paste = async (e: React.ClipboardEvent) => {
    if (!this.mine() || !this.x.may) return
    const q = this.range()
    if (!q) return
    e.preventDefault()
    const p0 = this.cols[q.c1], fs = [...e.clipboardData.files]
    if (fs.length && p0.type === 'files') { const r = this.lines[q.r1].r; try { const out: FileVal[] = []; for (const f of fs) { const u = await upload(f, { ws: S.ws.id, page: r.id }); out.push({ url: u.url, name: u.name, size: u.size, mime: u.mime }) } setVal(this.x.db, r.id, p0, [...((r.props[p0.id] as FileVal[]) || []), ...out]) } catch (x) { oops(x) } return }
    const own = e.clipboardData.getData(MIME)
    let m: { t: string; v?: any; from?: any }[][]
    if (own) { const j = JSON.parse(own); m = j.rows.map((l: any[]) => l.map((c, i) => ({ ...c, from: { ...j.cols[i], db: j.db } }))) } else m = readTable(e.clipboardData.getData('text/html'), e.clipboardData.getData('text/plain')).map((l) => l.map((t) => ({ t })))
    if (!m.length) return
    // One value over many cells fills them all; otherwise the block lands from the first cell.
    const w = Math.max(...m.map((l) => l.length)), hs = q.r2 - q.r1 + 1, ws = q.c2 - q.c1 + 1
    const rows = hs > m.length && hs % m.length === 0 ? hs : m.length, cols = ws > w && ws % w === 0 ? ws : w
    const val = (p: Prop, c: { t: string; v?: any; from?: any }) => (c.from && ((c.from.id === p.id && c.from.db === this.x.db) || (c.from.type === p.type && !['select', 'multi', 'status', 'relation'].includes(p.type)) || (p.type === 'relation' && c.from.type === 'relation' && c.from.rel === p.relation?.db)) ? c.v : fromText(p, c.t))
    const ch: { id: string; props: any }[] = [], more: any[] = []
    for (let i = 0; i < rows; i++) {
      const src = m[i % m.length], l = this.lines[q.r1 + i], props: any = {}
      for (let c = 0; c < cols; c++) { const p = this.cols[q.c1 + c], v = src[c % w]; if (this.can(p) && v) props[p.type === 'title' ? 'title' : p.id] = p.type === 'title' ? v.t.replace(/[\r\n]+/g, ' ') : val(p, v) }
      if (!Object.keys(props).length) continue
      if (l) ch.push({ id: l.r.id, props }); else { const { title, ...rest } = props; more.push({ title: title || '', props: rest, make: true }) }
    }
    const make = ch.some((l) => Object.entries(l.props).some(([k, v]) => { const p = this.cols.find((z) => z.id === k); return p && ['select', 'multi', 'status'].includes(p.type) && v != null && ![v].flat().every((z) => p.opts?.some((o) => o.id === z)) }))
    if (ch.length) setVals(this.x.db, ch, { make })
    if (more.length && this.x.mayAdd) { const r: Row[] | undefined = await tryIt(call('row.add', { db: this.x.db, rows: more.slice(0, 2000) })); r?.forEach((n) => putRow(this.x.db, n)) }
    this.set({ r1: this.lines[q.r1].key, c1: q.c1, r2: this.lines[Math.min(this.lines.length - 1, q.r1 + rows - 1)].key, c2: Math.min(this.cols.length - 1, q.c1 + cols - 1) })
  }
  /** Dragging the corner copies the chosen cells down or up. */
  fill = (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation()
    const q = this.range()
    if (!q || !this.x.may) return
    let to = q.r2, from = q.r1
    drag(e, (_x, _y, ev) => { const i = this.lineAt(ev.clientY); if (i < 0) return; to = Math.max(q.r2, i); from = i < q.r1 ? i : q.r1; if (from < q.r1) to = q.r2; this.sel = { r1: this.lines[from].key, c1: q.c1, r2: this.lines[to].key, c2: q.c2 }; this.draw() }, (ok) => {
      if (!ok || (to === q.r2 && from === q.r1)) { this.sel = { r1: this.lines[q.r1].key, c1: q.c1, r2: this.lines[q.r2].key, c2: q.c2 }; this.draw(); return }
      const n = q.r2 - q.r1 + 1, ch: { id: string; props: any }[] = []
      for (let i = from; i <= to; i++) { if (i >= q.r1 && i <= q.r2) continue; const s = this.lines[q.r1 + ((((i - q.r1) % n) + n) % n)].r; ch.push({ id: this.lines[i].r.id, props: Object.fromEntries(this.cols.slice(q.c1, q.c2 + 1).filter((p) => this.can(p)).map((p) => (p.type === 'title' ? ['title', s.title] : [p.id, s.props[p.id] ?? null]))) }) }
      setVals(this.x.db, ch.filter((c) => Object.keys(c.props).length)); this.focus()
    }, 2)
  }
  lineAt(y: number): number { let best = -1, d = 1e9; for (const e of this.body.querySelectorAll<HTMLElement>('.tr[data-k]')) { const b = e.getBoundingClientRect(), k = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0; if (k < d) { d = k; best = this.at.get(e.dataset.k!) ?? -1 } } return best }
  /** A press on a cell chooses it; moving on to other cells chooses them all. */
  down = (e: React.PointerEvent) => {
    const t = e.target as Element, c = t.closest('[data-c]') as HTMLElement | null, l = c?.closest('.tr[data-k]') as HTMLElement | null
    if (e.button !== 0 || !c || !l || t.closest('a,button,.vr,.gut')) return
    const k = l.dataset.k!, i = +c.dataset.c!
    // A finger scrolls the table, or carries the whole row after resting on it.
    if (touch) { const line = this.lines[this.at.get(k) ?? -1]; if (line) startDrag(this, { button: 0, clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, pointerType: e.pointerType, target: t, currentTarget: l } as unknown as React.PointerEvent, line); return }
    if (e.shiftKey && this.sel) { e.preventDefault(); this.set({ ...this.sel, r2: k, c2: i }); this.focus(); this.skip = true; return }
    this.skip = false
    if (this.picked.size) { this.picked = new Set(); this.redraw() }
    e.preventDefault()
    this.focus()
    drag(e, (_x, _y, ev) => { const n = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-c]') as HTMLElement | null, nl = n?.closest('.tr[data-k]') as HTMLElement | null; if (!n || !nl || !this.body.contains(nl)) return; if (!this.sel || this.sel.r1 !== k || this.sel.c1 !== i || nl.dataset.k !== this.sel.r2 || +n.dataset.c! !== this.sel.c2) this.set({ r1: k, c1: i, r2: nl.dataset.k!, c2: +n.dataset.c! }) }, undefined, 5)
  }
  skip = false
  click = (e: React.MouseEvent) => {
    const t = e.target as Element, c = t.closest('[data-c]') as HTMLElement | null, l = c?.closest('.tr[data-k]') as HTMLElement | null
    if (!c || !l || this.skip || t.closest('a,button,.vr,.gut')) return
    const p = this.cols[+c.dataset.c!]
    if (touch && p.type === 'title') { this.x.open(l.dataset.r!, e); return }
    this.edit(l.dataset.k!, +c.dataset.c!)
  }
}
/** Rows and cells from a pasted table, or from text with tabs. */
export function readTable(html: string, text: string): string[][] {
  if (/<t[dr][\s>]/i.test(html)) {
    const d = new DOMParser().parseFromString(html, 'text/html'), t = d.querySelector('table')
    if (t) { d.querySelectorAll('br').forEach((b) => b.replaceWith('\n')); const l = [...t.querySelectorAll('tr')].map((r) => [...r.children].map((c) => (c.textContent || '').replace(/[ \t\u00a0]+/g, ' ').trim())); if (l.length) return l }
  }
  const out: string[][] = [[]]
  let s = '', q = false
  const src = text.replace(/\r\n?/g, '\n').replace(/\n$/, '')
  if (!src) return []
  for (let i = 0; i < src.length; i++) { const c = src[i]; if (q) { if (c === '"') { if (src[i + 1] === '"') { s += '"'; i++ } else q = false } else s += c } else if (c === '"' && !s) q = true; else if (c === '\t') { out[out.length - 1].push(s); s = '' } else if (c === '\n') { out[out.length - 1].push(s); s = ''; out.push([]) } else s += c }
  out[out.length - 1].push(s)
  return out
}
async function addNear(g: Grid, k: string, above = false) {
  const l = g.lines[g.at.get(k) ?? -1]
  if (!l) return
  const by = g.x.cfg.group, key = k.slice(0, k.lastIndexOf('/')), sorted = g.x.sorted
  const r = await g.x.add({ props: { ...propsFor(g.x, [[by, key === '*' ? undefined : key]]) }, ...(l.up ? { parentRow: l.up } : {}), ...(sorted ? {} : above ? { before: l.r.id } : { after: l.r.id }) })
  if (r) { g.want = { id: r.id, c: g.cols.findIndex((p) => p.type === 'title'), edit: true }; g.redraw() }
}

/* ---------- one row ---------- */
const RowLine = memo(function RowLine({ g, line, meta, may, nest, picked, tint, cells }: { g: Grid; line: Line; meta: Meta[]; may: boolean; nest: boolean; picked: boolean; tint?: Color; cells: string; r: Row; open: boolean; kids: number }) {
  const { r } = line, tints = cells ? JSON.parse(cells) : null
  return <div className={cx('tr', picked && 'pk', tint && 'tinted c-' + tint)} data-r={r.id} data-k={line.key}>
    {!touch && <div className="gut">{may && <>{g.x.mayAdd && <button className="ib s" tabIndex={-1} data-tip={L('ضيف صف تحته، ومع Alt فوقه', 'Add a row below, or above with Alt')} aria-label={L('ضيف صف', 'Add a row')} onClick={(e) => addNear(g, line.key, e.altKey)}><Plus size={15} /></button>}<span className="grip" data-tip={L('اسحب للنقل، أو دوس للخيارات', 'Drag to move, click for options')} onPointerDown={(e) => { e.stopPropagation(); startDrag(g, e, line) }} onClick={(e) => rowMenu(e.currentTarget, g.x, g.picked.has(r.id) ? [...g.picked] : [r.id])}><GripVertical size={15} /></span></>}<Box on={picked} s={16} set={(on) => { const n = new Set(g.picked); if (on) n.add(r.id); else n.delete(r.id); g.picked = n; g.set(null); g.redraw(); g.focus() }} /></div>}
    {meta.map((m, i) => <div key={m.p.id} className={cx(m.cls, tints?.[m.p.id] && 'ctint c-' + tints[m.p.id])} style={m.style} data-c={i}>{m.p.type === 'title' ? <span className="ttl" style={line.depth ? { paddingInlineStart: line.depth * 22 } : undefined}>
      {nest && <button className={cx('ib s sub-t', line.open && 'open', !line.kids && 'none')} tabIndex={-1} aria-label={L('المهام الفرعية', 'Sub-items')} aria-expanded={line.open} onClick={() => flip(g, r.id)}><ChevronRight size={15} /></button>}
      {r.icon && <PIcon icon={r.icon} s={18} />}<span className="ttl-t" dir="auto">{r.title || <i className="dim">{UNTITLED()}</i>}</span>{nest && !line.open && line.kids > 0 && <small className="subn num">{line.kids}</small>}{!touch && <button className="openb" tabIndex={-1} onClick={(e) => g.x.open(r.id, e)}><PanelRight size={13} />{L('افتح', 'Open')}</button>}</span> : <><Val p={m.p} r={r} db={g.x.db} may={may} />{m.p.ai && !touch && aiOn() && g.can(m.p) && <CellFill db={g.x.db} p={m.p} r={r.id} />}</>}</div>)}
    <div className="td end" /></div>
})
/** The rows of a view whose sub-items are showing. Each person has their own. */
export const openSubs = (v: string) => new Set(local<string[]>('sub:' + v, []))
export function flipSub(v: string, id: string) { const s = openSubs(v); if (s.has(id)) s.delete(id); else s.add(id); setLocal('sub:' + v, [...s].slice(-800)) }
const flip = (g: Grid, id: string) => { flipSub(g.x.v.id, id); g.redraw() }
function startDrag(g: Grid, e: React.PointerEvent, line: Line) {
  const ids = g.picked.has(line.r.id) ? g.x.rows.filter((r) => g.picked.has(r.id)).map((r) => r.id) : [line.r.id], from = line.key.slice(0, line.key.lastIndexOf('/'))
  dragRows(e, g.x, ids, { root: g.body, sel: '.tr[data-r]', label: ids.length > 1 ? count(ids.length, ['صف', 'صفين', 'صفوف', 'صف'], ['row', 'rows']) : line.r.title || UNTITLED(), done: (s) => {
    dropInto(g.x, s.ids, s, [[g.x.cfg.group, s.group === '*' ? undefined : s.group, from]])
    // Dropping among sub-items puts the row under the same parent.
    const sub = g.x.d.db.settings.sub, near = s.before || s.after
    if (sub && near && (g.x.cfg.subItems || 'nested') === 'nested') { const up = g.lines.find((l) => l.r.id === near)?.up || ''; const ch = s.ids.filter((id) => ((g.x.d.rows.get(id)?.props[sub.parent] as string[])?.[0] || '') !== up && id !== up).map((id) => ({ id, props: { [sub.parent]: up ? [up] : null } })); if (ch.length) setVals(g.x.db, ch) }
  } })
}

/* ---------- the whole table ---------- */
export function Table({ x }: { x: Vw }) {
  const [, re] = useState(0), [more, setMore] = useState<Record<string, number>>({}), [narrow, setNarrow] = useState(innerWidth < 700)
  const g = useRef<Grid>(null as any)
  if (!g.current) g.current = new Grid()
  const t = g.current, now = useNow(x)
  t.x = x; t.redraw = () => re((n) => n + 1)
  const { cfg } = x, wrap = cfg.wrap, fz = narrow ? 0 : Math.min(cfg.frozen ?? 1, x.shown.length)
  const cols = x.shown
  const meta = useMemo(() => cols.map((p, i): Meta => ({ p, style: { width: `var(--w${i})`, ...(i < fz ? { insetInlineStart: `var(--l${i})` } : {}) }, cls: cx('td', 't-' + p.type, i < fz && 'fz', i === fz - 1 && 'fzl', (typeof wrap === 'object' ? wrap[p.id] : wrap) && 'wrap') })), [x.d.db, JSON.stringify([cfg.order, cfg.hidden, cfg.shown, wrap]), fz])
  const nest = !!x.d.db.settings.sub && (cfg.subItems || 'nested') === 'nested'
  const open = nest ? openSubs(x.v.id) : new Set<string>()
  const blocks = layout(x, open, more)
  t.cols = cols; t.lines = blocks.flatMap((b) => b.lines); t.at = new Map(t.lines.map((l, i) => [l.key, i]))
  for (const id of t.picked) if (!x.d.rows.has(id)) t.picked.delete(id)
  // A row that moved to another group takes the chosen cell with it.
  if (t.sel) for (const k of ['r1', 'r2'] as const) if (!t.at.has(t.sel[k])) { const id = t.sel[k].slice(t.sel[k].lastIndexOf('/') + 1), l = t.lines.find((q) => q.r.id === id); if (l) t.sel = { ...t.sel, [k]: l.key } }
  const vars: any = {}
  let left = 0
  cols.forEach((p, i) => { const w = widthOf(x, p); vars['--w' + i] = w + 'px'; vars['--l' + i] = left + 'px'; left += w })
  vars['--tw'] = left + 76 + 'px'
  useLayoutEffect(() => {
    const w = t.want
    if (w) { const l = t.lines.find((q) => q.r.id === w.id); if (l) { t.want = null; t.show(l.key, w.c); if (w.edit) t.edit(l.key, w.c); else t.set({ r1: l.key, c1: w.c, r2: l.key, c2: w.c }) } }
    t.draw()
  })
  useEffect(() => {
    const o = new ResizeObserver(() => { setNarrow(t.wrap.clientWidth < 640); t.wrap.style.setProperty('--vw', t.wrap.clientWidth + 'px'); t.draw() })
    o.observe(t.wrap)
    // Pressing anywhere else lets go of the chosen cells.
    const off = (e: PointerEvent) => { const q = e.target as Element; if (!t.wrap.contains(q) && !q.closest('[data-pop],.veil,.toasts') && (t.sel || t.picked.size)) { t.set(null); if (t.picked.size) { t.picked = new Set(); t.redraw() } } }
    addEventListener('pointerdown', off, true)
    return () => { o.disconnect(); removeEventListener('pointerdown', off, true) }
  }, [])
  const sync = (from: HTMLElement) => { for (const e of [t.head, t.body, t.foot]) if (e && e !== from && Math.abs(e.scrollLeft - from.scrollLeft) > 0.5) e.scrollLeft = from.scrollLeft; t.wrap.classList.toggle('slid', Math.abs(from.scrollLeft) > 2); if (t.sel) t.draw() }
  const add = async (key?: string, parentRow?: string) => { const r = await now.current.add({ props: propsFor(x, [[cfg.group, key]]), ...(parentRow ? { parentRow } : {}) }); if (r) { t.want = { id: r.id, c: Math.max(0, t.cols.findIndex((p) => p.type === 'title')), edit: true }; if (key !== undefined || cols.length) setMore((m) => { const k = key ?? '*', b = blocks.find((q) => (q.g?.key ?? '*') === k); return b && b.left ? { ...m, [k]: b.roots + 1 } : { ...m } }) } }
  const step = cfg.limit || 50, load = (b: Block) => { const k = b.g?.key ?? '*'; setMore({ ...more, [k]: (more[k] || step) + Math.max(step, 50) }) }
  const calc = cfg.calc || {}, anyCalc = Object.keys(calc).some((k) => calc[k] !== 'none')
  const foot = (rows: Row[], cls = '') => <div className={cx('tr tf', cls)}>{!touch && <div className="gut" />}{meta.map((m, i) => { const f = calc[m.p.id] || 'none', v = f === 'none' ? '' : aggregate(rows, m.p, f, x.env).text; return <button key={m.p.id} className={cx('td calc', i < fz && 'fz', i === fz - 1 && 'fzl', f === 'none' && 'none')} style={m.style} disabled={!x.mayView || m.p.type === 'button'} onClick={(e) => calcPop(e.currentTarget, x, m.p)}>{f === 'none' ? <span className="calc-n">{L('احسب', 'Calculate')}<ChevronDown size={13} /></span> : <><small>{aggShort(f)}</small><b className="num"><bdi>{v || '0'}</bdi></b></>}</button> })}<div className="td end" /></div>
  const n = t.picked.size
  return <div className={cx('tbl', cfg.lines === false && 'nolines', narrow && 'narrow', touch && 'tch')} ref={(e) => { if (e) t.wrap = e }} tabIndex={-1} style={vars} onKeyDown={t.key} onCopy={(e) => t.copy(e)} onCut={(e) => t.copy(e, true)} onPaste={t.paste}>
    <div className="t-head" ref={(e) => { if (e) t.head = e }} onScroll={(e) => sync(e.currentTarget)}><div className="t-in">
      {n ? <Bulk g={t} x={x} /> : null}
      <div className="tr th-r">{!touch && <div className="gut"><Box on={n > 0 && n === x.rows.length} s={16} set={(on) => { t.picked = new Set(on ? x.rows.map((r) => r.id) : []); t.redraw(); t.focus() }} /></div>}
        {meta.map((m, i) => <Th key={m.p.id} t={t} x={x} m={m} i={i} />)}
        <div className="td end">{x.mayDb && <Ib className="s" tip={L('عمود جديد', 'New property')} onClick={(e: any) => newProp(e.currentTarget, x, { done: () => setTimeout(() => { t.body.scrollLeft = (t.rt ? -1 : 1) * t.body.scrollWidth }, 60) })}><Plus size={16} /></Ib>}<Ib className="s" tip={L('الأعمدة الظاهرة', 'Show or hide columns')} onClick={(e: any) => viewPop(e.currentTarget, x, 'props')}><MoreHorizontal size={16} /></Ib></div></div></div></div>
    <div className="t-body" ref={(e) => { if (e) t.body = e }} onScroll={(e) => sync(e.currentTarget)} onPointerDown={t.down} onClick={t.click} onContextMenu={(e) => { const l = (e.target as Element).closest('.tr[data-r]') as HTMLElement | null; if (!l || (e.target as Element).closest('a')) return; e.preventDefault(); const id = l.dataset.r!; rowMenu({ x: e.clientX, y: e.clientY }, x, t.picked.has(id) ? [...t.picked] : [id], touch ? [{ text: L('اختار الصف', 'Select row'), f: () => { t.picked = new Set([...t.picked, id]); t.redraw() } }] : []) }}><div className="t-in">
      {blocks.map((b) => <section key={b.g?.key ?? '*'} className="t-grp" data-g={b.g?.key ?? '*'}>
        {b.g && <GrpHead x={x} g={b.g} shut={b.shut} add={() => add(b.g!.key)} />}
        {!b.shut && <>{b.lines.map((l, i) => { const ct = cfg.colors?.some((c) => c.on === 'prop') ? JSON.stringify(Object.fromEntries(cols.map((p) => [p.id, propTint(x, l.r, p.id)]).filter((q) => q[1]))) : ''; const nx = b.lines[i + 1]; return [<RowLine key={l.key} g={t} line={l} r={l.r} open={l.open} kids={l.kids} meta={meta} may={x.may} nest={nest} picked={t.picked.has(l.r.id)} tint={rowTint(x, l.r)} cells={ct === '{}' ? '' : ct} />, ...(nest && x.may ? closers(l, nx, b.lines).map((q) => <button key={'n' + q.r.id} className="addl subadd" style={{ paddingInlineStart: (q.depth + 1) * 22 + 30 }} onClick={() => add(undefined, q.r.id)}><Plus size={14} />{L('مهمة فرعية جديدة', 'New sub-item')}</button>) : [])] })}
          {b.left > 0 && <More n={b.left} auto={!x.inline} on={() => load(b)} />}
          {x.mayAdd && <AddLine cls="t-add" on={() => add(b.g?.key)} />}
          {b.g && anyCalc && foot(b.g.rows, 'in')}</>}</section>)}
      <div className="t-sel" ref={(e) => { if (e) t.box = e }}>{x.may && !touch && <i onPointerDown={t.fill} />}</div></div></div>
    <div className="t-foot" ref={(e) => { t.foot = e }} onScroll={(e) => sync(e.currentTarget)}><div className="t-in">{(!cfg.group || !anyCalc) && (x.mayView || anyCalc) ? foot(x.rows) : <div className="t-bar" style={{ width: left }} />}</div></div>
    {createPortal(<div className="t-sum num" ref={(e) => { t.sum = e }} style={{ display: 'none' }} />, document.body)}
  </div>
}
/** After the last sub-item of an open row comes the line that adds another one. */
function closers(l: Line, next: Line | undefined, all: Line[]): Line[] {
  const out: Line[] = []
  if (l.open && !(next && next.up === l.r.id)) out.push(l)
  let cur: Line | undefined = l
  while (cur?.up && (!next || next.depth < cur.depth)) { const up: Line | undefined = all.find((q) => q.r.id === cur!.up && q.depth === cur!.depth - 1); if (!up) break; out.push(up); cur = up }
  return out
}
export function More({ n, auto, on }: { n: number; auto: boolean; on: () => void }) {
  const ref = useRef<HTMLButtonElement>(null), f = useNow(on)
  useEffect(() => { if (!auto) return; const o = new IntersectionObserver((e) => { if (e.some((q) => q.isIntersecting)) f.current() }, { rootMargin: '600px' }); o.observe(ref.current!); return () => o.disconnect() }, [auto, n])
  return <button ref={ref} className="addl" onClick={on}><ChevronDown size={16} />{L(`حمّل كمان (${n})`, `Load more (${n})`)}</button>
}

/* ---------- column heads ---------- */
function Th({ t, x, m, i }: { t: Grid; x: Vw; m: Meta; i: number }) {
  const { p } = m
  const size = (e: React.PointerEvent) => {
    e.stopPropagation(); e.preventDefault()
    const w0 = widthOf(x, p), dir = t.rt ? -1 : 1
    let w = w0
    const live = (n: number) => { w = Math.round(Math.max(56, Math.min(1200, n))); t.wrap.style.setProperty('--w' + i, w + 'px'); let l = 0; t.cols.forEach((q, k) => { t.wrap.style.setProperty('--l' + k, l + 'px'); l += k === i ? w : widthOf(x, q) }); t.draw() }
    drag(e, (dx) => live(w0 + dx * dir), (ok) => { if (ok) x.set({ widths: { ...(x.cfg.widths || {}), [p.id]: w } }); else live(w0) }, 1)
  }
  /** Double-clicking the edge makes the column as wide as its longest value. */
  const fit = () => { const r = document.createRange(); let w = 0; for (const c of [...t.body.querySelectorAll<HTMLElement>(`.tr[data-k] > [data-c="${i}"]`), t.head.querySelector<HTMLElement>(`[data-i="${i}"] .pn`)!]) { r.selectNodeContents(c); const h = c.classList.contains('td') ? c : null; h?.classList.add('fitting'); w = Math.max(w, r.getBoundingClientRect().width + 24); h?.classList.remove('fitting') } x.set({ widths: { ...(x.cfg.widths || {}), [p.id]: Math.round(Math.max(72, Math.min(640, w))) } }) }
  const move = (e: React.PointerEvent) => { if (!x.mayView || e.button !== 0) return; dragColumn(e, t.head, p.id, (to, after) => { const o = t.cols.map((q) => q.id).filter((q) => q !== p.id); o.splice(o.indexOf(to) + (after ? 1 : 0), 0, p.id); const rest = x.props.map((q) => q.id).filter((q) => !o.includes(q)); x.set({ order: [...o, ...rest] }) }, '.th') }
  return <div className={cx(m.cls, 'th')} style={m.style} data-i={i} data-col={p.id}><button className="th-b" data-tip={p.desc || undefined} onPointerDown={move} onClick={(e) => propMenu(e.currentTarget, x, p)} onContextMenu={(e) => { e.preventDefault(); propMenu(e.currentTarget, x, p) }}><PropName p={p} s={15} /><FillMark db={x.db} p={p} /></button>{x.mayView && !touch && <span className="th-r1" onPointerDown={size} onDoubleClick={fit} />}</div>
}

/* ---------- several rows at once ---------- */
function Bulk({ g, x }: { g: Grid; x: Vw }) {
  const ids = [...g.picked], off = () => { g.picked = new Set(); g.redraw() }
  const ps = x.shown.filter((p) => EDITABLE.has(p.type) && p.type !== 'title').slice(0, 6)
  return <div className="bulk"><button className="bulk-n" onClick={off} data-tip={L('الغي الاختيار', 'Clear selection')}><bdi>{count(ids.length, ['صف واحد', 'صفين', 'صفوف', 'صف'], ['row', 'rows'])}</bdi><X size={14} /></button>
    {x.may && <>{ps.map((p) => <button key={p.id} className="hide-s" onClick={(e) => { const r = x.d.rows.get(ids[0]); if (r) editCell({ db: x.db, p, r, el: e.currentTarget, may: true, mayDb: x.mayDb, ids, over: false }) }}><PropIcon p={p} s={15} />{p.name}</button>)}<button onClick={(e) => pop(e.currentTarget, () => <PropList x={x} ids={ids} />, { w: 250 })}><PencilLine size={15} />{L('عدّل', 'Edit')}</button>{x.mayAdd && <button data-tip={L('كرر', 'Duplicate')} aria-label={L('كرر', 'Duplicate')} onClick={() => { dupRows(x, ids); off() }}><Copy size={15} /></button>}{x.mayDrop && <button className="red" data-tip={L('امسح', 'Delete')} aria-label={L('امسح', 'Delete')} onClick={async () => { if (ids.length > 20 && !(await ask({ title: L(`${ids.length} صف هيروحوا المهملات`, `${ids.length} rows will move to the trash`), yes: L('امسحهم', 'Delete'), danger: true }))) return; off(); dropRows(x.db, ids) }}><Trash2 size={15} /></button>}</>}
    <button aria-label={L('خيارات', 'Options')} onClick={(e) => (ids.length === 1 ? rowMenu(e.currentTarget, x, ids) : menu(e.currentTarget, [{ text: L('انسخ', 'Copy'), icon: <Copy />, f: () => { g.focus(); document.execCommand('copy') } }], { w: 180 }))}><MoreHorizontal size={15} /></button></div>
}
