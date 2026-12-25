// Who can do what. The nearest rule for the same person, group or space wins, and someone who fits several rules gets the highest.
import { AsyncLocalStorage } from 'node:async_hooks'
import { isBot } from '../shared/agents.ts'
import { LEVELS, type Level } from '../shared/types.ts'
import { all } from './db.ts'
import { agents, dbs, grants, groups, inTrash, isRow, kids, pages, roles, spaces, wss, type AgentRec, type PRec, type Role, type Space } from './store.ts'

export class Deny extends Error {
  status: number
  code: string
  constructor(code: string, status = 403) { super(code); this.code = code; this.status = status }
}
const hi = (a: Level, b: Level): Level => (LEVELS.indexOf(a) >= LEVELS.indexOf(b) ? a : b)
export const can = (a: Level, b: Level) => LEVELS.indexOf(a) >= LEVELS.indexOf(b)
export const roleIn = (uid: string | null, ws: string): Role | null => (uid ? roles.get(ws)?.get(uid) || null : null)
export const isAdmin = (uid: string | null, ws: string) => { const r = roleIn(uid, ws); return r === 'owner' || r === 'admin' }
export const inGroup = (uid: string, gid: string) => !!groups.get(gid)?.users.includes(uid)

export function spaceRole(uid: string | null, s: Space): 'owner' | 'member' | null {
  if (!uid) return null
  let r: 'owner' | 'member' | null = null
  for (const m of s.members) if (m.k === 'user' ? m.id === uid : inGroup(uid, m.id)) { if (m.role === 'owner') return 'owner'; r = 'member' }
  return r
}
export function spaceLevel(uid: string | null, s: Space): Level {
  if (isBot(uid)) { const a = agents.get(uid); return a && a.ws === s.ws ? bounded(uid, a.places.find((x) => x.k === 'space' && x.id === s.id)?.level || 'none', (u) => spaceLevel(u, s)) : 'none' }
  const role = roleIn(uid, s.ws)
  if (!role || role === 'guest') return 'none'
  const r = spaceRole(uid, s)
  if (r === 'owner') return 'full'
  if (r === 'member') return s.settings.member || 'full'
  if (s.kind === 'private') return 'none'
  if (s.kind === 'closed') return s.settings.ws && s.settings.ws !== 'full' ? s.settings.ws : 'none'
  return s.settings.ws || 'edit'
}
export const canSeeSpace = (uid: string | null, s: Space): boolean => { if (isBot(uid)) return spaceLevel(uid, s) !== 'none'; const r = roleIn(uid, s.ws); return !!r && r !== 'guest' && (s.kind !== 'private' || !!spaceRole(uid, s)) }

/* Someone reading a published page goes by this name, followed by the id of the page that was published. They see it and what is under it, and nothing else. */
export const WEB = 'web:'
export const siteLive = (p: PRec | undefined): p is PRec => !!p?.pub?.on && !(p.pub.until && p.pub.until < Date.now()) && !wss.get(p.ws)?.settings.noPublic && !inTrash(p.id)
function siteLevel(root: string, id: string): Level {
  if (!siteLive(pages.get(root))) return 'none'
  let cur = pages.get(id)
  for (let n = 0; cur && n < 100; n++) {
    if (cur.trashed || cur.tpl) return 'none'
    if (cur.id === root) return 'view'
    if (cur.restricted) return 'none'
    cur = cur.parent ? pages.get(cur.parent) : undefined
  }
  return 'none'
}

/* ---------- agents ---------- */
/** Set for as long as an agent works: who asked it, and the pages they showed it by asking there. */
export const working = new AsyncLocalStorage<{ bot: string; by: string | null; shown: string[] }>()
const lo = (a: Level, b: Level): Level => (LEVELS.indexOf(a) <= LEVELS.indexOf(b) ? a : b)
/** Never more than the agent's owner may do, nor than the person it is working for at the moment: an agent tells nobody what they could not see themselves. */
function bounded(bot: string, l: Level, of: (uid: string) => Level): Level {
  if (l === 'none') return l
  const a = agents.get(bot)!, now = working.getStore()
  l = lo(l, of(a.by))
  return now?.bot === bot && now.by && now.by !== a.by ? lo(l, of(now.by)) : l
}
/** What an agent was given: its places and what is inside them. A page inside that was closed to everyone else has to be given by itself. */
export function givenLevel(a: Pick<AgentRec, 'places' | 'ws'>, id: string): Level {
  const at = new Map(a.places.map((x) => [x.id, x.level]))
  let cur = pages.get(id)
  if (cur?.ws !== a.ws) return 'none'
  for (let n = 0; cur && n < 100; n++) {
    const here = at.get(cur.id)
    if (here) return here
    if (cur.restricted) return 'none'
    if (!cur.parent) return (cur.space && at.get(cur.space)) || 'none'
    cur = pages.get(cur.parent)
  }
  return 'none'
}
function botLevel(bot: string, id: string): Level {
  const a = agents.get(bot)
  if (!a || a.gone || pages.get(id)?.ws !== a.ws) return 'none'
  const now = working.getStore()
  let l = givenLevel(a, id)
  if (now?.bot === bot && now.shown.includes(id)) l = hi(l, 'comment')
  return bounded(bot, l, (u) => levelFor(u, id, { link: true }))
}

export function levelFor(uid: string | null, id: string, o: { link?: boolean } = {}): Level {
  if (uid?.startsWith(WEB)) return siteLevel(uid.slice(WEB.length), id)
  if (isBot(uid)) return botLevel(uid, id)
  let cur: PRec | undefined = pages.get(id)
  if (!cur) return 'none'
  const ws = cur.ws
  const role = roleIn(uid, ws)
  const now = Date.now()
  let best: Level = 'none'
  const seen = new Set<string>()
  const noPublic = wss.get(ws)?.settings.noPublic
  for (let n = 0; cur && n < 100; n++) {
    if (uid && isRow(cur)) for (const r of dbs.get(cur.parent!)!.settings.rowAccess || []) {
      const v: any = r.prop === 'cb' ? [cur.cb] : cur.props[r.prop]
      if (Array.isArray(v) && v.includes(uid)) best = hi(best, r.level)
    }
    for (const g of grants.get(cur.id) || []) {
      const key = g.kind + ':' + g.sid
      if (seen.has(key)) continue
      const hit = g.kind === 'user' ? g.sid === uid && !!uid
        : g.kind === 'group' ? !!uid && inGroup(uid, g.sid)
          : g.kind === 'ws' ? !!role && role !== 'guest'
            : g.kind === 'space' ? !!uid && !!spaces.get(g.sid) && !!spaceRole(uid, spaces.get(g.sid)!)
              : o.link && !noPublic
      if (!hit) continue
      seen.add(key)
      if (!g.until || g.until > now) best = hi(best, g.level)
    }
    if (cur.restricted) return best
    if (!cur.parent) {
      if (cur.space) { const s = spaces.get(cur.space); if (s && !(seen.has('space:' + s.id) && spaceRole(uid, s) !== 'owner')) best = hi(best, spaceLevel(uid, s)) } else if (uid && cur.owner === uid) best = 'full'
      return best
    }
    cur = pages.get(cur.parent)
  }
  return best
}
export function need(uid: string | null, id: string, lvl: Level, o: { link?: boolean; trashed?: boolean } = {}): PRec {
  const p = pages.get(id)
  if (!p) throw new Deny('not_found', 404)
  const l = levelFor(uid, id, o)
  if (!can(l, lvl)) throw new Deny(l === 'none' ? 'no_access' : 'need_' + lvl)
  return p
}
export function needRole(uid: string | null, ws: string, min: 'member' | 'admin' | 'owner' = 'member'): Role {
  const r = roleIn(uid, ws)
  const ok = min === 'owner' ? r === 'owner' : min === 'admin' ? r === 'owner' || r === 'admin' : r && r !== 'guest'
  if (!ok) throw new Deny('need_' + min)
  return r!
}
/** Columns this person may not see or change. */
export function hiddenProps(uid: string | null, db: string, lvl: Level): { hide: Set<string>; fixed: Set<string> } {
  const hide = new Set<string>(), fixed = new Set<string>(), full = lvl === 'full'
  const match = (a: string[]) => a.some((x) => x === uid || (uid && x.startsWith('g:') && inGroup(uid, x.slice(2))))
  for (const p of dbs.get(db)?.props || []) {
    // What an outside source fills is changed there, whoever is asking.
    if (p.sync) fixed.add(p.id)
    if (full) continue
    const v = p.access?.view, e = p.access?.edit
    if (v && !match(v) && !(e && match(e))) hide.add(p.id)
    if (e && !match(e)) fixed.add(p.id)
  }
  return { hide, fixed }
}

/* ---------- views ---------- */
/** Someone can be given single rows without the database itself. */
export const reaches = (uid: string | null, db: string) => can(levelFor(uid, db, { link: true }), 'view') || kids(db).some((r) => can(levelFor(uid, r.id, { link: true }), 'view'))
/** The pages holding what these views belong to: the database itself, or the block that shows it. A block put in a moment ago is on no list yet. */
export const holders = (owner: string): string[] => (pages.has(owner) ? [owner] : all('SELECT DISTINCT src FROM links WHERE block=?', owner).map((r) => r.src as string).filter((x) => pages.has(x)))
/** The names and filters of a linked view say something about the page it is on. */
export const seesViews = (uid: string | null, owner: string, db: string) => { if (owner === db) return reaches(uid, db); const h = holders(owner); return !h.length || h.some((x) => can(levelFor(uid, x, { link: true }), 'view')) }
