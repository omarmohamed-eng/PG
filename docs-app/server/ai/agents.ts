// Agents at work: what starts them, one piece of work at a time, and what becomes of what they did.
// An agent acts under its own name. What it may reach is decided in access.ts, what it is told in words.ts,
// and each piece of work is a conversation in chat.ts that its owner can read and go on with.
import { isBot, NOTHING, type AgentCause } from '../../shared/agents.ts'
import type { AiPart, AiRef, AiStep } from '../../shared/ai.ts'
import { cellText } from '../../shared/engine.ts'
import { docText, walkDoc } from '../../shared/schema.ts'
import { all, get, js, kvGet, kvSet, run as sql } from '../db.ts'
import { can, Deny, isAdmin, levelFor } from '../access.ts'
import { agents, dbs, isRow, pages, saveAgent, users, type AgentRec, type PRec } from '../store.ts'
import { Calc, envFor, wsLang, wsTz } from '../compute.ts'
import { agreedDoc } from '../docs.ts'
import { hooks } from '../pages.ts'
import { bodyText, onSaid, reply } from '../social.ts'
import { calls, notify } from '../notify.ts'
import { fits, nextRun, onDaily, onTick } from '../auto.ts'
import { keptFrom } from '../keep.ts'
import { limit, type Ctx } from '../rpc.ts'
import { conns, rowOut, send } from '../rt.ts'
import { commentIn } from '../api/tools.ts'
import { rowOutApi, urlOf, type Api } from '../api/shape.ts'
import { apiOf, as, boxed, isLive, launch, onEnd, stopJobs, type Job, type Run } from './chat.ts'
import { aiSetBot, mayCall, monthStart, spentBy } from './client.ts'

/** Changes that come close together are one piece of work, and somebody who gave it a row may still change their mind. */
const HOLD = +(process.env.AGENT_HOLD || 12_000)
const ROWS = 50, HOURLY = 40, TRIES = 2, KEEP_DAYS = 90
const AGAIN = +(process.env.AGENT_AGAIN || 5 * 60_000)

/* ---------- what is waiting ---------- */
interface Moved { added: boolean; from: Record<string, any>; by: string | null }
interface Due { c: AgentCause; at: number; tries?: number; /** Its owner tries it while it is switched off. */ off?: boolean; rows?: Record<string, Moved> }
interface Wait { list: Due[]; rows: Record<string, Moved>; /** When the rows are looked at, and since when the first of them waits. */ at: number; since: number }
const waits = new Map<string, Wait>(), timers = new Map<string, NodeJS.Timeout>(), kept = new Map<string, NodeJS.Timeout>()
/** The work going on: one piece by itself, and up to three for people who asked. */
const alone = new Map<string, string>(), asked = new Map<string, Set<string>>(), begun = new Map<string, number[]>()
const ASKED = new Set<AgentCause['k']>(['mention', 'reply', 'assign', 'hand'])
const waitOf = (id: string): Wait => { let w = waits.get(id); if (!w) waits.set(id, (w = { list: [], rows: {}, at: 0, since: 0 })); return w }
/** Written down shortly after, so that nothing is forgotten when the app starts again. */
function keepWait(id: string) {
  if (kept.has(id)) return
  kept.set(id, setTimeout(() => { kept.delete(id); const w = waits.get(id); sql('UPDATE agents SET wait=? WHERE id=?', w ? JSON.stringify(w) : null, id) }, 300))
}
function arm(id: string) {
  clearTimeout(timers.get(id))
  timers.delete(id)
  const w = waits.get(id)
  if (!w) return
  if (!w.list.length && !Object.keys(w.rows).length) { waits.delete(id); keepWait(id); return }
  keepWait(id)
  const now = Date.now(), free = !alone.has(id), slow = free ? pace(id, now) : 0
  const at = [...w.list.filter((d) => (ASKED.has(d.c.k) ? (asked.get(id)?.size || 0) < 3 : free)).map((d) => (ASKED.has(d.c.k) ? d.at : Math.max(d.at, now + slow))), ...(free && Object.keys(w.rows).length ? [Math.max(w.at, now + slow)] : [])]
  if (at.length) timers.set(id, setTimeout(() => next(id), Math.max(0, Math.min(...at) - now)))
}
/** How long until it may start by itself again: a busy table must not keep it running all day. */
function pace(id: string, now: number): number {
  const l = (begun.get(id) || []).filter((t) => now - t < 3600_000)
  begun.set(id, l)
  return l.length < HOURLY ? 0 : l[0] + 3600_000 - now
}
export function give(id: string, c: AgentCause, o: { after?: number; off?: boolean; tries?: number; rows?: Record<string, Moved> } = {}) {
  const w = waitOf(id)
  // The clock striking twice while it is busy is one piece of work.
  if (c.k === 'every' && !o.tries && w.list.some((d) => d.c.k === 'every')) return
  if (w.list.length >= 100) w.list.splice(0, w.list.length - 99)
  w.list.push({ c, at: Date.now() + (o.after || 0), ...(o.off ? { off: true } : {}), ...(o.tries ? { tries: o.tries } : {}), ...(o.rows ? { rows: o.rows } : {}) })
  arm(id)
}
function next(id: string) {
  timers.delete(id)
  const a = agents.get(id), w = waits.get(id)
  if (!a || a.gone || !w) { waits.delete(id); return }
  const now = Date.now(), take = (d: Due) => { w.list.splice(w.list.indexOf(d), 1); return d }
  for (const d of w.list.filter((x) => ASKED.has(x.c.k) && x.at <= now)) if ((asked.get(id)?.size || 0) < 3) begin(a, take(d))
  if (!alone.has(id) && !pace(id, now)) {
    const d = w.list.find((x) => !ASKED.has(x.c.k) && x.at <= now)
    if (d) begin(a, take(d))
    else if (w.at <= now) { const r = ready(a, w); if (r) begin(a, r) }
  }
  arm(id)
}

/* ---------- rows ---------- */
const { edited, added } = hooks
hooks.edited = (p, old, c) => { edited(p, old, c); moved(p, old, false, c) }
hooks.added = (p, c) => { added(p, c); moved(p, {}, true, c) }
function moved(p: PRec, from: Record<string, any>, isNew: boolean, c: Ctx) {
  // What an agent changes, or an automation that an agent set off, starts no agent.
  if (!p.parent || p.tpl || c.bot || isBot(c.uid)) return
  for (const a of agents.values()) {
    if (!a.on || a.gone || a.ws !== p.ws || !a.when.some((t) => t.k === 'rows' && t.db === p.parent)) continue
    const w = waitOf(a.id), now = Date.now(), had = w.rows[p.id], first = !Object.keys(w.rows).length
    if (had) { had.added ||= isNew; for (const k in from) if (!(k in had.from)) had.from[k] = from[k] } else if (Object.keys(w.rows).length < 2000) w.rows[p.id] = { added: isNew, from: { ...from }, by: c.uid || null }
    if (first) w.since = now
    w.at = Math.min(now + HOLD, w.since + 10 * HOLD)
    arm(a.id)
  }
}
/** The rows of one database that are what the agent waits for. Those that are not are forgotten. */
function ready(a: AgentRec, w: Wait): Due | null {
  const now = Date.now()
  for (const db of new Set(Object.keys(w.rows).map((id) => pages.get(id)?.parent))) {
    const d = db ? dbs.get(db) : null, ts = a.when.filter((t) => t.k === 'rows' && t.db === db), hit: Record<string, Moved> = {}
    const env = envFor(a.ws), calc = new Calc(env)
    for (const id of Object.keys(w.rows)) {
      const p = pages.get(id), m = w.rows[id]
      if ((p?.parent || undefined) !== (db || undefined)) continue
      if (Object.keys(hit).length >= ROWS) break
      delete w.rows[id]
      if (!p || !d || p.trashed || !can(levelFor(a.id, id), 'view')) continue
      const hide = keptFrom(a.id, d.id, id), row = rowOut(p, calc, hide)
      if (ts.some((t) => t.k === 'rows' && fits({ any: t.any, triggers: t.on }, d.props, row, hide, m, env))) hit[id] = m
    }
    const n = Object.keys(hit).length
    if (n) return { c: { k: 'rows', on: refTo(pages.get(db!)!), n }, at: now, rows: hit }
  }
  return null
}

/* ---------- people ---------- */
const refTo = (p: PRec): AiRef => ({ id: p.id, title: p.title, icon: p.icon, kind: p.kind === 'db' ? 'db' : 'page', ...(isRow(p) ? { row: true } : {}) })
calls.push((id, n) => {
  const a = agents.get(id), p = n.page ? pages.get(n.page) : null
  if (!a || a.gone || !p || !n.by || isBot(n.by) || !mayCall(n.by, a)) return
  const base = { by: n.by, on: refTo(p) }
  if (n.kind === 'assign') return give(id, { k: 'assign', ...base, s: n.data?.prop }, { after: HOLD })
  if (n.kind === 'mention' && !n.data?.thread) return give(id, { k: 'mention', ...base, block: n.data?.block, s: n.data?.text || '' }, { after: HOLD })
  if (n.kind !== 'mention' && n.kind !== 'reply') return
  // In a thread between people it speaks when it is spoken to: by name, or right after its own words.
  if (n.kind === 'reply' && get('SELECT by FROM comments WHERE thread=? ORDER BY ct DESC,rowid DESC LIMIT 1 OFFSET 1', n.data?.thread)?.by !== id) return
  give(id, { k: n.kind, ...base, thread: n.data.thread, s: n.data.text })
})
onSaid.push((page, thread, by, body) => {
  if (isBot(by) || !users.has(by)) return
  const p = pages.get(page)!, up = new Set<string>()
  for (let cur: PRec | undefined = p, n = 0; cur && n < 100; n++) { up.add(cur.id); cur = cur.parent ? pages.get(cur.parent) : undefined }
  for (const a of agents.values()) {
    if (!a.on || a.gone || a.ws !== p.ws || !a.when.some((t) => t.k === 'talk' && up.has(t.page))) continue
    // Already called by name, or in the middle of a talk with it.
    if (body.some((x) => x?.u === a.id) || get('SELECT by FROM comments WHERE thread=? ORDER BY ct DESC,rowid DESC LIMIT 1 OFFSET 1', thread)?.by === a.id) { if (mayCall(by, a)) continue }
    give(a.id, { k: 'talk', by, on: refTo(p), thread, s: bodyText(body).slice(0, 300) })
  }
})
/** From an automation, a button, or "run now". The person it runs as is the one it works for. */
export function sendAgent(uid: string, id: string, o: { page?: string | null; note?: string; hand?: boolean }) {
  const a = agents.get(id), p = o.page ? pages.get(o.page) : null
  if (!a || a.gone) throw new Deny('agent_gone', 404)
  if (!mayCall(uid, a)) throw new Deny('agent_no')
  if (!a.job.trim()) throw new Deny('agent_job', 400)
  const own = uid === a.by
  if (!a.on && !(own && o.hand)) throw new Deny('agent_off')
  aiSetBot(a)
  limit('agent:' + uid + id, 60, 3600_000)
  give(id, { k: o.hand ? 'hand' : 'auto', by: uid, on: p ? refTo(p) : null, ...(o.note?.trim() ? { s: o.note.trim().slice(0, 4000) } : {}) }, { off: o.hand && own })
}

/* ---------- the clock ---------- */
onTick.push((now) => {
  for (const a of agents.values()) {
    if (!a.on || a.gone) continue
    let due = false
    for (const t of a.when) if (t.k === 'every' && t.next && t.next <= now) { t.next = nextRun(t, now, wsTz(a.ws)); due = true }
    if (due) { saveAgent(a); give(a.id, { k: 'every' }) }
  }
})

/* ---------- going to work ---------- */
export const stateOf = (a: AgentRec): string | null => { if (!a.job.trim()) return 'agent_job'; try { aiSetBot(a); return null } catch (e: any) { return e.code || 'ai_failed' } }
function begin(a: AgentRec, d: Due) {
  const { c } = d, by = c.k === 'every' || c.k === 'rows' ? null : c.by || null
  const j: Job = { a, cause: c, by, shown: by && c.on?.id && c.k !== 'talk' ? [c.on.id] : [], alone: true }
  as(j, () => {
    const no = a.on || d.off ? stateOf(a) : 'agent_off'
    if (no) return refuse(j, no)
    if (by && c.on?.id && !can(levelFor(a.id, c.on.id), 'view')) return refuse(j, 'agent_blind')
    let ev: string | null
    try { ev = eventFor(j, d) } catch (e) { console.error('agent', e); return refuse(j, 'ai_failed') }
    if (ev === null) return
    try {
      const id = launch(j, c.s || c.on?.title || a.name, ev), now = Date.now()
      if (ASKED.has(c.k)) { let s = asked.get(a.id); if (!s) asked.set(a.id, (s = new Set())); s.add(id) } else { alone.set(a.id, id); begun.set(a.id, [...(begun.get(a.id) || []), now]) }
      doing.set(id, d)
      a.last = now
      saveAgent(a)
      busy(j, true)
      news(a)
    } catch (e: any) { refuse(j, e.code || 'ai_failed') }
  })
}
const doing = new Map<string, Due>()
/** Its owner's and the administrators' open pages look again. */
export const news = (a: AgentRec) => { for (const c of conns) if (c.uid && c.ws === a.ws && (c.uid === a.by || isAdmin(c.uid, a.ws))) send(c, { t: 'agent', id: a.id }) }
/** People on the page see that it is being looked at. */
function busy(j: Job, on: boolean) {
  const page = j.by && j.cause.k !== 'hand' && j.cause.k !== 'auto' ? j.cause.on?.id : null
  if (page) for (const c of conns) if (c.docs.has(page) && can(levelFor(c.uid, page, { link: true }), 'view')) send(c, { t: 'agent', id: j.a.id, page, thread: j.cause.thread || null, on })
}

/* ---------- what it is told about this start ---------- */
const blockIn = (page: string, block: string) => { let s: string | null = null, named = new Set<string>(); walkDoc(agreedDoc(page), (n, b) => { const at = b?.attrs?.id === block ? b : n.attrs?.id === block ? n : null; if (at && s === null) s = docText(at); if (n.type === 'mention' && n.attrs?.id && b?.attrs?.id === block) named.add(n.attrs.id) }); return s === null ? null : { text: s as string, named } }
const talk = (c: Api, thread: string) => {
  const t = get('SELECT * FROM threads WHERE id=?', thread)
  return t && { ...(t.quote ? { about_the_words: t.quote } : {}), thread, comments: all('SELECT by,ct,body FROM comments WHERE thread=? ORDER BY ct DESC,rowid DESC LIMIT 30', thread).reverse().map((m) => ({ by: m.by === c.uid ? 'you' : (agents.get(m.by) || users.get(m.by))?.name || 'someone', at: new Date(m.ct).toISOString(), text: bodyText(js(m.body, [])).slice(0, 5000) })) }
}
const ask = (who: string, words: string) => `What ${who} asks you:\n${boxed('request', words)}`
/** The start of this piece of work, or nothing if it came to nothing in the meantime. */
function eventFor(j: Job, d: Due): string | null {
  const { a, cause: c } = j, api = apiOf(j), p = c.on?.id ? pages.get(c.on.id) : null, who = users.get(j.by || '')?.name || 'Somebody'
  const before = get("SELECT ct,done FROM ai_chats WHERE agent=? AND cause IS NOT NULL AND done IS NOT NULL ORDER BY ct DESC LIMIT 1", a.id), said = js(before?.done, null)
  const last = said?.end === 'ok' && !said.quiet ? `\nYour last report, for comparison:\n${boxed('last_report', { at: new Date(before!.ct).toISOString(), report: String(said.text || '').slice(0, 2000) })}` : ''
  switch (c.k) {
    case 'every': return `It is time for your job.${last}`
    case 'rows': {
      const db = dbs.get(c.on!.id)!, calc = new Calc(api.env), list: any[] = []
      for (const [id, m] of Object.entries(d.rows || {})) {
        const r = pages.get(id)
        if (!r || r.trashed) continue
        const hide = keptFrom(a.id, db.id, id), props = db.props.filter((x) => !hide.has(x.id)), row = rowOut(r, calc, hide), now = rowOutApi(api, props, row)
        const was = Object.entries(m.from).flatMap(([k, v]) => { const x = props.find((q) => q.id === k || (k === 'title' && q.type === 'title')); return x ? [[x.name, cellText(x, { ...row, title: k === 'title' ? v : row.title, props: { ...row.props, [k]: v } } as any, api.env) || null]] : [] })
        list.push({ ...now, ...(m.added ? { just_added: true } : {}), ...(was.length && !m.added ? { was_before: Object.fromEntries(was) } : {}), ...(users.has(m.by || '') ? { changed_by: users.get(m.by!)!.name } : {}) })
      }
      return list.length ? `${list.length === 1 ? 'This row has' : 'These rows have'} just been added or changed in the database. Do your job for ${list.length === 1 ? 'it' : 'them'}.\n${boxed('changes', { database: { id: db.id, title: c.on!.title }, rows: list })}${last}` : null
    }
    case 'talk': return `There is a new comment. Do what your job says about comments. If it calls for an answer, your last message is posted in the same thread; if not, answer NOTHING.\n${boxed('comments', { page: { id: p!.id, title: p!.title, url: urlOf(api, p!.id) }, ...talk(api, c.thread!) })}`
    case 'mention': case 'reply': {
      if (c.thread) { const t = talk(api, c.thread); return t ? `${who} ${c.k === 'reply' ? 'answered you' : 'mentioned you'} in a comment. Your last message is posted as your answer in the same thread.\n${boxed('comments', { page: { id: p!.id, title: p!.title, url: urlOf(api, p!.id) }, ...t })}\n${ask(who, t.comments.at(-1)?.text || c.s || '')}` : null }
      const b = c.block ? blockIn(p!.id, c.block) : null
      if (!b?.named.has(a.id)) return null
      // They may still be writing the sentence that its name stands in.
      if (b.text.slice(0, 200) !== (c.s || '').slice(0, 200) && (d.tries || 0) < 10) { give(a.id, { ...c, s: b.text }, { after: HOLD, tries: (d.tries || 0) + 1 }); return null }
      return `${who} mentioned you in the text of a page. If they want something written there and you may write in the page, write it next to the block with the id "${c.block}". Your last message is posted as a comment on that block.\n${boxed('page', { id: p!.id, title: p!.title, url: urlOf(api, p!.id), block: c.block })}\n${ask(who, b.text)}`
    }
    case 'assign': {
      const x = p?.parent ? dbs.get(p.parent)?.props.filter((q) => q.type === 'person' && ((p.props[q.id] as string[]) || []).includes(a.id)) : []
      if (!p || p.trashed || !x?.length) return null
      const hide = keptFrom(a.id, p.parent!, p.id)
      return `${who} gave you this row, in the column "${x[0].name}". Read its page, and do what it calls for as far as that is your job. Your last message is posted as a comment on it.\n${boxed('row', rowOutApi(api, dbs.get(p.parent!)!.props.filter((q) => !hide.has(q.id)), rowOut(p, new Calc(api.env), hide)))}`
    }
    case 'hand': case 'auto': case 'chat': return `${c.k === 'hand' ? `${who} asks you to do your job now` : 'An automation or a button calls you'}${p ? `, about the ${isRow(p) ? 'row' : 'page'} "${p.title}" (${p.id})` : ''}. Your last message reaches ${c.k === 'hand' ? 'them' : 'your owner'} in the inbox.${c.s ? `\n${ask(who, c.s)}` : ''}${last}`
  }
}

/* ---------- what becomes of it ---------- */
/** A report without the signs of Markdown, with links by name. */
const plain = (md: string) => md.replace(/\u27e6\d+\u27e7/g, '').replace(/^#{1,6}\s+/gm, '').replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/`([^`\n]+)`/g, '$1').replace(/^\s*[*+]\s+/gm, '- ').replace(/\n{3,}/g, '\n\n').trim()
/** Words alone, for places that show no links. */
export const unlinked = (s: string) => s.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, '$1')
/** The same as the parts of a comment: pages and people become what they are elsewhere in the app. */
function parts(c: Api, md: string): any[] {
  const s = plain(md).slice(0, 4500), out: any[] = []
  let at = 0
  for (const m of s.matchAll(/\[([^\]\n]+)\]\(([^)\s]+)\)/g)) {
    const id = /\/p\/([\w-]{6,40})/.exec(m[2])?.[1], p = id ? pages.get(id) : null
    out.push(...commentIn(c, s.slice(at, m.index)), ...(p?.ws === c.ws ? [{ p: p.id, n: m[1] }] : [`${m[1]} (${m[2]})`]))
    at = m.index! + m[0].length
  }
  return [...out, ...commentIn(c, s.slice(at))].filter((x) => x !== '')
}
const SORRY: Record<string, [string, string]> = {
  agent_off: ['أنا متوقف دلوقتي. صاحبي {o} يقدر يشغّلني تاني من شاشة المساعدين.', 'I am switched off at the moment. {o} can switch me on again on the Agents screen.'],
  agent_blind: ['مش قادر أفتح الصفحة دي، لأن {o} اللي بشتغله مايقدرش يفتحها.', 'I cannot open this page, because {o}, whom I work for, cannot open it.'],
  agent_cap: ['وصلت لحد الشهر بتاعي، فمش هقدر أكمّل قبل أول الشهر الجاي إلا لو {o} زوّد الحد.', 'I have reached my limit for this month, so I cannot go on before next month unless {o} raises it.'],
  other: ['حصلت مشكلة ومعرفتش أكمّل. جرّب تنده عليّا تاني بعد شوية.', 'Something went wrong and I could not finish. Try calling me again in a while.'],
}
const sorry = (a: AgentRec, code: string) => { const s = (SORRY[code] || SORRY.other)[wsLang(a.ws) === 'en' ? 1 : 0]; return s.replace('{o}', users.get(a.by)?.name || '') }
/** Tells the owner that something keeps it from working, once and not every time. */
function refuse(j: Job, code: string) {
  const { a, cause: c } = j
  if (j.by && c.k !== 'auto') answer(j, apiOf(j), sorry(a, code))
  if (a.err === code) return
  a.err = code
  saveAgent(a)
  if (code !== 'agent_off' && users.has(a.by)) notify(a.by, { kind: 'agent', ws: a.ws, by: a.id, data: { err: code } })
  news(a)
}
/** To whoever asked, where they asked. */
function answer(j: Job, c: Api, md: string, chat?: string) {
  const { a, cause: k } = j, page = k.on?.id
  if (page && pages.has(page) && ['talk', 'mention', 'reply', 'assign'].includes(k.k)) return reply(page, a.id, parts(c, md), { thread: k.thread, block: k.thread ? null : k.block, quote: k.thread || !k.block ? null : k.s?.slice(0, 200) })
  if (j.by) notify(j.by, { kind: 'agent', ws: a.ws, by: a.id, page: page && can(levelFor(j.by, page), 'view') ? page : null, data: { text: unlinked(plain(md)).slice(0, 1500), ...(chat && j.by === a.by ? { chat } : {}) } })
}
onEnd.push((r: Run, j: Job, end: string | null) => {
  const { a } = j
  limits(a)
  if (!j.alone) return
  const d = doing.get(r.chat.id)
  doing.delete(r.chat.id)
  if (alone.get(a.id) === r.chat.id) alone.delete(a.id)
  asked.get(a.id)?.delete(r.chat.id)
  const steps = r.parts.filter((p): p is AiStep => p.k === 'step'), did = steps.filter((p) => p.st === 'ok' && WRITES.has(p.op))
  const text = r.parts.slice(r.parts.findLastIndex((p) => p.k === 'step') + 1).filter((p): p is Extract<AiPart, { k: 'text' }> => p.k === 'text').map((p) => p.s).join('\n').trim()
  const quiet = !end && (!text || NOTHING.test(text)), on = new Map<string, AiRef>()
  for (const s of did) for (const x of s.on || []) if (x.id) on.set(x.id, x)
  sql('UPDATE ai_chats SET done=? WHERE id=?', JSON.stringify({ end: end || 'ok', text: quiet ? '' : plain(text).slice(0, 4000), on: [...on.values()].slice(0, 12), n: did.length, ...(quiet ? { quiet: true } : {}) }), r.chat.id)
  busy(j, false)
  const now = agents.get(a.id)
  if (now && !now.gone) {
    // The service was down for a moment, and nothing has been changed yet: the same work once more, a little later.
    if (end && ['ai_busy', 'ai_net', 'ai_failed'].includes(end) && !did.length && d && (d.tries || 0) < TRIES) give(a.id, d.c, { after: AGAIN * (d.tries ? 4 : 1), tries: (d.tries || 0) + 1, rows: d.rows, off: d.off })
    else {
      const was = now.err
      now.err = end && end !== 'ai_stopped' ? end : null
      saveAgent(now)
      if (!end) { if (j.by && j.cause.k !== 'auto') { if (!quiet || j.cause.k !== 'talk') answer(j, r.c, quiet ? (wsLang(a.ws) === 'en' ? 'There was nothing to do.' : 'مفيش حاجة محتاجة تتعمل.') : text, r.chat.id) } else if (!quiet && now.tell === 'all') notify(a.by, { kind: 'agent', ws: a.ws, by: a.id, data: { text: unlinked(plain(text)).slice(0, 1500), chat: r.chat.id } }) }
      else if (end !== 'ai_stopped') { if (j.by && j.cause.k !== 'auto') answer(j, r.c, sorry(a, end)); if (was !== end) notify(a.by, { kind: 'agent', ws: a.ws, by: a.id, data: { err: end, chat: r.chat.id } }) }
    }
  }
  news(a)
  arm(a.id)
})
export const WRITES = new Set(['create_page', 'update_page', 'add_rows', 'update_rows', 'create_database', 'update_database', 'add_comment', 'move_page', 'move_to_trash', 'send_note'])
/** Its owner hears when most of the month's money is gone, and when all of it is. */
function limits(a: AgentRec) {
  if (!a.cap) return
  const usd = spentBy(a.id, a.ws), at = usd >= a.cap ? 100 : usd >= a.cap * 0.8 ? 80 : 0, key = 'agent.cap:' + a.id, mark = `${monthStart(a.ws)}:${a.cap}:`
  const had = kvGet(key), told = had?.startsWith(mark) ? +had.slice(mark.length) : 0
  if (at <= told) return
  kvSet(key, mark + at)
  notify(a.by, { kind: 'agent', ws: a.ws, by: a.id, data: { cap: at, usd: Math.round(usd * 100) / 100, of: a.cap } })
}
/** Takes away what was waiting, and stops what it does by itself. */
export function stopAgent(id: string) { waits.delete(id); arm(id); clearTimeout(timers.get(id)); timers.delete(id); keepWait(id); stopJobs(id) }
export const working = (id: string) => alone.has(id) || !!asked.get(id)?.size

/* ---------- starting again ---------- */
export function agentBoot() {
  for (const r of all('SELECT * FROM ai_chats WHERE cause IS NOT NULL AND done IS NULL')) {
    if (isLive(r.id)) continue
    sql('UPDATE ai_chats SET done=? WHERE id=?', JSON.stringify({ end: 'ai_lost', text: '', on: [], n: 0 }), r.id)
    const a = agents.get(r.agent), c: AgentCause = js(r.cause), t = get("SELECT undo FROM ai_turns WHERE chat=? AND role='assistant' ORDER BY n DESC LIMIT 1", r.id)
    // Work that was cut off before it changed anything is begun again. Rows are not kept with it, so those are left to the owner.
    if (a && !a.gone && c && c.k !== 'rows' && (!t || t.undo === '{}')) give(a.id, c, { after: 5000, tries: TRIES })
    else if (a && !a.gone) { a.err = 'ai_lost'; saveAgent(a); notify(a.by, { kind: 'agent', ws: a.ws, by: a.id, data: { err: 'ai_lost', chat: r.id } }) }
  }
  for (const r of all('SELECT id,wait FROM agents WHERE wait IS NOT NULL AND gone IS NULL')) {
    const w: Wait | null = js(r.wait, null)
    if (!w?.list) continue
    const had = waits.get(r.id)
    waits.set(r.id, { ...w, list: [...w.list, ...(had?.list || [])] })
    arm(r.id)
  }
}
onDaily(() => {
  const old = Date.now() - KEEP_DAYS * 864e5
  sql('DELETE FROM ai_turns WHERE chat IN (SELECT id FROM ai_chats WHERE cause IS NOT NULL AND et<?)', old)
  sql('DELETE FROM ai_chats WHERE cause IS NOT NULL AND et<?', old)
})
