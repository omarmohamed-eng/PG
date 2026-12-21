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
    const start = addDays(t, -ago);
    const sub = run(`INSERT INTO subscriptions (gym_id, member_id, plan_id, plan_name, start_date, end_date, price) VALUES (?,?,?,?,?,?,?)`,
      gym, id, plan.id, plan.name, start, addDays(start, plan.days - 1), plan.price);
    run('INSERT INTO payments (gym_id, member_id, subscription_id, amount, method, paid_on) VALUES (?,?,?,?,?,?)', gym, id, sub, plan.price, i % 2 ? 'شبكة' : 'نقدي', start);
    for (let d = Math.min(ago, 6); d >= 0; d--) {
      if ((d * 3 + i) % 4 === 0 || (d === 0 && i % 2 === 0)) run('INSERT OR IGNORE INTO checkins (gym_id, member_id, day, at) VALUES (?,?,?,?)', gym, id, addDays(t, -d), `${addDays(t, -d)} ${String(6 + (i * 7) % 15).padStart(2, '0')}:${String((i * 13) % 60).padStart(2, '0')}:00`);
    }
  });
  // دخل الشهور السابقة حتى يظهر الرسم البياني
  const first = db.prepare("SELECT id FROM users WHERE phone = '0500000014'").get().id;
  [[150, 9200], [120, 11400], [90, 10800], [60, 13900], [35, 3200]].forEach(([ago, amount]) =>
    run('INSERT INTO payments (gym_id, member_id, amount, method, paid_on, note) VALUES (?,?,?,?,?,?)', gym, first, amount, 'شبكة', addDays(t, -ago), 'اشتراكات سابقة'));

  [['كروس فت', 'السبت', '18:00', 12, 0, 'cross'], ['يوغا', 'الأحد', '19:30', 15, 1, 'yoga'], ['كروس فت', 'الاثنين', '18:00', 12, 0, 'cross'], ['لياقة جماعية', 'الاثنين', '20:00', 20, 1, 'group'], ['لياقة جماعية', 'الثلاثاء', '20:00', 20, 1, 'group'], ['تحمّل وكارديو', 'الخميس', '18:30', 10, 0, 'cardio']]
    .forEach(([title, day, time, cap, ci, ph]) => run('INSERT INTO classes (gym_id, coach_id, title, day, time, capacity, photo) VALUES (?,?,?,?,?,?,?)', gym, coaches[ci], title, day, time, cap, ph));
  // حجوزات تجريبية للحصص
  const memberIds = db.prepare("SELECT id FROM users WHERE gym_id = ? AND role = 'member' ORDER BY id").all(gym).map((r) => r.id);
  db.prepare('SELECT id, capacity FROM classes WHERE gym_id = ? ORDER BY id').all(gym).forEach((c, k) => {
    const count = Math.min(c.capacity, [10, 9, 7, 20, 14, 6][k % 6]);
    for (let j = 0; j < count; j++) run('INSERT OR IGNORE INTO bookings (class_id, member_id) VALUES (?,?)', c.id, memberIds[(j + k * 3 + 1) % memberIds.length]);
  });
  return true;
}

module.exports = { seed };
if (require.main === module) console.log(seed() ? 'تمت إضافة البيانات التجريبية' : 'البيانات التجريبية موجودة من قبل');
