const test = require('node:test');
const assert = require('node:assert/strict');
const { run, MIN, DAY } = require('./setup');
const mail = require('../lib/mail');
const net = require('../lib/net');
const More = require('../lib/more');
const wait = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const putFile = (base, path, data, name, headers) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name), ...headers }, body: data }).then(async (r) => ({ status: r.status, d: await r.json() }));

run('نوع التذكرة: مواعيده وخاناته، والخانة المطلوبة بتمنع الحل', async ({ msg, admin, T, q }) => {
  const f = (await admin('POST', '/api/fields', { target: 'ticket', name: 'رقم الطلب', kind: 'text', required: true })).d.id, s = (await admin('POST', '/api/fields', { target: 'ticket', name: 'السبب', kind: 'select', options: ['تالف', 'مقاس'] })).d.id;
  const y = (await admin('POST', '/api/types', { name: 'استبدال', color: '#a02d1f', fields: [f, s], sla: { first: 10, next: 10, resolve: 60 } })).d.id;
  await msg('عايز استبدال'); const t0 = T().created_at;
  assert.equal((await admin('PATCH', '/api/tickets/1001', { type_id: y })).status, 200); assert.equal(T().reply_due, t0 + 10 * MIN); assert.equal(T().resolve_due, t0 + 60 * MIN);
  const r = await admin('PATCH', '/api/tickets/1001', { status: 'solved' }); assert.equal(r.status, 400); assert.match(r.d.error, /رقم الطلب/);
  assert.equal((await admin('PATCH', '/api/tickets/1001', { fields: { [s]: 'مش موجود' } })).status, 400);
  await admin('PATCH', '/api/tickets/1001', { fields: { [f]: '4402', [s]: 'تالف' } }); assert.equal((await admin('PATCH', '/api/tickets/1001', { status: 'solved' })).status, 200);
  await admin('DELETE', `/api/fields/${s}`, {}); assert.deepEqual(JSON.parse(T().fields), { [f]: '4402' }); assert.deepEqual(JSON.parse(q('SELECT fields f FROM types').get().f), [f]);
  await admin('POST', '/api/rules', { name: 'ق', event: 'created', conditions: [], actions: [{ do: 'type_id', value: y }] }); assert.equal((await admin('DELETE', `/api/types/${y}`, {})).status, 400);
});
run('حالة باسم الشركة بتمشي على حالتها الأصلية', async ({ msg, admin, T }) => {
  const s = (await admin('POST', '/api/statuses', { name: 'عند المخزن', base: 'pending', color: '#7a4b12' })).d.id; await msg('1');
  await admin('PATCH', '/api/tickets/1001', { status_id: s }); assert.equal(T().status, 'pending'); assert.equal(T().status_id, s); assert.equal(T().reply_due, null);
  await msg('2'); assert.equal(T().status, 'open'); assert.equal(T().status_id, null);
});
run('القوايم المحفوظة: الخاصة لصاحبها، والمشتركة بيعملها المدير', async ({ msg, admin, login }) => {
  const a = await login('agent@x.co'), b = await login('agent2@x.co'); await msg('1');
  const v = (await a('POST', '/api/views', { name: 'واتساب', filters: { source: ['whatsapp'] } })).d.id;
  assert.equal((await a('GET', `/api/tickets?saved=${v}`)).d.rows.length, 1); assert.equal((await b('GET', '/api/me')).d.views.length, 0); assert.equal((await b('DELETE', `/api/views/${v}`, {})).status, 404);
  assert.equal((await a('POST', '/api/views', { name: 'x', shared: true, filters: { vip: true } })).status, 403);
  await admin('POST', '/api/views', { name: 'المهمين', shared: true, filters: { vip: true } }); assert.equal((await b('GET', '/api/me')).d.views.length, 1);
  assert.equal((await a('POST', '/api/views', { name: 'x', filters: { source: ["x' OR 1"] } })).status, 400);
});
run('الصلاحيات بتتفتح وتتقفل، والأرقام بتستخبى في كل مكان', async ({ msg, admin, login }) => {
  await msg('1'); const a = await login('agent@x.co'); assert.equal((await a('GET', '/api/reports')).status, 403);
  await admin('PUT', '/api/settings', { perms: { agent: ['reports'], manager: [], light: [] } });
  assert.equal((await a('GET', '/api/reports')).status, 200); assert.equal((await a('POST', '/api/tickets/bulk', { numbers: [1001], priority: 'high' })).status, 403);
  for (const p of ['/api/tickets/1001', '/api/customers', '/api/customers/1']) { const r = await a('GET', p); assert.equal(r.status, 200); assert.ok(!JSON.stringify(r.d).includes('966552108834'), p); }
  assert.equal((await admin('PUT', '/api/settings', { perms: { agent: [], manager: [], light: ['reports'] } })).status, 400);
});
run('التأجيل: بتستخبى وترجع في ميعادها أو لما العميل يكتب', async ({ msg, admin, go, now, tick, T, q }) => {
  await msg('1'); await admin('POST', '/api/tickets/1001/take', {}); const n = async () => (await admin('GET', '/api/tickets?view=open')).d.rows.length;
  await admin('POST', '/api/tickets/1001/snooze', { until: now() + 30 * MIN }); assert.equal(await n(), 0); go(31 * MIN); await tick(); assert.equal(await n(), 1);
  await admin('POST', '/api/tickets/1001/snooze', { until: now() + DAY }); await msg('2'); assert.equal(T().snooze_until, null); assert.ok(q("SELECT 1 FROM alerts WHERE kind = 'awake'").get());
  await admin('POST', '/api/tickets/1001/snooze', { until: now() + DAY }); go(5 * 60 * MIN); assert.equal(await n(), 1); // اتأخرت، فما ينفعش تفضل مستخبية
});
run('الرد المتجدول: بيتبعت مرة، وبيتلغي لو العميل كتب', async ({ msg, admin, go, now, tick, q, sent }) => {
  await msg('1'); assert.equal((await admin('POST', '/api/tickets/1001/schedule', { body: 'بكرة', at: now() + 25 * 60 * MIN })).status, 400);
  await admin('POST', '/api/tickets/1001/schedule', { body: 'أهلاً', at: now() + 60 * MIN }); go(61 * MIN); await tick(); await tick(); await wait(); assert.equal(sent.filter((x) => x.body.text?.body === 'أهلاً').length, 1);
  await admin('POST', '/api/tickets/1001/schedule', { body: 'تاني', at: now() + 60 * MIN }); await msg('استنوا'); go(61 * MIN); await tick(); await wait(); assert.equal(sent.length, 1); assert.equal(q("SELECT state s FROM scheduled ORDER BY id DESC").get().s, 'cancelled');
});
run('الموافقة: محدش يوافق لنفسه، والقرار مرة واحدة', async ({ msg, admin, login }) => {
  await msg('1'); const a = await login('agent@x.co'), b = await login('agent2@x.co');
  await a('POST', '/api/tickets/1001/approvals', { kind: 'استرجاع مبلغ', amount: '100', reason: 'تالف' }); assert.equal((await b('POST', '/api/approvals/1', { yes: true })).status, 403);
  assert.equal((await admin('GET', '/api/alerts')).d[0].kind, 'approval'); assert.equal((await admin('POST', '/api/approvals/1', { yes: true })).status, 200); assert.equal((await admin('POST', '/api/approvals/1', { yes: false })).status, 409);
  await admin('POST', '/api/tickets/1001/approvals', { kind: 'استرجاع مبلغ', reason: 'x' }); assert.equal((await admin('POST', '/api/approvals/2', { yes: true })).status, 400);
});
run('العطل العام: رد واحد يوصل لكل المربوطين ويقفلهم', async ({ msg, admin, sent, q }) => {
  await msg('1', '966500000001'); await msg('2', '966500000002'); await msg('3', '966500000003'); const i = (await admin('POST', '/api/incidents', { title: 'الدفع واقف' })).d.id;
  await admin('POST', '/api/tickets/bulk', { numbers: [1001, 1002], incident_id: i }); const r = await admin('POST', `/api/incidents/${i}/reply`, { body: 'اتحلت', solve: true }); await wait();
  assert.deepEqual(r.d, { sent: 2, missed: [] }); assert.deepEqual(sent.map((x) => x.body.to), ['966500000001', '966500000002']); assert.equal(q("SELECT COUNT(*) n FROM tickets WHERE status = 'solved'").get().n, 2);
  assert.equal((await admin('POST', `/api/incidents/${i}/reply`, { body: 'x' })).status, 400);
});
run('المهام والتنبيه بالاسم', async ({ msg, admin, login, q, go, now, tick }) => {
  await msg('1'); const a = await login('agent@x.co'), sara = q("SELECT id FROM users WHERE email = 'agent@x.co'").get().id;
  await admin('POST', '/api/tickets/1001/tasks', { title: 'كلم المخزن', user_id: sara, due_at: now() + MIN }); await admin('POST', '/api/tickets/1001/note', { body: '@سارة بصي هنا' }); go(2 * MIN); await tick(); await tick();
  const k = (await a('GET', '/api/alerts')).d.map((x) => x.kind); assert.ok(k.includes('mention')); assert.ok(k.includes('task')); assert.equal(k.filter((x) => x === 'task_due').length, 1);
  assert.equal((await a('GET', '/api/desk')).d.tasks.length, 1); assert.equal((await a('POST', '/api/tasks/1/done', { on: true })).status, 200);
});
run('الملفات: النوع من المحتوى، وواتساب بيترفعله الملف الأول', async ({ app, admin, msg, sent, answers, q }) => {
  await msg('1'); const server = app.listen(0); await new Promise((r) => server.once('listening', r)); const base = `http://127.0.0.1:${server.address().port}`, r0 = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'a@x.co', password: 'password1' }) }), h = { cookie: r0.headers.get('set-cookie').split(';')[0] };
  assert.equal((await putFile(base, '/api/files', PNG, 'x.png', {})).status, 401); assert.equal((await putFile(base, '/api/files', Buffer.from('<script>alert(1)</script>'), 'x.png', h)).status, 400);
  const f = await putFile(base, '/api/files', PNG, 'فاتورة.png', h); assert.equal(f.d.type, 'image');
  answers.push(new Response('{"id":"media9"}')); await admin('POST', '/api/tickets/1001/reply', { body: 'اتفضل', file: f.d.id }); await wait();
  assert.match(sent[0].url, /\/media$/); assert.deepEqual(sent[1].body.image, { id: 'media9', caption: 'اتفضل' });
  app.locals.newCompany({ company: 'تانية', name: 'ب', email: 'b@x.co', password: 'password1' });
  const o = q('SELECT id FROM files').get().id, r1 = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'b@x.co', password: 'password1' }) }), h2 = { cookie: r1.headers.get('set-cookie').split(';')[0], 'Content-Type': 'application/json' };
  assert.equal((await fetch(`${base}/api/settings`, { method: 'PUT', headers: h2, body: JSON.stringify({ brand: { color: '#112233', rail: '#112233', logo: f.d.token } }) })).status, 400); assert.ok(o);
  const s = await fetch(`${base}/f/${f.d.token}`); assert.equal(s.headers.get('content-type'), 'image/png'); assert.match(s.headers.get('content-security-policy'), /sandbox/); server.close();
});
run('البوت: النوع من الزرار، وحالة الطلب برقمه وآخر 4 أرقام', async ({ http, admin, q, T, cid, E }) => {
  const key = q("SELECT public_key k FROM channels WHERE kind = 'web'").get().k, y = (await admin('POST', '/api/types', { name: 'شحن', color: '#112233' })).d.id;
  E.order(cid, { phone: '0552108834', ref: '4402', title: 'سماعة', status: 'shipped' });
  assert.equal((await admin('PUT', '/api/settings', { bot: { on: true, greeting: 'أهلاً', items: [{ label: 'الشحن', do: 'menu', items: [{ label: 'فين طلبي', do: 'order' }, { label: 'موظف', do: 'human', type_id: y }] }] } })).status, 200);
  const c = (await http('GET', `/api/chat/${key}`)).d; assert.equal(c.bot.items[0].items[1].label, 'موظف'); assert.ok(!JSON.stringify(c.bot).includes('type_id'));
  assert.equal((await http('POST', `/api/chat/${key}/bot`, { path: [0, 0], ref: '4402', last4: '0000' })).status, 404); assert.equal((await http('POST', `/api/chat/${key}/bot`, { path: [0, 0], ref: '٤٤٠٢', last4: '8834' })).d.status, 'shipped');
  await http('POST', `/api/chat/${key}`, { name: 'ز', body: 'فين الشحنة', path: [0, 1] }); assert.equal(T().type_id, y); assert.equal((await http('POST', `/api/chat/${key}/bot`, { path: [5] })).status, 400);
});
const eml = (o) => `From: ${o.from}\r\nTo: help@shop.co\r\nSubject: ${o.subject || 'Order'}\r\nMessage-ID: ${o.id}\r\n${o.reply ? `In-Reply-To: ${o.reply}\r\n` : ''}${o.extra || ''}Content-Type: text/plain; charset=utf-8\r\n\r\n${o.body}\r\n`;
const out = []; let fail = null;
run('الإيميل: التكملة لنفس العميل بس، والردود الآلية بتتساب، وما بتتكررش', async ({ app, admin, q, T }) => {
  assert.equal((await admin('POST', '/api/channels/email', { name: 'خدمة المتجر', address: 'help@shop.co', pass: 'p', imap_host: 'imap.shop.co', smtp_host: 'smtp.shop.co' })).status, 200);
  const ch = q("SELECT * FROM channels WHERE kind = 'email'").get(), get = (o) => app.locals.M.receive(ch, eml(o)), n = () => q('SELECT COUNT(*) n FROM tickets').get().n; assert.ok(!ch.secret.includes('smtp'));
  await get({ from: 'Mona <mona@a.co>', id: '<1@a.co>', body: 'فين الطلب؟' }); await get({ from: 'Mona <mona@a.co>', id: '<1@a.co>', body: 'فين الطلب؟' }); assert.equal(n(), 1);
  await admin('POST', '/api/tickets/1001/reply', { body: 'في الطريق' }); await wait(); assert.equal(out[0].to.address, 'mona@a.co'); assert.equal(out[0].inReplyTo, '<1@a.co>');
  await get({ from: 'Mona <mona@a.co>', id: '<2@a.co>', reply: out[0].messageId, body: 'شكراً\r\n\r\nOn Thu, 24 Dec 2026 Shop wrote:\r\n> في الطريق' }); assert.equal(n(), 1); assert.equal(q("SELECT body b FROM messages WHERE kind = 'in' ORDER BY id DESC").get().b, 'شكراً');
  await get({ from: 'x@evil.co', id: '<3@e.co>', reply: out[0].messageId, body: 'دخلت؟' }); assert.equal(n(), 2); await get({ from: 'Mona <mona@a.co>', id: '<4@a.co>', subject: 'Other', body: 'موضوع تاني' }); assert.equal(n(), 3);
  await get({ from: 'r@a.co', id: '<5@a.co>', extra: 'Auto-Submitted: auto-replied\r\n', body: 'إجازة' }); await get({ from: 'help@shop.co', id: '<6@a.co>', body: 'نفسنا' }); assert.equal(n(), 3);
  fail = Object.assign(new Error('x'), { code: 'ESOCKET' }); await admin('POST', '/api/tickets/1001/reply', { body: 'تاني' }); await wait(); assert.equal(q("SELECT delivery d FROM messages WHERE kind = 'out' ORDER BY id DESC").get().d, 'unknown'); fail = null; void T;
}, { app: { transport: { sendMail: async (m) => { if (fail) throw fail; out.push(m); } } } });
test('الإيميل: قص الكلام القديم والـ HTML، والشبكة الداخلية ممنوعة', async () => {
  assert.equal(mail.fresh('تمام\n\n-----Original Message-----\nقديم'), 'تمام'); assert.equal(mail.plain('<style>x</style><p>أهلاً</p>&lt;b&gt;').trim(), 'أهلاً\n<b>');
  const t = Date.now(); mail.plain('<'.repeat(4e5)); mail.fresh(`On ${'a '.repeat(2e5)}`); assert.ok(Date.now() - t < 3000);
  for (const ip of ['127.0.0.1', '10.1.1.1', '172.17.0.2', '192.168.1.1', '169.254.169.254', '::1', '::ffff:10.0.0.1', 'fd00::1']) assert.equal(net.isPrivate(ip), true, ip); assert.equal(net.isPrivate('8.8.8.8'), false);
  await assert.rejects(net.publicIp('localhost'));
});
const posts = [];
run('الربط ببرامج تانية: توقيع، وإعادة لو وقع', async ({ app, q, msg, tick, go }) => {
  const U = require('../lib/util'), { SECRET } = require('./setup'); q("INSERT INTO hooks (company_id, url, events, secret) VALUES (1,'https://x.co/h','[\"ticket.created\"]',?)").run(U.seal('k', SECRET));
  await msg('1'); await wait(); assert.equal(posts.length, 1); await tick(); assert.equal(posts.length, 1); go(5 * MIN); await tick(); assert.equal(posts.length, 2); assert.equal(posts[0].b, posts[1].b);
  assert.equal(posts[0].h['X-Signature'], `sha256=${U.crypto.createHmac('sha256', 'k').update(posts[0].b).digest('hex')}`); go(DAY); await tick(); assert.equal(posts.length, 2); void app;
}, { app: { post: async (u, b, h) => { posts.push({ b, h }); return posts.length > 1 ? 200 : 500; } } });
run('البداية الجاهزة بتضيف مرة واحدة، والبوت مقفول لحد ما يتراجع', async ({ admin, msg, q, T }) => {
  for (const p of (await admin('GET', '/api/packs')).d) assert.equal((await admin('POST', `/api/packs/${p.key}`, {})).status, 200, p.key); const n = q('SELECT COUNT(*) n FROM types').get().n;
  assert.deepEqual((await admin('POST', '/api/packs/clinic', {})).d, { fields: 0, types: 0, macros: 0, rules: 0, articles: 0 }); assert.equal(q('SELECT COUNT(*) n FROM types').get().n, n);
  const s = (await admin('GET', '/api/settings')).d; assert.equal(s.cfg.bot.on, false); assert.equal((await admin('PUT', '/api/settings', { bot: { ...s.cfg.bot, on: true } })).status, 200);
  await msg('عايز أحجز ميعاد أسنان'); assert.ok(T().type_id);
});
run('التصدير والاستيراد: من غير معادلات إكسل، والمعاينة ما بتحفظش', async ({ admin, msg, q, login }) => {
  await msg('=HYPERLINK("http://x")'); const a = await login('agent@x.co'); assert.equal((await a('GET', '/api/export/tickets')).status, 403); assert.match((await admin('GET', '/api/export/tickets')).d, /"'=HYPERLINK/);
  const csv = 'الاسم,الموبايل,الإيميل,تصنيفات\nعلي,0501234567,,جملة\n"منى, أحمد",,mona@a.co,\nغلط,12,,\nعلي,0501234567,,'; assert.deepEqual((await admin('POST', '/api/import/customers', { csv })).d, { new: 2, old: 1, bad: [4] }); assert.equal(q('SELECT COUNT(*) n FROM customers').get().n, 1);
  await admin('POST', '/api/import/customers', { csv, go: true }); assert.equal(q('SELECT COUNT(*) n FROM customers').get().n, 3); assert.equal(More.parseCsv('a;b\n1;"x;y"')[1][1], 'x;y');
});
run('دمج عميلين، والحظر بيوقف التذاكر الجديدة', async ({ admin, msg, q }) => {
  await msg('1', '966500000001'); await msg('2', '966500000002'); await admin('PATCH', '/api/customers/1', { vip: true, labels: ['جملة'] }); assert.equal((await admin('POST', '/api/customers/1/merge', { into: 2 })).status, 200);
  const c = (await admin('GET', '/api/customers/2')).d; assert.equal(c.tickets.length, 2); assert.equal(c.contacts.length, 2); assert.equal(c.vip, true); await admin('PATCH', '/api/customers/2', { blocked: true }); await msg('3', '966500000002'); assert.equal(q("SELECT COUNT(*) n FROM messages WHERE kind = 'in'").get().n, 2);
});
run('مراجعة الجودة والمتابعة والتقييم بأسباب', async ({ admin, msg, login, http, q, T }) => {
  await msg('1'); const a = await login('agent@x.co'); await a('POST', '/api/tickets/1001/reply', { body: 'أهلاً' }); const s = q("SELECT id FROM users WHERE email = 'agent@x.co'").get().id; await admin('PATCH', '/api/tickets/1001', { assignee_id: s });
  assert.equal((await a('POST', '/api/tickets/1001/review', { scores: [5, 5, 5, 5] })).status, 403); assert.equal((await admin('POST', '/api/tickets/1001/review', { scores: [5, 5, 5, 0] })).status, 400); assert.equal((await admin('POST', '/api/tickets/1001/review', { scores: [5, 5, 5, 3] })).d.score, 84);
  const url = (await a('GET', '/api/tickets/1001/track')).d.url, tr = await http('GET', `/api/track/${url.split('/').pop()}`); assert.equal(tr.d.last.body, 'أهلاً'); assert.ok(!('messages' in tr.d));
  await admin('PATCH', '/api/tickets/1001', { status: 'solved' }); await http('POST', `/api/rate/${T().rate_token}`, { rating: 2, why: ['التأخير في الرد', 'مزوّر'] }); assert.deepEqual(JSON.parse(T().rating_why), ['التأخير في الرد']);
  const r = (await admin('GET', '/api/reports?days=7')).d; assert.equal(r.quality[0].score, 84); assert.equal(r.heat.flat().reduce((x, y) => x + y), 1);
});
