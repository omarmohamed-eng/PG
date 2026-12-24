const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-branches-'));
process.env.FATOORA_AUTO = '0';
const { app } = require('../src/server');

test('branches: doctors carry their branch into the calendar and the branch report', async () => {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (p, { token, body, method } = {}) => {
    const r = await fetch(base + '/api' + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  try {
    const n = Math.random().toString(36).slice(2, 8);
    const a = (await call('/signup', { body: { clinicName: 'B' + n, adminName: 'Admin', email: `${n}@b.sa`, password: 'password1' } })).data.token;
    const b = (await call('/signup', { body: { clinicName: 'E' + n, adminName: 'Admin', email: `${n}@e.sa`, password: 'password1' } })).data.token;
    assert.strictEqual((await call('/branches', { token: a, body: { name: '' } })).status, 400);
    const one = (await call('/branches', { token: a, body: { name: 'فرع العليا', city: 'الرياض' } })).data.id;
    const two = (await call('/branches', { token: a, body: { name: 'فرع النرجس' } })).data.id;
    const d1 = (await call('/users', { token: a, body: { name: 'د. سامي', email: `d1${n}@b.sa`, password: 'password1', role: 'doctor' } })).data.id;
    const d2 = (await call('/users', { token: a, body: { name: 'د. هند', email: `d2${n}@b.sa`, password: 'password1', role: 'doctor' } })).data.id;
    await call(`/users/${d1}/branch`, { token: a, method: 'PUT', body: { branch_id: one } });
    await call(`/users/${d2}/branch`, { token: a, method: 'PUT', body: { branch_id: two } });
    // Another clinic cannot use these branches.
    assert.strictEqual((await call(`/users/${d1}/branch`, { token: b, method: 'PUT', body: { branch_id: one } })).status, 400);
    const meB = (await call('/me', { token: b })).data.user;
    assert.strictEqual((await call(`/users/${meB.id}/branch`, { token: b, method: 'PUT', body: { branch_id: one } })).status, 400);

    const pt = (await call('/patients', { token: a, body: { name: 'مريض تجربة', phone: '0551119999' } })).data.id;
    const day = new Date(Date.now() + 864e5 * 2).toISOString().slice(0, 10);
    await call('/appointments', { token: a, body: { patient_id: pt, doctor_id: d1, start_at: `${day} 10:00` } });
    await call('/appointments', { token: a, body: { patient_id: pt, doctor_id: d2, start_at: `${day} 11:00` } });
    assert.strictEqual((await call(`/appointments?date=${day}`, { token: a })).data.length, 2);
    const only = (await call(`/appointments?date=${day}&branch=${two}`, { token: a })).data;
    assert.deepStrictEqual(only.map((x) => x.doctor_id), [d2]);

    await call('/expenses', { token: a, body: { category: 'إيجار', amount: 1150, vat: 150, branch_id: two } });
    assert.strictEqual((await call('/expenses', { token: a, body: { category: 'إيجار', amount: 100, branch_id: 999999 } })).status, 400);
    const m = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 7);
    const r = (await call('/reports/branches?month=' + m, { token: a })).data;
    const narjis = r.branches.find((x) => x.id === two);
    assert.strictEqual(narjis.cost, 1000);
    assert.strictEqual(narjis.doctors[0].id, d2);
    assert.strictEqual((await call('/reports/branches', { token: b })).data.branches.length, 0);
  } finally { srv.close(); }
});
