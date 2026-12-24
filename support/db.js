const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

// كل اللحظات بالملي ثانية. كل جدول فيه company_id، ومفيش استعلام من غيره.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS companies (id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, country TEXT NOT NULL DEFAULT 'SA', settings TEXT NOT NULL, next_number INTEGER NOT NULL DEFAULT 1001, api_hash TEXT UNIQUE, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS groups (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), name TEXT NOT NULL, UNIQUE (company_id, name));
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('admin','manager','agent','light')), pass TEXT NOT NULL, available INTEGER NOT NULL DEFAULT 1, capacity INTEGER NOT NULL DEFAULT 10,
  skills TEXT NOT NULL DEFAULT '[]', last_assigned INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS members (group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (group_id, user_id));
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS channels (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), kind TEXT NOT NULL CHECK (kind IN ('whatsapp','web')), name TEXT NOT NULL,
  public_key TEXT NOT NULL UNIQUE, address TEXT, secret TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE UNIQUE INDEX IF NOT EXISTS channel_address ON channels (kind, address) WHERE address IS NOT NULL AND active = 1;

CREATE TABLE IF NOT EXISTS customers (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', fields TEXT NOT NULL DEFAULT '{}', search TEXT NOT NULL, created_at INTEGER NOT NULL);
-- هوية مؤكدة من القناة نفسها، ومش من كلام كتبه الزائر
CREATE TABLE IF NOT EXISTS identities (company_id INTEGER NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL, customer_id INTEGER NOT NULL REFERENCES customers(id), PRIMARY KEY (company_id, kind, value));
CREATE INDEX IF NOT EXISTS identity_customer ON identities (customer_id);

CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), number INTEGER NOT NULL, subject TEXT NOT NULL, customer_id INTEGER NOT NULL REFERENCES customers(id),
  source TEXT NOT NULL CHECK (source IN ('whatsapp','web','phone','manual')), channel_id INTEGER REFERENCES channels(id),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','open','pending','solved','closed')), priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  group_id INTEGER REFERENCES groups(id), assignee_id INTEGER REFERENCES users(id), tags TEXT NOT NULL DEFAULT '[]',
  reply_due INTEGER, resolve_due INTEGER, resolve_left REAL, reply_late INTEGER NOT NULL DEFAULT 0, resolve_late INTEGER NOT NULL DEFAULT 0,
  waiting_since INTEGER, first_reply_at INTEGER, first_reply_min REAL, last_in_at INTEGER, status_at INTEGER NOT NULL, solved_at INTEGER, reopened INTEGER NOT NULL DEFAULT 0, merged_into INTEGER REFERENCES tickets(id),
  rate_token TEXT UNIQUE, rating INTEGER, rating_note TEXT, rated_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE (company_id, number));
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
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, user_id INTEGER, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
`;
function open(file = process.env.DB_FILE || path.join(__dirname, 'data', 'support.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;');
  db.exec(SCHEMA);
  return db;
}
module.exports = { open };
