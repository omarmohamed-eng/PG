// Copies the whole database into one new file. Safe while the server is running.
//   node deploy/snapshot.js /app/data/backups/before-v2.db
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const to = process.argv[2];
if (!to || fs.existsSync(to)) throw new Error('Give the name of a file that does not exist yet.');
fs.mkdirSync(path.dirname(to), { recursive: true });
const db = new DatabaseSync(process.env.DB_FILE || 'data/sprint.db');
db.exec(`VACUUM INTO '${to.replaceAll("'", "''")}'`);
db.close();
// The copies made before a new version: the last ten are enough.
const dir = path.dirname(to),
  at = (f) => fs.statSync(path.join(dir, f)).mtimeMs;
const old = fs
  .readdirSync(dir)
  .filter((f) => /^before-.*\.db$/.test(f))
  .sort((a, b) => at(b) - at(a))
  .slice(10);
for (const f of old) fs.rmSync(path.join(dir, f));
console.log(`${to}: ${Math.round(fs.statSync(to).size / 1024)} KB`);
