/** Reads .xlsx and .csv in the browser, so a sheet from Excel loads without saving it as something else. */
export async function read(file) {
  const buf = await file.arrayBuffer(), b = new Uint8Array(buf);
  if (b[0] === 0x50 && b[1] === 0x4b) return xlsx(buf);
  let t = new TextDecoder('utf-8').decode(buf); if (t.includes('\ufffd')) t = new TextDecoder('windows-1256').decode(buf);
  const first = t.split('\n', 1)[0], sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : first.includes('\t') && !first.includes(',') ? '\t' : ',';
  return [{ name: file.name, rows: csv(t, sep) }];
}
export function csv(t, sep = ',') {
  const rows = []; let row = [], cur = [], i = 0, q = false, from = 0; t = t.replace(/^\ufeff/, '');
  for (; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { cur.push(t.slice(from, i)); if (t[i + 1] === '"') { cur.push('"'); i++; } else q = false; from = i + 1; } } else if (c === '"' && i === from) { q = true; from = i + 1; } else if (c === sep || c === '\n') { cur.push(t.slice(from, i)); row.push(cur.join('').replace(/\r$/, '').trim()); cur = []; from = i + 1; if (c === '\n') { rows.push(row); row = []; } } }
  if (from < t.length || row.length) { cur.push(t.slice(from)); row.push(cur.join('').trim()); rows.push(row); }
  return rows.filter((r) => r.some(Boolean));
}
async function xlsx(buf) {
  const v = new DataView(buf); let p = buf.byteLength - 22; while (p >= 0 && v.getUint32(p, true) !== 0x06054b50) p--; if (p < 0) throw new Error('الملف مش سليم');
  const n = v.getUint16(p + 10, true), dir = {}; let o = v.getUint32(p + 16, true); const td = new TextDecoder();
  for (let i = 0; i < n; i++) { const nl = v.getUint16(o + 28, true), xl = v.getUint16(o + 30, true), cl = v.getUint16(o + 32, true); dir[td.decode(new Uint8Array(buf, o + 46, nl))] = { m: v.getUint16(o + 10, true), size: v.getUint32(o + 20, true), at: v.getUint32(o + 42, true) }; o += 46 + nl + xl + cl; }
  const text = async (name) => { const f = dir[name]; if (!f) return ''; const s = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), raw = new Uint8Array(buf, s, f.size); return f.m ? new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : td.decode(raw); };
  const xml = async (name) => new DOMParser().parseFromString(await text(name), 'text/xml'), all = (d, t) => [...d.getElementsByTagNameNS('*', t)];
  const strs = dir['xl/sharedStrings.xml'] ? all(await xml('xl/sharedStrings.xml'), 'si').map((s) => all(s, 't').filter((x) => x.parentNode.localName !== 'rPh').map((x) => x.textContent).join('')) : [];
  const rel = Object.fromEntries(all(await xml('xl/_rels/workbook.xml.rels'), 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target').replace(/^\/?(xl\/)?/, 'xl/')])), out = [];
  const styles = dir['xl/styles.xml'] ? await xml('xl/styles.xml') : null, own = styles ? Object.fromEntries(all(styles, 'numFmt').map((x) => [x.getAttribute('numFmtId'), x.getAttribute('formatCode')])) : {}, cx = styles ? all(styles, 'cellXfs')[0] : null, dates = cx ? all(cx, 'xf').map((x) => { const id = Number(x.getAttribute('numFmtId')); return (id > 13 && id < 23) || /[dy]/i.test((own[id] || '').replace(/\[[^\]]*\]|"[^"]*"/g, '')); }) : [];
  for (const s of all(await xml('xl/workbook.xml'), 'sheet')) {
    const d = await xml(rel[s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')]), rows = [];
    for (const r of all(d, 'row')) { const row = []; for (const c of all(r, 'c')) { let k = 0; for (const ch of (c.getAttribute('r') || '').replace(/\d/g, '')) k = k * 26 + ch.charCodeAt(0) - 64; k = k ? k - 1 : row.length; const t = c.getAttribute('t'), raw = all(c, 'v')[0]?.textContent ?? '', st = Number(c.getAttribute('s')); row[k] = (t === 's' ? strs[raw] : t === 'inlineStr' ? all(c, 't').map((x) => x.textContent).join('') : dates[st] && raw && !t ? new Date(Math.round((Number(raw) - 25569) * 864e5)).toISOString().slice(0, 10) : raw).trim(); } rows.push(Array.from(row, (x) => x ?? '')); }
    const clean = rows.filter((r) => r.some(Boolean)); if (clean.length) out.push({ name: s.getAttribute('name'), rows: clean });
  }
  return out;
}
