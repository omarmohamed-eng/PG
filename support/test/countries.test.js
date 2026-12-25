const test = require('node:test'), assert = require('node:assert/strict');
const U = require('../lib/util'), C = require('../lib/countries'), H = require('../lib/hours'), { open } = require('../db'), { createApp } = require('../server'), { run, setup } = require('./setup');

test('الرقم بيتظبط على البلد، والموبايل الواضح من البلد التانية بياخد مفتاحه', () => {
  for (const [s, c, want] of [
    ['0552108834', 'SA', '966552108834'], ['552108834', 'SA', '966552108834'], ['+966 055 210 8834', 'EG', '966552108834'], ['٠٥٥٢١٠٨٨٣٤', 'SA', '966552108834'],
    ['01052108834', 'EG', '201052108834'], ['1052108834', 'EG', '201052108834'], ['01052108834', 'SA', '201052108834'], ['0020 105 210 8834', 'SA', '201052108834'], ['+20 01052108834', 'EG', '201052108834'],
    ['0112345678', 'SA', '966112345678'], ['0502212345', 'EG', '20502212345'], ['971501234567', 'SA', '971501234567'], ['12', 'EG', ''],
  ]) assert.equal(U.phone(s, c), want, `${s} ${c}`);
});

test('العملة بتتكتب لوحدها لو المبلغ رقم بس', () => {
  assert.equal(C.money('80', 'SA'), '80 ر.س'); assert.equal(C.money('1,250', 'EG'), '1,250 ج.م'); assert.equal(C.money('50 دولار', 'EG'), '50 دولار'); assert.equal(C.money('', 'EG'), ''); assert.equal(C.money(undefined, 'SA'), '');
});

test('الإجازات الثابتة للسنة الجاية بس', () => {
  assert.deepEqual(C.holidays('SA', '2026-12-25'), ['2027-02-22', '2027-09-23']); assert.deepEqual(C.holidays('SA', '2026-02-22'), ['2026-02-22', '2026-09-23']); assert.equal(C.holidays('EG', '2026-12-25').length, 7);
});

test('مواعيد الرد في مصر بتمشي مع التوقيت الصيفي', () => {
  const h = { tz: 'Africa/Cairo', week: { 0: [['09:00', '17:00']] }, holidays: [] };
  assert.equal(new Date(H.add(Date.parse('2026-01-04T05:00:00Z'), 60, h)).toISOString(), '2026-01-04T08:00:00.000Z');
  assert.equal(new Date(H.add(Date.parse('2026-07-05T05:00:00Z'), 60, h)).toISOString(), '2026-07-05T07:00:00.000Z');
});

run('تغيير بلد الشركة بيغيّر التوقيت والعملة ومفتاح الرقم، والقديم بيفضل', async ({ admin, http, q }) => {
  const key = q("SELECT public_key FROM channels WHERE kind = 'web'").get().public_key;
  const add = (name, phone, more = {}) => admin('POST', '/api/tickets', { name, phone, subject: 'س', ...more });
  await add('قديم', '0552108834');
  assert.equal((await admin('PUT', '/api/settings', { country: 'XX' })).status, 400);
  assert.equal((await admin('PUT', '/api/settings', { country: 'EG' })).status, 200);
  const me = (await admin('GET', '/api/me')).d.company; assert.deepEqual([me.country, me.currency, me.tz], ['EG', 'ج.م', 'Africa/Cairo']);
  assert.equal((await admin('GET', '/api/settings')).d.fixed_holidays.length, 7);
  await add('جديد', '01052108834'); await add('سعودي', '0541234567', { phone_country: 'SA' });
  assert.deepEqual(q("SELECT value FROM identities WHERE kind = 'whatsapp' ORDER BY customer_id").all().map((x) => x.value), ['966552108834', '201052108834', '966541234567']);
  await admin('POST', '/api/tickets/1002/approvals', { kind: 'كوبون تعويض', amount: '300', reason: 'تأخير' }); assert.equal(q('SELECT amount FROM approvals').get().amount, '300 ج.م');
  await http('POST', `/api/chat/${key}`, { name: 'زائر', phone: '0541234567', phone_country: 'SA', body: 'مرحبا' });
  assert.ok(q("SELECT fields FROM customers WHERE name = 'زائر'").get().fields.includes('966541234567'));
  assert.equal((await http('GET', `/api/chat/${key}`)).d.look.country, 'EG');
});

run('توقيت اختاره صاحب الشركة بنفسه ما بيتغيرش مع البلد', async ({ admin }) => {
  await admin('PUT', '/api/settings', { hours: { tz: 'Asia/Dubai', always: true } }); await admin('PUT', '/api/settings', { country: 'EG' });
  assert.equal((await admin('GET', '/api/me')).d.company.tz, 'Asia/Dubai');
});

run('البداية الجاهزة بكلام البلد', async ({ admin, q }) => {
  await admin('POST', '/api/packs/store'); assert.ok(JSON.parse(q('SELECT settings FROM companies').get().settings).bot.items.some((x) => x.label === 'وين طلبي؟'));
  const b = await setup(); try { await b.admin('PUT', '/api/settings', { country: 'EG' }); await b.admin('POST', '/api/packs/store'); assert.ok(JSON.parse(b.q('SELECT settings FROM companies').get().settings).bot.items.some((x) => x.label === 'فين طلبي؟')); } finally { b.close(); }
});

test('كل البدايات بتركب بكلام البلدين', async () => {
  for (const { key } of require('../lib/packs').list) { const s = await setup(); try { assert.equal((await s.admin('POST', `/api/packs/${key}`)).status, 200, key); assert.ok(!s.q('SELECT fields FROM types').all().some((x) => x.fields.includes('null')), key); } finally { s.close(); } }
});

test('نسخة التجربة فيها متجر سعودي ومصري، وكل واحد بياناته لوحده', () => {
  const db = open(':memory:'); let shift = 0; const app = createApp(db, { demo: true, clock: () => Date.now() + shift }), reset = () => require('../seed').reset(db, app.locals, (ms) => { shift = ms; });
  reset(); reset();
  const of = (id) => JSON.stringify([...db.prepare('SELECT name, fields FROM customers WHERE company_id = ?').all(id), ...db.prepare('SELECT value FROM identities WHERE company_id = ?').all(id), ...db.prepare('SELECT amount FROM orders WHERE company_id = ?').all(id), ...db.prepare('SELECT body FROM messages WHERE company_id = ?').all(id)]);
  assert.deepEqual(db.prepare('SELECT country FROM companies ORDER BY id').all().map((x) => x.country), ['SA', 'EG']);
  assert.match(of(1), /966552108834/); assert.doesNotMatch(of(1), /ج\.م|"2010/); assert.match(of(2), /201052108834/); assert.doesNotMatch(of(2), /ر\.س|"966|الرياض|جدة/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM tickets t JOIN customers c ON c.id = t.customer_id WHERE t.company_id != c.company_id').get().n, 0);
});
