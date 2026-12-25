// The inbox: mentions, replies, reminders, assignments, access requests and automation messages.
import type { Level } from '../shared/types.ts'
import { isBot } from '../shared/agents.ts'
import { get, js, newId, run } from './db.ts'
import { can, levelFor } from './access.ts'
import { pages } from './store.ts'
import { toUser } from './rt.ts'

export interface Note { kind: string; page?: string | null; ws?: string; by?: string | null; data?: any }
/** Agents have no inbox. News for one is work for it. */
export const calls: ((bot: string, n: Note) => void)[] = []
/** People hear about pages they can open. An agent hears whenever it is called, and says so itself if the page is closed to it. */
export const hears = (user: string, page: string, l: Level = 'view') => isBot(user) || can(levelFor(user, page), l)
export function notify(user: string, n: Note) {
  if (isBot(user)) { for (const f of calls) f(user, n); return }
  const p = n.page ? pages.get(n.page) : null
  const ws = n.ws || p?.ws || null
  // Someone who turned a page's news off still hears about direct mentions and reminders.
  const f = n.page ? get('SELECT lvl FROM follows WHERE user=? AND page=?', user, n.page)?.lvl : null
  if (f === 'off' && !['mention', 'reminder', 'auto'].includes(n.kind)) return
  const id = newId()
  run('INSERT INTO notifs(id,user,ws,kind,page,by,data,ct) VALUES(?,?,?,?,?,?,?,?)', id, user, ws, n.kind, n.page || null, n.by || null, JSON.stringify(n.data || {}), Date.now())
  toUser(user, { t: 'notif', n: noteOut(get('SELECT * FROM notifs WHERE id=?', id)), unread: unread(user, ws) })
}
export const unread = (user: string, ws: string | null): number => get('SELECT count(*) n FROM notifs WHERE user=? AND (ws=? OR ws IS NULL) AND read IS NULL AND arch IS NULL', user, ws)!.n
export const noteOut = (r: any) => { const p = r.page ? pages.get(r.page) : null; return { ...r, data: js(r.data, {}), title: p?.title || '', icon: p?.icon || null } }
