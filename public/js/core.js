/* Core helpers, API client, shell and router */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtNum = (n, d = 2) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const money = (n, d = 2) => `<span class="num">${fmtNum(n, d)}</span><span class="sar">${ctry().cur}</span>`;
const state = { token: localStorage.getItem('token'), me: null, clinic: null, cache: {}, alerts: null, photos: {} };

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.900 2.100 6.500 5.500M16 4.800a3.500 3.500 0 0 1 0 6.400M21.500 20c-.3-2-1.400-3.600-3-4.600"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4 4-6 8-6s7.200 2 8 6"/>',
  inv: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  lab: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.800 3h10.400a2 2 0 0 0 1.800-3l-5-9V3"/><path d="M7.500 15h9"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  cog: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.500-3.500"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 0 0 4 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.500"/><path d="M6 10v4M18 10v4"/>',
  shield: '<path d="M12 3 4 6v6c0 4.500 3.400 8 8 9 4.600-1 8-4.500 8-9V6z"/>',
  moon: '<path d="M20 14A8 8 0 1 1 10 4a6.500 6.500 0 0 0 10 10z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.500 1.500M17.500 17.500 19 19M19 5l-1.500 1.500M6.500 17.500 5 19"/>',
  back: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>', right: '<path d="m9 6 6 6-6 6"/>',
  print: '<path d="M7 8V3h10v5M7 17H4v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7h-3"/><rect x="7" y="14" width="10" height="7"/>',
  check: '<path d="m5 12 5 5 9-10"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  wa: '<path d="M4 20l1.300-4A8 8 0 1 1 8 18.700z"/><path d="M9 9.500c0 3 2.500 5.500 5.500 5.500l1-1.500-2-1-1 .8a4 4 0 0 1-1.800-1.800l.8-1-1-2z"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  board: '<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="10" rx="1"/><rect x="17" y="4" width="4" height="13" rx="1"/>',
  heart: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
  alert: '<path d="M12 3 2 20h20zM12 10v4M12 17h.01"/>',
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4M3 7v10a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2z"/><path d="M16 14h.01"/>',
  logout: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 13h6M9 17h6"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  more: '<circle cx="5" cy="12" r="1.500"/><circle cx="12" cy="12" r="1.500"/><circle cx="19" cy="12" r="1.500"/>',
  box: '<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  msg: '<path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1z"/><path d="M8 10h8M8 13h5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  star: '<path d="m12 3 2.700 5.600 6.300.900-4.500 4.400 1 6.100-5.500-2.900-5.500 2.900 1-6.100L3 9.500l6.300-.900z"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8"/>',
  pill: '<rect x="3" y="8" width="18" height="8" rx="4" transform="rotate(-45 12 12)"/><path d="m8.500 8.500 7 7"/>',
};
const ic = (n) => `<svg class="ic" viewBox="0 0 24 24">${ICONS[n] || ''}</svg>`;

const STATUS = {
  booked: ['محجوز', ''], confirmed: ['مؤكد', 'b-info'], arrived: ['وصل', 'b-warn'], in_visit: ['عند الطبيب', 'b-brand'],
  done: ['انتهى', 'b-ok'], no_show: ['لم يحضر', 'b-bad'], cancelled: ['ملغي', 'b-bad'],
};
const INV_STATUS = { issued: ['غير مدفوعة', 'b-warn'], partial: ['مدفوعة جزئياً', 'b-warn'], paid: ['مدفوعة', 'b-ok'], void: ['ملغاة', 'b-bad'] };
const CLAIM = { pending: ['بانتظار الرفع', 'b-warn'], submitted: ['مرفوعة', 'b-info'], approved: ['موافق عليها', 'b-ok'], rejected: ['مرفوضة', 'b-bad'], paid: ['محصّلة', 'b-ok'] };
const ROLES = { admin: 'مدير', doctor: 'طبيب', reception: 'استقبال', accountant: 'محاسب' };
const badge = (map, k) => (map[k] ? `<span class="badge ${map[k][1]}">${map[k][0]}</span>` : '');
const can = (...roles) => roles.includes(state.me.role);

const PALETTE = ['#0d9488', '#7c3aed', '#2563eb', '#db2777', '#ea580c', '#0891b2', '#65a30d', '#c026d3', '#ca8a04', '#4f46e5'];
function avatar(name, cls = '') {
  const photo = state.photos && state.photos[name];
  if (photo) return `<img class="avatar ${cls}" src="${esc(photo)}" alt="">`;
  const clean = String(window.tr(name || '')).replace(/^(د\.|Dr\.)\s*/, '').trim();
  const parts = clean.split(/\s+/);
  const initials = (parts[0]?.[0] || '') + (parts.length > 1 ? (EN ? '' : '‌') + parts[parts.length - 1][0] : '');
  let h = 0; for (const ch of clean) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const c = PALETTE[h % PALETTE.length];
  return `<div class="avatar ${cls}" style="background:${c}22;color:${c}">${esc(initials)}</div>`;
}
const who = (name, sub, cls) => `<div class="who">${avatar(name, cls)}<div><b>${esc(name)}</b>${sub ? `<span class="small muted">${sub}</span>` : ''}</div></div>`;

async function api(path, opts = {}) {
  const res = await fetch((window.API_BASE || '') + '/api' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}), ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.token) { logout(true); throw new Error(data.error || 'انتهت الجلسة'); }
  if (!res.ok) throw new Error(data.error || 'حدث خطأ');
  return data;
}
function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.className = ''), 2800);
}
const fail = (e) => toast(e.message, true);
function formData(form) {
  const o = {};
  for (const el of form.elements) if (el.name && !(el.type === 'radio' && !el.checked)) o[el.name] = el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.value.trim();
  return o;
}
/* The clinic's country: phone code, local phone shape, time zone and currency. */
const COUNTRIES = {
  SA: { code: 'SA', name: 'السعودية', flag: '🇸🇦', dial: '966', ph: '5X XXX XXXX', local: '05XXXXXXXX', re: /^05\d{8}$/, tz: 'Asia/Riyadh', cur: 'ر.س', vat: 15, idLabel: 'رقم الهوية/الإقامة', taxLabel: 'الرقم الضريبي' },
  EG: { code: 'EG', name: 'مصر', flag: '🇪🇬', dial: '20', ph: '1X XXXX XXXX', local: '01XXXXXXXXX', re: /^01[0125]\d{8}$/, tz: 'Africa/Cairo', cur: 'ج.م', vat: 0, idLabel: 'الرقم القومي', taxLabel: 'رقم التسجيل الضريبي' },
};
// International digits (9665..., 201...) back to the local form people type (05..., 01...).
const localNum = (p) => { p = String(p || ''); return p.startsWith('966') ? '0' + p.slice(3) : p.startsWith('20') ? '0' + p.slice(2) : p; };
const ctry = () => COUNTRIES[(state.clinic && state.clinic.country) || window.COUNTRY || 'SA'] || COUNTRIES.SA;
// Remember the clinic's country for the language layer; reload once when it changes so every word follows.
function syncCountry(c) {
  const cc = (c && c.country) || 'SA';
  if ((localStorage.getItem('country') || 'SA') === cc) return false;
  localStorage.setItem('country', cc); location.reload(); return true;
}
const clinicNow = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: ctry().tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`; };
const todayStr = () => clinicNow().slice(0, 10);
const nowHM = () => clinicNow().slice(11, 16);
const addDays = (d, n) => new Date(new Date(d + 'T12:00:00Z').getTime() + n * 864e5).toISOString().slice(0, 10);
const dObj = (d) => new Date(String(d).slice(0, 10) + 'T12:00:00');
const EN = window.LANG === 'en';
const LOCALE = EN ? 'en-GB' : 'ar-SA-u-ca-gregory-nu-latn';
const fmtDate = (d) => (d ? dObj(d).toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '');
const fmtShort = (d) => (d ? dObj(d).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' }) : '');
const fmtDM = (d) => `${+String(d).slice(8, 10)}/${+String(d).slice(5, 7)}`;
const hijri = (d) => dObj(d).toLocaleDateString(EN ? 'en-u-ca-islamic-umalqura' : 'ar-SA-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
const weekday = (d) => dObj(d).toLocaleDateString(EN ? 'en-GB' : 'ar-SA', { weekday: 'short' });
const age = (b) => (b ? Math.floor((Date.now() - new Date(b)) / 31557600000) + ' سنة' : '');
const toMin = (hm) => +hm.slice(0, 2) * 60 + +hm.slice(3, 5);
const emptyBox = (text, icon = 'file') => `<div class="empty">${ic(icon)}<div>${text}</div></div>`;

/* WhatsApp click-to-chat: opens the clinic's own WhatsApp with a ready message. */
function waLink(phone, text) {
  let p = String(phone || '').replace(/\D/g, '');
  if (p.startsWith('05')) p = '966' + p.slice(1);
  else if (/^01[0125]\d{8}$/.test(p)) p = '20' + p.slice(1);
  return p ? `https://wa.me/${p}?text=${encodeURIComponent(text)}` : '';
}
const waBtn = (phone, text, label = 'واتساب', cls = 'sm') => {
  const l = waLink(phone, text);
  return l ? `<a class="btn ${cls} wa" href="${esc(l)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${ic('wa')}${label}</a>` : '';
};
const remindText = (a) => `مرحباً ${a.patient_name || a.name}، نذكّرك بموعدك في ${state.clinic.name} يوم ${fmtDate(a.start_at)} الساعة ${a.start_at.slice(11, 16)} مع ${a.doctor_name}. للتأكيد أو التعديل يرجى الرد على هذه الرسالة.`;

/* ---------- charts (inline SVG) ---------- */
function areaChart(points, { height = 170, color = 'var(--brand)' } = {}) {
  if (!points.length) return emptyBox('لا توجد بيانات', 'chart');
  const w = 600, h = height, padB = 26, padT = 10;
  const max = Math.max(1, ...points.map((p) => p.v)) * 1.12;
  const step = points.length > 1 ? w / (points.length - 1) : w;
  const xy = points.map((p, i) => [i * step, padT + (h - padB - padT) * (1 - p.v / max)]);
  const line = xy.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');
  const every = Math.ceil(points.length / 7);
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="width:100%;height:${h}px;direction:ltr">
    <defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    ${[0.25, 0.5, 0.75].map((f) => `<line x1="0" x2="${w}" y1="${padT + (h - padB - padT) * f}" y2="${padT + (h - padB - padT) * f}" stroke="var(--line-2)" vector-effect="non-scaling-stroke"/>`).join('')}
    <path d="${line} L${w} ${h - padB} L0 ${h - padB}Z" fill="url(#ag)"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2.2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
    ${xy.map((q, i) => `<circle cx="${q[0]}" cy="${q[1]}" r="9" fill="transparent"><title>${points[i].label}: ${fmtNum(points[i].v, 0)}</title></circle>`).join('')}
  </svg><div class="row between nowrap xs muted num" style="display:flex;direction:ltr;margin-top:-20px;padding:0 2px">${points.map((p, i) => (i % every === 0 || i === points.length - 1 ? `<span>${esc(p.short)}</span>` : '')).join('')}</div>`;
}
function donut(parts, centerLabel) {
  const total = parts.reduce((s, p) => s + p.v, 0);
  const r = 42, c = 2 * Math.PI * r;
  let off = 0;
  const rings = parts.filter((p) => p.v > 0).map((p) => { const len = (p.v / total) * c; const s = `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${p.color}" stroke-width="14" stroke-dasharray="${len} ${c - len}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)"/>`; off += len; return s; }).join('');
  return `<div class="row nowrap" style="gap:18px"><svg viewBox="0 0 120 120" style="width:128px;height:128px;flex:none">
    <circle cx="60" cy="60" r="${r}" fill="none" stroke="var(--slate-soft)" stroke-width="14"/>${rings}
    <text x="60" y="58" text-anchor="middle" style="font-size:22px;font-weight:700;fill:var(--ink)">${total}</text><text x="60" y="74" text-anchor="middle" style="font-size:9.5px;fill:var(--muted)">${centerLabel}</text></svg>
    <div class="legend grow">${parts.map((p) => `<div class="row between nowrap"><span><i style="background:${p.color}"></i>${p.label}</span><b class="num">${p.v}</b></div>`).join('')}</div></div>`;
}
const hbars = (rows, fmt = (v) => fmtNum(v, 0)) => {
  const max = Math.max(1, ...rows.map((r) => r.v));
  return rows.length ? rows.map((r) => `<div style="margin-bottom:12px"><div class="row between nowrap small"><span>${esc(r.label)}</span><b>${fmt(r.v)}</b></div><div class="progress" style="margin-top:5px"><i style="width:${(r.v / max) * 100}%;${r.color ? 'background:' + r.color : ''}"></i></div></div>`).join('') : emptyBox('لا توجد بيانات', 'chart');
};

/* ---------- modal & popovers ---------- */
function modal(html, wide) {
  $('#modal').innerHTML = `<div class="modal-bg"><div class="modal ${wide ? 'wide' : ''}">${html}</div></div>`;
  $('#modal .modal-bg').addEventListener('mousedown', (e) => { if (e.target.classList.contains('modal-bg')) closeModal(); });
}
const closeModal = () => ($('#modal').innerHTML = '');
function closePops() { $$('.pop, .search-res').forEach((p) => p.remove()); }
document.addEventListener('click', (e) => { if (!e.target.closest('.pop, .search-res, [data-pop]')) closePops(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); closePops(); } });

/* ---------- theme ---------- */
function applyTheme(t) { document.documentElement.dataset.theme = t; localStorage.setItem('theme', t); const m = $('meta[name=theme-color]'); if (m) m.content = t === 'dark' ? '#0b1118' : '#f5f6f8'; }
applyTheme(localStorage.getItem('theme') || 'light');
window.toggleTheme = () => { applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); $('#themeBtn').innerHTML = ic(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'); };

/* ---------- auth ---------- */
function logout(silent) {
  if (!silent && state.token) api('/logout', { method: 'POST' }).catch(() => {});
  state.token = null; state.me = null; localStorage.removeItem('token'); location.hash = ''; renderAuth();
}
const brandHtml = (sub = 'نظام إدارة العيادات') => `<div class="brand"><div class="brand-mark">${ic('plus')}</div><div>عيادتي<small>${sub}</small></div></div>`;
function renderAuth(mode = 'login') {
  $('#app').innerHTML = `<div class="auth" style="background-image:url(/img/clinic.jpg)">
    <div class="auth-pitch">
      <h1>نظام واحد يدير عيادتك من الحجز حتى التحصيل</h1><p>مواعيد وملفات طبية وفواتير ضريبية ومطالبات تأمين، متوافق مع متطلبات السوق السعودي.</p>
      <div class="feat"><div>${ic('cal')}تقويم ومواعيد وحجز إلكتروني</div><div>${ic('heart')}ملف طبي وروشتة وتحاليل</div><div>${ic('inv')}فواتير ضريبية برمز QR</div><div>${ic('chart')}تقارير وأرباح وإقفال يومي</div></div>
    </div>
    <div class="auth-form"><div class="auth-box"><div class="row between nowrap" style="margin-bottom:22px">${brandHtml()}${langSwitch()}</div>
      ${mode === 'login' ? `<h2>أهلاً بعودتك</h2><p class="muted" style="margin:0 0 22px">سجّل الدخول للمتابعة إلى عيادتك</p>
      <form id="f">
        <div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" required dir="ltr" autocomplete="username"></div>
        <div class="field"><label>كلمة المرور</label><input name="password" type="password" required dir="ltr" autocomplete="current-password"></div>
        <button class="btn primary" style="width:100%;padding:11px">دخول</button>
      </form><p class="small muted" style="margin:18px 0 0;text-align:center">عيادة جديدة؟ <a id="sw">ابدأ تجربة مجانية 14 يوماً</a></p>` : `<h2>ابدأ تجربتك المجانية</h2><p class="muted" style="margin:0 0 22px">14 يوماً بدون بطاقة ائتمانية</p>
      <form id="f">
        <div class="field"><label>اسم العيادة</label><input name="clinicName" required></div>
        <div class="grid g2" style="gap:10px"><div class="field"><label>المدينة</label><input name="city"></div><div class="field"><label>هاتف العيادة</label><input name="phone" dir="ltr"></div></div>
        <div class="field"><label>اسمك</label><input name="adminName" required></div>
        <div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" required dir="ltr"></div>
        <div class="field"><label>كلمة المرور (8 أحرف على الأقل)</label><input name="password" type="password" minlength="8" required dir="ltr"></div>
        <button class="btn primary" style="width:100%;padding:11px">إنشاء الحساب</button>
      </form><p class="small muted" style="margin:18px 0 0;text-align:center">لديك حساب؟ <a id="sw">سجّل الدخول</a></p>`}
    </div></div></div>`;
  $('#sw').onclick = () => renderAuth(mode === 'login' ? 'signup' : 'login');
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api(mode === 'login' ? '/login' : '/signup', { body: formData(e.target) }); state.token = r.token; localStorage.setItem('token', r.token); await boot(); } catch (err) { fail(err); }
  };
}

/* ---------- shell & router ---------- */
const NAV = [
  { id: 'dashboard', label: 'الرئيسية', icon: 'home', group: 'العيادة' },
  { id: 'appointments', label: 'المواعيد', icon: 'cal' },
  { id: 'patients', label: 'المرضى', icon: 'users' },
  { id: 'recall', label: 'استدعاء المرضى', icon: 'phone' },
  { id: 'growth', label: 'العملاء والتسويق', icon: 'chart', roles: ['admin', 'reception', 'accountant'] },
  { id: 'loyalty', label: 'الولاء والعضويات', icon: 'star', roles: ['admin', 'reception', 'accountant'] },
  { id: 'labs', label: 'التحاليل والأشعة', icon: 'lab' },
  { id: 'finance', label: 'المالية', icon: 'wallet', group: 'الإدارة' },
  { id: 'stock', label: 'المخزون', icon: 'box' },
  { id: 'team', label: 'الفريق والرواتب', icon: 'user', roles: ['admin', 'accountant'] },
  { id: 'reports', label: 'التقارير', icon: 'chart', roles: ['admin', 'accountant'] },
  { id: 'settings', label: 'الإعدادات', icon: 'cog', roles: ['admin'] },
];
const SECTION = { patient: 'patients', visit: 'appointments', invoice: 'finance', risk: 'recall', profit: 'reports' };
const navFor = () => NAV.filter((n) => !n.roles || n.roles.includes(state.me.role));
function shell() {
  const items = navFor();
  const mobile = [...items.slice(0, 3), items.find((n) => n.id === 'finance'), { id: 'more', label: 'المزيد', icon: 'more' }];
  $('#app').innerHTML = `<div class="shell">
    <aside class="side">${brandHtml(esc(state.clinic.name))}
      <nav class="nav">${items.map((n) => `${n.group ? `<div class="nav-label">${n.group}</div>` : ''}<a href="#/${n.id}" data-nav="${n.id}">${ic(n.icon)}${n.label}${n.id === 'labs' ? '<span class="pill hidden" id="labPill"></span>' : ''}${n.id === 'stock' ? '<span class="pill hidden" id="stockPill" style="background:var(--red)"></span>' : ''}</a>`).join('')}</nav>
      <div class="side-card">${state.clinic.plan === 'trial' ? `<b>التجربة المجانية</b><div class="muted">تنتهي في <span class="num">${esc(state.clinic.trial_ends)}</span></div>` : `<b>الباقة الاحترافية</b><div class="muted">جميع المزايا مفعّلة</div>`}
        <a class="row nowrap" style="gap:6px;margin-top:8px" href="${esc((window.API_BASE || location.origin) + '/book/' + state.clinic.slug)}" target="_blank">${ic('link')}صفحة الحجز للمرضى</a><a class="row nowrap" style="gap:6px;margin-top:6px" onclick="installApp()">${ic('download')}تثبيت التطبيق على جهازك</a></div>
    </aside>
    <div class="main">
      <header class="topbar no-print">
        <div class="search">${ic('search')}<input id="gsearch" placeholder="ابحث عن مريض: اسم، جوال، رقم ملف" autocomplete="off"></div>
        <div class="grow"></div>
        ${langSwitch()}
        <button class="icon-btn" id="themeBtn" onclick="toggleTheme()" title="الوضع الليلي">${ic(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon')}</button>
        <div style="position:relative"><button class="icon-btn" id="bellBtn" data-pop title="التنبيهات">${ic('bell')}<span class="dot hidden"></span></button></div>
        <div class="userchip" id="userBtn" data-pop>${avatar(state.me.name)}<div><b>${esc(state.me.name)}</b><span>${ROLES[state.me.role]}</span></div></div>
      </header>
      <main class="view" id="view"></main>
    </div>
    <nav class="mnav no-print">${mobile.filter(Boolean).map((n) => `<a href="#/${n.id}" data-nav="${n.id}">${ic(n.icon)}${n.label}</a>`).join('')}</nav></div>`;
  $('#bellBtn').onclick = (e) => { e.stopPropagation(); showAlerts(); };
  $('#userBtn').onclick = async (e) => { e.stopPropagation(); closePops();
    const clock = window.clockLabel ? await clockLabel() : null;
    $('#userBtn').insertAdjacentHTML('beforeend', `<div class="pop" style="width:220px"><div class="item" style="cursor:default">${avatar(state.me.name)}<div><b>${esc(state.me.name)}</b><div class="xs muted" dir="ltr">${esc(state.me.email)}</div></div></div>${clock ? `<a class="item" onclick="closePops();clockInOut()">${ic('clock')}${esc(clock)}</a>` : ''}${can('doctor', 'admin') ? `<a class="item" onclick="closePops();myStamp()">${ic('edit')}ختمي وتوقيعي</a>` : ''}<a class="item" onclick="closePops();pinForm()">${ic('lock')}رقمي السري للاستقبال</a>${can('admin') ? `<a class="item" onclick="closePops();kioskSetup()">${ic('home')}أجهزة الاستقبال</a>` : ''}${localStorage.getItem('kioskSession') ? `<a class="item" onclick="lockKiosk()">${ic('lock')}قفل الجهاز</a>` : `<a class="item" onclick="logout()">${ic('logout')}تسجيل الخروج</a>`}</div>`); };
  let t;
  $('#gsearch').oninput = (e) => {
    clearTimeout(t); const q = e.target.value.trim();
    if (q.length < 2) return closePops();
    t = setTimeout(async () => {
      const res = await api('/patients?q=' + encodeURIComponent(q)); closePops();
      $('.search').insertAdjacentHTML('beforeend', `<div class="search-res">${res.slice(0, 7).map((p) => `<a href="#/patient/${p.id}">${avatar(p.name, 'sm')}<div class="grow"><b>${esc(p.name)}</b><div class="xs muted">ملف <span class="num">${p.file_no}</span> · <span class="num">${esc(p.phone || '')}</span></div></div></a>`).join('') || '<div class="empty" style="padding:14px">لا توجد نتائج</div>'}<a onclick="patientForm({name:$('#gsearch').value})">${ic('plus')}<b>إضافة مريض جديد</b></a></div>`);
    }, 220);
  };
  loadAlerts();
}
async function loadAlerts() {
  try {
    const a = await api('/alerts'); state.alerts = a;
    const n = a.followups.length + a.insurance.length + a.unconfirmed.length + a.lowStock.length + (window.growthAlertCount ? growthAlertCount(a) : 0) + (window.plusAlertCount ? plusAlertCount(a) : 0);
    $('#bellBtn .dot')?.classList.toggle('hidden', !n);
    const pill = $('#labPill'); if (pill) { pill.textContent = a.pendingOrders; pill.classList.toggle('hidden', !a.pendingOrders); }
    const sp = $('#stockPill'); if (sp) { sp.textContent = a.lowStock.length; sp.classList.toggle('hidden', !a.lowStock.length); }
  } catch { /* alerts are optional */ }
}
function alertItems(a, limit = 99) {
  const rows = [];
  for (const u of a.unconfirmed) rows.push(`<div class="item"><div class="chip-ic c-blue" style="width:34px;height:34px">${ic('cal')}</div><a class="grow" href="#/patient/${u.patient_id}" style="color:inherit"><b>${esc(u.name)}</b><div class="xs muted">موعد غداً <span class="num">${u.start_at.slice(11, 16)}</span> لم يؤكَّد</div></a>${waBtn(u.phone, remindText(u), 'تذكير')}</div>`);
  for (const f of a.followups) rows.push(`<div class="item"><div class="chip-ic c-amber" style="width:34px;height:34px">${ic('clock')}</div><a class="grow" href="#/patient/${f.patient_id}" style="color:inherit"><b>${esc(f.name)}</b><div class="xs muted">مراجعة مستحقة ${fmtShort(f.followup_date)} · ${esc(f.doctor_name)}</div></a>${waBtn(f.phone, `مرحباً ${f.name}، حان موعد مراجعتك لدى ${f.doctor_name} في ${state.clinic.name}. يسعدنا حجز موعد يناسبك.`, 'دعوة')}</div>`);
  for (const i of a.insurance) rows.push(`<div class="item"><div class="chip-ic c-red" style="width:34px;height:34px">${ic('shield')}</div><a class="grow" href="#/patient/${i.patient_id}" style="color:inherit"><b>${esc(i.name)}</b><div class="xs muted">تأمين ${esc(i.insurer_name)} ينتهي ${fmtShort(i.insurance_expiry)}</div></a></div>`);
  for (const i of a.lowStock) rows.push(`<a class="item" href="#/stock"><div class="chip-ic c-red" style="width:34px;height:34px">${ic('box')}</div><div class="grow"><b>${esc(i.name)}</b><div class="xs muted">${i.qty <= i.min_qty ? `المتوفر <span class="num">${fmtNum(i.qty, 0)}</span> ${esc(i.unit || '')} فقط` : `تنتهي صلاحيته ${fmtShort(i.expiry)}`}</div></div></a>`);
  if (window.plusAlertItems) rows.unshift(...plusAlertItems(a));
  if (window.growthAlertItems) rows.push(...growthAlertItems(a));
  return rows.slice(0, limit);
}
function showAlerts() {
  closePops();
  const rows = state.alerts ? alertItems(state.alerts) : [];
  $('#bellBtn').parentElement.insertAdjacentHTML('beforeend', `<div class="pop"><h3>التنبيهات</h3>${rows.join('') || '<div class="empty" style="padding:22px">لا توجد تنبيهات الآن</div>'}</div>`);
}

const routes = {};
async function route() {
  if (!state.me) return;
  closePops();
  const [name, id] = (location.hash.replace(/^#\//, '') || 'dashboard').split('/');
  const section = SECTION[name] || name;
  $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === section || (a.dataset.nav === 'more' && ['labs', 'stock', 'reports', 'settings', 'growth', 'more'].includes(section))));
  const view = $('#view');
  try { await (routes[name] || routes.dashboard)(view, id); } catch (e) { view.innerHTML = `<div class="card">${emptyBox(esc(e.message), 'alert')}</div>`; }
  window.scrollTo(0, 0);
}
routes.more = (view) => {
  view.innerHTML = `<div class="head"><h1>المزيد</h1></div><div class="card flush"><div class="list" style="padding:4px 16px">
    ${navFor().filter((n) => ['growth', 'labs', 'stock', 'reports', 'settings'].includes(n.id)).map((n) => `<a href="#/${n.id}" style="color:var(--ink)"><div class="chip-ic c-brand">${ic(n.icon)}</div><b class="grow">${n.label}</b>${ic('left')}</a>`).join('')}
    <a onclick="installApp()" style="color:var(--ink)"><div class="chip-ic c-blue">${ic('download')}</div><b class="grow">تثبيت التطبيق على جهازك</b></a>
    <a onclick="toggleTheme()" style="color:var(--ink)"><div class="chip-ic c-slate">${ic('moon')}</div><b class="grow">تبديل الوضع الليلي</b></a>
    <a onclick="logout()" style="color:var(--red)"><div class="chip-ic c-red">${ic('logout')}</div><b class="grow">تسجيل الخروج</b></a></div></div>`;
};
async function boot() {
  if (!state.token) return renderAuth();
  try { const r = await api('/me'); state.me = r.user; state.clinic = r.clinic; if (syncCountry(r.clinic)) return; state.androidApk = r.androidApk; state.cache = {}; await loadPhotos(); shell(); route(); } catch { renderAuth(); }
}
async function loadPhotos() {
  try { state.photos = Object.fromEntries((await api('/users')).filter((u) => u.photo).map((u) => [u.name, u.photo])); } catch { state.photos = {}; }
}
async function lookups(fresh) {
  if (fresh || !state.cache.users) {
    const [users, services, insurers, resources] = await Promise.all([api('/users'), api('/services'), api('/insurers'), api('/resources')]);
    Object.assign(state.cache, { users, services, insurers, resources: resources.filter((r) => r.active), doctors: users.filter((u) => u.role === 'doctor' && u.active) });
  }
  return state.cache;
}
const opts = (list, sel, label = (x) => x.name, empty) =>
  (empty ? `<option value="">${empty}</option>` : '') + list.map((x) => `<option value="${x.id}" ${String(x.id) === String(sel) ? 'selected' : ''}>${esc(label(x))}</option>`).join('');
const pageHead = (title, sub, actions = '', crumb = '') => `<div class="head">${`<div>${crumb}<h1>${title}</h1>${sub ? `<div class="muted small">${sub}</div>` : ''}</div>`}<div class="row no-print">${actions}</div></div>`;
const dateNav = (date, id = 'date') => `<div class="row nowrap dnav" style="gap:6px"><button class="btn" id="prev" title="اليوم السابق">${ic('right')}</button><input type="date" id="${id}" value="${date}" style="width:150px"><button class="btn" id="next" title="اليوم التالي">${ic('left')}</button></div>`;

Object.assign(window, { state, closeModal, logout });
window.addEventListener('hashchange', route);
