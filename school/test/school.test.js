const test = require('node:test');
const assert = require('node:assert/strict');
const { open } = require('../db');
const { createApp } = require('../server');
const { timetable, rng } = require('../seed');
const U = require('../lib/util');

// مدرسة صغيرة بوقت نتحكم فيه: الأحد 10 يناير 2027 الساعة 7:30 بتوقيت القاهرة
const at = (day, hhmm) => Date.parse(`${day}T${hhmm}:00+02:00`);
async function world(opts = {}) {
  process.env.SIGNUP_CODE = 'code';
  const w = { t: at('2027-01-10', '07:30'), pushed: [] };
  const db = w.db = open(':memory:'), app = createApp(db, { clock: () => w.t, push: async (sub, body) => { w.pushed.push(JSON.parse(body)); }, demo: false, ...opts });
  const srv = app.listen(0); w.close = () => srv.close(); w.tick = () => app.locals.tick();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const client = () => {
    let cookie = '';
    const f = async (method, url, body, headers = {}) => { const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie, ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }); const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0]; return { s: r.status, b: await r.json().catch(() => ({})) }; };
    return { get: (u) => f('GET', u), post: (u, b, h) => f('POST', u, b, h) };
  };
  w.client = client;
  const boss = w.boss = client();
  assert.equal((await boss.post('/api/signup', { code: 'code', school: 'الأمل', name: 'المدير', phone: '01000000001', password: 'secret-pass' })).s, 200);
  w.sub = {}; w.cls = {}; w.id = {}; w.c = {};
  w.add = async (key, o) => {
    const r = await boss.post('/api/staff', { name: key, phone: `0101${String(Object.keys(w.id).length + 1).padStart(7, '0')}`, role: 'teacher', ...o }); assert.equal(r.s, 200, JSON.stringify(r.b)); w.id[key] = r.b.id;
    const i = await boss.post(`/api/staff/${r.b.id}/invite`), c = w.c[key] = client(); assert.equal((await c.post(`/api/invite/${i.b.path.split('/').pop()}`, { password: 'teacher-pass' })).s, 200);
  };
  await w.add('مشرف', { role: 'supervisor' });
  for (const s of ['رياضيات', 'علوم']) { await boss.post('/api/subjects', { name: s, supervisor_id: s === 'رياضيات' ? w.id['مشرف'] : null }); w.sub[s] = db.prepare('SELECT id FROM subjects WHERE name = ?').get(s).id; }
  for (const c of ['1/أ', '1/ب']) { await boss.post('/api/classes', { name: c }); w.cls[c] = db.prepare('SELECT id FROM classes WHERE name = ?').get(c).id; }
  for (const [n, s] of [['أحمد', 'رياضيات'], ['بسام', 'رياضيات'], ['جمال', 'رياضيات'], ['دينا', 'علوم']]) await w.add(n, { subjects: [w.sub[s]], gender: n === 'دينا' ? 'f' : 'm' });
  w.slot = (t, weekday, period, c, s = 'رياضيات') => boss.post('/api/slots', { teacher_id: w.id[t], weekday, period, class_id: w.cls[c], subject_id: w.sub[s] });
  w.in = async (n, extra = {}) => { const g = await client().get(`/api/gate/${db.prepare('SELECT gate_token t FROM schools').get().t}`); return w.c[n].post('/api/checkin', { code: g.b.codes[0], device: `phone-${n}`, ...extra }); };
  w.absent = (n) => boss.post('/api/attendance', { id: w.id[n], status: 'absent' });
  w.covers = (day = '2027-01-10') => db.prepare("SELECT * FROM covers WHERE day = ? AND status != 'cancelled' ORDER BY period, id").all(day);
  return w;
}

test('الحضور: كود الباب بس، والتأخير يتحسب، ونفس الموبايل لاتنين يظهر', async () => {
  const w = await world();
  try {
    assert.equal((await w.c['أحمد'].post('/api/checkin', { code: '000000' })).s, 400);
    const g = await w.client().get(`/api/gate/${w.db.prepare('SELECT gate_token t FROM schools').get().t}`), old = g.b.codes[0];
    assert.equal((await w.in('أحمد')).s, 200);
    assert.equal((await w.in('أحمد')).s, 400, 'مرتين');
    w.t += 5 * 60e3; assert.equal((await w.c['بسام'].post('/api/checkin', { code: old })).s, 400, 'كود قديم اتبعت على واتساب');
    w.t = at('2027-01-10', '08:25'); assert.equal((await w.in('بسام', { device: 'phone-أحمد' })).b.late, 25);
    const a = (await w.boss.get('/api/attendance')).b; assert.deepEqual(a.list.find((x) => x.name === 'بسام').flags, ['same_device']);
    assert.equal(a.list.find((x) => x.name === 'جمال').status, 'missing');
    // تسجيل من غير نت: الكود يتراجع على وقته
    const off = await w.client().get(`/api/gate/${w.db.prepare('SELECT gate_token t FROM schools').get().t}`), t0 = w.t; w.t += 30 * 60e3;
    assert.equal((await w.c['جمال'].post('/api/checkin', { code: off.b.codes[0], at: t0 })).s, 200);
    assert.deepEqual((await w.boss.get('/api/attendance')).b.list.find((x) => x.name === 'جمال').flags, ['offline']);
    assert.equal((await w.c['دينا'].post('/api/checkin', { code: '123456', at: w.t + 9e5 })).s, 400);
  } finally { w.close(); }
});
test('الحضور: الموقع، والتسجيل اليدوي بسجل، والمشرف ما يسجلش لنفسه', async () => {
  const w = await world();
  try {
    await w.boss.post('/api/setup', { gps: 1, lat: 30.05, lng: 31.24, radius: 100 });
    assert.match((await w.in('أحمد')).b.error, /الموقع/); assert.match((await w.in('أحمد', { lat: 30.06, lng: 31.24 })).b.error, /بعيد/); assert.equal((await w.in('أحمد', { lat: 30.0502, lng: 31.24 })).s, 200);
    assert.equal((await w.c['مشرف'].post('/api/attendance', { id: w.id['مشرف'], status: 'present' })).s, 403);
    assert.equal((await w.c['مشرف'].post('/api/attendance', { id: w.id['دينا'], status: 'present' })).s, 403, 'مش مادته');
    assert.equal((await w.c['مشرف'].post('/api/attendance', { id: w.id['بسام'], status: 'present' })).s, 200);
    assert.ok((await w.boss.get('/api/audit')).b.list.some((x) => x.action === 'attendance' && x.name === 'مشرف'));
  } finally { w.close(); }
});
test('البديل: نفس المادة وأقل واحد، ومحدش يتحجز مرتين', async () => {
  const w = await world();
  try {
    await w.slot('أحمد', 0, 3, '1/أ'); await w.slot('بسام', 0, 3, '1/ب'); await w.slot('بسام', 0, 1, '1/ب'); await w.slot('جمال', 0, 2, '1/أ'); await w.slot('أحمد', 0, 4, '1/أ');
    for (const n of ['بسام', 'جمال', 'دينا']) await w.in(n);
    await w.absent('أحمد'); await w.absent('أحمد');
    const [c, c4] = w.covers(); assert.equal(w.covers().length, 2, 'من غير تكرار');
    const l = (await w.boss.get(`/api/covers/${c.id}/candidates`)).b; assert.deepEqual(l.list.map((x) => x.name).slice(0, 2), ['جمال', 'دينا']); assert.ok(!l.list.some((x) => x.name === 'بسام'));
    assert.match((await w.boss.post(`/api/covers/${c.id}/offer`, { user_id: w.id['بسام'] })).b.error, /حصة في نفس الوقت/);
    await w.boss.post(`/api/covers/${c.id}/offer`, { user_id: w.id['جمال'] });
    assert.equal((await w.c['بسام'].post(`/api/covers/${c.id}/answer`, { ok: 1 })).s, 404, 'مش عرضه');
    const both = await Promise.all([w.c['جمال'].post(`/api/covers/${c.id}/answer`, { ok: 1 }), w.c['جمال'].post(`/api/covers/${c.id}/answer`, { ok: 1 })]); assert.deepEqual(both.map((x) => x.s).sort(), [200, 400]);
    assert.match((await w.boss.post(`/api/covers/${c.id}/offer`, { user_id: w.id['دينا'] })).b.error, /وافق/);
    // ضم فصل مع مدرس عنده حصة
    assert.equal((await w.boss.post(`/api/covers/${c4.id}/merge`, { user_id: w.id['بسام'] })).s, 400);
  } finally { w.close(); }
});
test('البديل: رفض أو سكوت يروح للي بعده، ولو مفيش حد المدير يعرف', async () => {
  const w = await world();
  try {
    await w.slot('أحمد', 0, 3, '1/أ'); for (const n of ['بسام', 'جمال', 'دينا']) await w.in(n);
    await w.absent('أحمد'); await w.boss.post('/api/covers/offer-all', {});
    const cur = () => w.covers()[0], name = () => Object.keys(w.id).find((k) => w.id[k] === cur().teacher_id);
    const first = name(); assert.ok(['بسام', 'جمال'].includes(first)); await w.c[first].post(`/api/covers/${cur().id}/answer`, { ok: 0, reason: 'busy' });
    const second = name(); assert.notEqual(second, first); assert.equal(cur().status, 'offered');
    w.t += 6 * 60e3; await w.tick(); assert.equal(name(), 'دينا');
    w.t += 6 * 60e3; await w.tick(); assert.equal(cur().status, 'open');
    assert.ok((await w.boss.get('/api/notes')).b.list.some((n) => n.title === 'مفيش بديل متاح'));
  } finally { w.close(); }
});
test('المدرس الغايب رجع، والبديل نفسه غاب', async () => {
  const w = await world();
  try {
    await w.slot('أحمد', 0, 3, '1/أ'); await w.slot('أحمد', 0, 1, '1/ب'); for (const n of ['بسام', 'جمال', 'دينا']) await w.in(n);
    await w.absent('أحمد'); const c3 = w.covers()[1];
    await w.boss.post(`/api/covers/${c3.id}/offer`, { user_id: w.id['بسام'], direct: 1 }); await w.absent('بسام');
    assert.equal(w.covers()[1].teacher_id, w.id['جمال'], 'راح لغيره تلقائي');
    w.t = at('2027-01-10', '08:20'); await w.in('أحمد');
    const left = w.covers(); assert.equal(left.length, 1, 'الحصة اللي بدأت تفضل، واللي جاية رجعت له'); assert.equal(left[0].period, 1);
  } finally { w.close(); }
});
test('الفلوس: من غير تأكيد مفيش فلوس، والسعر يتثبت، والشهر المقفول ما يتغيرش', async () => {
  const w = await world();
  try {
    await w.slot('أحمد', 0, 3, '1/أ'); for (const n of ['بسام', 'جمال', 'دينا']) await w.in(n);
    await w.absent('أحمد'); const c = w.covers()[0]; await w.boss.post(`/api/covers/${c.id}/offer`, { user_id: w.id['بسام'], direct: 1 });
    assert.equal((await w.c['بسام'].post(`/api/covers/${c.id}/done`)).s, 400, 'قبل ما تبدأ');
    assert.equal((await w.boss.get('/api/payroll')).b.total, 0);
    w.t = at('2027-01-10', '09:50'); assert.equal((await w.c['بسام'].post(`/api/covers/${c.id}/done`)).s, 200);
    await w.boss.post('/api/setup', { rate: '80' }); assert.equal((await w.boss.get('/api/payroll')).b.total, 5000, 'السعر القديم');
    assert.equal((await w.boss.post('/api/payroll/close', { month: '2027-01' })).s, 400, 'الشهر ما خلصش');
    w.t = at('2027-02-01', '09:00'); assert.equal((await w.boss.post('/api/payroll/close', { month: '2027-01' })).s, 200);
    assert.equal((await w.boss.post(`/api/covers/${c.id}/missed`)).s, 400);
    assert.equal((await w.c['بسام'].post(`/api/covers/${c.id}/dispute`, { text: 'السعر كان 80' })).s, 200);
    await w.boss.post(`/api/covers/${c.id}/dispute-answer`, { answer: 'هتتسوى' }); await w.boss.post('/api/payroll/adjust', { user_id: w.id['بسام'], amount: '٣٠', note: 'فرق سعر يناير' });
    assert.equal((await w.boss.get('/api/payroll?month=2027-01')).b.total, 5000); assert.equal((await w.boss.get('/api/payroll?month=2027-02')).b.total, 3000);
  } finally { w.close(); }
});
test('الفلوس: قاعدة اللي فوق النصاب', async () => {
  const w = await world();
  try {
    await w.boss.post('/api/setup', { pay_rule: 'above' }); await w.slot('أحمد', 0, 3, '1/أ'); await w.slot('أحمد', 0, 5, '1/أ'); await w.slot('بسام', 1, 1, '1/أ');
    const b = (await w.boss.get('/api/staff')).b.list.find((x) => x.name === 'بسام'); await w.boss.post(`/api/staff/${b.id}`, { ...b, subjects: b.subjects.map((x) => x.id), nisab: 2 });
    await w.in('بسام'); await w.absent('أحمد'); for (const c of w.covers()) await w.boss.post(`/api/covers/${c.id}/offer`, { user_id: b.id, direct: 1 });
    w.t = at('2027-01-10', '12:00'); for (const c of w.covers()) await w.c['بسام'].post(`/api/covers/${c.id}/done`);
    const p = (await w.boss.get('/api/payroll')).b; assert.deepEqual(p.lines.map((l) => l.amount), [0, 5000]);
  } finally { w.close(); }
});
test('الإجازات: البديل يتفتح بدري، والإذن الجزئي، والتداخل', async () => {
  const w = await world();
  try {
    await w.slot('أحمد', 1, 2, '1/أ'); await w.slot('أحمد', 1, 5, '1/أ');
    const r = await w.c['أحمد'].post('/api/leaves', { kind: 'permission', from_day: '2027-01-11', p_from: 1, p_to: 2 }); assert.equal(r.s, 200);
    assert.equal((await w.c['أحمد'].post('/api/leaves', { kind: 'casual', from_day: '2027-01-11' })).s, 400);
    assert.equal((await w.c['أحمد'].post(`/api/leaves/${r.b.id}/decide`, { ok: 1 })).s, 403);
    await w.boss.post(`/api/leaves/${r.b.id}/decide`, { ok: 1 }); assert.deepEqual(w.covers('2027-01-11').map((c) => c.period), [2]);
    w.t = at('2027-01-11', '09:20'); assert.equal((await w.in('أحمد')).b.late, 0, 'عنده إذن لحد الحصة 2');
    assert.equal(w.covers('2027-01-11').length, 1);
  } finally { w.close(); }
});
test('الجدول: مفيش تعارض، وتعديله ما يغيرش اللي فات، والمدرس اللي ساب', async () => {
  const w = await world();
  try {
    await w.slot('أحمد', 0, 3, '1/أ'); assert.match((await w.slot('أحمد', 0, 3, '1/ب')).b.error, /نفس الوقت/); assert.match((await w.slot('بسام', 0, 3, '1/أ')).b.error, /الفصل/);
    w.t = at('2027-01-20', '08:00');
    assert.equal((await w.boss.post(`/api/staff/${w.id['أحمد']}/leave`, {})).s, 400, 'لازم بديل للجدول');
    assert.equal((await w.boss.post(`/api/staff/${w.id['أحمد']}/leave`, { to: w.id['بسام'] })).s, 200);
    const cell = async (d) => (await w.boss.get(`/api/board?day=${d}`)).b.rows.filter((r) => r.cells.some(Boolean)).map((r) => r.name);
    assert.deepEqual(await cell('2027-01-10'), ['أحمد']); assert.deepEqual(await cell('2027-01-24'), ['بسام']);
    assert.equal((await w.c['أحمد'].get('/api/me')).s, 401);
  } finally { w.close(); }
});
test('الاستيراد: معاينة، وغلطة واحدة توقف الحفظ كله', async () => {
  const w = await world();
  try {
    const bad = 'الأحد\t1\t2/ج\tرياضيات\tأحمد\nالاتنين\t1\t2/ج\tرياضيات\tحد مش موجود';
    let r = (await w.boss.post('/api/import', { kind: 'timetable', text: bad, save: 1 })).b; assert.equal(r.saved, false); assert.equal(r.errors[0].line, 2); assert.equal(w.db.prepare('SELECT COUNT(*) n FROM slots').get().n, 0); assert.ok(!w.db.prepare("SELECT 1 FROM classes WHERE name = '2/ج'").get());
    r = (await w.boss.post('/api/import', { kind: 'timetable', text: 'اليوم\tالحصة\tالفصل\tالمادة\tالمدرس\nالأحد\t١\t2/ج\tرياضيات\tاحمد\nالتلات\t2\t2/ج\tرياضيات\tأحمد', save: 1 })).b; assert.equal(r.saved, true); assert.equal(r.ok, 2);
    r = (await w.boss.post('/api/import', { kind: 'staff', text: 'مدرس جديد,01099999999,ذكر,تاريخ+جغرافيا,18', save: 1 })).b; assert.equal(r.saved, true); assert.equal(r.subjects, 2);
  } finally { w.close(); }
});
test('التقويم: الإجازة تلغي الغياب، ومواعيد رمضان، وعدالة القسم', async () => {
  const w = await world();
  try {
    await w.slot('أحمد', 1, 3, '1/أ'); await w.c['أحمد'].post('/api/leaves', { kind: 'casual', from_day: '2027-01-11', to_day: '2027-01-12' }); await w.boss.post(`/api/leaves/1/decide`, { ok: 1 }); assert.equal(w.covers('2027-01-11').length, 1);
    await w.boss.post('/api/calendar', { from_day: '2027-01-11', title: 'إجازة رسمية' }); assert.equal(w.covers('2027-01-11').length, 0); assert.equal((await w.c['أحمد'].get('/api/leaves')).b.list[0].days, 1);
    await w.boss.post('/api/bells', { name: 'رمضان', periods: [['09:30', '10:00'], ['10:00', '10:30'], ['10:30', '11:00']] }); assert.equal((await w.boss.post('/api/bells', { name: 'غلط', periods: [['09:30', '10:00'], ['09:50', '10:30']] })).s, 400);
    await w.boss.post('/api/calendar', { from_day: '2027-01-13', title: 'رمضان', bell_id: 2 }); w.t = at('2027-01-13', '09:25'); assert.equal((await w.in('أحمد')).b.late, 0);
    // فصل بنات: المدرسين الرجالة ما يظهروش
    await w.boss.post('/api/classes', { id: w.cls['1/ب'], name: '1/ب', section: 'f' }); await w.slot('أحمد', 4, 2, '1/ب'); w.t = at('2027-01-14', '07:40'); for (const n of ['بسام', 'دينا']) await w.in(n); await w.absent('أحمد');
    assert.deepEqual((await w.boss.get(`/api/covers/${w.covers('2027-01-14')[0].id}/candidates`)).b.list.map((x) => x.name), ['دينا']);
  } finally { w.close(); }
});
test('التواصل: مين قرا، والتأكيد، والهدوء بالليل، والخصوصية', async () => {
  const w = await world();
  try {
    const sub = { endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'a', auth: 'b' } };
    assert.equal((await w.c['أحمد'].post('/api/push', { sub: { ...sub, endpoint: 'https://127.0.0.1/x' } })).s, 400); assert.equal((await w.c['أحمد'].post('/api/push', { sub })).s, 200);
    w.t = at('2027-01-10', '21:30'); await w.boss.post('/api/messages', { room: 'all', body: 'اجتماع بكرة', need_ack: 1 }); await w.tick(); assert.equal(w.pushed.length, 0, 'هدوء');
    await w.boss.post('/api/messages', { room: 'all', body: 'المدرسة إجازة بكرة', urgent: 1 }); await new Promise((r) => setTimeout(r, 30)); assert.equal(w.pushed.length, 1);
    w.t = at('2027-01-11', '07:00'); await w.tick(); await new Promise((r) => setTimeout(r, 30)); assert.equal(w.pushed.length, 2);
    const m = (await w.c['أحمد'].get('/api/messages?room=all')).b.list[0]; await w.c['أحمد'].post(`/api/messages/${m.id}/ack`); const rd = (await w.boss.get(`/api/messages/${m.id}/readers`)).b.list; assert.equal(rd.filter((x) => x.acked).length, 1);
    assert.equal((await w.boss.post(`/api/messages/${m.id}/remind`)).b.n, 4); assert.equal((await w.c['أحمد'].post('/api/messages', { room: 'all', body: 'x' })).s, 403);
    const [a, b] = [w.id['بسام'], w.id['جمال']].sort((x, y) => x - y); await w.c['بسام'].post('/api/messages', { room: `d:${a}:${b}`, body: 'سر' }); assert.equal((await w.c['أحمد'].get(`/api/messages?room=d:${a}:${b}`)).s, 403); assert.equal((await w.boss.get(`/api/messages?room=d:${a}:${b}`)).s, 403); assert.equal((await w.c['دينا'].get(`/api/messages?room=s:${w.sub['رياضيات']}`)).s, 403);
  } finally { w.close(); }
});
test('الأمان: كل واحد يشوف حدوده، والمدارس معزولة، والتخمين يتقفل', async () => {
  const w = await world();
  try {
    for (const u of ['/api/payroll', '/api/staff', '/api/audit', '/api/setup', '/api/export', '/api/reports', '/api/today']) assert.equal((await w.c['أحمد'].get(u)).s, 403, u);
    assert.equal((await w.c['مشرف'].get('/api/payroll')).s, 403); assert.ok(!('rate' in (await w.c['مشرف'].get('/api/staff')).b.list[0]));
    const other = w.client(); await other.post('/api/signup', { code: 'code', school: 'تانية', name: 'مدير تاني', phone: '01555555555', password: 'secret-pass' });
    assert.equal((await other.post(`/api/staff/${w.id['أحمد']}/invite`)).s, 404); assert.equal((await other.post('/api/attendance', { id: w.id['أحمد'], status: 'absent' })).s, 404); assert.equal((await other.get('/api/staff')).b.list.length, 1);
    assert.equal((await w.boss.post('/api/messages', { room: 'all', body: 'x' }, { 'Content-Type': 'text/plain' })).s, 400);
    const x = w.client(); let s; for (let i = 0; i < 12; i++) s = (await x.post('/api/login', { phone: '01000000001', password: 'no' })).s; assert.equal(s, 429);
    assert.equal((await w.c['أحمد'].post('/api/preps', { subject_id: w.sub['رياضيات'], grade: '1', title: 't', link: 'javascript:alert(1)' })).s, 400);
    assert.equal((await w.client().post('/api/demo-login', { id: 1 })).s, 404);
  } finally { w.close(); }
});
test('الحصص الإضافية اللي المدرس نسي يسجلها، والاعتذار المتأخر، والأمر الصوتي', async () => {
  const w = await world();
  try {
    await w.slot('أحمد', 0, 3, '1/أ'); for (const n of ['بسام', 'جمال']) await w.in(n);
    const r = await w.c['بسام'].post('/api/extras', { title: 'تقوية', day: '2027-01-10' }); assert.equal(r.s, 200); assert.equal((await w.c['بسام'].post('/api/extras', { title: 'تقوية', day: '2027-01-10' })).s, 400);
    const id = w.covers()[0].id; assert.equal((await w.c['بسام'].post(`/api/covers/${id}/approve`, { ok: 1 })).s, 403); assert.equal((await w.c['مشرف'].post(`/api/covers/${id}/approve`, { ok: 1 })).s, 200); assert.equal((await w.boss.get('/api/payroll')).b.total, 5000);
    assert.equal((await w.boss.post('/api/extras', { user_id: w.id['جمال'], title: 'نشاط', day: '2027-01-11', until: '2027-02-01' })).b.n, 4);
    const v = (await w.boss.post('/api/voice', { text: 'الأستاذ احمد غايب النهاردة' })).b; assert.equal(v.kind, 'absent'); assert.equal(v.people[0].id, w.id['أحمد']); assert.equal((await w.boss.post('/api/voice', { text: 'بلغ الكل إن فيه اجتماع الساعة 2' })).b.body, 'فيه اجتماع الساعة 2');
    await w.absent('أحمد'); const c = w.covers().find((x) => x.period === 3); await w.boss.post(`/api/covers/${c.id}/offer`, { user_id: w.id['بسام'], direct: 1 }); w.t = at('2027-01-10', '09:20'); assert.match((await w.c['بسام'].post(`/api/covers/${c.id}/withdraw`)).b.error, /فاضل أقل/);
  } finally { w.close(); }
});
test('مولد الجدول: من غير أي تعارض', () => {
  const R = rng(3), edges = []; for (let c = 0; c < 6; c++) for (let i = 0; i < 35; i++) edges.push({ t: (c * 7 + i) % 14, c, s: i % 7 });
  const seen = new Set(); for (const e of timetable(edges, 35, R)) for (const k of [`t${e.t}|${e.color}`, `c${e.c}|${e.color}`]) { assert.ok(!seen.has(k)); seen.add(k); }
});
test('التوقيت الصيفي في مصر ما يلخبطش الحضور', async () => {
  const w = await world();
  try { w.t = Date.parse('2027-05-02T05:05:00Z'); const r = await w.in('أحمد'); assert.equal(r.s, 200); assert.equal(r.b.late, 0, '8:05 صيفي'); } finally { w.close(); }
});
