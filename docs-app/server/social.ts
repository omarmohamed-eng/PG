// Comments, the inbox, search, people, teamspaces and workspace settings.
import type { Level } from '../shared/types.ts'
import { LEVELS } from '../shared/types.ts'
import { fold } from '../shared/engine.ts'
import { schema } from '../shared/schema.ts'
import { all, get, js, newId, run, tx } from './db.ts'
import { can, canSeeSpace, Deny, isAdmin, levelFor, need, needRole, roleIn, spaceRole } from './access.ts'
import { chain, dbs, dropGroup, groups, inTrash, isRow, kids, pages, roles, saveGroup, saveSpace, saveWs, setRole, spaces, users, wss, type Role, type Space } from './store.ts'
import { lite, peopleOf, safeWs, slot, spaceOut } from './pages.ts'
import { cleanAi } from './ai/client.ts'
import { arr, audit, bad, def, email, limit, obj, oneOf, optStr, secret, sha, str } from './rpc.ts'
import { conns, endSignIns, send, toUser, toWs } from './rt.ts'
import { editDoc } from './docs.ts'
import { hears, noteOut, notify, unread } from './notify.ts'
import { byEmail, join, mainWs, newWs, wsOf } from './auth.ts'
import { sendMail } from './mail.ts'
import { saidTo } from './keep.ts'

/* ---------- comments ---------- */
const threadOut = (t: any) => ({ ...t, comments: all('SELECT * FROM comments WHERE thread=? ORDER BY ct', t.id).map((m) => ({ ...m, body: js(m.body, []), files: js(m.files, []), reacts: js(m.reacts, {}) })) })
const tell = (page: string, thread: string) => { const t = get('SELECT * FROM threads WHERE id=?', thread); for (const c of conns) if (c.docs.has(page) && can(levelFor(c.uid, page, { link: true }), 'view')) send(c, { t: 'thread', page, id: thread, th: t ? threadOut(t) : null }) }
/** A comment is a list of parts: plain text, and people or pages mentioned in it. */
const bodyOf = (b: any): any[] => arr(b, 400).map((x) => (typeof x === 'string' ? x.slice(0, 5000) : x?.u ? { u: String(x.u).slice(0, 40), n: String(x.n || '').slice(0, 100) } : x?.p ? { p: String(x.p).slice(0, 40), n: String(x.n || '').slice(0, 200) } : x?.d ? { d: String(x.d).slice(0, 20) } : '')).filter((x) => x !== '')
export const bodyText = (b: any[]) => b.map((x) => (typeof x === 'string' ? x : x.u ? '@' + x.n : x.p ? x.n : x.d || '')).join('')
/** Called when somebody has said something on a page. */
export const onSaid: ((page: string, thread: string, by: string, body: any[]) => void)[] = []
function ping(page: string, thread: string, by: string, body: any[], isNew: boolean) {
  const p = pages.get(page)!
  const text = bodyText(body).slice(0, 300)
  const told = new Set([by])
  for (const x of body) if (x.u && !told.has(x.u) && hears(x.u, page)) { told.add(x.u); notify(x.u, { kind: 'mention', page, by, data: { thread, text } }) }
  for (const r of all('SELECT DISTINCT by FROM comments WHERE thread=?', thread)) if (r.by && !told.has(r.by) && hears(r.by, page)) { told.add(r.by); notify(r.by, { kind: 'reply', page, by, data: { thread, text } }) }
  const near = new Set<string>()
  if (isNew) { if (p.cb) near.add(p.cb); if (isRow(p)) for (const x of dbs.get(p.parent!)!.props) if (x.type === 'person') for (const u of (p.props[x.id] as string[]) || []) near.add(u) }
  for (const f of all("SELECT user FROM follows WHERE page=? AND lvl='all'", page)) near.add(f.user)
  for (const u of near) if (!told.has(u) && can(levelFor(u, page), 'view')) { told.add(u); notify(u, { kind: 'comment', page, by, data: { thread, text } }) }
  for (const f of onSaid) f(page, thread, by, body)
}
function openThread(page: string, by: string, body: any[], o: { block?: string | null; quote?: string | null; prop?: string | null; files?: any[] } = {}): string {
  const id = newId(), now = Date.now()
  tx(() => {
    run('INSERT INTO threads(id,page,block,quote,prop,by,ct) VALUES(?,?,?,?,?,?,?)', id, page, o.block || null, o.quote || null, o.prop || null, by, now)
    run('INSERT INTO comments(id,thread,by,ct,body,files) VALUES(?,?,?,?,?,?)', newId(), id, by, now, JSON.stringify(body), JSON.stringify((o.files || []).slice(0, 20)))
  })
  return id
}
/** An agent's answer to somebody who asked it on a page: under their comment, or in a thread of its own. It has the right to answer where it was asked. */
export function reply(page: string, by: string, body: any[], o: { thread?: string | null; block?: string | null; quote?: string | null }) {
  let id = o.thread && get('SELECT id FROM threads WHERE id=? AND page=?', o.thread, page)?.id
  const isNew = !id
  if (id) { run('INSERT INTO comments(id,thread,by,ct,body,files) VALUES(?,?,?,?,?,?)', newId(), id, by, Date.now(), JSON.stringify(bodyOf(body)), '[]'); run('UPDATE threads SET done=NULL,dby=NULL WHERE id=?', id) } else id = openThread(page, by, bodyOf(body), o)
  ping(page, id, by, bodyOf(body), isNew)
  tell(page, id)
}
def({
  'thread.list': (c, a) => { const p = need(c.uid, str(a.page, 40), 'view', { link: true }); return all('SELECT * FROM threads WHERE page=? ORDER BY ct', p.id).map(threadOut) },
  'thread.add': (c, a) => {
    const p = need(c.uid, str(a.page, 40), 'comment', { link: true })
    const body = bodyOf(a.body)
    if (!body.length && !a.files?.length) return bad('empty')
    limit('cm:' + c.uid, 200, 600000)
    const id = openThread(p.id, c.uid, body, { block: optStr(a.block, 40), quote: optStr(a.quote, 1000), prop: optStr(a.prop, 40), files: a.files })
    // Marks the words the comment is about, on the server, so people who may only comment can do it too.
    if (a.block && a.from != null && a.to > a.from) editDoc(p.id, c.uid, (tr) => {
      let at = -1, len = 0
      tr.doc.descendants((n, pos) => { if (at < 0 && n.attrs.id === a.block) { const l = n.type.name === 'blk' ? n.firstChild : null; if (l) { at = pos + 2; len = l.content.size } } return at < 0 })
      if (at >= 0 && a.to <= len) tr.addMark(at + +a.from, at + +a.to, schema.marks.cm.create({ id }))
    })
    ping(p.id, id, c.uid, body, true)
    tell(p.id, id)
    return threadOut(get('SELECT * FROM threads WHERE id=?', id))
  },
  'thread.done': (c, a) => {
    const t = get('SELECT * FROM threads WHERE id=?', str(a.id, 40)) || bad('not_found')
    need(c.uid, t.page, 'comment', { link: true })
    run('UPDATE threads SET done=?,dby=? WHERE id=?', a.on === false ? null : Date.now(), a.on === false ? null : c.uid, t.id)
    tell(t.page, t.id)
    return threadOut(get('SELECT * FROM threads WHERE id=?', t.id))
  },
  'thread.drop': (c, a) => {
    const t = get('SELECT * FROM threads WHERE id=?', str(a.id, 40)) || bad('not_found')
    if (t.by !== c.uid) need(c.uid, t.page, 'full')
    tx(() => { run('DELETE FROM comments WHERE thread=?', t.id); run('DELETE FROM threads WHERE id=?', t.id) })
    unmark(t.page, t.id, c.uid)
    tell(t.page, t.id)
    return { ok: true }
  },
  'comment.add': (c, a) => {
    const t = get('SELECT * FROM threads WHERE id=?', str(a.thread, 40)) || bad('not_found')
    need(c.uid, t.page, 'comment', { link: true })
    const body = bodyOf(a.body)
    if (!body.length && !a.files?.length) return bad('empty')
    limit('cm:' + c.uid, 200, 600000)
    run('INSERT INTO comments(id,thread,by,ct,body,files) VALUES(?,?,?,?,?,?)', newId(), t.id, c.uid, Date.now(), JSON.stringify(body), JSON.stringify((a.files || []).slice(0, 20)))
    if (t.done) run('UPDATE threads SET done=NULL,dby=NULL WHERE id=?', t.id)
    ping(t.page, t.id, c.uid, body, false)
    tell(t.page, t.id)
    return threadOut(get('SELECT * FROM threads WHERE id=?', t.id))
  },
  'comment.set': (c, a) => {
    const m = get('SELECT m.*,t.page FROM comments m JOIN threads t ON t.id=m.thread WHERE m.id=?', str(a.id, 40)) || bad('not_found')
    need(c.uid, m.page, 'comment', { link: true })
    if (a.react) { const r = js(m.reacts, {}); const e = String(a.react).slice(0, 40); const l: string[] = r[e] || []; r[e] = l.includes(c.uid) ? l.filter((x) => x !== c.uid) : [...l, c.uid]; if (!r[e].length) delete r[e]; run('UPDATE comments SET reacts=? WHERE id=?', JSON.stringify(r), m.id) } else { if (m.by !== c.uid) throw new Deny('not_yours'); run('UPDATE comments SET body=?,et=? WHERE id=?', JSON.stringify(bodyOf(a.body)), Date.now(), m.id) }
    tell(m.page, m.thread)
    return threadOut(get('SELECT * FROM threads WHERE id=?', m.thread))
  },
  'comment.drop': (c, a) => {
    const m = get('SELECT m.*,t.page FROM comments m JOIN threads t ON t.id=m.thread WHERE m.id=?', str(a.id, 40)) || bad('not_found')
    if (m.by !== c.uid) need(c.uid, m.page, 'full')
    run('DELETE FROM comments WHERE id=?', m.id)
    if (!get('SELECT 1 x FROM comments WHERE thread=?', m.thread)) { run('DELETE FROM threads WHERE id=?', m.thread); unmark(m.page, m.thread, c.uid) }
    tell(m.page, m.thread)
    return { ok: true }
  },

  /* ---------- inbox ---------- */
  'notif.list': (c, a) => {
    const f = a.f === 'arch' ? 'arch IS NOT NULL' : a.f === 'unread' ? 'arch IS NULL AND read IS NULL' : 'arch IS NULL'
    return { list: all(`SELECT * FROM notifs WHERE user=? AND (ws=? OR ws IS NULL) AND ${f} AND ct<? ORDER BY ct DESC LIMIT 60`, c.uid, a.ws, a.before || 9e15).filter((n) => !n.page || pages.has(n.page)).map(noteOut), unread: unread(c.uid, a.ws) }
  },
  'notif.set': (c, a) => {
    const now = Date.now()
    if (a.all) run(a.arch ? 'UPDATE notifs SET arch=?,read=coalesce(read,arch,1) WHERE user=? AND ws=? AND arch IS NULL' : 'UPDATE notifs SET read=? WHERE user=? AND ws=? AND read IS NULL', now, c.uid, a.ws)
    else for (const id of arr(a.ids, 500)) { if ('read' in a) run('UPDATE notifs SET read=? WHERE id=? AND user=?', a.read ? now : null, id, c.uid); if ('arch' in a) run('UPDATE notifs SET arch=?,read=coalesce(read,?) WHERE id=? AND user=?', a.arch ? now : null, now, id, c.uid) }
    const n = unread(c.uid, a.ws)
    toUser(c.uid, { t: 'unread', n, ws: a.ws })
    return { unread: n }
  },

  /* ---------- search ---------- */
  search: (c, a) => ({ list: search(c.uid, str(a.ws, 40), String(a.q || '').slice(0, 300), a) }),

  /* ---------- people and groups ---------- */
  'member.invite': async (c, a) => {
    const ws = str(a.ws, 40)
    const w = wss.get(ws)!
    needRole(c.uid, ws, w?.settings.membersInvite === false ? 'admin' : 'member')
    const role = oneOf(a.role, ['admin', 'member', 'guest'] as const, 'member')
    if (role === 'admin') needRole(c.uid, ws, 'admin')
    limit('inv:' + c.uid, 200, 3600000)
    const out: any[] = []
    const mk = (e: string | null) => { const t = secret(18); run('INSERT INTO invites(id,ws,email,role,by,ct,until) VALUES(?,?,?,?,?,?,?)', sha(t), ws, e, role, c.uid, Date.now(), Date.now() + (e ? 30 : 7) * 864e5); return `${c.origin}/join/${t}` }
    if (a.link) { audit(c, ws, 'invite.link', null, { role }); return { link: mk(null) } }
    for (const e of arr(a.emails, 100).map((x) => email(x))) {
      const u = byEmail(e)
      if (u && roleIn(u.id, ws)) { out.push({ email: e, already: true }); continue }
      if (u) { join(ws, u.id, role); notify(u.id, { kind: 'joined', ws, by: c.uid, data: { ws: w.name } }); out.push({ email: e, ok: true }); continue }
      const link = mk(e)
      const sent = await sendMail(ws, e, `${users.get(c.uid)!.name} · ${w.name}`, link).catch(() => false)
      out.push({ email: e, link, sent })
    }
    audit(c, ws, 'member.invite', null, { n: out.length, role })
    toWs(ws, { t: 'team' })
    return { sent: out }
  },
  'member.list': (c, a) => { needRole(c.uid, a.ws); return { people: peopleOf(a.ws, c.uid), invites: isAdmin(c.uid, a.ws) ? all('SELECT substr(id,1,16) id,email,role,ct,until,page FROM invites WHERE ws=? AND used IS NULL AND until>? ORDER BY ct DESC', a.ws, Date.now()).map((i) => ({ ...i, page: i.page && pages.get(i.page) ? lite(pages.get(i.page)!) : null })) : [] } },
  'member.uninvite': (c, a) => { needRole(c.uid, a.ws, 'admin'); run('DELETE FROM invites WHERE ws=? AND substr(id,1,16)=?', a.ws, str(a.id, 40)); return { ok: true } },
  'member.role': (c, a) => {
    const me = needRole(c.uid, a.ws, 'admin')
    const uid = str(a.id, 40), was = roleIn(uid, a.ws)
    const role = a.role ? oneOf<Role>(a.role, ['owner', 'admin', 'member', 'guest']) : null
    if (!was) return bad('not_member')
    if ((was === 'owner' || role === 'owner') && me !== 'owner') throw new Deny('need_owner')
    if (was === 'owner' && role !== 'owner' && [...roles.get(a.ws)!.values()].filter((r) => r === 'owner').length < 2) return bad('last_owner')
    setRole(a.ws, uid, role)
    if (!role) { for (const s of spaces.values()) if (s.ws === a.ws && s.members.some((m) => m.k === 'user' && m.id === uid)) { s.members = s.members.filter((m) => !(m.k === 'user' && m.id === uid)); saveSpace(s) } for (const g of groups.values()) if (g.ws === a.ws && g.users.includes(uid)) { g.users = g.users.filter((x) => x !== uid); saveGroup(g) } run('DELETE FROM sessions WHERE user=? AND NOT EXISTS(SELECT 1 FROM members WHERE user=?)', uid, uid); endSignIns(); run('DELETE FROM tokens WHERE user=? AND ws=?', uid, a.ws) }
    audit(c, a.ws, role ? 'member.role' : 'member.remove', null, { user: uid, role, was })
    toWs(a.ws, { t: 'team' }); toUser(uid, { t: 'team' })
    return { people: peopleOf(a.ws, c.uid) }
  },
  'group.set': (c, a) => {
    needRole(c.uid, a.ws, 'admin')
    const g = a.id ? groups.get(a.id) || bad('not_found') : { id: newId(12), ws: a.ws, name: '', icon: null, users: [] as string[] }
    if (g.ws !== a.ws) return bad('not_found')
    if (a.name != null) g.name = str(a.name, 100).trim()
    if (a.icon !== undefined) g.icon = a.icon
    if (a.users) g.users = arr(a.users, 5000).filter((u) => roleIn(u, a.ws))
    if (!g.name) return bad('need_name')
    saveGroup(g); audit(c, a.ws, 'group.set', null, { name: g.name, n: g.users.length }); toWs(a.ws, { t: 'team' })
    return g
  },
  'group.drop': (c, a) => { needRole(c.uid, a.ws, 'admin'); const g = groups.get(a.id); if (g?.ws !== a.ws) return bad('not_found'); dropGroup(a.id); run("DELETE FROM grants WHERE kind='group' AND sid=?", a.id); for (const s of spaces.values()) if (s.members.some((m) => m.k === 'group' && m.id === a.id)) { s.members = s.members.filter((m) => m.id !== a.id); saveSpace(s) } audit(c, a.ws, 'group.drop', null, { name: g!.name }); toWs(a.ws, { t: 'team' }); return { ok: true } },

  /* ---------- teamspaces ---------- */
  'space.list': (c, a) => { needRole(c.uid, a.ws); return [...spaces.values()].filter((s) => s.ws === a.ws && (canSeeSpace(c.uid, s) || isAdmin(c.uid, a.ws))).map((s) => ({ ...spaceOut(c.uid, s), pages: kids('s:' + s.id).length })) },
  'space.set': (c, a) => {
    const ws = str(a.ws, 40)
    needRole(c.uid, ws)
    let s: Space
    if (a.id) {
      s = spaces.get(a.id) || bad('not_found')
      if (spaceRole(c.uid, s) !== 'owner' && !isAdmin(c.uid, ws)) throw new Deny('need_full')
    } else {
      s = { id: newId(12), ws, name: '', icon: null, descr: '', kind: 'open', pos: slot([...spaces.values()].filter((x) => x.ws === ws)), arch: null, ct: Date.now(), settings: { member: 'full', ws: 'edit' }, members: [{ k: 'user', id: c.uid, role: 'owner' }] }
    }
    if (s.ws !== ws) return bad('not_found')
    if (a.name != null) s.name = str(a.name, 100).trim() || s.name
    if (!s.name) return bad('need_name')
    if (a.icon !== undefined) s.icon = a.icon
    if (a.descr != null) s.descr = str(a.descr, 500)
    if (a.kind) s.kind = oneOf(a.kind, ['open', 'closed', 'private'] as const)
    if (a.settings) { const x = obj(a.settings, 2000); for (const k of ['member', 'ws', 'owner'] as const) if (x[k] && !LEVELS.includes(x[k] as Level)) bad('bad_value'); if ('def' in x) needRole(c.uid, ws, 'admin'); s.settings = { ...s.settings, ...x } }
    if (a.members) { s.members = arr(a.members, 2000).filter((m) => (m.k === 'user' ? roleIn(m.id, ws) && roleIn(m.id, ws) !== 'guest' : groups.get(m.id)?.ws === ws)).map((m) => ({ k: m.k === 'group' ? 'group' : 'user', id: m.id, role: m.role === 'owner' ? 'owner' : 'member' })); if (!s.members.some((m) => m.role === 'owner')) { if (a.id) return bad('last_owner'); s.members = [{ k: 'user', id: c.uid, role: 'owner' }, ...s.members.filter((m) => m.id !== c.uid)] } }
    if ('arch' in a) s.arch = a.arch ? Date.now() : null
    if (a.before || a.after) s.pos = slot([...spaces.values()].filter((x) => x.ws === ws).sort((x, y) => (x.pos < y.pos ? -1 : 1)), a, s.id)
    saveSpace(s)
    audit(c, ws, a.id ? 'space.set' : 'space.new', null, { name: s.name }); toWs(ws, { t: 'team' })
    return spaceOut(c.uid, s)
  },
  'space.join': (c, a) => {
    const s = spaces.get(str(a.id, 40)) || bad('not_found')
    needRole(c.uid, s.ws)
    if (a.on === false) { s.members = s.members.filter((m) => !(m.k === 'user' && m.id === c.uid)); if (!s.members.some((m) => m.role === 'owner')) return bad('last_owner') } else {
      if (s.kind !== 'open' && !isAdmin(c.uid, s.ws)) throw new Deny('no_access')
      if (!s.members.some((m) => m.k === 'user' && m.id === c.uid)) s.members.push({ k: 'user', id: c.uid, role: 'member' })
    }
    saveSpace(s); toWs(s.ws, { t: 'team' })
    return spaceOut(c.uid, s)
  },

  /* ---------- workspace ---------- */
  'ws.new': (c, a) => { if (!wsOf(c.uid).some((w) => roleIn(c.uid, w) !== 'guest')) throw new Deny('need_member'); limit('ws:' + c.uid, 10, 864e5); const w = newWs(str(a.name, 80, 'name').trim() || bad('need_name'), c.uid, { lang: users.get(c.uid)!.prefs.lang }); if (a.icon) { w.icon = a.icon; saveWs(w) } return { id: w.id } },
  'ws.set': (c, a) => {
    needRole(c.uid, a.id, a.settings?.sso || a.settings?.domains || a.settings?.autoJoin !== undefined ? 'owner' : 'admin')
    if (a.settings?.sso && a.id !== mainWs()?.id) throw new Deny('main_only')
    const w = wss.get(a.id)!
    if (a.name != null) w.name = str(a.name, 80).trim() || w.name
    if (a.icon !== undefined) w.icon = a.icon
    if (a.settings) {
      const x = obj(a.settings, 20000)
      for (const [k, f] of [['smtp', 'pass'], ['sso', 'secret'], ['ai', 'key']] as const) if (x[k]?.[f] === '•') x[k][f] = (w.settings as any)[k]?.[f]
      if (x.ai) x.ai = cleanAi(w.settings.ai, x.ai)
      w.settings = { ...w.settings, ...x }
      for (const k of Object.keys(w.settings) as any[]) if ((w.settings as any)[k] === null) delete (w.settings as any)[k]
    }
    saveWs(w); audit(c, w.id, 'ws.set', null, Object.keys(a.settings || { name: 1 })); toWs(w.id, { t: 'team' })
    return safeWs(w, true, c.uid)
  },
  'ws.leave': (c, a) => { const r = roleIn(c.uid, a.ws); if (!r) return bad('not_member'); if (r === 'owner' && [...roles.get(a.ws)!.values()].filter((x) => x === 'owner').length < 2) return bad('last_owner'); setRole(a.ws, c.uid, null); audit(c, a.ws, 'member.leave'); return { left: wsOf(c.uid) } },
  'ws.stats': (c, a) => {
    needRole(c.uid, a.ws, 'admin')
    const from = Date.now() - (a.days || 28) * 864e5
    const day = new Date(from).toISOString().slice(0, 10)
    const mine = [...pages.values()].filter((p) => p.ws === a.ws && !p.trashed && !p.tpl && p.kind !== 'sync')
    const ids = new Map(mine.map((p) => [p.id, p]))
    const v = all('SELECT page,sum(n) n,count(DISTINCT user) u FROM visits WHERE day>=? GROUP BY page ORDER BY n DESC LIMIT 400', day).filter((r) => ids.has(r.page) && can(levelFor(c.uid, r.page), 'view'))
    const edits = all('SELECT by u,count(*) n FROM snaps WHERE ct>? GROUP BY by', from)
    const views = all('SELECT user u,sum(n) n,max(at) at FROM visits WHERE day>=? GROUP BY user', day)
    return {
      pages: mine.filter((p) => !isRow(p)).length, rows: mine.filter(isRow).length, dbs: mine.filter((p) => p.kind === 'db').length, files: get('SELECT count(*) n,coalesce(sum(size),0) size FROM files WHERE ws=?', a.ws),
      top: v.slice(0, 50).map((r) => ({ ...lite(ids.get(r.page)!), n: r.n, u: r.u })), people: [...roles.get(a.ws)!].map(([u, role]) => ({ u, role, views: views.find((x) => x.u === u)?.n || 0, at: views.find((x) => x.u === u)?.at || users.get(u)?.seen || null, edits: edits.find((x) => x.u === u)?.n || 0, made: mine.filter((p) => p.cb === u && p.ct > from).length })),
      days: all('SELECT day d,sum(n) views,count(DISTINCT user) uniq FROM visits WHERE day>=? GROUP BY day ORDER BY day', day),
    }
  },
  'audit.list': (c, a) => {
    needRole(c.uid, a.ws, 'admin')
    const w = ['ws=?'], v: any[] = [a.ws]
    if (a.user) { w.push('user=?'); v.push(a.user) }
    if (a.kind) { w.push('kind LIKE ?'); v.push(String(a.kind).replace(/[%_]/g, '') + '%') }
    if (a.before) { w.push('id<?'); v.push(a.before) }
    if (a.from) { w.push('ct>=?'); v.push(a.from) }
    return all(`SELECT * FROM audit WHERE ${w.join(' AND ')} ORDER BY id DESC LIMIT ${Math.max(1, Math.min(2000, Math.floor(+a.n) || 100))}`, ...v).map((x) => { const p = x.page ? pages.get(x.page) : null; return { ...x, data: saidTo(c.uid, x.page, js(x.data)), title: p && can(levelFor(c.uid, p.id), 'view') ? p.title : p ? '•' : '' } })
  },
  'emoji.set': (c, a) => { needRole(c.uid, a.ws); if (!/^\/f\//.test(a.src || '')) return bad('bad_value'); const id = newId(); run('INSERT INTO emojis(id,ws,name,src,by,ct) VALUES(?,?,?,?,?,?)', id, a.ws, str(a.name, 60).trim() || 'emoji', str(a.src, 300), c.uid, Date.now()); toWs(a.ws, { t: 'team' }); return { id } },
  'emoji.drop': (c, a) => { const e = get('SELECT * FROM emojis WHERE id=?', str(a.id, 40)); if (!e) return { ok: true }; needRole(c.uid, e.ws, e.by === c.uid ? 'member' : 'admin'); run('DELETE FROM emojis WHERE id=?', a.id); toWs(e.ws, { t: 'team' }); return { ok: true } },

  /* ---------- keys for other programs ---------- */
  'token.list': (c, a) => all('SELECT id,name,scope,ct,used FROM tokens WHERE user=? AND ws=? AND client IS NULL ORDER BY ct DESC', c.uid, a.ws),
  'token.new': (c, a) => {
    needRole(c.uid, a.ws)
    if (wss.get(a.ws)?.settings.noApi) return bad('api_off')
    const t = 'dtd_' + secret(30)
    const id = newId()
    run('INSERT INTO tokens(id,user,ws,name,hash,scope,ct) VALUES(?,?,?,?,?,?,?)', id, c.uid, a.ws, str(a.name, 80).trim() || 'API', sha(t), a.scope === 'read' ? 'read' : 'write', Date.now())
    audit(c, a.ws, 'token.new', null, { name: a.name })
    return { id, token: t }
  },
  'token.drop': (c, a) => { const t = get('SELECT * FROM tokens WHERE id=? AND user=? AND client IS NULL', str(a.id, 40), c.uid); if (t) { run('DELETE FROM tokens WHERE id=?', t.id); audit(c, t.ws, 'token.drop', null, { name: t.name }) } return { ok: true } },
})
function unmark(page: string, thread: string, uid: string) {
  if (!pages.has(page)) return
  editDoc(page, uid, (tr) => { tr.doc.descendants((n, pos) => { if (n.isInline) for (const m of n.marks) if (m.type.name === 'cm' && m.attrs.id === thread) tr.removeMark(pos, pos + n.nodeSize, m) }) })
}

/* ---------- search ---------- */
export function search(uid: string | null, ws: string, q: string, o: any = {}) {
  const words = fold(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 12)
  const now = Date.now()
  const keep = (id: string) => {
    const p = pages.get(id)
    if (!p || p.ws !== ws || p.tpl || p.kind === 'sync' || inTrash(id)) return null
    if (o.kind === 'page' && p.kind !== 'page') return null
    if (o.kind === 'db' && p.kind !== 'db') return null
    if (o.by?.length && !o.by.includes(p.cb)) return null
    if (o.in && !chain(id).some((x) => x.id === o.in || x.space === o.in)) return null
    if (o.since && (o.on === 'created' ? p.ct : p.et) < now - o.since * 864e5) return null
    return can(levelFor(uid, id, { link: false }), 'view') ? p : null
  }
  if (!words.length) {
    const out = [...pages.values()].filter((p) => p.ws === ws && !isRow(p)).sort((a, b) => b.et - a.et)
    const res: any[] = []
    for (const p of out) { if (keep(p.id)) res.push({ ...lite(p), et: p.et, crumbs: crumbs(p.id) }); if (res.length >= 20) break }
    return res
  }
  const term = (w: string) => '"' + w.replace(/"/g, '') + '"*'
  const match = o.titles ? `title:(${words.map(term).join(' ')})` : words.map(term).join(' ')
  let hits: any[] = []
  try { hits = all(`SELECT id,bm25(fts,0,12,1) r FROM fts WHERE fts MATCH ? ORDER BY r LIMIT 1500`, match) } catch { hits = [] }
  const fq = fold(q).trim()
  const seen = new Map<string, number>()
  if (uid) for (const r of all('SELECT page,at FROM recents WHERE user=?', uid)) seen.set(r.page, r.at)
  const res: any[] = []
  for (const h of hits) {
    const p = keep(h.id)
    if (!p) continue
    const t = fold(p.title)
    let s = -h.r
    if (t === fq) s += 60; else if (t.startsWith(fq)) s += 30; else if (t.includes(fq)) s += 15
    s += Math.max(0, 6 - (now - p.et) / 864e5 / 10)
    if (seen.has(p.id)) s += Math.max(1, 8 - (now - seen.get(p.id)!) / 864e5 / 4)
    if (isRow(p)) s -= 2
    res.push({ p, s })
  }
  const sort = o.sort || 'best'
  res.sort((a, b) => (sort === 'edited' ? b.p.et - a.p.et : sort === 'created' ? b.p.ct - a.p.ct : b.s - a.s))
  return res.slice(0, o.n || 40).map(({ p }) => ({ ...lite(p), et: p.et, eb: p.eb, crumbs: crumbs(p.id), snip: o.plain ? undefined : snippet(get('SELECT txt FROM docs WHERE id=?', p.id)?.txt || '', words) }))
}
const crumbs = (id: string) => { const c = chain(id); const r = c[c.length - 1]; const s = r.space ? spaces.get(r.space)?.name : ''; return [...(s ? [s] : []), ...c.slice(1).reverse().map((x) => x.title)].slice(-4) }
/** A few words around the first match, with the matches marked by \u0001 and \u0002. */
export function snippet(txt: string, words: string[]): string {
  if (!txt) return ''
  const re = /[\p{L}\p{N}\p{M}]+/gu
  let first = -1
  const marks: [number, number][] = []
  for (const m of txt.matchAll(re)) {
    const f = fold(m[0])
    if (words.some((w) => f.startsWith(w))) { if (first < 0) first = m.index; if (m.index < first + 200) marks.push([m.index, m.index + m[0].length]); else break } else if (first >= 0 && m.index > first + 200) break
  }
  const a = first < 0 ? 0 : Math.max(0, first - 50), b = Math.min(txt.length, a + 180)
  let out = '', at = a
  for (const [s, e] of marks) if (s >= a && e <= b) { out += txt.slice(at, s) + '\u0001' + txt.slice(s, e) + '\u0002'; at = e }
  return ((a ? '…' : '') + out + txt.slice(at, b) + (b < txt.length ? '…' : '')).replace(/\s+/g, ' ')
}
