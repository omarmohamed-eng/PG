const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

// المبالغ بالقرش أو الهللة. الأيام نص YYYY-MM-DD بتوقيت المدرسة، واللحظات ISO بتوقيت UTC.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS schools (id INTEGER PRIMARY KEY, name TEXT NOT NULL, country TEXT NOT NULL DEFAULT 'EG',
  gate_token TEXT NOT NULL UNIQUE, gate_secret TEXT NOT NULL, settings TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL REFERENCES schools(id), name TEXT NOT NULL, phone TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('principal','deputy','supervisor','teacher','accountant')), gender TEXT NOT NULL DEFAULT 'm', pass TEXT,
  invite_hash TEXT, invite_until TEXT, nisab INTEGER NOT NULL DEFAULT 20, rate INTEGER, arrive TEXT NOT NULL DEFAULT 'day', can_extra INTEGER NOT NULL DEFAULT 1,
  leave_days REAL NOT NULL DEFAULT 21, active INTEGER NOT NULL DEFAULT 1, left_on TEXT, UNIQUE (school_id, phone));
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS subjects (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, name TEXT NOT NULL, supervisor_id INTEGER REFERENCES users(id), UNIQUE (school_id, name));
CREATE TABLE IF NOT EXISTS teaches (user_id INTEGER NOT NULL REFERENCES users(id), subject_id INTEGER NOT NULL REFERENCES subjects(id), PRIMARY KEY (user_id, subject_id));
CREATE TABLE IF NOT EXISTS classes (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, name TEXT NOT NULL, section TEXT NOT NULL DEFAULT '', UNIQUE (school_id, name));

-- مواعيد الحصص: أكثر من نظام (عادي، رمضان، امتحانات)، والتقويم يحدد أي نظام لكل يوم
CREATE TABLE IF NOT EXISTS bells (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, name TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0, periods TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS calendar (school_id INTEGER NOT NULL, day TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', bell_id INTEGER REFERENCES bells(id), PRIMARY KEY (school_id, day));

-- كل حصة لها بداية ونهاية سريان، فتعديل الجدول لا يغيّر الأيام اللي فاتت
CREATE TABLE IF NOT EXISTS slots (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, weekday INTEGER NOT NULL, period INTEGER NOT NULL, class_id INTEGER NOT NULL REFERENCES classes(id),
  subject_id INTEGER NOT NULL REFERENCES subjects(id), teacher_id INTEGER NOT NULL REFERENCES users(id), from_day TEXT NOT NULL, to_day TEXT);
CREATE INDEX IF NOT EXISTS slots_day ON slots (school_id, weekday, from_day);

CREATE TABLE IF NOT EXISTS attendance (user_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL, school_id INTEGER NOT NULL, status TEXT NOT NULL CHECK (status IN ('present','absent')),
  in_at TEXT, out_at TEXT, late_min INTEGER NOT NULL DEFAULT 0, method TEXT NOT NULL, device TEXT, flag TEXT, note TEXT, by_id INTEGER, PRIMARY KEY (user_id, day));
CREATE INDEX IF NOT EXISTS att_day ON attendance (school_id, day);
CREATE TABLE IF NOT EXISTS leaves (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL, from_day TEXT NOT NULL, to_day TEXT NOT NULL,
  p_from INTEGER, p_to INTEGER, note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', answer TEXT, decided_by INTEGER, created_at TEXT NOT NULL);

-- الحصة الإضافية: بدل غايب، أو تقوية، أو ضم فصل
CREATE TABLE IF NOT EXISTS covers (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, day TEXT NOT NULL, period INTEGER, slot_id INTEGER REFERENCES slots(id), class_id INTEGER REFERENCES classes(id),
  subject_id INTEGER REFERENCES subjects(id), absent_id INTEGER REFERENCES users(id), teacher_id INTEGER REFERENCES users(id),
  kind TEXT NOT NULL DEFAULT 'cover' CHECK (kind IN ('cover','merge','extra')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','offered','accepted','requested','done','missed','cancelled')),
  title TEXT NOT NULL DEFAULT '', expires_at TEXT, unpaid INTEGER NOT NULL DEFAULT 0, rate INTEGER, amount INTEGER, locked TEXT, done_at TEXT, done_by INTEGER, approved_by INTEGER,
  dispute TEXT, dispute_answer TEXT, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS cover_slot ON covers (slot_id, day) WHERE slot_id IS NOT NULL AND status != 'cancelled';
CREATE UNIQUE INDEX IF NOT EXISTS cover_teacher ON covers (teacher_id, day, period) WHERE teacher_id IS NOT NULL AND period IS NOT NULL AND status IN ('offered','accepted','requested','done');
CREATE INDEX IF NOT EXISTS cover_day ON covers (school_id, day);
CREATE TABLE IF NOT EXISTS offers (cover_id INTEGER NOT NULL REFERENCES covers(id), user_id INTEGER NOT NULL REFERENCES users(id), state TEXT NOT NULL, reason TEXT, at TEXT NOT NULL, PRIMARY KEY (cover_id, user_id));
CREATE TABLE IF NOT EXISTS months (school_id INTEGER NOT NULL, month TEXT NOT NULL, closed_at TEXT NOT NULL, closed_by INTEGER NOT NULL, total INTEGER NOT NULL, PRIMARY KEY (school_id, month));
CREATE TABLE IF NOT EXISTS adjustments (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), month TEXT NOT NULL, amount INTEGER NOT NULL, note TEXT NOT NULL, by_id INTEGER NOT NULL, created_at TEXT NOT NULL);

-- الغرف: all للتعميمات، s:رقم لمجموعة المادة، d:أصغر:أكبر للخاص
CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, room TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), body TEXT NOT NULL, urgent INTEGER NOT NULL DEFAULT 0, need_ack INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS msg_room ON messages (school_id, room, id);
CREATE TABLE IF NOT EXISTS room_reads (school_id INTEGER NOT NULL, room TEXT NOT NULL, user_id INTEGER NOT NULL, last_id INTEGER NOT NULL, PRIMARY KEY (school_id, room, user_id));
CREATE TABLE IF NOT EXISTS acks (message_id INTEGER NOT NULL REFERENCES messages(id), user_id INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (message_id, user_id));
CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '', urgent INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL, read_at TEXT, pushed INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS notes_user ON notes (user_id, id);
CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, sub TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS visits (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, teacher_id INTEGER NOT NULL REFERENCES users(id), visitor_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL, period INTEGER, class_id INTEGER,
  scores TEXT, good TEXT NOT NULL DEFAULT '', improve TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'planned', reply TEXT, seen_at TEXT);
CREATE TABLE IF NOT EXISTS preps (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, teacher_id INTEGER NOT NULL REFERENCES users(id), subject_id INTEGER NOT NULL REFERENCES subjects(id), week TEXT NOT NULL, grade TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'sent', note TEXT, by_id INTEGER, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, user_id INTEGER, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
`;

function open(file = process.env.DB_FILE || path.join(__dirname, 'data', 'school.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;');
  db.exec(SCHEMA);
  return db;
}
const TABLES = [...SCHEMA.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]);
module.exports = { open, TABLES };
