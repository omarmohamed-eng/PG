// How the app looks to this person: calm or classic, light or dark, a colour of their own, and how big the text of pages is.
import { accentOf, sizeOf, type Accent, type Brand, type TextSize } from '../../shared/custom.ts'
import { EMBED, SITE } from './sitecfg.ts'
import { bump, local, S, savePrefs, setLocal } from './store.ts'

export type Look = 'dt' | 'classic'
export type Mode = 'light' | 'dark' | 'auto'
interface Looks { look: Look; mode: Mode; high: boolean; acc: Accent; text: TextSize }
const dark = matchMedia('(prefers-color-scheme: dark)')
/** What the person chose on this device; whatever they left alone is as the company set it. */
const mine = (): Looks => { const f = local<Brand | null>('first', null) || {}; return { look: local<Look>('look', f.look || 'dt'), mode: local<Mode>('mode', f.mode || 'light'), high: local('high', false), acc: accentOf(local('acc', f.acc)), text: sizeOf(local('text', 'm')) } }
// A published page has the look its owner chose; a visitor can still switch the light.
export const look: Looks = EMBED ? { look: EMBED.look as Look, mode: EMBED.mode as Mode, high: local('high', false), acc: accentOf(EMBED.acc), text: 'm' } : SITE ? { look: SITE.look || 'dt', mode: local<Mode>('site-mode', SITE.theme || 'auto'), high: local('high', false), acc: accentOf(SITE.acc), text: 'm' } : mine()
export const isDark = () => look.mode === 'dark' || (look.mode === 'auto' && dark.matches)
export function paint() {
  const h = document.documentElement, put = (k: string, v: string) => { if (v) h.dataset[k] = v; else delete h.dataset[k] }
  put('look', look.look); put('mode', isDark() ? 'dark' : 'light'); put('contrast', look.high ? 'high' : ''); put('acc', look.acc === 'auto' ? '' : look.acc); put('text', look.text === 'm' ? '' : look.text)
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(h).getPropertyValue('--bg').trim())
  bump('look')
}
/** The colour the person chose for themselves; 'auto' when it is left to the company, or to the look. */
export const ownAcc = () => accentOf(local('acc', null))
export function setLook(p: Partial<Looks>) {
  Object.assign(look, p)
  if (SITE && !EMBED) setLocal('site-mode', look.mode)
  if (!SITE && !EMBED) {
    const own = 'acc' in p && p.acc === 'auto' ? { ...p, acc: null } : p
    for (const [k, v] of Object.entries(own)) setLocal(k, v)
    Object.assign(look, mine())
    if (S.me?.id) savePrefs(own)
  }
  paint()
}
/** The company's logo and first look can change between two visits; it is kept here so the next one starts with it. */
export function firstLook(b: Brand | null | undefined) {
  if (EMBED || SITE) return
  setLocal('first', b ? { look: b.look, mode: b.mode, acc: b.acc } : null)
  Object.assign(look, mine()); paint()
}
/** Someone's own choice follows them to a new device. */
export function lookFromPrefs() {
  if (EMBED || SITE) return
  const p = S.me?.prefs || {}
  for (const k of ['look', 'mode', 'high', 'acc', 'text']) if (p[k] != null && localStorage.getItem('dt:' + k) == null) setLocal(k, p[k])
  firstLook(S.ws?.settings.brand)
}
dark.addEventListener('change', paint)
paint()
