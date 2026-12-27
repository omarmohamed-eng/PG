// شغل كل دور في الشركة: مسؤول المخزن، عامل المخزن، المندوب، السائق، مسؤول التشغيل، المحاسب، خدمة العملاء، مسؤول الأسطول، المخلّص، والتاجر.
const U = require('./lib/util');
const C = require('./lib/countries');
const { HttpError, bad, text, need, phone, money, num, day, now, addDays } = U;

const KINDS = ['courier', 'freight', 'warehouse', 'customs'];
// الوظيفة بتحدد الشاشة، وكمان بتحدد إيه اللي يقدر يعدّله. من غير وظيفة = كل صلاحيات الدور
const JOBS = { ops: ['dispatch', 'accounts', 'support', 'fleet', 'customs'], warehouse: ['whmanager'] };
const BASE = 'me|logout|demo-login';
const CAN = {
  accounts: new RegExp(`^/(${BASE}|cash|settlements|invoices|costs|pay|clients|users/\\d+/advance|trips/\\d+/(expenses|paid))(/|$)`),
  support: new RegExp(`^/(${BASE}|parse|quote|requests|tickets|calls|pickups|problems|shipments(?!/\\d+/deliver)|clients/\\d+/order-link)(/|$)`),
  fleet: new RegExp(`^/(${BASE}|vehicles|repairs|problems|trips|users/\\d+/(link|unlink|license))(/|$)`),
  customs: new RegExp(`^/(${BASE}|parse|quote|customs|tickets|shipments(?!/\\d+/(deliver|return)))(/|$)`),
};
const MONEY = /^\/(cash|settlements|invoices|costs|pay|books|users\/\d+\/advance|trips\/\d+\/paid)(\/|$)/, BOOKS = /^\/(costs|pay|books|day)(\/|$)/;
function jobAllowed(u, method, path) {
  if (u.role !== 'ops' || !u.job) return true;
  if (BOOKS.test(path)) return u.job === 'accounts';
  if (method === 'GET') return true;
  return u.job === 'dispatch' ? !MONEY.test(path) : !CAN[u.job] || CAN[u.job].test(path);
}

const CHECKS = { tires: 'الكاوتش', brakes: 'الفرامل', lights: 'الأنوار', oil: 'الزيت والمياه', mirrors: 'المرايا والزجاج', load: 'تثبيت الحمولة', kit: 'طفاية وشنطة إسعاف', papers: 'الأوراق' };
const CRITICAL = ['tires', 'brakes', 'lights', 'load'];
const REPAIR = ['service', 'oil', 'tires', 'brakes', 'battery', 'body', 'other'];
const COST = ['rent', 'salary', 'power', 'packing', 'fine', 'office', 'other'];
const STEPS = ['arrived', 'docs', 'inspection', 'duties', 'released', 'empty'];
const DOCS = { EG: ['bl', 'invoice', 'packing', 'origin', 'form4'], SA: ['bl', 'invoice', 'packing', 'origin', 'saber'] };
const CLOSED = "('delivered','returned','cancelled')";

module.exports = (app, ctx) => {
  const { q, tx, id, auth, own, person, checkProof, couriers, balance, today, dayStart, event, move, SHIP, view, STAFF, DOCK, G } = ctx;
  const all = (sql, ...a) => q(sql).all(...a), one = (sql, ...a) => q(sql).get(...a);
  const boss = (req) => { if (req.user.role === 'warehouse' && req.user.job !== 'whmanager') throw new HttpError(403, 'الخطوة دي لمسؤول المخزن'); };
  const saveFile = (req, kind, v) => { const d = checkProof(v); return d ? id(q('INSERT INTO files (company_id, kind, data, at) VALUES (?,?,?,?)').run(req.co.id, kind, d, now())) : null; };
  const at0 = (req) => dayStart(req.co, today(req.co)), month0 = (req) => dayStart(req.co, today(req.co).slice(0, 8) + '01');
  const wh = (req, x) => own(req, 'warehouses', x || req.user.warehouse_id || one('SELECT MIN(id) id FROM warehouses WHERE company_id = ?', req.co.id).id);
  const row = (req, table, x) => { const r = one(`SELECT * FROM ${table} WHERE id = ? AND company_id = ?`, Number(x) || 0, req.co.id); if (!r) throw new HttpError(404, 'غير موجود'); return r; };

  app.get('/api/files/:id', auth('admin', 'ops', 'warehouse'), (req, res) => res.type('image/jpeg').send(Buffer.from(row(req, 'files', req.params.id).data)));
  app.put('/api/kinds', auth('admin'), (req, res) => {
    const k = KINDS.filter((x) => (req.body?.kinds || []).includes(x)); if (!k.length) throw bad('اختر نوع شغل واحد على الأقل');
    q('UPDATE companies SET kinds = ? WHERE id = ?').run(k.join(','), req.co.id); res.json({ ok: true });
  });

  // ---------- استلام الشحنات من عند التاجر ----------
  const PICK = 'SELECT p.*, c.name client, c.phone, c.city, u.name courier FROM pickups p JOIN clients c ON c.id = p.client_id LEFT JOIN users u ON u.id = p.courier_id';
  app.get('/api/pickups', auth(...STAFF, 'client', 'courier'), (req, res) => {
    const u = req.user;
    if (u.role === 'courier') return res.json(all(`${PICK} WHERE p.courier_id = ? AND p.status = 'assigned' ORDER BY p.day, p.id`, u.id));
    const m = u.role === 'client' ? u.client_id : null;
    res.json(all(`${PICK} WHERE p.company_id = ? AND (? IS NULL OR p.client_id = ?) ORDER BY CASE p.status WHEN 'new' THEN 0 WHEN 'assigned' THEN 1 ELSE 2 END, p.day, p.id DESC LIMIT 100`, req.co.id, m, m));
  });
  app.post('/api/pickups', auth(...STAFF, 'client'), (req, res) => {
    const b = req.body || {}, c = own(req, 'clients', req.user.role === 'client' ? req.user.client_id : b.client_id), d = day(b.day) || C.workday(req.co, today(req.co));
    if (d < today(req.co)) throw bad('اختر يوم من النهارده وبعده');
    if (req.user.role === 'client') C.notOff(req.co, d);
    res.json({ id: id(q('INSERT INTO pickups (company_id, client_id, day, count, place, note, at) VALUES (?,?,?,?,?,?,?)').run(req.co.id, c.id, d, num(b.count, { min: 1, max: 100000, int: true, name: 'عدد الشحنات' }), need(b.place, 'اكتب مكان الاستلام', 160), text(b.note, 200), now())) });
  });
  app.post('/api/pickups/:id/assign', auth(...STAFF), (req, res) => {
    const p = row(req, 'pickups', req.params.id), u = person(req, req.body?.courier_id, 'courier');
    if (!['new', 'assigned'].includes(p.status)) throw bad('الطلب ده اتقفل');
    q("UPDATE pickups SET courier_id = ?, status = 'assigned' WHERE id = ?").run(u.id, p.id); res.json({ ok: true });
  });
  app.post('/api/pickups/:id/done', auth('courier', ...STAFF), (req, res) => {
    const p = row(req, 'pickups', req.params.id); if (req.user.role === 'courier' && p.courier_id !== req.user.id) throw new HttpError(404, 'غير موجود');
    if (p.status !== 'assigned') throw bad('الطلب ده اتقفل');
    q("UPDATE pickups SET status = 'done', got = ?, done_at = ? WHERE id = ?").run(num(req.body?.got, { max: 100000, int: true, name: 'العدد' }), now(), p.id); res.json({ ok: true });
  });
  app.post('/api/pickups/:id/cancel', auth(...STAFF, 'client'), (req, res) => {
    const p = row(req, 'pickups', req.params.id); if (req.user.role === 'client' && p.client_id !== req.user.client_id) throw new HttpError(404, 'غير موجود');
    if (!['new', 'assigned'].includes(p.status)) throw bad('الطلب ده اتقفل');
    q("UPDATE pickups SET status = 'cancelled' WHERE id = ?").run(p.id); res.json({ ok: true });
  });

  // ---------- المندوب ----------
  // أول اليوم: المندوب يأكد إن الشحنات معاه فعلاً، والناقص يرجع على مسؤولية المستودع
  app.post('/api/courier/accept', auth('courier'), (req, res) => {
    const miss = new Set((req.body?.missing || []).map(Number)), rows = all("SELECT * FROM shipments WHERE courier_id = ? AND stage = 'courier' AND accepted = 0", req.user.id); let n = 0;
    tx(() => { for (const s of rows) {
      if (miss.has(s.id)) { n++; q("UPDATE shipments SET stage = 'warehouse', courier_id = NULL, stop_no = NULL WHERE id = ?").run(s.id); event(s, 'missing', req.user.name, req.user.id); } else q('UPDATE shipments SET accepted = 1 WHERE id = ?').run(s.id);
    } });
    res.json({ ok: rows.length - n, missing: n });
  });
  app.post('/api/courier/first/:id', auth('courier'), (req, res) => {
    const s = own(req, 'shipments', req.params.id); if (s.courier_id !== req.user.id || s.stage !== 'courier') throw new HttpError(404, 'الشحنة: غير موجود');
    q("UPDATE shipments SET stop_no = (SELECT COALESCE(MIN(stop_no),1) - 1 FROM shipments WHERE courier_id = ? AND stage = 'courier'), flag = CASE WHEN flag = 'failed' THEN NULL ELSE flag END WHERE id = ?").run(req.user.id, s.id); res.json({ ok: true });
  });
  // أرباح الشخص: عمولة لكل توصيلة أو رحلة من بعد آخر مرة اتحاسب فيها، والسلفة الباقية معاه
  function earned(u, from) {
    const n = u.role === 'driver' ? one("SELECT COUNT(*) n FROM trips WHERE driver_id = ? AND status = 'done' AND arrived_at > ?", u.id, from).n : one("SELECT COUNT(*) n FROM shipments WHERE courier_id = ? AND stage = 'delivered' AND closed_at > ?", u.id, from).n;
    return { count: n, amount: n * u.fee };
  }
  const lastPay = (u) => one('SELECT MAX(at) at FROM payouts WHERE user_id = ?', u.id).at || '';
  const advance = (u) => one('SELECT COALESCE(SUM(amount),0) v FROM advances WHERE user_id = ?', u.id).v - one('SELECT COALESCE(SUM(amount),0) v FROM trip_expenses WHERE user_id = ?', u.id).v;
  app.get('/api/mine', auth('courier', 'driver'), (req, res) => {
    const u = req.user, isD = u.role === 'driver';
    res.json({ fee: u.fee, today: earned(u, at0(req)), month: earned(u, month0(req)), due: earned(u, lastPay(u)), given: one('SELECT COALESCE(SUM(amount),0) v FROM advances WHERE user_id = ?', u.id).v, advance: advance(u),
      moves: isD ? all("SELECT 'give' kind, amount, note, at FROM advances WHERE user_id = ? UNION ALL SELECT kind, -amount, note, at FROM trip_expenses WHERE user_id = ? ORDER BY at DESC LIMIT 30", u.id, u.id) : [],
      paid: all('SELECT amount, count, at FROM payouts WHERE user_id = ? ORDER BY id DESC LIMIT 6', u.id) });
  });

  // ---------- السائق ----------
  const mineTrip = (req) => { const t = own(req, 'trips', req.params.id); if (req.user.role === 'driver' && t.driver_id !== req.user.id) throw new HttpError(404, 'الرحلة: غير موجود'); return t; };
  app.post('/api/trips/:id/check', auth('driver', ...STAFF), (req, res) => {
    const t = mineTrip(req), b = req.body || {}, list = Object.keys(CHECKS).filter((k) => (b.bad || []).includes(k)), stop = list.some((k) => CRITICAL.includes(k)) ? 1 : 0;
    if (t.status !== 'planned') throw bad('الفحص قبل بداية الرحلة');
    tx(() => {
      q('INSERT INTO checks (company_id, trip_id, vehicle_id, user_id, bad, stop, note, file_id, at) VALUES (?,?,?,?,?,?,?,?,?)').run(req.co.id, t.id, t.vehicle_id, req.user.id, list.join(','), stop, text(b.note, 300), saveFile(req, 'check', b.photo), now());
      if (list.length) q("INSERT INTO repairs (company_id, vehicle_id, kind, note, at) VALUES (?,?,'other',?,?)").run(req.co.id, t.vehicle_id, `${list.map((k) => CHECKS[k]).join('، ')}${b.note ? `: ${text(b.note, 200)}` : ''}`, now());
    });
    res.json({ stop: !!stop, phone: req.co.phone });
  });
  // وقت الانتظار: من ساعة ما السائق وصل لحد ما الشاحنة اتحركت أو اتفرغت
  app.post('/api/trips/:id/mark', auth('driver', ...STAFF), (req, res) => {
    const t = mineTrip(req), k = { planned: 'load_in', road: 'unload_in' }[t.status]; if (!k) throw bad('الرحلة مقفولة');
    if (!t[k]) q(`UPDATE trips SET ${k} = ? WHERE id = ?`).run(now(), t.id); res.json({ ok: true });
  });
  app.get('/api/papers', auth('driver'), (req, res) => {
    const t = one("SELECT t.*, w.name warehouse FROM trips t LEFT JOIN warehouses w ON w.id = t.warehouse_id WHERE driver_id = ? AND status IN ('road','planned') ORDER BY status = 'road' DESC, id DESC LIMIT 1", req.user.id) || one('SELECT * FROM trips WHERE driver_id = ? ORDER BY id DESC LIMIT 1', req.user.id);
    const v = t && one('SELECT plate, type, max_kg, license_exp, insurance_exp, inspection_exp, card_exp FROM vehicles WHERE id = ?', t.vehicle_id);
    res.json({ driver: { name: req.user.name, phone: req.user.phone, license_exp: req.user.license_exp }, vehicle: v || null, company: { name: req.co.name, phone: req.co.phone, vat_no: req.co.vat_no, lic_no: req.co.lic_no, lic_exp: req.co.lic_exp },
      trip: t && ['road', 'planned'].includes(t.status) ? { code: t.code, from: t.from_city, to: t.to_city, waybill_no: t.waybill_no, loads: all('SELECT code, content, pieces, weight, container_no FROM shipments WHERE trip_id = ?', t.id) } : null });
  });

  // ---------- مسؤول التشغيل: مين شغال ومين فاضي ----------
  app.get('/api/board', auth(...STAFF), (req, res) => {
    const co = req.co, t = today(co), prob = new Map(all("SELECT user_id, kind FROM problems WHERE company_id = ? AND status = 'open'", co.id).map((p) => [p.user_id, p.kind]));
    const late = all(`${SHIP} WHERE s.company_id = ? AND s.stage IN ('source','warehouse','courier') AND s.service = 'parcel' AND (s.promised < ? OR (s.promised IS NULL AND s.created_at < ?)) ORDER BY s.created_at LIMIT 30`, co.id, t, dayStart(co, addDays(t, -1)));
    res.json({
      couriers: couriers(req).map((c) => ({ ...c, problem: !!prob.get(c.id), waiting: one("SELECT COUNT(*) n FROM shipments WHERE courier_id = ? AND stage = 'courier' AND accepted = 0", c.id).n, gps: G.pub(one('SELECT * FROM users WHERE id = ?', c.id)) })),
      drivers: all("SELECT id, name, phone, license_exp FROM users WHERE company_id = ? AND role = 'driver' AND active = 1 ORDER BY id", co.id).map((d) => { const x = one("SELECT id, code, from_city, to_city, status, eta, load_in, unload_in FROM trips WHERE driver_id = ? AND status IN ('road','planned') ORDER BY status = 'road' DESC, id LIMIT 1", d.id); return { ...d, trip: x || null, problem: !!prob.get(d.id) }; }),
      pickups: all(`${PICK} WHERE p.company_id = ? AND p.status IN ('new','assigned') ORDER BY p.status = 'assigned', p.day, p.id`, co.id), late: late.map((s) => view(req, s)),
    });
  });
  // مندوب تعب أو عربيته عطلت: شغله كله يروح لمندوب تاني بضغطة
  app.post('/api/users/:id/reassign', auth(...STAFF), (req, res) => {
    const a = person(req, req.params.id, 'courier'), b = person(req, req.body?.to, 'courier'); if (a.id === b.id) throw bad('اختر مندوب تاني');
    const rows = all("SELECT * FROM shipments WHERE courier_id = ? AND stage = 'courier' AND flag IS NULL", a.id); if (!rows.length) throw bad('مفيش شحنات معاه');
    if (one("SELECT COALESCE(SUM(collected),0) v FROM shipments WHERE courier_id = ? AND paid_by = 'cash' AND handover_id IS NULL AND stage = 'delivered'", b.id).v >= req.co.cod_limit) throw bad(`${b.name} لازم يورّد العهدة قبل استلام شحنات جديدة`);
    tx(() => { for (const s of rows) { q('UPDATE shipments SET courier_id = ?, accepted = 0 WHERE id = ?').run(b.id, s.id); event(s, 'assigned', b.name, req.user.id); } ctx.orderStops(b.id); q("UPDATE pickups SET courier_id = ? WHERE courier_id = ? AND status = 'assigned'").run(b.id, a.id); });
    res.json({ ok: rows.length, to: b.id });
  });

  // ---------- مسؤول المخزن ----------
  app.get('/api/whday', auth(...DOCK), (req, res) => {
    const w = wh(req, req.query.wh), t = today(req.co), t0 = at0(req), used = one('SELECT COUNT(DISTINCT bin) n FROM stock WHERE warehouse_id = ? AND qty > 0', w.id).n;
    const n = (sql, ...a) => one(sql, w.id, ...a).n;
    res.json({ warehouse: { id: w.id, name: w.name, shelves: w.shelves, used }, orders: n("SELECT COUNT(*) n FROM orders WHERE warehouse_id = ? AND status IN ('new','picking')"), inside: n("SELECT COUNT(*) n FROM shipments WHERE warehouse_id = ? AND stage = 'warehouse'"),
      packed: n("SELECT COUNT(*) n FROM orders o JOIN shipments s ON s.id = o.shipment_id WHERE o.warehouse_id = ? AND s.created_at >= ?", t0),
      stuck: all(`${SHIP} WHERE s.warehouse_id = ? AND s.stage = 'warehouse' AND s.created_at < ? ORDER BY s.created_at LIMIT 20`, w.id, new Date(Date.now() - 48 * 36e5).toISOString()).map((s) => view(req, s)),
      expiring: all('SELECT s.id, s.bin, s.qty, s.expiry, s.pallet, i.name, c.name client, c.phone FROM stock s JOIN items i ON i.id = s.item_id JOIN clients c ON c.id = i.client_id WHERE s.warehouse_id = ? AND s.qty > 0 AND s.expiry <= ? ORDER BY s.expiry LIMIT 20', w.id, addDays(t, 30)),
      low: all('SELECT i.id, i.name, i.min_qty, c.name client, c.phone, COALESCE((SELECT SUM(qty) FROM stock s WHERE s.item_id = i.id),0) qty FROM items i JOIN clients c ON c.id = i.client_id WHERE i.company_id = ? AND i.min_qty > 0', req.co.id).filter((i) => i.qty < i.min_qty),
      docks: all("SELECT * FROM docks WHERE warehouse_id = ? AND day = ? AND status <> 'cancelled' ORDER BY time", w.id, t), inbound: inbounds(req).filter((x) => x.status === 'open' && x.warehouse_id === w.id),
      tasks: all("SELECT k.*, u.name user FROM wtasks k LEFT JOIN users u ON u.id = k.user_id WHERE k.warehouse_id = ? AND (k.status = 'open' OR k.done_at >= ?) ORDER BY k.status DESC, k.id", w.id, t0),
      team: all("SELECT u.id, u.name, (SELECT COALESCE(SUM(ABS(m.qty)),0) FROM stock_moves m WHERE m.user_id = u.id AND m.at >= ? AND m.kind = 'pick') picked, (SELECT COALESCE(SUM(m.qty),0) FROM stock_moves m WHERE m.user_id = u.id AND m.at >= ? AND m.kind = 'in') received, (SELECT COUNT(*) FROM events e WHERE e.user_id = u.id AND e.at >= ? AND e.kind = 'received') scans, (SELECT COUNT(*) FROM wtasks k WHERE k.done_by = u.id AND k.done_at >= ?) tasks FROM users u WHERE u.company_id = ? AND u.role = 'warehouse' AND u.active = 1", t0, t0, t0, t0, req.co.id),
      damages: all("SELECT m.qty, m.note, m.at, m.bin, i.name FROM stock_moves m JOIN items i ON i.id = m.item_id WHERE m.warehouse_id = ? AND m.kind = 'damage' ORDER BY m.id DESC LIMIT 5", w.id) });
  });
  app.post('/api/warehouses/:id/shelves', auth(...DOCK), (req, res) => { boss(req); q('UPDATE warehouses SET shelves = ? WHERE id = ?').run(num(req.body?.shelves, { min: 1, max: 1e6, int: true, name: 'عدد الرفوف' }), wh(req, req.params.id).id); res.json({ ok: true }); });
  app.post('/api/docks', auth(...DOCK), (req, res) => {
    boss(req); const b = req.body || {}, w = wh(req, b.warehouse_id), time = String(b.time || ''); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw bad('اختر الساعة');
    const d = day(b.day) || today(req.co); if (d < today(req.co)) throw bad('اختر يوم من النهارده وبعده');
    if (one("SELECT 1 FROM docks WHERE warehouse_id = ? AND day = ? AND time = ? AND status IN ('booked','arrived')", w.id, d, time)) throw bad('فيه شاحنة محجوزة في نفس الميعاد');
    q('INSERT INTO docks (company_id, warehouse_id, kind, day, time, who, plate, at) VALUES (?,?,?,?,?,?,?,?)').run(req.co.id, w.id, b.kind === 'out' ? 'out' : 'in', d, time, need(b.who, 'اكتب مين جاي', 80), text(b.plate, 20), now()); res.json({ ok: true });
  });
  app.post('/api/docks/:id/next', auth(...DOCK), (req, res) => {
    const d = row(req, 'docks', req.params.id);
    if (d.status === 'booked') q("UPDATE docks SET status = 'arrived', arrived_at = ? WHERE id = ?").run(now(), d.id); else if (d.status === 'arrived') q("UPDATE docks SET status = 'done', done_at = ? WHERE id = ?").run(now(), d.id); else throw bad('الموعد ده خلص');
    res.json({ ok: true });
  });
  app.post('/api/wtasks', auth(...DOCK), (req, res) => {
    boss(req); const b = req.body || {}, w = wh(req, b.warehouse_id), u = b.user_id ? person(req, b.user_id, 'warehouse') : null;
    q("INSERT INTO wtasks (company_id, warehouse_id, kind, text, user_id, by_id, at) VALUES (?,?,'other',?,?,?,?)").run(req.co.id, w.id, need(b.text, 'اكتب المهمة', 200), u?.id || null, req.user.id, now()); res.json({ ok: true });
  });
  // جرد يومي صغير: أكتر رفوف عدّى عليها وقت من غير عد
  app.post('/api/wtasks/counts', auth(...DOCK), (req, res) => {
    boss(req); const w = wh(req, req.body?.warehouse_id), u = req.body?.user_id ? person(req, req.body.user_id, 'warehouse') : null, n = num(req.body?.n || 5, { min: 1, max: 50, int: true, name: 'العدد' });
    const rows = all(`SELECT s.id FROM stock s WHERE s.warehouse_id = ? AND s.qty > 0 AND NOT EXISTS (SELECT 1 FROM wtasks k WHERE k.stock_id = s.id AND k.status = 'open')
      ORDER BY (SELECT MAX(done_at) FROM wtasks k WHERE k.stock_id = s.id) IS NOT NULL, (SELECT MAX(done_at) FROM wtasks k WHERE k.stock_id = s.id), s.bin LIMIT ?`, w.id, n);
    if (!rows.length) throw bad('كل الرفوف في قايمة الجرد بالفعل');
    tx(() => rows.forEach((s) => q("INSERT INTO wtasks (company_id, warehouse_id, kind, stock_id, user_id, by_id, at) VALUES (?,?,'count',?,?,?,?)").run(req.co.id, w.id, s.id, u?.id || null, req.user.id, now()))); res.json({ ok: rows.length });
  });
  app.post('/api/wtasks/:id/done', auth(...DOCK), (req, res) => {
    const k = row(req, 'wtasks', req.params.id); if (k.status !== 'open') throw bad('المهمة خلصت من قبل'); let diff = 0;
    tx(() => {
      if (k.kind === 'count') { const s = own(req, 'stock', k.stock_id), qty = num(req.body?.qty, { int: true, name: 'الكمية' }); diff = qty - s.qty; if (diff) { q('UPDATE stock SET qty = ? WHERE id = ?').run(qty, s.id); move(req, s.item_id, s.warehouse_id, s.bin, diff, 'count', 'جرد يومي'); } }
      q("UPDATE wtasks SET status = 'done', done_by = ?, done_at = ? WHERE id = ?").run(req.user.id, now(), k.id);
    });
    res.json({ diff });
  });

  // ---------- عامل المخزن: شغلي، وجولة تجهيز واحدة لكل الطلبات مترتبة بالرفوف ----------
  function wave(req, w) {
    const out = [], orders = all("SELECT id, code FROM orders WHERE warehouse_id = ? AND status IN ('new','picking') ORDER BY id LIMIT 12", w.id), left = new Map();
    orders.forEach((o, i) => {
      for (const l of all('SELECT l.*, i.name, i.barcode FROM order_lines l JOIN items i ON i.id = l.item_id WHERE l.order_id = ? AND l.picked < l.qty', o.id)) {
        // نفس ترتيب السحب في التجهيز: الأقرب انتهاءً الأول، مع حساب اللي الطلبات اللي قبله هتاخده
        if (!left.has(l.item_id)) left.set(l.item_id, all('SELECT bin, qty FROM stock WHERE item_id = ? AND warehouse_id = ? AND qty > 0 ORDER BY expiry IS NULL, expiry, bin', l.item_id, w.id).map((x) => ({ ...x })));
        let want = l.qty - l.picked; const lots = left.get(l.item_id);
        while (want > 0) { const s = lots.find((x) => x.qty > 0); if (!s) { out.push({ order_id: o.id, order: o.code, box: i + 1, name: l.name, barcode: l.barcode, bin: null, qty: want }); break; } const n = Math.min(want, s.qty); s.qty -= n; want -= n; out.push({ order_id: o.id, order: o.code, box: i + 1, name: l.name, barcode: l.barcode, bin: s.bin, qty: n }); }
      }
    });
    return out.sort((a, b) => (a.bin === null) - (b.bin === null) || String(a.bin).localeCompare(String(b.bin)));
  }
  app.get('/api/mywork', auth(...DOCK), (req, res) => {
    const w = wh(req, req.query.wh), tasks = all("SELECT k.*, s.bin, s.lot, i.name item, i.barcode FROM wtasks k LEFT JOIN stock s ON s.id = k.stock_id LEFT JOIN items i ON i.id = s.item_id WHERE k.warehouse_id = ? AND k.status = 'open' AND (k.user_id IS NULL OR k.user_id = ?) ORDER BY k.kind = 'count', s.bin, k.id", w.id, req.user.id);
    const ready = all("SELECT id, code FROM orders o WHERE warehouse_id = ? AND status = 'picking' AND NOT EXISTS (SELECT 1 FROM order_lines l WHERE l.order_id = o.id AND l.picked < l.qty)", w.id);
    res.json({ warehouse: w.name, wave: wave(req, w), pack: ready, tasks, inbound: inbounds(req).filter((x) => x.status === 'open' && x.warehouse_id === w.id), docks: all("SELECT * FROM docks WHERE warehouse_id = ? AND day = ? AND status IN ('booked','arrived') ORDER BY time", w.id, today(req.co)),
      done: one("SELECT COALESCE(SUM(ABS(qty)),0) n FROM stock_moves WHERE user_id = ? AND at >= ? AND kind IN ('pick','in')", req.user.id, at0(req)).n });
  });

  // ---------- بضاعة منتظرة: المتوقع والمستلم والفرق ----------
  const lines = (x) => all('SELECT l.id, l.item_id, l.qty, l.got, i.name, i.barcode, (SELECT bin FROM stock s WHERE s.item_id = l.item_id AND s.qty > 0 AND s.warehouse_id = ? ORDER BY s.qty DESC LIMIT 1) bin FROM inbound_lines l JOIN items i ON i.id = l.item_id WHERE l.inbound_id = ? ORDER BY l.id', x.warehouse_id, x.id);
  function inbounds(req) {
    const m = req.user.role === 'client' ? req.user.client_id : null;
    return all('SELECT b.*, c.name client, w.name warehouse FROM inbound b JOIN clients c ON c.id = b.client_id JOIN warehouses w ON w.id = b.warehouse_id WHERE b.company_id = ? AND (? IS NULL OR b.client_id = ?) ORDER BY b.status = \'open\' DESC, b.day, b.id DESC LIMIT 60', req.co.id, m, m).map((x) => ({ ...x, lines: lines(x) }));
  }
  app.get('/api/inbound', auth(...DOCK, 'client'), (req, res) => res.json(inbounds(req)));
  app.post('/api/inbound', auth(...DOCK, 'client'), (req, res) => {
    const b = req.body || {}, c = own(req, 'clients', req.user.role === 'client' ? req.user.client_id : b.client_id), w = wh(req, b.warehouse_id), ls = (b.lines || []).slice(0, 200);
    if (!ls.length) throw bad('اكتب كمية صنف واحد على الأقل');
    res.json({ id: tx(() => {
      const x = id(q('INSERT INTO inbound (company_id, client_id, warehouse_id, code, day, at) VALUES (?,?,?,?,?,?)').run(req.co.id, c.id, w.id, `IN-${100 + one('SELECT COUNT(*) n FROM inbound WHERE company_id = ?', req.co.id).n + 1}`, day(b.day) || today(req.co), now()));
      for (const l of ls) { const it = own(req, 'items', l.item_id); if (it.client_id !== c.id) throw bad('الصنف لا يخص هذا العميل'); q('INSERT INTO inbound_lines (company_id, inbound_id, item_id, qty) VALUES (?,?,?,?)').run(req.co.id, x, it.id, num(l.qty, { min: 1, int: true, name: 'الكمية' })); }
      return x;
    }) });
  });
  app.post('/api/inbound/:id/receive', auth(...DOCK), (req, res) => {
    const x = row(req, 'inbound', req.params.id), b = req.body || {}, l = lines(x).find((y) => y.id === Number(b.line_id)); if (x.status !== 'open') throw bad('الاستلام ده اتقفل'); if (!l) throw new HttpError(404, 'غير موجود');
    const qty = num(b.qty, { min: 1, int: true, name: 'الكمية' }), broken = num(b.broken || 0, { int: true, name: 'التالف' }), bin = need(b.bin, 'اكتب مكان الرف', 20).toUpperCase(), lot = text(b.lot, 30), exp = day(b.expiry); if (broken > qty) throw bad('التالف أكبر من المستلم');
    tx(() => {
      const old = one("SELECT expiry FROM stock WHERE item_id = ? AND warehouse_id = ? AND bin = ? AND lot = ? AND pallet = ''", l.item_id, x.warehouse_id, bin, lot); if (old && (old.expiry || null) !== exp) throw bad('نفس الرف فيه تاريخ صلاحية مختلف، اكتب رقم دفعة مختلف');
      if (qty > broken) { q("INSERT INTO stock (company_id, item_id, warehouse_id, bin, lot, expiry, pallet, qty) VALUES (?,?,?,?,?,?,'',?) ON CONFLICT (item_id, warehouse_id, bin, lot, pallet) DO UPDATE SET qty = qty + excluded.qty").run(req.co.id, l.item_id, x.warehouse_id, bin, lot, exp, qty - broken); move(req, l.item_id, x.warehouse_id, bin, qty - broken, 'in', x.code); }
      if (broken) move(req, l.item_id, x.warehouse_id, bin, 0, 'damage', `${broken} · ${x.code}`);
      q('UPDATE inbound_lines SET got = got + ? WHERE id = ?').run(qty, l.id);
    });
    res.json({ ok: true });
  });
  app.post('/api/inbound/:id/close', auth(...DOCK), (req, res) => {
    const x = row(req, 'inbound', req.params.id); if (x.status !== 'open') throw bad('الاستلام ده اتقفل');
    q("UPDATE inbound SET status = 'done', done_at = ? WHERE id = ?").run(now(), x.id); const c = own(req, 'clients', x.client_id);
    res.json({ code: x.code, client: c.name, phone: c.phone, diff: lines(x).filter((l) => l.got !== l.qty).map((l) => ({ name: l.name, qty: l.qty, got: l.got })) });
  });
  const loose = (req) => { const s = own(req, 'stock', req.params.id); if (s.pallet) throw bad('الكمية دي على بلتة، انقل البلتة كلها من صفحة البلتات'); return s; };
  app.post('/api/stock/:id/move', auth(...DOCK), (req, res) => {
    const s = loose(req), b = req.body || {}, w = wh(req, b.warehouse_id || s.warehouse_id), bin = need(b.bin, 'اكتب مكان الرف', 20).toUpperCase(), qty = num(b.qty, { min: 1, max: s.qty, int: true, name: 'الكمية' });
    if (w.id === s.warehouse_id && bin === s.bin) throw bad('اختر رف مختلف');
    tx(() => {
      const old = one("SELECT expiry FROM stock WHERE item_id = ? AND warehouse_id = ? AND bin = ? AND lot = ? AND pallet = ''", s.item_id, w.id, bin, s.lot); if (old && (old.expiry || null) !== (s.expiry || null)) throw bad('الرف ده فيه نفس الصنف بصلاحية مختلفة، اختر رف تاني');
      q('UPDATE stock SET qty = qty - ? WHERE id = ?').run(qty, s.id);
      q("INSERT INTO stock (company_id, item_id, warehouse_id, bin, lot, expiry, pallet, qty) VALUES (?,?,?,?,?,?,'',?) ON CONFLICT (item_id, warehouse_id, bin, lot, pallet) DO UPDATE SET qty = qty + excluded.qty").run(req.co.id, s.item_id, w.id, bin, s.lot, s.expiry, qty);
      move(req, s.item_id, s.warehouse_id, s.bin, -qty, 'move', bin); move(req, s.item_id, w.id, bin, qty, 'move', s.bin);
    });
    res.json({ ok: true });
  });
  app.post('/api/stock/:id/damage', auth(...DOCK), (req, res) => {
    const s = loose(req), qty = num(req.body?.qty, { min: 1, max: s.qty, int: true, name: 'الكمية' }), why = need(req.body?.reason, 'اكتب سبب التلف', 120);
    tx(() => { q('UPDATE stock SET qty = qty - ? WHERE id = ?').run(qty, s.id); move(req, s.item_id, s.warehouse_id, s.bin, -qty, 'damage', why); }); res.json({ ok: true });
  });
  app.get('/api/items/:id/card', auth(...DOCK, 'client'), (req, res) => {
    const i = own(req, 'items', req.params.id); if (req.user.role === 'client' && i.client_id !== req.user.client_id) throw new HttpError(404, 'الصنف: غير موجود');
    const out30 = -one("SELECT COALESCE(SUM(qty),0) v FROM stock_moves WHERE item_id = ? AND kind = 'pick' AND at >= ?", i.id, new Date(Date.now() - 30 * 864e5).toISOString()).v, qty = one('SELECT COALESCE(SUM(qty),0) v FROM stock WHERE item_id = ?', i.id).v;
    res.json({ name: i.name, barcode: i.barcode, qty, out30, days: out30 ? Math.floor(qty / (out30 / 30)) : null, moves: all('SELECT m.kind, m.qty, m.bin, m.note, m.at, u.name user FROM stock_moves m LEFT JOIN users u ON u.id = m.user_id WHERE m.item_id = ? ORDER BY m.id DESC LIMIT 40', i.id) });
  });

  // ---------- المحاسب ----------
  const revenue = (req, from) => one("SELECT COALESCE(SUM(CASE WHEN stage = 'delivered' THEN price + cod_fee ELSE return_fee END),0) v FROM shipments WHERE company_id = ? AND stage IN ('delivered','returned') AND closed_at >= ?", req.co.id, from).v;
  function profit(req, from, fromDay) {
    const co = req.co.id, sum = (sql, x) => one(sql, co, x).v, people = all("SELECT * FROM users WHERE company_id = ? AND role IN ('courier','driver')", co);
    const r = { revenue: revenue(req, from), trips: sum('SELECT COALESCE(SUM(amount),0) v FROM trip_expenses WHERE company_id = ? AND at >= ?', from), partners: sum("SELECT COALESCE(SUM(partner_cost),0) v FROM trips WHERE company_id = ? AND status IN ('road','done') AND departed_at >= ?", from),
      repairs: sum("SELECT COALESCE(SUM(cost),0) v FROM repairs WHERE company_id = ? AND status = 'done' AND done_at >= ?", from), team: people.reduce((a, u) => a + earned(u, from).amount, 0), costs: sum('SELECT COALESCE(SUM(amount),0) v FROM costs WHERE company_id = ? AND day >= ?', fromDay) };
    return { ...r, net: r.revenue - r.trips - r.partners - r.repairs - r.team - r.costs };
  }
  app.get('/api/books', auth(...STAFF), (req, res) => {
    const co = req.co, t = today(co), t0 = at0(req), clients = all('SELECT * FROM clients WHERE company_id = ? AND active = 1', co.id).map((c) => ({ c, b: balance(co, c.id) }));
    const due = all("SELECT i.id, i.no, i.total, i.issued_at, c.name client, c.phone FROM invoices i JOIN clients c ON c.id = i.client_id WHERE i.company_id = ? AND i.status = 'due' ORDER BY i.issued_at", co.id).map((i) => ({ ...i, days: Math.floor((Date.now() - Date.parse(i.issued_at)) / 864e5) }));
    res.json({ month: profit(req, month0(req), t.slice(0, 8) + '01'), cash_in: one('SELECT COALESCE(SUM(amount),0) v FROM cash_handovers WHERE company_id = ? AND at >= ?', co.id, t0).v, with_couriers: couriers(req).reduce((a, c) => a + c.cash, 0),
      owe_clients: clients.reduce((a, x) => a + Math.max(0, x.b.ready), 0) + one("SELECT COALESCE(SUM(net),0) v FROM settlements WHERE company_id = ? AND status = 'due'", co.id).v, unbilled: clients.reduce((a, x) => a + x.b.bill, 0), due,
      ages: [[0, 30], [31, 60], [61, 1e9]].map(([a, b]) => due.filter((i) => i.days >= a && i.days <= b).reduce((x, i) => x + i.total, 0)),
      partners: all("SELECT t.id, t.code, t.from_city, t.to_city, t.partner_cost, t.arrived_at, v.partner_name, v.plate FROM trips t JOIN vehicles v ON v.id = t.vehicle_id WHERE t.company_id = ? AND t.status = 'done' AND t.partner_cost > 0 AND t.partner_paid IS NULL ORDER BY t.arrived_at", co.id) });
  });
  app.post('/api/trips/:id/paid', auth(...STAFF), (req, res) => { const t = own(req, 'trips', req.params.id); if (!t.partner_cost || t.partner_paid) throw bad('مفيش مبلغ مستحق'); q('UPDATE trips SET partner_paid = ? WHERE id = ?').run(now(), t.id); res.json({ ok: true }); });
  app.get('/api/costs', auth(...STAFF), (req, res) => { const m = `${/^\d{4}-\d{2}$/.test(req.query.m) ? req.query.m : today(req.co).slice(0, 7)}`; res.json({ month: m, rows: all('SELECT c.*, u.name user FROM costs c LEFT JOIN users u ON u.id = c.by_id WHERE c.company_id = ? AND c.day LIKE ? ORDER BY c.day DESC, c.id DESC', req.co.id, `${m}-%`) }); });
  app.post('/api/costs', auth(...STAFF), (req, res) => { const b = req.body || {}; if (!COST.includes(b.kind)) throw bad('اختر نوع المصروف'); q('INSERT INTO costs (company_id, kind, amount, note, day, by_id, at) VALUES (?,?,?,?,?,?,?)').run(req.co.id, b.kind, money(b.amount, { min: 0.01 }), text(b.note, 120), day(b.day) || today(req.co), req.user.id, now()); res.json({ ok: true }); });
  app.delete('/api/costs/:id', auth(...STAFF), (req, res) => { q('DELETE FROM costs WHERE id = ?').run(row(req, 'costs', req.params.id).id); res.json({ ok: true }); });
  app.get('/api/pay', auth(...STAFF), (req, res) => res.json(all("SELECT * FROM users WHERE company_id = ? AND role IN ('courier','driver') AND active = 1 ORDER BY role, id", req.co.id).map((u) => ({ id: u.id, name: u.name, role: u.role, phone: u.phone, fee: u.fee, due: earned(u, lastPay(u)), advance: u.role === 'driver' ? advance(u) : 0, last: lastPay(u) || null }))));
  app.post('/api/pay/:id', auth(...STAFF), (req, res) => {
    const u = own(req, 'users', req.params.id); if (!['courier', 'driver'].includes(u.role)) throw bad('اختر مندوب أو سائق');
    const r = tx(() => { const e = earned(u, lastPay(u)); if (!e.amount) throw bad('مفيش مبلغ مستحق'); q('INSERT INTO payouts (company_id, user_id, count, amount, by_id, at) VALUES (?,?,?,?,?,?)').run(req.co.id, u.id, e.count, e.amount, req.user.id, now()); return e; }); res.json(r);
  });
  app.post('/api/users/:id/advance', auth(...STAFF), (req, res) => {
    const u = person(req, req.params.id, 'driver'), back = req.body?.kind === 'back', v = money(req.body?.amount, { min: 0.01 }); if (back && v > advance(u)) throw bad('المبلغ أكبر من الباقي معاه');
    q('INSERT INTO advances (company_id, user_id, amount, note, by_id, at) VALUES (?,?,?,?,?,?)').run(req.co.id, u.id, back ? -v : v, text(req.body?.note, 120), req.user.id, now()); res.json({ advance: advance(u) });
  });

  // ---------- صاحب الشركة: ملخص اليوم ----------
  app.get('/api/day', auth('admin', 'ops'), (req, res) => {
    const co = req.co, t = today(co), t0 = at0(req), n = (sql) => one(sql, co.id, t0).n, ok = n("SELECT COUNT(*) n FROM shipments WHERE company_id = ? AND stage = 'delivered' AND closed_at >= ?"), no = n('SELECT COUNT(*) n FROM attempts WHERE company_id = ? AND at >= ?');
    res.json({ day: t, company: co.name, delivered: ok, failed: no, created: n('SELECT COUNT(*) n FROM shipments WHERE company_id = ? AND created_at >= ?'), collected: one("SELECT COALESCE(SUM(collected),0) v FROM shipments WHERE company_id = ? AND stage = 'delivered' AND closed_at >= ?", co.id, t0).v,
      with_couriers: couriers(req).reduce((a, c) => a + c.cash, 0), road: one("SELECT COUNT(*) n FROM trips WHERE company_id = ? AND status = 'road'", co.id).n, problems: one("SELECT COUNT(*) n FROM problems WHERE company_id = ? AND status = 'open'", co.id).n, profit: profit(req, t0, t),
      best: one("SELECT u.name, COUNT(*) n FROM shipments s JOIN users u ON u.id = s.courier_id WHERE s.company_id = ? AND s.stage = 'delivered' AND s.closed_at >= ? GROUP BY u.id ORDER BY n DESC LIMIT 1", co.id, t0) || null });
  });

  // ---------- خدمة العملاء ----------
  app.get('/api/desk', auth(...STAFF), (req, res) => {
    const s = text(req.query.q, 60); if (s.length < 3) return res.json([]);
    const like = `%${s.replace(/[%_\\]/g, '\\$&')}%`, tel = phone(s).replace(/^\+?(20|966)/, '').replace(/^0/, '');
    res.json(all(`${SHIP} WHERE s.company_id = ? AND (s.code LIKE ? ESCAPE '\\' OR s.to_name LIKE ? ESCAPE '\\' OR (? <> '' AND s.to_phone LIKE ?)) ORDER BY s.stage IN ${CLOSED}, s.id DESC LIMIT 12`, req.co.id, like, like, tel.length > 3 ? tel : '', `%${tel}%`).map((x) => ({ ...view(req, x), last: one('SELECT reason, at FROM attempts WHERE shipment_id = ? ORDER BY id DESC LIMIT 1', x.id) || null, courier_phone: x.courier_id ? one('SELECT phone FROM users WHERE id = ?', x.courier_id).phone : null })));
  });
  app.get('/api/calls', auth(...STAFF), (req, res) => {
    const t0 = at0(req), more = (s) => ({ ...view(req, s), tries: one('SELECT COUNT(*) n FROM calls WHERE shipment_id = ?', s.id).n, last: one('SELECT reason, at FROM attempts WHERE shipment_id = ? ORDER BY id DESC LIMIT 1', s.id) || null });
    // اللي اتكلم النهارده وما ردش ينزل آخر القايمة
    const pick = (cond) => all(`${SHIP} WHERE s.company_id = ? AND s.service = 'parcel' AND ${cond} ORDER BY (SELECT COUNT(*) FROM calls k WHERE k.shipment_id = s.id AND k.at >= ?), s.id LIMIT 60`, req.co.id, t0).map(more);
    res.json({ failed: pick("s.flag = 'failed' AND s.stage IN ('courier','warehouse')"), confirm: pick("s.confirmed = 0 AND s.flag IS NULL AND s.stage IN ('source','warehouse')"), done: one('SELECT COUNT(*) n FROM calls WHERE company_id = ? AND at >= ?', req.co.id, t0).n });
  });
  app.post('/api/calls', auth(...STAFF), (req, res) => {
    const b = req.body || {}, s = own(req, 'shipments', b.shipment_id), t = today(req.co); if (['delivered', 'returned', 'cancelled'].includes(s.stage)) throw bad('الشحنة مقفولة');
    if (!['ok', 'later', 'noanswer', 'refused'].includes(b.result)) throw bad('اختر نتيجة المكالمة');
    const d = b.result === 'later' ? day(b.promised) : null; if (b.result === 'later' && (!d || d < t)) throw bad('اختر الموعد الجديد');
    tx(() => {
      q('INSERT INTO calls (company_id, shipment_id, result, user_id, at) VALUES (?,?,?,?,?)').run(req.co.id, s.id, b.result, req.user.id, now());
      if (b.result === 'ok' || b.result === 'later') { q("UPDATE shipments SET confirmed = 1, promised = COALESCE(?, promised), flag = CASE WHEN flag = 'failed' AND (? IS NULL OR ? <= ?) THEN NULL ELSE flag END WHERE id = ?").run(d, d, d, t, s.id); event(s, d ? 'rescheduled' : 'confirmed', d, req.user.id); }
      if (b.result === 'refused' && s.stage === 'source' && !s.trip_id) { q("UPDATE shipments SET stage = 'cancelled', closed_at = ?, flag = NULL, pallet_id = NULL WHERE id = ?").run(now(), s.id); event(s, 'cancelled', null, req.user.id); } else if (b.result === 'refused') { q("UPDATE shipments SET flag = 'toreturn' WHERE id = ?").run(s.id); event(s, 'refused', null, req.user.id); }
    });
    res.json({ ok: true });
  });

  // ---------- مسؤول الأسطول ----------
  app.get('/api/garage', auth(...STAFF), (req, res) => {
    const co = req.co, t = today(co), soon = addDays(t, 30), from = new Date(Date.now() - 90 * 864e5).toISOString();
    const vehicles = all('SELECT * FROM vehicles WHERE company_id = ? AND active = 1 ORDER BY id', co.id).map((v) => {
      const km = one("SELECT COALESCE(SUM(km),0) v FROM trips WHERE vehicle_id = ? AND status IN ('done','road') AND departed_at >= ?", v.id, from).v, sum = (k) => one(`SELECT COALESCE(SUM(e.amount),0) v FROM trip_expenses e JOIN trips t ON t.id = e.trip_id WHERE t.vehicle_id = ? AND e.at >= ? ${k}`, v.id, from).v, fix = one("SELECT COALESCE(SUM(cost),0) v FROM repairs WHERE vehicle_id = ? AND status = 'done' AND done_at >= ?", v.id, from).v;
      const trip = one("SELECT id, code, from_city, to_city, status FROM trips WHERE vehicle_id = ? AND status IN ('road','planned') ORDER BY status = 'road' DESC LIMIT 1", v.id), chk = one('SELECT bad, stop, at FROM checks WHERE vehicle_id = ? ORDER BY id DESC LIMIT 1', v.id);
      return { id: v.id, plate: v.plate, type: v.type, owner: v.owner, odometer: v.odometer, to_service: v.service_km ? v.service_km - v.odometer : null, km, fuel100: km ? Math.round(sum("AND e.kind = 'fuel'") / km * 100) : null, perkm: km ? Math.round((sum('') + fix) / km) : null, trip: trip || null, check: chk || null, open: one("SELECT COUNT(*) n FROM repairs WHERE vehicle_id = ? AND status = 'open'", v.id).n,
        docs: [['license_exp', 'رخصة الشاحنة'], ['insurance_exp', 'تأمين الشاحنة'], ['inspection_exp', 'فحص الشاحنة'], ['card_exp', 'بطاقة التشغيل']].filter(([k]) => v[k] && v[k] <= soon).map(([k, name]) => ({ name, day: v[k], late: v[k] < t })) };
    });
    res.json({ vehicles, repairs: all("SELECT r.*, v.plate FROM repairs r JOIN vehicles v ON v.id = r.vehicle_id WHERE r.company_id = ? AND r.status = 'open' ORDER BY r.id DESC", co.id), licenses: all("SELECT id, name, phone, license_exp FROM users WHERE company_id = ? AND role = 'driver' AND active = 1 ORDER BY license_exp IS NULL DESC, license_exp", co.id) });
  });
  app.get('/api/vehicles/:id/log', auth(...STAFF), (req, res) => { const v = own(req, 'vehicles', req.params.id); res.json({ plate: v.plate, repairs: all('SELECT * FROM repairs WHERE vehicle_id = ? ORDER BY id DESC LIMIT 40', v.id), checks: all('SELECT c.id, c.bad, c.stop, c.note, c.file_id, c.at, u.name user FROM checks c JOIN users u ON u.id = c.user_id WHERE c.vehicle_id = ? ORDER BY c.id DESC LIMIT 15', v.id) }); });
  app.post('/api/repairs', auth(...STAFF), (req, res) => { const b = req.body || {}, v = own(req, 'vehicles', b.vehicle_id); if (!REPAIR.includes(b.kind)) throw bad('اختر نوع الصيانة'); res.json({ id: id(q('INSERT INTO repairs (company_id, vehicle_id, kind, note, at) VALUES (?,?,?,?,?)').run(req.co.id, v.id, b.kind, text(b.note, 200), now())) }); });
  app.post('/api/repairs/:id/done', auth(...STAFF), (req, res) => {
    const r = row(req, 'repairs', req.params.id), b = req.body || {}, v = own(req, 'vehicles', r.vehicle_id); if (r.status !== 'open') throw bad('الصيانة دي اتقفلت');
    const km = b.odometer ? num(b.odometer, { min: v.odometer, max: 1e7, int: true, name: 'العداد' }) : v.odometer, next = b.next ? num(b.next, { min: 1, max: 1e6, int: true, name: 'موعد الصيانة' }) : 0;
    tx(() => { q("UPDATE repairs SET status = 'done', cost = ?, odometer = ?, done_at = ? WHERE id = ?").run(money(b.cost, { name: 'التكلفة' }), km, now(), r.id); q('UPDATE vehicles SET odometer = ?, service_km = CASE WHEN ? > 0 THEN ? ELSE service_km END WHERE id = ?').run(km, next, km + next, v.id); }); res.json({ ok: true });
  });
  app.post('/api/users/:id/license', auth(...STAFF), (req, res) => { const u = person(req, req.params.id, 'driver'); q('UPDATE users SET license_exp = ? WHERE id = ?').run(day(req.body?.license_exp), u.id); res.json({ ok: true }); });

  // ---------- المخلّص: الحاوية من الوصول لحد رجوع الفارغ ----------
  const clear = (s) => one('SELECT * FROM clearance WHERE shipment_id = ?', s.id) || { step: 'arrived', docs: '', duties: 0, day_fee: 0 };
  app.get('/api/customs', auth(...STAFF), (req, res) => {
    const t = today(req.co), need0 = DOCS[req.co.country];
    res.json({ docs: need0, steps: STEPS, rows: all(`${SHIP} WHERE s.company_id = ? AND s.service = 'container' AND s.stage <> 'cancelled' ORDER BY s.free_until IS NULL, s.free_until, s.id DESC LIMIT 200`, req.co.id).map((s) => {
      const c = clear(s), left = s.free_until ? Math.round((Date.parse(s.free_until) - Date.parse(t)) / 864e5) : null;
      return { id: s.id, code: s.code, client: s.client, client_phone: one('SELECT phone FROM clients WHERE id = ?', s.client_id).phone, container_no: s.container_no, acid_no: s.acid_no, from_city: s.from_city, to_city: s.to_city, stage: s.stage, content: s.content, free_until: s.free_until, left, step: c.step, docs: c.docs.split(',').filter(Boolean), duties: c.duties, day_fee: c.day_fee, late: left !== null && left < 0 && c.step !== 'empty' ? -left * c.day_fee : 0 };
    }).filter((r) => r.step !== 'empty' || req.query.all) });
  });
  app.post('/api/customs/:id', auth(...STAFF), (req, res) => {
    const s = own(req, 'shipments', req.params.id), b = req.body || {}; if (s.service !== 'container') throw bad('الشحنة دي مش حاوية');
    const c = { ...clear(s) }, req0 = DOCS[req.co.country]; if (b.docs) c.docs = req0.filter((k) => b.docs.includes(k)).join(','); if (b.duties !== undefined) c.duties = money(b.duties, { name: 'الرسوم' }); if (b.day_fee !== undefined) c.day_fee = money(b.day_fee, { name: 'غرامة اليوم' });
    if (b.step) {
      if (!STEPS.includes(b.step)) throw bad('اختر الخطوة'); const n = STEPS.indexOf(b.step), miss = req0.filter((k) => !c.docs.split(',').includes(k)).length;
      if (n >= 2 && miss) throw bad(`ناقص ${miss} مستند قبل الخطوة دي`); if (n >= 1 && req.co.country === 'EG' && !s.acid_no) throw bad('رقم ACID ناقص'); if (n >= 4 && !c.duties) throw bad('اكتب الرسوم المدفوعة الأول'); if (n === 5 && !['delivered'].includes(s.stage)) throw bad('الحاوية لسه ما وصلتش العميل');
      if (c.step !== b.step) event(s, 'customs', b.step, req.user.id); c.step = b.step;
    }
    q('INSERT INTO clearance (shipment_id, company_id, step, docs, duties, day_fee, at) VALUES (?,?,?,?,?,?,?) ON CONFLICT (shipment_id) DO UPDATE SET step = excluded.step, docs = excluded.docs, duties = excluded.duties, day_fee = excluded.day_fee, at = excluded.at').run(s.id, req.co.id, c.step, c.docs, c.duties, c.day_fee, now()); res.json({ ok: true });
  });

  // ---------- التاجر: قراره في الشحنات اللي ما اتسلمتش، وأداء متجره ----------
  app.get('/api/decide', auth('client'), (req, res) => res.json(all(`${SHIP} WHERE s.client_id = ? AND s.flag IS NOT NULL AND s.decision IS NULL AND s.stage IN ('courier','warehouse') ORDER BY s.id`, req.user.client_id).map((s) => ({ ...view(req, s), last: one('SELECT reason, at FROM attempts WHERE shipment_id = ? ORDER BY id DESC LIMIT 1', s.id) || null }))));
  app.post('/api/shipments/:id/decide', auth('client', ...STAFF), (req, res) => {
    const s = own(req, 'shipments', req.params.id), b = req.body || {}, t = today(req.co); if (req.user.role === 'client' && s.client_id !== req.user.client_id) throw new HttpError(404, 'الشحنة: غير موجود');
    if (!s.flag || !['courier', 'warehouse'].includes(s.stage)) throw bad('الشحنة مش محتاجة قرار');
    if (b.do === 'return') { q("UPDATE shipments SET flag = 'toreturn', decision = 'return' WHERE id = ?").run(s.id); event(s, 'decided', 'return', req.user.id); return res.json({ ok: true }); }
    if (b.do !== 'retry') throw bad('اختر قرارك');
    const d = day(b.promised) || C.workday(req.co, t), ph = b.to_phone ? phone(b.to_phone) : s.to_phone; if (d < t || d > addDays(t, 14)) throw bad('اختر يوم من النهارده وحتى أسبوعين'); if (req.user.role === 'client') C.notOff(req.co, d); if (ph.length < 8) throw bad('رقم جوال المستلم غير صحيح');
    // محاولة أخيرة زيادة بقرار التاجر
    q("UPDATE shipments SET decision = 'retry', attempts = MIN(attempts, ?), flag = CASE WHEN stage = 'courier' AND ? > ? THEN 'failed' ELSE NULL END, promised = ?, to_phone = ?, landmark = ? WHERE id = ?").run(req.co.max_attempts - 1, d, t, d, ph, text(b.landmark, 160) || s.landmark, s.id); event(s, 'decided', 'retry', req.user.id); res.json({ ok: true });
  });
  app.get('/api/insight', auth('client'), (req, res) => {
    const c = req.user.client_id, from = new Date(Date.now() - 30 * 864e5).toISOString();
    res.json({ total: one("SELECT COALESCE(SUM(stage = 'delivered'),0) ok, COALESCE(SUM(stage = 'returned'),0) back FROM shipments WHERE client_id = ? AND closed_at >= ?", c, from), cities: all("SELECT to_city name, SUM(stage = 'delivered') ok, SUM(stage = 'returned') back FROM shipments WHERE client_id = ? AND closed_at >= ? AND stage IN ('delivered','returned') GROUP BY to_city ORDER BY ok DESC LIMIT 6", c, from),
      reasons: all('SELECT a.reason, COUNT(*) n FROM attempts a JOIN shipments s ON s.id = a.shipment_id WHERE s.client_id = ? AND a.at >= ? GROUP BY a.reason ORDER BY n DESC', c, from) });
  });
};
Object.assign(module.exports, { KINDS, JOBS, jobAllowed, CHECKS });
