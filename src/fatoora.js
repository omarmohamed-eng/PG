// ZATCA e-invoicing phase 2 (integration): device onboarding and invoice signing, without app code so the gym can
// reuse it.
//
//   1. makeKey + buildCsr      -> a secp256k1 key and the CSR ZATCA asks for
//   2. api.complianceCsid      -> compliance certificate (needs the OTP from the Fatoora portal; the sandbox takes 123345)
//   3. api.complianceInvoice   -> ZATCA checks one sample of each document type the device will issue
//   4. api.productionCsid      -> production certificate used to sign and report real invoices
//   5. signInvoice             -> XAdES signature, signed XML and the phase-2 QR (tags 1-9)
//   6. api.report / api.clear  -> simplified invoices are reported within 24 hours, standard ones cleared first
//
// The invoice XML comes from zatca2.buildInvoiceXml (already canonical, without extensions, signature or QR), so its
// hash is the hash ZATCA computes after removing those parts again.
const crypto = require('crypto');

const ENVS = {
  sandbox: { url: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal', template: 'TSTZATCA-Code-Signing' },
  simulation: { url: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation', template: 'PREZATCA-Code-Signing' },
  production: { url: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/core', template: 'ZATCA-Code-Signing' },
};
const SANDBOX_OTP = '123345';
// The sandbox's production certificate only accepts its own test VAT number, so sandbox documents carry it.
const SANDBOX_VAT = '399999999900003';

/* ---------- minimal DER ---------- */
function len(n) {
  if (n < 0x80) return Buffer.from([n]);
  const bytes = [];
  while (n > 0) { bytes.unshift(n & 0xff); n >>= 8; }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), len(body.length), body]);
const seq = (...parts) => tlv(0x30, Buffer.concat(parts));
const set = (...parts) => tlv(0x31, Buffer.concat(parts));
const utf8 = (s) => tlv(0x0c, Buffer.from(String(s), 'utf8'));
const printable = (s) => tlv(0x13, Buffer.from(String(s), 'ascii'));
const octets = (b) => tlv(0x04, b);
function oid(dotted) {
  const p = dotted.split('.').map(Number);
  const out = [40 * p[0] + p[1]];
  for (const n of p.slice(2)) {
    const b = [n & 0x7f];
    let v = Math.floor(n / 128);
    while (v > 0) { b.unshift((v & 0x7f) | 0x80); v = Math.floor(v / 128); }
    out.push(...b);
  }
  return tlv(0x06, Buffer.from(out));
}
const rdn = (o, value) => set(seq(oid(o), value));

// Reads one TLV at offset: { tag, start (of value), end }.
function readTlv(buf, at) {
  const tag = buf[at];
  let n = buf[at + 1];
  let start = at + 2;
  if (n & 0x80) {
    const k = n & 0x7f;
    n = 0;
    for (let i = 0; i < k; i++) n = n * 256 + buf[start + i];
    start += k;
  }
  return { tag, start, end: start + n, next: start + n };
}

/* ---------- key and CSR ---------- */
function makeKey() {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
  return privateKey.export({ type: 'pkcs8', format: 'pem' });
}

/**
 * egs: { env, commonName, serial ('1-App|2-Version|3-DeviceId'), vat (15 digits), org, unit (branch), invoiceType ('0100'
 * simplified only, '1000' standard only, '1100' both), address, category }
 */
function buildCsr(keyPem, egs) {
  const key = crypto.createPrivateKey(keyPem);
  const spki = crypto.createPublicKey(key).export({ type: 'spki', format: 'der' });
  const subject = seq(rdn('2.5.4.6', printable('SA')), rdn('2.5.4.11', utf8(egs.unit)), rdn('2.5.4.10', utf8(egs.org)), rdn('2.5.4.3', utf8(egs.commonName)));
  const dirName = seq(
    rdn('2.5.4.4', utf8(egs.serial)), // SN: solution | model | device serial
    rdn('0.9.2342.19200300.100.1.1', utf8(egs.vat)), // UID: VAT number
    rdn('2.5.4.12', utf8(egs.invoiceType || '0100')), // title: which document types the device issues
    rdn('2.5.4.26', utf8(egs.address)), // registeredAddress
    rdn('2.5.4.15', utf8(egs.category || 'Healthcare'))); // businessCategory
  const template = (ENVS[egs.env] || ENVS.sandbox).template;
  const extensions = seq(
    seq(oid('1.3.6.1.4.1.311.20.2'), octets(printable(template))), // certificate template name
    seq(oid('2.5.29.17'), octets(seq(tlv(0xa4, dirName))))); // subjectAltName: directoryName
  const attributes = tlv(0xa0, seq(oid('1.2.840.113549.1.9.14'), set(extensions))); // extensionRequest
  const info = seq(tlv(0x02, Buffer.from([0])), subject, spki, attributes);
  const sig = crypto.sign('sha256', info, key);
  const der = seq(info, seq(oid('1.2.840.10045.4.3.2')), tlv(0x03, Buffer.concat([Buffer.from([0]), sig])));
  return `-----BEGIN CERTIFICATE REQUEST-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE REQUEST-----\n`;
}

/* ---------- certificate facts used in the signature and QR ---------- */
// certB64: the certificate as base64 text without PEM lines (what ZATCA returns, decoded once).
function certInfo(certB64) {
  const der = Buffer.from(certB64, 'base64');
  const x = new crypto.X509Certificate(der);
  // Certificate ::= SEQUENCE { tbsCertificate, signatureAlgorithm, signatureValue BIT STRING }
  const outer = readTlv(der, 0);
  const tbs = readTlv(der, outer.start);
  const alg = readTlv(der, tbs.next);
  const sigBits = readTlv(der, alg.next);
  return {
    // ZATCA hashes the base64 text of the certificate and writes the hex digest in base64.
    hash: Buffer.from(crypto.createHash('sha256').update(certB64, 'utf8').digest('hex')).toString('base64'),
    issuer: x.issuer.split('\n').reverse().join(', '),
    serial: BigInt('0x' + x.serialNumber).toString(10),
    publicKey: x.publicKey.export({ type: 'spki', format: 'der' }),
    signature: der.subarray(sigBits.start + 1, sigBits.end), // skip the unused-bits byte
    validTo: x.validTo,
  };
}

/* ---------- QR (TLV, tags 1-9) ---------- */
function qrTlv(fields) {
  return Buffer.concat(fields.map(([tag, value]) => {
    const v = Buffer.isBuffer(value) ? value : Buffer.from(String(value), 'utf8');
    if (v.length > 255) throw new Error(`QR tag ${tag} is too long`);
    return Buffer.concat([Buffer.from([tag, v.length]), v]);
  })).toString('base64');
}

/* ---------- signing ---------- */
const NS = {
  ds: 'http://www.w3.org/2000/09/xmldsig#',
  xades: 'http://uri.etsi.org/01903/v1.3.2#',
  sha256: 'http://www.w3.org/2001/04/xmlenc#sha256',
};
const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The signed properties exactly as they stand in the document; with forDigest, each element also carries the namespace
// declaration a serializer adds when the element is taken out of the document, which is the text ZATCA hashes.
function signedProperties({ signingTime, cert }, forDigest, style = 'selfclose') {
  const x = forDigest ? ` xmlns:xades="${NS.xades}"` : '';
  const d = forDigest ? ` xmlns:ds="${NS.ds}"` : '';
  // ZATCA's reporting check accepts 'selfclose' (default) and 'indented' (the layout of its SDK samples); 'compact'
  // passes the sandbox compliance step but reporting rejects it (tested 2026-12-24). Whitespace is part of the hash.
  const n = style === 'indented' ? (depth) => '\n' + ' '.repeat(32 + 4 * depth) : () => '';
  const method = style === 'compact' ? `<ds:DigestMethod${d} Algorithm="${NS.sha256}"></ds:DigestMethod>` : `<ds:DigestMethod${d} Algorithm="${NS.sha256}"/>`;
  return `<xades:SignedProperties${x} Id="xadesSignedProperties">${n(1)}<xades:SignedSignatureProperties>`
    + `${n(2)}<xades:SigningTime>${signingTime}</xades:SigningTime>${n(2)}<xades:SigningCertificate>${n(3)}<xades:Cert>${n(4)}<xades:CertDigest>`
    + `${n(5)}${method}${n(5)}<ds:DigestValue${d}>${cert.hash}</ds:DigestValue>`
    + `${n(4)}</xades:CertDigest>${n(4)}<xades:IssuerSerial>${n(5)}<ds:X509IssuerName${d}>${escText(cert.issuer)}</ds:X509IssuerName>`
    + `${n(5)}<ds:X509SerialNumber${d}>${cert.serial}</ds:X509SerialNumber>${n(4)}</xades:IssuerSerial>${n(3)}</xades:Cert>${n(2)}</xades:SigningCertificate>`
    + `${n(1)}</xades:SignedSignatureProperties>${n(0)}</xades:SignedProperties>`;
}

const hexB64 = (s) => Buffer.from(crypto.createHash('sha256').update(s, 'utf8').digest('hex')).toString('base64');
const XPATH = 'http://www.w3.org/TR/1999/REC-xpath-19991116';
const C14N11 = 'http://www.w3.org/2006/12/xml-c14n11';

/**
 * xml: canonical unsigned invoice from zatca2.buildInvoiceXml.  hash: its zatca2.invoiceHash.
 * qr: { sellerName, vatNumber, timestamp ('YYYY-MM-DDTHH:MM:SS'), total, vat, simplified }
 * Returns { xml (signed, with declaration), qr, signature }.
 */
function signInvoice({ xml, hash, keyPem, certB64, qr, signingTime, style = 'selfclose' }) {
  const cert = certInfo(certB64);
  const key = crypto.createPrivateKey(keyPem);
  // ZATCA signs the invoice digest itself (not SignedInfo).
  const signature = crypto.sign('sha256', Buffer.from(hash, 'base64'), key).toString('base64');
  const props = { signingTime: signingTime || new Date().toISOString().slice(0, 19), cert };
  const propsHash = hexB64(signedProperties(props, true, style));
  const transform = (path) => `<ds:Transform Algorithm="${XPATH}"><ds:XPath>${path}</ds:XPath></ds:Transform>`;
  const extensions = '<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionURI>urn:oasis:names:specification:ubl:dsig:enveloped:xades</ext:ExtensionURI><ext:ExtensionContent>'
    + '<sig:UBLDocumentSignatures xmlns:sac="urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2" xmlns:sbc="urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2" xmlns:sig="urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2">'
    + '<sac:SignatureInformation><cbc:ID>urn:oasis:names:specification:ubl:signature:1</cbc:ID>'
    + '<sbc:ReferencedSignatureID>urn:oasis:names:specification:ubl:signature:Invoice</sbc:ReferencedSignatureID>'
    + `<ds:Signature xmlns:ds="${NS.ds}" Id="signature"><ds:SignedInfo>`
    + `<ds:CanonicalizationMethod Algorithm="${C14N11}"></ds:CanonicalizationMethod>`
    + '<ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"></ds:SignatureMethod>'
    + '<ds:Reference Id="invoiceSignedData" URI=""><ds:Transforms>'
    + transform('not(//ancestor-or-self::ext:UBLExtensions)') + transform('not(//ancestor-or-self::cac:Signature)')
    + transform("not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])")
    + `<ds:Transform Algorithm="${C14N11}"></ds:Transform></ds:Transforms>`
    + `<ds:DigestMethod Algorithm="${NS.sha256}"></ds:DigestMethod><ds:DigestValue>${hash}</ds:DigestValue></ds:Reference>`
    + '<ds:Reference Type="http://www.w3.org/2000/09/xmldsig#SignatureProperties" URI="#xadesSignedProperties">'
    + `<ds:DigestMethod Algorithm="${NS.sha256}"></ds:DigestMethod><ds:DigestValue>${propsHash}</ds:DigestValue></ds:Reference>`
    + `</ds:SignedInfo><ds:SignatureValue>${signature}</ds:SignatureValue>`
    + `<ds:KeyInfo><ds:X509Data><ds:X509Certificate>${certB64}</ds:X509Certificate></ds:X509Data></ds:KeyInfo>`
    + `<ds:Object><xades:QualifyingProperties xmlns:xades="${NS.xades}" Target="signature">${signedProperties(props, false, style)}</xades:QualifyingProperties></ds:Object>`
    + '</ds:Signature></sac:SignatureInformation></sig:UBLDocumentSignatures></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';

  const fields = [[1, qr.sellerName], [2, qr.vatNumber], [3, qr.timestamp], [4, Number(qr.total).toFixed(2)], [5, Number(qr.vat).toFixed(2)],
    [6, hash], [7, signature], [8, cert.publicKey]];
  if (qr.simplified !== false) fields.push([9, cert.signature]);
  const qrB64 = qrTlv(fields);
  const qrRef = '<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment>'
    + `<cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${qrB64}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`;
  const sigRef = '<cac:Signature><cbc:ID>urn:oasis:names:specification:ubl:signature:Invoice</cbc:ID>'
    + '<cbc:SignatureMethod>urn:oasis:names:specification:ubl:dsig:enveloped:xades</cbc:SignatureMethod></cac:Signature>';

  const open = xml.indexOf('>') + 1; // end of <Invoice ...>
  const supplier = xml.indexOf('<cac:AccountingSupplierParty>');
  if (open <= 0 || supplier < 0) throw new Error('Unexpected invoice XML');
  const signed = xml.slice(0, open) + extensions + xml.slice(open, supplier) + qrRef + sigRef + xml.slice(supplier);
  return { xml: '<?xml version="1.0" encoding="UTF-8"?>\n' + signed, qr: qrB64, signature };
}

/* ---------- ZATCA API ---------- */
function api(env, fetchImpl = globalThis.fetch) {
  const base = (ENVS[env] || ENVS.sandbox).url;
  const basic = (cred) => 'Basic ' + Buffer.from(`${cred.token}:${cred.secret}`).toString('base64');
  async function call(path, { body, headers = {}, cred }) {
    const res = await fetchImpl(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Language': 'en', 'Accept-Version': 'V2',
        ...(cred ? { Authorization: basic(cred) } : {}), ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text.slice(0, 500) }; }
    return { status: res.status, ok: res.status >= 200 && res.status < 300, data };
  }
  const invoiceBody = (d) => ({ invoiceHash: d.hash, uuid: d.uuid, invoice: Buffer.from(d.xml, 'utf8').toString('base64') });
  return {
    complianceCsid: (csrPem, otp) => call('/compliance', { body: { csr: Buffer.from(csrPem).toString('base64') }, headers: { OTP: otp } }),
    complianceInvoice: (cred, d) => call('/compliance/invoices', { cred, body: invoiceBody(d) }),
    productionCsid: (cred, requestId) => call('/production/csids', { cred, body: { compliance_request_id: String(requestId) } }),
    report: (cred, d) => call('/invoices/reporting/single', { cred, body: invoiceBody(d), headers: { 'Clearance-Status': '0' } }),
    clear: (cred, d) => call('/invoices/clearance/single', { cred, body: invoiceBody(d), headers: { 'Clearance-Status': '1' } }),
  };
}

// ZATCA returns the certificate base64-encoded once more than usual.
const certFromToken = (token) => Buffer.from(token, 'base64').toString('utf8');

// Short summary of a ZATCA validation answer: status plus the messages people need to read.
function summarize(res) {
  const d = res.data || {};
  const v = d.validationResults || {};
  const msgs = (list) => (list || []).map((m) => `${m.code || ''}: ${m.message || ''}`.trim());
  return {
    http: res.status,
    status: d.reportingStatus || d.clearanceStatus || v.status || (res.ok ? 'OK' : 'ERROR'),
    errors: msgs(v.errorMessages).concat(d.errors ? msgs(d.errors) : []).concat(d.message && !res.ok ? [String(d.message)] : []),
    warnings: msgs(v.warningMessages),
  };
}

module.exports = { ENVS, SANDBOX_OTP, SANDBOX_VAT, makeKey, buildCsr, certInfo, signInvoice, signedProperties, qrTlv, api, certFromToken, summarize, readTlv };
