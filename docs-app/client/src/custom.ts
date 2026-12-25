// What this person arranged for themselves: the side list and the first page. Whoever arranged nothing has what the company set.
import { homeSet, pageStart, sideSet, type HomeSet, type SideSet } from '../../shared/custom.ts'
import { did, S, savePrefs } from './store.ts'

const first = () => S.ws?.settings.first
/** The workspace's own logo, at the address that guests may open too. */
export const ownLogo = () => { const f = /^\/f\/([\w-]+)\//.exec(S.ws?.settings.brand?.logo || ''); return f ? `/brand/${S.ws.id}?v=${f[1]}` : undefined }
export const sideNow = (): SideSet => sideSet(S.me.prefs.side ?? first()?.side)
export const homeNow = (): HomeSet => homeSet(S.me.prefs.homes?.[S.ws.id] ?? first()?.home)
/** Steps taken quickly after each other, such as putting three parts away, are undone one by one: each is a choice of its own. */
function keep<T>(put: (v: T) => void, was: T, now: T) { put(now); did({ undo: () => put(was), redo: () => put(now) }) }
/** Null goes back to what the company set, or to how the app comes. */
export const saveSide = (v: SideSet | null) => keep((side) => { savePrefs({ side }) }, S.me.prefs.side ?? null, v)
/** Every workspace has a first page of its own, because the tables on it belong there. */
export const saveHome = (v: HomeSet | null) => { const ws = S.ws.id; keep((h) => { const { [ws]: _, ...homes } = S.me.prefs.homes || {}; savePrefs({ homes: h ? { ...homes, [ws]: h } : homes }) }, S.me.prefs.homes?.[ws] ?? null, v) }
/** What a new page starts with, when the person chose something other than usual. */
export const freshOpt = () => { const o = pageStart(S.me?.prefs?.page); return Object.keys(o).length ? { opt: o } : {} }
