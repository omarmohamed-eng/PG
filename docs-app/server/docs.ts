// Page bodies. Each open page is a Yjs document that everyone edits together; after a short pause the server reads it
// to keep search, links, mentions, reminders and sub-pages in step.
import * as Y from 'yjs'
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import { prosemirrorJSONToYDoc, updateYFragment, yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror'
import { Transform } from 'prosemirror-transform'
import type { Node } from 'prosemirror-model'
import { gunzipSync, gzipSync } from 'node:zlib'
import { fold } from '../shared/engine.ts'
import { withStems } from '../shared/seek.ts'
import { parseWall, fromWall } from '../shared/dates.ts'
import { B, N, cleanDoc, docText, emptyDoc, schema, walkDoc, type J } from '../shared/schema.ts'
import { agreed, onlySuggests } from '../shared/suggest.ts'
import { all, get, js, newId, run, tx } from './db.ts'
import { can, levelFor } from './access.ts'
import { wsTz } from './compute.ts'
import { chain, dbs, isRow, kids, kidsOf, pages, savePage, someone, unindex, users, type PRec } from './store.ts'
import { touch, type Conn } from './rt.ts'
import { hears, notify } from './notify.ts'

export interface Room { id: string; doc: Y.Doc; aw: Awareness; conns: Map<Conn, Set<number>>; by: string | null; fresh: boolean; timer: NodeJS.Timeout | null; since: number; pend: Uint8Array[]; ptimer: NodeJS.Timeout | null; idle: NodeJS.Timeout | null; logs: number; /** What people who may only suggest have sent and nobody has looked at yet. */ held: Map<Conn, { ups: Uint8Array[]; t: NodeJS.Timeout }>; /** A second copy of the page, for trying those on. */ twin: Y.Doc | null }
const rooms = new Map<string, Room>()
export const FRAG = 'body'
export const MSG = { sync1: 0, sync2: 1, update: 2, aware: 3, denied: 4 }

function loadDoc(id: string): { doc: Y.Doc; logs: number } {
  const doc = new Y.Doc()
  const r = get('SELECT state FROM docs WHERE id=?', id)
  const logs = all('SELECT upd FROM doc_log WHERE id=? ORDER BY seq', id)
  doc.transact(() => { if (r?.state) Y.applyUpdate(doc, r.state); for (const l of logs) Y.applyUpdate(doc, l.upd) }, 'load')
  return { doc, logs: logs.length }
}
export function openRoom(id: string): Room {
  let r = rooms.get(id)
  if (r) { if (r.idle) { clearTimeout(r.idle); r.idle = null } return r }
  const { doc, logs } = loadDoc(id)
  const aw = new Awareness(doc)
  aw.setLocalState(null)
  r = { id, doc, aw, conns: new Map(), by: null, fresh: false, timer: null, since: 0, pend: [], ptimer: null, idle: null, logs, held: new Map(), twin: null }
  const room = r
  rooms.set(id, r)
  doc.on('update', (u: Uint8Array, origin: any) => {
    if (origin === 'load') return
    if (room.twin) Y.applyUpdate(room.twin, u)
    room.pend.push(u)
    room.ptimer ||= setTimeout(() => flushLog(room), 250)
    const m = frame(id, MSG.update, u)
    for (const c of room.conns.keys()) if (c !== origin && c.sock.readyState === 1) c.sock.send(m)
    if (origin && origin.uid !== undefined) { room.by = origin.uid; room.fresh = true }
    later(room)
  })
  aw.on('update', ({ added, updated, removed }: any, origin: any) => {
    const ids = [...added, ...updated, ...removed]
    if (origin && room.conns.has(origin)) { const s = room.conns.get(origin)!; added.forEach((x: number) => s.add(x)); removed.forEach((x: number) => s.delete(x)) }
    const m = frame(id, MSG.aware, encodeAwarenessUpdate(aw, ids))
    for (const c of room.conns.keys()) if (c !== origin && c.sock.readyState === 1) c.sock.send(m)
  })
  return r
}
/** Every binary message: length of the page id, the id, the kind, then the payload. */
export function frame(id: string, kind: number, body: Uint8Array): Uint8Array {
  const b = Buffer.from(id)
  const out = new Uint8Array(2 + b.length + body.length)
  out[0] = b.length; out.set(b, 1); out[1 + b.length] = kind; out.set(body, 2 + b.length)
  return out
}
function flushLog(r: Room) {
  if (r.ptimer) clearTimeout(r.ptimer)
  r.ptimer = null
  if (!r.pend.length) return
  const u = r.pend.length === 1 ? r.pend[0] : Y.mergeUpdates(r.pend)
  r.pend = []
  run('INSERT INTO doc_log(id,upd) VALUES(?,?)', r.id, u)
  if (++r.logs > 300) compact(r)
}
function compact(r: Room) {
  flushLogOnly(r)
  tx(() => {
    run('INSERT INTO docs(id,state,et) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,et=excluded.et', r.id, Y.encodeStateAsUpdate(r.doc), Date.now())
    run('DELETE FROM doc_log WHERE id=?', r.id)
  })
  r.logs = 0
}
function flushLogOnly(r: Room) { if (r.pend.length) { run('INSERT INTO doc_log(id,upd) VALUES(?,?)', r.id, Y.mergeUpdates(r.pend)); r.pend = [] } }
function later(r: Room) {
  const now = Date.now()
  r.since ||= now
  if (r.timer) clearTimeout(r.timer)
  r.timer = setTimeout(() => settle(r), Math.max(50, Math.min(1000, r.since + 4000 - now)))
}
/** Reads the page after a pause in typing. */
export function settle(r: Room) {
  if (r.timer) clearTimeout(r.timer)
  r.timer = null
  r.since = 0
  flushLog(r)
  const by = r.by, fresh = r.fresh
  r.fresh = false
  try { index(r.id, nodeOf(r).toJSON(), by, fresh) } catch (e) { console.error('index', r.id, e) }
}
/** Reads the page now if someone wrote in it a moment ago, for questions about what it holds. */
/** Waits for nothing: what was typed a moment ago is stored now. */
export const upToDate = (id: string) => { const r = rooms.get(id); if (r?.timer) settle(r) }
export function closeIfIdle(r: Room) {
  if (r.conns.size || r.idle) return
  r.idle = setTimeout(() => {
    r.idle = null
    if (r.conns.size) return
    if (r.timer) settle(r)
    if (r.logs || r.pend.length) compact(r)
    r.aw.destroy()
    r.doc.destroy()
    r.twin?.destroy()
    rooms.delete(r.id)
  }, 20000)
  r.idle.unref?.()
}
export function closeAll() { for (const r of rooms.values()) { if (r.timer) settle(r); if (r.logs || r.pend.length) compact(r) } }

const nodeIn = (doc: Y.Doc): Node => {
  const f = doc.getXmlFragment(FRAG)
  return f.length ? yXmlFragmentToProseMirrorRootNode(f, schema) : schema.nodeFromJSON(emptyDoc())
}
export const nodeOf = (r: Room): Node => nodeIn(r.doc)
function use<T>(id: string, f: (r: Room) => T): T { const r = openRoom(id); try { return f(r) } finally { closeIfIdle(r) } }

export function readDoc(id: string): J {
  const r = rooms.get(id)
  if (r) return nodeOf(r).toJSON()
  const d = get('SELECT json FROM docs WHERE id=?', id)
  if (d?.json && !get('SELECT 1 x FROM doc_log WHERE id=? LIMIT 1', id)) return js(d.json)
  return use(id, (x) => nodeOf(x).toJSON())
}
/** The body as it was agreed, without what is only suggested: what everybody gets who does not have the page itself open. */
export const agreedDoc = (id: string): J => agreed(readDoc(id))

/** Body of a page that was just made: no history, no notifications. */
export function putDoc(id: string, json: J, by: string | null) {
  const clean = cleanDoc(json.content || [])
  const y = prosemirrorJSONToYDoc(schema, clean, FRAG)
  run('INSERT INTO docs(id,state,et) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,et=excluded.et', id, Y.encodeStateAsUpdate(y), Date.now())
  y.destroy()
  index(id, clean, by, false)
}
/** Replaces the body, as a normal edit that everyone with the page open sees at once. */
export function writeDoc(id: string, json: J, uid: string | null, o: { quiet?: boolean } = {}): void {
  const node = schema.nodeFromJSON(cleanDoc(json.content || []))
  use(id, (r) => {
    r.by = uid
    r.doc.transact(() => updateYFragment(r.doc, r.doc.getXmlFragment(FRAG) as any, node, { mapping: new Map(), isOMark: new Map() } as any), { uid })
    if (o.quiet) r.fresh = false
    settle(r)
  })
}
/** Changes part of the body on the server. */
export function editDoc(id: string, uid: string | null, f: (tr: Transform) => void): void {
  use(id, (r) => {
    const tr = new Transform(nodeOf(r))
    f(tr)
    if (!tr.steps.length) return
    r.doc.transact(() => updateYFragment(r.doc, r.doc.getXmlFragment(FRAG) as any, tr.doc, { mapping: new Map(), isOMark: new Map() } as any), { uid })
    settle(r)
  })
}
export function appendBlocks(id: string, blocks: J[], uid: string | null, where: 'top' | 'bottom' | { after?: string; before?: string } = 'bottom') {
  const content = cleanDoc(blocks).content!.map((b) => schema.nodeFromJSON(b))
  editDoc(id, uid, (tr) => {
    const d = tr.doc
    const only = d.childCount === 1 && d.firstChild!.type.name === 'blk' && d.firstChild!.attrs.t === 'p' && !d.firstChild!.textContent && d.firstChild!.childCount === 1
    if (typeof where === 'object') {
      const at = where.after || where.before
      let pos = -1
      d.descendants((n, p) => { if (pos < 0 && n.attrs.id === at) pos = where.after ? p + n.nodeSize : p; return pos < 0 })
      if (pos >= 0) { tr.insert(pos, content); return }
    }
    if (only) { tr.replaceWith(0, d.content.size, content); return }
    // A blank last line stays last.
    const last = d.lastChild!
    const blank = where === 'bottom' && last.type.name === 'blk' && last.attrs.t === 'p' && !last.textContent && last.childCount === 1 && !last.firstChild!.childCount
    tr.insert(where === 'top' ? 0 : blank ? d.content.size - last.nodeSize : d.content.size, content)
  })
}

/* ---------- after an edit ---------- */
/** What search knows about a page. The index can only be reached by number, so "seek" keeps the number of each page's line in it: looking for the page inside the index would read all of it on every edit. */
export function indexTitle(p: PRec) {
  if (p.trashed || p.tpl || p.kind === 'sync') return unindex(p.id)
  const n = get('SELECT n FROM seek WHERE id=?', p.id)?.n
  const title = withStems(fold(p.title)), body = withStems(fold(propText(p) + '\n' + (get('SELECT txt FROM docs WHERE id=?', p.id)?.txt || '')))
  if (n != null) run('UPDATE fts SET title=?,body=? WHERE rowid=?', title, body, n)
  else run('INSERT INTO fts(rowid,id,title,body) VALUES(?,?,?,?)', run('INSERT INTO seek(id) VALUES(?)', p.id).lastInsertRowid, p.id, title, body)
}
/** Goes up whenever words are put in the index in another way. The next start then writes the whole index again. */
const WAY = '2'
export function freshIndex() {
  if (get("SELECT v FROM kv WHERE k='index'")?.v === WAY) return
  tx(() => { for (const p of pages.values()) indexTitle(p); run("INSERT OR REPLACE INTO kv(k,v) VALUES('index',?)", WAY) })
}
/** What a row's columns say, for search. Columns only some people may see are left out, or searching would give them away. */
export function propText(p: PRec): string {
  const d = isRow(p) ? dbs.get(p.parent!) : null
  if (!d) return ''
  return d.props.map((x) => { const v: any = x.access?.view ? null : p.props[x.id]; if (v == null) return ''; if (['text', 'url', 'email', 'phone'].includes(x.type)) return String(v); if (x.type === 'select' || x.type === 'status') return x.opts?.find((o) => o.id === v)?.name || ''; if (x.type === 'multi') return (v as string[]).map((q) => x.opts?.find((o) => o.id === q)?.name || '').join(' '); if (x.type === 'person') return (v as string[]).map((q) => someone(q)?.name || '').join(' '); return '' }).filter(Boolean).join(' ')
}
/** Called when somebody has changed a page's text. */
export const onText: ((p: PRec, by: string) => void)[] = []
/** Called with everything on a page when there are suggestions on it, or were a moment ago. */
export const onAsked: ((p: PRec, body: J) => void)[] = []
const WAITS = `(instr(json,'"sug":"')>0 OR instr(json,'"type":"ins"')>0 OR instr(json,'"type":"del"')>0)`
export function index(id: string, body: J, by: string | null, fresh: boolean) {
  const p = pages.get(id)
  if (!p) return
  // What waits for an answer is not part of what the page says yet.
  const json = agreed(body), was = get(`SELECT json FROM docs WHERE id=? AND (? OR ${WAITS})`, id, json !== body)?.json, asked = json !== body || !!was
  if (was && JSON.stringify(agreed(js(was))) === JSON.stringify(json)) {
    // Suggesting something changes nothing of all that, and neither does turning it down.
    run('UPDATE docs SET json=? WHERE id=?', JSON.stringify(body), id)
    for (const f of onAsked) f(p, body)
    return
  }
  const txt = docText(json)
  const now = Date.now()
  let img: string | null = null
  let empty = true
  const links: { dst: string; kind: string; block: string; txt: string; uid?: string; d?: any }[] = []
  const placed = new Set<string>()
  walkDoc(json, (n, b) => {
    const at = n.attrs || {}
    if (n.type === 'text' || (n.type !== 'doc' && n.type !== 'line' && n.type !== 'kids' && !(n.type === 'blk' && at.t === 'p'))) empty = false
    if (n.type === 'media' && at.k === 'image' && !img && at.src) img = at.src
    if (n.type === 'page' && at.pid) { links.push({ dst: at.pid, kind: at.link ? 'link' : 'child', block: at.id, txt: '' }); if (!at.link) placed.add(at.pid) }
    if (n.type === 'db' && at.db) { links.push({ dst: at.db, kind: at.link ? 'link' : 'child', block: at.id, txt: '' }); if (!at.link) placed.add(at.db) }
    if (n.type === 'synced' && at.sid) links.push({ dst: at.sid, kind: 'sync', block: at.id, txt: '' })
    if (n.type === 'mention' && at.id) links.push({ dst: at.id, kind: at.k, block: b?.attrs?.id || '', txt: b ? docText(b).slice(0, 200) : '', uid: at.uid })
    if (n.type === 'mention' && at.k === 'date' && at.d?.rem) links.push({ dst: at.uid || '', kind: 'date', block: b?.attrs?.id || '', txt: b ? docText(b).slice(0, 200) : '', d: at.d })
  })
  const old = all('SELECT dst,kind,block FROM links WHERE src=?', id)
  if (fresh && by) snapBefore(p, txt)
  tx(() => {
    run('INSERT INTO docs(id,json,txt,et) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json,txt=excluded.txt,et=excluded.et', id, JSON.stringify(body), txt, now)
    run('DELETE FROM links WHERE src=?', id)
    for (const l of links) run('INSERT INTO links(src,dst,kind,block,txt) VALUES(?,?,?,?,?)', id, l.dst, l.kind, l.uid || l.block, l.txt)
    p.img = img
    p.empty = empty
    if (fresh) { p.et = now; if (by) p.eb = by }
    savePage(p)
    indexTitle(p)
  })
  reminders(p, links.filter((l) => l.kind === 'date'), by)
  if (fresh && by) {
    snapMaybe(p, body, by)
    const had = new Set(old.filter((o) => o.kind === 'user').map((o) => o.dst + ':' + o.block))
    for (const l of links) if (l.kind === 'user' && l.dst !== by && !had.has(l.dst + ':' + (l.uid || l.block)) && hears(l.dst, id)) notify(l.dst, { kind: 'mention', page: id, by, data: { block: l.block, text: l.txt } })
    place(p, placed, new Set(old.filter((o) => o.kind === 'child').map((o) => o.dst)), by)
    for (const f of onText) f(p, by)
  }
  // A synced block's changes show as changes to the page that holds it.
  if (p.kind === 'sync' && fresh && p.parent) { const h = pages.get(p.parent); if (h) { h.et = now; h.eb = by; savePage(h); touch(h.id, false) } }
  if (asked) for (const f of onAsked) f(p, body)
  touch(id)
}
/** Sub-pages are blocks in their parent: removing the block bins the page, pasting it elsewhere moves the page. */
function place(p: PRec, now: Set<string>, before: Set<string>, by: string) {
  for (const id of now) {
    const c = pages.get(id)
    if (!c || c.id === p.id) continue
    if (c.trashed && c.parent === p.id) { c.trashed = null; c.tby = null; savePage(c); touch(c.id) } else if (c.parent !== p.id && !before.has(id) && can(levelFor(by, id), 'full') && !chain(p.id).some((x) => x.id === id)) {
      const from = c.parent
      c.parent = p.id; c.space = null; c.owner = c.owner || by; if (c.trashed) { c.trashed = null; c.tby = null }
      savePage(c)
      touch(c.id)
      if (from) { touch(from, false); setTimeout(() => removeChildBlock(from, id, by), 1500).unref?.() }
    }
  }
  for (const id of before) {
    if (now.has(id)) continue
    const c = pages.get(id)
    if (!c || c.parent !== p.id || c.trashed) continue
    // Give a cut-and-paste time to land on another page first.
    setTimeout(() => {
      const x = pages.get(id)
      if (!x || x.parent !== p.id || x.trashed) return
      upToDate(p.id)
      if (get("SELECT 1 x FROM links WHERE src=? AND dst=? AND kind='child'", p.id, id)) return
      x.trashed = Date.now(); x.tby = by
      savePage(x); indexTitle(x); touch(x.id)
    }, 4000).unref?.()
  }
}
export function removeChildBlock(host: string, child: string, uid: string | null) {
  upToDate(host)
  if (!get("SELECT 1 x FROM links WHERE src=? AND dst=? AND kind='child'", host, child)) return
  editDoc(host, uid, (tr) => {
    const at: [number, number][] = []
    tr.doc.descendants((n, pos) => { if ((n.type.name === 'page' && n.attrs.pid === child && !n.attrs.link) || (n.type.name === 'db' && n.attrs.db === child && !n.attrs.link)) at.push([pos, pos + n.nodeSize]) })
    for (const [a, b] of at.reverse()) {
      const $p = tr.doc.resolve(a)
      if ($p.parent.childCount === 1) tr.replaceWith(a, b, schema.nodeFromJSON(B('p'))); else tr.delete(a, b)
    }
  })
}
/** Adds the block for a sub-page that was made or moved from outside the page body. */
export function addChildBlock(host: string, c: PRec, uid: string | null, inline = false) {
  upToDate(host)
  if (get("SELECT 1 x FROM links WHERE src=? AND dst=? AND kind='child'", host, c.id)) return
  appendBlocks(host, [c.kind === 'db' && inline ? N('db', { db: c.id, link: false }) : N('page', { pid: c.id, link: false })], uid)
}
/** Sub-pages with no block in the body, such as imported ones. */
export const loose = (id: string) => { upToDate(id); const have = new Set(all("SELECT dst FROM links WHERE src=? AND kind='child'", id).map((x) => x.dst)); return kids(id).filter((k) => k.kind !== 'sync' && !have.has(k.id)) }

/* ---------- reminders ---------- */
export function remindAt(d: { s: string; rem?: string }, tz: string): number | null {
  const s = parseWall(d.s)
  if (s == null || !d.rem || d.rem === 'none') return null
  const time = d.s.length > 10
  const m = /^(-?\d+)(m|h|d|w)(?:@(\d\d):(\d\d))?$/.exec(d.rem)
  if (!m) return null
  const off = +m[1] * { m: 60000, h: 3600000, d: 86400000, w: 604800000 }[m[2] as 'm']
  const base = time && !m[3] ? s : Math.floor(s / 86400000) * 86400000 + (m[3] ? (+m[3] * 60 + +m[4]) * 60000 : 9 * 3600000)
  return fromWall(base - off, tz)
}
export function setReminder(page: string, src: string, user: string, at: number | null, text: string) {
  run('DELETE FROM reminders WHERE page=? AND src=? AND user=? AND done IS NULL', page, src, user)
  if (at && at > Date.now() - 60000 && !get('SELECT 1 x FROM reminders WHERE page=? AND src=? AND user=? AND at=?', page, src, user, at)) run('INSERT INTO reminders(id,page,src,user,at,text) VALUES(?,?,?,?,?,?)', newId(), page, src, user, at, text)
}
function reminders(p: PRec, ds: { dst: string; txt: string; d?: any }[], by: string | null) {
  const have = all("SELECT * FROM reminders WHERE page=? AND src LIKE 'm:%' AND done IS NULL", p.id)
  const want = new Set(ds.map((d) => 'm:' + d.dst))
  for (const h of have) if (!want.has(h.src)) run('DELETE FROM reminders WHERE id=?', h.id)
  for (const d of ds) {
    const own = have.find((h) => h.src === 'm:' + d.dst)
    const u = own?.user || by
    if (u) setReminder(p.id, 'm:' + d.dst, u, remindAt(d.d, users.get(u)?.prefs?.tz || wsTz(p.ws)), d.txt)
  }
}

/* ---------- earlier versions ---------- */
const said = (p: PRec, json: J) => JSON.stringify({ doc: json, title: p.title, icon: p.icon, cover: p.cover, props: p.props })
export function snap(p: PRec, by: string | null, note: string | null = null, json: J = readDoc(p.id), at = Math.max(Date.now(), p.et || 0)) {
  const data = gzipSync(said(p, json))
  run('INSERT INTO snaps(id,page,ct,by,title,data,note) VALUES(?,?,?,?,?,?,?)', newId(), p.id, at, by, p.title, data, note)
}
/** Keeps a version of the page as it stands, unless the newest one already says the same. */
export function keep(p: PRec, by: string | null, note: string | null = null) {
  upToDate(p.id)
  if (!holds(newest(p.id), p, p.et)) snap(p, by, note)
}
const newest = (page: string) => get('SELECT id,ct,by FROM snaps WHERE page=? ORDER BY ct DESC,rowid DESC LIMIT 1', page)
/** Whether that version has the page as it stood at a time. Two changes can fall in one millisecond, so equal times are settled by what the version says. */
const holds = (last: any, p: PRec, at: number, json?: J) => !!last && (last.ct > at || (last.ct === at && gunzipSync(get('SELECT data FROM snaps WHERE id=?', last.id).data).toString() === said(p, json || readDoc(p.id))))
export const snapRead = (id: string) => { const s = get('SELECT * FROM snaps WHERE id=?', id); return s ? { ...s, data: JSON.parse(gunzipSync(s.data).toString()) } : null }
const SNAP_EVERY = 10 * 60000
const endSnap = new Map<string, NodeJS.Timeout>()
/** What stood before is kept when nothing was kept yet, and when half the text is about to go. */
function snapBefore(p: PRec, txt: string) {
  const was = p.empty ? undefined : get('SELECT json,txt,et FROM docs WHERE id=?', p.id)
  const last = was && newest(p.id)
  if (was && (!last || (was.txt.length > 60 && txt.length < was.txt.length / 2 && !holds(last, p, was.et, JSON.parse(was.json))))) snap(p, p.eb || p.cb || null, null, JSON.parse(was.json), was.et)
}
function snapMaybe(p: PRec, json: J, by: string) {
  const last = newest(p.id)
  if (!last || Date.now() - last.ct > SNAP_EVERY || last.by !== by) snap(p, by, null, json)
  // And once more two minutes after the last change, so the final state is always kept.
  clearTimeout(endSnap.get(p.id))
  const t = setTimeout(() => { endSnap.delete(p.id); if (pages.has(p.id)) keep(p, by) }, 120000)
  t.unref?.()
  endSnap.set(p.id, t)
}

/* ---------- the live connection ---------- */
export function joinRoom(id: string, c: Conn) {
  const r = openRoom(id)
  if (!r.conns.has(c)) r.conns.set(c, new Set())
  // A new page gets its first line here, so two people opening it together do not each add one.
  const f = r.doc.getXmlFragment(FRAG)
  if (!f.length) r.doc.transact(() => updateYFragment(r.doc, f as any, schema.nodeFromJSON(emptyDoc()), { mapping: new Map(), isOMark: new Map() } as any), {})
  return r
}
export function leaveRoom(id: string, c: Conn) {
  const r = rooms.get(id)
  if (!r) return
  weigh(r, c)
  const s = r.conns.get(c)
  r.conns.delete(c)
  if (s?.size) removeAwarenessStates(r.aw, [...s], null)
  closeIfIdle(r)
}
const refuse = (r: Room, c: Conn) => { if (c.sock.readyState === 1) c.sock.send(frame(r.id, MSG.denied, new Uint8Array())) }
/** Whether somebody may write in a page now, or only suggest. */
function hand(c: Conn, id: string): 'write' | 'suggest' | null {
  const p = pages.get(id), l = levelFor(c.uid, id, { link: true })
  return !p || p.trashed || p.opt.lock ? null : can(l, 'content') ? 'write' : c.uid && can(l, 'comment') ? 'suggest' : null
}
/** What somebody who may only suggest sends does not say what it changes, so it is tried on the second copy first. It counts when all it does there is suggest. */
function fits(r: Room, u: Uint8Array, uid: string): boolean {
  if (!r.twin) { r.twin = new Y.Doc(); Y.applyUpdate(r.twin, Y.encodeStateAsUpdate(r.doc)) }
  const t = r.twin
  try {
    Y.applyUpdate(t, u)
    // A piece that waits for another one, or something beside the page, could come into it later without being looked at.
    if (!t.store.pendingStructs && !t.store.pendingDs && [...t.share.keys()].every((k) => r.doc.share.has(k)) && onlySuggests(nodeOf(r), nodeIn(t), uid)) return true
  } catch { /* nothing that can be read as a page */ }
  t.destroy()
  r.twin = null
  return false
}
/** Looks at what somebody who may only suggest has sent since the last time. */
function weigh(r: Room, c: Conn) {
  const h = r.held.get(c)
  if (!h) return
  clearTimeout(h.t)
  r.held.delete(c)
  const u = h.ups.length === 1 ? h.ups[0] : Y.mergeUpdates(h.ups), may = hand(c, r.id)
  if (!may || (may === 'suggest' && !fits(r, u, c.uid!))) return refuse(r, c)
  // Whoever only suggests is not the one who edited the page.
  const { by, fresh } = r
  Y.applyUpdate(r.doc, u, c)
  if (may === 'suggest') { r.by = by; r.fresh = fresh }
}
export function onBinary(c: Conn, data: Uint8Array) {
  const n = data[0]
  const id = Buffer.from(data.subarray(1, 1 + n)).toString()
  const kind = data[1 + n]
  const body = data.subarray(2 + n)
  const r = rooms.get(id)
  if (!r || !r.conns.has(c)) return
  if (kind === MSG.sync1) {
    c.sock.send(frame(id, MSG.sync2, Y.encodeStateAsUpdate(r.doc, body)))
    c.sock.send(frame(id, MSG.sync1, Y.encodeStateVector(r.doc)))
    const st = [...r.aw.getStates().keys()]
    if (st.length) c.sock.send(frame(id, MSG.aware, encodeAwarenessUpdate(r.aw, st)))
  } else if (kind === MSG.sync2 || kind === MSG.update) {
    // The answer to our question names everything that was ever deleted from the page, also when there is nothing new in it.
    if (body.length <= 2 || (kind === MSG.sync2 && Y.snapshotContainsUpdate(Y.snapshot(r.doc), body))) return
    const may = hand(c, id)
    if (may === 'write' && !r.held.has(c)) Y.applyUpdate(r.doc, body, c)
    else if (!may) refuse(r, c)
    else { const h = r.held.get(c); if (h) h.ups.push(body); else r.held.set(c, { ups: [body], t: setTimeout(() => weigh(r, c), 150) }) }
  } else if (kind === MSG.aware) applyAwarenessUpdate(r.aw, body, c)
}
export const roomPeople = (id: string): string[] => { const r = rooms.get(id); return r ? [...new Set([...r.conns.keys()].map((c) => c.uid).filter((x): x is string => !!x))] : [] }
export const subs = (id: string) => [...(kidsOf.get(id) || [])].map((x) => pages.get(x)!).filter((x) => x.kind === 'sync')
