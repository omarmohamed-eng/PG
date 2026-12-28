// الفصول، الأطفال، أولياء الأمور، المستلمين، الموظفات، وطلبات التقديم
module.exports = (ctx) => {
  const { app, q, tx, id, iso, U, S, auth, own, audit, cfg, loc, child, guardians, teachersOf, roomsOf, staffSees, tellRole, tellParents, tellTeachers, notify, claim, invite, siblings } = ctx;
  const { bad, HttpError, need, text, num } = U;
  const COLORS = ['violet', 'yellow', 'green', 'blue', 'coral', 'teal'], REL = ['mother', 'father', 'grandma', 'grandpa', 'uncle', 'aunt', 'driver', 'other'];
  const DOCS = ['birth', 'vaccines', 'ids', 'photos', 'contract'];
  const today = (n) => loc(n).day;

  // ---------- الفصول ----------
  ctx.inside = (n) => { const d = today(n), r = q("SELECT COUNT(*) n, SUM(a.status = 'in') i, SUM(a.status = 'out') o, SUM(a.status = 'absent') x FROM children c LEFT JOIN attendance a ON a.child_id = c.id AND a.day = ? WHERE c.nursery_id = ? AND c.status = 'active'").get(d, n.id); return { total: r.n, in: r.i || 0, out: r.o || 0, absent: r.x || 0, rooms: q('SELECT COUNT(*) n FROM rooms WHERE nursery_id = ? AND active = 1').get(n.id).n, teachers: q("SELECT COUNT(*) n FROM users WHERE nursery_id = ? AND role = 'teacher' AND active = 1").get(n.id).n }; };
  function roomView(n, r) {
    const d = today(n), wk = weekOf(d), kids = q("SELECT c.id, c.name, c.photo, c.gender, c.birth, c.allergies, c.group_ok, c.photo_ok, a.status st, a.in_at, a.out_at, a.reason, a.eta, a.eta_who FROM children c LEFT JOIN attendance a ON a.child_id = c.id AND a.day = ? WHERE c.room_id = ? AND c.status = 'active' ORDER BY c.name").all(d, r.id).map((k) => ({ ...k, allergies: JSON.parse(k.allergies) }));
    const staff = q('SELECT u.id, u.name, u.photo, s.lead, d.status st, d.out_at FROM room_staff s JOIN users u ON u.id = s.user_id LEFT JOIN staff_days d ON d.user_id = u.id AND d.day = ? WHERE s.room_id = ? AND u.active = 1 ORDER BY s.lead DESC, u.id').all(d, r.id);
    const inn = kids.filter((k) => k.st === 'in').length, here = staff.filter((s) => s.st === 'in' && !s.out_at).length;
    return { ...r, kids, staff, in: inn, here, short: !!r.ratio && inn > here * r.ratio, plan: q('SELECT * FROM weeks WHERE room_id = ? AND week = ?').get(r.id, wk) || null };
  }
  const weekOf = (d) => U.addDays(d, -U.weekday(d)); // الأسبوع بيبدأ الأحد
  app.get('/api/rooms', auth('manager', 'reception', 'teacher'), (req, res) => {
    const n = req.nursery, mine = req.user.role === 'teacher' ? roomsOf(req.user) : null;
    res.json({ list: q('SELECT * FROM rooms WHERE nursery_id = ? AND active = 1 ORDER BY id').all(n.id).filter((r) => !mine || mine.includes(r.id)).map((r) => roomView(n, r)), inside: ctx.inside(n), noroom: mine ? [] : q("SELECT id, name FROM children WHERE nursery_id = ? AND status = 'active' AND room_id IS NULL").all(n.id) });
  });
  app.post('/api/rooms', auth('manager'), (req, res) => {
    const n = req.nursery, b = req.body, v = [need(b.name, 'اكتب اسم الفصل', 40), /^[a-z0-9-]{2,40}$/.test(b.pic || '') ? b.pic : 'honeybee', COLORS.includes(b.color) ? b.color : 'violet', num(b.capacity || 14, { min: 1, max: 60, int: true, name: 'عدد الأماكن' }), b.ratio ? num(b.ratio, { min: 1, max: 40, int: true, name: 'عدد الأطفال لكل مدرسة' }) : null, b.age_from ? num(b.age_from, { max: 84, int: true, name: 'السن' }) : null, b.age_to ? num(b.age_to, { max: 96, int: true, name: 'السن' }) : null];
    const rid = tx(() => {
      let r = b.id && own(req, 'rooms', b.id).id;
      if (r) q('UPDATE rooms SET name = ?, pic = ?, color = ?, capacity = ?, ratio = ?, age_from = ?, age_to = ? WHERE id = ?').run(...v, r);
      else r = id(q('INSERT INTO rooms (name, pic, color, capacity, ratio, age_from, age_to, nursery_id) VALUES (?,?,?,?,?,?,?,?)').run(...v, n.id));
      if (Array.isArray(b.staff)) { q('DELETE FROM room_staff WHERE room_id = ?').run(r); b.staff.forEach((u, i) => { const t = own(req, 'users', u); if (t.role !== 'teacher') throw bad('اختار مدرسات بس'); q('INSERT OR IGNORE INTO room_staff (room_id, user_id, lead) VALUES (?,?,?)').run(r, t.id, i ? 0 : 1); }); }
      return r;
    });
    audit(req, b.id ? 'عدّل فصل' : 'أضاف فصل', v[0]); res.json({ id: rid });
  });
  app.post('/api/rooms/:id/close', auth('manager'), (req, res) => {
    const r = own(req, 'rooms', req.params.id); if (q("SELECT 1 FROM children WHERE room_id = ? AND status = 'active'").get(r.id)) throw bad('انقل الأطفال لفصل تاني الأول');
    q('UPDATE rooms SET active = 0, name = name || ? WHERE id = ?').run(` (${r.id})`, r.id); audit(req, 'قفل فصل', r.name); res.json({ ok: true });
  });

  // ---------- الأطفال ----------
  app.get('/api/children', auth('manager', 'reception', 'teacher', 'accountant'), (req, res) => {
    const n = req.nursery, d = today(n), st = ['active', 'paused', 'left'].includes(req.query.status) ? req.query.status : 'active';
    const all = q('SELECT c.id, c.name, c.gender, c.birth, c.photo, c.room_id, c.status, c.allergies, c.joined, r.name room, a.status st FROM children c LEFT JOIN rooms r ON r.id = c.room_id LEFT JOIN attendance a ON a.child_id = c.id AND a.day = ? WHERE c.nursery_id = ? AND c.status = ? ORDER BY c.name').all(d, n.id, st);
    const acc = req.user.role === 'accountant';
    res.json({ list: all.filter((c) => acc || staffSees(req.user, c)).map((c) => ({ ...c, age: U.ageMonths(c.birth, d), allergies: acc ? [] : JSON.parse(c.allergies), parent: guardians(c.id)[0] || null })) });
  });
  const HEALTH = (b) => ({ allergies: JSON.stringify([].concat(b.allergies || []).filter((a) => Object.hasOwn(S.ALLERGENS, a))), health: text(b.health, 600), blood: text(b.blood, 6), doctor: text(b.doctor, 120), food: text(b.food, 300) });
  app.post('/api/children', auth('manager', 'reception'), (req, res) => {
    const n = req.nursery, b = req.body, name = need(b.name, 'اكتب اسم الطفل', 80), birth = U.day(b.birth), room = b.room_id ? own(req, 'rooms', b.room_id) : null;
    if (birth && birth > today(n)) throw bad('تاريخ الميلاد غير صحيح');
    const out = tx(() => {
      let cid = b.id && child(req, b.id).id, old = cid && q('SELECT * FROM children WHERE id = ?').get(cid);
      if (room && room.id !== old?.room_id && q("SELECT COUNT(*) n FROM children WHERE room_id = ? AND status = 'active'").get(room.id).n >= room.capacity) throw bad(`فصل ${room.name} كامل`);
      const h = HEALTH(b);
      if (cid) q('UPDATE children SET name = ?, gender = ?, birth = ?, room_id = ?, allergies = ?, health = ?, blood = ?, doctor = ?, food = ?, notes = ? WHERE id = ?').run(name, b.gender === 'm' ? 'm' : 'f', birth, room?.id ?? null, h.allergies, h.health, h.blood, h.doctor, h.food, text(b.notes, 600), cid);
      else {
        const plan = b.plan_id ? own(req, 'plans', b.plan_id).id : null;
        cid = id(q('INSERT INTO children (nursery_id, name, gender, birth, room_id, plan_id, joined, allergies, health, blood, doctor, food, notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(n.id, name, b.gender === 'm' ? 'm' : 'f', birth, room?.id ?? null, plan, U.day(b.joined) || today(n), h.allergies, h.health, h.blood, h.doctor, h.food, text(b.notes, 600)));
        if (b.lead_id) q("UPDATE leads SET stage = 'joined', child_id = ? WHERE id = ?").run(cid, own(req, 'leads', b.lead_id).id);
      }
      let inv = null;
      if (b.parent_name || b.parent_phone) inv = addGuardian(req, { id: cid }, { name: b.parent_name, phone: b.parent_phone, relation: b.relation || 'mother', main: 1, can_pickup: 1, sees_fees: 1 });
      if (!old) { const c = q('SELECT * FROM children WHERE id = ?').get(cid); if (c.joined.slice(0, 7) <= loc(n).month) ctx.bill(n, c, loc(n).month); }
      return { id: cid, invite: inv };
    });
    audit(req, b.id ? 'عدّل ملف طفل' : 'أضاف طفل', name); res.json(out);
  });
  function file(req, c) { // ملف الطفل الكامل للإدارة والمدرسة، ونفسه لولي الأمر من غير ملاحظات الحضانة
    const n = req.nursery, d = today(n), staff = staffSees(req.user, c);
    return { child: { id: c.id, name: c.name, gender: c.gender, birth: c.birth, age: U.ageMonths(c.birth, d), photo: c.photo, room_id: c.room_id, joined: c.joined, left_on: c.left_on, status: c.status, plan_id: c.plan_id, allergies: JSON.parse(c.allergies), health: c.health, blood: c.blood, doctor: c.doctor, food: c.food, notes: staff ? c.notes : undefined, photo_ok: c.photo_ok, group_ok: c.group_ok, play_min: c.play_min ?? cfg(n).game_min, play_off: JSON.parse(c.play_off), docs: JSON.parse(c.docs) },
      room: c.room_id ? q('SELECT id, name, pic, color FROM rooms WHERE id = ?').get(c.room_id) : null, teachers: c.room_id ? teachersOf(c.room_id) : [], guardians: guardians(c.id).map((g) => ({ ...g, phone: staff || g.id === req.user.id ? g.phone : undefined })),
      persons: q("SELECT id, name, relation, phone, photo, only_day, status, note FROM persons WHERE child_id = ? AND status != 'removed' ORDER BY id").all(c.id).filter((p) => staff || p.status !== 'blocked'), siblings: siblings(c.id).filter((s) => s.id !== c.id).map((s) => ({ id: s.id, name: s.name })),
      growth: q('SELECT day, height, weight FROM growth WHERE child_id = ? ORDER BY day').all(c.id), meds: q("SELECT * FROM meds WHERE child_id = ? AND status != 'rejected' ORDER BY id DESC LIMIT 20").all(c.id).map((m) => ({ ...m, times: JSON.parse(m.times) })), incidents: q('SELECT i.*, u.name who FROM incidents i JOIN users u ON u.id = i.by_id WHERE i.child_id = ? ORDER BY i.id DESC LIMIT 20').all(c.id),
      att: q("SELECT SUM(status != 'absent') came, SUM(status = 'absent') away FROM attendance WHERE child_id = ? AND substr(day,1,7) = ?").get(c.id, loc(n).month) };
  }
  app.get('/api/children/:id', auth('manager', 'reception', 'teacher'), (req, res) => res.json(file(req, child(req, req.params.id))));
  app.get('/api/p/child/:id', auth(), (req, res) => res.json(file(req, child(req, req.params.id, { parent: true, staff: false }))));
  app.post('/api/children/:id/status', auth('manager'), (req, res) => {
    const c = child(req, req.params.id), s = U.pick(req.body.status, ['active', 'paused', 'left']);
    q('UPDATE children SET status = ?, left_on = ? WHERE id = ?').run(s, s === 'left' ? today(req.nursery) : null, c.id); audit(req, `حالة طفل: ${s}`, c.name); res.json({ ok: true });
  });
  app.post('/api/children/:id/photo', auth(), (req, res) => {
    const c = child(req, req.params.id, { parent: true }); q('UPDATE children SET photo = ? WHERE id = ?').run(claim(req, req.body.file, 'child', c.id), c.id); res.json({ ok: true });
  });
  app.post('/api/children/:id/docs', auth('manager', 'reception'), (req, res) => { const c = child(req, req.params.id); q('UPDATE children SET docs = ? WHERE id = ?').run(JSON.stringify(Object.fromEntries(DOCS.filter((k) => req.body[k]).map((k) => [k, 1]))), c.id); res.json({ ok: true }); });
  app.post('/api/children/:id/growth', auth('manager', 'teacher', 'reception'), (req, res) => {
    const c = child(req, req.params.id), hgt = req.body.height ? num(req.body.height, { min: 30, max: 160, name: 'الطول' }) : null, w = req.body.weight ? num(req.body.weight, { min: 1, max: 80, name: 'الوزن' }) : null; if (!hgt && !w) throw bad('اكتب الطول أو الوزن');
    q('INSERT INTO growth (child_id, day, height, weight, by_id) VALUES (?,?,?,?,?) ON CONFLICT (child_id, day) DO UPDATE SET height = excluded.height, weight = excluded.weight').run(c.id, today(req.nursery), hgt, w, req.user.id); res.json({ ok: true });
  });
  // موافقة ولي الأمر على التصوير: من غيرها صورة الطفل ما تتنشرش أصلاً
  app.post('/api/p/consent/:id', auth(), (req, res) => {
    const c = child(req, req.params.id, { parent: true, staff: false }), p = req.body.photo_ok ? 1 : 0, g = p && req.body.group_ok ? 1 : 0;
    q('UPDATE children SET photo_ok = ?, group_ok = ? WHERE id = ?').run(p, g, c.id); audit(req, 'غيّر موافقة التصوير', `${c.name}: ${p}/${g}`); res.json({ ok: true });
  });
  app.post('/api/p/health/:id', auth(), (req, res) => {
    const c = child(req, req.params.id, { parent: true, staff: false }), h = HEALTH(req.body);
    q('UPDATE children SET allergies = ?, health = ?, blood = ?, doctor = ?, food = ? WHERE id = ?').run(h.allergies, h.health, h.blood, h.doctor, h.food, c.id);
    if (h.allergies !== c.allergies || h.health !== c.health) { tellTeachers(c, `بيانات ${c.name} الصحية اتغيرت`, { link: `#/child/${c.id}`, icon: 'heart-pulse', urgent: true }); tellRole(c.nursery_id, ['manager'], `بيانات ${c.name} الصحية اتغيرت`, { link: `#/child/${c.id}`, icon: 'heart-pulse' }); }
    audit(req, 'غيّر البيانات الصحية', c.name); res.json({ ok: true });
  });

  // ---------- أولياء الأمور ----------
  function addGuardian(req, c, b) {
    const n = req.nursery, ph = U.phone(b.phone, n.country); let u = q('SELECT * FROM users WHERE nursery_id = ? AND phone = ?').get(n.id, ph);
    if (!u) u = q('SELECT * FROM users WHERE id = ?').get(id(q("INSERT INTO users (nursery_id, name, phone, role, gender) VALUES (?,?,?,'parent',?)").run(n.id, need(b.name, 'اكتب اسم ولي الأمر', 80), ph, ['father', 'grandpa', 'uncle', 'driver'].includes(b.relation) ? 'm' : 'f')));
    else if (!u.active) q('UPDATE users SET active = 1 WHERE id = ?').run(u.id);
    if (b.main) q('UPDATE guardians SET main = 0 WHERE child_id = ?').run(c.id);
    q('INSERT INTO guardians (child_id, user_id, relation, main, can_pickup, sees_fees) VALUES (?,?,?,?,?,?) ON CONFLICT (child_id, user_id) DO UPDATE SET relation = excluded.relation, main = excluded.main, can_pickup = excluded.can_pickup, sees_fees = excluded.sees_fees').run(c.id, u.id, U.pick(b.relation, REL, 'اختار صلة القرابة'), b.main ? 1 : 0, b.can_pickup ? 1 : 0, b.sees_fees ? 1 : 0);
    return u.pass ? null : invite(req, u);
  }
  app.post('/api/children/:id/guardian', auth('manager', 'reception'), (req, res) => { const c = child(req, req.params.id), inv = tx(() => addGuardian(req, c, req.body)); audit(req, 'أضاف ولي أمر', `${c.name}: ${text(req.body.name)}`); res.json({ invite: inv }); });
  app.post('/api/children/:id/guardian/:uid/remove', auth('manager'), (req, res) => {
    const c = child(req, req.params.id), u = own(req, 'users', req.params.uid);
    q('DELETE FROM guardians WHERE child_id = ? AND user_id = ?').run(c.id, u.id);
    if (u.role === 'parent' && !q('SELECT 1 FROM guardians WHERE user_id = ?').get(u.id)) { q('UPDATE users SET active = 0 WHERE id = ?').run(u.id); q('DELETE FROM sessions WHERE user_id = ?').run(u.id); }
    audit(req, 'شال ولي أمر', `${c.name}: ${u.name}`); res.json({ ok: true });
  });
  app.post('/api/users/:id/invite', auth('manager', 'reception'), (req, res) => {
    const u = own(req, 'users', req.params.id); if (req.user.role !== 'manager' && u.role !== 'parent') throw new HttpError(403, 'مش من صلاحياتك');
    audit(req, 'عمل رابط دخول', u.name); res.json(invite(req, u));
  });

  // ---------- المسموح لهم بالاستلام ----------
  app.post('/api/children/:id/person', auth(), (req, res) => {
    const c = child(req, req.params.id, { parent: true }), b = req.body, staff = ['manager', 'reception'].includes(req.user.role), only = U.day(b.only_day);
    if (!staff && !req.g) throw new HttpError(403, 'مش من صلاحياتك');
    if (only && only < today(req.nursery)) throw bad('اليوم ده فات');
    const st = req.user.role === 'manager' ? (b.blocked ? 'blocked' : 'approved') : 'pending';
    const pid = tx(() => { const p = id(q('INSERT INTO persons (nursery_id, child_id, name, relation, phone, only_day, status, by_id, decided_by, note, at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(c.nursery_id, c.id, need(b.name, 'اكتب اسم الشخص', 80), U.pick(b.relation, REL, 'اختار صلة القرابة'), b.phone ? U.phone(b.phone, req.nursery.country) : '', only, st, req.user.id, st === 'pending' ? null : req.user.id, text(b.note, 200), iso())); const f = claim(req, b.photo, 'person', p); if (f) q('UPDATE persons SET photo = ? WHERE id = ?').run(f, p); return p; });
    if (st === 'pending') tellRole(c.nursery_id, ['manager'], `حد جديد هيستلم ${c.name}`, { body: text(b.name, 80), link: '#/gate', icon: 'shield-alert', urgent: true });
    audit(req, st === 'blocked' ? 'منع شخص من الاستلام' : 'أضاف شخص للاستلام', `${c.name}: ${text(b.name)}`); res.json({ id: pid, status: st });
  });
  app.post('/api/persons/:id', auth(), (req, res) => {
    const p = own(req, 'persons', req.params.id), c = child(req, p.child_id, { parent: true }), to = U.pick(req.body.status, ['approved', 'blocked', 'removed']);
    if (req.user.role !== 'manager' && !(to === 'removed' && req.g && p.status !== 'blocked')) throw new HttpError(403, 'المديرة هي اللي بتوافق');
    q('UPDATE persons SET status = ?, decided_by = ? WHERE id = ?').run(to, req.user.id, p.id);
    if (req.user.role === 'manager' && p.status === 'pending') notify(c.nursery_id, p.by_id, to === 'approved' ? `${p.name} يقدر يستلم ${c.name}` : `${p.name} مش هيقدر يستلم ${c.name}`, { link: `#/kid/${c.id}`, icon: 'shield-check', child: c.id });
    audit(req, `استلام: ${to}`, `${c.name}: ${p.name}`); res.json({ ok: true });
  });

  // ---------- الموظفات ----------
  app.get('/api/staff', auth('manager'), (req, res) => {
    const n = req.nursery, d = today(n), m = loc(n).month;
    res.json({ list: q("SELECT u.id, u.name, u.phone, u.role, u.job, u.salary, u.hired, u.photo, u.gender, u.seen_at, u.pass IS NOT NULL joined, u.delete_asked, s.status st, s.in_at, s.out_at, s.note FROM users u LEFT JOIN staff_days s ON s.user_id = u.id AND s.day = ? WHERE u.nursery_id = ? AND u.role != 'parent' AND u.active = 1 ORDER BY u.role, u.name").all(d, n.id).map((u) => ({ ...u, rooms: q('SELECT r.id, r.name, r.color FROM room_staff s JOIN rooms r ON r.id = s.room_id WHERE s.user_id = ?').all(u.id), month: q("SELECT SUM(status = 'in') i, SUM(status = 'absent') a, SUM(status = 'leave') l FROM staff_days WHERE user_id = ? AND substr(day,1,7) = ?").get(u.id, m) })) });
  });
  app.post('/api/staff', auth('manager'), (req, res) => {
    const n = req.nursery, b = req.body, role = U.pick(b.role, ['manager', 'accountant', 'reception', 'teacher'], 'اختار الدور'), v = [need(b.name, 'اكتب الاسم', 80), U.phone(b.phone, n.country), role, text(b.job, 60), U.money(b.salary, { name: 'المرتب' }), U.day(b.hired), b.gender === 'm' ? 'm' : 'f'];
    const out = tx(() => {
      let u = b.id && own(req, 'users', b.id);
      if (u?.id === req.user.id && role !== 'manager') throw bad('ما ينفعش تشيل صلاحية المديرة من نفسك');
      if (u) { if (u.role === 'parent') throw bad('ده ولي أمر'); q('UPDATE users SET name = ?, phone = ?, role = ?, job = ?, salary = ?, hired = ?, gender = ? WHERE id = ?').run(...v, u.id); if (u.role !== role) q('DELETE FROM sessions WHERE user_id = ?').run(u.id); if (role !== 'teacher') q('DELETE FROM room_staff WHERE user_id = ?').run(u.id); return { id: u.id }; }
      const old = q('SELECT * FROM users WHERE nursery_id = ? AND phone = ?').get(n.id, v[1]);
      if (old && (old.role === 'parent' || !old.active)) q('UPDATE users SET name = ?, phone = ?, role = ?, job = ?, salary = ?, hired = ?, gender = ?, active = 1 WHERE id = ?').run(...v, old.id); // ولية أمر بقت مدرسة: أولادها يفضلوا معاها
      const uid = old && (old.role === 'parent' || !old.active) ? old.id : id(q('INSERT INTO users (name, phone, role, job, salary, hired, gender, nursery_id) VALUES (?,?,?,?,?,?,?,?)').run(...v, n.id));
      u = q('SELECT * FROM users WHERE id = ?').get(uid); return { id: uid, invite: u.pass ? null : invite(req, u) };
    });
    if (role === 'teacher' && Array.isArray(b.rooms)) tx(() => { q('DELETE FROM room_staff WHERE user_id = ?').run(out.id); for (const r of b.rooms) { const x = own(req, 'rooms', r).id; q('INSERT INTO room_staff (room_id, user_id, lead) VALUES (?,?,?)').run(x, out.id, q('SELECT 1 FROM room_staff WHERE room_id = ? AND lead = 1').get(x) ? 0 : 1); } });
    audit(req, b.id ? 'عدّل بيانات موظفة' : 'أضاف موظفة', v[0]); res.json(out);
  });
  app.post('/api/users/:id/stop', auth('manager'), (req, res) => {
    const u = own(req, 'users', req.params.id); if (u.id === req.user.id) throw bad('ما ينفعش توقف حسابك');
    tx(() => { q('UPDATE users SET active = 0, invite_hash = NULL WHERE id = ?').run(u.id); q('DELETE FROM sessions WHERE user_id = ?').run(u.id); q('DELETE FROM room_staff WHERE user_id = ?').run(u.id); q('DELETE FROM push_subs WHERE user_id = ?').run(u.id);
      if (u.delete_asked) q('UPDATE users SET name = ?, phone = ?, pass = NULL, photo = NULL WHERE id = ?').run('حساب محذوف', `deleted-${u.id}`, u.id); });
    audit(req, 'وقف حساب', u.delete_asked ? `حساب ${u.id} بناءً على طلبه` : u.name); res.json({ ok: true });
  });
  app.post('/api/my-photo', auth(), (req, res) => { q('UPDATE users SET photo = ? WHERE id = ?').run(claim(req, req.body.file, 'user', req.user.id), req.user.id); res.json({ ok: true }); });

  // ---------- طلبات التقديم ----------
  app.get('/api/leads', auth('manager', 'reception'), (req, res) => res.json({ list: q('SELECT * FROM leads WHERE nursery_id = ? ORDER BY id DESC LIMIT 400').all(req.nursery.id).map((l) => ({ ...l, age: U.ageMonths(l.birth, today(req.nursery)) })), rooms: q("SELECT r.id, r.name, r.pic, r.color, r.age_from, r.age_to, r.capacity, (SELECT COUNT(*) FROM children c WHERE c.room_id = r.id AND c.status = 'active') n FROM rooms r WHERE r.nursery_id = ? AND r.active = 1").all(req.nursery.id) }));
  app.post('/api/leads', auth('manager', 'reception'), (req, res) => {
    const n = req.nursery, b = req.body;
    if (b.id && b.stage && !b.child) { const l = own(req, 'leads', b.id); q('UPDATE leads SET stage = ? WHERE id = ?').run(U.pick(b.stage, ['new', 'visit', 'wait', 'joined', 'lost']), l.id); return res.json({ ok: true }); }
    const v = [need(b.child, 'اكتب اسم الطفل', 80), U.day(b.birth), need(b.parent, 'اكتب اسم ولي الأمر', 80), U.phone(b.phone, n.country), text(b.source, 40), U.pick(b.stage || 'new', ['new', 'visit', 'wait', 'joined', 'lost']), U.day(b.next_day), text(b.note, 400)];
    if (b.id) { q('UPDATE leads SET child = ?, birth = ?, parent = ?, phone = ?, source = ?, stage = ?, next_day = ?, note = ? WHERE id = ?').run(...v, own(req, 'leads', b.id).id); return res.json({ ok: true }); }
    res.json({ id: id(q('INSERT INTO leads (child, birth, parent, phone, source, stage, next_day, note, nursery_id, at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(...v, n.id, iso())) });
  });
  Object.assign(ctx, { weekOf, roomView, fileOf: file });
};
