// أدوات مشتركة: قوالب آمنة، لغة، اتصال بالخادم، نوافذ
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const out = (v) => (v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('') : esc(v));
// كل قيمة داخل القالب تُهرَّب تلقائياً، إلا ناتج قالب آخر
const h = (st, ...v) => new Raw(st.reduce((a, s, i) => a + s + (i < v.length ? out(v[i]) : ''), ''));
const raw = (s) => new Raw(s);
const ic = (n) => raw(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`);
const $ = (s, el = document) => el.querySelector(s);

// ---------- اللغة: النص العربي هو المفتاح، والأرقام داخله تتبدل بـ # ----------
let LANG = localStorage.getItem('lang') === 'en' ? 'en' : 'ar';
const AR = /[\u0600-\u06FF]/;
function tr(text) {
  if (LANG === 'ar' || !AR.test(text)) return text;
  const s = text.trim();
  if (EN[s]) return text.replace(s, EN[s]);
  const nums = []; const k = s.replace(/\d[\d,.]*/g, (m) => { nums.push(m); return '#'; });
  if (EN[k]) return text.replace(s, EN[k].replace(/#/g, () => nums.shift() ?? ''));
  for (const [re, f] of EN_RULES) { const m = re.exec(s); if (m) return text.replace(s, f(tr, ...m.slice(1))); }
  for (const sep of [' · ', ' ← ', ': ', '، ']) if (s.includes(sep)) return s.split(sep).map(tr).join(sep === ' ← ' ? ' → ' : sep === '، ' ? ', ' : sep);
  return text;
}
function localize(el) {
  if (LANG === 'ar') return;
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const n = w.currentNode; if (AR.test(n.data)) n.data = tr(n.data); }
  for (const x of el.querySelectorAll('[placeholder],[title],[aria-label]')) for (const a of ['placeholder', 'title', 'aria-label']) if (x.hasAttribute(a)) x.setAttribute(a, tr(x.getAttribute(a)));
}
function setLang(l) { LANG = l; localStorage.setItem('lang', l); document.documentElement.lang = l; document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr'; }
setLang(LANG);
function paint(el, html) { el.innerHTML = out(html); localize(el); }

async function api(method, url, body) {
  let r;
  try { r = await fetch('/api' + url, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }); }
  catch { throw new Error('لا يوجد اتصال بالإنترنت'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(d.error || 'حدث خطأ، حاول مرة أخرى'); e.status = r.status; throw e; }
  return d;
}
const get = (u) => api('GET', u), post = (u, b) => api('POST', u, b);

// ---------- عرض القيم ----------
let ME = null;
const nf = (n, d = 0) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: d });
const cur = () => tr(ME?.currency || '');
const mny = (v) => h`<span class="num">${nf(v / 100, 2)} ${cur()}</span>`;
const loc = () => (LANG === 'ar' ? 'ar-EG-u-nu-latn-ca-gregory' : 'en-GB');
const tz = () => (ME?.company?.country === 'SA' ? 'Asia/Riyadh' : 'Africa/Cairo');
const dt = (s) => s ? new Date(s).toLocaleString(loc(), { timeZone: tz(), weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const tm = (s) => s ? new Date(s).toLocaleTimeString(loc(), { timeZone: tz(), hour: '2-digit', minute: '2-digit' }) : '';
const dd = (s) => s ? new Date(s.length === 10 ? s + 'T12:00:00Z' : s).toLocaleDateString(loc(), { timeZone: s.length === 10 ? 'UTC' : tz(), day: 'numeric', month: 'short', year: 'numeric' }) : '';
const plus = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const STAGE = { source: ['عند المصدر', 'src', 'container'], road: ['على الطريق', 'out', 'truck'], warehouse: ['في المستودع', 'wait', 'warehouse'], courier: ['مع المندوب', 'out', 'bike'], delivered: ['تم التسليم', 'ok', 'circle-check'], returned: ['رجعت للتاجر', 'off', 'undo-2'], cancelled: ['ملغاة', 'off', 'x'] };
const SERVICE = { parcel: 'توصيل طرود', freight: 'نقل بري', container: 'حاوية' };
const REASON = { noanswer: 'العميل لم يرد', refused: 'رفض الاستلام', postponed: 'طلب التأجيل', address: 'العنوان غير واضح', nomoney: 'المبلغ غير جاهز', closed: 'المكان مغلق' };
const PAY = { cash: 'كاش', instapay: 'إنستاباي', wallet: 'محفظة', card: 'بطاقة', mada: 'مدى', applepay: 'Apple Pay', stcpay: 'STC Pay' };
const EXP = { fuel: 'وقود', toll: 'رسوم طريق', repair: 'إصلاح', food: 'إعاشة', wait: 'انتظار', other: 'أخرى' };
const EVENT = { created: ['تم تسجيل الشحنة', 'package'], edited: ['تم تعديل البيانات', 'pencil'], confirmed: ['العميل أكد الطلب', 'circle-check'], partial: ['اتسلم جزء والباقي راجع', 'package'], missing: ['المندوب ما لقاهاش معاه', 'circle-alert'], refused: ['العميل رفض الطلب في المكالمة', 'phone'], decided: ['التاجر قرر', 'building-2'], customs: ['خطوة تخليص', 'ship'], loaded: ['اتحملت على رحلة', 'container'], pallet: ['اتحطت على بلتة', 'layers'], departed: ['الشاحنة تحركت', 'truck'], arrived: ['وصلت المستودع', 'warehouse'], received: ['استلمها المستودع', 'warehouse'], assigned: ['خرجت مع المندوب', 'bike'], failed: ['محاولة لم تنجح', 'circle-alert'], disputed: ['العميل اعترض على المحاولة', 'message-square-warning'], rescheduled: ['العميل غيّر الموعد', 'calendar'], delivered: ['تم التسليم', 'circle-check'], returned: ['رجعت للتاجر', 'undo-2'], cancelled: ['اتلغت', 'x'] };
const stage = (s) => (s.flag === 'toreturn' && !['returned', 'delivered', 'cancelled'].includes(s.stage) ? h`<span class="pill no">لازم ترجع للتاجر</span>` : s.flag === 'failed' && s.stage !== 'delivered' ? h`<span class="pill no">محاولة لم تنجح</span>` : h`<span class="pill ${STAGE[s.stage][1]}">${STAGE[s.stage][0]}</span>`);
const empty = (icon, text) => h`<div class="empty">${ic(icon)}<div>${text}</div></div>`;
const wa = (phone, text) => { let p = String(phone).replace(/\D/g, ''); if (p.startsWith('00')) p = p.slice(2); else if (/^01\d{9}$/.test(p)) p = '2' + p; else if (/^05\d{8}$/.test(p)) p = '966' + p.slice(1); else if (p.startsWith('0')) p = ME.dial + p.slice(1); return `https://wa.me/${p}?text=${encodeURIComponent(text)}`; };
const trackUrl = (s) => `${location.origin}/t/${s.track}`;

// ---------- رسائل ونوافذ ----------
let toastT;
function toast(msg) {
  let el = $('#toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); }
  ($('dialog[open]') || document.body).append(el);
  el.textContent = tr(msg); el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 3200);
}
function modal(title, body, { foot, wide } = {}) {
  const d = document.createElement('dialog'); if (wide) d.style.width = 'min(920px, calc(100vw - 24px))';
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
    if (miss) { fail('أكمل الخانات المطلوبة'); miss.focus(); return; }
    b.disabled = true; err.hidden = true;
    try { const r = await send(values(form), form); d.close(); if (done) await done(r); else { toast('تم الحفظ'); refresh(); } } catch (x) { fail(x.message); }
    b.disabled = false;
  });
  setup?.(form); return d;
}
const confirmBox = (title, text, send, ok = 'تأكيد', danger) => ask({ title, intro: h`<p>${text}</p>`, ok, send, danger });

// موقع الجهاز، وإن رفض المستخدم نكمل من غيره
const where = () => new Promise((ok) => { if (!navigator.geolocation) return ok({}); navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), () => ok({}), { enableHighAccuracy: true, timeout: 9000, maximumAge: 30000 }); });

// ---------- الأوامر من الأزرار ----------
const ACT = {};
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (b) { e.preventDefault(); if (b.disabled) return; b.disabled = true; try { await ACT[b.dataset.act](b.dataset, b); } catch (x) { toast(x.message); } b.disabled = false; return; }
  const g = e.target.closest('[data-go]'); if (g && !e.target.closest('a,button,input,label')) location.hash = g.dataset.go;
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('tr[data-go]')) location.hash = e.target.dataset.go; });
let refresh = () => {};
