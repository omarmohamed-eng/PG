const test = require('node:test');
const assert = require('node:assert/strict');
const { world, at } = require('./world');

const use = async (t, o) => { const w = await world(o); t.after(w.close); return w; };
const enter = (w, ...k) => w.ok(w.c['ندى'].post('/api/att/in', { ids: k.map((x) => w.kid[x]) }));

test('الطفل ما يخرجش غير مع حد مسموح له', async (t) => {
  const w = await use(t), kid = w.kid['ليلى'], out = (o) => w.c['هدى'].post('/api/att/out', { id: kid, ...o });
  await w.no(out({ who: `g${w.id['أبو ليلى']}` }), 400, /جوه/); await enter(w, 'ليلى');
  await w.no(out({}), 403); await w.no(out({ who: `g${w.id['أبو زين']}` }), 403);
  const p = await w.ok(w.c['أبو ليلى'].post(`/api/children/${kid}/person`, { name: 'السواق', relation: 'driver', phone: '01055555555' }));
  assert.equal(p.status, 'pending'); await w.no(out({ who: `p${p.id}` }), 403);
  await w.no(w.c['أبو ليلى'].post(`/api/persons/${p.id}`, { status: 'approved' }), 403); await w.no(w.c['ندى'].post(`/api/persons/${p.id}`, { status: 'approved' }), 403);
  await w.ok(w.boss.post(`/api/persons/${p.id}`, { status: 'approved' })); await w.ok(out({ who: `p${p.id}` }));
  assert.ok((await w.notes('أبو ليلى')).includes('ليلى خرجت مع السواق'));
  await w.no(out({ who: `p${p.id}` }), 400);
});

test('الممنوع والمسموح ليوم واحد', async (t) => {
  const w = await use(t), kid = w.kid['ليلى'], out = (id) => w.c['ندى'].post('/api/att/out', { id: kid, who: `p${id}` });
  const no = await w.ok(w.boss.post(`/api/children/${kid}/person`, { name: 'ممنوع', relation: 'uncle', blocked: 1 }));
  const day = await w.ok(w.boss.post(`/api/children/${kid}/person`, { name: 'النهارده بس', relation: 'uncle', only_day: '2027-01-10' }));
  await enter(w, 'ليلى'); await w.no(out(no.id), 403); await w.ok(out(day.id));
  w.t = at('2027-01-11', '09:00'); await enter(w, 'ليلى'); await w.no(out(day.id), 403);
});

test('كود الاستلام بيتغير كل يوم، ولما يبقى إجباري الصورة لوحدها ما تكفيش', async (t) => {
  const w = await use(t), kid = w.kid['ليلى'], code = async () => (await w.ok(w.c['أبو ليلى'].get(`/api/p/codes/${kid}`))).list.find((x) => x.me).code;
  await w.ok(w.boss.post('/api/settings', { need_code: 1 })); await enter(w, 'ليلى'); const first = await code();
  await w.no(w.c['ندى'].post('/api/att/out', { id: kid, who: `g${w.id['أبو ليلى']}` }), 400, /كود/);
  w.t = at('2027-01-11', '09:00'); await enter(w, 'ليلى'); const second = await code(); assert.match(second, /^\d{4}$/); assert.notEqual(first, second);
  await w.no(w.c['ندى'].post('/api/att/out', { id: kid, code: first }), 400, /مش صح/); await w.ok(w.c['ندى'].post('/api/att/out', { id: kid, code: second }));
});

test('تخمين كود الاستلام بيقف', async (t) => {
  const w = await use(t), kid = w.kid['ليلى'], right = (await w.ok(w.c['أبو ليلى'].get(`/api/p/codes/${kid}`))).list[0].code; await enter(w, 'ليلى');
  let r; for (let i = 0; i < 12; i++) r = await w.c['ندى'].post('/api/att/out', { id: kid, code: String((Number(right) + 1 + i) % 10000).padStart(4, '0') });
  assert.equal(r.s, 429);
});

test('تسجيلات اليوم للي موجود بس، والحرارة العالية بتوصل فوراً', async (t) => {
  const w = await use(t), kid = w.kid['ليلى'], log = (b) => w.c['هدى'].post('/api/logs', { ids: [kid], ...b });
  await w.no(log({ kind: 'mood', value: 'happy' }), 400); await enter(w, 'ليلى');
  await w.ok(log({ kind: 'meal', meal: 'breakfast', value: 'all' })); await w.ok(log({ kind: 'meal', meal: 'breakfast', value: 'some' }));
  await w.ok(log({ kind: 'nap', value: 'start' })); await w.no(log({ kind: 'nap', value: 'start' }), 400);
  await w.no(log({ kind: 'temp', value: 60 }), 400); await w.no(log({ kind: 'mood', value: 'angry' }), 400); await w.no(log({ kind: 'mood', value: 'happy', time: '15:00' }), 400, /لسه/);
  await w.ok(log({ kind: 'temp', value: 38.4 }));
  const { list } = await w.ok(w.c['أبو ليلى'].get(`/api/day/${kid}`));
  assert.deepEqual(list.filter((x) => x.k === 'meal').map((x) => x.value), ['breakfast:some']);
  assert.ok((await w.notes('أبو ليلى')).includes('حرارة ليلى 38.4'));
});

test('الدوا: ولي الأمر يطلب، المديرة توافق، والجرعة مرة واحدة', async (t) => {
  const w = await use(t), kid = w.kid['ليلى'], ask = { name: 'مضاد', dose: '5 مل', times: '10:00' };
  await w.no(w.c['هدى'].post(`/api/children/${kid}/med`, ask), 403);
  const { id } = await w.ok(w.c['أبو ليلى'].post(`/api/children/${kid}/med`, ask)), give = () => w.c['هدى'].post(`/api/meds/${id}`, { give: '10:00' });
  await enter(w, 'ليلى'); await w.no(give(), 400); await w.no(w.c['هدى'].post(`/api/meds/${id}`, { status: 'approved' }), 403);
  await w.ok(w.boss.post(`/api/meds/${id}`, { status: 'approved' })); await w.ok(give()); await w.no(give(), 409);
  await w.no(w.c['أبو ليلى'].post(`/api/meds/${id}`, { give: '10:00' }), 403);
  assert.ok((await w.notes('أبو ليلى')).includes('ليلى أخدت مضاد'));
});

test('أكل فيه حاجة الطفل عنده حساسية منها بيتنبه عليه', async (t) => {
  const w = await use(t); await w.ok(w.c['أبو ليلى'].post(`/api/p/health/${w.kid['ليلى']}`, { allergies: ['egg'] })); await enter(w, 'ليلى');
  await w.ok(w.boss.post('/api/menu', { day: '2027-01-10', meal: 'breakfast', body: 'بيض وجبنة', allergens: ['egg', 'milk'] }));
  assert.ok(JSON.stringify((await w.ok(w.c['هدى'].get(`/api/room/${w.room['النحل']}`))).clash).includes('ليلى'));
  assert.ok((await w.ok(w.boss.get('/api/home'))).todo.some((x) => x.kind === 'food' || JSON.stringify(x).includes('حساسية')));
});

test('الفصل الكامل ما بياخدش طفل زيادة', async (t) => {
  const w = await use(t); await w.child('أ', 'النحل'); await w.child('ب', 'النحل');
  await w.no(w.boss.post('/api/children', { name: 'ج', room_id: w.room['النحل'] }), 400, /كامل/);
});

test('الألعاب: النتيجة ما تتكررش، والأرقام المستحيلة مرفوضة، والملصق بالنجوم', async (t) => {
  const w = await use(t), kid = w.kid['ليلى'], me = w.c['أبو ليلى'], play = (o) => me.post('/api/play', { child_id: kid, game: 'count', level: 1, good: 9, total: 10, secs: 40, key: 'abcdefgh-1', ...o });
  assert.equal((await w.ok(play())).stars, 3); await w.ok(play()); assert.equal(w.db.prepare('SELECT COUNT(*) n FROM plays').get().n, 1);
  await w.no(play({ good: 11, key: 'abcdefgh-2' }), 400); await w.no(play({ game: 'nope', key: 'abcdefgh-3' }), 400); await w.no(play({ child_id: w.kid['زين'], key: 'abcdefgh-4' }), 404);
  await w.no(me.post(`/api/play/${kid}/sticker`, { pic: 'lion' }), 400, /نجوم/);
  for (let i = 0; i < 6; i++) await w.ok(play({ key: `again-key-${i}` }));
  await w.ok(me.post(`/api/play/${kid}/sticker`, { pic: 'lion' }));
});
