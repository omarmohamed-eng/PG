// Writing inside a page: the person asks, sees the text appear, and decides what to do with it. Nothing is changed from here.
import { Deny, need } from '../access.ts'
import { toUser } from '../rt.ts'
import { bad, def, str } from '../rpc.ts'
import { aiPace, aiSet, askText } from './client.ts'
import { ASKS, writeRules } from './words.ts'
import { chatText } from './text.ts'

const busy = new Map<string, AbortController>()
const safe = (s: string) => s.replace(/<(\/?)(page|selection|request|draft|cursor)\b/gi, '&lt;$1$2')
const DEEP = new Set(['draft', 'outline', 'continue', 'sum', 'ideas', 'custom', 'actions'])
/** Sends text on in small bunches, each saying where it belongs. */
export function stream(uid: string, m: any) {
  let at = 0, buf = '', timer: NodeJS.Timeout | null = null
  const out = () => { if (timer) clearTimeout(timer); timer = null; if (buf) { toUser(uid, { ...m, at, add: buf }); at += buf.length; buf = '' } }
  return { add: (d: string) => { buf += d; timer ||= setTimeout(out, 40) }, out }
}
def({
  'ai.write': async (c, a) => {
    const p = need(c.uid, str(a.page, 40), 'content')
    const id = str(a.id, 40), kind = ASKS[a.kind] ? String(a.kind) : 'custom', key = c.uid + ':' + id
    const before = chatText(a.before, 60_000), after = chatText(a.after, 60_000), sel = chatText(a.sel, 60_000), ask = chatText(a.ask, 8000), draft = chatText(a.draft, 60_000)
    if (kind === 'custom' && !ask) return bad('empty')
    const set = aiSet(c.uid, p.ws)
    aiPace(c.uid)
    if (busy.has(key)) throw new Deny('ai_running', 409)
    const stop = new AbortController()
    busy.set(key, stop)
    const s = stream(c.uid, { t: 'aiw', id })
    const more = [kind === 'translate' && `Language: ${str(a.lang || 'English', 60)}.`, kind === 'tone' && `Tone: ${str(a.tone || 'professional', 60)}.`, ask && kind !== 'custom' && `The person adds: ${ask}`, ask && kind === 'custom' && ask].filter(Boolean).join('\n')
    const user = `<page title=${JSON.stringify(p.title || '')}>\n${safe(before)}<cursor/>${safe(after)}\n</page>\n${sel ? `<selection>\n${safe(sel)}\n</selection>\n` : ''}<request>\n${draft ? 'Below is what you wrote for this request before. Change it as the person asks, and answer with the whole new text.' : ASKS[kind]}\n${more}\n</request>${draft ? `\n<draft>\n${safe(draft)}\n</draft>` : ''}`
    try {
      const r = await askText({ set, kind: 'write', system: writeRules(set.notes), user, effort: DEEP.has(kind) ? 'medium' : 'low', stop: stop.signal, onText: s.add })
      s.out()
      return r
    } finally { busy.delete(key) }
  },
  'ai.halt': (c, a) => { busy.get(c.uid + ':' + a.id)?.abort(); return { ok: true } },
})
