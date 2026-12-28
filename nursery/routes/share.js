// الصور والأنشطة، الرسايل، التعميمات، والمناسبات
module.exports = (ctx) => {
  const { app, q, tx, id, iso, U, auth, own, audit, cfg, loc, child, kids, guardians, guardianOf, roomsOf, tellParents, tellRole, notify, claim, teachersOf } = ctx;
  const { bad, HttpError, need, text, money } = U;
  const FLOOR = ['manager', 'reception', 'teacher'];

  // ---------- الأنشطة والصور ----------
  const postView = (p, u) => ({ ...p, photos: q("SELECT id FROM files WHERE kind = 'post' AND ref = ?").all(p.id).map((f) => f.id), likes: q('SELECT COUNT(*) n FROM likes WHERE post_id = ?').get(p.id).n, liked: !!q('SELECT 1 FROM likes WHERE post_id = ? AND user_id = ?').get(p.id, u.id) });
  app.get('/api/posts', auth(...FLOOR), (req, res) => {
    const mine = req.user.role === 'teacher' ? roomsOf(req.user) : null, before = Number(req.query.before) || 1e15;
    const all = q('SELECT p.*, u.name who, r.name room, r.color, r.pic FROM posts p JOIN users u ON u.id = p.by_id LEFT JOIN rooms r ON r.id = p.room_id WHERE p.nursery_id = ? AND p.id < ? ORDER BY p.id DESC LIMIT 200').all(req.nursery.id, before).filter((p) => !mine || mine.includes(p.room_id) || p.by_id === req.user.id);
    res.json({ wait: all.filter((p) => p.status === 'wait').length, list: all.slice(0, 30).map((p) => ({ ...postView(p, req.user), kids: q('SELECT c.id, c.name FROM post_kids k JOIN children c ON c.id = k.child_id WHERE k.post_id = ? ORDER BY c.name').all(p.id) })) });
  });
  app.post('/api/posts', auth('manager', 'teacher'), (req, res) => {
    const n = req.nursery, b = req.body, list = kids(req, b.ids), files = [].concat(b.files || []).slice(0, 8), room = own(req, 'rooms', b.room_id || list[0].room_id);
    if (req.user.role === 'teacher' && !roomsOf(req.user).includes(room.id)) throw new HttpError(404, 'الفصل: مش موجود');
    // من غير موافقة ولي الأمر صورة الطفل ما تتنشرش، والصورة الجماعية ليها موافقة لوحدها
    if (files.length) {
      const no = list.filter((c) => !c.photo_ok).map((c) => c.name); if (no.length) throw bad(`أهل ${no.join('، ')} ما وافقوش على التصوير`);
      if (list.length > 1) { const g = list.filter((c) => !c.group_ok).map((c) => c.name); if (g.length) throw bad(`أهل ${g.join('، ')} ما وافقوش على الصور الجماعية`); }
    }
    const wait = cfg(n).approve_posts && req.user.role !== 'manager';
    const pid = tx(() => {
      const p = id(q('INSERT INTO posts (nursery_id, room_id, title, body, area, status, by_id, at) VALUES (?,?,?,?,?,?,?,?)').run(n.id, room.id, need(b.title, 'اكتب عنوان النشاط', 80), text(b.body, 600), text(b.area, 20), wait ? 'wait' : 'live', req.user.id, iso()));
      for (const c of list) q('INSERT INTO post_kids (post_id, child_id) VALUES (?,?)').run(p, c.id);
      for (const f of files) claim(req, f, 'post', p); return p;
    });
    if (wait) tellRole(n.id, ['manager'], 'نشاط مستني موافقتك', { body: text(b.title, 80), link: '#/posts', icon: 'camera' }); else publish(req, pid);
    res.json({ id: pid, wait: !!wait });
  });
  function publish(req, pid) { const p = q('SELECT * FROM posts WHERE id = ?').get(pid), pics = q("SELECT COUNT(*) n FROM files WHERE kind = 'post' AND ref = ?").get(pid).n; for (const { child_id } of q('SELECT child_id FROM post_kids WHERE post_id = ?').all(pid)) { const c = q('SELECT * FROM children WHERE id = ?').get(child_id); tellParents(c, pics ? `صور جديدة لـ ${c.name}` : `نشاط جديد لـ ${c.name}`, { body: p.title, link: `#/day/${c.id}`, icon: 'camera' }); } }
  app.post('/api/posts/:id', auth('manager', 'teacher'), (req, res) => {
    const p = own(req, 'posts', req.params.id), b = req.body;
    if (b.remove) { if (req.user.role !== 'manager' && p.by_id !== req.user.id) throw new HttpError(403, 'مش من صلاحياتك'); tx(() => { q("DELETE FROM files WHERE kind = 'post' AND ref = ?").run(p.id); q('DELETE FROM posts WHERE id = ?').run(p.id); }); audit(req, 'مسح نشاط', p.title); return res.json({ ok: true }); }
    if (req.user.role !== 'manager') throw new HttpError(403, 'المديرة هي اللي بتوافق'); if (p.status !== 'wait') throw bad('النشاط ده اتراجع قبل كده');
    q('UPDATE posts SET status = ?, ok_by = ? WHERE id = ?').run(b.ok ? 'live' : 'no', req.user.id, p.id); if (b.ok) publish(req, p.id); else notify(req.nursery.id, p.by_id, `النشاط "${p.title}" محتاج تعديل`, { body: text(b.why, 200), link: '#/posts', icon: 'camera' }); res.json({ ok: true });
  });
  app.post('/api/posts/:id/like', auth(), (req, res) => {
    const p = own(req, 'posts', req.params.id); if (!q('SELECT 1 FROM post_kids k JOIN guardians g ON g.child_id = k.child_id WHERE k.post_id = ? AND g.user_id = ?').get(p.id, req.user.id)) throw new HttpError(404, 'النشاط: مش موجود');
    if (!q('DELETE FROM likes WHERE post_id = ? AND user_id = ?').run(p.id, req.user.id).changes) q('INSERT INTO likes (post_id, user_id) VALUES (?,?)').run(p.id, req.user.id); res.json(postView(p, req.user));
  });
  // ألبوم الطفل لولي الأمر
  app.get('/api/p/album/:id', auth(), (req, res) => { const c = child(req, req.params.id, { parent: true, staff: false }); res.json({ list: q("SELECT p.*, u.name who FROM posts p JOIN post_kids k ON k.post_id = p.id JOIN users u ON u.id = p.by_id WHERE k.child_id = ? AND p.status = 'live' ORDER BY p.id DESC LIMIT 100").all(c.id).map((p) => postView(p, req.user)) }); });

  // ---------- الرسايل ----------
  // مين يدخل أنهي محادثة: c: الطفل بين أهله ومدرسته والإدارة، r: الفصل، all: الكل
  function room(req, key) {
    const u = req.user, n = req.nursery, [k, x] = String(key).split(':'), no = () => { throw new HttpError(404, 'المحادثة: مش موجود'); };
    if (key === 'all') return { key, title: 'تعميم لكل الأهالي', write: u.role === 'manager', cast: true };
    if (k === 'c') { const c = q('SELECT * FROM children WHERE id = ? AND nursery_id = ?').get(Number(x) || 0, n.id); if (!c) no(); const g = guardianOf(u, c.id), t = u.role === 'teacher' && roomsOf(u).includes(c.room_id); if (!g && !t && u.role !== 'manager') no(); return { key: `c:${c.id}`, title: c.name, child: c, write: true }; }
    if (k === 'r') { const r = q('SELECT * FROM rooms WHERE id = ? AND nursery_id = ? AND active = 1').get(Number(x) || 0, n.id); if (!r) no(); const t = u.role === 'teacher' && roomsOf(u).includes(r.id), g = q("SELECT 1 FROM guardians g JOIN children c ON c.id = g.child_id WHERE g.user_id = ? AND c.room_id = ? AND c.status != 'left'").get(u.id, r.id); if (!t && !g && u.role !== 'manager') no(); return { key: `r:${r.id}`, title: `فصل ${r.name}`, room: r, write: t || u.role === 'manager', cast: true }; }
    no();
  }
  const unread = (req, key) => q('SELECT COUNT(*) n FROM messages WHERE nursery_id = ? AND room = ? AND user_id != ? AND id > COALESCE((SELECT last_id FROM reads WHERE nursery_id = ? AND room = ? AND user_id = ?), 0)').get(req.nursery.id, key, req.user.id, req.nursery.id, key, req.user.id).n;
  const last = (req, key) => q('SELECT m.id, m.body, m.at, m.file, u.name who FROM messages m JOIN users u ON u.id = m.user_id WHERE m.nursery_id = ? AND m.room = ? ORDER BY m.id DESC LIMIT 1').get(req.nursery.id, key) || null;
  app.get('/api/chats', auth('manager', 'teacher', 'parent', 'reception', 'accountant'), (req, res) => {
    const u = req.user, n = req.nursery, out = [{ key: 'all', title: 'تعميم لكل الأهالي', cast: true, write: u.role === 'manager' }];
    const rs = u.role === 'manager' ? q('SELECT * FROM rooms WHERE nursery_id = ? AND active = 1').all(n.id) : u.role === 'teacher' ? roomsOf(u).map((r) => q('SELECT * FROM rooms WHERE id = ?').get(r)) : [];
    const mine = q("SELECT c.* FROM guardians g JOIN children c ON c.id = g.child_id WHERE g.user_id = ? AND c.status != 'left'").all(u.id);
    for (const c of mine) if (c.room_id && !rs.some((r) => r.id === c.room_id)) rs.push(q('SELECT * FROM rooms WHERE id = ?').get(c.room_id));
    for (const r of rs) out.push({ key: `r:${r.id}`, title: `فصل ${r.name}`, pic: r.pic, color: r.color, cast: true, write: u.role !== 'parent' });
    const cs = u.role === 'manager' ? q("SELECT * FROM children WHERE nursery_id = ? AND status = 'active'").all(n.id) : u.role === 'teacher' ? q("SELECT c.* FROM children c JOIN room_staff s ON s.room_id = c.room_id WHERE s.user_id = ? AND c.status = 'active'").all(u.id) : [];
    for (const c of [...cs, ...mine.filter((m) => !cs.some((x) => x.id === m.id))]) out.push({ key: `c:${c.id}`, title: c.name, photo: c.photo, child: c.id, write: true });
    res.json({ list: out.map((o) => ({ ...o, last: last(req, o.key), unread: unread(req, o.key) })).sort((a, b) => (b.cast ? 1 : 0) - (a.cast ? 1 : 0) || (b.last?.id || 0) - (a.last?.id || 0) || a.title.localeCompare(b.title, 'ar')) });
  });
  app.get('/api/chat', auth(), (req, res) => {
    const r = room(req, req.query.room), n = req.nursery, list = q('SELECT m.*, u.name who, u.role, u.photo FROM messages m JOIN users u ON u.id = m.user_id WHERE m.nursery_id = ? AND m.room = ? ORDER BY m.id DESC LIMIT 100').all(n.id, r.key).reverse();
    if (list.length) q('INSERT INTO reads (nursery_id, room, user_id, last_id) VALUES (?,?,?,?) ON CONFLICT (nursery_id, room, user_id) DO UPDATE SET last_id = excluded.last_id').run(n.id, r.key, req.user.id, list.at(-1).id);
    const s = cfg(n), m = loc(n).min, seen = q('SELECT MAX(last_id) m FROM reads WHERE nursery_id = ? AND room = ? AND user_id != ?').get(n.id, r.key, req.user.id).m || 0;
    res.json({ key: r.key, title: r.title, write: r.write, cast: !!r.cast, child: r.child?.id, people: r.child ? [...teachersOf(r.child.room_id || 0), ...guardians(r.child.id)].map((x) => x.name) : [], off: m < U.toMin(s.chat_from) || m >= U.toMin(s.chat_to), seen,
      list: list.map((x) => ({ ...x, acked: x.need_ack ? !!q('SELECT 1 FROM acks WHERE message_id = ? AND user_id = ?').get(x.id, req.user.id) : undefined, acks: x.need_ack && req.user.role !== 'parent' ? q('SELECT COUNT(*) n FROM acks WHERE message_id = ?').get(x.id).n : undefined })) });
  });
  const audience = (n, r) => (r.child ? [...guardians(r.child.id), ...teachersOf(r.child.room_id || 0)] : q(`SELECT DISTINCT g.user_id id FROM guardians g JOIN children c ON c.id = g.child_id WHERE c.nursery_id = ? AND c.status = 'active' ${r.room ? 'AND c.room_id = ?' : ''}`).all(...(r.room ? [n.id, r.room.id] : [n.id]))).map((x) => x.id);
  app.post('/api/chat', auth(), (req, res) => {
    const n = req.nursery, r = room(req, req.body.room), body = text(req.body.body, 2000); if (!r.write) throw new HttpError(403, 'المحادثة دي للقراية بس'); if (!body && !req.body.file) throw bad('اكتب رسالتك'); ctx.throttle(`msg:${req.user.id}`, 200);
    const mid = tx(() => { const m = id(q('INSERT INTO messages (nursery_id, room, user_id, body, need_ack, at) VALUES (?,?,?,?,?,?)').run(n.id, r.key, req.user.id, body, r.cast && req.body.need_ack ? 1 : 0, iso())); if (req.body.file) { if (!r.child) throw bad('الصور في محادثة الطفل بس'); q('UPDATE messages SET file = ? WHERE id = ?').run(claim(req, req.body.file, 'chat', r.child.id, 'image|audio'), m); } return m; });
    for (const u of audience(n, r)) if (u !== req.user.id) notify(n.id, u, r.child ? `رسالة من ${req.user.name}` : r.title, { body: body.slice(0, 160) || 'صورة أو تسجيل', link: `#/chat/${r.key}`, icon: 'message-circle', child: r.child?.id });
    if (r.child && req.user.role === 'parent' && !teachersOf(r.child.room_id || 0).length) tellRole(n.id, ['manager'], `رسالة من ${req.user.name}`, { body: body.slice(0, 160), link: `#/chat/${r.key}`, icon: 'message-circle' });
    res.json({ id: mid });
  });
  app.post('/api/chat/ack/:id', auth(), (req, res) => { const m = own(req, 'messages', req.params.id); room(req, m.room); q('INSERT OR IGNORE INTO acks (message_id, user_id, at) VALUES (?,?,?)').run(m.id, req.user.id, iso()); res.json({ ok: true }); });
  app.get('/api/chat/acks/:id', auth('manager', 'teacher'), (req, res) => { const m = own(req, 'messages', req.params.id), r = room(req, m.room), got = new Set(q('SELECT user_id FROM acks WHERE message_id = ?').all(m.id).map((x) => x.user_id)); res.json({ list: audience(req.nursery, r).map((u) => ({ ...q('SELECT id, name, phone FROM users WHERE id = ?').get(u), ok: got.has(u) })).sort((a, b) => a.ok - b.ok) }); });

  // ---------- المناسبات والرحلات ----------
  const forRoom = (e, roomId) => { const r = JSON.parse(e.rooms); return !r.length || r.includes(roomId); };
  app.get('/api/events', auth(), (req, res) => {
    const n = req.nursery, d = loc(n).day, staff = req.user.role !== 'parent', mine = q("SELECT c.id, c.name, c.room_id FROM guardians g JOIN children c ON c.id = g.child_id WHERE g.user_id = ? AND c.status = 'active'").all(req.user.id);
    const list = q('SELECT * FROM events WHERE nursery_id = ? AND COALESCE(to_day, day) >= ? ORDER BY day').all(n.id, req.query.past ? '2000-01-01' : d).filter((e) => staff || mine.some((c) => forRoom(e, c.room_id)));
    res.json({ list: list.map((e) => { const ans = q('SELECT a.child_id, a.answer, c.name FROM event_answers a JOIN children c ON c.id = a.child_id WHERE a.event_id = ?').all(e.id), aud = q("SELECT id, name, room_id FROM children WHERE nursery_id = ? AND status = 'active'").all(n.id).filter((c) => forRoom(e, c.room_id));
      return { ...e, rooms: JSON.parse(e.rooms), yes: ans.filter((a) => a.answer === 'yes').length, no: ans.filter((a) => a.answer === 'no').length, total: aud.length, waiting: staff && e.consent ? aud.filter((c) => !ans.some((a) => a.child_id === c.id)).map((c) => c.name) : [], mine: mine.filter((c) => forRoom(e, c.room_id)).map((c) => ({ id: c.id, name: c.name, answer: ans.find((a) => a.child_id === c.id)?.answer || null })) }; }) });
  });
  app.post('/api/events', auth('manager'), (req, res) => {
    const n = req.nursery, b = req.body;
    if (b.del) { const e = own(req, 'events', b.del); if (q('SELECT 1 FROM invoices WHERE event_id = ? AND void_at IS NULL').get(e.id)) throw bad('عليها مطالبات، الغيها الأول'); q('DELETE FROM events WHERE id = ?').run(e.id); audit(req, 'مسح مناسبة', e.title); return res.json({ ok: true }); }
    const day = U.day(b.day); if (!day) throw bad('اختار اليوم'); const to = U.day(b.to_day); if (to && to < day) throw bad('تاريخ النهاية قبل البداية'); if (b.time && !U.isTime(b.time)) throw bad('الوقت غير صحيح');
    const rooms = [].concat(b.rooms || []).map((r) => own(req, 'rooms', r).id), fee = money(b.fee, { name: 'الاشتراك' }), kind = U.pick(b.kind, ['trip', 'party', 'meeting', 'holiday', 'other'], 'اختار النوع');
    const e = id(q('INSERT INTO events (nursery_id, kind, title, day, to_day, time, place, body, consent, fee, rooms, by_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(n.id, kind, need(b.title, 'اكتب اسم المناسبة', 80), day, to, text(b.time, 5), text(b.place, 80), text(b.body, 600), b.consent || fee ? 1 : 0, fee, JSON.stringify(rooms), req.user.id));
    for (const u of new Set(q("SELECT g.user_id u, c.room_id r FROM guardians g JOIN children c ON c.id = g.child_id WHERE c.nursery_id = ? AND c.status = 'active'").all(n.id).filter((x) => !rooms.length || rooms.includes(x.r)).map((x) => x.u))) notify(n.id, u, text(b.title, 80), { body: b.consent || fee ? 'محتاجين موافقتك' : day, link: '#/events', icon: 'calendar-heart' });
    audit(req, 'أضاف مناسبة', b.title); res.json({ id: e });
  });
  app.post('/api/events/:id/answer', auth(), (req, res) => {
    const e = own(req, 'events', req.params.id), c = child(req, req.body.child_id, { parent: true, staff: false }), a = U.pick(req.body.answer, ['yes', 'no']), n = req.nursery;
    if (!e.consent || !forRoom(e, c.room_id)) throw bad('المناسبة دي مش محتاجة موافقة'); if (e.day < loc(n).day) throw bad('المناسبة دي فاتت');
    tx(() => {
      q('INSERT INTO event_answers (event_id, child_id, answer, by_id, at) VALUES (?,?,?,?,?) ON CONFLICT (event_id, child_id) DO UPDATE SET answer = excluded.answer, by_id = excluded.by_id, at = excluded.at').run(e.id, c.id, a, req.user.id, iso());
      const inv = q('SELECT * FROM invoices WHERE event_id = ? AND child_id = ? AND void_at IS NULL').get(e.id, c.id), paid = inv && q("SELECT 1 FROM pay_items i JOIN payments p ON p.id = i.payment_id WHERE i.invoice_id = ? AND p.status = 'ok'").get(inv.id);
      if (a === 'yes' && e.fee && !inv) q("INSERT INTO invoices (nursery_id, child_id, month, kind, title, amount, due, created_at, event_id) VALUES (?,?,?,'extra',?,?,?,?,?)").run(n.id, c.id, e.day.slice(0, 7), e.title, e.fee, e.day, iso(), e.id);
      if (a === 'no' && inv) { if (paid) throw bad('الاشتراك مدفوع، كلم الحضانة'); q("UPDATE invoices SET void_at = ?, void_why = 'اعتذر عن المناسبة' WHERE id = ?").run(iso(), inv.id); }
    }); res.json({ ok: true });
  });
};
