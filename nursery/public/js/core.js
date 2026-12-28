// أدوات مشتركة: قوالب آمنة، لغة، اتصال بالخادم، نوافذ
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const out = (v) => (v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('') : esc(v));
// كل قيمة داخل القالب تُهرَّب تلقائياً، إلا ناتج قالب آخر
const h = (st, ...v) => new Raw(st.reduce((a, s, i) => a + s + (i < v.length ? out(v[i]) : ''), ''));
const raw = (s) => new Raw(s);
const ic = (n) => raw(`<svg class="i${/^chevron-(left|right)$/.test(n) ? ' fx' : ''}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`);
const pic = (n) => raw(`<svg class="pic" viewBox="0 0 32 32" aria-hidden="true">${window.PICS?.[n] || ''}</svg>`);
const $ = (s, el = document) => el.querySelector(s);

// ---------- اللغة: النص العربي هو المفتاح، والأرقام داخله تتبدل بـ # ----------
let LANG = localStorage.getItem('lang') === 'en' ? 'en' : 'ar';
// الحضانة السعودية بتشوف العربي بصياغتها (sa.js). قبل الدخول: آخر بلد اتفتح على الجهاز
let LAND = localStorage.getItem('country') === 'SA' ? 'SA' : 'EG';
const setLand = (c) => { LAND = c; localStorage.setItem('country', c); };
const plain = () => LANG === 'ar' && LAND !== 'SA';
const AR = /[\u0600-\u06FF]/;
function tr(text) {
  if (plain() || !AR.test(text)) return text;
  const en = LANG === 'en', map = en ? EN : SA, rules = en ? EN_RULES : SA_RULES, s = text.trim(), put = (v) => text.replace(s, () => v);
  if (map[s]) return put(map[s]);
  const nums = []; const k = s.replace(/\d[\d,.]*/g, (m) => { nums.push(m); return '#'; });
  if (map[k]) return put(map[k].replace(/#/g, () => nums.shift() ?? ''));
  for (const [re, f] of rules) { const m = re.exec(s); if (m) return put(f(tr, ...m.slice(1))); }
  // الجزء اللي يفضل عربي (اسم أو فصل) يتعزل اتجاهه جوه الجملة الإنجليزي
  for (const sep of [' · ', ' ← ', '. ', ': ', '، ']) if (s.includes(sep)) return s.split(sep).map(tr).map((p) => (en && AR.test(p) ? `\u2068${p}\u2069` : p)).join(!en ? sep : sep === ' ← ' ? ' → ' : sep === '، ' ? ', ' : sep);
  if (window.MISS) MISS.add(k);
  return text;
}
function localize(el) {
  if (plain()) return;
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const n = w.currentNode; if (AR.test(n.data) && !n.parentElement.closest('[translate=no]')) n.data = tr(n.data); } // كلام الناس نفسه (رسايل، ملاحظات) ما بيتغيرش
  for (const x of el.querySelectorAll('[placeholder],[title],[aria-label]')) for (const a of ['placeholder', 'title', 'aria-label']) if (x.hasAttribute(a)) x.setAttribute(a, tr(x.getAttribute(a)));
}
function setLang(l) { LANG = l; localStorage.setItem('lang', l); document.documentElement.lang = l; document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr'; }
setLang(LANG);
function paint(el, html) { el.innerHTML = out(html); localize(el); }

async function api(method, url, body) {
  let r;
  try { r = await fetch('/api' + url, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }); }
  catch { const e = new Error('مفيش نت دلوقتي'); e.offline = true; throw e; }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(d.error || 'حصلت مشكلة، جرّب تاني'); e.status = r.status; throw e; }
  return d;
}
const get = (u) => api('GET', u), post = (u, b) => api('POST', u, b);

// ---------- عرض القيم ----------
let ME = null;
const nf = (n, d = 0) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: d });
const cur = () => tr(ME?.currency || '');
const mny = (v) => h`<span class="num">${nf(v / 100, 2)} ${cur()}</span>`;
const loc = () => (LANG === 'ar' ? 'ar-EG-u-nu-latn-ca-gregory' : 'en-GB');
const tz = () => (ME?.tz || 'Africa/Cairo');
const dt = (s) => s ? new Date(s).toLocaleString(loc(), { timeZone: tz(), weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const tm = (s) => s ? new Date(s).toLocaleTimeString(loc(), { timeZone: tz(), hour: '2-digit', minute: '2-digit' }) : '';
const dd = (s) => s ? new Date(s.length === 10 ? s + 'T12:00:00Z' : s).toLocaleDateString(loc(), { timeZone: s.length === 10 ? 'UTC' : tz(), day: 'numeric', month: 'short', year: 'numeric' }) : '';
const plus = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const p2 = (n) => String(n).padStart(2, '0'), hm = (m) => `${p2(Math.floor(m / 60))}:${p2(m % 60)}`;
const wday = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString(loc(), { timeZone: 'UTC', weekday: 'long' }), dm = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString(loc(), { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
// التاريخ الهجري (أم القرى) جنب الميلادي في السعودية
const hij = (d, o = { day: 'numeric', month: 'long', year: 'numeric' }) => new Date(d + 'T12:00:00Z').toLocaleDateString(LANG === 'ar' ? 'ar-SA-u-ca-islamic-umalqura-nu-latn' : 'en-GB-u-ca-islamic-umalqura-nu-latn', { timeZone: 'UTC', ...o });
const dmh = (d) => (ME.hijri ? h`${dm(d)} · <span class="nw">${hij(d)}</span>` : dm(d));
const mName = (m) => new Date(m + '-15T12:00:00Z').toLocaleDateString(loc(), { timeZone: 'UTC', month: 'long', year: 'numeric' });
const empty = (icon, text) => h`<div class="empty">${ic(icon)}<div>${text}</div></div>`;
const wa = (phone, text) => `https://wa.me/${String(phone).replace(/\D/g, '')}?text=${encodeURIComponent(tr(text))}`;
// الرقم متسجل بكود البلد، وبيتعرض بالشكل المحلي لو من نفس بلد المدرسة
const tel = (p, dial = ME.dial) => { const s = String(p || ''); return s.startsWith(`+${dial}`) ? `0${s.slice(dial.length + 1)}` : s; };
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0), one = (n) => String(n || '').trim().split(' ')[0];
const initial = (n) => (String(n || '').trim()[0] || '').replace(/[أإآ]/, 'ا');
const av = (x, c = '') => h`<span class="av ${c}" aria-hidden="true">${x?.photo ? h`<img src="/api/files/${x.photo}" alt="" loading="lazy">` : initial(typeof x === 'string' ? x : x?.name)}</span>`;
const bar = (p, c) => h`<div class="bar" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, p))}%${c ? `;background:${c}` : ''}"></i></div>`;
const tchs = (n) => (n === 0 ? 'من غير مدرسة' : n === 1 ? 'مدرسة واحدة' : n === 2 ? 'مدرستين' : `${n} مدرسات`);
const kids = (n) => (n === 1 ? 'طفل واحد' : n === 2 ? 'طفلين' : `${n} ${n > 10 ? 'طفل' : 'أطفال'}`);
// السن بالسنين والشهور من تاريخ الميلاد
function age(b) {
  if (!b) return ''; const t = ME?.today || new Date().toISOString().slice(0, 10); let m = (t.slice(0, 4) - b.slice(0, 4)) * 12 + (t.slice(5, 7) - b.slice(5, 7)) - (t.slice(8) < b.slice(8) ? 1 : 0); m = Math.max(0, m); const y = Math.floor(m / 12), x = m % 12;
  const Y = y === 1 ? 'سنة' : y === 2 ? 'سنتين' : `${y} سنين`, X = x === 1 ? 'شهر' : x === 2 ? 'شهرين' : `${x} ${x > 10 ? 'شهر' : 'شهور'}`; return y && x ? `${Y} و${X}` : y ? Y : X;
}

// ---------- رسائل ونوافذ ----------
let toastT;
function toast(msg) {
  let el = $('#toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); }
  ($('dialog[open]') || document.body).append(el);
  el.textContent = tr(msg); el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 3200);
}
function modal(title, body, { foot, wide } = {}) {
  const d = document.createElement('dialog'); if (wide) d.className = 'wide';
  paint(d, h`<div><header><h2>${title}</h2><button type="button" class="btn ic noprint" data-x aria-label="إغلاق">${ic('x')}</button></header>${body}${foot && h`<footer class="noprint">${foot}</footer>`}</div>`);
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-x]')) d.close(); });
  d.addEventListener('close', () => { const t = $('#toast', d); if (t) document.body.append(t); d.remove(); });
  document.body.append(d); d.showModal(); return d;
}
const opts = (o, v, blank) => h`${blank !== undefined && h`<option value="">${blank}</option>`}${(Array.isArray(o) ? o : Object.entries(o)).map(([k, l]) => h`<option value="${k}" ${raw(String(v ?? '') === String(k) ? 'selected' : '')}>${l}</option>`)}`;
function field(f) {
  const a = raw(`name="${f.k}" ${f.req ? 'required' : ''} ${f.ro ? 'readonly' : ''}`), v = f.v ?? '';
  const inp = f.opts ? h`<select ${a}>${opts(f.opts, v, f.blank)}</select>`
    : f.type === 'area' ? h`<textarea ${a} rows="3" placeholder="${f.ph || ''}">${v}</textarea>`
    : f.type === 'check' ? h`<div class="row"><input type="checkbox" ${a} ${raw(v ? 'checked' : '')}><b>${f.text}</b></div>`
    : h`<input ${a} type="${f.type === 'num' ? 'text' : f.type || 'text'}" ${raw(f.type === 'num' ? 'inputmode="decimal"' : '')} value="${v}" placeholder="${f.ph || ''}" ${raw(f.min ? `min="${f.min}"` : '')} ${raw(f.type === 'password' ? 'autocomplete="new-password"' : 'autocomplete="off"')}>`;
  return h`<label class="f ${f.w ? 'w' : ''}" data-f="${f.k}"><span>${f.l}</span>${inp}${f.hint && h`<small class="mut">${f.hint}</small>`}</label>`;
}
const values = (form) => { const o = Object.fromEntries(new FormData(form)); for (const c of form.querySelectorAll('input[type=checkbox][name]:not([data-m])')) o[c.name] = c.checked ? 1 : 0; for (const c of form.querySelectorAll('input[type=checkbox][data-m]')) o[c.name] = chipVals(form, c.name); return o; };
// نافذة إدخال: تحفظ وتعرض الخطأ مكانه، ولا تقفل إلا بعد النجاح
function ask({ title, fields = [], intro, ok = 'حفظ', send, done, setup, danger }) {
  const d = modal(title, h`<form novalidate>${intro}<div class="form">${fields.map((f) => (f instanceof Raw ? f : field(f)))}</div><div class="err-box" role="alert" hidden></div><footer><button class="btn ${danger ? 'd' : 'p'}">${ok}</button><button type="button" class="btn" data-x>إلغاء</button></footer></form>`);
  const form = $('form', d), err = $('.err-box', d);
  const fail = (m) => { err.hidden = false; err.textContent = tr(m); err.scrollIntoView({ block: 'nearest' }); };
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); const b = $('footer .btn', form);
    const miss = [...form.elements].find((x) => x.required && !x.value.trim() && !x.closest('[hidden]'));
    if (miss) { fail('كمّل الخانات المطلوبة'); miss.focus(); return; }
    b.disabled = true; err.hidden = true;
    try { const r = await send(values(form), form); d.close(); if (done) await done(r); else { toast('اتحفظ'); refresh(); } } catch (x) { if (!x.soft) fail(x.message); }
    b.disabled = false;
  });
  setup?.(form); return d;
}
const confirmBox = (title, text, send, ok = 'تأكيد', danger) => ask({ title, intro: h`<p>${text}</p>`, ok, send, danger });

const closeAll = () => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); };
const chipsIn = (name, o, on = [], type = 'checkbox') => h`<div class="chips">${(Array.isArray(o) ? o : Object.entries(o)).map(([k, l]) => h`<label><input type="${type}" name="${name}" data-m value="${k}" ${raw([].concat(on).map(String).includes(String(k)) ? 'checked' : '')}>${l}</label>`)}</div>`;
const chipVals = (f, name) => [...f.querySelectorAll(`[name="${name}"]:checked`)].map((x) => x.value);

// ---------- الصور والصوت ----------
// الصورة بتتصغر على الجهاز قبل الرفع، وده كمان بيشيل مكان التصوير المخزن جواها
async function shrink(file, max = 1600) {
  if (file.type === 'application/pdf') return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
  const im = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('الصورة دي مش مدعومة، جرّب JPG أو PNG'); });
  const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.84);
}
const upload = async (file, max) => (await post('/files', { data: await shrink(file, max) })).id;
const pickFile = (accept = 'image/*', many = false) => new Promise((ok) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = many; i.onchange = () => ok([...i.files]); i.oncancel = () => ok([]); i.click(); });
const view = (id) => modal('الصورة', h`<img src="/api/files/${id}" alt="" style="width:100%;border-radius:14px;display:block">`, { wide: true });
let REC = null;
async function record() { // أول ضغطة تبدأ، والتانية توقف وترجع الملف
  if (REC) { REC.stop(); return null; }
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('الجهاز ده مش بيدعم التسجيل');
  const st = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => { throw new Error('اسمح للتطبيق يستخدم الميكروفون'); });
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t)) || '', m = new MediaRecorder(st, type ? { mimeType: type, audioBitsPerSecond: 32000 } : {}), parts = [];
  REC = m; const stop = setTimeout(() => m.state === 'recording' && m.stop(), 60000);
  return { type: m.mimeType, done: new Promise((ok) => { m.ondataavailable = (e) => parts.push(e.data); m.onstop = () => { clearTimeout(stop); REC = null; st.getTracks().forEach((t) => t.stop()); const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(new Blob(parts, { type: m.mimeType })); }; m.start(); }) };
}

const VIEW = {};
document.addEventListener('focusin', (e) => { if ('pick' in (e.target.dataset || {})) e.target.select(); });
// ---------- الأوامر من الأزرار ----------
const ACT = {}, CHG = {};
let SKEW = 0; // فرق ساعة السيرفر عن الجهاز
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (b) { e.preventDefault(); if (b.disabled) return; b.disabled = true; try { await ACT[b.dataset.act](b.dataset, b); } catch (x) { toast(x.message); } b.disabled = false; return; }
  const im = e.target.closest('[data-img]'); if (im) return view(im.dataset.img);
  const g = e.target.closest('[data-go]'); if (g && !e.target.closest('a,button,input,label')) location.hash = g.dataset.go;
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('tr[data-go]')) location.hash = e.target.dataset.go; });
let refresh = () => {};
