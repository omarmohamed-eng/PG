const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-'));
const { app, computeInvoice } = require('../src/server');
const { zatcaQr, decodeQr } = require('../src/zatca');

test('ZATCA QR round-trips the five TLV fields', () => {
  const qr = zatcaQr({ sellerName: 'عيادة النخبة', vatNumber: '310123456700003', timestamp: '2026-12-21T10:00:00+03:00', total: 230, vat: 30 });
  assert.deepStrictEqual(decodeQr(qr), { 1: 'عيادة النخبة', 2: '310123456700003', 3: '2026-12-21T10:00:00+03:00', 4: '230.00', 5: '30.00' });
});

test('invoice maths: VAT, zero-rating for citizens, insurance copay cap', () => {
  const clinic = { vat_rate: 15, zero_vat_citizens: 1 };
  const items = [{ qty: 1, unit_price: 200 }];
  const expat = computeInvoice(clinic, { nationality: 'مصري' }, null, items, 0);
  assert.strictEqual(expat.vat, 30); assert.strictEqual(expat.total, 230); assert.strictEqual(expat.patientShare, 230);
  const saudi = computeInvoice(clinic, { nationality: 'سعودي' }, null, items, 0);
  assert.strictEqual(saudi.vat, 0); assert.strictEqual(saudi.total, 200);
  const insured = computeInvoice(clinic, { nationality: 'مصري' }, { coverage_pct: 80, max_copay: 30 }, items, 0);
  assert.strictEqual(insured.patientShare, 30); assert.strictEqual(insured.insuranceShare, 200);
  const disc = computeInvoice(clinic, { nationality: 'مصري' }, { coverage_pct: 80, max_copay: null }, items, 100);
  assert.strictEqual(disc.total, 115); assert.strictEqual(disc.patientShare, 23); assert.strictEqual(disc.insuranceShare, 92);
});

test('end to end: signup, booking clash, visit, invoice, tenant isolation', async () => {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = async (p, { token, body, method } = {}) => {
    const r = await fetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json() };
  };
  try {
    const a = (await call('/signup', { body: { clinicName: 'A', adminName: 'Admin A', email: 'a@a.sa', password: 'password1' } })).data.token;
    const b = (await call('/signup', { body: { clinicName: 'B', adminName: 'Admin B', email: 'b@b.sa', password: 'password1' } })).data.token;
    assert.ok(a && b);
    assert.strictEqual((await call('/patients')).status, 401);
    const doc = (await call('/users', { token: a, body: { name: 'Dr', email: 'd@a.sa', password: 'password1', role: 'doctor' } })).data.id;
    assert.strictEqual((await call('/patients', { token: a, body: { name: 'X', national_id: '123' } })).status, 400);
    const pt = (await call('/patients', { token: a, body: { name: 'مريض', nationality: 'مصري', phone: '0500000001', national_id: '2123456789' } })).data;
    assert.strictEqual(pt.file_no, 1001);
    const svc = (await call('/services', { token: a })).data.find((s) => s.code === 'CONS-GP');
    const appt = await call('/appointments', { token: a, body: { patient_id: pt.id, doctor_id: doc, service_id: svc.id, start_at: '2030-01-01 10:00' } });
    assert.strictEqual(appt.status, 200);
    const clash = await call('/appointments', { token: a, body: { patient_id: pt.id, doctor_id: doc, service_id: svc.id, start_at: '2030-01-01 10:10' } });
    assert.strictEqual(clash.status, 409);
    const after = await call('/appointments', { token: a, body: { patient_id: pt.id, doctor_id: doc, service_id: svc.id, start_at: '2030-01-01 10:20' } });
    assert.strictEqual(after.status, 200);
    const visit = (await call('/visits', { token: a, body: { appointment_id: appt.data.id } })).data.id;
    await call('/visits/' + visit, { token: a, method: 'PUT', body: { diagnosis: 'D', prescriptions: [{ drug: 'P' }, { drug: '' }], finish: true } });
    const v = (await call('/visits/' + visit, { token: a })).data;
    assert.strictEqual(v.prescriptions.length, 1);
    const inv = (await call('/invoices', { token: a, body: { patient_id: pt.id, visit_id: visit, items: [{ service_id: svc.id, qty: 1 }], paid: 230 } })).data;
    assert.strictEqual(inv.invoice_no.slice(-5), '00001');
    const full = (await call('/invoices/' + inv.id, { token: a })).data;
    assert.strictEqual(full.total, 230); assert.strictEqual(full.status, 'paid'); assert.ok(full.qr_image.startsWith('data:image/png'));
    assert.strictEqual((await call('/invoices', { token: a, body: { patient_id: pt.id, visit_id: visit, items: [{ service_id: svc.id }] } })).status, 409);
    // clinic B cannot see clinic A's data
    assert.strictEqual((await call('/patients/' + pt.id, { token: b })).status, 404);
    assert.strictEqual((await call('/invoices/' + inv.id, { token: b })).status, 404);
    assert.strictEqual((await call('/visits/' + visit, { token: b })).status, 404);
    assert.strictEqual((await call('/patients', { token: b })).data.length, 0);
    assert.strictEqual((await call('/appointments', { token: b, body: { patient_id: pt.id, doctor_id: doc, start_at: '2030-01-02 10:00' } })).status, 400);
    // public booking
    const slug = (await call('/me', { token: a })).data.clinic.slug;
    const slots = (await call(`/public/${slug}/slots?doctor_id=${doc}&date=2030-01-01`)).data;
    assert.ok(!slots.includes('10:00') && !slots.includes('10:20') && slots.includes('10:40'));
    assert.strictEqual((await call(`/public/${slug}/book`, { body: { name: 'N', phone: '0500000002', doctor_id: doc, date: '2030-01-01', time: '10:00' } })).status, 409);
    assert.strictEqual((await call(`/public/${slug}/book`, { body: { name: 'N', phone: '0500000002', doctor_id: doc, date: '2030-01-01', time: '10:40' } })).status, 200);
  } finally { srv.close(); }
});

test('attachments, stock, templates and ratings stay inside their clinic', async () => {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = async (p, { token, body, method } = {}) => {
    const r = await fetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.arrayBuffer() };
  };
  try {
    const a = (await call('/signup', { body: { clinicName: 'C', adminName: 'A', email: 'c@c.sa', password: 'password1' } })).data.token;
    const b = (await call('/signup', { body: { clinicName: 'D', adminName: 'B', email: 'd@d.sa', password: 'password1' } })).data.token;
    const pt = (await call('/patients', { token: a, body: { name: 'P' } })).data.id;
    const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
    assert.strictEqual((await call(`/patients/${pt}/attachments`, { token: a, body: { name: 'x.exe', mime: 'application/x-msdownload', data: png } })).status, 400);
    assert.strictEqual((await call(`/patients/${pt}/attachments`, { token: b, body: { name: 'x.png', mime: 'image/png', data: png } })).status, 404);
    const att = (await call(`/patients/${pt}/attachments`, { token: a, body: { name: 'x.png', mime: 'image/png', data: png } })).data.id;
    assert.strictEqual((await call('/attachments/' + att, { token: a })).data.byteLength, 8);
    assert.strictEqual((await call('/attachments/' + att, { token: b })).status, 404);
    assert.strictEqual((await call('/attachments/' + att)).status, 401);
    const big = (await call(`/patients/${pt}/attachments`, { token: a, body: { name: 'big.png', mime: 'image/png', data: Buffer.alloc(3 * 1024 * 1024, 1).toString('base64') } }));
    assert.strictEqual(big.status, 200);
    const item = (await call('/stock', { token: a, body: { name: 'قفازات', qty: 5, min_qty: 10 } })).data.id;
    assert.strictEqual((await call(`/stock/${item}/move`, { token: a, body: { delta: -9 } })).status, 400);
    assert.strictEqual((await call(`/stock/${item}/move`, { token: b, body: { delta: 1 } })).status, 404);
    assert.strictEqual((await call(`/stock/${item}/move`, { token: a, body: { delta: -2 } })).data.qty, 3);
    assert.strictEqual((await call('/alerts', { token: a })).data.lowStock.length, 1);
    assert.strictEqual((await call('/alerts', { token: b })).data.lowStock.length, 0);
    await call('/rx-templates', { token: a, body: { name: 'برد', items: [{ drug: 'باراسيتامول' }] } });
    assert.strictEqual((await call('/rx-templates', { token: a })).data[0].items[0].drug, 'باراسيتامول');
    assert.strictEqual((await call('/rx-templates', { token: b })).data.length, 0);
    assert.strictEqual((await call('/audit', { token: b })).data.every((l) => l.entity !== 'attachment'), true);
    // rating
    const doc = (await call('/users', { token: a, body: { name: 'Dr', email: 'dr@c.sa', password: 'password1', role: 'doctor', commission_pct: 30 } })).data.id;
    const ap = (await call('/appointments', { token: a, body: { patient_id: pt, doctor_id: doc, start_at: '2031-01-01 10:00' } })).data.id;
    const v = (await call('/visits', { token: a, body: { appointment_id: ap } })).data.id;
    await call('/visits/' + v, { token: a, method: 'PUT', body: { finish: true } });
    const tok = (await call('/appointments?date=2031-01-01', { token: a })).data[0].rate_token;
    assert.ok(tok && tok.length === 24);
    assert.strictEqual((await call('/public/rate/nope')).status, 404);
    assert.strictEqual((await call('/public/rate/' + tok, { body: { stars: 9 } })).status, 400);
    assert.strictEqual((await call('/public/rate/' + tok, { body: { stars: 5, comment: 'ممتاز' } })).status, 200);
    assert.strictEqual((await call('/public/rate/' + tok, { body: { stars: 1 } })).status, 409);
    const rep = (await call('/reports?from=2031-01-01&to=2031-01-01', { token: a })).data;
    assert.strictEqual(rep.ratings.avg, 5);
  } finally { srv.close(); }
});
