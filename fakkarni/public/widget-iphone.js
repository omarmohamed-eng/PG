// ويدجت فكرني للآيفون، بيشتغل جوه تطبيق Scriptable المجاني.
// الكود ده فيه مفتاحك: ماتبعتوش لحد.
const URL_ = '__URL__', ID = '__ID__', KEY = '__KEY__';

// ---- فك التشفير (AES-256-GCM) على الموبايل ----
const b64 = (s) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', o = []; let v = 0, n = 0; for (const c of s) { const k = A.indexOf(c); if (k < 0) continue; v = (v << 6 | k) & 0xffffff; n += 6; if (n >= 8) { n -= 8; o.push(v >> n & 255); } } return o; };
const SB = (() => { const s = [], x2 = (a) => (a << 1 ^ (a & 128 ? 0x11b : 0)) & 255; let p = 1, q = 1; do { p = p ^ x2(p); q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9; const r = (n) => (q << n | q >> 8 - n) & 255; s[p] = (q ^ r(1) ^ r(2) ^ r(3) ^ r(4) ^ 99) & 255; } while (p !== 1); s[0] = 99; return s; })();
const X2 = (a) => (a << 1 ^ (a & 128 ? 0x11b : 0)) & 255;
function expand(key) {
  const w = []; for (let i = 0; i < 8; i++) w.push(key.slice(i * 4, i * 4 + 4));
  for (let i = 8, rc = 1; i < 60; i++) { let t = w[i - 1].slice(); if (i % 8 === 0) { t = [t[1], t[2], t[3], t[0]].map((b) => SB[b]); t[0] ^= rc; rc = X2(rc); } else if (i % 8 === 4) t = t.map((b) => SB[b]); w.push(w[i - 8].map((b, j) => b ^ t[j])); }
  return w;
}
function block(w, inp) {
  const add = (s, r) => s.map((b, i) => b ^ w[r * 4 + (i >> 2)][i & 3]); let s = add(inp, 0);
  for (let r = 1; r <= 14; r++) {
    let t = s.map((_, i) => SB[s[(i + 4 * (i & 3)) % 16]]);
    if (r < 14) t = t.map((b, i) => { const c = i & ~3, a = (k) => t[c + (i + k & 3)]; return X2(b) ^ X2(a(1)) ^ a(1) ^ a(2) ^ a(3); });
    s = add(t, r);
  }
  return s;
}
function ghash(h, data) {
  const y = new Array(16).fill(0);
  for (let i = 0; i < data.length; i += 16) {
    for (let j = 0; j < 16; j++) y[j] ^= data[i + j] || 0;
    const z = new Array(16).fill(0), v = h.slice();
    for (let k = 0; k < 128; k++) { if (y[k >> 3] >> 7 - (k & 7) & 1) for (let j = 0; j < 16; j++) z[j] ^= v[j]; const l = v[15] & 1; for (let j = 15; j > 0; j--) v[j] = v[j] >> 1 | (v[j - 1] & 1) << 7; v[0] >>= 1; if (l) v[0] ^= 0xe1; }
    for (let j = 0; j < 16; j++) y[j] = z[j];
  }
  return y;
}
function unseal(key64, body64) {
  const w = expand(b64(key64)), all = b64(body64), iv = all.slice(0, 12), ct = all.slice(12, -16), tag = all.slice(-16), len = ct.length * 8;
  const ctr = (n) => block(w, [...iv, n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255]);
  const pad = ct.concat(new Array((16 - ct.length % 16) % 16).fill(0), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, len >>> 24, len >>> 16 & 255, len >>> 8 & 255, len & 255]);
  const g = ghash(block(w, new Array(16).fill(0)), pad), t0 = ctr(1);
  if (g.some((b, i) => (b ^ t0[i]) !== tag[i])) throw new Error('bad key');
  let hex = ''; for (let i = 0; i < ct.length; i += 16) { const k = ctr(2 + i / 16); for (let j = i; j < Math.min(i + 16, ct.length); j++) hex += '%' + (ct[j] ^ k[j - i]).toString(16).padStart(2, '0'); }
  return decodeURIComponent(hex);
}
function dayText(d, ar) {
  const [y, m, k] = d.split('-').map(Number), now = new Date(), n = Math.round((Date.UTC(y, m - 1, k) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
  if (n < 0) return ar ? 'فات ميعاده' : 'Late'; if (n === 0) return ar ? 'النهارده' : 'Today'; if (n === 1) return ar ? 'بكرة' : 'Tomorrow';
  return ar ? (n === 2 ? 'بعد يومين' : `بعد ${n} ${n <= 10 ? 'أيام' : 'يوم'}`) : `In ${n} days`;
}

async function show() {
  const fm = FileManager.local(), saved = fm.joinPath(fm.documentsDirectory(), 'fakkarni-widget.txt'); let data = null, off = false;
  try {
    const r = new Request(`${URL_}/api/widget`); r.headers = { Authorization: `Bearer ${ID}` }; r.timeoutInterval = 12;
    const j = await r.loadJSON();
    if (r.response.statusCode === 404) { off = true; if (fm.fileExists(saved)) fm.remove(saved); } else { data = JSON.parse(unseal(KEY, j.body)); fm.writeString(saved, j.body); }
  } catch (e) { /* من غير نت: آخر نسخة محفوظة */ }
  if (!data && !off && fm.fileExists(saved)) try { data = JSON.parse(unseal(KEY, fm.readString(saved))); } catch (e) { /* نسخة قديمة */ }
  const W = new ListWidget(), fam = config.widgetFamily || 'medium', lock = fam.startsWith('accessory'), ar = !data || data.lang === 'ar';
  const text = (p, s, f, c) => { const t = p.addText(s); t.font = f; if (!lock) t.textColor = new Color(c); t.lineLimit = 1; t.minimumScaleFactor = 0.7; return t; };
  W.url = URL_; W.refreshAfterDate = new Date(Date.now() + 30 * 6e4);
  if (!lock) { const g = new LinearGradient(); g.colors = [new Color('#2a1f5c'), new Color('#0c0c14')]; g.locations = [0, 1]; g.startPoint = new Point(1, 0); g.endPoint = new Point(0, 1); W.backgroundGradient = g; W.setPadding(14, 14, 14, 14); }
  if (!data) { text(W, 'فكرني', Font.boldSystemFont(15), '#ffffff'); text(W, off ? 'الويدجت مقفول من حسابي' : 'افتح النت وجرب تاني', Font.systemFont(12), '#a9a8c0'); return W; }
  const list = data.list, day = new Date(), iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`, left = data.left && iso <= data.upto ? data.left : '';
  if (fam === 'accessoryInline') { W.addText(list[0] ? `${list[0].n}: ${dayText(list[0].d, ar)}` : 'فكرني'); return W; }
  if (lock) { for (const r of list.slice(0, fam === 'accessoryCircular' ? 1 : 2)) { text(W, r.n, Font.boldSystemFont(12)); text(W, dayText(r.d, ar), Font.systemFont(11)); } return W; }
  const small = fam === 'small', max = small ? 2 : fam === 'large' ? 7 : 3;
  const line = (a, fa, ca, z, fz, cz) => { const s = W.addStack(); s.centerAlignContent(); const put = [() => text(s, a, fa, ca), () => { if (z) text(s, z, fz, cz); }]; if (ar) put.reverse(); put[0](); s.addSpacer(); put[1](); };
  line(ar ? 'فكرني' : 'Fakkarni', Font.boldSystemFont(14), '#ffffff', small ? '' : left ? `${ar ? 'فاضل معاك' : 'Left'} ${left}` : '', Font.boldSystemFont(13), '#7CF5D0');
  if (small && left) line(left, Font.boldSystemFont(15), '#7CF5D0', '', null, '');
  W.addSpacer(8);
  for (const r of list.slice(0, max)) {
    const t = dayText(r.d, ar), hot = [dayText(iso, ar), ar ? 'بكرة' : 'Tomorrow', ar ? 'فات ميعاده' : 'Late'].includes(t);
    if (small) { line(r.n, Font.semiboldSystemFont(12), '#ffffff', '', null, ''); line(t, Font.systemFont(11), hot ? '#FFB86B' : '#a9a8c0', '', null, ''); } else line(r.n, Font.semiboldSystemFont(13), '#ffffff', `${t}${r.a ? ` · ${r.a}` : ''}`, Font.systemFont(12), hot ? '#FFB86B' : '#a9a8c0');
    W.addSpacer(4);
  }
  if (!list.length) line(ar ? 'مفيش تجديدات قريبة' : 'Nothing coming up', Font.systemFont(12), '#a9a8c0', '', null, '');
  W.addSpacer(); return W;
}
const W = await show();
if (config.runsInWidget || config.runsInAccessoryWidget) Script.setWidget(W); else await W.presentMedium();
Script.complete();
