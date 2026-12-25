// Taking back what the assistant did. Before a step changes something, what was there is written down;
// undoing puts exactly that back, and leaves alone whatever people have changed since.
import type { Prop, View } from '../../shared/types.ts'
import type { J } from '../../shared/schema.ts'
import { get, tx } from '../db.ts'
import { can, Deny, levelFor, need } from '../access.ts'
import { dbs, isRow, kids, pages, saveDb, savePage, viewList, views, type PRec } from '../store.ts'
import { readDoc, snapRead, writeDoc } from '../docs.ts'
import { setVals, type Moved } from '../data.ts'
import { dbChanged, rowsStale, touch } from '../rt.ts'
import { methods, type Ctx } from '../rpc.ts'
import { find, type Api } from '../api/shape.ts'

export type Undo =
  | { k: 'trash' | 'restore'; ids: string[] }
  | { k: 'page'; id: string; was: { title: string; icon: any; cover: any }; now: { title: string; icon: any; cover: any } }
  | { k: 'cells'; rows: { id: string; was: Record<string, any>; now: Record<string, any> }[] }
  | { k: 'text'; id: string; snap: string; now: string }
  | { k: 'move'; id: string; parent: string | null; space: string | null; before?: string; num?: number | null; props?: Record<string, any> }
  | { k: 'talk'; comment: string }
  | { k: 'base'; id: string; was: Base; now: { props: string; views: string[] }; cells: Record<string, [string, any][]> }
interface Base { props: Prop[]; views: View[]; desc?: string | null; title: string; icon: any }

const same = (a: any, b: any) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const copy = <T,>(v: T): T => (v == null ? v : JSON.parse(JSON.stringify(v)))
const face = (p: PRec) => ({ title: p.title, icon: copy(p.icon), cover: copy(p.cover) })
const cells = (p: PRec) => ({ title: p.title, ...copy(p.props) }) as Record<string, any>
/** The page's text and layout without the marks editors add by themselves, to tell whether a person has written in it since. */
export function shape(d: J): string {
  const f = (n: J): any => (n.type === 'text' ? [n.text, (n.marks || []).filter((m: any) => m.type !== 'comment')] : [n.type, Object.fromEntries(Object.entries(n.attrs || {}).filter(([k, v]) => k !== 'id' && k !== 'uid' && v != null && v !== false && v !== '')), (n.content || []).map(f)])
  const top = [...(d.content || [])]
  while (top.length && top.at(-1)!.type === 'blk' && !(top.at(-1)!.content || []).some((x: J) => x.content?.length)) top.pop()
  return JSON.stringify(top.map(f))
}
const BIG = 2_000_000

/** Call before a step. The function it gives back is called with the step's answer and says how to take it back. */
export function before(c: Api, op: string, a: any): (out: any) => Undo[] {
  const none = () => []
  const t0 = Date.now()
  c.moved = []
  try {
    switch (op) {
      case 'create_page': case 'create_database': return (out) => [{ k: 'trash', ids: [out.id] }]
      case 'add_rows': return (out) => [{ k: 'trash', ids: out.rows.map((r: any) => r.id) }]
      case 'update_page': {
        const p = find(c, a.id), was = face(p), old = cells(p), row = isRow(p)
        const doc = shape(readDoc(p.id))
        return () => {
          const u: Undo[] = [], now = shape(readDoc(p.id))
          if (now !== doc) { const s = get('SELECT id FROM snaps WHERE page=? AND ct>=? ORDER BY rowid LIMIT 1', p.id, t0); if (s) u.push({ k: 'text', id: p.id, snap: s.id, now }) }
          if (row) { const r = withMoved([changed(p, old)], c.moved!); if (r.length) u.push({ k: 'cells', rows: r }) }
          const f = face(p)
          if (!same(row ? { ...was, title: 0 } : was, row ? { ...f, title: 0 } : f)) u.push({ k: 'page', id: p.id, was, now: f })
          return u
        }
      }
      case 'update_rows': {
        const list = (a.rows || []).map((r: any) => find(c, r.id, 'row')).map((p: PRec) => ({ p, was: cells(p) }))
        return () => { const rows = withMoved(list.map(({ p, was }: any) => changed(p, was)), c.moved!); return rows.length ? [{ k: 'cells', rows }] : [] }
      }
      case 'move_to_trash': {
        const ids = (a.ids || []).map((x: any) => find(c, x)).filter((p: PRec) => !!p.trashed === !!a.restore).map((p: PRec) => p.id)
        return () => (ids.length ? [{ k: a.restore ? 'trash' : 'restore', ids }] : [])
      }
      case 'move_page': {
        const p = find(c, a.id), row = isRow(p), sibs = kids(p.parent || (p.space ? 's:' + p.space : 'w:' + p.ws))
        const next = sibs[sibs.findIndex((x) => x.id === p.id) + 1]
        const u: Undo = { k: 'move', id: p.id, parent: p.parent, space: p.space, ...(next ? { before: next.id } : {}), ...(row ? { num: p.num, props: copy(p.props) } : {}) }
        return () => (p.parent === u.parent && p.space === u.space ? [] : [u])
      }
      case 'add_comment': return (out) => { const m = get('SELECT id FROM comments WHERE thread=? AND by=? ORDER BY rowid DESC LIMIT 1', out.thread, c.uid); return m ? [{ k: 'talk', comment: m.id }] : [] }
      case 'update_database': {
        const p = find(c, a.id), d = dbs.get(p.id)
        if (!d) return none
        const was: Base = { props: copy(d.props), views: copy(viewList(p.id)), desc: d.settings.desc, title: p.title, icon: copy(p.icon) }
        // Values are kept only for the columns this step may empty.
        const name = (s: any) => String(s ?? '').trim().toLowerCase()
        const risk = was.props.filter((x) => (a.remove_columns || []).some((n: any) => name(n) === name(x.name) || n === x.id) || (a.change_columns || []).some((q: any) => (name(q.name) === name(x.name) || q.name === x.id) && (q.type || q.options || q.relation_to)))
        const vals = Object.fromEntries(risk.map((x) => [x.id, [...kids(p.id), ...kids(p.id, { tpl: true }), ...kids(p.id, { trashed: true })].filter((r) => r.props[x.id] != null).map((r) => [r.id, copy(r.props[x.id])] as [string, any])]))
        return () => {
          // Links between two databases touch the other side too, so those are not taken back by a button.
          const now = new Map(d.props.map((x) => [x.id, x]))
          if (risk.some((x) => x.type === 'relation' || now.get(x.id)?.type === 'relation')) return []
          const u: Undo = { k: 'base', id: p.id, was, now: { props: JSON.stringify(d.props), views: viewList(p.id).map((v) => v.id) }, cells: vals }
          return JSON.stringify(u).length > BIG ? [] : [u]
        }
      }
    }
  } catch { /* The step itself says what is wrong. */ }
  return none
}
type Cells = Extract<Undo, { k: 'cells' }>['rows'][number]
function changed(p: PRec, was: Record<string, any>): Cells | null {
  const now = cells(p), a: any = {}, b: any = {}
  for (const k of new Set([...Object.keys(was), ...Object.keys(now)])) if (!same(was[k], now[k])) { a[k] = was[k] ?? null; b[k] = now[k] ?? null }
  return Object.keys(a).length ? { id: p.id, was: a, now: b } : null
}

/** The rows a step changed, and after them the tasks that moved along: from where each was before the first move to where it is now. */
function withMoved(own: (Cells | null)[], moved: Moved[]): Cells[] {
  const out = own.filter((r) => !!r), had = new Set(out.map((r) => r.id)), more = new Map<string, Record<string, any>>()
  for (const m of moved) if (!had.has(m.id)) more.set(m.id, { ...m.was, ...more.get(m.id) })
  for (const [id, was] of more) { const now = cells(pages.get(id)!); out.push({ id, was, now: Object.fromEntries(Object.keys(was).map((k) => [k, now[k] ?? null])) }) }
  return out
}

/** Puts things back. Says how much was left as it is because somebody changed it in the meantime. */
export function undo(c0: Ctx, list: Undo[]): { left: number } {
  // As an automation would do it: no automations start because of it, and nobody is told again.
  const c: Ctx = { ...c0, via: 'auto' }
  const call = (m: string, a: any) => methods[m](c, a)
  let left = 0, done = 0
  for (const u of [...list].reverse()) {
    switch (u.k) {
      case 'trash': { const ids = u.ids.filter((id) => pages.get(id) && !pages.get(id)!.trashed); if (ids.length) { call('page.trash', { ids }); done++ } break }
      case 'restore': { const ids = u.ids.filter((id) => pages.get(id)?.trashed); if (ids.length) { call('page.restore', { ids }); done++ } break }
      case 'page': {
        const p = pages.get(u.id)
        if (!p) { left++; break }
        const set = Object.fromEntries((['title', 'icon', 'cover'] as const).filter((k) => !same(u.was[k], u.now[k]) && same((p as any)[k], u.now[k])).map((k) => [k, u.was[k]]))
        if (Object.keys(set).length) { call('page.set', { id: p.id, ...set }); done++ } else left++
        break
      }
      case 'cells': for (const r of u.rows) {
        const p = pages.get(r.id)
        if (!p || !isRow(p) || p.trashed) { left++; continue }
        need(c.uid, p.id, 'content')
        const now = cells(p), set: any = {}
        for (const k in r.was) if (same(now[k], r.now[k])) set[k] = r.was[k]; else left++
        if (Object.keys(set).length) { setVals(p, set, c, { noShift: true }); done++ }
      } break
      case 'text': {
        const p = need(c.uid, u.id, 'content'), s = snapRead(u.snap)
        if (p.opt.lock) throw new Deny('locked')
        if (!s || shape(readDoc(p.id)) !== u.now) { left++; break }
        writeDoc(p.id, s.data.doc, c.uid); touch(p.id, false); done++
        break
      }
      case 'move': {
        const p = pages.get(u.id)
        if (!p || (u.parent && !pages.get(u.parent))) { left++; break }
        const next = u.before ? pages.get(u.before) : null
        call('page.move', { id: p.id, ...(u.parent ? { parent: u.parent } : u.space ? { space: u.space } : { ws: p.ws }), ...(next && next.parent === u.parent && next.space === u.space ? { before: next.id } : {}) })
        if (u.props) { p.props = u.props; p.num = u.num ?? p.num; savePage(p); rowsStale(u.parent!) }
        done++
        break
      }
      case 'talk': if (get('SELECT 1 x FROM comments WHERE id=?', u.comment)) { call('comment.drop', { id: u.comment }); done++ } else left++; break
      case 'base': back(c, u) ? done++ : left++; break
    }
  }
  if (!done) throw new Deny('ai_moved_on', 409)
  return { left }
}
function back(c: Ctx, u: Extract<Undo, { k: 'base' }>): boolean {
  const p = pages.get(u.id), d = dbs.get(u.id)
  if (!p || !d || p.trashed) return false
  if (!can(levelFor(c.uid, p.id), 'edit')) throw new Deny('need_edit')
  if (d.settings.locked) throw new Deny('locked')
  if (JSON.stringify(d.props) !== u.now.props) return false
  const had = new Set(u.was.props.map((x) => x.id)), now = new Map(d.props.map((x) => [x.id, x]))
  // New columns go first, through the usual way, so links from other databases are cleaned up too.
  for (const x of [...d.props]) if (!had.has(x.id)) methods['prop.drop'](c, { db: d.id, id: x.id })
  tx(() => {
    for (const x of u.was.props) {
      const list = u.cells[x.id]
      if (!list || (now.has(x.id) && same(now.get(x.id), x))) continue
      const old = new Map(list)
      for (const r of [...kids(d.id), ...kids(d.id, { tpl: true }), ...kids(d.id, { trashed: true })]) {
        const v = old.get(r.id)
        if (v == null ? !(x.id in r.props) : same(r.props[x.id], v)) continue
        if (v == null) delete r.props[x.id]; else r.props[x.id] = v
        savePage(r)
      }
    }
    d.props = u.was.props.map((x) => (x.type === 'relation' ? now.get(x.id) || x : x))
    saveDb(d)
  })
  if (!same(d.settings.desc, u.was.desc)) methods['db.set'](c, { id: d.id, settings: { desc: u.was.desc || null } })
  if (p.title !== u.was.title || !same(p.icon, u.was.icon)) methods['page.set'](c, { id: p.id, title: u.was.title, icon: u.was.icon })
  const kept = new Set(u.was.views.map((v) => v.id))
  for (const v of u.was.views) if (!views.has(v.id)) methods['view.back'](c, { view: v })
  for (const id of u.now.views) if (!kept.has(id) && views.has(id)) methods['view.drop'](c, { id })
  dbChanged(d.id); rowsStale(d.id)
  return true
}
