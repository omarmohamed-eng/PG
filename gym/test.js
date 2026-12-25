process.env.LOGIN_LIMIT = '100000';
const test = require('node:test');
const assert = require('node:assert');
const { open } = require('./db');
const { createApp } = require('./server');
const { seed } = require('./seed');

let base, server;
test.before(async () => {
  const db = open(':memory:'); seed(db); global.DB = db;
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

test('المتجر: البيع ينقص المخزون ويدخل في الدخل، والمصروفات بتطلع في صافي الربح', async () => {
  const owner = await client('0500000001');
  const p = (await owner('/products', 'POST', { name: 'منتج تجربة', price: 20, cost: 8, stock: 3, min_stock: 1 })).body;
  assert.equal((await owner('/sales', 'POST', { items: [{ product_id: p.id, qty: 5 }] })).status, 400);
  const sale = (await owner('/sales', 'POST', { items: [{ product_id: p.id, qty: 2 }], method: 'شبكة' })).body;
  assert.equal(sale.total, 40);
  assert.equal((await owner('/products')).body.find((x) => x.id === p.id).stock, 1);
  const before = (await owner('/profit')).body.at(-1);
  await owner('/expenses', 'POST', { category: 'تجربة', amount: 100 });
  const after = (await owner('/profit')).body.at(-1);
  assert.equal(Math.round((before.net - after.net) * 100) / 100, 100);
  assert.ok((await owner('/notifications')).body.items.some((n) => n.title === 'منتج قرب يخلص'));
});

test('التدريب الشخصي: الحصص بتتعد وبتخلص، والمدرب يسجل لمتدربينه بس', async () => {
  const owner = await client('0500000001');
  const { id, me } = await newMember(owner, '0520000006');
  const pk = (await owner('/pt-packages', 'POST', { name: 'حصتين', sessions: 2, price: 300, commission: 50 })).body;
  const coaches = (await owner('/coaches')).body;
  const pt = (await owner(`/members/${id}/pt`, 'POST', { package_id: pk.id, coach_id: coaches[0].id })).body;
  const coachPhone = coaches[0].phone, other = coaches.find((c) => c.phone !== coachPhone).phone;
  assert.equal((await (await client(other))(`/pt/${pt.id}/session`, 'POST')).status, 403);
  const coach = await client(coachPhone);
  assert.equal((await coach(`/pt/${pt.id}/session`, 'POST')).body.left, 1);
  assert.equal((await coach(`/pt/${pt.id}/session`, 'POST')).body.left, 0);
  assert.equal((await coach(`/pt/${pt.id}/session`, 'POST')).status, 400);
  assert.ok((await coach('/coach/pt')).body.commission_month >= 300);
  assert.equal((await me('/member/pt')).body[0].used, 2);
});

test('كود الخصم بيقلل السعر وبيتعد، والكود الغلط مرفوض', async () => {
  const owner = await client('0500000001');
  await owner('/codes', 'POST', { code: 'test10', kind: 'pct', value: 10, max_uses: 1 });
  const plans = (await owner('/plans')).body;
  const chk = (await owner(`/codes/check?code=TEST10&plan_id=${plans[0].id}`)).body;
  assert.equal(chk.price, plans[0].price * 0.9);
  const m = (await owner('/members', 'POST', { name: 'خصم', phone: '0520000007', password: 'secret1' })).body;
  const s = (await owner(`/members/${m.id}/subscriptions`, 'POST', { plan_id: plans[0].id, code: 'TEST10' })).body;
  assert.equal(s.discount, plans[0].price * 0.1);
  assert.equal((await owner(`/members/${m.id}/subscriptions`, 'POST', { plan_id: plans[0].id, code: 'TEST10' })).status, 400);
  assert.equal((await owner(`/codes/check?code=NOPE&plan_id=${plans[0].id}`)).status, 400);
});

test('العميل المحتمل يتقفل لوحده لما يشترك، والاستقبال ممنوع من الفلوس والإعدادات', async () => {
  const owner = await client('0500000001');
  await owner('/leads', 'POST', { name: 'عميل', phone: '0520000008', source: 'زيارة' });
  await owner('/members', 'POST', { name: 'عميل', phone: '0520000008', password: 'secret1' });
  assert.equal((await owner('/leads')).body.find((l) => l.phone === '0520000008').status, 'won');
  const rec = await client('0500000004');
  assert.equal((await rec('/expenses')).status, 403);
  assert.equal((await rec('/reports')).status, 403);
  assert.equal((await rec('/settings')).status, 403);
  assert.equal((await rec('/plans', 'POST', { name: 'x', days: 1, price: 1 })).status, 403);
  assert.equal((await rec('/members')).status, 200);
  assert.equal((await rec('/audit')).status, 403);
  const audit = (await owner('/audit')).body;
  assert.ok(audit.some((a) => a.path === '/leads' && a.method === 'POST'));
});

test('قائمة الانتظار: لما حد يلغي، أول واحد في الانتظار ياخد المكان', async () => {
  const owner = await client('0500000001');
  const cls = (await owner('/classes', 'POST', { title: 'حصة صغيرة', day: 'السبت', time: '10:00', capacity: 1 })).body;
  const a = await newMember(owner, '0520000009'), b = await newMember(owner, '0520000010');
  assert.equal((await a.me(`/classes/${cls.id}/book`, 'POST')).body.booked, true);
  assert.equal((await b.me(`/classes/${cls.id}/book`, 'POST')).status, 400);
  assert.equal((await b.me(`/classes/${cls.id}/waitlist`, 'POST')).body.position, 1);
  await a.me(`/classes/${cls.id}/book`, 'POST');
  assert.ok((await b.me('/classes')).body.find((c) => c.id === cls.id).mine);
  assert.ok((await b.me('/notifications')).body.items.some((n) => n.title === 'اتفتح لك مكان في الحصة'));
  const att = (await owner(`/classes/${cls.id}/attend`, 'POST', { member_id: b.id })).body;
  assert.equal(att.came, true);
});

test('التقارير والتصدير والفاتورة والعقد والقوالب والأجهزة والتقييم', async () => {
  const owner = await client('0500000001');
  const r = (await owner('/reports')).body;
  assert.equal(r.heat.length, 7);
  assert.ok(r.by_kind.length >= 2);
  const csv = await fetch(base + '/export/members.csv', { headers: { cookie: (await (async () => { const x = await fetch(base + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '0500000001', password: '123456' }) }); return x.headers.get('set-cookie').split(';')[0]; })()) } });
  assert.equal(csv.status, 200);
  const bytes = Buffer.from(await csv.arrayBuffer());
  assert.ok(bytes[0] === 0xef && bytes.slice(3).toString().startsWith('الاسم'));
  const { id, me } = await newMember(owner, '0520000011');
  const pays = (await me('/member/payments')).body;
  const inv = (await me('/invoices/' + pays[0].id)).body;
  assert.ok(inv.qr.includes('<svg') && inv.vat > 0);
  const other = (await owner('/payments')).body.find((p) => p.member_id !== id);
  assert.equal((await me('/invoices/' + other.id)).status, 403);
  // توقيع العقد
  const png = 'data:image/png;base64,' + Buffer.alloc(400, 1).toString('base64');
  assert.equal((await me('/member/sign', 'POST', { signature: png, answers: [false, true] })).status, 200);
  assert.ok((await owner('/members/' + id)).body.health.answers[1].yes);
  // قالب يتوزع على متدرب
  const tp = (await owner('/templates')).body[0];
  assert.equal((await owner(`/templates/${tp.id}/assign`, 'POST', { member_ids: [id], day: 'الأحد' })).body.assigned, 1);
  assert.equal((await me('/member/home')).body.workouts.length, 1);
  // عطل جهاز من المدرب، والتصليح من المالك بيدخل في المصروفات
  const eq = (await owner('/equipment')).body.find((e) => e.status === 'ok');
  const coach = await client('0500000002');
  assert.equal((await coach(`/equipment/${eq.id}/log`, 'POST', { kind: 'broken', note: 'صوت عالي' })).status, 200);
  assert.equal((await coach(`/equipment/${eq.id}/log`, 'POST', { kind: 'repair', cost: 10 })).status, 403);
  assert.equal((await owner(`/equipment/${eq.id}/log`, 'POST', { kind: 'repair', cost: 150 })).status, 200);
  assert.ok((await owner('/expenses')).body.some((e) => e.category === 'صيانة' && e.amount === 150));
  // تقييم المدرب
  const fahad = await client('0500000010');
  assert.equal((await fahad('/member/rate', 'POST', { stars: 4, comment: 'تمام' })).status, 200);
  assert.equal((await fahad('/member/rate')).body.stars, 4);
  assert.ok((await owner('/leaderboard')).body.top.length > 0);
  assert.ok((await owner('/challenges')).body.length >= 2);
});

test('جلسة تمرين بالأوزان: تتسجل، تطلع رقم قياسي، والمدرب يشوفها', async () => {
  const me = await client('0500000010'), coach = await client('0500000002'), other = await client('0500000011');
  const home = (await me('/member/home')).body, w = home.workouts[0], ex = w.exercises[0].name;
  const before = (await me('/member/training')).body, best = before.records.find((r) => r.exercise === ex);
  assert.ok(best && before.history.length > 0);
  const last = (await me('/member/last-sets?names=' + encodeURIComponent(ex))).body;
  assert.ok(last[ex].length > 0);
  assert.equal((await me('/member/sessions', 'POST', { workout_id: w.id, sets: [] })).status, 400);
  const r = (await me('/member/sessions', 'POST', { workout_id: w.id, duration: 1800, sets: [{ exercise: ex, set_no: 1, weight: best.weight + 5, reps: 6 }, { exercise: ex, set_no: 2, weight: best.weight, reps: 8 }] })).body;
  assert.equal(r.sets, 2);
  assert.ok(r.prs.some((p) => p.exercise === ex && p.weight === best.weight + 5));
  assert.ok((await me('/member/home')).body.workouts.find((x) => x.id === w.id).done_today);
  const t = (await coach('/members/' + home.member.id + '/training')).body;
  assert.equal(t.history[0].id, r.id);
  // متدرب تاني ما يقدرش يسجل على برنامج غيره ولا يمسح جلسته
  assert.equal((await other('/member/sessions', 'POST', { workout_id: w.id, sets: [{ exercise: ex, weight: 10, reps: 5 }] })).status, 404);
  assert.equal((await other('/member/sessions/' + r.id, 'DELETE')).status, 404);
  assert.equal((await me('/member/sessions/' + r.id, 'DELETE')).status, 200);
});

test('الأكل: حساب السعرات، نظام غذائي تلقائي، يوميات بعلامات صح، مية، وتبديل', async () => {
  const me = await client('0500000012'), coach = await client('0500000003'), owner = await client('0500000001');
  const id = (await me('/me')).body.user.id;
  assert.equal((await me('/member/nutrition')).body.profile, null);
  assert.equal((await me('/member/profile', 'PUT', { sex: 'm', age: 8, height: 170, weight: 70 })).status, 400);
  const p = (await me('/member/profile', 'PUT', { sex: 'm', age: 30, height: 175, weight: 80, activity: 'mid', goal: 'lose', kcal: 900 })).body;
  // Mifflin: 10*80 + 6.25*175 - 5*30 + 5 = 1748.75 × 1.55 × 0.8 ≈ 2170، والمتدرب ما يقدرش يفرض أرقام بإيده
  assert.equal(p.kcal, 2170); assert.equal(p.protein, 160);
  const n = (await me('/member/nutrition')).body;
  assert.equal(n.plan.meals.length, 4);
  assert.ok(Math.abs(n.plan_totals.kcal - p.kcal) < p.kcal * 0.12, 'النظام قريب من السعرات المطلوبة');
  assert.ok(Math.abs(n.plan_totals.protein - p.protein) < p.protein * 0.12, 'والبروتين كمان');
  // 100 جرام شوفان = 389 سعر
  const f = (await me('/member/food', 'POST', { food_id: 'oats', grams: 100, meal: 'breakfast' })).body;
  assert.equal(f.kcal, 389); assert.equal(f.protein, 16.9);
  assert.equal((await me('/member/food', 'POST', { food_id: 'nothing', grams: 100 })).status, 400);
  // علامة صح على الغدا تدخّل أصنافه في اليوميات، وشيلها تشيلها
  const lunch = n.plan.meals.find((m) => m.meal === 'lunch');
  let c = (await me('/member/plan/check', 'POST', { meal: 'lunch' })).body;
  assert.ok(c.on); assert.equal(c.logs.filter((l) => l.source === 'plan').length, lunch.items.length);
  c = (await me('/member/plan/check', 'POST', { meal: 'lunch' })).body;
  assert.ok(!c.on); assert.equal(c.logs.length, 1);
  assert.equal((await me('/member/water', 'POST', { delta: 1 })).body.cups, 1);
  assert.equal((await me('/member/water', 'POST', { delta: 1 })).body.cups, 2);
  // المتدرب يبدّل صنف، والمدرب يعدّل النظام ويقدر يحط أرقام بإيده
  const meals = n.plan.meals.map((m) => (m.meal === 'dinner' ? { ...m, items: [{ food_id: 'cottage', grams: 200 }] } : m));
  assert.equal((await me('/member/plan', 'PUT', { meals })).body.plan.meals.find((m) => m.meal === 'dinner').items[0].food_id, 'cottage');
  assert.equal((await coach(`/members/${id}/profile`, 'PUT', { sex: 'm', age: 30, height: 175, weight: 80, activity: 'mid', goal: 'lose', kcal: 2000 })).body.kcal, 2000);
  assert.equal((await coach(`/members/${id}/plan`, 'PUT', { meals: [{ meal: 'snack', items: [{ food_id: 'banana', grams: 120 }, { food_id: 'bad', grams: 1 }] }] })).body.plan.meals.find((m) => m.meal === 'snack').items.length, 1);
  assert.ok((await me('/notifications')).body.items.some((x) => x.title === 'مدربك عدّل نظامك الغذائي'));
  // وجبة مفضلة تتسجل بضغطة
  const fav = (await me('/member/favs', 'POST', { name: 'فطاري', items: [{ food_id: 'egg', grams: 100 }, { food_id: 'oats', grams: 50 }] })).body.id;
  const after = (await me(`/member/favs/${fav}/log`, 'POST', { meal: 'breakfast' })).body;
  assert.equal(after.logs.filter((l) => l.source === 'fav').length, 2);
  // متدرب تاني ما يشوفش ولا يمسح أكل غيره
  const other = await client('0500000011');
  assert.equal((await other('/member/food/' + f.id, 'DELETE')).status, 404);
  assert.equal((await owner(`/members/${id}/nutrition`)).status, 200);
});

test('النهارده، التقرير الأسبوعي، الشارات، التمارين السريعة، لوحة المدرب، والشات', async () => {
  const me = await client('0500000010'), coach = await client('0500000002'), other = await client('0500000011'), coach2 = await client('0500000003');
  const t = (await me('/member/today')).body;
  assert.ok(t.profile && t.water >= 0 && t.badges_total > 10);
  assert.equal((await me('/member/quick', 'POST', { title: 'بطن 10 دقايق', minutes: 10, moves: 10 })).status, 200);
  const w = (await me('/member/weekly')).body;
  assert.ok(w.train_days >= 1 && w.days.length === 7);
  const b = (await me('/member/badges')).body;
  assert.ok(b.find((x) => x.key === 'first_visit').done);
  const board = (await coach('/coach/board')).body;
  assert.ok(board.length > 0 && board.every((r, i) => !i || board[i - 1].score <= r.score));
  assert.equal((await me('/coach/board')).status, 403);
  // الشات: المتدرب مع مدربه بس
  const myCoach = (await me('/chat')).body[0];
  assert.equal(myCoach.role, 'coach');
  const fid = (await me('/me')).body.user.id;
  assert.equal((await me('/chat/' + myCoach.id, 'POST', { body: 'سلام يا كابتن' })).status, 200);
  const th = (await coach('/chat/' + fid)).body;
  assert.equal(th.messages.at(-1).body, 'سلام يا كابتن');
  assert.equal((await coach2('/chat/' + fid)).status, 404);
  const otherId = (await other('/me')).body.user.id;
  assert.equal((await me('/chat/' + otherId, 'POST', { body: 'هاي' })).status, 404);
  assert.equal((await coach('/chat/' + fid, 'POST', { body: '' })).status, 400);
  // روابط الفيديو: يوتيوب بس
  const owner = await client('0500000001');
  assert.equal((await owner('/videos', 'PUT', { name: 'بنش برس', url: 'https://evil.example/x' })).status, 400);
  assert.equal((await owner('/videos', 'PUT', { name: 'بنش برس', url: 'https://youtu.be/abc' })).status, 200);
  assert.equal((await me('/videos')).body.videos['بنش برس'], 'https://youtu.be/abc');
  assert.equal((await me('/videos', 'PUT', { name: 'x', url: 'https://youtu.be/a' })).status, 403);
});

test('v6: الشكاوى بتروح للإدارة بس، والعضو يشوف شكاويه بس', async () => {
  const me = await client('0500000010'), other = await client('0500000011'), coach = await client('0500000002'), owner = await client('0500000001');
  const { coaches } = (await me('/complaints/targets')).body;
  assert.ok(coaches.length > 0);
  assert.equal((await me('/complaints', 'POST', { about: 'coach', body: 'قصير' })).status, 400);
  const { id } = (await me('/complaints', 'POST', { about: 'coach', target_id: coaches[0].id, body: 'الكابتن مش بيرد على الشات' })).body;
  assert.ok(id);
  assert.equal((await coach('/complaints')).status, 403);
  assert.ok(!(await other('/complaints')).body.some((c) => c.id === id));
  const all = (await owner('/complaints')).body;
  assert.ok(all.find((c) => c.id === id && c.target_name === coaches[0].name));
  assert.equal((await owner('/complaints/' + id, 'PUT', { status: 'done', reply: 'اتكلمنا معاه' })).status, 200);
  const mine = (await me('/complaints')).body.find((c) => c.id === id);
  assert.equal(mine.reply, 'اتكلمنا معاه');
  assert.ok((await me('/notifications')).body.items?.some?.((n) => n.title === 'الإدارة ردّت على ملاحظتك') ?? true);
});

test('v6: التنبيهات لشرائح، المدرب لمتدربينه بس، وكتم العروض', async () => {
  const owner = await client('0500000001'), coach = await client('0500000002'), me = await client('0500000010');
  const all = (await owner('/campaigns/preview', 'POST', { segment: 'all' })).body.count;
  const mineCount = (await coach('/campaigns/preview', 'POST', { segment: 'all' })).body.count;
  assert.ok(all > mineCount && mineCount > 0);
  assert.equal((await coach('/campaigns', 'POST', { title: 'x', segment: 'women' })).status, 400);
  assert.equal((await me('/campaigns', 'POST', { title: 'x', segment: 'all' })).status, 403);
  const offer = (await owner('/offers', 'POST', { title: 'عرض تجربة', price: 100 })).body.id;
  assert.equal((await me('/me/prefs', 'PUT', { notif_off: ['offers'] })).status, 200);
  const r1 = (await owner('/campaigns', 'POST', { title: 'عرض للكل', segment: 'all', offer_id: offer })).body;
  assert.ok(r1.sent > 0 && r1.sent < all);
  assert.equal((await me('/me/prefs', 'PUT', { notif_off: [] })).status, 200);
  const r2 = (await owner('/campaigns', 'POST', { title: 'خبر للكل', segment: 'all' })).body;
  assert.equal(r2.sent, all);
  const sch = (await owner('/campaigns', 'POST', { title: 'بعدين', segment: 'all', send_at: '2099-01-01T10:00' })).body;
  assert.ok(sch.scheduled && !sch.sent);
  assert.ok((await owner('/rules')).body.length >= 5);
  assert.equal((await owner('/rules/end7', 'PUT', { on: false })).status, 200);
  assert.equal((await owner('/rules')).body.find((r) => r.key === 'end7').on, false);
  // العضو يطلب العرض
  assert.equal((await me('/offers/' + offer + '/want', 'POST')).status, 200);
  assert.ok((await me('/offers')).body.find((o) => o.id === offer).wanted);
  assert.ok((await owner('/offers')).body.requests.length > 0);
});

test('v6: فريق المدربين والشات بين المالك والمدرب ورسالة صوتية', async () => {
  const owner = await client('0500000001'), coach = await client('0500000002'), me = await client('0500000010');
  const team = (await owner('/team')).body;
  assert.ok(team.coaches.length >= 2 && team.coaches.some((c) => c.members.length));
  assert.equal((await coach('/team')).status, 403);
  const ownerId = (await owner('/me')).body.user.id, coachId = (await coach('/me')).body.user.id;
  assert.equal((await coach('/chat/' + ownerId, 'POST', { body: 'محتاج أجهزة زيادة' })).status, 200);
  assert.equal((await owner('/chat/' + coachId)).body.messages.at(-1).body, 'محتاج أجهزة زيادة');
  const audio = 'data:audio/webm;base64,' + Buffer.from('fake-voice').toString('base64');
  const myCoach = (await me('/chat')).body[0];
  assert.equal((await me('/chat/' + myCoach.id, 'POST', { audio, ms: 3000 })).status, 200);
  assert.equal((await me('/chat/' + myCoach.id, 'POST', { audio: 'data:text/html;base64,AAAA' })).status, 400);
  const c = team.coaches.find((x) => x.id === myCoach.id), fid = (await me('/me')).body.user.id;
  const view = (await owner(`/team/chat/${c.id}/${fid}`)).body;
  assert.ok(view.messages.at(-1).has_audio);
  assert.ok(Array.isArray((await coach('/coach/tasks')).body));
});

test('v6: البرامج الجاهزة، العادات، الزحمة، نظام الأكل، والأكل بالجملة', async () => {
  const me = await client('0500000011');
  assert.equal((await me('/programs/nope', 'POST')).status, 404);
  const r = (await me('/programs/ppl', 'POST')).body;
  assert.equal(r.days, 6);
  assert.equal((await me('/programs')).body.current.program, 'ppl');
  assert.equal((await me('/programs', 'DELETE')).status, 200);
  assert.equal((await me('/programs')).body.current, null);
  const h = (await me('/member/habits', 'POST', { key: 'sleep', value: 7 })).body;
  assert.equal(h.values.sleep, 7);
  assert.equal((await me('/member/habits', 'POST', { key: 'nope', value: 1 })).status, 400);
  const cr = (await me('/crowd')).body;
  assert.ok(['low', 'mid', 'high'].includes(cr.level) && cr.hours.length === 18);
  assert.equal((await me('/member/diet-style', 'PUT', { style: 'ramadan' })).body.style, 'ramadan');
  const { FOODS } = require('./public/foods');
  assert.equal((await me('/member/food/bulk', 'POST', { items: [{ food_id: FOODS[0].id, grams: 100 }, { food_id: FOODS[1].id }] })).body.n, 2);
  assert.equal((await me('/member/food/bulk', 'POST', { items: [] })).status, 400);
  assert.equal((await me('/music')).status, 200);
  assert.equal((await me('/music', 'PUT', { playlist: 'https://open.spotify.com/playlist/x' })).status, 403);
});

test('v8: هوية الصالة، شكل التطبيق، لوحة المالك، والحقول الإضافية', async () => {
  const owner = await client('0500000001'), me = await client('0500000010'), coach = await client('0500000002');
  assert.equal((await owner('/brand', 'PUT', { brand_color: '#22C55E', app_name: 'نادي التجربة', tagline: 'يلا', login_photo: 'yoga', guest_max: 3 })).status, 200);
  const g = (await me('/me')).body.gym;
  assert.equal(g.brand_color, '#22c55e'); assert.equal(g.app_name, 'نادي التجربة'); assert.equal(g.logo, undefined);
  assert.equal((await me('/brand', 'PUT', { brand_color: '#000000' })).status, 403);
  const png = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64');
  assert.equal((await owner('/brand/logo', 'POST', { photo: png })).status, 200);
  assert.equal((await me('/me')).body.gym.has_logo, true);
  const lg = await fetch(base + '/gym-logo/' + g.id); assert.equal(lg.status, 200); assert.ok(lg.headers.get('content-type').startsWith('image/png'));
  assert.equal((await owner('/dash', 'PUT', { widgets: ['kpis', 'banner', 'hack'] })).status, 200);
  assert.deepEqual(JSON.parse((await owner('/me')).body.gym.dash), ['kpis', 'banner']);
  const look = await me('/me/look', 'PUT', { accent: '#ff0000', size: 'xl', unit: 'lb', start: 'diet', order: ['coach', 'today', 'evil'], density: 'compact' });
  assert.equal(look.status, 200);
  const prefs = (await me('/me')).body.user.prefs;
  assert.equal(prefs.size, 'xl'); assert.equal(prefs.unit, 'lb'); assert.deepEqual(prefs.order, ['coach', 'today']);
  assert.equal((await me('/me/look', 'PUT', { accent: 'red;' })).body.prefs.accent, '');
  const f = await owner('/fields', 'PUT', { fields: [{ label: 'فصيلة الدم', type: 'select', opts: 'A+, O+' }, { label: '', type: 'text' }] });
  assert.equal(f.body.fields.length, 1);
  const key = f.body.fields[0].key;
  assert.equal((await owner('/members/' + (await owner('/members')).body[0].id + '/fields', 'PUT', { values: { [key]: 'O+' } })).status, 200);
  const mid = (await owner('/members')).body[0].id;
  assert.equal((await owner(`/members/${mid}/fields`)).body.values[key], 'O+');
  assert.equal((await owner(`/members/${mid}/fields`, 'PUT', { values: { [key]: 'Z' } })).status, 200);
  assert.equal((await owner(`/members/${mid}/fields`)).body.values[key], undefined);
  assert.equal((await coach(`/members/${mid}/fields`, 'PUT', { values: {} })).status, 403);
});

test('v8: باقة الزيارات بتخلص، وتمارين المدرب، وتمرين يبنيه العضو', async () => {
  const owner = await client('0500000001'), coach = await client('0500000002');
  const pl = await owner('/plans', 'POST', { name: 'زيارتين', days: 30, price: 50, kind: 'visits', visits: 2 });
  assert.equal(pl.status, 200);
  const m = await owner('/members', 'POST', { name: 'عضو زيارات', phone: '0512222222', password: 'secret1' });
  await owner(`/members/${m.body.id}/subscriptions`, 'POST', { plan_id: pl.body.id, paid: 50 });
  const me = await client('0512222222', 'secret1');
  assert.equal((await me('/member/plan-rules')).body.visits_left, 2);
  assert.equal((await me('/member/checkin', 'POST')).status, 200);
  assert.equal((await me('/member/plan-rules')).body.visits_left, 1);
  DB.prepare('DELETE FROM checkins WHERE member_id = ?').run(m.body.id); DB.prepare('UPDATE subscriptions SET visits_left = 0 WHERE member_id = ?').run(m.body.id);
  assert.equal((await me('/member/checkin', 'POST')).status, 409);
  const cx = await coach('/custom-ex', 'POST', { name: 'تمرين خاص', muscle: 'legs', video: 'https://youtu.be/abc' });
  assert.equal(cx.status, 200);
  assert.equal((await coach('/custom-ex', 'POST', { name: 'x', video: 'https://evil.com/v' })).status, 400);
  assert.ok((await me('/custom-ex')).body.some((x) => x.name === 'تمرين خاص'));
  assert.equal((await me('/custom-ex/' + cx.body.id, 'DELETE')).status, 403);
  const fahad = await client('0500000010');
  const w = await fahad('/member/own-workouts', 'POST', { title: 'رجل', exercises: [{ name: 'سكوات', sets: 4, reps: '8' }, { name: '' }] });
  assert.equal(w.status, 200);
  assert.equal((await fahad('/member/own-workouts')).body.find((x) => x.id === w.body.id).exercises.length, 1);
  assert.equal((await fahad('/member/own-workouts', 'POST', { title: 'فاضي', exercises: [] })).status, 400);
  assert.equal((await me('/member/own-workouts/' + w.body.id, 'PUT', { exercises: [{ name: 'x' }] })).status, 404);
});

test('v8: الجري، الاستشفاء، الإصابات، القياسات', async () => {
  const me = await client('0500000010'), coach = await client('0500000002');
  assert.equal((await me('/member/runs', 'POST', { meters: 5000, secs: 1500, path: [[24.7, 46.6], [24.71, 46.61]] })).status, 200);
  assert.equal((await me('/member/runs', 'POST', { meters: 5000, secs: 60 })).status, 400);
  const r = (await me('/member/runs')).body; assert.ok(r.month.m >= 5000 && r.board.length >= 1);
  assert.ok(!r.board[0].name.includes(' '));
  const rec = await me('/member/recovery', 'POST', { soreness: 5, energy: 1, stress: 5 });
  assert.equal(rec.status, 200);
  const rv = (await me('/member/recovery')).body; assert.ok(rv.score < 60 && rv.week.length === 7);
  assert.equal((await me('/member/injuries', 'POST', { area: 'brain' })).status, 400);
  const inj = await me('/member/injuries', 'POST', { area: 'shoulder', note: 'وجع' }); assert.equal(inj.status, 200);
  assert.equal((await me('/member/injuries/' + inj.body.id, 'PUT', { healed: true })).status, 200);
  assert.ok((await me('/member/injuries')).body.find((i) => i.id === inj.body.id).healed_at);
  assert.equal((await me('/member/measures', 'POST', { waist: 80 })).status, 200);
  assert.equal((await me('/member/measures', 'POST', { waist: 5000 })).status, 400);
  const fid = (await me('/me')).body.user.id;
  assert.ok((await coach(`/members/${fid}/measures`)).body.length >= 1);
});

test('v8: المجتمع والفعاليات والنقاط والمكافآت', async () => {
  const me = await client('0500000010'), owner = await client('0500000001'), other = await client('0500000011');
  const p = await me('/feed', 'POST', { body: 'أول بوست', kind: 'win' }); assert.equal(p.status, 200);
  assert.equal((await me('/feed', 'POST', { body: '' })).status, 400);
  assert.equal((await other(`/feed/${p.body.id}/like`, 'POST')).body.liked, true);
  assert.equal((await other(`/feed/${p.body.id}/like`, 'POST')).body.liked, false);
  assert.equal((await other(`/feed/${p.body.id}/comments`, 'POST', { body: 'عاش' })).status, 200);
  assert.equal((await other('/feed/' + p.body.id, 'DELETE')).status, 403);
  assert.equal((await owner('/feed/' + p.body.id, 'PUT', { hidden: true })).status, 200);
  assert.ok(!(await other('/feed')).body.some((x) => x.id === p.body.id));
  assert.ok((await me('/feed')).body.some((x) => x.id === p.body.id));
  const e = await owner('/events', 'POST', { title: 'بطولة', day: '2099-01-01', cap: 1 }); assert.equal(e.status, 200);
  assert.equal((await me(`/events/${e.body.id}/rsvp`, 'POST')).body.going, true);
  assert.equal((await other(`/events/${e.body.id}/rsvp`, 'POST')).status, 409);
  const pts = (await me('/points')).body; assert.ok(pts.balance > 0 && pts.level.ar);
  const rw = await owner('/rewards', 'POST', { title: 'شيكر', cost: 1, stock: 1 }); assert.equal(rw.status, 200);
  const red = await me(`/rewards/${rw.body.id}/redeem`, 'POST'); assert.equal(red.status, 200); assert.ok(red.body.code.startsWith('RW-'));
  assert.equal((await other(`/rewards/${rw.body.id}/redeem`, 'POST')).status, 409);
  const big = await owner('/rewards', 'POST', { title: 'غالي', cost: 99999 });
  assert.equal((await me(`/rewards/${big.body.id}/redeem`, 'POST')).status, 409);
  assert.equal((await owner(`/redemptions/${red.body.id}/done`, 'POST')).status, 200);
});

test('v8: زميل التمرين والشات، الحجز، وتصريح الضيف', async () => {
  const a = await client('0500000010'), owner = await client('0500000001');
  const bd = (await a('/member/buddy')).body; assert.ok(bd.me.on && bd.matches.length >= 1);
  const target = bd.matches[0];
  assert.equal((await a('/member/buddy/' + target.id, 'POST')).status, 200);
  const tPhone = (await owner('/members/' + target.id)).body.member.phone, b = await client(tPhone);
  const rq = (await b('/member/buddy')).body.requests.find((r) => r.to_id === target.id && r.status === 'new');
  assert.ok(rq);
  assert.equal((await a(`/buddy-requests/${rq.id}/accept`, 'POST')).status, 404);
  assert.equal((await b(`/buddy-requests/${rq.id}/accept`, 'POST')).status, 200);
  const aid = (await a('/me')).body.user.id;
  assert.equal((await b('/chat/' + aid)).status, 200);
  const facs = (await a('/facilities')).body; assert.ok(facs.length >= 1);
  const f = facs.find((x) => x.cap === 1) || facs[0];
  const day = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  const sl = (await a(`/facilities/${f.id}/slots?day=${day}`)).body.slots.find((x) => x.left > 0);
  const bk = await a('/bookings', 'POST', { facility_id: f.id, day, start: sl.start }); assert.equal(bk.status, 200);
  assert.equal((await a('/bookings', 'POST', { facility_id: f.id, day, start: sl.start })).status, 409);
  assert.equal((await a('/bookings', 'POST', { facility_id: f.id, day: '2099-01-01', start: sl.start })).status, 400);
  assert.ok((await owner('/bookings?day=' + day)).body.some((x) => x.id === bk.body.id));
  assert.equal((await b('/bookings/' + bk.body.id, 'DELETE')).status, 404);
  const gp = await a('/member/guests', 'POST', { guest_name: 'ضيف', day: new Date().toISOString().slice(0, 10) });
  if (gp.status === 200) {
    const used = await owner('/checkin-code', 'POST', { code: 'GST:' + gp.body.code });
    assert.ok(used.status === 200 || used.status === 409);
    if (used.status === 200) assert.equal((await owner('/checkin-code', 'POST', { code: 'GST:' + gp.body.code })).status, 409);
  } else assert.equal(gp.status, 409);
  assert.equal((await owner('/checkin-code', 'POST', { code: 'GST:NOPE' })).status, 404);
});

test('مصر والسعودية: الدولة بتغيّر العملة والضريبة والفاتورة، والجوال يتقبل بالكود الدولي', async () => {
  const sa = await client('+966500000001'); assert.equal((await sa('/me')).body.user.role, 'owner');
  const anon = await client();
  const r = await anon('/register-gym', 'POST', { gym_name: 'جيم القاهرة', name: 'أحمد', city: 'القاهرة', phone: '+20 101 234 5678', password: 'secret1', country: 'EG' });
  assert.equal(r.status, 200);
  const eg = await client('01012345678', 'secret1');
  const g = (await eg('/me')).body.gym;
  assert.equal(g.country, 'EG'); assert.equal(g.currency, 'ج.م'); assert.equal(g.vat_rate, 14);
  assert.equal((await eg('/gym', 'PUT', { name: 'جيم القاهرة', country: 'EG', vat_number: '3000000000000003' })).status, 400);
  assert.equal((await eg('/gym', 'PUT', { name: 'جيم القاهرة', country: 'EG', vat_number: '123456789' })).status, 200);
  const m = await eg('/members', 'POST', { name: 'عضو مصري', phone: '01122233344', password: 'secret1' });
  const plans = (await eg('/plans')).body;
  const s = (await eg(`/members/${m.body.id}/subscriptions`, 'POST', { plan_id: plans[0].id, paid: plans[0].price })).body;
  const pays = (await eg('/payments')).body; const pid = (pays.rows || pays).find((p) => p.member_id === m.body.id || p.name === 'عضو مصري')?.id;
  assert.ok(pid); { const inv = (await eg('/invoices/' + pid)).body; assert.equal(inv.qr, ''); assert.equal(inv.rate, 14); assert.equal(inv.gym.country, 'EG'); }
  assert.ok(s);
  assert.equal((await sa('/me')).body.gym.currency, 'ر.س');
});
