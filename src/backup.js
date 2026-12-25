// Daily database backups. Uses SQLite's online backup API, so the app keeps running while it copies.
// Backups go to BACKUP_DIR (default: DATA_DIR/backups). For real protection, point BACKUP_DIR at a different
// disk or a mounted remote folder, so a lost server volume does not take the backups with it.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const db = require('./db');

const dir = process.env.BACKUP_DIR || path.join(db.dataDir, 'backups');
const keep = Math.max(1, Number(process.env.BACKUP_KEEP) || 14);
const hour = Number(process.env.BACKUP_HOUR ?? 3); // Riyadh time
const PREFIX = 'clinic-';

const riyadhNow = () => new Date(Date.now() + 3 * 3600e3);
const stamp = (d) => d.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');

function list() {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.startsWith(PREFIX) && f.endsWith('.db'))
    .map((f) => { const st = fs.statSync(path.join(dir, f)); return { file: f, size: st.size, at: st.mtime.toISOString() }; })
    .sort((a, b) => b.file.localeCompare(a.file));
}

let running = null;
let lastError = null;
async function run() {
  if (running) return running;
  running = (async () => {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${PREFIX}${stamp(riyadhNow())}.db`);
    const tmp = file + '.part';
    try {
      await db.backup(tmp);
      const check = new Database(tmp, { readonly: true });
      const ok = check.pragma('quick_check', { simple: true });
      check.close();
      if (ok !== 'ok') throw new Error('backup failed integrity check: ' + ok);
      fs.renameSync(tmp, file);
      for (const old of list().slice(keep)) fs.unlinkSync(path.join(dir, old.file));
      lastError = null;
      return path.basename(file);
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      lastError = { at: new Date().toISOString(), message: e.message };
      console.error('[backup]', e);
      throw e;
    } finally { running = null; }
  })();
  return running;
}

// The newest backup made today (Riyadh date), if any.
const doneToday = () => list().some((b) => b.file.startsWith(PREFIX + stamp(riyadhNow()).slice(0, 8)));

function schedule() {
  const tick = () => { if (riyadhNow().getUTCHours() >= hour && !doneToday()) run().catch(() => {}); };
  setTimeout(tick, 30e3).unref();
  setInterval(tick, 10 * 60e3).unref();
}

function status() {
  const all = list();
  return { last: all[0] ? { at: all[0].at, size: all[0].size } : null, count: all.length, keep, hour, error: lastError };
}

module.exports = { run, list, schedule, status, dir };
