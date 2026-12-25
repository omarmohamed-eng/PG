// التخصيص، الملفات، ملف الشخص، والطلبات اللي المدرسة بتصمم نماذجها بنفسها
const { MODS, PERMS } = require('../lib/prefs');
const TYPES = { 'image/png': [[0x89, 0x50, 0x4e, 0x47]], 'image/jpeg': [[0xff, 0xd8, 0xff]], 'image/webp': [[0x52, 0x49, 0x46, 0x46]], 'application/pdf': [[0x25, 0x50, 0x44, 0x46]],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': [[0x50, 0x4b]], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': [[0x50, 0x4b]], 'application/vnd.openxmlformats-officedocument.presentationml.presentation': [[0x50, 0x4b]] };
const FIELD = ['text', 'area', 'num', 'date', 'select', 'check', 'photo'];
const FORMS = [
  ['بلاغ صيانة', 'wrench', [['المكان', 'text', 1], ['المشكلة', 'area', 1], ['مستعجل؟', 'select', 1, ['عادي', 'مستعجل', 'خطر على الطلبة']], ['صورة', 'photo', 0]]],
  ['طلب أدوات ومستلزمات', 'package', [['المطلوب', 'area', 1], ['العدد', 'num', 1], ['محتاجها يوم', 'date', 0]]],
  ['خطاب تعريف', 'file-text', [['الخطاب موجه لـ', 'text', 1], ['ملاحظات', 'area', 0]]],
  ['ترشيح لدورة تدريبية', 'graduation-cap', [['اسم الدورة', 'text', 1], ['من يوم', 'date', 1], ['السبب', 'area', 1]]],
];

module.exports = (ctx) => {
  const { app, q, tx, id, clock, demo, P, U, N, auth, own, audit, throttle, isManager, leadsTeacher, MANAGERS, prefs, savePrefs, cleanPrefs, allowed, can, mod } = ctx;
  const { bad, HttpError, text, need, num } = U;

  // المستهدفين: الكل، أو مادة، أو أسماء. ومشرف المادة يوصل لمدرسينه بس
  ctx.audience = (req, to) => {
    const s = req.school, u = req.user; let ids;
    if (to === 'all') ids = q('SELECT id FROM users WHERE school_id = ? AND active = 1').all(s.id).map((r) => r.id);
    else if (/^s:\d+$/.test(to)) { const b = own(req, 'subjects', String(to).slice(2)); ids = q('SELECT t.user_id id FROM teaches t JOIN users u ON u.id = t.user_id WHERE t.subject_id = ? AND u.active = 1').all(b.id).map((r) => r.id); if (b.supervisor_id) ids.push(b.supervisor_id); }
    else ids = (Array.isArray(to) ? to : [to]).slice(0, 500).filter(Boolean).map((x) => own(req, 'users', x)).filter((x) => x.active).map((x) => x.id);
    if (u.role === 'supervisor') ids = ids.filter((x) => x === u.id || leadsTeacher(u, x));
    ids = [...new Set(ids)]; if (!ids.length) throw bad('اختار شخص واحد على الأقل');
    return ids;
  };
  ctx.nameOf = (i) => (i ? q('SELECT name FROM users WHERE id = ?').get(i)?.name : null);
  ctx.once = (s, key) => q('INSERT OR IGNORE INTO alert_hits (school_id, k, at) VALUES (?,?,?)').run(s.id, key, P.iso()).changes > 0;
  ctx.span = (b) => { const t = (v) => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw bad('الوقت مش صحيح'); return v; }, a = t(String(b.start)), z = t(String(b.end)); if (z <= a) throw bad('وقت النهاية قبل البداية'); return [a, z]; };
  ctx.httpsLink = (v) => { const l = text(v, 500); if (l && !/^https:\/\/[^\s]+$/i.test(l)) throw bad('الرابط لازم يبدأ بـ https://'); return l; };
  ctx.photos = (s) => new Map(q('SELECT p.user_id id, p.photo FROM profiles p JOIN users u ON u.id = p.user_id WHERE u.school_id = ? AND p.photo IS NOT NULL').all(s.id).map((r) => [r.id, r.photo]));

  // ---------- إعدادات التخصيص ----------
  app.get('/api/custom', auth(...MANAGERS), (req, res) => {
    const s = req.school, p = prefs(s);
    res.json({ ...p, tv_token: undefined, hijri: ctx.hijri(s), local_leaves: U.countryOf(s.country).leave_types, mods: MODS, permissions: Object.fromEntries(Object.entries(PERMS).map(([k, x]) => [k, { choose: x.choose, on: p.perms[k] ?? x.on }])), forms: forms(s, true), staff: q("SELECT id, name, role FROM users WHERE school_id = ? AND active = 1 AND role != 'teacher' ORDER BY name").all(s.id) });
  });
  app.post('/api/custom', auth(...MANAGERS), (req, res) => {
    const s = req.school, o = cleanPrefs(s, req.body);
    if (o.perms && req.user.role !== 'principal') throw new HttpError(403, 'الصلاحيات المدير بس اللي يغيرها');
    savePrefs(s, o); audit(req, 'setup', `تخصيص: ${Object.keys(o).join('، ')}`); res.json({ ok: true });
  });
  app.post('/api/my-prefs', auth(), (req, res) => {
    const b = req.body, u = req.user, cur = ctx_mine(u), o = { ...cur };
    if (b.size !== undefined) o.size = [1, 1.12, 1.25].includes(Number(b.size)) ? Number(b.size) : 1;
    if (b.dark !== undefined) o.dark = ['off', 'on', 'auto'].includes(b.dark) ? b.dark : 'off';
    for (const k of ['home', 'pins']) if (b[k] !== undefined) o[k] = Array.isArray(b[k]) ? [...new Set(b[k].map(String))].filter((x) => /^-?[a-z]{2,12}$/.test(x)).slice(0, 30) : null;
    q('INSERT INTO user_prefs (user_id, data) VALUES (?,?) ON CONFLICT (user_id) DO UPDATE SET data = excluded.data').run(u.id, JSON.stringify(o)); res.json(o);
  });
  const ctx_mine = (u) => JSON.parse(q('SELECT data FROM user_prefs WHERE user_id = ?').get(u.id)?.data || '{}');

  // ---------- الملفات: جوه قاعدة البيانات، فتدخل في النسخة الاحتياطية لوحدها ----------
  app.post('/api/files', auth(), (req, res) => {
    const b = req.body, mime = String(b.mime || ''), sig = TYPES[mime];
    throttle(`file:${req.user.id}`, 40);
    if (!sig) throw bad('الملفات المسموحة: صور، PDF، Word، Excel، PowerPoint');
    const data = Buffer.from(String(b.data || ''), 'base64');
    if (!data.length || !sig.some((x) => x.every((v, i) => data[i] === v))) throw bad('الملف مش سليم');
    if (data.length > 6 * 1024 * 1024) throw bad('أقصى حجم للملف 6 ميجا');
    if (demo && q('SELECT COALESCE(SUM(size),0) n FROM files WHERE school_id = ?').get(req.school.id).n > 60e6) throw bad('مساحة نسخة التجربة خلصت');
    const n = id(q('INSERT INTO files (school_id, user_id, name, mime, size, private, data, at) VALUES (?,?,?,?,?,?,?,?)').run(req.school.id, req.user.id, need(b.name, 'اسم الملف ناقص', 120).replace(/[\r\n"\\/]/g, ' '), mime, data.length, b.private ? 1 : 0, data, P.iso()));
    res.json({ id: n });
  });
  app.get('/api/files/:id', auth(), (req, res) => {
    const f = own(req, 'files', req.params.id), u = req.user;
    // الملف الخاص يفتحه صاحبه، واللي رفعه، والمسؤول عن القسم اللي الملف فيه
    if (f.private && f.user_id !== u.id && !isManager(u)) {
      const mine = q('SELECT 1 FROM papers WHERE file_id = ? AND user_id = ?').get(f.id, u.id);
      const paper = allowed(req.school, u, 'paper') && q('SELECT 1 FROM papers WHERE file_id = ?').get(f.id);
      const handled = q('SELECT r.type_id, r.data FROM requests r WHERE r.school_id = ?').all(req.school.id).some((r) => Object.values(JSON.parse(r.data)).includes(f.id) && handles(req, own(req, 'form_types', r.type_id)));
      if (!mine && !paper && !handled) throw new HttpError(403, 'الملف ده مش ليك');
    }
    const inline = /^image\/|pdf$/.test(f.mime);
    res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=86400', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}` });
    res.end(Buffer.from(f.data));
  });

  // ---------- ملف الشخص ----------
  const canSee = (req, uid) => uid === req.user.id || allowed(req.school, req.user, 'paper') || leadsTeacher(req.user, uid);
  const paperView = (s, rows) => rows.map((x) => ({ ...x, days: x.expires ? Math.round((Date.parse(x.expires) - Date.parse(P.today(s))) / 864e5) : null }));
  ctx.paperView = paperView;
  app.get('/api/profile/:id', auth(), (req, res) => {
    const s = req.school, u = own(req, 'users', req.params.id); if (!canSee(req, u.id)) throw new HttpError(403, 'مش من صلاحياتك');
    const full = u.id === req.user.id || allowed(s, req.user, 'paper'), p = q('SELECT * FROM profiles WHERE user_id = ?').get(u.id) || {}, month = P.monthOf(P.today(s)), pr = prefs(s);
    res.json({ id: u.id, name: u.name, role: u.role, phone: u.phone, photo: p.photo, title: p.title || '', birth: full ? p.birth : null, hired: p.hired, emergency: full ? p.emergency : null, extra: full ? JSON.parse(p.extra || '{}') : {}, fields: full ? pr.profile_fields : [], full,
      subjects: q('SELECT b.name FROM teaches t JOIN subjects b ON b.id = t.subject_id WHERE t.user_id = ?').all(u.id).map((r) => r.name),
      att: q("SELECT SUM(status = 'present') days, SUM(status = 'absent') absent, SUM(late_min > 0) lates FROM attendance WHERE user_id = ? AND day LIKE ?").get(u.id, `${month}-%`), extras: P.counts(s, `${month}-01`, `${month}-31`).get(u.id) || 0,
      papers: full && !pr.off.includes('papers') ? paperView(s, q('SELECT * FROM papers WHERE user_id = ? ORDER BY expires IS NULL, expires').all(u.id)) : [],
      assets: pr.off.includes('assets') ? [] : q("SELECT id, name, code, state, ok_at FROM assets WHERE holder_id = ? ORDER BY name").all(u.id), kudos: pr.off.includes('kudos') ? [] : q('SELECT k.*, f.name sender FROM kudos k JOIN users f ON f.id = k.from_id WHERE k.to_id = ? ORDER BY k.id DESC LIMIT 10').all(u.id) });
  });
  app.post('/api/profile/:id', auth(), (req, res) => {
    const s = req.school, u = own(req, 'users', req.params.id), b = req.body, boss = allowed(s, req.user, 'paper');
    if (u.id !== req.user.id && !boss) throw new HttpError(403, 'مش من صلاحياتك');
    const old = q('SELECT * FROM profiles WHERE user_id = ?').get(u.id) || { extra: '{}' }, ex = JSON.parse(old.extra || '{}');
    let photo = old.photo ?? null;
    if (b.photo !== undefined) { if (b.photo) { const f = own(req, 'files', b.photo); if (!/^image\//.test(f.mime) || f.private || (f.user_id !== req.user.id)) throw bad('اختار صورة'); photo = f.id; } else photo = null; }
    const birth = b.birth === undefined ? old.birth ?? null : U.day(b.birth);
    if (birth && birth >= P.today(s)) throw bad('تاريخ الميلاد مش صحيح');
    // بيانات التعيين والخانات الإضافية بتاعة الإدارة
    if (boss) for (const f of prefs(s).profile_fields) if (b[f.k] !== undefined) ex[f.k] = text(b[f.k], 200);
    q('INSERT INTO profiles (user_id, birth, hired, title, emergency, photo, extra) VALUES (?,?,?,?,?,?,?) ON CONFLICT (user_id) DO UPDATE SET birth = excluded.birth, hired = excluded.hired, title = excluded.title, emergency = excluded.emergency, photo = excluded.photo, extra = excluded.extra')
      .run(u.id, birth, boss && b.hired !== undefined ? U.day(b.hired) : old.hired ?? null, boss && b.title !== undefined ? text(b.title, 60) : old.title || '', b.emergency === undefined ? old.emergency || '' : text(b.emergency, 120), photo, JSON.stringify(ex));
    if (boss && u.id !== req.user.id) audit(req, 'staff', `ملف ${u.name}`); res.json({ ok: true });
  });

  // ---------- مصمم الطلبات ----------
  function forms(s, all) {
    if (!q('SELECT 1 FROM form_types WHERE school_id = ?').get(s.id)) for (const [name, icon, f] of FORMS) q('INSERT INTO form_types (school_id, name, icon, fields) VALUES (?,?,?,?)').run(s.id, name, icon, JSON.stringify(f.map(([l, t, r, o], i) => ({ k: `f${i + 1}`, l, t, req: r, ...(o && { o }) }))));
    return q(`SELECT * FROM form_types WHERE school_id = ? ${all ? '' : 'AND active = 1'} ORDER BY active DESC, id`).all(s.id).map((f) => ({ ...f, fields: JSON.parse(f.fields), handler: ctx.nameOf(f.handler_id) }));
  }
  const handles = (req, type) => (type.handler_id ? type.handler_id === req.user.id || req.user.role === 'principal' : allowed(req.school, req.user, 'request'));
  app.post('/api/forms', auth(...MANAGERS), mod('requests'), (req, res) => {
    const s = req.school, b = req.body, old = b.id && own(req, 'form_types', b.id); forms(s);
    if (b.active !== undefined && old && !b.fields) { q('UPDATE form_types SET active = ? WHERE id = ?').run(b.active ? 1 : 0, old.id); return res.json({ ok: true }); }
    if (!Array.isArray(b.fields) || !b.fields.length || b.fields.length > 15) throw bad('ضيف خانة واحدة على الأقل، وأقصى عدد 15');
    const prev = old ? JSON.parse(old.fields) : []; let top = Math.max(0, ...prev.map((f) => Number(f.k.slice(1))));
    // كل خانة ليها رقم ثابت، فالطلبات القديمة تفضل مقروءة بعد التعديل
    const fields = b.fields.map((f) => { if (!FIELD.includes(f.t)) throw bad('نوع الخانة مش معروف'); const o = { k: prev.some((x) => x.k === f.k) ? f.k : `f${++top}`, l: need(f.l, 'اكتب اسم كل خانة', 60), t: f.t, req: f.req ? 1 : 0 }; if (f.t === 'select') { o.o = (Array.isArray(f.o) ? f.o : String(f.o || '').split(/[\n،,]/)).map((x) => text(x, 40)).filter(Boolean).slice(0, 20); if (o.o.length < 2) throw bad(`${o.l}: اكتب اختيارين على الأقل`); } return o; });
    const v = [need(b.name, 'اكتب اسم الطلب', 60), b.icon && /^[a-z0-9-]{2,30}$/.test(b.icon) ? b.icon : 'file-text', JSON.stringify(fields), b.handler_id ? own(req, 'users', b.handler_id).id : null];
    if (old) q('UPDATE form_types SET name = ?, icon = ?, fields = ?, handler_id = ? WHERE id = ?').run(...v, old.id); else q('INSERT INTO form_types (name, icon, fields, handler_id, school_id) VALUES (?,?,?,?,?)').run(...v, s.id);
    audit(req, 'setup', `نموذج طلب ${v[0]}`); res.json({ ok: true });
  });
  app.get('/api/requests', auth(), mod('requests'), (req, res) => {
    const s = req.school, types = forms(s, true), by = new Map(types.map((t) => [t.id, t]));
    const rows = q("SELECT r.*, u.name FROM requests r JOIN users u ON u.id = r.user_id WHERE r.school_id = ? ORDER BY r.status IN ('new','progress') DESC, r.id DESC LIMIT 300").all(s.id).map((r) => ({ ...r, type: by.get(r.type_id), handle: handles(req, by.get(r.type_id)) })).filter((r) => r.user_id === req.user.id || r.handle);
    res.json({ types: types.filter((t) => t.active), list: rows.map((r) => ({ id: r.id, name: r.name, mine: r.user_id === req.user.id, handle: r.handle, type: r.type.name, icon: r.type.icon, status: r.status, at: r.at, updated_at: r.updated_at, by: ctx.nameOf(r.by_id), data: JSON.parse(r.data), fields: r.type.fields, notes: q('SELECT n.body, n.status, n.at, u.name FROM request_notes n JOIN users u ON u.id = n.user_id WHERE n.request_id = ? ORDER BY n.id').all(r.id) })) });
  });
  app.post('/api/requests', auth(), mod('requests'), (req, res) => {
    const s = req.school, u = req.user, t = own(req, 'form_types', req.body.type_id), d = {};
    if (!t.active) throw bad('النوع ده مقفول'); throttle(`rq:${u.id}`, 30);
    for (const f of JSON.parse(t.fields)) {
      let v = req.body[f.k];
      if (f.t === 'num' && String(v ?? '') !== '') v = num(v, { name: f.l }); else if (f.t === 'date') v = U.day(v); else if (f.t === 'check') v = v ? 1 : 0;
      else if (f.t === 'select') { v = text(v, 40); if (v && !f.o.includes(v)) throw bad(`${f.l}: اختار من القايمة`); }
      else if (f.t === 'photo') { v = v ? own(req, 'files', v) : null; if (v && v.user_id !== u.id) throw bad('الصورة مش موجودة'); v = v?.id ?? null; } else v = text(v, 2000);
      if (f.req && !v && f.t !== 'check') throw bad(`اكتب ${f.l}`); if (v !== '' && v != null) d[f.k] = v;
    }
    const n = tx(() => {
      const x = id(q('INSERT INTO requests (school_id, type_id, user_id, data, at, updated_at) VALUES (?,?,?,?,?,?)').run(s.id, t.id, u.id, JSON.stringify(d), P.iso(), P.iso()));
      const to = t.handler_id ? [t.handler_id] : q('SELECT * FROM users WHERE school_id = ? AND active = 1').all(s.id).filter((z) => allowed(s, z, 'request')).map((z) => z.id);
      for (const i of to) if (i !== u.id) N.notify(s, i, `${t.name} من ${u.name}`, '', '#/requests'); return x;
    });
    res.json({ id: n });
  });
  app.post('/api/requests/:id', auth(), mod('requests'), (req, res) => {
    const s = req.school, u = req.user, r = own(req, 'requests', req.params.id), t = own(req, 'form_types', r.type_id), st = req.body.status, body = text(req.body.body, 1000), boss = handles(req, t);
    if (r.user_id !== u.id && !boss) throw new HttpError(403, 'مش من صلاحياتك');
    if (st) {
      if (!['new', 'progress'].includes(r.status)) throw bad('الطلب ده اتقفل');
      if (st === 'cancelled' ? r.user_id !== u.id : !boss || !['progress', 'done', 'rejected'].includes(st)) throw new HttpError(403, 'مش من صلاحياتك');
      if (st === 'rejected') need(body, 'اكتب سبب الرفض');
    } else need(body, 'اكتب ملاحظة');
    tx(() => {
      q('INSERT INTO request_notes (request_id, user_id, body, status, at) VALUES (?,?,?,?,?)').run(r.id, u.id, body, st || null, P.iso());
      q('UPDATE requests SET status = ?, by_id = CASE WHEN ? THEN ? ELSE by_id END, updated_at = ? WHERE id = ?').run(st || r.status, boss && r.user_id !== u.id ? 1 : 0, u.id, P.iso(), r.id);
      const to = r.user_id === u.id ? r.by_id || t.handler_id : r.user_id;
      if (to && to !== u.id) N.notify(s, to, { progress: `${t.name}: بدأ التنفيذ`, done: `${t.name}: خلص`, rejected: `${t.name}: اترفض`, cancelled: `${t.name}: صاحبه لغاه` }[st] || `${t.name}: ملاحظة جديدة`, body, '#/requests');
    });
    res.json({ ok: true });
  });
};
