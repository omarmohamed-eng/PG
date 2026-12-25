// One import from start to end: the files come up, get read, the person checks what was found, then it is written.
import type { Express, Request } from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import type { Prop } from '../../shared/types.ts'
import { fold } from '../../shared/engine.ts'
import { all, get, newId, run, tx } from '../db.ts'
import { can, Deny, levelFor, need, roleIn } from '../access.ts'
import { dbs, dropPage, inTrash, kids, pages, saveDb, savePage } from '../store.ts'
import { arr, audit, bad, def, limit, obj, optStr, str, type Ctx } from '../rpc.ts'
import { dbChanged, rowsStale, touch, toUser } from '../rt.ts'
import { purge, target } from '../pages.ts'
import { filePath } from '../files.ts'
import { TMP, ZipIn, type Entry } from '../zip.ts'
import { addRow, dropProps, setVals } from '../data.ts'
import { Book, putText, sheetToDb, type ColPlan, type Dest } from './book.ts'
import { extOf, Files } from './files.ts'
import { readHtml } from './html.ts'
import { readMd } from './md.ts'
import { known, readDocs, readTables, type Table } from './loose.ts'
import { Api, lookNotion, readNotion } from './notion.ts'
import type { Kit } from '../more.ts'

const MAX = +(process.env.MAX_IMPORT_MB || 6000) * 1024 * 1024
type State = 'up' | 'read' | 'ready' | 'write' | 'done' | 'fail' | 'stop'
interface Job {
  id: string; ws: string; uid: string; state: State; kind: 'files' | 'notion'; name: string; ct: number
  parts: { name: string; path: string; size: number }[]
  n: number; of: number; err?: string
  zips: ZipIn[]; book?: Book; tables?: Table[]; api?: Api; tree?: any
  sum?: { pages: number; dbs: number; rows: number }; stop?: boolean; busy?: boolean; made?: string[]; into?: string; added?: string[]; more?: More; back?: { row: string; prop: string; key: string }[]
  last: number
}
/** What a file did to a table that was already there, apart from the rows it added: cells it changed and columns it brought. */
interface More { cells: { id: string; was: Record<string, any>; now: Record<string, any> }[]; cols: string[] }
const jobs = new Map<string, Job>()

/* ---------- what the person sees ---------- */
function out(j: Job) {
  const b = j.book
  return {
    id: j.id, ws: j.ws, state: j.state, kind: j.kind, name: j.name, n: j.n, of: j.of, err: j.err, ct: j.ct, made: j.made, into: j.into, added: j.added?.length,
    ...(j.tree ? { tree: j.tree } : {}),
    ...(b ? {
      count: j.sum || b.count(), notes: [...b.notes].map(([k, v]) => ({ k, ...v })), people: [...b.people.values()].filter((p) => p.n > 0).sort((x, y) => y.n - x.n).slice(0, 300),
      roots: j.state === 'ready' ? b.roots().slice(0, 100).map((r) => ({ title: r.title, kind: r.kind, icon: typeof r.icon === 'function' ? null : r.icon || null })) : [],
    } : {}),
    ...(j.tables?.length ? { tables: j.tables.map((t) => ({ key: t.key, title: t.title, rows: t.sheet.rows.length, cols: t.plan, top: t.sheet.rows.slice(0, 4).map((r) => t.plan.map((_, i) => String(r[i] ?? '').slice(0, 120))) })) } : {}),
  }
}
function tell(j: Job, now = false) {
  if (!now && Date.now() - j.last < 250) return
  j.last = Date.now()
  toUser(j.uid, { t: 'job', j: out(j) })
}
function set(j: Job, state: State, err?: string) {
  j.state = state; j.err = err; j.busy = false
  if (['done', 'fail', 'stop'].includes(state)) { j.sum ||= j.book?.count(); free(j) }
  const o: any = out(j)
  delete o.tables; delete o.tree
  run('INSERT INTO jobs(id,ws,user,kind,state,data,undo,ct,et) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state, data=excluded.data, undo=excluded.undo, et=excluded.et', j.id, j.ws, j.uid, j.kind, state, JSON.stringify({ ...o, back: j.back }), j.into ? JSON.stringify({ added: j.added, ...j.more }) : null, j.ct, Date.now())
  tell(j, true)
}
/** Lets go of the files. What was saved for pages that never came is removed too. */
function free(j: Job) {
  for (const z of j.zips) z.close()
  for (const p of j.parts) fs.rmSync(p.path, { force: true })
  j.zips = []; j.parts = []; j.api = undefined; j.tables = undefined; j.tree = undefined
  if (j.state !== 'done' && j.book) for (const id of j.book.files) dropFile(id)
  if (j.book) { j.book.items.clear(); j.book.linked = [] }
}
function dropFile(id: string) { run('DELETE FROM files WHERE id=?', id); fs.rmSync(filePath(id), { force: true }) }
const mine = (c: Ctx, id: any): Job => { const j = jobs.get(str(id, 40)); if (!j || j.uid !== c.uid) throw new Deny('not_found', 404); return j }
/** Turns any error into a word the browser can explain. */
const word = (e: any) => { const m = String(e?.code && typeof e.code === 'string' && /^[a-z_]+$/.test(e.code) ? e.code : e?.message || 'server'); return /^[a-z][a-z_0-9]{2,40}$/.test(m) ? m : (console.error('import', e), 'server') }

/* ---------- reading ---------- */
async function read(j: Job) {
  if (j.busy) return
  j.busy = true; j.state = 'read'; j.n = 0; j.of = 0
  tell(j, true)
  try {
    const list: Entry[] = []
    for (const p of j.parts) {
      if (/\.zip$/i.test(p.name) || (!known(p.name) && isZip(p.path))) { const z = new ZipIn(p.path); j.zips.push(z); list.push(...z.all()) } else list.push(loose(p))
    }
    const b = (j.book = new Book(j.ws, j.uid))
    const step = (n: number, of: number) => { if (j.stop) throw new Error('stopped'); j.n = n; j.of = of; tell(j) }
    const f = new Files(list, b)
    const html = f.paths('html', 'htm'), md = f.paths('md', 'markdown', 'mdown')
    const notionish = (l: string[]) => l.some((p) => /[ -][0-9a-f]{32}\.\w+$/i.test(p))
    const zip = j.zips.length > 0
    if (html.length && (notionish(html) || html.some((p) => /<article id="[0-9a-f-]{36}" class="page /.test(f.text(p).slice(0, 200000))))) await readHtml(b, f, step)
    else if (md.length && zip) {
      // Notes exported from Notion keep their tables as CSV; elsewhere a CSV is only a table.
      await readMd(b, f, step)
    } else if (notionish(f.paths('csv')) && zip) await readMd(b, f, step)
    else {
      if (md.length) await readMd(b, new Files(list.filter((e) => ['md', 'markdown', 'mdown', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'pdf', 'mp4', 'mp3'].includes(extOf(e.name))), b), step)
      const at = new Map()
      await readDocs(b, f, at, step)
      j.tables = readTables(b, f)
    }
    if (!b.items.size && !j.tables?.length) throw new Error(b.notes.has('unread') ? 'unreadable' : 'nothing_inside')
    set(j, 'ready')
  } catch (e) { set(j, String((e as any)?.message) === 'stopped' ? 'stop' : 'fail', word(e)) }
}
const isZip = (p: string) => { const fd = fs.openSync(p, 'r'), b = Buffer.alloc(4); fs.readSync(fd, b, 0, 4, 0); fs.closeSync(fd); return b.readUInt32LE(0) === 0x04034b50 }
/** A file that came on its own, dressed as something from a zip. */
const loose = (p: { name: string; path: string; size: number }): Entry => ({ name: p.name, size: p.size, packed: p.size, method: 0, at: 0, time: Date.now(), file: { read: () => fs.readFileSync(p.path) } as any })

/* ---------- writing ---------- */
const KINDS = new Set(['title', 'text', 'number', 'select', 'multi', 'status', 'date', 'person', 'files', 'checkbox', 'url', 'email', 'phone', 'skip'])
async function write(j: Job, c: Ctx, a: any) {
  const b = j.book!
  j.busy = true
  for (const [k, v] of Object.entries(a.people || {})) { const p = b.people.get(k); if (p) p.uid = v && roleIn(String(v), j.ws) ? String(v) : null }
  if (a.into) return merge(j, c, a)
  const to: Dest = target(c, a.to || { ws: j.ws })
  if (to.ws !== j.ws) return bad('bad_value')
  if (to.parent && dbs.has(to.parent)) return bad('bad_value')
  j.state = 'write'; j.n = 0; j.of = 0
  tell(j, true)
  void (async () => {
    try {
      const step = (n: number, of: number) => { if (j.stop) throw new Error('stopped'); j.n = n; j.of = of; tell(j) }
      if (j.kind === 'notion') {
        j.state = 'read'
        await readNotion(b, j.api!, arr(a.pick, 2000).map(String), step)
        if (!b.items.size) throw new Error('nothing_inside')
        j.state = 'write'
      }
      for (const t of j.tables || []) {
        const plan = (a.cols?.[t.key] ? arr(a.cols[t.key], 600) : t.plan) as ColPlan[]
        if (plan.length !== t.plan.length) return bad('bad_value')
        if (plan.every((p) => p.type === 'skip')) continue
        sheetToDb(b, t.sheet, plan.map((p, i) => ({ ...t.plan[i], name: String(p.name || t.plan[i].name).slice(0, 200), type: KINDS.has(p.type) ? p.type : 'text', ...(p.order === 'mdy' || p.order === 'dmy' ? { order: p.order } : {}) })), { key: t.key, up: t.up, title: String(a.names?.[t.key] || t.title).slice(0, 300), inline: !!t.up })
      }
      const wrap = a.wrap === false || b.roots().length < 2 ? null : String(a.wrap || '').slice(0, 200) || null
      j.made = await b.write(to, { wrap, step, stopped: () => !!j.stop })
      // People nobody was matched to are remembered, so they can still be filled in after they join.
      j.back = []
      for (const i of b.items.values()) for (const p in i.who || {}) for (const k of i.who![p]) if (!b.uidOf(k) && j.back.length < 50000) j.back.push({ row: i.id, prop: p, key: k })
      audit(c, j.ws, 'import', j.made[0] || null, { name: j.name, ...b.count() })
      set(j, 'done')
    } catch (e) { set(j, String((e as any)?.message) === 'stopped' ? 'stop' : 'fail', word(e)) }
  })()
}
/** Rows from a sheet into a database that is already there, by the names of its columns. */
async function merge(j: Job, c: Ctx, a: any) {
  const id = str(a.into, 40), d = dbs.get(id)
  if (!d) return bad('not_found')
  need(c.uid, id, 'edit')
  const t = a.sheet ? j.tables?.find((x) => x.key === a.sheet) : j.tables?.[0]
  if (!t) { set(j, 'fail', 'need_table'); return }
  const map = (a.map ? arr(a.map, 600) : t.sheet.head.map((h) => { const p = d.props.find((x) => fold(x.name) === fold(h)); return p ? p.id : 'new' })) as string[]
  j.state = 'write'; j.of = t.sheet.rows.length; j.into = id; j.added = []; j.more = { cells: [], cols: [] }
  tell(j, true)
  const b = j.book!
  const plan = t.plan
  const ps: (Prop | null)[] = map.map((m, i) => {
    if (m === 'skip' || !m) return null
    const had = d.props.find((p) => p.id === m)
    if (had) return ['formula', 'rollup', 'relation', 'created_time', 'created_by', 'edited_time', 'edited_by', 'uid', 'button', 'verification', 'place'].includes(had.type) ? null : had
    const type = plan[i].type === 'title' || plan[i].type === 'skip' ? 'text' : plan[i].type
    const p: Prop = { id: newId(6), name: plan[i].name, type, ...(['select', 'multi', 'status'].includes(type) ? { opts: [] } : {}), ...(type === 'number' && plan[i].fmt ? { num: { fmt: plan[i].fmt } } : {}) } as Prop
    d.props.push(p); j.more!.cols.push(p.id)
    return p
  })
  void (async () => {
    try {
      const key = a.key ? ps.findIndex((p) => p?.type === 'title') : -1
      const byTitle = new Map<string, string>()
      if (key >= 0) for (const p of pages.values()) if (p.parent === id && !p.trashed && !p.tpl) byTitle.set(fold(p.title).trim(), p.id)
      for (let n = 0; n < t.sheet.rows.length; n += 50) {
        if (j.stop) throw new Error('stopped')
        tx(() => {
          for (const r of t.sheet.rows.slice(n, n + 50)) {
            const it: any = { key: '', id: '', kind: 'page', up: null, title: '', vals: {}, who: {} }
            ps.forEach((p, i) => { if (p) putText(b, it, p, r[i] ?? '', { order: plan[i].order }) })
            for (const k in it.who) { const l = it.who[k].map((x: string) => b.uidOf(x)).filter(Boolean); if (l.length) it.vals[k] = l }
            const old = byTitle.get(fold(it.title).trim())
            if (old && it.title) {
              const p = pages.get(old)!, now = () => Object.fromEntries(Object.keys(it.vals).map((k) => [k, p.props[k] ?? null])), was = now()
              if (setVals(p, it.vals, c, { quiet: true, make: true })) j.more!.cells.push({ id: old, was, now: now() })
            } else j.added!.push(addRow(id, { title: it.title, props: it.vals, make: true } as any, { ...c, via: 'auto' }).id)
          }
          saveDb(d)
        })
        j.n = Math.min(j.of, n + 50); tell(j)
        await new Promise((ok) => setImmediate(ok))
      }
      dbChanged(id); touch(id, false)
      set(j, 'done')
    } catch (e) { dbChanged(id); touch(id, false); if (String((e as any)?.message) === 'stopped') set(j, 'done'); else set(j, 'fail', word(e)) }
  })()
}

def({
  'import.get': (c, a) => { const j = jobs.get(str(a.id, 40)); if (j && j.uid === c.uid) return out(j); const r = get('SELECT * FROM jobs WHERE id=? AND user=?', a.id, c.uid); if (!r) throw new Deny('not_found', 404); return { ...JSON.parse(r.data), back: undefined, state: r.state } },
  'import.jobs': (c, a) => [...jobs.values()].filter((j) => j.uid === c.uid && j.ws === a.ws && ['up', 'read', 'ready', 'write'].includes(j.state)).map((j) => ({ id: j.id, state: j.state, name: j.name, kind: j.kind, ct: j.ct, count: j.book?.count(), left: 0, pages: [] as any[] })).concat(all("SELECT * FROM jobs WHERE user=? AND ws=? AND state IN('done','back','fail') ORDER BY ct DESC LIMIT 20", c.uid, str(a.ws, 40)).map((r) => { const d = JSON.parse(r.data); return { id: r.id, state: r.state, name: d.name, kind: r.kind, ct: r.ct, count: d.count, into: d.into, added: d.added, n: d.n, left: new Set((d.back || []).map((x: any) => x.key)).size, pages: [...(d.made || []), ...(d.into ? [d.into] : [])].filter((x: string) => pages.has(x) && !inTrash(x)).map((x: string) => ({ id: x, title: pages.get(x)!.title, icon: pages.get(x)!.icon, kind: pages.get(x)!.kind })) } }) as any),
  /** Opens a Notion workspace with a key and lists what is in it. The key stays in memory until the import ends. */
  'import.notion': async (c, a) => {
    const ws = str(a.ws, 40), token = str(a.token, 500, 'token').trim()
    if (!roleIn(c.uid, ws) || roleIn(c.uid, ws) === 'guest') throw new Deny('need_member')
    limit('imp:' + c.uid, 30, 3600000)
    if (!/^[\w-]{20,}$/.test(token)) return bad('notion_key')
    const j: Job = { id: newId(), ws, uid: c.uid, state: 'read', kind: 'notion', name: 'Notion', ct: Date.now(), parts: [], n: 0, of: 0, zips: [], last: 0 }
    j.api = new Api(token, () => !!j.stop)
    j.book = new Book(ws, c.uid)
    let me
    try { me = await j.api.call('/users/me') } catch (e) { return bad(word(e)) }
    j.name = me.bot?.workspace_name || me.name || 'Notion'
    jobs.set(j.id, j)
    void lookNotion(j.api, (n) => { j.n = n; tell(j) }).then((t) => { if (!t.items.length) throw new Error('notion_empty'); j.tree = t; j.state = 'ready'; tell(j, true) }).catch((e) => set(j, e?.message === 'stopped' ? 'stop' : 'fail', word(e)))
    return out(j)
  },
  'import.run': async (c, a) => {
    const j = mine(c, a.id)
    if (j.state !== 'ready' || j.busy) return bad('busy')
    try { await write(j, c, { to: a.to ? obj(a.to) : null, people: a.people ? obj(a.people) : null, cols: a.cols ? obj(a.cols, 2e6) : null, names: a.names ? obj(a.names) : null, sheet: optStr(a.sheet, 500), wrap: a.wrap, pick: a.pick, into: optStr(a.into, 40), map: a.map, key: !!a.key }) } catch (e) { j.busy = false; throw e }
    return out(j)
  },
  'import.stop': (c, a) => { const j = mine(c, a.id); j.stop = true; if (['up', 'ready'].includes(j.state)) set(j, 'stop', 'stopped'); return { ok: true } },
  /** Takes an import back: its pages go to the trash. In a table that was already there the rows it added do, and what it changed is put back, except where somebody has written since. */
  'import.undo': (c, a) => {
    const r = get('SELECT * FROM jobs WHERE id=? AND user=?', str(a.id, 40), c.uid)
    if (!r || r.state !== 'done') return bad('not_found')
    const d = JSON.parse(r.data), u: { added?: string[] } & Partial<More> = JSON.parse(r.undo || '{}'), db = d.into ? dbs.get(d.into) : null
    if (d.into) { if (!db) return bad('not_found'); need(c.uid, d.into, 'edit') }
    const now = Date.now()
    let n = 0
    tx(() => {
      for (const x of u.cells || []) {
        const p = pages.get(x.id)
        if (!p || p.trashed || p.parent !== d.into) continue
        const set = Object.fromEntries(Object.keys(x.was).filter((k) => JSON.stringify(p.props[k] ?? null) === JSON.stringify(x.now[k])).map((k) => [k, x.was[k]]))
        if (setVals(p, set, c, { quiet: true, noShift: true })) n++
      }
    })
    for (const id of [...(d.made || []), ...(u.added || [])]) { const p = pages.get(id); if (p && !p.trashed && can(levelFor(c.uid, id), 'edit')) { p.trashed = now; p.tby = c.uid; savePage(p); touch(id); n++ } }
    // A column that came with the file goes too, once nothing is left in it.
    const gone = db ? (u.cols || []).filter((k) => !kids(db.id).some((p) => p.props[k] != null)) : []
    if (gone.length) dropProps(db!, gone)
    if (db) { dbChanged(db.id); rowsStale(db.id) }
    run("UPDATE jobs SET state='back', et=? WHERE id=?", now, r.id)
    return { ok: true, n }
  },
  /** Fills the people of an import after they were matched or invited. */
  'import.people': (c, a) => {
    const r = get('SELECT * FROM jobs WHERE id=? AND user=?', str(a.id, 40), c.uid)
    if (!r) return bad('not_found')
    const d = JSON.parse(r.data), map = obj(a.map), by = new Map<string, { row: string; prop: string; ids: string[] }>()
    d.back = (d.back || []).filter((x: any) => { const u = map[x.key]; if (!u || !roleIn(u, r.ws)) return true; const k = x.row + x.prop, m = by.get(k) || { row: x.row as string, prop: x.prop as string, ids: [] as string[] }; m.ids.push(u); by.set(k, m); return false })
    let n = 0
    for (const m of by.values()) { const p = pages.get(m.row); if (!p || !can(levelFor(c.uid, p.id), 'content')) continue; const had = (p.props[m.prop] as string[]) || []; p.props = { ...p.props, [m.prop]: [...new Set([...had, ...m.ids])] }; savePage(p); touch(p.id, false); n++ }
    for (const p of d.people || []) if (map[p.key]) p.uid = map[p.key]
    run('UPDATE jobs SET data=? WHERE id=?', JSON.stringify(d), r.id)
    return { ok: true, n }
  },
})

/** Import files come up one by one, straight to the disk; the last one starts the reading. */
export function importRoutes(app: Express, k: Kit, who: (cookie: any) => { uid: string } | null | undefined) {
  app.post('/api/import', k.own, k.wrap(async (req: Request) => {
    const w = who(req.headers.cookie)
    if (!w) throw new Deny('sign_in', 401)
    const ws = String(req.query.ws || ''), role = roleIn(w.uid, ws)
    if (!role || role === 'guest') throw new Deny('need_member')
    limit('impf:' + w.uid, 3000, 3600000)
    let j = req.query.job ? jobs.get(String(req.query.job)) : null
    if (req.query.job && (!j || j.uid !== w.uid || j.state !== 'up')) throw new Deny('not_found', 404)
    if (!j) { j = { id: newId(), ws, uid: w.uid, state: 'up', kind: 'files', name: String(req.query.title || req.query.name || 'import').slice(0, 200), ct: Date.now(), parts: [], n: 0, of: 0, zips: [], last: 0 }; jobs.set(j.id, j) }
    const name = String(req.query.name || 'file').replace(/\\/g, '/').split('/').filter((x) => x && x !== '..' && x !== '.').join('/').slice(-400) || 'file'
    const to = path.join(TMP, newId() + '.part')
    let size = 0
    const had = j.parts.reduce((s, p) => s + p.size, 0)
    try { await pipeline(req, new Transform({ transform(b, _e, cb) { size += b.length; if (had + size > MAX) cb(new Deny('too_big', 413)); else cb(null, b) } }), fs.createWriteStream(to)) } catch (e) { fs.rmSync(to, { force: true }); throw e }
    j.parts.push({ name, path: to, size })
    if (!('more' in req.query)) void read(j)
    return out(j)
  }))
}
/** After a stop in the middle: nothing half-made is kept. */
export function importBoot() {
  run("UPDATE jobs SET state='fail', et=? WHERE state IN('up','read','ready','write')", Date.now())
  const lost = [...pages.values()].filter((p) => p.parent && !pages.has(p.parent))
  if (lost.length) tx(() => { for (const p of lost) if (pages.has(p.id)) { try { purge(p.id) } catch { dropPage(p.id) } } })
}
/** Imports nobody came back to are let go after two hours. */
setInterval(() => { for (const j of jobs.values()) { if (['up', 'ready'].includes(j.state) && Date.now() - j.ct > 7200000) set(j, 'stop', 'stopped'); if (['done', 'fail', 'stop'].includes(j.state) && Date.now() - j.ct > 864e5) jobs.delete(j.id) } }, 600000).unref()
