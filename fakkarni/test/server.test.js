import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { parseFx, parseGold, parseHistory } from '../rates.js';

const b = (n, c = 7) => Buffer.alloc(n, c).toString('base64');
async function boot(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-'));
  const s = createApp({ dataDir: dir, rates: false });
  await new Promise((r) => s.listen(0, r));
  t.after(() => { s.closeAllConnections(); s.close(); });
  const base = `http://127.0.0.1:${s.address().port}`;
  const client = () => { let ck = ''; return async (m, p, body) => {
    const r = await fetch(base + p, { method: m, headers: { cookie: ck, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
    const c = r.headers.get('set-cookie'); if (c) ck = c.split(';')[0];
    return { s: r.status, ...(await r.json().catch(() => ({}))) }; }; };
  return { base, client };
}
const reg = (email, c = 7) => ({ email, salt: b(16), auth: b(32, c), wrap: b(60), recAuth: b(32, 9), recWrap: b(60, 3), vault: b(64, c) });

test('تسجيل ودخول وحفظ وتعارض ومسح', async (t) => {
  const { client } = await boot(t), A = client(), A2 = client();
  assert.equal((await A('GET', '/api/vault')).s, 401);
  assert.equal((await A('POST', '/api/register', reg('A@x.co'))).s, 200);
  assert.equal((await A2('POST', '/api/register', reg('a@x.co'))).s, 409);
  assert.equal((await A2('POST', '/api/login', { email: 'a@x.co', auth: b(32, 1) })).s, 401);
  assert.equal((await A2('POST', '/api/login', { email: 'a@x.co', auth: b(32) })).version, 1);
  assert.equal((await A('PUT', '/api/vault', { vault: b(64, 2), version: 1 })).version, 2);
  const c = await A2('PUT', '/api/vault', { vault: b(64, 3), version: 1 });
  assert.equal(c.s, 409); assert.equal(c.vault, b(64, 2)); assert.equal(c.version, 2);
  assert.equal((await A2('GET', '/api/vault?have=2')).vault, undefined);
  assert.equal((await A('POST', '/api/delete', { auth: b(32, 1) })).s, 403);
  assert.equal((await A('POST', '/api/delete', { auth: b(32) })).s, 200);
  assert.equal((await A2('GET', '/api/vault')).s, 401);
});
test('كل مستخدم بيشوف بياناته بس', async (t) => {
  const { client } = await boot(t), A = client(), B = client();
  await A('POST', '/api/register', reg('a@x.co', 1)); await B('POST', '/api/register', reg('b@x.co', 2));
  await B('PUT', '/api/vault', { vault: b(64, 5), version: 1 });
  assert.equal((await A('GET', '/api/vault')).vault, b(64, 1));
});
test('كود الاسترجاع بيغير الباسورد ويقفل الأجهزة القديمة', async (t) => {
  const { client } = await boot(t), A = client(), B = client();
  await A('POST', '/api/register', reg('a@x.co'));
  assert.equal((await B('POST', '/api/recover', { email: 'a@x.co', recAuth: b(32, 1) })).s, 401);
  assert.equal((await B('POST', '/api/recover', { email: 'a@x.co', recAuth: b(32, 9) })).recWrap, b(60, 3));
  assert.equal((await B('POST', '/api/recover', { email: 'a@x.co', recAuth: b(32, 9), salt: b(16, 4), auth: b(32, 4), wrap: b(60, 4) })).s, 200);
  assert.equal((await A('GET', '/api/vault')).s, 401); assert.equal((await B('GET', '/api/vault')).s, 200);
});
test('تخمين الباسورد بيتوقف، والإيميل الغريب شكله عادي', async (t) => {
  const { client } = await boot(t), A = client();
  await A('POST', '/api/register', reg('a@x.co')); let last;
  for (let i = 0; i < 11; i++) last = await A('POST', '/api/login', { email: 'a@x.co', auth: b(32, 1) });
  assert.equal(last.s, 429);
  const x = await A('POST', '/api/salt', { email: 'no@x.co' }), y = await A('POST', '/api/salt', { email: 'no@x.co' });
  assert.equal(x.salt, y.salt); assert.equal(x.salt.length, b(16).length);
});
test('مفيش ملفات برا public، ولا طلبات من غير JSON', async (t) => {
  const { base } = await boot(t);
  for (const p of ['/..%2fserver.js', '/%2e%2e/server.js', '/..%2fdata%2ffakkarni.db', '/server.js']) assert.equal((await fetch(base + p)).status, 404);
  assert.equal((await fetch(base + '/%zz')).status, 400);
  assert.equal((await fetch(base + '/api/login', { method: 'POST', body: 'email=a' })).status, 415);
  assert.match((await fetch(base + '/calc.js')).headers.get('content-security-policy'), /script-src 'self'/);
});
test('قراءة ردود الأسعار ورفض الغلط', () => {
  assert.equal(parseGold({ spot_usd_oz: 4000 }).usdOz, 4000); assert.throws(() => parseGold({ spot_usd_oz: null }));
  assert.deepEqual(parseHistory({ points: [{ d: '2026-12-01', c: 1 }, { d: '2026-12-02', c: 2 }] })[1], ['2026-12-02', 2]);
  assert.equal(parseFx({ result: 'success', rates: { USD: 1, EGP: 50, BAD: 0 } }).rates.BAD, undefined); assert.throws(() => parseFx({ result: 'error' }));
});
