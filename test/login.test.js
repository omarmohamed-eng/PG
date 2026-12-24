const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-login-'));
process.env.FATOORA_AUTO = '0';
delete process.env.SMS_PROVIDER;
const { app } = require('../src/server');
const db = require('../src/db');

async function ctx() {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (p, { token, body, method, headers } = {}) => {
    const r = await fetch(base + '/api' + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data };
  };
  const n = Math.random().toString(36).slice(2, 8);
  const a = (await call('/signup', { body: { clinicName: 'L' + n, adminName: 'Admin', email: `${n}@l.sa`, password: 'password1' } })).data.token;
  const b = (await call('/signup', { body: { clinicName: 'M' + n, adminName: 'Admin', email: `${n}@m.sa`, password: 'password1' } })).data.token;
  return { srv, call, a, b };
}

test('phone sign-in with a one-time code', async () => {
  const { srv, call, a, b } = await ctx();
  try {
    const meA = (await call('/me', { token: a })).data;
    const meB = (await call('/me', { token: b })).data;
    assert.strictEqual((await call(`/users/${meA.user.id}`, { token: a, method: 'PUT', body: { phone: '05x' } })).status, 400);
    await call(`/users/${meA.user.id}`, { token: a, method: 'PUT', body: { phone: '0551234500' } });
    await call(`/users/${meB.user.id}`, { token: b, method: 'PUT', body: { phone: '+966 55 123 4501' } });
    assert.strictEqual((await call('/users', { token: a })).data[0].phone, '966551234500');

    // An unknown number gets the same answer and no code.
    const unknown = (await call('/login/code', { body: { phone: '0559999999' } })).data;
    assert.ok(unknown.sent && !unknown.demoCode);
    // Without a message provider only the demo clinic may use phone sign-in.
    assert.strictEqual((await call('/login/code', { body: { phone: '0551234501' } })).status, 503);
    db.prepare('UPDATE clinics SET is_demo=1 WHERE id=?').run(meA.clinic.id);
    const sent = (await call('/login/code', { body: { phone: '٠٥٥١٢٣٤٥٠٠', channel: 'sms' } })).data;
    assert.match(sent.demoCode, /^\d{6}$/);
    assert.strictEqual(sent.phone, '+966 55 ••• 4500');

    const wrong = sent.demoCode === '000000' ? '111111' : '000000';
    assert.strictEqual((await call('/login/verify', { body: { phone: '0551234500', code: wrong } })).status, 401);
    const ok = await call('/login/verify', { body: { phone: '0551234500', code: sent.demoCode, remember: true } });
    assert.strictEqual(ok.status, 200);
    assert.strictEqual((await call('/me', { token: ok.data.token })).data.user.id, meA.user.id);
    // A code works once.
    assert.strictEqual((await call('/login/verify', { body: { phone: '0551234500', code: sent.demoCode } })).status, 401);

    // Five wrong tries burn the code.
    const again = (await call('/login/code', { body: { phone: '0551234500' } })).data;
    const bad = again.demoCode === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await call('/login/verify', { body: { phone: '0551234500', code: bad } });
    assert.strictEqual((await call('/login/verify', { body: { phone: '0551234500', code: again.demoCode } })).status, 429);

    // Three codes per number in ten minutes.
    assert.strictEqual((await call('/login/code', { body: { phone: '0551234500' } })).status, 200);
    assert.strictEqual((await call('/login/code', { body: { phone: '0551234500' } })).status, 429);

    // One-click demo opens the demo clinic.
    const demo = (await call('/login/demo', { body: {} })).data;
    assert.strictEqual((await call('/me', { token: demo.token })).data.clinic.id, meA.clinic.id);
  } finally { srv.close(); }
});

test('reception computer: staff photo and 4-digit PIN', async () => {
  const { srv, call, a, b } = await ctx();
  try {
    assert.strictEqual((await call('/me/pin', { token: a, body: { pin: '1234' } })).status, 400);
    assert.strictEqual((await call('/me/pin', { token: a, body: { pin: '12a4' } })).status, 400);
    assert.strictEqual((await call('/me/pin', { token: a, body: { pin: '2580' } })).status, 200);
    const meA = (await call('/me', { token: a })).data.user;

    assert.strictEqual((await call('/kiosk/staff', { headers: { 'X-Kiosk': 'nope' } })).status, 401);
    const k = (await call('/kiosks', { token: a, body: { name: 'الاستقبال' } })).data;
    const H = { 'X-Kiosk': k.kioskToken };
    const staff = (await call('/kiosk/staff', { headers: H })).data;
    assert.deepStrictEqual(staff.staff.map((s) => s.id), [meA.id]);
    assert.strictEqual(staff.staff[0].pin_hash, undefined);

    assert.strictEqual((await call('/kiosk/login', { headers: H, body: { user_id: meA.id, pin: '0000' } })).status, 401);
    const ok = (await call('/kiosk/login', { headers: H, body: { user_id: meA.id, pin: '2580' } })).data;
    assert.strictEqual((await call('/me', { token: ok.token })).data.user.id, meA.id);

    // Another clinic's staff cannot sign in on this computer.
    await call('/me/pin', { token: b, body: { pin: '2580' } });
    const meB = (await call('/me', { token: b })).data.user;
    assert.strictEqual((await call('/kiosk/login', { headers: H, body: { user_id: meB.id, pin: '2580' } })).status, 401);
    assert.strictEqual((await call(`/kiosks/${k.id}`, { token: b, method: 'DELETE' })).status, 404);

    // Removing the computer ends PIN sign-in on it.
    await call(`/kiosks/${k.id}`, { token: a, method: 'DELETE' });
    assert.strictEqual((await call('/kiosk/login', { headers: H, body: { user_id: meA.id, pin: '2580' } })).status, 401);
  } finally { srv.close(); }
});
