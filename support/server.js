const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const { open } = require('./db');
const U = require('./lib/util');
const H = require('./lib/hours');
const makeEngine = require('./lib/engine');
const makeWhatsapp = require('./lib/whatsapp');
const { HttpError, bad, need, text, oneOf } = U;

const SESSION = 30 * 864e5;
const PRIORITY = ['low', 'normal', 'high', 'urgent'];
const J = JSON.parse;

function createApp(db = open(), opts = {}) {
  const demo = opts.demo ?? process.env.DEMO === '1';
  const secret = opts.secret ?? process.env.SECRET_KEY;
  const publicUrl = (opts.publicUrl ?? process.env.PUBLIC_URL ?? '').replace(/\/$/, '');
  const clock = opts.clock || Date.now;
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
  app.use((req, res, next) => {
    // صفحة الشات بس هي اللي تتحط جوه مواقع العملاء
    const embed = req.path.startsWith('/chat/');
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': `default-src 'self'; img-src 'self' data: blob: https:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors ${embed ? '*' : "'none'"}; base-uri 'none'; form-action 'self'; object-src 'none'` });
    if (!embed) res.set('X-Frame-Options', 'DENY');
    if (req.path.startsWith('/api')) res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { if (req.url.startsWith('/hooks/')) req.raw = buf; } }));

  const cache = new Map();
  const q = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
  let depth = 0;
  const tx = (fn) => {
    if (depth) return fn();
    db.exec('BEGIN IMMEDIATE'); depth++;
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } finally { depth--; }
  };
  const once = (sql) => db.prepare(sql); // استعلام نصه بيتغير كل مرة، فما يتخزنش
  const id = (r) => Number(r.lastInsertRowid);

  // ---------- التحديث اللحظي ----------
  const streams = new Set();
  const live = (cid, data) => { for (const s of streams) if (s.cid === cid) s.res.write(`data: ${JSON.stringify(data)}\n\n`); };
  const E = makeEngine({ q, tx, clock, live, publicUrl });
  const W = makeWhatsapp({ q, tx, clock, E, live, secret, fetch: opts.fetch });
  const flush = () => (demo ? demoFlush() : W.flush()).catch?.((e) => console.error('send', e.message));
  // نسخة التجربة ما بتبعتش حاجة برّه
  const demoFlush = async () => { q("UPDATE messages SET delivery = 'delivered' WHERE delivery = 'queued'").run(); };
  if (!demo) W.recover();
  const audit = (req, action, detail = '') => q('INSERT INTO audit (company_id, user_id, action, detail, at) VALUES (?,?,?,?,?)').run(req.user.company_id, req.user.id, action, text(detail, 300), clock());

  // ---------- واتساب ----------
  app.get('/hooks/whatsapp/:key', (req, res) => {
    const ch = q("SELECT * FROM channels WHERE public_key = ? AND kind = 'whatsapp' AND active = 1").get(req.params.key);
    if (!ch || req.query['hub.mode'] !== 'subscribe' || U.sha(String(req.query['hub.verify_token'])) !== U.sha(W.keys(ch).verify)) return res.sendStatus(403);
    res.type('text').send(String(req.query['hub.challenge']));
  });
  app.post('/hooks/whatsapp/:key', (req, res) => {
    const ch = q("SELECT * FROM channels WHERE public_key = ? AND kind = 'whatsapp' AND active = 1").get(req.params.key);
    if (!ch || !makeWhatsapp.signed(req.raw, req.get('x-hub-signature-256'), W.keys(ch).app_secret)) return res.sendStatus(403);
    W.receive(ch, req.body); res.sendStatus(200); flush();
  });

  // ---------- الجلسات ----------
  const cookie = (req, name) => new RegExp(`(?:^|;\\s*)${name}=([a-f0-9]{48})`).exec(req.headers.cookie || '')?.[1];
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  function startSession(res, userId) {
    const t = U.token();
    q('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').run(U.sha(t), userId, Date.now() + SESSION);
    res.setHeader('Set-Cookie', `sup=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION / 1000}${secure}`);
  }
  app.use('/api', (req, res, next) => {
    if (req.method !== 'GET' && !req.is('application/json')) return next(bad('طلب غير صحيح')); // يمنع الطلبات من مواقع تانية
    const t = cookie(req, 'sup');
    if (t) req.user = q('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1').get(U.sha(t), Date.now());
    if (req.method !== 'GET') res.on('finish', flush);
    next();
  });
  const auth = (...roles) => (req, _res, next) => next(!req.user ? new HttpError(401, 'سجّل الدخول الأول') : roles.length && !roles.includes(req.user.role) ? new HttpError(403, 'مش من صلاحياتك') : undefined);
  const staff = auth(), replier = auth('admin', 'manager', 'agent'), boss = auth('admin', 'manager'), admin = auth('admin');
  const hits = new Map();
  function throttle(key, max, ms = 15 * 60e3) {
    const now = Date.now(), a = hits.get(key);
    if (hits.size > 20000) hits.clear();
    if (a && now - a.first < ms) { if (a.count >= max) throw new HttpError(429, 'محاولات كتير، استنى شوية وجرّب تاني'); a.count++; } else hits.set(key, { first: now, count: 1 });
  }
  const own = (req, table, rowId, name) => { const r = q(`SELECT * FROM ${table} WHERE id = ? AND company_id = ?`).get(Number(rowId) || 0, req.user.company_id); if (!r) throw new HttpError(404, `${name} مش موجود`); return r; };

  app.get('/api/public', (_req, res) => res.json({ demo, people: demo ? q("SELECT id, name, role FROM users WHERE company_id = 1 AND active = 1 ORDER BY CASE role WHEN 'agent' THEN 0 WHEN 'manager' THEN 1 WHEN 'admin' THEN 2 ELSE 3 END, id").all().filter((u, i, a) => a.findIndex((x) => x.role === u.role) === i) : [], help: demo ? q('SELECT slug FROM companies WHERE id = 1').get()?.slug : null }));
  app.post('/api/demo-login', (req, res) => {
    const u = demo && q('SELECT id FROM users WHERE id = ? AND company_id = 1 AND active = 1').get(Number(req.body.id) || 0);
    if (!u) throw new HttpError(404, 'غير موجود');
    startSession(res, u.id); res.json({ ok: true });
  });
  const dummy = U.hashPassword('x');
  app.post('/api/login', (req, res) => {
    const mail = U.email(req.body.email), pass = String(req.body.password || '').slice(0, 200);
    throttle(`ip:${req.ip}`, 100); throttle(`in:${mail}`, 10);
    const u = q('SELECT * FROM users WHERE email = ? AND active = 1').get(mail);
    if (!U.checkPassword(pass, u?.pass || dummy) || !u) throw new HttpError(401, 'الإيميل أو كلمة السر غلط');
    hits.delete(`in:${mail}`); startSession(res, u.id); res.json({ ok: true });
  });
  app.post('/api/logout', (req, res) => { const t = cookie(req, 'sup'); if (t) q('DELETE FROM sessions WHERE token_hash = ?').run(U.sha(t)); res.setHeader('Set-Cookie', 'sup=; Path=/; Max-Age=0'); res.json({ ok: true }); });
  const password = (p) => { p = String(p || ''); if (p.length < 8) throw bad('كلمة السر 8 حروف أو أرقام على الأقل'); return U.hashPassword(p.slice(0, 200)); };
  function newCompany(b) {
    const mail = U.email(b.email); if (!mail) throw bad('الإيميل غير صحيح');
    if (q('SELECT 1 FROM users WHERE email = ?').get(mail)) throw new HttpError(409, 'الإيميل ده متسجل قبل كده');
    const country = b.country === 'EG' ? 'EG' : 'SA', hours = { ...makeEngine.DEFAULTS.hours, tz: country === 'EG' ? 'Africa/Cairo' : 'Asia/Riyadh' };
    return tx(() => {
      const cid = id(q('INSERT INTO companies (name, slug, country, settings, created_at) VALUES (?,?,?,?,?)').run(need(b.company, 'اكتب اسم الشركة', 80), U.token(5), country, JSON.stringify({ hours }), clock()));
      q("INSERT INTO channels (company_id, kind, name, public_key) VALUES (?,'web','شات الموقع',?)").run(cid, U.token(12));
      const uid = id(q("INSERT INTO users (company_id, name, email, role, pass) VALUES (?,?,?,'admin',?)").run(cid, need(b.name, 'اكتب اسمك', 60), mail, password(b.password)));
      return { cid, uid };
    });
  }
  app.post('/api/signup', (req, res) => {
    throttle(`su:${req.ip}`, 10);
    if (demo || !process.env.SIGNUP_CODE || U.sha(String(req.body.code || '')) !== U.sha(process.env.SIGNUP_CODE)) throw new HttpError(403, 'كود الاشتراك غلط');
    startSession(res, newCompany(req.body).uid); res.json({ ok: true });
  });

  app.get('/api/me', staff, (req, res) => {
    const c = E.company(req.user.company_id), u = req.user;
    res.json({ id: u.id, name: u.name, role: u.role, available: !!u.available, demo, company: { name: c.name, slug: c.slug, country: c.country, tz: c.cfg.hours.tz }, now: clock(),
      users: q('SELECT id, name, role, available, active FROM users WHERE company_id = ? ORDER BY name').all(c.id), groups: q('SELECT id, name FROM groups WHERE company_id = ? ORDER BY name').all(c.id),
      macros: q('SELECT id, name, body, actions FROM macros WHERE company_id = ? ORDER BY name').all(c.id).map((m) => ({ ...m, actions: J(m.actions) })) });
  });
  app.post('/api/me/available', replier, (req, res) => { q('UPDATE users SET available = ? WHERE id = ?').run(req.body.on ? 1 : 0, req.user.id); live(req.user.company_id, { users: 1 }); res.json({ ok: true }); });
  app.post('/api/me/password', staff, (req, res) => {
    if (demo) throw bad('مقفول في نسخة التجربة');
    throttle(`pw:${req.user.id}`, 10);
    if (!U.checkPassword(String(req.body.old || ''), req.user.pass)) throw bad('كلمة السر الحالية غلط');
    q('UPDATE users SET pass = ? WHERE id = ?').run(password(req.body.password), req.user.id);
    q('DELETE FROM sessions WHERE user_id = ?').run(req.user.id); startSession(res, req.user.id); res.json({ ok: true });
  });
  app.get('/api/live', staff, (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' }); res.flushHeaders(); res.write(': ok\n\n');
    const s = { cid: req.user.company_id, res }; streams.add(s);
    const beat = setInterval(() => res.write(': \n\n'), 25e3);
    req.on('close', () => { clearInterval(beat); streams.delete(s); });
  });

  // ---------- التذاكر ----------
  // الموظف ممكن يتقفل على فرقه وتذاكره بس، حسب إعداد الشركة
  function scope(u) {
    if (u.role === 'admin' || u.role === 'manager' || E.company(u.company_id).cfg.agents_see === 'all') return { sql: 't.company_id = ?', args: [u.company_id] };
    return { sql: 't.company_id = ? AND (t.assignee_id = ? OR (t.group_id IS NULL AND t.assignee_id IS NULL) OR t.group_id IN (SELECT group_id FROM members WHERE user_id = ?))', args: [u.company_id, u.id, u.id] };
  }
  function getTicket(req, number = req.params.n) {
    const s = scope(req.user), t = q(`SELECT t.* FROM tickets t WHERE ${s.sql} AND t.number = ?`).get(...s.args, Number(number) || 0);
    if (!t) throw new HttpError(404, 'التذكرة مش موجودة'); return t;
  }
  const VIEWS = {
    mine: "t.status IN ('new','open','pending') AND t.assignee_id = @me", unassigned: "t.status IN ('new','open','pending') AND t.assignee_id IS NULL",
    open: "t.status IN ('new','open','pending')", late: "t.status IN ('new','open') AND (t.reply_due < @now OR t.resolve_due < @now)", waiting: "t.status = 'pending'", solved: "t.status IN ('solved','closed') AND t.merged_into IS NULL",
  };
  const fill = (sql, u) => sql.replaceAll('@me', String(u.id)).replaceAll('@now', String(clock()));
  const CARD = `SELECT t.id, t.number, t.subject, t.source, t.status, t.priority, t.group_id, t.assignee_id, t.tags, t.reply_due, t.resolve_due, t.reply_late, t.resolve_late, t.waiting_since, t.status_at, t.rating, t.updated_at, t.customer_id, c.name customer,
    (SELECT json_object('kind', m.kind, 'body', substr(m.body, 1, 140), 'at', m.at, 'auto', m.auto) FROM messages m WHERE m.ticket_id = t.id AND m.kind IN ('in','out') ORDER BY m.id DESC LIMIT 1) last FROM tickets t JOIN customers c ON c.id = t.customer_id`;
  const card = (r) => ({ ...r, tags: J(r.tags), last: r.last ? J(r.last) : null });
  app.get('/api/tickets', staff, (req, res) => {
    const s = scope(req.user), view = oneOf(req.query.view || 'mine', Object.keys(VIEWS)), args = [...s.args];
    let where = `${s.sql} AND ${fill(VIEWS[view], req.user)}`;
    for (const k of ['source', 'priority']) if (req.query[k]) { where += ` AND t.${k} = ?`; args.push(String(req.query[k])); }
    for (const k of ['assignee_id', 'group_id', 'customer_id']) if (req.query[k]) { where += ` AND t.${k} = ?`; args.push(Number(req.query[k]) || 0); }
    if (req.query.tag) { where += ' AND EXISTS (SELECT 1 FROM json_each(t.tags) WHERE value = ?)'; args.push(String(req.query.tag)); }
    const order = view === 'solved' ? 't.solved_at DESC' : 't.reply_due IS NULL, t.reply_due, t.updated_at DESC', page = Math.max(0, Number(req.query.page) || 0) | 0;
    const rows = once(`${CARD} WHERE ${where} ORDER BY ${order}, t.id DESC LIMIT 51 OFFSET ${page * 50}`).all(...args);
    const counts = Object.fromEntries(['mine', 'unassigned', 'open', 'late', 'waiting'].map((v) => [v, once(`SELECT COUNT(*) n FROM tickets t WHERE ${s.sql} AND ${fill(VIEWS[v], req.user)}`).get(...s.args).n]));
    res.json({ rows: rows.slice(0, 50).map(card), more: rows.length > 50, counts, now: clock() });
  });
  app.get('/api/search', staff, (req, res) => {
    const term = U.norm(text(req.query.q, 80)), s = scope(req.user);
    if (term.length < 2) return res.json({ tickets: [], customers: [] });
    const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
    const customers = q("SELECT id, name FROM customers WHERE company_id = ? AND search LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 10").all(req.user.company_id, like);
    const found = q(`${CARD} WHERE ${s.sql} AND (t.number = ? OR c.search LIKE ? ESCAPE '\\' OR t.subject LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM messages m WHERE m.ticket_id = t.id AND m.kind != 'event' AND m.body LIKE ? ESCAPE '\\')) ORDER BY t.updated_at DESC LIMIT 20`);
    const plain = `%${text(req.query.q, 80).replace(/[\\%_]/g, '\\$&')}%`;
    res.json({ tickets: found.all(...s.args, Number(term) || 0, like, plain, plain).map(card), customers });
  });
  const viewers = new Map(); // مين فاتح التذكرة دلوقتي، عشان اتنين ما يردوش سوا
  const others = (t, me) => { const m = viewers.get(t.id); if (!m) return []; for (const [u, x] of m) if (Date.now() - x.at > 40e3) m.delete(u); return [...m].filter(([u]) => u !== me).map(([u, x]) => ({ id: u, typing: x.typing })); };
  app.post('/api/tickets/:n/here', staff, (req, res) => {
    const t = getTicket(req), m = viewers.get(t.id) || new Map(), was = m.get(req.user.id);
    if (req.body.leave) m.delete(req.user.id); else m.set(req.user.id, { at: Date.now(), typing: !!req.body.typing });
    if (m.size) viewers.set(t.id, m); else viewers.delete(t.id);
    if (!was || was.typing !== !!req.body.typing || req.body.leave) live(t.company_id, { here: t.id });
    res.json({ others: others(t, req.user.id) });
  });
  const profile = (cid, custId) => { const c = q('SELECT * FROM customers WHERE id = ? AND company_id = ?').get(custId, cid); return { id: c.id, name: c.name, note: c.note, fields: J(c.fields), since: c.created_at, orders: q('SELECT id, ref, title, amount, status, image, at FROM orders WHERE customer_id = ? ORDER BY at DESC LIMIT 20').all(c.id), contacts: q('SELECT kind, value FROM identities WHERE customer_id = ?').all(c.id).filter((x) => x.kind !== 'web') }; };
  const fullTicket = (req, t) => {
    const s = scope(req.user);
    return { ...t, tags: J(t.tags), rate_token: undefined, merged_number: t.merged_into ? E.ticket(t.merged_into).number : null, customer: profile(t.company_id, t.customer_id),
      messages: q('SELECT id, kind, user_id, auto, body, media, template, delivery, error, at FROM messages WHERE ticket_id = ? ORDER BY at, id').all(t.id).map((m) => ({ ...m, media: m.media ? { type: J(m.media).type, name: J(m.media).name } : null, template: undefined })),
      history: q(`SELECT t.number, t.subject, t.source, t.status, t.created_at, t.rating FROM tickets t WHERE ${s.sql} AND t.customer_id = ? AND t.id != ? AND t.merged_into IS NULL ORDER BY t.id DESC LIMIT 8`).all(...s.args, t.customer_id, t.id),
      suggestions: ['new', 'open', 'pending'].includes(t.status) ? E.suggest(t) : [], can_reply: !!t.channel_id && t.status !== 'closed', window_open: !!E.windowOpen(t), window_until: t.source === 'whatsapp' && t.last_in_at ? t.last_in_at + 864e5 : null, others: others(t, req.user.id), now: clock() };
  };
  app.get('/api/tickets/:n', staff, (req, res) => res.json(fullTicket(req, getTicket(req))));
  app.post('/api/tickets/:n/reply', replier, (req, res) => {
    throttle(`rep:${req.user.id}`, 60, 60e3);
    const t = getTicket(req), tpl = req.body.template;
    const template = tpl ? { name: need(tpl.name, 'اكتب اسم القالب', 512), language: text(tpl.language, 10) || 'ar', params: (Array.isArray(tpl.params) ? tpl.params : []).slice(0, 20).map((x) => need(x, 'كمّل بيانات القالب', 1000)) } : null;
    const body = template ? `قالب: ${template.name}${template.params.length ? ` (${template.params.join('، ')})` : ''}` : need(req.body.body, 'اكتب الرد', 4000);
    // حد تاني رد أو العميل كتب حاجة جديدة والموظف لسه ما شافهاش
    if (req.body.seen && q("SELECT 1 FROM messages WHERE ticket_id = ? AND id > ? AND kind IN ('in','out') AND auto = 0").get(t.id, Number(req.body.seen))) throw new HttpError(409, 'وصلت رسالة جديدة وانت بتكتب، بص عليها الأول');
    tx(() => E.reply(t, { body, user: req.user, template, status: req.body.status ? oneOf(req.body.status, ['open', 'pending', 'solved']) : null }));
    if (demo && t.source === 'whatsapp') setTimeout(() => { // عميل التجربة بيرد مرة، عشان الزائر يشوف الرسالة وهي بتوصل
      const now = E.ticket(t.id);
      if (now && now.created_at === t.created_at && now.status !== 'solved' && !q("SELECT 1 FROM messages WHERE ticket_id = ? AND external_id = ?").get(t.id, `demo-${t.id}`)) E.incoming(t.company_id, { customerId: t.customer_id, source: 'whatsapp', channelId: t.channel_id, body: 'تمام، شكراً ليكم', externalId: `demo-${t.id}` });
    }, 6000).unref();
    res.json(fullTicket(req, E.ticket(t.id)));
  });
  app.post('/api/tickets/:n/note', staff, (req, res) => { const t = getTicket(req); tx(() => E.note(t, need(req.body.body, 'اكتب الملاحظة', 4000), req.user.id)); res.json(fullTicket(req, E.ticket(t.id))); });
  app.post('/api/messages/:id/retry', replier, (req, res) => {
    const m = own(req, 'messages', req.params.id, 'الرسالة'), t = E.ticket(m.ticket_id); getTicket(req, t.number);
    if (!['failed', 'unknown'].includes(m.delivery)) throw bad('الرسالة دي مش محتاجة إعادة');
    if (!m.template && !E.canSend(t)) throw new HttpError(409, 'عدّى 24 ساعة على آخر رسالة من العميل');
    q("UPDATE messages SET delivery = 'queued', error = NULL, external_id = NULL, tries = 0, next_try = ? WHERE id = ?").run(clock(), m.id); res.json({ ok: true });
  });
  app.get('/api/messages/:id/media', staff, async (req, res, next) => {
    try {
      const m = own(req, 'messages', req.params.id, 'الملف'), t = E.ticket(m.ticket_id); getTicket(req, t.number);
      const info = m.media && J(m.media);
      if (!info) throw new HttpError(404, 'مفيش ملف');
      if (info.file) return res.sendFile(path.join(__dirname, 'public', 'demo', path.basename(info.file)));
      const f = !demo && await W.media(q('SELECT * FROM channels WHERE id = ?').get(t.channel_id), info);
      if (!f) throw new HttpError(404, 'الملف مش متاح عند واتساب');
      const safe = /^(image\/(jpeg|png|webp)|audio\/[\w.+-]+|video\/(mp4|3gpp)|application\/pdf)/.test(f.type || '');
      res.set({ 'Content-Type': safe ? f.type : 'application/octet-stream', 'Content-Disposition': safe && !f.type.startsWith('application') ? 'inline' : 'attachment', 'Cache-Control': 'private, max-age=3600' }).send(f.data);
    } catch (e) { next(e); }
  });
  function change(t, b, by) {
    if (b.priority !== undefined) E.setPriority(t, oneOf(b.priority, PRIORITY), by);
    if (b.group_id !== undefined) E.setGroup(t, b.group_id ? Number(b.group_id) : null, by);
    if (b.assignee_id !== undefined) E.assign(t, b.assignee_id ? Number(b.assignee_id) : null, by);
    if (b.tags !== undefined) { if (!Array.isArray(b.tags) || b.tags.length > 20) throw bad('العلامات كتير زيادة'); E.patch(t, { tags: JSON.stringify([...new Set(b.tags.map((x) => need(x, 'العلامة فاضية', 40)))]) }); }
    if (b.subject !== undefined) E.patch(t, { subject: need(b.subject, 'اكتب العنوان', 120) });
    if (b.status !== undefined) E.setStatus(t, oneOf(b.status, ['open', 'pending', 'solved']), by);
  }
  app.patch('/api/tickets/:n', replier, (req, res) => { const t = getTicket(req); tx(() => change(t, req.body, req.user.id)); res.json(E.ticket(t.id).number && { ok: true }); });
  app.post('/api/tickets/bulk', replier, (req, res) => {
    if (!Array.isArray(req.body.numbers) || !req.body.numbers.length || req.body.numbers.length > 100) throw bad('اختار من تذكرة لـ 100');
    const { priority, group_id, assignee_id, status } = req.body;
    tx(() => req.body.numbers.forEach((n) => change(getTicket(req, n), { priority, group_id, assignee_id, status }, req.user.id)));
    res.json({ ok: true });
  });
  app.post('/api/tickets/:n/take', replier, (req, res) => {
    const t = getTicket(req); if (t.assignee_id && t.assignee_id !== req.user.id) throw new HttpError(409, 'حد تاني أخدها قبلك');
    tx(() => E.assign(t, req.user.id, req.user.id)); res.json({ ok: true });
  });
  app.post('/api/tickets/:n/merge', replier, (req, res) => { const a = getTicket(req), b = getTicket(req, req.body.into); tx(() => E.merge(a, b, req.user.id)); res.json({ number: b.number }); });
  app.post('/api/tickets/:n/exchange', replier, (req, res) => {
    const t = getTicket(req), o = own(req, 'orders', req.body.order_id, 'الطلب'); if (o.customer_id !== t.customer_id) throw bad('الطلب ده لعميل تاني');
    tx(() => E.exchange(t, o, req.user.id)); res.json(fullTicket(req, E.ticket(t.id)));
  });
  app.post('/api/tickets/:n/macro', replier, (req, res) => {
    const t = getTicket(req), m = own(req, 'macros', req.body.id, 'الرد الجاهز');
    tx(() => J(m.actions).forEach((a) => E.act(t, a, req.user.id))); res.json(fullTicket(req, E.ticket(t.id)));
  });
  app.post('/api/tickets', replier, (req, res) => { // مكالمة أو شكوى بيكتبها الموظف
    const b = req.body, cid = req.user.company_id, country = E.company(cid).country;
    const t = tx(() => {
      let customerId = b.customer_id && own(req, 'customers', b.customer_id, 'العميل').id;
      if (!customerId) { const p = b.phone && U.phone(b.phone, country === 'EG' ? '20' : '966'); if (b.phone && !p) throw bad('رقم الموبايل غير صحيح'); customerId = E.customer(cid, { ...(p ? { kind: 'whatsapp', value: p } : {}), name: need(b.name, 'اكتب اسم العميل', 80) }); }
      return E.create(cid, { customerId, source: oneOf(b.source || 'phone', ['phone', 'manual']), subject: need(b.subject, 'اكتب المشكلة في سطر', 120), body: need(b.body || b.subject, 'اكتب التفاصيل', 4000), priority: oneOf(b.priority || 'normal', PRIORITY), assigneeId: b.assignee_id ? Number(b.assignee_id) : null, groupId: b.group_id ? Number(b.group_id) : null, by: req.user.id });
    });
    res.json({ number: t.number });
  });

  // ---------- العملاء ----------
  app.get('/api/customers', staff, (req, res) => {
    const like = `%${U.norm(text(req.query.q, 80)).replace(/[\\%_]/g, '\\$&')}%`;
    res.json(q(`SELECT c.id, c.name, c.created_at, (SELECT value FROM identities i WHERE i.customer_id = c.id AND i.kind != 'web' LIMIT 1) contact, COUNT(t.id) tickets, SUM(t.status IN ('new','open','pending')) open, ROUND(AVG(t.rating), 1) rating, MAX(COALESCE(t.last_in_at, t.created_at)) last
      FROM customers c LEFT JOIN tickets t ON t.customer_id = c.id AND t.merged_into IS NULL WHERE c.company_id = ? AND c.search LIKE ? ESCAPE '\\' GROUP BY c.id ORDER BY last DESC NULLS LAST LIMIT 100`).all(req.user.company_id, like));
  });
  app.get('/api/customers/:id', staff, (req, res) => {
    const c = own(req, 'customers', req.params.id, 'العميل'), s = scope(req.user);
    const tickets = q(`${CARD} WHERE ${s.sql} AND t.customer_id = ? AND t.merged_into IS NULL ORDER BY t.id DESC LIMIT 100`).all(...s.args, c.id).map(card);
    const story = q(`SELECT m.id, m.kind, m.body, m.at, m.user_id, m.media, t.number, t.source, t.subject, t.status FROM messages m JOIN tickets t ON t.id = m.ticket_id WHERE ${s.sql} AND t.customer_id = ? AND m.kind = 'in' AND m.id = (SELECT MIN(x.id) FROM messages x WHERE x.ticket_id = t.id AND x.kind = 'in') ORDER BY m.at DESC LIMIT 50`).all(...s.args, c.id).map((m) => ({ ...m, media: m.media ? { type: J(m.media).type } : null }));
    res.json({ ...profile(c.company_id, c.id), tickets, story });
  });
  app.patch('/api/customers/:id', replier, (req, res) => {
    const c = own(req, 'customers', req.params.id, 'العميل'), b = req.body, f = b.fields ?? J(c.fields);
    if (typeof f !== 'object' || Array.isArray(f) || Object.keys(f).length > 20) throw bad('البيانات غير صحيحة');
    q('UPDATE customers SET name = ?, note = ?, fields = ? WHERE id = ?').run(need(b.name ?? c.name, 'اكتب الاسم', 80), text(b.note ?? c.note, 1000), JSON.stringify(Object.fromEntries(Object.entries(f).map(([k, v]) => [text(k, 40), text(v, 200)]).filter(([k, v]) => k && v))), c.id);
    E.reindex(c.id); live(c.company_id, { customer: c.id }); res.json({ ok: true });
  });

  // ---------- المقالات والردود الجاهزة ----------
  app.get('/api/articles', staff, (req, res) => res.json(q("SELECT * FROM articles WHERE company_id = ? AND (status != 'draft' OR ?) ORDER BY section, title").all(req.user.company_id, req.user.role === 'light' ? 0 : 1)));
  const articleOf = (b) => [text(b.section, 60), need(b.title, 'اكتب عنوان المقال', 120), need(b.body, 'اكتب المقال', 20000), text(b.reply, 3000), oneOf(b.status || 'draft', ['draft', 'internal', 'public']), clock()];
  app.post('/api/articles', replier, (req, res) => { if (req.body.status === 'public' && req.user.role === 'agent') throw new HttpError(403, 'النشر للعملاء محتاج موافقة المدير'); res.json({ id: id(q('INSERT INTO articles (section, title, body, reply, status, updated_at, company_id) VALUES (?,?,?,?,?,?,?)').run(...articleOf(req.body), req.user.company_id)) }); });
  app.put('/api/articles/:id', replier, (req, res) => {
    const a = own(req, 'articles', req.params.id, 'المقال');
    if (req.user.role === 'agent' && (a.status === 'public' || req.body.status === 'public')) throw new HttpError(403, 'المقالات المنشورة بيعدلها المدير');
    q('UPDATE articles SET section = ?, title = ?, body = ?, reply = ?, status = ?, updated_at = ? WHERE id = ?').run(...articleOf(req.body), a.id); res.json({ ok: true });
  });
  app.delete('/api/articles/:id', boss, (req, res) => { const a = own(req, 'articles', req.params.id, 'المقال'); q('DELETE FROM articles WHERE id = ?').run(a.id); audit(req, 'article.delete', a.title); res.json({ ok: true }); });
  app.post('/api/macros', boss, (req, res) => { const b = req.body, actions = E.checkActions(req.user.company_id, b.actions || []).filter((a) => a.do !== 'reply'); res.json({ id: id(q('INSERT INTO macros (company_id, name, body, actions) VALUES (?,?,?,?)').run(req.user.company_id, need(b.name, 'اكتب اسم الرد', 60), text(b.body, 3000), JSON.stringify(actions))) }); });
  app.put('/api/macros/:id', boss, (req, res) => { const m = own(req, 'macros', req.params.id, 'الرد الجاهز'), b = req.body, actions = E.checkActions(m.company_id, b.actions || []).filter((a) => a.do !== 'reply'); q('UPDATE macros SET name = ?, body = ?, actions = ? WHERE id = ?').run(need(b.name, 'اكتب اسم الرد', 60), text(b.body, 3000), JSON.stringify(actions), m.id); res.json({ ok: true }); });
  app.delete('/api/macros/:id', boss, (req, res) => { const m = own(req, 'macros', req.params.id, 'الرد الجاهز'); q('DELETE FROM macros WHERE id = ?').run(m.id); res.json({ ok: true }); });

  // ---------- الأتمتة ----------
  app.get('/api/rules', boss, (req, res) => res.json(q("SELECT r.*, (SELECT COUNT(*) FROM messages m WHERE m.company_id = r.company_id AND m.kind = 'event' AND m.body = 'rule:' || r.name AND m.at > ?) runs FROM rules r WHERE company_id = ? ORDER BY position, id").all(clock() - 30 * 864e5, req.user.company_id).map((r) => ({ ...r, conditions: J(r.conditions), actions: J(r.actions) }))));
  app.post('/api/rules', boss, (req, res) => { const r = E.checkRule(req.user.company_id, req.body), p = q('SELECT COALESCE(MAX(position), 0) + 1 p FROM rules WHERE company_id = ?').get(req.user.company_id).p; const rid = id(q('INSERT INTO rules (company_id, name, event, after_min, conditions, actions, position) VALUES (?,?,?,?,?,?,?)').run(req.user.company_id, r.name, r.event, r.after, r.conditions, r.actions, p)); audit(req, 'rule.create', r.name); res.json({ id: rid }); });
  app.put('/api/rules/:id', boss, (req, res) => { const o = own(req, 'rules', req.params.id, 'القاعدة'), r = E.checkRule(o.company_id, req.body); q('UPDATE rules SET name = ?, event = ?, after_min = ?, conditions = ?, actions = ? WHERE id = ?').run(r.name, r.event, r.after, r.conditions, r.actions, o.id); audit(req, 'rule.update', r.name); res.json({ ok: true }); });
  app.post('/api/rules/:id/active', boss, (req, res) => { const r = own(req, 'rules', req.params.id, 'القاعدة'); q('UPDATE rules SET active = ? WHERE id = ?').run(req.body.on ? 1 : 0, r.id); audit(req, req.body.on ? 'rule.on' : 'rule.off', r.name); res.json({ ok: true }); });
  app.delete('/api/rules/:id', boss, (req, res) => { const r = own(req, 'rules', req.params.id, 'القاعدة'); q('DELETE FROM rules WHERE id = ?').run(r.id); audit(req, 'rule.delete', r.name); res.json({ ok: true }); });

  // ---------- التقارير ----------
  app.get('/api/reports', boss, (req, res) => {
    const cid = req.user.company_id, days = [1, 7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 7, tz = E.company(cid).cfg.hours.tz, from = clock() - days * 864e5;
    const sum = (a, b) => q(`SELECT COUNT(*) created, ROUND(AVG(first_reply_min), 1) first_reply, SUM(solved_at IS NOT NULL) solved, SUM(reopened > 0) reopened, SUM(reply_late) late, SUM(reply_late = 0 AND first_reply_at IS NOT NULL) on_time, ROUND(AVG(rating), 2) rating, COUNT(rating) rated, ROUND(AVG((solved_at - created_at) / 36e5), 1) solve_hours
      FROM tickets WHERE company_id = ? AND merged_into IS NULL AND created_at >= ? AND created_at < ?`).get(cid, a, b);
    const perDay = {}; for (let ts = from; ts <= clock(); ts += 864e5) { const d = H.local(ts, tz).day; perDay[d] = { day: d, created: 0, solved: 0 }; } { const d = H.local(clock(), tz).day; perDay[d] ||= { day: d, created: 0, solved: 0 }; }
    for (const t of q('SELECT created_at, solved_at FROM tickets WHERE company_id = ? AND merged_into IS NULL AND (created_at >= ? OR solved_at >= ?)').all(cid, from, from)) for (const [k, ts] of [['created', t.created_at], ['solved', t.solved_at]]) if (ts >= from) { const d = H.local(ts, tz).day; (perDay[d] ||= { day: d, created: 0, solved: 0 })[k]++; }
    res.json({ days, now: sum(from, clock() + 1), before: sum(from - days * 864e5, from), perDay: Object.values(perDay).sort((a, b) => a.day.localeCompare(b.day)),
      agents: q("SELECT u.id, u.name, COUNT(t.id) tickets, SUM(t.solved_at IS NOT NULL) solved, SUM(t.reply_late) late, ROUND(AVG(t.first_reply_min), 1) first_reply, ROUND(AVG(t.rating), 1) rating FROM users u JOIN tickets t ON t.assignee_id = u.id WHERE u.company_id = ? AND t.created_at >= ? AND t.merged_into IS NULL GROUP BY u.id ORDER BY solved DESC").all(cid, from),
      sources: q('SELECT source, COUNT(*) n FROM tickets WHERE company_id = ? AND created_at >= ? AND merged_into IS NULL GROUP BY source ORDER BY n DESC').all(cid, from),
      tags: q('SELECT j.value tag, COUNT(*) n FROM tickets t, json_each(t.tags) j WHERE t.company_id = ? AND t.created_at >= ? AND t.merged_into IS NULL GROUP BY j.value ORDER BY n DESC LIMIT 8').all(cid, from),
      ratings: q('SELECT t.number, t.rating, t.rating_note, t.rated_at, c.name customer, t.assignee_id FROM tickets t JOIN customers c ON c.id = t.customer_id WHERE t.company_id = ? AND t.rated_at >= ? ORDER BY t.rated_at DESC LIMIT 20').all(cid, from) });
  });

  // ---------- الإعدادات ----------
  app.get('/api/settings', boss, (req, res) => {
    const cid = req.user.company_id, c = E.company(cid), l = H.local(clock(), c.cfg.hours.tz), monthStart = clock() - (Number(l.day.slice(8)) - 1) * 864e5 - (l.asUtc % 864e5);
    res.json({ name: c.name, slug: c.slug, cfg: c.cfg, can_link: !!secret && secret.length >= 16, public_url: publicUrl,
      users: q('SELECT id, name, email, role, available, capacity, skills, active FROM users WHERE company_id = ? ORDER BY active DESC, id').all(cid).map((u) => ({ ...u, skills: J(u.skills), groups: q('SELECT group_id g FROM members WHERE user_id = ?').all(u.id).map((x) => x.g) })),
      groups: q('SELECT id, name FROM groups WHERE company_id = ? ORDER BY name').all(cid),
      // العدد من عندنا، والحساب النهائي بتاع ميتا
      channels: q("SELECT id, kind, name, public_key, address, active, (SELECT COUNT(*) FROM messages m JOIN tickets t ON t.id = m.ticket_id WHERE t.channel_id = channels.id AND m.kind = 'out' AND m.template IS NULL AND m.delivery IN ('delivered','read') AND m.at >= ?) replies_month FROM channels WHERE company_id = ?").all(monthStart, cid),
      audit: req.user.role === 'admin' ? q('SELECT a.action, a.detail, a.at, u.name FROM audit a LEFT JOIN users u ON u.id = a.user_id WHERE a.company_id = ? ORDER BY a.id DESC LIMIT 50').all(cid) : [] });
  });
  app.put('/api/settings', admin, (req, res) => {
    const c = E.company(req.user.company_id), b = req.body, cfg = { ...J(c.settings) };
    if (b.hours) { const h = { tz: String(b.hours.tz || ''), always: !!b.hours.always, week: b.hours.week || {}, holidays: b.hours.holidays || [] }; if (!H.valid(h)) throw bad('ساعات العمل غير صحيحة'); cfg.hours = h; }
    if (b.sla) cfg.sla = Object.fromEntries(PRIORITY.map((p) => [p, Object.fromEntries(['first', 'next', 'resolve'].map((k) => { const n = Number(b.sla[p]?.[k]); if (!(Number.isInteger(n) && n >= 1 && n <= 43200)) throw bad('مواعيد الرد بالدقايق من 1 لـ 43200'); return [k, n]; }))]));
    for (const [k, max] of [['reopen_days', 30], ['close_days', 90]]) if (b[k] !== undefined) { const n = Number(b[k]); if (!(Number.isInteger(n) && n >= 0 && n <= max)) throw bad('عدد الأيام غير صحيح'); cfg[k] = n; }
    if (b.agents_see) cfg.agents_see = oneOf(b.agents_see, ['all', 'group']);
    for (const k of ['auto_assign', 'rate_on']) if (b[k] !== undefined) cfg[k] = !!b[k];
    if (b.rate_text !== undefined) cfg.rate_text = need(b.rate_text, 'اكتب رسالة التقييم', 300);
    q('UPDATE companies SET name = ?, settings = ? WHERE id = ?').run(need(b.name ?? c.name, 'اكتب اسم الشركة', 80), JSON.stringify(cfg), c.id);
    audit(req, 'settings', Object.keys(b).join(', ')); res.json({ ok: true });
  });
  function saveUser(req, u) {
    const b = req.body, cid = req.user.company_id, role = oneOf(b.role, ['admin', 'manager', 'agent', 'light'], 'اختار الدور'), mail = U.email(b.email), cap = Number(b.capacity ?? 10);
    if (!mail) throw bad('الإيميل غير صحيح');
    if (!(Number.isInteger(cap) && cap >= 1 && cap <= 200)) throw bad('الطاقة من 1 لـ 200 تذكرة');
    const active = b.active === false ? 0 : 1;
    if (u && (u.role === 'admin' && u.active) && (role !== 'admin' || !active) && q("SELECT COUNT(*) n FROM users WHERE company_id = ? AND role = 'admin' AND active = 1").get(cid).n < 2) throw bad('لازم يفضل مسؤول واحد على الأقل');
    const skills = JSON.stringify([...new Set((Array.isArray(b.skills) ? b.skills : []).slice(0, 20).map((s) => text(s, 40)).filter(Boolean))]);
    tx(() => {
      let uid = u?.id;
      if (u) {
        q('UPDATE users SET name = ?, email = ?, role = ?, capacity = ?, skills = ?, active = ? WHERE id = ?').run(need(b.name, 'اكتب الاسم', 60), mail, role, cap, skills, active, u.id);
        if (b.password) q('UPDATE users SET pass = ? WHERE id = ?').run(password(b.password), u.id);
        if (b.password || !active) q('DELETE FROM sessions WHERE user_id = ?').run(u.id);
        // شغل اللي مشي ما يضيعش: يرجع للطابور
        if (!active || role === 'light') for (const t of q("SELECT * FROM tickets WHERE assignee_id = ? AND status IN ('new','open','pending')").all(u.id)) E.assign(t, null, req.user.id);
      } else uid = id(q('INSERT INTO users (company_id, name, email, role, pass, capacity, skills) VALUES (?,?,?,?,?,?,?)').run(cid, need(b.name, 'اكتب الاسم', 60), mail, role, password(b.password), cap, skills));
      q('DELETE FROM members WHERE user_id = ?').run(uid);
      for (const g of new Set(b.groups || [])) q('INSERT INTO members (group_id, user_id) VALUES (?,?)').run(own(req, 'groups', g, 'الفريق').id, uid);
      audit(req, u ? 'user.update' : 'user.create', b.name);
    });
    live(cid, { users: 1 });
  }
  app.post('/api/users', admin, (req, res) => { saveUser(req); res.json({ ok: true }); });
  app.put('/api/users/:id', admin, (req, res) => { if (demo) throw bad('تعديل الحسابات مقفول في نسخة التجربة'); saveUser(req, own(req, 'users', req.params.id, 'الموظف')); res.json({ ok: true }); });
  app.post('/api/groups', admin, (req, res) => { const gid = id(q('INSERT INTO groups (company_id, name) VALUES (?,?)').run(req.user.company_id, need(req.body.name, 'اكتب اسم الفريق', 60))); audit(req, 'group.create', req.body.name); res.json({ id: gid }); });
  app.put('/api/groups/:id', admin, (req, res) => { const g = own(req, 'groups', req.params.id, 'الفريق'); q('UPDATE groups SET name = ? WHERE id = ?').run(need(req.body.name, 'اكتب اسم الفريق', 60), g.id); res.json({ ok: true }); });
  app.post('/api/channels/whatsapp', admin, (req, res) => {
    if (demo) throw bad('ربط الأرقام مقفول في نسخة التجربة');
    const b = req.body, address = U.digits(b.phone_number_id).replace(/\D/g, ''); if (address.length < 6) throw bad('رقم التعريف (Phone number ID) غير صحيح');
    const verify = U.token(12), sealed = U.seal(JSON.stringify({ token: need(b.token, 'حط مفتاح الوصول', 1000), app_secret: need(b.app_secret, 'حط App secret', 200), verify }), secret), key = U.token(12);
    q("INSERT INTO channels (company_id, kind, name, public_key, address, secret) VALUES (?,'whatsapp',?,?,?,?)").run(req.user.company_id, need(b.name || 'واتساب', '', 60), key, address, sealed);
    audit(req, 'channel.create', 'whatsapp'); res.json({ webhook: `${publicUrl}/hooks/whatsapp/${key}`, verify }); // رمز التأكيد بيظهر مرة واحدة
  });
  app.post('/api/channels/:id/active', admin, (req, res) => { const c = own(req, 'channels', req.params.id, 'القناة'); q('UPDATE channels SET active = ? WHERE id = ?').run(req.body.on ? 1 : 0, c.id); audit(req, req.body.on ? 'channel.on' : 'channel.off', c.name); res.json({ ok: true }); });

  app.post('/api/api-key', admin, (req, res) => { if (demo) throw bad('مقفول في نسخة التجربة'); const k = `sk_${U.token(24)}`; q('UPDATE companies SET api_hash = ? WHERE id = ?').run(U.sha(k), req.user.company_id); audit(req, 'api-key'); res.json({ key: k }); }); // بيظهر مرة واحدة
  app.post('/api/v1/orders', (req, res) => { // نظام المتجر بيبعت الطلب أو تحديثه
    throttle(`api:${req.ip}`, 600, 60e3);
    const k = /^Bearer (sk_[a-f0-9]{48})$/.exec(req.get('authorization') || '')?.[1], c = k && q('SELECT id FROM companies WHERE api_hash = ?').get(U.sha(k));
    if (!c) throw new HttpError(401, 'المفتاح غلط');
    tx(() => E.order(c.id, req.body)); res.json({ ok: true });
  });

  // ---------- صفحة العميل ----------
  const bySlug = (slug) => { const c = q('SELECT id, name, slug FROM companies WHERE slug = ?').get(String(slug)); if (!c) throw new HttpError(404, 'الصفحة مش موجودة'); return c; };
  app.get('/api/help/:slug', (req, res) => {
    const c = bySlug(req.params.slug), cfg = E.company(c.id).cfg;
    res.json({ name: c.name, open: H.isOpen(clock(), cfg.hours), chat: q("SELECT public_key FROM channels WHERE company_id = ? AND kind = 'web' AND active = 1").get(c.id)?.public_key || null, articles: q("SELECT id, section, title, body FROM articles WHERE company_id = ? AND status = 'public' ORDER BY section, helpful DESC, title").all(c.id) });
  });
  app.post('/api/help/:slug/:id/vote', (req, res) => {
    const c = bySlug(req.params.slug); throttle(`v:${req.ip}:${Number(req.params.id)}`, 1, 864e5);
    q(`UPDATE articles SET ${req.body.yes ? 'helpful = helpful' : 'unhelpful = unhelpful'} + 1 WHERE id = ? AND company_id = ? AND status = 'public'`).run(Number(req.params.id) || 0, c.id); res.json({ ok: true });
  });
  const channelOf = (key) => { const ch = q("SELECT * FROM channels WHERE public_key = ? AND kind = 'web' AND active = 1").get(String(key)); if (!ch) throw new HttpError(404, 'الشات مش متاح'); return ch; };
  const visitor = (req, ch) => { const t = /^[a-f0-9]{48}$/.test(req.get('x-visitor') || '') && req.get('x-visitor'); return t && q('SELECT * FROM web_visitors WHERE token_hash = ? AND channel_id = ?').get(U.sha(t), ch.id); };
  const chatOf = (ch, v) => v ? q("SELECT m.id, m.kind, m.auto, m.body, m.at, (SELECT name FROM users WHERE id = m.user_id) by_name FROM messages m JOIN tickets t ON t.id = m.ticket_id WHERE t.channel_id = ? AND t.customer_id = ? AND m.kind IN ('in','out') ORDER BY m.at DESC, m.id DESC LIMIT 100").all(ch.id, v.customer_id).reverse().map((m) => ({ ...m, by_name: m.by_name?.split(' ')[0] })) : [];
  app.get('/api/chat/:key', (req, res) => { const ch = channelOf(req.params.key), c = E.company(ch.company_id); res.json({ name: c.name, slug: c.slug, open: H.isOpen(clock(), c.cfg.hours), messages: chatOf(ch, visitor(req, ch)) }); });
  app.post('/api/chat/:key', (req, res) => {
    const ch = channelOf(req.params.key), body = need(req.body.body, 'اكتب رسالتك', 3000);
    throttle(`chat:${req.ip}`, 60, 10 * 60e3);
    let v = visitor(req, ch), token;
    if (!v) {
      throttle(`new:${req.ip}`, 10, 36e5); token = U.token();
      // الرقم اللي الزائر يكتبه معلومة بس، وما بيربطوش بملف عميل موجود
      const claimed = U.phone(req.body.phone, E.company(ch.company_id).country === 'EG' ? '20' : '966');
      tx(() => { const cust = E.customer(ch.company_id, { kind: 'web', value: U.sha(token), name: text(req.body.name, 60) || 'زائر الموقع', fields: claimed ? { 'رقم كتبه العميل': claimed } : {} }); q('INSERT INTO web_visitors (token_hash, company_id, channel_id, customer_id, created_at) VALUES (?,?,?,?,?)').run(U.sha(token), ch.company_id, ch.id, cust, clock()); });
      v = q('SELECT * FROM web_visitors WHERE token_hash = ?').get(U.sha(token));
    }
    E.incoming(ch.company_id, { customerId: v.customer_id, source: 'web', channelId: ch.id, body });
    res.json({ token, messages: chatOf(ch, v) });
  });
  const rated = (tok) => { const t = /^[a-f0-9]{32}$/.test(tok) && q('SELECT t.*, c.name company, (SELECT name FROM users WHERE id = t.assignee_id) agent FROM tickets t JOIN companies c ON c.id = t.company_id WHERE t.rate_token = ?').get(tok); if (!t || t.solved_at == null || clock() > t.solved_at + 14 * 864e5) throw new HttpError(404, 'رابط التقييم خلص'); return t; };
  app.get('/api/rate/:t', (req, res) => { throttle(`rt:${req.ip}`, 100); const t = rated(req.params.t); res.json({ company: t.company, agent: t.agent?.split(' ')[0] || null, rating: t.rating, note: t.rating_note }); });
  app.post('/api/rate/:t', (req, res) => {
    throttle(`rt:${req.ip}`, 100); const t = rated(req.params.t), n = Number(req.body.rating); if (!(Number.isInteger(n) && n >= 1 && n <= 5)) throw bad('اختار من نجمة لـ 5');
    tx(() => { E.patch(t, { rating: n, rating_note: text(req.body.note, 500) || null, rated_at: clock() }); E.event(t, `rated:${n}`); }); res.json({ ok: true });
  });

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'غير موجود')));
  const pub = path.join(__dirname, 'public'), page = (f) => (_req, res) => res.sendFile(path.join(pub, f));
  app.get('/help/:slug', page('help.html')); app.get('/chat/:key', page('chat.html')); app.get('/rate/:t', page('rate.html'));
  app.use(express.static(pub, { setHeaders: (res, f) => res.set('Cache-Control', /fonts|demo/.test(f) ? 'public, max-age=604800' : 'no-cache') }));
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'الملف كبير زيادة' });
    if (err.type?.startsWith('entity')) return res.status(400).json({ error: 'طلب غير صحيح' });
    if (/UNIQUE constraint failed/.test(err.message)) return res.status(409).json({ error: 'الاسم أو الإيميل أو الرقم ده متسجل قبل كده' });
    console.error(err); res.status(500).json({ error: 'حصلت مشكلة، جرّب تاني' });
  });
  Object.assign(app.locals, { E, W, q, tx, newCompany, tick: () => { E.tick(); return flush(); } });
  return app;
}

// نسخة احتياطية يومية، ونحتفظ بآخر 14
function backup(db, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `support-${new Date().toISOString().slice(0, 10)}.db`);
  if (!fs.existsSync(f)) db.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`);
  for (const old of fs.readdirSync(dir).filter((x) => /^support-.*\.db$/.test(x)).sort().slice(0, -14)) fs.rmSync(path.join(dir, old));
}

if (require.main === module) {
  const db = open(), demo = process.env.DEMO === '1';
  let shift = 0; // بيانات التجربة بتتكتب بتواريخ قديمة، وبعدها الساعة ترجع طبيعي
  const app = createApp(db, { clock: () => Date.now() + shift });
  if (demo) {
    const { reset } = require('./seed'), run = () => reset(db, app.locals, (ms) => { shift = ms; });
    run(); setInterval(run, 4 * 3600e3); // ترجع لأولها كل 4 ساعات
  } else {
    const dir = process.env.BACKUP_DIR || path.join(__dirname, 'data', 'backups'), run = () => { try { backup(db, dir); } catch (e) { console.error('backup', e.message); } };
    run(); setInterval(run, 6 * 3600e3);
  }
  setInterval(() => { try { app.locals.tick(); } catch (e) { console.error('tick', e); } }, 30e3);
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`http://localhost:${port}`));
}
module.exports = { createApp, backup };
