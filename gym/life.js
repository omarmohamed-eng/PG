// اليوم بتاع المتدرب: شاشة النهارده، التقرير الأسبوعي، الشارات، التمارين السريعة، لوحة المدرب، الشات، وروابط فيديو التمارين
module.exports = function life(app, h) {
  const { q, auth, memberFor, HttpError, bad, text, today, notify, nutri } = h;
  const daysAgo = (n) => new Date(Date.parse(today()) - n * 864e5).toISOString().slice(0, 10);
  const lastCheckin = (id) => q('SELECT MAX(day) d FROM checkins WHERE member_id = ?').get(id)?.d || null;
  const trainDays = (id, from, to = today()) => q(`SELECT COUNT(DISTINCT day) n FROM (
      SELECT day FROM workout_sessions WHERE member_id = ? AND day BETWEEN ? AND ?
      UNION SELECT day FROM workout_logs WHERE member_id = ? AND day BETWEEN ? AND ?)`).get(id, from, to, id, from, to).n;
  const weightAt = (id, from) => {
    const rows = q('SELECT weight, day FROM progress WHERE member_id = ? AND weight IS NOT NULL AND day >= ? ORDER BY day, id').all(id, from);
    const before = q('SELECT weight FROM progress WHERE member_id = ? AND weight IS NOT NULL AND day < ? ORDER BY day DESC, id DESC LIMIT 1').get(id, from);
    const start = before?.weight ?? rows[0]?.weight ?? null, end = rows.at(-1)?.weight ?? start;
    return start == null ? null : Math.round((end - start) * 10) / 10;
  };
  function streak(id) {
    let n = 0;
    const days = new Set(q('SELECT DISTINCT day FROM checkins WHERE member_id = ? AND day >= ?').all(id, daysAgo(120)).map((r) => r.day));
    for (let i = days.has(today()) ? 0 : 1; i < 120 && days.has(daysAgo(i)); i++) n++;
    return n;
  }

  // ---------- التقرير الأسبوعي ----------
  function weekly(id) {
    const from = daysAgo(6), prevFrom = daysAgo(13), prevTo = daysAgo(7);
    const hist = nutri.history(id, 7), p = nutri.profileOf(id);
    const visits = q('SELECT COUNT(*) n FROM checkins WHERE member_id = ? AND day >= ?').get(id, from).n;
    const visitsPrev = q('SELECT COUNT(*) n FROM checkins WHERE member_id = ? AND day BETWEEN ? AND ?').get(id, prevFrom, prevTo).n;
    const vol = q('SELECT COALESCE(SUM(volume),0) v, COUNT(*) n, COALESCE(SUM(duration),0) d FROM workout_sessions WHERE member_id = ? AND day >= ?').get(id, from);
    const volPrev = q('SELECT COALESCE(SUM(volume),0) v FROM workout_sessions WHERE member_id = ? AND day BETWEEN ? AND ?').get(id, prevFrom, prevTo).v;
    const logged = hist.filter((d) => d.logged);
    return {
      from, to: today(), visits, visits_prev: visitsPrev, train_days: trainDays(id, from), sessions: vol.n, minutes: Math.round(vol.d / 60),
      volume: Math.round(vol.v), volume_prev: Math.round(volPrev), food_days: logged.length, on_target: hist.filter((d) => d.on_target).length,
      avg_kcal: logged.length ? Math.round(logged.reduce((a, d) => a + d.kcal, 0) / logged.length) : 0,
      avg_protein: logged.length ? Math.round(logged.reduce((a, d) => a + d.protein, 0) / logged.length) : 0,
      kcal_target: p?.kcal || null, protein_target: p?.protein || null,
      water_days: p ? hist.filter((d) => d.water >= p.water).length : 0, weight_change: weightAt(id, from), streak: streak(id),
      prs: q(`SELECT COUNT(DISTINCT s.exercise || s.day) n FROM workout_sets s WHERE s.member_id = ? AND s.day >= ? AND s.weight > 0 AND s.weight > COALESCE(
              (SELECT MAX(weight) FROM workout_sets o WHERE o.member_id = s.member_id AND o.exercise = s.exercise AND o.day < s.day), 1e9)`).get(id, from).n,
      days: hist,
    };
  }

  // ---------- الشارات ----------
  function badges(id) {
    const checkins = q('SELECT COUNT(*) n FROM checkins WHERE member_id = ?').get(id).n;
    const sessions = q('SELECT COUNT(*) n FROM workout_sessions WHERE member_id = ?').get(id).n;
    const quick = q("SELECT COUNT(*) n FROM workout_sessions WHERE member_id = ? AND kind = 'quick'").get(id).n;
    const foodDays = q('SELECT COUNT(DISTINCT day) n FROM food_logs WHERE member_id = ?').get(id).n;
    const p = nutri.profileOf(id);
    const water = p ? q('SELECT COUNT(*) n FROM water_logs WHERE member_id = ? AND cups >= ?').get(id, p.water).n : 0;
    const prs = q(`SELECT COUNT(DISTINCT s.exercise || s.day) n FROM workout_sets s WHERE s.member_id = ? AND s.weight > 0 AND s.weight > COALESCE(
              (SELECT MAX(weight) FROM workout_sets o WHERE o.member_id = s.member_id AND o.exercise = s.exercise AND o.id < s.id), 1e9)`).get(id).n;
    const tons = Math.round(q('SELECT COALESCE(SUM(volume),0) v FROM workout_sessions WHERE member_id = ?').get(id).v / 1000);
    const longest = (() => { const days = q('SELECT DISTINCT day FROM checkins WHERE member_id = ? ORDER BY day').all(id).map((r) => Date.parse(r.day) / 864e5); let best = 0, run = 0; days.forEach((d, i) => { run = i && d - days[i - 1] === 1 ? run + 1 : 1; best = Math.max(best, run); }); return best; })();
    const onTarget = p ? q(`SELECT COUNT(*) n FROM (SELECT day, SUM(kcal) k FROM food_logs WHERE member_id = ? GROUP BY day) WHERE ABS(k - ?) <= ? * 0.15`).get(id, p.kcal, p.kcal).n : 0;
    const lost = (() => { const r = q('SELECT weight FROM progress WHERE member_id = ? AND weight IS NOT NULL ORDER BY day, id').all(id); return r.length > 1 ? Math.round((r[0].weight - r.at(-1).weight) * 10) / 10 : 0; })();
    const list = [
      ['first_visit', 'door-open', 'أول زيارة', 'First visit', checkins, 1],
      ['visits_10', 'calendar-check', '10 زيارات', '10 visits', checkins, 10],
      ['visits_50', 'calendar-check', '50 زيارة', '50 visits', checkins, 50],
      ['visits_100', 'crown', '100 زيارة', '100 visits', checkins, 100],
      ['streak_3', 'flame', '3 أيام ورا بعض', '3-day streak', longest, 3],
      ['streak_7', 'flame', 'أسبوع كامل', 'Full week', longest, 7],
      ['streak_14', 'flame', 'أسبوعين ورا بعض', '2-week streak', longest, 14],
      ['first_session', 'dumbbell', 'أول تمرين مسجّل', 'First logged workout', sessions, 1],
      ['sessions_10', 'dumbbell', '10 تمارين', '10 workouts', sessions, 10],
      ['sessions_50', 'dumbbell', '50 تمرين', '50 workouts', sessions, 50],
      ['first_pr', 'medal', 'أول رقم قياسي', 'First personal record', prs, 1],
      ['prs_10', 'medal', '10 أرقام قياسية', '10 personal records', prs, 10],
      ['tons_10', 'weight', '10 طن رفعتهم', '10 tonnes lifted', tons, 10],
      ['tons_100', 'weight', '100 طن', '100 tonnes', tons, 100],
      ['quick_5', 'timer', '5 تمارين سريعة', '5 quick workouts', quick, 5],
      ['food_1', 'salad', 'أول يوم أكل مسجّل', 'First food day', foodDays, 1],
      ['food_7', 'salad', 'أسبوع تسجيل أكل', 'A week of food logs', foodDays, 7],
      ['food_30', 'salad', '30 يوم تسجيل أكل', '30 days of food logs', foodDays, 30],
      ['target_7', 'target', '7 أيام على هدف السعرات', '7 days on calorie target', onTarget, 7],
      ['water_7', 'droplet', '7 أيام مية كاملة', '7 days full water', water, 7],
      ['lost_3', 'trending-down', 'نزلت 3 كيلو', 'Lost 3 kg', Math.max(0, lost), 3],
      ['lost_10', 'trending-down', 'نزلت 10 كيلو', 'Lost 10 kg', Math.max(0, lost), 10],
    ];
    return list.map(([key, icon, ar, en, have, need]) => ({ key, icon, ar, en, have: Math.min(have, need), need, done: have >= need }));
  }

  app.get('/api/member/weekly', auth('member'), (req, res) => res.json(weekly(req.user.id)));
  app.get('/api/members/:id/weekly', auth('owner', 'coach'), (req, res) => res.json(weekly(memberFor(req, req.params.id).id)));
  app.get('/api/member/badges', auth('member'), (req, res) => res.json(badges(req.user.id)));
  app.get('/api/members/:id/badges', auth('owner', 'coach'), (req, res) => res.json(badges(memberFor(req, req.params.id).id)));

  // شاشة النهارده: الأكل والمية والتمرين في طلب واحد، ومعاها تنبيهات اليوم
  app.get('/api/member/today', auth('member'), (req, res) => {
    const u = req.user, t = today(), p = nutri.profileOf(u.id), tot = nutri.dayTotals(u.id, t);
    const plan = nutri.planOf(u.id);
    const checks = q('SELECT meal FROM plan_checks WHERE member_id = ? AND day = ?').all(u.id, t).map((r) => r.meal);
    const last = lastCheckin(u.id), away = last ? Math.round((Date.parse(t) - Date.parse(last)) / 864e5) : null;
    if (away >= 5) notify(u.gym_id, u.id, 'وحشتنا في الصالة', `بقالك ${away} أيام ما جيتش. تمرين خفيف النهارده يرجّعك`, '#/quick', 'heart', 'away-' + last);
    const dow = new Date(t + 'T00:00:00Z').getUTCDay();
    if (dow === 5) notify(u.gym_id, u.id, 'تقريرك الأسبوعي جاهز', 'شوف عملت إيه الأسبوع ده في التمرين والأكل', '#/weekly', 'chart-line', 'weekly-' + t);
    const b = badges(u.id), seen = new Set(q("SELECT key FROM notifications WHERE user_id = ? AND key LIKE 'badge-%'").all(u.id).map((r) => r.key));
    // أول مرة: الشارات القديمة تتسجل مقروءة من غير ما نغرّق التنبيهات، وبعد كده كل شارة جديدة بتنبيه
    const fresh = b.filter((x) => x.done && !seen.has('badge-' + x.key));
    if (!seen.size) for (const x of fresh) q("INSERT OR IGNORE INTO notifications (gym_id, user_id, icon, title, body, link, key, read) VALUES (?,?,?,?,?,?,?,1)").run(u.gym_id, u.id, 'medal', 'شارة جديدة: ' + x.ar, 'افتح إنجازاتك وشاركها', '#/badges', 'badge-' + x.key);
    else for (const x of fresh) notify(u.gym_id, u.id, 'شارة جديدة: ' + x.ar, 'افتح إنجازاتك وشاركها', '#/badges', 'medal', 'badge-' + x.key);
    res.json({
      profile: p, totals: tot, water: nutri.waterOf(u.id, t), plan_meals: plan ? plan.meals.map((m) => m.meal) : [], checks,
      trained: trainDays(u.id, t) > 0, checked_in: !!q('SELECT 1 FROM checkins WHERE member_id = ? AND day = ?').get(u.id, t),
      streak: streak(u.id), away, badges_done: b.filter((x) => x.done).length, badges_total: b.length,
      next_badge: b.filter((x) => !x.done).sort((a, c) => c.have / c.need - a.have / a.need)[0] || null,
      unread_chat: q('SELECT COUNT(*) n FROM messages WHERE to_id = ? AND read = 0').get(u.id).n,
    });
  });

  // ---------- التمارين السريعة ----------
  app.post('/api/member/quick', auth('member'), (req, res) => {
    const b = req.body || {}, minutes = Math.max(1, Math.min(90, Math.round(Number(b.minutes) || 0)));
    const title = text(b.title, 80);
    if (!title) throw bad('اسم التمرين ناقص');
    const id = q("INSERT INTO workout_sessions (gym_id, member_id, workout_id, title, day, duration, volume, sets, kind) VALUES (?,?,NULL,?,?,?,0,?,'quick')")
      .run(req.user.gym_id, req.user.id, title, today(), minutes * 60, Math.max(0, Math.min(100, Number(b.moves) || 0))).lastInsertRowid;
    res.json({ id: Number(id) });
  });

  // ---------- لوحة المدرب ----------
  app.get('/api/coach/board', auth('owner', 'coach'), (req, res) => {
    const u = req.user, from = daysAgo(6);
    const rows = u.role === 'coach'
      ? q("SELECT * FROM users WHERE gym_id = ? AND role = 'member' AND active = 1 AND coach_id = ?").all(u.gym_id, u.id)
      : q("SELECT * FROM users WHERE gym_id = ? AND role = 'member' AND active = 1" + (req.query.coach ? ' AND coach_id = ?' : '')).all(...[u.gym_id, ...(req.query.coach ? [Number(req.query.coach)] : [])]);
    const out = rows.map((m) => {
      const hist = nutri.history(m.id, 7), p = nutri.profileOf(m.id), train = trainDays(m.id, from), last = lastCheckin(m.id);
      const food = hist.filter((d) => d.logged).length, target = hist.filter((d) => d.on_target).length, w = weightAt(m.id, daysAgo(30));
      const away = last ? Math.round((Date.parse(today()) - Date.parse(last)) / 864e5) : 99;
      // درجة الالتزام من 100: التمرين 50، الأكل 35، الحضور الأخير 15
      const score = Math.round(Math.min(1, train / 3) * 50 + (food / 7) * 20 + (target / 7) * 15 + (away <= 2 ? 15 : away <= 5 ? 8 : 0));
      return { id: m.id, name: m.name, photo_v: m.photo_v, goal: m.goal, coach_id: m.coach_id, train_days: train, food_days: food, on_target: target,
        weight_30: w, last_checkin: last, away, score, has_profile: !!p, kcal_today: hist.at(-1).kcal, kcal_target: p?.kcal || null,
        unread: q('SELECT COUNT(*) n FROM messages WHERE from_id = ? AND to_id = ? AND read = 0').get(m.id, u.id).n };
    }).sort((a, b) => a.score - b.score);
    res.json(out);
  });

  // ---------- الشات بين المتدرب ومدربه ----------
  function peerOk(u, other) {
    if (!other || other.gym_id !== u.gym_id || other.id === u.id) return false;
    if (u.role === 'member') return other.id === u.coach_id || other.role === 'owner' || (other.role === 'member' && !!app.locals.isBuddy?.(u.id, other.id));
    if (u.role === 'coach') return (other.role === 'member' && other.coach_id === u.id) || (other.role === 'owner' && other.perm !== 'reception');
    return other.role === 'member' || other.role === 'coach';
  }
  const peer = (u, id) => { const o = q('SELECT id, gym_id, name, role, coach_id, photo_v, phone, perm FROM users WHERE id = ?').get(Number(id)); if (!peerOk(u, o)) throw new HttpError(404, 'المحادثة غير موجودة'); return o; };
  app.get('/api/chat', auth(), (req, res) => {
    const u = req.user;
    const ids = q('SELECT DISTINCT CASE WHEN from_id = ? THEN to_id ELSE from_id END pid FROM messages WHERE from_id = ? OR to_id = ?').all(u.id, u.id, u.id).map((r) => r.pid);
    if (u.role === 'member' && u.coach_id && !ids.includes(u.coach_id)) ids.unshift(u.coach_id);
    // المدرب يلاقي الإدارة في الرسايل على طول
    if (u.role === 'coach') for (const o of q("SELECT id FROM users WHERE gym_id = ? AND role = 'owner' AND active = 1 AND perm <> 'reception' ORDER BY id LIMIT 1").all(u.gym_id)) if (!ids.includes(o.id)) ids.push(o.id);
    const threads = ids.map((id) => q('SELECT id, gym_id, name, role, coach_id, photo_v, perm FROM users WHERE id = ?').get(id)).filter((o) => peerOk(u, o)).map((o) => {
      const last = q('SELECT body, photo IS NOT NULL has_photo, audio IS NOT NULL has_audio, created_at, from_id FROM messages WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?) ORDER BY id DESC LIMIT 1').get(u.id, o.id, o.id, u.id);
      return { id: o.id, name: o.name, role: o.role, photo_v: o.photo_v, last, unread: q('SELECT COUNT(*) n FROM messages WHERE from_id = ? AND to_id = ? AND read = 0').get(o.id, u.id).n };
    }).sort((a, b) => (b.last?.created_at || '').localeCompare(a.last?.created_at || ''));
    res.json(threads);
  });
  app.get('/api/chat/:id', auth(), (req, res) => {
    const u = req.user, o = peer(u, req.params.id), after = Number(req.query.after) || 0;
    const msgs = q('SELECT id, from_id, body, photo IS NOT NULL has_photo, audio IS NOT NULL has_audio, audio_ms, created_at FROM messages WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND id > ? ORDER BY id DESC LIMIT 100')
      .all(u.id, o.id, o.id, u.id, after).reverse();
    q('UPDATE messages SET read = 1 WHERE from_id = ? AND to_id = ? AND read = 0').run(o.id, u.id);
    res.json({ peer: { id: o.id, name: o.name, role: o.role, photo_v: o.photo_v, phone: o.phone }, messages: msgs });
  });
  app.post('/api/chat/:id', auth(), (req, res) => {
    const u = req.user, o = peer(u, req.params.id), body = text(req.body?.body, 1000);
    let photo = null;
    if (req.body?.photo) {
      const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(req.body.photo));
      if (!m) throw bad('الصورة غير صالحة');
      photo = Buffer.from(m[2], 'base64');
      if (photo.length > 1.5e6) throw bad('الصورة كبيرة');
    }
    // رسالة صوتية: لحد دقيقتين
    let audio = null, ms = null;
    if (req.body?.audio) {
      const m = /^data:audio\/(webm|ogg|mp4|mpeg|aac|x-m4a)(;codecs=[\w.]+)?;base64,(.+)$/.exec(String(req.body.audio));
      if (!m) throw bad('الصوت غير صالح');
      audio = Buffer.from(m[3], 'base64');
      if (audio.length > 2.5e6) throw bad('الرسالة الصوتية طويلة');
      ms = Math.max(0, Math.min(180000, Math.round(Number(req.body.ms) || 0)));
    }
    if (!body && !photo && !audio) throw bad('اكتب رسالة');
    const id = q('INSERT INTO messages (gym_id, from_id, to_id, body, photo, audio, audio_ms) VALUES (?,?,?,?,?,?,?)').run(u.gym_id, u.id, o.id, body, photo, audio, ms).lastInsertRowid;
    // تنبيه واحد لكل محادثة لحد ما يتقري
    notify(u.gym_id, o.id, 'رسالة جديدة من ' + u.name, body ? body.slice(0, 80) : audio ? '🎤' : '📷', '#/chat/' + u.id, 'message-circle', 'chat-' + u.id + '-' + (q('SELECT MIN(id) m FROM messages WHERE from_id = ? AND to_id = ? AND read = 0').get(u.id, o.id).m));
    res.json({ id: Number(id) });
  });
  // المالك يقدر يفتح مرفقات محادثات صالته (مراجعة الجودة)
  const canSee = (m, u) => m && (m.from_id === u.id || m.to_id === u.id || (u.role === 'owner' && u.perm !== 'reception' && m.gym_id === u.gym_id));
  app.get('/api/chat-audio/:id', auth(), (req, res) => {
    const m = q('SELECT from_id, to_id, gym_id, audio, body FROM messages WHERE id = ?').get(Number(req.params.id));
    if (!canSee(m, req.user) || !m.audio) throw new HttpError(404, 'غير موجود');
    const b = Buffer.from(m.audio), mp4 = b.slice(4, 8).toString() === 'ftyp';
    res.set('Content-Type', mp4 ? 'audio/mp4' : b[0] === 0x4f ? 'audio/ogg' : 'audio/webm').set('Cache-Control', 'private, max-age=86400').send(b);
  });
  app.get('/api/chat-photo/:id', auth(), (req, res) => {
    const m = q('SELECT from_id, to_id, gym_id, photo FROM messages WHERE id = ?').get(Number(req.params.id));
    if (!canSee(m, req.user) || !m.photo) throw new HttpError(404, 'غير موجود');
    res.set('Content-Type', 'image/jpeg').set('Cache-Control', 'private, max-age=86400').send(Buffer.from(m.photo));
  });

  // ---------- روابط فيديو التمارين (قناة يوتيوب الصالة) ----------
  const ytOk = (url) => /^https:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//.test(url);
  app.get('/api/videos', auth(), (req, res) => {
    res.json({ channel: q('SELECT youtube FROM gyms WHERE id = ?').get(req.user.gym_id)?.youtube || '',
      videos: Object.fromEntries(q('SELECT name, url FROM exercise_videos WHERE gym_id = ?').all(req.user.gym_id).map((r) => [r.name, r.url])) });
  });
  app.put('/api/videos', auth('owner', 'coach'), (req, res) => {
    const name = text(req.body?.name, 60), url = String(req.body?.url || '').trim();
    if (!name) throw bad('اسم التمرين ناقص');
    if (!url) q('DELETE FROM exercise_videos WHERE gym_id = ? AND name = ?').run(req.user.gym_id, name);
    else { if (!ytOk(url)) throw bad('حط لينك يوتيوب'); q('INSERT INTO exercise_videos (gym_id, name, url) VALUES (?,?,?) ON CONFLICT(gym_id, name) DO UPDATE SET url = excluded.url').run(req.user.gym_id, name, url); }
    res.json({ ok: true });
  });
  app.put('/api/videos/channel', auth('owner'), (req, res) => {
    const url = String(req.body?.url || '').trim();
    if (url && !ytOk(url)) throw bad('حط لينك يوتيوب');
    q('UPDATE gyms SET youtube = ? WHERE id = ?').run(url, req.user.gym_id);
    res.json({ ok: true });
  });
};
