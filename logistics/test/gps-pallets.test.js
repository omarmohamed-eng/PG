const test = require('node:test');
const assert = require('node:assert/strict');
const { open } = require('../db');
const { createApp } = require('../server');
const { parse } = require('../lib/gps');
const seedLib = require('../seed');

async function boot(fn, demo = false) {
  const db = open(':memory:'), app = createApp(db, { demo }); if (demo) seedLib.seed(db, app.locals.gps);
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const agent = () => {
    let cookie = '';
    const f = async (status, method, url, body) => {
      const r = await fetch(base + '/api' + url, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
      if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
      const d = await r.json(); assert.equal(r.status, status, `${method} ${url} -> ${r.status} ${d.error}`); return d;
    };
    return { get: (u) => f(200, 'GET', u), post: (u, b) => f(200, 'POST', u, b), no: (s, m, u, b) => f(s, m, u, b), any: f };
  };
  try { await fn({ agent, db, base, app }); } finally { srv.close(); srv.closeAllConnections(); }
}
let n = 0;
async function company(agent, country = 'EG') {
  const a = agent(), ph = () => `01${String(100000000 + n++)}`;
  await a.post('/register', { country, company: 'شركة', name: 'مدير', phone: ph(), password: 'secret-123' });
  const client = (await a.post('/clients', { name: 'مصنع' })).id;
  for (const service of ['parcel', 'freight']) await a.post('/rates', { service, base: 100 });
  const dp = ph(); await a.post('/users', { role: 'driver', name: 'سائق', phone: dp, password: 'secret-123' });
  await a.post('/vehicles', { plate: 'X1', type: 'تريلا', max_kg: 20000 }); await a.post('/warehouses', { name: 'مستودع الإسكندرية', city: 'الإسكندرية' });
  const L = await a.get('/lists'), d = agent(); await d.post('/login', { phone: dp, password: 'secret-123' });
  return { a, d, client, L, w1: L.warehouses.find((w) => w.city === 'القاهرة'), w2: L.warehouses.find((w) => w.city === 'الإسكندرية') };
}
const F = { service: 'freight', from_city: 'القاهرة', to_city: 'الإسكندرية', to_name: 'فرع', to_phone: '01000000000', weight: 3000 };
const trip = (c, ids) => c.a.post('/trips', { driver_id: c.L.drivers[0].id, vehicle_id: c.L.vehicles[0].id, from_city: 'القاهرة', to_city: 'الإسكندرية', warehouse_id: c.w2.id, shipments: ids });

test('قراءة صيغ أجهزة GPS والسرعات بوحداتها', () => {
  assert.equal(parse({ id: '7', lat: '30.1', lon: '31.2', speed: '10', timestamp: '1700000000' }, {}).speed.toFixed(2), '18.52');
  const j = parse({}, { device_id: 'x', location: { timestamp: '2026-01-01T00:00:00Z', coords: { latitude: 30, longitude: 31, speed: 20, heading: 90, accuracy: 5 }, battery: { level: 0.5 } } });
  assert.deepEqual([j.id, j.speed, j.battery, j.at.toISOString()], ['x', 72, 50, '2026-01-01T00:00:00.000Z']);
  assert.equal(parse({}, { device: { uniqueId: '86' }, position: { latitude: 30, longitude: 31, speed: 0, fixTime: '2026-01-01T00:00:00Z' } }).id, '86');
  assert.equal(parse({ lat: '30' }, {}).lng, null);
});

test('GPS: من جهاز الشاحنة ومن موبايل السائق، والمسار والمسافة صح', () => boot(async ({ agent, base }) => {
  const c = await company(agent), s = await c.a.post('/shipments', { ...F, client_id: c.client }), t = await trip(c, [s.id]);
  await c.a.post(`/trips/${t.id}/depart`);
  assert.ok((await c.a.get('/dashboard')).alerts.some((x) => x.title === 'شاحنة على الطريق من غير GPS'));
  const g = await c.a.get(`/vehicles/${c.L.vehicles[0].id}/gps`), key = g.url.split('/').pop(), hit = (q, o) => fetch(`${base}/api/gps/${q}`, o).then((r) => r.status);
  assert.equal(await hit('wrong-key?lat=30&lon=31'), 404); assert.equal(await hit(`${key}?lat=0&lon=0`), 400); assert.equal(await hit(`${key}?lat=95&lon=31`), 400);
  assert.equal(await hit(`${key}?lat=30.05&lon=31.2&speed=40`, { method: 'POST' }), 200);
  let v = (await c.a.get('/live')).trucks[0]; assert.deepEqual([v.lat, v.lng, v.state, v.src], [30.05, 31.2, 'moving', 'device']); assert.ok(v.left.km > 150 && v.left.km < 260);
  // الجهاز شغال: موبايل السائق لا يغيّر مكان الشاحنة
  assert.equal((await c.d.post('/me/location', { lat: 10, lng: 10 })).vehicle, true);
  v = (await c.a.get('/live')).trucks[0]; assert.equal(v.lat, 30.05);
  // جهاز برقم IMEI على مفتاح الشركة
  await c.a.post(`/vehicles/${c.L.vehicles[0].id}/gps`, { gps_id: '860000000000001' });
  const ck = g.company_url.split('/').pop(), body = (id) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ device: { uniqueId: id }, position: { latitude: 30.14, longitude: 31.2, speed: 0, fixTime: new Date(Date.now() + 5000).toISOString() } }) });
  assert.equal(await hit(ck, body('999')), 404); await new Promise((r) => setTimeout(r, 1200));
  assert.equal(await hit(ck, body('860000000000001')), 200);
  const p = await c.a.get(`/trips/${t.id}/path`); assert.equal(p.points.length, 2); assert.ok(p.km > 9 && p.km < 11);
  const other = await company(agent); assert.equal((await other.a.get('/live')).trucks[0].lat, null); await other.a.no(404, 'GET', `/trips/${t.id}/path`); await c.d.no(403, 'GET', '/live'); await c.d.no(403, 'GET', `/vehicles/${c.L.vehicles[0].id}/gps`);
  // تغيير المفتاح يوقف القديم
  await c.a.post(`/vehicles/${c.L.vehicles[0].id}/gps`, { reset: 1 }); assert.equal(await hit(`${key}?lat=30&lon=31`), 404);
}));

test('نقاط اتسجلت من غير نت ووصلت متأخرة تدخل المسار ولا ترجّع الشاحنة لورا', () => boot(async ({ agent }) => {
  const c = await company(agent), s = await c.a.post('/shipments', { ...F, client_id: c.client }), t = await trip(c, [s.id]); await c.a.post(`/trips/${t.id}/depart`);
  await new Promise((r) => setTimeout(r, 30)); const now = Date.now();
  await c.d.post('/me/location', { lat: 30.5, lng: 31, at: now }); await c.d.post('/me/location', { points: [{ lat: 30.2, lng: 31, at: now - 5 }] });
  assert.equal((await c.a.get('/live')).trucks[0].lat, 30.5); assert.equal((await c.a.get(`/trips/${t.id}/path`)).points.length, 2);
}));

test('بلتات الشحنة: التحرك ممنوع بنقص، والاستلام يبيّن الناقص', () => boot(async ({ agent }) => {
  const c = await company(agent), s = await c.a.post('/shipments', { ...F, client_id: c.client }), t = await trip(c, [s.id]);
  const { codes } = await c.a.post(`/shipments/${s.id}/pallets`, { count: 3 }); assert.equal(codes.length, 3);
  await c.d.post(`/trips/${t.id}/load`, { code: codes[0] }); await c.d.no(400, 'POST', `/trips/${t.id}/load`, { code: codes[0] });
  const L = await c.d.post(`/trips/${t.id}/load`, { code: codes[1].toLowerCase() }); assert.deepEqual([L.loaded, L.total], [2, 3]);
  await c.a.no(400, 'POST', `/shipments/${s.id}/pallets`, { count: 5 });
  await c.d.no(400, 'POST', `/trips/${t.id}/depart`); await c.d.no(400, 'POST', `/trips/${t.id}/depart`, { force: 1 });
  await c.d.post(`/trips/${t.id}/load`, { code: codes[2] }); await c.d.post(`/trips/${t.id}/depart`);
  await c.a.no(400, 'POST', '/scan/receive', { code: codes[0], warehouse_id: c.w2.id });
  await c.d.post(`/trips/${t.id}/arrive`);
  const r = await c.a.post('/scan/receive', { code: codes[0], warehouse_id: c.w2.id }); assert.deepEqual([r.got, r.all], [1, 3]);
  assert.ok((await c.a.get('/dashboard')).alerts.some((x) => x.kind === 'pallet' && /2 بلتة/.test(x.detail)));
  await c.a.no(400, 'POST', '/scan/receive', { code: codes[0], warehouse_id: c.w2.id });
  await c.a.post('/scan/receive', { code: codes[1], warehouse_id: c.w2.id }); await c.a.post('/scan/receive', { code: codes[2], warehouse_id: c.w2.id });
  assert.ok(!(await c.a.get('/dashboard')).alerts.some((x) => x.kind === 'pallet'));
  assert.equal((await c.a.post(`/pallets/${codes[0]}/put`, { bin: 'BIN:A-01-02' })).bin, 'A-01-02'); await c.a.no(400, 'POST', `/pallets/${codes[0]}/put`, { bin: codes[1] });
  assert.equal((await c.a.get(`/pallets/${codes[0]}`)).moves.length, 4);
  const other = await company(agent); await other.a.no(404, 'GET', `/pallets/${codes[0]}`); await other.a.no(404, 'POST', '/labels', { codes: [codes[0]] });
}));

test('بلتة مجمّعة: مسح واحد يحمّل ويستلم كل الطرود', () => boot(async ({ agent }) => {
  const c = await company(agent), P = { ...F, service: 'parcel', weight: 2, cod: 50 }, ids = [];
  for (let i = 0; i < 3; i++) { const x = await c.a.post('/shipments', { ...P, client_id: c.client, to_city: i === 2 ? 'طنطا' : 'الإسكندرية' }); await c.a.post('/scan/receive', { code: x.code, warehouse_id: c.w1.id }); ids.push(x); }
  const [plt] = (await c.a.post('/pallets', { warehouse_id: c.w1.id, count: 1 })).codes;
  const f = await c.a.post('/shipments', { ...F, client_id: c.client }), t = await trip(c, [f.id]);
  await c.a.no(400, 'POST', `/trips/${t.id}/load`, { code: plt });
  await c.a.post(`/pallets/${plt}/add`, { code: ids[0].code }); await c.a.post(`/pallets/${plt}/add`, { code: ids[1].code }); await c.a.no(400, 'POST', `/pallets/${plt}/add`, { code: ids[2].code });
  await c.a.no(400, 'POST', `/trips/${t.id}/load`, { code: ids[0].code });
  await c.a.post(`/trips/${t.id}/load`, { code: plt }); await c.a.post(`/trips/${t.id}/depart`); await c.a.post(`/trips/${t.id}/arrive`);
  assert.equal((await c.a.post('/scan/receive', { code: plt, warehouse_id: c.w2.id })).to_name, '2 شحنة');
  const x = await c.a.get(`/shipments/${ids[0].id}`); assert.deepEqual([x.stage, x.warehouse_id], ['warehouse', c.w2.id]);
}));

test('بلتات المخزون: الاستلام يقسّم الكمية، والنقل يحرّك الرصيد', () => boot(async ({ agent }) => {
  const c = await company(agent); await c.a.post('/items', { client_id: c.client, name: 'صنف', barcode: '55' });
  const { codes } = await c.a.post('/stock/receive', { barcode: '55', warehouse_id: c.w1.id, bin: 'A-01-01', qty: 100, pallets: 2 }); assert.equal(codes.length, 2);
  await c.a.post(`/pallets/${codes[0]}/put`, { bin: 'B-02-01' });
  const st = await c.a.get('/stock'); assert.equal(st.items[0].qty, 200); assert.deepEqual(st.lots.map((l) => [l.bin, l.pallet, l.qty]), [['A-01-01', codes[1], 100], ['B-02-01', codes[0], 100]]);
  const lab = await c.a.post('/labels', { codes }); assert.equal(lab[0].stock[0].qty, 100); assert.match(lab[0].qr, /^<svg/);
}));

test('التجربة: محاكاة الحركة، والتصفير اليومي لا يمس الشركات الحقيقية', () => boot(async ({ agent, db, app }) => {
  const c = await company(agent), a = agent(); await a.post('/demo-login', { country: 'SA', role: 'admin' });
  const live = await a.get('/live'); assert.equal(live.trucks.filter((t) => t.trip).length, 3); assert.ok(live.trucks.every((t) => t.lat));
  assert.ok((await a.get('/dashboard')).alerts.some((x) => x.title === 'شاحنة واقفة من فترة'));
  for (const u of ['/pallets', `/trips/${live.trucks.find((t) => t.trip).trip.id}/path`, `/couriers/${live.couriers[0].id}/path`]) await a.get(u);
  seedLib.tick(db, app.locals.gps); seedLib.wipe(db); assert.equal(db.prepare('SELECT COUNT(*) n FROM companies').get().n, 1); assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  seedLib.seed(db, app.locals.gps); assert.equal((await c.a.get('/lists')).vehicles.length, 1);
}, true));
