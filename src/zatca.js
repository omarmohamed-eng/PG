// ZATCA (Fatoora) simplified tax invoice QR: TLV fields encoded as Base64.
// Tags: 1 seller name, 2 VAT number, 3 timestamp, 4 total incl. VAT, 5 VAT amount.
function tlv(tag, value) {
  const v = Buffer.from(String(value), 'utf8');
  return Buffer.concat([Buffer.from([tag, v.length]), v]);
}

function zatcaQr({ sellerName, vatNumber, timestamp, total, vat }) {
  return Buffer.concat([
    tlv(1, sellerName),
    tlv(2, vatNumber || ''),
    tlv(3, timestamp),
    tlv(4, Number(total).toFixed(2)),
    tlv(5, Number(vat).toFixed(2)),
  ]).toString('base64');
}

function decodeQr(b64) {
  const buf = Buffer.from(b64, 'base64');
  const out = {};
  let i = 0;
  while (i < buf.length) {
    const tag = buf[i];
    const len = buf[i + 1];
    out[tag] = buf.slice(i + 2, i + 2 + len).toString('utf8');
    i += 2 + len;
  }
  return out;
}

module.exports = { zatcaQr, decodeQr };
