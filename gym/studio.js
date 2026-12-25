// v8: هوية الصالة والتخصيص، الباقات المرنة، تمارين المدرب، تمرين يبنيه العضو، الجري والمشي، الاستشفاء، الإصابات،
// قياسات الجسم، مجتمع الصالة، الفعاليات، النقاط والمكافآت، زميل التمرين، حجز المرافق، تصاريح الضيوف
const crypto = require('node:crypto');
const QRCode = require('qrcode');

const PHOTOS = ['gym', 'hall', 'group', 'cardio', 'cross', 'yoga', 'arms', 'legs', 'chest', 'back', 'core', 'shoulders', 'food'];
const AREAS = ['knee', 'lower_back', 'shoulder', 'wrist', 'elbow', 'ankle', 'neck', 'hip'];
const LEVELS = [[0, 'مبتدئ', 'Rookie'], [200, 'نشيط', 'Active'], [500, 'مثابر', 'Committed'], [1000, 'بطل', 'Champion'], [2000, 'أسطورة', 'Legend']];
const FIELD_TYPES = ['text', 'number', 'date', 'select'];
const WIDGETS = ['banner', 'kpis', 'income', 'week', 'lists', 'extras', 'birthdays', 'risk'];
const FAC_KINDS = ['court', 'locker', 'towel', 'sauna', 'pool', 'rack', 'room'];
const HOME_SECS = ['today', 'classes', 'extras', 'sub', 'coach', 'promo'];
const MEASURES = ['chest', 'arm', 'waist', 'hips', 'thigh', 'calf', 'neck'];
const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.toLowerCase() : '');
const json = (v, d) => { try { return JSON.parse(v); } catch { return d; } };
const code6 = () => crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase();

module.exports = function studio(app, h) {
  const { db, q, auth, memberFor, HttpError, bad, text, today, isDay, notify, nowLocal } = h;
  const full = (u) => u.role === 'owner' && u.perm !== 'reception';
  const needFull = (u) => { if (!full(u)) throw new HttpError(403, 'غير مسموح'); };
  const ownersOf = (g) => q("SELECT id FROM users WHERE gym_id = ? AND role = 'owner' AND active = 1").all(g).map((r) => r.id);
  const imgOf = (data, max = 900_000) => {
    if (!data) return null;
    const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(data));
    if (!m) throw bad('الصورة غير صالحة');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > max) throw bad('الصورة كبيرة');
    return buf;
  };
  const sendImg = (res, buf) => { if (!buf) throw new HttpError(404, 'مفيش صورة'); res.set('Content-Type', buf[0] === 0x89 ? 'image/png' : buf[0] === 0x52 ? 'image/webp' : 'image/jpeg').set('Cache-Control', 'private, max-age=86400').send(buf); };
  const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
  const addDay = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const monthStart = () => today().slice(0, 8) + '01';

  /* ---------- 1) هوية الصالة ---------- */
  app.put('/api/brand', auth('owner'), (req, res) => {
    needFull(req.user);
    const b = req.body || {}, g = req.user.gym_id;
    q('UPDATE gyms SET brand_color = ?, app_name = ?, tagline = ?, login_photo = ?, guest_max = ? WHERE id = ?')
      .run(hex(b.brand_color), text(b.app_name, 40), text(b.tagline, 80), PHOTOS.includes(b.login_photo) ? b.login_photo : 'gym', Math.max(0, Math.min(10, Math.floor(Number(b.guest_max ?? 2)) || 0)), g);
    res.json({ ok: true });
  });
  app.post('/api/brand/logo', auth('owner'), (req, res) => {
    needFull(req.user);
    const buf = imgOf(req.body?.photo, 600_000);
    q('UPDATE gyms SET logo = ?, logo_v = logo_v + 1 WHERE id = ?').run(buf, req.user.gym_id);
    res.json({ ok: true });
  });
  app.delete('/api/brand/logo', auth('owner'), (req, res) => { needFull(req.user); q('UPDATE gyms SET logo = NULL, logo_v = logo_v + 1 WHERE id = ?').run(req.user.gym_id); res.json({ ok: true }); });
  // اللوجو بيتعرض في شاشة الدخول كمان، فمش محتاج تسجيل دخول
  app.get('/api/gym-logo/:id', (req, res) => sendImg(res, q('SELECT logo FROM gyms WHERE id = ?').get(Number(req.params.id))?.logo));
  app.put('/api/dash', auth('owner'), (req, res) => {
    const list = (Array.isArray(req.body?.widgets) ? req.body.widgets : []).filter((w) => WIDGETS.includes(w));
    q('UPDATE gyms SET dash = ? WHERE id = ?').run(JSON.stringify([...new Set(list)]), req.user.gym_id);
    res.json({ ok: true });
  });

  /* ---------- 2) تفضيلات العضو ---------- */
  app.put('/api/me/look', auth(), (req, res) => {
    const b = req.body || {}, cur = json(q('SELECT prefs FROM users WHERE id = ?').get(req.user.id).prefs, {}) || {};
    const next = { ...cur };
    if ('accent' in b) next.accent = hex(b.accent);
    if ('size' in b) next.size = ['s', 'm', 'l', 'xl'].includes(b.size) ? b.size : 'm';
    if ('unit' in b) next.unit = b.unit === 'lb' ? 'lb' : 'kg';
    if ('start' in b) next.start = /^[a-z/]{0,20}$/.test(b.start || '') ? b.start : '';
    if ('order' in b) next.order = (Array.isArray(b.order) ? b.order : []).filter((x, i, a) => HOME_SECS.includes(x) && a.indexOf(x) === i);
    if ('density' in b) next.density = b.density === 'compact' ? 'compact' : 'cozy';
    q('UPDATE users SET prefs = ? WHERE id = ?').run(JSON.stringify(next), req.user.id);
    res.json({ ok: true, prefs: next });
  });

  /* ---------- 4) الحقول الإضافية والباقات المرنة ---------- */
  app.put('/api/fields', auth('owner'), (req, res) => {
    needFull(req.user);
    const list = (Array.isArray(req.body?.fields) ? req.body.fields : []).slice(0, 12).map((f, i) => ({
      key: /^[a-z0-9_]{1,20}$/.test(f?.key || '') ? f.key : 'f' + (i + 1), label: text(f?.label, 40), type: FIELD_TYPES.includes(f?.type) ? f.type : 'text',
      opts: f?.type === 'select' ? (Array.isArray(f.opts) ? f.opts : String(f.opts || '').split(/[,،]/)).map((o) => text(o, 30)).filter(Boolean).slice(0, 12) : [],
    })).filter((f) => f.label);
    q('UPDATE gyms SET fields = ? WHERE id = ?').run(JSON.stringify(list), req.user.gym_id);
    res.json({ ok: true, fields: list });
  });
  app.get('/api/members/:id/fields', auth('owner', 'coach'), (req, res) => {
    const m = memberFor(req, req.params.id);
    res.json({ defs: json(q('SELECT fields FROM gyms WHERE id = ?').get(req.user.gym_id).fields, []), values: json(q('SELECT fields FROM users WHERE id = ?').get(m.id).fields, {}) });
  });
  app.put('/api/members/:id/fields', auth('owner'), (req, res) => {
    const m = memberFor(req, req.params.id), defs = json(q('SELECT fields FROM gyms WHERE id = ?').get(req.user.gym_id).fields, []), b = req.body?.values || {}, out = {};
    for (const d of defs) { const v = b[d.key]; if (v == null || v === '' || (d.type === 'select' && !d.opts.includes(v))) continue; out[d.key] = d.type === 'number' ? Number(v) || 0 : text(String(v), 120); }
    q('UPDATE users SET fields = ? WHERE id = ?').run(JSON.stringify(out), m.id);
    res.json({ ok: true });
  });
  app.get('/api/plans/all', auth('owner'), (req, res) => res.json(q('SELECT * FROM plans WHERE gym_id = ? AND active = 1 ORDER BY kind, days').all(req.user.gym_id)));
  // قواعد الحضور حسب نوع الباقة
  const planOf = (s) => (s?.plan_id ? q('SELECT * FROM plans WHERE id = ?').get(s.plan_id) : null);
  app.locals.planCheck = (s, nl, force) => {
    const p = planOf(s);
    if (!p) return;
    if (p.kind === 'visits') {
      const left = s.visits_left ?? p.visits ?? 0;
      if (left <= 0) throw new HttpError(409, 'خلصت زيارات باقتك، جدّد عشان تكمل');
    }
    if (p.kind === 'offpeak' && !force && p.hours) {
      const [a, b] = p.hours.split('-');
      if (nl.hm < a || nl.hm >= b) throw new HttpError(409, `باقتك بتسمح بالدخول من ${a} لـ ${b} بس`);
    }
  };
  app.locals.afterCheckin = (s) => {
    const p = planOf(s);
    if (p?.kind === 'visits') q('UPDATE subscriptions SET visits_left = COALESCE(visits_left, ?) - 1 WHERE id = ?').run(p.visits || 0, s.id);
  };
  app.get('/api/member/plan-rules', auth('member'), (req, res) => {
    const s = q('SELECT * FROM subscriptions WHERE member_id = ? ORDER BY end_date DESC LIMIT 1').get(req.user.id), p = planOf(s);
    res.json(p ? { kind: p.kind, visits: p.visits, visits_left: p.kind === 'visits' ? s.visits_left ?? p.visits : null, hours: p.hours, note: p.note } : null);
  });

  /* ---------- 5) تمارين المدرب الخاصة ---------- */
  app.get('/api/custom-ex', auth(), (req, res) => {
    res.json(q('SELECT c.id, c.name, c.muscle, c.equip, c.steps, c.tips, c.video, c.photo IS NOT NULL has_photo, c.by_user, u.name by_name FROM custom_exercises c JOIN users u ON u.id = c.by_user WHERE c.gym_id = ? AND c.active = 1 ORDER BY c.id DESC').all(req.user.gym_id));
  });
  app.post('/api/custom-ex', auth('owner', 'coach'), (req, res) => {
    const b = req.body || {}, name = text(b.name, 60);
    if (!name) throw bad('اكتب اسم التمرين');
    const video = text(b.video, 200);
    if (video && !/^https:\/\/((www\.|m\.)?youtube\.com|youtu\.be|vimeo\.com)\//.test(video)) throw bad('حط لينك يوتيوب أو فيميو');
    const id = Number(q('INSERT INTO custom_exercises (gym_id, by_user, name, muscle, equip, steps, tips, video, photo) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(req.user.gym_id, req.user.id, name, text(b.muscle, 20) || 'full', text(b.equip, 30), text(b.steps, 800), text(b.tips, 400), video, imgOf(b.photo)).lastInsertRowid);
    res.json({ id });
  });
  app.delete('/api/custom-ex/:id', auth('owner', 'coach'), (req, res) => {
    const c = q('SELECT * FROM custom_exercises WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!c) throw new HttpError(404, 'غير موجود');
    if (req.user.role === 'coach' && c.by_user !== req.user.id) throw new HttpError(403, 'غير مسموح');
    q('UPDATE custom_exercises SET active = 0 WHERE id = ?').run(c.id);
    res.json({ ok: true });
  });
  app.get('/api/custom-ex-photo/:id', auth(), (req, res) => sendImg(res, q('SELECT photo FROM custom_exercises WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id)?.photo));

  /* ---------- 6) تمرين يبنيه العضو ---------- */
  const cleanEx = (arr) => (Array.isArray(arr) ? arr : []).slice(0, 20).map((x) => ({ name: text(x?.name, 60), sets: Math.max(1, Math.min(10, Math.floor(Number(x?.sets)) || 3)), reps: text(String(x?.reps ?? '10'), 12) || '10', rest: Math.max(0, Math.min(300, Math.floor(Number(x?.rest)) || 60)) })).filter((x) => x.name);
  app.post('/api/member/own-workouts', auth('member'), (req, res) => {
    const b = req.body || {}, ex = cleanEx(b.exercises), title = text(b.title, 60);
    if (!title) throw bad('اكتب اسم التمرين');
    if (!ex.length) throw bad('اختار تمرين واحد على الأقل');
    const id = Number(q('INSERT INTO workouts (gym_id, member_id, coach_id, title, day, exercises, own) VALUES (?,?,NULL,?,?,?,1)').run(req.user.gym_id, req.user.id, title, text(b.day, 12) || null, JSON.stringify(ex)).lastInsertRowid);
    if (req.user.coach_id) notify(req.user.gym_id, [req.user.coach_id], `${req.user.name} عمل تمرين بنفسه`, title, `#/member/${req.user.id}`, 'dumbbell', 'own-' + id);
    res.json({ id });
  });
  app.put('/api/member/own-workouts/:id', auth('member'), (req, res) => {
    const w = q('SELECT id FROM workouts WHERE id = ? AND member_id = ? AND own = 1').get(Number(req.params.id), req.user.id);
    if (!w) throw new HttpError(404, 'التمرين غير موجود');
    const b = req.body || {}, ex = cleanEx(b.exercises);
    if (!ex.length) throw bad('اختار تمرين واحد على الأقل');
    q('UPDATE workouts SET title = ?, day = ?, exercises = ? WHERE id = ?').run(text(b.title, 60) || 'تمريني', text(b.day, 12) || null, JSON.stringify(ex), w.id);
    res.json({ ok: true });
  });
  app.delete('/api/member/own-workouts/:id', auth('member'), (req, res) => { q('DELETE FROM workouts WHERE id = ? AND member_id = ? AND own = 1').run(Number(req.params.id), req.user.id); res.json({ ok: true }); });
  app.get('/api/member/own-workouts', auth('member'), (req, res) => res.json(q('SELECT id, title, day, exercises FROM workouts WHERE member_id = ? AND own = 1 ORDER BY id DESC').all(req.user.id).map((w) => ({ ...w, exercises: json(w.exercises, []) }))));

  /* ---------- 10) الجري والمشي ---------- */
  app.post('/api/member/runs', auth('member'), (req, res) => {
    const b = req.body || {}, meters = num(b.meters, 50, 200000), secs = num(b.secs, 30, 86400);
    if (meters == null || secs == null) throw bad('المسافة أو الوقت غير صحيح');
    if (meters / secs > 12) throw bad('السرعة دي مش منطقية');
    const path = (Array.isArray(b.path) ? b.path : []).slice(0, 2000).filter((p) => Array.isArray(p) && p.length >= 2).map((p) => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5]);
    const id = Number(q('INSERT INTO runs (gym_id, member_id, day, kind, meters, secs, path) VALUES (?,?,?,?,?,?,?)').run(req.user.gym_id, req.user.id, today(), ['run', 'walk', 'bike'].includes(b.kind) ? b.kind : 'run', Math.round(meters), Math.round(secs), JSON.stringify(path)).lastInsertRowid);
    res.json({ id });
  });
  app.get('/api/member/runs', auth('member'), (req, res) => {
    const rows = q('SELECT id, day, kind, meters, secs, path FROM runs WHERE member_id = ? ORDER BY id DESC LIMIT 60').all(req.user.id).map((r) => ({ ...r, path: json(r.path, []) }));
    const month = q('SELECT COALESCE(SUM(meters), 0) m, COUNT(*) n, COALESCE(SUM(secs), 0) s FROM runs WHERE member_id = ? AND day >= ?').get(req.user.id, monthStart());
    const board = q(`SELECT u.id, u.name, u.photo_v, SUM(r.meters) m FROM runs r JOIN users u ON u.id = r.member_id WHERE r.gym_id = ? AND r.day >= ? GROUP BY u.id ORDER BY m DESC LIMIT 10`).all(req.user.gym_id, monthStart())
      .map((r) => ({ ...r, name: r.name.split(' ')[0] }));
    res.json({ runs: rows, month, board });
  });
  app.delete('/api/member/runs/:id', auth('member'), (req, res) => { q('DELETE FROM runs WHERE id = ? AND member_id = ?').run(Number(req.params.id), req.user.id); res.json({ ok: true }); });

  /* ---------- 11) الاستشفاء ---------- */
  function recoveryOf(m, day) {
    const r = q('SELECT * FROM recovery WHERE member_id = ? AND day = ?').get(m.id, day);
    const sleep = q("SELECT value FROM habit_logs WHERE member_id = ? AND key = 'sleep' AND day IN (?, ?) ORDER BY day DESC LIMIT 1").get(m.id, day, addDay(day, -1))?.value ?? null;
    const sets = q('SELECT COUNT(*) n FROM workout_sets WHERE member_id = ? AND day >= ?').get(m.id, addDay(day, -1)).n
      + q('SELECT COALESCE(SUM(sets), 0) n FROM workout_sessions WHERE member_id = ? AND day >= ? AND id NOT IN (SELECT DISTINCT session_id FROM workout_sets)').get(m.id, addDay(day, -1)).n;
    const km = q('SELECT COALESCE(SUM(meters), 0) m FROM runs WHERE member_id = ? AND day >= ?').get(m.id, addDay(day, -1)).m / 1000;
    let score = 70; const why = [];
    if (sleep != null) { score += (Math.min(sleep, 9) - 7) * 8; why.push(sleep >= 7 ? ['moon', 'نمت كويس'] : ['moon', 'نومك أقل من 7 ساعات']); }
    if (r) { score += -(r.soreness - 2) * 7 + (r.energy - 3) * 6 - (r.stress - 2) * 5; if (r.soreness >= 4) why.push(['activity', 'عضلاتك واجعاك']); if (r.energy >= 4) why.push(['zap', 'طاقتك عالية']); if (r.stress >= 4) why.push(['brain', 'ضغطك عالي']); }
    const load = sets + km * 3;
    if (load > 30) { score -= Math.min(18, (load - 30) * 0.6); why.push(['dumbbell', 'تمرين تقيل آخر يومين']); }
    score = Math.max(5, Math.min(100, Math.round(score)));
    const advice = score >= 75 ? ['جاهز للتقيل', 'Ready for a hard session', 'النهارده يومك: زوّد الأوزان أو جرّب رقم جديد'] : score >= 50 ? ['تمرين متوسط', 'Moderate session', 'اتمرن عادي، وركّز على الطريقة الصح والإطالة'] : ['يوم راحة نشطة', 'Active recovery', 'مشي خفيف أو يوجا وإطالة، ونام بدري'];
    return { day, score, checkin: r || null, sleep, load: Math.round(load), why, advice };
  }
  app.get('/api/member/recovery', auth('member'), (req, res) => {
    const t = today();
    res.json({ ...recoveryOf(req.user, t), week: Array.from({ length: 7 }, (_, i) => { const d = addDay(t, i - 6); return { day: d, score: recoveryOf(req.user, d).score }; }) });
  });
  app.post('/api/member/recovery', auth('member'), (req, res) => {
    const b = req.body || {}, v = (x) => Math.max(1, Math.min(5, Math.round(Number(x)) || 3));
    q('INSERT INTO recovery (member_id, day, soreness, energy, stress) VALUES (?,?,?,?,?) ON CONFLICT(member_id, day) DO UPDATE SET soreness = excluded.soreness, energy = excluded.energy, stress = excluded.stress')
      .run(req.user.id, today(), v(b.soreness), v(b.energy), v(b.stress));
    res.json(recoveryOf(req.user, today()));
  });
  app.get('/api/members/:id/recovery', auth('owner', 'coach'), (req, res) => res.json(recoveryOf(memberFor(req, req.params.id), today())));

  /* ---------- 12) الإصابات ---------- */
  const injuriesOf = (id) => q('SELECT * FROM injuries WHERE member_id = ? ORDER BY healed_at IS NOT NULL, since DESC').all(id);
  app.get('/api/member/injuries', auth('member'), (req, res) => res.json(injuriesOf(req.user.id)));
  app.get('/api/members/:id/injuries', auth('owner', 'coach'), (req, res) => res.json(injuriesOf(memberFor(req, req.params.id).id)));
  app.post('/api/member/injuries', auth('member'), (req, res) => {
    const b = req.body || {};
    if (!AREAS.includes(b.area)) throw bad('اختار مكان الإصابة');
    const id = Number(q('INSERT INTO injuries (member_id, area, note, since) VALUES (?,?,?,?)').run(req.user.id, b.area, text(b.note, 300), isDay(b.since) ? b.since : today()).lastInsertRowid);
    if (req.user.coach_id) notify(req.user.gym_id, [req.user.coach_id], `${req.user.name} سجّل إصابة`, text(b.note, 80) || b.area, `#/member/${req.user.id}`, 'bandage', 'inj-' + id);
    res.json({ id });
  });
  app.put('/api/member/injuries/:id', auth('member'), (req, res) => {
    q('UPDATE injuries SET healed_at = ? WHERE id = ? AND member_id = ?').run(req.body?.healed ? today() : null, Number(req.params.id), req.user.id);
    res.json({ ok: true });
  });
  app.delete('/api/member/injuries/:id', auth('member'), (req, res) => { q('DELETE FROM injuries WHERE id = ? AND member_id = ?').run(Number(req.params.id), req.user.id); res.json({ ok: true }); });

  /* ---------- 13) قياسات الجسم ---------- */
  const measuresOf = (id) => q('SELECT * FROM measures WHERE member_id = ? ORDER BY day, id').all(id);
  app.get('/api/member/measures', auth('member'), (req, res) => res.json(measuresOf(req.user.id)));
  app.get('/api/members/:id/measures', auth('owner', 'coach'), (req, res) => res.json(measuresOf(memberFor(req, req.params.id).id)));
  const addMeasure = (gym, mid, b) => {
    const vals = MEASURES.map((k) => num(b[k], 10, 250));
    if (vals.every((v) => v == null)) throw bad('اكتب قياس واحد على الأقل');
    return Number(q(`INSERT INTO measures (gym_id, member_id, day, ${MEASURES.join(', ')}) VALUES (?,?,?,${MEASURES.map(() => '?').join(',')})`).run(gym, mid, isDay(b.day) ? b.day : today(), ...vals).lastInsertRowid);
  };
  app.post('/api/member/measures', auth('member'), (req, res) => res.json({ id: addMeasure(req.user.gym_id, req.user.id, req.body || {}) }));
  app.post('/api/members/:id/measures', auth('owner', 'coach'), (req, res) => res.json({ id: addMeasure(req.user.gym_id, memberFor(req, req.params.id).id, req.body || {}) }));
  app.delete('/api/member/measures/:id', auth('member'), (req, res) => { q('DELETE FROM measures WHERE id = ? AND member_id = ?').run(Number(req.params.id), req.user.id); res.json({ ok: true }); });

  /* ---------- 14) مجتمع الصالة ---------- */
  app.get('/api/feed', auth(), (req, res) => {
    const u = req.user, staff = full(u);
    const rows = q(`SELECT p.id, p.kind, p.body, p.photo IS NOT NULL has_photo, p.pinned, p.hidden, p.created_at, u.id user_id, u.name, u.role, u.photo_v,
        (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) likes, EXISTS(SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.user_id = ?) liked,
        (SELECT COUNT(*) FROM post_comments c WHERE c.post_id = p.id) ncom
      FROM posts p JOIN users u ON u.id = p.user_id WHERE p.gym_id = ? ${staff ? '' : 'AND (p.hidden = 0 OR p.user_id = ?)'} ORDER BY p.pinned DESC, p.id DESC LIMIT 60`)
      .all(...(staff ? [u.id, u.gym_id] : [u.id, u.gym_id, u.id]));
    const com = rows.length ? q(`SELECT c.id, c.post_id, c.body, c.created_at, u.id user_id, u.name, u.photo_v FROM post_comments c JOIN users u ON u.id = c.user_id WHERE c.post_id IN (${rows.map(() => '?').join(',')}) ORDER BY c.id`).all(...rows.map((r) => r.id)) : [];
    res.json(rows.map((r) => ({ ...r, comments: com.filter((c) => c.post_id === r.id).slice(-3) })));
  });
  app.post('/api/feed', auth(), (req, res) => {
    const b = req.body || {}, body = text(b.body, 1000), photo = imgOf(b.photo);
    if (!body && !photo) throw bad('اكتب حاجة أو حط صورة');
    const id = Number(q('INSERT INTO posts (gym_id, user_id, kind, body, photo) VALUES (?,?,?,?,?)').run(req.user.gym_id, req.user.id, ['post', 'win', 'news'].includes(b.kind) ? b.kind : 'post', body, photo).lastInsertRowid);
    if (req.user.role === 'member') q('INSERT OR IGNORE INTO points (gym_id, member_id, pts, reason, ref) VALUES (?,?,?,?,?)').run(req.user.gym_id, req.user.id, 2, 'post', 'post-' + id);
    res.json({ id });
  });
  const postFor = (req) => { const p = q('SELECT * FROM posts WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id); if (!p || (p.hidden && !full(req.user) && p.user_id !== req.user.id)) throw new HttpError(404, 'البوست غير موجود'); return p; };
  app.post('/api/feed/:id/like', auth(), (req, res) => {
    const p = postFor(req), had = q('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?').run(p.id, req.user.id).changes;
    if (!had) q('INSERT INTO post_likes (post_id, user_id) VALUES (?,?)').run(p.id, req.user.id);
    res.json({ liked: !had, likes: q('SELECT COUNT(*) n FROM post_likes WHERE post_id = ?').get(p.id).n });
  });
  app.post('/api/feed/:id/comments', auth(), (req, res) => {
    const p = postFor(req), body = text(req.body?.body, 400);
    if (!body) throw bad('اكتب تعليقك');
    const id = Number(q('INSERT INTO post_comments (post_id, user_id, body) VALUES (?,?,?)').run(p.id, req.user.id, body).lastInsertRowid);
    if (p.user_id !== req.user.id) notify(req.user.gym_id, [p.user_id], `${req.user.name} علّق على بوستك`, body.slice(0, 80), '#/feed', 'message-circle', 'pc-' + id);
    res.json({ id });
  });
  app.put('/api/feed/:id', auth('owner'), (req, res) => {
    needFull(req.user);
    const p = postFor(req), b = req.body || {};
    q('UPDATE posts SET pinned = ?, hidden = ? WHERE id = ?').run('pinned' in b ? (b.pinned ? 1 : 0) : p.pinned, 'hidden' in b ? (b.hidden ? 1 : 0) : p.hidden, p.id);
    res.json({ ok: true });
  });
  app.delete('/api/feed/:id', auth(), (req, res) => {
    const p = postFor(req);
    if (p.user_id !== req.user.id && !full(req.user)) throw new HttpError(403, 'غير مسموح');
    q('DELETE FROM posts WHERE id = ?').run(p.id);
    res.json({ ok: true });
  });
  app.get('/api/feed-photo/:id', auth(), (req, res) => sendImg(res, postFor(req).photo));

  /* ---------- 15) الفعاليات ---------- */
  app.get('/api/events', auth(), (req, res) => {
    const rows = q(`SELECT e.*, (SELECT COUNT(*) FROM event_rsvp r WHERE r.event_id = e.id) going, EXISTS(SELECT 1 FROM event_rsvp r WHERE r.event_id = e.id AND r.member_id = ?) mine
      FROM events e WHERE e.gym_id = ? AND e.active = 1 AND e.day >= ? ORDER BY e.day, e.time`).all(req.user.id, req.user.gym_id, addDay(today(), -1));
    res.json(rows);
  });
  const evBody = (b) => {
    const title = text(b.title, 80);
    if (!title) throw bad('اكتب اسم الفعالية');
    if (!isDay(b.day)) throw bad('اختار اليوم');
    return [title, text(b.body, 600), PHOTOS.includes(b.photo) ? b.photo : 'group', b.day, /^\d{2}:\d{2}$/.test(b.time || '') ? b.time : '18:00', text(b.place, 60), Math.max(0, Math.floor(Number(b.cap)) || 0), Math.max(0, Number(b.price) || 0)];
  };
  app.post('/api/events', auth('owner', 'coach'), (req, res) => {
    const id = Number(q('INSERT INTO events (gym_id, title, body, photo, day, time, place, cap, price) VALUES (?,?,?,?,?,?,?,?,?)').run(req.user.gym_id, ...evBody(req.body || {})).lastInsertRowid);
    res.json({ id });
  });
  app.put('/api/events/:id', auth('owner', 'coach'), (req, res) => {
    q('UPDATE events SET title = ?, body = ?, photo = ?, day = ?, time = ?, place = ?, cap = ?, price = ? WHERE id = ? AND gym_id = ?').run(...evBody(req.body || {}), Number(req.params.id), req.user.gym_id);
    res.json({ ok: true });
  });
  app.delete('/api/events/:id', auth('owner', 'coach'), (req, res) => { q('UPDATE events SET active = 0 WHERE id = ? AND gym_id = ?').run(Number(req.params.id), req.user.gym_id); res.json({ ok: true }); });
  app.post('/api/events/:id/rsvp', auth('member'), (req, res) => {
    const e = q('SELECT * FROM events WHERE id = ? AND gym_id = ? AND active = 1').get(Number(req.params.id), req.user.gym_id);
    if (!e) throw new HttpError(404, 'الفعالية غير موجودة');
    if (q('DELETE FROM event_rsvp WHERE event_id = ? AND member_id = ?').run(e.id, req.user.id).changes) return res.json({ going: false });
    if (e.cap && q('SELECT COUNT(*) n FROM event_rsvp WHERE event_id = ?').get(e.id).n >= e.cap) throw new HttpError(409, 'الأماكن خلصت');
    q('INSERT INTO event_rsvp (event_id, member_id) VALUES (?,?)').run(e.id, req.user.id);
    q('INSERT OR IGNORE INTO points (gym_id, member_id, pts, reason, ref) VALUES (?,?,?,?,?)').run(req.user.gym_id, req.user.id, 5, 'event', 'ev-' + e.id);
    res.json({ going: true });
  });
  app.get('/api/events/:id/people', auth('owner', 'coach'), (req, res) => {
    res.json(q('SELECT u.id, u.name, u.phone, u.photo_v, r.created_at FROM event_rsvp r JOIN users u ON u.id = r.member_id JOIN events e ON e.id = r.event_id WHERE r.event_id = ? AND e.gym_id = ? ORDER BY r.created_at').all(Number(req.params.id), req.user.gym_id));
  });

  /* ---------- 16) النقاط والمكافآت ---------- */
  function syncPoints(m) {
    const ins = q('INSERT OR IGNORE INTO points (gym_id, member_id, pts, reason, ref, created_at) VALUES (?,?,?,?,?,?)');
    for (const c of q('SELECT id, at FROM checkins WHERE member_id = ?').all(m.id)) ins.run(m.gym_id, m.id, 10, 'checkin', 'ci-' + c.id, c.at);
    for (const s of q('SELECT id, created_at FROM workout_sessions WHERE member_id = ?').all(m.id)) ins.run(m.gym_id, m.id, 15, 'workout', 'ws-' + s.id, s.created_at);
    for (const r of q('SELECT id, meters, created_at FROM runs WHERE member_id = ?').all(m.id)) ins.run(m.gym_id, m.id, Math.max(1, Math.floor(r.meters / 1000) * 3), 'run', 'run-' + r.id, r.created_at);
  }
  const balanceOf = (id) => q('SELECT COALESCE(SUM(pts), 0) n FROM points WHERE member_id = ?').get(id).n - q("SELECT COALESCE(SUM(cost), 0) n FROM redemptions WHERE member_id = ? AND status <> 'cancelled'").get(id).n;
  const levelOf = (earned) => { let i = 0; while (i + 1 < LEVELS.length && earned >= LEVELS[i + 1][0]) i++; return { i, ar: LEVELS[i][1], en: LEVELS[i][2], from: LEVELS[i][0], next: LEVELS[i + 1]?.[0] ?? null, next_ar: LEVELS[i + 1]?.[1] ?? null, next_en: LEVELS[i + 1]?.[2] ?? null }; };
  app.get('/api/points', auth('member'), (req, res) => {
    syncPoints(req.user);
    const earned = q('SELECT COALESCE(SUM(pts), 0) n FROM points WHERE member_id = ?').get(req.user.id).n;
    res.json({
      balance: balanceOf(req.user.id), earned, level: levelOf(earned),
      history: q('SELECT pts, reason, created_at FROM points WHERE member_id = ? ORDER BY created_at DESC, id DESC LIMIT 30').all(req.user.id),
      rewards: q('SELECT * FROM rewards WHERE gym_id = ? AND active = 1 ORDER BY cost').all(req.user.gym_id),
      mine: q('SELECT id, title, cost, status, code, created_at FROM redemptions WHERE member_id = ? ORDER BY id DESC LIMIT 20').all(req.user.id),
      board: q(`SELECT u.id, u.name, u.photo_v, SUM(p.pts) n FROM points p JOIN users u ON u.id = p.member_id WHERE p.gym_id = ? AND p.created_at >= ? GROUP BY u.id ORDER BY n DESC LIMIT 10`).all(req.user.gym_id, monthStart()).map((r) => ({ ...r, name: r.name.split(' ')[0] })),
    });
  });
  app.get('/api/rewards/admin', auth('owner'), (req, res) => {
    res.json({
      rewards: q('SELECT r.*, (SELECT COUNT(*) FROM redemptions x WHERE x.reward_id = r.id) used FROM rewards r WHERE r.gym_id = ? AND r.active = 1 ORDER BY r.cost').all(req.user.gym_id),
      redemptions: q('SELECT x.*, u.name, u.phone, u.photo_v FROM redemptions x JOIN users u ON u.id = x.member_id WHERE x.gym_id = ? ORDER BY x.status = \'new\' DESC, x.id DESC LIMIT 80').all(req.user.gym_id),
    });
  });
  const rwBody = (b) => { const title = text(b.title, 60), cost = Math.floor(Number(b.cost)); if (!title) throw bad('اكتب اسم المكافأة'); if (!(cost > 0 && cost <= 100000)) throw bad('النقط غير صحيحة'); return [title, text(b.body, 200), cost, text(b.icon, 20) || 'gift', b.stock === '' || b.stock == null ? null : Math.max(0, Math.floor(Number(b.stock)))]; };
  app.post('/api/rewards', auth('owner'), (req, res) => { needFull(req.user); res.json({ id: Number(q('INSERT INTO rewards (gym_id, title, body, cost, icon, stock) VALUES (?,?,?,?,?,?)').run(req.user.gym_id, ...rwBody(req.body || {})).lastInsertRowid) }); });
  app.put('/api/rewards/:id', auth('owner'), (req, res) => { needFull(req.user); q('UPDATE rewards SET title = ?, body = ?, cost = ?, icon = ?, stock = ? WHERE id = ? AND gym_id = ?').run(...rwBody(req.body || {}), Number(req.params.id), req.user.gym_id); res.json({ ok: true }); });
  app.delete('/api/rewards/:id', auth('owner'), (req, res) => { needFull(req.user); q('UPDATE rewards SET active = 0 WHERE id = ? AND gym_id = ?').run(Number(req.params.id), req.user.gym_id); res.json({ ok: true }); });
  app.post('/api/rewards/:id/redeem', auth('member'), (req, res) => {
    const r = q('SELECT * FROM rewards WHERE id = ? AND gym_id = ? AND active = 1').get(Number(req.params.id), req.user.gym_id);
    if (!r) throw new HttpError(404, 'المكافأة غير موجودة');
    syncPoints(req.user);
    if (r.stock != null && r.stock <= 0) throw new HttpError(409, 'المكافأة خلصت');
    if (balanceOf(req.user.id) < r.cost) throw new HttpError(409, 'نقطك مش كفاية');
    const code = 'RW-' + code6();
    const id = Number(q('INSERT INTO redemptions (gym_id, member_id, reward_id, title, cost, code) VALUES (?,?,?,?,?,?)').run(req.user.gym_id, req.user.id, r.id, r.title, r.cost, code).lastInsertRowid);
    if (r.stock != null) q('UPDATE rewards SET stock = stock - 1 WHERE id = ?').run(r.id);
    notify(req.user.gym_id, ownersOf(req.user.gym_id), 'طلب مكافأة جديد', `${req.user.name} · ${r.title}`, '#/rewards', 'gift', 'rd-' + id);
    res.json({ id, code });
  });
  app.post('/api/redemptions/:id/:act', auth('owner'), (req, res) => {
    const x = q('SELECT * FROM redemptions WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!x) throw new HttpError(404, 'غير موجود');
    const st = req.params.act === 'done' ? 'done' : req.params.act === 'cancel' ? 'cancelled' : null;
    if (!st) throw bad('غير معروف');
    q('UPDATE redemptions SET status = ? WHERE id = ?').run(st, x.id);
    if (st === 'cancelled') q('UPDATE rewards SET stock = stock + 1 WHERE id = ? AND stock IS NOT NULL').run(x.reward_id);
    notify(req.user.gym_id, [x.member_id], st === 'done' ? 'مكافأتك جاهزة 🎁' : 'اتلغت المكافأة ورجعتلك النقط', x.title, '#/rewards', 'gift', `rdx-${x.id}-${st}`);
    res.json({ ok: true });
  });

  /* ---------- 17) زميل التمرين ---------- */
  const buddyOf = (id) => json(q('SELECT buddy FROM users WHERE id = ?').get(id)?.buddy, null);
  app.locals.isBuddy = (a, b) => !!q("SELECT 1 FROM buddy_requests WHERE status = 'ok' AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))").get(a, b, b, a);
  app.put('/api/member/buddy', auth('member'), (req, res) => {
    const b = req.body || {};
    const v = { on: !!b.on, goal: text(b.goal, 20), time: ['morning', 'noon', 'evening', 'night'].includes(b.time) ? b.time : 'evening', level: ['beginner', 'mid', 'pro'].includes(b.level) ? b.level : 'mid', note: text(b.note, 120) };
    q('UPDATE users SET buddy = ? WHERE id = ?').run(JSON.stringify(v), req.user.id);
    res.json({ ok: true });
  });
  app.get('/api/member/buddy', auth('member'), (req, res) => {
    const u = req.user, me = buddyOf(u.id);
    const reqs = q(`SELECT r.id, r.from_id, r.to_id, r.status, a.name from_name, a.photo_v from_photo, b.name to_name, b.photo_v to_photo FROM buddy_requests r JOIN users a ON a.id = r.from_id JOIN users b ON b.id = r.to_id
      WHERE (r.from_id = ? OR r.to_id = ?) AND r.status <> 'no' ORDER BY r.id DESC`).all(u.id, u.id);
    const linked = new Set(reqs.flatMap((r) => [r.from_id, r.to_id]));
    let matches = [];
    if (me?.on) {
      matches = q("SELECT id, name, photo_v, goal, gender, buddy FROM users WHERE gym_id = ? AND role = 'member' AND active = 1 AND id <> ? AND buddy <> ''").all(u.gym_id, u.id)
        .map((m) => ({ ...m, b: json(m.buddy, {}) })).filter((m) => m.b.on && (!u.gender || !m.gender || m.gender === u.gender) && !linked.has(m.id))
        .map((m) => ({ id: m.id, name: m.name.split(' ')[0], photo_v: m.photo_v, goal: m.b.goal, time: m.b.time, level: m.b.level, note: m.b.note, score: (m.b.time === me.time ? 50 : 0) + (m.b.goal && m.b.goal === me.goal ? 35 : 0) + (m.b.level === me.level ? 15 : 0) }))
        .sort((a, b) => b.score - a.score).slice(0, 12);
    }
    res.json({ me, matches, requests: reqs.map((r) => ({ ...r, from_name: r.from_name.split(' ')[0], to_name: r.to_name.split(' ')[0] })) });
  });
  app.post('/api/member/buddy/:id', auth('member'), (req, res) => {
    const o = q("SELECT id, gender, buddy FROM users WHERE id = ? AND gym_id = ? AND role = 'member' AND active = 1").get(Number(req.params.id), req.user.gym_id);
    if (!o || !json(o.buddy, {})?.on || o.id === req.user.id) throw new HttpError(404, 'العضو مش متاح');
    if (req.user.gender && o.gender && o.gender !== req.user.gender) throw new HttpError(404, 'العضو مش متاح');
    q('INSERT OR IGNORE INTO buddy_requests (gym_id, from_id, to_id) VALUES (?,?,?)').run(req.user.gym_id, req.user.id, o.id);
    notify(req.user.gym_id, [o.id], 'حد عايز يتمرن معاك 💪', req.user.name.split(' ')[0], '#/buddy', 'users', `bd-${req.user.id}-${o.id}`);
    res.json({ ok: true });
  });
  app.post('/api/buddy-requests/:id/:act', auth('member'), (req, res) => {
    const r = q("SELECT * FROM buddy_requests WHERE id = ? AND to_id = ? AND status = 'new'").get(Number(req.params.id), req.user.id);
    if (!r) throw new HttpError(404, 'الطلب غير موجود');
    const ok = req.params.act === 'accept';
    q('UPDATE buddy_requests SET status = ? WHERE id = ?').run(ok ? 'ok' : 'no', r.id);
    if (ok) {
      q('INSERT INTO messages (gym_id, from_id, to_id, body) VALUES (?,?,?,?)').run(req.user.gym_id, req.user.id, r.from_id, 'أهلاً! اتفقنا نتمرن سوا 💪 نتقابل إمتى؟');
      notify(req.user.gym_id, [r.from_id], 'وافق يتمرن معاك 🎉', req.user.name.split(' ')[0], `#/chat/${req.user.id}`, 'users', 'bdok-' + r.id);
    }
    res.json({ ok: true });
  });

  /* ---------- 20) المرافق والحجز والضيوف ---------- */
  app.get('/api/facilities', auth(), (req, res) => res.json(q('SELECT * FROM facilities WHERE gym_id = ? AND active = 1 ORDER BY kind, name').all(req.user.gym_id)));
  const facBody = (b) => {
    const name = text(b.name, 40); if (!name) throw bad('اكتب اسم المكان');
    const t = (v, d) => (/^\d{2}:\d{2}$/.test(v || '') ? v : d);
    return [name, FAC_KINDS.includes(b.kind) ? b.kind : 'court', [30, 45, 60, 90, 120].includes(Number(b.slot_min)) ? Number(b.slot_min) : 60, t(b.open, '06:00'), t(b.close, '23:00'), Math.max(1, Math.min(200, Math.floor(Number(b.cap)) || 1)), Math.max(0, Number(b.price) || 0)];
  };
  app.post('/api/facilities', auth('owner'), (req, res) => { needFull(req.user); res.json({ id: Number(q('INSERT INTO facilities (gym_id, name, kind, slot_min, open, close, cap, price) VALUES (?,?,?,?,?,?,?,?)').run(req.user.gym_id, ...facBody(req.body || {})).lastInsertRowid) }); });
  app.put('/api/facilities/:id', auth('owner'), (req, res) => { needFull(req.user); q('UPDATE facilities SET name = ?, kind = ?, slot_min = ?, open = ?, close = ?, cap = ?, price = ? WHERE id = ? AND gym_id = ?').run(...facBody(req.body || {}), Number(req.params.id), req.user.gym_id); res.json({ ok: true }); });
  app.delete('/api/facilities/:id', auth('owner'), (req, res) => { needFull(req.user); q('UPDATE facilities SET active = 0 WHERE id = ? AND gym_id = ?').run(Number(req.params.id), req.user.gym_id); res.json({ ok: true }); });
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const toHm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  function slotsOf(f, day, uid) {
    const taken = q('SELECT start, COUNT(*) n, MAX(member_id = ?) mine FROM fac_bookings WHERE facility_id = ? AND day = ? GROUP BY start').all(uid, f.id, day);
    const nowHm = nowLocal().hm, out = [];
    for (let m = toMin(f.open); m + f.slot_min <= toMin(f.close); m += f.slot_min) {
      const s = toHm(m), t = taken.find((x) => x.start === s);
      out.push({ start: s, end: toHm(m + f.slot_min), taken: t?.n || 0, left: f.cap - (t?.n || 0), mine: !!t?.mine, past: day === today() && s < nowHm });
    }
    return out;
  }
  app.get('/api/facilities/:id/slots', auth(), (req, res) => {
    const f = q('SELECT * FROM facilities WHERE id = ? AND gym_id = ? AND active = 1').get(Number(req.params.id), req.user.gym_id);
    if (!f) throw new HttpError(404, 'المكان غير موجود');
    const day = isDay(req.query.day) ? req.query.day : today();
    res.json({ facility: f, day, slots: slotsOf(f, day, req.user.id) });
  });
  app.post('/api/bookings', auth('member'), (req, res) => {
    const b = req.body || {}, f = q('SELECT * FROM facilities WHERE id = ? AND gym_id = ? AND active = 1').get(Number(b.facility_id), req.user.gym_id);
    if (!f) throw new HttpError(404, 'المكان غير موجود');
    if (!isDay(b.day) || b.day < today() || b.day > addDay(today(), 14)) throw bad('اختار يوم خلال أسبوعين');
    const slot = slotsOf(f, b.day, req.user.id).find((s) => s.start === b.start);
    if (!slot || slot.past) throw bad('الميعاد ده مش متاح');
    if (slot.mine) throw new HttpError(409, 'حاجز الميعاد ده بالفعل');
    if (slot.left <= 0) throw new HttpError(409, 'الميعاد ده اتحجز');
    if (q('SELECT COUNT(*) n FROM fac_bookings WHERE member_id = ? AND day = ?').get(req.user.id, b.day).n >= 4) throw new HttpError(409, 'أقصى حاجة 4 حجوزات في اليوم');
    const id = Number(q('INSERT INTO fac_bookings (gym_id, facility_id, member_id, day, start) VALUES (?,?,?,?,?)').run(req.user.gym_id, f.id, req.user.id, b.day, b.start).lastInsertRowid);
    res.json({ id });
  });
  app.delete('/api/bookings/:id', auth(), (req, res) => {
    const bk = q('SELECT * FROM fac_bookings WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!bk || (req.user.role === 'member' && bk.member_id !== req.user.id) || req.user.role === 'coach') throw new HttpError(404, 'الحجز غير موجود');
    q('DELETE FROM fac_bookings WHERE id = ?').run(bk.id);
    res.json({ ok: true });
  });
  app.get('/api/bookings/mine', auth('member'), (req, res) => {
    res.json(q('SELECT b.id, b.day, b.start, f.name, f.kind, f.slot_min FROM fac_bookings b JOIN facilities f ON f.id = b.facility_id WHERE b.member_id = ? AND b.day >= ? ORDER BY b.day, b.start').all(req.user.id, today()));
  });
  app.get('/api/bookings', auth('owner'), (req, res) => {
    const day = isDay(req.query.day) ? req.query.day : today();
    res.json(q('SELECT b.id, b.day, b.start, f.name facility, f.kind, u.id member_id, u.name, u.phone, u.photo_v FROM fac_bookings b JOIN facilities f ON f.id = b.facility_id JOIN users u ON u.id = b.member_id WHERE b.gym_id = ? AND b.day = ? ORDER BY b.start, f.name').all(req.user.gym_id, day));
  });

  const guestUsed = (u) => q('SELECT COUNT(*) n FROM guest_passes WHERE member_id = ? AND day >= ?').get(u.id, monthStart()).n;
  app.get('/api/member/guests', auth('member'), (req, res) => {
    const max = q('SELECT guest_max FROM gyms WHERE id = ?').get(req.user.gym_id).guest_max;
    res.json({ max, used: guestUsed(req.user), passes: q('SELECT * FROM guest_passes WHERE member_id = ? ORDER BY id DESC LIMIT 20').all(req.user.id) });
  });
  app.post('/api/member/guests', auth('member'), (req, res) => {
    const b = req.body || {}, name = text(b.guest_name, 50), max = q('SELECT guest_max FROM gyms WHERE id = ?').get(req.user.gym_id).guest_max;
    if (!name) throw bad('اكتب اسم الضيف');
    const day = isDay(b.day) ? b.day : today();
    if (day < today() || day > addDay(today(), 30)) throw bad('اختار يوم خلال شهر');
    if (guestUsed(req.user) >= max) throw new HttpError(409, `ليك ${max} تصريح ضيف في الشهر`);
    const code = code6() + code6();
    const id = Number(q('INSERT INTO guest_passes (gym_id, member_id, guest_name, guest_phone, day, code) VALUES (?,?,?,?,?,?)').run(req.user.gym_id, req.user.id, name, text(b.guest_phone, 20), day, code).lastInsertRowid);
    res.json({ id, code });
  });
  app.delete('/api/member/guests/:id', auth('member'), (req, res) => { q('DELETE FROM guest_passes WHERE id = ? AND member_id = ? AND used_at IS NULL').run(Number(req.params.id), req.user.id); res.json({ ok: true }); });
  app.get('/api/member/guests/:id/qr', auth('member'), async (req, res, next) => {
    try {
      const g = q('SELECT code FROM guest_passes WHERE id = ? AND member_id = ?').get(Number(req.params.id), req.user.id);
      if (!g) throw new HttpError(404, 'غير موجود');
      res.set({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, no-store' }).send(await QRCode.toString('GST:' + g.code, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }));
    } catch (e) { next(e); }
  });
  app.locals.useGuest = (req, code) => {
    const g = q('SELECT p.*, u.name member_name FROM guest_passes p JOIN users u ON u.id = p.member_id WHERE p.code = ? AND p.gym_id = ?').get(text(code, 20), req.user.gym_id);
    if (!g) throw new HttpError(404, 'تصريح الضيف غير معروف');
    if (g.used_at) throw new HttpError(409, 'التصريح ده اتستخدم قبل كده');
    if (g.day !== today()) throw new HttpError(409, `التصريح ده ليوم ${g.day}`);
    q("UPDATE guest_passes SET used_at = datetime('now') WHERE id = ?").run(g.id);
    notify(req.user.gym_id, [g.member_id], 'ضيفك وصل الصالة 👋', g.guest_name, '#/guests', 'user-plus', 'gu-' + g.id);
    return { ok: true, guest: true, guest_name: g.guest_name, member: { name: g.member_name } };
  };

  /* ---------- لوحة المالك: أرقام الأقسام الجديدة ---------- */
  app.get('/api/owner/extras', auth('owner'), (req, res) => {
    const g = req.user.gym_id;
    res.json({
      events: q('SELECT e.id, e.title, e.day, e.time, (SELECT COUNT(*) FROM event_rsvp r WHERE r.event_id = e.id) going, e.cap FROM events e WHERE e.gym_id = ? AND e.active = 1 AND e.day >= ? ORDER BY e.day LIMIT 3').all(g, today()),
      redeem: q("SELECT COUNT(*) n FROM redemptions WHERE gym_id = ? AND status = 'new'").get(g).n,
      bookings: q('SELECT COUNT(*) n FROM fac_bookings WHERE gym_id = ? AND day = ?').get(g, today()).n,
      guests: q('SELECT COUNT(*) n FROM guest_passes WHERE gym_id = ? AND day = ?').get(g, today()).n,
      posts: q("SELECT COUNT(*) n FROM posts WHERE gym_id = ? AND created_at >= datetime('now', '-1 day')").get(g).n,
    });
  });

  return { syncPoints, recoveryOf, AREAS };
};
module.exports.AREAS = AREAS;
module.exports.WIDGETS = WIDGETS;
