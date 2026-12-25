// Customisation: the clinic's look, its own patient fields and visit forms, custom roles,
// editable WhatsApp texts, patient tags, each doctor's working hours and leave, the booking page look.
const db = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS custom_fields (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  label TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('text','number','select','date','yesno')),
  options TEXT, required INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS visit_templates (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL, specialty TEXT, fields TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS custom_roles (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL, base TEXT NOT NULL CHECK (base IN ('admin','doctor','reception','accountant')),
  perms TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS message_templates (
  clinic_id INTEGER NOT NULL REFERENCES clinics(id), key TEXT NOT NULL, body TEXT NOT NULL,
  PRIMARY KEY (clinic_id, key)
);
CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id), name TEXT NOT NULL, color TEXT NOT NULL DEFAULT 'blue'
);
CREATE TABLE IF NOT EXISTS doctor_hours (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id), user_id INTEGER NOT NULL REFERENCES users(id),
  dow INTEGER NOT NULL CHECK (dow BETWEEN 0 AND 6), start TEXT NOT NULL, end TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS doctor_leaves (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id), user_id INTEGER NOT NULL REFERENCES users(id),
  from_date TEXT NOT NULL, to_date TEXT NOT NULL, reason TEXT
);
`);
function addColumn(table, col, type) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
}
addColumn('clinics', 'prefs', "TEXT NOT NULL DEFAULT '{}'");
addColumn('users', 'prefs', "TEXT NOT NULL DEFAULT '{}'");
addColumn('users', 'custom_role_id', 'INTEGER');
addColumn('users', 'bio', 'TEXT');
addColumn('patients', 'custom', "TEXT NOT NULL DEFAULT '{}'");
addColumn('patients', 'tags', "TEXT NOT NULL DEFAULT '[]'");
addColumn('visits', 'form', 'TEXT');

const json = (s, d) => { try { return JSON.parse(s || ''); } catch { return d; } };
const isTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '');
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const COLORS = ['blue', 'green', 'red', 'amber', 'violet', 'slate', 'teal', 'pink'];
const THEMES = ['teal', 'ocean', 'royal', 'rose', 'amber', 'forest', 'custom'];

// What a custom role may be denied. Everything is allowed unless switched off.
const PERMS = {
  view_finance: 'يشوف المالية والمصروفات',
  view_reports: 'يشوف التقارير والأرباح',
  give_discount: 'يعمل خصم على الفاتورة',
  void_invoice: 'يلغي فاتورة أو يعمل إشعار دائن',
  edit_prices: 'يعدّل الأسعار والخدمات',
  manage_stock: 'يعدّل المخزون',
  export_data: 'ينزّل بيانات المرضى (Excel ونسخة احتياطية)',
  delete_records: 'يحذف مرفقات وقراءات وسجلات',
};

const MESSAGE_DEFAULTS = {
  reminder: { name: 'تذكير بالموعد', body: 'مرحباً {name}، نذكّرك بموعدك في {clinic} يوم {date} الساعة {time} مع {doctor}. للتأكيد ردّ بكلمة "تم".' },
  confirm: { name: 'تأكيد الحجز', body: 'أهلاً {name}، تم حجز موعدك يوم {date} الساعة {time} مع {doctor}. موقعنا: {address}' },
  thanks: { name: 'شكر بعد الزيارة', body: 'شكراً لزيارتك {clinic} يا {name}. نتمنى لك الصحة دائماً، ولو عندك أي سؤال كلمنا على هذا الرقم.' },
  followup: { name: 'تذكير بالمراجعة', body: 'مرحباً {name}، موعد مراجعتك مع {doctor} قرّب. تحب نحجزلك؟' },
  noshow: { name: 'فاتك الموعد', body: 'مرحباً {name}، افتقدناك في موعد اليوم. تحب نحجزلك موعد تاني يناسبك؟' },
  birthday: { name: 'عيد ميلاد', body: 'كل عام وأنت بخير يا {name} 🎉 فريق {clinic} يتمنى لك سنة كلها صحة.' },
  recall: { name: 'رجوع بعد غياب', body: 'مرحباً {name}، مرّت فترة من آخر زيارة. صحتك تهمنا، تحب نحجزلك فحص متابعة؟' },
  payment: { name: 'تذكير بمبلغ مستحق', body: 'مرحباً {name}، عليك مبلغ {amount} {currency} في {clinic}. تقدر تدفع في زيارتك الجاية أو تكلمنا.' },
};

// Ready visit forms per specialty; a clinic can copy one and change it.
const f = (key, label, type = 'text', options) => ({ key, label, type, ...(options ? { options } : {}) });
const BUILTIN_FORMS = [
  { id: 'b-dental', name: 'كشف أسنان', specialty: 'أسنان', fields: [f('pain', 'مكان الألم'), f('gums', 'حالة اللثة', 'select', ['سليمة', 'التهاب بسيط', 'التهاب شديد', 'نزيف']), f('hygiene', 'نظافة الفم', 'select', ['ممتازة', 'جيدة', 'ضعيفة']), f('xray', 'أشعة', 'select', ['لا يوجد', 'بانوراما', 'أشعة صغيرة']), f('plan', 'خطة العلاج للأسنان')] },
  { id: 'b-derma', name: 'كشف جلدية وتجميل', specialty: 'جلدية', fields: [f('skin', 'نوع البشرة', 'select', ['جافة', 'دهنية', 'مختلطة', 'حساسة', 'عادية']), f('fitz', 'درجة البشرة (فيتزباتريك)', 'select', ['I', 'II', 'III', 'IV', 'V', 'VI']), f('area', 'المنطقة'), f('lesion', 'وصف الآفة'), f('session', 'رقم الجلسة', 'number'), f('photo', 'تم التصوير', 'yesno')] },
  { id: 'b-peds', name: 'كشف أطفال', specialty: 'أطفال', fields: [f('feeding', 'الرضاعة والتغذية', 'select', ['رضاعة طبيعية', 'صناعي', 'مختلط', 'أكل عادي']), f('vacc', 'التطعيمات', 'select', ['مكتملة', 'متأخرة', 'غير معروفة']), f('milestones', 'التطور الحركي واللغوي', 'select', ['طبيعي', 'متأخر قليلاً', 'يحتاج تقييم']), f('temp', 'الحرارة', 'number'), f('notes', 'ملاحظات للأهل')] },
  { id: 'b-obgyn', name: 'كشف نساء وولادة', specialty: 'نساء وولادة', fields: [f('lmp', 'آخر دورة', 'date'), f('cycle', 'انتظام الدورة', 'select', ['منتظمة', 'غير منتظمة']), f('contra', 'وسيلة منع الحمل'), f('us', 'نتيجة السونار'), f('pap', 'مسحة عنق الرحم', 'select', ['لا يوجد', 'طبيعية', 'غير طبيعية'])] },
  { id: 'b-eye', name: 'كشف عيون', specialty: 'عيون', fields: [f('va_r', 'حدة الإبصار يمين'), f('va_l', 'حدة الإبصار يسار'), f('iop_r', 'ضغط العين يمين', 'number'), f('iop_l', 'ضغط العين يسار', 'number'), f('fundus', 'قاع العين'), f('glasses', 'مقاس النظارة')] },
  { id: 'b-physio', name: 'جلسة علاج طبيعي', specialty: 'علاج طبيعي', fields: [f('area', 'المنطقة المصابة'), f('pain', 'شدة الألم من 10', 'number'), f('rom', 'مدى الحركة', 'select', ['كامل', 'محدود قليلاً', 'محدود جداً']), f('session', 'رقم الجلسة', 'number'), f('exercises', 'تمارين البيت')] },
];

function hoursFor(clinic, doctorId, date) {
  if (!doctorId) return null;
  if (db.prepare('SELECT 1 FROM doctor_leaves WHERE clinic_id=? AND user_id=? AND ? BETWEEN from_date AND to_date').get(clinic.id, doctorId, date)) return [];
  const dow = new Date(date + 'T12:00:00Z').getUTCDay();
  const rows = db.prepare('SELECT start, end FROM doctor_hours WHERE clinic_id=? AND user_id=?').all(clinic.id, doctorId);
  if (!rows.length) return null; // no own schedule: the clinic's hours apply
  return db.prepare('SELECT start, end FROM doctor_hours WHERE clinic_id=? AND user_id=? AND dow=? ORDER BY start').all(clinic.id, doctorId, dow).map((r) => [r.start, r.end]);
}

module.exports = function mount(app, { auth, role, wrap, HttpError, audit }) {
  const own = (table, id, cid) => {
    const r = db.prepare(`SELECT * FROM ${table} WHERE id=? AND clinic_id=?`).get(id, cid);
    if (!r) throw new HttpError(404, 'غير موجود');
    return r;
  };
  const patientOf = (cid, id) => own('patients', id, cid);

  // Custom role limits apply before any route runs. The session is looked up once more here.
  const DENY = [
    ['view_finance', /^\/api\/(expenses|closing|payroll|attendance$|owner\/months|service-profit|resources\/\d+\/cost|services\/\d+\/costs|marketing)/, 'all'],
    ['view_reports', /^\/api\/(reports|owner\/brief|custom-reports|goals)/, 'all'],
    ['void_invoice', /^\/api\/(invoices\/\d+\/(void|replace)|documents\/\d+\/cancel)/, 'all'],
    ['edit_prices', /^\/api\/(services|package-types|membership-plans)/, 'write'],
    ['manage_stock', /^\/api\/(stock|batches|orders)/, 'write'],
    ['export_data', /^\/api\/(export|import|backup)/, 'all'],
  ];
  app.use('/api', (req, res, next) => {
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ')) return next();
    const row = db.prepare(`SELECT r.perms FROM sessions s JOIN users u ON u.id=s.user_id JOIN custom_roles r ON r.id=u.custom_role_id AND r.clinic_id=u.clinic_id WHERE s.token=?`).get(h.slice(7));
    if (!row) return next();
    const perms = json(row.perms, {});
    const path = '/api' + req.path;
    const write = req.method !== 'GET';
    for (const [p, re, mode] of DENY) {
      if (perms[p] === false && re.test(path) && (mode === 'all' || write)) return res.status(403).json({ error: 'دورك في العيادة ما يسمحش بده' });
    }
    if (perms.delete_records === false && req.method === 'DELETE') return res.status(403).json({ error: 'دورك في العيادة ما يسمحش بالحذف' });
    if (req.method === 'POST' && path === '/api/invoices' && req.body) {
      const d = Number(req.body.discount) || 0;
      if (d > 0 && perms.give_discount === false) return res.status(403).json({ error: 'دورك ما يسمحش بعمل خصم' });
      const max = Number(perms.max_discount_pct);
      if (d > 0 && max > 0 && Array.isArray(req.body.items)) {
        const sub = req.body.items.reduce((s, i) => s + (Number(i.unit_price) || 0) * (Number(i.qty) || 1), 0);
        if (sub && (d / sub) * 100 > max + 0.01) return res.status(403).json({ error: `أقصى خصم مسموح لدورك ${max}%` });
      }
    }
    next();
  });

  // ----- look and layout -----
  app.get('/api/custom/prefs', auth, wrap((req) => {
    const c = db.prepare('SELECT prefs FROM clinics WHERE id=?').get(req.user.clinic_id);
    const u = db.prepare('SELECT prefs, custom_role_id FROM users WHERE id=?').get(req.user.id);
    const r = u.custom_role_id && db.prepare('SELECT name, perms FROM custom_roles WHERE id=? AND clinic_id=?').get(u.custom_role_id, req.user.clinic_id);
    return { clinic: json(c.prefs, {}), me: json(u.prefs, {}), role: r ? { name: r.name, perms: json(r.perms, {}) } : null };
  }));
  const cleanColor = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : null);
  app.put('/api/custom/prefs', auth, role('admin'), wrap((req) => {
    const cur = json(db.prepare('SELECT prefs FROM clinics WHERE id=?').get(req.user.clinic_id).prefs, {});
    const b = req.body || {};
    if (b.theme !== undefined) { if (!THEMES.includes(b.theme)) throw new HttpError(400, 'ثيم غير معروف'); cur.theme = b.theme; }
    if (b.brand !== undefined) cur.brand = cleanColor(b.brand);
    if (b.radius !== undefined) cur.radius = ['soft', 'round', 'sharp'].includes(b.radius) ? b.radius : 'round';
    if (b.density !== undefined) cur.density = b.density === 'compact' ? 'compact' : 'comfy';
    if (b.font !== undefined) cur.font = ['default', 'large'].includes(b.font) ? b.font : 'default';
    if (b.sidebar !== undefined) cur.sidebar = { order: (b.sidebar.order || []).map(String).slice(0, 40), hidden: (b.sidebar.hidden || []).map(String).slice(0, 40) };
    if (b.booking !== undefined) {
      const k = b.booking || {};
      cur.booking = {
        tagline: String(k.tagline || '').slice(0, 120), about: String(k.about || '').slice(0, 1200), color: cleanColor(k.color),
        cover: ['clinic', 'consult', 'doctor-f'].includes(k.cover) ? k.cover : 'clinic', showPrices: k.showPrices !== false,
        faq: (Array.isArray(k.faq) ? k.faq : []).slice(0, 10).map((x) => ({ q: String(x.q || '').slice(0, 160), a: String(x.a || '').slice(0, 600) })).filter((x) => x.q && x.a),
        instagram: String(k.instagram || '').replace(/[^\w.]/g, '').slice(0, 40), maps: /^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|www\.google\.com\/maps)\//.test(k.maps || '') ? k.maps.slice(0, 300) : '',
      };
    }
    if (b.brandName !== undefined) cur.brandName = b.brandName === 'clinic' ? 'clinic' : 'product';
    if (b.print !== undefined) {
      const k = b.print || {};
      cur.print = { paper: String(k.paper) === '58' ? '58' : '80', qr: k.qr !== false, footer: String(k.footer || '').slice(0, 140), label: ['50x25', '40x30', '60x40'].includes(k.label) ? k.label : '50x25', labelPhone: k.labelPhone !== false, labelDob: k.labelDob !== false };
    }
    db.prepare('UPDATE clinics SET prefs=? WHERE id=?').run(JSON.stringify(cur), req.user.clinic_id);
    audit(req, 'update', 'clinic_prefs', req.user.clinic_id);
    return cur;
  }));
  app.put('/api/me/prefs', auth, wrap((req) => {
    const cur = json(db.prepare('SELECT prefs FROM users WHERE id=?').get(req.user.id).prefs, {});
    const b = req.body || {};
    if (b.dashboard !== undefined) cur.dashboard = { hidden: (b.dashboard.hidden || []).map(String).slice(0, 30), order: (b.dashboard.order || []).map(String).slice(0, 30) };
    if (b.favorites !== undefined) cur.favorites = (b.favorites || []).map(String).slice(0, 8);
    db.prepare('UPDATE users SET prefs=? WHERE id=?').run(JSON.stringify(cur), req.user.id);
    return cur;
  }));

  // ----- extra patient fields -----
  app.get('/api/custom/fields', auth, wrap((req) => db.prepare('SELECT * FROM custom_fields WHERE clinic_id=? ORDER BY active DESC, sort, id').all(req.user.clinic_id).map((x) => ({ ...x, options: json(x.options, []) }))));
  const cleanField = (b) => {
    const label = String(b.label || '').trim().slice(0, 60);
    if (!label) throw new HttpError(400, 'اكتب اسم الخانة');
    if (!['text', 'number', 'select', 'date', 'yesno'].includes(b.type)) throw new HttpError(400, 'نوع الخانة غير معروف');
    const options = b.type === 'select' ? (Array.isArray(b.options) ? b.options : String(b.options || '').split(/[,،\n]/)).map((s) => String(s).trim()).filter(Boolean).slice(0, 20) : [];
    if (b.type === 'select' && options.length < 2) throw new HttpError(400, 'اكتب اختيارين على الأقل');
    return { label, type: b.type, options: JSON.stringify(options), required: b.required ? 1 : 0, sort: Number(b.sort) || 0, active: b.active === 0 || b.active === false ? 0 : 1 };
  };
  app.post('/api/custom/fields', auth, role('admin'), wrap((req) => {
    const x = cleanField(req.body || {});
    if (db.prepare('SELECT COUNT(*) n FROM custom_fields WHERE clinic_id=?').get(req.user.clinic_id).n >= 30) throw new HttpError(400, 'أقصى عدد 30 خانة');
    const info = db.prepare('INSERT INTO custom_fields (clinic_id,label,type,options,required,sort,active) VALUES (?,?,?,?,?,?,?)').run(req.user.clinic_id, x.label, x.type, x.options, x.required, x.sort, x.active);
    return { id: info.lastInsertRowid };
  }));
  app.put('/api/custom/fields/:id', auth, role('admin'), wrap((req) => {
    own('custom_fields', req.params.id, req.user.clinic_id);
    const x = cleanField(req.body || {});
    db.prepare('UPDATE custom_fields SET label=?,type=?,options=?,required=?,sort=?,active=? WHERE id=?').run(x.label, x.type, x.options, x.required, x.sort, x.active, req.params.id);
    return { ok: true };
  }));
  app.put('/api/patients/:id/custom', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const p = patientOf(cid, req.params.id);
    const defs = db.prepare('SELECT * FROM custom_fields WHERE clinic_id=? AND active=1').all(cid);
    const cur = json(p.custom, {});
    const vals = (req.body && req.body.values) || {};
    for (const d of defs) {
      if (!(String(d.id) in vals)) continue;
      let v = vals[d.id];
      if (v === '' || v === null) { delete cur[d.id]; continue; }
      if (d.type === 'number') { v = Number(v); if (!Number.isFinite(v)) throw new HttpError(400, `${d.label}: اكتب رقم`); }
      else if (d.type === 'date') { if (!isDate(v)) throw new HttpError(400, `${d.label}: تاريخ غير صحيح`); }
      else if (d.type === 'yesno') v = v === true || v === 1 || v === '1' || v === 'yes';
      else if (d.type === 'select') { if (!json(d.options, []).includes(v)) throw new HttpError(400, `${d.label}: اختيار غير موجود`); }
      else v = String(v).slice(0, 500);
      cur[d.id] = v;
    }
    for (const d of defs) if (d.required && (cur[d.id] === undefined || cur[d.id] === '')) throw new HttpError(400, `${d.label} مطلوبة`);
    db.prepare('UPDATE patients SET custom=? WHERE id=?').run(JSON.stringify(cur), p.id);
    return { custom: cur };
  }));

  // ----- visit forms -----
  app.get('/api/custom/visit-forms', auth, wrap((req) => ({
    builtin: BUILTIN_FORMS,
    mine: db.prepare('SELECT * FROM visit_templates WHERE clinic_id=? ORDER BY active DESC, id').all(req.user.clinic_id).map((t) => ({ ...t, fields: json(t.fields, []) })),
  })));
  const cleanForm = (b) => {
    const name = String(b.name || '').trim().slice(0, 60);
    if (!name) throw new HttpError(400, 'اكتب اسم النموذج');
    const fields = (Array.isArray(b.fields) ? b.fields : []).slice(0, 30).map((x, i) => {
      const type = ['text', 'number', 'select', 'date', 'yesno'].includes(x.type) ? x.type : 'text';
      const options = type === 'select' ? (Array.isArray(x.options) ? x.options : String(x.options || '').split(/[,،\n]/)).map((s) => String(s).trim()).filter(Boolean).slice(0, 20) : undefined;
      return { key: String(x.key || 'f' + i).replace(/[^\w]/g, '').slice(0, 24) || 'f' + i, label: String(x.label || '').slice(0, 60), type, ...(options ? { options } : {}) };
    }).filter((x) => x.label);
    if (!fields.length) throw new HttpError(400, 'ضيف خانة واحدة على الأقل');
    return { name, specialty: String(b.specialty || '').slice(0, 40) || null, fields: JSON.stringify(fields), active: b.active === 0 || b.active === false ? 0 : 1 };
  };
  app.post('/api/custom/visit-forms', auth, role('admin', 'doctor'), wrap((req) => {
    const x = cleanForm(req.body || {});
    const info = db.prepare('INSERT INTO visit_templates (clinic_id,name,specialty,fields,active) VALUES (?,?,?,?,?)').run(req.user.clinic_id, x.name, x.specialty, x.fields, x.active);
    return { id: info.lastInsertRowid };
  }));
  app.put('/api/custom/visit-forms/:id', auth, role('admin', 'doctor'), wrap((req) => {
    own('visit_templates', req.params.id, req.user.clinic_id);
    const x = cleanForm(req.body || {});
    db.prepare('UPDATE visit_templates SET name=?,specialty=?,fields=?,active=? WHERE id=?').run(x.name, x.specialty, x.fields, x.active, req.params.id);
    return { ok: true };
  }));
  app.put('/api/visits/:id/form', auth, role('admin', 'doctor'), wrap((req) => {
    const v = own('visits', req.params.id, req.user.clinic_id);
    const tid = String((req.body && req.body.template) || '');
    let fields;
    const b = BUILTIN_FORMS.find((x) => x.id === tid);
    if (b) fields = b.fields;
    else { const t = db.prepare('SELECT fields FROM visit_templates WHERE id=? AND clinic_id=?').get(Number(tid), req.user.clinic_id); if (!t) throw new HttpError(400, 'النموذج غير موجود'); fields = json(t.fields, []); }
    const vals = (req.body && req.body.values) || {};
    const out = {};
    for (const fd of fields) if (vals[fd.key] !== undefined && vals[fd.key] !== '') out[fd.key] = fd.type === 'number' ? Number(vals[fd.key]) : fd.type === 'yesno' ? !!vals[fd.key] && vals[fd.key] !== '0' : String(vals[fd.key]).slice(0, 1000);
    db.prepare('UPDATE visits SET form=? WHERE id=?').run(JSON.stringify({ template: tid, values: out }), v.id);
    return { ok: true };
  }));
  app.get('/api/visits/:id/form', auth, wrap((req) => {
    const v = own('visits', req.params.id, req.user.clinic_id);
    return json(v.form, null);
  }));

  // ----- custom roles -----
  app.get('/api/custom/roles', auth, role('admin'), wrap((req) => ({
    perms: PERMS,
    roles: db.prepare('SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.custom_role_id=r.id AND u.active=1) users FROM custom_roles r WHERE r.clinic_id=? ORDER BY r.id').all(req.user.clinic_id).map((r) => ({ ...r, perms: json(r.perms, {}) })),
  })));
  const cleanRole = (b) => {
    const name = String(b.name || '').trim().slice(0, 40);
    if (!name) throw new HttpError(400, 'اكتب اسم الدور');
    if (!['admin', 'doctor', 'reception', 'accountant'].includes(b.base)) throw new HttpError(400, 'اختار الدور الأساسي');
    const perms = {};
    for (const k of Object.keys(PERMS)) if (b.perms && b.perms[k] === false) perms[k] = false;
    const max = Number(b.perms && b.perms.max_discount_pct);
    if (max > 0 && max <= 100) perms.max_discount_pct = max;
    return { name, base: b.base, perms: JSON.stringify(perms) };
  };
  app.post('/api/custom/roles', auth, role('admin'), wrap((req) => {
    const x = cleanRole(req.body || {});
    const info = db.prepare('INSERT INTO custom_roles (clinic_id,name,base,perms) VALUES (?,?,?,?)').run(req.user.clinic_id, x.name, x.base, x.perms);
    audit(req, 'create', 'role', info.lastInsertRowid);
    return { id: info.lastInsertRowid };
  }));
  app.put('/api/custom/roles/:id', auth, role('admin'), wrap((req) => {
    own('custom_roles', req.params.id, req.user.clinic_id);
    const x = cleanRole(req.body || {});
    db.prepare('UPDATE custom_roles SET name=?,base=?,perms=? WHERE id=?').run(x.name, x.base, x.perms, req.params.id);
    db.prepare('UPDATE users SET role=? WHERE custom_role_id=? AND clinic_id=?').run(x.base, req.params.id, req.user.clinic_id);
    audit(req, 'update', 'role', +req.params.id);
    return { ok: true };
  }));
  app.put('/api/users/:id/custom-role', auth, role('admin'), wrap((req) => {
    const cid = req.user.clinic_id;
    const u = own('users', req.params.id, cid);
    if (u.id === req.user.id) throw new HttpError(400, 'ما تقدرش تغيّر دورك بنفسك');
    const rid = req.body && req.body.role_id ? Number(req.body.role_id) : null;
    if (rid) { const r = own('custom_roles', rid, cid); db.prepare('UPDATE users SET custom_role_id=?, role=? WHERE id=?').run(rid, r.base, u.id); }
    else db.prepare('UPDATE users SET custom_role_id=NULL WHERE id=?').run(u.id);
    audit(req, 'update', 'user', u.id);
    return { ok: true };
  }));

  // ----- WhatsApp texts -----
  app.get('/api/custom/messages', auth, wrap((req) => {
    const mine = Object.fromEntries(db.prepare('SELECT key, body FROM message_templates WHERE clinic_id=?').all(req.user.clinic_id).map((r) => [r.key, r.body]));
    return Object.entries(MESSAGE_DEFAULTS).map(([key, d]) => ({ key, name: d.name, body: mine[key] || d.body, changed: !!mine[key], default: d.body }));
  }));
  app.put('/api/custom/messages/:key', auth, role('admin', 'reception'), wrap((req) => {
    const key = req.params.key;
    if (!MESSAGE_DEFAULTS[key]) throw new HttpError(404, 'غير موجود');
    const body = String((req.body && req.body.body) || '').trim().slice(0, 1000);
    if (!body || body === MESSAGE_DEFAULTS[key].body) db.prepare('DELETE FROM message_templates WHERE clinic_id=? AND key=?').run(req.user.clinic_id, key);
    else db.prepare('INSERT INTO message_templates (clinic_id,key,body) VALUES (?,?,?) ON CONFLICT(clinic_id,key) DO UPDATE SET body=excluded.body').run(req.user.clinic_id, key, body);
    return { ok: true };
  }));

  // ----- tags -----
  app.get('/api/tags', auth, wrap((req) => db.prepare(`SELECT t.*, (SELECT COUNT(*) FROM patients p, json_each(p.tags) j WHERE p.clinic_id=t.clinic_id AND j.value=t.id) patients FROM tags t WHERE t.clinic_id=? ORDER BY t.name`).all(req.user.clinic_id)));
  app.post('/api/tags', auth, role('admin', 'reception', 'doctor'), wrap((req) => {
    const name = String((req.body && req.body.name) || '').trim().slice(0, 30);
    if (!name) throw new HttpError(400, 'اكتب اسم العلامة');
    const color = COLORS.includes(req.body.color) ? req.body.color : 'blue';
    const info = db.prepare('INSERT INTO tags (clinic_id,name,color) VALUES (?,?,?)').run(req.user.clinic_id, name, color);
    return { id: info.lastInsertRowid };
  }));
  app.put('/api/tags/:id', auth, role('admin'), wrap((req) => {
    own('tags', req.params.id, req.user.clinic_id);
    const name = String((req.body && req.body.name) || '').trim().slice(0, 30);
    if (!name) throw new HttpError(400, 'اكتب اسم العلامة');
    db.prepare('UPDATE tags SET name=?, color=? WHERE id=?').run(name, COLORS.includes(req.body.color) ? req.body.color : 'blue', req.params.id);
    return { ok: true };
  }));
  app.delete('/api/tags/:id', auth, role('admin'), wrap((req) => {
    const cid = req.user.clinic_id;
    const t = own('tags', req.params.id, cid);
    for (const p of db.prepare('SELECT p.id, p.tags FROM patients p, json_each(p.tags) j WHERE p.clinic_id=? AND j.value=?').all(cid, t.id)) db.prepare('UPDATE patients SET tags=? WHERE id=?').run(JSON.stringify(json(p.tags, []).filter((x) => x !== t.id)), p.id);
    db.prepare('DELETE FROM tags WHERE id=?').run(t.id);
    return { ok: true };
  }));
  app.put('/api/patients/:id/tags', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const p = patientOf(cid, req.params.id);
    const valid = new Set(db.prepare('SELECT id FROM tags WHERE clinic_id=?').all(cid).map((t) => t.id));
    const ids = [...new Set(((req.body && req.body.tags) || []).map(Number).filter((x) => valid.has(x)))].slice(0, 10);
    db.prepare('UPDATE patients SET tags=? WHERE id=?').run(JSON.stringify(ids), p.id);
    return { tags: ids };
  }));
  app.get('/api/tags/:id/patients', auth, wrap((req) => {
    const t = own('tags', req.params.id, req.user.clinic_id);
    return db.prepare('SELECT p.id, p.name, p.phone, p.file_no FROM patients p, json_each(p.tags) j WHERE p.clinic_id=? AND j.value=? ORDER BY p.name LIMIT 300').all(req.user.clinic_id, t.id);
  }));

  // ----- doctor hours and leave -----
  app.get('/api/doctors/schedule', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const docs = db.prepare("SELECT id, name, photo, specialty, bio FROM users WHERE clinic_id=? AND role='doctor' AND active=1 ORDER BY name").all(cid);
    const hours = db.prepare('SELECT user_id, dow, start, end FROM doctor_hours WHERE clinic_id=? ORDER BY dow, start').all(cid);
    const leaves = db.prepare("SELECT * FROM doctor_leaves WHERE clinic_id=? AND to_date >= date('now','-30 days') ORDER BY from_date").all(cid);
    return docs.map((d) => ({ ...d, hours: hours.filter((h) => h.user_id === d.id), leaves: leaves.filter((l) => l.user_id === d.id) }));
  }));
  app.put('/api/doctors/:id/hours', auth, role('admin'), wrap((req) => {
    const cid = req.user.clinic_id;
    const d = own('users', req.params.id, cid);
    const rows = (Array.isArray(req.body && req.body.hours) ? req.body.hours : []).slice(0, 21);
    for (const r of rows) {
      if (!(Number.isInteger(r.dow) && r.dow >= 0 && r.dow <= 6) || !isTime(r.start) || !isTime(r.end) || r.start >= r.end) throw new HttpError(400, 'مواعيد غير صحيحة');
    }
    db.transaction(() => {
      db.prepare('DELETE FROM doctor_hours WHERE clinic_id=? AND user_id=?').run(cid, d.id);
      const ins = db.prepare('INSERT INTO doctor_hours (clinic_id,user_id,dow,start,end) VALUES (?,?,?,?,?)');
      for (const r of rows) ins.run(cid, d.id, r.dow, r.start, r.end);
    })();
    if (req.body.bio !== undefined) db.prepare('UPDATE users SET bio=? WHERE id=?').run(String(req.body.bio || '').slice(0, 400) || null, d.id);
    audit(req, 'update', 'doctor_hours', d.id);
    return { ok: true };
  }));
  app.post('/api/doctors/:id/leaves', auth, role('admin'), wrap((req) => {
    const cid = req.user.clinic_id;
    const d = own('users', req.params.id, cid);
    const { from_date, to_date, reason } = req.body || {};
    if (!isDate(from_date) || !isDate(to_date) || from_date > to_date) throw new HttpError(400, 'تواريخ الإجازة غير صحيحة');
    const clash = db.prepare("SELECT COUNT(*) n FROM appointments WHERE clinic_id=? AND doctor_id=? AND substr(start_at,1,10) BETWEEN ? AND ? AND status NOT IN ('cancelled','no_show','done')").get(cid, d.id, from_date, to_date).n;
    const info = db.prepare('INSERT INTO doctor_leaves (clinic_id,user_id,from_date,to_date,reason) VALUES (?,?,?,?,?)').run(cid, d.id, from_date, to_date, String(reason || '').slice(0, 120) || null);
    return { id: info.lastInsertRowid, appointmentsToMove: clash };
  }));
  app.delete('/api/leaves/:id', auth, role('admin'), wrap((req) => {
    own('doctor_leaves', req.params.id, req.user.clinic_id);
    db.prepare('DELETE FROM doctor_leaves WHERE id=?').run(req.params.id);
    return { ok: true };
  }));

  return { hoursFor, MESSAGE_DEFAULTS, json };
};
module.exports.hoursFor = hoursFor;
module.exports.MESSAGE_DEFAULTS = MESSAGE_DEFAULTS;
