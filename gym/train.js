// تسجيل التمرين بالجولات (وزن × عدّات)، الأرقام القياسية، وسجل الجلسات
module.exports = function train(app, h) {
  const { db, q, auth, memberFor, HttpError, bad, text, today, notify } = h;
  const tx = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  // الوزن الأقصى المتوقع لعدّة واحدة (معادلة Epley)
  const e1rm = (w, r) => (r > 0 && w > 0 ? Math.round(w * (1 + Math.min(r, 12) / 30) * 10) / 10 : 0);

  function records(memberId) {
    const rows = q('SELECT exercise, weight, reps, day FROM workout_sets WHERE member_id = ? AND weight > 0 AND reps > 0').all(memberId);
    const best = {};
    for (const r of rows) {
      const k = r.exercise, est = e1rm(r.weight, r.reps), b = best[k];
      if (!b) best[k] = { exercise: k, weight: r.weight, reps: r.reps, day: r.day, e1rm: est, sets: 1 };
      else { b.sets++; if (r.weight > b.weight || (r.weight === b.weight && r.reps > b.reps)) Object.assign(b, { weight: r.weight, reps: r.reps, day: r.day }); if (est > b.e1rm) b.e1rm = est; }
    }
    return Object.values(best).sort((a, b) => b.e1rm - a.e1rm);
  }
  function weekly(memberId) {
    const out = [], t = today();
    for (let i = 7; i >= 0; i--) {
      const end = new Date(Date.parse(t) - i * 7 * 864e5), start = new Date(end.getTime() - 6 * 864e5);
      const [a, b] = [start, end].map((d) => d.toISOString().slice(0, 10));
      const r = q('SELECT COALESCE(SUM(volume),0) v, COUNT(*) n, COALESCE(SUM(duration),0) d FROM workout_sessions WHERE member_id = ? AND day BETWEEN ? AND ?').get(memberId, a, b);
      out.push({ from: a, to: b, volume: Math.round(r.v), sessions: r.n, minutes: Math.round(r.d / 60) });
    }
    return out;
  }
  const history = (memberId, limit = 12) => q('SELECT * FROM workout_sessions WHERE member_id = ? ORDER BY day DESC, id DESC LIMIT ?').all(memberId, limit)
    .map((s) => ({ ...s, detail: q('SELECT exercise, set_no, weight, reps FROM workout_sets WHERE session_id = ? ORDER BY id').all(s.id) }));

  // آخر أوزان المتدرب في كل تمرين، عشان الجلسة الجاية تبدأ منها
  app.get('/api/member/last-sets', auth('member'), (req, res) => {
    const names = String(req.query.names || '').split('|').map((x) => x.trim()).filter(Boolean).slice(0, 30);
    const out = {};
    for (const n of names) {
      const s = q('SELECT session_id FROM workout_sets WHERE member_id = ? AND exercise = ? ORDER BY id DESC LIMIT 1').get(req.user.id, n);
      if (s) out[n] = q('SELECT set_no, weight, reps FROM workout_sets WHERE session_id = ? AND exercise = ? ORDER BY set_no').all(s.session_id, n);
    }
    res.json(out);
  });

  app.post('/api/member/sessions', auth('member'), (req, res) => {
    const b = req.body || {}, u = req.user, t = today();
    const sets = (Array.isArray(b.sets) ? b.sets : []).slice(0, 200).map((x, i) => ({
      exercise: text(x.exercise, 60), set_no: Math.max(1, Math.min(50, Number(x.set_no) || i + 1)),
      weight: Math.max(0, Math.min(1000, Number(x.weight) || 0)), reps: Math.max(0, Math.min(500, Math.round(Number(x.reps) || 0))),
    })).filter((x) => x.exercise && x.reps > 0);
    if (!sets.length) throw bad('سجّل جولة واحدة على الأقل');
    let w = null;
    if (b.workout_id) { w = q('SELECT * FROM workouts WHERE id = ? AND member_id = ?').get(Number(b.workout_id), u.id); if (!w) throw new HttpError(404, 'التمرين غير موجود'); }
    const before = Object.fromEntries(records(u.id).map((r) => [r.exercise, r]));
    const volume = sets.reduce((a, x) => a + x.weight * x.reps, 0), duration = Math.max(0, Math.min(6 * 3600, Math.round(Number(b.duration) || 0)));
    const id = tx(() => {
      const sid = q('INSERT INTO workout_sessions (gym_id, member_id, workout_id, title, day, duration, volume, sets) VALUES (?,?,?,?,?,?,?,?)')
        .run(u.gym_id, u.id, w?.id ?? null, text(b.title, 80) || w?.title || '', t, duration, volume, sets.length).lastInsertRowid;
      const ins = q('INSERT INTO workout_sets (session_id, member_id, day, exercise, set_no, weight, reps) VALUES (?,?,?,?,?,?,?)');
      for (const x of sets) ins.run(sid, u.id, t, x.exercise, x.set_no, x.weight, x.reps);
      if (w && !q('SELECT 1 FROM workout_logs WHERE workout_id = ? AND day = ?').get(w.id, t)) q('INSERT INTO workout_logs (workout_id, member_id, day) VALUES (?,?,?)').run(w.id, u.id, t);
      return Number(sid);
    });
    // أرقام قياسية جديدة
    const prs = records(u.id).filter((r) => { const o = before[r.exercise]; return r.weight > 0 && (!o ? false : r.weight > o.weight || r.e1rm > o.e1rm); })
      .filter((r) => sets.some((x) => x.exercise === r.exercise)).map((r) => ({ exercise: r.exercise, weight: r.weight, reps: r.reps, e1rm: r.e1rm }));
    if (prs.length && u.coach_id) notify(u.gym_id, u.coach_id, 'رقم قياسي جديد لمتدربك', `${u.name} · ${prs[0].exercise} ${prs[0].weight}`, '#/member/' + u.id, 'trophy');
    res.json({ id, volume: Math.round(volume), sets: sets.length, duration, prs });
  });

  app.get('/api/member/training', auth('member'), (req, res) => res.json({ records: records(req.user.id), weekly: weekly(req.user.id), history: history(req.user.id) }));
  app.get('/api/members/:id/training', auth('owner', 'coach'), (req, res) => {
    const m = memberFor(req, req.params.id);
    res.json({ records: records(m.id), weekly: weekly(m.id), history: history(m.id, 8) });
  });
  app.delete('/api/member/sessions/:id', auth('member'), (req, res) => {
    const r = q('DELETE FROM workout_sessions WHERE id = ? AND member_id = ?').run(Number(req.params.id), req.user.id);
    if (!r.changes) throw new HttpError(404, 'غير موجود');
    res.json({ ok: true });
  });
};
