// قاعدة البيانات: SQLite المدمجة في Node. كل جدول فيه gym_id لفصل بيانات كل صالة.
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

function open(file) {
  const dbFile = file || process.env.GYM_DB || path.join(__dirname, 'data', 'gym.db');
  if (dbFile !== ':memory:') fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS gyms (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, city TEXT, phone TEXT,
      currency TEXT NOT NULL DEFAULT 'ر.س', created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      role TEXT NOT NULL CHECK (role IN ('owner','coach','member')),
      name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
      coach_id INTEGER REFERENCES users(id), gender TEXT, goal TEXT, specialty TEXT,
      diet TEXT, active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS plans (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      name TEXT NOT NULL, days INTEGER NOT NULL, price REAL NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS subscriptions (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id), plan_id INTEGER REFERENCES plans(id),
      plan_name TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
      price REAL NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id),
      subscription_id INTEGER REFERENCES subscriptions(id),
      amount REAL NOT NULL, method TEXT NOT NULL DEFAULT 'نقدي',
      paid_on TEXT NOT NULL, note TEXT
    );
    CREATE TABLE IF NOT EXISTS checkins (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id),
      day TEXT NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (member_id, day)
    );
    CREATE TABLE IF NOT EXISTS workouts (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id), coach_id INTEGER REFERENCES users(id),
      title TEXT NOT NULL, day TEXT, exercises TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS workout_logs (
      id INTEGER PRIMARY KEY, workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL,
      UNIQUE (workout_id, day)
    );
    CREATE TABLE IF NOT EXISTS progress (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL,
      weight REAL, body_fat REAL, note TEXT
    );
    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      coach_id INTEGER REFERENCES users(id), title TEXT NOT NULL,
      day TEXT NOT NULL, time TEXT NOT NULL, capacity INTEGER NOT NULL DEFAULT 15
    );
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES users(id),
      UNIQUE (class_id, member_id)
    );
    CREATE INDEX IF NOT EXISTS idx_users_gym ON users(gym_id, role);
    CREATE INDEX IF NOT EXISTS idx_subs_member ON subscriptions(member_id, end_date);
    CREATE INDEX IF NOT EXISTS idx_pay_gym ON payments(gym_id, paid_on);
    CREATE INDEX IF NOT EXISTS idx_chk_gym ON checkins(gym_id, day);
  `);
  // أعمدة أضيفت بعد النسخة الأولى
  const addColumn = (table, col, type) => {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  };
  addColumn('users', 'photo', 'BLOB');
  addColumn('users', 'photo_v', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('users', 'code', 'TEXT');
  addColumn('workouts', 'focus', "TEXT NOT NULL DEFAULT ''");
  addColumn('classes', 'photo', "TEXT NOT NULL DEFAULT ''");
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_code ON users(code)');
  // مزايا يناير: التجميد، أوقات الرجال والسيدات، هات صاحبك، طلبات التجديد، متابعة الغياب
  addColumn('gyms', 'freeze_max', 'INTEGER NOT NULL DEFAULT 30');
  addColumn('gyms', 'risk_days', 'INTEGER NOT NULL DEFAULT 10');
  addColumn('gyms', 'referral_days', 'INTEGER NOT NULL DEFAULT 7');
  addColumn('users', 'bonus_days', 'INTEGER NOT NULL DEFAULT 0');
  db.exec(`
    CREATE TABLE IF NOT EXISTS freezes (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id), subscription_id INTEGER NOT NULL REFERENCES subscriptions(id),
      start_date TEXT NOT NULL, days INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')), decided_at TEXT
    );
    CREATE TABLE IF NOT EXISTS gender_hours (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
      gender TEXT NOT NULL CHECK (gender IN ('ذكر','أنثى')), start TEXT NOT NULL, end TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS invites (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      referrer_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, phone TEXT NOT NULL,
      token TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','visited','joined')),
      visit_day TEXT, joined_member_id INTEGER REFERENCES users(id), reward_days INTEGER, rewarded_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS renew_requests (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id), plan_id INTEGER NOT NULL REFERENCES plans(id),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','rejected','cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')), decided_at TEXT
    );
    CREATE TABLE IF NOT EXISTS outreach (
      id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id),
      member_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_freeze_member ON freezes(member_id, status);
    CREATE INDEX IF NOT EXISTS idx_hours_gym ON gender_hours(gym_id, gender, weekday);
    CREATE INDEX IF NOT EXISTS idx_inv_gym ON invites(gym_id, status);
    CREATE INDEX IF NOT EXISTS idx_renew_gym ON renew_requests(gym_id, status);
  `);
  return db;
}

module.exports = { open };
