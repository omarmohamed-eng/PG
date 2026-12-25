// A year of past activity for the demo clinic, so the monthly reports (profit, VAT, patients, busy hours) have real shape:
// growth over the year, a quieter Ramadan and summer, evening peaks, new and returning patients, no-shows, expenses with VAT.
// Runs inside the seed transaction, before the detailed last-two-weeks data.
module.exports = function seedHistory(ctx, { fromDay = -358, toDay = -14, costs = true } = {}) {
  const { db, cid, clinic, docs, svcs, insurers, riyadh, saudiId, cases, nextNo, computeInvoice, zatcaQr, chainInvoice } = ctx;
  let seed = 20261224 + (fromDay + 400) * 7919;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const weighted = (pairs) => { const t = pairs.reduce((s, p) => s + p[1], 0); let r = rnd() * t; for (const [v, w] of pairs) { if ((r -= w) < 0) return v; } return pairs[0][0]; };

  const firstM = ['عبدالعزيز', 'فيصل', 'نايف', 'مشاري', 'عمر', 'سعود', 'بندر', 'حمد', 'راكان', 'زياد', 'مازن', 'وليد', 'هشام', 'أنس', 'ياسر', 'طلال', 'سامي', 'إياد'];
  const firstF = ['نورة', 'لمى', 'جود', 'دانة', 'شهد', 'رغد', 'أروى', 'العنود', 'هيفاء', 'وعد', 'غادة', 'رهف', 'مها', 'بشرى', 'لينا', 'ديما', 'سلمى', 'تهاني'];
  const fathers = ['محمد', 'عبدالله', 'سعد', 'خالد', 'فهد', 'ناصر', 'علي', 'إبراهيم', 'سليمان', 'صالح'];
  const families = ['العتيبي', 'القحطاني', 'الدوسري', 'الشمري', 'الحربي', 'المطيري', 'الغامدي', 'الزهراني', 'العنزي', 'السبيعي', 'الشهري', 'البقمي', 'الرشيدي', 'الجهني', 'المالكي', 'العمري'];
  const expats = [['مصري', ['حسن', 'محمود', 'السيد', 'عبدالفتاح']], ['أردني', ['الخطيب', 'العلي', 'النجار']], ['سوداني', ['عثمان', 'الطيب']], ['هندي', ['خان', 'شيخ']], ['فلبيني', ['سانتوس', 'ريس']]];
  const cities = [['الرياض', 14], ['الدرعية', 1], ['الخرج', 1]];
  const sources = [['google', 6], ['snapchat', 5], ['instagram', 4], ['referral', 5], ['walkin', 3], ['tiktok', 2], ['insurance', 3], ['whatsapp', 1]];
  const bloods = ['O+', 'A+', 'B+', 'AB+', 'O-', 'A-'];

  const pIns = db.prepare(`INSERT INTO patients (clinic_id,file_no,name,national_id,id_type,nationality,gender,birth_date,phone,city,blood_type,chronic,insurer_id,policy_no,member_no,insurance_expiry,source,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const aIns = db.prepare(`INSERT INTO appointments (clinic_id,patient_id,doctor_id,service_id,start_at,duration_min,status,source,created_at) VALUES (?,?,?,?,?,?,?,?,?)`);
  const vIns = db.prepare(`INSERT INTO visits (clinic_id,patient_id,doctor_id,appointment_id,complaint,exam,diagnosis,icd10,plan,bp,pulse,temp,weight,height,spo2,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const iIns = db.prepare(`INSERT INTO invoices (clinic_id,invoice_no,patient_id,visit_id,issued_at,subtotal,discount,vat_rate,vat,total,insurer_id,insurance_share,patient_share,paid,pay_method,claim_status,status,qr)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const itIns = db.prepare('INSERT INTO invoice_items (invoice_id,service_id,description,qty,unit_price,line_total) VALUES (?,?,?,?,?,?)');
  const eIns = db.prepare('INSERT INTO expenses (clinic_id,spent_on,category,description,amount,pay_method,vat) VALUES (?,?,?,?,?,?,?)');

  const pool = [];
  let fileNo = db.prepare('SELECT COALESCE(MAX(file_no), 1000) m FROM patients WHERE clinic_id=? AND file_no < 5000').get(cid).m, idN = 3000 + (fileNo - 1000), made = 0;
  function newPatient(day) {
    const female = rnd() < 0.52;
    const expat = rnd() < 0.22 ? pick(expats) : null;
    const first = pick(female ? firstF : firstM);
    const name = expat ? `${first} ${pick(fathers)} ${pick(expat[1])}` : `${first} ${pick(fathers)} ${pick(families)}`;
    const ins = rnd() < 0.55 ? pick(insurers) : null;
    const ar = rnd();
    const ageY = Math.floor(ar < 0.15 ? rnd() * 13 : ar < 0.22 ? 13 + rnd() * 5 : 18 + rnd() * 55);
    const birth = `${+day.slice(0, 4) - ageY}-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 27)).padStart(2, '0')}`;
    const chronic = ageY > 40 && rnd() < 0.3 ? pick(['سكري من النوع الثاني', 'ضغط دم مرتفع', 'ربو']) : null;
    idN++;
    const id = pIns.run(cid, ++fileNo, name, saudiId(expat ? '2' : '1', idN), expat ? 'iqama' : 'national', expat ? expat[0] : 'سعودي', female ? 'أنثى' : 'ذكر', birth,
      '05' + String(30000000 + idN * 7654321).slice(-8), weighted(cities), pick(bloods), chronic, ins?.id || null, ins ? 'POL-' + (70000 + idN) : null, ins ? 'MBR-' + (500000 + idN * 7) : null,
      ins ? '2027-' + String(1 + (idN % 12)).padStart(2, '0') + '-28' : null, weighted(sources), `${day} 09:00:00`).lastInsertRowid;
    const pt = { id, nationality: expat ? expat[0] : 'سعودي', insurer: ins, loyal: rnd() };
    pool.push(pt); made++;
    return pt;
  }

  // Busy hours: a morning wave and a bigger evening one (after work and school).
  const hours = [[9, 3], [10, 6], [11, 7], [12, 5], [13, 2], [14, 1], [16, 4], [17, 7], [18, 9], [19, 9], [20, 6]];
  // Services by weight: the general visit dominates, laser and the consultant visit carry the revenue.
  const svcPick = [[0, 40], [1, 22], [6, 10], [7, 6], [5, 5]];
  const extraPick = [[3, 5], [4, 4], [null, 30]];
  // Season: the year grows, Ramadan is quieter by day, summer travel thins July and August.
  const factor = (day) => {
    const m = +day.slice(5, 7), md = day.slice(5);
    let f = 0.72 + 0.28 * (1 - Math.min(1, Math.max(0, (Date.parse(riyadh()) - Date.parse(day)) / (358 * 864e5))));
    if (md >= '02-18' && md <= '03-19') f *= 0.7; // Ramadan 2026
    if (m === 7 || m === 8) f *= 0.82;
    if (m === 10 || m === 11) f *= 1.08; // flu season
    return f;
  };

  let visits = 0;
  for (let d = fromDay; d <= toDay; d++) {
    const day = riyadh(d);
    const dow = new Date(day + 'T12:00:00Z').getUTCDay(); // 5 = Friday
    if (dow === 5) continue;
    const n = Math.round((15 + rnd() * 9) * factor(day) * (dow === 6 ? 0.8 : 1));
    for (let j = 0; j < n; j++) {
      if (!pool.length) pool.push(...db.prepare('SELECT id, nationality, insurer_id FROM patients WHERE clinic_id=? AND file_no < 5000').all(cid).map((p) => ({ id: p.id, nationality: p.nationality, insurer: insurers.find((i) => i.id === p.insurer_id) || null })));
      const isNew = pool.length < 60 || rnd() < 0.26;
      const pt = isNew ? newPatient(day) : pool[Math.floor(Math.pow(rnd(), 1.6) * pool.length)] ;
      const doc = docs[Math.floor(rnd() * docs.length)];
      const svc = svcs[weighted(svcPick)];
      const h = weighted(hours);
      const time = `${String(h).padStart(2, '0')}:${pick(['00', '15', '30', '45'])}`;
      const at = `${day} ${time}:00`;
      const r = rnd();
      // Evenings close to the weekend and first visits miss more often.
      const missP = 0.06 + (dow === 4 && h >= 18 ? 0.06 : 0) + (isNew ? 0.03 : 0);
      const status = r < missP ? 'no_show' : r < missP + 0.06 ? 'cancelled' : 'done';
      const src = isNew && rnd() < 0.45 ? 'online' : rnd() < 0.2 ? 'online' : 'reception';
      const aid = aIns.run(cid, pt.id, doc, svc.id, at, svc.dur || 20, status, src, riyadh(d - 1 - Math.floor(rnd() * 6)) + ' 10:00:00').lastInsertRowid;
      if (status !== 'done') continue;
      visits++;
      const c = cases[Math.floor(rnd() * cases.length)];
      const vid = vIns.run(cid, pt.id, doc, aid, c[0], c[1], c[2], c[3], c[4], `${112 + Math.floor(rnd() * 25)}/${72 + Math.floor(rnd() * 14)}`, 64 + Math.floor(rnd() * 24),
        '36.' + (5 + Math.floor(rnd() * 5)), 55 + Math.floor(rnd() * 40), 155 + Math.floor(rnd() * 30), 96 + Math.floor(rnd() * 4), at).lastInsertRowid;
      const items = [{ service: svc, qty: 1, unit_price: svc.price }];
      const ex = weighted(extraPick);
      if (ex != null) items.push({ service: svcs[ex], qty: 1, unit_price: svcs[ex].price });
      const discount = rnd() < 0.08 ? Math.round(items.reduce((s, i) => s + i.unit_price, 0) * 0.1) : 0;
      const calc = computeInvoice(clinic, pt, pt.insurer, items, discount);
      if (calc.total <= 0) continue;
      const age = -d;
      // Most bills are settled the same day; a few patients still owe, older ones more rarely.
      const owes = rnd() < (age > 120 ? 0.01 : 0.03);
      const partial = owes && rnd() < 0.5;
      const paid = owes ? (partial ? Math.round(calc.patientShare / 2) : 0) : calc.patientShare;
      const claim = pt.insurer ? (age > 75 ? weighted([['paid', 93], ['rejected', 6], ['approved', 1]]) : age > 35 ? weighted([['approved', 50], ['submitted', 30], ['paid', 15], ['rejected', 5]]) : weighted([['submitted', 60], ['pending', 30], ['approved', 10]])) : null;
      const qr = zatcaQr({ sellerName: clinic.name, vatNumber: clinic.vat_number, timestamp: at.replace(' ', 'T') + '+03:00', total: calc.total, vat: calc.vat });
      const iid = iIns.run(cid, nextNo(day), pt.id, vid, at, calc.subtotal, discount, calc.vatRate, calc.vat, calc.total, pt.insurer?.id || null, calc.insuranceShare, calc.patientShare,
        paid, paid > 0 ? weighted([['مدى', 55], ['نقدي', 20], ['Apple Pay', 15], ['بطاقة ائتمانية', 10]]) : null, claim, paid >= calc.patientShare ? 'paid' : paid > 0 ? 'partial' : 'issued', qr).lastInsertRowid;
      for (const it of items) itIns.run(iid, it.service.id, it.service.name, 1, it.unit_price, it.unit_price);
      chainInvoice(iid);
    }
  }

  if (!costs) return { patients: made, visits };
  // Monthly running costs, with VAT where the supplier charges it.
  const vatOf = (amt) => Math.round((amt * 15 / 115) * 100) / 100;
  const monthStarts = [];
  for (let d = -358; d <= -14; d++) { const day = riyadh(d); if (day.endsWith('-01') || d === -358) monthStarts.push(day.slice(0, 8)); }
  for (const m of monthStarts) {
    if (m === riyadh().slice(0, 8)) continue; // the current month has its own detailed expenses
    const mm = +m.slice(5, 7);
    const day = (dd) => m + String(dd).padStart(2, '0');
    const rows = [
      [day(1), 'إيجار', 'إيجار شهري للعيادة', 9000, 'تحويل', vatOf(9000)],
      [day(27), 'رواتب', 'رواتب الموظفين', 62000 + (mm > 6 ? 5000 : 0), 'تحويل', 0],
      [day(5), 'مستلزمات طبية', 'قفازات وحقن ومعقمات', 1400 + Math.round(rnd() * 1600), 'تحويل', 0],
      [day(10), 'كهرباء ومياه', 'فاتورة الكهرباء والمياه', [6, 7, 8, 9].includes(mm) ? 1700 + Math.round(rnd() * 500) : 750 + Math.round(rnd() * 300), 'مدى', 0],
      [day(12), 'تسويق', 'إعلانات سناب شات وانستقرام', 3000 + Math.round(rnd() * 3000), 'بطاقة ائتمانية', 0],
      [day(15), 'اتصالات وبرامج', 'إنترنت وجوالات واشتراكات', 640, 'بطاقة ائتمانية', 0],
    ];
    if (rnd() < 0.5) rows.push([day(20), 'صيانة', 'صيانة أجهزة', 300 + Math.round(rnd() * 900), 'نقدي', 0]);
    for (const r of rows) {
      if (r[0] > riyadh(-14)) continue;
      const vat = r[1] === 'رواتب' ? 0 : r[5] || vatOf(r[3]);
      eIns.run(cid, r[0], r[1], r[2], r[3], r[4], vat);
    }
  }
  db.prepare('UPDATE clinics SET setup_ack=? WHERE id=?').run(JSON.stringify({ hours: '2026-01-02 10:00:00', services: '2026-01-02 10:00:00' }), cid);
  // Months before last month were closed by the owner, as a clinic that uses the system would have done.
  const closeIns = db.prepare('INSERT OR IGNORE INTO month_closes (clinic_id,month,closed_at,closed_by,snapshot) VALUES (?,?,?,?,NULL)');
  const admin = db.prepare("SELECT id FROM users WHERE clinic_id=? AND role='admin'").get(cid).id;
  const lastMonth = (() => { const t = riyadh(); const [y, m] = t.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; })();
  const nextMonth = (m) => { let [y, mm] = m.split('-').map(Number); mm++; if (mm > 12) { mm = 1; y++; } return `${y}-${String(mm).padStart(2, '0')}`; };
  for (const m of monthStarts.map((x) => x.slice(0, 7))) if (m < lastMonth) closeIns.run(cid, m, `${nextMonth(m)}-03 21:00:00`, admin);
  return { patients: made, visits };
};
