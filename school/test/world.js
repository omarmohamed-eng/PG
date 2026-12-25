const assert = require('node:assert/strict');
const { open } = require('../db');
const { createApp } = require('../server');

// مدرسة صغيرة بوقت نتحكم فيه: الأحد 10 يناير 2027 الساعة 7:30 بتوقيت القاهرة
const at = (day, hhmm) => Date.parse(`${day}T${hhmm}:00+02:00`);
async function world(opts = {}) {
  process.env.SIGNUP_CODE = 'code';
  const w = { t: at('2027-01-10', '07:30'), pushed: [] };
  const db = w.db = open(':memory:'), app = createApp(db, { clock: () => w.t, push: async (sub, body) => { w.pushed.push(JSON.parse(body)); }, demo: false, ...opts });
  const srv = app.listen(0); w.close = () => srv.close(); w.tick = () => app.locals.tick();
  const base = w.base = `http://127.0.0.1:${srv.address().port}`;
  const client = () => {
    let cookie = '';
    const f = async (method, url, body, headers = {}) => { const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie, ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }); const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0]; return { s: r.status, b: await r.json().catch(() => ({})) }; };
    return { get: (u) => f('GET', u), post: (u, b, h) => f('POST', u, b, h) };
  };
  w.client = client;
  const boss = w.boss = client();
  assert.equal((await boss.post('/api/signup', { code: 'code', school: 'الأمل', name: 'المدير', phone: '01000000001', password: 'secret-pass' })).s, 200);
  w.sub = {}; w.cls = {}; w.id = {}; w.c = {};
  w.add = async (key, o) => {
    const r = await boss.post('/api/staff', { name: key, phone: `0101${String(Object.keys(w.id).length + 1).padStart(7, '0')}`, role: 'teacher', ...o }); assert.equal(r.s, 200, JSON.stringify(r.b)); w.id[key] = r.b.id;
    const i = await boss.post(`/api/staff/${r.b.id}/invite`), c = w.c[key] = client(); assert.equal((await c.post(`/api/invite/${i.b.path.split('/').pop()}`, { password: 'teacher-pass' })).s, 200);
  };
  await w.add('مشرف', { role: 'supervisor' });
  for (const s of ['رياضيات', 'علوم']) { await boss.post('/api/subjects', { name: s, supervisor_id: s === 'رياضيات' ? w.id['مشرف'] : null }); w.sub[s] = db.prepare('SELECT id FROM subjects WHERE name = ?').get(s).id; }
  for (const c of ['1/أ', '1/ب']) { await boss.post('/api/classes', { name: c }); w.cls[c] = db.prepare('SELECT id FROM classes WHERE name = ?').get(c).id; }
  for (const [n, s] of [['أحمد', 'رياضيات'], ['بسام', 'رياضيات'], ['جمال', 'رياضيات'], ['دينا', 'علوم']]) await w.add(n, { subjects: [w.sub[s]], gender: n === 'دينا' ? 'f' : 'm' });
  w.slot = (t, weekday, period, c, s = 'رياضيات') => boss.post('/api/slots', { teacher_id: w.id[t], weekday, period, class_id: w.cls[c], subject_id: w.sub[s] });
  w.in = async (n, extra = {}) => { const g = await client().get(`/api/gate/${db.prepare('SELECT gate_token t FROM schools').get().t}`); return w.c[n].post('/api/checkin', { code: g.b.codes[0], device: `phone-${n}`, ...extra }); };
  w.absent = (n) => boss.post('/api/attendance', { id: w.id[n], status: 'absent' });
  w.covers = (day = '2027-01-10') => db.prepare("SELECT * FROM covers WHERE day = ? AND status != 'cancelled' ORDER BY period, id").all(day);
  return w;
}
module.exports = { world, at };
