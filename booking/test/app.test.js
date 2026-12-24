const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { SMTPServer } = require('smtp-server');
const { build } = require('../server');
const { wallToUtc } = require('../lib/time');
const TZ = 'Asia/Riyadh';
let clock = Date.parse('2027-01-10T06:00:00Z');
const listen = (s) => new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s.address().port)));

// A small stand-in for Google that keeps events and reports them as busy, the way the real one does.
const G = { events: new Map(), busy: [], down: false, n: 0, log: [] };
const fake = http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => { body += d; }); req.on('end', () => {
    const out = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(o ? JSON.stringify(o) : ''); };
    if (req.url === '/token') { const p = new URLSearchParams(body); return out(200, p.get('grant_type') === 'refresh_token' ? { access_token: 'a', expires_in: 3600 } : { access_token: 'a', refresh_token: 'refresh-secret', expires_in: 3600, scope: 'openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy', id_token: `x.${Buffer.from('{"email":"host@gmail.test"}').toString('base64url')}.x` }); }
    if (req.url === '/revoke') return out(200, {});
    if (G.down) return out(503, { error: { message: 'down' } });
    if (req.url === '/freeBusy') return out(200, { calendars: { primary: { busy: [...G.busy, ...[...G.events.values()].map((e) => ({ start: e.start.dateTime, end: e.end.dateTime }))] } } });
    const m = /^\/calendars\/primary\/events(?:\/([^?]+))?/.exec(req.url); G.log.push(req.method);
    if (req.method === 'POST') { const id = `ev${++G.n}`, e = { ...JSON.parse(body), id, hangoutLink: `https://meet.google.com/${id}` }; G.events.set(id, e); return out(200, e); }
    if (!G.events.has(m[1])) return out(404, { error: { message: 'gone' } });
    if (req.method === 'PATCH') { const e = { ...G.events.get(m[1]), ...JSON.parse(body) }; G.events.set(m[1], e); return out(200, e); }
    G.events.delete(m[1]); return out(204);
  });
});
const inbox = [];
const smtp = new SMTPServer({ authOptional: true, disabledCommands: ['STARTTLS'], onData(s, sess, cb) { let d = ''; s.on('data', (x) => { d += x; }); s.on('end', () => { inbox.push({ to: sess.envelope.rcptTo.map((r) => r.address), raw: d }); cb(); }); } });

let x, base, dir;
const jar = () => { let c = ''; return async (p, method = 'GET', body) => { const r = await fetch(base + p, { method, redirect: 'manual', headers: { cookie: c, ...(method === 'GET' ? {} : { 'content-type': 'application/json' }) }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }); for (const s of r.headers.getSetCookie()) { const kv = s.split(';')[0], k = kv.split('=')[0]; c = [...c.split('; ').filter((q) => q && !q.startsWith(`${k}=`)), kv].join('; '); } const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, body: j, headers: r.headers }; }; };
const admin = jar(), member = jar(), client = jar();
const at = (d, h) => wallToUtc(d, h * 60, TZ);
const T0 = { slug: 'plan', name: 'خطة', name_en: 'Plan', about: '', about_en: '', mins: 60, kind: 'solo', capacity: 2, step: 60, buffer_before: 0, buffer_after: 0, notice_mins: 0, horizon_days: 60, daily_max: 0, location: 'meet', place: '', cover: 'riyadh', questions: [{ label: 'الهدف', label_en: 'Goal', kind: 'text', required: true, options: [] }], reminders: [1440, 60], active: true };
const guest = (n, start, more = {}) => ({ name: `عميل ${n}`, email: `c${n}@client.test`, phone: '', company: '', tz: TZ, lang: 'ar', start, answers: ['نمو'], ...more });
let mate;

test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-')); const gp = await listen(fake), sp = await new Promise((ok) => { const s = smtp.listen(0, '127.0.0.1', () => ok(s.address().port)); });
  const g = `http://127.0.0.1:${gp}`;
  x = build({ dataDir: dir, env: { APP_SECRET: 's', SETUP_CODE: 'code', BASE_URL: 'https://book.test' }, now: () => clock, bookLimit: 1000, googleBases: { auth: `${g}/auth`, token: `${g}/token`, revoke: `${g}/revoke`, api: g } });
  const srv = x.app.listen(0); base = `http://127.0.0.1:${srv.address().port}`; x.srv = srv; x.smtpPort = sp;
});
test.after(() => { x.srv.close(); x.srv.closeAllConnections(); fake.close(); fake.closeAllConnections(); smtp.close(); x.db.close(); fs.rmSync(dir, { recursive: true }); });

test('setup needs the code and works once', async () => {
  const me = { name: 'مدير', email: 'boss@digi.test', password: 'long-enough-1' };
  assert.equal((await admin('/api/setup', 'POST', { ...me, code: 'no' })).status, 403);
  assert.equal((await admin('/api/setup', 'POST', { ...me, code: 'code' })).status, 200);
  assert.equal((await jar()('/api/setup', 'POST', { ...me, code: 'code' })).status, 409);
  assert.equal((await client('/api/me')).status, 401);
});
test('a teammate joins by link, once, and gets no admin access', async () => {
  const { link } = (await admin('/api/team', 'POST', { name: 'زميل', email: 'mate@digi.test' })).body, key = link.split('/').pop();
  assert.equal((await member(`/api/invite/${key}`, 'POST', { password: 'short' })).status, 400);
  assert.equal((await member(`/api/invite/${key}`, 'POST', { password: 'long-enough-2' })).status, 200);
  assert.equal((await client(`/api/invite/${key}`)).status, 404);
  mate = (await member('/api/me')).body.user;
  for (const [p, m] of [['/api/team', 'GET'], ['/api/settings', 'GET'], ['/api/types', 'POST'], ['/api/routes', 'GET'], ['/api/hours/1', 'GET'], ['/api/people/1', 'PUT']]) assert.equal((await member(p, m)).status, 403, p);
});
test('a client books, and the same time cannot be sold twice', async () => {
  assert.equal((await admin('/api/types', 'POST', { ...T0, hosts: [1] })).status, 200);
  assert.equal((await admin('/api/types', 'POST', { ...T0, hosts: [1] })).body.error, 'slug_used');
  const s = (await client('/api/p/slots/plan?month=2027-01&tz=Africa/Cairo')).body; assert.equal(s.days['2027-01-12'][0].t, at('2027-01-12', 10)); assert(!s.days['2027-01-15']);
  const start = at('2027-01-12', 10), all = await Promise.all([1, 2, 3, 4].map((n) => client('/api/p/book/plan', 'POST', guest(n, start))));
  assert.deepEqual(all.map((r) => r.status).sort(), [200, 409, 409, 409]);
  for (const bad of [{ email: 'nope' }, { name: '' }, { answers: [''] }, { tz: 'X/Y' }, { website: 'spam' }]) assert.equal((await client('/api/p/book/plan', 'POST', guest(9, at('2027-01-12', 12), bad))).status, 400);
  for (const t of [at('2027-01-12', 11) + 6e4, at('2027-01-12', 3), at('2026-12-01', 10), at('2029-01-09', 10)]) assert.equal((await client('/api/p/book/plan', 'POST', guest(9, t))).body.error, 'taken');
});
test('the client moves and cancels from the private link', async () => {
  const { token } = (await client('/api/p/book/plan', 'POST', guest(5, at('2027-01-13', 10)))).body, u = `/api/p/booking/${token}`;
  assert.equal((await client(`${u}/move`, 'POST', { start: at('2027-01-12', 10) })).body.error, 'taken');
  assert.equal((await client(`${u}/move`, 'POST', { start: at('2027-01-13', 11) })).body.start, at('2027-01-13', 11));
  assert((await client('/api/p/slots/plan?month=2027-01&tz=Asia/Riyadh')).body.days['2027-01-13'].some((q) => q.t === at('2027-01-13', 10)));
  const ics = (await client(`/m/${token}/meeting.ics`)).body; assert.match(ics, /DTSTART:20270113T080000Z/); assert(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
  assert.equal((await client(`${u}/cancel`, 'POST', { reason: 'ظرف' })).body.status, 'cancelled'); assert.equal((await client(`${u}/cancel`, 'POST', {})).status, 409);
  assert.equal((await client('/api/p/booking/unknown')).status, 404);
});
test('round robin shares bookings evenly and members see only their own', async () => {
  const id = mate.id; await admin('/api/types', 'POST', { ...T0, slug: 'intro', kind: 'round', hosts: [1, id], questions: [] });
  for (let n = 0; n < 4; n++) assert.equal((await client('/api/p/book/intro', 'POST', guest(20 + n, at('2027-01-14', 10 + n)))).status, 200);
  const n = (u) => x.db.get("SELECT count(*) n FROM bookings b JOIN booking_hosts h ON h.booking_id=b.id JOIN types t ON t.id=b.type_id WHERE t.slug='intro' AND h.user_id=?", u).n; assert.equal(n(1), 2); assert.equal(n(id), 2);
  const mine = (await member(`/api/meetings?from=0&to=${9e13}&who=1`)).body; assert.equal(mine.length, 2);
  const other = x.db.get('SELECT booking_id id FROM booking_hosts WHERE user_id=1').id; assert.equal((await member(`/api/meetings/${other}/cancel`, 'POST', {})).status, 404);
});
test('a team meeting takes everyone, and a group fills up', async () => {
  await admin('/api/types', 'POST', { ...T0, slug: 'team', kind: 'collective', hosts: [1, mate.id], questions: [] });
  const t = at('2027-01-17', 10); assert.equal((await client('/api/p/book/team', 'POST', guest(30, t))).status, 200); assert.equal((await client('/api/p/book/intro', 'POST', guest(31, t))).status, 409);
  await admin('/api/types', 'POST', { ...T0, slug: 'class', kind: 'group', capacity: 2, hosts: [mate.id], questions: [] });
  const g = at('2027-01-18', 10); assert.equal((await client('/api/p/book/class', 'POST', guest(32, g))).status, 200); assert.equal((await client('/api/p/book/class', 'POST', guest(32, g))).body.error, 'already');
  assert.equal((await client('/api/p/book/class', 'POST', guest(33, g))).status, 200); assert.equal((await client('/api/p/book/class', 'POST', guest(34, g))).status, 409);
});
test('days off close the page and report meetings already booked', async () => {
  const r = await admin('/api/hours/1/days', 'POST', { from: '2027-01-12', to: '2027-01-12', hours: [] }); assert.equal(r.body.booked, 1);
  assert(!(await client('/api/p/slots/plan?month=2027-01&tz=Asia/Riyadh')).body.days['2027-01-12']); await admin('/api/hours/1/days/2027-01-12', 'DELETE');
});
test('Google: connect, busy times, Meet link, move, cancel, outage', async () => {
  await admin('/api/settings', 'PUT', { google_id: 'cid', google_secret: 'very-secret' }); const s = await admin('/google/start'), state = new URL(s.headers.get('location')).searchParams.get('state');
  assert.match((await admin('/google/callback?code=c&state=wrong')).headers.get('location'), /failed/); const s2 = new URL((await admin('/google/start')).headers.get('location')).searchParams.get('state'); assert.notEqual(state, s2);
  assert.match((await admin(`/google/callback?code=c&state=${s2}`)).headers.get('location'), /ok/);
  assert(!fs.readFileSync(path.join(dir, 'booking.db')).includes('refresh-secret')); assert(!JSON.stringify((await admin('/api/settings')).body).includes('very-secret'));
  const day = '2027-01-20', open = async () => ((await client('/api/p/slots/plan?month=2027-01&tz=Asia/Riyadh')).body.days[day] || []).map((q) => q.t);
  G.busy = [{ start: new Date(at(day, 10)).toISOString(), end: new Date(at(day, 11)).toISOString() }]; x.google.forget(); assert(!(await open()).includes(at(day, 10)));
  const { token } = (await client('/api/p/book/plan', 'POST', guest(40, at(day, 12)))).body, u = `/api/p/booking/${token}`; assert.match((await client(u)).body.join, /meet\.google\.com\/ev/); assert.equal(G.events.size, 1);
  assert.equal((await client(`${u}/move`, 'POST', { start: at(day, 13) })).status, 200); assert.equal(Date.parse([...G.events.values()][0].start.dateTime), at(day, 13)); assert((await open()).includes(at(day, 12)));
  await client(`${u}/cancel`, 'POST', {}); assert.equal(G.events.size, 0); assert((await open()).includes(at(day, 13)));
  G.down = true; x.google.forget(); assert.deepEqual(await open(), []); assert.equal((await client('/api/p/book/plan', 'POST', guest(41, at(day, 14)))).status, 409); assert((await admin('/api/me')).body.user.google_error); G.down = false; x.google.forget(); assert((await open()).length); assert.equal((await admin('/api/me')).body.user.google_error, null);
});
test('Google: seats of a group share one event', async () => {
  await admin('/api/types', 'POST', { ...T0, slug: 'lab', kind: 'group', capacity: 5, hosts: [1], questions: [] }); const t = at('2027-01-21', 10);
  const [a, b] = await Promise.all([50, 51].map((n) => client('/api/p/book/lab', 'POST', guest(n, t)))); assert.equal(G.events.size, 1); assert.equal([...G.events.values()][0].attendees.length, 2);
  assert.equal((await client(`/api/p/booking/${a.body.token}/move`, 'POST', { start: at('2027-01-21', 12) })).status, 200); assert.equal(G.events.size, 2); assert([...G.events.values()].every((e) => e.attendees.length === 1));
  await client(`/api/p/booking/${b.body.token}/cancel`, 'POST', {}); assert.equal(G.events.size, 1);
});
test('mail: confirmation once, reminders on time, nothing after a cancellation', async () => {
  x.db.run("UPDATE outbox SET state='dropped'"); await admin('/api/settings', 'PUT', { smtp_host: '127.0.0.1', smtp_port: x.smtpPort, smtp_user: '', smtp_from: 'meet@digi.test' });
  const t = at('2027-01-25', 10), { token } = (await client('/api/p/book/plan', 'POST', guest(60, t, { name: '<b>نورة</b>' }))).body; await x.svc.tick(); await x.svc.tick(); assert.equal(inbox.length, 1); assert.deepEqual(inbox[0].to, ['c60@client.test']); assert.match(inbox[0].raw, /meeting\.ics/);
  clock = t - 1440 * 6e4 + 1000; await x.svc.tick(); assert.equal(inbox.length, 2); await client(`/api/p/booking/${token}/cancel`, 'POST', {}); await x.svc.tick(); assert.equal(inbox.length, 3); clock = t - 30 * 6e4; await x.svc.tick(); assert.equal(inbox.length, 3);
});
test('attendance feeds the reports', async () => {
  const b = (await admin(`/api/meetings?from=${at('2027-01-12', 0)}&to=${at('2027-01-13', 0)}`)).body[0]; assert.equal((await admin(`/api/meetings/${b.id}/result`, 'POST', { status: 'attended' })).body.status, 'attended');
  const r = (await admin('/api/reports?days=30')).body; assert.equal(r.attended, 1); assert.equal(r.rate, 100); assert(r.open > 0); assert.equal((await member('/api/reports?days=30&who=1')).body.attended, 0);
});
test('routing points to a meeting and protects it from deletion', async () => {
  const id = x.db.get("SELECT id FROM types WHERE slug='lab'").id, r = { slug: 'start', title: 'بداية', title_en: '', question: 'محتاج إيه؟', question_en: '', cover: 'riyadh', active: true, options: [{ ar: 'أ', en: '', type_id: id }, { ar: 'ب', en: '', type_id: 1 }] };
  assert.equal((await admin('/api/routes', 'POST', r)).status, 200); assert.deepEqual((await client('/api/p/route/start')).body.options.map((o) => o.slug), ['lab', 'plan']); assert.equal((await admin(`/api/types/${id}`, 'DELETE')).status, 409);
});
test('requests from other sites and framing of private pages are refused', async () => {
  const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' }); assert.equal(r.status, 415);
  assert.match((await client('/app')).headers.get('content-security-policy'), /frame-ancestors 'none'/); assert.match((await client('/b/plan')).headers.get('content-security-policy'), /frame-ancestors \*/);
});
test('an account that is turned off is signed out and no longer offered', async () => {
  await admin(`/api/team/${mate.id}/state`, 'POST', { role: 'member', active: false }); assert.equal((await member('/api/me')).status, 401); assert.equal((await client('/api/p/type/class')).status, 404); assert.equal((await admin('/api/team/1/state', 'POST', { role: 'member', active: true })).status, 409);
});
