const express = require('express');
const path = require('node:path');
const QRCode = require('qrcode');
const { open } = require('./db');
const fs = require('node:fs');
const U = require('./util');
const C = require('./countries');
const words = require('./words');
const { make, METHODS, DEFAULTS } = require('./core');
const makeReports = require('./reports');
const { HttpError, bad, dayOf, addDays, need, text, num, money, phone, day } = U;

const ROLES = { owner: 'صاحب المحجر', accountant: 'المحاسب', gate: 'أمين الميزان', guard: 'حارس البوابة', supervisor: 'مشرف الموقع' };
const OFFICE = ['owner', 'accountant'];
const TILES = ['meter', 'money', 'debts', 'alerts', 'stock', 'trend', 'last', 'cash'];

function createApp(db = open(), opts = {}) {
  const demo = opts.demo ?? process.env.DEMO === '1';
  const signup = opts.signup ?? (!demo && process.env.SIGNUP !== '0');
  const K = make(db), R = makeReports(K), { q, tx } = K;
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
    if (req.path.startsWith('/api')) res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  const cookie = (req) => /(?:^|;\s*)qsid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
  function start(res, uid) {
    const t = U.crypto.randomBytes(32).toString('hex');
    q('DELETE FROM sessions WHERE expires_at < ?').run(K.now());
    q('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').run(U.sha(t), uid, new Date(Date.now() + 30 * 864e5).toISOString());
    res.setHeader('Set-Cookie', `qsid=${t}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${30 * 86400}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  }
  const hits = new Map();
  function throttle(key, max = 10) {
    const t = Date.now(), a = hits.get(key);
    if (hits.size > 5000) hits.clear();
    if (a && t - a.first < 15 * 60e3) { if (a.n >= max) throw new HttpError(429, 'محاولات كتير، جرّب بعد ربع ساعة'); a.n++; } else hits.set(key, { first: t, n: 1 });
  }
  app.use('/api', (req, _res, next) => {
    if (req.method !== 'GET' && !req.is('application/json')) return next(bad('طلب غير صحيح'));
    const t = cookie(req);
    if (t) {
      const u = q('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1').get(U.sha(t), K.now());
      if (u) { req.user = u; req.co = q('SELECT * FROM companies WHERE id=?').get(u.company_id); C.within(req.co.country, () => K.accrueRent(req.co)); }
    }
    // التوقيت والمصطلحات بتاعة دولة المحجر طول الطلب
    C.within(req.co?.country || req.body?.country, next);
  });
  const can = (...roles) => (req, _res, next) => next(!req.user ? new HttpError(401, 'سجّل الدخول الأول') : roles.length && !roles.includes(req.user.role) ? new HttpError(403, 'مش من صلاحيتك') : undefined);
  const office = can(...OFFICE), owner = can('owner');
  const get = (p, a, f) => app.get(`/api${p}`, a, (req, res) => { const r = f(req, res); if (r !== undefined) res.json(r); });
  const send = (m) => (p, a, f) => app[m](`/api${p}`, a, (req, res) => { const r = f(req, res); if (!res.headersSent) res.json(r ?? { ok: true }); });
  const postR = send('post'), putR = send('put');
  const range = (req, back = 0) => { const today = dayOf(), to = day(req.query.to, 'إلى', today), from = day(req.query.from, 'من', addDays(to, -back)); if (from > to) throw bad('التاريخ من بعد إلى'); return [from, to]; };

  // ---------- الدخول ----------
  app.get('/api/public', (_q, res) => res.json({ demo, signup }));
  app.post('/api/login', (req, res) => {
    const login = String(req.body.login || '').trim().toLowerCase(); throttle(`ip:${req.ip}`, 40); throttle(`login:${login}`);
    const u = q('SELECT * FROM users WHERE login=? AND active=1').get(login);
    if (!u || !U.checkPass(String(req.body.password || ''), u.pass)) throw new HttpError(401, 'اسم الدخول أو كلمة السر غلط');
    hits.delete(`login:${login}`); start(res, u.id); res.json({ ok: true });
  });
  app.post('/api/demo-login', (req, res) => {
    if (!demo) throw new HttpError(404, 'مش موجود');
    const u = q('SELECT u.id FROM users u JOIN companies c ON c.id=u.company_id WHERE c.demo=1 AND u.role=? AND c.country=?').get(String(req.body.role), C.code()); if (!u) throw bad('اختار دور');
    start(res, u.id); res.json({ ok: true });
  });
  app.post('/api/logout', (req, res) => { const t = cookie(req); if (t) q('DELETE FROM sessions WHERE token_hash=?').run(U.sha(t)); res.setHeader('Set-Cookie', 'qsid=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict'); res.json({ ok: true }); });
  const newUser = (co, b) => {
    const name = need(b.name, 'الاسم', 60), login = need(b.login, 'اسم الدخول', 60).toLowerCase(), pass = String(b.password || '');
    if (!ROLES[b.role]) throw bad('اختار الدور'); if (pass.length < 8) throw bad('كلمة السر 8 حروف على الأقل');
    if (q('SELECT 1 FROM users WHERE login=?').get(login)) throw bad('اسم الدخول مستخدم');
    return K.id(q('INSERT INTO users (company_id,name,login,pass,role) VALUES (?,?,?,?,?)').run(co.id, name, login, U.hashPass(pass), b.role));
  };
  app.post('/api/signup', (req, res) => {
    if (!signup) throw new HttpError(403, 'التسجيل مقفول'); throttle(`signup:${req.ip}`, 5);
    const uid = tx(() => {
      const co = K.createCompany({ name: need(req.body.quarry, 'اسم المحجر', 80), governorate: text(req.body.governorate, 60), country: C.code() });
      for (const [n, price, gov, den, vat, col] of C.COUNTRIES[co.country].materials) q('INSERT INTO materials (company_id,name,price,gov_price,density,vat,color) VALUES (?,?,?,?,?,?,?)').run(co.id, n, price * 100, Math.round(gov * 100), den, vat, col);
      return newUser(co, { ...req.body, role: 'owner' });
    });
    start(res, uid); res.json({ ok: true });
  });

  // ---------- بيانات البداية حسب الدور ----------
  const mats = (co, all) => q(`SELECT * FROM materials WHERE company_id=? ${all ? '' : 'AND active=1'} ORDER BY id`).all(co.id);
  get('/boot', can(), (req) => {
    const { co, user } = req, isOffice = OFFICE.includes(user.role), sells = isOffice || user.role === 'gate', s = K.settings(co);
    const out = { user: { id: user.id, name: user.name, role: user.role, role_name: U.tr(ROLES[user.role]) }, company: { name: co.name, country: co.country, governorate: co.governorate, logo: co.logo, demo: !!co.demo, lock_day: co.lock_day, settings: isOffice ? s : { accent: s.accent, slip_footer: s.slip_footer, slip_prefix: s.slip_prefix, scale_baud: s.scale_baud, licence_no: s.licence_no, vat_no: s.vat_no, cr_no: s.cr_no, address: s.address } }, today: dayOf(), roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, U.tr(v)])) };
    if (isOffice && co.country === 'SA') out.ores = C.ORES;
    out.materials = mats(co).map((m) => (sells ? m : { id: m.id, name: m.name, unit: m.unit, color: m.color }));
    if (sells) {
      out.customers = q('SELECT c.id, c.name, c.phone, c.credit_limit, (SELECT COALESCE(SUM(debit-credit),0) FROM lines l WHERE l.company_id=c.company_id AND l.account=\'1200\' AND l.party=\'customer\' AND l.party_id=c.id) balance FROM customers c WHERE c.company_id=? AND c.active=1 ORDER BY c.name').all(co.id).map((c) => ({ id: c.id, name: c.name, phone: isOffice ? c.phone : undefined, left: c.credit_limit - c.balance }));
      out.prices = q('SELECT p.* FROM customer_prices p JOIN customers c ON c.id=p.customer_id WHERE c.company_id=?').all(co.id);
      out.orders = q("SELECT o.*, o.qty-(SELECT COALESCE(SUM(qty),0) FROM tickets t WHERE t.order_id=o.id AND t.status='ok') AS [left] FROM orders o WHERE o.company_id=? AND o.status='open'").all(co.id);
      out.trucks = q('SELECT plate, plate_key, driver, tare, customer_id FROM trucks WHERE company_id=? ORDER BY last_at DESC LIMIT 400').all(co.id);
    }
    if (isOffice || user.role === 'supervisor') { out.equipment = q('SELECT id,name,active FROM equipment WHERE company_id=? AND active=1 ORDER BY id').all(co.id); }
    if (isOffice) { out.suppliers = q('SELECT id,name FROM suppliers WHERE company_id=? AND active=1 ORDER BY name').all(co.id); out.workers = q('SELECT id,name FROM workers WHERE company_id=? AND active=1 ORDER BY name').all(co.id); out.accounts = R.accounts(co); }
    return out;
  });
  get('/home', office, (req) => R.home(req.co, ...range(req)));
  get('/trend', office, (req) => R.trend(req.co, num(req.query.days, 'الأيام', { def: 30, min: 7, max: 366, dp: 0 })));
  postR('/alerts/dismiss', office, (req) => { q('INSERT OR IGNORE INTO dismissed (company_id,key,at) VALUES (?,?,?)').run(req.co.id, need(req.body.key, 'التنبيه', 80), K.now()); });

  // ---------- البونات ----------
  const TICKET = "SELECT t.*, m.name material, COALESCE(c.name,t.buyer,'عميل نقدي') customer, c.tax_no customer_tax, c.address customer_address, u.name user FROM tickets t JOIN materials m ON m.id=t.material_id LEFT JOIN customers c ON c.id=t.customer_id LEFT JOIN users u ON u.id=t.user_id";
  // أمين الميزان ما بيشوفش حق الدولة ولا المكسب
  const tview = (req, t) => { const v = { ...t }; if (!OFFICE.includes(req.user.role)) { delete v.gov; delete v.flags; } return v; };
  function ticketRows(req) {
    let [from, to] = range(req); if (req.user.role === 'gate') from = to = dayOf();
    const w = ['t.company_id=?', 't.day BETWEEN ? AND ?'], a = [req.co.id, from, to];
    if (req.query.material) { w.push('t.material_id=?'); a.push(Number(req.query.material)); }
    if (req.query.customer) { w.push('t.customer_id=?'); a.push(Number(req.query.customer)); }
    if (['cash', 'bank', 'wallet', 'credit'].includes(req.query.pay)) { w.push('t.pay=?'); a.push(req.query.pay); }
    if (['ok', 'void'].includes(req.query.status)) { w.push('t.status=?'); a.push(req.query.status); }
    const s = text(req.query.q, 60);
    if (s) { w.push('(t.no=? OR instr(t.plate_key,?) OR instr(COALESCE(c.name,t.buyer,\'\'),?) OR instr(COALESCE(t.driver,\'\'),?))'); a.push(Number(U.latin(s)) || -1, U.plateKey(s), s, s); }
    return { where: w.join(' AND '), args: a };
  }
  get('/tickets', can(...OFFICE, 'gate'), (req) => {
    const { where, args } = ticketRows(req), page = num(req.query.page, 'الصفحة', { def: 0, max: 1e5, dp: 0 });
    return { rows: q(`${TICKET} WHERE ${where} ORDER BY t.at DESC, t.id DESC LIMIT 100 OFFSET ${page * 100}`).all(...args).map((t) => tview(req, t)),
      sum: q(`SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN t.status='ok' THEN t.m3 END),0) m3, COALESCE(SUM(CASE WHEN t.status='ok' THEN t.total END),0) total, COALESCE(SUM(CASE WHEN t.status='ok' THEN t.paid END),0) paid, COALESCE(SUM(CASE WHEN t.status='ok' AND t.pay='cash' THEN t.paid END),0) cash, COALESCE(SUM(t.status='void'),0) voided FROM tickets t LEFT JOIN customers c ON c.id=t.customer_id WHERE ${where}`).get(...args) };
  });
  postR('/tickets', can(...OFFICE, 'gate'), (req) => { const t = K.addTicket(req.co, req.user, req.body || {}); return tview(req, q(`${TICKET} WHERE t.id=?`).get(t.id)); });
  const slipUrl = (req, t) => `${req.protocol}://${req.get('host')}/b/${t.token}`;
  app.get('/api/tickets/:id', can(...OFFICE, 'gate'), async (req, res, next) => {
    try {
      const t = K.own(req.co, 'tickets', req.params.id), v = tview(req, q(`${TICKET} WHERE t.id=?`).get(t.id));
      if (req.user.role === 'gate' && t.day !== dayOf()) throw new HttpError(403, 'مش من صلاحيتك');
      v.photo = q('SELECT data FROM ticket_photos WHERE ticket_id=?').get(t.id)?.data; v.url = slipUrl(req, t);
      v.qr = await QRCode.toDataURL(v.url, { margin: 0, width: 260 });
      const s = K.settings(req.co);
      if (req.co.country === 'SA' && s.vat_no && t.vat && t.status === 'ok') v.tax_qr = await QRCode.toDataURL(C.zatcaQr({ seller: req.co.name, vat_no: s.vat_no, at: t.at, total: t.total, vat: t.vat }), { margin: 0, width: 300 });
      res.json(v);
    } catch (e) { next(e); }
  });
  postR('/tickets/:id/void', office, (req) => K.voidTicket(req.co, req.user, req.params.id, req.body.reason));
  get('/exits', can(...OFFICE, 'gate', 'guard'), (req) => R.exits(req.co, ...(req.user.role === 'guard' || req.user.role === 'gate' ? [dayOf(), dayOf()] : range(req))));
  postR('/exits', can(...OFFICE, 'guard'), (req) => {
    const p = need(req.body.plate, 'نمرة العربية', 24), last = q('SELECT * FROM exits WHERE company_id=? AND plate_key=? ORDER BY id DESC LIMIT 1').get(req.co.id, U.plateKey(p));
    if (last && Date.now() - Date.parse(last.at) < 120e3) throw bad('العربية دي اتسجلت من شوية');
    q('INSERT INTO exits (company_id,day,at,plate,plate_key,user_id) VALUES (?,?,?,?,?,?)').run(req.co.id, dayOf(), K.now(), p, U.plateKey(p), req.user.id);
    return { ticket: R.exits(req.co, dayOf(), dayOf())[0]?.ticket ?? null };
  });

  // ---------- العملاء ----------
  // الرقم الضريبي السعودي 15 رقم، أوله وآخره 3
  const taxNo = (v) => { const s = U.latin(text(v, 30) || '').replace(/\s/g, ''); if (s && C.code() === 'SA' && !/^3\d{13}3$/.test(s)) throw bad('الرقم الضريبي 15 رقم، يبدأ وينتهي بـ 3'); return s || null; };
  const custFields = (b) => [need(b.name, 'اسم العميل', 80), phone(b.phone), taxNo(b.tax_no), text(b.address, 160), money(b.credit_limit, 'حد الآجل', { def: 0 }) || 0, num(b.terms_days, 'مهلة السداد', { def: 0, max: 365, dp: 0 }), text(b.notes, 300)];
  get('/customers', office, (req) => R.aging(req.co));
  postR('/customers', office, (req) => tx(() => {
    const f = custFields(req.body), cid = K.id(q('INSERT INTO customers (company_id,name,phone,tax_no,address,credit_limit,terms_days,notes,token) VALUES (?,?,?,?,?,?,?,?,?)').run(req.co.id, ...f, U.token()));
    K.opening(req.co, req.user, [['1200', money(req.body.opening, 'رصيد أول المدة', { def: 0, min: -1e9 }) || 0, 'customer', cid]]); return { id: cid };
  }));
  putR('/customers/:id', office, (req) => { const c = K.own(req.co, 'customers', req.params.id); q('UPDATE customers SET name=?,phone=?,tax_no=?,address=?,credit_limit=?,terms_days=?,notes=?,active=? WHERE id=?').run(...custFields(req.body), req.body.active === false ? 0 : 1, c.id); });
  get('/customers/:id', office, (req) => {
    const c = K.own(req.co, 'customers', req.params.id), [from, to] = range(req, 60);
    return { customer: R.aging(req.co).find((x) => x.id === c.id), from, to, statement: R.party(req.co, 'customer', '1200', c.id, from, to), url: `${req.protocol}://${req.get('host')}/k/${c.token}`,
      prices: mats(req.co).map((m) => ({ id: m.id, name: m.name, unit: m.unit, list: m.price, price: q('SELECT price FROM customer_prices WHERE customer_id=? AND material_id=?').get(c.id, m.id)?.price ?? null })),
      orders: q("SELECT o.*, m.name material, m.unit, (SELECT COALESCE(SUM(qty),0) FROM tickets t WHERE t.order_id=o.id AND t.status='ok') done FROM orders o JOIN materials m ON m.id=o.material_id WHERE o.customer_id=? ORDER BY o.id DESC").all(c.id) };
  });
  putR('/customers/:id/prices', office, (req) => tx(() => {
    const c = K.own(req.co, 'customers', req.params.id);
    for (const [mid, v] of Object.entries(req.body.prices || {})) { const m = K.own(req.co, 'materials', mid); if (v === '' || v === null) q('DELETE FROM customer_prices WHERE customer_id=? AND material_id=?').run(c.id, m.id); else q('INSERT INTO customer_prices VALUES (?,?,?) ON CONFLICT (customer_id,material_id) DO UPDATE SET price=excluded.price').run(c.id, m.id, money(v, 'السعر', { min: 0.01 })); }
    K.log(req.co, req.user, `عدّل أسعار ${c.name}`);
  }));
  postR('/customers/:id/link', office, (req) => { const c = K.own(req.co, 'customers', req.params.id); q('UPDATE customers SET token=? WHERE id=?').run(U.token(), c.id); });
  postR('/orders', office, (req) => { const c = K.active(req.co, 'customers', req.body.customer_id), m = K.active(req.co, 'materials', req.body.material_id); return { id: K.id(q('INSERT INTO orders (company_id,customer_id,material_id,qty,price,note,at) VALUES (?,?,?,?,?,?,?)').run(req.co.id, c.id, m.id, num(req.body.qty, 'الكمية', { min: 0.01, max: 1e7 }), money(req.body.price, 'السعر', { min: 0.01 }), text(req.body.note, 200), K.now())) }; });
  postR('/orders/:id/close', office, (req) => { q("UPDATE orders SET status='closed' WHERE id=?").run(K.own(req.co, 'orders', req.params.id).id); });

  // ---------- الخزنة ----------
  get('/cash', office, (req) => {
    const [from, to] = range(req), co = req.co, acc = METHODS[req.query.method] || '1100', open = K.sum(co, acc, { to: addDays(from, -1) }); let b = open;
    return { open, balances: Object.fromEntries(Object.entries(METHODS).map(([k, a]) => [k, K.sum(co, a)])),
      rows: q('SELECT l.debit,l.credit,l.day,e.memo,e.at,e.ref,e.ref_id,e.reverses,CASE WHEN e.ref=\'voucher\' THEN (SELECT status FROM vouchers v WHERE v.id=e.ref_id) WHEN e.ref=\'purchase\' THEN (SELECT status FROM purchases p WHERE p.id=e.ref_id) END status FROM lines l JOIN entries e ON e.id=l.entry_id WHERE l.company_id=? AND l.account=? AND l.day BETWEEN ? AND ? ORDER BY l.day,l.id').all(co.id, acc, from, to).map((r) => { b += r.debit - r.credit; return { ...r, balance: b }; }).reverse(),
      close: b, closes: q('SELECT c.*,u.name user FROM cash_closes c LEFT JOIN users u ON u.id=c.user_id WHERE c.company_id=? ORDER BY c.id DESC LIMIT 15').all(co.id) };
  });
  postR('/cash/close', office, (req) => tx(() => {
    const co = req.co, exp = K.sum(co, '1100'), counted = money(req.body.counted, 'المبلغ المعدود'), diff = counted - exp;
    const cid = K.id(q('INSERT INTO cash_closes (company_id,day,at,expected,counted,note,user_id) VALUES (?,?,?,?,?,?,?)').run(co.id, dayOf(), K.now(), exp, counted, text(req.body.note, 200), req.user.id));
    if (diff) K.post(co, { day: dayOf(), memo: diff < 0 ? 'عجز في جرد الخزنة' : 'زيادة في جرد الخزنة', ref: 'close', refId: cid, user: req.user }, diff > 0 ? [['1100', diff, 0], ['5900', 0, diff]] : [['5900', -diff, 0], ['1100', 0, -diff]]);
    return { diff };
  }));
  postR('/vouchers', office, (req) => K.addVoucher(req.co, req.user, req.body || {}));
  postR('/vouchers/:id/void', office, (req) => K.voidDoc(req.co, req.user, 'vouchers', 'voucher', req.params.id, req.body.reason));
  get('/purchases', office, (req) => { const [from, to] = range(req, 30); return { rows: q('SELECT p.*, s.name supplier, a.name account_name, e.name equipment FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN equipment e ON e.id=p.equipment_id JOIN accounts a ON a.company_id=p.company_id AND a.code=p.account WHERE p.company_id=? AND p.day BETWEEN ? AND ? ORDER BY p.day DESC,p.id DESC LIMIT 500').all(req.co.id, from, to), suppliers: q("SELECT s.*, (SELECT COALESCE(SUM(credit-debit),0) FROM lines l WHERE l.company_id=s.company_id AND l.account='2100' AND l.party='supplier' AND l.party_id=s.id) balance FROM suppliers s WHERE s.company_id=? ORDER BY balance DESC").all(req.co.id) }; });
  postR('/purchases', office, (req) => K.addPurchase(req.co, req.user, req.body || {}));
  postR('/purchases/:id/void', office, (req) => K.voidDoc(req.co, req.user, 'purchases', 'purchase', req.params.id, req.body.reason));
  postR('/suppliers', office, (req) => tx(() => { const sid = K.id(q('INSERT INTO suppliers (company_id,name,phone,kind) VALUES (?,?,?,?)').run(req.co.id, need(req.body.name, 'اسم المورد', 80), phone(req.body.phone), text(req.body.kind, 40))); K.opening(req.co, req.user, [['2100', -(money(req.body.opening, 'الرصيد', { def: 0 }) || 0), 'supplier', sid]]); return { id: sid }; }));
  putR('/suppliers/:id', office, (req) => { const s = K.own(req.co, 'suppliers', req.params.id); q('UPDATE suppliers SET name=?,phone=?,kind=?,active=? WHERE id=?').run(need(req.body.name, 'الاسم', 80), phone(req.body.phone), text(req.body.kind, 40), req.body.active === false ? 0 : 1, s.id); });
  get('/suppliers/:id', office, (req) => { const s = K.own(req.co, 'suppliers', req.params.id), [from, to] = range(req, 60); return { supplier: s, from, to, statement: R.party(req.co, 'supplier', '2100', s.id, from, to) }; });

  // ---------- المعدات والسولار ----------
  const site = can(...OFFICE, 'supervisor');
  const noCost = (req, r) => { if (!OFFICE.includes(req.user.role)) for (const k of ['fuel_cost', 'rent_cost', 'repair_cost', 'hour_rate']) delete r[k]; return r; };
  get('/equipment', site, (req) => { const [from, to] = range(req, 6); return { from, to, rows: R.equipment(req.co, from, to).map((r) => noCost(req, r)), liters: K.litersNow(req.co), value: OFFICE.includes(req.user.role) ? K.sum(req.co, '1400') : undefined, logs: q("SELECT l.*, e.name, e.normal_lph FROM equipment_logs l JOIN equipment e ON e.id=l.equipment_id WHERE l.company_id=? AND l.day BETWEEN ? AND ? ORDER BY l.day DESC,l.id DESC LIMIT 200").all(req.co.id, from, to).map((r) => noCost(req, r)) }; });
  const eqFields = (req) => { const b = req.body, sup = b.supplier_id ? K.own(req.co, 'suppliers', b.supplier_id).id : null, rate = money(b.hour_rate, 'سعر الساعة', { def: 0 }) || 0; if (rate && !sup) throw bad('اختار مورد الإيجار'); return [need(b.name, 'اسم المعدة', 60), text(b.kind, 40), sup, rate, num(b.normal_lph, 'المعتاد', { def: null, max: 500 }), num(b.service_every, 'الصيانة كل', { def: null, max: 10000 }), day(b.paper_until, 'انتهاء الورق', null)]; };
  postR('/equipment', office, (req) => ({ id: K.id(q('INSERT INTO equipment (company_id,name,kind,supplier_id,hour_rate,normal_lph,service_every,paper_until) VALUES (?,?,?,?,?,?,?,?)').run(req.co.id, ...eqFields(req))) }));
  putR('/equipment/:id', office, (req) => { const e = K.own(req.co, 'equipment', req.params.id); q('UPDATE equipment SET name=?,kind=?,supplier_id=?,hour_rate=?,normal_lph=?,service_every=?,paper_until=?,active=? WHERE id=?').run(...eqFields(req), req.body.active === false ? 0 : 1, e.id); });
  postR('/equipment/:id/serviced', site, (req) => { const e = K.own(req.co, 'equipment', req.params.id); q("UPDATE equipment SET serviced_at_hours=(SELECT COALESCE(SUM(hours),0) FROM equipment_logs WHERE equipment_id=? AND status='ok') WHERE id=?").run(e.id, e.id); });
  postR('/logs', site, (req) => noCost(req, K.addLog(req.co, req.user, req.body || {})));
  postR('/logs/:id/void', office, (req) => K.voidDoc(req.co, req.user, 'equipment_logs', 'log', req.params.id, req.body.reason));

  // ---------- العمال ----------
  get('/workers', site, (req) => {
    const d = day(req.query.day, 'اليوم', dayOf()), of = OFFICE.includes(req.user.role), m = `${d.slice(0, 7)}-01`;
    return { day: d, rows: q(`SELECT w.*, a.part, a.extra, (SELECT COALESCE(SUM(part),0) FROM attendance x WHERE x.worker_id=w.id AND x.day BETWEEN ? AND ?) month_days, (SELECT COALESCE(SUM(credit-debit),0) FROM lines l WHERE l.company_id=w.company_id AND l.account='2300' AND l.party='worker' AND l.party_id=w.id) balance
      FROM workers w LEFT JOIN attendance a ON a.worker_id=w.id AND a.day=? WHERE w.company_id=? ORDER BY w.active DESC, w.id`).all(m, d, d, req.co.id).map((w) => { if (!of) { delete w.day_rate; delete w.balance; delete w.extra; } return w; }) };
  });
  postR('/workers', office, (req) => ({ id: K.id(q('INSERT INTO workers (company_id,name,job,phone,day_rate) VALUES (?,?,?,?,?)').run(req.co.id, need(req.body.name, 'اسم العامل', 60), text(req.body.job, 40), phone(req.body.phone), money(req.body.day_rate, 'اليومية'))) }));
  putR('/workers/:id', office, (req) => { const w = K.own(req.co, 'workers', req.params.id); q('UPDATE workers SET name=?,job=?,phone=?,day_rate=?,active=? WHERE id=?').run(need(req.body.name, 'الاسم', 60), text(req.body.job, 40), phone(req.body.phone), money(req.body.day_rate, 'اليومية'), req.body.active === false ? 0 : 1, w.id); });
  postR('/attendance', site, (req) => {
    let rows = req.body.rows;
    // المشرف بيسجل الحضور بس، والإضافي من المكتب
    if (req.user.role === 'supervisor' && Array.isArray(rows)) rows = rows.map((r) => ({ worker_id: r.worker_id, part: r.part, extra: (q('SELECT extra FROM attendance WHERE worker_id=? AND day=? AND company_id=?').get(Number(r.worker_id), day(req.body.day, 'اليوم', dayOf()), req.co.id)?.extra || 0) / 100 }));
    K.setAttendance(req.co, req.user, req.body.day, rows);
  });
  get('/workers/:id', office, (req) => { const w = K.own(req.co, 'workers', req.params.id), [from, to] = range(req, 60); return { worker: w, from, to, statement: R.party(req.co, 'worker', '2300', w.id, from, to) }; });

  // ---------- التشوينات وحق الدولة ----------
  get('/stock', site, (req) => ({ rows: R.stock(req.co), moves: q('SELECT s.*, m.name material, u.name user FROM stock_moves s JOIN materials m ON m.id=s.material_id LEFT JOIN users u ON u.id=s.user_id WHERE s.company_id=? ORDER BY s.day DESC,s.id DESC LIMIT 60').all(req.co.id) }));
  postR('/stock', site, (req) => { if (req.body.kind !== 'production' && !OFFICE.includes(req.user.role)) throw new HttpError(403, 'الجرد من المكتب'); return K.addMove(req.co, req.user, req.body || {}); });
  get('/gov', office, (req) => R.gov(req.co));
  // لو السنة خلصت والمنقول أقل من الحد الأدنى للرخصة، الفرق بيتسجل مرة واحدة
  postR('/gov/topup', office, (req) => tx(() => {
    const y = R.gov(req.co).quarters.find((x) => x.key === String(req.body.year)); if (!y || !y.over) throw bad('السنة لسه ما خلصتش');
    if (!y.gap || y.topped) throw bad('مفيش فرق على السنة دي');
    K.post(req.co, { day: dayOf(), memo: `فرق الحد الأدنى للمقابل المالي عن سنة ${y.key}`, ref: 'govmin', refId: Number(y.key), user: req.user }, [['5500', y.gap, 0], ['2200', 0, y.gap]]); K.log(req.co, req.user, `سجّل فرق الحد الأدنى عن سنة ${y.key}`);
  }));

  // ---------- الحسابات ----------
  get('/journal', office, (req) => {
    const [from, to] = range(req, 7), a = req.query.account ? String(req.query.account) : null, page = num(req.query.page, 'الصفحة', { def: 0, max: 1e5, dp: 0 });
    if (a) { const open = K.sum(req.co, a, { to: addDays(from, -1) }); let b = open; const rows = q('SELECT l.day,l.debit,l.credit,e.memo,e.id FROM lines l JOIN entries e ON e.id=l.entry_id WHERE l.company_id=? AND l.account=? AND l.day BETWEEN ? AND ? ORDER BY l.day,l.id').all(req.co.id, a, from, to).map((r) => { b += r.debit - r.credit; return { ...r, balance: b }; }); return { open, close: b, total: rows.length, rows: rows.slice(-1000) }; }
    const es = q(`SELECT e.*, u.name user FROM entries e LEFT JOIN users u ON u.id=e.user_id WHERE e.company_id=? AND e.day BETWEEN ? AND ? ORDER BY e.day DESC,e.id DESC LIMIT 60 OFFSET ${page * 60}`).all(req.co.id, from, to);
    return { entries: es.map((e) => ({ ...e, lines: q('SELECT l.account,a.name,l.debit,l.credit FROM lines l JOIN accounts a ON a.company_id=l.company_id AND a.code=l.account WHERE l.entry_id=? ORDER BY l.id').all(e.id) })), total: q('SELECT COUNT(*) n FROM entries WHERE company_id=? AND day BETWEEN ? AND ?').get(req.co.id, from, to).n };
  });
  postR('/journal', office, (req) => tx(() => {
    const ls = req.body.lines; if (!Array.isArray(ls) || ls.length < 2 || ls.length > 40) throw bad('القيد محتاج سطرين على الأقل');
    const rows = ls.map((l) => { const a = q('SELECT * FROM accounts WHERE company_id=? AND code=?').get(req.co.id, String(l.account)); if (!a) throw bad('اختار الحساب'); if (['1200', '2100', '2300', '1400'].includes(a.code)) throw bad(`${a.name}: بيتعدل من شاشته، مش من قيد يدوي`); return [a.code, money(l.debit, 'مدين', { def: 0 }) || 0, money(l.credit, 'دائن', { def: 0 }) || 0]; });
    if (rows.reduce((s, r) => s + r[1] - r[2], 0) !== 0) throw bad('القيد مش متوازن'); if (!rows.some((r) => r[1])) throw bad('اكتب المبالغ');
    K.post(req.co, { day: day(req.body.day, 'التاريخ', dayOf()), memo: need(req.body.memo, 'البيان', 200), ref: 'manual', user: req.user }, rows); K.log(req.co, req.user, `كتب قيد يدوي: ${text(req.body.memo, 100)}`);
  }));
  postR('/accounts', office, (req) => { const type = ['expense', 'income', 'asset', 'liability'].includes(req.body.type) ? req.body.type : 'expense', base = { asset: 1600, liability: 2500, income: 4300, expense: 6000 }[type]; const code = String(Math.max(base, ...q('SELECT code FROM accounts WHERE company_id=? AND system=0 AND type=?').all(req.co.id, type).map((r) => Number(r.code))) + 1); q('INSERT INTO accounts (company_id,code,name,type) VALUES (?,?,?,?)').run(req.co.id, code, need(req.body.name, 'اسم البند', 60), type); return { code }; });
  postR('/lock', owner, (req) => { const d = req.body.day ? day(req.body.day) : null; if (d && d >= dayOf()) throw bad('اقفل لحد امبارح بالكتير'); q('UPDATE companies SET lock_day=? WHERE id=?').run(d, req.co.id); K.log(req.co, req.user, d ? `قفل الحسابات لحد ${d}` : 'فتح قفل الحسابات'); });

  // ---------- التقارير ----------
  const TABLE = {
    pnl: (co, f, t) => { const p = R.pnl(co, f, t); return { cols: ['البند', 'المبلغ'], money: [1], rows: [...p.income.map((r) => [r.name, r.value]), ['إجمالي الإيرادات', p.income_total, 'b'], ...p.expense.map((r) => [r.name, r.value]), ['إجمالي المصاريف', p.expense_total, 'b'], [p.net < 0 ? 'صافي الخسارة' : 'صافي الربح', p.net, 'b']] }; },
    materials: (co, f, t) => ({ cols: ['الخامة', 'نقلات', 'متر', 'المبيعات', 'حق الدولة', 'نصيبها من المصاريف', 'الصافي', 'صافي المتر'], money: [3, 4, 5, 6, 7], rows: R.materials(co, f, t).filter((r) => r.trips).map((r) => [r.name, r.trips, r.m3, r.sales, r.gov, r.shared, r.net, r.per_m3]) }),
    quantities: (co, f, t) => ({ cols: ['الخامة', 'رصيد أول', 'المستخرج', 'المنقول', 'المنقول بالطن', 'عدد النقلات', 'فرق الجرد', 'رصيد آخر', 'المبيعات'], money: [8], rows: R.quantities(co, f, t).map((r) => [r.name, r.open, r.production, r.moved, r.tons, r.trips, r.adjust, r.close, r.sales]) }),
    vat: (co, f, t) => { const v = R.vat(co, f, t); return { cols: ['البند', 'المبلغ قبل الضريبة', 'الضريبة'], money: [1, 2], rows: [['مبيعات عليها ضريبة', v.sales.base, v.sales.vat], ['مبيعات من غير ضريبة', v.sales.zero, 0], ['مشتريات بفواتير ضريبية', v.purchases.base, v.purchases.vat], [v.net < 0 ? 'رصيد ضريبة ليك' : 'صافي الضريبة المستحقة', v.sales.base + v.sales.zero - v.purchases.base, Math.abs(v.net), 'b']] }; },
    aging: (co) => ({ cols: ['العميل', 'الرصيد', 'لسه ميعاده', '1 لـ 30 يوم', '31 لـ 60', 'أكتر من 60'], money: [1, 2, 3, 4, 5], rows: R.aging(co).filter((c) => c.balance).map((c) => [c.name, c.balance, ...c.buckets]) }),
    equipment: (co, f, t) => ({ cols: ['المعدة', 'ساعات', 'لترات', 'لتر في الساعة', 'المعتاد', 'سولار', 'إيجار', 'صيانة'], money: [5, 6, 7], rows: R.equipment(co, f, t).filter((e) => e.hours || e.liters || e.repair_cost).map((e) => [e.name, e.hours, e.liters, e.lph === null ? '' : Number(e.lph.toFixed(1)), e.normal_lph ?? '', e.fuel_cost, e.rent_cost, e.repair_cost]) }),
    customers: (co, f, t) => ({ cols: ['العميل', 'نقلات', 'متر', 'المشتريات', 'المدفوع وقتها'], money: [3, 4], rows: q("SELECT COALESCE(c.name,'عملاء نقدي') n, COUNT(*) k, SUM(t.m3) m, SUM(t.total) v, SUM(t.paid) p FROM tickets t LEFT JOIN customers c ON c.id=t.customer_id WHERE t.company_id=? AND t.status='ok' AND t.day BETWEEN ? AND ? GROUP BY t.customer_id ORDER BY v DESC").all(co.id, f, t).map((r) => [r.n, r.k, r.m, r.v, r.p]) }),
    trial: (co, f, t) => { const r = R.trial(co, t); return { cols: ['الكود', 'الحساب', 'مدين', 'دائن'], money: [2, 3], rows: [...r.map((x) => [x.code, x.name, x.debit, x.credit]), ['', 'الإجمالي', r.reduce((s, x) => s + x.debit, 0), r.reduce((s, x) => s + x.credit, 0), 'b']] }; },
    balance: (co, f, t) => { const b = R.balance(co, t); return { cols: ['البند', 'المبلغ'], money: [1], rows: [...b.assets.map((r) => [r.name, r.value]), ['إجمالي اللي نملكه', b.assets_total, 'b'], ...b.liabilities.map((r) => [r.name, r.value]), ...b.equity.map((r) => [r.name, r.value]), ['إجمالي الالتزامات وحقوق صاحب المحجر', b.other_total, 'b']] }; },
    tickets: (co, f, t) => ({ cols: ['رقم البون', 'اليوم', 'الخامة', 'العميل', 'النمرة', 'السواق', 'الوزن الصافي', 'الكمية', 'السعر', 'الإجمالي', 'المدفوع', 'الحالة'], money: [8, 9, 10], rows: q(`${TICKET} WHERE t.company_id=? AND t.day BETWEEN ? AND ? ORDER BY t.no`).all(co.id, f, t).map((r) => [r.no, r.day, r.material, r.customer, r.plate, r.driver || '', r.gross ? r.gross - r.tare : '', r.qty, r.price, r.total, r.paid, r.status === 'ok' ? 'سليم' : 'ملغي']) }),
  };
  get('/report/:name', office, (req, res) => {
    if (!Object.hasOwn(TABLE, req.params.name)) throw new HttpError(404, 'التقرير مش موجود');
    const [f, t] = range(req, 29), r = TABLE[req.params.name](req.co, f, t), n = r.cols.length;
    r.cols = r.cols.map(U.tr); if (req.params.name === 'vat') r.rows.forEach((x) => { x[0] = U.tr(x[0]); });
    if (req.query.csv !== '1') return { from: f, to: t, ...r, rows: r.rows.slice(0, 2000).map((x) => ({ c: x.slice(0, n), b: x[n] === 'b' })) };
    // الخلية النصية اللي تبدأ برمز معادلة بتتعطل عشان إكسل ما ينفذهاش
    const cell = (v, i) => { let s = typeof v === 'number' ? (r.money.includes(i) ? (v / 100).toFixed(2) : String(Number(v.toFixed(3)))) : String(v ?? ''); if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${req.params.name}-${f}-${t}.csv"` }).send('\ufeff' + [r.cols, ...r.rows].map((x) => x.slice(0, n).map(cell).join(',')).join('\r\n'));
  });

  // ---------- التخصيص ----------
  putR('/settings', owner, (req) => {
    const b = req.body || {}, s = K.settings(req.co), pct = (k, l) => (b[k] === undefined ? s[k] : num(b[k], l, { max: 100 }));
    const n = { ...s, royalty_pct: pct('royalty_pct', 'الإتاوة'), community_pct: pct('community_pct', 'المساهمة'), tare_tolerance_pct: pct('tare_tolerance_pct', 'فرق الوزن الفاضي'),
      area_m2: b.area_m2 === undefined ? s.area_m2 : num(b.area_m2, 'المساحة', { max: 1e9 }), rent_per_m2: b.rent_per_m2 === undefined ? s.rent_per_m2 : num(b.rent_per_m2, 'الإيجار', { max: 10000 }) };
    for (const k of ['licence_from', 'licence_until']) if (b[k] !== undefined) n[k] = b[k] ? day(b[k], 'تاريخ الرخصة') : '';
    if (b.vat_no !== undefined) n.vat_no = taxNo(b.vat_no) || '';
    if (b.ore !== undefined) { if (b.ore && !C.ORES.some((o) => o.key === b.ore)) throw bad('اختار خام الرخصة'); n.ore = b.ore || ''; }
    if (b.min_tons !== undefined) n.min_tons = num(b.min_tons, 'الحد الأدنى بالطن', { max: 1e9, def: 0 });
    if (b.rent_year !== undefined) n.rent_year = num(b.rent_year, 'الأجور السطحية', { max: 1e9, def: 0, dp: 2 });
    for (const k of ['licence_no', 'slip_footer', 'slip_prefix', 'cr_no', 'address']) if (b[k] !== undefined) n[k] = text(b[k], 160) || '';
    if (b.accent !== undefined) { if (!/^#[0-9a-fA-F]{6}$/.test(b.accent)) throw bad('اللون غير صحيح'); n.accent = b.accent; }
    if (b.tiles !== undefined) { if (!Array.isArray(b.tiles) || b.tiles.some((t) => !TILES.includes(t)) || new Set(b.tiles).size !== b.tiles.length) throw bad('ترتيب الصفحة غير صحيح'); n.tiles = b.tiles; }
    if (b.hidden !== undefined) { if (!Array.isArray(b.hidden) || b.hidden.length > 20) throw bad('القائمة غير صحيحة'); n.hidden = b.hidden.map((x) => String(x).slice(0, 20)); }
    if (b.scale_baud !== undefined) n.scale_baud = num(b.scale_baud, 'سرعة الميزان', { min: 300, max: 256000, dp: 0 });
    if (b.allow_below_price !== undefined) n.allow_below_price = !!b.allow_below_price;
    let logo = req.co.logo; if (b.logo !== undefined) { if (b.logo && (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(b.logo) || b.logo.length > 300000)) throw bad('اللوجو لازم صورة أصغر من 200 كيلو'); logo = b.logo || null; }
    q('UPDATE companies SET name=?, governorate=?, settings=?, logo=? WHERE id=?').run(b.name === undefined ? req.co.name : need(b.name, 'اسم المحجر', 80), b.governorate === undefined ? req.co.governorate : text(b.governorate, 60), JSON.stringify(n), logo, req.co.id);
    K.log(req.co, req.user, 'عدّل التخصيص');
  });
  const matFields = (b) => { if (!['m3', 'ton'].includes(b.unit)) throw bad('اختار الوحدة'); if (b.color && !/^#[0-9a-fA-F]{6}$/.test(b.color)) throw bad('اللون غير صحيح'); const p = money(b.price, 'السعر', { min: 0.01 }); if (C.code() === 'SA' && (b.gov_price === '' || b.gov_price === undefined || b.gov_price === null)) throw bad('اكتب المقابل المالي للطن'); return [need(b.name, 'اسم الخامة', 40), b.unit, p, money(b.gov_price, 'سعر حساب الإتاوة', { def: null }) ?? p, num(b.density, 'وزن المتر بالطن', { min: 0.3, max: 5 }), num(b.vat, 'الضريبة', { def: 0, max: 100 }), b.color || null]; };
  get('/materials', office, (req) => mats(req.co, true));
  postR('/materials', office, (req) => { const f = matFields(req.body); K.log(req.co, req.user, `أضاف خامة ${f[0]}`); return { id: K.id(q('INSERT INTO materials (company_id,name,unit,price,gov_price,density,vat,color) VALUES (?,?,?,?,?,?,?,?)').run(req.co.id, ...f)) }; });
  putR('/materials/:id', office, (req) => { const m = K.own(req.co, 'materials', req.params.id), f = matFields(req.body); if (f[1] !== m.unit && q('SELECT 1 FROM tickets WHERE material_id=? LIMIT 1').get(m.id)) throw bad('الوحدة ما تتغيرش بعد ما اتعمل عليها بونات، أضف خامة جديدة'); q('UPDATE materials SET name=?,unit=?,price=?,gov_price=?,density=?,vat=?,color=?,active=? WHERE id=?').run(...f, req.body.active === false ? 0 : 1, m.id); K.log(req.co, req.user, m.price === f[2] ? `عدّل خامة ${m.name}` : `غيّر سعر ${m.name} من ${m.price / 100} لـ ${f[2] / 100}`); });
  get('/users', owner, (req) => q('SELECT id,name,login,role,active FROM users WHERE company_id=? ORDER BY id').all(req.co.id));
  postR('/users', owner, (req) => { if (req.co.demo) throw bad('النسخة التجريبية: الإضافة مقفولة'); const u = newUser(req.co, req.body); K.log(req.co, req.user, `أضاف مستخدم ${req.body.name}`); return { id: u }; });
  putR('/users/:id', owner, (req) => {
    if (req.co.demo) throw bad('النسخة التجريبية: التعديل مقفول');
    const u = K.own(req.co, 'users', req.params.id), act = req.body.active === false ? 0 : 1, role = ROLES[req.body.role] ? req.body.role : u.role;
    if (u.role === 'owner' && (!act || role !== 'owner') && q("SELECT COUNT(*) n FROM users WHERE company_id=? AND role='owner' AND active=1").get(req.co.id).n < 2) throw bad('لازم يفضل صاحب محجر واحد على الأقل');
    q('UPDATE users SET name=?, role=?, active=? WHERE id=?').run(need(req.body.name, 'الاسم', 60), role, act, u.id);
    if (req.body.password) { if (String(req.body.password).length < 8) throw bad('كلمة السر 8 حروف على الأقل'); q('UPDATE users SET pass=? WHERE id=?').run(U.hashPass(String(req.body.password)), u.id); }
    if (!act || req.body.password || role !== u.role) q('DELETE FROM sessions WHERE user_id=?').run(u.id);
    K.log(req.co, req.user, `عدّل مستخدم ${u.name}`);
  });
  get('/audit', owner, (req) => q('SELECT a.at,a.what,u.name user FROM audit a LEFT JOIN users u ON u.id=a.user_id WHERE a.company_id=? ORDER BY a.id DESC LIMIT 200').all(req.co.id));

  // ---------- روابط من غير دخول: البون عند نقطة التفتيش، وكشف حساب العميل ----------
  app.get('/api/p/slip/:t', (req, res) => {
    const t = q('SELECT t.no,t.at,t.plate,t.driver,t.qty,t.unit,t.gross,t.tare,t.status,m.name material,c.name quarry,c.governorate,c.country,c.settings,c.logo FROM tickets t JOIN materials m ON m.id=t.material_id JOIN companies c ON c.id=t.company_id WHERE t.token=?').get(String(req.params.t));
    if (!t) throw new HttpError(404, 'البون مش موجود');
    const s = JSON.parse(t.settings); delete t.settings; res.json({ ...t, licence_no: s.licence_no || null, accent: s.accent, prefix: s.slip_prefix || '' });
  });
  const co0 = (c) => q('SELECT country FROM companies WHERE id=?').get(c.company_id).country;
  app.get('/api/p/statement/:t', (req, res) => {
    const c = q('SELECT * FROM customers WHERE token=? AND active=1').get(String(req.params.t)); if (!c) throw new HttpError(404, 'الرابط مش شغال');
    const co = q('SELECT * FROM companies WHERE id=?').get(c.company_id), to = C.within(co0(c), () => dayOf()), from = addDays(to, -60), st = R.party(co, 'customer', '1200', c.id, from, to);
    res.json({ country: co.country, quarry: co.name, logo: co.logo, accent: K.settings(co).accent, name: c.name, from, to, open: st.open, close: st.close, rows: st.rows.map((r) => ({ day: r.day, memo: r.memo, debit: r.debit, credit: r.credit, balance: r.balance })) });
  });

  app.use('/api', (_q, _s, next) => next(new HttpError(404, 'مش موجود')));
  const pub = path.join(__dirname, 'public');
  // الشاشات السعودية من نفس الملفات بمصطلحاتها
  const saudi = Object.fromEntries(['app.js', 'gate.js', 'pages.js', 'ui.js', 'icons.js'].map((f) => [f, words.screen(fs.readFileSync(path.join(pub, f), 'utf8'))]));
  app.get('/sa/:f', (req, res, next) => (Object.hasOwn(saudi, req.params.f) ? res.set('Cache-Control', 'no-cache').type('text/javascript').send(saudi[req.params.f]) : next()));
  app.use(express.static(pub, { index: false, setHeaders: (res, f) => { res.setHeader('Cache-Control', /\.(woff2|jpg|png)$/.test(f) ? 'public, max-age=604800' : 'no-cache'); } }));
  app.get('*', (req, res, next) => (path.extname(req.path) ? next(new HttpError(404, 'مش موجود')) : res.set('Cache-Control', 'no-cache').sendFile(path.join(pub, 'index.html'))));
  app.use((err, req, res, _next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(req.method, req.path, err);
    res.status(status).json({ error: status >= 500 ? 'حصلت مشكلة عندنا، جرّب تاني' : err instanceof HttpError ? err.message : 'طلب غير صحيح' });
  });
  return Object.assign(app, { K, R, db });
}

if (require.main === module) {
  const app = createApp();
  if (process.env.DEMO === '1') {
    const seed = require('./seed'), both = () => { seed(app.K); seed(app.K, { country: 'SA' }); }; both();
    setInterval(() => { try { both(); } catch (e) { console.error('seed', e); } }, 10 * 60e3).unref();
  }
  const s = app.listen(Number(process.env.PORT) || 3000, () => console.log(`quarry on ${s.address().port}`));
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => s.close(() => process.exit(0)));
}
module.exports = { createApp, DEFAULTS };
