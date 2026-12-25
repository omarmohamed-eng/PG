// The bar along the top of a published page: where you are, the site's pages, search, and taking a copy.
import { useEffect, useRef, useState } from 'react'
import { CopyPlus, CornerDownLeft, Menu as Lines, Moon, Search, Sun, X } from 'lucide-react'
import { call } from './api.ts'
import { L } from './i18n.ts'
import { isDark, setLook } from './look.ts'
import { openPage } from './route.ts'
import { Hit } from './search.tsx'
import { EMBED, SITE } from './sitecfg.ts'
import { addRefs, oops, UNTITLED, useT } from './store.ts'
import { cx, Ib, menu, modal, PIcon, Spin, usePhone, useSize, winOpen, type Item } from './ui.tsx'
import type { ReactNode } from 'react'

let shut: (() => void) | null = null
export function siteSearch() { if (!SITE?.search) return; if (shut) { shut(); return } shut = modal((close) => <Find close={close} />, { cls: 'search', onClose: () => { shut = null } }) }
if (SITE) addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && (!winOpen() || shut)) { e.preventDefault(); siteSearch() } })

function Find({ close }: { close: () => void }) {
  const [q, setQ] = useState(''), [list, setList] = useState<any[] | null>(null), [at, setAt] = useState(0), [busy, setBusy] = useState(false), box = useRef<HTMLDivElement>(null)
  useEffect(() => { let on = true; setBusy(true); const t = setTimeout(() => call('site.search', { q }).then((r) => { if (on) { setList(r.list); setAt(0) } }).catch(oops).finally(() => on && setBusy(false)), q ? 150 : 0); return () => { on = false; clearTimeout(t) } }, [q])
  useEffect(() => { box.current?.querySelector('.at')?.scrollIntoView({ block: 'nearest' }) }, [at])
  const l = list || [], run = (r: any, e?: any) => { if (r) { addRefs({ [r.id]: r }); close(); openPage(r.id, e) } }
  return <div className="sw-in" onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt((n) => Math.min(l.length - 1, n + 1)) } if (e.key === 'ArrowUp') { e.preventDefault(); setAt((n) => Math.max(0, n - 1)) } if (e.key === 'Enter') { e.preventDefault(); run(l[at], e) } }}>
    <div className="sw-q">{busy ? <Spin size={20} /> : <Search size={20} />}<input autoFocus value={q} dir="auto" onChange={(e) => setQ(e.target.value)} placeholder={L('ابحث في الموقع', 'Search this site')} />{q && <button className="ib" aria-label={L('امسح', 'Clear')} onClick={() => setQ('')}><X size={17} /></button>}</div>
    <div className="sw-l" ref={box}>{l.map((r, i) => <div key={r.id} className={cx('sr', i === at && 'at')} onPointerMove={() => at !== i && setAt(i)} onClick={(e) => run(r, e)}><span className="mic"><PIcon icon={r.icon} kind={r.kind} s={20} /></span><span className="sp"><span className="row" style={{ gap: 6 }}><b className="ell" dir="auto">{r.title || UNTITLED()}</b>{!!r.crumbs?.length && <small className="dim ell" dir="auto">{r.crumbs.map((x: string) => x || UNTITLED()).join(' / ')}</small>}</span>{r.snip && <small className="snip" dir="auto"><Hit t={r.snip} /></small>}</span>{i === at && <CornerDownLeft size={15} className="dim flip" />}</div>)}
      {!!list && !l.length && <div className="mempty">{L('مفيش نتايج بالكلام ده. جرب كلمة تانية.', 'Nothing matches. Try another word.')}</div>}</div>
  </div>
}

export function SiteTop({ id, crumbs }: { id: string; crumbs: ReactNode }) {
  useT('look')
  const s = SITE!, phone = usePhone(), [box, w] = useSize<HTMLDivElement>(), home = id === s.root
  // Links that do not fit go into a menu, so names are never cut to nothing.
  const small = phone || (w > 0 && w < 330 + s.nav.reduce((n, x) => n + Math.min(200, 26 + (x.title || '').length * 7.4), 0))
  const items = (): Item[] => [{ text: s.title || UNTITLED(), icon: <PIcon icon={s.icon} s={18} />, on: home, f: () => { openPage(s.root) } }, { sep: true }, ...s.nav.map((n): Item => ({ text: n.title || UNTITLED(), icon: <PIcon icon={n.icon} kind={n.kind} s={18} />, on: n.id === id, f: () => { openPage(n.id) } }))]
  if (EMBED) return home ? null : <div className="topbar si-top">{crumbs}</div>
  const brand = <button className="si-home" onClick={(e) => openPage(s.root, e)}>{s.icon && <PIcon icon={s.icon} s={20} />}<b className="ell"><bdi>{s.title || UNTITLED()}</bdi></b></button>
  return <div className="topbar si-top" ref={box}>
    {!!s.nav.length && small && <Ib tip={L('صفحات الموقع', 'Pages')} onClick={(e: any) => menu(e.currentTarget, items)}><Lines size={19} /></Ib>}
    {s.nav.length ? <>{brand}{!small && <nav className="si-nav">{s.nav.map((n) => <button key={n.id} className={cx(n.id === id && 'on')} onClick={(e) => openPage(n.id, e)}><span className="ell"><bdi>{n.title || UNTITLED()}</bdi></span></button>)}</nav>}</> : home ? null : s.crumbs ? crumbs : brand}
    <span className="sp" />
    {s.search && <Ib tip={L('ابحث في الموقع', 'Search this site')} onClick={siteSearch}><Search size={18} /></Ib>}
    <Ib tip={isDark() ? L('وضع فاتح', 'Light mode') : L('وضع غامق', 'Dark mode')} onClick={() => setLook({ mode: isDark() ? 'light' : 'dark' })}>{isDark() ? <Sun size={18} /> : <Moon size={18} />}</Ib>
    {s.dup && <a className="btn main sm" href={`${s.app}/templates?take=${encodeURIComponent(s.slug)}`}><CopyPlus size={15} />{phone ? L('انسخ', 'Copy') : L('خد نسخة عندك', 'Duplicate')}</a>}
  </div>
}
