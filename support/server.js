const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const { open } = require('./db');
const U = require('./lib/util');
const H = require('./lib/hours');
const Countries = require('./lib/countries');
const makeEngine = require('./lib/engine');
const makeWhatsapp = require('./lib/whatsapp');
const makeMail = require('./lib/mail');
const makeFiles = require('./lib/files');
const More = require('./lib/more');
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
    if (req.path === '/widget.js' || /^\/api\/chat\/[\w]+\/look$/.test(req.path)) res.set('Access-Control-Allow-Origin', '*'); // شكل الزرار بس، مفيهوش بيانات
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
  const K = More.hooks({ q, clock, demo, secret, post: opts.post });
  const E = makeEngine({ q, tx, clock, live, publicUrl, hook: K.add });
  const F = makeFiles({ q, clock });
  const M = makeMail({ q, tx, clock, E, live, secret, saveFile: F.save, transport: opts.transport });
  const W = makeWhatsapp({ q, tx, clock, E, live, secret, mail: () => M, fetch: opts.fetch });
  const flush = () => (demo ? demoFlush() : Promise.all([W.flush(), K.flush()])).catch((e) => console.error('send', e.message));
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
    if (req.method !== 'GET' && !req.is('application/json') && !(req.is('application/octet-stream') && /^\/(files|chat\/\w+\/file)$/.test(req.path))) return next(bad('طلب غير صحيح')); // يمنع الطلبات من مواقع تانية
    const t = cookie(req, 'sup');
    if (t) req.user = q('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1').get(U.sha(t), Date.now());
    if (req.method !== 'GET') res.on('finish', flush);
    next();
  });
  const auth = (...roles) => (req, _res, next) => next(!req.user ? new HttpError(401, 'سجّل الدخول الأول') : roles.length && !roles.includes(req.user.role) ? new HttpError(403, 'مش من صلاحياتك') : undefined);
  const staff = auth(), replier = auth('admin', 'manager', 'agent'), boss = auth('admin', 'manager'), admin = auth('admin');
  const perm = (p) => (req, _res, next) => next(!req.user ? new HttpError(401, 'سجّل الدخول الأول') : E.allowed(req.user, p) ? undefined : new HttpError(403, 'مش من صلاحياتك'));
  const hits = new Map();
  function throttle(key, max, ms = 15 * 60e3) {
    const now = Date.now(), a = hits.get(key);
    if (hits.size > 20000) hits.clear();
    if (a && now - a.first < ms) { if (a.count >= max) throw new HttpError(429, 'محاولات كتير، استنى شوية وجرّب تاني'); a.count++; } else hits.set(key, { first: now, count: 1 });
  }
  const own = (req, table, rowId) => { const r = q(`SELECT * FROM ${table} WHERE id = ? AND company_id = ?`).get(Number(rowId) || 0, req.user.company_id); if (!r) throw new HttpError(404, 'مش موجود'); return r; };

  // نسخة التجربة فيها متجر سعودي ومتجر مصري، وواحد من كل دور
  const shop = (c) => ({ country: c.country, help: c.slug, people: q("SELECT id, name, role FROM users WHERE company_id = ? AND active = 1 ORDER BY CASE role WHEN 'agent' THEN 0 WHEN 'manager' THEN 1 WHEN 'admin' THEN 2 ELSE 3 END, id").all(c.id).filter((u, i, a) => a.findIndex((x) => x.role === u.role) === i) });
  app.get('/api/public', (_req, res) => res.json({ demo, shops: demo ? q('SELECT id, slug, country FROM companies ORDER BY id').all().map(shop) : [] }));
  app.post('/api/demo-login', (req, res) => {
    const u = demo && q('SELECT id FROM users WHERE id = ? AND active = 1').get(Number(req.body.id) || 0);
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
    const country = oneOf(b.country || 'SA', Countries.list, 'البلد لازم مصر أو السعودية'), hours = { ...makeEngine.DEFAULTS.hours, tz: Countries.of(country).tz };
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
    const { nav, status_names, breaks, approvals, scorecard, goals, brand } = c.cfg;
    res.json({ id: u.id, name: u.name, role: u.role, available: !!u.available, away: u.away, prefs: J(u.prefs), perms: Object.keys(makeEngine.PERMS).filter((p) => E.allowed(u, p)), demo, company: { name: c.name, slug: c.slug, country: c.country, currency: Countries.of(c.country).currency, tz: c.cfg.hours.tz }, now: clock(),
      cfg: { nav, status_names, breaks, approvals, scorecard, goals, brand }, unread: q('SELECT COUNT(*) n FROM alerts WHERE user_id = ? AND read = 0').get(u.id).n, views: X.viewsOf(u),
      types: q('SELECT id, name, color, fields, sla, group_id FROM types WHERE company_id = ? ORDER BY id').all(c.id).map((y) => ({ ...y, fields: J(y.fields), sla: y.sla && J(y.sla) })), fields: q('SELECT id, target, name, kind, options, required, position FROM fields WHERE company_id = ? ORDER BY position, id').all(c.id).map((f) => ({ ...f, options: J(f.options) })),
      statuses: q('SELECT id, name, base, color FROM statuses WHERE company_id = ? ORDER BY id').all(c.id), incidents: q('SELECT id, title, note, public FROM incidents WHERE company_id = ? AND solved_at IS NULL ORDER BY id DESC LIMIT 30').all(c.id),
      users: q('SELECT id, name, role, available, active, away FROM users WHERE company_id = ? ORDER BY name').all(c.id), groups: q('SELECT id, name FROM groups WHERE company_id = ? ORDER BY name').all(c.id),
      macros: q('SELECT id, name, body, actions FROM macros WHERE company_id = ? ORDER BY name').all(c.id).map((m) => ({ ...m, actions: J(m.actions) })) });
  });
  app.post('/api/me/available', replier, (req, res) => { q('UPDATE users SET available = ?, away = NULL WHERE id = ?').run(req.body.on ? 1 : 0, req.user.id); q('UPDATE breaks SET stop = ? WHERE user_id = ? AND stop IS NULL').run(clock(), req.user.id); live(req.user.company_id, { users: 1 }); res.json({ ok: true }); });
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
    mine: "t.status IN ('new','open','pending') AND t.assignee_id = @me AND @awake", unassigned: "t.status IN ('new','open','pending') AND t.assignee_id IS NULL AND @awake",
    open: "t.status IN ('new','open','pending') AND @awake", all: 't.merged_into IS NULL', late: "t.status IN ('new','open') AND (t.reply_due < @now OR t.resolve_due < @now)", waiting: "t.status = 'pending'", solved: "t.status IN ('solved','closed') AND t.merged_into IS NULL",
  };
  const fill = (sql, u) => sql.replaceAll('@awake', '(t.snooze_until IS NULL OR t.reply_due < @now OR t.resolve_due < @now)'). // المتأجلة بتستخبى، إلا لو اتأخرت
    replaceAll('@me', String(u.id)).replaceAll('@now', String(clock()));
  const CARD = `SELECT t.id, t.number, t.subject, t.source, t.status, t.priority, t.group_id, t.assignee_id, t.tags, t.reply_due, t.resolve_due, t.reply_late, t.resolve_late, t.waiting_since, t.status_at, t.rating, t.updated_at, t.customer_id, t.type_id, t.status_id, t.incident_id, t.snooze_until, c.vip, c.name customer,
    (SELECT json_object('kind', m.kind, 'body', substr(m.body, 1, 140), 'at', m.at, 'auto', m.auto) FROM messages m WHERE m.ticket_id = t.id AND m.kind IN ('in','out') ORDER BY m.id DESC LIMIT 1) last FROM tickets t JOIN customers c ON c.id = t.customer_id`;
  const card = (r) => ({ ...r, tags: J(r.tags), last: r.last ? J(r.last) : null });
  app.get('/api/tickets', staff, (req, res) => {
    const s = scope(req.user), saved = Number(req.query.saved) ? X.viewsOf(req.user).find((v) => v.id === Number(req.query.saved)) : null, view = saved ? 'all' : oneOf(req.query.view || 'mine', Object.keys(VIEWS)), args = [...s.args];
    let where = `${s.sql} AND ${fill(VIEWS[view], req.user)}`;
    if (saved) { const f = X.viewSql(saved.filters, req.user); where += ` AND ${f.sql}`; args.push(...f.args); }
    for (const k of ['source', 'priority']) if (req.query[k]) { where += ` AND t.${k} = ?`; args.push(String(req.query[k])); }
    for (const k of ['assignee_id', 'group_id', 'customer_id', 'type_id', 'incident_id']) if (req.query[k]) { where += ` AND t.${k} = ?`; args.push(Number(req.query[k]) || 0); }
    if (req.query.tag) { where += ' AND EXISTS (SELECT 1 FROM json_each(t.tags) WHERE value = ?)'; args.push(String(req.query.tag)); }
    const order = view === 'solved' ? 't.solved_at DESC' : 't.reply_due IS NULL, t.reply_due, t.updated_at DESC', page = Math.max(0, Number(req.query.page) || 0) | 0;
    const rows = once(`${CARD} WHERE ${where} ORDER BY ${order}, t.id DESC LIMIT 51 OFFSET ${page * 50}`).all(...args);
    const counts = Object.fromEntries(['mine', 'unassigned', 'open', 'late', 'waiting'].map((v) => [v, once(`SELECT COUNT(*) n FROM tickets t WHERE ${s.sql} AND ${fill(VIEWS[v], req.user)}`).get(...s.args).n]));
    for (const v of X.viewsOf(req.user)) { const f = X.viewSql(v.filters, req.user); counts[`v${v.id}`] = once(`SELECT COUNT(*) n FROM tickets t WHERE ${s.sql} AND ${f.sql}`).get(...s.args, ...f.args).n; }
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
  const hide = (v) => `•••${String(v).slice(-3)}`;
  const contactsOf = (u, custId) => { const see = E.allowed(u, 'phones'); return q('SELECT kind, value FROM identities WHERE customer_id = ?').all(custId).filter((x) => x.kind !== 'web').map((x) => (see ? x : { kind: x.kind, value: hide(x.value), hidden: true })); };
  const profile = (cid, custId, u) => { const c = q('SELECT * FROM customers WHERE id = ? AND company_id = ?').get(custId, cid), see = E.allowed(u, 'phones'), f = J(c.fields); if (!see) for (const k of ['رقم كتبه العميل', 'إيميل كتبه العميل']) if (f[k]) f[k] = hide(f[k]); return { id: c.id, name: c.name, note: c.note, vip: !!c.vip, blocked: !!c.blocked, labels: J(c.labels), fields: f, since: c.created_at, orders: q('SELECT id, ref, title, amount, status, image, at FROM orders WHERE customer_id = ? ORDER BY at DESC LIMIT 20').all(c.id), contacts: contactsOf(u, c.id) }; };
  const fullTicket = (req, t) => {
    const s = scope(req.user);
    return { ...t, tags: J(t.tags), fields: J(t.fields), rate_token: undefined, track_token: undefined, reply_to: undefined, merged_number: t.merged_into ? E.ticket(t.merged_into).number : null, customer: profile(t.company_id, t.customer_id, req.user), form: E.fieldsOf(t).map((f) => f.id), incident: t.incident_id ? q('SELECT id, title, solved_at FROM incidents WHERE id = ?').get(t.incident_id) : null,
      tasks: q('SELECT id, title, user_id, due_at, done_at FROM tasks WHERE ticket_id = ? ORDER BY done_at IS NOT NULL, id').all(t.id), approvals: q('SELECT id, kind, amount, reason, by_user, state, decided_by, answer, at FROM approvals WHERE ticket_id = ? ORDER BY id DESC').all(t.id), scheduled: q("SELECT id, body, send_at, user_id FROM scheduled WHERE ticket_id = ? AND state = 'waiting' ORDER BY send_at").all(t.id),
      review: (E.allowed(req.user, 'quality') || t.assignee_id === req.user.id) && q('SELECT scores, score, note, by_user, at FROM reviews WHERE ticket_id = ?').get(t.id) || null,
      messages: q('SELECT id, kind, user_id, auto, body, media, template, delivery, error, at FROM messages WHERE ticket_id = ? ORDER BY at, id').all(t.id).map((m) => ({ ...m, media: m.media ? { type: J(m.media).type, name: J(m.media).name, mime: J(m.media).mime } : null, template: undefined })),
      history: q(`SELECT t.number, t.subject, t.source, t.status, t.created_at, t.rating FROM tickets t WHERE ${s.sql} AND t.customer_id = ? AND t.id != ? AND t.merged_into IS NULL ORDER BY t.id DESC LIMIT 8`).all(...s.args, t.customer_id, t.id),
      suggestions: ['new', 'open', 'pending'].includes(t.status) ? E.suggest(t) : [], can_reply: !!t.channel_id && t.status !== 'closed', window_open: !!E.windowOpen(t), window_until: t.source === 'whatsapp' && t.last_in_at ? t.last_in_at + 864e5 : null, others: others(t, req.user.id), now: clock() };
  };
  app.get('/api/tickets/:n', staff, (req, res) => res.json(fullTicket(req, getTicket(req))));
  app.post('/api/tickets/:n/reply', replier, (req, res) => {
    throttle(`rep:${req.user.id}`, 60, 60e3);
    const t = getTicket(req), tpl = req.body.template;
    const template = tpl ? { name: need(tpl.name, 'اكتب اسم القالب', 512), language: text(tpl.language, 10) || 'ar', params: (Array.isArray(tpl.params) ? tpl.params : []).slice(0, 20).map((x) => need(x, 'كمّل بيانات القالب', 1000)) } : null;
    const f = req.body.file && !template ? X.fileFor(req, req.body.file) : null;
    const body = template ? `قالب: ${template.name}${template.params.length ? ` (${template.params.join('، ')})` : ''}` : f ? text(req.body.body, 4000) || f.name : need(req.body.body, 'اكتب الرد', 4000);
    if (f && t.source === 'whatsapp' && f.media.type === 'image' && f.media.mime === 'image/webp') throw bad('واتساب بيقبل صور JPG وPNG بس');
    // حد تاني رد أو العميل كتب حاجة جديدة والموظف لسه ما شافهاش
    if (req.body.seen && q("SELECT 1 FROM messages WHERE ticket_id = ? AND id > ? AND kind IN ('in','out') AND auto = 0").get(t.id, Number(req.body.seen))) throw new HttpError(409, 'وصلت رسالة جديدة وانت بتكتب، بص عليها الأول');
    tx(() => { if (f) q('UPDATE files SET ticket_id = ? WHERE id = ?').run(t.id, f.id); E.reply(t, { body, user: req.user, template, media: f?.media, statusId: req.body.status_id ? Number(req.body.status_id) : null, status: req.body.status ? oneOf(req.body.status, ['open', 'pending', 'solved']) : null }); });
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
      if (info.fid) return F.serve(res, q('SELECT name, mime, data FROM files WHERE id = ? AND company_id = ?').get(info.fid, m.company_id));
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
    if (b.type_id !== undefined) E.setType(t, b.type_id ? Number(b.type_id) : null, by);
    if (b.fields !== undefined) E.patch(t, { fields: JSON.stringify(E.checkFields(t.company_id, 'ticket', b.fields, J(t.fields))) });
    if (b.status_id) E.setStatus(t, null, by, { statusId: Number(b.status_id) }); else if (b.status !== undefined) E.setStatus(t, oneOf(b.status, ['open', 'pending', 'solved']), by);
  }
  app.patch('/api/tickets/:n', replier, (req, res) => { const t = getTicket(req); tx(() => change(t, req.body, req.user.id)); res.json(E.ticket(t.id).number && { ok: true }); });
  app.post('/api/tickets/bulk', perm('bulk'), (req, res) => {
    if (!Array.isArray(req.body.numbers) || !req.body.numbers.length || req.body.numbers.length > 100) throw bad('اختار من تذكرة لـ 100');
    const { priority, group_id, assignee_id, status, type_id, tag, incident_id } = req.body; if (incident_id) { if (own(req, 'incidents', incident_id).solved_at) throw bad('العطل ده اتحل'); }
    tx(() => req.body.numbers.forEach((n) => change(getTicket(req, n), { priority, group_id, assignee_id, status, type_id }, req.user.id)));
    if (tag || incident_id) tx(() => req.body.numbers.forEach((n) => { const t = getTicket(req, n); if (tag) E.act(t, { do: 'tag', value: need(tag, 'العلامة فاضية', 40) }, req.user.id); if (incident_id) E.patch(t, { incident_id: Number(incident_id) }); }));
    res.json({ ok: true });
  });
  app.post('/api/tickets/:n/take', replier, (req, res) => {
    const t = getTicket(req); if (t.assignee_id && t.assignee_id !== req.user.id) throw new HttpError(409, 'حد تاني أخدها قبلك');
    tx(() => E.assign(t, req.user.id, req.user.id)); res.json({ ok: true });
  });
  app.post('/api/tickets/:n/merge', perm('merge'), (req, res) => { const a = getTicket(req), b = getTicket(req, req.body.into); tx(() => E.merge(a, b, req.user.id)); res.json({ number: b.number }); });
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
      if (!customerId) { const p = b.phone && U.phone(b.phone, Countries.has(b.phone_country) ? b.phone_country : country); if (b.phone && !p) throw bad('رقم الموبايل غير صحيح'); customerId = E.customer(cid, { ...(p ? { kind: 'whatsapp', value: p } : {}), name: need(b.name, 'اكتب اسم العميل', 80) }); }
      return E.create(cid, { customerId, source: oneOf(b.source || 'phone', ['phone', 'manual']), subject: need(b.subject, 'اكتب المشكلة في سطر', 120), body: need(b.body || b.subject, 'اكتب التفاصيل', 4000), priority: oneOf(b.priority || 'normal', PRIORITY), assigneeId: b.assignee_id ? Number(b.assignee_id) : null, groupId: b.group_id ? Number(b.group_id) : null, typeId: b.type_id ? Number(b.type_id) : null, fields: b.fields ? E.checkFields(cid, 'ticket', b.fields) : {}, by: req.user.id });
    });
    res.json({ number: t.number });
  });

  // ---------- العملاء ----------
  app.get('/api/customers', staff, (req, res) => {
    const like = `%${U.norm(text(req.query.q, 80)).replace(/[\\%_]/g, '\\$&')}%`;
    res.json(q(`SELECT c.id, c.name, c.vip, c.blocked, c.labels, c.created_at, (SELECT json_object('kind', kind, 'value', value) FROM identities i WHERE i.customer_id = c.id AND i.kind != 'web' ORDER BY kind = 'whatsapp' DESC LIMIT 1) contact, COUNT(t.id) tickets, SUM(t.status IN ('new','open','pending')) open, ROUND(AVG(t.rating), 1) rating, MAX(COALESCE(t.last_in_at, t.created_at)) last
      FROM customers c LEFT JOIN tickets t ON t.customer_id = c.id AND t.merged_into IS NULL WHERE c.company_id = ? AND c.search LIKE ? ESCAPE '\\' AND (? = '' OR (? = 'vip' AND c.vip = 1) OR (? = 'blocked' AND c.blocked = 1) OR EXISTS (SELECT 1 FROM json_each(c.labels) WHERE value = ?)) GROUP BY c.id ORDER BY last DESC NULLS LAST LIMIT 100`).all(req.user.company_id, like, ...Array(4).fill(text(req.query.label, 40))).map((c) => { const x = c.contact && J(c.contact); return { ...c, labels: J(c.labels), contact: x && (E.allowed(req.user, 'phones') ? x : { kind: x.kind, value: hide(x.value), hidden: true }) }; }));
  });
  app.get('/api/labels', staff, (req, res) => res.json(q('SELECT DISTINCT j.value v FROM customers c, json_each(c.labels) j WHERE c.company_id = ? ORDER BY v LIMIT 60').all(req.user.company_id).map((x) => x.v)));
  app.get('/api/customers/:id', staff, (req, res) => {
    const c = own(req, 'customers', req.params.id, 'العميل'), s = scope(req.user);
    const tickets = q(`${CARD} WHERE ${s.sql} AND t.customer_id = ? AND t.merged_into IS NULL ORDER BY t.id DESC LIMIT 100`).all(...s.args, c.id).map(card);
    const story = q(`SELECT m.id, m.kind, m.body, m.at, m.user_id, m.media, t.number, t.source, t.subject, t.status FROM messages m JOIN tickets t ON t.id = m.ticket_id WHERE ${s.sql} AND t.customer_id = ? AND m.kind = 'in' AND m.id = (SELECT MIN(x.id) FROM messages x WHERE x.ticket_id = t.id AND x.kind = 'in') ORDER BY m.at DESC LIMIT 50`).all(...s.args, c.id).map((m) => ({ ...m, media: m.media ? { type: J(m.media).type } : null }));
    res.json({ ...profile(c.company_id, c.id, req.user), tickets, story });
  });
  app.patch('/api/customers/:id', perm('customers_edit'), (req, res) => {
    const c = own(req, 'customers', req.params.id, 'العميل'), b = req.body, old = J(c.fields); let f = b.fields ? { ...old, ...b.fields } : old;
    for (const k of ['رقم كتبه العميل', 'إيميل كتبه العميل']) if (old[k]) f[k] = old[k]; // كلام العميل ما بيتعدلش، ولو مخفي ما يتكتبش عليه
    if (b.custom) { const now = Object.fromEntries(Object.entries(f).filter(([k]) => /^f\d+$/.test(k)).map(([k, v]) => [k.slice(1), v])), next = E.checkFields(c.company_id, 'customer', b.custom, now); f = { ...Object.fromEntries(Object.entries(f).filter(([k]) => !/^f\d+$/.test(k))), ...Object.fromEntries(Object.entries(next).map(([k, v]) => [`f${k}`, v])) }; }
    if (typeof f !== 'object' || Array.isArray(f) || Object.keys(f).length > 60) throw bad('البيانات غير صحيحة');
    q('UPDATE customers SET name = ?, note = ?, fields = ? WHERE id = ?').run(need(b.name ?? c.name, 'اكتب الاسم', 80), text(b.note ?? c.note, 1000), JSON.stringify(Object.fromEntries(Object.entries(f).map(([k, v]) => [text(k, 40), typeof v === 'string' ? text(v, 500) : v]).filter(([k, v]) => k && v))), c.id);
    if (b.labels !== undefined) { if (!Array.isArray(b.labels) || b.labels.length > 20) throw bad('التصنيفات كتير زيادة'); q('UPDATE customers SET labels = ? WHERE id = ?').run(JSON.stringify([...new Set(b.labels.map((x) => text(x, 40)).filter(Boolean))]), c.id); }
    if (b.vip !== undefined) q('UPDATE customers SET vip = ? WHERE id = ?').run(b.vip ? 1 : 0, c.id);
    if (b.blocked !== undefined && !!c.blocked !== !!b.blocked) { q('UPDATE customers SET blocked = ? WHERE id = ?').run(b.blocked ? 1 : 0, c.id); audit(req, b.blocked ? 'customer.block' : 'customer.unblock', c.name); }
    E.reindex(c.id); live(c.company_id, { customer: c.id }); res.json({ ok: true });
  });

  // ---------- التخصيص وشغل الفريق (lib/more.js) ----------
  const bySlug = (slug) => { const c = q('SELECT id, name, slug FROM companies WHERE slug = ?').get(String(slug)); if (!c) throw new HttpError(404, 'الصفحة مش موجودة'); return c; };
  const X = More.mount(app, { q, tx, once, clock, E, F, live, demo, secret, publicUrl, auth, perm, own, getTicket, scope, audit, throttle, bySlug, CARD, card });

  // ---------- المقالات والردود الجاهزة ----------
  app.get('/api/articles', staff, (req, res) => res.json(q("SELECT * FROM articles WHERE company_id = ? AND (status != 'draft' OR ?) ORDER BY section, title").all(req.user.company_id, req.user.role === 'light' ? 0 : 1)));
  const articleOf = (b) => [text(b.section, 60), need(b.title, 'اكتب عنوان المقال', 120), need(b.body, 'اكتب المقال', 20000), text(b.reply, 3000), oneOf(b.status || 'draft', ['draft', 'internal', 'public']), clock()];
  app.post('/api/articles', replier, (req, res) => { if (req.body.status === 'public' && !E.allowed(req.user, 'publish')) throw new HttpError(403, 'النشر للعملاء محتاج موافقة المدير'); res.json({ id: id(q('INSERT INTO articles (section, title, body, reply, status, updated_at, company_id) VALUES (?,?,?,?,?,?,?)').run(...articleOf(req.body), req.user.company_id)) }); });
  app.put('/api/articles/:id', replier, (req, res) => {
    const a = own(req, 'articles', req.params.id, 'المقال');
    if (!E.allowed(req.user, 'publish') && (a.status === 'public' || req.body.status === 'public')) throw new HttpError(403, 'المقالات المنشورة بيعدلها المدير');
    q('UPDATE articles SET section = ?, title = ?, body = ?, reply = ?, status = ?, updated_at = ? WHERE id = ?').run(...articleOf(req.body), a.id); res.json({ ok: true });
  });
  app.delete('/api/articles/:id', perm('publish'), (req, res) => { const a = own(req, 'articles', req.params.id, 'المقال'); q('DELETE FROM articles WHERE id = ?').run(a.id); audit(req, 'article.delete', a.title); res.json({ ok: true }); });
  app.post('/api/macros', perm('macros'), (req, res) => { const b = req.body, actions = E.checkActions(req.user.company_id, b.actions || []).filter((a) => a.do !== 'reply'); res.json({ id: id(q('INSERT INTO macros (company_id, name, body, actions) VALUES (?,?,?,?)').run(req.user.company_id, need(b.name, 'اكتب اسم الرد', 60), text(b.body, 3000), JSON.stringify(actions))) }); });
  app.put('/api/macros/:id', perm('macros'), (req, res) => { const m = own(req, 'macros', req.params.id, 'الرد الجاهز'), b = req.body, actions = E.checkActions(m.company_id, b.actions || []).filter((a) => a.do !== 'reply'); q('UPDATE macros SET name = ?, body = ?, actions = ? WHERE id = ?').run(need(b.name, 'اكتب اسم الرد', 60), text(b.body, 3000), JSON.stringify(actions), m.id); res.json({ ok: true }); });
  app.delete('/api/macros/:id', perm('macros'), (req, res) => { const m = own(req, 'macros', req.params.id, 'الرد الجاهز'); q('DELETE FROM macros WHERE id = ?').run(m.id); res.json({ ok: true }); });

  // ---------- الأتمتة ----------
  app.get('/api/rules', perm('rules'), (req, res) => res.json(q("SELECT r.*, (SELECT COUNT(*) FROM messages m WHERE m.company_id = r.company_id AND m.kind = 'event' AND m.body = 'rule:' || r.name AND m.at > ?) runs FROM rules r WHERE company_id = ? ORDER BY position, id").all(clock() - 30 * 864e5, req.user.company_id).map((r) => ({ ...r, conditions: J(r.conditions), actions: J(r.actions) }))));
  app.post('/api/rules', perm('rules'), (req, res) => { const r = E.checkRule(req.user.company_id, req.body), p = q('SELECT COALESCE(MAX(position), 0) + 1 p FROM rules WHERE company_id = ?').get(req.user.company_id).p; const rid = id(q('INSERT INTO rules (company_id, name, event, after_min, conditions, actions, position) VALUES (?,?,?,?,?,?,?)').run(req.user.company_id, r.name, r.event, r.after, r.conditions, r.actions, p)); audit(req, 'rule.create', r.name); res.json({ id: rid }); });
  app.put('/api/rules/:id', perm('rules'), (req, res) => { const o = own(req, 'rules', req.params.id, 'القاعدة'), r = E.checkRule(o.company_id, req.body); q('UPDATE rules SET name = ?, event = ?, after_min = ?, conditions = ?, actions = ? WHERE id = ?').run(r.name, r.event, r.after, r.conditions, r.actions, o.id); audit(req, 'rule.update', r.name); res.json({ ok: true }); });
  app.post('/api/rules/:id/active', perm('rules'), (req, res) => { const r = own(req, 'rules', req.params.id, 'القاعدة'); q('UPDATE rules SET active = ? WHERE id = ?').run(req.body.on ? 1 : 0, r.id); audit(req, req.body.on ? 'rule.on' : 'rule.off', r.name); res.json({ ok: true }); });
  app.delete('/api/rules/:id', perm('rules'), (req, res) => { const r = own(req, 'rules', req.params.id, 'القاعدة'); q('DELETE FROM rules WHERE id = ?').run(r.id); audit(req, 'rule.delete', r.name); res.json({ ok: true }); });

  // ---------- التقارير ----------
  app.get('/api/reports', perm('reports'), (req, res) => {
    const cid = req.user.company_id, days = [1, 7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 7, tz = E.company(cid).cfg.hours.tz, from = clock() - days * 864e5;
    const sum = (a, b) => q(`SELECT COUNT(*) created, ROUND(AVG(first_reply_min), 1) first_reply, SUM(solved_at IS NOT NULL) solved, SUM(reopened > 0) reopened, SUM(reply_late) late, SUM(reply_late = 0 AND first_reply_at IS NOT NULL) on_time, ROUND(AVG(rating), 2) rating, COUNT(rating) rated, ROUND(AVG((solved_at - created_at) / 36e5), 1) solve_hours
      FROM tickets WHERE company_id = ? AND merged_into IS NULL AND created_at >= ? AND created_at < ?`).get(cid, a, b);
    const perDay = {}; for (let ts = from; ts <= clock(); ts += 864e5) { const d = H.local(ts, tz).day; perDay[d] = { day: d, created: 0, solved: 0 }; } { const d = H.local(clock(), tz).day; perDay[d] ||= { day: d, created: 0, solved: 0 }; }
    for (const t of q('SELECT created_at, solved_at FROM tickets WHERE company_id = ? AND merged_into IS NULL AND (created_at >= ? OR solved_at >= ?)').all(cid, from, from)) for (const [k, ts] of [['created', t.created_at], ['solved', t.solved_at]]) if (ts >= from) { const d = H.local(ts, tz).day; (perDay[d] ||= { day: d, created: 0, solved: 0 })[k]++; }
    res.json({ days, now: sum(from, clock() + 1), before: sum(from - days * 864e5, from), perDay: Object.values(perDay).sort((a, b) => a.day.localeCompare(b.day)),
      agents: q("SELECT u.id, u.name, COUNT(t.id) tickets, SUM(t.solved_at IS NOT NULL) solved, SUM(t.reply_late) late, ROUND(AVG(t.first_reply_min), 1) first_reply, ROUND(AVG(t.rating), 1) rating FROM users u JOIN tickets t ON t.assignee_id = u.id WHERE u.company_id = ? AND t.created_at >= ? AND t.merged_into IS NULL GROUP BY u.id ORDER BY solved DESC").all(cid, from),
      sources: q('SELECT source, COUNT(*) n FROM tickets WHERE company_id = ? AND created_at >= ? AND merged_into IS NULL GROUP BY source ORDER BY n DESC').all(cid, from),
      tags: q('SELECT j.value tag, COUNT(*) n FROM tickets t, json_each(t.tags) j WHERE t.company_id = ? AND t.created_at >= ? AND t.merged_into IS NULL GROUP BY j.value ORDER BY n DESC LIMIT 8').all(cid, from),
      ratings: q('SELECT t.number, t.rating, t.rating_note, t.rated_at, c.name customer, t.assignee_id FROM tickets t JOIN customers c ON c.id = t.customer_id WHERE t.company_id = ? AND t.rated_at >= ? ORDER BY t.rated_at DESC LIMIT 20').all(cid, from), goals: E.company(cid).cfg.goals, ...X.extra(cid, from, tz) });
  });

  // ---------- الإعدادات ----------
  app.get('/api/settings', boss, (req, res) => {
    const cid = req.user.company_id, c = E.company(cid), l = H.local(clock(), c.cfg.hours.tz), monthStart = clock() - (Number(l.day.slice(8)) - 1) * 864e5 - (l.asUtc % 864e5);
    res.json({ name: c.name, slug: c.slug, country: c.country, fixed_holidays: Countries.holidays(c.country, l.day), cfg: c.cfg, can_link: !!secret && secret.length >= 16, perms: Object.fromEntries(['agent', 'manager', 'light'].map((r) => [r, c.cfg.perms[r] ?? Object.keys(makeEngine.PERMS).filter((k) => makeEngine.PERMS[k].includes(r))])), all_perms: Object.keys(makeEngine.PERMS), hooks: req.user.role === 'admin' ? q('SELECT id, url, events, active, last, last_at FROM hooks WHERE company_id = ?').all(cid).map((x) => ({ ...x, events: J(x.events) })) : [], public_url: publicUrl,
      users: q('SELECT id, name, email, role, available, capacity, skills, active FROM users WHERE company_id = ? ORDER BY active DESC, id').all(cid).map((u) => ({ ...u, skills: J(u.skills), groups: q('SELECT group_id g FROM members WHERE user_id = ?').all(u.id).map((x) => x.g) })),
      groups: q('SELECT id, name FROM groups WHERE company_id = ? ORDER BY name').all(cid),
      // العدد من عندنا، والحساب النهائي بتاع ميتا
      channels: q("SELECT id, kind, name, public_key, address, active, error, (SELECT COUNT(*) FROM messages m JOIN tickets t ON t.id = m.ticket_id WHERE t.channel_id = channels.id AND m.kind = 'out' AND m.template IS NULL AND m.delivery IN ('delivered','read') AND m.at >= ?) replies_month FROM channels WHERE company_id = ?").all(monthStart, cid),
      audit: req.user.role === 'admin' ? q('SELECT a.action, a.detail, a.at, u.name FROM audit a LEFT JOIN users u ON u.id = a.user_id WHERE a.company_id = ? ORDER BY a.id DESC LIMIT 50').all(cid) : [] });
  });
  app.put('/api/settings', admin, (req, res) => {
    const c = E.company(req.user.company_id), b = req.body, cfg = { ...J(c.settings) };
    if (b.hours) { const h = { tz: String(b.hours.tz || ''), always: !!b.hours.always, week: b.hours.week || {}, holidays: b.hours.holidays || [] }; if (!H.valid(h)) throw bad('ساعات العمل غير صحيحة'); cfg.hours = h; }
    const country = b.country === undefined ? c.country : oneOf(b.country, Countries.list, 'البلد لازم مصر أو السعودية');
    if (country !== c.country && (cfg.hours || c.cfg.hours).tz === Countries.of(c.country).tz) cfg.hours = { ...(cfg.hours || c.cfg.hours), tz: Countries.of(country).tz };
    if (b.sla) cfg.sla = Object.fromEntries(PRIORITY.map((p) => [p, Object.fromEntries(['first', 'next', 'resolve'].map((k) => { const n = Number(b.sla[p]?.[k]); if (!(Number.isInteger(n) && n >= 1 && n <= 43200)) throw bad('مواعيد الرد بالدقايق من 1 لـ 43200'); return [k, n]; }))]));
    for (const [k, max] of [['reopen_days', 30], ['close_days', 90]]) if (b[k] !== undefined) { const n = Number(b[k]); if (!(Number.isInteger(n) && n >= 0 && n <= max)) throw bad('عدد الأيام غير صحيح'); cfg[k] = n; }
    if (b.agents_see) cfg.agents_see = oneOf(b.agents_see, ['all', 'group']);
    for (const k of ['auto_assign', 'rate_on']) if (b[k] !== undefined) cfg[k] = !!b[k];
    if (b.rate_text !== undefined) cfg.rate_text = need(b.rate_text, 'اكتب رسالة التقييم', 300);
    More.settings(b, cfg, c.id, q);
    q('UPDATE companies SET name = ?, country = ?, settings = ? WHERE id = ?').run(need(b.name ?? c.name, 'اكتب اسم الشركة', 80), country, JSON.stringify(cfg), c.id);
    audit(req, 'settings', Object.keys(b).join(', ')); live(c.id, { users: 1 }); res.json({ ok: true });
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
  app.post('/api/channels/email', admin, async (req, res, next) => {
    try {
      if (demo) throw bad('ربط الإيميل مقفول في نسخة التجربة');
      throttle(`mail:${req.user.company_id}`, 20, 36e5);
      const b = req.body, address = U.email(b.address), port = (v, l) => oneOf(Number(v), l, 'رقم المنفذ غير صحيح'); if (!address) throw bad('الإيميل غير صحيح');
      const k = { user: need(b.user || address, '', 200), pass: need(b.pass, 'اكتب كلمة سر التطبيق', 300), imap_host: need(b.imap_host, 'اكتب سيرفر الاستقبال', 200), imap_port: port(b.imap_port || 993, [993]), smtp_host: need(b.smtp_host, 'اكتب سيرفر الإرسال', 200), smtp_port: port(b.smtp_port || 465, [465, 587]) }, sealed = U.seal(JSON.stringify(k), secret);
      if (!opts.transport) await M.check(k);
      q("INSERT INTO channels (company_id, kind, name, public_key, address, secret) VALUES (?,'email',?,?,?,?)").run(req.user.company_id, need(b.name || address, '', 60), U.token(12), address, sealed);
      audit(req, 'channel.create', 'email'); res.json({ ok: true }); M.pull();
    } catch (e) { next(e); }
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
  app.get('/api/help/:slug', (req, res) => {
    const c = bySlug(req.params.slug), cfg = E.company(c.id).cfg;
    res.json({ name: c.name, look: X.look(E.company(c.id)), banner: cfg.banner.on ? cfg.banner : null, incidents: q('SELECT title, note, at FROM incidents WHERE company_id = ? AND public = 1 AND solved_at IS NULL ORDER BY id DESC').all(c.id), open: H.isOpen(clock(), cfg.hours), chat: q("SELECT public_key FROM channels WHERE company_id = ? AND kind = 'web' AND active = 1").get(c.id)?.public_key || null, articles: q("SELECT id, section, title, body FROM articles WHERE company_id = ? AND status = 'public' ORDER BY section, helpful DESC, title").all(c.id) });
  });
  app.post('/api/help/:slug/:id/vote', (req, res) => {
    const c = bySlug(req.params.slug); throttle(`v:${req.ip}:${Number(req.params.id)}`, 1, 864e5);
    q(`UPDATE articles SET ${req.body.yes ? 'helpful = helpful' : 'unhelpful = unhelpful'} + 1 WHERE id = ? AND company_id = ? AND status = 'public'`).run(Number(req.params.id) || 0, c.id); res.json({ ok: true });
  });
  const channelOf = (key) => { const ch = q("SELECT * FROM channels WHERE public_key = ? AND kind = 'web' AND active = 1").get(String(key)); if (!ch) throw new HttpError(404, 'الشات مش متاح'); return ch; };
  const visitor = (req, ch) => { const t = /^[a-f0-9]{48}$/.test(req.get('x-visitor') || '') && req.get('x-visitor'); return t && q('SELECT * FROM web_visitors WHERE token_hash = ? AND channel_id = ?').get(U.sha(t), ch.id); };
  const chatOf = (ch, v) => v ? q("SELECT m.id, m.kind, m.auto, m.body, m.media, m.at, (SELECT name FROM users WHERE id = m.user_id) by_name FROM messages m JOIN tickets t ON t.id = m.ticket_id WHERE t.channel_id = ? AND t.customer_id = ? AND m.kind IN ('in','out') ORDER BY m.at DESC, m.id DESC LIMIT 100").all(ch.id, v.customer_id).reverse().map((m) => { const f = m.media && J(m.media); return { ...m, media: f?.token ? { url: `/f/${f.token}`, type: f.type, name: f.name } : null, by_name: m.by_name?.split(' ')[0] }; }) : [];
  const strip = (l) => l.map((x) => ({ label: x.label, do: x.do, text: x.do === 'answer' ? x.text : '', items: strip(x.items) }));
  app.get('/api/chat/:key', (req, res) => { const ch = channelOf(req.params.key), c = E.company(ch.company_id); res.json({ name: c.name, slug: c.slug, look: X.look(c), banner: c.cfg.banner.on ? c.cfg.banner : null, chat: c.cfg.chat, bot: c.cfg.bot.on ? { greeting: c.cfg.bot.greeting, items: strip(c.cfg.bot.items) } : null, open: H.isOpen(clock(), c.cfg.hours), messages: chatOf(ch, visitor(req, ch)) }); });
  app.get('/api/chat/:key/look', (req, res) => { const c = E.company(channelOf(req.params.key).company_id); res.json({ color: c.cfg.brand.color, side: c.cfg.chat.side, shape: c.cfg.chat.shape, label: c.cfg.chat.label }); });
  app.post('/api/chat/:key/bot', (req, res) => {
    const c = E.company(channelOf(req.params.key).company_id), hit = X.botPath(c.cfg, req.body.path); throttle(`bot:${req.ip}`, 120); if (!hit) throw bad('اختيار غير صحيح');
    if (hit.node.do === 'order' && req.body.ref) { const o = X.botOrder(c, req.ip, req.body.ref, req.body.last4); X.botHit(c, hit.label, 'helped'); return res.json(o); }
    X.botHit(c, hit.label, req.body.helped ? 'helped' : 'shown'); res.json({ ok: true });
  });
  app.post('/api/chat/:key/file', X.raw, (req, res) => {
    const ch = channelOf(req.params.key), v = visitor(req, ch), c = E.company(ch.company_id); if (!v) throw bad('ابعت رسالتك الأول وبعدها الملف'); if (!c.cfg.chat.files) throw new HttpError(403, 'الملفات مقفولة');
    throttle(`cf:${req.ip}`, demo ? 5 : 20, 36e5); X.room(c.id, req.body?.length || 0); const f = X.upload(req, { cid: c.id, visitor: v.token_hash }); if (demo && f.media.type !== 'image') throw bad('نسخة التجربة بتقبل صور بس');
    const t = E.incoming(ch.company_id, { customerId: v.customer_id, source: 'web', channelId: ch.id, body: f.name, media: f.media }); if (t) q('UPDATE files SET ticket_id = ? WHERE id = ?').run(t.id, f.id); res.json({ messages: chatOf(ch, v) });
  });
  app.post('/api/chat/:key', (req, res) => {
    const ch = channelOf(req.params.key), body = need(req.body.body, 'اكتب رسالتك', 3000);
    throttle(`chat:${req.ip}`, 60, 10 * 60e3);
    let v = visitor(req, ch), token;
    if (!v) {
      throttle(`new:${req.ip}`, 10, 36e5); token = U.token();
      // الرقم اللي الزائر يكتبه معلومة بس، وما بيربطوش بملف عميل موجود
      const c = E.company(ch.company_id), claimed = U.phone(req.body.phone, Countries.has(req.body.phone_country) ? req.body.phone_country : c.country), mail = U.email(req.body.email);
      if (c.cfg.chat.phone === 'required' && !claimed) throw bad('اكتب رقم موبايلك'); if (c.cfg.chat.email === 'required' && !mail) throw bad('اكتب إيميلك');
      tx(() => { const cust = E.customer(ch.company_id, { kind: 'web', value: U.sha(token), name: text(req.body.name, 60) || 'زائر الموقع', fields: { ...(claimed ? { 'رقم كتبه العميل': claimed } : {}), ...(mail ? { 'إيميل كتبه العميل': mail } : {}) } }); q('INSERT INTO web_visitors (token_hash, company_id, channel_id, customer_id, created_at) VALUES (?,?,?,?,?)').run(U.sha(token), ch.company_id, ch.id, cust, clock()); });
      v = q('SELECT * FROM web_visitors WHERE token_hash = ?').get(U.sha(token));
    }
    const hit = X.botPath(E.company(ch.company_id).cfg, req.body.path);
    const t = E.incoming(ch.company_id, { customerId: v.customer_id, source: 'web', channelId: ch.id, body, typeId: hit?.node.type_id || undefined });
    if (t && hit) tx(() => E.event(t, `bot:${hit.label}`));
    res.json({ token, messages: chatOf(ch, v) });
  });
  const rated = (tok) => { const t = /^[a-f0-9]{32}$/.test(tok) && q('SELECT t.*, c.name company, (SELECT name FROM users WHERE id = t.assignee_id) agent FROM tickets t JOIN companies c ON c.id = t.company_id WHERE t.rate_token = ?').get(tok); if (!t || t.solved_at == null || clock() > t.solved_at + 14 * 864e5) throw new HttpError(404, 'رابط التقييم خلص'); return t; };
  app.get('/api/rate/:t', (req, res) => { throttle(`rt:${req.ip}`, 100); const t = rated(req.params.t); const c = E.company(t.company_id); res.json({ company: c.cfg.brand.name || t.company, look: X.look(c), question: c.cfg.rate_question, why: c.cfg.rate_why, picked: t.rating_why ? J(t.rating_why) : [], agent: t.agent?.split(' ')[0] || null, rating: t.rating, note: t.rating_note }); });
  app.post('/api/rate/:t', (req, res) => {
    throttle(`rt:${req.ip}`, 100); const t = rated(req.params.t), n = Number(req.body.rating); if (!(Number.isInteger(n) && n >= 1 && n <= 5)) throw bad('اختار من نجمة لـ 5'); const first = t.rating == null;
    tx(() => { E.patch(t, { rating: n, rating_note: text(req.body.note, 500) || null, rating_why: JSON.stringify((Array.isArray(req.body.why) ? req.body.why : []).filter((x) => n < 4 && E.company(t.company_id).cfg.rate_why.includes(x))), rated_at: clock() }); E.event(t, `rated:${n}`); if (t.rating !== null && n <= 2) E.notify(t.company_id, t.assignee_id, 'low_rating', t.id, `${n}/5`); if (first) { E.fire('rated', t, req.body.note); K.add(t.company_id, 'ticket.rated', t); } }); res.json({ ok: true });
  });

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'غير موجود')));
  const pub = path.join(__dirname, 'public'), page = (f) => (_req, res) => res.sendFile(path.join(pub, f));
  app.get('/help/:slug', page('help.html')); app.get('/chat/:key', page('chat.html')); app.get('/rate/:t', page('rate.html')); app.get('/track/:t', page('track.html'));
  app.use(express.static(pub, { setHeaders: (res, f) => res.set('Cache-Control', /fonts|demo/.test(f) ? 'public, max-age=604800' : 'no-cache') }));
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'الملف كبير زيادة' });
    if (err.type?.startsWith('entity')) return res.status(400).json({ error: 'طلب غير صحيح' });
    if (/UNIQUE constraint failed/.test(err.message)) return res.status(409).json({ error: 'الاسم أو الإيميل أو الرقم ده متسجل قبل كده' });
    console.error(err); res.status(500).json({ error: 'حصلت مشكلة، جرّب تاني' });
  });
  Object.assign(app.locals, { E, W, M, F, q, tx, newCompany, pull: () => (demo || !secret ? null : M.pull()), tick: () => { E.tick(); return flush(); } });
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
  setInterval(() => app.locals.pull(), 60e3); app.locals.pull();
  setInterval(() => { try { app.locals.tick(); } catch (e) { console.error('tick', e); } }, 30e3);
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`http://localhost:${port}`));
}
module.exports = { createApp, backup };
