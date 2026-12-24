// Runs the whole ZATCA phase-2 flow against ZATCA's developer sandbox with test data, and prints what ZATCA answered.
// No clinic data and no real account: the sandbox accepts OTP 123345 and the published test VAT number.
//   node scripts/zatca-sandbox-check.js            (all signature layouts)
//   node scripts/zatca-sandbox-check.js compact    (one layout)
const crypto = require('crypto');
const f = require('../src/fatoora');
const z = require('../src/zatca2');

const seller = { name: 'Eyadati Test Clinic', vat_number: '399999999900003', cr_number: '1010010000', street: 'King Fahd Road', building_no: '1234',
  district: 'Al Olaya', city: 'Riyadh', postal_code: '12345' };
// The compliance step accepts every layout; only reporting tells them apart, so each layout is reported too.
const styles = process.argv[2] ? [process.argv[2]] : ['selfclose', 'indented', 'compact'];
const zatca = f.api('sandbox');
const pad = (n) => String(n).padStart(2, '0');
const now = () => { const d = new Date(Date.now() + 3 * 3600e3); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };

function makeDoc(kind, n, chain, keyPem, certB64, style, zero) {
  const issued = now();
  const invoice = { doc_type: kind, invoice_no: `SBX-${n}`, issued_at: issued, subtotal: 200, discount: 0, vat_rate: zero ? 0 : 15, vat: zero ? 0 : 30, total: zero ? 200 : 230, pay_method: 'نقدي',
    ref_invoice_no: kind === 'invoice' ? null : 'SBX-1', credit_reason: kind === 'invoice' ? null : 'Price correction' };
  const items = [{ description: 'Consultation', qty: 1, unit_price: 200, line_total: 200 }];
  const xml = z.buildInvoiceXml({ invoice, items, seller, buyer: { name: 'Test Patient', national_id: zero ? '1234567890' : null, id_type: 'national' }, chain });
  const hash = z.invoiceHash(xml);
  const signed = f.signInvoice({ xml, hash, keyPem, certB64, style,
    qr: { sellerName: seller.name, vatNumber: seller.vat_number, timestamp: issued.replace(' ', 'T'), total: invoice.total, vat: invoice.vat } });
  return { xml: signed.xml, hash, uuid: chain.uuid };
}

(async () => {
  const keyPem = f.makeKey();
  const csr = f.buildCsr(keyPem, { env: 'sandbox', commonName: 'EGS1-Eyadati', serial: `1-Eyadati|2-1.0|3-${crypto.randomUUID()}`, vat: seller.vat_number,
    org: seller.name, unit: 'Main branch', invoiceType: '0100', address: 'Riyadh King Fahd Road 1234', category: 'Healthcare' });
  const c = await zatca.complianceCsid(csr, f.SANDBOX_OTP);
  console.log('compliance CSID:', c.status, c.ok ? `requestID ${c.data.requestID}` : JSON.stringify(c.data).slice(0, 600));
  if (!c.ok) process.exit(1);
  const cred = { token: c.data.binarySecurityToken, secret: c.data.secret };
  const certB64 = f.certFromToken(c.data.binarySecurityToken);
  console.log('certificate issuer:', f.certInfo(certB64).issuer);

  let best = null;
  for (const style of styles) {
    let pih = z.INITIAL_PIH;
    let allOk = true;
    for (const [i, kind] of ['invoice', 'credit', 'debit'].entries()) {
      const chain = { uuid: crypto.randomUUID(), icv: i + 1, pih };
      const doc = makeDoc(kind, i + 1, chain, keyPem, certB64, style);
      const r = await zatca.complianceInvoice(cred, doc);
      const s = f.summarize(r);
      if (s.status !== 'PASS' && s.status !== 'REPORTED') allOk = false;
      console.log(`[${style}] ${kind}:`, JSON.stringify(s));
      pih = doc.hash;
    }
    if (allOk && !best) best = style;
  }
  console.log('layout that passed:', best || 'none');

  const p = await zatca.productionCsid(cred, c.data.requestID);
  console.log('production CSID:', p.status, p.ok ? 'ok' : JSON.stringify(p.data).slice(0, 600));
  if (!p.ok) return;
  const pcred = { token: p.data.binarySecurityToken, secret: p.data.secret };
  const pcert = f.certFromToken(p.data.binarySecurityToken);
  const doc = makeDoc('invoice', 10, { uuid: crypto.randomUUID(), icv: 10, pih: z.INITIAL_PIH }, keyPem, pcert, best || styles[0]);
  const r = await zatca.report(pcred, doc);
  console.log('reporting:', JSON.stringify(f.summarize(r)));
  // A zero-rated invoice for a Saudi patient (VATEX-SA-HEA) and a credit note, both reported.
  const zdoc = makeDoc('invoice', 11, { uuid: crypto.randomUUID(), icv: 11, pih: doc.hash }, keyPem, pcert, best || styles[0], true);
  console.log('reporting zero-rated:', JSON.stringify(f.summarize(await zatca.report(pcred, zdoc))));
  const cdoc = makeDoc('credit', 12, { uuid: crypto.randomUUID(), icv: 12, pih: zdoc.hash }, keyPem, pcert, best || styles[0]);
  console.log('reporting credit note:', JSON.stringify(f.summarize(await zatca.report(pcred, cdoc))));
})().catch((e) => { console.error('failed:', e.message); process.exit(1); });
