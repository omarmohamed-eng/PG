const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const QRCode = require('qrcode');
const { open } = require('./db');

const TZ = process.env.GYM_TZ || 'Asia/Riyadh';
const SESSION_DAYS = 30;

function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
}
function addDays(day, n) {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(password, salt, 32).toString('hex');
}
function checkPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const got = crypto.scryptSync(password, salt, 32);
  const want = Buffer.from(hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const cleanPhone = (s) => String(s || '').replace(/[^\d+]/g, '');
const text = (s, max = 200) => String(s ?? '').trim().slice(0, max);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg) => new HttpError(400, msg);

function createApp(db = open()) {
  const app = express();
  app.disable('x-powered-by');
  // خلف Caddy أو أي وسيط: حتى يُحسب عنوان الزائر الحقيقي في حد المحاولات
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
  app.use(express.json({ limit: '400kb' }));

  const q = (sql) => db.prepare(sql);
  const publicUser = (u) => u && {
    id: u.id, gym_id: u.gym_id, role: u.role, name: u.name, phone: u.phone,
    coach_id: u.coach_id, gender: u.gender, goal: u.goal, specialty: u.specialty, active: u.active, photo_v: u.photo_v,
  };

  // ---------- الجلسات ----------
  function startSession(res, userId) {
    const token = crypto.randomBytes(32).toString('hex');
    const exp = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
    q('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)').run(token, userId, exp);
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    res.setHeader('Set-Cookie',
      `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`);
  }
  function readToken(req) {
    const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '');
    return m && m[1];
  }
  app.use((req, _res, next) => {
    const token = readToken(req);
    if (token) {
      const row = q(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
                     WHERE s.token = ? AND s.expires_at > ? AND u.active = 1`)
        .get(token, new Date().toISOString());
      if (row) {
        req.user = row;
        req.gym = q('SELECT * FROM gyms WHERE id = ?').get(row.gym_id);
      }
    }
    next();
  });
  const auth = (...roles) => (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'سجّل الدخول أولاً'));
    if (roles.length && !roles.includes(req.user.role)) return next(new HttpError(403, 'غير مسموح'));
    next();
  };

  // حماية بسيطة من تخمين كلمة السر
  const attempts = new Map();
  function throttle(key) {
    const now = Date.now();
    const a = attempts.get(key);
    if (a && now - a.first < 15 * 60e3) {
      if (a.count >= 10) throw new HttpError(429, 'محاولات كثيرة، حاول بعد ربع ساعة');
      a.count++;
    } else attempts.set(key, { first: now, count: 1 });
  }

  // عضو داخل نفس الصالة يحق للمستخدم الحالي رؤيته
  function memberFor(req, id) {
    const m = q("SELECT * FROM users WHERE id = ? AND gym_id = ? AND role = 'member'")
      .get(Number(id), req.user.gym_id);
    if (!m) throw new HttpError(404, 'العضو غير موجود');
    const u = req.user;
    const ok = u.role === 'owner' || (u.role === 'coach' && m.coach_id === u.id) ||
      (u.role === 'member' && m.id === u.id);
    if (!ok) throw new HttpError(403, 'غير مسموح');
    return m;
  }
  function coachInGym(req, id) {
    if (id === null || id === undefined || id === '') return null;
    const c = q("SELECT id FROM users WHERE id = ? AND gym_id = ? AND role = 'coach'")
      .get(Number(id), req.user.gym_id);
    if (!c) throw bad('المدرب غير موجود');
    return c.id;
  }
  function currentSub(memberId) {
    const t = today();
    return q(`SELECT * FROM subscriptions WHERE member_id = ? AND end_date >= ?
              ORDER BY start_date LIMIT 1`).get(memberId, t) || null;
  }
  function subView(s) {
    if (!s) return null;
    const t = today();
    const paid = q('SELECT COALESCE(SUM(amount),0) v FROM payments WHERE subscription_id = ?').get(s.id).v;
    const daysLeft = Math.round((Date.parse(s.end_date) - Date.parse(t)) / 864e5);
    return { ...s, paid, due: Math.max(0, s.price - paid), days_left: daysLeft, started: s.start_date <= t };
  }
  function parseExercises(list) {
    if (!Array.isArray(list)) throw bad('التمارين غير صحيحة');
    return list.slice(0, 40).map((e) => ({
      name: text(e.name, 80), sets: text(e.sets, 10), reps: text(e.reps, 20), weight: text(e.weight, 20),
    })).filter((e) => e.name);
  }
  const PHOTOS = ['chest', 'back', 'legs', 'arms', 'shoulders', 'core', 'cardio', 'cross', 'yoga', 'group'];
  const photoKey = (k) => (PHOTOS.includes(k) ? k : '');
  const workoutView = (w) => ({ ...w, exercises: JSON.parse(w.exercises) });

  // ---------- الدخول والتسجيل ----------
  app.post('/api/register-gym', (req, res) => {
    throttle('reg:' + req.ip);
    const b = req.body || {};
    const gymName = text(b.gym_name, 80), name = text(b.name, 80), phone = cleanPhone(b.phone);
    if (!gymName || !name) throw bad('اكتب اسم الصالة واسمك');
    if (phone.length < 8) throw bad('رقم الجوال غير صحيح');
    if (String(b.password || '').length < 6) throw bad('كلمة السر 6 أحرف على الأقل');
    if (q('SELECT 1 FROM users WHERE phone = ?').get(phone)) throw bad('رقم الجوال مسجل من قبل');
    db.exec('BEGIN');
    try {
      const gymId = q('INSERT INTO gyms (name, city, phone) VALUES (?,?,?)')
        .run(gymName, text(b.city, 60), phone).lastInsertRowid;
      const uid = q("INSERT INTO users (gym_id, role, name, phone, password_hash) VALUES (?,'owner',?,?,?)")
        .run(gymId, name, phone, hashPassword(b.password)).lastInsertRowid;
      const addPlan = q('INSERT INTO plans (gym_id, name, days, price) VALUES (?,?,?,?)');
      addPlan.run(gymId, 'شهر', 30, 250);
      addPlan.run(gymId, '3 شهور', 90, 650);
      addPlan.run(gymId, 'سنة', 365, 2000);
      db.exec('COMMIT');
      startSession(res, Number(uid));
      res.json({ ok: true });
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  });

  app.post('/api/login', (req, res) => {
    const phone = cleanPhone(req.body?.phone);
    throttle('login:' + phone + ':' + req.ip);
    const u = q('SELECT * FROM users WHERE phone = ? AND active = 1').get(phone);
    if (!u || !checkPassword(String(req.body?.password || ''), u.password_hash)) {
      throw new HttpError(401, 'رقم الجوال أو كلمة السر غير صحيحة');
    }
    startSession(res, u.id);
    res.json({ ok: true });
  });

  app.post('/api/logout', (req, res) => {
    const token = readToken(req);
    if (token) q('DELETE FROM sessions WHERE token = ?').run(token);
    res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    res.json({ ok: true });
  });

  app.get('/api/me', auth(), (req, res) => {
    res.json({ user: publicUser(req.user), gym: req.gym, today: today() });
  });

  app.put('/api/me/password', auth(), (req, res) => {
    if (!checkPassword(String(req.body?.current || ''), req.user.password_hash)) throw bad('كلمة السر الحالية غير صحيحة');
    if (String(req.body?.next || '').length < 6) throw bad('كلمة السر 6 أحرف على الأقل');
    q('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(req.body.next), req.user.id);
    res.json({ ok: true });
  });

  // ---------- الصور الشخصية ورمز الدخول ----------
  function savePhoto(userId, dataUrl) {
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw bad('الصورة غير صحيحة');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length < 100 || buf.length > 250 * 1024) throw bad('حجم الصورة كبير');
    q('UPDATE users SET photo = ?, photo_v = photo_v + 1 WHERE id = ?').run(buf, userId);
  }
  app.put('/api/me/photo', auth(), (req, res) => { savePhoto(req.user.id, req.body?.data); res.json({ ok: true }); });
  app.put('/api/users/:id/photo', auth('owner'), (req, res) => {
    const u = q('SELECT id FROM users WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!u) throw new HttpError(404, 'غير موجود');
    savePhoto(u.id, req.body?.data);
    res.json({ ok: true });
  });
  app.get('/api/photo/:id', auth(), (req, res) => {
    const u = q('SELECT photo FROM users WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!u || !u.photo) throw new HttpError(404, 'لا توجد صورة');
    const b = Buffer.from(u.photo);
    const type = b[0] === 0x89 ? 'image/png' : b[0] === 0x52 ? 'image/webp' : 'image/jpeg';
    res.set({ 'Content-Type': type, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' }).send(b);
  });
  // رمز ثابت لكل عضو يظهر له كـ QR ويمسحه الاستقبال
  function memberCode(u) {
    if (u.code) return u.code;
    const code = crypto.randomBytes(9).toString('base64url');
    q('UPDATE users SET code = ? WHERE id = ?').run(code, u.id);
    return code;
  }
  app.get('/api/member/qr', auth('member'), async (req, res, next) => {
    try {
      const svg = await QRCode.toString('GYM:' + memberCode(req.user), { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
      res.set({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, no-store' }).send(svg);
    } catch (e) { next(e); }
  });

  // ---------- المالك ----------
  app.get('/api/owner/dashboard', auth('owner'), (req, res) => {
    const g = req.user.gym_id, t = today(), month = t.slice(0, 7);
    const one = (sql, ...a) => q(sql).get(...a).v;
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1 - i, 1)).toISOString().slice(0, 7);
      months.push({ month: d, total: one("SELECT COALESCE(SUM(amount),0) v FROM payments WHERE gym_id = ? AND substr(paid_on,1,7) = ?", g, d) });
    }
    const week = [];
    for (let i = 6; i >= 0; i--) {
      const d = addDays(t, -i);
      week.push({ day: d, count: one('SELECT COUNT(*) v FROM checkins WHERE gym_id = ? AND day = ?', g, d) });
    }
    res.json({
      members: one("SELECT COUNT(*) v FROM users WHERE gym_id = ? AND role = 'member' AND active = 1", g),
      active: one(`SELECT COUNT(DISTINCT member_id) v FROM subscriptions WHERE gym_id = ? AND start_date <= ? AND end_date >= ?`, g, t, t),
      coaches: one("SELECT COUNT(*) v FROM users WHERE gym_id = ? AND role = 'coach' AND active = 1", g),
      checkins_today: one('SELECT COUNT(*) v FROM checkins WHERE gym_id = ? AND day = ?', g, t),
      revenue_month: one("SELECT COALESCE(SUM(amount),0) v FROM payments WHERE gym_id = ? AND substr(paid_on,1,7) = ?", g, month),
      due_total: one(`SELECT COALESCE(SUM(s.price - (SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.subscription_id = s.id)),0) v
                      FROM subscriptions s WHERE s.gym_id = ?`, g),
      expiring: q(`SELECT u.id, u.name, u.phone, u.photo_v, MAX(s.end_date) end_date FROM subscriptions s
                   JOIN users u ON u.id = s.member_id WHERE s.gym_id = ? AND u.active = 1
                   GROUP BY u.id HAVING MAX(s.end_date) BETWEEN ? AND ? ORDER BY end_date`).all(g, t, addDays(t, 7)),
      expired: q(`SELECT u.id, u.name, u.phone, u.photo_v, MAX(s.end_date) end_date FROM users u
                  LEFT JOIN subscriptions s ON s.member_id = u.id
                  WHERE u.gym_id = ? AND u.role = 'member' AND u.active = 1
                  GROUP BY u.id HAVING MAX(s.end_date) IS NULL OR MAX(s.end_date) < ?
                  ORDER BY end_date DESC LIMIT 20`).all(g, t),
      months, week,
      revenue_prev: months[4].total,
      recent: q(`SELECT u.id, u.name, u.photo_v, c.at FROM checkins c JOIN users u ON u.id = c.member_id
                 WHERE c.gym_id = ? AND c.day = ? ORDER BY c.at DESC LIMIT 6`).all(g, t),
      new_month: one("SELECT COUNT(*) v FROM users WHERE gym_id = ? AND role = 'member' AND active = 1 AND substr(created_at,1,7) = ?", g, month),
      top: q(`SELECT u.id, u.name, u.photo_v, COUNT(*) n FROM checkins c JOIN users u ON u.id = c.member_id
              WHERE c.gym_id = ? AND substr(c.day,1,7) = ? AND u.active = 1 GROUP BY u.id ORDER BY n DESC, u.name LIMIT 5`).all(g, month),
    });
  });

  app.get('/api/members', auth('owner', 'coach'), (req, res) => {
    const u = req.user;
    const rows = u.role === 'owner'
      ? q("SELECT * FROM users WHERE gym_id = ? AND role = 'member' AND active = 1 ORDER BY name").all(u.gym_id)
      : q("SELECT * FROM users WHERE gym_id = ? AND role = 'member' AND active = 1 AND coach_id = ? ORDER BY name").all(u.gym_id, u.id);
    const coachName = q('SELECT name FROM users WHERE id = ?');
    const lastIn = q('SELECT MAX(day) v FROM checkins WHERE member_id = ?');
    res.json(rows.map((m) => ({
      ...publicUser(m), coach_name: m.coach_id ? coachName.get(m.coach_id)?.name : null,
      subscription: subView(currentSub(m.id)), last_checkin: lastIn.get(m.id).v,
    })));
  });

  app.post('/api/members', auth('owner'), (req, res) => {
    const b = req.body || {};
    const name = text(b.name, 80), phone = cleanPhone(b.phone);
    if (!name) throw bad('اكتب اسم العضو');
    if (phone.length < 8) throw bad('رقم الجوال غير صحيح');
    if (String(b.password || '').length < 6) throw bad('كلمة السر 6 أحرف على الأقل');
    if (q('SELECT 1 FROM users WHERE phone = ?').get(phone)) throw bad('رقم الجوال مسجل من قبل');
    const id = q(`INSERT INTO users (gym_id, role, name, phone, password_hash, coach_id, gender, goal)
                  VALUES (?,'member',?,?,?,?,?,?)`)
      .run(req.user.gym_id, name, phone, hashPassword(b.password), coachInGym(req, b.coach_id),
        text(b.gender, 10), text(b.goal, 120)).lastInsertRowid;
    res.json({ id: Number(id) });
  });

  app.put('/api/members/:id', auth('owner'), (req, res) => {
    const m = memberFor(req, req.params.id), b = req.body || {};
    const phone = b.phone !== undefined ? cleanPhone(b.phone) : m.phone;
    if (phone.length < 8) throw bad('رقم الجوال غير صحيح');
    if (q('SELECT 1 FROM users WHERE phone = ? AND id <> ?').get(phone, m.id)) throw bad('رقم الجوال مسجل من قبل');
    q('UPDATE users SET name = ?, phone = ?, coach_id = ?, gender = ?, goal = ? WHERE id = ?').run(
      text(b.name ?? m.name, 80) || m.name, phone,
      b.coach_id !== undefined ? coachInGym(req, b.coach_id) : m.coach_id,
      text(b.gender ?? m.gender, 10), text(b.goal ?? m.goal, 120), m.id);
    if (b.password) {
      if (String(b.password).length < 6) throw bad('كلمة السر 6 أحرف على الأقل');
      q('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(b.password), m.id);
      q('DELETE FROM sessions WHERE user_id = ?').run(m.id);
    }
    res.json({ ok: true });
  });

  // إيقاف الحساب بدل الحذف حتى تبقى المدفوعات والسجل
  app.delete('/api/members/:id', auth('owner'), (req, res) => {
    const m = memberFor(req, req.params.id);
    q('UPDATE users SET active = 0 WHERE id = ?').run(m.id);
    q('DELETE FROM sessions WHERE user_id = ?').run(m.id);
    res.json({ ok: true });
  });

  app.get('/api/coaches', auth('owner'), (req, res) => {
    const rows = q("SELECT * FROM users WHERE gym_id = ? AND role = 'coach' AND active = 1 ORDER BY name").all(req.user.gym_id);
    const cnt = q("SELECT COUNT(*) v FROM users WHERE coach_id = ? AND active = 1");
    res.json(rows.map((c) => ({ ...publicUser(c), members: cnt.get(c.id).v })));
  });

  app.post('/api/coaches', auth('owner'), (req, res) => {
    const b = req.body || {};
    const name = text(b.name, 80), phone = cleanPhone(b.phone);
    if (!name) throw bad('اكتب اسم المدرب');
    if (phone.length < 8) throw bad('رقم الجوال غير صحيح');
    if (String(b.password || '').length < 6) throw bad('كلمة السر 6 أحرف على الأقل');
    if (q('SELECT 1 FROM users WHERE phone = ?').get(phone)) throw bad('رقم الجوال مسجل من قبل');
    const id = q(`INSERT INTO users (gym_id, role, name, phone, password_hash, specialty)
                  VALUES (?,'coach',?,?,?,?)`)
      .run(req.user.gym_id, name, phone, hashPassword(b.password), text(b.specialty, 80)).lastInsertRowid;
    res.json({ id: Number(id) });
  });

  app.delete('/api/coaches/:id', auth('owner'), (req, res) => {
    const id = coachInGym(req, req.params.id);
    q('UPDATE users SET active = 0 WHERE id = ?').run(id);
    q('UPDATE users SET coach_id = NULL WHERE coach_id = ?').run(id);
    q('DELETE FROM sessions WHERE user_id = ?').run(id);
    res.json({ ok: true });
  });

  // ---------- الباقات ----------
  app.get('/api/plans', auth('owner'), (req, res) => {
    res.json(q('SELECT * FROM plans WHERE gym_id = ? AND active = 1 ORDER BY days').all(req.user.gym_id));
  });
  app.post('/api/plans', auth('owner'), (req, res) => {
    const b = req.body || {}, name = text(b.name, 60), days = Math.floor(Number(b.days)), price = Number(b.price);
    if (!name) throw bad('اكتب اسم الباقة');
    if (!(days > 0 && days <= 3650)) throw bad('عدد الأيام غير صحيح');
    if (!(price >= 0)) throw bad('السعر غير صحيح');
    const id = q('INSERT INTO plans (gym_id, name, days, price) VALUES (?,?,?,?)').run(req.user.gym_id, name, days, price).lastInsertRowid;
    res.json({ id: Number(id) });
  });
  app.delete('/api/plans/:id', auth('owner'), (req, res) => {
    q('UPDATE plans SET active = 0 WHERE id = ? AND gym_id = ?').run(Number(req.params.id), req.user.gym_id);
    res.json({ ok: true });
  });

  // ---------- الاشتراكات والمدفوعات ----------
  app.post('/api/members/:id/subscriptions', auth('owner'), (req, res) => {
    const m = memberFor(req, req.params.id), b = req.body || {};
    const plan = q('SELECT * FROM plans WHERE id = ? AND gym_id = ? AND active = 1').get(Number(b.plan_id), req.user.gym_id);
    if (!plan) throw bad('اختر باقة');
    // التجديد يبدأ بعد نهاية الاشتراك الحالي حتى لا تضيع أيام على العضو
    const last = q('SELECT MAX(end_date) v FROM subscriptions WHERE member_id = ?').get(m.id).v;
    const t = today();
    let start = isDay(b.start_date) ? b.start_date : (last && last >= t ? addDays(last, 1) : t);
    const end = addDays(start, plan.days - 1);
    const price = b.price !== undefined && b.price !== '' ? Number(b.price) : plan.price;
    const paid = b.paid !== undefined && b.paid !== '' ? Number(b.paid) : price;
    if (!(price >= 0)) throw bad('السعر غير صحيح');
    if (!(paid >= 0 && paid <= price)) throw bad('المبلغ المدفوع غير صحيح');
    db.exec('BEGIN');
    try {
      const sid = Number(q(`INSERT INTO subscriptions (gym_id, member_id, plan_id, plan_name, start_date, end_date, price)
                            VALUES (?,?,?,?,?,?,?)`).run(req.user.gym_id, m.id, plan.id, plan.name, start, end, price).lastInsertRowid);
      if (paid > 0) {
        q('INSERT INTO payments (gym_id, member_id, subscription_id, amount, method, paid_on) VALUES (?,?,?,?,?,?)')
          .run(req.user.gym_id, m.id, sid, paid, text(b.method, 20) || 'نقدي', t);
      }
      db.exec('COMMIT');
      res.json({ id: sid, start_date: start, end_date: end });
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  });

  app.post('/api/subscriptions/:id/payments', auth('owner'), (req, res) => {
    const s = q('SELECT * FROM subscriptions WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!s) throw new HttpError(404, 'الاشتراك غير موجود');
    const v = subView(s), amount = Number(req.body?.amount);
    if (!(amount > 0 && amount <= v.due)) throw bad('المبلغ غير صحيح');
    q('INSERT INTO payments (gym_id, member_id, subscription_id, amount, method, paid_on) VALUES (?,?,?,?,?,?)')
      .run(req.user.gym_id, s.member_id, s.id, amount, text(req.body?.method, 20) || 'نقدي', today());
    res.json({ ok: true });
  });

  app.get('/api/payments', auth('owner'), (req, res) => {
    res.json(q(`SELECT p.*, u.name member_name, s.plan_name FROM payments p
                JOIN users u ON u.id = p.member_id LEFT JOIN subscriptions s ON s.id = p.subscription_id
                WHERE p.gym_id = ? ORDER BY p.paid_on DESC, p.id DESC LIMIT 200`).all(req.user.gym_id));
  });

  // ---------- الحضور ----------
  function checkIn(gymId, memberId) {
    const s = currentSub(memberId);
    if (!s || s.start_date > today()) throw bad('لا يوجد اشتراك ساري');
    const r = q('INSERT OR IGNORE INTO checkins (gym_id, member_id, day) VALUES (?,?,?)').run(gymId, memberId, today());
    return { ok: true, already: r.changes === 0 };
  }
  app.post('/api/members/:id/checkin', auth('owner'), (req, res) => {
    res.json(checkIn(req.user.gym_id, memberFor(req, req.params.id).id));
  });
  app.post('/api/member/checkin', auth('member'), (req, res) => {
    res.json(checkIn(req.user.gym_id, req.user.id));
  });
  app.post('/api/checkin-code', auth('owner'), (req, res) => {
    const code = text(req.body?.code, 60).replace(/^GYM:/, '');
    const m = code && q("SELECT * FROM users WHERE code = ? AND gym_id = ? AND role = 'member' AND active = 1").get(code, req.user.gym_id);
    if (!m) throw new HttpError(404, 'الرمز غير معروف في هذه الصالة');
    res.json({ ...checkIn(req.user.gym_id, m.id), member: publicUser(m) });
  });
  app.get('/api/checkins', auth('owner'), (req, res) => {
    const day = isDay(req.query.day) ? req.query.day : today();
    res.json(q(`SELECT c.id, c.at, c.day, u.id member_id, u.name, u.phone, u.photo_v FROM checkins c
                JOIN users u ON u.id = c.member_id WHERE c.gym_id = ? AND c.day = ? ORDER BY c.at DESC`)
      .all(req.user.gym_id, day));
  });

  // ---------- ملف العضو (المالك، مدربه، العضو نفسه) ----------
  function memberDetail(m) {
    const t = today();
    const coach = m.coach_id ? q('SELECT id, name, phone, specialty, photo_v FROM users WHERE id = ?').get(m.coach_id) : null;
    const done = q('SELECT 1 FROM workout_logs WHERE workout_id = ? AND day = ?');
    // أيام الحضور المتتالية حتى اليوم (أو حتى أمس إن لم يحضر اليوم بعد)
    const days = new Set(q('SELECT day FROM checkins WHERE member_id = ? AND day >= ?').all(m.id, addDays(t, -400)).map((r) => r.day));
    let streak = 0;
    for (let d = days.has(t) ? t : addDays(t, -1); days.has(d); d = addDays(d, -1)) streak++;
    return {
      member: publicUser(m), coach, diet: m.diet || '', streak,
      subscription: subView(currentSub(m.id)),
      subscriptions: q('SELECT * FROM subscriptions WHERE member_id = ? ORDER BY start_date DESC LIMIT 20').all(m.id).map(subView),
      workouts: q('SELECT * FROM workouts WHERE member_id = ? ORDER BY id').all(m.id)
        .map((w) => ({ ...workoutView(w), done_today: !!done.get(w.id, t) })),
      progress: q('SELECT * FROM progress WHERE member_id = ? ORDER BY day, id').all(m.id),
      checkins_month: q("SELECT COUNT(*) v FROM checkins WHERE member_id = ? AND substr(day,1,7) = ?").get(m.id, t.slice(0, 7)).v,
      checkins: q('SELECT day FROM checkins WHERE member_id = ? ORDER BY day DESC LIMIT 30').all(m.id).map((r) => r.day),
      checked_in_today: !!q('SELECT 1 FROM checkins WHERE member_id = ? AND day = ?').get(m.id, t),
      workouts_done_week: q('SELECT COUNT(*) v FROM workout_logs WHERE member_id = ? AND day >= ?').get(m.id, addDays(t, -6)).v,
    };
  }
  app.get('/api/members/:id', auth(), (req, res) => res.json(memberDetail(memberFor(req, req.params.id))));
  app.get('/api/member/home', auth('member'), (req, res) => res.json(memberDetail(req.user)));

  app.post('/api/members/:id/workouts', auth('owner', 'coach'), (req, res) => {
    const m = memberFor(req, req.params.id), b = req.body || {};
    const title = text(b.title, 80);
    if (!title) throw bad('اكتب اسم التمرين');
    const id = q('INSERT INTO workouts (gym_id, member_id, coach_id, title, day, exercises, focus) VALUES (?,?,?,?,?,?,?)')
      .run(req.user.gym_id, m.id, req.user.role === 'coach' ? req.user.id : m.coach_id, title, text(b.day, 20),
        JSON.stringify(parseExercises(b.exercises || [])), photoKey(b.focus)).lastInsertRowid;
    res.json({ id: Number(id) });
  });
  function workoutFor(req, id) {
    const w = q('SELECT * FROM workouts WHERE id = ? AND gym_id = ?').get(Number(id), req.user.gym_id);
    if (!w) throw new HttpError(404, 'التمرين غير موجود');
    memberFor(req, w.member_id);
    return w;
  }
  app.put('/api/workouts/:id', auth('owner', 'coach'), (req, res) => {
    const w = workoutFor(req, req.params.id), b = req.body || {};
    q('UPDATE workouts SET title = ?, day = ?, exercises = ?, focus = ? WHERE id = ?').run(
      text(b.title ?? w.title, 80) || w.title, text(b.day ?? w.day, 20),
      b.exercises ? JSON.stringify(parseExercises(b.exercises)) : w.exercises,
      b.focus !== undefined ? photoKey(b.focus) : w.focus, w.id);
    res.json({ ok: true });
  });
  app.delete('/api/workouts/:id', auth('owner', 'coach'), (req, res) => {
    q('DELETE FROM workouts WHERE id = ?').run(workoutFor(req, req.params.id).id);
    res.json({ ok: true });
  });
  // العضو يعلّم أنه خلّص التمرين اليوم (أو يلغي)
  app.post('/api/workouts/:id/done', auth('member'), (req, res) => {
    const w = workoutFor(req, req.params.id), t = today();
    const had = q('DELETE FROM workout_logs WHERE workout_id = ? AND day = ?').run(w.id, t).changes;
    if (!had) q('INSERT INTO workout_logs (workout_id, member_id, day) VALUES (?,?,?)').run(w.id, req.user.id, t);
    res.json({ done: !had });
  });

  app.put('/api/members/:id/diet', auth('owner', 'coach'), (req, res) => {
    const m = memberFor(req, req.params.id);
    q('UPDATE users SET diet = ? WHERE id = ?').run(text(req.body?.diet, 4000), m.id);
    res.json({ ok: true });
  });

  app.post('/api/members/:id/progress', auth(), (req, res) => {
    const m = memberFor(req, req.params.id), b = req.body || {};
    const weight = b.weight === '' || b.weight == null ? null : Number(b.weight);
    const fat = b.body_fat === '' || b.body_fat == null ? null : Number(b.body_fat);
    if (weight === null && fat === null) throw bad('اكتب الوزن أو نسبة الدهون');
    if (weight !== null && !(weight > 20 && weight < 400)) throw bad('الوزن غير صحيح');
    if (fat !== null && !(fat > 1 && fat < 80)) throw bad('نسبة الدهون غير صحيحة');
    q('INSERT INTO progress (gym_id, member_id, day, weight, body_fat, note) VALUES (?,?,?,?,?,?)')
      .run(req.user.gym_id, m.id, isDay(b.day) ? b.day : today(), weight, fat, text(b.note, 200));
    res.json({ ok: true });
  });

  // ---------- المدرب ----------
  app.get('/api/coach/dashboard', auth('coach'), (req, res) => {
    const u = req.user, t = today();
    const members = q("SELECT id, name, goal, photo_v FROM users WHERE coach_id = ? AND active = 1 AND role = 'member' ORDER BY name").all(u.id);
    const inToday = q('SELECT 1 FROM checkins WHERE member_id = ? AND day = ?');
    const wk = q('SELECT COUNT(*) v FROM workout_logs WHERE member_id = ? AND day >= ?');
    const plans = q('SELECT COUNT(*) v FROM workouts WHERE member_id = ?');
    const lastW = q('SELECT weight FROM progress WHERE member_id = ? AND weight IS NOT NULL ORDER BY day DESC, id DESC LIMIT 1');
    const firstW = q('SELECT weight FROM progress WHERE member_id = ? AND weight IS NOT NULL ORDER BY day, id LIMIT 1');
    res.json({
      members: members.map((m) => ({
        ...m, here_today: !!inToday.get(m.id, t), done_week: wk.get(m.id, addDays(t, -6)).v,
        workouts: plans.get(m.id).v, weight: lastW.get(m.id)?.weight ?? null,
        weight_start: firstW.get(m.id)?.weight ?? null, subscription: subView(currentSub(m.id)),
      })),
      classes: q('SELECT * FROM classes WHERE coach_id = ? ORDER BY day, time').all(u.id),
    });
  });

  // ---------- الحصص الجماعية ----------
  app.get('/api/classes', auth(), (req, res) => {
    const rows = q(`SELECT c.*, u.name coach_name, u.photo_v coach_photo_v,
                    (SELECT COUNT(*) FROM bookings b WHERE b.class_id = c.id) booked
                    FROM classes c LEFT JOIN users u ON u.id = c.coach_id
                    WHERE c.gym_id = ? ORDER BY c.day, c.time`).all(req.user.gym_id);
    const mine = q('SELECT 1 FROM bookings WHERE class_id = ? AND member_id = ?');
    res.json(rows.map((c) => ({ ...c, mine: req.user.role === 'member' && !!mine.get(c.id, req.user.id) })));
  });
  app.post('/api/classes', auth('owner', 'coach'), (req, res) => {
    const b = req.body || {}, title = text(b.title, 60), day = text(b.day, 20), time = text(b.time, 5);
    const cap = Math.floor(Number(b.capacity) || 15);
    if (!title || !day) throw bad('اكتب اسم الحصة واليوم');
    if (!/^\d{2}:\d{2}$/.test(time)) throw bad('الوقت غير صحيح');
    if (!(cap > 0 && cap <= 500)) throw bad('العدد غير صحيح');
    const coachId = req.user.role === 'coach' ? req.user.id : coachInGym(req, b.coach_id);
    const id = q('INSERT INTO classes (gym_id, coach_id, title, day, time, capacity, photo) VALUES (?,?,?,?,?,?,?)')
      .run(req.user.gym_id, coachId, title, day, time, cap, photoKey(b.photo)).lastInsertRowid;
    res.json({ id: Number(id) });
  });
  app.delete('/api/classes/:id', auth('owner', 'coach'), (req, res) => {
    const c = q('SELECT * FROM classes WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!c) throw new HttpError(404, 'الحصة غير موجودة');
    if (req.user.role === 'coach' && c.coach_id !== req.user.id) throw new HttpError(403, 'غير مسموح');
    q('DELETE FROM classes WHERE id = ?').run(c.id);
    res.json({ ok: true });
  });
  app.post('/api/classes/:id/book', auth('member'), (req, res) => {
    const c = q('SELECT * FROM classes WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!c) throw new HttpError(404, 'الحصة غير موجودة');
    const had = q('DELETE FROM bookings WHERE class_id = ? AND member_id = ?').run(c.id, req.user.id).changes;
    if (!had) {
      const n = q('SELECT COUNT(*) v FROM bookings WHERE class_id = ?').get(c.id).v;
      if (n >= c.capacity) throw bad('الحصة مكتملة');
      const s = currentSub(req.user.id);
      if (!s || s.start_date > today()) throw bad('لا يوجد اشتراك ساري');
      q('INSERT INTO bookings (class_id, member_id) VALUES (?,?)').run(c.id, req.user.id);
    }
    res.json({ booked: !had });
  });

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'غير موجود')));
  app.use(express.static(path.join(__dirname, 'public')));
  app.use((err, _req, res, _next) => {
    const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'حدث خطأ، حاول مرة أخرى' : err.message });
  });
  return app;
}

module.exports = { createApp, hashPassword, today, addDays };

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => console.log(`Gym app on http://localhost:${port}`));
}
