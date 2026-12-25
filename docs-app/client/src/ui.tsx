// The building blocks of every screen: menus, windows, switches, faces, icons.
import { Component, Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as KE, type ReactNode, type RefObject, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { autoUpdate, computePosition, flip, offset, shift, size, type Placement } from '@floating-ui/react'
import { Bot, Check, ChevronLeft, ChevronRight, FileText, Loader2, Search, Table2, X } from 'lucide-react'
import type { Icon } from '../../shared/types.ts'
import { fold } from '../../shared/engine.ts'
import { isBot } from '../../shared/agents.ts'
import { bump, person, S, toasts, untoast, useT, type Person } from './store.ts'
import { L, rtl } from './i18n.ts'
import { PICONS } from './picons.ts'

export const cx = (...a: (string | false | null | undefined | 0)[]) => a.filter(Boolean).join(' ')
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
export const touch = matchMedia('(pointer: coarse)').matches
const phone = matchMedia('(max-width: 640px)')
/** True on a phone-sized window, and again when the window changes size. */
export const onPhone = () => phone.matches
export const usePhone = () => useSyncExternalStore((f) => { phone.addEventListener('change', f); return () => phone.removeEventListener('change', f) }, () => phone.matches)
/** "Mod+K" as people on this computer know it. */
export const keys = (k: string) => (isMac ? k.replace('Mod', '⌘').replace('Shift', '⇧').replace('Alt', '⌥').replace(/\+/g, '') : k.replace('Mod', 'Ctrl'))
export const Fwd = (p: { size?: number }) => (rtl() ? <ChevronLeft {...p} size={p.size || 16} /> : <ChevronRight {...p} size={p.size || 16} />)

/* ---------- floating things ---------- */
export type Anchor = Element | { x: number; y: number } | DOMRect | null
export interface PopO { side?: Placement; cls?: string; w?: number | string; onClose?: () => void; gap?: number; match?: boolean; quiet?: boolean; bare?: boolean; fixed?: boolean; id?: string; over?: boolean; soft?: boolean }
interface PopE { n: number; anchor: Anchor; render: (close: () => void) => ReactNode; o: PopO; under?: number }
let pops: PopE[] = []
let pn = 0
export function pop(anchor: Anchor, render: (close: () => void) => ReactNode, o: PopO = {}): () => void {
  if (o.id && pops.some((p) => p.o.id === o.id)) { pops.filter((p) => p.o.id === o.id).forEach((p) => shutPop(p.n)); return () => {} }
  // A popover opened from inside another one sits on top of it; anything else replaces it.
  const host = anchor instanceof Element ? (anchor.closest('[data-pop]') as HTMLElement | null) : null
  const under = host ? +host.dataset.pop! : undefined
  if (!o.quiet) { const keep = new Set<number>(); for (let u = under; u; u = pops.find((p) => p.n === u)?.under) keep.add(u); for (const p of [...pops]) if (!keep.has(p.n) && !p.o.quiet) shutPop(p.n) }
  const e: PopE = { n: ++pn, anchor, render, o, under }
  pops = [...pops, e]
  bump('pops')
  return () => shutPop(e.n)
}
function shutPop(n: number) {
  const e = pops.find((p) => p.n === n)
  if (!e) return
  for (const c of pops.filter((p) => p.under === n)) shutPop(c.n)
  pops = pops.filter((p) => p.n !== n)
  bump('pops')
  e.o.onClose?.()
}
/** Puts the keyboard inside a floating box: in its search field, its first field, or the list itself. */
function enterPop(n?: number) {
  const el = n && document.querySelector<HTMLElement>(`[data-pop="${n}"]`)
  if (!el) return
  delete el.dataset.soft
  if (!el.contains(document.activeElement)) el.querySelector<HTMLElement>(touch ? '.menu' : '.msearch input, input.inp, .menu')?.focus({ preventScroll: true })
}
/** Closes a box and gives the keyboard back to the one it came from. */
function stepBack(n: number) { const u = pops.find((p) => p.n === n)?.under; shutPop(n); enterPop(u) }
export const closePops = () => { for (const p of [...pops]) shutPop(p.n) }
export const popOpen = () => pops.length > 0
/** Whose app this is: the company's own logo and name, or ours. A wide logo already says the name, so it stands alone. */
export function Mark({ logo, name }: { logo?: string; name?: string }) {
  const [wide, setWide] = useState(false)
  if (!logo) return <><span className="logo"><img src="/logo.png" alt="DigiTell" /></span><b>Docs</b></>
  return <><span className="logo is-own"><img src={logo} alt={wide ? name : ''} onLoad={(e) => setWide(e.currentTarget.naturalWidth > e.currentTarget.naturalHeight * 2.2)} /></span>{!wide && <b className="ell" dir="auto">{name}</b>}</>
}
const rectOf = (a: Anchor): DOMRect => (a instanceof Element ? a.getBoundingClientRect() : a instanceof DOMRect ? a : a ? new DOMRect(a.x, a.y, 0, 0) : new DOMRect(innerWidth / 2, innerHeight / 3, 0, 0))

function PopBox({ e }: { e: PopE }) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useCallback(() => shutPop(e.n), [e.n])
  // One that opened because the mouse rested on a row leaves the keyboard where it was, until the mouse goes in.
  const [was] = useState(() => (e.o.soft ? (document.activeElement as HTMLElement | null) : null))
  useLayoutEffect(() => { if (was?.isConnected && document.activeElement !== was) was.focus({ preventScroll: true }) }, [])
  useLayoutEffect(() => {
    const el = ref.current!
    const v = { getBoundingClientRect: () => rectOf(e.anchor), ...(e.anchor instanceof Element ? { contextElement: e.anchor } : {}) }
    // It lines up with the side its button starts from, also on a page that runs the other way than the menus.
    const up = e.anchor instanceof Element ? e.anchor.parentElement : null, turned = !!up && getComputedStyle(up).direction !== getComputedStyle(el).direction
    const side = e.o.side || 'bottom-start', place = (turned && /^(top|bottom)-/.test(side) ? side.replace(/start|end/, (x) => (x === 'start' ? 'end' : 'start')) : side) as Placement
    const put = () => {
      if (e.anchor instanceof Element && !e.anchor.isConnected) { if (!el.style.left) { el.style.left = innerWidth / 2 - el.offsetWidth / 2 + 'px'; el.style.top = '80px'; el.style.opacity = '' } return }
      computePosition(v, el, {
        placement: place, strategy: 'fixed',
        middleware: [offset(e.o.over ? ({ rects }) => -rects.reference.height : e.o.gap ?? 6), ...(e.o.over ? [] : [flip({ padding: 8, fallbackAxisSideDirection: 'end' })]), shift({ padding: 8, crossAxis: !!e.o.over }), size({ padding: 8, apply({ availableHeight, rects }) { el.style.maxHeight = Math.max(140, availableHeight) + 'px'; if (e.o.match) { el.style.minWidth = rects.reference.width + 'px'; if (e.o.over) el.style.minHeight = rects.reference.height + 'px' } } })],
      }).then((p) => { el.style.left = Math.round(p.x) + 'px'; el.style.top = Math.round(p.y) + 'px'; el.style.opacity = '' })
    }
    return e.o.fixed ? (put(), undefined) : autoUpdate(v as any, el, put, { ancestorScroll: e.anchor instanceof Element })
  }, [e])
  return <div ref={ref} className={cx('pop', e.o.cls, e.o.bare && 'bare')} data-pop={e.n} data-soft={e.o.soft ? '' : undefined} onPointerEnter={e.o.soft ? (ev) => { if (ref.current!.contains(ev.target as Node) && 'soft' in ref.current!.dataset) enterPop(e.n) } : undefined} style={{ width: e.o.w, opacity: 0 }}>{e.render(close)}</div>
}
export function PopLayer() {
  useT('pops')
  useEffect(() => {
    const down = (ev: PointerEvent) => {
      const t = ev.target as Element
      if (!pops.length || !t.isConnected || t.classList?.contains('pop-veil')) return
      const inside = t.closest?.('[data-pop]') as HTMLElement | null
      const keep = new Set<number>()
      for (let u = inside ? +inside.dataset.pop! : 0; u; u = pops.find((p) => p.n === u)?.under || 0) keep.add(u)
      for (const p of [...pops].reverse()) if (!keep.has(p.n) && !(p.anchor instanceof Element && p.anchor.contains(t) && p.o.id)) shutPop(p.n)
    }
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && pops.length && !pops[pops.length - 1].o.quiet) { ev.stopPropagation(); ev.preventDefault(); stepBack(pops[pops.length - 1].n) } }
    addEventListener('pointerdown', down, true)
    addEventListener('keydown', key, true)
    return () => { removeEventListener('pointerdown', down, true); removeEventListener('keydown', key, true) }
  }, [])
  // On a phone a menu comes up from the bottom, over a veil. A tap on the veil closes it and does nothing else.
  const sheet = pops.findIndex((p) => !p.o.bare && !p.o.quiet && !/\bmini\b/.test(p.o.cls || ''))
  return createPortal(<>{pops.map((e, i) => <Safe key={e.n}>{i === sheet && <div className="pop-veil" onClick={() => stepBack(pops[pops.length - 1].n)} />}<PopBox e={e} /></Safe>)}</>, document.body)
}

/* ---------- menus ---------- */
export interface Item {
  id?: string; icon?: ReactNode; text?: string; desc?: string; hint?: string; right?: ReactNode; on?: boolean; danger?: boolean; off?: boolean
  f?: (e?: any) => void; sub?: () => ReactNode; subW?: number; keep?: boolean; sw?: boolean; head?: string; sep?: boolean; find?: string; node?: ReactNode; drag?: ReactNode
}
/** A menu inside a menu: choosing something closes them all. */
export const MenuOf = ({ items }: { items: Item[] }) => <Menu items={items} close={closePops} />
export function Menu({ items, search, close, empty, foot, top, onPick }: { items: Item[]; search?: string | boolean; close: () => void; empty?: string; foot?: ReactNode; top?: ReactNode; onPick?: () => void }) {
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const f = fold(q.trim())
    if (!f) return items
    return items.filter((i) => !i.head && !i.sep && !i.node && fold((i.text || '') + ' ' + (i.find || '')).includes(f))
  }, [items, q])
  const can = (i?: Item) => !!i && !i.head && !i.sep && !i.node && !i.off
  const first = Math.max(0, list.findIndex(can))
  const [at, setAt] = useState(search ? first : -1)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (q) setAt(list.findIndex(can)) }, [q])
  useEffect(() => { if (!search && !box.current?.closest('[data-soft]')) box.current?.focus({ preventScroll: true }) }, [])
  useEffect(() => { box.current?.querySelector('.mi.at')?.scrollIntoView({ block: 'nearest' }) }, [at])
  // A side menu opens when the mouse rests on its row, and gives way when it rests on another. On the way to it the mouse may cross other rows.
  const side = useRef<{ el: Element; n: number } | null>(null), over = useRef<Element | null>(null), soon = useRef(0)
  useEffect(() => () => clearTimeout(soon.current), [])
  const openSub = (i: Item, el: Element, soft = false) => {
    clearTimeout(soon.current)
    if (side.current?.el === el && pops.some((p) => p.n === side.current!.n)) { if (!soft) enterPop(side.current.n); return }
    pop(el, () => i.sub!(), { side: rtl() ? 'left-start' : 'right-start', gap: 4, w: i.subW, soft })
    side.current = { el, n: pn }
  }
  const rest = (e: React.PointerEvent, i: Item, n: number) => {
    if (at !== n) setAt(n)
    const el = e.currentTarget, s = side.current
    if (e.pointerType !== 'mouse' || over.current === el) return
    over.current = el
    clearTimeout(soon.current)
    if (i.sub && !i.off) soon.current = window.setTimeout(() => openSub(i, el, true), s ? 200 : 110)
    else if (s) soon.current = window.setTimeout(() => {
      const a = document.activeElement as HTMLInputElement | null
      if (a?.value && a.closest(`[data-pop="${s.n}"]`)) return
      side.current = null; shutPop(s.n)
    }, 280)
  }
  const away = () => { over.current = null; clearTimeout(soon.current) }
  const run = (i: Item, el: Element) => {
    if (i.off) return
    if (i.sub) { openSub(i, el); return }
    i.f?.(el)
    onPick?.()
    if (!i.keep && i.sw === undefined) close()
  }
  const key = (e: KE) => {
    const step = (d: number) => { let n = at; for (let k = 0; k < list.length; k++) { n = (n + d + list.length) % list.length; if (can(list[n])) break } setAt(n); e.preventDefault(); e.stopPropagation() }
    if (e.key === 'ArrowDown') step(1)
    else if (e.key === 'ArrowUp') step(at < 0 ? 0 : -1)
    else if (e.key === 'Enter' || (e.key === (rtl() ? 'ArrowLeft' : 'ArrowRight') && list[at]?.sub)) { const i = list[at]; if (can(i)) { e.preventDefault(); e.stopPropagation(); run(i, box.current!.querySelector('.mi.at')!) } }
    else if (e.key === (rtl() ? 'ArrowRight' : 'ArrowLeft') && !q) { const n = +(box.current!.closest<HTMLElement>('[data-pop]')?.dataset.pop || 0); if (pops.find((p) => p.n === n)?.under && !(e.target as HTMLInputElement).value) { e.preventDefault(); e.stopPropagation(); stepBack(n) } }
  }
  return (
    <div className="menu" ref={box} tabIndex={-1} onKeyDown={key} role="menu">
      {top}
      {search && <div className="msearch"><Search size={15} /><input autoFocus={!touch} value={q} onChange={(e) => setQ(e.target.value)} placeholder={typeof search === 'string' ? search : L('ابحث', 'Search')} /></div>}
      <div className="mlist" onPointerLeave={away}>
        {list.map((i, n) => i.node ? <Fragment key={i.id || n}>{i.node}</Fragment> : i.head ? <div className="mhead" key={'h' + n}>{i.head}</div> : i.sep ? <div className="msep" key={'s' + n} /> : (
          <div key={i.id || n} role="menuitem" className={cx('mi', n === at && 'at', i.danger && 'danger', i.off && 'off', !!i.desc && 'tall')} onPointerMove={(e) => rest(e, i, n)} onClick={(e) => run(i, e.currentTarget)}>
            {i.drag}
            {i.icon !== undefined && <span className="mic">{i.icon}</span>}
            <span className="mtx"><span>{i.text}</span>{i.desc && <small>{i.desc}</small>}</span>
            {i.hint && <kbd>{i.hint}</kbd>}
            {i.right}
            {i.sw !== undefined && <span className={cx('sw', i.sw && 'on')}><i /></span>}
            {i.on && <Check size={15} className="mck" />}
            {i.sub && <span className="marr"><Fwd size={15} /></span>}
          </div>
        ))}
        {!list.length && <div className="mempty">{empty || L('مفيش نتايج', 'No results')}</div>}
      </div>
      {foot}
    </div>
  )
}
export const menu = (a: Anchor, items: Item[] | (() => Item[]), o: PopO & { search?: string | boolean; empty?: string } = {}) => pop(a, (close) => <LiveMenu items={items} close={close} search={o.search} empty={o.empty} />, { w: 240, ...o })
/** Menus whose items can change while open are given as a function. */
function LiveMenu({ items, ...p }: { items: Item[] | (() => Item[]); close: () => void; search?: string | boolean; empty?: string }) {
  const [, re] = useState(0)
  return <Menu items={typeof items === 'function' ? items() : items} onPick={() => re((n) => n + 1)} {...p} />
}
/** A menu that opens where someone right-clicked. */
export const ctx = (e: { clientX: number; clientY: number; preventDefault(): void; stopPropagation?(): void }, items: Item[] | (() => Item[]), o: PopO & { search?: string | boolean } = {}) => { e.preventDefault(); e.stopPropagation?.(); return menu({ x: e.clientX, y: e.clientY }, items, { gap: 2, ...o }) }

/* ---------- windows ---------- */
interface Win { n: number; render: (close: () => void) => ReactNode; cls?: string; onClose?: () => void; hold?: boolean }
let wins: Win[] = []
export function modal(render: (close: () => void) => ReactNode, o: { cls?: string; onClose?: () => void; hold?: boolean } = {}): () => void {
  closePops()
  const w: Win = { n: ++pn, render, ...o }
  wins = [...wins, w]
  bump('wins')
  return () => shutWin(w.n)
}
function shutWin(n: number) { const w = wins.find((x) => x.n === n); if (!w) return; wins = wins.filter((x) => x.n !== n); bump('wins'); w.onClose?.() }
export const winOpen = () => wins.length > 0
export function WinLayer() {
  useT('wins')
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && wins.length && !pops.length) { const w = wins[wins.length - 1]; if (!w.hold) { e.stopPropagation(); shutWin(w.n) } } }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
  return createPortal(<>{wins.map((w) => <div key={w.n} className="veil" onPointerDown={(e) => { if (e.target === e.currentTarget && !w.hold) shutWin(w.n) }}><div className={cx('win', w.cls)} role="dialog" aria-modal="true"><Safe>{w.render(() => shutWin(w.n))}</Safe></div></div>)}</>, document.body)
}
export function ask(o: { title: string; text?: ReactNode; yes?: string; no?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((ok) => {
    let r = false
    modal((close) => (
      <div className="ask"><h3>{o.title}</h3>{o.text && <p>{o.text}</p>}
        <div className="row end"><button className="btn" onClick={close}>{o.no || L('إلغاء', 'Cancel')}</button><button autoFocus className={cx('btn', o.danger ? 'bad' : 'main')} onClick={() => { r = true; close() }}>{o.yes || L('تمام', 'OK')}</button></div>
      </div>
    ), { cls: 'small', onClose: () => ok(r) })
  })
}
export function askText(o: { title: string; text?: string; value?: string; place?: string; yes?: string; long?: boolean }): Promise<string | null> {
  return new Promise((ok) => {
    let r: string | null = null
    modal((close) => <AskText o={o} done={(v) => { r = v; close() }} close={close} />, { cls: 'small', onClose: () => ok(r) })
  })
}
function AskText({ o, done, close }: any) {
  const [v, setV] = useState(o.value || '')
  return <form className="ask" onSubmit={(e) => { e.preventDefault(); done(v) }}><h3>{o.title}</h3>{o.text && <p>{o.text}</p>}{o.long ? <textarea className="inp" autoFocus rows={5} value={v} placeholder={o.place} onChange={(e) => setV(e.target.value)} dir="auto" /> : <input className="inp" autoFocus value={v} placeholder={o.place} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()} dir="auto" />}
    <div className="row end"><button type="button" className="btn" onClick={close}>{L('إلغاء', 'Cancel')}</button><button className="btn main">{o.yes || L('حفظ', 'Save')}</button></div></form>
}

export function ToastLayer() {
  useT('toast')
  return createPortal(<div className="toasts" aria-live="polite">{toasts.list.map((t) => <div key={t.id} className={cx('toast', t.bad && 'bad')}>{t.busy && <Loader2 size={16} className="spin" />}<span>{t.text}</span>{t.act && <button onClick={() => { t.act!.f(); untoast(t.id) }}>{t.act.label}</button>}{!t.busy && <button className="x" aria-label={L('إغلاق', 'Close')} onClick={() => untoast(t.id)}><X size={14} /></button>}</div>)}</div>, document.body)
}
/** Names for buttons that only show an icon. */
export function TipLayer() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (touch) return
    let t: any, cur: HTMLElement | null = null
    const hide = () => { clearTimeout(t); cur = null; if (ref.current) ref.current.style.display = 'none' }
    const over = (e: Event) => {
      const el = (e.target as Element).closest?.('[data-tip]') as HTMLElement | null
      if (el === cur) return
      hide()
      if (!el) return
      cur = el
      t = setTimeout(() => {
        const box = ref.current
        if (!box || !el.isConnected || !el.dataset.tip) return
        const [a, k] = el.dataset.tip.split('|')
        box.textContent = a
        if (k) { const b = document.createElement('kbd'); b.textContent = keys(k); box.append(b) }
        box.style.display = 'block'
        computePosition(el, box, { placement: (el.dataset.side as Placement) || 'bottom', strategy: 'fixed', middleware: [offset(6), flip(), shift({ padding: 6 })] }).then((p) => { box.style.left = p.x + 'px'; box.style.top = p.y + 'px' })
      }, 450)
    }
    addEventListener('mouseover', over); addEventListener('pointerdown', hide, true); addEventListener('keydown', hide, true); addEventListener('scroll', hide, true)
    return () => { removeEventListener('mouseover', over); removeEventListener('pointerdown', hide, true); removeEventListener('keydown', hide, true); removeEventListener('scroll', hide, true) }
  }, [])
  return createPortal(<div ref={ref} className="tip" role="tooltip" />, document.body)
}

/** Keeps one broken part from taking the whole screen with it. */
export class Safe extends Component<{ children: ReactNode; small?: boolean }, { e: any }> {
  state = { e: null as any }
  static getDerivedStateFromError(e: any) { return { e } }
  componentDidCatch(e: any) { console.error(e) }
  render() { return this.state.e ? <div className="broken">{L('الجزء ده ماظهرش صح.', 'This part could not be shown.')} <button className="lnk" onClick={() => this.setState({ e: null })}>{L('جرب تاني', 'Try again')}</button></div> : this.props.children }
}

/* ---------- small pieces ---------- */
export const Ib = ({ tip, on, children, className, side, ...p }: any) => <button type="button" className={cx('ib', on && 'on', className)} data-tip={tip} data-side={side} aria-label={tip?.split('|')[0]} {...p}>{children}</button>
export const Sw = ({ on, set, off }: { on: boolean; set: (v: boolean) => void; off?: boolean }) => <button type="button" role="switch" aria-checked={on} disabled={off} className={cx('sw', on && 'on')} onClick={() => set(!on)}><i /></button>
export const Spin = ({ size: s = 18 }: { size?: number }) => <Loader2 size={s} className="spin" />
export const Loading = () => <div className="loading"><Spin size={22} /></div>

const initials = (n: string) => { const w = n.trim().split(/\s+/); const a = (w[0]?.[0] || '') + (w[1]?.[0] || ''); return /[a-z]/i.test(a) ? a.toUpperCase() : (w[0] || '').slice(0, 1) }
/** An agent's own sign: its icon on a soft square, so that nobody takes it for a person. */
export const BotPic = ({ icon, s = 22, cls, tip }: { icon?: any; s?: number; cls?: string; tip?: string }) => <span className={cx('av is-bot', cls)} style={{ width: s, height: s, borderRadius: Math.max(4, s * 0.3) }} data-tip={tip}>{icon ? <PIcon icon={icon} s={Math.round(s * 0.64)} /> : <Bot size={Math.round(s * 0.62)} strokeWidth={1.9} />}</span>
export function Face({ id, p, s = 22, tip = true, cls }: { id?: string | null; p?: Person; s?: number; tip?: boolean; cls?: string }) {
  const u = p || person(id)
  if (u?.bot || (!u && isBot(id))) return <BotPic icon={u?.icon} s={s} cls={cls} tip={tip ? u?.name : undefined} />
  const st: CSSProperties = { width: s, height: s, fontSize: Math.max(8, s * 0.42), background: u?.avatar ? undefined : (u?.color || '#a79f96') }
  return <span className={cx('av', cls)} style={st} data-tip={tip ? u?.name : undefined}>{u?.avatar ? <img src={u.avatar} alt="" /> : initials(u?.name || '؟')}</span>
}
export function Faces({ ids, s = 24, max = 4 }: { ids: string[]; s?: number; max?: number }) {
  return <span className="faces">{ids.slice(0, max).map((i) => <Face key={i} id={i} s={s} />)}{ids.length > max && <span className="av more" style={{ width: s, height: s, fontSize: s * 0.4 }}>+{ids.length - max}</span>}</span>
}
export const FG: Record<string, string> = { default: 'var(--mut)', gray: '#8f8880', brown: '#9a6b4c', orange: '#d9772b', yellow: '#cf9a1c', green: '#3f9d6d', blue: '#4a83dd', purple: '#8f63cf', pink: '#cf5a93', red: '#d8534a' }
export function PIcon({ icon, s = 18, kind, empty }: { icon?: Icon; s?: number; kind?: string; empty?: boolean }) {
  if (icon?.t === 'emoji') return <span className="em" style={{ fontSize: s * 0.92, width: s, height: s }}>{icon.v}</span>
  if (icon?.t === 'img') return <img className="pimg" src={icon.v} alt="" style={{ width: s, height: s }} />
  if (icon?.t === 'icon' && PICONS[icon.v]) { const I = PICONS[icon.v]; return <I size={s} color={FG[icon.c || 'default']} strokeWidth={1.9} /> }
  if (kind === 'db') return <Table2 size={s} className="dim" strokeWidth={1.75} />
  return <FileText size={s} className={cx('dim', empty && 'faint')} strokeWidth={1.75} />
}
export const Tag = ({ c, children, dot }: { c?: string; children: ReactNode; dot?: boolean }) => <span className={cx('tag', 'c-' + (c || 'default'), dot && 'dot')}>{dot && <i />}{typeof children === 'string' ? <bdi>{children}</bdi> : children}</span>

/** A name that becomes a text box when clicked. */
export function Edit({ value, set, place, className, start, onDone }: { value: string; set: (v: string) => void; place?: string; className?: string; start?: boolean; onDone?: () => void }) {
  const [v, setV] = useState<string | null>(start ? value : null)
  if (v === null) return <span className={cx('edit', className, !value && 'ph')} dir="auto" onClick={() => setV(value)}>{value || place}</span>
  const end = (save: boolean) => { if (save && v !== value) set(v); setV(null); onDone?.() }
  return <input autoFocus className={cx('edit in', className)} dir="auto" value={v} placeholder={place} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} onBlur={() => end(true)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); end(true) } if (e.key === 'Escape') { e.stopPropagation(); end(false) } }} />
}
/** Text box that grows with what is written. */
export function Grow({ value, onChange, className, ...p }: any) {
  const r = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => { const e = r.current!; e.style.height = '0'; e.style.height = e.scrollHeight + 'px' }, [value])
  return <textarea ref={r} rows={1} dir="auto" className={cx('grow', className)} value={value} onChange={onChange} {...p} />
}
/** Puts other text in a box together with the place to go on writing, so that what is typed at once after it lands where it should. */
export const retype = (e: HTMLTextAreaElement, v: string, a: number, b = a) => { e.focus(); e.value = v; e.setSelectionRange(a, b) }
export function useOutside(ref: RefObject<Element | null>, f: () => void) {
  useEffect(() => { const d = (e: PointerEvent) => { const t = e.target as Element; if (ref.current && !ref.current.contains(t) && !t.closest?.('[data-pop],.veil')) f() }; addEventListener('pointerdown', d, true); return () => removeEventListener('pointerdown', d, true) })
}
export function useSize<T extends Element>(): [RefObject<T | null>, number] {
  const r = useRef<T>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => { const o = new ResizeObserver((e) => setW(e[0].contentRect.width)); if (r.current) { setW(r.current.getBoundingClientRect().width); o.observe(r.current) } return () => o.disconnect() }, [])
  return [r, w]
}
/** Follows a drag from a pointer press until release. */
export function drag(e: { clientX: number; clientY: number; pointerId?: number; pointerType?: string; target?: EventTarget | null; currentTarget?: EventTarget | null }, move: (dx: number, dy: number, ev: PointerEvent) => void, end?: (moved: boolean, ev: PointerEvent | null) => void, slack = 3) {
  const x = e.clientX, y = e.clientY, el = e.target as Element | null, box = e.currentTarget as Element | null
  // A finger that moves at once scrolls the page. One that rests for a moment picks the thing up, and one that is lifted again without moving asks for its menu.
  const rest = e.pointerType === 'touch' && !!el && !still(el)
  let on = false, held = !rest
  const wait = rest ? window.setTimeout(() => { held = true; box?.classList.add('is-held'); navigator.vibrate?.(8) }, 320) : 0
  const m = (ev: PointerEvent) => { const dx = ev.clientX - x, dy = ev.clientY - y, far = Math.hypot(dx, dy); if (!held) { if (far > 9) stop(null); return } if (!on && far < (rest ? 6 : slack)) return; if (!on) { on = true; document.body.classList.add('dragging') } ev.preventDefault(); move(dx, dy, ev) }
  const scroll = (ev: TouchEvent) => { if (held && ev.cancelable) ev.preventDefault() }
  const own = (ev: Event) => { if (rest && ev.isTrusted) { ev.preventDefault(); ev.stopPropagation() } }
  const stop = (ev: PointerEvent | null) => {
    clearTimeout(wait); box?.classList.remove('is-held'); document.body.classList.remove('dragging')
    removeEventListener('pointermove', m); removeEventListener('pointerup', up); removeEventListener('pointercancel', no); removeEventListener('keydown', esc, true); removeEventListener('touchmove', scroll); removeEventListener('contextmenu', own, true)
    end?.(on && !!ev, ev)
    const menu = rest && held && !on && !!ev && !el!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, view: window }))
    if (on || menu) { const k = (c: Event) => { c.stopPropagation(); c.preventDefault() }; addEventListener('click', k, { capture: true, once: true }); setTimeout(() => removeEventListener('click', k, true), rest ? 120 : 50) }
  }
  const up = (ev: PointerEvent) => stop(ev), no = () => stop(null)
  const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); stop(null) } }
  addEventListener('pointermove', m, { passive: false }); addEventListener('pointerup', up); addEventListener('pointercancel', no); addEventListener('keydown', esc, true)
  if (rest) { addEventListener('touchmove', scroll, { passive: false }); addEventListener('contextmenu', own, true) }
}
/** Scrolls while something is held near the top or bottom edge. */
export function edgeScroll() {
  let raf = 0, x = 0, y = 0, again: (() => void) | null = null
  const run = () => {
    raf = requestAnimationFrame(run)
    const s = (document.elementFromPoint(x, y)?.closest('.scroller,.mlist,.wb') || null) as HTMLElement | null
    if (!s) return
    const r = s.getBoundingClientRect(), d = y < r.top + 50 ? y - r.top - 50 : y > r.bottom - 50 ? y - r.bottom + 50 : 0
    if (d) { const was = s.scrollTop; s.scrollTop += Math.max(-22, Math.min(22, d / 2.4)); if (s.scrollTop !== was) again?.() }
  }
  return { at(ev: PointerEvent, f?: () => void) { x = ev.clientX; y = ev.clientY; again = f || null; raf ||= requestAnimationFrame(run) }, end() { cancelAnimationFrame(raf) } }
}
/** Grips and handles that a finger can pull straight away: the page never scrolls from there. */
const still = (t: Element) => { for (let q: Element | null = t, n = 0; q && n < 4; q = q.parentElement, n++) if (getComputedStyle(q).touchAction === 'none') return true; return false }
// Safari lets a listener stop the page from scrolling only when there was one before the finger came down.
if (touch) addEventListener('touchmove', () => {}, { passive: false })
// A page can open ours under its own window and close that window between the two presses of a double click, so the second one lands here.
let front = performance.now(), moved = false
const turned = () => { front = performance.now(); moved = false }
addEventListener('focus', turned)
document.addEventListener('visibilitychange', turned)
addEventListener('pointermove', (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) moved = true }, { capture: true, passive: true })
addEventListener('keydown', (e) => { if (!e.repeat) moved = true }, true)
/** Whether a press can have been meant for this window: it has been in front for a moment, or the person moved inside it. */
export const meant = () => moved || performance.now() - front > 500
export const useUi = () => { const [, r] = useState(0); return () => r((n) => n + 1) }
export function Seg<T extends string>({ value, set, list }: { value: T; set: (v: T) => void; list: [T, ReactNode][] }) { return <div className="seg" role="tablist">{list.map(([k, t]) => <button type="button" role="tab" aria-selected={k === value} key={k} className={cx(k === value && 'on')} onClick={() => set(k)}>{t}</button>)}</div> }
/** Who can be chosen: people whose account is open. Agents are in a list of their own. */
export const people = () => [...S.people.values()].filter((p) => !p.off && !p.bot)
/** Agents this person can call at this moment. */
export const bots = () => [...S.bots.values()].filter((b) => b.on && b.call && !b.gone).sort((a, b) => a.name.localeCompare(b.name))
