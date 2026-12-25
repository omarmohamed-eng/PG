const test = require('node:test'), assert = require('node:assert/strict');
const { open } = require('../db'), { createApp } = require('../server'), seed = require('../seed'), U = require('../util');
const T = U.dayOf();
async function boot(o = {}) {
  const app = createApp(open(':memory:'), { signup: true, ...o }), s = await new Promise((r) => { const x = app.listen(0, () => r(x)); });
  const base = `http://127.0.0.1:${s.address().port}`;
  const client = () => { let ck = ''; const c = async (m, p, b) => { const r = await fetch(`${base}/api${p}`, { method: m, headers: { cookie: ck, ...(b !== undefined ? { 'content-type': 'application/json' } : {}) }, body: b !== undefined ? JSON.stringify(b) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) ck = sc.split(';')[0]; const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, b: j }; }; c.ok = async (...a) => { const r = await c(...a); assert.equal(r.s, 200, `${a[0]} ${a[1]}: ${JSON.stringify(r.b)}`); return r.b; }; return c; };
  return { app, client, close: () => s.close(), base };
}
async function quarry(x, n = 'أ') { const c = x.client(); await c.ok('POST', '/signup', { quarry: `محجر ${n}`, name: 'صاحب', login: `own${n}`, password: '12345678' }); c.boot = await c.ok('GET', '/boot'); c.mat = Object.fromEntries(c.boot.materials.map((m) => [m.name, m.id])); return c; }
const co = (x, n = 0) => x.app.K.q('SELECT * FROM companies ORDER BY id').all()[n];
const balanced = (x, c) => { const r = x.app.K.q('SELECT entry_id FROM lines WHERE company_id=? GROUP BY entry_id HAVING SUM(debit)<>SUM(credit)').all(c.id); assert.equal(r.length, 0); const b = x.app.R.balance(c, T); assert.equal(b.assets_total, b.other_total); };
const slip = (c, o) => ({ material_id: c.mat['رمل'], measure: 'scale', gross: 48250, tare: 16250, plate: 'ر ق ن 7315', pay: 'cash', ...o });

test('بون بالميزان: الكمية والسعر وحق الدولة والقيد', async () => {
  const x = await boot(), c = await quarry(x);
  const t = await c.ok('POST', '/tickets', slip(c));
  assert.equal(t.qty, 20); assert.equal(t.total, 250000); assert.equal(t.gov, 47500); assert.equal(t.no, 10001);
  const h = await c.ok('GET', '/home'); assert.equal(h.meter.net, 202500); assert.equal(h.cash.cash, 250000);
  const g = await c.ok('GET', '/gov'); assert.equal(g.owed.royalty, 32500); assert.equal(g.owed.community, 15000); assert.equal(g.quarters[0].royalty, 32500);
  balanced(x, co(x)); x.close();
});
test('التكعيب والطن والضريبة والنقل', async () => {
  const x = await boot(), c = await quarry(x);
  assert.equal((await c.ok('POST', '/tickets', slip(c, { measure: 'box', l: '٥', w: '2', h: '1.5' }))).qty, 15);
  const m = await c.ok('POST', '/materials', { name: 'جبس', unit: 'ton', price: 100, density: 1.25, vat: 14, gov_price: 50 });
  const t = await c.ok('POST', '/tickets', slip(c, { material_id: m.id, haul: 200 }));
  assert.equal(t.qty, 32); assert.equal(t.m3, 25.6); assert.equal(t.total, 320000 + 20000 + 47600); assert.equal(t.gov, Math.round(32 * 5000 * .19)); balanced(x, co(x)); x.close();
});
test('الآجل: الحد، والسماح، والقبض بالخصم، وأقدم دين الأول', async () => {
  const x = await boot(), c = await quarry(x), k = (await c.ok('POST', '/customers', { name: 'شركة', credit_limit: 3000, terms_days: 5, opening: 1000 })).id;
  assert.equal((await c('POST', '/tickets', slip(c, { pay: 'credit' }))).s, 400);
  assert.equal((await c('POST', '/tickets', slip(c, { pay: 'credit', customer_id: k }))).s, 409);
  await c.ok('POST', '/tickets', slip(c, { pay: 'credit', customer_id: k, override: true }));
  await c.ok('POST', '/vouchers', { kind: 'receipt', party_id: k, amount: 990, withheld: 10, method: 'bank' });
  const a = (await c.ok('GET', '/customers'))[0]; assert.equal(a.balance, 250000); assert.equal(a.overdue, 0);
  const d = await c.ok('GET', `/customers/${k}`); assert.equal(d.statement.close, 250000);
  assert.equal((await fetch(`${x.base}/api/p/statement/${a.token}`)).status, 200); await c.ok('POST', `/customers/${k}/link`, {}); assert.equal((await fetch(`${x.base}/api/p/statement/${a.token}`)).status, 404); balanced(x, co(x)); x.close();
});
test('إلغاء البون بيرجع كل حاجة ومرة واحدة بس', async () => {
  const x = await boot(), c = await quarry(x), t = await c.ok('POST', '/tickets', slip(c));
  assert.equal((await c('POST', `/tickets/${t.id}/void`, {})).s, 400);
  await c.ok('POST', `/tickets/${t.id}/void`, { reason: 'غلط' }); assert.equal((await c('POST', `/tickets/${t.id}/void`, { reason: 'تاني' })).s, 400);
  const h = await c.ok('GET', '/home'); assert.equal(h.meter.net, 0); assert.equal(h.cash.cash, 0); assert.equal(h.tickets.trips, 0); assert.equal(h.stock[0].stock, 0);
  assert.equal((await c.ok('GET', '/gov')).quarters[0].royalty, 0); balanced(x, co(x)); x.close();
});
test('البون المحفوظ من غير نت: من غير تكرار، والحد بيتعلّم عليه', async () => {
  const x = await boot(), c = await quarry(x), k = (await c.ok('POST', '/customers', { name: 'ش', credit_limit: 0 })).id, at = new Date(Date.now() - 60e3).toISOString();
  const b = slip(c, { uuid: 'u1', offline_at: at, pay: 'credit', customer_id: k }), a = await c.ok('POST', '/tickets', b), d = await c.ok('POST', '/tickets', b);
  assert.equal(a.id, d.id); assert.match(a.flags, /من غير نت/); assert.equal((await c('POST', '/tickets', slip(c, { offline_at: '2020-01-01T00:00:00Z' }))).s, 400); assert.ok((await c.ok('GET', '/home')).alerts.length); x.close();
});
test('الوزن الفاضي المختلف بيتنبه له وما بيغيرش المعتاد', async () => {
  const x = await boot(), c = await quarry(x); await c.ok('POST', '/tickets', slip(c));
  for (let i = 0; i < 2; i++) assert.match((await c.ok('POST', '/tickets', slip(c, { tare: 18000 }))).flags, /16250/); x.close();
});
test('السولار بمتوسط التكلفة، والمعدة، والإيجار على المورد', async () => {
  const x = await boot(), c = await quarry(x), s = (await c.ok('POST', '/suppliers', { name: 'مؤجر' })).id, e = (await c.ok('POST', '/equipment', { name: 'حفار', supplier_id: s, hour_rate: 1000, normal_lph: 20 })).id;
  assert.equal((await c('POST', '/logs', { equipment_id: e, hours: 5, liters: 100 })).s, 400);
  const p = await c.ok('POST', '/purchases', { account: '1400', liters: 100, amount: 2000 }); await c.ok('POST', '/purchases', { account: '1400', liters: 100, amount: 3000, supplier_id: s, paid: 0 });
  const l = await c.ok('POST', '/logs', { equipment_id: e, hours: 2, liters: 60 }); assert.equal(l.fuel_cost, 150000); assert.equal(l.rent_cost, 200000);
  await c.ok('POST', '/logs', { equipment_id: e, hours: 5, liters: 140 }); assert.equal((await c.ok('GET', '/equipment')).value, 0);
  assert.equal((await c('POST', `/purchases/${p.id}/void`, { reason: 'x' })).s, 400);
  assert.ok((await c.ok('GET', '/home')).alerts.some((a) => a.icon === 'fuel')); balanced(x, co(x)); x.close();
});
test('الحضور والتعديل والسلفة', async () => {
  const x = await boot(), c = await quarry(x), w = (await c.ok('POST', '/workers', { name: 'ع', day_rate: 500 })).id, b = async () => (await c.ok('GET', '/workers')).rows[0].balance;
  await c.ok('POST', '/attendance', { rows: [{ worker_id: w, part: 1, extra: 50 }] }); assert.equal(await b(), 55000); await c.ok('POST', '/attendance', { rows: [{ worker_id: w, part: 0.5 }] }); assert.equal(await b(), 25000);
  await c.ok('POST', '/vouchers', { kind: 'worker', party_id: w, amount: 400, method: 'cash' }); assert.equal(await b(), -15000); balanced(x, co(x)); x.close();
});
test('الجرد والخزنة والقفل والقيد اليدوي', async () => {
  const x = await boot(), c = await quarry(x), y = U.addDays(T, -1);
  const neg = await c.ok('POST', '/vouchers', { kind: 'draw', amount: 5, method: 'cash' }); assert.ok((await c.ok('GET', '/home')).alerts.some((a) => a.icon === 'wallet')); await c.ok('POST', `/vouchers/${neg.id}/void`, { reason: 'x' });
  await c.ok('POST', '/vouchers', { kind: 'capital', amount: 1000, method: 'cash' }); assert.equal((await c.ok('POST', '/cash/close', { counted: 990 })).diff, -1000);
  await c.ok('POST', '/stock', { kind: 'production', material_id: c.mat['رمل'], m3: 100 }); assert.equal((await c.ok('POST', '/stock', { kind: 'count', material_id: c.mat['رمل'], m3: 90 })).m3, -10);
  assert.equal((await c('POST', '/journal', { memo: 'x', lines: [{ account: '1100', debit: 5 }, { account: '3100', credit: 4 }] })).s, 400); assert.equal((await c('POST', '/journal', { memo: 'x', lines: [{ account: '1200', debit: 5 }, { account: '3100', credit: 5 }] })).s, 400);
  const v = await c.ok('POST', '/vouchers', { kind: 'draw', amount: 10, method: 'cash', day: y }); await c.ok('POST', '/lock', { day: y }); assert.equal((await c('POST', '/vouchers', { kind: 'draw', amount: 10, method: 'cash', day: y })).s, 400);
  await c.ok('POST', `/vouchers/${v.id}/void`, { reason: 'x' }); assert.equal(x.app.K.q("SELECT day FROM entries WHERE reverses IS NOT NULL").get().day, T);
  assert.equal((await c('POST', '/vouchers', { kind: 'draw', amount: 10, method: 'cash', day: U.addDays(T, 1) })).s, 400); balanced(x, co(x)); x.close();
});
test('الحارس والعربية من غير بون، والعربية ما تعديش ببون مستعمل', async () => {
  const x = await boot(), c = await quarry(x); const t = await c.ok('POST', '/tickets', slip(c));
  assert.equal((await c.ok('POST', '/exits', { plate: 'ر ق ن ٧٣١٥' })).ticket, t.no); assert.equal((await c('POST', '/exits', { plate: 'رقن7315' })).s, 400);
  assert.equal((await c.ok('POST', '/exits', { plate: 'أ ب ج 1' })).ticket, null); assert.ok((await c.ok('GET', '/home')).alerts.some((a) => a.icon === 'truck')); x.close();
});
test('إيجار الأرض بيتوزع على السنة بالقرش', async () => {
  const x = await boot(), c = await quarry(x), k = co(x); await c.ok('PUT', '/settings', { area_m2: 5000, rent_per_m2: 7 });
  x.app.K.q('UPDATE companies SET rent_posted=? WHERE id=?').run(U.addDays(T, -10), k.id); await c.ok('GET', '/home'); const v = -x.app.K.sum(k, '2220'); assert.ok(Math.abs(v - 5000 * 700 * 10 / 365) <= 2); await c.ok('GET', '/home'); assert.equal(-x.app.K.sum(k, '2220'), v); x.close();
});
test('الصلاحيات وعزل الشركات', async () => {
  const x = await boot(), a = await quarry(x, 'أ'), b = await quarry(x, 'ب'), t = await a.ok('POST', '/tickets', slip(a)), k = (await a.ok('POST', '/customers', { name: 'سري' })).id;
  for (const [m, p, d] of [['GET', `/tickets/${t.id}`], ['GET', `/customers/${k}`], ['POST', `/tickets/${t.id}/void`, { reason: 'x' }], ['POST', '/tickets', slip(b, { material_id: a.mat['رمل'] })], ['POST', '/vouchers', { kind: 'receipt', party_id: k, amount: 5, method: 'cash' }], ['PUT', `/customers/${k}`, { name: 'x' }]]) assert.equal((await b(m, p, d)).s, 404, p);
  for (const role of ['accountant', 'gate', 'guard', 'supervisor']) await a.ok('POST', '/users', { name: role, login: role, password: '12345678', role });
  const as = async (r) => { const c = x.client(); await c.ok('POST', '/login', { login: r, password: '12345678' }); c.mat = a.mat; return c; }, g = await as('gate'), d = await as('guard'), s = await as('supervisor'), ac = await as('accountant');
  for (const p of ['/home', '/customers', '/cash', '/gov', '/journal', '/report/pnl', '/equipment', '/materials']) assert.equal((await g('GET', p)).s, 403, p);
  assert.equal((await g.ok('GET', '/boot')).company.settings.royalty_pct, undefined); const q = await g.ok('POST', '/tickets', slip(g)); assert.equal(q.gov, undefined); assert.equal((await g('POST', `/tickets/${q.id}/void`, { reason: 'x' })).s, 403); assert.equal((await g('POST', '/tickets', slip(g, { price: 1 }))).s, 400);
  assert.equal((await d('GET', '/tickets')).s, 403); await d.ok('GET', '/exits'); assert.equal((await s('GET', '/home')).s, 403); assert.equal((await s('POST', '/stock', { kind: 'count', material_id: a.mat['رمل'], m3: 1 })).s, 403); assert.equal((await ac('PUT', '/settings', {})).s, 403); assert.equal((await ac('GET', '/users')).s, 403); assert.equal((await x.client()('GET', '/home')).s, 401); x.close();
});
test('التقارير والإكسل، ومفيش معادلات بتتنفذ', async () => {
  const x = await boot(), c = await quarry(x); await c.ok('POST', '/tickets', slip(c, { buyer: '=1+1' }));
  for (const r of ['pnl', 'materials', 'quantities', 'aging', 'equipment', 'customers', 'trial', 'balance', 'tickets']) { await c.ok('GET', `/report/${r}`); await c.ok('GET', `/report/${r}?csv=1`); }
  assert.match(await c.ok('GET', '/report/tickets?csv=1'), /'=1\+1/); assert.equal((await c('GET', '/report/constructor')).s, 404); x.close();
});
test('البيانات التجريبية متوازنة وبترجع لأولها', async () => {
  const x = await boot({ demo: true, signup: false }), k = seed(x.app.K); balanced(x, k); const h = x.app.R.home(k, T, T); assert.equal(h.tickets.trips, 51); assert.equal(h.tickets.total, 20550000); assert.equal(h.stock.find((s) => s.name === 'رمل').stock, 8400);
  const m = x.app.R.materials(k, U.addDays(T, -29), T), p = x.app.R.pnl(k, U.addDays(T, -29), T); assert.ok(Math.abs(m.reduce((s, r) => s + r.net, 0) - p.net) < 10); assert.equal(seed(x.app.K).id, k.id); seed(x.app.K, { force: true }); assert.equal(x.app.K.q('SELECT COUNT(*) n FROM companies').get().n, 1);
  const c = x.client(); await c.ok('POST', '/demo-login', { role: 'owner' }); assert.equal((await c('POST', '/users', {})).s, 400); assert.equal((await c('POST', '/signup', {})).s, 403); x.close();
});
const C = require('../countries'), QR = require('qrcode');
const saudi = async (x) => { const c = x.client(); await c.ok('POST', '/signup', { quarry: 'محجر الرياض', name: 'صاحب', login: 'sa1', password: '12345678', country: 'SA' }); c.boot = await c.ok('GET', '/boot'); c.mat = Object.fromEntries(c.boot.materials.map((m) => [m.name, m.id])); return c; };
test('السعودية: مقابل مالي للطن، ضريبة 15%، والحد الأدنى للرخصة', async () => {
  const x = await boot(), c = await saudi(x); assert.equal(c.boot.company.country, 'SA'); assert.ok(c.boot.ores.length === 13);
  const t = await c.ok('POST', '/tickets', slip(c)); assert.equal(t.amount, 70000); assert.equal(t.vat, 10500); assert.equal(t.total, 80500); assert.equal(t.gov, 32 * 53);
  assert.equal((await c('PUT', '/settings', { vat_no: '123' })).s, 400);
  await c.ok('PUT', '/settings', { vat_no: '300000000000003', ore: 'sand', area_m2: 250001, rent_year: 3650 });
  const g = await c.ok('GET', '/gov'); assert.equal(g.min.tons, 195000); assert.equal(g.min.fee, 10335000); assert.equal(g.quarters[0].gap, 10335000 - 1696); assert.equal(g.owed.vat, 10500); assert.equal(g.quarters[0].from.slice(5), '01-01');
  assert.equal((await c('POST', '/gov/topup', { year: T.slice(0, 4) })).s, 400);
  await c.ok('PUT', '/settings', { area_m2: 2e6 }); assert.equal((await c.ok('GET', '/gov')).min, null); await c.ok('PUT', '/settings', { min_tons: 1000 }); assert.equal((await c.ok('GET', '/gov')).min.tons, 1000);
  const v = await c.ok('GET', '/report/vat'); assert.equal(v.rows[0].c[2], 10500);
  await c.ok('POST', '/vouchers', { kind: 'gov', target: 'vat', amount: 105, method: 'bank' }); assert.equal((await c.ok('GET', '/gov')).owed.vat, 0);
  assert.ok((await c.ok('GET', `/tickets/${t.id}`)).tax_qr); assert.equal((await c('POST', '/customers', { name: 'ش', tax_no: '12' })).s, 400); balanced(x, co(x)); x.close();
});
test('السعودية: فرق الحد الأدنى بيتسجل مرة واحدة بعد نهاية السنة', async () => {
  const x = await boot(), c = await saudi(x), k = co(x), y = String(Number(T.slice(0, 4)) - 1); await c.ok('PUT', '/settings', { ore: 'sand', area_m2: 1000 });
  C.within('SA', () => x.app.K.addTicket(k, { id: 1, role: 'owner' }, slip(c), { at: `${y}-06-01T09:00:00Z` }));
  await c.ok('POST', '/gov/topup', { year: y }); assert.equal((await c('POST', '/gov/topup', { year: y })).s, 400); const q = (await c.ok('GET', '/gov')).quarters[1]; assert.equal(q.royalty + q.topped, 6890000); balanced(x, k); x.close();
});
test('كود الفاتورة السعودية TLV', () => {
  const b = Buffer.from(C.zatcaQr({ seller: 'محجر', vat_no: '300000000000003', at: '2026-01-02T03:04:05.678Z', total: 80500, vat: 10500 }), 'base64'), o = []; for (let i = 0; i < b.length;) { o.push([b[i], b.subarray(i + 2, i + 2 + b[i + 1]).toString()]); i += 2 + b[i + 1]; }
  assert.deepEqual(o, [[1, 'محجر'], [2, '300000000000003'], [3, '2026-01-02T03:04:05Z'], [4, '805.00'], [5, '105.00']]); assert.ok(QR);
});
test('التوقيت والمصطلحات حسب الدولة، ومصر زي ما هي', async () => {
  const at = '2026-12-25T21:30:00Z'; assert.equal(C.within('EG', () => U.dayOf(at)), '2026-12-25'); assert.equal(C.within('SA', () => U.dayOf(at)), '2026-12-26');
  const x = await boot(), a = await quarry(x), s = await saudi(x); assert.equal((await a('POST', '/tickets', slip(a, { plate: '' }))).b.error, 'اكتب نمرة العربية'); assert.equal((await s('POST', '/tickets', slip(s, { plate: '' }))).b.error, 'اكتب رقم اللوحة');
  const src = await (await fetch(`${x.base}/sa/pages.js`)).text(); assert.ok(!src.includes('جنيه')); assert.ok((await (await fetch(`${x.base}/pages.js`)).text()).includes('جنيه')); x.close();
});
test('قاعدة بيانات من أول نسخة بتتحدث من غير ما تضيع', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'q-')), 'q.db'), d = open(f);
  d.exec("INSERT INTO companies (name,created_at) VALUES ('قديم','2026-01-01')"); d.exec('ALTER TABLE companies DROP COLUMN country; ALTER TABLE customers DROP COLUMN address'); d.close(); const e = open(f); assert.equal(e.prepare('SELECT country FROM companies').get().country, 'EG'); e.close();
});
test('البيانات التجريبية للدولتين جنب بعض', async () => {
  const x = await boot({ demo: true, signup: false }); seed(x.app.K); seed(x.app.K, { country: 'SA' }); const k = x.app.K.q("SELECT * FROM companies WHERE country='SA'").get(); balanced(x, k); assert.equal(x.app.K.q('SELECT COUNT(*) n FROM companies').get().n, 2);
  const c = x.client(); await c.ok('POST', '/demo-login', { role: 'owner', country: 'SA' }); assert.equal((await c.ok('GET', '/boot')).company.country, 'SA'); x.close();
});
