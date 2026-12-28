const test = require('node:test');
const assert = require('node:assert/strict');
const { world, at } = require('./world');
const { mobile } = require('../lib/countries');
const say = require('../lib/say');

const use = async (t, o) => { const w = await world(o); t.after(w.close); return w; };

test('الموبايل المصري والسعودي بأي طريقة كتابة', () => {
  for (const x of ['01012345678', '+201012345678', '00201012345678', '٠١٠١٢٣٤٥٦٧٨', '010 1234-5678']) assert.equal(mobile(x), '+201012345678');
  for (const x of ['0512345678', '+966512345678', '966512345678', '512345678']) assert.equal(mobile(x), '+966512345678');
  for (const x of ['', '123', '0912345678', '+20512345678']) assert.equal(mobile(x), null);
});

test('السعودية: طرق الدفع والعملة والتوقيت بتوع السعودية', async (t) => {
  const w = await use(t, { country: 'SA' }), me = await w.ok(w.boss.get('/api/me'));
  assert.ok(JSON.stringify(me).includes('ر.س'));
  const pay = (method) => w.c['سامي'].post('/api/fees/pay', { child_id: w.kid['ليلى'], amount: 100, method });
  await w.no(pay('instapay'), 400); await w.ok(pay('mada'));
  w.t = at('2027-01-31', '23:30'); await w.tick(); // في الرياض بقت 1 فبراير 12:30
  assert.ok((await w.ok(w.c['سامي'].get(`/api/fees/child/${w.kid['ليلى']}`))).invoices.some((i) => i.month === '2027-02'));
});

test('نفس اللحظة في مصر لسه يناير', async (t) => {
  const w = await use(t); w.t = at('2027-01-31', '23:30'); await w.tick();
  assert.ok(!(await w.ok(w.c['سامي'].get(`/api/fees/child/${w.kid['ليلى']}`))).invoices.some((i) => i.month === '2027-02'));
});

test('الإشعار بلغة الموبايل، والعادي يستنى وقت الهدوء والعاجل لا', async (t) => {
  const w = await use(t), sub = { endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'a', auth: 'b' } };
  await w.no(w.c['أبو ليلى'].post('/api/push', { sub: { ...sub, endpoint: 'https://evil.example/x' } }), 400);
  await w.ok(w.c['أبو ليلى'].post('/api/push', { sub: { ...sub, lang: 'en' } })); await w.tick(); w.pushed.length = 0;
  w.t = at('2027-01-10', '22:00');
  await w.ok(w.c['سامي'].post('/api/fees/remind', { ids: [w.kid['ليلى']] })); await w.tick(); assert.equal(w.pushed.length, 0);
  await w.ok(w.c['ندى'].post('/api/att/in', { ids: [w.kid['ليلى']] })); await w.ok(w.c['ندى'].post('/api/att/out', { id: w.kid['ليلى'], who: `g${w.id['أبو ليلى']}` })); await w.tick();
  assert.equal(w.pushed.length, 1); assert.match(w.pushed[0].title, /left with|picked up|went/i);
  w.t = at('2027-01-11', '07:30'); await w.tick(); assert.ok(w.pushed.some((p) => /fee|payment/i.test(p.title)));
  assert.ok(w.pushed.every((p) => !/[\u0600-\u06FF]/.test(p.title.replace(/ليلى|أبو ليلى/g, ''))));
});

test('الترجمة ما بتلمسش أسماء الناس', () => {
  assert.equal(say('أهلاً', { lang: 'ar' }), 'أهلاً');
  const s = say('وليد خرج مع وائل محمد', { lang: 'en' }); assert.ok(s.includes('وليد') && s.includes('وائل محمد'), s);
});

test('تطبيق أندرويد: الجديد مرة واحدة، والعادي يستنى الصبح من غير ما يضيع', async (t) => {
  const w = await use(t), me = w.c['أبو ليلى'], ask = (after, lang = 'ar') => w.ok(me.get(`/api/notes/new?after=${after}&lang=${lang}`)), kid = w.kid['ليلى'];
  const from = (await w.ok(me.get('/api/me'))).last_note; assert.equal((await ask(from)).list.length, 0);
  w.t = at('2027-01-10', '22:00');
  await w.ok(w.c['سامي'].post('/api/fees/remind', { ids: [kid] })); // عادي
  await w.ok(w.c['ندى'].post('/api/att/in', { ids: [kid] })); await w.ok(w.c['ندى'].post('/api/att/out', { id: kid, who: `g${w.id['أبو ليلى']}` })); // عاجل
  const night = await ask(from, 'en'); assert.deepEqual(night.list.map((x) => x.urgent), [true]); assert.ok(night.after < night.list[0].id);
  w.t = at('2027-01-11', '07:30'); const day = await ask(night.after); assert.ok(day.list.some((x) => x.title.includes('تذكير')));
  assert.equal((await ask(day.after)).list.length, 0); await w.no(w.client().get('/api/notes/new?after=0'), 401);
});

test('الكلام عن البنت: مصري وسعودي واسم المهارة', () => {
  const window = {}; new Function('window', require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/js/fem.js'), 'utf8'))(window); const { fem, femSkill, plural } = window;
  for (const [m, f] of [['يومه', 'يومها'], ['وصل الحضانة', 'وصلت الحضانة'], [' حرارته 37.9، وأهله اتبلغوا', ' حرارتها 37.9، وأهلها اتبلغوا'], ['من تقييم مدرسته ونتايج ألعابه', 'من تقييم مدرستها ونتايج ألعابها'], ['لم يصل بعد', 'لم تصل بعد'], ['20 يوم، وغاب 2', '20 يوم، وغابت 2'], ['أخد نجمة', 'أخدت نجمة']]) assert.equal(fem(m), f);
  for (const same of ['حضور الشهر', 'المستحق عليك', 'أي شخص جديد لازم المديرة توافق عليه الأول، وبعدها يبقى ليه كود لوحده.', 'المصاريف عند ولي الأمر']) assert.equal(fem(same), same);
  assert.equal(femSkill('ياكل لوحده'), 'تاكل لوحدها'); assert.equal(femSkill('يغسل يديه'), 'تغسل يديها'); assert.equal(femSkill('10 حروف'), '10 حروف');
  assert.equal(plural('4 مرة، 10 دقيقة'), '4 مرات، 10 دقايق'); assert.equal(plural('5 يومًا', true), '5 أيام'); for (const same of ['20 دقيقة', '24 يوم', 'الساعة 10:05 دقيقة', '3 نجوم']) assert.equal(plural(same), same);
});
