// Calendar links: an address that calendar programs read again and again, holding the dates of one view or of one person.
// Whoever has the address reads it without signing in, so it holds only what its maker sees, and it ends when they stop it or lose their access.
import { timingSafeEqual } from 'node:crypto'
import type { Express, Request, Response } from 'express'
import { cellText, dateOf, isBlank, optOf, rowsIn, type Env } from '../shared/engine.ts'
import { fromWall, toWall } from '../shared/dates.ts'
import { writeIcs, type CalEvent } from '../shared/ics.ts'
import type { PlaceVal, Prop, Row, View } from '../shared/types.ts'
import { can, Deny, isAdmin, levelFor, reaches, roleIn, seesViews } from './access.ts'
import { Calc, envFor, wsTz } from './compute.ts'
import { given, openDb } from './data.ts'
import { all, get, newId, run } from './db.ts'
import { mayLeave } from './export/take.ts'
import { audit, def, limit, str, type Ctx } from './rpc.ts'
import { rowOut } from './rt.ts'
import { sign } from './seal.ts'
import { lite } from './pages.ts'
import { dbs, inTrash, pages, users, views, wss } from './store.ts'
import { safeName } from './zip.ts'

interface CalRow { id: string; ws: string; /** Empty when it holds everything with the maker's name. */ view: string; by: string; mine: number | null; ct: number; seen: number | null }
/** The second half of an address is worked out from the first, so a copy of the data gives no address away. */
const keyOf = (id: string) => sign('cal:' + id).slice(0, 32)
const urlOf = (origin: string, id: string) => `${origin}/cal/${id}-${keyOf(id)}.ics`
/** Dates longer ago than this are of no use in a calendar, and more events than this only slow it down. */
const OLD = 400 * 86400000, MOST = 4000

/** Why someone may not have such an address, or nothing when they may. */
function shut(uid: string, ws: string, v?: View): string | null {
  if (!roleIn(uid, ws) || users.get(uid)?.off) return 'no_access'
  if (v && (!dbs.has(v.db) || inTrash(v.db) || !reaches(uid, v.db) || !seesViews(uid, v.owner, v.db))) return 'no_access'
  if (v ? !mayLeave(pages.get(v.db)!) : wss.get(ws)?.settings.noExport) return 'no_export'
  return wss.get(ws)?.settings.noPublic ? 'cal_off' : null
}

interface Dates { name: string; events: CalEvent[]; /** How many of them carry the maker's name. */ mine: number; who: boolean }
const FULL = ['status', 'select', 'multi', 'person', 'date', 'text', 'number', 'url', 'phone', 'email']
/** The columns written under an event: those the view shows or, when nobody chose any, the ones that say most. */
function under(v: View | undefined, props: Prop[], not: Set<string>): Prop[] {
  const o = v?.cfg.order || [], l = [...props].sort((a, b) => (o.indexOf(a.id) + 1 || 1e6) - (o.indexOf(b.id) + 1 || 1e6)).filter((p) => !not.has(p.id) && !['title', 'button', 'files', 'place'].includes(p.type))
  if (v?.cfg.shown) return l.filter((p) => v.cfg.shown!.includes(p.id))
  if (v?.type === 'table') return l.filter((p) => !v.cfg.hidden?.includes(p.id)).slice(0, 12)
  return l.filter((p) => FULL.includes(p.type)).slice(0, 5)
}
function eventOf(r: Row, props: Prop[], date: Prop, end: Prop | undefined, show: Prop[], env: Env, origin: string, table = ''): CalEvent | null {
  const a = dateOf(date, r, env), z = a && end ? dateOf(end, r, env) : null
  if (!a) return null
  // Dates here are read off the team's clock. One with a time but no end is half an hour, as it is drawn in the app.
  const last = Math.max(a.s, end ? z?.e ?? a.s : a.e), stop = a.time && last === a.s ? a.s + 1800000 : last
  const st = props.find((p) => p.type === 'status'), done = st && optOf(st, r.props[st.id])?.group === 'done', url = `${origin}/p/${r.id}`
  const place = props.filter((p) => p.type === 'place').map((p) => r.props[p.id] as PlaceVal | null).find((x) => x?.name)
  const lines = show.filter((p) => !isBlank(p, r)).map((p) => `${p.name}: ${cellText(p, r, env).slice(0, 400)}`)
  return {
    id: r.id, title: `${done ? '✓ ' : ''}${r.icon?.t === 'emoji' ? r.icon.v + ' ' : ''}${r.title || (env.lang === 'ar' ? 'من غير عنوان' : 'Untitled')}`,
    day: !a.time, s: a.time ? fromWall(a.s, env.tz) : a.s, e: a.time ? fromWall(stop, env.tz) : stop, et: r.et, url,
    text: [...(table ? [table] : []), ...lines, url].join('\n'),
    ...(place ? { place: [place.name, place.addr].filter((x, i, l) => x && l.indexOf(x) === i).join(', '), at: [place.lat, place.lon] as [number, number] } : {}),
  }
}
/** Everything the address holds now, as its maker would see it. */
function datesOf(uid: string, ws: string, v: View | undefined, only: boolean, origin: string): Dates | null {
  const env = { ...envFor(ws, uid), tz: wsTz(ws) }, ar = env.lang === 'ar', has = (r: Row, who: Prop[]) => who.some((p) => (r.props[p.id] as string[] | undefined)?.includes?.(uid))
  env.now = toWall(Date.now(), env.tz)
  let l: CalEvent[] = [], mine = 0, who = false, name = ar ? `مواعيدي في ${wss.get(ws)!.name}` : `My dates in ${wss.get(ws)!.name}`
  if (v) {
    const d = openDb(v.db, uid), props = d.db.props, date = props.find((p) => p.id === v.cfg.dateProp) || props.find((p) => p.type === 'date')
    if (!date) return null
    const end = v.type === 'timeline' ? props.find((p) => p.id === v.cfg.endProp && p.id !== date.id) : undefined, me = props.filter((p) => p.type === 'person')
    const show = under(v, props, new Set([date.id, end?.id || ''])), title = pages.get(v.db)!.title || (ar ? 'من غير عنوان' : 'Untitled')
    who = me.length > 0
    for (const r of rowsIn({ filter: v.cfg.filter, quick: v.cfg.quick }, props, d.rows, env)) { const e = eventOf(r, props, date, end, show, env, origin), my = has(r, me); if (!e) continue; if (my) mine++; if (my || !only) l.push(e) }
    name = [only ? (ar ? 'اللي باسمي' : 'Mine') : '', v.name, title].filter(Boolean).join(' · ')
  } else {
    const calc = new Calc(env)
    for (const t of given(uid, ws)) {
      const date = t.props.find((p) => p.type === 'date')
      if (!date || !mayLeave(t.page)) continue
      const show = under(undefined, t.props, new Set([date.id, ...t.props.filter((p) => p.type === 'person').map((p) => p.id)]))
      for (const p of t.rows) { const e = eventOf(rowOut(p, calc, t.hide), t.props, date, undefined, show, env, origin, t.page.title); if (e) l.push(e) }
    }
    mine = l.length
  }
  const from = Date.now() - OLD
  l = l.filter((e) => e.e >= from && e.s < 253e12).sort((a, b) => a.s - b.s)
  return { name, events: l.slice(0, MOST), mine, who }
}

function state(c: Ctx, v: View | undefined, ws: string) {
  const why = shut(c.uid, ws, v)
  if (why === 'no_access') throw new Deny('no_access')
  const r = get<CalRow>('SELECT * FROM cals WHERE by=? AND ws=? AND view=?', c.uid, ws, v?.id || ''), d = datesOf(c.uid, ws, v, false, c.origin)
  return { why: why || (d ? null : 'no_date'), n: d?.events.length || 0, mine: d?.mine || 0, who: !!d?.who, link: r ? { id: r.id, url: urlOf(c.origin, r.id), mine: !!r.mine, seen: r.seen, ct: r.ct } : null }
}
/** What the address is for: a view, or everything with the person's name in one workspace. */
const what = (a: any): { v?: View; ws: string } => { if (!a.view) return { ws: str(a.ws, 40) }; const v = views.get(str(a.view, 40)), p = v && pages.get(v.db); if (!p) throw new Deny('not_found', 404); return { v, ws: p.ws } }
def({
  'cal.get': (c, a) => { const { v, ws } = what(a); return state(c, v, ws) },
  /** Makes the address, or changes what an address made earlier holds. */
  'cal.put': (c, a) => {
    const { v, ws } = what(a), s = state(c, v, ws)
    if (s.why) throw new Deny(s.why, 400)
    limit('cal.put:' + c.uid, 120, 3600000)
    if (s.link) run('UPDATE cals SET mine=? WHERE id=?', v && a.mine ? 1 : null, s.link.id)
    else { run('INSERT INTO cals(id,ws,view,by,mine,ct) VALUES(?,?,?,?,?,?)', newId(), ws, v?.id || '', c.uid, v && a.mine ? 1 : null, Date.now()); audit(c, ws, 'cal.make', v?.db || null, { view: v?.name || undefined }) }
    return state(c, v, ws)
  },
  'cal.stop': (c, a) => {
    const r = get<CalRow>('SELECT * FROM cals WHERE id=?', str(a.id, 40))
    if (!r) return { ok: true }
    if (r.by !== c.uid && !isAdmin(c.uid, r.ws)) throw new Deny('no_access')
    run('DELETE FROM cals WHERE id=?', r.id)
    audit(c, r.ws, 'cal.stop', views.get(r.view)?.db || null, r.by === c.uid ? null : { of: r.by })
    return { ok: true }
  },
  /** The admins see everyone's, without the addresses, and can stop them. */
  'cal.list': (c, a) => {
    const ws = str(a.ws, 40)
    if (!roleIn(c.uid, ws)) throw new Deny('no_access')
    return all<CalRow>('SELECT * FROM cals WHERE ws=? ORDER BY ct DESC', ws).filter((r) => r.by === c.uid || isAdmin(c.uid, ws)).map((r) => {
      const v = views.get(r.view), p = v && pages.get(v.db), open = p && !inTrash(p.id) && can(levelFor(c.uid, p.id, { link: true }), 'view')
      return { id: r.id, by: r.by, ct: r.ct, seen: r.seen, mine: !!r.mine, me: !r.view, name: open ? v.name : '', type: v?.type, page: open ? lite(p) : null, off: !!shut(r.by, ws, v) }
    })
  },
})

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
export function calRoutes(app: Express, k: { wrap: (f: (req: Request, res: Response) => any) => any; originOf: (r: any) => string }) {
  app.get('/cal/:file', k.wrap((req: Request, res: Response) => {
    const m = /^([0-9a-z]+)-([\w-]+)\.ics$/.exec(String(req.params.file)), r = m && get<CalRow>('SELECT * FROM cals WHERE id=?', m[1])
    if (!r || !same(m[2], keyOf(r.id))) { limit('cal?:' + req.ip, 60, 600000); throw new Deny('not_found', 404) }
    limit('cal:' + r.id, 120, 600000)
    const v = r.view ? views.get(r.view) : undefined, origin = k.originOf(req)
    const d = (r.view && !v) || shut(r.by, r.ws, v) ? null : datesOf(r.by, r.ws, v, !!r.mine, origin)
    if (!d) throw new Deny('not_found', 404)
    if (Date.now() - (r.seen || 0) > 60000) run('UPDATE cals SET seen=? WHERE id=?', Date.now(), r.id)
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8')
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(safeName(d.name) || 'calendar')}.ics`)
    res.setHeader('Cache-Control', 'private, max-age=300')
    res.setHeader('X-Robots-Tag', 'noindex')
    res.send(writeIcs({ name: d.name, host: new URL(origin).hostname, events: d.events }))
  }))
}
