// مولد الجدول، رغبات المدرسين، تبديل الحصص، الإشراف اليومي، لجان الامتحانات، وشاشة غرفة المدرسين
const TT = require('../lib/timetable');

module.exports = (ctx) => {
  const { app, q, tx, id, clock, P, U, N, auth, own, audit, throttle, isManager, leads, leadsTeacher, MANAGERS, prefs, savePrefs, allowed, can, mod, plan } = ctx;
  const { bad, HttpError, text, need, num, addDays, crypto } = U, min = plan.toMin;
  const staffOf = (s) => q("SELECT id, name, gender, arrive, active FROM users WHERE school_id = ? AND active = 1 AND role IN ('teacher','supervisor') ORDER BY name").all(s.id);
  const openDays = (s, from, n) => { const o = []; for (let i = 0; o.length < n && i < 40; i++) { const d = addDays(from, i); if (!P.schedule(s, d).off) o.push(d); } return o; };

  // ---------- المولد ----------
  const grid = (s) => { const w = P.settings(s).weekend, days = [0, 1, 2, 3, 4, 5, 6].filter((d) => !w.includes(d)), b = q('SELECT periods FROM bells WHERE school_id = ? ORDER BY is_default DESC, id LIMIT 1').get(s.id); return { days, per: b ? JSON.parse(b.periods).length : 7 }; };
  const loadRows = (s) => q('SELECT l.*, c.name class, b.name subject, u.name teacher, u.nisab, u.active FROM loads l JOIN classes c ON c.id = l.class_id JOIN subjects b ON b.id = l.subject_id JOIN users u ON u.id = l.teacher_id WHERE l.school_id = ? ORDER BY c.name, b.id').all(s.id);
  function problems(s, rows, g) {
    const N0 = g.days.length * g.per, out = [], sum = (k, name) => { const m = new Map(); for (const r of rows) { const x = m.get(r[k]) || { name: r[name], n: 0, nisab: r.nisab, active: r.active }; x.n += r.n; m.set(r[k], x); } return m; };
    for (const x of sum('class_id', 'class').values()) if (x.n > N0) out.push({ hard: 1, text: `${x.name}: ${x.n} حصة والأسبوع فيه ${N0} بس` });
    for (const [i, x] of sum('teacher_id', 'teacher')) { if (!x.active) out.push({ hard: 1, text: `${x.name}: ساب المدرسة، اختار مدرس تاني` }); if (x.n > N0) out.push({ hard: 1, text: `${x.name}: ${x.n} حصة والأسبوع فيه ${N0} بس` }); else if (x.nisab && x.n > x.nisab) out.push({ text: `${x.name}: ${x.n} حصة والنصاب ${x.nisab}` }); const w = q('SELECT COUNT(*) n FROM wishes WHERE user_id = ?').get(i).n; if (x.n > N0 - w && x.n <= N0) out.push({ text: `${x.name}: مش هينفع كل رغباته تتحقق مع ${x.n} حصة` }); }
    return out;
  }
  app.get('/api/gen', auth(), can('gen'), mod('gen'), (req, res) => {
    const s = req.school, g = grid(s), rows = loadRows(s), d = q('SELECT * FROM drafts WHERE school_id = ?').get(s.id);
    res.json({ ...g, rows, rules: prefs(s).gen, problems: problems(s, rows, g), classes: q('SELECT id, name FROM classes WHERE school_id = ? ORDER BY name').all(s.id), subjects: q('SELECT id, name FROM subjects WHERE school_id = ? ORDER BY id').all(s.id), teachers: staffOf(s).map((u) => ({ id: u.id, name: u.name, subjects: q('SELECT subject_id id FROM teaches WHERE user_id = ?').all(u.id).map((r) => r.id) })), wishes: q('SELECT COUNT(DISTINCT w.user_id) n FROM wishes w JOIN users u ON u.id = w.user_id WHERE u.school_id = ?').get(s.id).n, hasSlots: !!q('SELECT 1 FROM slots WHERE school_id = ?').get(s.id), draft: d && { at: d.at, ...JSON.parse(d.data) } });
  });
  app.post('/api/gen/loads', auth(), can('gen'), mod('gen'), (req, res) => {
    const s = req.school, b = req.body;
    tx(() => {
      if (b.from_slots) { // ياخد الأنصبة من الجدول الحالي بدل ما تتكتب من الأول
        const t = P.today(s); q('DELETE FROM loads WHERE school_id = ?').run(s.id);
        q('INSERT OR IGNORE INTO loads (school_id, class_id, subject_id, teacher_id, n) SELECT ?, class_id, subject_id, MAX(teacher_id), COUNT(*) FROM slots WHERE school_id = ? AND from_day <= ? AND (to_day IS NULL OR to_day >= ?) GROUP BY class_id, subject_id').run(s.id, s.id, t, t); return;
      }
      const c = own(req, 'classes', b.class_id).id, k = own(req, 'subjects', b.subject_id).id;
      if (b.remove) return q('DELETE FROM loads WHERE class_id = ? AND subject_id = ?').run(c, k);
      const t = own(req, 'users', b.teacher_id); if (!t.active || !['teacher', 'supervisor'].includes(t.role)) throw bad('اختار مدرس');
      q('INSERT INTO loads (school_id, class_id, subject_id, teacher_id, n) VALUES (?,?,?,?,?) ON CONFLICT (class_id, subject_id) DO UPDATE SET teacher_id = excluded.teacher_id, n = excluded.n').run(s.id, c, k, t.id, num(b.n, { min: 1, max: 30, int: true, name: 'عدد الحصص' }));
    });
    res.json({ ok: true });
  });
  const busyGen = new Set();
  app.post('/api/gen/run', auth(), can('gen'), mod('gen'), async (req, res, next) => {
    const s = req.school;
    try {
      const g = grid(s), rows = loadRows(s), rules = prefs(s).gen; if (!rows.length) throw bad('ضيف حصص كل فصل الأول');
      const hard = problems(s, rows, g).filter((x) => x.hard); if (hard.length) throw bad(hard[0].text);
      if (busyGen.size) throw bad('فيه جدول بيتعمل دلوقتي، استنى ثواني'); busyGen.add(s.id);
      const no = {}; for (const w of q('SELECT w.* FROM wishes w JOIN users u ON u.id = w.user_id WHERE u.school_id = ?').all(s.id)) { const d = g.days.indexOf(w.weekday); if (d >= 0 && w.period <= g.per) (no[w.user_id] ||= []).push(d * g.per + w.period - 1); }
      const r = await TT.run({ loads: rows.map((x) => ({ c: x.class_id, s: x.subject_id, t: x.teacher_id, n: x.n })), days: g.days.length, per: g.per, no, same: rules.same_day, run: rules.run, seed: Math.floor(Math.random() * 1e9) });
      const slots = r.slots.map((x) => ({ w: g.days[x.d], p: x.p, c: x.c, s: x.s, t: x.t })), name = new Map(staffOf(s).map((u) => [u.id, u.name]));
      const missed = {}; let wishes = 0; for (const a of Object.values(no)) wishes += a.length;
      for (const x of r.slots) if (no[x.t]?.includes(x.d * g.per + x.p - 1)) missed[x.t] = (missed[x.t] || 0) + 1;
      let twice = 0, runs = 0; const cd = {}, td = {}; for (const x of r.slots) { const k = `${x.c}|${x.s}|${x.d}`; cd[k] = (cd[k] || 0) + 1; (td[`${x.t}|${x.d}`] ||= []).push(x.p); }
      const cap = new Map(rows.map((x) => [`${x.class_id}|${x.subject_id}`, Math.max(rules.same_day, Math.ceil(x.n / g.days.length))])); for (const [k, n] of Object.entries(cd)) if (n > cap.get(k.split('|').slice(0, 2).join('|'))) twice++;
      for (const a of Object.values(td)) { a.sort((x, y) => x - y); let n = 1, m = 1; for (let i = 1; i < a.length; i++) { n = a[i] === a[i - 1] + 1 ? n + 1 : 1; m = Math.max(m, n); } if (m > rules.run) runs++; }
      const bad2 = Object.values(missed).reduce((a, b) => a + b, 0), data = { slots, wishes, kept: wishes - bad2, missed: Object.entries(missed).map(([t, n]) => ({ name: name.get(Number(t)), n })), twice, runs, tries: r.tries };
      q('INSERT INTO drafts (school_id, data, at) VALUES (?,?,?) ON CONFLICT (school_id) DO UPDATE SET data = excluded.data, at = excluded.at').run(s.id, JSON.stringify(data), P.iso()); res.json({ ok: true, n: slots.length });
    } catch (e) { next(e); } finally { busyGen.delete(s.id); }
  });
  app.post('/api/gen/apply', auth(), can('gen'), mod('gen'), (req, res) => {
    const s = req.school, from = U.day(req.body.from_day), d = q('SELECT * FROM drafts WHERE school_id = ?').get(s.id); if (!d) throw bad('اعمل الجدول الأول');
    if (!from || from <= P.today(s)) throw bad('الجدول الجديد يبدأ من بكرة أو بعده');
    const { slots } = JSON.parse(d.data);
    tx(() => {
      for (const x of q("SELECT * FROM swaps WHERE school_id = ? AND status IN ('asked','agreed','approved') AND (day_a >= ? OR day_b >= ?)").all(s.id, from, from)) { q("UPDATE swaps SET status = 'cancelled' WHERE id = ?").run(x.id); for (const u of [x.user_a, x.user_b]) N.notify(s, u, 'التبديل اتلغى', 'الجدول اتغير', '#/swaps'); }
      for (const x of q('SELECT * FROM slots WHERE school_id = ? AND (to_day IS NULL OR to_day >= ?)').all(s.id, from)) ctx.closeSlot(x, from);
      for (const x of slots) { ctx.addSlot(req, { weekday: x.w, period: x.p, class_id: x.c, subject_id: x.s, teacher_id: x.t, from_day: from }); q('INSERT OR IGNORE INTO teaches (user_id, subject_id) VALUES (?,?)').run(x.t, x.s); }
      q('DELETE FROM drafts WHERE school_id = ?').run(s.id);
      for (const r of q("SELECT DISTINCT day FROM covers WHERE school_id = ? AND day >= ? AND slot_id IS NOT NULL AND status != 'cancelled'").all(s.id, from)) P.sync(s, r.day);
      for (const t of new Set(slots.map((x) => x.t))) N.notify(s, t, 'جدول جديد', `يبدأ من ${from}`, `#/schedule?day=${from}`);
      audit(req, 'timetable', `جدول جديد من المولد، ${slots.length} حصة من ${from}`);
    });
    res.json({ ok: true });
  });
  app.get('/api/wishes', auth(), (req, res) => { const s = req.school, u = req.query.user && Number(req.query.user) !== req.user.id ? own(req, 'users', req.query.user) : req.user; if (u.id !== req.user.id && !leadsTeacher(req.user, u.id)) throw new HttpError(403, 'مش من صلاحياتك'); res.json({ ...grid(s), id: u.id, name: u.name, max: 6, list: q('SELECT weekday, period FROM wishes WHERE user_id = ?').all(u.id) }); });
  app.post('/api/wishes', auth(), (req, res) => {
    const s = req.school, boss = isManager(req.user), u = req.body.user && Number(req.body.user) !== req.user.id ? own(req, 'users', req.body.user) : req.user, g = grid(s), l = (Array.isArray(req.body.list) ? req.body.list : []).map((x) => [Number(x[0]), Number(x[1])]).filter(([d, p]) => g.days.includes(d) && p >= 1 && p <= g.per);
    if (u.id !== req.user.id && !boss) throw new HttpError(403, 'مش من صلاحياتك');
    if (!boss && l.length > 6) throw bad('أقصى عدد 6 حصص. لو محتاج أكتر كلّم الإدارة');
    tx(() => { q('DELETE FROM wishes WHERE user_id = ?').run(u.id); for (const [d, p] of l) q('INSERT OR IGNORE INTO wishes (user_id, weekday, period) VALUES (?,?,?)').run(u.id, d, p); }); res.json({ ok: true });
  });

  // ---------- تبديل حصة بين مدرسين ----------
  const SW = `SELECT w.*, a.name a, b.name b, sa.period pa, sb.period pb, ca.name ca, cb.name cb, ma.name ma, mb.name mb, sa.subject_id suba, sb.subject_id subb FROM swaps w JOIN users a ON a.id = w.user_a JOIN users b ON b.id = w.user_b JOIN slots sa ON sa.id = w.slot_a JOIN slots sb ON sb.id = w.slot_b JOIN classes ca ON ca.id = sa.class_id JOIN classes cb ON cb.id = sb.class_id JOIN subjects ma ON ma.id = sa.subject_id JOIN subjects mb ON mb.id = sb.subject_id`;
  const swapSees = (req, w) => [w.user_a, w.user_b].includes(req.user.id) || (allowed(req.school, req.user, 'swap') && (leadsTeacher(req.user, w.user_a) || leadsTeacher(req.user, w.user_b)));
  // نفس الفحص وقت الطلب ووقت الاعتماد، لأن الدنيا ممكن تتغير بينهم
  function swapCheck(s, w, states = new Map()) {
    const st = (d) => { if (!states.has(d)) states.set(d, P.dayState(s, d)); return states.get(d); }, A = st(w.day_a), B = st(w.day_b), x = A.slots.find((z) => z.id === w.slot_a), y = B.slots.find((z) => z.id === w.slot_b);
    if (!x || !y || x.teacher_id !== w.user_a || y.teacher_id !== w.user_b) return 'الجدول اتغير، اختار تاني';
    if (w.day_a === w.day_b && x.period === y.period) return 'الحصتين في نفس الوقت';
    if (P.started(s, { day: w.day_a, period: x.period }) || P.started(s, { day: w.day_b, period: y.period })) return 'الحصة بدأت خلاص';
    if (x.section && x.section !== q('SELECT gender g FROM users WHERE id = ?').get(w.user_b).g) return 'الفصل ده قسم تاني (بنين أو بنات)';
    if (y.section && y.section !== q('SELECT gender g FROM users WHERE id = ?').get(w.user_a).g) return 'الفصل ده قسم تاني (بنين أو بنات)';
    for (const [d, z] of [[w.day_a, x], [w.day_b, y]]) if (q("SELECT 1 FROM covers WHERE slot_id = ? AND day = ? AND status != 'cancelled'").get(z.id, d)) return 'الحصة دي عليها بديل بالفعل';
    if (A.away(w.user_a, x.period) || B.away(w.user_b, y.period)) return 'المدرس غايب أو في إجازة في الوقت ده';
    const b1 = P.busy(s, A, w.user_b, x.period); if (b1) return b1;
    return P.busy(s, B, w.user_a, y.period);
  }
  app.get('/api/swaps', auth(), mod('swaps'), (req, res) => {
    const s = req.school, u = req.user, today = P.today(s), boss = allowed(s, u, 'swap');
    const list = q(`${SW} WHERE w.school_id = ? ORDER BY w.status = 'agreed' DESC, w.status = 'asked' DESC, w.id DESC LIMIT 150`).all(s.id).filter((w) => swapSees(req, w)).map((w) => ({ ...w, old: w.day_a < today && w.day_b < today, act: w.status === 'asked' && w.user_b === u.id ? 'answer' : w.status === 'agreed' && boss && ![w.user_a, w.user_b].includes(u.id) ? 'approve' : null, mine: w.user_a === u.id }));
    const days = u.role === 'teacher' || u.role === 'supervisor' ? openDays(s, today, 12).map((d) => ({ day: d, slots: P.slotsOn(s, d).filter((x) => x.teacher_id === u.id && !P.started(s, { day: d, period: x.period })).map((x) => ({ id: x.id, period: x.period, class: x.class, subject: x.subject, swapped: x.swapped })) })).filter((d) => d.slots.length) : [];
    res.json({ list, days, approval: prefs(s).swap_ok });
  });
  app.get('/api/swaps/options', auth(), mod('swaps'), (req, res) => {
    const s = req.school, u = req.user, day = U.day(req.query.day), sid = Number(req.query.slot), states = new Map();
    if (!day || day < P.today(s)) throw bad('اختار يوم جاي');
    const mine = P.slotsOn(s, day).find((x) => x.id === sid && x.teacher_id === u.id); if (!mine) throw bad('الحصة دي مش في جدولك');
    const A = P.dayState(s, day), days = openDays(s, P.today(s), 8), subs = new Set(q('SELECT user_id id FROM teaches WHERE subject_id = ?').all(mine.subject_id).map((r) => r.id)), out = []; states.set(day, A);
    for (const d of days) for (const y of P.slotsOn(s, d)) {
      if (y.teacher_id === u.id || (y.class_id !== mine.class_id && !subs.has(y.teacher_id))) continue; // زميل بيدخل نفس الفصل، أو نفس المادة
      if (swapCheck(s, { day_a: day, slot_a: sid, user_a: u.id, day_b: d, slot_b: y.id, user_b: y.teacher_id }, states)) continue;
      out.push({ day: d, slot: y.id, period: y.period, class: y.class, subject: y.subject, teacher: y.teacher, same: y.class_id === mine.class_id });
    }
    out.sort((a, b) => b.same - a.same || a.day.localeCompare(b.day) || a.period - b.period); res.json({ list: out.slice(0, 60) });
  });
  app.post('/api/swaps', auth('teacher', 'supervisor'), mod('swaps'), (req, res) => {
    const s = req.school, u = req.user, b = req.body, sb = own(req, 'slots', b.slot_b), w = { day_a: U.day(b.day_a), slot_a: own(req, 'slots', b.slot_a).id, user_a: u.id, day_b: U.day(b.day_b), slot_b: sb.id };
    if (!w.day_a || !w.day_b) throw bad('اختار اليوم'); if ([w.day_a, w.day_b].some((d) => d > addDays(P.today(s), 45))) throw bad('التبديل لحد 45 يوم قدام');
    w.user_b = P.slotsOn(s, w.day_b).find((x) => x.id === sb.id)?.teacher_id; if (!w.user_b || w.user_b === u.id) throw bad('اختار حصة زميل');
    const n = tx(() => {
      const why = swapCheck(s, w); if (why) throw bad(why);
      if (q("SELECT 1 FROM swaps WHERE status IN ('asked','agreed') AND ((slot_a = ? AND day_a = ?) OR (slot_b = ? AND day_b = ?))").get(w.slot_a, w.day_a, w.slot_a, w.day_a)) throw bad('فيه طلب تبديل على الحصة دي مستني الرد');
      const i = id(q('INSERT INTO swaps (school_id, day_a, slot_a, user_a, day_b, slot_b, user_b, note, at) VALUES (?,?,?,?,?,?,?,?,?)').run(s.id, w.day_a, w.slot_a, w.user_a, w.day_b, w.slot_b, w.user_b, text(b.note, 200), P.iso()));
      N.notify(s, w.user_b, `${u.name} عايز يبدل معاك حصة`, text(b.note, 200), '#/swaps', true); return i;
    });
    res.json({ id: n });
  });
  app.post('/api/swaps/:id', auth(), mod('swaps'), (req, res) => {
    const s = req.school, u = req.user, w = own(req, 'swaps', req.params.id), act = req.body.act, set = (st) => q('UPDATE swaps SET status = ?, by_id = ? WHERE id = ?').run(st, u.id, w.id);
    const approve = () => { const why = swapCheck(s, w); if (why) throw bad(why); set('approved'); P.sync(s, w.day_a); P.sync(s, w.day_b); for (const x of [w.user_a, w.user_b]) if (x !== u.id) N.notify(s, x, 'التبديل اتعتمد', 'الجدول عندك اتحدّث', '#/swaps', true); audit(req, 'timetable', `تبديل حصص بين ${ctx.nameOf(w.user_a)} و${ctx.nameOf(w.user_b)}`); };
    tx(() => {
      if (act === 'cancel') { // قبل التنفيذ أي حد من الطرفين يقدر يتراجع
        if (![w.user_a, w.user_b].includes(u.id) && !allowed(s, u, 'swap')) throw new HttpError(403, 'مش من صلاحياتك');
        if (!['asked', 'agreed', 'approved'].includes(w.status)) throw bad('الطلب ده اتقفل');
        const p = (i) => q('SELECT period FROM slots WHERE id = ?').get(i).period;
        if (w.status === 'approved' && (P.started(s, { day: w.day_a, period: p(w.slot_a) }) || P.started(s, { day: w.day_b, period: p(w.slot_b) }))) throw bad('حصة من الاتنين اتاخدت خلاص، ما ينفعش يتلغي');
        set('cancelled'); if (w.status === 'approved') { P.sync(s, w.day_a); P.sync(s, w.day_b); } for (const x of [w.user_a, w.user_b]) if (x !== u.id) N.notify(s, x, 'التبديل اتلغى', '', '#/swaps', true);
      } else if (w.status === 'asked' && w.user_b === u.id && ['yes', 'no'].includes(act)) {
        if (act === 'no') { set('rejected'); N.notify(s, w.user_a, `${u.name} مش هيقدر يبدل`, text(req.body.note, 200), '#/swaps'); } else if (!prefs(s).swap_ok) approve();
        else { const why = swapCheck(s, w); if (why) throw bad(why); set('agreed'); for (const x of q('SELECT * FROM users WHERE school_id = ? AND active = 1').all(s.id)) if (allowed(s, x, 'swap') && ![w.user_a, w.user_b].includes(x.id) && (leadsTeacher(x, w.user_a) || leadsTeacher(x, w.user_b))) N.notify(s, x.id, 'تبديل حصة مستني الاعتماد', `${ctx.nameOf(w.user_a)} و${u.name}`, '#/swaps'); }
      } else if (w.status === 'agreed' && ['yes', 'no'].includes(act)) {
        if (!allowed(s, u, 'swap') || !swapSees(req, w) || [w.user_a, w.user_b].includes(u.id)) throw new HttpError(403, 'مش من صلاحياتك');
        if (act === 'no') { set('rejected'); for (const x of [w.user_a, w.user_b]) N.notify(s, x, 'التبديل اترفض', text(req.body.note, 200), '#/swaps'); } else approve();
      } else throw bad('الطلب ده اتقفل');
    });
    res.json({ ok: true });
  });

  // ---------- رسالة الغايب للبديل ----------
  app.get('/api/handovers', auth(), (req, res) => {
    const s = req.school, u = req.user, today = P.today(s);
    res.json({ list: q("SELECT v.id, v.slot_id, v.day, v.period, c.name class, b.name subject, t.name teacher, h.body, h.link FROM covers v JOIN classes c ON c.id = v.class_id JOIN subjects b ON b.id = v.subject_id LEFT JOIN users t ON t.id = v.teacher_id AND v.status IN ('accepted','done') LEFT JOIN handovers h ON h.slot_id = v.slot_id AND h.day = v.day WHERE v.school_id = ? AND v.absent_id = ? AND v.day >= ? AND v.slot_id IS NOT NULL AND v.status != 'cancelled' ORDER BY v.day, v.period LIMIT 40").all(s.id, u.id, today).filter((c) => !P.ended(s, c)) });
  });
  app.post('/api/handovers', auth(), (req, res) => {
    const s = req.school, b = req.body, c = P.cover(s, b.cover_id); if (!c.slot_id || c.status === 'cancelled') throw bad('الحصة دي اتلغت');
    if (c.absent_id !== req.user.id && !leads(req.user, c.subject_id)) throw new HttpError(403, 'الحصة دي مش بتاعتك'); if (P.ended(s, c)) throw bad('الحصة خلصت');
    const body = need(b.body, 'اكتب المطلوب من زميلك', 1500), link = ctx.httpsLink(b.link);
    q('INSERT INTO handovers (slot_id, day, school_id, user_id, body, link, at) VALUES (?,?,?,?,?,?,?) ON CONFLICT (slot_id, day) DO UPDATE SET body = excluded.body, link = excluded.link, user_id = excluded.user_id, at = excluded.at').run(c.slot_id, c.day, s.id, req.user.id, body, link, P.iso());
    if (c.teacher_id && c.status === 'accepted') N.notify(s, c.teacher_id, `${req.user.name} كتب لك المطلوب في الحصة`, `${P.label(s, c.id)}: ${body.slice(0, 100)}`, '#/', true); res.json({ ok: true });
  });

  // ---------- الإشراف اليومي ----------
  const minutes = (x) => min(x.end) - min(x.start);
  // مين ينفع يقف في المكان ده: موجود، مش في حصة وقتها، والأقل إشرافاً الأول
  function dutyFree(s, day, pt, st = P.dayState(s, day)) {
    const a = min(pt.start), z = min(pt.end), had = new Map(q('SELECT d.user_id id, SUM((substr(p.end,1,2)*60+substr(p.end,4,2)) - (substr(p.start,1,2)*60+substr(p.start,4,2))) n FROM duties d JOIN duty_points p ON p.id = d.point_id WHERE d.school_id = ? AND d.day BETWEEN ? AND ? GROUP BY d.user_id').all(s.id, addDays(day, -45), addDays(day, 14)).map((r) => [r.id, r.n]));
    const over = st.sch.periods.filter((p) => p.s < z && p.e > a).map((p) => p.n), today = q('SELECT d.user_id, p.start, p.end FROM duties d JOIN duty_points p ON p.id = d.point_id WHERE d.school_id = ? AND d.day = ?').all(s.id, day), cov = P.coversOn(s, day);
    return st.staff.filter((u) => u.active).map((u) => {
      const own = st.mine(u.id); if (!own.length && u.arrive === 'first') return null;
      if (st.att.get(u.id)?.status === 'absent' || st.onLeave(u.id) || over.some((p) => own.some((x) => x.period === p) || st.away(u.id, p) || cov.some((c) => c.teacher_id === u.id && c.period === p && ['offered', 'accepted', 'done'].includes(c.status)))) return null;
      const td = today.filter((x) => x.user_id === u.id); if (td.some((x) => min(x.start) < z && min(x.end) > a)) return null;
      // اللي عنده حصة قبلها على طول أو بعدها أقرب للمكان ومش هيستنى مخصوص
      return { id: u.id, name: u.name, min: had.get(u.id) || 0, today: td.length, near: own.length ? Math.min(...own.map((x) => { const p = st.sch.periods[x.period - 1]; return Math.min(Math.abs(p.s - z), Math.abs(a - p.e)); })) : 999 };
    }).filter(Boolean).sort((x, y) => x.today - y.today || x.min - y.min || x.near - y.near || x.id - y.id);
  }
  const dutyRow = (s, st, d) => ({ id: d.id, user_id: d.user_id, name: d.name, phone: d.phone, done: !!d.done_at, away: st.att.get(d.user_id)?.status === 'absent' || !!st.onLeave(d.user_id) });
  const dutyOf = (s, day, st = P.dayState(s, day)) => { const rows = q('SELECT d.*, u.name, u.phone FROM duties d JOIN users u ON u.id = d.user_id WHERE d.school_id = ? AND d.day = ?').all(s.id, day); return q('SELECT * FROM duty_points WHERE school_id = ? AND active = 1 ORDER BY start, id').all(s.id).map((p) => ({ ...p, people: rows.filter((r) => r.point_id === p.id).map((r) => dutyRow(s, st, r)) })); };
  ctx.dutyOf = dutyOf;
  app.get('/api/duty', auth(), mod('duty'), (req, res) => {
    const s = req.school, u = req.user, day = U.day(req.query.day) || P.today(s), w = plan.weekStart(day), days = [];
    for (let i = 0; i < 7; i++) { const d = addDays(w, i), sch = P.schedule(s, d); if (!sch.off) days.push({ day: d, points: dutyOf(s, d) }); }
    const n = new Map(); for (const r of q('SELECT d.user_id id, u.name, p.start, p.end, d.done_at FROM duties d JOIN users u ON u.id = d.user_id JOIN duty_points p ON p.id = d.point_id WHERE d.school_id = ? AND d.day BETWEEN ? AND ?').all(s.id, `${day.slice(0, 7)}-01`, `${day.slice(0, 7)}-31`)) { const x = n.get(r.id) || { id: r.id, name: r.name, n: 0, min: 0 }; x.n++; x.min += minutes(r); n.set(r.id, x); }
    const now = P.local(s); res.json({ week: w, today: P.today(s), now: now.min, days, manage: allowed(s, u, 'duty'), fair: [...n.values()].sort((a, b) => b.min - a.min), points: q('SELECT * FROM duty_points WHERE school_id = ? ORDER BY active DESC, start').all(s.id) });
  });
  app.post('/api/duty/points', auth(), can('duty'), mod('duty'), (req, res) => {
    const s = req.school, b = req.body, [a, z] = ctx.span(b), v = [need(b.name, 'اكتب اسم المكان', 60), a, z, num(b.need ?? 1, { min: 1, max: 20, int: true, name: 'العدد' }), b.active === undefined || b.active ? 1 : 0];
    if (b.id) q('UPDATE duty_points SET name = ?, start = ?, end = ?, need = ?, active = ? WHERE id = ?').run(...v, own(req, 'duty_points', b.id).id); else q('INSERT INTO duty_points (name, start, end, need, active, school_id) VALUES (?,?,?,?,?,?)').run(...v, s.id);
    audit(req, 'duty', `مكان إشراف ${v[0]}`); res.json({ ok: true });
  });
  app.post('/api/duty/fill', auth(), can('duty'), mod('duty'), (req, res) => {
    const s = req.school, from = U.day(req.body.from) || P.today(s), start = from < P.today(s) ? P.today(s) : from, weeks = num(req.body.weeks ?? 1, { min: 1, max: 4, int: true, name: 'عدد الأسابيع' }), end = addDays(plan.weekStart(start), weeks * 7 - 1), told = new Map(); let n = 0, short = 0;
    tx(() => { for (let d = start; d <= end; d = addDays(d, 1)) { if (P.schedule(s, d).off) continue; const st = P.dayState(s, d); for (const p of dutyOf(s, d, st)) { if (d === P.today(s) && P.local(s).min >= min(p.end)) continue; for (let k = p.people.filter((x) => !x.away).length; k < p.need; k++) { const f = dutyFree(s, d, p, st)[0]; if (!f) { short++; continue; } q('INSERT INTO duties (school_id, day, point_id, user_id) VALUES (?,?,?,?)').run(s.id, d, p.id, f.id); told.set(f.id, (told.get(f.id) || 0) + 1); n++; } } }
      for (const [u, k] of told) N.notify(s, u, 'جدول الإشراف نزل', `عدد مراتك ${k}`, '#/duty'); audit(req, 'duty', `توزيع الإشراف من ${start} لحد ${end}، ${n} مرة`); });
    res.json({ n, short });
  });
  app.get('/api/duty/free', auth(), can('duty'), mod('duty'), (req, res) => res.json({ list: dutyFree(req.school, U.day(req.query.day) || P.today(req.school), own(req, 'duty_points', req.query.point)).slice(0, 40) }));
  app.post('/api/duty/assign', auth(), can('duty'), mod('duty'), (req, res) => {
    const s = req.school, b = req.body, day = U.day(b.day), p = own(req, 'duty_points', b.point_id); if (!day || day < P.today(s)) throw bad('اختار النهارده أو يوم جاي');
    tx(() => {
      const old = b.instead && own(req, 'duties', b.instead); if (old) { q('DELETE FROM duties WHERE id = ?').run(old.id); if (old.user_id !== Number(b.user_id)) N.notify(s, old.user_id, 'إشرافك اتنقل لزميل', `${p.name} · ${day}`, '#/duty'); }
      if (!b.user_id) return; const f = dutyFree(s, day, p).find((x) => x.id === Number(b.user_id)); if (!f) throw bad('المدرس ده مش فاضي في الوقت ده');
      q('INSERT INTO duties (school_id, day, point_id, user_id) VALUES (?,?,?,?)').run(s.id, day, p.id, f.id); N.notify(s, f.id, 'عليك إشراف', `${p.name} · ${day} · ${p.start}`, '#/duty', day === P.today(s));
    });
    res.json({ ok: true });
  });
  app.post('/api/duty/:id/done', auth(), mod('duty'), (req, res) => {
    const s = req.school, d = own(req, 'duties', req.params.id), p = own(req, 'duty_points', d.point_id), now = P.local(s);
    if (d.user_id !== req.user.id) throw new HttpError(403, 'الإشراف ده مش عليك'); if (d.day !== now.day || now.min < min(p.start) - 10 || now.min > min(p.end)) throw bad('التأكيد في وقت الإشراف بس');
    q('UPDATE duties SET done_at = ? WHERE id = ?').run(P.iso(), d.id); res.json({ ok: true });
  });

  // ---------- لجان الامتحانات ----------
  // الملاحظ لازم يكون فاضي، ومش مدرس المادة نفسها، والأقل لجاناً الأول
  function examFree(s, x, lessons) {
    const a = min(x.start), z = min(x.end), st = P.dayState(s, x.day), over = lessons ? [] : st.sch.periods.filter((p) => p.s < z && p.e > a).map((p) => p.n), same = new Set(x.subject_id ? q('SELECT user_id id FROM teaches WHERE subject_id = ?').all(x.subject_id).map((r) => r.id) : []);
    const all = q('SELECT i.user_id, e.day, e.start, e.end, e.id FROM invigilators i JOIN exams e ON e.id = i.exam_id WHERE e.school_id = ? AND e.day BETWEEN ? AND ?').all(s.id, addDays(x.day, -30), addDays(x.day, 30)), load = (u) => all.filter((r) => r.user_id === u).reduce((n, r) => n + minutes(r), 0);
    return st.staff.filter((u) => u.active && !same.has(u.id) && st.att.get(u.id)?.status !== 'absent' && !st.onLeave(u.id) && !over.some((p) => st.mine(u.id).some((y) => y.period === p) || st.away(u.id, p)) && !all.some((r) => r.user_id === u.id && r.day === x.day && min(r.start) < z && min(r.end) > a)).map((u) => ({ id: u.id, name: u.name, min: load(u.id), today: all.filter((r) => r.user_id === u.id && r.day === x.day).length })).sort((p, r) => p.min - r.min || p.today - r.today || p.id - r.id);
  }
  const examView = (s, x) => { const st = P.dayState(s, x.day); return { ...x, people: q('SELECT u.id, u.name, u.phone FROM invigilators i JOIN users u ON u.id = i.user_id WHERE i.exam_id = ? ORDER BY u.name').all(x.id).map((u) => ({ ...u, away: st.att.get(u.id)?.status === 'absent' || !!st.onLeave(u.id) })) }; };
  app.get('/api/exams', auth(), mod('exams'), (req, res) => {
    const s = req.school, u = req.user, manage = allowed(s, u, 'exam'), list = q('SELECT e.*, b.name subject FROM exams e LEFT JOIN subjects b ON b.id = e.subject_id WHERE e.school_id = ? AND e.day >= ? ORDER BY e.day, e.start, e.room LIMIT 300').all(s.id, addDays(P.today(s), -3)).map((x) => examView(s, x));
    const n = new Map(); for (const x of list) for (const p of x.people) { const o = n.get(p.id) || { id: p.id, name: p.name, n: 0, min: 0 }; o.n++; o.min += minutes(x); n.set(p.id, o); }
    res.json({ manage, list: manage ? list : list.filter((x) => x.people.some((p) => p.id === u.id)), fair: manage ? [...n.values()].sort((a, b) => b.min - a.min) : [], subjects: q('SELECT id, name FROM subjects WHERE school_id = ?').all(s.id) });
  });
  app.post('/api/exams', auth(), can('exam'), mod('exams'), (req, res) => {
    const s = req.school, b = req.body, day = U.day(b.day), [a, z] = ctx.span(b); if (!day || day < P.today(s)) throw bad('اختار يوم جاي');
    const rooms = String(b.rooms || b.room || '').split(/[\n،,]/).map((x) => text(x, 40)).filter(Boolean).slice(0, 60); if (!rooms.length) throw bad('اكتب أرقام أو أسماء اللجان');
    const v = [need(b.title, 'اكتب اسم الامتحان', 80), day, a, z, b.subject_id ? own(req, 'subjects', b.subject_id).id : null, num(b.need ?? 2, { min: 1, max: 6, int: true, name: 'عدد الملاحظين' })];
    tx(() => { for (const r of rooms) q('INSERT INTO exams (title, day, start, end, subject_id, need, room, school_id) VALUES (?,?,?,?,?,?,?,?)').run(...v, r, s.id); audit(req, 'exam', `${v[0]} يوم ${day}، ${rooms.length} لجان`); }); res.json({ n: rooms.length });
  });
  app.post('/api/exams/fill', auth(), can('exam'), mod('exams'), (req, res) => {
    const s = req.school, told = new Set(); let n = 0, short = 0;
    tx(() => { for (const x of q('SELECT * FROM exams WHERE school_id = ? AND day >= ? ORDER BY day, start, id').all(s.id, P.today(s))) { const have = examView(s, x).people; for (const p of have.filter((y) => y.away)) q('DELETE FROM invigilators WHERE exam_id = ? AND user_id = ?').run(x.id, p.id); for (let k = have.filter((y) => !y.away).length; k < x.need; k++) { const f = examFree(s, x, !!req.body.no_lessons)[0]; if (!f) { short++; continue; } q('INSERT INTO invigilators (exam_id, user_id) VALUES (?,?)').run(x.id, f.id); told.add(f.id); n++; } }
      for (const u of told) N.notify(s, u, 'جدول الملاحظة نزل', 'افتح لجان الامتحانات وشوف مواعيدك', '#/exams'); audit(req, 'exam', `توزيع الملاحظين، ${n}`); });
    res.json({ n, short });
  });
  app.get('/api/exams/:id/free', auth(), can('exam'), mod('exams'), (req, res) => res.json({ list: examFree(req.school, own(req, 'exams', req.params.id), !!req.query.all).slice(0, 40) }));
  app.post('/api/exams/:id', auth(), can('exam'), mod('exams'), (req, res) => {
    const s = req.school, x = own(req, 'exams', req.params.id), b = req.body;
    tx(() => {
      if (b.remove) { for (const p of q('SELECT user_id id FROM invigilators WHERE exam_id = ?').all(x.id)) N.notify(s, p.id, 'اللجنة اتلغت', `${x.title} · ${x.day} · ${x.room}`, '#/exams'); q('DELETE FROM exams WHERE id = ?').run(x.id); audit(req, 'exam', `حذف ${x.title} ${x.room}`); return; }
      if (b.out) { q('DELETE FROM invigilators WHERE exam_id = ? AND user_id = ?').run(x.id, Number(b.out) || 0); N.notify(s, own(req, 'users', b.out).id, 'اتشلت من لجنة', `${x.title} · ${x.day} · ${x.room}`, '#/exams'); }
      if (b.add) { const f = examFree(s, x, !!b.no_lessons).find((y) => y.id === Number(b.add)); if (!f) throw bad('المدرس ده مش فاضي أو بيدرّس نفس المادة'); q('INSERT INTO invigilators (exam_id, user_id) VALUES (?,?)').run(x.id, f.id); N.notify(s, f.id, 'عليك ملاحظة', `${x.title} · ${x.day} · ${x.start} · ${x.room}`, '#/exams'); }
    });
    res.json({ ok: true });
  });

  // ---------- شاشة غرفة المدرسين ----------
  app.post('/api/tv-link', auth(...MANAGERS), mod('tv'), (req, res) => { const s = req.school; let t = prefs(s).tv_token; if (!t || req.body.fresh) { t = crypto.randomBytes(16).toString('hex'); savePrefs(s, { tv_token: t }); } res.json({ path: `/tv/${t}` }); });
  app.get('/api/tv/:t', (req, res) => {
    throttle(`tv:${req.ip}`, 2000); const row = /^[a-f0-9]{32}$/.test(req.params.t) && q("SELECT school_id id FROM prefs WHERE json_extract(data, '$.tv_token') = ?").get(req.params.t), s = row && q('SELECT * FROM schools WHERE id = ?').get(row.id), p = s && prefs(s);
    if (!s || p.off.includes('tv')) throw new HttpError(404, 'رابط الشاشة غلط');
    const l = P.local(s), sch = P.schedule(s, l.day), on = (k) => p.tv[k] && !p.off.includes({ duty: 'duty', events: 'events', kudos: 'kudos' }[k]), first = (n) => n;
    res.json({ school: s.name, color: p.color, motto: p.motto, notice: p.tv.notice, day: l.day, min: l.min, now: clock(), tz: P.tz(s), country: s.country, hijri: ctx.hijri(s), off: sch.off && sch.title, periods: sch.periods,
      covers: p.tv.covers ? P.coversOn(s, l.day).filter((c) => c.period && c.slot_id && !P.ended(s, c)).map((c) => ({ period: c.period, class: c.class, subject: c.subject, absent: c.absent, teacher: ['accepted', 'done'].includes(c.status) ? first(c.teacher) : null })) : null,
      duty: on('duty') && !sch.off ? dutyOf(s, l.day).filter((d) => min(d.end) > l.min).map((d) => ({ name: d.name, start: d.start, end: d.end, people: d.people.filter((x) => !x.away).map((x) => x.name) })) : null,
      events: on('events') ? q('SELECT title, from_day, to_day FROM events WHERE school_id = ? AND to_day >= ? ORDER BY from_day LIMIT 4').all(s.id, l.day) : null,
      kudos: on('kudos') ? q('SELECT k.kind, k.body, t.name FROM kudos k JOIN users t ON t.id = k.to_id WHERE k.school_id = ? AND k.at >= ? ORDER BY k.id DESC LIMIT 3').all(s.id, new Date(clock() - 14 * 864e5).toISOString()) : null });
  });
};
