// The three looks: the DigiTell look, the classic look, and dark for either.
import { EMBED, SITE } from './sitecfg.ts'
import { bump, local, S, savePrefs, setLocal } from './store.ts'

export type Look = 'dt' | 'classic'
export type Mode = 'light' | 'dark' | 'auto'
const dark = matchMedia('(prefers-color-scheme: dark)')
// A published page has the look its owner chose; a visitor can still switch the light.
export const look = EMBED ? { v: EMBED.look as Look, mode: EMBED.mode as Mode, high: local<boolean>('high', false) } : SITE ? { v: SITE.look || 'dt' as Look, mode: local<Mode>('site-mode', SITE.theme || 'auto'), high: local<boolean>('high', false) } : { v: local<Look>('look', 'dt'), mode: local<Mode>('mode', 'light'), high: local<boolean>('high', false) }
export const isDark = () => look.mode === 'dark' || (look.mode === 'auto' && dark.matches)
export function paint() {
  const h = document.documentElement
  h.dataset.look = look.v
  h.dataset.mode = isDark() ? 'dark' : 'light'
  if (look.high) h.dataset.contrast = 'high'; else delete h.dataset.contrast
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(h).getPropertyValue('--bg').trim())
  bump('look')
}
export function setLook(p: Partial<{ v: Look; mode: Mode; high: boolean }>) {
  Object.assign(look, p)
  if (EMBED) { paint(); return }
  if (SITE) { setLocal('site-mode', look.mode); paint(); return }
  setLocal('look', look.v); setLocal('mode', look.mode); setLocal('high', look.high)
  paint()
  if (S.me) savePrefs({ look: look.v, mode: look.mode, high: look.high })
}
/** Someone's own choice follows them to a new device. */
export function lookFromPrefs() { if (EMBED) return; const p = S.me?.prefs || {}; if (localStorage.getItem('dt:look') == null && p.look) { Object.assign(look, { v: p.look, mode: p.mode || 'light', high: !!p.high }); setLocal('look', look.v); setLocal('mode', look.mode); setLocal('high', look.high); paint() } }
dark.addEventListener('change', paint)
paint()
