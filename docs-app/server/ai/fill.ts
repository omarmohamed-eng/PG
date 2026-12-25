// Columns that fill themselves: every row is read by itself and its cell is written from what the row says.
// Also formulas asked for in plain words.
import type { Prop } from '../../shared/types.ts'
import { GROUPS } from '../../shared/fnwords.ts'
import { compile, propsUsed, toStored } from '../../shared/formula.ts'
import { all } from '../db.ts'
import { Deny, hiddenProps, levelFor, need } from '../access.ts'
import { dbs, isRow, kids, pages, type DbRec, type PRec } from '../store.ts'
import { Calc, envFor } from '../compute.ts'
import { setVals } from '../data.ts'
import { hooks } from '../pages.ts'
import '../auto.ts'
import { onText } from '../docs.ts'
import { rowOut, toUser } from '../rt.ts'
import { audit, bad, def, str, type Ctx } from '../rpc.ts'
import { rowPropsOut, typeOut, type Api } from '../api/shape.ts'
import { pageText } from '../api/text.ts'
import { aiPace, aiSet, aiSetAuto, askJson, askText, MODELS, type AiSet } from './client.ts'
import { FILLS, fillRules } from './words.ts'
import { chatText } from './text.ts'

export const FILLABLE = ['text', 'select', 'multi', 'status', 'number', 'checkbox', 'date', 'url', 'email', 'phone']
const LANGS: Record<string, string> = { ar: 'Arabic', eg: 'Egyptian Arabic', en: 'English', fr: 'French', ur: 'Urdu', tl: 'Filipino', hi: 'Hindi', de: 'German', es: 'Spanish', tr: 'Turkish', id: 'Indonesian' }
const MAX = 2000, BODY = 14_000

/** The row as this person sees it. Columns that only some people may see never go into an answer that everyone can read. */
function rowText(p: PRec, d: DbRec, x: Prop, uid: string): string {
  const env = envFor(p.ws, uid)
  const c = { uid, ip: '', ua: '', via: 'api', origin: '', ws: p.ws, scope: 'read', key: 'fill', app: 'ai', env, brief: true } as Api
  const { hide } = hiddenProps(uid, d.id, levelFor(uid, d.id))
  const props = d.props.filter((q) => q.id !== x.id && !hide.has(q.id) && !q.access?.view?.length)
  const body = pageText(c, p.id, 0, BODY).text.replace(/^(\s|<br>)+$/, ''), name = d.props.find((q) => q.type === 'title')?.name || 'Name'
  const safe = (s: string) => s.replace(/<(\/?)(row|page_text|task)\b/gi, '&lt;$1$2')
  return `<row>\n${safe(JSON.stringify({ [name]: p.title, ...rowPropsOut(c, props, rowOut(p, new Calc(env), hide)) }, null, 1))}\n</row>${body.trim() ? `\n<page_text>\n${safe(body)}\n</page_text>` : ''}`
}
const nullable = (s: any) => ({ anyOf: [s, { type: 'null' }] })
function shapeOf(x: Prop): any | null {
  const names = (x.opts || []).map((o) => o.name)
  switch (x.type) {
    case 'select': case 'status': return names.length ? nullable({ type: 'string', enum: names }) : nullable({ type: 'string', description: 'A short label of one to three words' })
    case 'multi': return { type: 'array', items: { type: 'string' }, description: `Short labels, at most six.${names.length ? ` Use these when they fit, written exactly so: ${names.slice(0, 100).join(', ')}` : ''}` }
    case 'number': return nullable({ type: 'number' })
    case 'checkbox': return { type: 'boolean' }
    case 'date': return nullable({ type: 'string', description: 'A date as YYYY-MM-DD, or with a time as YYYY-MM-DDTHH:MM' })
    default: return null
  }
}
const taskOf = (x: Prop): string => {
  const a = x.ai!
  const what = a.kind === 'custom' ? (a.prompt || '').trim() : FILLS[a.kind]?.(LANGS[a.lang || ''] || a.lang) || ''
  return `Column: ${JSON.stringify(x.name)} (${typeOut(x.type)}).${x.desc ? ` About the column: ${x.desc}` : ''}\n${what}${a.kind !== 'custom' && a.prompt?.trim() ? `\n${a.prompt.trim()}` : ''}`
}
async function fillOne(set: AiSet, p: PRec, d: DbRec, x: Prop, stop?: AbortSignal): Promise<boolean> {
  const user = `${rowText(p, d, x, set.uid)}\n<task>\n${taskOf(x)}\n</task>`, system = fillRules(set.notes)
  const shape = shapeOf(x)
  let v: any
  if (shape) v = (await askJson(({ set, kind: 'fill', system, user, max: 8000, stop }), { type: 'object', properties: { value: shape }, required: ['value'], additionalProperties: false }))?.value
  else { const { text } = await askText({ set, kind: 'fill', system, user, max: 8000, stop }); v = text.replace(/^["“«]([\s\S]*)["”»]$/, '$1').trim() }
  const now = dbs.get(d.id)?.props.find((q) => q.id === x.id), row = pages.get(p.id)
  if (!now || now.type !== x.type || !row || row.trashed || row.parent !== d.id) return false
  if (Array.isArray(v)) v = [...new Set(v.map((s) => String(s).trim()).filter(Boolean))].slice(0, 6)
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return false
  // As an automation would do it, so filling a column does not start others.
  const did = setVals(row, { [x.id]: v }, { uid: set.uid, ip: '', ua: '', via: 'auto', app: 'ai', origin: '' }, { make: x.type === 'multi' || !x.opts?.length, noShift: true })
  // The same answer as before is an answer too.
  return did || !blank(row.props[x.id])
}

/* ---------- a whole column ---------- */
interface Job { db: string; prop: string; uid: string; of: number; done: number; bad: number; none: number; queue: PRec[]; stop: AbortController; err?: string }
const jobs = new Map<string, Job>()
/** `bad` rows could not be asked about; `none` rows were read, and do not say what the column needs. */
const jobOut = (j: Job) => ({ db: j.db, prop: j.prop, of: j.of, done: j.done, bad: j.bad, none: j.none, ...(j.err ? { err: j.err } : {}) })
const FATAL = new Set(['ai_key', 'ai_credit', 'ai_model', 'ai_cap', 'ai_off', 'ai_net'])
function open(c: Ctx, a: any): { p: PRec; d: DbRec; x: Prop } {
  const p = need(c.uid, str(a.db, 40), 'content'), d = dbs.get(p.id)
  const x = d?.props.find((q) => q.id === a.prop)
  if (!d || !x) return bad('not_found')
  const { hide, fixed } = hiddenProps(c.uid, d.id, levelFor(c.uid, d.id))
  if (hide.has(x.id) || fixed.has(x.id)) throw new Deny('fixed_column')
  if (!FILLABLE.includes(x.type)) return bad('bad_value')
  return { p, d, x }
}
const blank = (v: any) => v == null || v === '' || v === false || (Array.isArray(v) && !v.length)
const rowsOf = (d: DbRec, x: Prop, only: any): PRec[] => (Array.isArray(only) ? only.map((id) => pages.get(String(id))).filter((r): r is PRec => !!r && r.parent === d.id && !r.trashed && !r.tpl) : kids(d.id).filter((r) => only === 'all' || blank(r.props[x.id])))
async function work(j: Job, set: AiSet, d: DbRec, x: Prop) {
  const one = async () => {
    for (let p; (p = j.queue.shift()) && !j.stop.signal.aborted; ) {
      let how = 'bad'
      try {
        if (set.cap) aiSet(set.uid, set.ws)
        how = (await fillOne(set, p, d, x, j.stop.signal)) ? 'ok' : 'none'
      } catch (e: any) {
        if (j.stop.signal.aborted) return
        const code = e instanceof Deny ? e.code : 'ai_failed'
        if (!(e instanceof Deny)) console.error('ai fill', e)
        if (FATAL.has(code)) { j.err = code; j.stop.abort(); return }
      }
      j.done++
      if (how === 'bad') j.bad++
      if (how === 'none') j.none++
      toUser(j.uid, { t: 'aif', ...jobOut(j), row: p.id, how })
    }
  }
  // Four rows at a time. Rows asked for while it runs join the same queue.
  do await Promise.all([one(), one(), one(), one()]); while (j.queue.length && !j.stop.signal.aborted)
  jobs.delete(j.db + ':' + j.prop)
  toUser(j.uid, { t: 'aif', ...jobOut(j), end: true })
}

/* ---------- by itself, when a row changes ---------- */
const later = new Map<string, { t: NodeJS.Timeout; hand: Set<string> }>()
const QUIET = Number(process.env.AI_QUIET) || 120_000
/** Two minutes after the last change, so a row is read once when somebody is done with it and not at every letter. */
export function changed(p: PRec, by: string, keys: string[] | null) {
  const d = isRow(p) ? dbs.get(p.parent!) : null
  if (!d || p.tpl) return
  const list = d.props.filter((x) => x.ai?.auto && FILLABLE.includes(x.type))
  if (!list.length) return
  const was = later.get(p.id), own = (keys || []).filter((k) => list.some((x) => x.id === k))
  // A cell somebody has just filled by hand stays the way they left it.
  if (keys && own.length === keys.length) { own.forEach((k) => was?.hand.add(k)); return }
  const hand = new Set([...(was?.hand || []), ...own])
  clearTimeout(was?.t)
  const t = setTimeout(async () => {
    later.delete(p.id)
    const set = pages.has(p.id) && !p.trashed ? aiSetAuto(by, p.ws) : null
    if (!set) return
    for (const x of dbs.get(d.id)?.props.filter((q) => q.ai?.auto && FILLABLE.includes(q.type) && !hand.has(q.id)) || []) try { await fillOne(set, p, d, x) } catch (e: any) { if (FATAL.has(e?.code)) return }
  }, QUIET)
  t.unref?.()
  later.set(p.id, { t, hand })
}
const edited = hooks.edited, added = hooks.added
hooks.edited = (p, from, c) => { edited(p, from, c); if (c.via !== 'auto' && (c.uid || c.host)) changed(p, c.uid || c.host!, Object.keys(from)) }
hooks.added = (p, c) => { added(p, c); if (c.via !== 'auto' && (c.uid || c.host)) changed(p, c.uid || c.host!, null) }
onText.push((p, by) => changed(p, by, null))

/* ---------- formulas from words ---------- */
const FORMULA = `You write formulas for a column of a database in DigiTell Docs. The language is close to Notion's formula language.

- A column is prop("Name"), with the name written exactly as it is in the list you get.
- Operators: + - * / % ^, == != > < >= <=, and or not, and a ? b : c. Text goes in double quotes. + also joins text.
- Lists have .map(…), .filter(…), .sort(…), .some(…), .every(…), .find(…), .length(), .at(0), .first(), .last(), .join(", "). Inside map and filter, current is the item and index its place.
- A relation column is a list of pages: prop("Tasks").map(current.prop("Price")).sum().
- Every function can also be written after a value: prop("Due").formatDate("D MMM").
- Dates: now(), today(), dateAdd(date, 1, "days"), dateBetween(a, b, "days").
- An empty cell: empty(prop("Due")). To give nothing: empty().

Functions:
${GROUPS.map(([, en, l]) => `${en}: ${l.map((f) => `${f[1]} = ${f[3]}`).join(' | ')}`).join('\n')}

Answer with the formula and a note. The note is one short sentence, in the language of the request, that says what the formula gives, or what is missing if the columns do not hold what was asked for. When it cannot be done with these columns, leave the formula empty. Prefer the simplest formula that does it, handle empty cells, and use only the functions listed here.`
def({
  'ai.fill': (c, a) => {
    const { p, d, x } = open(c, a)
    if (!x.ai || (x.ai.kind === 'custom' && !x.ai.prompt?.trim())) return bad('ai_no_task')
    const set = aiSet(c.uid, p.ws), k = d.id + ':' + x.id
    aiPace(c.uid)
    const now = jobs.get(k)
    if (now && (!Array.isArray(a.only) || now.uid !== c.uid)) throw new Deny('ai_running', 409)
    const list = rowsOf(d, x, a.only).slice(0, MAX)
    if (now) {
      const more = list.filter((r) => !now.queue.includes(r)).slice(0, MAX - now.queue.length)
      now.queue.push(...more); now.of += more.length
      toUser(c.uid, { t: 'aif', ...jobOut(now) })
      return jobOut(now)
    }
    if (!list.length) return { of: 0 }
    const j: Job = { db: d.id, prop: x.id, uid: c.uid, of: list.length, done: 0, bad: 0, none: 0, queue: list, stop: new AbortController() }
    jobs.set(k, j)
    audit(c, p.ws, 'ai.fill', d.id, { name: x.name, n: list.length })
    toUser(c.uid, { t: 'aif', ...jobOut(j) })
    void work(j, set, d, x).catch((e) => { console.error('ai fill', e); jobs.delete(k); toUser(c.uid, { t: 'aif', ...jobOut(j), err: 'ai_failed', end: true }) })
    return jobOut(j)
  },
  /** How many rows there are to fill, and roughly what it would cost. */
  'ai.fill.look': (c, a) => {
    const { p, d, x } = open(c, a), set = aiSet(c.uid, p.ws)
    const rows = kids(d.id), empty = rows.filter((r) => blank(r.props[x.id]))
    const some = rows.slice(0, 200), ids = some.map((r) => r.id)
    const len = ids.length ? all(`SELECT length(txt) n FROM docs WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).reduce((s, r) => s + Math.min(r.n || 0, BODY), 0) / ids.length : 0
    // Arabic takes about one token for two letters. The answer and the thinking before it are counted too.
    const m = MODELS[set.model].price, usd = ((600 + len / 2) * m.in + 350 * m.out) / 1e6
    return { rows: Math.min(rows.length, MAX), empty: Math.min(empty.length, MAX), usd, job: jobs.has(d.id + ':' + x.id) ? jobOut(jobs.get(d.id + ':' + x.id)!) : null }
  },
  'ai.fill.stop': (c, a) => { const j = jobs.get(a.db + ':' + a.prop); if (j && (j.uid === c.uid || levelFor(c.uid, j.db) === 'full')) j.stop.abort(); return { ok: true } },
  'ai.fill.jobs': (c) => [...jobs.values()].filter((j) => j.uid === c.uid).map(jobOut),
  'ai.formula': async (c, a) => {
    const p = need(c.uid, str(a.db, 40), 'edit'), d = dbs.get(p.id)
    if (!d) return bad('not_a_db')
    const ask = chatText(a.ask, 2000), now = chatText(a.now, 20_000)
    if (!ask) return bad('empty')
    const set = aiSet(c.uid, p.ws)
    aiPace(c.uid)
    const { hide } = hiddenProps(c.uid, d.id, levelFor(c.uid, d.id))
    const far = (x: Prop) => (x.relation && dbs.has(x.relation.db) && levelFor(c.uid, x.relation.db) !== 'none' ? { columns_there: dbs.get(x.relation.db)!.props.filter((q) => !hiddenProps(c.uid, x.relation!.db, levelFor(c.uid, x.relation!.db)).hide.has(q.id)).map((q) => ({ name: q.name, type: typeOut(q.type) })) } : {})
    const cols = d.props.filter((x) => x.id !== a.id && x.type !== 'button' && !hide.has(x.id)).map((x) => ({ name: x.name, type: typeOut(x.type), ...(x.opts?.length ? { options: x.opts.slice(0, 40).map((o) => o.name) } : {}), ...far(x) }))
    const user = `Columns:\n${JSON.stringify(cols)}\n${now ? `\nThe formula as it is now:\n${now}\n` : ''}\nRequest:\n${ask}`
    let bad_ = ''
    for (let i = 0; i < 3; i++) {
      const r = await askJson<{ formula: string; note: string }>({ set, kind: 'formula', system: FORMULA, user: user + bad_, effort: 'medium', max: 16_000 }, { type: 'object', properties: { formula: { type: 'string' }, note: { type: 'string' } }, required: ['formula', 'note'], additionalProperties: false })
      const src = String(r.formula || '').trim()
      if (!src) return { formula: '', note: r.note }
      try {
        const st = toStored(src, d.props)
        compile(st)
        const me = d.props.find((x) => x.id === a.id)
        if (me && propsUsed(st).includes(me.id)) throw new Error('circle')
        const row = kids(d.id)[0]
        if (row) new Calc(envFor(p.ws, c.uid)).formula(row, st)
        return { formula: src, note: r.note }
      } catch (e: any) { bad_ = `\n\nYou answered:\n${src}\nThat does not work: ${String(e.message).replace(/_/g, ' ')}${e.at != null ? ` at letter ${e.at}` : ''}. Write it differently.` }
    }
    throw new Deny('ai_formula', 422)
  },
})
