'use strict';
const test = require('node:test'), assert = require('node:assert');
const U = require('../lib/util'), { open } = require('../db'), makeCore = require('../lib/core');

const NOW = new Date('2026-12-27T08:00:00Z'); // Sunday, 10:00 in Cairo
function setup(t, opts) {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = open(':memory:'), core = makeCore(db, opts), created_at = core.now();
  const u = (name, o = {}) => db.get('SELECT * FROM users WHERE id=?', db.insert('users', { name, email: name + '@x.co', role: 'admin', created_at, ...o }));
  return { db, core, omar: u('Omar', { daily: 3 }), sara: u('Sara', { daily: 3 }) };
}
const row = (n, o = {}) => ({ 'الشركة': 'Shop ' + n, 'الدولة': 'السعودية', 'تليفون': '+96655000000' + n, 'الترشيح': 'مناسب', 'الموقع': `shop${n}.sa`, ...o });
const co = (db, id) => db.get('SELECT * FROM companies WHERE id=?', id);
const tasks = (db, id) => db.all('SELECT * FROM tasks WHERE company_id=? AND done_at IS NULL ORDER BY due', id);

test('import merges the same company and keeps what the team wrote', (t) => {
  const { db, core } = setup(t);
  assert.deepEqual(core.importRows([row(1), row(2), { x: '1' }]), { rows: 3, added: 2, merged: 0, skipped: 1 });
  db.update('companies', 1, { notes: 'mine', status: 'interested', pitch: 'edited' });
  const r = core.importRows([row(1, { 'نعرض عليهم إيه': 'new', 'إيميل': 'a@shop1.sa', 'حالة التواصل': 'لم يتم' })]);
  assert.equal(r.merged, 1); const c = co(db, 1);
  assert.equal(c.pitch, 'edited'); assert.equal(c.notes, 'mine'); assert.equal(c.status, 'interested'); assert.equal(c.email, 'a@shop1.sa');
});
test('list ids match a renamed company, and two ids stay apart on a shared phone', (t) => {
  const { db, core } = setup(t);
  core.importRows([{ name: 'Noor Trading', country: 'قطر', phones: '+97440001111', source_id: 'dt-1' }]);
  const r = core.importRows([{ name: 'Al Noor Group', country: 'قطر', source_id: 'dt-1', 'الفروع المرصودة': '4', 'السوشيال': 'https://www.facebook.com/1', 'نبدأ بيهم': 'نعم' }, { name: 'Noor Bakery', country: 'قطر', phones: '+97440001111', source_id: 'dt-2' }]);
  assert.deepEqual([r.added, r.merged], [1, 1]);
  const c = db.get("SELECT * FROM companies WHERE source_id='dt-1'");
  assert.deepEqual([c.name, c.branches, c.social, c.tier], ['Noor Trading', 4, 'https://www.facebook.com/1', 1]);
});

test('a corrected list changes only what the team left alone', (t) => {
  const { db, core } = setup(t), old = row(1, { id: 'dt-1', 'إيميل': 'a@shop1.sa' }), fix = { ...old, 'الموقع': '', 'إيميل': '', 'أداة على الموقع': 'Klaviyo', 'الترشيح': 'احتياطي' };
  core.importRows([old, row(2, { id: 'dt-2', 'إيميل': 'a@shop2.sa' })]);
  db.update('companies', 2, { email: 'boss@shop2.sa', status: 'interested' });
  const r = core.refreshRows([{ id: 'dt-1', old, new: fix }, { id: 'dt-2', customer: true, old: row(2, { 'إيميل': 'a@shop2.sa' }), new: row(2) }, { id: 'dt-9', old, new: fix }]);
  assert.deepEqual(r, { rows: 3, changed: 1, missing: 1, kept: 1 });
  const c = co(db, 1); assert.deepEqual([c.domain, c.email, c.tool, c.tier], ['', '', 'Klaviyo', 4]);
  assert.deepEqual([co(db, 2).email, co(db, 2).status], ['boss@shop2.sa', 'interested']);
});
test('a shared phone alone never merges two companies', (t) => {
  const { core } = setup(t);
  const r = core.importRows([row(1, { 'الشركة': 'Blue Cafe' }), row(1, { 'الشركة': 'Red Optics', 'الموقع': 'red.sa' }), row(1, { 'الشركة': 'Blue Roastery', 'الموقع': '' })]);
  assert.equal(r.added, 2); assert.equal(r.merged, 1);
});
test('team columns from the Excel file are carried in', (t) => {
  const { db, core, omar } = setup(t);
  core.importRows([row(1, { 'حالة التواصل': 'مهتم', 'المسؤول': 'omar', 'تاريخ آخر تواصل': '2026-12-20' }), row(2, { 'حالة التواصل': 'غير مهتم' })]);
  assert.equal(co(db, 1).status, 'interested'); assert.equal(co(db, 1).owner_id, omar.id); assert.equal(co(db, 1).last_contact.slice(0, 10), '2026-12-20'); assert.equal(co(db, 2).status, 'rejected');
});
test('two people never get the same company, and the list is stable', (t) => {
  const { db, core, omar, sara } = setup(t);
  core.importRows([1, 2, 3, 4, 5, 6, 7].map((n) => row(n)));
  const a = core.buildQueue(omar), b = core.buildQueue(sara), ids = [...a, ...b].map((x) => x.id);
  assert.equal(a.length, 3); assert.equal(b.length, 3); assert.equal(new Set(ids).size, 6);
  assert.deepEqual(core.buildQueue(omar).map((x) => x.id), a.map((x) => x.id));
  assert.equal(a[0].slot, '10:00'); assert.equal(core.buildQueue(omar, { more: 5 }).length, 4);
  assert.equal(db.get('SELECT COUNT(*) n FROM companies WHERE owner_id IS NULL').n, 0);
});
test('the list skips countries on their weekend and numbers that cannot be dialled', (t) => {
  const { core, omar } = setup(t); // Sunday: the Emirates are off, Saudi works
  core.importRows([row(1, { 'الدولة': 'الإمارات' }), row(2), row(3, { 'تليفون': '+9668001234567' }), row(4, { 'تليفون': '' })]);
  assert.deepEqual(core.buildQueue(omar).map((x) => x.name), ['Shop 2']);
});
test('no answer retries at growing gaps, then rests', (t) => {
  const { db, core, omar } = setup(t); core.importRows([row(1)]); core.buildQueue(omar);
  const days = [];
  for (let i = 0; i < 4; i++) { core.log(omar, 1, { type: 'call', outcome: 'no_answer' }); const x = tasks(db, 1); assert.equal(x.length, 1); days.push(U.day(new Date(x[0].due))); t.mock.timers.setTime(new Date(x[0].due).getTime() + 1000); }
  assert.equal(days[0], '2026-12-27'); assert.equal(days[1], '2026-12-29'); assert.ok(days.every((d) => !U.isOff(d, 'السعودية')));
  assert.equal(co(db, 1).status, 'resting');
});
test('a same-day retry comes back to the open part of the list', (t) => {
  const { db, core, omar } = setup(t); core.importRows([row(1)]); core.buildQueue(omar);
  core.log(omar, 1, { type: 'call', outcome: 'no_answer' }); assert.equal(core.buildQueue(omar)[0].done, null); assert.equal(core.buildQueue(omar)[0].slot, '13:00');
  core.log(omar, 1, { type: 'call', outcome: 'interested' }); assert.equal(core.buildQueue(omar)[0].done, 'interested');
  assert.equal(tasks(db, 1).length, 1);
});
test('a meeting opens one deal, stops the sequence and sets the task', (t) => {
  const { db, core, omar } = setup(t); core.importRows([row(1)]); core.enrol(1, 1, omar.id);
  assert.equal(tasks(db, 1).length, 1);
  assert.throws(() => core.log(omar, 1, { type: 'call', outcome: 'meeting', date: '2026-12-01', time: '10:00' }), /عدى/);
  core.log(omar, 1, { type: 'call', outcome: 'interested', value: 500 }); core.log(omar, 1, { type: 'call', outcome: 'meeting', date: '2026-12-29', time: '12:00' });
  assert.equal(db.get("SELECT COUNT(*) n FROM enrolments WHERE status='active'").n, 0);
  const d = db.all('SELECT * FROM deals'); assert.equal(d.length, 1); assert.equal(d[0].value, 500); assert.equal(d[0].stage_id, 2);
  const x = tasks(db, 1).find((y) => y.kind === 'meeting'); assert.equal(x.due, '2026-12-29T10:00:00.000Z');
});
test('do not contact clears every task and blocks contact', (t) => {
  const { db, core, omar } = setup(t); core.importRows([row(1)]); core.enrol(1, 1, omar.id);
  core.log(omar, 1, { type: 'call', outcome: 'not_fit', reason: 'طلبوا محدش يكلمهم' });
  assert.equal(co(db, 1).status, 'dnc'); assert.equal(tasks(db, 1).length, 0);
  assert.throws(() => core.log(omar, 1, { type: 'whatsapp' }), /محدش يكلمها/); assert.equal(core.enrol(1, 1, omar.id), false);
});
test('a wrong number moves to the next one, then to email', (t) => {
  const { db, core, omar } = setup(t); core.importRows([row(1, { 'تليفون': '+966550000001 / +966112345678', 'إيميل': 'a@shop1.sa' })]);
  assert.equal(core.log(omar, 1, { type: 'call', outcome: 'wrong_number' }).left, 1); assert.deepEqual(core.goodPhones(co(db, 1)), ['+966112345678']);
  core.log(omar, 1, { type: 'call', outcome: 'wrong_number' }); assert.equal(tasks(db, 1)[0].kind, 'email');
});
test('a sequence opens its next step when the current one is done', (t) => {
  const { db, core, omar } = setup(t); core.importRows([row(1)]); core.enrol(1, 1, omar.id);
  core.log(omar, 1, { type: 'call', outcome: 'no_answer' });
  const x = tasks(db, 1); assert.equal(x.length, 1); assert.equal(x[0].kind, 'whatsapp'); assert.equal(U.day(new Date(x[0].due)), '2026-12-28');
});
test('quote totals, first view and acceptance win the deal', (t) => {
  const { db, core, omar } = setup(t); core.importRows([row(1)]);
  const id = core.saveQuote(omar, { company_id: 1, items: [{ name: 'A', qty: 3, price: 100.1 }], discount: 10, vat: 15 }), q = () => db.get('SELECT * FROM quotes WHERE id=?', id);
  assert.deepEqual(core.totals(q()), { sub: 300.3, disc: 30.03, vat: 40.54, total: 310.81 });
  core.viewQuote(q()); core.viewQuote(q()); assert.equal(q().views, 1); assert.equal(tasks(db, 1).length, 1);
  core.acceptQuote(q(), 'Mona'); assert.equal(co(db, 1).status, 'customer'); assert.equal(db.get('SELECT s.kind FROM deals d JOIN stages s ON s.id=d.stage_id').kind, 'won');
  assert.throws(() => core.acceptQuote(q(), 'Mona')); assert.throws(() => core.saveQuote(omar, { id, items: [{ name: 'x', qty: 1, price: 1 }] }));
  t.mock.timers.setTime(Date.parse('2027-03-01')); const id2 = core.saveQuote(omar, { company_id: 1, items: [{ name: 'A', qty: 1, price: 1 }], valid_until: '2027-02-01' });
  assert.throws(() => core.acceptQuote(db.get('SELECT * FROM quotes WHERE id=?', id2), 'Mona'), /انتهى/);
});
test('a stuck deal is flagged once per stage, and rules that bounce a deal stop', (t) => {
  const { db, core, omar } = setup(t); core.importRows([row(1)]); const id = core.addDeal(omar, { company_id: 1, value: 10 });
  t.mock.timers.setTime(NOW.getTime() + 8 * 864e5); core.tick(); core.tick(); assert.equal(tasks(db, 1).length, 1);
  const rule = (a, b) => db.insert('rules', { name: 'r', trigger: 'stage_changed', cond: JSON.stringify({ stage: a }), action: JSON.stringify({ type: 'stage', stage: b }) }); rule(2, 3); rule(3, 2);
  core.moveDeal(omar, id, 2); assert.ok(db.get('SELECT COUNT(*) n FROM activities').n < 12);
  assert.throws(() => core.moveDeal(omar, id, 6), /سبب/);
});
test('a won deal opens one project in Tasks', async (t) => {
  const calls = []; const { db, core, omar } = setup(t, { fetch: async (u, o) => { calls.push([u, JSON.parse(o.body), o.headers.authorization]); return new Response(JSON.stringify({ id: 1, url: 'https://tasks.x/1' })); } });
  core.importRows([row(1)]); db.set('tasksApi', { url: 'https://tasks.x/', token: 'k', team: 'Data', tasks: [{ title: 'Start', days: 3 }] });
  const id = core.addDeal(omar, { company_id: 1, title: 'CRM', value: 10 }); core.moveDeal(omar, id, 5); await new Promise((r) => setImmediate(() => setImmediate(r))); await core.openProject(id);
  assert.equal(calls.length, 1); assert.equal(calls[0][0], 'https://tasks.x/api/v1/create_project'); assert.equal(calls[0][1].name, 'Shop 1'); assert.equal(calls[0][1].tasks[0].assignee, 'Omar'); assert.equal(db.get('SELECT project_url u FROM deals').u, 'https://tasks.x/1');
});
test('times, CSV and formula cells', () => {
  assert.equal(U.at('2026-12-27', '10:00').toISOString(), '2026-12-27T08:00:00.000Z'); assert.equal(U.at('2026-07-01', '10:00').toISOString(), '2026-07-01T07:00:00.000Z');
  assert.deepEqual(U.parseCSV('\uFEFFa,b\r\n"x, ""y""","1\n2"\r\n'), [{ a: 'x, "y"', b: '1\n2' }]);
  assert.equal(U.cell('=HYPERLINK(1)'), "'=HYPERLINK(1)"); assert.equal(U.cell('+966 55 / +966 11'), '+966 55 / +966 11');
  assert.equal(U.mainCountry('الإمارات، السعودية'), 'الإمارات');
});

test('CSV cells keep commas, quotes, line breaks and empty ends', () => {
  const { parseCSV } = require('../lib/util');
  assert.deepEqual(parseCSV('\uFEFFname,note,x\r\n"A, B","say ""hi""\nnow",\r\n\r\nC,,"z"'), [
    { name: 'A, B', note: 'say "hi"\nnow', x: '' }, { name: 'C', note: '', x: 'z' }]);
  assert.deepEqual(parseCSV('a,b\n1,'), [{ a: '1', b: '' }]);
});
