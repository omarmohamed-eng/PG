// مدرسة تجربة ببيانات وهمية: شهرين حضور وحصص إضافية، ويوم شغال دلوقتي
const { TABLES } = require('./db');
const U = require('./lib/util');
const makePlan = require('./lib/plan');
const { addDays } = U;

const BELL = [['08:00', '08:45'], ['08:45', '09:30'], ['09:45', '10:30'], ['10:30', '11:15'], ['11:30', '12:15'], ['12:15', '13:00'], ['13:00', '13:45']];
const RAMADAN = [['09:00', '09:35'], ['09:35', '10:10'], ['10:20', '10:55'], ['10:55', '11:30'], ['11:40', '12:15'], ['12:15', '12:50'], ['12:50', '13:25']];
const PLAN = { 'لغة عربية': 7, 'رياضيات': 6, 'علوم': 5, 'إنجليزي': 6, 'دراسات': 4, 'تربية دينية': 3, 'حاسب آلي': 2, 'تربية رياضية': 2 };
const STAFF = {
  'لغة عربية': ['شيماء عبد الله*', 'طارق نبيل', 'عماد زكي', 'إيمان صلاح*', 'حسام الدين علي', 'نجلاء فوزي*', 'سامح رفعت'],
  'رياضيات': ['أحمد سمير', 'يوسف عادل', 'محمود رجب', 'ندى إبراهيم*', 'عمرو شاهين', 'مها توفيق*'],
  'علوم': ['منى فتحي*', 'دينا شوقي*', 'هاني وديع', 'رنا ماهر*', 'باسم فريد'],
  'إنجليزي': ['كريم حسن', 'سارة جمال*', 'مروان عزت', 'آية رفعت*', 'نهى سالم*', 'شريف منير'],
  'دراسات': ['وليد حمدي', 'أميرة لبيب*', 'تامر جلال', 'هدى رمزي*'],
  'تربية دينية': ['عبد الرحمن طه', 'خالد عوض', 'فاطمة نصر*'],
  'حاسب آلي': ['مازن صبري', 'لمياء عثمان*'],
  'تربية رياضية': ['وائل بدوي', 'إسلام قنديل'],
};
const HEADS = [['سعاد كامل', 'f', ['لغة عربية', 'تربية دينية']], ['هشام فؤاد', 'm', ['رياضيات', 'حاسب آلي']], ['رامي لطفي', 'm', ['علوم', 'تربية رياضية']], ['ليلى منصور', 'f', ['إنجليزي', 'دراسات']]];

function rng(seed) { let a = seed; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// ساعة نسخة التجربة: آخر يوم دراسة الساعة 9:33 الصبح، وتمشي بالسرعة العادية
function demoClock() {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const loc = (t) => { const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value])); return [`${p.year}-${p.month}-${p.day}`, Number(p.hour) * 60 + Number(p.minute)]; };
  let [day] = loc(Date.now()); while ([5, 6].includes(makePlan.weekday(day)) || Number(day.slice(8)) < 8) day = addDays(day, -1);
  let base = Date.parse(`${day}T09:33:00Z`); for (let i = 0; i < 2; i++) { const [d, m] = loc(base); base += Date.parse(`${day}T09:33:00Z`) - (Date.parse(`${d}T00:00:00Z`) + m * 60e3); }
  const start = Date.now(); return () => base + (Date.now() - start);
}

// جدول من غير تعارض: تلوين رسم ثنائي (مدرس × فصل) بـ 35 حصة، وبعده تحسين توزيع المادة على الأيام
function timetable(edges, colors, R) {
  const T = new Map(), C = new Map(), at = (m, k) => { if (!m.has(k)) m.set(k, Array(colors).fill(null)); return m.get(k); }, set = (e, c) => { at(T, e.t)[c] = e; at(C, e.c)[c] = e; e.color = c; };
  function swap(e0, a, b) { // تبديل لونين على السلسلة المتصلة بالحصة
    const comp = new Set([e0]), q = [e0];
    while (q.length) { const e = q.pop(); for (const row of [at(T, e.t), at(C, e.c)]) for (const c of [a, b]) { const x = row[c]; if (x && !comp.has(x)) { comp.add(x); q.push(x); } } }
    for (const e of comp) { at(T, e.t)[e.color] = null; at(C, e.c)[e.color] = null; }
    for (const e of comp) set(e, e.color === a ? b : a); return comp;
  }
  for (const e of edges) {
    const free = (row) => { const f = []; row.forEach((x, i) => { if (!x) f.push(i); }); return f[Math.floor(R() * f.length)]; };
    const both = []; for (let i = 0; i < colors; i++) if (!at(T, e.t)[i] && !at(C, e.c)[i]) both.push(i);
    if (both.length) { set(e, both[Math.floor(R() * both.length)]); continue; }
    const a = free(at(T, e.t)), b = free(at(C, e.c)); swap(at(T, e.t)[b], a, b); set(e, b);
  }
  const cost = (c) => { const n = {}; for (const e of at(C, c)) if (e) { const k = `${e.s}|${Math.floor(e.color / 7)}`; n[k] = (n[k] || 0) + 1; } return Object.values(n).reduce((x, v) => x + (v > 2 ? 9 : v > 1 ? 1 : 0), 0); };
  for (let i = 0; i < 9000; i++) {
    const e = edges[Math.floor(R() * edges.length)], a = e.color, b = Math.floor(R() * colors); if (a === b) continue;
    const comp0 = swap(e, a, b), cls = new Set([...comp0].map((x) => x.c)), after = [...cls].reduce((n, c) => n + cost(c), 0); swap(e, a, b);
    if (after < [...cls].reduce((n, c) => n + cost(c), 0)) swap(e, a, b);
  }
  return edges;
}

function reset(db, clock) {
  const q = (s) => db.prepare(s), id = (r) => Number(r.lastInsertRowid), R = rng(7);
  db.exec('PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE');
  try {
    for (const t of TABLES) if (t !== 'kv') db.exec(`DELETE FROM ${t}`);
    const iso = (t = clock()) => new Date(t).toISOString();
    const secret = U.crypto.randomBytes(32).toString('hex'), pass = null; // نسخة التجربة بتدخل بضغطة، ومفيش كلمات سر
    db.prepare('INSERT INTO schools (id, name, country, gate_token, gate_secret, settings, created_at) VALUES (1,?,?,?,?,?,?)').run('مدرسة النيل الجديدة', 'EG', 'd'.repeat(32), secret, JSON.stringify({ max_week: 5 }), iso());
    q('INSERT INTO bells (school_id, name, is_default, periods) VALUES (1,?,1,?)').run('اليوم العادي', JSON.stringify(BELL));
    q('INSERT INTO bells (school_id, name, periods) VALUES (1,?,?)').run('مواعيد رمضان', JSON.stringify(RAMADAN));
    let ph = 0; const user = (name, role, g, nisab = 20) => id(q('INSERT INTO users (school_id, name, phone, role, gender, pass, nisab) VALUES (1,?,?,?,?,?,?)').run(name, `0100000${String(++ph).padStart(4, '0')}`, role, g, pass, nisab));
    const boss = user('نادية الشربيني', 'principal', 'f'); user('مجدي حافظ', 'deputy', 'm'); user('سلوى عزيز', 'accountant', 'f');
    const sub = {}, head = {};
    for (const [n, g, subs] of HEADS) { const h = user(n, 'supervisor', g); for (const s of subs) { sub[s] = id(q('INSERT INTO subjects (school_id, name, supervisor_id) VALUES (1,?,?)').run(s, h)); head[s] = h; } }
    const teachers = [], byName = {};
    for (const [s, names] of Object.entries(STAFF)) for (const raw of names) { const n = raw.replace('*', ''), t = { id: user(n, 'teacher', raw.endsWith('*') ? 'f' : 'm', 18), name: n, s, n: 0 }; teachers.push(t); byName[n] = t; q('INSERT INTO teaches (user_id, subject_id) VALUES (?,?)').run(t.id, sub[s]); }
    const classes = []; for (const g of [1, 2, 3]) for (const c of 'أبجدهو') classes.push(id(q('INSERT INTO classes (school_id, name) VALUES (1,?)').run(`${g}/${c}`)));
    const edges = []; for (const c of classes) for (const [s, n] of Object.entries(PLAN)) { const t = teachers.filter((x) => x.s === s).sort((a, b) => a.n - b.n)[0]; t.n += n; for (let i = 0; i < n; i++) edges.push({ t: t.id, c, s }); }
    const start = addDays(`${makePlan({ q, tx: (f) => f(), clock, notify() {}, audit() {} }).today({ country: 'EG' }).slice(0, 7)}-01`, -1).slice(0, 7) + '-01';
    const slots = timetable(edges, 35, R).map((e) => { const x = { weekday: Math.floor(e.color / 7), period: e.color % 7 + 1, t: e.t, c: e.c, s: sub[e.s] }; x.id = id(q('INSERT INTO slots (school_id, weekday, period, class_id, subject_id, teacher_id, from_day) VALUES (1,?,?,?,?,?,?)').run(x.weekday, x.period, x.c, x.s, x.t, start)); return x; });

    const notes = []; const P = makePlan({ q, tx: (f) => f(), clock, audit() {}, notify: (s, u, title, body = '', link = '', urgent = 0) => notes.push([u, title, body, link, urgent ? 1 : 0]) });
    const school = q('SELECT * FROM schools WHERE id = 1').get(), today = P.today(school);
    const at = (day, min) => { const g = Date.parse(`${day}T00:00:00Z`) + min * 60e3; let t = g; for (let i = 0; i < 2; i++) { const l = P.local(school, t); t += g - (Date.parse(`${l.day}T00:00:00Z`) + l.min * 60e3); } return iso(t); };
    const everyone = q("SELECT id FROM users WHERE role IN ('teacher','supervisor')").all().map((r) => r.id);
    const count = new Map(); let month = start.slice(0, 7);
    // الأيام اللي فاتت
    for (let d = start; d < today; d = addDays(d, 1)) {
      if (d.slice(0, 7) !== month) { count.clear(); month = d.slice(0, 7); }
      if (P.schedule(school, d).off) continue;
      const away = new Set(), day = slots.filter((x) => x.weekday === makePlan.weekday(d)), took = new Set();
      for (const u of everyone) {
        const r = R();
        if (r < 0.035) { away.add(u); q("INSERT INTO attendance (user_id, day, school_id, status, method, by_id) VALUES (?,?,1,'absent','manual',?)").run(u, d, boss); continue; }
        const late = r > 0.95 ? 12 + Math.floor(R() * 25) : 0, m = late ? 480 + late : 450 + Math.floor(R() * 30);
        q("INSERT INTO attendance (user_id, day, school_id, status, in_at, out_at, late_min, method) VALUES (?,?,1,'present',?,?,?,'code')").run(u, d, at(d, m), at(d, 826 + Math.floor(R() * 25)), late);
      }
      for (const x of day) if (away.has(x.t)) {
        const free = teachers.filter((t) => !away.has(t.id) && !took.has(`${t.id}|${x.period}`) && !day.some((y) => y.t === t.id && y.period === x.period)).sort((a, b) => (sub[b.s] === x.s) * 3 - (sub[a.s] === x.s) * 3 + (count.get(a.id) || 0) - (count.get(b.id) || 0) + R() - 0.5)[0];
        const miss = !free || R() < 0.05; if (free && !miss) { took.add(`${free.id}|${x.period}`); count.set(free.id, (count.get(free.id) || 0) + 1); }
        q('INSERT INTO covers (school_id, day, period, slot_id, class_id, subject_id, absent_id, teacher_id, status, rate, done_at, done_by, approved_by, created_at) VALUES (1,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(d, x.period, x.id, x.c, x.s, x.t, miss ? null : free.id, miss ? 'open' : 'done', miss ? null : 5000, miss ? null : at(d, 480 + x.period * 45), miss ? null : free.id, boss, at(d, 470));
      }
      if (makePlan.weekday(d) === 2) for (const n of ['هاني وديع', 'مها توفيق']) q("INSERT INTO covers (school_id, day, class_id, teacher_id, kind, status, title, rate, done_at, done_by, approved_by, created_at) VALUES (1,?,?,?,'extra','done','تقوية بعد اليوم الدراسي',5000,?,?,?,?)").run(d, classes[12], byName[n].id, at(d, 870), byName[n].id, boss, at(d, 470));
    }
    P.closeMonth(school, start.slice(0, 7), boss);

    // النهارده: 3 غايبين، 3 متأخرين، وواحد لسه ماوصلش
    const absent = ['أحمد سمير', 'منى فتحي', 'كريم حسن'].map((n) => byName[n].id), late = [byName['إيمان صلاح'].id, byName['مروان عزت'].id, byName['وليد حمدي'].id], missing = byName['باسم فريد'].id;
    for (const u of everyone) {
      if (u === missing) continue;
      if (absent.includes(u)) q("INSERT INTO attendance (user_id, day, school_id, status, method, note, by_id) VALUES (?,?,1,'absent','manual','بلّغ الصبح',?)").run(u, today, boss);
      else { const l = late.indexOf(u) >= 0 ? 14 + late.indexOf(u) * 6 : 0; q("INSERT INTO attendance (user_id, day, school_id, status, in_at, late_min, method) VALUES (?,?,1,'present',?,?,'code')").run(u, today, at(today, l ? 480 + l : 451 + Math.floor(R() * 28)), l); }
    }
    P.sync(school, today);
    const list = P.coversOn(school, today), now = P.local(school).min, past = list.filter((c) => BELL[c.period - 1] && makePlan.toMin(BELL[c.period - 1][0]) <= now), next = list.filter((c) => !past.includes(c));
    for (const c of past) { const b = P.candidates(school, c)[0]; if (b) { q("UPDATE covers SET status = 'done', teacher_id = ?, rate = 5000, done_at = ?, done_by = ?, approved_by = ? WHERE id = ?").run(b.id, iso(), b.id, boss, c.id); } }
    const answer = next.slice(3); for (const c of answer.slice(0, Math.max(0, answer.length - 1))) { const b = P.candidates(school, c)[0]; if (b) P.offer(school, c.id, b.id, { direct: true, byId: boss }); }
    if (answer.length) { const c = answer.at(-1), y = P.candidates(school, c); if (y[0]) { P.offer(school, c.id, y[0].id, { byId: boss }); q('UPDATE covers SET expires_at = ? WHERE id = ?').run(iso(clock() + 45 * 60e3), c.id); } }
    q("INSERT INTO covers (school_id, day, teacher_id, class_id, kind, status, title, created_at) VALUES (1,?,?,?,'extra','requested','تقوية للمتأخرين',?)").run(addDays(today, -1), byName['نهى سالم'].id, classes[3], iso());

    const lv = (n, kind, a, b, pf, pt, note, status) => q('INSERT INTO leaves (school_id, user_id, kind, from_day, to_day, p_from, p_to, note, status, decided_by, created_at) VALUES (1,?,?,?,?,?,?,?,?,?,?)').run(byName[n].id, kind, a, b, pf, pt, note, status, status === 'approved' ? boss : null, iso());
    let nextDay = addDays(today, 1); while (P.schedule(school, nextDay).off) nextDay = addDays(nextDay, 1);
    lv('رنا ماهر', 'permission', nextDay, nextDay, 1, 2, 'كشف عند الدكتور', 'pending'); lv('عماد زكي', 'casual', nextDay, nextDay, null, null, 'ظرف عائلي', 'pending'); lv('هدى رمزي', 'annual', addDays(nextDay, 7), addDays(nextDay, 9), null, null, 'سفر', 'approved');

    const msg = (room, u, body, ago, ack = 0, urgent = 0) => id(q('INSERT INTO messages (school_id, room, user_id, body, need_ack, urgent, at) VALUES (1,?,?,?,?,?,?)').run(room, u, body, ack, urgent, iso(clock() - ago * 60e3)));
    const m1 = msg('all', boss, 'امتحان شهر ديسمبر يبدأ يوم الأحد. ياريت كل مدرس يسلم ورقة الأسئلة لمشرف المادة قبل الأربعاء.', 1500, 1), rm = `s:${sub['رياضيات']}`;
    msg(rm, head['رياضيات'], 'صباح الخير، امتحان الشهر لسنة تانية اتأجل ليوم الأربع.', 85); msg(rm, byName['ندى إبراهيم'].id, 'تمام، هعدّل التحضير النهارده.', 70); msg(rm, byName['محمود رجب'].id, 'محتاج ورق مراجعة لفصل 3/ب لو جاهز.', 40);
    msg(`s:${sub['علوم']}`, head['علوم'], 'المعمل محجوز الحصة 5 النهارده لفصل 2/ج.', 60);
    everyone.forEach((u, i) => { if (i % 5) { q('INSERT INTO room_reads (school_id, room, user_id, last_id) VALUES (1,?,?,?)').run('all', u, m1); if (i % 3) q('INSERT INTO acks (message_id, user_id, at) VALUES (?,?,?)').run(m1, u, iso()); } });
    const week = makePlan.weekStart(today), prep = (n, s, g, title, status, note) => q('INSERT INTO preps (school_id, teacher_id, subject_id, week, grade, title, body, status, note, by_id, at) VALUES (1,?,?,?,?,?,?,?,?,?,?)').run(byName[n].id, sub[s], week, g, title, 'الهدف: الطالب يعرف يحل 3 أنواع من المسائل.\nالتمهيد: سؤال من الحياة اليومية.\nالنشاط: شغل في مجموعات من 4.\nالتقييم: ورقة من 5 أسئلة.', status, note ?? null, status === 'sent' ? null : head[s], iso());
    prep('يوسف عادل', 'رياضيات', 'الصف الأول', 'حل المعادلات من الدرجة الأولى', 'approved', 'ممتاز'); prep('ندى إبراهيم', 'رياضيات', 'الصف التاني', 'نظرية فيثاغورس', 'sent'); prep('محمود رجب', 'رياضيات', 'الصف التالت', 'الاحتمالات', 'sent'); prep('طارق نبيل', 'لغة عربية', 'الصف التاني', 'الفاعل ونائب الفاعل', 'sent'); prep('دينا شوقي', 'علوم', 'الصف الأول', 'خواص المادة', 'returned', 'ضيف نشاط عملي في المعمل');
    q("INSERT INTO visits (school_id, teacher_id, visitor_id, day, period, class_id, scores, good, improve, status) VALUES (1,?,?,?,2,?,?,?,?,'done')").run(byName['يوسف عادل'].id, head['رياضيات'], addDays(week, -4), classes[0], JSON.stringify({ prep: 5, explain: 4, manage: 4, engage: 3, assess: 4 }), 'شرح مرتب وأمثلة قريبة من الطلبة.', 'محتاج يدي وقت أكتر لأسئلة الطلبة.');
    const slotNext = slots.find((x) => x.t === byName['ندى إبراهيم'].id && x.weekday === makePlan.weekday(nextDay)); if (slotNext) q('INSERT INTO visits (school_id, teacher_id, visitor_id, day, period, class_id) VALUES (1,?,?,?,?,?)').run(byName['ندى إبراهيم'].id, head['رياضيات'], nextDay, slotNext.period, slotNext.c);
    require('./seed-more')({ q, id, R, P, school, today, nextDay, boss, sub, head, byName, teachers, classes, slots, iso, clock });
    for (const n of notes) q('INSERT INTO notes (school_id, user_id, title, body, link, urgent, at, pushed) VALUES (1,?,?,?,?,?,?,1)').run(n[0], n[1], n[2], n[3], n[4], iso());
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; } finally { db.exec('PRAGMA foreign_keys = ON'); }
}
module.exports = { reset, demoClock, timetable, rng };
if (require.main === module) { reset(require('./db').open(), demoClock()); console.log('تم'); }
