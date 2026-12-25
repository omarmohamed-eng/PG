// Several branches under one clinic account. Each doctor works from a home branch, so appointments,
// visits and invoices follow the doctor; an expense is booked to a branch or to the whole clinic.
const db = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS branches (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL,
  city TEXT,
  address TEXT,
  phone TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);
function addColumn(table, col, type) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
}
addColumn('users', 'branch_id', 'INTEGER');
addColumn('expenses', 'branch_id', 'INTEGER');

const monthKey = (d) => d.toISOString().slice(0, 7);
// The clinic's local clock as a Date whose UTC fields read local time.
const riyadhNow = () => new Date(require('./country').nowLocal().replace(' ', 'T') + 'Z');

module.exports = function mount(app, { auth, role, wrap, HttpError, audit }) {
  const own = (cid, id) => {
    if (id === null || id === undefined || id === '') return null;
    const b = db.prepare('SELECT id FROM branches WHERE id=? AND clinic_id=?').get(id, cid);
    if (!b) throw new HttpError(400, 'الفرع غير موجود');
    return b.id;
  };
  const clean = (body) => {
    const name = String((body && body.name) || '').trim().slice(0, 80);
    if (!name) throw new HttpError(400, 'اكتب اسم الفرع');
    return { name, city: body.city || null, address: body.address || null, phone: body.phone || null };
  };

  app.get('/api/branches', auth, wrap((req) => db.prepare(`SELECT b.*, (SELECT COUNT(*) FROM users u WHERE u.branch_id=b.id AND u.active=1) staff
    FROM branches b WHERE b.clinic_id=? ORDER BY b.active DESC, b.id`).all(req.user.clinic_id)));
  app.post('/api/branches', auth, role('admin'), wrap((req) => {
    const f = clean(req.body);
    const info = db.prepare('INSERT INTO branches (clinic_id,name,city,address,phone) VALUES (?,?,?,?,?)').run(req.user.clinic_id, f.name, f.city, f.address, f.phone);
    audit(req, 'create', 'branch', info.lastInsertRowid);
    return { id: info.lastInsertRowid };
  }));
  app.put('/api/branches/:id', auth, role('admin'), wrap((req) => {
    const id = own(req.user.clinic_id, req.params.id);
    const f = clean(req.body);
    db.prepare('UPDATE branches SET name=?, city=?, address=?, phone=?, active=? WHERE id=?').run(f.name, f.city, f.address, f.phone, req.body.active === 0 || req.body.active === false ? 0 : 1, id);
    audit(req, 'update', 'branch', id);
    return { ok: true };
  }));
  app.put('/api/users/:id/branch', auth, role('admin'), wrap((req) => {
    const b = own(req.user.clinic_id, req.body && req.body.branch_id);
    const r = db.prepare('UPDATE users SET branch_id=? WHERE id=? AND clinic_id=?').run(b, req.params.id, req.user.clinic_id);
    if (!r.changes) throw new HttpError(404, 'غير موجود');
    audit(req, 'update', 'user', +req.params.id);
    return { ok: true };
  }));
  app.put('/api/expenses/:id/branch', auth, role('admin', 'accountant'), wrap((req) => {
    const b = own(req.user.clinic_id, req.body && req.body.branch_id);
    const r = db.prepare('UPDATE expenses SET branch_id=? WHERE id=? AND clinic_id=?').run(b, req.params.id, req.user.clinic_id);
    if (!r.changes) throw new HttpError(404, 'غير موجود');
    return { ok: true };
  }));

  // Branch comparison for one month, plus six months of revenue per branch.
  app.get('/api/reports/branches', auth, role('admin', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    // Default to the last full month: this month's salaries and rent are not all in yet.
    const last = riyadhNow(); last.setUTCDate(1); last.setUTCMonth(last.getUTCMonth() - 1);
    const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : monthKey(last);
    const branches = db.prepare('SELECT id, name, city FROM branches WHERE clinic_id=? AND active=1 ORDER BY id').all(cid);
    const rows = [...branches, { id: 0, name: 'مبيعات عامة (باقات وعضويات)' }];
    const key = (id) => (id ? '=' + Number(id) : ' IS NULL');
    const months = [...Array(6).keys()].map((k) => { const d = new Date(month + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 5 + k); return monthKey(d); });
    const revOf = (bid, m) => db.prepare(`SELECT COALESCE(SUM(i.subtotal-i.discount),0) v, COUNT(*) n FROM invoices i LEFT JOIN visits v ON v.id=i.visit_id LEFT JOIN users u ON u.id=v.doctor_id
      WHERE i.clinic_id=? AND i.doc_type='invoice' AND i.status<>'void' AND substr(i.issued_at,1,7)=? AND u.branch_id${key(bid)}`).get(cid, m);
    const shared = db.prepare('SELECT COALESCE(SUM(amount-vat),0) v FROM expenses WHERE clinic_id=? AND branch_id IS NULL AND substr(spent_on,1,7)=?').get(cid, month).v;
    const out = rows.map((b) => {
      const rev = revOf(b.id, month);
      const ap = db.prepare(`SELECT COUNT(*) n, SUM(a.status='no_show') ns, SUM(a.status='done') done FROM appointments a JOIN users u ON u.id=a.doctor_id
        WHERE a.clinic_id=? AND substr(a.start_at,1,7)=? AND u.branch_id${key(b.id)}`).get(cid, month);
      const pts = db.prepare(`SELECT COUNT(DISTINCT v.patient_id) n FROM visits v JOIN users u ON u.id=v.doctor_id WHERE v.clinic_id=? AND substr(v.created_at,1,7)=? AND u.branch_id${key(b.id)}`).get(cid, month).n;
      const cost = b.id ? db.prepare('SELECT COALESCE(SUM(amount-vat),0) v FROM expenses WHERE clinic_id=? AND branch_id=? AND substr(spent_on,1,7)=?').get(cid, b.id, month).v : 0;
      const doctors = db.prepare(`SELECT u.id, u.name, COALESCE(SUM(i.subtotal-i.discount),0) revenue, COUNT(i.id) invoices FROM users u
        LEFT JOIN visits v ON v.doctor_id=u.id AND substr(v.created_at,1,7)=?
        LEFT JOIN invoices i ON i.visit_id=v.id AND i.doc_type='invoice' AND i.status<>'void'
        WHERE u.clinic_id=? AND u.role='doctor' AND u.active=1 AND u.branch_id${key(b.id)} GROUP BY u.id ORDER BY revenue DESC`).all(month, cid);
      return { id: b.id, name: b.name, city: b.city || null, revenue: Math.round(rev.v), invoices: rev.n, appointments: ap.n || 0, noShow: ap.n ? Math.round(((ap.ns || 0) / ap.n) * 1000) / 10 : 0, patients: pts, cost: Math.round(cost), doctors, trend: months.map((m) => Math.round(revOf(b.id, m).v)) };
    }).filter((b) => b.id || b.revenue || b.appointments);
    // Shared costs (rent of a head office, salaries booked to the clinic) are split by revenue share.
    const total = out.reduce((s, b) => s + b.revenue, 0);
    out.forEach((b) => { b.sharedCost = total ? Math.round((shared * b.revenue) / total) : 0; b.net = b.revenue - b.cost - b.sharedCost; b.margin = b.revenue ? Math.round((b.net / b.revenue) * 1000) / 10 : 0; b.share = total ? Math.round((b.revenue / total) * 1000) / 10 : 0; });
    return { month, months, branches: out, shared: Math.round(shared), total };
  }));

  return { own };
};
