// Demo data: one clinic with doctors, patients, appointments, visits and invoices.
const bcrypt = require('bcryptjs');
const db = require('./db');
const { computeInvoice } = require('./server');
const { zatcaQr } = require('./zatca');
const { chainInvoice } = require('./einvoice');
const { signature } = require('./demo-signature');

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
  // ---------- rooms, devices, packages, plans, consents, charts, waitlist, queue ----------
  const res = db.prepare('INSERT INTO resources (clinic_id,name,kind) VALUES (?,?,?)');
  const rooms = ['غرفة 1', 'غرفة 2', 'غرفة 3', 'عيادة الأسنان'].map((n) => res.run(cid, n, 'room').lastInsertRowid);
  const laserDevice = res.run(cid, 'جهاز الليزر', 'device').lastInsertRowid;
  const dentist = u.run(cid, 'د. ريم الحربي', 'reem@demo.sa', pw, 'doctor', 'أسنان').lastInsertRowid;
  db.prepare("UPDATE users SET commission_pct=30 WHERE id=?").run(dentist);
  [...docs, dentist].forEach((d, n) => db.prepare('UPDATE users SET room=? WHERE id=?').run(['غرفة 1', 'غرفة 2', 'غرفة 3', 'عيادة الأسنان'][n], d));
  const consentT = db.prepare('INSERT INTO consent_templates (clinic_id,title,body) VALUES (?,?,?)');
  const cBotox = consentT.run(cid, 'موافقة على حقن البوتوكس والفيلر', 'أقر أنا {name} بأن الطبيب شرح لي طبيعة الإجراء ونتائجه المتوقعة، والآثار الجانبية المحتملة مثل الاحمرار والتورم والكدمات المؤقتة، وندرة حدوث تدلي الجفن أو عدم التماثل. وأقر بأنني لست حاملاً أو مرضعة، وأنني أفصحت عن أدويتي وحساسيتي. وأوافق على إجراء الحقن بتاريخ {date}.').lastInsertRowid;
  const cLaser = consentT.run(cid, 'موافقة على جلسات الليزر', 'أقر أنا {name} بأنني اطلعت على طريقة عمل الليزر وعدد الجلسات المتوقع، وأن النتائج تختلف من شخص لآخر، وأن الاحمرار أو تغير لون الجلد المؤقت وارد. وألتزم بتعليمات ما قبل وبعد الجلسة وتجنب الشمس. التاريخ {date}.').lastInsertRowid;
  const cDental = consentT.run(cid, 'موافقة على علاج الأسنان', 'أقر أنا {name} بأن الطبيب شرح لي خطة العلاج والبدائل المتاحة وتكلفتها، والمضاعفات المحتملة مثل الألم أو التورم المؤقت أو الحاجة لإعادة العلاج. وأوافق على التخدير الموضعي وعلى بدء العلاج بتاريخ {date}.').lastInsertRowid;
  consentT.run(cid, 'موافقة على التصوير الطبي', 'أوافق أنا {name} على تصوير المنطقة المعالجة قبل العلاج وبعده لأغراض المتابعة الطبية فقط. تحفظ الصور في ملفي الطبي ولا تستخدم في أي إعلان أو نشر إلا بموافقة كتابية منفصلة مني. التاريخ {date}.');
  const svc = db.prepare('INSERT INTO services (clinic_id,name,code,price,duration_min,resource_id,instructions,consent_id) VALUES (?,?,?,?,?,?,?,?)');
  const laserSvc = svcs.find((x) => x.name === 'جلسة ليزر');
  db.prepare('UPDATE services SET resource_id=?, consent_id=?, instructions=? WHERE id=?').run(laserDevice, cLaser,
    'بعد جلسة الليزر: تجنب الشمس المباشرة 48 ساعة واستخدم واقي شمس SPF 50. لا تستخدم المقشرات أو الريتينول 5 أيام. تجنب الساونا والمسبح والرياضة العنيفة يومين. الاحمرار الخفيف طبيعي ويختفي خلال ساعات، وإذا ظهرت فقاعات تواصل معنا.', laserSvc.id);
  const extra = [
    ['تنظيف أسنان', 'DEN-CLN', 250, 30, rooms[3], 'بعد تنظيف الأسنان: تجنب الأكل والشرب 30 دقيقة، وتجنب المشروبات الملونة كالقهوة والشاي يومين. حساسية خفيفة واردة وتختفي خلال أيام.', null],
    ['حشوة تجميلية', 'DEN-FIL', 400, 40, rooms[3], 'بعد الحشوة: لا تأكل حتى يزول أثر التخدير لتجنب عض الخد. حساسية خفيفة للبارد طبيعية في الأيام الأولى. إذا شعرت أن الحشوة مرتفعة عند العض تواصل معنا.', cDental],
    ['علاج عصب', 'DEN-RCT', 1200, 60, rooms[3], 'بعد علاج العصب: تجنب المضغ على السن المعالج حتى تركيب الحشوة النهائية أو التاج. خذ المسكن حسب وصف الطبيب. ألم خفيف يومين أو ثلاثة طبيعي.', cDental],
    ['تاج زيركون', 'DEN-CRN', 1800, 45, rooms[3], null, cDental],
    ['خلع سن', 'DEN-EXT', 300, 30, rooms[3], 'بعد الخلع: اضغط على الشاش 30 دقيقة. لا تمضمض ولا تبصق بقوة ولا تدخن 24 ساعة. أكل بارد وطري أول يوم. إذا استمر النزيف تواصل معنا فوراً.', cDental],
    ['حقن بوتوكس', 'COS-BTX', 900, 20, null, 'بعد البوتوكس: لا تلمس أو تدلك مكان الحقن، ولا تنحن أو تستلق 4 ساعات. تجنب الرياضة والحرارة 24 ساعة. تظهر النتيجة خلال 3 إلى 7 أيام.', cBotox],
    ['فيلر (1 مل)', 'COS-FIL', 1500, 30, null, 'بعد الفيلر: كمادات باردة للتورم، وتجنب الضغط على المنطقة والمكياج 12 ساعة. تجنب الحرارة العالية والرياضة يومين. تواصل معنا فوراً إذا لاحظت ابيضاض الجلد أو ألماً شديداً.', cBotox],
    ['تنظيف بشرة', 'COS-FCL', 350, 45, null, 'بعد تنظيف البشرة: تجنب المكياج 12 ساعة والشمس المباشرة يومين، واستخدم مرطباً لطيفاً وواقي شمس.', null],
  ].map((r) => ({ id: svc.run(cid, ...r).lastInsertRowid, name: r[0], price: r[2], dur: r[3], resource: r[4] }));
  const byName = (n) => extra.find((x) => x.name === n);
  // packages
  const pkT = db.prepare('INSERT INTO package_types (clinic_id,name,service_id,sessions,valid_days,price) VALUES (?,?,?,?,?,?)');
  const laserPkg = pkT.run(cid, 'باقة 6 جلسات ليزر', laserSvc.id, 6, 365, 2200).lastInsertRowid;
  pkT.run(cid, 'باقة 4 جلسات تنظيف بشرة', byName('تنظيف بشرة').id, 4, 180, 1100);
  pkT.run(cid, 'باقة تنظيف أسنان سنوية (2 جلسة)', byName('تنظيف أسنان').id, 2, 365, 420);
  const pkgPatient = patients[3];
  const pkgInv = inv.run(cid, `INV-${year}-${String(++invSeq).padStart(5, '0')}`, pkgPatient.id, null, `${riyadh(-40)} 12:00:00`, 2200, 0, 15, 330, 2530, null, 0, 2530, 2530, 'مدى', null, 'paid',
    zatcaQr({ sellerName: clinic.name, vatNumber: clinic.vat_number, timestamp: `${riyadh(-40)}T12:00:00+03:00`, total: 2530, vat: 330 })).lastInsertRowid;
  item.run(pkgInv, laserSvc.id, 'باقة 6 جلسات ليزر', 1, 2200, 2200);
  chainInvoice(pkgInv);
  const ppk = db.prepare('INSERT INTO patient_packages (clinic_id,patient_id,type_id,name,service_id,sessions,expires_on,invoice_id) VALUES (?,?,?,?,?,?,?,?)')
    .run(cid, pkgPatient.id, laserPkg, 'باقة 6 جلسات ليزر', laserSvc.id, 6, riyadh(325), pkgInv).lastInsertRowid;
  [-40, -12].forEach((d) => {
    const aid = a.run(cid, pkgPatient.id, docs[2], laserSvc.id, `${riyadh(d)} 16:00`, 30, 'done', 'reception').lastInsertRowid;
    db.prepare('UPDATE appointments SET resource_id=? WHERE id=?').run(laserDevice, aid);
    const use = db.prepare('INSERT INTO package_uses (package_id,appointment_id,used_at) VALUES (?,?,?)').run(ppk, aid, `${riyadh(d)} 16:30:00`).lastInsertRowid;
    db.prepare('UPDATE appointments SET package_use_id=? WHERE id=?').run(use, aid);
  });
  // recurring laser sessions every 4 weeks, on the laser device
  const series = require('crypto').randomUUID();
  [16, 44, 72].forEach((d) => {
    const aid = a.run(cid, pkgPatient.id, docs[2], laserSvc.id, `${riyadh(d)} 16:00`, 30, 'booked', 'reception').lastInsertRowid;
    db.prepare('UPDATE appointments SET resource_id=?, series_id=? WHERE id=?').run(laserDevice, series, aid);
  });
  // dental chart and an accepted treatment plan
  const dentalPt = patients[0];
  const tooth = db.prepare('INSERT INTO teeth (clinic_id,patient_id,tooth,condition,notes,updated_by) VALUES (?,?,?,?,?,?)');
  [['16', 'filling', 'حشوة قديمة سليمة'], ['18', 'missing', null], ['26', 'caries', 'تسوس عميق، يحتاج علاج عصب'], ['36', 'caries', 'تسوس سطحي'], ['46', 'crown', 'تاج 2023'], ['38', 'extract', 'ضرس عقل مطمور'], ['21', 'root_canal', null]]
    .forEach((t) => tooth.run(cid, dentalPt.id, t[0], t[1], t[2], dentist));
  const plan = db.prepare("INSERT INTO plans (clinic_id,patient_id,doctor_id,title,notes,discount,status,token,signature,signed_name,signed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
  const planItem = db.prepare('INSERT INTO plan_items (plan_id,phase,description,service_id,tooth,qty,price,done) VALUES (?,?,?,?,?,?,?,?)');
  const p1 = plan.run(cid, dentalPt.id, dentist, 'خطة علاج الأسنان', 'المرحلة الأولى لإزالة الألم، بعدها التيجان والتنظيف.', 200, 'accepted', require('crypto').randomBytes(18).toString('base64url'),
    signature(1), 'محمد عبدالله الحربي', `${riyadh(-3)} 18:20:00`).lastInsertRowid;
  [[1, 'علاج عصب', byName('علاج عصب'), '26', 1200, 1], [1, 'حشوة تجميلية', byName('حشوة تجميلية'), '36', 400, 1], [2, 'تاج زيركون', byName('تاج زيركون'), '26', 1800, 0], [2, 'خلع سن', byName('خلع سن'), '38', 300, 0], [3, 'تنظيف أسنان', byName('تنظيف أسنان'), null, 250, 0]]
    .forEach(([ph, d, sv, t, pr, done]) => planItem.run(p1, ph, d, sv.id, t, 1, pr, done));
  const p2 = plan.run(cid, patients[5].id, docs[2], 'برنامج نضارة البشرة', 'ثلاث مراحل على مدى شهرين.', 0, 'sent', require('crypto').randomBytes(18).toString('base64url'), null, null, null).lastInsertRowid;
  [[1, 'تنظيف بشرة', byName('تنظيف بشرة'), 350], [2, 'حقن بوتوكس (الجبهة وحول العين)', byName('حقن بوتوكس'), 900], [3, 'فيلر (1 مل) للشفايف', byName('فيلر (1 مل)'), 1500]]
    .forEach(([ph, d, sv, pr]) => planItem.run(p2, ph, d, sv.id, null, 1, pr, 0));
  // signed consents
  const consent = db.prepare('INSERT INTO consents (clinic_id,patient_id,template_id,title,body,signed_name,signature,witness_id,signed_at) VALUES (?,?,?,?,?,?,?,?,?)');
  const tBody = (id, name, d) => db.prepare('SELECT body FROM consent_templates WHERE id=?').get(id).body.replaceAll('{name}', name).replaceAll('{date}', d);
  consent.run(cid, dentalPt.id, cDental, 'موافقة على علاج الأسنان', tBody(cDental, 'محمد عبدالله الحربي', riyadh(-3)), 'محمد عبدالله الحربي', signature(1), dentist, `${riyadh(-3)} 18:25:00`);
  consent.run(cid, pkgPatient.id, cLaser, 'موافقة على جلسات الليزر', tBody(cLaser, 'ريم ناصر الغامدي', riyadh(-40)), 'ريم ناصر الغامدي', signature(3), docs[2], `${riyadh(-40)} 15:55:00`);
  const photoT = db.prepare("SELECT id, body FROM consent_templates WHERE clinic_id=? AND title='موافقة على التصوير الطبي'").get(cid);
  consent.run(cid, pkgPatient.id, photoT.id, 'موافقة على التصوير الطبي', photoT.body.replaceAll('{name}', 'ريم ناصر الغامدي').replaceAll('{date}', riyadh(-40)), 'ريم ناصر الغامدي', signature(3), docs[2], `${riyadh(-40)} 15:56:00`);
  db.prepare('UPDATE patients SET photo_consent=1 WHERE id=?').run(pkgPatient.id);
  // before/after photos of the same area and angle (AI-generated demo images, not a real patient)
  const photoIns = db.prepare('INSERT INTO attachments (clinic_id,patient_id,name,mime,size,data,uploaded_by,kind,area,stage,taken_on,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  [['before', -60], ['after', -3]].forEach(([stage, day]) => {
    const buf = require('fs').readFileSync(require('path').join(__dirname, 'demo-photos', `face-${stage}.jpg`));
    photoIns.run(cid, pkgPatient.id, `الوجه-${stage}-${riyadh(day)}.jpg`, 'image/jpeg', buf.length, buf, docs[2], 'photo', 'الوجه', stage, riyadh(day), `${riyadh(day)} 16:20:00`);
  });
  // face map: botox units
  db.prepare("INSERT INTO body_maps (clinic_id,patient_id,map,points,notes,user_id,created_at) VALUES (?,?,?,?,?,?,?)").run(cid, patients[5].id, 'face', JSON.stringify([
    { x: 42, y: 22, product: 'بوتوكس', qty: 4, unit: 'وحدة', note: 'الجبهة يمين' }, { x: 50, y: 20, product: 'بوتوكس', qty: 4, unit: 'وحدة', note: 'الجبهة وسط' }, { x: 58, y: 22, product: 'بوتوكس', qty: 4, unit: 'وحدة', note: 'الجبهة يسار' },
    { x: 50, y: 31, product: 'بوتوكس', qty: 10, unit: 'وحدة', note: 'بين الحاجبين' }, { x: 30, y: 38, product: 'بوتوكس', qty: 6, unit: 'وحدة', note: 'حول العين يمين' }, { x: 70, y: 38, product: 'بوتوكس', qty: 6, unit: 'وحدة', note: 'حول العين يسار' },
    { x: 50, y: 70, product: 'فيلر', qty: 1, unit: 'مل', note: 'الشفايف' },
  ]), 'متابعة بعد أسبوعين لتقييم التماثل', docs[2], `${riyadh(-14)} 17:10:00`);
  // waitlist
  const wl = db.prepare('INSERT INTO waitlist (clinic_id,patient_id,doctor_id,service_id,from_date,to_date,part_of_day,notes) VALUES (?,?,?,?,?,?,?,?)');
  wl.run(cid, patients[7].id, docs[0], null, riyadh(), riyadh(7), 'morning', 'يفضل أقرب موعد صباحي');
  wl.run(cid, patients[9].id, null, laserSvc.id, riyadh(), riyadh(14), 'any', null);
  wl.run(cid, patients[12].id, dentist, byName('تنظيف أسنان').id, riyadh(), riyadh(10), 'evening', 'بعد الدوام');
  // dentist and cosmetic appointments today and tomorrow
  [[dentist, byName('تنظيف أسنان'), 0, '10:00', 'confirmed', patients[12]], [dentist, byName('حشوة تجميلية'), 0, '11:00', 'booked', dentalPt], [dentist, byName('علاج عصب'), 1, '12:00', 'booked', patients[2]], [docs[2], byName('حقن بوتوكس'), 0, '13:00', 'booked', patients[5]]]
    .forEach(([d, sv, day, time, st, pt]) => { const aid = a.run(cid, pt.id, d, sv.id, `${riyadh(day)} ${time}`, sv.dur, st, 'reception').lastInsertRowid; if (sv.resource) db.prepare('UPDATE appointments SET resource_id=? WHERE id=?').run(sv.resource, aid); });
  // each doctor works in their own room, so the rooms view is full for today and the coming days
  db.prepare(`UPDATE appointments SET resource_id=(SELECT r.id FROM resources r JOIN users u ON u.room=r.name AND u.clinic_id=r.clinic_id WHERE u.id=appointments.doctor_id)
    WHERE clinic_id=? AND resource_id IS NULL AND substr(start_at,1,10)>=?`).run(cid, riyadh(-1));
  // queue numbers for today's arrivals; the done and in-visit ones were called
  const todayRows = db.prepare("SELECT id, status, start_at, arrived_at FROM appointments WHERE clinic_id=? AND substr(start_at,1,10)=? AND status IN ('done','in_visit','arrived') ORDER BY COALESCE(arrived_at, start_at)").all(cid, riyadh());
  todayRows.forEach((r, n) => db.prepare('UPDATE appointments SET queue_no=?, called_at=? WHERE id=?').run(n + 1, r.status === 'arrived' ? null : `${r.start_at}:00`, r.id));
  // a pre-visit questionnaire filled from the patient's phone
  const withIntake = db.prepare("SELECT id FROM appointments WHERE clinic_id=? AND substr(start_at,1,10)=? AND status IN ('booked','confirmed') ORDER BY start_at LIMIT 1").get(cid, riyadh());
  if (withIntake) db.prepare('UPDATE appointments SET intake=?, intake_at=?, ptoken=? WHERE id=?').run(JSON.stringify({ complaint: 'ألم في الركبة اليمنى عند صعود الدرج منذ أسبوعين', allergies: 'السلفا', chronic: 'ضغط دم مرتفع', medications: 'أملوديبين 5mg مرة يومياً', surgeries: 'استئصال الزائدة 2015', smoker: 'لا', pregnant: 'لا ينطبق' }), `${riyadh()} 07:40:00`, require('crypto').randomBytes(18).toString('base64url'), withIntake.id);
  db.prepare('UPDATE clinics SET tv_token=? WHERE id=?').run(require('crypto').randomBytes(18).toString('base64url'), cid);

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
