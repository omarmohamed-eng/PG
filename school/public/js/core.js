// أدوات مشتركة: قوالب آمنة، لغة، اتصال بالخادم، نوافذ
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const out = (v) => (v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('') : esc(v));
// كل قيمة داخل القالب تُهرَّب تلقائياً، إلا ناتج قالب آخر
const h = (st, ...v) => new Raw(st.reduce((a, s, i) => a + s + (i < v.length ? out(v[i]) : ''), ''));
const raw = (s) => new Raw(s);
const ic = (n) => raw(`<svg class="i${/^chevron-(left|right)$/.test(n) ? ' fx' : ''}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`);
const $ = (s, el = document) => el.querySelector(s);

// ---------- اللغة: النص العربي هو المفتاح، والأرقام داخله تتبدل بـ # ----------
let LANG = localStorage.getItem('lang') === 'en' ? 'en' : 'ar';
// المدرسة السعودية بتشوف العربي بصياغتها (sa.js). قبل الدخول: آخر بلد اتفتح على الجهاز
let LAND = localStorage.getItem('country') === 'SA' ? 'SA' : 'EG';
const setLand = (c) => { LAND = c; localStorage.setItem('country', c); };
const plain = () => LANG === 'ar' && LAND !== 'SA';
const AR = /[\u0600-\u06FF]/;
function tr(text) {
  if (plain() || !AR.test(text)) return text;
  if (LANG === 'ar') return sayIt(text);
  const s = text.trim();
  if (EN[s]) return text.replace(s, EN[s]);
  const nums = []; const k = s.replace(/\d[\d,.]*/g, (m) => { nums.push(m); return '#'; });
  if (EN[k]) return text.replace(s, EN[k].replace(/#/g, () => nums.shift() ?? ''));
  for (const [re, f] of EN_RULES) { const m = re.exec(s); if (m) return text.replace(s, f(tr, ...m.slice(1))); }
  // الجزء اللي يفضل عربي (اسم أو فصل) يتعزل اتجاهه جوه الجملة الإنجليزي
  for (const sep of [' · ', ' ← ', '. ', ': ', '، ']) if (s.includes(sep)) return s.split(sep).map(tr).map((p) => (AR.test(p) ? `\u2068${p}\u2069` : p)).join(sep === ' ← ' ? ' → ' : sep === '، ' ? ', ' : sep);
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
// التاريخ الهجري (أم القرى) جنب الميلادي، للمدرسة اللي مشغلاه
const hij = (d, o = { day: 'numeric', month: 'long', year: 'numeric' }) => new Date(d + 'T12:00:00Z').toLocaleDateString(LANG === 'ar' ? 'ar-SA-u-ca-islamic-umalqura-nu-latn' : 'en-GB-u-ca-islamic-umalqura-nu-latn', { timeZone: 'UTC', ...o });
const dmh = (d) => (ME.hijri ? h`${dm(d)} · <span class="nw">${hij(d)}</span>` : dm(d));
const mName = (m) => new Date(m + '-15T12:00:00Z').toLocaleDateString(loc(), { timeZone: 'UTC', month: 'long', year: 'numeric' });
const empty = (icon, text) => h`<div class="empty">${ic(icon)}<div>${text}</div></div>`;
const wa = (phone, text) => `https://wa.me/${String(phone).replace(/\D/g, '')}?text=${encodeURIComponent(tr(text))}`;
// الرقم متسجل بكود البلد، وبيتعرض بالشكل المحلي لو من نفس بلد المدرسة
const tel = (p, dial = ME.dial) => { const s = String(p || ''); return s.startsWith(`+${dial}`) ? `0${s.slice(dial.length + 1)}` : s; };
const av = (n, c = '') => h`<span class="av ${c}" aria-hidden="true">${(String(n || '').trim()[0] || '').replace(/[أإآ]/, 'ا')}</span>`;

// ---------- رسائل ونوافذ ----------
let toastT;
function toast(msg) {
  let el = $('#toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); }
  ($('dialog[open]') || document.body).append(el);
  el.textContent = tr(msg); el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 3200);
}
function modal(title, body, { foot, wide } = {}) {
  const d = document.createElement('dialog'); if (wide) d.style.width = 'min(920px, calc(100vw / var(--z) - 24px))';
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
const values = (form) => { const o = Object.fromEntries(new FormData(form)); for (const c of form.querySelectorAll('input[type=checkbox][name]')) o[c.name] = c.checked ? 1 : 0; return o; };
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

// موقع الجهاز، وإن رفض المستخدم نكمل من غيره
const where = () => new Promise((ok) => { if (!navigator.geolocation) return ok({}); navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), () => ok({}), { enableHighAccuracy: true, timeout: 9000, maximumAge: 30000 }); });

// ---------- الأوامر من الأزرار ----------
const ACT = {}, CHG = {};
let SKEW = 0; // فرق ساعة السيرفر عن الجهاز
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (b) { e.preventDefault(); if (b.disabled) return; b.disabled = true; try { await ACT[b.dataset.act](b.dataset, b); } catch (x) { toast(x.message); } b.disabled = false; return; }
  const g = e.target.closest('[data-go]'); if (g && !e.target.closest('a,button,input,label')) location.hash = g.dataset.go;
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('tr[data-go]')) location.hash = e.target.dataset.go; });
let refresh = () => {};
