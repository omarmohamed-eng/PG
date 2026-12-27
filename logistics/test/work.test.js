// شغل كل دور: الصلاحيات والحسابات والخطوات اللي ما ينفعش تتخطى
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, company, F, trip } = require('./helpers');
let n = 0;
const P = (c, o = {}) => ({ client_id: c.client, from_city: 'القاهرة', to_city: 'القاهرة', to_name: 'منى', to_phone: '01012345678', landmark: 'بجوار الجامع', ...o });
async function person(c, agent, role, o = {}) {
  const phone = `0120${String(1000000 + n++)}`, u = await c.a.post('/users', { role, name: `${role} ${n}`, phone, password: 'secret-123', ...(role === 'warehouse' && { warehouse_id: c.w1.id }), ...o }), x = agent(); await x.post('/login', { phone, password: 'secret-123' }); x.id = u.id; return x;
}
// شحنة وصلت المستودع واتسلمت للمندوب
async function out(c, courier, list) {
  const ids = []; for (const o of list) ids.push((await c.a.post('/shipments', P(c, o))).id);
  await c.a.post('/quick/receive', { ids }); const all = await c.a.get('/shipments?q='); const code = (id) => all.rows.find((s) => s.id === id).code;
  await c.a.post('/delivery/assign', { courier_id: courier.id, ids }); return ids.map((id) => ({ id, code: code(id) }));
}

test('سؤال البداية: الشركة تختار شغلها وتغيّره', () => boot(async ({ agent }) => {
  const a = agent(); await a.post('/register', { country: 'EG', company: 'مخزن', name: 'مدير', phone: '01066660001', password: 'secret-123', kinds: ['warehouse', 'hack'] });
  assert.deepEqual((await a.get('/me')).company.kinds, ['warehouse']);
  await a.any(400, 'PUT', '/kinds', { kinds: ['x'] }); await a.any(200, 'PUT', '/kinds', { kinds: ['courier', 'freight'] }); assert.deepEqual((await a.get('/me')).company.kinds, ['courier', 'freight']);
}));

test('صلاحيات الوظائف: كل واحد يعدّل شغله بس', () => boot(async ({ agent }) => {
  const c = await company(agent), J = {}; for (const j of ['dispatch', 'accounts', 'support', 'fleet', 'customs']) J[j] = await person(c, agent, 'ops', { job: j });
  const worker = await person(c, agent, 'warehouse'), boss = await person(c, agent, 'warehouse', { job: 'whmanager' }), plain = await person(c, agent, 'ops');
  assert.equal((await J.accounts.get('/me')).user.job, 'accounts');
  await J.accounts.get('/books'); await plain.get('/books'); for (const j of ['dispatch', 'support', 'fleet', 'customs']) for (const u of ['/books', '/costs', '/pay', '/day']) await J[j].no(403, 'GET', u);
  await J.accounts.post('/costs', { kind: 'rent', amount: 100 }); await J.support.no(403, 'POST', '/costs', { kind: 'rent', amount: 100 });
  await J.accounts.no(403, 'POST', '/shipments', P(c)); await J.support.post('/shipments', P(c));
  const v = c.L.vehicles[0].id; await J.fleet.post('/repairs', { vehicle_id: v, kind: 'oil' }); await J.accounts.no(403, 'POST', '/repairs', { vehicle_id: v, kind: 'oil' });
  await J.dispatch.no(403, 'POST', `/users/${c.L.drivers[0].id}/advance`, { amount: 5 });
  await boss.post('/docks', { time: '10:00', who: 'مورد' }); await worker.no(403, 'POST', '/docks', { time: '11:00', who: 'مورد' }); await worker.no(403, 'GET', '/books');
  await c.a.no(400, 'POST', '/users', { role: 'driver', job: 'accounts', name: 'x', phone: '01277777777', password: 'secret-123' });
}));

test('المندوب: يعدّ شحناته، والناقص يرجع للمستودع، وشغله يتنقل لغيره', () => boot(async ({ agent }) => {
  const c = await company(agent), k = await person(c, agent, 'courier'), k2 = await person(c, agent, 'courier'), [a, b, d] = await out(c, k, [{}, {}, {}]);
  assert.deepEqual(await k.post('/courier/accept', { missing: [b.id] }), { ok: 2, missing: 1 }); assert.equal((await c.a.get('/shipments/' + b.id)).stage, 'warehouse');
  await k.post('/courier/first/' + d.id); assert.equal((await k.get('/courier')).stops[0].id, d.id); await k2.no(404, 'POST', '/courier/first/' + d.id);
  await c.a.no(400, 'POST', `/users/${k.id}/reassign`, { to: k.id }); assert.equal((await c.a.post(`/users/${k.id}/reassign`, { to: k2.id })).ok, 2);
  assert.equal((await k.get('/courier')).stops.length, 0); assert.ok((await k2.get('/courier')).stops.every((s) => !s.accepted)); assert.ok(a);
}));

test('تسليم جزئي: يتحصل المدفوع بس، والباقي مرتجع، والعمولة والعهدة مظبوطة', () => boot(async ({ agent }) => {
  const c = await company(agent), k = await person(c, agent, 'courier'), [s] = await out(c, k, [{ pieces: 3, cod: 300 }]);
  await c.a.any(200, 'PATCH', `/users/${k.id}`, { fee: 15 });
  const go = (o) => ({ paid_by: 'cash', receiver: 'منى', partial: 1, ...o });
  await k.no(400, 'POST', `/shipments/${s.id}/deliver`, go({ back: 1, amount: 400 })); await k.no(400, 'POST', `/shipments/${s.id}/deliver`, go({ back: 0, amount: 100 }));
  await k.post(`/shipments/${s.id}/deliver`, go({ back: 1, amount: 200 }));
  const x = await c.a.get('/shipments/' + s.id); assert.equal(x.stage, 'delivered'); assert.equal(x.collected, 20000);
  const back = (await c.a.get('/shipments?q=')).rows.find((r) => r.id > s.id); assert.ok(back); assert.equal(back.pieces, 1); assert.equal(back.cod, 0);
  assert.equal((await k.get('/mine')).due.amount, 1500); await c.a.post('/pay/' + k.id); assert.equal((await k.get('/mine')).due.amount, 0); await c.a.no(400, 'POST', '/pay/' + k.id);
  assert.equal((await c.a.get('/books')).with_couriers, 20000);
}));

test('السائق: عيب خطير يوقف الرحلة ويفتح صيانة، والسلفة ناقص المصاريف', () => boot(async ({ agent }) => {
  const c = await company(agent), s = await c.a.post('/shipments', { client_id: c.client, ...F }), t = await trip(c, [s.id]), v = c.L.vehicles[0].id, u = c.L.drivers[0].id;
  assert.equal((await c.d.post(`/trips/${t.id}/check`, { bad: ['brakes'], note: 'صوت' })).stop, true); await c.d.no(400, 'POST', `/trips/${t.id}/depart`);
  assert.equal((await c.a.get('/garage')).repairs.length, 1);
  await c.d.post(`/trips/${t.id}/mark`); assert.equal((await c.d.post(`/trips/${t.id}/check`, { bad: ['kit'] })).stop, false); await c.d.post(`/trips/${t.id}/depart`); await c.d.no(400, 'POST', `/trips/${t.id}/check`, { bad: [] });
  await c.a.post(`/users/${u}/advance`, { amount: 500 }); await c.d.post(`/trips/${t.id}/expenses`, { kind: 'fuel', amount: 200 }); assert.equal((await c.d.get('/mine')).advance, 30000);
  await c.a.no(400, 'POST', `/users/${u}/advance`, { kind: 'back', amount: 301 }); assert.equal((await c.a.post(`/users/${u}/advance`, { kind: 'back', amount: 300 })).advance, 0);
  assert.equal((await c.d.get('/papers')).trip.loads.length, 1);
  const r = (await c.a.get('/garage')).repairs[0]; await c.a.post(`/repairs/${r.id}/done`, { cost: 50, next: 10000 }); await c.a.no(400, 'POST', `/repairs/${r.id}/done`, { cost: 50 });
  assert.equal((await c.a.get('/garage')).vehicles.find((x) => x.id === v).to_service, 10000);
}));

test('المخزن: استلام بفرق، نقل وتالف، جرد، وجولة تجهيز بالرفوف', () => boot(async ({ agent }) => {
  const c = await company(agent), boss = await person(c, agent, 'warehouse', { job: 'whmanager' }), w = c.w1.id;
  const i1 = (await c.a.post('/items', { client_id: c.client, name: 'عطر', barcode: '111', min_qty: 5 })).id, i2 = (await c.a.post('/items', { client_id: c.client, name: 'بخور', barcode: '222' })).id;
  const { id } = await c.a.post('/inbound', { client_id: c.client, warehouse_id: w, lines: [{ item_id: i1, qty: 10 }, { item_id: i2, qty: 4 }] }); const L = (await boss.get('/inbound'))[0].lines;
  await boss.no(400, 'POST', `/inbound/${id}/receive`, { line_id: L[0].id, qty: 1, broken: 2, bin: 'B-1' });
  await boss.post(`/inbound/${id}/receive`, { line_id: L[0].id, qty: 9, broken: 1, bin: 'b-1' }); await boss.post(`/inbound/${id}/receive`, { line_id: L[1].id, qty: 4, bin: 'A-1' });
  assert.deepEqual((await boss.post(`/inbound/${id}/close`)).diff, [{ name: 'عطر', qty: 10, got: 9 }]); await boss.no(400, 'POST', `/inbound/${id}/close`);
  const lots = async () => (await boss.get('/stock')).lots; const at = async (bin) => (await lots()).find((l) => l.bin === bin && l.qty > 0);
  assert.equal((await at('B-1')).qty, 8); await boss.no(400, 'POST', `/stock/${(await at('B-1')).id}/move`, { bin: 'B-1', qty: 1 }); await boss.post(`/stock/${(await at('B-1')).id}/move`, { bin: 'C-1', qty: 3 }); await boss.post(`/stock/${(await at('C-1')).id}/damage`, { qty: 1, reason: 'مكسور' });
  assert.equal((await at('C-1')).qty, 2);
  await c.a.post('/orders', { client_id: c.client, warehouse_id: w, dest: { to_name: 'منى', to_phone: '01012345678', to_city: 'القاهرة', landmark: 'x' }, lines: [{ item_id: i1, qty: 6 }, { item_id: i2, qty: 1 }] });
  const wave = (await boss.get('/mywork')).wave; assert.deepEqual(wave.map((x) => [x.bin, x.qty]), [['A-1', 1], ['B-1', 5], ['C-1', 1]]);
  assert.equal((await boss.post('/wtasks/counts', { n: 5 })).ok, 3); await boss.no(400, 'POST', '/wtasks/counts', { n: 5 });
  const k = (await boss.get('/mywork')).tasks.find((x) => x.bin === 'A-1'); assert.equal((await boss.post(`/wtasks/${k.id}/done`, { qty: 3 })).diff, -1); assert.equal((await at('A-1')).qty, 3); await boss.no(400, 'POST', `/wtasks/${k.id}/done`, { qty: 3 });
  await boss.post('/docks', { time: '09:00', who: 'مصنع' }); await boss.no(400, 'POST', '/docks', { time: '09:00', who: 'تاني' }); const d = (await boss.get('/whday')).docks[0]; await boss.post(`/docks/${d.id}/next`); await boss.post(`/docks/${d.id}/next`); await boss.no(400, 'POST', `/docks/${d.id}/next`);
}));

test('المحاسب: مكسب الشهر = الإيراد ناقص كل المصاريف', () => boot(async ({ agent }) => {
  const c = await company(agent), k = await person(c, agent, 'courier'); await c.a.any(200, 'PATCH', `/users/${k.id}`, { fee: 10 });
  const [s] = await out(c, k, [{ cod: 0 }]); await k.post(`/shipments/${s.id}/deliver`, { receiver: 'منى' }); await c.a.post('/costs', { kind: 'packing', amount: 25 });
  const m = (await c.a.get('/books')).month; assert.equal(m.team, 1000); assert.equal(m.costs, 2500); assert.equal(m.net, m.revenue - 3500); assert.ok(m.revenue >= 10000);
  const row = (await c.a.get('/costs')).rows[0]; await c.a.any(200, 'DELETE', '/costs/' + row.id); assert.equal((await c.a.get('/books')).month.costs, 0); assert.equal((await c.a.get('/day')).delivered, 1);
}));

test('خدمة العملاء والتاجر: مكالمة ورفض، وقرار التاجر في اللي ما اتسلمش', () => boot(async ({ agent }) => {
  const c = await company(agent), k = await person(c, agent, 'courier'), m = await person(c, agent, 'client', { client_id: c.client }), s0 = await c.a.post('/shipments', P(c));
  const co = (await c.a.get('/settings')).company; await c.a.any(200, 'PUT', '/settings', { ...co, cod_limit: co.cod_limit / 100, off: [] }); // نتيجة الاختبار ما تعتمدش على يوم تشغيله
  assert.equal((await c.a.get('/desk?q=01012345678')).length, 1); assert.equal((await c.a.get('/calls')).confirm.length, 1);
  await c.a.post('/calls', { shipment_id: s0.id, result: 'refused' }); assert.equal((await c.a.get('/shipments/' + s0.id)).stage, 'cancelled');
  const [a, b] = await out(c, k, [{}, {}]); for (const x of [a, b]) await k.post(`/shipments/${x.id}/fail`, { reason: 'noanswer' });
  assert.equal((await m.get('/decide')).length, 2); await m.post(`/shipments/${a.id}/decide`, { do: 'retry', to_phone: '01099999999' }); await m.post(`/shipments/${b.id}/decide`, { do: 'return' }); assert.equal((await m.get('/decide')).length, 0);
  const x = await c.a.get('/shipments/' + a.id); assert.equal(x.flag, null); assert.equal(x.to_phone, '01099999999'); assert.equal((await c.a.get('/shipments/' + b.id)).flag, 'toreturn');
  await m.post('/pickups', { count: 5, place: 'المعادي' }); const p = (await c.a.get('/pickups'))[0]; await k.no(404, 'POST', `/pickups/${p.id}/done`, { got: 5 }); await c.a.post(`/pickups/${p.id}/assign`, { courier_id: k.id }); await k.post(`/pickups/${p.id}/done`, { got: 4 }); assert.equal((await m.get('/pickups'))[0].got, 4);
}));

test('التخليص: الخطوات بالترتيب، وغرامة التأخير تتحسب', () => boot(async ({ agent }) => {
  const c = await company(agent), late = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), s = await c.a.post('/shipments', { client_id: c.client, ...F, service: 'container', container_no: 'MSKU1234565', free_until: late });
  const go = (o) => c.a.any(200, 'POST', '/customs/' + s.id, o), no = (o) => c.a.no(400, 'POST', '/customs/' + s.id, o);
  await no({ step: 'docs' }); await c.a.any(200, 'PATCH', '/shipments/' + s.id, { acid_no: '1234567890123456789' }); await go({ step: 'docs' }); await no({ step: 'inspection' });
  await go({ docs: ['bl', 'invoice', 'packing', 'origin', 'form4'], day_fee: 100 }); await go({ step: 'duties' }); await no({ step: 'released' }); await go({ duties: 900, step: 'released' }); await no({ step: 'empty' });
  const r = (await c.a.get('/customs')).rows[0]; assert.equal(r.step, 'released'); assert.equal(r.late, -r.left * 10000); assert.ok(r.left <= -2);
}));

test('عزل الشركات في كل الشاشات الجديدة', () => boot(async ({ agent }) => {
  const c = await company(agent), o = await company(agent), k = await person(c, agent, 'courier'), s = await c.a.post('/shipments', { client_id: c.client, ...F }), t = await trip(c, [s.id]), v = c.L.vehicles[0].id;
  const pk = (await c.a.post('/pickups', { client_id: c.client, count: 1, place: 'x' })).id, r = (await c.a.post('/repairs', { vehicle_id: v, kind: 'oil' })).id; await c.a.post('/costs', { kind: 'rent', amount: 5 }); const cost = (await c.a.get('/costs')).rows[0].id;
  for (const [m, u, b] of [['POST', `/pickups/${pk}/cancel`], ['POST', `/repairs/${r}/done`, { cost: 1 }], ['DELETE', `/costs/${cost}`], ['POST', `/pay/${k.id}`], ['POST', `/users/${c.L.drivers[0].id}/advance`, { amount: 1 }], ['POST', `/users/${k.id}/reassign`, { to: k.id }], ['POST', `/trips/${t.id}/check`, { bad: [] }], ['POST', `/trips/${t.id}/paid`], ['POST', '/calls', { shipment_id: s.id, result: 'ok' }], ['POST', `/customs/${s.id}`, {}], ['POST', `/shipments/${s.id}/decide`, { do: 'return' }], ['GET', `/vehicles/${v}/log`], ['POST', '/pickups', { client_id: c.client, count: 1, place: 'x' }], ['POST', `/warehouses/${c.w1.id}/shelves`, { shelves: 1 }]]) await o.a.no(404, m, u, b);
  assert.equal((await o.a.get('/pickups')).length, 0); assert.equal((await o.a.get('/garage')).repairs.length, 0); assert.equal((await o.a.get('/desk?q=01000000000')).length, 0);
}));

test('بيانات التجربة: كل دور يدخل ويلاقي شغل', () => boot(async ({ agent }) => {
  for (const country of ['EG', 'SA']) {
    const as = async (role, job) => { const x = agent(); await x.post('/demo-login', { country, role, job }); return x; };
    assert.ok((await (await as('warehouse', 'whmanager')).get('/whday')).docks.length); const w = await (await as('warehouse')).get('/mywork'); assert.ok(w.wave.length && w.tasks.length);
    const b = await (await as('ops', 'accounts')).get('/books'); assert.ok(b.due.length && b.month.net > 0, `${country} ${b.month.net}`); assert.ok((await (await as('ops', 'support')).get('/calls')).failed.length); assert.ok((await (await as('ops', 'fleet')).get('/garage')).repairs.length);
    assert.ok((await (await as('ops', 'customs')).get('/customs')).rows.length); assert.ok((await (await as('ops', 'dispatch')).get('/board')).pickups.length); assert.ok((await (await as('courier')).get('/mine')).due.amount > 0); assert.ok((await (await as('driver')).get('/mine')).given > 0); await (await as('client')).get('/insight');
    await agent().no(404, 'POST', '/demo-login', { country, role: 'admin', job: 'whmanager' });
  }
}, true));
