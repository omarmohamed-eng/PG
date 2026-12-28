const test = require('node:test');
const assert = require('node:assert/strict');
const { world } = require('./world');

const use = async (t, o) => { const w = await world(o); t.after(w.close); return w; };

test('ولي الأمر يشوف ابنه بس، وطفل غيره كأنه مش موجود', async (t) => {
  const w = await use(t), me = w.c['أبو ليلى'], mine = w.kid['ليلى'], other = w.kid['زين'];
  for (const p of ['p/home', 'p/child', 'day', 'p/album', 'p/fees', 'p/codes', 'progress', 'play']) {
    await w.ok(me.get(`/api/${p}/${mine}`)); await w.no(me.get(`/api/${p}/${other}`), 404);
  }
  await w.no(me.post(`/api/p/health/${other}`, {}), 404); await w.no(me.post(`/api/p/consent/${other}`, { photo_ok: 1 }), 404);
  await w.no(me.post('/api/p/pay', { child_id: other, amount: 5, method: 'bank', ref: '1' }), 404);
  await w.no(me.post('/api/chat', { room: `c:${other}`, body: 'أهلا' }), 404);
  for (const p of ['children', 'staff', 'fees', 'expenses', 'home', 'gate', 'leads', 'settings', 'audit', 'people', 'export/children', 'fees/export', 'fees/report', 'care', 'posts', `children/${mine}`, `fees/child/${mine}`]) await w.no(me.get(`/api/${p}`), 403);
});

test('المدرسة: فصولها بس، ومن غير أي فلوس', async (t) => {
  const w = await use(t), me = w.c['هدى'];
  assert.deepEqual((await w.ok(me.get('/api/children'))).list.map((c) => c.name), ['ليلى']);
  await w.no(me.get(`/api/children/${w.kid['زين']}`), 404); await w.no(me.get(`/api/room/${w.room['الأرانب']}`), 404);
  await w.no(me.post('/api/att/in', { ids: [w.kid['زين']] }), 404); await w.no(me.post('/api/logs', { ids: [w.kid['زين']], kind: 'mood', value: 'happy' }), 404);
  for (const p of ['fees', 'expenses', 'fees/report', 'fees/export', `fees/child/${w.kid['ليلى']}`, 'staff', 'settings', 'leads', 'audit']) await w.no(me.get(`/api/${p}`), 403);
  const file = JSON.stringify(await w.ok(me.get(`/api/children/${w.kid['ليلى']}`)));
  assert.ok(!/200000|"plan"|"salary"/.test(file));
});

test('المحاسب يشوف الفلوس ومش بيشوف الصحة ولا اليوم ولا الصور', async (t) => {
  const w = await use(t), me = w.c['سامي'];
  await w.ok(w.boss.post('/api/children', { id: w.kid['ليلى'], name: 'ليلى', birth: '2023-05-01', gender: 'f', room_id: w.room['النحل'], allergies: ['egg'], health: 'ربو' }));
  const list = JSON.stringify(await w.ok(me.get('/api/children'))); assert.ok(!list.includes('ربو') && !list.includes('"egg"'));
  await w.ok(me.get('/api/fees'));
  await w.no(me.get(`/api/day/${w.kid['ليلى']}`), 404);
  for (const p of [`children/${w.kid['ليلى']}`, 'gate', 'care', 'posts', 'learn', 'settings', 'staff']) await w.no(me.get(`/api/${p}`), 403);
});

test('الاستقبال: ملفات وأبواب من غير فلوس ولا مرتبات', async (t) => {
  const w = await use(t), me = w.c['ندى'];
  await w.ok(me.get('/api/gate')); await w.ok(me.get('/api/children')); await w.ok(me.get('/api/leads'));
  for (const p of ['fees', 'expenses', 'staff', 'settings', 'audit', 'export/children']) await w.no(me.get(`/api/${p}`), 403);
  await w.no(me.post(`/api/users/${w.id['هدى']}/invite`), 403); // رابط دخول لموظفة = دخول بحسابها
});

test('حضانة ما تشوفش حضانة تانية', async (t) => {
  const w = await use(t), b = w.client();
  await w.ok(b.post('/api/signup', { code: 'code', nursery: 'تانية', name: 'مديرة تانية', phone: '01100000099', password: 'secret-pass' }));
  assert.equal((await w.ok(b.get('/api/children'))).list.length, 0);
  await w.no(b.get(`/api/children/${w.kid['ليلى']}`), 404); await w.no(b.get(`/api/fees/child/${w.kid['ليلى']}`), 404);
  await w.no(b.post(`/api/users/${w.id['هدى']}/stop`), 404); await w.no(b.post('/api/rooms', { name: 'س', staff: [w.id['هدى']] }), 404);
  await w.no(b.post('/api/children', { name: 'ن', room_id: w.room['النحل'] }), 404);
});

test('من غير دخول مفيش حاجة، وطلب من موقع تاني مرفوض', async (t) => {
  const w = await use(t), x = w.client();
  for (const p of ['me', 'children', 'fees', 'files/1', 'notes']) await w.no(x.get(`/api/${p}`), 401);
  await w.no(w.boss.post('/api/fees/month', { month: '2027-01' }, { 'Content-Type': 'text/plain' }), 400);
  await w.no(x.post('/api/demo-login', { id: 1 }), 404);
  await w.no(x.post('/api/signup', { code: 'wrong', nursery: 'س', name: 'ص', phone: '01000000999', password: 'secret-pass' }), 403);
});

test('الصورة ما تتنشرش من غير موافقة الأهل، ويشوفها أهل اللي فيها بس', async (t) => {
  const w = await use(t); await w.child('عمر', 'النحل'); await w.parent('أبو عمر', 'عمر');
  const post = async (ids) => { const f = await w.file('هدى'); return [f, await w.c['هدى'].post('/api/posts', { ids, title: 'رسم', files: [f] })]; };
  assert.equal((await post([w.kid['ليلى']]))[1].s, 400);
  await w.ok(w.c['أبو ليلى'].post(`/api/p/consent/${w.kid['ليلى']}`, { photo_ok: 1, group_ok: 0 }));
  await w.ok(w.c['أبو عمر'].post(`/api/p/consent/${w.kid['عمر']}`, { photo_ok: 1, group_ok: 1 }));
  assert.equal((await post([w.kid['ليلى'], w.kid['عمر']]))[1].s, 400); // ليلى من غير موافقة على الجماعي
  const [f, r] = await post([w.kid['ليلى']]); await w.ok(r);
  assert.equal((await w.c['أبو ليلى'].get(`/api/files/${f}`)).s, 200);
  for (const who of ['أبو عمر', 'أبو زين', 'مي', 'سامي']) await w.no(w.c[who].get(`/api/files/${f}`), 404);
  assert.equal((await w.client().get(`/api/files/${f}`)).s, 401);
});

test('نشاط مستني موافقة المديرة ما يظهرش للأهل', async (t) => {
  const w = await use(t); await w.ok(w.boss.post('/api/settings', { approve_posts: 1 })); await w.ok(w.c['أبو ليلى'].post(`/api/p/consent/${w.kid['ليلى']}`, { photo_ok: 1, group_ok: 1 }));
  const f = await w.file('هدى'), { id } = await w.ok(w.c['هدى'].post('/api/posts', { ids: [w.kid['ليلى']], title: 'رسم', files: [f] }));
  await w.no(w.c['أبو ليلى'].get(`/api/files/${f}`), 404); await w.no(w.c['هدى'].post(`/api/posts/${id}`, { ok: 1 }), 403);
  await w.ok(w.boss.post(`/api/posts/${id}`, { ok: 1 })); assert.equal((await w.c['أبو ليلى'].get(`/api/files/${f}`)).s, 200);
});

test('ملف حد تاني ما ينفعش يتربط، ونوع الملف بيتفحص', async (t) => {
  const w = await use(t), f = await w.file('هدى');
  assert.notEqual((await w.c['أبو ليلى'].post(`/api/children/${w.kid['ليلى']}/photo`, { file: f })).s, 200);
  await w.no(w.c['هدى'].post('/api/files', { data: `data:image/png;base64,${Buffer.from('<svg onload=1>').toString('base64')}` }), 400);
});

test('الموظف اللي وقف وولي الأمر اللي اتشال بيخرجوا فوراً', async (t) => {
  const w = await use(t);
  await w.ok(w.boss.post(`/api/users/${w.id['هدى']}/stop`)); await w.no(w.c['هدى'].get('/api/me'), 401);
  await w.ok(w.boss.post(`/api/children/${w.kid['ليلى']}/guardian/${w.id['أبو ليلى']}/remove`)); await w.no(w.c['أبو ليلى'].get('/api/me'), 401);
});

test('رابط الدعوة مرة واحدة، وكلمة السر الغلط بتتقفل بعد كام محاولة', async (t) => {
  const w = await use(t), r = await w.ok(w.boss.post('/api/staff', { name: 'جديدة', phone: '01222222222', role: 'teacher' })), url = `/api/invite/${r.invite.path.split('/').pop()}`;
  await w.no(w.client().post(url, { password: 'short' }), 400); await w.ok(w.client().post(url, { password: 'long-pass-1' })); assert.notEqual((await w.client().post(url, { password: 'long-pass-2' })).s, 200);
  let last; for (let i = 0; i < 12; i++) last = await w.client().post('/api/login', { phone: '01222222222', password: 'nope-nope' });
  assert.equal(last.s, 429);
});
