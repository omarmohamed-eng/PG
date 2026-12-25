// الرسايل والتعميمات، الزيارات الصفية، ومراجعة التحضير
const CRITERIA = ['prep', 'explain', 'manage', 'engage', 'assess'];

module.exports = ({ app, q, tx, id, P, U, N, auth, own, audit, isManager, leads, leadsTeacher, mySubjects, MANAGERS }) => {
  const { bad, HttpError, text, need, num } = U;
  const active = (sid) => q('SELECT id, name, role FROM users WHERE school_id = ? AND active = 1 ORDER BY name').all(sid);
  function members(req, room) {
    const s = req.school, u = req.user, [k, a, b] = String(room).split(':');
    if (room === 'all') return active(s.id);
    if (k === 's') {
      const sub = own(req, 'subjects', a), ids = new Set(q('SELECT user_id id FROM teaches WHERE subject_id = ?').all(sub.id).map((r) => r.id)); if (sub.supervisor_id) ids.add(sub.supervisor_id);
      if (!ids.has(u.id) && !isManager(u)) throw new HttpError(403, 'انت مش في المجموعة دي');
      return active(s.id).filter((x) => ids.has(x.id));
    }
    if (k === 'd') {
      const [x, y] = [Number(a), Number(b)];
      if (!(x < y) || ![x, y].includes(u.id) || room !== `d:${x}:${y}`) throw new HttpError(403, 'المحادثة دي مش ليك');
      own(req, 'users', x); own(req, 'users', y); return active(s.id).filter((z) => z.id === x || z.id === y);
    }
    throw bad('محادثة غير معروفة');
  }
  const last = (sid, room) => q('SELECT m.id, m.body, m.at, m.user_id, u.name FROM messages m JOIN users u ON u.id = m.user_id WHERE m.school_id = ? AND m.room = ? ORDER BY m.id DESC LIMIT 1').get(sid, room);
  app.get('/api/rooms', auth(), (req, res) => {
    const s = req.school, u = req.user, rooms = [{ room: 'all', name: 'تعميمات المدرسة', kind: 'all' }];
    const subs = isManager(u) ? q('SELECT id, name FROM subjects WHERE school_id = ?').all(s.id) : q('SELECT DISTINCT b.id, b.name FROM subjects b LEFT JOIN teaches t ON t.subject_id = b.id WHERE b.school_id = ? AND (t.user_id = ? OR b.supervisor_id = ?)').all(s.id, u.id, u.id);
    for (const b of subs) rooms.push({ room: `s:${b.id}`, name: `مجموعة ${b.name}`, kind: 'group' });
    for (const r of q("SELECT DISTINCT room FROM messages WHERE school_id = ? AND (room LIKE ? OR room LIKE ?)").all(s.id, `d:${u.id}:%`, `d:%:${u.id}`)) { const other = r.room.split(':').slice(1).map(Number).find((x) => x !== u.id); rooms.push({ room: r.room, name: q('SELECT name FROM users WHERE id = ?').get(other).name, kind: 'dm' }); }
    for (const r of rooms) { r.last = last(s.id, r.room) || null; const seen = q('SELECT last_id FROM room_reads WHERE school_id = ? AND room = ? AND user_id = ?').get(s.id, r.room, u.id)?.last_id || 0; r.unread = q('SELECT COUNT(*) n FROM messages WHERE school_id = ? AND room = ? AND id > ? AND user_id != ?').get(s.id, r.room, seen, u.id).n; }
    rooms.sort((a, b) => (b.last?.id || 0) - (a.last?.id || 0));
    res.json({ rooms, people: active(s.id).filter((x) => x.id !== u.id) });
  });
  app.get('/api/messages', auth(), (req, res) => {
    const s = req.school, u = req.user, room = String(req.query.room || ''), who = members(req, room);
    const list = q('SELECT m.*, u.name, u.role FROM messages m JOIN users u ON u.id = m.user_id WHERE m.school_id = ? AND m.room = ? ORDER BY m.id DESC LIMIT 80').all(s.id, room).reverse();
    if (list.length) q('INSERT INTO room_reads (school_id, room, user_id, last_id) VALUES (?,?,?,?) ON CONFLICT (school_id, room, user_id) DO UPDATE SET last_id = MAX(last_id, excluded.last_id)').run(s.id, room, u.id, list.at(-1).id);
    const seen = new Map(q('SELECT user_id, last_id FROM room_reads WHERE school_id = ? AND room = ?').all(s.id, room).map((r) => [r.user_id, r.last_id]));
    res.json({ list: list.map((m) => ({ id: m.id, name: m.name, role: m.role, me: m.user_id === u.id, body: m.body, urgent: m.urgent, need_ack: m.need_ack, at: m.at, seen: who.filter((x) => x.id !== m.user_id && (seen.get(x.id) || 0) >= m.id).length, of: who.filter((x) => x.id !== m.user_id).length, acked: !!q('SELECT 1 FROM acks WHERE message_id = ? AND user_id = ?').get(m.id, u.id), acks: m.need_ack ? q('SELECT COUNT(*) n FROM acks WHERE message_id = ?').get(m.id).n : 0 })), canPost: room !== 'all' || isManager(u) });
  });
  app.post('/api/messages', auth(), (req, res) => {
    const s = req.school, u = req.user, room = String(req.body.room || ''), who = members(req, room), body = need(req.body.body, 'اكتب الرسالة', 3000);
    if (room === 'all' && !isManager(u)) throw new HttpError(403, 'التعميم من الإدارة بس');
    const boss = isManager(u) || u.role === 'supervisor', urgent = boss && req.body.urgent ? 1 : 0;
    const mid = tx(() => {
      const n = id(q('INSERT INTO messages (school_id, room, user_id, body, urgent, need_ack, at) VALUES (?,?,?,?,?,?,?)').run(s.id, room, u.id, body, urgent, boss && req.body.need_ack ? 1 : 0, P.iso()));
      for (const x of who) if (x.id !== u.id) N.notify(s, x.id, room === 'all' ? 'تعميم جديد' : `رسالة من ${u.name}`, body.slice(0, 140), `#/chat/${room}`, !!urgent);
      if (room === 'all') audit(req, 'announce', body.slice(0, 120)); return n;
    });
    res.json({ id: mid });
  });
  app.post('/api/messages/:id/ack', auth(), (req, res) => { const m = own(req, 'messages', req.params.id); members(req, m.room); q('INSERT OR IGNORE INTO acks (message_id, user_id, at) VALUES (?,?,?)').run(m.id, req.user.id, P.iso()); res.json({ ok: true }); });
  function readers(req) {
    const m = own(req, 'messages', req.params.id), who = members(req, m.room).filter((x) => x.id !== m.user_id);
    if (m.user_id !== req.user.id && !isManager(req.user)) throw new HttpError(403, 'مش من صلاحياتك');
    const seen = new Map(q('SELECT user_id, last_id FROM room_reads WHERE school_id = ? AND room = ?').all(req.school.id, m.room).map((r) => [r.user_id, r.last_id])), ack = new Set(q('SELECT user_id id FROM acks WHERE message_id = ?').all(m.id).map((r) => r.id));
    return { m, list: who.map((x) => ({ id: x.id, name: x.name, seen: (seen.get(x.id) || 0) >= m.id, acked: ack.has(x.id) })) };
  }
  app.get('/api/messages/:id/readers', auth(), (req, res) => res.json({ list: readers(req).list }));
  app.post('/api/messages/:id/remind', auth(), (req, res) => {
    const { m, list } = readers(req), todo = list.filter((x) => (m.need_ack ? !x.acked : !x.seen));
    for (const x of todo) N.notify(req.school, x.id, 'تذكير: فيه رسالة مستنياك', m.body.slice(0, 140), `#/chat/${m.room}`, true);
    res.json({ n: todo.length });
  });

  // ---------- الزيارات الصفية ----------
  const VISIT = 'SELECT v.*, t.name teacher, p.name visitor, c.name class FROM visits v JOIN users t ON t.id = v.teacher_id JOIN users p ON p.id = v.visitor_id LEFT JOIN classes c ON c.id = v.class_id';
  app.get('/api/visits', auth(), (req, res) => {
    const u = req.user, rows = q(`${VISIT} WHERE v.school_id = ? ORDER BY v.day DESC, v.id DESC LIMIT 300`).all(req.school.id).filter((v) => (v.teacher_id === u.id ? true : u.role !== 'teacher' && u.role !== 'accountant' && leadsTeacher(u, v.teacher_id)));
    res.json({ list: rows.map((v) => ({ ...v, scores: v.scores && JSON.parse(v.scores) })) });
  });
  app.post('/api/visits', auth(...MANAGERS, 'supervisor'), (req, res) => {
    const s = req.school, b = req.body, t = own(req, 'users', b.teacher_id), day = U.day(b.day) || P.today(s), period = num(b.period, { min: 1, max: 12, int: true, name: 'الحصة' });
    if (t.id === req.user.id || !leadsTeacher(req.user, t.id)) throw new HttpError(403, 'المدرس ده مش في مادتك');
    if (day < P.today(s)) throw bad('اختار النهارده أو يوم جاي');
    const slot = P.slotsOn(s, day).find((x) => x.teacher_id === t.id && x.period === period);
    if (P.schedule(s, day).off || !slot) throw bad('المدرس معندوش حصة في الوقت ده');
    if (P.dayState(s, day).away(t.id, period)) throw bad('المدرس غايب أو في إجازة في الوقت ده');
    const v = id(q('INSERT INTO visits (school_id, teacher_id, visitor_id, day, period, class_id) VALUES (?,?,?,?,?,?)').run(s.id, t.id, req.user.id, day, period, slot.class_id));
    if (!b.quiet) N.notify(s, t.id, 'زيارة صفية', `${day} · الحصة ${period} · ${slot.class}`, '#/me'); res.json({ id: v });
  });
  app.post('/api/visits/:id', auth(), (req, res) => {
    const v = own(req, 'visits', req.params.id), b = req.body;
    if (v.teacher_id === req.user.id) { // المدرس يشوف التقييم ويرد عليه
      if (v.status !== 'done') throw bad('التقرير لسه ما اتكتبش');
      q('UPDATE visits SET seen_at = COALESCE(seen_at, ?), reply = ? WHERE id = ?').run(P.iso(), text(b.reply, 1000) || v.reply, v.id); return res.json({ ok: true });
    }
    if (v.visitor_id !== req.user.id && !isManager(req.user)) throw new HttpError(403, 'التقرير لصاحب الزيارة');
    if (b.cancel) { if (v.status !== 'planned') throw bad('التقرير اتكتب خلاص'); q('DELETE FROM visits WHERE id = ?').run(v.id); N.notify(req.school, v.teacher_id, 'الزيارة الصفية اتلغت', v.day, '#/me'); return res.json({ ok: true }); }
    if (v.day > P.today(req.school)) throw bad('الزيارة لسه ميعادها ما جاش');
    if (v.seen_at) throw bad('المدرس شاف التقرير، اكتب زيارة جديدة');
    const scores = Object.fromEntries(CRITERIA.map((k) => [k, num(b[k], { min: 1, max: 5, int: true, name: 'التقييم' })]));
    q("UPDATE visits SET scores = ?, good = ?, improve = ?, status = 'done' WHERE id = ?").run(JSON.stringify(scores), text(b.good, 1000), text(b.improve, 1000), v.id);
    N.notify(req.school, v.teacher_id, 'تقرير الزيارة الصفية وصل', '', '#/me'); res.json({ ok: true });
  });

  // ---------- تحضير الدروس ----------
  const PREP = 'SELECT p.*, t.name teacher, b.name subject, r.name reviewer FROM preps p JOIN users t ON t.id = p.teacher_id JOIN subjects b ON b.id = p.subject_id LEFT JOIN users r ON r.id = p.by_id';
  app.get('/api/preps', auth(), (req, res) => {
    const u = req.user, s = req.school, week = P.today(s) && require('../lib/plan').weekStart(P.today(s));
    const rows = q(`${PREP} WHERE p.school_id = ? ORDER BY p.status = 'sent' DESC, p.id DESC LIMIT 300`).all(s.id).filter((p) => p.teacher_id === u.id || leads(u, p.subject_id));
    const sent = new Set(rows.filter((p) => p.week === week).map((p) => p.teacher_id));
    const late = u.role === 'teacher' ? [] : q("SELECT id, name, phone FROM users WHERE school_id = ? AND active = 1 AND role = 'teacher' ORDER BY name").all(s.id).filter((x) => leadsTeacher(u, x.id) && !sent.has(x.id));
    res.json({ week, list: rows, late, subjects: q('SELECT b.id, b.name FROM teaches t JOIN subjects b ON b.id = t.subject_id WHERE t.user_id = ?').all(u.id) });
  });
  app.post('/api/preps', auth(), (req, res) => {
    const s = req.school, b = req.body, u = req.user, sub = own(req, 'subjects', b.subject_id), old = b.id && own(req, 'preps', b.id), link = text(b.link, 500);
    if (!q('SELECT 1 FROM teaches WHERE user_id = ? AND subject_id = ?').get(u.id, sub.id)) throw bad('المادة دي مش بتاعتك');
    if (link && !/^https:\/\/[^\s]+$/i.test(link)) throw bad('الرابط لازم يبدأ بـ https://');
    const body = text(b.body, 8000); if (!body && !link) throw bad('اكتب التحضير أو حط رابط الملف');
    const v = [sub.id, U.day(b.week) || require('../lib/plan').weekStart(P.today(s)), need(b.grade, 'اكتب الصف', 40), need(b.title, 'اكتب عنوان الدرس', 120), body, link];
    if (old) { if (old.teacher_id !== u.id) throw new HttpError(403, 'التحضير ده مش بتاعك'); if (old.status === 'approved') throw bad('التحضير ده اتعتمد خلاص'); q("UPDATE preps SET subject_id = ?, week = ?, grade = ?, title = ?, body = ?, link = ?, status = 'sent' WHERE id = ?").run(...v, old.id); } else q('INSERT INTO preps (subject_id, week, grade, title, body, link, school_id, teacher_id, at) VALUES (?,?,?,?,?,?,?,?,?)').run(...v, s.id, u.id, P.iso());
    if (sub.supervisor_id !== u.id) N.notify(s, sub.supervisor_id, `تحضير من ${u.name}`, v[3], '#/follow'); res.json({ ok: true });
  });
  app.post('/api/preps/:id/review', auth(...MANAGERS, 'supervisor'), (req, res) => {
    const p = own(req, 'preps', req.params.id), ok = !!req.body.ok, note = text(req.body.note, 1000);
    if (!leads(req.user, p.subject_id)) throw new HttpError(403, 'التحضير ده مش في مادتك');
    if (p.teacher_id === req.user.id && !isManager(req.user)) throw new HttpError(403, 'ما ينفعش تعتمد تحضيرك بنفسك');
    if (!ok) need(note, 'اكتب المطلوب تعديله');
    q('UPDATE preps SET status = ?, note = ?, by_id = ? WHERE id = ?').run(ok ? 'approved' : 'returned', note, req.user.id, p.id);
    N.notify(req.school, p.teacher_id, ok ? 'التحضير اتعتمد' : 'التحضير محتاج تعديل', `${p.title}${note ? ` · ${note}` : ''}`, '#/me'); res.json({ ok: true });
  });
};
