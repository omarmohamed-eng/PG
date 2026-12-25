// Pages: opening, making, moving, copying, binning, sharing, publishing and earlier versions.
import { generateKeyBetween } from 'fractional-indexing'
import type { DbSettings, Level, PageMeta, Prop, View } from '../shared/types.ts'
import { LEVELS } from '../shared/types.ts'
import { accentOf } from '../shared/custom.ts'
import { emptyDoc, walkDoc, type J } from '../shared/schema.ts'
import { agreed } from '../shared/suggest.ts'
import { all, get, js, newId, run, tx } from './db.ts'
import { can, canSeeSpace, Deny, hiddenProps, isAdmin, levelFor, need, needRole, roleIn, spaceLevel, spaceRole, WEB } from './access.ts'
import { below, byPos, chain, dbs, dropGrant, dropPage, grants, groups, inTrash, isRow, kids, pages, roles, saveDb, savePage, saveView, setGrant, spaces, users, viewsOf, views, wss, type DbRec, type PRec } from './store.ts'
import { addChildBlock, agreedDoc, indexTitle, keep, loose, putDoc, removeChildBlock, snapRead, writeDoc } from './docs.ts'
import { arr, audit, bad, def, email, hashPass, limit, obj, oneOf, optStr, secret, sha, str, type Ctx } from './rpc.ts'
import { metaOut, rowOut, settingsOut, touch } from './rt.ts'
import { Calc, envFor } from './compute.ts'
import { notify, unread } from './notify.ts'
import { byEmail, mainWs, prefsOut, userOut, wsOf } from './auth.ts'
import { sendMail } from './mail.ts'
import { cloneFile } from './files.ts'
import { aiFor } from './ai/client.ts'
import { plainButton, saidTo, seenOf, vet } from './keep.ts'

export const between = (a: string | null | undefined, b: string | null | undefined): string => {
  try { return generateKeyBetween(a || null, b || null) } catch { try { return generateKeyBetween(a || null, null) } catch { return generateKeyBetween(null, null) } }
}
/** A place in a list, next to a given neighbour or at the end. */
export function slot<T extends { id: string; pos: string }>(list: T[], o: { before?: string | null; after?: string | null; top?: boolean } = {}, self?: string): string {
  const l = list.filter((x) => x.id !== self)
  if (o.before) { const i = l.findIndex((x) => x.id === o.before); if (i >= 0) return between(l[i - 1]?.pos, l[i].pos) }
  if (o.after) { const i = l.findIndex((x) => x.id === o.after); if (i >= 0) return between(l[i].pos, l[i + 1]?.pos) }
  return o.top ? between(null, l[0]?.pos) : between(l[l.length - 1]?.pos, null)
}
export const listKey = (p: { parent: string | null; space: string | null; ws: string }) => p.parent || (p.space ? 's:' + p.space : 'w:' + p.ws)
const sibs = (p: { parent: string | null; space: string | null; ws: string; owner?: string | null }) => kids(listKey(p)).filter((x) => p.parent || p.space || x.owner === p.owner)

export interface NewPage { id?: string; ws: string; kind?: 'page' | 'db' | 'sync'; parent?: string | null; space?: string | null; owner?: string | null; title?: string; icon?: any; cover?: any; opt?: any; props?: any; tpl?: boolean; pos?: string; before?: string; after?: string; top?: boolean; blocks?: J[]; ct?: number; et?: number; cb?: string | null; eb?: string | null; num?: number | null; verify?: any }
export function makePage(uid: string | null, o: NewPage): PRec {
  const now = Date.now()
  const base = { parent: o.parent || null, space: o.parent ? null : o.space || null, ws: o.ws, owner: o.owner === undefined ? uid : o.owner }
  const p: PRec = {
    id: o.id || newId(), ...base, kind: o.kind || 'page', title: (o.title || '').slice(0, 2000), icon: o.icon || null, cover: o.cover || null, pos: o.pos || slot(sibs(base), o), opt: o.opt || {}, props: o.props || {}, tpl: !!o.tpl, num: o.num ?? null,
    ct: o.ct || now, cb: o.cb === undefined ? uid : o.cb, et: o.et || now, eb: o.eb === undefined ? uid : o.eb, trashed: null, tby: null, verify: o.verify || null, pub: null, restricted: false, img: null, empty: true,
  }
  savePage(p)
  if (o.blocks?.length) putDoc(p.id, { type: 'doc', content: o.blocks }, null); else indexTitle(p)
  return p
}

/* ---------- copying ---------- */
/** Copies a page with everything under it. Links, relations, views and buttons inside the copy point at the copies. */
/** Actions that reach outside the page. They stay behind when a stranger copies a published page. */
const REACHES = new Set(['webhook', 'mail', 'notify', 'task'])
export interface CopyO { rows?: boolean; all?: boolean; /** Copies what this reader sees, when it is not the person copying. */ as?: string }
export function copyTree(root: string, to: { ws: string; parent?: string | null; space?: string | null; owner?: string | null; after?: string; tpl?: boolean; title?: string; props?: any }, uid: string, o: CopyO = {}): string {
  const inside = dbsUnder(root), me = o.as || uid, from = pages.get(root)!.ws, moved = to.ws !== from || !!o.as
  const src = [pages.get(root)!, ...below(root)].filter((p) => p.id === root || (!inTrash(p.id) && (o.all || (p.kind === 'sync' && !o.as) || can(levelFor(me, p.id, { link: true }), 'view'))))
    .filter((p) => o.rows !== false || p.tpl || p.id === root || !(p.parent && inside.has(p.parent)))
  // Columns someone may not see are not copied for them either.
  const hide = new Map<string, Set<string>>()
  for (const p of src) if (dbs.has(p.id)) hide.set(p.id, o.all ? new Set() : hiddenProps(me, p.id, levelFor(me, p.id, { link: true })).hide)
  const map = new Map<string, string>()
  for (const p of src) map.set(p.id, newId())
  const safe = (acts: any) => (o.as && Array.isArray(acts) ? acts.filter((x: any) => !REACHES.has(x?.k)) : acts)
  const bodies = new Map<string, J>()
  for (const p of src) {
    const d = agreedDoc(p.id)
    bodies.set(p.id, d)
    walkDoc(d, (n) => {
      if (n.attrs?.id && n.type !== 'mention') map.set(n.attrs.id, newId())
      if (n.type === 'mention' && n.attrs?.uid) map.set(n.attrs.uid, newId())
      // Comments stay with the original.
      if (n.marks?.length) n.marks = n.marks.filter((m) => m.type !== 'cm')
      if (n.type === 'button') n.attrs = { ...n.attrs, acts: safe(n.attrs!.acts) }
    })
  }
  const vs: View[] = []
  for (const k of [...map.keys()]) for (const v of viewsOf.get(k) || []) { vs.push(views.get(v)!); map.set(v, newId()) }
  const files = new Map<string, string>()
  const file = (id: string) => { if (!files.has(id)) files.set(id, cloneFile(id, { ws: to.ws, page: map.get(root)!, uid, as: me }) || id); return files.get(id)! }
  const re = <T>(x: T): T => {
    if (x == null) return x
    const t = JSON.stringify(x).replace(/"([0-9a-z]{10,20})"/g, (m, id) => (map.has(id) ? `"${map.get(id)}"` : m))
    return JSON.parse(moved ? t.replace(/\/f\/([0-9a-z]{16})(?=[/"?])/g, (_m, id) => '/f/' + file(id)) : t)
  }
  const now = Date.now()
  tx(() => {
    for (const p of src) {
      const d = dbs.get(p.id)
      if (!d) continue
      const props = re(d.props.filter((x) => !hide.get(p.id)!.has(x.id))).map((x: Prop) => {
        if (x.type === 'relation' && x.relation && !map.has(d.props.find((q) => q.id === x.id)!.relation!.db)) x = { ...x, relation: { ...x.relation, back: undefined } }
        if (x.button) x = { ...x, button: { ...x.button, actions: safe(x.button.actions) } }
        if (moved && x.access) { const { access: _a, ...rest } = x; x = rest }
        // The copy stands on its own, so everything in it can be changed.
        if (x.sync) { const { sync: _s, ...rest } = x; x = rest }
        return x
      })
      const st: DbSettings = re(d.settings)
      delete st.sync
      if (moved) delete st.rowAccess
      saveDb({ id: map.get(p.id)!, props, settings: st, next: d.next })
    }
    for (const p of src) {
      const top = p.id === root, d = p.parent ? dbs.get(p.parent) : undefined
      const n: PRec = { ...re(p), id: map.get(p.id)!, ws: to.ws, ct: now, et: now, cb: uid, eb: uid, trashed: null, tby: null, pub: null, verify: null, restricted: false, owner: uid }
      if (top && (n.opt.template || n.opt.shelf)) { const { template: _t, shelf: _s, ...opt } = n.opt; n.opt = opt }
      if (d && !top) {
        for (const k of hide.get(p.parent!) || []) delete n.props[k]
        // People who are not in the other workspace mean nothing there.
        if (to.ws !== from) for (const x of d.props) if (x.type === 'person' && Array.isArray(n.props[x.id])) n.props[x.id] = (n.props[x.id] as string[]).filter((u) => roleIn(u, to.ws))
      }
      if (top) { n.parent = to.parent || null; n.space = to.parent ? null : to.space || null; n.owner = to.owner === undefined ? uid : to.owner; n.tpl = !!to.tpl; if (to.title != null) n.title = to.title; if (d && n.parent !== p.parent) n.props = {}; n.pos = slot(sibs(n), { after: to.after }); if (to.props) n.props = { ...n.props, ...to.props } }
      savePage(n)
    }
    for (const v of vs) { const n = { ...re(v), id: map.get(v.id)!, by: uid }; if (o.as && n.cfg?.form) n.cfg = { ...n.cfg, form: { ...n.cfg.form, who: 'none', notify: undefined } }; saveView(n) }
    for (const p of src) putDoc(map.get(p.id)!, re(bodies.get(p.id)!), null)
  })
  return map.get(root)!
}
const dbsUnder = (root: string) => { const s = new Set([root]); for (const p of below(root)) if (p.kind === 'db') s.add(p.id); return s }

/** Page options a person sets. What the app notes there for itself is not among them. */
const ownOpt = (o: any) => { const { shelf: _s, template: _t, form: _f, src: _u, ...rest } = obj(o, 4000); return rest }

/* ---------- opening ---------- */
export const lite = (p: PRec) => ({ id: p.id, title: p.title, icon: p.icon, kind: p.kind, parent: p.parent, ...(isRow(p) ? { row: true } : {}), ...(p.trashed ? { trashed: p.trashed } : {}) })
/** Counts someone reading a published page. */
export const sawPage = (page: string, visitor: string) => { run('INSERT INTO visits(page,user,day,n,at) VALUES(?,?,?,1,?) ON CONFLICT(page,user,day) DO UPDATE SET n=n+1,at=excluded.at', page, WEB + visitor, new Date().toISOString().slice(0, 10), Date.now()) }
export function refsOf(ids: Iterable<string>, uid: string | null): Record<string, any> {
  const out: Record<string, any> = {}
  for (const id of ids) { const p = pages.get(id); if (!p || out[id]) continue; out[id] = can(levelFor(uid, id, { link: true }), 'view') ? lite(p) : { id, none: true } }
  return out
}
const safeWs = (w: any, admin: boolean, uid: string) => { const { smtp, sso, ai, ...s } = w.settings; return { id: w.id, name: w.name, icon: w.icon, settings: { ...s, aiOn: aiFor(uid, w.id), ...(admin ? { smtp: smtp ? { ...smtp, pass: smtp.pass ? '•' : '' } : null, sso: sso ? { ...sso, secret: sso.secret ? '•' : '' } : null, ai: { ...(ai || {}), key: ai?.key ? '•' : '', env: !!process.env.ANTHROPIC_API_KEY } } : {}) } } }
export { safeWs }
export function spaceOut(uid: string, s: any) { return { id: s.id, ws: s.ws, name: s.name, icon: s.icon, descr: s.descr, kind: s.kind, pos: s.pos, arch: s.arch, settings: s.settings, members: s.members, role: spaceRole(uid, s), level: spaceLevel(uid, s) } }
export function peopleOf(ws: string, uid: string) {
  const g = roleIn(uid, ws) === 'guest'
  return [...(roles.get(ws) || [])].map(([id, role]) => { const u = users.get(id); return u && { ...userOut(u), ...(g ? { email: '' } : {}), role, seen: u.seen } }).filter(Boolean)
}
export function sharedWith(uid: string, ws: string): PRec[] {
  const out: PRec[] = []
  for (const [pid, gs] of grants) {
    const p = pages.get(pid)
    if (!p || p.ws !== ws || p.trashed || (p.owner === uid && !p.parent)) continue
    if (!gs.some((g) => (g.kind === 'user' && g.sid === uid) || (g.kind === 'group' && groups.get(g.sid)?.users.includes(uid)))) continue
    if (!can(levelFor(uid, pid), 'view') || inTrash(pid)) continue
    if (p.parent && can(levelFor(uid, p.parent), 'view')) continue
    if (!p.parent && p.space && can(spaceLevel(uid, spaces.get(p.space)!), 'view')) continue
    out.push(p)
  }
  return out.sort((a, b) => b.et - a.et)
}
const TREE = (p: PRec) => p.kind !== 'sync'
export function recent(uid: string, ws: string, n = 20) {
  return all('SELECT page,at FROM recents WHERE user=? ORDER BY at DESC LIMIT 60', uid).map((r) => ({ p: pages.get(r.page), at: r.at })).filter((r) => r.p && r.p.ws === ws && !inTrash(r.p.id) && can(levelFor(uid, r.p.id, { link: true }), 'view')).slice(0, n).map((r) => ({ ...lite(r.p!), at: r.at, et: r.p!.et, cover: r.p!.cover, img: r.p!.img }))
}
export function favsOf(uid: string, ws: string): PageMeta[] {
  return all('SELECT page,pos FROM favs WHERE user=? ORDER BY pos', uid).map((f) => pages.get(f.page)).filter((p): p is PRec => !!p && p.ws === ws && !inTrash(p.id) && can(levelFor(uid, p.id, { link: true }), 'view')).map((p) => metaOut(p, uid))
}
export const dbOut = (id: string, uid: string | null, l: Level) => { const d = dbs.get(id)!; const { hide, fixed } = hiddenProps(uid, id, l); return { id, props: d.props.filter((p) => !hide.has(p.id)).map((p) => (p.type === 'rollup' ? { ...p, far: farOf(d, p) } : p.button && !can(l, 'edit') ? plainButton(p) : p)), settings: settingsOut(id), fixed: [...fixed] } }
/** The column a rollup reads on the other side, so its values can be drawn the way that column draws them. */
const farOf = (d: DbRec, p: Prop) => { const rel = d.props.find((q) => q.id === p.rollup?.rel); const t = rel?.relation ? dbs.get(rel.relation.db)?.props.find((q) => q.id === p.rollup?.prop) : null; return t ? { type: t.type, opts: t.opts, num: t.num, date: t.date, name: t.name } : undefined }

/** What other parts of the app add to the first answer a browser gets. */
export const bootMore: ((uid: string, ws: string) => Record<string, any>)[] = []
/** Home of a page: puts someone where they left off. */
def({
  boot: (c, a) => {
    const mine = wsOf(c.uid)
    const u = users.get(c.uid)!
    const ws = mine.includes(a.ws) ? a.ws : mine.includes(u.prefs.ws) ? u.prefs.ws : mine[0]
    if (!ws) return { me: { ...userOut(u), prefs: prefsOut(u) }, wss: [], ws: null }
    if (u.prefs.ws !== ws) { u.prefs.ws = ws; run('UPDATE users SET prefs=? WHERE id=?', JSON.stringify(u.prefs), u.id) }
    const w = wss.get(ws)!
    const role = roleIn(c.uid, ws)!
    const sp = [...spaces.values()].filter((s) => s.ws === ws && !s.arch && canSeeSpace(c.uid, s)).sort(byPos)
    const roots: Record<string, PageMeta[]> = {}
    for (const s of sp) if (spaceRole(c.uid, s)) roots['s:' + s.id] = kids('s:' + s.id).filter(TREE).filter((p) => can(levelFor(c.uid, p.id), 'view')).map((p) => metaOut(p, c.uid))
    roots.me = kids('w:' + ws).filter((p) => p.owner === c.uid && TREE(p)).map((p) => metaOut(p, c.uid))
    roots.shared = sharedWith(c.uid, ws).map((p) => metaOut(p, c.uid))
    return {
      me: { ...userOut(u), prefs: prefsOut(u), hasPass: !!u.pass },
      wss: mine.map((id) => ({ id, name: wss.get(id)!.name, icon: wss.get(id)!.icon, role: roleIn(c.uid, id), n: roles.get(id)!.size })),
      ws: { ...safeWs(w, isAdmin(c.uid, ws), c.uid), role, main: mainWs()?.id === ws },
      people: peopleOf(ws, c.uid), groups: role === 'guest' ? [] : [...groups.values()].filter((g) => g.ws === ws),
      spaces: sp.map((s) => spaceOut(c.uid, s)), roots, favs: favsOf(c.uid, ws), recents: recent(c.uid, ws), unread: unread(c.uid, ws),
      emojis: all('SELECT id,name,src FROM emojis WHERE ws=? ORDER BY name', ws), ...Object.assign({}, ...bootMore.map((f) => f(c.uid, ws))),
    }
  },
  'page.kids': (c, a) => {
    const id = str(a.id, 40)
    if (id.startsWith('s:')) { const s = spaces.get(id.slice(2)); if (!s || !canSeeSpace(c.uid, s)) throw new Deny('no_access'); return kids(id).filter(TREE).filter((p) => can(levelFor(c.uid, p.id), 'view')).map((p) => metaOut(p, c.uid)) }
    const p = need(c.uid, id, 'view', { link: true })
    if (p.kind === 'db') return []
    return kids(id).filter(TREE).filter((x) => can(levelFor(c.uid, x.id, { link: true }), 'view')).map((x) => metaOut(x, c.uid))
  },
  'page.meta': (c, a) => refsOf(arr(a.ids, 500), c.uid),
  'page.open': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'view', { link: true })
    const l = levelFor(c.uid, p.id, { link: true })
    const now = Date.now()
    if (c.visitor) sawPage(p.id, c.visitor)
    else if (c.uid && !a.peek && p.kind !== 'sync') {
      run('INSERT INTO recents(user,page,at) VALUES(?,?,?) ON CONFLICT(user,page) DO UPDATE SET at=excluded.at', c.uid, p.id, now)
      const day = new Date().toISOString().slice(0, 10)
      run('INSERT INTO visits(page,user,day,n,at) VALUES(?,?,?,1,?) ON CONFLICT(page,user,day) DO UPDATE SET n=n+1,at=excluded.at', p.id, c.uid, day, now)
      if (!roleIn(c.uid, p.ws)) audit(c, p.ws, 'page.view', p.id)
    }
    const up = chain(p.id).slice(1).filter((x) => can(levelFor(c.uid, x.id, { link: true }), 'view')).reverse()
    const root = chain(p.id).pop()!
    const out: any = {
      page: metaOut(p, c.uid, l), crumbs: up.map(lite), space: root.space, mine: !root.space && root.owner === c.uid, binned: inTrash(p.id),
      fav: !!get('SELECT 1 x FROM favs WHERE user=? AND page=?', c.uid, p.id), follow: get('SELECT lvl FROM follows WHERE user=? AND page=?', c.uid, p.id)?.lvl || null,
      loose: loose(p.id).filter((x) => !x.tpl && !isRow(x) && can(levelFor(c.uid, x.id, { link: true }), 'view')).map((x) => metaOut(x, c.uid)),
      refs: refsOf(all("SELECT DISTINCT dst FROM links WHERE src=? AND kind<>'user' AND kind<>'date'", p.id).map((x) => x.dst), c.uid),
      back: all("SELECT DISTINCT src FROM links WHERE dst=? AND kind IN('page','link')", p.id).filter((x) => { const s = pages.get(x.src); return s && !inTrash(s.id) && !s.tpl && can(levelFor(c.uid, s.id), 'view') }).length,
    }
    if (isRow(p)) {
      const dl = levelFor(c.uid, p.parent!, { link: true })
      const { hide } = hiddenProps(c.uid, p.parent!, dl === 'none' ? l : dl)
      out.row = rowOut(p, new Calc(envFor(p.ws, c.uid)), hide, l)
      out.db = dbOut(p.parent!, c.uid, dl === 'none' ? l : dl)
      Object.assign(out.refs, relRefs([p], p.parent!, c.uid))
    }
    return out
  },
  'page.create': (c, a) => {
    const kind = oneOf(a.kind, ['page', 'db'] as const, 'page')
    const to = target(c, a)
    if (to.parent && dbs.has(to.parent)) return bad('use_row_create')
    if (kind === 'db' && Array.isArray(a.props)) { const t = { id: 'new', props: a.props as Prop[] }; for (const x of t.props) vet(c.uid, t, x) }
    let p!: PRec
    tx(() => {
      p = makePage(c.uid, { ...to, kind, title: optStr(a.title) || '', icon: a.icon ? cleanIcon(a.icon) : null, cover: a.cover ? cleanCover(a.cover) : null, opt: a.opt ? ownOpt(a.opt) : undefined, blocks: a.blocks, before: a.before, after: a.after, top: a.top })
      if (kind === 'db') newDb(p, a)
    })
    if (to.parent && a.block !== false) addChildBlock(to.parent, p, c.uid)
    audit(c, p.ws, 'page.new', p.id, { title: p.title })
    touch(p.id)
    if (to.parent) touch(to.parent, false)
    return metaOut(p, c.uid)
  },
  'page.set': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'content')
    const only = Object.keys(a).filter((k) => k !== 'id' && a[k] !== undefined)
    const lvl = levelFor(c.uid, p.id)
    if (p.opt.lock && only.some((k) => k !== 'opt')) throw new Deny('locked')
    if (p.kind === 'db' && !can(lvl, 'edit') && only.some((k) => k !== 'title')) throw new Deny('need_edit')
    const old = p.title
    if (a.title !== undefined && titleFed(p)) throw new Deny('fixed_column')
    if (a.title !== undefined) p.title = str(a.title, 2000, 'title').replace(/[\r\n]+/g, ' ')
    if (a.icon !== undefined) p.icon = a.icon ? cleanIcon(a.icon) : null
    if (a.cover !== undefined) p.cover = a.cover ? cleanCover(a.cover) : null
    if (a.opt) p.opt = { ...p.opt, ...ownOpt(a.opt) }
    p.et = Date.now(); p.eb = c.uid
    savePage(p)
    if (p.title !== old) { indexTitle(p); if (isRow(p)) hooks.edited(p, { title: old }, c) }
    if (a.opt && 'lock' in a.opt) audit(c, p.ws, a.opt.lock ? 'page.lock' : 'page.unlock', p.id)
    touch(p.id, p.title !== old)
    return metaOut(p, c.uid)
  },
  'page.move': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'full')
    if (p.kind === 'sync') return bad('bad_value')
    if (fed(p)) throw new Deny('synced_rows')
    const to = target(c, a)
    if (to.parent && (to.parent === p.id || chain(to.parent).some((x) => x.id === p.id))) return bad('inside_itself')
    if (to.ws !== p.ws) return bad('other_ws')
    const from = p.parent
    const moved = listKey(p) !== listKey({ ...to } as any) || (!to.parent && !to.space && p.owner !== c.uid)
    const intoDb = !!to.parent && dbs.has(to.parent)
    tx(() => {
      p.parent = to.parent; p.space = to.space
      if (!to.parent && !to.space) p.owner = c.uid
      p.pos = slot(sibs(p), { before: a.before, after: a.after, top: a.top }, p.id)
      if (moved && !intoDb) { p.props = {}; p.num = null }
      if (intoDb && moved) { p.props = {}; const d = dbs.get(to.parent!)!; p.num = d.next++; saveDb(d) }
      savePage(p)
    })
    if (moved) {
      if (from && !dbs.has(from)) removeChildBlock(from, p.id, c.uid)
      if (to.parent && !intoDb) addChildBlock(to.parent, p, c.uid)
      audit(c, p.ws, 'page.move', p.id, { from, to: to.parent || to.space || 'private' })
    }
    touch(p.id); if (from) touch(from, false); if (to.parent) touch(to.parent, false)
    return metaOut(p, c.uid)
  },
  'page.dup': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'view')
    const same = !a.to
    const host = p.parent && !(isRow(p) && dbs.get(p.parent)?.settings.sync && !p.tpl) ? p.parent : null
    const here = same && !(p.parent && !host) && (host ? can(levelFor(c.uid, host), 'content') : p.space ? can(spaceLevel(c.uid, spaces.get(p.space)!), 'edit') : p.owner === c.uid)
    const to = same ? (here ? { ws: p.ws, parent: p.parent, space: p.space } : { ws: p.ws, parent: null, space: null }) : target(c, a.to)
    const w = wss.get(p.ws)!
    if (to.ws !== p.ws && w.settings.noCopyOut) throw new Deny('not_allowed')
    const id = copyTree(p.id, { ...to, after: here ? p.id : undefined, title: a.title ?? (same ? copyName(p.title, w.settings.lang) : p.title), tpl: p.tpl && here }, c.uid, { rows: a.rows })
    const n = pages.get(id)!
    if (isRow(n)) { const d = dbs.get(n.parent!)!; n.num = d.next++; saveDb(d); savePage(n) } else if (n.parent && a.block !== false) addChildBlock(n.parent, n, c.uid)
    audit(c, n.ws, 'page.dup', id, { from: p.id })
    touch(id)
    return metaOut(n, c.uid)
  },
  'page.trash': (c, a) => {
    const out: string[] = []
    for (const id of arr(a.ids || [a.id], 5000)) {
      const p = pages.get(id)
      if (!p || p.trashed) continue
      const l = levelFor(c.uid, id)
      if (!can(l, isRow(p) ? 'content' : 'edit')) throw new Deny('need_edit')
      if (fed(p)) throw new Deny('synced_rows')
      p.trashed = Date.now(); p.tby = c.uid
      savePage(p); indexTitle(p)
      if (p.parent && !dbs.has(p.parent)) removeChildBlock(p.parent, id, c.uid)
      audit(c, p.ws, 'page.trash', id, { title: p.title })
      touch(id); if (p.parent) touch(p.parent, false)
      out.push(id)
    }
    return { ids: out }
  },
  'page.restore': (c, a) => {
    const out: any[] = []
    for (const id of arr(a.ids || [a.id], 5000)) {
      const p = pages.get(id)
      if (!p?.trashed) continue
      if (!can(levelFor(c.uid, id), isRow(p) ? 'content' : 'edit')) throw new Deny('need_edit')
      p.trashed = null; p.tby = null
      if (p.parent && (!pages.has(p.parent) || inTrash(p.parent))) { p.parent = null; p.space = null; p.owner = c.uid }
      if (p.space && !spaces.has(p.space)) { p.space = null; p.owner = c.uid }
      savePage(p); indexTitle(p)
      if (p.parent && !dbs.has(p.parent)) addChildBlock(p.parent, p, c.uid)
      audit(c, p.ws, 'page.restore', id)
      touch(id); if (p.parent) touch(p.parent, false)
      out.push(metaOut(p, c.uid))
    }
    return out
  },
  'page.purge': (c, a) => {
    for (const id of arr(a.ids || [a.id], 5000)) {
      const p = pages.get(id)
      if (!p) continue
      if (!p.trashed) return bad('not_in_trash')
      if (!can(levelFor(c.uid, id), 'full')) throw new Deny('need_full')
      audit(c, p.ws, 'page.purge', id, { title: p.title })
      purge(id)
    }
    return { ok: true }
  },
  'trash.list': (c, a) => {
    const q = String(a.q || '').toLowerCase()
    const out: any[] = []
    for (const p of pages.values()) {
      if (!p.trashed || p.ws !== a.ws || p.tpl) continue
      if (q && !p.title.toLowerCase().includes(q)) continue
      if (a.by && p.tby !== a.by) continue
      if (a.in && !chain(p.id).slice(1).some((x) => x.id === a.in)) continue
      if (!can(levelFor(c.uid, p.id), 'content')) continue
      out.push({ ...lite(p), tby: p.tby, at: p.trashed, crumbs: chain(p.id).slice(1).reverse().map((x) => x.title) })
    }
    return out.sort((x, y) => y.at - x.at).slice(0, 300)
  },
  'page.fav': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'view', { link: true })
    if (a.on === false) run('DELETE FROM favs WHERE user=? AND page=?', c.uid, p.id); else {
      const list = all('SELECT page id,pos FROM favs WHERE user=? ORDER BY pos', c.uid)
      run('INSERT INTO favs(user,page,pos) VALUES(?,?,?) ON CONFLICT(user,page) DO UPDATE SET pos=excluded.pos', c.uid, p.id, slot(list, { before: a.before, after: a.after }, p.id))
    }
    return favsOf(c.uid, p.ws)
  },
  'page.follow': (c, a) => { const p = need(c.uid, str(a.id, 40), 'view'); const l = oneOf(a.lvl, ['all', 'replies', 'off'] as const); run('INSERT INTO follows(user,page,lvl) VALUES(?,?,?) ON CONFLICT(user,page) DO UPDATE SET lvl=excluded.lvl', c.uid, p.id, l); return { lvl: l } },
  'page.recents': (c, a) => { needRoleAny(c, a.ws); return recent(c.uid, a.ws, 30) },
  'page.verify': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'full')
    p.verify = a.on === false ? null : { by: c.uid, at: Date.now(), until: a.days ? Date.now() + a.days * 864e5 : null }
    savePage(p); audit(c, p.ws, a.on === false ? 'page.unverify' : 'page.verify', p.id); touch(p.id)
    return metaOut(p, c.uid)
  },
  'page.backlinks': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'view')
    return all("SELECT src,block,txt,kind FROM links WHERE dst=? AND kind IN('page','link') LIMIT 500", p.id).filter((l) => { const s = pages.get(l.src); return s && !s.tpl && !inTrash(l.src) && can(levelFor(c.uid, l.src), 'view') }).map((l) => { const s = pages.get(l.src)!; const h = s.kind === 'sync' && s.parent ? pages.get(s.parent)! : s; return { page: lite(h), block: l.block, txt: l.txt } })
  },
  'page.activity': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'view')
    return all("SELECT id,user,kind,data,ct,via FROM audit WHERE page=? AND kind NOT IN('page.view') AND ct<? ORDER BY ct DESC,id DESC LIMIT 60", p.id, a.before || 9e15).map((x) => ({ ...x, data: saidTo(c.uid, p.id, js(x.data)) })).filter((x) => x.kind !== 'row.set' || !x.data?.to || Object.keys(x.data.to).length)
  },
  'page.stats': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'view')
    const days = Math.min(366, a.days || 28)
    const from = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10)
    const rows = all('SELECT user,day,n,at FROM visits WHERE page=? AND day>=? ORDER BY day', p.id, from)
    const byDay: Record<string, { views: number; uniq: Set<string> }> = {}
    for (const r of rows) { const d = (byDay[r.day] ||= { views: 0, uniq: new Set() }); d.views += r.n; d.uniq.add(r.user) }
    const last = new Map<string, { at: number; n: number }>()
    for (const r of rows) { const x = last.get(r.user) || { at: 0, n: 0 }; last.set(r.user, { at: Math.max(x.at, r.at), n: x.n + r.n }) }
    return {
      days: Object.entries(byDay).map(([d, v]) => ({ d, views: v.views, uniq: v.uniq.size })), views: rows.reduce((s, r) => s + r.n, 0), uniq: last.size,
      who: [...last].filter(([u]) => users.has(u) && !users.get(u)!.prefs.hideViews).map(([u, v]) => ({ u, ...v })).sort((x, y) => y.at - x.at).slice(0, 100), web: rows.filter((r) => r.user.startsWith('web:')).reduce((s, r) => s + r.n, 0),
      edits: all('SELECT by user,count(*) n,max(ct) at FROM snaps WHERE page=? GROUP BY by', p.id),
    }
  },

  /* ---------- versions ---------- */
  // The newest one is the page as it stands.
  'page.history': (c, a) => { const p = need(c.uid, str(a.id, 40), 'content'); if (!p.empty || isRow(p)) keep(p, p.eb || p.cb); return all('SELECT id,ct,by,title,note FROM snaps WHERE page=? ORDER BY ct DESC,rowid DESC LIMIT 500', p.id) },
  'page.version': (c, a) => { const s = snapRead(str(a.id, 40)); if (!s) throw new Deny('not_found', 404); const p = need(c.uid, s.page, 'content'); return { id: s.id, ct: s.ct, by: s.by, ...s.data, doc: agreed(s.data.doc), ...(isRow(p) ? { props: seenOf(c.uid, p, s.data.props) } : {}) } },
  'page.revert': (c, a) => {
    const s = snapRead(str(a.id, 40))
    if (!s) throw new Deny('not_found', 404)
    const p = need(c.uid, s.page, 'edit')
    keep(p, p.eb || c.uid, 'before_restore')
    if (!titleFed(p)) p.title = s.data.title
    p.icon = s.data.icon; p.cover = s.data.cover
    // Columns this person may not see or change stay as they are.
    if (isRow(p)) { const now = p.props, { hide, fixed } = hiddenProps(c.uid, p.parent!, levelFor(c.uid, p.id)); p.props = { ...now, ...s.data.props }; for (const k of [...hide, ...fixed]) { if (now[k] === undefined) delete p.props[k]; else p.props[k] = now[k] } }
    savePage(p)
    // What was only suggested then does not come back with it.
    writeDoc(p.id, agreed(s.data.doc), c.uid)
    audit(c, p.ws, 'page.revert', p.id, { to: s.ct })
    touch(p.id)
    return { ok: true }
  },

  /* ---------- sharing ---------- */
  'share.get': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'view')
    const list: any[] = []
    const seen = new Set<string>()
    const up = chain(p.id)
    for (const x of up) {
      for (const g of grants.get(x.id) || []) { const k = g.kind + ':' + g.sid; if (seen.has(k)) continue; seen.add(k); list.push({ ...g, own: x.id === p.id, from: x.id === p.id ? null : lite(x) }) }
      if (x.restricted) break
    }
    const stop = up.find((x) => x.restricted)
    const root = up[up.length - 1]
    const s = !stop && root.space ? spaces.get(root.space) : null
    return {
      list, restricted: !!p.restricted, above: stop && stop.id !== p.id ? lite(stop) : null, owner: !stop && !root.space ? root.owner : null, space: s && canSeeSpace(c.uid, s) ? { ...spaceOut(c.uid, s) } : null, pub: metaOut(p, c.uid).pub || null, level: levelFor(c.uid, p.id),
      invites: can(levelFor(c.uid, p.id), 'full') ? all('SELECT email,level,ct FROM invites WHERE page=? AND used IS NULL AND (until IS NULL OR until>?)', p.id, Date.now()) : [], noPublic: !!wss.get(p.ws)?.settings.noPublic, noGuests: !!wss.get(p.ws)?.settings.noGuests,
      groups: [...groups.values()].filter((g) => g.ws === p.ws).map((g) => ({ id: g.id, name: g.name, icon: g.icon, n: g.users.length })),
    }
  },
  'share.set': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'full')
    const kind = oneOf(a.kind, ['user', 'group', 'space', 'ws', 'link'] as const)
    const sid = kind === 'ws' || kind === 'link' ? '*' : str(a.sid, 40)
    const level = oneOf<Level>(a.level, LEVELS)
    if (kind === 'link') { if (wss.get(p.ws)?.settings.noPublic && level !== 'none') throw new Deny('not_allowed'); if (!['none', 'view', 'comment', 'edit', 'content'].includes(level)) bad('bad_value') }
    if (kind === 'user' && !roleIn(sid, p.ws)) return bad('not_member')
    if (kind === 'group' && !groups.has(sid)) return bad('bad_value')
    const had = (grants.get(p.id) || []).some((g) => g.kind === kind && g.sid === sid)
    if (level === 'none' && (kind === 'link' || kind === 'ws')) dropGrant(p.id, kind, sid); else setGrant({ page: p.id, kind, sid, level, until: a.until || null }, c.uid)
    if (kind === 'user' && !had && sid !== c.uid && level !== 'none') notify(sid, { kind: 'share', page: p.id, by: c.uid, data: { level, msg: optStr(a.msg, 500) } })
    audit(c, p.ws, 'share.set', p.id, { kind, sid, level })
    touchTree(p.id)
    return methodsOf('share.get')(c, { id: p.id })
  },
  'share.drop': (c, a) => {
    const p = need(c.uid, str(a.id, 40), a.sid === c.uid ? 'view' : 'full')
    dropGrant(p.id, str(a.kind, 10), str(a.sid, 40))
    audit(c, p.ws, 'share.drop', p.id, { kind: a.kind, sid: a.sid })
    touchTree(p.id)
    return a.sid === c.uid && levelFor(c.uid, p.id) === 'none' ? { gone: true } : methodsOf('share.get')(c, { id: p.id })
  },
  /** Stops a page from taking its access from the page above, starting from the people who have it now. */
  'share.restrict': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'full')
    if (a.on === false) p.restricted = false; else {
      const cur = methodsOf('share.get')(c, { id: p.id })
      if (a.keep !== false) for (const g of cur.list) if (!g.own) setGrant({ page: p.id, kind: g.kind, sid: g.sid, level: g.level, until: g.until }, c.uid)
      if (a.keep !== false && cur.space) setGrant({ page: p.id, kind: 'space', sid: cur.space.id, level: cur.space.settings.member || 'full', until: null }, c.uid)
      p.restricted = true
      if (levelFor(c.uid, p.id) !== 'full') setGrant({ page: p.id, kind: 'user', sid: c.uid, level: 'full', until: null }, c.uid)
    }
    savePage(p)
    audit(c, p.ws, 'share.restrict', p.id, { on: p.restricted })
    touchTree(p.id)
    return methodsOf('share.get')(c, { id: p.id })
  },
  'share.invite': async (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'full')
    const level = oneOf<Level>(a.level, LEVELS, 'view')
    const out: any[] = []
    limit('inv:' + c.uid, 200, 3600000)
    for (const e of arr(a.emails, 50).map((x) => email(x))) {
      const u = byEmail(e)
      if (u && roleIn(u.id, p.ws)) { setGrant({ page: p.id, kind: 'user', sid: u.id, level, until: a.until || null }, c.uid); if (u.id !== c.uid) notify(u.id, { kind: 'share', page: p.id, by: c.uid, data: { level, msg: optStr(a.msg, 500) } }); out.push({ email: e, ok: true }); continue }
      if (wss.get(p.ws)?.settings.noGuests && !isAdmin(c.uid, p.ws)) throw new Deny('no_guests')
      const t = secret(18)
      run('INSERT INTO invites(id,ws,email,role,page,level,by,ct,until) VALUES(?,?,?,?,?,?,?,?,?)', sha(t), p.ws, e, 'guest', p.id, level, c.uid, Date.now(), Date.now() + 30 * 864e5)
      const link = `${c.origin}/join/${t}`
      const sent = await sendMail(p.ws, e, `${users.get(c.uid)!.name} · ${p.title || 'DigiTell Docs'}`, `${optStr(a.msg, 500) || ''}\n\n${link}`).catch(() => false)
      out.push({ email: e, link, sent })
    }
    audit(c, p.ws, 'share.invite', p.id, { n: out.length, level })
    touchTree(p.id)
    return { sent: out, share: methodsOf('share.get')(c, { id: p.id }) }
  },
  'share.ask': (c, a) => {
    const p = pages.get(str(a.id, 40))
    if (!p) throw new Deny('not_found', 404)
    limit('ask:' + c.uid, 20, 3600000)
    const to = new Set<string>()
    for (const [u] of roles.get(p.ws) || []) if (levelFor(u, p.id) === 'full') to.add(u)
    const pick = p.cb && to.has(p.cb) ? [p.cb] : [...to].slice(0, 5)
    for (const u of pick) notify(u, { kind: 'ask', page: p.id, by: c.uid, data: { msg: optStr(a.msg, 500) } })
    return { ok: true }
  },
  'page.publish': async (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'full')
    if (wss.get(p.ws)?.settings.noPublic && a.on !== false) throw new Deny('not_allowed')
    if (a.on === false) p.pub = { ...(p.pub || {}), on: false } as any; else {
      const s = obj(a.pub || {}, 4000)
      const slug = String(s.slug ?? p.pub?.slug ?? '').toLowerCase().trim().replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || p.id
      for (const x of pages.values()) if (x.id !== p.id && x.pub?.slug === slug) return bad('slug_taken')
      const pass = s.pass === '•' ? p.pub?.pass : s.pass ? await hashPass(String(s.pass)) : undefined
      const host = String(s.host || '').toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '').trim()
      if (host && (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(host) || c.origin.includes('//' + host))) return bad('bad_host')
      if (host) for (const x of pages.values()) if (x.id !== p.id && x.pub?.host === host) return bad('host_taken')
      const old = [...new Set([...(p.pub?.old || []), ...(p.pub?.slug && p.pub.slug !== slug ? [p.pub.slug] : [])])].filter((x) => x !== slug).slice(-8)
      p.pub = { on: true, slug, dup: !!s.dup, index: !!s.index, until: s.until || null, theme: oneOf(s.theme, ['auto', 'light', 'dark'] as const, 'auto'), look: s.look === 'classic' ? 'classic' : undefined, acc: accentOf(s.acc) === 'auto' ? undefined : accentOf(s.acc), nav: !!s.nav, search: s.search !== false, crumbs: s.crumbs !== false, desc: String(s.desc || '').slice(0, 400), ga: /^G-[A-Z0-9]{4,20}$/.test(s.ga || '') ? s.ga : undefined, host: host || undefined, old: old.length ? old : undefined, ...(pass ? { pass } : {}) }
    }
    savePage(p); audit(c, p.ws, p.pub!.on ? 'page.publish' : 'page.unpublish', p.id, { slug: p.pub!.slug }); touch(p.id)
    return metaOut(p, c.uid)
  },
  'site.list': (c, a) => { needRole(c.uid, a.ws); return [...pages.values()].filter((p) => p.ws === a.ws && p.pub?.on && !inTrash(p.id) && can(levelFor(c.uid, p.id), 'view')).map((p) => ({ ...lite(p), pub: { ...p.pub, pass: p.pub!.pass ? '•' : undefined }, views: get("SELECT sum(n) n FROM visits WHERE page=? AND user LIKE 'web:%'", p.id)?.n || 0 })) },
})

import { methods } from './rpc.ts'
const methodsOf = (k: string) => methods[k]
const needRoleAny = (c: Ctx, ws: string) => { if (!roleIn(c.uid, ws)) throw new Deny('no_access') }

export function relRefs(rows: PRec[], db: string, uid: string | null) {
  const d = dbs.get(db)!
  const rel = d.props.filter((x) => x.type === 'relation')
  const ids = new Set<string>()
  for (const r of rows) for (const x of rel) if (Array.isArray(r.props[x.id])) for (const i of r.props[x.id] as string[]) ids.add(i)
  return refsOf(ids, uid)
}
export function purge(id: string) {
  const list = [id, ...below(id).map((x) => x.id)].reverse()
  tx(() => { for (const x of list) { run('DELETE FROM autos WHERE db=?', x); run('DELETE FROM feed_rows WHERE page=? OR feed IN (SELECT id FROM feeds WHERE db=?)', x, x); run('DELETE FROM feeds WHERE db=?', x); dropPage(x) } })
  for (const x of list) touch(x, false)
}
/** Everyone's view of what is under a page can change when its sharing changes. */
export function touchTree(id: string) { touch(id, false); let n = 0; for (const x of below(id)) if (!isRow(x) && n++ < 500) touch(x.id, false) }

/** Where a new or moved page goes, after checking the person may put it there. */
export function target(c: Ctx, a: any): { ws: string; parent: string | null; space: string | null } {
  if (a.parent) { const h = need(c.uid, str(a.parent, 40), 'content'); if (inTrash(h.id)) return bad('in_trash'); if (dbs.get(h.id)?.settings.sync) throw new Deny('synced_rows'); return { ws: h.ws, parent: h.id, space: null } }
  if (a.space) { const s = spaces.get(str(a.space, 40)); if (!s || !can(spaceLevel(c.uid, s), 'content')) throw new Deny('no_access'); if (s.settings.ownersEdit && spaceRole(c.uid, s) !== 'owner') throw new Deny('need_full'); return { ws: s.ws, parent: null, space: s.id } }
  const ws = str(a.ws, 40)
  needRoleAny(c, ws)
  if (roleIn(c.uid, ws) === 'guest') throw new Deny('need_member')
  return { ws, parent: null, space: null }
}
/** A row whose life is decided where it comes from. One that has left the source belongs to the people here again. */
export const fed = (p: PRec) => isRow(p) && !p.tpl && !!dbs.get(p.parent!)?.settings.sync && !!get('SELECT 1 x FROM feed_rows WHERE page=? AND gone IS NULL', p.id)
/** The name of the row is written by the source. */
export const titleFed = (p: PRec) => isRow(p) && !p.tpl && !!dbs.get(p.parent!)?.props.some((x) => x.type === 'title' && x.sync)
const copyName = (t: string, lang = 'ar') => { const m = /^(.*) \((\d+)\)$/.exec(t); return m ? `${m[1]} (${+m[2] + 1})` : t ? `${t} (1)` : t }
export const cleanIcon = (i: any) => (i?.t === 'emoji' ? { t: 'emoji', v: String(i.v).slice(0, 32) } : i?.t === 'icon' ? { t: 'icon', v: String(i.v).replace(/[^\w-]/g, '').slice(0, 60), c: i.c } : i?.t === 'img' && /^(\/|https?:)/.test(i.v) ? { t: 'img', v: String(i.v).slice(0, 2000) } : null) as any
export const cleanCover = (i: any) => (i?.t === 'grad' ? { t: 'grad', v: String(i.v).replace(/[^\w-]/g, '').slice(0, 40) } : i?.t === 'img' && /^(\/|https?:)/.test(i.v) ? { t: 'img', v: String(i.v).slice(0, 2000), ...(i.y != null ? { y: Math.max(0, Math.min(100, +i.y)) } : {}) } : null) as any

/** Filled by data.ts and auto.ts, which build on this file. */
export const hooks = { edited: (_p: PRec, _old: Record<string, any>, _c: Ctx) => {}, added: (_p: PRec, _c: Ctx) => {} }
let newDb: (p: PRec, a: any) => void = () => {}
export const onNewDb = (f: typeof newDb) => { newDb = f }
export const blankDoc = emptyDoc
export const metaOutOf = metaOut
