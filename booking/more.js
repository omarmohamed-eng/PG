// Team features beyond the core: calendar actions, clients, private links, polls, automation, wording, design and exports.
const QR = require('qrcode');
const { MIN, DAY, validTz, validDate, wallToUtc, dateIn, addDays } = require('./lib/time');
const { token } = require('./lib/secure');
const { need, str, int, email, link, week, coverOk, design } = require('./lib/check');
const { HOME, zoneOf, dialOf, phone: cleanPhone } = require('./lib/country');
const { render, vars, fill, COPY, calendar } = require('./lib/mail');

const KINDS = ['confirm', 'moved', 'cancel', 'remind', 'request', 'declined', 'assigned', 'rate', 'waitlist', 'whatsapp'];
const WHATSAPP = { ar: 'مرحباً {client}، نذكّرك بموعدنا "{meeting}" يوم {date} الساعة {time}. التفاصيل: {link}', en: 'Hi {client}, a reminder of our meeting "{meeting}" on {date} at {time}. Details: {link}' };

module.exports = function more({ app, api, pub, db, svc, h, admin, live, limit, isAdmin, reach, meeting, target, found, saveImage, dropImage, vault, mail, baseUrl }) {
  const now = svc.now, { json } = svc;
  const ownType = (req, id) => { const t = svc.type(Number(id) || 0); need(t && (isAdmin(req) || svc.typeHosts(t.id).some((u) => u.id === req.user.id)), 'missing', 404); return t; };
  const phoneOf = (raw, dial, u) => { const p = cleanPhone(str(raw, 40, 'phone'), /^\d{1,3}$/.test(dial || '') ? String(dial) : HOME[svc.countryOf(u)].dial); need(p !== null, 'phone'); return p; };
  const lengthOf = (t, m) => (m ? int(m, 5, 480, 'mins') : t.mins);

  // ---------------------------------------------------------------- calendar actions
  api.get('/open/:id', h(async (req) => {
    const t = ownType(req, req.params.id); need(validDate(req.query.from), 'date'); const tz = req.user.tz, days = int(req.query.days || 7, 1, 31, 'date');
    const list = await svc.slots({ ...t, mins: lengthOf(t, req.query.mins) }, { from: wallToUtc(req.query.from, 0, tz), to: wallToUtc(addDays(req.query.from, days), 0, tz) });
    return list.map((s) => s.start);
  }));
  api.post('/meetings', h(async (req) => {
    const b = req.body, t = ownType(req, b.type_id); need(Number.isInteger(b.start), 'taken', 409);
    const host = b.host ? int(b.host, 1, 1e9, 'hosts') : 0, number = phoneOf(b.phone, b.dial, req.user); need(isAdmin(req) || t.kind === 'collective' || host === req.user.id, 'admin', 403);
    const made = await svc.book(t, { start: b.start, host: t.kind === 'collective' ? 0 : host, mins: lengthOf(t, b.mins), name: str(b.name, 100, 'name', 2).replace(/[\r\n]+/g, ' '), email: email(b.email), phone: number, company: str(b.company, 120, 'company'),
      place: t.places[int(b.place || 0, 0, t.places.length - 1, 'place')], guests: [], repeat: int(b.repeat || 1, 1, 12, 'repeat'), tz: validTz(b.tz) ? b.tz : zoneOf(number) || req.user.tz, lang: b.lang === 'en' ? 'en' : 'ar', answers: [], source: 'team', force: true, by: req.user.id });
    if (b.note) db.run('UPDATE bookings SET note=? WHERE id=?', str(b.note, 4000, 'note'), made.first.id);
    return { ...meeting(svc.read(made.first.id)), skipped: made.skipped };
  }));
  api.post('/meetings/:id/approve', h(async (req) => meeting(await svc.approve(reach(req)))));
  api.post('/meetings/:id/move', h(async (req) => { const b = reach(req); need(Number.isInteger(req.body.start), 'taken', 409); return meeting(await svc.move(b, req.body.start, { force: true, by: 'host' })); }));
  api.post('/meetings/:id/assign', admin, h(async (req) => { const u = db.get('SELECT * FROM users WHERE id=? AND active=1', Number(req.body.user_id) || 0); need(u, 'hosts'); return meeting(await svc.reassign(reach(req), u)); }));
  api.get('/meetings/:id/whatsapp', h((req) => {
    const b = reach(req), v = svc.view(b), own = (svc.wording().whatsapp || {})[b.lang] || {}, phone = cleanPhone(b.phone, dialOf(b.tz) || HOME[svc.country()].dial) || '';
    return { phone: phone.startsWith('+') ? phone.slice(1) : '', text: fill(own.body || WHATSAPP[b.lang], vars(v, { company: svc.company(), baseUrl: baseUrl() })) };
  }));

  // ---------------------------------------------------------------- notices
  api.get('/notices', h((req) => db.all('SELECT * FROM notices WHERE user_id=? ORDER BY id DESC LIMIT 40', req.user.id)));
  api.post('/notices/seen', h((req) => { db.run('UPDATE notices SET seen=1 WHERE user_id=?', req.user.id); }));

  // ---------------------------------------------------------------- clients
  const scope = 'EXISTS(SELECT 1 FROM booking_hosts h WHERE h.booking_id=b.id AND h.user_id=?)';
  api.get('/clients', h((req) => {
    const find = `%${str(req.query.q, 80, 'q').replace(/[\\%_]/g, '\\$&')}%`, tag = str(req.query.tag, 40, 'tag'), t = now();
    const rows = db.all(`SELECT lower(b.email) email, count(*) total, sum(b.status='attended') attended, sum(b.status='no_show') no_show, sum(b.status='cancelled') cancelled, max(CASE WHEN b.start<=? THEN b.start END) last, min(CASE WHEN b.start>? AND b.status='confirmed' THEN b.start END) next, avg(b.rating) rating
      FROM bookings b WHERE (? OR ${scope}) AND (b.name LIKE ? ESCAPE '\\' OR b.company LIKE ? ESCAPE '\\' OR b.email LIKE ? ESCAPE '\\') GROUP BY lower(b.email) ORDER BY max(b.start) DESC LIMIT 400`, t, t, +isAdmin(req), req.user.id, find, find, find);
    return rows.map((r) => { const c = db.get('SELECT * FROM clients WHERE email=?', r.email) || {}, b = db.get('SELECT name,company,phone FROM bookings WHERE email=? COLLATE NOCASE ORDER BY created DESC LIMIT 1', r.email); return { ...r, ...b, tags: json(c.tags, []), blocked: !!c.blocked }; }).filter((r) => !tag || r.tags.includes(tag));
  }));
  const clientOf = (req) => { const e = email(req.params.email), list = db.all(`SELECT b.* FROM bookings b WHERE b.email=? COLLATE NOCASE AND (? OR ${scope}) ORDER BY b.start DESC LIMIT 200`, e, +isAdmin(req), req.user.id); need(list.length, 'missing', 404); return { e: e.toLowerCase(), list }; };
  api.get('/clients/:email', h((req) => { const { e, list } = clientOf(req), c = db.get('SELECT * FROM clients WHERE email=?', e) || {}, b = list.reduce((x, y) => (y.created > x.created ? y : x)); return { email: e, name: b.name, company: b.company, phone: b.phone, tz: b.tz, tags: json(c.tags, []), note: c.note || '', blocked: !!c.blocked, meetings: list.map(meeting) }; }));
  api.put('/clients/:email', h((req) => {
    const { e } = clientOf(req), b = req.body, old = db.get('SELECT blocked FROM clients WHERE email=?', e) || { blocked: 0 };
    need(Array.isArray(b.tags) && b.tags.length <= 12, 'tag'); const tags = [...new Set(b.tags.map((x) => str(x, 40, 'tag', 1)))];
    db.run('INSERT INTO clients(email,tags,note,blocked) VALUES(?,?,?,?) ON CONFLICT(email) DO UPDATE SET tags=excluded.tags, note=excluded.note, blocked=excluded.blocked', e, JSON.stringify(tags), str(b.note, 4000, 'note'), isAdmin(req) ? +!!b.blocked : old.blocked);
  }));

  // ---------------------------------------------------------------- private links
  const linkOut = (l) => ({ ...l, url: `${baseUrl()}/l/${l.key}`, open: (!l.max_uses || l.uses < l.max_uses) && (!l.exp || l.exp > now()), type: (svc.type(l.type_id) || {}).name });
  api.get('/links', h((req) => db.all('SELECT * FROM links WHERE (? OR created_by=?) ORDER BY id DESC LIMIT 100', +isAdmin(req), req.user.id).map(linkOut)));
  api.post('/links', h((req) => {
    const b = req.body, t = ownType(req, b.type_id), mailTo = b.email ? email(b.email) : '', days = int(b.days || 0, 0, 365, 'date');
    const r = db.run('INSERT INTO links(key,type_id,name,email,company,max_uses,exp,created_by,created) VALUES(?,?,?,?,?,?,?,?,?)', token(9), t.id, str(b.name, 100, 'name'), mailTo, str(b.company, 120, 'company'), int(b.max_uses ?? 1, 0, 500, 'uses'), days ? now() + days * DAY : null, req.user.id, now());
    return linkOut(db.get('SELECT * FROM links WHERE id=?', r.lastInsertRowid));
  }));
  api.delete('/links/:id', found('links'), h((req) => { need(isAdmin(req) || req.row.created_by === req.user.id, 'missing', 404); db.run('DELETE FROM links WHERE id=?', req.row.id); }));
  api.get('/qr', h(async (req) => { const u = str(req.query.u, 300, 'link'); need(u.startsWith(`${baseUrl()}/`), 'link'); return { svg: await QR.toString(u, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }) }; }));

  // ---------------------------------------------------------------- polls: several people agree on one time
  const pollOut = (p) => {
    const votes = db.all('SELECT * FROM votes WHERE poll_id=? ORDER BY created', p.id).map((v) => ({ name: v.name, email: v.email, choices: JSON.parse(v.choices) })), t = svc.type(p.type_id);
    return { ...p, url: `${baseUrl()}/v/${p.slug}`, options: JSON.parse(p.options), votes, type: t.name, type_en: t.name_en || t.name, mins: t.mins, booked: p.booking_id ? (svc.read(p.booking_id) || {}).start : null };
  };
  const myPoll = (req) => { need(isAdmin(req) || req.row.created_by === req.user.id, 'missing', 404); return req.row; };
  api.get('/polls', h((req) => db.all('SELECT * FROM polls WHERE (? OR created_by=?) ORDER BY id DESC LIMIT 50', +isAdmin(req), req.user.id).map(pollOut)));
  api.post('/polls', h((req) => {
    const b = req.body, t = ownType(req, b.type_id); need(Array.isArray(b.options) && b.options.length > 1 && b.options.length <= 12 && b.options.every((x) => Number.isInteger(x) && x > now() && x < now() + 366 * DAY), 'poll');
    const r = db.run('INSERT INTO polls(slug,title,note,type_id,options,created_by,created) VALUES(?,?,?,?,?,?,?)', token(8).replace(/[^\w]/g, 'x').toLowerCase(), str(b.title, 120, 'title', 2), str(b.note, 400, 'note'), t.id, JSON.stringify([...new Set(b.options)].sort((x, y) => x - y)), req.user.id, now());
    return pollOut(db.get('SELECT * FROM polls WHERE id=?', r.lastInsertRowid));
  }));
  api.delete('/polls/:id', found('polls'), h((req) => { db.run('DELETE FROM polls WHERE id=?', myPoll(req).id); }));
  // The first person who can make it becomes the client, the others join as guests.
  api.post('/polls/:id/choose', found('polls'), h(async (req) => {
    const p = myPoll(req), o = pollOut(p); need(!p.booking_id, 'closed', 409); need(o.options.includes(req.body.start), 'poll');
    const yes = db.all('SELECT * FROM votes WHERE poll_id=? ORDER BY created', p.id).filter((v) => JSON.parse(v.choices).includes(req.body.start)); need(yes.length, 'no_votes', 409);
    const t = ownType(req, p.type_id), hosts = svc.typeHosts(t.id), host = t.kind !== 'collective' && hosts.some((u) => u.id === req.user.id) ? req.user.id : 0;
    const made = await svc.book(t, { start: req.body.start, host, name: yes[0].name, email: yes[0].email, phone: '', company: '', place: t.places[0], guests: yes.slice(1).map((v) => v.email), tz: yes[0].tz, lang: yes[0].lang, answers: [], source: 'poll', force: true, by: req.user.id });
    db.run('UPDATE polls SET booking_id=? WHERE id=?', made.first.id, p.id); return pollOut(db.get('SELECT * FROM polls WHERE id=?', p.id));
  }));
  const openPoll = (req) => { const p = db.get('SELECT * FROM polls WHERE slug=?', req.params.slug); need(p, 'missing', 404); return p; };
  // Voters see how many people chose a time, never who they are.
  const pollFace = (p) => { const o = pollOut(p), u = db.get('SELECT * FROM users WHERE id=?', p.created_by); return { title: p.title, note: p.note, type: o.type, type_en: o.type_en, mins: o.mins, booked: o.booked, cover: svc.type(p.type_id).cover, host: { name: u.name, name_en: u.name_en, photo: u.photo, title: u.title, title_en: u.title_en }, options: o.options.map((s) => ({ start: s, n: o.votes.filter((v) => v.choices.includes(s)).length })) }; };
  pub.get('/poll/:slug', h((req) => pollFace(openPoll(req))));
  pub.post('/poll/:slug', limit('book'), h((req) => {
    const p = openPoll(req), b = req.body, all = JSON.parse(p.options); need(!p.booking_id, 'closed', 409); need(!b.website, 'spam'); need(validTz(b.tz), 'tz');
    need(Array.isArray(b.choices) && b.choices.length && b.choices.every((x) => all.includes(x)), 'pick'); const e = email(b.email);
    // Without a login an address cannot be proven, so a second vote for the same address is refused, not overwritten.
    need(!db.get('SELECT 1 FROM votes WHERE poll_id=? AND email=?', p.id, e), 'voted', 409); need(db.get('SELECT count(*) n FROM votes WHERE poll_id=?', p.id).n < 100, 'busy', 429);
    db.run('INSERT INTO votes VALUES(?,?,?,?,?,?,?)', p.id, e, str(b.name, 100, 'name', 2).replace(/[\r\n]+/g, ' '), b.tz, b.lang === 'en' ? 'en' : 'ar', JSON.stringify([...new Set(b.choices)]), now());
    svc.notice([db.get('SELECT * FROM users WHERE id=?', p.created_by)], 'vote', null, `${str(b.name, 100, 'name')}: ${p.title}`); return pollFace(p);
  }));

  // ---------------------------------------------------------------- waiting list
  api.get('/waitlist', h((req) => db.all(`SELECT w.*, t.name type, t.name_en type_en FROM waitlist w JOIN types t ON t.id=w.type_id WHERE w.state IN ('waiting','told') AND w.date>=? AND (? OR EXISTS(SELECT 1 FROM type_hosts x WHERE x.type_id=t.id AND x.user_id=?)) ORDER BY w.date, w.id LIMIT 200`, dateIn(now(), req.user.tz), +isAdmin(req), req.user.id)));
  api.delete('/waitlist/:id', found('waitlist'), h((req) => { ownType(req, req.row.type_id); db.run("UPDATE waitlist SET state='over' WHERE id=?", req.row.id); }));

  // ---------------------------------------------------------------- seasons and holidays
  api.post('/hours/:id/seasons', h((req) => {
    const u = target(req), b = req.body; need(validDate(b.from) && validDate(b.to) && b.from <= b.to && addDays(b.from, 366) >= b.to, 'dates'); need(!b.country || HOME[b.country], 'country'); const w = JSON.stringify(week(b.weekly)), name = str(b.name, 60, 'name', 2);
    need(!b.everyone || isAdmin(req), 'admin', 403);
    db.tx(() => { for (const x of b.everyone ? db.all('SELECT * FROM users WHERE active=1').filter((y) => !b.country || svc.countryOf(y) === b.country) : [u]) db.run('INSERT INTO seasons(user_id,name,from_date,to_date,weekly) VALUES(?,?,?,?,?)', x.id, name, b.from, b.to, w); });
  }));
  api.delete('/hours/:id/seasons/:sid', h((req) => { db.run('DELETE FROM seasons WHERE user_id=? AND id=?', target(req).id, Number(req.params.sid) || 0); }));
  // Meetings that already sit on a new holiday, counted by the day and country of the people in them.
  const booked = (days) => db.all("SELECT id,start FROM bookings WHERE status='confirmed' AND start>=?", now()).filter((b) => svc.bookingHosts(b.id).some((u) => days.some((d) => d.date === dateIn(b.start, u.tz) && (!d.country || d.country === svc.countryOf(u))))).length;
  api.get('/holidays', h((req) => db.all('SELECT * FROM holidays WHERE date>=? ORDER BY date, country', dateIn(now(), req.user.tz))));
  api.post('/holidays', admin, h((req) => {
    const list = req.body.days; need(Array.isArray(list) && list.length && list.length <= 60 && list.every((d) => validDate(d.date)), 'date'); need(list.every((d) => !d.country || HOME[d.country]), 'country');
    db.tx(() => { for (const d of list) db.run('INSERT INTO holidays(date,country,name) VALUES(?,?,?) ON CONFLICT(date,country) DO UPDATE SET name=excluded.name', d.date, d.country || '', str(d.name, 80, 'name', 2)); });
    return { booked: booked(list) };
  }));
  api.delete('/holidays/:date', admin, h((req) => { db.run('DELETE FROM holidays WHERE date=? AND country=?', req.params.date, HOME[req.query.country] ? req.query.country : ''); }));

  // ---------------------------------------------------------------- automation
  const ruleOut = (r) => { const c = JSON.parse(r.config); return { ...r, active: !!r.active, config: { ...c, secret: undefined, has_secret: !!c.secret }, runs: db.all('SELECT r.state,r.error,r.done,r.due,b.name FROM runs r JOIN bookings b ON b.id=r.booking_id WHERE r.rule_id=? AND r.state!=? ORDER BY r.id DESC LIMIT 5', r.id, 'dropped') }; };
  const saveRule = (b, old) => {
    need(svc.rules.TRIGGERS.includes(b.trigger) && svc.rules.ACTIONS.includes(b.action), 'rule'); const c = b.config || {}, type = b.type_id ? svc.type(Number(b.type_id)).id : null, config = {};
    if (['email_client', 'email_team'].includes(b.action)) { config.subject = str(c.subject, 200, 'subject', 2); config.body = str(c.body, 4000, 'body', 2); if (b.action === 'email_team') config.to = c.to ? email(c.to) : ''; }
    if (b.action === 'notice') config.body = str(c.body, 300, 'body', 2);
    if (b.action === 'tag') config.tag = str(c.tag, 40, 'tag', 1);
    if (b.action === 'webhook') { config.url = link(c.url, 'hook'); need(config.url, 'hook'); const secret = str(c.secret, 200, 'hook'); config.secret = secret ? vault.seal(secret) : old && old.action === 'webhook' ? JSON.parse(old.config).secret : undefined; }
    if (b.action === 'task') { config.title = str(c.title, 200, 'title', 2); config.body = str(c.body, 2000, 'body'); config.assignee = str(c.assignee, 100, 'name'); config.days = int(c.days || 0, 0, 60, 'date'); }
    const v = [str(b.name, 100, 'name', 2), b.trigger, int(b.delay || 0, 0, 43200, 'delay'), type, b.action, JSON.stringify(config), b.active ? 1 : 0];
    return db.tx(() => {
      const id = old ? (db.run('UPDATE rules SET name=?,trigger=?,delay=?,type_id=?,action=?,config=?,active=? WHERE id=?', ...v, old.id), old.id) : db.run('INSERT INTO rules(name,trigger,delay,type_id,action,config,active) VALUES(?,?,?,?,?,?,?)', ...v).lastInsertRowid;
      const r = db.get('SELECT * FROM rules WHERE id=?', id); svc.rules.backfill(r); return ruleOut(r);
    });
  };
  api.get('/rules', admin, h(() => ({ rules: db.all('SELECT * FROM rules ORDER BY id').map(ruleOut), tasks: !!db.setting('tasks_token'), mail: mail.configured() })));
  api.post('/rules', admin, h((req) => { need(db.get('SELECT count(*) n FROM rules').n < 60, 'rule'); return saveRule(req.body); }));
  api.put('/rules/:id', admin, found('rules'), h((req) => saveRule(req.body, req.row)));
  api.delete('/rules/:id', admin, found('rules'), h((req) => { db.run('DELETE FROM rules WHERE id=?', req.row.id); }));
  api.get('/tasks-link', admin, h(() => ({ url: db.setting('tasks_url', 'https://tasks.digi-tell.co'), saved: !!db.setting('tasks_token') })));
  api.put('/tasks-link', admin, live, h((req) => { const u = link(req.body.url, 'hook'); need(u, 'hook'); const t = str(req.body.token, 300, 'token'); if (u.replace(/\/+$/, '') !== db.setting('tasks_url', 'https://tasks.digi-tell.co')) { need(t, 'token'); } db.set('tasks_url', u.replace(/\/+$/, '')); if (t) db.set('tasks_token', vault.seal(t)); }));

  // ---------------------------------------------------------------- wording and design
  const sample = (req, lang) => ({ lang, tz: req.user.tz, start: Math.ceil((now() + DAY) / (30 * MIN)) * 30 * MIN, name: lang === 'en' ? 'Sara Ahmed' : 'سارة أحمد', company: lang === 'en' ? 'Waha Store' : 'متجر واحة', type: 'استشارة', type_en: 'Consultation', type_slug: 'sample', hosts: req.user.name, hosts_en: req.user.name_en || req.user.name, token: 'sample', location: 'meet', join: 'https://meet.google.com/', where: '', host_tz: req.user.tz });
  const defaults = () => Object.fromEntries(KINDS.map((k) => [k, Object.fromEntries(['ar', 'en'].map((l) => [l, k === 'whatsapp' ? { title: '', body: WHATSAPP[l] } : { title: COPY[l][k][0], body: COPY[l][k][1] }]))]));
  const readWords = (b) => { const o = {}; for (const l of ['ar', 'en']) { const x = (b || {})[l] || {}; o[l] = { title: str(x.title, 200, 'subject'), body: str(x.body, 1500, 'body') }; } return o; };
  api.get('/wording', admin, h(() => ({ own: svc.wording(), defaults: defaults(), mail: mail.configured() })));
  api.put('/wording/:kind', admin, h((req) => { need(KINDS.includes(req.params.kind), 'missing', 404); const all = svc.wording(), d = defaults()[req.params.kind], o = readWords(req.body); for (const l of ['ar', 'en']) for (const k of ['title', 'body']) if (o[l][k] === d[l][k]) o[l][k] = ''; all[req.params.kind] = o; db.set('messages', JSON.stringify(all)); }));
  api.post('/wording/:kind/preview', admin, h((req) => {
    const k = req.params.kind, l = req.body.lang === 'en' ? 'en' : 'ar', words = readWords({ [l]: req.body }), v = sample(req, l), at = { company: svc.company(), baseUrl: baseUrl() }; need(KINDS.includes(k), 'missing', 404);
    if (k === 'whatsapp') return { subject: '', html: '', text: fill(words[l].body || WHATSAPP[l], vars(v, at)) };
    return render(k, v, { ...at, wording: { [k]: words }, accent: svc.accent() });
  }));
  api.put('/design', admin, h((req) => { db.set('design', JSON.stringify(design(req.body))); return json(db.setting('design'), {}); }));
  api.get('/covers', h(() => json(db.setting('covers'), [])));
  api.post('/covers', admin, live, h((req) => { const list = json(db.setting('covers'), []); need(list.length < 30, 'photo'); const url = saveImage(req.body.image, 'c'); db.set('covers', JSON.stringify([...list, url])); return { url }; }));
  api.delete('/covers', admin, live, h((req) => { const u = req.body.url, list = json(db.setting('covers'), []); need(list.includes(u) && coverOk(u), 'missing', 404); need(!db.get('SELECT 1 FROM types WHERE cover=?', u) && !db.get('SELECT 1 FROM routes WHERE cover=?', u), 'cover_used', 409); db.set('covers', JSON.stringify(list.filter((x) => x !== u))); dropImage(u); }));
  api.put('/people/:id/color', h((req) => { const u = target(req), c = str(req.body.color, 7, 'design'); need(!c || /^#[0-9a-f]{6}$/i.test(c), 'design'); db.run('UPDATE users SET color=? WHERE id=?', c, u.id); }));

  // ---------------------------------------------------------------- personal calendar feed and exports
  api.post('/feed', h((req) => { const key = token(18); db.run('UPDATE users SET feed_key=? WHERE id=?', key, req.user.id); return { url: `${baseUrl()}/feed/${key}.ics` }; }));
  api.get('/feed', h((req) => { const k = db.get('SELECT feed_key k FROM users WHERE id=?', req.user.id).k; return { url: k ? `${baseUrl()}/feed/${k}.ics` : '' }; }));
  api.delete('/feed', h((req) => { db.run('UPDATE users SET feed_key=NULL WHERE id=?', req.user.id); }));
  app.get('/feed/:key.ics', limit('read'), (req, res, next) => {
    const u = db.get('SELECT * FROM users WHERE feed_key=? AND active=1', req.params.key); if (!u) return next();
    const list = db.all("SELECT b.* FROM bookings b JOIN booking_hosts h ON h.booking_id=b.id WHERE h.user_id=? AND b.status!='cancelled' AND b.waiting=0 AND b.start>? ORDER BY b.start LIMIT 1000", u.id, now() - 30 * DAY).map((b) => { const v = svc.view(b); return { ...v, title: `${v.type}: ${[b.name, b.company].filter(Boolean).join('، ')}`, where: v.join || v.where, description: [b.email, b.phone, ...JSON.parse(b.answers).map((a) => `${a.q}: ${a.a}`)].filter(Boolean).join('\n') }; });
    res.set('Cache-Control', 'no-store').type('text/calendar').send(calendar('PUBLISH', `${svc.company()}: ${u.name}`, list));
  });
  // A leading apostrophe stops a spreadsheet from running client text as a formula.
  const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  api.get('/export.csv', h((req, res) => {
    const from = int(req.query.from, 0, 1e14, 'range'), to = int(req.query.to, from, 1e14, 'range'), who = isAdmin(req) ? int(req.query.who || 0, 0, 1e9, 'who') : req.user.id;
    const rows = db.all('SELECT b.* FROM bookings b WHERE b.start>=? AND b.start<? AND (?=0 OR EXISTS(SELECT 1 FROM booking_hosts h WHERE h.booking_id=b.id AND h.user_id=?)) ORDER BY b.start', from, to, who, who);
    const day = (ts) => `${dateIn(ts, req.user.tz)} ${new Intl.DateTimeFormat('en-GB', { timeZone: req.user.tz, hour: '2-digit', minute: '2-digit' }).format(ts)}`;
    const head = ['التاريخ', 'نوع الاجتماع', 'المدة بالدقايق', 'العميل', 'الشركة', 'الإيميل', 'الجوال', 'مع', 'الحالة', 'المصدر', 'التقييم', 'الإجابات', 'ملاحظات'];
    const STATE = { confirmed: 'مؤكد', attended: 'حضر', no_show: 'ماحضرش', cancelled: 'ملغي' };
    const body = rows.map((b) => { const v = svc.view(b); return [day(b.start), v.type, v.mins, b.name, b.company, b.email, b.phone, v.hosts, b.waiting && b.status === 'confirmed' ? 'مستني موافقة' : STATE[b.status], b.source, b.rating || '', JSON.parse(b.answers).map((a) => `${a.q}: ${a.a}`).join(' | '), b.note]; });
    res.type('text/csv').set('Content-Disposition', 'attachment; filename="meetings.csv"').send(`\ufeff${[head, ...body].map((r) => r.map(cell).join(',')).join('\r\n')}`);
  }));
  api.get('/funnel', admin, h((req) => {
    const days = int(req.query.days || 30, 7, 365, 'days'), from = dateIn(now() - days * DAY, svc.homeTz()), since = wallToUtc(from, 0, svc.homeTz());
    const visits = db.all('SELECT source, sum(n) n FROM visits WHERE day>=? GROUP BY source', from), made = db.all("SELECT source, count(*) n FROM bookings WHERE created>=? AND source NOT IN ('team','poll') GROUP BY source", since), map = new Map();
    for (const v of visits) map.set(v.source, { source: v.source, visits: v.n, booked: 0 }); for (const m of made) { const x = map.get(m.source) || { source: m.source, visits: 0, booked: 0 }; x.booked = m.n; map.set(m.source, x); }
    const rated = db.get('SELECT avg(rating) avg, count(rating) n FROM bookings WHERE start>=? AND rating IS NOT NULL', since);
    return { sources: [...map.values()].sort((a, b) => b.visits - a.visits || b.booked - a.booked).slice(0, 12), visits: visits.reduce((n, v) => n + v.n, 0), booked: made.reduce((n, m) => n + m.n, 0), rating: rated.n ? Math.round(rated.avg * 10) / 10 : null, rated: rated.n,
      comments: db.all("SELECT name,company,rating,rating_note,start FROM bookings WHERE start>=? AND rating_note!='' ORDER BY start DESC LIMIT 8", since) };
  }));
};
