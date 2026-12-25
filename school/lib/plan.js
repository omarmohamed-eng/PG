// قلب السيستم: يوم المدرسة، مين متاح، مين البديل الأنسب، وحساب المستحقات
const U = require('./util');
const { bad, HttpError, addDays } = U;

const DEFAULTS = {
  grace: 10,            // دقايق سماح قبل ما يتحسب تأخير
  rate: 5000,           // سعر الحصة الإضافية بالقرش
  pay_rule: 'all',      // all كل حصة إضافية، above اللي فوق النصاب بس
  max_day: 2, max_week: 6,
  offer_min: 5,         // وقت الرد قبل ما العرض يروح للي بعده
  withdraw_min: 30,     // آخر وقت للاعتذار بعد الموافقة
  quiet_from: '20:00', quiet_to: '06:30',
  weekend: [5, 6],
  gps: 0, lat: null, lng: null, radius: 150,
  auto: 0,              // التوزيع التلقائي من غير موافقة
};
const ACTIVE = "('offered','accepted','requested','done')";
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const weekday = (day) => new Date(`${day}T00:00:00Z`).getUTCDay();
const weekStart = (day) => addDays(day, -weekday(day));

// zone: نسخة التجربة بتحط المدرستين على نفس الساعة، عشان الاتنين يبدأوا في نفس اللحظة من اليوم الدراسي
module.exports = function plan({ q, tx, clock, notify, audit, zone }) {
  const tz = (s) => zone || U.countryOf(s.country).tz;
  const settings = (s) => ({ ...DEFAULTS, ...JSON.parse(s.settings || '{}') });
  const iso = () => new Date(clock()).toISOString();
  const fmts = {};
  function local(s, at = clock()) {
    const f = fmts[tz(s)] ||= new Intl.DateTimeFormat('en-CA', { timeZone: tz(s), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const p = Object.fromEntries(f.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
    return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
  }
  const today = (s) => local(s).day;

  // ---------- مواعيد اليوم ----------
  function schedule(s, day) {
    const c = q('SELECT * FROM calendar WHERE school_id = ? AND day = ?').get(s.id, day);
    // يوم في التقويم بمواعيد خاصة يبقى يوم دراسة حتى لو كان عطلة أسبوعية، ومن غير مواعيد يبقى إجازة
    if (c && !c.bell_id) return { off: true, title: c.title || 'إجازة', periods: [] };
    if (!c && settings(s).weekend.includes(weekday(day))) return { off: true, title: 'عطلة نهاية الأسبوع', periods: [] };
    const b = (c && q('SELECT * FROM bells WHERE id = ? AND school_id = ?').get(c.bell_id, s.id)) || q('SELECT * FROM bells WHERE school_id = ? ORDER BY is_default DESC, id LIMIT 1').get(s.id);
    if (!b) return { off: true, title: 'أضف مواعيد الحصص من الإعدادات', periods: [] };
    return { off: false, title: c?.title || '', bell: b.name, periods: JSON.parse(b.periods).map((p, i) => ({ n: i + 1, start: p[0], end: p[1], s: toMin(p[0]), e: toMin(p[1]) })) };
  }
  const slotsRaw = (s, day) => q(`SELECT x.*, c.name class, c.section, b.name subject, b.supervisor_id, u.name teacher, u.gender
      FROM slots x JOIN classes c ON c.id = x.class_id JOIN subjects b ON b.id = x.subject_id JOIN users u ON u.id = x.teacher_id
      WHERE x.school_id = ? AND x.weekday = ? AND x.from_day <= ? AND (x.to_day IS NULL OR x.to_day >= ?) ORDER BY x.period, c.name`).all(s.id, weekday(day), day, day);
  // التبديل المعتمد بين مدرسين ليوم واحد: الحصة تتحسب على اللي هيدخلها فعلاً
  const slotsOn = (s, day) => {
    const list = slotsRaw(s, day), sw = q("SELECT * FROM swaps WHERE school_id = ? AND status = 'approved' AND (day_a = ? OR day_b = ?)").all(s.id, day, day);
    for (const w of sw) for (const [d, slot, to] of [[w.day_a, w.slot_a, w.user_b], [w.day_b, w.slot_b, w.user_a]]) if (d === day) {
      const x = list.find((y) => y.id === slot); if (!x) continue;
      const u = q('SELECT name, gender FROM users WHERE id = ?').get(to);
      Object.assign(x, { swapped: x.teacher, teacher_id: to, teacher: u.name, gender: u.gender });
    }
    return list;
  };
  // وقت محلي في المدرسة لوقت عالمي، مع مراعاة التوقيت الصيفي
  function at(s, day, hhmm) {
    const want = Date.parse(`${day}T${hhmm}:00Z`); let t = want;
    for (let i = 0; i < 2; i++) { const l = local(s, t); t += want - (Date.parse(`${l.day}T00:00:00Z`) + l.min * 60e3); }
    return t;
  }
  const COVER = `SELECT v.*, c.name class, c.section, b.name subject, b.supervisor_id, a.name absent, t.name teacher, t.phone teacher_phone, t.gender teacher_gender, a.gender absent_gender
      FROM covers v LEFT JOIN classes c ON c.id = v.class_id LEFT JOIN subjects b ON b.id = v.subject_id LEFT JOIN users a ON a.id = v.absent_id LEFT JOIN users t ON t.id = v.teacher_id`;
  const coversOn = (s, day) => q(`${COVER} WHERE v.school_id = ? AND v.day = ? AND v.status != 'cancelled' ORDER BY v.period, v.id`).all(s.id, day);
  const cover = (s, id) => { const c = q(`${COVER} WHERE v.id = ? AND v.school_id = ?`).get(Number(id) || 0, s.id); if (!c) throw new HttpError(404, 'الحصة دي مش موجودة'); return c; };

  // ---------- صورة كاملة لليوم ----------
  function dayState(s, day) {
    const sch = schedule(s, day), now = local(s), isToday = now.day === day;
    const slots = sch.off ? [] : slotsOn(s, day).filter((x) => x.period <= sch.periods.length);
    const att = new Map(q('SELECT * FROM attendance WHERE school_id = ? AND day = ?').all(s.id, day).map((a) => [a.user_id, a]));
    const leaves = q("SELECT * FROM leaves WHERE school_id = ? AND status = 'approved' AND from_day <= ? AND to_day >= ?").all(s.id, day, day);
    const staff = q("SELECT * FROM users WHERE school_id = ? AND role IN ('teacher','supervisor') AND (active = 1 OR left_on > ?) ORDER BY name").all(s.id, day);
    const mine = (uid) => slots.filter((x) => x.teacher_id === uid);
    const onLeave = (uid, p) => leaves.find((l) => l.user_id === uid && (l.p_from == null || p == null ? l.p_from == null : p >= l.p_from && p <= l.p_to));
    // غير متاح = متسجل غايب، أو عنده إجازة معتمدة تغطي الحصة. الحضور الفعلي يلغي إجازة اليوم الكامل.
    const away = (uid, p) => { const a = att.get(uid); return a?.status === 'absent' || (onLeave(uid, p) && !(a?.status === 'present' && onLeave(uid, p).p_from == null)); };
    // ميعاد الحضور المتوقع: بداية اليوم أو أول حصة، ويتأخر لو عنده إذن على أول اليوم
    function expected(u) {
      if (sch.off || onLeave(u.id)) return null;
      const own = mine(u.id).filter((x) => !onLeave(u.id, x.period));
      if (u.arrive === 'first') return own.length ? sch.periods[own[0].period - 1].s : null;
      let m = sch.periods[0].s;
      for (const p of sch.periods) { if (onLeave(u.id, p.n)) m = p.e; else break; }
      return m;
    }
    return { day, sch, slots, att, leaves, staff, mine, onLeave, away, expected, now, isToday, past: day < now.day };
  }

  // ---------- فتح وإلغاء الحصص حسب الغياب، بدون تكرار ----------
  function sync(s, day) {
    const st = dayState(s, day);
    const rows = q("SELECT * FROM covers WHERE school_id = ? AND day = ? AND slot_id IS NOT NULL AND status != 'cancelled'").all(s.id, day);
    const bySlot = new Map(rows.map((c) => [c.slot_id, c])), live = new Set(st.slots.map((x) => x.id));
    const started = (p) => st.past || (st.isToday && st.now.min >= (st.sch.periods[p - 1]?.s ?? 0));
    if (!st.past) for (const x of st.slots) {
      const c = bySlot.get(x.id), away = st.away(x.teacher_id, x.period);
      if (away && !c) q("INSERT INTO covers (school_id, day, period, slot_id, class_id, subject_id, absent_id, created_at) VALUES (?,?,?,?,?,?,?,?)").run(s.id, day, x.period, x.id, x.class_id, x.subject_id, x.teacher_id, iso());
      // المدرس رجع قبل بداية الحصة: العرض اللي لسه ماتوافقش عليه يتلغي، واللي وافق ياخد إشعار
      else if (!away && c && !started(x.period) && ['open', 'offered', 'accepted'].includes(c.status)) cancel(s, c, 'المدرس الأساسي رجع');
    }
    // البديل نفسه غاب أو أخد إذن: الحصة ترجع تدور على غيره
    if (!st.past) for (const c of rows) if (['offered', 'accepted'].includes(c.status) && live.has(c.slot_id) && !started(c.period) && st.away(c.teacher_id, c.period) && st.away(c.absent_id, c.period)) {
      const name = cover(s, c.id).teacher;
      reopen(s, c, c.teacher_id, 'away');
      tellManagers(s, c, 'البديل نفسه غاب', `${label(s, c.id)}: ${name} مش موجود`);
      next(s, c.id);
    }
    if (!st.past) for (const c of q("SELECT * FROM covers WHERE school_id = ? AND day = ? AND slot_id IS NULL AND status = 'accepted'").all(s.id, day)) if (st.away(c.teacher_id, c.period) && !started(c.period || 99)) {
      cancel(s, c, 'انت متسجل غايب أو في إجازة');
      tellManagers(s, cover(s, c.id), 'حصة إضافية محتاجة ميعاد جديد', `${label(s, c.id)}: ${cover(s, c.id).teacher} مش موجود`);
    }
    // الجدول أو التقويم اتغير بعد فتح الحصة
    if (!st.past) for (const c of rows) if (!live.has(c.slot_id) && !started(c.period) && ['open', 'offered', 'accepted'].includes(c.status)) cancel(s, c, 'الجدول اتغير');
    return st;
  }
  function cancel(s, c, why) {
    q("UPDATE covers SET status = 'cancelled' WHERE id = ?").run(c.id);
    if (c.teacher_id && c.status !== 'open') notify(s, c.teacher_id, 'الحصة الإضافية اتلغت', `${label(s, c.id)}: ${why}`, '#/', true);
  }
  const label = (s, id) => { const c = cover(s, id); return [c.period && `الحصة ${c.period}`, c.class, c.subject || c.title].filter(Boolean).join(' · '); };

  // ---------- ترتيب البدلاء ----------
  const counts = (s, from, to) => new Map(q(`SELECT teacher_id id, COUNT(*) n FROM covers WHERE school_id = ? AND day BETWEEN ? AND ? AND kind != 'merge' AND status IN ${ACTIVE} GROUP BY teacher_id`).all(s.id, from, to).map((r) => [r.id, r.n]));
  function busy(s, st, uid, p, exceptCover) {
    if (st.mine(uid).some((x) => x.period === p)) return 'عنده حصة في نفس الوقت';
    if (q(`SELECT 1 FROM covers WHERE teacher_id = ? AND day = ? AND period = ? AND status IN ${ACTIVE} AND id != ?`).get(uid, st.day, p, exceptCover || 0)) return 'واخد حصة إضافية في نفس الوقت';
    if (st.away(uid, p)) return 'غايب أو في إجازة';
    return null;
  }
  function candidates(s, c, st = dayState(s, c.day)) {
    const cfg = settings(s), w = weekStart(c.day), month = c.day.slice(0, 7);
    const week = counts(s, w, addDays(w, 6)), mon = counts(s, `${month}-01`, `${month}-31`), dayN = counts(s, c.day, c.day);
    const tried = new Map(q('SELECT * FROM offers WHERE cover_id = ?').all(c.id).map((o) => [o.user_id, o.state]));
    const same = new Set(q('SELECT user_id id FROM teaches WHERE subject_id = ?').all(c.subject_id || 0).map((r) => r.id));
    const wish = new Set(q('SELECT user_id id FROM wishes WHERE weekday = ? AND period = ?').all(weekday(c.day), c.period).map((r) => r.id));
    const list = [];
    for (const u of st.staff) {
      if (!u.active || !u.can_extra || u.id === c.absent_id || tried.has(u.id)) continue;
      if (c.section && c.section !== u.gender) continue;                       // مدارس البنات والبنين
      if (busy(s, st, u.id, c.period, c.id)) continue;
      if ((dayN.get(u.id) || 0) >= cfg.max_day || (week.get(u.id) || 0) >= cfg.max_week) continue;
      const own = st.mine(u.id).map((x) => x.period), n = mon.get(u.id) || 0, a = st.att.get(u.id);
      if (!own.length && u.arrive === 'first' && !a) continue;                 // مش جاي المدرسة النهارده أصلاً
      const why = [], run = [c.period - 2, c.period - 1, c.period + 1, c.period + 2].filter((p) => own.includes(p));
      let score = 100 - n * 8 - (dayN.get(u.id) || 0) * 12 - own.length * 2;
      if (same.has(u.id)) { score += 60; why.push('نفس المادة'); }
      const here = !st.isToday || a?.status === 'present';
      if (!here) { score -= 70; why.push('لسه ماوصلش'); }
      if (u.role === 'supervisor' && !own.length) { score -= 90; why.push('مشرف، لو مفيش غيره'); }
      if (own.length && u.arrive === 'first' && (c.period < own[0] || c.period > own.at(-1))) { score -= 25; why.push('هيستنى مخصوص'); }
      if (own.includes(c.period - 1) && own.includes(c.period + 1) && run.length > 2) { score -= 15; why.push('حصص ورا بعض'); }
      if (wish.has(u.id)) { score -= 45; why.push('طالب الوقت ده فاضي'); }
      why.push(n === 0 ? 'ماخدش إضافي الشهر ده' : n === 1 ? 'عنده حصة إضافية واحدة الشهر ده' : n === 2 ? 'عنده حصتين إضافي الشهر ده' : `عنده ${n} حصص إضافية الشهر ده`);
      list.push({ id: u.id, name: u.name, phone: u.phone, score, same: same.has(u.id), here, month: n, why });
    }
    return list.sort((a, b) => b.score - a.score || a.month - b.month || a.id - b.id);
  }

  // ---------- العرض والقبول ----------
  function started(s, c) { if (c.period == null) return c.day <= today(s); const n = local(s), p = schedule(s, c.day).periods[c.period - 1]; return c.day < n.day || (c.day === n.day && p && n.min >= p.s); }
  function ended(s, c) { if (c.period == null) return c.day < today(s); const n = local(s), p = schedule(s, c.day).periods[c.period - 1]; return c.day < n.day || (c.day === n.day && p && n.min >= p.e); }
  function offer(s, id, uid, { direct = false, byId = null } = {}) {
    const c = cover(s, id);
    if (!['open', 'offered'].includes(c.status)) throw bad(c.status === 'accepted' ? `${c.teacher} وافق على الحصة دي بالفعل` : 'الحصة دي اتقفلت');
    if (ended(s, c)) throw bad('ميعاد الحصة عدّى');
    const st = dayState(s, c.day), u = st.staff.find((x) => x.id === Number(uid) && x.active);
    if (!u) throw bad('اختار مدرس');
    const b = busy(s, st, u.id, c.period, c.id); if (b) throw bad(`${u.name}: ${b}`);
    if (!u.can_extra) throw bad(`${u.name}: معفي من الحصص الإضافية`);
    if (c.section && c.section !== u.gender) throw bad('الفصل ده قسم تاني (بنين أو بنات)');
    if (c.status === 'offered' && c.teacher_id !== u.id) { q("UPDATE offers SET state = 'moved' WHERE cover_id = ? AND user_id = ?").run(c.id, c.teacher_id); notify(s, c.teacher_id, 'العرض راح لمدرس تاني', label(s, c.id), '#/'); }
    const until = new Date(clock() + settings(s).offer_min * 60e3).toISOString();
    q("UPDATE covers SET teacher_id = ?, status = ?, expires_at = ?, approved_by = COALESCE(?, approved_by) WHERE id = ?").run(u.id, direct ? 'accepted' : 'offered', direct ? null : until, byId, c.id);
    q('INSERT INTO offers (cover_id, user_id, state, at) VALUES (?,?,?,?) ON CONFLICT (cover_id, user_id) DO UPDATE SET state = excluded.state, at = excluded.at').run(c.id, u.id, direct ? 'accepted' : 'offered', iso());
    notify(s, u.id, direct ? 'اتسجلت لك حصة إضافية' : 'حصة إضافية محتاجة ردك', label(s, c.id), '#/', true);
    return u;
  }
  const offerBest = (s, id) => { const c = cover(s, id), best = candidates(s, c).find((x) => x.here); return best ? { ...best, ...offer(s, id, best.id) } : null; };
  function reopen(s, c, uid, state, reason) {
    q('UPDATE offers SET state = ?, reason = ?, at = ? WHERE cover_id = ? AND user_id = ?').run(state, reason || null, iso(), c.id, uid);
    q("UPDATE covers SET status = 'open', teacher_id = NULL, expires_at = NULL WHERE id = ?").run(c.id);
  }
  // العرض اللي خلص وقته أو اترفض يروح للي بعده، ولو مفيش حد المدير ياخد إشعار
  function next(s, id) {
    const c = cover(s, id);
    if (started(s, c)) return null;
    const u = offerBest(s, id);
    if (!u) tellManagers(s, c, 'مفيش بديل متاح', `${label(s, id)}. ضم الفصل أو كلّم مدرس بنفسك.`);
    return u;
  }
  function tellManagers(s, c, title, body, link = '#/') {
    const ids = new Set(q("SELECT id FROM users WHERE school_id = ? AND active = 1 AND role IN ('principal','deputy')").all(s.id).map((r) => r.id));
    if (c?.supervisor_id) ids.add(c.supervisor_id);
    for (const i of ids) notify(s, i, title, body, link, true);
  }
  // دورة كل نص دقيقة: انتهاء العروض، والتوزيع التلقائي لو مفعّل
  function tick() {
    for (const s of q('SELECT * FROM schools').all()) {
      tx(() => {
        const day = today(s);
        sync(s, day);
        for (const c of q("SELECT * FROM covers WHERE school_id = ? AND status = 'offered' AND expires_at <= ?").all(s.id, iso())) { reopen(s, c, c.teacher_id, 'expired'); next(s, c.id); }
        if (settings(s).auto) for (const c of q("SELECT * FROM covers WHERE school_id = ? AND day = ? AND status = 'open' AND slot_id IS NOT NULL AND id NOT IN (SELECT cover_id FROM offers)").all(s.id, day)) if (!started(s, c)) offerBest(s, c.id);
      });
    }
  }
  function finish(s, id, byId) {
    const c = cover(s, id);
    if (c.status === 'done') return;
    if (!['accepted', 'missed'].includes(c.status)) throw bad('لازم المدرس يوافق على الحصة الأول');
    if (!started(s, c)) throw bad('الحصة لسه ما بدأتش');
    assertOpen(s, c.day);
    const u = q('SELECT rate FROM users WHERE id = ?').get(c.teacher_id);
    // السعر يتثبت وقت الحصة، فتغيير السعر بعدها ما يغيرش القديم
    q("UPDATE covers SET status = 'done', done_at = ?, done_by = ?, rate = ? WHERE id = ?").run(iso(), byId, c.rate ?? u.rate ?? settings(s).rate, c.id);
  }

  // ---------- المستحقات ----------
  const monthOf = (day) => day.slice(0, 7);
  const closed = (s, month) => q('SELECT * FROM months WHERE school_id = ? AND month = ?').get(s.id, month);
  function assertOpen(s, day) { if (closed(s, monthOf(day))) throw bad(`شهر ${monthOf(day)} اتقفل. سجّل تسوية في الشهر الحالي`); }
  function weekLoad(s, uid, w) { // عدد الحصص الأساسية في الأسبوع، من غير الإجازات الرسمية
    let n = 0;
    for (let i = 0; i < 7; i++) { const d = addDays(w, i), sch = schedule(s, d); if (!sch.off) n += slotsOn(s, d).filter((x) => x.teacher_id === uid && x.period <= sch.periods.length).length; }
    return n;
  }
  function payroll(s, month, onlyUser) {
    const cfg = settings(s), lock = closed(s, month), a = `${month}-01`, z = `${month}-31`;
    const rows = q(`${COVER} WHERE v.school_id = ? AND v.day BETWEEN ? AND ? AND v.status = 'done' ${onlyUser ? 'AND v.teacher_id = ?' : ''} ORDER BY v.day, v.period`)
      .all(...[s.id, cfg.pay_rule === 'above' && !lock ? weekStart(a) : a, cfg.pay_rule === 'above' && !lock ? addDays(z, 0) : z, ...(onlyUser ? [onlyUser] : [])]);
    const load = new Map(), nisab = new Map(q('SELECT id, nisab FROM users WHERE school_id = ?').all(s.id).map((u) => [u.id, u.nisab]));
    const lines = [];
    for (const c of rows) {
      let paid = !c.unpaid, note = c.unpaid ? 'من غير مقابل' : '';
      if (!lock && cfg.pay_rule === 'above' && paid) {
        const k = `${c.teacher_id}|${weekStart(c.day)}`;
        if (!load.has(k)) load.set(k, weekLoad(s, c.teacher_id, weekStart(c.day)));
        load.set(k, load.get(k) + 1);
        if (load.get(k) <= nisab.get(c.teacher_id)) { paid = false; note = 'ضمن النصاب'; }
      }
      const amount = lock ? c.amount ?? 0 : paid ? c.rate : 0;
      if (lock && !amount) note = note || 'ضمن النصاب';
      if (c.day >= a) lines.push({ id: c.id, user_id: c.teacher_id, teacher: c.teacher, day: c.day, period: c.period, class: c.class, subject: c.subject, title: c.title, kind: c.kind, absent: c.absent, amount, note, dispute: c.dispute, dispute_answer: c.dispute_answer });
    }
    const adj = q(`SELECT a.*, u.name teacher FROM adjustments a JOIN users u ON u.id = a.user_id WHERE a.school_id = ? AND a.month = ? ${onlyUser ? 'AND a.user_id = ?' : ''} ORDER BY a.id`).all(...[s.id, month, ...(onlyUser ? [onlyUser] : [])]);
    const people = new Map();
    const p = (id, name) => { if (!people.has(id)) people.set(id, { id, name, count: 0, extra: 0, adjust: 0, total: 0 }); return people.get(id); };
    for (const l of lines) { const x = p(l.user_id, l.teacher); x.count++; x.extra += l.amount; x.total += l.amount; }
    for (const x of adj) { const y = p(x.user_id, x.teacher); y.adjust += x.amount; y.total += x.amount; }
    const list = [...people.values()].sort((x, y) => y.total - x.total || y.count - x.count);
    return { month, closed: lock || null, lines, adjustments: adj, people: list, total: list.reduce((n, x) => n + x.total, 0), count: lines.length };
  }
  function closeMonth(s, month, byId) {
    if (closed(s, month)) throw bad('الشهر ده اتقفل قبل كده');
    if (month >= monthOf(today(s))) throw bad('الشهر لسه ما خلصش، اقفله أول يوم في الشهر الجديد');
    const open = q("SELECT COUNT(*) n FROM covers WHERE school_id = ? AND day BETWEEN ? AND ? AND status IN ('accepted','requested')").get(s.id, `${month}-01`, `${month}-31`).n;
    if (open) throw bad(`فيه ${open} حصص إضافية لسه ما اتأكدتش. أكدها أو الغيها الأول`);
    const r = payroll(s, month);
    for (const l of r.lines) q('UPDATE covers SET amount = ?, locked = ? WHERE id = ?').run(l.amount, month, l.id);
    q('INSERT INTO months (school_id, month, closed_at, closed_by, total) VALUES (?,?,?,?,?)').run(s.id, month, iso(), byId, r.total);
    return r;
  }

  return { settings, tz, local, today, iso, at, schedule, slotsOn, slotsRaw, coversOn, cover, dayState, sync, cancel, label, busy, candidates, offer, offerBest, reopen, next, tellManagers, tick, finish, started, ended, monthOf, assertOpen, closed, payroll, closeMonth, weekLoad, counts };
};
Object.assign(module.exports, { DEFAULTS, toMin, weekday, weekStart });
