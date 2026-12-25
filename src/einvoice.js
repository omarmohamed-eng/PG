// Links each invoice into the clinic's ZATCA hash chain (UUID, ICV counter, previous hash, own hash).
const crypto = require('crypto');
const db = require('./db');
const { INITIAL_PIH, buildInvoiceXml, invoiceHash } = require('./zatca2');

function invoiceXml(inv, chain) {
  const items = db.prepare('SELECT description,qty,unit_price,line_total FROM invoice_items WHERE invoice_id=? ORDER BY id').all(inv.id);
  const seller = db.prepare('SELECT * FROM clinics WHERE id=?').get(inv.clinic_id);
  const buyer = db.prepare('SELECT name, national_id, id_type FROM patients WHERE id=?').get(inv.patient_id);
  const ref = inv.ref_invoice_id ? db.prepare('SELECT invoice_no FROM invoices WHERE id=?').get(inv.ref_invoice_id) : null;
  return buildInvoiceXml({ invoice: { ...inv, ref_invoice_no: ref && ref.invoice_no }, items, seller, buyer, chain: chain || { uuid: inv.uuid, icv: inv.icv, pih: inv.pih } });
}

// Call inside the transaction that created the invoice, after its items are saved.
function chainInvoice(invoiceId) {
  const inv = db.prepare('SELECT * FROM invoices WHERE id=?').get(invoiceId);
  if (!inv || inv.icv) return inv;
  const prev = db.prepare('SELECT icv, inv_hash FROM invoices WHERE clinic_id=? AND icv IS NOT NULL ORDER BY icv DESC LIMIT 1').get(inv.clinic_id);
  const chain = { uuid: crypto.randomUUID(), icv: prev ? prev.icv + 1 : 1, pih: prev ? prev.inv_hash : INITIAL_PIH };
  const xml = invoiceXml(inv, chain);
  const hash = invoiceHash(xml);
  db.prepare('UPDATE invoices SET uuid=?, icv=?, pih=?, inv_hash=?, inv_xml=? WHERE id=?').run(chain.uuid, chain.icv, chain.pih, hash, xml, inv.id);
  const out = { ...inv, ...chain, inv_hash: hash, inv_xml: xml };
  if (signer) signer(out); // phase 2: sign and queue for reporting once the clinic is linked to Fatoora
  return out;
}
let signer = null;
const setSigner = (fn) => { signer = fn; };

// Invoices made before the chain existed: link them in the order they were issued.
function backfill() {
  const ids = db.prepare('SELECT id FROM invoices WHERE icv IS NULL ORDER BY clinic_id, issued_at, id').all();
  if (ids.length) db.transaction(() => ids.forEach((r) => chainInvoice(r.id)))();
  return ids.length;
}

// Recompute every hash and check each invoice points at the one before it.
function verifyChain(clinicId) {
  const rows = db.prepare('SELECT * FROM invoices WHERE clinic_id=? AND icv IS NOT NULL ORDER BY icv').all(clinicId);
  let prevHash = INITIAL_PIH;
  for (const [i, inv] of rows.entries()) {
    if (inv.icv !== i + 1 || inv.pih !== prevHash || invoiceHash(inv.inv_xml || '') !== inv.inv_hash) return { ok: false, count: rows.length, brokenAt: inv.invoice_no };
    prevHash = inv.inv_hash;
  }
  return { ok: true, count: rows.length, last: rows.length ? { icv: rows[rows.length - 1].icv, hash: prevHash } : null };
}

module.exports = { chainInvoice, backfill, verifyChain, invoiceXml, setSigner };
