const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-plus-'));
const { app } = require('../src/server');
const { noShowScore, addMonths } = require('../src/plus');

async function ctx() {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (p, { token, body, method } = {}) => {
    const r = await fetch(base + (p.startsWith('/p/') ? '' : '/api') + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data };
  };
  const n = Math.random().toString(36).slice(2, 8);
  const a = (await call('/signup', { body: { clinicName: 'P' + n, adminName: 'Admin', email: `${n}@p.sa`, password: 'password1' } })).data.token;
  const b = (await call('/signup', { body: { clinicName: 'Q' + n, adminName: 'Admin', email: `${n}@q.sa`, password: 'password1' } })).data.token;
  const pt = (await call('/patients', { token: a, body: { name: 'منى سالم القحطاني', phone: '0559876543', national_id: '2123456789', id_type: 'iqama', nationality: 'مصري', gender: 'أنثى' } })).data;
  const svc = (await call('/services', { token: a })).data.find((s) => s.code === 'CONS-GP');
  return { srv, call, a, b, pt, svc };
}

test('month arithmetic keeps the day or clamps to month end', () => {
  assert.strictEqual(addMonths('2027-01-31', 1), '2027-02-28');
  assert.strictEqual(addMonths('2026-12-15', 2), '2027-02-15');
});

test('no-show score ranks a patient who often misses above a confirmed regular', () => {
  const base = { start_at: '2027-01-10 11:00', created_at: '2027-01-09 10:00:00', source: 'reception', status: 'booked', past_done: 6, past_noshow: 0, past_cancel: 0, last_status: 'done' };
  const regular = noShowScore({ ...base, status: 'confirmed' }, '2027-01-09');
  const risky = noShowScore({ ...base, past_done: 2, past_noshow: 2, last_status: 'no_show', created_at: '2026-12-20 10:00:00', source: 'online' }, '2027-01-09');
  assert.strictEqual(regular.level, 'low');
  assert.strictEqual(risky.level, 'high');
  assert.ok(risky.why.some(([k]) => k === 'last_missed'));
});

test('wallet top-up pays an invoice, earns no points for wallet money, and comes back on void', async () => {
  const { srv, call, a, b, pt, svc } = await ctx();
  try {
    assert.strictEqual((await call(`/wallet/${pt.id}/topup`, { token: a, body: { amount: 300, pay_method: 'نقدي' } })).data.balance, 300);
    assert.strictEqual((await call(`/wallet/${pt.id}`, { token: b })).status, 404);
    const cash = (await call('/invoices', { token: a, body: { patient_id: pt.id, items: [{ service_id: svc.id }], paid: 1e9, pay_method: 'مدى' } })).data;
    let w = (await call(`/wallet/${pt.id}`, { token: a })).data;
    assert.ok(w.loyalty.points >= 20, 'paid card invoice earns points');
    const before = w.loyalty.points;
    const big = (await call('/invoices', { token: a, body: { patient_id: pt.id, items: [{ service_id: svc.id, unit_price: 1000 }], paid: 0 } })).data;
    assert.strictEqual((await call(`/invoices/${big.id}/pay`, { token: a, body: { amount: 1000, pay_method: 'محفظة' } })).status, 400, 'wallet too small');
    const inv = (await call('/invoices', { token: a, body: { patient_id: pt.id, items: [{ service_id: svc.id, unit_price: 100 }], paid: 0 } })).data;
    const share = (await call(`/invoices/${inv.id}`, { token: a })).data.patient_share;
    assert.strictEqual((await call(`/invoices/${inv.id}/pay`, { token: a, body: { amount: share, pay_method: 'محفظة' } })).status, 200);
    w = (await call(`/wallet/${pt.id}`, { token: a })).data;
    assert.strictEqual(w.balance, Math.round((300 - share) * 100) / 100);
    assert.strictEqual(w.loyalty.points, before, 'wallet money earns no points');
    await call(`/invoices/${inv.id}/void`, { token: a, body: { reason: 'خطأ' } });
    await call(`/invoices/${cash.id}/void`, { token: a, body: { reason: 'خطأ' } });
    w = (await call(`/wallet/${pt.id}`, { token: a })).data;
    assert.strictEqual(w.balance, 300, 'wallet payment refunded on void');
    assert.strictEqual(w.loyalty.points, 0, 'points of the voided invoice taken back');
  } finally { srv.close(); }
});

test('membership gives its discount on the next invoice; gift card goes to the wallet once', async () => {
  const { srv, call, a, b, pt, svc } = await ctx();
  try {
    const plan = (await call('/membership-plans', { token: a, body: { name: 'عضوية', fee: 100, months: 1, discount_pct: 20 } })).data;
    const m = (await call('/memberships', { token: a, body: { patient_id: pt.id, plan_id: plan.id, paid: true, pay_method: 'نقدي' } })).data;
    assert.ok(m.invoice && m.invoice.invoice_no);
    assert.strictEqual((await call('/memberships', { token: a, body: { patient_id: pt.id, plan_id: plan.id } })).status, 409);
    const inv = (await call('/invoices', { token: a, body: { patient_id: pt.id, items: [{ service_id: svc.id, unit_price: 200 }], use_membership: true, paid: 0 } })).data;
    assert.strictEqual((await call(`/invoices/${inv.id}`, { token: a })).data.discount, 40);
    const renew = (await call(`/memberships/${m.id}/renew`, { token: a, body: { paid: true, pay_method: 'نقدي' } })).data;
    assert.ok(renew.ends_on > new Date().toISOString().slice(0, 10));
    const g = (await call('/gift-cards', { token: a, body: { amount: 250, pay_method: 'نقدي', recipient_name: 'سلمى' } })).data;
    assert.match(g.code, /^GC-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.strictEqual((await call('/gift-cards/redeem', { token: b, body: { patient_id: pt.id, code: g.code } })).status, 404);
    assert.strictEqual((await call('/gift-cards/redeem', { token: a, body: { patient_id: pt.id, code: g.code.toLowerCase() } })).data.amount, 250);
    assert.strictEqual((await call('/gift-cards/redeem', { token: a, body: { patient_id: pt.id, code: g.code } })).status, 409);
    assert.strictEqual((await call(`/wallet/${pt.id}`, { token: a })).data.balance, 250);
  } finally { srv.close(); }
});

test('payment plan splits the balance and each payment settles the invoice', async () => {
  const { srv, call, a, pt, svc } = await ctx();
  try {
    const inv = (await call('/invoices', { token: a, body: { patient_id: pt.id, items: [{ service_id: svc.id, unit_price: 1000 }], paid: 0 } })).data;
    const share = (await call(`/invoices/${inv.id}`, { token: a })).data.patient_share;
    assert.strictEqual((await call(`/invoices/${inv.id}/installments`, { token: a, body: { count: 1 } })).status, 400);
    assert.strictEqual((await call(`/invoices/${inv.id}/installments`, { token: a, body: { count: 3, every: 'month' } })).status, 200);
    const [plan] = (await call(`/invoices/${inv.id}/installments`, { token: a })).data;
    assert.strictEqual(plan.items.length, 3);
    assert.strictEqual(Math.round(plan.items.reduce((s, x) => s + x.amount, 0) * 100) / 100, share);
    for (const x of plan.items) assert.strictEqual((await call(`/installments/${x.id}/pay`, { token: a, body: { pay_method: 'نقدي' } })).status, 200);
    const after = (await call(`/invoices/${inv.id}`, { token: a })).data;
    assert.strictEqual(after.status, 'paid');
    assert.strictEqual((await call(`/invoices/${inv.id}/installments`, { token: a })).data[0].status, 'done');
  } finally { srv.close(); }
});

test('payroll adds commission and adjustments, and approving books one expense', async () => {
  const { srv, call, a } = await ctx();
  try {
    const users = (await call('/users', { token: a })).data;
    const admin = users[0];
    await call(`/users/${admin.id}/salary`, { token: a, method: 'PUT', body: { base_salary: 10000, commission_pct: 0 } });
    const month = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 7);
    await call('/payroll/adjust', { token: a, body: { user_id: admin.id, month, amount: 500, note: 'مكافأة' } });
    let p = (await call('/payroll?month=' + month, { token: a })).data;
    assert.strictEqual(p.list.find((u) => u.id === admin.id).net, 10500);
    assert.strictEqual((await call(`/payroll/${month}/approve`, { token: a, body: {} })).status, 200);
    assert.strictEqual((await call(`/payroll/${month}/approve`, { token: a, body: {} })).status, 409);
    assert.strictEqual((await call('/payroll/adjust', { token: a, body: { user_id: admin.id, month, amount: 1, note: 'x' } })).status, 409);
    const clock = (await call('/attendance/clock', { token: a, body: {} })).data;
    assert.strictEqual(clock.state, 'in');
    assert.strictEqual((await call('/attendance/clock', { token: a, body: {} })).data.state, 'out');
    assert.strictEqual((await call('/attendance/clock', { token: a, body: {} })).status, 409);
  } finally { srv.close(); }
});

test('patient portal opens only with the last 4 phone digits', async () => {
  const { srv, call, a, b, pt } = await ctx();
  try {
    assert.strictEqual((await call(`/patients/${pt.id}/portal`, { token: b, body: {} })).status, 404);
    const { token } = (await call(`/patients/${pt.id}/portal`, { token: a, body: {} })).data;
    const head = (await call('/public/portal/' + token)).data;
    assert.strictEqual(head.first, 'منى');
    assert.ok(!('appointments' in head));
    assert.strictEqual((await call('/public/portal/' + token, { body: { last4: '1111' } })).status, 403);
    const ok = (await call('/public/portal/' + token, { body: { last4: '6543' } })).data;
    assert.strictEqual(ok.patient.name, pt.name || 'منى سالم القحطاني');
    assert.ok(Array.isArray(ok.documents) && 'wallet' in ok);
    for (let i = 0; i < 5; i++) await call('/public/portal/' + token, { body: { last4: '0000' } });
    assert.strictEqual((await call('/public/portal/' + token, { body: { last4: '6543' } })).status, 429);
    const page = await call('/p/' + token);
    assert.strictEqual(page.status, 200);
  } finally { srv.close(); }
});
