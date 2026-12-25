// كل شركة تشتغل بقواعد بلدها، وأي رقم مصري أو سعودي يدخل
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../lib/util'), C = require('../lib/countries');
const { boot, company } = require('./helpers');
const reg = (country, phone) => ({ country, company: 'شركة', name: 'مدير', phone, password: 'secret-123' });
const CITY = { EG: ['القاهرة', 'الإسكندرية'], SA: ['الرياض', 'جدة'] };
const settings = async (a, o) => { const c = (await a.get('/settings')).company; return a.any(200, 'PUT', '/settings', { ...c, cod_limit: c.cod_limit / 100, ...o }); };

test('الجوال: كل أشكال كتابة الرقم في البلدين شكل واحد', () => {
  for (const p of ['01012345678', '+201012345678', '00201012345678', '201012345678', '1012345678', '٠١٠ ١٢٣٤ ٥٦٧٨', '+20 010 12345678']) assert.equal(U.phone(p), '01012345678', p);
  for (const p of ['0551234567', '+966551234567', '00966551234567', '966 55 123 4567', '551234567', '+966 0551234567']) assert.equal(U.phone(p), '0551234567', p);
  assert.equal(U.phone('0223456789'), '0223456789'); assert.equal(U.phone('+971501234567'), '+971501234567');
  assert.ok(U.isMobile('01512345678')); for (const p of ['0223456789', '01312345678', '+971501234567', '055123456']) assert.ok(!U.isMobile(p), p);
});

test('الدخول من أي بلد، بكود الدولة أو من غيره', () => boot(async ({ agent }) => {
  await agent().post('/register', reg('EG', '+966551234567')); await agent().post('/register', reg('SA', '01012345678'));
  for (const phone of ['0551234567', '966551234567', '+20 101 234 5678', '1012345678']) await agent().post('/login', { phone, password: 'secret-123' });
  await agent().no(400, 'POST', '/register', reg('SA', '+966 55 123 4567')); await agent().no(400, 'POST', '/register', reg('EG', '0223456789'));
}));

test('كل بلد بعملته وضريبته وإجازته ورقمه الضريبي', () => boot(async ({ agent }) => {
  for (const [country, phone, cur, vat, off, bad, good] of [['EG', '01099990001', 'ج.م', 14, '5', 'abc', '123-456-789'], ['SA', '0599990001', 'ر.س', 15, '5,6', '123456789', '300000000000003']]) {
    const a = agent(); await a.post('/register', reg(country, phone)); const me = await a.get('/me');
    assert.deepEqual([me.currency, me.company.vat_rate, me.company.off], [cur, vat, off]);
    const c = (await a.get('/settings')).company; await a.no(400, 'PUT', '/settings', { ...c, cod_limit: 100, vat_no: bad }); await settings(a, { vat_no: good, off: ['6', '1'], lic_no: '77' });
    const x = (await a.get('/settings')).company; assert.equal(x.vat_no, good.replace(/-/g, '')); assert.equal(x.off, '1,6'); assert.equal(x.lic_no, '77');
    await a.no(400, 'PUT', '/settings', { ...x, cod_limit: 100, off: [0, 1, 2, 3, 4, 5, 6] });
  }
  assert.equal(C.workday({ off_days: '5,6' }, '2026-12-25'), '2026-12-27'); assert.equal(C.workday({ off_days: '5' }, '2026-12-25'), '2026-12-26'); assert.equal(C.workday({ off_days: '' }, '2026-12-25'), '2026-12-25');
}));

test('العميل ما يختارش موعد في يوم إجازة', () => boot(async ({ agent }) => {
  const a = agent(); await a.post('/register', reg('EG', '01099990002')); const L = await a.get('/lists'), t = (await a.get('/me')).today, d1 = U.addDays(t, 1), d2 = U.addDays(t, 2);
  await settings(a, { off: [new Date(d1 + 'T00:00:00Z').getUTCDay()] });
  const s = await a.post('/shipments', { client_id: L.clients[0].id, from_city: 'القاهرة', to_city: 'أسوان', to_name: 'منى', to_phone: '+20 1012345678', landmark: 'x' }), track = (await a.get('/shipments/' + s.id)).track, pub = agent();
  assert.equal((await pub.get('/track/' + track)).next, d2); await pub.no(400, 'POST', `/track/${track}/reschedule`, { date: d1 }); await pub.post(`/track/${track}/reschedule`, { date: d2 });
}));

test('الشحنة المعفاة: من غير ضريبة، والرقم الرسمي يتسجل على الفاتورة', () => boot(async ({ agent, db }) => {
  for (const [country, phone] of [['EG', '01099990003'], ['SA', '0599990003']]) {
    const a = agent(); await a.post('/register', reg(country, phone)); const L = await a.get('/lists'), [from_city, to_city] = CITY[country], rate = C.COUNTRIES[country].vat;
    const mk = (o) => a.post('/shipments', { client_id: L.clients[0].id, service: 'freight', from_city, to_city, to_name: 'فرع', to_phone: '01000000000', weight: 100, price: 1000, ...o });
    const ids = [(await mk({})).id, (await mk({ tax_free: 1 })).id, (await mk({ service: 'parcel', tax_free: 1, nat_address: country === 'SA' ? 'RQMA4821' : '' })).id];
    for (const id of ids) db.prepare("UPDATE shipments SET stage = 'delivered', closed_at = ? WHERE id = ?").run(U.now(), id);
    const inv = await a.post('/invoices', { client_id: L.clients[0].id }), i = await a.get('/invoices/' + inv.id);
    assert.equal(i.subtotal, 300000); assert.equal(i.vat, 2000 * rate); assert.deepEqual(i.rows.map((r) => r.tax_free), [0, 1, 0]);
    await a.post(`/invoices/${inv.id}/tax-ref`, { tax_ref: 'UUID-1' }); assert.equal((await a.get('/invoices/' + inv.id)).tax_ref, 'UUID-1');
    const o = await company(agent); await o.a.no(404, 'POST', `/invoices/${inv.id}/tax-ref`, { tax_ref: 'x' });
  }
}));

test('بطاقة تشغيل منتهية توقف الرحلة الجديدة', () => boot(async ({ agent }) => {
  const c = await company(agent), v = (await c.a.get('/vehicles'))[0], t = (await c.a.get('/me')).today, s = await c.a.post('/shipments', { client_id: c.client, service: 'freight', from_city: 'القاهرة', to_city: 'الإسكندرية', to_name: 'فرع', to_phone: '01000000000', weight: 10 });
  const go = { driver_id: c.L.drivers[0].id, vehicle_id: v.id, from_city: 'القاهرة', to_city: 'الإسكندرية', shipments: [s.id] };
  await c.a.any(200, 'PUT', '/vehicles/' + v.id, { ...v, card_exp: U.addDays(t, -1) }); await c.a.no(400, 'POST', '/trips', go); await c.a.any(200, 'PUT', '/vehicles/' + v.id, { ...v, card_exp: U.addDays(t, 9) }); await c.a.post('/trips', go);
}));
