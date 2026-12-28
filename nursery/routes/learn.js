// التعليم: المهارات والتقييم، خطة الأسبوع، الألعاب ونتايجها، صوت المدرسة، وتقرير الطفل
const { AREAS } = require('../lib/skills');
const GAMES = { letters: 'letters', listen: 'letters', trace: 'letters', english: 'letters', count: 'numbers', bigger: 'numbers', pattern: 'numbers', colors: 'think', shadow: 'think', odd: 'think', memory: 'think', feelings: 'social' };
const STICKER = 5; // النجوم المطلوبة لكل ملصق

module.exports = (ctx) => {
  const { app, q, tx, id, iso, U, auth, own, audit, cfg, loc, child, kids, guardianOf, roomsOf, tellParents, claim } = ctx;
  const { bad, HttpError, need, text, num } = U;

  // ---------- المهارات والتقييم ----------
  const skillsOf = (nid) => q('SELECT id, area, name FROM skills WHERE nursery_id = ? AND active = 1 ORDER BY sort, id').all(nid);
  function progress(c) {
    const list = skillsOf(c.nursery_id), got = new Map(q('SELECT skill_id, level, at FROM assess WHERE child_id = ?').all(c.id).map((r) => [r.skill_id, r]));
    const areas = Object.entries(AREAS).map(([k, name]) => { const l = list.filter((s) => s.area === k), done = l.filter((s) => got.has(s.id)); return { k, name, total: l.length, seen: done.length, got: l.filter((s) => got.get(s.id)?.level === 2).length, pct: l.length ? Math.round(done.reduce((a, s) => a + got.get(s.id).level, 0) / (l.length * 2) * 100) : 0 }; }).filter((a) => a.total);
    return { areas, skills: list.map((s) => ({ ...s, level: got.get(s.id)?.level ?? null, at: got.get(s.id)?.at || null })), letters: mastery(c.id) };
  }
  // الحروف اللي الطفل عرفها من لعبه: 3 محاولات أو أكتر و80% صح
  function mastery(cid) {
    const m = {}; for (const p of q("SELECT game, items FROM plays WHERE child_id = ? AND game IN ('letters','listen','trace')").all(cid)) for (const [k, [g, t]] of Object.entries(JSON.parse(p.items))) { m[k] ||= [0, 0]; m[k][0] += g; m[k][1] += t; }
    return { known: Object.keys(m).filter((k) => m[k][1] >= 3 && m[k][0] / m[k][1] >= 0.8), trying: Object.keys(m).filter((k) => !(m[k][1] >= 3 && m[k][0] / m[k][1] >= 0.8)) };
  }
  app.get('/api/progress/:id', auth(), (req, res) => { const c = child(req, req.params.id, { parent: true }); res.json({ ...progress(c), ...playState(c, loc(req.nursery).day), reports: q('SELECT id, title, at, seen_at FROM reports WHERE child_id = ? ORDER BY id DESC').all(c.id), recent: q('SELECT game, level, good, total, stars, secs, place, at FROM plays WHERE child_id = ? ORDER BY id DESC LIMIT 12').all(c.id) }); });
  app.get('/api/skills', auth('manager', 'teacher'), (req, res) => res.json({ areas: AREAS, list: skillsOf(req.nursery.id) }));
  app.post('/api/skills', auth('manager'), (req, res) => {
    const b = req.body; if (b.del) { q('UPDATE skills SET active = 0 WHERE id = ?').run(own(req, 'skills', b.del).id); return res.json({ ok: true }); }
    const v = [U.pick(b.area, Object.keys(AREAS), 'اختار المجال'), need(b.name, 'اكتب المهارة', 80)];
    if (b.id) q('UPDATE skills SET area = ?, name = ? WHERE id = ?').run(...v, own(req, 'skills', b.id).id); else q('INSERT INTO skills (area, name, nursery_id, sort) VALUES (?,?,?,999)').run(...v, req.nursery.id); res.json({ ok: true });
  });
  // تقييم الفصل على مهارة واحدة، أو طفل واحد على كل المهارات
  app.get('/api/assess', auth('manager', 'teacher'), (req, res) => {
    const s = own(req, 'skills', req.query.skill), r = own(req, 'rooms', req.query.room); if (req.user.role === 'teacher' && !roomsOf(req.user).includes(r.id)) throw new HttpError(404, 'الفصل: مش موجود');
    res.json({ list: q("SELECT c.id, c.name, c.gender, c.photo, a.level, a.at FROM children c LEFT JOIN assess a ON a.child_id = c.id AND a.skill_id = ? WHERE c.room_id = ? AND c.status = 'active' ORDER BY c.name").all(s.id, r.id) });
  });
  app.post('/api/assess', auth('manager', 'teacher'), (req, res) => {
    const c = child(req, req.body.child_id), s = own(req, 'skills', req.body.skill_id), old = q('SELECT level FROM assess WHERE child_id = ? AND skill_id = ?').get(c.id, s.id), lv = U.pick(Number(req.body.level), [0, 1, 2]);
    q('INSERT INTO assess (child_id, skill_id, level, at, by_id) VALUES (?,?,?,?,?) ON CONFLICT (child_id, skill_id) DO UPDATE SET level = excluded.level, at = excluded.at, by_id = excluded.by_id').run(c.id, s.id, lv, iso(), req.user.id);
    if (lv === 2 && old?.level !== 2) tellParents(c, `${c.name}: ${s.name}`, { body: 'مهارة جديدة اتعلمها', link: `#/grow/${c.id}`, icon: 'sparkles' }); res.json({ ok: true });
  });
  app.post('/api/stars', auth('manager', 'teacher'), (req, res) => {
    const list = kids(req, req.body.ids), why = need(req.body.why, 'اكتب النجمة دي على إيه', 80), k = num(req.body.n || 1, { min: 1, max: 5, int: true, name: 'عدد النجوم' });
    for (const c of list) { q('INSERT INTO stars (nursery_id, child_id, n, why, by_id, at) VALUES (?,?,?,?,?,?)').run(c.nursery_id, c.id, k, why, req.user.id, iso()); tellParents(c, `نجمة جديدة لـ ${c.name}`, { body: why, link: `#/day/${c.id}`, icon: 'star' }); } res.json({ done: list.length });
  });
  app.post('/api/reports', auth('manager', 'teacher'), (req, res) => {
    const c = child(req, req.body.child_id), p = progress(c), m = q("SELECT SUM(status != 'absent') came, SUM(status = 'absent') away FROM attendance WHERE child_id = ? AND day >= ?").get(c.id, U.addDays(loc(req.nursery).day, -90));
    const r = id(q('INSERT INTO reports (nursery_id, child_id, title, good, next, data, by_id, at) VALUES (?,?,?,?,?,?,?,?)').run(c.nursery_id, c.id, need(req.body.title, 'اكتب عنوان التقرير', 60), need(req.body.good, 'اكتب بيتميز في إيه', 600), need(req.body.next, 'اكتب هنشتغل على إيه', 600), JSON.stringify({ areas: p.areas, letters: p.letters.known, came: m.came || 0, away: m.away || 0 }), req.user.id, iso()));
    tellParents(c, `تقرير ${c.name} جاهز`, { body: text(req.body.title, 60), link: `#/report/${r}`, icon: 'file-heart' }); res.json({ id: r });
  });
  app.get('/api/reports/:id', auth(), (req, res) => {
    const r = own(req, 'reports', req.params.id), c = child(req, r.child_id, { parent: true }); if (req.g && !r.seen_at) q('UPDATE reports SET seen_at = ? WHERE id = ?').run(iso(), r.id);
    res.json({ ...r, data: JSON.parse(r.data), child: c.name, gender: c.gender, birth: c.birth, photo: c.photo, room: q('SELECT name FROM rooms WHERE id = ?').get(c.room_id)?.name || '', who: q('SELECT name FROM users WHERE id = ?').get(r.by_id).name, nursery: req.nursery.name });
  });

  // ---------- خطة الأسبوع ----------
  app.get('/api/week/:room', auth(), (req, res) => {
    const r = own(req, 'rooms', req.params.room), ok = req.user.role === 'manager' || roomsOf(req.user).includes(r.id) || q('SELECT 1 FROM guardians g JOIN children c ON c.id = g.child_id WHERE g.user_id = ? AND c.room_id = ?').get(req.user.id, r.id); if (!ok) throw new HttpError(404, 'الفصل: مش موجود');
    const w = ctx.weekOf(U.day(req.query.week) || loc(req.nursery).day), x = q('SELECT * FROM weeks WHERE room_id = ? AND week = ?').get(r.id, w); res.json({ week: w, plan: x ? { ...x, games: JSON.parse(x.games) } : null });
  });
  app.post('/api/week/:room', auth('manager', 'teacher'), (req, res) => {
    const r = own(req, 'rooms', req.params.room), b = req.body; if (req.user.role === 'teacher' && !roomsOf(req.user).includes(r.id)) throw new HttpError(404, 'الفصل: مش موجود');
    const w = ctx.weekOf(U.day(b.week) || loc(req.nursery).day), letter = text(b.letter, 1); if (letter && !/^[\u0621-\u064A]$/.test(letter)) throw bad('اكتب حرف واحد');
    q('INSERT INTO weeks (room_id, week, theme, letter, number, color, body, games, by_id) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (room_id, week) DO UPDATE SET theme = excluded.theme, letter = excluded.letter, number = excluded.number, color = excluded.color, body = excluded.body, games = excluded.games, by_id = excluded.by_id').run(r.id, w, text(b.theme, 80), letter, b.number ? num(b.number, { min: 1, max: 20, int: true, name: 'الرقم' }) : null, text(b.color, 20), text(b.body, 800), JSON.stringify([].concat(b.games || []).filter((g) => Object.hasOwn(GAMES, g))), req.user.id); res.json({ ok: true });
  });

  // ---------- الألعاب ----------
  function playState(c, d) {
    const n = q('SELECT * FROM nurseries WHERE id = ?').get(c.nursery_id), limit = (c.play_min ?? cfg(n).game_min) * 60, used = q("SELECT COALESCE(SUM(secs),0) s FROM plays WHERE child_id = ? AND day = ? AND place = 'home'").get(c.id, d).s;
    const earned = q('SELECT COALESCE(SUM(stars),0) s FROM plays WHERE child_id = ?').get(c.id).s + q('SELECT COALESCE(SUM(n),0) s FROM stars WHERE child_id = ?').get(c.id).s, st = q('SELECT pic FROM stickers WHERE child_id = ? ORDER BY at').all(c.id).map((x) => x.pic), age = U.ageMonths(c.birth, d) ?? 48;
    const base = age < 42 ? 1 : age < 60 ? 2 : 3, level = {}, best = {};
    for (const g of Object.keys(GAMES)) { const l = q('SELECT stars, level FROM plays WHERE child_id = ? AND game = ? ORDER BY id DESC LIMIT 3').all(c.id, g); let lv = l[0]?.level || base; if (l.length === 3 && l.every((x) => x.level === lv && x.stars === 3)) lv = Math.min(3, lv + 1); else if (l.length >= 2 && l.slice(0, 2).every((x) => x.level === lv && x.stars <= 1)) lv = Math.max(1, lv - 1); level[g] = lv; best[g] = q('SELECT COALESCE(MAX(stars),0) s FROM plays WHERE child_id = ? AND game = ?').get(c.id, g).s; }
    return { limit, used, left: Math.max(0, limit - used), stars: earned, free: earned - st.length * STICKER, price: STICKER, stickers: st, level, best };
  }
  app.get('/api/play/:id', auth(), (req, res) => {
    const c = child(req, req.params.id, { parent: true }), d = loc(req.nursery).day, w = c.room_id && q('SELECT letter, number, color, theme, games FROM weeks WHERE room_id = ? AND week = ?').get(c.room_id, ctx.weekOf(d));
    res.json({ child: { id: c.id, name: c.name, gender: c.gender }, ...playState(c, d), off: JSON.parse(c.play_off), week: w ? { ...w, games: JSON.parse(w.games) } : null, known: mastery(c.id), voices: Object.fromEntries(q('SELECT k, file FROM voices WHERE nursery_id = ?').all(req.nursery.id).map((v) => [v.k, v.file])), home: !!req.g });
  });
  app.post('/api/play', auth(), (req, res) => {
    const b = req.body, c = child(req, b.child_id, { parent: true }), n = req.nursery; if (!Object.hasOwn(GAMES, b.game)) throw bad('اللعبة مش موجودة'); ctx.throttle(`play:${req.user.id}`, 300);
    const total = num(b.total, { min: 1, max: 40, int: true }), good = num(b.good, { max: total, int: true }), secs = Math.min(1800, num(b.secs, { max: 86400, int: true })), key = /^[a-z0-9-]{8,60}$/i.test(b.key || '') ? `${c.id}:${b.key}` : null;
    const items = Object.fromEntries(Object.entries(b.items || {}).slice(0, 40).filter(([k, v]) => k.length <= 8 && Array.isArray(v) && v.length === 2 && v.every((x) => Number.isInteger(x) && x >= 0 && x <= 40)));
    const r = good / total, stars = r >= 0.85 ? 3 : r >= 0.6 ? 2 : 1;
    // لعبة اتلعبت من غير نت ممكن توصل مرتين: المفتاح بيمنع التكرار
    q('INSERT OR IGNORE INTO plays (nursery_id, child_id, game, level, good, total, stars, secs, items, place, day, at, key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(n.id, c.id, b.game, num(b.level, { min: 1, max: 3, int: true }), good, total, stars, secs, JSON.stringify(items), req.g ? 'home' : 'class', loc(n).day, iso(), key);
    res.json({ stars, ...playState(c, loc(n).day), known: mastery(c.id) });
  });
  app.post('/api/play/:id/sticker', auth(), (req, res) => {
    const c = child(req, req.params.id, { parent: true }), d = loc(req.nursery).day, pic = String(req.body.pic || ''); if (!/^[a-z0-9-]{2,40}$/.test(pic)) throw bad('اختار ملصق');
    if (playState(c, d).free < STICKER) throw bad('محتاج نجوم أكتر'); q('INSERT INTO stickers (child_id, pic, at) VALUES (?,?,?)').run(c.id, pic, iso()); res.json(playState(c, d));
  });
  app.post('/api/p/play/:id', auth(), (req, res) => { const c = child(req, req.params.id, { parent: true, staff: false }); q('UPDATE children SET play_min = ?, play_off = ? WHERE id = ?').run(num(req.body.play_min, { min: 5, max: 120, int: true, name: 'وقت اللعب' }), JSON.stringify([].concat(req.body.play_off || []).filter((g) => Object.hasOwn(GAMES, g))), c.id); res.json({ ok: true }); });
  // تسجيل صوت المدرسة لكل حرف أو كلمة
  app.get('/api/voices', auth('manager', 'teacher'), (req, res) => res.json({ list: q('SELECT v.k, v.file, u.name who FROM voices v JOIN users u ON u.id = v.by_id WHERE v.nursery_id = ?').all(req.nursery.id) }));
  app.post('/api/voices', auth('manager', 'teacher'), (req, res) => {
    const k = String(req.body.k || ''), n = req.nursery; if (!/^(l|w|say):[\p{L}\p{N} ._-]{1,40}$/u.test(k)) throw bad('طلب غير صحيح');
    tx(() => { const old = q('SELECT file FROM voices WHERE nursery_id = ? AND k = ?').get(n.id, k); if (req.body.del) { q('DELETE FROM voices WHERE nursery_id = ? AND k = ?').run(n.id, k); } else { const f = claim(req, req.body.file, 'voice', null, 'audio'); if (!f) throw bad('سجّل الصوت الأول'); q('INSERT INTO voices (nursery_id, k, file, by_id) VALUES (?,?,?,?) ON CONFLICT (nursery_id, k) DO UPDATE SET file = excluded.file, by_id = excluded.by_id').run(n.id, k, f, req.user.id); } if (old) q('DELETE FROM files WHERE id = ?').run(old.file); }); res.json({ ok: true });
  });
  // ملخص الفصل للمدرسة: مين محتاج مساعدة في إيه
  app.get('/api/learn', auth('manager', 'teacher'), (req, res) => {
    const n = req.nursery, d = loc(n).day, from = U.addDays(d, -7), mine = req.user.role === 'teacher' ? roomsOf(req.user) : q('SELECT id FROM rooms WHERE nursery_id = ? AND active = 1').all(n.id).map((r) => r.id);
    res.json({ rooms: mine.map((r) => { const rm = q('SELECT id, name, pic, color FROM rooms WHERE id = ?').get(r), ks = q("SELECT * FROM children WHERE room_id = ? AND status = 'active' ORDER BY name").all(r), w = q('SELECT * FROM weeks WHERE room_id = ? AND week = ?').get(r, ctx.weekOf(d));
      return { ...rm, week: w ? { ...w, games: JSON.parse(w.games) } : null, kids: ks.map((c) => { const p = progress(c), g = q('SELECT COUNT(*) n, COALESCE(SUM(stars),0) s, COALESCE(SUM(secs),0) t FROM plays WHERE child_id = ? AND day >= ?').get(c.id, from); return { id: c.id, name: c.name, gender: c.gender, photo: c.photo, areas: p.areas.map(({ k, pct }) => ({ k, pct })), letters: p.letters.known.length, plays: g.n, secs: g.t }; }) }; }), areas: AREAS, voices: q('SELECT COUNT(*) n FROM voices WHERE nursery_id = ?').get(n.id).n });
  });
  Object.assign(ctx, { progress, playState, GAMES });
};
