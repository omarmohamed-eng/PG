// بيانات تجريبية لصالة واحدة حتى يمكن تجربة البرنامج فوراً.
// التشغيل: npm run seed   (لا يعمل إذا كانت الصالة التجريبية موجودة)
const fs = require('node:fs');
const path = require('node:path');
const { open } = require('./db');
const { hashPassword, today, addDays } = require('./server');

function seed(db = open()) {
  if (db.prepare("SELECT 1 FROM users WHERE phone = '0500000001'").get()) return false;
  const t = today(), pw = hashPassword('123456');
  const run = (sql, ...a) => Number(db.prepare(sql).run(...a).lastInsertRowid);

  const photo = (userId, n) => {
    const f = path.join(__dirname, 'seed-assets', `p${n}.jpg`);
    if (fs.existsSync(f)) db.prepare('UPDATE users SET photo = ?, photo_v = 1 WHERE id = ?').run(fs.readFileSync(f), userId);
  };

  const gym = run('INSERT INTO gyms (name, city, phone) VALUES (?,?,?)', 'نادي القمة', 'الرياض', '0500000001');
  photo(run("INSERT INTO users (gym_id, role, name, phone, password_hash) VALUES (?,'owner',?,?,?)", gym, 'خالد العتيبي', '0500000001', pw), 0);
  const coaches = [['سلطان الحربي', '0500000002', 'كمال أجسام'], ['ريم القحطاني', '0500000003', 'لياقة وتخسيس']]
    .map(([n, p, s]) => run("INSERT INTO users (gym_id, role, name, phone, password_hash, specialty) VALUES (?,'coach',?,?,?,?)", gym, n, p, pw, s));
  coaches.forEach((c, i) => photo(c, i + 1));
  const plans = [['شهر', 30, 250], ['3 شهور', 90, 650], ['سنة', 365, 2000]]
    .map(([n, d, p]) => ({ id: run('INSERT INTO plans (gym_id, name, days, price) VALUES (?,?,?,?)', gym, n, d, p), name: n, days: d, price: p }));

  // [الاسم، الجوال، المدرب، الهدف، الباقة، بدأ قبل كم يوم، المدفوع، الوزن الأول، الوزن الحالي]
  const members = [
    ['فهد الدوسري', '0500000010', 0, 'زيادة كتلة عضلية', 1, 40, 650, 72, 75.5],
    ['عبدالله الشهري', '0500000011', 0, 'تنشيف', 0, 25, 250, 94, 90],
    ['نورة السبيعي', '0500000012', 1, 'تخسيس 8 كيلو', 1, 60, 400, 78, 73.2],
    ['سارة المطيري', '0500000013', 1, 'لياقة عامة', 0, 27, 250, 61, 60],
    ['ماجد الغامدي', '0500000014', 0, 'قوة', 2, 120, 2000, 85, 88],
    ['يوسف الزهراني', '0500000015', 0, 'تخسيس', 0, 45, 250, 102, 99],
    ['هند العنزي', '0500000016', 1, 'شد الجسم', 0, 10, 100, 66, 65.4],
    ['تركي البقمي', '0500000017', null, 'لياقة عامة', 0, 3, 250, 80, 80],
  ];
  const days = ['السبت', 'الاثنين', 'الأربعاء'];
  members.forEach(([name, phone, ci, goal, pi, ago, paid, w0, w1], i) => {
    const coach = ci === null ? null : coaches[ci], plan = plans[pi];
    const id = run(`INSERT INTO users (gym_id, role, name, phone, password_hash, coach_id, goal, diet)
                    VALUES (?,'member',?,?,?,?,?,?)`, gym, name, phone, pw, coach, goal,
      coach ? 'الفطور: 3 بيضات + شوفان\nالغداء: صدر دجاج + رز + سلطة\nقبل التمرين: موزة + قهوة\nالعشاء: تونة + خبز بر\nماء: 3 لتر يومياً' : '');
    if (i < 7) photo(id, i + 3);
    db.prepare('UPDATE users SET gender = ? WHERE id = ?').run([2, 3, 6].includes(i) ? 'أنثى' : 'ذكر', id);
    const start = addDays(t, -ago);
    const sub = run(`INSERT INTO subscriptions (gym_id, member_id, plan_id, plan_name, start_date, end_date, price)
                     VALUES (?,?,?,?,?,?,?)`, gym, id, plan.id, plan.name, start, addDays(start, plan.days - 1), plan.price);
    run('INSERT INTO payments (gym_id, member_id, subscription_id, amount, method, paid_on) VALUES (?,?,?,?,?,?)',
      gym, id, sub, paid, i % 2 ? 'شبكة' : 'نقدي', start);
    for (let d = Math.min(ago, 20); d >= 0; d--) {
      if ((d + i) % 3 === 0 || (d === 0 && i > 3)) continue;
      run('INSERT OR IGNORE INTO checkins (gym_id, member_id, day, at) VALUES (?,?,?,?)', gym, id, addDays(t, -d), addDays(t, -d) + ' 17:30:00');
    }
    const steps = Math.min(5, Math.max(2, Math.floor(ago / 7)));
    for (let s = 0; s <= steps; s++) {
      run('INSERT INTO progress (gym_id, member_id, day, weight) VALUES (?,?,?,?)', gym, id,
        addDays(t, -Math.round(ago * (1 - s / steps))), Math.round((w0 + (w1 - w0) * s / steps) * 10) / 10);
    }
    if (coach) {
      const sets = [
        ['صدر وترايسبس', [['بنش برس', '4', '10', '60 كجم'], ['تجميع دمبل', '3', '12', '14 كجم'], ['ضغط ترايسبس بالحبل', '3', '15', '25 كجم']]],
        ['ظهر وبايسبس', [['سحب أمامي', '4', '10', '55 كجم'], ['تجديف بار', '4', '8', '50 كجم'], ['بايسبس دمبل', '3', '12', '12 كجم']]],
        ['أرجل وأكتاف', [['سكوات', '4', '8', '80 كجم'], ['دفع أرجل', '3', '12', '140 كجم'], ['ضغط أكتاف', '3', '10', '18 كجم']]],
      ];
      sets.forEach(([title, ex], k) => {
        const wid = run('INSERT INTO workouts (gym_id, member_id, coach_id, title, day, exercises, focus) VALUES (?,?,?,?,?,?,?)',
          gym, id, coach, title, days[k], JSON.stringify(ex.map(([n, s, r, w]) => ({ name: n, sets: s, reps: r, weight: w }))), ['chest', 'back', 'legs'][k]);
        if ((i + k) % 2 === 0) run('INSERT OR IGNORE INTO workout_logs (workout_id, member_id, day) VALUES (?,?,?)', wid, id, addDays(t, -(k + 1)));
      });
    }
  });
  // أعضاء إضافيون حتى تبدو الأرقام واقعية
  const firstNames = ['سعد', 'بندر', 'نايف', 'ريان', 'أنس', 'زياد', 'مشعل', 'وليد', 'هاني', 'سامي', 'لمى', 'جود', 'دانة', 'رهف', 'غادة', 'طلال', 'راكان', 'عمر', 'حمد', 'ثامر', 'ليان', 'شهد', 'بسام', 'مازن', 'فيصل', 'نواف', 'عادل', 'يزيد'];
  const lastNames = ['القرني', 'العمري', 'الشمري', 'الجهني', 'البلوي', 'العسيري', 'السلمي', 'الرشيدي', 'الحازمي', 'الثبيتي'];
  firstNames.forEach((fn, i) => {
    const plan = plans[i % 5 === 0 ? 2 : i % 3 === 0 ? 1 : 0], ago = (i * 5) % 27, coach = coaches[i % 3] ?? null;
    const id = run(`INSERT INTO users (gym_id, role, name, phone, password_hash, coach_id, goal, created_at) VALUES (?,'member',?,?,?,?,?,?)`,
      gym, `${fn} ${lastNames[i % lastNames.length]}`, '05011' + String(10000 + i), pw, coach, ['لياقة عامة', 'تخسيس', 'زيادة عضل'][i % 3], addDays(t, i % 3 === 0 ? -ago : -(60 + i * 4)) + ' 10:00:00');
    db.prepare('UPDATE users SET gender = ? WHERE id = ?').run(['لمى', 'جود', 'دانة', 'رهف', 'غادة', 'ليان', 'شهد'].includes(fn) ? 'أنثى' : 'ذكر', id);
    const start = addDays(t, -ago);
    const sub = run(`INSERT INTO subscriptions (gym_id, member_id, plan_id, plan_name, start_date, end_date, price) VALUES (?,?,?,?,?,?,?)`,
      gym, id, plan.id, plan.name, start, addDays(start, plan.days - 1), plan.price);
    run('INSERT INTO payments (gym_id, member_id, subscription_id, amount, method, paid_on) VALUES (?,?,?,?,?,?)', gym, id, sub, plan.price, i % 2 ? 'شبكة' : 'نقدي', start);
    // أعضاء بطلوا ييجوا: حضروا مرة في أول الاشتراك وبعدها اختفوا
    if ([3, 8, 13, 19].includes(i)) {
      run('INSERT OR IGNORE INTO checkins (gym_id, member_id, day, at) VALUES (?,?,?,?)', gym, id, addDays(start, 1), `${addDays(start, 1)} 19:10:00`);
      return;
    }
    for (let d = Math.min(ago, 6); d >= 0; d--) {
      if ((d * 3 + i) % 4 === 0 || (d === 0 && i % 2 === 0)) run('INSERT OR IGNORE INTO checkins (gym_id, member_id, day, at) VALUES (?,?,?,?)', gym, id, addDays(t, -d), `${addDays(t, -d)} ${String(6 + (i * 7) % 15).padStart(2, '0')}:${String((i * 13) % 60).padStart(2, '0')}:00`);
    }
  });
  // حضور الشهور اللي فاتت عشان التقارير وساعات الذروة تبان واقعية
  const allM = db.prepare("SELECT id FROM users WHERE gym_id = ? AND role = 'member'").all(gym).map((r) => r.id);
  const HRS = [6, 7, 8, 16, 17, 17, 18, 18, 19, 19, 20, 20, 21, 22];
  allM.forEach((mid, j) => { for (let d = 30; d <= 175; d++) if ((d + j) % 4 === 0) { const day = addDays(t, -d), h = HRS[(d * 3 + j * 5) % HRS.length]; run('INSERT OR IGNORE INTO checkins (gym_id, member_id, day, at) VALUES (?,?,?,?)', gym, mid, day, `${day} ${String(h).padStart(2, '0')}:${String((d * 7 + j) % 60).padStart(2, '0')}:00`); } });
  // دخل الشهور السابقة حتى يظهر الرسم البياني
  const first = db.prepare("SELECT id FROM users WHERE phone = '0500000014'").get().id;
  [[150, 17800], [120, 19600], [90, 18900], [60, 21400], [35, 13500]].forEach(([ago, amount]) =>
    run('INSERT INTO payments (gym_id, member_id, amount, method, paid_on, note) VALUES (?,?,?,?,?,?)', gym, first, amount, 'شبكة', addDays(t, -ago), 'اشتراكات سابقة'));

  [['كروس فت', 'السبت', '18:00', 12, 0, 'cross'], ['يوغا', 'الأحد', '19:30', 15, 1, 'yoga'], ['كروس فت', 'الاثنين', '18:00', 12, 0, 'cross'], ['لياقة جماعية', 'الاثنين', '20:00', 20, 1, 'group'], ['لياقة جماعية', 'الثلاثاء', '20:00', 20, 1, 'group'], ['تحمّل وكارديو', 'الخميس', '18:30', 10, 0, 'cardio']]
    .forEach(([title, day, time, cap, ci, ph]) => run('INSERT INTO classes (gym_id, coach_id, title, day, time, capacity, photo) VALUES (?,?,?,?,?,?,?)', gym, coaches[ci], title, day, time, cap, ph));
  // حجوزات تجريبية للحصص
  const memberIds = db.prepare("SELECT id FROM users WHERE gym_id = ? AND role = 'member' ORDER BY id").all(gym).map((r) => r.id);
  db.prepare('SELECT id, capacity FROM classes WHERE gym_id = ? ORDER BY id').all(gym).forEach((c, k) => {
    const count = Math.min(c.capacity, [10, 9, 7, 20, 14, 6][k % 6]);
    for (let j = 0; j < count; j++) run('INSERT OR IGNORE INTO bookings (class_id, member_id) VALUES (?,?)', c.id, memberIds[(j + k * 3 + 1) % memberIds.length]);
  });

  // ---------- مزايا يناير: تجميد، تجديد من التطبيق، هات صاحبك، أوقات الرجال والسيدات ----------
  const uid = (phone) => db.prepare('SELECT id FROM users WHERE phone = ?').get(phone).id;
  const subOf = (id) => db.prepare('SELECT * FROM subscriptions WHERE member_id = ? ORDER BY start_date DESC LIMIT 1').get(id);
  // طلب تجميد ينتظر الموافقة، وتجميد ساري حالياً
  const abd = uid('0500000011');
  run("INSERT INTO freezes (gym_id, member_id, subscription_id, start_date, days, reason, status) VALUES (?,?,?,?,?,?,'pending')", gym, abd, subOf(abd).id, addDays(t, 2), 7, 'سفر عمل');
  const fz = uid('0501110010'), fs0 = subOf(fz);
  run("INSERT INTO freezes (gym_id, member_id, subscription_id, start_date, days, reason, status, decided_at) VALUES (?,?,?,?,?,?,'approved',datetime('now'))", gym, fz, fs0.id, addDays(t, -2), 10, 'إصابة في الركبة');
  db.prepare('UPDATE subscriptions SET end_date = ? WHERE id = ?').run(addDays(fs0.end_date, 10), fs0.id);
  // طلب تجديد من التطبيق
  run('INSERT INTO renew_requests (gym_id, member_id, plan_id) VALUES (?,?,?)', gym, uid('0500000013'), plans[1].id);
  // دعوات "هات صاحبك" من فهد
  const fahad = uid('0500000010');
  const joined = run(`INSERT INTO users (gym_id, role, name, phone, password_hash, gender, goal, created_at) VALUES (?,'member',?,?,?,?,?,?)`, gym, 'محمد الحربي', '0502220001', pw, 'ذكر', 'لياقة عامة', addDays(t, -12) + ' 10:00:00');
  const js = run(`INSERT INTO subscriptions (gym_id, member_id, plan_id, plan_name, start_date, end_date, price) VALUES (?,?,?,?,?,?,?)`, gym, joined, plans[0].id, plans[0].name, addDays(t, -12), addDays(t, 17), plans[0].price);
  run('INSERT INTO payments (gym_id, member_id, subscription_id, amount, method, paid_on) VALUES (?,?,?,?,?,?)', gym, joined, js, plans[0].price, 'شبكة', addDays(t, -12));
  run('INSERT OR IGNORE INTO checkins (gym_id, member_id, day, at) VALUES (?,?,?,?)', gym, joined, addDays(t, -1), addDays(t, -1) + ' 18:20:00');
  const inv = (name, phone, status, visit, joinedId, created) => run(`INSERT INTO invites (gym_id, referrer_id, name, phone, token, status, visit_day, joined_member_id, reward_days, rewarded_at, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`, gym, fahad, name, phone, require('node:crypto').randomBytes(12).toString('base64url'), status, visit, joinedId, joinedId ? 7 : null, joinedId ? addDays(t, -12) + ' 10:05:00' : null, created + ' 09:00:00');
  inv('محمد الحربي', '0502220001', 'joined', addDays(t, -13), joined, addDays(t, -15));
  inv('عبدالرحمن الشمري', '0502220002', 'visited', addDays(t, -3), null, addDays(t, -4));
  inv('سلمان العمري', '0502220003', 'sent', null, null, addDays(t, -1));
  const fsub = subOf(fahad);
  db.prepare('UPDATE subscriptions SET end_date = ? WHERE id = ?').run(addDays(fsub.end_date, 7), fsub.id);
  // أوقات الرجال والسيدات: قسم الرجال من 5 الصبح لحد 2 الفجر، وقسم السيدات من 8 الصبح لـ 10 بالليل (الجمعة من 2 الظهر)
  for (let d = 0; d < 7; d++) {
    run('INSERT INTO gender_hours (gym_id, weekday, gender, start, end) VALUES (?,?,?,?,?)', gym, d, 'ذكر', '05:00', '02:00');
    run('INSERT INTO gender_hours (gym_id, weekday, gender, start, end) VALUES (?,?,?,?,?)', gym, d, 'أنثى', d === 5 ? '14:00' : '08:00', '22:00');
  }

  // ---------- الدفعة الكبيرة ----------
  const owner = uid('0500000001'), [c1, c2] = coaches;
  db.prepare("UPDATE gyms SET vat_number = '310123456700003' WHERE id = ?").run(gym);
  run("INSERT INTO users (gym_id, role, name, phone, password_hash, perm) VALUES (?,'owner',?,?,?,'reception')", gym, 'منى الشهري', '0500000004', pw);
  // متجر
  const prods = [['واي بروتين 2 كجم', 'مكملات', 320, 230, 14, 5], ['كرياتين 300 جم', 'مكملات', 140, 90, 4, 5], ['بار بروتين', 'سناكس', 12, 6, 60, 15], ['مياه 600 مل', 'مشروبات', 3, 1, 120, 30],
    ['مشروب طاقة', 'مشروبات', 9, 4, 40, 12], ['منشفة الصالة', 'إكسسوارات', 35, 15, 22, 5], ['قفازات تمرين', 'إكسسوارات', 60, 28, 9, 4], ['شيكر', 'إكسسوارات', 25, 9, 3, 5]]
    .map(([n, c, p, co, st, mi]) => ({ id: run('INSERT INTO products (gym_id, name, category, price, cost, stock, min_stock) VALUES (?,?,?,?,?,?,?)', gym, n, c, p, co, st, mi), n, p, co }));
  const memberIds2 = db.prepare("SELECT id FROM users WHERE gym_id = ? AND role = 'member' ORDER BY id").all(gym).map((r) => r.id);
  for (let d = 0; d < 26; d++) {
    for (let k = 0; k < 2 + (d % 3); k++) {
      const pr = prods[(d * 3 + k * 5) % prods.length], qty = pr.p < 15 ? 1 + ((d + k) % 3) : 1, day = addDays(t, -d), mid = memberIds2[(d * 7 + k) % memberIds2.length];
      const sid = run('INSERT INTO sales (gym_id, member_id, total, cost, method, day, by_user, at) VALUES (?,?,?,?,?,?,?,?)', gym, mid, pr.p * qty, pr.co * qty, k % 2 ? 'شبكة' : 'نقدي', day, owner, day + ' 18:00:00');
      run('INSERT INTO sale_items (sale_id, product_id, name, qty, price) VALUES (?,?,?,?,?)', sid, pr.id, pr.n, qty, pr.p);
      run("INSERT INTO payments (gym_id, member_id, amount, method, paid_on, note, kind) VALUES (?,?,?,?,?,?,'shop')", gym, mid, pr.p * qty, k % 2 ? 'شبكة' : 'نقدي', day, 'متجر: ' + pr.n + ' × ' + qty);
    }
  }
  // مصروفات آخر 6 شهور
  for (let i = 0; i < 6; i++) {
    const day = new Date(Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1 - i, 2)).toISOString().slice(0, 10);
    [['إيجار', 6000], ['رواتب', 5200], ['كهرباء ومياه', 900 + i * 60], ['تسويق', i % 2 ? 400 : 700], ['نظافة', 450]].forEach(([c, a]) => run('INSERT INTO expenses (gym_id, category, amount, day) VALUES (?,?,?,?)', gym, c, a, day));
  }
  // تدريب شخصي
  const pk = [['8 حصص', 8, 1200, 40], ['12 حصة', 12, 1650, 40], ['24 حصة', 24, 3000, 35]].map(([n, se, p, c]) => ({ id: run('INSERT INTO pt_packages (gym_id, name, sessions, price, commission) VALUES (?,?,?,?,?)', gym, n, se, p, c), n, se, p, c }));
  [[fahad, c1, 1, 7], [uid('0500000012'), c2, 0, 5], [uid('0500000014'), c1, 2, 10]].forEach(([mid, cid, pi, used]) => {
    const p = pk[pi], start = addDays(t, -22);
    const ps = run('INSERT INTO pt_subs (gym_id, member_id, coach_id, name, sessions, price, commission, created_day) VALUES (?,?,?,?,?,?,?,?)', gym, mid, cid, p.n, p.se, p.p, p.c, start);
    run("INSERT INTO payments (gym_id, member_id, amount, method, paid_on, note, kind) VALUES (?,?,?,?,?,?,'pt')", gym, mid, p.p, 'شبكة', start, 'تدريب شخصي: ' + p.n);
    for (let k = 0; k < used; k++) run('INSERT INTO pt_sessions (pt_sub_id, day, note) VALUES (?,?,?)', ps, addDays(start, 1 + k * 3 > 22 ? 22 : 1 + k * 2), ['صدر وترايسبس', 'أرجل', 'ظهر', 'كارديو وبطن'][k % 4]);
  });
  // أكواد خصم
  run("INSERT INTO codes (gym_id, code, kind, value, max_uses, used, expires) VALUES (?,?,?,?,?,?,?)", gym, 'RAMADAN25', 'pct', 25, 100, 12, addDays(t, 60));
  run("INSERT INTO codes (gym_id, code, kind, value, max_uses, used, expires) VALUES (?,?,?,?,?,?,?)", gym, 'NEW50', 'amount', 50, 0, 4, null);
  // عملاء محتملين
  [['بدر العتيبي', '0503330001', 'إنستجرام', 'new', 0, 'سأل عن باقة 3 شهور'], ['خالد المالكي', '0503330002', 'زيارة', 'contacted', 0, 'هيجي يجرب يوم الأحد'], ['أسماء القرشي', '0503330003', 'سناب شات', 'trial', 1, 'جربت حصة اليوغا وعجبتها'],
    ['منصور الدوسري', '0503330004', 'جوجل', 'new', -1, 'اتصل يسأل عن المواعيد'], ['رنا السبيعي', '0503330005', 'صاحبة عضوة', 'lost', 5, 'السعر عالي عليها'], ['سعود الحربي', '0503330006', 'زيارة', 'contacted', 2, 'محتاج تدريب شخصي']]
    .forEach(([n, p, src, st, nd, note]) => run('INSERT INTO leads (gym_id, name, phone, source, status, note, next_day, created_at) VALUES (?,?,?,?,?,?,?,?)', gym, n, p, src, st, note, addDays(t, nd), addDays(t, -3 - nd) + ' 10:00:00'));
  // تحديات
  const mStart = t.slice(0, 8) + '01';
  run('INSERT INTO challenges (gym_id, title, kind, target, start_day, end_day, reward, photo) VALUES (?,?,?,?,?,?,?,?)', gym, 'تحدي 20 يوم حضور', 'checkins', 20, mStart, addDays(mStart, 30), 'شيكر + أسبوع مجاني', 'cardio');
  run('INSERT INTO challenges (gym_id, title, kind, target, start_day, end_day, reward, photo) VALUES (?,?,?,?,?,?,?,?)', gym, 'خلّص 10 تمارين من برنامجك', 'workouts', 10, addDays(t, -10), addDays(t, 20), 'بار بروتين لكل واحد يكمل', 'chest');
  // حضور الحصص وقائمة انتظار للحصة المكتملة
  const cls = db.prepare('SELECT * FROM classes WHERE gym_id = ? ORDER BY id').all(gym);
  cls.forEach((c) => db.prepare('SELECT member_id FROM bookings WHERE class_id = ?').all(c.id).slice(0, 5).forEach((b, j) => run('INSERT OR IGNORE INTO class_attendance (class_id, member_id, day) VALUES (?,?,?)', c.id, b.member_id, addDays(t, -7 + (j % 2)))));
  const full = cls.find((c) => db.prepare('SELECT COUNT(*) v FROM bookings WHERE class_id = ?').get(c.id).v >= c.capacity);
  if (full) memberIds2.filter((id) => !db.prepare('SELECT 1 FROM bookings WHERE class_id = ? AND member_id = ?').get(full.id, id)).slice(0, 3).forEach((id) => run('INSERT OR IGNORE INTO class_waitlist (class_id, member_id) VALUES (?,?)', full.id, id));
  // قياسات InBody لفهد
  db.prepare('UPDATE progress SET body_fat = ?, muscle = ?, water = ?, visceral = ?, waist = ? WHERE member_id = ? AND id = (SELECT MIN(id) FROM progress WHERE member_id = ?)').run(19.5, 33.2, 55.1, 8, 86, fahad, fahad);
  db.prepare('UPDATE progress SET body_fat = ?, muscle = ?, water = ?, visceral = ?, waist = ? WHERE member_id = ? AND id = (SELECT MAX(id) FROM progress WHERE member_id = ?)').run(16.8, 35.6, 57.4, 6, 82, fahad, fahad);
  // قوالب تمارين
  [['ضغط علوي للمبتدئين', 'chest', [['بنش برس', '3', '12', '40 كجم'], ['ضغط دمبل مائل', '3', '12', '12 كجم'], ['تفتيح كيبل', '3', '15', '10 كجم']]],
    ['يوم أرجل قوي', 'legs', [['سكوات', '5', '5', '90 كجم'], ['رفعة رومانية', '4', '8', '70 كجم'], ['طعنات دمبل', '3', '12', '16 كجم'], ['سمانة واقف', '4', '15', '40 كجم']]],
    ['كارديو حرق 30 دقيقة', 'cardio', [['مشي سريع مائل', '1', '10 د', ''], ['دراجة فترات', '6', '1 د', ''], ['حبل مقاومة', '4', '40 ث', '']]]]
    .forEach(([title, f, ex], k) => run('INSERT INTO workout_templates (gym_id, coach_id, title, focus, exercises) VALUES (?,?,?,?,?)', gym, k === 2 ? c2 : c1, title, f, JSON.stringify(ex.map(([n, se, r, w]) => ({ name: n, sets: se, reps: r, weight: w })))));
  // أجهزة
  [['جهاز مشي 1', 'الكارديو', 'ok', -20, 90], ['جهاز مشي 2', 'الكارديو', 'broken', -40, 90], ['دراجة ثابتة', 'الكارديو', 'ok', -95, 90], ['جهاز ضغط الأرجل', 'الأوزان', 'ok', -10, 120],
    ['كيبل كروس', 'الأوزان', 'maintenance', -130, 120], ['جهاز سحب أمامي', 'الأوزان', 'ok', -60, 120], ['تكييف الصالة الرئيسية', 'عام', 'ok', -170, 180]]
    .forEach(([n, a, st, ls, ev]) => { const id = run('INSERT INTO equipment (gym_id, name, area, status, last_service, every_days) VALUES (?,?,?,?,?,?)', gym, n, a, st, addDays(t, ls), ev); if (st === 'broken') run('INSERT INTO equipment_logs (equipment_id, day, kind, note, by_user) VALUES (?,?,?,?,?)', id, addDays(t, -1), 'broken', 'السير بيقف فجأة', c1); });
  // تقييمات المدربين
  const m0 = t.slice(0, 7);
  [[c1, fahad, 5, 'كابتن سلطان محترم جداً وبيتابع معايا كل تمرين'], [c1, uid('0500000014'), 5, ''], [c1, uid('0500000011'), 4, 'ممتاز بس يا ريت متابعة أكتر للأكل'], [c2, uid('0500000012'), 5, 'كابتن ريم غيرت حياتي'], [c2, uid('0500000013'), 4, '']]
    .forEach(([c, m, st, cm]) => run('INSERT INTO coach_ratings (gym_id, coach_id, member_id, stars, comment, month) VALUES (?,?,?,?,?,?)', gym, c, m, st, cm, m0));
  // أعياد ميلاد
  db.prepare('UPDATE users SET birthday = ? WHERE id = ?').run(String(+t.slice(0, 4) - 27) + t.slice(4), uid('0500000013'));
  db.prepare('UPDATE users SET birthday = ? WHERE id = ?').run(String(+t.slice(0, 4) - 31) + addDays(t, 3).slice(4), uid('0500000014'));
  db.prepare('UPDATE users SET birthday = ? WHERE id = ?').run('1998-03-14', fahad);
  // سجل عمليات تجريبي
  [['POST', '/members/' + fahad + '/subscriptions', -2], ['POST', '/sales', -1], ['POST', '/freezes/1/approve', -1], ['PUT', '/settings', 0]].forEach(([m, p, d]) => run('INSERT INTO audit (gym_id, user_id, method, path, at) VALUES (?,?,?,?,?)', gym, owner, m, p, addDays(t, d) + ' 09:30:00'));
  // جلسات تمرين بالأوزان لفهد (أرقام قياسية وحجم أسبوعي)
  const fw = db.prepare('SELECT id, title, exercises FROM workouts WHERE member_id = ? ORDER BY id').all(fahad);
  for (let k = 0; k < 18; k++) {
    const wk = fw[k % fw.length], ago = 52 - k * 3, day = addDays(t, -ago), ex = JSON.parse(wk.exercises), sets = [];
    ex.forEach((e) => { const base = parseFloat(e.weight) || 20, w = Math.round((base * (0.85 + k * 0.012)) * 2) / 2; for (let sn = 1; sn <= (+e.sets || 3); sn++) sets.push([e.name, sn, w, Math.max(5, (+e.reps || 10) - (sn > 2 ? 2 : 0))]); });
    const vol = sets.reduce((a, x) => a + x[2] * x[3], 0);
    const sid = run('INSERT INTO workout_sessions (gym_id, member_id, workout_id, title, day, duration, volume, sets) VALUES (?,?,?,?,?,?,?,?)', gym, fahad, wk.id, wk.title, day, 2700 + (k % 4) * 300, vol, sets.length);
    sets.forEach((x) => run('INSERT INTO workout_sets (session_id, member_id, day, exercise, set_no, weight, reps) VALUES (?,?,?,?,?,?,?)', sid, fahad, day, ...x));
  }
  // الأكل: بيانات جسم ونظام غذائي ويوميات أكل ومية لكام متدرب
  const N = require('./nutrition'), { FOODS } = require('./public/foods'), FD = Object.fromEntries(FOODS.map((f) => [f.id, f]));
  const logFood = (m, day, meal, id, g, src = '') => { const f = FD[id], k = g / 100; run('INSERT INTO food_logs (gym_id, member_id, day, meal, food_id, name, grams, kcal, protein, carbs, fat, source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', gym, m, day, meal, id, f.ar, g, Math.round(f.kcal * k * 10) / 10, Math.round(f.p * k * 10) / 10, Math.round(f.c * k * 10) / 10, Math.round(f.f * k * 10) / 10, src); };
  const bodies = [[fahad, 'm', 28, 178, 82, 'mid', 'lose', c1], [uid('0500000011'), 'm', 34, 172, 91, 'light', 'lose', c1], [uid('0500000013'), 'f', 27, 162, 64, 'mid', 'keep', c2], [uid('0500000014'), 'm', 24, 181, 70, 'high', 'gain', c1]];
  for (const [m, sex, age, height, weight, activity, goal, by] of bodies) {
    const tg = N.targets({ sex, age, height, weight, activity, goal }), plan = N.generatePlan(tg);
    run('INSERT INTO body_profiles (member_id, gym_id, sex, age, height, weight, activity, goal, kcal, protein, carbs, fat, water, set_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)', m, gym, sex, age, height, weight, activity, goal, tg.kcal, tg.protein, tg.carbs, tg.fat, tg.water, by);
    run('INSERT INTO meal_plans (member_id, gym_id, meals, by_user) VALUES (?,?,?,?)', m, gym, JSON.stringify(plan), by);
    const good = m === fahad ? 6 : m === uid('0500000013') ? 4 : m === uid('0500000014') ? 2 : 1;
    for (let d = 1; d <= 6; d++) {
      if (d > good) continue;
      const day = addDays(t, -d);
      for (const pm of plan) { if (pm.meal === 'dinner' && d % 3 === 0) continue; run('INSERT INTO plan_checks (member_id, day, meal) VALUES (?,?,?)', m, day, pm.meal); pm.items.forEach((i) => logFood(m, day, pm.meal, i.food_id, i.grams, 'plan')); }
      if (d % 2) logFood(m, day, 'snack', 'dates', 24); if (d === 2) logFood(m, day, 'dinner', 'shawarma_chicken', 250);
      run('INSERT INTO water_logs (member_id, day, cups) VALUES (?,?,?)', m, day, Math.max(3, tg.water - (d % 3)));
    }
  }
  // النهارده لفهد: الفطار متعلّم عليه، وقهوة، و5 كوبايات مية
  const fp = N.generatePlan(N.targets({ sex: 'm', age: 28, height: 178, weight: 82, activity: 'mid', goal: 'lose' }));
  run('INSERT INTO plan_checks (member_id, day, meal) VALUES (?,?,?)', fahad, t, 'breakfast');
  fp.find((x) => x.meal === 'breakfast').items.forEach((i) => logFood(fahad, t, 'breakfast', i.food_id, i.grams, 'plan'));
  logFood(fahad, t, 'snack', 'spanish_latte', 350);
  run('INSERT INTO water_logs (member_id, day, cups) VALUES (?,?,?)', fahad, t, 5);
  run('INSERT INTO meal_favs (member_id, name, items, uses) VALUES (?,?,?,?)', fahad, 'فطاري المعتاد', JSON.stringify([{ food_id: 'egg', grams: 150 }, { food_id: 'oats', grams: 60 }, { food_id: 'banana', grams: 120 }]), 4);
  run('INSERT INTO meal_favs (member_id, name, items, uses) VALUES (?,?,?,?)', fahad, 'سناك بعد التمرين', JSON.stringify([{ food_id: 'whey', grams: 30 }, { food_id: 'milk_low', grams: 250 }, { food_id: 'dates_medjool', grams: 48 }]), 2);
  // تمارين سريعة
  [[9, 'جسم كامل في 10 دقايق', 10], [5, 'بطن 10 دقايق', 10], [16, 'حرق دهون 20 دقيقة', 20]].forEach(([ago, ti, mi]) => run("INSERT INTO workout_sessions (gym_id, member_id, workout_id, title, day, duration, volume, sets, kind) VALUES (?,?,NULL,?,?,?,0,10,'quick')", gym, fahad, ti, addDays(t, -ago), mi * 60));
  // شات بين فهد ومدربه
  const msg = (f, to, body, mins) => run("INSERT INTO messages (gym_id, from_id, to_id, body, read, created_at) VALUES (?,?,?,?,1,datetime('now', ?))", gym, f, to, body, `-${mins} minutes`);
  msg(fahad, c1, 'كابتن، أنا مش بحب التونة. أبدلها بإيه في العشا؟', 300);
  msg(c1, fahad, 'بدّلها من زرار التبديل جنب الصنف. الفراخ أو جبنة القريش هيبقوا بنفس البروتين', 290);
  msg(fahad, c1, 'تمام، بدّلتها بقريش 👌', 280);
  msg(c1, fahad, 'عاش يا فهد، شفت إنك كسرت رقمك في البنش. كمّل كده 💪', 60);
  run("INSERT INTO messages (gym_id, from_id, to_id, body, read, created_at) VALUES (?,?,?,?,0,datetime('now', '-20 minutes'))", gym, uid('0500000011'), c1, 'كابتن، ركبتي بتوجعني في السكوات. أعمل إيه؟');
  run("INSERT INTO exercise_videos (gym_id, name, url) VALUES (?,?,?)", gym, 'سكوات', 'https://www.youtube.com/results?search_query=squat+form');

  // v6: العروض، الحملات، الشكاوى، العادات، البرامج الجاهزة، الموسيقى، ورسايل المالك والمدرب
  const off = (kind, title, body, price, old, code, photo, until) => run('INSERT INTO offers (gym_id, kind, title, body, price, old_price, code, photo, until) VALUES (?,?,?,?,?,?,?,?,?)', gym, kind, title, body, price, old, code, photo, until);
  const o1 = off('offer', 'جدّد 3 شهور وخد الشهر الرابع هدية', 'العرض للمشتركين الحاليين قبل ما اشتراكهم يخلص', 899, 1199, 'RENEW4', 'gym', addDays(t, 20));
  off('service', 'جلسة InBody وتحليل جسم مع المدرب', 'قياس الدهون والعضل والمية، وخطة على النتيجة', 49, 99, '', 'yoga', null);
  off('service', 'استشارة تغذية خاصة 30 دقيقة', 'مع أخصائي التغذية: نظام على مقاسك وأكلك المفضل', 120, null, '', 'food', null);
  off('offer', 'هات صاحبك واتمرنوا سوا بخصم 20%', 'لما تشتركوا الاتنين في نفس اليوم', null, null, 'DUO20', 'group', addDays(t, 30));
  run('INSERT INTO offer_requests (gym_id, offer_id, member_id) VALUES (?,?,?)', gym, o1, uid('0500000011'));
  const camp = (by, title, body, seg, days, offer, sent, hrs) => run("INSERT INTO campaigns (gym_id, by_user, title, body, segment, days, offer_id, sent_at, sent, created_at) VALUES (?,?,?,?,?,?,?,datetime('now', ?),?,datetime('now', ?))", gym, by, title, body, seg, days, offer, `-${hrs} hours`, sent, `-${hrs} hours`);
  camp(owner, 'جدّد دلوقتي وخد الشهر الرابع هدية 🔥', 'العرض لحد آخر الشهر', 'ending', 14, o1, 6, 26);
  camp(owner, 'حصة كروس فيت جديدة كل خميس', 'احجز مكانك من التطبيق', 'all', null, null, 37, 50);
  camp(c1, 'بكرة تمرين رجل، جهّز نفسك 💪', '', 'all', null, null, 4, 8);
  run("INSERT INTO complaints (gym_id, member_id, about, target_id, target_name, body, status, created_at) VALUES (?,?,?,?,?,?,?,datetime('now','-3 hours'))", gym, uid('0500000013'), 'coach', c2, 'ريم القحطاني', 'الكابتن بتتأخر على الحصة الخاصة ربع ساعة أكتر من مرة', 'new');
  run("INSERT INTO complaints (gym_id, member_id, about, target_name, body, status, reply, created_at) VALUES (?,?,?,?,?,?,?,datetime('now','-2 days'))", gym, fahad, 'place', '', 'جهاز المشي رقم 2 بيقف فجأة وأنا بجري', 'closed', 'شكراً يا فهد، الجهاز اتصلّح امبارح ✅');
  for (let d = 0; d < 7; d++) { const day = addDays(t, -d); if (d !== 2) run('INSERT INTO habit_logs (member_id, day, key, value) VALUES (?,?,?,?)', fahad, day, 'sleep', [7, 8, 6, 7.5, 8, 6.5, 7][d]); run('INSERT INTO habit_logs (member_id, day, key, value) VALUES (?,?,?,?)', fahad, day, 'steps', [6, 9, 8, 10, 7, 8, 5][d]); if (d % 3 !== 1) run('INSERT INTO habit_logs (member_id, day, key, value) VALUES (?,?,?,?)', fahad, day, 'creatine', 1); }
  run("UPDATE users SET habits = 'sleep,steps,stretch,creatine,whey' WHERE id = ?", fahad);
  run("UPDATE gyms SET playlist = ? WHERE id = ?", 'https://open.spotify.com/playlist/37i9dQZF1DX76Wlfdnj7AP', gym);
  { const { PROGRAMS } = require('./public/programs'), pg = PROGRAMS.find((x) => x.key === 'glutes'), m = uid('0500000013');
    for (const [day, ar, , ex] of pg.days) run('INSERT INTO workouts (gym_id, member_id, coach_id, title, day, exercises, focus, program) VALUES (?,?,?,?,?,?,?,?)', gym, m, c2, ar, day, JSON.stringify(ex.map(([name, sets, reps]) => ({ name, sets: String(sets), reps, weight: '' }))), pg.img, pg.key);
    run('INSERT INTO program_enroll (member_id, program, start_day) VALUES (?,?,?)', m, pg.key, addDays(t, -10)); }
  msg(owner, c1, 'كابتن سلطان، عايزين نزود حصص الكروس فيت الأسبوع الجاي', 180);
  msg(c1, owner, 'تمام يا أستاذ خالد، هعمل جدول وأبعتهولك النهارده', 170);

  // v8: الباقات المرنة، المرافق، الفعاليات، المكافآت، المجتمع، الجري، القياسات، الاستشفاء، الإصابات، زميل التمرين، تمرين المدرب
  run("INSERT INTO plans (gym_id, name, days, price, kind, visits, note) VALUES (?,?,?,?,?,?,?)", gym, 'باقة 12 زيارة', 60, 450, 'visits', 12, 'تستخدمها على راحتك خلال شهرين');
  run("INSERT INTO plans (gym_id, name, days, price, kind, hours, note) VALUES (?,?,?,?,?,?,?)", gym, 'الأوقات الهادية (الصبح)', 30, 199, 'offpeak', '06:00-15:00', 'من 6 الصبح لـ 3 العصر');
  run("INSERT INTO plans (gym_id, name, days, price, kind, note) VALUES (?,?,?,?,?,?)", gym, 'باقة طلاب', 30, 179, 'student', 'بالكارنيه الجامعي');
  run("INSERT INTO plans (gym_id, name, days, price, kind, note) VALUES (?,?,?,?,?,?)", gym, 'عائلية (4 أفراد)', 90, 1899, 'family', 'لحد 4 أفراد من نفس العيلة');
  run("UPDATE gyms SET fields = ?, tagline = ? WHERE id = ?", JSON.stringify([{ key: 'blood', label: 'فصيلة الدم', type: 'select', opts: ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'] }, { key: 'source', label: 'عرفنا منين', type: 'select', opts: ['إنستجرام', 'صاحب', 'جوجل', 'سناب شات', 'زيارة'] }, { key: 'emergency', label: 'رقم للطوارئ', type: 'text', opts: [] }]), 'اتمرن صح، وشوف الفرق', gym);
  run("UPDATE users SET fields = ? WHERE id = ?", JSON.stringify({ blood: 'O+', source: 'إنستجرام', emergency: '0555000111' }), fahad);
  const fac = (name, kind, slot, open, close, cap, price) => run('INSERT INTO facilities (gym_id, name, kind, slot_min, open, close, cap, price) VALUES (?,?,?,?,?,?,?,?)', gym, name, kind, slot, open, close, cap, price);
  const padel = fac('ملعب بادل 1', 'court', 60, '07:00', '23:00', 1, 120); fac('ملعب اسكواش', 'court', 45, '08:00', '22:00', 1, 60); const sauna = fac('الساونا والجاكوزي', 'sauna', 30, '10:00', '22:00', 4, 0);
  fac('خزنة شخصية', 'locker', 120, '06:00', '23:00', 30, 0); fac('فوطة نظيفة', 'towel', 120, '06:00', '23:00', 50, 0);
  run('INSERT INTO fac_bookings (gym_id, facility_id, member_id, day, start) VALUES (?,?,?,?,?)', gym, padel, fahad, addDays(t, 1), '19:00');
  run('INSERT INTO fac_bookings (gym_id, facility_id, member_id, day, start) VALUES (?,?,?,?,?)', gym, padel, uid('0500000011'), t, '21:00');
  run('INSERT INTO fac_bookings (gym_id, facility_id, member_id, day, start) VALUES (?,?,?,?,?)', gym, sauna, uid('0500000014'), t, '20:00');
  const ev = (title, body, photo, d, time, place, cap, price) => run('INSERT INTO events (gym_id, title, body, photo, day, time, place, cap, price) VALUES (?,?,?,?,?,?,?,?,?)', gym, title, body, photo, addDays(t, d), time, place, cap, price);
  const e1 = ev('بطولة الديدليفت الشهرية', 'كل واحد ياخد 3 محاولات، والأوزان حسب فئة الوزن. فيه جوايز للتلاتة الأوائل', 'back', 6, '19:00', 'صالة الأوزان', 24, 0);
  ev('يوم مفتوح: هات عيلتك', 'تجربة مجانية للعيلة، وقياس InBody ببلاش', 'group', 10, '17:00', 'الصالة كلها', 0, 0);
  const e3 = ev('جري جماعي 5 كيلو', 'نتجمع قدام الصالة ونجري سوا على الكورنيش', 'cardio', 3, '06:30', 'قدام الصالة', 40, 0);
  for (const ph of ['0500000010', '0500000011', '0500000014', '0501110000', '0501110001']) run('INSERT INTO event_rsvp (event_id, member_id) VALUES (?,?)', e1, uid(ph));
  for (const ph of ['0500000015', '0501110002', '0501110003']) run('INSERT INTO event_rsvp (event_id, member_id) VALUES (?,?)', e3, uid(ph));
  const rw = (title, body, cost, icon, stock) => run('INSERT INTO rewards (gym_id, title, body, cost, icon, stock) VALUES (?,?,?,?,?,?)', gym, title, body, cost, icon, stock);
  rw('شيك بروتين من الكافيه', 'أي نكهة تختارها', 150, 'cup-soda', null); rw('فوطة الصالة', 'فوطة رياضية بلوجو الصالة', 300, 'shirt', 20);
  const rwDay = rw('يوم مجاني لصاحبك', 'تصريح يوم كامل لأي حد تختاره', 400, 'ticket', null); rw('جلسة InBody', 'قياس كامل وشرح مع المدرب', 500, 'activity', null); rw('خصم 10% على التجديد', 'على أي باقة', 900, 'badge-percent', null);
  run("INSERT INTO points (gym_id, member_id, pts, reason, ref, created_at) VALUES (?,?,?,?,?,datetime('now','-12 days'))", gym, fahad, 100, 'challenge', 'demo-ch1');
  run("INSERT INTO redemptions (gym_id, member_id, reward_id, title, cost, status, code, created_at) VALUES (?,?,?,?,?,?,?,datetime('now','-3 hours'))", gym, uid('0500000011'), rwDay, 'يوم مجاني لصاحبك', 400, 'new', 'RW-7Q2K9A');
  const post = (user, kind, body, hrs, photo) => run("INSERT INTO posts (gym_id, user_id, kind, body, created_at, pinned) VALUES (?,?,?,?,datetime('now', ?),?)", gym, user, kind, body, `-${hrs} hours`, photo || 0);
  const p1 = post(owner, 'news', 'من أول الشهر الجاي: ملعب بادل جديد وساونا. الحجز من التطبيق بضغطة 🎾', 30, 1);
  const p2 = post(fahad, 'win', 'أخيراً 100 كيلو بنش برس 💪 شكراً كابتن سلطان', 5);
  const p3 = post(c1, 'post', 'نصيحة اليوم: نام 7 ساعات على الأقل، العضلة بتكبر وانت نايم مش وانت بتتمرن', 20);
  const p4 = post(uid('0500000014'), 'post', 'مين جاي جري الجمعة الصبح؟ 🏃', 9);
  for (const [pp, us] of [[p2, ['0500000011', '0500000014', '0500000015', '0501110000', '0501110003']], [p1, ['0500000010', '0500000011']], [p3, ['0500000010', '0500000016', '0500000012']], [p4, ['0500000015']]]) for (const ph of us) run('INSERT INTO post_likes (post_id, user_id) VALUES (?,?)', pp, uid(ph));
  run('INSERT INTO post_likes (post_id, user_id) VALUES (?,?)', p2, c1);
  const com = (pp, user, body) => run('INSERT INTO post_comments (post_id, user_id, body) VALUES (?,?,?)', pp, user, body);
  com(p2, c1, 'عاش يا بطل، اللي بعده 110 🔥'); com(p2, uid('0500000011'), 'مبروك يا فهد'); com(p4, fahad, 'أنا جاي إن شاء الله');
  for (const [d, km, mins] of [[1, 5.2, 29], [3, 3.1, 18], [6, 7.0, 41], [9, 4.4, 25]]) run('INSERT INTO runs (gym_id, member_id, day, kind, meters, secs, path) VALUES (?,?,?,?,?,?,?)', gym, fahad, addDays(t, -d), 'run', km * 1000, mins * 60, '[]');
  for (const [ph, km] of [['0500000014', 18], ['0500000015', 9], ['0501110003', 12], ['0500000011', 4]]) run('INSERT INTO runs (gym_id, member_id, day, kind, meters, secs, path) VALUES (?,?,?,?,?,?,?)', gym, uid(ph), addDays(t, -2), 'run', km * 1000, km * 6 * 60, '[]');
  for (const [d, chest, arm, waist, hips, thigh] of [[60, 101, 35, 92, 102, 58], [30, 103, 36, 89, 101, 59], [2, 105, 37.5, 86, 99, 60]]) run('INSERT INTO measures (gym_id, member_id, day, chest, arm, waist, hips, thigh) VALUES (?,?,?,?,?,?,?,?)', gym, fahad, addDays(t, -d), chest, arm, waist, hips, thigh);
  run('INSERT INTO recovery (member_id, day, soreness, energy, stress) VALUES (?,?,?,?,?)', fahad, addDays(t, -1), 3, 4, 2);
  run('INSERT INTO injuries (member_id, area, note, since) VALUES (?,?,?,?)', uid('0500000011'), 'knee', 'وجع في الركبة الشمال مع السكوات العميق', addDays(t, -6));
  const bud = (ph, goal, time, level, note) => run('UPDATE users SET buddy = ? WHERE id = ?', JSON.stringify({ on: true, goal, time, level, note }), uid(ph));
  bud('0500000010', 'تضخيم', 'evening', 'mid', 'بتمرن 4 أيام في الأسبوع بعد الشغل');
  bud('0500000014', 'تضخيم', 'evening', 'mid', 'عايز حد يسندني في البنش'); bud('0500000015', 'تخسيس', 'morning', 'beginner', 'لسه بادئ'); bud('0501110003', 'تضخيم', 'evening', 'pro', 'بحب التمارين التقيلة');
  bud('0501110001', 'لياقة', 'night', 'mid', ''); bud('0500000012', 'تخسيس', 'morning', 'beginner', 'نتمرن سوا الصبح'); bud('0500000016', 'تخسيس', 'morning', 'mid', '');
  run('INSERT INTO custom_exercises (gym_id, by_user, name, muscle, equip, steps, tips, video) VALUES (?,?,?,?,?,?,?,?)', gym, c1, 'سكوات لاندماين', 'legs', 'بار', 'ثبّت طرف البار في الركنة\nامسك الطرف التاني قدام صدرك\nانزل لحد ما فخدك يبقى موازي للأرض واطلع', 'ظهرك مفرود طول الحركة', 'https://youtu.be/0');
  run('INSERT INTO workouts (gym_id, member_id, coach_id, title, day, exercises, own) VALUES (?,?,NULL,?,?,?,1)', gym, fahad, 'دراع سريع بتاعي', 'الجمعة', JSON.stringify([{ name: 'بايسبس دمبل', sets: 3, reps: '12', rest: 60 }, { name: 'ضغط ترايسبس بالحبل', sets: 3, reps: '12', rest: 60 }, { name: 'هامر', sets: 3, reps: '10', rest: 60 }]));
  run("INSERT INTO guest_passes (gym_id, member_id, guest_name, guest_phone, day, code) VALUES (?,?,?,?,?,?)", gym, fahad, 'أحمد صاحبي', '0555123456', addDays(t, 2), 'G7K2M9Q4P1X8');

  // تنبيهات تجريبية
  const nt = (u, icon, title, body, link, hrs) => run("INSERT INTO notifications (gym_id, user_id, icon, title, body, link, created_at) VALUES (?,?,?,?,?,?,datetime('now', ?))", gym, u, icon, title, body, link, `-${hrs} hours`);
  nt(owner, 'refresh-cw', 'طلب تجديد جديد', 'فيصل العتيبي · 3 شهور', '#/requests', 2);
  nt(owner, 'snowflake', 'طلب تجميد جديد', 'عبدالله الشهري · 10', '#/requests', 5);
  nt(owner, 'circle-alert', 'جهاز عطلان', 'جهاز مشي 2 · السير بيقف فجأة', '#/equipment', 20);
  nt(owner, 'circle-alert', 'منتج قرب يخلص', 'شيكر · 3', '#/shop', 26);
  nt(fahad, 'dumbbell', 'اتسجلت حصة تدريب شخصي', 'باقي 5', '#/pt', 3);
  nt(fahad, 'trophy', 'تحدي جديد: خلّص 10 تمارين من برنامجك', 'بار بروتين لكل واحد يكمل', '#/challenges', 30);
  return true;
}

module.exports = { seed };
if (require.main === module) console.log(seed() ? 'تمت إضافة البيانات التجريبية' : 'البيانات التجريبية موجودة من قبل');
