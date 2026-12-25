const express = require('express');
const fs = require('fs');
const path = require('path');
const { open } = require('./db');
const { MIN, DAY, validTz, validDate, wallToUtc, dateIn, minutesIn, addDays, weekday } = require('./lib/time');
const { token, sha, hashPass, checkPass, box, limiter } = require('./lib/secure');
const googleClient = require('./lib/google');
const { mailer, render } = require('./lib/mail');
const makeService = require('./lib/service');
const more = require('./more');
const { HOME, dialOf, phone: cleanPhone } = require('./lib/country');

const { Bad, need, str, int, mailOk, slugOk, link, hours, week, coverOk, design: cleanDesign } = require('./lib/check');
const DEFAULT_WEEK = [[[600, 1020]], [[600, 1020]], [[600, 1020]], [[600, 1020]], [[600, 1020]], [], []];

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
  const svc = makeService({ db, google, mail, vault, baseUrl, demo, openHooks: opts.openHooks, now: opts.now });
  const now = svc.now;
  if (demo) require('./seed')(db, now());

  const app = express();
  if (env.TRUST_PROXY) app.set('trust proxy', +env.TRUST_PROXY || 1);
  app.disable('x-powered-by');
  const publicPages = /^\/(b|u|r|m|l|v)\//;
  app.use((req, res, next) => {
    // The page after booking is framed too, so a form inside a website can finish. Its address is a secret token.
    const embed = /^\/(b|u|r|l|m)\//.test(req.path);
    res.set({
      'Content-Security-Policy': `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors ${embed ? '*' : "'none'"}`,
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    if (!embed) res.set('X-Frame-Options', 'DENY');
    if (req.path.startsWith('/m/')) res.set({ 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' });
    next();
  });
  app.use(express.json({ limit: '1500kb' }));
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
  const typeCard = (t) => ({ places: t.places.map((p) => ({ kind: p.kind, detail: p.kind === 'place' ? p.detail : '' })), durations: t.durations, design: t.design, thanks: t.thanks, form: t.form, guests: t.guests, repeat_max: t.repeat_max, approval: !!t.approval, waitlist: !!t.waitlist,
    slug: t.slug, name: t.name, name_en: t.name_en, about: t.about, about_en: t.about_en, mins: t.mins, kind: t.kind, capacity: t.capacity, location: t.location, place: t.place, cover: t.cover });

  pub.get('/config', h(() => ({ company: svc.company(), logo: db.setting('logo'), demo, country: svc.country(), design: svc.json(db.setting('design'), {}) })));
  // Opened from a private link: the link says which meeting it is and who it was made for.
  const linkOf = (key) => { const l = db.get('SELECT * FROM links WHERE key=?', String(key)); need(l, 'missing', 404); need((!l.max_uses || l.uses < l.max_uses) && (!l.exp || l.exp > now()), 'link_used', 410); return l; };
  const allowed = (t, key) => { if (key) { const l = linkOf(key); need(l.type_id === t.id, 'missing', 404); return l; } need(t.secret !== 2, 'missing', 404); return null; };
  pub.get('/link/:key', h((req) => { const l = linkOf(req.params.key); const t = svc.type(l.type_id); need(t.active, 'missing', 404); return { slug: t.slug, name: l.name, email: l.email, company: l.company }; }));
  pub.get('/type/:slug', h((req) => {
    const t = openType(req.params.slug); if (!(req.query.preview === '1' && current(req))) allowed(t, req.query.key); let hosts = svc.typeHosts(t.id);
    if (req.query.with && t.kind !== 'collective') hosts = hosts.filter((u) => u.slug === req.query.with);
    need(hosts.length, 'missing', 404);
    if (req.query.preview !== '1') db.run('INSERT INTO visits VALUES(?,?,?,1) ON CONFLICT(day,type_id,source) DO UPDATE SET n=n+1', dateIn(now(), svc.homeTz()), t.id, svc.knownSource(t.id, str(req.query.source, 80, 'source')));
    return { ...typeCard(t), questions: t.questions, hosts: hosts.map(face) };
  }));
  const lengthOf = (t, m) => { const n = Number(m || t.mins); need(n === t.mins || t.durations.includes(n), 'mins'); return n; };
  pub.get('/slots/:slug', h(async (req) => {
    const tz = req.query.tz; need(validTz(tz), 'tz');
    let moving = null, t;
    if (req.query.token) { moving = svc.byToken(req.query.token); need(moving && moving.status === 'confirmed', 'missing', 404); t = svc.type(moving.type_id); need(t.slug === req.params.slug, 'missing', 404); } else { t = openType(req.params.slug); if (!(req.query.preview === '1' && current(req))) allowed(t, req.query.key); }
    if (req.query.mins || moving) t = { ...t, mins: moving ? (moving.end - moving.start) / MIN : lengthOf(t, req.query.mins) };
    need(/^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month || ''), 'month');
    const last = dateIn(now() + t.horizon_days * DAY, tz).slice(0, 7), first = dateIn(now(), tz).slice(0, 7);
    let month = req.query.month < first ? first : req.query.month;
    for (;;) {
      const [y, m] = month.split('-').map(Number), next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
      const list = month > last ? [] : await svc.slots(t, { from: wallToUtc(`${month}-01`, 0, tz), to: wallToUtc(`${next}-01`, 0, tz), withSlug: req.query.with, moving });
      if (list.length || req.query.seek !== '1' || month >= last) {
        const days = {};
        for (const s of list) (days[dateIn(s.start, tz)] ||= []).push(t.kind === 'group' ? { t: s.start, seats: s.seats } : { t: s.start });
        return { month, first, last, days, full: t.waitlist && !moving ? svc.fullDays(t, month, tz, days) : [] };
      }
      month = next;
    }
  }));
  // The country comes from the list beside the number, then from the client's time zone, then from the company.
  const phoneOf = (raw, dial, tz) => { const p = cleanPhone(str(raw, 40, 'phone'), /^\d{1,3}$/.test(dial || '') ? String(dial) : dialOf(tz) || HOME[svc.country()].dial); need(p !== null, 'phone'); return p; };
  // A question may depend on the answer to an earlier choice. Hidden questions are neither required nor kept.
  function readAnswers(questions, given) {
    const raw = questions.map((q, i) => (Array.isArray(given) ? given[i] : '')), out = [];
    const shown = [];
    questions.forEach((q, i) => {
      shown[i] = !q.when || (shown[q.when.q] && [].concat(raw[q.when.q] ?? '').includes(q.when.is));
      if (!shown[i]) return;
      const known = (v) => q.options.some((o) => o.ar === v);
      let a;
      if (q.kind === 'multi') { const list = Array.isArray(raw[i]) ? raw[i].map(String) : []; need(list.length <= 12 && list.every(known), 'answer'); a = [...new Set(list)].join('، '); } else a = str(raw[i], 1000, 'answer');
      need(a || !q.required, 'answer'); if (!a) return;
      need(q.kind !== 'choice' || known(a), 'answer'); need(q.kind !== 'number' || Number.isFinite(Number(a)), 'answer'); need(q.kind !== 'date' || validDate(a), 'answer');
      need(q.kind !== 'rating' || /^[1-5]$/.test(a), 'answer'); need(q.kind !== 'url' || /^https?:\/\/\S+$/.test(a), 'answer'); need(q.kind !== 'consent' || a === 'yes', 'answer');
      out.push({ q: q.label, a: q.kind === 'consent' ? 'موافق' : a, kind: q.kind });
    });
    return out;
  }
  pub.post('/wait/:slug', limit('book'), h(async (req) => {
    const t = openType(req.params.slug), b = req.body; allowed(t, b.key); need(!b.website, 'spam'); need(t.waitlist, 'missing', 404); need(validTz(b.tz), 'tz'); need(validDate(b.date) && b.date >= dateIn(now(), b.tz) && b.date <= dateIn(now() + t.horizon_days * DAY, b.tz), 'date');
    const email = str(b.email, 200, 'email', 5), name = str(b.name, 100, 'name', 2).replace(/[\r\n]+/g, ' '); need(mailOk(email), 'email');
    if (db.get("SELECT 1 FROM waitlist WHERE type_id=? AND date=? AND email=? AND state='waiting'", t.id, b.date, email)) return;
    db.run('INSERT INTO waitlist(type_id,date,name,email,phone,tz,lang,created) VALUES(?,?,?,?,?,?,?,?)', t.id, b.date, name, email, phoneOf(b.phone, b.dial, b.tz), b.tz, b.lang === 'en' ? 'en' : 'ar', now());
  }));
  pub.post('/book/:slug', limit('book'), h(async (req) => {
    const t = openType(req.params.slug), b = req.body || {};
    need(!b.website, 'spam');
    const key = allowed(t, b.key), email = str(b.email, 200, 'email', 5); need(mailOk(email), 'email');
    const place = t.places[int(b.place || 0, 0, t.places.length - 1, 'place')];
    const phone = phoneOf(b.phone, b.dial, b.tz); need(!(['phone', 'whatsapp'].includes(place.kind) || t.form.phone === 'required') || phone, 'phone');
    const company = str(b.company, 120, 'company'); need(t.form.company !== 'required' || company, 'company_name');
    need(validTz(b.tz), 'tz'); need(Number.isInteger(b.start), 'taken', 409);
    const guests = [...new Set((Array.isArray(b.guests) ? b.guests : []).map((x) => str(x, 200, 'guests').toLowerCase()).filter(Boolean))]; need(guests.length <= t.guests && guests.every(mailOk), 'guests');
    const made = await svc.book(t, {
      start: b.start, withSlug: b.with ? String(b.with) : '', name: str(b.name, 100, 'name', 2).replace(/[\r\n]+/g, ' '), email, phone, company, mins: lengthOf(t, b.mins), place, guests, link: key && key.id,
      repeat: int(b.repeat || 1, 1, Math.max(1, t.repeat_max), 'repeat'), tz: b.tz, lang: b.lang === 'en' ? 'en' : 'ar', answers: readAnswers(t.questions, b.answers), source: str(b.source, 80, 'source'),
    });
    return { token: made.first.token, skipped: made.skipped };
  }));
  const mine = (req) => { const b = svc.byToken(req.params.token); need(b, 'missing', 404); return b; };
  pub.get('/booking/:token', h((req) => ({ ...svc.view(mine(req)), mail: mail.configured() })));
  pub.post('/booking/:token/move', limit('book'), h(async (req) => { need(Number.isInteger(req.body.start), 'taken', 409); return svc.view(await svc.move(mine(req), req.body.start)); }));
  pub.post('/booking/:token/cancel', limit('book'), h(async (req) => { const b = mine(req); need(b.start > now(), 'closed', 409); await svc.cancel(b, str(req.body.reason, 500, 'reason'), 'client'); return svc.view(mine(req)); }));
  pub.post('/booking/:token/rate', limit('book'), h((req) => { svc.rate(mine(req), int(req.body.stars, 1, 5, 'stars'), str(req.body.note, 1000, 'note')); return svc.view(mine(req)); }));
  pub.get('/user/:slug', h((req) => {
    const u = db.get('SELECT * FROM users WHERE slug=? AND active=1', req.params.slug); need(u, 'missing', 404);
    return { ...face(u), bio: u.bio, bio_en: u.bio_en, types: db.all("SELECT t.* FROM types t JOIN type_hosts h ON h.type_id=t.id WHERE h.user_id=? AND t.active=1 AND t.secret=0 AND t.kind!='collective' ORDER BY t.id", u.id).map((t) => typeCard(svc.parseType(t))) };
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
    const pass = hashPass(goodPass(req.body.password)), home = req.body.country || 'sa'; need(HOME[home], 'country'); db.set('country', home);
    const r = db.run("INSERT INTO users(email,slug,name,role,pass,weekly,country,tz) VALUES(?,?,?,'admin',?,?,?,?)", email, freeSlug(email.split('@')[0]), str(req.body.name, 80, 'name', 2), pass, JSON.stringify(DEFAULT_WEEK), home, HOME[home].tz);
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
  const self = (u) => ({ ...face(u), id: u.id, email: u.email, role: u.role, tz: u.tz, country: svc.countryOf(u), weekly: JSON.parse(u.weekly), meet_link: u.meet_link, notify: !!u.notify, active: !!u.active,
    google: !!u.google_token, google_email: u.google_email, google_error: u.google_error, bio: u.bio, bio_en: u.bio_en, color: u.color, tasks_name: u.tasks_name, joined: !!u.pass || demo });
  const typeOut = (t) => ({ ...svc.parseType(t), active: !!t.active, hosts: db.all('SELECT user_id id FROM type_hosts WHERE type_id=?', t.id).map((x) => x.id), weights: Object.fromEntries(db.all('SELECT user_id,weight FROM type_hosts WHERE type_id=?', t.id).map((x) => [x.user_id, x.weight])), month: db.get("SELECT count(*) n FROM bookings WHERE type_id=? AND status!='cancelled' AND created>?", t.id, now() - 30 * DAY).n });
  const meeting = (b) => ({ ...svc.view(b), id: b.id, type_id: b.type_id, tags: svc.json((db.get('SELECT tags FROM clients WHERE email=?', b.email) || {}).tags, []), phone: b.phone, answers: JSON.parse(b.answers), note: b.note, source: b.source, sync: b.sync, cancel_reason: b.cancel_reason, cancelled_by: b.cancelled_by, created: b.created,
    messages: db.all("SELECT kind,state,due,sent FROM outbox WHERE booking_id=? AND state!='dropped' ORDER BY due", b.id) });

  api.get('/me', h((req) => ({ user: self(req.user), country: svc.country(), company: svc.company(), logo: db.setting('logo'), demo, base: baseUrl(), mail: mail.configured(), google: google.configured() && !demo, now: now(), design: svc.json(db.setting('design'), {}), unseen: db.get('SELECT count(*) n FROM notices WHERE user_id=? AND seen=0', req.user.id).n,
    waiting: db.get("SELECT count(*) n FROM bookings b WHERE b.waiting=1 AND b.status='confirmed' AND b.start>? AND (? OR EXISTS(SELECT 1 FROM booking_hosts h WHERE h.booking_id=b.id AND h.user_id=?))", now(), +isAdmin(req), req.user.id).n,
    team: db.all('SELECT * FROM users WHERE active=1 ORDER BY id').map((u) => ({ id: u.id, ...face(u), color: u.color, tz: u.tz, country: svc.countryOf(u) })),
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
    need(!b.waiting, 'closed', 409); svc.result(b, req.body.status); return meeting(reach(req));
  }));
  api.post('/meetings/:id/note', h((req) => { const b = reach(req); db.run('UPDATE bookings SET note=? WHERE id=?', str(req.body.note, 4000, 'note'), b.id); return meeting(reach(req)); }));
  api.post('/meetings/:id/cancel', h(async (req) => { const b = reach(req); need(b.start > now(), 'closed', 409); await svc.cancel(b, str(req.body.reason, 500, 'reason'), 'host'); return meeting(reach(req)); }));

  function readType(b, id) {
    const slug = str(b.slug, 40, 'slug').toLowerCase(); need(slugOk(slug), 'slug');
    need(!db.get('SELECT 1 FROM types WHERE slug=? AND id!=?', slug, id), 'slug_used', 409);
    need(['solo', 'round', 'collective', 'group'].includes(b.kind), 'kind'); need(coverOk(b.cover), 'cover');
    need(Array.isArray(b.places) && b.places.length && b.places.length <= 6, 'place');
    const places = b.places.map((p) => { need(['meet', 'phone', 'whatsapp', 'place', 'link'].includes(p.kind), 'place'); const detail = p.kind === 'place' ? str(p.detail, 300, 'place', 1) : p.kind === 'link' ? link(p.detail, 'place_link') : ''; need(p.kind !== 'link' || detail, 'place_link'); return { kind: p.kind, detail }; });
    need(b.kind !== 'group' || places.length === 1, 'one_place');
    const hosts = [...new Set(Array.isArray(b.hosts) ? b.hosts : [])]; need(hosts.length && hosts.every((x) => Number.isInteger(x) && db.get('SELECT 1 FROM users WHERE id=? AND active=1', x)), 'hosts');
    need(!['solo', 'group'].includes(b.kind) || hosts.length === 1, 'one_host'); need(!['round', 'collective'].includes(b.kind) || hosts.length > 1, 'more_hosts');
    need(Array.isArray(b.questions) && b.questions.length <= 10, 'questions');
    const questions = b.questions.map((q, i) => {
      need(['text', 'long', 'choice', 'multi', 'number', 'date', 'rating', 'url', 'consent'].includes(q.kind), 'questions');
      const many = ['choice', 'multi'].includes(q.kind), options = many ? (q.options || []).map((o) => { const ar = str(o.ar, 120, 'questions', 1); return { ar, en: str(o.en, 120, 'questions') || ar }; }) : [];
      need(!many || (options.length > 1 && options.length <= 12), 'questions');
      let when = null;
      if (q.when) { const p = b.questions[q.when.q]; need(Number.isInteger(q.when.q) && q.when.q < i && ['choice', 'multi'].includes(p.kind) && p.options.some((o) => String(o.ar).trim() === q.when.is), 'when'); when = { q: q.when.q, is: q.when.is }; }
      return { label: str(q.label, 200, 'questions', 1), label_en: str(q.label_en, 200, 'questions'), kind: q.kind, required: !!q.required, options, when };
    });
    need(Array.isArray(b.reminders) && b.reminders.length <= 4, 'reminders');
    const reminders = [...new Set(b.reminders.map((m) => int(m, 15, 10080, 'reminders')))].sort((x, y) => y - x);
    const first = places[0], legacy = first.kind === 'meet' ? 'meet' : ['phone', 'whatsapp'].includes(first.kind) ? 'phone' : 'place', main = int(b.mins, 5, 480, 'mins');
    const durations = [...new Set((b.durations || []).map((m) => int(m, 5, 480, 'mins')))].filter((m) => m !== main).sort((x, y) => x - y); need(durations.length <= 5 && (b.kind !== 'group' || !durations.length), 'mins');
    for (const k of ['from_date', 'to_date']) need(!b[k] || validDate(b[k]), 'date'); need(!b.from_date || !b.to_date || b.from_date <= b.to_date, 'date');
    const th = b.thanks || {}, thanks = { text: str(th.text, 600, 'thanks'), text_en: str(th.text_en, 600, 'thanks'), button: str(th.button, 60, 'thanks'), button_en: str(th.button_en, 60, 'thanks'), url: link(th.url, 'thanks_link') }; need(!thanks.button || thanks.url, 'thanks_link');
    const form = {}; for (const k of ['phone', 'company']) { form[k] = (b.form || {})[k] || 'optional'; need(['off', 'optional', 'required'].includes(form[k]), 'form'); }
    return { hosts, cols: { slug, name: str(b.name, 80, 'name', 2), name_en: str(b.name_en, 80, 'name'), about: str(b.about, 600, 'about'), about_en: str(b.about_en, 600, 'about'),
      mins: main, kind: b.kind, capacity: b.kind === 'group' ? int(b.capacity, 2, 500, 'capacity') : 1, step: int(b.step, 5, 240, 'step'),
      buffer_before: int(b.buffer_before, 0, 240, 'buffer'), buffer_after: int(b.buffer_after, 0, 240, 'buffer'), notice_mins: int(b.notice_mins, 0, 43200, 'notice'),
      horizon_days: int(b.horizon_days, 1, 365, 'horizon'), daily_max: int(b.daily_max, 0, 50, 'daily'), location: legacy, place: first.kind === 'place' ? first.detail : '', cover: b.cover, places: JSON.stringify(places), durations: JSON.stringify(durations), thanks: JSON.stringify(thanks), form: JSON.stringify(form),
      design: JSON.stringify(b.design && b.design.own ? { own: true, ...cleanDesign(b.design) } : {}), hours: b.hours ? JSON.stringify(week(b.hours)) : null, approval: b.approval ? 1 : 0, guests: b.kind === 'group' ? 0 : int(b.guests || 0, 0, 10, 'guests'), repeat_max: int(b.repeat_max || 0, 0, 12, 'repeat'),
      client_max: int(b.client_max || 0, 0, 50, 'daily'), weekly_max: int(b.weekly_max || 0, 0, 100, 'daily'), from_date: b.from_date || '', to_date: b.to_date || '', waitlist: b.waitlist ? 1 : 0, secret: int(b.secret || 0, 0, 2, 'secret'), rating: b.rating ? 1 : 0,
      questions: JSON.stringify(questions), reminders: JSON.stringify(reminders), active: b.active ? 1 : 0 } };
  }
  const saveType = (b, id) => db.tx(() => {
    const { hosts, cols } = readType(b, id), k = Object.keys(cols), v = Object.values(cols);
    if (id) db.run(`UPDATE types SET ${k.map((x) => `${x}=?`).join(',')} WHERE id=?`, ...v, id);
    else id = db.run(`INSERT INTO types(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`, ...v).lastInsertRowid;
    db.run('DELETE FROM type_hosts WHERE type_id=?', id); for (const x of hosts) db.run('INSERT INTO type_hosts VALUES(?,?,?)', id, x, int((b.weights || {})[x] || 1, 1, 5, 'weight'));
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
    const c = req.body.country || svc.country(); need(HOME[c], 'country');
    const r = db.run('INSERT INTO users(email,slug,name,name_en,title,title_en,role,weekly,country,tz) VALUES(?,?,?,?,?,?,?,?,?,?)', email, freeSlug(email.split('@')[0]), str(req.body.name, 80, 'name', 2), str(req.body.name_en, 80, 'name'),
      str(req.body.title, 80, 'title'), str(req.body.title_en, 80, 'title'), req.body.role === 'admin' ? 'admin' : 'member', JSON.stringify(DEFAULT_WEEK), c, HOME[c].tz);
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
    need(validTz(b.tz), 'tz'); const vals = [slug, str(b.name, 80, 'name', 2), str(b.name_en, 80, 'name'), str(b.title, 80, 'title'), str(b.title_en, 80, 'title'), b.tz, link(b.meet_link, 'meet_link'), b.notify ? 1 : 0, str(b.bio, 500, 'bio'), str(b.bio_en, 500, 'bio'), str(b.tasks_name, 80, 'name')];
    let photo = u.photo; if (b.photo && b.photo !== u.photo) { photo = saveImage(b.photo, 'p'); dropImage(u.photo); }
    db.run('UPDATE users SET slug=?,name=?,name_en=?,title=?,title_en=?,tz=?,meet_link=?,notify=?,bio=?,bio_en=?,tasks_name=?,photo=? WHERE id=?', ...vals, photo, u.id); return self(db.get('SELECT * FROM users WHERE id=?', u.id));
  }));
  api.post('/password', live, h((req, res) => {
    need(checkPass(String(req.body.old || '').slice(0, 200), req.user.pass), 'login', 403); db.run('UPDATE users SET pass=? WHERE id=?', hashPass(goodPass(req.body.password)), req.user.id);
    db.run('DELETE FROM sessions WHERE user_id=?', req.user.id); signIn(res, req.user.id);
  }));
  api.get('/hours/:id', h((req) => { const u = target(req); return { id: u.id, tz: u.tz, country: svc.countryOf(u), weekly: JSON.parse(u.weekly), seasons: db.all('SELECT id,name,from_date,to_date,weekly FROM seasons WHERE user_id=? AND to_date>=? ORDER BY from_date', u.id, dateIn(now(), u.tz)).map((x) => ({ ...x, weekly: JSON.parse(x.weekly) })), overrides: db.all('SELECT date,hours,note FROM overrides WHERE user_id=? AND date>=? ORDER BY date', u.id, dateIn(now(), u.tz)).map((o) => ({ ...o, hours: JSON.parse(o.hours) })) }; }));
  api.put('/hours/:id', h((req) => { const u = target(req); const c = req.body.country || ''; need(validTz(req.body.tz), 'tz'); need(!c || HOME[c], 'country'); db.run('UPDATE users SET weekly=?, tz=?, country=? WHERE id=?', JSON.stringify(week(req.body.weekly)), req.body.tz, c || u.country, u.id); }));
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
    const slug = str(b.slug, 40, 'slug').toLowerCase(); need(slugOk(slug), 'slug'); need(!db.get('SELECT 1 FROM routes WHERE slug=? AND id!=?', slug, id), 'slug_used', 409); need(coverOk(b.cover), 'cover');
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
  api.get('/settings', admin, h(() => ({ company: svc.company(), country: svc.country(), logo: db.setting('logo'), google_id: db.setting('google_id'), google_secret: !!db.setting('google_secret'), redirect: google.redirect(),
    smtp_host: db.setting('smtp_host'), smtp_port: db.setting('smtp_port', '465'), smtp_user: db.setting('smtp_user'), smtp_from: db.setting('smtp_from'), smtp_pass: !!db.setting('smtp_pass'),
    failed: db.get("SELECT count(*) n FROM outbox WHERE state='failed'").n, last_error: (db.get("SELECT error FROM outbox WHERE error!='' ORDER BY id DESC LIMIT 1") || {}).error || '' })));
  api.put('/settings', admin, live, h((req) => {
    const b = req.body;
    if ('company' in b) { const name = str(b.company, 60, 'company', 2); if (b.logo && b.logo !== db.setting('logo')) { const next = saveImage(b.logo, 'logo'); dropImage(db.setting('logo')); db.set('logo', next); } db.set('company', name); if (b.country) { need(HOME[b.country], 'country'); db.set('country', b.country); } }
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
  more({ app, api, pub, db, svc, h, admin, live, limit, isAdmin, reach, meeting, target, found, saveImage, dropImage, vault, mail, baseUrl });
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
