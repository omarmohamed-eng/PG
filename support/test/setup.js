const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { open } = require('../db');
const { createApp } = require('../server');

const SECRET = 'test-secret-key-1234567890', MIN = 60e3, DAY = 864e5;
const T0 = Date.parse('2026-12-24T09:00:00Z'); // الخميس 12 الضهر بتوقيت الرياض
async function setup(opt = {}) {
  let now = T0; const sent = [], answers = [];
  const db = open(':memory:');
  const app = createApp(db, { ...opt.app, demo: false, secret: SECRET, publicUrl: 'https://s.test', clock: () => now, fetch: async (url, o) => { sent.push({ url, body: typeof o.body === 'string' ? JSON.parse(o.body) : o.body }); const a = answers.shift(); if (a === 'drop') throw new Error('net'); return a || new Response(JSON.stringify({ messages: [{ id: `wamid.out${sent.length}` }] })); } });
  const { E, W, q } = app.locals, server = app.listen(0); await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const http = async (method, p, body, headers = {}) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { status: r.status, d, cookie: r.headers.get('set-cookie')?.split(';')[0] }; };
  const { cid } = app.locals.newCompany({ company: 'نغمة', name: 'مدير', email: 'a@x.co', password: 'password1' });
  const login = async (email) => { const { cookie } = await http('POST', '/api/login', { email, password: 'password1' }); return (m, p, b) => http(m, p, b, { cookie }); };
  const admin = await login('a@x.co');
  for (const [n, role] of [['سارة', 'agent'], ['كريم', 'agent'], ['ضيف', 'light']]) assert.equal((await admin('POST', '/api/users', { name: n, email: `${role}${n === 'كريم' ? 2 : ''}@x.co`, role, password: 'password1' })).status, 200);
  if (opt.always !== false) await admin('PUT', '/api/settings', { hours: { tz: 'Asia/Riyadh', always: true } });
  const wa = await admin('POST', '/api/channels/whatsapp', { name: 'واتساب', phone_number_id: '1234567', token: 'tok', app_secret: 'app' });
  const hook = (value, secret = 'app') => { const raw = JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '1234567' }, ...value } }] }] }); return http('POST', new URL(wa.d.webhook).pathname, raw, { 'x-hub-signature-256': `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}` }); };
  let n = 0;
  const msg = (body, from = '966552108834') => hook({ contacts: [{ wa_id: from, profile: { name: 'شهد' } }], messages: [{ id: `wamid.in${++n}`, from, timestamp: String(now / 1000), type: 'text', text: { body } }] });
  const T = (i = 1) => q('SELECT * FROM tickets ORDER BY id LIMIT 1 OFFSET ?').get(i - 1);
  return { app, E, W, q, cid, http, login, admin, wa, hook, msg, sent, answers, T, go: (ms) => { now += ms; }, now: () => now, tick: () => app.locals.tick(), close: () => server.close() };
}
const run = (name, fn, opt) => test(name, async () => { const s = await setup(opt); try { await fn(s); } finally { s.close(); } });
module.exports = { run, setup, SECRET, MIN, DAY, T0 };
