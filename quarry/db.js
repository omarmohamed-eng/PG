const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

// كل المبالغ بالقرش (عدد صحيح)، والكميات بالمتر أو الطن لثلاث خانات
const SCHEMA = `
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, governorate TEXT, demo INTEGER NOT NULL DEFAULT 0,
  settings TEXT NOT NULL DEFAULT '{}', logo TEXT, lock_day TEXT, rent_posted TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, name TEXT NOT NULL,
  login TEXT NOT NULL UNIQUE, pass TEXT NOT NULL, role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS accounts (
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, code TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,
  system INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (company_id, code));
CREATE TABLE IF NOT EXISTS entries (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, day TEXT NOT NULL, memo TEXT NOT NULL,
  ref TEXT NOT NULL, ref_id INTEGER, user_id INTEGER, at TEXT NOT NULL, reverses INTEGER);
CREATE INDEX IF NOT EXISTS entries_day ON entries(company_id, day);
CREATE INDEX IF NOT EXISTS entries_ref ON entries(company_id, ref, ref_id);
CREATE TABLE IF NOT EXISTS lines (
  id INTEGER PRIMARY KEY, entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE, company_id INTEGER NOT NULL, day TEXT NOT NULL,
  account TEXT NOT NULL, debit INTEGER NOT NULL DEFAULT 0 CHECK (debit >= 0), credit INTEGER NOT NULL DEFAULT 0 CHECK (credit >= 0),
  party TEXT, party_id INTEGER);
CREATE INDEX IF NOT EXISTS lines_acc ON lines(company_id, account, day);
CREATE INDEX IF NOT EXISTS lines_party ON lines(company_id, party, party_id);
CREATE INDEX IF NOT EXISTS lines_entry ON lines(entry_id);
CREATE TABLE IF NOT EXISTS materials (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'm3',
  price INTEGER NOT NULL, gov_price INTEGER NOT NULL, density REAL NOT NULL DEFAULT 1.6, vat REAL NOT NULL DEFAULT 0, color TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, name TEXT NOT NULL, phone TEXT, tax_no TEXT,
  credit_limit INTEGER NOT NULL DEFAULT 0, terms_days INTEGER NOT NULL DEFAULT 0, notes TEXT, token TEXT UNIQUE, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS customer_prices (
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE, material_id INTEGER NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  price INTEGER NOT NULL, PRIMARY KEY (customer_id, material_id));
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, customer_id INTEGER NOT NULL REFERENCES customers(id),
  material_id INTEGER NOT NULL REFERENCES materials(id), qty REAL NOT NULL, price INTEGER NOT NULL, note TEXT, status TEXT NOT NULL DEFAULT 'open', at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, name TEXT NOT NULL, phone TEXT, kind TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS trucks (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, plate TEXT NOT NULL, plate_key TEXT NOT NULL,
  driver TEXT, tare INTEGER, box_m3 REAL, customer_id INTEGER, last_at TEXT, UNIQUE (company_id, plate_key));
CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, no INTEGER NOT NULL, uuid TEXT NOT NULL, day TEXT NOT NULL, at TEXT NOT NULL,
  material_id INTEGER NOT NULL REFERENCES materials(id), customer_id INTEGER REFERENCES customers(id), buyer TEXT, order_id INTEGER REFERENCES orders(id),
  plate TEXT NOT NULL, plate_key TEXT NOT NULL, driver TEXT, measure TEXT NOT NULL, gross INTEGER, tare INTEGER, dims TEXT,
  qty REAL NOT NULL, m3 REAL NOT NULL, unit TEXT NOT NULL, price INTEGER NOT NULL, amount INTEGER NOT NULL, haul INTEGER NOT NULL DEFAULT 0, vat INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL, gov INTEGER NOT NULL DEFAULT 0, pay TEXT NOT NULL, paid INTEGER NOT NULL DEFAULT 0, note TEXT, flags TEXT,
  status TEXT NOT NULL DEFAULT 'ok', void_reason TEXT, voided_by INTEGER, voided_at TEXT, user_id INTEGER, token TEXT NOT NULL UNIQUE, offline INTEGER NOT NULL DEFAULT 0,
  UNIQUE (company_id, no), UNIQUE (company_id, uuid));
CREATE INDEX IF NOT EXISTS tickets_day ON tickets(company_id, day);
CREATE INDEX IF NOT EXISTS tickets_customer ON tickets(company_id, customer_id);
CREATE TABLE IF NOT EXISTS ticket_photos (ticket_id INTEGER PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS exits (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, day TEXT NOT NULL, at TEXT NOT NULL, plate TEXT NOT NULL, plate_key TEXT NOT NULL, user_id INTEGER);
CREATE INDEX IF NOT EXISTS exits_day ON exits(company_id, day);
CREATE TABLE IF NOT EXISTS vouchers (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, no INTEGER NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL, at TEXT NOT NULL,
  party_id INTEGER, target TEXT, amount INTEGER NOT NULL, withheld INTEGER NOT NULL DEFAULT 0, method TEXT NOT NULL, note TEXT, status TEXT NOT NULL DEFAULT 'ok', user_id INTEGER, UNIQUE (company_id, no));
CREATE INDEX IF NOT EXISTS vouchers_day ON vouchers(company_id, day);
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, day TEXT NOT NULL, at TEXT NOT NULL, supplier_id INTEGER REFERENCES suppliers(id),
  account TEXT NOT NULL, what TEXT NOT NULL, liters REAL, equipment_id INTEGER, amount INTEGER NOT NULL, vat INTEGER NOT NULL DEFAULT 0, paid INTEGER NOT NULL, method TEXT, status TEXT NOT NULL DEFAULT 'ok', user_id INTEGER);
CREATE INDEX IF NOT EXISTS purchases_day ON purchases(company_id, day);
CREATE TABLE IF NOT EXISTS equipment (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, name TEXT NOT NULL, kind TEXT, supplier_id INTEGER REFERENCES suppliers(id),
  hour_rate INTEGER NOT NULL DEFAULT 0, normal_lph REAL, service_every REAL, serviced_at_hours REAL NOT NULL DEFAULT 0, paper_until TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS equipment_logs (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, equipment_id INTEGER NOT NULL REFERENCES equipment(id), day TEXT NOT NULL,
  hours REAL NOT NULL, liters REAL NOT NULL, fuel_cost INTEGER NOT NULL DEFAULT 0, rent_cost INTEGER NOT NULL DEFAULT 0, note TEXT, status TEXT NOT NULL DEFAULT 'ok', user_id INTEGER);
CREATE INDEX IF NOT EXISTS logs_day ON equipment_logs(company_id, day);
CREATE TABLE IF NOT EXISTS workers (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, name TEXT NOT NULL, job TEXT, phone TEXT, day_rate INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS attendance (
  company_id INTEGER NOT NULL, worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE, day TEXT NOT NULL, part REAL NOT NULL, extra INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL, PRIMARY KEY (worker_id, day));
CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, material_id INTEGER NOT NULL REFERENCES materials(id), day TEXT NOT NULL, at TEXT NOT NULL,
  kind TEXT NOT NULL, m3 REAL NOT NULL, note TEXT, user_id INTEGER);
CREATE INDEX IF NOT EXISTS moves_mat ON stock_moves(company_id, material_id, day);
CREATE TABLE IF NOT EXISTS cash_closes (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, day TEXT NOT NULL, at TEXT NOT NULL, expected INTEGER NOT NULL, counted INTEGER NOT NULL, note TEXT, user_id INTEGER);
CREATE TABLE IF NOT EXISTS dismissed (company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, key TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (company_id, key));
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE, at TEXT NOT NULL, user_id INTEGER, what TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS audit_co ON audit(company_id, id);
`;

function open(file = process.env.QUARRY_DB || path.join(__dirname, 'data', 'quarry.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
  db.exec(SCHEMA);
  // أعمدة اتضافت بعد أول نسخة
  for (const [t, c, d] of [['companies', 'country', "TEXT NOT NULL DEFAULT 'EG'"], ['customers', 'address', 'TEXT']]) if (!db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`);
  return db;
}
module.exports = { open };
