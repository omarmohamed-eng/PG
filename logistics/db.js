// قاعدة البيانات: SQLite المدمجة في Node. كل جدول فيه company_id لفصل بيانات كل شركة.
// كل المبالغ أعداد صحيحة بالقرش أو الهللة.
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, country TEXT NOT NULL CHECK (country IN ('EG','SA')),
  phone TEXT, vat_no TEXT, address TEXT, vat_rate REAL NOT NULL, cod_limit INTEGER NOT NULL,
  fake_radius INTEGER NOT NULL DEFAULT 500, max_attempts INTEGER NOT NULL DEFAULT 3,
  require_otp INTEGER NOT NULL DEFAULT 0, demo INTEGER NOT NULL DEFAULT 0,
  gps_key TEXT, plt_seq INTEGER NOT NULL DEFAULT 1000,
  seq INTEGER NOT NULL DEFAULT 1000, inv_seq INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL, contact TEXT, phone TEXT, city TEXT, vat_no TEXT,
  settle_days INTEGER NOT NULL DEFAULT 7, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS warehouses (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL, city TEXT NOT NULL, lat REAL, lng REAL
);
CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id),
  plate TEXT NOT NULL, type TEXT NOT NULL, max_kg INTEGER NOT NULL,
  owner TEXT NOT NULL DEFAULT 'own' CHECK (owner IN ('own','partner')), partner_name TEXT,
  license_exp TEXT, insurance_exp TEXT, inspection_exp TEXT,
  odometer INTEGER NOT NULL DEFAULT 0, service_km INTEGER,
  gps_key TEXT UNIQUE, gps_id TEXT, lat REAL, lng REAL, loc_at TEXT,
  speed REAL, heading REAL, battery INTEGER, loc_src TEXT, still_lat REAL, still_lng REAL, still_since TEXT,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id),
  role TEXT NOT NULL CHECK (role IN ('admin','ops','warehouse','driver','courier','client')),
  name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  client_id INTEGER REFERENCES clients(id), warehouse_id INTEGER REFERENCES warehouses(id), areas TEXT,
  lat REAL, lng REAL, loc_at TEXT,
  speed REAL, heading REAL, battery INTEGER, loc_src TEXT, still_lat REAL, still_lng REAL, still_since TEXT,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rates (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id),
  client_id INTEGER REFERENCES clients(id), service TEXT NOT NULL, city TEXT,
  base INTEGER NOT NULL, included_kg REAL NOT NULL DEFAULT 5, per_kg INTEGER NOT NULL DEFAULT 0,
  cod_fee INTEGER NOT NULL DEFAULT 0, return_fee INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS trips (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), code TEXT NOT NULL,
  driver_id INTEGER NOT NULL REFERENCES users(id), vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  from_city TEXT NOT NULL, to_city TEXT NOT NULL, warehouse_id INTEGER REFERENCES warehouses(id),
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','road','done','cancelled')),
  km INTEGER, waybill_no TEXT, partner_cost INTEGER NOT NULL DEFAULT 0,
  eta TEXT, departed_at TEXT, arrived_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trip_expenses (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, trip_id INTEGER NOT NULL REFERENCES trips(id),
  kind TEXT NOT NULL, amount INTEGER NOT NULL, note TEXT, user_id INTEGER, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cash_handovers (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, courier_id INTEGER NOT NULL REFERENCES users(id),
  expected INTEGER NOT NULL, amount INTEGER NOT NULL, user_id INTEGER NOT NULL, note TEXT, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, client_id INTEGER NOT NULL REFERENCES clients(id),
  no TEXT NOT NULL, subtotal INTEGER NOT NULL, vat INTEGER NOT NULL, total INTEGER NOT NULL, vat_rate REAL NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('due','paid')), kind TEXT NOT NULL CHECK (kind IN ('invoice','settlement')),
  issued_at TEXT NOT NULL, paid_at TEXT, UNIQUE (company_id, no)
);
CREATE TABLE IF NOT EXISTS settlements (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, client_id INTEGER NOT NULL REFERENCES clients(id),
  invoice_id INTEGER NOT NULL REFERENCES invoices(id), cod INTEGER NOT NULL, fees INTEGER NOT NULL, net INTEGER NOT NULL,
  count INTEGER NOT NULL, status TEXT NOT NULL CHECK (status IN ('due','paid')), ref TEXT, created_at TEXT NOT NULL, paid_at TEXT
);
-- البلتة: load تخص شحنة نقل واحدة، mixed تجمع طرود، stock بضاعة مخزنة (محتواها في جدول stock)
CREATE TABLE IF NOT EXISTS pallets (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), code TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('load','mixed','stock')), shipment_id INTEGER REFERENCES shipments(id), no INTEGER, total INTEGER,
  status TEXT NOT NULL CHECK (status IN ('open','stored','loaded','road','delivered','void')),
  warehouse_id INTEGER REFERENCES warehouses(id), bin TEXT, trip_id INTEGER REFERENCES trips(id), created_at TEXT NOT NULL, UNIQUE (company_id, code)
);
CREATE INDEX IF NOT EXISTS ix_pallet_ship ON pallets (shipment_id);
CREATE INDEX IF NOT EXISTS ix_pallet_trip ON pallets (trip_id);
CREATE TABLE IF NOT EXISTS pallet_moves (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, pallet_id INTEGER NOT NULL REFERENCES pallets(id), kind TEXT NOT NULL, note TEXT, user_id INTEGER, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_pallet_moves ON pallet_moves (pallet_id);
CREATE TABLE IF NOT EXISTS positions (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, vehicle_id INTEGER, user_id INTEGER, trip_id INTEGER,
  lat REAL NOT NULL, lng REAL NOT NULL, speed REAL, heading REAL, src TEXT NOT NULL, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_pos_vehicle ON positions (vehicle_id, at);
CREATE INDEX IF NOT EXISTS ix_pos_user ON positions (user_id, at);
CREATE INDEX IF NOT EXISTS ix_pos_trip ON positions (trip_id, at);
CREATE INDEX IF NOT EXISTS ix_pos_at ON positions (at);
CREATE TABLE IF NOT EXISTS shipments (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), code TEXT NOT NULL,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  service TEXT NOT NULL CHECK (service IN ('parcel','freight','container')),
  stage TEXT NOT NULL CHECK (stage IN ('source','road','warehouse','courier','delivered','returned','cancelled')),
  flag TEXT, from_city TEXT NOT NULL, to_city TEXT NOT NULL,
  to_name TEXT NOT NULL, to_phone TEXT NOT NULL, to_phone2 TEXT, to_area TEXT, to_street TEXT, landmark TEXT,
  nat_address TEXT, lat REAL, lng REAL, pieces INTEGER NOT NULL DEFAULT 1, weight REAL NOT NULL DEFAULT 1,
  content TEXT, acid_no TEXT, container_no TEXT, free_until TEXT,
  cod INTEGER NOT NULL DEFAULT 0, price INTEGER NOT NULL, cod_fee INTEGER NOT NULL DEFAULT 0, return_fee INTEGER NOT NULL DEFAULT 0,
  confirmed INTEGER NOT NULL DEFAULT 0, promised TEXT, otp TEXT NOT NULL, track TEXT NOT NULL UNIQUE,
  courier_id INTEGER REFERENCES users(id), stop_no INTEGER, trip_id INTEGER REFERENCES trips(id), warehouse_id INTEGER REFERENCES warehouses(id),
  pallet_id INTEGER REFERENCES pallets(id), attempts INTEGER NOT NULL DEFAULT 0, paid_by TEXT, collected INTEGER NOT NULL DEFAULT 0,
  handover_id INTEGER REFERENCES cash_handovers(id), settlement_id INTEGER REFERENCES settlements(id), invoice_id INTEGER REFERENCES invoices(id),
  rating INTEGER, rating_note TEXT, notes TEXT, created_at TEXT NOT NULL, closed_at TEXT, UNIQUE (company_id, code)
);
CREATE INDEX IF NOT EXISTS ix_ship ON shipments (company_id, stage);
CREATE INDEX IF NOT EXISTS ix_ship_client ON shipments (client_id);
CREATE INDEX IF NOT EXISTS ix_ship_courier ON shipments (courier_id, stage);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, shipment_id INTEGER NOT NULL REFERENCES shipments(id),
  kind TEXT NOT NULL, note TEXT, user_id INTEGER, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_events ON events (shipment_id);
CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, shipment_id INTEGER NOT NULL REFERENCES shipments(id),
  courier_id INTEGER NOT NULL, reason TEXT NOT NULL, lat REAL, lng REAL, distance INTEGER,
  suspicious INTEGER NOT NULL DEFAULT 0, disputed INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, client_id INTEGER NOT NULL REFERENCES clients(id),
  name TEXT NOT NULL, barcode TEXT NOT NULL, min_qty INTEGER NOT NULL DEFAULT 0, UNIQUE (company_id, barcode)
);
CREATE TABLE IF NOT EXISTS stock (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, item_id INTEGER NOT NULL REFERENCES items(id),
  warehouse_id INTEGER NOT NULL REFERENCES warehouses(id), bin TEXT NOT NULL, lot TEXT NOT NULL DEFAULT '', expiry TEXT,
  pallet TEXT NOT NULL DEFAULT '', qty INTEGER NOT NULL CHECK (qty >= 0), UNIQUE (item_id, warehouse_id, bin, lot, pallet)
);
CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, item_id INTEGER NOT NULL, warehouse_id INTEGER NOT NULL,
  bin TEXT, qty INTEGER NOT NULL, kind TEXT NOT NULL, note TEXT, user_id INTEGER, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, client_id INTEGER NOT NULL REFERENCES clients(id),
  warehouse_id INTEGER NOT NULL REFERENCES warehouses(id), code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','picking','packed','cancelled')),
  dest TEXT NOT NULL, shipment_id INTEGER REFERENCES shipments(id), created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS order_lines (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), item_id INTEGER NOT NULL REFERENCES items(id),
  qty INTEGER NOT NULL, picked INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, shipment_id INTEGER REFERENCES shipments(id), client_id INTEGER REFERENCES clients(id),
  source TEXT NOT NULL, text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  reply TEXT, due TEXT NOT NULL, created_at TEXT NOT NULL, closed_at TEXT
);
-- رابط الدخول للسائق والمندوب من واتساب. نحفظ بصمة الرابط فقط
CREATE TABLE IF NOT EXISTS links (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, created_at TEXT NOT NULL, used_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_links_user ON links (user_id);
-- مشاكل الطريق اللي يبلّغ عنها السائق أو المندوب
CREATE TABLE IF NOT EXISTS problems (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), trip_id INTEGER, kind TEXT NOT NULL, note TEXT,
  lat REAL, lng REAL, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')), at TEXT NOT NULL, closed_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_problems ON problems (company_id, status);
-- صورة إثبات التسليم
CREATE TABLE IF NOT EXISTS proofs (
  shipment_id INTEGER PRIMARY KEY REFERENCES shipments(id), company_id INTEGER NOT NULL, data BLOB NOT NULL, at TEXT NOT NULL
);
-- رابط ثابت لكل عميل يطلب منه شحنات من غير حساب، والطلبات اللي وصلت منه
CREATE TABLE IF NOT EXISTS order_links (
  client_id INTEGER PRIMARY KEY REFERENCES clients(id), company_id INTEGER NOT NULL, key TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, client_id INTEGER NOT NULL REFERENCES clients(id), data TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','accepted','rejected')), shipment_id INTEGER, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_requests ON requests (company_id, status);
-- شغل كل دور: استلام من التاجر، فحص الشاحنة، السلف، الصيانة، مواعيد الرصيف، مهام المخزن، البضاعة المنتظرة، التخليص، المكالمات
CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, kind TEXT NOT NULL, data BLOB NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pickups (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, client_id INTEGER NOT NULL REFERENCES clients(id), day TEXT NOT NULL, count INTEGER NOT NULL, place TEXT, note TEXT,
  courier_id INTEGER REFERENCES users(id), status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','assigned','done','cancelled')), got INTEGER, at TEXT NOT NULL, done_at TEXT
);
CREATE TABLE IF NOT EXISTS checks (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, trip_id INTEGER NOT NULL REFERENCES trips(id), vehicle_id INTEGER NOT NULL REFERENCES vehicles(id), user_id INTEGER NOT NULL,
  bad TEXT NOT NULL DEFAULT '', stop INTEGER NOT NULL DEFAULT 0, note TEXT, file_id INTEGER, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS advances (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), amount INTEGER NOT NULL, note TEXT, by_id INTEGER, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payouts (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), count INTEGER NOT NULL, amount INTEGER NOT NULL, by_id INTEGER, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS costs (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, note TEXT, day TEXT NOT NULL, by_id INTEGER, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS repairs (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, vehicle_id INTEGER NOT NULL REFERENCES vehicles(id), kind TEXT NOT NULL, note TEXT, cost INTEGER NOT NULL DEFAULT 0, odometer INTEGER,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')), at TEXT NOT NULL, done_at TEXT
);
CREATE TABLE IF NOT EXISTS docks (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, warehouse_id INTEGER NOT NULL REFERENCES warehouses(id), kind TEXT NOT NULL CHECK (kind IN ('in','out')), day TEXT NOT NULL, time TEXT NOT NULL,
  who TEXT NOT NULL, plate TEXT, status TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked','arrived','done','cancelled')), at TEXT NOT NULL, arrived_at TEXT, done_at TEXT
);
CREATE TABLE IF NOT EXISTS wtasks (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, warehouse_id INTEGER NOT NULL REFERENCES warehouses(id), kind TEXT NOT NULL CHECK (kind IN ('count','other')), text TEXT, stock_id INTEGER, user_id INTEGER REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')), by_id INTEGER, done_by INTEGER, at TEXT NOT NULL, done_at TEXT
);
CREATE TABLE IF NOT EXISTS inbound (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, client_id INTEGER NOT NULL REFERENCES clients(id), warehouse_id INTEGER NOT NULL REFERENCES warehouses(id), code TEXT NOT NULL, day TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','cancelled')), at TEXT NOT NULL, done_at TEXT
);
CREATE TABLE IF NOT EXISTS inbound_lines (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, inbound_id INTEGER NOT NULL REFERENCES inbound(id), item_id INTEGER NOT NULL REFERENCES items(id), qty INTEGER NOT NULL, got INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS clearance (
  shipment_id INTEGER PRIMARY KEY REFERENCES shipments(id), company_id INTEGER NOT NULL, step TEXT NOT NULL DEFAULT 'arrived', docs TEXT NOT NULL DEFAULT '', duties INTEGER NOT NULL DEFAULT 0, day_fee INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS calls (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, shipment_id INTEGER NOT NULL REFERENCES shipments(id), result TEXT NOT NULL, user_id INTEGER, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_calls ON calls (shipment_id);`;
// أعمدة اتضافت بعد أول نسخة. تتضاف لقاعدة البيانات القديمة من غير ما تلمس بياناتها
const COLUMNS = {
  companies: ["off_days TEXT NOT NULL DEFAULT '5'", 'lic_no TEXT', 'lic_exp TEXT', "kinds TEXT NOT NULL DEFAULT 'courier,freight,warehouse,customs'"],
  users: ['job TEXT', 'fee INTEGER NOT NULL DEFAULT 0', 'license_exp TEXT'],
  warehouses: ['shelves INTEGER'],
  shipments: ['accepted INTEGER NOT NULL DEFAULT 0', 'decision TEXT', 'tax_free INTEGER NOT NULL DEFAULT 0'],
  vehicles: ['card_exp TEXT'],
  invoices: ['tax_ref TEXT'],
  trips: ['load_in TEXT', 'unload_in TEXT', 'partner_paid TEXT'],
  trip_expenses: ['file_id INTEGER'],
};

function open(file) {
  const f = file || process.env.LOGISTICS_DB || path.join(__dirname, 'data', 'logistics.db');
  if (f !== ':memory:') fs.mkdirSync(path.dirname(f), { recursive: true });
  const db = new DatabaseSync(f);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;');
  db.exec(SCHEMA);
  for (const [t, cols] of Object.entries(COLUMNS)) {
    const have = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
    for (const c of cols) if (!have.includes(c.split(' ')[0])) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c}`);
    // شركات السعودية المسجلة قبل خانة الإجازة
    if (t === 'companies' && have.length && !have.includes('off_days')) db.exec("UPDATE companies SET off_days = '5,6' WHERE country = 'SA'");
  }
  return db;
}
module.exports = { open };
