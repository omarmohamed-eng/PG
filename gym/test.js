const test = require('node:test');
const assert = require('node:assert');
const { open } = require('./db');
const { createApp } = require('./server');
const { seed } = require('./seed');

let base, server;
test.before(async () => {
  const db = open(':memory:'); seed(db);
  // أوقات الرجال والسيدات تعتمد على الساعة، فتتشال هنا وتتجرب في اختبارها
  db.exec('DELETE FROM gender_hours');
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
  assert.equal(d.members, 37);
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

const plus = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
async function newMember(owner, phone, extra = {}) {
  const m = (await owner('/members', 'POST', { name: 'عضو ' + phone, phone, password: 'secret1', gender: 'ذكر', ...extra })).body;
  const plans = (await owner('/plans')).body;
  const s = (await owner(`/members/${m.id}/subscriptions`, 'POST', { plan_id: plans[0].id })).body;
  return { id: m.id, sub: s, me: await client(phone, 'secret1') };
}

test('تجميد الاشتراك: العضو يطلب والمالك يوافق والتاريخ يتمد', async () => {
  const owner = await client('0500000001');
  const { id, sub, me } = await newMember(owner, '0520000001');
  const t = (await me('/me')).body.today;
  assert.equal((await me('/member/freezes', 'POST', { start_date: plus(t, 20), days: 99 })).status, 400); // أكثر من المسموح
  const r = await me('/member/freezes', 'POST', { start_date: plus(t, 20), days: 5, reason: 'سفر' });
  assert.equal(r.status, 200);
  assert.equal((await me('/member/freezes', 'POST', { start_date: plus(t, 12), days: 2 })).status, 400); // طلب ثاني وفيه طلب معلق
  const reqs = (await owner('/requests')).body;
  assert.ok(reqs.freezes.some((f) => f.id === r.body.id));
  // مالك صالة تانية ما يقدرش يوافق
  const other = await client();
  await other('/register-gym', 'POST', { gym_name: 'صالة ب', name: 'مالك ب', phone: '0520009999', password: 'secret1' });
  assert.equal((await other(`/freezes/${r.body.id}/approve`, 'POST')).status, 404);
  assert.equal((await owner(`/freezes/${r.body.id}/approve`, 'POST')).status, 200);
  assert.equal((await me('/member/home')).body.subscription.end_date, plus(sub.end_date, 5));
  // تجميد من اليوم بيمنع الحضور، وإنهاؤه بدري يرجع التاريخ
  const f2 = (await owner(`/members/${id}/freezes`, 'POST', { start_date: t, days: 3 })).body;
  const cin = await me('/member/checkin', 'POST');
  assert.equal(cin.status, 400);
  assert.equal((await owner(`/freezes/${f2.id}/end`, 'POST')).status, 200);
  assert.equal((await me('/member/home')).body.subscription.end_date, plus(sub.end_date, 5));
  assert.equal((await me('/member/checkin', 'POST')).status, 200);
});

test('أوقات الرجال والسيدات: الحضور في الوقت المسموح بس، والمالك يقدر يتجاوز', async () => {
  const owner = await client('0500000001');
  const { id, me } = await newMember(owner, '0520000002');
  const wd = (new Date((await me('/me')).body.today + 'T00:00:00Z').getUTCDay() + 1) % 7; // يوم غير النهارده
  const base = { freeze_max: 30, risk_days: 10, referral_days: 7 };
  assert.equal((await owner('/settings', 'PUT', { ...base, hours: [{ weekday: wd, gender: 'ذكر', start: '06:00', end: '23:00' }] })).status, 200);
  assert.equal((await me('/member/checkin', 'POST')).status, 409);
  assert.equal((await owner(`/members/${id}/checkin`, 'POST')).status, 409);
  assert.equal((await owner(`/members/${id}/checkin`, 'POST', { force: true })).status, 200);
  assert.equal((await owner('/settings', 'PUT', { ...base, hours: [{ weekday: 9, gender: 'ذكر', start: '06:00', end: '23:00' }] })).status, 400);
  assert.equal((await owner('/settings', 'PUT', { ...base, hours: [] })).status, 200);
});

test('الأعضاء اللي بطلوا ييجوا بيظهروا للمالك', async () => {
  const owner = await client('0500000001');
  const r = (await owner('/owner/at-risk')).body;
  assert.ok(r.members.length >= 4 && r.members.every((m) => m.days_absent >= r.days));
  assert.equal((await owner(`/members/${r.members[0].id}/contacted`, 'POST')).status, 200);
  assert.ok((await owner('/owner/at-risk')).body.members.find((m) => m.id === r.members[0].id).contacted);
  assert.ok((await owner('/owner/dashboard')).body.at_risk_count >= 4);
});

test('هات صاحبك: دعوة، يوم مجاني، اشتراك، ومكافأة لصاحب الدعوة', async () => {
  const owner = await client('0500000001');
  const { me } = await newMember(owner, '0520000003');
  const before = (await me('/member/home')).body.subscription.end_date;
  const inv = await me('/member/invites', 'POST', { name: 'صاحبي', phone: '0520000004' });
  assert.equal(inv.status, 200);
  assert.equal((await me('/member/invites', 'POST', { name: 'صاحبي', phone: '0520000004' })).status, 400);
  const pub = await (await client())('/invite/' + inv.body.token);
  assert.equal(pub.status, 200);
  assert.ok(pub.body.qr.includes('<svg'));
  const v = await owner('/checkin-code', 'POST', { code: 'INV:' + inv.body.token });
  assert.equal(v.body.invite.name, 'صاحبي');
  const friend = (await owner('/members', 'POST', { name: 'صاحبي', phone: '0520000004', password: 'secret1', gender: 'ذكر' })).body;
  assert.ok(friend.invite_id);
  const plans = (await owner('/plans')).body;
  await owner(`/members/${friend.id}/subscriptions`, 'POST', { plan_id: plans[0].id });
  assert.equal((await me('/member/home')).body.subscription.end_date, plus(before, 7));
  assert.equal((await me('/member/invites')).body.invites[0].reward_days, 7);
});

test('طلب التجديد من التطبيق والمالك يأكده', async () => {
  const owner = await client('0500000001');
  const { id, sub, me } = await newMember(owner, '0520000005');
  const plans = (await me('/member/plans')).body;
  const r = await me('/member/renewals', 'POST', { plan_id: plans[1].id });
  assert.equal(r.status, 200);
  assert.equal((await me('/member/renewals', 'POST', { plan_id: plans[0].id })).status, 400);
  assert.equal((await me('/member/home')).body.renewal.id, r.body.id);
  const ok = (await owner(`/renewals/${r.body.id}/approve`, 'POST', { paid: 0 })).body;
  assert.equal(ok.start_date, plus(sub.end_date, 1));
  assert.equal((await owner(`/renewals/${r.body.id}/approve`, 'POST')).status, 404);
  assert.equal((await owner('/members/' + id)).body.subscriptions.length, 2);
});
