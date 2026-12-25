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
  // Phone sign-in and the reception PIN for the demo staff (fake numbers; demo PIN 1357).
  db.prepare('UPDATE clinics SET is_demo=1 WHERE id=?').run(cid);
  const pin = bcrypt.hashSync(process.env.DEMO_PIN || '1357', 10);
  db.prepare('SELECT id FROM users WHERE clinic_id=? ORDER BY id').all(cid).forEach((r, n) => db.prepare('UPDATE users SET phone=?, pin_hash=? WHERE id=?').run(`96655510010${n}`, pin, r.id));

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
  // Demo ID numbers with a valid check digit (ZATCA flags IDs that fail it): 1 = citizen, 2 = resident.
  const saudiId = (first, n) => {
    const body = first + String(10000000 + n * 7919317).slice(0, 8);
    let sum = 0;
    for (let i = 0; i < 9; i++) { let d = +body[i]; if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; } sum += d; }
    return body + ((10 - (sum % 10)) % 10);
  };
  const p = db.prepare(`INSERT INTO patients (clinic_id,file_no,name,national_id,id_type,nationality,gender,birth_date,phone,city,blood_type,allergies,chronic,insurer_id,policy_no,member_no,insurance_expiry,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now', ?))`);
  const bloods = ['O+', 'A+', 'B+', 'AB+', 'O-', 'A-'];
  const patients = names.map(([name, gender, nat], k) => {
    const saudi = nat === 'سعودي';
    const ins = k % 3 === 0 ? null : insurers[k % 3];
    const id = p.run(cid, 5001 + k, name, saudiId(saudi ? '1' : '2', k), saudi ? 'national' : 'iqama', nat, gender,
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
  const yearSeq = {};
  const nextNo = (day) => {
    const y = day.slice(0, 4);
    const n = y === year ? ++invSeq : (yearSeq[y] = (yearSeq[y] || 0) + 1);
    return `INV-${y}-${String(n).padStart(5, '0')}`;
  };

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
    const no = nextNo(day);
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

  // a year of history for the monthly reports
  const hist = require('./seed-history')({ db, cid, clinic, docs, svcs, insurers, riyadh, saudiId, cases, nextNo, computeInvoice, zatcaQr, chainInvoice });
  console.log(`History: ${hist.patients} patients, ${hist.visits} visits.`);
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
  // the rest of the last two weeks at the clinic's usual pace
  const histCtx = { db, cid, clinic, docs, svcs, insurers, riyadh, saudiId, cases, nextNo, computeInvoice, zatcaQr, chainInvoice };
  require('./seed-history')(histCtx, { fromDay: -13, toDay: -1, costs: false });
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
    const pid = p.run(cid, 5001 + names.length + j, name, saudiId('1', n), 'national', nat, gender,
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
  // what the clinic used over the last month, for the stock report
  const mv = db.prepare("INSERT INTO stock_moves (item_id,delta,reason,at) VALUES (?,?,?,datetime('now', ?))");
  db.prepare('SELECT id, name FROM stock_items WHERE clinic_id=?').all(cid).forEach((it, n) => {
    for (let w = 0; w < 4; w++) mv.run(it.id, -(2 + ((n + w) % 4)), 'استهلاك العيادة', `-${3 + w * 7} days`);
  });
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

  // ---------- family, referrals, leads, sources, batches, dental lab, licenses ----------
  const srcs = ['google', 'snapchat', 'instagram', 'referral', 'walkin', 'tiktok', 'google', 'snapchat', 'whatsapp', 'referral', 'walkin', 'instagram', 'snapchat', 'google', 'insurance', 'tiktok'];
  patients.forEach((pt, k) => db.prepare('UPDATE patients SET source=? WHERE id=?').run(srcs[k % srcs.length], pt.id));
  db.prepare('UPDATE patients SET referred_by=? WHERE id IN (?,?)').run(patients[5].id, patients[3].id, patients[9].id);
  const refIns = db.prepare('INSERT INTO referrals (clinic_id,referrer_id,referred_id,reward,created_at) VALUES (?,?,?,?,?)');
  refIns.run(cid, patients[5].id, patients[3].id, 50, `${riyadh(-40)} 15:00:00`);
  refIns.run(cid, patients[5].id, patients[9].id, 50, `${riyadh(-12)} 11:00:00`);
  // a family: the father pays for his wife and children from one account
  const head = patients[0].id;
  const headRow = db.prepare('SELECT phone FROM patients WHERE id=?').get(head);
  db.prepare("UPDATE patients SET family_head_id=?, relation='زوجة' WHERE id=?").run(head, patients[1].id);
  const kid = db.prepare(`INSERT INTO patients (clinic_id,file_no,name,gender,birth_date,phone,city,nationality,family_head_id,relation,source) VALUES (?,(SELECT MAX(file_no)+1 FROM patients WHERE clinic_id=?),?,?,?,?,?,?,?,?,?)`);
  const kid1 = kid.run(cid, cid, 'سارة محمد الحربي', 'أنثى', '2014-09-12', headRow.phone, 'الرياض', 'سعودي', head, 'ابنة', 'google').lastInsertRowid;
  const kid2 = kid.run(cid, cid, 'عبدالله محمد الحربي', 'ذكر', '2018-02-03', headRow.phone, 'الرياض', 'سعودي', head, 'ابن', 'google').lastInsertRowid;
  const fv = db.prepare('INSERT INTO visits (clinic_id,patient_id,doctor_id,complaint,diagnosis,icd10,created_at) VALUES (?,?,?,?,?,?,?)');
  const kidVisit = fv.run(cid, kid1, docs[1], 'حرارة وكحة منذ يومين', 'التهاب الحلق', 'J02.9', `${riyadh(-6)} 17:30:00`).lastInsertRowid;
  const famInv = db.prepare('SELECT id FROM services WHERE clinic_id=? ORDER BY id LIMIT 1').get(cid).id;
  const kidInv = db.prepare(`INSERT INTO invoices (clinic_id,invoice_no,patient_id,visit_id,issued_at,subtotal,discount,vat_rate,vat,total,patient_share,paid,status,qr)
    VALUES (?,?,?,?,?,200,0,0,0,200,200,0,'issued','')`).run(cid, `INV-${riyadh().slice(0, 4)}-${String(db.prepare("SELECT COUNT(*) n FROM invoices WHERE clinic_id=? AND invoice_no LIKE ?").get(cid, `INV-${riyadh().slice(0, 4)}-%`).n + 1).padStart(5, '0')}`, kid1, kidVisit, `${riyadh(-6)} 17:50:00`).lastInsertRowid;
  db.prepare('INSERT INTO invoice_items (invoice_id,service_id,description,qty,unit_price,line_total) VALUES (?,?,?,?,?,?)').run(kidInv, famInv, 'كشف أطفال', 1, 200, 200);
  chainInvoice(kidInv);
  void kid2;
  // leads: people who asked and have not booked yet
  const recep = db.prepare("SELECT id FROM users WHERE clinic_id=? AND role='reception' LIMIT 1").get(cid).id;
  const leadIns = db.prepare('INSERT INTO leads (clinic_id,name,phone,source,service_id,notes,status,assigned_to,next_follow_up,lost_reason,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  const noteIns = db.prepare('INSERT INTO lead_notes (lead_id,user_id,note,at) VALUES (?,?,?,?)');
  [
    ['نوف سالم العتيبي', '0551203344', 'snapchat', 'حقن بوتوكس', 'سألت عن سعر البوتوكس للجبهة', 'new', riyadh(), null, -1, []],
    ['أمل حمد الشهري', '0562230011', 'instagram', 'تنظيف بشرة', 'تريد عرض باقة التنظيف', 'contacted', riyadh(-1), null, -4, ['أرسلت لها عرض باقة 4 جلسات، ستقرر بعد الراتب']],
    ['عادل بدر الجهني', '0543319900', 'google', 'تنظيف أسنان', 'يسأل عن مواعيد المساء', 'contacted', riyadh(1), null, -3, ['اتصلت به، يفضل الاتصال بعد المغرب']],
    ['ريم سعود القحطاني', '0507781122', 'tiktok', 'جلسة ليزر', 'شاهدت فيديو الليزر', 'new', riyadh(), null, 0, []],
    ['خالد فهد الدوسري', '0598876655', 'whatsapp', 'تاج زيركون', 'يريد عرض سعر لتاجين', 'booked', null, null, -9, ['أرسلت السعر', 'حجز موعد كشف مع د. ريم']],
    ['جود ماجد العنزي', '0534456677', 'snapchat', 'فيلر (1 مل)', 'سألت عن فيلر الشفايف', 'lost', null, 'السعر مرتفع', -15, ['اتصلت مرتين، قالت السعر أعلى من عيادة أخرى']],
    ['سامي عبدالله المالكي', '0581239876', 'google', 'كشف عام', 'سأل عن قبول التأمين', 'lost', null, 'لا نقبل تأمينه', -20, ['شركة تأمينه غير متعاقدة معنا']],
    ['هيا ناصر السبيعي', '0526654433', 'instagram', 'حقن بوتوكس', 'تريد موعد قبل العيد', 'contacted', riyadh(-2), null, -6, ['أرسلت المواعيد المتاحة، لم ترد بعد']],
    ['فهد علي الغامدي', '0559912345', 'snapchat', 'جلسة ليزر', 'يسأل عن ليزر الرجال', 'booked', null, null, -11, ['حجز أول جلسة']],
  ].forEach(([name, phone, src, svcName, notes, status, next, lost, day, hist]) => {
    const sv = db.prepare('SELECT id FROM services WHERE clinic_id=? AND name=?').get(cid, svcName);
    const at = `${riyadh(day)} ${String(10 + Math.abs(day) % 9).padStart(2, '0')}:15:00`;
    const lid = leadIns.run(cid, name, phone, src, sv ? sv.id : null, notes, status, recep, next, lost, at, at).lastInsertRowid;
    hist.forEach((note, i) => noteIns.run(lid, recep, note, `${riyadh(day + i + 1 > 0 ? 0 : day + i + 1)} 12:${String(10 + i * 7).padStart(2, '0')}:00`));
  });
  // marketing spend per source, this month and last month
  const spend = db.prepare('INSERT INTO marketing_spend (clinic_id,month,source,amount) VALUES (?,?,?,?)');
  const thisMonth = riyadh().slice(0, 7), lastMonth = riyadh(-31).slice(0, 7);
  [['snapchat', 3000], ['instagram', 1500], ['google', 2000], ['tiktok', 1000]].forEach(([src, amt]) => { spend.run(cid, thisMonth, src, amt); spend.run(cid, lastMonth, src, Math.round(amt * 0.8)); });
  // injectables tracked by batch: who received which box
  const itemIns = db.prepare('INSERT INTO stock_items (clinic_id,name,unit,qty,min_qty,cost,expiry) VALUES (?,?,?,?,?,?,?)');
  const batchIns = db.prepare('INSERT INTO stock_batches (clinic_id,item_id,batch_no,expires_on,qty_in,qty_left,received_on) VALUES (?,?,?,?,?,?,?)');
  const useIns = db.prepare('INSERT INTO batch_uses (clinic_id,batch_id,patient_id,qty,user_id,used_at) VALUES (?,?,?,?,?,?)');
  const botox = itemIns.run(cid, 'بوتوكس 100 وحدة', 'عبوة', 0, 2, 950, null).lastInsertRowid;
  const filler = itemIns.run(cid, 'فيلر هيالورونيك 1 مل', 'حقنة', 0, 3, 600, null).lastInsertRowid;
  const lido = itemIns.run(cid, 'كريم مخدر موضعي', 'أنبوب', 0, 2, 45, null).lastInsertRowid;
  const b1 = batchIns.run(cid, botox, 'C3421', riyadh(140), 6, 4, riyadh(-50)).lastInsertRowid;
  const b2 = batchIns.run(cid, botox, 'B2210', riyadh(18), 2, 2, riyadh(-90)).lastInsertRowid;
  const b3 = batchIns.run(cid, filler, 'F7781', riyadh(300), 8, 6, riyadh(-30)).lastInsertRowid;
  batchIns.run(cid, lido, 'L0912', riyadh(200), 5, 4, riyadh(-20));
  useIns.run(cid, b1, patients[5].id, 1, docs[2], `${riyadh(-14)} 17:05:00`);
  useIns.run(cid, b1, patients[11].id, 1, docs[2], `${riyadh(-8)} 16:40:00`);
  useIns.run(cid, b3, patients[5].id, 1, docs[2], `${riyadh(-14)} 17:08:00`);
  useIns.run(cid, b3, patients[13].id, 1, docs[2], `${riyadh(-5)} 18:00:00`);
  for (const id of [botox, filler, lido]) db.prepare('UPDATE stock_items SET qty=(SELECT SUM(qty_left) FROM stock_batches WHERE item_id=?), expiry=(SELECT MIN(expires_on) FROM stock_batches WHERE item_id=? AND qty_left>0) WHERE id=?').run(id, id, id);
  void b2;
  // dental lab work
  const lab = db.prepare('INSERT INTO lab_orders (clinic_id,patient_id,doctor_id,lab_name,work_type,teeth,shade,sent_on,due_on,received_on,status,cost,notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
  lab.run(cid, patients[0].id, dentist, 'معمل الابتسامة الرقمي', 'تاج زيركون', '26', 'A2', riyadh(-6), riyadh(-1), null, 'sent', 450, 'بعد علاج العصب');
  lab.run(cid, patients[12].id, dentist, 'معمل الدقة لتركيبات الأسنان', 'جسر 3 وحدات', '44-46', 'A3', riyadh(-3), riyadh(4), null, 'sent', 1200, null);
  lab.run(cid, patients[2].id, dentist, 'معمل الابتسامة الرقمي', 'واقي ليلي', null, null, riyadh(-14), riyadh(-7), riyadh(-8), 'fitted', 300, null);
  // licenses that expire
  const lic = db.prepare('INSERT INTO licenses (clinic_id,kind,name,holder,number,issuer,expires_on,notes) VALUES (?,?,?,?,?,?,?,?)');
  const docNames = db.prepare("SELECT id, name FROM users WHERE clinic_id=? AND role='doctor' ORDER BY id").all(cid);
  docNames.forEach((d, i) => lic.run(cid, 'doctor', 'التصنيف المهني', d.name, `SCFHS-${17000 + i * 731}`, 'الهيئة السعودية للتخصصات الصحية', i === 1 ? riyadh(25) : riyadh(200 + i * 90), null));
  lic.run(cid, 'clinic', 'ترخيص المنشأة الصحية', 'مجمع عيادات النخبة الطبي', 'MOH-1-1100-4521', 'وزارة الصحة', riyadh(310), null);
  lic.run(cid, 'clinic', 'رخصة البلدية', 'مجمع عيادات النخبة الطبي', 'BLD-40-88213', 'أمانة منطقة الرياض', riyadh(52), 'التجديد من منصة بلدي');
  lic.run(cid, 'clinic', 'شهادة السلامة', 'مجمع عيادات النخبة الطبي', 'CD-221905', 'المديرية العامة للدفاع المدني', riyadh(160), null);
  lic.run(cid, 'device', 'تسجيل جهاز الليزر', 'جهاز الليزر', 'MDMA-2025-7781', 'الهيئة العامة للغذاء والدواء', riyadh(420), null);

  // ---------- print settings, doctors' stamps, documents ----------
  const img = (f, mime) => `data:${mime};base64,` + require('fs').readFileSync(require('path').join(__dirname, 'demo-photos', f)).toString('base64');
  db.prepare('UPDATE clinics SET logo=?, doc_color=?, doc_header=?, doc_footer=? WHERE id=?').run(img('logo.png', 'image/png'), '#0e7c86',
    'باطنية · أطفال · جلدية وتجميل · أسنان', 'الرياض، حي النخيل، طريق الملك فهد · هاتف 0112345678 · واتساب 0551234567', cid);
  [docs[0], docs[1], docs[2], dentist].forEach((id, n) => db.prepare('UPDATE users SET stamp=?, license_no=? WHERE id=?').run(img(`stamp-${n + 1}.png`, 'image/png'), `12-R-${170000 + n * 731}`, id));
  {
    const D = require('./docs');
    const { sanitizeHtml } = require('./sanitize');
    const year = riyadh().slice(0, 4);
    const counters = {};
    const docIns = db.prepare('INSERT INTO documents (clinic_id,patient_id,visit_id,invoice_id,kind,doc_no,title,body,doctor_id,token,status,edits,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const admin = db.prepare("SELECT id FROM users WHERE email='admin@demo.sa'").get().id;
    const mk = (kind, { patientId, visit, invoiceId, doctorId, at, status = 'active', edits = 0 }) => {
      const pre = D.KINDS[kind].prefix;
      counters[pre] = (counters[pre] || 0) + 1;
      const body = sanitizeHtml(D.fill(D.DEFAULTS[kind], D.context(cid, { patientId, visitId: visit && visit.id, invoiceId, userName: 'سارة القحطاني' })));
      return docIns.run(cid, patientId, visit ? visit.id : null, invoiceId || null, kind, `${pre}-${year}-${String(counters[pre]).padStart(5, '0')}`, D.KINDS[kind].title, body,
        doctorId || null, require('crypto').randomBytes(18).toString('base64url'), status, edits, admin, at, edits ? at : null).lastInsertRowid;
    };
    const rxVisits = db.prepare(`SELECT v.*, datetime(v.created_at, '+3 hours') local FROM visits v WHERE v.clinic_id=? AND EXISTS (SELECT 1 FROM prescriptions r WHERE r.visit_id=v.id) ORDER BY v.created_at`).all(cid);
    rxVisits.forEach((v, n) => {
      const id = mk('rx', { patientId: v.patient_id, visit: v, doctorId: v.doctor_id, at: v.local, edits: n === rxVisits.length - 1 ? 1 : 0 });
      if (n === rxVisits.length - 1) {
        const d = db.prepare('SELECT body FROM documents WHERE id=?').get(id);
        db.prepare('INSERT INTO doc_versions (doc_id,title,body,user_id,saved_at) VALUES (?,?,?,?,?)').run(id, 'وصفة طبية', d.body, v.doctor_id, v.local);
        const cut = d.body.lastIndexOf('</table>') + 8;
        db.prepare('UPDATE documents SET body=? WHERE id=?').run(d.body.slice(0, cut) + '<p><b>ملاحظة الطبيب:</b> يُؤخذ الدواء بعد الأكل، ويُراجع فوراً عند ظهور طفح جلدي.</p>' + d.body.slice(cut), id);
      }
    });
    if (rxVisits.length > 2) db.prepare('UPDATE visits SET sick_leave_days=2 WHERE id=?').run(rxVisits[rxVisits.length - 3].id);
    const leaveVisit = db.prepare('SELECT v.*, datetime(v.created_at, \'+3 hours\') local FROM visits v WHERE v.clinic_id=? AND v.sick_leave_days > 0 ORDER BY v.created_at DESC').get(cid);
    if (leaveVisit) mk('leave', { patientId: leaveVisit.patient_id, visit: leaveVisit, doctorId: leaveVisit.doctor_id, at: leaveVisit.local });
    const repVisit = rxVisits[Math.max(0, rxVisits.length - 2)];
    if (repVisit) mk('report', { patientId: repVisit.patient_id, visit: repVisit, doctorId: repVisit.doctor_id, at: repVisit.local });
    const paidInv = db.prepare("SELECT * FROM invoices WHERE clinic_id=? AND paid>0 AND status<>'void' ORDER BY issued_at DESC LIMIT 3").all(cid);
    paidInv.forEach((i) => mk('receipt', { patientId: i.patient_id, invoiceId: i.id, at: i.issued_at }));
    mk('statement', { patientId: patients[0].id, at: `${riyadh(-1)} 12:10:00` });
  }

  const comments = ['تعامل راقٍ والطبيب شرح الحالة بوضوح', 'الانتظار كان قصيراً والاستقبال ممتاز', null, 'تجربة جيدة، أتمنى توفر مواقف أكثر', 'عيادة نظيفة ومنظمة', null, 'الدكتور استمع لي جيداً'];
  const doneAppts = db.prepare("SELECT id FROM appointments WHERE clinic_id=? AND status='done' ORDER BY start_at DESC").all(cid);
  const rate = db.prepare('UPDATE appointments SET rate_token=?, rating=?, rating_comment=? WHERE id=?');
  doneAppts.forEach((r, n) => {
    const token = require('crypto').randomBytes(12).toString('hex');
    if (n % 3 === 2) rate.run(token, null, null, r.id);
    else rate.run(token, [5, 5, 4, 5, 4, 5, 3][n % 7], comments[n % 7], r.id);
  });
  // February set: wallet and points, memberships, gift cards, payment plans, reviews, procedure costs, attendance and payroll, portal.
  {
    const now = (off = 0, t = '12:00:00') => `${riyadh(off)} ${t}`;
    const ptRow = (id) => db.prepare('SELECT * FROM patients WHERE id=?').get(id);
    const mkInv = (pid, desc, svcId, unit, off, paid, method) => {
      const c = computeInvoice(clinic, ptRow(pid), null, [{ qty: 1, unit_price: unit, line_total: unit }], 0);
      const at = now(off, '11:30:00');
      const seq = db.prepare("SELECT MAX(CAST(substr(invoice_no, -5) AS INTEGER)) m FROM invoices WHERE clinic_id=? AND invoice_no LIKE 'INV-%'").get(cid).m + 1;
      const id = inv.run(cid, `INV-${year}-${String(seq).padStart(5, '0')}`, pid, null, at, c.subtotal, c.discount, c.vatRate, c.vat, c.total, null, 0, c.patientShare,
        Math.min(paid, c.patientShare), paid ? method : null, null, paid >= c.patientShare ? 'paid' : paid > 0 ? 'partial' : 'issued',
        zatcaQr({ sellerName: clinic.name, vatNumber: clinic.vat_number, timestamp: at.replace(' ', 'T') + '+03:00', total: c.total, vat: c.vat })).lastInsertRowid;
      item.run(id, svcId, desc, 1, unit, unit);
      chainInvoice(id);
      return { id, share: c.patientShare };
    };
    // loyalty: 1 point per 10 SAR paid on past invoices
    const earn = db.prepare('INSERT INTO loyalty_moves (clinic_id,patient_id,points,kind,invoice_id,note,created_at) VALUES (?,?,?,?,?,?,?)');
    for (const x of db.prepare("SELECT id, patient_id, invoice_no, paid, issued_at FROM invoices WHERE clinic_id=? AND paid>0 AND status<>'void'").all(cid)) {
      const pts = Math.floor(x.paid / 10);
      if (pts > 0) earn.run(cid, x.patient_id, pts, 'earn', x.id, x.invoice_no, x.issued_at);
    }
    db.prepare('UPDATE clinics SET google_review_url=? WHERE id=?').run('https://g.page/r/demo-clinic/review', cid);
    // wallet
    const wm = db.prepare('INSERT INTO wallet_moves (clinic_id,patient_id,kind,amount,pay_method,invoice_id,gift_card_id,note,user_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
    wm.run(cid, patients[0].id, 'topup', 1500, 'مدى', null, null, 'دفعة مقدمة لخطة علاج الأسنان', null, now(-12));
    wm.run(cid, patients[0].id, 'spend', -400, null, null, null, null, null, now(-6));
    wm.run(cid, patients[3].id, 'topup', 1000, 'نقدي', null, null, null, null, now(-20));
    wm.run(cid, patients[5].id, 'topup', 500, 'Apple Pay', null, null, null, null, now(-3));
    wm.run(cid, patients[8].id, 'topup', 750, 'نقدي', null, null, null, null, now(0, '10:15:00'));
    // memberships
    const mp = db.prepare('INSERT INTO membership_plans (clinic_id,name,fee,months,discount_pct,perks,color) VALUES (?,?,?,?,?,?,?)');
    const skin = mp.run(cid, 'عضوية البشرة الشهرية', 299, 1, 15, 'جلسة تنظيف بشرة مجانية كل شهر\nخصم 15% على الليزر والحقن\nأولوية في الحجز', '#7c3aed').lastInsertRowid;
    const smile = mp.run(cid, 'عضوية الابتسامة السنوية', 899, 12, 20, 'تنظيف أسنان مرتين في السنة\nخصم 20% على الحشوات والتيجان\nكشف طوارئ مجاني', '#0e7c86').lastInsertRowid;
    mp.run(cid, 'عضوية العائلة', 1499, 12, 10, 'خصم 10% لكل أفراد العائلة\nكشف أطفال مجاني كل 3 أشهر', '#d97706');
    const mem = db.prepare('INSERT INTO memberships (clinic_id,patient_id,plan_id,starts_on,ends_on,status,renewals,invoice_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
    [[patients[2], skin, -26, 299, 0], [patients[5], skin, -12, 299, 1], [patients[9], skin, -95, 299, 3], [patients[0], smile, -60, 899, 0], [patients[11], smile, -200, 899, 0]].forEach(([pt, plan, off, fee, ren]) => {
      const i = mkInv(pt.id, plan === skin ? 'عضوية: عضوية البشرة الشهرية' : 'عضوية: عضوية الابتسامة السنوية', null, fee, plan === skin ? Math.max(off, -25) : off, 1e9, 'مدى');
      const start = riyadh(off);
      const months = plan === skin ? ren + 1 : 12;
      const d = new Date(start + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + months); d.setUTCDate(d.getUTCDate() - 1);
      mem.run(cid, pt.id, plan, start, d.toISOString().slice(0, 10), 'active', ren, i.id, now(off));
    });
    // gift cards
    const gc = db.prepare(`INSERT INTO gift_cards (clinic_id,code,amount,buyer_name,buyer_phone,recipient_name,recipient_phone,message,pay_method,sold_by,sold_at,expires_on,status,redeemed_patient_id,redeemed_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const reception = db.prepare("SELECT id FROM users WHERE clinic_id=? AND role='reception'").get(cid).id;
    gc.run(cid, 'GC-7KQ2-M9XA', 1000, 'فيصل الدوسري', '0551112233', 'هيفاء الدوسري', '0554445566', 'كل عام وأنتِ بخير يا أحلى زوجة', 'مدى', reception, now(-9), riyadh(356), 'active', null, null);
    const g2 = gc.run(cid, 'GC-P4TR-8LWE', 500, 'منيرة العنزي', '0557778899', 'لمى العنزي', '0552223344', 'مبروك التخرج', 'Apple Pay', reception, now(-30), riyadh(335), 'redeemed', patients[6].id, now(-14)).lastInsertRowid;
    wm.run(cid, patients[6].id, 'gift', 500, null, null, g2, 'GC-P4TR-8LWE', reception, now(-14));
    gc.run(cid, 'GC-H3NS-2VDC', 2000, 'شركة الأفق', '0112223344', 'أحمد الزهراني', '0559990011', 'شكراً لجهودك هذا العام', 'تحويل', reception, now(-2), riyadh(363), 'active', null, null);
    // payment plans: one on time, one with an overdue payment
    const ip = db.prepare('INSERT INTO installment_plans (clinic_id,invoice_id,patient_id,amount,count,every,status,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
    const it = db.prepare('INSERT INTO installments (plan_id,n,due_on,amount,paid_amount,paid_at,pay_method) VALUES (?,?,?,?,?,?,?)');
    const crownSvc = byName('تاج زيركون'), fillerSvc = byName('فيلر (1 مل)');
    const i1 = mkInv(patients[0].id, crownSvc.name, crownSvc.id, 1800 * 2, -45, 1200, 'مدى');
    const left1 = Math.round((i1.share - 1200) * 100) / 100, per1 = Math.floor(left1 / 3 * 100) / 100;
    const pl1 = ip.run(cid, i1.id, patients[0].id, left1, 3, 'month', 'active', reception, now(-45)).lastInsertRowid;
    it.run(pl1, 1, riyadh(-15), per1, per1, now(-15), 'مدى'); it.run(pl1, 2, riyadh(15), per1, 0, null, null); it.run(pl1, 3, riyadh(45), Math.round((left1 - per1 * 2) * 100) / 100, 0, null, null);
    db.prepare('UPDATE invoices SET paid=paid+?, status=? WHERE id=?').run(per1, 'partial', i1.id);
    const i2 = mkInv(patients[4].id, fillerSvc.name + ' × 2', fillerSvc.id, 3000, -50, 1000, 'نقدي');
    const left2 = Math.round((i2.share - 1000) * 100) / 100, per2 = Math.floor(left2 / 4 * 100) / 100;
    const pl2 = ip.run(cid, i2.id, patients[4].id, left2, 4, '2weeks', 'active', reception, now(-50)).lastInsertRowid;
    it.run(pl2, 1, riyadh(-36), per2, per2, now(-36), 'نقدي'); it.run(pl2, 2, riyadh(-22), per2, per2, now(-21), 'نقدي');
    it.run(pl2, 3, riyadh(-8), per2, 0, null, null); it.run(pl2, 4, riyadh(6), Math.round((left2 - per2 * 3) * 100) / 100, 0, null, null);
    db.prepare('UPDATE invoices SET paid=paid+?, status=? WHERE id=?').run(per2 * 2, 'partial', i2.id);
    // complaints from low ratings, one already handled
    const low = db.prepare("SELECT id FROM appointments WHERE clinic_id=? AND rating<=3 ORDER BY start_at DESC").all(cid);
    low.forEach((r, n) => db.prepare('UPDATE appointments SET complaint_status=?, complaint_note=?, complaint_closed_at=? WHERE id=?')
      .run(n === 0 ? 'open' : 'closed', n === 0 ? null : 'اتصلنا بالمريض واعتذرنا عن التأخير، وحجزنا له موعد متابعة بدون رسوم', n === 0 ? null : now(-1), r.id));
    db.prepare("UPDATE appointments SET google_clicked=1 WHERE clinic_id=? AND rating>=4 AND id % 2 = 0").run(cid);
    db.prepare("UPDATE appointments SET review_sent_at=start_at WHERE clinic_id=? AND rate_token IS NOT NULL AND rating IS NOT NULL").run(cid);
    // procedure costs: materials from stock, device hour, salaries
    const stockId = (name) => db.prepare('SELECT id FROM stock_items WHERE clinic_id=? AND name=?').get(cid, name)?.id;
    const sm = db.prepare('INSERT INTO service_materials (service_id,stock_item_id,qty) VALUES (?,?,?)');
    const btxSvc = byName('حقن بوتوكس'), fclSvc = byName('تنظيف بشرة'), clnSvc = byName('تنظيف أسنان'), filSvc = byName('حشوة تجميلية');
    [[btxSvc.id, 'بوتوكس 100 وحدة', 0.4], [btxSvc.id, 'كريم مخدر موضعي', 0.1], [btxSvc.id, 'قفازات طبية (مقاس M)', 0.04], [fillerSvc.id, 'فيلر هيالورونيك 1 مل', 1], [fillerSvc.id, 'كريم مخدر موضعي', 0.15],
      [laserSvc.id, 'قفازات طبية (مقاس M)', 0.04], [laserSvc.id, 'شاش معقم', 1], [fclSvc.id, 'شاش معقم', 2], [fclSvc.id, 'قفازات طبية (مقاس M)', 0.04], [clnSvc.id, 'قفازات طبية (مقاس M)', 0.04], [clnSvc.id, 'كمامات جراحية', 0.02],
      [filSvc.id, 'قفازات طبية (مقاس M)', 0.04], [filSvc.id, 'حقن 5 مل', 0.05]].forEach(([sid, name, q]) => { const x = stockId(name); if (x) sm.run(sid, x, q); });
    db.prepare('UPDATE services SET extra_cost=? WHERE id=?').run(25, fclSvc.id);
    db.prepare('UPDATE services SET extra_cost=? WHERE id=?').run(60, filSvc.id);
    db.prepare('UPDATE resources SET hourly_cost=? WHERE id=?').run(120, laserDevice);
    db.prepare('UPDATE resources SET hourly_cost=? WHERE clinic_id=? AND name=?').run(40, cid, 'عيادة الأسنان');
    const sal = db.prepare('UPDATE users SET base_salary=? WHERE id=?');
    sal.run(28000, docs[0]); sal.run(24000, docs[1]); sal.run(26000, docs[2]); sal.run(25000, dentist);
    db.prepare("UPDATE users SET base_salary=6500 WHERE clinic_id=? AND role='reception'").run(cid);
    db.prepare("UPDATE users SET base_salary=18000 WHERE clinic_id=? AND role='admin'").run(cid);
    const adj = db.prepare('INSERT INTO payroll_adjust (clinic_id,user_id,month,amount,note) VALUES (?,?,?,?,?)');
    adj.run(cid, reception, riyadh().slice(0, 7), 500, 'مكافأة أداء');
    adj.run(cid, docs[1], riyadh().slice(0, 7), -400, 'خصم تأخير متكرر');
    // attendance for the working days of this month so far
    const att = db.prepare('INSERT OR IGNORE INTO staff_attendance (clinic_id,user_id,day,in_at,out_at) VALUES (?,?,?,?,?)');
    const staff = db.prepare('SELECT id FROM users WHERE clinic_id=? AND active=1').all(cid).map((x) => x.id);
    const todayD = riyadh();
    for (let off = -40; off <= 0; off++) {
      const day = riyadh(off);
      if (day.slice(0, 7) !== todayD.slice(0, 7) && off < -30) continue;
      if (new Date(day + 'T12:00:00Z').getUTCDay() === 5) continue;
      staff.forEach((uid, n) => {
        if ((uid * 7 + off * 3) % 13 === 0) return;
        const late = (uid + off) % 6 === 0 ? 18 + (uid % 4) * 7 : (uid * 3 + off) % 9;
        const mins = 9 * 60 - 5 + late;
        const inAt = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
        const outM = 17 * 60 + ((uid + off) % 5) * 9;
        att.run(cid, uid, day, inAt, off === 0 ? null : `${String(Math.floor(outM / 60)).padStart(2, '0')}:${String(outM % 60).padStart(2, '0')}`);
      });
    }
    // no-show history so the risk list has something to rank
    const upcoming = db.prepare("SELECT * FROM appointments WHERE clinic_id=? AND status='booked' AND substr(start_at,1,10) BETWEEN ? AND ? ORDER BY start_at").all(cid, riyadh(1), riyadh(4));
    const pastA = db.prepare("INSERT INTO appointments (clinic_id,patient_id,doctor_id,service_id,start_at,duration_min,status,source,created_at) VALUES (?,?,?,?,?,?,?,?,?)");
    upcoming.slice(0, 6).forEach((ap, n) => {
      const misses = n < 3 ? 2 : 1;
      for (let m = 0; m < misses; m++) pastA.run(cid, ap.patient_id, ap.doctor_id, ap.service_id, `${riyadh(-18 - m * 31)} 10:00`, 20, 'no_show', 'online', `${riyadh(-25 - m * 31)} 09:00:00`);
      db.prepare('UPDATE appointments SET created_at=?, source=? WHERE id=?').run(`${riyadh(n < 3 ? -16 : -8)} 09:00:00`, n % 2 ? 'reception' : 'online', ap.id);
    });
    // patient portal link for the demo patient
    db.prepare('UPDATE patients SET portal_token=? WHERE id=?').run(require('crypto').randomBytes(16).toString('hex'), patients[0].id);
  }
  // ---------- two branches: Olaya (internal medicine, paediatrics) and Narjis (dermatology) ----------
  {
    const br = db.prepare('INSERT INTO branches (clinic_id,name,city,address,phone) VALUES (?,?,?,?,?)');
    const olaya = br.run(cid, 'فرع العليا', 'الرياض', 'حي العليا، طريق الملك فهد', '0112345678').lastInsertRowid;
    const narjis = br.run(cid, 'فرع النرجس', 'الرياض', 'حي النرجس، طريق أبو بكر الصديق', '0112345679').lastInsertRowid;
    const setB = db.prepare('UPDATE users SET branch_id=? WHERE id=?');
    setB.run(olaya, docs[0]); setB.run(olaya, docs[1]); setB.run(narjis, docs[2]);
    db.prepare("UPDATE users SET branch_id=? WHERE clinic_id=? AND role='reception'").run(olaya, cid);
    db.prepare("UPDATE users SET branch_id=? WHERE clinic_id=? AND role='doctor' AND branch_id IS NULL").run(narjis, cid);
    db.prepare("UPDATE expenses SET branch_id=? WHERE clinic_id=? AND category IN ('إيجار','كهرباء ومياه')").run(olaya, cid);
    db.prepare(`INSERT INTO expenses (clinic_id,spent_on,category,description,amount,pay_method,vat,branch_id)
      SELECT clinic_id, spent_on, category, 'إيجار فرع النرجس', 7130, pay_method, 930, ? FROM expenses WHERE clinic_id=? AND category='إيجار' AND branch_id=?`).run(narjis, cid, olaya);
    db.prepare(`INSERT INTO expenses (clinic_id,spent_on,category,description,amount,pay_method,vat,branch_id)
      SELECT clinic_id, spent_on, 'مستلزمات طبية', 'مستلزمات ليزر وحقن فرع النرجس', 4600, pay_method, 600, ? FROM expenses WHERE clinic_id=? AND category='إيجار' AND branch_id=?`).run(narjis, cid, olaya);
  }
  // ---------- charts: a diabetic's sugar and pressure, a toddler's growth, a pregnancy ----------
  {
    const rd = db.prepare('INSERT INTO patient_readings (clinic_id,patient_id,kind,v1,v2,context,taken_at,source) VALUES (?,?,?,?,?,?,?,?)');
    const dm = patients[2].id;
    [[-170, 168, 150, 92], [-150, 161, 148, 90], [-128, 152, 146, 91], [-105, 147, 142, 88], [-84, 139, 140, 88], [-63, 131, 136, 85], [-42, 126, 134, 84], [-21, 118, 130, 82], [-7, 112, 128, 80]].forEach(([d, fbs, sys, dia], n) => {
      rd.run(cid, dm, 'glucose', fbs, null, 'fasting', `${riyadh(d)} 07:30`, n % 2 ? 'home' : 'clinic');
      rd.run(cid, dm, 'glucose', fbs + 45 + (n % 3) * 12, null, 'after_meal', `${riyadh(d + 1)} 14:30`, 'home');
      rd.run(cid, dm, 'bp', sys, dia, null, `${riyadh(d)} 10:00`, n % 2 ? 'home' : 'clinic');
    });
    rd.run(cid, dm, 'glucose', 8.4, null, 'hba1c', `${riyadh(-170)} 09:00`, 'clinic');
    rd.run(cid, dm, 'glucose', 7.6, null, 'hba1c', `${riyadh(-84)} 09:00`, 'clinic');
    rd.run(cid, dm, 'glucose', 6.9, null, 'hba1c', `${riyadh(-7)} 09:00`, 'clinic');
    // a toddler seen at the well-baby visits since birth
    const born = riyadh(-670);
    const tod = kid.run(cid, cid, 'ليان محمد الحربي', 'أنثى', born, headRow.phone, 'الرياض', 'سعودي', head, 'ابنة', 'google').lastInsertRowid;
    [[0, 3.2, 49.5, 34.2], [1, 4.3, 53.8, 36.8], [2, 5.4, 57.4, 38.4], [4, 6.6, 62.6, 40.6], [6, 7.4, 65.9, 42.0], [9, 8.3, 70.4, 43.5], [12, 9.0, 74.3, 44.6], [15, 9.6, 77.6, 45.3], [18, 10.1, 80.9, 45.9], [21, 10.6, 83.6, 46.3]].forEach(([m, w, h, hcm]) => {
      const at = `${riyadh(-670 + Math.round(m * 30.4375))} 10:00`;
      rd.run(cid, tod, 'weight', w, null, null, at, 'clinic');
      rd.run(cid, tod, 'height', h, null, null, at, 'clinic');
      rd.run(cid, tod, 'hc', hcm, null, null, at, 'clinic');
    });
    // the mother is pregnant again: 26 weeks, followed here
    const mom = patients[1].id;
    db.prepare('UPDATE patients SET birth_date=? WHERE id=?').run(riyadh(-365 * 31 - 140), mom);
    const lmp = riyadh(-182);
    const g = db.prepare("INSERT INTO pregnancies (clinic_id,patient_id,lmp,edd,pre_weight,height,gravida,para,risk,notes,created_at) VALUES (?,?,?,date(?, '+280 days'),?,?,?,?,?,?,?)")
      .run(cid, mom, lmp, lmp, 64, 162, 3, 2, null, 'حملين سابقين بولادة طبيعية', `${riyadh(-120)} 10:00:00`).lastInsertRowid;
    const anc = db.prepare('INSERT INTO anc_visits (clinic_id,pregnancy_id,visit_date,weight,bp_sys,bp_dia,fundal_cm,fhr,urine,notes) VALUES (?,?,?,?,?,?,?,?,?,?)');
    [[-120, 64.8, 110, 70, null, null, 'سليم', 'زيارة الحجز، التحاليل طبيعية، Rh موجب'], [-98, 65.5, 112, 72, null, 152, 'سليم', 'سونار NT طبيعي'], [-70, 67.6, 114, 72, 18, 148, 'سليم', ''],
      [-49, 69.4, 116, 74, 21, 146, 'سليم', 'سونار التشوهات طبيعي، أنثى'], [-21, 71.3, 118, 76, 24, 144, 'سليم', '']].forEach(([d, w, sy, di, fh, fhr, ur, nt]) => anc.run(cid, g, riyadh(d), w, sy, di, fh, fhr, ur, nt || null));
  }
  require('./seed-v12')({ db, cid, riyadh });
})();

require('./seed-eg')();
console.log('Demo clinic created. Login: admin@demo.sa (Egypt demo: admin@demo.eg)');
