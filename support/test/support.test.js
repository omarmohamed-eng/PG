const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { open } = require('../db');
const { createApp } = require('../server');
const H = require('../lib/hours');
const U = require('../lib/util');

const SECRET = 'test-secret-key-1234567890', MIN = 60e3, DAY = 864e5;
const T0 = Date.parse('2026-12-24T09:00:00Z'); // الخميس 12 الضهر بتوقيت الرياض
async function setup(opt = {}) {
  let now = T0; const sent = [], answers = [];
  const db = open(':memory:');
  const app = createApp(db, { demo: false, secret: SECRET, publicUrl: 'https://s.test', clock: () => now, fetch: async (url, o) => { sent.push({ url, body: o.body && JSON.parse(o.body) }); const a = answers.shift(); if (a === 'drop') throw new Error('net'); return a || new Response(JSON.stringify({ messages: [{ id: `wamid.out${sent.length}` }] })); } });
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

test('ساعات العمل: المهلة بتعدي الليل والإجازة', () => {
  const h = { tz: 'Asia/Riyadh', week: { 4: [['09:00', '18:00']], 0: [['09:00', '18:00']] }, holidays: [] };
  const thu = Date.parse('2026-12-24T14:30:00Z'); // 5:30 م
  assert.equal(new Date(H.add(thu, 60, h)).toISOString(), '2026-12-27T06:30:00.000Z');
  assert.equal(H.between(thu, Date.parse('2026-12-27T06:30:00Z'), h), 60);
  assert.equal(H.isOpen(thu, h), true); assert.equal(H.isOpen(thu + 60 * MIN, h), false);
  assert.equal(new Date(H.add(thu, 60, { ...h, holidays: ['2026-12-27'] })).toISOString(), '2026-12-31T06:30:00.000Z');
});
test('ساعات العمل: التوقيت الصيفي في القاهرة', () => {
  const h = { tz: 'Africa/Cairo', week: { 4: [['09:00', '17:00']], 5: [['09:00', '17:00']] } };
  assert.equal(new Date(H.add(Date.parse('2026-04-23T14:00:00Z'), 120, h)).toISOString(), '2026-04-24T07:00:00.000Z'); // ساعة الخميس شتوي وساعة الجمعة صيفي
});
test('المفاتيح مشفرة ومن غير مفتاح ما تتخزنش', () => {
  const s = U.seal('سر', SECRET); assert.ok(!s.includes('سر')); assert.equal(U.unseal(s, SECRET), 'سر');
  assert.throws(() => U.unseal(s, 'another-secret-123456')); assert.throws(() => U.seal('x', ''));
});
run('واتساب: التوقيع الغلط مرفوض والرسالة المكررة ما بتتسجلش مرتين', async ({ hook, q }) => {
  const v = { messages: [{ id: 'w1', from: '966500000001', timestamp: String(T0 / 1000), type: 'text', text: { body: 'مرحبا' } }] };
  assert.equal((await hook(v, 'wrong')).status, 403);
  await hook(v); await hook(v);
  assert.equal(q("SELECT COUNT(*) n FROM messages WHERE kind = 'in'").get().n, 1);
});
run('واتساب: ربط الويب هوك محتاج رمز التأكيد', async ({ http, wa }) => {
  const p = new URL(wa.d.webhook).pathname;
  assert.equal((await http('GET', `${p}?hub.mode=subscribe&hub.verify_token=${wa.d.verify}&hub.challenge=77`)).d, 77);
  assert.equal((await http('GET', `${p}?hub.mode=subscribe&hub.verify_token=no&hub.challenge=77`)).status, 403);
});
run('الرد بيتبعت لواتساب وحالته ما بترجعش لورا', async ({ msg, login, sent, hook, q, T }) => {
  await msg('السماعة جنب واحد شغال');
  const ag = await login('agent@x.co');
  const r = await ag('POST', '/api/tickets/1001/reply', { body: 'حقك علينا', status: 'pending' });
  assert.equal(r.status, 200); await new Promise((x) => setTimeout(x, 30));
  assert.equal(sent[0].body.to, '966552108834'); assert.equal(sent[0].body.text.body, 'حقك علينا');
  await hook({ statuses: [{ id: 'wamid.out1', status: 'read' }] }); await hook({ statuses: [{ id: 'wamid.out1', status: 'delivered' }] });
  assert.equal(q("SELECT delivery d FROM messages WHERE kind = 'out'").get().d, 'read');
  assert.equal(T().status, 'pending'); assert.equal(T().reply_due, null);
});
run('بعد 24 ساعة: الرد الحر مرفوض والقالب مسموح', async ({ msg, admin, go, sent }) => {
  await msg('هاي'); go(DAY + 1);
  assert.equal((await admin('POST', '/api/tickets/1001/reply', { body: 'أهلاً' })).status, 409);
  assert.equal((await admin('POST', '/api/tickets/1001/reply', { template: { name: 'follow_up', params: ['شهد'] } })).status, 200);
  await new Promise((x) => setTimeout(x, 30)); assert.equal(sent[0].body.template.name, 'follow_up');
});
run('الاتصال قطع: ما بتتبعتش مرتين لوحدها، و429 بتتعاد', async ({ msg, admin, answers, sent, q, go, tick }) => {
  await msg('هاي'); answers.push('drop');
  await admin('POST', '/api/tickets/1001/reply', { body: 'أهلاً' }); await new Promise((x) => setTimeout(x, 30));
  go(10 * MIN); await tick(); assert.equal(sent.length, 1); assert.equal(q("SELECT delivery d FROM messages WHERE kind = 'out'").get().d, 'unknown');
  answers.push(new Response('{}', { status: 429 }));
  await admin('POST', '/api/tickets/1001/reply', { body: 'تاني' }); await new Promise((x) => setTimeout(x, 30));
  go(MIN); await tick(); assert.equal(sent.length, 3); assert.equal(q("SELECT delivery d FROM messages WHERE kind = 'out' ORDER BY id DESC").get().d, 'sent');
});
run('ميعاد الرد من أول رسالة، والمهلة بتقف واحنا مستنيين العميل', async ({ msg, admin, go, T, tick }) => {
  await msg('1'); const due = T().reply_due; go(30 * MIN); await msg('2');
  assert.equal(T().reply_due, due); assert.equal(due, T0 + 120 * MIN);
  await admin('PATCH', '/api/tickets/1001', { status: 'pending' }); assert.equal(T().resolve_left, 1410);
  go(5 * 60 * MIN); await msg('3');
  assert.equal(T().status, 'open'); assert.equal(T().resolve_due, T0 + 330 * MIN + 1410 * MIN);
  go(121 * MIN); await tick(); assert.equal(T().reply_late, 1);
});
run('تغيير الأهمية بيحسب الوقت اللي فات', async ({ msg, admin, go, T }) => {
  await msg('1'); go(10 * MIN); await admin('PATCH', '/api/tickets/1001', { priority: 'urgent' });
  assert.equal(T().reply_due, T0 + 15 * MIN); assert.equal(T().resolve_due, T0 + 240 * MIN);
});
run('التذكرة المحلولة بترجع تفتح، والقديمة بتبدأ واحدة جديدة', async ({ msg, admin, go, q, T }) => {
  await msg('1'); await admin('PATCH', '/api/tickets/1001', { status: 'solved' }); go(DAY); await msg('لسه');
  assert.equal(T().status, 'open'); assert.equal(T().reopened, 1);
  await admin('PATCH', '/api/tickets/1001', { status: 'solved' }); go(4 * DAY); await msg('حاجة تانية');
  assert.equal(q('SELECT COUNT(*) n FROM tickets').get().n, 2);
});
run('التوزيع على الأقل شغل والمتاح بس', async ({ msg, q, login }) => {
  await msg('1', '966500000001'); await msg('2', '966500000002');
  assert.deepEqual(q('SELECT DISTINCT assignee_id a FROM tickets').all().length, 2);
  const s = await login('agent@x.co'); await s('POST', '/api/me/available', { on: false });
  await msg('3', '966500000003'); await msg('4', '966500000004');
  assert.equal(q("SELECT COUNT(*) n FROM tickets t JOIN users u ON u.id = t.assignee_id WHERE u.name = 'كريم'").get().n, 3);
});
run('كل شركة بياناتها لوحدها', async ({ app, msg, login, q }) => {
  await msg('سر');
  app.locals.newCompany({ company: 'تانية', name: 'ب', email: 'b@x.co', password: 'password1' });
  const b = await login('b@x.co'), m = q('SELECT id FROM messages LIMIT 1').get().id;
  for (const p of ['/api/tickets/1001', '/api/customers/1', `/api/messages/${m}/media`]) assert.equal((await b('GET', p)).status, 404);
  assert.equal((await b('GET', '/api/tickets?view=open')).d.rows.length, 0); assert.equal((await b('GET', '/api/search?q=شهد')).d.customers.length, 0);
  assert.equal((await b('PUT', '/api/users/1', { name: 'x', email: 'z@x.co', role: 'agent' })).status, 404);
  assert.equal((await b('POST', '/api/rules', { name: 'r', event: 'created', conditions: [], actions: [{ do: 'assignee_id', value: 1 }] })).status, 400);
});
run('الصلاحيات: المشاهد ملاحظات بس، والموظف من غير إعدادات', async ({ msg, login }) => {
  await msg('1'); const l = await login('light@x.co'), a = await login('agent@x.co');
  assert.equal((await l('POST', '/api/tickets/1001/reply', { body: 'x' })).status, 403); assert.equal((await l('POST', '/api/tickets/1001/note', { body: 'x' })).status, 200);
  for (const p of ['/api/settings', '/api/rules', '/api/reports']) assert.equal((await a('GET', p)).status, 403);
});
run('إعداد "كل موظف فرقه بس" بيتطبق على الفتح والبحث', async ({ msg, admin, login, q }) => {
  await admin('PUT', '/api/settings', { agents_see: 'group' }); await msg('سؤال');
  const own = q('SELECT u.email FROM tickets t JOIN users u ON u.id = t.assignee_id').get().email, other = await login(own === 'agent@x.co' ? 'agent2@x.co' : 'agent@x.co');
  assert.equal((await other('GET', '/api/tickets/1001')).status, 404); assert.equal((await other('GET', '/api/search?q=سؤال')).d.tickets.length, 0);
  assert.equal((await (await login(own))('GET', '/api/tickets/1001')).status, 200);
});
run('الأتمتة: شرط بالكلام، ورد آلي واحد في الساعة', async ({ msg, admin, T, q }) => {
  const r = await admin('POST', '/api/rules', { name: 'استرجاع', event: 'created', conditions: [{ field: 'text', op: 'has', value: ['إسترجاع'] }], actions: [{ do: 'priority', value: 'high' }, { do: 'tag', value: 'استرجاع' }] });
  assert.equal(r.status, 200);
  await admin('POST', '/api/rules', { name: 'رد', event: 'customer_replied', conditions: [], actions: [{ do: 'reply', value: 'وصلتنا رسالتك' }] });
  await msg('عايزة استرجاع المبلغ'); assert.equal(T().priority, 'high'); assert.deepEqual(JSON.parse(T().tags), ['استرجاع']);
  await msg('ألو'); await msg('ألو؟'); assert.equal(q("SELECT COUNT(*) n FROM messages WHERE kind = 'out'").get().n, 1);
  assert.notEqual(T().reply_due, null); // الرد الآلي ما بيوقفش ميعاد الرد
});
run('قاعدة الانتظار بتشتغل مرة واحدة', async ({ msg, admin, go, tick, q }) => {
  await admin('POST', '/api/rules', { name: 'تنبيه', event: 'waiting', after_min: 60, conditions: [], actions: [{ do: 'note', value: 'بقالها ساعة' }] });
  await msg('1'); go(61 * MIN); await tick(); go(MIN); await tick();
  assert.equal(q("SELECT COUNT(*) n FROM messages WHERE kind = 'note'").get().n, 1);
});
run('رد وانت مش شايف آخر رسالة بيتوقف', async ({ msg, admin }) => {
  await msg('1'); const seen = (await admin('GET', '/api/tickets/1001')).d.messages.filter((m) => m.kind === 'in').at(-1).id; await msg('2');
  assert.equal((await admin('POST', '/api/tickets/1001/reply', { body: 'x', seen })).status, 409);
});
run('الدمج لنفس العميل بس، والرسايل بتتنقل', async ({ admin, q }) => {
  const mk = async (name, phone) => (await admin('POST', '/api/tickets', { name, phone, subject: 'شكوى' })).d.number;
  const a = await mk('أ', '0501111111'), b = await mk('أ', '0501111111'), c = await mk('ب', '0502222222');
  assert.equal((await admin('POST', `/api/tickets/${a}/merge`, { into: c })).status, 400);
  assert.equal((await admin('POST', `/api/tickets/${b}/merge`, { into: a })).status, 200);
  const r = await admin('GET', `/api/tickets/${a}`); assert.equal(r.d.messages.filter((m) => m.kind === 'in').length, 2);
  assert.equal((await admin('PATCH', `/api/tickets/${b}`, { status: 'open' })).status, 400); assert.equal(q('SELECT COUNT(*) n FROM customers').get().n, 2);
});
run('شات الموقع: الزائر يشوف كلامه بس، والرقم المكتوب ما يفتحش ملف حد', async ({ msg, http, admin, q }) => {
  await msg('خاص', '966552108834');
  const key = q("SELECT public_key k FROM channels WHERE kind = 'web'").get().k;
  const a = await http('POST', `/api/chat/${key}`, { name: 'منتحل', phone: '0552108834', body: 'أنا شهد' });
  assert.equal(a.d.messages.length, 1); assert.equal(q('SELECT COUNT(*) n FROM customers').get().n, 2);
  assert.equal((await http('GET', `/api/chat/${key}`)).d.messages.length, 0);
  await admin('POST', '/api/tickets/1002/note', { body: 'سري' }); await admin('POST', '/api/tickets/1002/reply', { body: 'أهلاً' });
  const m = (await http('GET', `/api/chat/${key}`, undefined, { 'x-visitor': a.d.token })).d.messages;
  assert.deepEqual(m.map((x) => x.body), ['أنا شهد', 'أهلاً']);
});
run('التقييم بعد الحل، وبرابط سري', async ({ msg, admin, http, T, q }) => {
  await msg('1'); await admin('PATCH', '/api/tickets/1001', { status: 'solved' });
  assert.match(q("SELECT body FROM messages WHERE kind = 'out'").get().body, /s\.test\/rate\//);
  assert.equal((await http('POST', `/api/rate/${T().rate_token}`, { rating: 5, note: 'ممتاز' })).status, 200); assert.equal(T().rating, 5);
  assert.equal((await http('POST', `/api/rate/${'0'.repeat(32)}`, { rating: 5 })).status, 404);
  assert.equal((await admin('GET', '/api/tickets/1001')).d.rate_token, undefined);
});
run('موظف مشي: شغله بيرجع للطابور ودخوله بيقفل', async ({ msg, admin, login, q }) => {
  await msg('1'); const u = q('SELECT u.* FROM users u JOIN tickets t ON t.assignee_id = u.id').get(), s = await login(u.email);
  await admin('PUT', `/api/users/${u.id}`, { name: u.name, email: u.email, role: 'agent', active: false });
  assert.equal((await s('GET', '/api/me')).status, 401); assert.equal(q('SELECT assignee_id a FROM tickets').get().a, null);
  assert.equal((await admin('PUT', '/api/users/1', { name: 'م', email: 'a@x.co', role: 'agent' })).status, 400);
});
run('اقتراح الرد من المقالات، والمسودة ما بتظهرش للعميل', async ({ msg, admin, http, q }) => {
  await admin('POST', '/api/articles', { title: 'الاستبدال خلال 14 يوم', body: 'نستبدل المنتج التالف مجاناً', reply: 'نستبدلها لك', status: 'public' });
  await admin('POST', '/api/articles', { title: 'استبدال داخلي', body: 'سر', status: 'draft' });
  await msg('عايزه استبدال السماعة'); assert.deepEqual((await admin('GET', '/api/tickets/1001')).d.suggestions.map((s) => s.reply), ['نستبدلها لك']);
  assert.equal((await http('GET', `/api/help/${q('SELECT slug s FROM companies').get().s}`)).d.articles.length, 1);
});
run('طلب من موقع تاني من غير JSON مرفوض، والتقارير بتحسب', async ({ msg, http, admin }) => {
  assert.equal((await http('POST', '/api/login', 'a=1', { 'Content-Type': 'text/plain' })).status, 400);
  await msg('1'); await admin('POST', '/api/tickets/1001/reply', { body: 'أهلاً', status: 'solved' });
  const r = (await admin('GET', '/api/reports?days=7')).d; assert.equal(r.now.created, 1); assert.equal(r.now.solved, 1); assert.equal(r.now.on_time, 1);
});
run('طلبات المتجر: بالمفتاح بس، والاستبدال مرة واحدة ولنفس العميل', async ({ msg, admin, http }) => {
  await msg('التالف'); const { key } = (await admin('POST', '/api/api-key', {})).d;
  const o = { phone: '0552108834', ref: '4402', title: 'سماعة', status: 'delivered' }, H1 = { Authorization: `Bearer ${key}` };
  assert.equal((await http('POST', '/api/v1/orders', o)).status, 401); assert.equal((await http('POST', '/api/v1/orders', o, H1)).status, 200); await http('POST', '/api/v1/orders', o, H1);
  assert.equal((await http('POST', '/api/v1/orders', { ...o, image: 'javascript:1' }, H1)).status, 400);
  await http('POST', '/api/v1/orders', { ...o, phone: '0500000009', ref: '9' }, H1);
  const c = (await admin('GET', '/api/tickets/1001')).d.customer; assert.equal(c.orders.length, 1);
  const go = (id) => admin('POST', '/api/tickets/1001/exchange', { order_id: id });
  assert.equal((await go(c.orders[0].id)).status, 200); assert.equal((await go(c.orders[0].id)).status, 400); assert.equal((await go(c.orders[0].id + 1)).status, 400);
});
