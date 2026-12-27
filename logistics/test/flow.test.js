const test = require('node:test');
const assert = require('node:assert/strict');
const { open } = require('../db');
const { createApp } = require('../server');
const { seed } = require('../seed');

async function boot(fn, { withSeed = false } = {}) {
  const db = open(':memory:'); if (withSeed) seed(db);
  const srv = createApp(db, { demo: withSeed }).listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const agent = () => {
    let cookie = '';
    const f = async (method, url, body) => {
      const r = await fetch(base + url, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
      const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
      return { http: r.status, ...(await r.json().then((d) => (Array.isArray(d) ? { list: d } : d))) };
    };
    f.ok = async (...a) => { const r = await f(...a); assert.equal(r.http, 200, `${a[0]} ${a[1]}: ${r.error}`); return r; };
    f.no = async (status, ...a) => { const r = await f(...a); assert.equal(r.http, status, `${a[0]} ${a[1]} -> ${r.http} ${r.error}`); return r; };
    return f;
  };
  try { await fn({ agent, db, base }); } finally { srv.close(); srv.closeAllConnections(); }
}
let n = 0;
async function company(agent, country) {
  const ph = `05${String(10000000 + n++)}`, admin = agent();
  await admin.ok('POST', '/api/register', { country, company: `شركة ${n}`, name: 'مدير', phone: ph, password: 'secret-123' });
  const client = (await admin.ok('POST', '/api/clients', { name: 'متجر', settle_days: 7 })).id;
  for (const [service, base] of [['parcel', 20], ['freight', 1000], ['container', 3000]]) await admin.ok('POST', '/api/rates', { service, base, included_kg: 5, per_kg: 2, cod_fee: 5, return_fee: 10 });
  const people = {};
  for (const role of ['courier', 'driver', 'client']) {
    const p = `05${String(20000000 + n++)}`; const { id } = await admin.ok('POST', '/api/users', { role, name: role, phone: p, password: 'secret-123', client_id: client });
    const key = role === 'client' ? 'merchant' : role; people[key] = agent(); people[key].id = id; await people[key].ok('POST', '/api/login', { phone: p, password: 'secret-123' });
  }
  const wh = (await admin.ok('GET', '/api/lists')).warehouses[0];
  return { admin, client, wh, ...people };
}
const SA = { service: 'parcel', from_city: 'الرياض', to_city: 'الرياض', to_name: 'نورة', to_phone: '0551234567', nat_address: 'rqma4821', weight: 7, cod: 100, lat: 24.8, lng: 46.6 };

test('السعودية: من الإنشاء حتى تسوية التاجر، والأرقام مضبوطة', () => boot(async ({ agent }) => {
  const c = await company(agent, 'SA');
  const { id, code } = await c.admin.ok('POST', '/api/shipments', { ...SA, client_id: c.client });
  await c.admin.ok('POST', '/api/scan/receive', { code, warehouse_id: c.wh.id });
  await c.admin.no(400, 'POST', '/api/scan/receive', { code, warehouse_id: c.wh.id });
  await c.admin.ok('POST', '/api/delivery/assign', { courier_id: c.courier.id, ids: [id] });
  const mine = await c.courier.ok('GET', '/api/courier');
  assert.equal(mine.stops.length, 1); assert.equal(mine.stops[0].otp, undefined); assert.equal(mine.stops[0].price, undefined);
  await c.courier.no(400, 'POST', `/api/shipments/${id}/deliver`, { paid_by: 'instapay' });
  await c.courier.ok('POST', `/api/shipments/${id}/deliver`, { paid_by: 'cash' });
  await c.courier.no(409, 'POST', `/api/shipments/${id}/deliver`, { paid_by: 'cash' });
  // الكاش لسه مع المندوب: لا تسوية
  await c.admin.no(400, 'POST', '/api/settlements', { client_id: c.client });
  await c.admin.no(400, 'POST', '/api/cash/handover', { courier_id: c.courier.id, amount: 90 });
  await c.admin.ok('POST', '/api/cash/handover', { courier_id: c.courier.id, amount: 100 });
  const s = await c.admin.ok('POST', '/api/settlements', { client_id: c.client });
  const v = await c.merchant.ok('GET', `/api/settlements/${s.id}`);
  // 20 + (2 كجم × 2) + 5 تحصيل = 29، وضريبة 15% = 4.35، والصافي 66.65
  assert.deepEqual([v.cod, v.fees, v.net], [10000, 3335, 6665]);
  await c.admin.no(400, 'POST', '/api/settlements', { client_id: c.client });
  await c.admin.ok('POST', `/api/settlements/${s.id}/pay`, { ref: 'TR1' });
  await c.admin.no(400, 'POST', `/api/settlements/${s.id}/pay`, { ref: 'TR1' });
}));

test('قواعد البلد: العنوان الوطني يمنع الخروج، و ACID يمنع تحرك الحاوية', () => boot(async ({ agent }) => {
  const s = await company(agent, 'SA');
  const p = await s.admin.ok('POST', '/api/shipments', { ...SA, nat_address: '', client_id: s.client });
  await s.admin.ok('POST', '/api/scan/receive', { code: p.code, warehouse_id: s.wh.id });
  await s.admin.no(400, 'POST', '/api/delivery/assign', { courier_id: s.courier.id, ids: [p.id] });
  await s.admin.no(400, 'POST', '/api/shipments', { ...SA, nat_address: '12AB', client_id: s.client });
  const e = await company(agent, 'EG');
  const k = await e.admin.ok('POST', '/api/shipments', { client_id: e.client, service: 'container', from_city: 'دمياط', to_city: 'القاهرة', to_name: 'فرع', to_phone: '01000000000', weight: 4000 });
  await e.admin.ok('POST', '/api/vehicles', { plate: 'X1', type: 'تريلا', max_kg: 5000 });
  const v = (await e.admin.ok('GET', '/api/lists')).vehicles[0];
  const t = await e.admin.ok('POST', '/api/trips', { driver_id: e.driver.id, vehicle_id: v.id, from_city: 'دمياط', to_city: 'القاهرة', warehouse_id: e.wh.id, shipments: [k.id] });
  assert.match((await e.driver.no(400, 'POST', `/api/trips/${t.id}/depart`)).error, /ACID/);
  await e.admin.ok('PATCH', `/api/shipments/${k.id}`, { acid_no: '1234567890123456789' });
  await e.driver.ok('POST', `/api/trips/${t.id}/depart`);
  await e.driver.ok('POST', `/api/trips/${t.id}/expenses`, { kind: 'fuel', amount: 500 });
  await e.driver.ok('POST', `/api/trips/${t.id}/arrive`);
  const d = await e.admin.ok('GET', `/api/trips/${t.id}`);
  assert.equal(d.status, 'done'); assert.equal(d.shipments[0].stage, 'warehouse'); assert.equal(d.cost, 50000);
  assert.equal((await e.driver.ok('GET', `/api/trips/${t.id}`)).revenue, undefined);
}));

test('حمولة أكبر من الشاحنة مرفوضة، ووثيقة النقل مطلوبة في السعودية', () => boot(async ({ agent }) => {
  const c = await company(agent, 'SA'), f = { client_id: c.client, service: 'freight', from_city: 'جدة', to_city: 'الرياض', to_name: 'فرع', to_phone: '0550000000' };
  const a = await c.admin.ok('POST', '/api/shipments', { ...f, weight: 4000 }), b = await c.admin.ok('POST', '/api/shipments', { ...f, weight: 2000 });
  await c.admin.ok('POST', '/api/vehicles', { plate: 'X', type: 'دينا', max_kg: 5000 });
  const v = (await c.admin.ok('GET', '/api/lists')).vehicles[0], trip = { driver_id: c.driver.id, vehicle_id: v.id, from_city: 'جدة', to_city: 'الرياض' };
  await c.admin.no(400, 'POST', '/api/trips', { ...trip, shipments: [a.id, b.id] });
  const t = await c.admin.ok('POST', '/api/trips', { ...trip, shipments: [a.id] });
  await c.admin.no(400, 'POST', `/api/trips/${t.id}/depart`);
  await c.admin.ok('PATCH', `/api/trips/${t.id}`, { waybill_no: 'WB-1' });
  await c.admin.ok('POST', `/api/trips/${t.id}/depart`);
  await c.admin.no(400, 'POST', `/api/trips/${t.id}/arrive`);
  await c.admin.ok('POST', `/api/trips/${t.id}/arrive`, { receiver: 'أحمد' });
  assert.equal((await c.admin.ok('GET', `/api/shipments/${a.id}`)).stage, 'delivered');
  const inv = await c.admin.ok('POST', '/api/invoices', { client_id: c.client }); assert.equal((await c.admin.ok('GET', `/api/invoices/${inv.id}`)).total, Math.round((1000 + 3995 * 2) * 100 * 1.15));
}));

test('المحاولة الوهمية تنكشف، والعميل يعترض من رابط التتبع', () => boot(async ({ agent, db }) => {
  const c = await company(agent, 'SA'), ids = [];
  for (let i = 0; i < 2; i++) { const s = await c.admin.ok('POST', '/api/shipments', { ...SA, client_id: c.client }); await c.admin.ok('POST', '/api/scan/receive', { code: s.code, warehouse_id: c.wh.id }); ids.push(s.id); }
  assert.equal((await c.admin.ok('POST', '/api/delivery/auto')).ok, 2);
  assert.equal((await c.courier.ok('POST', `/api/shipments/${ids[0]}/fail`, { reason: 'noanswer', lat: 24.9, lng: 46.9 })).suspicious, true);
  assert.equal((await c.courier.ok('POST', `/api/shipments/${ids[1]}/fail`, { reason: 'noanswer', lat: 24.8001, lng: 46.6 })).suspicious, false);
  const track = db.prepare('SELECT track FROM shipments WHERE id = ?').get(ids[1]).track, anon = agent();
  const t = await anon.ok('GET', `/api/track/${track}`); assert.equal(t.to_phone, undefined); assert.equal(t.otp, null);
  await anon.ok('POST', `/api/track/${track}/dispute`); await anon.no(400, 'POST', `/api/track/${track}/dispute`);
  assert.equal((await c.admin.ok('GET', '/api/tickets')).list.length, 1);
  assert.ok((await c.admin.ok('GET', '/api/dashboard')).alerts.filter((a) => a.kind === 'fake').length === 2);
}));

test('رمز التسليم مطلوب لما يتفعّل', () => boot(async ({ agent, db }) => {
  const c = await company(agent, 'SA'), st = (await c.admin.ok('GET', '/api/settings')).company;
  await c.admin.ok('PUT', '/api/settings', { ...st, cod_limit: 3000, require_otp: 1 });
  const s = await c.admin.ok('POST', '/api/shipments', { ...SA, client_id: c.client }); await c.admin.ok('POST', '/api/scan/receive', { code: s.code, warehouse_id: c.wh.id });
  await c.admin.ok('POST', '/api/delivery/assign', { courier_id: c.courier.id, ids: [s.id] });
  await c.courier.no(400, 'POST', `/api/shipments/${s.id}/deliver`, { paid_by: 'cash', otp: '0' });
  await c.courier.ok('POST', `/api/shipments/${s.id}/deliver`, { paid_by: 'cash', otp: db.prepare('SELECT otp FROM shipments WHERE id = ?').get(s.id).otp });
}));

test('المخزون: الأقرب انتهاءً يخرج الأول، والتغليف يعمل شحنة', () => boot(async ({ agent }) => {
  const c = await company(agent, 'SA'), it = (await c.admin.ok('POST', '/api/items', { client_id: c.client, name: 'عطر', barcode: '111' })).id;
  await c.admin.ok('POST', '/api/stock/receive', { barcode: '111', warehouse_id: c.wh.id, bin: 'A1', lot: 'L1', expiry: '2028-01-01', qty: 5 });
  await c.admin.ok('POST', '/api/stock/receive', { barcode: '111', warehouse_id: c.wh.id, bin: 'A2', lot: 'L2', expiry: '2027-02-01', qty: 2 });
  const o = { client_id: c.client, warehouse_id: c.wh.id, dest: { ...SA } };
  await c.admin.no(400, 'POST', '/api/orders', { ...o, lines: [{ item_id: it, qty: 8 }] });
  const { id } = await c.admin.ok('POST', '/api/orders', { ...o, lines: [{ item_id: it, qty: 3 }] });
  await c.admin.no(400, 'POST', '/api/orders', { ...o, lines: [{ item_id: it, qty: 5 }] });
  await c.admin.no(400, 'POST', `/api/orders/${id}/pack`);
  await c.admin.ok('POST', `/api/orders/${id}/pick`, { barcode: '111', qty: 3 });
  assert.deepEqual((await c.admin.ok('GET', '/api/stock')).lots.map((l) => [l.bin, l.qty]), [['A1', 4]]);
  const p = await c.admin.ok('POST', `/api/orders/${id}/pack`); assert.equal((await c.admin.ok('GET', `/api/shipments/${p.shipment_id}`)).stage, 'warehouse');
}));

test('كل شركة وكل دور يشوف بياناته فقط', () => boot(async ({ agent }) => {
  const a = await company(agent, 'SA'), b = await company(agent, 'SA');
  const s = await a.admin.ok('POST', '/api/shipments', { ...SA, client_id: a.client });
  await b.admin.no(404, 'GET', `/api/shipments/${s.id}`); await b.admin.no(404, 'POST', '/api/scan/receive', { code: s.code, warehouse_id: b.wh.id });
  await b.admin.no(404, 'POST', '/api/shipments', { ...SA, client_id: a.client }); await a.courier.no(404, 'GET', `/api/shipments/${s.id}`); await b.merchant.no(404, 'GET', `/api/shipments/${s.id}`);
  for (const u of ['/api/dashboard', '/api/cash', '/api/users', '/api/settings', '/api/reports', '/api/clients']) { await a.courier.no(403, 'GET', u); await agent().no(401, 'GET', u); }
  await a.driver.no(403, 'POST', '/api/settlements', { client_id: a.client });
}));

test('رفع ملف: السطور السليمة تتحفظ والغلط يرجع برقمه', () => boot(async ({ agent }) => {
  const c = await company(agent, 'SA'), r = await c.admin.ok('POST', '/api/shipments/import', { client_id: c.client, rows: [SA, { ...SA, to_city: 'لندن' }, { ...SA, cod: '٢٥٠' }] });
  assert.equal(r.ok, 2); assert.equal(r.errors[0].row, 3);
}));

test('البيانات التجريبية تفتح كل الشاشات لكل الأدوار في البلدين', () => boot(async ({ agent }) => {
  for (const country of ['EG', 'SA']) {
    const as = async (role) => { const x = agent(); await x.ok('POST', '/api/demo-login', { country, role }); return x; };
    const admin = await as('admin');
    for (const u of ['dashboard', 'shipments', 'trips', 'delivery', 'cash', 'settlements', 'invoices', 'stock', 'orders', 'tickets', 'vehicles', 'clients', 'users', 'settings', 'reports', 'lists']) await admin.ok('GET', `/api/${u}`);
    await admin.ok('GET', `/api/trips/${(await admin.ok('GET', '/api/trips')).list[0].id}`);
    const d = await admin.ok('GET', '/api/dashboard'); assert.ok(d.trips.length === 3 && d.alerts.length > 3 && d.stages.courier === 42);
    await (await as('courier')).ok('GET', '/api/courier'); await (await as('driver')).ok('GET', '/api/trips'); await (await as('warehouse')).ok('GET', '/api/orders');
    const cl = await as('client'); await cl.ok('GET', '/api/settlements'); await cl.ok('GET', '/api/shipments');
  }
}, { withSeed: true }));
