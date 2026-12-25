// الحضور: كود متغير على شاشة باب المدرسة، وموقع اختياري، وتسجيل يدوي بسجل واضح
const QRCode = require('qrcode');
const STEP = 30e3;
const KINDS = ['sick', 'casual', 'annual', 'permission', 'official', 'unpaid'];

module.exports = ({ app, q, tx, id, clock, P, U, N, auth, own, audit, throttle, isManager, leadsTeacher, MANAGERS, can, prefs }) => {
  const { bad, HttpError, text, need, num, coords, distance, addDays, crypto } = U;
  const codeAt = (s, step) => String(crypto.createHmac('sha256', s.gate_secret).update(String(step)).digest().readUInt32BE(0) % 1e6).padStart(6, '0');

  // شاشة الباب تاخد أكواد ساعتين قدام، فتفضل شغالة لو النت فصل
  app.get('/api/gate/:t', async (req, res) => {
    throttle(`gate:${req.ip}`, 400);
    const s = /^[a-f0-9]{32}$/.test(req.params.t) && q('SELECT * FROM schools WHERE gate_token = ?').get(req.params.t);
    if (!s) throw new HttpError(404, 'رابط الشاشة غلط');
    const now = clock(), step = Math.floor(now / STEP);
    const st = P.dayState(s, P.today(s));
    const codes = Array.from({ length: 240 }, (_, i) => codeAt(s, step + i));
    // مربعات الـ QR كأرقام مختصرة، والشاشة ترسمها بنفسها من غير نت
    const qr = codes.map((c) => { const m = QRCode.create(`${req.protocol}://${req.get('host')}/#/in/${c}`, { errorCorrectionLevel: 'M' }).modules; return [m.size, Buffer.from(Array.from({ length: Math.ceil(m.data.length / 8) }, (_, i) => { let b = 0; for (let k = 0; k < 8; k++) b = b * 2 + (m.data[i * 8 + k] ? 1 : 0); return b; })).toString('base64')]; });
    res.json({ school: s.name, country: s.country, now, step, codes, qr, present: [...st.att.values()].filter((a) => a.status === 'present').length, total: st.staff.filter((u) => u.active).length });
  });

  const lateness = (s, st, u, at) => { const e = st.expected(u); if (e == null) return 0; const m = P.local(s, at).min - e; return m > P.settings(s).grace ? m : 0; };
  function setPresent(req, u, day, at, extra) {
    const s = req.school, st = P.dayState(s, day), old = st.att.get(u.id), late = lateness(s, st, u, at);
    q(`INSERT INTO attendance (user_id, day, school_id, status, in_at, late_min, method, device, flag, note, by_id) VALUES (?,?,?,'present',?,?,?,?,?,?,?)
       ON CONFLICT (user_id, day) DO UPDATE SET status = 'present', in_at = excluded.in_at, late_min = excluded.late_min, method = excluded.method, device = excluded.device, flag = excluded.flag, note = excluded.note, by_id = excluded.by_id`)
      .run(u.id, day, s.id, new Date(at).toISOString(), late, extra.method, extra.device || null, extra.flag || null, extra.note || null, extra.by || null);
    P.sync(s, day);
    return { late, was: old?.status };
  }

  app.post('/api/checkin', auth(), (req, res) => {
    const s = req.school, u = req.user, cfg = P.settings(s), now = clock();
    throttle(`in:${u.id}`, 12); // الكود 6 أرقام، فالتخمين لازم يتقفل بسرعة
    // تسجيل اتعمل والنت فاصل: الكود يتراجع على وقت التسجيل نفسه، ويتعلم عليه للمراجعة
    let at = now, flag = null;
    if (req.body.at) {
      at = Number(req.body.at);
      if (!Number.isFinite(at) || at > now + STEP || now - at > 12 * 3600e3) throw bad('التسجيل ده قديم، سجل من جديد');
      if (now - at > 2 * STEP) flag = 'offline';
    }
    const day = P.local(s, at).day, code = U.digits(req.body.code), step = Math.floor(at / STEP);
    if (day !== P.today(s)) throw bad('التسجيل ده قديم، سجل من جديد');
    if (P.schedule(s, day).off) throw bad('النهارده إجازة');
    if (![0, -1, -2, 1].some((d) => codeAt(s, step + d) === code)) throw bad('الكود اتغير، اكتب الكود اللي على الشاشة دلوقتي');
    if (cfg.gps && cfg.lat != null) {
      const p = coords(req.body);
      if (p.lat == null) throw bad('المدرسة طالبة الموقع. اسمح بالموقع وجرّب تاني');
      const far = distance(p, { lat: cfg.lat, lng: cfg.lng });
      if (far > cfg.radius) throw bad(`انت بعيد عن المدرسة ${far} متر`);
    }
    const mine = q('SELECT * FROM attendance WHERE user_id = ? AND day = ?').get(u.id, day);
    if (req.body.mode === 'out') {
      if (mine?.status !== 'present') throw bad('سجل حضورك الأول');
      q('UPDATE attendance SET out_at = ? WHERE user_id = ? AND day = ?').run(new Date(at).toISOString(), u.id, day);
      return res.json({ out: true });
    }
    if (mine?.status === 'present') throw bad('حضورك متسجل النهارده');
    const device = text(req.body.device, 64);
    // نفس الموبايل سجل لاتنين: يتقبل بس يظهر للمدير
    if (device && q('SELECT 1 FROM attendance WHERE school_id = ? AND day = ? AND device = ? AND user_id != ?').get(s.id, day, device, u.id)) flag = 'same_device';
    const r = tx(() => {
      const x = setPresent(req, u, day, at, { method: 'code', device, flag });
      if (x.was === 'absent') P.tellManagers(s, null, `${u.name} وصل المدرسة`, 'كان متسجل غايب، والحصص اللي لسه ما بدأتش رجعت له', '#/attendance');
      return x;
    });
    res.json({ ok: true, late: r.late });
  });

  app.get('/api/attendance', auth('principal', 'deputy', 'supervisor'), (req, res) => {
    const s = req.school, day = U.day(req.query.day) || P.today(s), st = P.dayState(s, day);
    const list = st.staff.filter((u) => leadsTeacher(req.user, u.id)).map((u) => {
      const a = st.att.get(u.id), l = st.onLeave(u.id), e = st.expected(u);
      const perm = st.leaves.find((x) => x.user_id === u.id && x.p_from != null);
      const status = a ? (a.status === 'present' ? (a.late_min ? 'late' : 'present') : 'absent') : l ? 'leave' : e == null ? 'free' : st.past || (st.isToday && st.now.min > e + P.settings(s).grace) ? 'missing' : 'waiting';
      const flags = [a?.flag, a?.status === 'present' && !a.out_at && st.past && 'no_out'].filter(Boolean);
      return { id: u.id, name: u.name, phone: u.phone, role: u.role, status, expected: e, in_at: a?.in_at, out_at: a?.out_at, late: a?.late_min || 0, method: a?.method, by: a?.by_id && q('SELECT name FROM users WHERE id = ?').get(a.by_id)?.name, note: a?.note, flags, leave: l?.kind, perm: perm && [perm.p_from, perm.p_to], periods: st.mine(u.id).length };
    });
    const count = (k) => list.filter((x) => x.status === k).length, due = list.filter((x) => x.status !== 'free' && x.status !== 'leave').length;
    // لو نص المدرسة "ماوصلتش" فالمشكلة غالباً في جهاز الحضور مش في المدرسين
    res.json({ day, off: st.sch.off && st.sch.title, list, counts: Object.fromEntries(['present', 'late', 'absent', 'leave', 'missing', 'waiting'].map((k) => [k, count(k)])), broken: st.isToday && due >= 5 && count('missing') > due * 0.4 });
  });

  app.post('/api/attendance', auth('principal', 'deputy', 'supervisor'), (req, res) => {
    const s = req.school, day = U.day(req.body.day) || P.today(s), status = req.body.status;
    if (day > P.today(s)) throw bad('ليوم جاي استخدم الإجازات');
    if (!['present', 'absent', 'clear'].includes(status)) throw bad('اختار الحالة');
    if (P.schedule(s, day).off) throw bad('اليوم ده إجازة');
    P.assertOpen(s, day);
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : [req.body.id]).slice(0, 500);
    if (!ids.length) throw bad('اختار مدرس');
    const note = text(req.body.note, 200);
    tx(() => {
      for (const i of ids) {
        const u = own(req, 'users', i);
        if (!leadsTeacher(req.user, u.id)) throw new HttpError(403, 'المدرس ده مش في مادتك');
        if (u.id === req.user.id) throw new HttpError(403, 'ما ينفعش تسجل حضورك بإيدك، استخدم كود الباب');
        const old = q('SELECT * FROM attendance WHERE user_id = ? AND day = ?').get(u.id, day);
        if (status === 'clear') q('DELETE FROM attendance WHERE user_id = ? AND day = ?').run(u.id, day);
        else if (status === 'absent') {
          q(`INSERT INTO attendance (user_id, day, school_id, status, method, note, by_id) VALUES (?,?,?,'absent','manual',?,?)
             ON CONFLICT (user_id, day) DO UPDATE SET status = 'absent', in_at = NULL, out_at = NULL, late_min = 0, method = 'manual', flag = NULL, note = excluded.note, by_id = excluded.by_id`).run(u.id, day, s.id, note, req.user.id);
          N.notify(s, u.id, 'اتسجلت غايب', `يوم ${day}. لو ده غلط كلّم الإدارة.`, '#/me');
        } else {
          const st = P.dayState(s, day), e = st.expected(u) ?? st.sch.periods[0].s;
          let at = clock();
          if (req.body.time) { if (!/^\d\d:\d\d$/.test(req.body.time)) throw bad('الوقت مش صحيح'); at = P.at(s, day, req.body.time); }
          else if (day !== P.today(s) || req.body.ontime) at = P.at(s, day, `${String(Math.floor(e / 60)).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}`);
          setPresent(req, u, day, at, { method: 'manual', note, by: req.user.id });
        }
        audit(req, 'attendance', `${u.name} · ${day} · ${old?.status || 'فاضي'} ← ${status}${note ? ` · ${note}` : ''}`);
      }
      P.sync(s, day);
    });
    res.json({ ok: true });
  });

  // ---------- الإجازات والأذون ----------
  const LV = "SELECT l.*, u.name, u.leave_days, d.name decided FROM leaves l JOIN users u ON u.id = l.user_id LEFT JOIN users d ON d.id = l.decided_by";
  function workDays(s, a, b) { let n = 0; for (let d = a; d <= b; d = addDays(d, 1)) if (!P.schedule(s, d).off) n++; return n; }
  const custom = (s) => prefs(s).leave_types;
  const balanced = (s, k) => ['casual', 'annual'].includes(k) || !!custom(s).find((x) => x.k === k)?.balance;
  const used = (s, uid, year) => q("SELECT * FROM leaves WHERE user_id = ? AND status = 'approved' AND p_from IS NULL AND from_day LIKE ?").all(uid, `${year}-%`).filter((l) => balanced(s, l.kind)).reduce((n, l) => n + workDays(s, l.from_day, l.to_day), 0);
  const viewLeave = (s, l) => {
    const days = l.p_from == null ? workDays(s, l.from_day, l.to_day) : 0;
    let periods = 0;
    for (let d = l.from_day; d <= l.to_day; d = addDays(d, 1)) if (!P.schedule(s, d).off) periods += P.slotsOn(s, d).filter((x) => x.teacher_id === l.user_id && (l.p_from == null || (x.period >= l.p_from && x.period <= l.p_to))).length;
    return { ...l, days, periods, balance: balanced(s, l.kind), left: l.leave_days - used(s, l.user_id, l.from_day.slice(0, 4)) };
  };
  app.get('/api/leaves', auth(), (req, res) => {
    const u = req.user, all = req.query.all && (isManager(u) || u.role === 'supervisor');
    const rows = all ? q(`${LV} WHERE l.school_id = ? ORDER BY l.status = 'pending' DESC, l.id DESC LIMIT 200`).all(req.school.id).filter((l) => leadsTeacher(u, l.user_id)) : q(`${LV} WHERE l.user_id = ? ORDER BY l.id DESC LIMIT 60`).all(u.id);
    const year = P.today(req.school).slice(0, 4);
    res.json({ list: rows.map((l) => viewLeave(req.school, l)), left: u.leave_days - used(req.school, u.id, year), total: u.leave_days });
  });
  app.post('/api/leaves', auth(), (req, res) => {
    const s = req.school, b = req.body, forOther = isManager(req.user) && b.user_id, u = forOther ? own(req, 'users', b.user_id) : req.user;
    if (!KINDS.includes(b.kind) && !custom(s).some((x) => x.k === b.kind)) throw bad('اختار نوع الطلب');
    const from = U.day(b.from_day) || P.today(s), to = b.kind === 'permission' ? from : U.day(b.to_day) || from;
    if (to < from) throw bad('تاريخ النهاية قبل البداية');
    if (!forOther && from < P.today(s)) throw bad('اليوم ده عدّى، كلّم الإدارة');
    if (addDays(from, 90) < to) throw bad('أقصى مدة 90 يوم في الطلب الواحد');
    let pf = null, pt = null;
    if (b.kind === 'permission') { pf = num(b.p_from, { min: 1, max: 12, int: true, name: 'من الحصة' }); pt = num(b.p_to, { min: pf, max: 12, int: true, name: 'لحد الحصة' }); }
    else if (!workDays(s, from, to)) throw bad('الأيام دي كلها إجازة أصلاً');
    if (q("SELECT 1 FROM leaves WHERE user_id = ? AND status IN ('pending','approved') AND from_day <= ? AND to_day >= ? AND (p_from IS NULL OR ? IS NULL OR (p_from <= ? AND p_to >= ?))").get(u.id, to, from, pf, pt, pf)) throw bad('فيه طلب تاني على نفس الأيام');
    const lid = tx(() => {
      const n = id(q('INSERT INTO leaves (school_id, user_id, kind, from_day, to_day, p_from, p_to, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(s.id, u.id, b.kind, from, to, pf, pt, text(b.note, 300), P.iso()));
      if (forOther) decide(req, own(req, 'leaves', n), true, '');
      else P.tellManagers(s, null, `طلب جديد من ${u.name}`, b.kind === 'permission' ? `إذن يوم ${from} من الحصة ${pf} لحد ${pt}` : `إجازة من ${from} لحد ${to}`, '#/leaves');
      return n;
    });
    res.json({ id: lid });
  });
  function decide(req, l, ok, answer) {
    const s = req.school;
    if (l.status !== 'pending') throw bad('الطلب ده اترد عليه قبل كده');
    P.assertOpen(s, l.from_day);
    q('UPDATE leaves SET status = ?, answer = ?, decided_by = ? WHERE id = ?').run(ok ? 'approved' : 'rejected', answer || null, req.user.id, l.id);
    audit(req, 'leave', `${own(req, 'users', l.user_id).name} · ${l.from_day} · ${ok ? 'موافقة' : 'رفض'}`);
    N.notify(s, l.user_id, ok ? 'اتوافق على طلبك' : 'طلبك اترفض', `${l.from_day}${answer ? ` · ${answer}` : ''}`, '#/me', l.from_day <= addDays(P.today(s), 1));
    // حصص الأيام الجاية تتفتح من دلوقتي عشان البديل يتحدد بدري
    if (ok) for (let d = l.from_day > P.today(s) ? l.from_day : P.today(s); d <= l.to_day; d = addDays(d, 1)) P.sync(s, d);
  }
  app.post('/api/leaves/:id/decide', auth(), can('leave'), (req, res) => {
    const row = own(req, 'leaves', req.params.id);
    if (!leadsTeacher(req.user, row.user_id)) throw new HttpError(403, 'المدرس ده مش في مادتك');
    if (row.user_id === req.user.id && req.user.role !== 'principal') throw new HttpError(403, 'ما ينفعش توافق على طلبك بنفسك');
    const ok = !!req.body.ok, answer = text(req.body.answer, 200);
    if (!ok) need(answer, 'اكتب سبب الرفض');
    tx(() => decide(req, own(req, 'leaves', req.params.id), ok, answer)); res.json({ ok: true });
  });
  app.post('/api/leaves/:id/cancel', auth(), (req, res) => {
    const l = own(req, 'leaves', req.params.id), s = req.school;
    if (l.user_id !== req.user.id && !isManager(req.user)) throw new HttpError(403, 'مش من صلاحياتك');
    if (!['pending', 'approved'].includes(l.status) || l.to_day < P.today(s)) throw bad('الطلب ده ما ينفعش يتلغي');
    tx(() => {
      // لو الإجازة بدأت، الأيام اللي فاتت تفضل متسجلة إجازة
      if (l.status === 'approved' && l.from_day < P.today(s)) q('UPDATE leaves SET to_day = ? WHERE id = ?').run(addDays(P.today(s), -1), l.id);
      else q("UPDATE leaves SET status = 'cancelled' WHERE id = ?").run(l.id);
      for (let d = P.today(s); d <= l.to_day; d = addDays(d, 1)) P.sync(s, d);
      audit(req, 'leave', `إلغاء طلب ${own(req, 'users', l.user_id).name} · ${l.from_day}`);
    });
    res.json({ ok: true });
  });
};
