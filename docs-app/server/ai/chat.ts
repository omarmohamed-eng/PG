// Conversations with the assistant. A run goes on here, on the server: closing the tab does not stop it,
// and every tab the person has open follows along.
import { bulk, type AiChat, type AiPart, type AiRef, type AiSrc, type AiStep, type AiTurn } from '../../shared/ai.ts'
import { dayName, toWall, wallDay, wallTime } from '../../shared/dates.ts'
import { all, get, js, newId, run as sql, tx } from '../db.ts'
import { Deny, levelFor, roleIn } from '../access.ts'
import { dbs, isRow, pages, spaces, users, wss, type PRec } from '../store.ts'
import { envFor } from '../compute.ts'
import { toUser } from '../rt.ts'
import { audit, def, sha, type Ctx } from '../rpc.ts'
import { check, opBy, OPS, type Op } from '../api/tools.ts'
import { explain, runOp } from '../api/run.ts'
import { chatText } from './text.ts'
import { find, iconIn, type Api } from '../api/shape.ts'
import { aiError, aiPace, aiSet, askText, badJson, base, clientOf, record, type AiSet, type BlockIn, type Message, type MsgIn } from './client.ts'
import { talkRules, TITLE } from './words.ts'
import { takeFile, whole } from './files.ts'
import { before, undo, type Undo } from './undo.ts'

const STEPS = 60, FULL = 800_000, WAIT = 30 * 60_000, MANY = 25

/* ---------- what is kept ---------- */
interface ChatRec { id: string; ws: string; user: string; title: string; page: string | null; model: string; setup: string; free: string[]; size: number; box: string | null; ct: number; et: number }
/** Fixed when a conversation starts: what Claude is told and which tools it has. Changing either later would make it lose its thread. */
interface Setup { system: string; tools: any[]; model: string }
type Backs = Record<string, { list: Undo[]; done?: number; told?: boolean }>
interface Run {
  chat: ChatRec; turn: string; uid: string; c: Api; set: AiSet; setup: Setup; deep: boolean; may: boolean
  past: MsgIn[]; api: MsgIn[]; parts: AiPart[]; backs: Backs; stop: AbortController
  asks: Map<string, (v: 'yes' | 'no' | 'all' | 'late') => void>
  out: Map<number, { at: number; add: string } | null>; timer: NodeJS.Timeout | null
  /** The words of the answer being written, as they came, in case it is stopped halfway. */
  raw: string
}
const live = new Map<string, Run>()

const chatRec = (id: string): ChatRec | null => { const r = get('SELECT * FROM ai_chats WHERE id=?', id); return r ? ({ ...r, free: js(r.free, []) } as any) : null }
function mine(c: Ctx, id: any): ChatRec { const r = typeof id === 'string' ? chatRec(id) : null; if (!r || r.user !== c.uid || !roleIn(c.uid, r.ws)) throw new Deny('not_found', 404); return r }
const chatOut = (r: ChatRec): AiChat => { const l = live.get(r.id); return { id: r.id, title: r.title, page: r.page, ct: r.ct, et: r.et, size: r.size, model: r.model, ...(l ? { live: true, ...(l.asks.size ? { ask: true } : {}) } : {}) } }
const turnOut = (r: any): AiTurn => { const l = live.get(r.chat); return { id: r.id, role: r.role, ct: r.ct, parts: l?.turn === r.id ? l!.parts : js(r.parts, []), ...(l?.turn === r.id ? { live: true } : {}) } }
const keep = (r: Run, on = true) => sql('UPDATE ai_turns SET parts=?,api=?,undo=?,live=? WHERE id=?', JSON.stringify(r.parts), JSON.stringify(r.api), JSON.stringify(r.backs), on ? 1 : null, r.turn)

/* ---------- telling the person's tabs ---------- */
function flush(r: Run) {
  if (r.timer) clearTimeout(r.timer)
  r.timer = null
  for (const [i, d] of r.out) toUser(r.uid, { t: 'ai', chat: r.chat.id, turn: r.turn, i, ...(d ? d : { part: r.parts[i] }) })
  r.out.clear()
}
const soon = (r: Run) => { r.timer ||= setTimeout(() => flush(r), 40) }
/** Marks a part as changed as a whole. */
const show = (r: Run, i: number) => { r.out.set(i, null); soon(r) }
function write(r: Run, i: number, add: string) {
  const p = r.parts[i] as { s: string }
  const d = r.out.get(i)
  if (d) d.add += add; else if (d === undefined) r.out.set(i, { at: p.s.length, add })
  p.s += add
  soon(r)
}
const add = (r: Run, p: AiPart) => { r.parts.push(p); show(r, r.parts.length - 1); return r.parts.length - 1 }

/* ---------- what a step is about ---------- */
const refTo = (p: PRec): AiRef => ({ id: p.id, title: p.title, icon: p.icon, kind: p.kind === 'db' ? 'db' : 'page', ...(isRow(p) ? { row: true } : {}) })
const FEW = 5
export function about(c: Api, op: string, a: any): Partial<AiStep> {
  const ref = (v: any): AiRef | null => { try { return refTo(find(c, v)) } catch { return null } }
  const refs = (vs: any[]) => ({ on: vs.slice(0, FEW).map(ref).filter((x): x is AiRef => !!x), n: vs.length })
  const team = (v: any): AiRef | null => { const s = spaces.get(v) || [...spaces.values()].find((x) => x.ws === c.ws && x.name === v); return s ? { id: '', title: s.name, icon: s.icon } : null }
  const icon = (v: any) => { try { return v ? iconIn(v) : null } catch { return null } }
  const cut = (s: any, n = 300) => String(s ?? '').slice(0, n)
  const list = (v: any): any[] => (Array.isArray(v) ? v : [])
  const one = (v: any) => { const x = ref(v); return x ? { on: [x] } : {} }
  switch (op) {
    case 'search': return { q: cut(a.query), ...(a.in ? { to: team(a.in) || ref(a.in) } : {}) }
    case 'fetch': case 'get_database': return one(a.id)
    case 'query_database': return { ...one(a.id), ...(a.search ? { q: cut(a.search) } : {}) }
    case 'list_pages': return a.in ? { to: team(a.in) || ref(a.in) } : {}
    case 'list_comments': return one(a.page)
    case 'list_people': return a.query ? { q: cut(a.query) } : {}
    case 'create_page': case 'create_database': return { on: [{ id: '', title: cut(a.title), icon: icon(a.icon), kind: op === 'create_page' ? 'page' : 'db' }], to: a.in ? team(a.in) || ref(a.in) : null }
    case 'update_page': return { ...one(a.id), what: [a.title !== undefined && 'title', a.icon !== undefined && 'icon', a.cover !== undefined && 'cover', a.properties && 'values', ['content', 'edits', 'append', 'prepend'].some((k) => a[k] !== undefined) && 'text'].filter(Boolean) as string[] }
    case 'add_rows': return { ...one(a.database), n: list(a.rows).length }
    case 'update_rows': return { ...refs(list(a.rows).map((r) => r?.id)), what: [...new Set(list(a.rows).flatMap((r) => [...(r?.title !== undefined ? ['title'] : []), ...Object.keys(r?.properties || {})]))].slice(0, 8) }
    case 'update_database': return { ...one(a.id), what: [...list(a.add_columns), ...list(a.change_columns)].map((x) => cut(x?.name, 60)).concat(list(a.remove_columns).map((x) => cut(x, 60)), list(a.add_views).map((v) => cut(v?.name || v?.type, 60)), list(a.remove_views).map((x) => cut(x, 60))).filter(Boolean).slice(0, 8) }
    case 'add_comment': return { ...one(a.page), q: cut(a.text, 1000) }
    case 'move_page': return { ...one(a.id), to: a.to === 'private' ? { id: '', title: '' } : team(a.to) || ref(a.to) }
    case 'move_to_trash': return { ...refs(list(a.ids)), ...(a.restore ? { what: ['restore'] } : {}) }
  }
  return {}
}
/** What the step turned out to be, for the card. */
function result(op: string, out: any): Partial<AiStep> {
  switch (op) {
    case 'search': return { n: out.results.length, on: out.results.slice(0, 8).map((x: any) => pages.get(x.id)).filter(Boolean).map(refTo) }
    case 'query_database': return { n: out.total ?? out.groups?.length }
    case 'list_people': return { n: out.people.length }
    case 'list_comments': return { n: out.threads.length }
    case 'create_page': case 'create_database': { const p = pages.get(out.id); return p ? { on: [refTo(p)] } : {} }
    case 'update_page': case 'update_database': case 'move_page': { const p = pages.get(out.id); return p ? { on: [refTo(p)] } : {} }
  }
  return {}
}
/** Steps the app asks about by itself: others would notice them, or something would be lost. */
function risky(c: Api, op: string, a: any): string | null {
  switch (op) {
    case 'move_to_trash': return a.restore ? null : 'trash'
    case 'add_comment': return 'comment'
    case 'update_rows': return a.rows?.length > MANY ? 'many' : null
    case 'update_database': {
      if (a.remove_columns?.length) return 'columns'
      const d = (() => { try { return dbs.get(find(c, a.id).id) } catch { return null } })()
      const named = (n: any) => d?.props.find((x) => x.id === n || x.name.trim().toLowerCase() === String(n ?? '').trim().toLowerCase())
      return (a.change_columns || []).some((x: any) => { const was = named(x?.name); return !!was && ((!!x.type && x.type !== was.type && !(x.type === 'multi_select' && was.type === 'multi')) || (Array.isArray(x.options) && (was.opts || []).some((o) => !x.options.some((q: any) => (q?.name ?? q) === o.name)))) }) ? 'values' : null
    }
    case 'move_page': {
      const root = (p?: PRec): string => { let x = p; while (x?.parent && pages.get(x.parent)) x = pages.get(x.parent); return x?.space || 'private' }
      try { const p = find(c, a.id), to = a.to === 'private' ? 'private' : spaces.has(a.to) ? a.to : [...spaces.values()].find((x) => x.ws === c.ws && x.name === a.to)?.id || root(find(c, a.to)); return root(p) === to ? null : 'move' } catch { return null }
    }
  }
  return null
}

/* ---------- one step ---------- */
type Result = Extract<BlockIn, { type: 'tool_result' }>
const NO: Record<string, string> = {
  off: 'Changes are switched off for this message, so nothing was changed. Tell the person what you would change, and that the switch under the message box turns changes on.',
  no: 'The person said no, so this was not done. Do not try another way to do the same thing.',
  late: 'The person did not answer, so this was not done.',
  stop: 'The person stopped the assistant before this was done.',
  lost: 'The app restarted before this was done.',
}
async function step(r: Run, b: { id: string; name: string; input: any }): Promise<Result> {
  let i = r.parts.findIndex((p) => p.k === 'step' && p.id === b.id)
  if (i < 0) i = add(r, { k: 'step', id: b.id, op: b.name, st: 'run' })
  const p = r.parts[i] as AiStep
  const set = (x: Partial<AiStep>) => { Object.assign(p, x); show(r, i) }
  const fail = (text: string, st: 'bad' | 'no' = 'bad'): Result => { set({ st, len: undefined, ...(st === 'bad' ? { err: text.slice(0, 500) } : {}) }); return { type: 'tool_result', tool_use_id: b.id, is_error: true, content: text } }
  const op: Op | undefined = opBy(b.name)
  if (r.stop.signal.aborted) return fail(NO.stop, 'no')
  if (!op) return fail(`There is no tool called "${b.name}".`)
  const a = b.input && typeof b.input === 'object' ? b.input : {}
  try { check(op.input, a) } catch (e) { return fail(explain(e).text) }
  set({ st: 'run', len: undefined, ...about(r.c, op.name, a) })
  if (op.write && !r.may) return fail(NO.off, 'no')
  const why = op.write ? risky(r.c, op.name, a) : null
  if (why && !r.chat.free.includes(why)) {
    set({ st: 'ask', why }); keep(r)
    const said = await new Promise<'yes' | 'no' | 'all' | 'late'>((ok) => {
      const t = setTimeout(() => ok('late'), WAIT)
      r.asks.set(b.id, (v) => { clearTimeout(t); ok(v) })
      flush(r)
      toUser(r.uid, { t: 'ai', chat: r.chat.id, ask: true })
    })
    r.asks.delete(b.id)
    if (said === 'late' || said === 'no') return fail(r.stop.signal.aborted ? NO.stop : NO[said], 'no')
    if (said === 'all') { r.chat.free.push(why); sql('UPDATE ai_chats SET free=? WHERE id=?', JSON.stringify(r.chat.free), r.chat.id) }
    set({ st: 'run' })
  }
  const after = op.write ? before(r.c, op.name, a) : null
  try {
    const out = await runOp(op, r.c, a)
    const list = after?.(out) || []
    if (list.length) r.backs[b.id] = { list }
    set({ st: 'ok', ...result(op.name, out), ...(list.length ? { undo: true } : {}) })
    if (op.write) keep(r)
    return { type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(out) }
  } catch (e) { return fail(explain(e).text) }
}

/* ---------- one answer ---------- */
const CUT = /^This part of the response was interrupted/
/** What goes back to Claude as its own words. After a switch to another model halfway, only some of what came before the switch may be sent again. */
export function echo(content: Message['content']): BlockIn[] {
  const at = content.findLastIndex((b) => b.type === 'fallback')
  const have = new Set(content.map((b: any) => b.tool_use_id).filter(Boolean))
  return content.filter((b: any, i) => {
    if (b.type === 'server_tool_use') return have.has(b.id) || i > at
    return i >= at || b.type === 'text' || b.type === 'fallback' || !!b.tool_use_id
  }) as any
}
const webSrc = (b: any): AiSrc[] => (Array.isArray(b.content) ? b.content.filter((x: any) => x?.type === 'web_search_result').map((x: any) => ({ url: String(x.url), title: String(x.title || x.url) })) : [])
async function answer(r: Run): Promise<Message> {
  for (let tries = 0; ; tries++) {
    const mark = r.parts.length
    const at = new Map<number, number>()
    let last = -1 // the text part being written, so that text split up for its sources stays one text
    r.raw = ''
    try {
      const st = clientOf(r.set.key).beta.messages.stream({
        ...base(r.setup.model, 64_000, { talk: true }), output_config: { effort: r.deep ? 'high' : 'medium' }, cache_control: { type: 'ephemeral' },
        system: [{ type: 'text', text: r.setup.system, cache_control: { type: 'ephemeral' } }], tools: r.setup.tools,
        messages: [...r.past, ...r.api].map((m: any) => (typeof m.content === 'string' ? m : { ...m, content: m.content.map(whole) })),
        ...(r.chat.box ? { container: r.chat.box } : {}),
      }, { signal: r.stop.signal })
      for await (const e of st) {
        if (e.type === 'content_block_start') {
          const b = e.content_block as any
          if (b.type === 'text') { if (last < 0) last = add(r, { k: 'text', s: '' }); at.set(e.index, last) }
          else if (b.type === 'tool_use') { last = -1; at.set(e.index, add(r, { k: 'step', id: b.id, op: b.name, st: 'prep', len: 0 })) }
          else if (b.type === 'server_tool_use' && b.name === 'web_search') { last = -1; at.set(e.index, add(r, { k: 'web', id: b.id, q: '', st: 'run' })) }
          else if (b.type === 'web_search_tool_result') {
            const i = r.parts.findIndex((p) => p.k === 'web' && p.id === b.tool_use_id), p = r.parts[i] as Extract<AiPart, { k: 'web' }> | undefined
            if (p) { const src = webSrc(b); p.st = Array.isArray(b.content) ? 'ok' : 'bad'; p.src = src; show(r, i) }
          } else if (b.type === 'thinking') last = -1
        } else if (e.type === 'content_block_delta') {
          const d = e.delta as any, i = at.get(e.index)
          if (d.type === 'text_delta' && i !== undefined) { r.raw += d.text; write(r, i, d.text) }
          else if (d.type === 'thinking_delta' && d.thinking) { if (i === undefined) at.set(e.index, add(r, { k: 'say', s: d.thinking })); else write(r, i, d.thinking) }
          else if (d.type === 'input_json_delta' && i !== undefined) { const p = r.parts[i]; if (p.k === 'step') { const was = p.len || 0, now = was + d.partial_json.length; p.len = now; if (Math.floor(was / 200) !== Math.floor(now / 200)) show(r, i) } }
          else if (d.type === 'citations_delta' && i !== undefined && d.citation?.url) {
            const p = r.parts[i] as Extract<AiPart, { k: 'text' }>
            p.src ||= []
            let n = p.src.findIndex((x) => x.url === d.citation.url)
            if (n < 0) { p.src.push({ url: d.citation.url, title: d.citation.title || d.citation.url }); n = p.src.length - 1; show(r, i) }
            ;((at as any).cites ||= new Map<number, Set<number>>()).set(e.index, ((at as any).cites.get(e.index) || new Set()).add(n + 1))
          }
        } else if (e.type === 'content_block_stop') {
          const i = at.get(e.index), p = i === undefined ? undefined : r.parts[i]
          const cites: Set<number> | undefined = (at as any).cites?.get(e.index)
          if (p?.k === 'text' && cites) write(r, i!, [...cites].map((n) => `⟦${n}⟧`).join(''))
          if (p?.k === 'say' && CUT.test(p.s)) { p.s = ''; show(r, i!) }
        }
      }
      const m = await st.finalMessage()
      for (const b of m.content as any[]) if (b.type === 'server_tool_use') { const i = r.parts.findIndex((p) => p.k === 'web' && p.id === b.id), p = r.parts[i] as any; if (p) { p.q = String(b.input?.query || ''); show(r, i) } }
      r.raw = ''
      record(r.set, 'chat', m.usage)
      const u = m.usage
      r.chat.size = u.input_tokens + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + u.output_tokens
      if (m.container?.id) r.chat.box = m.container.id
      sql('UPDATE ai_chats SET size=?,box=?,et=? WHERE id=?', r.chat.size, r.chat.box, (r.chat.et = Date.now()), r.chat.id)
      return m
    } catch (e: any) {
      if (r.stop.signal.aborted) throw e
      const err = aiError(e)
      // A workspace on Claude's side that has been closed is left out, and a line that dropped is tried again.
      const box = !!r.chat.box && err.code === 'ai_failed'
      if (tries >= 2 || !(badJson(e) || err.code === 'ai_net' || box)) throw err
      if (box) r.chat.box = null
      r.parts.length = mark
      for (const i of [...r.out.keys()]) if (i >= mark) r.out.delete(i)
      flush(r); toUser(r.uid, { t: 'ai', chat: r.chat.id, turn: r.turn, cut: mark })
      await new Promise((ok) => setTimeout(ok, 800 * (tries + 1)))
    }
  }
}

/* ---------- a run, from the question to the end ---------- */
async function go(r: Run) {
  let end: string | null = null, skip = false
  try {
    for (let n = 0, waits = 0; ; n++) {
      if (n >= STEPS) { end = 'ai_long'; break }
      const m = await answer(r)
      const why = m.stop_reason
      if (why === 'refusal') { end = 'ai_refused'; skip = true; break }
      if (why === 'schema_enforcement_failed') { if (waits++ < 2) continue; end = 'ai_failed'; break }
      const done = why === 'tool_use' || why === 'end_turn' || why === 'stop_sequence' || why === 'pause_turn'
      const content = echo(m.content).filter((b: any) => done || (b.type !== 'tool_use' && b.type !== 'server_tool_use'))
      if (content.length) r.api.push({ role: 'assistant', content })
      keep(r)
      if (why === 'pause_turn') { if (waits++ < 5) continue; end = 'ai_long'; break }
      if (why === 'tool_use') {
        const results: Result[] = []
        for (const b of m.content.slice(m.content.findLastIndex((x) => x.type === 'fallback') + 1)) if (b.type === 'tool_use') results.push(await step(r, b as any))
        r.api.push({ role: 'user', content: results })
        keep(r)
        if (r.stop.signal.aborted) { end = 'ai_stopped'; break }
        if (r.chat.size > FULL) { end = 'ai_full'; break }
        continue
      }
      if (why === 'max_tokens') end = 'ai_cut'
      if (why === 'model_context_window_exceeded') end = 'ai_full'
      break
    }
  } catch (e) {
    const x = r.stop.signal.aborted ? new Deny('ai_stopped') : aiError(e)
    end = x.code
    // What was already said stays part of the conversation, so "go on" makes sense afterwards.
    if (r.raw.trim()) r.api.push({ role: 'assistant', content: [{ type: 'text', text: r.raw.trim() }] })
  }
  finish(r, end, skip)
}
function finish(r: Run, end: string | null, skip = false) {
  for (const p of r.parts) if (p.k === 'step' && (p.st === 'prep' || p.st === 'run' || p.st === 'ask')) { p.st = 'no'; show(r, r.parts.indexOf(p)) } else if (p.k === 'web' && p.st === 'run') { p.st = 'bad'; show(r, r.parts.indexOf(p)) }
  if (end) add(r, { k: 'end', code: end })
  flush(r)
  live.delete(r.chat.id)
  keep(r, false)
  // A declined question would be declined again each time it is sent, so it is left out from now on.
  if (skip) sql('UPDATE ai_turns SET skip=1 WHERE chat=? AND n>=(SELECT max(n) FROM ai_turns WHERE chat=? AND role=\'user\')', r.chat.id, r.chat.id)
  sql('UPDATE ai_chats SET et=? WHERE id=?', (r.chat.et = Date.now()), r.chat.id)
  toUser(r.uid, { t: 'ai', chat: r.chat.id, turn: r.turn, end: end || 'ok', size: r.chat.size, title: r.chat.title, len: bulk(r.parts) })
}
/** Every tool call must have its answer in the conversation, also when the app stopped in the middle. */
export function mend(api: MsgIn[]): MsgIn[] {
  const m = api.at(-1)
  const open = m?.role === 'assistant' && Array.isArray(m.content) ? m.content.filter((b) => b.type === 'tool_use') : []
  return open.length ? [...api, { role: 'user', content: open.map((b: any) => ({ type: 'tool_result' as const, tool_use_id: b.id, is_error: true, content: NO.lost })) }] : api
}
export function aiBoot() {
  for (const t of all('SELECT * FROM ai_turns WHERE live=1')) {
    const parts: AiPart[] = js(t.parts, [])
    for (const p of parts) if (p.k === 'step' && ['prep', 'run', 'ask'].includes(p.st)) p.st = 'no'; else if (p.k === 'web' && p.st === 'run') p.st = 'bad'
    parts.push({ k: 'end', code: 'ai_lost' })
    sql('UPDATE ai_turns SET parts=?,api=?,live=NULL WHERE id=?', JSON.stringify(parts), JSON.stringify(mend(js(t.api, []))), t.id)
  }
}

/* ---------- the question ---------- */
const tools = (web: boolean): any[] => [
  ...OPS.map((o) => ({ name: o.name, description: o.desc, input_schema: o.input, eager_input_streaming: true })),
  // Claude reads the results itself, without running code of its own to sift them.
  ...(web ? [{ type: 'web_search_20260318', name: 'web_search', max_uses: 8, allowed_callers: ['direct'] }] : []),
]
function setupFor(s: AiSet): { hash: string; setup: Setup } {
  const setup: Setup = { system: talkRules({ ws: wss.get(s.ws)!.name, notes: s.notes, web: s.web }), tools: tools(s.web), model: s.model }
  const data = JSON.stringify(setup), hash = sha(data)
  sql('INSERT OR IGNORE INTO ai_setups(hash,data) VALUES(?,?)', hash, data)
  return { hash, setup }
}
const seen = (c: Ctx, ws: string, id: any): PRec | null => { const p = typeof id === 'string' ? pages.get(id) : null; return p && p.ws === ws && levelFor(c.uid, p.id, { link: true }) !== 'none' ? p : null }
function contextOf(c: Ctx, ws: string, o: { page: PRec | null; about: PRec[]; sel: string; may: boolean; undone: string[] }): string {
  const u = users.get(c.uid)!, e = envFor(ws, c.uid), now = toWall(Date.now(), e.tz)
  const say = (p: PRec) => ({ id: p.id, title: p.title || 'Untitled', type: p.kind === 'db' ? 'database' : isRow(p) ? 'row' : 'page' })
  const data = {
    now: `${dayName(new Date(now).getUTCDay(), 'en')} ${wallDay(now)} ${wallTime(now)}`, time_zone: e.tz, person: { name: u.name, email: u.email, role: roleIn(c.uid, ws) }, app_language: e.lang === 'en' ? 'English' : 'Arabic',
    open_page: o.page ? say(o.page) : null, ...(o.about.length ? { attached_pages: o.about.map(say) } : {}), ...(o.sel ? { selected_text: o.sel } : {}), may_change: o.may,
    ...(o.undone.length ? { changes_the_person_took_back: o.undone } : {}),
  }
  return `<context>\n${JSON.stringify(data, null, 1).replace(/</g, '\\u003c')}\n</context>`
}
async function begin(c: Ctx, a: any) {
  const old = a.chat ? mine(c, a.chat) : null
  const ws = old?.ws || String(a.ws || '')
  const set = aiSet(c.uid, ws)
  aiPace(c.uid)
  const text = chatText(a.text), files: string[] = Array.isArray(a.files) ? a.files.slice(0, 10).map(String) : []
  if (!text && !files.length) throw new Deny('empty', 400)
  if (old && live.has(old.id)) throw new Deny('ai_running', 409)
  if ([...live.values()].filter((r) => r.uid === c.uid).length >= 3) throw new Deny('ai_many', 429)
  if (old && old.size > FULL) throw new Deny('ai_full', 413)
  const got = await Promise.all(files.map((f) => takeFile(f, c.uid, ws)))
  if (old && live.has(old.id)) throw new Deny('ai_running', 409)
  const page = seen(c, ws, a.page), about_: PRec[] = (Array.isArray(a.about) ? a.about : []).slice(0, 20).map((x: any) => seen(c, ws, x)).filter(Boolean)
  const sel = typeof a.sel === 'string' ? a.sel.slice(0, 20_000) : '', may = a.may !== false, deep = !!a.deep
  const now = Date.now()
  const { hash, setup } = old ? { hash: old.setup, setup: js(get('SELECT data FROM ai_setups WHERE hash=?', old.setup)?.data, null) as Setup } : setupFor(set)
  if (!setup) throw new Deny('not_found', 404)
  const chat: ChatRec = old || { id: newId(), ws, user: c.uid, title: text.replace(/\s+/g, ' ').slice(0, 60) || got[0].part.name, page: page?.id || null, model: setup.model, setup: hash, free: [], size: 0, box: null, ct: now, et: now }
  // What the person took back since the last question, so the assistant does not think it is still there.
  const undone: string[] = []
  if (old) for (const t of all('SELECT id,parts,undo FROM ai_turns WHERE chat=? AND undo<>\'{}\'', old.id)) {
    const backs: Backs = js(t.undo, {}); let hit = false
    for (const [id, b] of Object.entries(backs)) if (b.done && !b.told) { b.told = hit = true; const p = (js(t.parts, []) as AiPart[]).find((x) => x.k === 'step' && x.id === id) as AiStep | undefined; undone.push(`${p?.op || 'change'}${p?.on?.[0]?.title ? ': ' + p.on[0].title : ''}`) }
    if (hit) sql('UPDATE ai_turns SET undo=? WHERE id=?', JSON.stringify(backs), t.id)
  }
  const n = (get('SELECT max(n) n FROM ai_turns WHERE chat=?', chat.id)?.n ?? -1) + 1
  const past = old ? all('SELECT api FROM ai_turns WHERE chat=? AND skip IS NULL ORDER BY n', chat.id).flatMap((t) => js(t.api, []) as MsgIn[]) : []
  const parts: AiPart[] = [...(page || about_.length ? [{ k: 'about' as const, on: [...(page ? [page] : []), ...about_].map(refTo) }] : []), ...(sel ? [{ k: 'sel' as const, s: sel.slice(0, 2000) }] : []), ...got.map((g) => g.part), ...(text ? [{ k: 'text' as const, s: text }] : [])]
  const ask: MsgIn = { role: 'user', content: [...got.map((g) => g.block as BlockIn), { type: 'text', text: contextOf(c, ws, { page, about: about_, sel, may, undone }) }, { type: 'text', text: text || 'See the attached files.' }] }
  const q = newId(), t = newId()
  tx(() => {
    if (!old) sql('INSERT INTO ai_chats(id,ws,user,title,page,model,setup,ct,et) VALUES(?,?,?,?,?,?,?,?,?)', chat.id, ws, c.uid, chat.title, chat.page, chat.model, hash, now, now)
    sql('INSERT INTO ai_turns(id,chat,n,role,parts,api,ct) VALUES(?,?,?,?,?,?,?)', q, chat.id, n, 'user', JSON.stringify(parts), JSON.stringify([ask]), now)
    sql('INSERT INTO ai_turns(id,chat,n,role,live,ct) VALUES(?,?,?,?,1,?)', t, chat.id, n + 1, 'assistant', now)
  })
  const r = start(c, chat, t, setup, set, { past: [...past, ask], deep, may })
  const turns: AiTurn[] = [{ id: q, role: 'user', parts, ct: now }, { id: t, role: 'assistant', parts: [], ct: now, live: true }]
  toUser(c.uid, { t: 'ai', chat: chat.id, start: turns, info: chatOut(chat) })
  if (!old && text) name(r, text)
  return { chat: chatOut(chat), turns }
}
function start(c: Ctx, chat: ChatRec, turn: string, setup: Setup, set: AiSet, o: { past: MsgIn[]; deep: boolean; may: boolean }): Run {
  const api: Api = { uid: c.uid, ip: c.ip, ua: c.ua, via: 'api', app: 'ai', origin: c.origin, ws: chat.ws, scope: 'write', key: 'ai:' + c.uid, env: envFor(chat.ws, c.uid), brief: true }
  const r: Run = { chat, turn, uid: c.uid, c: api, set: { ...set, model: setup.model }, setup, ...o, api: [], parts: [], backs: {}, stop: new AbortController(), asks: new Map(), out: new Map(), timer: null, raw: '' }
  live.set(chat.id, r)
  void go(r).catch((e) => { console.error('ai run', e); finish(r, 'ai_failed') })
  return r
}
/** A better name than the first words, asked for on the side. If it fails, the first words stay. */
function name(r: Run, text: string) {
  void askText({ set: r.set, kind: 'title', system: TITLE, user: text.slice(0, 4000), effort: 'low', max: 4000 }).then(({ text: t }) => {
    const title = t.replace(/^["'«“]+|["'»”.]+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 80)
    if (!title || !chatRec(r.chat.id)) return
    r.chat.title = title
    sql('UPDATE ai_chats SET title=? WHERE id=?', title, r.chat.id)
    toUser(r.uid, { t: 'ai', chat: r.chat.id, title })
  }).catch(() => {})
}
export const stopAll = (uid: string, ws: string) => { for (const r of live.values()) if (r.uid === uid && r.chat.ws === ws) halt(r) }
function halt(r: Run) { r.stop.abort(); for (const f of [...r.asks.values()]) f('no') }

def({
  'ai.send': (c, a) => begin(c, a),
  'ai.chat': (c, a) => { const r = mine(c, a.id); return { chat: chatOut(r), turns: all('SELECT * FROM ai_turns WHERE chat=? ORDER BY n', r.id).map(turnOut) } },
  'ai.chats': (c, a) => {
    if (!roleIn(c.uid, a.ws)) throw new Deny('not_member', 403)
    const q = String(a.q || '').trim(), like = '%' + q.replace(/[%_\\]/g, '\\$&') + '%'
    return all(`SELECT * FROM ai_chats WHERE user=? AND ws=? ${q ? "AND (title LIKE ? ESCAPE '\\' OR id IN (SELECT chat FROM ai_turns WHERE parts LIKE ? ESCAPE '\\'))" : ''} ORDER BY et DESC LIMIT 200`, c.uid, a.ws, ...(q ? [like, like] : [])).map((r) => chatOut({ ...r, free: [] } as any))
  },
  'ai.stop': (c, a) => { const r = live.get(mine(c, a.chat).id); if (r) halt(r); return { ok: true } },
  'ai.answer': (c, a) => {
    const f = live.get(mine(c, a.chat).id)?.asks.get(String(a.id))
    if (!f) throw new Deny('ai_late', 409)
    f(a.ok === 'all' ? 'all' : a.ok === true || a.ok === 'yes' ? 'yes' : 'no')
    return { ok: true }
  },
  'ai.undo': (c, a) => {
    const t = get('SELECT * FROM ai_turns WHERE id=?', String(a.turn || ''))
    if (!t) throw new Deny('not_found', 404)
    const chat = mine(c, t.chat), r = live.get(chat.id)
    const run = r?.turn === t.id ? r : null
    const backs: Backs = run ? run.backs : js(t.undo, {}), b = backs[String(a.id)]
    if (!b || b.done) throw new Deny('ai_undone', 409)
    const { left } = undo({ uid: c.uid, ip: c.ip, ua: c.ua, origin: c.origin }, b.list)
    b.done = Date.now()
    const parts: AiPart[] = run ? run.parts : js(t.parts, []), i = parts.findIndex((p) => p.k === 'step' && p.id === a.id)
    if (i >= 0) (parts[i] as AiStep).undone = b.done
    if (run) keep(run); else sql('UPDATE ai_turns SET parts=?,undo=? WHERE id=?', JSON.stringify(parts), JSON.stringify(backs), t.id)
    if (i >= 0) toUser(c.uid, { t: 'ai', chat: chat.id, turn: t.id, i, part: parts[i] })
    return { left }
  },
  /** The last question once more, in place of the answer it got. */
  'ai.again': (c, a) => {
    const chat = mine(c, a.chat)
    if (live.has(chat.id)) throw new Deny('ai_running', 409)
    const set = aiSet(c.uid, chat.ws)
    aiPace(c.uid)
    const [last, q] = all('SELECT * FROM ai_turns WHERE chat=? ORDER BY n DESC LIMIT 2', chat.id)
    if (last?.role !== 'assistant' || q?.role !== 'user') throw new Deny('not_found', 404)
    if (Object.values(js(last.undo, {}) as Backs).some((b) => !b.done)) throw new Deny('ai_did', 409)
    const setup = js(get('SELECT data FROM ai_setups WHERE hash=?', chat.setup)?.data, null) as Setup
    const t = newId(), now = Date.now()
    tx(() => { sql('DELETE FROM ai_turns WHERE id=?', last.id); sql('UPDATE ai_turns SET skip=NULL WHERE id=?', q.id); sql('INSERT INTO ai_turns(id,chat,n,role,live,ct) VALUES(?,?,?,?,1,?)', t, chat.id, last.n, 'assistant', now) })
    const past = all('SELECT api FROM ai_turns WHERE chat=? AND skip IS NULL AND n<? ORDER BY n', chat.id, last.n).flatMap((x) => js(x.api, []) as MsgIn[])
    start(c, chat, t, setup, set, { past, deep: !!a.deep, may: a.may !== false })
    const turn: AiTurn = { id: t, role: 'assistant', parts: [], ct: now, live: true }
    toUser(c.uid, { t: 'ai', chat: chat.id, start: [turn], gone: last.id })
    return { turn, gone: last.id }
  },
  'ai.rename': (c, a) => { const r = mine(c, a.id), title = String(a.title || '').replace(/\s+/g, ' ').trim().slice(0, 120); if (title) { sql('UPDATE ai_chats SET title=? WHERE id=?', title, r.id); const l = live.get(r.id); if (l) l.chat.title = title; toUser(c.uid, { t: 'ai', chat: r.id, title }) } return { ok: true } },
  'ai.drop': (c, a) => {
    const ids: string[] = a.all ? all('SELECT id FROM ai_chats WHERE user=? AND ws=?', c.uid, String(a.ws || '')).map((x) => x.id) : [mine(c, a.id).id]
    for (const id of ids) { const r = live.get(id); if (r) halt(r) }
    tx(() => ids.forEach((id) => { sql('DELETE FROM ai_turns WHERE chat=?', id); sql('DELETE FROM ai_chats WHERE id=?', id) }))
    toUser(c.uid, { t: 'ai', dropped: ids })
    if (a.all) audit(c, String(a.ws || ''), 'ai.clear')
    return { ok: true }
  },
})
