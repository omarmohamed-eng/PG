const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const { open } = require('./db');
const U = require('./lib/util');
const notifier = require('./lib/notify');
const say = require('./lib/say');
const S = require('./lib/settings');
const { COUNTRIES } = require('./lib/countries');
const { HttpError, bad, need, phone, mobile, countryOf, crypto } = U;

const SESSION_DAYS = 60;
const APK = process.env.APK_FILE || path.join(__dirname, 'public', 'download', 'nursery.apk'); // تطبيق أندرويد، ولو مش موجود زرار التنزيل ما يظهرش
const MIME = [['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff], ['image/png', (b) => b.subarray(0, 4).toString('hex') === '89504e47'], ['image/webp', (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP'],
  ['application/pdf', (b) => b.subarray(0, 5).toString() === '%PDF-'], ['audio/webm', (b) => b.subarray(0, 4).toString('hex') === '1a45dfa3'], ['audio/mp4', (b) => b.subarray(4, 8).toString() === 'ftyp'], ['audio/ogg', (b) => b.subarray(0, 4).toString() === 'OggS']];

function createApp(db = open(), opts = {}) {
  const demo = opts.demo ?? process.env.DEMO === '1';
  const clock = opts.clock || Date.now; // ساعة الحضانة قابلة للتبديل للتجربة والاختبارات
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
    if (req.path.startsWith('/api')) res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api/files', express.json({ limit: '9mb' })); // رفع الملفات بس هو اللي مسموح له بحجم أكبر
  app.use(express.json({ limit: '300kb' }));

  const cache = new Map();
  const q = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
  let depth = 0;
  const tx = (fn) => {
    if (depth) return fn();
    db.exec('BEGIN IMMEDIATE'); depth++;
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } finally { depth--; }
  };
  const id = (r) => Number(r.lastInsertRowid);
  const iso = () => new Date(clock()).toISOString();
  const N = notifier({ q, clock, send: opts.push });
  const nursery = (nid) => q('SELECT * FROM nurseries WHERE id = ?').get(nid);
  const cfg = (n) => S.read(n);
  const tzOf = (n) => (demo ? COUNTRIES.EG.tz : countryOf(n.country).tz); // نسخة التجربة على ساعة واحدة
  const loc = (n) => U.local(clock(), tzOf(n));
  const audit = (req, action, detail = '') => q('INSERT INTO audit (nursery_id, user_id, action, detail, at) VALUES (?,?,?,?,?)').run(req.nursery.id, req.user?.id ?? null, action, String(detail).slice(0, 500), iso());
  const isQuiet = (nid) => { const n = nursery(nid), c = cfg(n), m = loc(n).min, a = U.toMin(c.quiet_from), b = U.toMin(c.quiet_to); return a > b ? m >= a || m < b : m >= a && m < b; };
  const flush = () => N.flush(isQuiet).catch((e) => console.error('push', e.message));

  // ---------- الجلسات ----------
  const cookie = (req) => /(?:^|;\s*)nsid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
  const setCookie = (res, v, age) => res.setHeader('Set-Cookie', `nsid=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  function startSession(res, userId) {
    const token = crypto.randomBytes(32).toString('hex');
    q('DELETE FROM sessions WHERE expires_at < ?').run(U.now());
    q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').run(U.sha(token), userId, new Date(Date.now() + SESSION_DAYS * 864e5).toISOString());
    setCookie(res, token, SESSION_DAYS * 86400);
  }
  app.use('/api', (req, res, next) => {
    // أي تعديل لازم يكون JSON، وده يمنع الطلبات من مواقع تانية
    if (req.method !== 'GET' && !req.is('application/json')) return next(bad('طلب غير صحيح'));
    const token = cookie(req);
    if (token) {
      const u = q('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1').get(U.sha(token), U.now());
      if (u) { req.user = u; req.nursery = nursery(u.nursery_id); }
    }
    if (req.method !== 'GET') res.on('finish', flush);
    next();
  });
  // auth() أي حد داخل، و auth('manager', ...) أدوار محددة
  const auth = (...roles) => (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'سجّل الدخول الأول'));
    if (roles.length && !roles.includes(req.user.role)) return next(new HttpError(403, 'مش من صلاحياتك'));
    next();
  };
  const hits = new Map();
  function throttle(key, max = 10) {
    const t = Date.now(), a = hits.get(key);
    if (hits.size > 5000) hits.clear();
    if (a && t - a.first < 15 * 60e3) { if (a.count >= max) throw new HttpError(429, 'محاولات كتير، جرّب بعد ربع ساعة'); a.count++; }
    else hits.set(key, { first: t, count: 1 });
  }

  // ---------- مين يشوف إيه ----------
  const TABLES = { users: 'الشخص', rooms: 'الفصل', plans: 'الاشتراك', children: 'الطفل', persons: 'الشخص', invoices: 'المطالبة', payments: 'الدفعة', expenses: 'المصروف', logs: 'التسجيل', meds: 'الدوا', incidents: 'البلاغ', posts: 'النشاط', events: 'المناسبة', skills: 'المهارة', leads: 'الطلب', files: 'الملف', reports: 'التقرير', messages: 'الرسالة' };
  function own(req, table, rowId) { // سجل من نفس الحضانة بس
    const r = Number.isInteger(Number(rowId)) && q(`SELECT * FROM ${table} WHERE id = ? AND nursery_id = ?`).get(Number(rowId), req.nursery.id);
    if (!r) throw new HttpError(404, `${TABLES[table]}: مش موجود`);
    return r;
  }
  const roomsOf = (u) => q('SELECT room_id FROM room_staff WHERE user_id = ?').all(u.id).map((r) => r.room_id);
  const guardianOf = (u, childId) => q('SELECT * FROM guardians WHERE user_id = ? AND child_id = ?').get(u.id, childId);
  const staffSees = (u, c) => u.role === 'manager' || u.role === 'reception' || (u.role === 'teacher' && roomsOf(u).includes(c.room_id));
  // الطفل لازم يكون من أطفال الشخص ده: المدرسة أطفال فصولها، وولي الأمر أولاده بس. غير كده كأنه مش موجود
  function child(req, cid, { parent = false, staff = true, money = false } = {}) {
    const c = own(req, 'children', cid);
    if (parent) req.g = guardianOf(req.user, c.id); // مدرسة ابنها في الحضانة: ليها صلاحية ولية الأمر كمان
    if (staff && staffSees(req.user, c)) return c;
    if (money && req.user.role === 'accountant') return c;
    if (parent && req.g) return c;
    throw new HttpError(404, 'الطفل: مش موجود');
  }
  const kids = (req, list, o) => U.ids(list).map((x) => child(req, x, o));
  const guardians = (childId) => q('SELECT u.id, u.name, u.phone, g.relation, g.main, g.can_pickup, g.sees_fees, u.pass IS NOT NULL joined FROM guardians g JOIN users u ON u.id = g.user_id WHERE g.child_id = ? AND u.active = 1 ORDER BY g.main DESC, u.id').all(childId);
  const tellParents = (c, title, o = {}) => { for (const g of guardians(c.id)) if (!o.fees || g.sees_fees) N.notify(c.nursery_id, g.id, title, { ...o, child: c.id }); };
  const teachersOf = (roomId) => q('SELECT u.id, u.name FROM room_staff r JOIN users u ON u.id = r.user_id WHERE r.room_id = ? AND u.active = 1 ORDER BY r.lead DESC, u.id').all(roomId);
  const tellTeachers = (c, title, o = {}) => { if (c.room_id) for (const t of teachersOf(c.room_id)) N.notify(c.nursery_id, t.id, title, { ...o, child: c.id }); };
  const tellRole = (nid, roles, title, o = {}) => { for (const r of roles) for (const u of q('SELECT id FROM users WHERE nursery_id = ? AND role = ? AND active = 1').all(nid, r)) N.notify(nid, u.id, title, o); };

  // ---------- الدخول ----------
  const ROLES = ['manager', 'accountant', 'reception', 'teacher', 'parent'];
  app.get('/api/public', (req, res) => {
    const out = { demo, apk: fs.existsSync(APK), signup: !demo && !!process.env.SIGNUP_CODE, countries: Object.entries(COUNTRIES).map(([code, c]) => ({ code, name: c.name, phone: c.phone, dial: c.dial })) };
    if (demo) out.nurseries = q('SELECT id, name, country FROM nurseries ORDER BY id').all().map((n) => ({ name: n.name, country: n.country,
      people: ROLES.map((r) => q('SELECT id, name, role, gender FROM users WHERE nursery_id = ? AND role = ? AND active = 1 ORDER BY id LIMIT 1').get(n.id, r)).filter(Boolean) }));
    res.json(out);
  });
  app.post('/api/demo-login', (req, res) => {
    if (!demo) throw new HttpError(404, 'غير موجود');
    const u = q('SELECT id FROM users WHERE id = ? AND active = 1').get(Number(req.body.id) || 0);
    if (!u) throw bad('اختار حساب');
    startSession(res, u.id); res.json({ ok: true });
  });
  const dummy = U.hashPassword('x');
  app.post('/api/login', (req, res) => {
    const ph = mobile(req.body.phone) || U.digits(req.body.phone).slice(0, 16), pass = String(req.body.password || '').slice(0, 200);
    throttle(`ip:${req.ip}`, 400); // الحضانة كلها على نفس الشبكة
    throttle(`ph:${ph}`, 10);
    const all = q('SELECT u.*, n.name nursery FROM users u JOIN nurseries n ON n.id = u.nursery_id WHERE u.phone = ? AND u.active = 1').all(ph);
    if (!all.length) U.checkPassword(pass, dummy);
    const ok = all.filter((u) => u.pass && U.checkPassword(pass, u.pass));
    if (!ok.length) throw new HttpError(401, 'رقم الموبايل أو كلمة السر غلط');
    const one = ok.length === 1 ? ok[0] : ok.find((u) => u.nursery_id === Number(req.body.nursery_id));
    if (!one) return res.json({ nurseries: ok.map((u) => ({ id: u.nursery_id, name: u.nursery })) });
    hits.delete(`ph:${ph}`);
    startSession(res, one.id); res.json({ ok: true });
  });
  app.post('/api/logout', (req, res) => { const t = cookie(req); if (t) q('DELETE FROM sessions WHERE token_hash = ?').run(U.sha(t)); setCookie(res, '', 0); res.json({ ok: true }); });
  // رابط الدعوة بدل كلمة سر مكتوبة على ورقة: يشتغل مرة واحدة ولمدة أسبوع
  function invite(req, u) {
    const token = crypto.randomBytes(24).toString('base64url');
    q('UPDATE users SET invite_hash = ?, invite_until = ? WHERE id = ?').run(U.sha(token), new Date(Date.now() + 7 * 864e5).toISOString(), u.id);
    return { path: `/#/invite/${token}`, name: u.name, phone: u.phone };
  }
  const invited = (token) => { const u = q('SELECT u.*, n.name nursery, n.country FROM users u JOIN nurseries n ON n.id = u.nursery_id WHERE u.invite_hash = ? AND u.active = 1').get(U.sha(String(token || ''))); if (!u || u.invite_until < U.now()) throw new HttpError(404, 'الرابط ده خلص، اطلب رابط جديد من الحضانة'); return u; };
  app.get('/api/invite/:t', (req, res) => { throttle(`inv:${req.ip}`, 400); const u = invited(req.params.t); res.json({ name: u.name, nursery: u.nursery, phone: u.phone, country: u.country, role: u.role }); });
  app.post('/api/invite/:t', (req, res) => {
    throttle(`inv:${req.ip}`, 400);
    const u = invited(req.params.t), pass = String(req.body.password || '');
    if (pass.length < 8) throw bad('كلمة السر 8 حروف أو أرقام على الأقل');
    q('UPDATE users SET pass = ?, invite_hash = NULL, invite_until = NULL WHERE id = ?').run(U.hashPassword(pass.slice(0, 200)), u.id);
    q('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    startSession(res, u.id); res.json({ ok: true });
  });
  app.post('/api/signup', (req, res) => {
    if (demo) throw bad('فتح حضانة جديدة مقفول في نسخة التجربة');
    if (!process.env.SIGNUP_CODE || String(req.body.code || '') !== process.env.SIGNUP_CODE) { throttle(`su:${req.ip}`, 10); throw new HttpError(403, 'كود الاشتراك غلط'); }
    const country = Object.hasOwn(COUNTRIES, String(req.body.country)) ? req.body.country : 'EG', ph = phone(req.body.phone, country), pass = String(req.body.password || '');
    if (pass.length < 8) throw bad('كلمة السر 8 حروف أو أرقام على الأقل');
    const uid = tx(() => {
      const nid = id(q('INSERT INTO nurseries (name, country, secret, created_at) VALUES (?,?,?,?)').run(need(req.body.nursery, 'اكتب اسم الحضانة', 100), country, crypto.randomBytes(32).toString('hex'), U.now()));
      require('./lib/skills').install(q, nid);
      return id(q('INSERT INTO users (nursery_id, name, phone, role, pass) VALUES (?,?,?,?,?)').run(nid, need(req.body.name, 'اكتب اسمك', 80), ph, 'manager', U.hashPassword(pass.slice(0, 200))));
    });
    startSession(res, uid); res.json({ ok: true });
  });

  app.get('/api/me', auth(), (req, res) => {
    const n = req.nursery, u = req.user, c = countryOf(n.country), s = cfg(n), l = loc(n);
    q('UPDATE users SET seen_at = ? WHERE id = ?').run(iso(), u.id);
    res.json({ id: u.id, name: u.name, role: u.role, gender: u.gender, phone: u.phone, photo: u.photo, demo, nursery: { name: n.name, country: n.country, motto: s.motto, logo: s.logo, color: s.color, open: s.open, close: s.close, chat_from: s.chat_from, chat_to: s.chat_to, game_min: s.game_min, off: s.off, pay_info: s.pay_info, vat: s.vat, need_code: s.need_code, fever: s.fever },
      currency: c.currency, dial: c.dial, phone_ex: c.phone, speech: c.speech, methods: c.methods, hijri: !!c.hijri, now: clock(), today: l.day, month: l.month, min: l.min, tz: tzOf(n), vapid: N.publicKey, allergens: S.ALLERGENS,
      rooms: u.role === 'teacher' ? q('SELECT r.id, r.name, r.pic, r.color, s.lead FROM room_staff s JOIN rooms r ON r.id = s.room_id WHERE s.user_id = ? AND r.active = 1 ORDER BY r.id').all(u.id) : u.role === 'parent' ? [] : q('SELECT id, name, pic, color FROM rooms WHERE nursery_id = ? AND active = 1 ORDER BY id').all(n.id),
      kids: q("SELECT c.id, c.name, c.gender, c.birth, c.photo, c.room_id, r.name room, r.pic, r.color, g.sees_fees FROM guardians g JOIN children c ON c.id = g.child_id LEFT JOIN rooms r ON r.id = c.room_id WHERE g.user_id = ? AND c.status != 'left' ORDER BY c.birth, c.id").all(u.id),
      unread: q('SELECT COUNT(*) n FROM notes WHERE user_id = ? AND read_at IS NULL').get(u.id).n, last_note: q('SELECT COALESCE(MAX(id), 0) n FROM notes WHERE user_id = ?').get(u.id).n });
  });
  app.get('/api/notes', auth(), (req, res) => res.json({ list: q('SELECT n.id, n.title, n.body, n.link, n.icon, n.urgent, n.at, n.read_at, c.name child FROM notes n LEFT JOIN children c ON c.id = n.child_id WHERE n.user_id = ? ORDER BY n.id DESC LIMIT 80').all(req.user.id) }));
  // تطبيق أندرويد بيسأل كل ربع ساعة وهو مقفول: الجديد اللي ما اتقراش، والعادي يستنى لبعد وقت الهدوء
  app.get('/api/notes/new', auth(), (req, res) => {
    const n = req.nursery, at = { lang: req.query.lang === 'en' ? 'en' : 'ar', country: n.country }, quiet = isQuiet(n.id);
    const list = q('SELECT id, title, body, link, urgent FROM notes WHERE user_id = ? AND id > ? AND read_at IS NULL ORDER BY id LIMIT 30').all(req.user.id, Number(req.query.after) || 0), wait = quiet ? list.findIndex((x) => !x.urgent) : -1;
    const now = quiet ? list.filter((x) => x.urgent) : list;
    // after ما بيعديش إشعار لسه مستني الصبح، والتطبيق بيفتكر اللي عرضه
    res.json({ after: wait >= 0 ? list[wait].id - 1 : list.at(-1)?.id ?? (Number(req.query.after) || 0), list: now.map((x) => ({ id: x.id, title: say(x.title, at), body: say(x.body, at), link: x.link, urgent: !!x.urgent })) });
  });
  app.post('/api/notes/read', auth(), (req, res) => { q('UPDATE notes SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(iso(), req.user.id); res.json({ ok: true }); });
  app.post('/api/push', auth(), (req, res) => {
    const sub = req.body.sub;
    if (!sub?.keys?.p256dh || !sub?.keys?.auth || !N.allowed(sub.endpoint)) throw bad('الجهاز ده مش بيدعم الإشعارات');
    q('INSERT INTO push_subs (endpoint, user_id, sub) VALUES (?,?,?) ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, sub = excluded.sub').run(sub.endpoint, req.user.id, JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) }, lang: req.body.lang === 'en' || sub.lang === 'en' ? 'en' : 'ar' }));
    res.json({ ok: true });
  });
  app.post('/api/password', auth(), (req, res) => {
    if (demo) throw bad('مقفول في نسخة التجربة');
    throttle(`pw:${req.user.id}`, 10);
    if (!req.user.pass || !U.checkPassword(String(req.body.old || ''), req.user.pass)) throw bad('كلمة السر الحالية غلط');
    if (String(req.body.password || '').length < 8) throw bad('كلمة السر 8 حروف أو أرقام على الأقل');
    q('UPDATE users SET pass = ? WHERE id = ?').run(U.hashPassword(String(req.body.password).slice(0, 200)), req.user.id);
    q('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(req.user.id, U.sha(cookie(req)));
    res.json({ ok: true });
  });
  // متاجر التطبيقات بتطلب إن صاحب الحساب يقدر يطلب حذفه من جوه التطبيق
  app.post('/api/delete-me', auth(), (req, res) => {
    if (req.user.role === 'manager') throw bad('حساب المديرة بيتحذف مع حساب الحضانة، كلمنا الأول');
    q('UPDATE users SET delete_asked = ? WHERE id = ?').run(req.body.cancel ? null : iso(), req.user.id);
    if (!req.body.cancel) tellRole(req.nursery.id, ['manager'], `${req.user.name} طلب حذف حسابه`, { icon: 'user-x', link: '#/settings/people' });
    audit(req, req.body.cancel ? 'رجع في حذف حسابه' : 'طلب حذف حسابه'); res.json({ ok: true });
  });

  // ---------- الملفات: صورة الطفل ما يشوفهاش غير أهله ومدرسته والإدارة ----------
  app.post('/api/files', auth(), (req, res) => {
    throttle(`up:${req.user.id}`, 150);
    const data = Buffer.from(String(req.body.data || '').replace(/^data:[^,]*,/, ''), 'base64');
    if (!data.length || data.length > 6e6) throw bad('الملف كبير زيادة، أقصى حجم 6 ميجا');
    const mime = MIME.find(([, f]) => f(data))?.[0];
    if (!mime) throw bad('نوع الملف ده مش مدعوم');
    // الملف اللي اترفع وما اتحطش في حاجة خلال يوم بيتمسح
    q('DELETE FROM files WHERE kind IS NULL AND at < ?').run(new Date(clock() - 864e5).toISOString());
    res.json({ id: id(q('INSERT INTO files (nursery_id, user_id, mime, size, data, at) VALUES (?,?,?,?,?,?)').run(req.nursery.id, req.user.id, mime, data.length, data, iso())), mime });
  });
  // ربط ملف مرفوع بمكانه: صاحب الرفع بس، ومرة واحدة
  function claim(req, fileId, kind, ref, types = 'image') {
    if (!fileId) return null;
    const f = q('SELECT id, user_id, kind, mime FROM files WHERE id = ? AND nursery_id = ?').get(Number(fileId), req.nursery.id);
    if (!f || f.user_id !== req.user.id || f.kind) throw bad('ارفع الملف تاني');
    if (!types.split('|').some((t) => f.mime.startsWith(t))) throw bad('نوع الملف ده مش مدعوم');
    q('UPDATE files SET kind = ?, ref = ? WHERE id = ?').run(kind, ref, f.id); return f.id;
  }
  function mayRead(req, f) {
    const u = req.user;
    if (!f.kind) return f.user_id === u.id;
    if (['logo', 'voice', 'user', 'cover'].includes(f.kind)) return true;
    const kid = (cid) => { const c = q('SELECT * FROM children WHERE id = ?').get(cid); return !!c && (staffSees(u, c) || !!guardianOf(u, c.id)); };
    if (f.kind === 'child' || f.kind === 'chat') return kid(f.ref);
    if (f.kind === 'person') { const p = q('SELECT child_id FROM persons WHERE id = ?').get(f.ref); return !!p && kid(p.child_id); }
    if (f.kind === 'proof') { const p = q('SELECT child_id FROM payments WHERE id = ?').get(f.ref); return ['manager', 'accountant'].includes(u.role) || (!!p && !!guardianOf(u, p.child_id)?.sees_fees); }
    if (f.kind === 'post') {
      const p = q('SELECT * FROM posts WHERE id = ?').get(f.ref); if (!p) return false;
      if (['manager', 'reception'].includes(u.role) || p.by_id === u.id) return true;
      if (u.role === 'teacher') return roomsOf(u).includes(p.room_id);
      return p.status === 'live' && !!q('SELECT 1 FROM post_kids k JOIN guardians g ON g.child_id = k.child_id WHERE k.post_id = ? AND g.user_id = ?').get(p.id, u.id);
    }
    return false;
  }
  app.get('/api/files/:id', auth(), (req, res) => {
    const f = q('SELECT * FROM files WHERE id = ? AND nursery_id = ?').get(Number(req.params.id) || 0, req.nursery.id);
    if (!f || !mayRead(req, f)) throw new HttpError(404, 'الملف: مش موجود');
    res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=86400', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    if (f.mime === 'application/pdf') res.set('Content-Disposition', 'attachment; filename="file.pdf"');
    res.end(Buffer.from(f.data));
  });

  const ctx = { app, q, tx, id, clock, iso, demo, N, U, S, auth, own, audit, throttle, cfg, loc, tzOf, child, kids, guardians, guardianOf, roomsOf, staffSees, teachersOf, tellParents, tellTeachers, tellRole, claim, invite, notify: N.notify, ticks: [] };
  for (const f of ['fees', 'people', 'day', 'share', 'learn', 'home']) require(`./routes/${f}`)(ctx);

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'غير موجود')));
  app.get('/privacy', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'privacy.html')));
  app.get('/download/nursery.apk', (_req, res, next) => (fs.existsSync(APK) ? res.set('Content-Type', 'application/vnd.android.package-archive').sendFile(APK) : next()));
  app.use(express.static(path.join(__dirname, 'public'), { setHeaders: (res, f) => res.set('Cache-Control', /fonts|img/.test(f) ? 'public, max-age=604800' : 'no-cache') }));
  app.use((err, req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'الملف كبير زيادة' });
    if (err.type?.startsWith('entity')) return res.status(400).json({ error: 'طلب غير صحيح' });
    if (/UNIQUE constraint failed: users/.test(err.message)) return res.status(409).json({ error: 'رقم الموبايل ده متسجل لحد تاني في الحضانة' });
    if (/UNIQUE constraint failed/.test(err.message)) return res.status(409).json({ error: 'ده متسجل قبل كده' });
    console.error(err); res.status(500).json({ error: 'حصلت مشكلة، جرّب تاني' });
  });
  app.locals.tick = () => { for (const f of ctx.ticks) for (const n of q('SELECT * FROM nurseries').all()) f(n); return flush(); };
  app.locals.ctx = ctx;
  return app;
}

// نسخة احتياطية يومية، ونحتفظ بآخر 14
function backup(db, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `nursery-${new Date().toISOString().slice(0, 10)}.db`);
  if (!fs.existsSync(f)) db.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`);
  for (const old of fs.readdirSync(dir).filter((x) => /^nursery-.*\.db$/.test(x)).sort().slice(0, -14)) fs.rmSync(path.join(dir, old));
}

if (require.main === module) {
  const db = open(), demo = process.env.DEMO === '1';
  let clock = Date.now;
  if (demo) {
    const { reset, demoClock } = require('./seed');
    let c = demoClock(); reset(db, c());
    clock = () => c();
    setInterval(() => { c = demoClock(); reset(db, c()); }, 4 * 3600e3); // بيانات التجربة ترجع لأولها كل 4 ساعات
  } else {
    const dir = process.env.BACKUP_DIR || path.join(__dirname, 'data', 'backups');
    const run = () => { try { backup(db, dir); } catch (e) { console.error('backup', e.message); } };
    run(); setInterval(run, 6 * 3600e3);
  }
  const app = createApp(db, { clock });
  const tick = () => { try { app.locals.tick(); } catch (e) { console.error('tick', e); } };
  tick(); setInterval(tick, 60e3);
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`http://localhost:${port}`));
}
module.exports = { createApp, backup };
