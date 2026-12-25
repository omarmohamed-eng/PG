// Clinic features from the January plan (items 107 to 119): rooms and devices, waitlist, QR check-in, the waiting
// room screen, pre-visit questionnaire, post-procedure instructions, session packages, treatment plans with quotes,
// signed consents, dental chart, face and body map, before/after photos.
const crypto = require('crypto');
const db = require('./db');
const QRCode = require('qrcode');

const token = () => crypto.randomBytes(18).toString('base64url');
const FDI = new Set([11, 12, 13, 14, 15, 16, 17, 18, 21, 22, 23, 24, 25, 26, 27, 28, 31, 32, 33, 34, 35, 36, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48,
  51, 52, 53, 54, 55, 61, 62, 63, 64, 65, 71, 72, 73, 74, 75, 81, 82, 83, 84, 85].map(String));
const TOOTH_STATES = ['healthy', 'caries', 'filling', 'root_canal', 'crown', 'missing', 'implant', 'bridge', 'extract'];
const firstName = (n) => String(n || '').split(' ')[0];
const cleanSignature = (sig, HttpError) => {
  if (typeof sig !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(sig) || sig.length > 300000) throw new HttpError(400, 'التوقيع غير صالح');
  return sig;
};

module.exports = function features(app, h) {
  const { auth, role, wrap, HttpError, audit, pick, updateRow, today, nowLocal, round2, addMinutes, assertFree, assertResourceFree, nextQueueNo, issueInvoice } = h;
  const own = (table, id, cid, msg = 'غير موجود') => {
    const row = db.prepare(`SELECT * FROM ${table} WHERE id=? AND clinic_id=?`).get(id, cid);
    if (!row) throw new HttpError(404, msg);
    return row;
  };
  const ownPatient = (id, cid) => own('patients', id, cid, 'المريض غير موجود');
  const ptokenFor = (a) => {
    if (a.ptoken) return a.ptoken;
    const t = token();
    db.prepare('UPDATE appointments SET ptoken=? WHERE id=?').run(t, a.id);
    return t;
  };

  /* ---------- 115 rooms and devices ---------- */
  app.get('/api/resources', auth, wrap((req) => db.prepare('SELECT * FROM resources WHERE clinic_id=? ORDER BY active DESC, kind, name').all(req.user.clinic_id)));
  app.post('/api/resources', auth, role('admin'), wrap((req) => {
    const { name, kind } = req.body || {};
    if (!name) throw new HttpError(400, 'اكتب الاسم');
    const id = db.prepare('INSERT INTO resources (clinic_id,name,kind) VALUES (?,?,?)').run(req.user.clinic_id, String(name).slice(0, 60), kind === 'device' ? 'device' : 'room').lastInsertRowid;
    audit(req, 'create', 'resource', id);
    return { id };
  }));
  app.put('/api/resources/:id', auth, role('admin'), wrap((req) => {
    const f = pick(req.body, ['name', 'kind', 'active']);
    if (f.kind && !['room', 'device'].includes(f.kind)) throw new HttpError(400, 'النوع غير صحيح');
    if (f.active !== undefined) f.active = f.active ? 1 : 0;
    updateRow('resources', req.params.id, req.user.clinic_id, f);
    return { ok: true };
  }));
  // Day view of each room and device.
  app.get('/api/resources/day', auth, wrap((req) => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : today();
    const cid = req.user.clinic_id;
    const resources = db.prepare('SELECT * FROM resources WHERE clinic_id=? AND active=1 ORDER BY kind DESC, name').all(cid);
    const appts = db.prepare(`SELECT a.id,a.start_at,a.duration_min,a.status,a.resource_id,p.name patient_name,u.name doctor_name,s.name service_name
      FROM appointments a JOIN patients p ON p.id=a.patient_id JOIN users u ON u.id=a.doctor_id LEFT JOIN services s ON s.id=a.service_id
      WHERE a.clinic_id=? AND a.resource_id IS NOT NULL AND a.start_at LIKE ? AND a.status NOT IN ('cancelled','no_show') ORDER BY a.start_at`).all(cid, date + '%');
    return { date, resources: resources.map((r) => ({ ...r, appointments: appts.filter((a) => a.resource_id === r.id) })) };
  }));

  // One appointment with what the visit screen and the detail card need.
  app.get('/api/appointments/:id', auth, wrap((req) => {
    const a = db.prepare(`SELECT a.*, p.name patient_name, p.phone, p.file_no, u.name doctor_name, u.room doctor_room, s.name service_name, s.instructions, s.consent_id, r.name resource_name,
        (SELECT id FROM visits v WHERE v.appointment_id=a.id) visit_id
      FROM appointments a JOIN patients p ON p.id=a.patient_id JOIN users u ON u.id=a.doctor_id LEFT JOIN services s ON s.id=a.service_id LEFT JOIN resources r ON r.id=a.resource_id
      WHERE a.id=? AND a.clinic_id=?`).get(req.params.id, req.user.clinic_id);
    if (!a) throw new HttpError(404, 'الموعد غير موجود');
    a.intake = a.intake ? JSON.parse(a.intake) : null;
    return a;
  }));
  // QR image for links the clinic prints or shows (check-in poster, plan link).
  app.post('/api/qr', auth, wrap(async (req) => {
    const text = String(req.body?.text || '');
    if (!/^https?:\/\//.test(text) || text.length > 500) throw new HttpError(400, 'رابط غير صالح');
    return { image: await QRCode.toDataURL(text, { margin: 1, width: 360 }) };
  }));

  /* ---------- 116 recurring: cancel the rest of a series ---------- */
  app.post('/api/appointments/:id/cancel-series', auth, wrap((req) => {
    const a = own('appointments', req.params.id, req.user.clinic_id, 'الموعد غير موجود');
    if (!a.series_id) throw new HttpError(400, 'هذا الموعد ليس ضمن سلسلة');
    const r = db.prepare("UPDATE appointments SET status='cancelled' WHERE series_id=? AND clinic_id=? AND start_at>=? AND status IN ('booked','confirmed')")
      .run(a.series_id, req.user.clinic_id, a.start_at);
    audit(req, 'cancel-series', 'appointment', a.id);
    return { cancelled: r.changes };
  }));
  app.get('/api/appointments/:id/series', auth, wrap((req) => {
    const a = own('appointments', req.params.id, req.user.clinic_id, 'الموعد غير موجود');
    if (!a.series_id) return [];
    return db.prepare('SELECT id,start_at,status FROM appointments WHERE series_id=? AND clinic_id=? ORDER BY start_at').all(a.series_id, req.user.clinic_id);
  }));

  /* ---------- 114 smart waitlist ---------- */
  function waitlistMatches(cid, slot) {
    const day = slot.start_at.slice(0, 10), hour = Number(slot.start_at.slice(11, 13));
    const part = hour < 15 ? 'morning' : 'evening';
    return db.prepare(`SELECT w.*, p.name patient_name, p.phone, u.name doctor_name, s.name service_name FROM waitlist w
      JOIN patients p ON p.id=w.patient_id LEFT JOIN users u ON u.id=w.doctor_id LEFT JOIN services s ON s.id=w.service_id
      WHERE w.clinic_id=? AND w.status IN ('waiting','offered') AND (w.doctor_id IS NULL OR w.doctor_id=?)
        AND (w.from_date IS NULL OR w.from_date<=?) AND (w.to_date IS NULL OR w.to_date>=?)
        AND (w.part_of_day='any' OR w.part_of_day=?) AND w.patient_id<>?
      ORDER BY (w.doctor_id IS NOT NULL) DESC, (w.service_id IS ? OR w.service_id=?) DESC, w.created_at`)
      .all(cid, slot.doctor_id, day, day, part, slot.patient_id || 0, slot.service_id ?? null, slot.service_id ?? null);
  }
  app.get('/api/waitlist', auth, wrap((req) => db.prepare(`SELECT w.*, p.name patient_name, p.phone, p.file_no, u.name doctor_name, s.name service_name FROM waitlist w
    JOIN patients p ON p.id=w.patient_id LEFT JOIN users u ON u.id=w.doctor_id LEFT JOIN services s ON s.id=w.service_id
    WHERE w.clinic_id=? AND w.status IN ('waiting','offered') ORDER BY w.created_at`).all(req.user.clinic_id)));
  app.post('/api/waitlist', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const f = pick(req.body, ['patient_id', 'doctor_id', 'service_id', 'from_date', 'to_date', 'part_of_day', 'notes']);
    ownPatient(f.patient_id, cid);
    if (f.doctor_id) own('users', f.doctor_id, cid);
    if (f.service_id) own('services', f.service_id, cid);
    if (f.part_of_day && !['any', 'morning', 'evening'].includes(f.part_of_day)) throw new HttpError(400, 'الفترة غير صحيحة');
    const id = db.prepare(`INSERT INTO waitlist (clinic_id,patient_id,doctor_id,service_id,from_date,to_date,part_of_day,notes) VALUES (?,?,?,?,?,?,?,?)`)
      .run(cid, f.patient_id, f.doctor_id || null, f.service_id || null, f.from_date || null, f.to_date || null, f.part_of_day || 'any', f.notes || null).lastInsertRowid;
    audit(req, 'create', 'waitlist', id);
    return { id };
  }));
  app.patch('/api/waitlist/:id', auth, wrap((req) => {
    const f = pick(req.body, ['status']);
    if (!['waiting', 'offered', 'booked', 'removed'].includes(f.status)) throw new HttpError(400, 'الحالة غير صحيحة');
    if (f.status === 'offered') f.offered_at = nowLocal();
    updateRow('waitlist', req.params.id, req.user.clinic_id, f);
    return { ok: true };
  }));
  // Who could take this freed slot.
  app.get('/api/appointments/:id/waitlist', auth, wrap((req) => {
    const a = own('appointments', req.params.id, req.user.clinic_id, 'الموعد غير موجود');
    const doc = db.prepare('SELECT name FROM users WHERE id=?').get(a.doctor_id);
    return { slot: { start_at: a.start_at, duration_min: a.duration_min, doctor_id: a.doctor_id, doctor_name: doc && doc.name, service_id: a.service_id, resource_id: a.resource_id }, matches: waitlistMatches(req.user.clinic_id, a) };
  }));
  app.post('/api/waitlist/:id/book', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const w = own('waitlist', req.params.id, cid);
    const { start_at, doctor_id, duration_min, service_id, resource_id } = req.body || {};
    if (!start_at || !doctor_id) throw new HttpError(400, 'الموعد غير مكتمل');
    const dur = Number(duration_min) || 20;
    assertFree(cid, doctor_id, start_at, dur);
    assertResourceFree(cid, resource_id || null, start_at, dur);
    const id = db.transaction(() => {
      const r = db.prepare('INSERT INTO appointments (clinic_id,patient_id,doctor_id,service_id,start_at,duration_min,resource_id,source) VALUES (?,?,?,?,?,?,?,?)')
        .run(cid, w.patient_id, doctor_id, service_id || w.service_id || null, start_at, dur, resource_id || null, 'waitlist').lastInsertRowid;
      db.prepare("UPDATE waitlist SET status='booked' WHERE id=?").run(w.id);
      return r;
    })();
    audit(req, 'create', 'appointment', id);
    return { id };
  }));

  /* ---------- 117 QR check-in, 113 pre-visit questionnaire ---------- */
  app.get('/api/appointments/:id/links', auth, wrap((req) => {
    const a = own('appointments', req.params.id, req.user.clinic_id, 'الموعد غير موجود');
    return { token: ptokenFor(a) };
  }));
  const publicAppt = (t) => {
    const a = t && db.prepare(`SELECT a.*, p.name patient_name, p.allergies, p.chronic, u.name doctor_name, u.room doctor_room, s.name service_name, c.name clinic_name, c.name_en clinic_en, c.slug, r.name resource_name
      FROM appointments a JOIN patients p ON p.id=a.patient_id JOIN users u ON u.id=a.doctor_id JOIN clinics c ON c.id=a.clinic_id
      LEFT JOIN services s ON s.id=a.service_id LEFT JOIN resources r ON r.id=a.resource_id WHERE a.ptoken=?`).get(String(t));
    if (!a) throw new HttpError(404, 'الرابط غير صحيح');
    return a;
  };
  const publicView = (a) => ({
    clinic: a.clinic_name, clinic_en: a.clinic_en, patient: firstName(a.patient_name), start_at: a.start_at, doctor: a.doctor_name, service: a.service_name,
    status: a.status, queue_no: a.queue_no, intake_done: !!a.intake_at, can_checkin: canCheckIn(a), room: a.resource_name || a.doctor_room,
  });
  // Check-in opens 2 hours before the appointment, on its day.
  const canCheckIn = (a) => ['booked', 'confirmed'].includes(a.status) && a.start_at.slice(0, 10) === today() && a.start_at <= addMinutes(nowLocal().slice(0, 16), 120);
  function checkIn(a) {
    if (a.status === 'arrived' || a.status === 'in_visit') return a.queue_no;
    if (!canCheckIn(a)) throw new HttpError(409, a.start_at.slice(0, 10) !== today() ? 'تسجيل الوصول متاح يوم الموعد فقط' : ['done', 'cancelled', 'no_show'].includes(a.status) ? 'هذا الموعد غير متاح' : 'تسجيل الوصول يفتح قبل الموعد بساعتين');
    const q = a.queue_no || nextQueueNo(a.clinic_id, a.start_at.slice(0, 10));
    db.prepare("UPDATE appointments SET status='arrived', arrived_at=COALESCE(arrived_at,?), queue_no=? WHERE id=?").run(nowLocal(), q, a.id);
    db.prepare('INSERT INTO audit_log (clinic_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?)').run(a.clinic_id, null, 'checkin', 'appointment', a.id);
    return q;
  }
  app.get('/api/public/appt/:token', wrap((req) => publicView(publicAppt(req.params.token))));
  app.post('/api/public/appt/:token/checkin', wrap((req) => {
    const a = publicAppt(req.params.token);
    return { queue_no: checkIn(a), ...publicView(publicAppt(req.params.token)) };
  }));
  // The QR at reception: the patient types the mobile number used for booking.
  const checkinTries = new Map();
  app.post('/api/public/checkin/:slug', wrap((req) => {
    const key = req.ip;
    const now = Date.now();
    const tries = (checkinTries.get(key) || []).filter((t) => now - t < 10 * 60e3);
    if (tries.length >= 10) throw new HttpError(429, 'محاولات كثيرة، راجع الاستقبال');
    tries.push(now); checkinTries.set(key, tries);
    const clinic = db.prepare('SELECT id, country FROM clinics WHERE slug=?').get(req.params.slug);
    if (!clinic) throw new HttpError(404, 'العيادة غير موجودة');
    const C = require('./country'); C.enterCountry(clinic.country);
    const phone = C.localPhone(req.body?.phone);
    if (!phone) throw new HttpError(400, C.phoneError(clinic.country));
    const list = db.prepare(`SELECT a.id, a.ptoken FROM appointments a JOIN patients p ON p.id=a.patient_id
      WHERE a.clinic_id=? AND p.phone=? AND substr(a.start_at,1,10)=? AND a.status IN ('booked','confirmed','arrived','in_visit') ORDER BY a.start_at`).all(clinic.id, phone, today());
    if (!list.length) throw new HttpError(404, 'لا يوجد موعد اليوم بهذا الرقم، راجع الاستقبال');
    const a = db.prepare('SELECT * FROM appointments WHERE id=?').get(list[0].id);
    const t = ptokenFor(a);
    const q = checkIn(a);
    return { queue_no: q, token: t, ...publicView(publicAppt(t)) };
  }));
  app.get('/api/public/clinic/:slug', wrap((req) => {
    const c = db.prepare('SELECT name, name_en FROM clinics WHERE slug=?').get(req.params.slug);
    if (!c) throw new HttpError(404, 'العيادة غير موجودة');
    return c;
  }));
  const INTAKE_FIELDS = ['complaint', 'allergies', 'chronic', 'medications', 'surgeries', 'pregnant', 'smoker', 'notes'];
  app.post('/api/public/appt/:token/intake', wrap((req) => {
    const a = publicAppt(req.params.token);
    if (['done', 'cancelled', 'no_show'].includes(a.status)) throw new HttpError(409, 'هذا الموعد غير متاح');
    const data = {};
    for (const k of INTAKE_FIELDS) if (req.body?.[k] !== undefined && req.body[k] !== '') data[k] = String(req.body[k]).slice(0, 600);
    if (!req.body?.confirm) throw new HttpError(400, 'أكد صحة البيانات');
    db.prepare('UPDATE appointments SET intake=?, intake_at=? WHERE id=?').run(JSON.stringify(data), nowLocal(), a.id);
    return { ok: true };
  }));
  // Staff copies the answers into the patient file after reading them.
  app.post('/api/appointments/:id/intake/apply', auth, role('admin', 'doctor', 'reception'), wrap((req) => {
    const cid = req.user.clinic_id;
    const a = own('appointments', req.params.id, cid, 'الموعد غير موجود');
    if (!a.intake) throw new HttpError(400, 'لا يوجد استبيان');
    const d = JSON.parse(a.intake);
    const p = ownPatient(a.patient_id, cid);
    const merge = (old, add) => (!add ? old : !old ? add : old.includes(add) ? old : `${old}، ${add}`);
    db.prepare('UPDATE patients SET allergies=?, chronic=? WHERE id=?').run(merge(p.allergies, d.allergies) || null, merge(p.chronic, d.chronic) || null, p.id);
    audit(req, 'intake-apply', 'patient', p.id);
    return { ok: true };
  }));

  /* ---------- 118 waiting room screen ---------- */
  app.get('/api/tv', auth, role('admin', 'reception'), wrap((req) => {
    const c = db.prepare('SELECT tv_token FROM clinics WHERE id=?').get(req.user.clinic_id);
    let t = c.tv_token;
    if (!t) { t = token(); db.prepare('UPDATE clinics SET tv_token=? WHERE id=?').run(t, req.user.clinic_id); }
    return { token: t };
  }));
  app.post('/api/tv/reset', auth, role('admin'), wrap((req) => {
    const t = token();
    db.prepare('UPDATE clinics SET tv_token=? WHERE id=?').run(t, req.user.clinic_id);
    audit(req, 'reset', 'tv', req.user.clinic_id);
    return { token: t };
  }));
  app.post('/api/appointments/:id/call', auth, role('admin', 'doctor', 'reception'), wrap((req) => {
    const cid = req.user.clinic_id;
    const a = own('appointments', req.params.id, cid, 'الموعد غير موجود');
    const f = { called_at: nowLocal() };
    if (!a.queue_no) f.queue_no = nextQueueNo(cid, a.start_at.slice(0, 10));
    if (a.status === 'booked' || a.status === 'confirmed') { f.status = 'arrived'; f.arrived_at = f.called_at; }
    updateRow('appointments', a.id, cid, f);
    audit(req, 'call', 'appointment', a.id);
    return { queue_no: a.queue_no || f.queue_no };
  }));
  // The TV shows numbers and rooms only, never patient names.
  app.get('/api/public/tv/:token', wrap((req) => {
    const c = db.prepare('SELECT id, name, name_en, country FROM clinics WHERE tv_token=?').get(String(req.params.token));
    if (!c) throw new HttpError(404, 'الرابط غير صحيح');
    require('./country').enterCountry(c.country);
    const d = today();
    const rows = db.prepare(`SELECT a.id, a.queue_no, a.called_at, a.status, u.name doctor_name, u.room doctor_room, r.name resource_name
      FROM appointments a JOIN users u ON u.id=a.doctor_id LEFT JOIN resources r ON r.id=a.resource_id
      WHERE a.clinic_id=? AND substr(a.start_at,1,10)=? AND a.queue_no IS NOT NULL AND a.status IN ('arrived','in_visit','done')`).all(c.id, d);
    const called = rows.filter((r) => r.called_at).sort((x, y) => y.called_at.localeCompare(x.called_at))
      .map((r) => ({ id: r.id, queue_no: r.queue_no, called_at: r.called_at, room: r.resource_name || r.doctor_room || '', doctor: r.doctor_name }));
    const waiting = rows.filter((r) => !r.called_at && r.status === 'arrived').sort((x, y) => x.queue_no - y.queue_no).map((r) => r.queue_no);
    return { clinic: c.name, clinic_en: c.name_en, country: c.country, now: nowLocal(), called: called.slice(0, 6), waiting };
  }));

  /* ---------- 110 session packages ---------- */
  app.get('/api/package-types', auth, wrap((req) => db.prepare(`SELECT t.*, s.name service_name FROM package_types t LEFT JOIN services s ON s.id=t.service_id
    WHERE t.clinic_id=? ORDER BY t.active DESC, t.name`).all(req.user.clinic_id)));
  app.post('/api/package-types', auth, role('admin'), wrap((req) => {
    const { name, service_id, sessions, valid_days, price } = req.body || {};
    if (!name || !(Number(sessions) >= 1) || !(Number(price) >= 0)) throw new HttpError(400, 'اكتب الاسم وعدد الجلسات والسعر');
    if (service_id) own('services', service_id, req.user.clinic_id);
    const id = db.prepare('INSERT INTO package_types (clinic_id,name,service_id,sessions,valid_days,price) VALUES (?,?,?,?,?,?)')
      .run(req.user.clinic_id, String(name).slice(0, 80), service_id || null, Math.round(sessions), Math.round(valid_days || 365), round2(price)).lastInsertRowid;
    return { id };
  }));
  app.put('/api/package-types/:id', auth, role('admin'), wrap((req) => {
    const f = pick(req.body, ['name', 'service_id', 'sessions', 'valid_days', 'price', 'active']);
    if (f.active !== undefined) f.active = f.active ? 1 : 0;
    updateRow('package_types', req.params.id, req.user.clinic_id, f);
    return { ok: true };
  }));
  const packagesOf = (cid, patientId) => {
    db.prepare("UPDATE patient_packages SET status='expired' WHERE clinic_id=? AND patient_id=? AND status='active' AND expires_on < ?").run(cid, patientId, today());
    return db.prepare(`SELECT k.*, s.name service_name, (SELECT COUNT(*) FROM package_uses u WHERE u.package_id=k.id) used, i.invoice_no
      FROM patient_packages k LEFT JOIN services s ON s.id=k.service_id LEFT JOIN invoices i ON i.id=k.invoice_id
      WHERE k.clinic_id=? AND k.patient_id=? ORDER BY (k.status='active') DESC, k.id DESC`).all(cid, patientId)
      .map((k) => ({ ...k, remaining: k.sessions - k.used, uses: db.prepare(`SELECT u.id, u.used_at, u.appointment_id, a.start_at FROM package_uses u
        LEFT JOIN appointments a ON a.id=u.appointment_id WHERE u.package_id=? ORDER BY u.used_at`).all(k.id) }));
  };
  app.get('/api/patients/:id/packages', auth, wrap((req) => { ownPatient(req.params.id, req.user.clinic_id); return packagesOf(req.user.clinic_id, req.params.id); }));
  app.post('/api/patients/:id/packages', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const p = ownPatient(req.params.id, cid);
    const t = own('package_types', req.body?.type_id, cid, 'الباقة غير موجودة');
    if (!t.active) throw new HttpError(400, 'هذه الباقة موقوفة');
    const out = db.transaction(() => {
      const inv = issueInvoice(cid, { patient_id: p.id, items: [{ service_id: t.service_id, description: t.name, qty: 1, unit_price: t.price }], paid: req.body.paid ?? 0, pay_method: req.body.pay_method });
      const expires = new Date(Date.parse(today()) + t.valid_days * 864e5).toISOString().slice(0, 10);
      const id = db.prepare('INSERT INTO patient_packages (clinic_id,patient_id,type_id,name,service_id,sessions,expires_on,invoice_id) VALUES (?,?,?,?,?,?,?,?)')
        .run(cid, p.id, t.id, t.name, t.service_id, t.sessions, expires, inv.id).lastInsertRowid;
      return { id, invoice_id: inv.id, invoice_no: inv.invoice_no };
    })();
    audit(req, 'create', 'package', out.id);
    return out;
  }));
  app.post('/api/packages/:id/use', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const k = own('patient_packages', req.params.id, cid, 'الباقة غير موجودة');
    const used = db.prepare('SELECT COUNT(*) n FROM package_uses WHERE package_id=?').get(k.id).n;
    if (k.status !== 'active' || k.expires_on < today()) throw new HttpError(409, 'الباقة منتهية');
    if (used >= k.sessions) throw new HttpError(409, 'لا توجد جلسات متبقية في الباقة');
    let apptId = req.body?.appointment_id || null;
    if (apptId) {
      const a = own('appointments', apptId, cid, 'الموعد غير موجود');
      if (a.patient_id !== k.patient_id) throw new HttpError(400, 'الموعد لمريض آخر');
      if (a.package_use_id) throw new HttpError(409, 'تم خصم جلسة لهذا الموعد بالفعل');
    }
    const id = db.transaction(() => {
      const u = db.prepare('INSERT INTO package_uses (package_id,appointment_id,user_id) VALUES (?,?,?)').run(k.id, apptId, req.user.id).lastInsertRowid;
      if (apptId) db.prepare('UPDATE appointments SET package_use_id=? WHERE id=?').run(u, apptId);
      if (used + 1 >= k.sessions) db.prepare("UPDATE patient_packages SET status='finished' WHERE id=?").run(k.id);
      return u;
    })();
    audit(req, 'use', 'package', k.id);
    return { id, remaining: k.sessions - used - 1 };
  }));
  app.delete('/api/package-uses/:id', auth, role('admin', 'reception'), wrap((req) => {
    const u = db.prepare('SELECT u.*, k.clinic_id FROM package_uses u JOIN patient_packages k ON k.id=u.package_id WHERE u.id=?').get(req.params.id);
    if (!u || u.clinic_id !== req.user.clinic_id) throw new HttpError(404, 'غير موجود');
    db.transaction(() => {
      db.prepare('UPDATE appointments SET package_use_id=NULL WHERE package_use_id=?').run(u.id);
      db.prepare('DELETE FROM package_uses WHERE id=?').run(u.id);
      db.prepare("UPDATE patient_packages SET status='active' WHERE id=? AND status='finished'").run(u.package_id);
    })();
    audit(req, 'undo-use', 'package', u.package_id);
    return { ok: true };
  }));
  // Active packages that fit an appointment (same patient, same service or any service).
  app.get('/api/appointments/:id/packages', auth, wrap((req) => {
    const a = own('appointments', req.params.id, req.user.clinic_id, 'الموعد غير موجود');
    return packagesOf(req.user.clinic_id, a.patient_id).filter((k) => k.status === 'active' && k.remaining > 0 && (!k.service_id || !a.service_id || k.service_id === a.service_id));
  }));

  /* ---------- 111 treatment plans with a quote ---------- */
  const planTotals = (items, discount) => {
    const subtotal = round2(items.reduce((s, it) => s + it.qty * it.price, 0));
    return { subtotal, discount: Math.min(round2(discount || 0), subtotal), total: round2(subtotal - Math.min(round2(discount || 0), subtotal)) };
  };
  const planFull = (plan) => {
    const items = db.prepare('SELECT * FROM plan_items WHERE plan_id=? ORDER BY phase, id').all(plan.id);
    const p = db.prepare('SELECT name, file_no, phone FROM patients WHERE id=?').get(plan.patient_id);
    const d = plan.doctor_id ? db.prepare('SELECT name FROM users WHERE id=?').get(plan.doctor_id) : null;
    return { ...plan, items, patient_name: p.name, file_no: p.file_no, phone: p.phone, doctor_name: d && d.name, ...planTotals(items, plan.discount) };
  };
  function saveItems(planId, items) {
    if (!Array.isArray(items)) return;
    db.prepare('DELETE FROM plan_items WHERE plan_id=?').run(planId);
    const ins = db.prepare('INSERT INTO plan_items (plan_id,phase,description,service_id,tooth,qty,price,done) VALUES (?,?,?,?,?,?,?,?)');
    for (const it of items.slice(0, 80)) {
      if (!it.description) continue;
      if (it.tooth && !FDI.has(String(it.tooth))) throw new HttpError(400, 'رقم السن غير صحيح');
      ins.run(planId, Math.max(1, Math.min(9, Number(it.phase) || 1)), String(it.description).slice(0, 120), it.service_id || null, it.tooth ? String(it.tooth) : null,
        Math.max(1, Number(it.qty) || 1), round2(Math.max(0, Number(it.price) || 0)), it.done ? 1 : 0);
    }
  }
  app.get('/api/patients/:id/plans', auth, wrap((req) => {
    ownPatient(req.params.id, req.user.clinic_id);
    return db.prepare('SELECT * FROM plans WHERE patient_id=? AND clinic_id=? ORDER BY id DESC').all(req.params.id, req.user.clinic_id).map(planFull).map(({ signature, ...p }) => ({ ...p, signed: !!signature }));
  }));
  app.get('/api/plans/:id', auth, wrap((req) => planFull(own('plans', req.params.id, req.user.clinic_id, 'الخطة غير موجودة'))));
  app.post('/api/plans', auth, role('admin', 'doctor', 'reception'), wrap((req) => {
    const cid = req.user.clinic_id;
    const { patient_id, title, notes, discount, items, doctor_id } = req.body || {};
    ownPatient(patient_id, cid);
    const id = db.transaction(() => {
      const pid = db.prepare('INSERT INTO plans (clinic_id,patient_id,doctor_id,title,notes,discount) VALUES (?,?,?,?,?,?)')
        .run(cid, patient_id, doctor_id || (req.user.role === 'doctor' ? req.user.id : null), String(title || 'خطة علاج').slice(0, 100), notes || null, round2(discount || 0)).lastInsertRowid;
      saveItems(pid, items || []);
      return pid;
    })();
    audit(req, 'create', 'plan', id);
    return { id };
  }));
  app.put('/api/plans/:id', auth, role('admin', 'doctor', 'reception'), wrap((req) => {
    const cid = req.user.clinic_id;
    const plan = own('plans', req.params.id, cid, 'الخطة غير موجودة');
    const f = pick(req.body, ['title', 'notes', 'discount', 'doctor_id']);
    const priced = f.discount !== undefined || Array.isArray(req.body.items);
    // Changing prices after the patient signed means a new signature.
    if (priced && plan.signature) Object.assign(f, { signature: null, signed_name: null, signed_at: null, status: 'draft' });
    db.transaction(() => { if (Object.keys(f).length) updateRow('plans', plan.id, cid, f); if (req.body.items) saveItems(plan.id, req.body.items); })();
    audit(req, 'update', 'plan', plan.id);
    return { ok: true, resigned: priced && !!plan.signature };
  }));
  app.patch('/api/plan-items/:id', auth, role('admin', 'doctor', 'reception'), wrap((req) => {
    const it = db.prepare('SELECT i.*, p.clinic_id FROM plan_items i JOIN plans p ON p.id=i.plan_id WHERE i.id=?').get(req.params.id);
    if (!it || it.clinic_id !== req.user.clinic_id) throw new HttpError(404, 'غير موجود');
    db.prepare('UPDATE plan_items SET done=? WHERE id=?').run(req.body?.done ? 1 : 0, it.id);
    return { ok: true };
  }));
  app.post('/api/plans/:id/send', auth, wrap((req) => {
    const plan = own('plans', req.params.id, req.user.clinic_id, 'الخطة غير موجودة');
    const t = plan.token || token();
    db.prepare("UPDATE plans SET token=?, status=CASE WHEN status='draft' THEN 'sent' ELSE status END WHERE id=?").run(t, plan.id);
    return { token: t };
  }));
  function signPlan(plan, body) {
    if (plan.status === 'accepted' || plan.status === 'done') throw new HttpError(409, 'الخطة موقّعة بالفعل');
    const decision = body?.decision === 'decline' ? 'declined' : 'accepted';
    if (decision === 'accepted') {
      if (!body?.name || String(body.name).trim().length < 3) throw new HttpError(400, 'اكتب الاسم كاملاً');
      db.prepare("UPDATE plans SET status='accepted', signature=?, signed_name=?, signed_at=? WHERE id=?")
        .run(cleanSignature(body.signature, HttpError), String(body.name).trim().slice(0, 80), nowLocal(), plan.id);
    } else db.prepare("UPDATE plans SET status='declined' WHERE id=?").run(plan.id);
    return { status: decision };
  }
  app.post('/api/plans/:id/sign', auth, wrap((req) => {
    const plan = own('plans', req.params.id, req.user.clinic_id, 'الخطة غير موجودة');
    const out = signPlan(plan, req.body);
    audit(req, 'sign', 'plan', plan.id);
    return out;
  }));
  const publicPlan = (t) => {
    const plan = t && db.prepare('SELECT * FROM plans WHERE token=?').get(String(t));
    if (!plan) throw new HttpError(404, 'الرابط غير صحيح');
    return plan;
  };
  app.get('/api/public/plan/:token', wrap((req) => {
    const p = planFull(publicPlan(req.params.token));
    const c = db.prepare('SELECT name, name_en, phone, vat_rate FROM clinics WHERE id=?').get(p.clinic_id);
    return { clinic: c, title: p.title, notes: p.notes, patient: firstName(p.patient_name), doctor: p.doctor_name, status: p.status, signed_name: p.signed_name, signed_at: p.signed_at,
      items: p.items.map(({ phase, description, tooth, qty, price }) => ({ phase, description, tooth, qty, price })), subtotal: p.subtotal, discount: p.discount, total: p.total };
  }));
  app.post('/api/public/plan/:token/sign', wrap((req) => {
    const plan = publicPlan(req.params.token);
    const out = signPlan(plan, req.body);
    db.prepare('INSERT INTO audit_log (clinic_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?)').run(plan.clinic_id, null, 'patient-sign', 'plan', plan.id);
    return out;
  }));
  // Invoice one phase (or the chosen items) of an accepted plan.
  app.post('/api/plans/:id/invoice', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const plan = planFull(own('plans', req.params.id, cid, 'الخطة غير موجودة'));
    if (plan.status !== 'accepted' && plan.status !== 'done') throw new HttpError(409, 'الخطة لم يوافق عليها المريض بعد');
    const ids = new Set((req.body?.item_ids || []).map(Number));
    const chosen = plan.items.filter((it) => ids.has(it.id));
    if (!chosen.length) throw new HttpError(400, 'اختر بنود الفاتورة');
    const share = plan.subtotal ? plan.discount * chosen.reduce((s, it) => s + it.qty * it.price, 0) / plan.subtotal : 0;
    const inv = issueInvoice(cid, { patient_id: plan.patient_id, items: chosen.map((it) => ({ service_id: it.service_id, description: it.description + (it.tooth ? ` (سن ${it.tooth})` : ''), qty: it.qty, unit_price: it.price })),
      discount: round2(share), paid: req.body.paid ?? 0, pay_method: req.body.pay_method });
    audit(req, 'create', 'invoice', inv.id);
    return inv;
  }));

  /* ---------- 112 signed consents ---------- */
  app.get('/api/consent-templates', auth, wrap((req) => db.prepare('SELECT * FROM consent_templates WHERE clinic_id=? ORDER BY title').all(req.user.clinic_id)));
  app.post('/api/consent-templates', auth, role('admin', 'doctor'), wrap((req) => {
    const { title, body } = req.body || {};
    if (!title || !body) throw new HttpError(400, 'اكتب العنوان والنص');
    return { id: db.prepare('INSERT INTO consent_templates (clinic_id,title,body) VALUES (?,?,?)').run(req.user.clinic_id, String(title).slice(0, 100), String(body).slice(0, 6000)).lastInsertRowid };
  }));
  app.put('/api/consent-templates/:id', auth, role('admin', 'doctor'), wrap((req) => {
    updateRow('consent_templates', req.params.id, req.user.clinic_id, pick(req.body, ['title', 'body']));
    return { ok: true };
  }));
  app.get('/api/patients/:id/consents', auth, wrap((req) => {
    ownPatient(req.params.id, req.user.clinic_id);
    return db.prepare(`SELECT c.id, c.title, c.signed_name, c.signed_at, u.name witness FROM consents c LEFT JOIN users u ON u.id=c.witness_id
      WHERE c.patient_id=? AND c.clinic_id=? ORDER BY c.id DESC`).all(req.params.id, req.user.clinic_id);
  }));
  app.get('/api/consents/:id', auth, wrap((req) => {
    const c = own('consents', req.params.id, req.user.clinic_id);
    const p = db.prepare('SELECT name, file_no, national_id FROM patients WHERE id=?').get(c.patient_id);
    const w = c.witness_id ? db.prepare('SELECT name FROM users WHERE id=?').get(c.witness_id) : null;
    audit(req, 'view', 'consent', c.id);
    return { ...c, patient_name: p.name, file_no: p.file_no, national_id: p.national_id, witness: w && w.name };
  }));
  app.post('/api/patients/:id/consents', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const p = ownPatient(req.params.id, cid);
    const { template_id, signed_name, signature, photo } = req.body || {};
    const t = own('consent_templates', template_id, cid, 'النموذج غير موجود');
    if (!signed_name || String(signed_name).trim().length < 3) throw new HttpError(400, 'اكتب اسم الموقّع كاملاً');
    // The text is copied at signing time, so later edits to the template do not change what was signed.
    const body = t.body.replaceAll('{name}', p.name).replaceAll('{date}', today());
    const id = db.transaction(() => {
      const r = db.prepare('INSERT INTO consents (clinic_id,patient_id,template_id,title,body,signed_name,signature,witness_id) VALUES (?,?,?,?,?,?,?,?)')
        .run(cid, p.id, t.id, t.title, body, String(signed_name).trim().slice(0, 80), cleanSignature(signature, HttpError), req.user.id).lastInsertRowid;
      if (photo) db.prepare('UPDATE patients SET photo_consent=1 WHERE id=?').run(p.id);
      return r;
    })();
    audit(req, 'sign', 'consent', id);
    return { id };
  }));

  /* ---------- 107 dental chart ---------- */
  app.get('/api/patients/:id/teeth', auth, wrap((req) => {
    ownPatient(req.params.id, req.user.clinic_id);
    return db.prepare('SELECT t.tooth, t.condition, t.notes, t.updated_at, u.name updated_by FROM teeth t LEFT JOIN users u ON u.id=t.updated_by WHERE t.patient_id=? AND t.clinic_id=?')
      .all(req.params.id, req.user.clinic_id);
  }));
  app.put('/api/patients/:id/teeth/:tooth', auth, role('admin', 'doctor'), wrap((req) => {
    const cid = req.user.clinic_id;
    ownPatient(req.params.id, cid);
    const tooth = String(req.params.tooth);
    if (!FDI.has(tooth)) throw new HttpError(400, 'رقم السن غير صحيح');
    const cond = req.body?.condition;
    if (!TOOTH_STATES.includes(cond)) throw new HttpError(400, 'حالة السن غير صحيحة');
    db.prepare(`INSERT INTO teeth (clinic_id,patient_id,tooth,condition,notes,updated_by,updated_at) VALUES (?,?,?,?,?,?,datetime('now'))
      ON CONFLICT(patient_id,tooth) DO UPDATE SET condition=excluded.condition, notes=excluded.notes, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
      .run(cid, req.params.id, tooth, cond, req.body.notes ? String(req.body.notes).slice(0, 300) : null, req.user.id);
    audit(req, 'update', 'teeth', Number(req.params.id));
    return { ok: true };
  }));

  /* ---------- 109 face and body map ---------- */
  app.get('/api/patients/:id/maps', auth, wrap((req) => {
    ownPatient(req.params.id, req.user.clinic_id);
    return db.prepare('SELECT m.*, u.name user_name FROM body_maps m LEFT JOIN users u ON u.id=m.user_id WHERE m.patient_id=? AND m.clinic_id=? ORDER BY m.id DESC')
      .all(req.params.id, req.user.clinic_id).map((m) => ({ ...m, points: JSON.parse(m.points) }));
  }));
  app.post('/api/patients/:id/maps', auth, role('admin', 'doctor'), wrap((req) => {
    const cid = req.user.clinic_id;
    ownPatient(req.params.id, cid);
    const { map, points, notes, visit_id } = req.body || {};
    if (!['face', 'body'].includes(map)) throw new HttpError(400, 'نوع الخريطة غير صحيح');
    if (!Array.isArray(points) || !points.length || points.length > 80) throw new HttpError(400, 'أضف نقطة واحدة على الأقل');
    const clean = points.map((pt) => ({
      x: Math.max(0, Math.min(100, Number(pt.x) || 0)), y: Math.max(0, Math.min(100, Number(pt.y) || 0)),
      product: String(pt.product || '').slice(0, 60), qty: Number(pt.qty) || 0, unit: String(pt.unit || '').slice(0, 12), note: String(pt.note || '').slice(0, 120),
    }));
    if (visit_id) own('visits', visit_id, cid);
    const id = db.prepare('INSERT INTO body_maps (clinic_id,patient_id,visit_id,map,points,notes,user_id) VALUES (?,?,?,?,?,?,?)')
      .run(cid, req.params.id, visit_id || null, map, JSON.stringify(clean), notes ? String(notes).slice(0, 500) : null, req.user.id).lastInsertRowid;
    audit(req, 'create', 'body_map', id);
    return { id };
  }));
  app.delete('/api/maps/:id', auth, role('admin', 'doctor'), wrap((req) => {
    const r = db.prepare('DELETE FROM body_maps WHERE id=? AND clinic_id=?').run(req.params.id, req.user.clinic_id);
    if (!r.changes) throw new HttpError(404, 'غير موجود');
    audit(req, 'delete', 'body_map', Number(req.params.id));
    return { ok: true };
  }));

  /* ---------- 108 before/after photos ---------- */
  app.get('/api/patients/:id/photos', auth, wrap((req) => {
    const p = ownPatient(req.params.id, req.user.clinic_id);
    const photos = db.prepare("SELECT id, name, area, stage, taken_on, created_at FROM attachments WHERE patient_id=? AND clinic_id=? AND kind='photo' ORDER BY COALESCE(taken_on, substr(created_at,1,10)), id")
      .all(p.id, req.user.clinic_id);
    return { consent: !!p.photo_consent, photos };
  }));

  return { waitlistMatches };
};
