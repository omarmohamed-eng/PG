import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../public/calc.js';

const today = '2026-12-24';
const rates = { gold: { usdOz: 4000 }, fx: { rates: { USD: 1, EGP: 50, SAR: 3.75 } } };
const st = (...r) => ({ v: 1, recs: Object.fromEntries(r.map((x, i) => [x.id ||= `r${i}`, { u: 1, ...x }])) });
const M = { u: 'month', n: 1 };

test('التجديد يوم 31 بيرجع 31 بعد فبراير', () => {
  assert.equal(C.advance('2027-01-31', M, 31), '2027-02-28');
  assert.equal(C.advance('2027-02-28', M, 31), '2027-03-31');
  assert.equal(C.advance('2028-02-29', { u: 'year', n: 1 }, 29), '2029-02-28');
  assert.equal(C.advance('2026-12-24', { u: 'once' }), null);
});
test('الأقساط بتقف بعد آخر قسط', () => {
  assert.deepEqual(C.occurrences({ next: '2026-12-25', cyc: M, ad: 25, left: 2 }, today, '2027-12-31'), ['2026-12-25', '2027-01-25']);
});
test('الشهر بيبدأ من يوم القبض', () => {
  assert.deepEqual(C.period('2026-12-24', 27), { from: '2026-11-27', to: '2026-12-26' });
  assert.deepEqual(C.period('2026-12-24', 1), { from: '2026-12-01', to: '2026-12-31' });
});
test('الفاضل = الدخل - المصروف - الادخار - اللي لسه هيتسحب والمتأخر', () => {
  const v = C.view(st(
    { t: 'inc', monthly: true, d: '2026-01-01', amt: 45000, cur: 'EGP' },
    { t: 'exp', d: '2026-12-05', amt: 10000, cur: 'EGP', cat: 'food' },
    { t: 'exp', d: '2026-12-05', amt: 10, cur: 'USD', cat: 'sub', fx: 48, fxb: 'EGP' },
    { t: 'exp', d: '2026-11-30', amt: 999, cur: 'EGP', cat: 'food' },
    { t: 'ren', kind: 'sub', name: 'N', next: '2026-12-25', cyc: M, amt: 20, cur: 'USD' },
    { t: 'ren', kind: 'bill', name: 'late', next: '2026-12-20', cyc: M, amt: 500, cur: 'EGP' },
    { t: 'ren', kind: 'sub', name: 'paused', next: '2026-12-26', cyc: M, amt: 700, cur: 'EGP', paused: true },
    { t: 'ren', kind: 'bill', name: 'next month', next: '2027-01-01', cyc: M, amt: 12000, cur: 'EGP' },
    { t: 'goal', id: 'g', target: 100, cur: 'USD' }, { t: 'dep', goal: 'g', amt: 100, d: '2026-12-02' }, { t: 'dep', goal: 'g', amt: 900, d: '2026-12-02', pre: true },
  ), rates, today);
  assert.equal(v.now.spent, 10480); assert.equal(v.reserved, 1500); assert.equal(v.now.saved, 5000);
  assert.equal(v.remaining, 45000 - 10480 - 1500 - 5000);
  assert.equal(v.daysLeft, 8); assert.equal(v.subsMonthly, 1000);
});
test('الدهب بالعيار وسعر المحل والمكسب', () => {
  const v = C.view(st({ t: 'gold', k: 21, g: 10, cost: 50000, cur: 'EGP' }, { t: 'settings', id: 'settings', adj: 1.02 }), rates, today);
  const want = 4000 / C.OZ * 21 / 24 * 50 * 10 * 1.02;
  assert.ok(Math.abs(v.goldValue - want) < 0.01); assert.ok(Math.abs(v.goldProfit - (want - 50000)) < 0.01);
});
test('عملة مالهاش سعر بتتبلّغ مش بتتحسب غلط في السكوت', () => {
  const v = C.view(st({ t: 'cash', amt: 5, cur: 'XYZ' }), rates, today);
  assert.deepEqual(v.missing, ['XYZ']); assert.equal(v.net, 0);
});
test('التارجت: كفاية، ناقص، ومفيش فايض', () => {
  const p = (o) => C.plan({ target: 120000, saved: 0, today, surplus: 10000, by: '2027-12-24', ...o });
  assert.equal(p({ surplus: 11000 }).status, 'ok');
  const s = p({ surplus: 5000 }); assert.equal(s.status, 'short'); assert.ok(Math.abs(s.gap - 5000) < 20); assert.equal(s.eta, '2028-12-24');
  assert.equal(p({ surplus: -1 }).status, 'stuck'); assert.equal(p({ saved: 120000 }).status, 'done');
  assert.equal(p({ by: null }).status, 'open'); assert.equal(p({ by: '2026-01-01' }).status, 'late');
});
test('تارجت على كل اللي معايا بيحسب الدهب والعملات والديون', () => {
  const v = C.view(st({ t: 'cash', amt: 100, cur: 'USD' }, { t: 'debt', dir: 'me', amt: 1000, paid: 400, cur: 'EGP' }, { t: 'debt', dir: 'them', amt: 200, cur: 'EGP' }, { t: 'goal', target: 9200, cur: 'EGP', src: 'all' }), rates, today);
  assert.equal(v.net, 4600); assert.equal(v.goals[0].pct, 0.5);
});
test('الدمج بين جهازين', () => {
  const a = { recs: { x: { u: 1, n: 'a' }, y: { u: 5, del: 1 } } }, b = { recs: { x: { u: 2, n: 'b' }, y: { u: 4, n: 'old' }, z: { u: 1 } } };
  assert.deepEqual(C.merge(a, b), C.merge(b, a)); assert.equal(C.merge(a, b).recs.x.n, 'b'); assert.equal(C.merge(a, b).recs.y.del, 1); assert.ok(C.merge(a, b).recs.z);
});
test('فهم الكلام', () => {
  const p = (t) => { const r = C.parseSpeech(t, 'EGP', today); return [r.type, r.amt, r.cur, r.cat, r.note, r.d]; };
  assert.deepEqual(p('دفعت 350 جنيه أوبر'), ['exp', 350, 'EGP', 'transport', 'أوبر', today]);
  assert.deepEqual(p('صرفت ٢٠ دولار على اشتراك شات امبارح'), ['exp', 20, 'USD', 'sub', 'اشتراك شات', '2026-12-23']);
  assert.deepEqual(p('دفعت تلتمية وخمسين جنيه في الصيدلية').slice(0, 4), ['exp', 350, 'EGP', 'health']);
  assert.deepEqual(p('قبضت 45 ألف جنيه').slice(0, 3), ['inc', 45000, 'EGP']);
  assert.deepEqual(p('اشتريت هدوم بـ 1,250').slice(0, 4), ['exp', 1250, 'EGP', 'shopping']);
  assert.equal(p('دفعت ألف وخمسمية غدا')[1], 1500); assert.equal(p('دفعت خمس تلاف')[1], 5000); assert.equal(p('ألفين ونص بنزين')[1], 2500);
  assert.deepEqual(p('paid 12.5 usd coffee').slice(0, 4), ['exp', 12.5, 'USD', 'food']);
  assert.equal(p('دفعت حاجة')[1], null);
});
test('ملف التقويم', () => {
  const s = C.calendar([{ id: 'a', name: 'إيجار, شقة', next: '2027-01-31', cyc: M, ad: 31, rem: [0, 1, 3] }], (r) => r.name, '20261224T000000Z');
  assert.match(s, /RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=28,29,30,31;BYSETPOS=-1/); assert.match(s, /SUMMARY:إيجار\\, شقة/);
  assert.match(s, /TRIGGER:PT10H/); assert.match(s, /TRIGGER:-PT14H/); assert.match(s, /TRIGGER:-P2DT14H/);
  for (const l of s.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75);
});
test('الزكاة: تحت النصاب صفر وفوقه 2.5%', () => {
  const z = (amt) => C.zakat(C.view(st({ t: 'cash', amt, cur: 'USD' }), rates, today), rates);
  assert.equal(z(5000).due, 0); assert.equal(z(20000).due, 25000);
});

test('بونص: دخل مش مصروف', () => {
  const p = (t) => C.parseSpeech(t, 'EGP', '2026-12-25');
  for (const t of ['قبضت بونص 5000', 'بونص 5000 جنيه', 'جالي مكافأة 5000', 'got a bonus 5000']) { const r = p(t); assert.equal(r.type, 'inc', t); assert.equal(r.amt, 5000, t); assert.ok(r.bonus, t); }
  assert.equal(p('دفعت 300 بونص للعامل').type, 'exp');
  assert.ok(!p('قبضت المرتب 20000').bonus);
});

test('مصر والسعودية: عملة البلد والكلام بلهجتها', () => {
  assert.equal(C.homeCur('Africa/Cairo'), 'EGP'); assert.equal(C.homeCur('Asia/Riyadh'), 'SAR');
  const p = (t, base = 'SAR') => { const r = C.parseSpeech(t, base, '2026-12-25'); return [r.type, r.amt, r.cur, r.cat, r.d]; };
  assert.deepEqual(p('دفعت 200 ريال كهرباء أمس'), ['exp', 200, 'SAR', 'home', '2026-12-24']);
  assert.deepEqual(p('شريت كبسة بثلاثمئة'), ['exp', 300, 'SAR', 'food', '2026-12-25']);
  assert.deepEqual(p('سددت فاتورة الجوال ثلاثمئة ريال'), ['exp', 300, 'SAR', 'phone', '2026-12-25']);
  assert.deepEqual(p('استلمت الراتب 9000').slice(0, 3), ['inc', 9000, 'SAR']);
  assert.deepEqual(p('صرفت 50 جنيه مصري قهوة').slice(0, 4), ['exp', 50, 'EGP', 'food']);
  assert.equal(p('دفعت 50 ريال قهوة', 'QAR')[2], 'QAR');
  assert.equal(p('دفعت 50 ريال سعودي قهوة', 'QAR')[2], 'SAR');
  assert.equal(p('دفعت 50 ريال قهوة', 'EGP')[2], 'SAR');
});
