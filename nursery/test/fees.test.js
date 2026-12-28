const test = require('node:test');
const assert = require('node:assert/strict');
const { world, at } = require('./world');

const use = async (t, o) => { const w = await world(o); t.after(w.close); return w; };
const account = (w, who, kid) => w.ok(w.c[who].get(`/api/fees/child/${w.kid[kid]}`));

test('المطالبة بتنزل مرة واحدة للشهر، مع الطفل الجديد وأول كل شهر', async (t) => {
  const w = await use(t);
  assert.equal((await account(w, 'سامي', 'ليلى')).left, 200000);
  assert.equal((await w.ok(w.c['سامي'].post('/api/fees/month', { month: '2027-01' }))).made, 0);
  w.t = at('2027-02-01', '08:00'); await w.tick(); await w.tick();
  const a = await account(w, 'سامي', 'ليلى');
  assert.deepEqual(a.invoices.map((i) => [i.month, i.state]), [['2027-02', 'due'], ['2027-01', 'late']]);
  assert.equal(a.left, 400000); assert.equal(a.late, 200000);
});

test('الدفعة بتقفل الأقدم الأول، وما بتزيدش عن المستحق', async (t) => {
  const w = await use(t), pay = (amount, o) => w.c['سامي'].post('/api/fees/pay', { child_id: w.kid['ليلى'], amount, method: 'cash', ...o });
  w.t = at('2027-02-02', '09:00'); await w.tick();
  const p = await w.ok(pay(2500));
  let a = await account(w, 'سامي', 'ليلى');
  assert.deepEqual(a.invoices.map((i) => [i.month, i.left, i.state]), [['2027-02', 150000, 'part'], ['2027-01', 0, 'paid']]);
  await w.no(pay(1500.01), 400, /أكبر من المستحق/);
  a = await account(w, 'سامي', 'ليلى'); assert.equal(a.left, 150000); assert.equal(a.payments.length, 1); // المرفوضة ما سابتش أثر
  const r = await w.ok(w.c['سامي'].get(`/api/fees/receipt/${p.id}`));
  assert.equal(r.no, 1); assert.equal(r.left, 150000); assert.equal(r.items.reduce((s, i) => s + i.amount, 0), 250000);
  for (const bad of [0, -5, 'abc', 1e12]) await w.no(pay(bad), 400);
  await w.no(pay(10, { method: 'mada' }), 400, /طريقة الدفع/);
  await w.no(pay(10, { day: '2027-02-03' }), 400, /لسه/);
});

test('الدفع مقدم بينزّل مطالبات الشهور اللي جاية', async (t) => {
  const w = await use(t);
  await w.ok(w.c['سامي'].post('/api/fees/pay', { child_id: w.kid['ليلى'], amount: 6000, method: 'instapay', ahead: 2 }));
  const a = await account(w, 'سامي', 'ليلى');
  assert.deepEqual(a.invoices.map((i) => [i.month, i.state]), [['2027-03', 'paid'], ['2027-02', 'paid'], ['2027-01', 'paid']]);
  w.t = at('2027-02-01', '08:00'); await w.tick();
  assert.equal((await account(w, 'سامي', 'ليلى')).invoices.length, 3);
});

test('خصم الإخوات على التاني بس، ومعاه خصم الطفل نفسه', async (t) => {
  const w = await use(t);
  await w.child('عمر', 'النحل', { joined: '2027-01-05' }); await w.also('أبو ليلى', 'عمر');
  await w.ok(w.boss.post(`/api/fees/terms/${w.kid['عمر']}`, { plan_id: w.plan, disc_kind: 'pct', disc: 5, disc_why: 'ابن موظفة' }));
  w.t = at('2027-02-01', '08:00'); await w.tick();
  const net = async (k) => (await account(w, 'سامي', k)).invoices.find((i) => i.month === '2027-02');
  assert.equal((await net('ليلى')).net, 200000);
  const o = await net('عمر'); assert.equal(o.net, 170000); assert.equal(o.why, 'ابن موظفة + خصم الإخوات');
  assert.equal((await net('زين')).net, 200000);
});

test('تحويل ولي الأمر ما يتحسبش غير بعد التأكيد', async (t) => {
  const w = await use(t), p = w.c['أبو ليلى'], kid = w.kid['ليلى'];
  await w.no(p.post('/api/p/pay', { child_id: kid, amount: 2000, method: 'cash', ref: '1' }), 400, /الكاش/);
  await w.no(p.post('/api/p/pay', { child_id: kid, amount: 2000, method: 'instapay' }), 400, /رقم العملية/);
  await w.ok(p.post('/api/p/pay', { child_id: kid, amount: 2000, method: 'instapay', ref: 'A-77' }));
  await w.no(p.post('/api/p/pay', { child_id: kid, amount: 2000, method: 'instapay', ref: 'A-77' }), 409);
  assert.equal((await account(w, 'سامي', 'ليلى')).left, 200000);
  const { claims } = await w.ok(w.c['سامي'].get('/api/fees')); assert.equal(claims.length, 1);
  await w.no(p.post(`/api/fees/claims/${claims[0].id}`, { ok: 1 }), 403);
  await w.ok(w.c['سامي'].post(`/api/fees/claims/${claims[0].id}`, { ok: 1 }));
  await w.no(w.c['سامي'].post(`/api/fees/claims/${claims[0].id}`, { ok: 1 }), 409);
  assert.equal((await account(w, 'سامي', 'ليلى')).left, 0);
  assert.equal((await w.ok(p.get(`/api/fees/receipt/${claims[0].id}`))).no, 1);
  assert.ok((await w.notes('أبو ليلى')).some((x) => x.includes('اتأكد تحويل')));
  // الرفض لازم له سبب
  await w.ok(w.c['أبو زين'].post('/api/p/pay', { child_id: w.kid['زين'], amount: 500, method: 'bank', ref: 'B' }));
  const id = (await w.ok(w.c['سامي'].get('/api/fees'))).claims[0].id;
  await w.no(w.c['سامي'].post(`/api/fees/claims/${id}`, { ok: 0 }), 400, /السبب/);
  await w.ok(w.c['سامي'].post(`/api/fees/claims/${id}`, { ok: 0, why: 'ما وصلش' }));
  assert.equal((await account(w, 'سامي', 'زين')).left, 200000);
});

test('إلغاء الدفعة للمديرة بس، والمبلغ يرجع مستحق ورقم الإيصال ما يتكررش', async (t) => {
  const w = await use(t), pay = () => w.ok(w.c['سامي'].post('/api/fees/pay', { child_id: w.kid['ليلى'], amount: 2000, method: 'cash' }));
  const { id } = await pay();
  await w.no(w.c['سامي'].post(`/api/fees/void/${id}`, { why: 'غلط' }), 403);
  await w.no(w.boss.post(`/api/fees/void/${id}`, {}), 400, /سبب/);
  await w.ok(w.boss.post(`/api/fees/void/${id}`, { why: 'اتسجلت غلط' }));
  await w.no(w.boss.post(`/api/fees/void/${id}`, { why: 'تاني' }), 400);
  assert.equal((await account(w, 'سامي', 'ليلى')).left, 200000);
  const again = await pay(); assert.equal((await w.ok(w.c['سامي'].get(`/api/fees/receipt/${again.id}`))).no, 2);
  assert.ok((await w.ok(w.boss.get('/api/audit'))).list.some((x) => x.action === 'لغى دفعة'));
});

test('أرقام الكشف بتساوي مجموع كشوف الأطفال', async (t) => {
  const w = await use(t);
  await w.ok(w.c['سامي'].post('/api/fees/pay', { child_id: w.kid['ليلى'], amount: 750.5, method: 'cash' }));
  await w.ok(w.c['سامي'].post('/api/fees/invoice', { ids: [w.kid['ليلى'], w.kid['زين']], title: 'رحلة', amount: 150, due: '2027-01-20' }));
  const f = await w.ok(w.c['سامي'].get('/api/fees')), a = await account(w, 'سامي', 'ليلى'), z = await account(w, 'سامي', 'زين');
  assert.equal(f.kpi.expected, 430000); assert.equal(f.kpi.paid, 75050);
  assert.equal(f.kpi.due + f.kpi.late, a.left + z.left); assert.equal(f.kpi.paid + f.kpi.due + f.kpi.late, f.kpi.expected);
  assert.equal(f.rows.reduce((s, r) => s + r.left, 0), a.left + z.left);
});

test('التذكير مرة في اليوم، وللي ليه حق يشوف المصاريف بس', async (t) => {
  const w = await use(t); await w.parent('خالة ليلى', 'ليلى', { relation: 'aunt', sees_fees: 0 });
  const go = () => w.ok(w.c['سامي'].post('/api/fees/remind', { ids: [w.kid['ليلى']] }));
  assert.equal((await go()).sent, 1); assert.equal((await go()).sent, 0);
  assert.ok((await w.notes('أبو ليلى')).some((x) => x.includes('تذكير')));
  assert.ok(!(await w.notes('خالة ليلى')).some((x) => x.includes('تذكير')));
  await w.no(w.c['خالة ليلى'].get(`/api/p/fees/${w.kid['ليلى']}`), 403);
  assert.equal((await w.ok(w.c['خالة ليلى'].get(`/api/p/home/${w.kid['ليلى']}`))).fees, null);
});

test('تحويل أكبر من المستحق ما يتأكدش ويفضل مستني قرار', async (t) => {
  const w = await use(t); await w.ok(w.c['أبو ليلى'].post('/api/p/pay', { child_id: w.kid['ليلى'], amount: 5000, method: 'bank', ref: 'X' }));
  const { id } = (await w.ok(w.c['سامي'].get('/api/fees'))).claims[0];
  await w.no(w.c['سامي'].post(`/api/fees/claims/${id}`, { ok: 1 }), 400, /أكبر من المستحق/);
  assert.equal((await w.ok(w.c['سامي'].get('/api/fees'))).claims.length, 1); assert.equal((await account(w, 'سامي', 'ليلى')).left, 200000);
});
