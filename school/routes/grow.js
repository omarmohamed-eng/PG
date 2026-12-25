// متابعة المدرسين: خطة المنهج، التقييم، الأوراق والتدريب، الشكر، التقرير اليومي، التنبيهات، والصفحة الرئيسية
module.exports = (ctx) => {
  const { app, q, tx, id, clock, P, U, N, auth, own, audit, throttle, isManager, leads, leadsTeacher, MANAGERS, prefs, allowed, can, mod, plan } = ctx;
  const { bad, HttpError, text, need, num, addDays } = U, min = plan.toMin;
  const gradeOf = (name) => String(name).split(/[\/\-]/)[0].trim();

  // ---------- خطة المنهج ----------
  // الفصول اللي بتدرس المادة فعلاً ومين بيدرسها، من الجدول
  const teaching = (s) => q('SELECT DISTINCT x.subject_id, x.class_id, c.name class, x.teacher_id, u.name teacher FROM slots x JOIN classes c ON c.id = x.class_id JOIN users u ON u.id = x.teacher_id WHERE x.school_id = ? AND (x.to_day IS NULL OR x.to_day >= ?) ORDER BY c.name').all(s.id, P.today(s));
  function progress(s, only = () => true) {
    const today = P.today(s), units = q('SELECT * FROM units WHERE school_id = ? ORDER BY due, id').all(s.id), done = new Map(q('SELECT d.* FROM unit_done d JOIN units u ON u.id = d.unit_id WHERE u.school_id = ?').all(s.id).map((d) => [`${d.unit_id}|${d.class_id}`, d.day])), seen = new Set(), out = [];
    for (const t of teaching(s)) {
      const k = `${t.subject_id}|${t.class_id}`; if (seen.has(k) || !only(t)) continue; seen.add(k);
      const list = units.filter((u) => u.subject_id === t.subject_id && u.grade === gradeOf(t.class)); if (!list.length) continue;
      const due = list.filter((u) => u.due <= today), got = list.filter((u) => done.has(`${u.id}|${t.class_id}`)), late = due.filter((u) => !done.has(`${u.id}|${t.class_id}`));
      out.push({ ...t, total: list.length, done: got.length, due: due.length, late: late.length, days: late.length ? Math.round((Date.parse(today) - Date.parse(late[0].due)) / 864e5) : 0, next: list.find((u) => !done.has(`${u.id}|${t.class_id}`))?.title });
    }
    return out;
  }
  app.get('/api/plan', auth(), mod('plan'), (req, res) => {
    const s = req.school, u = req.user, boss = allowed(s, u, 'plan'), rows = progress(s, (t) => t.teacher_id === u.id || (boss && leads(u, t.subject_id)));
    const subs = q('SELECT id, name FROM subjects WHERE school_id = ? ORDER BY id').all(s.id).filter((b) => (boss && leads(u, b.id)) || rows.some((r) => r.subject_id === b.id));
    res.json({ rows, manage: boss, subjects: subs, units: q('SELECT * FROM units WHERE school_id = ? ORDER BY due, id').all(s.id).filter((x) => subs.some((b) => b.id === x.subject_id)), grades: [...new Set(q('SELECT name FROM classes WHERE school_id = ? ORDER BY name').all(s.id).map((c) => gradeOf(c.name)))] });
  });
  app.get('/api/plan/:sub/:cls', auth(), mod('plan'), (req, res) => {
    const s = req.school, b = own(req, 'subjects', req.params.sub), c = own(req, 'classes', req.params.cls), who = teaching(s).filter((t) => t.subject_id === b.id && t.class_id === c.id), mine = who.some((t) => t.teacher_id === req.user.id);
    if (!mine && !leads(req.user, b.id)) throw new HttpError(403, 'مش من صلاحياتك');
    res.json({ subject: b.name, class: c.name, teacher: who[0]?.teacher, edit: mine || leads(req.user, b.id), today: P.today(s), list: q('SELECT u.id, u.title, u.due, d.day FROM units u LEFT JOIN unit_done d ON d.unit_id = u.id AND d.class_id = ? WHERE u.school_id = ? AND u.subject_id = ? AND u.grade = ? ORDER BY u.due, u.id').all(c.id, s.id, b.id, gradeOf(c.name)) });
  });
  app.post('/api/plan/tick', auth(), mod('plan'), (req, res) => {
    const s = req.school, u = req.user, x = own(req, 'units', req.body.unit_id), c = own(req, 'classes', req.body.class_id);
    if (gradeOf(c.name) !== x.grade) throw bad('الدرس ده مش لصف الفصل ده'); if (!leads(u, x.subject_id) && !teaching(s).some((t) => t.teacher_id === u.id && t.class_id === c.id && t.subject_id === x.subject_id)) throw new HttpError(403, 'الفصل ده مش معاك');
    if (req.body.done) q('INSERT OR IGNORE INTO unit_done (unit_id, class_id, user_id, day) VALUES (?,?,?,?)').run(x.id, c.id, u.id, P.today(s)); else q('DELETE FROM unit_done WHERE unit_id = ? AND class_id = ?').run(x.id, c.id); res.json({ ok: true });
  });
  // الخطة تتلصق مرة واحدة: كل سطر درس وتاريخ، أو تتوزع لوحدها على المدة
  app.post('/api/plan', auth(), can('plan'), mod('plan'), (req, res) => {
    const s = req.school, b = req.body;
    if (b.remove) { const x = own(req, 'units', b.remove); if (!leads(req.user, x.subject_id)) throw new HttpError(403, 'دي مش مادتك'); q('DELETE FROM units WHERE id = ?').run(x.id); return res.json({ ok: true }); }
    const sub = own(req, 'subjects', b.subject_id); if (!leads(req.user, sub.id)) throw new HttpError(403, 'دي مش مادتك');
    const grade = need(b.grade, 'اختار الصف', 40), lines = String(b.text || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 200), from = U.day(b.from) || P.today(s), to = U.day(b.to); if (!lines.length) throw bad('اكتب درس واحد على الأقل');
    const rows = lines.map((l) => { const m = /^(.*?)[\s\t,،|]+(\d{4}-\d{2}-\d{2})$/.exec(U.digits ? l.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)) : l); return { title: text(m ? m[1] : l, 120), due: m ? U.day(m[2]) : null }; });
    const open = rows.filter((r) => !r.due); if (open.length) { if (!to || to < from) throw bad('اكتب تاريخ جنب كل درس، أو اختار بداية ونهاية وإحنا نوزعهم'); const days = []; for (let d = from; d <= to; d = addDays(d, 1)) if (!P.schedule(s, d).off) days.push(d); if (!days.length) throw bad('المدة دي كلها إجازة'); open.forEach((r, i) => { r.due = days[Math.min(days.length - 1, Math.ceil(((i + 1) * days.length) / open.length) - 1)]; }); }
    tx(() => { for (const r of rows) q('INSERT INTO units (school_id, subject_id, grade, title, due) VALUES (?,?,?,?,?)').run(s.id, sub.id, grade, r.title, r.due); audit(req, 'plan', `خطة ${sub.name} ${grade}، ${rows.length} درس`); }); res.json({ n: rows.length });
  });

  // ---------- تقييم المدرس ----------
  // كل بند له مصدر واضح، والبند اللي ملوش بيانات ما يدخلش في الحساب. الإجازات والمرضي ما بتنقصش حاجة
  function scores(s, month, only = () => true) {
    const a = `${month}-01`, today = P.today(s), z = `${month}-31` < today ? `${month}-31` : today, p = prefs(s), W = p.weights, off = p.off, prog = off.includes('plan') ? [] : progress(s);
    const weeks = []; for (let w = plan.weekStart(a); w <= z; w = addDays(w, 7)) { const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(w, i)).filter((d) => d >= a && d <= z && !P.schedule(s, d).off); if (days.length >= 3) weeks.push(w); }
    const pct = (n, d) => (d > 0 ? Math.round((n / d) * 100) : null);
    return q("SELECT u.id, u.name FROM users u WHERE u.school_id = ? AND u.active = 1 AND u.role = 'teacher' ORDER BY u.name").all(s.id).filter((u) => only(u.id)).map((u) => {
      const at = q("SELECT SUM(status = 'present') here, SUM(status = 'absent') gone, SUM(status = 'present' AND late_min = 0) good FROM attendance WHERE user_id = ? AND day BETWEEN ? AND ?").get(u.id, a, z), ex = q("SELECT SUM(status = 'done') ok, SUM(status = 'missed') no FROM covers WHERE teacher_id = ? AND day BETWEEN ? AND ?").get(u.id, a, z), sorry = q("SELECT COUNT(*) n FROM offers o JOIN covers c ON c.id = o.cover_id WHERE o.user_id = ? AND o.state = 'withdrawn' AND c.day BETWEEN ? AND ?").get(u.id, a, z).n;
      const vis = q("SELECT scores FROM visits WHERE teacher_id = ? AND status = 'done' AND scores IS NOT NULL AND day BETWEEN ? AND ?").all(u.id, addDays(a, -90), z).map((v) => { const x = Object.values(JSON.parse(v.scores)); return x.reduce((m, n) => m + n, 0) / x.length; }), prep = off.includes('follow') ? 0 : q('SELECT COUNT(DISTINCT week) n FROM preps WHERE teacher_id = ? AND week BETWEEN ? AND ?').get(u.id, weeks[0] || a, weeks.at(-1) || z).n, tk = q('SELECT COUNT(*) n, SUM(p.done_at IS NOT NULL AND substr(p.done_at,1,10) <= t.due) ok FROM task_people p JOIN tasks t ON t.id = p.task_id WHERE p.user_id = ? AND t.due BETWEEN ? AND ?').get(u.id, a, z), pr = prog.filter((x) => x.teacher_id === u.id);
      const due = pr.reduce((n, x) => n + x.due, 0), late = pr.reduce((n, x) => n + x.late, 0), exN = (ex.ok || 0) + (ex.no || 0) + sorry;
      const parts = {
        attendance: { v: pct(at.here || 0, (at.here || 0) + (at.gone || 0)), t: `${at.here || 0} حضور و${at.gone || 0} غياب` }, ontime: { v: pct(at.good || 0, at.here || 0), t: `${(at.here || 0) - (at.good || 0)} تأخير` },
        visits: { v: vis.length ? Math.round((vis.reduce((m, n) => m + n, 0) / vis.length) * 20) : null, t: `${vis.length} زيارة` }, preps: { v: off.includes('follow') ? null : pct(Math.min(prep, weeks.length), weeks.length), t: `${prep} من ${weeks.length} أسابيع` },
        plan: { v: pct(due - late, due), t: `${due - late} من ${due} درس` }, tasks: { v: off.includes('tasks') ? null : pct(tk.ok || 0, tk.n), t: `${tk.ok || 0} من ${tk.n} في ميعادها` }, extras: { v: pct(ex.ok || 0, exN), t: `${ex.ok || 0} من ${exN} حصة إضافية` },
      };
      const use = Object.entries(parts).filter(([k, x]) => x.v != null && W[k] > 0), sum = use.reduce((n, [k]) => n + W[k], 0);
      return { ...u, parts, score: sum ? Math.round(use.reduce((n, [k, x]) => n + x.v * W[k], 0) / sum) : null, used: use.length };
    });
  }
  const monthArg = (req) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month) ? req.query.month : P.monthOf(P.today(req.school)));
  app.get('/api/score', auth(), mod('score'), (req, res) => {
    const s = req.school, u = req.user, all = allowed(s, u, 'score'); if (!all && !(prefs(s).show_score && u.role === 'teacher')) throw new HttpError(403, 'مش من صلاحياتك');
    const list = scores(s, monthArg(req), (i) => (all ? leadsTeacher(u, i) : i === u.id)); res.json({ month: monthArg(req), all, weights: prefs(s).weights, list: all ? list.sort((a, b) => (b.score ?? -1) - (a.score ?? -1)) : list });
  });

  // ---------- أوراق المدرسين والتدريب ----------
  app.get('/api/papers', auth(), mod('papers'), (req, res) => {
    const s = req.school, u = req.user, manage = allowed(s, u, 'paper'), rows = q('SELECT p.*, u.name, f.name file FROM papers p JOIN users u ON u.id = p.user_id LEFT JOIN files f ON f.id = p.file_id WHERE p.school_id = ? AND u.active = 1 ORDER BY p.expires IS NULL, p.expires, p.id DESC').all(s.id).filter((p) => manage || p.user_id === u.id);
    const year = P.today(s).slice(0, 4), hours = new Map(); for (const p of rows) if (p.kind === 'training' && p.at.startsWith(year)) hours.set(p.user_id, { id: p.user_id, name: p.name, n: (hours.get(p.user_id)?.n || 0) + (p.hours || 0) });
    res.json({ manage, list: ctx.paperView(s, rows), hours: [...hours.values()].sort((a, b) => b.n - a.n), staff: manage ? q('SELECT id, name FROM users WHERE school_id = ? AND active = 1 ORDER BY name').all(s.id) : [] });
  });
  app.post('/api/papers', auth(), mod('papers'), (req, res) => {
    const s = req.school, u = req.user, b = req.body, manage = allowed(s, u, 'paper'), to = manage && b.user_id ? own(req, 'users', b.user_id) : u, kind = ['contract', 'license', 'id', 'health', 'certificate', 'training', 'other'].includes(b.kind) ? b.kind : 'other', f = b.file_id ? own(req, 'files', b.file_id) : null;
    if (b.remove) { const p = own(req, 'papers', b.remove); if (!manage && p.user_id !== u.id) throw new HttpError(403, 'مش من صلاحياتك'); tx(() => { q('DELETE FROM papers WHERE id = ?').run(p.id); if (p.file_id) q('DELETE FROM files WHERE id = ?').run(p.file_id); audit(req, 'staff', `حذف ورقة ${p.title}`); }); return res.json({ ok: true }); }
    if (f && (f.user_id !== u.id || !f.private)) throw bad('الملف مش موجود'); if (!manage && ['contract', 'license'].includes(kind)) throw bad('العقود والتراخيص الإدارة بتسجلها');
    q('INSERT INTO papers (school_id, user_id, kind, title, expires, hours, file_id, at) VALUES (?,?,?,?,?,?,?,?)').run(s.id, to.id, kind, need(b.title, 'اكتب اسم الورقة', 100), U.day(b.expires), b.hours ? num(b.hours, { min: 0, max: 1000, name: 'عدد الساعات' }) : null, f?.id ?? null, P.iso()); if (to.id !== u.id) audit(req, 'staff', `ورقة لـ ${to.name}`); res.json({ ok: true });
  });

  // ---------- لوحة الشكر ----------
  const KUDOS = ['thanks', 'help', 'idea', 'commit', 'results'];
  app.get('/api/kudos', auth(), mod('kudos'), (req, res) => {
    const s = req.school, u = req.user, m = P.monthOf(P.today(s)), top = q('SELECT k.to_id id, t.name, COUNT(*) n, COUNT(DISTINCT k.from_id) by_n FROM kudos k JOIN users t ON t.id = k.to_id WHERE k.school_id = ? AND substr(k.at,1,7) = ? GROUP BY k.to_id ORDER BY by_n DESC, n DESC LIMIT 5').all(s.id, m), ph = ctx.photos(s);
    res.json({ give: allowed(s, u, 'kudos'), top: top.map((x) => ({ ...x, photo: ph.get(x.id) })), month: m, list: q('SELECT k.*, t.name, f.name sender, f.role FROM kudos k JOIN users t ON t.id = k.to_id JOIN users f ON f.id = k.from_id WHERE k.school_id = ? ORDER BY k.id DESC LIMIT 80').all(s.id).map((k) => ({ ...k, photo: ph.get(k.to_id), mine: k.from_id === u.id })), people: q('SELECT id, name FROM users WHERE school_id = ? AND active = 1 AND id != ? ORDER BY name').all(s.id, u.id) });
  });
  app.post('/api/kudos', auth(), mod('kudos'), (req, res) => {
    const s = req.school, u = req.user, b = req.body; if (b.remove) { const k = own(req, 'kudos', b.remove); if (k.from_id !== u.id && !isManager(u)) throw new HttpError(403, 'مش من صلاحياتك'); q('DELETE FROM kudos WHERE id = ?').run(k.id); return res.json({ ok: true }); }
    if (!allowed(s, u, 'kudos')) throw new HttpError(403, 'مش من صلاحياتك'); const t = own(req, 'users', b.to_id); if (t.id === u.id) throw bad('اختار زميل تاني'); if (!t.active) throw bad('الشخص ده ساب المدرسة'); throttle(`ku:${u.id}`, 20);
    const body = need(b.body, 'اكتب بتشكره على إيه', 300); q('INSERT INTO kudos (school_id, to_id, from_id, kind, body, at) VALUES (?,?,?,?,?,?)').run(s.id, t.id, u.id, KUDOS.includes(b.kind) ? b.kind : 'thanks', body, P.iso()); N.notify(s, t.id, `شكر من ${u.name}`, body, '#/kudos'); res.json({ ok: true });
  });

  // ---------- تقرير اليوم ----------
  app.get('/api/daily', auth(...MANAGERS), mod('daily'), (req, res) => {
    const s = req.school, day = U.day(req.query.day) || P.today(s); if (day > P.today(s)) throw bad('اليوم ده لسه ما جاش');
    const st = P.dayState(s, day), off = prefs(s).off, cov = P.coversOn(s, day), at = (k) => k, late = [], absent = [], leave = [], none = [];
    for (const u of st.staff) { const a = st.att.get(u.id), l = st.onLeave(u.id); if (a?.status === 'present') { if (a.late_min) late.push({ name: u.name, min: a.late_min }); } else if (a?.status === 'absent') absent.push({ name: u.name, note: a.note }); else if (l) leave.push({ name: u.name, kind: l.kind }); else if (st.expected(u) != null) none.push({ name: u.name }); }
    const slot = cov.filter((c) => c.slot_id), duty = off.includes('duty') || st.sch.off ? null : ctx.dutyOf(s, day).map((d) => ({ name: d.name, start: d.start, need: d.need, people: d.people.map((p) => ({ name: p.name, done: p.done, away: p.away })) }));
    const next = (() => { for (let i = 1; i < 15; i++) { const d = addDays(day, i); if (!P.schedule(s, d).off) return d; } return null; })();
    res.json({ day, off: st.sch.off && st.sch.title, total: st.staff.length, present: [...st.att.values()].filter((a) => a.status === 'present').length, late, absent, leave, none, covers: slot.map((c) => ({ period: c.period, class: c.class, subject: c.subject, absent: c.absent, teacher: ['accepted', 'done'].includes(c.status) ? c.teacher : null, status: c.status })), duty,
      visits: q("SELECT t.name teacher, p.name visitor, v.period, v.status FROM visits v JOIN users t ON t.id = v.teacher_id JOIN users p ON p.id = v.visitor_id WHERE v.school_id = ? AND v.day = ? ORDER BY v.period").all(s.id, day), requests: off.includes('requests') ? [] : q("SELECT t.name type, u.name, r.status FROM requests r JOIN form_types t ON t.id = r.type_id JOIN users u ON u.id = r.user_id WHERE r.school_id = ? AND r.status IN ('new','progress') ORDER BY r.id").all(s.id), tomorrow: next && { day: next, away: q("SELECT u.name, l.kind, l.p_from FROM leaves l JOIN users u ON u.id = l.user_id WHERE l.school_id = ? AND l.status = 'approved' AND l.from_day <= ? AND l.to_day >= ?").all(s.id, next, next), events: off.includes('events') ? [] : q('SELECT title FROM events WHERE school_id = ? AND from_day <= ? AND to_day >= ?').all(s.id, next, next).map((e) => e.title) } });
  });

  // ---------- الصفحة الرئيسية: اللي مستني الشخص ده ----------
  app.get('/api/home', auth(), (req, res) => {
    const s = req.school, u = req.user, p = prefs(s), on = (k) => !p.off.includes(k), today = P.today(s), wk = addDays(today, 7), o = { wait: [] }, w = (k, n, extra) => { if (n > 0) o.wait.push({ k, n, ...extra }); };
    if (on('tasks')) { const t = q('SELECT t.due FROM task_people p JOIN tasks t ON t.id = p.task_id WHERE p.user_id = ? AND p.done_at IS NULL').all(u.id); w('tasks', t.length, { late: t.filter((x) => x.due && x.due < today).length }); }
    if (on('meetings')) w('meetings', q('SELECT COUNT(*) n FROM meeting_people p JOIN meetings m ON m.id = p.meeting_id WHERE p.user_id = ? AND p.reply IS NULL AND m.cancelled = 0 AND m.day >= ?').get(u.id, today).n);
    if (on('swaps')) { w('swaps', q("SELECT COUNT(*) n FROM swaps WHERE school_id = ? AND ((status = 'asked' AND user_b = ? AND day_a >= ? AND day_b >= ?))").get(s.id, u.id, today, today).n + (allowed(s, u, 'swap') ? q("SELECT * FROM swaps WHERE school_id = ? AND status = 'agreed'").all(s.id).filter((x) => ![x.user_a, x.user_b].includes(u.id) && (leadsTeacher(u, x.user_a) || leadsTeacher(u, x.user_b))).length : 0)); }
    if (on('requests')) w('requests', q("SELECT r.id, t.handler_id FROM requests r JOIN form_types t ON t.id = r.type_id WHERE r.school_id = ? AND r.status = 'new' AND r.user_id != ?").all(s.id, u.id).filter((r) => (r.handler_id ? r.handler_id === u.id : allowed(s, u, 'request'))).length);
    if (on('docs')) w('docs', ctx.docsDue(s, u).length); if (on('polls')) w('polls', q('SELECT COUNT(*) n FROM polls WHERE school_id = ? AND closed = 0 AND (until IS NULL OR until >= ?) AND by_id != ? AND id NOT IN (SELECT poll_id FROM votes WHERE user_id = ?)').get(s.id, today, u.id, u.id).n);
    if (on('assets')) w('assets', q('SELECT COUNT(*) n FROM assets WHERE holder_id = ? AND ok_at IS NULL').get(u.id).n); if (on('box') && allowed(s, u, 'box')) w('box', q('SELECT COUNT(*) n FROM box WHERE school_id = ? AND answer IS NULL').get(s.id).n);
    if (on('papers')) w('papers', q('SELECT p.user_id FROM papers p JOIN users x ON x.id = p.user_id WHERE p.school_id = ? AND x.active = 1 AND p.expires <= ?').all(s.id, addDays(today, 30)).filter((x) => x.user_id === u.id || allowed(s, u, 'paper')).length);
    if (u.role !== 'accountant') { const h = q("SELECT v.day, v.period FROM covers v LEFT JOIN handovers h ON h.slot_id = v.slot_id AND h.day = v.day WHERE v.absent_id = ? AND v.day >= ? AND v.slot_id IS NOT NULL AND v.status != 'cancelled' AND h.slot_id IS NULL").all(u.id, today).filter((c) => !P.ended(s, c)).length; w('handover', h); }
    if (on('plan')) { const pr = progress(s, (t) => (u.role === 'teacher' ? t.teacher_id === u.id : allowed(s, u, 'plan') && leads(u, t.subject_id))).filter((x) => x.late); w('plan', pr.length); o.behind = pr.sort((a, b) => b.days - a.days).slice(0, 4); }
    if (on('duty') && !P.schedule(s, today).off) { const d = ctx.dutyOf(s, today), now = P.local(s).min; if (u.role !== 'accountant') o.myduty = d.flatMap((x) => x.people.filter((y) => y.user_id === u.id).map((y) => ({ id: y.id, name: x.name, start: x.start, end: x.end, done: y.done, open: now >= min(x.start) - 10 && now <= min(x.end) }))); if (isManager(u) || allowed(s, u, 'duty')) o.duty = d.map((x) => ({ id: x.id, name: x.name, start: x.start, end: x.end, need: x.need, people: x.people })); }
    if (on('events')) o.events = q('SELECT title, kind, from_day, to_day, place FROM events WHERE school_id = ? AND to_day >= ? AND from_day <= ? ORDER BY from_day LIMIT 5').all(s.id, today, addDays(today, 21));
    if (on('meetings')) o.meetings = q('SELECT m.id, m.title, m.day, m.start, m.place FROM meetings m JOIN meeting_people p ON p.meeting_id = m.id WHERE p.user_id = ? AND m.cancelled = 0 AND m.day BETWEEN ? AND ? ORDER BY m.day, m.start LIMIT 4').all(u.id, today, wk);
    if (on('kudos')) o.kudos = q('SELECT k.kind, k.body, t.name, f.name sender FROM kudos k JOIN users t ON t.id = k.to_id JOIN users f ON f.id = k.from_id WHERE k.school_id = ? ORDER BY k.id DESC LIMIT 3').all(s.id);
    o.birthdays = q('SELECT u.id, u.name FROM profiles p JOIN users u ON u.id = p.user_id WHERE u.school_id = ? AND u.active = 1 AND substr(p.birth,6) = ?').all(s.id, today.slice(5));
    res.json(o);
  });

  // ---------- التذكير والتنبيهات اللي المدرسة بتحددها ----------
  const beat = new Map();
  ctx.ticks.push(() => { for (const s of q('SELECT * FROM schools').all()) { const now = Math.floor(clock() / 60e3); if (beat.get(s.id) === now) continue; beat.set(s.id, now); tx(() => remind(s, now)); } });
  function remind(s) {
    const { day, min: m } = P.local(s), sch = P.schedule(s, day), p = prefs(s), on = (k) => !p.off.includes(k), once = (k) => ctx.once(s, k);
    if (sch.off) return;
    if (on('duty')) for (const d of q('SELECT d.id, d.user_id, p.name, p.start FROM duties d JOIN duty_points p ON p.id = d.point_id WHERE d.school_id = ? AND d.day = ? AND d.done_at IS NULL').all(s.id, day)) if (min(d.start) - m <= 10 && m < min(d.start) && once(`duty:${d.id}`)) N.notify(s, d.user_id, `إشرافك في ${d.name} كمان شوية`, `الساعة ${d.start}`, '#/duty', true);
    if (on('meetings')) for (const x of q('SELECT * FROM meetings WHERE school_id = ? AND day = ? AND cancelled = 0').all(s.id, day)) if (min(x.start) - m <= 30 && m < min(x.start) && once(`meet:${x.id}`)) for (const y of q("SELECT user_id id FROM meeting_people WHERE meeting_id = ? AND (reply IS NULL OR reply = 'yes')").all(x.id)) N.notify(s, y.id, `اجتماع الساعة ${x.start}`, `${x.title}${x.place ? ` · ${x.place}` : ''}`, '#/meetings', true);
    if (on('exams')) for (const x of q('SELECT * FROM exams WHERE school_id = ? AND day = ?').all(s.id, day)) if (min(x.start) - m <= 20 && m < min(x.start) && once(`exam:${x.id}`)) for (const y of q('SELECT user_id id FROM invigilators WHERE exam_id = ?').all(x.id)) N.notify(s, y.id, `ملاحظة الساعة ${x.start}`, `${x.title} · ${x.room}`, '#/exams', true);
    // قواعد المتابعة تتفحص مرة كل ساعة في وقت الدراسة
    if (m < sch.periods[0].s || !once(`hour:${day}:${Math.floor(m / 60)}`)) return;
    const month = P.monthOf(day), tell = (r, uid, title, body, link) => { if (r.to !== 'managers') N.notify(s, uid, title, body, link); if (r.to !== 'self') P.tellManagers(s, null, `${ctx.nameOf(uid)}: ${title}`, body, link); }, A = p.alerts;
    for (const [k, col, txt] of [['late', 'late_min > 0', 'تأخير'], ['absent', "status = 'absent'", 'غياب']]) if (A[k].on) for (const r of q(`SELECT a.user_id id, COUNT(*) n FROM attendance a JOIN users u ON u.id = a.user_id WHERE a.school_id = ? AND u.active = 1 AND a.day LIKE ? AND ${col} GROUP BY a.user_id HAVING n >= ?`).all(s.id, `${month}-%`, A[k].n)) if (once(`${k}:${month}:${r.id}:${A[k].n}`)) tell(A[k], r.id, `${txt} ${r.n} مرات الشهر ده`, '', k === 'late' ? '#/attendance' : '#/attendance');
    if (A.prep.on && on('follow') && plan.weekday(day) >= A.prep.n - 1) { const w = plan.weekStart(day); for (const u of q("SELECT id FROM users WHERE school_id = ? AND active = 1 AND role = 'teacher' AND id IN (SELECT teacher_id FROM slots WHERE to_day IS NULL OR to_day >= ?) AND id NOT IN (SELECT teacher_id FROM preps WHERE week = ?)").all(s.id, day, w)) if (once(`prep:${w}:${u.id}`)) { if (A.prep.to !== 'managers') N.notify(s, u.id, 'تحضير الأسبوع لسه ما اتبعتش', '', '#/me'); } }
    if (A.paper.on && on('papers')) for (const x of q('SELECT p.* FROM papers p JOIN users u ON u.id = p.user_id WHERE p.school_id = ? AND u.active = 1 AND p.expires <= ?').all(s.id, addDays(day, A.paper.n))) if (once(`paper:${x.id}:${x.expires}`)) tell(A.paper, x.user_id, x.expires < day ? `${x.title} انتهت` : `${x.title} هتنتهي قريب`, x.expires, '#/papers');
    if (A.task.on && on('tasks')) for (const x of q('SELECT t.id, t.title, t.by_id, p.user_id FROM task_people p JOIN tasks t ON t.id = p.task_id WHERE t.school_id = ? AND p.done_at IS NULL AND t.due <= ?').all(s.id, addDays(day, -A.task.n))) if (once(`task:${x.id}:${x.user_id}`)) { if (A.task.to !== 'managers') N.notify(s, x.user_id, 'مهمة فات ميعادها', x.title, '#/tasks'); if (A.task.to !== 'self' && x.by_id !== x.user_id) N.notify(s, x.by_id, `${ctx.nameOf(x.user_id)} لسه ما خلصش مهمة`, x.title, '#/tasks'); }
    if (A.plan.on && on('plan')) for (const x of progress(s)) if (x.days >= A.plan.n && once(`plan:${x.subject_id}:${x.class_id}:${month}`)) { if (A.plan.to !== 'managers') N.notify(s, x.teacher_id, `خطة ${x.class} متأخرة`, x.next, '#/plan'); const sup = q('SELECT supervisor_id i FROM subjects WHERE id = ?').get(x.subject_id).i; if (A.plan.to !== 'self' && sup) N.notify(s, sup, `خطة ${x.class} متأخرة عند ${x.teacher}`, x.next, '#/plan'); }
    if (p.off.includes('kudos') === false) for (const b of q('SELECT u.id, u.name FROM profiles f JOIN users u ON u.id = f.user_id WHERE u.school_id = ? AND u.active = 1 AND substr(f.birth,6) = ?').all(s.id, day.slice(5))) if (once(`bday:${day}:${b.id}`)) N.notify(s, b.id, 'كل سنة وانت طيب', `زمايلك في ${s.name} بيتمنوا لك سنة حلوة`, '#/');
  }
  ctx.scores = scores;
};
