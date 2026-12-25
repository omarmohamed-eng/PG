// Addresses and the row of open tabs. Each tab remembers its own address; the browser's back button works across them.
import type { Icon } from '../../shared/types.ts'
import { BOT } from '../../shared/agents.ts'
import { startPath } from '../../shared/custom.ts'
import { EMBED, SITE } from './sitecfg.ts'
import { bump, local, S, setLocal, useT } from './store.ts'

export interface Tab { k: number; path: string }
export type Route =
  | { name: 'page'; id: string; view?: string; peek?: string; mode?: string; thread?: string; hash?: string }
  | { name: 'home' | 'inbox' | 'trash' | 'templates' | 'import' | 'ai' | 'spaces' }
  | { name: 'agents'; id?: string }
  | { name: 'join' | 'link'; token: string }
  | { name: 'oauth' | 'clip' }

export const R = { tabs: [] as Tab[], at: 0, path: location.pathname + location.search + location.hash }
let nk = Date.now() % 1e9
/** Pages on the way in or out: they never become one of the person's tabs. */
const ASIDE = /^\/((join|link|oauth)\/|clip$)/.test(location.pathname)
const saved = SITE || EMBED || ASIDE ? { tabs: [], at: 0 } : local<{ tabs: Tab[]; at: number }>('tabs', { tabs: [], at: 0 })
R.tabs = (saved.tabs || []).filter((t) => typeof t?.path === 'string').slice(0, 30)
/** A window opened at the front door goes where its person asked. One that was already open, and is only loaded again, stays where it was. */
const fresh = !SITE && !EMBED && !ASIDE && R.path === '/' && (() => { try { const been = sessionStorage.getItem('dt:on'); sessionStorage.setItem('dt:on', '1'); return !been } catch { return false } })()
const start = fresh ? startPath(local<unknown>('start', null)) : ''
if (start) {
  let t = R.tabs.find((x) => x.path === start)
  if (!t) R.tabs.push((t = { k: ++nk, path: start }))
  R.at = t.k; R.path = start
  history.replaceState({ tab: t.k }, '', start)
} else {
  const same = R.tabs.find((t) => t.path === R.path)
  const cur = R.tabs.find((t) => t.k === saved.at)
  if (same) R.at = same.k
  else if (cur && location.pathname === '/' && !location.search) { R.at = cur.k; R.path = cur.path; history.replaceState({ tab: cur.k }, '', cur.path) } else if (cur) { R.at = cur.k; cur.path = R.path } else { const t = { k: ++nk, path: R.path }; R.tabs.push(t); R.at = t.k }
  history.replaceState({ tab: R.at }, '')
}
const keep = () => { if (!SITE && !EMBED && !ASIDE) setLocal('tabs', { tabs: R.tabs, at: R.at }) }
export const leaving: { f: (() => void)[] } = { f: [] }

export function parse(path = R.path): Route {
  const u = new URL(path, location.origin)
  const p = u.pathname.split('/').filter(Boolean)
  if (SITE) return { name: 'page', id: /(?:^|-)([0-9a-z]{16})$/.exec(u.pathname.slice(SITE.base ? encodeURI(decodeURI(SITE.base)).length : 0))?.[1] || SITE.root, view: u.searchParams.get('v') || undefined, peek: u.searchParams.get('peek') || undefined, mode: u.searchParams.get('m') || undefined, hash: u.hash.slice(1) || undefined }
  if (p[0] === 'p' && p[1]) return { name: 'page', id: p[1], view: u.searchParams.get('v') || undefined, peek: u.searchParams.get('peek') || undefined, mode: u.searchParams.get('m') || undefined, thread: u.searchParams.get('c') || undefined, hash: u.hash.slice(1) || undefined }
  if ((p[0] === 'join' || p[0] === 'link') && p[1]) return { name: p[0], token: p[1] }
  if (p[0] === 'oauth' || p[0] === 'clip') return { name: p[0] }
  if (p[0] === 'agents') return { name: 'agents', id: p[1] && BOT + p[1] }
  if (['inbox', 'trash', 'templates', 'import', 'ai', 'spaces'].includes(p[0])) return { name: p[0] as 'inbox' }
  return { name: 'home' }
}
export function go(path: string, o: { tab?: boolean; replace?: boolean; back?: boolean } = {}) {
  leaving.f.forEach((f) => f())
  if (o.tab) { const t = { k: ++nk, path }; const i = R.tabs.findIndex((x) => x.k === R.at); R.tabs.splice(i + 1, 0, t); if (!o.back) { R.at = t.k; R.path = path; history.pushState({ tab: t.k }, '', path) } } else {
    if (path === R.path && !o.replace) return
    const t = R.tabs.find((x) => x.k === R.at)
    if (t) t.path = path
    R.path = path
    history[o.replace ? 'replaceState' : 'pushState']({ tab: R.at }, '', path)
  }
  keep()
  bump('route')
}
export function pickTab(k: number) { const t = R.tabs.find((x) => x.k === k); if (!t || k === R.at) return; leaving.f.forEach((f) => f()); R.at = k; R.path = t.path; history.pushState({ tab: k }, '', t.path); keep(); bump('route') }
export function closeTab(k: number) {
  const i = R.tabs.findIndex((x) => x.k === k)
  if (i < 0) return
  if (R.tabs.length === 1) { go('/'); return }
  R.tabs.splice(i, 1)
  if (k === R.at) { const n = R.tabs[Math.min(i, R.tabs.length - 1)]; R.at = n.k; R.path = n.path; history.pushState({ tab: n.k }, '', n.path) }
  keep(); bump('route')
}
export function moveTab(k: number, to: number) { const i = R.tabs.findIndex((x) => x.k === k); if (i < 0 || i === to) return; const [t] = R.tabs.splice(i, 1); R.tabs.splice(to, 0, t); keep(); bump('route') }
export function closeOthers(k: number) { R.tabs = R.tabs.filter((t) => t.k === k); if (R.at !== k) pickTab(k); keep(); bump('route') }
addEventListener('popstate', (e) => {
  leaving.f.forEach((f) => f())
  const k = e.state?.tab
  R.path = location.pathname + location.search + location.hash
  let t = R.tabs.find((x) => x.k === k)
  if (t) R.at = t.k; else t = R.tabs.find((x) => x.k === R.at)
  if (t) t.path = R.path
  keep(); bump('route')
})
/** One word of the address after the question mark. */
export const queryOf = (k: string) => new URL(R.path, location.origin).searchParams.get(k) || ''
export const useRoute = () => { useT('route'); return parse() }
/** Changes one part of the address, such as the open view or the row shown at the side. */
export function setQuery(q: Record<string, string | null | undefined>, replace = false) {
  const u = new URL(R.path, location.origin)
  for (const k in q) if (q[k]) u.searchParams.set(k, q[k]!); else u.searchParams.delete(k)
  go(u.pathname + u.search + u.hash, { replace })
}
const slugOf = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '')
/** The same address the server gives a page of a site: its title, then its id. */
const sitePath = (id: string) => (id === SITE!.root ? SITE!.base || '/' : `${SITE!.base}/${[slugOf((S.pages.get(id) || S.refs.get(id) || SITE!.nav.find((n) => n.id === id))?.title || ''), id].filter(Boolean).join('-')}`)
export const pagePath = (id: string, o: { view?: string; block?: string; thread?: string } = {}) => `${SITE ? sitePath(id) : '/p/' + id}${o.view || o.thread ? '?' + new URLSearchParams({ ...(o.view ? { v: o.view } : {}), ...(o.thread ? { c: o.thread } : {}) }) : ''}${o.block ? '#' + o.block : ''}`
/** The page of one agent, or of all of them. */
export const agentPath = (id?: string) => '/agents' + (id ? '/' + id.slice(BOT.length) : '')
/** Opens a page, in a new tab when Ctrl or the middle button was used. */
export const openPage = (id: string, e?: { ctrlKey?: boolean; metaKey?: boolean; button?: number; shiftKey?: boolean } | null, o: { view?: string; block?: string; thread?: string } = {}) => {
  const p = pagePath(id, o)
  if (e?.shiftKey) { window.open(p, '_blank'); return }
  go(p, { tab: !!(e?.ctrlKey || e?.metaKey || e?.button === 1), back: !!(e?.ctrlKey || e?.metaKey || e?.button === 1) })
}
export type { Icon }
/** Keeps the person's choice for the next window. A device that did not know it yet follows it right away. */
export function startHere(want: unknown) {
  const was = local<unknown>('start', null), p = startPath(want)
  setLocal('start', want ?? null)
  if (was == null && fresh && p && R.path === '/') go(p, { replace: true })
}
