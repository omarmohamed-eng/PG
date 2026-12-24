// ZATCA e-invoicing phase 2 (integration) groundwork: UBL 2.1 invoice XML, invoice hash, and the hash chain
// (ICV counter + previous invoice hash). Kept free of app code so other products (the gym) can reuse it.
//
// What is here works without a ZATCA account. What still needs the clinic's onboarding on the Fatoora portal
// (an OTP from the portal, then a CSID certificate): the XAdES signature, phase-2 QR tags 6-9, and reporting
// each simplified invoice to ZATCA within 24 hours. Check output with ZATCA's SDK validator before going live.
//
// The XML is written already in canonical form (C14N: no declaration, no self-closing tags, no whitespace between
// elements), without UBLExtensions, cac:Signature and the QR reference: that is the exact input ZATCA hashes.
const crypto = require('crypto');

// First invoice in a chain: base64 of the hex SHA-256 of "0", as ZATCA specifies.
const INITIAL_PIH = Buffer.from(crypto.createHash('sha256').update('0').digest('hex')).toString('base64');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
const amt = (n) => Number(n || 0).toFixed(2);
const el = (tag, content, attrs = {}) => {
  const a = Object.keys(attrs).sort().map((k) => ` ${k}="${esc(attrs[k]).replace(/"/g, '&quot;')}"`).join('');
  return `<${tag}${a}>${content}</${tag}>`;
};
const txt = (tag, value, attrs) => el(tag, esc(value), attrs);
const money = (tag, value) => txt(tag, amt(value), { currencyID: 'SAR' });

// Tax category per UBL/ZATCA: S standard, Z zero-rated (private healthcare for citizens: VATEX-SA-HEA).
function taxCategory(tag, rate, withReason = true) {
  const zero = Number(rate) === 0;
  return el(tag, txt('cbc:ID', zero ? 'Z' : 'S', { schemeAgencyID: '6', schemeID: 'UN/ECE 5305' }) + txt('cbc:Percent', amt(rate))
    + (zero && withReason ? txt('cbc:TaxExemptionReasonCode', 'VATEX-SA-HEA') + txt('cbc:TaxExemptionReason', 'Private healthcare to citizen') : '')
    + el('cac:TaxScheme', txt('cbc:ID', 'VAT', { schemeAgencyID: '6', schemeID: 'UN/ECE 5153' })));
}

const PAYMENT_CODE = { 'نقدي': '10', 'مدى': '48', 'بطاقة': '48', 'تحويل': '42', 'Apple Pay': '48' };

/**
 * invoice: { doc_type ('invoice' | 'credit' | 'debit'), ref_invoice_no and credit_reason for a credit note, invoice_no, issued_at 'YYYY-MM-DD HH:MM:SS' (Riyadh), subtotal, discount, vat_rate, vat, total, paid, pay_method }
 * items:   [{ description, qty, unit_price, line_total }]
 * seller:  { name, vat_number, cr_number, street, building_no, district, city, postal_code }
 * buyer:   { name, national_id, id_type } (optional for simplified invoices; the ID is required when VAT is zero-rated)
 * chain:   { uuid, icv, pih }
 */
function buildInvoiceXml({ invoice, items, seller, buyer, chain }) {
  const [date, time] = String(invoice.issued_at).split(' ');
  const rate = Number(invoice.vat_rate);
  const credit = invoice.doc_type === 'credit';
  const note = credit || invoice.doc_type === 'debit'; // credit and debit notes point at the original invoice and give a reason
  const lines = items.map((it, i) => {
    const lineVat = Math.round(Number(it.line_total) * rate) / 100;
    return el('cac:InvoiceLine', txt('cbc:ID', i + 1) + txt('cbc:InvoicedQuantity', it.qty, { unitCode: 'PCE' }) + money('cbc:LineExtensionAmount', it.line_total)
      + el('cac:TaxTotal', money('cbc:TaxAmount', lineVat) + money('cbc:RoundingAmount', Number(it.line_total) + lineVat))
      + el('cac:Item', txt('cbc:Name', it.description) + taxCategory('cac:ClassifiedTaxCategory', rate, false))
      + el('cac:Price', money('cbc:PriceAmount', it.unit_price)));
  }).join('');
  const taxable = Number(invoice.subtotal) - Number(invoice.discount || 0);
  const address = el('cac:PostalAddress', txt('cbc:StreetName', seller.street || seller.address || '') + txt('cbc:BuildingNumber', seller.building_no || '')
    + txt('cbc:CitySubdivisionName', seller.district || '') + txt('cbc:CityName', seller.city || '') + txt('cbc:PostalZone', seller.postal_code || '')
    + el('cac:Country', txt('cbc:IdentificationCode', 'SA')));
  return el('Invoice',
    txt('cbc:ProfileID', 'reporting:1.0') + txt('cbc:ID', invoice.invoice_no) + txt('cbc:UUID', chain.uuid)
    + txt('cbc:IssueDate', date) + txt('cbc:IssueTime', (time || '00:00:00').slice(0, 8))
    + txt('cbc:InvoiceTypeCode', credit ? '381' : invoice.doc_type === 'debit' ? '383' : '388', { name: '0200000' }) // 388 invoice, 381 credit, 383 debit; 02 = simplified (B2C)
    + txt('cbc:DocumentCurrencyCode', 'SAR') + txt('cbc:TaxCurrencyCode', 'SAR')
    + (note ? el('cac:BillingReference', el('cac:InvoiceDocumentReference', txt('cbc:ID', invoice.ref_invoice_no || ''))) : '')
    + el('cac:AdditionalDocumentReference', txt('cbc:ID', 'ICV') + txt('cbc:UUID', chain.icv))
    + el('cac:AdditionalDocumentReference', txt('cbc:ID', 'PIH') + el('cac:Attachment', txt('cbc:EmbeddedDocumentBinaryObject', chain.pih, { mimeCode: 'text/plain' })))
    + el('cac:AccountingSupplierParty', el('cac:Party',
      el('cac:PartyIdentification', txt('cbc:ID', seller.cr_number || '', { schemeID: 'CRN' })) + address
      + el('cac:PartyTaxScheme', txt('cbc:CompanyID', seller.vat_number || '') + el('cac:TaxScheme', txt('cbc:ID', 'VAT')))
      + el('cac:PartyLegalEntity', txt('cbc:RegistrationName', seller.name))))
    + el('cac:AccountingCustomerParty', el('cac:Party',
      // Zero-rated healthcare for citizens (VATEX-SA-HEA) must name the buyer's national ID (BR-KSA-49).
      (buyer && buyer.national_id ? el('cac:PartyIdentification', txt('cbc:ID', buyer.national_id, { schemeID: buyer.id_type === 'iqama' ? 'IQA' : buyer.id_type === 'passport' ? 'PAS' : 'NAT' })) : '')
      + el('cac:PartyLegalEntity', txt('cbc:RegistrationName', (buyer && buyer.name) || ''))))
    + el('cac:Delivery', txt('cbc:ActualDeliveryDate', date))
    + el('cac:PaymentMeans', txt('cbc:PaymentMeansCode', PAYMENT_CODE[invoice.pay_method] || '10') + (note ? txt('cbc:InstructionNote', invoice.credit_reason || 'Correction') : ''))
    + (Number(invoice.discount) > 0 ? el('cac:AllowanceCharge', txt('cbc:ChargeIndicator', 'false') + txt('cbc:AllowanceChargeReason', 'discount')
      + money('cbc:Amount', invoice.discount) + taxCategory('cac:TaxCategory', rate, false)) : '')
    + el('cac:TaxTotal', money('cbc:TaxAmount', invoice.vat))
    + el('cac:TaxTotal', money('cbc:TaxAmount', invoice.vat) + el('cac:TaxSubtotal', money('cbc:TaxableAmount', taxable) + money('cbc:TaxAmount', invoice.vat) + taxCategory('cac:TaxCategory', rate)))
    + el('cac:LegalMonetaryTotal', money('cbc:LineExtensionAmount', invoice.subtotal) + money('cbc:TaxExclusiveAmount', taxable)
      + money('cbc:TaxInclusiveAmount', invoice.total) + money('cbc:AllowanceTotalAmount', invoice.discount || 0)
      + money('cbc:PrepaidAmount', 0) + money('cbc:PayableAmount', invoice.total))
    + lines,
    {
      xmlns: 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
      'xmlns:cac': 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
      'xmlns:cbc': 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
      'xmlns:ext': 'urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2',
    });
}

// ZATCA invoice hash: base64 of the raw SHA-256 of the canonical XML.
const invoiceHash = (xml) => crypto.createHash('sha256').update(xml, 'utf8').digest('base64');

// What a seller still needs on file before phase 2 can go live.
function readiness(seller) {
  return [
    ['vat_number', /^3\d{13}3$/.test(seller.vat_number || '')],
    ['cr_number', /^\d{10}$/.test(seller.cr_number || '')],
    ['street', !!(seller.street || seller.address)],
    ['building_no', /^\d{4}$/.test(seller.building_no || '')],
    ['district', !!seller.district],
    ['city', !!seller.city],
    ['postal_code', /^\d{5}$/.test(seller.postal_code || '')],
  ].map(([field, ok]) => ({ field, ok }));
}

module.exports = { INITIAL_PIH, buildInvoiceXml, invoiceHash, readiness };
