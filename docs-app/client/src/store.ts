// What the browser knows right now. Parts of the screen listen to small topics ("page:ID", "db:ID", "tree"…) and redraw only when theirs change.
import { useSyncExternalStore } from 'react'
import type { DbData, Icon, Level, PageMeta, Row, User, View } from '../../shared/types.ts'
import type { Env } from '../../shared/engine.ts'
import { isBot, type AgentCard } from '../../shared/agents.ts'
import { toWall } from '../../shared/dates.ts'
import { ApiError, call } from './api.ts'
import { lang, L } from './i18n.ts'
import { SITE } from './sitecfg.ts'

export type Person = User & { role?: string; seen?: number | null; off?: number }
export interface SpaceOut { id: string; ws: string; name: string; icon: Icon; descr: string; kind: 'open' | 'closed' | 'private'; settings: any; members: { k: 'user' | 'group'; id: string; role: 'owner' | 'member' }[]; role: 'owner' | 'member' | null; level: Level; arch?: number | null }
export interface DbState { id: string; db: DbData & { fixed?: string[] }; rows: Map<string, Row>; tpls: Row[]; level: Level; page: PageMeta; ready: boolean }
export type Ref = { id: string; title: string; icon?: Icon; kind?: string; parent?: string | null; row?: boolean; none?: boolean; trashed?: number }

export const S = {
  me: null as any as { id: string; name: string; email: string; avatar?: string | null; color?: string; prefs: any; hasPass?: boolean },
  wss: [] as { id: string; name: string; icon: Icon; role: string; n: number }[],
  ws: null as any as { id: string; name: string; icon: Icon; settings: any; role: string; /** The first workspace on this server: its owners look after the server too. */ main?: boolean },
  /** Everybody whose name can stand somewhere: people, and agents too. */
  people: new Map<string, Person>(),
  /** The agents of this person's lists: their own, and those open to the team. */
  bots: new Map<string, AgentCard>(),
  groups: [] as { id: string; name: string; icon: Icon; users: string[] }[],
  spaces: [] as SpaceOut[],
  pages: new Map<string, PageMeta>(),
  refs: new Map<string, Ref>(),
  kids: new Map<string, string[]>(),
  favs: [] as string[],
  recents: [] as any[],
  unread: 0,
  emojis: [] as { id: string; name: string; src: string }[],
  dbs: new Map<string, DbState>(),
  views: new Map<string, View[]>(),
  /** Imports under way or looked at, by id. */
  jobs: new Map<string, any>(),
  online: true,
  pub: null as any,
}
;(window as any).__S = S

/* ---------- topics ---------- */
const vers = new Map<string, number>()
const subs = new Map<string, Set<() => void>>()
let pend: Set<string> | null = null
export function bump(...t: string[]) {
  if (!pend) { pend = new Set(); queueMicrotask(() => { const l = pend!; pend = null; const fs = new Set<() => void>(); for (const k of l) { vers.set(k, (vers.get(k) || 0) + 1); for (const f of subs.get(k) || []) fs.add(f) } for (const f of fs) f() }) }
  for (const k of t) pend.add(k)
}
export function on(topic: string, f: () => void): () => void {
  let s = subs.get(topic)
  if (!s) subs.set(topic, (s = new Set()))
  s.add(f)
  return () => { s!.delete(f); if (!s!.size) subs.delete(topic) }
}
export const useT = (topic: string) => useSyncExternalStore((f) => on(topic, f), () => vers.get(topic) || 0)

/* ---------- people and names ---------- */
export const person = (id?: string | null): Person | undefined => { if (!id) return undefined; const p = S.people.get(id); if (!p && isBot(id)) askBot(id); return p }
export const nameOf = (id?: string | null) => person(id)?.name || L('شخص', 'Someone')
export const UNTITLED = () => L('من غير عنوان', 'Untitled')
export const isAdmin = () => S.ws?.role === 'owner' || S.ws?.role === 'admin'
export const isGuest = () => S.ws?.role === 'guest'

/* ---------- agents ---------- */
const asBot = (b: Pick<AgentCard, 'id' | 'name' | 'icon'>): Person => ({ id: b.id, name: b.name, icon: b.icon, email: '', bot: true })
/** Agents met in pages that are in none of this person's lists. Only their names are known. */
const strange = new Map<string, Person>(), asked = new Set<string>()
let askT: any = null
function askBot(id: string) {
  if (asked.has(id) || !S.me?.id || !S.ws) return
  asked.add(id)
  askT ||= setTimeout(async () => {
    askT = null
    const ids = [...asked].filter((x) => !S.people.has(x))
    try { const m = await call('agent.names', { ids }); for (const x of Object.values<any>(m)) { strange.set(x.id, asBot(x)); S.people.set(x.id, asBot(x)) } bump(...subs.keys()) /* a name can stand anywhere */ } catch { ids.forEach((x) => asked.delete(x)) /* asked again next time */ }
  }, 30)
}
/** An agent was made, changed or taken away. */
export function putBot(b: AgentCard, drop = false) {
  if (drop) { S.bots.delete(b.id); strange.set(b.id, asBot(b)) } else S.bots.set(b.id, b)
  S.people.set(b.id, asBot(b))
  bump('team', 'bots')
}
/** Where agents are working at this moment, by page. */
export const atWork = new Map<string, { id: string; thread: string | null }[]>()
export function works(page: string, id: string, thread: string | null, on: boolean) {
  const l = (atWork.get(page) || []).filter((x) => x.id !== id || x.thread !== thread)
  if (on) l.push({ id, thread })
  if (l.length) atWork.set(page, l); else atWork.delete(page)
  bump('work:' + page)
}

const want = new Set<string>()
let wantT: any = null
/** What we know about a page from anywhere, asking the server when we have never met it. */
export function refOf(id: string): Ref | undefined {
  const p = S.pages.get(id)
  if (p) return p as any
  const r = S.refs.get(id)
  if (r) return r
  want.add(id)
  wantT ||= setTimeout(async () => {
    wantT = null
    const ids = [...want]
    want.clear()
    try { const m = await call('page.meta', { ids }); for (const i of ids) S.refs.set(i, m[i] || { id: i, title: '', none: true }); bump(...ids.map((i) => 'page:' + i), 'refs') } catch { /* asked again next time */ }
  }, 30)
  return undefined
}
export function addRefs(m: Record<string, Ref> | undefined) { if (!m) return; for (const k in m) { S.refs.set(k, m[k]); bump('page:' + k) } }

/** Names that came with a page, for someone who is not in the workspace. */
export function knowPeople(m?: Record<string, any>) { if (!m) return; let n = 0; for (const k in m) if (!S.people.has(k)) { S.people.set(k, m[k]); n++ } if (n) bump('team') }

/* ---------- pages and trees ---------- */
export const keyOf = (p: { parent: string | null; space: string | null; owner?: string | null }) => p.parent || (p.space ? 's:' + p.space : p.owner === S.me?.id ? 'me' : 'x')
const byPos = (a?: PageMeta, b?: PageMeta) => (!a || !b ? 0 : a.pos < b.pos ? -1 : a.pos > b.pos ? 1 : 0)
/** Titles typed here that the server has not confirmed yet. Older news must not put the previous one back. */
export const typed = new Map<string, string>()
export function putPage(p: PageMeta) {
  const old = S.pages.get(p.id)
  if (typed.has(p.id)) p = { ...p, title: typed.get(p.id)! }
  if (old) p = { ...old, ...p }
  S.pages.set(p.id, p)
  S.refs.delete(p.id)
  const k = keyOf(p)
  const show = !p.trashed && !p.tpl && p.kind !== 'sync'
  for (const o of new Set([old && keyOf(old), k])) {
    if (!o) continue
    const l = S.kids.get(o)
    if (!l) continue
    const has = l.includes(p.id)
    if (o === k && show) { if (!has) l.push(p.id); l.sort((a, b) => byPos(S.pages.get(a), S.pages.get(b))) } else if (has) l.splice(l.indexOf(p.id), 1)
  }
  if (p.trashed && S.favs.includes(p.id)) S.favs = S.favs.filter((x) => x !== p.id)
  bump('page:' + p.id, 'tree')
}
export function dropPage(id: string) {
  const p = S.pages.get(id)
  S.pages.delete(id)
  S.refs.set(id, { id, title: '', none: true })
  for (const l of S.kids.values()) { const i = l.indexOf(id); if (i >= 0) l.splice(i, 1) }
  S.favs = S.favs.filter((x) => x !== id)
  if (p) bump('tree')
  for (const d of S.dbs.values()) if (d.rows.delete(id)) bump('db:' + d.id)
  bump('page:' + id)
}
export async function loadKids(key: string): Promise<string[]> {
  const have = S.kids.get(key)
  if (have) return have
  const l: PageMeta[] = await call('page.kids', { id: key })
  S.kids.set(key, l.map((p) => p.id))
  l.forEach(putPage)
  bump('tree')
  return S.kids.get(key)!
}

/* ---------- databases ---------- */
const loading = new Map<string, Promise<DbState>>()
export function loadDb(id: string, owner = id, fresh = false): Promise<DbState> {
  const have = S.dbs.get(id)
  if (have?.ready && !fresh && (S.views.has(owner) || owner === 'none')) return Promise.resolve(have)
  const k = id + ':' + owner
  let p = loading.get(k)
  if (!p) {
    p = call('db.open', { id, owner }).then((r) => {
      const st: DbState = S.dbs.get(id) || ({ id } as any)
      Object.assign(st, { db: r.db, rows: new Map(r.rows.map((x: Row) => [x.id, x])), tpls: r.tpls, level: r.level, page: r.page, ready: true })
      S.dbs.set(id, st)
      if (!S.pages.has(id)) S.pages.set(id, r.page)
      S.views.set(owner, r.views)
      addRefs(r.refs); knowPeople(r.people)
      bump('db:' + id, 'views:' + owner, 'page:' + id)
      return st
    }).finally(() => loading.delete(k))
    loading.set(k, p)
  }
  return p
}
const staleT = new Map<string, any>()
export function reloadDb(id: string) {
  if (!S.dbs.get(id)?.ready) return
  clearTimeout(staleT.get(id))
  staleT.set(id, setTimeout(() => { const o = [...S.views.keys()].find((k) => S.views.get(k)!.some((v) => v.db === id)) || id; loadDb(id, o, true).catch(() => {}) }, 150))
}
export function putRow(db: string, r: Row) {
  if (typed.has(r.id)) r = { ...r, title: typed.get(r.id)! }
  const d = S.dbs.get(db)
  if (d?.ready) {
    const i = d.tpls.findIndex((x) => x.id === r.id), old = d.rows.get(r.id) || d.tpls[i]
    const n = old && r.level === undefined && old.level ? { ...r, level: old.level } : r
    if (i >= 0 && (r.trashed || !r.tpl)) d.tpls.splice(i, 1)
    if (r.tpl || r.trashed) d.rows.delete(r.id)
    if (!r.trashed) { if (!r.tpl) d.rows.set(r.id, n); else if (i >= 0) d.tpls[i] = n; else d.tpls.push(n) }
    bump('db:' + db)
  }
  const p = S.pages.get(r.id)
  // Rows arrive without the parts that are empty, so those are cleared first.
  if (p) S.pages.set(r.id, { ...p, trashed: null, verify: null, pub: null, restricted: false, empty: false, ...{ img: null, c: undefined }, ...r })
  else if (S.refs.has(r.id)) S.refs.set(r.id, { id: r.id, title: r.title, icon: r.icon, kind: r.kind, parent: r.parent, row: true, ...(r.trashed ? { trashed: r.trashed } : {}) })
  else return
  bump('page:' + r.id)
}
let minute = Date.now()
setInterval(() => { minute = Date.now(); bump('minute') }, 60000)
let seen: Env | null = null, seenAt = ''
/** The surroundings a filter or formula needs: who is looking, what day it is, and how to name things. */
export function env(): Env {
  const key = `${minute}|${S.me?.id}|${S.me?.prefs?.tz}|${S.me?.prefs?.weekStart}|${lang}`
  if (seen && key === seenAt) return seen
  const tz = S.me?.prefs?.tz || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  seenAt = key
  return (seen = {
    me: S.me?.id || SITE?.me, now: toWall(minute, tz), lang, tz, weekStart: S.me?.prefs?.weekStart ?? 0, user: person,
    page: (id) => { for (const d of S.dbs.values()) { const r = d.rows?.get(id); if (r) return r } const p = refOf(id); return p && !p.none && !p.trashed ? { title: p.title, icon: p.icon } : undefined },
  })
}

/** A page that was just opened goes to the top of what was opened lately, as it does on the server. */
export function sawPage(p: PageMeta) {
  if (!S.me?.id || p.ws !== S.ws?.id || p.kind === 'sync') return
  S.recents = [{ id: p.id, title: p.title, icon: p.icon, kind: p.kind, cover: p.cover, img: S.recents.find((r) => r.id === p.id)?.img, at: Date.now() }, ...S.recents.filter((r) => r.id !== p.id)].slice(0, 30)
  bump('recents')
}

/* ---------- starting ---------- */
export async function boot(ws?: string) {
  const b = await call('boot', { ws })
  S.me = b.me
  S.wss = b.wss
  S.ws = b.ws
  if (!b.ws) { bump('me'); return b }
  S.people = new Map(b.people.map((p: Person) => [p.id, p]))
  S.bots = new Map((b.bots || []).map((x: AgentCard) => [x.id, x]))
  for (const x of [...strange.values(), ...[...S.bots.values()].map(asBot)]) S.people.set(x.id, x)
  S.groups = b.groups; S.spaces = b.spaces; S.recents = b.recents; S.unread = b.unread; S.emojis = b.emojis
  S.kids.clear()
  for (const k in b.roots) { S.kids.set(k, b.roots[k].map((p: PageMeta) => p.id)); for (const p of b.roots[k]) S.pages.set(p.id, p) }
  for (const p of b.favs) if (!S.pages.has(p.id)) S.pages.set(p.id, p)
  S.favs = b.favs.map((p: PageMeta) => p.id)
  bump('me', 'team', 'bots', 'tree', 'inbox', 'recents')
  return b
}

/* ---------- messages at the bottom of the screen ---------- */
export interface Toast { id: number; text: string; act?: { label: string; f: () => void }; bad?: boolean; busy?: boolean }
export const toasts: { list: Toast[] } = { list: [] }
let tn = 0
export function toast(text: string, o: { act?: Toast['act']; bad?: boolean; ms?: number; busy?: boolean } = {}): number {
  const id = ++tn
  toasts.list = [...toasts.list.slice(-2), { id, text, ...o }]
  bump('toast')
  if (!o.busy) setTimeout(() => untoast(id), o.ms || (o.act ? 8000 : 4000))
  return id
}
export function untoast(id: number) { toasts.list = toasts.list.filter((t) => t.id !== id); bump('toast') }
export const oops = (e: any) => { if (!(e instanceof ApiError)) console.error(e); toast(e instanceof ApiError ? e.message : L('حصلت مشكلة. جرب تاني.', 'Something went wrong. Try again.'), { bad: true }) }
/** Runs something and says so if it fails. */
export const tryIt = async <T>(p: Promise<T>): Promise<T | undefined> => { try { return await p } catch (e) { oops(e); return undefined } }

/* ---------- undo for everything outside the text ---------- */
/** Steps with the same key that follow each other quickly, such as typing in a filter, are undone together. */
type Step = { undo: () => any; redo: () => any; key?: string }
const past: (Step & { at: number; on: string })[] = [], future: typeof past = []
let batch: Step[] | null = null
/** Changes that belong together are undone together. */
export function asOne(f: () => void) {
  const l: Step[] = [], out = batch
  batch = l
  try { f() } finally { batch = out }
  if (l.length) did({ undo: () => Promise.all([...l].reverse().map((s) => s.undo())), redo: () => Promise.all(l.map((s) => s.redo())) })
}
export function did(s: Step) {
  if (batch) { batch.push(s); return }
  const l = past[past.length - 1], at = Date.now()
  future.length = 0
  if (s.key && l?.key === s.key && at - l.at < 900) { l.redo = s.redo; l.at = at; return }
  past.push({ ...s, at, on: location.pathname })
  if (past.length > 200) past.shift()
}
export async function undo() {
  const s = past.pop()
  if (!s) return false
  future.push(s)
  if (s.on !== location.pathname) toast(L('رجعنا آخر تغيير عملته، وكان في صفحة تانية', 'Undid your last change, made on another page'), { act: { label: L('الغي التراجع', 'Redo'), f: redo } })
  await tryIt(Promise.resolve(s.undo()))
  return true
}
export async function redo() { const s = future.pop(); if (!s) return false; past.push(s); await tryIt(Promise.resolve(s.redo())); return true }

/* ---------- small things kept on this device ---------- */
export function local<T>(k: string, d: T): T { try { const v = localStorage.getItem('dt:' + k); return v == null ? d : JSON.parse(v) } catch { return d } }
export function setLocal(k: string, v: any) { try { if (v == null) localStorage.removeItem('dt:' + k); else localStorage.setItem('dt:' + k, JSON.stringify(v)) } catch { /* private window */ } }
export const savePrefs = (p: any) => { S.me.prefs = { ...S.me.prefs, ...p }; bump('me'); return call('me.set', { prefs: p }).catch(oops) }
