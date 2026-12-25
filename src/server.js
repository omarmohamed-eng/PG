const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const db = require('./db');
const { zatcaQr } = require('./zatca');
const backup = require('./backup');
const einvoice = require('./einvoice');
const { readiness: zatcaReadiness } = require('./zatca2');

const app = express();
// Behind the reverse proxy the client address comes from X-Forwarded-For (needed for login throttling).
app.set('trust proxy', 1);
// The store apps (Capacitor) load their pages from the device and call this API cross-origin.
const APP_ORIGINS = new Set(['capacitor://localhost', 'https://localhost', 'http://localhost']);
app.use('/api', (req, res, next) => {
  if (APP_ORIGINS.has(req.headers.origin)) {
    res.set({ 'Access-Control-Allow-Origin': req.headers.origin, Vary: 'Origin',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE' });
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});
const smallJson = express.json({ limit: '1mb' });
const uploadJson = express.json({ limit: '8mb' });
app.use((req, res, next) => (/\/attachments$|^\/api\/import\/parse$/.test(req.path) ? uploadJson : smallJson)(req, res, next));
app.use(express.static(path.join(__dirname, '..', 'public')));

// ---------- helpers ----------
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const country = require('./country');
// Wall-clock time of the clinic's country (Riyadh, or Cairo with its summer time) as 'YYYY-MM-DD HH:MM:SS'.
const nowLocal = country.nowLocal;
const today = country.today;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const wrap = (fn) => (req, res, next) => {
  try {
    const out = fn(req, res);
    if (out && typeof out.then === 'function') out.then((v) => v !== undefined && res.json(v)).catch(next);
    else if (out !== undefined) res.json(out);
  } catch (e) { next(e); }
};
function audit(req, action, entity, entityId) {
  db.prepare('INSERT INTO audit_log (clinic_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?)')
    .run(req.user.clinic_id, req.user.id, action, entity, entityId);
}
function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k] === '' ? null : obj[k];
  return out;
}
function updateRow(table, id, clinicId, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sql = `UPDATE ${table} SET ${keys.map((k) => `${k}=@${k}`).join(',')} WHERE id=@__id AND clinic_id=@__cid`;
  const r = db.prepare(sql).run({ ...fields, __id: id, __cid: clinicId });
  if (!r.changes) throw new HttpError(404, 'غير موجود');
}
function slugify(name) {
  const base = (name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'clinic';
  let slug = base, i = 1;
  while (db.prepare('SELECT 1 FROM clinics WHERE slug=?').get(slug)) slug = `${base}-${++i}`;
  return slug;
}
function newSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const exp = new Date(Date.now() + 14 * 864e5).toISOString();
  db.prepare('INSERT INTO sessions (token,user_id,expires_at) VALUES (?,?,?)').run(token, userId, exp);
  return token;
}

// ---------- auth ----------
function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'يلزم تسجيل الدخول' });
  const row = db.prepare(`SELECT u.*, s.expires_at, c.country clinic_country FROM sessions s JOIN users u ON u.id=s.user_id
    JOIN clinics c ON c.id=u.clinic_id WHERE s.token=? AND u.active=1`).get(token);
  if (!row || row.expires_at < new Date().toISOString()) return res.status(401).json({ error: 'انتهت الجلسة' });
  delete row.password_hash;
  req.user = row;
  req.token = token;
  country.withCountry(row.clinic_country, next);
}
const role = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'ليس لديك صلاحية' });

const DEFAULT_SERVICES_EG = [
  ['كشف', 'CONS-GP', 400, 20],
  ['كشف استشاري', 'CONS-SP', 700, 30],
  ['استشارة (إعادة)', 'FU', 0, 15],
  ['صورة دم كاملة CBC', 'LAB-CBC', 250, 10],
  ['رسم قلب ECG', 'ECG', 300, 15],
  ['غيار جرح', 'DRS', 150, 15],
];
const DEFAULT_SERVICES = [
  ['كشف عام', 'CONS-GP', 200, 20],
  ['كشف استشاري', 'CONS-SP', 350, 30],
  ['مراجعة', 'FU', 0, 15],
  ['تحليل دم شامل CBC', 'LAB-CBC', 80, 10],
  ['تخطيط قلب ECG', 'ECG', 120, 15],
  ['غيار جرح', 'DRS', 60, 15],
];

app.post('/api/signup', wrap((req) => {
  const { clinicName, city, phone, adminName, email, password } = req.body || {};
  const cc = country.COUNTRIES[req.body && req.body.country] ? req.body.country : 'SA';
  const C = country.of(cc);
  if (!clinicName || !adminName || !email || !password) throw new HttpError(400, 'أكمل جميع الحقول المطلوبة');
  if (String(password).length < 8) throw new HttpError(400, 'كلمة المرور 8 أحرف على الأقل');
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email.toLowerCase())) throw new HttpError(409, 'البريد مسجل مسبقاً');
  const tx = db.transaction(() => {
    const trialEnds = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
    const c = db.prepare('INSERT INTO clinics (slug,name,city,phone,trial_ends,country,vat_rate,zero_vat_citizens) VALUES (?,?,?,?,?,?,?,?)')
      .run(slugify(req.body.slug || ''), clinicName, city || null, phone || null, trialEnds, cc, C.vat, cc === 'SA' ? 1 : 0);
    const cid = c.lastInsertRowid;
    const u = db.prepare('INSERT INTO users (clinic_id,name,email,password_hash,role) VALUES (?,?,?,?,?)')
      .run(cid, adminName, email.toLowerCase(), bcrypt.hashSync(password, 10), 'admin');
    const ins = db.prepare('INSERT INTO services (clinic_id,name,code,price,duration_min) VALUES (?,?,?,?,?)');
    for (const s of cc === 'EG' ? DEFAULT_SERVICES_EG : DEFAULT_SERVICES) ins.run(cid, ...s);
    return u.lastInsertRowid;
  });
  const userId = tx();
  return { token: newSession(userId) };
}));

// Slow down password guessing: 10 failed attempts per address+email in 15 minutes.
const failures = new Map();
function tooManyFailures(key) {
  const now = Date.now();
  const list = (failures.get(key) || []).filter((t) => now - t < 15 * 60e3);
  failures.set(key, list);
  return list.length >= 10;
}

app.post('/api/login', wrap((req) => {
  const { email, password } = req.body || {};
  const key = `${req.ip}|${String(email || '').toLowerCase()}`;
  if (tooManyFailures(key)) throw new HttpError(429, 'محاولات كثيرة، حاول بعد 15 دقيقة');
  const u = db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(String(email || '').toLowerCase());
  if (!u || !bcrypt.compareSync(String(password || ''), u.password_hash)) {
    failures.get(key).push(Date.now());
    throw new HttpError(401, 'البريد أو كلمة المرور غير صحيحة');
  }
  failures.delete(key);
  return { token: newSession(u.id) };
}));

const loginMod = require('./login')(app, { auth, role, wrap, HttpError, newSession, audit });
const branchMod = require('./branches')(app, { auth, role, wrap, HttpError, audit });
const customMod = require('./custom')(app, { auth, role, wrap, HttpError, audit });
const workMod = require('./work')(app, { auth, role, wrap, HttpError, audit });

app.post('/api/logout', auth, wrap((req) => {
  db.prepare('DELETE FROM sessions WHERE token=?').run(req.token);
  return { ok: true };
}));

// The Android build is dropped here at deploy time; the app offers it for download when present.
const APK_PATH = path.join(__dirname, '..', 'public', 'download', 'eyadati.apk');
app.get('/api/me', auth, wrap((req) => {
  const clinic = db.prepare('SELECT * FROM clinics WHERE id=?').get(req.user.clinic_id);
  return { user: req.user, clinic, androidApk: fs.existsSync(APK_PATH) };
}));

// ---------- clinic settings ----------
const CLINIC_FIELDS = ['referral_reward', 'name', 'name_en', 'vat_number', 'cr_number', 'license_number', 'phone', 'city', 'address',
  'vat_rate', 'online_booking', 'open_time', 'close_time', 'slot_min', 'zero_vat_citizens', 'recall_msg',
  'street', 'building_no', 'district', 'postal_code', 'logo', 'doc_color', 'doc_header', 'doc_footer', 'doc_qr', 'eta_activity'];
app.put('/api/clinic', auth, role('admin'), wrap((req) => {
  const f = pick(req.body, CLINIC_FIELDS);
  if (f.logo !== undefined && f.logo !== null && f.logo !== '' && !(typeof f.logo === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(f.logo) && f.logo.length < 400000)) throw new HttpError(400, 'الشعار يجب أن يكون صورة أصغر من 300 كيلوبايت');
  if (f.logo === '') f.logo = null;
  if (f.doc_color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(f.doc_color)) throw new HttpError(400, 'اللون غير صحيح');
  for (const k of ['doc_header', 'doc_footer']) if (f[k] != null) f[k] = String(f[k]).slice(0, 300);
  const cur = db.prepare('SELECT country FROM clinics WHERE id=?').get(req.user.clinic_id);
  if (req.body.country !== undefined) {
    if (!country.COUNTRIES[req.body.country]) throw new HttpError(400, 'الدولة غير معروفة');
    f.country = req.body.country;
    if (f.country !== cur.country) { if (f.vat_rate === undefined) f.vat_rate = country.of(f.country).vat; if (f.zero_vat_citizens === undefined) f.zero_vat_citizens = f.country === 'SA' ? 1 : 0; }
  }
  if (f.eta_activity != null) f.eta_activity = String(f.eta_activity).replace(/\D/g, '').slice(0, 4) || null;
  const cc = f.country || cur.country;
  if (f.vat_number && cc === 'SA' && !/^3\d{13}3$/.test(f.vat_number)) throw new HttpError(400, 'الرقم الضريبي يجب أن يكون 15 رقماً ويبدأ وينتهي بـ 3');
  if (f.vat_number && cc === 'EG' && !/^\d{9}$/.test(String(f.vat_number).replace(/\D/g, ''))) throw new HttpError(400, 'رقم التسجيل الضريبي 9 أرقام');
  if (f.vat_number && cc === 'EG') f.vat_number = String(f.vat_number).replace(/\D/g, '');
  const keys = Object.keys(f);
  if (keys.length) db.prepare(`UPDATE clinics SET ${keys.map((k) => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...f, id: req.user.clinic_id });
  audit(req, 'update', 'clinic', req.user.clinic_id);
  return db.prepare('SELECT * FROM clinics WHERE id=?').get(req.user.clinic_id);
}));

// ---------- users ----------
app.get('/api/users', auth, wrap((req) =>
  db.prepare('SELECT id,name,email,phone,branch_id,custom_role_id,role,specialty,active,commission_pct,base_salary,photo,room,license_no,stamp,(pin_hash IS NOT NULL) has_pin FROM users WHERE clinic_id=? ORDER BY role,name').all(req.user.clinic_id)));

// A profile photo is either one of the bundled images or a small JPEG the browser resized before upload.
function cleanPhoto(v) {
  if (v === null || v === '') return null;
  if (typeof v === 'string' && /^\/img\/[\w-]+\.jpg$/.test(v)) return v;
  if (typeof v === 'string' && v.startsWith('data:image/jpeg;base64,') && v.length < 80000) return v;
  throw new HttpError(400, 'الصورة غير صالحة');
}

app.post('/api/users', auth, role('admin'), wrap((req) => {
  const { name, email, password, role: r, specialty, commission_pct } = req.body || {};
  if (!name || !email || !password || !r) throw new HttpError(400, 'أكمل جميع الحقول');
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email.toLowerCase())) throw new HttpError(409, 'البريد مسجل مسبقاً');
  const info = db.prepare('INSERT INTO users (clinic_id,name,email,password_hash,role,specialty,commission_pct) VALUES (?,?,?,?,?,?,?)')
    .run(req.user.clinic_id, name, email.toLowerCase(), bcrypt.hashSync(password, 10), r, specialty || null, Number(commission_pct) || 0);
  if (req.body.phone) { const ph = loginMod.normPhone(req.body.phone); if (ph) db.prepare('UPDATE users SET phone=? WHERE id=?').run(ph, info.lastInsertRowid); }
  audit(req, 'create', 'user', info.lastInsertRowid);
  return { id: info.lastInsertRowid };
}));

app.put('/api/users/:id', auth, role('admin'), wrap((req) => {
  const f = pick(req.body, ['name', 'role', 'specialty', 'active', 'commission_pct', 'room', 'license_no']);
  if (req.body.photo !== undefined) f.photo = cleanPhoto(req.body.photo);
  if (req.body.stamp !== undefined) {
    if (req.body.stamp && !(typeof req.body.stamp === 'string' && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(req.body.stamp) && req.body.stamp.length < 300000)) throw new HttpError(400, 'صورة الختم غير صالحة');
    f.stamp = req.body.stamp || null;
  }
  if (req.body.password) f.password_hash = bcrypt.hashSync(req.body.password, 10);
  if (req.body.phone !== undefined) {
    f.phone = loginMod.normPhone(req.body.phone);
    if (req.body.phone && !f.phone) throw new HttpError(400, 'رقم الجوال غير صحيح، اكتبه بصيغة 05XXXXXXXX');
    if (f.phone && db.prepare('SELECT 1 FROM users WHERE phone=? AND clinic_id=? AND id<>?').get(f.phone, req.user.clinic_id, req.params.id)) throw new HttpError(409, 'الرقم ده مسجل لموظف تاني في العيادة');
  }
  updateRow('users', req.params.id, req.user.clinic_id, f);
  audit(req, 'update', 'user', +req.params.id);
  return { ok: true };
}));

// ---------- services & insurers ----------
for (const [table, fields] of [['services', ['name', 'code', 'price', 'duration_min', 'active', 'resource_id', 'instructions', 'consent_id']],
  ['insurers', ['name', 'coverage_pct', 'max_copay']]]) {
  app.get(`/api/${table}`, auth, wrap((req) =>
    db.prepare(`SELECT * FROM ${table} WHERE clinic_id=? ORDER BY name`).all(req.user.clinic_id)));
  app.post(`/api/${table}`, auth, role('admin'), wrap((req) => {
    const f = pick(req.body, fields);
    if (!f.name) throw new HttpError(400, 'الاسم مطلوب');
    const keys = Object.keys(f);
    const info = db.prepare(`INSERT INTO ${table} (clinic_id,${keys.join(',')}) VALUES (@clinic_id,${keys.map((k) => '@' + k).join(',')})`)
      .run({ ...f, clinic_id: req.user.clinic_id });
    return { id: info.lastInsertRowid };
  }));
  app.put(`/api/${table}/:id`, auth, role('admin'), wrap((req) => {
    updateRow(table, req.params.id, req.user.clinic_id, pick(req.body, fields));
    return { ok: true };
  }));
}

// ---------- patients ----------
const PATIENT_FIELDS = ['name', 'national_id', 'id_type', 'nationality', 'gender', 'birth_date', 'phone', 'email', 'city',
  'blood_type', 'allergies', 'chronic', 'insurer_id', 'policy_no', 'member_no', 'insurance_expiry', 'notes', 'source', 'referred_by'];
let growth = null;
let docsMod = null; // set once the January growth module is mounted below
let clinicalMod = null; // prescription checks, vital charts, growth charts, pregnancy follow-up
let ownerMod = null; // setup checklist, morning brief, month close
let reportsMod = null; // owner reports: monthly profit, VAT return, money owed, patients, busy hours, stock
let plusMod = null; // wallet, memberships, payment plans and the rest of the February set
let fatooraMod = null; // Fatoora phase 2: signing and reporting to ZATCA

function validatePatient(f) {
  const C = country.of(country.current());
  if (f.national_id && f.id_type !== 'passport' && !/^[A-Za-z]/.test(f.national_id) && !C.idRe.test(f.national_id)) throw new HttpError(400, `${C.idLabel} غير صحيح (${C.idHint})`);
  if (f.phone) { const lp = country.localPhone(f.phone); if (!lp) throw new HttpError(400, country.phoneError(C.code)); f.phone = lp; }
  if (f.source && growth && !growth.SOURCES.includes(f.source)) throw new HttpError(400, 'مصدر المريض غير صحيح');
}
function createPatient(clinicId, f) {
  validatePatient(f);
  if (!f.name) throw new HttpError(400, 'اسم المريض مطلوب');
  const next = db.prepare('SELECT COALESCE(MAX(file_no),1000)+1 n FROM patients WHERE clinic_id=?').get(clinicId).n;
  const keys = Object.keys(f);
  const info = db.prepare(`INSERT INTO patients (clinic_id,file_no,${keys.join(',')}) VALUES (@clinic_id,@file_no,${keys.map((k) => '@' + k).join(',')})`)
    .run({ ...f, clinic_id: clinicId, file_no: next });
  return { id: info.lastInsertRowid, file_no: next };
}

app.get('/api/patients', auth, wrap((req) => {
  const q = `%${(req.query.q || '').trim()}%`;
  return db.prepare(`SELECT p.*, i.name insurer_name,
      (SELECT MAX(start_at) FROM appointments a WHERE a.patient_id=p.id AND a.status='done') last_visit
    FROM patients p LEFT JOIN insurers i ON i.id=p.insurer_id
    WHERE p.clinic_id=? AND (p.name LIKE ? OR p.phone LIKE ? OR p.national_id LIKE ? OR CAST(p.file_no AS TEXT) LIKE ?)
    ORDER BY p.id DESC LIMIT 100`).all(req.user.clinic_id, q, q, q, q);
}));

app.post('/api/patients', auth, wrap((req) => {
  const f = pick(req.body, PATIENT_FIELDS);
  const r = createPatient(req.user.clinic_id, f);
  growth.onPatientCreated(req.user.clinic_id, r.id, f);
  audit(req, 'create', 'patient', r.id);
  return r;
}));

app.get('/api/patients/:id', auth, wrap((req) => {
  const cid = req.user.clinic_id;
  const p = db.prepare(`SELECT p.*, i.name insurer_name FROM patients p LEFT JOIN insurers i ON i.id=p.insurer_id
    WHERE p.id=? AND p.clinic_id=?`).get(req.params.id, cid);
  if (!p) throw new HttpError(404, 'المريض غير موجود');
  audit(req, 'view', 'patient', p.id);
  const visits = db.prepare(`SELECT v.*, u.name doctor_name FROM visits v JOIN users u ON u.id=v.doctor_id
    WHERE v.patient_id=? AND v.clinic_id=? ORDER BY v.id DESC`).all(p.id, cid);
  const rx = db.prepare('SELECT * FROM prescriptions WHERE visit_id=?');
  for (const v of visits) v.prescriptions = rx.all(v.id);
  const appointments = db.prepare(`SELECT a.*, u.name doctor_name, s.name service_name FROM appointments a
    JOIN users u ON u.id=a.doctor_id LEFT JOIN services s ON s.id=a.service_id
    WHERE a.patient_id=? AND a.clinic_id=? ORDER BY a.start_at DESC`).all(p.id, cid);
  const invoices = db.prepare('SELECT * FROM invoices WHERE patient_id=? AND clinic_id=? ORDER BY id DESC').all(p.id, cid).map(({ inv_xml, ...r }) => r);
  const orders = db.prepare('SELECT * FROM orders WHERE patient_id=? AND clinic_id=? ORDER BY id DESC').all(p.id, cid);
  const balance = db.prepare("SELECT COALESCE(SUM(patient_share-paid),0) n FROM invoices WHERE patient_id=? AND clinic_id=? AND status IN ('issued','partial')").get(p.id, cid).n;
  const attachments = db.prepare("SELECT id,name,mime,size,created_at FROM attachments WHERE patient_id=? AND clinic_id=? AND kind='file' ORDER BY id DESC").all(p.id, cid);
  return { patient: p, visits, appointments, invoices, orders, balance, attachments };
}));

app.put('/api/patients/:id', auth, wrap((req) => {
  const f = pick(req.body, PATIENT_FIELDS);
  validatePatient(f);
  updateRow('patients', req.params.id, req.user.clinic_id, f);
  audit(req, 'update', 'patient', +req.params.id);
  return { ok: true };
}));

// ---------- appointments ----------
function addMinutes(dt, min) {
  const d = new Date(dt.replace(' ', 'T') + 'Z');
  return new Date(d.getTime() + min * 60000).toISOString().slice(0, 16).replace('T', ' ');
}
function assertFree(clinicId, doctorId, startAt, duration, excludeId = 0) {
  const end = addMinutes(startAt, duration);
  const clash = db.prepare(`SELECT id FROM appointments WHERE clinic_id=? AND doctor_id=? AND id<>?
    AND status NOT IN ('cancelled','no_show')
    AND start_at < ? AND strftime('%Y-%m-%d %H:%M', datetime(start_at, '+' || duration_min || ' minutes')) > ?`)
    .get(clinicId, doctorId, excludeId, end, startAt);
  if (clash) throw new HttpError(409, 'الطبيب لديه موعد آخر في هذا الوقت');
}

app.get('/api/appointments', auth, wrap((req) => {
  const date = req.query.date || today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, 'التاريخ غير صحيح');
  const params = [req.user.clinic_id, date + '%'];
  let extra = '';
  if (req.query.doctor_id) { extra = ' AND a.doctor_id=?'; params.push(req.query.doctor_id); }
  if (req.query.branch) { extra += ' AND u.branch_id=?'; params.push(Number(req.query.branch)); }
  return db.prepare(`SELECT a.*, p.name patient_name, p.phone, p.file_no, p.gender, u.name doctor_name, s.name service_name,
      (SELECT id FROM visits v WHERE v.appointment_id=a.id) visit_id
    FROM appointments a JOIN patients p ON p.id=a.patient_id JOIN users u ON u.id=a.doctor_id
    LEFT JOIN services s ON s.id=a.service_id
    WHERE a.clinic_id=? AND a.start_at LIKE ?${extra} ORDER BY a.start_at`).all(...params);
}));

const nextQueueNo = (cid, day) => db.prepare("SELECT COALESCE(MAX(queue_no),0)+1 n FROM appointments WHERE clinic_id=? AND substr(start_at,1,10)=?").get(cid, day).n;
function assertResourceFree(clinicId, resourceId, startAt, duration, excludeId = 0) {
  if (!resourceId) return;
  const end = addMinutes(startAt, duration);
  const clash = db.prepare(`SELECT a.id, r.name FROM appointments a JOIN resources r ON r.id=a.resource_id WHERE a.clinic_id=? AND a.resource_id=? AND a.id<>?
    AND a.status NOT IN ('cancelled','no_show')
    AND a.start_at < ? AND strftime('%Y-%m-%d %H:%M', datetime(a.start_at, '+' || a.duration_min || ' minutes')) > ?`)
    .get(clinicId, resourceId, excludeId, end, startAt);
  if (clash) throw new HttpError(409, `${clash.name} محجوز في هذا الوقت`);
}

app.post('/api/appointments', auth, wrap((req) => {
  const cid = req.user.clinic_id;
  let { patient_id, doctor_id, service_id, start_at, duration_min, notes, new_patient, resource_id, repeat } = req.body || {};
  if (!patient_id && new_patient) patient_id = createPatient(cid, pick(new_patient, PATIENT_FIELDS)).id;
  if (!patient_id || !doctor_id || !start_at) throw new HttpError(400, 'اختر المريض والطبيب والوقت');
  if (!db.prepare("SELECT 1 FROM users WHERE id=? AND clinic_id=? AND role='doctor'").get(doctor_id, cid)) throw new HttpError(400, 'الطبيب غير صحيح');
  if (!db.prepare('SELECT 1 FROM patients WHERE id=? AND clinic_id=?').get(patient_id, cid)) throw new HttpError(400, 'المريض غير صحيح');
  const svc = service_id ? db.prepare('SELECT * FROM services WHERE id=? AND clinic_id=?').get(service_id, cid) : null;
  duration_min = duration_min || svc?.duration_min || 20;
  resource_id = resource_id === '' || resource_id === 0 ? null : (resource_id || svc?.resource_id || null);
  if (resource_id && !db.prepare('SELECT 1 FROM resources WHERE id=? AND clinic_id=? AND active=1').get(resource_id, cid)) throw new HttpError(400, 'الغرفة أو الجهاز غير صحيح');
  start_at = start_at.replace('T', ' ').slice(0, 16);
  // Recurring: every N weeks, up to 12 times. The first must be free; later clashes are skipped and reported.
  const every = Math.min(12, Math.max(0, Number(repeat?.every_weeks) || 0));
  const count = every ? Math.min(12, Math.max(1, Number(repeat?.count) || 1)) : 1;
  const series = count > 1 ? crypto.randomUUID() : null;
  const ins = db.prepare(`INSERT INTO appointments (clinic_id,patient_id,doctor_id,service_id,start_at,duration_min,notes,resource_id,series_id)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  const created = [], skipped = [];
  db.transaction(() => {
    for (let i = 0; i < count; i++) {
      const at = i ? addMinutes(start_at, i * every * 7 * 1440) : start_at;
      try { assertFree(cid, doctor_id, at, duration_min); assertResourceFree(cid, resource_id, at, duration_min); }
      catch (e) { if (!i) throw e; skipped.push({ start_at: at, reason: e.message }); continue; }
      created.push({ id: ins.run(cid, patient_id, doctor_id, service_id || null, at, duration_min, notes || null, resource_id, series).lastInsertRowid, start_at: at });
    }
  })();
  for (const c of created) audit(req, 'create', 'appointment', c.id);
  return { id: created[0].id, patient_id, created, skipped, series_id: series };
}));

app.patch('/api/appointments/:id', auth, wrap((req) => {
  const cid = req.user.clinic_id;
  const a = db.prepare('SELECT * FROM appointments WHERE id=? AND clinic_id=?').get(req.params.id, cid);
  if (!a) throw new HttpError(404, 'الموعد غير موجود');
  const f = pick(req.body, ['status', 'start_at', 'doctor_id', 'notes', 'resource_id']);
  if (f.start_at || f.doctor_id || f.resource_id) {
    f.start_at = (f.start_at || a.start_at).replace('T', ' ').slice(0, 16);
    assertFree(cid, f.doctor_id || a.doctor_id, f.start_at, a.duration_min, a.id);
    assertResourceFree(cid, f.resource_id === undefined ? a.resource_id : f.resource_id, f.start_at, a.duration_min, a.id);
  }
  if (f.status === 'arrived' && !a.arrived_at) f.arrived_at = nowLocal();
  if (f.status === 'arrived' && !a.queue_no) f.queue_no = nextQueueNo(cid, a.start_at.slice(0, 10));
  updateRow('appointments', a.id, cid, f);
  audit(req, 'update', 'appointment', a.id);
  // A freed slot: tell the front desk who on the waitlist could take it.
  if (f.status === 'cancelled') return { ok: true, waitlistMatches: features.waitlistMatches(cid, { ...a, ...f }).length };
  return { ok: true };
}));

// ---------- visits (medical record) ----------
const VISIT_FIELDS = ['complaint', 'history', 'exam', 'diagnosis', 'icd10', 'plan', 'bp', 'pulse', 'temp', 'weight',
  'height', 'spo2', 'sick_leave_days', 'followup_date'];

function saveRx(visitId, items) {
  if (!Array.isArray(items)) return;
  db.prepare('DELETE FROM prescriptions WHERE visit_id=?').run(visitId);
  const ins = db.prepare('INSERT INTO prescriptions (visit_id,drug,dose,frequency,duration,notes) VALUES (?,?,?,?,?,?)');
  for (const it of items) if (it.drug) ins.run(visitId, it.drug, it.dose || null, it.frequency || null, it.duration || null, it.notes || null);
}

app.post('/api/visits', auth, role('doctor', 'admin'), wrap((req) => {
  const cid = req.user.clinic_id;
  const { appointment_id, patient_id } = req.body || {};
  let appt = null;
  if (appointment_id) {
    appt = db.prepare('SELECT * FROM appointments WHERE id=? AND clinic_id=?').get(appointment_id, cid);
    if (!appt) throw new HttpError(404, 'الموعد غير موجود');
    const existing = db.prepare('SELECT id FROM visits WHERE appointment_id=?').get(appt.id);
    if (existing) return { id: existing.id };
  }
  const pid = appt ? appt.patient_id : patient_id;
  if (!db.prepare('SELECT 1 FROM patients WHERE id=? AND clinic_id=?').get(pid, cid)) throw new HttpError(400, 'المريض غير صحيح');
  const doctorId = appt ? appt.doctor_id : req.user.id;
  const info = db.prepare('INSERT INTO visits (clinic_id,patient_id,doctor_id,appointment_id) VALUES (?,?,?,?)')
    .run(cid, pid, doctorId, appt?.id || null);
  if (appt) db.prepare("UPDATE appointments SET status='in_visit' WHERE id=?").run(appt.id);
  audit(req, 'create', 'visit', info.lastInsertRowid);
  return { id: info.lastInsertRowid };
}));

app.get('/api/visits/:id', auth, wrap((req) => {
  const v = db.prepare(`SELECT v.*, u.name doctor_name, u.specialty FROM visits v JOIN users u ON u.id=v.doctor_id
    WHERE v.id=? AND v.clinic_id=?`).get(req.params.id, req.user.clinic_id);
  if (!v) throw new HttpError(404, 'الزيارة غير موجودة');
  v.prescriptions = db.prepare('SELECT * FROM prescriptions WHERE visit_id=?').all(v.id);
  v.orders = db.prepare('SELECT * FROM orders WHERE visit_id=? ORDER BY id').all(v.id);
  v.invoice = db.prepare("SELECT id,invoice_no,total,status FROM invoices WHERE visit_id=? AND status<>'void'").get(v.id) || null;
  return v;
}));

app.put('/api/visits/:id', auth, role('doctor', 'admin'), wrap((req) => {
  const cid = req.user.clinic_id;
  const v = db.prepare('SELECT * FROM visits WHERE id=? AND clinic_id=?').get(req.params.id, cid);
  if (!v) throw new HttpError(404, 'الزيارة غير موجودة');
  db.transaction(() => {
    const f = pick(req.body, VISIT_FIELDS);
    if (Object.keys(f).length) updateRow('visits', v.id, cid, f);
    saveRx(v.id, req.body.prescriptions);
    if (req.body.finish && v.appointment_id) {
      db.prepare("UPDATE appointments SET status='done', rate_token=COALESCE(rate_token, ?) WHERE id=?").run(crypto.randomBytes(12).toString('hex'), v.appointment_id);
    }
  })();
  audit(req, 'update', 'visit', v.id);
  return { ok: true };
}));

// ---------- invoices ----------
function computeInvoice(clinic, patient, insurer, items, discount) {
  const subtotal = round2(items.reduce((s, it) => s + it.qty * it.unit_price, 0));
  discount = Math.min(round2(discount || 0), subtotal);
  const taxable = round2(subtotal - discount);
  // Private healthcare for Saudi citizens is zero-rated (VAT borne by the state); others pay the clinic's rate.
  const citizen = patient.nationality === 'سعودي';
  const vatRate = clinic.zero_vat_citizens && citizen ? 0 : clinic.vat_rate;
  const vat = round2(taxable * vatRate / 100);
  const total = round2(taxable + vat);
  let insuranceShare = 0;
  if (insurer) {
    let copay = round2(total * (100 - insurer.coverage_pct) / 100);
    if (insurer.max_copay != null) copay = Math.min(copay, insurer.max_copay);
    insuranceShare = round2(total - copay);
  }
  return { subtotal, discount, vatRate, vat, total, insuranceShare, patientShare: round2(total - insuranceShare) };
}

app.post('/api/invoices/preview', auth, wrap((req) => {
  const cid = req.user.clinic_id;
  const clinic = db.prepare('SELECT * FROM clinics WHERE id=?').get(cid);
  const patient = db.prepare('SELECT * FROM patients WHERE id=? AND clinic_id=?').get(req.body.patient_id, cid);
  if (!patient) throw new HttpError(400, 'المريض غير صحيح');
  const insurer = req.body.use_insurance && patient.insurer_id ? db.prepare('SELECT * FROM insurers WHERE id=?').get(patient.insurer_id) : null;
  const items = (req.body.items || []).map((it) => ({ qty: Number(it.qty) || 1, unit_price: Number(it.unit_price) || 0 }));
  return computeInvoice(clinic, patient, insurer, items, req.body.discount);
}));

// Issue a tax invoice: totals, VAT, insurance share, ZATCA QR and the e-invoice chain, in one transaction.
function issueInvoice(cid, body) {
  const { patient_id, visit_id, use_insurance, discount, paid, pay_method } = body || {};
  const clinic = db.prepare('SELECT * FROM clinics WHERE id=?').get(cid);
  const patient = db.prepare('SELECT * FROM patients WHERE id=? AND clinic_id=?').get(patient_id, cid);
  if (!patient) throw new HttpError(400, 'المريض غير صحيح');
  if (visit_id && db.prepare('SELECT 1 FROM invoices WHERE visit_id=? AND status<>\'void\'').get(visit_id)) throw new HttpError(409, 'هذه الزيارة لها فاتورة بالفعل');
  const svcStmt = db.prepare('SELECT * FROM services WHERE id=? AND clinic_id=?');
  const items = (body.items || []).map((it) => {
    const svc = it.service_id ? svcStmt.get(it.service_id, cid) : null;
    const qty = Number(it.qty) || 1;
    const unit = it.unit_price != null && it.unit_price !== '' ? Number(it.unit_price) : (svc?.price ?? 0);
    return { service_id: svc?.id || null, description: it.description || svc?.name || 'خدمة', qty, unit_price: unit, line_total: round2(qty * unit) };
  });
  if (!items.length) throw new HttpError(400, 'أضف خدمة واحدة على الأقل');
  const insurer = use_insurance && patient.insurer_id ? db.prepare('SELECT * FROM insurers WHERE id=?').get(patient.insurer_id) : null;
  const c = computeInvoice(clinic, patient, insurer, items, discount);
  const issuedAt = nowLocal();
  const year = issuedAt.slice(0, 4);
  const seq = db.prepare('SELECT COUNT(*) n FROM invoices WHERE clinic_id=? AND invoice_no LIKE ?').get(cid, `INV-${year}-%`).n + 1;
  const invoiceNo = `INV-${year}-${String(seq).padStart(5, '0')}`;
  const off = country.offsetHours(country.of(country.current()).tz);
  const isoTs = issuedAt.replace(' ', 'T') + `+${String(off).padStart(2, '0')}:00`;
  const qr = (clinic.country || 'SA') !== 'SA' ? null : zatcaQr({ sellerName: clinic.name, vatNumber: clinic.vat_number, timestamp: isoTs, total: c.total, vat: c.vat });
  const paidAmt = Math.min(round2(paid || 0), c.patientShare);
  const status = paidAmt >= c.patientShare ? 'paid' : paidAmt > 0 ? 'partial' : 'issued';
  const id = db.transaction(() => {
    const info = db.prepare(`INSERT INTO invoices (clinic_id,invoice_no,patient_id,visit_id,issued_at,subtotal,discount,vat_rate,vat,total,
      insurer_id,insurance_share,patient_share,paid,pay_method,claim_status,status,qr) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(cid, invoiceNo, patient.id, visit_id || null, issuedAt, c.subtotal, c.discount, c.vatRate, c.vat, c.total,
        insurer?.id || null, c.insuranceShare, c.patientShare, paidAmt, pay_method || null, insurer ? 'pending' : null, status, qr);
    const ins = db.prepare('INSERT INTO invoice_items (invoice_id,service_id,description,qty,unit_price,line_total) VALUES (?,?,?,?,?,?)');
    for (const it of items) ins.run(info.lastInsertRowid, it.service_id, it.description, it.qty, it.unit_price, it.line_total);
    einvoice.chainInvoice(info.lastInsertRowid);
    return info.lastInsertRowid;
  })();
  return { id, invoice_no: invoiceNo, total: c.total };
}
app.post('/api/invoices', auth, role('admin', 'reception', 'accountant', 'doctor'), wrap((req) => {
  const cid = req.user.clinic_id;
  const ref = growth.referralDiscount(cid, req.body.patient_id, req.body.referral_credits);
  const member = req.body.use_membership ? plusMod.membershipDiscount(cid, req.body.patient_id, req.body.items) : 0;
  let promo = null;
  try { promo = workMod.promoDiscount(cid, req.body.promo_code, req.body.patient_id, req.body.items); } catch (e) { throw new HttpError(e.status || 400, e.message); }
  const extra = round2(ref.amount + member + (promo ? promo.amount : 0));
  const out = db.transaction(() => {
    const inv = issueInvoice(cid, extra ? { ...req.body, discount: round2((Number(req.body.discount) || 0) + extra) } : req.body);
    ref.mark(inv.id);
    workMod.usePromo(cid, promo, inv.id, req.body.patient_id);
    const full = db.prepare('SELECT * FROM invoices WHERE id=?').get(inv.id);
    if (full.paid > 0) plusMod.onPaid(cid, full, full.paid, full.pay_method, req.user.id);
    return inv;
  })();
  audit(req, 'create', 'invoice', out.id);
  return { id: out.id, invoice_no: out.invoice_no };
}));

app.get('/api/invoices', auth, wrap((req) => {
  const from = req.query.from || today().slice(0, 8) + '01';
  const to = req.query.to || today();
  return db.prepare(`SELECT i.*, p.name patient_name, p.file_no, ins.name insurer_name FROM invoices i
    JOIN patients p ON p.id=i.patient_id LEFT JOIN insurers ins ON ins.id=i.insurer_id
    WHERE i.clinic_id=? AND substr(i.issued_at,1,10) BETWEEN ? AND ? ORDER BY i.id DESC`).all(req.user.clinic_id, from, to).map(({ inv_xml, ...r }) => r);
}));

app.get('/api/invoices/:id', auth, wrap(async (req) => {
  const cid = req.user.clinic_id;
  const inv = db.prepare(`SELECT i.*, p.name patient_name, p.file_no, p.national_id, p.phone, p.nationality,
      p.policy_no, p.member_no, ins.name insurer_name
    FROM invoices i JOIN patients p ON p.id=i.patient_id LEFT JOIN insurers ins ON ins.id=i.insurer_id
    WHERE i.id=? AND i.clinic_id=?`).get(req.params.id, cid);
  if (!inv) throw new HttpError(404, 'الفاتورة غير موجودة');
  delete inv.inv_xml;
  inv.items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id=?').all(inv.id);
  inv.clinic = db.prepare('SELECT name,name_en,vat_number,cr_number,phone,city,address FROM clinics WHERE id=?').get(cid);
  inv.qr_image = inv.qr ? await QRCode.toDataURL(inv.qr, { margin: 1, width: 180 }) : null;
  inv.total_words = require('./docs').tafqit(inv.total);
  const ref = (id) => (id ? db.prepare('SELECT id, invoice_no, doc_type FROM invoices WHERE id=?').get(id) : null);
  inv.links = { ref: ref(inv.ref_invoice_id), replaces: ref(inv.replaces_id),
    replaced_by: db.prepare('SELECT id, invoice_no FROM invoices WHERE replaces_id=?').get(inv.id) || null,
    credit_note: db.prepare("SELECT id, invoice_no, credit_reason FROM invoices WHERE ref_invoice_id=? AND doc_type='credit'").get(inv.id) || null };
  inv.clinic = db.prepare('SELECT name,name_en,vat_number,cr_number,phone,city,address,logo,doc_color FROM clinics WHERE id=?').get(cid);
  return inv;
}));

// Every payment on an invoice goes through here, so the wallet and loyalty points stay in step.
function payInvoice(cid, id, amount, method, userId) {
  const inv = db.prepare('SELECT * FROM invoices WHERE id=? AND clinic_id=?').get(id, cid);
  if (!inv || inv.status === 'void' || inv.doc_type === 'credit') throw new HttpError(404, 'الفاتورة غير موجودة');
  const paid = Math.min(round2(inv.paid + Number(amount || 0)), inv.patient_share);
  const delta = round2(paid - inv.paid);
  if (!(delta > 0)) throw new HttpError(400, 'لا يوجد مبلغ للتحصيل');
  const status = paid >= inv.patient_share ? 'paid' : paid > 0 ? 'partial' : 'issued';
  return db.transaction(() => {
    plusMod.onPaid(cid, inv, delta, method, userId);
    db.prepare('UPDATE invoices SET paid=?, status=?, pay_method=COALESCE(?,pay_method) WHERE id=?').run(paid, status, method || null, inv.id);
    return { paid, status };
  })();
}
app.post('/api/invoices/:id/pay', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
  const out = payInvoice(req.user.clinic_id, req.params.id, req.body.amount, req.body.pay_method, req.user.id);
  audit(req, 'pay', 'invoice', +req.params.id);
  return { ok: true, ...out };
}));

app.post('/api/invoices/:id/claim', auth, role('admin', 'accountant'), wrap((req) => {
  const s = req.body.claim_status;
  if (!['pending', 'submitted', 'approved', 'rejected', 'paid'].includes(s)) throw new HttpError(400, 'حالة غير صحيحة');
  updateRow('invoices', req.params.id, req.user.clinic_id, { claim_status: s });
  audit(req, 'claim', 'invoice', +req.params.id);
  return { ok: true };
}));

// Cancelling a tax invoice issues a credit note that points at it (ZATCA does not allow deleting an issued invoice).
app.post('/api/invoices/:id/void', auth, role('admin'), wrap((req) => {
  const inv = db.prepare('SELECT * FROM invoices WHERE id=? AND clinic_id=?').get(req.params.id, req.user.clinic_id);
  if (!inv || inv.status === 'void' || inv.doc_type === 'credit') throw new HttpError(404, 'الفاتورة غير موجودة أو ملغاة');
  const cn = db.transaction(() => {
    plusMod.onVoid(req.user.clinic_id, inv, req.user.id);
    return docsMod.createCreditNote(req.user.clinic_id, inv, req.body?.reason || 'إلغاء الفاتورة', req.user.id);
  })();
  audit(req, 'void', 'invoice', inv.id);
  return { ok: true, credit_note: cn };
}));

// ---------- lab & radiology orders ----------
app.get('/api/orders', auth, wrap((req) => {
  const status = req.query.status === 'done' ? 'done' : 'ordered';
  return db.prepare(`SELECT o.*, p.name patient_name, p.file_no, u.name doctor_name FROM orders o
    JOIN patients p ON p.id=o.patient_id LEFT JOIN users u ON u.id=o.doctor_id
    WHERE o.clinic_id=? AND o.status=? ORDER BY o.id DESC LIMIT 200`).all(req.user.clinic_id, status);
}));

app.post('/api/orders', auth, role('doctor', 'admin'), wrap((req) => {
  const cid = req.user.clinic_id;
  const { visit_id, kind, names } = req.body || {};
  const v = db.prepare('SELECT * FROM visits WHERE id=? AND clinic_id=?').get(visit_id, cid);
  if (!v) throw new HttpError(404, 'الزيارة غير موجودة');
  const list = (Array.isArray(names) ? names : []).map((n) => String(n).trim()).filter(Boolean);
  if (!list.length) throw new HttpError(400, 'اختر فحصاً واحداً على الأقل');
  const ins = db.prepare('INSERT INTO orders (clinic_id,patient_id,visit_id,doctor_id,kind,name) VALUES (?,?,?,?,?,?)');
  for (const n of list) ins.run(cid, v.patient_id, v.id, v.doctor_id, kind === 'rad' ? 'rad' : 'lab', n);
  audit(req, 'create', 'order', v.id);
  return { ok: true };
}));

app.put('/api/orders/:id', auth, wrap((req) => {
  const f = pick(req.body, ['result', 'abnormal']);
  f.status = 'done'; f.result_at = nowLocal();
  updateRow('orders', req.params.id, req.user.clinic_id, f);
  audit(req, 'result', 'order', +req.params.id);
  return { ok: true };
}));

app.delete('/api/orders/:id', auth, role('doctor', 'admin'), wrap((req) => {
  const r = db.prepare("DELETE FROM orders WHERE id=? AND clinic_id=? AND status='ordered'").run(req.params.id, req.user.clinic_id);
  if (!r.changes) throw new HttpError(404, 'غير موجود');
  return { ok: true };
}));

// ---------- expenses ----------
app.get('/api/expenses', auth, role('admin', 'accountant'), wrap((req) => {
  const from = req.query.from || today().slice(0, 8) + '01';
  const to = req.query.to || today();
  return db.prepare('SELECT * FROM expenses WHERE clinic_id=? AND spent_on BETWEEN ? AND ? ORDER BY spent_on DESC, id DESC').all(req.user.clinic_id, from, to);
}));

app.post('/api/expenses', auth, role('admin', 'accountant'), wrap((req) => {
  const f = pick(req.body, ['spent_on', 'category', 'description', 'amount', 'pay_method', 'vat']);
  if (!f.category || !(Number(f.amount) > 0)) throw new HttpError(400, 'اكتب البند والمبلغ');
  const vat = round2(Number(f.vat) || 0);
  if (vat < 0 || vat > Number(f.amount)) throw new HttpError(400, 'ضريبة المشتريات غير صحيحة');
  ownerMod.assertOpen(req.user.clinic_id, f.spent_on || today());
  const branch = branchMod.own(req.user.clinic_id, req.body.branch_id);
  const info = db.prepare('INSERT INTO expenses (clinic_id,spent_on,category,description,amount,pay_method,created_by,vat,branch_id) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(req.user.clinic_id, f.spent_on || today(), f.category, f.description || null, round2(f.amount), f.pay_method || null, req.user.id, vat, branch);
  audit(req, 'create', 'expense', info.lastInsertRowid);
  return { id: info.lastInsertRowid };
}));

app.delete('/api/expenses/:id', auth, role('admin'), wrap((req) => {
  const exp = db.prepare('SELECT spent_on FROM expenses WHERE id=? AND clinic_id=?').get(req.params.id, req.user.clinic_id);
  if (exp) ownerMod.assertOpen(req.user.clinic_id, exp.spent_on);
  const r = db.prepare('DELETE FROM expenses WHERE id=? AND clinic_id=?').run(req.params.id, req.user.clinic_id);
  if (!r.changes) throw new HttpError(404, 'غير موجود');
  audit(req, 'delete', 'expense', +req.params.id);
  return { ok: true };
}));

// ---------- daily cash closing ----------
app.get('/api/closing', auth, role('admin', 'accountant', 'reception'), wrap((req) => {
  const cid = req.user.clinic_id;
  const date = req.query.date || today();
  const byMethod = db.prepare(`SELECT COALESCE(pay_method,'غير محدد') method, COUNT(*) n, SUM(paid) amount FROM invoices
    WHERE clinic_id=? AND status<>'void' AND paid>0 AND substr(issued_at,1,10)=? GROUP BY pay_method ORDER BY amount DESC`).all(cid, date);
  const t = db.prepare(`SELECT COUNT(*) invoices, COALESCE(SUM(total),0) billed, COALESCE(SUM(paid),0) collected,
    COALESCE(SUM(insurance_share),0) insurance, COALESCE(SUM(patient_share-paid),0) due, COALESCE(SUM(vat),0) vat
    FROM invoices WHERE clinic_id=? AND status<>'void' AND substr(issued_at,1,10)=?`).get(cid, date);
  const expenses = db.prepare('SELECT * FROM expenses WHERE clinic_id=? AND spent_on=? ORDER BY id').all(cid, date);
  const cashIn = byMethod.filter((m) => m.method === 'نقدي').reduce((s, m) => s + m.amount, 0);
  const cashOut = expenses.filter((e) => e.pay_method === 'نقدي').reduce((s, e) => s + e.amount, 0);
  const extra = plusMod.closingExtra(cid, date);
  return { date, byMethod, totals: t, expenses, expensesTotal: round2(expenses.reduce((s, e) => s + e.amount, 0)), extra, drawer: round2(cashIn + extra.cash - cashOut) };
}));

// ---------- inventory ----------
app.get('/api/stock', auth, wrap((req) => db.prepare('SELECT s.*, (SELECT COUNT(*) FROM stock_batches b WHERE b.item_id=s.id AND b.qty_left>0) batches FROM stock_items s WHERE s.clinic_id=? ORDER BY s.name').all(req.user.clinic_id)));

app.post('/api/stock', auth, role('admin', 'accountant', 'reception'), wrap((req) => {
  const f = pick(req.body, ['name', 'unit', 'qty', 'min_qty', 'cost', 'expiry']);
  if (!f.name) throw new HttpError(400, 'اسم الصنف مطلوب');
  const info = db.prepare('INSERT INTO stock_items (clinic_id,name,unit,qty,min_qty,cost,expiry) VALUES (?,?,?,?,?,?,?)')
    .run(req.user.clinic_id, f.name, f.unit || null, Number(f.qty) || 0, Number(f.min_qty) || 0, f.cost == null ? null : Number(f.cost), f.expiry || null);
  audit(req, 'create', 'stock', info.lastInsertRowid);
  return { id: info.lastInsertRowid };
}));

app.put('/api/stock/:id', auth, role('admin', 'accountant', 'reception'), wrap((req) => {
  updateRow('stock_items', req.params.id, req.user.clinic_id, pick(req.body, ['name', 'unit', 'min_qty', 'cost', 'expiry']));
  return { ok: true };
}));

app.post('/api/stock/:id/move', auth, wrap((req) => {
  const item = db.prepare('SELECT * FROM stock_items WHERE id=? AND clinic_id=?').get(req.params.id, req.user.clinic_id);
  if (!item) throw new HttpError(404, 'الصنف غير موجود');
  const delta = Number(req.body.delta);
  if (!delta) throw new HttpError(400, 'اكتب الكمية');
  if (item.qty + delta < 0) throw new HttpError(400, 'الكمية المتوفرة لا تكفي');
  db.transaction(() => {
    db.prepare('UPDATE stock_items SET qty=qty+? WHERE id=?').run(delta, item.id);
    db.prepare('INSERT INTO stock_moves (item_id,delta,reason,user_id) VALUES (?,?,?,?)').run(item.id, delta, req.body.reason || null, req.user.id);
  })();
  audit(req, delta > 0 ? 'stock_in' : 'stock_out', 'stock', item.id);
  return { qty: item.qty + delta };
}));

// ---------- patient attachments ----------
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
app.post('/api/patients/:id/attachments', auth, wrap((req) => {
  const cid = req.user.clinic_id;
  const pt = db.prepare('SELECT photo_consent FROM patients WHERE id=? AND clinic_id=?').get(req.params.id, cid);
  if (!pt) throw new HttpError(404, 'المريض غير موجود');
  const { name, mime, data } = req.body || {};
  const photo = req.body?.kind === 'photo';
  if (photo && !pt.photo_consent) throw new HttpError(409, 'يلزم توقيع المريض على موافقة التصوير أولاً');
  if (photo && !/^image\//.test(mime || '')) throw new HttpError(400, 'صور قبل وبعد يجب أن تكون صورة');
  const stage = photo && ['before', 'after', 'progress'].includes(req.body.stage) ? req.body.stage : null;
  if (!name || !ALLOWED_MIME.includes(mime)) throw new HttpError(400, 'الملفات المسموحة: صور JPG و PNG وملفات PDF');
  const buf = Buffer.from(String(data || ''), 'base64');
  if (!buf.length || buf.length > 5 * 1024 * 1024) throw new HttpError(400, 'حجم الملف يجب ألا يتجاوز 5 ميجابايت');
  const info = db.prepare('INSERT INTO attachments (clinic_id,patient_id,name,mime,size,data,uploaded_by,kind,area,stage,taken_on) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(cid, req.params.id, String(name).slice(0, 120), mime, buf.length, buf, req.user.id, photo ? 'photo' : 'file',
      photo ? String(req.body.area || '').slice(0, 40) || null : null, stage, photo ? (/^\d{4}-\d{2}-\d{2}$/.test(req.body.taken_on || '') ? req.body.taken_on : today()) : null);
  audit(req, 'upload', 'attachment', info.lastInsertRowid);
  return { id: info.lastInsertRowid };
}));

app.get('/api/attachments/:id', auth, (req, res) => {
  const a = db.prepare('SELECT * FROM attachments WHERE id=? AND clinic_id=?').get(req.params.id, req.user.clinic_id);
  if (!a) return res.status(404).json({ error: 'غير موجود' });
  audit(req, 'view', 'attachment', a.id);
  res.set({ 'Content-Type': a.mime, 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }).send(a.data);
});

app.delete('/api/attachments/:id', auth, role('admin', 'doctor'), wrap((req) => {
  const r = db.prepare('DELETE FROM attachments WHERE id=? AND clinic_id=?').run(req.params.id, req.user.clinic_id);
  if (!r.changes) throw new HttpError(404, 'غير موجود');
  audit(req, 'delete', 'attachment', +req.params.id);
  return { ok: true };
}));

// ---------- prescription templates ----------
app.get('/api/rx-templates', auth, wrap((req) =>
  db.prepare('SELECT * FROM rx_templates WHERE clinic_id=? ORDER BY name').all(req.user.clinic_id).map((t) => ({ ...t, items: JSON.parse(t.items) }))));

app.post('/api/rx-templates', auth, role('doctor', 'admin'), wrap((req) => {
  const items = (Array.isArray(req.body.items) ? req.body.items : []).filter((i) => i && i.drug)
    .map((i) => ({ drug: String(i.drug), dose: i.dose || '', frequency: i.frequency || '', duration: i.duration || '' }));
  if (!req.body.name || !items.length) throw new HttpError(400, 'اكتب اسم القالب وأضف دواءً واحداً على الأقل');
  const info = db.prepare('INSERT INTO rx_templates (clinic_id,name,items) VALUES (?,?,?)').run(req.user.clinic_id, String(req.body.name).slice(0, 80), JSON.stringify(items));
  return { id: info.lastInsertRowid };
}));

app.delete('/api/rx-templates/:id', auth, role('doctor', 'admin'), wrap((req) => {
  db.prepare('DELETE FROM rx_templates WHERE id=? AND clinic_id=?').run(req.params.id, req.user.clinic_id);
  return { ok: true };
}));

// ---------- audit log (admin) ----------
app.get('/api/audit', auth, role('admin'), wrap((req) =>
  db.prepare(`SELECT l.id, l.action, l.entity, l.entity_id, l.at, u.name user_name FROM audit_log l LEFT JOIN users u ON u.id=l.user_id
    WHERE l.clinic_id=? ORDER BY l.id DESC LIMIT 200`).all(req.user.clinic_id)));

// ---------- public visit rating ----------
app.get('/api/public/rate/:token', wrap((req) => {
  const a = db.prepare(`SELECT a.rating, c.name clinic_name, u.name doctor_name FROM appointments a JOIN clinics c ON c.id=a.clinic_id JOIN users u ON u.id=a.doctor_id WHERE a.rate_token=?`).get(req.params.token);
  if (!a) throw new HttpError(404, 'الرابط غير صحيح');
  return a;
}));
app.post('/api/public/rate/:token', wrap((req) => {
  const stars = Math.round(Number(req.body.stars));
  if (!(stars >= 1 && stars <= 5)) throw new HttpError(400, 'اختر التقييم');
  const r = db.prepare('UPDATE appointments SET rating=?, rating_comment=? WHERE rate_token=? AND rating IS NULL')
    .run(stars, String(req.body.comment || '').slice(0, 500) || null, req.params.token);
  if (!r.changes) throw new HttpError(409, 'تم استلام تقييمك مسبقاً');
  return { ok: true, ...plusMod.afterRating(req.params.token, stars) };
}));

// ---------- patient recall ----------
// Patients worth calling back: a follow-up date that passed with nothing booked, or no visit for N months.
// A patient contacted recently drops off the list for RECALL_QUIET_DAYS; "not interested" removes them for a year.
const RECALL_QUIET_DAYS = 14;
const RECALL_OUTCOMES = ['contacted', 'no_answer', 'booked', 'declined'];
app.get('/api/recall', auth, wrap((req) => {
  const cid = req.user.clinic_id, d = today();
  const months = Math.min(36, Math.max(1, Number(req.query.months) || 6));
  const rows = db.prepare(`
    WITH last AS (
      SELECT v.patient_id, MAX(v.created_at) last_visit FROM visits v WHERE v.clinic_id=? GROUP BY v.patient_id
    ), lv AS (
      SELECT v.* FROM visits v JOIN last ON last.patient_id=v.patient_id AND last.last_visit=v.created_at WHERE v.clinic_id=?
    ), fu AS (
      SELECT v.patient_id, MAX(v.followup_date) followup_date FROM visits v WHERE v.clinic_id=? AND v.followup_date IS NOT NULL GROUP BY v.patient_id
    ), lc AS (
      SELECT patient_id, MAX(at) last_contact FROM recall_log WHERE clinic_id=? GROUP BY patient_id
    )
    SELECT p.id patient_id, p.name, p.phone, p.file_no, p.gender, lv.created_at last_visit, lv.diagnosis, u.id doctor_id, u.name doctor_name,
      fu.followup_date, lc.last_contact,
      (SELECT outcome FROM recall_log r WHERE r.patient_id=p.id ORDER BY r.at DESC, r.id DESC LIMIT 1) last_outcome,
      (SELECT COUNT(*) FROM recall_log r WHERE r.patient_id=p.id) attempts
    FROM patients p
    JOIN lv ON lv.patient_id=p.id
    JOIN users u ON u.id=lv.doctor_id
    LEFT JOIN fu ON fu.patient_id=p.id
    LEFT JOIN lc ON lc.patient_id=p.id
    WHERE p.clinic_id=?
      AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id=p.id AND a.status IN ('booked','confirmed','arrived','in_visit') AND substr(a.start_at,1,10) >= ?)
      AND ((fu.followup_date IS NOT NULL AND fu.followup_date < ? AND fu.followup_date >= substr(lv.created_at,1,10)) OR lv.created_at < date(?, ?))
      AND (lc.last_contact IS NULL OR lc.last_contact < datetime('now', ?))
      AND NOT EXISTS (SELECT 1 FROM recall_log r WHERE r.patient_id=p.id AND r.outcome='declined' AND r.at > datetime('now', '-365 days'))
    ORDER BY COALESCE(fu.followup_date, substr(lv.created_at,1,10))`)
    .all(cid, cid, cid, cid, cid, d, d, d, `-${months} months`, `-${RECALL_QUIET_DAYS} days`);
  const list = rows.map((r) => {
    const overdueFollowup = r.followup_date && r.followup_date < d && r.followup_date >= r.last_visit.slice(0, 10);
    const since = overdueFollowup ? r.followup_date : r.last_visit.slice(0, 10);
    return { ...r, reason: overdueFollowup ? 'followup' : 'inactive', days: Math.round((Date.parse(d) - Date.parse(since)) / 864e5) };
  });
  // Recall results over the last 90 days: who was contacted, and who booked within 30 days of being contacted.
  const stats = db.prepare(`
    SELECT COUNT(DISTINCT r.patient_id) contacted,
      COUNT(DISTINCT CASE WHEN EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id=r.patient_id AND a.created_at >= r.at AND a.created_at <= datetime(r.at, '+30 days')) THEN r.patient_id END) booked
    FROM recall_log r WHERE r.clinic_id=? AND r.at > datetime('now', '-90 days')`).get(cid);
  const week = db.prepare(`SELECT COUNT(*) n FROM recall_log WHERE clinic_id=? AND at > datetime('now', '-7 days')`).get(cid).n;
  return { months, quietDays: RECALL_QUIET_DAYS, list, stats: { ...stats, week } };
}));

app.post('/api/recall/:patientId', auth, wrap((req) => {
  const p = db.prepare('SELECT id FROM patients WHERE id=? AND clinic_id=?').get(req.params.patientId, req.user.clinic_id);
  if (!p) throw new HttpError(404, 'المريض غير موجود');
  const outcome = String(req.body.outcome || '');
  if (!RECALL_OUTCOMES.includes(outcome)) throw new HttpError(400, 'حالة غير صحيحة');
  const info = db.prepare('INSERT INTO recall_log (clinic_id,patient_id,user_id,outcome,note) VALUES (?,?,?,?,?)')
    .run(req.user.clinic_id, p.id, req.user.id, outcome, String(req.body.note || '').slice(0, 300) || null);
  audit(req, 'recall', 'patient', p.id);
  return { id: info.lastInsertRowid };
}));

// ---------- e-invoice (ZATCA phase 2 groundwork) ----------
app.get('/api/invoices/:id/xml', auth, (req, res, next) => {
  try {
    const inv = db.prepare('SELECT invoice_no, inv_xml, signed_xml FROM invoices WHERE id=? AND clinic_id=?').get(req.params.id, req.user.clinic_id);
    if (!inv || !inv.inv_xml) throw new HttpError(404, 'الفاتورة غير موجودة');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${inv.invoice_no}.xml"`);
    res.send(inv.signed_xml || '<?xml version="1.0" encoding="UTF-8"?>\n' + inv.inv_xml);
  } catch (e) { next(e); }
});
app.get('/api/einvoice/status', auth, role('admin', 'accountant'), wrap((req) => {
  const clinic = db.prepare('SELECT * FROM clinics WHERE id=?').get(req.user.clinic_id);
  const egs = db.prepare('SELECT status FROM zatca_egs WHERE clinic_id=?').get(req.user.clinic_id);
  return { readiness: zatcaReadiness(clinic), chain: einvoice.verifyChain(req.user.clinic_id), onboarded: egs?.status === 'active' };
}));

// ---------- backups & data export ----------
app.get('/api/backup/status', auth, role('admin'), wrap(() => backup.status()));
// Everything this clinic owns, as one JSON file (data portability). Password hashes, sessions and file contents are left out.
app.get('/api/export/clinic', auth, role('admin'), (req, res, next) => {
  try {
    const cid = req.user.clinic_id;
    const q = (sql) => db.prepare(sql).all(cid);
    const out = {
      exported_at: new Date().toISOString(),
      clinic: db.prepare('SELECT * FROM clinics WHERE id=?').get(cid),
      users: q('SELECT id,name,email,role,specialty,active,commission_pct,created_at FROM users WHERE clinic_id=?'),
      services: q('SELECT * FROM services WHERE clinic_id=?'),
      insurers: q('SELECT * FROM insurers WHERE clinic_id=?'),
      patients: q('SELECT * FROM patients WHERE clinic_id=?'),
      appointments: q('SELECT * FROM appointments WHERE clinic_id=?'),
      visits: q('SELECT * FROM visits WHERE clinic_id=?'),
      prescriptions: q('SELECT r.* FROM prescriptions r JOIN visits v ON v.id=r.visit_id WHERE v.clinic_id=?'),
      invoices: q('SELECT * FROM invoices WHERE clinic_id=?'),
      invoice_items: q('SELECT it.* FROM invoice_items it JOIN invoices i ON i.id=it.invoice_id WHERE i.clinic_id=?'),
      orders: q('SELECT * FROM orders WHERE clinic_id=?'),
      expenses: q('SELECT * FROM expenses WHERE clinic_id=?'),
      stock_items: q('SELECT * FROM stock_items WHERE clinic_id=?'),
      stock_moves: q('SELECT m.* FROM stock_moves m JOIN stock_items s ON s.id=m.item_id WHERE s.clinic_id=?'),
      attachments: q('SELECT id,patient_id,name,mime,size,uploaded_by,created_at FROM attachments WHERE clinic_id=?'),
      rx_templates: q('SELECT * FROM rx_templates WHERE clinic_id=?'),
      recall_log: q('SELECT * FROM recall_log WHERE clinic_id=?'),
    };
    audit(req, 'export', 'clinic', cid);
    res.setHeader('Content-Disposition', `attachment; filename="clinic-data-${today()}.json"`);
    res.json(out);
  } catch (e) { next(e); }
});

// ---------- alerts ----------
app.get('/api/alerts', auth, wrap((req) => {
  const cid = req.user.clinic_id;
  const d = today();
  const followups = db.prepare(`SELECT v.followup_date, p.id patient_id, p.name, p.phone, u.name doctor_name FROM visits v
    JOIN patients p ON p.id=v.patient_id JOIN users u ON u.id=v.doctor_id
    WHERE v.clinic_id=? AND v.followup_date BETWEEN date(?, '-3 days') AND date(?, '+7 days')
      AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id=p.id AND a.status NOT IN ('cancelled','no_show') AND substr(a.start_at,1,10) >= date(?, '-3 days') AND a.created_at > v.created_at)
    ORDER BY v.followup_date LIMIT 20`).all(cid, d, d, d);
  const insurance = db.prepare(`SELECT p.id patient_id, p.name, p.phone, p.insurance_expiry, i.name insurer_name FROM patients p
    JOIN insurers i ON i.id=p.insurer_id WHERE p.clinic_id=? AND p.insurance_expiry BETWEEN ? AND date(?, '+30 days') ORDER BY p.insurance_expiry LIMIT 20`).all(cid, d, d);
  const unconfirmed = db.prepare(`SELECT a.id, a.start_at, p.id patient_id, p.name, p.phone, u.name doctor_name FROM appointments a
    JOIN patients p ON p.id=a.patient_id JOIN users u ON u.id=a.doctor_id
    WHERE a.clinic_id=? AND a.status='booked' AND substr(a.start_at,1,10)=date(?, '+1 day') ORDER BY a.start_at`).all(cid, d);
  const results = db.prepare(`SELECT COUNT(*) n FROM orders WHERE clinic_id=? AND status='ordered'`).get(cid).n;
  const lowStock = db.prepare(`SELECT id,name,qty,min_qty,unit,expiry FROM stock_items WHERE clinic_id=? AND (qty <= min_qty OR (expiry IS NOT NULL AND expiry <= date(?, '+30 days'))) ORDER BY name LIMIT 20`).all(cid, d);
  return { followups, insurance, unconfirmed, pendingOrders: results, lowStock, ...growth.alerts(cid), ...plusMod.alerts(cid), ...fatooraMod.alerts(cid) };
}));

// ---------- dashboard & reports ----------
app.get('/api/dashboard', auth, wrap((req) => {
  const cid = req.user.clinic_id;
  const d = today();
  const q = (sql, ...p) => db.prepare(sql).get(cid, ...p);
  const appts = db.prepare(`SELECT status, COUNT(*) n FROM appointments WHERE clinic_id=? AND start_at LIKE ? GROUP BY status`).all(cid, d + '%');
  const byStatus = Object.fromEntries(appts.map((r) => [r.status, r.n]));
  const revenue = q(`SELECT COALESCE(SUM(paid),0) cash, COALESCE(SUM(total),0) billed, COALESCE(SUM(insurance_share),0) ins
    FROM invoices WHERE clinic_id=? AND status<>'void' AND issued_at LIKE ?`, d + '%');
  const newPatients = q('SELECT COUNT(*) n FROM patients WHERE clinic_id=? AND created_at LIKE ?', new Date().toISOString().slice(0, 10) + '%').n;
  const unpaid = q(`SELECT COALESCE(SUM(patient_share-paid),0) n FROM invoices WHERE clinic_id=? AND status IN ('issued','partial')`).n;
  const pendingClaims = q(`SELECT COUNT(*) n, COALESCE(SUM(insurance_share),0) amt FROM invoices WHERE clinic_id=? AND claim_status IN ('pending','submitted') AND status<>'void'`);
  const week = db.prepare(`SELECT substr(issued_at,1,10) day, SUM(total) total, COUNT(*) n FROM invoices WHERE clinic_id=? AND status<>'void'
    AND substr(issued_at,1,10) >= date(?, '-13 days') GROUP BY day ORDER BY day`).all(cid, d);
  const doctors = db.prepare(`SELECT u.id, u.name, u.specialty,
      SUM(CASE WHEN a.id IS NOT NULL THEN 1 ELSE 0 END) total,
      SUM(CASE WHEN a.status='done' THEN 1 ELSE 0 END) done,
      SUM(CASE WHEN a.status IN ('arrived','in_visit') THEN 1 ELSE 0 END) waiting
    FROM users u LEFT JOIN appointments a ON a.doctor_id=u.id AND a.start_at LIKE ? AND a.status NOT IN ('cancelled')
    WHERE u.clinic_id=? AND u.role='doctor' AND u.active=1 GROUP BY u.id ORDER BY u.name`).all(d + '%', cid);
  const yesterday = q(`SELECT COALESCE(SUM(total),0) billed FROM invoices WHERE clinic_id=? AND status<>'void' AND substr(issued_at,1,10)=date(?, '-1 day')`, d).billed;
  const patientsTotal = q('SELECT COUNT(*) n FROM patients WHERE clinic_id=?').n;
  return { date: d, byStatus, total: appts.reduce((s, r) => s + r.n, 0), revenue, newPatients, unpaid, pendingClaims, week, doctors, yesterday, patientsTotal };
}));

app.get('/api/reports', auth, role('admin', 'accountant'), wrap((req) => {
  const cid = req.user.clinic_id;
  const from = req.query.from || today().slice(0, 8) + '01';
  const to = req.query.to || today();
  const range = [cid, from, to];
  const totals = db.prepare(`SELECT COUNT(*) invoices, COALESCE(SUM(subtotal),0) subtotal, COALESCE(SUM(discount),0) discount,
    COALESCE(SUM(vat),0) vat, COALESCE(SUM(total),0) total, COALESCE(SUM(paid),0) paid, COALESCE(SUM(insurance_share),0) insurance
    FROM invoices WHERE clinic_id=? AND status<>'void' AND substr(issued_at,1,10) BETWEEN ? AND ?`).get(...range);
  const byDoctor = db.prepare(`SELECT u.name doctor, u.commission_pct, COUNT(DISTINCT v.id) visits, COALESCE(SUM(i.total),0) revenue,
      ROUND(COALESCE(SUM(i.total - i.vat),0) * u.commission_pct / 100, 2) commission,
      (SELECT ROUND(AVG(a.rating),1) FROM appointments a WHERE a.doctor_id=u.id AND a.rating IS NOT NULL) rating
    FROM visits v JOIN users u ON u.id=v.doctor_id LEFT JOIN invoices i ON i.visit_id=v.id AND i.status<>'void'
    WHERE v.clinic_id=? AND substr(v.created_at,1,10) BETWEEN ? AND ? GROUP BY u.id ORDER BY revenue DESC`).all(...range);
  const byService = db.prepare(`SELECT it.description service, SUM(it.qty) qty, SUM(it.line_total) revenue
    FROM invoice_items it JOIN invoices i ON i.id=it.invoice_id
    WHERE i.clinic_id=? AND i.status<>'void' AND substr(i.issued_at,1,10) BETWEEN ? AND ? GROUP BY it.description ORDER BY revenue DESC`).all(...range);
  const byInsurer = db.prepare(`SELECT COALESCE(ins.name,'نقدي') insurer, COUNT(*) n, SUM(i.insurance_share) insurance, SUM(i.patient_share) patient
    FROM invoices i LEFT JOIN insurers ins ON ins.id=i.insurer_id
    WHERE i.clinic_id=? AND i.status<>'void' AND substr(i.issued_at,1,10) BETWEEN ? AND ? GROUP BY ins.id ORDER BY insurance DESC`).all(...range);
  const appts = db.prepare(`SELECT status, COUNT(*) n FROM appointments WHERE clinic_id=? AND substr(start_at,1,10) BETWEEN ? AND ? GROUP BY status`).all(...range);
  const sources = db.prepare(`SELECT source, COUNT(*) n FROM appointments WHERE clinic_id=? AND substr(start_at,1,10) BETWEEN ? AND ? GROUP BY source`).all(...range);
  const daily = db.prepare(`SELECT substr(issued_at,1,10) day, SUM(total) total FROM invoices WHERE clinic_id=? AND status<>'void'
    AND substr(issued_at,1,10) BETWEEN ? AND ? GROUP BY day ORDER BY day`).all(...range);
  const expenses = db.prepare(`SELECT category, SUM(amount) amount FROM expenses WHERE clinic_id=? AND spent_on BETWEEN ? AND ? GROUP BY category ORDER BY amount DESC`).all(...range);
  const expensesTotal = round2(expenses.reduce((s, e) => s + e.amount, 0));
  const topDx = db.prepare(`SELECT diagnosis, COUNT(*) n FROM visits WHERE clinic_id=? AND diagnosis IS NOT NULL AND substr(created_at,1,10) BETWEEN ? AND ?
    GROUP BY diagnosis ORDER BY n DESC LIMIT 6`).all(...range);
  const ratings = db.prepare(`SELECT COUNT(*) n, ROUND(AVG(rating),1) avg FROM appointments WHERE clinic_id=? AND rating IS NOT NULL AND substr(start_at,1,10) BETWEEN ? AND ?`).get(...range);
  const reviews = db.prepare(`SELECT a.rating, a.rating_comment, a.start_at, p.name patient_name, u.name doctor_name FROM appointments a JOIN patients p ON p.id=a.patient_id JOIN users u ON u.id=a.doctor_id
    WHERE a.clinic_id=? AND a.rating IS NOT NULL AND substr(a.start_at,1,10) BETWEEN ? AND ? ORDER BY a.start_at DESC LIMIT 6`).all(...range);
  return { from, to, totals, byDoctor, byService, byInsurer, appts, sources, daily, expenses, expensesTotal, net: round2(totals.total - totals.vat - expensesTotal), topDx, ratings, reviews };
}));

// ---------- public online booking ----------
function publicClinic(slug) {
  const c = db.prepare('SELECT * FROM clinics WHERE slug=? AND online_booking=1').get(slug);
  if (!c) throw new HttpError(404, 'العيادة غير موجودة');
  country.enterCountry(c.country);
  return c;
}
function freeSlots(clinic, doctorId, date, duration) {
  const taken = db.prepare(`SELECT start_at, duration_min FROM appointments WHERE clinic_id=? AND doctor_id=? AND start_at LIKE ?
    AND status NOT IN ('cancelled','no_show')`).all(clinic.id, doctorId, date + '%');
  const toMin = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  const busy = taken.map((a) => [toMin(a.start_at.slice(11)), toMin(a.start_at.slice(11)) + a.duration_min]);
  const now = nowLocal();
  const slots = [];
  const own = customMod.hoursFor(clinic, Number(doctorId), date);
  const ranges = own === null ? [[clinic.open_time, clinic.close_time]] : own;
  for (const [from, to] of ranges) for (let m = toMin(from); m + duration <= toMin(to); m += clinic.slot_min) {
    const t = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    if (`${date} ${t}` <= now.slice(0, 16)) continue;
    if (busy.some(([s, e]) => m < e && m + duration > s)) continue;
    slots.push(t);
  }
  return slots;
}

app.get('/api/public/:slug', wrap((req) => {
  const c = publicClinic(req.params.slug);
  return {
    clinic: { name: c.name, city: c.city, phone: c.phone, address: c.address, country: c.country || 'SA' },
    look: (({ theme, brand, booking }) => ({ theme, brand, booking }))(customMod.json(c.prefs, {})),
    doctors: db.prepare("SELECT id,name,specialty,photo,bio FROM users WHERE clinic_id=? AND role='doctor' AND active=1").all(c.id),
    services: db.prepare('SELECT id,name,price,duration_min FROM services WHERE clinic_id=? AND active=1 AND price>0').all(c.id),
  };
}));

app.get('/api/public/:slug/slots', wrap((req) => {
  const c = publicClinic(req.params.slug);
  const { doctor_id, date, service_id } = req.query;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw new HttpError(400, 'التاريخ غير صحيح');
  const svc = service_id ? db.prepare('SELECT duration_min FROM services WHERE id=? AND clinic_id=?').get(service_id, c.id) : null;
  return freeSlots(c, doctor_id, date, svc?.duration_min || c.slot_min);
}));

app.post('/api/public/:slug/book', wrap((req) => {
  const c = publicClinic(req.params.slug);
  const { name, phone, national_id, doctor_id, service_id, date, time } = req.body || {};
  if (!name || !phone || !doctor_id || !date || !time) throw new HttpError(400, 'أكمل جميع الحقول');
  if (!db.prepare("SELECT 1 FROM users WHERE id=? AND clinic_id=? AND role='doctor' AND active=1").get(doctor_id, c.id)) throw new HttpError(400, 'الطبيب غير صحيح');
  const svc = service_id ? db.prepare('SELECT * FROM services WHERE id=? AND clinic_id=?').get(service_id, c.id) : null;
  const duration = svc?.duration_min || c.slot_min;
  if (!freeSlots(c, doctor_id, date, duration).includes(time)) throw new HttpError(409, 'هذا الوقت لم يعد متاحاً، اختر وقتاً آخر');
  const out = db.transaction(() => {
    const lp = country.localPhone(phone);
    if (!lp) throw new HttpError(400, country.phoneError(c.country));
    let p = db.prepare('SELECT id FROM patients WHERE clinic_id=? AND phone=?').get(c.id, lp);
    if (!p) p = createPatient(c.id, { name, phone: lp, national_id: national_id || null });
    const info = db.prepare(`INSERT INTO appointments (clinic_id,patient_id,doctor_id,service_id,start_at,duration_min,source)
      VALUES (?,?,?,?,?,?,'online')`).run(c.id, p.id, doctor_id, svc?.id || null, `${date} ${time}`, duration);
    return info.lastInsertRowid;
  })();
  return { ok: true, id: out };
}));

// ---------- errors & SPA ----------
const features = require('./features')(app, { auth, role, wrap, HttpError, audit, pick, updateRow, today, nowLocal, round2, addMinutes, assertFree, assertResourceFree, nextQueueNo, issueInvoice });
plusMod = require('./plus')(app, { auth, role, wrap, HttpError, audit, pick, updateRow, today, nowLocal, round2, issueInvoice, payInvoice });
reportsMod = require('./reports')(app, { auth, role, wrap, HttpError, today, round2 });
clinicalMod = require('./clinical2')(app, { auth, role, wrap, HttpError, audit, today, nowLocal });
ownerMod = require('./owner')(app, { auth, role, wrap, HttpError, audit, today, nowLocal, round2, getReports: () => reportsMod, getPlus: () => plusMod });
docsMod = require('./docs')(app, { auth, role, wrap, HttpError, audit, nowLocal, round2, issueInvoice, zatcaQr, getPlus: () => plusMod });
fatooraMod = require('./fatoora-app')(app, { auth, role, wrap, HttpError, audit, nowLocal });
growth = require('./growth')(app, { auth, role, wrap, HttpError, audit, pick, updateRow, today, nowLocal, round2, assertFree, createPatient });
app.use('/api', (req, res) => res.status(404).json({ error: 'غير موجود' }));
app.get('/book/:slug', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'book.html')));
app.get('/rate/:token', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'rate.html')));
for (const [route, file] of [['/a/:token', 'appt.html'], ['/checkin/:slug', 'checkin.html'], ['/plan/:token', 'plan.html'], ['/tv/:token', 'tv.html'], ['/d/:token', 'doc.html'], ['/p/:token', 'portal.html']])
  app.get(route, (req, res) => res.sendFile(path.join(__dirname, '..', 'public', file)));
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'حدث خطأ غير متوقع' : err.message });
});

module.exports = { app, computeInvoice, fatoora: () => fatooraMod };

if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Clinic app on http://localhost:${port}`));
  if (process.env.BACKUP_DISABLED !== '1') backup.schedule();
  const linked = einvoice.backfill();
  if (linked) console.log(`Linked ${linked} older invoices into the e-invoice chain`);
}
