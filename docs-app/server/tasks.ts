// DigiTell Tasks: each person connects with their own access key, and pages can then find tasks and make new ones.
import { pages, users, saveUser } from './store.ts'
import { bad, def, limit, optStr, str } from './rpc.ts'
import { Deny, need } from './access.ts'

const BASE = () => (process.env.TASKS_URL || '').replace(/\/$/, '')
const SHOWN = () => (process.env.TASKS_PUBLIC_URL || process.env.TASKS_URL || '').replace(/\/$/, '')
async function call(uid: string, tool: string, o: { q?: any; body?: any }) {
  const key = users.get(uid)?.prefs?.tasksKey
  if (!BASE()) throw new Deny('tasks_off', 400)
  if (!key) throw new Deny('tasks_no_key', 400)
  const r = await fetch(`${BASE()}/api/v1/${tool}${o.q ? '?' + new URLSearchParams(o.q) : ''}`, { method: o.body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + key, ...(o.body ? { 'content-type': 'application/json' } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined, signal: AbortSignal.timeout(10000) }).catch(() => null)
  if (!r) throw new Deny('tasks_down', 502)
  if (r.status === 401) throw new Deny('tasks_bad_key', 400)
  // What was asked for does not fit, most often a person who has no account there.
  if ([400, 404, 409, 422].includes(r.status)) throw new Deny('tasks_refused', 400)
  if (!r.ok) throw new Deny('tasks_failed', 502)
  return r.json().catch(() => { throw new Deny('tasks_failed', 502) })
}
export const tasksOn = () => !!BASE()
export const makeTask = (uid: string, t: { title: string; description?: string; due_on?: string; assignee?: string }) => call(uid, 'create_task', { body: t })

const word = (v: any): string => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(word).filter(Boolean).join(', ') : v && typeof v === 'object' ? word(v.name ?? v.title ?? v.email) : '')
/** A task as our lists and links need it. Its projects are the team it sits with and the client it is for, and a finished one says when it was finished. */
const taskOut = (r: any) => {
  const t = r?.task ?? r
  if (t?.id == null) throw new Deny('tasks_failed', 502)
  return { id: String(t.id), title: word(t.title), who: word(t.assignee), due: word(t.due_on).slice(0, 10), where: word(t.projects), done: !!t.completed_at, url: `${SHOWN()}/#/t/${encodeURIComponent(t.id)}` }
}
def({
  'tasks.key': async (c, a) => {
    const u = users.get(c.uid)!
    const was = u.prefs.tasksKey
    if (!a.key) { delete u.prefs.tasksKey; saveUser(u); return { ok: true } }
    limit('tk:' + c.uid, 20, 600000)
    u.prefs.tasksKey = str(a.key, 300).trim()
    try { await call(c.uid, 'search_tasks', { q: { query: 'a', limit: 1 } }) } catch (e) { if (was) u.prefs.tasksKey = was; else delete u.prefs.tasksKey; throw e }
    saveUser(u)
    return { ok: true }
  },
  'tasks.find': async (c, a) => {
    limit('tf:' + c.uid, 300, 600000)
    const r: any = await call(c.uid, 'search_tasks', { q: { query: str(a.q, 200).trim(), limit: '20' } }), l = Array.isArray(r) ? r : r?.tasks || r?.results || r?.items || r?.data
    if (!Array.isArray(l)) throw new Deny('tasks_failed', 502)
    return l.slice(0, 30).map(taskOut)
  },
  /** A new task. Its description points back to the page it came from. */
  'tasks.new': async (c, a) => {
    limit('tn:' + c.uid, 200, 3600000)
    const title = str(a.title, 500).trim(), who = optStr(a.assignee, 200)?.trim(), due = optStr(a.due_on, 10), from = optStr(a.page, 40)
    if (!title) return bad('empty')
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return bad('bad_value')
    if (from) { need(c.uid, from, 'view'); if (!pages.has(from)) return bad('not_found') }
    return taskOut(await makeTask(c.uid, { title, ...(who ? { assignee: who } : {}), ...(due ? { due_on: due } : {}), ...(from ? { description: `${c.origin || process.env.PUBLIC_URL || ''}/p/${from}` } : {}) }))
  },
})
