// Copies the whole database into one new file, checks the copy, and clears out the oldest ones. Safe while the app is running.
//   node deploy/snapshot.ts /app/data/backups/before-1a2b3c4.db
// Copies made before a new version (before-) keep the last ten, the nightly ones (day-) two weeks, and those made by hand (hand-) the last five.
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'

const KEEP: Record<string, number> = { before: 10, day: +(process.env.KEEP_DAYS || 14), hand: 5 }
const to = process.argv[2]
if (!to || fs.existsSync(to)) throw new Error('Give the name of a file that does not exist yet.')
const dir = path.dirname(to), part = to + '.part'
fs.mkdirSync(dir, { recursive: true })
fs.rmSync(part, { force: true })
const db = new DatabaseSync(path.join(process.env.DATA_DIR || 'data', 'docs.db'))
db.exec(`PRAGMA busy_timeout=20000; VACUUM INTO '${part.replaceAll("'", "''")}'`)
db.close()
const copy = new DatabaseSync(part, { readOnly: true })
const said = Object.values(copy.prepare('PRAGMA quick_check(1)').get() as object)[0]
copy.close()
if (said !== 'ok') { fs.rmSync(part); throw new Error('The copy is damaged: ' + said) }
fs.renameSync(part, to)

const kind = /^([a-z]+)-.*\.db$/.exec(path.basename(to))?.[1] || ''
if (KEEP[kind]) {
  const at = (f: string) => fs.statSync(path.join(dir, f)).mtimeMs
  const all = fs.readdirSync(dir).filter((f) => f.startsWith(kind + '-') && f.endsWith('.db')).sort((a, b) => at(b) - at(a))
  for (const f of all.slice(KEEP[kind])) fs.rmSync(path.join(dir, f))
}
console.log(`${path.basename(to)}: ${Math.ceil(fs.statSync(to).size / 1024)} KB`)
