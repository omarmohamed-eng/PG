// Live connections, and telling each person only about what they may see.
import type { WebSocket } from 'ws'
import type { DbSettings, Level, PageMeta, Row } from '../shared/types.ts'
import { dirOf } from '../shared/schema.ts'
import { can, hiddenProps, levelFor, reaches, roleIn, seesViews } from './access.ts'
import { Calc, envFor, readersOf } from './compute.ts'
import { get } from './db.ts'
import { plainButton } from './keep.ts'
import { dbs, grants, isRow, kidsOf, pages, viewList, type PRec } from './store.ts'

export interface Conn { sock: WebSocket; uid: string | null; sid?: string; ws: string | null; docs: Set<string>; watch: Set<string>; alive: boolean; name?: string }
export const conns = new Set<Conn>()
/** Closes the live connections of sign-ins that have ended, from this device or another one. */
export function endSignIns() { for (const c of conns) if (c.sid && !get('SELECT 1 FROM sessions WHERE id=?', c.sid)) c.sock.close(4401) }
export const send = (c: Conn, m: any) => { if (c.sock.readyState === 1) c.sock.send(JSON.stringify(m)) }
export const toUser = (uid: string, m: any) => { for (const c of conns) if (c.uid === uid) send(c, m) }
export const toWs = (ws: string, m: any, guests = true) => { for (const c of conns) if (c.uid && c.ws === ws && (guests || roleIn(c.uid, ws) !== 'guest')) send(c, m) }

/** To everybody who has a page open and may see it. */
export const toPage = (page: string, m: any) => { for (const c of conns) if (c.docs.has(page) && can(levelFor(c.uid, page, { link: true }), 'view')) send(c, m) }

/* ---------- what a page looks like to one person ---------- */
/** Most of these names read from right to left. */
const arabic = (l: string[]) => l.reduce((n, s) => { const d = dirOf(s); return n + (d === 'rtl' ? 1 : d === 'ltr' ? -1 : 0) }, 0) > 0
export function metaOut(p: PRec, uid: string | null, level?: Level): PageMeta {
  const { props: _p, tby: _t, img: _i, ...m } = p as any
  m.level = level || levelFor(uid, p.id, { link: true })
  m.kids = [...(kidsOf.get(p.id) || [])].some((k) => { const x = pages.get(k)!; return !x.trashed && !x.tpl && x.kind !== 'sync' })
  m.shared = (grants.get(p.id) || []).some((g) => !(g.kind === 'user' && g.sid === p.owner)) || !!p.pub?.on
  if (m.pub && !can(m.level, 'full')) m.pub = { on: m.pub.on, slug: m.pub.slug }
  if (m.pub?.pass) m.pub = { ...m.pub, pass: '•' }
  if (p.kind === 'db') { const d = dbs.get(p.id); m.inline = !!d?.settings.inline; if (d && arabic(d.props.map((x) => x.name))) m.rtl = true }
  return m
}
export function rowOut(p: PRec, calc: Calc, hide: Set<string>, level?: Level): Row {
  const props: Record<string, any> = {}
  for (const k in p.props) if (!hide.has(k)) props[k] = p.props[k]
  const c = calc.row(p)
  if (c && hide.size) for (const k of hide) delete c[k]
  return {
    id: p.id, ws: p.ws, kind: p.kind, parent: p.parent, space: p.space, owner: p.owner, title: p.title, icon: p.icon, cover: p.cover, pos: p.pos, opt: p.opt, ...(p.tpl ? { tpl: true } : {}), num: p.num,
    ct: p.ct, cb: p.cb, et: p.et, eb: p.eb, ...(p.trashed ? { trashed: p.trashed } : {}), ...(p.verify ? { verify: p.verify } : {}), ...(p.pub?.on ? { pub: { on: true, slug: p.pub.slug } } : {}), ...(p.restricted ? { restricted: true } : {}),
    ...(level ? { level } : {}), props, ...(c ? { c } : {}), ...(p.img ? { img: p.img } : {}), ...(p.empty ? { empty: true } : {}),
  }
}

/** Called when someone with a page open can no longer see it. */
export const lost = { f: (_c: Conn, _id: string) => {} }

/* ---------- news ---------- */
const queue = new Map<string, boolean>()
let timer: NodeJS.Timeout | null = null
/** Tells everyone who can see the page about its new title, icon, place or values. Many changes in one go become one message. */
export function touch(id: string, deep = true) {
  queue.set(id, (queue.get(id) || false) || deep)
  timer ||= setTimeout(flush, 15)
}
export function flush() {
  if (timer) clearTimeout(timer)
  timer = null
  if (!queue.size) return
  const items = [...queue]
  queue.clear()
  const more = new Set<string>()
  for (const [id, deep] of items) {
    const p = pages.get(id)
    if (deep && p && isRow(p)) for (const r of readersOf(id)) if (!queue.has(r.id)) more.add(r.id)
  }
  const list = [...new Set([...items.map((x) => x[0]), ...more])]
  const calcs = new Map<string, Calc>()
  const byUser = new Map<string, any[]>()
  for (const c of conns) {
    if (c.sock.readyState !== 1) continue
    const who = c.uid || ''
    const out: any[] = []
    for (const id of list) {
      const p = pages.get(id)
      if (!p) { out.push({ t: 'gone', id }); continue }
      if (c.uid && p.ws !== c.ws) continue
      const row = isRow(p)
      const watching = row && c.watch.has(p.parent!)
      if (row && !watching && !c.docs.has(id)) continue
      if (!c.uid && !c.docs.has(id) && !watching) continue
      const ck = who + ':' + id + (row ? 'r' : 'p')
      let msgs = byUser.get(ck)
      if (!msgs) {
        const l = levelFor(c.uid, id, { link: true })
        if (!can(l, 'view')) msgs = [{ t: 'gone', id }]
        else if (row) {
          let calc = calcs.get(p.ws)
          if (!calc) calcs.set(p.ws, (calc = new Calc(envFor(p.ws))))
          msgs = [{ t: 'row', db: p.parent, r: rowOut(p, calc, hiddenProps(c.uid, p.parent!, l).hide, l) }]
        } else msgs = [{ t: 'page', p: metaOut(p, c.uid, l) }]
        byUser.set(ck, msgs)
      }
      out.push(...msgs)
      if (msgs[0].t === 'gone' && c.docs.has(id)) lost.f(c, id)
    }
    if (out.length === 1) send(c, out[0]); else if (out.length) send(c, { t: 'many', m: out })
  }
}
export function dbChanged(id: string) {
  const d = dbs.get(id)
  if (!d) return
  for (const c of conns) if (c.watch.has(id) && reaches(c.uid, id)) {
    const l = levelFor(c.uid, id, { link: true })
    const { hide, fixed } = hiddenProps(c.uid, id, l)
    send(c, { t: 'db', db: { id, props: d.props.filter((p) => !hide.has(p.id)).map(can(l, 'edit') ? (p) => p : plainButton), settings: settingsOut(id), fixed: [...fixed] } })
  }
}
/** Tables being filled from outside at this moment, with the number of rows read so far. */
export const filling = new Map<string, number>()
export const settingsOut = (id: string): DbSettings => { const s = dbs.get(id)!.settings; return s.sync && filling.has(id) ? { ...s, sync: { ...s.sync, busy: filling.get(id) } } : s }
/** Values need working out again for the whole database: a formula, option or related column changed. */
export const rowsStale = (id: string) => { for (const c of conns) if (c.watch.has(id)) send(c, { t: 'stale', db: id }) }
export function viewsChanged(owner: string, db: string) {
  const vs = viewList(owner)
  for (const c of conns) if ((c.watch.has(db) || c.docs.has(owner)) && seesViews(c.uid, owner, db)) send(c, { t: 'views', owner, db, views: vs })
}
