// The company's own sign-in, so people come in with the email and password they already have:
// DigiTell Tasks when TASKS_URL is set, and the Project Management login form when PM_LOGIN_URL is.
import { Deny } from './access.ts'

/** What the company knows about someone, asked for only the first time they come in. */
export interface Known { name?: string; team?: string; photo?: { type: string; data: Buffer } }
const tasks = () => (process.env.TASKS_URL || '').replace(/\/$/, '')
export const companyDoor = (): 'tasks' | 'pm' | null => (tasks() ? 'tasks' : process.env.PM_LOGIN_URL ? 'pm' : null)

/** Is this email and password right? Null means no. With `curious`, the name, team and picture come along too. */
export async function askCompany(mail: string, pass: string, curious: boolean): Promise<Known | null> {
  if (tasks()) {
    try { return await askTasks(mail, pass, curious) } catch (e: any) {
      if (e instanceof Deny) throw e
      console.error('sign-in: DigiTell Tasks did not answer:', e.message)
      if (!process.env.PM_LOGIN_URL) throw new Deny('company_down', 503)
    }
  }
  return process.env.PM_LOGIN_URL ? askPM(process.env.PM_LOGIN_URL, mail, pass) : null
}

async function askTasks(email: string, password: string, curious: boolean): Promise<Known | null> {
  const ask = (to: string, o: RequestInit = {}, ms = 4000) => fetch(tasks() + to, { redirect: 'manual', signal: AbortSignal.timeout(ms), ...o })
  const r = await ask('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) }, 8000)
  await r.body?.cancel()
  if (r.status === 429) throw new Deny('slow_down', 429)
  if (r.status >= 500) throw new Error(`status ${r.status}`)
  const cookie = r.status === 200 ? r.headers.getSetCookie().map((c) => /^\s*(tid=[^;\s]+)/.exec(c)?.[1]).find(Boolean) : null
  if (!cookie) return null
  const who: Known = {}, headers = { cookie }
  if (curious) {
    try {
      const { me } = (await (await ask('/api/boot', { headers })).json()) as any
      who.name = String(me?.name || '').trim().slice(0, 100)
      who.team = String(me?.team || '').trim().slice(0, 100)
      const p = me?.photo ? await ask(`/photo/${encodeURIComponent(me.id)}`, { headers }) : null
      const type = p?.headers.get('content-type') || ''
      if (p?.ok && /^image\/(png|jpe?g|webp|gif)\b/.test(type)) { const data = Buffer.from(await p.arrayBuffer()); if (data.length < 8e6) who.photo = { type, data } }
    } catch (e: any) { console.error('sign-in: no name or picture from DigiTell Tasks:', e.message) } // they come in all the same
  }
  // Asking opened a session over there. Nobody uses it, so it is closed.
  ask('/api/logout', { method: 'POST', headers }).then((x) => x.body?.cancel()).catch(() => {})
  return who
}

/** Project Management answers its form with a redirect and its own cookie when they are right. */
async function askPM(url: string, email: string, password: string): Promise<Known | null> {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email, password }), redirect: 'manual', signal: AbortSignal.timeout(8000) })
    await r.body?.cancel()
    if (r.status >= 500) throw new Error(`status ${r.status}`)
    return r.status >= 300 && r.status < 400 && r.headers.getSetCookie().some((c) => /(^|\s)sid=[^;]/.test(c)) ? {} : null
  } catch (e: any) { console.error('sign-in: Project Management did not answer:', e.message); throw new Deny('company_down', 503) }
}
