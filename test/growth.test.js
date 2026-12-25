const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-growth-'));
const { app } = require('../src/server');
const { normPhone, normDate, normTime } = require('../src/growth');

const riyadhDay = (d = 0) => new Date(Date.now() + 3 * 3600e3 + d * 864e5).toISOString().slice(0, 10);
const uniqPhone = () => '05' + String(Date.now() + Math.floor(Math.random() * 1e6)).slice(-8);

async function ctx() {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = async (p, { token, body, method } = {}) => {
    const r = await fetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json() };
  };
  const n = Math.random().toString(36).slice(2, 8);
  const a = (await call('/signup', { body: { clinicName: 'H' + n, adminName: 'Admin', email: `${n}@h.sa`, password: 'password1' } })).data.token;
  const b = (await call('/signup', { body: { clinicName: 'J' + n, adminName: 'Admin', email: `${n}@j.sa`, password: 'password1' } })).data.token;
  const doc = (await call('/users', { token: a, body: { name: 'د. سامي العلي', email: `${n}d@h.sa`, password: 'password1', role: 'doctor' } })).data.id;
  const svc = (await call('/services', { token: a })).data.find((s) => s.code === 'CONS-GP');
  return { srv, call, a, b, doc, svc };
}

test('old-program values are normalised', () => {
  assert.strictEqual(normPhone('+966 55 123 4567'), '0551234567');
  assert.strictEqual(normPhone('551234567'), '0551234567');
  assert.strictEqual(normPhone('12345'), null);
  assert.strictEqual(normDate('05/03/1990'), '1990-03-05');
  assert.strictEqual(normDate('1990-3-5'), '1990-03-05');
  assert.strictEqual(normDate('32874'), '1990-01-01');
  assert.strictEqual(normTime('4:30 م'), '16:30');
  assert.strictEqual(normTime('0.5'), '12:00');
});

test('family: members share one account and one payment clears the oldest bills first', async () => {
  const { srv, call, a, b, svc } = await ctx();
  try {
    const dad = (await call('/patients', { token: a, body: { name: 'أب', phone: uniqPhone() } })).data.id;
    const kid = (await call(`/patients/${dad}/family`, { token: a, body: { new: { name: 'ابن', gender: 'ذكر' }, relation: 'ابن' } })).data;
    assert.strictEqual(kid.members.length, 2);
    const kidId = kid.member_id;
    // the family can be opened from the child too
    assert.strictEqual((await call(`/patients/${kidId}/family`, { token: a })).data.head_id, dad);
    for (const pid of [kidId, dad]) await call('/invoices', { token: a, body: { patient_id: pid, items: [{ service_id: svc.id, qty: 1, unit_price: 100 }], paid: 0 } });
    const fam = (await call(`/patients/${dad}/family`, { token: a })).data;
    assert.ok(fam.total_balance > 0);
    const pay = await call(`/patients/${dad}/family/pay`, { token: a, body: { amount: fam.total_balance, pay_method: 'نقدي' } });
    assert.strictEqual(pay.status, 200);
    assert.strictEqual(pay.data.applied.length, 2);
    assert.strictEqual(pay.data.total_balance, 0);
    assert.strictEqual((await call(`/patients/${dad}/family/pay`, { token: a, body: { amount: 1 } })).status, 400);
    assert.strictEqual((await call(`/patients/${dad}/family`, { token: b })).status, 404);
  } finally { srv.close(); }
});

test('refer a friend: both get the reward once, as invoice discount', async () => {
  const { srv, call, a, svc } = await ctx();
  try {
    const ref = (await call('/patients', { token: a, body: { name: 'المرشِّح', phone: uniqPhone() } })).data.id;
    const friend = (await call('/patients', { token: a, body: { name: 'الصديق', phone: uniqPhone(), referred_by: ref } })).data.id;
    const credits = (await call(`/patients/${friend}/referral-credits`, { token: a })).data;
    assert.strictEqual(credits.length, 1);
    assert.strictEqual(credits[0].amount, 50);
    const inv = (await call('/invoices', { token: a, body: { patient_id: friend, items: [{ service_id: svc.id, qty: 1, unit_price: 200 }], referral_credits: [{ id: credits[0].id, side: 'referred' }] } })).data;
    const full = (await call('/invoices/' + inv.id, { token: a })).data;
    assert.strictEqual((full.invoice || full).discount, 50);
    assert.strictEqual((await call(`/patients/${friend}/referral-credits`, { token: a })).data.length, 0);
    assert.strictEqual((await call(`/patients/${ref}/referral-credits`, { token: a })).data.length, 1);
    const list = (await call('/referrals', { token: a })).data;
    assert.strictEqual(list.top[0].count, 1);
  } finally { srv.close(); }
});

test('leads: log contact, convert to a patient, see the source report', async () => {
  const { srv, call, a } = await ctx();
  try {
    assert.strictEqual((await call('/leads', { token: a, body: { name: 'عميل', phone: '123' } })).status, 400);
    const id = (await call('/leads', { token: a, body: { name: 'عميل محتمل', phone: '+966551112233', source: 'snapchat', next_follow_up: riyadhDay(-1) } })).data.id;
    let l = (await call('/leads', { token: a })).data;
    assert.strictEqual(l.summary.due, 1);
    await call(`/leads/${id}/notes`, { token: a, body: { note: 'اتصلت وطلبت تفكر', next_follow_up: riyadhDay(2) } });
    l = (await call('/leads/' + id, { token: a })).data;
    assert.strictEqual(l.status, 'contacted');
    assert.strictEqual(l.history.length, 1);
    const conv = (await call(`/leads/${id}/convert`, { token: a, body: {} })).data;
    assert.ok(conv.patient.id);
    assert.strictEqual((await call(`/leads/${id}/convert`, { token: a, body: {} })).data.patient.id, conv.patient.id);
    await call('/leads/' + id, { token: a, method: 'PUT', body: { status: 'booked' } });
    await call('/marketing/spend', { token: a, method: 'PUT', body: { month: riyadhDay().slice(0, 7), source: 'snapchat', amount: 500 } });
    const m = (await call('/marketing', { token: a })).data;
    const snap = m.rows.find((r) => r.source === 'snapchat');
    assert.strictEqual(snap.patients, 1);
    assert.strictEqual(snap.leads_booked, 1);
    assert.strictEqual(snap.cost_per_patient, 500);
  } finally { srv.close(); }
});

test('batches: expired stock is refused and every patient of a batch can be traced', async () => {
  const { srv, call, a } = await ctx();
  try {
    const item = (await call('/stock', { token: a, body: { name: 'بوتوكس 100 وحدة', unit: 'عبوة', qty: 0 } })).data.id;
    assert.strictEqual((await call(`/stock/${item}/batches`, { token: a, body: { batch_no: 'OLD1', qty: 2, expires_on: riyadhDay(-2) } })).status, 400);
    const bid = (await call(`/stock/${item}/batches`, { token: a, body: { batch_no: 'C3421', qty: 3, expires_on: riyadhDay(20) } })).data.id;
    const p = (await call('/patients', { token: a, body: { name: 'مريضة', phone: uniqPhone() } })).data.id;
    assert.strictEqual((await call(`/batches/${bid}/use`, { token: a, body: { patient_id: p, qty: 5 } })).status, 400);
    assert.strictEqual((await call(`/batches/${bid}/use`, { token: a, body: { patient_id: p, qty: 1 } })).status, 200);
    const b = (await call('/batches/' + bid, { token: a })).data;
    assert.strictEqual(b.qty_left, 2);
    assert.strictEqual(b.uses[0].patient_id, p);
    assert.strictEqual((await call('/stock', { token: a })).data.find((s) => s.id === item).qty, 2);
    const al = (await call('/alerts', { token: a })).data;
    assert.strictEqual(al.batches.length, 1);
    assert.strictEqual((await call(`/patients/${p}/materials`, { token: a })).data[0].batch_no, 'C3421');
  } finally { srv.close(); }
});

test('lab orders, licenses and their alerts', async () => {
  const { srv, call, a, b, doc } = await ctx();
  try {
    const p = (await call('/patients', { token: a, body: { name: 'مريض أسنان', phone: uniqPhone() } })).data.id;
    const oid = (await call('/lab-orders', { token: a, body: { patient_id: p, doctor_id: doc, lab_name: 'معمل الدقة', work_type: 'تاج زيركون', teeth: '26', sent_on: riyadhDay(-7), due_on: riyadhDay(-1) } })).data.id;
    assert.strictEqual((await call('/lab-orders?open=1', { token: a })).data[0].late, true);
    assert.strictEqual((await call('/alerts', { token: a })).data.labLate.length, 1);
    await call('/lab-orders/' + oid, { token: a, method: 'PUT', body: { status: 'received' } });
    assert.strictEqual((await call('/lab-orders?open=1', { token: a })).data.length, 0);
    assert.strictEqual((await call('/lab-orders', { token: b, body: { patient_id: p, lab_name: 'x', work_type: 'y' } })).status, 404);
    await call('/licenses', { token: a, body: { kind: 'doctor', name: 'ترخيص الهيئة', holder: 'د. سامي', expires_on: riyadhDay(40) } });
    await call('/licenses', { token: a, body: { kind: 'clinic', name: 'رخصة البلدية', expires_on: riyadhDay(400) } });
    const lic = (await call('/licenses', { token: a })).data;
    assert.strictEqual(lic[0].days, 40);
    assert.strictEqual((await call('/alerts', { token: a })).data.licenses.length, 1);
  } finally { srv.close(); }
});

test('import patients and appointments from a spreadsheet', async () => {
  const { srv, call, a, doc } = await ctx();
  try {
    const csv = 'الاسم,الجوال,الهوية,الجنس,تاريخ الميلاد\nسعيد أحمد,+966501112222,1012345678,ذكر,12/04/1985\nسعيد أحمد,0501112222,,,\nبدون جوال,,,F,\n,0500000000,,,\n';
    const parsed = (await call('/import/parse', { token: a, body: { name: 'p.csv', data: Buffer.from(csv).toString('base64') } })).data;
    assert.deepStrictEqual(parsed.headers.slice(0, 2), ['الاسم', 'الجوال']);
    assert.strictEqual(parsed.total, 4);
    const rows = parsed.rows.map((r) => ({ name: r[0], phone: r[1], national_id: r[2], gender: r[3], birth_date: r[4] }));
    const res = (await call('/import/patients', { token: a, body: { rows } })).data;
    assert.strictEqual(res.created, 2);
    assert.strictEqual(res.duplicates, 1);
    assert.strictEqual(res.errors.length, 1);
    const day = riyadhDay(10);
    const ap = (await call('/import/appointments', { token: a, body: { rows: [
      { name: 'سعيد أحمد', phone: '0501112222', doctor: 'سامي العلي', date: day, time: '10:00 ص' },
      { name: 'مريض جديد', phone: '0503334444', doctor: 'د. سامي العلي', date: day, time: '10:00' },
      { name: 'آخر', doctor: 'طبيب غير موجود', date: day, time: '11:00' },
    ] } })).data;
    assert.strictEqual(ap.created, 1);
    assert.strictEqual(ap.patients_created, 0);
    assert.strictEqual(ap.skipped.length, 2);
    const list = (await call(`/appointments?date=${day}`, { token: a })).data;
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].doctor_id, doc);
  } finally { srv.close(); }
});

test('reads an .xlsx export (shared strings, numbers, dates, escaped text)', () => {
  const sheet = require('../src/sheet');
  const r = sheet.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'patients.xlsx')), 'patients.xlsx');
  assert.deepStrictEqual(r.headers, ['الاسم', 'الجوال', 'تاريخ الميلاد', 'ملاحظات']);
  assert.strictEqual(r.rows[0][3].v, 'حساسية & بنسلين <');
  assert.strictEqual(normDate(r.rows[0][2].v), '1992-05-17');
  assert.strictEqual(normPhone(r.rows[1][1].v), '0501234567');
});
