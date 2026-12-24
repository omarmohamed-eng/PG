const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-reports-'));
process.env.FATOORA_AUTO = '0';
const { app } = require('../src/server');

async function ctx() {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (p, { token, body, method } = {}) => {
    const r = await fetch(base + '/api' + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data };
  };
  const n = Math.random().toString(36).slice(2, 8);
  const a = (await call('/signup', { body: { clinicName: 'R' + n, adminName: 'Admin', email: `${n}@r.sa`, password: 'password1' } })).data.token;
  const b = (await call('/signup', { body: { clinicName: 'S' + n, adminName: 'Admin', email: `${n}@s.sa`, password: 'password1' } })).data.token;
  return { srv, call, a, b };
}

test('owner reports add up the month, the VAT return and what patients owe, and stay inside the clinic', async () => {
  const { srv, call, a, b } = await ctx();
  try {
    const svc = (await call('/services', { token: a })).data.find((s) => s.code === 'CONS-GP');
    // A resident pays 15% VAT; a citizen is zero-rated.
    const expat = (await call('/patients', { token: a, body: { name: 'أحمد علي حسن', phone: '0551112223', national_id: '2123456789', id_type: 'iqama', nationality: 'مصري', gender: 'ذكر' } })).data;
    const citizen = (await call('/patients', { token: a, body: { name: 'نورة سعد العتيبي', phone: '0551112224', national_id: '1123456789', nationality: 'سعودي', gender: 'أنثى' } })).data;
    await call('/invoices', { token: a, body: { patient_id: expat.id, items: [{ service_id: svc.id, qty: 1, unit_price: 200 }], paid: 230, pay_method: 'مدى' } });
    await call('/invoices', { token: a, body: { patient_id: citizen.id, items: [{ service_id: svc.id, qty: 1, unit_price: 200 }], paid: 50, pay_method: 'نقدي' } });
    await call('/expenses', { token: a, body: { category: 'إيجار', amount: 1150, vat: 150 } });
    assert.strictEqual((await call('/expenses', { token: a, body: { category: 'أخرى', amount: 10, vat: 20 } })).status, 400);

    const pnl = (await call('/reports/pnl', { token: a })).data;
    assert.strictEqual(pnl.months.length, 12);
    assert.strictEqual(pnl.current.revenue, 400);
    assert.strictEqual(pnl.current.cost, 1000); // rent after the VAT the clinic claims back
    assert.strictEqual(pnl.current.net, -600);

    const vat = (await call('/reports/vat', { token: a })).data;
    assert.strictEqual(vat.box.standard.base, 200);
    assert.strictEqual(vat.box.standard.vat, 30);
    assert.strictEqual(vat.box.zero.base, 200);
    assert.strictEqual(vat.box.purchases.vat, 150);
    assert.strictEqual(vat.net, -120);
    assert.match(vat.period.key, /^\d{4}-Q[1-4]$/);
    assert.strictEqual((await call('/reports/vat?period=2026-13', { token: a })).status, 400);
    const month = (await call('/reports/vat?period=' + vat.period.from.slice(0, 7), { token: a })).data;
    assert.strictEqual(month.period.kind, 'month');

    const aging = (await call('/reports/aging', { token: a })).data;
    assert.strictEqual(aging.patientsTotal, 150);
    assert.strictEqual(aging.patients.b30, 150);
    assert.strictEqual(aging.debtors[0].name, 'نورة سعد العتيبي');

    for (const r of ['patients', 'appointments', 'stock']) assert.strictEqual((await call('/reports/' + r, { token: a })).status, 200);

    // Another clinic sees none of it.
    const other = (await call('/reports/pnl', { token: b })).data;
    assert.strictEqual(other.current.revenue, 0);
    assert.strictEqual((await call('/reports/aging', { token: b })).data.patientsTotal, 0);
  } finally { srv.close(); }
});

test('owner routine: setup steps, morning brief, and a closed month locks its expenses', async () => {
  const { srv, call, a, b } = await ctx();
  try {
    const s = (await call('/owner/setup', { token: a })).data;
    assert.strictEqual(s.total, 10);
    assert.ok(s.steps.find((x) => x.key === 'profile').missing.length > 0);
    assert.strictEqual((await call('/owner/setup/services', { token: a, body: { done: true } })).data.steps.find((x) => x.key === 'services').done, true);
    assert.strictEqual((await call('/owner/setup/profile', { token: a, body: { done: true } })).status, 400);

    const brief = (await call('/owner/brief', { token: a })).data;
    assert.strictEqual(typeof brief.appts, 'number');

    const months = (await call('/owner/months', { token: a })).data;
    const last = months.months[0].month;
    assert.strictEqual((await call(`/owner/months/${months.current}/close`, { token: a, body: { force: true } })).status, 409);
    assert.strictEqual((await call(`/owner/months/${last}/close`, { token: a, body: {} })).status, 409); // checklist not done
    assert.strictEqual((await call(`/owner/months/${last}/close`, { token: a, body: { force: true } })).status, 200);
    assert.strictEqual((await call('/expenses', { token: a, body: { category: 'أخرى', amount: 50, spent_on: last + '-15' } })).status, 409);
    assert.strictEqual((await call('/expenses', { token: b, body: { category: 'أخرى', amount: 50, spent_on: last + '-15' } })).status, 200); // other clinic unaffected
    assert.strictEqual((await call(`/owner/months/${last}/reopen`, { token: a, body: {} })).status, 400);
    assert.strictEqual((await call(`/owner/months/${last}/reopen`, { token: a, body: { reason: 'فاتورة كهرباء متأخرة' } })).status, 200);
    assert.strictEqual((await call('/expenses', { token: a, body: { category: 'أخرى', amount: 50, spent_on: last + '-15' } })).status, 200);
  } finally { srv.close(); }
});
