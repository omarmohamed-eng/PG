// Restore the database from a backup. Stop the app first, then run:
//   node src/restore.js            (lists backups)
//   node src/restore.js <file>     (restores that backup; the current database is kept as clinic.db.before-restore-<time>)
const fs = require('fs');
const path = require('path');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const dir = process.env.BACKUP_DIR || path.join(dataDir, 'backups');
const target = path.join(dataDir, 'clinic.db');
const name = process.argv[2];
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.db')).sort().reverse() : [];

if (!name) {
  console.log(files.length ? `Backups in ${dir}:\n` + files.join('\n') : `No backups in ${dir}`);
  process.exit(0);
}
const src = path.join(dir, path.basename(name));
if (!fs.existsSync(src)) { console.error('Backup not found: ' + src); process.exit(1); }
const Database = require('better-sqlite3');
const check = new Database(src, { readonly: true });
const ok = check.pragma('integrity_check', { simple: true });
check.close();
if (ok !== 'ok') { console.error('Backup failed integrity check: ' + ok); process.exit(1); }
const stamp = new Date().toISOString().replace(/[-:.]/g, '').slice(0, 15);
if (fs.existsSync(target)) fs.renameSync(target, `${target}.before-restore-${stamp}`);
for (const ext of ['-wal', '-shm']) fs.rmSync(target + ext, { force: true });
fs.copyFileSync(src, target);
console.log(`Restored ${path.basename(src)}. Start the app again.`);
