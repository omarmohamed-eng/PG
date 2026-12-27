const assert = require('node:assert/strict');
const { open } = require('../db');
const { createApp } = require('../server');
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
module.exports = { boot, company, F, trip };
