'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { createApp } = require('../server'), U = require('../lib/util');

async function start(t, opts = {}) {
  const files = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-'));
  const app = createApp({ db: ':memory:', files, env: { ADMIN_EMAIL: 'a@x.co', ADMIN_NAME: 'Omar', ADMIN_PASSWORD: 'long-pass-1' }, ...opts });
  await new Promise((r) => app.server.listen(0, r)); t.after(() => { app.server.closeAllConnections(); app.server.close(); fs.rmSync(files, { recursive: true }); });
  const base = 'http://127.0.0.1:' + app.server.address().port;
  const client = () => { let cookie = ''; const f = async (m, p, b, h = {}) => { const r = await fetch(base + p, { method: m, redirect: 'manual', headers: { ...(m === 'GET' ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}), ...h }, body: m === 'GET' ? undefined : typeof b === 'string' || Buffer.isBuffer(b) ? b : JSON.stringify(b || {}) }); const s = r.headers.get('set-cookie'); if (s) cookie = s.split(';')[0]; const x = await r.text(); let j; try { j = JSON.parse(x); } catch { j = x; } return { s: r.status, j, h: r.headers }; }; f.ok = async (...a) => { const r = await f(...a); assert.equal(r.s, 200, JSON.stringify([a.slice(0, 2), r.j])); return r.j; }; return f; };
  const a = client(); await a.ok('POST', '/api/login', { email: 'a@x.co', password: 'long-pass-1' });
  const person = async (name, role) => { const c = client(), { id } = await a.ok('POST', '/api/users', { name, email: name + '@x.co', password: 'pass-pass-1', role }); await c.ok('POST', '/api/login', { email: name + '@x.co', password: 'pass-pass-1' }); c.id = id; return c; };
  return { ...app, a, client, person, base, files };
}
const co = (a, name, o = {}) => a.ok('POST', '/api/companies', { name, phones: '+96655' + String(1000000 + name.length * 7919 + name.charCodeAt(name.length - 1)), ...o }).then((r) => r.id);

test('an old database opens with its data and gains the new parts once', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sd-')), 'x.db'), { open } = require('../db');
  let d = open(f); const u = d.insert('users', { name: 'x', email: 'x@x.co', created_at: 'n' }); d.set('schema', 1); d.raw.exec('DROP TABLE pipelines; DROP TABLE tags; ALTER TABLE users DROP COLUMN prefs'); d.raw.close();
  d = open(f); assert.equal(d.get('SELECT prefs p FROM users WHERE id=?', u).p, '{}'); assert.equal(d.get('SELECT COUNT(*) n FROM pipelines').n, 1); assert.equal(d.setting('schema'), 3); d.raw.close();
  d = open(f); assert.equal(d.get('SELECT COUNT(*) n FROM scripts').n, 2); d.raw.close();
});
test('own fields: types are checked, filtered on, exported, and removed cleanly', async (t) => {
  const { a, db } = await start(t);
  await a.ok('PUT', '/api/fields', { entity: 'company', fields: [{ label: 'الميزانية', type: 'number' }, { label: 'النظام', type: 'select', options: ['Salla', 'Zid'] }] });
  const [m, s] = (await a.ok('GET', '/api/boot')).fields, id = await co(a, 'One', { x: { ['f' + m.id]: '500', ['f' + s.id]: 'Salla' } }); await co(a, 'Two');
  assert.equal((await a('PATCH', '/api/companies/' + id, { x: { ['f' + m.id]: 'abc' } })).s, 400);
  const n = async (r, mode) => (await a.ok('GET', '/api/companies?adv=' + encodeURIComponent(JSON.stringify({ m: mode, r })))).total;
  assert.equal(await n([{ f: 'x' + m.id, o: 'gt', v: 400 }]), 1); assert.equal(await n([{ f: 'x' + s.id, o: 'is', v: ['Zid'] }]), 0); assert.equal(await n([{ f: 'x' + s.id, o: 'empty' }]), 1);
  assert.equal(await n([{ f: 'name', o: 'has', v: 'On' }, { f: 'name', o: 'has', v: 'Tw' }], 'any'), 2); assert.equal(await n([{ f: 'created', o: 'within', v: 1 }]), 2); assert.equal(await n([{ f: 'last', o: 'older', v: 3 }]), 2);
  assert.equal((await a('GET', '/api/companies?adv=nope')).s, 400); assert.equal(await n([{ f: 'id;DROP', o: 'is', v: 1 }]), 2);
  assert.ok((await a.ok('GET', '/api/export')).includes('الميزانية')); assert.equal((await a.ok('GET', `/api/widget?metric=companies&by=x${s.id}`)).rows.find((r) => r[0] === 'Salla')[1], 1);
  await a.ok('PUT', '/api/fields', { entity: 'company', fields: [{ id: s.id, label: 'النظام', type: 'select', options: ['Salla'] }] }); assert.deepEqual(JSON.parse(db.get('SELECT x FROM companies WHERE id=?', id).x), { ['f' + s.id]: 'Salla' });
});
test('roles decide who sees and does what', async (t) => {
  const { a, person } = await start(t);
  await a.ok('PUT', '/api/settings', { roles: [{ key: 'rep', name: 'مبيعات', perms: ['edit', 'deals'] }, { key: 'viewer', name: 'مشاهدة', perms: ['see_all'] }] });
  const r = await person('Rep', 'rep'), v = await person('Vi', 'viewer'), theirs = await co(a, 'Admin Co'), own = await co(r, 'Rep Co');
  assert.equal((await r('GET', '/api/companies/' + theirs)).s, 404); assert.equal((await r.ok('GET', '/api/companies')).total, 1); assert.equal((await r('POST', '/api/bulk', { action: 'star', ids: [theirs] })).s, 404);
  for (const [m, p] of [['POST', `/api/companies/${theirs}/log`], ['PATCH', '/api/companies/' + theirs], ['POST', `/api/companies/${theirs}/tag`], ['GET', '/api/customers'], ['GET', '/api/trash'], ['GET', '/api/reports'], ['POST', '/api/quotes'], ['POST', '/api/tokens'], ['PUT', '/api/fields'], ['POST', '/api/contracts']]) assert.ok([403, 404].includes((await r(m, p, { company_id: own, type: 'note', note: 'x' })).s), p);
  assert.equal((await v.ok('GET', '/api/companies')).total, 2); assert.equal((await v('POST', `/api/companies/${own}/log`, { type: 'note', note: 'x' })).s, 403); await v.ok('PATCH', '/api/me', { prefs: { theme: 'dark' } }); assert.equal((await v.ok('GET', '/api/boot')).user.prefs.theme, 'dark');
  assert.equal((await a('PUT', '/api/settings', { roles: [{ key: 'viewer', name: 'x', perms: [] }] })).s, 400);
  const dl = (await a.ok('POST', '/api/deals', { company_id: theirs, value: 5 })).id; assert.equal((await r('GET', '/api/deals/' + dl)).s, 404); assert.equal((await r('PATCH', '/api/deals/' + dl, { value: 1 })).s, 404); assert.equal((await r.ok('GET', '/api/deals')).length, 0);
});
test('own call outcomes, held meetings and the retry plan', async (t) => {
  const { a, db } = await start(t), base = (await a.ok('GET', '/api/boot')).outcomes;
  await a.ok('PUT', '/api/settings', { outcomes: [...base, { label: 'طلب عرض', base: 'interested' }, { label: 'السكرتيرة', base: 'done', days: 3 }], queue: { gap: 20, end: '17:00', retry: [], rest: 30 } });
  const o = (await a.ok('GET', '/api/boot')).outcomes, offer = o.find((x) => x.label === 'طلب عرض'), sec = o.find((x) => x.label === 'السكرتيرة'), id = await co(a, 'Co'), two = await co(a, 'Second');
  await a.ok('POST', `/api/companies/${id}/log`, { type: 'call', outcome: offer.key, secs: 90 }); assert.equal(db.get('SELECT COUNT(*) n FROM deals').n, 1); assert.equal(db.get('SELECT secs s FROM activities WHERE outcome=?', offer.key).s, 90); assert.equal((await a.ok('GET', '/api/widget?metric=interested')).total, 1);
  await a.ok('POST', `/api/companies/${two}/log`, { type: 'call', outcome: sec.key }); assert.equal(db.get('SELECT COUNT(*) n FROM tasks WHERE company_id=?', two).n, 1); assert.equal((await a('POST', `/api/companies/${two}/log`, { type: 'call', outcome: 'zzz' })).s, 400);
  await a.ok('POST', `/api/companies/${two}/log`, { type: 'call', outcome: 'no_answer' }); assert.equal(db.get('SELECT status s FROM companies WHERE id=?', two).s, 'resting');
  await a.ok('POST', `/api/companies/${id}/log`, { type: 'meeting', outcome: 'held' }); assert.equal((await a.ok('GET', '/api/reports')).types.meeting, 1);
  await a.ok('PUT', '/api/settings', { outcomes: base }); assert.equal((await a.ok('GET', '/api/boot')).outcomes.find((x) => x.key === offer.key).off, 1);
});
test('a second pipeline keeps its deals apart, with a checklist that must be done', async (t) => {
  const { a, db } = await start(t), pid = (await a.ok('POST', '/api/pipelines', { name: 'سيستم' })).id, st = (await a.ok('GET', '/api/boot')).stages.filter((s) => s.pipeline_id === pid);
  st[0].checklist = [{ t: 'عرفنا الميزانية', must: 1 }]; await a.ok('PUT', '/api/stages', { pipeline_id: pid, stages: st }); assert.equal((await a.ok('GET', '/api/boot')).stages.length, 12);
  const id = await co(a, 'Co'), d = (await a.ok('POST', '/api/deals', { company_id: id, pipeline_id: pid, items: [{ name: 'A', qty: 2, price: 50 }] })).id; assert.equal((await a.ok('GET', '/api/deals/' + d)).value, 100);
  assert.equal((await a('PATCH', '/api/deals/' + d, { stage_id: st[1].id })).s, 400); await a.ok('PATCH', '/api/deals/' + d, { checks: [`${st[0].id}:عرفنا الميزانية`] }); await a.ok('PATCH', '/api/deals/' + d, { stage_id: st[1].id });
  const q = (await a.ok('POST', '/api/quotes', { company_id: id, items: [{ name: 'A', qty: 1, price: 70 }] })); const row = db.get('SELECT * FROM quotes WHERE id=?', q.id); assert.equal(row.deal_id, d);
  assert.equal((await a('DELETE', '/api/pipelines/' + pid)).s, 400);
  assert.equal((await a.ok('GET', '/api/deals/' + d)).pipeline_id, pid); assert.ok((await a.ok('GET', '/api/insights')).stages.find((s) => s.id === st[0].id).n === 1);
});
test('accepting a quote wins the deal inside its own pipeline', async (t) => {
  const { a, db, core } = await start(t), pid = (await a.ok('POST', '/api/pipelines', { name: 'P2' })).id, id = await co(a, 'Co'); await a.ok('POST', '/api/deals', { company_id: id, pipeline_id: pid, value: 10 });
  const q = await a.ok('POST', '/api/quotes', { company_id: id, items: [{ name: 'A', qty: 1, price: 70 }] }); core.acceptQuote(db.get('SELECT * FROM quotes WHERE id=?', q.id), 'Mona');
  const s = db.get('SELECT s.* FROM deals d JOIN stages s ON s.id=d.stage_id'); assert.equal(s.kind, 'won'); assert.equal(s.pipeline_id, pid);
});
test('a big discount waits for approval', async (t) => {
  const { a, person, base } = await start(t), r = await person('Rep', 'rep'); await a.ok('PUT', '/api/settings', { company: { maxDiscount: 10 } }); const id = await co(r, 'Co');
  const q = await r.ok('POST', '/api/quotes', { company_id: id, discount: 20, items: [{ name: 'A', qty: 1, price: 70 }] }); assert.equal((await fetch(`${base}/q/${q.token}`)).status, 404); assert.equal((await r('POST', `/api/quotes/${q.id}/approve`)).s, 403); assert.equal((await r('POST', `/api/quotes/${q.id}/sent`)).s, 400);
  await a.ok('POST', `/api/quotes/${q.id}/approve`); assert.equal((await fetch(`${base}/q/${q.token}`)).status, 200);
});
test('contracts plan their payments, and late money and endings are flagged once', async (t) => {
  const { a, db, core } = await start(t), id = await co(a, 'Co'), d = U.day();
  const k = await a.ok('POST', '/api/contracts', { company_id: id, title: 'CRM', value: 1000, period: 'month', start: U.addDays(d, -40), ends: U.addDays(d, 20), schedule: true }); assert.equal(k.payments, 2);
  core.tick(); core.tick(); assert.equal(db.get("SELECT COUNT(*) n FROM tasks WHERE title LIKE '%التجديد%'").n, 1); assert.equal(db.get("SELECT COUNT(*) n FROM notices WHERE text LIKE 'دفعة متأخرة%'").n, 2);
  let c = await a.ok('GET', '/api/customers'); assert.equal(c.monthly.SAR, 1000); assert.equal(c.late.SAR, 2000); assert.equal(c.ending, 1); await a.ok('PATCH', '/api/payments/' + c.payments[0].id, { paid: true }); c = await a.ok('GET', '/api/customers'); assert.equal(c.late.SAR, 1000); assert.equal((await a.ok('GET', '/api/widget?metric=paid')).total, 1000);
  assert.equal((await a('POST', '/api/contracts', { company_id: id, title: 'x', value: 1, start: d, ends: U.addDays(d, -1) })).s, 400);
  const e = await a.ok('POST', '/api/contracts', { company_id: id, title: 'y', value: 1, period: 'month', start: '2027-01-31', ends: '2027-04-30', schedule: true }); assert.deepEqual(db.all('SELECT due FROM payments WHERE contract_id=? ORDER BY due', e.id).map((x) => x.due), ['2027-01-31', '2027-02-28', '2027-03-31']);
});
test('deleted companies come back whole, and merging loses nothing', async (t) => {
  const { a, db } = await start(t), id = await co(a, 'Blue'), b = await co(a, 'Green', { email: 'g@g.co', phones: '+966551112223' });
  await a.ok('POST', `/api/companies/${id}/log`, { type: 'call', outcome: 'interested', value: 50 }); await a.ok('POST', '/api/quotes', { company_id: id, items: [{ name: 'A', qty: 1, price: 70 }] }); await a.ok('POST', `/api/companies/${b}/log`, { type: 'note', note: 'hello' });
  const count = () => ['deals', 'activities', 'tasks', 'quotes'].map((x) => db.get(`SELECT COUNT(*) n FROM ${x} WHERE company_id=?`, id).n); const before = count(); await a.ok('DELETE', '/api/companies/' + id); assert.equal((await a('GET', '/api/companies/' + id)).s, 404);
  const n = (await a.ok('GET', '/api/trash'))[0], back = (await a.ok('POST', `/api/trash/${n.id}/restore`)).id; assert.equal(back, id); assert.deepEqual(count(), before); assert.equal(db.get('SELECT q.deal_id=d.id ok FROM quotes q JOIN deals d ON d.company_id=q.company_id').ok, 1);
  await a.ok('POST', '/api/merge', { keep: id, drop: b }); const c = await a.ok('GET', '/api/companies/' + id); assert.equal(c.email, 'g@g.co'); assert.equal(c.phones.length, 2); assert.ok(c.activities.some((x) => x.body === 'hello')); assert.equal((await a.ok('GET', '/api/companies')).total, 1);
});
test('a public form adds a company, never edits a known one, and ignores bots', async (t) => {
  const { a, db, base } = await start(t); await a.ok('POST', '/api/forms', { name: 'Site', title: 'كلمنا', fields: [{ k: 'name', label: 'الشركة', req: 1 }, { k: 'phone', label: 'تليفون', req: 1 }, { k: 'message', label: 'رسالة' }] });
  const f = (await a.ok('GET', '/api/forms'))[0], send = (o) => fetch(`${base}/f/${f.token}`, { method: 'POST', body: new URLSearchParams(o) });
  assert.equal((await send({ name: '<b>Kayan</b>', phone: '0551112223', message: 'hi' })).status, 200); const c = db.get('SELECT * FROM companies'); assert.equal(c.tier, 1); assert.equal(db.get('SELECT COUNT(*) n FROM tasks').n, 1);
  await send({ name: '<b>Kayan</b>', phone: '0559999999' }); assert.equal(db.get('SELECT COUNT(*) n FROM companies').n, 1); assert.equal(db.get('SELECT phones p FROM companies').p, c.phones);
  await send({ name: 'Bot', phone: '0551112229', website2: 'x' }); assert.equal(db.get('SELECT COUNT(*) n FROM companies').n, 1); assert.equal((await send({ name: 'No phone' })).status, 400); assert.equal((await fetch(`${base}/f/${f.token}`)).headers.get('x-frame-options'), null);
});
test('files stay private, shared documents count who opened them', async (t) => {
  const { a, client, base, files } = await start(t), id = await co(a, 'Co'), up = { 'content-type': 'application/octet-stream' };
  const f = (await a.ok('POST', `/api/companies/${id}/files?name=${encodeURIComponent('../../عقد.html')}`, Buffer.from('<script>'), up)).id, r = await a('GET', '/api/files/' + f); assert.equal(r.h.get('content-type'), 'application/octet-stream'); assert.match(r.h.get('content-disposition'), /^attachment/); assert.equal((await client()('GET', '/api/files/' + f)).s, 401); assert.equal(fs.readdirSync(files).length, 1);
  assert.equal((await a('POST', '/api/docs?name=x.html&title=x', Buffer.from('x'), up)).s, 400); const d = (await a.ok('POST', '/api/docs?name=p.pdf&title=Profile', Buffer.from('%PDF'), up)).id, l = (await a.ok('POST', `/api/companies/${id}/doc`, { doc_id: d })).token;
  await a('GET', '/d/' + l); await fetch(`${base}/d/${l}`, { headers: { 'user-agent': 'WhatsApp/2' } }); assert.equal((await a.ok('GET', '/api/docs'))[0].views, 0); assert.equal((await fetch(`${base}/d/${l}`)).headers.get('content-type'), 'application/pdf'); assert.equal((await a.ok('GET', '/api/docs'))[0].opened, 1);
  await a.ok('DELETE', '/api/files/' + f); assert.equal(fs.readdirSync(files).length, 1);
});
test('rules: conditions, several actions and new triggers', async (t) => {
  const { a, db } = await start(t), T = (await a.ok('GET', '/api/boot')).tags;
  await a.ok('POST', '/api/rules', { name: 'r', trigger: 'company_new', cond: { filter: { m: 'all', r: [{ f: 'industry', o: 'has', v: 'مطاعم' }] } }, action: { type: 'tag', tag: T[0].id, also: [{ type: 'task', title: 'كلمهم', kind: 'call' }, { type: 'status', status: 'working' }] } });
  await a.ok('POST', '/api/rules', { name: 'r2', trigger: 'tag_added', cond: { tag: T[0].id }, action: { type: 'deal', title: 'Auto', value: 9 } }); assert.equal((await a('POST', '/api/rules', { name: 'x', trigger: 'company_new', action: { type: 'tag', tag: 999 } })).s, 400);
  const id = await co(a, 'Co', { industry: 'مطاعم' }), z = await co(a, 'Other', { industry: 'بنوك' }), c = db.get('SELECT * FROM companies WHERE id=?', id); assert.equal(c.tags, `|${T[0].id}|`); assert.equal(c.status, 'working'); assert.equal(db.get('SELECT COUNT(*) n FROM tasks').n, 1); assert.equal(db.get('SELECT COUNT(*) n FROM deals WHERE company_id=?', id).n, 1); assert.equal(db.get('SELECT tags g FROM companies WHERE id=?', z).g, '');
});
test('import can be undone, new companies are shared out, and tokens open only the API', async (t) => {
  const { a, client, person, db } = await start(t), s = await person('Sara', 'rep'); await a.ok('PUT', '/api/settings', { assign: [{ countries: ['قطر'], users: [1, s.id] }] });
  const csv = 'الشركة,الدولة,تليفون\nA1,قطر,+97455551001\nA2,قطر,+97455551002\nA3,عمان,+96892220003\n'; await a.ok('POST', '/api/import?name=x&assign=1', csv, { 'content-type': 'text/csv' }); assert.deepEqual(db.all('SELECT owner_id o FROM companies ORDER BY id').map((x) => x.o), [1, s.id, null]);
  await a.ok('POST', '/api/companies/1/log', { type: 'note', note: 'mine' }); const i = (await a.ok('GET', '/api/imports'))[0]; assert.deepEqual(await a.ok('POST', `/api/imports/${i.id}/undo`), { removed: 2, kept: 1 }); assert.equal((await a('POST', `/api/imports/${i.id}/undo`)).s, 400);
  const { token } = await a.ok('POST', '/api/tokens', { name: 'n8n' }), h = { authorization: 'Bearer ' + token }, x = client(); assert.equal((await x('GET', '/api/v1/companies', 0, h)).j.total, 1); assert.equal((await x('POST', '/api/v1/companies', { name: 'From n8n' }, h)).s, 200); assert.equal((await x('GET', '/api/v1/admin', 0, h)).s, 404); assert.equal((await x('GET', '/api/companies', 0, h)).s, 401); assert.equal((await x('GET', '/api/v1/companies', 0, { authorization: 'Bearer no' })).s, 401); assert.ok(!JSON.stringify(await a.ok('GET', '/api/tokens')).includes(token));
});
test('dashboards, race, calendar feed and mentions', async (t) => {
  const { a, person, client, db } = await start(t), s = await person('Sara', 'rep'), id = await co(a, 'Co'); await a.ok('POST', `/api/companies/${id}/log`, { type: 'call', outcome: 'interested' });
  const b = await a.ok('GET', '/api/dashboards'); for (const m of b.metrics) { await a.ok('GET', '/api/widget?metric=' + m.k); for (const by of ['user', 'country', 'tag', 'status', ...(m.timed ? ['day', 'week', 'month'] : [])]) await a.ok('GET', `/api/widget?metric=${m.k}&by=${by}`); }
  assert.equal((await a('GET', '/api/widget?metric=calls&by=stage')).s, 400); assert.equal((await a.ok('GET', '/api/widget?metric=calls&by=day&days=7')).rows.length, 7); assert.equal((await s('PUT', '/api/dashboards/' + b.boards[0].id, { name: 'x' })).s, 403);
  assert.equal((await a.ok('GET', '/api/race'))[0].calls, 1); await a.ok('POST', `/api/companies/${id}/log`, { type: 'note', note: 'شوفي دي يا @Sara' }); assert.equal(db.get('SELECT COUNT(*) n FROM notices WHERE user_id=?', s.id).n, 1);
  const p = (await a.ok('POST', '/api/calendar/link')).path, r = await client()('GET', p); assert.match(r.j, /BEGIN:VEVENT/); assert.equal((await client()('GET', '/cal/' + 'x'.repeat(32) + '.ics')).s, 404); assert.ok((await a.ok('GET', `/api/calendar?from=${U.day()}&to=${U.addDays(U.day(), 30)}`)).length >= 2);
  await a.ok('GET', '/api/insights'); await a.ok('GET', '/api/coverage'); await a.ok('GET', '/api/duplicates');
});
test('numbers written the local way get their country code', () => {
  const p = (n, c) => U.splitPhones(n, c).join(' / ');
  assert.equal(p('010 1234 5678', 'مصر'), '+201012345678'); assert.equal(p('٠١٠١٢٣٤٥٦٧٨', 'مصر'), '+201012345678'); assert.equal(p('01012345678', 'السعودية'), '+201012345678'); assert.equal(p('+20 01012345678'), '+201012345678');
  assert.equal(p('0223456789', 'مصر'), '+20223456789'); assert.equal(p('19123', 'مصر'), '19123'); assert.equal(p('19123', 'السعودية'), ''); assert.equal(p('19123'), '19123');
  assert.equal(p('0551234567', 'السعودية'), '+966551234567'); assert.equal(p('0501234567', 'الإمارات'), '+971501234567'); assert.equal(p('00966551234567'), '+966551234567'); assert.equal(p('8001234567', 'السعودية'), '8001234567');
  assert.ok(U.isMobile('+201012345678')); assert.equal(U.localOnly('19123'), false); assert.equal(U.localOnly('+9668001234567'), true);
  U.setHome('السعودية'); assert.equal(U.localOnly('19123'), true); assert.equal(U.localOnly('+9668001234567'), false); assert.equal(U.TZ, 'Asia/Riyadh'); U.setHome('مصر');
});
test('an Egyptian and a Saudi client each get their own currency, and totals never mix them', async (t) => {
  const { a, db, client } = await start(t); t.after(() => U.setHome('مصر'));
  const eg = (await a.ok('POST', '/api/companies', { name: 'Nile Foods', phones: '01012345678' })).id, sa = (await a.ok('POST', '/api/companies', { name: 'Najd Foods', phones: '0551234567' })).id;
  assert.deepEqual(db.all('SELECT main_country c,phones p FROM companies ORDER BY id DESC LIMIT 2').map((x) => [x.c, x.p]).reverse(), [['مصر', '+201012345678'], ['السعودية', '+966551234567']]);
  await a.ok('PUT', '/api/settings', { markets: { home: 'مصر', rates: { EGP: 10 }, countries: { 'مصر': { currency: 'EGP', vat: 14, taxNo: 'EG-1' }, 'السعودية': { currency: 'SAR', vat: 15, taxNo: 'SA-1' } } } });
  await a.ok('POST', '/api/deals', { company_id: eg, title: 'x', value: 50000 }); await a.ok('POST', '/api/deals', { company_id: sa, title: 'y', value: 1000 });
  const d = await a.ok('GET', '/api/deals'); assert.deepEqual(d.map((x) => [x.currency, x.base]).sort(), [['EGP', 5000], ['SAR', 1000]]);
  assert.equal((await a.ok('GET', '/api/widget?metric=open_value')).total, 6000);
  assert.equal((await a.ok('GET', '/api/companies?adv=' + encodeURIComponent(JSON.stringify({ m: 'all', r: [{ f: 'value', o: 'gt', v: 2000 }] })))).total, 1);
  const q = await a.ok('POST', '/api/quotes', { company_id: eg, items: [{ name: 'A', qty: 1, price: 1000 }] }), row = db.get('SELECT * FROM quotes WHERE id=?', q.id);
  assert.deepEqual([row.currency, row.vat], ['EGP', 14]); assert.match((await client()('GET', '/q/' + q.token)).j, /EG-1/);
  const e = d.find((x) => x.currency === 'EGP'); assert.deepEqual({ ...db.get('SELECT value,currency FROM deals WHERE id=?', e.id) }, { value: 1140, currency: 'EGP' });
  await a.ok('PATCH', '/api/deals/' + e.id, { stage_id: 5 }); assert.equal((await a.ok('GET', '/api/reports')).won, 114); assert.equal((await a.ok('GET', '/api/race'))[0].won ?? 114, 114);
  assert.equal((await a('PUT', '/api/settings', { markets: { rates: { EGP: 0 } } })).s, 400);
});
