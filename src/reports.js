// Owner reports: monthly profit and loss, VAT return, money owed, patients, busy hours and no-shows, stock value.
// Revenue here is what the clinic keeps: tax invoices that still stand, before VAT. A corrected invoice counts once,
// through its replacement. The VAT return instead follows what was reported: every invoice, minus credit notes.
const db = require('./db');

const AGE_GROUPS = [[0, 12, '0-12'], [13, 17, '13-17'], [18, 30, '18-30'], [31, 45, '31-45'], [46, 60, '46-60'], [61, 200, '+60']];

module.exports = function mount(app, { auth, role, wrap, HttpError, today, round2 }) {
  const r2 = (v) => round2(Number(v) || 0);
  const monthList = (n, end = today().slice(0, 7)) => {
    const out = [];
    let [y, m] = end.split('-').map(Number);
    for (let i = 0; i < n; i++) { out.unshift(`${y}-${String(m).padStart(2, '0')}`); m--; if (!m) { m = 12; y--; } }
    return out;
  };
  const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
  const addMonth = (ym, k) => { let [y, m] = ym.split('-').map(Number); m += k; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return `${y}-${String(m).padStart(2, '0')}`; };
  const STANDING = "i.doc_type='invoice' AND i.status<>'void'";
  const months = (req, def = 12) => Math.min(24, Math.max(3, parseInt(req.query.months, 10) || def));

  /* ---------- monthly profit and loss ---------- */
  function pnl(cid, n) {
    const list = monthList(n);
    const from = list[0] + '-01', to = lastDay(list[list.length - 1]);
    const rev = db.prepare(`SELECT substr(i.issued_at,1,7) m, COUNT(*) invoices, SUM(i.subtotal - i.discount) revenue, SUM(i.vat) vat, SUM(i.insurance_share) insurance,
        SUM(i.discount) discount, SUM(i.paid) paid, COUNT(DISTINCT i.patient_id) patients
      FROM invoices i WHERE i.clinic_id=? AND ${STANDING} AND substr(i.issued_at,1,10) BETWEEN ? AND ? GROUP BY m`).all(cid, from, to);
    const exp = db.prepare(`SELECT substr(spent_on,1,7) m, category, SUM(amount) amount, SUM(vat) vat FROM expenses WHERE clinic_id=? AND spent_on BETWEEN ? AND ? GROUP BY m, category`).all(cid, from, to);
    const cats = [...new Set(exp.map((e) => e.category))].sort((a, b) => exp.filter((e) => e.category === b).reduce((s, e) => s + e.amount, 0) - exp.filter((e) => e.category === a).reduce((s, e) => s + e.amount, 0));
    const rows = list.map((m) => {
      const r = rev.find((x) => x.m === m) || {};
      const e = exp.filter((x) => x.m === m);
      const byCat = Object.fromEntries(cats.map((c) => [c, r2(e.filter((x) => x.category === c).reduce((s, x) => s + x.amount, 0))]));
      const expenses = r2(e.reduce((s, x) => s + x.amount, 0));
      const inputVat = r2(e.reduce((s, x) => s + (x.vat || 0), 0));
      const revenue = r2(r.revenue);
      const cost = r2(expenses - inputVat);
      const net = r2(revenue - cost);
      return { month: m, invoices: r.invoices || 0, patients: r.patients || 0, revenue, vat: r2(r.vat), insurance: r2(r.insurance), discount: r2(r.discount), expenses, inputVat, cost, byCat, net, margin: revenue ? Math.round((net / revenue) * 1000) / 10 : 0 };
    });
    const cur = rows[rows.length - 1], prev = rows[rows.length - 2];
    const ytdRows = rows.filter((r) => r.month.slice(0, 4) === cur.month.slice(0, 4));
    const sum = (rs, k) => r2(rs.reduce((s, r) => s + r[k], 0));
    const best = rows.slice(0, -1).reduce((b, r) => (!b || r.net > b.net ? r : b), null);
    // The current month is still running: project it from the days gone so far.
    const dayNo = +today().slice(8, 10), days = +lastDay(cur.month).slice(8, 10);
    const forecast = { revenue: r2((cur.revenue / Math.max(1, dayNo)) * days), days, dayNo };
    return { months: rows, categories: cats, current: cur, previous: prev, ytd: { revenue: sum(ytdRows, 'revenue'), cost: sum(ytdRows, 'cost'), net: sum(ytdRows, 'net'), months: ytdRows.length }, best, forecast };
  }
  app.get('/api/reports/pnl', auth, role('admin', 'accountant'), wrap((req) => pnl(req.user.clinic_id, months(req))));

  /* ---------- VAT return ---------- */
  function period(p) {
    const t = today();
    if (!p) { const q = Math.ceil(+t.slice(5, 7) / 3); p = `${t.slice(0, 4)}-Q${q}`; }
    let m = /^(\d{4})-Q([1-4])$/.exec(p);
    if (m) { const s = `${m[1]}-${String((m[2] - 1) * 3 + 1).padStart(2, '0')}`; const e = addMonth(s, 2); return { key: p, kind: 'quarter', from: s + '-01', to: lastDay(e), months: [s, addMonth(s, 1), e], due: lastDay(addMonth(e, 1)) }; }
    m = /^(\d{4})-(\d{2})$/.exec(p);
    if (m && +m[2] >= 1 && +m[2] <= 12) return { key: p, kind: 'month', from: p + '-01', to: lastDay(p), months: [p], due: lastDay(addMonth(p, 1)) };
    throw new HttpError(400, 'الفترة غير صحيحة');
  }
  app.get('/api/reports/vat', auth, role('admin', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const P = period(req.query.period);
    const reported = `i.doc_type IN ('invoice','debit') AND (i.status<>'void' OR EXISTS (SELECT 1 FROM invoices c WHERE c.ref_invoice_id=i.id AND c.doc_type='credit'))`;
    const sales = db.prepare(`SELECT substr(i.issued_at,1,7) m, CASE WHEN i.vat_rate>0 THEN 'standard' ELSE 'zero' END kind, COUNT(*) n, SUM(i.subtotal - i.discount) base, SUM(i.vat) vat
      FROM invoices i WHERE i.clinic_id=? AND ${reported} AND substr(i.issued_at,1,10) BETWEEN ? AND ? GROUP BY m, kind`).all(cid, P.from, P.to);
    const credits = db.prepare(`SELECT substr(i.issued_at,1,7) m, COUNT(*) n, SUM(i.subtotal - i.discount) base, SUM(i.vat) vat
      FROM invoices i WHERE i.clinic_id=? AND i.doc_type='credit' AND substr(i.issued_at,1,10) BETWEEN ? AND ? GROUP BY m`).all(cid, P.from, P.to);
    const buys = db.prepare(`SELECT substr(spent_on,1,7) m, COUNT(*) n, SUM(amount - vat) base, SUM(vat) vat FROM expenses WHERE clinic_id=? AND vat>0 AND spent_on BETWEEN ? AND ? GROUP BY m`).all(cid, P.from, P.to);
    const tot = (rows, k, f = () => true) => r2(rows.filter(f).reduce((s, r) => s + (r[k] || 0), 0));
    const box = {
      standard: { base: tot(sales, 'base', (r) => r.kind === 'standard'), vat: tot(sales, 'vat', (r) => r.kind === 'standard'), n: tot(sales, 'n', (r) => r.kind === 'standard') },
      zero: { base: tot(sales, 'base', (r) => r.kind === 'zero'), vat: 0, n: tot(sales, 'n', (r) => r.kind === 'zero') },
      credits: { base: tot(credits, 'base'), vat: tot(credits, 'vat'), n: tot(credits, 'n') },
      purchases: { base: tot(buys, 'base'), vat: tot(buys, 'vat'), n: tot(buys, 'n') },
    };
    const output = r2(box.standard.vat - box.credits.vat);
    const net = r2(output - box.purchases.vat);
    const monthly = P.months.map((m) => {
      const o = tot(sales, 'vat', (r) => r.m === m && r.kind === 'standard') - tot(credits, 'vat', (r) => r.m === m);
      const inp = tot(buys, 'vat', (r) => r.m === m);
      return { month: m, sales: r2(tot(sales, 'base', (r) => r.m === m) - tot(credits, 'base', (r) => r.m === m)), output: r2(o), input: inp, net: r2(o - inp) };
    });
    const zatca = db.prepare(`SELECT zatca_status s, COUNT(*) n FROM invoices WHERE clinic_id=? AND substr(issued_at,1,10) BETWEEN ? AND ? GROUP BY s`).all(cid, P.from, P.to);
    const t = today();
    const periods = [];
    { let y = +t.slice(0, 4), q = Math.ceil(+t.slice(5, 7) / 3); for (let i = 0; i < 6; i++) { periods.push(`${y}-Q${q}`); q--; if (!q) { q = 4; y--; } } }
    return { period: P, box, output, net, monthly, zatca, periods, daysLeft: Math.round((Date.parse(P.due) - Date.parse(t)) / 864e5) };
  }));

  /* ---------- money owed: patients and insurers ---------- */
  const bucketOf = (days) => (days <= 30 ? 'b30' : days <= 60 ? 'b60' : days <= 90 ? 'b90' : 'b90p');
  app.get('/api/reports/aging', auth, role('admin', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const t = today();
    const owed = db.prepare(`SELECT i.id, i.invoice_no, i.patient_id, p.name, p.phone, substr(i.issued_at,1,10) day, ROUND(i.patient_share - i.paid, 2) due,
        CAST(julianday(?) - julianday(substr(i.issued_at,1,10)) AS INTEGER) days
      FROM invoices i JOIN patients p ON p.id=i.patient_id WHERE i.clinic_id=? AND ${STANDING} AND i.patient_share - i.paid > 0.005 ORDER BY i.issued_at`).all(t, cid);
    const empty = () => ({ b30: 0, b60: 0, b90: 0, b90p: 0 });
    const patients = empty();
    const people = new Map();
    for (const o of owed) {
      patients[bucketOf(o.days)] = r2(patients[bucketOf(o.days)] + o.due);
      const p = people.get(o.patient_id) || { patient_id: o.patient_id, name: o.name, phone: o.phone, due: 0, invoices: 0, oldest: 0, first_invoice: o.id };
      p.due = r2(p.due + o.due); p.invoices++; p.oldest = Math.max(p.oldest, o.days);
      people.set(o.patient_id, p);
    }
    const claims = db.prepare(`SELECT ins.id insurer_id, ins.name insurer, i.insurance_share amt, i.claim_status,
        CAST(julianday(?) - julianday(substr(i.issued_at,1,10)) AS INTEGER) days
      FROM invoices i JOIN insurers ins ON ins.id=i.insurer_id WHERE i.clinic_id=? AND ${STANDING} AND i.insurance_share > 0`).all(t, cid);
    const insurers = new Map();
    const insTotal = empty();
    for (const c of claims) {
      const r = insurers.get(c.insurer_id) || { insurer: c.insurer, ...empty(), open: 0, rejected: 0, rejectedAmt: 0, all: 0, paid: 0 };
      r.all++;
      if (c.claim_status === 'paid') r.paid++;
      else if (c.claim_status === 'rejected') { r.rejected++; r.rejectedAmt = r2(r.rejectedAmt + c.amt); }
      else { const b = bucketOf(c.days); r[b] = r2(r[b] + c.amt); insTotal[b] = r2(insTotal[b] + c.amt); r.open = r2(r.open + c.amt); }
      insurers.set(c.insurer_id, r);
    }
    const list = [...insurers.values()].map((r) => ({ ...r, rejectRate: r.all ? Math.round((r.rejected / r.all) * 1000) / 10 : 0 })).sort((a, b) => b.open - a.open);
    const sum = (o) => r2(o.b30 + o.b60 + o.b90 + o.b90p);
    return { patients, patientsTotal: sum(patients), debtors: [...people.values()].sort((a, b) => b.due - a.due).slice(0, 20), debtorsCount: people.size,
      insurance: insTotal, insuranceTotal: sum(insTotal), insurers: list, rejectedTotal: r2(list.reduce((s, r) => s + r.rejectedAmt, 0)) };
  }));

  /* ---------- patients: new, returning, kept, where they come from ---------- */
  app.get('/api/reports/patients', auth, role('admin', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const n = months(req);
    const list = monthList(n);
    const from = list[0] + '-01', to = lastDay(list[list.length - 1]);
    const t = today();
    const firstVisit = `(SELECT MIN(substr(v2.created_at,1,10)) FROM visits v2 WHERE v2.patient_id=v.patient_id)`;
    const seen = db.prepare(`SELECT substr(v.created_at,1,7) m, COUNT(*) visits, COUNT(DISTINCT v.patient_id) patients,
        COUNT(DISTINCT CASE WHEN substr(${firstVisit},1,7) = substr(v.created_at,1,7) THEN v.patient_id END) fresh
      FROM visits v WHERE v.clinic_id=? AND substr(v.created_at,1,10) BETWEEN ? AND ? GROUP BY m`).all(cid, from, to);
    const firsts = db.prepare(`SELECT patient_id, MIN(substr(created_at,1,10)) first FROM visits WHERE clinic_id=? GROUP BY patient_id`).all(cid);
    const allVisits = db.prepare('SELECT patient_id, substr(created_at,1,10) day FROM visits WHERE clinic_id=? ORDER BY created_at').all(cid);
    const byPatient = new Map();
    for (const v of allVisits) { const a = byPatient.get(v.patient_id) || []; a.push(v.day); byPatient.set(v.patient_id, a); }
    const plusDays = (d, k) => new Date(Date.parse(d + 'T12:00:00Z') + k * 864e5).toISOString().slice(0, 10);
    // Of the patients first seen in a month, how many came back within 90 days.
    const cohorts = list.map((m) => {
      const fresh = firsts.filter((f) => f.first.slice(0, 7) === m);
      const mature = plusDays(lastDay(m), 90) <= t;
      const back = fresh.filter((f) => (byPatient.get(f.patient_id) || []).some((d) => d > f.first && d <= plusDays(f.first, 90))).length;
      return { month: m, fresh: fresh.length, back, rate: fresh.length ? Math.round((back / fresh.length) * 1000) / 10 : 0, mature };
    });
    const monthsOut = list.map((m) => {
      const s = seen.find((x) => x.m === m) || { visits: 0, patients: 0, fresh: 0 };
      return { month: m, visits: s.visits, patients: s.patients, fresh: s.fresh, returning: s.patients - s.fresh };
    });
    const last = db.prepare('SELECT patient_id, MAX(substr(created_at,1,10)) last FROM visits WHERE clinic_id=? GROUP BY patient_id').all(cid);
    const status = { active: 0, slipping: 0, lost: 0 };
    for (const l of last) { const d = (Date.parse(t) - Date.parse(l.last)) / 864e5; if (d <= 180) status.active++; else if (d <= 365) status.slipping++; else status.lost++; }
    const pts = db.prepare(`SELECT p.id, p.gender, p.birth_date, p.nationality, p.city, COALESCE(p.source,'unknown') source FROM patients p WHERE p.clinic_id=? AND EXISTS (SELECT 1 FROM visits v WHERE v.patient_id=p.id AND substr(v.created_at,1,10) BETWEEN ? AND ?)`).all(cid, from, to);
    const count = (arr, key) => { const m = {}; for (const x of arr) { const k = key(x) || 'غير محدد'; m[k] = (m[k] || 0) + 1; } return Object.entries(m).map(([label, v]) => ({ label, v })).sort((a, b) => b.v - a.v); };
    const ageOf = (b) => (b ? Math.floor((Date.parse(t) - Date.parse(b)) / 31557600000) : null);
    const ages = AGE_GROUPS.map(([lo, hi, label]) => ({ label, v: pts.filter((p) => { const a = ageOf(p.birth_date); return a != null && a >= lo && a <= hi; }).length }));
    const money = db.prepare(`SELECT COUNT(DISTINCT i.patient_id) payers, SUM(i.subtotal - i.discount) revenue, COUNT(*) invoices FROM invoices i WHERE i.clinic_id=? AND ${STANDING} AND substr(i.issued_at,1,10) BETWEEN ? AND ?`).get(cid, from, to);
    const bySource = db.prepare(`SELECT COALESCE(p.source,'unknown') source, COUNT(DISTINCT p.id) patients, COALESCE(SUM(i.subtotal - i.discount),0) revenue
      FROM patients p LEFT JOIN invoices i ON i.patient_id=p.id AND ${STANDING} AND substr(i.issued_at,1,10) BETWEEN ? AND ?
      WHERE p.clinic_id=? AND substr(p.created_at,1,10) BETWEEN ? AND ? GROUP BY source ORDER BY patients DESC`).all(from, to, cid, from, to);
    const spend = db.prepare('SELECT source, SUM(amount) amount FROM marketing_spend WHERE clinic_id=? AND month BETWEEN ? AND ? GROUP BY source').all(cid, list[0], list[list.length - 1]);
    const matureCohorts = cohorts.filter((c) => c.mature && c.fresh);
    return {
      months: monthsOut, cohorts, status,
      retention: matureCohorts.length ? Math.round((matureCohorts.reduce((s, c) => s + c.back, 0) / matureCohorts.reduce((s, c) => s + c.fresh, 0)) * 1000) / 10 : 0,
      gender: count(pts, (p) => p.gender), ages, nationality: count(pts, (p) => p.nationality).slice(0, 6), city: count(pts, (p) => p.city).slice(0, 6),
      perPatient: money.payers ? r2(money.revenue / money.payers) : 0, visitsPerPatient: pts.length ? Math.round((allVisits.filter((v) => v.day >= from && v.day <= to).length / pts.length) * 10) / 10 : 0,
      seen: pts.length, bySource: bySource.map((s) => ({ ...s, revenue: r2(s.revenue), spend: r2(spend.find((x) => x.source === s.source)?.amount) })),
    };
  }));

  /* ---------- appointments: busy hours, no-shows, doctor load ---------- */
  app.get('/api/reports/appointments', auth, role('admin', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const t = today();
    const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : t;
    const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : new Date(Date.parse(to + 'T12:00:00Z') - 89 * 864e5).toISOString().slice(0, 10);
    const clinic = db.prepare('SELECT open_time, close_time FROM clinics WHERE id=?').get(cid);
    const rows = db.prepare(`SELECT CAST(strftime('%w', start_at) AS INTEGER) dow, CAST(substr(start_at,12,2) AS INTEGER) h, status, COUNT(*) n
      FROM appointments WHERE clinic_id=? AND substr(start_at,1,10) BETWEEN ? AND ? GROUP BY dow, h, status`).all(cid, from, to);
    const heat = {};
    for (const r of rows) if (r.status !== 'cancelled') { const k = `${r.dow}-${r.h}`; heat[k] = (heat[k] || 0) + r.n; }
    const hoursSeen = [...new Set(rows.map((r) => r.h))].sort((a, b) => a - b);
    const byDow = [0, 1, 2, 3, 4, 5, 6].map((d) => {
      const rs = rows.filter((r) => r.dow === d);
      const all = rs.reduce((s, r) => s + r.n, 0), miss = rs.filter((r) => r.status === 'no_show').reduce((s, r) => s + r.n, 0);
      return { dow: d, total: all, noShow: miss, rate: all ? Math.round((miss / all) * 1000) / 10 : 0 };
    });
    const trend = db.prepare(`SELECT substr(start_at,1,7) m, COUNT(*) total, SUM(status='no_show') no_show, SUM(status='cancelled') cancelled, SUM(source='online') online
      FROM appointments WHERE clinic_id=? AND substr(start_at,1,10) BETWEEN ? AND ? GROUP BY m ORDER BY m`).all(cid, monthList(12)[0] + '-01', t);
    const workDays = db.prepare(`SELECT COUNT(DISTINCT substr(start_at,1,10)) n FROM appointments WHERE clinic_id=? AND substr(start_at,1,10) BETWEEN ? AND ?`).get(cid, from, to).n || 1;
    const openMin = Math.min(480, Math.max(60, (+clinic.close_time.slice(0, 2) * 60 + +clinic.close_time.slice(3, 5)) - (+clinic.open_time.slice(0, 2) * 60 + +clinic.open_time.slice(3, 5))));
    const doctors = db.prepare(`SELECT u.id, u.name, COUNT(a.id) total, SUM(a.status='done') done, SUM(a.status='no_show') no_show, SUM(a.status='cancelled') cancelled,
        SUM(CASE WHEN a.status NOT IN ('cancelled','no_show') THEN a.duration_min ELSE 0 END) minutes, COUNT(DISTINCT substr(a.start_at,1,10)) days
      FROM users u LEFT JOIN appointments a ON a.doctor_id=u.id AND substr(a.start_at,1,10) BETWEEN ? AND ?
      WHERE u.clinic_id=? AND u.role='doctor' AND u.active=1 GROUP BY u.id ORDER BY total DESC`).all(from, to, cid)
      .map((d) => ({ ...d, util: Math.min(100, Math.round((d.minutes / (Math.max(1, d.days) * openMin)) * 100)), noShowRate: d.total ? Math.round((d.no_show / d.total) * 1000) / 10 : 0 }));
    const totals = rows.reduce((o, r) => { o.total += r.n; if (r.status === 'no_show') o.noShow += r.n; if (r.status === 'cancelled') o.cancelled += r.n; return o; }, { total: 0, noShow: 0, cancelled: 0 });
    const lead = db.prepare(`SELECT ROUND(AVG(julianday(substr(start_at,1,10)) - julianday(substr(created_at,1,10))),1) d FROM appointments WHERE clinic_id=? AND substr(start_at,1,10) BETWEEN ? AND ? AND created_at IS NOT NULL`).get(cid, from, to).d;
    const peak = Object.entries(heat).sort((a, b) => b[1] - a[1])[0];
    const quiet = Object.entries(heat).filter(([k]) => byDow[+k.split('-')[0]].total > 0).sort((a, b) => a[1] - b[1])[0];
    return { from, to, heat, hours: hoursSeen, byDow, trend, doctors, totals, workDays, lead: lead || 0,
      peak: peak ? { dow: +peak[0].split('-')[0], h: +peak[0].split('-')[1], n: peak[1] } : null,
      quiet: quiet ? { dow: +quiet[0].split('-')[0], h: +quiet[0].split('-')[1], n: quiet[1] } : null };
  }));

  /* ---------- stock: value, low items, expiry, what gets used ---------- */
  app.get('/api/reports/stock', auth, role('admin', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const t = today();
    const items = db.prepare('SELECT id, name, unit, qty, min_qty, cost, expiry FROM stock_items WHERE clinic_id=? ORDER BY name').all(cid)
      .map((i) => ({ ...i, value: r2(i.qty * (i.cost || 0)), daysLeft: i.expiry ? Math.round((Date.parse(i.expiry) - Date.parse(t)) / 864e5) : null }));
    const batches = db.prepare(`SELECT b.batch_no, b.expires_on, b.qty_left, s.name, s.unit, s.cost FROM stock_batches b JOIN stock_items s ON s.id=b.item_id
      WHERE b.clinic_id=? AND b.qty_left > 0 AND b.expires_on IS NOT NULL AND b.expires_on <= date(?, '+90 days') ORDER BY b.expires_on`).all(cid, t);
    const batched = new Set(db.prepare('SELECT DISTINCT item_id FROM stock_batches WHERE clinic_id=?').all(cid).map((b) => b.item_id));
    const used = db.prepare(`SELECT s.name, s.unit, -SUM(m.delta) qty, -SUM(m.delta) * COALESCE(s.cost,0) value FROM stock_moves m JOIN stock_items s ON s.id=m.item_id
      WHERE s.clinic_id=? AND m.delta < 0 AND substr(m.at,1,10) >= date(?, '-30 days') GROUP BY s.id ORDER BY value DESC LIMIT 10`).all(cid, t);
    const expiring = [
      ...items.filter((i) => i.daysLeft != null && i.daysLeft <= 90 && i.qty > 0 && !batched.has(i.id)).map((i) => ({ name: i.name, batch: '', expires: i.expiry, qty: i.qty, unit: i.unit, value: i.value, daysLeft: i.daysLeft })),
      ...batches.map((b) => ({ name: b.name, batch: b.batch_no, expires: b.expires_on, qty: b.qty_left, unit: b.unit, value: r2(b.qty_left * (b.cost || 0)), daysLeft: Math.round((Date.parse(b.expires_on) - Date.parse(t)) / 864e5) })),
    ].sort((a, b) => a.daysLeft - b.daysLeft);
    return { items, total: r2(items.reduce((s, i) => s + i.value, 0)), low: items.filter((i) => i.qty <= i.min_qty), expiring, expiringValue: r2(expiring.filter((e) => e.daysLeft <= 30).reduce((s, e) => s + e.value, 0)), used: used.map((u) => ({ ...u, value: r2(u.value) })) };
  }));

  return { pnl };
};
