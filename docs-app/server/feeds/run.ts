// Keeps tables that come from somewhere else up to date: their columns, their options and their rows.
import { createHash } from 'node:crypto'
import { generateNKeysBetween } from 'fractional-indexing'
import type { Prop, PropType } from '../../shared/types.ts'
import type { FeedConf, FeedKey, FeedKind, FeedRun } from '../../shared/feeds.ts'
import { DAY } from '../../shared/dates.ts'
import { fold } from '../../shared/engine.ts'
import { statusGroup } from '../../shared/guess.ts'
import { all, get, js, newId, run, tx } from '../db.ts'
import { can, Deny, levelFor } from '../access.ts'
import { dbs, inTrash, kids, pages, propNew, roles, saveDb, savePage, saveView, users, views, type DbRec, type PRec } from '../store.ts'
import { hooks, makePage } from '../pages.ts'
import { cleanVal, fromFeed, nextColor, setVals } from '../data.ts'
import type { Ctx } from '../rpc.ts'
import { conns, dbChanged, filling, send, touch, viewsChanged } from '../rt.ts'
import { wsLang, wsTz } from '../compute.ts'
import { indexTitle } from '../docs.ts'
import { notify } from '../notify.ts'
import { pause } from '../import/book.ts'
import { unseal } from '../seal.ts'
import { FeedErr, fit, textOf, type Choice, type Field, type Haul, type Rec, type Source } from './kit.ts'
import { json, sheet } from './table.ts'
import { calendar } from './cal.ts'
import { github, jira, notion, sprint, tasks } from './apps.ts'
import { pair } from './pair.ts'

export const SOURCES: Record<FeedKind, Source> = { sheet, calendar, github, jira, notion, sprint, tasks, json }

/* ---------- what is remembered about a source ---------- */
export type Seen = Omit<Field, 'opts'>
export interface FeedMap {
  /** The column each field of the source fills here. Nothing means the field is left out. */
  cols: Record<string, string | null>
  /** The option that stands for each word of the source, by column, so renaming an option here changes nothing for the source. */
  opts: Record<string, Record<string, string>>
  /** The fields the source had the last time, in its own order. */
  seen: Seen[]
  /** Which sheet they were read from. */
  from?: string
}
export const sheetOf = (c: FeedConf) => JSON.stringify([c.url, c.tab])
export interface Feed { id: string; db: string; ws: string; kind: FeedKind; conf: FeedConf; secret: string | null; by: string | null; every: number; next: number | null; last: number | null; whole: number | null; err: string | null; detail: string | null; fails: number; map: FeedMap; mark: string | null; log: FeedRun[]; ct: number; et: number }
const out = (r: any): Feed => ({ ...r, conf: js(r.conf, {}), map: { cols: {}, opts: {}, seen: [], ...js(r.map, {}) }, log: js(r.log, []) })
export const feedOf = (db: string): Feed | null => { const r = get('SELECT * FROM feeds WHERE db=?', db); return r ? out(r) : null }
const feedBy = (id: string): Feed | null => { const r = get('SELECT * FROM feeds WHERE id=?', id); return r ? out(r) : null }
export const saveMap = (f: Feed) => run('UPDATE feeds SET map=?,conf=? WHERE id=?', JSON.stringify(f.map), JSON.stringify(f.conf), f.id)

/* ---------- the queue: two readings at a time ---------- */
interface Job { id: string; db: string; hand: boolean; force: boolean; stop: boolean; go: boolean; done: Promise<void>; end: () => void }
const jobs = new Map<string, Job>(), line: Job[] = []
let going = 0
/** Reads a source as soon as there is room. Asked for twice, it is read once. */
export function readSoon(f: Pick<Feed, 'id' | 'db'>, o: { hand?: boolean; force?: boolean } = {}): Promise<void> {
  const was = jobs.get(f.id)
  if (was && !was.go) { was.hand ||= !!o.hand; was.force ||= !!o.force; return was.done }
  // Something about the table changed while it was being filled, so what is under way is no longer right.
  if (was && o.force) { was.stop = true; return was.done.then(() => readSoon(f, o)) }
  if (was) return was.done
  let end = () => {}
  const j: Job = { id: f.id, db: f.db, hand: !!o.hand, force: !!o.force, stop: false, go: false, done: new Promise<void>((ok) => { end = ok }), end: () => end() }
  jobs.set(f.id, j)
  if (o.hand || o.force) line.unshift(j); else line.push(j)
  filling.set(f.db, 0); dbChanged(f.db)
  pump()
  return j.done
}
function pump() {
  while (going < 2 && line.length) {
    const j = line.shift()!
    going++; j.go = true
    work(j).catch((e) => console.error('feed', e)).finally(() => { going--; jobs.delete(j.id); filling.delete(j.db); dbChanged(j.db); j.end(); pump() })
  }
}
/** Stops a reading that is waiting or under way. */
export async function halt(id: string) {
  const j = jobs.get(id)
  if (!j) return
  j.stop = true
  await j.done
}
const told = new Map<string, number>()
function step(db: string, n: number) {
  filling.set(db, n)
  const now = Date.now()
  if (now - (told.get(db) || 0) < 400) return
  told.set(db, now)
  for (const c of conns) if (c.watch.has(db)) send(c, { t: 'feed', db, n })
}

/* ---------- one reading ---------- */
/** Trouble that waiting does not mend: somebody has to change something. */
const HARD = new Set(['feed_auth', 'feed_none', 'feed_url', 'feed_format', 'feed_tab', 'feed_id', 'feed_off', 'feed_refused', 'feed_repo', 'feed_header', 'sheet_private', 'cal_private', 'cal_format', 'github_none', 'jira_query', 'jira_email', 'jira_scope'])
const MIN = 60_000
async function work(j: Job) {
  const t0 = Date.now(), f = feedBy(j.id), d = f && dbs.get(f.db)
  if (!f || !d || j.stop) return
  if (inTrash(f.db)) { run('UPDATE feeds SET next=? WHERE id=?', t0 + f.every * MIN, f.id); return }
  const stopped = () => j.stop || !dbs.has(f.db), log = (r: Omit<FeedRun, 'at' | 'ms'>) => JSON.stringify([{ at: t0, ms: Date.now() - t0, ...(j.hand ? { hand: true } : {}), ...r }, ...f.log].slice(0, 30))
  try {
    const key = f.secret ? unseal<FeedKey>(f.secret) : {}
    if (!key) throw new FeedErr('feed_auth')
    // Once a day everything is read, to find what has left the source. In between, only the news.
    const whole = !f.last || j.force || !f.mark || !f.whole || t0 - f.whole > (j.hand ? 10 * MIN : DAY)
    const h = await SOURCES[f.kind].read({ ws: f.ws, uid: f.by || '', tz: wsTz(f.ws), ar: wsLang(f.ws) !== 'en', conf: f.conf, key, mark: whole ? undefined : f.mark!, known: f.map.seen.map((s) => s.key), want: Object.keys(f.map.cols).filter((k) => f.map.cols[k]), step: (n) => step(f.db, n), stopped })
    // Somebody changed the settings while the source was answering. Another reading follows with the new ones.
    if (stopped() || get('SELECT et FROM feeds WHERE id=?', f.id)?.et !== f.et) return
    f.map = feedBy(f.id)!.map
    const did = await fill(f, h, { first: !f.last, force: j.force, stopped })
    if (!did) return
    run('UPDATE feeds SET last=?,next=?,whole=?,mark=?,err=NULL,detail=NULL,fails=0,log=? WHERE id=?', t0, t0 + f.every * MIN, h.all ? t0 : f.whole, h.mark ?? f.mark, log({ ...did, ...(h.miss ? { miss: h.miss } : {}) }), f.id)
    const now = dbs.get(f.db)!
    now.settings.sync = { kind: f.kind, every: f.every, at: t0, ...(open(f, h) ? { link: open(f, h) } : {}), ...(f.conf.keep ? { keep: true } : {}) }
    saveDb(now)
  } catch (e: any) {
    if (stopped() || !feedBy(f.id)) return
    if (!(e instanceof Deny)) console.error('feed', f.kind, e)
    const code = e instanceof Deny ? e.code : 'feed_failed', later = e instanceof FeedErr ? e.until : undefined, calm = code === 'feed_limit' && !!later
    if (code === 'stopped') return
    const fails = f.fails + (calm ? 0 : 1), hard = HARD.has(code), now = Date.now()
    // It is asked again by itself, less and less often, and after some weeks only when somebody presses the button.
    const next = calm ? Math.min(now + DAY, Math.max(now + MIN, later!)) : fails > 100 ? null : now + (hard ? (fails > 5 ? 360 : 60) : Math.min(360, 5 * 3 ** (fails - 1))) * MIN
    run('UPDATE feeds SET next=?,err=?,detail=?,fails=?,log=? WHERE id=?', next, code, e.detail?.slice(0, 500) || null, fails, log({ err: code }), f.id)
    const cur = dbs.get(f.db)
    if (cur) { cur.settings.sync = { ...(cur.settings.sync || { kind: f.kind, every: f.every }), ...(calm ? {} : { err: code }) }; saveDb(cur) }
    if (f.by && f.last && !j.hand && fails === (hard ? 1 : 3) && can(levelFor(f.by, f.db), 'view')) notify(f.by, { kind: 'feed', page: f.db, by: null, data: { err: code, src: f.kind } })
  }
}
/** Where a click on the source's name goes. A sheet opens in full for whoever has its address, so that is not handed to every reader of the table. */
const open = (f: Feed, h: Haul) => (h.link && !['sheet', 'json', 'calendar'].includes(f.kind) ? h.link : undefined)

/* ---------- columns ---------- */
/** A new column for a field of the source. */
export function colFor(d: Pick<DbRec, 'props'>, x: Pick<Seen, 'key' | 'type' | 'fmt'>, name: string): Prop {
  let n = name.trim().slice(0, 200) || x.key.slice(0, 200)
  for (let i = 1, base = n; d.props.some((p) => p.name === n); i++) n = `${base} ${i}`
  return propNew(x.type, n, { ...(['select', 'multi', 'status'].includes(x.type) ? { opts: [] } : {}), ...(x.type === 'number' && x.fmt ? { num: { fmt: x.fmt } } : {}), sync: x.key })
}
/** A column that joins later stands where it stands at the source: after the nearest one before it that is here too, or else right after the row's name. */
export function seat(d: DbRec, m: FeedMap, keys: string[], key: string, n: Prop) {
  const has = (id?: string | null) => !!id && d.props.some((p) => p.id === id)
  const mate = keys.slice(0, Math.max(0, keys.indexOf(key))).reverse().map((k) => m.cols[k]).find(has) || d.props.find((p) => p.type === 'title')!.id
  d.props.splice(d.props.findIndex((p) => p.id === mate) + 1, 0, n)
  m.cols[key] = n.id
  for (const v of views.values()) if (v.db === d.id && v.cfg.order?.includes(mate)) { const o = [...v.cfg.order]; o.splice(o.indexOf(mate) + 1, 0, n.id); v.cfg.order = o; saveView(v); viewsChanged(v.owner, v.db) }
}
/** Headers written differently since last time, new name first. It is the same column when everything around it stayed in place, on the same sheet. */
function renamed(f: Feed, h: Haul): Map<string, string> {
  const old = f.map.seen.map((s) => s.key), now = h.fields.map((x) => x.key), have = new Set(now), out = new Map<string, string>()
  if (h.ordered && !h.sparse && old.length === now.length && (f.map.from ?? sheetOf(f.conf)) === sheetOf(f.conf)) now.forEach((k, i) => { const was = old[i]; if (k !== was && !have.has(was) && !old.includes(k) && was in f.map.cols) out.set(k, was) })
  return out
}
function columns(f: Feed, d: DbRec, h: Haul, ar: boolean, moved: Map<string, string>): boolean {
  const m = f.map, have = new Set(h.fields.map((x) => x.key))
  const prop = (id: string | null | undefined) => (id ? d.props.find((p) => p.id === id) : undefined)
  let dirty = false
  for (const [k, was] of moved) {
    m.cols[k] = m.cols[was]; delete m.cols[was]
    const p = prop(m.cols[k])
    if (p) { if (p.name === was && !d.props.some((q) => q.name === k)) p.name = k; p.sync = k; dirty = true }
  }
  // A column that was removed here and brought back with undo takes its place again.
  for (const p of d.props) if (p.sync && m.cols[p.sync] !== p.id) { if (have.has(p.sync) && !prop(m.cols[p.sync])) m.cols[p.sync] = p.id; else delete p.sync; dirty = true }
  for (const x of h.fields) {
    const id = m.cols[x.key], p = prop(id)
    if (p) { if (p.sync !== x.key) { p.sync = x.key; dirty = true } }
    else if (id !== undefined || x.off || x.type === 'title' || f.conf.grow === false || d.props.length >= 500) m.cols[x.key] = null
    else { seat(d, m, h.fields.map((q) => q.key), x.key, colFor(d, x, x.name[ar ? 0 : 1])); dirty = true }
  }
  // What the source no longer has stays here as it was, and can be changed by hand from now on.
  if (!h.sparse) for (const k in m.cols) if (!have.has(k)) { const p = prop(m.cols[k]); if (p?.sync) { delete p.sync; dirty = true } }
  const was = new Map(m.seen.map((s) => [s.key, s]))
  // Which of day and month comes first was settled at the start, and one odd day later does not turn it around.
  m.seen = [...h.fields.map(({ opts: _o, ...x }): Seen => { const w = was.get(x.key); return w && m.cols[x.key] ? { ...x, type: w.type, ...(w.order ? { order: w.order } : {}) } : x }), ...(h.sparse ? m.seen.filter((s) => !have.has(s.key)) : [])]
  m.from = sheetOf(f.conf)
  return dirty
}

/* ---------- rows ---------- */
interface Entry { key: string; page: string; n: number | null; sig: string | null; cells: string | null; at: number | null; gone: number | null }
/** Puts a reading into the table. Gives nothing when it was stopped on the way. */
async function fill(f: Feed, h: Haul, o: { first: boolean; force: boolean; stopped: () => boolean }): Promise<Omit<FeedRun, 'at' | 'ms'> | null> {
  const { ws, db } = f, d = dbs.get(db)!, ar = wsLang(ws) !== 'en', tz = wsTz(ws), m = f.map
  const moved = renamed(f, h), rows = keyed(f, h, moved)
  let dirty = columns(f, d, h, ar, moved)
  const live = () => Object.entries(m.cols).flatMap(([k, id]) => { const p = id ? dbs.get(db)?.props.find((q) => q.id === id) : null; return p?.sync === k ? [{ k, p, order: m.seen.find((s) => s.key === k)?.order }] : [] })
  const cols = live()

  /* Which row here is which row there. */
  const had = new Map(all<Entry>('SELECT key,page,n,sig,cells,at,gone FROM feed_rows WHERE feed=? ORDER BY n', f.id).map((e) => [e.key, e]))
  const flat = !!h.ids, cellsOf = (r: Rec) => { const c: Record<string, string> = {}; for (const x of h.fields) { const t = textOf(r.v[x.key], ar).slice(0, 200); if (t) c[x.key] = t } return c }
  const cells = flat ? rows.map(cellsOf) : []
  if (flat && (h.loose || o.force)) {
    // With no column that names the rows, or a newly chosen one, they are told apart by what they say.
    const olds = [...had.values()], alive = olds.filter((e) => !e.gone), title = Object.keys(m.cols).find((k) => m.cols[k] === 'title') || ''
    if (h.loose || !rows.some((r) => had.has(r.key))) {
      const left = new Map(olds.filter((e) => e.gone && e.cells).map((e) => [e.cells!, e])), found = pair(alive.map((e) => ({ key: e.key, cells: js(e.cells, {}) })), cells, title), next = new Map<string, Entry>()
      rows.forEach((r, i) => {
        const back = found[i] ? undefined : left.get(JSON.stringify(cells[i])), e = found[i] ? had.get(found[i]!) : back
        if (back) left.delete(back.cells!)
        const key = h.loose ? e?.key || newId(12) : r.key
        if (e) { had.delete(e.key); next.set(key, { ...e, key }) }
        if (e && e.key !== key) run('UPDATE OR REPLACE feed_rows SET key=? WHERE feed=? AND key=?', key, f.id, e.key)
        r.key = key
      })
      for (const [k, e] of next) had.set(k, e)
    }
  }

  /* Words become options, and options are added in one go before any row is written. */
  const said = new Map(h.fields.map((x) => [x.key, x.opts] as [string, Choice[] | undefined])), known = new Map<string, string | null>()
  const opt = (x: Prop, word: string): string | null => {
    const w = word.slice(0, 200), at = x.id + '\u0000' + w, hit = known.get(at)
    if (hit !== undefined) return hit
    const p = dbs.get(db)?.props.find((q) => q.id === x.id), tie = (m.opts[x.id] ||= {})
    let id: string | null = null
    if (p) {
      const now = p.opts?.find((q) => q.id === tie[w]) || p.opts?.find((q) => fold(q.name) === fold(w))
      if (now) id = now.id
      else if ((p.opts?.length || 0) < 1000) {
        const c = said.get(p.sync || '')?.find((q) => q.name === word)
        id = newId(6)
        p.opts = [...(p.opts || []), { id, name: w, color: c?.color && c.color !== 'default' ? c.color : nextColor(p.opts), ...(p.type === 'status' ? { group: c?.group || statusGroup(w) } : {}) }]
        dirty = true
      }
      if (id && tie[w] !== id) { tie[w] = id; dirty = true }
    }
    known.set(at, id)
    return id
  }
  // The options the source lists come in its own order, used or not.
  for (const { k, p } of cols) if (['select', 'multi', 'status'].includes(p.type)) for (const c of said.get(k) || []) opt(p, c.name)
  const people = [...(roles.get(ws)?.keys() || [])].map((u) => users.get(u)!).filter(Boolean), byMail = new Map(people.map((u) => [u.email.toLowerCase(), u.id])), byName = new Map(people.map((u) => [fold(u.name).trim(), u.id]))
  const who = (s: string) => { const [name, mail] = s.split('\u0001'); return (mail && byMail.get(mail)) || byMail.get(name.trim().toLowerCase()) || byName.get(fold(name).trim()) || null }
  const sigOf = (r: Rec) => createHash('sha1').update(JSON.stringify(cols.map((c) => [c.p.id, r.v[c.k] ?? null]))).digest('base64url')

  const todo: { r: Rec; i: number; sig: string; e?: Entry; p?: PRec; vals: Record<string, any> }[] = [], met = new Set<string>()
  const at: (PRec | null)[] = []
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], e = had.get(r.key), p = e ? pages.get(e.page) : undefined, ok = p && p.parent === db ? p : undefined, sig = sigOf(r)
    met.add(r.key); at.push(ok || null)
    if (ok && !e!.gone && !ok.trashed && !o.force && e!.sig === sig) continue
    const vals: Record<string, any> = {}
    for (const c of cols) { const v = fit(c.p, r.v[c.k], { tz, ar, order: c.order, opt, who }); if (c.p.type === 'title') vals.title = v ?? ''; else vals[c.p.id] = v }
    todo.push({ r, i, sig, e, p: ok, vals })
    if (i % 400 === 399) { await pause(); if (o.stopped()) return null }
  }
  if (o.stopped()) return null
  if (dirty) { saveDb(d); dbChanged(db) }
  saveMap(f)

  /* Rows that are here already. */
  const c: Ctx = { uid: '', ip: '', ua: '', via: 'feed', app: f.kind, origin: '', ...(f.by ? { host: f.by } : {}) }
  const olds = todo.filter((t) => t.p), news = todo.filter((t) => !t.p), mute = olds.length > 200
  const put = (t: (typeof todo)[number], page: string) => run('INSERT INTO feed_rows(feed,key,page,n,sig,cells,at,gone) VALUES(?,?,?,?,?,?,?,NULL) ON CONFLICT(feed,key) DO UPDATE SET page=excluded.page,n=excluded.n,sig=excluded.sig,cells=excluded.cells,at=excluded.at,gone=NULL', f.id, t.r.key, page, t.i, t.sig, flat ? JSON.stringify(cells[t.i]) : null, t.r.at ?? null)
  let add = 0, set = 0, gone = 0, back = 0
  for (let k = 0; k < olds.length; k += 50) {
    tx(() => {
      for (const t of olds.slice(k, k + 50)) {
        const p = t.p!
        if (!pages.has(p.id)) continue
        const lost = !!p.trashed
        if (lost) { p.trashed = null; p.tby = null; savePage(p); indexTitle(p); touch(p.id); back++ }
        if (setVals(p, t.vals, c, { sync: true, quiet: o.first, mute, noShift: true }) && !lost) set++
        put(t, p.id)
      }
    })
    await pause()
    if (o.stopped()) return null
  }

  /* New rows, each beside the row it follows at the source. */
  if (news.length) {
    const list = kids(db), where = new Map(list.map((p, i) => [p.id, i])), spots = new Map<PRec | null, typeof news>()
    let after: PRec | null = null, n = 0
    for (let i = 0; i < rows.length; i++) {
      if (at[i] && !at[i]!.trashed) after = at[i]
      else if (news[n]?.i === i) { const k = h.ordered || o.first ? after : null, l = spots.get(k); if (l) l.push(news[n]); else spots.set(k, [news[n]]); n++ }
    }
    const pos = new Map<(typeof news)[number], string>()
    for (const [a, l] of spots) {
      const i = a ? where.get(a.id) ?? list.length - 1 : -1
      // The first filling, and rows at the head of a list that is not in order, go before everything; the rest follow their neighbour.
      let keys: string[]
      try { keys = generateNKeysBetween(list[i]?.pos || null, list[i + 1]?.pos || null, l.length) } catch { keys = generateNKeysBetween(list[list.length - 1]?.pos || null, null, l.length) }
      l.forEach((t, x) => pos.set(t, keys[x]))
    }
    for (let k = 0; k < news.length; k += 50) {
      const made: PRec[] = []
      tx(() => {
        const cur = dbs.get(db)!
        for (const t of news.slice(k, k + 50)) {
          const props: Record<string, any> = {}
          for (const id in t.vals) { const x = id === 'title' ? null : cur.props.find((q) => q.id === id), v = x ? cleanVal(x, t.vals[id], cur) : null; if (v != null && v !== false) props[id] = v }
          for (const x of cur.props) if (x.type === 'status' && !x.sync) { const q = x.opts?.find((y) => (y as any).def) || x.opts?.find((y) => y.group === 'todo'); if (q) props[x.id] = q.id }
          const p = makePage(null, { ws, parent: db, title: t.vals.title || '', props, pos: pos.get(t), num: cur.next++, ct: t.r.ct, et: t.r.et })
          put(t, p.id); made.push(p); add++
        }
        run('UPDATE dbs SET next=? WHERE id=?', cur.next, db)
      })
      for (const p of made) { touch(p.id); if (!o.first) hooks.added(p, c) }
      step(db, add)
      await pause()
      if (o.stopped()) return null
    }
  }

  /* Rows that have left the source. An empty answer is taken for trouble there, never for an order to clear the table. */
  if (h.all && !h.cut && (rows.length || h.sure)) {
    const lost = [...had.values()].filter((e) => !e.gone && !met.has(e.key) && (h.from == null || e.at == null || e.at >= h.from))
    for (let k = 0; k < lost.length; k += 50) {
      tx(() => {
        for (const e of lost.slice(k, k + 50)) {
          const p = pages.get(e.page)
          run('UPDATE feed_rows SET gone=? WHERE feed=? AND key=?', Date.now(), f.id, e.key)
          if (!p || p.trashed || p.parent !== db) continue
          gone++
          if (f.conf.keep) continue
          p.trashed = Date.now(); p.tby = null
          savePage(p); indexTitle(p); touch(p.id)
        }
      })
      await pause()
      if (o.stopped()) return null
    }
  }
  // Where each row stands at the source, for matching them the next time.
  if (flat) tx(() => rows.forEach((r, i) => { const e = had.get(r.key); if (e && e.n !== i) run('UPDATE feed_rows SET n=? WHERE feed=? AND key=?', i, f.id, r.key) }))
  return { ...(add ? { add } : {}), ...(set ? { set } : {}), ...(gone ? { gone } : {}), ...(back ? { back } : {}) }
}
/** Each row once, under its own name. */
function keyed(f: Feed, h: Haul, moved: Map<string, string>): Rec[] {
  if (h.ids && f.conf.id && h.loose) {
    // The column that names the rows has another header now, or is gone.
    const to = [...moved].find(([, was]) => was === f.conf.id)?.[0]
    if (!to) throw new FeedErr('feed_id', { detail: f.conf.id })
    f.conf.id = to; h.loose = false
    const seen = new Map<string, number>()
    h.rows.forEach((r, n) => { const k = String(r.v[to] ?? '').trim() || 'row ' + n, c = (seen.get(k) || 0) + 1; seen.set(k, c); r.key = (c > 1 ? `${k} #${c}` : k).slice(0, 400) })
  }
  if (h.loose) return h.rows
  const seen = new Set<string>()
  return h.rows.filter((r) => !!r.key && !seen.has(r.key) && !!seen.add(r.key))
}

/* ---------- for the rest of the app ---------- */
fromFeed.can = (db, id) => { const f = feedOf(db), s = f?.map.seen.find((x) => f.map.cols[x.key] === id); return s ? [s.type, ...(s.can || [])] as PropType[] : [] }
fromFeed.again = (db) => { const f = feedOf(db); if (f) readSoon(f, { force: true }) }

/** Reads every source whose time has come. */
export function feedTick(now = Date.now()) { for (const r of all<Pick<Feed, 'id' | 'db'>>('SELECT id,db FROM feeds WHERE next<=? ORDER BY next LIMIT 50', now)) if (dbs.has(r.db)) readSoon(r); else drop(r.id) }
/** Forgets a source. The table and everything in it stays. */
export function drop(id: string) { tx(() => { run('DELETE FROM feed_rows WHERE feed=?', id); run('DELETE FROM feeds WHERE id=?', id) }) }
export function feedBoot() { setInterval(() => { try { feedTick() } catch (e) { console.error('feeds', e) } }, +(process.env.FEED_TICK || 20000)).unref() }
