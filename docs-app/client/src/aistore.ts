// Conversations with the assistant: what this browser knows of them, kept up to date while answers are being written.
import { useEffect } from 'react'
import { bulk, type AiChat, type AiPart, type AiRef, type AiTurn } from '../../shared/ai.ts'
import { call } from './api.ts'
import { bump, local, nameOf, oops, S, setLocal, toast, useT } from './store.ts'
import { errText, L } from './i18n.ts'
import { go, parse } from './route.ts'
import type { Ed } from './editor/ed.ts'

export interface Talk { chat: AiChat; turns: AiTurn[]; ready: boolean }
export const talks = new Map<string, Talk>()
export const list: { v: AiChat[] | null } = { v: null }
const shown = new Map<string, number>()
/** True where the assistant can be used at all. */
export const aiOn = () => !!S.ws?.settings?.aiOn && !!S.me?.id

/* ---------- the open conversation of the side panel, and what the next question will say ---------- */
export interface Draft { text: string; files: { id: number; name: string; mime: string; size: number; url?: string; p: number; pic?: string }[]; about: AiRef[]; sel: string; noPage: string }
const drafts = new Map<string, Draft>()
export const draftOf = (k: string): Draft => { let d = drafts.get(k); if (!d) drafts.set(k, (d = { text: '', files: [], about: [], sel: '', noPage: '' })); return d }
export const clearDraft = (k: string) => { drafts.delete(k); bump('aidraft') }
export const beside = { get id(): string { return local('ai-chat', '') }, set id(v: string) { setLocal('ai-chat', v || null); bump('aiside') } }
export const how = { get may(): boolean { return local('ai-may', true) }, set may(v: boolean) { setLocal('ai-may', v ? null : false); bump('aihow') }, get deep(): boolean { return local('ai-deep', false) }, set deep(v: boolean) { setLocal('ai-deep', v || null); bump('aihow') } }

/* ---------- reading ---------- */
const asking = new Map<string, Promise<void>>()
// When the last answer of a conversation ended. What the server says over the live line can overtake its reply to a call,
// so a reply that was asked for before the end may still call the answer unfinished, and nothing would ever correct it.
const ended = new Map<string, number>()
const since = (id: string, t: number) => (ended.get(id) || 0) >= t
export function loadTalk(id: string): Promise<void> {
  const was = asking.get(id)
  if (was) return was
  const read = async (): Promise<void> => {
    const t = performance.now(), r = await call('ai.chat', { id })
    if (r.chat.live && since(id, t)) return read()
    talks.set(id, { ...r, ready: true }); bump('ai:' + id)
  }
  const p = read().finally(() => asking.delete(id))
  asking.set(id, p)
  return p
}
let q0 = ''
export async function loadList(q = q0) {
  q0 = q
  const t = performance.now(), l: AiChat[] = await call('ai.chats', { ws: S.ws.id, q })
  if (q === q0) { list.v = l.map((c) => (c.live && since(c.id, t) ? { ...c, live: false, ask: false } : c)); bump('ais') }
}
/** The conversation with this id, fetched if it is not here yet, and counted as being looked at. */
export function useTalk(id: string, gone?: () => void): Talk | undefined {
  useT('ai:' + id)
  useEffect(() => {
    if (!id) return
    shown.set(id, (shown.get(id) || 0) + 1)
    if (!talks.get(id)?.ready) loadTalk(id).catch((e) => { if (e.code === 'not_found') gone?.(); else oops(e) })
    return () => { shown.set(id, (shown.get(id) || 1) - 1) }
  }, [id])
  return id ? talks.get(id) : undefined
}
/** What an agent does by itself is on its own page, and not among this person's conversations. */
const top = (c: AiChat) => { if (!list.v || q0 || c.cause) return; list.v = [c, ...list.v.filter((x) => x.id !== c.id)]; bump('ais') }
const patch = (id: string, x: Partial<AiChat>) => {
  const t = talks.get(id)
  if (t) t.chat = { ...t.chat, ...x }
  if (list.v?.some((c) => c.id === id)) { list.v = list.v.map((c) => (c.id === id ? { ...c, ...x } : c)); bump('ais') }
}
/** New questions and answers, however they got here first: from the call or over the live line. */
export function put(chat: AiChat | null, id: string, turns: AiTurn[], gone?: string) {
  let t = talks.get(id)
  // Told already, and maybe its end and its name too: the slower word changes nothing.
  if (t && turns.every((x) => t!.turns.some((y) => y.id === x.id))) return
  if (!t && chat && turns[0]?.role === 'user') t = { chat, turns: [], ready: chat.ct === chat.et }
  if (chat) top(chat)
  if (!t) return
  if (chat) t.chat = { ...t.chat, ...chat }
  if (gone) t.turns = t.turns.filter((x) => x.id !== gone)
  const add = turns.filter((x) => !t.turns.some((y) => y.id === x.id))
  if (add.length) t.turns = [...t.turns, ...add]
  t.chat.live = t.turns.some((x) => x.live)
  talks.set(id, t)
  bump('ai:' + id)
}

/* ---------- news over the live line ---------- */
const set = (id: string, turn: string, f: (t: AiTurn) => AiTurn | null) => {
  const t = talks.get(id)
  if (!t?.ready) return
  const i = t.turns.findIndex((x) => x.id === turn), n = i < 0 ? null : f(t.turns[i])
  // Something was missed on the way: the whole conversation is read again.
  if (!n) { loadTalk(id).catch(() => {}); return }
  t.turns = t.turns.map((x, k) => (k === i ? n : x))
  bump('ai:' + id)
}
const away = (id: string) => !document.hidden && !shown.get(id)
export const openTalk = (id: string) => go('/ai?c=' + id)
/** A word about a conversation that is not on the screen. What an agent does by itself is told in the inbox, so only work this person started by hand is announced, and not over the agent's own page, which shows it. */
async function announce(id: string, end: 'ask' | 'ok' | 'bad') {
  if (!away(id)) return
  const c = talks.get(id)?.chat || list.v?.find((x) => x.id === id) || (await call('ai.chat', { id }).catch(() => null))?.chat as AiChat | undefined
  if (!c || !away(id)) return
  const r = parse()
  if (c.cause && (c.cause.k !== 'hand' || c.cause.by !== S.me.id || (r.name === 'agents' && r.id === c.agent))) return
  const who = c.agent ? nameOf(c.agent) : L('المساعد', 'The assistant'), what = !c.cause && c.title ? `: ${c.title}` : ''
  const t = end === 'ask' ? L(`${who} مستني موافقتك${what}`, `${who} is waiting for your yes${what}`) : end === 'ok' ? L(`${who} خلّص${what}`, `${who} is done${what}`) : L(`${who} وقف قبل ما يخلّص${what}`, `${who} stopped before the end${what}`)
  toast(t, { ms: end === 'ask' ? 12000 : 8000, act: { label: end === 'ask' ? L('شوف', 'Look') : L('افتح', 'Open'), f: () => openTalk(id) } })
}
export function takeAi(m: any) {
  if (m.t === 'aiw') { writers.get(m.id)?.(m.at, m.add); return }
  if (m.t === 'aif') { takeFill(m); return }
  if (m.dropped) {
    for (const id of m.dropped as string[]) { talks.delete(id); if (beside.id === id) beside.id = '' }
    if (list.v) list.v = list.v.filter((c) => !m.dropped.includes(c.id))
    bump('ais'); m.dropped.forEach((id: string) => bump('ai:' + id))
    return
  }
  const id: string = m.chat
  if (m.start) { put(m.info ? { ...m.info, live: true } : null, id, m.start, m.gone); patch(id, { live: true }); return }
  if (m.ask) { patch(id, { ask: true }); bump('ai:' + id); announce(id, 'ask'); return }
  if (m.end) {
    ended.set(id, performance.now())
    set(id, m.turn, (t) => (bulk(t.parts) === m.len ? { ...t, live: false } : null))
    patch(id, { live: false, ask: false, size: m.size, ...(m.title ? { title: m.title } : {}) })
    bump('ai:' + id)
    // A short answer can end before the screen that asked has opened its conversation, so it is looked at a moment later.
    if (m.end !== 'ai_stopped') setTimeout(() => announce(id, m.end === 'ok' ? 'ok' : 'bad'), 700)
    return
  }
  if (m.cut != null) { set(id, m.turn, (t) => ({ ...t, parts: t.parts.slice(0, m.cut) })); return }
  if (m.part) {
    set(id, m.turn, (t) => { if (m.i > t.parts.length) return null; const parts = [...t.parts]; parts[m.i] = m.part; return { ...t, parts } })
    if (m.part.k === 'step' && m.part.st !== 'ask' && talks.get(id)?.chat.ask) patch(id, { ask: !!talks.get(id)!.turns.some((t) => t.parts.some((p) => p.k === 'step' && p.st === 'ask')) })
    return
  }
  if (m.add) {
    set(id, m.turn, (t) => {
      const p = t.parts[m.i] as Extract<AiPart, { k: 'text' }> | undefined
      if (!p || typeof p.s !== 'string' || m.at > p.s.length) return null
      const parts = [...t.parts]
      parts[m.i] = { ...p, s: p.s.slice(0, m.at) + m.add }
      return { ...t, parts }
    })
    return
  }
  if (m.title) { patch(id, { title: m.title }); bump('ai:' + id) }
}
/** After a break in the connection, answers that were being written are read again. */
export const aiAgain = () => { for (const [id, t] of talks) if (t.chat.live) loadTalk(id).catch(() => {}) }

/* ---------- writing inside a page ---------- */
/** The box that writes in a page: one at a time, with the words or the place it is about. */
export interface Job { n: number; ed: Ed; kind: 'edit' | 'write' | 'sum'; /** Chosen blocks, when whole blocks are meant and not words. */ ids: string[]; text?: string }
export const writer: { v: Job | null } = { v: null }
let jn = 0
export function askInPage(ed: Ed, kind: string, o: { ids?: string[]; text?: string } = {}) {
  if (!ed.o.edit) return
  const sel = ed.state.selection, ids = o.ids || ed.picked()
  writer.v = { n: ++jn, ed, kind: (kind === 'edit' && !ids.length && sel.empty ? 'write' : kind) as Job['kind'], ids, text: o.text }
  ed.hold(sel.from, sel.to)
  bump('aiwriter')
}
export function shutWriter() { const v = writer.v; writer.v = null; if (v && !v.ed.dead) v.ed.release(); bump('aiwriter') }
export const writers = new Map<string, (at: number, add: string) => void>()

/* ---------- columns that are being filled ---------- */
export interface Fill { db: string; prop: string; of: number; done: number; bad: number; none: number; err?: string; end?: boolean; row?: string; how?: 'ok' | 'none' | 'bad' }
export const fills = new Map<string, Fill>()
/** How the last fill of a column ended. */
export const ends = new Map<string, Fill>()
/** Columns whose window is open: it shows the end of a fill itself. */
export const watched = new Set<string>()
/** The cells that were asked for one at a time, as `column:row`. */
export const cells = new Set<string>()
function takeFill(m: Fill) {
  const k = m.db + ':' + m.prop, one = m.row ? m.prop + ':' + m.row : ''
  if (m.end) { fills.delete(k); ends.set(k, m) } else fills.set(k, m)
  if (one && cells.delete(one)) {
    bump('aic:' + m.row)
    if (m.how === 'none') toast(L('الصف مافيهوش المعلومة دي', 'The row does not say this'))
    if (m.how === 'bad') toast(L('المساعد ماقدرش يكتب الخانة دي', 'The assistant could not write this cell'), { bad: true })
    alone.set(k, (alone.get(k) || 0) + 1)
  }
  bump('aif:' + k); bump('aif:' + m.db)
  if (!m.end) return
  const own = alone.get(k) || 0
  alone.delete(k)
  for (const c of [...cells]) if (c.startsWith(m.prop + ':')) { cells.delete(c); bump('aic:' + c.slice(m.prop.length + 1)) }
  if (watched.has(k) || document.hidden || (own >= m.of && !m.err)) return
  const good = m.done - m.bad - m.none
  if (m.err) toast(own >= m.of - 1 ? errText(m.err) : L(`ملء العمود وقف بعد ${good} من ${m.of}`, `Filling stopped after ${good} of ${m.of}`), { bad: true })
  else toast(m.bad ? L(`العمود اتملا، و${m.bad} صف ماتكتبوش`, `Column filled; ${m.bad} rows could not be written`) : m.none ? L(`اتملا ${good}، والباقي مافيهوش المعلومة`, `${good} filled; the other rows do not say`) : L('العمود اتملا', 'Column filled'))
}
const alone = new Map<string, number>()
/** Writes one cell again, or for the first time. */
export async function fillCell(db: string, prop: string, row: string) {
  const c = prop + ':' + row
  if (cells.has(c)) return
  cells.add(c); bump('aic:' + row)
  try { await call('ai.fill', { db, prop, only: [row] }) } catch (e) { cells.delete(c); bump('aic:' + row); oops(e) }
}
