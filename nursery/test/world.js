const assert = require('node:assert/strict');
const { open } = require('../db');
const { createApp } = require('../server');

// حضانة صغيرة بوقت نتحكم فيه: الأحد 10 يناير 2027 الساعة 9 الصبح بتوقيت القاهرة
const at = (day, hhmm, zone = '+02:00') => Date.parse(`${day}T${hhmm}:00${zone}`);
const PNG = `data:image/png;base64,${Buffer.from('89504e470d0a1a0a00000000', 'hex').toString('base64')}`;

async function build(w, { country = 'EG', ...opts } = {}) {
  process.env.SIGNUP_CODE = 'code';
  const db = w.db = open(':memory:'), app = createApp(db, { clock: () => w.t, push: async (sub, body) => { w.pushed.push({ to: sub.endpoint, ...JSON.parse(body) }); }, demo: false, ...opts });
  const srv = app.listen(0); w.close = () => { srv.closeAllConnections(); srv.close(); }; w.tick = () => app.locals.tick();
  const base = `http://127.0.0.1:${srv.address().port}`;
  w.client = () => {
    let cookie = '';
    const f = async (method, url, body, headers = {}) => {
      const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie, ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
      const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
      const raw = Buffer.from(await r.arrayBuffer()), type = r.headers.get('content-type') || '';
      return { s: r.status, b: type.includes('json') ? JSON.parse(raw) : raw, h: r.headers };
    };
    return { get: (u) => f('GET', u), post: (u, b, h) => f('POST', u, b, h) };
  };
  let seq = 10;
  w.phone = () => (country === 'SA' ? `05000000${++seq}` : `010000000${++seq}`);
  w.ok = async (p) => { const r = await p; assert.equal(r.s, 200, JSON.stringify(r.b)); return r.b; };
  w.no = async (p, status, words) => { const r = await p; assert.equal(r.s, status, JSON.stringify(r.b)); if (words) assert.match(r.b.error, words); return r.b; };
  const boss = w.boss = w.client();
  await w.ok(boss.post('/api/signup', { code: 'code', nursery: 'حضانة الاختبار', name: 'المديرة', phone: w.phone(), password: 'secret-pass', country }));
  const join = async (key, path) => { w.c[key] = w.client(); await w.ok(w.c[key].post(`/api/invite/${path.split('/').pop()}`, { password: 'long-pass-1' })); };
  w.staff = async (key, role) => { const r = await w.ok(boss.post('/api/staff', { name: key, phone: w.phone(), role })); w.id[key] = r.id; await join(key, r.invite.path); };
  w.parent = async (key, kid, o = {}) => {
    const p = w.phone(), r = await w.ok(boss.post(`/api/children/${w.kid[kid]}/guardian`, { name: key, phone: p, relation: 'father', can_pickup: 1, sees_fees: 1, ...o }));
    w.id[key] = db.prepare('SELECT id FROM users WHERE name = ?').get(key).id; w.phones = { ...w.phones, [key]: p }; await join(key, r.invite.path);
  };
  w.also = (key, kid, o = {}) => w.ok(boss.post(`/api/children/${w.kid[kid]}/guardian`, { name: key, phone: w.phones[key], relation: 'father', can_pickup: 1, sees_fees: 1, ...o }));
  w.child = async (name, room, o = {}) => { const r = await w.ok(boss.post('/api/children', { name, gender: 'f', birth: '2023-05-01', room_id: w.room[room], plan_id: w.plan, joined: '2027-01-01', ...o })); w.kid[name] = r.id; };
  w.file = async (who) => (await w.ok(w.c[who].post('/api/files', { data: PNG }))).id;
  w.notes = async (who) => (await w.ok(w.c[who].get('/api/notes'))).list.map((n) => n.title);

  await w.staff('هدى', 'teacher'); await w.staff('مي', 'teacher'); await w.staff('سامي', 'accountant'); await w.staff('ندى', 'reception');
  for (const [r, t] of [['النحل', 'هدى'], ['الأرانب', 'مي']]) { await w.ok(boss.post('/api/rooms', { name: r, capacity: 3, staff: [w.id[t]] })); w.room[r] = db.prepare('SELECT id FROM rooms WHERE name = ?').get(r).id; }
  w.plan = (await w.ok(boss.post('/api/plans', { name: 'يوم كامل', amount: 2000 }))).id;
  await w.child('ليلى', 'النحل'); await w.child('زين', 'الأرانب');
  await w.parent('أبو ليلى', 'ليلى'); await w.parent('أبو زين', 'زين');
}
// لو التجهيز نفسه وقع، السيرفر يتقفل عشان الاختبار ما يعلقش
async function world(o) {
  const w = { t: at('2027-01-10', '09:00'), pushed: [], c: {}, id: {}, room: {}, kid: {} };
  try { await build(w, o); return w; } catch (e) { w.close?.(); throw e; }
}
module.exports = { world, at, PNG };
