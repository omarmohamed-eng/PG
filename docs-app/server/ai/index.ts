// Everything Claude does in the app: conversations, writing in pages, filling columns, formulas. And what administrators set and see.
import { needRole } from '../access.ts'
import { wss } from '../store.ts'
import { def } from '../rpc.ts'
import { limit } from '../rpc.ts'
import { aiKey, MAIN, MODELS, tryKey, usage } from './client.ts'
import './write.ts'
import './fill.ts'
export { aiBoot } from './chat.ts'

def({
  /** Tries the key without asking anything, so it costs nothing. */
  'ai.test': async (c, a) => {
    needRole(c.uid, a.ws, 'admin')
    limit('aitest:' + c.uid, 20, 10 * 60_000)
    const key = a.key && a.key !== '•' ? String(a.key).trim() : aiKey(a.ws)
    if (!key) return { ok: false, code: 'ai_no_key' }
    try { return await tryKey(key, MODELS[a.model] ? a.model : MODELS[wss.get(a.ws)?.settings.ai?.model || ''] ? wss.get(a.ws)!.settings.ai!.model! : MAIN) } catch (e: any) { return { ok: false, code: e.code || 'ai_failed' } }
  },
  'ai.use': (c, a) => { needRole(c.uid, a.ws, 'admin'); return usage(a.ws) },
})
