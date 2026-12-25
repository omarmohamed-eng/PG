const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-custom-'));
process.env.FATOORA_AUTO = '0';
process.env.RULES_AUTO = '0';
const { app } = require('../src/server');

const nextDow = (dow) => { const d = new Date(Date.now() + 864e5 * 3); while (d.getUTCDay() !== dow) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

test('customization: look, fields, tags, roles and doctor hours', async () => {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (p, { token, body, method } = {}) => {
    const r = await fetch(base + '/api' + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  try {
    const n = Math.random().toString(36).slice(2, 8);
    const a = (await call('/signup', { body: { clinicName: 'C' + n, adminName: 'Admin', email: `${n}@c.sa`, password: 'password1' } })).data.token;
    const b = (await call('/signup', { body: { clinicName: 'O' + n, adminName: 'Admin', email: `${n}@o.sa`, password: 'password1' } })).data.token;

    // 1. look: known themes only, saved for the clinic
    assert.strictEqual((await call('/custom/prefs', { token: a, method: 'PUT', body: { theme: 'nope' } })).status, 400);
    assert.strictEqual((await call('/custom/prefs', { token: a, method: 'PUT', body: { theme: 'rose', density: 'compact', brandName: 'clinic' } })).status, 200);
    const prefs = (await call('/custom/prefs', { token: a })).data;
    assert.strictEqual(prefs.clinic.theme, 'rose');
    assert.strictEqual(prefs.clinic.brandName, 'clinic');

    // 3. extra fields: values are kept by field id, select must match a choice
    const job = (await call('/custom/fields', { token: a, body: { label: 'الوظيفة', type: 'text' } })).data.id;
    const status = (await call('/custom/fields', { token: a, body: { label: 'الحالة', type: 'select', options: ['أعزب', 'متزوج'] } })).data.id;
    const pt = (await call('/patients', { token: a, body: { name: 'مريض تجربة', phone: '0551112222', birth_date: '1990-01-01' } })).data.id;
    assert.strictEqual((await call(`/patients/${pt}/custom`, { token: a, method: 'PUT', body: { values: { [job]: 'مهندس', [status]: 'متزوج' } } })).status, 200);
    const p1 = (await call(`/patients/${pt}`, { token: a })).data.patient;
    const custom = typeof p1.custom === 'string' ? JSON.parse(p1.custom) : p1.custom;
    assert.strictEqual(custom[job], 'مهندس');
    assert.strictEqual((await call(`/patients/${pt}/custom`, { token: b, method: 'PUT', body: { values: { [job]: 'x' } } })).status, 404);

    // 9. tags: only this clinic's tags stick to a patient
    const vip = (await call('/tags', { token: a, body: { name: 'VIP', color: 'amber' } })).data.id;
    const other = (await call('/tags', { token: b, body: { name: 'غريب', color: 'red' } })).data.id;
    await call(`/patients/${pt}/tags`, { token: a, method: 'PUT', body: { tags: [vip, other] } });
    const tagged = (await call(`/tags/${vip}/patients`, { token: a })).data;
    assert.deepStrictEqual(tagged.map((x) => x.id), [pt]);
    const p2 = (await call(`/patients/${pt}`, { token: a })).data.patient;
    assert.deepStrictEqual(typeof p2.tags === 'string' ? JSON.parse(p2.tags) : p2.tags, [vip]);

    // 5. custom role: reception that can't see finance and can give at most 10% discount
    const rid = (await call('/custom/roles', { token: a, body: { name: 'استقبال محدود', base: 'reception', perms: { view_finance: false, delete_records: false, max_discount_pct: 10 } } })).data.id;
    const rec = (await call('/users', { token: a, body: { name: 'سارة', email: `r${n}@c.sa`, password: 'password1', role: 'reception' } })).data.id;
    assert.strictEqual((await call(`/users/${rec}/custom-role`, { token: a, method: 'PUT', body: { role_id: rid } })).status, 200);
    const meA = (await call('/me', { token: a })).data.user;
    assert.strictEqual((await call(`/users/${meA.id}/custom-role`, { token: a, method: 'PUT', body: { role_id: rid } })).status, 400);
    const r = (await call('/login', { body: { email: `r${n}@c.sa`, password: 'password1' } })).data.token;
    assert.strictEqual((await call('/expenses', { token: r })).status, 403);
    const svc = (await call('/services', { token: a })).data[0];
    const tooMuch = await call('/invoices', { token: r, body: { patient_id: pt, items: [{ service_id: svc.id, qty: 1, unit_price: 200 }], discount: 40 } });
    assert.strictEqual(tooMuch.status, 403);
    const ok = await call('/invoices', { token: r, body: { patient_id: pt, items: [{ service_id: svc.id, qty: 1, unit_price: 200 }], discount: 20 } });
    assert.strictEqual(ok.status, 200, JSON.stringify(ok.data));
    assert.strictEqual((await call(`/tags/${vip}`, { token: r, method: 'DELETE' })).status, 403);

    // 10. doctor hours and leave shape the public booking slots
    const doc = (await call('/users', { token: a, body: { name: 'د. هند', email: `d${n}@c.sa`, password: 'password1', role: 'doctor' } })).data.id;
    const slug = (await call('/me', { token: a })).data.clinic.slug;
    const mon = nextDow(1), tue = nextDow(2);
    const before = (await call(`/public/${slug}/slots?doctor_id=${doc}&date=${tue}`)).data;
    assert.ok(before.length > 0, 'clinic hours give slots');
    assert.strictEqual((await call(`/doctors/${doc}/hours`, { token: a, method: 'PUT', body: { hours: [{ dow: 1, start: '14:00', end: '13:00' }] } })).status, 400);
    await call(`/doctors/${doc}/hours`, { token: a, method: 'PUT', body: { hours: [{ dow: 1, start: '16:00', end: '18:00' }], bio: 'طب أسرة' } });
    const monSlots = (await call(`/public/${slug}/slots?doctor_id=${doc}&date=${mon}`)).data;
    assert.ok(monSlots.length > 0 && monSlots.every((t) => t >= '16:00' && t < '18:00'), JSON.stringify(monSlots));
    assert.deepStrictEqual((await call(`/public/${slug}/slots?doctor_id=${doc}&date=${tue}`)).data, []);
    await call(`/doctors/${doc}/leaves`, { token: a, body: { from_date: mon, to_date: mon, reason: 'مؤتمر' } });
    assert.deepStrictEqual((await call(`/public/${slug}/slots?doctor_id=${doc}&date=${mon}`)).data, []);
    const pub = (await call(`/public/${slug}`)).data;
    assert.strictEqual(pub.doctors.find((d) => d.id === doc).bio, 'طب أسرة');

    // 6. message templates: edit and restore
    assert.strictEqual((await call('/custom/messages/reminder', { token: a, method: 'PUT', body: { body: 'أهلاً {name}، موعدك بكرة' } })).status, 200);
    const msgs = (await call('/custom/messages', { token: a })).data;
    const rem = (Array.isArray(msgs) ? msgs : msgs.rows || msgs.messages).find((m) => m.key === 'reminder');
    assert.match(rem.body, /موعدك بكرة/);
  } finally { srv.close(); }
});
