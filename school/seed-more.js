// بيانات تجربة للأقسام الجديدة، وكلها وهمية
const { addDays } = require('./lib/util');

const GRADE = {
  'رياضيات': ['الأعداد الصحيحة', 'المعادلات', 'المتباينات', 'النسبة والتناسب', 'الهندسة: الزوايا', 'المثلثات', 'فيثاغورس', 'المساحات', 'الإحصاء', 'الاحتمالات'],
  'علوم': ['خواص المادة', 'الذرة', 'الحركة', 'القوة', 'الطاقة', 'الكهرباء', 'الخلية', 'التكاثر'],
  'لغة عربية': ['المبتدأ والخبر', 'كان وأخواتها', 'الفاعل ونائبه', 'المفعول به', 'النعت', 'العطف', 'البلاغة: التشبيه', 'التعبير', 'النصوص: الوطن', 'الإملاء: الهمزات'],
  'إنجليزي': ['Unit 1: School', 'Unit 2: Family', 'Unit 3: Travel', 'Unit 4: Health', 'Unit 5: Jobs', 'Unit 6: Nature', 'Unit 7: Media', 'Unit 8: Review'],
};

module.exports = function more({ D, q, id, R, P, school, today, nextDay, boss, sub, head, byName, teachers, classes, slots, iso, clock }) {
  const ins = (t, o) => { const k = Object.keys(o); return id(q(`INSERT INTO ${t} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map((x) => o[x]))); };
  const sid = D.id, shift = require('./lib/plan').toMin(D.bell[0][0]) - 480, sh = (t) => { const m = require('./lib/plan').toMin(t) + shift; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }, ago = (d) => iso(clock() - d * 864e5), u = (n) => byName[n].id, all = teachers.map((t) => t.id);
  const next = (d, n = 1) => { for (let i = 0; i < n; i++) { do d = addDays(d, 1); while (P.schedule(school, d).off); } return d; }, prev = (d, n = 1) => { for (let i = 0; i < n; i++) { do d = addDays(d, -1); while (P.schedule(school, d).off); } return d; };
  const deputy = q("SELECT id FROM users WHERE school_id = $S AND role = 'deputy'").get().id, acc = q("SELECT id FROM users WHERE school_id = $S AND role = 'accountant'").get().id;

  q('INSERT INTO prefs (school_id, data) VALUES ($S,?)').run(JSON.stringify({ motto: 'علم وأخلاق', color: D.color, tv_token: D.tv.repeat(32), extra_types: [{ k: 'x1', name: 'تقوية', rate: 6000 }, { k: 'x2', name: 'نشاط مدرسي', rate: 4000 }, { k: 'x3', name: 'كنترول', rate: 7500 }], leave_types: [{ k: 'x1', name: D.leaves[0], balance: 0 }, { k: 'x2', name: D.leaves[1], balance: 1 }], profile_fields: [{ k: 'x1', name: 'رقم التأمينات' }, { k: 'x2', name: 'المؤهل' }], tv: { covers: 1, duty: 1, events: 1, kudos: 1, notice: 'تسليم أوراق امتحان الشهر آخره الأربعاء' } }));

  // ملفات المدرسين
  teachers.forEach((t, i) => { const b = i === 7 ? today.slice(5) : `${String(1 + Math.floor(R() * 12)).padStart(2, '0')}-${String(1 + Math.floor(R() * 28)).padStart(2, '0')}`; q('INSERT INTO profiles (user_id, birth, hired, title, extra) VALUES (?,?,?,?,?)').run(t.id, `${1975 + Math.floor(R() * 22)}-${b}`, `${2012 + Math.floor(R() * 12)}-09-01`, D.titles[i % 4], JSON.stringify({ x2: 'بكالوريوس تربية' })); });
  const paper = (n, kind, title, expires, hours = null, back = 20) => ins('papers', { school_id: sid, user_id: u(n), kind, title, expires, hours, at: ago(back) });
  paper('كريم حسن', 'contract', 'عقد العمل', addDays(today, 12)); paper('رنا ماهر', 'health', 'الشهادة الصحية', addDays(today, -4)); paper('سارة جمال', 'license', 'رخصة المعلم', addDays(today, 26)); paper('أحمد سمير', 'contract', 'عقد العمل', addDays(today, 210)); paper('ندى إبراهيم', 'license', 'رخصة المعلم', addDays(today, 330));
  paper('ندى إبراهيم', 'training', 'استراتيجيات التعلم النشط', null, 12, 9); paper('يوسف عادل', 'training', 'التقييم البنائي', null, 8, 14); paper('مازن صبري', 'training', 'أدوات رقمية في الفصل', null, 20, 6); paper('سارة جمال', 'training', 'CELTA أونلاين', null, 40, 11);

  // خطة المنهج: كل الفصول ماشية، وشوية متأخرين
  const y = Number(today.slice(0, 4)), term = today.slice(5, 7) >= '09' ? `${y}-10-04` : today.slice(5, 7) < '02' ? `${y - 1}-10-04` : `${y}-02-08`;
  for (const [s, list] of Object.entries(GRADE)) for (const g of ['1', '2', '3']) {
    const units = list.map((title, i) => { const due = addDays(term, 13 * (i + 1)); return { due, n: ins('units', { school_id: sid, subject_id: sub[s], grade: g, title, due }) }; });
    for (const [i, c] of classes.entries()) if (String(1 + Math.floor(i / 6)) === g) { const slot = slots.find((x) => x.c === c && x.s === sub[s]); const lag = R() < 0.14 ? 12 + Math.floor(R() * 14) : R() < 0.4 ? -5 : 0; for (const x of units) if (addDays(x.due, lag) <= today) q('INSERT INTO unit_done (unit_id, class_id, user_id, day) VALUES (?,?,?,?)').run(x.n, c, slot.t, addDays(x.due, lag)); }
  }
  // زيارات وتحضيرات قديمة، عشان التقييم يبقى له أرقام
  const month = today.slice(0, 7), w0 = require('./lib/plan').weekStart(today);
  teachers.forEach((t, i) => {
    if (i % 3 !== 1) { const d = prev(today, 3 + (i % 14)); q("INSERT INTO visits (school_id, teacher_id, visitor_id, day, period, class_id, scores, good, improve, status, seen_at) VALUES ($S,?,?,?,?,?,?,?,?,'done',?)").run(t.id, head[t.s], d, 1 + (i % 6), classes[i % 18], JSON.stringify(Object.fromEntries(['prep', 'explain', 'manage', 'engage', 'assess'].map((k) => [k, 3 + Math.floor(R() * 2.6)]))), 'تحضير واضح وتنظيم كويس للوقت.', 'أسئلة أكتر لكل الطلبة.', iso()); }
    for (let w = 1; w < 5; w++) if (R() > 0.12) { const wk = addDays(w0, -7 * w); q("INSERT INTO preps (school_id, teacher_id, subject_id, week, grade, title, body, status, by_id, at) VALUES ($S,?,?,?,?,?,'','approved',?,?)").run(t.id, sub[t.s], wk, 'الصف الأول', `تحضير أسبوع ${5 - w}`, head[t.s], iso(Date.parse(`${wk}T07:00:00Z`))); }
  });

  // الإشراف: أسبوعين، والنهارده جزء منه اتأكد
  const pts = D.points.map(([name, start, end, need]) => ({ need, start, end, n: ins('duty_points', { school_id: sid, name, start, end, need }) }));
  const turn = new Map(); const gone = new Set(q("SELECT user_id i FROM attendance WHERE day = ? AND status = 'absent'").all(today).map((r) => r.i));
  for (let d = prev(today, 8), k = 0; k < 14; d = next(d), k++) for (const p of pts) for (let i = 0; i < p.need; i++) {
    const here = all.filter((t) => slots.some((x) => x.t === t && x.weekday === new Date(d).getUTCDay()) && !(d === today && gone.has(t) && !(p === pts[4] && i === 0 && t === u('كريم حسن'))) && !q('SELECT 1 FROM duties WHERE day = ? AND user_id = ?').get(d, t)).sort((a, b) => (turn.get(a) || 0) - (turn.get(b) || 0) || (d === today && p === pts[4] && i === 0 ? (b === u('كريم حسن')) - (a === u('كريم حسن')) : 0) || a - b);
    const t = d === today && p === pts[4] && i === 0 ? u('كريم حسن') : here[0]; turn.set(t, (turn.get(t) || 0) + 1);
    ins('duties', { school_id: sid, day: d, point_id: p.n, user_id: t, done_at: d < today || (d === today && p.start < '09:00') ? iso() : null });
  }

  // لجان امتحان الشهر الأسبوع الجاي، ومتوزعة نصها
  const ex = [next(today, 4), next(today, 5), next(today, 6)], free = teachers.filter((t) => !['أحمد سمير', 'منى فتحي', 'كريم حسن'].includes(t.name)); let e = 0;
  [['رياضيات'], ['علوم'], ['إنجليزي']].forEach(([s], di) => { for (let r = 1; r <= 6; r++) { const n = ins('exams', { school_id: sid, title: `امتحان الشهر: ${s}`, day: ex[di], start: sh('14:00'), end: sh('15:30'), room: `لجنة ${r}`, subject_id: sub[s], need: 2 }); if (di < 2) for (let k = 0, got = 0; got < 2 && k < 60; k++) { const t = free[e++ % free.length]; if (t.s === s) continue; q('INSERT OR IGNORE INTO invigilators (exam_id, user_id) VALUES (?,?)').run(n, t.id); got++; } } });

  // تبديل حصص
  const mine = (n) => slots.filter((x) => x.t === u(n)), days = [next(today, 1), next(today, 2), next(today, 3), next(today, 4)], wd = (d) => new Date(d).getUTCDay();
  const pair = (a, b, status, note) => { for (const da of days) for (const x of mine(a).filter((z) => z.weekday === wd(da))) for (const db of days) for (const y of mine(b).filter((z) => z.weekday === wd(db))) if (!(da === db && x.period === y.period) && !mine(b).some((z) => z.weekday === x.weekday && z.period === x.period) && !mine(a).some((z) => z.weekday === y.weekday && z.period === y.period)) return ins('swaps', { school_id: sid, day_a: da, slot_a: x.id, user_a: u(a), day_b: db, slot_b: y.id, user_b: u(b), status, note, at: iso() }); };
  pair('يوسف عادل', 'عمرو شاهين', 'agreed', 'عندي ميعاد في المرور'); pair('مروان عزت', 'نهى سالم', 'asked', ''); pair('طارق نبيل', 'نجلاء فوزي', 'approved', 'حفلة ابني في المدرسة');

  // المهام
  const task = (title, body, due, by, people, done) => { const n = ins('tasks', { school_id: sid, title, body, due, by_id: by, at: ago(3) }); people.forEach((p, i) => q('INSERT INTO task_people (task_id, user_id, done_at) VALUES (?,?,?)').run(n, p, i < done ? iso(clock() - 864e5) : null)); };
  const math = teachers.filter((t) => t.s === 'رياضيات').map((t) => t.id);
  task('تسليم ورقة أسئلة امتحان الشهر', 'ورقتين مختلفتين بنموذج إجابة، على مكتبة الملفات.', next(today, 2), boss, all, 11); task('كشف الطلبة اللي محتاجين تقوية', 'أسماء الطلبة تحت 50% في آخر اختبار.', prev(today, 1), head['رياضيات'], math, 4); task('تجهيز وسائل يوم العلوم', '', next(today, 6), head['علوم'], teachers.filter((t) => t.s === 'علوم').map((t) => t.id), 1); task('مراجعة ميزانية النشاط', '', next(today, 3), boss, [acc, deputy], 0); task('خطة ضبط المدرسة أيام الامتحانات', 'وزّع الأدوار على المشرفين.', next(today, 1), deputy, [boss], 0);

  // الاجتماعات
  const meet = (title, day, start, end, place, by, people, agenda, yes, minutes = '') => { const n = ins('meetings', { school_id: sid, title, day, start: sh(start), end: sh(end), place, agenda, by_id: by, minutes }); [...new Set([by, ...people])].forEach((p, i) => q('INSERT INTO meeting_people (meeting_id, user_id, reply, came) VALUES (?,?,?,?)').run(n, p, p === by || i <= yes ? 'yes' : null, minutes ? (i % 7 ? 1 : 0) : null)); };
  const heads = [...new Set(Object.values(head))];
  meet('متابعة خطة المنهج مع المشرفين', next(today, 1), '14:00', '14:45', 'مكتب المدير', boss, [...heads, deputy], '1. الفصول المتأخرة عن الخطة\n2. مواعيد امتحان الشهر\n3. حصص التقوية', 3);
  meet('اجتماع قسم الرياضيات', next(today, 2), '14:00', '14:30', 'معمل الرياضيات', head['رياضيات'], math, 'توحيد نموذج الامتحان', 2); meet('أول اجتماع في الشهر', prev(today, 9), '14:00', '15:00', 'المكتبة', boss, all, '', 99, 'اتفقنا إن التحضير يتبعت يوم الثلاثاء، والإشراف يتوزع بالتساوي، ومعمل العلوم يتحجز من السيستم.');

  // الأماكن والحجوزات
  const rooms = [['معمل العلوم', 'معمل', 30], ['معمل الحاسب', 'معمل', 28], ['المكتبة', 'قاعة', 40], ['المسرح', 'قاعة', 200], ['الملعب', 'رياضة', 60]].map(([name, kind, capacity]) => ins('rooms', { school_id: sid, name, kind, capacity }));
  for (const d of [today, next(today, 1), next(today, 2)]) for (const [ri, s] of [[0, 'علوم'], [1, 'حاسب آلي'], [2, 'لغة عربية'], [4, 'تربية رياضية']]) for (const x of slots.filter((z) => z.s === sub[s] && z.weekday === wd(d)).sort((a, b) => a.period - b.period)) if (R() < (ri === 2 ? 0.2 : 0.7)) q('INSERT OR IGNORE INTO bookings (school_id, room_id, day, period, user_id, class_id) VALUES ($S,?,?,?,?,?)').run(rooms[ri], d, x.period, x.t, x.c);

  // الطلبات والعهدة
  const form = (name, icon, fields, handler = null) => ins('form_types', { school_id: sid, name, icon, handler_id: handler, fields: JSON.stringify(fields.map(([l, t, req, o], i) => ({ k: `f${i + 1}`, l, t, req, ...(o && { o }) }))) });
  const fix = form('بلاغ صيانة', 'wrench', [['المكان', 'text', 1], ['المشكلة', 'area', 1], ['مستعجل؟', 'select', 1, ['عادي', 'مستعجل', 'خطر على الطلبة']], ['صورة', 'photo', 0]]), kit = form('طلب أدوات ومستلزمات', 'package', [['المطلوب', 'area', 1], ['العدد', 'num', 1], ['محتاجها يوم', 'date', 0]], acc), let1 = form('خطاب تعريف', 'file-text', [['الخطاب موجه لـ', 'text', 1], ['ملاحظات', 'area', 0]]); form('ترشيح لدورة تدريبية', 'graduation-cap', [['اسم الدورة', 'text', 1], ['من يوم', 'date', 1], ['السبب', 'area', 1]]);
  const ask = (t, n, data, status, by, d, note) => { const r = ins('requests', { school_id: sid, type_id: t, user_id: u(n), data: JSON.stringify(data), status, by_id: by, at: ago(d), updated_at: ago(d / 2) }); if (note) ins('request_notes', { request_id: r, user_id: by, body: note, status, at: ago(d / 2) }); };
  ask(fix, 'دينا شوقي', { f1: 'معمل العلوم', f2: 'حنفية التجارب بتسرّب مية على الأرض', f3: 'خطر على الطلبة' }, 'new', null, 0.05); ask(fix, 'محمود رجب', { f1: 'فصل 3/ب', f2: 'السبورة الذكية مش بتفتح', f3: 'مستعجل' }, 'progress', deputy, 1, 'الفني جاي بكرة الصبح'); ask(kit, 'هاني وديع', { f1: 'أنابيب اختبار', f2: 24, f3: next(today, 5) }, 'new', null, 0.5); ask(let1, 'سارة جمال', { f1: 'بنك مصر' }, 'done', deputy, 4, 'الخطاب جاهز في السكرتارية'); ask(fix, 'وليد حمدي', { f1: 'الدور التاني', f2: 'لمبتين محروقين في الطرقة', f3: 'عادي' }, 'done', deputy, 6, 'اتغيروا');
  const asset = (name, code, holder, state, ok, place = '') => { const n = ins('assets', { school_id: sid, name, code, holder_id: holder && u(holder), place, state, got_at: holder ? addDays(today, -40) : null, ok_at: ok ? ago(39) : null }); ins('asset_log', { asset_id: n, detail: holder ? `اتسلمت لـ ${holder}` : 'اتضافت للمخزن', by_id: acc, at: ago(40) }); };
  asset('لابتوب Dell', 'LAP-014', 'مازن صبري', 'good', 1); asset('لابتوب Dell', 'LAP-015', 'سارة جمال', 'good', 1); asset('بروجيكتور Epson', 'PRJ-03', 'يوسف عادل', 'repair', 1); asset('تابلت', 'TAB-21', 'ندى إبراهيم', 'good', 0); asset('مفتاح معمل العلوم', 'KEY-07', 'دينا شوقي', 'good', 1); asset('سماعة محمولة', 'SPK-02', 'وائل بدوي', 'good', 1); asset('بروجيكتور Epson', 'PRJ-04', null, 'good', 0, 'المخزن'); asset('كاميرا', 'CAM-01', null, 'good', 0, 'مكتب الوكيل');

  // مكتبة الملفات: روابط تجربة بس
  const doc = (title, folder, subject, must, by, d) => ins('docs', { school_id: sid, title, folder, subject_id: subject, link: 'https://example.com/', must_read: must, by_id: by, at: ago(d) });
  const rule = doc('لائحة الحضور والانصراف', 'لوائح', null, 1, boss, 20), safe = doc('خطة الإخلاء والطوارئ', 'لوائح', null, 1, deputy, 5); doc('نموذج تحضير الدرس الموحد', 'نماذج', null, 0, boss, 30); doc('توصيف ورقة امتحان الشهر', 'امتحانات', null, 0, deputy, 4); doc('بنك أسئلة الصف الأول', 'بنك الأسئلة', sub['رياضيات'], 0, head['رياضيات'], 8); doc('دليل تجارب المعمل', 'أدلة', sub['علوم'], 1, head['علوم'], 10);
  for (const [i, t] of [...all, ...heads].entries()) { if (i % 9) q('INSERT INTO doc_reads (doc_id, user_id, at) VALUES (?,?,?)').run(rule, t, ago(18)); if (i % 3 === 0) q('INSERT INTO doc_reads (doc_id, user_id, at) VALUES (?,?,?)').run(safe, t, ago(3)); }

  // استطلاع، مناسبات، شكر، وصندوق المقترحات
  const p1 = ins('polls', { school_id: sid, question: 'ميعاد اجتماع أولياء الأمور الأنسب؟', options: JSON.stringify(['الخميس بعد اليوم الدراسي', 'السبت الصبح', 'أونلاين بالليل']), secret: 0, until: next(today, 3), by_id: boss, at: ago(1) }), p2 = ins('polls', { school_id: sid, question: 'راضي عن توزيع الإشراف الشهر ده؟', options: JSON.stringify(['راضي', 'عادي', 'محتاج يتغير']), secret: 1, until: next(today, 5), by_id: deputy, at: ago(1) });
  all.forEach((t, i) => { if (i % 3) q('INSERT INTO votes (poll_id, user_id, choice) VALUES (?,?,?)').run(p1, t, R() < 0.5 ? 1 : R() < 0.6 ? 0 : 2); if (i % 4 === 1) q('INSERT INTO votes (poll_id, user_id, choice) VALUES (?,?,?)').run(p2, t, R() < 0.6 ? 0 : 1); });
  const ev = (title, kind, a, b, place, body = '') => ins('events', { school_id: sid, title, kind, from_day: a, to_day: b, place, body }); ev('يوم العلوم', 'party', next(today, 6), next(today, 6), 'المسرح', 'كل فصل يعرض تجربة واحدة.'); ev('امتحان الشهر', 'exam', ex[0], ex[2], ''); ev('رحلة المتحف المصري لسنة تانية', 'trip', next(today, 9), next(today, 9), 'المتحف المصري'); ev('ورشة التعلم النشط', 'training', next(today, 3), next(today, 3), 'المكتبة');
  const kudo = (to, from, kind, body, d) => ins('kudos', { school_id: sid, to_id: u(to), from_id: from, kind, body, at: iso(Math.max(clock() - d * 864e5, Date.parse(`${month}-01T09:00:00Z`))) }); kudo('هاني وديع', boss, 'help', 'أخد حصص إضافية من غير ما حد يطلب، والفصول ما اتعطلتش.', 0.8); kudo('ندى إبراهيم', head['رياضيات'], 'idea', 'فكرة مسابقة المعادلات خلّت فصل 2/ب كله يشارك.', 2); kudo('مازن صبري', u('سارة جمال'), 'help', 'ساعدني أجهز المعمل قبل الحصة بعشر دقايق.', 3); kudo('هاني وديع', u('رنا ماهر'), 'thanks', 'غطى مكاني يوم ما كنت تعبانة.', 4); kudo('إيمان صلاح', deputy, 'commit', 'أحسن انتظام في الحضور الشهر ده.', 5);
  for (const [k, body, d, a] of [['idea', 'ياريت يبقى فيه ميكروويف في غرفة المدرسين.', 3, null], ['issue', 'الإشراف على البوابة محتاج شمسية أيام الشمس.', 6, 'اتطلبت، وهتتركب الأسبوع الجاي.']]) ins('box', { school_id: sid, code_hash: require('./lib/util').crypto.randomBytes(32).toString('hex'), kind: k, body, day: addDays(today, -d), answer: a, answered_on: a ? addDays(today, -d + 1) : null });

  // رغبات، أنصبة المولد من الجدول الحالي، ورسايل الغايبين للبديل
  for (const [n, d, p] of [['رنا ماهر', 0, 1], ['رنا ماهر', 2, 1], ['عماد زكي', 4, 7], ['عماد زكي', 4, 6], ['مها توفيق', 1, 7], ['آية رفعت', 3, 1], ['تامر جلال', 0, 7]]) q('INSERT INTO wishes (user_id, weekday, period) VALUES (?,?,?)').run(u(n), d, p);
  q('INSERT INTO loads (school_id, class_id, subject_id, teacher_id, n) SELECT $S, class_id, subject_id, teacher_id, COUNT(*) FROM slots WHERE school_id = $S GROUP BY class_id, subject_id, teacher_id').run();
  const c = q("SELECT * FROM covers WHERE day = ? AND absent_id = ? AND slot_id IS NOT NULL ORDER BY period DESC").all(today, u('أحمد سمير')); for (const x of c.slice(0, 2)) q('INSERT INTO handovers (slot_id, day, school_id, user_id, body, link, at) VALUES (?,?,$S,?,?,?,?)').run(x.slot_id, today, x.absent_id, 'وقفنا عند تمرين 4 صفحة 62. خليهم يحلوا 5 و6، والحل في آخر الكتاب.', '', iso());
};
