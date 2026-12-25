// الطبقة السهلة: رابط دخول من واتساب، بلاغات الطريق، قراءة رسالة العميل، المهام المقترحة، الرحلة السريعة، ورابط الطلبات.
const U = require('./lib/util');
const C = require('./lib/countries');
const { parseMessage } = require('./lib/message');
const { HttpError, bad, text, need, phone, money, now, coords, addDays, crypto } = U;

const LINK_DAYS = 60;
const PROBLEMS = { breakdown: 'عطل في العربية', accident: 'حادثة', traffic: 'زحمة أو طريق مقفول', customer: 'مشكلة عند العميل', goods: 'البضاعة اتأثرت', other: 'مشكلة تانية' };

module.exports = (app, ctx) => {
  const { q, tx, id, auth, own, person, throttle, startSession, createShipment, receive, couriers, balance, localDay, today, STAFF, DOCK } = ctx;
  const site = (req) => `${req.protocol}://${req.get('host')}`;

  // ---------- رابط الدخول للسائق والمندوب ----------
  app.post('/api/users/:id/link', auth(...STAFF), (req, res) => {
    const u = own(req, 'users', req.params.id);
    // الرابط بيدخّل على طول، فممنوع لأي دور يشوف بيانات الشركة
    if (!['driver', 'courier'].includes(u.role)) throw bad('الرابط للسائق والمندوب بس');
    if (!u.active) throw bad('الحساب موقوف');
    const token = crypto.randomBytes(24).toString('base64url');
    tx(() => {
      q('DELETE FROM links WHERE expires_at < ?').run(now());
      // آخر 5 روابط بس تفضل شغالة، عشان رسالة واتساب القديمة ما تفضلش مفتوحة للأبد
      q('DELETE FROM links WHERE user_id = ? AND id NOT IN (SELECT id FROM links WHERE user_id = ? ORDER BY id DESC LIMIT 4)').run(u.id, u.id);
      q('INSERT INTO links (company_id, user_id, token_hash, expires_at, created_at) VALUES (?,?,?,?,?)').run(req.co.id, u.id, U.sha(token), new Date(Date.now() + LINK_DAYS * 864e5).toISOString(), now());
    });
    res.json({ url: `${site(req)}/d/${token}`, name: u.name, phone: u.phone, role: u.role });
  });
  app.post('/api/users/:id/unlink', auth(...STAFF), (req, res) => {
    const u = own(req, 'users', req.params.id);
    if (!['driver', 'courier'].includes(u.role)) throw bad('الرابط للسائق والمندوب بس');
    tx(() => { q('DELETE FROM links WHERE user_id = ?').run(u.id); q('DELETE FROM sessions WHERE user_id = ?').run(u.id); });
    res.json({ ok: true });
  });
  app.post('/api/enter/:token', (req, res) => {
    throttle(`enter:${req.ip}`, 100);
    const l = q("SELECT l.id, l.user_id FROM links l JOIN users u ON u.id = l.user_id WHERE l.token_hash = ? AND l.expires_at > ? AND u.active = 1 AND u.role IN ('driver','courier')").get(U.sha(String(req.params.token)), now());
    if (!l) throw new HttpError(404, 'الرابط انتهى، اطلب رابط جديد من الشركة');
    q('UPDATE links SET used_at = ? WHERE id = ?').run(now(), l.id);
    startSession(res, l.user_id);
    res.json({ ok: true });
  });

  // ---------- عندي مشكلة ----------
  app.post('/api/problems', auth('driver', 'courier'), (req, res) => {
    const b = req.body || {}, l = coords(b);
    if (!PROBLEMS[b.kind]) throw bad('اختر نوع المشكلة');
    throttle(`problem:${req.user.id}`, 20);
    const t = req.user.role === 'driver' ? q("SELECT id FROM trips WHERE driver_id = ? AND status IN ('road','planned') ORDER BY status = 'road' DESC, id DESC LIMIT 1").get(req.user.id) : null;
    // لو المتصفح ما ادّاش مكان، ناخد آخر مكان وصل من الموبايل
    const at = l.lat !== null ? l : { lat: req.user.lat, lng: req.user.lng };
    q('INSERT INTO problems (company_id, user_id, trip_id, kind, note, lat, lng, at) VALUES (?,?,?,?,?,?,?,?)').run(req.co.id, req.user.id, t?.id || null, b.kind, text(b.note, 300), at.lat, at.lng, now());
    res.json({ ok: true, phone: req.co.phone });
  });
  app.get('/api/problems/mine', auth('driver', 'courier'), (req, res) => {
    const p = q("SELECT id, kind, at FROM problems WHERE user_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1").get(req.user.id);
    res.json({ open: p ? { ...p, title: PROBLEMS[p.kind] } : null, phone: req.co.phone });
  });
  app.post('/api/problems/:id/close', auth(...STAFF), (req, res) => {
    const n = q("UPDATE problems SET status = 'closed', closed_at = ? WHERE id = ? AND company_id = ? AND status = 'open'").run(now(), Number(req.params.id) || 0, req.co.id).changes;
    if (!n) throw new HttpError(404, 'غير موجود');
    res.json({ ok: true });
  });

  // ---------- صورة التسليم ----------
  app.get('/api/shipments/:id/proof', auth(...STAFF, 'client', 'warehouse'), (req, res) => {
    const s = own(req, 'shipments', req.params.id);
    if (req.user.role === 'client' && s.client_id !== req.user.client_id) throw new HttpError(404, 'الشحنة: غير موجود');
    const p = q('SELECT data FROM proofs WHERE shipment_id = ?').get(s.id);
    if (!p) throw new HttpError(404, 'غير موجود');
    res.type('image/jpeg').send(Buffer.from(p.data));
  });

  // ---------- الصق رسالة العميل ----------
  app.post('/api/parse', auth(...STAFF, 'client'), (req, res) => {
    const rows = parseMessage(req.co.country, need(req.body?.text, 'الصق الرسالة الأول', 30000));
    if (!rows.length) throw bad('الصق الرسالة الأول');
    res.json({ rows });
  });

  // ---------- رحلة سريعة ----------
  const waiting = (req) => q(`SELECT s.*, c.name client, COALESCE(w.city, s.from_city) at_city FROM shipments s JOIN clients c ON c.id = s.client_id LEFT JOIN warehouses w ON w.id = s.warehouse_id AND s.stage = 'warehouse'
    WHERE s.company_id = ? AND s.trip_id IS NULL AND s.stage IN ('source','warehouse') AND s.flag IS NOT 'toreturn' AND COALESCE(w.city, s.from_city) <> s.to_city ORDER BY s.promised IS NULL, s.promised, s.id LIMIT 1000`).all(req.co.id)
    .filter((s) => !C.missing(req.co.country, s).some((m) => m.blocks));
  const routes = (req) => {
    const g = new Map();
    for (const s of waiting(req)) { const k = `${s.at_city}|${s.to_city}`; if (!g.has(k)) g.set(k, { from: s.at_city, to: s.to_city, ships: [] }); g.get(k).ships.push(s); }
    return [...g.values()].map((r) => ({ ...r, count: r.ships.length, weight: r.ships.reduce((a, s) => a + s.weight, 0) })).sort((a, b) => b.weight - a.weight);
  };
  const freeTeam = (req) => {
    const t = today(req.co);
    return {
      vehicles: q(`SELECT id, plate, type, max_kg, lat, lng FROM vehicles v WHERE company_id = ? AND active = 1 AND (license_exp IS NULL OR license_exp >= ?) AND (insurance_exp IS NULL OR insurance_exp >= ?) AND (card_exp IS NULL OR card_exp >= ?)
        AND NOT EXISTS (SELECT 1 FROM trips t WHERE t.vehicle_id = v.id AND t.status IN ('planned','road')) ORDER BY max_kg, id`).all(req.co.id, t, t, t),
      drivers: q(`SELECT id, name, phone FROM users u WHERE company_id = ? AND role = 'driver' AND active = 1 AND NOT EXISTS (SELECT 1 FROM trips t WHERE t.driver_id = u.id AND t.status IN ('planned','road')) ORDER BY id`).all(req.co.id),
    };
  };
  app.get('/api/quick/trip', auth(...STAFF), (req, res) => {
    const list = routes(req), team = freeTeam(req), pick = list.find((r) => r.from === req.query.from && r.to === req.query.to) || list[0];
    const out = { routes: list.map(({ from, to, count, weight }) => ({ from, to, count, weight })), vehicles: team.vehicles, drivers: team.drivers, plan: null };
    if (pick) {
      // أصغر شاحنة تكفي الكل، ولو مفيش ناخد أكبر واحدة ونملاها بالأقدم موعداً
      const v = team.vehicles.find((x) => x.max_kg >= pick.weight) || team.vehicles.at(-1) || null, ships = []; let kg = 0;
      for (const s of pick.ships) if (!v || kg + s.weight <= v.max_kg) { ships.push(s); kg += s.weight; }
      // السائق اللي ساق نفس الشاحنة آخر مرة، أو أول سائق فاضي
      const last = v && q('SELECT driver_id d FROM trips WHERE vehicle_id = ? ORDER BY id DESC LIMIT 1').get(v.id)?.d, d = team.drivers.find((x) => x.id === last) || team.drivers[0] || null;
      const w = q('SELECT id, name FROM warehouses WHERE company_id = ? AND city = ? ORDER BY id LIMIT 1').get(req.co.id, pick.to) || null;
      out.plan = { from: pick.from, to: pick.to, vehicle_id: v?.id || null, driver_id: d?.id || null, warehouse: w, weight: kg, left: pick.count - ships.length, ships: pick.ships.map((s) => ({ id: s.id, code: s.code, to_name: s.to_name, client: s.client, weight: s.weight, on: ships.includes(s) })) };
    }
    res.json(out);
  });

  // ---------- استلام اللي وصل المستودع بضغطة ----------
  const arriving = (req) => q(`SELECT s.id, s.code, s.to_name, s.to_city, c.name client, w.id wid, w.name warehouse FROM shipments s JOIN clients c ON c.id = s.client_id
    JOIN warehouses w ON w.id = (SELECT MIN(id) FROM warehouses WHERE company_id = s.company_id AND city = s.from_city)
    WHERE s.company_id = ? AND s.stage = 'source' AND s.service = 'parcel' AND s.trip_id IS NULL ORDER BY s.id LIMIT 300`).all(req.co.id);
  app.get('/api/quick/receive', auth(...DOCK), (req, res) => res.json(arriving(req)));
  app.post('/api/quick/receive', auth(...DOCK), (req, res) => {
    const ids = new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number)), rows = arriving(req).filter((s) => ids.has(s.id));
    if (!rows.length) throw bad('اختر شحنة واحدة على الأقل');
    tx(() => rows.forEach((r) => receive(req, own(req, 'shipments', r.id), { id: r.wid, name: r.warehouse })));
    res.json({ ok: rows.length });
  });

  // ---------- رابط الطلبات للعميل ----------
  app.post('/api/clients/:id/order-link', auth(...STAFF), (req, res) => {
    const c = own(req, 'clients', req.params.id);
    if (req.body?.reset) q('DELETE FROM order_links WHERE client_id = ?').run(c.id);
    let k = q('SELECT key FROM order_links WHERE client_id = ?').get(c.id)?.key;
    if (!k) { k = crypto.randomBytes(12).toString('base64url'); q('INSERT INTO order_links (client_id, company_id, key) VALUES (?,?,?)').run(c.id, req.co.id, k); }
    res.json({ url: `${site(req)}/o/${k}`, name: c.name, phone: c.phone });
  });
  const linked = (req) => {
    throttle(`order:${req.ip}`, 200);
    const l = q('SELECT l.client_id, c.name client, co.* FROM order_links l JOIN clients c ON c.id = l.client_id AND c.active = 1 JOIN companies co ON co.id = l.company_id WHERE l.key = ?').get(String(req.params.key));
    if (!l) throw new HttpError(404, 'الرابط غير صحيح');
    return l;
  };
  app.get('/api/order/:key', (req, res) => {
    const l = linked(req), c = C.COUNTRIES[l.country];
    res.json({ company: l.name, client: l.client, country: l.country, currency: c.currency, cities: Object.keys(c.cities) });
  });
  app.post('/api/order/:key/parse', (req, res) => { const l = linked(req); res.json({ rows: parseMessage(l.country, need(req.body?.text, 'الصق الرسالة الأول', 5000)).slice(0, 1) }); });
  app.post('/api/order/:key', (req, res) => {
    const l = linked(req), b = req.body || {};
    throttle(`orderpost:${req.ip}`, 60);
    if (q("SELECT COUNT(*) n FROM requests WHERE client_id = ? AND status = 'new'").get(l.client_id).n >= 300) throw bad('فيه طلبات كتير مستنية المراجعة، كلم الشركة');
    const ph = phone(b.to_phone); if (ph.length < 8) throw bad('رقم جوال المستلم غير صحيح');
    const d = { to_name: need(b.to_name, 'اكتب اسم المستلم', 80), to_phone: ph, to_city: C.checkCity(l.country, b.to_city, 'مدينة الاستلام'), to_area: text(b.to_area, 80), to_street: text(b.to_street, 160), landmark: text(b.landmark, 160),
      nat_address: l.country === 'SA' ? C.natAddress(b.nat_address) : null, cod: money(b.cod, { name: 'مبلغ التحصيل' }) / 100, content: text(b.content, 160) };
    q('INSERT INTO requests (company_id, client_id, data, created_at) VALUES (?,?,?,?)').run(l.id, l.client_id, JSON.stringify(d), now());
    res.json({ ok: true });
  });
  const newRequests = (req) => q("SELECT r.*, c.name client, c.city FROM requests r JOIN clients c ON c.id = r.client_id WHERE r.company_id = ? AND r.status = 'new' ORDER BY r.id LIMIT 300").all(req.co.id).map((r) => ({ ...r, data: JSON.parse(r.data) }));
  app.get('/api/requests', auth(...STAFF), (req, res) => res.json(newRequests(req)));
  app.post('/api/requests', auth(...STAFF), (req, res) => {
    const ids = new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number)), rows = newRequests(req).filter((r) => ids.has(r.id)), errors = []; let ok = 0;
    if (!rows.length) throw bad('اختر طلب واحد على الأقل');
    const home = q('SELECT city FROM warehouses WHERE company_id = ? ORDER BY id LIMIT 1').get(req.co.id)?.city, cities = C.COUNTRIES[req.co.country].cities;
    for (const r of rows) {
      if (req.body.reject) { q("UPDATE requests SET status = 'rejected' WHERE id = ?").run(r.id); ok++; continue; }
      try {
        tx(() => { const s = createShipment(req, { ...r.data, client_id: r.client_id, from_city: cities[r.city] ? r.city : home || r.data.to_city }); q("UPDATE requests SET status = 'accepted', shipment_id = ? WHERE id = ?").run(s.id, r.id); });
        ok++;
      } catch (e) { if (!(e instanceof HttpError)) throw e; errors.push(`${r.data.to_name}: ${e.message}`); }
    }
    res.json({ ok, errors });
  });

  // ---------- اعمل ده دلوقتي: السيستم يرتب الشغل حسب الأهمية ----------
  app.get('/api/todo', auth(...STAFF), (req, res) => {
    const co = req.co, t = today(co), out = [], n = (sql, ...a) => q(sql).get(co.id, ...a).n;
    const add = (kind, o) => out.push({ kind, ...o });
    for (const p of q("SELECT p.*, u.name, u.phone, t.code trip FROM problems p JOIN users u ON u.id = p.user_id LEFT JOIN trips t ON t.id = p.trip_id WHERE p.company_id = ? AND p.status = 'open' ORDER BY p.id DESC LIMIT 10").all(co.id))
      add('problem', { id: p.id, title: PROBLEMS[p.kind], name: p.name, phone: p.phone, note: p.note, at: p.at, lat: p.lat, lng: p.lng, trip_id: p.trip_id });
    const reqs = n("SELECT COUNT(*) n FROM requests WHERE company_id = ? AND status = 'new'"); if (reqs) add('requests', { count: reqs });
    const team = couriers(req);
    const ready = n("SELECT COUNT(*) n FROM shipments s JOIN warehouses w ON w.id = s.warehouse_id WHERE s.company_id = ? AND s.stage = 'warehouse' AND s.trip_id IS NULL AND s.flag IS NOT 'toreturn' AND s.service = 'parcel' AND s.to_city = w.city AND (s.promised IS NULL OR s.promised <= ?)" + (co.country === 'SA' ? ' AND s.nat_address IS NOT NULL' : ''), t);
    if (ready && team.length) add('deliver', { count: ready, team: team.length });
    for (const r of q("SELECT t.id, t.driver_id, t.from_city, t.to_city, u.name FROM trips t JOIN users u ON u.id = t.driver_id WHERE t.company_id = ? AND t.status = 'planned' AND NOT EXISTS (SELECT 1 FROM links l WHERE l.user_id = t.driver_id AND l.created_at >= t.created_at) ORDER BY t.id LIMIT 3").all(co.id))
      add('sendtrip', { id: r.driver_id, trip_id: r.id, name: r.name, from: r.from_city, to: r.to_city });
    const busy = freeTeam(req), rs = routes(req);
    if (rs.length && busy.vehicles.length && busy.drivers.length) for (const r of rs.slice(0, 2)) add('trip', { from: r.from, to: r.to, count: r.count, weight: r.weight });
    const inn = arriving(req).length; if (inn) add('receive', { count: inn });
    for (const c of team.filter((x) => x.cash && (x.cash >= x.limit * 0.6 || !x.open)).sort((a, b) => b.cash - a.cash).slice(0, 2)) add('cash', { id: c.id, name: c.name, cash: c.cash, full: c.cash >= c.limit });
    const pay = q('SELECT * FROM clients WHERE company_id = ? AND active = 1').all(co.id).map((c) => ({ c, b: balance(co, c.id) })).filter(({ c, b }) => b.ready > 0 && b.oldest && addDays(localDay(co, b.oldest), c.settle_days) < t).sort((a, b) => b.b.ready - a.b.ready);
    for (const { c, b } of pay.slice(0, 2)) add('settle', { id: c.id, name: c.name, amount: b.ready, count: b.count });
    const back = n("SELECT COUNT(*) n FROM shipments WHERE company_id = ? AND flag = 'toreturn' AND stage = 'warehouse'"); if (back) add('return', { count: back });
    const noaddr = lacking(req).length; if (noaddr) add('address', { count: noaddr });
    // شركة جديدة: الخطوات اللي لسه ناقصة
    const setup = { courier: !!team.length, driver: !!n("SELECT COUNT(*) n FROM users WHERE company_id = ? AND role = 'driver' AND active = 1"), vehicle: !!n('SELECT COUNT(*) n FROM vehicles WHERE company_id = ? AND active = 1'), shipment: !!n('SELECT COUNT(*) n FROM shipments WHERE company_id = ?') };
    res.json({ tasks: out, setup: setup.shipment && (setup.courier || (setup.driver && setup.vehicle)) ? null : setup });
  });
  // شحنات واقفة على بيان من العميل، والعميل يقدر يكمّله بنفسه من رابط التتبع
  const lacking = (req) => (req.co.country === 'SA' ? q("SELECT id, code, to_name, to_phone, track FROM shipments WHERE company_id = ? AND service = 'parcel' AND stage IN ('source','warehouse') AND nat_address IS NULL ORDER BY id DESC LIMIT 100").all(req.co.id)
    : q("SELECT id, code, to_name, to_phone, track FROM shipments WHERE company_id = ? AND service = 'parcel' AND stage IN ('source','warehouse') AND (landmark IS NULL OR landmark = '') AND (to_street IS NULL OR to_street = '') AND lat IS NULL ORDER BY id DESC LIMIT 100").all(req.co.id));
  app.get('/api/quick/address', auth(...STAFF), (req, res) => res.json(lacking(req)));

  // ---------- مسح أي كود: السيستم يعرف المطلوب ----------
  app.post('/api/scan/any', auth(...DOCK), (req, res) => {
    const code = U.digits(req.body?.code).toUpperCase();
    if (code.startsWith('PLT-')) {
      const p = q("SELECT p.*, t.status trip_status FROM pallets p LEFT JOIN trips t ON t.id = p.trip_id WHERE p.company_id = ? AND p.code = ? AND p.status <> 'void'").get(req.co.id, code);
      if (!p) throw new HttpError(404, 'لا توجد بلتة بهذا الكود');
      const t = p.kind === 'load' && ['open', 'stored'].includes(p.status) && q("SELECT t.id, t.code FROM shipments s JOIN trips t ON t.id = s.trip_id WHERE s.id = ? AND t.status = 'planned'").get(p.shipment_id);
      return res.json(t ? { do: 'load', trip_id: t.id, trip: t.code, code } : p.kind !== 'stock' && (p.status === 'open' || (p.status === 'road' && p.trip_status === 'done')) ? { do: 'receive', code } : { do: 'open', link: `#/pallets/${code}` });
    }
    const s = q('SELECT * FROM shipments WHERE company_id = ? AND code = ?').get(req.co.id, code);
    if (!s) throw new HttpError(404, 'لا توجد شحنة بهذا الكود');
    res.json(!['delivered', 'returned', 'cancelled'].includes(s.stage) && (s.stage === 'source' && !s.trip_id || (s.stage === 'courier' && s.flag)) ? { do: 'receive', code } : { do: 'open', link: `#/shipments/${s.id}` });
  });
};
module.exports.PROBLEMS = PROBLEMS;
