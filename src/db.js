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
addColumn('clinics', 'country', "TEXT NOT NULL DEFAULT 'SA'");
addColumn('clinics', 'eta_activity', 'TEXT');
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
// Fatoora phase 2: one e-invoicing device (EGS) per clinic, its key and ZATCA certificates, and each invoice's signed copy.
db.exec(`CREATE TABLE IF NOT EXISTS zatca_egs (
  clinic_id INTEGER PRIMARY KEY REFERENCES clinics(id),
  env TEXT NOT NULL DEFAULT 'sandbox',
  status TEXT NOT NULL DEFAULT 'none',
  private_key TEXT, csr TEXT, egs_serial TEXT,
  compliance_token TEXT, compliance_secret TEXT, compliance_request_id TEXT,
  prod_token TEXT, prod_secret TEXT, cert_valid_to TEXT,
  checks TEXT, last_error TEXT, onboarded_at TEXT, updated_at TEXT)`);
addColumn('invoices', 'signed_xml', 'TEXT');
addColumn('invoices', 'zatca_response', 'TEXT');
addColumn('invoices', 'zatca_reported_at', 'TEXT');
addColumn('invoices', 'zatca_tries', 'INTEGER NOT NULL DEFAULT 0');
addColumn('invoices', 'zatca_hash', 'TEXT'); // hash of the copy sent to ZATCA when it differs from the chain copy (sandbox)
db.exec("CREATE INDEX IF NOT EXISTS idx_invoice_zatca ON invoices(zatca_status)");
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_rate_token ON appointments(rate_token)');

// ---------- January feature set (rooms, waitlist, check-in, packages, plans, consents, charts, photos) ----------
db.exec(`
CREATE TABLE IF NOT EXISTS resources (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'room' CHECK (kind IN ('room','device')),
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS waitlist (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  doctor_id INTEGER REFERENCES users(id),
  service_id INTEGER REFERENCES services(id),
  from_date TEXT, to_date TEXT,
  part_of_day TEXT NOT NULL DEFAULT 'any' CHECK (part_of_day IN ('any','morning','evening')),
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','offered','booked','removed')),
  offered_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS package_types (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL,
  service_id INTEGER REFERENCES services(id),
  sessions INTEGER NOT NULL,
  valid_days INTEGER NOT NULL DEFAULT 365,
  price REAL NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS patient_packages (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  type_id INTEGER REFERENCES package_types(id),
  name TEXT NOT NULL,
  service_id INTEGER REFERENCES services(id),
  sessions INTEGER NOT NULL,
  expires_on TEXT NOT NULL,
  invoice_id INTEGER REFERENCES invoices(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','finished','expired','cancelled')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS package_uses (
  id INTEGER PRIMARY KEY,
  package_id INTEGER NOT NULL REFERENCES patient_packages(id) ON DELETE CASCADE,
  appointment_id INTEGER REFERENCES appointments(id),
  user_id INTEGER,
  used_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  doctor_id INTEGER REFERENCES users(id),
  title TEXT NOT NULL,
  notes TEXT,
  discount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','declined','done')),
  token TEXT UNIQUE,
  signature TEXT, signed_name TEXT, signed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS plan_items (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  phase INTEGER NOT NULL DEFAULT 1,
  description TEXT NOT NULL,
  service_id INTEGER REFERENCES services(id),
  tooth TEXT,
  qty REAL NOT NULL DEFAULT 1,
  price REAL NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS consent_templates (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS consents (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  template_id INTEGER REFERENCES consent_templates(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  signed_name TEXT NOT NULL,
  signature TEXT NOT NULL,
  witness_id INTEGER REFERENCES users(id),
  signed_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS teeth (
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  tooth TEXT NOT NULL,
  condition TEXT NOT NULL,
  notes TEXT,
  updated_by INTEGER,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (patient_id, tooth)
);
CREATE TABLE IF NOT EXISTS body_maps (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  visit_id INTEGER REFERENCES visits(id),
  map TEXT NOT NULL CHECK (map IN ('face','body')),
  points TEXT NOT NULL,
  notes TEXT,
  user_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_waitlist ON waitlist(clinic_id, status);
CREATE INDEX IF NOT EXISTS idx_ppk ON patient_packages(patient_id);
CREATE INDEX IF NOT EXISTS idx_plans ON plans(patient_id);
CREATE INDEX IF NOT EXISTS idx_consents ON consents(patient_id);
CREATE INDEX IF NOT EXISTS idx_bodymaps ON body_maps(patient_id);
`);
addColumn('appointments', 'resource_id', 'INTEGER');
addColumn('appointments', 'series_id', 'TEXT');
addColumn('appointments', 'ptoken', 'TEXT');
addColumn('appointments', 'queue_no', 'INTEGER');
addColumn('appointments', 'called_at', 'TEXT');
addColumn('appointments', 'intake', 'TEXT');
addColumn('appointments', 'intake_at', 'TEXT');
addColumn('appointments', 'package_use_id', 'INTEGER');
addColumn('services', 'resource_id', 'INTEGER');
addColumn('services', 'instructions', 'TEXT');
addColumn('services', 'consent_id', 'INTEGER');
addColumn('users', 'room', 'TEXT');
addColumn('clinics', 'tv_token', 'TEXT');
addColumn('attachments', 'kind', "TEXT NOT NULL DEFAULT 'file'");
addColumn('attachments', 'area', 'TEXT');
addColumn('attachments', 'stage', 'TEXT');
addColumn('attachments', 'taken_on', 'TEXT');
addColumn('patients', 'photo_consent', 'INTEGER NOT NULL DEFAULT 0');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_appt_ptoken ON appointments(ptoken)');

// January plan, second set: family file, referrals, leads, patient source, material batches, dental lab, licenses.
db.exec(`
CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL,
  phone TEXT,
  source TEXT,
  service_id INTEGER,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  assigned_to INTEGER,
  next_follow_up TEXT,
  lost_reason TEXT,
  patient_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now', '+3 hours')),
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS lead_notes (
  id INTEGER PRIMARY KEY,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  user_id INTEGER,
  note TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (datetime('now', '+3 hours'))
);
CREATE TABLE IF NOT EXISTS marketing_spend (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  month TEXT NOT NULL,
  source TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  UNIQUE (clinic_id, month, source)
);
CREATE TABLE IF NOT EXISTS referrals (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  referrer_id INTEGER NOT NULL REFERENCES patients(id),
  referred_id INTEGER NOT NULL UNIQUE REFERENCES patients(id),
  reward REAL NOT NULL,
  referrer_invoice_id INTEGER,
  referred_invoice_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now', '+3 hours'))
);
CREATE TABLE IF NOT EXISTS stock_batches (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  item_id INTEGER NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
  batch_no TEXT NOT NULL,
  expires_on TEXT,
  qty_in REAL NOT NULL,
  qty_left REAL NOT NULL,
  received_on TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS batch_uses (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  batch_id INTEGER NOT NULL REFERENCES stock_batches(id) ON DELETE CASCADE,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  visit_id INTEGER,
  qty REAL NOT NULL,
  user_id INTEGER,
  used_at TEXT NOT NULL DEFAULT (datetime('now', '+3 hours'))
);
CREATE TABLE IF NOT EXISTS lab_orders (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  doctor_id INTEGER,
  lab_name TEXT NOT NULL,
  work_type TEXT NOT NULL,
  teeth TEXT,
  shade TEXT,
  sent_on TEXT NOT NULL,
  due_on TEXT,
  received_on TEXT,
  status TEXT NOT NULL DEFAULT 'sent',
  cost REAL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', '+3 hours'))
);
CREATE TABLE IF NOT EXISTS licenses (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  holder TEXT,
  number TEXT,
  issuer TEXT,
  expires_on TEXT NOT NULL,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_leads ON leads(clinic_id, status);
CREATE INDEX IF NOT EXISTS idx_batches ON stock_batches(item_id);
CREATE INDEX IF NOT EXISTS idx_batch_uses ON batch_uses(batch_id);
CREATE INDEX IF NOT EXISTS idx_lab_orders ON lab_orders(clinic_id, status);
`);
addColumn('patients', 'family_head_id', 'INTEGER');
addColumn('patients', 'relation', 'TEXT');
addColumn('patients', 'source', 'TEXT');
addColumn('patients', 'referred_by', 'INTEGER');
addColumn('clinics', 'referral_reward', 'REAL NOT NULL DEFAULT 50');

// Documents (prescriptions, sick leave, reports, letters, receipts, statements) and invoice corrections by credit note.
db.exec(`
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER REFERENCES patients(id),
  visit_id INTEGER,
  invoice_id INTEGER,
  kind TEXT NOT NULL,
  doc_no TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  doctor_id INTEGER,
  token TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  edits INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now', '+3 hours')),
  updated_at TEXT,
  updated_by INTEGER,
  UNIQUE (clinic_id, doc_no)
);
CREATE TABLE IF NOT EXISTS doc_versions (
  id INTEGER PRIMARY KEY,
  doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  user_id INTEGER,
  saved_at TEXT NOT NULL DEFAULT (datetime('now', '+3 hours'))
);
CREATE TABLE IF NOT EXISTS doc_templates (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now', '+3 hours')),
  UNIQUE (clinic_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_docs_patient ON documents(patient_id);
CREATE INDEX IF NOT EXISTS idx_docs_visit ON documents(visit_id);
CREATE INDEX IF NOT EXISTS idx_doc_versions ON doc_versions(doc_id);
`);
addColumn('clinics', 'logo', 'TEXT');
addColumn('clinics', 'doc_color', "TEXT NOT NULL DEFAULT '#0e7c86'");
addColumn('clinics', 'doc_header', 'TEXT');
addColumn('clinics', 'doc_footer', 'TEXT');
addColumn('clinics', 'doc_qr', 'INTEGER NOT NULL DEFAULT 1');
addColumn('users', 'stamp', 'TEXT');
addColumn('users', 'license_no', 'TEXT');
addColumn('invoices', 'doc_type', "TEXT NOT NULL DEFAULT 'invoice'");
addColumn('invoices', 'ref_invoice_id', 'INTEGER');
addColumn('invoices', 'replaces_id', 'INTEGER');
addColumn('invoices', 'credit_reason', 'TEXT');

// February list, part one: wallet and points, memberships, gift cards, payment plans, reviews, procedure cost,
// attendance and payroll, no-show risk and the patient portal.
db.exec(`
CREATE TABLE IF NOT EXISTS wallet_moves (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  kind TEXT NOT NULL,
  amount REAL NOT NULL,
  pay_method TEXT,
  invoice_id INTEGER,
  gift_card_id INTEGER,
  note TEXT,
  user_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS loyalty_moves (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  points INTEGER NOT NULL,
  kind TEXT NOT NULL,
  invoice_id INTEGER,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS membership_plans (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL,
  fee REAL NOT NULL DEFAULT 0,
  months INTEGER NOT NULL DEFAULT 1,
  discount_pct REAL NOT NULL DEFAULT 0,
  perks TEXT,
  color TEXT,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS memberships (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  plan_id INTEGER NOT NULL REFERENCES membership_plans(id),
  starts_on TEXT NOT NULL,
  ends_on TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  renewals INTEGER NOT NULL DEFAULT 0,
  invoice_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS gift_cards (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  code TEXT UNIQUE NOT NULL,
  amount REAL NOT NULL,
  buyer_name TEXT, buyer_phone TEXT, recipient_name TEXT, recipient_phone TEXT, message TEXT,
  pay_method TEXT,
  sold_by INTEGER,
  sold_at TEXT NOT NULL,
  expires_on TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  redeemed_patient_id INTEGER,
  redeemed_at TEXT
);
CREATE TABLE IF NOT EXISTS installment_plans (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  amount REAL NOT NULL,
  count INTEGER NOT NULL,
  every TEXT NOT NULL DEFAULT 'month',
  status TEXT NOT NULL DEFAULT 'active',
  created_by INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS installments (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES installment_plans(id),
  n INTEGER NOT NULL,
  due_on TEXT NOT NULL,
  amount REAL NOT NULL,
  paid_amount REAL NOT NULL DEFAULT 0,
  paid_at TEXT,
  pay_method TEXT
);
CREATE TABLE IF NOT EXISTS service_materials (
  id INTEGER PRIMARY KEY,
  service_id INTEGER NOT NULL REFERENCES services(id),
  stock_item_id INTEGER NOT NULL REFERENCES stock_items(id),
  qty REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_attendance (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  day TEXT NOT NULL,
  in_at TEXT,
  out_at TEXT,
  note TEXT,
  UNIQUE (user_id, day)
);
CREATE TABLE IF NOT EXISTS payroll_adjust (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  month TEXT NOT NULL,
  amount REAL NOT NULL,
  note TEXT
);
CREATE TABLE IF NOT EXISTS payroll_runs (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  month TEXT NOT NULL,
  total REAL NOT NULL,
  expense_id INTEGER,
  approved_by INTEGER,
  approved_at TEXT,
  snapshot TEXT,
  UNIQUE (clinic_id, month)
);
CREATE INDEX IF NOT EXISTS idx_wallet_patient ON wallet_moves(patient_id);
CREATE INDEX IF NOT EXISTS idx_wallet_invoice ON wallet_moves(invoice_id);
CREATE INDEX IF NOT EXISTS idx_loyalty_patient ON loyalty_moves(patient_id);
CREATE INDEX IF NOT EXISTS idx_memberships_patient ON memberships(patient_id);
CREATE INDEX IF NOT EXISTS idx_inst_plan ON installments(plan_id);
CREATE INDEX IF NOT EXISTS idx_attendance_day ON staff_attendance(clinic_id, day);
`);
addColumn('clinics', 'loyalty_on', 'INTEGER NOT NULL DEFAULT 1');
addColumn('clinics', 'loyalty_rate', 'REAL NOT NULL DEFAULT 1');
addColumn('clinics', 'loyalty_value', 'REAL NOT NULL DEFAULT 0.1');
addColumn('clinics', 'loyalty_min', 'INTEGER NOT NULL DEFAULT 100');
addColumn('clinics', 'google_review_url', 'TEXT');
addColumn('expenses', 'vat', 'REAL NOT NULL DEFAULT 0'); // VAT paid to the supplier, claimed back on the VAT return
addColumn('users', 'base_salary', 'REAL NOT NULL DEFAULT 0');
addColumn('resources', 'hourly_cost', 'REAL NOT NULL DEFAULT 0');
addColumn('services', 'extra_cost', 'REAL NOT NULL DEFAULT 0');
addColumn('appointments', 'review_sent_at', 'TEXT');
addColumn('appointments', 'google_clicked', 'INTEGER NOT NULL DEFAULT 0');
addColumn('appointments', 'complaint_status', 'TEXT');
addColumn('appointments', 'complaint_note', 'TEXT');
addColumn('appointments', 'complaint_closed_at', 'TEXT');
addColumn('appointments', 'risk_called_at', 'TEXT');
addColumn('patients', 'portal_token', 'TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_portal_token ON patients(portal_token)');

db.dataDir = dataDir;
module.exports = db;
