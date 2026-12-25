const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const QRCode = require('qrcode');
const { open } = require('./db');

const { AsyncLocalStorage } = require('node:async_hooks');
const TZ = process.env.GYM_TZ || 'Asia/Riyadh';
// كل صالة ليها دولة: كود الجوال، العملة، الضريبة، والتوقيت
const COUNTRIES = {
  SA: { tz: 'Asia/Riyadh', currency: 'ر.س', vat: 15, dial: '966', mobile: /^5\d{8}$/ },
  EG: { tz: 'Africa/Cairo', currency: 'ج.م', vat: 14, dial: '20', mobile: /^1[0125]\d{8}$/ },
};
const tzStore = new AsyncLocalStorage();
const curTZ = () => tzStore.getStore()?.tz || TZ;
const SESSION_DAYS = 30;

function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: curTZ() }).format(new Date());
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
// اليوم والساعة الآن بتوقيت الصالة، ورقم اليوم في الأسبوع (0 = الأحد)
function nowLocal() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: curTZ(), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const day = today();
  return { day, weekday: new Date(day + 'T00:00:00Z').getUTCDay(), hm: `${p.hour}:${p.minute}` };
}
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
// أرقام الجوال بتتخزن محلي: 05xxxxxxxx للسعودية و01xxxxxxxxx لمصر، وتتقبل بالكود الدولي كمان
const cleanPhone = (s) => {
  let d = String(s || '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[^\d+]/g, '').replace(/^\+/, '').replace(/^00/, '');
  for (const c of Object.values(COUNTRIES)) if (d.startsWith(c.dial) && c.mobile.test(d.slice(c.dial.length))) return '0' + d.slice(c.dial.length);
  if (/^5\d{8}$/.test(d)) return '0' + d;
  return d;
};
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
    id: u.id, gym_id: u.gym_id, role: u.role, name: u.name, phone: u.phone, perm: u.perm || '',
    coach_id: u.coach_id, gender: u.gender, goal: u.goal, specialty: u.specialty, active: u.active, photo_v: u.photo_v,
    birthday: u.birthday || null, signed_at: u.signed_at || null, prefs: u.prefs ? (() => { try { return JSON.parse(u.prefs); } catch { return {}; } })() : {},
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
    tzStore.run({ tz: COUNTRIES[req.gym?.country]?.tz || TZ }, next);
  });
  const auth = (...roles) => (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'سجّل الدخول أولاً'));
    if (roles.length && !roles.includes(req.user.role)) return next(new HttpError(403, 'غير مسموح'));
    next();
  };

  // سجل العمليات: كل تعديل ناجح من المالك أو المدرب أو المتدرب يتسجل (الطريقة والمسار)
  app.use('/api', (req, res, next) => {
    if (req.method !== 'GET' && req.user) {
      const path = req.path.slice(0, 120);
      res.on('finish', () => {
        if (res.statusCode < 400) q('INSERT INTO audit (gym_id, user_id, method, path) VALUES (?,?,?,?)').run(req.user.gym_id, req.user.id, req.method, path);
      });
    }
    next();
  });
  // موظف الاستقبال = حساب مالك بصلاحية محدودة: ما يشوفش الفلوس الكبيرة ولا الإعدادات
  const RECEPTION_BLOCK = [/^\/(expenses|reports|export|audit|staff|profit)/, /^\/settings/, /^\/contract$/];
  const RECEPTION_WRITE_BLOCK = [/^\/(coaches|plans|codes|pt-packages|products)(\/\d+)?$/];
  app.use('/api', (req, _res, next) => {
    if (req.user?.perm === 'reception' && (RECEPTION_BLOCK.some((r) => r.test(req.path) && !(req.path === '/contract' && req.method === 'GET'))
      || (req.method !== 'GET' && RECEPTION_WRITE_BLOCK.some((r) => r.test(req.path))))) return next(new HttpError(403, 'الصلاحية دي للمالك بس'));
    next();
  });
  // تنبيه داخل التطبيق. key يمنع تكرار نفس التنبيه لنفس الشخص
  function notify(gymId, userIds, title, body = '', link = '', icon = 'bell', key = null) {
    const ins = q('INSERT OR IGNORE INTO notifications (gym_id, user_id, icon, title, body, link, key) VALUES (?,?,?,?,?,?,?)');
    for (const u of [].concat(userIds)) if (u) ins.run(gymId, u, icon, title, body, link, key);
  }
  const ownersOf = (gymId) => q("SELECT id FROM users WHERE gym_id = ? AND role = 'owner' AND active = 1").all(gymId).map((r) => r.id);

  // حماية بسيطة من تخمين كلمة السر
  const attempts = new Map();
  function throttle(key) {
    const now = Date.now();
    const a = attempts.get(key);
    if (a && now - a.first < 15 * 60e3) {
      if (a.count >= (Number(process.env.LOGIN_LIMIT) || 10)) throw new HttpError(429, 'محاولات كثيرة، حاول بعد ربع ساعة');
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
    const fr = q(`SELECT id, start_date, days, status FROM freezes WHERE subscription_id = ? AND status IN ('pending','approved')
                  AND date(start_date, '+' || (days - 1) || ' days') >= ? ORDER BY start_date LIMIT 1`).get(s.id, t);
    const freeze = fr ? { ...fr, end_date: addDays(fr.start_date, fr.days - 1), now: fr.status === 'approved' && fr.start_date <= t } : null;
    return { ...s, paid, due: Math.max(0, s.price - paid), days_left: daysLeft, started: s.start_date <= t, freeze };
  }
  // تحريك تواريخ الاشتراك (ومعه أي اشتراك بعده) عدد أيام للأمام أو للخلف
  function shiftSubs(memberId, fromDay, delta) {
    if (!delta) return;
    const rows = q('SELECT id, start_date, end_date FROM subscriptions WHERE member_id = ? AND end_date >= ?').all(memberId, fromDay);
    const upd = q('UPDATE subscriptions SET start_date = ?, end_date = ? WHERE id = ?');
    for (const r of rows) upd.run(r.start_date > fromDay ? addDays(r.start_date, delta) : r.start_date, addDays(r.end_date, delta), r.id);
  }
  function frozenOn(memberId, day) {
    return q(`SELECT * FROM freezes WHERE member_id = ? AND status = 'approved' AND start_date <= ?
              AND date(start_date, '+' || (days - 1) || ' days') >= ?`).get(memberId, day, day) || null;
  }
  // أوقات الرجال والسيدات: إذا لم تحدد الصالة أوقاتاً لنوع ما فالدخول مفتوح له طول اليوم
  function hoursFor(gymId, gender) {
    return q('SELECT weekday, start, end FROM gender_hours WHERE gym_id = ? AND gender = ? ORDER BY weekday, start').all(gymId, gender);
  }
  function hoursCheck(gymId, m) {
    const any = q('SELECT 1 FROM gender_hours WHERE gym_id = ? LIMIT 1').get(gymId);
    if (!any) return null;
    if (!['ذكر', 'أنثى'].includes(m.gender)) return 'حدد نوع العضو (رجال أو سيدات) في بياناته أولاً';
    const rules = hoursFor(gymId, m.gender);
    if (!rules.length) return null;
    const { weekday, hm } = nowLocal();
    const ok = rules.some((r) => r.weekday === weekday && (r.end > r.start ? hm >= r.start && hm < r.end : hm >= r.start || hm < r.end));
    return ok ? null : (m.gender === 'أنثى' ? 'هذا ليس وقت قسم السيدات' : 'هذا ليس وقت قسم الرجال');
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
      const cc = COUNTRIES[b.country] ? b.country : (phone.startsWith('01') ? 'EG' : 'SA'), C = COUNTRIES[cc];
      const gymId = q('INSERT INTO gyms (name, city, phone, country, currency, vat_rate) VALUES (?,?,?,?,?,?)')
        .run(gymName, text(b.city, 60), phone, cc, C.currency, C.vat).lastInsertRowid;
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

  // هل ملف تطبيق أندرويد موجود على السيرفر (يظهر زرار التحميل)
  app.get('/api/app', (req, res) => res.json({ apk: require('node:fs').existsSync(path.join(__dirname, 'public', 'download', 'gym.apk')) }));
  app.get('/api/me', auth(), (req, res) => {
    const g = req.user.gym_id;
    const badge = req.user.role === 'owner'
      ? q("SELECT (SELECT COUNT(*) FROM freezes WHERE gym_id = ? AND status = 'pending') + (SELECT COUNT(*) FROM renew_requests WHERE gym_id = ? AND status = 'pending') v").get(g, g).v : 0;
    const { logo, ...gym } = req.gym;
    res.json({ user: publicUser(req.user), gym: { ...gym, has_logo: !!logo }, today: today(), badge });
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
      at_risk: atRisk(req.gym).slice(0, 6), at_risk_count: atRisk(req.gym).length,
      requests: one("SELECT COUNT(*) v FROM freezes WHERE gym_id = ? AND status = 'pending'", g) + one("SELECT COUNT(*) v FROM renew_requests WHERE gym_id = ? AND status = 'pending'", g),
      frozen_now: one(`SELECT COUNT(*) v FROM freezes WHERE gym_id = ? AND status = 'approved' AND start_date <= ? AND date(start_date, '+' || (days - 1) || ' days') >= ?`, g, t, t),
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
    const id = q(`INSERT INTO users (gym_id, role, name, phone, password_hash, coach_id, gender, goal, birthday)
                  VALUES (?,'member',?,?,?,?,?,?,?)`)
      .run(req.user.gym_id, name, phone, hashPassword(b.password), coachInGym(req, b.coach_id),
        text(b.gender, 10), text(b.goal, 120), isDay(b.birthday) ? b.birthday : null).lastInsertRowid;
    q("UPDATE leads SET status = 'won', member_id = ? WHERE gym_id = ? AND phone = ? AND status <> 'won'").run(Number(id), req.user.gym_id, phone);
    // عضو جاء بدعوة "هات صاحبك": نربطه بالدعوة حتى يأخذ صاحبها المكافأة عند أول اشتراك
    const inv = b.invite_id
      ? q("SELECT id FROM invites WHERE id = ? AND gym_id = ? AND status <> 'joined'").get(Number(b.invite_id), req.user.gym_id)
      : q("SELECT id FROM invites WHERE phone = ? AND gym_id = ? AND status <> 'joined' ORDER BY id DESC LIMIT 1").get(phone, req.user.gym_id);
    if (inv) q("UPDATE invites SET status = 'joined', joined_member_id = ? WHERE id = ?").run(Number(id), inv.id);
    res.json({ id: Number(id), invite_id: inv?.id ?? null });
  });

  app.put('/api/members/:id', auth('owner'), (req, res) => {
    const m = memberFor(req, req.params.id), b = req.body || {};
    const phone = b.phone !== undefined ? cleanPhone(b.phone) : m.phone;
    if (phone.length < 8) throw bad('رقم الجوال غير صحيح');
    if (q('SELECT 1 FROM users WHERE phone = ? AND id <> ?').get(phone, m.id)) throw bad('رقم الجوال مسجل من قبل');
    if (b.birthday !== undefined) q('UPDATE users SET birthday = ? WHERE id = ?').run(isDay(b.birthday) ? b.birthday : null, m.id);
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
    const kind = ['time', 'visits', 'offpeak', 'family', 'student', 'class'].includes(b.kind) ? b.kind : 'time';
    const visits = kind === 'visits' ? Math.max(1, Math.min(500, Math.floor(Number(b.visits)) || 10)) : null;
    const hours = kind === 'offpeak' && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(b.hours || '') ? b.hours : kind === 'offpeak' ? '06:00-16:00' : '';
    const id = q('INSERT INTO plans (gym_id, name, days, price, kind, visits, hours, note) VALUES (?,?,?,?,?,?,?,?)').run(req.user.gym_id, name, days, price, kind, visits, hours, text(b.note, 120)).lastInsertRowid;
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
    res.json(createSub(req.user.gym_id, m, plan, b));
  });
  // كود خصم ساري: يرجع قيمة الخصم على السعر
  function codeDiscount(gymId, raw, price) {
    const c = q('SELECT * FROM codes WHERE gym_id = ? AND code = ? AND active = 1').get(gymId, text(raw, 30).toUpperCase());
    if (!c) throw bad('كود الخصم غير صحيح');
    if (c.expires && c.expires < today()) throw bad('كود الخصم انتهى');
    if (c.max_uses && c.used >= c.max_uses) throw bad('كود الخصم استُخدم بالكامل');
    const off = c.kind === 'pct' ? price * Math.min(100, c.value) / 100 : Math.min(price, c.value);
    return { id: c.id, code: c.code, off: Math.round(off * 100) / 100 };
  }
  function createSub(gymId, m, plan, b) {
    // التجديد يبدأ بعد نهاية الاشتراك الحالي حتى لا تضيع أيام على العضو
    const last = q('SELECT MAX(end_date) v FROM subscriptions WHERE member_id = ?').get(m.id).v;
    const t = today();
    let start = isDay(b.start_date) ? b.start_date : (last && last >= t ? addDays(last, 1) : t);
    const bonus = q('SELECT bonus_days v FROM users WHERE id = ?').get(m.id).v || 0;
    const end = addDays(start, plan.days - 1 + bonus);
    let price = b.price !== undefined && b.price !== '' ? Number(b.price) : plan.price;
    const disc = b.code ? codeDiscount(gymId, b.code, price) : null;
    if (disc) price = Math.max(0, Math.round((price - disc.off) * 100) / 100);
    const paid = b.paid !== undefined && b.paid !== '' ? Number(b.paid) : price;
    if (!(price >= 0)) throw bad('السعر غير صحيح');
    if (!(paid >= 0 && paid <= price)) throw bad('المبلغ المدفوع غير صحيح');
    db.exec('BEGIN');
    try {
      const first = !q('SELECT 1 FROM subscriptions WHERE member_id = ?').get(m.id);
      const sid = Number(q(`INSERT INTO subscriptions (gym_id, member_id, plan_id, plan_name, start_date, end_date, price, discount, code)
                            VALUES (?,?,?,?,?,?,?,?,?)`).run(gymId, m.id, plan.id, plan.name, start, end, price, disc?.off || 0, disc?.code || '').lastInsertRowid);
      if (disc) q('UPDATE codes SET used = used + 1 WHERE id = ?').run(disc.id);
      if (bonus) q('UPDATE users SET bonus_days = 0 WHERE id = ?').run(m.id);
      if (paid > 0) {
        q('INSERT INTO payments (gym_id, member_id, subscription_id, amount, method, paid_on) VALUES (?,?,?,?,?,?)')
          .run(gymId, m.id, sid, paid, text(b.method, 20) || 'نقدي', t);
      }
      if (first) rewardReferrer(gymId, m.id);
      db.exec('COMMIT');
      notify(gymId, m.id, 'تم تفعيل اشتراكك', `${plan.name} · ${start} – ${end}`, '#/plan', 'circle-check', 'sub:' + sid);
      return { id: sid, start_date: start, end_date: end, bonus_days: bonus, discount: disc?.off || 0 };
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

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
  function checkIn(gymId, memberId, force = false) {
    const s = currentSub(memberId);
    if (!s || s.start_date > today()) throw bad('لا يوجد اشتراك ساري');
    const fr = frozenOn(memberId, today());
    if (fr) throw bad(`الاشتراك مجمّد حتى ${addDays(fr.start_date, fr.days - 1)}`);
    if (!force) {
      const why = hoursCheck(gymId, q('SELECT gender FROM users WHERE id = ?').get(memberId));
      if (why) throw new HttpError(409, why);
    }
    const nl = nowLocal();
    const done = q('SELECT 1 FROM checkins WHERE member_id = ? AND day = ?').get(memberId, nl.day);
    if (!done) app.locals.planCheck?.(s, nl, force);
    const r = q('INSERT OR IGNORE INTO checkins (gym_id, member_id, day, at) VALUES (?,?,?,?)').run(gymId, memberId, nl.day, `${nl.day} ${nl.hm}:00`);
    if (r.changes) app.locals.afterCheckin?.(s);
    return { ok: true, already: r.changes === 0 };
  }
  app.post('/api/members/:id/checkin', auth('owner'), (req, res) => {
    res.json(checkIn(req.user.gym_id, memberFor(req, req.params.id).id, !!req.body?.force));
  });
  app.post('/api/member/checkin', auth('member'), (req, res) => {
    res.json(checkIn(req.user.gym_id, req.user.id));
  });
  app.post('/api/checkin-code', auth('owner'), (req, res) => {
    const raw = text(req.body?.code, 60);
    if (raw.startsWith('INV:')) return res.json(useInvite(req, raw.slice(4)));
    if (raw.startsWith('GST:') && app.locals.useGuest) return res.json(app.locals.useGuest(req, raw.slice(4)));
    const code = raw.replace(/^GYM:/, '');
    const m = code && q("SELECT * FROM users WHERE code = ? AND gym_id = ? AND role = 'member' AND active = 1").get(code, req.user.gym_id);
    if (!m) throw new HttpError(404, 'الرمز غير معروف في هذه الصالة');
    res.json({ ...checkIn(req.user.gym_id, m.id, !!req.body?.force), member: publicUser(m) });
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
      freezes: q('SELECT * FROM freezes WHERE member_id = ? ORDER BY id DESC LIMIT 10').all(m.id).map((f) => ({ ...f, end_date: addDays(f.start_date, f.days - 1) })),
      renewal: q(`SELECT r.*, p.name plan_name, p.price, p.days FROM renew_requests r JOIN plans p ON p.id = r.plan_id
                  WHERE r.member_id = ? AND r.status = 'pending' ORDER BY r.id DESC LIMIT 1`).get(m.id) || null,
      bonus_days: m.bonus_days || 0,
      hours: ['ذكر', 'أنثى'].includes(m.gender) ? hoursFor(m.gym_id, m.gender) : [],
      last_checkin: q('SELECT MAX(day) v FROM checkins WHERE member_id = ?').get(m.id).v,
      health: m.health ? JSON.parse(m.health) : null,
      pt: q(`SELECT p.*, (SELECT COUNT(*) FROM pt_sessions s WHERE s.pt_sub_id = p.id) used, u.name coach_name, u.photo_v coach_photo_v
             FROM pt_subs p JOIN users u ON u.id = p.coach_id WHERE p.member_id = ? ORDER BY p.id DESC`).all(m.id),
      photos: q('SELECT id, day FROM progress_photos WHERE member_id = ? ORDER BY day, id').all(m.id),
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
    // قياسات InBody الإضافية (اختيارية)
    const opt = (k, lo, hi) => { const v = b[k] === '' || b[k] == null ? null : Number(b[k]); if (v !== null && !(v >= lo && v <= hi)) throw bad('قياس غير صحيح'); return v; };
    q('INSERT INTO progress (gym_id, member_id, day, weight, body_fat, note, muscle, water, visceral, waist) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(req.user.gym_id, m.id, isDay(b.day) ? b.day : today(), weight, fat, text(b.note, 200),
        opt('muscle', 5, 150), opt('water', 10, 90), opt('visceral', 1, 60), opt('waist', 30, 250));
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
    const wl = q('SELECT COUNT(*) v FROM class_waitlist WHERE class_id = ?'), myWl = q('SELECT 1 FROM class_waitlist WHERE class_id = ? AND member_id = ?');
    res.json(rows.map((c) => ({ ...c, mine: req.user.role === 'member' && !!mine.get(c.id, req.user.id),
      waiting: wl.get(c.id).v, my_wait: req.user.role === 'member' && !!myWl.get(c.id, req.user.id) })));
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
    if (had) {
      // أول واحد في قائمة الانتظار ياخد المكان على طول
      const next = q('SELECT * FROM class_waitlist WHERE class_id = ? ORDER BY id LIMIT 1').get(c.id);
      if (next) {
        q('DELETE FROM class_waitlist WHERE id = ?').run(next.id);
        q('INSERT OR IGNORE INTO bookings (class_id, member_id) VALUES (?,?)').run(c.id, next.member_id);
        notify(c.gym_id, next.member_id, 'اتفتح لك مكان في الحصة', `${c.title} · ${c.day} ${c.time}`, '#/classes', 'calendar-check');
      }
    }
    if (!had) {
      const n = q('SELECT COUNT(*) v FROM bookings WHERE class_id = ?').get(c.id).v;
      if (n >= c.capacity) throw bad('الحصة مكتملة');
      const s = currentSub(req.user.id);
      if (!s || s.start_date > today()) throw bad('لا يوجد اشتراك ساري');
      q('INSERT INTO bookings (class_id, member_id) VALUES (?,?)').run(c.id, req.user.id);
    }
    res.json({ booked: !had });
  });

  // ================= مزايا يناير =================
  // ---------- تجميد الاشتراك ----------
  const freezeView = (f) => f && ({ ...f, end_date: addDays(f.start_date, f.days - 1) });
  function usedFreezeDays(subId, exceptId = 0) {
    return q("SELECT COALESCE(SUM(days),0) v FROM freezes WHERE subscription_id = ? AND status IN ('pending','approved') AND id <> ?").get(subId, exceptId).v;
  }
  function checkFreeze(gym, m, start, days, exceptId = 0) {
    const t = today();
    if (!isDay(start) || start < t) throw bad('تاريخ بداية التجميد غير صحيح');
    if (!(Number.isInteger(days) && days >= 1)) throw bad('عدد أيام التجميد غير صحيح');
    const s = q('SELECT * FROM subscriptions WHERE member_id = ? AND start_date <= ? AND end_date >= ? ORDER BY start_date LIMIT 1').get(m.id, start, start);
    if (!s) throw bad('لا يوجد اشتراك في هذا التاريخ');
    const left = gym.freeze_max - usedFreezeDays(s.id, exceptId);
    if (days > left) throw bad(left > 0 ? `المتاح للتجميد ${left} يوم فقط في هذا الاشتراك` : 'استخدمت كل أيام التجميد في هذا الاشتراك');
    const end = addDays(start, days - 1);
    const clash = q(`SELECT 1 FROM freezes WHERE member_id = ? AND status IN ('pending','approved') AND id <> ?
                     AND start_date <= ? AND date(start_date, '+' || (days - 1) || ' days') >= ?`).get(m.id, exceptId, end, start);
    if (clash) throw bad('يوجد تجميد آخر في نفس الفترة');
    return s;
  }
  function approveFreeze(f) {
    // التجميد يمد نهاية الاشتراك بعدد أيامه، ويؤخر أي اشتراك بعده
    shiftSubs(f.member_id, f.start_date, f.days);
    q("UPDATE freezes SET status = 'approved', decided_at = datetime('now') WHERE id = ?").run(f.id);
  }
  app.post('/api/member/freezes', auth('member'), (req, res) => {
    const b = req.body || {}, days = Number(b.days);
    const s = checkFreeze(req.gym, req.user, b.start_date, days);
    if (q("SELECT 1 FROM freezes WHERE member_id = ? AND status = 'pending'").get(req.user.id)) throw bad('عندك طلب تجميد ينتظر الموافقة');
    const id = q("INSERT INTO freezes (gym_id, member_id, subscription_id, start_date, days, reason, status) VALUES (?,?,?,?,?,?,'pending')")
      .run(req.user.gym_id, req.user.id, s.id, b.start_date, days, text(b.reason, 200)).lastInsertRowid;
    notify(req.user.gym_id, ownersOf(req.user.gym_id), 'طلب تجميد جديد', `${req.user.name} · ${days}`, '#/requests', 'snowflake');
    res.json({ id: Number(id) });
  });
  app.delete('/api/member/freezes/:id', auth('member'), (req, res) => {
    const r = q("UPDATE freezes SET status = 'cancelled', decided_at = datetime('now') WHERE id = ? AND member_id = ? AND status = 'pending'")
      .run(Number(req.params.id), req.user.id);
    if (!r.changes) throw new HttpError(404, 'الطلب غير موجود');
    res.json({ ok: true });
  });
  // المالك يجمّد مباشرة من ملف العضو
  app.post('/api/members/:id/freezes', auth('owner'), (req, res) => {
    const m = memberFor(req, req.params.id), b = req.body || {}, days = Number(b.days);
    const s = checkFreeze(req.gym, m, b.start_date, days);
    db.exec('BEGIN');
    try {
      const id = Number(q("INSERT INTO freezes (gym_id, member_id, subscription_id, start_date, days, reason, status) VALUES (?,?,?,?,?,?,'pending')")
        .run(req.user.gym_id, m.id, s.id, b.start_date, days, text(b.reason, 200)).lastInsertRowid);
      approveFreeze(q('SELECT * FROM freezes WHERE id = ?').get(id));
      db.exec('COMMIT');
      res.json({ id });
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  });
  const ownFreeze = (req) => {
    const f = q('SELECT * FROM freezes WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!f) throw new HttpError(404, 'الطلب غير موجود');
    return f;
  };
  app.post('/api/freezes/:id/approve', auth('owner'), (req, res) => {
    const f = ownFreeze(req);
    if (f.status !== 'pending') throw bad('تم الرد على هذا الطلب من قبل');
    // إذا تأخرت الموافقة وفات يوم البداية، يبدأ التجميد من اليوم
    const start = f.start_date < today() ? today() : f.start_date;
    const m = q('SELECT * FROM users WHERE id = ?').get(f.member_id);
    db.exec('BEGIN');
    try {
      checkFreeze(req.gym, m, start, f.days, f.id);
      q('UPDATE freezes SET start_date = ? WHERE id = ?').run(start, f.id);
      approveFreeze({ ...f, start_date: start });
      notify(f.gym_id, f.member_id, 'اتوافق على التجميد', `${start} – ${addDays(start, f.days - 1)}`, '#/plan', 'snowflake', 'fz:' + f.id);
      db.exec('COMMIT');
      res.json({ ok: true, start_date: start, end_date: addDays(start, f.days - 1) });
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  });
  app.post('/api/freezes/:id/reject', auth('owner'), (req, res) => {
    const f = ownFreeze(req);
    if (f.status !== 'pending') throw bad('تم الرد على هذا الطلب من قبل');
    q("UPDATE freezes SET status = 'rejected', decided_at = datetime('now') WHERE id = ?").run(f.id);
    notify(f.gym_id, f.member_id, 'اترفض طلب التجميد', '', '#/plan', 'circle-x', 'fz:' + f.id);
    res.json({ ok: true });
  });
  // إنهاء التجميد مبكراً: الأيام اللي ما استخدمها ترجع وتتشال من نهاية الاشتراك
  app.post('/api/freezes/:id/end', auth('owner'), (req, res) => {
    const f = ownFreeze(req), t = today();
    if (f.status !== 'approved' || addDays(f.start_date, f.days - 1) < t) throw bad('التجميد غير ساري');
    const used = Math.max(0, daysBetween(f.start_date, t));
    db.exec('BEGIN');
    try {
      shiftSubs(f.member_id, f.start_date, -(f.days - used));
      if (used) q('UPDATE freezes SET days = ? WHERE id = ?').run(used, f.id);
      else q("UPDATE freezes SET status = 'cancelled' WHERE id = ?").run(f.id);
      db.exec('COMMIT');
      res.json({ ok: true, used });
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  });

  // ---------- طلب التجديد من التطبيق ----------
  app.get('/api/member/plans', auth('member'), (req, res) => {
    res.json(q('SELECT id, name, days, price FROM plans WHERE gym_id = ? AND active = 1 ORDER BY days').all(req.user.gym_id));
  });
  app.post('/api/member/renewals', auth('member'), (req, res) => {
    const plan = q('SELECT * FROM plans WHERE id = ? AND gym_id = ? AND active = 1').get(Number(req.body?.plan_id), req.user.gym_id);
    if (!plan) throw bad('اختر باقة');
    if (q("SELECT 1 FROM renew_requests WHERE member_id = ? AND status = 'pending'").get(req.user.id)) throw bad('عندك طلب تجديد ينتظر الاستقبال');
    if (req.body?.code) codeDiscount(req.user.gym_id, req.body.code, plan.price);
    const id = q('INSERT INTO renew_requests (gym_id, member_id, plan_id, code) VALUES (?,?,?,?)').run(req.user.gym_id, req.user.id, plan.id, text(req.body?.code, 30).toUpperCase()).lastInsertRowid;
    notify(req.user.gym_id, ownersOf(req.user.gym_id), 'طلب تجديد جديد', `${req.user.name} · ${plan.name}`, '#/requests', 'refresh-cw');
    res.json({ id: Number(id) });
  });
  app.delete('/api/member/renewals/:id', auth('member'), (req, res) => {
    const r = q("UPDATE renew_requests SET status = 'cancelled', decided_at = datetime('now') WHERE id = ? AND member_id = ? AND status = 'pending'")
      .run(Number(req.params.id), req.user.id);
    if (!r.changes) throw new HttpError(404, 'الطلب غير موجود');
    res.json({ ok: true });
  });
  const ownRenewal = (req) => {
    const r = q("SELECT * FROM renew_requests WHERE id = ? AND gym_id = ? AND status = 'pending'").get(Number(req.params.id), req.user.gym_id);
    if (!r) throw new HttpError(404, 'الطلب غير موجود أو تم الرد عليه');
    return r;
  };
  app.post('/api/renewals/:id/approve', auth('owner'), (req, res) => {
    const r = ownRenewal(req);
    const plan = q('SELECT * FROM plans WHERE id = ?').get(r.plan_id);
    const m = q('SELECT * FROM users WHERE id = ?').get(r.member_id);
    const out = createSub(req.user.gym_id, m, plan, { code: r.code || undefined, ...(req.body || {}) });
    q("UPDATE renew_requests SET status = 'done', decided_at = datetime('now') WHERE id = ?").run(r.id);
    res.json(out);
  });
  app.post('/api/renewals/:id/reject', auth('owner'), (req, res) => {
    const r = ownRenewal(req);
    q("UPDATE renew_requests SET status = 'rejected', decided_at = datetime('now') WHERE id = ?").run(r.id);
    res.json({ ok: true });
  });

  // صندوق طلبات المالك: التجميد والتجديد والزيارات المجانية
  app.get('/api/requests', auth('owner'), (req, res) => {
    const g = req.user.gym_id;
    res.json({
      freezes: q(`SELECT f.*, u.name, u.phone, u.photo_v, s.plan_name, s.end_date sub_end FROM freezes f JOIN users u ON u.id = f.member_id
                  JOIN subscriptions s ON s.id = f.subscription_id WHERE f.gym_id = ? AND f.status = 'pending' ORDER BY f.id`).all(g).map(freezeView),
      renewals: q(`SELECT r.*, u.name, u.phone, u.photo_v, p.name plan_name, p.price, p.days FROM renew_requests r JOIN users u ON u.id = r.member_id
                   JOIN plans p ON p.id = r.plan_id WHERE r.gym_id = ? AND r.status = 'pending' ORDER BY r.id`).all(g),
      frozen: q(`SELECT f.*, u.name, u.phone, u.photo_v FROM freezes f JOIN users u ON u.id = f.member_id WHERE f.gym_id = ? AND f.status = 'approved'
                 AND date(f.start_date, '+' || (f.days - 1) || ' days') >= ? ORDER BY f.start_date`).all(g, today()).map(freezeView),
    });
  });

  // ---------- الأعضاء اللي بطلوا ييجوا ----------
  function atRisk(gym) {
    const t = today();
    const rows = q(`SELECT u.id, u.name, u.phone, u.photo_v, u.gender, s.plan_name, s.start_date, s.end_date,
                    (SELECT MAX(day) FROM checkins c WHERE c.member_id = u.id) last_in,
                    (SELECT MAX(day) FROM outreach o WHERE o.member_id = u.id) contacted
                    FROM users u JOIN subscriptions s ON s.member_id = u.id AND s.start_date <= ? AND s.end_date >= ?
                    WHERE u.gym_id = ? AND u.role = 'member' AND u.active = 1`).all(t, t, gym.id);
    const seen = new Set();
    return rows.filter((r) => !seen.has(r.id) && seen.add(r.id))
      .map((r) => ({ ...r, days_absent: daysBetween(r.last_in && r.last_in > r.start_date ? r.last_in : r.start_date, t), never: !r.last_in }))
      .filter((r) => r.days_absent >= gym.risk_days && !frozenOn(r.id, t))
      .sort((a, b) => b.days_absent - a.days_absent);
  }
  app.get('/api/owner/at-risk', auth('owner'), (req, res) => res.json({ days: req.gym.risk_days, members: atRisk(req.gym) }));
  app.post('/api/members/:id/contacted', auth('owner'), (req, res) => {
    const m = memberFor(req, req.params.id);
    q('INSERT INTO outreach (gym_id, member_id, day) VALUES (?,?,?)').run(req.user.gym_id, m.id, today());
    res.json({ ok: true });
  });

  // ---------- هات صاحبك ----------
  function rewardReferrer(gymId, memberId) {
    const inv = q("SELECT * FROM invites WHERE joined_member_id = ? AND gym_id = ? AND rewarded_at IS NULL").get(memberId, gymId);
    if (!inv) return;
    const days = q('SELECT referral_days v FROM gyms WHERE id = ?').get(gymId).v;
    if (days > 0) {
      const s = currentSub(inv.referrer_id);
      // المكافأة تمد اشتراك صاحب الدعوة، أو تتحفظ له لأول اشتراك جاي
      if (s) shiftSubs(inv.referrer_id, s.end_date, days);
      else q('UPDATE users SET bonus_days = bonus_days + ? WHERE id = ?').run(days, inv.referrer_id);
    }
    q("UPDATE invites SET reward_days = ?, rewarded_at = datetime('now') WHERE id = ?").run(days, inv.id);
    notify(gymId, inv.referrer_id, 'صاحبك اشترك وكسبت هدية', `${inv.name} · +${days}`, '#/invite', 'gift', 'inv:' + inv.id);
  }
  app.post('/api/member/invites', auth('member'), (req, res) => {
    const name = text(req.body?.name, 60), phone = cleanPhone(req.body?.phone);
    if (!name) throw bad('اكتب اسم صاحبك');
    if (phone.length < 8) throw bad('رقم الجوال غير صحيح');
    if (q("SELECT 1 FROM users WHERE phone = ? AND gym_id = ? AND role = 'member'").get(phone, req.user.gym_id)) throw bad('صاحبك مشترك في الصالة بالفعل');
    if (q("SELECT 1 FROM invites WHERE phone = ? AND gym_id = ? AND status <> 'joined'").get(phone, req.user.gym_id)) throw bad('هذا الرقم عنده دعوة من قبل');
    const n = q("SELECT COUNT(*) v FROM invites WHERE referrer_id = ? AND created_at >= datetime('now', '-30 days')").get(req.user.id).v;
    if (n >= 10) throw bad('وصلت للحد الأقصى: 10 دعوات في الشهر');
    const token = crypto.randomBytes(12).toString('base64url');
    q('INSERT INTO invites (gym_id, referrer_id, name, phone, token) VALUES (?,?,?,?,?)').run(req.user.gym_id, req.user.id, name, phone, token);
    res.json({ token });
  });
  app.get('/api/member/invites', auth('member'), (req, res) => {
    res.json({
      reward_days: req.gym.referral_days,
      invites: q('SELECT id, name, phone, token, status, visit_day, reward_days, rewarded_at, created_at FROM invites WHERE referrer_id = ? ORDER BY id DESC').all(req.user.id),
    });
  });
  // صفحة الدعوة العامة اللي يفتحها الصاحب من الرابط، بدون تسجيل دخول
  app.get('/api/invite/:token', async (req, res, next) => {
    try {
      const inv = q('SELECT * FROM invites WHERE token = ?').get(text(req.params.token, 40));
      if (!inv) throw new HttpError(404, 'الدعوة غير موجودة');
      const g = q('SELECT name, city, phone FROM gyms WHERE id = ?').get(inv.gym_id);
      const from = q('SELECT name FROM users WHERE id = ?').get(inv.referrer_id).name;
      const qr = await QRCode.toString('INV:' + inv.token, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
      res.set('Cache-Control', 'no-store').json({ gym: g, from: String(from).split(' ')[0], name: inv.name, status: inv.status, visit_day: inv.visit_day, qr });
    } catch (e) { next(e); }
  });
  function useInvite(req, token) {
    const inv = q('SELECT * FROM invites WHERE token = ? AND gym_id = ?').get(text(token, 40), req.user.gym_id);
    if (!inv) throw new HttpError(404, 'الدعوة غير معروفة في هذه الصالة');
    if (inv.status === 'joined') throw bad('صاحب الدعوة اشترك بالفعل');
    if (inv.visit_day && inv.visit_day !== today()) throw bad('اليوم المجاني استُخدم من قبل');
    q("UPDATE invites SET status = 'visited', visit_day = ? WHERE id = ?").run(today(), inv.id);
    const from = q('SELECT name FROM users WHERE id = ?').get(inv.referrer_id).name;
    return { ok: true, already: !!inv.visit_day, invite: { id: inv.id, name: inv.name, phone: inv.phone, from } };
  }
  app.get('/api/invites', auth('owner'), (req, res) => {
    res.json({
      reward_days: req.gym.referral_days,
      invites: q(`SELECT i.*, u.name referrer_name, u.photo_v referrer_photo_v FROM invites i JOIN users u ON u.id = i.referrer_id
                  WHERE i.gym_id = ? ORDER BY i.id DESC LIMIT 200`).all(req.user.gym_id),
    });
  });

  // ---------- إعدادات الصالة ----------
  app.get('/api/settings', auth('owner'), (req, res) => {
    const g = req.gym;
    res.json({ freeze_max: g.freeze_max, risk_days: g.risk_days, referral_days: g.referral_days,
      hours: q('SELECT weekday, gender, start, end FROM gender_hours WHERE gym_id = ? ORDER BY gender, weekday, start').all(g.id) });
  });
  app.put('/api/settings', auth('owner'), (req, res) => {
    const b = req.body || {};
    const int = (v, lo, hi, msg) => { const x = Number(v); if (!(Number.isInteger(x) && x >= lo && x <= hi)) throw bad(msg); return x; };
    const fm = int(b.freeze_max, 0, 180, 'أيام التجميد بين 0 و 180');
    const rd = int(b.risk_days, 3, 60, 'أيام الغياب بين 3 و 60');
    const rf = int(b.referral_days, 0, 60, 'أيام المكافأة بين 0 و 60');
    const hours = Array.isArray(b.hours) ? b.hours.slice(0, 60) : [];
    const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
    for (const h of hours) {
      if (!['ذكر', 'أنثى'].includes(h.gender) || !(Number.isInteger(h.weekday) && h.weekday >= 0 && h.weekday <= 6)) throw bad('بيانات الأوقات غير صحيحة');
      if (!HM.test(h.start) || !HM.test(h.end) || h.start === h.end) throw bad('الوقت غير صحيح');
    }
    db.exec('BEGIN');
    try {
      q('UPDATE gyms SET freeze_max = ?, risk_days = ?, referral_days = ? WHERE id = ?').run(fm, rd, rf, req.user.gym_id);
      q('DELETE FROM gender_hours WHERE gym_id = ?').run(req.user.gym_id);
      const ins = q('INSERT INTO gender_hours (gym_id, weekday, gender, start, end) VALUES (?,?,?,?,?)');
      for (const h of hours) ins.run(req.user.gym_id, h.weekday, h.gender, h.start, h.end);
      db.exec('COMMIT');
      res.json({ ok: true });
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  });

  require('./extra')(app, { db, q, auth, memberFor, coachInGym, currentSub, subView, HttpError, bad, text, isDay, today, addDays, daysBetween, nowLocal,
    publicUser, cleanPhone, photoKey, notify, ownersOf, codeDiscount, parseExercises, hoursFor, hashPassword });
  require('./train')(app, { db, q, auth, memberFor, HttpError, bad, text, today, notify });
  const nutri = require('./nutrition')(app, { db, q, auth, memberFor, HttpError, bad, text, today, isDay, notify });
  require('./life')(app, { db, q, auth, memberFor, HttpError, bad, text, today, notify, nutri });
  require('./hub')(app, { db, q, auth, memberFor, HttpError, bad, text, today, isDay, notify, nutri });
  require('./studio')(app, { db, q, auth, memberFor, HttpError, bad, text, today, isDay, notify, nutri, nowLocal, currentSub });
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'غير موجود')));
  app.use(express.static(path.join(__dirname, 'public')));
  app.use((err, _req, res, _next) => {
    const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'حدث خطأ، حاول مرة أخرى' : err.message });
  });
  return app;
}

module.exports = { createApp, hashPassword, today, addDays, nowLocal, cleanPhone, COUNTRIES };

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => console.log(`Gym app on http://localhost:${port}`));
}
