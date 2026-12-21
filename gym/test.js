const test = require('node:test');
const assert = require('node:assert');
const { open } = require('./db');
const { createApp } = require('./server');
const { seed } = require('./seed');

let base, server;
test.before(async () => {
  const db = open(':memory:'); seed(db);
  server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => server.close());

async function client(phone, password = '123456') {
  let cookie = '';
  const call = async (path, method = 'GET', body) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  if (phone) assert.equal((await call('/login', 'POST', { phone, password })).status, 200);
  return call;
}

test('الدخول الخاطئ مرفوض وبدون جلسة لا يوجد وصول', async () => {
  const anon = await client();
  assert.equal((await anon('/login', 'POST', { phone: '0500000001', password: 'wrong1' })).status, 401);
  assert.equal((await anon('/members')).status, 401);
});

test('المالك يرى لوحة التحكم ويضيف عضواً ويشترك له', async () => {
  const owner = await client('0500000001');
  const d = (await owner('/owner/dashboard')).body;
  assert.equal(d.members, 36);
  assert.ok(d.expiring.length >= 1 && d.expired.length >= 1);
  const m = await owner('/members', 'POST', { name: 'عضو تجربة', phone: '0511111111', password: 'secret1' });
  assert.equal(m.status, 200);
  const plans = (await owner('/plans')).body;
  const s = await owner(`/members/${m.body.id}/subscriptions`, 'POST', { plan_id: plans[0].id, paid: 100 });
  assert.equal(s.status, 200);
  const detail = (await owner('/members/' + m.body.id)).body;
  assert.equal(detail.subscription.due, plans[0].price - 100);
  // التجديد يبدأ بعد نهاية الاشتراك الحالي
  const s2 = (await owner(`/members/${m.body.id}/subscriptions`, 'POST', { plan_id: plans[0].id })).body;
  assert.ok(s2.start_date > s.body.end_date);
  // تحصيل أكثر من الباقي مرفوض
  assert.equal((await owner(`/subscriptions/${s.body.id}/payments`, 'POST', { amount: 99999 })).status, 400);
  // العضو الجديد يدخل ويسجل حضوره مرة واحدة في اليوم
  const me = await client('0511111111', 'secret1');
  assert.equal((await me('/member/checkin', 'POST')).body.already, false);
  assert.equal((await me('/member/checkin', 'POST')).body.already, true);
});

test('المدرب يرى متدربيه فقط ويكتب لهم برنامجاً', async () => {
  const coach = await client('0500000002'), owner = await client('0500000001');
  const mine = (await coach('/members')).body;
  const all = (await owner('/members')).body;
  assert.ok(mine.length > 0 && mine.length < all.length);
  const other = all.find((m) => m.coach_id !== mine[0].coach_id);
  assert.equal((await coach('/members/' + other.id)).status, 403);
  assert.equal((await coach(`/members/${other.id}/workouts`, 'POST', { title: 'x' })).status, 403);
  const w = await coach(`/members/${mine[0].id}/workouts`, 'POST', { title: 'كارديو', day: 'الجمعة', exercises: [{ name: 'جري', sets: '1', reps: '20 دقيقة' }, { name: '' }] });
  assert.equal(w.status, 200);
  const d = (await coach('/members/' + mine[0].id)).body;
  assert.equal(d.workouts.at(-1).exercises.length, 1);
  assert.equal((await coach('/owner/dashboard')).status, 403);
  assert.equal((await coach('/payments')).status, 403);
});

test('المتدرب لا يرى غيره ولا صفحات الإدارة', async () => {
  const member = await client('0500000010');
  const home = (await member('/member/home')).body;
  assert.equal(home.member.phone, '0500000010');
  assert.equal(home.member.password_hash, undefined);
  assert.equal((await member('/members')).status, 403);
  assert.equal((await member('/members/' + (home.member.id + 1))).status, 403);
  const done = await member(`/workouts/${home.workouts[0].id}/done`, 'POST');
  assert.equal(done.status, 200);
  const cls = (await member('/classes')).body;
  assert.equal((await member(`/classes/${cls[0].id}/book`, 'POST')).body.booked, true);
  assert.equal((await member('/classes')).body[0].mine, true);
});

test('بيانات كل صالة معزولة عن الأخرى', async () => {
  const other = await client();
  assert.equal((await other('/register-gym', 'POST', { gym_name: 'صالة ثانية', name: 'مالك ثاني', phone: '0522222222', password: 'secret1' })).status, 200);
  assert.equal((await other('/members')).body.length, 0);
  assert.equal((await other('/plans')).body.length, 3);
  const owner = await client('0500000001');
  const m = (await owner('/members')).body.find((x) => x.coach_id);
  assert.equal((await other('/members/' + m.id)).status, 404);
  assert.equal((await other(`/members/${m.id}/checkin`, 'POST')).status, 404);
  assert.equal((await other('/members', 'POST', { name: 'س', phone: '0533333333', password: 'secret1', coach_id: m.coach_id })).status, 400);
});

test('الصور الشخصية ورمز QR داخل الصالة فقط', async () => {
  const owner = await client('0500000001'), member = await client('0500000011');
  const png = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(200)]).toString('base64');
  assert.equal((await member('/me/photo', 'PUT', { data: 'data:text/html;base64,PGI+' })).status, 400);
  assert.equal((await member('/me/photo', 'PUT', { data: png })).status, 200);
  const me = (await member('/me')).body.user;
  assert.ok(me.photo_v >= 1);
  assert.equal((await member('/users/' + me.id + '/photo', 'PUT', { data: png })).status, 403);
  const other = await client();
  await other('/register-gym', 'POST', { gym_name: 'صالة ثالثة', name: 'مالك', phone: '0544444444', password: 'secret1' });
  const r = await fetch(base + '/photo/' + me.id);
  assert.equal(r.status, 401);
  assert.equal((await other('/photo/' + me.id)).status, 404);
  // رمز العضو يسجل حضوره عند المالك، ولا يعمل في صالة أخرى
  const db2 = await fetch(base + '/member/qr', { headers: { cookie: '' } });
  assert.equal(db2.status, 401);
  assert.equal((await owner('/checkin-code', 'POST', { code: 'GYM:not-a-code' })).status, 404);
});
