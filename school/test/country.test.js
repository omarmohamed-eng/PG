const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { world, at } = require('./world');
const { COUNTRIES, mobile } = require('../lib/countries');
const words = require('../lib/words');
const run = (name, fn) => test(name, async () => { const w = await world(); try { await fn(w); } finally { w.close(); } });
const PASS = 'secret-pass';
const saudi = async (w, phone = '0512345678') => { const c = w.client(); assert.equal((await c.post('/api/signup', { code: 'code', school: 'الرواد', name: 'المدير', phone, password: PASS, country: 'SA' })).s, 200); return c; };

test('الموبايل: كل طرق الكتابة في البلدين بتوصل لنفس الرقم، والغلط يترفض', () => {
  for (const x of ['01012345678', '1012345678', '+201012345678', '00201012345678', '20 101 234 5678', '٠١٠١٢٣٤٥٦٧٨', '+20 01012345678']) assert.equal(mobile(x), '+201012345678', x);
  for (const x of ['0512345678', '512345678', '+966512345678', '00966 51 234 5678', '966512345678', '٠٥١٢٣٤٥٦٧٨', '+966 0512345678']) assert.equal(mobile(x), '+966512345678', x);
  for (const x of ['', '123', '0101234567', '01312345678', '05123456789', '0612345678', '+20512345678', '+9661012345678', 'abc']) assert.equal(mobile(x), null, x);
  assert.equal(mobile('+971501234567'), '+971501234567');
});

run('مدرسة سعودية جديدة: العملة والتوقيت والنصاب والمواعيد والإجازات سعودية من أول يوم', async (w) => {
  const s = await saudi(w), me = (await s.get('/api/me')).b;
  assert.deepEqual([me.school.country, me.currency, me.tz, me.nisab, !!me.hijri], ['SA', 'ر.س', 'Asia/Riyadh', 24, true]);
  assert.deepEqual(me.look.leave_types.map((x) => x.name), COUNTRIES.SA.leave_types);
  assert.equal((await w.boss.get('/api/me')).b.tz, 'Africa/Cairo');
  assert.equal(JSON.parse(w.db.prepare('SELECT periods p FROM bells WHERE school_id = 2').get().p)[0][0], '07:00');
  const id = (await s.post('/api/staff', { name: 'بندر', phone: '0555555551', role: 'teacher' })).b.id;
  assert.deepEqual({ ...w.db.prepare('SELECT phone, nisab FROM users WHERE id = ?').get(id) }, { phone: '+966555555551', nisab: 24 });
  assert.match((await s.post('/api/staff', { name: 'غلط', phone: '0101', role: 'teacher' })).b.error, /0512345678/);
  assert.match((await w.boss.post('/api/staff', { name: 'غلط', phone: '0101', role: 'teacher' })).b.error, /01012345678/);
});

run('الدخول: رقم سعودي أو مصري بأي شكل من نفس الشاشة', async (w) => {
  await saudi(w);
  for (const p of ['0512345678', '+966512345678', '00966512345678', '512345678', '01000000001', '+201000000001', '1000000001']) assert.equal((await w.client().post('/api/login', { phone: p, password: PASS })).s, 200, p);
  assert.equal((await w.client().post('/api/login', { phone: '0512345679', password: PASS })).s, 401);
});

run('البلد: المدير بس يغيرها، وتتقفل بعد أول مستحق', async (w) => {
  assert.equal((await w.c['أحمد'].post('/api/setup', { country: 'SA' })).s, 403); assert.equal((await w.boss.post('/api/setup', { country: 'XX' })).s, 400);
  assert.equal((await w.boss.post('/api/setup', { country: 'SA' })).s, 200); assert.equal((await w.boss.get('/api/me')).b.tz, 'Asia/Riyadh'); assert.equal((await w.boss.post('/api/setup', { country: 'EG' })).s, 200);
  await w.slot('أحمد', 0, 5, '1/أ'); await w.absent('أحمد'); const c = w.covers()[0];
  await w.boss.post(`/api/covers/${c.id}/offer`, { user_id: w.id['بسام'], direct: 1 }); w.t = at('2027-01-10', '14:00'); await w.boss.post(`/api/covers/${c.id}/done`); assert.equal(w.covers()[0].status, 'done');
  assert.equal((await w.boss.post('/api/setup', { country: 'SA' })).s, 400); assert.equal((await w.boss.get('/api/setup')).b.locked, true); assert.equal((await w.boss.post('/api/setup', { grace: 7 })).s, 200, 'باقي الإعدادات شغالة');
});

run('تجهيز المراحل: أسماء كل بلد، ومفيش تكرار لو اتعاد', async (w) => {
  const s = await saudi(w), names = (t, id) => w.db.prepare(`SELECT name FROM ${t} WHERE school_id = ?`).all(id).map((x) => x.name);
  assert.equal((await s.post('/api/quickstart', { stages: [], per_grade: 2 })).s, 400);
  for (let i = 0; i < 2; i++) assert.equal((await s.post('/api/quickstart', { stages: ['middle'], per_grade: 2 })).s, 200);
  assert.deepEqual(names('classes', 2).sort(), ['1 متوسط/أ', '1 متوسط/ب', '2 متوسط/أ', '2 متوسط/ب', '3 متوسط/أ', '3 متوسط/ب']); assert.deepEqual(names('subjects', 2).sort(), [...COUNTRIES.SA.stages.middle.subjects].sort());
  await w.boss.post('/api/quickstart', { stages: ['middle'], per_grade: 1 }); assert.ok(names('classes', 1).includes('1 إعدادي/أ')); assert.ok(!names('classes', 1).some((x) => /متوسط/.test(x)));
});

run('إجازات السنة: كل بلد بتقويمها، وتتضاف مرة واحدة بموافقة المدير', async (w) => {
  const s = await saudi(w), a = (await s.get('/api/setup')).b.official, b = (await w.boss.get('/api/setup')).b.official;
  assert.ok(a.length && b.length); assert.ok(a.some((x) => /التأسيس/.test(x.title))); assert.ok(b.some((x) => /شم النسيم/.test(x.title)));
  assert.equal((await s.post('/api/calendar', { rows: a.map((x) => ({ title: x.title, from_day: x.from, to_day: x.to })) })).s, 200);
  assert.ok(w.db.prepare("SELECT COUNT(*) n FROM calendar WHERE school_id = 2 AND day = '2027-02-21'").get().n === 1); assert.equal(w.db.prepare('SELECT COUNT(*) n FROM calendar WHERE school_id = 1').get().n, 0);
});

test('الكلام: الإشعارات والشاشات السعودية من غير عامية مصرية، والمصرية زي ما هي', () => {
  assert.equal(words('EG', 'مفيش حصص النهارده'), 'مفيش حصص النهارده'); assert.notEqual(words('SA', 'مفيش حصص'), 'مفيش حصص');
  assert.equal(words('SA', 'رقم الموبايل مش صحيح. اكتبه زي 0512345678'), 'رقم الجوال غير صحيح. اكتبه مثل 0512345678');
  const { SA } = require('../public/js/sa'), egy = /(^|[\s،.(«"])(مش|مفيش|عشان|النهارده|بكره|دلوقتي|لسه|ده|دي|اللي|إزاي|ازاي|عايز|محتاج|زي|كده|ليه|فين|إمبارح|الموبايل|موبايل|ياريت|بتاع|هيتبعت|حد)(?=$|[\s،.؟!)»"])/;
  assert.deepEqual(Object.values(SA).filter((v) => typeof v === 'string' && egy.test(v)), []);
});

test('كل ملف واجهة بيستخدمه الموقع موجود في نسخة الأوفلاين', () => {
  const root = path.join(__dirname, '..', 'public'), sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  for (const m of fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/src="\/js\/([\w-]+)\.js/g)) assert.ok(sw.includes(m[1]), m[1]);
});
