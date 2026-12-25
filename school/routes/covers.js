// الحصص الإضافية: بدل الغايب، التقوية، ضم الفصول، وقرارات اليوم
const REASONS = { busy: 'مشغول', tired: 'تعبان', leaving: 'ماشي بدري', other: 'سبب تاني' };

module.exports = ({ app, q, tx, id, clock, P, U, N, auth, own, audit, isManager, leads, leadsTeacher, mySubjects, MANAGERS, prefs }) => {
  const { bad, HttpError, text, need, num, addDays } = U;
  const BOSS = [...MANAGERS, 'supervisor'];
  const inScope = (u, c) => (c.subject_id ? leads(u, c.subject_id) : isManager(u) || (c.teacher_id && leadsTeacher(u, c.teacher_id)));
  const mustLead = (req, c) => { if (!inScope(req.user, c)) throw new HttpError(403, 'الحصة دي مش في مادتك'); return c; };
  const slim = (s, u, c) => {
    const o = { id: c.id, day: c.day, period: c.period, class: c.class, subject: c.subject, title: c.title, kind: c.kind, status: c.status, absent: c.absent, absent_id: c.absent_id, teacher: c.teacher, teacher_id: c.teacher_id, phone: c.teacher_phone, expires_at: c.expires_at, unpaid: c.unpaid, done_at: c.done_at, started: P.started(s, c), ended: P.ended(s, c) };
    // اللي الغايب كتبه للبديل: وصلنا لحد فين وإيه المطلوب
    const note = c.slot_id && q('SELECT h.body, h.link, u.name FROM handovers h JOIN users u ON u.id = h.user_id WHERE h.slot_id = ? AND h.day = ?').get(c.slot_id, c.day);
    if (note) o.handover = note;
    // قيمة الحصة يشوفها المدير والحسابات وصاحبها بس
    if (isManager(u) || c.teacher_id === u.id) o.rate = c.unpaid ? 0 : c.rate ?? q('SELECT rate FROM users WHERE id = ?').get(c.teacher_id || 0)?.rate ?? P.settings(s).rate;
    return o;
  };

  app.get('/api/today', auth(...BOSS), (req, res) => {
    const s = req.school, u = req.user, day = P.today(s), st = tx(() => P.sync(s, day)), cfg = P.settings(s);
    const all = P.coversOn(s, day).filter((c) => inScope(u, c));
    const slotCovers = all.filter((c) => c.slot_id);
    const open = slotCovers.filter((c) => ['open', 'offered'].includes(c.status) && !P.ended(s, c)).map((c) => {
      const o = slim(s, u, c);
      if (c.status === 'open') { const best = P.candidates(s, c, st).find((x) => x.here); o.best = best ? { id: best.id, name: best.name, why: best.why } : null; }
      o.tried = q("SELECT u.name, o.state FROM offers o JOIN users u ON u.id = o.user_id WHERE o.cover_id = ? AND o.state IN ('declined','expired','withdrawn','away')").all(c.id);
      return o;
    });
    // اقتراح مختلف لكل حصة في نفس الوقت، عشان "وزّع الكل" ما يحطش مدرس في مكانين
    const taken = new Set();
    for (const o of open) if (o.best) {
      if (taken.has(`${o.best.id}|${o.period}`)) { const b = P.candidates(s, P.cover(s, o.id), st).find((x) => x.here && !taken.has(`${x.id}|${o.period}`)); o.best = b ? { id: b.id, name: b.name, why: b.why } : null; }
      if (o.best) taken.add(`${o.best.id}|${o.period}`);
    }
    const people = st.staff.filter((x) => leadsTeacher(u, x.id)), state = { present: 0, late: 0, absent: 0, leave: 0, missing: 0, waiting: 0 }, absent = [], missing = [];
    for (const x of people) {
      const a = st.att.get(x.id), e = st.expected(x);
      if (a?.status === 'present') state[a.late_min ? 'late' : 'present']++;
      else if (a?.status === 'absent') { state.absent++; absent.push(x.name); }
      else if (st.onLeave(x.id)) { state.leave++; absent.push(x.name); }
      else if (e != null && st.isToday && st.now.min > e + cfg.grace) { state.missing++; missing.push({ id: x.id, name: x.name, phone: x.phone, periods: st.mine(x.id).length }); }
      else if (e != null) state.waiting++;
    }
    const cur = st.sch.periods.find((p) => st.now.min < p.e), month = P.monthOf(day);
    const confirm = q(`SELECT id FROM covers WHERE school_id = ? AND day <= ? AND day >= ? AND status = 'accepted'`).all(s.id, day, addDays(day, -45)).map((r) => P.cover(s, r.id)).filter((c) => P.ended(s, c) && inScope(u, c)).map((c) => slim(s, u, c));
    const requested = q("SELECT id FROM covers WHERE school_id = ? AND status = 'requested' ORDER BY id").all(s.id).map((r) => P.cover(s, r.id)).filter((c) => inScope(u, c)).map((c) => slim(s, u, c));
    const top = [...P.counts(s, `${month}-01`, `${month}-31`)].filter(([i]) => leadsTeacher(u, i)).map(([i, n]) => ({ id: i, n, name: q('SELECT name FROM users WHERE id = ?').get(i).name, subject: q('SELECT b.name FROM teaches t JOIN subjects b ON b.id = t.subject_id WHERE t.user_id = ? LIMIT 1').get(i)?.name })).sort((a, b) => b.n - a.n);
    const pay = isManager(u) ? P.payroll(s, month) : null;
    res.json({
      day, off: st.sch.off && st.sch.title, title: st.sch.title, now: st.now.min, current: cur || null, open, state, absent, missing, total: people.length,
      broken: people.length >= 5 && state.missing > (people.length - state.leave) * 0.4,
      covered: slotCovers.filter((c) => ['accepted', 'done'].includes(c.status)).length, needed: slotCovers.length,
      lost: slotCovers.filter((c) => c.status === 'open' && P.ended(s, c)).length, confirm, requested,
      leaves: isManager(u) ? q("SELECT COUNT(*) n FROM leaves WHERE school_id = ? AND status = 'pending'").get(s.id).n : 0,
      preps: q("SELECT p.subject_id FROM preps p WHERE p.school_id = ? AND p.status = 'sent'").all(s.id).filter((p) => leads(u, p.subject_id)).length,
      top: top.slice(0, 4), extras: top.reduce((n, t) => n + t.n, 0), pay: pay && { count: pay.count, total: pay.total },
      setup: isManager(u) && !q('SELECT 1 FROM slots WHERE school_id = ?').get(s.id),
    });
  });

  // ---------- لوحة الحصص ----------
  app.get('/api/board', auth(), (req, res) => {
    const s = req.school, u = req.user, day = U.day(req.query.day) || P.today(s);
    const st = day >= P.today(s) && day <= addDays(P.today(s), 60) ? tx(() => P.sync(s, day)) : P.dayState(s, day);
    const subject = Number(req.query.subject) || null, covers = P.coversOn(s, day);
    const only = u.role === 'supervisor' ? mySubjects(u) : null;
    const tSub = new Map(); for (const r of q('SELECT t.user_id, b.id, b.name FROM teaches t JOIN subjects b ON b.id = t.subject_id WHERE b.school_id = ?').all(s.id)) tSub.set(r.user_id, [...(tSub.get(r.user_id) || []), r]);
    let staff = BOSS.includes(u.role) ? st.staff : st.staff.filter((x) => x.id === u.id);
    staff = staff.filter((x) => { const b = tSub.get(x.id) || []; return (!subject || b.some((y) => y.id === subject)) && (!only || x.id === u.id || b.some((y) => only.includes(y.id))); });
    const rows = staff.map((x) => {
      const cells = st.sch.periods.map(() => null);
      for (const l of st.mine(x.id)) {
        const c = covers.find((v) => v.slot_id === l.id), away = st.away(x.id, l.period);
        cells[l.period - 1] = { k: away || (c && c.teacher_id && c.teacher_id !== x.id) ? (c && ['accepted', 'done'].includes(c.status) ? 'covered' : c?.status === 'offered' ? 'offered' : 'open') : 'base', class: l.class, subject: l.subject, cover: c?.id, by: c?.teacher };
      }
      for (const c of covers.filter((v) => v.teacher_id === x.id && v.period && v.kind !== 'merge' && v.status !== 'open' && v.status !== 'missed')) cells[c.period - 1] ||= { k: 'extra', class: c.class, subject: c.subject || c.title, cover: c.id, status: c.status, for: c.absent };
      for (const c of covers.filter((v) => v.teacher_id === x.id && v.kind === 'merge')) if (cells[c.period - 1]) cells[c.period - 1].merge = c.class;
      const a = st.att.get(x.id);
      return { id: x.id, name: x.name, subject: (tSub.get(x.id) || []).map((b) => b.name).join('، '), away: a?.status === 'absent' ? 'absent' : st.onLeave(x.id) && a?.status !== 'present' ? 'leave' : null, cells };
    });
    rows.sort((a, b) => Number(!!b.cells.find((c) => c?.k === 'open')) - Number(!!a.cells.find((c) => c?.k === 'open')) || Number(!!b.away) - Number(!!a.away) || Number(!!b.cells.find((c) => c?.k === 'extra')) - Number(!!a.cells.find((c) => c?.k === 'extra')) || a.name.localeCompare(b.name, 'ar'));
    res.json({ day, off: st.sch.off && st.sch.title, bell: st.sch.bell, periods: st.sch.periods, now: st.isToday ? st.now.min : null, rows, subjects: q('SELECT id, name FROM subjects WHERE school_id = ? ORDER BY id').all(s.id) });
  });

  app.get('/api/covers/:id/candidates', auth(...BOSS), (req, res) => {
    const s = req.school, c = mustLead(req, P.cover(s, req.params.id)), st = P.dayState(s, c.day);
    // المدرسين اللي عندهم حصة في نفس الوقت ينفع ياخدوا الفصل مع فصلهم
    const merge = c.period ? st.slots.filter((x) => x.period === c.period && x.teacher_id !== c.absent_id && !st.away(x.teacher_id, x.period) && (!c.section || c.section === x.gender)).map((x) => ({ id: x.teacher_id, name: x.teacher, class: x.class, subject: x.subject, same: x.subject_id === c.subject_id })).sort((a, b) => b.same - a.same) : [];
    res.json({ cover: slim(s, req.user, c), list: c.period ? P.candidates(s, c, st) : [], merge, offers: q('SELECT u.name, o.state, o.reason FROM offers o JOIN users u ON u.id = o.user_id WHERE o.cover_id = ? ORDER BY o.at').all(c.id) });
  });
  app.post('/api/covers/offer-all', auth(...BOSS), (req, res) => {
    const s = req.school, day = U.day(req.body.day) || P.today(s);
    const r = tx(() => { P.sync(s, day); let sent = 0, none = 0; for (const c of P.coversOn(s, day)) if (c.status === 'open' && c.slot_id && inScope(req.user, c) && !P.started(s, c)) P.offerBest(s, c.id) ? sent++ : none++; audit(req, 'cover', `توزيع ${sent} حصص يوم ${day}`); return { sent, none }; });
    res.json(r);
  });
  app.post('/api/covers/:id/offer', auth(...BOSS), (req, res) => {
    const s = req.school, c = mustLead(req, P.cover(s, req.params.id)), direct = !!req.body.direct;
    if (Number(req.body.user_id) === req.user.id) throw new HttpError(403, 'ما ينفعش تدي لنفسك حصة إضافية، الإدارة هي اللي تحددها');
    const u = tx(() => { const x = P.offer(s, c.id, req.body.user_id, { direct, byId: req.user.id }); audit(req, 'cover', `${P.label(s, c.id)} يوم ${c.day} ← ${x.name}${direct ? ' (من غير انتظار رد)' : ''}`); return x; });
    res.json({ name: u.name, phone: u.phone });
  });
  app.post('/api/covers/:id/merge', auth(...BOSS), (req, res) => {
    const s = req.school, c = mustLead(req, P.cover(s, req.params.id)), st = P.dayState(s, c.day), t = own(req, 'users', req.body.user_id);
    if (!['open', 'offered'].includes(c.status) || P.ended(s, c)) throw bad('الحصة دي اتقفلت');
    if (!st.mine(t.id).some((x) => x.period === c.period) || st.away(t.id, c.period)) throw bad('الضم لازم يكون مع مدرس عنده حصة في نفس الوقت');
    if (c.section && c.section !== t.gender) throw bad('الفصل ده قسم تاني (بنين أو بنات)');
    tx(() => {
      if (c.status === 'offered') { q("UPDATE offers SET state = 'moved' WHERE cover_id = ? AND user_id = ?").run(c.id, c.teacher_id); N.notify(s, c.teacher_id, 'العرض اتقفل', P.label(s, c.id), '#/'); }
      q("UPDATE covers SET kind = 'merge', status = 'accepted', teacher_id = ?, unpaid = ?, expires_at = NULL, approved_by = ? WHERE id = ?").run(t.id, req.body.paid ? 0 : 1, req.user.id, c.id);
      N.notify(s, t.id, 'فصل هينضم ليك', P.label(s, c.id), '#/', true); audit(req, 'cover', `ضم ${P.label(s, c.id)} يوم ${c.day} لـ ${t.name}`);
    });
    res.json({ ok: true });
  });
  app.post('/api/covers/:id/cancel', auth(...BOSS), (req, res) => {
    const s = req.school, c = mustLead(req, P.cover(s, req.params.id));
    P.assertOpen(s, c.day);
    if (!['offered', 'accepted', 'requested'].includes(c.status)) throw bad('الحصة دي ما ينفعش تتلغي');
    tx(() => {
      if (c.slot_id) { P.reopen(s, c, c.teacher_id, 'moved'); if (c.kind === 'merge') q("UPDATE covers SET kind = 'cover', unpaid = 0 WHERE id = ?").run(c.id); N.notify(s, c.teacher_id, 'الحصة الإضافية اتلغت', P.label(s, c.id), '#/', true); }
      else P.cancel(s, c, 'الإدارة لغتها');
      audit(req, 'cover', `إلغاء ${P.label(s, c.id)} يوم ${c.day} من ${c.teacher}`);
    });
    res.json({ ok: true });
  });

  // ---------- رد المدرس ----------
  const mine = (req) => { const c = P.cover(req.school, req.params.id); if (c.teacher_id !== req.user.id) throw new HttpError(404, 'الحصة دي مش ليك دلوقتي'); return c; };
  app.post('/api/covers/:id/answer', auth(), (req, res) => {
    const s = req.school, c = mine(req);
    if (c.status !== 'offered') throw bad('العرض ده اتقفل');
    tx(() => {
      if (req.body.ok) {
        const b = P.busy(s, P.dayState(s, c.day), req.user.id, c.period, c.id); if (b) throw bad(`ما ينفعش: ${b}`);
        q("UPDATE covers SET status = 'accepted', expires_at = NULL WHERE id = ?").run(c.id);
        q("UPDATE offers SET state = 'accepted', at = ? WHERE cover_id = ? AND user_id = ?").run(P.iso(), c.id, req.user.id);
        P.tellManagers(s, c, `${req.user.name} وافق`, P.label(s, c.id));
      } else {
        P.reopen(s, c, req.user.id, 'declined', REASONS[req.body.reason] || text(req.body.reason, 80));
        P.next(s, c.id);
      }
    });
    res.json({ ok: true });
  });
  app.post('/api/covers/:id/withdraw', auth(), (req, res) => {
    const s = req.school, c = mine(req), cfg = P.settings(s);
    if (c.status !== 'accepted') throw bad('الحصة دي ما ينفعش تعتذر عنها');
    if (P.started(s, c)) throw bad('الحصة بدأت خلاص');
    if (c.period) { const p = P.schedule(s, c.day).periods[c.period - 1], n = P.local(s); if (c.day === n.day && p.s - n.min < cfg.withdraw_min) throw bad(`فاضل أقل من ${cfg.withdraw_min} دقيقة، كلّم الإدارة`); }
    tx(() => {
      if (c.slot_id) { P.reopen(s, c, req.user.id, 'withdrawn', text(req.body.reason, 80)); if (c.kind === 'merge') q("UPDATE covers SET kind = 'cover', unpaid = 0 WHERE id = ?").run(c.id); P.next(s, c.id); }
      else q("UPDATE covers SET status = 'cancelled' WHERE id = ?").run(c.id);
      P.tellManagers(s, c, `${req.user.name} اعتذر`, P.label(s, c.id));
    });
    res.json({ ok: true });
  });
  // "دخلت الحصة": إثبات إنها اتاخدت فعلاً، ومن غيره مفيش فلوس
  app.post('/api/covers/:id/done', auth(), (req, res) => {
    const s = req.school, c = P.cover(s, req.params.id), self = c.teacher_id === req.user.id;
    if (!self) mustLead(req, c);
    if (self && !isManager(req.user) && c.day !== P.today(s)) throw bad('اليوم عدّى، الإدارة هي اللي تأكدها');
    tx(() => { P.finish(s, c.id, req.user.id); if (!self) { N.notify(s, c.teacher_id, 'حصتك الإضافية اتأكدت', P.label(s, c.id), '#/me'); audit(req, 'cover', `تأكيد ${P.label(s, c.id)} يوم ${c.day} لـ ${c.teacher}`); } });
    res.json({ ok: true });
  });
  app.post('/api/covers/:id/missed', auth(...BOSS), (req, res) => {
    const s = req.school, c = mustLead(req, P.cover(s, req.params.id));
    P.assertOpen(s, c.day);
    if (!['accepted', 'done'].includes(c.status) || !P.started(s, c)) throw bad('الحصة دي ما ينفعش تتغير');
    tx(() => { q("UPDATE covers SET status = 'missed', rate = CASE WHEN kind = 'extra' THEN rate END, done_at = NULL WHERE id = ?").run(c.id); N.notify(s, c.teacher_id, 'اتسجل إن الحصة ما اتاخدتش', `${P.label(s, c.id)}. لو ده غلط اعترض من حسابك.`, '#/me'); audit(req, 'cover', `${P.label(s, c.id)} يوم ${c.day}: ${c.teacher} ما دخلش`); });
    res.json({ ok: true });
  });

  // ---------- حصص إضافية من غير غياب (تقوية، نشاط) ----------
  app.post('/api/extras', auth(), (req, res) => {
    const s = req.school, b = req.body, u = req.user, boss = BOSS.includes(u.role) && b.user_id && Number(b.user_id) !== u.id || isManager(u);
    if (u.role === 'accountant') throw new HttpError(403, 'مش من صلاحياتك');
    const t = boss ? own(req, 'users', b.user_id) : u;
    if (!['teacher', 'supervisor'].includes(t.role)) throw bad('اختار مدرس');
    if (boss && !leadsTeacher(u, t.id)) throw new HttpError(403, 'المدرس ده مش في مادتك');
    const day = U.day(b.day) || P.today(s), period = b.period ? num(b.period, { min: 1, max: 12, int: true, name: 'الحصة' }) : null;
    // أنواع الحصص اللي المدرسة عرّفتها، وكل نوع ممكن يبقى له سعر
    const type = prefs(s).extra_types.find((x) => x.k === b.type);
    const title = type ? [type.name, text(b.title, 60)].filter(Boolean).join(' · ') : need(b.title, 'اكتب نوع الحصة، مثلاً تقوية', 80), price = type?.rate ?? null, cls = b.class_id ? own(req, 'classes', b.class_id).id : null;
    const until = U.day(b.until) || day;
    if (until < day || until > addDays(day, 200)) throw bad('تاريخ النهاية مش صحيح');
    if (!boss && (day > P.today(s) || day < addDays(P.today(s), -7) || until !== day)) throw bad('سجل حصة اتاخدت فعلاً خلال آخر أسبوع');
    const made = tx(() => {
      let n = 0, skipped = [];
      for (let d = day; d <= until; d = addDays(d, 7)) {
        P.assertOpen(s, d);
        const st = P.dayState(s, d);
        if (st.sch.off && boss) { skipped.push(d); continue; }
        if (period) {
          if (period > st.sch.periods.length) throw bad('رقم الحصة أكبر من حصص اليوم');
          const x = P.busy(s, st, t.id, period); if (x) { if (until !== day) { skipped.push(d); continue; } throw bad(`${t.name}: ${x}`); }
        } else if (q("SELECT 1 FROM covers WHERE teacher_id = ? AND day = ? AND period IS NULL AND title = ? AND status NOT IN ('cancelled','missed')").get(t.id, d, title)) throw bad('الحصة دي متسجلة قبل كده');
        q("INSERT INTO covers (school_id, day, period, class_id, teacher_id, kind, status, title, rate, approved_by, created_at) VALUES (?,?,?,?,?,'extra',?,?,?,?,?)").run(s.id, d, period, cls, t.id, boss ? 'accepted' : 'requested', title, price, boss ? u.id : null, P.iso()); n++;
      }
      if (!n) throw bad('كل الأيام دي مش متاحة');
      if (boss) { N.notify(s, t.id, 'اتسجلت لك حصة إضافية', `${title} · ${day}${n > 1 ? ` · ${n} مرات` : ''}`, '#/schedule'); audit(req, 'cover', `${title} لـ ${t.name} من ${day}، عدد ${n}`); }
      else P.tellManagers(s, null, `${u.name} سجل حصة إضافية`, `${title} · ${day}`);
      return { n, skipped };
    });
    res.json(made);
  });
  app.post('/api/covers/:id/approve', auth(...BOSS), (req, res) => {
    const s = req.school, c = mustLead(req, P.cover(s, req.params.id));
    if (c.teacher_id === req.user.id && !isManager(req.user)) throw new HttpError(403, 'ما ينفعش توافق على حصتك بنفسك');
    if (c.status !== 'requested') throw bad('الطلب ده اترد عليه قبل كده');
    tx(() => {
      if (req.body.ok) { q("UPDATE covers SET status = 'accepted', approved_by = ? WHERE id = ?").run(req.user.id, c.id); P.finish(s, c.id, req.user.id); } else q("UPDATE covers SET status = 'cancelled' WHERE id = ?").run(c.id);
      N.notify(s, c.teacher_id, req.body.ok ? 'حصتك الإضافية اتوافق عليها' : 'حصتك الإضافية اترفضت', `${c.title} · ${c.day}`, '#/me'); audit(req, 'cover', `${req.body.ok ? 'موافقة' : 'رفض'} ${c.title} لـ ${c.teacher} يوم ${c.day}`);
    });
    res.json({ ok: true });
  });
  app.get('/api/covers', auth(...BOSS), (req, res) => {
    const s = req.school, m = /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : P.monthOf(P.today(s));
    const ids = q("SELECT id FROM covers WHERE school_id = ? AND day BETWEEN ? AND ? AND status != 'cancelled' ORDER BY day DESC, period").all(s.id, `${m}-01`, `${m}-31`);
    const rows = ids.map((r) => P.cover(s, r.id)).filter((c) => inScope(req.user, c)).map((c) => slim(s, req.user, c));
    const n = P.counts(s, `${m}-01`, `${m}-31`);
    // العدالة: كل المدرسين حتى اللي ماخدوش ولا حصة
    const fair = q("SELECT id, name, can_extra FROM users WHERE school_id = ? AND active = 1 AND role IN ('teacher','supervisor')").all(s.id).filter((x) => leadsTeacher(req.user, x.id)).map((x) => ({ ...x, n: n.get(x.id) || 0, declined: q("SELECT COUNT(*) n FROM offers o JOIN covers c ON c.id = o.cover_id WHERE o.user_id = ? AND o.state IN ('declined','expired','withdrawn') AND c.day BETWEEN ? AND ?").get(x.id, `${m}-01`, `${m}-31`).n })).sort((a, b) => b.n - a.n);
    res.json({ month: m, rows, fair });
  });

  // ---------- شاشة المدرس ----------
  app.get('/api/mine', auth(), (req, res) => {
    const s = req.school, u = req.user, day = U.day(req.query.day) || P.today(s), today = P.today(s);
    const st = day >= today && day <= addDays(today, 60) ? tx(() => P.sync(s, day)) : P.dayState(s, day), cov = P.coversOn(s, day), a = st.att.get(u.id);
    const items = st.sch.periods.map((p) => {
      const b = st.mine(u.id).find((x) => x.period === p.n), c = cov.find((v) => v.teacher_id === u.id && v.period === p.n && ['accepted', 'done', 'requested'].includes(v.status));
      return { ...p, base: b && { class: b.class, subject: b.subject, slot: b.id, swapped: b.swapped, away: st.away(u.id, p.n), by: cov.find((v) => v.slot_id === b.id && ['accepted', 'done'].includes(v.status))?.teacher }, extra: c && slim(s, u, c) };
    });
    const offers = q("SELECT id FROM covers WHERE teacher_id = ? AND status = 'offered' ORDER BY day, period").all(u.id).map((r) => { const c = P.cover(s, r.id), p = P.schedule(s, c.day).periods[c.period - 1]; return { ...slim(s, u, c), start: p?.start, end: p?.end }; });
    const loose = cov.filter((v) => v.teacher_id === u.id && !v.period && ['accepted', 'done', 'requested'].includes(v.status)).map((c) => slim(s, u, c));
    const pay = P.payroll(s, P.monthOf(today), u.id);
    res.json({ day, off: st.sch.off && st.sch.title, items, offers, loose, now: st.isToday ? st.now.min : null, attendance: a ? { status: a.status, in_at: a.in_at, out_at: a.out_at, late: a.late_min } : null, leave: st.onLeave(u.id)?.kind, expected: st.expected(u), month: { count: pay.count, total: pay.total } });
  });

  // ---------- الأمر الصوتي: يفهم الجملة ويرجع اقتراح، والتنفيذ بعد التأكيد ----------
  const norm = (t) => String(t).replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[.,،؟!]/g, ' ').replace(/\s+/g, ' ').trim();
  app.post('/api/voice', auth(...BOSS), (req, res) => {
    const s = req.school, said = need(req.body.text, 'ما سمعتش حاجة، جرّب تاني', 600), t = norm(said), today = P.today(s);
    const day = /بعد (بكره|باكر|غد)/.test(t) ? addDays(today, 2) : /بكره|باكر|(^| )غدا?( |$)/.test(t) ? addDays(today, 1) : today;
    const m = /^(?:ابعت|ابلغ|بلغ|قول|قل|اكتب|ارسل)\s+(?:تعميم(?:ا)?\s+)?(?:للكل|للجميع|الجميع|(?:ل|لل)?(?:كل |جميع )?(?:ال)?(?:مدرسين|معلمين)|الكل|تعميم)\s*(?:ان|:)?\s*(.+)$/.exec(t);
    if (m) { const words = said.trim().split(/\s+/), keep = m[1].split(' ').length; return res.json({ kind: 'announce', body: words.slice(-keep).join(' ') }); }
    const words = ` ${t} `;
    const scored = q("SELECT id, name FROM users WHERE school_id = ? AND active = 1 AND role IN ('teacher','supervisor')").all(s.id).filter((x) => leadsTeacher(req.user, x.id)).map((x) => { const p = norm(x.name).split(' '); return { ...x, full: words.includes(` ${norm(x.name)} `), first: words.includes(` ${p[0]} `), hits: p.filter((w) => words.includes(` ${w} `)).length }; }).filter((x) => x.first);
    const best = Math.max(0, ...scored.map((x) => (x.full ? 9 : x.hits))), people = scored.filter((x) => (x.full ? 9 : x.hits) === best).map(({ id: i, name }) => ({ id: i, name }));
    const kind = /غايب|غائب|غاب|غياب|بيغيب|سيغيب|لن يحضر|لن ياتي|ما راح يجي|مو جاي|مريض|مستاذن|مش جاي|مش هيجي|مش هتيجي|اجازه|تعبان|اعتذر/.test(t) ? 'absent' : /وصل|حضر|موجود|جه |جت /.test(`${t} `) ? 'present' : null;
    if (!kind || !people.length) return res.json({ kind: 'none', said });
    res.json({ kind, day, people });
  });
};
