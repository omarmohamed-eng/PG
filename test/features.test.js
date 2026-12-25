const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-feat-'));
const { app } = require('../src/server');
const db = require('../src/db');
const { signature } = require('../src/demo-signature');

const riyadhDay = (d = 0) => new Date(Date.now() + 3 * 3600e3 + d * 864e5).toISOString().slice(0, 10);
const riyadhNow = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');

async function ctx() {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = async (p, { token, body, method } = {}) => {
    const r = await fetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json() };
  };
  const n = Math.random().toString(36).slice(2, 8);
  const a = (await call('/signup', { body: { clinicName: 'F' + n, adminName: 'Admin', email: `${n}@f.sa`, password: 'password1' } })).data.token;
  const b = (await call('/signup', { body: { clinicName: 'G' + n, adminName: 'Admin', email: `${n}@g.sa`, password: 'password1' } })).data.token;
  const doc = (await call('/users', { token: a, body: { name: 'Dr', email: `${n}d@f.sa`, password: 'password1', role: 'doctor' } })).data.id;
  const phone = '05' + String(Date.now()).slice(-8);
  const pt = { ...(await call('/patients', { token: a, body: { name: 'مريض تجربة', nationality: 'مصري', phone } })).data, phone };
  const svc = (await call('/services', { token: a })).data.find((s) => s.code === 'CONS-GP');
  return { srv, call, a, b, doc, pt, svc };
}

test('rooms and devices cannot be double booked; recurring series skips clashes', async () => {
  const { srv, call, a, b, doc, pt, svc } = await ctx();
  try {
    const laser = (await call('/resources', { token: a, body: { name: 'ليزر', kind: 'device' } })).data.id;
    const doc2 = (await call('/users', { token: a, body: { name: 'Dr2', email: `x${Date.now()}@f.sa`, password: 'password1', role: 'doctor' } })).data.id;
    const day = riyadhDay(30);
    assert.strictEqual((await call('/appointments', { token: a, body: { patient_id: pt.id, doctor_id: doc, service_id: svc.id, start_at: `${day} 10:00`, resource_id: laser } })).status, 200);
    const clash = await call('/appointments', { token: a, body: { patient_id: pt.id, doctor_id: doc2, service_id: svc.id, start_at: `${day} 10:10`, resource_id: laser } });
    assert.strictEqual(clash.status, 409);
    assert.match(clash.data.error, /ليزر/);
    assert.strictEqual((await call('/appointments', { token: b, body: { patient_id: pt.id, doctor_id: doc, start_at: `${day} 12:00` } })).status, 400);
    // series: weekly x4; the second week is taken by doctor's other appointment
    await call('/appointments', { token: a, body: { patient_id: pt.id, doctor_id: doc2, service_id: svc.id, start_at: `${riyadhDay(47)} 09:00` } });
    const series = (await call('/appointments', { token: a, body: { patient_id: pt.id, doctor_id: doc2, service_id: svc.id, start_at: `${riyadhDay(40)} 09:00`, repeat: { every_weeks: 1, count: 4 } } })).data;
    assert.strictEqual(series.created.length, 3);
    assert.strictEqual(series.skipped.length, 1);
    const cancelled = (await call(`/appointments/${series.created[1].id}/cancel-series`, { token: a, body: {} })).data;
    assert.strictEqual(cancelled.cancelled, 2);
  } finally { srv.close(); }
});

test('cancelling an appointment finds waitlist matches, and booking from the waitlist works', async () => {
  const { srv, call, a, doc, pt, svc } = await ctx();
  try {
    const other = (await call('/patients', { token: a, body: { name: 'منتظر', phone: '0555555555' } })).data;
    const day = riyadhDay(5);
    await call('/waitlist', { token: a, body: { patient_id: other.id, doctor_id: doc, from_date: riyadhDay(), to_date: riyadhDay(10), part_of_day: 'morning' } });
    await call('/waitlist', { token: a, body: { patient_id: other.id, part_of_day: 'evening' } });
    const appt = (await call('/appointments', { token: a, body: { patient_id: pt.id, doctor_id: doc, service_id: svc.id, start_at: `${day} 10:00` } })).data.id;
    const res = (await call('/appointments/' + appt, { token: a, method: 'PATCH', body: { status: 'cancelled' } })).data;
    assert.strictEqual(res.waitlistMatches, 1);
    const m = (await call(`/appointments/${appt}/waitlist`, { token: a })).data;
    assert.strictEqual(m.matches.length, 1);
    const booked = await call(`/waitlist/${m.matches[0].id}/book`, { token: a, body: m.slot });
    assert.strictEqual(booked.status, 200);
    assert.strictEqual((await call('/waitlist', { token: a })).data.length, 1);
  } finally { srv.close(); }
});

test('QR check-in, questionnaire, and the waiting-room screen', async () => {
  const { srv, call, a, doc, pt, svc } = await ctx();
  try {
    const appt = (await call('/appointments', { token: a, body: { patient_id: pt.id, doctor_id: doc, service_id: svc.id, start_at: riyadhNow() } })).data.id;
    const { token } = (await call(`/appointments/${appt}/links`, { token: a })).data;
    const view = (await call('/public/appt/' + token)).data;
    assert.strictEqual(view.patient, 'مريض');
    assert.strictEqual(view.can_checkin, true);
    assert.strictEqual((await call(`/public/appt/${token}/intake`, { body: { allergies: 'البنسلين' } })).status, 400);
    assert.strictEqual((await call(`/public/appt/${token}/intake`, { body: { allergies: 'البنسلين', complaint: 'صداع', confirm: true } })).status, 200);
    await call(`/appointments/${appt}/intake/apply`, { token: a, body: {} });
    assert.strictEqual(db.prepare('SELECT allergies FROM patients WHERE id=?').get(pt.id).allergies, 'البنسلين');
    const slug = db.prepare('SELECT c.slug FROM clinics c JOIN patients p ON p.clinic_id=c.id WHERE p.id=?').get(pt.id).slug;
    assert.strictEqual((await call('/public/checkin/' + slug, { body: { phone: '0500000000' } })).status, 404);
    const ci = (await call('/public/checkin/' + slug, { body: { phone: pt.phone } })).data;
    assert.strictEqual(ci.queue_no, 1);
    assert.strictEqual(ci.status, 'arrived');
    const tv = (await call('/tv', { token: a })).data.token;
    let screen = (await call('/public/tv/' + tv)).data;
    assert.deepStrictEqual(screen.waiting, [1]);
    assert.ok(!JSON.stringify(screen).includes('مريض'));
    await call(`/appointments/${appt}/call`, { token: a, body: {} });
    screen = (await call('/public/tv/' + tv)).data;
    assert.strictEqual(screen.called[0].queue_no, 1);
    assert.strictEqual((await call('/public/tv/wrong')).status, 404);
  } finally { srv.close(); }
});

test('packages: selling issues an invoice, sessions are counted down and cannot go below zero', async () => {
  const { srv, call, a, b, doc, pt, svc } = await ctx();
  try {
    const type = (await call('/package-types', { token: a, body: { name: 'باقة 2', service_id: svc.id, sessions: 2, price: 300 } })).data.id;
    const sold = (await call(`/patients/${pt.id}/packages`, { token: a, body: { type_id: type, paid: 345, pay_method: 'مدى' } })).data;
    assert.ok(sold.invoice_no);
    assert.strictEqual(db.prepare('SELECT total FROM invoices WHERE id=?').get(sold.invoice_id).total, 345);
    const appt = (await call('/appointments', { token: a, body: { patient_id: pt.id, doctor_id: doc, service_id: svc.id, start_at: `${riyadhDay(3)} 09:00` } })).data.id;
    assert.strictEqual((await call(`/appointments/${appt}/packages`, { token: a })).data.length, 1);
    assert.strictEqual((await call(`/packages/${sold.id}/use`, { token: a, body: { appointment_id: appt } })).data.remaining, 1);
    assert.strictEqual((await call(`/packages/${sold.id}/use`, { token: a, body: { appointment_id: appt } })).status, 409);
    assert.strictEqual((await call(`/packages/${sold.id}/use`, { token: b, body: {} })).status, 404);
    assert.strictEqual((await call(`/packages/${sold.id}/use`, { token: a, body: {} })).data.remaining, 0);
    assert.strictEqual((await call(`/packages/${sold.id}/use`, { token: a, body: {} })).status, 409);
    const list = (await call(`/patients/${pt.id}/packages`, { token: a })).data;
    assert.strictEqual(list[0].status, 'finished');
  } finally { srv.close(); }
});

test('treatment plan: patient signs online, a price change needs a new signature, a phase is invoiced', async () => {
  const { srv, call, a, b, pt } = await ctx();
  try {
    const items = [{ phase: 1, description: 'علاج عصب', tooth: '26', price: 1000 }, { phase: 2, description: 'تاج', tooth: '26', price: 1500 }];
    assert.strictEqual((await call('/plans', { token: a, body: { patient_id: pt.id, items: [{ description: 'x', tooth: '99' }] } })).status, 400);
    const id = (await call('/plans', { token: a, body: { patient_id: pt.id, title: 'خطة', items, discount: 250 } })).data.id;
    assert.strictEqual((await call('/plans/' + id, { token: b })).status, 404);
    assert.strictEqual((await call(`/plans/${id}/invoice`, { token: a, body: { item_ids: [1] } })).status, 409);
    const { token } = (await call(`/plans/${id}/send`, { token: a, body: {} })).data;
    const pub = (await call('/public/plan/' + token)).data;
    assert.strictEqual(pub.total, 2250);
    assert.strictEqual((await call(`/public/plan/${token}/sign`, { body: { name: 'مريض تجربة', signature: 'data:image/png;base64,<x>' } })).status, 400);
    assert.strictEqual((await call(`/public/plan/${token}/sign`, { body: { name: 'مريض تجربة', signature: signature(1) } })).data.status, 'accepted');
    const plan = (await call('/plans/' + id, { token: a })).data;
    assert.strictEqual(plan.status, 'accepted');
    const inv = (await call(`/plans/${id}/invoice`, { token: a, body: { item_ids: [plan.items[0].id] } })).data;
    const row = db.prepare('SELECT subtotal, discount FROM invoices WHERE id=?').get(inv.id);
    assert.strictEqual(row.subtotal, 1000); assert.strictEqual(row.discount, 100);
    const upd = (await call('/plans/' + id, { token: a, method: 'PUT', body: { discount: 0 } })).data;
    assert.strictEqual(upd.resigned, true);
    assert.strictEqual((await call('/plans/' + id, { token: a })).data.status, 'draft');
  } finally { srv.close(); }
});

test('consents, dental chart, face map and the photo-consent rule', async () => {
  const { srv, call, a, b, pt } = await ctx();
  try {
    const t = (await call('/consent-templates', { token: a, body: { title: 'تصوير', body: 'أوافق أنا {name} بتاريخ {date}' } })).data.id;
    const img = Buffer.from('ffd8ffe000104a464946', 'hex').toString('base64');
    assert.strictEqual((await call(`/patients/${pt.id}/attachments`, { token: a, body: { name: 'a.jpg', mime: 'image/jpeg', data: img, kind: 'photo', stage: 'before' } })).status, 409);
    assert.strictEqual((await call(`/patients/${pt.id}/consents`, { token: a, body: { template_id: t, signed_name: 'مريض تجربة', signature: signature(2), photo: true } })).status, 200);
    const c = (await call(`/patients/${pt.id}/consents`, { token: a })).data;
    assert.strictEqual(c.length, 1);
    const full = (await call('/consents/' + c[0].id, { token: a })).data;
    assert.ok(full.body.includes('مريض تجربة'));
    assert.strictEqual((await call('/consents/' + c[0].id, { token: b })).status, 404);
    assert.strictEqual((await call(`/patients/${pt.id}/attachments`, { token: a, body: { name: 'a.jpg', mime: 'image/jpeg', data: img, kind: 'photo', stage: 'before', area: 'الوجه' } })).status, 200);
    const ph = (await call(`/patients/${pt.id}/photos`, { token: a })).data;
    assert.strictEqual(ph.consent, true); assert.strictEqual(ph.photos.length, 1); assert.strictEqual(ph.photos[0].stage, 'before');
    assert.strictEqual((await call(`/patients/${pt.id}`, { token: a })).data.attachments.length, 0);
    assert.strictEqual((await call(`/patients/${pt.id}/teeth/19`, { token: a, method: 'PUT', body: { condition: 'caries' } })).status, 400);
    assert.strictEqual((await call(`/patients/${pt.id}/teeth/26`, { token: a, method: 'PUT', body: { condition: 'caries', notes: 'عميق' } })).status, 200);
    await call(`/patients/${pt.id}/teeth/26`, { token: a, method: 'PUT', body: { condition: 'root_canal' } });
    const teeth = (await call(`/patients/${pt.id}/teeth`, { token: a })).data;
    assert.strictEqual(teeth.length, 1); assert.strictEqual(teeth[0].condition, 'root_canal');
    assert.strictEqual((await call(`/patients/${pt.id}/maps`, { token: a, body: { map: 'face', points: [] } })).status, 400);
    assert.strictEqual((await call(`/patients/${pt.id}/maps`, { token: a, body: { map: 'face', points: [{ x: 150, y: 20, product: 'بوتوكس', qty: 4, unit: 'وحدة' }] } })).status, 200);
    const maps = (await call(`/patients/${pt.id}/maps`, { token: a })).data;
    assert.strictEqual(maps[0].points[0].x, 100);
    assert.strictEqual((await call(`/patients/${pt.id}/maps`, { token: b })).status, 404);
  } finally { srv.close(); }
});
