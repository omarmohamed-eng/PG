// The owner's routine: getting a new clinic ready, a short brief every morning, and closing the month.
// A closed month is locked for expenses so the profit and the VAT return that were filed stay the same.
const db = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS month_closes (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  month TEXT NOT NULL,
  closed_at TEXT NOT NULL,
  closed_by INTEGER REFERENCES users(id),
  snapshot TEXT,
  reopened_at TEXT,
  reopen_reason TEXT,
  UNIQUE (clinic_id, month)
);
`);
const cols = db.prepare('PRAGMA table_info(clinics)').all().map((c) => c.name);
if (!cols.includes('setup_ack')) db.exec("ALTER TABLE clinics ADD COLUMN setup_ack TEXT NOT NULL DEFAULT '{}'");

const ACKABLE = ['services', 'insurers', 'patients', 'hours'];

module.exports = function mount(app, { auth, role, wrap, HttpError, audit, today, nowLocal, round2, getReports, getPlus }) {
  const clinicOf = (cid) => db.prepare('SELECT * FROM clinics WHERE id=?').get(cid);
  const ackOf = (c) => { try { return JSON.parse(c.setup_ack || '{}'); } catch { return {}; } };
  const count = (sql, ...p) => db.prepare(sql).get(...p).n;

  /* ---------- getting a new clinic ready ---------- */
  function setup(cid) {
    const c = clinicOf(cid);
    const ack = ackOf(c);
    const doctors = db.prepare("SELECT name, license_no, stamp FROM users WHERE clinic_id=? AND role='doctor' AND active=1").all(cid);
    const egs = db.prepare('SELECT status, env FROM zatca_egs WHERE clinic_id=?').get(cid);
    const steps = [
      { key: 'profile', done: !!(c.vat_number && c.cr_number && c.license_number && c.building_no && c.postal_code), link: '#/settings/clinic', missing: [!c.vat_number && 'الرقم الضريبي', !c.cr_number && 'السجل التجاري', !c.license_number && 'ترخيص الوزارة', !(c.building_no && c.postal_code) && 'العنوان الوطني'].filter(Boolean) },
      { key: 'hours', done: !!ack.hours, ack: true, link: '#/settings/clinic' },
      { key: 'team', done: count("SELECT COUNT(*) n FROM users WHERE clinic_id=? AND active=1 AND role<>'admin'", cid) > 0, link: '#/settings/users' },
      { key: 'services', done: !!ack.services, ack: true, link: '#/settings/services' },
      { key: 'doctors', done: doctors.length > 0 && doctors.every((d) => d.license_no), link: '#/documents', missing: doctors.filter((d) => !d.license_no).map((d) => d.name) },
      { key: 'insurers', done: !!ack.insurers || count('SELECT COUNT(*) n FROM insurers WHERE clinic_id=?', cid) > 0, ack: true, link: '#/settings/insurers' },
      { key: 'print', done: !!(c.logo || c.doc_header), link: '#/settings/prints' },
      { key: 'fatoora', done: egs?.status === 'active' && egs.env === 'core', partial: egs?.status === 'active', link: '#/settings/einvoice' },
      { key: 'booking', done: !!c.online_booking, link: '#/settings/clinic' },
      { key: 'patients', done: !!ack.patients || count('SELECT COUNT(*) n FROM patients WHERE clinic_id=?', cid) >= 20, ack: true, link: '#/settings/import' },
    ];
    const done = steps.filter((s) => s.done).length;
    return { steps, done, total: steps.length, slug: c.slug };
  }
  app.get('/api/owner/setup', auth, role('admin'), wrap((req) => setup(req.user.clinic_id)));
  app.post('/api/owner/setup/:key', auth, role('admin'), wrap((req) => {
    if (!ACKABLE.includes(req.params.key)) throw new HttpError(400, 'خطوة غير معروفة');
    const c = clinicOf(req.user.clinic_id);
    const ack = { ...ackOf(c), [req.params.key]: req.body?.done === false ? undefined : nowLocal() };
    db.prepare('UPDATE clinics SET setup_ack=? WHERE id=?').run(JSON.stringify(ack), c.id);
    return setup(c.id);
  }));

  /* ---------- the morning brief ---------- */
  app.get('/api/owner/brief', auth, role('admin', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const d = today();
    const c = clinicOf(cid);
    const appts = db.prepare(`SELECT a.status, a.start_at, COALESCE(s.price,0) price FROM appointments a LEFT JOIN services s ON s.id=a.service_id
      WHERE a.clinic_id=? AND substr(a.start_at,1,10)=? AND a.status<>'cancelled'`).all(cid, d);
    const unconfirmed = appts.filter((a) => a.status === 'booked').length;
    const expected = round2(appts.reduce((s, a) => s + a.price, 0));
    const rev = (from, to) => db.prepare(`SELECT COALESCE(SUM(subtotal - discount),0) v, COUNT(DISTINCT substr(issued_at,1,10)) days FROM invoices
      WHERE clinic_id=? AND doc_type='invoice' AND status<>'void' AND substr(issued_at,1,10) BETWEEN ? AND ?`).get(cid, from, to);
    const plusDays = (k) => new Date(Date.parse(d + 'T12:00:00Z') + k * 864e5).toISOString().slice(0, 10);
    const yesterday = rev(plusDays(-1), plusDays(-1)).v;
    const last30 = rev(plusDays(-30), plusDays(-1));
    const avg = last30.days ? round2(last30.v / last30.days) : 0;
    const month = rev(d.slice(0, 8) + '01', d);
    const lastMonthSame = (() => { const [y, m] = d.split('-').map(Number); const pm = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; return rev(pm + '-01', pm + d.slice(7)).v; })();
    const owed = db.prepare("SELECT COALESCE(SUM(patient_share - paid),0) v, COUNT(*) n FROM invoices WHERE clinic_id=? AND doc_type='invoice' AND status<>'void' AND patient_share - paid > 0.005").get(cid);
    const oldClaims = db.prepare(`SELECT COALESCE(SUM(insurance_share),0) v, COUNT(*) n FROM invoices WHERE clinic_id=? AND doc_type='invoice' AND status<>'void' AND insurance_share>0
      AND COALESCE(claim_status,'pending') NOT IN ('paid','rejected') AND substr(issued_at,1,10) < ?`).get(cid, plusDays(-90));
    const lowStock = count('SELECT COUNT(*) n FROM stock_items WHERE clinic_id=? AND qty <= min_qty', cid);
    const licenses = db.prepare('SELECT name, expires_on FROM licenses WHERE clinic_id=? AND expires_on BETWEEN ? AND ? ORDER BY expires_on').all(cid, d, plusDays(45));
    const birthdays = count("SELECT COUNT(*) n FROM patients WHERE clinic_id=? AND substr(birth_date,6,5)=?", cid, d.slice(5));
    const reviews = db.prepare("SELECT COUNT(*) n, ROUND(AVG(rating),1) avg FROM appointments WHERE clinic_id=? AND rating IS NOT NULL AND substr(start_at,1,10)=?").get(cid, plusDays(-1));
    const zatcaLate = count("SELECT COUNT(*) n FROM invoices WHERE clinic_id=? AND zatca_status IN ('pending','rejected')", cid);
    // VAT for a quarter is due by the end of the following month, so January, April, July and October carry a deadline.
    const mNo = +d.slice(5, 7);
    const vatDueDate = [1, 4, 7, 10].includes(mNo) ? `${d.slice(0, 7)}-${String(new Date(Date.UTC(+d.slice(0, 4), mNo, 0)).getUTCDate()).padStart(2, '0')}` : null;
    const lastClosed = db.prepare('SELECT month FROM month_closes WHERE clinic_id=? AND reopened_at IS NULL ORDER BY month DESC LIMIT 1').get(cid)?.month || null;
    const prevMonth = (() => { const [y, m] = d.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; })();
    return {
      date: d, clinic: c.name, appts: appts.length, unconfirmed, expected, yesterday: round2(yesterday), avg, monthToDate: round2(month.v), lastMonthSame: round2(lastMonthSame),
      owed: { v: round2(owed.v), n: owed.n }, oldClaims: { v: round2(oldClaims.v), n: oldClaims.n }, lowStock, licenses, birthdays, reviews, zatcaLate,
      vatDue: vatDueDate ? { date: vatDueDate, days: Math.round((Date.parse(vatDueDate) - Date.parse(d)) / 864e5) } : null,
      monthOpen: lastClosed !== prevMonth && +d.slice(8, 10) >= 3 ? prevMonth : null,
    };
  }));

  /* ---------- closing the month ---------- */
  const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '');
  const closedRow = (cid, m) => db.prepare('SELECT * FROM month_closes WHERE clinic_id=? AND month=? AND reopened_at IS NULL').get(cid, m);
  function assertOpen(cid, day) {
    const m = String(day || today()).slice(0, 7);
    if (closedRow(cid, m)) throw new HttpError(409, `شهر ${m} مقفول. افتحه من المالية ثم إقفال الشهر لو محتاج تعدّل`);
  }
  function monthCheck(cid, m) {
    const from = m + '-01', to = m + '-31';
    const inv = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(subtotal - discount),0) revenue, COALESCE(SUM(vat),0) vat,
        SUM(zatca_status IN ('pending','rejected')) unreported, SUM(patient_share - paid > 0.005) unpaid, COALESCE(SUM(CASE WHEN patient_share - paid > 0.005 THEN patient_share - paid END),0) unpaidAmt,
        SUM(insurance_share > 0 AND COALESCE(claim_status,'pending') = 'pending') unclaimed
      FROM invoices WHERE clinic_id=? AND doc_type='invoice' AND status<>'void' AND substr(issued_at,1,10) BETWEEN ? AND ?`).get(cid, from, to);
    const egs = db.prepare('SELECT status FROM zatca_egs WHERE clinic_id=?').get(cid);
    const expenses = db.prepare('SELECT COUNT(*) n, COALESCE(SUM(amount),0) v, SUM(category=\'إيجار\') rent, SUM(category=\'رواتب\') salaries FROM expenses WHERE clinic_id=? AND spent_on BETWEEN ? AND ?').get(cid, from, to);
    const payroll = db.prepare('SELECT approved_at, total FROM payroll_runs WHERE clinic_id=? AND month=?').get(cid, m);
    const staffWithSalary = count("SELECT COUNT(*) n FROM users WHERE clinic_id=? AND active=1 AND base_salary > 0", cid);
    const openVisits = count(`SELECT COUNT(*) n FROM appointments a WHERE a.clinic_id=? AND a.status IN ('arrived','in_visit','booked','confirmed') AND substr(a.start_at,1,10) BETWEEN ? AND ?`, cid, from, to);
    const checks = [
      { key: 'appts', ok: openVisits === 0, n: openVisits, link: '#/appointments' },
      { key: 'zatca', ok: egs?.status === 'active' && !inv.unreported, n: inv.unreported || 0, info: !egs || egs.status !== 'active', link: '#/settings/einvoice' },
      { key: 'claims', ok: !inv.unclaimed, n: inv.unclaimed || 0, link: '#/finance/invoices' },
      { key: 'unpaid', ok: !inv.unpaid, n: inv.unpaid || 0, v: round2(inv.unpaidAmt), warn: true, link: '#/reports/aging' },
      { key: 'rent', ok: !!expenses.rent, link: '#/finance/expenses' },
      { key: 'payroll', ok: !!payroll?.approved_at || (!staffWithSalary && !!expenses.salaries), v: payroll?.total || 0, link: '#/team' },
    ];
    const pnlRow = getReports().pnl(cid, 24).months.find((r) => r.month === m) || null;
    return { month: m, checks, ready: checks.filter((c) => !c.warn && !c.info).every((c) => c.ok), invoices: inv.n, revenue: round2(inv.revenue), vat: round2(inv.vat), expenses: { n: expenses.n, v: round2(expenses.v) }, pnl: pnlRow };
  }
  app.get('/api/owner/months', auth, role('admin', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const closes = db.prepare('SELECT m.month, m.closed_at, m.reopened_at, m.reopen_reason, u.name closed_by FROM month_closes m LEFT JOIN users u ON u.id=m.closed_by WHERE m.clinic_id=? ORDER BY m.month DESC').all(cid);
    const cur = today().slice(0, 7);
    const months = [];
    let [y, mm] = cur.split('-').map(Number);
    for (let i = 0; i < 6; i++) { mm--; if (!mm) { mm = 12; y--; } months.push(`${y}-${String(mm).padStart(2, '0')}`); }
    return { months: months.map((m) => ({ month: m, close: closes.find((c) => c.month === m) || null })), current: cur };
  }));
  app.get('/api/owner/months/:m', auth, role('admin', 'accountant'), wrap((req) => {
    if (!isMonth(req.params.m)) throw new HttpError(400, 'الشهر غير صحيح');
    const cid = req.user.clinic_id;
    const close = db.prepare('SELECT m.*, u.name closed_by_name FROM month_closes m LEFT JOIN users u ON u.id=m.closed_by WHERE m.clinic_id=? AND m.month=?').get(cid, req.params.m);
    return { ...monthCheck(cid, req.params.m), close: close ? { ...close, snapshot: close.snapshot ? JSON.parse(close.snapshot) : null } : null };
  }));
  app.post('/api/owner/months/:m/close', auth, role('admin'), wrap((req) => {
    const m = req.params.m;
    if (!isMonth(m)) throw new HttpError(400, 'الشهر غير صحيح');
    if (m >= today().slice(0, 7)) throw new HttpError(409, 'لا يمكن إقفال الشهر قبل ما يخلص');
    const cid = req.user.clinic_id;
    if (closedRow(cid, m)) throw new HttpError(409, 'الشهر مقفول بالفعل');
    const chk = monthCheck(cid, m);
    if (!chk.ready && !req.body?.force) throw new HttpError(409, 'فيه خطوات لسه ما خلصتش في قائمة الإقفال');
    const snap = JSON.stringify({ revenue: chk.revenue, vat: chk.vat, invoices: chk.invoices, expenses: chk.expenses, pnl: chk.pnl, checks: chk.checks.map((c) => ({ key: c.key, ok: c.ok, n: c.n })) });
    db.prepare(`INSERT INTO month_closes (clinic_id,month,closed_at,closed_by,snapshot) VALUES (?,?,?,?,?)
      ON CONFLICT(clinic_id,month) DO UPDATE SET closed_at=excluded.closed_at, closed_by=excluded.closed_by, snapshot=excluded.snapshot, reopened_at=NULL, reopen_reason=NULL`).run(cid, m, nowLocal(), req.user.id, snap);
    audit(req, 'close', 'month', null, { month: m });
    return { ok: true };
  }));
  app.post('/api/owner/months/:m/reopen', auth, role('admin'), wrap((req) => {
    const cid = req.user.clinic_id;
    const reason = String(req.body?.reason || '').trim();
    if (!reason) throw new HttpError(400, 'اكتب سبب فتح الشهر');
    const r = db.prepare('UPDATE month_closes SET reopened_at=?, reopen_reason=? WHERE clinic_id=? AND month=? AND reopened_at IS NULL').run(nowLocal(), reason.slice(0, 200), cid, req.params.m);
    if (!r.changes) throw new HttpError(404, 'الشهر مش مقفول');
    audit(req, 'reopen', 'month', null, { month: req.params.m, reason });
    return { ok: true };
  }));

  return { assertOpen, setup };
};
