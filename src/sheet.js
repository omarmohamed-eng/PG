// Reads the first sheet of an .xlsx file, or a .csv file, into rows of strings. Used to move a clinic's patients and
// appointments over from an old program. Built on node's zlib only, so there is no spreadsheet dependency to keep patched.
const zlib = require('zlib');

const MAX_ROWS = 5000;

function unzip(buf) {
  // Find the end of central directory record, then walk the central directory.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('الملف ليس Excel صالحاً');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('الملف ليس Excel صالحاً');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + csize);
    if (/^xl\/(sharedStrings\.xml|workbook\.xml|worksheets\/sheet\d+\.xml|_rels\/workbook\.xml\.rels)$/.test(name)) {
      files[name] = method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: 64 * 1024 * 1024 }) : data;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
const textOf = (xml) => unxml([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

function readXlsx(buf) {
  const files = unzip(buf);
  const shared = files['xl/sharedStrings.xml'] ? [...files['xl/sharedStrings.xml'].toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1])) : [];
  // First sheet in workbook order.
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = files['xl/workbook.xml'] && files['xl/workbook.xml'].toString('utf8');
  const rels = files['xl/_rels/workbook.xml.rels'] && files['xl/_rels/workbook.xml.rels'].toString('utf8');
  const first = wb && wb.match(/<sheet\b[^>]*r:id="([^"]+)"/);
  if (first && rels) {
    const rel = rels.match(new RegExp(`<Relationship\\b[^>]*Id="${first[1]}"[^>]*Target="([^"]+)"`)) || rels.match(new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${first[1]}"`));
    if (rel) sheetPath = 'xl/' + rel[1].replace(/^\/?xl\//, '').replace(/^\//, '');
  }
  const sheet = files[sheetPath] || files['xl/worksheets/sheet1.xml'];
  if (!sheet) throw new Error('لم يتم العثور على ورقة بيانات في الملف');
  const rows = [];
  for (const rm of sheet.toString('utf8').matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], body = cm[2] || '';
      const ref = (attrs.match(/\br="([A-Z]+\d+)"/) || [])[1];
      const type = (attrs.match(/\bt="(\w+)"/) || [])[1];
      const style = (attrs.match(/\bs="(\d+)"/) || [])[1];
      const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let val = '';
      if (type === 's') val = shared[+v] ?? '';
      else if (type === 'inlineStr') val = textOf(body);
      else if (v !== undefined) val = unxml(v);
      const i = ref ? colIndex(ref) : row.length;
      row[i] = { v: String(val).trim(), num: type !== 's' && type !== 'inlineStr' && type !== 'str' && v !== undefined, styled: !!style };
    }
    rows.push(Array.from(row, (c) => c || { v: '' }));
    if (rows.length > MAX_ROWS) break;
  }
  return rows;
}

function readCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; if (rows.length > MAX_ROWS) break; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.map((r) => r.map((v) => ({ v: v.trim() })));
}

// Excel stores dates as days since 1899-12-30.
const serialDate = (n) => new Date(Math.round((Number(n) - 25569) * 864e5)).toISOString().slice(0, 10);

function parse(buf, name) {
  const isZip = buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50;
  const rows = (isZip ? readXlsx(buf) : readCsv(buf.toString('utf8'))).filter((r) => r.some((c) => c.v !== ''));
  if (!rows.length) throw new Error('الملف فارغ');
  const width = Math.max(...rows.map((r) => r.length));
  const headers = Array.from({ length: width }, (_, i) => (rows[0][i] && rows[0][i].v) || `عمود ${i + 1}`);
  return { headers, rows: rows.slice(1).map((r) => Array.from({ length: width }, (_, i) => (r[i] ? r[i] : { v: '' }))) };
}

module.exports = { parse, serialDate };
