const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, 'clinic.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS clinics (
  id INTEGER PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  name_en TEXT,
  vat_number TEXT,
  cr_number TEXT,
  license_number TEXT,
  phone TEXT,
  city TEXT,
  address TEXT,
  vat_rate REAL NOT NULL DEFAULT 15,
  plan TEXT NOT NULL DEFAULT 'trial',
  trial_ends TEXT,
  online_booking INTEGER NOT NULL DEFAULT 1,
  open_time TEXT NOT NULL DEFAULT '09:00',
  close_time TEXT NOT NULL DEFAULT '21:00',
  slot_min INTEGER NOT NULL DEFAULT 20,
  zero_vat_citizens INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','doctor','reception','accountant')),
  specialty TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL,
  code TEXT,
  price REAL NOT NULL,
  duration_min INTEGER NOT NULL DEFAULT 20,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS insurers (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL,
  coverage_pct REAL NOT NULL DEFAULT 80,
  max_copay REAL
);
CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  file_no INTEGER NOT NULL,
  name TEXT NOT NULL,
  national_id TEXT,
  id_type TEXT DEFAULT 'national',
  nationality TEXT DEFAULT 'سعودي',
  gender TEXT,
  birth_date TEXT,
  phone TEXT,
  email TEXT,
  city TEXT,
  blood_type TEXT,
  allergies TEXT,
  chronic TEXT,
  insurer_id INTEGER REFERENCES insurers(id),
  policy_no TEXT,
  member_no TEXT,
  insurance_expiry TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (clinic_id, file_no)
);
CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  service_id INTEGER REFERENCES services(id),
  start_at TEXT NOT NULL,
  duration_min INTEGER NOT NULL DEFAULT 20,
  status TEXT NOT NULL DEFAULT 'booked'
    CHECK (status IN ('booked','confirmed','arrived','in_visit','done','no_show','cancelled')),
  source TEXT NOT NULL DEFAULT 'reception',
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_appt_day ON appointments(clinic_id, start_at);
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  appointment_id INTEGER REFERENCES appointments(id),
  complaint TEXT,
  history TEXT,
  exam TEXT,
  diagnosis TEXT,
  icd10 TEXT,
  plan TEXT,
  bp TEXT, pulse TEXT, temp TEXT, weight TEXT, height TEXT, spo2 TEXT,
  sick_leave_days INTEGER,
  followup_date TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS prescriptions (
  id INTEGER PRIMARY KEY,
  visit_id INTEGER NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
  drug TEXT NOT NULL,
  dose TEXT,
  frequency TEXT,
  duration TEXT,
  notes TEXT
);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  invoice_no TEXT NOT NULL,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  visit_id INTEGER REFERENCES visits(id),
  issued_at TEXT NOT NULL,
  subtotal REAL NOT NULL,
  discount REAL NOT NULL DEFAULT 0,
  vat_rate REAL NOT NULL,
  vat REAL NOT NULL,
  total REAL NOT NULL,
  insurer_id INTEGER REFERENCES insurers(id),
  insurance_share REAL NOT NULL DEFAULT 0,
  patient_share REAL NOT NULL,
  paid REAL NOT NULL DEFAULT 0,
  pay_method TEXT,
  claim_status TEXT DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued','paid','partial','void')),
  qr TEXT,
  UNIQUE (clinic_id, invoice_no)
);
CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  service_id INTEGER REFERENCES services(id),
  description TEXT NOT NULL,
  qty REAL NOT NULL DEFAULT 1,
  unit_price REAL NOT NULL,
  line_total REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  visit_id INTEGER REFERENCES visits(id) ON DELETE CASCADE,
  doctor_id INTEGER REFERENCES users(id),
  kind TEXT NOT NULL DEFAULT 'lab' CHECK (kind IN ('lab','rad')),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered','done')),
  result TEXT,
  abnormal INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  result_at TEXT
);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  spent_on TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  amount REAL NOT NULL,
  pay_method TEXT,
  created_by INTEGER REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS stock_items (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL,
  unit TEXT,
  qty REAL NOT NULL DEFAULT 0,
  min_qty REAL NOT NULL DEFAULT 0,
  cost REAL,
  expiry TEXT
);
CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
  delta REAL NOT NULL,
  reason TEXT,
  user_id INTEGER,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  uploaded_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS rx_templates (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL,
  items TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recall_log (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  user_id INTEGER REFERENCES users(id),
  outcome TEXT NOT NULL,
  note TEXT,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_recall_patient ON recall_log(patient_id, at);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL,
  user_id INTEGER,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id INTEGER,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// Columns added after the first release.
function addColumn(table, column, type) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
addColumn('appointments', 'arrived_at', 'TEXT');
addColumn('users', 'color', 'TEXT');
addColumn('users', 'commission_pct', 'REAL NOT NULL DEFAULT 0');
addColumn('users', 'photo', 'TEXT');
addColumn('appointments', 'rate_token', 'TEXT');
addColumn('appointments', 'rating', 'INTEGER');
addColumn('appointments', 'rating_comment', 'TEXT');
addColumn('clinics', 'recall_msg', 'TEXT');
addColumn('clinics', 'street', 'TEXT');
addColumn('clinics', 'building_no', 'TEXT');
addColumn('clinics', 'district', 'TEXT');
addColumn('clinics', 'postal_code', 'TEXT');
addColumn('invoices', 'uuid', 'TEXT');
addColumn('invoices', 'icv', 'INTEGER');
addColumn('invoices', 'pih', 'TEXT');
addColumn('invoices', 'inv_hash', 'TEXT');
addColumn('invoices', 'inv_xml', 'TEXT');
addColumn('invoices', 'zatca_status', "TEXT NOT NULL DEFAULT 'not_reported'");
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_invoice_icv ON invoices(clinic_id, icv)');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_rate_token ON appointments(rate_token)');

db.dataDir = dataDir;
module.exports = db;
