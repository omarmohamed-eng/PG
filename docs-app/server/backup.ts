// Copies of the whole database: one every night, and one whenever an owner asks. They are kept in backups/ beside it.
// The copying is done by a small program of its own (deploy/snapshot.ts), so nobody who is working waits for it.
// Uploaded files are not in the copy. A file never changes once it is saved, so files/ can be copied at any time.
import type { Express, Request } from 'express'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { DATA, js, kvGet, kvSet } from './db.ts'
import { Deny } from './access.ts'
import { mainWs, who } from './auth.ts'
import { notify } from './notify.ts'
import { audit, def, limit } from './rpc.ts'
import { roles } from './store.ts'
import { toWall } from '../shared/dates.ts'

const DIR = path.join(DATA, 'backups')
const SNAP = path.resolve(import.meta.dirname, '../deploy/snapshot.ts')
const NAME = /^(day|hand|before)-[\w.-]+\.db$/
const HOUR = 3
const start = promisify(execFile)
export interface Copy { name: string; kind: string; at: number; size: number }

export const copies = (): Copy[] => (fs.existsSync(DIR) ? fs.readdirSync(DIR) : []).filter((f) => NAME.test(f))
  .map((name) => { const s = fs.statSync(path.join(DIR, name)); return { name, kind: name.split('-')[0], at: s.mtimeMs, size: s.size } }).sort((a, b) => b.at - a.at)

let busy: Promise<void> | null = null
/** One at a time: a second ask waits for the copy that is already being made. */
function save(name: string): Promise<void> {
  busy ??= start(process.execPath, ['--disable-warning=ExperimentalWarning', SNAP, path.join(DIR, name)], { timeout: 30 * 60000 })
    .then(() => { kvSet('backup.err', null) })
    .catch((e) => { console.error('backup', e.stderr || e.message); kvSet('backup.err', JSON.stringify({ at: Date.now() })); throw new Deny('backup_failed', 500) })
    .finally(() => { busy = null })
  return busy
}
const owners = () => { const w = mainWs(); return w ? [...roles.get(w.id)!].filter(([, r]) => r === 'owner').map(([u]) => ({ u, ws: w.id })) : [] }
const tz = () => process.env.TZ_NAME || 'Asia/Riyadh'
const stamp = (now: number) => new Date(toWall(now, tz())).toISOString().slice(0, 16)

/** Makes tonight's copy if it is time and it is not there yet. A failure is told to the owners once a day, and tried again in an hour. */
let next = 0
export async function nightly(now = Date.now()) {
  const wall = stamp(now), name = `day-${wall.slice(0, 10)}.db`
  if (+wall.slice(11, 13) < HOUR || now < next || fs.existsSync(path.join(DIR, name))) return false
  try { await save(name); return true } catch {
    next = now + 3600000
    if (kvGet('backup.told') !== name) { kvSet('backup.told', name); for (const o of owners()) notify(o.u, { kind: 'backup', ws: o.ws }) }
    return false
  }
}
/** The file holds every workspace on the server, so only owners of the first one may see to it. */
const boss = (uid: string | null) => { const w = mainWs(); if (!w || !uid || roles.get(w.id)?.get(uid) !== 'owner') throw new Deny('need_owner'); return w.id }

def({
  'backup.list': (c) => { boss(c.uid); return { list: copies(), err: js(kvGet('backup.err')), hour: HOUR, tz: tz() } },
  'backup.now': async (c) => {
    const ws = boss(c.uid)
    limit('backup', 6, 3600000)
    await save(`hand-${stamp(Date.now()).replace(/\D/g, '')}-${process.hrtime.bigint() % 1000n}.db`)
    audit(c, ws, 'backup.new')
    return { list: copies() }
  },
})
export function backupRoutes(app: Express) {
  app.get('/api/backup/:name', (req: Request, res, go) => {
    try {
      const uid = who(req.headers.cookie)?.uid || null, ws = boss(uid), name = String(req.params.name)
      if (!NAME.test(name) || !fs.existsSync(path.join(DIR, name))) throw new Deny('not_found', 404)
      audit({ uid, ip: req.ip }, ws, 'backup.get', null, { name })
      res.setHeader('Cache-Control', 'no-store')
      res.download(name, name, { root: DIR, cacheControl: false }, (e) => { if (e && !res.headersSent) go(e) })
    } catch (e) { go(e) }
  })
}
