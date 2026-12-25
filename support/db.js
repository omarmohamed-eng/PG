const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

// كل اللحظات بالملي ثانية. كل جدول فيه company_id، ومفيش استعلام من غيره.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS companies (id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, country TEXT NOT NULL DEFAULT 'SA', settings TEXT NOT NULL, next_number INTEGER NOT NULL DEFAULT 1001, api_hash TEXT UNIQUE, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS groups (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), name TEXT NOT NULL, UNIQUE (company_id, name));
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('admin','manager','agent','light')), pass TEXT NOT NULL, available INTEGER NOT NULL DEFAULT 1, capacity INTEGER NOT NULL DEFAULT 10,
  skills TEXT NOT NULL DEFAULT '[]', last_assigned INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, away TEXT, prefs TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS members (group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (group_id, user_id));
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS channels (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), kind TEXT NOT NULL CHECK (kind IN ('whatsapp','web','email')), name TEXT NOT NULL,
  public_key TEXT NOT NULL UNIQUE, address TEXT, secret TEXT, cursor TEXT, error TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE UNIQUE INDEX IF NOT EXISTS channel_address ON channels (kind, address) WHERE address IS NOT NULL AND active = 1;

CREATE TABLE IF NOT EXISTS customers (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', fields TEXT NOT NULL DEFAULT '{}', labels TEXT NOT NULL DEFAULT '[]', vip INTEGER NOT NULL DEFAULT 0, blocked INTEGER NOT NULL DEFAULT 0, search TEXT NOT NULL, created_at INTEGER NOT NULL);
-- هوية مؤكدة من القناة نفسها، ومش من كلام كتبه الزائر
CREATE TABLE IF NOT EXISTS identities (company_id INTEGER NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL, customer_id INTEGER NOT NULL REFERENCES customers(id), PRIMARY KEY (company_id, kind, value));
CREATE INDEX IF NOT EXISTS identity_customer ON identities (customer_id);

CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), number INTEGER NOT NULL, subject TEXT NOT NULL, customer_id INTEGER NOT NULL REFERENCES customers(id),
  source TEXT NOT NULL CHECK (source IN ('whatsapp','web','email','phone','manual')), channel_id INTEGER REFERENCES channels(id),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','open','pending','solved','closed')), priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  group_id INTEGER REFERENCES groups(id), assignee_id INTEGER REFERENCES users(id), tags TEXT NOT NULL DEFAULT '[]',
  reply_due INTEGER, resolve_due INTEGER, resolve_left REAL, reply_late INTEGER NOT NULL DEFAULT 0, resolve_late INTEGER NOT NULL DEFAULT 0,
  waiting_since INTEGER, first_reply_at INTEGER, first_reply_min REAL, last_in_at INTEGER, status_at INTEGER NOT NULL, solved_at INTEGER, reopened INTEGER NOT NULL DEFAULT 0, merged_into INTEGER REFERENCES tickets(id),
  rate_token TEXT UNIQUE, rating INTEGER, rating_note TEXT, rating_why TEXT, rated_at INTEGER,
  type_id INTEGER, status_id INTEGER, fields TEXT NOT NULL DEFAULT '{}', incident_id INTEGER, snooze_until INTEGER, snooze_by INTEGER, track_token TEXT UNIQUE, reply_to TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE (company_id, number));
CREATE INDEX IF NOT EXISTS ticket_queue ON tickets (company_id, status, reply_due);
CREATE INDEX IF NOT EXISTS ticket_customer ON tickets (customer_id, id);
CREATE INDEX IF NOT EXISTS ticket_load ON tickets (assignee_id, status);

CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, ticket_id INTEGER NOT NULL REFERENCES tickets(id), kind TEXT NOT NULL CHECK (kind IN ('in','out','note','event')),
  user_id INTEGER REFERENCES users(id), auto INTEGER NOT NULL DEFAULT 0, body TEXT NOT NULL, media TEXT, template TEXT, external_id TEXT,
  delivery TEXT CHECK (delivery IN ('queued','sending','sent','delivered','read','failed','unknown')), error TEXT, tries INTEGER NOT NULL DEFAULT 0, next_try INTEGER, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS message_ticket ON messages (ticket_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS message_external ON messages (company_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS message_queue ON messages (next_try) WHERE delivery = 'queued';

CREATE TABLE IF NOT EXISTS macros (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, name TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', actions TEXT NOT NULL DEFAULT '[]', UNIQUE (company_id, name));
CREATE TABLE IF NOT EXISTS rules (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, name TEXT NOT NULL, event TEXT NOT NULL, after_min INTEGER, conditions TEXT NOT NULL, actions TEXT NOT NULL, position INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS rule_runs (rule_id INTEGER NOT NULL REFERENCES rules(id) ON DELETE CASCADE, ticket_id INTEGER NOT NULL, status_at INTEGER NOT NULL, PRIMARY KEY (rule_id, ticket_id, status_at));
CREATE TABLE IF NOT EXISTS articles (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, section TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, body TEXT NOT NULL, reply TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','internal','public')), helpful INTEGER NOT NULL DEFAULT 0, unhelpful INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS web_visitors (token_hash TEXT PRIMARY KEY, company_id INTEGER NOT NULL, channel_id INTEGER NOT NULL REFERENCES channels(id), customer_id INTEGER NOT NULL REFERENCES customers(id), created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, customer_id INTEGER NOT NULL REFERENCES customers(id), ref TEXT NOT NULL, title TEXT NOT NULL, amount TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, image TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, UNIQUE (company_id, ref));
CREATE INDEX IF NOT EXISTS order_customer ON orders (customer_id, at);

-- التخصيص: كل شركة بتعمل أنواعها وخاناتها وحالاتها
CREATE TABLE IF NOT EXISTS fields (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, target TEXT NOT NULL CHECK (target IN ('ticket','customer')), name TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('text','number','date','select','check')), options TEXT NOT NULL DEFAULT '[]', required INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, UNIQUE (company_id, target, name));
CREATE TABLE IF NOT EXISTS types (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, name TEXT NOT NULL, color TEXT NOT NULL, group_id INTEGER REFERENCES groups(id), fields TEXT NOT NULL DEFAULT '[]', sla TEXT, UNIQUE (company_id, name));
CREATE TABLE IF NOT EXISTS statuses (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, name TEXT NOT NULL, base TEXT NOT NULL CHECK (base IN ('open','pending','solved')), color TEXT NOT NULL, UNIQUE (company_id, name));
CREATE TABLE IF NOT EXISTS views (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, filters TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, ticket_id INTEGER, token TEXT NOT NULL UNIQUE, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, visitor TEXT, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, ticket_id INTEGER NOT NULL REFERENCES tickets(id), title TEXT NOT NULL, user_id INTEGER REFERENCES users(id), due_at INTEGER, warned INTEGER NOT NULL DEFAULT 0, done_at INTEGER, by_user INTEGER, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS task_ticket ON tasks (ticket_id);
CREATE INDEX IF NOT EXISTS task_user ON tasks (user_id, done_at);
CREATE TABLE IF NOT EXISTS approvals (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, ticket_id INTEGER NOT NULL REFERENCES tickets(id), kind TEXT NOT NULL, amount TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL, by_user INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting','yes','no')), decided_by INTEGER, answer TEXT NOT NULL DEFAULT '', decided_at INTEGER, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS approval_ticket ON approvals (ticket_id);
CREATE TABLE IF NOT EXISTS incidents (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', public INTEGER NOT NULL DEFAULT 0, by_user INTEGER, at INTEGER NOT NULL, solved_at INTEGER);
CREATE TABLE IF NOT EXISTS scheduled (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, ticket_id INTEGER NOT NULL REFERENCES tickets(id), user_id INTEGER NOT NULL, body TEXT NOT NULL, status TEXT, send_at INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting','sent','cancelled','failed')), at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS scheduled_due ON scheduled (send_at) WHERE state = 'waiting';
CREATE TABLE IF NOT EXISTS reviews (ticket_id INTEGER PRIMARY KEY REFERENCES tickets(id), company_id INTEGER NOT NULL, agent_id INTEGER NOT NULL, by_user INTEGER NOT NULL, scores TEXT NOT NULL, score REAL NOT NULL, note TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS breaks (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, start INTEGER NOT NULL, stop INTEGER);
CREATE TABLE IF NOT EXISTS alerts (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, ticket_id INTEGER, body TEXT NOT NULL DEFAULT '', read INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS alert_user ON alerts (user_id, id);
CREATE TABLE IF NOT EXISTS searches (company_id INTEGER NOT NULL, term TEXT NOT NULL, n INTEGER NOT NULL, found INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (company_id, term));
CREATE TABLE IF NOT EXISTS bot_hits (company_id INTEGER NOT NULL, day TEXT NOT NULL, label TEXT NOT NULL, shown INTEGER NOT NULL DEFAULT 0, helped INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (company_id, day, label));
CREATE TABLE IF NOT EXISTS hooks (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, url TEXT NOT NULL, events TEXT NOT NULL, secret TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, last TEXT, last_at INTEGER);
CREATE TABLE IF NOT EXISTS hook_jobs (id INTEGER PRIMARY KEY, hook_id INTEGER NOT NULL REFERENCES hooks(id) ON DELETE CASCADE, body TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, next_try INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, user_id INTEGER, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
`;
function open(file = process.env.DB_FILE || path.join(__dirname, 'data', 'support.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;');
  // النسخة الأولى كانت تجربة بس، ومفيش شركة حقيقية عليها، فما فيش نقل بيانات منها
  const old = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'tickets'").get();
  if (old && !old.sql.includes('type_id')) throw new Error('ملف البيانات ده من النسخة الأولى. ابدأ النسخة دي بملف جديد');
  db.exec(SCHEMA);
  return db;
}
module.exports = { open };
