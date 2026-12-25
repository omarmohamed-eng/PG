// Automations, buttons, repeating templates and reminders.
import type { Action, Automation, FilterGroup, Prop, Row, Trigger } from '../shared/types.ts'
import { filterOk, leafOk, cellText, type Env } from '../shared/engine.ts'
import { isBot } from '../shared/agents.ts'
import { toText, type FV } from '../shared/formula.ts'
import { DAY, addMonths, fromWall, startOfDay, toWall, wallDay, wallTime } from '../shared/dates.ts'
import { B, walkDoc } from '../shared/schema.ts'
import { all, get, js, newId, run } from './db.ts'
import { can, Deny, levelFor, need } from './access.ts'
import { agents, dbs, isRow, kids, pages, savePage, someone, users, views, type PRec } from './store.ts'
import { addRow, cleanVal, setVals } from './data.ts'
import { fed, hooks, purge } from './pages.ts'
import { appendBlocks, indexTitle, readDoc, setReminder } from './docs.ts'
import { audit, arr, bad, def, limit, oneOf, safeFetch, str, type Ctx } from './rpc.ts'
import { Calc, envFor, wsTz } from './compute.ts'
import { notify } from './notify.ts'
import { rowOut, touch } from './rt.ts'
import { sendMail } from './mail.ts'
import { inTrash } from './store.ts'
import { keptFrom, limited } from './keep.ts'
import { hookOf } from './webhooks.ts'
import { mayCall } from './ai/client.ts'

const autoOut = (r: any): Automation => ({ id: r.id, db: r.db, name: r.name, on: !!r.active, any: r.any, triggers: js(r.triggers, []), view: r.view, actions: js(r.actions, []), by: r.by, last: r.last, err: r.err })
const byDb = new Map<string, Automation[]>()
export const autosOf = (db: string) => { let l = byDb.get(db); if (!l) byDb.set(db, (l = all('SELECT * FROM autos WHERE db=?', db).map(autoOut))); return l }

/* ---------- when something changes ---------- */
interface Wait { added: boolean; from: Record<string, any>; c: Ctx; timer: NodeJS.Timeout }
const waits = new Map<string, Wait>()
const HOLD = +(process.env.AUTO_HOLD || 3000)
/** Changes made within three seconds count as one, so "all of these" can match several edits. */
function wait(p: PRec, from: Record<string, any>, added: boolean, c: Ctx) {
  if (c.via === 'auto' || !p.parent || !autosOf(p.parent).some((a) => a.on)) return
  const w = waits.get(p.id)
  if (w) { clearTimeout(w.timer); w.added ||= added; for (const k in from) if (!(k in w.from)) w.from[k] = from[k]; w.timer = setTimeout(() => go(p.id), HOLD); return }
  waits.set(p.id, { added, from: { ...from }, c, timer: setTimeout(() => go(p.id), HOLD) })
}
hooks.edited = (p, from, c) => wait(p, from, false, c)
hooks.added = (p, c) => wait(p, {}, true, c)
export async function flushWaits() { for (const id of [...waits.keys()]) await go(id) }

/** Whether what happened to a row is what somebody waits for. `hide` holds the columns they do not see, and hear nothing about. */
export function fits(o: { any?: 'any' | 'all'; triggers: Trigger[] }, props: Prop[], row: Row, hide: Set<string>, w: { added: boolean; from: Record<string, any>; by: string | null }, env: Env): boolean {
  const is = (t: Trigger) => {
    if (t.k === 'added') return w.added
    if (t.k !== 'edited') return false
    if (t.p === '*') return Object.keys(w.from).some((k) => !hide.has(k))
    if (hide.has(t.p)) return false
    if (!(t.p in w.from) && !(w.added && t.c)) return false
    return !t.c || leafOk({ p: t.p, c: t.c, v: t.v }, props, row, { ...env, me: w.by })
  }
  return o.any === 'all' ? o.triggers.every(is) : o.triggers.some(is)
}
async function go(id: string) {
  const w = waits.get(id)
  waits.delete(id)
  if (w) clearTimeout(w.timer)
  const p = pages.get(id)
  if (!w || !p?.parent || p.trashed) return
  const d = dbs.get(p.parent)
  if (!d) return
  const env = envFor(p.ws), calc = new Calc(env)
  for (const a of autosOf(p.parent)) {
    if (!a.on || !a.triggers.length || a.triggers[0].k === 'every') continue
    // Whoever made it hears no more about the row than they can see.
    const hide = keptFrom(a.by, p.parent, p.id), row = rowOut(p, calc, hide)
    if (!fits(a, d.props, row, hide, { added: w.added, from: w.from, by: w.c.uid }, env)) continue
    const v = a.view ? views.get(a.view) : null
    if (v?.cfg.filter && !filterOk(v.cfg.filter, d.props, row, env)) continue
    await runAuto(a, p, w.c.uid)
  }
}
async function runAuto(a: Automation, p: PRec | null, who: string | null) {
  const c: Ctx = { uid: a.by, ip: '', ua: '', via: 'auto', origin: process.env.PUBLIC_URL || '', ...(isBot(who) ? { bot: true } : {}) }
  let err: string | null = null
  try {
    if (!can(levelFor(a.by, a.db), 'edit')) throw new Deny('maker_lost_access')
    await runActions(a.actions, { page: p, c, who, db: a.db })
  } catch (e: any) { err = e.code || e.message || 'failed' }
  a.last = Date.now(); a.err = err
  run('UPDATE autos SET last=?,err=? WHERE id=?', a.last, err, a.id)
  run('INSERT INTO auto_runs(id,auto,page,ct,ok,msg) VALUES(?,?,?,?,?,?)', newId(), a.id, p?.id || null, a.last, err ? 0 : 1, err)
}

/* ---------- actions ---------- */
/** `writer` is who wrote the steps, when that is not the person they run as; null when nobody can tell. */
export interface Run { page: PRec | null; c: Ctx; who: string | null; db?: string; block?: string; writer?: string | null }
export interface Out { open?: string; url?: string; made: string[] }
function fvToVal(x: Prop, v: FV): any {
  const list = Array.isArray(v) ? v : v == null ? [] : [v]
  switch (x.type) {
    case 'number': return typeof v === 'number' ? v : typeof v === 'boolean' ? +v : null
    case 'checkbox': return !!v
    case 'date': { const f = list[0] as any; return f?.k === 'date' ? { s: (f.t ? wallTime : wallDay)(f.s), ...(f.e != null && f.e !== f.s ? { e: (f.t ? wallTime : wallDay)(f.e) } : {}) } : null }
    case 'person': return list.map((q: any) => (q?.k === 'person' ? q.id : null)).filter(Boolean)
    case 'relation': return list.map((q: any) => (q?.k === 'page' ? q.id : null)).filter(Boolean)
    case 'select': case 'status': case 'multi': return list.map(String)
    default: return null
  }
}
export async function runActions(acts: Action[], r: Run): Promise<Out> {
  const out: Out = { made: [] }
  const vars: [string, string][] = []
  const ws = r.page?.ws || pages.get(r.db!)!.ws
  const env = envFor(ws, r.c.uid || null)
  const calc = () => new Calc(env)
  const kept = new Map<string, Set<string>>()
  /** Columns these steps must not read: a button that someone else presses gives its writer nothing they could not see themselves. */
  const keep = (db: string) => {
    let s = kept.get(db)
    if (!s) { const at = r.page?.parent === db ? r.page.id : null; kept.set(db, (s = new Set([...keptFrom(r.c.uid, db, at), ...(r.writer === undefined ? [] : r.writer ? keptFrom(r.writer, db, at) : limited(db))]))) }
    return s
  }
  const wrap = (src: string) => (vars.length ? `lets(${vars.map(([n, f]) => `${n}, (${f})`).join(', ')}, ${src})` : src)
  const blank = { ...(pages.get(r.db || '') || {}), id: '', parent: null } as unknown as PRec
  const evalF = (src: string): FV => calc().formula(r.page || blank, wrap(src), keep)
  const fctx = { ...calc().ctx(r.page || blank) }
  /** "{{Name}}" becomes a value of the page, "{{= formula}}" a worked-out one. */
  const fill = (s: string) => String(s || '').replace(/\{\{\s*(=?)\s*([\s\S]*?)\s*\}\}/g, (_m, eq, body) => {
    try {
      if (eq) return toText(evalF(body), fctx)
      const v = vars.find(([n]) => n === body)
      if (v) return toText(evalF(body), fctx)
      const d = r.page?.parent ? dbs.get(r.page.parent) : null
      const x = d?.props.find((q) => q.name === body || '#' + q.id === body)
      if (x && r.page) return keep(d!.id).has(x.id) ? '' : cellText(x, rowOut(r.page, calc(), keep(d!.id)) as Row, env)
      if (/^(title|page|الصفحة)$/i.test(body)) return r.page?.title || ''
      if (/^(url|link|لينك)$/i.test(body)) return r.page ? `${r.c.origin || process.env.PUBLIC_URL || ''}/p/${r.page.id}` : ''
      if (/^(today|النهارده)$/i.test(body)) return wallDay(env.now)
      if (/^(me|person|انا|أنا)$/i.test(body)) return someone(r.who || r.c.uid)?.name || ''
      return ''
    } catch { return '' }
  })
  const valsFor = (t: PRec | null, db: string, list: { p: string; op?: string; v?: any; f?: string }[]): Record<string, any> => {
    const d = dbs.get(db)!
    const res: Record<string, any> = {}
    for (const s of list) {
      if (s.p === 'title') { res.title = fill(s.f ? `{{= ${s.f}}}` : s.v || ''); continue }
      const x = d.props.find((q) => q.id === s.p)
      if (!x) continue
      const cur: any = t?.props[x.id] ?? null
      let v: any = s.f ? (['text', 'url', 'email', 'phone'].includes(x.type) ? toText(evalF(s.f), fctx) : fvToVal(x, evalF(s.f))) : s.v
      if (['text', 'url', 'email', 'phone'].includes(x.type) && typeof v === 'string' && !s.f) v = fill(v)
      if (x.type === 'person' && Array.isArray(v)) v = v.map((q: string) => (q === 'me' ? r.who || r.c.uid : q)).filter(Boolean)
      if (x.type === 'date' && !s.f) v = v === 'now' ? { s: wallTime(env.now) } : v === 'today' ? { s: wallDay(env.now) } : v
      switch (s.op) {
        case 'clear': v = null; break
        case 'toggle': v = !cur; break
        case 'inc': v = (typeof cur === 'number' ? cur : 0) + (Number(v) || 0); break
        case 'add': { const n = cleanVal(x, v, d, { make: true }); v = Array.isArray(n) ? [...new Set([...(cur || []), ...n])] : n; break }
        case 'remove': { const n = cleanVal(x, v, d); v = Array.isArray(n) && Array.isArray(cur) ? cur.filter((q: string) => !n.includes(q)) : cur; break }
      }
      res[x.id] = v
    }
    return res
  }
  const pick = (db: string, f?: FilterGroup) => { const c2 = calc(); return kids(db).filter((q) => can(levelFor(r.c.uid, q.id), 'content') && filterOk(f, dbs.get(db)!.props, rowOut(q, c2, keep(db)), env)) }
  for (const a of acts) {
    switch (a.k) {
      case 'var': { if (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(a.name)) vars.push([a.name, a.f]); break }
      case 'set': { if (!r.page || !isRow(r.page)) break; if (!can(levelFor(r.c.uid, r.page.id), 'content')) throw new Deny('no_access'); setVals(r.page, valsFor(r.page, r.page.parent!, [a]), r.c, { make: true }); break }
      case 'addPage': {
        if (!dbs.has(a.db)) throw new Deny('not_found')
        need(r.c.uid, a.db, 'content')
        const v = valsFor(null, a.db, a.vals || [])
        const title = v.title ?? fill(a.title || '')
        delete v.title
        const n = addRow(a.db, { title, props: v, tpl: a.tpl || null, make: true }, r.c)
        out.made.push(n.id)
        if (a.open) out.open = n.id
        break
      }
      case 'editPages': { need(r.c.uid, a.db, 'content'); const l = pick(a.db, a.filter); if (l.length > 2000) throw new Deny('too_many'); for (const q of l) setVals(q, valsFor(q, a.db, a.vals), r.c, { make: true }); break }
      case 'archive': {
        const l = a.db ? (need(r.c.uid, a.db, 'content'), pick(a.db, a.filter)) : r.page ? [r.page] : []
        for (const q of l) { if (!can(levelFor(r.c.uid, q.id), 'content')) throw new Deny('no_access'); if (fed(q)) throw new Deny('synced_rows'); q.trashed = Date.now(); q.tby = r.c.uid; savePage(q); indexTitle(q); touch(q.id) }
        break
      }
      case 'notify': {
        const to = new Set((a.to || []).map((u) => (u === 'me' ? r.who || r.c.uid : u)))
        if (a.toProp && r.page) for (const u of (a.toProp === 'cb' ? [r.page.cb] : (r.page.props[a.toProp] as string[])) || []) if (u) to.add(u)
        for (const u of [...to].slice(0, 20)) if (users.has(u)) notify(u, { kind: 'auto', page: r.page?.id || null, ws, by: r.who, data: { text: fill(a.msg).slice(0, 1000) } })
        break
      }
      case 'mail': { const to = fill(a.to).split(/[,\s;]+/).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)).slice(0, 20); if (!to.length) throw new Deny('no_email'); limit('mail:' + ws, 300, 3600000); for (const e of to) if (!(await sendMail(ws, e, fill(a.subject).slice(0, 300), fill(a.body)))) throw new Deny('mail_not_set_up'); break }
      case 'webhook': {
        limit('hook:' + ws, 1200, 3600000)
        const h = a.hook ? hookOf(a.hook) : { url: a.url, headers: a.headers || [], by: undefined }
        if (!h) throw new Deny('no_hook')
        const d = r.page?.parent ? dbs.get(r.page.parent) : null
        const hide = d ? new Set([...keep(d.id), ...(h.by ? keptFrom(h.by, d.id, r.page!.id) : [])]) : new Set<string>()
        const row = r.page && d ? rowOut(r.page, calc(), hide) : null
        const props = d && row ? Object.fromEntries(d.props.filter((x) => !hide.has(x.id) && (!a.props?.length || a.props.includes(x.id))).map((x) => [x.name, { type: x.type, value: x.type === 'title' ? row.title : row.props[x.id] ?? row.c?.[x.id] ?? null, text: cellText(x, row, env) }])) : {}
        const res = await safeFetch(fill(h.url), { method: 'POST', headers: { 'content-type': 'application/json', ...Object.fromEntries(h.headers.filter((q) => /^[\w-]+$/.test(q.k)).map((q) => [q.k, q.v])) }, body: JSON.stringify({ event: 'automation', at: new Date().toISOString(), page: r.page ? { id: r.page.id, title: r.page.title, url: `${r.c.origin || process.env.PUBLIC_URL || ''}/p/${r.page.id}`, properties: props } : null }), ms: 10000 })
        if (res.status >= 400) throw new Deny('webhook_' + res.status)
        break
      }
      case 'insert': { if (!r.page) break; need(r.c.uid, r.page.id, 'content'); const bl = JSON.parse(JSON.stringify(a.blocks || []).replace(/"([^"]*\{\{[^"]*\}\}[^"]*)"/g, (_m, s) => JSON.stringify(fill(JSON.parse(`"${s}"`))))); const fresh = bl.map(reId); appendBlocks(r.page.id, fresh.length ? fresh : [B('p')], r.c.uid, a.where === 'top' ? 'top' : a.where === 'above' && r.block ? { before: r.block } : a.where === 'below' && r.block ? { after: r.block } : 'bottom'); break }
      case 'open': { if (a.page) out.open = a.page; else if (a.url) out.url = fill(a.url); break }
      case 'task': { const { makeTask } = await import('./tasks.ts'); await makeTask(r.c.uid, { title: fill(a.title) || r.page?.title || '', description: r.page ? `${process.env.PUBLIC_URL || ''}/p/${r.page.id}` : '' }); break }
      case 'agent': { if (r.c.bot) break; const { sendAgent } = await import('./ai/agents.ts'); sendAgent(r.c.uid, a.id, { page: r.page?.id, note: fill(a.note || '') }); break }
      case 'confirm': break
    }
  }
  return out
}
const reId = (b: any): any => ({ ...b, ...(b.attrs ? { attrs: { ...b.attrs, ...('id' in b.attrs ? { id: newId() } : {}) } } : {}), ...(b.content ? { content: b.content.map(reId) } : {}) })

/* ---------- repeating ---------- */
type Every = Extract<Trigger, { k: 'every' }>
export function nextRun(t: Every, after: number, tz: string): number {
  const now = toWall(after, tz)
  const [h, m] = (t.time || '09:00').split(':').map(Number)
  const at = (day: number) => day + (h * 60 + m) * 60000
  const n = Math.max(1, t.n || 1)
  let d = startOfDay(now)
  for (let i = 0; i < 1500; i++) {
    const w = new Date(d)
    const ok = t.unit === 'day' ? n === 1 || Math.floor(d / DAY) % n === 0
      : t.unit === 'week' ? (t.days?.length ? t.days : [0]).includes(w.getUTCDay()) && (n === 1 || Math.floor((d / DAY + 4) / 7) % n === 0)
        : t.unit === 'month' ? (w.getUTCDate() === Math.min(t.date || 1, new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth() + 1, 0)).getUTCDate())) && (n === 1 || (w.getUTCFullYear() * 12 + w.getUTCMonth()) % n === 0)
          : w.getUTCMonth() === (t.days?.[0] ?? 0) && w.getUTCDate() === (t.date || 1)
    if (ok && at(d) > now) return fromWall(at(d), t.tz || tz)
    d += DAY
  }
  return fromWall(addMonths(now, 12), tz)
}
/** Called with the clock, every few seconds. */
export const onTick: ((now: number) => void)[] = []
export async function tick(now = Date.now()) {
  for (const f of onTick) f(now)
  for (const r of all('SELECT * FROM reminders WHERE done IS NULL AND at<=? LIMIT 500', now)) {
    run('UPDATE reminders SET done=? WHERE id=?', now, r.id)
    const p = pages.get(r.page)
    if (p && !inTrash(p.id) && can(levelFor(r.user, p.id), 'view')) notify(r.user, { kind: 'reminder', page: p.id, by: null, data: { text: r.text, at: r.at } })
  }
  for (const r of all('SELECT * FROM autos WHERE active=1 AND next IS NOT NULL AND next<=?', now)) {
    const a = autosOf(r.db).find((x) => x.id === r.id)
    const t = a?.triggers[0]
    const host = pages.get(r.db)
    if (!a || t?.k !== 'every' || !host) { run('UPDATE autos SET next=NULL WHERE id=?', r.id); continue }
    run('UPDATE autos SET next=? WHERE id=?', nextRun(t, now, wsTz(host.ws)), a.id)
    if (!inTrash(host.id)) await runAuto(a, null, null)
  }
  for (const d of dbs.keys()) for (const t of kids(d, { tpl: true })) {
    const rep = (t.opt as any).repeat
    if (!rep?.on || !rep.next || rep.next > now || inTrash(d)) continue
    ;(t.opt as any).repeat = { ...rep, next: nextRun({ k: 'every', ...rep }, now, wsTz(t.ws)) }
    savePage(t)
    if (!dbs.get(d)!.settings.sync) addRow(d, { tpl: t.id }, { uid: rep.by || t.cb || '', ip: '', ua: '', origin: '' })
  }
}
/** Once a day: empties old things out of the bin, as each workspace set it. */
export function daily(now = Date.now()) {
  for (const p of [...pages.values()]) if (p.trashed && pages.has(p.id)) { const days = (pages.get(p.id) && wsDays(p.ws)) || 30; if (now - p.trashed > days * 864e5) purge(p.id) }
  run('DELETE FROM sessions WHERE seen<?', now - 90 * 864e5)
  run('DELETE FROM auto_runs WHERE ct<?', now - 90 * 864e5)
  run('DELETE FROM reminders WHERE done<?', now - 30 * 864e5)
  for (const f of also) f()
}
const also: (() => void)[] = []
export const onDaily = (f: () => void) => { also.push(f) }
import { wss } from './store.ts'
const wsDays = (ws: string) => wss.get(ws)?.settings.trashDays

function save(a: Automation, ws: string) {
  const t = a.triggers[0]
  const next = a.on && t?.k === 'every' ? nextRun(t, Date.now(), wsTz(ws)) : null
  run(`INSERT INTO autos(id,db,name,active,any,triggers,view,actions,by,last,err,next) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,active=excluded.active,any=excluded.any,triggers=excluded.triggers,view=excluded.view,actions=excluded.actions,err=excluded.err,next=excluded.next,by=excluded.by`,
  a.id, a.db, a.name, a.on, a.any, JSON.stringify(a.triggers), a.view || null, JSON.stringify(a.actions), a.by, a.last || null, a.err || null, next)
  byDb.delete(a.db)
}
export function putAuto(a: Omit<Automation, 'id'>, ws: string) { const n = { ...a, id: newId() }; save(n, ws); return n }
const ACTS = ['set', 'addPage', 'editPages', 'notify', 'mail', 'webhook', 'insert', 'open', 'confirm', 'archive', 'var', 'task', 'agent']

def({
  'auto.list': (c, a) => { need(c.uid, str(a.db, 40), 'edit'); return autosOf(a.db).map((x) => ({ ...x, next: get('SELECT next FROM autos WHERE id=?', x.id)?.next })) },
  'auto.runs': (c, a) => { const x = get('SELECT db FROM autos WHERE id=?', str(a.id, 40)) || bad('not_found'); need(c.uid, x.db, 'edit'); return all('SELECT * FROM auto_runs WHERE auto=? ORDER BY ct DESC LIMIT 50', a.id).map((r) => ({ ...r, title: r.page ? pages.get(r.page)?.title || '' : '' })) },
  'auto.set': (c, a) => {
    const db = str(a.db, 40)
    const p = need(c.uid, db, 'edit')
    const old = a.id ? autosOf(db).find((x) => x.id === a.id) || bad('not_found') : null
    const triggers = arr(a.triggers ?? old?.triggers ?? [], 20) as Trigger[]
    const actions = arr(a.actions ?? old?.actions ?? [], 50) as Action[]
    if (triggers.some((t) => !['added', 'edited', 'every'].includes(t.k)) || actions.some((x) => !ACTS.includes(x.k))) return bad('bad_value')
    for (const x of actions) if (x.k === 'agent' && !old?.actions.some((q) => q.k === 'agent' && q.id === x.id)) { const g = agents.get(x.id); if (!g || !mayCall(c.uid, g)) return bad('agent_no') }
    if (triggers.some((t) => t.k === 'every')) { if (triggers.length > 1) return bad('every_alone'); if (actions.some((x) => x.k === 'set')) return bad('every_no_set') }
    const n: Automation = { id: old?.id || newId(), db, name: a.name != null ? str(a.name, 200) : old?.name || '', on: a.on ?? old?.on ?? true, any: oneOf(a.any ?? old?.any, ['any', 'all'] as const, 'any'), triggers, view: a.view === undefined ? old?.view : a.view, actions, by: old?.by || c.uid, last: old?.last, err: null }
    if (old && (a.actions || a.triggers)) n.by = c.uid
    save(n, p.ws)
    audit(c, p.ws, 'auto.set', db, { name: n.name, on: n.on })
    return n
  },
  'auto.drop': (c, a) => { const x = get('SELECT db FROM autos WHERE id=?', str(a.id, 40)) || bad('not_found'); const p = need(c.uid, x.db, 'edit'); run('DELETE FROM autos WHERE id=?', a.id); byDb.delete(x.db); audit(c, p.ws, 'auto.drop', x.db); return { ok: true } },
  'button.run': async (c, a) => {
    const p = need(c.uid, str(a.page, 40), 'view')
    limit('btn:' + c.uid, 120, 60000)
    let acts: Action[] = [], writer: string | null = null
    if (a.prop) { const b = dbs.get(p.parent!)?.props.find((x) => x.id === a.prop)?.button; acts = b?.actions || []; writer = b?.by || null }
    else walkDoc(readDoc(p.id), (n) => { if (n.type === 'button' && n.attrs!.id === a.block) acts = n.attrs!.acts || [] })
    const host = p.kind === 'sync' && p.parent ? pages.get(p.parent)! : p
    return runActions(acts, { page: a.prop ? p : host.id === p.id ? p : p, c: { ...c, via: undefined }, who: c.uid, block: a.block, writer })
  },
  'tpl.repeat': (c, a) => {
    const t = pages.get(str(a.id, 40))
    if (!t?.tpl || !t.parent) return bad('bad_value')
    need(c.uid, t.parent, 'edit')
    const r = a.repeat ? { on: true, unit: oneOf(a.repeat.unit, ['day', 'week', 'month', 'year'] as const), n: Math.max(1, Math.min(60, +a.repeat.n || 1)), days: arr(a.repeat.days || [], 12).map(Number), date: +a.repeat.date || 1, time: /^\d\d:\d\d$/.test(a.repeat.time) ? a.repeat.time : '09:00', by: c.uid } : null
    t.opt = { ...t.opt, repeat: r ? { ...r, next: nextRun({ k: 'every', ...r }, Date.now(), wsTz(t.ws)) } : undefined } as any
    savePage(t); touch(t.id)
    return { opt: t.opt }
  },
  'remind.set': (c, a) => { const p = need(c.uid, str(a.page, 40), 'view'); setReminder(p.id, 'u:' + c.uid, c.uid, a.at ? +a.at : null, String(a.text || '').slice(0, 300)); return { ok: true } },
})
