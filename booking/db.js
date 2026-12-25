const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL, name_en TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', title_en TEXT NOT NULL DEFAULT '',
  photo TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
  pass TEXT, invite_hash TEXT, invite_exp INTEGER, active INTEGER NOT NULL DEFAULT 1,
  tz TEXT NOT NULL DEFAULT 'Asia/Riyadh', weekly TEXT NOT NULL, meet_link TEXT NOT NULL DEFAULT '',
  notify INTEGER NOT NULL DEFAULT 0, google_token TEXT, google_email TEXT, google_error TEXT);
CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, exp INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS overrides (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, date TEXT NOT NULL,
  hours TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', PRIMARY KEY (user_id, date));
CREATE TABLE IF NOT EXISTS types (
  id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, name_en TEXT NOT NULL DEFAULT '',
  about TEXT NOT NULL DEFAULT '', about_en TEXT NOT NULL DEFAULT '', mins INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('solo','round','collective','group')), capacity INTEGER NOT NULL DEFAULT 1,
  step INTEGER NOT NULL DEFAULT 30, buffer_before INTEGER NOT NULL DEFAULT 0, buffer_after INTEGER NOT NULL DEFAULT 0,
  notice_mins INTEGER NOT NULL DEFAULT 240, horizon_days INTEGER NOT NULL DEFAULT 60, daily_max INTEGER NOT NULL DEFAULT 0,
  location TEXT NOT NULL DEFAULT 'meet' CHECK (location IN ('meet','phone','place')), place TEXT NOT NULL DEFAULT '',
  cover TEXT NOT NULL DEFAULT 'riyadh', questions TEXT NOT NULL DEFAULT '[]', reminders TEXT NOT NULL DEFAULT '[1440,60]',
  active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS type_hosts (type_id INTEGER NOT NULL REFERENCES types(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (type_id, user_id));
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE, type_id INTEGER NOT NULL REFERENCES types(id),
  start INTEGER NOT NULL, end INTEGER NOT NULL, before INTEGER NOT NULL DEFAULT 0, after INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled','attended','no_show')),
  name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', company TEXT NOT NULL DEFAULT '',
  tz TEXT NOT NULL, lang TEXT NOT NULL DEFAULT 'ar', answers TEXT NOT NULL DEFAULT '[]', source TEXT NOT NULL DEFAULT '',
  meet_url TEXT NOT NULL DEFAULT '', event_id TEXT, sync TEXT NOT NULL DEFAULT 'none', sync_tries INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', cancel_reason TEXT NOT NULL DEFAULT '', cancelled_by TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS bookings_start ON bookings(start);
CREATE TABLE IF NOT EXISTS booking_hosts (booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY (booking_id, user_id));
CREATE INDEX IF NOT EXISTS booking_hosts_user ON booking_hosts(user_id);
CREATE TABLE IF NOT EXISTS routes (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, title_en TEXT NOT NULL DEFAULT '',
  question TEXT NOT NULL, question_en TEXT NOT NULL DEFAULT '', options TEXT NOT NULL, cover TEXT NOT NULL DEFAULT 'riyadh', active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, due INTEGER NOT NULL, for_start INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'waiting', tries INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT '', sent INTEGER);
CREATE INDEX IF NOT EXISTS outbox_due ON outbox(state, due);
CREATE TABLE IF NOT EXISTS seasons (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, from_date TEXT NOT NULL, to_date TEXT NOT NULL, weekly TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS closed (date TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS links (id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, type_id INTEGER NOT NULL REFERENCES types(id) ON DELETE CASCADE, name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '', company TEXT NOT NULL DEFAULT '', max_uses INTEGER NOT NULL DEFAULT 1, uses INTEGER NOT NULL DEFAULT 0, exp INTEGER, created_by INTEGER, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS polls (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', type_id INTEGER NOT NULL REFERENCES types(id) ON DELETE CASCADE,
  options TEXT NOT NULL, booking_id INTEGER, created_by INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS votes (poll_id INTEGER NOT NULL REFERENCES polls(id) ON DELETE CASCADE, email TEXT NOT NULL COLLATE NOCASE, name TEXT NOT NULL, tz TEXT NOT NULL, lang TEXT NOT NULL, choices TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (poll_id, email));
CREATE TABLE IF NOT EXISTS waitlist (id INTEGER PRIMARY KEY, type_id INTEGER NOT NULL REFERENCES types(id) ON DELETE CASCADE, date TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE, phone TEXT NOT NULL DEFAULT '',
  tz TEXT NOT NULL, lang TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'waiting', tries INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rules (id INTEGER PRIMARY KEY, name TEXT NOT NULL, trigger TEXT NOT NULL, delay INTEGER NOT NULL DEFAULT 0, type_id INTEGER REFERENCES types(id) ON DELETE CASCADE, action TEXT NOT NULL, config TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, rule_id INTEGER NOT NULL REFERENCES rules(id) ON DELETE CASCADE, booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE, due INTEGER NOT NULL, for_start INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'waiting', tries INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '', done INTEGER);
CREATE INDEX IF NOT EXISTS runs_due ON runs(state, due);
CREATE TABLE IF NOT EXISTS clients (email TEXT PRIMARY KEY COLLATE NOCASE, tags TEXT NOT NULL DEFAULT '[]', note TEXT NOT NULL DEFAULT '', blocked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS notices (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, booking_id INTEGER, text TEXT NOT NULL, start INTEGER, created INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS notices_user ON notices(user_id, created);
-- A day may be a holiday in one country only. An empty country means everyone.
CREATE TABLE IF NOT EXISTS holidays (date TEXT NOT NULL, country TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, PRIMARY KEY (date, country));
CREATE TABLE IF NOT EXISTS visits (day TEXT NOT NULL, type_id INTEGER NOT NULL REFERENCES types(id) ON DELETE CASCADE, source TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, type_id, source));
`);
  // Columns added after the first release. Each runs once on an older database.
  const columns = {
    users: ["bio TEXT NOT NULL DEFAULT ''", "bio_en TEXT NOT NULL DEFAULT ''", "color TEXT NOT NULL DEFAULT ''", 'feed_key TEXT', "tasks_name TEXT NOT NULL DEFAULT ''", "country TEXT NOT NULL DEFAULT ''"],
    types: ["places TEXT NOT NULL DEFAULT '[]'", "durations TEXT NOT NULL DEFAULT '[]'", "design TEXT NOT NULL DEFAULT '{}'", "form TEXT NOT NULL DEFAULT '{}'", "thanks TEXT NOT NULL DEFAULT '{}'", 'hours TEXT',
      'approval INTEGER NOT NULL DEFAULT 0', 'guests INTEGER NOT NULL DEFAULT 0', 'repeat_max INTEGER NOT NULL DEFAULT 0', 'client_max INTEGER NOT NULL DEFAULT 0', 'weekly_max INTEGER NOT NULL DEFAULT 0',
      "from_date TEXT NOT NULL DEFAULT ''", "to_date TEXT NOT NULL DEFAULT ''", 'waitlist INTEGER NOT NULL DEFAULT 0', 'secret INTEGER NOT NULL DEFAULT 0', 'rating INTEGER NOT NULL DEFAULT 0'],
    type_hosts: ['weight INTEGER NOT NULL DEFAULT 1'],
    bookings: ["place_kind TEXT NOT NULL DEFAULT ''", "place_detail TEXT NOT NULL DEFAULT ''", "guests TEXT NOT NULL DEFAULT '[]'", 'waiting INTEGER NOT NULL DEFAULT 0', 'series TEXT', 'rating INTEGER', "rating_note TEXT NOT NULL DEFAULT ''"],
  };
  for (const [table, list] of Object.entries(columns)) {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const c of list) if (!have.has(c.split(' ')[0])) db.exec(`ALTER TABLE ${table} ADD COLUMN ${c}`);
  }
  // Company holidays used to be one list for everyone.
  db.exec("BEGIN; INSERT OR IGNORE INTO holidays(date,country,name) SELECT date,'',name FROM closed; DELETE FROM closed; COMMIT");
  const cache = new Map();
  const q = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
  return {
    raw: db,
    all: (sql, ...a) => q(sql).all(...a),
    get: (sql, ...a) => q(sql).get(...a),
    run: (sql, ...a) => q(sql).run(...a),
    // Synchronous on purpose: nothing else can run between the check and the write.
    tx(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    setting(key, fallback = '') { const r = q('SELECT value FROM settings WHERE key=?').get(key); return r ? r.value : fallback; },
    set(key, value) { q('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value)); },
    close: () => db.close(),
  };
}
module.exports = { open };
