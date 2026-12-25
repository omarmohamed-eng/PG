// A meeting that is being written down. It goes on while the person moves between pages, and what was said survives a refresh.
import { bump, local, S, setLocal } from './store.ts'
import type { Said } from '../../shared/transcript.ts'
import type { Ear } from './voice.ts'
import type { Ed } from './editor/ed.ts'

export interface Meet {
  ws: string; page: string; title: string
  /** The block it was started from: the minutes go under it. */
  after: string
  day: number; said: Said[]; notes: string; ms: number
  st: 'new' | 'on' | 'hold' | 'write' | 'done'
  text: string; open: boolean
}
export const meet: { v: Meet | null; since: number; now: string; err: string; ear: Ear | null } = { v: null, since: 0, now: '', err: '', ear: null }
export const meetMs = () => (meet.v ? meet.v.ms + (meet.v.st === 'on' ? Date.now() - meet.since : 0) : 0)

let timer: number | undefined
/** Kept in this browser until the minutes are in the page. */
export function keepMeet(now = false) {
  if (now) { clearTimeout(timer); timer = undefined; const v = meet.v; setLocal('meet', v && { ...v, ms: meetMs(), st: v.st === 'done' ? 'done' : 'hold' }); return }
  timer ??= window.setTimeout(() => { timer = undefined; keepMeet(true) }, 1500)
}
export function openMeet(ed: Ed) {
  const v = meet.v
  if (v && (v.said.length || v.notes.trim() || v.st !== 'new')) { v.open = true; bump('meet'); return }
  const page = S.pages.get(ed.id)
  meet.v = { ws: S.ws.id, page: ed.id, title: page?.title || '', after: ed.current().at(-1) || '', day: Date.now(), said: [], notes: '', ms: 0, st: 'new', text: '', open: true }
  meet.now = ''; meet.err = ''
  bump('meet')
}
/** After a refresh or a crash: what was heard is still here, waiting. */
export function bringMeet() {
  const v = local<Meet | null>('meet', null)
  if (!v || meet.v || v.ws !== S.ws?.id || !(v.said?.length || v.notes?.trim())) return
  meet.v = { ...v, open: false }
  bump('meet')
}
addEventListener('pagehide', () => { if (meet.v && meet.v.st !== 'new') keepMeet(true) })
