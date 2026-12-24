const test = require('node:test');
const assert = require('node:assert/strict');
const { parseMessage } = require('../lib/message');
const { boot, company, F, trip } = require('./helpers');
const P = { from_city: 'القاهرة', to_city: 'القاهرة', to_name: 'منى', to_phone: '01012345678', landmark: 'بجوار الجامع' };
const JPG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')}`;
const tok = (l) => l.url.split('/').pop();

test('رسالة العميل: مصر والسعودية، مكتوبة ومنطوقة، وأكتر من طلب', () => {
  const one = (c, t) => parseMessage(c, t)[0], has = (r, o) => assert.deepEqual(Object.fromEntries(Object.keys(o).map((k) => [k, r[k]])), o);
  has(one('EG', 'منى عبدالله\n٠١٠١٢٣٤٥٦٧٨\nمدينة نصر، شارع عباس العقاد عمارة 12\nبجوار جامع النور\nالمبلغ ١٬٢٥٠ جنيه'), { to_name: 'منى عبدالله', to_phone: '01012345678', to_city: 'القاهرة', to_area: 'مدينة نصر', cod: '1250', landmark: 'بجوار جامع النور', to_street: 'شارع عباس العقاد عمارة 12' });
  has(one('EG', 'الاسم: خالد إبراهيم\nالموبايل: +20 100 123 4567\nالعنوان: 15 شارع 9 المعادي القاهرة\nالاجمالي: 850'), { to_name: 'خالد إبراهيم', to_phone: '01001234567', to_city: 'القاهرة', to_area: 'المعادي', to_street: '15 شارع 9', cod: '850' });
  has(one('EG', 'شحنة لسارة محمود رقمها 01112223334 في سموحة بمبلغ 600 جنيه'), { to_name: 'سارة محمود', to_city: 'الإسكندرية', to_area: 'سموحة', cod: '600' });
  has(one('SA', 'نورة السبيعي\n0551234567\nالرياض حي الملقا\nrqma 4821\n320 ريال'), { to_name: 'نورة السبيعي', to_phone: '0551234567', to_city: 'الرياض', to_area: 'الملقا', nat_address: 'RQMA4821', cod: '320' });
  has(one('SA', 'السلام عليكم\nابغى توصيل لجدة حي الصفا\nسارة العتيبي 0501112223\nمدفوع'), { to_name: 'سارة العتيبي', to_city: 'جدة', to_area: 'الصفا', cod: '0' });
  has(one('SA', 'خالد 0551112223 الرياض حي النرجس 90 ريال'), { to_name: 'خالد', to_area: 'النرجس', cod: '90', to_street: undefined });
  has(one('SA', 'خالد 0551112223 90 ريال حي الندى الرياض'), { to_name: 'خالد', to_area: 'الندى', to_city: 'الرياض' });
  const many = parseMessage('EG', 'أحمد علي\n01000000001\nطنطا\n300 ج\n\nهدى سامي\n01200000002\nأسيوط\n450 جنيه\n\nعمر\n01500000003\nالدقي');
  assert.deepEqual(many.map((r) => [r.to_name, r.to_phone, r.to_city, r.cod]), [['أحمد علي', '01000000001', 'طنطا', '300'], ['هدى سامي', '01200000002', 'أسيوط', '450'], ['عمر', '01500000003', 'الجيزة', undefined]]);
});

test('رابط السائق: دخول من غير كلمة سر، للسائق والمندوب بس، ويتوقف', () => boot(async ({ agent, base }) => {
  const c = await company(agent), other = await company(agent), driver = c.L.drivers[0].id, users = await c.a.get('/users'), me = users.find((u) => u.role === 'admin');
  const l = await c.a.post(`/users/${driver}/link`); assert.match(l.url, /\/d\/[\w-]{32}$/);
  await c.a.no(400, 'POST', `/users/${me.id}/link`); await other.a.no(404, 'POST', `/users/${driver}/link`); await c.d.no(403, 'POST', `/users/${driver}/link`);
  assert.equal((await fetch(l.url)).status, 200);
  const d = agent(); await d.no(404, 'POST', '/enter/wrong'); await d.post(`/enter/${tok(l)}`);
  assert.equal((await d.get('/me')).user.id, driver); await d.no(403, 'GET', '/dashboard'); await d.no(403, 'GET', '/todo');
  // نفس الرابط يشتغل كل يوم من نفس رسالة واتساب، ومكانه يوصل
  await agent().post(`/enter/${tok(l)}`); await d.post('/me/location', { lat: 30, lng: 31 });
  await c.a.post(`/users/${driver}/unlink`); await d.no(401, 'GET', '/me'); await agent().no(404, 'POST', `/enter/${tok(l)}`);
  const l2 = await c.a.post(`/users/${driver}/link`); await c.a.any(200, 'PATCH', `/users/${driver}`, { active: 0 }); await agent().no(404, 'POST', `/enter/${tok(l2)}`);
  // مندوب جديد باسم ورقم بس
  const u = await c.a.post('/users', { role: 'courier', name: 'كريم', phone: '01099887766' }); const k = agent(); await k.post(`/enter/${tok(await c.a.post(`/users/${u.id}/link`))}`); assert.equal((await k.get('/courier')).open, 0);
  await c.a.no(400, 'POST', '/users', { role: 'ops', name: 'بدون سر', phone: '01099887755' });
  assert.ok(base);
}));

test('شركة جديدة: أول شحنة من غير أي إعداد، والمهام ترشدها', () => boot(async ({ agent }) => {
  for (const [country, city, phone] of [['EG', 'القاهرة', '01055550001'], ['SA', 'الرياض', '0555550001']]) {
    const a = agent(); await a.post('/register', { country, company: 'جديدة', name: 'مدير', phone, password: 'secret-123' });
    assert.deepEqual((await a.get('/todo')).setup, { courier: false, driver: false, vehicle: false, shipment: false });
    const L = await a.get('/lists'); await a.post('/shipments', { client_id: L.clients[0].id, from_city: city, to_city: city, to_name: 'أول عميل', to_phone: phone, landmark: 'x', nat_address: country === 'SA' ? 'RQMA4821' : '' });
    assert.deepEqual((await a.get('/quick/receive')).length, 1); await a.post('/quick/receive', { ids: (await a.get('/quick/receive')).map((s) => s.id) });
    await a.post('/users', { role: 'courier', name: 'مندوب', phone: phone.replace(/1$/, '2') });
    const t = await a.get('/todo'); assert.equal(t.setup, null); assert.ok(t.tasks.some((x) => x.kind === 'deliver' && x.count === 1));
    assert.equal((await a.post('/delivery/auto')).ok, 1); assert.ok(!(await a.get('/todo')).tasks.some((x) => x.kind === 'deliver'));
  }
}));

test('الرحلة السريعة: تختار الشاحنة المناسبة وما تعديش الحمولة، والرابط يشيل المهمة', () => boot(async ({ agent }) => {
  const c = await company(agent); assert.equal((await c.a.get('/quick/trip')).plan, null);
  await c.a.post('/vehicles', { plate: 'SMALL', type: 'دينا', max_kg: 4000 }); await c.a.post('/vehicles', { plate: 'OLD', type: 'دينا', max_kg: 3500, license_exp: '2020-01-01' });
  const s1 = await c.a.post('/shipments', { ...F, client_id: c.client });
  let p = await c.a.get('/quick/trip'); const small = p.vehicles.find((v) => v.plate === 'SMALL').id; assert.ok(!p.vehicles.some((v) => v.plate === 'OLD'));
  assert.deepEqual([p.plan.from, p.plan.to, p.plan.vehicle_id, p.plan.driver_id, p.plan.warehouse.id], ['القاهرة', 'الإسكندرية', small, c.L.drivers[0].id, c.w2.id]);
  for (let i = 0; i < 7; i++) await c.a.post('/shipments', { ...F, client_id: c.client });
  p = await c.a.get('/quick/trip'); assert.equal(p.plan.vehicle_id, c.L.vehicles[0].id); assert.equal(p.plan.weight, 18000); assert.equal(p.plan.left, 2);
  assert.equal((await c.a.get('/todo')).tasks.find((x) => x.kind === 'trip').count, 8);
  await trip(c, [s1.id]); assert.equal((await c.a.get('/quick/trip')).drivers.length, 0);
  assert.ok((await c.a.get('/todo')).tasks.some((x) => x.kind === 'sendtrip')); await c.a.post(`/users/${c.L.drivers[0].id}/link`); assert.ok(!(await c.a.get('/todo')).tasks.some((x) => x.kind === 'sendtrip'));
}));

test('بلاغ السائق يظهر للشركة بمكانه وتقفله، ومحدش غيرها يشوفه', () => boot(async ({ agent }) => {
  const c = await company(agent), o = await company(agent);
  await c.d.no(400, 'POST', '/problems', { kind: 'x' }); await c.a.no(403, 'POST', '/problems', { kind: 'breakdown' });
  await c.d.post('/problems', { kind: 'breakdown', note: 'الكاوتش', lat: 30.5, lng: 31 }); assert.equal((await c.d.get('/problems/mine')).open.title, 'عطل في العربية');
  const p = (await c.a.get('/todo')).tasks[0]; assert.deepEqual([p.kind, p.note, p.lat], ['problem', 'الكاوتش', 30.5]);
  assert.ok(!(await o.a.get('/todo')).tasks.some((x) => x.kind === 'problem')); await o.a.no(404, 'POST', `/problems/${p.id}/close`);
  await c.a.post(`/problems/${p.id}/close`); assert.equal((await c.d.get('/problems/mine')).open, null);
}));

test('صورة التسليم: تتحفظ وتظهر للشركة والتاجر صاحبها بس', () => boot(async ({ agent, base }) => {
  const c = await company(agent), o = await company(agent), s = await c.a.post('/shipments', { ...P, client_id: c.client });
  await c.a.post('/quick/receive', { ids: [s.id] }); const u = await c.a.post('/users', { role: 'courier', name: 'مندوب', phone: '01044443333' }); await c.a.post('/delivery/auto');
  const k = agent(); await k.post(`/enter/${tok(await c.a.post(`/users/${u.id}/link`))}`);
  for (const photo of ['data:image/svg+xml;base64,PHN2Zz4=', 'data:image/jpeg;base64,PHN2Zz4=', 'x']) await k.no(400, 'POST', `/shipments/${s.id}/deliver`, { photo });
  await k.post(`/shipments/${s.id}/deliver`, { photo: JPG }); assert.equal((await c.a.get(`/shipments/${s.id}`)).proof, true); await o.a.no(404, 'GET', `/shipments/${s.id}/proof`);
  assert.equal((await fetch(`${base}/api/shipments/${s.id}/proof`)).status, 401);
}));

test('رابط الطلبات: العميل يكتب، والشركة تقبل، والشحنة على حسابه', () => boot(async ({ agent }) => {
  const c = await company(agent), o = await company(agent), pub = agent(), l = await c.a.post(`/clients/${c.client}/order-link`), k = tok(l);
  assert.equal((await c.a.post(`/clients/${c.client}/order-link`)).url, l.url); await o.a.no(404, 'POST', `/clients/${c.client}/order-link`);
  assert.deepEqual(Object.keys(await pub.get(`/order/${k}`)), ['company', 'client', 'country', 'currency', 'cities']); await pub.no(404, 'GET', '/order/zzz');
  await pub.no(400, 'POST', `/order/${k}`, { to_name: 'x', to_phone: '1' }); await pub.no(400, 'POST', `/order/${k}`, { to_name: 'x', to_phone: '01012345678', to_city: 'باريس' });
  for (const n of ['أ', 'ب']) await pub.post(`/order/${k}`, { to_name: n, to_phone: '01012345678', to_city: 'القاهرة', landmark: 'x', cod: 250 });
  const r = await c.a.get('/requests'); assert.equal(r.length, 2); assert.equal((await o.a.get('/requests')).length, 0); await o.a.no(400, 'POST', '/requests', { ids: [r[0].id] });
  assert.equal((await c.a.post('/requests', { ids: [r[0].id] })).ok, 1); await c.a.post('/requests', { ids: [r[1].id], reject: 1 });
  const s = (await c.a.get('/shipments')).rows; assert.equal(s.length, 1); assert.deepEqual([s[0].client_id, s[0].cod, s[0].to_name], [c.client, 25000, 'أ']);
  await c.a.no(400, 'POST', '/requests', { ids: [r[0].id] }); await c.a.post(`/clients/${c.client}/order-link`, { reset: 1 }); await pub.no(404, 'GET', `/order/${k}`);
}));

test('مسح أي كود يعرف المطلوب', () => boot(async ({ agent }) => {
  const c = await company(agent), s = await c.a.post('/shipments', { ...F, client_id: c.client }), scan = (code) => c.a.post('/scan/any', { code });
  assert.equal((await scan(s.code)).do, 'receive'); await c.a.post(`/shipments/${s.id}/pallets`, { count: 1 });
  const code = (await c.a.get('/pallets')).rows[0].code; assert.equal((await scan(code)).do, 'receive');
  const t = await trip(c, [s.id]), r = await scan(code); assert.deepEqual([r.do, r.trip_id], ['load', t.id]); await c.a.post(`/trips/${t.id}/load`, { code }); assert.equal((await scan(code)).do, 'open');
}));
