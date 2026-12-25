// الشغل اليومي: مهام، اجتماعات، حجز الأماكن، العهدة، الملفات، الاستطلاعات، المناسبات، وصندوق المقترحات
module.exports = (ctx) => {
  const { app, q, tx, id, clock, P, U, N, auth, own, audit, throttle, isManager, leads, leadsTeacher, prefs, allowed, can, mod, plan } = ctx;
  const { bad, HttpError, text, need, num, addDays, crypto } = U, min = plan.toMin;

  // ---------- المهام ----------
  app.get('/api/tasks', auth(), mod('tasks'), (req, res) => {
    const s = req.school, u = req.user, today = P.today(s), since = addDays(today, -60);
    const mine = q('SELECT t.*, p.done_at, p.note, b.name boss FROM task_people p JOIN tasks t ON t.id = p.task_id JOIN users b ON b.id = t.by_id WHERE p.user_id = ? AND (p.done_at IS NULL OR t.at >= ?) ORDER BY p.done_at IS NOT NULL, t.due IS NULL, t.due, t.id DESC LIMIT 100').all(u.id, since).map((t) => ({ ...t, late: !t.done_at && t.due && t.due < today }));
    const sent = q('SELECT t.*, b.name boss FROM tasks t JOIN users b ON b.id = t.by_id WHERE t.school_id = ? AND (t.by_id = ? OR ?) AND t.at >= ? ORDER BY t.id DESC LIMIT 100').all(s.id, u.id, isManager(u) ? 1 : 0, since).map((t) => { const people = q('SELECT p.user_id id, u.name, p.done_at, p.note FROM task_people p JOIN users u ON u.id = p.user_id WHERE p.task_id = ? ORDER BY p.done_at IS NOT NULL, u.name').all(t.id); return { ...t, people, done: people.filter((p) => p.done_at).length, late: t.due && t.due < today && people.some((p) => !p.done_at) }; });
    res.json({ mine, sent, create: allowed(s, u, 'task') });
  });
  app.post('/api/tasks', auth(), can('task'), mod('tasks'), (req, res) => {
    const s = req.school, u = req.user, b = req.body, due = U.day(b.due); if (due && due < P.today(s)) throw bad('ميعاد التسليم لازم يكون قدام');
    const to = u.role === 'teacher' || u.role === 'accountant' ? [own(req, 'users', b.to?.[0] ?? b.to).id] : ctx.audience(req, b.to), title = need(b.title, 'اكتب المهمة', 140);
    const n = tx(() => { const t = id(q('INSERT INTO tasks (school_id, title, body, due, by_id, at) VALUES (?,?,?,?,?,?)').run(s.id, title, text(b.body, 2000), due, u.id, P.iso())); for (const i of to) { q('INSERT INTO task_people (task_id, user_id) VALUES (?,?)').run(t, i); if (i !== u.id) N.notify(s, i, `مهمة جديدة من ${u.name}`, `${title}${due ? ` · آخر ميعاد ${due}` : ''}`, '#/tasks'); } return t; });
    res.json({ id: n, n: to.length });
  });
  app.post('/api/tasks/:id', auth(), mod('tasks'), (req, res) => {
    const s = req.school, u = req.user, t = own(req, 'tasks', req.params.id), b = req.body, me = q('SELECT * FROM task_people WHERE task_id = ? AND user_id = ?').get(t.id, u.id), boss = t.by_id === u.id || isManager(u);
    if (b.act === 'done' || b.act === 'undo') {
      if (!me) throw new HttpError(403, 'المهمة دي مش عليك');
      q('UPDATE task_people SET done_at = ?, note = ? WHERE task_id = ? AND user_id = ?').run(b.act === 'done' ? P.iso() : null, b.note === undefined ? me.note : text(b.note, 300), t.id, u.id);
      if (b.act === 'done' && t.by_id !== u.id && !q('SELECT 1 FROM task_people WHERE task_id = ? AND done_at IS NULL').get(t.id)) N.notify(s, t.by_id, 'المهمة خلصت عند الكل', t.title, '#/tasks');
    } else if (!boss) throw new HttpError(403, 'مش من صلاحياتك');
    else if (b.act === 'remind') { const l = q('SELECT user_id id FROM task_people WHERE task_id = ? AND done_at IS NULL').all(t.id); throttle(`tr:${t.id}`, 5); for (const x of l) N.notify(s, x.id, 'تذكير بمهمة', t.title, '#/tasks'); return res.json({ n: l.length }); }
    else if (b.act === 'delete') q('DELETE FROM tasks WHERE id = ?').run(t.id); else throw bad('طلب غير صحيح');
    res.json({ ok: true });
  });

  // ---------- الاجتماعات ----------
  const meet = (s, u, m) => { const people = q('SELECT p.user_id id, u.name, p.reply, p.reason, p.came FROM meeting_people p JOIN users u ON u.id = p.user_id WHERE p.meeting_id = ? ORDER BY u.name').all(m.id), me = people.find((p) => p.id === u.id), boss = m.by_id === u.id || isManager(u); return { ...m, people: boss ? people : people.map((p) => ({ id: p.id, name: p.name })), me: me && { reply: me.reply }, boss, yes: people.filter((p) => p.reply === 'yes').length, no: people.filter((p) => p.reply === 'no').length }; };
  app.get('/api/meetings', auth(), mod('meetings'), (req, res) => {
    const s = req.school, u = req.user, today = P.today(s);
    const rows = q('SELECT DISTINCT m.*, b.name boss_name FROM meetings m JOIN users b ON b.id = m.by_id LEFT JOIN meeting_people p ON p.meeting_id = m.id WHERE m.school_id = ? AND (p.user_id = ? OR m.by_id = ? OR ?) ORDER BY m.day, m.start').all(s.id, u.id, u.id, isManager(u) ? 1 : 0).filter((m) => m.day >= addDays(today, -90)).map((m) => meet(s, u, m));
    res.json({ next: rows.filter((m) => m.day >= today && !m.cancelled), past: rows.filter((m) => m.day < today || m.cancelled).reverse().slice(0, 40), create: allowed(s, u, 'meeting') });
  });
  // مين مشغول وقت الاجتماع، قبل ما الدعوة تتبعت
  const clashes = (req, ids, day, a, z) => { const st = P.dayState(req.school, day), over = st.sch.periods.filter((p) => p.s < min(z) && p.e > min(a)).map((p) => p.n); return ids.map((i) => { const x = over.map((p) => st.mine(i).find((y) => y.period === p)).find(Boolean); const other = q('SELECT m.title FROM meetings m JOIN meeting_people p ON p.meeting_id = m.id WHERE p.user_id = ? AND m.day = ? AND m.cancelled = 0 AND m.start < ? AND m.end > ?').get(i, day, z, a); return st.onLeave(i) ? { id: i, why: 'في إجازة' } : x ? { id: i, why: `عنده ${x.class}` } : other ? { id: i, why: `عنده اجتماع ${other.title}` } : null; }).filter(Boolean).map((x) => ({ ...x, name: ctx.nameOf(x.id) })); };
  app.post('/api/meetings', auth(), can('meeting'), mod('meetings'), (req, res) => {
    const s = req.school, u = req.user, b = req.body, day = U.day(b.day), [a, z] = ctx.span(b); if (!day || day < P.today(s)) throw bad('اختار النهارده أو يوم جاي');
    const to = [...new Set([...ctx.audience(req, b.to), u.id])], title = need(b.title, 'اكتب موضوع الاجتماع', 120), hit = clashes(req, to, day, a, z);
    if (hit.length && !b.force) return res.json({ clashes: hit });
    const n = tx(() => { const m = id(q('INSERT INTO meetings (school_id, title, day, start, end, place, agenda, by_id) VALUES (?,?,?,?,?,?,?,?)').run(s.id, title, day, a, z, text(b.place, 80), text(b.agenda, 3000), u.id)); for (const i of to) { q('INSERT INTO meeting_people (meeting_id, user_id, reply) VALUES (?,?,?)').run(m, i, i === u.id ? 'yes' : null); if (i !== u.id) N.notify(s, i, `اجتماع: ${title}`, `${day} · ${a}${b.place ? ` · ${text(b.place, 80)}` : ''}`, '#/meetings', day === P.today(s)); } return m; });
    res.json({ id: n });
  });
  app.post('/api/meetings/:id', auth(), mod('meetings'), (req, res) => {
    const s = req.school, u = req.user, m = own(req, 'meetings', req.params.id), b = req.body, me = q('SELECT * FROM meeting_people WHERE meeting_id = ? AND user_id = ?').get(m.id, u.id), ppl = () => q('SELECT user_id id FROM meeting_people WHERE meeting_id = ?').all(m.id);
    tx(() => {
      if (['yes', 'no'].includes(b.reply)) {
        if (!me) throw new HttpError(403, 'انت مش مدعو للاجتماع ده'); if (m.day < P.today(s) || m.cancelled) throw bad('الاجتماع عدّى أو اتلغى');
        q('UPDATE meeting_people SET reply = ?, reason = ? WHERE meeting_id = ? AND user_id = ?').run(b.reply, b.reply === 'no' ? need(b.reason, 'اكتب السبب', 200) : '', m.id, u.id); if (b.reply === 'no' && m.by_id !== u.id) N.notify(s, m.by_id, `${u.name} مش هيحضر`, `${m.title}: ${text(b.reason, 200)}`, '#/meetings'); return;
      }
      if (m.by_id !== u.id && !isManager(u)) throw new HttpError(403, 'مش من صلاحياتك');
      if (b.cancel) { q('UPDATE meetings SET cancelled = 1 WHERE id = ?').run(m.id); for (const x of ppl()) if (x.id !== u.id) N.notify(s, x.id, 'الاجتماع اتلغى', `${m.title} · ${m.day}`, '#/meetings', true); return; }
      if (b.minutes !== undefined) { // المحضر، ومين حضر، وقرارات بتتحول لمهام
        if (m.day > P.today(s)) throw bad('الاجتماع لسه ميعاده ما جاش');
        q('UPDATE meetings SET minutes = ? WHERE id = ?').run(need(b.minutes, 'اكتب اللي اتفقتوا عليه', 8000), m.id); const came = new Set((b.came || []).map(Number)); for (const x of ppl()) { q('UPDATE meeting_people SET came = ? WHERE meeting_id = ? AND user_id = ?').run(came.has(x.id) ? 1 : 0, m.id, x.id); if (x.id !== u.id) N.notify(s, x.id, 'محضر الاجتماع نزل', m.title, '#/meetings'); }
      }
    });
    res.json({ ok: true });
  });

  // ---------- حجز المعامل والأماكن ----------
  app.get('/api/places', auth(), mod('rooms'), (req, res) => {
    const s = req.school, u = req.user, day = U.day(req.query.day) || P.today(s), sch = P.schedule(s, day), rows = q('SELECT b.*, u.name, c.name class FROM bookings b JOIN users u ON u.id = b.user_id LEFT JOIN classes c ON c.id = b.class_id WHERE b.school_id = ? AND b.day = ?').all(s.id, day), manage = allowed(s, u, 'room');
    const st = P.dayState(s, day);
    res.json({ day, off: sch.off && sch.title, periods: sch.periods, manage, rooms: q('SELECT * FROM rooms WHERE school_id = ? ORDER BY active DESC, id').all(s.id).map((r) => ({ ...r, cells: sch.periods.map((p) => { const b = rows.find((x) => x.room_id === r.id && x.period === p.n); return b ? { id: b.id, name: b.name, class: b.class, note: b.note, mine: b.user_id === u.id } : null; }) })), slots: st.mine(u.id).map((x) => ({ period: x.period, class: x.class, class_id: x.class_id })), classes: q('SELECT id, name FROM classes WHERE school_id = ? ORDER BY name').all(s.id) });
  });
  app.post('/api/places', auth(), can('room'), mod('rooms'), (req, res) => { const b = req.body, v = [need(b.name, 'اكتب اسم المكان', 60), text(b.kind, 40), b.capacity ? num(b.capacity, { min: 1, max: 2000, int: true, name: 'السعة' }) : null, b.active === undefined || b.active ? 1 : 0]; if (b.id) q('UPDATE rooms SET name = ?, kind = ?, capacity = ?, active = ? WHERE id = ?').run(...v, own(req, 'rooms', b.id).id); else q('INSERT INTO rooms (name, kind, capacity, active, school_id) VALUES (?,?,?,?,?)').run(...v, req.school.id); res.json({ ok: true }); });
  app.post('/api/bookings', auth(), mod('rooms'), (req, res) => {
    const s = req.school, u = req.user, b = req.body, r = own(req, 'rooms', b.room_id), day = U.day(b.day), until = U.day(b.until) || day, p = num(b.period, { min: 1, max: 12, int: true, name: 'الحصة' }), cls = b.class_id ? own(req, 'classes', b.class_id).id : null;
    if (!r.active) throw bad('المكان ده مقفول'); if (!day || day < P.today(s)) throw bad('اختار النهارده أو يوم جاي'); if (until < day || until > addDays(day, 130)) throw bad('تاريخ النهاية مش صحيح');
    if (until !== day && !allowed(s, u, 'room')) throw bad('الحجز المتكرر من الإدارة بس');
    const out = tx(() => { let n = 0; const skipped = []; for (let d = day; d <= until; d = addDays(d, 7)) { const sch = P.schedule(s, d); if (sch.off || p > sch.periods.length || q('SELECT 1 FROM bookings WHERE room_id = ? AND day = ? AND period = ?').get(r.id, d, p)) { if (until === day) throw bad(sch.off ? 'اليوم ده إجازة' : p > sch.periods.length ? 'رقم الحصة أكبر من حصص اليوم' : 'المكان اتحجز في الحصة دي قبل كده'); skipped.push(d); continue; } q('INSERT INTO bookings (school_id, room_id, day, period, user_id, class_id, note) VALUES (?,?,?,?,?,?,?)').run(s.id, r.id, d, p, u.id, cls, text(b.note, 200)); n++; } if (!n) throw bad('كل الأيام دي مش متاحة'); return { n, skipped }; });
    res.json(out);
  });
  app.post('/api/bookings/:id/cancel', auth(), mod('rooms'), (req, res) => { const b = own(req, 'bookings', req.params.id); if (b.user_id !== req.user.id && !allowed(req.school, req.user, 'room')) throw new HttpError(403, 'مش من صلاحياتك'); if (b.day < P.today(req.school)) throw bad('اليوم ده عدّى'); q('DELETE FROM bookings WHERE id = ?').run(b.id); if (b.user_id !== req.user.id) N.notify(req.school, b.user_id, 'حجزك اتلغى', `${own(req, 'rooms', b.room_id).name} · ${b.day} · الحصة ${b.period}`, '#/rooms', true); res.json({ ok: true }); });

  // ---------- العهدة ----------
  const log = (a, detail, by) => q('INSERT INTO asset_log (asset_id, detail, by_id, at) VALUES (?,?,?,?)').run(a, detail, by, P.iso());
  app.get('/api/assets', auth(), mod('assets'), (req, res) => {
    const s = req.school, u = req.user, manage = allowed(s, u, 'asset'), rows = q('SELECT a.*, u.name holder FROM assets a LEFT JOIN users u ON u.id = a.holder_id WHERE a.school_id = ? ORDER BY a.name, a.code').all(s.id).filter((a) => manage || a.holder_id === u.id);
    res.json({ manage, list: rows.map((a) => ({ ...a, log: q('SELECT l.detail, l.at, u.name FROM asset_log l LEFT JOIN users u ON u.id = l.by_id WHERE l.asset_id = ? ORDER BY l.id DESC LIMIT 12').all(a.id) })), staff: manage ? q('SELECT id, name FROM users WHERE school_id = ? AND active = 1 ORDER BY name').all(s.id) : [] });
  });
  app.post('/api/assets', auth(), can('asset'), mod('assets'), (req, res) => {
    const s = req.school, b = req.body, old = b.id && own(req, 'assets', b.id), h = b.holder_id ? own(req, 'users', b.holder_id) : null, st = ['good', 'repair', 'lost'].includes(b.state) ? b.state : 'good', v = [need(b.name, 'اكتب اسم الحاجة', 80), text(b.code, 40), text(b.place, 60), st, h?.id ?? null];
    if (h && !h.active) throw bad('الشخص ده ساب المدرسة');
    tx(() => {
      const moved = (old?.holder_id ?? null) !== (h?.id ?? null), n = old ? old.id : id(q('INSERT INTO assets (school_id, name) VALUES (?,?)').run(s.id, v[0]));
      q('UPDATE assets SET name = ?, code = ?, place = ?, state = ?, holder_id = ?, got_at = CASE WHEN ? THEN ? ELSE got_at END, ok_at = CASE WHEN ? THEN NULL ELSE ok_at END WHERE id = ?').run(...v, moved ? 1 : 0, h ? P.today(s) : null, moved ? 1 : 0, n);
      if (moved) { log(n, h ? `اتسلمت لـ ${h.name}` : old ? `رجعت من ${ctx.nameOf(old.holder_id)}` : 'اتضافت للمخزن', req.user.id); if (h) N.notify(s, h.id, 'عهدة جديدة باسمك', `${v[0]}. افتح العهدة وأكد إنك استلمتها`, '#/assets'); } else if (!old) log(n, 'اتضافت للمخزن', req.user.id);
      if (old && old.state !== st) log(n, { good: 'سليمة', repair: 'في الصيانة', lost: 'ضايعة' }[st], req.user.id);
    });
    res.json({ ok: true });
  });
  app.post('/api/assets/:id/confirm', auth(), mod('assets'), (req, res) => { const a = own(req, 'assets', req.params.id); if (a.holder_id !== req.user.id) throw new HttpError(403, 'العهدة دي مش باسمك'); if (!a.ok_at) { q('UPDATE assets SET ok_at = ? WHERE id = ?').run(P.iso(), a.id); log(a.id, 'أكد الاستلام', req.user.id); } res.json({ ok: true }); });

  // ---------- مكتبة الملفات ----------
  const docSees = (u, d) => !d.subject_id || leads(u, d.subject_id) || !!q('SELECT 1 FROM teaches WHERE user_id = ? AND subject_id = ?').get(u.id, d.subject_id);
  const docFor = (s, d) => (d.subject_id ? q('SELECT DISTINCT u.id, u.name FROM teaches t JOIN users u ON u.id = t.user_id WHERE t.subject_id = ? AND u.active = 1 AND u.id != ? ORDER BY u.name').all(d.subject_id, d.by_id) : q('SELECT id, name FROM users WHERE school_id = ? AND active = 1 AND id != ? ORDER BY name').all(s.id, d.by_id));
  ctx.docsDue = (s, u) => q('SELECT * FROM docs WHERE school_id = ? AND must_read = 1 AND by_id != ? AND id NOT IN (SELECT doc_id FROM doc_reads WHERE user_id = ?)').all(s.id, u.id, u.id).filter((d) => docFor(s, d).some((x) => x.id === u.id));
  app.get('/api/docs', auth(), mod('docs'), (req, res) => {
    const s = req.school, u = req.user, due = new Set(ctx.docsDue(s, u).map((d) => d.id));
    res.json({ add: allowed(s, u, 'doc'), list: q('SELECT d.*, f.name file, f.mime, f.size, b.name subject, u.name owner FROM docs d LEFT JOIN files f ON f.id = d.file_id LEFT JOIN subjects b ON b.id = d.subject_id JOIN users u ON u.id = d.by_id WHERE d.school_id = ? ORDER BY d.id DESC LIMIT 400').all(s.id).filter((d) => docSees(u, d)).map((d) => { const boss = d.by_id === u.id || isManager(u), who = boss && d.must_read ? docFor(s, d) : null, seen = who && new Set(q('SELECT user_id id FROM doc_reads WHERE doc_id = ?').all(d.id).map((r) => r.id)); return { ...d, boss, due: due.has(d.id), of: who?.length, read: who?.filter((x) => seen.has(x.id)).length, left: who?.filter((x) => !seen.has(x.id)).map((x) => x.name) }; }), subjects: q('SELECT id, name FROM subjects WHERE school_id = ?').all(s.id).filter((b) => isManager(u) || leads(u, b.id) || q('SELECT 1 FROM teaches WHERE user_id = ? AND subject_id = ?').get(u.id, b.id)) });
  });
  app.post('/api/docs', auth(), can('doc'), mod('docs'), (req, res) => {
    const s = req.school, u = req.user, b = req.body, f = b.file_id ? own(req, 'files', b.file_id) : null, link = ctx.httpsLink(b.link), sub = b.subject_id ? own(req, 'subjects', b.subject_id) : null; if (!f && !link) throw bad('ارفع ملف أو حط رابط'); if (f && (f.user_id !== u.id || f.private)) throw bad('الملف مش موجود');
    if (!sub && u.role !== 'principal' && !isManager(u)) throw bad('اختار المادة'); if (sub && !docSees(u, { subject_id: sub.id })) throw new HttpError(403, 'دي مش مادتك');
    const must = b.must_read && u.role !== 'teacher' ? 1 : 0, title = need(b.title, 'اكتب اسم الملف', 120);
    tx(() => { const n = id(q('INSERT INTO docs (school_id, title, folder, subject_id, file_id, link, must_read, by_id, at) VALUES (?,?,?,?,?,?,?,?,?)').run(s.id, title, text(b.folder, 40), sub?.id ?? null, f?.id ?? null, link, must, u.id, P.iso())); if (must) for (const x of docFor(s, { subject_id: sub?.id, by_id: u.id })) N.notify(s, x.id, 'ملف محتاج تقراه وتأكد', title, '#/docs'); return n; }); res.json({ ok: true });
  });
  app.post('/api/docs/:id', auth(), mod('docs'), (req, res) => { const d = own(req, 'docs', req.params.id), u = req.user; if (!docSees(u, d)) throw new HttpError(403, 'مش من صلاحياتك'); if (req.body.remove) { if (d.by_id !== u.id && !isManager(u)) throw new HttpError(403, 'مش من صلاحياتك'); tx(() => { q('DELETE FROM docs WHERE id = ?').run(d.id); if (d.file_id) q('DELETE FROM files WHERE id = ?').run(d.file_id); audit(req, 'doc', `حذف ${d.title}`); }); } else q('INSERT OR IGNORE INTO doc_reads (doc_id, user_id, at) VALUES (?,?,?)').run(d.id, u.id, P.iso()); res.json({ ok: true }); });

  // ---------- الاستطلاعات ----------
  const pollOpen = (s, p) => !p.closed && (!p.until || p.until >= P.today(s));
  app.get('/api/polls', auth(), mod('polls'), (req, res) => {
    const s = req.school, u = req.user, of = q('SELECT COUNT(*) n FROM users WHERE school_id = ? AND active = 1').get(s.id).n;
    res.json({ create: allowed(s, u, 'poll'), list: q('SELECT p.*, u.name owner FROM polls p JOIN users u ON u.id = p.by_id WHERE p.school_id = ? ORDER BY p.closed, p.id DESC LIMIT 60').all(s.id).map((p) => { const v = q('SELECT v.choice, v.user_id, u.name FROM votes v JOIN users u ON u.id = v.user_id WHERE v.poll_id = ?').all(p.id), opts = JSON.parse(p.options), me = v.find((x) => x.user_id === u.id), boss = p.by_id === u.id || isManager(u), open = pollOpen(s, p), show = !!me || boss || !open; return { id: p.id, question: p.question, secret: p.secret, until: p.until, owner: p.owner, open, boss, voted: v.length, of, mine: me ? me.choice : null, options: opts.map((o, i) => ({ text: o, n: show ? v.filter((x) => x.choice === i).length : null, names: show && !p.secret ? v.filter((x) => x.choice === i).map((x) => x.name) : null })) }; }) });
  });
  app.post('/api/polls', auth(), can('poll'), mod('polls'), (req, res) => { const s = req.school, b = req.body, o = String(b.options || '').split('\n').map((x) => text(x, 80)).filter(Boolean).slice(0, 10); if (o.length < 2) throw bad('اكتب اختيارين على الأقل، كل واحد في سطر'); const until = U.day(b.until); if (until && until < P.today(s)) throw bad('اختار يوم جاي'); const qn = need(b.question, 'اكتب السؤال', 200); tx(() => { q('INSERT INTO polls (school_id, question, options, secret, until, by_id, at) VALUES (?,?,?,?,?,?,?)').run(s.id, qn, JSON.stringify(o), b.secret ? 1 : 0, until, req.user.id, P.iso()); for (const x of q('SELECT id FROM users WHERE school_id = ? AND active = 1 AND id != ?').all(s.id, req.user.id)) N.notify(s, x.id, 'استطلاع جديد', qn, '#/polls'); }); res.json({ ok: true }); });
  app.post('/api/polls/:id', auth(), mod('polls'), (req, res) => { const p = own(req, 'polls', req.params.id), u = req.user; if (req.body.close) { if (p.by_id !== u.id && !isManager(u)) throw new HttpError(403, 'مش من صلاحياتك'); q('UPDATE polls SET closed = 1 WHERE id = ?').run(p.id); } else { if (!pollOpen(req.school, p)) throw bad('الاستطلاع اتقفل'); q('INSERT INTO votes (poll_id, user_id, choice) VALUES (?,?,?) ON CONFLICT (poll_id, user_id) DO UPDATE SET choice = excluded.choice').run(p.id, u.id, num(req.body.choice, { min: 0, max: JSON.parse(p.options).length - 1, int: true, name: 'الاختيار' })); } res.json({ ok: true }); });

  // ---------- المناسبات، وتقويم يتزامن مع الموبايل ----------
  app.get('/api/events', auth(), mod('events'), (req, res) => {
    const s = req.school, u = req.user, m = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month) ? req.query.month : P.monthOf(P.today(s)), a = `${m}-01`, z = `${m}-31`, off = prefs(s).off, days = [];
    const add = (from, to, o) => days.push({ from, to, ...o });
    for (const e of q('SELECT * FROM events WHERE school_id = ? AND from_day <= ? AND to_day >= ?').all(s.id, z, a)) add(e.from_day, e.to_day, { t: 'event', id: e.id, kind: e.kind, title: e.title, place: e.place, body: e.body });
    for (const c of q('SELECT c.*, b.name bell FROM calendar c LEFT JOIN bells b ON b.id = c.bell_id WHERE c.school_id = ? AND c.day BETWEEN ? AND ? ORDER BY day').all(s.id, a, z)) add(c.day, c.day, { t: c.bell ? 'season' : 'holiday', title: c.title });
    if (!off.includes('meetings')) for (const x of q('SELECT m.* FROM meetings m JOIN meeting_people p ON p.meeting_id = m.id WHERE p.user_id = ? AND m.cancelled = 0 AND m.day BETWEEN ? AND ?').all(u.id, a, z)) add(x.day, x.day, { t: 'meeting', title: x.title, at: x.start });
    if (!off.includes('duty')) for (const x of q('SELECT d.day, p.name, p.start FROM duties d JOIN duty_points p ON p.id = d.point_id WHERE d.user_id = ? AND d.day BETWEEN ? AND ?').all(u.id, a, z)) add(x.day, x.day, { t: 'duty', title: x.name, at: x.start });
    if (!off.includes('exams')) for (const x of q('SELECT e.* FROM invigilators i JOIN exams e ON e.id = i.exam_id WHERE i.user_id = ? AND e.day BETWEEN ? AND ?').all(u.id, a, z)) add(x.day, x.day, { t: 'exam', title: `ملاحظة ${x.room}`, at: x.start });
    if (!off.includes('tasks')) for (const x of q('SELECT t.title, t.due FROM task_people p JOIN tasks t ON t.id = p.task_id WHERE p.user_id = ? AND p.done_at IS NULL AND t.due BETWEEN ? AND ?').all(u.id, a, z)) add(x.due, x.due, { t: 'task', title: x.title });
    res.json({ month: m, today: P.today(s), manage: allowed(s, u, 'event'), weekend: P.settings(s).weekend, days });
  });
  app.post('/api/events', auth(), can('event'), mod('events'), (req, res) => { const s = req.school, b = req.body, old = b.id && own(req, 'events', b.id); if (b.remove && old) { q('DELETE FROM events WHERE id = ?').run(old.id); return res.json({ ok: true }); } const a = U.day(b.from_day), z = U.day(b.to_day) || a; if (!a || z < a) throw bad('التاريخ غير صحيح'); const v = [need(b.title, 'اكتب اسم المناسبة', 100), ['trip', 'party', 'exam', 'training', 'visit', 'other'].includes(b.kind) ? b.kind : 'other', a, z, text(b.place, 80), text(b.body, 1000)]; if (old) q('UPDATE events SET title = ?, kind = ?, from_day = ?, to_day = ?, place = ?, body = ? WHERE id = ?').run(...v, old.id); else tx(() => { q('INSERT INTO events (title, kind, from_day, to_day, place, body, school_id) VALUES (?,?,?,?,?,?,?)').run(...v, s.id); if (b.tell) for (const x of q('SELECT id FROM users WHERE school_id = ? AND active = 1 AND id != ?').all(s.id, req.user.id)) N.notify(s, x.id, v[0], a, '#/events'); }); res.json({ ok: true }); });
  app.post('/api/ical', auth(), (req, res) => { const u = req.user; q("INSERT OR IGNORE INTO user_prefs (user_id, data) VALUES (?, '{}')").run(u.id); let t = q('SELECT ical FROM user_prefs WHERE user_id = ?').get(u.id).ical; if (!t || req.body.fresh) { t = crypto.randomBytes(20).toString('hex'); q('UPDATE user_prefs SET ical = ? WHERE user_id = ?').run(t, u.id); } res.json({ path: `/ical/${t}.ics` }); });
  app.get('/ical/:f', (req, res) => {
    throttle(`ic:${req.ip}`, 600); const t = /^([a-f0-9]{40})\.ics$/.exec(req.params.f)?.[1], u = t && q('SELECT u.* FROM user_prefs p JOIN users u ON u.id = p.user_id WHERE p.ical = ? AND u.active = 1').get(t); if (!u) return res.status(404).end();
    const s = q('SELECT * FROM schools WHERE id = ?').get(u.school_id), today = P.today(s), a = addDays(today, -14), out = [], esc = (x) => String(x || '').replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n'), utc = (d, h) => new Date(P.at(s, d, h)).toISOString().replace(/[-:]|\.\d+/g, ''), day = (d) => d.replace(/-/g, '');
    const fold = (l) => { const o = []; let cur = ''; for (const c of l) { if (Buffer.byteLength(cur + c) > 73) { o.push(cur); cur = ' '; } cur += c; } return [...o, cur].join('\r\n'); };
    const ev = (k, title, d1, d2, h1, h2, place) => out.push('BEGIN:VEVENT', `UID:${k}@school-${s.id}`, `DTSTAMP:${utc(today, '00:00')}`, ...(h1 ? [`DTSTART:${utc(d1, h1)}`, `DTEND:${utc(d1, h2)}`] : [`DTSTART;VALUE=DATE:${day(d1)}`, `DTEND;VALUE=DATE:${day(addDays(d2, 1))}`]), fold(`SUMMARY:${esc(title)}`), ...(place ? [fold(`LOCATION:${esc(place)}`)] : []), 'END:VEVENT');
    for (const e of q('SELECT * FROM events WHERE school_id = ? AND to_day >= ?').all(s.id, a)) ev(`e${e.id}`, e.title, e.from_day, e.to_day, null, null, e.place);
    for (const c of q('SELECT * FROM calendar WHERE school_id = ? AND day >= ? AND bell_id IS NULL').all(s.id, a)) ev(`c${day(c.day)}`, c.title, c.day, c.day);
    for (const m of q('SELECT m.* FROM meetings m JOIN meeting_people p ON p.meeting_id = m.id WHERE p.user_id = ? AND m.cancelled = 0 AND m.day >= ?').all(u.id, a)) ev(`m${m.id}`, m.title, m.day, m.day, m.start, m.end, m.place);
    for (const d of q('SELECT d.id, d.day, p.name, p.start, p.end FROM duties d JOIN duty_points p ON p.id = d.point_id WHERE d.user_id = ? AND d.day >= ?').all(u.id, a)) ev(`d${d.id}`, `إشراف: ${d.name}`, d.day, d.day, d.start, d.end);
    for (const x of q('SELECT e.* FROM invigilators i JOIN exams e ON e.id = i.exam_id WHERE i.user_id = ? AND e.day >= ?').all(u.id, a)) ev(`x${x.id}`, `ملاحظة: ${x.title}`, x.day, x.day, x.start, x.end, x.room);
    res.set('Content-Type', 'text/calendar; charset=utf-8').send(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//School//AR', fold(`X-WR-CALNAME:${esc(s.name)}`), ...out, 'END:VCALENDAR', ''].join('\r\n'));
  });

  // ---------- صندوق المقترحات: من غير أي أثر لصاحبها ----------
  const boxView = (b) => ({ id: b.id, kind: b.kind, body: b.body, day: b.day, answer: b.answer, answered_on: b.answered_on });
  app.get('/api/box', auth(), mod('box'), (req, res) => { const see = allowed(req.school, req.user, 'box'); res.json({ see, list: see ? q('SELECT * FROM box WHERE school_id = ? ORDER BY answer IS NOT NULL, id DESC LIMIT 200').all(req.school.id).map(boxView) : [] }); });
  app.post('/api/box', auth(), mod('box'), (req, res) => {
    throttle(`box:${req.user.id}`, 6); const s = req.school, body = need(req.body.body, 'اكتب رسالتك', 2000), code = [...crypto.randomBytes(10)].map((x) => 'ABCDEFGHJKMNPQRSTVWXYZ23456789'[x % 30]).join('');
    q('INSERT INTO box (school_id, code_hash, kind, body, day) VALUES (?,?,?,?,?)').run(s.id, U.sha(code), ['idea', 'issue', 'thanks'].includes(req.body.kind) ? req.body.kind : 'idea', body, P.today(s));
    for (const x of q('SELECT * FROM users WHERE school_id = ? AND active = 1').all(s.id)) if (allowed(s, x, 'box')) N.notify(s, x.id, 'رسالة جديدة في صندوق المقترحات', '', '#/box'); res.json({ code });
  });
  app.post('/api/box/check', auth(), mod('box'), (req, res) => { throttle(`boxc:${req.user.id}`, 20); const b = q('SELECT * FROM box WHERE school_id = ? AND code_hash = ?').get(req.school.id, U.sha(text(req.body.code, 20).toUpperCase())); if (!b) throw new HttpError(404, 'الكود ده مش موجود'); res.json(boxView(b)); });
  app.post('/api/box/:id/answer', auth(), can('box'), mod('box'), (req, res) => { const b = own(req, 'box', req.params.id); q('UPDATE box SET answer = ?, answered_on = ? WHERE id = ?').run(need(req.body.answer, 'اكتب الرد', 1000), P.today(req.school), b.id); res.json({ ok: true }); });
};
