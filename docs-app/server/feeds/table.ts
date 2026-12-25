// Plain tables on the web: Google Sheets, CSV and Excel files behind a link, and any address that answers with a list.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { PropType } from '../../shared/types.ts'
import { MAX_ROWS } from '../../shared/feeds.ts'
import { decodeText, readCsv } from '../../shared/csv.ts'
import { fold } from '../../shared/engine.ts'
import { guessColumn } from '../../shared/guess.ts'
import { planSheet } from '../import/book.ts'
import { readXlsx, tableIn } from '../import/xlsx.ts'
import { roles, users } from '../store.ts'
import { ask, FeedErr, nextLink, textOf, webUrl, type Ask, type Field, type Got, type Haul, type Raw, type Rec, type Source } from './kit.ts'

const ANY: PropType[] = ['text', 'number', 'select', 'multi', 'status', 'date', 'person', 'checkbox', 'url', 'email', 'phone', 'files']
const IDS = /^(id|key|uuid|guid|gid|_id|code|sku|slug|no\.?|number|serial|#|م|رقم|كود|المعرف|معرف|مسلسل|الرقم|الكود)$|[\s_-](id|key|code|no|number)$|[a-z]I[dD]$|^(رقم|كود|معرف) /i

/* ---------- links ---------- */
/** The address that gives the data itself, for the link people copy from their browser. */
export function sheetUrl(raw: string): { url: string; open: string; google?: boolean } {
  const u = webUrl(raw), host = u.hostname.toLowerCase()
  if (host === 'docs.google.com' && u.pathname.startsWith('/spreadsheets/')) {
    const gid = /\bgid=(\d+)/.exec(u.hash)?.[1] || u.searchParams.get('gid')?.replace(/\D/g, ''), pub = /\/d\/e\/([\w-]+)/.exec(u.pathname)?.[1], id = /\/d\/([\w-]+)/.exec(u.pathname)?.[1]
    if (pub) return { url: `https://docs.google.com/spreadsheets/d/e/${pub}/pub?${gid ? `gid=${gid}&` : ''}single=true&output=csv`, open: `https://docs.google.com/spreadsheets/d/e/${pub}/pubhtml${gid ? `?gid=${gid}` : ''}`, google: true }
    if (id) return { url: `https://docs.google.com/spreadsheets/d/${id}/export?format=csv${gid ? `&gid=${gid}` : ''}`, open: `https://docs.google.com/spreadsheets/d/${id}/edit${gid ? `#gid=${gid}` : ''}`, google: true }
    throw new FeedErr('feed_url')
  }
  const open = u.href
  if (host === 'drive.google.com') { const id = /\/file\/d\/([\w-]+)/.exec(u.pathname)?.[1] || u.searchParams.get('id'); if (id) return { url: `https://drive.google.com/uc?export=download&id=${id}`, open, google: true } }
  if (/(^|\.)dropbox\.com$/.test(host)) u.searchParams.set('dl', '1')
  else if (/\.sharepoint\.com$/.test(host)) u.searchParams.set('download', '1')
  else if (host === 'github.com' && /^\/[^/]+\/[^/]+\/blob\//.test(u.pathname)) return { url: 'https://raw.githubusercontent.com' + u.pathname.replace('/blob/', '/'), open }
  return { url: u.href, open }
}
function fileName(r: Got): string {
  const h = r.headers.get('content-disposition') || ''
  const far = /filename\*=(?:utf-8|iso-8859-1)''([^;]+)/i.exec(h)?.[1], near = /filename="?([^";]+)"?/i.exec(h)?.[1]
  let n = ''
  try { n = far ? decodeURIComponent(far) : near || decodeURIComponent(new URL(r.url).pathname.split('/').pop() || '') } catch { n = near || '' }
  return n.replace(/\.(csv|tsv|txt|xlsx|xlsm|json)$/i, '').replace(/ - (Sheet|Feuille|Hoja|Tabelle|ورقة|الورقة)\s?\d+$/i, '').replace(/^(pub|export|uc)$/, '').trim().slice(0, 200)
}

/* ---------- a grid of cells ---------- */
interface Grid { head: string[]; rows: string[][] }
/** Finds the row of headers. When the headers are known from last time, that row is the one that matches them. */
export function gridOf(all: string[][], known?: string[]): Grid {
  if (known?.length) {
    const k = new Set(known.map((x) => fold(x).trim()))
    let best = -1, top = 0
    all.slice(0, 40).forEach((r, i) => { const n = r.filter((c) => k.has(fold(c || '').trim())).length; if (n > top) { top = n; best = i } })
    if (best >= 0 && top >= Math.max(1, k.size * 0.5)) {
      const rows = all.slice(best), w = Math.max(...rows.map((r) => r.length)), keep = Array.from({ length: w }, (_, i) => i).filter((i) => rows.some((r) => r[i]?.trim()))
      return { head: keep.map((i) => (rows[0][i] || '').trim()), rows: rows.slice(1).map((r) => keep.map((i) => r[i] ?? '')) }
    }
  }
  return tableIn(all)
}
const full = (rows: string[][]) => rows.filter((r) => r.some((c) => c?.trim()))
/** Columns whose every value is there and is not repeated, so they can tell rows apart. */
function idsIn(names: string[], rows: string[][]): string[] {
  return names.filter((_, i) => { const l = rows.map((r) => (r[i] || '').trim()); return l.every((v) => v && v.length <= 300) && new Set(l).size === l.length })
}
function fromGrid(a: Ask, g: Grid, title: string, more: Partial<Haul>): Haul {
  const rows = full(g.rows), names = new Set([...(roles.get(a.ws)?.keys() || [])].map((u) => fold(users.get(u)?.name || '').trim()).filter((n) => n.length > 2))
  if (!g.head.length) throw new FeedErr('feed_empty')
  const plan = planSheet({ name: title, head: g.head, rows: rows.slice(0, 2000) }, names)
  const heads = plan.map((c) => c.name), ids = rows.length ? idsIn(heads, rows) : []
  const id = a.conf.id === undefined ? ids.find((n) => IDS.test(n)) || '' : a.conf.id
  // A chosen column that now has holes or repeats still names the rows; the repeats are told apart by their order.
  const at = id ? heads.indexOf(id) : -1, seen = new Map<string, number>()
  const recs = rows.slice(0, MAX_ROWS).map((r, n): Rec => {
    let key = at >= 0 ? (r[at] || '').trim() : ''
    if (at >= 0) { const k = key || 'row ' + n, c = (seen.get(k) || 0) + 1; seen.set(k, c); key = (c > 1 ? `${k} #${c}` : k).slice(0, 400) }
    return { key, v: Object.fromEntries(heads.map((h, i) => [h, r[i] ?? ''])) }
  })
  const fields = plan.map((c): Field => ({ key: c.name, name: [c.name, c.name], type: c.type as PropType, can: ANY, ...(c.fmt ? { fmt: c.fmt } : {}), ...(c.order ? { order: c.order } : {}) }))
  return { title, fields, rows: recs, all: true, loose: at < 0, ordered: true, cut: rows.length > MAX_ROWS, ids, id: at < 0 ? '' : id, ...more }
}

/* ---------- a list in JSON ---------- */
const plainObj = (x: any) => !!x && typeof x === 'object' && !Array.isArray(x)
/** The list inside an answer, wherever the service puts it. */
export function listIn(j: any): any[] | null {
  if (Array.isArray(j)) return j
  if (!plainObj(j)) return null
  let best: any[] | null = null, line = [j]
  for (let d = 0; d < 4 && line.length && !best; d++) {
    const next: any[] = []
    for (const o of line) for (const v of Object.values(o)) { if (Array.isArray(v)) { if (v.some((x) => x && typeof x === 'object') && (!best || v.length > best.length)) best = v } else if (plainObj(v)) next.push(v) }
    line = next.slice(0, 50)
  }
  if (best) return best
  // A map of things by their id is a list too.
  const v = Object.entries(j).filter(([, x]) => plainObj(x))
  return v.length > 1 && v.length >= Object.keys(j).length * 0.8 ? v.map(([k, x]) => ({ key: k, ...(x as any) })) : null
}
const NAMEY = ['name', 'title', 'displayName', 'display_name', 'full_name', 'fullName', 'label', 'login', 'username', 'email', 'value', 'text']
const label = (o: any): string | number | null => { for (const k of NAMEY) if (typeof o[k] === 'string' || typeof o[k] === 'number') return o[k]; return null }
/** One record as flat values. Things inside it are called by their name, and small groups open out. */
export function flat(o: any): Record<string, Raw> {
  const out: Record<string, Raw> = {}
  const put = (k: string, v: any, deep: number) => {
    if (v == null || v === '') return
    if (typeof v !== 'object') out[k] = typeof v === 'string' ? v.slice(0, 20000) : v
    else if (Array.isArray(v)) { const l = v.map((x) => (x && typeof x === 'object' ? label(x) ?? x.id : x)).filter((x) => x != null && x !== '').map(String); if (l.length) out[k] = l.slice(0, 100) }
    else { const n = label(v); if (n != null) out[k] = n; else if (deep < 1) for (const q of Object.keys(v).slice(0, 30)) put(`${k}.${q}`, v[q], deep + 1) }
  }
  for (const k of Object.keys(o).slice(0, 200)) put(k, o[k], 0)
  return out
}
const nice = (k: string) => { const t = k.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_.-]+/g, ' ').trim().toLowerCase(); return (t[0]?.toUpperCase() || '') + t.slice(1) }
const TIMEY = /(_at|_on|date|time|created|updated|modified|expires?)$/i
const REAL = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/
export function fromList(a: Ask, l: any[], title: string, more: Partial<Haul> = {}): Haul {
  if (l.length && l.every(Array.isArray)) return fromGrid(a, gridOf(l.map((r: any[]) => r.map((c) => (c == null ? '' : String(c)))), a.known), title, more)
  const recs = l.slice(0, MAX_ROWS).map((x) => (plainObj(x) ? flat(x) : { value: x as Raw }))
  if (!recs.length) throw new FeedErr('feed_empty')
  const keys = new Set<string>()
  for (const r of recs.slice(0, 2000)) for (const k in r) keys.add(k)
  const names = [...keys].slice(0, 80), some = recs.slice(0, 2000)
  const guess = names.map((k) => {
    const v = some.map((r) => r[k]).filter((x) => x != null && x !== '')
    if (v.some(Array.isArray)) return { type: 'multi' as PropType }
    if (v.every((x) => typeof x === 'boolean')) return { type: 'checkbox' as PropType }
    if (v.every((x) => typeof x === 'number')) return { type: (TIMEY.test(k) && v.every((x) => (x as number) > 9e8 && ((x as number) < 4e9 || ((x as number) > 9e11 && (x as number) < 4e12))) ? 'date' : 'number') as PropType }
    if (v.every((x) => typeof x === 'string' && REAL.test(x))) return { type: 'date' as PropType }
    return guessColumn(k, v.map((x) => textOf(x, a.ar)))
  })
  const many = (i: number) => some.filter((r) => r[names[i]] != null).length > some.length * 0.6
  const want = ['title', 'name', 'subject', 'summary', 'headline', 'label', 'full_name', 'displayName', 'display_name', 'الاسم', 'العنوان'].map((n) => names.findIndex((k, i) => k.toLowerCase() === n.toLowerCase() && many(i))).find((i) => i >= 0)
  const t = want ?? Math.max(0, guess.findIndex((g, i) => ['text', 'select', 'email', 'url'].includes(g.type) && many(i)))
  const ids = names.filter((k) => { const v = recs.map((r) => r[k]); return v.every((x) => (typeof x === 'string' && x && x.length <= 300) || typeof x === 'number') && new Set(v.map(String)).size === v.length })
  const id = a.conf.id === undefined ? ids.find((n) => IDS.test(n)) || '' : a.conf.id, seen = new Map<string, number>()
  const fields = names.map((k, i): Field => ({ key: k, name: [nice(k), nice(k)], type: i === t ? 'title' : guess[i].type, can: ANY, ...('order' in guess[i] ? { order: (guess[i] as any).order } : {}), ...(i !== t && guess[i].type === 'text' && some.some((r) => String(r[k] ?? '').length > 200) ? { low: true } : {}) }))
  const rows = recs.map((r, n): Rec => { let key = id ? String(r[id] ?? '') || 'row ' + n : ''; if (id) { const c = (seen.get(key) || 0) + 1; seen.set(key, c); if (c > 1) key += ' #' + c } return { key: key.slice(0, 400), v: r } })
  return { title, fields, rows, all: true, loose: !id || !names.includes(id), ordered: true, sparse: true, cut: l.length > MAX_ROWS, ids, id, ...more }
}

/* ---------- reading ---------- */
async function readLink(a: Ask, plainOnly = false): Promise<Haul> {
  const { url, open, google } = plainOnly ? { url: webUrl(a.conf.url).href, open: webUrl(a.conf.url).href, google: false } : sheetUrl(a.conf.url!)
  const t = a.key.token, h = a.conf.header
  const headers: Record<string, string> = { accept: plainOnly ? 'application/json, text/csv;q=.8, */*;q=.5' : 'text/csv, */*;q=.8', ...(t ? { [h || 'authorization']: h || /\s/.test(t) ? t : 'Bearer ' + t } : {}) }
  const get = async (u: string) => { try { return await ask(u, { headers }) } catch (e: any) { throw google && ['feed_auth', 'feed_none', 'feed_refused'].includes(e.code) ? new FeedErr(e.code === 'feed_none' ? 'feed_none' : 'sheet_private') : e } }
  const r = await get(url), b = r.body, title = fileName(r)
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feed-')), f = path.join(dir, 'a.xlsx')
    try {
      fs.writeFileSync(f, b)
      const s = (() => { try { return readXlsx(f).filter((x) => x.head.length) } catch { throw new FeedErr('feed_format') } })()
      const one = s.find((x) => x.name === a.conf.tab) || (a.known ? null : s[0])
      if (!one) throw new FeedErr(s.length ? 'feed_tab' : 'feed_empty')
      return fromGrid(a, { head: one.head, rows: one.rows }, title || one.name, { link: open, tabs: s.map((x) => x.name), tab: one.name })
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  }
  const text = decodeText(b), start = text.replace(/^\ufeff/, '').trimStart()
  if (/^<(!doctype|html|head|body)/i.test(start)) throw new FeedErr(google ? 'sheet_private' : 'feed_format')
  if (/^[[{]/.test(start)) {
    let j: any
    try { j = JSON.parse(start) } catch { throw new FeedErr('feed_format') }
    const l = listIn(j)
    if (!l) throw new FeedErr('feed_format')
    // Long lists come in parts. The next part must be at the same address, because the key goes along.
    const home = new URL(r.url).host, been = new Set([r.url])
    const after = (q: any, x: Got): string | null => { const n = nextLink(x.headers) || [q?.next, q?.next_url, q?.next_page_url, q?.links?.next, q?.links?.next?.href, q?._links?.next?.href, q?.paging?.next, q?.pagination?.next, q?.meta?.next, q?.['@odata.nextLink']].find((v) => typeof v === 'string' && /^(https?:|\/|\?)/.test(v)); try { const u = n ? new URL(n, x.url) : null; return u && u.host === home && !been.has(u.href) ? u.href : null } catch { return null } }
    let next = after(j, r)
    for (let n = 0; next && !a.peek && n < 200 && l.length < MAX_ROWS && !a.stopped?.(); n++) {
      been.add(next)
      const x = await get(next)
      let q: any
      try { q = JSON.parse(x.body.toString('utf8')) } catch { break }
      const p = listIn(q)
      if (!p?.length) break
      l.push(...p); a.step?.(l.length)
      next = after(q, x)
    }
    return fromList(a, l, title || new URL(url).hostname, { link: plainOnly ? undefined : open, more: !!next })
  }
  if (b.includes(0)) throw new FeedErr('feed_format')
  const all = readCsv(text)
  if (!all.length) throw new FeedErr('feed_empty')
  return fromGrid(a, gridOf(all, a.known), title || (google ? 'Google Sheets' : new URL(url).hostname), { link: plainOnly ? undefined : open })
}
const token = (k: any) => (k?.token ? { token: String(k.token).trim().slice(0, 4000) } : {})
export const sheet: Source = {
  read: (a) => readLink(a),
  clean: (c) => { sheetUrl(String(c.url || '')); return { conf: { url: String(c.url).trim().slice(0, 3000), ...(c.tab ? { tab: String(c.tab).slice(0, 200) } : {}), ...(typeof c.id === 'string' ? { id: c.id.slice(0, 200) } : {}) }, key: {} } },
}
export const json: Source = {
  read: (a) => readLink(a, true),
  clean: (c, k) => { const u = webUrl(c.url); if (c.header && !/^[\w-]{1,60}$/.test(c.header)) throw new FeedErr('feed_header'); return { conf: { url: u.href.slice(0, 3000), ...(c.header ? { header: c.header } : {}), ...(typeof c.id === 'string' ? { id: c.id.slice(0, 200) } : {}) }, key: token(k) } },
}
