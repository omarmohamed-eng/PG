// Straight from Notion with a key: the only way that brings formulas, views, filters, templates and two-way relations.
import type { Action, AggFn, Color, FilterGroup, FilterLeaf, GroupBy, Prop, ViewCfg, ViewType } from '../../shared/types.ts'
import { B, bid, cleanDoc, N, T, type J, type TextType } from '../../shared/schema.ts'
import { embedKind, extKind, langOf, notionColor } from '../../shared/html2blocks.ts'
import { statusGroup } from '../../shared/guess.ts'
import { addMonths, DAY, startOfDay, wallDay } from '../../shared/dates.ts'
import { safeFetch } from '../rpc.ts'
import { col, pause, type Book, type Item, type NewV } from './book.ts'
import { coverOf, fetchFile, hexOf, iconOf, notionIcon } from './files.ts'
import { features } from './html.ts'

const BASE = () => (process.env.NOTION_URL || 'https://api.notion.com/v1').replace(/\/$/, '')
const VERSION = '2026-03-11'
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
export const nid = (s: string) => String(s || '').replace(/-/g, '').toLowerCase()

export class Api {
  token: string
  stopped: () => boolean
  calls = 0
  private next = 0
  private low = +(process.env.NOTION_GAP || 100)
  private gap = this.low
  constructor(token: string, stopped: () => boolean = () => false) { this.token = token; this.stopped = stopped }
  async call(path: string, body?: any): Promise<any> {
    for (let i = 0; ; i++) {
      if (this.stopped()) throw new Error('stopped')
      // Notion allows only so many questions a minute.
      const at = Math.max(Date.now(), this.next)
      this.next = at + this.gap
      if (at > Date.now()) await sleep(at - Date.now())
      this.calls++
      let r
      try { r = await safeFetch(BASE() + path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + this.token, 'notion-version': VERSION, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, max: 5e7, ms: 60000 }) } catch (e: any) { if (e.status || i >= 4) throw e.status ? e : new Error('notion_down'); await sleep(800 * 2 ** i); continue }
      let j: any = null
      try { j = JSON.parse(r.body.toString('utf8')) } catch { /* not JSON: an error page */ }
      if (r.status === 200 && j) { this.gap = Math.max(this.low, this.gap - 1); return j }
      if ((r.status === 429 || r.status >= 500) && i < 8) {
        if (r.status === 429) this.gap = Math.min(1000, Math.max(this.low * 3.4, this.gap * 1.5))
        const s = +(j?.additional_data?.retry_after ?? r.headers.get('retry-after') ?? NaN)
        const ms = Math.min(120, Math.max(0.3, Number.isFinite(s) ? s : 0.6 * 2 ** i)) * 1000
        this.next = Math.max(this.next, Date.now() + ms)
        continue
      }
      throw Object.assign(new Error(r.status === 401 ? 'notion_key' : r.status === 403 ? 'notion_rights' : r.status === 404 ? 'notion_missing' : 'notion_' + (j?.code || r.status)), { http: r.status })
    }
  }
  /** Every page of a list that comes in parts. */
  async all(path: string, body?: any, max = 100000): Promise<any[]> {
    const out: any[] = []
    let cur: string | null = null
    do {
      const r: any = body ? await this.call(path, { ...body, page_size: 100, ...(cur ? { start_cursor: cur } : {}) }) : await this.call(`${path}${path.includes('?') ? '&' : '?'}page_size=100${cur ? '&start_cursor=' + encodeURIComponent(cur) : ''}`)
      out.push(...(r.results || r.templates || []))
      cur = r.has_more ? r.next_cursor : null
    } while (cur && out.length < max)
    return out
  }
}
const each = async <X>(list: X[], n: number, f: (x: X) => Promise<any>) => { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await f(list[i++]) })) }

const words = (rt: any) => (Array.isArray(rt) ? rt : []).map((x) => x.plain_text ?? x.text?.content ?? '').join('')
/** Databases carry their name themselves; a page keeps it in whichever of its columns is the title. */
const titleOf = (p: any) => (Array.isArray(p.title) ? words(p.title) : words((Object.values(p.properties || {}) as any[]).find((x) => x.type === 'title')?.title) || p.name || '').replace(/\s*\n\s*/g, ' ').trim()
const plainIcon = (i: any): any => (!i ? null : i.type === 'emoji' ? { t: 'emoji', v: i.emoji } : i.type === 'icon' ? notionIcon(i.icon?.name || '', i.icon?.color) : i.type === 'external' ? iconOf(i.external?.url || '') : null)

/** What the key can open, as a list the person picks from. */
export async function lookNotion(api: Api): Promise<{ name: string; items: { id: string; title: string; icon: any; kind: 'page' | 'db'; up: string | null; et: number }[]; more: boolean }> {
  const me = await api.call('/users/me')
  const found = await api.all('/search', { sort: { direction: 'descending', timestamp: 'last_edited_time' } }, 10000)
  const src = new Map<string, any>()
  for (const x of found) if (!x.in_trash && !x.archived) src.set(nid(x.id), x)
  // Notion lists a database by its source; what people know is the database around it.
  const dbOf = new Map<string, string>()
  for (const x of src.values()) if (x.object === 'data_source') dbOf.set(nid(x.id), nid(x.parent?.database_id || x.id))
  const at = new Map<string, any>()
  const up = (p: any): string | null => { const t = p?.type; return t === 'page_id' ? nid(p.page_id) : t === 'data_source_id' ? dbOf.get(nid(p.data_source_id)) || nid(p.database_id || p.data_source_id) : t === 'database_id' ? nid(p.database_id) : t === 'block_id' ? 'b:' + nid(p.block_id) : null }
  for (const x of src.values()) {
    if (x.object === 'data_source') { const id = dbOf.get(nid(x.id))!; if (!at.has(id)) at.set(id, { id, title: titleOf(x), icon: plainIcon(x.icon), kind: 'db', up: up(x.database_parent), et: Date.parse(x.last_edited_time) || 0 }) } else if (x.object === 'database') { const id = nid(x.id); at.set(id, { id, title: titleOf(x), icon: plainIcon(x.icon), kind: 'db', up: up(x.parent), et: Date.parse(x.last_edited_time) || 0 }) } else if (!['data_source_id', 'database_id'].includes(x.parent?.type)) at.set(nid(x.id), { id: nid(x.id), title: titleOf(x), icon: plainIcon(x.icon), kind: 'page', up: up(x.parent), et: Date.parse(x.last_edited_time) || 0 })
  }
  // Pages inside a column or a toggle name that block; the page around it takes a few more questions.
  const block = new Map<string, string | null>()
  let left = 200
  for (const x of at.values()) for (let n = 0; x.up?.startsWith('b:') && n < 12; n++) {
    const id = x.up.slice(2)
    if (!block.has(id)) { if (left-- <= 0) { x.up = null; break } try { block.set(id, up((await api.call('/blocks/' + id)).parent)) } catch (e: any) { if (e.message === 'stopped') throw e; block.set(id, null) } }
    x.up = block.get(id)!
  }
  const items = [...at.values()].map((x) => ({ ...x, icon: typeof x.icon === 'function' ? null : x.icon, up: x.up && at.has(x.up) ? x.up : null }))
  return { name: me.bot?.workspace_name || me.name || 'Notion', items, more: found.length >= 10000 }
}

const TYPE: Record<string, Prop['type']> = { title: 'title', rich_text: 'text', number: 'number', select: 'select', multi_select: 'multi', status: 'status', date: 'date', people: 'person', files: 'files', checkbox: 'checkbox', url: 'url', email: 'email', phone_number: 'phone', formula: 'formula', relation: 'relation', rollup: 'rollup', created_time: 'created_time', created_by: 'created_by', last_edited_time: 'edited_time', last_edited_by: 'edited_by', unique_id: 'uid', button: 'button', place: 'place', location: 'place', verification: 'verification' }
const NUM: Record<string, string> = { number: 'number', number_with_commas: 'commas', percent: 'percent', dollar: 'usd', euro: 'eur', pound: 'gbp', lira: 'try', rupee: 'inr', dirham: 'aed', riyal: 'sar' }
const AGG: Record<string, AggFn> = { count: 'count_all', count_all: 'count_all', count_values: 'count_values', unique: 'count_unique', count_unique_values: 'count_unique', show_unique: 'show_unique', empty: 'count_empty', count_empty: 'count_empty', not_empty: 'count_not_empty', count_not_empty: 'count_not_empty', percent_empty: 'percent_empty', percent_not_empty: 'percent_not_empty', sum: 'sum', average: 'average', median: 'median', min: 'min', max: 'max', range: 'range', earliest_date: 'earliest', latest_date: 'latest', date_range: 'date_range', checked: 'checked', unchecked: 'unchecked', percent_checked: 'percent_checked', percent_unchecked: 'percent_unchecked', count_per_group: 'count_values', percent_per_group: 'percent_not_empty', show_original: 'show_original' }
const color = (c: any): Color => (notionColor(String(c || '')) as Color) || 'default'
const pid = (s: any) => { try { return decodeURIComponent(String(s ?? '')) } catch { return String(s) } }
/** Notion gives times with a zone; pages here keep the time on the wall. */
const wall = (s: string) => (s.length > 10 ? s.slice(0, 16) : s)

export async function readNotion(b: Book, api: Api, pick: string[], step: (n: number, of: number) => void) {
  type Task = { kind: 'page' | 'db'; id: string; up: string | null; got?: any; tpl?: boolean; props?: Map<string, Prop> }
  const queue: Task[] = pick.map((x) => { const [k, id] = x.split(':'); return { kind: k === 'db' ? 'db' as const : 'page' as const, id: nid(id), up: null } })
  /** Databases go by two names: the block on the page and the source of its rows. */
  const same = new Map<string, string>()
  const props = new Map<string, Map<string, Prop>>()
  const linked = new Map<string, { key: string; views: NewV[] } | null>()
  const files = new Map<string, any>()
  const later: (() => void)[] = []
  const inside = new Set<string>()
  const keyOf = (id: string) => 'n:' + (same.get(nid(id)) || nid(id))
  let done = 0
  try { for (const u of await api.all('/users')) if (u.type === 'person') b.person(u.name || '', u.person?.email || '', nid(u.id)) } catch (e: any) { if (e.message === 'stopped') throw e }
  for (const p of b.people.values()) p.n = 0
  const person = (u: any): string => b.person(u.name || u.person?.email || 'Notion', u.person?.email || '', nid(u.id))

  while (queue.length) {
    // Databases first, so that rows and relations find them.
    queue.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'db' ? -1 : 1))
    const some = queue[0].kind === 'db' ? [queue.shift()!] : queue.splice(0, 4)
    await each(some, 4, async (t) => {
      try { await (t.kind === 'db' ? readDb(t) : readPage(t)) } catch (e: any) {
        if (e.message === 'stopped' || e.message === 'notion_key' || e.message === 'notion_down') throw e
        b.note('unread', t.got ? titleOf(t.got) : t.id)
      }
      done++
    })
    step(done, done + queue.length)
    await pause()
  }
  for (const f of later) f()
  for (const i of b.items.values()) if (i.db) { const m = props.get(i.key); if (m) { const rows = [...b.items.values()].filter((x) => x.up === i.key); features(i, rows) } }

  async function file(f: any, page: string | null, name = ''): Promise<any> {
    const kind = f?.type, url: string = f?.[kind]?.url || ''
    if (!url) return null
    if (kind === 'external') return { url, name: name || f.name || safeName(url) }
    if (files.has(url)) return files.get(url)
    const n = name || f.name || safeName(url)
    const s = await fetchFile(b, url, n, page, 5e8)
    if (!s) b.note('file', n)
    const r = s && { url: s.url, name: s.name, size: s.size, mime: s.mime }
    files.set(url, r)
    return r
  }
  async function icon(i: any, page: string | null) { if (!i) return null; if (i.type === 'file' || i.type === 'custom_emoji') { const r = i.type === 'file' ? await file(i, page, 'icon.png') : await file({ type: 'file', file: { url: i.custom_emoji?.url } }, page, (i.custom_emoji?.name || 'emoji') + '.png'); return r ? { t: 'img', v: r.url } : null } return plainIcon(i) }
  async function cover(c: any, page: string | null): Promise<any> { if (!c) return null; if (c.type === 'external') return coverOf(c.external?.url || '', undefined); const r = await file(c, page, 'cover.jpg'); return r ? { t: 'img', v: r.url } : null }

  async function readPage(t: Task) {
    const key = 'n:' + t.id
    if (b.items.has(key)) { const i = b.items.get(key)!; if (!i.up && t.up && t.up !== key) i.up = t.up; return }
    const p = t.got || await api.call('/pages/' + t.id)
    if (p.in_trash || p.archived) return
    const it = b.add({ key, kind: 'page', up: t.up, title: titleOf(p), tpl: t.tpl, ct: Date.parse(p.created_time) || undefined, et: Date.parse(p.last_edited_time) || undefined, by: p.created_by ? b.uidOf(person(p.created_by)) : undefined, ...(p.is_locked ? { opt: { lock: true } } : {}) })
    it.icon = await icon(p.icon, it.id)
    it.cover = await cover(p.cover, it.id)
    if (t.props) await values(it, p, t.props)
    else if (!t.up && ['data_source_id', 'database_id'].includes(p.parent?.type)) {
      // A row brought over on its own keeps its values as lines above the text.
      const m = await api.call('/data_sources/' + (p.parent.data_source_id || p.parent.database_id)).catch(() => null)
      if (m) b.note('row_alone', it.title)
    }
    const bs = await tree(t.id, it)
    it.body = () => cleanDoc(blocks(bs, it)).content || []
  }

  /** All blocks under one, with what sits inside them, and everything they point at put in the queue. */
  async function tree(id: string, host: Item, depth = 0): Promise<any[]> {
    if (depth > 40) return []
    const list = await api.all(`/blocks/${id}/children`)
    await each(list, 4, async (x) => {
      const v = x[x.type] || {}
      if (x.type === 'child_page') { queue.push({ kind: 'page', id: nid(x.id), up: host.kind === 'sync' ? host.up : host.key }); inside.add(nid(x.id)); return }
      if (x.type === 'child_database') { queue.push({ kind: 'db', id: nid(x.id), up: host.kind === 'sync' ? host.up : host.key }); return }
      if (['image', 'video', 'audio', 'pdf', 'file'].includes(x.type)) x.saved = await file(v, host.id, v.name)
      if (x.type === 'embed' && v.type === 'file_upload') x.saved = await file({ type: 'file', file: v.file }, host.id, 'embed.html')
      if (x.type === 'callout' || x.type === 'tab') x.pic = await icon(v.icon, host.id)
      for (const r of [v.rich_text, v.caption]) for (const m of r || []) if (m.type === 'mention' && m.mention?.type === 'custom_emoji') m.saved = await file({ type: 'file', file: { url: m.mention.custom_emoji?.url } }, host.id, (m.mention.custom_emoji?.name || 'emoji') + '.png')
      if (x.type === 'synced_block') {
        const from = v.synced_from?.block_id ? nid(v.synced_from.block_id) : nid(x.id), key = 's:' + from
        x.sync = key
        if (b.items.has(key)) return
        const s = b.add({ key, kind: 'sync', up: host.kind === 'sync' ? host.up : host.key, title: '' })
        try { const k = await tree(from, s, depth + 1); s.body = () => { const o = cleanDoc(blocks(k, s)).content || []; return o.length ? o : [B('p')] } } catch (e: any) { if (e.message === 'stopped') throw e; b.items.delete(key); x.sync = null; if (x.has_children) x.kids = await tree(x.id, host, depth + 1); else b.note('sync', host.title) }
        return
      }
      if (x.type === 'meeting_notes' || x.type === 'transcription') { x.kids = []; for (const k of ['summary_block_id', 'notes_block_id', 'transcript_block_id']) if (v.children?.[k]) x.kids.push({ part: k.split('_')[0], kids: await tree(v.children[k], host, depth + 1).catch(() => []) }); return }
      if (x.type === 'unsupported') b.note('block', String(v.block_type || 'other'))
      if (x.has_children) x.kids = await tree(x.id, host, depth + 1)
    })
    return list
  }

  async function readDb(t: Task) {
    const key0 = keyOf(t.id)
    if (b.items.has(key0)) { const i = b.items.get(key0)!; if (!i.up && t.up) i.up = t.up; return }
    let d: any, solo: any = null
    try { d = await api.call('/databases/' + t.id) } catch (e: any) { if (e.http !== 404 && e.http !== 400) throw e; solo = await api.call('/data_sources/' + t.id); d = { ...solo, data_sources: [{ id: solo.id, name: titleOf(solo) }], is_inline: false } }
    if (d.in_trash || d.archived) return
    const home = t.up
    const views: any[] = []
    try { for (const v of await api.all(`/views?database_id=${t.id}`)) views.push(v.type ? v : await api.call('/views/' + v.id)) } catch (e: any) { if (e.message === 'stopped') throw e; b.note('views', titleOf(d)) }
    const list = d.data_sources || []
    let first: Item | null = null
    for (const [n, s] of list.entries()) {
      const id = nid(s.id)
      const ds = solo && n === 0 ? solo : await api.call('/data_sources/' + id)
      const own = nid(ds.parent?.database_id || t.id)
      if (own !== t.id && !solo) {
        // A view of a database that lives on another page.
        same.set(id, own)
        if (!b.items.has('n:' + own) && !queue.some((q) => q.id === own) && !linked.has(own)) queue.push({ kind: 'db', id: own, up: null })
        if (n === 0) linked.set(t.id, null)
        later.push(() => { const m = props.get('n:' + own); if (!m) { b.note('linked', titleOf(d)); return } const l = linked.get(t.id) || { key: 'n:' + own, views: [] }; l.views.push(...toViews(views.filter((v) => nid(v.data_source_id) === id), m, 'n:' + own)); linked.set(t.id, l) })
        continue
      }
      same.set(id, n ? id : t.id)
      const key = 'n:' + (n ? id : t.id)
      const it = b.add({ key, kind: 'db', up: home, title: (n ? s.name || titleOf(ds) : titleOf(d) || titleOf(ds)), ct: Date.parse(d.created_time) || undefined, et: Date.parse(d.last_edited_time) || undefined, db: { props: [], settings: { ...(d.is_inline ? { inline: true } : {}), ...(words(d.description) ? { desc: words(d.description).slice(0, 2000) } : {}), ...(d.is_locked ? { locked: true } : {}) }, views: [] } })
      it.icon = await icon(d.icon, it.id); it.cover = await cover(d.cover, it.id)
      first ||= it
      const map = columns(it, ds)
      props.set(key, map)
      const rows = await api.all(`/data_sources/${id}/query`, {})
      for (const r of rows) if (r.object === 'page') queue.push({ kind: 'page', id: nid(r.id), up: key, got: r, props: map })
      // A row Notion lists newest first; here they keep that order.
      try { for (const x of await api.all(`/data_sources/${id}/templates`)) { queue.push({ kind: 'page', id: nid(x.id), up: key, tpl: true, props: map }); if (x.is_default) later.push(() => { const k = b.items.get('n:' + nid(x.id)); if (k) it.db!.settings.defTpl = k.id }) } } catch (e: any) { if (e.message === 'stopped') throw e }
      const mine = views.filter((v) => !v.dashboard_view_id && (nid(v.data_source_id) === id || (n === 0 && (v.type === 'dashboard' || !v.data_source_id))))
      later.push(() => { it.db!.views = toViews([...mine, ...views.filter((v) => v.dashboard_view_id && mine.some((m) => nid(m.id) === nid(v.dashboard_view_id)))], map, key) })
    }
  }

  function columns(it: Item, ds: any): Map<string, Prop> {
    const m = new Map<string, Prop>(), db = it.db!
    for (const [name, x] of Object.entries(ds.properties || {}) as [string, any][]) {
      const type = TYPE[x.type] || 'text', v = x[x.type] || {}
      const p = col(type, name, x.description ? { desc: String(x.description).slice(0, 500) } : {})
      if (type === 'title') db.props.unshift(p); else db.props.push(p)
      m.set(pid(x.id), p); m.set('name:' + name, p)
      if (!TYPE[x.type]) b.note('column', `${it.title}: ${name}`)
      const opt = (o: any) => { const n = { id: bid().slice(0, 6) + bid().slice(0, 4), name: String(o.name || '').slice(0, 200), color: color(o.color) }; m.set(`opt:${p.id}:${o.id}`, { id: n.id } as any); m.set(`opt:${p.id}:${o.name}`, { id: n.id } as any); return n }
      if (type === 'select' || type === 'multi') p.opts = (v.options || []).map(opt)
      if (type === 'status') { const g = new Map<string, any>(); (v.groups || []).forEach((q: any, i: number, l: any[]) => { for (const o of q.option_ids || []) g.set(o, /to.?do/i.test(q.name) ? 'todo' : /progress/i.test(q.name) ? 'doing' : /complete|done/i.test(q.name) ? 'done' : l.length === 3 ? ['todo', 'doing', 'done'][i] : statusGroup(q.name)) }); p.opts = (v.options || []).map((o: any) => ({ ...opt(o), group: g.get(o.id) || statusGroup(o.name) })) }
      if (type === 'number') p.num = { fmt: NUM[v.format] || v.format || 'number' }
      if (type === 'uid' && v.prefix) p.uid = { prefix: v.prefix }
      if (type === 'button') { p.button = { label: name, actions: [] }; b.note('button', `${it.title}: ${name}`) }
      if (type === 'formula') p.formula = { src: String(v.expression || '').replace(/\{\{notion:block_property:([^:}]+):[^}]*\}\}/g, (_, id) => { const q = (Object.entries(ds.properties) as [string, any][]).find(([, y]) => pid(y.id) === pid(id)); return q ? `prop("${q[0].replace(/"/g, '\\"')}")` : '""' }) }
      if (type === 'relation') {
        p.relation = { db: keyOf(v.data_source_id || v.database_id || ''), ...(v.limit === 1 || v.limit === 'one_page' ? { limit: 1 as const } : {}) }
        later.push(() => {
          const far = v.data_source_id || v.database_id || ''
          p.relation!.db = keyOf(far)
          const t = props.get(p.relation!.db)
          const back = t && v.type === 'dual_property' && (t.get(pid(v.dual_property?.synced_property_id)) || t.get('name:' + v.dual_property?.synced_property_name))
          if (back) p.relation!.back = back.id
        })
      }
      if (type === 'rollup') later.push(() => {
        const rel = m.get(pid(v.relation_property_id)) || m.get('name:' + v.relation_property_name), t = rel?.relation && props.get(rel.relation.db), far = t && (t.get(pid(v.rollup_property_id)) || t.get('name:' + v.rollup_property_name))
        if (rel && far) p.rollup = { rel: rel.id, prop: far.id, fn: AGG[v.function] || 'show_original' }; else { p.type = 'text'; b.note('rollup', `${it.title}: ${name}`) }
      })
    }
    if (!db.props.some((p) => p.type === 'title')) db.props.unshift(col('title', 'Name'))
    return m
  }
  async function values(it: Item, p: any, m: Map<string, Prop>) {
    const vals: Record<string, any> = (it.vals = {})
    const one = (q: Prop, o: any) => (m.get(`opt:${q.id}:${o.id}`) || m.get(`opt:${q.id}:${o.name}`))?.id
    for (const [name, x] of Object.entries(p.properties || {}) as [string, any][]) {
      const q = m.get(pid(x.id)) || m.get('name:' + name)
      if (!q) continue
      let v = x[x.type]
      if (v == null) continue
      switch (x.type) {
        case 'rich_text': { const t = words(v); if (t) vals[q.id] = t; break }
        case 'number': case 'checkbox': case 'url': case 'email': case 'phone_number': vals[q.id] = v; break
        case 'select': case 'status': { const o = one(q, v); if (o) vals[q.id] = o; break }
        case 'multi_select': vals[q.id] = v.map((o: any) => one(q, o)).filter(Boolean); break
        case 'date': vals[q.id] = { s: wall(v.start), ...(v.end ? { e: wall(v.end) } : {}) }; break
        case 'people': if (v.length) (it.who ||= {})[q.id] = v.filter((u: any) => u.object !== 'group').map(person); break
        case 'files': { const l: any[] = []; for (const f of v) { const r = await file(f, it.id, f.name); if (r) l.push(r) } if (l.length) vals[q.id] = l; break }
        case 'relation': {
          if (x.has_more) { try { v = (await api.all(`/pages/${nid(p.id)}/properties/${encodeURIComponent(x.id)}`)).map((r: any) => r.relation).filter(Boolean) } catch (e: any) { if (e.message === 'stopped') throw e } }
          if (v.length) (it.rel ||= {})[q.id] = v.map((r: any) => 'n:' + nid(r.id))
          break
        }
        case 'unique_id': it.num = v.number ?? null; break
        case 'place': case 'location': if (v.lat != null && v.lon != null) vals[q.id] = { name: v.name || v.address || `${v.lat}, ${v.lon}`, ...(v.address ? { addr: v.address } : {}), lat: +v.lat, lon: +v.lon }; break
        case 'verification': if (v.state === 'verified' && v.verified_by) { const u = b.uidOf(person(v.verified_by)); if (u) it.verify = { by: u, at: Date.parse(v.date?.start) || Date.now(), until: v.date?.end ? Date.parse(v.date.end) : null } } break
      }
    }
  }

  /* ---------- views ---------- */
  function toViews(list: any[], m: Map<string, Prop>, dbKey: string): NewV[] {
    const out: NewV[] = []
    for (const v of list) {
      try {
        const type = (['table', 'board', 'list', 'gallery', 'calendar', 'timeline', 'chart', 'form', 'map', 'feed', 'dashboard'].includes(v.type) ? v.type : 'table') as ViewType
        if (type !== v.type) b.note('view', `${v.name || v.type}`)
        const other = v.data_source_id ? keyOf(v.data_source_id) : dbKey, mm = other === dbKey ? m : props.get(other) || m
        out.push({ type, name: v.name || '', icon: plainIcon(v.icon), key: 'v:' + nid(v.id), ...(v.dashboard_view_id ? { dash: 'v:' + nid(v.dashboard_view_id) } : {}), ...(other !== dbKey ? { db: other } : {}), cfg: viewCfg(v, type, mm) })
      } catch { b.note('view', v.name || v.type) }
    }
    return out
  }
  function viewCfg(v: any, type: ViewType, m: Map<string, Prop>): ViewCfg {
    const c = v.configuration?.[v.type] && typeof v.configuration[v.type] === 'object' ? { ...v.configuration, ...v.configuration[v.type] } : v.configuration || {}
    const by = (id: any): Prop | undefined => (id == null ? undefined : m.get(pid(id)) || m.get('name:' + id) || (/^(created_time|last_edited_time)$/.test(id) ? [...m.values()].find((p) => p.type === (id === 'created_time' ? 'created_time' : 'edited_time')) : undefined))
    const cfg: ViewCfg = {}
    const f = v.filter && filterOf(v.filter, by, m)
    if (f?.items.length) cfg.filter = f
    const quick: FilterLeaf[] = []
    for (const [k, x] of Object.entries(v.quick_filters || {}) as [string, any][]) { const g = filterOf({ property: k, ...(x || {}) }, by, m); const l = g?.items[0]; if (l && 'p' in l) quick.push(l); else if (by(k)) quick.push({ p: by(k)!.id, c: by(k)!.type === 'checkbox' ? 'checked' : by(k)!.type === 'date' ? 'rel' : 'in' }) }
    if (quick.length) cfg.quick = quick
    const sorts = (v.sorts || []).map((s: any) => { const p = by(s.property ?? s.timestamp); return p && { p: p.id, d: s.direction === 'descending' ? 'desc' as const : 'asc' as const } }).filter(Boolean)
    if (sorts.length) cfg.sorts = sorts
    const seen: any[] = Array.isArray(c.properties) ? c.properties : []
    if (seen.length) {
      const known = seen.map((s) => ({ s, p: by(s.property_id ?? s.property_name) })).filter((x) => x.p)
      const all = [...new Set([...m.values()].filter((p) => p.type))]
      cfg.order = known.map((x) => x.p!.id)
      const off = known.filter((x) => x.s.visible === false).map((x) => x.p!), miss = all.filter((p) => !known.some((x) => x.p === p) && p.type !== 'title')
      if (type === 'table') { const h = [...off, ...miss].filter((p) => p.type !== 'title').map((p) => p.id); if (h.length) cfg.hidden = h } else { cfg.shown = known.filter((x) => x.s.visible !== false && x.p!.type !== 'title').map((x) => x.p!.id); if (known.some((x) => x.p!.type === 'title' && x.s.visible === false)) cfg.showTitle = false }
      const w = known.filter((x) => x.s.width).map((x) => [x.p!.id, Math.max(60, Math.min(900, Math.round(x.s.width)))])
      if (w.length) cfg.widths = Object.fromEntries(w)
      const wr = known.filter((x) => x.s.wrap != null)
      if (wr.length) cfg.wrap = Object.fromEntries(wr.map((x) => [x.p!.id, !!x.s.wrap]))
    }
    if (c.wrap_cells != null) cfg.wrap = !!c.wrap_cells
    if (c.show_vertical_lines === false) cfg.lines = false
    if (c.frozen_column_index != null && c.frozen_column_index >= 0) cfg.frozen = c.frozen_column_index + 1
    const g = groupOf(c.group_by, by, m), s = groupOf(c.sub_group_by, by, m)
    if (g) cfg.group = g
    if (s) cfg.sub = s
    if (c.cover) { const p = c.cover.type === 'property' && by(c.cover.property_id ?? c.cover.property); cfg.cover = { from: p ? 'prop' : c.cover.type === 'page_content' ? 'content' : c.cover.type === 'page_cover' ? 'cover' : 'none', ...(p ? { p: p.id } : {}), size: ({ small: 's', medium: 'm', large: 'l' } as any)[c.cover_size] || 'm', ...(c.cover_aspect === 'contain' ? { fit: true } : {}) } }
    if (c.subtasks) { cfg.subItems = c.subtasks.display_mode === 'disabled' ? 'off' : c.subtasks.display_mode === 'flattened' ? 'flat' : c.subtasks.display_mode === 'hidden' ? 'parents' : 'nested' }
    const d = by(c.date_property_id), e = by(c.end_date_property_id)
    if (d) cfg.dateProp = d.id
    if (e && e !== d) cfg.endProp = e.id
    if (type === 'calendar') { if (c.view_range) cfg.calMode = c.view_range === 'week' ? 'week' : 'month'; if (c.show_weekends === false) cfg.weekends = false }
    if (type === 'timeline') { const z = c.preference?.zoom_level; if (z) cfg.zoom = ({ hours: 'hours', day: 'day', week: 'week', bi_week: 'biweek', month: 'month', quarter: 'quarter', year: 'year', '5_years': 'year' } as any)[z] || 'month'; if (c.show_table != null) cfg.tlTable = !!c.show_table; const a = by(c.arrows_by?.property_id); if (a) cfg.arrows = a.id }
    if (type === 'map') { const p = by(c.map_by ?? c.map_by_property_id); if (p) cfg.place = p.id }
    if (type === 'chart') cfg.chart = {
      kind: c.chart_type || 'column', x: groupOf(c.x_axis, by, m) || undefined, split: groupOf(c.stack_by, by, m) || undefined,
      y: ((y) => { const p = by(y?.property_id); return { fn: AGG[y?.aggregator] || 'count_all', ...(p ? { p: p.id } : {}) } })(c.chart_type === 'number' ? c.value || c.y_axis : c.y_axis),
      height: ({ small: 's', medium: 'm', large: 'l', extra_large: 'xl' } as any)[c.height] || 'm', ...(c.smooth_line ? { smooth: true } : {}), ...(c.hide_line_fill_area === false ? { area: true } : {}), ...(c.cumulative ? { cumulative: true } : {}), ...(c.show_data_labels != null ? { labels: !!c.show_data_labels } : {}), ...(c.legend_position ? { legend: c.legend_position !== 'off' } : {}),
      ...(c.grid_lines ? { grid: ({ none: 'none', horizontal: 'y', vertical: 'x', both: 'both' } as any)[c.grid_lines] || 'y' } : {}), ...(c.sort ? { sort: ({ x_ascending: 'x_asc', x_descending: 'x_desc', y_ascending: 'y_asc', y_descending: 'y_desc' } as any)[c.sort] } : {}), ...(c.hide_empty_groups ? { omitZero: true } : {}), ...(c.caption ? { caption: String(typeof c.caption === 'string' ? c.caption : words(c.caption)).slice(0, 300) } : {}),
      ...(c.group_style ? { stack: ({ normal: 'stack', percent: 'percent', side_by_side: 'group' } as any)[c.group_style] } : {}), ...(c.reference_lines?.[0]?.value != null ? { goal: { v: +c.reference_lines[0].value, name: c.reference_lines[0].label || undefined } } : {}),
    }
    if (type === 'form') { b.note('form', v.name || ''); const qs = [...new Set([...m.values()].filter((p) => p.type))].filter((p) => ['title', 'text', 'number', 'select', 'multi', 'date', 'files', 'checkbox', 'url', 'email', 'phone'].includes(p.type)); cfg.form = { title: v.name || '', qs: qs.map((p) => ({ p: p.id, req: p.type === 'title' })), who: 'none', ...(c.is_form_closed ? { closed: true } : {}), ...(c.anonymous_submissions ? { anon: true } : {}) } }
    if (type === 'dashboard') cfg.dash = { rows: (c.rows || []).map((r: any) => ({ ...(r.height ? { h: Math.max(160, Math.min(900, +r.height)) } : {}), items: (r.widgets || []).map((w: any) => ({ view: 'v:' + nid(w.view_id), w: Math.max(2, Math.min(12, +w.width || 6)) })) })) }
    return cfg
  }
  function groupOf(g: any, by: (x: any) => Prop | undefined, m: Map<string, Prop>): GroupBy | null {
    const p = g && by(g.property_id ?? g.property)
    if (!p) return null
    const how = typeof g.group_by === 'string' ? g.group_by : g.group_by?.type
    const o: GroupBy = { p: p.id }
    if (['relative', 'day', 'week', 'month', 'year'].includes(how)) o.by = how
    if (how === 'alphabet_prefix') o.by = 'alpha'
    if (how === 'group' && p.type === 'status') o.by = 'group'
    if (g.range_size || g.group_by?.range_size) { const r = g.range_size ? g : g.group_by; o.range = { from: +r.range_start || 0, to: +r.range_end || 100, step: +r.range_size || 10 } }
    const s = g.sort?.type || g.sort
    if (s === 'ascending') o.sort = 'asc'; else if (s === 'descending') o.sort = 'desc'
    if (g.hide_empty_groups) o.hideEmpty = true
    const hid = (g.groups || g.hidden_groups || []).filter((x: any) => x.hidden || typeof x === 'string').map((x: any) => m.get(`opt:${p.id}:${x.value?.id ?? x.value ?? x}`)?.id).filter(Boolean)
    if (hid.length) o.hidden = hid as string[]
    return o
  }
  function filterOf(f: any, by: (x: any) => Prop | undefined, m: Map<string, Prop>): FilterGroup | null {
    const leaf = (x: any): FilterLeaf | null => {
      const p = by(x.property ?? x.timestamp)
      if (!p) return null
      const kind = Object.keys(x).find((k) => !['property', 'timestamp', 'type'].includes(k))!
      let c = x[kind]
      if (!c || typeof c !== 'object') return null
      if (kind === 'formula' || kind === 'rollup') { c = c.any || c.every || c.none || c; const k = Object.keys(c)[0]; if (c[k] && typeof c[k] === 'object') c = c[k] }
      const op = Object.keys(c)[0], v = c[op]
      if (op === 'is_empty' || op === 'is_not_empty') return { p: p.id, c: op === 'is_empty' ? 'empty' : 'not_empty' }
      const t = p.type
      if (t === 'checkbox' || typeof v === 'boolean') return { p: p.id, c: (v === true) === (op === 'equals') ? 'checked' : 'unchecked' }
      if (['select', 'status', 'multi'].includes(t)) { const id = (n: any) => m.get(`opt:${p.id}:${n?.id ?? n?.name ?? n}`)?.id; const l = (Array.isArray(v) ? v : [v]).map(id).filter(Boolean); return l.length ? { p: p.id, c: /not/.test(op) ? 'not_in' : 'in', v: l } : null }
      if (['person', 'created_by', 'edited_by'].includes(t)) { const u = v === 'me' ? 'me' : b.uidOf(nid(v)); return u ? { p: p.id, c: /not/.test(op) ? 'not_in' : 'in', v: [u] } : null }
      if (t === 'relation') { const k = b.items.get('n:' + nid(v)); return k ? { p: p.id, c: /not/.test(op) ? 'not_in' : 'in', v: [k.id] } : null }
      const span = /^(this|past|next)_(week|month|year)$/.exec(op)
      if (span) return { p: p.id, c: 'rel', v: { dir: span[1], n: 1, unit: span[2] } }
      if (['before', 'after', 'on_or_before', 'on_or_after'].includes(op) || (op === 'equals' && (kind === 'date' || ['date', 'created_time', 'edited_time'].includes(t)))) return { p: p.id, c: ({ before: 'before', after: 'after', on_or_before: 'on_before', on_or_after: 'on_after', equals: 'on' } as any)[op], v: day(v) }
      const num = ({ equals: 'eq', does_not_equal: 'neq', greater_than: 'gt', less_than: 'lt', greater_than_or_equal_to: 'gte', less_than_or_equal_to: 'lte' } as any)[op]
      if (num && (typeof v === 'number' || t === 'number' || t === 'uid')) return { p: p.id, c: num, v: +v }
      const txt = ({ equals: 'is', does_not_equal: 'is_not', contains: 'contains', does_not_contain: 'not_contains', starts_with: 'starts', ends_with: 'ends' } as any)[op]
      return txt ? { p: p.id, c: txt, v: String(v ?? '') } : null
    }
    const go = (x: any): FilterGroup | FilterLeaf | null => { const l = x.and || x.or; if (Array.isArray(l)) return { op: x.or ? 'or' : 'and', items: l.map(go).filter((y): y is FilterLeaf | FilterGroup => !!y && (!('items' in y) || y.items.length > 0)) }; const r = leaf(x); if (!r) b.note('filter', by(x.property)?.name || ''); return r }
    const r = go(f)
    return !r ? null : 'items' in r ? r : { op: 'and', items: [r] }
  }
  function day(v: any): any {
    const s = String(v ?? ''), today = startOfDay(Date.now())
    const w = ({ one_week_ago: 'week_ago', one_week_from_now: 'week_later', one_month_ago: 'month_ago', one_month_from_now: 'month_later' } as any)[s] || (['today', 'tomorrow', 'yesterday'].includes(s) ? s : null)
    if (w) return w
    const n = /^(\d+)_(day|week|month)s?_(ago|from_now)$/.exec(s)
    if (n) { const k = +n[1] * (n[3] === 'ago' ? -1 : 1); return wallDay(n[2] === 'month' ? addMonths(today, k) : today + k * (n[2] === 'week' ? 7 : 1) * DAY) }
    return s.slice(0, 10)
  }

  /* ---------- text and blocks ---------- */
  function rich(rt: any[] | undefined): J[] {
    const out: J[] = []
    for (const x of rt || []) {
      const a = x.annotations || {}, ms: any[] = []
      if (a.bold) ms.push({ type: 'b' }); if (a.italic) ms.push({ type: 'i' }); if (a.underline) ms.push({ type: 'u' }); if (a.strikethrough) ms.push({ type: 's' }); if (a.code) ms.push({ type: 'code' })
      const c = notionColor(a.color)
      if (c) ms.push(c.endsWith('_background') ? { type: 'bg', attrs: { c: c.slice(0, -11) } } : { type: 'fg', attrs: { c } })
      if (x.type === 'equation') { out.push({ type: 'imath', attrs: { tex: x.equation?.expression || x.plain_text || '' } }); continue }
      if (x.type === 'mention') {
        const q = x.mention || {}
        if (q.type === 'user') { const k = person(q.user), u = b.uidOf(k), t = (x.plain_text || '').replace(/^@/, '') || b.people.get(k)?.name || ''; out.push(u ? { type: 'mention', attrs: { k: 'user', id: u, text: t, d: null, uid: bid() } } : { type: 'text', text: '@' + t, ...(ms.length ? { marks: ms } : {}) }); continue }
        if (q.type === 'date' || q.template_mention?.type === 'template_mention_date') { const d = q.date; const s = d?.start || (q.template_mention?.template_mention_date === 'now' ? null : null); if (s) { out.push({ type: 'mention', attrs: { k: 'date', id: null, text: x.plain_text || s, d: { s: wall(s), ...(d.end ? { e: wall(d.end) } : {}) }, uid: bid() } }); continue } }
        if (q.type === 'page' || q.type === 'database' || q.type === 'data_source') { const i = b.items.get(keyOf(q[q.type]?.id || '')); if (i) { out.push({ type: 'mention', attrs: { k: 'page', id: i.id, text: i.title, d: null, uid: bid() } }); continue } }
        if (q.type === 'custom_emoji') { out.push(x.saved ? { type: 'emoji', attrs: { src: x.saved.url, name: q.custom_emoji?.name || '' } } : T(`:${q.custom_emoji?.name || 'emoji'}:`)); continue }
        if (q.type === 'link_mention' || q.type === 'link_preview') { const u = q[q.type]?.href || q[q.type]?.url || x.href; if (u) { out.push({ type: 'text', text: q.link_mention?.title || x.plain_text || u, marks: [...ms, { type: 'link', attrs: { href: u } }] }); continue } }
      }
      const href = x.href || x.text?.link?.url, text = x.text?.content ?? x.plain_text ?? ''
      if (href) {
        const h = /^(https?:\/\/([\w-]+\.)*notion\.(so|site|com)\/|\/)/i.test(href) ? hexOf(href.split(/[?#]/)[0]) : null, i = h ? b.items.get(keyOf(h)) : null
        if (i) { if (text.trim() === i.title.trim() || !text.trim()) { out.push({ type: 'mention', attrs: { k: 'page', id: i.id, text: i.title, d: null, uid: bid() } }); continue } ms.push({ type: 'link', attrs: { href: '/p/' + i.id } }) } else if (/^(https?:|mailto:|tel:)/i.test(href)) ms.push({ type: 'link', attrs: { href } })
      }
      text.split('\n').forEach((l: string, n: number) => { if (n) out.push({ type: 'br' }); if (l) out.push({ type: 'text', text: l, ...(ms.length ? { marks: ms } : {}) }) })
    }
    return out
  }
  function blocks(list: any[], me: Item): J[] {
    const out: J[] = []
    for (const x of list) {
      const v = x[x.type] || {}, c = notionColor(v.color), ca = c ? { c } : {}
      const kids = () => blocks(x.kids || [], me)
      const text = (t: TextType, extra: any = {}) => out.push(B(t, rich(v.rich_text), kids(), { ...ca, ...extra }))
      switch (x.type) {
        case 'paragraph': text('p'); break
        case 'heading_1': case 'heading_2': case 'heading_3': case 'heading_4': text(('h' + x.type.slice(-1)) as TextType, v.is_toggleable ? { tog: true } : {}); break
        case 'bulleted_list_item': text('bullet'); break
        case 'numbered_list_item': text('number', v.list_start_index > 1 ? { st: v.list_start_index } : {}); break
        case 'to_do': text('todo', { chk: !!v.checked }); break
        case 'toggle': text('toggle'); break
        case 'quote': text('quote'); break
        case 'callout': { const ic = x.pic; out.push(B('callout', rich(v.rich_text), kids(), { icon: !ic ? null : ic.t === 'emoji' || ic.t === 'img' ? ic.v : ic, c: c || 'gray_background' })); break }
        case 'code': { const t = words(v.rich_text); out.push(N('pre', { lang: langOf(v.language), cap: words(v.caption) }, t ? [T(t)] : [])); break }
        case 'divider': out.push(N('divider')); break
        case 'equation': out.push(N('math', { tex: v.expression || '' })); break
        case 'table_of_contents': out.push(N('toc', { c })); break
        case 'breadcrumb': out.push(N('crumbs')); break
        case 'image': case 'video': case 'audio': case 'pdf': case 'file': {
          const cap = words(v.caption), f = x.saved
          if (!f) { if (cap) out.push(B('p', cap)); break }
          const web = v.type === 'external', kind = embedKind(f.url)
          if (x.type === 'video' && web && kind) { out.push(N('embed', { url: f.url, kind, cap })); break }
          out.push(N('media', { k: x.type === 'file' ? 'file' : x.type || extKind(f.name, f.mime), src: f.url, name: f.name || '', size: f.size || 0, mime: f.mime || '', cap, ...(x.type === 'image' ? { alt: cap } : {}) }))
          break
        }
        case 'bookmark': case 'link_preview': if (v.url) out.push(N('bookmark', { url: v.url, title: v.url, cap: words(v.caption) })); break
        case 'embed': { const u = x.saved?.url ? null : v.url; if (u) out.push(N('embed', { url: u, kind: embedKind(u), cap: words(v.caption) })); else if (x.saved) out.push(N('media', { k: 'file', src: x.saved.url, name: x.saved.name, size: x.saved.size || 0, mime: x.saved.mime || '' })); break }
        case 'child_page': { const i = b.items.get('n:' + nid(x.id)); if (i) out.push(N('page', { pid: i.id, link: i.up !== me.key })); break }
        case 'child_database': {
          const id = nid(x.id), l = linked.get(id), i = b.items.get(keyOf(id))
          if (l) { const t = b.items.get(l.key); if (t) { const block = bid(); b.linked.push({ block, db: l.key, views: l.views.length ? l.views : [{ type: 'table' }] }); out.push({ type: 'db', attrs: { id: block, db: t.id, link: true } }) } } else if (i) out.push(i.db?.settings.inline ? N('db', { db: i.id, link: i.up !== me.key }) : N('page', { pid: i.id, link: i.up !== me.key }))
          break
        }
        case 'link_to_page': { const i = b.items.get(keyOf(v[v.type] || '')); if (i) out.push(N('page', { pid: i.id, link: true })); else b.note('link_out', me.title); break }
        case 'synced_block': { const s = x.sync && b.items.get(x.sync); if (s) out.push(N('synced', { sid: s.id })); else out.push(...kids()); break }
        case 'template': { const act: Action[] = [{ k: 'insert', blocks: kids(), where: 'below' }]; out.push(N('button', { label: words(v.rich_text), acts: act })); break }
        case 'column_list': { const cs = (x.kids || []).filter((k: any) => k.type === 'column'); const w = cs.map((k: any) => +k.column?.width_ratio || 0), n = cs.length; if (n > 1) out.push(N('cols', {}, cs.map((k: any, i: number) => { const q = blocks(k.kids || [], me); return { type: 'col', attrs: { w: w[i] ? +(w[i] * n).toFixed(3) : 1 }, content: q.length ? q : [B('p')] } }))); else out.push(...cs.flatMap((k: any) => blocks(k.kids || [], me))); break }
        case 'column': out.push(...kids()); break
        case 'table': out.push(N('table', { head: !!v.has_column_header, hcol: !!v.has_row_header }, (x.kids || []).filter((r: any) => r.type === 'table_row').map((r: any) => ({ type: 'table_row', content: (r.table_row.cells || []).map((q: any) => ({ type: 'table_cell', attrs: { colspan: 1, rowspan: 1 }, content: [{ type: 'line', content: rich(q) }] })) })))); break
        case 'tab': out.push(N('tabs', {}, (x.kids || []).map((k: any, i: number) => { const q = blocks(k.kids || [], me); return { type: 'tab', attrs: { label: words(k[k.type]?.rich_text) || String(i + 1), icon: plainIcon(k[k.type]?.icon) }, content: q.length ? q : [B('p')] } }))); break
        case 'meeting_notes': case 'transcription': for (const k of x.kids || []) { const q = blocks(k.kids || [], me); if (q.length) out.push(B('toggle', words(v.title) + (k.part ? ` (${k.part})` : ''), q)) } break
        case 'unsupported': break
        default: if (v.rich_text) text('p'); else out.push(...kids())
      }
    }
    return out
  }
}
const safeName = (u: string) => { try { return decodeURIComponent(new URL(u).pathname.split('/').pop() || 'file').slice(-150) } catch { return 'file' } }
