const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-fatoora-'));
process.env.FATOORA_AUTO = '0';
const { app, fatoora } = require('../src/server');
const f = require('../src/fatoora');
const z = require('../src/zatca2');
const db = require('../src/db');

// A stand-in for ZATCA's certificate (the real one comes from the Fatoora portal).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zcert-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:secp256k1', '-nodes', '-days', '30', '-subj', '/CN=eInvoicing',
  '-keyout', path.join(tmp, 'k.pem'), '-out', path.join(tmp, 'c.pem')], { stdio: 'ignore' });
const certB64 = fs.readFileSync(path.join(tmp, 'c.pem'), 'utf8').replace(/-----[^-]+-----|\s/g, '');
const token = Buffer.from(certB64).toString('base64');

// Fake ZATCA: records each call and answers like the sandbox.
const calls = [];
let reportAnswer = { status: 200, body: { reportingStatus: 'REPORTED', validationResults: { status: 'PASS', warningMessages: [], errorMessages: [] } } };
fatoora().setFetch(async (url, opts) => {
  const p = new URL(url).pathname.split('/developer-portal')[1];
  const body = JSON.parse(opts.body);
  calls.push({ p, headers: opts.headers, body });
  const json = (status, data) => ({ status, text: async () => JSON.stringify(data) });
  if (p === '/compliance') return opts.headers.OTP === '123345' ? json(200, { requestID: 42, binarySecurityToken: token, secret: 's1' }) : json(400, {});
  if (p === '/compliance/invoices') return json(200, { reportingStatus: 'REPORTED', validationResults: { status: 'PASS', warningMessages: [], errorMessages: [] } });
  if (p === '/production/csids') return json(200, { requestID: 43, binarySecurityToken: token, secret: 's2' });
  if (p === '/invoices/reporting/single') return json(reportAnswer.status, reportAnswer.body);
  return json(404, {});
});

async function ctx() {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (p, { token: t, body, method } = {}) => {
    const r = await fetch(base + '/api' + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data };
  };
  const n = Math.random().toString(36).slice(2, 8);
  const a = (await call('/signup', { body: { clinicName: 'F' + n, adminName: 'Admin', email: `${n}@f.sa`, password: 'password1' } })).data.token;
  return { srv, call, a };
}

test('a clinic links to Fatoora, then every invoice is signed with a phase-2 QR and reported', async () => {
  const { srv, call, a } = await ctx();
  try {
    let r = await call('/fatoora/onboard', { token: a, body: { env: 'sandbox' } });
    assert.strictEqual(r.status, 400, 'needs the national address first');

    const me = (await call('/me', { token: a })).data;
    await call('/clinic', { token: a, method: 'PUT', body: { ...me.clinic, vat_number: '310123456700003', cr_number: '1010010000', street: 'King Fahd Road', building_no: '1234', district: 'Olaya', city: 'Riyadh', postal_code: '12345' } });
    r = await call('/fatoora/onboard', { token: a, body: { env: 'sandbox' } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.deepStrictEqual(r.data.checks.map((c) => c.kind), ['invoice', 'credit', 'debit']);
    assert.ok(calls.some((c) => c.p === '/production/csids' && c.headers.Authorization === 'Basic ' + Buffer.from(`${token}:s1`).toString('base64')));
    const csr = Buffer.from(calls.find((c) => c.p === '/compliance').body.csr, 'base64').toString();
    assert.match(csr, /BEGIN CERTIFICATE REQUEST/);

    const status = (await call('/fatoora', { token: a })).data;
    assert.strictEqual(status.egs.status, 'active');
    assert.ok(!('private_key' in status.egs) && !('prod_secret' in status.egs), 'secrets never leave the server');

    const pt = (await call('/patients', { token: a, body: { name: 'سارة علي', phone: '0551112223', gender: 'أنثى' } })).data;
    const svc = (await call('/services', { token: a })).data[0];
    const inv = (await call('/invoices', { token: a, body: { patient_id: pt.id, items: [{ service_id: svc.id, qty: 1 }], paid: 0 } })).data;
    const row = db.prepare('SELECT * FROM invoices WHERE id=?').get(inv.id);
    assert.strictEqual(row.zatca_status, 'pending');
    assert.match(row.signed_xml, /<ds:SignatureValue>/);
    // In the sandbox the copy sent to ZATCA carries ZATCA's test VAT number; the chain copy keeps the clinic's own.
    assert.match(row.inv_xml, /<cbc:CompanyID>310123456700003<\/cbc:CompanyID>/);
    assert.match(row.signed_xml, /<cbc:CompanyID>399999999900003<\/cbc:CompanyID>/);
    assert.ok(row.zatca_hash && row.zatca_hash !== row.inv_hash);
    assert.ok(row.signed_xml.includes(`<ds:DigestValue>${row.zatca_hash}</ds:DigestValue>`));
    // QR tags 1-9; tag 7 is the signature over the invoice hash, made with the clinic's own key.
    const q = Buffer.from(row.qr, 'base64');
    const tags = {};
    for (let i = 0; i < q.length; i += 2 + q[i + 1]) tags[q[i]] = q.subarray(i + 2, i + 2 + q[i + 1]);
    assert.deepStrictEqual(Object.keys(tags).map(Number), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.strictEqual(tags[6].toString(), row.zatca_hash);
    assert.strictEqual(tags[2].toString(), '399999999900003');
    const egs = db.prepare('SELECT private_key FROM zatca_egs').get();
    assert.ok(crypto.verify('sha256', Buffer.from(row.zatca_hash, 'base64'), crypto.createPublicKey(egs.private_key), Buffer.from(tags[7].toString(), 'base64')));
    // Removing the signature parts gives back exactly the hashed invoice.
    const unsigned = row.signed_xml.replace(/^<\?xml[^>]*>\n/, '').replace(/<ext:UBLExtensions>.*<\/ext:UBLExtensions>/s, '')
      .replace(/<cac:AdditionalDocumentReference><cbc:ID>QR<\/cbc:ID>.*?<\/cac:AdditionalDocumentReference>/s, '').replace(/<cac:Signature>.*?<\/cac:Signature>/s, '');
    assert.strictEqual(z.invoiceHash(unsigned), row.zatca_hash);

    r = await call('/fatoora/report', { token: a, body: {} });
    assert.strictEqual(r.data.reported, 1);
    const sent = calls.filter((c) => c.p === '/invoices/reporting/single').pop();
    assert.strictEqual(sent.headers['Clearance-Status'], '0');
    assert.strictEqual(sent.body.invoiceHash, row.zatca_hash);
    assert.strictEqual(Buffer.from(sent.body.invoice, 'base64').toString(), row.signed_xml);
    assert.strictEqual(db.prepare('SELECT zatca_status FROM invoices WHERE id=?').get(inv.id).zatca_status, 'reported');

    // A rejected invoice stays visible with ZATCA's reason; an outage keeps it queued.
    reportAnswer = { status: 400, body: { reportingStatus: 'NOT_REPORTED', validationResults: { status: 'ERROR', errorMessages: [{ code: 'BR-KSA-37', message: 'bad' }], warningMessages: [] } } };
    const inv2 = (await call('/invoices', { token: a, body: { patient_id: pt.id, items: [{ service_id: svc.id, qty: 1 }], paid: 0 } })).data;
    reportAnswer = { status: 503, body: {} };
    await call('/fatoora/report', { token: a, body: {} });
    assert.strictEqual(db.prepare('SELECT zatca_status FROM invoices WHERE id=?').get(inv2.id).zatca_status, 'pending');
    reportAnswer = { status: 400, body: { reportingStatus: 'NOT_REPORTED', validationResults: { status: 'ERROR', errorMessages: [{ code: 'BR-KSA-37', message: 'bad' }], warningMessages: [] } } };
    await call('/fatoora/report', { token: a, body: {} });
    const s2 = (await call('/fatoora', { token: a })).data;
    assert.strictEqual(s2.counts.rejected, 1);
    assert.strictEqual(s2.problems[0].zatca_response.errors[0], 'BR-KSA-37: bad');
  } finally { srv.close(); }
});

test('the CSR carries the fields ZATCA reads', () => {
  const key = f.makeKey();
  const pem = f.buildCsr(key, { env: 'production', commonName: 'EGS-x', serial: '1-A|2-B|3-C', vat: '399999999900003', org: 'Clinic', unit: 'Main', invoiceType: '0100', address: 'Riyadh', category: 'Healthcare' });
  const der = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');
  assert.ok(der.includes(Buffer.from('ZATCA-Code-Signing')));
  assert.ok(der.includes(Buffer.from('399999999900003')));
  assert.ok(der.includes(Buffer.from('1-A|2-B|3-C')));
});

test('a failed re-link keeps the clinic signing with its current certificate', async () => {
  const { srv, call, a } = await ctx();
  try {
    const me = (await call('/me', { token: a })).data;
    await call('/clinic', { token: a, method: 'PUT', body: { ...me.clinic, vat_number: '399999999900003', cr_number: '1010010000', street: 'King Fahd Road', building_no: '1234', district: 'Olaya', city: 'Riyadh', postal_code: '12345' } });
    assert.strictEqual((await call('/fatoora/onboard', { token: a, body: { env: 'sandbox' } })).status, 200);
    const r = await call('/fatoora/onboard', { token: a, body: { env: 'simulation', otp: '000000' } });
    assert.strictEqual(r.status, 502);
    const s = (await call('/fatoora', { token: a })).data;
    assert.strictEqual(s.egs.status, 'active');
    assert.strictEqual(s.egs.env, 'sandbox');
    assert.ok(s.egs.last_error);
  } finally { srv.close(); }
});
