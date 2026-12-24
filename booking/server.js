const express = require('express');
const fs = require('fs');
const path = require('path');
const { open } = require('./db');
const { MIN, DAY, validTz, validDate, wallToUtc, dateIn, minutesIn, addDays, weekday } = require('./lib/time');
const { token, sha, hashPass, checkPass, box, limiter } = require('./lib/secure');
const googleClient = require('./lib/google');
const { mailer, render } = require('./lib/mail');
const makeService = require('./lib/service');

const COVERS = ['riyadh', 'office', 'team', 'meeting'];
const DEFAULT_WEEK = [[[600, 1020]], [[600, 1020]], [[600, 1020]], [[600, 1020]], [[600, 1020]], [], []];

class Bad extends Error { constructor(code, status = 400) { super(code); this.code = code; this.status = status; } }
const need = (ok, code, status) => { if (!ok) throw new Bad(code, status); };
const str = (v, max, code, min = 0) => { const s = String(v ?? '').trim(); need(s.length >= min && s.length <= max, code); return s; };
const int = (v, lo, hi, code) => { const n = Number(v); need(Number.isInteger(n) && n >= lo && n <= hi, code); return n; };
const mailOk = (s) => /^[^\s@<>"',;:]+@[^\s@<>"',;:]+\.[^\s@<>"',;:]{2,}$/.test(s) && s.length <= 200;
const slugOk = (s) => /^[a-z0-9][a-z0-9-]{1,39}$/.test(s);
const link = (v, code) => { const s = str(v, 500, code); need(!s || /^https:\/\/[^\s]+$/.test(s), code); return s; };

function build(opts = {}) {
  const env = opts.env || process.env;
  const demo = env.DEMO === '1', production = env.NODE_ENV === 'production';
  const dataDir = opts.dataDir || env.DATA_DIR || path.join(__dirname, 'data');
  const uploads = path.join(dataDir, 'uploads');
  fs.mkdirSync(uploads, { recursive: true });
  const db = open(opts.memory ? ':memory:' : path.join(dataDir, demo ? 'demo.db' : 'booking.db'));

  // Without APP_SECRET a key is made once and kept beside the database.
  let secret = env.APP_SECRET;
  if (!secret) {
    const file = path.join(dataDir, 'secret.key');
    if (!fs.existsSync(file)) fs.writeFileSync(file, token(32), { mode: 0o600 });
    secret = fs.readFileSync(file, 'utf8').trim();
  }
  const vault = box(secret);
  const baseUrl = () => (env.BASE_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, '');
  const google = googleClient({ db, vault, baseUrl, bases: opts.googleBases });
  const mail = demo ? { configured: () => false } : mailer({ db, vault });
  const svc = makeService({ db, google, mail, baseUrl, now: opts.now });
  const now = svc.now;
  if (demo) require('./seed')(db, now());

  const app = express();
  if (env.TRUST_PROXY) app.set('trust proxy', +env.TRUST_PROXY || 1);
  app.disable('x-powered-by');
  const publicPages = /^\/(b|u|r|m)\//;
  app.use((req, res, next) => {
    const embed = /^\/(b|u|r)\//.test(req.path);
    res.set({
      'Content-Security-Policy': `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors ${embed ? '*' : "'none'"}`,
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    if (!embed) res.set('X-Frame-Options', 'DENY');
    if (req.path.startsWith('/m/')) res.set({ 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' });
    next();
  });
  app.use(express.json({ limit: '700kb' }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // A JSON body cannot be sent cross-site without a preflight, which this server never allows.
    if (req.method !== 'GET' && !req.is('application/json')) return res.status(415).json({ error: 'json' });
    next();
  });
  const limits = { login: limiter(10, 15 * MIN), book: limiter(opts.bookLimit || 12, 60 * MIN), read: limiter(240, 5 * MIN) };
  const limit = (name, key = (r) => r.ip) => (req, res, next) => (limits[name](key(req)) ? next() : res.status(429).json({ error: 'busy' }));
  const h = (fn) => (req, res, next) => Promise.resolve().then(() => fn(req, res)).then((v) => { if (!res.headersSent) res.json(v ?? { ok: true }); }).catch(next);

  // ---------------------------------------------------------------- client side
  const pub = express.Router();
  pub.use(limit('read'));
  const openType = (slug) => { const t = svc.parseType(db.get('SELECT * FROM types WHERE slug=? AND active=1', slug)); need(t, 'missing', 404); return t; };
  const face = (u) => ({ slug: u.slug, name: u.name, name_en: u.name_en, title: u.title, title_en: u.title_en, photo: u.photo });
  const typeCard = (t) => ({ slug: t.slug, name: t.name, name_en: t.name_en, about: t.about, about_en: t.about_en, mins: t.mins, kind: t.kind, capacity: t.capacity, location: t.location, place: t.place, cover: t.cover });

  pub.get('/config', h(() => ({ company: svc.company(), logo: db.setting('logo'), demo })));
  pub.get('/type/:slug', h((req) => {
    const t = openType(req.params.slug); let hosts = svc.typeHosts(t.id);
    if (req.query.with && t.kind !== 'collective') hosts = hosts.filter((u) => u.slug === req.query.with);
    need(hosts.length, 'missing', 404);
    return { ...typeCard(t), questions: t.questions, hosts: hosts.map(face) };
  }));
  pub.get('/slots/:slug', h(async (req) => {
    const tz = req.query.tz; need(validTz(tz), 'tz');
    let moving = null, t;
    if (req.query.token) { moving = svc.byToken(req.query.token); need(moving && moving.status === 'confirmed', 'missing', 404); t = svc.type(moving.type_id); need(t.slug === req.params.slug, 'missing', 404); } else t = openType(req.params.slug);
    need(/^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month || ''), 'month');
    const last = dateIn(now() + t.horizon_days * DAY, tz).slice(0, 7), first = dateIn(now(), tz).slice(0, 7);
    let month = req.query.month < first ? first : req.query.month;
    for (;;) {
      const [y, m] = month.split('-').map(Number), next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
      const list = month > last ? [] : await svc.slots(t, { from: wallToUtc(`${month}-01`, 0, tz), to: wallToUtc(`${next}-01`, 0, tz), withSlug: req.query.with, moving });
      if (list.length || req.query.seek !== '1' || month >= last) {
        const days = {};
        for (const s of list) (days[dateIn(s.start, tz)] ||= []).push(t.kind === 'group' ? { t: s.start, seats: s.seats } : { t: s.start });
        return { month, first, last, days };
      }
      month = next;
    }
  }));
  pub.post('/book/:slug', limit('book'), h(async (req) => {
    const t = openType(req.params.slug), b = req.body || {};
    need(!b.website, 'spam');
    const email = str(b.email, 200, 'email', 5); need(mailOk(email), 'email');
    const phone = str(b.phone, 25, 'phone'); need(!phone || /^\+?[\d\s()-]{7,25}$/.test(phone), 'phone'); need(t.location !== 'phone' || phone, 'phone');
    need(validTz(b.tz), 'tz'); need(Number.isInteger(b.start), 'taken', 409);
    const given = Array.isArray(b.answers) ? b.answers : [];
    const answers = t.questions.map((q, i) => {
      const a = str(given[i], 1000, 'answer'); need(a || !q.required, 'answer');
      need(q.kind !== 'choice' || !a || q.options.some((o) => o.ar === a || o.en === a), 'answer');
      return { q: q.label, a };
    }).filter((x) => x.a);
    const made = await svc.book(t, {
      start: b.start, withSlug: b.with ? String(b.with) : '', name: str(b.name, 100, 'name', 2).replace(/[\r\n]+/g, ' '), email, phone, company: str(b.company, 120, 'company'),
      tz: b.tz, lang: b.lang === 'en' ? 'en' : 'ar', answers, source: str(b.source, 80, 'source'),
    });
    return { token: made.token };
  }));
  const mine = (req) => { const b = svc.byToken(req.params.token); need(b, 'missing', 404); return b; };
  pub.get('/booking/:token', h((req) => ({ ...svc.view(mine(req)), mail: mail.configured() })));
  pub.post('/booking/:token/move', limit('book'), h(async (req) => { need(Number.isInteger(req.body.start), 'taken', 409); return svc.view(await svc.move(mine(req), req.body.start)); }));
  pub.post('/booking/:token/cancel', limit('book'), h(async (req) => { const b = mine(req); need(b.start > now(), 'closed', 409); await svc.cancel(b, str(req.body.reason, 500, 'reason'), 'client'); return svc.view(mine(req)); }));
  pub.get('/user/:slug', h((req) => {
    const u = db.get('SELECT * FROM users WHERE slug=? AND active=1', req.params.slug); need(u, 'missing', 404);
    return { ...face(u), types: db.all("SELECT t.* FROM types t JOIN type_hosts h ON h.type_id=t.id WHERE h.user_id=? AND t.active=1 AND t.kind!='collective' ORDER BY t.id", u.id).map(typeCard) };
  }));
  pub.get('/route/:slug', h((req) => {
    const r = db.get('SELECT * FROM routes WHERE slug=? AND active=1', req.params.slug); need(r, 'missing', 404);
    const options = JSON.parse(r.options).map((o) => ({ ar: o.ar, en: o.en, slug: (db.get('SELECT slug FROM types WHERE id=? AND active=1', o.type_id) || {}).slug })).filter((o) => o.slug);
    return { title: r.title, title_en: r.title_en, question: r.question, question_en: r.question_en, cover: r.cover, options };
  }));
  app.use('/api/p', pub);
  app.get('/m/:token/meeting.ics', (req, res, next) => {
    const b = svc.byToken(req.params.token); if (!b) return next();
    res.type('text/calendar').set('Content-Disposition', 'attachment; filename="meeting.ics"').send(svc.calendarFile(b));
  });

  // ---------------------------------------------------------------- sign in
  const cookieOf = (req) => (/(?:^|; )sid=([\w-]+)/.exec(req.headers.cookie || '') || [])[1];
  const cookie = (res, value, age) => res.append('Set-Cookie', `sid=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${production ? '; Secure' : ''}`);
  const signIn = (res, id) => { const t = token(32); db.run('INSERT INTO sessions VALUES(?,?,?)', sha(t), id, now() + 30 * DAY); cookie(res, t, 30 * 86400); };
  const current = (req) => { const c = cookieOf(req); return c && db.get('SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.hash=? AND s.exp>? AND u.active=1', sha(c), now()); };
  const auth = (req, res, next) => { req.user = current(req); return req.user ? next() : res.status(401).json({ error: 'signin' }); };
  const admin = (req, res, next) => (req.user.role === 'admin' ? next() : res.status(403).json({ error: 'admin' }));
  const live = (req, res, next) => (demo ? res.status(403).json({ error: 'demo' }) : next());
  const goodPass = (p) => { need(typeof p === 'string' && p.length >= 10 && p.length <= 200, 'password'); return p; };
  const freeSlug = (want) => { let s = want.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 34); if (s.length < 2) s = `m-${token(4).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`; const base = s; for (let i = 2; db.get('SELECT 1 FROM users WHERE slug=?', s); i++) s = `${base}-${i}`; return s; };

  app.get('/api/health', h(() => { db.get('SELECT 1'); return { ok: true }; }));
  app.get('/api/start', h((req) => ({ company: svc.company(), logo: db.setting('logo'), demo, empty: !db.get('SELECT 1 FROM users'), signed: !!current(req) })));
  app.post('/api/setup', limit('login'), h((req, res) => {
    // SETUP_CODE stops a stranger from claiming a fresh install that is already on the internet.
    need(!db.get('SELECT 1 FROM users'), 'done', 409); need(!production || env.SETUP_CODE, 'setup_off', 403); need(!env.SETUP_CODE || sha(req.body.code || '') === sha(env.SETUP_CODE), 'code', 403);
    const email = str(req.body.email, 200, 'email', 5); need(mailOk(email), 'email');
    const pass = hashPass(goodPass(req.body.password));
    const r = db.run("INSERT INTO users(email,slug,name,role,pass,weekly) VALUES(?,?,?,'admin',?,?)", email, freeSlug(email.split('@')[0]), str(req.body.name, 80, 'name', 2), pass, JSON.stringify(DEFAULT_WEEK));
    signIn(res, r.lastInsertRowid);
  }));
  app.post('/api/login', limit('login'), limit('login', (r) => `e:${String(r.body.email).toLowerCase()}`), h((req, res) => {
    const u = db.get('SELECT * FROM users WHERE email=? AND active=1', String(req.body.email || '').trim());
    need(checkPass(String(req.body.password || '').slice(0, 200), u && u.pass), 'login', 401); signIn(res, u.id);
  }));
  if (demo) app.post('/api/demo/:slug', h((req, res) => { const u = db.get('SELECT id FROM users WHERE slug=?', req.params.slug); need(u, 'missing', 404); signIn(res, u.id); }));
  const invited = (t) => db.get('SELECT * FROM users WHERE invite_hash=? AND invite_exp>? AND active=1', sha(t || ''), now());
  app.get('/api/invite/:token', limit('login'), h((req) => { const u = invited(req.params.token); need(u, 'missing', 404); return { name: u.name, email: u.email }; }));
  app.post('/api/invite/:token', limit('login'), h((req, res) => {
    const u = invited(req.params.token); need(u, 'missing', 404);
    db.run('UPDATE users SET pass=?, invite_hash=NULL, invite_exp=NULL WHERE id=?', hashPass(goodPass(req.body.password)), u.id);
    db.run('DELETE FROM sessions WHERE user_id=?', u.id); signIn(res, u.id);
  }));
  app.post('/api/logout', h((req, res) => { const c = cookieOf(req); if (c) db.run('DELETE FROM sessions WHERE hash=?', sha(c)); cookie(res, '', 0); }));

  // ---------------------------------------------------------------- team side
  const api = express.Router();
  api.use(auth);
  const isAdmin = (req) => req.user.role === 'admin';
  const self = (u) => ({ ...face(u), id: u.id, email: u.email, role: u.role, tz: u.tz, weekly: JSON.parse(u.weekly), meet_link: u.meet_link, notify: !!u.notify, active: !!u.active,
    google: !!u.google_token, google_email: u.google_email, google_error: u.google_error, joined: !!u.pass || demo });
  const typeOut = (t) => ({ ...svc.parseType(t), active: !!t.active, hosts: db.all('SELECT user_id id FROM type_hosts WHERE type_id=?', t.id).map((x) => x.id), month: db.get("SELECT count(*) n FROM bookings WHERE type_id=? AND status!='cancelled' AND created>?", t.id, now() - 30 * DAY).n });
  const meeting = (b) => ({ ...svc.view(b), id: b.id, phone: b.phone, answers: JSON.parse(b.answers), note: b.note, source: b.source, sync: b.sync, cancel_reason: b.cancel_reason, cancelled_by: b.cancelled_by, created: b.created,
    messages: db.all("SELECT kind,state,due,sent FROM outbox WHERE booking_id=? AND state!='dropped' ORDER BY due", b.id) });

  api.get('/me', h((req) => ({ user: self(req.user), company: svc.company(), logo: db.setting('logo'), demo, base: baseUrl(), mail: mail.configured(), google: google.configured() && !demo, now: now(),
    team: db.all('SELECT * FROM users WHERE active=1 ORDER BY id').map((u) => ({ id: u.id, ...face(u) })),
    types: db.all('SELECT * FROM types ORDER BY id').map(typeOut).filter((t) => isAdmin(req) || (t.active && t.hosts.includes(req.user.id))) })));

  api.get('/meetings', h((req) => {
    const from = int(req.query.from, 0, 1e14, 'range'), to = int(req.query.to, from, 1e14, 'range');
    const who = isAdmin(req) ? int(req.query.who || 0, 0, 1e9, 'who') : req.user.id;
    const find = str(req.query.q, 80, 'q').replace(/[\\%_]/g, '\\$&');
    return db.all(`SELECT b.* FROM bookings b WHERE b.start>=? AND b.start<? AND (?=0 OR EXISTS(SELECT 1 FROM booking_hosts h WHERE h.booking_id=b.id AND h.user_id=?))
      AND (?='' OR b.name LIKE ? ESCAPE '\\' OR b.company LIKE ? ESCAPE '\\' OR b.email LIKE ? ESCAPE '\\') ORDER BY b.start LIMIT 500`, from, to, who, who, find, `%${find}%`, `%${find}%`, `%${find}%`).map(meeting);
  }));
  const reach = (req) => {
    const b = db.get('SELECT * FROM bookings WHERE id=?', int(req.params.id, 1, 1e12, 'id'));
    need(b && (isAdmin(req) || db.get('SELECT 1 FROM booking_hosts WHERE booking_id=? AND user_id=?', b.id, req.user.id)), 'missing', 404); return b;
  };
  api.post('/meetings/:id/result', h((req) => {
    const b = reach(req); need(['attended', 'no_show', 'confirmed'].includes(req.body.status), 'status'); need(b.status !== 'cancelled' && b.start <= now(), 'closed', 409);
    db.run('UPDATE bookings SET status=? WHERE id=?', req.body.status, b.id); return meeting(reach(req));
  }));
  api.post('/meetings/:id/note', h((req) => { const b = reach(req); db.run('UPDATE bookings SET note=? WHERE id=?', str(req.body.note, 4000, 'note'), b.id); return meeting(reach(req)); }));
  api.post('/meetings/:id/cancel', h(async (req) => { const b = reach(req); need(b.start > now(), 'closed', 409); await svc.cancel(b, str(req.body.reason, 500, 'reason'), 'host'); return meeting(reach(req)); }));

  function readType(b, id) {
    const slug = str(b.slug, 40, 'slug').toLowerCase(); need(slugOk(slug), 'slug');
    need(!db.get('SELECT 1 FROM types WHERE slug=? AND id!=?', slug, id), 'slug_used', 409);
    need(['solo', 'round', 'collective', 'group'].includes(b.kind), 'kind'); need(['meet', 'phone', 'place'].includes(b.location), 'location'); need(COVERS.includes(b.cover), 'cover');
    const hosts = [...new Set(Array.isArray(b.hosts) ? b.hosts : [])]; need(hosts.length && hosts.every((x) => Number.isInteger(x) && db.get('SELECT 1 FROM users WHERE id=? AND active=1', x)), 'hosts');
    need(!['solo', 'group'].includes(b.kind) || hosts.length === 1, 'one_host'); need(!['round', 'collective'].includes(b.kind) || hosts.length > 1, 'more_hosts');
    need(Array.isArray(b.questions) && b.questions.length <= 10, 'questions');
    const questions = b.questions.map((q) => {
      need(['text', 'long', 'choice'].includes(q.kind), 'questions');
      const options = q.kind === 'choice' ? (q.options || []).map((o) => { const ar = str(o.ar, 120, 'questions', 1); return { ar, en: str(o.en, 120, 'questions') || ar }; }) : [];
      need(q.kind !== 'choice' || (options.length > 1 && options.length <= 12), 'questions');
      return { label: str(q.label, 200, 'questions', 1), label_en: str(q.label_en, 200, 'questions'), kind: q.kind, required: !!q.required, options };
    });
    need(Array.isArray(b.reminders) && b.reminders.length <= 4, 'reminders');
    const reminders = [...new Set(b.reminders.map((m) => int(m, 15, 10080, 'reminders')))].sort((x, y) => y - x);
    const place = str(b.place, 300, 'place'); need(b.location !== 'place' || place, 'place');
    return { hosts, cols: { slug, name: str(b.name, 80, 'name', 2), name_en: str(b.name_en, 80, 'name'), about: str(b.about, 600, 'about'), about_en: str(b.about_en, 600, 'about'),
      mins: int(b.mins, 5, 480, 'mins'), kind: b.kind, capacity: b.kind === 'group' ? int(b.capacity, 2, 500, 'capacity') : 1, step: int(b.step, 5, 240, 'step'),
      buffer_before: int(b.buffer_before, 0, 240, 'buffer'), buffer_after: int(b.buffer_after, 0, 240, 'buffer'), notice_mins: int(b.notice_mins, 0, 43200, 'notice'),
      horizon_days: int(b.horizon_days, 1, 365, 'horizon'), daily_max: int(b.daily_max, 0, 50, 'daily'), location: b.location, place, cover: b.cover,
      questions: JSON.stringify(questions), reminders: JSON.stringify(reminders), active: b.active ? 1 : 0 } };
  }
  const saveType = (b, id) => db.tx(() => {
    const { hosts, cols } = readType(b, id), k = Object.keys(cols), v = Object.values(cols);
    if (id) db.run(`UPDATE types SET ${k.map((x) => `${x}=?`).join(',')} WHERE id=?`, ...v, id);
    else id = db.run(`INSERT INTO types(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`, ...v).lastInsertRowid;
    db.run('DELETE FROM type_hosts WHERE type_id=?', id); for (const x of hosts) db.run('INSERT INTO type_hosts VALUES(?,?)', id, x);
    return typeOut(db.get('SELECT * FROM types WHERE id=?', id));
  });
  const found = (table) => (req, res, next) => { req.row = db.get(`SELECT * FROM ${table} WHERE id=?`, Number(req.params.id) || 0); return req.row ? next() : res.status(404).json({ error: 'missing' }); };
  api.post('/types', admin, h((req) => saveType(req.body, 0)));
  api.put('/types/:id', admin, found('types'), h((req) => saveType(req.body, req.row.id)));
  api.delete('/types/:id', admin, found('types'), h((req) => {
    need(!db.get('SELECT 1 FROM bookings WHERE type_id=?', req.row.id), 'has_bookings', 409);
    need(!db.all('SELECT options FROM routes').some((r) => JSON.parse(r.options).some((o) => o.type_id === req.row.id)), 'in_route', 409);
    db.run('DELETE FROM types WHERE id=?', req.row.id);
  }));

  // people and hours
  const invite = (id) => { const t = token(24); db.run('UPDATE users SET invite_hash=?, invite_exp=? WHERE id=?', sha(t), now() + 7 * DAY, id); return { link: `${baseUrl()}/app/invite/${t}` }; };
  api.get('/team', admin, h(() => db.all('SELECT * FROM users ORDER BY active DESC, id').map(self)));
  api.post('/team', admin, live, h((req) => {
    const email = str(req.body.email, 200, 'email', 5); need(mailOk(email), 'email'); need(!db.get('SELECT 1 FROM users WHERE email=?', email), 'email_used', 409);
    const r = db.run('INSERT INTO users(email,slug,name,name_en,title,title_en,role,weekly,tz) VALUES(?,?,?,?,?,?,?,?,?)', email, freeSlug(email.split('@')[0]), str(req.body.name, 80, 'name', 2), str(req.body.name_en, 80, 'name'),
      str(req.body.title, 80, 'title'), str(req.body.title_en, 80, 'title'), req.body.role === 'admin' ? 'admin' : 'member', JSON.stringify(DEFAULT_WEEK), req.user.tz);
    return invite(r.lastInsertRowid);
  }));
  api.post('/team/:id/invite', admin, live, found('users'), h((req) => { need(req.row.active, 'closed', 409); return invite(req.row.id); }));
  api.post('/team/:id/state', admin, live, found('users'), h((req) => {
    const u = req.row, role = req.body.role === 'admin' ? 'admin' : 'member', active = req.body.active ? 1 : 0;
    need(u.id !== req.user.id || (role === 'admin' && active), 'self', 409);
    db.run('UPDATE users SET role=?, active=? WHERE id=?', role, active, u.id); if (!active) db.run('DELETE FROM sessions WHERE user_id=?', u.id);
  }));
  const target = (req) => { const id = Number(req.params.id); need(id === req.user.id || isAdmin(req), 'admin', 403); const u = db.get('SELECT * FROM users WHERE id=?', id || 0); need(u, 'missing', 404); return u; };
  function saveImage(data, prefix) {
    const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(data || ''); need(m, 'photo');
    const buf = Buffer.from(m[2], 'base64'), png = buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a', jpg = buf.subarray(0, 3).toString('hex') === 'ffd8ff';
    need(png || jpg, 'photo'); const name = `${prefix}-${token(9)}.${png ? 'png' : 'jpg'}`; fs.writeFileSync(path.join(uploads, name), buf); return `/uploads/${name}`;
  }
  const dropImage = (p) => { if (/^\/uploads\/[\w-]+\.(png|jpg)$/.test(p)) fs.rmSync(path.join(uploads, path.basename(p)), { force: true }); };
  api.put('/people/:id', live, h((req) => {
    const u = target(req), b = req.body, slug = str(b.slug, 40, 'slug').toLowerCase(); need(slugOk(slug), 'slug'); need(!db.get('SELECT 1 FROM users WHERE slug=? AND id!=?', slug, u.id), 'slug_used', 409);
    need(validTz(b.tz), 'tz'); const vals = [slug, str(b.name, 80, 'name', 2), str(b.name_en, 80, 'name'), str(b.title, 80, 'title'), str(b.title_en, 80, 'title'), b.tz, link(b.meet_link, 'meet_link'), b.notify ? 1 : 0];
    let photo = u.photo; if (b.photo && b.photo !== u.photo) { photo = saveImage(b.photo, 'p'); dropImage(u.photo); }
    db.run('UPDATE users SET slug=?,name=?,name_en=?,title=?,title_en=?,tz=?,meet_link=?,notify=?,photo=? WHERE id=?', ...vals, photo, u.id); return self(db.get('SELECT * FROM users WHERE id=?', u.id));
  }));
  api.post('/password', live, h((req, res) => {
    need(checkPass(String(req.body.old || '').slice(0, 200), req.user.pass), 'login', 403); db.run('UPDATE users SET pass=? WHERE id=?', hashPass(goodPass(req.body.password)), req.user.id);
    db.run('DELETE FROM sessions WHERE user_id=?', req.user.id); signIn(res, req.user.id);
  }));
  function hours(list) {
    need(Array.isArray(list) && list.length <= 6, 'hours'); let last = -1;
    return list.map((p) => { need(Array.isArray(p) && p.length === 2, 'hours'); const a = int(p[0], 0, 1435, 'hours'), b = int(p[1], 5, 1440, 'hours'); need(a < b && a >= last, 'hours'); last = b; return [a, b]; });
  }
  api.get('/hours/:id', h((req) => { const u = target(req); return { id: u.id, tz: u.tz, weekly: JSON.parse(u.weekly), overrides: db.all('SELECT date,hours,note FROM overrides WHERE user_id=? AND date>=? ORDER BY date', u.id, dateIn(now(), u.tz)).map((o) => ({ ...o, hours: JSON.parse(o.hours) })) }; }));
  api.put('/hours/:id', h((req) => { const u = target(req); need(Array.isArray(req.body.weekly) && req.body.weekly.length === 7, 'hours'); need(validTz(req.body.tz), 'tz'); db.run('UPDATE users SET weekly=?, tz=? WHERE id=?', JSON.stringify(req.body.weekly.map(hours)), req.body.tz, u.id); }));
  api.post('/hours/:id/days', h((req) => {
    const u = target(req), { from, to } = req.body; need(validDate(from) && validDate(to) && from <= to && addDays(from, 60) >= to, 'date'); const hs = JSON.stringify(hours(req.body.hours || [])), note = str(req.body.note, 80, 'note');
    db.tx(() => { for (let d = from; d <= to; d = addDays(d, 1)) db.run('INSERT INTO overrides VALUES(?,?,?,?) ON CONFLICT(user_id,date) DO UPDATE SET hours=excluded.hours, note=excluded.note', u.id, d, hs, note); });
    // Meetings already booked on those days are not touched, so the screen says how many there are.
    return { booked: db.get("SELECT count(*) n FROM bookings b JOIN booking_hosts h ON h.booking_id=b.id WHERE h.user_id=? AND b.status='confirmed' AND b.start>=? AND b.start<?", u.id, Math.max(now(), wallToUtc(from, 0, u.tz)), wallToUtc(addDays(to, 1), 0, u.tz)).n };
  }));
  api.delete('/hours/:id/days/:date', h((req) => { db.run('DELETE FROM overrides WHERE user_id=? AND date=?', target(req).id, req.params.date); }));

  // routing questions
  const routeOut = (r) => ({ ...r, options: JSON.parse(r.options), active: !!r.active });
  const saveRoute = (b, id) => {
    const slug = str(b.slug, 40, 'slug').toLowerCase(); need(slugOk(slug), 'slug'); need(!db.get('SELECT 1 FROM routes WHERE slug=? AND id!=?', slug, id), 'slug_used', 409); need(COVERS.includes(b.cover), 'cover');
    need(Array.isArray(b.options) && b.options.length > 1 && b.options.length <= 10, 'options');
    const options = b.options.map((o) => { need(db.get('SELECT 1 FROM types WHERE id=?', Number(o.type_id) || 0), 'options'); return { ar: str(o.ar, 120, 'options', 1), en: str(o.en, 120, 'options'), type_id: Number(o.type_id) }; });
    const v = [slug, str(b.title, 120, 'title', 2), str(b.title_en, 120, 'title'), str(b.question, 200, 'question', 2), str(b.question_en, 200, 'question'), JSON.stringify(options), b.cover, b.active ? 1 : 0];
    if (id) db.run('UPDATE routes SET slug=?,title=?,title_en=?,question=?,question_en=?,options=?,cover=?,active=? WHERE id=?', ...v, id);
    else id = db.run('INSERT INTO routes(slug,title,title_en,question,question_en,options,cover,active) VALUES(?,?,?,?,?,?,?,?)', ...v).lastInsertRowid;
    return routeOut(db.get('SELECT * FROM routes WHERE id=?', id));
  };
  api.get('/routes', admin, h(() => db.all('SELECT * FROM routes ORDER BY id').map(routeOut)));
  api.post('/routes', admin, h((req) => saveRoute(req.body, 0)));
  api.put('/routes/:id', admin, found('routes'), h((req) => saveRoute(req.body, req.row.id)));
  api.delete('/routes/:id', admin, found('routes'), h((req) => { db.run('DELETE FROM routes WHERE id=?', req.row.id); }));

  api.get('/reports', h((req) => {
    const days = int(req.query.days || 30, 7, 365, 'days'), who = isAdmin(req) ? int(req.query.who || 0, 0, 1e9, 'who') : req.user.id, tz = req.user.tz, end = now();
    const rows = db.all('SELECT b.* FROM bookings b WHERE b.start>=? AND b.start<? AND (?=0 OR EXISTS(SELECT 1 FROM booking_hosts h WHERE h.booking_id=b.id AND h.user_id=?))', end - days * DAY, end, who, who);
    const tally = (list) => { const n = (s) => list.filter((b) => b.status === s).length; const held = n('attended') + n('no_show'); return { total: list.length, attended: n('attended'), no_show: n('no_show'), cancelled: n('cancelled'), open: n('confirmed'), rate: held ? Math.round(n('attended') / held * 100) : null }; };
    const byHour = {}, byDay = [0, 0, 0, 0, 0, 0, 0], weeks = [];
    for (const b of rows) if (b.status !== 'cancelled') { const hr = Math.floor(minutesIn(b.start, tz) / 60); byHour[hr] = (byHour[hr] || 0) + 1; byDay[weekday(dateIn(b.start, tz))]++; }
    for (let e = end; e > end - days * DAY; e -= 7 * DAY) weeks.unshift({ from: e - 7 * DAY, ...tally(rows.filter((b) => b.start >= e - 7 * DAY && b.start < e)) });
    return { ...tally(rows), coming: db.get("SELECT count(*) n FROM bookings b WHERE b.status='confirmed' AND b.start>=? AND (?=0 OR EXISTS(SELECT 1 FROM booking_hosts h WHERE h.booking_id=b.id AND h.user_id=?))", end, who, who).n, byHour, byDay, weeks,
      types: db.all('SELECT id,name,name_en FROM types').map((t) => ({ ...t, ...tally(rows.filter((b) => b.type_id === t.id)) })).filter((t) => t.total).sort((a, b) => b.total - a.total),
      people: isAdmin(req) ? db.all('SELECT * FROM users').map((u) => { const ids = new Set(db.all('SELECT booking_id id FROM booking_hosts WHERE user_id=?', u.id).map((x) => x.id)); return { ...face(u), ...tally(rows.filter((b) => ids.has(b.id))) }; }).filter((u) => u.total).sort((a, b) => b.total - a.total) : [] };
  }));

  // settings and Google
  api.get('/settings', admin, h(() => ({ company: svc.company(), logo: db.setting('logo'), google_id: db.setting('google_id'), google_secret: !!db.setting('google_secret'), redirect: google.redirect(),
    smtp_host: db.setting('smtp_host'), smtp_port: db.setting('smtp_port', '465'), smtp_user: db.setting('smtp_user'), smtp_from: db.setting('smtp_from'), smtp_pass: !!db.setting('smtp_pass'),
    failed: db.get("SELECT count(*) n FROM outbox WHERE state='failed'").n, last_error: (db.get("SELECT error FROM outbox WHERE error!='' ORDER BY id DESC LIMIT 1") || {}).error || '' })));
  api.put('/settings', admin, live, h((req) => {
    const b = req.body;
    if ('company' in b) { const name = str(b.company, 60, 'company', 2); if (b.logo && b.logo !== db.setting('logo')) { const next = saveImage(b.logo, 'logo'); dropImage(db.setting('logo')); db.set('logo', next); } db.set('company', name); }
    if ('google_id' in b) { db.set('google_id', str(b.google_id, 200, 'google_id')); if (b.google_secret) db.set('google_secret', vault.seal(str(b.google_secret, 200, 'google_secret'))); }
    if ('smtp_host' in b) {
      const host = str(b.smtp_host, 200, 'smtp_host'); need(!host || /^[a-z0-9.-]+$/i.test(host), 'smtp_host'); const port = int(b.smtp_port, 1, 65535, 'smtp_port'); need(!opts.strictPorts || [465, 587].includes(port), 'smtp_port');
      const from = str(b.smtp_from, 200, 'smtp_from'); need(!host || mailOk(from), 'smtp_from');
      db.set('smtp_host', host); db.set('smtp_port', port); db.set('smtp_user', str(b.smtp_user, 200, 'smtp_user')); db.set('smtp_from', from); if (b.smtp_pass) db.set('smtp_pass', vault.seal(str(b.smtp_pass, 300, 'smtp_pass')));
    }
  }));
  api.post('/settings/test-mail', admin, live, h(async (req) => {
    need(mail.configured(), 'smtp_host');
    const v = { lang: 'ar', tz: req.user.tz, start: now() + DAY, type: 'رسالة تجربة', hosts: req.user.name, token: 'test', location: 'meet', join: '', where: '' };
    try { await mail.send(req.user.email, render('confirm', v, { company: svc.company(), baseUrl: baseUrl() })); } catch (e) { throw Object.assign(new Bad('smtp', 502), { detail: String(e.message).slice(0, 200) }); }
  }));
  api.post('/google/disconnect', live, h((req) => google.disconnect(req.user)));
  app.use('/api', api);
  app.use('/api', (req, res) => res.status(404).json({ error: 'missing' }));

  app.get('/google/start', (req, res) => {
    const u = current(req); if (!u || demo || !google.configured()) return res.redirect('/app/account');
    const state = token(18); res.append('Set-Cookie', `gstate=${state}.${u.id}; Path=/google; HttpOnly; SameSite=Lax; Max-Age=600${production ? '; Secure' : ''}`); res.redirect(google.authUrl(state));
  });
  app.get('/google/callback', async (req, res) => {
    const u = current(req), m = /(?:^|; )gstate=([\w-]+)\.(\d+)/.exec(req.headers.cookie || '');
    res.append('Set-Cookie', 'gstate=; Path=/google; Max-Age=0');
    if (!u || !m || !req.query.state || m[1] !== req.query.state || +m[2] !== u.id || !req.query.code) return res.redirect('/app/account?google=failed');
    try { await google.connect(u.id, String(req.query.code)); res.redirect('/app/account?google=ok'); } catch (e) { console.error('google connect:', e.message); res.redirect(`/app/account?google=${e.code === 'scope' ? 'scope' : 'failed'}`); }
  });

  // ---------------------------------------------------------------- pages
  app.use('/uploads', express.static(uploads, { index: false, maxAge: '30d', immutable: true }));
  app.use(express.static(path.join(__dirname, 'public'), { index: false, maxAge: production ? '1h' : 0 }));
  const page = (f) => (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(__dirname, 'public', f));
  app.get(publicPages, page('book.html'));
  app.get('/', (req, res) => res.redirect('/app'));
  app.get(/^\/app(\/|$)/, page('app.html'));
  app.use((req, res) => res.status(404).sendFile(path.join(__dirname, 'public', 'book.html')));
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    const status = err.status || 500; if (status >= 500 && !(err instanceof Bad)) console.error(err);
    res.status(status).json({ error: err instanceof Bad || err instanceof svc.Refusal ? err.code : status < 500 ? 'bad' : 'server', detail: err.detail });
  });
  return { app, db, svc, google, vault };
}

if (require.main === module) {
  const { app, svc, db } = build({ strictPorts: true });
  const port = process.env.PORT || 3000;
  const server = app.listen(port, () => console.log(`booking on ${port}`));
  let working = false;
  setInterval(async () => { if (working) return; working = true; try { await svc.tick(); } catch (e) { console.error('worker:', e.message); } finally { working = false; } }, 30_000).unref();
  if (process.env.DEMO === '1') setInterval(() => { try { require('./seed')(db, Date.now()); } catch (e) { console.error('demo reset:', e.message); } }, 15 * MIN).unref();
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => server.close(() => { db.close(); process.exit(0); }));
}
module.exports = { build };
