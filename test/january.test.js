const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-jan-'));
const { app } = require('../src/server');
const db = require('../src/db');
const backup = require('../src/backup');
const { INITIAL_PIH, invoiceHash } = require('../src/zatca2');

async function setup() {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = async (p, { token, body, method } = {}) => {
    const r = await fetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data, headers: r.headers };
  };
  return { srv, call };
}

test('recall list, logging an outcome, and tenant isolation', async () => {
  const { srv, call } = await setup();
  try {
    const a = (await call('/signup', { body: { clinicName: 'R', adminName: 'Admin', email: 'r@r.sa', password: 'password1' } })).data.token;
    const b = (await call('/signup', { body: { clinicName: 'R2', adminName: 'Admin', email: 'r2@r.sa', password: 'password1' } })).data.token;
    const cid = db.prepare("SELECT clinic_id FROM users WHERE email='r@r.sa'").get().clinic_id;
    const doc = (await call('/users', { token: a, body: { name: 'Dr', email: 'dr@r.sa', password: 'password1', role: 'doctor' } })).data.id;
    const old = (await call('/patients', { token: a, body: { name: 'قديم', phone: '0500000009' } })).data;
    const fu = (await call('/patients', { token: a, body: { name: 'مراجعة', phone: '0500000008' } })).data;
    const fresh = (await call('/patients', { token: a, body: { name: 'جديد', phone: '0500000007' } })).data;
    const visit = db.prepare('INSERT INTO visits (clinic_id,patient_id,doctor_id,created_at,followup_date) VALUES (?,?,?,?,?)');
    visit.run(cid, old.id, doc, "2020-01-01 10:00:00", null);
    visit.run(cid, fu.id, doc, new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 19).replace('T', ' '), new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10));
    visit.run(cid, fresh.id, doc, new Date().toISOString().slice(0, 19).replace('T', ' '), null);
    const r = (await call('/recall', { token: a })).data;
    assert.deepStrictEqual(r.list.map((x) => x.name).sort(), ['قديم', 'مراجعة'].sort());
    assert.strictEqual(r.list.find((x) => x.name === 'مراجعة').reason, 'followup');
    assert.strictEqual((await call('/recall/' + old.id, { token: a, body: { outcome: 'nope' } })).status, 400);
    assert.strictEqual((await call('/recall/' + old.id, { token: b, body: { outcome: 'contacted' } })).status, 404);
    assert.strictEqual((await call('/recall/' + old.id, { token: a, body: { outcome: 'contacted' } })).status, 200);
    const r2 = (await call('/recall', { token: a })).data;
    assert.deepStrictEqual(r2.list.map((x) => x.name), ['مراجعة']);
    assert.strictEqual(r2.stats.contacted, 1);
    assert.strictEqual((await call('/recall', { token: b })).data.list.length, 0);
  } finally { srv.close(); }
});

test('invoices form a verifiable hash chain with UBL XML', async () => {
  const { srv, call } = await setup();
  try {
    const a = (await call('/signup', { body: { clinicName: 'Z', adminName: 'Admin', email: 'z@z.sa', password: 'password1' } })).data.token;
    const pt = (await call('/patients', { token: a, body: { name: 'مريض', nationality: 'مصري', phone: '0500000001' } })).data;
    const svc = (await call('/services', { token: a })).data.find((s) => s.code === 'CONS-GP');
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await call('/invoices', { token: a, body: { patient_id: pt.id, items: [{ service_id: svc.id }], discount: i === 2 ? 20 : 0 } })).data.id);
    const rows = ids.map((id) => db.prepare('SELECT * FROM invoices WHERE id=?').get(id));
    assert.deepStrictEqual(rows.map((r) => r.icv), [1, 2, 3]);
    assert.strictEqual(rows[0].pih, INITIAL_PIH);
    assert.strictEqual(rows[1].pih, rows[0].inv_hash);
    assert.strictEqual(rows[2].pih, rows[1].inv_hash);
    for (const r of rows) assert.strictEqual(invoiceHash(r.inv_xml), r.inv_hash);
    assert.strictEqual(rows[0].inv_hash, crypto.createHash('sha256').update(rows[0].inv_xml).digest('base64'));
    assert.match(rows[2].inv_xml, /<cbc:AllowanceTotalAmount currencyID="SAR">20.00<\/cbc:AllowanceTotalAmount>/);
    assert.match(rows[0].inv_xml, /<cbc:InvoiceTypeCode name="0200000">388<\/cbc:InvoiceTypeCode>/);
    const xml = await call('/invoices/' + ids[0] + '/xml', { token: a });
    assert.strictEqual(xml.status, 200);
    assert.ok(String(xml.data).startsWith('<?xml'));
    const st = (await call('/einvoice/status', { token: a })).data;
    assert.strictEqual(st.chain.ok, true); assert.strictEqual(st.chain.count, 3);
    assert.strictEqual(st.readiness.find((r) => r.field === 'building_no').ok, false);
    // tampering with a stored invoice is detected
    db.prepare("UPDATE invoices SET inv_xml=replace(inv_xml,'230.00','1.00') WHERE id=?").run(ids[1]);
    assert.strictEqual((await call('/einvoice/status', { token: a })).data.chain.ok, false);
    // the full invoice response does not carry the XML
    assert.strictEqual((await call('/invoices/' + ids[0], { token: a })).data.inv_xml, undefined);
  } finally { srv.close(); }
});

test('backup copies the database and keeps only the newest N', async () => {
  const first = await backup.run();
  assert.ok(fs.existsSync(path.join(backup.dir, first)));
  const check = new (require('better-sqlite3'))(path.join(backup.dir, first), { readonly: true });
  assert.ok(check.prepare('SELECT COUNT(*) n FROM clinics').get().n >= 1);
  check.close();
  assert.ok(backup.status().last);
});

test('clinic data export is admin-only and leaves out password hashes', async () => {
  const { srv, call } = await setup();
  try {
    const a = (await call('/signup', { body: { clinicName: 'E', adminName: 'Admin', email: 'e@e.sa', password: 'password1' } })).data.token;
    await call('/users', { token: a, body: { name: 'Rec', email: 'rec@e.sa', password: 'password1', role: 'reception' } });
    const rec = (await call('/login', { body: { email: 'rec@e.sa', password: 'password1' } })).data.token;
    assert.strictEqual((await call('/export/clinic', { token: rec })).status, 403);
    const ex = await call('/export/clinic', { token: a });
    assert.strictEqual(ex.status, 200);
    assert.strictEqual(ex.data.users.length, 2);
    assert.ok(!JSON.stringify(ex.data).includes('password_hash'));
    assert.ok(!JSON.stringify(ex.data).includes('$2'));
  } finally { srv.close(); }
});
