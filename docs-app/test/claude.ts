// A stand-in for Claude's Messages API. It answers what a test tells it to answer, piece by piece as the real one does,
// and refuses requests that the real one would refuse: wrong fields, tool calls without answers, thinking from another conversation.
import http from 'node:http'
import { createHash } from 'node:crypto'

export type Piece =
  | { text: string; cite?: { url: string; title: string }[] }
  | { think: string }
  | { use: string; input: any; id?: string }
  | { search: string; found?: { url: string; title: string }[] }
  | { switch: string }
export interface Reply { say?: Piece[]; stop?: string; status?: number; error?: string; message?: string; details?: any; /** Milliseconds between pieces. */ slow?: number; /** Cuts the line after this many events. */ cut?: number; json?: any; usage?: any }
export interface Asked { body: any; headers: http.IncomingHttpHeaders; n: number; /** The last thing the person wrote, and the answers to the tools just called. */ text: string; results: { id: string; text: string; bad: boolean }[]; context: any; error?: Error }
const sum = (v: any) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 24)
const bare = (m: any) => ({ role: m.role, content: (typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content).map(({ cache_control: _c, ...b }: any) => b) })
const BETA = { fallbacks: 'server-side-fallback-2026-07-01', updates: 'thinking-display-updates-2026-08-18', binding: 'thinking-binding-controls-2026-08-01' }
const TOP = new Set(['model', 'max_tokens', 'messages', 'system', 'tools', 'thinking', 'output_config', 'fallbacks', 'cache_control', 'stream', 'container', 'metadata', 'tool_choice'])

function wrong(b: any, h: http.IncomingHttpHeaders): string | null {
  const betas = String(h['anthropic-beta'] || '')
  for (const k in b) if (!TOP.has(k)) return `${k}: Extra inputs are not permitted`
  if (!/^claude-(opus-5-6|sonnet-5-6|haiku-5-5)$/.test(b.model)) return `model: ${b.model}`
  if (b.thinking && b.thinking.type !== 'adaptive') return 'thinking.type: only adaptive'
  if (b.fallbacks && !betas.includes(BETA.fallbacks)) return 'fallbacks: Extra inputs are not permitted'
  if (b.fallbacks && b.model.includes('haiku')) return 'fallbacks: not for this model'
  if (b.thinking?.display === 'updates' && (!betas.includes(BETA.updates) || b.model.includes('haiku'))) return 'thinking.display: unknown value'
  if (b.thinking?.block_binding && !betas.includes(BETA.binding)) return 'thinking.block_binding: Extra inputs are not permitted'
  if (b.output_config?.effort && !['low', 'medium', 'high', 'xhigh', 'max'].includes(b.output_config.effort)) return 'effort'
  if (JSON.stringify(b).split('"cache_control"').length - 1 > 4) return 'A maximum of 4 blocks with cache_control may be provided'
  for (const t of b.tools || []) if (!/^[a-zA-Z0-9_-]{1,64}$/.test(t.name) || (!t.type && t.input_schema?.type !== 'object')) return `tools: ${t.name}`
  if (b.messages.at(-1)?.role !== 'user') return 'This model does not support assistant message prefill'
  const ms: any[] = []
  // Messages of one side in a row count as one.
  for (const m of b.messages.map(bare)) { if (ms.at(-1)?.role === m.role) ms.at(-1).content = [...ms.at(-1).content, ...m.content]; else ms.push({ ...m }) }
  if (ms[0]?.role !== 'user') return 'messages: first message must use the "user" role'
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i]
    if (!m.content.length) return `messages.${i}: content must not be empty`
    for (const x of m.content) if (x.type === 'text' && !x.text.trim()) return `messages.${i}: text content blocks must contain non-whitespace text`
    const uses = m.role === 'assistant' ? m.content.filter((x: any) => x.type === 'tool_use').map((x: any) => x.id) : []
    const next = ms[i + 1]?.content || []
    if (uses.length) {
      const got = next.filter((x: any) => x.type === 'tool_result').map((x: any) => x.tool_use_id)
      for (const id of uses) if (!got.includes(id)) return `messages.${i}: tool_use ids were found without tool_result blocks immediately after: ${id}`
      if (next.findIndex((x: any) => x.type !== 'tool_result') >= 0 && next.findLastIndex((x: any) => x.type === 'tool_result') > next.findIndex((x: any) => x.type !== 'tool_result')) return `messages.${i + 1}: tool_result blocks must come first`
    }
    if (m.role === 'user') for (const x of m.content) if (x.type === 'tool_result' && !(ms[i - 1]?.content || []).some((y: any) => y.id === x.tool_use_id)) return `messages.${i}: unexpected tool_use_id: ${x.tool_use_id}`
    for (const x of m.content) if (x.source?.type === 'ours') return `messages.${i}: source.type: ours`
  }
  // A thinking block belongs to the conversation it was made in.
  if (b.thinking?.block_binding?.prefix_mismatch_behavior !== 'drop_block') for (let i = 0; i < b.messages.length; i++) for (const x of b.messages[i].content) if (x.type === 'thinking' && x.signature !== sign(b, i)) return `messages.${i}: thinking block failed the conversation check`
  return null
}
const sign = (b: any, upTo: number) => sum([b.system?.map((s: any) => s.text), b.tools, b.messages.slice(0, upTo).map(bare)])
/** How many thinking blocks no longer fit the conversation. Always zero when nothing before them was changed. */
export const misfits = (b: any) => b.messages.reduce((n: number, m: any, i: number) => n + (typeof m.content === 'string' ? 0 : m.content.filter((x: any) => x.type === 'thinking' && x.signature !== sign(b, i)).length), 0)

export function claude(port: number, reply: (a: Asked) => Reply | Promise<Reply>, o: { key?: string } = {}) {
  const asked: Asked[] = []
  let n = 0
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const fail = (status: number, type: string, message: string, details?: any) => { res.writeHead(status, { 'content-type': 'application/json', ...(details ? { 'x-should-retry': 'false' } : {}) }); res.end(JSON.stringify({ type: 'error', error: { type, message, ...(details ? { details } : {}) } })) }
    if (o.key && req.headers.authorization !== 'Bearer ' + o.key && req.headers['x-api-key'] !== o.key) return fail(401, 'authentication_error', 'invalid x-api-key')
    const path = (req.url || '').split('?')[0]
    if (req.method === 'GET' && path.startsWith('/v1/models/')) { const id = path.slice(11); return /opus|sonnet/.test(id) ? (res.writeHead(200, { 'content-type': 'application/json' }), void res.end(JSON.stringify({ type: 'model', id, display_name: 'Claude ' + id.split('-')[1][0].toUpperCase() + id.split('-')[1].slice(1) + ' ' + id.split('-').slice(2).join('.'), created_at: '2026-12-01T00:00:00Z' }))) : fail(404, 'not_found_error', 'model: ' + id) }
    if (path !== '/v1/messages') return fail(404, 'not_found_error', path)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    const last = body.messages.at(-1), parts = typeof last.content === 'string' ? [{ type: 'text', text: last.content }] : last.content
    const texts = parts.filter((x: any) => x.type === 'text').map((x: any) => x.text)
    const ctx = [...body.messages].reverse().flatMap((m: any) => (typeof m.content === 'string' ? [] : m.content)).find((x: any) => x.type === 'text' && x.text.startsWith('<context>'))
    const a: Asked = { body, headers: req.headers, n: n++, text: texts.at(-1) || '', results: parts.filter((x: any) => x.type === 'tool_result').map((x: any) => ({ id: x.tool_use_id, text: x.content, bad: !!x.is_error })), context: ctx ? JSON.parse(ctx.text.slice(10, -11)) : null }
    asked.push(a)
    const no = wrong(body, req.headers)
    if (no) return fail(400, 'invalid_request_error', no)
    let r: Reply
    try { r = await reply(a) } catch (e: any) { a.error = e; return fail(400, 'invalid_request_error', 'the test did not expect this: ' + e.message) }
    if (r.status) return fail(r.status, r.error || 'api_error', r.message || 'refused', r.details)
    const id = 'msg_' + sum([a.n, port]), usage = { input_tokens: 100, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, ...r.usage }
    let sent = 0, gone = false
    res.on('close', () => (gone = true))
    res.writeHead(200, { 'content-type': 'text/event-stream', 'request-id': 'req_' + id })
    const ev = async (type: string, data: any) => {
      if (gone) return
      if (r.cut != null && sent++ >= r.cut) { gone = true; return void res.destroy() }
      res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
      if (r.slow) await new Promise((ok) => setTimeout(ok, r.slow))
    }
    const bits = (s: string, len = 12) => s.match(new RegExp(`[\\s\\S]{1,${len}}`, 'g')) || []
    await ev('message_start', { message: { id, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } })
    let i = 0
    const block = async (start: any, deltas: any[]) => { await ev('content_block_start', { index: i, content_block: start }); for (const d of deltas) await ev('content_block_delta', { index: i, delta: d }); await ev('content_block_stop', { index: i++ }) }
    const say: Piece[] = r.json !== undefined ? [{ text: JSON.stringify(r.json) }] : r.say || []
    const thought = async (t: string) => block({ type: 'thinking', thinking: '', signature: '' }, [...(t ? bits(t).map((x) => ({ type: 'thinking_delta', thinking: x })) : []), { type: 'signature_delta', signature: sign(body, body.messages.length) }])
    if (!say.some((p) => 'think' in p)) await thought('')
    for (const p of say) {
      if ('think' in p) await thought(p.think)
      else if ('text' in p) await block({ type: 'text', text: '', ...(p.cite ? { citations: [] } : {}) }, [...bits(p.text).map((x) => ({ type: 'text_delta', text: x })), ...(p.cite || []).map((c) => ({ type: 'citations_delta', citation: { type: 'web_search_result_location', url: c.url, title: c.title, cited_text: 'x', encrypted_index: 'e' } }))])
      else if ('use' in p) await block({ type: 'tool_use', id: p.id || 'toolu_' + sum([a.n, i, port]), name: p.use, input: {} }, bits(typeof p.input === 'string' ? p.input : JSON.stringify(p.input), 40).map((x) => ({ type: 'input_json_delta', partial_json: x })))
      else if ('switch' in p) await block({ type: 'fallback', from: { model: body.model }, to: { model: p.switch } }, [])
      else {
        const sid = 'srvtoolu_' + sum([a.n, i])
        await block({ type: 'server_tool_use', id: sid, name: 'web_search', input: {} }, [{ type: 'input_json_delta', partial_json: JSON.stringify({ query: p.search }) }])
        await block({ type: 'web_search_tool_result', tool_use_id: sid, content: (p.found || []).map((f) => ({ type: 'web_search_result', url: f.url, title: f.title, encrypted_content: 'enc', page_age: null })) }, [])
      }
    }
    const stop = r.stop || (say.some((p) => 'use' in p) ? 'tool_use' : 'end_turn')
    await ev('message_delta', { delta: { stop_reason: stop, stop_sequence: null, ...(stop === 'refusal' ? { stop_details: { type: 'refusal', category: null, explanation: null } } : {}) }, usage: { ...usage, output_tokens: 50, ...(r.usage?.output_tokens ? { output_tokens: r.usage.output_tokens } : {}), ...(say.some((p) => 'search' in p) ? { server_tool_use: { web_search_requests: say.filter((p) => 'search' in p).length } } : {}) } })
    await ev('message_stop', {})
    res.end()
  })
  return new Promise<{ asked: Asked[]; url: string; done: () => void }>((ok) => server.listen(port, '127.0.0.1', () => ok({ asked, url: `http://127.0.0.1:${port}`, done: () => { server.closeAllConnections(); server.close() } })))
}
