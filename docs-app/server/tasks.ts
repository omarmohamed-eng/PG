// DigiTell Tasks: each person connects with their own access key, and pages can then find, show and create tasks.
import { users, saveUser } from './store.ts'
import { bad, def, limit, str } from './rpc.ts'
import { Deny } from './access.ts'

const BASE = () => (process.env.TASKS_URL || '').replace(/\/$/, '')
const SHOWN = () => (process.env.TASKS_PUBLIC_URL || process.env.TASKS_URL || '').replace(/\/$/, '')
async function call(uid: string, tool: string, o: { q?: any; body?: any }) {
  const key = users.get(uid)?.prefs?.tasksKey
  if (!BASE()) throw new Deny('tasks_off', 400)
  if (!key) throw new Deny('tasks_no_key', 400)
  const r = await fetch(`${BASE()}/api/v1/${tool}${o.q ? '?' + new URLSearchParams(o.q) : ''}`, { method: o.body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + key, ...(o.body ? { 'content-type': 'application/json' } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined, signal: AbortSignal.timeout(10000) }).catch(() => null)
  if (!r) throw new Deny('tasks_down', 502)
  if (r.status === 401) throw new Deny('tasks_bad_key', 400)
  if (!r.ok) throw new Deny('tasks_failed', 502)
  return r.json()
}
export const tasksOn = () => !!BASE()
export const makeTask = (uid: string, t: { title: string; description?: string; due_on?: string; assignee?: string }) => call(uid, 'create_task', { body: t })
const link = (t: any) => ({ ...t, url: `${SHOWN()}/#/t/${t.id}` })
def({
  'tasks.key': async (c, a) => {
    const u = users.get(c.uid)!
    const was = u.prefs.tasksKey
    if (!a.key) { delete u.prefs.tasksKey; saveUser(u); return { ok: true } }
    limit('tk:' + c.uid, 20, 600000)
    u.prefs.tasksKey = str(a.key, 300).trim()
    try { await call(c.uid, 'search_tasks', { q: { query: 'a', limit: 1 } }) } catch (e) { u.prefs.tasksKey = was; throw e }
    saveUser(u)
    return { ok: true }
  },
  'tasks.find': async (c, a) => { const r: any = await call(c.uid, 'search_tasks', { q: { query: str(a.q, 200), limit: '20' } }); const l = Array.isArray(r) ? r : r.tasks || r.results || r.data || []; return l.map(link) },
  'tasks.get': async (c, a) => link(await call(c.uid, 'get_task', { q: { id: str(String(a.id), 40) } })),
  'tasks.new': async (c, a) => { const t = str(a.title, 500).trim(); if (!t) return bad('empty'); return link(await makeTask(c.uid, { title: t, ...(a.description ? { description: String(a.description).slice(0, 5000) } : {}), ...(a.due_on ? { due_on: a.due_on } : {}), ...(a.assignee ? { assignee: a.assignee } : {}) })) },
})
