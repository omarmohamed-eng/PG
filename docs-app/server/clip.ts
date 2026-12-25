// Keeping pages of the web: reading an address for someone, then making a page or a row from what they chose to keep.
import { walkDoc, type J } from '../shared/schema.ts'
import type { PropType } from '../shared/types.ts'
import { can, Deny, hiddenProps, levelFor, need, roleIn } from './access.ts'
import { pageText } from './blocks.ts'
import { appendBlocks, editDoc, readDoc } from './docs.ts'
import { fileUrl, saveFile } from './files.ts'
import { dbOut } from './pages.ts'
import { arr, bad, def, limit, methods, obj, optStr, safeFetch, str, type Ctx } from './rpc.ts'
import { touch } from './rt.ts'
import { dbs, inTrash, pages, savePage } from './store.ts'

/** What campaigns and share buttons add to an address. It says who sent it, not which page it is. */
const MARKS = /^(utm_\w+|fbclid|gclid|gbraid|wbraid|dclid|msclkid|yclid|twclid|ttclid|igsh|igshid|mc_cid|mc_eid|_hsenc|_hsmi|vero_id|ref_src|ref_url|cmpid|spm)$/i
/** One page, one address: however it was pasted, and whoever shared it. */
export function tidy(raw: string): string {
  const t = raw.trim()
  let u: URL
  try { u = new URL(/^[a-z][a-z\d+.-]*:/i.test(t) && !/^[\w.-]+:\d+(\/|$)/.test(t) ? t : 'https://' + t) } catch { return bad('bad_url') }
  if (!/^https?:$/.test(u.protocol) || /\s/.test(t) || !(u.hostname.includes('.') || u.hostname.startsWith('[') || process.env.ALLOW_LOCAL_FETCH)) return bad('bad_url')
  const drop = [...u.searchParams.keys()].filter((k) => MARKS.test(k) || (k === 'si' && /(^|\.)(youtube\.com|youtu\.be|spotify\.com)$/.test(u.hostname)))
  for (const k of drop) u.searchParams.delete(k)
  // Some programs keep the page itself behind the #.
  if (!/^#!?\//.test(u.hash)) u.hash = ''
  return u.href
}

/* ---------- reading ---------- */
/** What a file is, by how it starts: sites also send a sign-in page under the name of a picture. */
function sort(b: Buffer): string | null {
  const h = b.subarray(0, 16).toString('latin1')
  if (h.startsWith('\x89PNG')) return 'png'
  if (h.startsWith('\xff\xd8\xff')) return 'jpg'
  if (h.startsWith('GIF8')) return 'gif'
  if (h.startsWith('RIFF') && h.slice(8, 12) === 'WEBP') return 'webp'
  if (/^....ftyp(avif|avis|mif1)/s.test(h)) return 'avif'
  if (h.startsWith('BM')) return 'bmp'
  if (h.startsWith('\0\0\x01\0')) return 'ico'
  if (h.startsWith('%PDF-')) return 'pdf'
  return /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(b.subarray(0, 4000).toString('utf8')) ? 'svg' : null
}
const plain = (s: string) => { try { return decodeURIComponent(s) } catch { return s } }
/** The name a file goes by, with an ending that says what it is. */
function nameOf(url: string, disposition: string | null, ext: string | null): string {
  const said = /filename\*=(?:UTF-8|utf-8)''([^;]+)/.exec(disposition || '')?.[1] || /filename="?([^";]+)"?/.exec(disposition || '')?.[1]
  const name = plain(said || new URL(url).pathname.split('/').filter(Boolean).pop() || '').replace(/[\\/\u0000-\u001f]/g, '_').slice(-120) || 'file'
  return !ext || new RegExp(`\\.${ext === 'jpg' ? 'jpe?g' : ext}$`, 'i').test(name) ? name : `${name.replace(/\.(png|jpe?g|gif|webp|avif|bmp|ico|svg|php|aspx?|html?)$/i, '')}.${ext}`
}
const FILES: [RegExp, string][] = [[/^image\//, 'image'], [/^application\/pdf/, 'pdf'], [/^video\//, 'video'], [/^audio\//, 'audio']]
interface Read { kind: 'page' | 'file' | 'none'; html?: string; file?: { k: string; name: string }; why?: 'closed' | 'gone' | 'down' | 'big' | 'inside' | 'nowhere' }
async function read(url: string): Promise<Read & { url: string }> {
  let r: Awaited<ReturnType<typeof safeFetch>>
  try { r = await safeFetch(url, { max: 12e6, ms: 15000, headers: { accept: 'text/html,application/xhtml+xml,*/*;q=.8', 'accept-language': 'ar,en;q=.8' } }) } catch (e: any) {
    const why = { blocked_address: 'inside', no_such_address: 'nowhere', too_big: 'big' }[e?.code as string] as Read['why']
    return { url, kind: 'none', why: why || 'down' }
  }
  const to = tidy(r.url)
  if (r.status >= 400) return { url, kind: 'none', why: [404, 410].includes(r.status) ? 'gone' : r.status >= 500 && r.status !== 503 ? 'down' : 'closed' }
  // Some sites answer programs with nothing at all.
  if (!r.body.length) return { url: to, kind: 'none', why: 'closed' }
  const type = String(r.headers.get('content-type') || ''), k = FILES.find(([re]) => re.test(type))?.[1]
  if (k) { const ext = sort(r.body); return k === 'image' && !ext ? { url: to, kind: 'none', why: 'closed' } : { url: to, kind: 'file', file: { k, name: nameOf(r.url, r.headers.get('content-disposition'), ext) } } }
  if (/html|xml/.test(type) || /^\s*</.test(r.body.subarray(0, 200).toString('latin1'))) return { url: to, kind: 'page', html: pageText(type, r.body) }
  return { url: to, kind: 'file', file: { k: 'file', name: nameOf(r.url, r.headers.get('content-disposition'), null) } }
}
/** Where this address was saved before, as far as this person can see. */
const had = (uid: string, ws: string, url: string) => [...pages.values()].filter((p) => p.opt.src === url && p.ws === ws && !inTrash(p.id) && can(levelFor(uid, p.id), 'view'))
  .sort((a, b) => b.ct - a.ct).slice(0, 3).map((p) => ({ id: p.id, title: p.title, icon: p.icon, kind: p.kind, ct: p.ct, cb: p.cb }))

/* ---------- bringing pictures over ---------- */
const MOST = 60, ROOM = 120e6, going = new Set<string>()
async function fetchPic(url: string): Promise<{ name: string; data: Buffer } | null> {
  try {
    const r = await safeFetch(url, { max: 20e6, ms: 25000, headers: { accept: 'image/avif,image/webp,image/*,application/pdf;q=.9,*/*;q=.5' } })
    const ext = r.status === 200 && r.body.length ? sort(r.body) : null
    return ext ? { name: nameOf(url, null, ext), data: r.body } : null
  } catch { return null }
}
/** Pictures of a saved page move here, so it still looks right after the site drops them. What cannot be brought keeps its own address. */
async function bring(id: string, uid: string, only?: Set<string>): Promise<void> {
  const p = pages.get(id)
  if (!p || going.has(id)) return
  going.add(id)
  try {
    const want = new Set<string>(), here = new Map<string, { url: string; name: string; size: number; mime: string }>()
    walkDoc(readDoc(id), (n) => { const s = n.type === 'media' && ['image', 'pdf'].includes(n.attrs?.k) ? String(n.attrs!.src || '') : ''; if (/^https?:/.test(s) && (!only || only.has(s)) && want.size < MOST) want.add(s) })
    let left = ROOM
    const list = [...want], turn = async () => {
      for (let u = list.shift(); u && left > 0; u = list.shift()) {
        const f = await fetchPic(u)
        if (!f || f.data.length > left || !pages.has(id)) continue
        left -= f.data.length
        here.set(u, saveFile(p.ws, id, f.name, f.data, uid))
      }
    }
    const icon = !only && p.icon?.t === 'img' && /^https?:/.test(p.icon.v) ? p.icon.v : null
    await Promise.all([turn(), turn(), turn(), turn(), icon && fetchPic(icon).then((f) => {
      const now = pages.get(id)
      if (!now || now.icon?.t !== 'img' || now.icon.v !== icon) return
      const s = f && !f.name.endsWith('.pdf') ? saveFile(p.ws, id, f.name, f.data, uid) : null
      now.icon = s ? { t: 'img', v: fileUrl(s.id, s.name) } : null
      savePage(now); touch(id)
    })])
    if (here.size && pages.has(id)) editDoc(id, uid, (tr) => { tr.doc.descendants((n, pos) => { const f = n.type.name === 'media' && here.get(n.attrs.src); if (f) for (const [k, v] of Object.entries({ src: f.url, name: f.name, size: f.size, mime: f.mime })) tr.setNodeAttribute(pos, k, v) }) })
  } catch (e) { console.error('pictures of a saved page', e) } finally { going.delete(id) }
}
/** A picture that came inside the text itself is a file of ours from the start. */
function unpack(bs: J[], ws: string, uid: string): { blocks: J[]; own: (page: string) => void } {
  const waiting: { n: J; data: Buffer; ext: string }[] = []
  walkDoc({ type: 'doc', content: bs }, (n) => {
    if (n.type !== 'media' || !String(n.attrs?.src).startsWith('data:')) return
    const m = /^data:image\/[\w.+-]+[^,]*;base64,(.+)$/s.exec(n.attrs!.src), data = m ? Buffer.from(m[1], 'base64') : null, ext = data && sort(data)
    n.attrs!.src = ''
    if (data && ext && waiting.length < MOST) waiting.push({ n, data, ext })
  })
  return { blocks: bs, own: (page) => { for (const w of waiting) { const f = saveFile(ws, page, 'picture.' + w.ext, w.data, uid); Object.assign(w.n.attrs!, { src: f.url, name: f.name, size: f.size, mime: f.mime }) } } }
}

/* ---------- the calls ---------- */
/** Kinds of column that are worth filling while saving. */
const FILL = new Set<PropType>(['text', 'number', 'select', 'multi', 'status', 'date', 'person', 'checkbox', 'url', 'email', 'phone'])
const table = (c: Ctx, id: string) => { const p = need(c.uid, id, 'content'); if (!dbs.has(id)) return bad('not_a_db'); if (dbs.get(id)!.settings.sync) throw new Deny('synced_rows'); return p }
def({
  /** What is at an address. With "known", only whether it was saved before. */
  'clip.read': async (c, a) => {
    if (!roleIn(c.uid, str(a.ws, 40))) throw new Deny('no_access')
    limit('clip:' + c.uid, 120, 600000)
    const raw = str(a.url, 4000, 'url'), url = tidy(raw)
    let r: Awaited<ReturnType<typeof read>> | { url: string } = a.known ? { url } : await read(url)
    // An address typed without its start may belong to a site that never moved to https.
    if ('why' in r && r.why === 'down' && !/^\s*https?:/i.test(raw)) { const x = await read(url.replace(/^https:/, 'http:')); if (x.kind !== 'none') r = x }
    return { ...r, had: had(c.uid, a.ws, r.url) }
  },
  /** The columns someone can fill for a row of theirs. */
  'clip.cols': (c, a) => {
    const p = table(c, str(a.db, 40)), o = dbOut(p.id, c.uid, levelFor(c.uid, p.id))
    return { id: p.id, title: p.title, icon: p.icon, props: o.props.filter((x) => FILL.has(x.type) && !o.fixed.includes(x.id)) }
  },
  'clip.save': (c, a) => {
    limit('clip-save:' + c.uid, 200, 600000)
    // Words shared from a phone come without an address.
    const src = a.url ? tidy(str(a.url, 4000, 'url')) : '', title = (optStr(a.title, 2000) || src).replace(/[\r\n]+/g, ' '), raw = arr(a.blocks || [], 5000) as J[]
    const host = a.db ? table(c, str(a.db, 40)) : null
    let id: string
    if (host) {
      const { hide, fixed } = hiddenProps(c.uid, host.id, levelFor(c.uid, host.id)), d = dbs.get(host.id)!, given = a.props ? obj(a.props, 60000) : {}, props: any = {}
      for (const x of d.props) if (FILL.has(x.type) && !hide.has(x.id) && !fixed.has(x.id) && given[x.id] !== undefined) props[x.id] = given[x.id]
      const link = d.props.find((x) => x.type === 'url' && !hide.has(x.id) && !fixed.has(x.id))
      if (src && link && !props[link.id]) props[link.id] = src
      id = methods['row.add'](c, { db: host.id, title, icon: a.icon, props }).id
    } else id = methods['page.create'](c, { ws: a.ws, space: a.space, parent: a.parent, title, icon: a.icon, top: true }).id
    const p = pages.get(id)!, { blocks, own } = unpack(raw, p.ws, c.uid)
    own(id)
    if (blocks.length) appendBlocks(id, blocks, c.uid)
    if (src) { p.opt = { ...p.opt, src }; savePage(p); touch(id) }
    bring(id, c.uid)
    return { id, title: p.title, icon: p.icon, kind: host ? 'row' : 'page', in: host ? { id: host.id, title: host.title, icon: host.icon, kind: 'db' } : null }
  },
  /** Brings over pictures that were just put into a page from the web. */
  'clip.keep': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'content')
    limit('clip-save:' + c.uid, 200, 600000)
    bring(p.id, c.uid, new Set(arr(a.urls, MOST).map((u) => str(u, 4000))))
    return { ok: true }
  },
})
