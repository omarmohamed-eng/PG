// Demo data for the customisation and team tools: tags, extra fields, a visit form, a custom role, doctor hours,
// rules, promo codes, tasks, notes, staff messages, survey answers, goals and saved reports.
module.exports = function seedV12({ db, cid, riyadh }) {
  process.env.RULES_AUTO = '0';
  const users = db.prepare('SELECT id, name, role, specialty FROM users WHERE clinic_id=? ORDER BY id').all(cid);
  const by = (email) => db.prepare('SELECT id FROM users WHERE clinic_id=? AND email=?').get(cid, email).id;
  const admin = by('admin@demo.sa'), khalid = by('khalid@demo.sa'), noura = by('noura@demo.sa'), ahmed = by('ahmed@demo.sa'), reem = by('reem@demo.sa'), reception = by('reception@demo.sa');
  const acct = (users.find((u) => u.role === 'accountant') || {}).id;
  const base = db.prepare('SELECT id, name FROM patients WHERE clinic_id=? AND file_no BETWEEN 5001 AND 5100 ORDER BY file_no').all(cid);
  const now = (off = 0, t = '10:00:00') => `${riyadh(off)} ${t}`;

  // the booking page look and printing
  db.prepare('UPDATE clinics SET prefs=? WHERE id=?').run(JSON.stringify({
    booking: { cover: 'clinic', tagline: 'رعاية طبية قريبة منك، احجز في دقيقة', about: 'عيادة متعددة التخصصات في حي العليا: باطنية، أطفال، جلدية وتجميل، وأسنان. مواعيد مسائية وطبيبات للسيدات، ونتعامل مع أغلب شركات التأمين.', instagram: 'demo.clinic.sa', maps: 'https://maps.app.goo.gl/demo', showPrices: true,
      faq: [{ q: 'هل تقبلون التأمين؟', a: 'نعم، بوبا والتعاونية وميدغلف. أحضر بطاقة التأمين والهوية.' }, { q: 'هل يوجد طبيبات؟', a: 'نعم، د. نورة للأطفال ود. ريم للأسنان.' }, { q: 'أقدر ألغي الموعد؟', a: 'أكيد، ردّ على رسالة التأكيد أو كلمنا قبل الموعد بساعتين.' }] },
    print: { paper: '80', qr: true, footer: 'شكراً لزيارتكم، نتمنى لكم دوام الصحة', label: '50x25', labelPhone: true, labelDob: true },
  }), cid);

  // tags
  const tag = db.prepare('INSERT INTO tags (clinic_id, name, color) VALUES (?,?,?)');
  const T = { vip: tag.run(cid, 'VIP', 'amber').lastInsertRowid, pain: tag.run(cid, 'حساس للألم', 'violet').lastInsertRowid, late: tag.run(cid, 'متأخر في الدفع', 'red').lastInsertRowid,
    female: tag.run(cid, 'يفضل طبيبة', 'pink').lastInsertRowid, family: tag.run(cid, 'عائلة كاملة عندنا', 'teal').lastInsertRowid, back: tag.run(cid, 'رجع بعد غياب', 'green').lastInsertRowid };
  const setTags = db.prepare('UPDATE patients SET tags=? WHERE id=?');
  [[0, [T.vip, T.family]], [1, [T.female, T.family]], [2, [T.pain]], [3, [T.late]], [4, [T.vip]], [5, [T.female]], [6, [T.back]], [8, [T.pain, T.female]], [10, [T.late]], [12, [T.vip]]].forEach(([i, t]) => base[i] && setTags.run(JSON.stringify(t), base[i].id));

  // extra patient fields
  const fld = db.prepare('INSERT INTO custom_fields (clinic_id,label,type,options,required,sort) VALUES (?,?,?,?,?,?)');
  const F = { job: fld.run(cid, 'الوظيفة', 'text', '[]', 0, 1).lastInsertRowid, social: fld.run(cid, 'الحالة الاجتماعية', 'select', JSON.stringify(['أعزب', 'متزوج', 'مطلق', 'أرمل']), 0, 2).lastInsertRowid,
    smoke: fld.run(cid, 'مدخن', 'yesno', '[]', 0, 3).lastInsertRowid, heard: fld.run(cid, 'عرفتنا منين بالتفصيل', 'text', '[]', 0, 4).lastInsertRowid, old: fld.run(cid, 'رقم الملف في النظام القديم', 'text', '[]', 0, 5).lastInsertRowid };
  const jobs = ['معلمة', 'مهندس برمجيات', 'موظف بنك', 'طالبة جامعية', 'محاسب', 'ممرضة', 'رجل أعمال', 'متقاعد'];
  const setCustom = db.prepare('UPDATE patients SET custom=? WHERE id=?');
  base.slice(0, 16).forEach((p, i) => setCustom.run(JSON.stringify({ [F.job]: jobs[i % jobs.length], [F.social]: ['متزوج', 'أعزب', 'متزوج', 'متزوج'][i % 4], [F.smoke]: i % 5 === 2, ...(i % 3 === 0 ? { [F.heard]: ['إعلان سناب شات', 'صديقة رشحتنا', 'بحث قوقل'][i % 3] } : {}), [F.old]: 'A-' + (1200 + i * 7) }), p.id));

  // a clinic visit form
  db.prepare('INSERT INTO visit_templates (clinic_id,name,specialty,fields) VALUES (?,?,?,?)').run(cid, 'متابعة سكري', 'باطنية', JSON.stringify([
    { key: 'hba1c', label: 'السكر التراكمي HbA1c', type: 'number' }, { key: 'fbs', label: 'السكر الصائم', type: 'number' }, { key: 'hypo', label: 'نوبات هبوط من آخر زيارة', type: 'yesno' },
    { key: 'foot', label: 'فحص القدم', type: 'select', options: ['سليم', 'تنميل', 'جرح', 'يحتاج تحويل'] }, { key: 'eye', label: 'آخر فحص قاع العين', type: 'date' }, { key: 'diet', label: 'الالتزام بالحمية', type: 'select', options: ['ممتاز', 'متوسط', 'ضعيف'] }]));

  // a custom role for the reception
  const role = db.prepare('INSERT INTO custom_roles (clinic_id,name,base,perms) VALUES (?,?,?,?)').run(cid, 'استقبال (خصم لحد 10%)', 'reception', JSON.stringify({ void_invoice: false, export_data: false, max_discount_pct: 10 })).lastInsertRowid;
  db.prepare('INSERT INTO custom_roles (clinic_id,name,base,perms) VALUES (?,?,?,?)').run(cid, 'محاسب خارجي', 'accountant', JSON.stringify({ export_data: false, delete_records: false, void_invoice: false }));
  db.prepare('UPDATE users SET custom_role_id=? WHERE id=?').run(role, reception);

  // doctor hours, bios and a leave
  const hrs = db.prepare('INSERT INTO doctor_hours (clinic_id,user_id,dow,start,end) VALUES (?,?,?,?,?)');
  [0, 1, 2, 3, 4].forEach((d) => { hrs.run(cid, khalid, d, '09:00', '13:00'); hrs.run(cid, khalid, d, '16:00', '21:00'); });
  [0, 1, 2, 3].forEach((d) => hrs.run(cid, noura, d, '10:00', '18:00'));
  [1, 2, 3, 4].forEach((d) => hrs.run(cid, ahmed, d, '14:00', '21:00')); hrs.run(cid, ahmed, 6, '10:00', '16:00');
  const bio = db.prepare('UPDATE users SET bio=? WHERE id=?');
  bio.run('استشاري باطنية وسكري، زمالة الكلية الملكية بلندن، خبرة 15 سنة.', khalid);
  bio.run('أخصائية طب أطفال، متابعة النمو والتطعيمات وحساسية الأطفال.', noura);
  bio.run('أخصائي جلدية وتجميل، ليزر وتقشير وعلاج حب الشباب.', ahmed);
  bio.run('طبيبة أسنان عامة، تجميل وتبييض وحشوات تجميلية.', reem);
  db.prepare('INSERT INTO doctor_leaves (clinic_id,user_id,from_date,to_date,reason) VALUES (?,?,?,?,?)').run(cid, noura, riyadh(9), riyadh(11), 'مؤتمر طب الأطفال في جدة');

  // a WhatsApp text in the clinic's own words
  db.prepare('INSERT INTO message_templates (clinic_id,key,body) VALUES (?,?,?)').run(cid, 'reminder', 'أهلاً {name} 🌿 نذكّرك بموعدك في {clinic} يوم {date} الساعة {time} مع {doctor}. ردّ بـ "تم" للتأكيد، أو اكتب "تغيير" لو حابب موعد تاني.');

  // automation rules, run once so the log, the ready messages and the tasks have something
  const rule = db.prepare('INSERT INTO auto_rules (clinic_id,name,trigger,n,action,params,created_at) VALUES (?,?,?,?,?,?,?)');
  const R = [
    rule.run(cid, 'غاب مرتين: رسالة حجز جديد', 'noshow', 2, 'message', JSON.stringify({ template: 'noshow' }), now(-40)).lastInsertRowid,
    rule.run(cid, 'تهنئة عيد الميلاد', 'birthday', 0, 'message', JSON.stringify({ template: 'birthday' }), now(-40)).lastInsertRowid,
    rule.run(cid, 'فاتورة متأخرة 14 يوم: علامة متأخر في الدفع', 'unpaid', 14, 'tag', JSON.stringify({ tag_id: T.late }), now(-30)).lastInsertRowid,
    rule.run(cid, 'تقييم 2 أو أقل: تنبيه المدير', 'low_rating', 2, 'notify', JSON.stringify({ role: 'admin', text: '{fullname} قيّم الزيارة بتقييم قليل، كلمه' }), now(-20)).lastInsertRowid,
    rule.run(cid, 'ما جاش من 6 شهور: نرجّعه', 'inactive', 180, 'message', JSON.stringify({ template: 'recall' }), now(-10)).lastInsertRowid,
  ];
  const fakeApp = { get() {}, post() {}, put() {}, delete() {}, use() {} };
  const work = require('./work')(fakeApp, { auth: null, role: () => null, wrap: (f) => f, HttpError: Error, audit: () => {} });
  for (const id of R) { const r = db.prepare('SELECT * FROM auto_rules WHERE id=?').get(id); try { work.runRule(cid, r); } catch (e) { console.error('seed rule', e.message); } }
  // keep the ready list short and realistic: most were sent already
  const out = db.prepare("SELECT id FROM outbox WHERE clinic_id=? AND status='ready' ORDER BY id").all(cid);
  out.slice(6).forEach((o, i) => db.prepare("UPDATE outbox SET status='sent', sent_by=?, sent_at=? WHERE id=?").run(reception, now(-(i % 20), '11:30:00'), o.id));

  // promo codes and their use
  const promo = db.prepare('INSERT INTO promo_codes (clinic_id,code,name,kind,value,max_amount,min_total,starts,ends,max_uses,uses,services,new_only,season) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const derm = db.prepare("SELECT id FROM services WHERE clinic_id=? AND (name LIKE '%جلد%' OR name LIKE '%تقشير%' OR name LIKE '%ليزر%')").all(cid).map((s) => s.id);
  const P1 = promo.run(cid, 'WELCOME10', 'خصم أول زيارة', 'pct', 10, 100, null, riyadh(-90), null, null, 0, null, 1, null).lastInsertRowid;
  const P2 = promo.run(cid, 'SKIN20', 'عرض الجلدية والتجميل', 'pct', 20, 300, 200, riyadh(-45), riyadh(15), 200, 0, derm.length ? JSON.stringify(derm) : null, 0, null).lastInsertRowid;
  promo.run(cid, 'RAMADAN', 'عرض رمضان', 'pct', 15, 250, null, '2027-02-08', '2027-03-09', null, 0, null, 0, 'ramadan');
  promo.run(cid, 'KSA95', 'عرض اليوم الوطني', 'amount', 95, null, 300, '2026-09-18', '2026-09-28', 300, 0, null, 0, 'national');
  const invs = db.prepare("SELECT id, patient_id, subtotal FROM invoices WHERE clinic_id=? AND doc_type='invoice' AND status<>'void' AND issued_at >= ? ORDER BY id").all(cid, riyadh(-45));
  const use = db.prepare('INSERT INTO promo_uses (clinic_id,promo_id,invoice_id,patient_id,amount,created_at) VALUES (?,?,?,?,?,?)');
  let u1 = 0, u2 = 0;
  invs.forEach((i, n) => { if (n % 9 === 0) { use.run(cid, P1, i.id, i.patient_id, Math.min(100, Math.round(i.subtotal * 0.1)), now(-1)); u1++; } else if (n % 7 === 0) { use.run(cid, P2, i.id, i.patient_id, Math.min(300, Math.round(i.subtotal * 0.2)), now(-1)); u2++; } });
  db.prepare('UPDATE promo_codes SET uses=? WHERE id=?').run(u1, P1); db.prepare('UPDATE promo_codes SET uses=? WHERE id=?').run(u2, P2);

  // tasks
  const task = db.prepare('INSERT INTO tasks (clinic_id,title,notes,patient_id,assignee_id,created_by,due_date,priority,status,done_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  const p = (i) => (base[i] || base[0]).id;
  [['كلّم المريض بخصوص نتيجة تحليل الغدة', 'النتيجة TSH مرتفعة شوية، د. خالد عايز يشوفه', p(2), reception, khalid, riyadh(0), 'high'],
    ['اطلب موافقة بوبا على أشعة الرنين', null, p(4), reception, admin, riyadh(-1), 'high'],
    ['جهّز عرض سعر لجلسات الليزر (6 جلسات)', 'المريضة طلبت تقسيط على 3 شهور', p(5), reception, ahmed, riyadh(1), 'normal'],
    ['راجع فواتير التأمين المرفوضة لشهر نوفمبر', null, null, acct || admin, admin, riyadh(3), 'normal'],
    ['اتصل بشركة الصيانة لجهاز التعقيم', null, null, admin, admin, riyadh(0), 'normal'],
    ['متابعة ضغط المريض بعد تغيير الجرعة', 'يقيس في البيت ويبعت القراءات', p(0), khalid, khalid, riyadh(2), 'normal'],
    ['اطلب تطعيمات الإنفلونزا من المورد', 'باقي 6 جرعات بس', null, admin, noura, riyadh(-2), 'high'],
    ['جدّد عقد صيانة كرسي الأسنان', null, null, admin, reem, riyadh(10), 'normal'],
  ].forEach(([t, n, pid, a, c, due, pr]) => task.run(cid, t, n, pid, a, c, due, pr, 'open', null, now(-3)));
  task.run(cid, 'أرسل تقرير طبي للمريض لجهة العمل', null, p(1), reception, khalid, riyadh(-1), 'normal', 'done', now(-1, '13:20:00'), now(-2));
  task.run(cid, 'حدّث أسعار خدمات الأسنان', null, null, admin, admin, riyadh(-2), 'normal', 'done', now(-2, '18:00:00'), now(-5));

  // team notes on patients
  const note = db.prepare('INSERT INTO patient_notes (clinic_id,patient_id,user_id,body,pinned,created_at) VALUES (?,?,?,?,?,?)');
  note.run(cid, p(0), reception, 'بيفضل المواعيد بعد العصر، وبيجي مع والدته غالباً.', 1, now(-20));
  note.run(cid, p(0), khalid, 'وضّحت له أهمية الالتزام بدواء الضغط، هنراجع بعد أسبوعين.', 0, now(-6));
  note.run(cid, p(1), noura, 'حامل في الشهر السادس، أي دواء لازم يتراجع مع الطبيبة.', 1, now(-15));
  note.run(cid, p(2), ahmed, 'حساس جداً للألم، نستخدم كريم تخدير قبل أي جلسة بنص ساعة.', 1, now(-30));
  note.run(cid, p(3), admin, 'اتفقنا يسدد المتبقي على دفعتين، أول دفعة آخر الشهر.', 0, now(-4));

  // staff messages, a few still unread for the admin
  const msg = db.prepare('INSERT INTO staff_msgs (clinic_id,from_id,to_id,to_role,body,patient_id,created_at) VALUES (?,?,?,?,?,?,?)');
  const tnow = new Date(Date.now() + 3 * 3600e3);
  const ago = (min) => new Date(tnow - min * 60000).toISOString().slice(0, 19).replace('T', ' ');
  msg.run(cid, reception, khalid, null, 'المريض وصل ✅', p(0), ago(95));
  msg.run(cid, khalid, reception, null, 'ادخّل المريض اللي بعده', null, ago(80));
  msg.run(cid, ahmed, null, 'reception', 'محتاج الملف', p(2), ago(50));
  msg.run(cid, reception, admin, null, 'مندوب شركة المستلزمات مستني في الاستقبال', null, ago(22));
  msg.run(cid, khalid, admin, null, 'ممكن نزود مواعيد يوم الخميس؟ الطلب عالي', null, ago(9));

  // survey answers on rated visits of the last three months
  work.ensureQuestions(cid);
  const qs = db.prepare('SELECT * FROM survey_questions WHERE clinic_id=? ORDER BY sort').all(cid);
  const rated = db.prepare("SELECT id, rating, start_at FROM appointments WHERE clinic_id=? AND rating IS NOT NULL AND start_at >= ? ORDER BY id").all(cid, riyadh(-88));
  const ans = db.prepare('INSERT OR IGNORE INTO survey_answers (clinic_id,appointment_id,question_id,value,created_at) VALUES (?,?,?,?,?)');
  const texts = ['المواقف قليلة جنب العيادة', 'لو فيه مواعيد بعد العشا يكون أحسن', 'الدكتور ممتاز وشرح كل حاجة', 'الانتظار طول شوية', 'نتمنى تذكير قبل الموعد بيوم', 'الاستقبال لطيف جداً', 'التكييف كان بارد زيادة', 'سرعة في استلام نتايج التحاليل'];
  rated.forEach((a, n) => {
    if (n % 5 > 1) return;
    const at = a.start_at.slice(0, 10) + ' 20:00:00';
    for (const q of qs) {
      let v = null;
      if (q.type === 'nps') v = a.rating >= 5 ? [10, 9, 10, 9, 8][n % 5] : a.rating === 4 ? [8, 9, 7, 8][n % 4] : [5, 6, 4, 7][n % 4];
      if (q.type === 'choice') v = JSON.parse(q.options)[[0, 0, 1, 0, 1, 2, 0, 1, 3, 0, 1, 0][Math.floor(n / 5) % 12]];
      if (q.type === 'yesno') v = Math.floor(n / 5) % 9 === 4 ? 'لا' : 'نعم';
      if (q.type === 'stars') v = Math.max(1, Math.min(5, a.rating + ((Math.floor(n / 5) + q.id) % 3 === 0 ? -1 : 0) - (Math.floor(n / 5) % 17 === 3 ? 2 : 0)));
      if (q.type === 'text') v = n % 4 === 0 ? texts[(n / 4) % texts.length | 0] : null;
      if (v !== null && v !== undefined) ans.run(cid, a.id, q.id, String(v), at);
    }
  });

  // goals for this month: 10% above the last three months
  const month = riyadh(0).slice(0, 7);
  const r = (m, g) => work.runReport(cid, { metric: m, group: g, from: riyadh(-90), to: riyadh(-1) });
  const rev = r('revenue', 'doctor'), vis = r('visits', 'none'), np = r('new_patients', 'none');
  const goal = db.prepare('INSERT INTO goals (clinic_id,month,metric,user_id,target) VALUES (?,?,?,?,?)');
  goal.run(cid, month, 'revenue', null, Math.round((rev.total / 3) * 1.1 / 1000) * 1000);
  goal.run(cid, month, 'visits', null, Math.round((vis.total / 3) * 1.1));
  goal.run(cid, month, 'new_patients', null, Math.round((np.total / 3) * 1.15));
  goal.run(cid, month, 'rating', null, 4.6);
  goal.run(cid, month, 'noshow', null, 8);
  rev.rows.filter((x) => +x.key).forEach((x) => goal.run(cid, month, 'revenue', +x.key, Math.round((x.value / 3) * 1.1 / 500) * 500));

  // saved reports
  const sr = db.prepare('INSERT INTO saved_reports (clinic_id,user_id,name,config) VALUES (?,?,?,?)');
  sr.run(cid, admin, 'إيراد كل طبيب الشهر ده', JSON.stringify({ metric: 'revenue', group: 'doctor', period: 'month', chart: 'bar' }));
  sr.run(cid, admin, 'المرضى الجدد حسب المصدر', JSON.stringify({ metric: 'new_patients', group: 'source', period: '90', chart: 'donut' }));
  sr.run(cid, admin, 'أكتر الأيام زحمة', JSON.stringify({ metric: 'appointments', group: 'weekday', period: '90', chart: 'bar' }));
};
