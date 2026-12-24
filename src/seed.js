// Demo data: one clinic with doctors, patients, appointments, visits and invoices.
const bcrypt = require('bcryptjs');
const db = require('./db');
const { computeInvoice } = require('./server');
const { zatcaQr } = require('./zatca');
const { chainInvoice } = require('./einvoice');

if (db.prepare("SELECT 1 FROM clinics WHERE slug='demo'").get()) {
  console.log('Demo clinic already exists.');
  process.exit(0);
}

const pw = bcrypt.hashSync(process.env.DEMO_PASSWORD || 'Demo@2026', 10);
const riyadh = (offsetDays = 0) => new Date(Date.now() + 3 * 3600e3 + offsetDays * 864e5).toISOString().slice(0, 10);

db.transaction(() => {
  const cid = db.prepare(`INSERT INTO clinics (slug,name,name_en,vat_number,cr_number,license_number,phone,city,address,plan,street,building_no,district,postal_code)
    VALUES ('demo','مجمع عيادات النخبة الطبي','Al Nokhba Medical Clinics','310123456700003','1010123456','MOH-10-45821','0112345678','الرياض','حي العليا، طريق الملك فهد','pro','طريق الملك فهد','7234','العليا','12214')`).run().lastInsertRowid;

  const u = db.prepare('INSERT INTO users (clinic_id,name,email,password_hash,role,specialty) VALUES (?,?,?,?,?,?)');
  u.run(cid, 'مدير العيادة', 'admin@demo.sa', pw, 'admin', null);
  const docs = [
    u.run(cid, 'د. خالد العتيبي', 'khalid@demo.sa', pw, 'doctor', 'باطنية').lastInsertRowid,
    u.run(cid, 'د. نورة الشهري', 'noura@demo.sa', pw, 'doctor', 'أطفال').lastInsertRowid,
    u.run(cid, 'د. أحمد منصور', 'ahmed@demo.sa', pw, 'doctor', 'جلدية').lastInsertRowid,
  ];
  u.run(cid, 'سارة القحطاني', 'reception@demo.sa', pw, 'reception', null);
  const photo = db.prepare('UPDATE users SET photo=? WHERE id=?');
  ['/img/av-m.jpg', '/img/av-f.jpg', '/img/av-c.jpg'].forEach((src, n) => photo.run(src, docs[n]));

  const s = db.prepare('INSERT INTO services (clinic_id,name,code,price,duration_min) VALUES (?,?,?,?,?)');
  const svcs = [
    ['كشف عام', 'CONS-GP', 200, 20], ['كشف استشاري', 'CONS-SP', 350, 30], ['مراجعة', 'FU', 0, 15],
    ['تحليل دم شامل CBC', 'LAB-CBC', 80, 10], ['تحليل سكر تراكمي HbA1c', 'LAB-A1C', 110, 10],
    ['تخطيط قلب ECG', 'ECG', 120, 15], ['جلسة ليزر', 'LSR', 450, 30], ['تطعيم أطفال', 'VAC', 150, 15],
  ].map((r) => ({ id: s.run(cid, ...r).lastInsertRowid, name: r[0], price: r[2], dur: r[3] }));

  const i = db.prepare('INSERT INTO insurers (clinic_id,name,coverage_pct,max_copay) VALUES (?,?,?,?)');
  const insurers = [
    { id: i.run(cid, 'بوبا العربية', 80, 75).lastInsertRowid, coverage_pct: 80, max_copay: 75 },
    { id: i.run(cid, 'التعاونية', 80, 100).lastInsertRowid, coverage_pct: 80, max_copay: 100 },
    { id: i.run(cid, 'ميدغلف', 85, null).lastInsertRowid, coverage_pct: 85, max_copay: null },
  ];

  const names = [
    ['محمد عبدالله الحربي', 'ذكر', 'سعودي'], ['فاطمة سعد الدوسري', 'أنثى', 'سعودي'], ['عبدالرحمن فهد المطيري', 'ذكر', 'سعودي'],
    ['ريم ناصر الغامدي', 'أنثى', 'سعودي'], ['يوسف إبراهيم حسن', 'ذكر', 'مصري'], ['منى علي الزهراني', 'أنثى', 'سعودي'],
    ['سلطان بندر العنزي', 'ذكر', 'سعودي'], ['هند محمود خليل', 'أنثى', 'أردني'], ['تركي ماجد السبيعي', 'ذكر', 'سعودي'],
    ['لمى خالد الشمري', 'أنثى', 'سعودي'], ['راجيش كومار', 'ذكر', 'هندي'], ['جواهر صالح القرني', 'أنثى', 'سعودي'],
    ['عمر طارق البلوي', 'ذكر', 'سعودي'], ['دانة فيصل العمري', 'أنثى', 'سعودي'], ['حسن أحمد سليمان', 'ذكر', 'سوداني'],
    ['شهد عبدالعزيز الرشيد', 'أنثى', 'سعودي'],
  ];
  const p = db.prepare(`INSERT INTO patients (clinic_id,file_no,name,national_id,id_type,nationality,gender,birth_date,phone,city,blood_type,allergies,chronic,insurer_id,policy_no,member_no,insurance_expiry,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now', ?))`);
  const bloods = ['O+', 'A+', 'B+', 'AB+', 'O-', 'A-'];
  const patients = names.map(([name, gender, nat], k) => {
    const saudi = nat === 'سعودي';
    const ins = k % 3 === 0 ? null : insurers[k % 3];
    const id = p.run(cid, 1001 + k, name, (saudi ? '1' : '2') + String(100000000 + k * 7919317).slice(0, 9), saudi ? 'national' : 'iqama', nat, gender,
      `${1965 + (k * 5) % 50}-${String(1 + k % 12).padStart(2, '0')}-${String(1 + (k * 3) % 27).padStart(2, '0')}`,
      '05' + String(50000000 + k * 1234567).slice(0, 8), 'الرياض', bloods[k % 6],
      k % 5 === 1 ? 'بنسلين' : null, k % 4 === 2 ? 'سكري من النوع الثاني' : k % 7 === 3 ? 'ضغط دم مرتفع' : null,
      ins?.id || null, ins ? 'POL-' + (55000 + k) : null, ins ? 'MBR-' + (880000 + k * 13) : null, ins ? (k % 5 === 1 ? riyadh(12 + k) : '2027-12-31') : null, k < 2 ? '-1 minutes' : `-${k * 3} days`).lastInsertRowid;
    return { id, nationality: nat, insurer: ins };
  });

  const clinic = db.prepare('SELECT * FROM clinics WHERE id=?').get(cid);
  const a = db.prepare(`INSERT INTO appointments (clinic_id,patient_id,doctor_id,service_id,start_at,duration_min,status,source) VALUES (?,?,?,?,?,?,?,?)`);
  const v = db.prepare(`INSERT INTO visits (clinic_id,patient_id,doctor_id,appointment_id,complaint,exam,diagnosis,icd10,plan,bp,pulse,temp,weight,height,spo2,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const rx = db.prepare('INSERT INTO prescriptions (visit_id,drug,dose,frequency,duration) VALUES (?,?,?,?,?)');
  const inv = db.prepare(`INSERT INTO invoices (clinic_id,invoice_no,patient_id,visit_id,issued_at,subtotal,discount,vat_rate,vat,total,insurer_id,insurance_share,patient_share,paid,pay_method,claim_status,status,qr)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const item = db.prepare('INSERT INTO invoice_items (invoice_id,service_id,description,qty,unit_price,line_total) VALUES (?,?,?,?,?,?)');

  const cases = [
    ['كحة وارتفاع حرارة منذ 3 أيام', 'احتقان بالحلق، الصدر سليم', 'التهاب الجهاز التنفسي العلوي', 'J06.9', 'راحة وسوائل ومراجعة بعد أسبوع', [['باراسيتامول 500mg', 'قرص', '3 مرات يومياً', '5 أيام'], ['أموكسيسيلين 500mg', 'كبسولة', 'كل 8 ساعات', '7 أيام']]],
    ['متابعة السكري', 'الحالة العامة جيدة', 'داء السكري من النوع الثاني', 'E11.9', 'تحليل تراكمي ومتابعة الحمية', [['ميتفورمين 850mg', 'قرص', 'مرتين يومياً', '3 أشهر']]],
    ['صداع متكرر', 'الفحص العصبي طبيعي', 'صداع توتري', 'G44.2', 'تنظيم النوم وتقليل المنبهات', [['إيبوبروفين 400mg', 'قرص', 'عند اللزوم', '10 أيام']]],
    ['طفح جلدي وحكة', 'بقع حمراء على الساعدين', 'التهاب الجلد التأتبي', 'L20.9', 'مرطبات وتجنب المهيجات', [['هيدروكورتيزون 1% كريم', 'دهان', 'مرتين يومياً', '7 أيام']]],
    ['ألم في المعدة', 'ألم خفيف في أعلى البطن', 'التهاب المعدة', 'K29.7', 'تجنب الأطعمة الحارة', [['أوميبرازول 20mg', 'كبسولة', 'مرة قبل الإفطار', '14 يوم']]],
  ];
  const statusesToday = ['done', 'done', 'done', 'in_visit', 'arrived', 'arrived', 'confirmed', 'confirmed', 'booked', 'booked', 'booked', 'no_show'];
  let invSeq = 0;
  const year = riyadh().slice(0, 4);

  function addVisit(apptId, pt, doc, day, time, k) {
    const c = cases[k % cases.length];
    const at = `${day} ${time}:00`;
    const vid = v.run(cid, pt.id, doc, apptId, c[0], c[1], c[2], c[3], c[4], `${115 + k % 20}/${75 + k % 10}`, 70 + k % 15, '36.' + (6 + k % 4), 60 + k % 30, 160 + k % 20, 97 + k % 3, at).lastInsertRowid;
    for (const r of c[5]) rx.run(vid, ...r);
    const svc = svcs[k % 2];
    const extra = k % 3 === 0 ? svcs[3] : null;
    const items = [{ service: svc, qty: 1, unit_price: svc.price }];
    if (extra) items.push({ service: extra, qty: 1, unit_price: extra.price });
    const calc = computeInvoice(clinic, pt, pt.insurer, items, 0);
    const no = `INV-${year}-${String(++invSeq).padStart(5, '0')}`;
    const qr = zatcaQr({ sellerName: clinic.name, vatNumber: clinic.vat_number, timestamp: at.replace(' ', 'T') + '+03:00', total: calc.total, vat: calc.vat });
    const unpaid = k % 6 === 5;
    const iid = inv.run(cid, no, pt.id, vid, at, calc.subtotal, 0, calc.vatRate, calc.vat, calc.total, pt.insurer?.id || null, calc.insuranceShare, calc.patientShare,
      unpaid ? 0 : calc.patientShare, unpaid ? null : (k % 2 ? 'مدى' : 'نقدي'), pt.insurer ? (k % 4 === 0 ? 'approved' : 'pending') : null, unpaid ? 'issued' : 'paid', qr).lastInsertRowid;
    for (const it of items) item.run(iid, it.service.id, it.service.name, 1, it.unit_price, it.unit_price);
    chainInvoice(iid);
    if (k % 3 === 0) {
      const done = day < riyadh(-1);
      const lab = labs[k % labs.length];
      order.run(cid, pt.id, vid, doc, lab[0], lab[1], done ? 'done' : 'ordered', done ? lab[2] : null, done && k % 6 === 0 ? 1 : 0, at, done ? at : null);
    }
    if (k % 4 === 1) db.prepare('UPDATE visits SET followup_date=? WHERE id=?').run(riyadh(-2 + (k % 8)), vid);
  }
  const order = db.prepare('INSERT INTO orders (clinic_id,patient_id,visit_id,doctor_id,kind,name,status,result,abnormal,created_at,result_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  const labs = [['lab', 'صورة دم كاملة CBC', 'Hb 13.8 · WBC 6.9 · PLT 255'], ['lab', 'سكر تراكمي HbA1c', 'HbA1c 7.4%'], ['rad', 'أشعة سينية للصدر', 'لا توجد ارتشاحات، القلب بحجم طبيعي'], ['lab', 'فيتامين د', '18 ng/mL'], ['lab', 'دهون شاملة', 'LDL 142 · HDL 44 · TG 180']];
  const exp = db.prepare('INSERT INTO expenses (clinic_id,spent_on,category,description,amount,pay_method) VALUES (?,?,?,?,?,?)');
  [[-6, 'إيجار', 'إيجار شهر ديسمبر', 9000, 'تحويل'], [-5, 'مستلزمات طبية', 'قفازات وحقن ومعقمات', 1240, 'تحويل'], [-4, 'كهرباء ومياه', 'فاتورة الكهرباء', 860, 'مدى'], [-3, 'تسويق', 'إعلانات سناب شات', 1500, 'بطاقة ائتمانية'],
    [-2, 'صيانة', 'صيانة جهاز التعقيم', 450, 'نقدي'], [-1, 'مستلزمات طبية', 'شرائط فحص السكر', 380, 'نقدي'], [0, 'أخرى', 'ضيافة ومياه', 95, 'نقدي']].forEach((e) => exp.run(cid, riyadh(e[0]), e[1], e[2], e[3], e[4]));

  // past 13 days: completed visits
  let k = 0;
  for (let d = -13; d < 0; d++) {
    const day = riyadh(d);
    for (let n = 0; n < 4 + ((d + 13) % 4); n++, k++) {
      const pt = patients[k % patients.length];
      const doc = docs[k % 3];
      const time = `${String(9 + n * 2 % 11).padStart(2, '0')}:${n % 2 ? '30' : '00'}`;
      const aid = a.run(cid, pt.id, doc, svcs[k % 2].id, `${day} ${time}`, 20, 'done', k % 4 === 0 ? 'online' : 'reception').lastInsertRowid;
      addVisit(aid, pt, doc, day, time, k);
    }
  }
  // today
  const day = riyadh();
  statusesToday.forEach((st, n) => {
    const pt = patients[(n * 5 + 2) % patients.length];
    const doc = docs[n % 3];
    const hour = 9 + Math.floor(n / 3) * 2;
    const time = `${String(hour).padStart(2, '0')}:${['00', '20', '40'][n % 3]}`;
    const aid = a.run(cid, pt.id, doc, svcs[n % 2].id, `${day} ${time}`, 20, st, n % 4 === 0 ? 'online' : 'reception').lastInsertRowid;
    if (st === 'arrived' || st === 'in_visit') db.prepare('UPDATE appointments SET arrived_at=? WHERE id=?').run(new Date(Date.now() + 3 * 3600e3 - (8 + n * 4) * 60e3).toISOString().slice(0, 19).replace('T', ' '), aid);
    if (st === 'done') addVisit(aid, pt, doc, day, time, k++);
  });
  // tomorrow
  for (let n = 0; n < 6; n++) {
    const pt = patients[(n * 3 + 1) % patients.length];
    a.run(cid, pt.id, docs[n % 3], svcs[n % 2].id, `${riyadh(1)} ${String(10 + n).padStart(2, '0')}:00`, 20, 'booked', 'reception');
  }

  // patients who have not been back for months (for the recall list); visits only, no invoices
  [['نوف سالم القحطاني', 'أنثى', 'سعودي', 215, 1, 150], ['ماجد حمد الدوسري', 'ذكر', 'سعودي', 250, 2, null], ['أمل عادل العتيبي', 'أنثى', 'سعودي', 300, 3, null],
    ['بدر ناصر الشهري', 'ذكر', 'سعودي', 95, 4, 35], ['سارة منصور الجهني', 'أنثى', 'سعودي', 330, 0, null]].forEach(([name, gender, nat, ago, c, fuAfter], j) => {
    const n = 40 + j;
    const pid = p.run(cid, 1001 + names.length + j, name, '1' + String(100000000 + n * 7919317).slice(0, 9), 'national', nat, gender,
      `${1970 + j * 6}-0${1 + j}-1${j}`, '05' + String(60000000 + n * 1234567).slice(0, 8), 'الرياض', bloods[j % 6], null, c === 1 ? 'سكري من النوع الثاني' : null,
      null, null, null, null, `-${ago + 30} days`).lastInsertRowid;
    const cs = cases[c];
    const vid = v.run(cid, pid, docs[j % 3], null, cs[0], cs[1], cs[2], cs[3], cs[4], '120/80', 78, '36.8', 70, 168, 98, `${riyadh(-ago)} 11:00:00`).lastInsertRowid;
    for (const r of cs[5]) rx.run(vid, ...r);
    if (fuAfter) db.prepare('UPDATE visits SET followup_date=? WHERE id=?').run(riyadh(-ago + fuAfter), vid);
  });

  // demo data for inventory, templates, commissions and ratings
  db.prepare("UPDATE users SET commission_pct=? WHERE clinic_id=? AND role='doctor'").run(30, cid);
  const st = db.prepare('INSERT INTO stock_items (clinic_id,name,unit,qty,min_qty,cost,expiry) VALUES (?,?,?,?,?,?,?)');
  [['قفازات طبية (مقاس M)', 'علبة', 42, 10, 18, '2028-06-30'], ['كمامات جراحية', 'علبة', 6, 10, 12, '2028-01-31'], ['حقن 5 مل', 'علبة', 25, 8, 22, '2027-11-30'],
    ['شاش معقم', 'عبوة', 3, 12, 6.5, '2027-09-30'], ['معقم أيدي 500 مل', 'عبوة', 18, 6, 14, riyadh(20)], ['شرائط قياس السكر', 'علبة', 9, 5, 65, '2027-05-31'],
    ['أغطية ميزان الحرارة', 'علبة', 14, 4, 9, null], ['لاصق طبي', 'لفة', 30, 10, 3.5, '2028-03-31']].forEach((r) => st.run(cid, ...r));
  const tp = db.prepare('INSERT INTO rx_templates (clinic_id,name,items) VALUES (?,?,?)');
  const tpl = (name, rows) => tp.run(cid, name, JSON.stringify(rows.map(([drug, dose, frequency, duration]) => ({ drug, dose, frequency, duration }))));
  tpl('نزلة برد للبالغين', cases[0][5]);
  tpl('التهاب المعدة', cases[4][5]);
  tpl('حساسية جلدية', [...cases[3][5], ['لوراتادين 10mg', 'قرص', 'مرة يومياً', '7 أيام']]);
  const comments = ['تعامل راقٍ والطبيب شرح الحالة بوضوح', 'الانتظار كان قصيراً والاستقبال ممتاز', null, 'تجربة جيدة، أتمنى توفر مواقف أكثر', 'عيادة نظيفة ومنظمة', null, 'الدكتور استمع لي جيداً'];
  const doneAppts = db.prepare("SELECT id FROM appointments WHERE clinic_id=? AND status='done' ORDER BY start_at DESC").all(cid);
  const rate = db.prepare('UPDATE appointments SET rate_token=?, rating=?, rating_comment=? WHERE id=?');
  doneAppts.forEach((r, n) => {
    const token = require('crypto').randomBytes(12).toString('hex');
    if (n % 3 === 2) rate.run(token, null, null, r.id);
    else rate.run(token, [5, 5, 4, 5, 4, 5, 3][n % 7], comments[n % 7], r.id);
  });
})();

console.log('Demo clinic created. Login: admin@demo.sa');
