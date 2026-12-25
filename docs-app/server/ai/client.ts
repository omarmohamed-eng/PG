// The way out to Claude: whose key pays, which model answers, what every call cost, and what went wrong in words the app knows.
import Anthropic from '@anthropic-ai/sdk'
import { all, get, run } from '../db.ts'
import { someone, users, wss, type AgentRec } from '../store.ts'
import { Deny, isAdmin, roleIn } from '../access.ts'
import { wsTz } from '../compute.ts'
import { fromWall, startOfMonth, toWall } from '../../shared/dates.ts'
import { limit } from '../rpc.ts'

export type Message = Anthropic.Beta.BetaMessage
export type MsgIn = Anthropic.Beta.BetaMessageParam
export type BlockIn = Anthropic.Beta.BetaContentBlockParam
export type Call = Omit<Anthropic.Beta.MessageCreateParamsNonStreaming, 'model' | 'max_tokens' | 'betas'>

/** Dollars for a million tokens: read, written, read again from the cache, put into the cache. Haiku costs more for long questions. */
interface Price { in: number; out: number; read: number; write: number }
export const MODELS: Record<string, { name: string; price: Price; long?: { over: number; price: Price }; tier: 'best' | 'mid' | 'light' }> = {
  'claude-opus-5-6': { name: 'Claude Opus 5.6', tier: 'best', price: { in: 4, out: 20, read: 0.2, write: 5 } },
  'claude-sonnet-5-6': { name: 'Claude Sonnet 5.6', tier: 'mid', price: { in: 2, out: 10, read: 0.1, write: 2.5 } },
  'claude-haiku-5-5': { name: 'Claude Haiku 5.5', tier: 'light', price: { in: 0.1, out: 0.5, read: 0.01, write: 0.125 }, long: { over: 100_000, price: { in: 0.5, out: 2.5, read: 0.05, write: 0.625 } } },
}
export const MAIN = 'claude-opus-5-6'
const WEB_USD = 0.01

export interface AiSet { ws: string; uid: string; key: string; model: string; cap: number; web: boolean; notes: string }
export const aiKey = (ws: string) => wss.get(ws)?.settings.ai?.key || process.env.ANTHROPIC_API_KEY || ''
/** Whether this person has the assistant here: switched on, with a key, and open to their role. Guests never have it, because the company pays. */
export function aiFor(uid: string | null, ws: string): boolean {
  const s = wss.get(ws)?.settings.ai, r = roleIn(uid, ws)
  return !!aiKey(ws) && s?.on !== false && (!!s?.on || !!process.env.ANTHROPIC_API_KEY) && !!r && r !== 'guest' && (s?.who !== 'admins' || isAdmin(uid, ws))
}
export function monthStart(ws: string): number { const tz = wsTz(ws); return fromWall(startOfMonth(toWall(Date.now(), tz)), tz) }
export const spent = (ws: string): number => get('SELECT coalesce(sum(usd),0) n FROM ai_use WHERE ws=? AND ct>=?', ws, monthStart(ws))!.n
export const spentBy = (uid: string, ws: string): number => get('SELECT coalesce(sum(usd),0) n FROM ai_use WHERE user=? AND ws=? AND ct>=?', uid, ws, monthStart(ws))!.n
export function aiSet(uid: string, ws: string): AiSet {
  if (!aiFor(uid, ws)) throw new Deny('ai_off', 403)
  const s = wss.get(ws)!.settings.ai || {}
  if (s.cap && spent(ws) >= s.cap) throw new Deny('ai_cap', 403)
  return { ws, uid, key: aiKey(ws), model: MODELS[s.model || ''] ? s.model! : MAIN, cap: s.cap || 0, web: !!s.web, notes: (s.notes || '').trim() }
}
/** For work the app starts by itself after somebody's change: the workspace pays, whoever made the change. */
export function aiSetAuto(uid: string, ws: string): AiSet | null {
  const s = wss.get(ws)?.settings.ai || {}
  if (!aiKey(ws) || s.on === false || !(s.on || process.env.ANTHROPIC_API_KEY) || (s.cap && spent(ws) >= s.cap)) return null
  return { ws, uid, key: aiKey(ws), model: MODELS[s.model || ''] ? s.model! : MAIN, cap: s.cap || 0, web: false, notes: (s.notes || '').trim() }
}
/** For an agent: it works for its owner, so it stops when they may not use the assistant any more. What it costs is counted for the agent itself. */
export function aiSetBot(a: AgentRec): AiSet {
  const o = users.get(a.by), r = roleIn(a.by, a.ws)
  if (!o || o.off || !r || r === 'guest') throw new Deny('agent_owner', 403)
  const s = aiSet(a.by, a.ws)
  if (a.cap && spentBy(a.id, a.ws) >= a.cap) throw new Deny('agent_cap', 403)
  return { ...s, uid: a.id, model: MODELS[a.model] ? a.model : s.model, web: s.web && a.web }
}
export const mayMake = (uid: string, ws: string) => { const w = wss.get(ws)?.settings.ai?.agents; return aiFor(uid, ws) && w !== 'off' && (w !== 'admins' || isAdmin(uid, ws)) }
/** Who may give an agent work: its owner, and the team if the owner opened it to them. Each of them needs the assistant for themselves. */
export const mayCall = (uid: string | null, a: AgentRec) => !!uid && !a.gone && (uid === a.by || (a.on && a.open === 'team')) && aiFor(uid, a.ws)
/** The settings as an administrator may save them. Fields that are not sent stay as they were. */
export function cleanAi(was: any, x: any): any {
  const n = { ...(was || {}), ...x }
  return {
    on: !!n.on, ...(n.key ? { key: String(n.key).trim().slice(0, 300) } : {}), ...(MODELS[n.model] && n.model !== MAIN ? { model: n.model } : {}), ...(+n.cap > 0 ? { cap: Math.min(+n.cap, 1e6) } : {}),
    ...(n.who === 'admins' ? { who: 'admins' } : {}), ...(['admins', 'off'].includes(n.agents) ? { agents: n.agents } : {}), ...(n.web ? { web: true } : {}), ...(String(n.notes || '').trim() ? { notes: String(n.notes).slice(0, 6000) } : {}),
  }
}
export const aiPace = (uid: string) => limit('ai:' + uid, 80, 10 * 60_000)

/* ---------- the connection ---------- */
const made = new Map<string, Anthropic>()
export function clientOf(key: string): Anthropic {
  let c = made.get(key)
  if (!c) { if (made.size > 50) made.clear(); made.set(key, (c = new Anthropic({ apiKey: key, authToken: null, maxRetries: 2, timeout: 15 * 60_000 }))) }
  return c
}
const light = (model: string) => MODELS[model]?.tier === 'light'
/** What every request carries. A declined question is answered by another Claude model where the model allows it. */
export function base(model: string, max: number, o: { talk?: boolean } = {}) {
  const betas: string[] = []
  if (!light(model)) betas.push('server-side-fallback-2026-07-01')
  if (o.talk) { betas.push('thinking-binding-controls-2026-08-01'); if (!light(model)) betas.push('thinking-display-updates-2026-08-18') }
  return {
    model, max_tokens: max, betas, ...(light(model) ? {} : { fallbacks: 'default' as const }),
    thinking: { type: 'adaptive' as const, ...(o.talk ? { block_binding: { prefix_mismatch_behavior: 'drop_block' as const }, ...(light(model) ? {} : { display: 'updates' as const }) } : {}) },
  }
}

/* ---------- what it cost ---------- */
function part(model: string, u: any): number {
  const m = MODELS[model] || MODELS[MAIN]
  const tin = u.input_tokens || 0, read = u.cache_read_input_tokens || 0, write = u.cache_creation_input_tokens || 0
  const p = m.long && tin + read + write > m.long.over ? m.long.price : m.price
  return (tin * p.in + (u.output_tokens || 0) * p.out + read * p.read + write * p.write) / 1e6
}
export function costOf(model: string, u: any): number {
  const steps = Array.isArray(u.iterations) ? u.iterations.filter((x: any) => x?.output_tokens != null) : []
  return (steps.length ? steps.reduce((s: number, x: any) => s + part(MODELS[x.model] ? x.model : model, x), 0) : part(model, u)) + (u.server_tool_use?.web_search_requests || 0) * WEB_USD
}
export function record(s: Pick<AiSet, 'ws' | 'uid' | 'model'>, kind: string, u: any): number {
  const usd = costOf(s.model, u)
  run('INSERT INTO ai_use(ws,user,kind,model,tin,tout,tread,twrite,web,usd,ct) VALUES(?,?,?,?,?,?,?,?,?,?,?)', s.ws, s.uid, kind, s.model, u.input_tokens || 0, u.output_tokens || 0, u.cache_read_input_tokens || 0, u.cache_creation_input_tokens || 0, u.server_tool_use?.web_search_requests || 0, usd, Date.now())
  return usd
}
export function usage(ws: string) {
  const from = monthStart(ws)
  const rows = all('SELECT user u,kind,count(*) n,sum(usd) usd FROM ai_use WHERE ws=? AND ct>=? GROUP BY user,kind', ws, from)
  const by = new Map<string, { u: string; name: string; n: number; usd: number }>()
  for (const r of rows) { const x = by.get(r.u) || { u: r.u, name: someone(r.u)?.name || '', n: 0, usd: 0 }; if (r.kind !== 'title') x.n += r.n; x.usd += r.usd; by.set(r.u, x) }
  const kinds: Record<string, { n: number; usd: number }> = {}
  for (const r of rows) { const k = (kinds[r.kind] ||= { n: 0, usd: 0 }); k.n += r.n; k.usd += r.usd }
  const months = all("SELECT strftime('%Y-%m',ct/1000,'unixepoch') m,sum(usd) usd FROM ai_use WHERE ws=? GROUP BY m ORDER BY m DESC LIMIT 12", ws)
  return { from, usd: rows.reduce((s, r) => s + r.usd, 0), people: [...by.values()].sort((a, b) => b.usd - a.usd), kinds, months }
}

/* ---------- what went wrong ---------- */
export function aiError(e: any): Deny {
  if (e instanceof Deny) return e
  if (e instanceof Anthropic.APIUserAbortError) return new Deny('ai_stopped', 499)
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new Deny('ai_key', 502)
  if (e instanceof Anthropic.PaymentRequiredError) return new Deny('ai_credit', 502)
  if (e instanceof Anthropic.NotFoundError) return new Deny('ai_model', 502)
  // The account's own limit for the month, which no waiting helps.
  if (e instanceof Anthropic.RateLimitError && e.errorCode === 'enforced_spend_limit_reached') return new Deny('ai_spend', 502)
  if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.OverloadedError) return new Deny('ai_busy', 503)
  if (e instanceof Anthropic.ContentTooLargeError) return new Deny('ai_full', 413)
  if (e instanceof Anthropic.APIConnectionError) return new Deny('ai_net', 502)
  if (e instanceof Anthropic.InternalServerError) return new Deny('ai_busy', 503)
  console.error('ai', e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e)
  return new Deny('ai_failed', 502)
}
/** What the service itself said about a request it would not take, for an administrator to act on. */
const itsWords = (e: any): string => (e instanceof Anthropic.APIError ? String((e.error as any)?.error?.message || e.message || '').slice(0, 500) : '')
/** The SDK's word for an answer whose tool input could not be read. Asking again usually works. */
export const badJson = (e: any) => e instanceof Anthropic.AnthropicError && !(e instanceof Anthropic.APIError) && /JSON/.test(e.message)

/* ---------- one question, one answer ---------- */
export interface Ask {
  set: AiSet; kind: string; system: string; user: string | BlockIn[]; effort?: 'low' | 'medium' | 'high'; max?: number; stop?: AbortSignal
  onText?: (add: string) => void
}
async function once(o: Ask, extra: Partial<Call> = {}): Promise<{ text: string; cut: boolean; m: Message }> {
  let sent = false
  for (let i = 0; ; i++) {
    try {
      const st = clientOf(o.set.key).beta.messages.stream({
        ...base(o.set.model, o.max || 32_000), system: [{ type: 'text', text: o.system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: o.user }], ...extra, output_config: { effort: o.effort || 'low', ...(extra.output_config || {}) },
      }, { signal: o.stop })
      if (o.onText) st.on('text', (d) => { sent = true; o.onText!(d) })
      const m = await st.finalMessage()
      record(o.set, o.kind, m.usage)
      if (m.stop_reason === 'refusal') throw new Deny('ai_refused', 422)
      if (m.stop_reason === 'schema_enforcement_failed') { if (i < 2) continue; throw new Deny('ai_failed', 502) }
      return { text: m.content.map((b) => (b.type === 'text' ? b.text : '')).join(''), cut: m.stop_reason === 'max_tokens' || m.stop_reason === 'model_context_window_exceeded', m }
    } catch (e) {
      // A line that drops halfway is tried again, unless the person has already seen part of the answer.
      if (!sent && i < 2 && !o.stop?.aborted && (badJson(e) || (e instanceof Anthropic.APIConnectionError && !(e instanceof Anthropic.APIUserAbortError)))) continue
      throw aiError(e)
    }
  }
}
export const askText = async (o: Ask): Promise<{ text: string; cut: boolean }> => { const { text, cut } = await once(o); return { text: text.trim(), cut } }
/** An answer in a fixed shape. The shape is held by the API; it is still checked by whoever asked. */
export async function askJson<T = any>(o: Ask, schema: Record<string, any>): Promise<T> {
  for (let i = 0; ; i++) {
    const { m, cut } = await once(o, { output_config: { effort: o.effort || 'low', format: { type: 'json_schema', schema } } })
    const last = m.content.filter((b) => b.type === 'text').at(-1)
    try { if (cut || last?.type !== 'text') throw new Error('no answer'); return JSON.parse(last.text) } catch { if (i >= 1) throw new Deny('ai_failed', 502) }
  }
}
/** One word is asked of the model that will answer, for a fraction of a cent. An account without credit, or without the settings a model needs, is found here and not by the first person who has a question. */
export async function tryKey(key: string, model: string): Promise<{ ok: true; name: string } | { ok: false; code: string; detail?: string }> {
  try {
    const m = await clientOf(key).models.retrieve(model)
    await clientOf(key).beta.messages.stream({ ...base(model, 64), messages: [{ role: 'user', content: 'Say OK.' }], output_config: { effort: 'low' } }).finalMessage()
    return { ok: true, name: m.display_name }
  } catch (e) { const { code } = aiError(e), detail = code === 'ai_failed' ? itsWords(e) : ''; return { ok: false, code, ...(detail ? { detail } : {}) } }
}
