const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-work-'));
process.env.FATOORA_AUTO = '0';
process.env.RULES_AUTO = '0';
const { app } = require('../src/server');
const db = require('../src/db');

test('work tools: promo codes, rules, report builder, tasks, notes, team messages, survey', async () => {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (p, { token, body, method } = {}) => {
    const r = await fetch(base + '/api' + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  try {
    const n = Math.random().toString(36).slice(2, 8);
    const a = (await call('/signup', { body: { clinicName: 'W' + n, adminName: 'Admin', email: `${n}@w.sa`, password: 'password1' } })).data.token;
    const b = (await call('/signup', { body: { clinicName: 'X' + n, adminName: 'Admin', email: `${n}@x.sa`, password: 'password1' } })).data.token;
    const me = (await call('/me', { token: a })).data.user;
    const rec = (await call('/users', { token: a, body: { name: 'سارة', email: `r${n}@w.sa`, password: 'password1', role: 'reception' } })).data.id;
    const r = (await call('/login', { body: { email: `r${n}@w.sa`, password: 'password1' } })).data.token;
    const pt = (await call('/patients', { token: a, body: { name: 'مريض أول', phone: '0553334444' } })).data.id;
    const pt2 = (await call('/patients', { token: a, body: { name: 'مريض تاني', phone: '0553334455' } })).data.id;
    const svc = (await call('/services', { token: a })).data[0];

    // 13. promo codes: limits, first-visit only, and the invoice carries the discount
    assert.strictEqual((await call('/promos', { token: a, body: { code: 'ab', value: 10 } })).status, 400);
    assert.strictEqual((await call('/promos', { token: a, body: { code: 'WELCOME', kind: 'pct', value: 150 } })).status, 400);
    await call('/promos', { token: a, body: { code: 'welcome', name: 'أول زيارة', kind: 'pct', value: 10, max_amount: 15, new_only: true } });
    assert.strictEqual((await call('/promos', { token: a, body: { code: 'WELCOME', value: 5 } })).status, 409);
    const items = [{ service_id: svc.id, qty: 1, unit_price: 200 }];
    const check = (await call('/promos/check', { token: a, body: { code: 'WELCOME', patient_id: pt, items } })).data;
    assert.strictEqual(check.amount, 15, 'capped at max_amount');
    assert.notStrictEqual((await call('/promos/check', { token: b, body: { code: 'WELCOME', patient_id: pt, items } })).status, 200);
    const inv = await call('/invoices', { token: a, body: { patient_id: pt, items, promo_code: 'WELCOME', paid: 0 } });
    assert.strictEqual(inv.status, 200, JSON.stringify(inv.data));
    const invRow = db.prepare('SELECT subtotal, discount FROM invoices WHERE id=?').get(inv.data.id);
    assert.strictEqual(invRow.discount, 15);
    assert.notStrictEqual((await call('/promos/check', { token: a, body: { code: 'WELCOME', patient_id: pt, items } })).status, 200, 'not a new patient any more');
    const promos = (await call('/promos', { token: a })).data;
    assert.strictEqual(promos.promos.find((x) => x.code === 'WELCOME').given, 15);

    // 11. automation rules: preview, run once, never twice for the same patient
    const tag = (await call('/tags', { token: a, body: { name: 'متأخر', color: 'red' } })).data.id;
    assert.strictEqual((await call('/rules', { token: a, body: { name: 'x', trigger: 'nope', action: 'tag' } })).status, 400);
    assert.strictEqual((await call('/rules', { token: r, body: { name: 'x', trigger: 'unpaid', action: 'tag' } })).status, 403);
    db.prepare("UPDATE invoices SET issued_at=datetime(issued_at,'-3 days') WHERE id=?").run(inv.data.id);
    const prev = (await call('/rules/preview', { token: a, body: { name: 'فاتورة متأخرة', trigger: 'unpaid', n: 2, action: 'tag', params: { tag_id: tag } } })).data;
    assert.strictEqual(prev.count, 1, JSON.stringify([prev, db.prepare('SELECT doc_type,status,patient_share,paid,issued_at FROM invoices WHERE id=?').get(inv.data.id)]));
    const rule = (await call('/rules', { token: a, body: { name: 'فاتورة متأخرة', trigger: 'unpaid', n: 2, action: 'tag', params: { tag_id: tag } } })).data.id;
    assert.strictEqual((await call(`/rules/${rule}/run`, { token: a, body: {} })).data.done, 1);
    assert.strictEqual((await call(`/rules/${rule}/run`, { token: a, body: {} })).data.done, 0);
    assert.deepStrictEqual(JSON.parse(db.prepare('SELECT tags FROM patients WHERE id=?').get(pt).tags), [tag]);
    const msgRule = (await call('/rules', { token: a, body: { name: 'ترحيب', trigger: 'new_patient', n: 0, action: 'message', params: { text: 'أهلاً {name} في {clinic}' } } })).data.id;
    await call(`/rules/${msgRule}/run`, { token: a, body: {} });
    const out = (await call('/outbox', { token: a })).data;
    const rows = Array.isArray(out) ? out : out.rows;
    assert.strictEqual(rows.filter((o) => o.body.startsWith('أهلاً مريض في W')).length, 2, JSON.stringify(rows.map((o) => o.body)));

    // 12. report builder: totals match invoices, bad combos are refused
    const rep = (await call('/custom-reports/run', { token: a, body: { metric: 'revenue', group: 'day' } })).data;
    assert.strictEqual(rep.total, invRow.subtotal - invRow.discount);
    assert.strictEqual((await call('/custom-reports/run', { token: a, body: { metric: 'nope' } })).status, 400);
    assert.strictEqual((await call('/custom-reports/run', { token: r, body: { metric: 'revenue' } })).status, 403);
    const other = (await call('/custom-reports/run', { token: b, body: { metric: 'revenue' } })).data;
    assert.strictEqual(other.total, 0, 'another clinic sees nothing');

    // 14. tasks and notes: assignee is told, mentions reach the colleague
    const task = (await call('/tasks', { token: a, body: { title: 'كلّم المريض بخصوص التحليل', assignee_id: rec, patient_id: pt, priority: 'high' } })).data.id;
    const mine = (await call('/tasks?scope=mine', { token: r })).data;
    assert.ok((Array.isArray(mine) ? mine : mine.rows).some((t) => t.id === task));
    assert.strictEqual((await call(`/tasks/${task}`, { token: b, method: 'PUT', body: { status: 'done' } })).status, 404);
    await call(`/tasks/${task}`, { token: r, method: 'PUT', body: { status: 'done' } });
    assert.strictEqual(db.prepare('SELECT status FROM tasks WHERE id=?').get(task).status, 'done');
    await call(`/patients/${pt}/notes`, { token: a, body: { body: 'بيفضل المواعيد بعد العصر', mentions: [rec], pinned: true } });
    const notes = (await call(`/patients/${pt}/notes`, { token: r })).data;
    assert.strictEqual((Array.isArray(notes) ? notes : notes.rows)[0].pinned, 1);

    // 15. team messages: role inbox and unread count
    await call('/staff-msgs', { token: a, body: { body: 'ادخّل المريض اللي بعده', to_role: 'reception' } });
    const inbox = (await call('/staff-msgs', { token: r })).data;
    assert.ok(inbox.unread >= 3, `task + mention + message, got ${inbox.unread}`);
    await call('/staff-msgs/read', { token: r, body: {} });
    assert.strictEqual((await call('/staff-msgs', { token: r })).data.unread, 0);
    assert.strictEqual((await call('/staff-msgs', { token: b })).data.rows.length, 0);

    // 16. public survey: answers are checked, and only once
    const doc = (await call('/users', { token: a, body: { name: 'د. هند', email: `d${n}@w.sa`, password: 'password1', role: 'doctor' } })).data.id;
    const day = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    const appt = (await call('/appointments', { token: a, body: { patient_id: pt, doctor_id: doc, start_at: `${day} 10:00` } })).data.id;
    db.prepare("UPDATE appointments SET status='done', rate_token=? WHERE id=?").run('tok' + n, appt);
    const qs = (await call('/public/survey/tok' + n)).data.questions;
    const nps = qs.find((q) => q.type === 'nps'), yes = qs.find((q) => q.type === 'yesno');
    const saved = (await call('/public/survey/tok' + n, { body: { answers: { [nps.id]: 9, [yes.id]: 'ربما' } } })).data.saved;
    assert.strictEqual(saved, 1, 'the bad yes/no answer is dropped');
    assert.strictEqual((await call('/public/survey/tok' + n, { body: { answers: { [nps.id]: 9 } } })).status, 409);
    assert.strictEqual((await call('/public/survey/nope')).status, 404);
    const stats = (await call('/surveys', { token: a })).data;
    assert.strictEqual(stats.stats.find((x) => x.nps).nps.score, 100);

    // 17 + 19. goals and phrases
    const month = new Date().toISOString().slice(0, 7);
    assert.strictEqual((await call('/goals', { token: a, method: 'PUT', body: { month, goals: [{ metric: 'revenue', target: 5000 }] } })).status, 200);
    const phrases = (await call('/phrases', { token: a })).data;
    assert.ok(phrases.phrases.length > 20 && phrases.phrases.some((x) => x.field === 'diagnosis'), 'default phrases are seeded');
  } finally { srv.close(); }
});
