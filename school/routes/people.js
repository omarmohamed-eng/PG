// المدرسين والمواد والفصول، الجدول، المواعيد، التقويم، الإعدادات، والاستيراد من Excel
const { COUNTRIES } = require('../lib/countries');
const ROLES = ['principal', 'deputy', 'supervisor', 'teacher', 'accountant'];
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

module.exports = (ctx) => {
  const { app, q, tx, id, P, U, N, auth, own, audit, demo, isManager, leadsTeacher, MANAGERS, plan } = ctx;
  const { bad, HttpError, text, need, num, money, phone, digits, addDays, crypto } = U;
  const norm = (t) => String(t || '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
  const dayNo = (t) => { const x = norm(t).replace(/^ال/, '').replace('اتنين', 'اثنين').replace('تلات', 'ثلاثاء').replace(/^ثلاثاءا?ء?$/, 'ثلاثاء').replace(/^اربع$/, 'اربعاء'); return DAYS.findIndex((d) => norm(d).replace(/^ال/, '') === x); };

  app.get('/api/staff', auth(...MANAGERS, 'supervisor', 'accountant'), (req, res) => {
    const s = req.school, u = req.user, day = P.today(s), st = P.dayState(s, day), cov = P.coversOn(s, day), cur = st.sch.periods.find((p) => st.now.min >= p.s && st.now.min < p.e);
    const month = P.monthOf(day), n = P.counts(s, `${month}-01`, `${month}-31`), sub = q('SELECT t.user_id, b.id, b.name FROM teaches t JOIN subjects b ON b.id = t.subject_id WHERE b.school_id = ?').all(s.id);
    const load = new Map(q('SELECT teacher_id id, COUNT(*) n FROM slots WHERE school_id = ? AND from_day <= ? AND (to_day IS NULL OR to_day >= ?) GROUP BY teacher_id').all(s.id, day, day).map((r) => [r.id, r.n]));
    const list = q('SELECT * FROM users WHERE school_id = ? ORDER BY active DESC, name').all(s.id).filter((x) => u.role !== 'supervisor' || leadsTeacher(u, x.id)).map((x) => {
      const a = st.att.get(x.id), slot = cur && st.mine(x.id).find((y) => y.period === cur.n), c = cur && cov.find((v) => v.teacher_id === x.id && v.period === cur.n && ['accepted', 'done'].includes(v.status));
      let now = null;
      if (['teacher', 'supervisor'].includes(x.role) && x.active) now = st.sch.off ? null : a?.status === 'absent' ? ['absent'] : st.onLeave(x.id) && a?.status !== 'present' ? ['leave'] : c ? ['extra', c.class || c.title] : slot && !st.away(x.id, cur.n) ? ['class', slot.class] : a?.status !== 'present' ? ['missing'] : a.late_min && !cur ? ['late', a.late_min] : ['free'];
      const o = { id: x.id, name: x.name, phone: x.phone, role: x.role, gender: x.gender, active: x.active, left_on: x.left_on, subjects: sub.filter((y) => y.user_id === x.id).map((y) => ({ id: y.id, name: y.name })), nisab: x.nisab, load: load.get(x.id) || 0, extra: n.get(x.id) || 0, can_extra: x.can_extra, now };
      if (isManager(u)) Object.assign(o, { rate: x.rate, arrive: x.arrive, leave_days: x.leave_days, ready: !!x.pass, invited: !!x.invite_hash });
      return o;
    });
    res.json({ list, subjects: q('SELECT b.id, b.name, b.supervisor_id, u.name supervisor FROM subjects b LEFT JOIN users u ON u.id = b.supervisor_id WHERE b.school_id = ? ORDER BY b.id').all(s.id).filter((b) => u.role !== 'supervisor' || b.supervisor_id === u.id), classes: q('SELECT id, name, section FROM classes WHERE school_id = ? ORDER BY name').all(s.id), period: cur?.n || null });
  });
  function setTeaches(req, uid, ids) { q('DELETE FROM teaches WHERE user_id = ?').run(uid); for (const i of new Set((ids || []).map(Number).filter(Boolean))) q('INSERT INTO teaches (user_id, subject_id) VALUES (?,?)').run(uid, own(req, 'subjects', i).id); }
  function person(b, s) {
    const c = U.countryOf(s.country), o = { name: need(b.name, 'اكتب الاسم', 80), phone: phone(b.phone, s.country), role: b.role, gender: b.gender === 'f' ? 'f' : 'm', nisab: num(b.nisab ?? c.nisab, { min: 0, max: 60, int: true, name: 'النصاب' }), rate: b.rate === '' || b.rate == null ? null : money(b.rate, { name: 'سعر الحصة' }), arrive: b.arrive === 'first' ? 'first' : 'day', can_extra: b.can_extra === 0 || b.can_extra === false ? 0 : 1, leave_days: num(b.leave_days ?? c.leave_days, { min: 0, max: 90, name: 'رصيد الإجازات' }) };
    if (!ROLES.includes(o.role)) throw bad('اختار الوظيفة');
    return o;
  }
  app.post('/api/staff', auth(...MANAGERS), (req, res) => {
    const o = person(req.body, req.school);
    if (o.role === 'principal' && req.user.role !== 'principal') throw new HttpError(403, 'المدير بس اللي يضيف مدير');
    const uid = tx(() => { const n = id(q('INSERT INTO users (school_id, name, phone, role, gender, nisab, rate, arrive, can_extra, leave_days) VALUES (?,?,?,?,?,?,?,?,?,?)').run(req.school.id, o.name, o.phone, o.role, o.gender, o.nisab, o.rate, o.arrive, o.can_extra, o.leave_days)); setTeaches(req, n, req.body.subjects); audit(req, 'staff', `إضافة ${o.name}`); return n; });
    res.json({ id: uid });
  });
  app.post('/api/staff/:id', auth(...MANAGERS), (req, res) => {
    const u = own(req, 'users', req.params.id), o = person(req.body, req.school);
    if ((u.role === 'principal' || o.role === 'principal') && req.user.role !== 'principal') throw new HttpError(403, 'بيانات المدير يعدلها المدير بس');
    if (u.role === 'principal' && o.role !== 'principal') lastPrincipal(req, u);
    tx(() => {
      q('UPDATE users SET name = ?, phone = ?, role = ?, gender = ?, nisab = ?, rate = ?, arrive = ?, can_extra = ?, leave_days = ? WHERE id = ?').run(o.name, o.phone, o.role, o.gender, o.nisab, o.rate, o.arrive, o.can_extra, o.leave_days, u.id);
      setTeaches(req, u.id, req.body.subjects);
      if (o.role !== 'supervisor') q('UPDATE subjects SET supervisor_id = NULL WHERE supervisor_id = ?').run(u.id);
      audit(req, 'staff', `تعديل ${o.name}${u.rate !== o.rate ? ` · سعر الحصة ${u.rate == null ? 'العادي' : u.rate / 100} ← ${o.rate == null ? 'العادي' : o.rate / 100}` : ''}${u.role !== o.role ? ` · ${u.role} ← ${o.role}` : ''}`);
    });
    res.json({ ok: true });
  });
  const lastPrincipal = (req, u) => { if (q("SELECT COUNT(*) n FROM users WHERE school_id = ? AND role = 'principal' AND active = 1 AND id != ?").get(req.school.id, u.id).n === 0) throw bad('لازم يفضل مدير واحد على الأقل'); };
  app.post('/api/staff/:id/invite', auth(...MANAGERS), (req, res) => {
    const u = own(req, 'users', req.params.id);
    if (u.role === 'principal' && req.user.role !== 'principal') throw new HttpError(403, 'المدير بس');
    if (!u.active) throw bad('الحساب ده موقوف');
    const token = crypto.randomBytes(20).toString('hex');
    q('UPDATE users SET invite_hash = ?, invite_until = ? WHERE id = ?').run(U.sha(token), new Date(Date.now() + 7 * 864e5).toISOString(), u.id);
    audit(req, 'staff', `رابط دخول لـ ${u.name}`); res.json({ path: `/#/invite/${token}`, name: u.name, phone: u.phone });
  });
  // مدرس ساب المدرسة: سجله يفضل، وجدوله كله يتنقل لبديل مرة واحدة
  app.post('/api/staff/:id/leave', auth(...MANAGERS), (req, res) => {
    const s = req.school, u = own(req, 'users', req.params.id), day = U.day(req.body.day) || P.today(s);
    if (u.id === req.user.id) throw bad('ما ينفعش توقف حسابك بنفسك');
    if (u.role === 'principal') { if (req.user.role !== 'principal') throw new HttpError(403, 'المدير بس'); lastPrincipal(req, u); }
    if (day < P.today(s)) throw bad('اختار النهارده أو يوم جاي');
    const slots = q('SELECT * FROM slots WHERE teacher_id = ? AND (to_day IS NULL OR to_day >= ?)').all(u.id, day), to = req.body.to && own(req, 'users', req.body.to);
    const held = q("SELECT COUNT(*) n FROM assets WHERE holder_id = ? AND state != 'lost'").get(u.id).n;
    if (held && !req.body.assets_ok) throw bad(`لسه معاه ${held} من عهدة المدرسة. استلمها منه الأول`);
    if (slots.length && !to) throw bad(`عنده ${slots.length} حصة في الجدول، اختار مين ياخدهم`);
    tx(() => {
      for (const x of slots) { closeSlot(x, day); addSlot(req, { ...x, teacher_id: to.id, from_day: x.from_day > day ? x.from_day : day, to_day: x.to_day }); }
      q('UPDATE subjects SET supervisor_id = NULL WHERE supervisor_id = ?').run(u.id);
      for (const c of q("SELECT * FROM covers WHERE teacher_id = ? AND day >= ? AND status IN ('offered','accepted','requested')").all(u.id, day)) c.slot_id ? P.reopen(s, c, u.id, 'away') : q("UPDATE covers SET status = 'cancelled' WHERE id = ?").run(c.id);
      q('UPDATE users SET active = 0, left_on = ?, invite_hash = NULL WHERE id = ?').run(day, u.id);
      q('DELETE FROM sessions WHERE user_id = ?').run(u.id); q('DELETE FROM push_subs WHERE user_id = ?').run(u.id);
      P.sync(s, P.today(s)); audit(req, 'staff', `${u.name} ساب المدرسة يوم ${day}${to ? ` والجدول راح لـ ${to.name}` : ''}`);
    });
    res.json({ ok: true, moved: slots.length });
  });
  app.post('/api/staff/:id/back', auth(...MANAGERS), (req, res) => { const u = own(req, 'users', req.params.id); q('UPDATE users SET active = 1, left_on = NULL WHERE id = ?').run(u.id); audit(req, 'staff', `رجوع ${u.name}`); res.json({ ok: true }); });

  app.post('/api/subjects', auth(...MANAGERS), (req, res) => {
    const b = req.body, sup = b.supervisor_id ? own(req, 'users', b.supervisor_id) : null;
    if (sup && sup.role !== 'supervisor') throw bad('الشخص ده وظيفته مش مشرف، غيّرها من بياناته الأول');
    const name = need(b.name, 'اكتب اسم المادة', 60);
    if (b.id) q('UPDATE subjects SET name = ?, supervisor_id = ? WHERE id = ?').run(name, sup?.id ?? null, own(req, 'subjects', b.id).id); else q('INSERT INTO subjects (school_id, name, supervisor_id) VALUES (?,?,?)').run(req.school.id, name, sup?.id ?? null);
    audit(req, 'setup', `مادة ${name}`); res.json({ ok: true });
  });
  app.post('/api/classes', auth(...MANAGERS), (req, res) => {
    const b = req.body, name = need(b.name, 'اكتب اسم الفصل', 40), sec = ['m', 'f'].includes(b.section) ? b.section : '';
    if (b.id) q('UPDATE classes SET name = ?, section = ? WHERE id = ?').run(name, sec, own(req, 'classes', b.id).id); else q('INSERT INTO classes (school_id, name, section) VALUES (?,?,?)').run(req.school.id, name, sec);
    audit(req, 'setup', `فصل ${name}`); res.json({ ok: true });
  });

  // ---------- الجدول الأسبوعي ----------
  const overlap = '(to_day IS NULL OR to_day >= ?) AND (? IS NULL OR from_day <= ?)';
  function conflict(sid, x, skip = 0) {
    const args = [sid, x.weekday, x.period, x.from_day, x.to_day ?? null, x.to_day ?? null, skip];
    const t = q(`SELECT c.name FROM slots s JOIN classes c ON c.id = s.class_id WHERE s.school_id = ? AND weekday = ? AND period = ? AND ${overlap} AND s.id != ? AND s.teacher_id = ?`).get(...args, x.teacher_id);
    if (t) return `المدرس عنده ${t.name} في نفس الوقت`;
    const c = q(`SELECT u.name FROM slots s JOIN users u ON u.id = s.teacher_id WHERE s.school_id = ? AND weekday = ? AND period = ? AND ${overlap} AND s.id != ? AND s.class_id = ?`).get(...args, x.class_id);
    return c ? `الفصل مع ${c.name} في نفس الوقت` : null;
  }
  function addSlot(req, x) {
    const why = conflict(req.school.id, x); if (why) throw bad(`${DAYS[x.weekday]} الحصة ${x.period}: ${why}`);
    return id(q('INSERT INTO slots (school_id, weekday, period, class_id, subject_id, teacher_id, from_day, to_day) VALUES (?,?,?,?,?,?,?,?)').run(req.school.id, x.weekday, x.period, x.class_id, x.subject_id, x.teacher_id, x.from_day, x.to_day ?? null));
  }
  function closeSlot(x, day) { // الحصة تقف من اليوم ده، واللي قبله يفضل زي ما هو
    const used = q('SELECT 1 FROM covers WHERE slot_id = ?1 UNION ALL SELECT 1 FROM swaps WHERE slot_a = ?1 OR slot_b = ?1 UNION ALL SELECT 1 FROM handovers WHERE slot_id = ?1').get(x.id);
    if (x.from_day >= day && !used) q('DELETE FROM slots WHERE id = ?').run(x.id);
    else q('UPDATE slots SET to_day = ? WHERE id = ?').run(addDays(day, -1), x.id);
  }
  Object.assign(ctx, { addSlot, closeSlot });
  app.get('/api/timetable', auth(...MANAGERS, 'supervisor'), (req, res) => {
    const s = req.school, day = U.day(req.query.day) || P.today(s);
    res.json({ day, days: DAYS.map((name, n) => ({ n, name })).filter((d) => !P.settings(s).weekend.includes(d.n)), periods: P.schedule(s, nextOpen(s, day)).periods.length || 7,
      slots: q('SELECT x.*, c.name class, b.name subject, u.name teacher FROM slots x JOIN classes c ON c.id = x.class_id JOIN subjects b ON b.id = x.subject_id JOIN users u ON u.id = x.teacher_id WHERE x.school_id = ? AND x.from_day <= ? AND (x.to_day IS NULL OR x.to_day >= ?)').all(s.id, day, day) });
  });
  const nextOpen = (s, d) => { for (let i = 0; i < 14; i++) { const x = addDays(d, i); if (!P.schedule(s, x).off) return x; } return d; };
  app.post('/api/slots', auth(...MANAGERS), (req, res) => {
    const s = req.school, b = req.body, from = U.day(b.from_day) || P.today(s);
    if (from < P.today(s)) throw bad('التعديل يبدأ من النهارده أو يوم جاي، عشان الأيام اللي فاتت ما تتغيرش');
    tx(() => {
      const old = b.id && own(req, 'slots', b.id);
      if (old) closeSlot(old, from);
      if (!b.remove) {
        const x = { weekday: num(b.weekday ?? old?.weekday, { min: 0, max: 6, int: true, name: 'اليوم' }), period: num(b.period ?? old?.period, { min: 1, max: 12, int: true, name: 'الحصة' }), class_id: own(req, 'classes', b.class_id ?? old?.class_id).id, subject_id: own(req, 'subjects', b.subject_id ?? old?.subject_id).id, teacher_id: own(req, 'users', b.teacher_id ?? old?.teacher_id).id, from_day: from };
        addSlot(req, x);
      }
      P.sync(s, P.today(s)); audit(req, 'timetable', `${b.remove ? 'حذف' : old ? 'تعديل' : 'إضافة'} حصة ${DAYS[old?.weekday ?? Number(b.weekday)]} ${old?.period ?? b.period} من ${from}`);
    });
    res.json({ ok: true });
  });

  // ---------- الاستيراد: لصق من Excel، معاينة الأول وبعدها حفظ الكل أو ولا حاجة ----------
  const cells = (t) => String(t || '').split(/\r?\n/).map((l) => l.split(/\t|,|؛|;/).map((c) => c.trim().replace(/^"|"$/g, ''))).filter((r) => r.some(Boolean));
  app.post('/api/import', auth(...MANAGERS), (req, res) => {
    const s = req.school, kind = req.body.kind, save = !!req.body.save, rows = cells(req.body.text).slice(0, 3000), errors = [], from = U.day(req.body.from_day) || P.today(s);
    if (!rows.length) throw bad('الصق البيانات من Excel الأول');
    if (from < P.today(s)) throw bad('الجدول يبدأ من النهارده أو يوم جاي');
    let ok = 0; const made = { subjects: 0, classes: 0 };
    const subj = new Map(), cls = new Map(), ppl = new Map();
    const load = () => { subj.clear(); cls.clear(); ppl.clear(); for (const b of q('SELECT id, name FROM subjects WHERE school_id = ?').all(s.id)) subj.set(norm(b.name), b.id); for (const c of q('SELECT id, name FROM classes WHERE school_id = ?').all(s.id)) cls.set(norm(c.name), c.id); for (const p of q('SELECT id, name FROM users WHERE school_id = ? AND active = 1').all(s.id)) ppl.set(norm(p.name), ppl.has(norm(p.name)) ? 'dup' : p.id); };
    const getSub = (n) => { const k = norm(n); if (!subj.has(k)) { subj.set(k, id(q('INSERT INTO subjects (school_id, name) VALUES (?,?)').run(s.id, text(n, 60)))); made.subjects++; } return subj.get(k); };
    const getCls = (n) => { const k = norm(n); if (!cls.has(k)) { cls.set(k, id(q('INSERT INTO classes (school_id, name) VALUES (?,?)').run(s.id, text(n, 40)))); made.classes++; } return cls.get(k); };
    const KEEP = {};
    try {
      tx(() => {
        load();
        if (kind === 'timetable' && req.body.replace) for (const x of q('SELECT * FROM slots WHERE school_id = ? AND (to_day IS NULL OR to_day >= ?)').all(s.id, from)) closeSlot(x, from);
        rows.forEach((r, i) => {
          const line = i + 1;
          if (i === 0 && /اسم|يوم|name|day/i.test(r[0])) return;
          try {
            if (kind === 'staff') { // الاسم، الموبايل، النوع، المواد، النصاب
              const o = person({ name: r[0], phone: r[1], role: /مشرف|اول|أول/.test(r[5] || '') ? 'supervisor' : 'teacher', gender: /انث|أنث|بنت|سيد|معلمه|معلمة|^f/i.test(r[2] || '') ? 'f' : 'm', nisab: digits(r[4]) || undefined }, s);
              const n = id(q('INSERT INTO users (school_id, name, phone, role, gender, nisab, leave_days) VALUES (?,?,?,?,?,?,?)').run(s.id, o.name, o.phone, o.role, o.gender, o.nisab, o.leave_days));
              setTeaches(req, n, String(r[3] || '').split(/[+/،-]/).map((x) => x.trim()).filter(Boolean).map(getSub));
            } else if (kind === 'timetable') { // اليوم، الحصة، الفصل، المادة، المدرس
              const wd = dayNo(r[0]); if (wd < 0) throw bad(`اليوم "${r[0]}" مش مفهوم`);
              const period = num(r[1], { min: 1, max: 12, int: true, name: 'رقم الحصة' }), t = ppl.get(norm(r[4]));
              if (!t) throw bad(`المدرس "${r[4] || ''}" مش متسجل`);
              if (t === 'dup') throw bad(`فيه اتنين باسم "${r[4]}"، اكتب الاسم كامل`);
              const x = { weekday: wd, period, class_id: getCls(need(r[2], 'اسم الفصل ناقص')), subject_id: getSub(need(r[3], 'اسم المادة ناقص')), teacher_id: t, from_day: from };
              addSlot(req, x); q('INSERT OR IGNORE INTO teaches (user_id, subject_id) VALUES (?,?)').run(t, x.subject_id);
            } else throw bad('نوع الاستيراد مش معروف');
            ok++;
          } catch (e) {
            if (e instanceof HttpError) errors.push({ line, error: e.message }); else if (/UNIQUE/.test(e.message)) errors.push({ line, error: 'رقم الموبايل ده متسجل قبل كده' }); else throw e;
          }
        });
        if (!save || errors.length) throw KEEP; // معاينة أو فيه أخطاء: ولا حاجة تتحفظ
        P.sync(s, P.today(s)); audit(req, 'import', `${kind === 'staff' ? 'مدرسين' : 'جدول'}: ${ok} سطر`);
      });
    } catch (e) { if (e !== KEEP) throw e; }
    res.json({ ok, errors: errors.slice(0, 50), bad: errors.length, ...made, saved: save && !errors.length });
  });

  // ---------- المواعيد والتقويم والإعدادات ----------
  const periodsOf = (list) => {
    if (!Array.isArray(list) || !list.length || list.length > 12) throw bad('عدد الحصص من 1 لـ 12');
    let last = 0;
    return list.map((p, i) => { const [a, b] = [String(p[0]), String(p[1])]; if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(a) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(b) || plan.toMin(b) <= plan.toMin(a) || plan.toMin(a) < last) throw bad(`مواعيد الحصة ${i + 1} داخلة في بعض`); last = plan.toMin(b); return [a, b]; });
  };
  // المبالغ متسجلة بعملة البلد، فالبلد يتثبت أول ما يبقى فيه مستحقات
  const priced = (s) => !!q('SELECT 1 FROM covers WHERE school_id = ?1 AND rate IS NOT NULL UNION ALL SELECT 1 FROM months WHERE school_id = ?1 UNION ALL SELECT 1 FROM adjustments WHERE school_id = ?1 LIMIT 1').get(s.id);
  // بداية سريعة: فصول ومواد المرحلة بأسماء بلد المدرسة، واللي موجود قبل كده ما بيتكررش
  app.post('/api/quickstart', auth(...MANAGERS), (req, res) => {
    const s = req.school, c = U.countryOf(s.country), b = req.body, pick = (Array.isArray(b.stages) ? b.stages : []).filter((k) => Object.hasOwn(c.stages, k)), n = num(b.per_grade, { min: 1, max: 12, int: true, name: 'عدد الفصول' });
    if (!pick.length) throw bad('اختار مرحلة واحدة على الأقل');
    const cls = new Set(q('SELECT name FROM classes WHERE school_id = ?').all(s.id).map((x) => norm(x.name))), sub = new Set(q('SELECT name FROM subjects WHERE school_id = ?').all(s.id).map((x) => norm(x.name))), made = { classes: 0, subjects: 0 };
    tx(() => {
      for (const k of pick) {
        const st = c.stages[k];
        for (let g = 1; g <= st.grades; g++) for (const l of [...'أبجدهوزحطيكل'].slice(0, n)) { const name = `${g} ${st.name}/${l}`; if (cls.has(norm(name))) continue; cls.add(norm(name)); q('INSERT INTO classes (school_id, name) VALUES (?,?)').run(s.id, name); made.classes++; }
        for (const name of st.subjects) if (!sub.has(norm(name))) { sub.add(norm(name)); q('INSERT INTO subjects (school_id, name) VALUES (?,?)').run(s.id, name); made.subjects++; }
      }
      audit(req, 'setup', `تجهيز ${pick.map((k) => c.stages[k].name).join(' و')}: ${made.classes} فصل، ${made.subjects} مادة`);
    });
    res.json(made);
  });
  app.get('/api/setup', auth(...MANAGERS), (req, res) => {
    const s = req.school, today = P.today(s);
    const c = U.countryOf(s.country);
    res.json({ name: s.name, country: s.country, countries: Object.entries(COUNTRIES).map(([k, x]) => [k, x.name]), locked: priced(s), stages: Object.entries(c.stages).map(([k, x]) => ({ k, ...x })), year: c.year, official: c.calendar.filter((x) => x[2] >= today).map(([title, from, to, when]) => ({ title, from: from < today ? today : from, to, when })), settings: P.settings(s), gate: `/gate/${s.gate_token}`, bells: q('SELECT * FROM bells WHERE school_id = ? ORDER BY is_default DESC, id').all(s.id).map((b) => ({ ...b, periods: JSON.parse(b.periods) })), calendar: q('SELECT c.*, b.name bell FROM calendar c LEFT JOIN bells b ON b.id = c.bell_id WHERE c.school_id = ? AND c.day >= ? ORDER BY c.day LIMIT 200').all(s.id, addDays(today, -7)), today });
  });
  app.post('/api/setup', auth(...MANAGERS), (req, res) => {
    const s = req.school, b = req.body, c = P.settings(s), t = (v, k) => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw bad(`${k} مش صحيح`); return v; };
    const n = (k, max, name) => num(b[k] ?? c[k], { min: 0, max, int: true, name });
    const o = { grace: n('grace', 120, 'دقايق السماح'), rate: b.rate === undefined ? c.rate : money(b.rate, { name: 'سعر الحصة' }), pay_rule: b.pay_rule === 'above' ? 'above' : b.pay_rule === 'all' ? 'all' : c.pay_rule, max_day: n('max_day', 8, 'أقصى عدد في اليوم'), max_week: n('max_week', 30, 'أقصى عدد في الأسبوع'), offer_min: Math.max(1, n('offer_min', 120, 'وقت الرد')), withdraw_min: n('withdraw_min', 600, 'وقت الاعتذار'),
      quiet_from: t(b.quiet_from ?? c.quiet_from, 'وقت الهدوء'), quiet_to: t(b.quiet_to ?? c.quiet_to, 'وقت الهدوء'), weekend: Array.isArray(b.weekend) ? [...new Set(b.weekend.map(Number))].filter((d) => d >= 0 && d <= 6) : c.weekend, gps: b.gps === undefined ? c.gps : b.gps ? 1 : 0, radius: Math.max(50, n('radius', 5000, 'المسافة')), auto: b.auto === undefined ? c.auto : b.auto ? 1 : 0, lat: c.lat, lng: c.lng };
    if (b.lat !== undefined) Object.assign(o, U.coords(b));
    if (o.weekend.length > 6) throw bad('لازم يكون فيه يوم دراسة واحد على الأقل');
    const country = b.country === undefined ? s.country : b.country; if (!Object.hasOwn(COUNTRIES, String(country))) throw bad('البلد مش معروف');
    if (country !== s.country) { if (req.user.role !== 'principal') throw new HttpError(403, 'المدير بس اللي يغير البلد'); if (priced(s)) throw bad('البلد ما يتغيرش بعد ما اتسجلت مستحقات، لأن المبالغ متسجلة بعملته'); }
    if (o.gps && o.lat == null) throw bad('حدد مكان المدرسة الأول');
    q('UPDATE schools SET settings = ?, name = ?, country = ? WHERE id = ?').run(JSON.stringify(o), b.name === undefined ? s.name : need(b.name, 'اكتب اسم المدرسة', 100), country, s.id);
    if (country !== s.country) audit(req, 'setup', `البلد: ${U.countryOf(s.country).name} ← ${U.countryOf(country).name}`);
    const diff = Object.keys(o).filter((k) => JSON.stringify(o[k]) !== JSON.stringify(c[k])).map((k) => `${k}: ${k === 'rate' ? c[k] / 100 : c[k]} ← ${k === 'rate' ? o[k] / 100 : o[k]}`);
    if (diff.length) audit(req, 'setup', diff.join(' · ')); res.json({ ok: true });
  });
  app.post('/api/gate-reset', auth('principal'), (req, res) => { q('UPDATE schools SET gate_token = ?, gate_secret = ? WHERE id = ?').run(crypto.randomBytes(16).toString('hex'), crypto.randomBytes(32).toString('hex'), req.school.id); audit(req, 'setup', 'رابط جديد لشاشة الباب'); res.json({ ok: true }); });
  app.post('/api/bells', auth(...MANAGERS), (req, res) => {
    const s = req.school, b = req.body, name = need(b.name, 'اكتب اسم النظام', 60), p = JSON.stringify(periodsOf(b.periods));
    tx(() => {
      let bid = b.id && own(req, 'bells', b.id).id;
      if (bid) q('UPDATE bells SET name = ?, periods = ? WHERE id = ?').run(name, p, bid); else bid = id(q('INSERT INTO bells (school_id, name, periods) VALUES (?,?,?)').run(s.id, name, p));
      if (b.is_default) { q('UPDATE bells SET is_default = 0 WHERE school_id = ?').run(s.id); q('UPDATE bells SET is_default = 1 WHERE id = ?').run(bid); }
      P.sync(s, P.today(s)); audit(req, 'setup', `مواعيد ${name}`);
    });
    res.json({ ok: true });
  });
  app.post('/api/calendar', auth(...MANAGERS), (req, res) => { // إجازة، أو أيام بمواعيد مختلفة زي رمضان والامتحانات
    if (Array.isArray(req.body.rows)) { tx(() => req.body.rows.slice(0, 40).forEach((r) => mark(req, { title: r.title, from_day: r.from_day, to_day: r.to_day }))); return res.json({ ok: true }); }
    mark(req, req.body); res.json({ ok: true });
  });
  function mark(req, b) {
    const s = req.school, from = U.day(b.from_day), to = U.day(b.to_day) || from, bell = b.bell_id ? own(req, 'bells', b.bell_id).id : null;
    if (!from) throw bad('اختار التاريخ'); if (to < from || to > addDays(from, 120)) throw bad('تاريخ النهاية مش صحيح');
    if (from < P.today(s)) throw bad('التقويم يتعدل من النهارده أو بعده');
    tx(() => {
      for (let d = from; d <= to; d = addDays(d, 1)) {
        if (b.remove) q('DELETE FROM calendar WHERE school_id = ? AND day = ?').run(s.id, d);
        else if (!(bell && P.settings(s).weekend.includes(plan.weekday(d)) && from !== to)) q('INSERT INTO calendar (school_id, day, title, bell_id) VALUES (?,?,?,?) ON CONFLICT (school_id, day) DO UPDATE SET title = excluded.title, bell_id = excluded.bell_id').run(s.id, d, need(b.title, 'اكتب السبب، مثلاً إجازة عيد', 80), bell);
        if (d <= addDays(P.today(s), 60)) P.sync(s, d);
      }
      audit(req, 'setup', `${b.remove ? 'حذف' : 'تقويم'} ${b.title || ''} ${from} ← ${to}`);
    });
  }
  app.get('/api/audit', auth(...MANAGERS), (req, res) => res.json({ list: q('SELECT a.*, u.name FROM audit a LEFT JOIN users u ON u.id = a.user_id WHERE a.school_id = ? ORDER BY a.id DESC LIMIT 300').all(req.school.id) }));
  app.get('/api/export', auth('principal'), (req, res) => { // نسخة كاملة من بيانات المدرسة، من غير كلمات السر
    const out = {}, sid = req.school.id;
    for (const t of ['subjects', 'classes', 'bells', 'calendar', 'slots', 'attendance', 'leaves', 'covers', 'months', 'adjustments', 'messages', 'visits', 'preps', 'audit', 'form_types', 'requests', 'loads', 'swaps', 'duty_points', 'duties', 'exams', 'handovers', 'tasks', 'meetings', 'rooms', 'bookings', 'assets', 'docs', 'polls', 'events', 'box', 'units', 'papers', 'kudos', 'prefs']) out[t] = q(`SELECT * FROM ${t} WHERE school_id = ?`).all(sid);
    out.users = q('SELECT id, name, phone, role, gender, nisab, rate, arrive, can_extra, leave_days, active, left_on FROM users WHERE school_id = ?').all(sid);
    audit(req, 'export', 'تنزيل نسخة من البيانات'); res.set('Content-Disposition', `attachment; filename="school-${P.today(req.school)}.json"`).json(out);
  });
};
