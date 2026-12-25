// Writing inside a page: the person asks, sees the text appear, and decides what to do with it. Nothing is changed from here.
import { Deny, need } from '../access.ts'
import { toUser } from '../rt.ts'
import { bad, def, str, type Ctx } from '../rpc.ts'
import { peopleOf } from '../pages.ts'
import { wsTz } from '../compute.ts'
import { toWall, wallDay } from '../../shared/dates.ts'
import { aiPace, aiSet, askText, type AiSet } from './client.ts'
import { ASKS, minutesRules, writeRules } from './words.ts'
import { chatText } from './text.ts'

const busy = new Map<string, AbortController>()
/** The tags around the parts of a request are ours alone; the same tags inside somebody's text are taken apart. */
const safe = (s: string) => s.replace(/<(\/?)(document|selection|request|draft|cursor|meeting|transcript|notes|people)\b/gi, '&lt;$1$2')
const DEEP = new Set(['draft', 'outline', 'continue', 'sum', 'ideas', 'custom', 'actions'])
/** Sends text on in small bunches, each saying where it belongs. */
export function stream(uid: string, m: any) {
  let at = 0, buf = '', timer: NodeJS.Timeout | null = null
  const out = () => { if (timer) clearTimeout(timer); timer = null; if (buf) { toUser(uid, { ...m, at, add: buf }); at += buf.length; buf = '' } }
  return { add: (d: string) => { buf += d; timer ||= setTimeout(out, 40) }, out }
}
/** One piece of writing: it is sent on as it comes, and can be stopped. */
async function put(c: Ctx, id: string, set: AiSet, o: { kind: string; system: string; user: string; effort: 'low' | 'medium' }) {
  const key = c.uid + ':' + id
  aiPace(c.uid)
  if (busy.has(key)) throw new Deny('ai_running', 409)
  const stop = new AbortController(), s = stream(c.uid, { t: 'aiw', id })
  busy.set(key, stop)
  try { const r = await askText({ set, ...o, stop: stop.signal, onText: s.add }); s.out(); return r } finally { busy.delete(key) }
}
def({
  'ai.write': async (c, a) => {
    // Whoever may only comment can still suggest what it wrote.
    const p = need(c.uid, str(a.page, 40), 'comment')
    const id = str(a.id, 40), kind = ASKS[a.kind] ? String(a.kind) : 'custom'
    const before = chatText(a.before, 60_000), after = chatText(a.after, 60_000), sel = chatText(a.sel, 60_000), ask = chatText(a.ask, 8000), draft = chatText(a.draft, 60_000)
    if (kind === 'custom' && !ask) return bad('empty')
    const set = aiSet(c.uid, p.ws)
    const more = [kind === 'translate' && `Language: ${str(a.lang || 'English', 60)}.`, kind === 'tone' && `Tone: ${str(a.tone || 'professional', 60)}.`, ask && kind !== 'custom' && `The person adds: ${ask}`, ask && kind === 'custom' && ask].filter(Boolean).join('\n')
    const user = `<document title=${JSON.stringify(p.title || '')}>\n${safe(before)}<cursor/>${safe(after)}\n</document>\n${sel ? `<selection>\n${safe(sel)}\n</selection>\n` : ''}<request>\n${draft ? 'Below is what you wrote for this request before. Change it as the person asks, and answer with the whole new text.' : ASKS[kind]}\n${more}\n</request>${draft ? `\n<draft>\n${safe(draft)}\n</draft>` : ''}`
    return put(c, id, set, { kind: 'write', system: writeRules(set.notes), user, effort: DEEP.has(kind) ? 'medium' : 'low' })
  },
  /** The minutes of a meeting, from what was said and what somebody typed meanwhile. */
  'ai.minutes': async (c, a) => {
    const p = need(c.uid, str(a.page, 40), 'content'), said = chatText(a.said, 600_000), notes = chatText(a.notes, 60_000)
    if (!said.trim() && !notes.trim()) return bad('empty')
    const set = aiSet(c.uid, p.ws), day = wallDay(toWall(Math.min(Number(a.at) || Date.now(), Date.now()), wsTz(p.ws)))
    const people = peopleOf(p.ws, c.uid).filter((u: any) => !u.off).slice(0, 300).map((u: any) => u.name).join(', ')
    const user = `<meeting title=${JSON.stringify(p.title || '')} date="${day}" weekday="${new Date(day + 'T00:00:00Z').toLocaleDateString('en', { weekday: 'long', timeZone: 'UTC' })}">\n<people>${safe(people)}</people>\n<transcript>\n${safe(said)}\n</transcript>${notes.trim() ? `\n<notes>\n${safe(notes)}\n</notes>` : ''}\n</meeting>${a.ask ? `\n<request>\n${safe(chatText(a.ask, 4000))}\n</request>` : ''}`
    return put(c, str(a.id, 40), set, { kind: 'meeting', system: minutesRules(set.notes), user, effort: 'medium' })
  },
  'ai.halt': (c, a) => { busy.get(c.uid + ':' + a.id)?.abort(); return { ok: true } },
})
