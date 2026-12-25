// Clinic documents: prescription, sick leave, medical report, referral letter, attendance note, fitness certificate,
// lab request, payment receipt, statement of account and free documents. Each one is filled from a template the clinic
// can edit, gets its own number, stays editable (every save keeps the previous version), and has a secret public link
// with a QR code so a patient can download it and anyone can check it is genuine.
// Also here: correcting or cancelling a tax invoice through a credit note, as ZATCA requires.
const crypto = require('crypto');
const QRCode = require('qrcode');
const db = require('./db');
const { chainInvoice } = require('./einvoice');
const { sanitizeHtml, escHtml: esc } = require('./sanitize');

const token = () => crypto.randomBytes(18).toString('base64url');

const KINDS = {
  rx: { title: 'وصفة طبية', prefix: 'RX', visit: true },
  leave: { title: 'تقرير إجازة مرضية', prefix: 'SL', visit: true },
  report: { title: 'تقرير طبي', prefix: 'MR', visit: true },
  referral: { title: 'خطاب تحويل', prefix: 'RF', visit: true },
  attendance: { title: 'إفادة مراجعة', prefix: 'AT', visit: true },
  fitness: { title: 'شهادة لياقة صحية', prefix: 'FC', visit: true },
  labreq: { title: 'طلب تحاليل وأشعة', prefix: 'LR', visit: true },
  receipt: { title: 'سند قبض', prefix: 'RC' },
  statement: { title: 'كشف حساب', prefix: 'ST' },
  custom: { title: 'مستند', prefix: 'DC' },
};

const PATIENT_BOX = '<p>{بيانات_المريض}</p>';
const DEFAULTS = {
  rx: `${PATIENT_BOX}<p><b>التشخيص:</b> {التشخيص} {رمز_التشخيص}</p><h2 style="font-size: 26px">℞</h2><p>{جدول_الأدوية}</p><p><b>التعليمات:</b> {الخطة}</p><p><b>موعد المراجعة:</b> {موعد_المراجعة}</p>`,
  leave: `${PATIENT_BOX}<p style="line-height: 2.2">نفيد بأن المريض/ة <b>{اسم_المريض}</b> هوية رقم {رقم_الهوية} راجع/ت العيادة بتاريخ {تاريخ_الزيارة}، وبعد الكشف الطبي تبيّن أنه/أنها يعاني/تعاني من <b>{التشخيص}</b>، ونوصي بمنحه/ـا إجازة مرضية لمدة <b>{أيام_الإجازة}</b> يوم، من {من_تاريخ} إلى {إلى_تاريخ}.</p><p><small>يمكن التحقق من صحة هذا التقرير بمسح الرمز المطبوع عليه. لا يغني عن الإجازة المسجلة في منصة صحتي عند اشتراط جهة العمل لذلك.</small></p>`,
  report: `${PATIENT_BOX}<h3>الشكوى</h3><p>{الشكوى}</p><h3>القصة المرضية</h3><p>{القصة_المرضية}</p><h3>الفحص السريري</h3><p>{الفحص}</p><p>{العلامات_الحيوية}</p><h3>التشخيص</h3><p>{التشخيص} {رمز_التشخيص}</p><h3>الخطة العلاجية</h3><p>{الخطة}</p><p>{جدول_الأدوية}</p><p>صدر هذا التقرير بناءً على طلب المريض دون أدنى مسؤولية على العيادة تجاه الغير.</p>`,
  referral: `${PATIENT_BOX}<p>الزميل الفاضل / قسم ............................ المحترم</p><p>تحية طيبة وبعد،</p><p style="line-height: 2">نحيل إليكم المريض/ة <b>{اسم_المريض}</b> ({العمر}) لاستكمال التقييم والعلاج.</p><p><b>الشكوى:</b> {الشكوى}</p><p><b>التشخيص المبدئي:</b> {التشخيص}</p><p><b>العلامات الحيوية:</b> {العلامات_الحيوية}</p><p><b>الأدوية الحالية:</b></p><p>{جدول_الأدوية}</p><p><b>سبب التحويل:</b> ............................................</p><p>شاكرين تعاونكم.</p>`,
  attendance: `${PATIENT_BOX}<p style="line-height: 2.2">تفيد العيادة بأن <b>{اسم_المريض}</b> هوية رقم {رقم_الهوية} حضر/ت إلى العيادة بتاريخ {تاريخ_الزيارة} لغرض المراجعة الطبية، من الساعة {وقت_الحضور} حتى الساعة {وقت_الانصراف}.</p><p>أعطيت له/ـا هذه الإفادة بناءً على طلبه/ـا دون أدنى مسؤولية على العيادة تجاه الغير.</p>`,
  fitness: `${PATIENT_BOX}<p style="line-height: 2.2">بعد إجراء الكشف الطبي على <b>{اسم_المريض}</b> هوية رقم {رقم_الهوية} بتاريخ {تاريخ_الزيارة}، تبيّن أنه/أنها <b>لائق/ة صحياً</b> ولا يعاني/تعاني من أمراض معدية ظاهرة تمنعه/ـا من العمل.</p><p>{العلامات_الحيوية}</p><p>فصيلة الدم: {فصيلة_الدم}</p>`,
  labreq: `${PATIENT_BOX}<p><b>التشخيص المبدئي:</b> {التشخيص}</p><h3>الفحوصات المطلوبة</h3><p>{قائمة_الفحوصات}</p><p><b>ملاحظات:</b> </p>`,
  receipt: `<p style="line-height: 2.4">استلمنا من السيد/ة <b>{اسم_المريض}</b> ملف رقم {رقم_الملف} مبلغاً وقدره <b>{المبلغ} {العملة}</b> ({المبلغ_كتابة}) عن طريق <b>{طريقة_الدفع}</b>، وذلك عن الفاتورة رقم <b>{رقم_الفاتورة}</b> بتاريخ {تاريخ_الفاتورة}.</p><p>المتبقي على الفاتورة: {المتبقي} ريال</p><p>المستلم: {المستخدم}</p>`,
  statement: `${PATIENT_BOX}<p>كشف حساب المريض حتى تاريخ {التاريخ}.</p><p>{جدول_كشف_الحساب}</p>`,
  custom: `${PATIENT_BOX}<p>اكتب نص المستند هنا.</p>`,
};

/* ---------- small helpers ---------- */
const country = require('./country');
// UTC 'YYYY-MM-DD HH:MM:SS' to the clinic's local time (Riyadh or Cairo, from the request's clinic).
const riyadh = (utc) => (utc ? country.nowIn(country.of(country.current()).tz, new Date(utc.replace(' ', 'T') + 'Z').getTime()).slice(0, 16) : '');
const EGP = () => country.current() === 'EG';
const fmtDate = (d) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '');
const hijri = (d) => { try { return new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d.slice(0, 10) + 'T12:00:00Z')); } catch { return ''; } };
const addDaysIso = (d, n) => new Date(new Date(d.slice(0, 10) + 'T12:00:00Z').getTime() + n * 864e5).toISOString().slice(0, 10);
const ageOf = (b) => (b ? Math.floor((Date.now() - new Date(b)) / 31557600000) + ' سنة' : '');
const money2 = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Amount in Arabic words, as written on Saudi receipts.
const ONES = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const HUNDREDS = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
function below1000(n) {
  const parts = [];
  if (n >= 100) parts.push(HUNDREDS[Math.floor(n / 100)]);
  const r = n % 100;
  if (r) parts.push(r < 20 ? ONES[r] : (r % 10 ? ONES[r % 10] + ' و' : '') + TENS[Math.floor(r / 10)]);
  return parts.join(' و');
}
function scale(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return below1000(n) + ' ' + few;
  return below1000(n) + ' ' + many;
}
function tafqit(amount) {
  const a = Math.round(Number(amount || 0) * 100);
  let n = Math.floor(a / 100);
  const h = a % 100;
  if (!n && !h) return EGP() ? 'صفر جنيه' : 'صفر ريال';
  const parts = [];
  const m = Math.floor(n / 1e6); n %= 1e6;
  const t = Math.floor(n / 1000); n %= 1000;
  if (m) parts.push(scale(m, 'مليون', 'مليونان', 'ملايين', 'مليون'));
  if (t) parts.push(scale(t, 'ألف', 'ألفان', 'آلاف', 'ألف'));
  if (n) parts.push(below1000(n));
  let out = parts.length ? parts.join(' و') + (EGP() ? ' جنيه' : ' ريال') : '';
  if (h) out += (out ? ' و' : '') + below1000(h) + (EGP() ? ' قرش' : ' هللة');
  return out + ' فقط لا غير';
}

const table = (head, rows) => `<table><thead><tr>${head.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;

/* ---------- filling a template ---------- */
function context(cid, { patientId, visitId, invoiceId, userName }) {
  const clinic = db.prepare('SELECT name FROM clinics WHERE id=?').get(cid);
  const p = patientId ? db.prepare('SELECT * FROM patients WHERE id=? AND clinic_id=?').get(patientId, cid) : null;
  const v = visitId ? db.prepare('SELECT v.*, u.name doctor_name, u.specialty FROM visits v JOIN users u ON u.id=v.doctor_id WHERE v.id=? AND v.clinic_id=?').get(visitId, cid) : null;
  const today = riyadh(new Date().toISOString().slice(0, 19).replace('T', ' ')).slice(0, 10);
  const ctx = { 'العملة': EGP() ? 'جنيه' : 'ريال', 'اسم_العيادة': clinic.name, 'التاريخ': fmtDate(today), 'التاريخ_الهجري': hijri(today), 'المستخدم': userName || '' };
  const blocks = {};
  if (p) {
    Object.assign(ctx, { 'اسم_المريض': p.name, 'رقم_الملف': String(p.file_no), 'رقم_الهوية': p.national_id || '', 'العمر': ageOf(p.birth_date), 'الجنس': p.gender || '',
      'الجنسية': p.nationality || '', 'الجوال': p.phone || '', 'فصيلة_الدم': p.blood_type || '', 'الحساسية': p.allergies || 'لا يوجد' });
    blocks['بيانات_المريض'] = `<table class="pt"><tbody><tr><td><b>المريض:</b> ${esc(p.name)}</td><td><b>رقم الملف:</b> ${esc(p.file_no)}</td><td><b>الهوية:</b> ${esc(p.national_id || '-')}</td></tr>`
      + `<tr><td><b>العمر:</b> ${esc(ageOf(p.birth_date) || '-')}</td><td><b>الجنس:</b> ${esc(p.gender || '-')}</td><td><b>الجنسية:</b> ${esc(p.nationality || '-')}</td></tr></tbody></table>`;
  }
  if (v) {
    const date = riyadh(v.created_at);
    const days = Number(v.sick_leave_days) || 0;
    const rx = db.prepare('SELECT * FROM prescriptions WHERE visit_id=?').all(v.id);
    const orders = db.prepare('SELECT kind, name FROM orders WHERE visit_id=?').all(v.id);
    const vitals = [['الضغط', v.bp], ['النبض', v.pulse], ['الحرارة', v.temp], ['الوزن', v.weight], ['الطول', v.height], ['تشبع الأكسجين', v.spo2]].filter((x) => x[1]);
    Object.assign(ctx, { 'تاريخ_الزيارة': fmtDate(date), 'وقت_الحضور': date.slice(11, 16), 'وقت_الانصراف': riyadh(new Date(new Date(v.created_at.replace(' ', 'T') + 'Z').getTime() + 30 * 60e3).toISOString().slice(0, 19).replace('T', ' ')).slice(11, 16),
      'التشخيص': v.diagnosis || '', 'رمز_التشخيص': v.icd10 ? `(${v.icd10})` : '', 'الشكوى': v.complaint || '', 'القصة_المرضية': v.history || '', 'الفحص': v.exam || '', 'الخطة': v.plan || '',
      'موعد_المراجعة': v.followup_date ? fmtDate(v.followup_date) : 'عند الحاجة', 'أيام_الإجازة': days ? String(days) : '....', 'من_تاريخ': fmtDate(date), 'إلى_تاريخ': days ? fmtDate(addDaysIso(date, days - 1)) : '....',
      'اسم_الطبيب': v.doctor_name, 'تخصص_الطبيب': v.specialty || '' });
    blocks['جدول_الأدوية'] = rx.length ? table(['الدواء', 'الجرعة', 'عدد المرات', 'المدة'], rx.map((r) => `<tr><td><b>${esc(r.drug)}</b>${r.notes ? `<br><small>${esc(r.notes)}</small>` : ''}</td><td>${esc(r.dose)}</td><td>${esc(r.frequency)}</td><td>${esc(r.duration)}</td></tr>`)) : 'لا توجد أدوية';
    blocks['العلامات_الحيوية'] = vitals.length ? vitals.map(([k, val]) => `${k}: <b>${esc(val)}</b>`).join(' &nbsp;·&nbsp; ') : '';
    blocks['قائمة_الفحوصات'] = orders.length ? `<ol>${orders.map((o) => `<li>${esc(o.name)} <small>(${o.kind === 'rad' ? 'أشعة' : 'تحليل'})</small></li>`).join('')}</ol>` : '<ol><li>&nbsp;</li></ol>';
  }
  if (invoiceId) {
    const inv = db.prepare('SELECT * FROM invoices WHERE id=? AND clinic_id=?').get(invoiceId, cid);
    if (inv) Object.assign(ctx, { 'رقم_الفاتورة': inv.invoice_no, 'تاريخ_الفاتورة': fmtDate(inv.issued_at), 'طريقة_الدفع': inv.pay_method || 'نقدي',
      'المبلغ': money2(inv.paid), 'المبلغ_كتابة': tafqit(inv.paid), 'المتبقي': money2(inv.patient_share - inv.paid) });
  }
  if (p) {
    const invs = db.prepare("SELECT invoice_no, issued_at, patient_share, paid FROM invoices WHERE patient_id=? AND status<>'void' ORDER BY issued_at").all(p.id);
    let bal = 0;
    const rows = invs.map((i) => { bal += i.patient_share - i.paid; return `<tr><td>${esc(i.invoice_no)}</td><td>${fmtDate(i.issued_at)}</td><td>${money2(i.patient_share)}</td><td>${money2(i.paid)}</td><td>${money2(bal)}</td></tr>`; });
    const tot = invs.reduce((s, i) => [s[0] + i.patient_share, s[1] + i.paid], [0, 0]);
    blocks['جدول_كشف_الحساب'] = invs.length ? table(['الفاتورة', 'التاريخ', 'المطلوب', 'المدفوع', 'الرصيد'], [...rows,
      `<tr><td colspan="2"><b>الإجمالي</b></td><td><b>${money2(tot[0])}</b></td><td><b>${money2(tot[1])}</b></td><td><b>${money2(tot[0] - tot[1])}</b></td></tr>`]) : 'لا توجد فواتير';
  }
  return { ctx, blocks, visit: v, patient: p };
}
// Every placeholder a template can use; one with no value for this document (no visit, say) becomes empty.
const PLACEHOLDERS = ['اسم_المريض', 'رقم_الملف', 'رقم_الهوية', 'العمر', 'الجنس', 'الجنسية', 'الجوال', 'فصيلة_الدم', 'الحساسية', 'بيانات_المريض',
  'تاريخ_الزيارة', 'وقت_الحضور', 'وقت_الانصراف', 'التشخيص', 'رمز_التشخيص', 'الشكوى', 'القصة_المرضية', 'الفحص', 'العلامات_الحيوية', 'الخطة', 'جدول_الأدوية', 'قائمة_الفحوصات',
  'موعد_المراجعة', 'أيام_الإجازة', 'من_تاريخ', 'إلى_تاريخ', 'اسم_الطبيب', 'تخصص_الطبيب', 'رقم_الفاتورة', 'تاريخ_الفاتورة', 'طريقة_الدفع', 'المبلغ', 'المبلغ_كتابة', 'المتبقي',
  'جدول_كشف_الحساب', 'اسم_العيادة', 'التاريخ', 'التاريخ_الهجري', 'المستخدم'];
function fill(body, { ctx, blocks }) {
  return body.replace(/\{([\u0600-\u06FF_]+)\}/g, (m, k) => (blocks[k] !== undefined ? blocks[k] : ctx[k] !== undefined ? esc(ctx[k]) : PLACEHOLDERS.includes(k) ? '' : m));
}

module.exports = function docs(app, h) {
  const { auth, role, wrap, HttpError, audit, nowLocal, round2, issueInvoice, zatcaQr } = h;
  const own = (tbl, id, cid, msg = 'غير موجود') => {
    const row = db.prepare(`SELECT * FROM ${tbl} WHERE id=? AND clinic_id=?`).get(id, cid);
    if (!row) throw new HttpError(404, msg);
    return row;
  };
  const template = (cid, kind) => db.prepare('SELECT title, body FROM doc_templates WHERE clinic_id=? AND kind=?').get(cid, kind) || { title: KINDS[kind].title, body: DEFAULTS[kind], builtin: true };
  const nextNo = (cid, prefix) => {
    const year = nowLocal().slice(0, 4);
    const n = db.prepare('SELECT COUNT(*) n FROM documents WHERE clinic_id=? AND doc_no LIKE ?').get(cid, `${prefix}-${year}-%`).n + 1;
    return `${prefix}-${year}-${String(n).padStart(5, '0')}`;
  };
  const origin = (req) => `${req.protocol}://${req.get('host')}`;
  const letterhead = (cid) => db.prepare('SELECT name, name_en, phone, city, address, district, license_number, vat_number, cr_number, logo, doc_color, doc_header, doc_footer, doc_qr FROM clinics WHERE id=?').get(cid);
  const doctorOf = (id) => (id ? db.prepare('SELECT id, name, specialty, license_no, stamp FROM users WHERE id=?').get(id) : null);
  const full = async (req, d) => {
    const patient = d.patient_id ? db.prepare('SELECT id, name, file_no, phone, national_id FROM patients WHERE id=?').get(d.patient_id) : null;
    const url = origin(req) + '/d/' + d.token;
    return { ...d, patient, doctor: doctorOf(d.doctor_id), clinic: letterhead(d.clinic_id), url, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }),
      versions: db.prepare('SELECT COUNT(*) n FROM doc_versions WHERE doc_id=?').get(d.id).n };
  };

  /* ---------- templates ---------- */
  app.get('/api/doc-templates', auth, wrap((req) => Object.entries(KINDS).map(([kind, k]) => ({ kind, visit: !!k.visit, ...template(req.user.clinic_id, kind) }))));
  app.put('/api/doc-templates/:kind', auth, role('admin', 'doctor'), wrap((req) => {
    if (!KINDS[req.params.kind]) throw new HttpError(404, 'نوع غير معروف');
    const title = String(req.body?.title || KINDS[req.params.kind].title).slice(0, 80), body = sanitizeHtml(req.body?.body);
    if (!body.trim()) throw new HttpError(400, 'نص القالب فارغ');
    db.prepare(`INSERT INTO doc_templates (clinic_id,kind,title,body) VALUES (?,?,?,?) ON CONFLICT(clinic_id,kind) DO UPDATE SET title=excluded.title, body=excluded.body, updated_at=datetime('now','+3 hours')`)
      .run(req.user.clinic_id, req.params.kind, title, body);
    audit(req, 'update', 'doc_template', 0);
    return template(req.user.clinic_id, req.params.kind);
  }));
  app.delete('/api/doc-templates/:kind', auth, role('admin', 'doctor'), wrap((req) => {
    db.prepare('DELETE FROM doc_templates WHERE clinic_id=? AND kind=?').run(req.user.clinic_id, req.params.kind);
    return template(req.user.clinic_id, req.params.kind);
  }));

  /* ---------- documents ---------- */
  app.get('/api/documents', auth, wrap((req) => {
    const cid = req.user.clinic_id, where = ['d.clinic_id=?'], args = [cid];
    if (req.query.patient_id) { where.push('d.patient_id=?'); args.push(req.query.patient_id); }
    if (req.query.visit_id) { where.push('d.visit_id=?'); args.push(req.query.visit_id); }
    if (req.query.invoice_id) { where.push('d.invoice_id=?'); args.push(req.query.invoice_id); }
    return db.prepare(`SELECT d.id, d.kind, d.doc_no, d.title, d.status, d.edits, d.created_at, d.updated_at, d.visit_id, d.invoice_id, d.token, p.name patient_name, p.file_no, u.name doctor_name
      FROM documents d LEFT JOIN patients p ON p.id=d.patient_id LEFT JOIN users u ON u.id=d.doctor_id WHERE ${where.join(' AND ')} ORDER BY d.id DESC LIMIT 300`).all(...args);
  }));
  app.post('/api/documents', auth, wrap((req) => {
    const cid = req.user.clinic_id, { kind, visit_id, invoice_id } = req.body || {};
    let patient_id = req.body?.patient_id;
    const k = KINDS[kind];
    if (!k) throw new HttpError(400, 'نوع المستند غير معروف');
    if (['rx', 'leave', 'report', 'referral', 'fitness', 'labreq'].includes(kind) && !['doctor', 'admin'].includes(req.user.role)) throw new HttpError(403, 'هذا المستند يصدره الطبيب');
    let visit = null, invoice = null;
    if (visit_id) { visit = own('visits', visit_id, cid, 'الزيارة غير موجودة'); patient_id = visit.patient_id; }
    if (invoice_id) { invoice = own('invoices', invoice_id, cid, 'الفاتورة غير موجودة'); patient_id = invoice.patient_id; }
    if (kind === 'receipt' && !invoice) throw new HttpError(400, 'سند القبض يصدر من الفاتورة');
    if (kind === 'receipt' && !(invoice.paid > 0)) throw new HttpError(409, 'لا يوجد مبلغ محصّل على هذه الفاتورة');
    if (!patient_id) throw new HttpError(400, 'اختر المريض');
    own('patients', patient_id, cid, 'المريض غير موجود');
    // One prescription / sick leave per visit: opening it again returns the same document.
    if (visit && ['rx', 'leave'].includes(kind) && !req.body.new) {
      const ex = db.prepare("SELECT * FROM documents WHERE visit_id=? AND kind=? AND status='active' ORDER BY id DESC").get(visit.id, kind);
      if (ex) {
        // Never edited by hand: refresh it from the visit as it is now.
        if (!ex.edits) db.prepare('UPDATE documents SET body=? WHERE id=?').run(sanitizeHtml(fill(template(cid, kind).body, context(cid, { patientId: ex.patient_id, visitId: visit.id, userName: req.user.name }))), ex.id);
        return { id: ex.id, existing: true };
      }
    }
    if (kind === 'leave' && visit && !(visit.sick_leave_days > 0) && !req.body.new) throw new HttpError(400, 'اكتب عدد أيام الإجازة في الزيارة أولاً');
    const t = template(cid, kind);
    const c = context(cid, { patientId: patient_id, visitId: visit && visit.id, invoiceId: invoice && invoice.id, userName: req.user.name });
    const doctorId = visit ? visit.doctor_id : req.user.role === 'doctor' ? req.user.id : null;
    const id = db.prepare(`INSERT INTO documents (clinic_id,patient_id,visit_id,invoice_id,kind,doc_no,title,body,doctor_id,token,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(cid, patient_id, visit ? visit.id : null, invoice ? invoice.id : null, kind, nextNo(cid, k.prefix), t.title, sanitizeHtml(fill(t.body, c)), doctorId, token(), req.user.id).lastInsertRowid;
    audit(req, 'create', 'document', id);
    return { id };
  }));
  app.get('/api/documents/:id', auth, wrap((req) => full(req, own('documents', req.params.id, req.user.clinic_id, 'المستند غير موجود'))));
  const saveVersion = (d, userId) => db.prepare('INSERT INTO doc_versions (doc_id,title,body,user_id) VALUES (?,?,?,?)').run(d.id, d.title, d.body, userId);
  app.put('/api/documents/:id', auth, wrap(async (req) => {
    const d = own('documents', req.params.id, req.user.clinic_id, 'المستند غير موجود');
    if (d.status !== 'active') throw new HttpError(409, 'المستند ملغي ولا يمكن تعديله');
    const title = String(req.body?.title || d.title).slice(0, 80), body = sanitizeHtml(req.body?.body ?? d.body);
    const doctorId = req.body?.doctor_id !== undefined ? (req.body.doctor_id ? own('users', req.body.doctor_id, req.user.clinic_id).id : null) : d.doctor_id;
    if (title === d.title && body === d.body && doctorId === d.doctor_id) return full(req, d);
    db.transaction(() => {
      saveVersion(d, req.user.id);
      db.prepare("UPDATE documents SET title=?, body=?, doctor_id=?, edits=edits+1, updated_at=datetime('now','+3 hours'), updated_by=? WHERE id=?").run(title, body, doctorId, req.user.id, d.id);
    })();
    audit(req, 'update', 'document', d.id);
    return full(req, own('documents', d.id, req.user.clinic_id));
  }));
  // Fill the template again from the visit as it is now (after the doctor changed the medicines, say).
  app.post('/api/documents/:id/regenerate', auth, wrap((req) => {
    const d = own('documents', req.params.id, req.user.clinic_id, 'المستند غير موجود');
    if (d.status !== 'active') throw new HttpError(409, 'المستند ملغي');
    const t = template(d.clinic_id, d.kind);
    const body = sanitizeHtml(fill(t.body, context(d.clinic_id, { patientId: d.patient_id, visitId: d.visit_id, invoiceId: d.invoice_id, userName: req.user.name })));
    db.transaction(() => {
      saveVersion(d, req.user.id);
      db.prepare("UPDATE documents SET title=?, body=?, edits=edits+1, updated_at=datetime('now','+3 hours'), updated_by=? WHERE id=?").run(t.title, body, req.user.id, d.id);
    })();
    return full(req, own('documents', d.id, d.clinic_id));
  }));
  app.get('/api/documents/:id/versions', auth, wrap((req) => {
    own('documents', req.params.id, req.user.clinic_id, 'المستند غير موجود');
    return db.prepare('SELECT v.id, v.title, v.saved_at, u.name user_name, length(v.body) size FROM doc_versions v LEFT JOIN users u ON u.id=v.user_id WHERE v.doc_id=? ORDER BY v.id DESC').all(req.params.id);
  }));
  app.get('/api/documents/:id/versions/:vid', auth, wrap((req) => {
    own('documents', req.params.id, req.user.clinic_id, 'المستند غير موجود');
    const v = db.prepare('SELECT * FROM doc_versions WHERE id=? AND doc_id=?').get(req.params.vid, req.params.id);
    if (!v) throw new HttpError(404, 'النسخة غير موجودة');
    return v;
  }));
  app.post('/api/documents/:id/cancel', auth, role('admin', 'doctor'), wrap((req) => {
    const d = own('documents', req.params.id, req.user.clinic_id, 'المستند غير موجود');
    db.prepare("UPDATE documents SET status='cancelled', updated_at=datetime('now','+3 hours'), updated_by=? WHERE id=?").run(req.user.id, d.id);
    audit(req, 'cancel', 'document', d.id);
    return { ok: true };
  }));
  // Public page: download the document, and check that it is genuine and not cancelled.
  app.get('/api/public/doc/:token', wrap(async (req) => {
    const d = db.prepare('SELECT * FROM documents WHERE token=?').get(String(req.params.token));
    if (!d) throw new HttpError(404, 'المستند غير موجود أو الرابط غير صحيح');
    const f = await full(req, d);
    return { kind: f.kind, doc_no: f.doc_no, title: f.title, body: f.body, status: f.status, created_at: f.created_at, updated_at: f.updated_at, edits: f.edits,
      patient: f.patient && { name: f.patient.name, file_no: f.patient.file_no }, doctor: f.doctor, clinic: f.clinic, url: f.url, qr: f.qr };
  }));

  // A doctor sets their own stamp/signature image and license number for the documents they sign.
  app.put('/api/my-stamp', auth, wrap((req) => {
    const { stamp, license_no } = req.body || {};
    if (stamp && !(typeof stamp === 'string' && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(stamp) && stamp.length < 300000)) throw new HttpError(400, 'صورة الختم غير صالحة');
    db.prepare('UPDATE users SET stamp=?, license_no=? WHERE id=?').run(stamp || null, license_no ? String(license_no).slice(0, 40) : null, req.user.id);
    return { ok: true };
  }));

  /* ---------- invoice corrections by credit note ---------- */
  function createCreditNote(cid, inv, reason, userId) {
    const year = nowLocal().slice(0, 4);
    const seq = db.prepare('SELECT COUNT(*) n FROM invoices WHERE clinic_id=? AND invoice_no LIKE ?').get(cid, `CN-${year}-%`).n + 1;
    const no = `CN-${year}-${String(seq).padStart(5, '0')}`;
    const clinic = db.prepare('SELECT * FROM clinics WHERE id=?').get(cid);
    const issuedAt = nowLocal();
    const qr = zatcaQr({ sellerName: clinic.name, vatNumber: clinic.vat_number, timestamp: issuedAt.replace(' ', 'T') + '+03:00', total: inv.total, vat: inv.vat });
    const id = db.prepare(`INSERT INTO invoices (clinic_id,invoice_no,patient_id,visit_id,issued_at,subtotal,discount,vat_rate,vat,total,insurer_id,insurance_share,patient_share,paid,pay_method,status,qr,doc_type,ref_invoice_id,credit_reason)
      VALUES (?,?,?,NULL,?,?,?,?,?,?,?,?,?,0,?, 'void',?,'credit',?,?)`)
      .run(cid, no, inv.patient_id, issuedAt, inv.subtotal, inv.discount, inv.vat_rate, inv.vat, inv.total, inv.insurer_id, inv.insurance_share, inv.patient_share, inv.pay_method, qr, inv.id, String(reason || 'تصحيح الفاتورة').slice(0, 200)).lastInsertRowid;
    const ins = db.prepare('INSERT INTO invoice_items (invoice_id,service_id,description,qty,unit_price,line_total) VALUES (?,?,?,?,?,?)');
    for (const it of db.prepare('SELECT * FROM invoice_items WHERE invoice_id=?').all(inv.id)) ins.run(id, it.service_id, it.description, it.qty, it.unit_price, it.line_total);
    db.prepare("UPDATE invoices SET status='void' WHERE id=?").run(inv.id);
    chainInvoice(id);
    return { id, invoice_no: no };
  }
  app.post('/api/invoices/:id/replace', auth, role('admin', 'accountant', 'reception'), wrap((req) => {
    const cid = req.user.clinic_id;
    const inv = own('invoices', req.params.id, cid, 'الفاتورة غير موجودة');
    if (inv.status === 'void' || inv.doc_type === 'credit') throw new HttpError(409, 'هذه الفاتورة ملغاة ولا يمكن تعديلها');
    const reason = String(req.body?.reason || '').trim();
    if (!reason) throw new HttpError(400, 'اكتب سبب التعديل');
    const out = db.transaction(() => {
      const cn = createCreditNote(cid, inv, reason, req.user.id);
      const fresh = issueInvoice(cid, { ...req.body, patient_id: inv.patient_id, visit_id: inv.visit_id, paid: inv.paid, pay_method: req.body.pay_method || inv.pay_method });
      db.prepare('UPDATE invoices SET replaces_id=? WHERE id=?').run(inv.id, fresh.id);
      db.prepare('UPDATE documents SET invoice_id=? WHERE invoice_id=? AND kind<>?').run(fresh.id, inv.id, 'receipt');
      const now = db.prepare('SELECT patient_share, paid FROM invoices WHERE id=?').get(fresh.id);
      db.prepare("UPDATE installment_plans SET status='cancelled' WHERE invoice_id=? AND status='active'").run(inv.id);
      const refund = round2(Math.max(0, inv.paid - now.patient_share));
      const plus = h.getPlus && h.getPlus();
      if (refund > 0 && req.body.refund_to_wallet && plus) plus.walletAdd(cid, inv.patient_id, 'refund', refund, { invoice_id: fresh.id, user_id: req.user.id, note: inv.invoice_no });
      return { id: fresh.id, invoice_no: fresh.invoice_no, credit_note: cn, refund, refund_to_wallet: !!(refund > 0 && req.body.refund_to_wallet) };
    })();
    audit(req, 'replace', 'invoice', inv.id);
    return out;
  }));

  return { createCreditNote, KINDS, tafqit };
};
module.exports.tafqit = tafqit;
module.exports.fill = fill;
module.exports.PLACEHOLDERS = PLACEHOLDERS;
module.exports.context = context;
module.exports.DEFAULTS = DEFAULTS;
module.exports.KINDS = KINDS;
