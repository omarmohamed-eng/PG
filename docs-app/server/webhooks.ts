// Webhooks of buttons that sit in the text of a page. Everyone who reads a page receives its whole text,
// so the text holds only a name, and the address and its keys stay here.
import { need } from './access.ts'
import { get, newId, run } from './db.ts'
import { arr, bad, def, limit, str } from './rpc.ts'
import { seal, unseal } from './seal.ts'

export interface Hook { url: string; headers: { k: string; v: string }[] }
export const hookOf = (id: string): (Hook & { by: string }) | null => { const r = get('SELECT * FROM hooks WHERE id=?', id), h = unseal<Hook>(r?.data); return r && h ? { ...h, by: r.by } : null }
def({
  /** Every change makes a new one, so undoing a change in the text brings the earlier address back. */
  'hook.put': (c, a) => {
    const p = need(c.uid, str(a.page, 40), 'content'), url = str(a.url, 4000).trim()
    limit('hook.put:' + c.uid, 200, 3600000)
    if (!/^https?:\/\/\S+$/i.test(url)) return bad('bad_url')
    const headers = arr(a.headers || [], 30).filter((h: any) => h?.k).map((h: any) => ({ k: String(h.k).slice(0, 200), v: String(h.v || '').slice(0, 4000) })), id = newId()
    run('INSERT INTO hooks(id,page,by,ct,data) VALUES(?,?,?,?,?)', id, p.id, c.uid, Date.now(), seal({ url, headers }))
    return { id }
  },
  'hook.get': (c, a) => {
    const r = get('SELECT page,by FROM hooks WHERE id=?', str(a.id, 40))
    if (!r) return null
    if (r.by !== c.uid) need(c.uid, r.page, 'content')
    const h = hookOf(a.id)
    return h && { url: h.url, headers: h.headers }
  },
})
