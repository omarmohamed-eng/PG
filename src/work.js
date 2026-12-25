// Everyday team tools: automation rules, a report builder, promo codes, tasks and patient notes,
// quick staff messages, the after-visit survey, monthly goals, the doctor's queue and quick phrases.
const db = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS auto_rules (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id), name TEXT NOT NULL,
  trigger TEXT NOT NULL, n INTEGER, action TEXT NOT NULL, params TEXT NOT NULL DEFAULT '{}',
  active INTEGER NOT NULL DEFAULT 1, runs INTEGER NOT NULL DEFAULT 0, last_run TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','+3 hours'))
);
CREATE TABLE IF NOT EXISTS auto_log (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL, rule_id INTEGER NOT NULL, patient_id INTEGER, ref TEXT NOT NULL,
  result TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','+3 hours')), UNIQUE (rule_id, ref)
);
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL, patient_id INTEGER, phone TEXT, body TEXT NOT NULL, source TEXT,
  status TEXT NOT NULL DEFAULT 'ready', sent_by INTEGER, sent_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','+3 hours'))
);
CREATE TABLE IF NOT EXISTS saved_reports (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL, user_id INTEGER NOT NULL, name TEXT NOT NULL, config TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','+3 hours'))
);
CREATE TABLE IF NOT EXISTS promo_codes (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('pct','amount')),
  value REAL NOT NULL, max_amount REAL, min_total REAL, starts TEXT, ends TEXT, max_uses INTEGER, uses INTEGER NOT NULL DEFAULT 0,
  services TEXT, new_only INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, season TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','+3 hours')),
  UNIQUE (clinic_id, code)
);
CREATE TABLE IF NOT EXISTS promo_uses (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL, promo_id INTEGER NOT NULL, invoice_id INTEGER NOT NULL UNIQUE, patient_id INTEGER,
  amount REAL NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now','+3 hours'))
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL, title TEXT NOT NULL, notes TEXT, patient_id INTEGER, assignee_id INTEGER,
  created_by INTEGER, due_date TEXT, priority TEXT NOT NULL DEFAULT 'normal', status TEXT NOT NULL DEFAULT 'open', done_at TEXT,
  source TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','+3 hours'))
);
CREATE TABLE IF NOT EXISTS patient_notes (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL, patient_id INTEGER NOT NULL, user_id INTEGER NOT NULL, body TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now','+3 hours'))
);
CREATE TABLE IF NOT EXISTS staff_msgs (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL, from_id INTEGER NOT NULL, to_id INTEGER, to_role TEXT, body TEXT NOT NULL,
  patient_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now','+3 hours'))
);
CREATE TABLE IF NOT EXISTS staff_msg_reads (msg_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (msg_id, user_id));
CREATE TABLE IF NOT EXISTS survey_questions (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL, text TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('nps','stars','choice','yesno','text')),
  options TEXT, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS survey_answers (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL, appointment_id INTEGER NOT NULL, question_id INTEGER NOT NULL, value TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','+3 hours')), UNIQUE (appointment_id, question_id)
);
CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL, month TEXT NOT NULL, metric TEXT NOT NULL, user_id INTEGER, target REAL NOT NULL,
  UNIQUE (clinic_id, month, metric, user_id)
);
CREATE TABLE IF NOT EXISTS phrases (
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL, user_id INTEGER, field TEXT NOT NULL, text TEXT NOT NULL, uses INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_tasks_clinic ON tasks(clinic_id, status);
CREATE INDEX IF NOT EXISTS idx_msgs_clinic ON staff_msgs(clinic_id, id);
`);

const json = (s, d) => { try { return JSON.parse(s || ''); } catch { return d; } };
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const pad = (n) => String(n).padStart(2, '0');
const country = require('./country');
const nowLocal = country.nowLocal;
const today = country.today;
const curWord = () => (country.current() === 'EG' ? 'جنيه' : 'ريال');
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const STANDING = "i.doc_type='invoice' AND i.status<>'void'";

/* ---------------- 11. automation rules ---------------- */
const TRIGGERS = {
  noshow: 'المريض غاب عن مواعيده',
  after_visit: 'بعد الزيارة بعدد أيام',
  inactive: 'المريض ما جاش من مدة',
  birthday: 'عيد ميلاد المريض',
  unpaid: 'فاتورة عليها مبلغ متأخر',
  new_patient: 'مريض جديد اتسجل',
  low_rating: 'تقييم الزيارة قليل',
  big_spender: 'المريض دفع أكتر من مبلغ',
};
const ACTIONS = { message: 'تجهيز رسالة واتساب', tag: 'إضافة علامة للمريض', task: 'إنشاء مهمة لموظف', notify: 'تنبيه للفريق' };

// Each trigger returns the patients it matches now, with a reference that makes each match happen once.
function matches(cid, rule) {
  const n = Math.max(1, Number(rule.n) || 1);
  const t = today();
  switch (rule.trigger) {
    case 'noshow': return db.prepare(`SELECT p.id patient_id, p.name, p.phone, COUNT(*) c, MAX(a.start_at) last FROM appointments a JOIN patients p ON p.id=a.patient_id
      WHERE a.clinic_id=? AND a.status='no_show' AND a.start_at >= date(?, '-180 days') GROUP BY p.id HAVING c >= ?`).all(cid, t, n).map((r) => ({ ...r, ref: `p${r.patient_id}-${r.c}` }));
    case 'after_visit': return db.prepare(`SELECT p.id patient_id, p.name, p.phone, v.id vid, u.name doctor FROM visits v JOIN patients p ON p.id=v.patient_id JOIN users u ON u.id=v.doctor_id
      WHERE v.clinic_id=? AND substr(v.created_at,1,10) = date(?, ?)`).all(cid, t, `-${n} days`).map((r) => ({ ...r, ref: `v${r.vid}` }));
    case 'inactive': return db.prepare(`SELECT p.id patient_id, p.name, p.phone, MAX(v.created_at) last FROM patients p JOIN visits v ON v.patient_id=p.id
      WHERE p.clinic_id=? GROUP BY p.id HAVING last < date(?, ?) AND last >= date(?, ?)
      AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id=p.id AND a.start_at >= ? AND a.status NOT IN ('cancelled','no_show'))`).all(cid, t, `-${n} days`, t, `-${n + 30} days`, t).map((r) => ({ ...r, ref: `p${r.patient_id}-${r.last.slice(0, 10)}` }));
    case 'birthday': return db.prepare("SELECT id patient_id, name, phone FROM patients WHERE clinic_id=? AND birth_date IS NOT NULL AND substr(birth_date,6,5)=substr(?,6,5)").all(cid, t).map((r) => ({ ...r, ref: `p${r.patient_id}-${t.slice(0, 4)}` }));
    case 'unpaid': return db.prepare(`SELECT p.id patient_id, p.name, p.phone, i.id iid, i.invoice_no, ROUND(i.patient_share - i.paid, 2) amount FROM invoices i JOIN patients p ON p.id=i.patient_id
      WHERE i.clinic_id=? AND ${STANDING} AND ROUND(i.patient_share - i.paid, 2) > 0.5 AND substr(i.issued_at,1,10) <= date(?, ?)`).all(cid, t, `-${n} days`).map((r) => ({ ...r, ref: `i${r.iid}` }));
    case 'new_patient': return db.prepare("SELECT id patient_id, name, phone FROM patients WHERE clinic_id=? AND created_at >= datetime('now','-2 days')").all(cid).map((r) => ({ ...r, ref: `p${r.patient_id}` }));
    case 'low_rating': return db.prepare(`SELECT p.id patient_id, p.name, p.phone, a.id aid, a.rating FROM appointments a JOIN patients p ON p.id=a.patient_id
      WHERE a.clinic_id=? AND a.rating IS NOT NULL AND a.rating <= ? AND a.start_at >= date(?, '-14 days')`).all(cid, Math.min(n, 5), t).map((r) => ({ ...r, ref: `a${r.aid}` }));
    case 'big_spender': return db.prepare(`SELECT p.id patient_id, p.name, p.phone, SUM(i.subtotal - i.discount) total FROM invoices i JOIN patients p ON p.id=i.patient_id
      WHERE i.clinic_id=? AND ${STANDING} GROUP BY p.id HAVING total >= ?`).all(cid, n).map((r) => ({ ...r, ref: `p${r.patient_id}` }));
    default: return [];
  }
}

function fill(text, vars) { return String(text || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? vars[k] : m)); }

function runRule(cid, rule, opts = {}) {
  const clinic = db.prepare('SELECT name, phone, address FROM clinics WHERE id=?').get(cid);
  const params = json(rule.params, {});
  const done = new Set(db.prepare('SELECT ref FROM auto_log WHERE rule_id=?').all(rule.id).map((r) => r.ref));
  const todo = matches(cid, rule).filter((m) => !done.has(m.ref));
  if (opts.preview) return todo;
  let tpl = null;
  if (rule.action === 'message') {
    const own = db.prepare('SELECT body FROM message_templates WHERE clinic_id=? AND key=?').get(cid, params.template || '');
    const custom = require('./custom');
    tpl = params.text || (own && own.body) || ((custom.MESSAGE_DEFAULTS || {})[params.template] || {}).body || 'مرحباً {name}';
  }
  const log = db.prepare('INSERT OR IGNORE INTO auto_log (clinic_id, rule_id, patient_id, ref, result) VALUES (?,?,?,?,?)');
  for (const m of todo) {
    const vars = { name: (m.name || '').split(' ')[0], fullname: m.name, clinic: clinic.name, phone: clinic.phone || '', address: clinic.address || '', doctor: m.doctor || '', amount: m.amount ? r2(m.amount) : '', currency: curWord() };
    let result = '';
    if (rule.action === 'message') {
      db.prepare('INSERT INTO outbox (clinic_id, patient_id, phone, body, source) VALUES (?,?,?,?,?)').run(cid, m.patient_id, m.phone, fill(tpl, vars), rule.name);
      result = 'رسالة جاهزة';
    } else if (rule.action === 'tag') {
      const p = db.prepare('SELECT tags FROM patients WHERE id=?').get(m.patient_id);
      const tags = json(p && p.tags, []);
      const tag = Number(params.tag_id);
      if (tag && !tags.includes(tag)) db.prepare('UPDATE patients SET tags=? WHERE id=?').run(JSON.stringify([...tags, tag]), m.patient_id);
      result = 'علامة';
    } else if (rule.action === 'task') {
      db.prepare("INSERT INTO tasks (clinic_id, title, patient_id, assignee_id, due_date, priority, source) VALUES (?,?,?,?,?,?,'rule')")
        .run(cid, fill(params.title || 'تابع مع {fullname}', vars), m.patient_id, Number(params.assignee_id) || null, addDays(today(), Number(params.due_days) || 0), params.priority === 'high' ? 'high' : 'normal');
      result = 'مهمة';
    } else if (rule.action === 'notify') {
      const admin = db.prepare("SELECT id FROM users WHERE clinic_id=? AND role='admin' ORDER BY id LIMIT 1").get(cid);
      db.prepare('INSERT INTO staff_msgs (clinic_id, from_id, to_role, body, patient_id) VALUES (?,?,?,?,?)')
        .run(cid, admin ? admin.id : 0, params.role || 'reception', `⚙️ ${rule.name}: ${fill(params.text || '{fullname}', vars)}`, m.patient_id);
      result = 'تنبيه';
    }
    log.run(cid, rule.id, m.patient_id, m.ref, result);
  }
  if (todo.length) db.prepare('UPDATE auto_rules SET runs=runs+?, last_run=? WHERE id=?').run(todo.length, nowLocal(), rule.id);
  return todo.length;
}
function runAll() {
  for (const r of db.prepare('SELECT * FROM auto_rules WHERE active=1').all()) {
    const cc = (db.prepare('SELECT country FROM clinics WHERE id=?').get(r.clinic_id) || {}).country;
    country.withCountry(cc, () => { try { runRule(r.clinic_id, r); } catch (e) { console.error('rule', r.id, e.message); } });
  }
}

/* ---------------- 12. report builder ---------------- */
const AGE = "CASE WHEN p.birth_date IS NULL THEN 'غير معروف' WHEN (julianday('now')-julianday(p.birth_date))/365.25 < 13 THEN 'أطفال (أقل من 13)' WHEN (julianday('now')-julianday(p.birth_date))/365.25 < 25 THEN '13 - 24' WHEN (julianday('now')-julianday(p.birth_date))/365.25 < 40 THEN '25 - 39' WHEN (julianday('now')-julianday(p.birth_date))/365.25 < 60 THEN '40 - 59' ELSE '60 فأكثر' END";
const WEEKDAY = "CASE strftime('%w', D) WHEN '0' THEN 'الأحد' WHEN '1' THEN 'الاثنين' WHEN '2' THEN 'الثلاثاء' WHEN '3' THEN 'الأربعاء' WHEN '4' THEN 'الخميس' WHEN '5' THEN 'الجمعة' ELSE 'السبت' END";
const TIME_GROUPS = {
  day: ['substr(D,1,10)', 'substr(D,1,10)'], week: ["strftime('%Y-%W', D)", "date(D, 'weekday 0', '-6 days')"], month: ['substr(D,1,7)', 'substr(D,1,7)'],
  weekday: ["strftime('%w', D)", WEEKDAY], hour: ['substr(D,12,2)', "substr(D,12,2) || ':00'"],
};
const BASES = {
  inv: { from: 'invoices i LEFT JOIN visits v ON v.id=i.visit_id LEFT JOIN users d ON d.id=v.doctor_id LEFT JOIN patients p ON p.id=i.patient_id LEFT JOIN insurers ins ON ins.id=i.insurer_id LEFT JOIN branches b ON b.id=d.branch_id', where: `i.clinic_id=? AND ${STANDING}`, date: 'i.issued_at', doctor: 'v.doctor_id',
    groups: { doctor: ["COALESCE(d.id,0)", "COALESCE(d.name,'بدون طبيب')"], gender: ["COALESCE(p.gender,'')", "COALESCE(NULLIF(p.gender,''),'غير محدد')"], age: [AGE, AGE], source: ["COALESCE(p.source,'')", "COALESCE(NULLIF(p.source,''),'غير معروف')"], insurer: ['COALESCE(i.insurer_id,0)', "COALESCE(ins.name,'نقدي')"], pay_method: ["COALESCE(i.pay_method,'')", "COALESCE(NULLIF(i.pay_method,''),'غير محدد')"], branch: ['COALESCE(b.id,0)', "COALESCE(b.name,'بدون فرع')"] } },
  item: { from: 'invoice_items ii JOIN invoices i ON i.id=ii.invoice_id LEFT JOIN services s ON s.id=ii.service_id LEFT JOIN visits v ON v.id=i.visit_id LEFT JOIN users d ON d.id=v.doctor_id', where: `i.clinic_id=? AND ${STANDING}`, date: 'i.issued_at', doctor: 'v.doctor_id',
    groups: { service: ['COALESCE(ii.service_id,0)', 'COALESCE(s.name, ii.description)'], doctor: ['COALESCE(d.id,0)', "COALESCE(d.name,'بدون طبيب')"] } },
  visit: { from: 'visits v JOIN users d ON d.id=v.doctor_id JOIN patients p ON p.id=v.patient_id LEFT JOIN branches b ON b.id=d.branch_id', where: 'v.clinic_id=?', date: 'v.created_at', doctor: 'v.doctor_id',
    groups: { doctor: ['d.id', 'd.name'], gender: ["COALESCE(p.gender,'')", "COALESCE(NULLIF(p.gender,''),'غير محدد')"], age: [AGE, AGE], diagnosis: ["COALESCE(NULLIF(v.diagnosis,''),'بدون تشخيص')", "COALESCE(NULLIF(v.diagnosis,''),'بدون تشخيص')"], branch: ['COALESCE(b.id,0)', "COALESCE(b.name,'بدون فرع')"] } },
  appt: { from: 'appointments a JOIN users d ON d.id=a.doctor_id JOIN patients p ON p.id=a.patient_id LEFT JOIN services s ON s.id=a.service_id LEFT JOIN branches b ON b.id=d.branch_id', where: "a.clinic_id=? AND a.status<>'cancelled'", date: 'a.start_at', doctor: 'a.doctor_id',
    groups: { doctor: ['d.id', 'd.name'], service: ['COALESCE(a.service_id,0)', "COALESCE(s.name,'بدون خدمة')"], status: ['a.status', "CASE a.status WHEN 'done' THEN 'انتهى' WHEN 'no_show' THEN 'لم يحضر' WHEN 'booked' THEN 'محجوز' WHEN 'confirmed' THEN 'مؤكد' WHEN 'arrived' THEN 'وصل' ELSE 'عند الطبيب' END"], source: ["COALESCE(a.source,'')", "CASE COALESCE(a.source,'') WHEN 'online' THEN 'حجز إلكتروني' WHEN 'walkin' THEN 'بدون موعد' WHEN '' THEN 'الاستقبال' ELSE a.source END"], gender: ["COALESCE(p.gender,'')", "COALESCE(NULLIF(p.gender,''),'غير محدد')"], age: [AGE, AGE], branch: ['COALESCE(b.id,0)', "COALESCE(b.name,'بدون فرع')"] } },
  patient: { from: 'patients p LEFT JOIN insurers ins ON ins.id=p.insurer_id', where: 'p.clinic_id=?', date: 'p.created_at', doctor: null,
    groups: { gender: ["COALESCE(p.gender,'')", "COALESCE(NULLIF(p.gender,''),'غير محدد')"], age: [AGE, AGE], source: ["COALESCE(p.source,'')", "COALESCE(NULLIF(p.source,''),'غير معروف')"], insurer: ['COALESCE(p.insurer_id,0)', "COALESCE(ins.name,'نقدي')"], city: ["COALESCE(p.city,'')", "COALESCE(NULLIF(p.city,''),'غير محدد')"] } },
  expense: { from: 'expenses e LEFT JOIN branches b ON b.id=e.branch_id', where: 'e.clinic_id=?', date: 'e.spent_on', doctor: null,
    groups: { category: ['e.category', 'e.category'], branch: ['COALESCE(b.id,0)', "COALESCE(b.name,'مشترك')"], pay_method: ["COALESCE(e.pay_method,'')", "COALESCE(NULLIF(e.pay_method,''),'غير محدد')"] } },
};
const METRICS = {
  revenue: { label: 'الإيراد قبل الضريبة', base: 'inv', agg: 'SUM(i.subtotal - i.discount)', money: true },
  invoices: { label: 'عدد الفواتير', base: 'inv', agg: 'COUNT(*)' },
  avg_invoice: { label: 'متوسط الفاتورة', base: 'inv', agg: 'AVG(i.subtotal - i.discount)', money: true, avg: true },
  discount: { label: 'الخصومات', base: 'inv', agg: 'SUM(i.discount)', money: true },
  collected: { label: 'المحصّل فعلياً', base: 'inv', agg: 'SUM(i.paid)', money: true },
  service_revenue: { label: 'إيراد الخدمات', base: 'item', agg: 'SUM(ii.line_total)', money: true },
  service_count: { label: 'عدد مرات الخدمة', base: 'item', agg: 'SUM(ii.qty)' },
  visits: { label: 'عدد الزيارات', base: 'visit', agg: 'COUNT(*)' },
  appointments: { label: 'عدد المواعيد', base: 'appt', agg: 'COUNT(*)' },
  noshow_rate: { label: 'نسبة الغياب %', base: 'appt', agg: "ROUND(100.0 * SUM(a.status='no_show') / COUNT(*), 1)", pct: true, avg: true },
  rating: { label: 'متوسط التقييم', base: 'appt', agg: 'ROUND(AVG(a.rating), 2)', avg: true, where: 'a.rating IS NOT NULL' },
  new_patients: { label: 'مرضى جدد', base: 'patient', agg: 'COUNT(*)' },
  expenses: { label: 'المصروفات', base: 'expense', agg: 'SUM(e.amount)', money: true },
};
const GROUP_LABELS = { day: 'اليوم', week: 'الأسبوع', month: 'الشهر', weekday: 'يوم الأسبوع', hour: 'الساعة', doctor: 'الطبيب', service: 'الخدمة', gender: 'الجنس', age: 'الفئة العمرية', source: 'المصدر', insurer: 'التأمين', pay_method: 'طريقة الدفع', branch: 'الفرع', status: 'حالة الموعد', diagnosis: 'التشخيص', city: 'المدينة', category: 'بند المصروف' };

function runReport(cid, cfg) {
  const m = METRICS[cfg.metric];
  if (!m) throw new Error('اختار المقياس');
  const B = BASES[m.base];
  const from = isDate(cfg.from) ? cfg.from : addDays(today(), -29);
  const to = isDate(cfg.to) ? cfg.to : today();
  let key, label;
  if (TIME_GROUPS[cfg.group]) [key, label] = TIME_GROUPS[cfg.group].map((x) => x.replace(/\bD\b/g, B.date));
  else if (B.groups[cfg.group]) [key, label] = B.groups[cfg.group];
  else if (!cfg.group || cfg.group === 'none') { key = "'all'"; label = "'الإجمالي'"; }
  else throw new Error(`"${GROUP_LABELS[cfg.group] || cfg.group}" مش متاح مع "${m.label}"`);
  const args = [cid, from, to];
  let where = `${B.where} AND substr(${B.date},1,10) BETWEEN ? AND ?`;
  if (m.where) where += ` AND ${m.where}`;
  if (cfg.doctor_id && B.doctor) { where += ` AND ${B.doctor}=?`; args.push(Number(cfg.doctor_id)); }
  const sql = `SELECT ${key} k, ${label} label, ${m.agg} value FROM ${B.from} WHERE ${where} GROUP BY k ORDER BY ${TIME_GROUPS[cfg.group] ? 'k' : 'value DESC'} LIMIT 60`;
  const rows = db.prepare(sql).all(...args).map((r) => ({ key: String(r.k), label: String(r.label), value: r2(r.value) }));
  const total = db.prepare(`SELECT ${m.agg} v FROM ${B.from} WHERE ${where}`).get(...args).v;
  const days = Math.round((new Date(to) - new Date(from)) / 864e5) + 1;
  const pargs = [...args]; pargs[1] = addDays(from, -days); pargs[2] = addDays(from, -1);
  const prev = db.prepare(`SELECT ${m.agg} v FROM ${B.from} WHERE ${where}`).get(...pargs).v;
  return { metric: cfg.metric, label: m.label, money: !!m.money, pct: !!m.pct, group: cfg.group || 'none', groupLabel: GROUP_LABELS[cfg.group] || '', from, to, rows, total: r2(total), prev: r2(prev), groups: groupsFor(cfg.metric) };
}
function groupsFor(metric) { const m = METRICS[metric]; return m ? [...Object.keys(TIME_GROUPS), ...Object.keys(BASES[m.base].groups)] : []; }

/* ---------------- 13. promo codes ---------------- */
const SEASONS = {
  ramadan: { name: 'عرض رمضان', code: 'RAMADAN', hint: 'رمضان 1448 تقريباً من 8 فبراير لـ 9 مارس 2027', starts: '2027-02-08', ends: '2027-03-09' },
  founding: { name: 'عرض يوم التأسيس', code: 'FOUNDING', hint: '22 فبراير', starts: '2027-02-18', ends: '2027-02-25' },
  eid: { name: 'عرض العيد', code: 'EID', hint: 'عيد الفطر وعيد الأضحى', starts: '2027-03-09', ends: '2027-03-16' },
  national: { name: 'عرض اليوم الوطني', code: 'KSA95', hint: '23 سبتمبر', starts: '2027-09-18', ends: '2027-09-28' },
  school: { name: 'عرض العودة للمدارس', code: 'SCHOOL', hint: 'فحص الأطفال قبل الدراسة', starts: '2027-08-08', ends: '2027-08-31' },
  white_friday: { name: 'الجمعة البيضاء', code: 'WHITE', hint: 'آخر جمعة في نوفمبر', starts: '2027-11-22', ends: '2027-11-30' },
};
function promoDiscount(cid, code, patientId, items) {
  if (!code) return null;
  const p = db.prepare('SELECT * FROM promo_codes WHERE clinic_id=? AND UPPER(code)=UPPER(?)').get(cid, String(code).trim());
  if (!p || !p.active) throw Object.assign(new Error('الكود غير موجود أو موقوف'), { status: 400 });
  const t = today();
  if (p.starts && t < p.starts) throw Object.assign(new Error(`الكود يبدأ ${p.starts}`), { status: 400 });
  if (p.ends && t > p.ends) throw Object.assign(new Error('الكود انتهى'), { status: 400 });
  if (p.max_uses && p.uses >= p.max_uses) throw Object.assign(new Error('الكود خلص عدد مرات استخدامه'), { status: 400 });
  if (p.new_only && patientId && db.prepare(`SELECT 1 FROM invoices i WHERE i.clinic_id=? AND i.patient_id=? AND ${STANDING}`).get(cid, patientId)) throw Object.assign(new Error('الكود للمرضى الجدد بس'), { status: 400 });
  const only = json(p.services, null);
  const list = (Array.isArray(items) ? items : []).filter((i) => !only || !only.length || only.includes(Number(i.service_id)));
  const base = list.reduce((s, i) => s + (Number(i.unit_price) || 0) * (Number(i.qty) || 1), 0);
  if (!base) throw Object.assign(new Error('الكود مش على الخدمات دي'), { status: 400 });
  if (p.min_total && base < p.min_total) throw Object.assign(new Error(`أقل مبلغ للكود ${p.min_total} ${curWord()}`), { status: 400 });
  let amount = p.kind === 'pct' ? (base * p.value) / 100 : p.value;
  if (p.max_amount) amount = Math.min(amount, p.max_amount);
  amount = r2(Math.min(amount, base));
  return { id: p.id, code: p.code, name: p.name, amount, label: p.kind === 'pct' ? `${p.value}%` : `${p.value} ${curWord()}` };
}
function usePromo(cid, promo, invoiceId, patientId) {
  if (!promo) return;
  db.prepare('INSERT INTO promo_uses (clinic_id, promo_id, invoice_id, patient_id, amount) VALUES (?,?,?,?,?)').run(cid, promo.id, invoiceId, patientId || null, promo.amount);
  db.prepare('UPDATE promo_codes SET uses=uses+1 WHERE id=?').run(promo.id);
}

/* ---------------- 16. survey ---------------- */
const DEFAULT_QUESTIONS = [
  ['ما مدى احتمال إنك ترشحنا لصديق أو قريب؟', 'nps', null],
  ['كم دقيقة تقريباً انتظرت قبل الدخول للطبيب؟', 'choice', ['أقل من 10 دقائق', '10 - 20 دقيقة', '20 - 40 دقيقة', 'أكثر من 40 دقيقة']],
  ['هل شرح لك الطبيب حالتك والعلاج بوضوح؟', 'yesno', null],
  ['تعامل موظفي الاستقبال', 'stars', null],
  ['نظافة العيادة', 'stars', null],
  ['إيه أكتر حاجة نحسنها؟', 'text', null],
];
function ensureQuestions(cid) {
  if (db.prepare('SELECT 1 FROM survey_questions WHERE clinic_id=?').get(cid)) return;
  const ins = db.prepare('INSERT INTO survey_questions (clinic_id, text, type, options, sort) VALUES (?,?,?,?,?)');
  DEFAULT_QUESTIONS.forEach(([t, type, o], i) => ins.run(cid, t, type, o ? JSON.stringify(o) : null, i));
}

/* ---------------- 17. goals ---------------- */
const GOAL_METRICS = { revenue: 'الإيراد', visits: 'الزيارات', new_patients: 'مرضى جدد', rating: 'متوسط التقييم', noshow: 'نسبة الغياب (أقل أحسن)', collected: 'المحصّل' };
function goalActual(cid, metric, month, userId) {
  const from = month + '-01', to = month + '-31';
  const doc = userId ? ' AND v.doctor_id=' + Number(userId) : '';
  const adoc = userId ? ' AND a.doctor_id=' + Number(userId) : '';
  switch (metric) {
    case 'revenue': return db.prepare(`SELECT COALESCE(SUM(i.subtotal - i.discount),0) v FROM invoices i LEFT JOIN visits v ON v.id=i.visit_id WHERE i.clinic_id=? AND ${STANDING} AND substr(i.issued_at,1,10) BETWEEN ? AND ?${doc}`).get(cid, from, to).v;
    case 'collected': return db.prepare(`SELECT COALESCE(SUM(i.paid),0) v FROM invoices i LEFT JOIN visits v ON v.id=i.visit_id WHERE i.clinic_id=? AND ${STANDING} AND substr(i.issued_at,1,10) BETWEEN ? AND ?${doc}`).get(cid, from, to).v;
    case 'visits': return db.prepare(`SELECT COUNT(*) v FROM visits v WHERE v.clinic_id=? AND substr(v.created_at,1,10) BETWEEN ? AND ?${doc}`).get(cid, from, to).v;
    case 'new_patients': return userId ? db.prepare(`SELECT COUNT(DISTINCT p.id) v FROM patients p JOIN visits v ON v.patient_id=p.id WHERE p.clinic_id=? AND substr(p.created_at,1,10) BETWEEN ? AND ?${doc}`).get(cid, from, to).v
      : db.prepare('SELECT COUNT(*) v FROM patients WHERE clinic_id=? AND substr(created_at,1,10) BETWEEN ? AND ?').get(cid, from, to).v;
    case 'rating': return db.prepare(`SELECT COALESCE(ROUND(AVG(a.rating),2),0) v FROM appointments a WHERE a.clinic_id=? AND a.rating IS NOT NULL AND substr(a.start_at,1,10) BETWEEN ? AND ?${adoc}`).get(cid, from, to).v;
    case 'noshow': return db.prepare(`SELECT COALESCE(ROUND(100.0*SUM(a.status='no_show')/NULLIF(SUM(a.status IN ('done','no_show')),0),1),0) v FROM appointments a WHERE a.clinic_id=? AND substr(a.start_at,1,10) BETWEEN ? AND ?${adoc}`).get(cid, from, to).v;
    default: return 0;
  }
}

/* ---------------- 19. phrases ---------------- */
const PHRASE_FIELDS = { complaint: 'الشكوى', history: 'التاريخ المرضي', exam: 'الفحص', plan: 'الخطة والتعليمات', diagnosis: 'التشخيص' };
const DEFAULT_PHRASES = {
  complaint: ['صداع من يومين', 'كحة وسخونية من 3 أيام', 'ألم في البطن بعد الأكل', 'متابعة دورية', 'ألم أسفل الظهر', 'حكة في الجلد'],
  history: ['لا يوجد أمراض مزمنة', 'سكري نوع ثاني على علاج', 'ضغط مرتفع على علاج', 'لا يوجد حساسية من أدوية', 'لا يدخن'],
  exam: ['الحالة العامة جيدة، واعي ومتجاوب', 'الصدر: دخول هواء متساوي بدون أصوات إضافية', 'البطن: لين وغير مؤلم', 'الحلق: احمرار بدون صديد', 'القلب: أصوات طبيعية بدون لغط'],
  plan: ['راحة وسوائل كثيرة', 'مراجعة بعد أسبوع لو ما تحسنتش الأعراض', 'تحاليل دم قبل الزيارة الجاية', 'يرجع فوراً لو زادت الحرارة عن 39', 'تقليل الملح والسكريات والمشي 30 دقيقة يومياً'],
  diagnosis: ['التهاب حلق فيروسي', 'نزلة برد', 'التهاب معدة', 'شد عضلي أسفل الظهر', 'إكزيما', 'متابعة سكري مستقر'],
};

module.exports = function mount(app, { auth, role, wrap, HttpError, audit }) {
  const own = (table, id, cid, msg = 'غير موجود') => {
    const r = db.prepare(`SELECT * FROM ${table} WHERE id=? AND clinic_id=?`).get(id, cid);
    if (!r) throw new HttpError(404, msg);
    return r;
  };
  const userIn = (cid, id) => (id ? db.prepare('SELECT id FROM users WHERE id=? AND clinic_id=?').get(Number(id), cid) : null);
  const patientIn = (cid, id) => (id ? db.prepare('SELECT id FROM patients WHERE id=? AND clinic_id=?').get(Number(id), cid) : null);

  /* ----- 11 rules ----- */
  app.get('/api/rules', auth, role('admin'), wrap((req) => {
    const cid = req.user.clinic_id;
    return { triggers: TRIGGERS, actions: ACTIONS, rules: db.prepare('SELECT * FROM auto_rules WHERE clinic_id=? ORDER BY id').all(cid).map((r) => ({ ...r, params: json(r.params, {}) })),
      log: db.prepare('SELECT l.*, r.name rule, p.name patient FROM auto_log l JOIN auto_rules r ON r.id=l.rule_id LEFT JOIN patients p ON p.id=l.patient_id WHERE l.clinic_id=? ORDER BY l.id DESC LIMIT 12').all(cid) };
  }));
  const cleanRule = (cid, b) => {
    const name = String(b.name || '').trim().slice(0, 80);
    if (!name) throw new HttpError(400, 'اكتب اسم القاعدة');
    if (!TRIGGERS[b.trigger]) throw new HttpError(400, 'اختار الشرط');
    if (!ACTIONS[b.action]) throw new HttpError(400, 'اختار الإجراء');
    const p = b.params || {};
    const params = { template: String(p.template || '').slice(0, 20), text: String(p.text || '').slice(0, 600), title: String(p.title || '').slice(0, 120), role: ['reception', 'doctor', 'admin', 'accountant'].includes(p.role) ? p.role : 'reception', due_days: Math.max(0, Math.min(30, Number(p.due_days) || 0)), priority: p.priority === 'high' ? 'high' : 'normal' };
    if (b.action === 'tag') { if (!db.prepare('SELECT 1 FROM tags WHERE id=? AND clinic_id=?').get(Number(p.tag_id), cid)) throw new HttpError(400, 'اختار العلامة'); params.tag_id = Number(p.tag_id); }
    if (b.action === 'task' && p.assignee_id) { if (!userIn(cid, p.assignee_id)) throw new HttpError(400, 'الموظف غير موجود'); params.assignee_id = Number(p.assignee_id); }
    if (b.action === 'message' && !params.template && !params.text) throw new HttpError(400, 'اختار الرسالة');
    return { name, trigger: b.trigger, n: Math.max(0, Math.min(100000, Math.round(Number(b.n) || 0))), action: b.action, params: JSON.stringify(params), active: b.active === false || b.active === 0 ? 0 : 1 };
  };
  app.post('/api/rules', auth, role('admin'), wrap((req) => {
    const x = cleanRule(req.user.clinic_id, req.body || {});
    const info = db.prepare('INSERT INTO auto_rules (clinic_id,name,trigger,n,action,params,active) VALUES (?,?,?,?,?,?,?)').run(req.user.clinic_id, x.name, x.trigger, x.n, x.action, x.params, x.active);
    audit(req, 'create', 'rule', info.lastInsertRowid);
    return { id: info.lastInsertRowid };
  }));
  app.put('/api/rules/:id', auth, role('admin'), wrap((req) => {
    own('auto_rules', req.params.id, req.user.clinic_id);
    const x = cleanRule(req.user.clinic_id, req.body || {});
    db.prepare('UPDATE auto_rules SET name=?,trigger=?,n=?,action=?,params=?,active=? WHERE id=?').run(x.name, x.trigger, x.n, x.action, x.params, x.active, req.params.id);
    return { ok: true };
  }));
  app.delete('/api/rules/:id', auth, role('admin'), wrap((req) => {
    own('auto_rules', req.params.id, req.user.clinic_id);
    db.prepare('DELETE FROM auto_rules WHERE id=?').run(req.params.id);
    return { ok: true };
  }));
  app.post('/api/rules/preview', auth, role('admin'), wrap((req) => {
    const x = cleanRule(req.user.clinic_id, { ...req.body, name: req.body.name || 'معاينة' });
    const list = runRule(req.user.clinic_id, { id: 0, ...x }, { preview: true });
    return { count: list.length, sample: list.slice(0, 5).map((m) => m.name) };
  }));
  app.post('/api/rules/:id/run', auth, role('admin'), wrap((req) => ({ done: runRule(req.user.clinic_id, own('auto_rules', req.params.id, req.user.clinic_id)) })));
  app.get('/api/outbox', auth, wrap((req) => db.prepare("SELECT o.*, p.name patient FROM outbox o LEFT JOIN patients p ON p.id=o.patient_id WHERE o.clinic_id=? AND (o.status='ready' OR o.sent_at >= datetime('now','-1 day')) ORDER BY o.status='ready' DESC, o.id DESC LIMIT 100").all(req.user.clinic_id)));
  app.post('/api/outbox/:id/:act', auth, wrap((req) => {
    own('outbox', req.params.id, req.user.clinic_id);
    if (!['sent', 'skip'].includes(req.params.act)) throw new HttpError(400, 'غير معروف');
    db.prepare('UPDATE outbox SET status=?, sent_by=?, sent_at=? WHERE id=?').run(req.params.act === 'sent' ? 'sent' : 'skipped', req.user.id, nowLocal(), req.params.id);
    return { ok: true };
  }));

  /* ----- 12 report builder ----- */
  app.get('/api/custom-reports', auth, role('admin', 'accountant'), wrap((req) => ({
    metrics: Object.fromEntries(Object.entries(METRICS).map(([k, m]) => [k, { label: m.label, groups: groupsFor(k), money: !!m.money }])), groups: GROUP_LABELS,
    saved: db.prepare('SELECT * FROM saved_reports WHERE clinic_id=? ORDER BY id DESC').all(req.user.clinic_id).map((r) => ({ ...r, config: json(r.config, {}) })),
  })));
  app.post('/api/custom-reports/run', auth, role('admin', 'accountant'), wrap((req) => {
    try { return runReport(req.user.clinic_id, req.body || {}); } catch (e) { throw new HttpError(400, e.message); }
  }));
  app.post('/api/custom-reports', auth, role('admin', 'accountant'), wrap((req) => {
    const name = String((req.body && req.body.name) || '').trim().slice(0, 80);
    if (!name) throw new HttpError(400, 'اكتب اسم التقرير');
    const c = req.body.config || {};
    if (!METRICS[c.metric]) throw new HttpError(400, 'اختار المقياس');
    const config = { metric: c.metric, group: String(c.group || 'none'), period: String(c.period || '30'), chart: ['bar', 'line', 'table', 'donut'].includes(c.chart) ? c.chart : 'bar', doctor_id: Number(c.doctor_id) || null };
    const info = db.prepare('INSERT INTO saved_reports (clinic_id,user_id,name,config) VALUES (?,?,?,?)').run(req.user.clinic_id, req.user.id, name, JSON.stringify(config));
    return { id: info.lastInsertRowid };
  }));
  app.delete('/api/custom-reports/:id', auth, role('admin', 'accountant'), wrap((req) => {
    own('saved_reports', req.params.id, req.user.clinic_id);
    db.prepare('DELETE FROM saved_reports WHERE id=?').run(req.params.id);
    return { ok: true };
  }));

  /* ----- 13 promo codes ----- */
  app.get('/api/promos', auth, wrap((req) => ({
    seasons: SEASONS,
    promos: db.prepare(`SELECT pc.*, (SELECT COALESCE(SUM(amount),0) FROM promo_uses u WHERE u.promo_id=pc.id) given,
      (SELECT COALESCE(SUM(i.subtotal - i.discount),0) FROM promo_uses u JOIN invoices i ON i.id=u.invoice_id WHERE u.promo_id=pc.id AND i.status<>'void') revenue
      FROM promo_codes pc WHERE pc.clinic_id=? ORDER BY pc.active DESC, pc.id DESC`).all(req.user.clinic_id).map((p) => ({ ...p, services: json(p.services, null) })),
  })));
  const cleanPromo = (b) => {
    const code = String(b.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20);
    if (code.length < 3) throw new HttpError(400, 'الكود 3 حروف أو أرقام إنجليزي على الأقل');
    const name = String(b.name || '').trim().slice(0, 60) || code;
    const kind = b.kind === 'amount' ? 'amount' : 'pct';
    const value = Number(b.value);
    if (!(value > 0) || (kind === 'pct' && value > 100)) throw new HttpError(400, 'قيمة الخصم غير صحيحة');
    const starts = isDate(b.starts) ? b.starts : null, ends = isDate(b.ends) ? b.ends : null;
    if (starts && ends && starts > ends) throw new HttpError(400, 'تاريخ النهاية قبل البداية');
    const services = Array.isArray(b.services) && b.services.length ? JSON.stringify(b.services.map(Number).filter(Boolean).slice(0, 50)) : null;
    return { code, name, kind, value, max_amount: Number(b.max_amount) > 0 ? Number(b.max_amount) : null, min_total: Number(b.min_total) > 0 ? Number(b.min_total) : null, starts, ends,
      max_uses: Number(b.max_uses) > 0 ? Math.round(Number(b.max_uses)) : null, services, new_only: b.new_only ? 1 : 0, active: b.active === false || b.active === 0 ? 0 : 1, season: SEASONS[b.season] ? b.season : null };
  };
  const promoCols = ['code', 'name', 'kind', 'value', 'max_amount', 'min_total', 'starts', 'ends', 'max_uses', 'services', 'new_only', 'active', 'season'];
  app.post('/api/promos', auth, role('admin'), wrap((req) => {
    const x = cleanPromo(req.body || {});
    if (db.prepare('SELECT 1 FROM promo_codes WHERE clinic_id=? AND code=?').get(req.user.clinic_id, x.code)) throw new HttpError(409, 'الكود موجود قبل كده');
    const info = db.prepare(`INSERT INTO promo_codes (clinic_id,${promoCols.join(',')}) VALUES (?${',?'.repeat(promoCols.length)})`).run(req.user.clinic_id, ...promoCols.map((k) => x[k]));
    audit(req, 'create', 'promo', info.lastInsertRowid);
    return { id: info.lastInsertRowid };
  }));
  app.put('/api/promos/:id', auth, role('admin'), wrap((req) => {
    own('promo_codes', req.params.id, req.user.clinic_id);
    const x = cleanPromo(req.body || {});
    if (db.prepare('SELECT 1 FROM promo_codes WHERE clinic_id=? AND code=? AND id<>?').get(req.user.clinic_id, x.code, req.params.id)) throw new HttpError(409, 'الكود موجود قبل كده');
    db.prepare(`UPDATE promo_codes SET ${promoCols.map((k) => k + '=?').join(',')} WHERE id=?`).run(...promoCols.map((k) => x[k]), req.params.id);
    return { ok: true };
  }));
  app.post('/api/promos/check', auth, wrap((req) => {
    try { return promoDiscount(req.user.clinic_id, req.body.code, req.body.patient_id, req.body.items); } catch (e) { throw new HttpError(e.status || 400, e.message); }
  }));

  /* ----- 14 tasks and notes ----- */
  app.get('/api/tasks', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const scope = req.query.scope || 'mine';
    let where = 'WHERE t.clinic_id=?';
    const args = [cid];
    if (scope === 'mine') { where += ' AND (t.assignee_id=? OR (t.assignee_id IS NULL AND t.created_by=?))'; args.push(req.user.id, req.user.id); }
    if (scope === 'unassigned') where += ' AND t.assignee_id IS NULL';
    if (req.query.patient_id) { where += ' AND t.patient_id=?'; args.push(Number(req.query.patient_id)); }
    where += req.query.status === 'done' ? " AND t.status='done' AND t.done_at >= datetime('now','-14 days')" : " AND t.status='open'";
    return db.prepare(`SELECT t.*, p.name patient, a.name assignee, c.name creator FROM tasks t LEFT JOIN patients p ON p.id=t.patient_id LEFT JOIN users a ON a.id=t.assignee_id LEFT JOIN users c ON c.id=t.created_by
      ${where} ORDER BY t.status, CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date, t.priority='high' DESC, t.id DESC LIMIT 200`).all(...args);
  }));
  app.get('/api/tasks/summary', auth, wrap((req) => {
    const r = db.prepare("SELECT COUNT(*) open, SUM(due_date < ?) late, SUM(due_date = ?) today FROM tasks WHERE clinic_id=? AND status='open' AND (assignee_id=? OR (assignee_id IS NULL AND created_by=?))").get(today(), today(), req.user.clinic_id, req.user.id, req.user.id);
    return { open: r.open || 0, late: r.late || 0, today: r.today || 0 };
  }));
  const cleanTask = (cid, b) => {
    const title = String(b.title || '').trim().slice(0, 160);
    if (!title) throw new HttpError(400, 'اكتب المهمة');
    if (b.patient_id && !patientIn(cid, b.patient_id)) throw new HttpError(400, 'المريض غير موجود');
    if (b.assignee_id && !userIn(cid, b.assignee_id)) throw new HttpError(400, 'الموظف غير موجود');
    return { title, notes: String(b.notes || '').slice(0, 1000) || null, patient_id: Number(b.patient_id) || null, assignee_id: Number(b.assignee_id) || null, due_date: isDate(b.due_date) ? b.due_date : null, priority: b.priority === 'high' ? 'high' : 'normal' };
  };
  const notify = (cid, from, to, body, patientId) => { if (to && to !== from) db.prepare('INSERT INTO staff_msgs (clinic_id, from_id, to_id, body, patient_id) VALUES (?,?,?,?,?)').run(cid, from, to, body, patientId || null); };
  app.post('/api/tasks', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const x = cleanTask(cid, req.body || {});
    const info = db.prepare('INSERT INTO tasks (clinic_id,title,notes,patient_id,assignee_id,created_by,due_date,priority) VALUES (?,?,?,?,?,?,?,?)').run(cid, x.title, x.notes, x.patient_id, x.assignee_id, req.user.id, x.due_date, x.priority);
    notify(cid, req.user.id, x.assignee_id, `📌 مهمة جديدة: ${x.title}`, x.patient_id);
    return { id: info.lastInsertRowid };
  }));
  app.put('/api/tasks/:id', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const t = own('tasks', req.params.id, cid);
    if (req.body.status) {
      const done = req.body.status === 'done';
      db.prepare('UPDATE tasks SET status=?, done_at=? WHERE id=?').run(done ? 'done' : 'open', done ? nowLocal() : null, t.id);
      if (done && t.created_by && t.created_by !== req.user.id) notify(cid, req.user.id, t.created_by, `✅ خلصت: ${t.title}`, t.patient_id);
      return { ok: true };
    }
    const x = cleanTask(cid, req.body);
    db.prepare('UPDATE tasks SET title=?,notes=?,patient_id=?,assignee_id=?,due_date=?,priority=? WHERE id=?').run(x.title, x.notes, x.patient_id, x.assignee_id, x.due_date, x.priority, t.id);
    if (x.assignee_id && x.assignee_id !== t.assignee_id) notify(cid, req.user.id, x.assignee_id, `📌 اتحولتلك مهمة: ${x.title}`, x.patient_id);
    return { ok: true };
  }));
  app.delete('/api/tasks/:id', auth, wrap((req) => {
    const t = own('tasks', req.params.id, req.user.clinic_id);
    if (t.created_by !== req.user.id && req.user.role !== 'admin') throw new HttpError(403, 'اللي عمل المهمة أو المدير بس يقدر يمسحها');
    db.prepare('DELETE FROM tasks WHERE id=?').run(t.id);
    return { ok: true };
  }));
  app.get('/api/patients/:id/notes', auth, wrap((req) => {
    own('patients', req.params.id, req.user.clinic_id);
    return db.prepare('SELECT n.*, u.name author FROM patient_notes n JOIN users u ON u.id=n.user_id WHERE n.clinic_id=? AND n.patient_id=? ORDER BY n.pinned DESC, n.id DESC LIMIT 100').all(req.user.clinic_id, req.params.id);
  }));
  app.post('/api/patients/:id/notes', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const p = own('patients', req.params.id, cid);
    const body = String((req.body && req.body.body) || '').trim().slice(0, 1500);
    if (!body) throw new HttpError(400, 'اكتب الملاحظة');
    const info = db.prepare('INSERT INTO patient_notes (clinic_id, patient_id, user_id, body, pinned) VALUES (?,?,?,?,?)').run(cid, p.id, req.user.id, body, req.body.pinned ? 1 : 0);
    for (const uid of [...new Set((req.body.mentions || []).map(Number))].slice(0, 10)) if (userIn(cid, uid)) notify(cid, req.user.id, uid, `💬 ${req.user.name} ذكرك في ملاحظة على ${p.name}: ${body.slice(0, 120)}`, p.id);
    return { id: info.lastInsertRowid };
  }));
  app.put('/api/notes/:id', auth, wrap((req) => {
    const n = own('patient_notes', req.params.id, req.user.clinic_id);
    db.prepare('UPDATE patient_notes SET pinned=? WHERE id=?').run(req.body.pinned ? 1 : 0, n.id);
    return { ok: true };
  }));
  app.delete('/api/notes/:id', auth, wrap((req) => {
    const n = own('patient_notes', req.params.id, req.user.clinic_id);
    if (n.user_id !== req.user.id && req.user.role !== 'admin') throw new HttpError(403, 'كاتب الملاحظة أو المدير بس');
    db.prepare('DELETE FROM patient_notes WHERE id=?').run(n.id);
    return { ok: true };
  }));

  /* ----- 15 quick staff messages ----- */
  const inbox = (u) => `m.clinic_id=${Number(u.clinic_id)} AND m.from_id<>${Number(u.id)} AND (m.to_id=${Number(u.id)} OR (m.to_id IS NULL AND (m.to_role IS NULL OR m.to_role='${['admin', 'doctor', 'reception', 'accountant'].includes(u.role) ? u.role : 'x'}')))`;
  app.get('/api/staff-msgs', auth, wrap((req) => {
    const since = Number(req.query.since) || 0;
    const rows = db.prepare(`SELECT m.*, f.name from_name, f.photo from_photo, t.name to_name, p.name patient, (SELECT 1 FROM staff_msg_reads r WHERE r.msg_id=m.id AND r.user_id=?) seen
      FROM staff_msgs m LEFT JOIN users f ON f.id=m.from_id LEFT JOIN users t ON t.id=m.to_id LEFT JOIN patients p ON p.id=m.patient_id
      WHERE (${inbox(req.user)} OR (m.clinic_id=? AND m.from_id=?)) AND m.id > ? AND m.created_at >= datetime('now','-3 days') ORDER BY m.id DESC LIMIT 60`).all(req.user.id, req.user.clinic_id, req.user.id, since);
    const unread = db.prepare(`SELECT COUNT(*) n FROM staff_msgs m WHERE ${inbox(req.user)} AND m.created_at >= datetime('now','-3 days') AND NOT EXISTS (SELECT 1 FROM staff_msg_reads r WHERE r.msg_id=m.id AND r.user_id=?)`).get(req.user.id).n;
    return { unread, rows: rows.map((r) => ({ ...r, mine: r.from_id === req.user.id })) };
  }));
  app.post('/api/staff-msgs', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const body = String((req.body && req.body.body) || '').trim().slice(0, 500);
    if (!body) throw new HttpError(400, 'اكتب الرسالة');
    const to = req.body.to_id ? userIn(cid, req.body.to_id) : null;
    if (req.body.to_id && !to) throw new HttpError(400, 'الموظف غير موجود');
    const toRole = !to && ['admin', 'doctor', 'reception', 'accountant'].includes(req.body.to_role) ? req.body.to_role : null;
    const info = db.prepare('INSERT INTO staff_msgs (clinic_id, from_id, to_id, to_role, body, patient_id) VALUES (?,?,?,?,?,?)').run(cid, req.user.id, to ? to.id : null, toRole, body, patientIn(cid, req.body.patient_id) ? Number(req.body.patient_id) : null);
    return { id: info.lastInsertRowid };
  }));
  app.post('/api/staff-msgs/read', auth, wrap((req) => {
    const ids = db.prepare(`SELECT m.id FROM staff_msgs m WHERE ${inbox(req.user)} AND m.created_at >= datetime('now','-3 days')`).all().map((r) => r.id);
    const ins = db.prepare('INSERT OR IGNORE INTO staff_msg_reads (msg_id, user_id) VALUES (?,?)');
    db.transaction(() => { for (const id of ids) ins.run(id, req.user.id); })();
    return { ok: true };
  }));

  /* ----- 16 survey ----- */
  app.get('/api/surveys', auth, role('admin', 'accountant', 'doctor'), wrap((req) => {
    const cid = req.user.clinic_id;
    ensureQuestions(cid);
    const from = isDate(req.query.from) ? req.query.from : addDays(today(), -89);
    const qs = db.prepare('SELECT * FROM survey_questions WHERE clinic_id=? ORDER BY active DESC, sort, id').all(cid).map((q) => ({ ...q, options: json(q.options, null) }));
    const ans = db.prepare(`SELECT s.question_id, s.value, a.doctor_id, u.name doctor, s.created_at, p.name patient FROM survey_answers s JOIN appointments a ON a.id=s.appointment_id JOIN users u ON u.id=a.doctor_id JOIN patients p ON p.id=a.patient_id
      WHERE s.clinic_id=? AND substr(s.created_at,1,10) >= ?`).all(cid, from);
    const responses = new Set(db.prepare('SELECT DISTINCT appointment_id FROM survey_answers WHERE clinic_id=? AND substr(created_at,1,10) >= ?').all(cid, from).map((r) => r.appointment_id)).size;
    const asked = db.prepare("SELECT COUNT(*) n FROM appointments WHERE clinic_id=? AND status='done' AND rate_token IS NOT NULL AND substr(start_at,1,10) >= ?").get(cid, from).n;
    const npsOf = (vals) => { if (!vals.length) return null; const pro = vals.filter((v) => v >= 9).length, det = vals.filter((v) => v <= 6).length; return { score: Math.round(((pro - det) / vals.length) * 100), promoters: pro, passives: vals.length - pro - det, detractors: det, n: vals.length }; };
    const stats = qs.map((q) => {
      const list = ans.filter((a) => a.question_id === q.id);
      const out = { id: q.id, n: list.length };
      if (q.type === 'nps') { out.nps = npsOf(list.map((a) => Number(a.value))); const byDoc = {}; list.forEach((a) => { (byDoc[a.doctor] = byDoc[a.doctor] || []).push(Number(a.value)); }); out.byDoctor = Object.entries(byDoc).map(([d, v]) => ({ doctor: d, ...npsOf(v) })).sort((a, b) => b.score - a.score); }
      if (q.type === 'stars') { out.avg = list.length ? r2(list.reduce((s, a) => s + Number(a.value), 0) / list.length) : null; out.dist = [1, 2, 3, 4, 5].map((n) => list.filter((a) => Number(a.value) === n).length); }
      if (q.type === 'choice' || q.type === 'yesno') { const opts = q.type === 'yesno' ? ['نعم', 'لا'] : q.options || []; out.dist = opts.map((o) => ({ label: o, n: list.filter((a) => a.value === o).length })); }
      if (q.type === 'text') out.recent = list.filter((a) => a.value.trim()).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 12).map((a) => ({ text: a.value, doctor: a.doctor, patient: a.patient, at: a.created_at }));
      return out;
    });
    return { questions: qs, stats, responses, asked, from };
  }));
  const cleanQ = (b) => {
    const text = String(b.text || '').trim().slice(0, 160);
    if (!text) throw new HttpError(400, 'اكتب السؤال');
    if (!['nps', 'stars', 'choice', 'yesno', 'text'].includes(b.type)) throw new HttpError(400, 'نوع السؤال غير معروف');
    const options = b.type === 'choice' ? (Array.isArray(b.options) ? b.options : String(b.options || '').split(/[,،\n]/)).map((s) => String(s).trim()).filter(Boolean).slice(0, 8) : null;
    if (b.type === 'choice' && (!options || options.length < 2)) throw new HttpError(400, 'اكتب اختيارين على الأقل');
    return { text, type: b.type, options: options ? JSON.stringify(options) : null, sort: Number(b.sort) || 0, active: b.active === false || b.active === 0 ? 0 : 1 };
  };
  app.post('/api/surveys/questions', auth, role('admin'), wrap((req) => {
    ensureQuestions(req.user.clinic_id);
    const x = cleanQ(req.body || {});
    if (db.prepare('SELECT COUNT(*) n FROM survey_questions WHERE clinic_id=? AND active=1').get(req.user.clinic_id).n >= 10) throw new HttpError(400, 'أقصى عدد 10 أسئلة، علشان المريض يكمل الاستبيان');
    const info = db.prepare('INSERT INTO survey_questions (clinic_id,text,type,options,sort,active) VALUES (?,?,?,?,?,?)').run(req.user.clinic_id, x.text, x.type, x.options, x.sort || 99, x.active);
    return { id: info.lastInsertRowid };
  }));
  app.put('/api/surveys/questions/:id', auth, role('admin'), wrap((req) => {
    own('survey_questions', req.params.id, req.user.clinic_id);
    const x = cleanQ(req.body || {});
    db.prepare('UPDATE survey_questions SET text=?,type=?,options=?,sort=?,active=? WHERE id=?').run(x.text, x.type, x.options, x.sort, x.active, req.params.id);
    return { ok: true };
  }));
  const apptByToken = (token) => db.prepare('SELECT id, clinic_id FROM appointments WHERE rate_token=?').get(String(token || ''));
  app.get('/api/public/survey/:token', wrap((req) => {
    const a = apptByToken(req.params.token);
    if (!a) throw new HttpError(404, 'الرابط غير صحيح');
    ensureQuestions(a.clinic_id);
    const answered = !!db.prepare('SELECT 1 FROM survey_answers WHERE appointment_id=?').get(a.id);
    return { answered, questions: answered ? [] : db.prepare('SELECT id, text, type, options FROM survey_questions WHERE clinic_id=? AND active=1 ORDER BY sort, id').all(a.clinic_id).map((q) => ({ ...q, options: json(q.options, null) })) };
  }));
  app.post('/api/public/survey/:token', wrap((req) => {
    const a = apptByToken(req.params.token);
    if (!a) throw new HttpError(404, 'الرابط غير صحيح');
    if (db.prepare('SELECT 1 FROM survey_answers WHERE appointment_id=?').get(a.id)) throw new HttpError(409, 'تم استلام إجاباتك مسبقاً');
    const qs = db.prepare('SELECT * FROM survey_questions WHERE clinic_id=? AND active=1').all(a.clinic_id);
    const answers = (req.body && req.body.answers) || {};
    const ins = db.prepare('INSERT OR IGNORE INTO survey_answers (clinic_id, appointment_id, question_id, value) VALUES (?,?,?,?)');
    let n = 0;
    db.transaction(() => {
      for (const q of qs) {
        let v = answers[q.id];
        if (v === undefined || v === null || v === '') continue;
        if (q.type === 'nps') { v = Math.round(Number(v)); if (!(v >= 0 && v <= 10)) continue; }
        else if (q.type === 'stars') { v = Math.round(Number(v)); if (!(v >= 1 && v <= 5)) continue; }
        else if (q.type === 'yesno') { if (!['نعم', 'لا'].includes(v)) continue; }
        else if (q.type === 'choice') { if (!json(q.options, []).includes(v)) continue; }
        else v = String(v).slice(0, 600);
        ins.run(a.clinic_id, a.id, q.id, String(v)); n++;
      }
    })();
    return { saved: n };
  }));

  /* ----- 17 goals ----- */
  app.get('/api/goals', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : today().slice(0, 7);
    const rows = db.prepare('SELECT g.*, u.name user_name, u.photo FROM goals g LEFT JOIN users u ON u.id=g.user_id WHERE g.clinic_id=? AND g.month=? ORDER BY g.user_id IS NOT NULL, u.name, g.metric').all(cid, month);
    const visible = req.user.role === 'admin' || req.user.role === 'accountant' ? rows : rows.filter((g) => !g.user_id || g.user_id === req.user.id);
    const [y, m] = month.split('-').map(Number);
    const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const t = today();
    const dayNow = month === t.slice(0, 7) ? Number(t.slice(8, 10)) : month < t.slice(0, 7) ? daysIn : 0;
    return { month, metrics: GOAL_METRICS, dayNow, daysIn, goals: visible.map((g) => {
      const actual = r2(goalActual(cid, g.metric, month, g.user_id));
      const lower = g.metric === 'noshow';
      const pct = g.target ? Math.round(lower ? Math.min(150, (g.target / Math.max(actual, 0.1)) * 100) : (actual / g.target) * 100) : 0;
      const expected = g.metric === 'rating' || lower ? null : r2((g.target * dayNow) / daysIn);
      return { ...g, actual, pct, expected, onTrack: lower ? actual <= g.target : g.metric === 'rating' ? actual >= g.target : actual >= (expected || 0) };
    }) };
  }));
  app.put('/api/goals', auth, role('admin'), wrap((req) => {
    const cid = req.user.clinic_id;
    const month = req.body.month;
    if (!/^\d{4}-\d{2}$/.test(month || '')) throw new HttpError(400, 'الشهر غير صحيح');
    const list = (Array.isArray(req.body.goals) ? req.body.goals : []).slice(0, 60);
    db.transaction(() => {
      for (const g of list) {
        if (!GOAL_METRICS[g.metric]) continue;
        const uid = g.user_id ? (userIn(cid, g.user_id) || {}).id : null;
        if (g.user_id && !uid) continue;
        const target = Number(g.target);
        if (!(target > 0)) db.prepare('DELETE FROM goals WHERE clinic_id=? AND month=? AND metric=? AND user_id IS ?').run(cid, month, g.metric, uid);
        else if (db.prepare('SELECT 1 FROM goals WHERE clinic_id=? AND month=? AND metric=? AND user_id IS ?').get(cid, month, g.metric, uid)) db.prepare('UPDATE goals SET target=? WHERE clinic_id=? AND month=? AND metric=? AND user_id IS ?').run(target, cid, month, g.metric, uid);
        else db.prepare('INSERT INTO goals (clinic_id, month, metric, user_id, target) VALUES (?,?,?,?,?)').run(cid, month, g.metric, uid, target);
      }
    })();
    audit(req, 'update', 'goals', 0);
    return { ok: true };
  }));

  /* ----- 18 doctor's queue ----- */
  app.get('/api/queue', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const doctorId = req.query.doctor_id ? Number(req.query.doctor_id) : req.user.role === 'doctor' ? req.user.id : null;
    const t = today();
    const rows = db.prepare(`SELECT a.id, a.start_at, a.status, a.arrived_at, a.called_at, a.queue_no, a.duration_min, a.notes, a.doctor_id, u.name doctor, s.name service,
        p.id patient_id, p.name, p.gender, p.birth_date, p.allergies, p.chronic, p.file_no, p.tags,
        (SELECT v.id FROM visits v WHERE v.appointment_id=a.id) visit_id,
        (SELECT COUNT(*) FROM visits v WHERE v.patient_id=p.id) visits
      FROM appointments a JOIN patients p ON p.id=a.patient_id JOIN users u ON u.id=a.doctor_id LEFT JOIN services s ON s.id=a.service_id
      WHERE a.clinic_id=? AND substr(a.start_at,1,10)=? AND a.status NOT IN ('cancelled') ${doctorId ? 'AND a.doctor_id=?' : ''} ORDER BY a.start_at`).all(...[cid, t, doctorId].filter((x) => x !== null));
    const doneTimes = db.prepare(`SELECT AVG((julianday(v.created_at) - julianday(a.called_at)) * 1440) m FROM visits v JOIN appointments a ON a.id=v.appointment_id
      WHERE v.clinic_id=? AND a.called_at IS NOT NULL AND v.created_at > a.called_at AND substr(a.start_at,1,10) >= date(?, '-30 days') ${doctorId ? 'AND a.doctor_id=?' : ''}`).get(...[cid, t, doctorId].filter((x) => x !== null));
    return { doctor_id: doctorId, now: nowLocal(), avgMin: doneTimes && doneTimes.m ? Math.round(doneTimes.m) : null, rows: rows.map((r) => ({ ...r, tags: json(r.tags, []) })) };
  }));

  /* ----- 19 phrases ----- */
  app.get('/api/phrases', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    if (!db.prepare('SELECT 1 FROM phrases WHERE clinic_id=?').get(cid)) {
      const ins = db.prepare('INSERT INTO phrases (clinic_id, field, text) VALUES (?,?,?)');
      db.transaction(() => { for (const [f, list] of Object.entries(DEFAULT_PHRASES)) for (const t of list) ins.run(cid, f, t); })();
    }
    return { fields: PHRASE_FIELDS, phrases: db.prepare('SELECT * FROM phrases WHERE clinic_id=? AND (user_id IS NULL OR user_id=?) ORDER BY uses DESC, id').all(cid, req.user.id) };
  }));
  app.post('/api/phrases', auth, role('admin', 'doctor'), wrap((req) => {
    const text = String((req.body && req.body.text) || '').trim().slice(0, 400);
    if (!text) throw new HttpError(400, 'اكتب العبارة');
    if (!PHRASE_FIELDS[req.body.field]) throw new HttpError(400, 'اختار الخانة');
    const info = db.prepare('INSERT INTO phrases (clinic_id, user_id, field, text) VALUES (?,?,?,?)').run(req.user.clinic_id, req.body.shared && req.user.role === 'admin' ? null : req.user.id, req.body.field, text);
    return { id: info.lastInsertRowid };
  }));
  app.post('/api/phrases/:id/use', auth, wrap((req) => { db.prepare('UPDATE phrases SET uses=uses+1 WHERE id=? AND clinic_id=?').run(req.params.id, req.user.clinic_id); return { ok: true }; }));
  app.delete('/api/phrases/:id', auth, role('admin', 'doctor'), wrap((req) => {
    const p = own('phrases', req.params.id, req.user.clinic_id);
    if (p.user_id !== req.user.id && req.user.role !== 'admin') throw new HttpError(403, 'العبارة دي مشتركة، المدير بس يقدر يمسحها');
    db.prepare('DELETE FROM phrases WHERE id=?').run(p.id);
    return { ok: true };
  }));

  if (process.env.RULES_AUTO !== '0') { setTimeout(runAll, 15000).unref(); setInterval(runAll, 10 * 60 * 1000).unref(); }
  return { promoDiscount, usePromo, runAll, runRule, runReport, ensureQuestions };
};
