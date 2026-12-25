// Fatoora phase 2 inside the clinic app: link a clinic's device to ZATCA, sign every new invoice and credit note, and
// report the signed copies to ZATCA in the background (simplified invoices must reach ZATCA within 24 hours).
const crypto = require('crypto');
const db = require('./db');
const f = require('./fatoora');
const z = require('./zatca2');
const einvoice = require('./einvoice');

const DONE = ['PASS', 'REPORTED', 'CLEARED', 'ACCEPTED'];
const EGS_FIELDS = 'clinic_id, env, status, egs_serial, cert_valid_to, checks, last_error, onboarded_at, updated_at';

module.exports = function mount(app, { auth, role, wrap, HttpError, audit, nowLocal }) {
  let fetchImpl = (...a) => globalThis.fetch(...a);
  const egsOf = (cid) => db.prepare('SELECT * FROM zatca_egs WHERE clinic_id=?').get(cid);
  const clinicOf = (cid) => db.prepare('SELECT * FROM clinics WHERE id=?').get(cid);
  const issueTs = (issuedAt) => String(issuedAt).replace(' ', 'T').slice(0, 19);

  /* ---------- signing, called by einvoice right after an invoice joins the chain ---------- */
  function sign(inv) {
    const egs = egsOf(inv.clinic_id);
    if (!egs || egs.status !== 'active') return;
    const c = clinicOf(inv.clinic_id);
    let xml = inv.inv_xml;
    let hash = inv.inv_hash;
    let vat = c.vat_number;
    if (egs.env === 'sandbox') { // sandbox copies carry ZATCA's test VAT number; the chain copy keeps the clinic's own
      vat = f.SANDBOX_VAT;
      xml = xml.split(`<cbc:CompanyID>${c.vat_number}</cbc:CompanyID>`).join(`<cbc:CompanyID>${vat}</cbc:CompanyID>`);
      hash = z.invoiceHash(xml);
    }
    const out = f.signInvoice({ xml, hash, keyPem: egs.private_key, certB64: f.certFromToken(egs.prod_token),
      qr: { sellerName: c.name, vatNumber: vat, timestamp: issueTs(inv.issued_at), total: inv.total, vat: inv.vat } });
    db.prepare("UPDATE invoices SET signed_xml=?, qr=?, zatca_hash=?, zatca_status='pending' WHERE id=?").run(out.xml, out.qr, hash === inv.inv_hash ? null : hash, inv.id);
  }
  einvoice.setSigner(sign);

  /* ---------- onboarding: CSR -> compliance certificate -> sample checks -> production certificate ---------- */
  function sampleDoc(kind, n, chain, c, keyPem, certB64) {
    const issued = nowLocal();
    const invoice = { doc_type: kind, invoice_no: `TEST-${n}`, issued_at: issued, subtotal: 100, discount: 0, vat_rate: 15, vat: 15, total: 115,
      pay_method: 'نقدي', ref_invoice_no: kind === 'invoice' ? null : 'TEST-1', credit_reason: kind === 'invoice' ? null : 'تصحيح السعر' };
    const xml = z.buildInvoiceXml({ invoice, items: [{ description: 'كشف', qty: 1, unit_price: 100, line_total: 100 }], seller: c, buyer: { name: 'مريض تجريبي' }, chain });
    const hash = z.invoiceHash(xml);
    const signed = f.signInvoice({ xml, hash, keyPem, certB64,
      qr: { sellerName: c.name, vatNumber: c.vat_number, timestamp: issueTs(issued), total: invoice.total, vat: invoice.vat } });
    return { xml: signed.xml, hash, uuid: chain.uuid };
  }

  async function onboard(cid, env, otp) {
    const real = clinicOf(cid);
    const c = env === 'sandbox' ? { ...real, vat_number: f.SANDBOX_VAT } : real;
    if (z.readiness(real).some((r) => !r.ok)) throw new HttpError(400, 'أكمل بيانات المنشأة والعنوان الوطني أولاً من تبويب بيانات العيادة');
    const save = (fields) => {
      const cols = Object.keys(fields);
      db.prepare(`INSERT INTO zatca_egs (clinic_id, ${cols.join(',')}, updated_at) VALUES (?, ${cols.map(() => '?').join(',')}, ?)
        ON CONFLICT(clinic_id) DO UPDATE SET ${cols.map((k) => `${k}=excluded.${k}`).join(',')}, updated_at=excluded.updated_at`).run(cid, ...cols.map((k) => fields[k]), nowLocal());
    };
    // A clinic that is already linked keeps signing with its current certificate until the new link fully succeeds.
    const wasActive = egsOf(cid)?.status === 'active';
    const failWith = (msg) => { save(wasActive ? { last_error: msg } : { env, status: 'failed', last_error: msg }); return new HttpError(502, msg); };
    const zatca = f.api(env, fetchImpl);
    const keyPem = f.makeKey();
    const serial = `1-Eyadati|2-1.0|3-${crypto.randomUUID()}`;
    const csr = f.buildCsr(keyPem, { env, commonName: `EGS-${c.slug || cid}`, serial, vat: c.vat_number, org: c.name_en || c.name, unit: 'Main Branch',
      invoiceType: '0100', address: [c.building_no, c.street, c.district, c.city].filter(Boolean).join(' ').slice(0, 120), category: 'Healthcare' });

    let r;
    try { r = await zatca.complianceCsid(csr, otp); } catch (e) { throw failWith('تعذر الاتصال ببوابة فاتورة: ' + e.message); }
    if (!r.ok) throw failWith(r.status === 400 || r.status === 401 ? 'رفضت بوابة فاتورة الطلب. تأكد من رمز OTP (صالح لساعة واحدة) ومن الرقم الضريبي' : `ردت بوابة فاتورة برمز ${r.status}`);
    const cred = { token: r.data.binarySecurityToken, secret: r.data.secret };
    const requestId = String(r.data.requestID);

    // ZATCA checks one sample of every document type this device will issue (simplified invoice, credit and debit note).
    const certB64 = f.certFromToken(cred.token);
    const checks = [];
    let pih = z.INITIAL_PIH;
    for (const [i, kind] of ['invoice', 'credit', 'debit'].entries()) {
      const doc = sampleDoc(kind, i + 1, { uuid: crypto.randomUUID(), icv: i + 1, pih }, c, keyPem, certB64);
      let s;
      try { s = f.summarize(await zatca.complianceInvoice(cred, doc)); } catch (e) { s = { status: 'ERROR', errors: [e.message], warnings: [] }; }
      checks.push({ kind, ...s });
      pih = doc.hash;
    }
    const bad = checks.find((x) => !DONE.includes(x.status));
    if (bad) save({ checks: JSON.stringify(checks) });
    if (bad) throw failWith(`لم يجتز نموذج ${bad.kind} فحص الهيئة: ${(bad.errors[0] || bad.status)}`);

    try { r = await zatca.productionCsid(cred, requestId); } catch (e) { throw failWith('تعذر الاتصال ببوابة فاتورة: ' + e.message); }
    if (!r.ok) throw failWith(`تعذر إصدار شهادة الإنتاج (رمز ${r.status})`);
    let validTo = null;
    try { validTo = new Date(f.certInfo(f.certFromToken(r.data.binarySecurityToken)).validTo).toISOString().slice(0, 10); } catch { /* keep null */ }
    save({ env, status: 'active', private_key: keyPem, csr, egs_serial: serial, compliance_token: cred.token, compliance_secret: cred.secret,
      compliance_request_id: requestId, prod_token: r.data.binarySecurityToken, prod_secret: r.data.secret, cert_valid_to: validTo,
      checks: JSON.stringify(checks), onboarded_at: nowLocal(), last_error: null });
    return { checks };
  }

  /* ---------- reporting ---------- */
  let running = null;
  async function reportPending(cid) {
    if (running) return running;
    running = (async () => {
      const out = { reported: 0, warning: 0, rejected: 0, failed: 0 };
      const rows = db.prepare(`SELECT i.id, i.clinic_id, i.uuid, COALESCE(i.zatca_hash, i.inv_hash) inv_hash, i.signed_xml FROM invoices i
        JOIN zatca_egs e ON e.clinic_id=i.clinic_id AND e.status='active'
        WHERE i.zatca_status='pending' AND i.signed_xml IS NOT NULL ${cid ? 'AND i.clinic_id=?' : ''} ORDER BY i.clinic_id, i.icv LIMIT 200`).all(...(cid ? [cid] : []));
      for (const row of rows) {
        const egs = egsOf(row.clinic_id);
        let res;
        try {
          res = await f.api(egs.env, fetchImpl).report({ token: egs.prod_token, secret: egs.prod_secret }, { hash: row.inv_hash, uuid: row.uuid, xml: row.signed_xml });
        } catch (e) {
          db.prepare('UPDATE invoices SET zatca_tries=zatca_tries+1, zatca_response=? WHERE id=?').run(JSON.stringify({ status: 'ERROR', errors: [e.message], warnings: [] }), row.id);
          out.failed++;
          continue;
        }
        const s = f.summarize(res);
        let status = null;
        if (res.status === 200 || res.status === 202) status = s.warnings.length ? 'warning' : 'reported';
        else if (res.status === 400) status = 'rejected';
        if (status) {
          db.prepare('UPDATE invoices SET zatca_status=?, zatca_response=?, zatca_reported_at=?, zatca_tries=zatca_tries+1 WHERE id=?')
            .run(status, JSON.stringify(s), status === 'rejected' ? null : nowLocal(), row.id);
          out[status]++;
        } else {
          // 401 (certificate), 429 or a ZATCA outage: keep it queued and say why.
          db.prepare('UPDATE invoices SET zatca_tries=zatca_tries+1, zatca_response=? WHERE id=?').run(JSON.stringify(s), row.id);
          if (res.status === 401) db.prepare('UPDATE zatca_egs SET last_error=?, updated_at=? WHERE clinic_id=?').run('رفضت الهيئة شهادة الجهاز. أعد ربط العيادة', nowLocal(), row.clinic_id);
          out.failed++;
        }
      }
      return out;
    })();
    try { return await running; } finally { running = null; }
  }
  if (process.env.FATOORA_AUTO !== '0') setInterval(() => reportPending().catch((e) => console.error('fatoora report', e.message)), 60 * 1000).unref();

  /* ---------- API ---------- */
  app.get('/api/fatoora', auth, role('admin', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const egs = db.prepare(`SELECT ${EGS_FIELDS} FROM zatca_egs WHERE clinic_id=?`).get(cid) || { status: 'none' };
    const counts = Object.fromEntries(db.prepare("SELECT zatca_status s, COUNT(*) n FROM invoices WHERE clinic_id=? AND icv IS NOT NULL GROUP BY zatca_status").all(cid).map((r) => [r.s, r.n]));
    const late = db.prepare(`SELECT COUNT(*) n FROM invoices WHERE clinic_id=? AND zatca_status='pending' AND issued_at < datetime(?, '-20 hours')`).get(cid, nowLocal()).n;
    const problems = db.prepare(`SELECT id, invoice_no, doc_type, issued_at, zatca_status, zatca_response FROM invoices
      WHERE clinic_id=? AND (zatca_status IN ('rejected','warning') OR (zatca_status='pending' AND zatca_tries>0)) ORDER BY id DESC LIMIT 10`).all(cid)
      .map((p) => ({ ...p, zatca_response: p.zatca_response ? JSON.parse(p.zatca_response) : null }));
    return {
      readiness: z.readiness(clinicOf(cid)), chain: einvoice.verifyChain(cid),
      egs: { ...egs, checks: egs.checks ? JSON.parse(egs.checks) : null }, counts, late, problems,
    };
  }));

  app.post('/api/fatoora/onboard', auth, role('admin'), wrap(async (req) => {
    if (require('./country').current() !== 'SA') throw new HttpError(400, 'الربط مع هيئة الزكاة للعيادات في السعودية فقط');
    const env = String(req.body?.env || 'sandbox');
    if (!f.ENVS[env]) throw new HttpError(400, 'بيئة غير معروفة');
    const otp = env === 'sandbox' ? f.SANDBOX_OTP : String(req.body?.otp || '').trim();
    if (!/^\d{6}$/.test(otp)) throw new HttpError(400, 'اكتب رمز OTP المكون من 6 أرقام من بوابة فاتورة');
    const out = await onboard(req.user.clinic_id, env, otp);
    audit(req, 'fatoora_onboard', 'clinic', req.user.clinic_id);
    return { ok: true, ...out };
  }));

  app.post('/api/fatoora/report', auth, role('admin', 'accountant'), wrap(async (req) => reportPending(req.user.clinic_id)));

  app.post('/api/fatoora/disconnect', auth, role('admin'), wrap((req) => {
    db.prepare('DELETE FROM zatca_egs WHERE clinic_id=?').run(req.user.clinic_id);
    audit(req, 'fatoora_disconnect', 'clinic', req.user.clinic_id);
    return { ok: true };
  }));

  app.post('/api/invoices/:id/fatoora-resend', auth, role('admin', 'accountant'), wrap(async (req) => {
    const inv = db.prepare('SELECT id, zatca_status, signed_xml FROM invoices WHERE id=? AND clinic_id=?').get(req.params.id, req.user.clinic_id);
    if (!inv || !inv.signed_xml) throw new HttpError(404, 'الفاتورة غير موقعة');
    if (['reported', 'warning'].includes(inv.zatca_status)) throw new HttpError(409, 'الفاتورة مرسلة بالفعل');
    db.prepare("UPDATE invoices SET zatca_status='pending' WHERE id=?").run(inv.id);
    return reportPending(req.user.clinic_id);
  }));

  return {
    sign, onboard, reportPending,
    setFetch: (fn) => { fetchImpl = fn; },
    alerts: (cid) => {
      const r = db.prepare(`SELECT SUM(zatca_status='rejected') rejected, SUM(zatca_status='pending' AND issued_at < datetime(?, '-20 hours')) late
        FROM invoices WHERE clinic_id=?`).get(nowLocal(), cid);
      return { zatcaRejected: r.rejected || 0, zatcaLate: r.late || 0 };
    },
  };
};
