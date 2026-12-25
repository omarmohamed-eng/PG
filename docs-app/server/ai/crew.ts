// The agents of a workspace: making them, what they are told and may do, who may use them, and what they did.
// Only its owner reads and changes what an agent is told. Administrators can switch it off, limit what it spends, remove it or hand it to someone.
import { BOT, FRESH, MAYS, REACHES, type Agent, type AgentCard, type AgentCause, type AgentDraft, type AgentPlace, type AgentRun, type AgentWhen } from '../../shared/agents.ts'
import { all, get, js, newId, run as sql } from '../db.ts'
import { can, canSeeSpace, Deny, givenLevel, isAdmin, levelFor, need, needRole, roleIn, spaceLevel } from '../access.ts'
import { agents, dbs, inTrash, isRow, pages, saveAgent, spaces, users, wss, type AgentRec, type PRec } from '../store.ts'
import { wsTz } from '../compute.ts'
import { bootMore, cleanIcon } from '../pages.ts'
import { notify } from '../notify.ts'
import { nextRun } from '../auto.ts'
import { keptFrom } from '../keep.ts'
import { conns, send } from '../rt.ts'
import { arr, audit, bad, def, limit, oneOf, str, type Ctx } from '../rpc.ts'
import { news, sendAgent, stateOf, stopAgent, unlinked, working } from './agents.ts'
import { boxed, isLive } from './chat.ts'
import { aiPace, aiSet, askJson, mayCall, mayMake, MODELS, spentBy } from './client.ts'
import { draftRules } from './words.ts'

const MANY = 50, PLACES = 40, WHENS = 10, OLDS = 40, TOP = 1000
/** Changes made within this time are one version. */
const SPAN = 10 * 60_000

/* ---------- who sees what ---------- */
const find = (id: any): AgentRec => { const a = agents.get(str(id, 60)); if (!a) throw new Deny('agent_gone', 404); return a }
function mine(c: Ctx, id: any): AgentRec {
  const a = find(id)
  needRole(c.uid, a.ws)
  if (a.gone) throw new Deny('agent_gone', 404)
  if (a.by !== c.uid) throw new Deny('agent_own')
  return a
}
/** Its owner, or an administrator. */
function kept(c: Ctx, id: any): AgentRec {
  const a = find(id)
  needRole(c.uid, a.ws)
  if (a.by !== c.uid && !isAdmin(c.uid, a.ws)) throw new Deny('agent_own')
  return a
}
export function cardOf(a: AgentRec, uid: string): AgentCard {
  const call = mayCall(uid, a), known = call || a.by === uid || a.open === 'team' || isAdmin(uid, a.ws)
  return { id: a.id, name: a.name, icon: a.icon, about: known ? a.about : '', by: known ? a.by : '', on: a.on, open: a.open, call, ...(a.gone ? { gone: true } : {}) }
}
/** The agents a person can come across in lists: their own, and those that are open to the team. */
export const botsFor = (uid: string, ws: string): AgentCard[] => { const r = roleIn(uid, ws); return !r || r === 'guest' ? [] : [...agents.values()].filter((a) => a.ws === ws && !a.gone && (a.by === uid || a.open === 'team')).map((a) => cardOf(a, uid)) }
bootMore.push((uid, ws) => ({ bots: botsFor(uid, ws) }))
/** Everybody's open pages hear about an agent that was made, changed or removed. */
function spread(a: AgentRec) {
  for (const c of conns) {
    if (!c.uid || c.ws !== a.ws) continue
    const r = roleIn(c.uid, a.ws)
    if (r && r !== 'guest') send(c, { t: 'bot', bot: cardOf(a, c.uid), ...(a.gone || (a.by !== c.uid && a.open !== 'team') ? { drop: true } : {}) })
  }
  news(a)
}
const placeOf = (x: AgentPlace, uid: string) => {
  const p = x.k === 'page' ? pages.get(x.id) : null, s = x.k === 'space' ? spaces.get(x.id) : null
  const most = p ? (inTrash(p.id) ? 'none' : levelFor(uid, p.id, { link: true })) : s && !s.arch ? spaceLevel(uid, s) : 'none', ok = most !== 'none'
  return { ...x, title: ok ? (p ? p.title : s!.name) : '', icon: ok ? (p || s)!.icon : null, kind: p?.kind === 'db' ? ('db' as const) : ('page' as const), most }
}
function agentOut(a: AgentRec, uid: string): Agent {
  const own = a.by === uid, next = a.on ? a.when.flatMap((t) => (t.k === 'every' && t.next ? [t.next] : [])) : []
  return {
    ...cardOf(a, uid), ws: a.ws, mine: own, job: own ? a.job : '', places: own ? a.places.map((x) => placeOf(x, uid)) : [], when: own ? a.when : [], may: own ? a.may : [],
    web: a.web, deep: a.deep, model: a.model, cap: a.cap, tell: a.tell, ct: a.ct, et: a.et, last: a.last, next: next.length ? Math.min(...next) : null, spent: spentBy(a.id, a.ws), busy: working(a.id), net: !!wss.get(a.ws)?.settings.ai?.web,
    stop: stateOf(a), err: a.err,
  }
}

/* ---------- settings ---------- */
const int = (v: any, lo: number, hi: number, d: number) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.round(+v))) : d)
/** A place that is new has to be one its owner can open. One they lost stays in the list, and gives the agent nothing. */
function placesIn(uid: string, ws: string, l: any, was: AgentPlace[]): AgentPlace[] {
  const out = new Map<string, AgentPlace>()
  for (const x of arr(l, PLACES)) {
    const id = str(x?.id, 40), level = oneOf(x.level, REACHES, 'view'), had = was.find((q) => q.id === id)
    if (had) { out.set(id, { ...had, level }); continue }
    if (x.k === 'space') {
      const s = spaces.get(id)
      if (!s || s.ws !== ws || s.arch || spaceLevel(uid, s) === 'none') throw new Deny('no_access')
      out.set(id, { k: 'space', id, level })
    } else { reach(uid, ws, id); out.set(id, { k: 'page', id, level }) }
  }
  return [...out.values()]
}
function reach(uid: string, ws: string, id: any): PRec {
  const p = need(uid, str(id, 40), 'view', { link: true })
  return p.ws !== ws || p.kind === 'sync' || p.tpl || inTrash(p.id) ? bad('bad_value') : p
}
function whenIn(uid: string, ws: string, l: any, was: AgentWhen[]): AgentWhen[] {
  return arr(l, WHENS).map((x): AgentWhen => {
    if (x?.k === 'every') {
      const unit = oneOf(x.unit, ['day', 'week', 'month', 'year'] as const), days = arr(x.days || [], 12).map((d) => int(d, 0, unit === 'year' ? 11 : 6, 0))
      return { k: 'every', unit, n: int(x.n, 1, 60, 1), ...(unit === 'week' || unit === 'year' ? { days: days.length ? [...new Set(days)] : [0] } : {}), ...(unit === 'month' || unit === 'year' ? { date: int(x.date, 1, 31, 1) } : {}), time: /^([01]\d|2[0-3]):[0-5]\d$/.test(x.time) ? x.time : '09:00' }
    }
    if (x?.k === 'talk') return { k: 'talk', page: was.some((t) => t.k === 'talk' && t.page === x.page) ? x.page : reach(uid, ws, x.page).id }
    if (x?.k !== 'rows') return bad('bad_value')
    const old = was.some((t) => t.k === 'rows' && t.db === x.db), db: string = old ? x.db : reach(uid, ws, x.db).id, cols = dbs.get(db)?.props
    if (!cols && !old) return bad('bad_value')
    const on = arr(x.on || [], 10).map((t): any => {
      if (t?.k === 'added') return { k: 'added' }
      if (t?.k !== 'edited' || (t.p !== '*' && !old && !cols!.some((q) => q.id === t.p))) return bad('bad_value')
      return { k: 'edited', p: str(t.p, 40), ...(t.c ? { c: str(t.c, 20), ...(t.v !== undefined && JSON.stringify(t.v).length < 4000 ? { v: t.v } : {}) } : {}) }
    })
    return { k: 'rows', db, any: oneOf(x.any, ['any', 'all'] as const, 'any'), on: on.length ? on : [{ k: 'added' }] }
  })
}
const same = (x: any, y: any) => JSON.stringify(x) === JSON.stringify(y)
/** When the clock starts it next. A time that did not change keeps its place; one that was off begins from now, without making up for the days in between. */
function timed(n: AgentRec, old: AgentRec | null) {
  const now = Date.now(), bare = ({ next, ...t }: any) => t
  n.when = n.when.map((t) => { if (t.k !== 'every') return t; const was = old?.on ? (old.when.find((q) => q.k === 'every' && same(bare(q), bare(t))) as any)?.next : null; return { ...bare(t), ...(n.on ? { next: was > now ? was : nextRun(t, now, wsTz(n.ws)) } : {}) } })
}
/** What starts an agent has to be something it can see. */
function covered(n: AgentRec) {
  for (const t of n.when) { const id = t.k === 'rows' ? t.db : t.k === 'talk' ? t.page : null; if (id && pages.has(id) && givenLevel(n, id) === 'none' && n.places.length < PLACES) n.places = [...n.places, { k: 'page', id, level: 'view' }] }
}
const TOLD = ['name', 'icon', 'about', 'job', 'places', 'when', 'may', 'open', 'web', 'deep', 'model'] as const
const picture = (a: AgentRec) => Object.fromEntries(TOLD.map((k) => [k, k === 'when' ? a.when.map(({ next, ...t }: any) => t) : a[k]]))
/** Keeps what it was told until now, unless that was only just written. */
function keepOld(a: AgentRec, by: string) {
  const last = get('SELECT by,ct FROM agent_olds WHERE agent=? ORDER BY ct DESC LIMIT 1', a.id)
  if (last && last.by === by && Date.now() - last.ct < SPAN) return
  sql('INSERT INTO agent_olds(id,agent,by,ct,data) VALUES(?,?,?,?,?)', newId(), a.id, by, Date.now(), JSON.stringify({ ...picture(a), at: a.et }))
  sql('DELETE FROM agent_olds WHERE agent=? AND id NOT IN (SELECT id FROM agent_olds WHERE agent=? ORDER BY ct DESC LIMIT ?)', a.id, a.id, OLDS)
}
function change(c: Ctx, old: AgentRec | null, ws: string, q: any): AgentRec {
  const now = Date.now(), boss = isAdmin(c.uid, ws)
  const base: AgentRec = old || { ...FRESH, id: BOT + newId(), ws, name: '', icon: null, by: c.uid, on: false, ct: now, et: now, last: null, err: null, gone: null }
  const n: AgentRec = { ...base }
  if (q.name !== undefined) n.name = str(q.name, 60).replace(/\s+/g, ' ').trim() || base.name
  if (q.icon !== undefined) n.icon = q.icon ? cleanIcon(q.icon) : null
  if (q.about !== undefined) n.about = str(q.about, 300).replace(/\s+/g, ' ').trim()
  if (q.job !== undefined) n.job = str(q.job, 10_000)
  if (q.places !== undefined) n.places = placesIn(c.uid, ws, q.places, base.places)
  if (q.when !== undefined) n.when = whenIn(c.uid, ws, q.when, base.when)
  if (q.may !== undefined) n.may = MAYS.filter((m) => arr(q.may, 20).includes(m))
  if (q.open !== undefined) n.open = oneOf(q.open, ['me', 'team'] as const)
  if (q.web !== undefined) n.web = !!q.web
  if (q.deep !== undefined) n.deep = !!q.deep
  if (q.model !== undefined) n.model = MODELS[q.model] ? q.model : ''
  if (q.tell !== undefined) n.tell = oneOf(q.tell, ['all', 'bad'] as const)
  if (q.cap !== undefined) {
    if (!(+q.cap >= 0)) return bad('bad_value')
    // Without a limit of its own it can spend all of the workspace's, so that is for administrators to say.
    if (+q.cap === 0 && !boss) throw new Deny('need_admin')
    n.cap = Math.min(TOP, Math.round(+q.cap * 100) / 100)
  }
  if (!n.name) return bad('need_name')
  covered(n)
  if (q.on !== undefined && !!q.on !== base.on) {
    n.on = !!q.on
    if (n.on) { const no = stateOf(n); if (no) throw new Deny(no, 400); n.err = null }
  }
  if (n.on && !n.job.trim()) return bad('agent_job')
  timed(n, old)
  if (!same(picture(n), picture(base))) { n.et = now; if (old) keepOld(base, c.uid) }
  saveAgent(n)
  if (old?.on && !n.on) stopAgent(n.id)
  return n
}

def({
  'agent.list': (c, q) => {
    const ws = str(q.ws, 40), boss = needRole(c.uid, ws) && isAdmin(c.uid, ws)
    const l = [...agents.values()].filter((a) => a.ws === ws && !a.gone && (a.by === c.uid || a.open === 'team' || boss)).sort((x, y) => +(y.by === c.uid) - +(x.by === c.uid) || y.ct - x.ct)
    return { make: mayMake(c.uid, ws), list: l.map((a) => (a.by === c.uid || boss ? agentOut(a, c.uid) : cardOf(a, c.uid))) }
  },
  'agent.get': (c, q) => {
    const a = find(q.id)
    needRole(c.uid, a.ws)
    if (a.gone) throw new Deny('agent_gone', 404)
    if (a.by === c.uid || isAdmin(c.uid, a.ws)) return agentOut(a, c.uid)
    if (a.open !== 'team') throw new Deny('agent_no')
    return cardOf(a, c.uid)
  },
  'agent.set': (c, q) => {
    const old = q.id ? find(q.id) : null, ws = old?.ws || str(q.ws, 40)
    needRole(c.uid, ws)
    if (old?.gone) throw new Deny('agent_gone', 404)
    if (!old) {
      if (!mayMake(c.uid, ws)) throw new Deny('agent_make')
      if ([...agents.values()].filter((a) => a.ws === ws && a.by === c.uid && !a.gone).length >= MANY) return bad('too_many')
    } else if (old.by !== c.uid && (!isAdmin(c.uid, ws) || Object.keys(q).some((k) => !['id', 'ws', 'on', 'cap'].includes(k)))) throw new Deny('agent_own')
    const n = change(c, old, ws, q)
    if (!old || q.on !== undefined || q.cap !== undefined || q.name !== undefined) audit(c, ws, old ? 'agent.set' : 'agent.new', null, { name: n.name, on: n.on, ...(q.cap !== undefined ? { cap: n.cap } : {}) })
    spread(n)
    return agentOut(n, c.uid)
  },
  'agent.drop': (c, q) => {
    const a = kept(c, q.id)
    if (a.gone) return { ok: true }
    const n = { ...a, gone: Date.now(), on: false }
    timed(n, a)
    saveAgent(n)
    stopAgent(a.id)
    audit(c, a.ws, 'agent.drop', null, { name: a.name })
    if (a.by !== c.uid) notify(a.by, { kind: 'agent', ws: a.ws, by: c.uid, data: { gone: a.name } })
    spread(n)
    return { ok: true }
  },
  /** Takes a deletion back. It stays switched off. */
  'agent.keep': (c, q) => { const a = kept(c, q.id), n = { ...a, gone: null }; saveAgent(n); audit(c, a.ws, 'agent.keep', null, { name: a.name }); spread(n); return agentOut(n, c.uid) },
  /** Gives it to another person. It then works with their rights, so it waits, switched off, until they have read what it is told. */
  'agent.give': (c, q) => {
    const a = kept(c, q.id), to = str(q.to, 40), was = a.by
    if (a.gone) throw new Deny('agent_gone', 404)
    if (to === was) return agentOut(a, c.uid)
    if (!mayMake(to, a.ws)) throw new Deny('agent_to', 400)
    stopAgent(a.id)
    const n: AgentRec = { ...a, by: to, on: false, err: null }
    timed(n, a)
    saveAgent(n)
    audit(c, a.ws, 'agent.give', null, { name: a.name, from: users.get(was)?.name, to: users.get(to)?.name })
    if (to !== c.uid) notify(to, { kind: 'agent', ws: a.ws, by: c.uid, data: { given: a.id, name: a.name } })
    if (was !== c.uid) notify(was, { kind: 'agent', ws: a.ws, by: c.uid, data: { taken: to, name: a.name } })
    spread(n)
    return n.by === c.uid || isAdmin(c.uid, a.ws) ? agentOut(n, c.uid) : null
  },
  'agent.run': (c, q) => { const a = find(q.id); needRole(c.uid, a.ws); sendAgent(c.uid, a.id, { page: q.page ? need(c.uid, str(q.page, 40), 'view', { link: true }).id : null, note: q.note ? str(q.note, 4000) : '', hand: true }); return { ok: true } },
  'agent.stop': (c, q) => { stopAgent(kept(c, q.id).id); return { ok: true } },
  /** What it did, newest first. What it wrote in other people's conversations stays theirs: only that they talked, and what it cost, is told. */
  'agent.runs': (c, q) => {
    const a = kept(c, q.id), l = all('SELECT id,user,cause,done,ct,et,usd FROM ai_chats WHERE agent=? AND ct<? ORDER BY ct DESC,rowid DESC LIMIT 31', a.id, +q.before || Number.MAX_SAFE_INTEGER)
    return {
      more: l.length > 30,
      list: l.slice(0, 30).map((r): AgentRun => {
        const own = r.user === c.uid, cause: AgentCause = js(r.cause, null) || { k: 'chat', by: r.user }, d = js(r.done, null), live = isLive(r.id)
        return { id: r.id, cause: own ? cause : { k: cause.k, by: cause.by, ...(cause.n ? { n: cause.n } : {}) }, ct: r.ct, et: r.et, ...(live ? { live } : {}), end: live ? null : d?.end || 'ok', text: own ? unlinked(d?.text || '') : '', on: own ? d?.on || [] : [], n: d?.n || 0, ...(d?.quiet ? { quiet: true } : {}), usd: r.usd, mine: own }
      }),
    }
  },
  /** The agents that can open a page. Whoever looks after the page sees all of them, also those that are for one person only. */
  'agent.here': (c, q) => {
    const p = need(c.uid, str(q.page, 40), 'view', { link: true }), r = roleIn(c.uid, p.ws), full = can(levelFor(c.uid, p.id), 'full')
    if (!r || r === 'guest') return []
    return [...agents.values()].filter((a) => a.ws === p.ws && !a.gone && (full || a.by === c.uid || a.open === 'team')).map((a) => ({ ...cardOf(a, c.uid), by: a.by, level: levelFor(a.id, p.id) })).filter((x) => x.level !== 'none')
  },
  /** Names for ids met in pages, of agents that are in none of this person's lists. */
  'agent.names': (c, q) => Object.fromEntries(arr(q.ids, 200).flatMap((id) => { const a = agents.get(id); return a && roleIn(c.uid, a.ws) ? [[id, { id, name: a.name, icon: a.icon }]] : [] })),
  'agent.olds': (c, q) => { const a = mine(c, q.id); return all('SELECT id,by,ct,data FROM agent_olds WHERE agent=? ORDER BY ct DESC', a.id).map((r) => { const d = js(r.data, {}); return { id: r.id, by: r.by, at: d.at || r.ct, name: d.name, icon: d.icon, job: d.job, when: (d.when || []).length, places: (d.places || []).length } }) },
  'agent.back': (c, q) => {
    const a = mine(c, q.id), d = js(get('SELECT data FROM agent_olds WHERE id=? AND agent=?', str(q.old, 40), a.id)?.data, null)
    if (!d) return bad('not_found')
    keepOld(a, '')
    // Places and rows that were given then are given again as they were, and count only as far as its owner still reaches.
    const n: AgentRec = { ...a, ...Object.fromEntries(TOLD.filter((k) => d[k] !== undefined).map((k) => [k, d[k]])), et: Date.now() }
    if (n.on && !n.job.trim()) n.on = false
    timed(n, a)
    saveAgent(n)
    if (a.on && !n.on) stopAgent(n.id)
    spread(n)
    return agentOut(n, c.uid)
  },
  'agent.draft': (c, q) => draft(c, str(q.ws, 40), str(q.text, 4000).trim() || bad('need_text')),
})

/* ---------- from a description ---------- */
const TXT = { type: 'string' }, LIST = (items: any) => ({ type: 'array', items }), OBJ = (properties: Record<string, any>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })
const DRAFT = OBJ({
  name: TXT, icon: TXT, about: TXT, job: TXT,
  when: LIST(OBJ({ kind: { type: 'string', enum: ['every', 'added', 'changed'] }, unit: { type: 'string', enum: ['day', 'week', 'month', ''] }, time: TXT, weekdays: LIST({ type: 'integer' }), day: { type: 'integer' }, database: TXT, column: TXT, value: TXT })),
  places: LIST(OBJ({ id: TXT, level: { type: 'string', enum: [...REACHES] } })), may: LIST({ type: 'string', enum: ['tell', 'comment', 'trash'] }), missing: TXT,
})
async function draft(c: Ctx, ws: string, text: string): Promise<AgentDraft> {
  needRole(c.uid, ws)
  if (!mayMake(c.uid, ws)) throw new Deny('agent_make')
  const set = aiSet(c.uid, ws)
  aiPace(c.uid)
  limit('agent.draft:' + c.uid, 30, 3600_000)
  const open = [...pages.values()].filter((p) => p.ws === ws && !p.tpl && p.kind !== 'sync' && !isRow(p) && !inTrash(p.id) && can(levelFor(c.uid, p.id), 'view')).sort((x, y) => y.et - x.et)
  const rows = open.filter((p) => p.kind === 'db').slice(0, 40), teams = [...spaces.values()].filter((s) => s.ws === ws && !s.arch && canSeeSpace(c.uid, s) && spaceLevel(c.uid, s) !== 'none')
  const cols = (p: PRec) => { const hide = keptFrom(c.uid, p.id, null); return (dbs.get(p.id)?.props || []).filter((x) => !hide.has(x.id) && x.type !== 'button') }
  const within = (p: PRec) => { let cur: PRec | undefined = p; for (let n = 0; cur?.parent && n < 50; n++) cur = pages.get(cur.parent); return cur?.space ? spaces.get(cur.space)?.name : undefined }
  const places = {
    teams: teams.map((s) => ({ id: s.id, name: s.name })), databases: rows.map((p) => ({ id: p.id, title: p.title, team: within(p), columns: cols(p).map((x) => ({ name: x.name, type: x.type, ...(x.opts?.length ? { options: x.opts.slice(0, 25).map((o) => o.name) } : {}) })) })),
    pages: open.filter((p) => p.kind !== 'db').slice(0, 120).map((p) => ({ id: p.id, title: p.title, team: within(p) })),
  }
  const r = await askJson<any>({ set, kind: 'agent', system: draftRules, user: `${boxed('workspace', places)}\n\n${boxed('request', text)}`, effort: 'medium', max: 16_000 }, DRAFT)
  const cut = (v: any, n: number) => String(v || '').trim().slice(0, n), fold = (s: any) => String(s || '').trim().toLowerCase(), when: AgentWhen[] = [], spot = new Map<string, AgentPlace>()
  for (const x of r.places || []) { const p = open.find((q) => q.id === x.id), s = teams.find((q) => q.id === x.id); if ((p || s) && spot.size < PLACES) spot.set(x.id, { k: p ? 'page' : 'space', id: x.id, level: oneOf(x.level, REACHES, 'view') }) }
  for (const x of (r.when || []).slice(0, WHENS)) {
    if (x.kind === 'every') { when.push({ k: 'every', unit: oneOf(x.unit, ['day', 'week', 'month'] as const, 'day'), n: 1, ...(x.unit === 'week' ? { days: (x.weekdays || []).length ? x.weekdays.map((d: any) => int(d, 0, 6, 0)) : [0] } : {}), ...(x.unit === 'month' ? { date: int(x.day, 1, 31, 1) } : {}), time: /^([01]\d|2[0-3]):[0-5]\d$/.test(x.time) ? x.time : '09:00' }); continue }
    const p = rows.find((q) => q.id === x.database)
    if (!p) continue
    let w = when.find((t) => t.k === 'rows' && t.db === p.id) as Extract<AgentWhen, { k: 'rows' }> | undefined
    if (!w) when.push((w = { k: 'rows', db: p.id, any: 'any', on: [] }))
    if (x.kind === 'added') { w.on.push({ k: 'added' }); continue }
    const col = cols(p).find((q) => fold(q.name) === fold(x.column)), o = col?.opts?.find((q) => fold(q.name) === fold(x.value))
    w.on.push(!col ? { k: 'edited', p: '*' } : { k: 'edited', p: col.id, ...(o ? { c: 'in', v: [o.id] } : col.type === 'checkbox' ? { c: 'checked' } : {}) })
  }
  const emoji = cut(r.icon, 12), d: AgentDraft = { name: cut(r.name, 60) || cut(text, 40), icon: /\p{Extended_Pictographic}/u.test(emoji) ? { t: 'emoji', v: emoji } : null, about: cut(r.about, 300), job: cut(r.job, 10_000), places: [...spot.values()], when, may: MAYS.filter((m) => (r.may || []).includes(m)), missing: cut(r.missing, 400) }
  return d
}
