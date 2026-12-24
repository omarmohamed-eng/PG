// Sign-in by mobile number with a one-time code, a quick PIN for the shared reception computer,
// and a one-click demo. The code goes out by WhatsApp or SMS once a message provider is set;
// until then only the demo clinic can use phone sign-in, and the code is shown on screen.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS login_codes (
  id INTEGER PRIMARY KEY,
  phone TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'whatsapp',
  ip TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS login_codes_phone ON login_codes(phone, id);
CREATE TABLE IF NOT EXISTS kiosks (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  last_used TEXT,
  revoked INTEGER NOT NULL DEFAULT 0
);
`);
function addColumn(table, col, type) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
}
addColumn('users', 'phone', 'TEXT');
addColumn('users', 'pin_hash', 'TEXT');
addColumn('clinics', 'is_demo', 'INTEGER NOT NULL DEFAULT 0');

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const nowIso = () => new Date().toISOString();
const CODE_TTL = 5 * 60e3;

// Saudi mobiles: 05XXXXXXXX, 5XXXXXXXX, 9665XXXXXXXX or +9665XXXXXXXX all become 9665XXXXXXXX.
function normPhone(v) {
  if (v === null || v === undefined || v === '') return null;
  const d = String(v).replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/\D/g, '');
  const m = /^(?:00966|966|0)?(5\d{8})$/.exec(d);
  return m ? '966' + m[1] : null;
}
const maskPhone = (p) => `+966 ${p.slice(3, 5)} ••• ${p.slice(-4)}`;
const weakPin = (p) => /^(\d)\1{3}$/.test(p) || '0123456789'.includes(p) || '9876543210'.includes(p);

// Message provider. Set SMS_PROVIDER=unifonic with UNIFONIC_APP_SID (and optional UNIFONIC_SENDER),
// or SMS_PROVIDER=twilio with TWILIO_SID, TWILIO_TOKEN and TWILIO_FROM (prefix whatsapp: for WhatsApp).
const provider = () => (process.env.SMS_PROVIDER || '').toLowerCase();
async function sendCode(phone, code, channel) {
  const text = `رمز الدخول إلى عيادتي: ${code}\nلا تشاركه مع أحد. صالح 5 دقائق.`;
  if (provider() === 'unifonic') {
    const body = new URLSearchParams({ AppSid: process.env.UNIFONIC_APP_SID, Recipient: phone, Body: text, ...(process.env.UNIFONIC_SENDER ? { SenderID: process.env.UNIFONIC_SENDER } : {}) });
    const r = await fetch('https://el.cloud.unifonic.com/rest/SMS/messages', { method: 'POST', body });
    if (!r.ok) throw new Error('unifonic ' + r.status);
  } else if (provider() === 'twilio') {
    const from = process.env.TWILIO_FROM || '';
    const wa = channel === 'whatsapp' && from.startsWith('whatsapp:');
    const body = new URLSearchParams({ To: (wa ? 'whatsapp:+' : '+') + phone, From: wa ? from : from.replace(/^whatsapp:/, ''), Body: text });
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_SID}/Messages.json`, { method: 'POST', body, headers: { Authorization: 'Basic ' + Buffer.from(`${process.env.TWILIO_SID}:${process.env.TWILIO_TOKEN}`).toString('base64') } });
    if (!r.ok) throw new Error('twilio ' + r.status);
  } else throw new Error('no provider');
}

module.exports = function mount(app, { auth, role, wrap, HttpError, newSession, audit }) {
  const hits = new Map();
  const limited = (key, max, ms) => {
    const t = Date.now();
    const list = (hits.get(key) || []).filter((x) => t - x < ms);
    if (list.length >= max) { hits.set(key, list); return true; }
    list.push(t); hits.set(key, list); return false;
  };
  const usersByPhone = (phone) => db.prepare(`SELECT u.id, u.name, u.role, u.photo, u.clinic_id, c.name clinic, c.is_demo FROM users u JOIN clinics c ON c.id=u.clinic_id
    WHERE u.phone=? AND u.active=1 ORDER BY u.id`).all(phone);
  const sessionFor = (userId, days) => {
    const token = newSession(userId);
    if (days) db.prepare('UPDATE sessions SET expires_at=? WHERE token=?').run(new Date(Date.now() + days * 864e5).toISOString(), token);
    return token;
  };

  app.get('/api/login/options', wrap(() => {
    const demo = process.env.DEMO_LOGIN !== '0' && db.prepare(`SELECT u.phone FROM users u JOIN clinics c ON c.id=u.clinic_id WHERE c.is_demo=1 AND u.role='admin' AND u.active=1 ORDER BY u.id LIMIT 1`).get();
    const out = { sms: !!provider(), demo: !!demo, demoPhone: demo && demo.phone ? '0' + demo.phone.slice(3) : null };
    // The demo clinic's own numbers decorate the sign-in page; real clinics never show theirs here.
    if (demo) {
      const c = db.prepare('SELECT id FROM clinics WHERE is_demo=1 ORDER BY id LIMIT 1').get();
      const day = (k) => new Date(Date.now() + 3 * 3600e3 + k * 864e5).toISOString().slice(0, 10);
      const q = (sql, ...a) => { try { return db.prepare(sql).get(c.id, ...a); } catch { return null; } };
      out.stats = {
        confirmed: (q("SELECT COUNT(*) n FROM appointments WHERE clinic_id=? AND substr(start_at,1,10)=? AND status IN ('confirmed','arrived','done')", day(0)) || {}).n || 0,
        yesterday: Math.round((q("SELECT SUM(subtotal-discount) v FROM invoices WHERE clinic_id=? AND doc_type='invoice' AND status<>'void' AND substr(issued_at,1,10)=?", day(-1)) || {}).v || 0),
        week: Math.round(((q("SELECT SUM(subtotal-discount) v FROM invoices WHERE clinic_id=? AND doc_type='invoice' AND status<>'void' AND substr(issued_at,1,10) BETWEEN ? AND ?", day(-8), day(-2)) || {}).v || 0) / 7),
        reported: (q("SELECT COUNT(*) n FROM invoices WHERE clinic_id=? AND zatca_status IN ('reported','cleared') AND substr(issued_at,1,7)=?", day(0).slice(0, 7)) || {}).n || 0,
        issued: (q("SELECT COUNT(*) n FROM invoices WHERE clinic_id=? AND substr(issued_at,1,7)=?", day(0).slice(0, 7)) || {}).n || 0,
      };
    }
    return out;
  }));

  app.post('/api/login/code', wrap(async (req) => {
    const phone = normPhone(req.body && req.body.phone);
    if (!phone) throw new HttpError(400, 'اكتب رقم جوال سعودي صحيح يبدأ بـ 05');
    const channel = ['whatsapp', 'sms'].includes(req.body.channel) ? req.body.channel : 'whatsapp';
    if (limited('ip|' + req.ip, 10, 60 * 60e3) || limited('ph|' + phone, 3, 10 * 60e3)) throw new HttpError(429, 'طلبت رموز كثيرة، حاول بعد شوية');
    const users = usersByPhone(phone);
    const out = { sent: true, phone: maskPhone(phone), channel, expiresIn: CODE_TTL / 1000, resendIn: 45 };
    if (!users.length) return out; // same answer either way, so numbers cannot be probed
    const demoOnly = !provider();
    if (demoOnly && !users.some((u) => u.is_demo)) throw new HttpError(503, 'الدخول برمز الجوال لسه مش مفعّل لعيادتك. ادخل بالبريد وكلمة المرور.');
    const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
    db.prepare('UPDATE login_codes SET used=1 WHERE phone=? AND used=0').run(phone);
    db.prepare('INSERT INTO login_codes (phone,code_hash,channel,ip,expires_at,created_at) VALUES (?,?,?,?,?,?)')
      .run(phone, sha(phone + ':' + code), channel, req.ip, new Date(Date.now() + CODE_TTL).toISOString(), nowIso());
    if (demoOnly) return { ...out, demoCode: code };
    try { await sendCode(phone, code, channel); } catch { throw new HttpError(502, 'تعذر إرسال الرمز الآن، جرّب رسالة SMS أو ادخل بالبريد'); }
    return out;
  }));

  app.post('/api/login/verify', wrap((req) => {
    const phone = normPhone(req.body && req.body.phone);
    const code = String((req.body && req.body.code) || '').replace(/\D/g, '');
    if (!phone || code.length !== 6) throw new HttpError(400, 'اكتب الرمز المكوّن من 6 أرقام');
    const row = db.prepare('SELECT * FROM login_codes WHERE phone=? AND used=0 ORDER BY id DESC LIMIT 1').get(phone);
    if (!row || row.expires_at < nowIso()) throw new HttpError(401, 'الرمز انتهى، اطلب رمز جديد');
    if (row.attempts >= 5) { db.prepare('UPDATE login_codes SET used=1 WHERE id=?').run(row.id); throw new HttpError(429, 'محاولات كثيرة، اطلب رمز جديد'); }
    if (!crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(sha(phone + ':' + code)))) {
      db.prepare('UPDATE login_codes SET attempts=attempts+1 WHERE id=?').run(row.id);
      throw new HttpError(401, `الرمز غير صحيح، باقي ${4 - row.attempts} محاولات`);
    }
    const users = usersByPhone(phone);
    if (!users.length) throw new HttpError(401, 'الرقم غير مسجل');
    // The same mobile can belong to several clinics or roles: ask which one, keep the code alive.
    let u = users[0];
    if (users.length > 1) {
      u = users.find((x) => x.id === Number(req.body.user_id));
      if (!u) return { choose: users.map((x) => ({ id: x.id, name: x.name, role: x.role, clinic: x.clinic, photo: x.photo })) };
    }
    db.prepare('UPDATE login_codes SET used=1 WHERE id=?').run(row.id);
    return { token: sessionFor(u.id, req.body.remember ? 30 : 1) };
  }));

  app.post('/api/login/demo', wrap((req) => {
    if (process.env.DEMO_LOGIN === '0') throw new HttpError(404, 'غير متاح');
    if (limited('demo|' + req.ip, 20, 60 * 60e3)) throw new HttpError(429, 'حاول بعد شوية');
    const u = db.prepare(`SELECT u.id FROM users u JOIN clinics c ON c.id=u.clinic_id WHERE c.is_demo=1 AND u.role='admin' AND u.active=1 ORDER BY u.id LIMIT 1`).get();
    if (!u) throw new HttpError(404, 'لا توجد عيادة تجريبية');
    return { token: sessionFor(u.id, 1) };
  }));

  // ----- my own PIN for the reception computer -----
  app.post('/api/me/pin', auth, wrap((req) => {
    const pin = String((req.body && req.body.pin) || '');
    if (pin === '') { db.prepare('UPDATE users SET pin_hash=NULL WHERE id=?').run(req.user.id); return { ok: true }; }
    if (!/^\d{4}$/.test(pin)) throw new HttpError(400, 'الرقم السري 4 أرقام');
    if (weakPin(pin)) throw new HttpError(400, 'اختار رقم أصعب من كده (مش 1234 أو 0000)');
    db.prepare('UPDATE users SET pin_hash=? WHERE id=?').run(bcrypt.hashSync(pin, 10), req.user.id);
    return { ok: true };
  }));

  // ----- reception computers -----
  const kioskOf = (req) => {
    const t = req.headers['x-kiosk'];
    const k = t && db.prepare('SELECT k.*, c.name clinic FROM kiosks k JOIN clinics c ON c.id=k.clinic_id WHERE k.token_hash=? AND k.revoked=0').get(sha(t));
    if (!k) throw new HttpError(401, 'الجهاز ده مش مسجل كجهاز استقبال');
    return k;
  };
  app.post('/api/kiosks', auth, role('admin'), wrap((req) => {
    const name = String((req.body && req.body.name) || 'جهاز الاستقبال').slice(0, 60);
    const token = crypto.randomBytes(32).toString('hex');
    const info = db.prepare('INSERT INTO kiosks (clinic_id,name,token_hash,created_by,created_at) VALUES (?,?,?,?,?)').run(req.user.clinic_id, name, sha(token), req.user.id, nowIso());
    audit(req, 'create', 'kiosk', info.lastInsertRowid);
    return { id: info.lastInsertRowid, kioskToken: token };
  }));
  app.get('/api/kiosks', auth, role('admin'), wrap((req) => db.prepare('SELECT id,name,created_at,last_used FROM kiosks WHERE clinic_id=? AND revoked=0 ORDER BY id DESC').all(req.user.clinic_id)));
  app.delete('/api/kiosks/:id', auth, role('admin'), wrap((req) => {
    const r = db.prepare('UPDATE kiosks SET revoked=1 WHERE id=? AND clinic_id=?').run(req.params.id, req.user.clinic_id);
    if (!r.changes) throw new HttpError(404, 'غير موجود');
    audit(req, 'delete', 'kiosk', +req.params.id);
    return { ok: true };
  }));
  app.get('/api/kiosk/staff', wrap((req) => {
    const k = kioskOf(req);
    const staff = db.prepare(`SELECT id,name,role,photo,color FROM users WHERE clinic_id=? AND active=1 AND pin_hash IS NOT NULL ORDER BY CASE role WHEN 'reception' THEN 0 WHEN 'doctor' THEN 1 ELSE 2 END, name`).all(k.clinic_id);
    return { clinic: k.clinic, kiosk: k.name, staff };
  }));
  app.post('/api/kiosk/login', wrap((req) => {
    const k = kioskOf(req);
    const uid = Number(req.body && req.body.user_id);
    const key = `pin|${k.id}|${uid}`;
    const t = Date.now();
    const fails = (hits.get(key) || []).filter((x) => t - x < 15 * 60e3);
    if (fails.length >= 5) throw new HttpError(429, 'الرقم السري اتكتب غلط 5 مرات. استنى 15 دقيقة أو ادخل بالجوال');
    const u = db.prepare('SELECT id,pin_hash FROM users WHERE id=? AND clinic_id=? AND active=1').get(uid, k.clinic_id);
    if (!u || !u.pin_hash || !bcrypt.compareSync(String((req.body && req.body.pin) || ''), u.pin_hash)) {
      fails.push(t); hits.set(key, fails);
      throw new HttpError(401, `الرقم السري غير صحيح${fails.length >= 3 ? `، باقي ${5 - fails.length} محاولات` : ''}`);
    }
    hits.delete(key);
    db.prepare('UPDATE kiosks SET last_used=? WHERE id=?').run(nowIso(), k.id);
    const token = newSession(u.id);
    db.prepare('UPDATE sessions SET expires_at=? WHERE token=?').run(new Date(Date.now() + 12 * 3600e3).toISOString(), token);
    return { token };
  }));

  return { normPhone };
};
