// يوم الحضانة: الحضور، الاستلام، تسجيلات اليوم، الأكل، الدوا، البلاغات، وحضور الموظفات
module.exports = (ctx) => {
  const { app, q, tx, id, iso, clock, U, S, auth, own, audit, cfg, loc, tzOf, child, kids, guardians, roomsOf, staffSees, tellRole, tellParents, tellTeachers } = ctx;
  const { bad, HttpError, need, text, num, crypto } = U;
  const FLOOR = ['manager', 'reception', 'teacher'];
  const KINDS = { meal: ['all', 'most', 'some', 'none'], nap: ['start', 'done'], diaper: ['wet', 'dirty', 'dry', 'potty'], mood: ['happy', 'calm', 'tired', 'sad'], temp: null, milk: null, note: null, activity: null };
  const MEALS = ['breakfast', 'lunch', 'snack'];
  const today = (n) => loc(n).day;
  const att = (cid, d) => q('SELECT * FROM attendance WHERE child_id = ? AND day = ?').get(cid, d);

  // ---------- الوصول والغياب ----------
  app.post('/api/att/in', auth(...FLOOR), (req, res) => {
    const n = req.nursery, d = today(n), list = kids(req, req.body.ids), who = text(req.body.with, 60);
    const done = tx(() => list.filter((c) => {
      if (c.status !== 'active') throw bad(`${c.name} مش مقيد دلوقتي`);
      const a = att(c.id, d); if (a?.status === 'in') return false;
      q("INSERT INTO attendance (child_id, day, nursery_id, status, in_at, in_by, in_with) VALUES (?,?,?,'in',?,?,?) ON CONFLICT (child_id, day) DO UPDATE SET status = 'in', in_at = COALESCE(attendance.in_at, excluded.in_at), in_by = excluded.in_by, in_with = excluded.in_with, out_at = NULL, out_with = NULL, out_how = NULL, reason = ''").run(c.id, d, n.id, iso(), req.user.id, who);
      if (a?.status !== 'out') tellParents(c, `${c.name} في الحضانة`, { body: `الوصول ${loc(n).time}`, link: `#/day/${c.id}`, icon: 'log-in' }); return true;
    }));
    res.json({ done: done.length });
  });
  app.post('/api/att/absent', auth(...FLOOR), (req, res) => {
    const n = req.nursery, d = today(n), reason = text(req.body.reason, 120);
    tx(() => { for (const c of kids(req, req.body.ids)) { const a = att(c.id, d); if (a && a.status !== 'absent') throw bad(`${c.name} ${U.g(c, 'حضر', 'حضرت')} النهارده`); q("INSERT INTO attendance (child_id, day, nursery_id, status, reason, in_by) VALUES (?,?,?,'absent',?,?) ON CONFLICT (child_id, day) DO UPDATE SET reason = CASE WHEN excluded.reason = '' THEN attendance.reason ELSE excluded.reason END").run(c.id, d, n.id, reason, req.user.id); } });
    res.json({ ok: true });
  });
  app.post('/api/att/undo', auth(...FLOOR), (req, res) => {
    const c = child(req, req.body.id), d = today(req.nursery), a = att(c.id, d); if (!a) throw bad('مفيش حاجة تتراجع');
    if (a.status === 'out') q("UPDATE attendance SET status = 'in', out_at = NULL, out_by = NULL, out_with = NULL, out_how = NULL WHERE child_id = ? AND day = ?").run(c.id, d);
    else q('DELETE FROM attendance WHERE child_id = ? AND day = ?').run(c.id, d);
    audit(req, 'رجع في تسجيل حضور', c.name); res.json({ ok: true });
  });

  // ---------- الاستلام: الطفل ما يخرجش غير مع حد متوافق عليه ----------
  // كود من 4 أرقام لكل مستلم، بيتغير كل يوم
  const codeFor = (n, c, who) => String(parseInt(crypto.createHmac('sha256', n.secret).update(`${c.id}:${who}:${today(n)}`).digest('hex').slice(0, 8), 16) % 10000).padStart(4, '0');
  function pickers(n, c) {
    const d = today(n);
    return { ok: [...guardians(c.id).filter((g) => g.can_pickup).map((g) => ({ key: `g${g.id}`, name: g.name, relation: g.relation, phone: g.phone, photo: q('SELECT photo FROM users WHERE id = ?').get(g.id).photo })),
      ...q("SELECT * FROM persons WHERE child_id = ? AND status = 'approved' AND (only_day IS NULL OR only_day = ?)").all(c.id, d).map((p) => ({ key: `p${p.id}`, name: p.name, relation: p.relation, phone: p.phone, photo: p.photo, only_day: p.only_day }))],
      wait: q("SELECT id, name, relation, phone, photo, only_day FROM persons WHERE child_id = ? AND status = 'pending'").all(c.id),
      no: [...q("SELECT name, relation, note FROM persons WHERE child_id = ? AND status = 'blocked'").all(c.id), ...guardians(c.id).filter((g) => !g.can_pickup).map((g) => ({ name: g.name, relation: g.relation, note: '' }))] };
  }
  app.get('/api/gate', auth(...FLOOR), (req, res) => {
    const n = req.nursery, d = today(n);
    const list = q("SELECT c.id, c.name, c.gender, c.photo, c.room_id, r.name room, r.pic, r.color, a.status st, a.in_at, a.out_at, a.out_with, a.reason, a.eta, a.eta_who FROM children c LEFT JOIN rooms r ON r.id = c.room_id LEFT JOIN attendance a ON a.child_id = c.id AND a.day = ? WHERE c.nursery_id = ? AND c.status = 'active' ORDER BY c.name").all(d, n.id).filter((c) => staffSees(req.user, c));
    res.json({ list, inside: ctx.inside(n), close: cfg(n).close, need_code: !!cfg(n).need_code, wait: req.user.role === 'manager' ? q("SELECT p.*, c.name child, u.name who FROM persons p JOIN children c ON c.id = p.child_id JOIN users u ON u.id = p.by_id WHERE p.nursery_id = ? AND p.status = 'pending' ORDER BY p.id").all(n.id) : [] });
  });
  app.get('/api/gate/:id', auth(...FLOOR), (req, res) => { const c = child(req, req.params.id); res.json({ child: { id: c.id, name: c.name, photo: c.photo }, ...pickers(req.nursery, c), att: att(c.id, today(req.nursery)) || null }); });
  app.post('/api/att/out', auth(...FLOOR), (req, res) => {
    const n = req.nursery, d = today(n), c = child(req, req.body.id), a = att(c.id, d);
    if (a?.status !== 'in') throw bad(`${c.name} مش متسجل جوه الحضانة`);
    const code = U.digits(req.body.code), list = pickers(n, c).ok;
    let p = req.body.who && list.find((x) => x.key === req.body.who), how = 'photo';
    if (code) { throttleCode(req, c.id); const m = list.filter((x) => codeFor(n, c, x.key) === code && (!p || p.key === x.key)); if (!m.length) throw bad('الكود ده مش صح النهارده'); p = p || m[0]; how = 'code'; }
    if (!p) throw new HttpError(403, 'الشخص ده مش في قايمة المسموح لهم');
    if (cfg(n).need_code && how !== 'code') throw bad('اكتب كود الاستلام');
    q("UPDATE attendance SET status = 'out', out_at = ?, out_by = ?, out_with = ?, out_how = ?, eta = NULL WHERE child_id = ? AND day = ?").run(iso(), req.user.id, p.name, how, c.id, d);
    q("UPDATE logs SET end_at = ?, value = 'done' WHERE child_id = ? AND kind = 'nap' AND value = 'start'").run(iso(), c.id);
    tellParents(c, `${c.name} ${U.g(c, 'خرج', 'خرجت')} مع ${p.name}`, { body: `الساعة ${loc(n).time}`, link: `#/day/${c.id}`, icon: 'log-out', urgent: true });
    audit(req, 'سلّم طفل', `${c.name} لـ ${p.name} (${how})`); res.json({ ok: true, with: p.name });
  });
  const throttleCode = (req, cid) => ctx.throttle(`code:${req.user.id}:${cid}`, 8);
  app.get('/api/p/codes/:id', auth(), (req, res) => { const c = child(req, req.params.id, { parent: true, staff: false }), n = req.nursery; res.json({ day: today(n), list: pickers(n, c).ok.map((p) => ({ name: p.name, relation: p.relation, photo: p.photo, only_day: p.only_day, code: codeFor(n, c, p.key), me: p.key === `g${req.user.id}` })), wait: pickers(n, c).wait }); });
  app.post('/api/p/coming/:id', auth(), (req, res) => {
    const c = child(req, req.params.id, { parent: true, staff: false }), n = req.nursery, mins = num(req.body.mins, { min: 1, max: 120, int: true, name: 'الوقت' }), a = att(c.id, today(n));
    if (a?.status !== 'in') throw bad(`${c.name} مش في الحضانة دلوقتي`);
    if (!req.g.can_pickup) throw bad('اسمك مش في قايمة الاستلام');
    q('UPDATE attendance SET eta = ?, eta_who = ? WHERE child_id = ? AND day = ?').run(new Date(clock() + mins * 60e3).toISOString(), req.user.name, c.id, a.day);
    const o = { body: `هيوصل بعد ${mins} دقيقة`, link: '#/gate', icon: 'car', urgent: true };
    tellTeachers(c, `${req.user.name} في الطريق لاستلام ${c.name}`, o); tellRole(n.id, ['reception'], `${req.user.name} في الطريق لاستلام ${c.name}`, o); res.json({ ok: true });
  });
  app.post('/api/p/absent/:id', auth(), (req, res) => {
    const c = child(req, req.params.id, { parent: true, staff: false }), n = req.nursery, d = U.day(req.body.day) || today(n), t = today(n), to = U.day(req.body.to) || d;
    if (d < t || to < d || to > U.addDays(t, 60)) throw bad('الأيام غير صحيحة');
    const reason = need(req.body.reason, 'اكتب السبب', 120);
    tx(() => { for (let x = d; x <= to; x = U.addDays(x, 1)) { if (U.countryOf(n.country).weekend.includes(U.weekday(x))) continue; const a = att(c.id, x); if (a && a.status !== 'absent') throw bad(`${c.name} ${U.g(c, 'حضر', 'حضرت')} النهارده`); q("INSERT INTO attendance (child_id, day, nursery_id, status, reason, in_by) VALUES (?,?,?,'absent',?,?) ON CONFLICT (child_id, day) DO UPDATE SET reason = excluded.reason").run(c.id, x, n.id, reason, req.user.id); } });
    tellTeachers(c, `${c.name} ${U.g(c, 'مش هيحضر', 'مش هتحضر')}`, { body: `${d}${to !== d ? ` إلى ${to}` : ''}: ${reason}`, link: '#/room', icon: 'calendar-x' }); res.json({ ok: true });
  });

  // ---------- تسجيلات اليوم ----------
  function whenOf(n, t) { if (!t) return iso(); if (!U.isTime(t)) throw bad('الوقت غير صحيح'); const x = U.instant(today(n), t, tzOf(n)); if (Date.parse(x) > clock() + 60e3) throw bad('الوقت ده لسه ما جاش'); return x; }
  app.post('/api/logs', auth(...FLOOR), (req, res) => {
    const n = req.nursery, b = req.body, d = today(n), kind = U.pick(b.kind, Object.keys(KINDS)), list = kids(req, b.ids), at = whenOf(n, b.time), note = text(b.note, 300); let value = text(b.value, 40);
    if (KINDS[kind]) U.pick(value, KINDS[kind]);
    if (kind === 'temp') value = String(num(b.value, { min: 34, max: 43, name: 'درجة الحرارة' }));
    if (kind === 'milk') value = String(num(b.value, { min: 10, max: 500, name: 'الكمية' }));
    if (['note', 'activity'].includes(kind)) need(note, 'اكتب حصل إيه');
    if (kind === 'meal') { const meal = U.pick(b.meal, MEALS, 'اختار الوجبة'); value = `${meal}:${value}`; }
    const skipped = [];
    tx(() => { for (const c of list) {
      if (att(c.id, d)?.status !== 'in') { skipped.push(c.name); continue; }
      if (kind === 'nap') {
        const open = q("SELECT id FROM logs WHERE child_id = ? AND day = ? AND kind = 'nap' AND value = 'start'").get(c.id, d);
        if (value === 'done') { if (open) q("UPDATE logs SET end_at = ?, value = 'done' WHERE id = ?").run(at, open.id); else skipped.push(c.name); continue; }
        if (open) { skipped.push(c.name); continue; }
      }
      if (kind === 'meal') q("DELETE FROM logs WHERE child_id = ? AND day = ? AND kind = 'meal' AND value LIKE ?").run(c.id, d, `${value.split(':')[0]}:%`);
      q('INSERT INTO logs (nursery_id, child_id, day, at, kind, value, note, by_id) VALUES (?,?,?,?,?,?,?,?)').run(n.id, c.id, d, at, kind, value, note, req.user.id);
      if (kind === 'temp' && Number(value) >= cfg(n).fever) { tellParents(c, `حرارة ${c.name} ${value}`, { body: note || 'اتقاست دلوقتي في الحضانة', link: `#/day/${c.id}`, icon: 'thermometer', urgent: true }); tellRole(n.id, ['manager'], `حرارة ${c.name} ${value}`, { link: `#/child/${c.id}`, icon: 'thermometer', urgent: true }); }
      if (kind === 'note') tellParents(c, `ملاحظة من الحضانة عن ${c.name}`, { body: note, link: `#/day/${c.id}`, icon: 'message-circle' });
    } });
    if (skipped.length === list.length) throw bad(kind === 'nap' ? 'مفيش تغيير: راجع مين نايم دلوقتي' : 'الأطفال دول مش متسجلين حضور');
    res.json({ done: list.length - skipped.length, skipped });
  });
  app.post('/api/logs/:id/remove', auth(...FLOOR), (req, res) => {
    const l = own(req, 'logs', req.params.id); child(req, l.child_id);
    if (l.day !== today(req.nursery) && req.user.role !== 'manager') throw bad('تسجيلات الأيام اللي فاتت ما بتتمسحش'); q('DELETE FROM logs WHERE id = ?').run(l.id); audit(req, 'مسح تسجيل', `${l.kind} ${l.value}`); res.json({ ok: true });
  });
  // خط يوم الطفل: كل اللي حصل بالترتيب
  function timeline(n, c, d) {
    const out = [], a = att(c.id, d);
    if (a?.in_at) out.push({ k: 'in', at: a.in_at, note: a.in_with || '' });
    if (a?.out_at) out.push({ k: 'out', at: a.out_at, note: a.out_with || '' });
    for (const l of q('SELECT l.*, u.name who FROM logs l JOIN users u ON u.id = l.by_id WHERE l.child_id = ? AND l.day = ?').all(c.id, d)) out.push({ k: l.kind, id: l.id, at: l.at, end: l.end_at, value: l.value, note: l.note, who: l.who });
    for (const g of q('SELECT g.at, g.time, m.name, m.dose, u.name who FROM med_given g JOIN meds m ON m.id = g.med_id JOIN users u ON u.id = g.by_id WHERE m.child_id = ? AND g.day = ?').all(c.id, d)) out.push({ k: 'med', at: g.at, value: g.name, note: g.dose, who: g.who });
    for (const i of q('SELECT i.*, u.name who FROM incidents i JOIN users u ON u.id = i.by_id WHERE i.child_id = ?').all(c.id).filter((i) => U.local(Date.parse(i.at), tzOf(n)).day === d)) out.push({ k: 'incident', id: i.id, at: i.at, value: i.what, note: i.action, seen: i.seen_at, who: i.who });
    for (const p of q("SELECT p.id, p.title, p.body, p.at, u.name who, (SELECT COUNT(*) FROM likes WHERE post_id = p.id) likes FROM posts p JOIN post_kids k ON k.post_id = p.id JOIN users u ON u.id = p.by_id WHERE k.child_id = ? AND p.status = 'live'").all(c.id).filter((p) => U.local(Date.parse(p.at), tzOf(n)).day === d)) out.push({ k: 'post', id: p.id, at: p.at, value: p.title, note: p.body, who: p.who, likes: p.likes, photos: q("SELECT id FROM files WHERE kind = 'post' AND ref = ?").all(p.id).map((f) => f.id) });
    for (const s of q('SELECT s.*, u.name who FROM stars s LEFT JOIN users u ON u.id = s.by_id WHERE s.child_id = ?').all(c.id).filter((s) => U.local(Date.parse(s.at), tzOf(n)).day === d)) out.push({ k: 'star', at: s.at, value: String(s.n), note: s.why, who: s.who });
    return out.sort((x, y) => x.at.localeCompare(y.at));
  }
  app.get('/api/day/:id', auth(), (req, res) => { const c = child(req, req.params.id, { parent: true }), d = U.day(req.query.day) || today(req.nursery); res.json({ day: d, att: att(c.id, d) || null, list: timeline(req.nursery, c, d) }); });
  // حالة أطفال الفصل على شاشة المدرسة
  app.get('/api/room/:id', auth(...FLOOR), (req, res) => {
    const n = req.nursery, d = today(n), r = own(req, 'rooms', req.params.id); if (req.user.role === 'teacher' && !roomsOf(req.user).includes(r.id)) throw new HttpError(404, 'الفصل: مش موجود');
    const v = ctx.roomView(n, r), menu = menuOf(n, d);
    for (const k of v.kids) { const l = q('SELECT id, kind, value, at, end_at FROM logs WHERE child_id = ? AND day = ? ORDER BY at, id').all(k.id, d), last = (x) => l.filter((y) => y.kind === x).at(-1); k.nap = last('nap')?.value === 'start'; k.meals = Object.fromEntries(l.filter((x) => x.kind === 'meal').map((x) => x.value.split(':'))); k.mood = last('mood')?.value; k.temp = last('temp')?.value; k.diaper = l.filter((x) => x.kind === 'diaper').length; k.slept = l.some((x) => x.kind === 'nap'); }
    res.json({ ...v, menu, clash: clashes(n, d, v.kids.filter((k) => k.st === 'in')), meds: medsDue(req, d).filter((m) => v.kids.some((k) => k.id === m.child_id)) });
  });

  // ---------- الأكل والحساسية ----------
  const menuOf = (n, d) => q('SELECT meal, body, allergens FROM menu WHERE nursery_id = ? AND day = ?').all(n.id, d).map((m) => ({ ...m, allergens: JSON.parse(m.allergens) }));
  function clashes(n, d, list) { const m = menuOf(n, d); return list.flatMap((k) => m.flatMap((x) => { const hit = x.allergens.filter((a) => (typeof k.allergies === 'string' ? JSON.parse(k.allergies) : k.allergies).includes(a)); return hit.length ? [{ id: k.id, name: k.name, gender: k.gender, room: k.room, meal: x.meal, body: x.body, hit }] : []; })); }
  app.get('/api/menu', auth(), (req, res) => {
    const n = req.nursery, from = ctx.weekOf(U.day(req.query.week) || today(n)), days = Array.from({ length: 7 }, (_, i) => U.addDays(from, i)).filter((d) => !U.countryOf(n.country).weekend.includes(U.weekday(d)));
    const active = req.user.role === 'parent' ? [] : q("SELECT c.id, c.name, c.allergies, r.name room, c.room_id FROM children c LEFT JOIN rooms r ON r.id = c.room_id WHERE c.nursery_id = ? AND c.status = 'active' AND c.allergies != '[]'").all(n.id).filter((c) => staffSees(req.user, c));
    res.json({ week: from, days: days.map((d) => ({ day: d, meals: Object.fromEntries(menuOf(n, d).map((m) => [m.meal, m])), clash: clashes(n, d, active) })), allergic: active.map((c) => ({ ...c, allergies: JSON.parse(c.allergies) })) });
  });
  app.post('/api/menu', auth('manager'), (req, res) => {
    const n = req.nursery, b = req.body, d = U.day(b.day); if (!d) throw bad('اختار اليوم'); const meal = U.pick(b.meal, MEALS), body = text(b.body, 160);
    if (!body) q('DELETE FROM menu WHERE nursery_id = ? AND day = ? AND meal = ?').run(n.id, d, meal);
    else q('INSERT INTO menu (nursery_id, day, meal, body, allergens) VALUES (?,?,?,?,?) ON CONFLICT (nursery_id, day, meal) DO UPDATE SET body = excluded.body, allergens = excluded.allergens').run(n.id, d, meal, body, JSON.stringify([].concat(b.allergens || []).filter((a) => Object.hasOwn(S.ALLERGENS, a))));
    res.json({ ok: true });
  });
  app.post('/api/menu/copy', auth('manager'), (req, res) => { // نسخ قايمة الأسبوع للأسبوع اللي بعده
    const n = req.nursery, w = ctx.weekOf(U.day(req.body.week) || today(n)); let k = 0;
    tx(() => { for (let i = 0; i < 7; i++) for (const m of q('SELECT * FROM menu WHERE nursery_id = ? AND day = ?').all(n.id, U.addDays(w, i))) { q('INSERT OR IGNORE INTO menu (nursery_id, day, meal, body, allergens) VALUES (?,?,?,?,?)').run(n.id, U.addDays(w, i + 7), m.meal, m.body, m.allergens); k++; } });
    if (!k) throw bad('الأسبوع ده فاضي'); res.json({ ok: true });
  });

  // ---------- الدوا ----------
  function medsDue(req, d) {
    const n = req.nursery;
    return q("SELECT m.*, c.name child, c.room_id, r.name room FROM meds m JOIN children c ON c.id = m.child_id LEFT JOIN rooms r ON r.id = c.room_id JOIN attendance a ON a.child_id = c.id AND a.day = ? WHERE m.nursery_id = ? AND m.status = 'approved' AND m.from_day <= ? AND m.to_day >= ? AND a.status = 'in'").all(d, n.id, d, d).filter((m) => staffSees(req.user, m))
      .flatMap((m) => JSON.parse(m.times).map((t) => ({ id: m.id, child_id: m.child_id, child: m.child, room: m.room, name: m.name, dose: m.dose, note: m.note, time: t, given: q('SELECT at FROM med_given WHERE med_id = ? AND day = ? AND time = ?').get(m.id, d, t)?.at || null, late: U.toMin(t) + 15 < loc(n).min }))).sort((a, b) => a.time.localeCompare(b.time));
  }
  app.get('/api/care', auth(...FLOOR), (req, res) => {
    const n = req.nursery, d = today(n), all = q("SELECT c.id, c.name, c.allergies, c.health, c.room_id, r.name room FROM children c LEFT JOIN rooms r ON r.id = c.room_id WHERE c.nursery_id = ? AND c.status = 'active' ORDER BY c.name").all(n.id).filter((c) => staffSees(req.user, c)), see = new Set(all.map((c) => c.id));
    res.json({ due: medsDue(req, d), wait: q("SELECT m.*, c.name child, u.name who FROM meds m JOIN children c ON c.id = m.child_id JOIN users u ON u.id = m.by_id WHERE m.nursery_id = ? AND m.status = 'pending' ORDER BY m.id").all(n.id).filter((m) => see.has(m.child_id)).map((m) => ({ ...m, times: JSON.parse(m.times) })),
      hot: q("SELECT l.child_id id, c.name, c.gender, l.value, l.at, r.name room FROM logs l JOIN children c ON c.id = l.child_id LEFT JOIN rooms r ON r.id = c.room_id WHERE l.nursery_id = ? AND l.day = ? AND l.kind = 'temp' AND CAST(l.value AS REAL) >= ? ORDER BY l.at DESC").all(n.id, d, cfg(n).fever).filter((x) => see.has(x.id)),
      incidents: q('SELECT i.*, c.name child, u.name who FROM incidents i JOIN children c ON c.id = i.child_id JOIN users u ON u.id = i.by_id WHERE i.nursery_id = ? ORDER BY i.id DESC LIMIT 30').all(n.id).filter((x) => see.has(x.child_id)),
      allergic: all.filter((c) => c.allergies !== '[]' || c.health).map((c) => ({ ...c, allergies: JSON.parse(c.allergies) })) });
  });
  app.post('/api/children/:id/med', auth(), (req, res) => {
    const c = child(req, req.params.id, { parent: true }), b = req.body, from = U.day(b.from_day) || today(req.nursery), to = U.day(b.to_day) || from, times = [...new Set(String(b.times || '').split(/[\s,،]+/).filter(Boolean))].sort();
    if (!times.length || !times.every(U.isTime) || times.length > 6) throw bad('اكتب المواعيد زي 10:00 و14:00'); if (to < from) throw bad('تاريخ النهاية قبل البداية');
    if (!req.g) throw new HttpError(403, 'ولي الأمر هو اللي بيطلب الدوا من حسابه');
    const mid = id(q('INSERT INTO meds (nursery_id, child_id, name, dose, times, from_day, to_day, note, by_id, at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(c.nursery_id, c.id, need(b.name, 'اكتب اسم الدوا', 80), need(b.dose, 'اكتب الجرعة', 80), JSON.stringify(times), from, to, text(b.note, 200), req.user.id, iso()));
    tellRole(c.nursery_id, ['manager'], `طلب دوا لـ ${c.name}`, { body: text(b.name, 80), link: '#/care', icon: 'pill' }); res.json({ id: mid });
  });
  app.post('/api/meds/:id', auth(), (req, res) => {
    const m = own(req, 'meds', req.params.id), c = child(req, m.child_id, { parent: true }), b = req.body, n = req.nursery;
    if (b.give) {
      if (req.user.role === 'parent') throw new HttpError(403, 'مش من صلاحياتك'); const t = U.pick(b.give, JSON.parse(m.times)), d = today(n); if (m.status !== 'approved' || m.from_day > d || m.to_day < d) throw bad('الدوا ده مش سارى النهارده');
      if (att(c.id, d)?.status !== 'in') throw bad(`${c.name} مش في الحضانة دلوقتي`);
      const r = q('INSERT OR IGNORE INTO med_given (med_id, day, time, at, by_id) VALUES (?,?,?,?,?)').run(m.id, d, t, iso(), req.user.id); if (!r.changes) throw new HttpError(409, 'الجرعة دي اتاخدت قبل كده');
      tellParents(c, `${c.name} ${U.g(c, 'أخد', 'أخدت')} ${m.name}`, { body: `${m.dose}، الساعة ${loc(n).time}`, link: `#/day/${c.id}`, icon: 'pill' });
    } else {
      const s = U.pick(b.status, ['approved', 'rejected', 'stopped']); if (s === 'stopped' ? !(req.g || req.user.role === 'manager') : req.user.role !== 'manager') throw new HttpError(403, 'المديرة هي اللي بتوافق');
      q('UPDATE meds SET status = ?, decided_by = ? WHERE id = ?').run(s, req.user.id, m.id); if (s !== 'stopped') ctx.notify(n.id, m.by_id, s === 'approved' ? `هندي ${c.name} ${m.name} في ميعاده` : `طلب الدوا لـ ${c.name} ما اتوافقش عليه`, { icon: 'pill', link: `#/kid/${c.id}`, child: c.id });
    }
    audit(req, 'دوا', `${c.name}: ${m.name}`); res.json({ ok: true });
  });

  // ---------- البلاغات ----------
  app.post('/api/incidents', auth(...FLOOR), (req, res) => {
    const c = child(req, req.body.id), b = req.body, n = req.nursery;
    const i = id(q('INSERT INTO incidents (nursery_id, child_id, at, place, what, action, by_id) VALUES (?,?,?,?,?,?,?)').run(n.id, c.id, whenOf(n, b.time), text(b.place, 60), need(b.what, 'اكتب حصل إيه', 400), need(b.action, 'اكتب اتعمل إيه', 400), req.user.id));
    tellParents(c, `بلاغ عن ${c.name}`, { body: text(b.what, 200), link: `#/day/${c.id}`, icon: 'bandage', urgent: true }); tellRole(n.id, ['manager'], `بلاغ عن ${c.name}`, { body: text(b.what, 200), link: '#/care', icon: 'bandage', urgent: true }); audit(req, 'كتب بلاغ', c.name); res.json({ id: i });
  });
  app.post('/api/incidents/:id/seen', auth(), (req, res) => { const i = own(req, 'incidents', req.params.id); child(req, i.child_id, { parent: true, staff: false }); q('UPDATE incidents SET seen_at = COALESCE(seen_at, ?), seen_by = COALESCE(seen_by, ?) WHERE id = ?').run(iso(), req.user.id, i.id); res.json({ ok: true }); });

  // ---------- حضور الموظفات ----------
  app.post('/api/staff/clock', auth('teacher', 'reception', 'accountant', 'manager'), (req, res) => {
    const n = req.nursery, d = today(n), u = req.body.id && req.user.role === 'manager' ? own(req, 'users', req.body.id) : req.user, s = q('SELECT * FROM staff_days WHERE user_id = ? AND day = ?').get(u.id, d), to = req.body.status;
    if (u.role === 'parent') throw bad('ده ولي أمر');
    if (['absent', 'leave'].includes(to)) { if (req.user.role !== 'manager') throw new HttpError(403, 'مش من صلاحياتك'); q('INSERT INTO staff_days (user_id, day, nursery_id, status, note) VALUES (?,?,?,?,?) ON CONFLICT (user_id, day) DO UPDATE SET status = excluded.status, note = excluded.note, in_at = NULL, out_at = NULL').run(u.id, d, n.id, to, text(req.body.note, 120)); }
    else if (!s || s.status !== 'in') q("INSERT INTO staff_days (user_id, day, nursery_id, status, in_at) VALUES (?,?,?,'in',?) ON CONFLICT (user_id, day) DO UPDATE SET status = 'in', in_at = excluded.in_at, out_at = NULL, note = ''").run(u.id, d, n.id, iso());
    else q('UPDATE staff_days SET out_at = ? WHERE user_id = ? AND day = ?').run(s.out_at ? null : iso(), u.id, d);
    res.json(q('SELECT * FROM staff_days WHERE user_id = ? AND day = ?').get(u.id, d));
  });
  app.get('/api/staff/me', auth(), (req, res) => { const n = req.nursery; res.json({ today: q('SELECT * FROM staff_days WHERE user_id = ? AND day = ?').get(req.user.id, today(n)) || null, month: q('SELECT day, status, in_at, out_at, note FROM staff_days WHERE user_id = ? AND substr(day,1,7) = ? ORDER BY day DESC').all(req.user.id, loc(n).month) }); });

  // ميعاد دوا فات من غير ما يتسجل: تنبيه مرة واحدة للمدرسة والمديرة
  ctx.ticks.push((n) => { const l = loc(n);
    for (const m of q("SELECT m.*, c.name child, c.room_id FROM meds m JOIN children c ON c.id = m.child_id JOIN attendance a ON a.child_id = c.id AND a.day = ? WHERE m.nursery_id = ? AND m.status = 'approved' AND m.from_day <= ? AND m.to_day >= ? AND a.status = 'in'").all(l.day, n.id, l.day, l.day)) for (const t of JSON.parse(m.times)) {
      if (U.toMin(t) > l.min || q('SELECT 1 FROM med_given WHERE med_id = ? AND day = ? AND time = ?').get(m.id, l.day, t)) continue; const late = U.toMin(t) + 15 <= l.min, k = `med:${m.id}:${l.day}:${t}:${late ? 1 : 0}`; if (q('SELECT 1 FROM kv WHERE k = ?').get(k)) continue; q('INSERT INTO kv (k, v) VALUES (?, ?)').run(k, iso());
      const o = { body: `${m.name}، ${m.dose}، ميعاده ${t}`, link: '#/care', icon: 'pill', urgent: true }; ctx.tellTeachers({ id: m.child_id, nursery_id: n.id, room_id: m.room_id }, late ? `دوا ${m.child} اتأخر` : `ميعاد دوا ${m.child}`, o); if (late) tellRole(n.id, ['manager'], `دوا ${m.child} اتأخر`, o);
    } });
  Object.assign(ctx, { medsDue, clashes, menuOf, timeline, att });
};
