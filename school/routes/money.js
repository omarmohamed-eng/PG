// كشف المستحقات، قفل الشهر، الاعتراضات والتسويات، والتقارير
module.exports = ({ app, q, tx, id, P, U, N, auth, own, audit, isManager, leadsTeacher, MANAGERS, can }) => {
  const { bad, HttpError, text, need, digits } = U;
  const MONEY = [...MANAGERS, 'accountant'];
  const monthArg = (req) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month) ? req.query.month : P.monthOf(P.today(req.school)));
  app.get('/api/payroll', auth(...MONEY), can('pay'), (req, res) => {
    const m = monthArg(req), r = P.payroll(req.school, m), att = new Map(q("SELECT user_id id, SUM(status = 'absent') absent, SUM(late_min) late, SUM(late_min > 0) lates FROM attendance WHERE school_id = ? AND day BETWEEN ? AND ? GROUP BY user_id").all(req.school.id, `${m}-01`, `${m}-31`).map((a) => [a.id, a]));
    for (const p of r.people) Object.assign(p, { absent: att.get(p.id)?.absent || 0, late: att.get(p.id)?.late || 0 });
    r.pending = q("SELECT COUNT(*) n FROM covers WHERE school_id = ? AND day BETWEEN ? AND ? AND (status = 'requested' OR (status = 'accepted' AND day < ?))").get(req.school.id, `${m}-01`, `${m}-31`, P.today(req.school)).n;
    r.rate = P.settings(req.school).rate; r.rule = P.settings(req.school).pay_rule; r.canClose = !r.closed && m < P.monthOf(P.today(req.school));
    res.json(r);
  });
  app.get('/api/payroll/me', auth(), (req, res) => res.json(P.payroll(req.school, monthArg(req), req.user.id)));
  app.post('/api/payroll/close', auth(...MANAGERS), can('pay'), (req, res) => {
    const m = String(req.body.month || ''); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw bad('اختار الشهر');
    const r = tx(() => { const x = P.closeMonth(req.school, m, req.user.id); audit(req, 'payroll', `قفل شهر ${m} · ${x.total / 100}`); for (const p of x.people) N.notify(req.school, p.id, `كشف شهر ${m} جاهز`, '', '#/me'); return x; });
    res.json({ total: r.total });
  });
  app.post('/api/payroll/adjust', auth(...MONEY), can('pay'), (req, res) => {
    const s = req.school, u = own(req, 'users', req.body.user_id), n = Number(digits(req.body.amount)), month = P.monthOf(P.today(s)), note = need(req.body.note, 'اكتب سبب التسوية', 200);
    if (!Number.isFinite(n) || !n || Math.abs(n) > 1e6) throw bad('المبلغ مش صحيح');
    tx(() => { q('INSERT INTO adjustments (school_id, user_id, month, amount, note, by_id, created_at) VALUES (?,?,?,?,?,?,?)').run(s.id, u.id, month, Math.round(n * 100), note, req.user.id, P.iso()); N.notify(s, u.id, 'تسوية في مستحقاتك', note, '#/me'); audit(req, 'payroll', `تسوية ${u.name}: ${n} · ${note}`); });
    res.json({ ok: true });
  });
  app.post('/api/covers/:id/dispute', auth(), (req, res) => {
    const s = req.school, c = P.cover(s, req.params.id), msg = need(req.body.text, 'اكتب الاعتراض', 300);
    if (c.teacher_id !== req.user.id || !['done', 'missed'].includes(c.status)) throw new HttpError(404, 'الحصة دي مش في كشفك');
    if (c.dispute && !c.dispute_answer) throw bad('اعتراضك وصل ومستني الرد');
    tx(() => { q('UPDATE covers SET dispute = ?, dispute_answer = NULL WHERE id = ?').run(msg, c.id); P.tellManagers(s, null, `اعتراض من ${req.user.name}`, `${P.label(s, c.id)}: ${msg}`, '#/money'); });
    res.json({ ok: true });
  });
  app.get('/api/disputes', auth(...MANAGERS), (req, res) => res.json({ list: q('SELECT id FROM covers WHERE school_id = ? AND dispute IS NOT NULL AND dispute_answer IS NULL').all(req.school.id).map((r) => { const c = P.cover(req.school, r.id); return { id: c.id, teacher: c.teacher, day: c.day, label: P.label(req.school, c.id), status: c.status, dispute: c.dispute, locked: c.locked }; }) }));
  app.post('/api/covers/:id/dispute-answer', auth(...MANAGERS), (req, res) => {
    const s = req.school, c = P.cover(s, req.params.id), ans = need(req.body.answer, 'اكتب الرد', 300);
    if (!c.dispute) throw bad('مفيش اعتراض');
    tx(() => { q('UPDATE covers SET dispute_answer = ? WHERE id = ?').run(ans, c.id); N.notify(s, c.teacher_id, 'رد على اعتراضك', ans, '#/me'); audit(req, 'payroll', `رد على اعتراض ${c.teacher}: ${ans}`); });
    res.json({ ok: true });
  });

  // ---------- تقارير الشهر ----------
  app.get('/api/reports', auth(...MANAGERS, 'supervisor'), (req, res) => {
    const s = req.school, m = monthArg(req), a = `${m}-01`, z = `${m}-31`, wd = [0, 0, 0, 0, 0, 0, 0], u = req.user;
    const staff = q("SELECT id, name FROM users WHERE school_id = ? AND role IN ('teacher','supervisor')").all(s.id).filter((x) => leadsTeacher(u, x.id)), ids = new Set(staff.map((x) => x.id)), by = new Map(staff.map((x) => [x.id, { ...x, days: 0, absent: 0, lates: 0, late: 0, leave: 0 }]));
    for (const r of q('SELECT * FROM attendance WHERE school_id = ? AND day BETWEEN ? AND ?').all(s.id, a, z)) if (ids.has(r.user_id)) { const p = by.get(r.user_id); if (r.status === 'absent') { p.absent++; wd[new Date(r.day).getUTCDay()]++; } else { p.days++; if (r.late_min) { p.lates++; p.late += r.late_min; } } }
    for (const l of q("SELECT * FROM leaves WHERE school_id = ? AND status = 'approved' AND p_from IS NULL AND from_day <= ? AND to_day >= ?").all(s.id, z, a)) if (ids.has(l.user_id)) for (let d = l.from_day > a ? l.from_day : a; d <= l.to_day && d <= z; d = U.addDays(d, 1)) if (!P.schedule(s, d).off) by.get(l.user_id).leave++;
    const cov = q("SELECT v.status, v.kind, v.day, b.name subject, b.supervisor_id FROM covers v LEFT JOIN subjects b ON b.id = v.subject_id WHERE v.school_id = ? AND v.slot_id IS NOT NULL AND v.status != 'cancelled' AND v.day BETWEEN ? AND ?").all(s.id, a, z).filter((c) => isManager(u) || c.supervisor_id === u.id), today = P.today(s), sub = {};
    const past = cov.filter((c) => c.day <= today); for (const c of past) { const x = sub[c.subject] ||= { need: 0, ok: 0 }; x.need++; if (['accepted', 'done'].includes(c.status)) x.ok++; }
    const list = [...by.values()], days = list.reduce((n, x) => n + x.days, 0), miss = list.reduce((n, x) => n + x.absent, 0);
    res.json({ month: m, people: list.sort((x, y) => y.absent - x.absent || y.late - x.late), weekdays: wd, subjects: Object.entries(sub).map(([name, x]) => ({ name, ...x })).sort((x, y) => y.need - x.need), rate: days + miss ? days / (days + miss) : null, needed: past.length, covered: past.filter((c) => ['accepted', 'done'].includes(c.status)).length });
  });
};
