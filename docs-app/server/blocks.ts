// What single blocks need from the server: synced blocks, link cards, live HTML, moving blocks between pages, and "my work" on the home page.
import { parse } from 'parse5'
import type { DateVal } from '../shared/types.ts'
import { walkDoc, type J } from '../shared/schema.ts'
import { all } from './db.ts'
import { can, levelFor, need, needRole } from './access.ts'
import { dbs, inTrash, kids, pages } from './store.ts'
import { appendBlocks, readDoc } from './docs.ts'
import { lite, makePage } from './pages.ts'
import { arr, bad, def, limit, safeFetch, str } from './rpc.ts'

/* ---------- link cards ---------- */
const metas = new Map<string, { at: number; v: any }>()
const abs = (u: string | undefined, base: string) => { try { const x = new URL(u || '', base); return /^https?:$/.test(x.protocol) && u ? x.href.slice(0, 2000) : '' } catch { return '' } }
export async function linkMeta(url: string): Promise<{ title: string; desc: string; img: string; fav: string }> {
  const hit = metas.get(url)
  if (hit && Date.now() - hit.at < 3600000) return hit.v
  const r = await safeFetch(url, { headers: { accept: 'text/html,*/*;q=.5', 'accept-language': 'ar,en;q=.8' }, ms: 9000 })
  const out = { title: '', desc: '', img: '', fav: '' }
  const type = String(r.headers.get('content-type') || '')
  if (r.status < 400 && /html|xml/.test(type)) {
    let set = /charset=([\w-]+)/i.exec(type)?.[1] || /<meta[^>]+charset=["']?([\w-]+)/i.exec(r.body.subarray(0, 3000).toString('latin1'))?.[1] || 'utf-8'
    try { new TextDecoder(set) } catch { set = 'utf-8' }
    const m: Record<string, string> = {}
    let title = '', icon = ''
    const walk = (n: any) => {
      const a = Object.fromEntries((n.attrs || []).map((x: any) => [x.name, x.value]))
      if (n.nodeName === 'title' && !title) title = (n.childNodes || []).map((c: any) => c.value || '').join('')
      if (n.nodeName === 'meta' && a.content) { const k = String(a.property || a.name || '').toLowerCase(); if (k && !m[k]) m[k] = a.content }
      if (n.nodeName === 'link' && /(^|\s)icon(\s|$)/i.test(a.rel || '') && a.href && !icon) icon = a.href
      if (n.nodeName !== 'body') for (const c of n.childNodes || []) walk(c)
    }
    walk(parse(new TextDecoder(set).decode(r.body.subarray(0, 600000))))
    out.title = (m['og:title'] || m['twitter:title'] || title).trim().replace(/\s+/g, ' ').slice(0, 300)
    out.desc = (m['og:description'] || m['twitter:description'] || m.description || '').trim().replace(/\s+/g, ' ').slice(0, 500)
    out.img = abs(m['og:image'] || m['twitter:image'], r.url)
    out.fav = abs(icon || '/favicon.ico', r.url)
  } else if (r.status < 400) out.title = decodeURIComponent(new URL(r.url).pathname.split('/').pop() || '') || new URL(r.url).hostname
  if (metas.size > 2000) metas.clear()
  metas.set(url, { at: Date.now(), v: out })
  return out
}

/** Everywhere a synced block is shown. */
export const placesOf = (id: string) => all("SELECT DISTINCT src FROM links WHERE dst=? AND kind='sync'", id).map((x) => pages.get(x.src)).filter((p) => p && !inTrash(p.id)).map((p) => (p!.kind === 'sync' && p!.parent ? pages.get(p!.parent)! : p!))

def({
  /** The body of a synced block is a small hidden page under the page it was made on. */
  'sync.new': (c, a) => {
    const h = need(c.uid, str(a.host, 40), 'content')
    let host = h
    while (host.kind === 'sync' && host.parent) host = pages.get(host.parent)!
    const p = makePage(c.uid, { ws: host.ws, kind: 'sync', parent: host.id, blocks: arr(a.blocks, 3000) as J[] })
    return { id: p.id }
  },
  'page.body': (c, a) => { const p = need(c.uid, str(a.id, 40), 'view', { link: true }); return readDoc(p.id) },
  'page.places': (c, a) => { const p = need(c.uid, str(a.id, 40), 'view', { link: true }); return [...new Set(placesOf(p.id))].filter((x) => can(levelFor(c.uid, x.id, { link: true }), 'view')).map(lite) },
  /** Blocks dropped on another page land at its end. Sub-pages among them move with them. */
  'page.append': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'content')
    if (p.opt.lock) return bad('locked')
    const bs = arr(a.blocks, 3000)
    if (bs.length) appendBlocks(p.id, bs, c.uid, a.where === 'top' ? 'top' : 'bottom')
    return lite(p)
  },
  'link.meta': (c, a) => { limit('meta:' + c.uid, 300, 600000); return linkMeta(str(a.url, 2000)) },

  /** Rows given to this person that are not finished yet, nearest date first. */
  'home.mine': (c, a) => {
    const ws = str(a.ws, 40)
    needRole(c.uid, ws)
    const out: { id: string; icon: any; title: string; status: any; due: DateVal | null; dbTitle: string; et: number }[] = []
    for (const [id, d] of dbs) {
      const db = pages.get(id)
      if (!db || db.ws !== ws || inTrash(id)) continue
      const who = d.props.filter((p) => p.type === 'person')
      if (!who.length) continue
      const st = d.props.find((p) => p.type === 'status'), box = st ? null : d.props.find((p) => p.type === 'checkbox'), due = d.props.find((p) => p.type === 'date')
      if (!st && !box && !due) continue
      if (!can(levelFor(c.uid, id), 'view') && !d.settings.rowAccess?.length) continue
      for (const r of kids(id)) {
        if (r.tpl || r.trashed || !who.some((p) => (r.props[p.id] as string[] | undefined)?.includes?.(c.uid))) continue
        const o = st?.opts?.find((x) => x.id === r.props[st.id])
        if (o?.group === 'done' || (box && r.props[box.id])) continue
        if (!can(levelFor(c.uid, r.id), 'view')) continue
        out.push({ id: r.id, icon: r.icon, title: r.title, status: o ? { name: o.name, color: o.color } : null, due: due ? (r.props[due.id] as DateVal) || null : null, dbTitle: db.title, et: r.et })
      }
    }
    return out.sort((x, y) => (x.due?.s || '9').localeCompare(y.due?.s || '9') || y.et - x.et).slice(0, 25)
  },
})

/** Someone's own HTML block, served with no access to the app: it runs as if it came from another site. */
export function htmlBlock(uid: string | null, page: string, block: string): string | null {
  const p = need(uid, page, 'view', { link: true })
  let code: string | null = null
  walkDoc(readDoc(p.id), (n) => { if (n.type === 'pre' && n.attrs?.id === block && n.attrs?.lang === 'html') code = (n.content || []).map((x) => x.text || '').join('') })
  return code
}
export const HTML_CSP = "sandbox allow-scripts allow-popups allow-forms allow-modals allow-popups-to-escape-sandbox; default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; frame-ancestors 'self'"
