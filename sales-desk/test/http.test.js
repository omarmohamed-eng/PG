'use strict';
const test = require('node:test'), assert = require('node:assert');
const { createApp } = require('../server');

async function start(t, env = {}, opts = {}) {
  const app = createApp({ db: ':memory:', env: { ADMIN_EMAIL: 'a@x.co', ADMIN_NAME: 'Admin', ADMIN_PASSWORD: 'long-pass-1', ...env }, ...opts });
  await new Promise((r) => app.server.listen(0, r)); t.after(() => { app.server.closeAllConnections(); app.server.close(); });
  const base = 'http://127.0.0.1:' + app.server.address().port;
  const client = () => { let cookie = ''; return async (m, p, b, h = {}) => { const r = await fetch(base + p, { method: m, redirect: 'manual', headers: { ...(m === 'GET' ? {} : { 'content-type': 'application/json' }), cookie, ...h }, body: m === 'GET' ? undefined : typeof b === 'string' ? b : JSON.stringify(b || {}) }); const s = r.headers.get('set-cookie'); if (s) cookie = s.split(';')[0]; const x = await r.text(); let j; try { j = JSON.parse(x); } catch { j = x; } return { s: r.status, j, h: r.headers }; }; };
  return { ...app, client, base };
}
test('login, roles and blocked accounts', async (t) => {
  const { client } = await start(t), a = client(), r = client();
  assert.equal((await a('GET', '/api/companies')).s, 401); assert.equal((await a('POST', '/api/login', { email: 'a@x.co', password: 'no' })).s, 401);
  assert.equal((await a('POST', '/api/login', { email: 'A@x.co', password: 'long-pass-1' })).s, 200);
  const u = await a('POST', '/api/users', { name: 'Rep', email: 'r@x.co', password: 'rep-pass-1' }); assert.equal(u.s, 200);
  await r('POST', '/api/login', { email: 'r@x.co', password: 'rep-pass-1' });
  for (const [m, p] of [['GET', '/api/admin'], ['GET', '/api/export'], ['PUT', '/api/settings'], ['POST', '/api/users'], ['POST', '/api/rules'], ['PUT', '/api/stages'], ['DELETE', '/api/companies/1']]) assert.equal((await r(m, p)).s, 403, p);
  assert.ok(!JSON.stringify((await r('GET', '/api/boot')).j).includes('scrypt'));
  await a('PATCH', '/api/users/' + u.j.id, { active: false }); assert.equal((await r('GET', '/api/boot')).s, 401);
  assert.equal((await a('PATCH', '/api/users/1', { role: 'rep' })).s, 400);
});
test('password guessing is slowed down, and posts need JSON', async (t) => {
  const { client } = await start(t), a = client(); let last; for (let i = 0; i < 10; i++) last = await a('POST', '/api/login', { email: 'a@x.co', password: 'x' + i }); assert.equal(last.s, 429);
  assert.equal((await client()('POST', '/api/login', 'a=1', { 'content-type': 'application/x-www-form-urlencoded' })).s, 415);
});
test('Project Management password works only for people already on the team', async (t) => {
  const { client } = await start(t, { PM_LOGIN_URL: 'http://pm/login', ADMIN_PASSWORD: '' }, { fetch: async (u, o) => new Response(null, String(o.body).includes('pm-pass') ? { status: 302, headers: { 'set-cookie': 'sid=1; Path=/' } } : { status: 200 }) });
  assert.equal((await client()('POST', '/api/login', { email: 'a@x.co', password: 'pm-pass' })).s, 200); assert.equal((await client()('POST', '/api/login', { email: 'a@x.co', password: 'bad' })).s, 401); assert.equal((await client()('POST', '/api/login', { email: 'z@x.co', password: 'pm-pass' })).s, 401);
});
test('import, filters, search, share out and export', async (t) => {
  const { client } = await start(t), a = client(); await a('POST', '/api/login', { email: 'a@x.co', password: 'long-pass-1' });
  const b = (await a('POST', '/api/users', { name: 'B', email: 'b@x.co', password: 'bbbbbbbb1' })).j.id;
  const csv = 'الشركة,الدولة,المجال,تليفون,الترشيح\n' + Array.from({ length: 60 }, (_, i) => `Co ${i},${i % 2 ? 'قطر' : 'عمان'},مطاعم,+9745555${1000 + i},${i < 5 ? 'ابدأ بيه' : 'مناسب'}`).join('\n') + '\n=cmd|x,قطر,بنوك,,\n';
  assert.equal((await a('POST', '/api/import', csv, { 'content-type': 'text/csv' })).j.added, 61);
  assert.equal((await a('GET', '/api/companies?country=' + encodeURIComponent('قطر'))).j.total, 31); assert.equal((await a('GET', '/api/companies?tier=1')).j.total, 5); assert.equal((await a('GET', '/api/companies?q=55551007')).j.total, 1); assert.equal((await a('GET', '/api/companies?q=%25')).j.total, 0);
  assert.equal((await a('GET', '/api/companies?page=1')).j.rows.length, 11);
  assert.equal((await a('POST', '/api/bulk', { action: 'share', users: [1, b], query: { country: 'قطر' } })).j.done, 31); assert.equal((await a('GET', '/api/companies?owner=' + b)).j.total, 15);
  const x = await a('GET', '/api/export'); assert.ok(x.j.includes("'=cmd|x"));
  assert.equal((await a('POST', '/api/import', 'foo,bar\n1,2', { 'content-type': 'text/csv' })).s, 400); assert.equal((await a('GET', '/api/reports')).s, 200); assert.equal((await a('GET', '/api/forecast')).s, 200);
});
test('public quote page counts real visitors, escapes text and accepts once', async (t) => {
  const { client, base, db } = await start(t), a = client(); await a('POST', '/api/login', { email: 'a@x.co', password: 'long-pass-1' });
  const id = (await a('POST', '/api/companies', { name: '<b>Evil</b>' })).j.id, q = (await a('POST', '/api/quotes', { company_id: id, items: [{ name: '<script>x</script>', qty: 1, price: 10 }] })).j;
  await a('GET', '/q/' + q.token); await fetch(`${base}/q/${q.token}`, { headers: { 'user-agent': 'WhatsApp/2.2' } }); assert.equal(db.get('SELECT views v FROM quotes').v, 0);
  const p = await client()('GET', '/q/' + q.token); assert.ok(!p.j.includes('<b>Evil') && !p.j.includes('<script>x')); assert.equal(db.get('SELECT views v FROM quotes').v, 1);
  const g = (n) => client()('POST', `/q/${q.token}/accept`, 'name=' + n, { 'content-type': 'application/x-www-form-urlencoded' }); assert.equal((await g('')).s, 400); assert.equal((await g('Mona')).s, 303); assert.equal((await g('Mona')).s, 400);
  assert.equal((await client()('GET', '/q/' + 'x'.repeat(32))).s, 404);
});
test('files outside public are never served', async (t) => {
  const { client } = await start(t); for (const p of ['/..%2fserver.js', '/%2e%2e/db.js', '/data/sales.db']) assert.ok(!(await client()('GET', p)).j.includes('createApp') && (await client()('GET', p)).h.get('content-type').startsWith('text/html'));
});
