// Demo data for a clinic in Egypt: Egyptian pounds, 01 mobiles, national IDs, Cairo time, evening hours.
// Runs at the end of seed.js, or on its own (node src/seed-eg.js) on a database that already has the Saudi demo.
const bcrypt = require('bcryptjs');
const db = require('./db');
require('./server'); // makes sure every module has added its columns
const country = require('./country');

function seedEgypt() {
  if (db.prepare("SELECT 1 FROM clinics WHERE slug='demo-eg'").get()) return null;
  const pw = bcrypt.hashSync(process.env.DEMO_PASSWORD || 'Demo@2026', 10);
  const pin = bcrypt.hashSync(process.env.DEMO_PIN || '1357', 10);
  const cairo = (days = 0) => country.nowIn('Africa/Cairo', Date.now() + days * 864e5).slice(0, 10);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];

  return db.transaction(() => {
    const cid = db.prepare(`INSERT INTO clinics (slug,name,name_en,vat_number,cr_number,license_number,phone,city,address,plan,country,vat_rate,zero_vat_citizens,open_time,close_time,is_demo,eta_activity)
      VALUES ('demo-eg','عيادات النيل التخصصية','Nile Specialty Clinics','100200300','98765','وزارة الصحة 2024/1187','0222700000','القاهرة','مدينة نصر، شارع عباس العقاد','pro','EG',0,0,'12:00','22:00',1,'8620')`).run().lastInsertRowid;

    const u = db.prepare('INSERT INTO users (clinic_id,name,email,password_hash,role,specialty,phone,pin_hash,bio) VALUES (?,?,?,?,?,?,?,?,?)');
    u.run(cid, 'مدير العيادة', 'admin@demo.eg', pw, 'admin', null, '201000100100', pin, null);
    const docs = [
      u.run(cid, 'د. أحمد عبد الحميد', 'ahmed@demo.eg', pw, 'doctor', 'باطنة', '201000100101', pin, 'استشاري الباطنة والسكر، دكتوراه قصر العيني').lastInsertRowid,
      u.run(cid, 'د. منى السيد', 'mona@demo.eg', pw, 'doctor', 'أطفال', '201000100102', pin, 'أخصائية طب الأطفال وحديثي الولادة').lastInsertRowid,
      u.run(cid, 'د. كريم فؤاد', 'karim@demo.eg', pw, 'doctor', 'جلدية', '201000100103', pin, 'أخصائي الجلدية والتجميل والليزر').lastInsertRowid,
      u.run(cid, 'د. ياسمين حسن', 'yasmin@demo.eg', pw, 'doctor', 'أسنان', '201000100104', pin, 'طبيبة أسنان، تجميل وزراعة').lastInsertRowid,
    ];
    u.run(cid, 'نورهان محمد', 'reception@demo.eg', pw, 'reception', null, '201000100105', pin, null);
    const photo = db.prepare('UPDATE users SET photo=? WHERE id=?');
    ['/img/av-m.jpg', '/img/av-f.jpg', '/img/av-c.jpg'].forEach((src, n) => photo.run(src, docs[n]));

    const s = db.prepare('INSERT INTO services (clinic_id,name,code,price,duration_min) VALUES (?,?,?,?,?)');
    const svcs = [
      ['كشف', 'CONS-GP', 400, 20], ['كشف استشاري', 'CONS-SP', 700, 30], ['استشارة (إعادة)', 'FU', 0, 15],
      ['صورة دم كاملة CBC', 'LAB-CBC', 250, 10], ['سكر تراكمي HbA1c', 'LAB-A1C', 350, 10], ['رسم قلب ECG', 'ECG', 300, 15],
      ['جلسة ليزر', 'LSR', 1500, 30], ['حشو عصب', 'ENDO', 2500, 45], ['تنظيف أسنان', 'SCL', 800, 30],
    ].map((r) => ({ id: s.run(cid, ...r).lastInsertRowid, name: r[0], price: r[2], dur: r[3] }));
    const docSvc = [[0, 1, 3, 4, 5], [0, 1, 2], [0, 6], [8, 7]];

    const i = db.prepare('INSERT INTO insurers (clinic_id,name,coverage_pct,max_copay) VALUES (?,?,?,?)');
    const insurers = [
      { id: i.run(cid, 'مصر للتأمين', 80, null).lastInsertRowid, pct: 80 },
      { id: i.run(cid, 'أليانز مصر', 75, null).lastInsertRowid, pct: 75 },
      { id: i.run(cid, 'ميدنت', 70, null).lastInsertRowid, pct: 70 },
    ];

    const first = { m: ['محمد', 'أحمد', 'محمود', 'مصطفى', 'عمر', 'يوسف', 'كريم', 'خالد', 'طارق', 'حسام', 'إبراهيم', 'عمرو', 'شريف', 'هشام'], f: ['فاطمة', 'مريم', 'نور', 'سارة', 'هبة', 'ياسمين', 'دينا', 'رانيا', 'منة', 'آية', 'سلمى', 'إيمان', 'شيماء', 'نادية'] };
    const last = ['عبد الرحمن', 'السيد', 'حسن', 'إبراهيم', 'مصطفى', 'عبد العزيز', 'فتحي', 'سالم', 'الشافعي', 'المصري', 'عادل', 'رمضان', 'جمال', 'سعيد'];
    const cities = ['القاهرة', 'الجيزة', 'القاهرة', 'القاهرة', 'الجيزة', 'الإسكندرية'];
    const prefixes = ['010', '011', '012', '015'];
    // National ID: century (2 = 1900s, 3 = 2000s), birth date, governorate (01 Cairo, 21 Giza), serial, check digit.
    const nid = (birth, female, n) => {
      const c = birth.startsWith('19') ? '2' : '3';
      const serial = String(100 + (n % 800)).padStart(3, '0') + (female ? String(2 * (n % 4) + 2).slice(-1) : String(2 * (n % 4) + 1));
      return c + birth.slice(2, 4) + birth.slice(5, 7) + birth.slice(8, 10) + (n % 3 ? '01' : '21') + serial + String(n % 10);
    };
    const p = db.prepare(`INSERT INTO patients (clinic_id,file_no,name,national_id,id_type,nationality,gender,birth_date,phone,city,insurer_id,policy_no,source,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const pts = [];
    for (let n = 0; n < 48; n++) {
      const female = n % 2 === 1;
      const name = `${pick(female ? first.f : first.m)} ${pick(first.m)} ${pick(last)}`;
      const kid = n % 7 === 3;
      const y = kid ? 2014 + (n % 9) : 1958 + (n * 7) % 45;
      const birth = `${y}-${String(1 + (n % 12)).padStart(2, '0')}-${String(1 + (n * 3) % 27).padStart(2, '0')}`;
      const phone = `${prefixes[n % 4]}${String(20000000 + n * 1234567).slice(-8)}`;
      const ins = n % 4 === 0 ? insurers[n % 3] : null;
      const id = p.run(cid, 3001 + n, name, nid(birth, female, n), 'national', 'مصري', female ? 'أنثى' : 'ذكر', birth, phone, pick(cities),
        ins ? ins.id : null, ins ? 'POL-' + (55000 + n) : null, pick(['google', 'facebook', 'referral', 'walk_in', 'instagram']), `${cairo(-120 + n * 2)} 18:00:00`).lastInsertRowid;
      pts.push({ id, name, ins, kid });
    }

    // History: about three months of evening visits with invoices (medical services at 0% VAT).
    const a = db.prepare('INSERT INTO appointments (clinic_id,patient_id,doctor_id,service_id,start_at,duration_min,status,source,created_at,rating) VALUES (?,?,?,?,?,?,?,?,?,?)');
    const v = db.prepare('INSERT INTO visits (clinic_id,patient_id,doctor_id,appointment_id,complaint,diagnosis,plan,bp,pulse,temp,weight,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
    const inv = db.prepare(`INSERT INTO invoices (clinic_id,invoice_no,patient_id,visit_id,issued_at,subtotal,discount,vat_rate,vat,total,insurer_id,insurance_share,patient_share,paid,pay_method,claim_status,status)
      VALUES (?,?,?,?,?,?,0,0,0,?,?,?,?,?,?,?,?)`);
    const it = db.prepare('INSERT INTO invoice_items (invoice_id,service_id,description,qty,unit_price,line_total) VALUES (?,?,?,1,?,?)');
    const dx = [['صداع وإرهاق', 'ارتفاع ضغط الدم', 'قياس الضغط يومياً وتقليل الملح'], ['كحة وسخونية', 'التهاب الحلق', 'مضاد حيوي 5 أيام وسوائل'], ['حكة في الجلد', 'إكزيما', 'كريم مرطب وتجنب الصابون المعطر'],
      ['ألم في الضرس', 'تسوس عميق', 'حشو عصب على جلستين'], ['متابعة سكر', 'سكر النوع الثاني', 'تحليل سكر تراكمي بعد 3 شهور'], ['حبوب في الوش', 'حب الشباب', 'جلسات تنظيف وكريم موضعي']];
    let invNo = 0;
    for (let d = -90; d <= 0; d++) {
      const date = cairo(d);
      const dow = new Date(date + 'T12:00:00Z').getUTCDay();
      if (dow === 5) continue; // Friday off
      const count = d === 0 ? 4 : 3 + Math.floor(rnd() * 4);
      for (let k = 0; k < count; k++) {
        const di = Math.floor(rnd() * docs.length);
        const pt = pts[Math.floor(rnd() * pts.length)];
        const svc = svcs[pick(docSvc[di])];
        const hm = `${String(13 + k * 2 + (di % 2)).padStart(2, '0')}:${k % 2 ? '30' : '00'}`;
        const status = d === 0 ? (k < 2 ? 'done' : 'arrived') : rnd() < 0.08 ? 'no_show' : 'done';
        const aid = a.run(cid, pt.id, docs[di], svc.id, `${date} ${hm}`, svc.dur, status, rnd() < 0.3 ? 'online' : 'reception', `${date} 10:00:00`, status === 'done' && rnd() < 0.5 ? 4 + Math.round(rnd()) : null).lastInsertRowid;
        if (status !== 'done') continue;
        const [c, g, pl] = dx[di === 3 ? 3 : di === 2 ? (rnd() < 0.5 ? 2 : 5) : di === 1 ? 1 : (rnd() < 0.5 ? 0 : 4)];
        const vid = v.run(cid, pt.id, docs[di], aid, c, g, pl, `${115 + Math.floor(rnd() * 30)}/${72 + Math.floor(rnd() * 15)}`, 70 + Math.floor(rnd() * 20), 36.6, pt.kid ? 25 : 70 + Math.floor(rnd() * 25), `${date} ${hm}:00`).lastInsertRowid;
        if (!svc.price) continue;
        const total = svc.price;
        const insShare = pt.ins ? Math.round(total * pt.ins.pct) / 100 : 0;
        const share = Math.round((total - insShare) * 100) / 100;
        const unpaid = d > -20 && rnd() < 0.08;
        const iid = inv.run(cid, `INV-${date.slice(0, 4)}-${String(++invNo).padStart(5, '0')}`, pt.id, vid, `${date} ${hm}:00`, total, total, pt.ins ? pt.ins.id : null, insShare, share,
          unpaid ? 0 : share, pick(['نقدي', 'نقدي', 'فيزا', 'إنستاباي', 'فودافون كاش']), pt.ins ? 'pending' : null, unpaid ? 'issued' : 'paid').lastInsertRowid;
        it.run(iid, svc.id, svc.name, total, total);
      }
    }
    // Coming days, booked.
    for (let d = 1; d <= 6; d++) {
      const date = cairo(d);
      if (new Date(date + 'T12:00:00Z').getUTCDay() === 5) continue;
      for (let k = 0; k < 4; k++) {
        const di = (d + k) % docs.length, svc = svcs[docSvc[di][0]], pt = pts[(d * 5 + k * 3) % pts.length];
        a.run(cid, pt.id, docs[di], svc.id, `${date} ${String(14 + k * 2).padStart(2, '0')}:00`, svc.dur, k % 3 ? 'booked' : 'confirmed', k % 2 ? 'online' : 'reception', `${cairo(0)} 11:00:00`, null);
      }
    }
    // Egyptian week: the clinic works Saturday to Thursday evenings and closes on Friday.
    try {
      const hrs = db.prepare('INSERT INTO doctor_hours (clinic_id,user_id,dow,start,end) VALUES (?,?,?,?,?)');
      for (const doc of docs) for (const dow of [0, 1, 2, 3, 4, 6]) hrs.run(cid, doc, dow, '14:00', '22:00');
    } catch (e) { /* doctor_hours comes with the v12 tables */ }
    return cid;
  })();
}

module.exports = seedEgypt;
if (require.main === module) {
  const id = seedEgypt();
  console.log(id ? `Egypt demo clinic created (id ${id}). Login: admin@demo.eg or 01000100100` : 'Egypt demo clinic already exists.');
}
