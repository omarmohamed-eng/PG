// DEMO=1: a place to try things. Example people and pages, no passwords, and after some hours everything starts again.
// The link people get carries a code (DEMO_CODE), so strangers and robots cannot use the place for their own ends.
import type { Request, Response } from 'express'
import { execFile } from 'node:child_process'
import path from 'node:path'
import { secret, limit, str } from './rpc.ts'
import { Deny } from './access.ts'
import { mainWs, setupCode, startSession, userOut } from './auth.ts'
import { roles, users } from './store.ts'

export const demo = { on: !!process.env.DEMO, ready: !process.env.DEMO, until: 0 }
const HOURS = +(process.env.DEMO_HOURS || 12)

/** Who a visitor can come in as. */
export function demoDoor() {
  const r = mainWs() && roles.get(mainWs()!.id)
  return demo.on ? { until: demo.until, people: r ? [...r].map(([id, role]) => { const { email: _e, ...u } = userOut(users.get(id)!); return { ...u, role } }) : [] } : undefined
}
export function demoEnter(req: Request, res: Response) {
  if (!demo.on) throw new Deny('not_found', 404)
  limit('demo:' + req.ip, 60, 15 * 60000)
  if (process.env.DEMO_CODE && req.body?.code !== process.env.DEMO_CODE) throw new Deny('demo_code')
  const id = str(req.body?.id, 40, 'id')
  if (!users.has(id)) throw new Deny('not_found', 404)
  startSession(id, req, res)
  return { ok: true }
}
/** Fills the empty app through its own front door, then opens it. When the time is up the program ends, and Docker starts it fresh. */
export function demoStart(port: number) {
  if (!demo.on) return
  if (users.size) { console.error('DEMO is for an empty data folder only. This one has accounts in it.'); process.exit(1) }
  demo.until = Date.now() + HOURS * 3600000
  setTimeout(() => process.exit(0), HOURS * 3600000)
  const file = path.resolve(import.meta.dirname, '../tools/demo.ts')
  execFile(process.execPath, ['--disable-warning=ExperimentalWarning', file, `http://127.0.0.1:${port}`, setupCode() || ''], { env: { ...process.env, DEMO_PASS: secret() } }, (e, _out, err) => {
    if (e) { console.error('demo', err || e.message); process.exit(1) }
    demo.ready = true
    console.log('The example data is ready')
  })
}
