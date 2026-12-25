const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-docs-'));
const { app } = require('../src/server');
const { sanitizeHtml } = require('../src/sanitize');
const { tafqit } = require('../src/docs');
const { verifyChain } = require('../src/einvoice');

async function ctx() {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = async (p, { token, body, method } = {}) => {
    const r = await fetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json() };
  };
  const n = Math.random().toString(36).slice(2, 8);
  const su = (await call('/signup', { body: { clinicName: 'D' + n, adminName: 'Admin', email: `${n}@d.sa`, password: 'password1' } })).data;
  const b = (await call('/signup', { body: { clinicName: 'E' + n, adminName: 'Admin', email: `${n}@e.sa`, password: 'password1' } })).data.token;
  const a = su.token;
  const pt = (await call('/patients', { token: a, body: { name: 'سعد خالد العمري', phone: '0551112233', national_id: '1012345678', gender: 'ذكر' } })).data;
  const svc = (await call('/services', { token: a })).data.find((s) => s.code === 'CONS-GP');
  return { srv, call, a, b, pt, svc };
}

test('sanitizer keeps formatting and removes scripts, handlers and links', () => {
  const out = sanitizeHtml('<p style="text-align: center; position: fixed" onclick="x()">مرحبا <b>بك</b><script>alert(1)</script><a href="javascript:1">x</a><img src="http://e/x.png"><img src="data:image/png;base64,AAAA" onerror="y"></p><div><span style="background-image: url(x)">t</span>');
  assert.ok(out.includes('<p style="text-align: center">'));
  assert.ok(out.includes('<b>بك</b>'));
  assert.ok(!/script|onclick|onerror|javascript|http:|url\(|position/.test(out));
  assert.ok(out.includes('<img src="data:image/png;base64,AAAA">'));
  assert.ok(out.endsWith('</span></div>'));
});

test('amounts in Arabic words', () => {
  assert.strictEqual(tafqit(1250.5), 'ألف ومائتان وخمسون ريال وخمسون هللة فقط لا غير');
  assert.strictEqual(tafqit(345), 'ثلاثمائة وخمسة وأربعون ريال فقط لا غير');
  assert.strictEqual(tafqit(2000), 'ألفان ريال فقط لا غير');
});

test('prescription document: filled from the visit, edited with versions, public link, cancel', async () => {
  const { srv, call, a, b, pt } = await ctx();
  try {
    const v = (await call('/visits', { token: a, body: { patient_id: pt.id } })).data;
    await call('/visits/' + v.id, { token: a, method: 'PUT', body: { diagnosis: 'التهاب البلعوم', icd10: 'J02.9', plan: 'راحة وسوائل', sick_leave_days: 2, prescriptions: [{ drug: 'Amoxicillin 500mg', dose: 'كبسولة', frequency: '3 مرات يومياً', duration: '7 أيام' }] } });
    const r = await call('/documents', { token: a, body: { kind: 'rx', visit_id: v.id } });
    assert.strictEqual(r.status, 200);
    const d = (await call('/documents/' + r.data.id, { token: a })).data;
    assert.match(d.doc_no, /^RX-\d{4}-00001$/);
    assert.ok(d.body.includes('Amoxicillin 500mg') && d.body.includes('التهاب البلعوم') && d.body.includes('سعد خالد العمري'));
    assert.ok(d.qr.startsWith('data:image/png'));
    // Opening the prescription again returns the same document.
    assert.strictEqual((await call('/documents', { token: a, body: { kind: 'rx', visit_id: v.id } })).data.id, d.id);
    // Edit: script is stripped, the old text is kept as a version.
    const e = (await call('/documents/' + d.id, { token: a, method: 'PUT', body: { body: '<p>نص معدل<script>x</script></p>' } })).data;
    assert.strictEqual(e.body, '<p>نص معدل</p>');
    assert.strictEqual(e.edits, 1);
    const vers = (await call(`/documents/${d.id}/versions`, { token: a })).data;
    assert.strictEqual(vers.length, 1);
    assert.ok((await call(`/documents/${d.id}/versions/${vers[0].id}`, { token: a })).data.body.includes('Amoxicillin'));
    // Another clinic cannot read it; the public link can.
    assert.strictEqual((await call('/documents/' + d.id, { token: b })).status, 404);
    const pub = (await call('/public/doc/' + d.token)).data;
    assert.strictEqual(pub.doc_no, d.doc_no);
    assert.strictEqual(pub.status, 'active');
    // Sick leave uses the visit's days.
    const sl = (await call('/documents/' + (await call('/documents', { token: a, body: { kind: 'leave', visit_id: v.id } })).data.id, { token: a })).data;
    assert.match(sl.doc_no, /^SL-/);
    assert.ok(sl.body.includes('<b>2</b>'));
    await call(`/documents/${d.id}/cancel`, { token: a, body: {} });
    assert.strictEqual((await call('/public/doc/' + d.token)).data.status, 'cancelled');
    assert.strictEqual((await call('/documents/' + d.id, { token: a, method: 'PUT', body: { body: '<p>x</p>' } })).status, 409);
    // Templates: the clinic's own wording is used for the next document.
    await call('/doc-templates/custom', { token: a, method: 'PUT', body: { title: 'خطاب', body: '<p>السيد {اسم_المريض} ملف {رقم_الملف}<script>1</script></p>' } });
    const c = (await call('/documents/' + (await call('/documents', { token: a, body: { kind: 'custom', patient_id: pt.id } })).data.id, { token: a })).data;
    assert.strictEqual(c.body, `<p>السيد سعد خالد العمري ملف ${pt.file_no}</p>`);
  } finally { srv.close(); }
});

test('invoice correction: credit note for the old one, new invoice keeps the payment, chain stays valid', async () => {
  const { srv, call, a, pt, svc } = await ctx();
  try {
    const inv = (await call('/invoices', { token: a, body: { patient_id: pt.id, items: [{ service_id: svc.id, qty: 1, unit_price: 300 }], paid: 1e6, pay_method: 'مدى' } })).data;
    const rc = await call('/documents', { token: a, body: { kind: 'receipt', invoice_id: inv.id } });
    assert.strictEqual(rc.status, 200);
    const rcd = (await call('/documents/' + rc.data.id, { token: a })).data;
    assert.ok(rcd.body.includes('فقط لا غير') && rcd.body.includes(inv.invoice_no));
    assert.strictEqual((await call(`/invoices/${inv.id}/replace`, { token: a, body: { items: [{ service_id: svc.id, qty: 1, unit_price: 200 }] } })).status, 400);
    const r = (await call(`/invoices/${inv.id}/replace`, { token: a, body: { reason: 'سعر خاطئ', items: [{ service_id: svc.id, qty: 1, unit_price: 200 }] } })).data;
    assert.match(r.credit_note.invoice_no, /^CN-/);
    assert.ok(r.refund > 0);
    const old = (await call('/invoices/' + inv.id, { token: a })).data;
    assert.strictEqual(old.status, 'void');
    assert.strictEqual(old.links.credit_note.invoice_no, r.credit_note.invoice_no);
    assert.strictEqual(old.links.replaced_by.id, r.id);
    const fresh = (await call('/invoices/' + r.id, { token: a })).data;
    assert.strictEqual(fresh.status, 'paid');
    assert.strictEqual(fresh.links.replaces.id, inv.id);
    const cn = (await call('/invoices/' + r.credit_note.id, { token: a })).data;
    assert.strictEqual(cn.doc_type, 'credit');
    assert.strictEqual(cn.links.ref.id, inv.id);
    // Cancelling the new one issues a second credit note.
    const v = (await call(`/invoices/${r.id}/void`, { token: a, body: { reason: 'طلب المريض' } })).data;
    assert.match(v.credit_note.invoice_no, /^CN-\d{4}-00002$/);
    const db = require('../src/db');
    const cid = db.prepare('SELECT clinic_id FROM invoices WHERE id=?').get(inv.id).clinic_id;
    assert.ok(verifyChain(cid).ok);
    assert.ok(db.prepare('SELECT inv_xml FROM invoices WHERE id=?').get(r.credit_note.id).inv_xml.includes('>381<'));
  } finally { srv.close(); }
});
