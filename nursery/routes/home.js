// أول شاشة لكل دور، التقارير، والإعدادات
module.exports = (ctx) => {
  const { app, q, id, iso, U, S, auth, audit, cfg, loc, child, guardians, claim, inside, ledger, totals, medsDue, clashes, progress, playState, timeline, att } = ctx;
  const { need } = U;

  // اللي محتاج قرار من المديرة النهارده، الأهم الأول
  app.get('/api/home', auth('manager'), (req, res) => {
    const n = req.nursery, l = loc(n), d = l.day, g = ledger(n, l.month, d), late = g.rows.filter((r) => r.late), todo = [], one = (sql, ...a) => q(sql).get(...a).n;
    const add = (k, tone, count, title, note, link, extra = {}) => { if (count) todo.push({ k, tone, count, title, note, link, ...extra }); };
    const hot = q("SELECT c.id, c.name, MAX(CAST(l.value AS REAL)) v, r.name room FROM logs l JOIN children c ON c.id = l.child_id LEFT JOIN rooms r ON r.id = c.room_id JOIN attendance a ON a.child_id = c.id AND a.day = l.day WHERE l.nursery_id = ? AND l.day = ? AND l.kind = 'temp' AND a.status = 'in' GROUP BY c.id HAVING v >= ?").all(n.id, d, cfg(n).fever);
    for (const h of hot) add('hot', 'r', 1, `${h.name} حرارته ${h.v}`, `فصل ${h.room}، وولي الأمر اتبلغ`, `#/child/${h.id}`, { icon: 'thermometer' });
    for (const m of medsDue(req, d).filter((x) => x.late && !x.given)) add('med', 'r', 1, `دوا ${m.child} اتأخر`, `${m.name}، ميعاده ${m.time}`, '#/care', { icon: 'pill' });
    const rooms = q('SELECT * FROM rooms WHERE nursery_id = ? AND active = 1 ORDER BY id').all(n.id).map((r) => ctx.roomView(n, r));
    for (const r of rooms.filter((x) => x.short)) add('short', 'r', 1, `فصل ${r.name} محتاج مدرسة`, `الأطفال: ${r.in}، المدرسات: ${r.here}`, '#/rooms', { icon: 'users' });
    const inn = rooms.flatMap((r) => r.kids.filter((k) => k.st === 'in').map((k) => ({ ...k, room: r.name }))), cl = clashes(n, d, inn);
    if (cl.length) add('food', 'r', cl.length, `حساسية من أكل النهارده: ${[...new Set(cl.map((c) => c.name))].slice(0, 3).join('، ')}`, cl[0].body, '#/care', { icon: 'utensils' });
    const ps = q("SELECT p.name, p.relation, c.name child FROM persons p JOIN children c ON c.id = p.child_id WHERE p.nursery_id = ? AND p.status = 'pending' ORDER BY p.id").all(n.id);
    if (ps.length) add('person', 'y', ps.length, ps.length === 1 ? `حد جديد هيستلم ${ps[0].child}` : `أشخاص جداد للاستلام: ${ps.length}`, ps.map((p) => p.name).slice(0, 3).join('، '), '#/gate', { icon: 'shield-alert' });
    const cm = q("SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM payments WHERE nursery_id = ? AND status = 'claimed'").get(n.id);
    add('claim', 'y', cm.n, `تحويلات محتاجة تأكيد: ${cm.n}`, '', '#/fees', { icon: 'receipt', money: cm.s });
    add('late', 'y', late.length, `أطفال متأخرين في المصاريف: ${late.length}`, '', '#/fees', { icon: 'wallet', money: late.reduce((a, r) => a + r.late, 0), remind: true });
    const w = one("SELECT COUNT(*) n FROM posts WHERE nursery_id = ? AND status = 'wait'", n.id); add('post', 'y', w, `أنشطة مستنية موافقتك: ${w}`, '', '#/posts', { icon: 'camera' });
    const mw = one("SELECT COUNT(*) n FROM meds WHERE nursery_id = ? AND status = 'pending'", n.id); add('medw', 'y', mw, `طلبات دوا مستنية: ${mw}`, '', '#/care', { icon: 'pill' });
    const ld = one("SELECT COUNT(*) n FROM leads WHERE nursery_id = ? AND stage IN ('new','visit','wait') AND next_day <= ?", n.id, d); add('lead', 'g', ld, `طلبات تقديم ميعادها النهارده: ${ld}`, '', '#/leads', { icon: 'user-plus' });
    const del = one('SELECT COUNT(*) n FROM users WHERE nursery_id = ? AND delete_asked IS NOT NULL AND active = 1', n.id); add('del', 'g', del, `طلبات حذف حساب: ${del}`, '', '#/settings/people', { icon: 'user-x' });
    res.json({ todo, inside: inside(n), rooms: rooms.map((r) => ({ id: r.id, name: r.name, pic: r.pic, color: r.color, in: r.in, total: r.kids.length, here: r.here, lead: r.staff[0]?.name || '', theme: r.plan?.theme || '', letter: r.plan?.letter || '' })), kpi: totals(g.inv, l.month),
      coming: q("SELECT c.id, c.name, a.eta, a.eta_who FROM attendance a JOIN children c ON c.id = a.child_id WHERE a.nursery_id = ? AND a.day = ? AND a.status = 'in' AND a.eta IS NOT NULL ORDER BY a.eta").all(n.id, d),
      birthdays: q("SELECT id, name, birth FROM children WHERE nursery_id = ? AND status = 'active' AND birth IS NOT NULL").all(n.id).map((c) => ({ ...c, d: [0, 1, 2, 3, 4, 5, 6].find((i) => U.addDays(d, i).slice(5) === c.birth.slice(5)) })).filter((c) => c.d !== undefined).sort((a, b) => a.d - b.d) });
  });

  app.get('/api/p/home/:id', auth(), (req, res) => {
    const n = req.nursery, c = child(req, req.params.id, { parent: true, staff: false }), l = loc(n), p = progress(c), open = req.g.sees_fees ? ctx.openOf(c.id, l.day) : [];
    const w = c.room_id && q('SELECT theme, letter, number, body, games FROM weeks WHERE room_id = ? AND week = ?').get(c.room_id, ctx.weekOf(l.day));
    res.json({ day: l.day, att: att(c.id, l.day) || null, list: timeline(n, c, l.day), areas: p.areas, letters: p.letters.known, play: playState(c, l.day), week: w ? { ...w, games: JSON.parse(w.games) } : null, menu: ctx.menuOf(n, l.day), clash: clashes(n, l.day, [c]).map((x) => x.meal),
      note: q("SELECT l.note, l.at, u.name who FROM logs l JOIN users u ON u.id = l.by_id WHERE l.child_id = ? AND l.kind = 'note' ORDER BY l.id DESC LIMIT 1").get(c.id) || null, cover: q("SELECT f.id FROM files f JOIN posts p ON p.id = f.ref AND f.kind = 'post' JOIN post_kids k ON k.post_id = p.id WHERE k.child_id = ? AND p.status = 'live' ORDER BY f.id DESC LIMIT 1").get(c.id)?.id || null,
      fees: req.g.sees_fees ? { left: open.reduce((a, i) => a + i.left, 0), late: open.filter((i) => i.state === 'late').reduce((a, i) => a + i.left, 0), next: open[0] || null, claimed: q("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE child_id = ? AND status = 'claimed'").get(c.id).s } : null, can_pickup: !!req.g.can_pickup, consent: { photo_ok: c.photo_ok, group_ok: c.group_ok },
      unread: q("SELECT COUNT(*) n FROM messages WHERE nursery_id = ? AND room = ? AND user_id != ? AND id > COALESCE((SELECT last_id FROM reads WHERE nursery_id = ? AND room = ? AND user_id = ?), 0)").get(n.id, `c:${c.id}`, req.user.id, n.id, `c:${c.id}`, req.user.id).n });
  });

  // ---------- التقارير ----------
  app.get('/api/reports-all', auth('manager'), (req, res) => {
    const n = req.nursery, d = loc(n).day, days = []; for (let i = 45; i >= 0 && days.length < 60; i--) { const x = U.addDays(d, -i); if (!U.countryOf(n.country).weekend.includes(U.weekday(x))) days.push(x); }
    const a = new Map(q("SELECT day, SUM(status != 'absent') came, COUNT(*) n FROM attendance WHERE nursery_id = ? AND day >= ? GROUP BY day").all(n.id, U.addDays(d, -45)).map((r) => [r.day, r]));
    const kids = q("SELECT c.id, c.birth, c.gender, c.joined, c.room_id FROM children c WHERE c.nursery_id = ? AND c.status = 'active'").all(n.id), ages = {}; for (const c of kids) { const y = Math.floor((U.ageMonths(c.birth, d) ?? 0) / 12); ages[y] = (ages[y] || 0) + 1; }
    res.json({ days: days.slice(-20).map((x) => ({ day: x, came: a.get(x)?.came || 0, n: a.get(x)?.n || 0 })), rooms: q('SELECT id, name, pic, color, capacity FROM rooms WHERE nursery_id = ? AND active = 1 ORDER BY id').all(n.id).map((r) => { const m = q("SELECT SUM(a.status != 'absent') came, COUNT(*) n FROM attendance a JOIN children c ON c.id = a.child_id WHERE c.room_id = ? AND a.day >= ?").get(r.id, U.addDays(d, -30)); return { ...r, kids: kids.filter((k) => k.room_id === r.id).length, pct: m.n ? Math.round(m.came / m.n * 100) : null }; }), ages, girls: kids.filter((k) => k.gender === 'f').length, boys: kids.filter((k) => k.gender === 'm').length, total: kids.length,
      absent: q("SELECT c.id, c.name, r.name room, COUNT(*) n FROM attendance a JOIN children c ON c.id = a.child_id LEFT JOIN rooms r ON r.id = c.room_id WHERE a.nursery_id = ? AND a.day >= ? AND a.day <= ? AND a.status = 'absent' AND c.status = 'active' GROUP BY c.id HAVING n >= 3 ORDER BY n DESC LIMIT 10").all(n.id, U.addDays(d, -30), d),
      staff: q("SELECT u.id, u.name, SUM(s.status = 'in') i, SUM(s.status = 'absent') a, SUM(s.status = 'leave') l FROM users u LEFT JOIN staff_days s ON s.user_id = u.id AND s.day >= ? WHERE u.nursery_id = ? AND u.role != 'parent' AND u.active = 1 GROUP BY u.id ORDER BY u.name").all(U.addDays(d, -30), n.id), parents: q("SELECT COUNT(*) n, SUM(pass IS NOT NULL) j FROM users WHERE nursery_id = ? AND role = 'parent' AND active = 1").get(n.id),
      leads: q('SELECT stage, COUNT(*) n FROM leads WHERE nursery_id = ? GROUP BY stage').all(n.id), plays: q('SELECT game, COUNT(*) n FROM plays WHERE nursery_id = ? AND day >= ? GROUP BY game ORDER BY n DESC').all(n.id, U.addDays(d, -30)) });
  });
  app.get('/api/export/children', auth('manager'), (req, res) => {
    const n = req.nursery, d = loc(n).day; audit(req, 'نزّل كشف الأطفال');
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="children.csv"' });
    res.send(U.csv([['الطفل', 'الفصل', 'تاريخ الميلاد', 'السن بالشهور', 'تاريخ الدخول', 'ولي الأمر', 'الموبايل', 'الحساسية'], ...q("SELECT c.*, r.name room FROM children c LEFT JOIN rooms r ON r.id = c.room_id WHERE c.nursery_id = ? AND c.status = 'active' ORDER BY c.name").all(n.id).map((c) => { const g = guardians(c.id)[0]; return [c.name, c.room || '', c.birth || '', U.ageMonths(c.birth, d) ?? '', c.joined, g?.name || '', g?.phone || '', JSON.parse(c.allergies).map((a) => S.ALLERGENS[a]).join('، ')]; })]));
  });

  // ---------- الإعدادات ----------
  app.get('/api/settings', auth('manager'), (req, res) => res.json({ name: req.nursery.name, country: req.nursery.country, ...cfg(req.nursery), plans: q('SELECT p.*, (SELECT COUNT(*) FROM children c WHERE c.plan_id = p.id AND c.status = \'active\') n FROM plans p WHERE p.nursery_id = ? ORDER BY p.active DESC, p.amount').all(req.nursery.id) }));
  app.post('/api/settings', auth('manager'), (req, res) => {
    const n = req.nursery, b = { ...req.body }; if (b.logo_file) b.logo = claim(req, b.logo_file, 'logo', n.id); else if (b.logo !== null) delete b.logo;
    const s = S.clean(n, b); q('UPDATE nurseries SET name = ?, settings = ? WHERE id = ?').run(b.name === undefined ? n.name : need(b.name, 'اكتب اسم الحضانة', 100), JSON.stringify(s), n.id); audit(req, 'غيّر الإعدادات', Object.keys(req.body).join('، ')); res.json({ ok: true });
  });
  app.get('/api/people', auth('manager', 'reception'), (req, res) => res.json({ list: q("SELECT id, name, phone, seen_at, pass IS NOT NULL joined, delete_asked FROM users WHERE nursery_id = ? AND active = 1 AND id IN (SELECT user_id FROM guardians) ORDER BY delete_asked IS NULL, joined, name").all(req.nursery.id).map((u) => ({ ...u, kids: q('SELECT c.name FROM guardians g JOIN children c ON c.id = g.child_id WHERE g.user_id = ?').all(u.id).map((c) => c.name) })) }));
  app.get('/api/audit', auth('manager'), (req, res) => res.json({ list: q('SELECT a.*, u.name who FROM audit a LEFT JOIN users u ON u.id = a.user_id WHERE a.nursery_id = ? ORDER BY a.id DESC LIMIT 200').all(req.nursery.id) }));
};
