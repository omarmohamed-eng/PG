// Everything except page bodies lives in memory and is written through to the database, so trees,
// permissions, relations and formulas never wait for a query.
import type { Brand, HomeSet, SideSet } from '../shared/custom.ts'
import type { DbData, DbSettings, Icon, Level, PageMeta, Prop, User, Val, View } from '../shared/types.ts'
import { all, get, js, newId, run } from './db.ts'
import { FRESH, type AgentConf } from '../shared/agents.ts'

export type Role = 'owner' | 'admin' | 'member' | 'guest'
export interface URec extends User { pass: string | null; prefs: any; ct: number; seen: number | null; off: number }
export interface Ws { id: string; name: string; icon: Icon; settings: WsSettings; ct: number }
export interface WsSettings {
  noPublic?: boolean; noGuests?: boolean; noExport?: boolean; noCopyOut?: boolean; membersInvite?: boolean; noApi?: boolean; /** False: a company account needs an invitation too. */ autoJoin?: boolean
  domains?: string[]; lang?: string; ai?: { key?: string; model?: string; on?: boolean; /** Dollars a month, all people together. */ cap?: number; who?: 'members' | 'admins'; web?: boolean; notes?: string; /** Who may make agents. Everyone with the assistant, unless it says otherwise. */ agents?: 'admins' | 'off' }
  /** The company's logo, and how the app looks for people who have not chosen for themselves. */
  brand?: Brand
  /** The first page and side list of people who have not arranged their own. */
  first?: { home?: HomeSet; side?: SideSet }
  smtp?: { host: string; port: number; user?: string; pass?: string; from: string }
  trashDays?: number; sso?: { on?: boolean; issuer?: string; id?: string; secret?: string }
}
export interface Space {
  id: string; ws: string; name: string; icon: Icon; descr: string; kind: 'open' | 'closed' | 'private'; pos: string; arch: number | null; ct: number
  settings: { owner?: Level; member?: Level; ws?: Level; def?: boolean; noPublic?: boolean; noGuests?: boolean; noExport?: boolean; noInvite?: boolean; ownersEdit?: boolean }
  members: { k: 'user' | 'group'; id: string; role: 'owner' | 'member' }[]
}
export interface Group { id: string; ws: string; name: string; icon: Icon; users: string[] }
export interface PRec extends PageMeta { props: Record<string, Val>; img: string | null; empty: boolean; tby: string | null }
export interface Grant { page: string; kind: 'user' | 'group' | 'space' | 'ws' | 'link'; sid: string; level: Level; until: number | null }
export interface DbRec extends DbData { next: number }
/** An agent works for the person in "by" and never reaches further than they do. */
export interface AgentRec extends AgentConf { id: string; ws: string; name: string; icon: Icon; by: string; on: boolean; ct: number; et: number; last: number | null; err: string | null; gone: number | null }

export const users = new Map<string, URec>()
export const wss = new Map<string, Ws>()
export const roles = new Map<string, Map<string, Role>>()
export const groups = new Map<string, Group>()
export const spaces = new Map<string, Space>()
export const pages = new Map<string, PRec>()
export const kidsOf = new Map<string, Set<string>>()
export const dbs = new Map<string, DbRec>()
export const views = new Map<string, View>()
export const viewsOf = new Map<string, Set<string>>()
export const grants = new Map<string, Grant[]>()
/** Which rows point at a page through a relation, so their formulas can be refreshed when it changes. */
export const relIn = new Map<string, Set<string>>()
/** Agents, by an id that starts with "bot:". They are kept apart from accounts, so nothing meant for people opens to them by accident. */
export const agents = new Map<string, AgentRec>()
/** The name and picture behind an id, whether it is a person's or an agent's. */
export function someone(id: string | null | undefined): User | undefined {
  if (!id) return undefined
  const a = agents.get(id)
  return a ? { id, name: a.name, email: '', bot: true, icon: a.icon } : users.get(id)
}

/** Where each page sits in "kidsOf", to move it when its parent changes. */
const placeOf = new Map<string, string>()

const j = (x: any) => (x == null ? null : JSON.stringify(x))
const add = (m: Map<string, Set<string>>, k: string, v: string) => { let s = m.get(k); if (!s) m.set(k, (s = new Set())); s.add(v) }
const del = (m: Map<string, Set<string>>, k: string, v: string) => { const s = m.get(k); if (s) { s.delete(v); if (!s.size) m.delete(k) } }
const top = (p: { parent: string | null; space: string | null; ws: string }) => p.parent || (p.space ? 's:' + p.space : 'w:' + p.ws)

const relIds = (p: PRec): string[] => {
  const d = p.parent ? dbs.get(p.parent) : null
  if (!d) return []
  return d.props.filter((x) => x.type === 'relation').flatMap((x) => (Array.isArray(p.props[x.id]) ? (p.props[x.id] as string[]) : []))
}
const relSeen = new Map<string, string[]>()
export function indexRels(p: PRec) {
  for (const t of relSeen.get(p.id) || []) del(relIn, t, p.id)
  const now = relIds(p)
  if (now.length) relSeen.set(p.id, now); else relSeen.delete(p.id)
  for (const t of now) add(relIn, t, p.id)
}

export function loadAll() {
  for (const u of all('SELECT * FROM users')) users.set(u.id, { ...u, prefs: js(u.prefs, {}) })
  for (const w of all('SELECT * FROM ws')) wss.set(w.id, { ...w, icon: js(w.icon), settings: js(w.settings, {}) })
  for (const m of all('SELECT * FROM members')) { let r = roles.get(m.ws); if (!r) roles.set(m.ws, (r = new Map())); r.set(m.user, m.role) }
  for (const a of all('SELECT * FROM agents')) agents.set(a.id, { ...FRESH, ...js(a.conf, {}), id: a.id, ws: a.ws, name: a.name, icon: js(a.icon), by: a.by, on: !!a.active, ct: a.ct, et: a.et, last: a.last, err: a.err, gone: a.gone })
  for (const g of all('SELECT * FROM groups')) groups.set(g.id, { ...g, icon: js(g.icon), users: js(g.users, []) })
  for (const s of all('SELECT * FROM spaces')) spaces.set(s.id, { ...s, icon: js(s.icon), settings: js(s.settings, {}), members: js(s.members, []) })
  for (const d of all('SELECT * FROM dbs')) dbs.set(d.id, { id: d.id, props: js(d.props, []), settings: js(d.settings, {}), next: d.next })
  for (const p of all('SELECT * FROM pages')) {
    const r: PRec = {
      id: p.id, ws: p.ws, kind: p.kind, parent: p.parent, space: p.space, owner: p.owner, title: p.title, icon: js(p.icon), cover: js(p.cover), pos: p.pos || 'a0', opt: js(p.opt, {}), props: js(p.props, {}),
      tpl: !!p.tpl, num: p.num, ct: p.ct, cb: p.cb, et: p.et, eb: p.eb, trashed: p.trashed, tby: p.tby, verify: js(p.verify), pub: js(p.pub), restricted: !!p.restricted, img: p.img, empty: !!p.empty,
    }
    pages.set(r.id, r)
    add(kidsOf, top(r), r.id)
  }
  for (const p of pages.values()) { indexRels(p); placeOf.set(p.id, top(p)) }
  for (const v of all('SELECT * FROM views')) { views.set(v.id, { ...v, icon: js(v.icon), cfg: js(v.cfg, {}) }); add(viewsOf, v.owner, v.id) }
  for (const g of all('SELECT * FROM grants')) { const a = grants.get(g.page) || []; a.push({ page: g.page, kind: g.kind, sid: g.sid, level: g.level, until: g.until }); grants.set(g.page, a) }
}

/* ---------- writing ---------- */
export function saveUser(u: URec) {
  users.set(u.id, u)
  run(`INSERT INTO users(id,name,email,avatar,color,pass,prefs,ct,seen,off) VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,email=excluded.email,avatar=excluded.avatar,color=excluded.color,pass=excluded.pass,prefs=excluded.prefs,seen=excluded.seen,off=excluded.off`,
  u.id, u.name, u.email, u.avatar, u.color, u.pass, j(u.prefs || {}), u.ct, u.seen, u.off || 0)
}
export function saveAgent(a: AgentRec) {
  agents.set(a.id, a)
  const conf = Object.fromEntries((Object.keys(FRESH) as (keyof AgentConf)[]).map((k) => [k, a[k]]))
  run(`INSERT INTO agents(id,ws,name,icon,by,active,conf,ct,et,last,err,gone) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,icon=excluded.icon,by=excluded.by,active=excluded.active,conf=excluded.conf,et=excluded.et,last=excluded.last,err=excluded.err,gone=excluded.gone`,
  a.id, a.ws, a.name, j(a.icon), a.by, a.on, j(conf), a.ct, a.et, a.last, a.err, a.gone)
}
export function saveWs(w: Ws) {
  wss.set(w.id, w)
  run('INSERT INTO ws(id,name,icon,settings,ct) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,icon=excluded.icon,settings=excluded.settings', w.id, w.name, j(w.icon), j(w.settings || {}), w.ct)
}
export function setRole(ws: string, user: string, role: Role | null) {
  let r = roles.get(ws)
  if (!r) roles.set(ws, (r = new Map()))
  if (role) { r.set(user, role); run('INSERT INTO members(ws,user,role,ct) VALUES(?,?,?,?) ON CONFLICT(ws,user) DO UPDATE SET role=excluded.role', ws, user, role, Date.now()) } else { r.delete(user); run('DELETE FROM members WHERE ws=? AND user=?', ws, user) }
}
export function saveGroup(g: Group) {
  groups.set(g.id, g)
  run('INSERT INTO groups(id,ws,name,icon,users) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,icon=excluded.icon,users=excluded.users', g.id, g.ws, g.name, j(g.icon), j(g.users))
}
export function dropGroup(id: string) { groups.delete(id); run('DELETE FROM groups WHERE id=?', id) }
export function saveSpace(s: Space) {
  spaces.set(s.id, s)
  run(`INSERT INTO spaces(id,ws,name,icon,descr,kind,pos,settings,members,arch,ct) VALUES(?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,icon=excluded.icon,descr=excluded.descr,kind=excluded.kind,pos=excluded.pos,settings=excluded.settings,members=excluded.members,arch=excluded.arch`,
  s.id, s.ws, s.name, j(s.icon), s.descr, s.kind, s.pos, j(s.settings), j(s.members), s.arch, s.ct)
}
export function savePage(p: PRec) {
  const old = placeOf.get(p.id)
  const k = top(p)
  if (old !== k) { if (old) del(kidsOf, old, p.id); add(kidsOf, k, p.id); placeOf.set(p.id, k) }
  pages.set(p.id, p)
  indexRels(p)
  run(`INSERT INTO pages(id,ws,kind,parent,space,owner,title,icon,cover,pos,opt,props,tpl,num,ct,cb,et,eb,trashed,tby,verify,pub,restricted,img,empty) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,parent=excluded.parent,space=excluded.space,owner=excluded.owner,title=excluded.title,icon=excluded.icon,cover=excluded.cover,pos=excluded.pos,opt=excluded.opt,props=excluded.props,
    tpl=excluded.tpl,num=excluded.num,et=excluded.et,eb=excluded.eb,trashed=excluded.trashed,tby=excluded.tby,verify=excluded.verify,pub=excluded.pub,restricted=excluded.restricted,img=excluded.img,empty=excluded.empty`,
  p.id, p.ws, p.kind, p.parent, p.space, p.owner, p.title, j(p.icon), j(p.cover), p.pos, j(p.opt || {}), j(p.props || {}), p.tpl, p.num, p.ct, p.cb, p.et, p.eb, p.trashed, p.tby, j(p.verify), j(p.pub), p.restricted, p.img, p.empty)
}
export function dropPage(id: string) {
  const p = pages.get(id)
  if (!p) return
  del(kidsOf, placeOf.get(id) || top(p), id)
  placeOf.delete(id)
  for (const t of relSeen.get(id) || []) del(relIn, t, id)
  relSeen.delete(id)
  pages.delete(id)
  grants.delete(id)
  if (dbs.delete(id)) run('DELETE FROM dbs WHERE id=?', id)
  for (const v of [...(viewsOf.get(id) || [])]) dropView(v)
  for (const q of ['DELETE FROM pages WHERE id=?', 'DELETE FROM docs WHERE id=?', 'DELETE FROM doc_log WHERE id=?', 'DELETE FROM grants WHERE page=?', 'DELETE FROM favs WHERE page=?', 'DELETE FROM recents WHERE page=?', 'DELETE FROM snaps WHERE page=?', 'DELETE FROM links WHERE src=?', 'DELETE FROM reminders WHERE page=?', 'DELETE FROM notifs WHERE page=?', 'DELETE FROM follows WHERE page=?', 'DELETE FROM sugs WHERE page=?', 'DELETE FROM visits WHERE page=?']) run(q, id)
  unindex(id)
  run('DELETE FROM comments WHERE thread IN (SELECT id FROM threads WHERE page=?)', id)
  run('DELETE FROM threads WHERE page=?', id)
}
/** Takes a page out of search. */
export function unindex(id: string) {
  const n = get('SELECT n FROM seek WHERE id=?', id)?.n
  if (n != null) { run('DELETE FROM fts WHERE rowid=?', n); run('DELETE FROM seek WHERE n=?', n) }
}
export function saveDb(d: DbRec) {
  dbs.set(d.id, d)
  run('INSERT INTO dbs(id,props,settings,next) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET props=excluded.props,settings=excluded.settings,next=excluded.next', d.id, j(d.props), j(d.settings || {}), d.next)
}
export function saveView(v: View) {
  const old = views.get(v.id)
  if (old && old.owner !== v.owner) del(viewsOf, old.owner, v.id)
  views.set(v.id, v)
  add(viewsOf, v.owner, v.id)
  run(`INSERT INTO views(id,owner,db,name,type,icon,cfg,pos,by,dash) VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,db=excluded.db,name=excluded.name,type=excluded.type,icon=excluded.icon,cfg=excluded.cfg,pos=excluded.pos,dash=excluded.dash`,
  v.id, v.owner, v.db, v.name, v.type, j(v.icon), j(v.cfg || {}), v.pos, v.by, v.dash)
}
export function dropView(id: string) {
  const v = views.get(id)
  if (!v) return
  del(viewsOf, v.owner, id)
  views.delete(id)
  run('DELETE FROM views WHERE id=?', id)
  run('DELETE FROM cals WHERE view=?', id)
}
export function setGrant(g: Grant, by: string | null) {
  const a = (grants.get(g.page) || []).filter((x) => !(x.kind === g.kind && x.sid === g.sid))
  a.push(g)
  grants.set(g.page, a)
  run('INSERT INTO grants(page,kind,sid,level,until,ct,by) VALUES(?,?,?,?,?,?,?) ON CONFLICT(page,kind,sid) DO UPDATE SET level=excluded.level,until=excluded.until', g.page, g.kind, g.sid, g.level, g.until, Date.now(), by)
}
export function dropGrant(page: string, kind: string, sid: string) {
  const a = (grants.get(page) || []).filter((x) => !(x.kind === kind && x.sid === sid))
  if (a.length) grants.set(page, a); else grants.delete(page)
  run('DELETE FROM grants WHERE page=? AND kind=? AND sid=?', page, kind, sid)
}

/* ---------- looking around ---------- */
export const byPos = (a: { pos: string; ct?: number }, b: { pos: string; ct?: number }) => (a.pos < b.pos ? -1 : a.pos > b.pos ? 1 : (a.ct || 0) - (b.ct || 0))
export function kids(key: string, o: { tpl?: boolean; trashed?: boolean } = {}): PRec[] {
  const out: PRec[] = []
  for (const id of kidsOf.get(key) || []) {
    const p = pages.get(id)!
    if (!!p.tpl !== !!o.tpl) continue
    if (!o.trashed && p.trashed) continue
    out.push(p)
  }
  return out.sort(byPos)
}
export const viewList = (owner: string) => [...(viewsOf.get(owner) || [])].map((x) => views.get(x)!).sort(byPos)
/** The page and everything above it, nearest first. */
export function chain(id: string): PRec[] {
  const out: PRec[] = []
  for (let p = pages.get(id), n = 0; p && n < 100; p = p.parent ? pages.get(p.parent) : undefined, n++) out.push(p)
  return out
}
export function below(id: string): PRec[] {
  const out: PRec[] = []
  const walk = (x: string) => { for (const k of kidsOf.get(x) || []) { const p = pages.get(k)!; out.push(p); if (out.length < 200000) walk(k) } }
  walk(id)
  return out
}
export const isRow = (p: PRec) => !!p.parent && dbs.has(p.parent)
/** In the bin itself, or inside something that is. */
export const inTrash = (id: string) => chain(id).some((p) => p.trashed)
export const spaceOf = (p: PRec) => { const c = chain(p.id); return c[c.length - 1]?.space || null }

export const propNew = (type: Prop['type'], name: string, extra: Partial<Prop> = {}): Prop => ({ id: type === 'title' ? 'title' : newId(6), name, type, ...extra })
export const settingsOf = (id: string): DbSettings => dbs.get(id)?.settings || {}
