// The "+" and dots beside each block: adding, dragging, the block's menu, and choosing blocks by drawing a box around them.
import { useEffect, useRef, useState, type RefObject } from 'react'
import { GripVertical, Plus } from 'lucide-react'
import { schema, bid } from '../../../shared/schema.ts'
import { L } from '../i18n.ts'
import { refOf, S, toast, UNTITLED } from '../store.ts'
import { drag, Ib, isMac, menu, popOpen, touch } from '../ui.tsx'
import { moveTo } from '../actions.tsx'
import { pageDrop } from '../shell.tsx'
import { caretIn, find, isText, kidsOf, lineOf, move, newBlk, pickBlocks, place, roots, type Drop } from './pm.ts'
import type { Ed } from './ed.ts'
import { blockItems, sendBlocks } from './menus.tsx'
import { dropAt } from './clip.ts'

/* ---------- finding the block at a point ---------- */
const kidsEl = (b: Element) => b.querySelector(':scope > .ct > .kids')
const blocksIn = (box: Element) => ([...box.children] as HTMLElement[]).filter((c) => c.dataset.b && c.offsetHeight)
/** The block of a list whose row holds this height, or the nearest one. */
function rowAt(l: HTMLElement[], y: number): HTMLElement | null {
  let a = 0, b = l.length - 1
  while (a < b) { const m = (a + b) >> 1; if (l[m].getBoundingClientRect().bottom < y) a = m + 1; else b = m }
  const e = l[a]
  if (!e) return null
  const p = l[a - 1]
  if (p && y < e.getBoundingClientRect().top && y - p.getBoundingClientRect().bottom < e.getBoundingClientRect().top - y) return p
  return e
}
export function blockAtPoint(root: Element, x: number, y: number): HTMLElement | null {
  let box: Element = root, best: HTMLElement | null = null
  for (let n = 0; n < 40; n++) {
    const e = rowAt(blocksIn(box), y)
    if (!e) return best
    best = e
    if (e.dataset.x === 'cols') {
      const cs = [...e.querySelectorAll(':scope > .cols > .col')] as HTMLElement[]
      let near = cs[0], d = Infinity
      for (const c of cs) { const r = c.getBoundingClientRect(); const q = (x < r.left ? r.left - x : x > r.right ? x - r.right : 0) + (y < r.top ? r.top - y : y > r.bottom + 60 ? y - r.bottom : 0) * 2; if (q < d) { d = q; near = c } }
      if (!near) return best
      box = near; continue
    }
    if (e.dataset.x === 'tabs') { const t = e.querySelector(':scope > .tabs-in')?.children[+(e.dataset.at || 0)]; if (t && y > t.getBoundingClientRect().top) { box = t; continue } return best }
    const k = e.dataset.t ? (kidsEl(e) as HTMLElement | null) : null
    if (k?.offsetHeight && y >= k.getBoundingClientRect().top) { box = k; continue }
    return best
  }
  return best
}
const lineEl = (b: HTMLElement) => (b.dataset.t ? (b.querySelector(':scope > .ct > .line') as HTMLElement) : b)

/* ---------- where a dragged block would land ---------- */
interface Land { ed: Ed; to?: Drop; page?: string; line?: [number, number, number, number]; box?: DOMRect }
const LISTS = ['bullet', 'number', 'todo', 'toggle', 'callout']
function edAt(x: number, y: number): Ed | null {
  const el = document.elementFromPoint(x, y)
  if (!el) return null
  const b = el.closest('.pbody') as any
  if (b?.__ed) return b.__ed
  const s = el.closest('.scroller')
  return (s?.querySelector('.pbody') as any)?.__ed || null
}
export function landing(ed: Ed, x: number, y: number, moving: Set<string>, pageIn = true): Land | null {
  if (!ed.o.edit) return null
  const root = ed.view.dom, e = blockAtPoint(root, x, y)
  if (!e) return null
  const id = e.dataset.id!, r = e.getBoundingClientRect(), rtl = ed.baseDir() === 'rtl'
  for (let u: HTMLElement | null = e; u && u !== root; u = u.parentElement) if (u.dataset.b && moving.has(u.dataset.id!)) return { ed }
  const own = lineEl(e).getBoundingClientRect()
  const pad = e.dataset.t ? 3 : 0
  // Onto a page: the blocks go inside it.
  if (pageIn && e.dataset.x === 'page' && y > r.top + r.height * 0.25 && y < r.top + r.height * 0.75) { const f = find(ed.state.doc, id); const pid = f?.node.attrs.pid; if (pid && refOf(pid)?.kind !== 'db') return { ed, page: pid, box: r } }
  const inList = !!e.parentElement?.closest('.kids')
  const start = rtl ? x > r.right + 54 : x < r.left - 54, end = rtl ? x < r.left + 14 : x > r.right - 14
  const inCol = e.closest('.col')
  if ((start || end) && !inList && y > r.top && y < r.bottom) {
    const c = inCol?.getBoundingClientRect() || r
    const left = start !== rtl
    return { ed, to: { id, how: start ? 'left' : 'right' }, line: [left ? c.left - 10 : c.right + 7, c.top, 3, c.height] }
  }
  const mid = (own.top + own.bottom) / 2
  if (y < mid) return { ed, to: { id, how: 'before' }, line: [r.left, r.top - pad - 1, r.width, 3] }
  const k = e.dataset.t ? (kidsEl(e) as HTMLElement | null) : null
  const first = k?.offsetHeight ? blocksIn(k)[0] : null
  if (first && (y < (k as HTMLElement).getBoundingClientRect().top + 10 || own.bottom >= y)) { const q = first.getBoundingClientRect(); return { ed, to: { id: first.dataset.id!, how: 'before' }, line: [q.left, q.top - 2, q.width, 3] } }
  if (LISTS.includes(e.dataset.t || '') || e.dataset.tog) {
    const deep = rtl ? x < r.right - 34 : x > r.left + 34
    if (deep) { const w = 28; return { ed, to: { id, how: 'inside' }, line: [rtl ? r.left : r.left + w, r.bottom + 1, r.width - w, 3] } }
  }
  return { ed, to: { id, how: 'after' }, line: [r.left, r.bottom + pad - 1, r.width, 3] }
}
let lineD: HTMLDivElement | null = null
function draw(l: Land | null) {
  if (!lineD) { lineD = document.createElement('div'); lineD.className = 'dropline'; document.body.append(lineD) }
  if (l?.line) Object.assign(lineD.style, { display: 'block', left: l.line[0] + 'px', top: l.line[1] + 'px', width: l.line[2] + 'px', height: l.line[3] + 'px', background: '', opacity: '' })
  else if (l?.box) Object.assign(lineD.style, { display: 'block', left: l.box.x + 'px', top: l.box.y + 'px', width: l.box.width + 'px', height: l.box.height + 'px', background: 'var(--acc)', opacity: '.16' })
  else lineD.style.display = 'none'
}
/** Scrolls while something is held near the top or bottom edge. */
export function edgeScroll() {
  let raf = 0, x = 0, y = 0, again: (() => void) | null = null
  const run = () => {
    raf = requestAnimationFrame(run)
    const s = (document.elementFromPoint(x, y)?.closest('.scroller') || null) as HTMLElement | null
    if (!s) return
    const r = s.getBoundingClientRect(), d = y < r.top + 50 ? y - r.top - 50 : y > r.bottom - 50 ? y - r.bottom + 50 : 0
    if (d) { const was = s.scrollTop; s.scrollTop += Math.max(-22, Math.min(22, d / 2.4)); if (s.scrollTop !== was) again?.() }
  }
  return { at(ev: PointerEvent, f?: () => void) { x = ev.clientX; y = ev.clientY; again = f || null; raf ||= requestAnimationFrame(run) }, end() { cancelAnimationFrame(raf) } }
}
function ghostOf(ed: Ed, ids: string[]) {
  const g = document.createElement('div')
  g.className = 'dghost pbody ro'
  g.dir = ed.baseDir()
  for (const id of ids.slice(0, 6)) { const e = ed.el(id); if (!e) continue; const c = e.cloneNode(true) as HTMLElement; c.querySelectorAll('iframe,video,audio,.b-tools').forEach((x) => x.remove()); c.classList.remove('picked'); c.style.width = Math.min(520, e.offsetWidth) + 'px'; g.append(c) }
  if (ids.length > 1) { const n = document.createElement('b'); n.textContent = String(ids.length); g.append(n) }
  document.body.append(g)
  return { at: (e: PointerEvent) => { g.style.transform = `translate(${g.dir === 'rtl' ? e.clientX - g.offsetWidth + 14 : e.clientX - 14}px,${e.clientY - 8}px)` }, end: () => g.remove() }
}
function dragBlocks(e: React.PointerEvent, ed: Ed, ids: string[], tap: () => void) {
  const moving = new Set(ids), sc = edgeScroll()
  const wrap = ed.view.dom.closest('.body-w')
  let g: ReturnType<typeof ghostOf> | null = null, l: Land | null = null, leaf: HTMLElement | null = null
  drag(e, (_x, _y, ev) => {
    if (!g) { g = ghostOf(ed, ids); ed.pick(ids); wrap?.classList.add('moving') }
    g.at(ev)
    const look = () => {
      leaf?.classList.remove('into')
      leaf = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-leaf]') as HTMLElement | null
      if (leaf && S.pages.get(leaf.dataset.leaf!)?.kind === 'page' && leaf.dataset.leaf !== ed.id) { leaf.classList.add('into'); l = null; draw(null); return }
      leaf = null
      const to = edAt(ev.clientX, ev.clientY)
      l = to ? landing(to, ev.clientX, ev.clientY, to === ed ? moving : new Set()) : null
      draw(l)
    }
    look(); sc.at(ev, look)
  }, (moved, ev) => {
    sc.end(); g?.end(); draw(null); wrap?.classList.remove('moving')
    const into = leaf?.dataset.leaf
    leaf?.classList.remove('into')
    if (!moved) { if (ev) tap(); return }
    if (!ev) return
    if (into) { sendBlocks(ed, ids, into); return }
    if (!l) return
    if (l.page) { sendBlocks(ed, ids, l.page); return }
    const to = l.to
    if (!to) return
    if (l.ed === ed) { ed.edit((tr) => { if (!move(tr, ids, to)) return false; pickBlocks(tr, ids); return true }); return }
    // Into another page that is open beside this one.
    const ns = roots(ed.state.doc, ids).map((r) => r.node)
    l.ed.edit((tr) => place(tr, ns, to))
    ed.remove(ids)
  }, 4)
}
/** Files and pages dropped from outside use the same rules and the same line. */
dropAt.f = (ed, x, y) => landing(ed, x, y, new Set(), false)?.to || null
dropAt.off = () => draw(null)
document.addEventListener('dragover', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return
  const ed = edAt(e.clientX, e.clientY)
  if (!ed?.o.edit) { draw(null); return }
  e.preventDefault()
  draw(landing(ed, e.clientX, e.clientY, new Set(), false))
})
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) draw(null) })
document.addEventListener('drop', (e) => {
  draw(null)
  if (!e.dataTransfer?.files.length || e.defaultPrevented) return
  // A file dropped beside the text still belongs to the page; anywhere else it must not replace the app.
  const ed = edAt(e.clientX, e.clientY)
  e.preventDefault()
  if (ed?.o.edit && (e.target as Element).closest('.scroller')) import('./clip.ts').then((m) => m.putFiles(ed, [...e.dataTransfer!.files], landing(ed, e.clientX, e.clientY, new Set(), false)?.to))
})
let over: Land | null = null
pageDrop.over = (ev) => { const ed = edAt(ev.clientX, ev.clientY); over = ed ? landing(ed, ev.clientX, ev.clientY, new Set(), false) : null; draw(over); return !!over?.to }
pageDrop.off = () => { over = null; draw(null) }
pageDrop.drop = (_ev, id) => {
  const l = over
  over = null; draw(null)
  if (!l?.to || l.ed.id === id) return
  const b = bid()
  l.ed.edit((tr) => place(tr, [schema.nodes.page.create({ id: b, pid: id, link: true })], l.to!))
  toast(L(`اتحط لينك لصفحة "${refOf(id)?.title || UNTITLED()}"`, `Linked "${refOf(id)?.title || UNTITLED()}" here`), { act: { label: L('انقلها هنا', 'Move it here'), f: () => { l.ed.remove([b]); moveTo(id, { parent: l.ed.id }) } } })
}

/* ---------- the handle ---------- */
export function Handle({ ed, wrap }: { ed: Ed; wrap: RefObject<HTMLDivElement | null> }) {
  const [at, setAt] = useState<{ id: string; x: number; y: number; one: boolean } | null>(null)
  const hold = useRef(false)
  const cur = useRef<string | null>(null)
  useEffect(() => {
    if (touch) return
    const w = wrap.current!
    const zone = (ed.o.nested ? w : w.closest('.scroller') || w) as HTMLElement
    let raf = 0, ev: PointerEvent | null = null
    const show = () => {
      raf = 0
      if (!ev || hold.current || ed.dead) return
      const t = ev.target as Element
      if (t.closest?.('.hndl')) return
      // Inside a synced block its own handle shows instead.
      const inner = t.closest?.('.body-w')
      if (inner && inner !== w && w.contains(inner)) { hide(); return }
      const r = ed.view.dom.getBoundingClientRect()
      if (ev.clientY < r.top - 6 || ev.clientY > r.bottom + 6 || t.closest?.('.p-side')) { hide(); return }
      const b = blockAtPoint(ed.view.dom, ev.clientX, ev.clientY)
      if (!b) { hide(); return }
      place(b)
    }
    const place = (b: HTMLElement) => {
      const id = b.dataset.id!
      const o = w.getBoundingClientRect(), r = b.getBoundingClientRect(), l = lineEl(b), lr = l.getBoundingClientRect()
      const lh = b.dataset.t ? parseFloat(getComputedStyle(l).lineHeight) || 24 : Math.min(lr.height, 32)
      const one = !!b.closest('.col') || !!b.parentElement?.closest('.kids') || !ed.o.edit
      const wide = one ? 22 : 46
      const x = (ed.baseDir() === 'rtl' ? r.right + 3 : r.left - wide - 3) - o.left
      const pt = b.dataset.t ? parseFloat(getComputedStyle(l).paddingTop) || 0 : 0
      const y = lr.top - o.top + pt + (lh - 24) / 2
      cur.current = id
      setAt((p) => (p && p.id === id && Math.abs(p.x - x) < 1 && Math.abs(p.y - y) < 1 && p.one === one ? p : { id, x, y, one }))
    }
    const hide = () => { if (hold.current) return; cur.current = null; setAt(null) }
    const mv = (e: PointerEvent) => { if (e.buttons || document.body.classList.contains('dragging')) return; ev = e; raf ||= requestAnimationFrame(show) }
    const out = () => { ev = null; if (!hold.current && !popOpen()) hide() }
    const key = () => hide()
    zone.addEventListener('pointermove', mv); zone.addEventListener('pointerleave', out); ed.view.dom.addEventListener('keydown', key)
    return () => { zone.removeEventListener('pointermove', mv); zone.removeEventListener('pointerleave', out); ed.view.dom.removeEventListener('keydown', key); cancelAnimationFrame(raf) }
  }, [ed])
  if (!at || !find(ed.state.doc, at.id)) return null
  const add = (up: boolean) => {
    const f = find(ed.state.doc, at.id)!
    if (isText(f.node) && f.node.attrs.t === 'p' && !lineOf(f.node).content.size && !kidsOf(f.node).length) { ed.openSlash(at.id); return }
    const n = newBlk()
    ed.edit((tr) => { const g = find(tr.doc, at.id)!; tr.insert(up ? g.pos : g.pos + g.node.nodeSize, n); caretIn(tr, n.attrs.id); return true })
    ed.openSlash()
  }
  const open = (el: Element) => {
    const ids = ed.picked().includes(at.id) ? ed.picked() : [at.id]
    ed.pick(ids)
    hold.current = true
    menu(el, blockItems(ed, ids, el), { w: 262, side: ed.baseDir() === 'rtl' ? 'right-start' : 'left-start', search: L('ابحث عن أمر', 'Search actions'), onClose: () => { hold.current = false } })
  }
  return <div className="hndl" style={{ left: at.x, top: at.y }} contentEditable={false}>
    {!at.one && <Ib tip={L('ضيف تحته\nوفوقه مع ', 'Add below\nAbove with ') + (isMac ? '⌥' : 'Alt')} onPointerDown={(e: any) => e.preventDefault()} onClick={(e: any) => add(e.altKey)}><Plus size={17} /></Ib>}
    <Ib className="grip" tip={ed.o.edit ? L('اسحب للنقل\nدوس للخيارات', 'Drag to move\nClick for options') : L('خيارات', 'Options')} onPointerDown={(e: any) => { if (e.button) return; e.preventDefault(); const el = e.currentTarget; if (!ed.o.edit) { open(el); return } const ids = ed.picked().includes(at.id) ? ed.picked() : [at.id]; dragBlocks(e, ed, ids, () => open(el)) }}><GripVertical size={16} /></Ib>
  </div>
}

/* ---------- choosing blocks by drawing a box ---------- */
export function marquee(e: React.PointerEvent, ed: Ed | null, tap?: () => void) {
  if (!ed || e.button || touch) return
  const t = e.target as Element
  // A list drawn over the page still tells the page it was pressed. That press is not on the page.
  if (!e.currentTarget.contains(t)) return
  if (t.closest('.line,button,a,input,textarea,select,[data-live],.ax,.hd,table,pre,.hndl,.p-head,.db,[data-pop],.nomarq')) return
  const box = document.createElement('div')
  box.className = 'marq'
  const sc = (t.closest('.scroller') || document.documentElement) as HTMLElement
  const r0 = sc.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY - r0.top + sc.scrollTop
  const es = edgeScroll()
  let last = ''
  e.preventDefault()
  ;(document.activeElement as HTMLElement | null)?.blur?.()
  drag(e, (_x, _y, ev) => {
    const go = () => {
      const top = sc.getBoundingClientRect().top, a = y0 - sc.scrollTop + top, b = ev.clientY
      const x1 = Math.min(x0, ev.clientX), x2 = Math.max(x0, ev.clientX), y1 = Math.min(a, b), y2 = Math.max(a, b)
      Object.assign(box.style, { left: x1 + 'px', top: y1 + 'px', width: x2 - x1 + 'px', height: y2 - y1 + 'px' })
      const ids = inBox(ed.view.dom, x1, y1, x2, y2)
      const k = ids.join()
      if (k !== last) { last = k; ed.view.dispatch(pickBlocks(ed.state.tr, ids)) }
    }
    if (!box.isConnected) document.body.append(box)
    go(); es.at(ev, go)
  }, (moved) => { es.end(); box.remove(); if (!moved) { if (ed.picked().length) ed.pick(null); tap?.() } else if (last) ed.view.focus() }, 5)
}
function inBox(root: Element, x1: number, y1: number, x2: number, y2: number): string[] {
  const out: string[] = []
  for (const b of blocksIn(root)) {
    const r = b.getBoundingClientRect()
    if (r.bottom < y1) continue
    if (r.top > y2) break
    if (b.dataset.x === 'cols') { const got = [...b.querySelectorAll(':scope > .cols > .col')].filter((c) => { const q = c.getBoundingClientRect(); return q.right > x1 && q.left < x2 }).flatMap((c) => inBox(c, x1, y1, x2, y2)); out.push(...got); continue }
    const k = b.dataset.t ? (kidsEl(b) as HTMLElement | null) : null
    if (k?.offsetHeight && k.getBoundingClientRect().top < y1) { out.push(...inBox(k, x1, y1, x2, y2)); continue }
    if (r.right > x1 - 2000 && r.left < x2 + 2000) out.push(b.dataset.id!)
  }
  return out
}
