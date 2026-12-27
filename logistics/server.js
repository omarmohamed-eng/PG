const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const QRCode = require('qrcode');
const { open } = require('./db');
const U = require('./lib/util');
const W = require('./work');
const C = require('./lib/countries');
const { gps: makeGps, parse: parseGps } = require('./lib/gps');
const { HttpError, bad, text, need, phone, money, num, day, coords, distance, now, addDays, crypto } = U;

const SESSION_DAYS = 30;
const STAFF = ['admin', 'ops'];
const REASONS = ['noanswer', 'refused', 'postponed', 'address', 'nomoney', 'closed'];

function createApp(db = open(), opts = {}) {
  const demo = opts.demo ?? process.env.DEMO === '1';
  // خرائط الشوارع: OpenStreetMap افتراضياً، وتتغير لمزود مدفوع من غير تعديل الكود
  const tiles = process.env.MAP_TILES || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const tileHost = new URL(tiles.replace('{s}', 'a')).origin.replace('//a.', '//*.');
  const mapCfg = { url: tiles, attr: process.env.MAP_ATTR || '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' };
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Security-Policy': `default-src 'self'; img-src 'self' data: blob: ${tileHost}; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'` });
    if (req.path.startsWith('/api')) res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  const cache = new Map();
  const q = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
  const tx = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const id = (r) => Number(r.lastInsertRowid);
  const today = (c) => new Intl.DateTimeFormat('en-CA', { timeZone: C.COUNTRIES[c.country].tz }).format(new Date());
  const localDay = (c, iso) => iso && new Intl.DateTimeFormat('en-CA', { timeZone: C.COUNTRIES[c.country].tz }).format(new Date(iso));

  // ---------- الجلسات والصلاحيات ----------
  const cookie = (req) => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
  function startSession(res, userId) {
    const token = crypto.randomBytes(32).toString('hex');
    q('DELETE FROM sessions WHERE expires_at < ?').run(now());
    q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').run(U.sha(token), userId, new Date(Date.now() + SESSION_DAYS * 864e5).toISOString());
    res.setHeader('Set-Cookie', `sid=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  }
  const G = makeGps(q);
  // المفتاح في الرابط يخص شاحنة واحدة، أو الشركة كلها مع رقم الجهاز (IMEI) لأجهزة التتبع
  app.all('/api/gps/:key', (req, res) => {
    const key = String(req.params.key), p = parseGps(req.query, req.body);
    let v = q('SELECT id, company_id FROM vehicles WHERE gps_key = ? AND active = 1').get(key);
    if (!v) {
      const c = q('SELECT id FROM companies WHERE gps_key = ?').get(key);
      v = c && p.id && q('SELECT id, company_id FROM vehicles WHERE company_id = ? AND gps_id = ? AND active = 1').get(c.id, String(p.id));
    }
    if (!v) { throttle(`gps:${req.ip}`, 200); throw new HttpError(404, 'جهاز غير معروف'); }
    if (!G.record(v.company_id, { vehicle: v }, p, 'device')) throw bad('موقع غير صحيح');
    res.json({ ok: true });
  });
  app.use('/api', (req, _res, next) => {
    // أي تعديل لازم يكون JSON من نفس الموقع، لمنع الطلبات من مواقع أخرى
    if (req.method !== 'GET' && !req.is('application/json')) return next(bad('طلب غير صحيح'));
    const token = cookie(req);
    if (token) {
      const u = q('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1').get(U.sha(token), now());
      if (u) { req.user = u; req.co = q('SELECT * FROM companies WHERE id = ?').get(u.company_id); }
    }
    next();
  });
  const auth = (...roles) => (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'سجّل الدخول أولاً'));
    if ((roles.length && !roles.includes(req.user.role)) || !W.jobAllowed(req.user, req.method, req.path.replace(/^\/api/, ''))) return next(new HttpError(403, 'ليس لديك صلاحية'));
    next();
  };
  const attemptsMap = new Map();
  function throttle(key, max = 10) {
    const t = Date.now(), a = attemptsMap.get(key);
    if (attemptsMap.size > 5000) attemptsMap.clear();
    if (a && t - a.first < 15 * 60e3) { if (a.count >= max) throw new HttpError(429, 'محاولات كثيرة، حاول بعد ربع ساعة'); a.count++; }
    else attemptsMap.set(key, { first: t, count: 1 });
  }

  // ---------- قراءة سجل داخل نفس الشركة فقط ----------
  const TABLES = { clients: 'العميل', warehouses: 'المستودع', vehicles: 'الشاحنة', users: 'المستخدم', trips: 'الرحلة', items: 'الصنف', orders: 'الطلب', shipments: 'الشحنة', invoices: 'الفاتورة', settlements: 'التسوية', tickets: 'الشكوى', stock: 'الرصيد' };
  function own(req, table, rowId) {
    const r = Number.isInteger(Number(rowId)) && q(`SELECT * FROM ${table} WHERE id = ? AND company_id = ?`).get(Number(rowId), req.co.id);
    if (!r) throw new HttpError(404, `${TABLES[table]}: غير موجود`);
    return r;
  }
  const person = (req, uid, role) => { const u = own(req, 'users', uid); if (u.role !== role || !u.active) throw bad(role === 'driver' ? 'اختر سائق' : 'اختر مندوب'); return u; };
  function shipFor(req, sid) {
    const s = own(req, 'shipments', sid), u = req.user;
    if (u.role === 'client' && s.client_id !== u.client_id) throw new HttpError(404, 'الشحنة: غير موجود');
    if (u.role === 'courier' && s.courier_id !== u.id) throw new HttpError(404, 'الشحنة: غير موجود');
    if (u.role === 'driver' && !(s.trip_id && q('SELECT 1 FROM trips WHERE id = ? AND driver_id = ?').get(s.trip_id, u.id))) throw new HttpError(404, 'الشحنة: غير موجود');
    return s;
  }
  const event = (s, kind, note, userId) => q('INSERT INTO events (company_id, shipment_id, kind, note, user_id, at) VALUES (?,?,?,?,?,?)').run(s.company_id, s.id, kind, note || null, userId || null, now());
  const cashInHand = (courierId) => q("SELECT COALESCE(SUM(collected),0) v FROM shipments WHERE courier_id = ? AND paid_by = 'cash' AND handover_id IS NULL AND stage = 'delivered'").get(courierId).v;

  // ---------- التسعير ----------
  function priceFor(co, clientId, service, city, weight) {
    const r = q(`SELECT * FROM rates WHERE company_id = ? AND service = ? AND (client_id = ? OR client_id IS NULL) AND (city = ? OR city IS NULL)
                 ORDER BY (client_id IS NOT NULL) DESC, (city IS NOT NULL) DESC, id DESC LIMIT 1`).get(co.id, service, clientId, city);
    if (!r) return null;
    const extra = Math.max(0, Math.ceil(weight - r.included_kg));
    return { price: r.base + extra * r.per_kg, base: r.base, extra_kg: extra, cod_fee: r.cod_fee, return_fee: r.return_fee };
  }

  // ---------- عرض الشحنة ----------
  const SHIP = `SELECT s.*, c.name client, u.name courier, w.name warehouse, t.code trip, t.status trip_status, t.eta
    FROM shipments s JOIN clients c ON c.id = s.client_id LEFT JOIN users u ON u.id = s.courier_id
    LEFT JOIN warehouses w ON w.id = s.warehouse_id LEFT JOIN trips t ON t.id = s.trip_id`;
  const view = (req, s) => {
    const v = { ...s, missing: ['delivered', 'returned', 'cancelled'].includes(s.stage) ? [] : C.missing(req.co.country, s) };
    // رمز التسليم لا يراه المندوب، وإلا يفقد معناه
    if (!STAFF.includes(req.user.role) && req.user.role !== 'client') delete v.otp;
    if (['courier', 'driver', 'warehouse'].includes(req.user.role)) for (const k of ['price', 'cod_fee', 'return_fee']) delete v[k];
    return v;
  };

  function createShipment(req, b, { stage = 'source', warehouseId = null } = {}) {
    const co = req.co, c = co.country;
    const client = own(req, 'clients', req.user.role === 'client' ? req.user.client_id : b.client_id);
    const service = ['parcel', 'freight', 'container'].includes(b.service) ? b.service : 'parcel';
    const weight = num(b.weight || 1, { min: 0.01, max: 60000, name: 'الوزن' });
    const to_city = C.checkCity(c, b.to_city, 'مدينة الاستلام'), from_city = C.checkCity(c, b.from_city, 'مدينة الإرسال');
    const p = priceFor(co, client.id, service, to_city, weight);
    if (!p) throw bad('أضف سعر لهذه الخدمة في الإعدادات أولاً');
    const custom = STAFF.includes(req.user.role) && b.price !== undefined && b.price !== '';
    const cod = money(b.cod, { name: 'مبلغ التحصيل' });
    const ph = phone(b.to_phone);
    if (ph.length < 8) throw bad('رقم جوال المستلم غير صحيح');
    const loc = coords(b);
    const to_name = need(b.to_name, 'اكتب اسم المستلم', 80);
    const nat = c === 'SA' ? C.natAddress(b.nat_address) : null, acid = c === 'EG' ? C.acid(b.acid_no) : null;
    q('UPDATE companies SET seq = seq + 1 WHERE id = ?').run(co.id);
    const code = `SH-${q('SELECT seq FROM companies WHERE id = ?').get(co.id).seq}`;
    const sid = id(q(`INSERT INTO shipments (company_id, code, client_id, service, stage, from_city, to_city, to_name, to_phone, to_phone2, to_area, to_street, landmark, nat_address,
      lat, lng, pieces, weight, content, acid_no, container_no, free_until, cod, price, cod_fee, return_fee, promised, otp, track, warehouse_id, notes, tax_free, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      co.id, code, client.id, service, stage, from_city, to_city, to_name, ph, phone(b.to_phone2) || null, text(b.to_area, 80), text(b.to_street, 160), text(b.landmark, 160), nat,
      loc.lat, loc.lng, num(b.pieces || 1, { min: 1, max: 100000, name: 'عدد القطع', int: true }), weight, text(b.content, 160), acid, text(b.container_no, 20) || null, day(b.free_until),
      cod, custom ? money(b.price, { name: 'السعر' }) : p.price, cod ? p.cod_fee : 0, p.return_fee, day(b.promised), String(crypto.randomInt(1000, 10000)), crypto.randomBytes(9).toString('base64url'), warehouseId, text(b.notes, 300), STAFF.includes(req.user.role) && service !== 'parcel' && b.tax_free ? 1 : 0, now()));
    const s = own(req, 'shipments', sid);
    event(s, 'created', null, req.user.id);
    return s;
  }

  // ---------- الدخول ----------
  app.get('/api/public', (_req, res) => res.json({ demo, map: mapCfg, apk: fs.existsSync(path.join(__dirname, 'public', 'download', 'darbak.apk')) }));
  app.post('/api/register', (req, res) => {
    throttle('reg:' + req.ip);
    const b = req.body || {}, c = C.COUNTRIES[b.country];
    if (!c) throw bad('اختر البلد');
    const company = need(b.company, 'اكتب اسم الشركة', 80), name = need(b.name, 'اكتب اسمك', 80), ph = phone(b.phone);
    if (!U.isMobile(ph)) throw bad('اكتب رقم جوال مصري أو سعودي صحيح');
    if (String(b.password || '').length < 8) throw bad('كلمة السر 8 أحرف على الأقل');
    if (q('SELECT 1 FROM users WHERE phone = ?').get(ph)) throw bad('رقم الجوال مسجل من قبل');
    const kinds = W.KINDS.filter((k) => !Array.isArray(b.kinds) || !b.kinds.length || b.kinds.includes(k));
    if (!kinds.length) throw bad('اختر نوع شغل واحد على الأقل');
    const uid = tx(() => {
      const cid = id(q('INSERT INTO companies (name, country, phone, vat_rate, cod_limit, off_days, kinds, created_at) VALUES (?,?,?,?,?,?,?,?)').run(company, b.country, ph, c.vat, c.codLimit, c.off, kinds.join(','), now()));
      const city = Object.keys(c.cities)[0], [lat, lng] = c.cities[city];
      q('INSERT INTO warehouses (company_id, name, city, lat, lng) VALUES (?,?,?,?,?)').run(cid, `مستودع ${city}`, city, lat, lng);
      // بداية جاهزة: أسعار مبدئية وعميل عام، عشان أول شحنة تتسجل على طول
      for (const [service, base, kg, per, cod, ret] of c.starter) q('INSERT INTO rates (company_id, service, base, included_kg, per_kg, cod_fee, return_fee) VALUES (?,?,?,?,?,?,?)').run(cid, service, base * 100, kg, per * 100, cod * 100, ret * 100);
      q('INSERT INTO clients (company_id, name, city, created_at) VALUES (?,?,?,?)').run(cid, 'عملاء مباشرين', city, now());
      return id(q("INSERT INTO users (company_id, role, name, phone, password_hash, created_at) VALUES (?,'admin',?,?,?,?)").run(cid, name, ph, U.hashPassword(b.password), now()));
    });
    startSession(res, uid);
    res.json({ ok: true });
  });
  app.post('/api/login', (req, res) => {
    const ph = phone(req.body?.phone);
    throttle(`login:${ph}:${req.ip}`); throttle(`login:${req.ip}`, 60);
    const u = q('SELECT * FROM users WHERE phone = ? AND active = 1').get(ph);
    if (!u || !U.checkPassword(String(req.body?.password || ''), u.password_hash)) throw new HttpError(401, 'رقم الجوال أو كلمة السر غير صحيحة');
    startSession(res, u.id);
    res.json({ ok: true });
  });
  app.post('/api/demo-login', (req, res) => {
    if (!demo) throw new HttpError(404, 'غير موجود');
    const u = q('SELECT u.* FROM users u JOIN companies c ON c.id = u.company_id WHERE c.demo = 1 AND c.country = ? AND u.role = ? AND u.job IS ? AND u.active = 1 ORDER BY u.id LIMIT 1').get(String(req.body?.country), String(req.body?.role), req.body?.job ? String(req.body.job) : null);
    if (!u) throw new HttpError(404, 'الحساب التجريبي غير موجود');
    startSession(res, u.id);
    res.json({ ok: true });
  });
  app.post('/api/logout', (req, res) => {
    if (cookie(req)) q('DELETE FROM sessions WHERE token_hash = ?').run(U.sha(cookie(req)));
    res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; Max-Age=0');
    res.json({ ok: true });
  });
  app.get('/api/me', auth(), (req, res) => {
    const { id: uid, name, role, job, phone: ph, client_id, warehouse_id } = req.user, c = C.COUNTRIES[req.co.country];
    res.json({
      user: { id: uid, name, role, job, phone: ph, client_id, warehouse_id },
      company: { name: req.co.name, country: req.co.country, demo: req.co.demo, kinds: req.co.kinds.split(','), phone: req.co.phone, require_otp: req.co.require_otp, vat_rate: req.co.vat_rate, off: req.co.off_days },
      way: c.way, free: c.free, currency: c.currency, dial: c.dial, payments: c.payments, cities: c.cities, today: today(req.co), open: C.workday(req.co, today(req.co)), next: C.workday(req.co, addDays(today(req.co), 1)), reasons: REASONS,
    });
  });
  app.post('/api/me/password', auth(), (req, res) => {
    if (req.co.demo) throw bad('غير متاح في النسخة التجريبية');
    throttle(`pw:${req.user.id}`);
    if (!U.checkPassword(String(req.body?.old || ''), req.user.password_hash)) throw bad('كلمة السر الحالية غير صحيحة');
    if (String(req.body?.password || '').length < 8) throw bad('كلمة السر 8 أحرف على الأقل');
    q('UPDATE users SET password_hash = ? WHERE id = ?').run(U.hashPassword(req.body.password), req.user.id);
    q('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(req.user.id, U.sha(cookie(req)));
    res.json({ ok: true });
  });
  // موبايل السائق يحدّث مكان الشاحنة التي يقود بها الآن
  app.post('/api/me/location', auth('courier', 'driver'), (req, res) => {
    const b = req.body || {}, list = (Array.isArray(b.points) ? b.points : [b]).slice(-300);
    const v = req.user.role === 'driver' ? q("SELECT v.id FROM trips t JOIN vehicles v ON v.id = t.vehicle_id WHERE t.driver_id = ? AND t.status = 'road' ORDER BY t.id DESC LIMIT 1").get(req.user.id) : null;
    let ok = 0;
    tx(() => { for (const x of list) {
      const n = (k) => (Number.isFinite(x?.[k]) ? x[k] : null), p = { lat: n('lat'), lng: n('lng'), speed: n('speed') === null ? null : n('speed') * 3.6, heading: n('heading'), accuracy: n('accuracy'), battery: n('battery') === null ? null : Math.max(0, Math.min(100, Math.round(n('battery')))), at: new Date(n('at') || Date.now()) };
      if (Number.isNaN(p.at.getTime())) continue;
      if (G.record(req.co.id, { user: req.user }, p, 'phone')) ok++;
      if (v) G.record(req.co.id, { vehicle: v }, p, 'phone');
    } });
    // التطبيق يوقف الإرسال لوحده لما مفيش شغل، حفاظاً على خصوصية السائق وبطاريته
    const work = req.user.role === 'driver' ? !!v : !!q("SELECT 1 FROM shipments WHERE courier_id = ? AND stage = 'courier' LIMIT 1").get(req.user.id);
    res.json({ ok, vehicle: !!v, work });
  });

  // ---------- الخريطة المباشرة ----------
  const cityXY = (co, c) => C.COUNTRIES[co.country].cities[c];
  const destOf = (co, t) => { const w = t.warehouse_id && q('SELECT lat, lng FROM warehouses WHERE id = ?').get(t.warehouse_id); return w?.lat != null ? [w.lat, w.lng] : cityXY(co, t.to_city); };
  app.get('/api/live', auth('admin', 'ops', 'warehouse'), (req, res) => {
    const co = req.co;
    const trucks = q('SELECT * FROM vehicles WHERE company_id = ? AND active = 1 ORDER BY id').all(co.id).map((v) => {
      const t = q("SELECT t.id, t.code, t.from_city, t.to_city, t.eta, t.warehouse_id, u.name driver, u.phone FROM trips t JOIN users u ON u.id = t.driver_id WHERE t.vehicle_id = ? AND t.status = 'road'").get(v.id);
      return { id: v.id, plate: v.plate, type: v.type, ...G.pub(v), trip: t || null, left: t ? G.remaining(v, destOf(co, t)) : null };
    });
    const people = q("SELECT * FROM users WHERE company_id = ? AND role = 'courier' AND active = 1 ORDER BY id").all(co.id).map((u) => ({ id: u.id, name: u.name, phone: u.phone, ...G.pub(u),
      open: q("SELECT COUNT(*) n FROM shipments WHERE courier_id = ? AND stage = 'courier'").get(u.id).n }));
    res.json({ trucks, couriers: people, warehouses: q('SELECT id, name, city, lat, lng FROM warehouses WHERE company_id = ?').all(co.id) });
  });
  app.get('/api/trips/:id/path', auth('admin', 'ops', 'driver'), (req, res) => {
    const t = tripFor(req, req.params.id), v = q('SELECT * FROM vehicles WHERE id = ?').get(t.vehicle_id);
    res.json({ ...G.path('trip_id = ?', t.id), from: cityXY(req.co, t.from_city), to: destOf(req.co, t), live: t.status === 'road' ? { ...G.pub(v), left: G.remaining(v, destOf(req.co, t)) } : null });
  });
  app.get('/api/couriers/:id/path', auth('admin', 'ops'), (req, res) => {
    const u = person(req, req.params.id, 'courier');
    res.json({ ...G.path('user_id = ? AND at >= ?', u.id, dayStart(req.co, today(req.co))), live: G.pub(u),
      stops: q("SELECT id, code, to_name, lat, lng, stop_no, stage, flag FROM shipments WHERE courier_id = ? AND lat IS NOT NULL AND (stage = 'courier' OR (stage = 'delivered' AND closed_at >= ?)) ORDER BY stop_no").all(u.id, dayStart(req.co, today(req.co))) });
  });
  // مكان الشحنة الآن: من الشاحنة أو من المندوب
  function liveOf(co, s) {
    if (s.stage === 'road' && s.trip_id) {
      const t = q('SELECT * FROM trips WHERE id = ?').get(s.trip_id), v = q('SELECT * FROM vehicles WHERE id = ?').get(t.vehicle_id);
      return v.lat === null ? null : { kind: 'truck', ...G.pub(v), dest: destOf(co, t), left: G.remaining(v, destOf(co, t)) };
    }
    if (s.stage === 'courier' && !s.flag) { const u = q('SELECT * FROM users WHERE id = ?').get(s.courier_id); return u.lat === null ? null : { kind: 'courier', ...G.pub(u), dest: s.lat != null ? [s.lat, s.lng] : null }; }
    return null;
  }

  // ---------- الرئيسية ----------
  function alerts(req) {
    const co = req.co, t = today(co), soon = addDays(t, 30), out = [];
    const push = (level, kind, title, detail, link) => out.push({ level, kind, title, detail, link });
    for (const a of q(`SELECT a.*, s.code, u.name courier FROM attempts a JOIN shipments s ON s.id = a.shipment_id JOIN users u ON u.id = a.courier_id
      WHERE a.company_id = ? AND (a.suspicious = 1 OR a.disputed = 1) AND s.stage = 'courier' ORDER BY a.id DESC LIMIT 5`).all(co.id))
      push('high', 'fake', 'محاولة تسليم مشكوك فيها', `${a.code} · ${a.courier}`, `#/shipments/${a.shipment_id}`);
    for (const r of q("SELECT t.*, u.name driver FROM trips t JOIN users u ON u.id = t.driver_id WHERE t.company_id = ? AND t.status = 'road' AND t.eta < ? ORDER BY t.eta LIMIT 5").all(co.id, now()))
      push('high', 'late', 'شاحنة متأخرة عن موعدها', `${r.from_city} ← ${r.to_city} · ${r.driver}`, `#/trips/${r.id}`);
    for (const r of q("SELECT t.id trip, t.from_city, t.to_city, t.departed_at, t.warehouse_id, t.eta teta, v.* FROM trips t JOIN vehicles v ON v.id = t.vehicle_id WHERE t.company_id = ? AND t.status = 'road'").all(co.id)) {
      const st = G.state(r), still = G.stillMin(r), left = G.remaining(r, destOf(co, r)), name = `${r.plate} · ${r.from_city} ← ${r.to_city}`;
      if (st === 'none' || (st === 'offline' && Date.now() - Date.parse(r.loc_at) > 30 * 6e4)) push('mid', 'gps', st === 'none' ? 'شاحنة على الطريق من غير GPS' : 'إشارة GPS مقطوعة', name, `#/trips/${r.trip}`);
      else if (left && left.km <= 3) push('low', 'gps', 'شاحنة قربت توصل', name, `#/trips/${r.trip}`);
      else if (still >= 45) push('high', 'gps', 'شاحنة واقفة من فترة', `${name} · ${still} دقيقة`, `#/trips/${r.trip}`);
      else if (left && Date.parse(left.eta) > Date.parse(r.teta) + 45 * 6e4 && r.teta > now()) push('mid', 'late', 'شاحنة هتتأخر حسب مكانها', name, `#/trips/${r.trip}`);
    }
    for (const r of q("SELECT t.id, t.code, COUNT(*) n FROM pallets p JOIN trips t ON t.id = p.trip_id WHERE p.company_id = ? AND p.status = 'road' AND t.status = 'done' GROUP BY t.id LIMIT 5").all(co.id))
      push('high', 'pallet', 'بلتات لم تُستلم بعد وصول الرحلة', `${r.code} · ${r.n} بلتة`, `#/trips/${r.id}`);
    for (const u of q("SELECT id, name FROM users WHERE company_id = ? AND role = 'courier' AND active = 1").all(co.id)) {
      const cash = cashInHand(u.id);
      if (cash >= co.cod_limit) push('high', 'cash', 'عهدة وصلت الحد الأقصى', u.name, '#/cash');
    }
    for (const s of q("SELECT * FROM shipments WHERE company_id = ? AND stage IN ('source','warehouse') AND service IN ('parcel','container') ORDER BY id DESC LIMIT 400").all(co.id)) {
      const m = C.missing(co.country, s).find((x) => x.blocks);
      if (m && out.filter((x) => x.kind === 'docs').length < 5) push('mid', 'docs', m.text, `${s.code} · ${s.to_name}`, `#/shipments/${s.id}`);
    }
    for (const s of q("SELECT id, code, container_no, free_until FROM shipments WHERE company_id = ? AND service = 'container' AND stage = 'source' AND free_until <= ? ORDER BY free_until LIMIT 5").all(co.id, addDays(t, 3)))
      push('mid', 'free', 'أيام السماح للحاوية قربت تنتهي', `${s.code} · ${s.free_until}`, `#/shipments/${s.id}`);
    for (const v of q('SELECT * FROM vehicles WHERE company_id = ? AND active = 1').all(co.id)) {
      for (const [k, n] of [['license_exp', 'رخصة الشاحنة'], ['insurance_exp', 'تأمين الشاحنة'], ['inspection_exp', 'فحص الشاحنة'], ['card_exp', 'بطاقة التشغيل']])
        if (v[k] && v[k] <= soon) push(v[k] < t ? 'high' : 'low', 'vehicle', v[k] < t ? 'مستند شاحنة منتهي' : 'مستند شاحنة قرب ينتهي', `${n} ${v.plate} · ${v[k]}`, '#/fleet');
      if (v.service_km && v.odometer >= v.service_km - 500) push('low', 'service', 'موعد صيانة شاحنة', v.plate, '#/fleet');
    }
    if (co.lic_exp && co.lic_exp <= soon) push(co.lic_exp < t ? 'high' : 'mid', 'vehicle', co.lic_exp < t ? 'ترخيص شركة النقل منتهي' : 'ترخيص شركة النقل قرب ينتهي', co.lic_exp, '#/settings');
    for (const k of q("SELECT t.*, s.code FROM tickets t LEFT JOIN shipments s ON s.id = t.shipment_id WHERE t.company_id = ? AND t.status = 'open' AND t.due <= ? ORDER BY t.due LIMIT 5").all(co.id, addDays(t, 2)))
      push(k.due < t ? 'high' : 'mid', 'ticket', 'شكوى لازم ترد عليها', `${k.code || ''} · ${k.due}`, '#/tickets');
    const order = { high: 0, mid: 1, low: 2 };
    return out.sort((a, b) => order[a.level] - order[b.level]);
  }
  const stageCounts = (co, extra = '', ...args) => {
    const r = Object.fromEntries(q(`SELECT stage, COUNT(*) n FROM shipments WHERE company_id = ? ${extra} GROUP BY stage`).all(co.id, ...args).map((x) => [x.stage, x.n]));
    return ['source', 'road', 'warehouse', 'courier'].reduce((o, k) => ({ ...o, [k]: r[k] || 0 }), {});
  };
  // بداية اليوم المحلي بتوقيت UTC لمقارنة الأوقات المخزنة
  function dayStart(co, d) {
    const tz = C.COUNTRIES[co.country].tz, base = Date.parse(`${d}T00:00:00Z`);
    const shown = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(base)).map((p) => [p.type, p.value]));
    return new Date(base - (Date.parse(`${shown.year}-${shown.month}-${shown.day}T${shown.hour}:${shown.minute}:00Z`) - base)).toISOString();
  }
  app.get('/api/dashboard', auth(...STAFF), (req, res) => {
    const co = req.co, t = today(co), t0 = dayStart(co, t);
    const delivered = q("SELECT COUNT(*) n, COALESCE(SUM(collected),0) cash FROM shipments WHERE company_id = ? AND stage = 'delivered' AND closed_at >= ?").get(co.id, t0);
    const failed = q('SELECT COUNT(*) n FROM attempts WHERE company_id = ? AND at >= ?').get(co.id, t0).n;
    const trips = q(`SELECT t.id, t.code, t.from_city, t.to_city, t.eta, t.departed_at, u.name driver, v.lat, v.lng, v.loc_at, (SELECT COUNT(*) FROM shipments s WHERE s.trip_id = t.id) loads
      FROM trips t JOIN users u ON u.id = t.driver_id JOIN vehicles v ON v.id = t.vehicle_id WHERE t.company_id = ? AND t.status = 'road' ORDER BY t.eta LIMIT 12`).all(co.id);
    const week = Array.from({ length: 7 }, (_, i) => addDays(t, i - 6)).map((d) => ({
      day: d, n: q("SELECT COUNT(*) n FROM shipments WHERE company_id = ? AND stage = 'delivered' AND closed_at >= ? AND closed_at < ?").get(co.id, dayStart(co, d), dayStart(co, addDays(d, 1))).n }));
    const openShips = q("SELECT * FROM shipments WHERE company_id = ? AND stage IN ('source','warehouse','courier','road')").all(co.id);
    const parcels = openShips.filter((s) => s.service === 'parcel'), boxes = openShips.filter((s) => s.service === 'container');
    const docs = co.country === 'SA'
      ? [{ name: 'العنوان الوطني', ok: parcels.filter((s) => s.nat_address).length, all: parcels.length },
        { name: 'وثيقة النقل', ok: q("SELECT COUNT(*) n FROM trips WHERE company_id = ? AND status = 'road' AND waybill_no IS NOT NULL").get(co.id).n, all: trips.length }]
      : [{ name: 'رقم ACID', ok: boxes.filter((s) => s.acid_no).length, all: boxes.length },
        { name: 'علامة مميزة للعنوان', ok: parcels.filter((s) => s.landmark).length, all: parcels.length }];
    res.json({
      stages: { ...stageCounts(co), delivered: delivered.n }, cash: delivered.cash, failed, trips, week, docs, alerts: alerts(req),
      latest: q(`${SHIP} WHERE s.company_id = ? AND s.stage NOT IN ('cancelled') ORDER BY s.id DESC LIMIT 6`).all(co.id).map((s) => view(req, s)),
      unconfirmed: parcels.filter((s) => !s.confirmed && ['source', 'warehouse'].includes(s.stage)).length,
    });
  });

  // ---------- الشحنات ----------
  app.get('/api/shipments', auth('admin', 'ops', 'warehouse', 'client'), (req, res) => {
    const w = ['s.company_id = ?'], a = [req.co.id], f = req.query;
    if (req.user.role === 'client') { w.push('s.client_id = ?'); a.push(req.user.client_id); }
    if (f.stage === 'problem') w.push("s.flag IS NOT NULL AND s.stage NOT IN ('delivered','returned','cancelled')");
    else if (f.stage) { w.push('s.stage = ?'); a.push(String(f.stage)); }
    if (f.service) { w.push('s.service = ?'); a.push(String(f.service)); }
    if (f.client && req.user.role !== 'client') { w.push('s.client_id = ?'); a.push(Number(f.client) || 0); }
    if (f.city) { w.push('s.to_city = ?'); a.push(String(f.city)); }
    if (f.q) { const t = `%${text(f.q, 60).replace(/[%_\\]/g, '\\$&')}%`; w.push("(s.code LIKE ? ESCAPE '\\' OR s.to_name LIKE ? ESCAPE '\\' OR s.to_phone LIKE ? ESCAPE '\\' OR s.container_no LIKE ? ESCAPE '\\')"); a.push(t, t, t, t); }
    const where = w.join(' AND '), page = Math.max(0, Math.floor(Number(f.page) || 0));
    res.json({ total: q(`SELECT COUNT(*) n FROM shipments s WHERE ${where}`).get(...a).n,
      rows: q(`${SHIP} WHERE ${where} ORDER BY s.id DESC LIMIT 50 OFFSET ?`).all(...a, page * 50).map((s) => view(req, s)) });
  });
  app.post('/api/quote', auth('admin', 'ops', 'client'), (req, res) => {
    const b = req.body || {}, cid = req.user.role === 'client' ? req.user.client_id : Number(b.client_id) || 0;
    const p = priceFor(req.co, cid, text(b.service), text(b.to_city), num(b.weight || 1, { min: 0.01, max: 60000, name: 'الوزن' }));
    if (!p) throw bad('أضف سعر لهذه الخدمة في الإعدادات أولاً');
    res.json({ ...p, vat: Math.round(p.price * req.co.vat_rate / 100) });
  });
  app.post('/api/shipments', auth('admin', 'ops', 'client'), (req, res) => {
    const s = tx(() => createShipment(req, req.body || {}));
    res.json({ id: s.id, code: s.code });
  });
  // رفع ملف: كل سطر يُحفظ وحده، والأخطاء ترجع برقم السطر
  app.post('/api/shipments/import', auth('admin', 'ops', 'client'), (req, res) => {
    const rows = req.body?.rows;
    if (!Array.isArray(rows) || !rows.length) throw bad('الملف فارغ');
    if (rows.length > 1000) throw bad('الحد الأقصى 1000 شحنة في الملف الواحد');
    const errors = []; let ok = 0;
    rows.forEach((r, i) => { try { tx(() => createShipment(req, { ...r, client_id: r.client_id || req.body.client_id, from_city: r.from_city || req.body.from_city })); ok++; } catch (e) { if (!(e instanceof HttpError)) throw e; errors.push({ row: i + 2, error: e.message }); } });
    res.json({ ok, errors });
  });
  app.get('/api/shipments/:id', auth(), (req, res) => {
    const s0 = shipFor(req, req.params.id);
    const s = q(`${SHIP} WHERE s.id = ?`).get(s0.id);
    res.json({ ...view(req, s), live: liveOf(req.co, s),
      pallets: q('SELECT code, no, total, status, bin FROM pallets WHERE shipment_id = ? AND status <> ? ORDER BY no').all(s.id, 'void'),
      pallet: s.pallet_id ? q('SELECT code FROM pallets WHERE id = ?').get(s.pallet_id).code : null, proof: !!q('SELECT 1 FROM proofs WHERE shipment_id = ?').get(s.id),
      events: q('SELECT e.kind, e.note, e.at, u.name user FROM events e LEFT JOIN users u ON u.id = e.user_id WHERE e.shipment_id = ? ORDER BY e.id').all(s.id),
      tries: q('SELECT a.id, a.reason, a.distance, a.suspicious, a.disputed, a.at, u.name courier FROM attempts a JOIN users u ON u.id = a.courier_id WHERE a.shipment_id = ? ORDER BY a.id').all(s.id) });
  });
  app.patch('/api/shipments/:id', auth('admin', 'ops', 'client'), (req, res) => {
    const s = shipFor(req, req.params.id), b = req.body || {};
    if (['delivered', 'returned', 'cancelled'].includes(s.stage)) throw bad('الشحنة مقفولة ولا يمكن تعديلها');
    if (req.user.role === 'client' && s.stage !== 'source') throw bad('الشحنة خرجت من عندك، اطلب التعديل من شركة الشحن');
    const v = { ...s };
    if (b.to_name !== undefined) v.to_name = need(b.to_name, 'اكتب اسم المستلم', 80);
    if (b.to_phone !== undefined) { v.to_phone = phone(b.to_phone); if (v.to_phone.length < 8) throw bad('رقم جوال المستلم غير صحيح'); }
    if (b.to_phone2 !== undefined) v.to_phone2 = phone(b.to_phone2) || null;
    for (const k of ['to_area', 'to_street', 'landmark', 'notes']) if (b[k] !== undefined) v[k] = text(b[k], 300);
    if (b.nat_address !== undefined && req.co.country === 'SA') v.nat_address = C.natAddress(b.nat_address);
    if (b.acid_no !== undefined && req.co.country === 'EG') v.acid_no = C.acid(b.acid_no);
    if (b.container_no !== undefined) v.container_no = text(b.container_no, 20) || null;
    if (b.free_until !== undefined) v.free_until = day(b.free_until);
    if (b.promised !== undefined) v.promised = day(b.promised);
    if (b.cod !== undefined) v.cod = money(b.cod, { name: 'مبلغ التحصيل' });
    if (v.cod !== s.cod) v.cod_fee = v.cod ? (priceFor(req.co, s.client_id, s.service, s.to_city, s.weight)?.cod_fee ?? s.cod_fee) : 0;
    if (b.tax_free !== undefined && STAFF.includes(req.user.role) && s.service !== 'parcel' && !s.invoice_id) q('UPDATE shipments SET tax_free = ? WHERE id = ?').run(b.tax_free ? 1 : 0, s.id);
    if (b.lat !== undefined) Object.assign(v, coords(b));
    tx(() => {
      q('UPDATE shipments SET to_name=?, to_phone=?, to_phone2=?, to_area=?, to_street=?, landmark=?, notes=?, nat_address=?, acid_no=?, container_no=?, free_until=?, promised=?, cod=?, cod_fee=?, lat=?, lng=? WHERE id=?')
        .run(v.to_name, v.to_phone, v.to_phone2, v.to_area, v.to_street, v.landmark, v.notes, v.nat_address, v.acid_no, v.container_no, v.free_until, v.promised, v.cod, v.cod_fee, v.lat, v.lng, s.id);
      event(s, 'edited', v.cod !== s.cod ? `${s.cod / 100} ← ${v.cod / 100}` : null, req.user.id);
    });
    res.json({ ok: true });
  });
  app.post('/api/shipments/:id/confirm', auth(...STAFF, 'client'), (req, res) => {
    const s = shipFor(req, req.params.id);
    q('UPDATE shipments SET confirmed = 1 WHERE id = ?').run(s.id); event(s, 'confirmed', null, req.user.id);
    res.json({ ok: true });
  });
  app.post('/api/shipments/:id/cancel', auth(...STAFF, 'client'), (req, res) => {
    const s = shipFor(req, req.params.id);
    if (!['source', 'warehouse'].includes(s.stage) || (req.user.role === 'client' && s.stage !== 'source')) throw bad('لا يمكن الإلغاء بعد خروج الشحنة');
    if (s.trip_id && q("SELECT 1 FROM trips WHERE id = ? AND status = 'planned'").get(s.trip_id)) q('UPDATE shipments SET trip_id = NULL WHERE id = ?').run(s.id);
    q("UPDATE shipments SET stage = 'cancelled', closed_at = ?, flag = NULL, pallet_id = NULL WHERE id = ?").run(now(), s.id); event(s, 'cancelled', text(req.body?.note), req.user.id); q("UPDATE pallets SET status = 'void', trip_id = NULL WHERE shipment_id = ?").run(s.id);
    res.json({ ok: true });
  });
  // رجوع الشحنة للتاجر
  app.post('/api/shipments/:id/return', auth(...STAFF), (req, res) => {
    const s = shipFor(req, req.params.id);
    if (s.stage !== 'warehouse') throw bad('استلم الشحنة في المستودع أولاً ثم سلّمها للتاجر');
    q("UPDATE shipments SET stage = 'returned', closed_at = ?, flag = NULL, courier_id = NULL, pallet_id = NULL WHERE id = ?").run(now(), s.id); event(s, 'returned', text(req.body?.note), req.user.id);
    res.json({ ok: true });
  });
  app.get('/api/shipments/:id/label', auth('admin', 'ops', 'warehouse', 'client'), async (req, res, next) => {
    try {
      const s = q(`${SHIP} WHERE s.id = ?`).get(shipFor(req, req.params.id).id);
      res.json({ ...view(req, s), company: req.co.name, qr: await QRCode.toString(s.code, { type: 'svg', margin: 0 }) });
    } catch (e) { next(e); }
  });

  // ---------- المستودع: استلام بالكود ----------
  const codeOf = (v) => U.digits(v).toUpperCase();
  const findShip = (req, code) => { const s = q('SELECT * FROM shipments WHERE company_id = ? AND code = ?').get(req.co.id, code); if (!s) throw new HttpError(404, 'لا توجد شحنة بهذا الكود'); return s; };
  function receive(req, s, w) {
    if (['delivered', 'returned', 'cancelled'].includes(s.stage)) throw bad('الشحنة مقفولة');
    const flag = s.attempts >= req.co.max_attempts ? 'toreturn' : s.flag;
    q("UPDATE shipments SET stage = 'warehouse', warehouse_id = ?, courier_id = NULL, stop_no = NULL, trip_id = NULL, flag = ? WHERE id = ?").run(w.id, flag, s.id);
    event(s, 'received', w.name, req.user.id);
    return flag;
  }
  app.post('/api/scan/receive', auth('admin', 'ops', 'warehouse'), (req, res) => {
    const code = codeOf(req.body?.code), w = own(req, 'warehouses', req.body?.warehouse_id || req.user.warehouse_id);
    if (code.startsWith('PLT-')) return res.json(tx(() => receivePallet(req, palletFor(req, code), w)));
    const s = findShip(req, code);
    if (s.stage === 'warehouse' && s.warehouse_id === w.id) throw bad('الشحنة مستلمة من قبل');
    const flag = tx(() => { if (s.pallet_id) q('UPDATE shipments SET pallet_id = NULL WHERE id = ?').run(s.id); return receive(req, s, w); });
    res.json({ id: s.id, code: s.code, to_name: s.to_name, to_city: s.to_city, from: s.stage, flag });
  });

  // ---------- البلتات ----------
  const DOCK = ['admin', 'ops', 'warehouse'];
  const pmove = (req, p, kind, note) => q('INSERT INTO pallet_moves (company_id, pallet_id, kind, note, user_id, at) VALUES (?,?,?,?,?,?)').run(req.co.id, p.id, kind, note || null, req.user.id, now());
  function palletFor(req, code) {
    const p = q("SELECT * FROM pallets WHERE company_id = ? AND code = ? AND status <> 'void'").get(req.co.id, codeOf(code));
    if (!p) throw new HttpError(404, 'لا توجد بلتة بهذا الكود');
    return p;
  }
  function newPallet(req, o) {
    q('UPDATE companies SET plt_seq = plt_seq + 1 WHERE id = ?').run(req.co.id);
    const code = `PLT-${q('SELECT plt_seq v FROM companies WHERE id = ?').get(req.co.id).v}`;
    const p = { id: id(q('INSERT INTO pallets (company_id, code, kind, shipment_id, no, total, status, warehouse_id, bin, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(req.co.id, code, o.kind, o.shipment_id || null, o.no || null, o.total || null, o.status, o.warehouse_id || null, o.bin || null, now())), code };
    pmove(req, p, 'created', o.bin); return p;
  }
  const parcelsOn = (p) => q('SELECT * FROM shipments WHERE pallet_id = ? ORDER BY id').all(p.id);
  function palletView(p) {
    const s = p.shipment_id ? q('SELECT s.id, s.code, s.to_name, s.to_city, s.content, c.name client FROM shipments s JOIN clients c ON c.id = s.client_id WHERE s.id = ?').get(p.shipment_id) : null;
    const stock = p.kind === 'stock' ? q('SELECT i.name, i.barcode, c.name client, s.qty, s.lot, s.expiry FROM stock s JOIN items i ON i.id = s.item_id JOIN clients c ON c.id = i.client_id WHERE s.company_id = ? AND s.pallet = ? AND s.qty > 0').all(p.company_id, p.code) : [];
    const parcels = p.kind === 'mixed' ? parcelsOn(p).map((x) => ({ id: x.id, code: x.code, to_name: x.to_name, to_city: x.to_city })) : [];
    return { ...p, shipment: s, stock, parcels, warehouse: p.warehouse_id ? q('SELECT name FROM warehouses WHERE id = ?').get(p.warehouse_id).name : null, trip: p.trip_id ? q('SELECT code FROM trips WHERE id = ?').get(p.trip_id).code : null };
  }
  app.get('/api/pallets', auth(...DOCK), (req, res) => {
    const f = req.query, w = ["p.company_id = ?", "p.status <> 'void'"], a = [req.co.id];
    if (f.status) { w.push('p.status = ?'); a.push(String(f.status)); } else w.push("p.status <> 'delivered'");
    if (f.kind) { w.push('p.kind = ?'); a.push(String(f.kind)); }
    if (f.q) { const t = `%${codeOf(text(f.q, 40)).replace(/[%_\\]/g, '\\$&')}%`; w.push("(p.code LIKE ? ESCAPE '\\' OR p.bin LIKE ? ESCAPE '\\' OR s.code LIKE ? ESCAPE '\\')"); a.push(t, t, t); }
    const page = Math.max(0, Math.floor(Number(f.page) || 0)), from = `FROM pallets p LEFT JOIN shipments s ON s.id = p.shipment_id WHERE ${w.join(' AND ')}`;
    res.json({ total: q(`SELECT COUNT(*) n ${from}`).get(...a).n, rows: q(`SELECT p.* ${from} ORDER BY p.id DESC LIMIT 60 OFFSET ?`).all(...a, page * 60).map(palletView) });
  });
  app.get('/api/pallets/:code', auth(...DOCK, 'driver'), (req, res) => {
    const p = palletFor(req, req.params.code);
    if (req.user.role === 'driver' && !(p.trip_id && q('SELECT 1 FROM trips WHERE id = ? AND driver_id = ?').get(p.trip_id, req.user.id))) throw new HttpError(404, 'لا توجد بلتة بهذا الكود');
    res.json({ ...palletView(p), moves: q('SELECT m.kind, m.note, m.at, u.name user FROM pallet_moves m LEFT JOIN users u ON u.id = m.user_id WHERE m.pallet_id = ? ORDER BY m.id DESC LIMIT 100').all(p.id) });
  });
  const howMany = (v, max = 200) => num(v, { min: 1, max, int: true, name: 'عدد البلتات' });
  // بلتات فاضية لتجميع الطرود
  app.post('/api/pallets', auth(...DOCK), (req, res) => {
    const w = own(req, 'warehouses', req.body?.warehouse_id || req.user.warehouse_id), n = howMany(req.body?.count || 1);
    res.json({ codes: tx(() => Array.from({ length: n }, () => newPallet(req, { kind: 'mixed', status: 'open', warehouse_id: w.id }).code)) });
  });
  // بلتات شحنة نقل: كل بلتة لها رقمها من الإجمالي
  app.post('/api/shipments/:id/pallets', auth(...DOCK), (req, res) => {
    const s = shipFor(req, req.params.id), n = howMany(req.body?.count);
    if (s.service === 'parcel') throw bad('الطرود تتجمع على بلتة من شاشة المسح');
    if (!['source', 'warehouse'].includes(s.stage)) throw bad('الشحنة خرجت، اطبع البلتات قبل التحميل');
    const old = q("SELECT * FROM pallets WHERE shipment_id = ? AND status <> 'void'").all(s.id);
    if (old.some((p) => p.status === 'loaded')) throw bad('فيه بلتات اتحملت بالفعل');
    res.json({ codes: tx(() => {
      for (const p of old) { q("UPDATE pallets SET status = 'void' WHERE id = ?").run(p.id); pmove(req, p, 'void'); }
      const wh = s.stage === 'warehouse';
      return Array.from({ length: n }, (_, i) => newPallet(req, { kind: 'load', status: wh ? 'stored' : 'open', shipment_id: s.id, no: i + 1, total: n, warehouse_id: wh ? s.warehouse_id : null }).code);
    }) });
  });
  app.post('/api/pallets/:code/add', auth(...DOCK), (req, res) => {
    const p = palletFor(req, req.params.code), s = findShip(req, codeOf(req.body?.code));
    if (p.kind !== 'mixed') throw bad('البلتة دي مش لتجميع الطرود');
    if (!['open', 'stored'].includes(p.status)) throw bad('البلتة خرجت من المستودع');
    if (s.service !== 'parcel') throw bad('التجميع للطرود فقط');
    if (s.stage !== 'warehouse' || s.warehouse_id !== p.warehouse_id) throw bad('الشحنة مش في نفس المستودع');
    if (s.trip_id) throw bad(`${s.code}: محمّلة على رحلة`);
    if (s.pallet_id === p.id) throw bad('الشحنة على البلتة بالفعل');
    const city = parcelsOn(p)[0]?.to_city;
    if (city && city !== s.to_city) throw bad(`البلتة رايحة ${city} والشحنة رايحة ${s.to_city}`);
    tx(() => { q('UPDATE shipments SET pallet_id = ? WHERE id = ?').run(p.id, s.id); pmove(req, p, 'added', s.code); event(s, 'pallet', p.code, req.user.id); });
    res.json(palletView(p));
  });
  app.post('/api/pallets/:code/remove', auth(...DOCK), (req, res) => {
    const p = palletFor(req, req.params.code), s = findShip(req, codeOf(req.body?.code));
    if (s.pallet_id !== p.id) throw bad('الشحنة مش على البلتة دي');
    if (!['open', 'stored'].includes(p.status)) throw bad('البلتة خرجت من المستودع');
    tx(() => { q('UPDATE shipments SET pallet_id = NULL WHERE id = ?').run(s.id); pmove(req, p, 'removed', s.code); });
    res.json(palletView(p));
  });
  // تسكين أو نقل بين الرفوف، ورصيد البضاعة يتحرك مع البلتة
  app.post('/api/pallets/:code/put', auth(...DOCK), (req, res) => {
    const p = palletFor(req, req.params.code), bin = need(U.digits(req.body?.bin), 'امسح كود الرف', 24).toUpperCase().replace(/^BIN:/, '');
    if (!['open', 'stored'].includes(p.status) || !p.warehouse_id) throw bad('استلم البلتة في المستودع أولاً');
    if (/^(PLT|SH)-/.test(bin)) throw bad('ده مش كود رف');
    tx(() => {
      q("UPDATE pallets SET bin = ?, status = 'stored' WHERE id = ?").run(bin, p.id);
      if (p.kind === 'stock') q('UPDATE stock SET bin = ? WHERE company_id = ? AND pallet = ?').run(bin, req.co.id, p.code);
      pmove(req, p, 'put', p.bin && p.bin !== bin ? `${p.bin} ← ${bin}` : bin);
    });
    res.json(palletView(palletFor(req, p.code)));
  });
  app.post('/api/pallets/:code/void', auth(...DOCK), (req, res) => {
    const p = palletFor(req, req.params.code);
    if (p.kind !== 'mixed' || parcelsOn(p).length || !['open', 'stored'].includes(p.status)) throw bad('تقدر تلغي البلتة الفاضية بس');
    tx(() => { q("UPDATE pallets SET status = 'void' WHERE id = ?").run(p.id); pmove(req, p, 'void'); });
    res.json({ ok: true });
  });
  function receivePallet(req, p, w) {
    if (p.kind === 'stock') throw bad('دي بلتة مخزون، استخدم التسكين');
    if (p.status === 'delivered') throw bad('البلتة اتسلمت للعميل');
    if (p.status === 'loaded') throw bad('الرحلة لسه ما تحركتش');
    if (p.status === 'road' && q('SELECT status FROM trips WHERE id = ?').get(p.trip_id).status === 'road') throw bad('سجّل وصول الرحلة الأول');
    if (p.status === 'stored' && p.warehouse_id === w.id) throw bad('البلتة مستلمة من قبل');
    q("UPDATE pallets SET status = 'stored', warehouse_id = ?, bin = NULL, trip_id = NULL WHERE id = ?").run(w.id, p.id); pmove(req, p, 'received', w.name);
    if (p.kind === 'mixed') { const list = parcelsOn(p); for (const s of list) if (!(s.stage === 'warehouse' && s.warehouse_id === w.id)) receive(req, s, w); return { code: p.code, to_name: `${list.length} شحنة`, to_city: list[0]?.to_city || '', pallet: true, got: 1, all: 1 }; }
    const s = q('SELECT * FROM shipments WHERE id = ?').get(p.shipment_id);
    if (s.stage !== 'warehouse' || s.warehouse_id !== w.id) receive(req, s, w);
    const got = q("SELECT COUNT(*) n FROM pallets WHERE shipment_id = ? AND status = 'stored' AND warehouse_id = ?").get(s.id, w.id).n;
    return { id: s.id, code: p.code, to_name: s.to_name, to_city: s.to_city, pallet: true, got, all: p.total };
  }
  // تحميل بالمسح: بلتة كاملة أو شحنة واحدة
  app.post('/api/trips/:id/load', auth(...DOCK, 'driver'), (req, res) => {
    const t = tripFor(req, req.params.id), code = codeOf(req.body?.code);
    if (t.status !== 'planned') throw bad('الرحلة بدأت من قبل');
    tx(() => {
      const attach = (s) => { if (s.trip_id === t.id) return; if (req.user.role === 'driver') throw bad(`${s.code}: مش على رحلتك`); checkLoad(req, t, [s.id]); q('UPDATE shipments SET trip_id = ? WHERE id = ?').run(t.id, s.id); event(s, 'loaded', t.code, req.user.id); };
      if (!code.startsWith('PLT-')) { const s = findShip(req, code); if (s.trip_id === t.id) throw bad('الشحنة على الرحلة بالفعل'); if (q("SELECT 1 FROM pallets WHERE shipment_id = ? AND status <> 'void'").get(s.id)) throw bad('الشحنة دي على بلتات، امسح كل بلتة'); if (s.pallet_id) throw bad('الشحنة على بلتة، امسح البلتة'); attach(s); return; }
      const p = palletFor(req, code);
      if (p.kind === 'stock') throw bad('دي بلتة مخزون، اعمل لها طلب أو شحنة الأول');
      if (p.status === 'loaded' && p.trip_id === t.id) throw bad('البلتة محمّلة بالفعل');
      if (!['open', 'stored'].includes(p.status)) throw bad('البلتة مش متاحة للتحميل');
      if (p.kind === 'load') attach(q('SELECT * FROM shipments WHERE id = ?').get(p.shipment_id));
      else { const list = parcelsOn(p); if (!list.length) throw bad('البلتة فاضية'); list.forEach(attach); }
      q("UPDATE pallets SET status = 'loaded', trip_id = ?, bin = NULL WHERE id = ?").run(t.id, p.id); pmove(req, p, 'loaded', t.code);
    });
    res.json(loadState(t));
  });
  // كم بلتة اتحملت من المطلوب لكل شحنة على الرحلة
  function loadState(t) {
    const rows = q("SELECT s.code, s.to_name, COUNT(p.id) total, SUM(p.status IN ('loaded','road') AND p.trip_id = s.trip_id) loaded FROM shipments s JOIN pallets p ON p.shipment_id = s.id AND p.status <> 'void' WHERE s.trip_id = ? GROUP BY s.id").all(t.id);
    const mixed = q("SELECT COUNT(*) n FROM pallets WHERE trip_id = ? AND kind = 'mixed'").get(t.id).n;
    return { rows, mixed, loaded: rows.reduce((a, r) => a + r.loaded, 0) + mixed, total: rows.reduce((a, r) => a + r.total, 0) + mixed };
  }
  // بيانات الملصقات: بلتات، رفوف، أصناف
  app.post('/api/labels', auth(...DOCK), async (req, res, next) => {
    try {
      const b = req.body || {}, list = (Array.isArray(b.codes) ? b.codes : []).slice(0, 200).map((x) => text(x, 40)), svg = (v) => QRCode.toString(v, { type: 'svg', margin: 0 });
      if (!list.length) throw bad('اختر ملصق واحد على الأقل');
      const out = [];
      for (const c of list) {
        if (b.type === 'bin') { const bin = codeOf(c); out.push({ type: 'bin', code: bin, qr: await svg(`BIN:${bin}`) }); }
        else if (b.type === 'item') { const i = q('SELECT i.*, c.name client FROM items i JOIN clients c ON c.id = i.client_id WHERE i.company_id = ? AND i.barcode = ?').get(req.co.id, c); if (!i) throw new HttpError(404, 'لا يوجد صنف بهذا الباركود'); out.push({ type: 'item', code: i.barcode, name: i.name, client: i.client, qr: await svg(i.barcode) }); }
        else { const p = palletView(palletFor(req, c)); out.push({ type: 'pallet', ...p, company: req.co.name, qr: await svg(p.code) }); }
      }
      res.json(out);
    } catch (e) { next(e); }
  });

  // ---------- الرحلات ----------
  const TRIP = `SELECT t.*, u.name driver, u.phone driver_phone, v.plate, v.type vehicle_type, v.max_kg, v.owner, w.name warehouse,
    (SELECT COUNT(*) FROM shipments s WHERE s.trip_id = t.id) loads, (SELECT COALESCE(SUM(weight),0) FROM shipments s WHERE s.trip_id = t.id) weight
    FROM trips t JOIN users u ON u.id = t.driver_id JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN warehouses w ON w.id = t.warehouse_id`;
  const tripFor = (req, tid) => { const t = own(req, 'trips', tid); if (req.user.role === 'driver' && t.driver_id !== req.user.id) throw new HttpError(404, 'الرحلة: غير موجود'); return t; };
  app.get('/api/trips', auth('admin', 'ops', 'driver'), (req, res) => {
    const mine = req.user.role === 'driver' ? 'AND t.driver_id = ?' : 'AND ? > 0';
    res.json(q(`${TRIP} WHERE t.company_id = ? ${mine} ORDER BY CASE t.status WHEN 'road' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END, t.id DESC LIMIT 100`).all(req.co.id, req.user.id)
      .map((t) => { if (req.user.role === 'driver') delete t.partner_cost; return t; }));
  });
  function checkLoad(req, t, ids) {
    const v = own(req, 'vehicles', t.vehicle_id), rows = [...new Set(ids.map(Number))].map((x) => own(req, 'shipments', x));
    if (!rows.length) throw bad('اختر شحنة واحدة على الأقل');
    for (const s of rows) {
      if (!['source', 'warehouse'].includes(s.stage)) throw bad(`${s.code}: الشحنة ليست جاهزة للتحميل`);
      if (s.trip_id && s.trip_id !== t.id) throw bad(`${s.code}: محمّلة على رحلة أخرى`);
    }
    const weight = rows.reduce((a, s) => a + s.weight, 0) + (t.id ? q('SELECT COALESCE(SUM(weight),0) w FROM shipments WHERE trip_id = ?').get(t.id).w : 0);
    if (weight > v.max_kg) throw bad(`الوزن ${Math.round(weight)} كجم أكبر من حمولة الشاحنة ${v.max_kg} كجم`);
    return rows;
  }
  app.post('/api/trips', auth(...STAFF), (req, res) => {
    const b = req.body || {}, co = req.co;
    const driver = person(req, b.driver_id, 'driver'), vehicle = own(req, 'vehicles', b.vehicle_id);
    if (!vehicle.active) throw bad('الشاحنة موقوفة');
    const t0 = today(co);
    for (const [k, n] of [['license_exp', 'رخصة الشاحنة'], ['insurance_exp', 'تأمين الشاحنة'], ['card_exp', 'بطاقة التشغيل']]) if (vehicle[k] && vehicle[k] < t0) throw bad(`${n} منتهية، جددها قبل الرحلة`);
    if (q("SELECT 1 FROM trips WHERE vehicle_id = ? AND status = 'road'").get(vehicle.id)) throw bad('الشاحنة في رحلة أخرى الآن');
    const from = C.checkCity(co.country, b.from_city, 'مدينة التحميل'), to = C.checkCity(co.country, b.to_city, 'مدينة الوصول');
    if (from === to) throw bad('مدينة الوصول لازم تختلف عن مدينة التحميل');
    const wh = b.warehouse_id ? own(req, 'warehouses', b.warehouse_id).id : null;
    const [A, B] = [from, to].map((x) => C.COUNTRIES[co.country].cities[x]);
    const km = b.km ? num(b.km, { min: 1, max: 10000, name: 'المسافة', int: true }) : Math.round(distance({ lat: A[0], lng: A[1] }, { lat: B[0], lng: B[1] }) / 1000 * 1.2);
    const eta = b.eta ? new Date(b.eta) : new Date(Date.now() + km / 65 * 36e5);
    if (Number.isNaN(eta.getTime())) throw bad('موعد الوصول غير صحيح');
    const tid = tx(() => {
      const rows = checkLoad(req, { vehicle_id: vehicle.id }, b.shipments || []);
      const n = q('SELECT COUNT(*) n FROM trips WHERE company_id = ?').get(co.id).n + 1;
      const x = id(q('INSERT INTO trips (company_id, code, driver_id, vehicle_id, from_city, to_city, warehouse_id, km, waybill_no, partner_cost, eta, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(co.id, `TR-${100 + n}`, driver.id, vehicle.id, from, to, wh, km, text(b.waybill_no, 40) || null, money(b.partner_cost, { name: 'تكلفة الناقل' }), eta.toISOString(), now()));
      for (const s of rows) { q('UPDATE shipments SET trip_id = ? WHERE id = ?').run(x, s.id); event(s, 'loaded', `TR-${100 + n}`, req.user.id); }
      return x;
    });
    res.json({ id: tid });
  });
  app.get('/api/trips/:id', auth('admin', 'ops', 'driver'), (req, res) => {
    const t = q(`${TRIP} WHERE t.id = ?`).get(tripFor(req, req.params.id).id);
    const ships = q(`${SHIP} WHERE s.id IN (SELECT shipment_id FROM events WHERE company_id = ? AND kind = 'loaded' AND note = ?) ORDER BY s.id`).all(req.co.id, t.code);
    const expenses = q('SELECT id, kind, amount, note, file_id, at FROM trip_expenses WHERE trip_id = ? ORDER BY id').all(t.id);
    const out = { ...t, check: q('SELECT bad, stop, at FROM checks WHERE trip_id = ? ORDER BY id DESC LIMIT 1').get(t.id) || null, loads: ships.length, weight: ships.reduce((a, s) => a + s.weight, 0), shipments: ships.map((s) => view(req, s)), expenses, pallets: loadState(t), waiting: q("SELECT code FROM pallets WHERE trip_id = ? AND status = 'road'").all(t.id).map((p) => p.code) };
    if (req.user.role === 'driver') { delete out.partner_cost; return res.json(out); }
    out.revenue = ships.filter((s) => s.stage !== 'cancelled').reduce((a, s) => a + s.price, 0);
    out.cost = expenses.reduce((a, e) => a + e.amount, 0) + t.partner_cost;
    // حمولة رجوع: شحنات واقفة في مدينة الوصول ورايحة لمدينة البداية
    out.backhaul = q(`${SHIP} WHERE s.company_id = ? AND s.trip_id IS NULL AND s.to_city = ? AND ((s.stage = 'source' AND s.from_city = ?) OR (s.stage = 'warehouse' AND w.city = ?)) ORDER BY s.weight DESC LIMIT 20`)
      .all(req.co.id, t.from_city, t.to_city, t.to_city).map((s) => view(req, s));
    res.json(out);
  });
  app.patch('/api/trips/:id', auth('admin', 'ops', 'driver'), (req, res) => {
    const t = tripFor(req, req.params.id), b = req.body || {};
    if (!['planned', 'road'].includes(t.status)) throw bad('الرحلة مقفولة');
    if (b.waybill_no !== undefined) q('UPDATE trips SET waybill_no = ? WHERE id = ?').run(text(b.waybill_no, 40) || null, t.id);
    res.json({ ok: true });
  });
  app.post('/api/trips/:id/depart', auth('admin', 'ops', 'driver'), (req, res) => {
    const t = tripFor(req, req.params.id);
    if (t.status !== 'planned') throw bad('الرحلة بدأت من قبل');
    if (q("SELECT 1 FROM trips WHERE vehicle_id = ? AND status = 'road'").get(t.vehicle_id)) throw bad('الشاحنة في رحلة أخرى الآن');
    if (req.co.country === 'SA' && !t.waybill_no) throw bad('اكتب رقم وثيقة النقل من بوابة نقل قبل التحرك');
    const ships = q('SELECT * FROM shipments WHERE trip_id = ?').all(t.id);
    if (!ships.length) throw bad('لا توجد شحنات على الرحلة');
    for (const s of ships) { const m = C.missing(req.co.country, s).find((x) => x.blocks); if (m) throw bad(`${s.code}: ${m.text}`); }
    if (req.user.role === 'driver' && q('SELECT stop FROM checks WHERE trip_id = ? ORDER BY id DESC LIMIT 1').get(t.id)?.stop) throw bad('الفحص طلع فيه عيب خطير، كلم الشركة قبل ما تتحرك');
    const L = loadState(t);
    if (L.loaded < L.total && !(req.body?.force && STAFF.includes(req.user.role))) throw bad(`ناقص ${L.total - L.loaded} بلتة لم تتحمل`);
    tx(() => {
      q("UPDATE pallets SET status = 'road' WHERE trip_id = ? AND status = 'loaded'").run(t.id);
      const eta = new Date(Math.max(Date.parse(t.eta), Date.now() + t.km / 80 * 36e5)).toISOString();
      q("UPDATE trips SET status = 'road', departed_at = ?, eta = ? WHERE id = ?").run(now(), eta, t.id);
      for (const s of ships) { q("UPDATE shipments SET stage = 'road' WHERE id = ?").run(s.id); event(s, 'departed', `${t.from_city} ← ${t.to_city}`, req.user.id); }
    });
    res.json({ ok: true });
  });
  // الوصول لمستودع: الشحنات تنتظر المسح. الوصول لعميل: شحنات النقل تُسلَّم مباشرة.
  app.post('/api/trips/:id/arrive', auth('admin', 'ops', 'driver'), (req, res) => {
    const t = tripFor(req, req.params.id), receiver = text(req.body?.receiver, 80), photo = checkProof(req.body?.photo);
    if (t.status !== 'road') throw bad('الرحلة ليست على الطريق');
    if (!t.warehouse_id && !receiver) throw bad('اكتب اسم من استلم البضاعة');
    tx(() => {
      q("UPDATE trips SET status = 'done', arrived_at = ? WHERE id = ?").run(now(), t.id);
      q('UPDATE vehicles SET odometer = odometer + ? WHERE id = ?').run(t.km || 0, t.vehicle_id);
      for (const s of q('SELECT * FROM shipments WHERE trip_id = ?').all(t.id)) {
        if (t.warehouse_id) { q("UPDATE shipments SET stage = 'warehouse', warehouse_id = ?, trip_id = NULL WHERE id = ?").run(t.warehouse_id, s.id); event(s, 'arrived', q('SELECT name FROM warehouses WHERE id = ?').get(t.warehouse_id).name, req.user.id); }
        else {
          if (s.cod) throw bad(`${s.code}: عليها تحصيل، وصّلها للمستودع وسلّمها مع مندوب`);
          q("UPDATE shipments SET stage = 'delivered', closed_at = ?, flag = NULL WHERE id = ?").run(now(), s.id); event(s, 'delivered', receiver, req.user.id); saveProof(s, photo);
          q("UPDATE pallets SET status = 'delivered' WHERE trip_id = ? AND status = 'road'").run(t.id);
        }
      }
    });
    res.json({ ok: true });
  });
  app.post('/api/trips/:id/cancel', auth(...STAFF), (req, res) => {
    const t = tripFor(req, req.params.id);
    if (t.status !== 'planned') throw bad('لا يمكن إلغاء رحلة بدأت');
    tx(() => { q("UPDATE pallets SET trip_id = NULL, status = CASE WHEN warehouse_id IS NULL THEN 'open' ELSE 'stored' END WHERE trip_id = ?").run(t.id); q('UPDATE shipments SET trip_id = NULL WHERE trip_id = ?').run(t.id); q("UPDATE trips SET status = 'cancelled' WHERE id = ?").run(t.id); });
    res.json({ ok: true });
  });
  app.post('/api/trips/:id/expenses', auth('admin', 'ops', 'driver'), (req, res) => {
    const t = tripFor(req, req.params.id), b = req.body || {};
    if (t.status === 'cancelled') throw bad('الرحلة ملغاة');
    if (!['fuel', 'toll', 'repair', 'food', 'wait', 'other'].includes(b.kind)) throw bad('اختر نوع المصروف');
    const amount = money(b.amount, { min: 0.01 }), photo = checkProof(b.photo), file = photo ? id(q("INSERT INTO files (company_id, kind, data, at) VALUES (?,'receipt',?,?)").run(req.co.id, photo, now())) : null;
    q('INSERT INTO trip_expenses (company_id, trip_id, kind, amount, note, user_id, file_id, at) VALUES (?,?,?,?,?,?,?,?)').run(req.co.id, t.id, b.kind, amount, text(b.note, 120), req.user.id, file, now());
    res.json({ ok: true });
  });

  // صورة إثبات التسليم اختيارية: JPEG صغيرة بيصغّرها الموبايل قبل الإرسال
  function checkProof(v) {
    if (!v) return null;
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(v)), data = m && Buffer.from(m[1], 'base64');
    if (!data || data.length > 900e3 || data[0] !== 0xff || data[1] !== 0xd8) throw bad('الصورة غير صالحة، صوّر تاني');
    return data;
  }
  const saveProof = (s, data) => { if (data) q('INSERT OR REPLACE INTO proofs (shipment_id, company_id, data, at) VALUES (?,?,?,?)').run(s.id, s.company_id, data, now()); };

  // ---------- التوصيل ----------
  const courierStats = (req, u) => {
    const t0 = dayStart(req.co, today(req.co));
    const x = q("SELECT COUNT(*) n, COALESCE(SUM(cod),0) cod FROM shipments WHERE courier_id = ? AND stage = 'courier'").get(u.id);
    const d = q("SELECT COUNT(*) n FROM shipments WHERE courier_id = ? AND stage = 'delivered' AND closed_at >= ?").get(u.id, t0).n;
    return { id: u.id, name: u.name, phone: u.phone, areas: u.areas, lat: u.lat, lng: u.lng, loc_at: u.loc_at, open: x.n, cod_open: x.cod, done: d,
      failed: q('SELECT COUNT(*) n FROM attempts WHERE courier_id = ? AND at >= ?').get(u.id, t0).n, cash: cashInHand(u.id), limit: req.co.cod_limit };
  };
  const couriers = (req) => q("SELECT * FROM users WHERE company_id = ? AND role = 'courier' AND active = 1 ORDER BY id").all(req.co.id).map((u) => courierStats(req, u));
  app.get('/api/delivery', auth('admin', 'ops', 'warehouse'), (req, res) => {
    const ready = q(`${SHIP} WHERE s.company_id = ? AND s.stage = 'warehouse' AND s.trip_id IS NULL AND s.service = 'parcel' AND s.to_city = w.city ORDER BY s.promised IS NULL, s.promised, s.id LIMIT 300`).all(req.co.id);
    res.json({ couriers: couriers(req), ready: ready.map((s) => view(req, s)) });
  });
  function assign(req, s, courier) {
    if (s.stage !== 'warehouse') throw bad(`${s.code}: الشحنة ليست في المستودع`);
    if (s.trip_id) throw bad(`${s.code}: محمّلة على رحلة`);
    if (s.flag === 'toreturn') throw bad(`${s.code}: وصلت أقصى عدد محاولات ولازم ترجع للتاجر`);
    const m = C.missing(req.co.country, s).find((x) => x.blocks);
    if (m) throw bad(`${s.code}: ${m.text}`);
    if (cashInHand(courier.id) >= req.co.cod_limit) throw bad(`${courier.name} لازم يورّد العهدة قبل استلام شحنات جديدة`);
    q("UPDATE shipments SET stage = 'courier', courier_id = ?, accepted = 0, flag = NULL, pallet_id = NULL WHERE id = ?").run(courier.id, s.id);
    event(s, 'assigned', courier.name, req.user.id);
  }
  // ترتيب المحطات: الأقرب ثم الأقرب بداية من المستودع. الشحنات بلا موقع في الآخر حسب الحي.
  function orderStops(courierId) {
    const list = q("SELECT s.id, s.lat, s.lng, s.to_area, w.lat wlat, w.lng wlng FROM shipments s LEFT JOIN warehouses w ON w.id = s.warehouse_id WHERE s.courier_id = ? AND s.stage = 'courier'").all(courierId);
    let at = list[0] && { lat: list[0].wlat, lng: list[0].wlng };
    const near = list.filter((s) => s.lat != null), rest = list.filter((s) => s.lat == null).sort((a, b) => String(a.to_area).localeCompare(String(b.to_area)));
    const out = [];
    while (near.length) {
      let best = 0;
      if (at?.lat != null) near.forEach((s, i) => { if (distance(at, s) < distance(at, near[best])) best = i; });
      at = near.splice(best, 1)[0]; out.push(at);
    }
    [...out, ...rest].forEach((s, i) => q('UPDATE shipments SET stop_no = ? WHERE id = ?').run(i + 1, s.id));
  }
  app.post('/api/delivery/assign', auth('admin', 'ops', 'warehouse'), (req, res) => {
    const u = person(req, req.body?.courier_id, 'courier'), ids = [...new Set((req.body?.ids || []).map(Number))];
    if (!ids.length) throw bad('اختر شحنة واحدة على الأقل');
    tx(() => { ids.forEach((x) => assign(req, own(req, 'shipments', x), u)); orderStops(u.id); });
    res.json({ ok: ids.length });
  });
  // توزيع تلقائي: المندوب المسؤول عن الحي أولاً، ثم الأقل شحنات
  app.post('/api/delivery/auto', auth(...STAFF), (req, res) => {
    const list = couriers(req).filter((c) => c.cash < c.limit);
    if (!list.length) throw bad('لا يوجد مندوب متاح');
    const ready = q("SELECT s.* FROM shipments s JOIN warehouses w ON w.id = s.warehouse_id WHERE s.company_id = ? AND s.stage = 'warehouse' AND s.trip_id IS NULL AND s.service = 'parcel' AND s.to_city = w.city AND (s.promised IS NULL OR s.promised <= ?)").all(req.co.id, today(req.co));
    let ok = 0; const skipped = [];
    tx(() => {
      for (const s of ready) {
        const min = (arr) => arr.reduce((a, b) => (b.open < a.open ? b : a));
        const area = list.filter((c) => s.to_area && String(c.areas || '').split(/[،,]/).map((x) => x.trim()).includes(s.to_area));
        const c = min(area.length ? area : list);
        try { assign(req, s, c); c.open++; ok++; } catch (e) { if (!(e instanceof HttpError)) throw e; skipped.push(e.message); }
      }
      list.forEach((c) => orderStops(c.id));
    });
    res.json({ ok, skipped });
  });
  app.get('/api/courier', auth('courier'), (req, res) => {
    const t0 = dayStart(req.co, today(req.co));
    res.json({ ...courierStats(req, req.user),
      stops: q(`${SHIP} WHERE s.courier_id = ? AND s.stage = 'courier' ORDER BY (s.flag IS NOT NULL), s.stop_no, s.id`).all(req.user.id).map((s) => view(req, s)),
      delivered: q(`${SHIP} WHERE s.courier_id = ? AND s.stage = 'delivered' AND s.closed_at >= ? ORDER BY s.closed_at DESC`).all(req.user.id, t0).map((s) => view(req, s)) });
  });
  function makeReturn(req, s, pieces) {
    q('UPDATE companies SET seq = seq + 1 WHERE id = ?').run(req.co.id); const code = `SH-${q('SELECT seq FROM companies WHERE id = ?').get(req.co.id).seq}`;
    const x = id(q(`INSERT INTO shipments (company_id, code, client_id, service, stage, flag, from_city, to_city, to_name, to_phone, to_area, to_street, landmark, nat_address, lat, lng, pieces, weight, content, price, otp, track, courier_id, warehouse_id, accepted, confirmed, decision, created_at)
      SELECT company_id, ?, client_id, service, 'courier', 'toreturn', from_city, to_city, to_name, to_phone, to_area, to_street, landmark, nat_address, lat, lng, ?, weight, ?, 0, otp, ?, courier_id, warehouse_id, 1, 1, 'return', ? FROM shipments WHERE id = ?`).run(code, pieces, `راجع من ${s.code}`, crypto.randomBytes(9).toString('base64url'), now(), s.id));
    event({ id: x, company_id: s.company_id }, 'created', s.code, req.user.id);
  }
  app.post('/api/shipments/:id/deliver', auth('courier', ...STAFF), (req, res) => {
    const s = shipFor(req, req.params.id), b = req.body || {};
    if (s.stage !== 'courier') throw new HttpError(409, 'الشحنة ليست مع المندوب');
    throttle(`otp:${s.id}`, 12);
    if (req.co.require_otp && U.digits(b.otp) !== s.otp) throw bad('رمز التسليم غير صحيح');
    const photo = checkProof(b.photo);
    let paid = null, collected = s.cod, back = 0;
    if (s.cod) { paid = String(b.paid_by || ''); if (!C.COUNTRIES[req.co.country].payments.includes(paid)) throw bad('اختر طريقة الدفع'); }
    // تسليم جزئي: العميل أخد جزء ودفع تمنه، والباقي يرجع للتاجر بكود لوحده
    if (b.partial) { back = num(b.back, { min: 1, max: 100000, int: true, name: 'عدد القطع الراجعة' }); collected = s.cod ? money(b.amount) : 0; if (collected > s.cod) throw bad('المبلغ أكبر من المطلوب'); }
    tx(() => {
      q("UPDATE shipments SET stage = 'delivered', closed_at = ?, paid_by = ?, collected = ?, flag = NULL WHERE id = ?").run(now(), paid, collected, s.id);
      if (back) makeReturn(req, s, back);
      event(s, back ? 'partial' : 'delivered', text(b.receiver, 80) || s.to_name, req.user.id); saveProof(s, photo);
    });
    res.json({ ok: true, cash: cashInHand(s.courier_id), limit: req.co.cod_limit });
  });
  app.post('/api/shipments/:id/fail', auth('courier'), (req, res) => {
    const s = shipFor(req, req.params.id), b = req.body || {}, l = coords(b);
    if (s.stage !== 'courier') throw new HttpError(409, 'الشحنة ليست مع المندوب');
    if (!REASONS.includes(b.reason)) throw bad('اختر سبب عدم التسليم');
    const promised = b.reason === 'postponed' ? day(b.promised) : null;
    if (b.reason === 'postponed' && (!promised || promised <= today(req.co))) throw bad('اختر الموعد الجديد');
    if (promised) C.notOff(req.co, promised);
    const dist = distance(l, s);
    // مشكوك فيها: المندوب بعيد عن العنوان، أو لم يرسل مكانه
    const suspicious = l.lat === null || (dist !== null && dist > req.co.fake_radius) ? 1 : 0;
    tx(() => {
      q('INSERT INTO attempts (company_id, shipment_id, courier_id, reason, lat, lng, distance, suspicious, at) VALUES (?,?,?,?,?,?,?,?,?)').run(req.co.id, s.id, req.user.id, b.reason, l.lat, l.lng, dist, suspicious, now());
      const n = s.attempts + 1;
      q('UPDATE shipments SET attempts = ?, flag = ?, decision = NULL, promised = COALESCE(?, promised) WHERE id = ?').run(n, n >= req.co.max_attempts || b.reason === 'refused' ? 'toreturn' : 'failed', promised, s.id);
      event(s, 'failed', b.reason, req.user.id);
    });
    res.json({ ok: true, suspicious: !!suspicious });
  });

  // ---------- العهدة والتسويات والفواتير ----------
  app.get('/api/cash', auth(...STAFF), (req, res) => {
    res.json({ couriers: couriers(req),
      handovers: q('SELECT h.*, c.name courier, u.name user FROM cash_handovers h JOIN users c ON c.id = h.courier_id JOIN users u ON u.id = h.user_id WHERE h.company_id = ? ORDER BY h.id DESC LIMIT 50').all(req.co.id) });
  });
  app.post('/api/cash/handover', auth(...STAFF), (req, res) => {
    const u = own(req, 'users', req.body?.courier_id), amount = money(req.body?.amount), note = text(req.body?.note, 160);
    if (u.role !== 'courier') throw bad('اختر مندوب');
    const r = tx(() => {
      const expected = cashInHand(u.id);
      if (!expected) throw bad('لا توجد عهدة على هذا المندوب');
      if (amount > expected) throw bad('المبلغ أكبر من العهدة');
      if (amount < expected && !note) throw bad('فيه عجز، اكتب السبب');
      const h = id(q('INSERT INTO cash_handovers (company_id, courier_id, expected, amount, user_id, note, at) VALUES (?,?,?,?,?,?,?)').run(req.co.id, u.id, expected, amount, req.user.id, note, now()));
      q("UPDATE shipments SET handover_id = ? WHERE courier_id = ? AND paid_by = 'cash' AND handover_id IS NULL AND stage = 'delivered'").run(h, u.id);
      return { expected, short: expected - amount };
    });
    res.json(r);
  });
  // شحنات جاهزة للتسوية: اتسلمت، وفلوسها وصلت الشركة (كاش موّرد أو دفع إلكتروني)
  const SETTLE = "company_id = ? AND client_id = ? AND stage = 'delivered' AND cod > 0 AND settlement_id IS NULL AND invoice_id IS NULL AND (paid_by <> 'cash' OR handover_id IS NOT NULL)";
  const BILL = "company_id = ? AND client_id = ? AND invoice_id IS NULL AND ((stage = 'delivered' AND cod = 0) OR stage = 'returned')";
  const feeOf = (s) => (s.stage === 'returned' ? s.return_fee : s.price + s.cod_fee);
  // الشحنة المعفاة (ترانزيت في مصر، أو نقل دولي في السعودية) تدخل الفاتورة من غير ضريبة
  const vatOf = (co, rows) => Math.round(rows.reduce((a, s) => a + (s.tax_free ? 0 : feeOf(s)), 0) * co.vat_rate / 100);
  function balance(co, clientId) {
    const ready = q(`SELECT * FROM shipments WHERE ${SETTLE}`).all(co.id, clientId), fees = ready.reduce((a, s) => a + feeOf(s), 0), vat = vatOf(co, ready), cod = ready.reduce((a, s) => a + s.collected, 0);
    const wait = q("SELECT COALESCE(SUM(collected),0) v FROM shipments WHERE company_id = ? AND client_id = ? AND stage = 'delivered' AND paid_by = 'cash' AND handover_id IS NULL").get(co.id, clientId).v;
    const out = q("SELECT COALESCE(SUM(cod),0) v FROM shipments WHERE company_id = ? AND client_id = ? AND stage IN ('source','road','warehouse','courier')").get(co.id, clientId).v;
    const bill = q(`SELECT * FROM shipments WHERE ${BILL}`).all(co.id, clientId);
    const last = q('SELECT MAX(created_at) d FROM settlements WHERE client_id = ?').get(clientId).d;
    const oldest = ready.reduce((a, s) => (!a || s.closed_at < a ? s.closed_at : a), null);
    return { ready: cod - fees - vat, count: ready.length, cod, fees, vat, with_couriers: wait, on_the_way: out, bill_count: bill.length, bill: bill.reduce((a, s) => a + feeOf(s), 0), last, oldest };
  }
  function makeInvoice(req, clientId, rows, kind) {
    const co = req.co, subtotal = rows.reduce((a, s) => a + feeOf(s), 0), vat = vatOf(co, rows), at = now();
    q('UPDATE companies SET inv_seq = inv_seq + 1 WHERE id = ?').run(co.id);
    const no = `INV-${String(q('SELECT inv_seq FROM companies WHERE id = ?').get(co.id).inv_seq).padStart(5, '0')}`;
    const paid = kind === 'settlement';
    return { vat, id: id(q('INSERT INTO invoices (company_id, client_id, no, subtotal, vat, total, vat_rate, status, kind, issued_at, paid_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(co.id, clientId, no, subtotal, vat, subtotal + vat, co.vat_rate, paid ? 'paid' : 'due', kind, at, paid ? at : null)) };
  }
  app.get('/api/settlements', auth(...STAFF, 'client'), (req, res) => {
    const mine = req.user.role === 'client' ? req.user.client_id : null;
    const list = q('SELECT * FROM clients WHERE company_id = ? AND (? IS NULL OR id = ?) ORDER BY name').all(req.co.id, mine, mine);
    const t = today(req.co);
    res.json({
      clients: list.map((c) => { const b = balance(req.co, c.id); return { id: c.id, name: c.name, settle_days: c.settle_days, ...b, late: !!b.oldest && addDays(localDay(req.co, b.oldest), c.settle_days) < t }; }),
      history: q('SELECT s.*, c.name client, i.no invoice FROM settlements s JOIN clients c ON c.id = s.client_id JOIN invoices i ON i.id = s.invoice_id WHERE s.company_id = ? AND (? IS NULL OR s.client_id = ?) ORDER BY s.id DESC LIMIT 100').all(req.co.id, mine, mine),
    });
  });
  app.post('/api/settlements', auth(...STAFF), (req, res) => {
    const c = own(req, 'clients', req.body?.client_id);
    const sid = tx(() => {
      const rows = q(`SELECT * FROM shipments WHERE ${SETTLE}`).all(req.co.id, c.id);
      if (!rows.length) throw bad('لا توجد شحنات جاهزة للتسوية');
      const cod = rows.reduce((a, s) => a + s.collected, 0), fees = rows.reduce((a, s) => a + feeOf(s), 0);
      if (cod < fees + vatOf(req.co, rows)) throw bad('رسوم الشحن أكبر من التحصيل، انتظر شحنات أكثر');
      const inv = makeInvoice(req, c.id, rows, 'settlement');
      const x = id(q("INSERT INTO settlements (company_id, client_id, invoice_id, cod, fees, net, count, status, created_at) VALUES (?,?,?,?,?,?,?,'due',?)").run(req.co.id, c.id, inv.id, cod, fees + inv.vat, cod - fees - inv.vat, rows.length, now()));
      for (const s of rows) q('UPDATE shipments SET settlement_id = ?, invoice_id = ? WHERE id = ?').run(x, inv.id, s.id);
      return x;
    });
    res.json({ id: sid });
  });
  const mineOnly = (req, r, name) => { if (req.user.role === 'client' && r.client_id !== req.user.client_id) throw new HttpError(404, `${name}: غير موجود`); return r; };
  app.get('/api/settlements/:id', auth(...STAFF, 'client'), (req, res) => {
    const s = mineOnly(req, own(req, 'settlements', req.params.id), 'التسوية');
    res.json({ ...s, client: own(req, 'clients', s.client_id).name,
      rows: q('SELECT id, code, to_name, to_city, collected, price + cod_fee fee, paid_by, closed_at FROM shipments WHERE settlement_id = ? ORDER BY id').all(s.id) });
  });
  app.post('/api/settlements/:id/pay', auth('admin'), (req, res) => {
    const s = own(req, 'settlements', req.params.id);
    if (s.status === 'paid') throw bad('التسوية مدفوعة من قبل');
    q("UPDATE settlements SET status = 'paid', paid_at = ?, ref = ? WHERE id = ?").run(now(), need(req.body?.ref, 'اكتب رقم التحويل', 60), s.id);
    res.json({ ok: true });
  });
  app.get('/api/invoices', auth(...STAFF, 'client'), (req, res) => {
    const mine = req.user.role === 'client' ? req.user.client_id : null;
    res.json(q('SELECT i.*, c.name client FROM invoices i JOIN clients c ON c.id = i.client_id WHERE i.company_id = ? AND (? IS NULL OR i.client_id = ?) ORDER BY i.id DESC LIMIT 200').all(req.co.id, mine, mine));
  });
  app.post('/api/invoices', auth(...STAFF), (req, res) => {
    const c = own(req, 'clients', req.body?.client_id);
    const x = tx(() => {
      const rows = q(`SELECT * FROM shipments WHERE ${BILL}`).all(req.co.id, c.id);
      if (!rows.length) throw bad('لا توجد شحنات تحتاج فاتورة');
      const inv = makeInvoice(req, c.id, rows, 'invoice');
      for (const s of rows) q('UPDATE shipments SET invoice_id = ? WHERE id = ?').run(inv.id, s.id);
      return inv.id;
    });
    res.json({ id: x });
  });
  app.get('/api/invoices/:id', auth(...STAFF, 'client'), async (req, res, next) => {
    try {
      const i = mineOnly(req, own(req, 'invoices', req.params.id), 'الفاتورة'), c = own(req, 'clients', i.client_id), co = req.co;
      const qr = co.country === 'SA' && co.vat_no ? await QRCode.toString(C.zatcaQr({ seller: co.name, vatNo: co.vat_no, at: i.issued_at, total: i.total, vat: i.vat }), { type: 'svg', margin: 0 }) : null;
      res.json({ ...i, client: c.name, client_vat: c.vat_no, client_city: c.city, company: co.name, company_vat: co.vat_no, company_address: co.address, qr,
        rows: q("SELECT code, to_city, service, stage, tax_free, CASE stage WHEN 'returned' THEN return_fee ELSE price + cod_fee END fee FROM shipments WHERE invoice_id = ? ORDER BY id").all(i.id) });
    } catch (e) { next(e); }
  });
  // رقم الفاتورة الرسمي بعد تسجيلها على منظومة الضرائب في مصر أو منصة فاتورة في السعودية
  app.post('/api/invoices/:id/tax-ref', auth(...STAFF), (req, res) => { const i = own(req, 'invoices', req.params.id); q('UPDATE invoices SET tax_ref = ? WHERE id = ?').run(need(req.body?.tax_ref, 'اكتب الرقم الرسمي', 100), i.id); res.json({ ok: true }); });
  app.post('/api/invoices/:id/pay', auth('admin'), (req, res) => {
    const i = own(req, 'invoices', req.params.id);
    if (i.status === 'paid') throw bad('الفاتورة مدفوعة من قبل');
    q("UPDATE invoices SET status = 'paid', paid_at = ? WHERE id = ?").run(now(), i.id);
    res.json({ ok: true });
  });

  // ---------- المخزون وتجهيز الطلبات ----------
  const clientScope = (req) => (req.user.role === 'client' ? req.user.client_id : null);
  app.get('/api/stock', auth('admin', 'ops', 'warehouse', 'client'), (req, res) => {
    const m = clientScope(req);
    res.json({
      items: q('SELECT i.*, c.name client, COALESCE((SELECT SUM(qty) FROM stock s WHERE s.item_id = i.id),0) qty FROM items i JOIN clients c ON c.id = i.client_id WHERE i.company_id = ? AND (? IS NULL OR i.client_id = ?) ORDER BY i.id').all(req.co.id, m, m),
      lots: q('SELECT s.*, i.name item, i.barcode, w.name warehouse FROM stock s JOIN items i ON i.id = s.item_id JOIN warehouses w ON w.id = s.warehouse_id WHERE s.company_id = ? AND s.qty > 0 AND (? IS NULL OR i.client_id = ?) ORDER BY s.expiry IS NULL, s.expiry, s.bin').all(req.co.id, m, m),
    });
  });
  app.post('/api/items', auth('admin', 'ops', 'warehouse'), (req, res) => {
    const b = req.body || {}, c = own(req, 'clients', b.client_id), barcode = need(U.digits(b.barcode), 'اكتب الباركود', 40);
    if (q('SELECT 1 FROM items WHERE company_id = ? AND barcode = ?').get(req.co.id, barcode)) throw bad('الباركود مسجل من قبل');
    res.json({ id: id(q('INSERT INTO items (company_id, client_id, name, barcode, min_qty) VALUES (?,?,?,?,?)').run(req.co.id, c.id, need(b.name, 'اكتب اسم الصنف', 100), barcode, num(b.min_qty || 0, { int: true, name: 'حد التنبيه' }))) });
  });
  const move = (req, item, wh, bin, qty, kind, note) => q('INSERT INTO stock_moves (company_id, item_id, warehouse_id, bin, qty, kind, note, user_id, at) VALUES (?,?,?,?,?,?,?,?,?)').run(req.co.id, item, wh, bin, qty, kind, note || null, req.user.id, now());
  app.post('/api/stock/receive', auth('admin', 'ops', 'warehouse'), (req, res) => {
    const b = req.body || {}, item = q('SELECT * FROM items WHERE company_id = ? AND barcode = ?').get(req.co.id, U.digits(b.barcode));
    if (!item) throw new HttpError(404, 'لا يوجد صنف بهذا الباركود');
    const w = own(req, 'warehouses', b.warehouse_id || req.user.warehouse_id), bin = need(b.bin, 'اكتب مكان الرف', 20).toUpperCase(), qty = num(b.qty, { min: 1, int: true, name: 'الكمية' }), lot = text(b.lot, 30), exp = day(b.expiry);
    const n = b.pallets ? howMany(b.pallets) : 0;
    const codes = tx(() => {
      const old = q("SELECT expiry FROM stock WHERE item_id = ? AND warehouse_id = ? AND bin = ? AND lot = ? AND pallet = ''").get(item.id, w.id, bin, lot);
      if (!n && old && (old.expiry || null) !== exp) throw bad('نفس الرف فيه تاريخ صلاحية مختلف، اكتب رقم دفعة مختلف');
      const add = (plt) => { q('INSERT INTO stock (company_id, item_id, warehouse_id, bin, lot, expiry, pallet, qty) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (item_id, warehouse_id, bin, lot, pallet) DO UPDATE SET qty = qty + excluded.qty').run(req.co.id, item.id, w.id, bin, lot, exp, plt, qty); move(req, item.id, w.id, bin, qty, 'in', plt || lot); };
      if (!n) { add(''); return []; }
      return Array.from({ length: n }, () => { const p = newPallet(req, { kind: 'stock', status: 'stored', warehouse_id: w.id, bin }); add(p.code); return p.code; });
    });
    res.json({ ok: true, name: item.name, codes });
  });
  app.post('/api/stock/:id/count', auth('admin', 'ops', 'warehouse'), (req, res) => {
    const s = own(req, 'stock', req.params.id), qty = num(req.body?.qty, { int: true, name: 'الكمية' });
    tx(() => { q('UPDATE stock SET qty = ? WHERE id = ?').run(qty, s.id); if (qty !== s.qty) move(req, s.item_id, s.warehouse_id, s.bin, qty - s.qty, 'count', text(req.body?.note, 120)); });
    res.json({ diff: qty - s.qty });
  });
  const free = (item, wh) => q('SELECT COALESCE(SUM(qty),0) v FROM stock WHERE item_id = ? AND warehouse_id = ?').get(item, wh).v
    - q("SELECT COALESCE(SUM(l.qty - l.picked),0) v FROM order_lines l JOIN orders o ON o.id = l.order_id WHERE l.item_id = ? AND o.warehouse_id = ? AND o.status IN ('new','picking')").get(item, wh).v;
  function orderView(o) {
    return { ...o, dest: JSON.parse(o.dest), lines: q('SELECT l.*, i.name, i.barcode FROM order_lines l JOIN items i ON i.id = l.item_id WHERE l.order_id = ?').all(o.id).map((l) => ({
      ...l, bin: q('SELECT bin, lot, expiry, pallet FROM stock WHERE item_id = ? AND warehouse_id = ? AND qty > 0 ORDER BY expiry IS NULL, expiry, bin LIMIT 1').get(l.item_id, o.warehouse_id) || null })) };
  }
  app.get('/api/orders', auth('admin', 'ops', 'warehouse', 'client'), (req, res) => {
    const m = clientScope(req);
    res.json(q("SELECT o.*, c.name client, s.code ship_code FROM orders o JOIN clients c ON c.id = o.client_id LEFT JOIN shipments s ON s.id = o.shipment_id WHERE o.company_id = ? AND (? IS NULL OR o.client_id = ?) ORDER BY CASE o.status WHEN 'picking' THEN 0 WHEN 'new' THEN 1 ELSE 2 END, o.id DESC LIMIT 100").all(req.co.id, m, m).map(orderView));
  });
  app.post('/api/orders', auth('admin', 'ops', 'client'), (req, res) => {
    const b = req.body || {}, c = own(req, 'clients', req.user.role === 'client' ? req.user.client_id : b.client_id), w = own(req, 'warehouses', b.warehouse_id);
    if (!Array.isArray(b.lines) || !b.lines.length || b.lines.length > 100) throw bad('أضف صنف واحد على الأقل');
    const d = b.dest || {};
    const dest = { to_name: need(d.to_name, 'اكتب اسم المستلم', 80), to_phone: phone(d.to_phone), to_city: C.checkCity(req.co.country, d.to_city, 'مدينة الاستلام'), to_area: text(d.to_area, 80), to_street: text(d.to_street, 160), landmark: text(d.landmark, 160), nat_address: req.co.country === 'SA' ? C.natAddress(d.nat_address) : null, cod: money(d.cod, { name: 'مبلغ التحصيل' }) / 100, weight: num(d.weight || 1, { min: 0.01, max: 1000, name: 'الوزن' }) };
    if (dest.to_phone.length < 8) throw bad('رقم جوال المستلم غير صحيح');
    const oid = tx(() => {
      const n = q('SELECT COUNT(*) n FROM orders WHERE company_id = ?').get(req.co.id).n + 1;
      const o = id(q('INSERT INTO orders (company_id, client_id, warehouse_id, code, dest, created_at) VALUES (?,?,?,?,?,?)').run(req.co.id, c.id, w.id, `ORD-${1000 + n}`, JSON.stringify(dest), now()));
      for (const l of b.lines) {
        const it = own(req, 'items', l.item_id), qty = num(l.qty, { min: 1, int: true, name: 'الكمية' });
        if (it.client_id !== c.id) throw bad('الصنف لا يخص هذا العميل');
        if (free(it.id, w.id) < qty) throw bad(`${it.name}: الكمية المتاحة لا تكفي`);
        q('INSERT INTO order_lines (order_id, item_id, qty) VALUES (?,?,?)').run(o, it.id, qty);
      }
      return o;
    });
    res.json({ id: oid });
  });
  // كل مسح يسحب قطعة من أقرب دفعة انتهاءً
  app.post('/api/orders/:id/pick', auth('admin', 'ops', 'warehouse'), (req, res) => {
    const o = own(req, 'orders', req.params.id), b = req.body || {};
    if (!['new', 'picking'].includes(o.status)) throw bad('الطلب مقفول');
    const l = q('SELECT l.*, i.name FROM order_lines l JOIN items i ON i.id = l.item_id WHERE l.order_id = ? AND i.barcode = ?').get(o.id, U.digits(b.barcode));
    if (!l) throw bad('الصنف ده مش في الطلب');
    let left = num(b.qty || 1, { min: 1, int: true, name: 'الكمية' });
    if (l.picked + left > l.qty) throw bad('الكمية أكبر من المطلوب');
    tx(() => {
      const take = left;
      for (const s of q('SELECT * FROM stock WHERE item_id = ? AND warehouse_id = ? AND qty > 0 ORDER BY expiry IS NULL, expiry, bin').all(l.item_id, o.warehouse_id)) {
        const n = Math.min(left, s.qty);
        if (n) { q('UPDATE stock SET qty = qty - ? WHERE id = ?').run(n, s.id); move(req, l.item_id, o.warehouse_id, s.bin, -n, 'pick', o.code); left -= n; }
        if (!left) break;
      }
      if (left) throw bad('الرصيد لا يكفي، راجع الجرد');
      q('UPDATE order_lines SET picked = picked + ? WHERE id = ?').run(take, l.id);
      q("UPDATE orders SET status = 'picking' WHERE id = ?").run(o.id);
    });
    res.json(orderView(own(req, 'orders', o.id)));
  });
  app.post('/api/orders/:id/pack', auth('admin', 'ops', 'warehouse'), (req, res) => {
    const o = own(req, 'orders', req.params.id);
    if (!['new', 'picking'].includes(o.status)) throw bad('الطلب مقفول');
    if (q('SELECT 1 FROM order_lines WHERE order_id = ? AND picked < qty').get(o.id)) throw bad('فيه أصناف لسه ما اتجهزتش');
    const w = own(req, 'warehouses', o.warehouse_id);
    const s = tx(() => {
      const x = createShipment(req, { ...JSON.parse(o.dest), client_id: o.client_id, service: 'parcel', from_city: w.city, content: o.code }, { stage: 'warehouse', warehouseId: w.id });
      q("UPDATE orders SET status = 'packed', shipment_id = ? WHERE id = ?").run(x.id, o.id);
      return x;
    });
    res.json({ shipment_id: s.id, code: s.code });
  });
  app.post('/api/orders/:id/cancel', auth('admin', 'ops', 'client'), (req, res) => {
    const o = mineOnly(req, own(req, 'orders', req.params.id), 'الطلب');
    if (o.status !== 'new') throw bad('الطلب بدأ تجهيزه ولا يمكن إلغاؤه');
    q("UPDATE orders SET status = 'cancelled' WHERE id = ?").run(o.id);
    res.json({ ok: true });
  });

  // ---------- الشكاوى ----------
  const addTicket = (co, s, source, t) => q("INSERT INTO tickets (company_id, shipment_id, client_id, source, text, due, created_at) VALUES (?,?,?,?,?,?,?)").run(co.id, s.id, s.client_id, source, t, addDays(today(co), 7), now());
  app.get('/api/tickets', auth(...STAFF, 'client'), (req, res) => {
    const m = clientScope(req);
    res.json(q('SELECT t.*, s.code, s.to_name, c.name client FROM tickets t LEFT JOIN shipments s ON s.id = t.shipment_id LEFT JOIN clients c ON c.id = t.client_id WHERE t.company_id = ? AND (? IS NULL OR t.client_id = ?) ORDER BY t.status DESC, t.due LIMIT 200').all(req.co.id, m, m));
  });
  app.post('/api/tickets', auth(...STAFF, 'client'), (req, res) => {
    const s = shipFor(req, req.body?.shipment_id);
    addTicket(req.co, s, req.user.role === 'client' ? 'client' : 'staff', need(req.body.text, 'اكتب الشكوى', 500));
    res.json({ ok: true });
  });
  app.post('/api/tickets/:id/close', auth(...STAFF), (req, res) => {
    const t = own(req, 'tickets', req.params.id);
    q("UPDATE tickets SET status = 'closed', reply = ?, closed_at = ? WHERE id = ?").run(need(req.body?.reply, 'اكتب الرد', 500), now(), t.id);
    res.json({ ok: true });
  });

  // ---------- الأسطول والعملاء والفريق والأسعار ----------
  app.get('/api/lists', auth(...STAFF, 'warehouse', 'client'), (req, res) => {
    const co = req.co.id;
    if (req.user.role === 'client') return res.json({ warehouses: q('SELECT id, name, city FROM warehouses WHERE company_id = ?').all(co) });
    res.json({
      clients: q('SELECT id, name, city FROM clients WHERE company_id = ? AND active = 1 ORDER BY name').all(co),
      warehouses: q('SELECT id, name, city FROM warehouses WHERE company_id = ?').all(co),
      drivers: q("SELECT id, name FROM users WHERE company_id = ? AND role = 'driver' AND active = 1").all(co),
      couriers: q("SELECT id, name FROM users WHERE company_id = ? AND role = 'courier' AND active = 1").all(co),
      vehicles: q('SELECT id, plate, type, max_kg, owner FROM vehicles WHERE company_id = ? AND active = 1').all(co),
    });
  });
  app.get('/api/vehicles', auth(...STAFF), (req, res) => res.json(q(`SELECT v.*, (SELECT code FROM trips t WHERE t.vehicle_id = v.id AND t.status = 'road' LIMIT 1) trip,
    (SELECT COALESCE(SUM(e.amount),0) FROM trip_expenses e JOIN trips t ON t.id = e.trip_id WHERE t.vehicle_id = v.id) spent FROM vehicles v WHERE v.company_id = ? ORDER BY v.id`).all(req.co.id).map((v) => { const g = G.pub(v); delete v.gps_key; return { ...v, gps: g }; })));
  const vehicleValues = (b) => [need(b.plate, 'اكتب رقم اللوحة', 20), need(b.type, 'اكتب نوع الشاحنة', 40), num(b.max_kg, { min: 1, max: 100000, int: true, name: 'الحمولة' }), b.owner === 'partner' ? 'partner' : 'own', text(b.partner_name, 80), day(b.license_exp), day(b.insurance_exp), day(b.inspection_exp), day(b.card_exp), num(b.odometer || 0, { max: 1e7, int: true, name: 'العداد' }), b.service_km ? num(b.service_km, { max: 1e7, int: true, name: 'موعد الصيانة' }) : null];
  app.post('/api/vehicles', auth(...STAFF), (req, res) => { q('INSERT INTO vehicles (plate, type, max_kg, owner, partner_name, license_exp, insurance_exp, inspection_exp, card_exp, odometer, service_km, company_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(...vehicleValues(req.body || {}), req.co.id); res.json({ ok: true }); });
  app.put('/api/vehicles/:id', auth(...STAFF), (req, res) => { const v = own(req, 'vehicles', req.params.id); q('UPDATE vehicles SET plate=?, type=?, max_kg=?, owner=?, partner_name=?, license_exp=?, insurance_exp=?, inspection_exp=?, card_exp=?, odometer=?, service_km=? WHERE id=?').run(...vehicleValues(req.body || {}), v.id); res.json({ ok: true }); });
  // بيانات ربط GPS: المفتاح يظهر للمدير والعمليات فقط ويتغير عند الحاجة
  app.get('/api/vehicles/:id/gps', auth(...STAFF), async (req, res, next) => {
    try {
      const v = own(req, 'vehicles', req.params.id), base = `${req.protocol}://${req.get('host')}/api/gps/`;
      if (!v.gps_key) { v.gps_key = crypto.randomBytes(12).toString('hex'); q('UPDATE vehicles SET gps_key = ? WHERE id = ?').run(v.gps_key, v.id); }
      let ck = req.co.gps_key;
      if (!ck) { ck = crypto.randomBytes(16).toString('hex'); q('UPDATE companies SET gps_key = ? WHERE id = ?').run(ck, req.co.id); }
      const app_url = `${req.protocol}://${req.get('host')}/download/darbak.apk`;
      res.json({ app_url, app_qr: await QRCode.toString(app_url, { type: 'svg', margin: 0 }), plate: v.plate, url: base + v.gps_key, company_url: base + ck, gps_id: v.gps_id, ...G.pub(v), qr: await QRCode.toString(base + v.gps_key, { type: 'svg', margin: 0 }) });
    } catch (e) { next(e); }
  });
  app.post('/api/vehicles/:id/gps', auth('admin'), (req, res) => {
    const v = own(req, 'vehicles', req.params.id), b = req.body || {};
    if (b.reset) q('UPDATE vehicles SET gps_key = ? WHERE id = ?').run(crypto.randomBytes(12).toString('hex'), v.id);
    if (b.gps_id !== undefined) {
      const x = text(U.digits(b.gps_id), 40) || null;
      if (x && q('SELECT 1 FROM vehicles WHERE company_id = ? AND gps_id = ? AND id <> ?').get(req.co.id, x, v.id)) throw bad('رقم الجهاز مسجل على شاحنة تانية');
      q('UPDATE vehicles SET gps_id = ? WHERE id = ?').run(x, v.id);
    }
    res.json({ ok: true });
  });
  app.get('/api/clients', auth(...STAFF), (req, res) => res.json(q("SELECT c.*, (SELECT COUNT(*) FROM shipments s WHERE s.client_id = c.id) shipments, (SELECT COUNT(*) FROM shipments s WHERE s.client_id = c.id AND s.stage = 'delivered') delivered, (SELECT COUNT(*) FROM shipments s WHERE s.client_id = c.id AND s.stage = 'returned') returned FROM clients c WHERE c.company_id = ? ORDER BY c.id DESC").all(req.co.id)));
  const clientValues = (req) => { const b = req.body || {}; return [need(b.name, 'اكتب اسم العميل', 80), text(b.contact, 80), phone(b.phone), text(b.city, 40), C.taxNo(req.co.country, b.vat_no), num(b.settle_days || 7, { min: 1, max: 60, int: true, name: 'أيام التسوية' })]; };
  app.post('/api/clients', auth(...STAFF), (req, res) => res.json({ id: id(q('INSERT INTO clients (name, contact, phone, city, vat_no, settle_days, company_id, created_at) VALUES (?,?,?,?,?,?,?,?)').run(...clientValues(req), req.co.id, now())) }));
  app.put('/api/clients/:id', auth(...STAFF), (req, res) => { const c = own(req, 'clients', req.params.id); q('UPDATE clients SET name=?, contact=?, phone=?, city=?, vat_no=?, settle_days=? WHERE id=?').run(...clientValues(req), c.id); res.json({ ok: true }); });
  app.get('/api/users', auth('admin'), (req, res) => res.json(q('SELECT u.id, u.name, u.phone, u.role, u.job, u.fee, u.license_exp, u.areas, u.active, u.client_id, u.warehouse_id, c.name client, w.name warehouse FROM users u LEFT JOIN clients c ON c.id = u.client_id LEFT JOIN warehouses w ON w.id = u.warehouse_id WHERE u.company_id = ? ORDER BY u.active DESC, u.id').all(req.co.id)));
  app.post('/api/users', auth('admin'), (req, res) => {
    const b = req.body || {}, ph = phone(b.phone);
    if (!['admin', 'ops', 'warehouse', 'driver', 'courier', 'client'].includes(b.role)) throw bad('اختر الوظيفة');
    if (!U.isMobile(ph)) throw bad('اكتب رقم جوال مصري أو سعودي صحيح');
    // السائق والمندوب بيدخلوا برابط من واتساب، فكلمة السر اختيارية ليهم
    if (!b.password && ['driver', 'courier'].includes(b.role)) b.password = crypto.randomBytes(18).toString('hex');
    if (String(b.password || '').length < 8) throw bad('كلمة السر 8 أحرف على الأقل');
    if (q('SELECT 1 FROM users WHERE phone = ?').get(ph)) throw bad('رقم الجوال مسجل من قبل');
    const cl = b.role === 'client' ? own(req, 'clients', b.client_id).id : null, wh = b.role === 'warehouse' ? own(req, 'warehouses', b.warehouse_id).id : null;
    const job = b.job ? String(b.job) : null; if (job && !(W.JOBS[b.role] || []).includes(job)) throw bad('اختر الوظيفة');
    res.json({ id: id(q('INSERT INTO users (company_id, role, job, fee, name, phone, password_hash, client_id, warehouse_id, areas, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(req.co.id, b.role, job, money(b.fee, { name: 'العمولة' }), need(b.name, 'اكتب الاسم', 80), ph, U.hashPassword(b.password), cl, wh, text(b.areas, 300), now())) });
  });
  app.patch('/api/users/:id', auth('admin'), (req, res) => {
    const u = own(req, 'users', req.params.id), b = req.body || {};
    if (b.fee !== undefined) q('UPDATE users SET fee = ? WHERE id = ?').run(money(b.fee, { name: 'العمولة' }), u.id);
    if (b.areas !== undefined) q('UPDATE users SET areas = ? WHERE id = ?').run(text(b.areas, 300), u.id);
    if (b.active !== undefined) {
      if (req.co.demo) throw bad('غير متاح في النسخة التجريبية');
      if (u.id === req.user.id) throw bad('لا يمكنك إيقاف حسابك');
      if (!b.active && q("SELECT 1 FROM shipments WHERE courier_id = ? AND stage = 'courier'").get(u.id)) throw bad('معه شحنات لسه ما اتسلمتش');
      if (!b.active && cashInHand(u.id)) throw bad('عليه عهدة لسه ما ورّدهاش');
      q('UPDATE users SET active = ? WHERE id = ?').run(b.active ? 1 : 0, u.id); q('DELETE FROM sessions WHERE user_id = ?').run(u.id); q('DELETE FROM links WHERE user_id = ?').run(u.id);
    }
    res.json({ ok: true });
  });
  app.get('/api/settings', auth(...STAFF), (req, res) => {
    const { name, country, phone: ph, vat_no, address, vat_rate, cod_limit, fake_radius, max_attempts, require_otp, kinds, off_days, lic_no, lic_exp } = req.co;
    res.json({ company: { kinds: kinds.split(','), name, country, phone: ph, vat_no, address, vat_rate, cod_limit, fake_radius, max_attempts, require_otp, off: off_days, lic_no, lic_exp },
      rates: q('SELECT r.*, c.name client FROM rates r LEFT JOIN clients c ON c.id = r.client_id WHERE r.company_id = ? ORDER BY r.client_id IS NOT NULL, r.service, r.city').all(req.co.id),
      warehouses: q('SELECT * FROM warehouses WHERE company_id = ?').all(req.co.id) });
  });
  app.put('/api/settings', auth('admin'), (req, res) => {
    const b = req.body || {}, off = b.off === undefined ? req.co.off_days : [...new Set([].concat(b.off).map(Number))].filter((n) => n >= 0 && n <= 6).sort().join(',');
    if (off.split(',').length > 6) throw bad('لازم يوم عمل واحد على الأقل');
    q('UPDATE companies SET name=?, phone=?, vat_no=?, address=?, vat_rate=?, cod_limit=?, fake_radius=?, max_attempts=?, require_otp=?, off_days=?, lic_no=?, lic_exp=? WHERE id=?').run(need(b.name, 'اكتب اسم الشركة', 80), phone(b.phone), C.taxNo(req.co.country, b.vat_no), text(b.address, 160), num(b.vat_rate, { max: 50, name: 'نسبة الضريبة' }), money(b.cod_limit, { min: 1, name: 'حد العهدة' }), num(b.fake_radius, { min: 50, max: 10000, int: true, name: 'مسافة التحقق' }), num(b.max_attempts, { min: 1, max: 10, int: true, name: 'عدد المحاولات' }), b.require_otp ? 1 : 0, off, text(b.lic_no, 40), day(b.lic_exp), req.co.id);
    res.json({ ok: true });
  });
  app.post('/api/rates', auth('admin'), (req, res) => {
    const b = req.body || {};
    if (!['parcel', 'freight', 'container'].includes(b.service)) throw bad('اختر الخدمة');
    const cl = b.client_id ? own(req, 'clients', b.client_id).id : null, city = b.city ? C.checkCity(req.co.country, b.city, 'المدينة') : null;
    tx(() => {
      q('DELETE FROM rates WHERE company_id = ? AND service = ? AND client_id IS ? AND city IS ?').run(req.co.id, b.service, cl, city);
      q('INSERT INTO rates (company_id, client_id, service, city, base, included_kg, per_kg, cod_fee, return_fee) VALUES (?,?,?,?,?,?,?,?,?)').run(req.co.id, cl, b.service, city, money(b.base, { name: 'السعر' }), num(b.included_kg || 0, { max: 1e5, name: 'الوزن المشمول' }), money(b.per_kg, { name: 'سعر الكيلو' }), money(b.cod_fee, { name: 'رسوم التحصيل' }), money(b.return_fee, { name: 'رسوم المرتجع' }));
    });
    res.json({ ok: true });
  });
  app.delete('/api/rates/:id', auth('admin'), (req, res) => { q('DELETE FROM rates WHERE id = ? AND company_id = ?').run(Number(req.params.id) || 0, req.co.id); res.json({ ok: true }); });
  app.post('/api/warehouses', auth('admin'), (req, res) => {
    const city = C.checkCity(req.co.country, req.body?.city, 'المدينة'), [lat, lng] = C.COUNTRIES[req.co.country].cities[city];
    q('INSERT INTO warehouses (company_id, name, city, lat, lng) VALUES (?,?,?,?,?)').run(req.co.id, need(req.body.name, 'اكتب اسم المستودع', 80), city, lat, lng);
    res.json({ ok: true });
  });

  app.patch('/api/warehouses/:id', auth('admin'), (req, res) => {
    const w = own(req, 'warehouses', req.params.id), l = coords(req.body);
    q('UPDATE warehouses SET name = ?, lat = COALESCE(?, lat), lng = COALESCE(?, lng) WHERE id = ?').run(need(req.body?.name, 'اكتب اسم المستودع', 80), l.lat, l.lng, w.id);
    res.json({ ok: true });
  });

  // ---------- التقارير ----------
  app.get('/api/reports', auth(...STAFF), (req, res) => {
    const co = req.co, t = today(co), days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30, from = dayStart(co, addDays(t, 1 - days));
    const per = (key, join) => q(`SELECT ${key} name, SUM(s.stage='delivered') delivered, SUM(s.stage='returned') returned, COALESCE(SUM(CASE WHEN s.stage='delivered' THEN s.price + s.cod_fee ELSE s.return_fee END),0) revenue
      FROM shipments s ${join} WHERE s.company_id = ? AND s.stage IN ('delivered','returned') AND s.closed_at >= ? GROUP BY ${key} ORDER BY delivered DESC LIMIT 20`).all(co.id, from);
    const trips = q(`SELECT t.id, t.code, t.from_city, t.to_city, t.partner_cost + COALESCE((SELECT SUM(amount) FROM trip_expenses e WHERE e.trip_id = t.id),0) cost,
      COALESCE((SELECT SUM(price) FROM shipments s WHERE s.id IN (SELECT shipment_id FROM events e WHERE e.company_id = t.company_id AND e.kind = 'loaded' AND e.note = t.code) AND s.stage <> 'cancelled'),0) revenue
      FROM trips t WHERE t.company_id = ? AND t.status IN ('done','road') AND t.departed_at >= ? ORDER BY t.id DESC LIMIT 30`).all(co.id, from);
    const total = q("SELECT SUM(stage='delivered') delivered, SUM(stage='returned') returned, COALESCE(SUM(CASE WHEN stage='delivered' THEN price + cod_fee ELSE return_fee END),0) revenue, COALESCE(SUM(collected),0) cod, AVG(rating) rating, COUNT(rating) ratings FROM shipments WHERE company_id = ? AND stage IN ('delivered','returned') AND closed_at >= ?").get(co.id, from);
    const first = q("SELECT COUNT(*) n FROM shipments WHERE company_id = ? AND stage = 'delivered' AND closed_at >= ? AND attempts = 0").get(co.id, from).n;
    res.json({ days, total: { ...total, delivered: total.delivered || 0, returned: total.returned || 0, first }, clients: per('c.name', 'JOIN clients c ON c.id = s.client_id'), couriers: per('u.name', 'JOIN users u ON u.id = s.courier_id'), cities: per('s.to_city', ''),
      reasons: q('SELECT reason, COUNT(*) n, SUM(suspicious) suspicious FROM attempts WHERE company_id = ? AND at >= ? GROUP BY reason ORDER BY n DESC').all(co.id, from), trips });
  });

  // ---------- صفحة التتبع العامة ----------
  function tracked(req) {
    throttle(`track:${req.ip}`, 300);
    const s = q(`${SHIP} WHERE s.track = ?`).get(String(req.params.token));
    if (!s) throw new HttpError(404, 'رابط التتبع غير صحيح');
    return { s, co: q('SELECT * FROM companies WHERE id = ?').get(s.company_id) };
  }
  const OPEN = ['source', 'road', 'warehouse', 'courier'];
  app.get('/api/track/:token', (req, res) => {
    const { s, co } = tracked(req), u = s.stage === 'courier' ? q('SELECT name, phone, lat, lng, loc_at FROM users WHERE id = ?').get(s.courier_id) : null;
    const ahead = u && !s.flag ? q("SELECT COUNT(*) n FROM shipments WHERE courier_id = ? AND stage = 'courier' AND flag IS NULL AND stop_no < ?").get(s.courier_id, s.stop_no || 0).n : null;
    // المستلم يشوف المندوب لما يقرب منه فقط، حفاظاً على خصوصية باقي العملاء
    const lv = liveOf(co, s), live = lv && lv.state !== 'none' && lv.state !== 'offline' && (lv.kind === 'truck' || ahead <= 3) ? { kind: lv.kind, lat: lv.lat, lng: lv.lng, loc_at: lv.loc_at, dest: lv.dest, left: lv.left || null } : null;
    const last = q('SELECT id, reason, at, disputed FROM attempts WHERE shipment_id = ? ORDER BY id DESC LIMIT 1').get(s.id);
    res.json({
      company: co.name, company_phone: co.phone, country: co.country, currency: C.COUNTRIES[co.country].currency, today: today(co), next: C.workday(co, addDays(today(co), 1)), code: s.code, stage: s.stage, flag: s.flag, client: s.client, name: s.to_name.split(' ')[0],
      from_city: s.from_city, to_city: s.to_city, cod: s.cod, confirmed: s.confirmed, promised: s.promised, eta: s.stage === 'road' ? s.eta : null, live, city: cityXY(co, s.to_city), at: s.lat != null ? [s.lat, s.lng] : null, landmark: s.landmark, nat_address: s.nat_address, has_location: s.lat != null,
      otp: s.stage === 'courier' && co.require_otp ? s.otp : null, courier: u && { name: u.name.split(' ')[0], phone: u.phone, ahead }, attempt: last || null, rating: s.rating,
      events: q("SELECT kind, at FROM events WHERE shipment_id = ? AND kind IN ('created','confirmed','departed','arrived','received','assigned','failed','delivered','returned','rescheduled') ORDER BY id").all(s.id),
    });
  });
  app.post('/api/track/:token/:action', (req, res) => {
    const { s, co } = tracked(req), b = req.body || {};
    throttle(`trackpost:${s.id}`, 20);
    const act = req.params.action;
    if (act === 'rate') {
      if (s.stage !== 'delivered') throw bad('التقييم بعد التسليم');
      if (s.rating) throw bad('تم التقييم من قبل');
      const r = num(b.rating, { min: 1, max: 5, int: true, name: 'التقييم' });
      q('UPDATE shipments SET rating = ?, rating_note = ? WHERE id = ?').run(r, text(b.note, 300), s.id);
      if (r <= 2) addTicket(co, s, 'receiver', text(b.note, 300) || 'تقييم منخفض');
    } else if (act === 'complain') {
      addTicket(co, s, 'receiver', need(b.text, 'اكتب الشكوى', 500));
    } else if (!OPEN.includes(s.stage)) throw bad('الشحنة مقفولة');
    else if (act === 'confirm') {
      if (!s.confirmed) { q('UPDATE shipments SET confirmed = 1 WHERE id = ?').run(s.id); event(s, 'confirmed'); }
    } else if (act === 'reschedule') {
      const d = day(b.date), t = today(co);
      if (!d || d <= t || d > addDays(t, 14)) throw bad('اختر يوم من بكرة وحتى أسبوعين'); C.notOff(co, d);
      q('UPDATE shipments SET promised = ? WHERE id = ?').run(d, s.id); event(s, 'rescheduled', d);
    } else if (act === 'address') {
      const l = coords(b), nat = co.country === 'SA' && b.nat_address ? C.natAddress(b.nat_address) : s.nat_address;
      q('UPDATE shipments SET landmark = ?, nat_address = ?, lat = COALESCE(?, lat), lng = COALESCE(?, lng) WHERE id = ?').run(text(b.landmark, 160) || s.landmark, nat, l.lat, l.lng, s.id); event(s, 'edited');
    } else if (act === 'dispute') {
      const a = q('SELECT * FROM attempts WHERE shipment_id = ? ORDER BY id DESC LIMIT 1').get(s.id);
      if (!a || a.disputed) throw bad('لا توجد محاولة للاعتراض عليها');
      tx(() => { q('UPDATE attempts SET disputed = 1 WHERE id = ?').run(a.id); addTicket(co, s, 'receiver', 'العميل يقول إن المندوب لم يحضر'); event(s, 'disputed'); });
    } else throw new HttpError(404, 'غير موجود');
    res.json({ ok: true });
  });

  require('./easy')(app, { q, tx, id, auth, own, person, throttle, startSession, createShipment, receive, checkProof, couriers, balance, localDay, today, event, STAFF, DOCK });
  W(app, { q, tx, id, auth, own, person, checkProof, couriers, balance, today, dayStart, event, move, orderStops, SHIP, view, STAFF, DOCK, G });

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'غير موجود')));
  const pub = path.join(__dirname, 'public');
  app.get('/d/:token', (_req, res) => res.set('Referrer-Policy', 'no-referrer').sendFile(path.join(pub, 'index.html')));
  app.get('/o/:key', (_req, res) => res.sendFile(path.join(pub, 'order.html')));
  app.get('/t/:token', (_req, res) => res.sendFile(path.join(pub, 'track.html')));
  app.use(express.static(pub, { setHeaders: (res, f) => res.set('Cache-Control', /\.(woff2|jpg|png)$/.test(f) ? 'public, max-age=604800' : 'no-cache') }));
  app.use((err, _req, res, _next) => {
    const status = err.status || (err.type ? 400 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'حدث خطأ، حاول مرة أخرى' : err instanceof HttpError ? err.message : 'طلب غير صحيح' });
  });
  app.locals.gps = G;
  return app;
}

if (require.main === module) {
  const db = open();
  const app = createApp(db);
  if (process.env.DEMO === '1') require('./seed').keepFresh(db, app.locals.gps);
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`http://localhost:${port}`));
}
module.exports = { createApp };
