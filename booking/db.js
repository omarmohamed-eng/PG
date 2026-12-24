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
`);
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
