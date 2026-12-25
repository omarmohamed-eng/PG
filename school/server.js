const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const { open } = require('./db');
const U = require('./lib/util');
const makePlan = require('./lib/plan');
const notifier = require('./lib/notify');
const makePrefs = require('./lib/prefs');
const { COUNTRIES } = require('./lib/countries');
const { HttpError, bad, need, phone, mobile, countryOf, crypto } = U;

const SESSION_DAYS = 60;
const MANAGERS = ['principal', 'deputy'];

function createApp(db = open(), opts = {}) {
  const demo = opts.demo ?? process.env.DEMO === '1';
  // ساعة المدرسة قابلة للتبديل: نسخة التجربة تقف على يوم دراسي، والاختبارات تحدد الوقت بنفسها
  const clock = opts.clock || Date.now;
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
    if (req.path.startsWith('/api')) res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api/files', express.json({ limit: '9mb' })); // رفع الملفات بس هو اللي مسموح له بحجم أكبر
  app.use(express.json({ limit: '2mb' }));

  const cache = new Map();
  const q = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
  let depth = 0;
  const tx = (fn) => {
    if (depth) return fn();
    db.exec('BEGIN IMMEDIATE'); depth++;
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } finally { depth--; }
  };
  const id = (r) => Number(r.lastInsertRowid);
  const N = notifier({ q, clock, send: opts.push });
  const audit = (req, action, detail = '') => q('INSERT INTO audit (school_id, user_id, action, detail, at) VALUES (?,?,?,?,?)').run(req.school.id, req.user?.id ?? null, action, String(detail).slice(0, 500), new Date(clock()).toISOString());
  const P = makePlan({ q, tx, clock, notify: N.notify, audit, zone: demo ? COUNTRIES.EG.tz : null });
  const F = makePrefs({ q });
  const isQuiet = (sid) => { const s = q('SELECT * FROM schools WHERE id = ?').get(sid), c = P.settings(s), m = P.local(s).min, a = makePlan.toMin(c.quiet_from), b = makePlan.toMin(c.quiet_to); return a > b ? m >= a || m < b : m >= a && m < b; };
  const flush = () => N.flush(isQuiet).catch((e) => console.error('push', e.message));

  // ---------- الجلسات والصلاحيات ----------
  const cookie = (req) => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
  function startSession(res, userId) {
    const token = crypto.randomBytes(32).toString('hex');
    q('DELETE FROM sessions WHERE expires_at < ?').run(U.now());
    q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').run(U.sha(token), userId, new Date(Date.now() + SESSION_DAYS * 864e5).toISOString());
    res.setHeader('Set-Cookie', `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  }
  app.use('/api', (req, res, next) => {
    // أي تعديل لازم يكون JSON، وده يمنع الطلبات من مواقع تانية
    if (req.method !== 'GET' && !req.is('application/json')) return next(bad('طلب غير صحيح'));
    const token = cookie(req);
    if (token) {
      const u = q('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1').get(U.sha(token), U.now());
      if (u) { req.user = u; req.school = q('SELECT * FROM schools WHERE id = ?').get(u.school_id); }
    }
    if (req.method !== 'GET') res.on('finish', flush);
    next();
  });
  const auth = (...roles) => (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'سجّل الدخول الأول'));
    if (roles.length && !roles.includes(req.user.role)) return next(new HttpError(403, 'مش من صلاحياتك'));
    next();
  };
  const isManager = (u) => MANAGERS.includes(u.role);
  const hits = new Map();
  function throttle(key, max = 10) {
    const t = Date.now(), a = hits.get(key);
    if (hits.size > 5000) hits.clear();
    if (a && t - a.first < 15 * 60e3) { if (a.count >= max) throw new HttpError(429, 'محاولات كتير، جرّب بعد ربع ساعة'); a.count++; }
    else hits.set(key, { first: t, count: 1 });
  }
  const TABLES = { users: 'الشخص', classes: 'الفصل', subjects: 'المادة', bells: 'نظام المواعيد', leaves: 'الطلب', slots: 'الحصة', visits: 'الزيارة', preps: 'التحضير', messages: 'الرسالة', files: 'الملف', form_types: 'نوع الطلب', requests: 'الطلب', swaps: 'التبديل', duty_points: 'مكان الإشراف', duties: 'الإشراف', exams: 'اللجنة', tasks: 'المهمة', meetings: 'الاجتماع', rooms: 'المكان', bookings: 'الحجز', assets: 'العهدة', docs: 'الملف', polls: 'الاستطلاع', events: 'المناسبة', box: 'الرسالة', units: 'الدرس', papers: 'الورقة', kudos: 'الشكر', loads: 'النصاب' };
  function own(req, table, rowId) { // قراءة سجل من نفس المدرسة بس
    const r = Number.isInteger(Number(rowId)) && q(`SELECT * FROM ${table} WHERE id = ? AND school_id = ?`).get(Number(rowId), req.school.id);
    if (!r) throw new HttpError(404, `${TABLES[table]}: مش موجود`);
    return r;
  }
  const mySubjects = (u) => q('SELECT id FROM subjects WHERE supervisor_id = ?').all(u.id).map((r) => r.id);
  // مشرف المادة يتصرف في مادته بس، والمدير والوكيل في كل حاجة
  const leads = (u, subjectId) => isManager(u) || (u.role === 'supervisor' && mySubjects(u).includes(subjectId));
  const leadsTeacher = (u, teacherId) => isManager(u) || (u.role === 'supervisor' && !!q('SELECT 1 FROM teaches t JOIN subjects b ON b.id = t.subject_id WHERE t.user_id = ? AND b.supervisor_id = ?').get(teacherId, u.id));

  // ---------- الدخول ----------
  app.get('/api/public', (req, res) => {
    const out = { demo, signup: !demo && !!process.env.SIGNUP_CODE, countries: Object.entries(COUNTRIES).map(([code, c]) => ({ code, name: c.name, phone: c.phone, dial: c.dial })) };
    // نسخة التجربة فيها مدرسة لكل بلد، ومن كل مدرسة شخص لكل دور
    if (demo) out.schools = q('SELECT id, name, country FROM schools ORDER BY id').all().map((s) => {
      const people = q("SELECT id, name, role, gender FROM users WHERE active = 1 AND school_id = ? AND role IN ('principal','supervisor','teacher','accountant') ORDER BY CASE role WHEN 'principal' THEN 0 WHEN 'supervisor' THEN 1 WHEN 'teacher' THEN 2 ELSE 3 END, id").all(s.id).filter((u, i, a) => a.findIndex((x) => x.role === u.role) === i);
      // مدرس التجربة: اللي قدامه عرض حصة إضافية، عشان الزائر يشوف الموافقة
      const o = q("SELECT u.id, u.name, u.role, u.gender FROM offers o JOIN covers c ON c.id = o.cover_id JOIN users u ON u.id = o.user_id WHERE c.school_id = ? AND c.status = 'offered' AND o.state = 'offered' ORDER BY c.day, c.period LIMIT 1").get(s.id);
      return { name: s.name, country: s.country, people: o?.role === 'teacher' ? people.map((u) => (u.role === 'teacher' ? o : u)) : people };
    });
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
    throttle(`ip:${req.ip}`, 400); // المدرسة كلها على نفس الشبكة
    throttle(`ph:${ph}`, 10);
    // نفس الشخص ممكن يشتغل في مدرستين بنفس الرقم
    const all = q('SELECT u.*, s.name school FROM users u JOIN schools s ON s.id = u.school_id WHERE u.phone = ? AND u.active = 1').all(ph);
    if (!all.length) U.checkPassword(pass, dummy);
    const ok = all.filter((u) => u.pass && U.checkPassword(pass, u.pass));
    if (!ok.length) throw new HttpError(401, 'رقم الموبايل أو كلمة السر غلط');
    const pick = ok.length === 1 ? ok[0] : ok.find((u) => u.school_id === Number(req.body.school_id));
    if (!pick) return res.json({ schools: ok.map((u) => ({ id: u.school_id, name: u.school })) });
    hits.delete(`ph:${ph}`);
    startSession(res, pick.id); res.json({ ok: true });
  });
  app.post('/api/logout', (req, res) => { const t = cookie(req); if (t) q('DELETE FROM sessions WHERE token_hash = ?').run(U.sha(t)); res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0'); res.json({ ok: true }); });
  // رابط الدعوة بدل كلمة سر مكتوبة على ورقة: يشتغل مرة واحدة ولمدة أسبوع
  const invited = (token) => { const u = q('SELECT u.*, s.name school, s.country FROM users u JOIN schools s ON s.id = u.school_id WHERE u.invite_hash = ? AND u.active = 1').get(U.sha(String(token || ''))); if (!u || u.invite_until < U.now()) throw new HttpError(404, 'الرابط ده خلص، اطلب رابط جديد من المدرسة'); return u; };
  app.get('/api/invite/:t', (req, res) => { throttle(`inv:${req.ip}`, 400); const u = invited(req.params.t); res.json({ name: u.name, school: u.school, phone: u.phone, country: u.country }); });
  app.post('/api/invite/:t', (req, res) => {
    throttle(`inv:${req.ip}`, 400);
    const u = invited(req.params.t), pass = String(req.body.password || '');
    if (pass.length < 8) throw bad('كلمة السر 8 حروف أو أرقام على الأقل');
    q('UPDATE users SET pass = ?, invite_hash = NULL, invite_until = NULL WHERE id = ?').run(U.hashPassword(pass.slice(0, 200)), u.id);
    q('DELETE FROM sessions WHERE user_id = ?').run(u.id); // تغيير كلمة السر يخرج كل الأجهزة القديمة
    startSession(res, u.id); res.json({ ok: true });
  });
  app.post('/api/signup', (req, res) => {
    if (demo) throw bad('فتح مدرسة جديدة مقفول في نسخة التجربة');
    if (!process.env.SIGNUP_CODE || String(req.body.code || '') !== process.env.SIGNUP_CODE) { throttle(`su:${req.ip}`, 10); throw new HttpError(403, 'كود الاشتراك غلط'); }
    const country = Object.hasOwn(COUNTRIES, String(req.body.country)) ? req.body.country : 'EG', c = COUNTRIES[country], ph = phone(req.body.phone, country), pass = String(req.body.password || '');
    if (pass.length < 8) throw bad('كلمة السر 8 حروف أو أرقام على الأقل');
    const uid = tx(() => {
      const sid = id(q('INSERT INTO schools (name, country, gate_token, gate_secret, created_at) VALUES (?,?,?,?,?)').run(need(req.body.school, 'اكتب اسم المدرسة', 100), country, crypto.randomBytes(16).toString('hex'), crypto.randomBytes(32).toString('hex'), U.now()));
      q('INSERT INTO bells (school_id, name, is_default, periods) VALUES (?,?,1,?)').run(sid, 'اليوم العادي', JSON.stringify(c.bell));
      F.save({ id: sid }, { leave_types: c.leave_types.map((name, i) => ({ k: `x${i + 1}`, name, balance: 0 })) });
      return id(q('INSERT INTO users (school_id, name, phone, role, pass) VALUES (?,?,?,?,?)').run(sid, need(req.body.name, 'اكتب اسمك', 80), ph, 'principal', U.hashPassword(pass.slice(0, 200))));
    });
    startSession(res, uid); res.json({ ok: true });
  });

  // اللي الواجهة محتاجاه من التخصيص في كل شاشة
  const look = (s) => { const p = F.prefs(s); return { color: p.color, logo: p.logo, hero: p.hero, motto: p.motto, off: p.off, names: p.names, roles: p.roles, leave_types: p.leave_types, extra_types: p.extra_types, show_score: p.show_score }; };
  app.get('/api/me', auth(), (req, res) => {
    const s = req.school, u = req.user, cfg = P.settings(s), l = P.local(s), c = countryOf(s.country);
    res.json({
      id: u.id, name: u.name, role: u.role, phone: u.phone, gender: u.gender, manager: isManager(u), demo,
      school: { name: s.name, country: s.country, gps: !!cfg.gps }, currency: c.currency, dial: c.dial, phone_ex: c.phone, speech: c.speech, nisab: c.nisab, leave_days: c.leave_days, nisab_note: c.nisab_note, titles: c.titles, hijri: F.hijri(s),
      now: clock(), today: l.day, min: l.min, tz: P.tz(s), vapid: N.publicKey,
      subjects: u.role === 'supervisor' ? q('SELECT id, name FROM subjects WHERE supervisor_id = ?').all(u.id) : [],
      teaches: !!q('SELECT 1 FROM slots WHERE teacher_id = ? AND (to_day IS NULL OR to_day >= ?)').get(u.id, l.day) || u.role === 'teacher',
      look: look(s), can: Object.fromEntries(Object.keys(makePrefs.PERMS).map((k) => [k, F.allowed(s, u, k)])), mine: F.mine(u),
      photo: q('SELECT photo FROM profiles WHERE user_id = ?').get(u.id)?.photo ?? null,
      unread: q('SELECT COUNT(*) n FROM notes WHERE user_id = ? AND read_at IS NULL').get(u.id).n,
    });
  });
  app.get('/api/notes', auth(), (req, res) => {
    const list = q('SELECT id, title, body, link, urgent, at, read_at FROM notes WHERE user_id = ? ORDER BY id DESC LIMIT 60').all(req.user.id);
    res.json({ list });
  });
  app.post('/api/notes/read', auth(), (req, res) => { q('UPDATE notes SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(P.iso(), req.user.id); res.json({ ok: true }); });
  app.post('/api/push', auth(), (req, res) => {
    const sub = req.body.sub;
    if (!sub?.keys?.p256dh || !sub?.keys?.auth || !N.allowed(sub.endpoint)) throw bad('الجهاز ده مش بيدعم الإشعارات');
    q('INSERT INTO push_subs (endpoint, user_id, sub) VALUES (?,?,?) ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, sub = excluded.sub').run(sub.endpoint, req.user.id, JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } }));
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

  const ctx = { app, q, tx, id, clock, demo, P, N, U, auth, own, audit, throttle, isManager, leads, leadsTeacher, mySubjects, MANAGERS, plan: makePlan, prefs: F.prefs, hijri: F.hijri, savePrefs: F.save, cleanPrefs: F.clean, allowed: F.allowed, can: F.can, mod: F.mod, ticks: [] };
  for (const f of ['custom', 'attendance', 'covers', 'people', 'talk', 'money', 'sched', 'work', 'grow']) require(`./routes/${f}`)(ctx);

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'غير موجود')));
  app.get('/tv/:t', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'tv.html')));
  app.get('/gate/:t', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'gate.html')));
  app.use(express.static(path.join(__dirname, 'public'), { setHeaders: (res, f) => { if (/fonts|img/.test(f)) res.set('Cache-Control', 'public, max-age=604800'); else res.set('Cache-Control', 'no-cache'); } }));
  app.use((err, req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'الملف كبير زيادة' });
    if (err.type?.startsWith('entity')) return res.status(400).json({ error: 'طلب غير صحيح' });
    // قيد التفرد في قاعدة البيانات هو خط الدفاع الأخير ضد حجز نفس المدرس مرتين
    if (/UNIQUE constraint failed: bookings/.test(err.message)) return res.status(409).json({ error: 'المكان اتحجز في الحصة دي قبل كده' });
    if (/UNIQUE constraint failed: covers/.test(err.message)) return res.status(409).json({ error: 'حد تاني سبقك وسجل الحصة دي، حدّث الصفحة' });
    if (/UNIQUE constraint failed/.test(err.message)) return res.status(409).json({ error: 'الاسم أو الرقم ده متسجل قبل كده' });
    console.error(err); res.status(500).json({ error: 'حصلت مشكلة، جرّب تاني' });
  });
  app.locals.tick = () => { P.tick(); for (const f of ctx.ticks) f(); return flush(); };
  return app;
}

// نسخة احتياطية يومية، ونحتفظ بآخر 14
function backup(db, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `school-${new Date().toISOString().slice(0, 10)}.db`);
  if (!fs.existsSync(f)) db.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`);
  for (const old of fs.readdirSync(dir).filter((x) => /^school-.*\.db$/.test(x)).sort().slice(0, -14)) fs.rmSync(path.join(dir, old));
}

if (require.main === module) {
  const db = open(), demo = process.env.DEMO === '1';
  let clock = Date.now;
  if (demo) {
    const { reset, demoClock } = require('./seed');
    let c = demoClock(); reset(db, c);
    clock = () => c();
    // بيانات التجربة ترجع لأولها كل 4 ساعات
    setInterval(() => { c = demoClock(); reset(db, c); }, 4 * 3600e3);
  } else {
    const dir = process.env.BACKUP_DIR || path.join(__dirname, 'data', 'backups');
    const run = () => { try { backup(db, dir); } catch (e) { console.error('backup', e.message); } };
    run(); setInterval(run, 6 * 3600e3);
  }
  const app = createApp(db, { clock });
  setInterval(() => { try { app.locals.tick(); } catch (e) { console.error('tick', e); } }, 30e3);
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`http://localhost:${port}`));
}
module.exports = { createApp, backup };
