// What the screens ask for: connecting a source, seeing what it holds, and looking after the table it fills.
import type { Icon, Prop, PropType, ViewCfg, ViewType } from '../../shared/types.ts'
import { EVERY, FEEDS, type FeedCol, type FeedConf, type FeedKey, type FeedKind, type FeedLook } from '../../shared/feeds.ts'
import { get, all, newId, run, tx } from '../db.ts'
import { can, Deny, levelFor, need, needRole } from '../access.ts'
import { dbs, inTrash, pages, saveDb, users } from '../store.ts'
import { target } from '../pages.ts'
import { dropProps } from '../data.ts'
import { arr, audit, bad, def, limit, methods, obj, oneOf, optStr, str, type Ctx } from '../rpc.ts'
import { dbChanged, filling, rowsStale } from '../rt.ts'
import { wsLang, wsTz } from '../compute.ts'
import { seal, unseal } from '../seal.ts'
import { FeedErr, textOf, whenOf, type Ask, type Field, type Haul, type Raw } from './kit.ts'
import { have } from './apps.ts'
import { colFor, drop, feedOf, halt, readSoon, saveMap, seat, SOURCES, type Feed, type FeedMap } from './run.ts'

const askOf = (c: Ctx, ws: string, conf: FeedConf, key: FeedKey): Ask => ({ ws, uid: c.uid, tz: wsTz(ws), ar: wsLang(ws) !== 'en', conf, key })
const keyIn = (k: any): FeedKey => ({ ...(k?.token ? { token: str(k.token, 4000).trim() } : {}), ...(Array.isArray(k?.urls) ? { urls: arr(k.urls, 10).map((u) => String(u || '').slice(0, 3000)) } : {}) })
const typed = (k: FeedKey) => !!k.token || !!k.urls?.some((u) => u.trim())
/** The words behind a refusal reach the screen too, because only the source knows what it did not like. */
const heard = async <T>(f: () => Promise<T>): Promise<T | { err: string; detail?: string }> => { try { return await f() } catch (e: any) { if (e instanceof FeedErr) return { err: e.code, ...(e.detail ? { detail: e.detail } : {}) }; throw e } }

/* ---------- a look before anything is made ---------- */
interface Kept { uid: string; ws: string; kind: FeedKind; conf: FeedConf; key: FeedKey; h: Omit<Haul, 'rows'>; at: number }
const looks = new Map<string, Kept>()
const HALF = 30 * 60_000
const natural = (x: Field): PropType => (x.type === 'title' ? 'text' : x.type)
const show = (x: Field, raw: Raw, a: Ask) => { const d = x.type === 'date' ? whenOf(raw, { tz: a.tz, order: x.order }) : null; return (d ? textOf(d, a.ar) : textOf(raw, a.ar)).replace(/\s+/g, ' ').slice(0, 140) }
async function look(a: Ask, kind: FeedKind): Promise<{ h: Haul; out: FeedLook }> {
  const h = await SOURCES[kind].read({ ...a, peek: true })
  const cols = h.fields.map((x): FeedCol => { const l = h.rows.slice(0, 200).map((r) => show(x, r.v[x.key], a)).filter(Boolean); return { key: x.key, name: x.name[a.ar ? 0 : 1], type: x.off ? 'skip' : x.type, can: [...new Set([natural(x), ...(x.can || [])])], sample: [...new Set(l)].slice(0, 3), ...(x.low ? { low: true } : {}), ...(x.fmt ? { fmt: x.fmt } : {}), ...(x.order ? { order: x.order } : {}) } })
  return { h, out: { title: h.title, n: h.rows.length, ...(h.more ? { more: true } : {}), ...(h.cut ? { cut: true } : {}), ...(h.total == null ? {} : { total: h.total }), cols, top: h.rows.slice(0, 6).map((r) => h.fields.map((x) => show(x, r.v[x.key], a))), ...(h.ids ? { ids: h.ids, id: h.id ?? '' } : {}), ...(h.tabs && h.tabs.length > 1 ? { tabs: h.tabs, tab: h.tab } : {}) } }
}

/* ---------- the table a source starts with ---------- */
const ICON: Record<FeedKind, Icon> = { sheet: { t: 'icon', v: 'table', c: 'green' }, calendar: { t: 'icon', v: 'calendar-days', c: 'blue' }, github: { t: 'icon', v: 'git-branch', c: 'purple' }, jira: { t: 'icon', v: 'kanban', c: 'blue' }, notion: { t: 'icon', v: 'notebook', c: 'gray' }, sprint: { t: 'icon', v: 'rocket', c: 'blue' }, tasks: { t: 'icon', v: 'list-checks', c: 'orange' }, json: { t: 'icon', v: 'code', c: 'purple' } }
function viewsFor(kind: FeedKind, props: Prop[], low: string[]): { type: ViewType; cfg: ViewCfg }[] {
  const at = (...k: string[]) => k.map((q) => props.find((p) => p.sync === q)?.id).find(Boolean), some = (...k: string[]) => k.map((q) => at(q)).filter((q): q is string => !!q)
  const table = (more: ViewCfg = {}) => ({ type: 'table' as const, cfg: { ...(low.length ? { hidden: low } : {}), ...more } })
  if (kind === 'calendar') { const when = at('when'); return when ? [{ type: 'calendar', cfg: { dateProp: when, shown: some('where') } }, table({ sorts: [{ p: when, d: 'asc' }] })] : [table()] }
  if (kind === 'sheet' || kind === 'json') return [table()]
  const state = at('state', 'status') || props.find((p) => p.type === 'status')?.id, due = at('due', 'due_on') || (kind === 'notion' ? props.find((p) => p.type === 'date')?.id : undefined)
  return [
    table(kind === 'github' && at('upd') ? { sorts: [{ p: at('upd')!, d: 'desc' }] } : kind === 'tasks' && due ? { sorts: [...(at('done') ? [{ p: at('done')!, d: 'asc' as const }] : []), { p: due, d: 'asc' }] } : {}),
    ...(state ? [{ type: 'board' as const, cfg: { group: { p: state }, shown: kind === 'notion' ? props.filter((p) => p.id !== state && ['select', 'multi', 'date', 'person'].includes(p.type)).slice(0, 4).map((p) => p.id) : some('kind', 'type', 'who', 'assignee', 'assignees', 'prio', 'priority', 'importance', 'due', 'due_on', 'labels') } }] : []),
    ...(due ? [{ type: 'calendar' as const, cfg: { dateProp: due, shown: some('who', 'assignee') } }] : []),
  ]
}

/* ---------- rights ---------- */
function mine(c: Ctx, id: any, lvl: 'content' | 'edit' = 'edit'): Feed {
  const p = need(c.uid, str(id, 40), lvl), f = feedOf(p.id)
  if (!f) throw new Deny('not_found', 404)
  return f
}
/** What a source is read for is read with somebody's own key, so only that person says what else it may bring. */
const owner = (c: Ctx, f: Feed) => { if (f.by !== c.uid) throw new Deny('feed_not_yours') }
const host = (u?: string) => { try { return new URL(/^https?:/i.test(u || '') ? u! : 'https://' + u).hostname.replace(/^www\./, '') } catch { return '' } }
/** What a person sees of the settings. Addresses that open the source for whoever holds them stay with the person who gave them. */
function confOut(f: Feed, own: boolean) {
  const { url, tab, id, header, back, ahead, repos, what, site, email, projects, project, person, query, days, grow, keep } = f.conf
  return { grow: grow !== false, keep: !!keep, ...(url ? { host: host(url) } : {}), ...(own ? { url, tab, id, header, back, ahead, repos, what, site, email, projects, project, person, query, days, base: f.conf.base } : { repos, projects, project, site }) }
}
const feedOut = (c: Ctx, f: Feed) => {
  const own = f.by === c.uid, ar = wsLang(f.ws) !== 'en', d = dbs.get(f.db)!, n = get('SELECT count(*) n FROM feed_rows WHERE feed=? AND gone IS NULL', f.id)!.n
  return {
    id: f.id, db: f.db, kind: f.kind, every: f.every, by: f.by, mine: own, at: f.last, next: f.next, err: f.err, detail: own ? f.detail : null, fails: f.fails, log: f.log, conf: confOut(f, own), key: !!f.secret, n, ...(filling.has(f.db) ? { busy: filling.get(f.db) } : {}),
    // Fields that were left out may have been left out for a reason, so they are listed only for the person who left them.
    cols: f.map.seen.filter((s) => own || f.map.cols[s.key]).map((s) => { const p = d.props.find((q) => q.id === f.map.cols[s.key]); return { key: s.key, prop: p?.id, name: s.name[ar ? 0 : 1], type: p?.type || natural(s as Field), can: p?.type === 'title' ? ['title'] : [...new Set([natural(s as Field), ...(s.can || [])])], on: !!p, title: p?.type === 'title', ...(p && p.name !== s.name[ar ? 0 : 1] ? { as: p.name } : {}) } }),
  }
}

def({
  'feed.kinds': (c) => ({ list: FEEDS.filter(have), tasksKey: !!users.get(c.uid)?.prefs?.tasksKey, urls: { sprint: process.env.SPRINT_PUBLIC_URL || null, tasks: process.env.TASKS_PUBLIC_URL || null } }),
  /** Things to choose from at the source: repositories, projects, databases. */
  'feed.pick': (c, a) => heard(async () => {
    const kind = oneOf(a.kind, FEEDS), f = a.db ? mine(c, a.db) : null, ws = f?.ws || str(a.ws, 40), s = SOURCES[kind]
    if (!s.pick) return bad('bad_value')
    if (f) { owner(c, f); if (f.kind !== kind) return bad('bad_value') } else needRole(c.uid, ws)
    limit('feed:' + c.uid, 80, 600_000)
    let conf: FeedConf = {}, key = keyIn(a.key)
    if (f && !typed(key) && !a.conf?.site) { key = unseal<FeedKey>(f.secret) || {}; conf = f.conf } else if (kind === 'jira') ({ conf, key } = s.clean(obj(a.conf || {}, 20000), key))
    return { list: await s.pick(askOf(c, ws, conf, key)) }
  }),
  /** Reads a little of the source and says what each column looks like. */
  'feed.look': (c, a) => heard(async () => {
    const kind = oneOf(a.kind, FEEDS), ws = str(a.ws, 40)
    needRole(c.uid, ws)
    limit('feed:' + c.uid, 80, 600_000)
    const { conf, key } = SOURCES[kind].clean(obj(a.conf || {}, 20000), keyIn(a.key)), ask = askOf(c, ws, conf, key)
    const { h, out } = await look(ask, kind), { rows: _r, ...rest } = h, now = Date.now()
    for (const [k, v] of looks) if (now - v.at > HALF || (v.uid === c.uid && [...looks.values()].filter((q) => q.uid === c.uid).length > 12)) looks.delete(k)
    const id = newId(20)
    looks.set(id, { uid: c.uid, ws, kind, conf, key, h: rest, at: now })
    return { look: id, ...out }
  }),
  'feed.make': (c, a) => {
    const k = looks.get(str(a.look, 40))
    if (!k || k.uid !== c.uid) return bad('feed_again')
    const to = target(c, a)
    if (to.ws !== k.ws) return bad('other_ws')
    limit('feed.new:' + c.uid, 40, 3_600_000)
    const ar = wsLang(k.ws) !== 'en', said = new Map(arr(a.cols || [], 500).map((x) => [String(x?.key), x] as [string, any]))
    const want = k.h.fields.map((x) => {
      const q = said.get(x.key), t = q ? String(q.type) : x.off ? 'skip' : x.type
      const type = t === 'title' ? 'title' : t === natural(x) || x.can?.includes(t as PropType) ? (t as PropType) : t === 'skip' ? null : natural(x)
      return { x, type: type as PropType | null, name: optStr(q?.name, 200)?.trim() || x.name[ar ? 0 : 1], fmt: x.fmt, order: q?.order === 'mdy' || q?.order === 'dmy' ? q.order : x.order }
    })
    const top = want.find((w) => w.type === 'title') || want.find((w) => w.type)
    if (!top) return bad('empty')
    const props: Prop[] = [], m: FeedMap = { cols: {}, opts: {}, seen: k.h.fields.map(({ opts: _o, ...x }, i) => ({ ...x, ...(want[i].order ? { order: want[i].order } : {}) })) }, low: string[] = []
    for (const w of [top, ...want.filter((q) => q !== top)]) {
      if (!w.type) { m.cols[w.x.key] = null; continue }
      const p = colFor({ props }, { key: w.x.key, type: w === top ? 'title' : w.type === 'title' ? 'text' : w.type, fmt: w.fmt }, w.name)
      props.push(p); m.cols[w.x.key] = p.id
      if (w.x.low && w !== top) low.push(p.id)
    }
    const conf: FeedConf = { ...k.conf, grow: a.grow !== false, ...(a.keep ? { keep: true } : {}), ...(k.h.ids ? { id: k.h.id ?? '' } : {}), ...(k.h.tab ? { tab: k.h.tab } : {}) }
    const every = (EVERY as readonly number[]).includes(+a.every) ? +a.every : 60, now = Date.now(), id = newId()
    const meta = methods['page.create'](c, { ...to, kind: 'db', title: optStr(a.title, 2000) || k.h.title, icon: a.icon === undefined ? ICON[k.kind] : a.icon, props, views: viewsFor(k.kind, props, low), inline: !!a.inline, before: a.before, after: a.after, top: a.top, block: a.block })
    tx(() => {
      const d = dbs.get(meta.id)!
      // Its choices are the ones the source has, not those every new status column starts with.
      for (const p of d.props) { const s = props.find((q) => q.id === p.id)?.sync; if (s) { p.sync = s; if (p.type === 'status') p.opts = [] } }
      d.settings.sync = { kind: k.kind, every, ...(conf.keep ? { keep: true } : {}) }
      saveDb(d)
      run('INSERT INTO feeds(id,db,ws,kind,conf,secret,by,every,next,map,ct,et) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', id, d.id, k.ws, k.kind, JSON.stringify(conf), typed(k.key) ? seal(k.key) : null, c.uid, every, now, JSON.stringify(m), now, now)
    })
    looks.delete(a.look)
    audit(c, k.ws, 'feed.new', meta.id, { src: k.kind })
    readSoon({ id, db: meta.id }, { hand: true })
    return meta
  },
  'feed.get': (c, a) => feedOut(c, mine(c, a.db)),
  'feed.set': (c, a) => heard(async () => {
    const f = mine(c, a.db), had = JSON.stringify([f.conf, f.map.cols])
    let force = false
    const every = a.every === undefined ? f.every : (EVERY as readonly number[]).includes(+a.every) ? +a.every : bad('bad_value')
    if (a.keep !== undefined) { if (a.keep) f.conf.keep = true; else delete f.conf.keep; force = !a.keep }
    if (a.grow !== undefined) { owner(c, f); f.conf.grow = !!a.grow }
    if (a.conf || a.key) {
      // Another person may bring a key of their own, but never point somebody else's at a new place.
      limit('feed:' + c.uid, 80, 600_000)
      const given = keyIn(a.key), old = f.by === c.uid ? unseal<FeedKey>(f.secret) || {} : {}
      if (!typed(given)) owner(c, f)
      const site = (x: FeedConf) => [x.site, x.email, host(x.url), x.header].join('|'), next = { ...f.conf, ...obj(a.conf || {}, 20000) }
      if (!typed(given) && f.kind !== 'sheet' && typed(old) && site(next) !== site(f.conf)) return bad('feed_key')
      const { conf, key } = SOURCES[f.kind].clean(next, typed(given) ? given : old), { grow, keep } = f.conf
      const { h } = await look({ ...askOf(c, f.ws, conf, key), known: f.map.seen.map((s) => s.key) }, f.kind)
      if (h.ids && conf.id && !h.fields.some((x) => x.key === conf.id)) throw new FeedErr('feed_id', { detail: conf.id })
      f.conf = { ...conf, ...(grow === undefined ? {} : { grow }), ...(keep ? { keep } : {}), ...(h.ids && conf.id === undefined ? { id: h.id ?? '' } : {}) }
      if (typed(given)) f.by = c.uid
      f.secret = typed(key) ? seal(key) : null
      f.mark = null; force = true
    }
    if (a.cols) {
      owner(c, f)
      await halt(f.id)
      const d = dbs.get(f.db), ar = wsLang(f.ws) !== 'en', gone: string[] = [], m = feedOf(f.db)?.map
      if (!d || !m) throw new Deny('not_found', 404)
      f.map = m
      for (const [k, on] of Object.entries(obj(a.cols))) {
        const s = m.seen.find((x) => x.key === k), p = d.props.find((q) => q.id === m.cols[k])
        if (!s || p?.type === 'title') continue
        if (on && !p) { seat(d, m, m.seen.map((x) => x.key), k, colFor(d, { ...s, type: natural(s as Field) }, s.name[ar ? 0 : 1])); force = true } else if (!on && p) { gone.push(p.id); m.cols[k] = null }
      }
      if (gone.length) dropProps(d, gone)
      saveDb(d); saveMap(f); dbChanged(f.db); if (gone.length) rowsStale(f.db)
    }
    const now = Date.now(), d = dbs.get(f.db)
    if (!d) throw new Deny('not_found', 404)
    if (force || had !== JSON.stringify([f.conf, f.map.cols])) audit(c, f.ws, 'feed.set', f.db, { src: f.kind })
    // The time of the change tells a reading that is under way to give up its work.
    run('UPDATE feeds SET conf=?,secret=?,by=?,every=?,mark=?,next=?,err=?,detail=?,fails=?,et=? WHERE id=?', JSON.stringify(f.conf), f.secret, f.by, every, f.mark, force ? now : Math.min(f.next ?? Infinity, now + every * 60_000), force ? null : f.err, force ? null : f.detail, force ? 0 : f.fails, force ? Math.max(now, f.et + 1) : f.et, f.id)
    if (d.settings.sync) { d.settings.sync = { ...d.settings.sync, every, keep: f.conf.keep }; if (force) delete d.settings.sync.err; saveDb(d); dbChanged(f.db) }
    if (force) readSoon(f, { force: true, hand: true })
    return feedOut(c, feedOf(f.db)!)
  }),
  'feed.run': (c, a) => {
    const f = mine(c, a.db, 'content')
    if (inTrash(f.db)) return bad('in_trash')
    if (!filling.has(f.db)) limit('feed.run:' + f.id, 20, 60_000)
    readSoon(f, { hand: true })
    return { busy: filling.get(f.db) ?? 0 }
  },
  /** Cuts the tie. The table stays as it is, and everything in it can be changed from then on. */
  'feed.stop': async (c, a) => {
    const f = mine(c, a.db)
    run('UPDATE feeds SET next=NULL WHERE id=?', f.id)
    await halt(f.id)
    const d = dbs.get(f.db)
    drop(f.id)
    if (d) { for (const p of d.props) delete p.sync; delete d.settings.sync; saveDb(d); dbChanged(f.db) }
    audit(c, f.ws, 'feed.stop', f.db, { src: f.kind })
    return { ok: true }
  },
  'feed.list': (c, a) => {
    const ws = str(a.ws, 40)
    needRole(c.uid, ws)
    return all('SELECT db,kind,every,last,err,by FROM feeds WHERE ws=? ORDER BY ct DESC', ws).filter((r) => pages.has(r.db) && !inTrash(r.db) && can(levelFor(c.uid, r.db), 'view')).map((r) => { const p = pages.get(r.db)!; return { db: r.db, title: p.title, icon: p.icon, kind: r.kind, every: r.every, at: r.last, err: r.err, by: r.by, may: can(levelFor(c.uid, r.db), 'edit') } })
  },
})
