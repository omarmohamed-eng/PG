const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

// المبالغ بالقرش أو الهللة. الأيام نص YYYY-MM-DD بتوقيت الحضانة، واللحظات ISO بتوقيت UTC.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS nurseries (id INTEGER PRIMARY KEY, name TEXT NOT NULL, country TEXT NOT NULL DEFAULT 'EG', settings TEXT NOT NULL DEFAULT '{}',
  receipt_seq INTEGER NOT NULL DEFAULT 0, secret TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL REFERENCES nurseries(id), name TEXT NOT NULL, phone TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('manager','accountant','reception','teacher','parent')), gender TEXT NOT NULL DEFAULT 'f', pass TEXT, invite_hash TEXT, invite_until TEXT,
  job TEXT NOT NULL DEFAULT '', salary INTEGER NOT NULL DEFAULT 0, hired TEXT, photo INTEGER, active INTEGER NOT NULL DEFAULT 1, seen_at TEXT, delete_asked TEXT, UNIQUE (nursery_id, phone));
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, user_id INTEGER NOT NULL, kind TEXT, ref INTEGER, mime TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS files_ref ON files (kind, ref);

CREATE TABLE IF NOT EXISTS rooms (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, name TEXT NOT NULL, pic TEXT NOT NULL DEFAULT 'honeybee', color TEXT NOT NULL DEFAULT 'violet', capacity INTEGER NOT NULL DEFAULT 14,
  ratio INTEGER, age_from INTEGER, age_to INTEGER, active INTEGER NOT NULL DEFAULT 1, UNIQUE (nursery_id, name));
CREATE TABLE IF NOT EXISTS room_staff (room_id INTEGER NOT NULL REFERENCES rooms(id), user_id INTEGER NOT NULL REFERENCES users(id), lead INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (room_id, user_id));
CREATE TABLE IF NOT EXISTS plans (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, name TEXT NOT NULL, amount INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS children (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, name TEXT NOT NULL, gender TEXT NOT NULL DEFAULT 'f', birth TEXT, room_id INTEGER REFERENCES rooms(id), plan_id INTEGER REFERENCES plans(id),
  photo INTEGER, joined TEXT NOT NULL, left_on TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','left')),
  allergies TEXT NOT NULL DEFAULT '[]', health TEXT NOT NULL DEFAULT '', blood TEXT NOT NULL DEFAULT '', doctor TEXT NOT NULL DEFAULT '', food TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  photo_ok INTEGER NOT NULL DEFAULT 0, group_ok INTEGER NOT NULL DEFAULT 0, disc_kind TEXT NOT NULL DEFAULT 'none' CHECK (disc_kind IN ('none','pct','fixed')), disc INTEGER NOT NULL DEFAULT 0, disc_why TEXT NOT NULL DEFAULT '',
  play_min INTEGER, play_off TEXT NOT NULL DEFAULT '[]', docs TEXT NOT NULL DEFAULT '{}');
CREATE INDEX IF NOT EXISTS child_room ON children (nursery_id, room_id);
CREATE TABLE IF NOT EXISTS guardians (child_id INTEGER NOT NULL REFERENCES children(id), user_id INTEGER NOT NULL REFERENCES users(id), relation TEXT NOT NULL, main INTEGER NOT NULL DEFAULT 0, can_pickup INTEGER NOT NULL DEFAULT 1, sees_fees INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (child_id, user_id));
-- اللي مسموح لهم يستلموا الطفل غير أولياء الأمور، واللي ممنوعين
CREATE TABLE IF NOT EXISTS persons (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, child_id INTEGER NOT NULL REFERENCES children(id), name TEXT NOT NULL, relation TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', photo INTEGER,
  only_day TEXT, status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','blocked','removed')), by_id INTEGER NOT NULL, decided_by INTEGER, note TEXT NOT NULL DEFAULT '', at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, child_id INTEGER NOT NULL REFERENCES children(id), month TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'month' CHECK (kind IN ('month','extra')), title TEXT NOT NULL,
  amount INTEGER NOT NULL, discount INTEGER NOT NULL DEFAULT 0, why TEXT NOT NULL DEFAULT '', due TEXT NOT NULL, created_at TEXT NOT NULL, void_at TEXT, void_why TEXT, event_id INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS inv_month ON invoices (child_id, month) WHERE kind = 'month' AND void_at IS NULL;
CREATE INDEX IF NOT EXISTS inv_n ON invoices (nursery_id, month);
CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, child_id INTEGER NOT NULL REFERENCES children(id), amount INTEGER NOT NULL CHECK (amount > 0), method TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', proof INTEGER,
  status TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','claimed','rejected','void')), receipt INTEGER, note TEXT NOT NULL DEFAULT '', at TEXT NOT NULL, day TEXT NOT NULL, by_id INTEGER NOT NULL, decided_by INTEGER, why TEXT NOT NULL DEFAULT '');
CREATE UNIQUE INDEX IF NOT EXISTS pay_receipt ON payments (nursery_id, receipt) WHERE receipt IS NOT NULL;
CREATE TABLE IF NOT EXISTS pay_items (payment_id INTEGER NOT NULL REFERENCES payments(id), invoice_id INTEGER NOT NULL REFERENCES invoices(id), amount INTEGER NOT NULL CHECK (amount > 0), PRIMARY KEY (payment_id, invoice_id));
CREATE TABLE IF NOT EXISTS reminders (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, child_id INTEGER NOT NULL, by_id INTEGER, at TEXT NOT NULL, amount INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, day TEXT NOT NULL, cat TEXT NOT NULL, amount INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', by_id INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS attendance (child_id INTEGER NOT NULL REFERENCES children(id), day TEXT NOT NULL, nursery_id INTEGER NOT NULL, status TEXT NOT NULL CHECK (status IN ('in','out','absent')),
  in_at TEXT, in_by INTEGER, in_with TEXT, out_at TEXT, out_by INTEGER, out_with TEXT, out_how TEXT, reason TEXT NOT NULL DEFAULT '', eta TEXT, eta_who TEXT, PRIMARY KEY (child_id, day));
CREATE INDEX IF NOT EXISTS att_day ON attendance (nursery_id, day);
CREATE TABLE IF NOT EXISTS staff_days (user_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL, nursery_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'in' CHECK (status IN ('in','absent','leave')), in_at TEXT, out_at TEXT, note TEXT NOT NULL DEFAULT '', PRIMARY KEY (user_id, day));
CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, child_id INTEGER NOT NULL REFERENCES children(id), day TEXT NOT NULL, at TEXT NOT NULL, end_at TEXT, kind TEXT NOT NULL, value TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', by_id INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS log_child ON logs (child_id, day);
CREATE TABLE IF NOT EXISTS menu (nursery_id INTEGER NOT NULL, day TEXT NOT NULL, meal TEXT NOT NULL, body TEXT NOT NULL, allergens TEXT NOT NULL DEFAULT '[]', PRIMARY KEY (nursery_id, day, meal));
CREATE TABLE IF NOT EXISTS meds (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, child_id INTEGER NOT NULL REFERENCES children(id), name TEXT NOT NULL, dose TEXT NOT NULL, times TEXT NOT NULL, from_day TEXT NOT NULL, to_day TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','stopped')), by_id INTEGER NOT NULL, decided_by INTEGER, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS med_given (med_id INTEGER NOT NULL REFERENCES meds(id), day TEXT NOT NULL, time TEXT NOT NULL, at TEXT NOT NULL, by_id INTEGER NOT NULL, PRIMARY KEY (med_id, day, time));
CREATE TABLE IF NOT EXISTS incidents (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, child_id INTEGER NOT NULL REFERENCES children(id), at TEXT NOT NULL, place TEXT NOT NULL, what TEXT NOT NULL, action TEXT NOT NULL, by_id INTEGER NOT NULL, seen_at TEXT, seen_by INTEGER);
CREATE TABLE IF NOT EXISTS growth (child_id INTEGER NOT NULL REFERENCES children(id), day TEXT NOT NULL, height REAL, weight REAL, by_id INTEGER NOT NULL, PRIMARY KEY (child_id, day));

CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, room_id INTEGER, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', area TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('wait','live','no')), by_id INTEGER NOT NULL, ok_by INTEGER, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS post_kids (post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, child_id INTEGER NOT NULL REFERENCES children(id), PRIMARY KEY (post_id, child_id));
CREATE INDEX IF NOT EXISTS pk_child ON post_kids (child_id);
CREATE TABLE IF NOT EXISTS likes (post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, PRIMARY KEY (post_id, user_id));
-- الغرف: c:رقم محادثة طفل مع الحضانة، r:رقم رسايل الفصل، all تعميم للحضانة كلها
CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, room TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), body TEXT NOT NULL, file INTEGER, need_ack INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS msg_room ON messages (nursery_id, room, id);
CREATE TABLE IF NOT EXISTS reads (nursery_id INTEGER NOT NULL, room TEXT NOT NULL, user_id INTEGER NOT NULL, last_id INTEGER NOT NULL, PRIMARY KEY (nursery_id, room, user_id));
CREATE TABLE IF NOT EXISTS acks (message_id INTEGER NOT NULL REFERENCES messages(id), user_id INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (message_id, user_id));
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, day TEXT NOT NULL, to_day TEXT, time TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', consent INTEGER NOT NULL DEFAULT 0, fee INTEGER NOT NULL DEFAULT 0, rooms TEXT NOT NULL DEFAULT '[]', by_id INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS event_answers (event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE, child_id INTEGER NOT NULL REFERENCES children(id), answer TEXT NOT NULL CHECK (answer IN ('yes','no')), by_id INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (event_id, child_id));

CREATE TABLE IF NOT EXISTS skills (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, area TEXT NOT NULL, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS assess (child_id INTEGER NOT NULL REFERENCES children(id), skill_id INTEGER NOT NULL REFERENCES skills(id), level INTEGER NOT NULL CHECK (level IN (0,1,2)), at TEXT NOT NULL, by_id INTEGER NOT NULL, PRIMARY KEY (child_id, skill_id));
CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, child_id INTEGER NOT NULL REFERENCES children(id), title TEXT NOT NULL, good TEXT NOT NULL, next TEXT NOT NULL, data TEXT NOT NULL, by_id INTEGER NOT NULL, at TEXT NOT NULL, seen_at TEXT);
CREATE TABLE IF NOT EXISTS weeks (room_id INTEGER NOT NULL REFERENCES rooms(id), week TEXT NOT NULL, theme TEXT NOT NULL DEFAULT '', letter TEXT NOT NULL DEFAULT '', number INTEGER, color TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', games TEXT NOT NULL DEFAULT '[]', by_id INTEGER NOT NULL, PRIMARY KEY (room_id, week));
CREATE TABLE IF NOT EXISTS plays (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, child_id INTEGER NOT NULL REFERENCES children(id), game TEXT NOT NULL, level INTEGER NOT NULL, good INTEGER NOT NULL, total INTEGER NOT NULL, stars INTEGER NOT NULL, secs INTEGER NOT NULL, items TEXT NOT NULL DEFAULT '{}', place TEXT NOT NULL DEFAULT 'home', day TEXT NOT NULL, at TEXT NOT NULL, key TEXT UNIQUE);
CREATE INDEX IF NOT EXISTS play_child ON plays (child_id, day);
CREATE TABLE IF NOT EXISTS stars (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, child_id INTEGER NOT NULL REFERENCES children(id), n INTEGER NOT NULL, why TEXT NOT NULL, by_id INTEGER, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS stickers (child_id INTEGER NOT NULL REFERENCES children(id), pic TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (child_id, pic));
-- صوت مدرسة الحضانة بدل صوت الكمبيوتر في الألعاب
CREATE TABLE IF NOT EXISTS voices (nursery_id INTEGER NOT NULL, k TEXT NOT NULL, file INTEGER NOT NULL, by_id INTEGER NOT NULL, PRIMARY KEY (nursery_id, k));

CREATE TABLE IF NOT EXISTS leads (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, child TEXT NOT NULL, birth TEXT, parent TEXT NOT NULL, phone TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN ('new','visit','wait','joined','lost')), next_day TEXT, note TEXT NOT NULL DEFAULT '', child_id INTEGER, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), child_id INTEGER, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '', icon TEXT NOT NULL DEFAULT 'bell', urgent INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL, read_at TEXT, pushed INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS notes_user ON notes (user_id, id);
CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, sub TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, nursery_id INTEGER NOT NULL, user_id INTEGER, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
`;

function open(file = process.env.DB_FILE || path.join(__dirname, 'data', 'nursery.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  return db;
}
module.exports = { open };
