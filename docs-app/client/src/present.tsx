// A page shown as slides, full screen. The keys, a click or a finger move from one to the next.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Moon, Sun, X } from 'lucide-react'
import type { J } from '../../shared/schema.ts'
import { agreed } from '../../shared/suggest.ts'
import { nameOfSlide, slideAt, slidesOf } from '../../shared/slides.ts'
import type { PageMeta } from '../../shared/types.ts'
import { L } from './i18n.ts'
import { nameOf, refOf, S, UNTITLED, useT } from './store.ts'
import { useRoute } from './route.ts'
import { cx, Face, Ib, menu, modal, PIcon, popOpen, touch } from './ui.tsx'
import { isDark, setLook } from './look.ts'
import { coverStyle } from './pickers.tsx'
import { pageDir } from './actions.tsx'
import { Body } from './editor/body.tsx'
import type { Ed } from './editor/ed.ts'
import './css/present.css'

let open = false
/** Call it with the screen already asked to go full: browsers allow that only while the press still counts. */
export function present(id: string, ed: Ed) {
  if (open) return
  open = true
  const mode = isDark()
  modal((close) => <Show id={id} ed={ed} close={close} />, { cls: 'pr-win', onClose: () => {
    open = false
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    if (isDark() !== mode) setLook({ mode: mode ? 'dark' : 'light' })
  } })
}

/** Blocks that need the width of the screen more than they need large letters. */
const WIDE = new Set(['db', 'table', 'cols', 'embed'])
const isWide = (b: J): boolean => WIDE.has(b.type) || !!b.content?.some(isWide)
/** A slide with no words of its own is called by the table or the page on it. */
const inside = (s: J[]): string => { for (const b of s) { const id = b.attrs?.db || b.attrs?.pid, t = id ? refOf(id)?.title : b.content ? inside(b.content) : ''; if (t) return t } return '' }
/** What a click is meant for, so that it does not also turn the page. */
const TAKES = 'a,button,input,textarea,select,label,summary,video,audio,iframe,canvas,svg[data-k],[role=button],[data-x=db],.leaflet-container'

function Show({ id, ed, close }: { id: string; ed: Ed; close: () => void }) {
  useT('page:' + id); useT('look')
  const route = useRoute() as any, first = useRef(route)
  const p = S.pages.get(id)
  const [slides, setSlides] = useState(() => slidesOf(agreed(ed.json()).content || [])), [at, setAt] = useState(0), [way, setWay] = useState<1 | -1>(1)
  const [quiet, setQuiet] = useState(false), [black, setBlack] = useState(false)
  const root = useRef<HTMLDivElement>(null), now = useRef({ at, slides, black }), rest = useRef<ReturnType<typeof setTimeout>>(undefined)
  now.current = { at, slides, black }
  const last = slides.length, dir = p ? pageDir(p.title, p) : 'rtl'
  const to = (n: number) => { const k = Math.max(0, Math.min(now.current.slides.length, n)); setBlack(false); if (k === now.current.at) return; setWay(k > now.current.at ? 1 : -1); setAt(k) }
  // A slide with more in it than the screen can hold is read to its end first.
  const step = (d: 1 | -1) => { if (now.current.black) { setBlack(false); return } const b = root.current?.querySelector('.pr-s'); if (b && b.scrollHeight - b.clientHeight > 8 && (d > 0 ? b.scrollTop + b.clientHeight < b.scrollHeight - 8 : b.scrollTop > 8)) b.scrollBy({ top: d * b.clientHeight * 0.85, behavior: 'smooth' }); else to(now.current.at + d) }
  const wake = () => { setQuiet(false); clearTimeout(rest.current); rest.current = setTimeout(() => { if (!popOpen()) setQuiet(true) }, 2600) }
  useEffect(() => { wake(); root.current?.focus({ preventScroll: true }); return () => clearTimeout(rest.current) }, [])
  // What others write meanwhile shows too. Slides that did not change are left alone, and the one on screen stays on screen.
  useEffect(() => {
    let h: ReturnType<typeof setTimeout> | undefined
    const off = ed.on('doc', () => { clearTimeout(h); h = setTimeout(() => {
      if (ed.dead) return
      const was = new Map(now.current.slides.map((s) => [JSON.stringify(s), s])), l = slidesOf(agreed(ed.json()).content || []).map((s) => was.get(JSON.stringify(s)) || s)
      const here = now.current.slides[now.current.at - 1], k = here ? here.map((b) => slideAt(l, b.attrs?.id)).find((n) => n >= 0) : undefined
      setSlides(l); setAt(now.current.at === 0 ? 0 : k !== undefined ? k + 1 : Math.min(now.current.at, l.length))
    }, 600) })
    return () => { off(); clearTimeout(h) }
  }, [ed])
  // Leaving the full screen, or going to another page through a link, ends it.
  useEffect(() => { const f = () => { if (!document.fullscreenElement) close() }; document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f) }, [])
  useEffect(() => { if (route !== first.current && (route.id !== first.current.id || route.name !== first.current.name || route.peek !== first.current.peek)) close() }, [route])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || popOpen() || (e.target as Element)?.closest?.('input,textarea,select,[contenteditable=true]')) return
      const on = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight', off = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft', k = e.key
      const f = k === on || k === 'PageDown' || k === 'ArrowDown' || k === 'Enter' || (k === ' ' && !e.shiftKey) ? () => step(1)
        : k === off || k === 'PageUp' || k === 'ArrowUp' || k === 'Backspace' || k === ' ' ? () => step(-1)
          : k === 'Home' ? () => to(0) : k === 'End' ? () => to(now.current.slides.length) : k === '.' || e.code === 'KeyB' ? () => setBlack((b) => !b) : null
      // A button that was reached with Tab is pressed, not passed.
      if (!f || ((k === 'Enter' || k === ' ') && (e.target as Element)?.closest?.('button,a'))) return
      e.preventDefault(); e.stopPropagation(); f()
    }
    addEventListener('keydown', key, true); return () => removeEventListener('keydown', key, true)
  }, [dir])
  const down = useRef<{ x: number; y: number } | null>(null)
  const lift = (e: React.PointerEvent) => {
    const a = down.current
    down.current = null
    if (!a || e.pointerType === 'mouse') return
    const dx = e.clientX - a.x, dy = e.clientY - a.y
    if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.6) to(now.current.at + ((dx < 0) === (dir === 'ltr') ? 1 : -1))
  }
  const tap = (e: React.MouseEvent) => {
    const t = e.target as Element
    if (touch || !e.currentTarget.contains(t) || t.closest('.pr-bar') || t.closest(TAKES) || getSelection()?.toString()) return
    step(1)
  }
  if (!p) return null
  const pick = (el: Element) => menu(el, () => [p.title || UNTITLED(), ...slides.map((s) => nameOfSlide(s) || inside(s) || L('من غير نص', 'No text'))].map((text, i) => ({ id: String(i), text, on: i === at, hint: String(i + 1), f: () => to(i) })), { w: 300, side: 'top' })
  return <div ref={root} className={cx('pr', quiet && 'is-quiet', black && 'is-black')} dir={dir} tabIndex={-1} aria-roledescription={L('عرض', 'Presentation')} onPointerMove={wake} onPointerDown={(e) => { wake(); if (e.currentTarget.contains(e.target as Node)) down.current = { x: e.clientX, y: e.clientY } }} onPointerUp={lift} onPointerCancel={() => { down.current = null }} onClick={tap}>
    <section key={at} className={cx('pr-s', way < 0 && 'from-b')}>{at === 0 ? <First p={p} /> : slides[at - 1] && <Slide key={slides[at - 1][0].attrs?.id} id={id} blocks={slides[at - 1]} dir={dir} font={p.opt.font || 'sans'} />}</section>
    {last > 0 && <i className="pr-p" style={{ inlineSize: (100 * at) / last + '%' }} />}
    <nav className="pr-bar">
      <Ib tip={L('اللي فات', 'Previous')} disabled={!at} onClick={() => step(-1)}>{dir === 'rtl' ? <ChevronRight size={20} /> : <ChevronLeft size={20} />}</Ib>
      <button className="pr-n num" aria-label={L('كل الشرايح', 'All slides')} onClick={(e) => pick(e.currentTarget)}>{L(`${at + 1} من ${last + 1}`, `${at + 1} of ${last + 1}`)}<ChevronDown size={14} /></button>
      <Ib tip={L('اللي بعده', 'Next')} disabled={at >= last} onClick={() => step(1)}>{dir === 'rtl' ? <ChevronLeft size={20} /> : <ChevronRight size={20} />}</Ib>
      <i /><Ib tip={isDark() ? L('فاتح', 'Light') : L('غامق', 'Dark')} onClick={() => setLook({ mode: isDark() ? 'light' : 'dark' })}>{isDark() ? <Sun size={18} /> : <Moon size={18} />}</Ib>
      <Ib tip={L('اقفل العرض', 'End')} onClick={close}><X size={19} /></Ib>
    </nav>
  </div>
}

/** The first slide: what the page is called, whose it is and when it was last touched. */
const First = ({ p }: { p: PageMeta }) => <div className={cx('pr-t', p.cover && 'has-c')}>
  <div>{p.icon && <span className="pr-i"><PIcon icon={p.icon} s={76} /></span>}
    <h1 dir="auto">{p.title || UNTITLED()}</h1>
    <p>{p.cb && <Face id={p.cb} s={30} tip={false} />}<span>{p.cb && <bdi>{nameOf(p.cb)}</bdi>}<small>{new Date(p.et).toLocaleDateString(L('ar-EG-u-nu-latn', 'en-GB'), { day: 'numeric', month: 'long', year: 'numeric' })}</small></span></p></div>
  {p.cover && <div className="pr-c" style={coverStyle(p.cover)} />}
</div>

function Slide({ id, blocks, dir, font }: { id: string; blocks: J[]; dir: 'rtl' | 'ltr'; font: string }) {
  const inn = useRef<HTMLDivElement>(null), json = useMemo(() => ({ type: 'doc', content: blocks }) as J, [blocks]), wide = blocks.some(isWide)
  // As large as fits. When a picture arrives or a list is opened, it is measured again.
  useLayoutEffect(() => {
    const el = inn.current!, box = el.closest('.pr-s') as HTMLElement
    let was = '', raf = 0
    const size = () => `${el.offsetHeight} ${box.clientWidth} ${box.clientHeight}`
    const fit = () => {
      const u = Math.min(box.clientWidth / 1280, (box.clientHeight / 720) * 1.15) || 1, base = Math.max(u * (wide ? 1.12 : 1.6), 0.95)
      let k = wide ? 1 : 1.22
      const put = () => { el.style.setProperty('--z', String(base * k)); el.style.setProperty('--k', String(k)) }
      for (put(); box.scrollHeight > box.clientHeight + 1 && base * k > 0.8 && k > 0.5;) { k -= 0.06; put() }
      was = size()
    }
    fit()
    const o = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (was !== size()) fit() }) })
    o.observe(el); o.observe(box)
    return () => { o.disconnect(); cancelAnimationFrame(raf) }
  }, [json, wide])
  return <div ref={inn} className={cx('pr-in', wide && 'is-wide')}><div className={cx('pg still', 'f-' + font)} dir={dir}><Body id={id} edit={false} json={json} dir={dir} /></div></div>
}
