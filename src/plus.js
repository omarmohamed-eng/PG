// Clinic features from the February list that need no outside account:
// patient wallet and loyalty points (125), monthly memberships (126), gift cards sold at reception (127),
// payment plans run by the clinic (124), Google review requests with complaints routed to the manager (131),
// the real cost and profit of each procedure (134), staff attendance and payroll (136),
// no-show risk for upcoming appointments (141) and a patient portal link (121).
const crypto = require('crypto');
const db = require('./db');

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isMonth = (s) => typeof s === 'string' && /^\d{4}-\d{2}$/.test(s);
const WALLET_KINDS = ['topup', 'spend', 'refund', 'gift', 'points', 'adjust'];
const PAY_METHODS = ['مدى', 'نقدي', 'بطاقة ائتمانية', 'تحويل', 'Apple Pay'];
const WALLET_METHOD = 'محفظة';

function addMonths(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}
function addDays(date, n) {
  const t = new Date(date + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);

// The chance an appointment is missed, from what the clinic already knows. A plain points score, not a model:
// each reason adds or removes points, and the reasons are shown so staff can see why.
function noShowScore(a, today) {
  let s = 10;
  const why = [];
  const past = a.past_done + a.past_noshow;
  if (past >= 2) {
    const rate = a.past_noshow / past;
    if (rate > 0) { s += Math.round(rate * 80) + (a.past_noshow >= 2 ? 8 : 0); why.push(['history', Math.round(rate * 100)]); }
  } else if (a.past_noshow >= 1) { s += 20; why.push(['missed_before', a.past_noshow]); }
  if (a.last_status === 'no_show') { s += 12; why.push(['last_missed']); }
  if (!a.past_done) { s += 12; why.push(['new_patient']); }
  const lead = daysBetween(a.created_at.slice(0, 10), a.start_at.slice(0, 10));
  if (lead >= 14) { s += 12; why.push(['booked_long_ago', lead]); } else if (lead >= 7) { s += 6; why.push(['booked_long_ago', lead]); }
  if (a.source === 'online') { s += 6; why.push(['online']); }
  if (a.past_cancel >= 2) { s += 8; why.push(['cancels', a.past_cancel]); }
  const h = Number(a.start_at.slice(11, 13));
  if (h < 10 || h >= 20) { s += 5; why.push(['hour']); }
  if (a.status === 'confirmed') { s -= 22; why.push(['confirmed']); }
  if (a.risk_called_at) { s -= 10; why.push(['called']); }
  if (a.start_at.slice(0, 10) === today && h < 12) s -= 3;
  s = Math.max(3, Math.min(95, s));
  return { score: s, level: s >= 45 ? 'high' : s >= 25 ? 'medium' : 'low', why };
}

module.exports = function mount(app, deps) {
  const { auth, role, wrap, HttpError, audit, pick, updateRow, today, nowLocal, round2, issueInvoice, payInvoice } = deps;
  const clinicOf = (cid) => db.prepare('SELECT * FROM clinics WHERE id=?').get(cid);
  const patientOf = (cid, pid) => {
    const p = db.prepare('SELECT * FROM patients WHERE id=? AND clinic_id=?').get(pid, cid);
    if (!p) throw new HttpError(404, 'المريض غير موجود');
    return p;
  };
  const money = (v) => { const n = round2(Number(v)); return Number.isFinite(n) ? n : NaN; };

  /* ---------- 125 wallet and loyalty points ---------- */
  const walletBalance = (pid) => round2(db.prepare('SELECT COALESCE(SUM(amount),0) b FROM wallet_moves WHERE patient_id=?').get(pid).b);
  const pointsBalance = (pid) => db.prepare('SELECT COALESCE(SUM(points),0) b FROM loyalty_moves WHERE patient_id=?').get(pid).b;
  function walletAdd(cid, pid, kind, amount, extra = {}) {
    if (!WALLET_KINDS.includes(kind)) throw new HttpError(400, 'نوع الحركة غير صحيح');
    const info = db.prepare(`INSERT INTO wallet_moves (clinic_id,patient_id,kind,amount,pay_method,invoice_id,gift_card_id,note,user_id,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(cid, pid, kind, round2(amount), extra.pay_method || null, extra.invoice_id || null,
      extra.gift_card_id || null, extra.note || null, extra.user_id || null, nowLocal());
    return info.lastInsertRowid;
  }
  // Called from every place an invoice gets paid. Paying from the wallet takes the money out of it;
  // money paid any other way earns points. Throws before anything is saved if the wallet is short.
  function onPaid(cid, inv, amount, method, userId) {
    amount = round2(amount);
    if (!(amount > 0)) return;
    if (method === WALLET_METHOD) {
      const bal = walletBalance(inv.patient_id);
      if (bal + 0.005 < amount) throw new HttpError(400, `رصيد المحفظة ${bal.toFixed(2)} ر.س لا يكفي`);
      walletAdd(cid, inv.patient_id, 'spend', -amount, { invoice_id: inv.id, user_id: userId, note: inv.invoice_no });
      return;
    }
    const c = clinicOf(cid);
    if (!c.loyalty_on) return;
    const pts = Math.floor((amount / 10) * c.loyalty_rate);
    if (pts > 0) db.prepare('INSERT INTO loyalty_moves (clinic_id,patient_id,points,kind,invoice_id,note,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(cid, inv.patient_id, pts, 'earn', inv.id, inv.invoice_no, nowLocal());
  }
  // A cancelled invoice gives back what the wallet paid and takes back the points it earned.
  function onVoid(cid, inv, userId) {
    const spent = -db.prepare("SELECT COALESCE(SUM(amount),0) s FROM wallet_moves WHERE invoice_id=? AND kind='spend'").get(inv.id).s;
    if (spent > 0.005) walletAdd(cid, inv.patient_id, 'refund', spent, { invoice_id: inv.id, user_id: userId, note: inv.invoice_no });
    const pts = db.prepare("SELECT COALESCE(SUM(points),0) s FROM loyalty_moves WHERE invoice_id=? AND kind IN ('earn','reverse')").get(inv.id).s;
    if (pts > 0) db.prepare('INSERT INTO loyalty_moves (clinic_id,patient_id,points,kind,invoice_id,note,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(cid, inv.patient_id, -pts, 'reverse', inv.id, inv.invoice_no, nowLocal());
    db.prepare("UPDATE installment_plans SET status='cancelled' WHERE invoice_id=? AND status='active'").run(inv.id);
  }
  function loyaltyOf(cid, pid) {
    const c = clinicOf(cid);
    const points = pointsBalance(pid);
    return { on: !!c.loyalty_on, rate: c.loyalty_rate, value: c.loyalty_value, min: c.loyalty_min, points, points_value: round2(points * c.loyalty_value) };
  }

  app.get('/api/wallet/:pid', auth, wrap((req) => {
    const cid = req.user.clinic_id, p = patientOf(cid, req.params.pid);
    const moves = db.prepare(`SELECT w.*, i.invoice_no, u.name user_name, g.code gift_code FROM wallet_moves w LEFT JOIN invoices i ON i.id=w.invoice_id
      LEFT JOIN users u ON u.id=w.user_id LEFT JOIN gift_cards g ON g.id=w.gift_card_id WHERE w.patient_id=? ORDER BY w.id DESC LIMIT 100`).all(p.id);
    const points = db.prepare(`SELECT l.*, i.invoice_no FROM loyalty_moves l LEFT JOIN invoices i ON i.id=l.invoice_id WHERE l.patient_id=? ORDER BY l.id DESC LIMIT 60`).all(p.id);
    return { balance: walletBalance(p.id), moves, loyalty: loyaltyOf(cid, p.id), points, membership: activeMembership(p.id),
      memberships: db.prepare('SELECT m.*, mp.name plan_name, mp.color FROM memberships m JOIN membership_plans mp ON mp.id=m.plan_id WHERE m.patient_id=? ORDER BY m.id DESC').all(p.id),
      plans: installmentPlans(cid, { patient_id: p.id }), portal: portalInfo(p) };
  }));
  app.post('/api/wallet/:pid/topup', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id, p = patientOf(cid, req.params.pid);
    const amount = money(req.body.amount);
    if (!(amount > 0 && amount <= 100000)) throw new HttpError(400, 'المبلغ غير صحيح');
    const method = PAY_METHODS.includes(req.body.pay_method) ? req.body.pay_method : 'نقدي';
    const id = walletAdd(cid, p.id, 'topup', amount, { pay_method: method, user_id: req.user.id, note: String(req.body.note || '').slice(0, 200) || null });
    audit(req, 'topup', 'wallet', id);
    return { ok: true, balance: walletBalance(p.id) };
  }));
  app.post('/api/wallet/:pid/adjust', auth, role('admin'), wrap((req) => {
    const cid = req.user.clinic_id, p = patientOf(cid, req.params.pid);
    const amount = money(req.body.amount);
    const note = String(req.body.note || '').trim().slice(0, 200);
    if (!amount || Math.abs(amount) > 100000) throw new HttpError(400, 'المبلغ غير صحيح');
    if (!note) throw new HttpError(400, 'اكتب سبب التسوية');
    if (amount < 0 && walletBalance(p.id) + amount < -0.005) throw new HttpError(400, 'الرصيد لا يكفي');
    const id = walletAdd(cid, p.id, 'adjust', amount, { user_id: req.user.id, note });
    audit(req, 'adjust', 'wallet', id);
    return { ok: true, balance: walletBalance(p.id) };
  }));
  app.post('/api/wallet/:pid/redeem-points', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id, p = patientOf(cid, req.params.pid);
    const L = loyaltyOf(cid, p.id);
    if (!L.on) throw new HttpError(400, 'برنامج النقاط غير مفعّل');
    if (L.points < L.min) throw new HttpError(400, `يلزم ${L.min} نقطة على الأقل`);
    const value = round2(L.points * L.value);
    db.transaction(() => {
      db.prepare('INSERT INTO loyalty_moves (clinic_id,patient_id,points,kind,note,created_at) VALUES (?,?,?,?,?,?)').run(cid, p.id, -L.points, 'redeem', `${value} SAR`, nowLocal());
      walletAdd(cid, p.id, 'points', value, { user_id: req.user.id, note: String(L.points) });
    })();
    audit(req, 'redeem', 'points', p.id);
    return { ok: true, value, balance: walletBalance(p.id) };
  }));
  app.get('/api/loyalty', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id, c = clinicOf(cid);
    const top = db.prepare(`SELECT p.id, p.name, p.file_no, p.phone, COALESCE((SELECT SUM(amount) FROM wallet_moves w WHERE w.patient_id=p.id),0) balance,
        COALESCE((SELECT SUM(points) FROM loyalty_moves l WHERE l.patient_id=p.id),0) points
      FROM patients p WHERE p.clinic_id=? AND (EXISTS (SELECT 1 FROM wallet_moves w WHERE w.patient_id=p.id) OR EXISTS (SELECT 1 FROM loyalty_moves l WHERE l.patient_id=p.id))
      ORDER BY balance DESC, points DESC LIMIT 60`).all(cid).map((r) => ({ ...r, balance: round2(r.balance) }));
    const sums = db.prepare(`SELECT COALESCE(SUM(amount),0) held, COALESCE(SUM(CASE WHEN kind='topup' AND substr(created_at,1,7)=? THEN amount END),0) topups_month,
      COALESCE(-SUM(CASE WHEN kind='spend' AND substr(created_at,1,7)=? THEN amount END),0) spent_month FROM wallet_moves WHERE clinic_id=?`).get(today().slice(0, 7), today().slice(0, 7), cid);
    const pts = db.prepare('SELECT COALESCE(SUM(points),0) open FROM loyalty_moves WHERE clinic_id=?').get(cid).open;
    return { settings: { loyalty_on: c.loyalty_on, loyalty_rate: c.loyalty_rate, loyalty_value: c.loyalty_value, loyalty_min: c.loyalty_min },
      held: round2(sums.held), topups_month: round2(sums.topups_month), spent_month: round2(sums.spent_month), points_open: pts, points_value: round2(pts * c.loyalty_value), top };
  }));
  app.put('/api/loyalty/settings', auth, role('admin'), wrap((req) => {
    const b = req.body || {};
    const rate = Number(b.loyalty_rate), value = Number(b.loyalty_value), min = Math.round(Number(b.loyalty_min));
    if (!(rate >= 0 && rate <= 100) || !(value >= 0 && value <= 10) || !(min >= 0 && min <= 100000)) throw new HttpError(400, 'قيم غير صحيحة');
    db.prepare('UPDATE clinics SET loyalty_on=?, loyalty_rate=?, loyalty_value=?, loyalty_min=? WHERE id=?').run(b.loyalty_on ? 1 : 0, rate, value, min, req.user.clinic_id);
    audit(req, 'update', 'loyalty', req.user.clinic_id);
    return { ok: true };
  }));

  /* ---------- 126 memberships ---------- */
  function activeMembership(pid) {
    return db.prepare(`SELECT m.*, mp.name plan_name, mp.discount_pct, mp.perks, mp.color, mp.fee, mp.months FROM memberships m JOIN membership_plans mp ON mp.id=m.plan_id
      WHERE m.patient_id=? AND m.status='active' AND m.ends_on>=? ORDER BY m.ends_on DESC LIMIT 1`).get(pid, today()) || null;
  }
  // Discount an active member gets on an invoice, on the services' list prices before any other discount.
  function membershipDiscount(cid, pid, items) {
    const m = activeMembership(Number(pid));
    if (!m || !m.discount_pct) return 0;
    const svc = db.prepare('SELECT price FROM services WHERE id=? AND clinic_id=?');
    const sub = (items || []).reduce((s, it) => {
      const unit = it.unit_price != null && it.unit_price !== '' ? Number(it.unit_price) : (it.service_id ? svc.get(it.service_id, cid)?.price || 0 : 0);
      return s + (Number(it.qty) || 1) * unit;
    }, 0);
    return round2(sub * m.discount_pct / 100);
  }
  app.get('/api/membership-plans', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    return db.prepare(`SELECT mp.*, (SELECT COUNT(*) FROM memberships m WHERE m.plan_id=mp.id AND m.status='active' AND m.ends_on>=?) members
      FROM membership_plans mp WHERE mp.clinic_id=? ORDER BY mp.active DESC, mp.fee`).all(today(), cid);
  }));
  const planFields = (b) => {
    const f = pick(b || {}, ['name', 'fee', 'months', 'discount_pct', 'perks', 'color', 'active']);
    if (f.name !== undefined && !String(f.name || '').trim()) throw new HttpError(400, 'اسم العضوية مطلوب');
    if (f.fee !== undefined && !(Number(f.fee) >= 0)) throw new HttpError(400, 'الرسوم غير صحيحة');
    if (f.months !== undefined && ![1, 3, 6, 12].includes(Number(f.months))) throw new HttpError(400, 'المدة غير صحيحة');
    if (f.discount_pct !== undefined && !(Number(f.discount_pct) >= 0 && Number(f.discount_pct) <= 100)) throw new HttpError(400, 'نسبة الخصم غير صحيحة');
    if (f.color !== undefined && f.color && !/^#[0-9a-f]{6}$/i.test(f.color)) f.color = null;
    if (f.active !== undefined) f.active = f.active ? 1 : 0;
    return f;
  };
  app.post('/api/membership-plans', auth, role('admin'), wrap((req) => {
    const f = planFields(req.body);
    if (!f.name) throw new HttpError(400, 'اسم العضوية مطلوب');
    const info = db.prepare('INSERT INTO membership_plans (clinic_id,name,fee,months,discount_pct,perks,color) VALUES (?,?,?,?,?,?,?)')
      .run(req.user.clinic_id, f.name, Number(f.fee) || 0, Number(f.months) || 1, Number(f.discount_pct) || 0, f.perks || null, f.color || '#0e7c86');
    audit(req, 'create', 'membership_plan', info.lastInsertRowid);
    return { id: info.lastInsertRowid };
  }));
  app.put('/api/membership-plans/:id', auth, role('admin'), wrap((req) => {
    updateRow('membership_plans', req.params.id, req.user.clinic_id, planFields(req.body));
    audit(req, 'update', 'membership_plan', +req.params.id);
    return { ok: true };
  }));
  // Joining or renewing issues a tax invoice for the fee, paid on the spot or left due.
  function chargeMembership(cid, p, plan, body, userId, label) {
    const inv = issueInvoice(cid, { patient_id: p.id, items: [{ description: `${label}: ${plan.name}`, qty: 1, unit_price: plan.fee }],
      paid: body.paid ? 1e9 : 0, pay_method: body.pay_method || null });
    const full = db.prepare('SELECT * FROM invoices WHERE id=?').get(inv.id);
    if (full.paid > 0) onPaid(cid, full, full.paid, full.pay_method, userId);
    return inv;
  }
  app.get('/api/memberships', auth, wrap((req) => {
    const cid = req.user.clinic_id, d = today();
    const list = db.prepare(`SELECT m.*, mp.name plan_name, mp.color, mp.fee, mp.discount_pct, p.name patient_name, p.phone, p.file_no
      FROM memberships m JOIN membership_plans mp ON mp.id=m.plan_id JOIN patients p ON p.id=m.patient_id
      WHERE m.clinic_id=? AND m.status='active' ORDER BY m.ends_on`).all(cid);
    return { list: list.map((m) => ({ ...m, expired: m.ends_on < d, days_left: daysBetween(d, m.ends_on) })),
      mrr: round2(list.filter((m) => m.ends_on >= d).reduce((s, m) => s + m.fee / (db.prepare('SELECT months FROM membership_plans WHERE id=?').get(m.plan_id).months || 1), 0)) };
  }));
  app.post('/api/memberships', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id, p = patientOf(cid, req.body.patient_id);
    const plan = db.prepare('SELECT * FROM membership_plans WHERE id=? AND clinic_id=? AND active=1').get(req.body.plan_id, cid);
    if (!plan) throw new HttpError(400, 'اختر العضوية');
    if (activeMembership(p.id)) throw new HttpError(409, 'المريض عنده عضوية سارية');
    const out = db.transaction(() => {
      const start = isDate(req.body.starts_on) ? req.body.starts_on : today();
      const inv = plan.fee > 0 ? chargeMembership(cid, p, plan, req.body, req.user.id, 'عضوية') : null;
      const info = db.prepare('INSERT INTO memberships (clinic_id,patient_id,plan_id,starts_on,ends_on,status,invoice_id,created_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(cid, p.id, plan.id, start, addDays(addMonths(start, plan.months), -1), 'active', inv?.id || null, nowLocal());
      return { id: info.lastInsertRowid, invoice: inv };
    })();
    audit(req, 'create', 'membership', out.id);
    return out;
  }));
  app.post('/api/memberships/:id/renew', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const m = db.prepare("SELECT * FROM memberships WHERE id=? AND clinic_id=? AND status='active'").get(req.params.id, cid);
    if (!m) throw new HttpError(404, 'العضوية غير موجودة');
    const plan = db.prepare('SELECT * FROM membership_plans WHERE id=?').get(m.plan_id);
    const p = patientOf(cid, m.patient_id);
    const out = db.transaction(() => {
      const from = m.ends_on >= today() ? addDays(m.ends_on, 1) : today();
      const inv = plan.fee > 0 ? chargeMembership(cid, p, plan, req.body, req.user.id, 'تجديد عضوية') : null;
      const ends = addDays(addMonths(from, plan.months), -1);
      db.prepare('UPDATE memberships SET ends_on=?, renewals=renewals+1, invoice_id=COALESCE(?,invoice_id) WHERE id=?').run(ends, inv?.id || null, m.id);
      return { ends_on: ends, invoice: inv };
    })();
    audit(req, 'renew', 'membership', m.id);
    return out;
  }));
  app.post('/api/memberships/:id/cancel', auth, role('admin', 'reception'), wrap((req) => {
    const r = db.prepare("UPDATE memberships SET status='cancelled' WHERE id=? AND clinic_id=? AND status='active'").run(req.params.id, req.user.clinic_id);
    if (!r.changes) throw new HttpError(404, 'العضوية غير موجودة');
    audit(req, 'cancel', 'membership', +req.params.id);
    return { ok: true };
  }));

  /* ---------- 127 gift cards ---------- */
  const newCode = () => {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (;;) {
      const b = crypto.randomBytes(8);
      const c = 'GC-' + [...b].map((x) => A[x % A.length]).join('').replace(/(.{4})(.{4})/, '$1-$2');
      if (!db.prepare('SELECT 1 FROM gift_cards WHERE code=?').get(c)) return c;
    }
  };
  const giftStatus = (g, d) => (g.status === 'active' && g.expires_on && g.expires_on < d ? 'expired' : g.status);
  app.get('/api/gift-cards', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id, d = today();
    const list = db.prepare(`SELECT g.*, p.name redeemed_name, u.name sold_by_name FROM gift_cards g LEFT JOIN patients p ON p.id=g.redeemed_patient_id
      LEFT JOIN users u ON u.id=g.sold_by WHERE g.clinic_id=? ORDER BY g.id DESC LIMIT 200`).all(cid).map((g) => ({ ...g, status: giftStatus(g, d) }));
    const sum = (f) => round2(list.filter(f).reduce((s, g) => s + g.amount, 0));
    return { list, sold_month: sum((g) => g.sold_at.slice(0, 7) === d.slice(0, 7)), open: sum((g) => g.status === 'active'), redeemed: sum((g) => g.status === 'redeemed') };
  }));
  app.post('/api/gift-cards', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
    const b = req.body || {};
    const amount = money(b.amount);
    if (!(amount >= 10 && amount <= 50000)) throw new HttpError(400, 'قيمة الكرت غير صحيحة');
    const clean = (s, n) => String(s || '').trim().slice(0, n) || null;
    const code = newCode();
    const expires = isDate(b.expires_on) ? b.expires_on : addMonths(today(), 12);
    const info = db.prepare(`INSERT INTO gift_cards (clinic_id,code,amount,buyer_name,buyer_phone,recipient_name,recipient_phone,message,pay_method,sold_by,sold_at,expires_on,status)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'active')`).run(req.user.clinic_id, code, amount, clean(b.buyer_name, 80), clean(b.buyer_phone, 20), clean(b.recipient_name, 80),
      clean(b.recipient_phone, 20), clean(b.message, 300), PAY_METHODS.includes(b.pay_method) ? b.pay_method : 'نقدي', req.user.id, nowLocal(), expires);
    audit(req, 'create', 'gift_card', info.lastInsertRowid);
    return { id: info.lastInsertRowid, code };
  }));
  app.post('/api/gift-cards/redeem', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id, p = patientOf(cid, req.body.patient_id);
    const code = String(req.body.code || '').trim().toUpperCase().replace(/\s+/g, '');
    const g = db.prepare('SELECT * FROM gift_cards WHERE clinic_id=? AND code=?').get(cid, code.startsWith('GC-') ? code : 'GC-' + code.replace(/^GC/, '').replace(/^(.{4})-?(.{4})$/, '$1-$2'));
    if (!g) throw new HttpError(404, 'رقم الكرت غير صحيح');
    const st = giftStatus(g, today());
    if (st !== 'active') throw new HttpError(409, st === 'redeemed' ? 'الكرت مستخدم من قبل' : st === 'expired' ? 'الكرت منتهي' : 'الكرت ملغي');
    db.transaction(() => {
      db.prepare("UPDATE gift_cards SET status='redeemed', redeemed_patient_id=?, redeemed_at=? WHERE id=?").run(p.id, nowLocal(), g.id);
      walletAdd(cid, p.id, 'gift', g.amount, { gift_card_id: g.id, user_id: req.user.id, note: g.code });
    })();
    audit(req, 'redeem', 'gift_card', g.id);
    return { ok: true, amount: g.amount, balance: walletBalance(p.id) };
  }));
  app.post('/api/gift-cards/:id/cancel', auth, role('admin'), wrap((req) => {
    const r = db.prepare("UPDATE gift_cards SET status='cancelled' WHERE id=? AND clinic_id=? AND status='active'").run(req.params.id, req.user.clinic_id);
    if (!r.changes) throw new HttpError(409, 'لا يمكن إلغاء هذا الكرت');
    audit(req, 'cancel', 'gift_card', +req.params.id);
    return { ok: true };
  }));

  /* ---------- 124 payment plans ---------- */
  function installmentPlans(cid, { patient_id, invoice_id } = {}) {
    const where = patient_id ? 'ip.patient_id=?' : 'ip.invoice_id=?';
    const plans = db.prepare(`SELECT ip.*, i.invoice_no FROM installment_plans ip JOIN invoices i ON i.id=ip.invoice_id WHERE ip.clinic_id=? AND ${where} ORDER BY ip.id DESC`)
      .all(cid, patient_id || invoice_id);
    const rows = db.prepare('SELECT * FROM installments WHERE plan_id=? ORDER BY n');
    return plans.map((p) => ({ ...p, items: rows.all(p.id) }));
  }
  app.get('/api/installments', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id, d = today();
    const list = db.prepare(`SELECT it.*, ip.invoice_id, ip.count, i.invoice_no, p.id patient_id, p.name patient_name, p.phone, p.file_no
      FROM installments it JOIN installment_plans ip ON ip.id=it.plan_id JOIN invoices i ON i.id=ip.invoice_id JOIN patients p ON p.id=ip.patient_id
      WHERE ip.clinic_id=? AND ip.status='active' AND it.paid_amount < it.amount - 0.005 ORDER BY it.due_on`).all(cid);
    const overdue = list.filter((x) => x.due_on < d), week = list.filter((x) => x.due_on >= d && x.due_on <= addDays(d, 7));
    const left = (xs) => round2(xs.reduce((s, x) => s + x.amount - x.paid_amount, 0));
    const collected = db.prepare(`SELECT COALESCE(SUM(it.paid_amount),0) s FROM installments it JOIN installment_plans ip ON ip.id=it.plan_id
      WHERE ip.clinic_id=? AND substr(it.paid_at,1,7)=?`).get(cid, d.slice(0, 7)).s;
    return { list, overdue: left(overdue), overdue_n: overdue.length, week: left(week), open: left(list), collected_month: round2(collected),
      plans_active: db.prepare("SELECT COUNT(*) n FROM installment_plans WHERE clinic_id=? AND status='active'").get(cid).n };
  }));
  app.get('/api/invoices/:id/installments', auth, wrap((req) => installmentPlans(req.user.clinic_id, { invoice_id: Number(req.params.id) })));
  app.post('/api/invoices/:id/installments', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const inv = db.prepare('SELECT * FROM invoices WHERE id=? AND clinic_id=?').get(req.params.id, cid);
    if (!inv || inv.status === 'void' || inv.doc_type === 'credit') throw new HttpError(404, 'الفاتورة غير موجودة');
    if (db.prepare("SELECT 1 FROM installment_plans WHERE invoice_id=? AND status='active'").get(inv.id)) throw new HttpError(409, 'الفاتورة عليها خطة دفعات');
    const due = round2(inv.patient_share - inv.paid);
    const count = Math.round(Number(req.body.count));
    if (due < 1) throw new HttpError(400, 'لا يوجد مبلغ متبقي على الفاتورة');
    if (!(count >= 2 && count <= 24)) throw new HttpError(400, 'عدد الدفعات من 2 إلى 24');
    const first = isDate(req.body.first_due) ? req.body.first_due : addMonths(today(), 1);
    const every = ['month', '2weeks', 'week'].includes(req.body.every) ? req.body.every : 'month';
    const base = Math.floor((due / count) * 100) / 100;
    const out = db.transaction(() => {
      const info = db.prepare('INSERT INTO installment_plans (clinic_id,invoice_id,patient_id,amount,count,every,status,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(cid, inv.id, inv.patient_id, due, count, every, 'active', req.user.id, nowLocal());
      const ins = db.prepare('INSERT INTO installments (plan_id,n,due_on,amount) VALUES (?,?,?,?)');
      for (let n = 1; n <= count; n++) {
        const date = every === 'month' ? addMonths(first, n - 1) : addDays(first, (n - 1) * (every === 'week' ? 7 : 14));
        ins.run(info.lastInsertRowid, n, date, n === count ? round2(due - base * (count - 1)) : base);
      }
      return info.lastInsertRowid;
    })();
    audit(req, 'create', 'installment_plan', out);
    return { id: out };
  }));
  app.post('/api/installments/:id/pay', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const it = db.prepare(`SELECT it.*, ip.invoice_id, ip.clinic_id FROM installments it JOIN installment_plans ip ON ip.id=it.plan_id
      WHERE it.id=? AND ip.clinic_id=? AND ip.status='active'`).get(req.params.id, cid);
    if (!it) throw new HttpError(404, 'الدفعة غير موجودة');
    const left = round2(it.amount - it.paid_amount);
    if (left <= 0) throw new HttpError(409, 'الدفعة مدفوعة');
    const out = db.transaction(() => {
      const r = payInvoice(cid, it.invoice_id, left, req.body.pay_method, req.user.id);
      db.prepare('UPDATE installments SET paid_amount=amount, paid_at=?, pay_method=? WHERE id=?').run(nowLocal(), req.body.pay_method || null, it.id);
      if (!db.prepare('SELECT 1 FROM installments WHERE plan_id=? AND paid_amount < amount - 0.005').get(it.plan_id) || r.status === 'paid')
        db.prepare("UPDATE installment_plans SET status='done' WHERE id=?").run(it.plan_id);
      return r;
    })();
    audit(req, 'pay', 'installment', it.id);
    return { ok: true, ...out };
  }));
  app.post('/api/installment-plans/:id/cancel', auth, role('admin'), wrap((req) => {
    const r = db.prepare("UPDATE installment_plans SET status='cancelled' WHERE id=? AND clinic_id=? AND status='active'").run(req.params.id, req.user.clinic_id);
    if (!r.changes) throw new HttpError(404, 'الخطة غير موجودة');
    audit(req, 'cancel', 'installment_plan', +req.params.id);
    return { ok: true };
  }));

  /* ---------- 131 reviews and complaints ---------- */
  // The rating page already exists. Happy patients (4-5 stars) are offered the clinic's Google review link;
  // a low rating becomes a complaint the manager has to close.
  app.get('/api/reviews', auth, role('admin', 'reception'), wrap((req) => {
    const cid = req.user.clinic_id, d = today();
    const c = clinicOf(cid);
    const pending = db.prepare(`SELECT a.id, a.start_at, a.rate_token, a.review_sent_at, p.id patient_id, p.name patient_name, p.phone, u.name doctor_name
      FROM appointments a JOIN patients p ON p.id=a.patient_id JOIN users u ON u.id=a.doctor_id
      WHERE a.clinic_id=? AND a.status='done' AND a.rating IS NULL AND a.rate_token IS NOT NULL AND substr(a.start_at,1,10) >= ?
      ORDER BY a.review_sent_at IS NOT NULL, a.start_at DESC LIMIT 60`).all(cid, addDays(d, -7));
    const complaints = db.prepare(`SELECT a.id, a.start_at, a.rating, a.rating_comment, a.complaint_status, a.complaint_note, a.complaint_closed_at,
        p.id patient_id, p.name patient_name, p.phone, u.name doctor_name
      FROM appointments a JOIN patients p ON p.id=a.patient_id JOIN users u ON u.id=a.doctor_id
      WHERE a.clinic_id=? AND a.complaint_status IS NOT NULL ORDER BY a.complaint_status='closed', a.start_at DESC LIMIT 60`).all(cid);
    const month = db.prepare(`SELECT COUNT(*) n, ROUND(AVG(rating),1) avg, SUM(rating>=4) happy, SUM(google_clicked) google
      FROM appointments WHERE clinic_id=? AND rating IS NOT NULL AND substr(start_at,1,7)=?`).get(cid, d.slice(0, 7));
    const sent = db.prepare('SELECT COUNT(*) n FROM appointments WHERE clinic_id=? AND substr(review_sent_at,1,7)=?').get(cid, d.slice(0, 7)).n;
    return { google_review_url: c.google_review_url, pending, complaints, open: complaints.filter((x) => x.complaint_status === 'open').length, month: { ...month, sent } };
  }));
  app.post('/api/reviews/:id/sent', auth, role('admin', 'reception'), wrap((req) => {
    db.prepare('UPDATE appointments SET review_sent_at=? WHERE id=? AND clinic_id=?').run(nowLocal(), req.params.id, req.user.clinic_id);
    return { ok: true };
  }));
  app.post('/api/reviews/:id/close', auth, role('admin'), wrap((req) => {
    const note = String(req.body.note || '').trim().slice(0, 500);
    if (!note) throw new HttpError(400, 'اكتب ما تم مع المريض');
    const r = db.prepare("UPDATE appointments SET complaint_status='closed', complaint_note=?, complaint_closed_at=? WHERE id=? AND clinic_id=? AND complaint_status='open'")
      .run(note, nowLocal(), req.params.id, req.user.clinic_id);
    if (!r.changes) throw new HttpError(404, 'الشكوى غير موجودة');
    audit(req, 'close', 'complaint', +req.params.id);
    return { ok: true };
  }));
  app.put('/api/reviews/settings', auth, role('admin'), wrap((req) => {
    const url = String(req.body.google_review_url || '').trim();
    if (url && !/^https:\/\/[^\s"'<>]+$/.test(url)) throw new HttpError(400, 'الرابط يجب أن يبدأ بـ https://');
    db.prepare('UPDATE clinics SET google_review_url=? WHERE id=?').run(url || null, req.user.clinic_id);
    return { ok: true };
  }));
  // Hooked into the public rating page: low stars open a complaint, high stars get the Google link.
  function afterRating(token, stars) {
    const a = db.prepare('SELECT a.id, c.google_review_url FROM appointments a JOIN clinics c ON c.id=a.clinic_id WHERE a.rate_token=?').get(token);
    if (!a) return {};
    if (stars <= 3) { db.prepare("UPDATE appointments SET complaint_status='open' WHERE id=?").run(a.id); return { complaint: true }; }
    return { google: a.google_review_url || null };
  }
  app.post('/api/public/rate/:token/google', wrap((req) => {
    db.prepare('UPDATE appointments SET google_clicked=1 WHERE rate_token=? AND rating>=4').run(req.params.token);
    return { ok: true };
  }));

  /* ---------- 134 real cost and profit per procedure ---------- */
  function serviceCosts(cid) {
    const services = db.prepare('SELECT s.*, r.name resource_name, r.hourly_cost resource_cost FROM services s LEFT JOIN resources r ON r.id=s.resource_id WHERE s.clinic_id=? ORDER BY s.name').all(cid);
    const mats = db.prepare(`SELECT sm.*, si.name, si.unit, COALESCE(si.cost,0) cost FROM service_materials sm JOIN stock_items si ON si.id=sm.stock_item_id WHERE sm.service_id=?`);
    // A doctor's minute costs their monthly salary over 26 working days of 8 hours; doctors with no salary set use the clinic average.
    const docs = db.prepare("SELECT AVG(base_salary) s FROM users WHERE clinic_id=? AND role='doctor' AND active=1 AND base_salary>0").get(cid).s || 0;
    const perMin = docs / (26 * 8 * 60);
    return services.map((s) => {
      const materials = mats.all(s.id).map((m) => ({ ...m, line: round2(m.qty * m.cost) }));
      const matCost = round2(materials.reduce((t, m) => t + m.line, 0));
      const docCost = round2(s.duration_min * perMin);
      const devCost = round2((s.duration_min / 60) * (s.resource_cost || 0));
      const cost = round2(matCost + docCost + devCost + (s.extra_cost || 0));
      return { id: s.id, name: s.name, price: s.price, duration_min: s.duration_min, resource_name: s.resource_name, resource_cost: s.resource_cost || 0,
        extra_cost: s.extra_cost || 0, materials, mat_cost: matCost, doc_cost: docCost, dev_cost: devCost, cost, profit: round2(s.price - cost),
        margin: s.price ? Math.round(((s.price - cost) / s.price) * 100) : 0, active: s.active };
    });
  }
  app.get('/api/service-profit', auth, role('admin', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const from = isDate(req.query.from) ? req.query.from : today().slice(0, 8) + '01';
    const to = isDate(req.query.to) ? req.query.to : today();
    const sold = db.prepare(`SELECT it.service_id, SUM(it.qty) qty, SUM(it.line_total) revenue FROM invoice_items it JOIN invoices i ON i.id=it.invoice_id
      WHERE i.clinic_id=? AND i.status<>'void' AND i.doc_type='invoice' AND it.service_id IS NOT NULL AND substr(i.issued_at,1,10) BETWEEN ? AND ? GROUP BY it.service_id`).all(cid, from, to);
    const by = Object.fromEntries(sold.map((s) => [s.service_id, s]));
    const salary = db.prepare("SELECT AVG(base_salary) s FROM users WHERE clinic_id=? AND role='doctor' AND active=1 AND base_salary>0").get(cid).s || 0;
    const list = serviceCosts(cid).map((s) => {
      const x = by[s.id] || { qty: 0, revenue: 0 };
      return { ...s, qty: x.qty, revenue: round2(x.revenue), total_cost: round2(x.qty * s.cost), total_profit: round2(x.revenue - x.qty * s.cost) };
    });
    const sold_list = list.filter((s) => s.qty);
    const sum = (k) => round2(sold_list.reduce((t, s) => t + s[k], 0));
    return { from, to, list, doctor_salary: round2(salary), revenue: sum('revenue'), cost: sum('total_cost'), profit: sum('total_profit'),
      stock: db.prepare('SELECT id, name, unit, COALESCE(cost,0) cost FROM stock_items WHERE clinic_id=? ORDER BY name').all(cid),
      resources: db.prepare('SELECT id, name, kind, hourly_cost FROM resources WHERE clinic_id=? AND active=1 ORDER BY name').all(cid) };
  }));
  app.put('/api/services/:id/costs', auth, role('admin', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const s = db.prepare('SELECT id FROM services WHERE id=? AND clinic_id=?').get(req.params.id, cid);
    if (!s) throw new HttpError(404, 'الخدمة غير موجودة');
    const mats = Array.isArray(req.body.materials) ? req.body.materials : [];
    const item = db.prepare('SELECT id FROM stock_items WHERE id=? AND clinic_id=?');
    const extra = Number(req.body.extra_cost) || 0;
    if (extra < 0 || extra > 100000) throw new HttpError(400, 'تكلفة إضافية غير صحيحة');
    db.transaction(() => {
      db.prepare('DELETE FROM service_materials WHERE service_id=?').run(s.id);
      const ins = db.prepare('INSERT INTO service_materials (service_id,stock_item_id,qty) VALUES (?,?,?)');
      for (const m of mats) { const q = Number(m.qty); if (item.get(m.stock_item_id, cid) && q > 0 && q < 10000) ins.run(s.id, Number(m.stock_item_id), q); }
      db.prepare('UPDATE services SET extra_cost=? WHERE id=?').run(extra, s.id);
    })();
    audit(req, 'costs', 'service', s.id);
    return { ok: true };
  }));
  app.put('/api/resources/:id/cost', auth, role('admin', 'accountant'), wrap((req) => {
    const v = Number(req.body.hourly_cost);
    if (!(v >= 0 && v <= 10000)) throw new HttpError(400, 'القيمة غير صحيحة');
    updateRow('resources', req.params.id, req.user.clinic_id, { hourly_cost: v });
    return { ok: true };
  }));

  /* ---------- 136 attendance and payroll ---------- */
  const lateAfter = (c) => { const [h, m] = (c.open_time || '09:00').split(':').map(Number); const t = h * 60 + m + 15; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  app.get('/api/attendance/me', auth, wrap((req) => db.prepare('SELECT * FROM staff_attendance WHERE user_id=? AND day=?').get(req.user.id, today()) || null));
  app.post('/api/attendance/clock', auth, wrap((req) => {
    const d = today(), now = nowLocal().slice(11, 16);
    const row = db.prepare('SELECT * FROM staff_attendance WHERE user_id=? AND day=?').get(req.user.id, d);
    if (!row) {
      db.prepare('INSERT INTO staff_attendance (clinic_id,user_id,day,in_at) VALUES (?,?,?,?)').run(req.user.clinic_id, req.user.id, d, now);
      return { state: 'in', at: now };
    }
    if (row.out_at) throw new HttpError(409, 'سجلت الانصراف اليوم');
    db.prepare('UPDATE staff_attendance SET out_at=? WHERE id=?').run(now, row.id);
    return { state: 'out', at: now };
  }));
  const minutes = (a, b) => { if (!a || !b) return 0; const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number); return Math.max(0, h2 * 60 + m2 - h1 * 60 - m1); };
  app.get('/api/attendance', auth, role('admin', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id, month = isMonth(req.query.month) ? req.query.month : today().slice(0, 7);
    const c = clinicOf(cid), late = lateAfter(c);
    const users = db.prepare('SELECT id, name, role, specialty, photo FROM users WHERE clinic_id=? AND active=1 ORDER BY role, name').all(cid);
    const rows = db.prepare("SELECT * FROM staff_attendance WHERE clinic_id=? AND substr(day,1,7)=? ORDER BY day").all(cid, month);
    const d = today();
    const list = users.map((u) => {
      const mine = rows.filter((r) => r.user_id === u.id);
      const todayRow = mine.find((r) => r.day === d);
      return { ...u, days: mine.length, late: mine.filter((r) => r.in_at > late).length, hours: Math.round(mine.reduce((s, r) => s + minutes(r.in_at, r.out_at), 0) / 6) / 10,
        today: todayRow ? { in_at: todayRow.in_at, out_at: todayRow.out_at, late: todayRow.in_at > late } : null, rows: mine };
    });
    return { month, late_after: late, list, present_today: list.filter((u) => u.today).length };
  }));
  app.put('/api/attendance/:uid/:day', auth, role('admin'), wrap((req) => {
    const cid = req.user.clinic_id;
    const u = db.prepare('SELECT id FROM users WHERE id=? AND clinic_id=?').get(req.params.uid, cid);
    if (!u || !isDate(req.params.day)) throw new HttpError(404, 'غير موجود');
    const t = (v) => (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v) ? v : null);
    const inAt = t(req.body.in_at), outAt = t(req.body.out_at);
    if (!inAt) { db.prepare('DELETE FROM staff_attendance WHERE user_id=? AND day=?').run(u.id, req.params.day); return { ok: true }; }
    db.prepare(`INSERT INTO staff_attendance (clinic_id,user_id,day,in_at,out_at,note) VALUES (?,?,?,?,?,?)
      ON CONFLICT(user_id,day) DO UPDATE SET in_at=excluded.in_at, out_at=excluded.out_at, note=excluded.note`).run(cid, u.id, req.params.day, inAt, outAt, String(req.body.note || '').slice(0, 200) || null);
    audit(req, 'edit', 'attendance', u.id);
    return { ok: true };
  }));
  function payroll(cid, month) {
    const users = db.prepare('SELECT id, name, role, specialty, base_salary, commission_pct FROM users WHERE clinic_id=? AND active=1 ORDER BY role, name').all(cid);
    const rev = db.prepare(`SELECT COALESCE(SUM(i.total - i.vat),0) r FROM invoices i JOIN visits v ON v.id=i.visit_id
      WHERE i.clinic_id=? AND i.status<>'void' AND v.doctor_id=? AND substr(i.issued_at,1,7)=?`);
    const adj = db.prepare('SELECT * FROM payroll_adjust WHERE clinic_id=? AND user_id=? AND month=? ORDER BY id');
    const days = db.prepare('SELECT COUNT(*) n FROM staff_attendance WHERE user_id=? AND substr(day,1,7)=?');
    const list = users.map((u) => {
      const revenue = u.role === 'doctor' || u.commission_pct ? round2(rev.get(cid, u.id, month).r) : 0;
      const commission = round2(revenue * (u.commission_pct || 0) / 100);
      const adjustments = adj.all(cid, u.id, month);
      const extra = round2(adjustments.reduce((s, a) => s + a.amount, 0));
      return { ...u, base_salary: u.base_salary || 0, revenue, commission, adjustments, extra, days: days.get(u.id, month).n,
        net: round2((u.base_salary || 0) + commission + extra) };
    });
    const run = db.prepare('SELECT * FROM payroll_runs WHERE clinic_id=? AND month=?').get(cid, month) || null;
    return { month, list, total: round2(list.reduce((s, u) => s + u.net, 0)), run };
  }
  app.get('/api/payroll', auth, role('admin', 'accountant'), wrap((req) => payroll(req.user.clinic_id, isMonth(req.query.month) ? req.query.month : today().slice(0, 7))));
  app.put('/api/users/:id/salary', auth, role('admin'), wrap((req) => {
    const s = Number(req.body.base_salary), c = Number(req.body.commission_pct);
    if (!(s >= 0 && s <= 1000000) || !(c >= 0 && c <= 100)) throw new HttpError(400, 'قيم غير صحيحة');
    updateRow('users', req.params.id, req.user.clinic_id, { base_salary: s, commission_pct: c });
    audit(req, 'salary', 'user', +req.params.id);
    return { ok: true };
  }));
  app.post('/api/payroll/adjust', auth, role('admin', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id, b = req.body || {};
    const u = db.prepare('SELECT id FROM users WHERE id=? AND clinic_id=?').get(b.user_id, cid);
    const amount = money(b.amount), note = String(b.note || '').trim().slice(0, 120);
    if (!u || !isMonth(b.month) || !amount || !note) throw new HttpError(400, 'أكمل البيانات');
    if (db.prepare('SELECT 1 FROM payroll_runs WHERE clinic_id=? AND month=?').get(cid, b.month)) throw new HttpError(409, 'رواتب هذا الشهر اعتُمدت');
    db.prepare('INSERT INTO payroll_adjust (clinic_id,user_id,month,amount,note) VALUES (?,?,?,?,?)').run(cid, u.id, b.month, amount, note);
    return { ok: true };
  }));
  app.delete('/api/payroll/adjust/:id', auth, role('admin', 'accountant'), wrap((req) => {
    const a = db.prepare('SELECT * FROM payroll_adjust WHERE id=? AND clinic_id=?').get(req.params.id, req.user.clinic_id);
    if (!a) throw new HttpError(404, 'غير موجود');
    if (db.prepare('SELECT 1 FROM payroll_runs WHERE clinic_id=? AND month=?').get(a.clinic_id, a.month)) throw new HttpError(409, 'رواتب هذا الشهر اعتُمدت');
    db.prepare('DELETE FROM payroll_adjust WHERE id=?').run(a.id);
    return { ok: true };
  }));
  // Approving the month freezes it and books one salaries expense, so the profit report counts it.
  app.post('/api/payroll/:month/approve', auth, role('admin'), wrap((req) => {
    const cid = req.user.clinic_id, month = req.params.month;
    if (!isMonth(month)) throw new HttpError(400, 'الشهر غير صحيح');
    if (db.prepare('SELECT 1 FROM payroll_runs WHERE clinic_id=? AND month=?').get(cid, month)) throw new HttpError(409, 'تم اعتماد هذا الشهر');
    const p = payroll(cid, month);
    if (!(p.total > 0)) throw new HttpError(400, 'لا توجد رواتب لهذا الشهر');
    const out = db.transaction(() => {
      const exp = db.prepare('INSERT INTO expenses (clinic_id,category,amount,spent_on,description,pay_method,created_by) VALUES (?,?,?,?,?,?,?)')
        .run(cid, 'رواتب', p.total, today(), `رواتب ${month} · ${p.list.length}`, 'تحويل', req.user.id);
      db.prepare('INSERT INTO payroll_runs (clinic_id,month,total,expense_id,approved_by,approved_at,snapshot) VALUES (?,?,?,?,?,?,?)')
        .run(cid, month, p.total, exp.lastInsertRowid, req.user.id, nowLocal(), JSON.stringify(p.list.map(({ adjustments, ...u }) => u)));
      return exp.lastInsertRowid;
    })();
    audit(req, 'approve', 'payroll', out);
    return { ok: true, total: p.total };
  }));

  /* ---------- 141 no-show risk ---------- */
  function riskList(cid, days) {
    const d = today();
    const rows = db.prepare(`SELECT a.id, a.start_at, a.status, a.source, a.created_at, a.risk_called_at, a.ptoken, p.id patient_id, p.name patient_name, p.phone, p.file_no,
        u.name doctor_name, s.name service_name,
        (SELECT COUNT(*) FROM appointments x WHERE x.patient_id=a.patient_id AND x.id<>a.id AND x.status='done') past_done,
        (SELECT COUNT(*) FROM appointments x WHERE x.patient_id=a.patient_id AND x.id<>a.id AND x.status='no_show') past_noshow,
        (SELECT COUNT(*) FROM appointments x WHERE x.patient_id=a.patient_id AND x.id<>a.id AND x.status='cancelled') past_cancel,
        (SELECT x.status FROM appointments x WHERE x.patient_id=a.patient_id AND x.id<>a.id AND x.start_at<a.start_at AND x.status IN ('done','no_show') ORDER BY x.start_at DESC LIMIT 1) last_status
      FROM appointments a JOIN patients p ON p.id=a.patient_id JOIN users u ON u.id=a.doctor_id LEFT JOIN services s ON s.id=a.service_id
      WHERE a.clinic_id=? AND a.status IN ('booked','confirmed') AND substr(a.start_at,1,10) BETWEEN ? AND ? ORDER BY a.start_at`).all(cid, d, addDays(d, days));
    return rows.map((a) => ({ ...a, ...noShowScore(a, d) }));
  }
  app.get('/api/noshow-risk', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const days = Math.min(14, Math.max(0, Number(req.query.days ?? 3)));
    const list = riskList(cid, days).sort((a, b) => b.score - a.score);
    const hist = db.prepare(`SELECT COUNT(*) n, SUM(status='no_show') ns FROM appointments WHERE clinic_id=? AND status IN ('done','no_show') AND substr(start_at,1,10) >= ?`).get(cid, addDays(today(), -90));
    return { days, list, high: list.filter((a) => a.level === 'high').length, medium: list.filter((a) => a.level === 'medium').length,
      rate90: hist.n ? Math.round((hist.ns / hist.n) * 100) : 0 };
  }));
  app.post('/api/noshow-risk/:id/called', auth, wrap((req) => {
    const out = ['confirmed', 'no_answer', 'cancel'].includes(req.body.outcome) ? req.body.outcome : 'no_answer';
    const a = db.prepare("SELECT * FROM appointments WHERE id=? AND clinic_id=? AND status IN ('booked','confirmed')").get(req.params.id, req.user.clinic_id);
    if (!a) throw new HttpError(404, 'الموعد غير موجود');
    db.prepare(`UPDATE appointments SET risk_called_at=?, status=CASE WHEN ?='confirmed' THEN 'confirmed' WHEN ?='cancel' THEN 'cancelled' ELSE status END WHERE id=?`)
      .run(nowLocal(), out, out, a.id);
    audit(req, 'risk_call', 'appointment', a.id);
    return { ok: true };
  }));

  /* ---------- 121 patient portal ---------- */
  function portalInfo(p) { return { token: p.portal_token || null, url: p.portal_token ? `/p/${p.portal_token}` : null }; }
  app.post('/api/patients/:id/portal', auth, role('admin', 'reception', 'doctor'), wrap((req) => {
    const p = patientOf(req.user.clinic_id, req.params.id);
    if (!p.phone) throw new HttpError(400, 'أضف رقم جوال المريض أولاً، لأنه يُستخدم لفتح الرابط');
    const token = p.portal_token && !req.body.renew ? p.portal_token : crypto.randomBytes(16).toString('hex');
    db.prepare('UPDATE patients SET portal_token=? WHERE id=?').run(token, p.id);
    audit(req, req.body.renew ? 'renew' : 'create', 'portal', p.id);
    return { token, url: `/p/${token}` };
  }));
  // The link alone shows only the clinic's name. The data opens after the last 4 digits of the patient's phone,
  // with at most 5 wrong tries per link every 15 minutes.
  const tries = new Map();
  const portalPatient = (token) => {
    const p = typeof token === 'string' && /^[a-f0-9]{32}$/.test(token) ? db.prepare('SELECT * FROM patients WHERE portal_token=?').get(token) : null;
    if (!p) throw new HttpError(404, 'الرابط غير صحيح أو تم تغييره');
    return p;
  };
  app.get('/api/public/portal/:token', wrap((req) => {
    const p = portalPatient(req.params.token);
    const c = db.prepare('SELECT name, name_en, logo, phone, slug, doc_color FROM clinics WHERE id=?').get(p.clinic_id);
    return { clinic: c, first: p.name.split(' ')[0] };
  }));
  app.post('/api/public/portal/:token', wrap((req) => {
    const p = portalPatient(req.params.token);
    const key = p.id, now = Date.now();
    const t = (tries.get(key) || []).filter((x) => now - x < 15 * 60000);
    if (t.length >= 5) throw new HttpError(429, 'محاولات كثيرة، حاول بعد ربع ساعة');
    const digits = String(req.body.last4 || '').replace(/\D/g, '');
    if (digits.length !== 4 || !String(p.phone || '').replace(/\D/g, '').endsWith(digits)) { t.push(now); tries.set(key, t); throw new HttpError(403, 'الأرقام غير صحيحة'); }
    tries.delete(key);
    const cid = p.clinic_id, d = today();
    const c = db.prepare('SELECT name, name_en, logo, phone, slug, address, city, doc_color FROM clinics WHERE id=?').get(cid);
    const appts = db.prepare(`SELECT a.start_at, a.status, a.ptoken, u.name doctor_name, s.name service_name FROM appointments a JOIN users u ON u.id=a.doctor_id
      LEFT JOIN services s ON s.id=a.service_id WHERE a.patient_id=? AND substr(a.start_at,1,10)>=? AND a.status IN ('booked','confirmed','arrived') ORDER BY a.start_at LIMIT 10`).all(p.id, d);
    const past = db.prepare(`SELECT substr(v.created_at,1,10) day, v.diagnosis, u.name doctor_name FROM visits v JOIN users u ON u.id=v.doctor_id WHERE v.patient_id=? ORDER BY v.created_at DESC LIMIT 6`).all(p.id);
    const docs = db.prepare(`SELECT kind, doc_no, title, token, substr(created_at,1,10) day FROM documents WHERE patient_id=? AND status='active' ORDER BY id DESC LIMIT 20`).all(p.id);
    const invoices = db.prepare(`SELECT invoice_no, substr(issued_at,1,10) day, total, patient_share, paid, status FROM invoices WHERE patient_id=? AND doc_type='invoice' AND status<>'void' ORDER BY id DESC LIMIT 12`).all(p.id);
    const packages = db.prepare(`SELECT pp.name, pp.sessions sessions_total, (SELECT COUNT(*) FROM package_uses u WHERE u.package_id=pp.id) sessions_used, pp.expires_on
      FROM patient_packages pp WHERE pp.patient_id=? AND pp.status='active' AND pp.expires_on>=?`).all(p.id, d);
    const next = db.prepare(`SELECT it.due_on, it.amount - it.paid_amount AS amount_left FROM installments it JOIN installment_plans ip ON ip.id=it.plan_id
      WHERE ip.patient_id=? AND ip.status='active' AND it.paid_amount < it.amount - 0.005 ORDER BY it.due_on LIMIT 3`).all(p.id);
    const family = p.family_head_id == null ? db.prepare('SELECT name FROM patients WHERE family_head_id=?').all(p.id) : [];
    const L = loyaltyOf(cid, p.id);
    return { clinic: c, patient: { name: p.name, file_no: p.file_no }, appointments: appts, visits: past, documents: docs, invoices, packages,
      installments: next, family, wallet: walletBalance(p.id), points: L.on ? L.points : null, points_value: L.on ? L.points_value : null,
      membership: activeMembership(p.id), balance_due: round2(invoices.reduce((s, i) => s + i.patient_share - i.paid, 0)) };
  }));

  /* ---------- alerts and daily closing ---------- */
  function alerts(cid) {
    const d = today();
    const installmentsDue = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(it.amount-it.paid_amount),0) s FROM installments it JOIN installment_plans ip ON ip.id=it.plan_id
      WHERE ip.clinic_id=? AND ip.status='active' AND it.paid_amount < it.amount - 0.005 AND it.due_on<=?`).get(cid, d);
    const complaints = db.prepare("SELECT COUNT(*) n FROM appointments WHERE clinic_id=? AND complaint_status='open'").get(cid).n;
    const membershipsEnding = db.prepare("SELECT COUNT(*) n FROM memberships WHERE clinic_id=? AND status='active' AND ends_on BETWEEN ? AND ?").get(cid, d, addDays(d, 7)).n;
    const tomorrow = riskList(cid, 1).filter((a) => a.level === 'high' && !a.risk_called_at).length;
    return { installmentsDue: installmentsDue.n, installmentsDueAmount: round2(installmentsDue.s), complaints, membershipsEnding, riskHigh: tomorrow };
  }
  function closingExtra(cid, date) {
    const topups = db.prepare("SELECT COALESCE(pay_method,'نقدي') method, COUNT(*) n, SUM(amount) amount FROM wallet_moves WHERE clinic_id=? AND kind='topup' AND substr(created_at,1,10)=? GROUP BY method").all(cid, date);
    const gifts = db.prepare('SELECT pay_method method, COUNT(*) n, SUM(amount) amount FROM gift_cards WHERE clinic_id=? AND substr(sold_at,1,10)=? GROUP BY pay_method').all(cid, date);
    const cash = (xs) => xs.filter((x) => x.method === 'نقدي').reduce((s, x) => s + x.amount, 0);
    return { topups, gifts, cash: round2(cash(topups) + cash(gifts)) };
  }

  return { onPaid, onVoid, walletAdd, walletBalance, membershipDiscount, activeMembership, afterRating, alerts, closingExtra, WALLET_METHOD };
};
module.exports.noShowScore = noShowScore;
module.exports.addMonths = addMonths;
