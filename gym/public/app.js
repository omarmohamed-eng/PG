/* واجهة البرنامج: صفحة واحدة، ثلاث واجهات حسب الدور (مالك، مدرب، متدرب) */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const state = { me: null, gym: null, today: null };
const WEEK = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const ROLE = { owner: 'مالك الصالة', coach: 'مدرب', member: 'متدرب' };
const FOCUS = [['chest', 'صدر'], ['back', 'ظهر'], ['legs', 'أرجل'], ['arms', 'ذراعين'], ['shoulders', 'أكتاف'], ['core', 'بطن'], ['cardio', 'كارديو'], ['cross', 'كروس فت'], ['yoga', 'يوغا'], ['group', 'جماعي']];
const THEMES = [['t1', 'رياضي جريء', '#000000', '#ff5a1f'], ['t2', 'فاتح أنيق', '#f6f4ef', '#1f6b57'], ['t3', 'كحلي ملوّن', '#0d1230', '#ff6a3d']];

function applyTheme(t) {
  const theme = THEMES.some((x) => x[0] === t) ? t : 't1';
  document.documentElement.className = theme + (typeof NATIVE !== 'undefined' && NATIVE ? ' native' : '');
  if (typeof native !== 'undefined') native.bar();
  $('meta[name=theme-color]').content = THEMES.find((x) => x[0] === theme)[2];
  return theme;
}
let theme = applyTheme(localStorage.getItem('gym-theme'));

/* ---------- اللغة ----------
   النصوص مكتوبة بالعربية في الكود. في الوضع الإنجليزي تُترجم بعد الرسم من قاموس i18n.js،
   والجمل المركّبة التي يختلف ترتيبها تُكتب بـ L(عربي, إنجليزي). */
let lang = localStorage.getItem('gym-lang') === 'en' ? 'en' : 'ar';
const L = (ar, en) => (lang === 'en' ? en : ar);
const tr = (s) => (lang === 'en' ? translate(String(s)) : s);
function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
  document.title = tr('برنامج الصالات الرياضية');
}
function setLang(l) { lang = l; localStorage.setItem('gym-lang', l); applyLang(); route(); }
function translateNode(root) {
  if (lang !== 'en' || !root || !root.nodeType) return;
  const AR = /[\u0600-\u06FF]/;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!AR.test(n.nodeValue) || n.parentElement?.closest('[data-raw]')) continue;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(n.nodeValue), out = translate(m[2]);
    if (out !== m[2]) n.nodeValue = m[1] + out + m[3];
  }
  if (root.querySelectorAll) for (const el of root.querySelectorAll('[placeholder],[title]')) {
    for (const a of ['placeholder', 'title']) { const v = el.getAttribute(a); if (v && AR.test(v)) el.setAttribute(a, translate(v)); }
  }
}
new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) translateNode(n.nodeType === 3 ? n.parentNode : n); })
  .observe(document.body, { childList: true, subtree: true });
applyLang();
const langBtn = () => `<button class="ibtn lang" data-lang title="${lang === 'en' ? 'العربية' : 'English'}" data-raw>${lang === 'en' ? 'ع' : 'EN'}</button>`;
document.addEventListener('click', (e) => { if (e.target.closest('[data-lang]')) setLang(lang === 'en' ? 'ar' : 'en'); });

async function api(path, method = 'GET', body) {
  const res = await fetch('/api' + path, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.me) { state.me = null; route(); }
  if (!res.ok) throw new Error(tr(data.error || 'حدث خطأ'));
  return data;
}

/* ---------- أدوات العرض ---------- */
const n = (v, d = 0) => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: d });
const money = (v) => `<span class="num">${n(v, 2)}</span> <em>${esc(tr(state.gym?.currency || ''))}</em>`;
const moneyBig = (v) => `<span class="num count">${n(v, 2)}</span> <em>${esc(tr(state.gym?.currency || ''))}</em>`;
const dateAr = (d) => (d ? `<span class="num">${+d.slice(8, 10)}</span> ${tr(MONTHS[+d.slice(5, 7) - 1])}${d.slice(0, 4) !== state.today?.slice(0, 4) ? ` <span class="num">${d.slice(0, 4)}</span>` : ''}` : '—');
const dayName = (d) => WEEK[(new Date(d + 'T00:00:00Z').getUTCDay() + 1) % 7];
const todayName = () => dayName(state.today);
const first = (name) => String(name || '').trim().split(' ')[0];
const greet = () => { const h = +new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Riyadh' }).format(new Date()); return h < 12 ? 'صباح الخير' : 'مساء الخير'; };
const time12 = (t) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `<span class="num">${h % 12 || 12}:${String(m).padStart(2, '0')}</span> ${L(h < 12 ? 'ص' : 'م', h < 12 ? 'AM' : 'PM')}`; };
const ph = (key) => `--ph:url(img/${key}.jpg)`;
function av(u, size = 40) {
  const st = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px`;
  if (u?.photo_v) return `<img class="av" style="${st}" src="/api/photo/${u.id}?v=${u.photo_v}" alt="" loading="lazy">`;
  return `<span class="av" style="${st}" data-raw>${esc(String(tr(u?.name || '?')).trim()[0] || '?')}</span>`;
}
const who = (u, sub, size, top) => `<span class="who">${av(u, size)}<span>${top ? `<small>${top}</small>` : ''}<b>${esc(u.name)}</b>${sub ? `<small>${sub}</small>` : ''}</span></span>`;
function focusOf(w) {
  if (w.focus) return w.focus;
  const t = w.title || '';
  const hit = [['صدر', 'chest'], ['ظهر', 'back'], ['رجل', 'legs'], ['سكوات', 'legs'], ['ذراع', 'arms'], ['بايسبس', 'arms'], ['كتف', 'shoulders'], ['أكتاف', 'shoulders'], ['بطن', 'core'], ['كارديو', 'cardio'], ['جري', 'cardio']].find(([k]) => t.includes(k));
  return hit ? hit[1] : 'arms';
}
const classPhoto = (c) => c.photo || (c.title.includes('يوغا') ? 'yoga' : c.title.includes('كروس') ? 'cross' : 'group');
function subTag(s) {
  if (!s) return '<span class="tag bad">منتهي</span>';
  if (!s.started) return '<span class="tag">يبدأ قريباً</span>';
  if (s.days_left <= 7) return `<span class="tag warn">${L(`باقي <span class="num">${s.days_left}</span> ${s.days_left > 2 && s.days_left < 11 ? 'أيام' : 'يوم'}`, `<span class="num">${s.days_left}</span> day${s.days_left === 1 ? '' : 's'} left`)}</span>`;
  return `<span class="tag ok">${L('ساري', 'Active')} · <span class="num">${s.days_left}</span> ${L('يوم', 'days')}</span>`;
}
const subKind = (s) => (!s ? 'bad' : !s.started ? 'ok' : s.days_left <= 7 ? 'warn' : 'ok');
function spark(pts) {
  const w = 120, h = 36, mx = Math.max(...pts), mn = Math.min(...pts);
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${(i * w / (pts.length - 1)).toFixed(1)},${(h - 4 - (v - mn) / (mx - mn || 1) * (h - 8)).toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
/* رسم مساحة ناعم: points = [{label, value}] */
function areaChart(points, fmt = (v) => n(v)) {
  if (points.length < 2) return `<div class="empty">${icon('chart-line', 28)}سجّل قياسين على الأقل ليظهر الرسم</div>`;
  const W = 600, H = 210, px = 36, top = 34, bot = 30, vs = points.map((p) => p.value);
  const lo = Math.min(...vs), hi = Math.max(...vs), pad = (hi - lo || hi || 1) * 0.25, a = lo - pad, b = hi + pad;
  const x = (i) => px + i * (W - 2 * px) / (points.length - 1), y = (v) => H - bot - (v - a) / (b - a) * (H - top - bot);
  let d = `M${x(0)},${y(vs[0])}`;
  for (let i = 1; i < vs.length; i++) { const c = (x(i - 1) + x(i)) / 2; d += ` C${c},${y(vs[i - 1])} ${c},${y(vs[i])} ${x(i)},${y(vs[i])}`; }
  const last = vs.length - 1, id = 'g' + Math.random().toString(36).slice(2, 7);
  return `<svg class="area" viewBox="0 0 ${W} ${H}"><defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".32"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    ${[0, 1, 2, 3].map((i) => `<line x1="${px}" x2="${W - px}" y1="${top + i * (H - top - bot) / 3}" y2="${top + i * (H - top - bot) / 3}" stroke="var(--line)" stroke-dasharray="3 5"/>`).join('')}
    <path d="${d} L${x(last)},${H - bot} L${x(0)},${H - bot} Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round"/>
    ${points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.value)}" r="${i === last ? 6 : 3.5}" fill="${i === last ? 'var(--accent)' : 'var(--card)'}" stroke="${i === last ? 'var(--card)' : 'var(--accent)'}" stroke-width="${i === last ? 3 : 2}"/>
      <text x="${x(i)}" y="${y(p.value) - 12}" text-anchor="middle" font-size="12" font-weight="600" fill="var(--ink)">${fmt(p.value)}</text>
      <text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--muted)">${esc(p.label)}</text>`).join('')}</svg>`;
}
function ring(pct, big, small) {
  const size = 92, sw = 9, r = (size - sw) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct));
  return `<div class="ringbox"><svg width="${size}" height="${size}"><circle cx="46" cy="46" r="${r}" fill="none" stroke="var(--ring-bg)" stroke-width="${sw}"/>
    <circle cx="46" cy="46" r="${r}" fill="none" stroke="var(--accent)" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${c * p} ${c}" transform="rotate(-90 46 46)"/></svg><div><b class="num">${big}</b><small>${small}</small></div></div>`;
}
function donut(parts, total, label) {
  const size = 150, sw = 16, r = (size - sw) / 2, c = 2 * Math.PI * r, sum = parts.reduce((a, p) => a + p.value, 0) || 1;
  let off = 0;
  const arcs = parts.map((p) => { const len = p.value / sum * c, el = `<circle cx="75" cy="75" r="${r}" fill="none" stroke="${p.color}" stroke-width="${sw}" stroke-dasharray="${Math.max(0, len - 3)} ${c}" stroke-dashoffset="${-off}" stroke-linecap="round" transform="rotate(-90 75 75)"/>`; off += len; return p.value ? el : ''; }).join('');
  return `<div class="donut"><div class="ringbox" style="width:150px;height:150px"><svg width="150" height="150" class="spin-in"><circle cx="75" cy="75" r="${r}" fill="none" stroke="var(--ring-bg)" stroke-width="${sw}"/>${arcs}</svg><div><b class="num count" style="font-size:30px">${total}</b><small>${label}</small></div></div>
    <div class="legend">${parts.map((p) => `<div><i style="background:${p.color}"></i><span>${p.label}</span><b class="num">${p.value}</b></div>`).join('')}</div></div>`;
}
function bars(items) {
  const mx = Math.max(1, ...items.map((i) => i.value));
  return `<div class="bars">${items.map((i) => `<div class="${i.on ? 'on' : ''}"><b class="num">${i.value}</b><i style="height:${Math.max(4, i.value / mx * 100)}%"></i><span>${i.label}</span></div>`).join('')}</div>`;
}
/* عدّاد يصعد من الصفر للأرقام المميزة بـ .count */
function countUp(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of root.querySelectorAll('.count')) {
    const raw = el.textContent.trim(), target = Number(raw.replace(/,/g, ''));
    if (!Number.isFinite(target) || target === 0 || /[^\d,.]/.test(raw)) continue;
    const dec = (raw.split('.')[1] || '').length, t0 = performance.now();
    const step = (now) => { const k = Math.min(1, (now - t0) / 700), v = target * (1 - Math.pow(1 - k, 3)); el.textContent = v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }); if (k < 1) requestAnimationFrame(step); else el.textContent = raw; };
    requestAnimationFrame(step);
  }
}
const statCard = (ic, label, value, note, cls = '', pts) => `<div class="card stat"><span class="stat-ic">${icon(ic)}</span><small>${label}</small><b>${value}</b><p class="${cls}">${note || '&nbsp;'}</p>${pts ? spark(pts) : ''}</div>`;
const empty = (ic, msg) => `<div class="empty">${icon(ic, 30)}${msg}</div>`;

function toast(msg) {
  native.tap();
  const t = $('#toast'); t.textContent = tr(msg); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2600);
}
let onModalClose = null;
function closeModal() { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; onModalClose?.(); onModalClose = null; }
function sheet(html) {
  const m = $('#modal');
  m.innerHTML = `<div class="sheet">${html}</div>`; m.hidden = false;
  m.onclick = (e) => { if (e.target === m || e.target.closest('[data-x]')) closeModal(); };
  return m.firstElementChild;
}
/* نافذة نموذج عامة: fields = [{name,label,type,value,options,required,placeholder} | {html}] */
function form(title, fields, onSubmit, opts = {}) {
  const el = sheet(`<form><h2>${esc(title)}</h2><div class="err" hidden></div>
    ${fields.map((f) => {
      if (f.html) return f.html;
      const a = `name="${f.name}" ${f.required ? 'required' : ''} placeholder="${esc(f.placeholder || '')}"`;
      let input;
      if (f.type === 'select') input = `<select ${a}>${f.options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(f.value ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      else if (f.type === 'textarea') input = `<textarea ${a}>${esc(f.value || '')}</textarea>`;
      else input = `<input ${a} type="${f.type || 'text'}" value="${esc(f.value ?? '')}" ${f.step ? `step="${f.step}"` : ''} ${f.ltr ? 'dir="ltr" style="text-align:right"' : ''} ${f.type === 'password' ? 'autocomplete="new-password"' : ''}>`;
      return `<label>${esc(f.label)}${input}</label>`;
    }).join('')}
    <div class="actions"><button class="btn">${esc(opts.ok || 'حفظ')}</button><button type="button" class="btn line" data-x>إلغاء</button></div></form>`);
  const f = $('form', el);
  opts.setup?.(f);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('.actions .btn', f); btn.disabled = true;
    try { await onSubmit(Object.fromEntries(new FormData(f)), f); closeModal(); route(); }
    catch (err) { const box = $('.err', f); box.textContent = err.message; box.hidden = false; btn.disabled = false; }
  };
  f.querySelector('input:not([type=radio]),select,textarea')?.focus();
}
async function act(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); route(); return r; } catch (e) { toast(e.message); }
}
const on = (sel, fn) => $$(sel).forEach((el) => { el.onclick = (e) => fn(el, e); });
const photoPick = (name, value) => `<div class="small muted">الصورة</div><div class="pick">${FOCUS.map(([k, l]) => `<label title="${l}"><input type="radio" name="${name}" value="${k}" ${k === value ? 'checked' : ''}><span style="${ph(k)}"></span></label>`).join('')}</div>`;

/* رفع صورة شخصية: تُقص مربعة وتُصغّر في المتصفح قبل الإرسال */
function pickPhoto(url) {
  const inp = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
  inp.onchange = async () => {
    const file = inp.files[0]; if (!file) return;
    try {
      const bmp = await createImageBitmap(file), side = Math.min(bmp.width, bmp.height), c = Object.assign(document.createElement('canvas'), { width: 320, height: 320 });
      c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 320, 320);
      await api(url, 'PUT', { data: c.toDataURL('image/jpeg', 0.85) });
      if (url === '/me/photo') state.me.photo_v = (state.me.photo_v || 0) + 1;
      toast('تم تحديث الصورة'); route();
    } catch (e) { toast(e.message || 'تعذر قراءة الصورة'); }
  };
  inp.click();
}

/* ---------- الدخول ---------- */
function loginView(mode = 'login') {
  const reg = mode === 'register', cb = cachedBrand();
  if (cb?.color && !state.me) { const r = document.documentElement.style; r.setProperty('--accent', cb.color); r.setProperty('--btn', `linear-gradient(90deg, ${mix(cb.color, '#000000', 0.12)}, ${mix(cb.color, '#ffffff', 0.18)})`); r.setProperty('--on-accent', lightOf(cb.color) ? '#0b0b0c' : '#fff'); }
  $('#app').innerHTML = `<div class="login">
    <div class="login-photo"${cb ? ` style="${ph(cb.photo || 'gym')}"` : ''}>
      <div class="brand">${cb ? brandMark(cb) : `<span class="brand-mark">${icon('dumbbell', 22)}</span>`}<b>${cb ? esc(cb.name) : 'برنامج الصالات الرياضية'}</b></div>
      <div class="glass-row"><div class="glass"><small>${L('دخل الشهر', 'Monthly revenue')}</small><b class="num">+18%</b>${spark([3, 4, 4, 6, 5, 7, 9])}</div><div class="glass"><small>${L('حضور اليوم', 'Check-ins today')}</small><b class="num">126</b><div class="faces"><span class="av" style="width:26px;height:26px;background:#c8f135"></span><span class="av" style="width:26px;height:26px;background:#fff"></span><span class="av" style="width:26px;height:26px;background:#8b9692"></span></div></div></div>
      <div><h1>${L('صالتك كلها <em>في مكان واحد</em>', 'Your whole gym, <em>in one place</em>')}</h1><p>اشتراكات، حضور، مدربين، برامج تمرين وأكل، وتطبيق لكل متدرب.</p></div>
      <div class="feats"><span>${icon('wallet', 16)} اشتراكات ومدفوعات</span><span>${icon('qr-code', 16)} حضور بالـ QR</span><span>${icon('dumbbell', 16)} برامج تمرين</span><span>${icon('chart-line', 16)} متابعة التقدم</span></div>
    </div>
    <div class="login-box"><div class="login-lang">${langBtn()}</div>${!NATIVE && state.apk ? `<a class="apk-chip" href="/download/gym.apk" download>${icon('smartphone', 16)} ${L('حمّل تطبيق أندرويد', 'Get the Android app')}</a>` : ''}<form id="lf">
      <h2>${reg ? 'سجّل صالتك' : 'أهلاً بعودتك'}</h2><p class="sub">${reg ? 'أنشئ حساب الصالة وابدأ في دقيقة' : 'سجّل دخولك برقم الجوال'}</p>
      <div class="err" hidden></div>
      ${reg ? `<div class="seg wide cpick">${[['SA', '🇸🇦 ' + L('السعودية', 'Saudi Arabia')], ['EG', '🇪🇬 ' + L('مصر', 'Egypt')]].map(([k, l], i) => `<label><input type="radio" name="country" value="${k}" ${i ? '' : 'checked'}><span>${l}</span></label>`).join('')}</div>
        <label>اسم الصالة<input name="gym_name" required></label>
        <div class="two"><label>اسمك<input name="name" required></label><label>المدينة<input name="city"></label></div>` : ''}
      <label>رقم الجوال<input name="phone" required inputmode="tel" dir="ltr" style="text-align:right" autocomplete="username" placeholder="05xxxxxxxx / 01xxxxxxxxx"></label>
      <label>كلمة السر<input name="password" type="password" required minlength="6" autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
      <button class="btn big">${reg ? 'إنشاء حساب الصالة' : 'دخول'}</button>
      <p class="small muted" style="text-align:center;margin-top:16px">${reg ? 'عندك حساب؟' : 'صاحب صالة جديد؟'} <button type="button" class="link" id="swap">${reg ? 'سجّل الدخول' : 'سجّل صالتك'}</button></p>
      ${reg ? '' : `<div class="demo"><small>جرّب الصالة التجريبية بضغطة واحدة</small><div>
        <button type="button" data-d="0500000001">${icon('layout-dashboard')}مالك</button><button type="button" data-d="0500000002">${icon('dumbbell')}مدرب</button><button type="button" data-d="0500000010">${icon('user')}متدرب</button></div></div>`}
    </form></div></div>`;
  const f = $('#lf');
  $('#swap').onclick = () => loginView(reg ? 'login' : 'register');
  on('[data-d]', (b) => { f.phone.value = b.dataset.d; f.password.value = '123456'; f.requestSubmit(); });
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { await api(reg ? '/register-gym' : '/login', 'POST', Object.fromEntries(new FormData(f))); location.hash = '#/'; await boot(); }
    catch (err) { const el = $('.err', f); el.textContent = err.message; el.hidden = false; }
  };
}

/* ---------- الهيكل ---------- */
const NAV = {
  owner: [['', 'layout-dashboard', 'الرئيسية'], ['members', 'users', 'الأعضاء'], ['attendance', 'scan-line', 'الحضور'], ['shop', 'shopping-bag', 'المتجر'], ['requests', 'inbox', 'الطلبات', 'd-only'],
    ['#', '', 'التواصل والتسويق'], ['notify', 'megaphone', 'التنبيهات والعروض', 'd-only'], ['chat', 'message-circle', 'الرسايل', 'd-only'], ['feed', 'messages-square', 'مجتمع الصالة', 'd-only'], ['events', 'party-popper', 'الفعاليات', 'd-only'], ['rewards', 'gift', 'النقاط والمكافآت', 'd-only'], ['complaints', 'flag', 'الشكاوى', 'd-only full'], ['leads', 'user-plus', 'عملاء محتملين', 'd-only'], ['retention', 'user-x', 'بطلوا ييجوا', 'd-only'], ['challenges', 'trophy', 'التحديات', 'd-only'],
    ['#', '', 'المدربين والتمارين'], ['team', 'users-round', 'فريق المدربين', 'd-only'], ['board', 'activity', 'متابعة الالتزام', 'd-only'], ['classes', 'calendar-days', 'الحصص', 'd-only'], ['templates', 'list-checks', 'قوالب التمارين', 'd-only'], ['myex', 'square-plus', 'تمارين المدربين', 'd-only'], ['library', 'book-open', 'مكتبة التمارين', 'd-only'], ['music', 'headphones', 'الموسيقى', 'd-only'],
    ['#', '', 'المكان'], ['book', 'calendar-check', 'المرافق والحجوزات', 'd-only'], ['equipment', 'wrench', 'الأجهزة', 'd-only'],
    ['#', '', 'الإدارة والتخصيص', 'full'], ['brand', 'paintbrush', 'هوية الصالة', 'd-only full'], ['plans', 'tags', 'الباقات', 'd-only full'], ['fields', 'list-plus', 'حقول الأعضاء', 'd-only full'], ['money', 'wallet', 'المالية', 'd-only full'], ['reports', 'chart-column', 'التقارير', 'd-only full'], ['settings', 'settings', 'الإعدادات', 'd-only full'], ['more', 'grid-2x2', 'كل حاجة']],
  coach: [['', 'users', 'متدربيني'], ['board', 'activity', 'الالتزام'], ['chat', 'message-circle', 'الرسايل'], ['notify', 'megaphone', 'تنبيه لمتدربيني', 'd-only'], ['classes', 'calendar-days', 'الحصص', 'd-only'], ['templates', 'list-checks', 'القوالب'], ['myex', 'square-plus', 'تماريني الخاصة', 'd-only'], ['library', 'book-open', 'مكتبة التمارين', 'd-only'], ['feed', 'messages-square', 'مجتمع الصالة', 'd-only'], ['events', 'party-popper', 'الفعاليات', 'd-only'], ['timer', 'alarm-clock', 'مؤقت التمارين', 'd-only'], ['more', 'grid-2x2', 'كل حاجة']],
  member: [['', 'house', 'الرئيسية'], ['workouts', 'dumbbell', 'برنامجي'], ['diet', 'salad', 'الأكل'], ['progress', 'chart-line', 'تقدمي'], ['feed', 'messages-square', 'المجتمع', 'd-only'], ['chat', 'message-circle', 'مدربي', 'd-only'], ['classes', 'calendar-days', 'الحصص', 'd-only'], ['book', 'calendar-check', 'احجز', 'd-only'], ['rewards', 'gift', 'نقطي', 'd-only'], ['card', 'id-card', 'كارت العضوية', 'd-only'], ['more', 'grid-2x2', 'كل حاجة']],
};
function shell(page, html) {
  const u = state.me;
  $('#app').innerHTML = `<div class="shell">
    <aside class="side">
      <div class="brand">${brandMark()}<span><b>${brandName()}</b><small>${esc(state.gym.tagline || state.gym.city || '')}</small></span></div>
      <nav>${NAV[u.role].filter(([, , , c = '']) => !(u.perm === 'reception' && c.includes('full'))).map(([p, ic, l, c = '']) => p === '#' ? `<span class="nav-sec d-only">${l}</span>` : `<a href="#/${p}" class="${c} ${p === page ? 'on' : ''}">${icon(ic, 21)}<span>${l}</span>${p === 'requests' && state.badge ? `<i class="badge num">${state.badge}</i>` : ''}${p === 'more' && state.badge ? '<i class="dot"></i>' : ''}</a>`).join('')}</nav>
      <div class="me"><a href="#/account">${av(u, 38)}<span style="min-width:0"><b>${esc(u.name)}</b><small>${ROLE[u.role]}</small></span></a><button data-out title="خروج">${icon('log-out', 18)}</button></div>
    </aside>
    <main class="main">${html}</main></div><button class="vfab" data-voice title="${L('المساعد الصوتي', 'Voice assistant')}">${icon('mic', 24)}</button>`;
  on('[data-out]', async () => { await api('/logout', 'POST'); state.me = null; route.reminded = false; route(); });
  countUp($('#app'));
}
const bellBtn = () => `<button class="ibtn bell" data-bell title="${tr('التنبيهات')}">${icon('bell', 19)}${state.unread ? `<i class="badge num">${state.unread > 9 ? '9+' : state.unread}</i>` : ''}</button>`;
const head = (title, sub, actions = '') => `<div class="head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="head-actions">${actions}${bellBtn()}${langBtn()}</div></div>`;
document.addEventListener('click', (e) => { if (e.target.closest('[data-bell]')) openNotifications(); });

/* ---------- المالك ---------- */
async function ownerHome() {
  const [d, classes] = await Promise.all([api('/owner/dashboard'), api('/classes')]);
  const delta = d.revenue_prev ? Math.round((d.revenue_month - d.revenue_prev) / d.revenue_prev * 100) : null;
  state.badge = d.requests;
  const todayCls = classes.filter((c) => c.day === todayName());
  const people = (rows, tag, msg) => (rows.length ? `<div class="list">${rows.map((r) => `<a href="#/member/${r.id}">${who(r, `<span class="num">${esc(r.phone)}</span>`)}<span class="tag ${tag}">${r.end_date ? dateAr(r.end_date) : 'بدون اشتراك'}</span></a>`).join('')}</div>` : empty('circle-check', msg));
  shell('', `${head(`${tr(greet())}${L('،', ',')} ${esc(first(state.me.name))}`, `${tr(todayName())} ${dateAr(state.today)}`, `<a class="search hide-m" href="#/members">${icon('search', 18)} ابحث عن عضو أو جوال</a>${isFull() ? `<button class="ibtn" id="dcust" title="${L('خصّص اللوحة', 'Customise dashboard')}">${icon('layout-dashboard', 19)}</button>` : ''}<button class="btn" id="add">${icon('plus', 18)} عضو جديد</button>`)}
    ${d.requests ? `<a class="notice act" href="#/requests">${icon('inbox', 20)}<span><b>${L(`عندك <span class="num">${d.requests}</span> طلب جديد`, `You have <span class="num">${d.requests}</span> new request${d.requests === 1 ? '' : 's'}`)}</b><small>${L('تجميد أو تجديد من تطبيق الأعضاء', 'Freeze or renewal requests from the member app')}</small></span>${icon('chevron-left', 18)}</a>` : ''}
    <section class="banner" data-w="banner" style="${ph('gym')}"><div><small>حضروا اليوم</small><b class="big"><span class="num count">${d.checkins_today}</span> <span>${L('عضو', 'members')}</span></b><p>${L(`من <span class="num">${d.active}</span> عضو اشتراكهم ساري`, `of <span class="num">${d.active}</span> active members`)}</p></div>
      ${d.recent.length ? `<div class="faces">${[...d.recent].sort((a, b) => (b.photo_v ? 1 : 0) - (a.photo_v ? 1 : 0)).slice(0, 5).map((r) => av(r, 42)).join('')}${d.checkins_today > 5 ? `<span class="av" style="width:42px;height:42px;font-size:12px;background:var(--accent);color:var(--on-accent);direction:ltr">+${d.checkins_today - 5}</span>` : ''}</div>` : ''}</section>
    <section class="grid g4" data-w="kpis">
      ${statCard('users', 'أعضاء باشتراك ساري', `<span class="num count">${n(d.active)}</span>`, d.new_month ? L(`+<span class="num">${d.new_month}</span> عضو جديد هذا الشهر`, `+<span class="num">${d.new_month}</span> new this month`) : L(`من <span class="num">${d.members}</span> عضو`, `of <span class="num">${d.members}</span> members`), d.new_month ? '' : 'flat')}
      ${statCard('wallet', L(`دخل ${MONTHS[+state.today.slice(5, 7) - 1]}`, `${tr(MONTHS[+state.today.slice(5, 7) - 1])} revenue`), moneyBig(d.revenue_month), delta === null ? '' : `<span class="num">${delta > 0 ? '+' : ''}${delta}%</span> ${L('عن الشهر الماضي', 'vs last month')}`, delta < 0 ? 'down' : '', d.months.map((m) => m.total))}
      ${statCard('scan-line', 'حضور اليوم', `<span class="num count">${d.checkins_today}</span>`, L(`<span class="num">${d.coaches}</span> مدرب في الفريق`, `<span class="num">${d.coaches}</span> coaches on the team`), 'flat', d.week.map((w) => w.count))}
      ${statCard('alarm-clock', 'تنتهي خلال أسبوع', `<span class="num count">${d.expiring.length}</span>`, d.due_total ? `${L('مبالغ لم تُحصّل', 'Unpaid')} ${money(d.due_total)}` : 'لا توجد مبالغ معلّقة', d.due_total ? 'down' : 'flat')}
    </section>
    <section class="grid g21" data-w="income">
      <div class="card"><div class="ch"><h2>الدخل الشهري</h2><span class="tag acc">آخر 6 شهور</span></div>${areaChart(d.months.map((m) => ({ label: tr(MONTHS[+m.month.slice(5) - 1]), value: m.total })))}</div>
      <div class="card"><div class="ch"><h2>حالة الاشتراكات</h2><a href="#/members">كل الأعضاء</a></div>${donut([{ label: tr('ساري'), value: Math.max(0, d.active - d.expiring.length), color: 'var(--accent)' }, { label: tr('قرب ينتهي'), value: d.expiring.length, color: 'var(--warn)' }, { label: tr('منتهي'), value: d.members - d.active, color: 'var(--bad)' }], d.members, tr('عضو'))}</div>
    </section>
    <section class="grid g21" data-w="week">
      <div class="card"><div class="ch"><h2>الحضور آخر 7 أيام</h2><span class="tag acc">${L('المتوسط', 'Avg')} <span class="num">${Math.round(d.week.reduce((a, w) => a + w.count, 0) / 7)}</span></span></div>${bars(d.week.map((w) => ({ label: w.day === state.today ? tr('اليوم') : L(dayName(w.day), tr(dayName(w.day)).slice(0, 3)), value: w.count, on: w.day === state.today })))}</div>
      <div class="card"><div class="ch"><h2>حصص اليوم</h2><a href="#/classes">كل الحصص</a></div>${todayCls.map((c) => `<div class="cl"><img src="img/${classPhoto(c)}.jpg" alt=""><span><b>${esc(c.title)}</b><small>${time12(c.time)} · ${esc(c.coach_name || tr('بدون مدرب'))}</small></span><span class="tag ${c.booked >= c.capacity ? 'warn' : 'acc'} num">${c.booked}/${c.capacity}</span></div>`).join('') || empty('calendar-days', 'لا توجد حصص اليوم')}</div>
    </section>
    <section class="grid g21" id="oextra" data-w="extras"></section>
    <section class="grid g3" data-w="lists">
      <div class="card"><div class="ch"><h2>تنتهي خلال أسبوع</h2></div>${people(d.expiring, 'warn', 'لا اشتراكات تنتهي قريباً')}</div>
      <div class="card"><div class="ch"><h2>تحتاج تجديد</h2></div>${people(d.expired, 'bad', 'كل الاشتراكات سارية')}</div>
      <div class="card"><div class="ch"><h2>الأكثر التزاماً هذا الشهر</h2></div>${d.top.length ? `<div class="list">${d.top.map((r, i) => `<a href="#/member/${r.id}"><span class="who"><span class="rank num">${i + 1}</span>${av(r)}<span><b>${esc(r.name)}</b></span></span><span class="tag acc"><span class="num">${r.n}</span> ${L('يوم', 'days')}</span></a>`).join('')}</div>` : empty('trophy', 'لا يوجد حضور بعد')}</div>
    </section>
    <div id="bdays" data-w="birthdays"></div>
    <section class="card" data-w="risk"><div class="ch"><h2>${icon('user-x', 18)} بطلوا ييجوا</h2><span style="display:flex;gap:8px;align-items:center">${d.frozen_now ? `<span class="tag">${icon('snowflake', 13)} <span class="num">${d.frozen_now}</span> ${L('مجمّد', 'frozen')}</span>` : ''}<a href="#/retention">${L(`الكل (<span class="num">${d.at_risk_count}</span>)`, `All (<span class="num">${d.at_risk_count}</span>)`)}</a></span></div>
      ${d.at_risk.length ? `<div class="list risk">${d.at_risk.map(riskRow).join('')}</div>` : empty('circle-check', 'كل الأعضاء بييجوا بانتظام')}</section>`);
  wireWa();
  $('#add').onclick = () => memberForm();
  applyDash(); ownerExtras();
  on('#dcust', () => dashCustomize());
  birthdaysCard().then((h) => { const b = $('#bdays'); if (b && h) { b.innerHTML = h; translateNode(b); } });
}

async function memberForm(m, pre = {}) {
  const coaches = await api('/coaches');
  form(m ? 'تعديل بيانات العضو' : pre.invite_id ? 'تسجيل عضو من دعوة' : 'عضو جديد', [
    { name: 'name', label: 'الاسم', value: m?.name ?? pre.name, required: true },
    { name: 'phone', label: 'رقم الجوال (يدخل به التطبيق)', value: m?.phone ?? pre.phone, required: true, ltr: true },
    ...(pre.invite_id ? [{ html: `<input type="hidden" name="invite_id" value="${pre.invite_id}"><p class="notice ok small" style="margin-bottom:12px">${icon('gift', 16)} <span>${tr('صاحب الدعوة هياخد المكافأة أول ما العضو يشترك')}</span></p>` }] : []),
    { name: 'password', label: m ? 'كلمة سر جديدة (اتركها فارغة لعدم التغيير)' : 'كلمة السر', type: 'password', required: !m },
    { name: 'coach_id', label: 'المدرب', type: 'select', value: m?.coach_id ?? '', options: [['', 'بدون مدرب'], ...coaches.map((c) => [c.id, c.name])] },
    { name: 'gender', label: 'النوع', type: 'select', value: m?.gender ?? '', options: [['', '—'], ['ذكر', 'ذكر'], ['أنثى', 'أنثى']] },
    { name: 'goal', label: 'الهدف', value: m?.goal, placeholder: 'مثال: تخسيس 5 كيلو' },
    { name: 'birthday', label: 'تاريخ الميلاد (اختياري، عشان نهنيه)', type: 'date', value: m?.birthday ?? '' },
  ], async (d) => {
    if (m && !d.password) delete d.password;
    if (m) await api('/members/' + m.id, 'PUT', d);
    else { const r = await api('/members', 'POST', d); location.hash = '#/member/' + r.id; if (r.invite_id) { toast('اتسجل العضو واتربط بالدعوة'); return; } }
    toast('تم الحفظ');
  });
}

let memberFilter = 'all';
async function membersPage() {
  const owner = state.me.role === 'owner';
  const list = (await api('/members')).sort((a, b) => (b.last_checkin || '').localeCompare(a.last_checkin || '') || (b.photo_v ? 1 : 0) - (a.photo_v ? 1 : 0) || a.name.localeCompare(b.name, 'ar'));
  const kinds = { all: () => true, ok: (m) => m.subscription && subKind(m.subscription) === 'ok', warn: (m) => subKind(m.subscription) === 'warn', bad: (m) => !m.subscription };
  const chip = (k, l) => `<button data-f="${k}" class="${memberFilter === k ? 'on' : ''}">${l}<span class="num">${list.filter(kinds[k]).length}</span></button>`;
  shell('members', `${head(owner ? 'الأعضاء' : 'متدربيني', `<span class="num">${list.length}</span> ${L('عضو', 'members')}`,
    `<label class="search" style="margin:0">${icon('search', 18)}<input id="q" placeholder="بحث بالاسم أو الجوال"></label>${owner ? `<button class="btn" id="add">${icon('plus', 18)} عضو جديد</button>` : ''}`)}
    <div class="chips">${chip('all', 'الكل')}${chip('ok', 'ساري')}${chip('warn', 'قرب ينتهي')}${chip('bad', 'منتهي')}</div>
    <div class="card"><div class="table-wrap"><table><thead><tr><th>العضو</th><th class="hide-m">الباقة</th><th>الاشتراك</th><th class="hide-m">المدرب</th><th class="hide-m">آخر حضور</th><th></th></tr></thead><tbody id="rows"></tbody></table></div></div>`);
  const draw = (term = '') => {
    const rows = list.filter(kinds[memberFilter]).filter((m) => !term || m.name.includes(term) || m.phone.includes(term));
    $('#rows').innerHTML = rows.map((m) => `<tr class="click" data-id="${m.id}"><td>${who(m, `<span class="num">${esc(m.phone)}</span>`)}</td>
      <td class="hide-m">${esc(m.subscription?.plan_name || '—')}</td>
      <td>${subTag(m.subscription)}${m.subscription?.due ? ` <span class="tag warn hide-m">${L('عليه', 'Owes')} ${money(m.subscription.due)}</span>` : ''}</td>
      <td class="hide-m">${esc(m.coach_name || '—')}</td><td class="hide-m">${m.last_checkin === state.today ? '<span class="tag ok">اليوم</span>' : dateAr(m.last_checkin)}</td>
      <td style="text-align:end">${owner ? `<button class="btn ghost sm hide-m" data-in="${m.id}">${icon('check', 15)} حضور</button> ` : ''}${icon('chevron-left', 18)}</td></tr>`).join('') || `<tr><td colspan="6">${empty('users', 'لا يوجد أعضاء')}</td></tr>`;
  };
  draw();
  $('#q').oninput = (e) => draw(e.target.value.trim());
  on('[data-f]', (b) => { memberFilter = b.dataset.f; route(); });
  $('#rows').onclick = (e) => {
    const b = e.target.closest('[data-in]');
    if (b) return act(async () => { const r = await ownerCheckin(`/members/${b.dataset.in}/checkin`); if (r) toast(r.already ? 'مسجل حضوره اليوم من قبل' : 'تم تسجيل الحضور'); });
    const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = '#/member/' + tr.dataset.id;
  };
  if (owner) $('#add').onclick = () => memberForm();
}

/* مسح رمز العضو بالكاميرا، أو إدخاله يدوياً إذا لم يدعم المتصفح المسح */
async function scanQr() {
  const canScan = 'BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia;
  const el = sheet(`<h2>مسح رمز العضو</h2>${canScan ? '<video class="scan" playsinline muted></video>' : '<p class="muted" style="margin-bottom:12px">المسح بالكاميرا غير مدعوم في هذا المتصفح. اكتب الرمز أو استخدم البحث بالاسم.</p>'}
    <form><label>الرمز<input name="code" dir="ltr" placeholder="GYM:... / INV:..." autocomplete="off"></label><div class="actions"><button class="btn">تسجيل الحضور</button><button type="button" class="btn line" data-x>إغلاق</button></div></form>`);
  const submit = async (code) => {
    try {
      const r = await ownerCheckin('/checkin-code', { code });
      if (!r) return false;
      closeModal();
      if (r.invite) toast(L(`زيارة مجانية: ${r.invite.name} (دعوة من ${first(r.invite.from)})`, `Free visit: ${tr(r.invite.name)} (invited by ${tr(first(r.invite.from))})`));
      else toast(r.already ? L(`${r.member.name} مسجل حضوره اليوم`, `${tr(r.member.name)} already checked in today`) : L(`تم تسجيل حضور ${r.member.name}`, `${tr(r.member.name)} checked in`));
      route(); return true;
    }
    catch (e) { toast(e.message); return false; }
  };
  $('form', el).onsubmit = (e) => { e.preventDefault(); const c = e.target.code.value.trim(); if (c) submit(c); };
  if (!canScan) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const video = $('video', el), det = new BarcodeDetector({ formats: ['qr_code'] });
    let stop = false, busy = false;
    onModalClose = () => { stop = true; stream.getTracks().forEach((t) => t.stop()); };
    video.srcObject = stream; await video.play();
    const tick = async () => {
      if (stop) return;
      if (!busy) { busy = true; try { const hit = (await det.detect(video))[0]; if (/^(GYM|INV):/.test(hit?.rawValue || '') && await submit(hit.rawValue)) return; } catch { /* إطار غير جاهز */ } busy = false; }
      setTimeout(tick, 350);
    };
    tick();
  } catch { $('video', el)?.replaceWith(Object.assign(document.createElement('p'), { className: 'muted', textContent: 'لم يُسمح باستخدام الكاميرا. اكتب الرمز يدوياً.' })); }
}

async function attendancePage() {
  const [rows, members] = await Promise.all([api('/checkins'), api('/members')]);
  const here = new Set(rows.map((r) => r.member_id));
  shell('attendance', `${head('الحضور', `${tr(todayName())} ${dateAr(state.today)}`, `<button class="btn" id="scan">${icon('qr-code', 18)} مسح رمز العضو</button>`)}
    <div class="grid g2">
      <div class="card"><div class="ch"><h2>تسجيل حضور بالاسم</h2></div>
        <label class="search" style="margin:0">${icon('search', 18)}<input id="q" placeholder="اكتب اسم العضو أو جواله"></label><div class="list" id="found" style="margin-top:14px"></div></div>
      <div class="card"><div class="ch"><h2>الحاضرون اليوم</h2><span class="tag acc num">${rows.length}</span></div>${rows.length ? `<div class="list">${rows.map((r) => `<a href="#/member/${r.member_id}">${who({ id: r.member_id, name: r.name, photo_v: r.photo_v }, `<span class="num">${esc(r.phone)}</span>`)}<span class="muted small">${time12((r.at || '').slice(11, 16))}</span></a>`).join('')}</div>` : empty('scan-line', 'لم يحضر أحد بعد')}</div>
    </div>`);
  $('#scan').onclick = scanQr;
  $('#q').oninput = (e) => {
    const term = e.target.value.trim();
    const hit = term ? members.filter((m) => m.name.includes(term) || m.phone.includes(term)).slice(0, 8) : [];
    $('#found').innerHTML = hit.map((m) => `<div>${who(m, subTag(m.subscription))}${here.has(m.id) ? '<span class="tag ok">حاضر</span>' : `<button class="btn sm" data-in="${m.id}">${icon('check', 15)} حضور</button>`}</div>`).join('') || (term ? empty('search', 'لا يوجد عضو بهذا الاسم') : '');
    on('#found [data-in]', (b) => act(async () => { if (await ownerCheckin(`/members/${b.dataset.in}/checkin`)) toast('تم تسجيل الحضور'); }));
  };
}

async function coachesPage() {
  const list = await api('/coaches');
  shell('coaches', `${head('المدربين', `<span class="num">${list.length}</span> ${L('مدرب', 'coaches')}`, `<button class="btn" id="add">${icon('plus', 18)} مدرب جديد</button>`)}
    <div class="grid g3">${list.map((c) => `<div class="card coach-card"><span class="av-edit">${av(c, 84)}<button data-photo="${c.id}" title="تغيير الصورة">${icon('camera', 15)}</button></span>
      <h2>${esc(c.name)}</h2><span class="tag acc" style="margin-top:6px">${esc(c.specialty || 'مدرب')}</span>
      <div class="kv"><div><b class="num">${c.members}</b><small>متدرب</small></div><div><b class="num" style="font-size:15px;line-height:1.9">${esc(c.phone)}</b><small>الجوال</small></div></div>
      <button class="btn danger sm" data-del="${c.id}">إيقاف الحساب</button></div>`).join('') || `<div class="card">${empty('dumbbell', 'لم تضف مدربين بعد')}</div>`}</div>`);
  $('#add').onclick = () => form('مدرب جديد', [
    { name: 'name', label: 'الاسم', required: true }, { name: 'phone', label: 'رقم الجوال (يدخل به التطبيق)', required: true, ltr: true },
    { name: 'password', label: 'كلمة السر', type: 'password', required: true }, { name: 'specialty', label: 'التخصص', placeholder: 'مثال: كمال أجسام' },
  ], (d) => api('/coaches', 'POST', d));
  on('[data-photo]', (b) => pickPhoto(`/users/${b.dataset.photo}/photo`));
  on('[data-del]', (b) => confirm(tr('إيقاف حساب المدرب؟ متدربوه سيبقون بدون مدرب.')) && act(() => api('/coaches/' + b.dataset.del, 'DELETE'), 'تم الإيقاف'));
}

async function moneyPage() {
  const [plans, pays, d] = await Promise.all([api('/plans'), api('/payments'), api('/owner/dashboard')]);
  shell('money', `${head('المالية', 'الباقات والمدفوعات', `<button class="btn" id="add">${icon('plus', 18)} باقة جديدة</button>`)}${isFull() ? chipsNav('money', FIN_TABS, '') : ''}
    <div class="grid g3">${statCard('wallet', L(`دخل ${MONTHS[+state.today.slice(5, 7) - 1]}`, `${tr(MONTHS[+state.today.slice(5, 7) - 1])} revenue`), moneyBig(d.revenue_month), '', '', d.months.map((m) => m.total))}${statCard('banknote', 'الشهر الماضي', money(d.revenue_prev), '')}${statCard('circle-alert', 'مبالغ لم تُحصّل', money(d.due_total), '')}</div>
    <div class="ch" style="margin:6px 0 -4px"><h2>الباقات</h2></div>
    <div class="grid g3">${plans.map((p) => `<div class="card"><div class="row"><span class="tag acc"><span class="num">${p.days}</span> ${L('يوم', 'days')}</span><button class="ibtn" style="width:32px;height:32px;color:var(--bad)" data-del="${p.id}" title="حذف">${icon('trash-2', 15)}</button></div>
      <h2 style="margin-top:12px">${esc(p.name)}</h2><div class="stat" style="padding:0"><b>${money(p.price)}</b></div></div>`).join('')}</div>
    <div class="card"><div class="ch"><h2>آخر المدفوعات</h2></div><div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>العضو</th><th class="hide-m">الباقة</th><th class="hide-m">الطريقة</th><th>المبلغ</th><th></th></tr></thead><tbody>
    ${pays.map((p) => `<tr><td>${dateAr(p.paid_on)}</td><td><b style="font-weight:600">${esc(p.member_name)}</b></td><td class="hide-m">${p.kind && p.kind !== 'sub' ? `<span class="tag ${p.kind === 'pt' ? 'acc' : ''}">${tr(p.kind === 'pt' ? 'تدريب شخصي' : 'المتجر')}</span> ` : ''}${esc(p.plan_name || p.note || '—')}</td><td class="hide-m"><span class="tag">${esc(p.method)}</span></td><td><b>${money(p.amount)}</b></td><td style="text-align:end"><a class="ibtn" style="width:32px;height:32px" href="#/invoice/${p.id}" title="فاتورة">${icon('receipt', 15)}</a></td></tr>`).join('') || `<tr><td colspan="6">${empty('wallet', 'لا يوجد مدفوعات')}</td></tr>`}</tbody></table></div></div>`);
  $('#add').onclick = () => form('باقة جديدة', [
    { name: 'name', label: 'اسم الباقة', required: true, placeholder: 'مثال: 6 شهور' },
    { name: 'days', label: 'المدة بالأيام', type: 'number', required: true }, { name: 'price', label: 'السعر', type: 'number', step: 'any', required: true },
  ], (d2) => api('/plans', 'POST', d2));
  on('[data-del]', (b) => confirm(tr('حذف الباقة؟ الاشتراكات الحالية لا تتأثر.')) && act(() => api('/plans/' + b.dataset.del, 'DELETE')));
}

function morePage() {
  const item = (href, ic, l, s) => `<a href="#/${href}">${`<span class="who"><span class="stat-ic" style="margin:0">${icon(ic)}</span><span><b>${l}</b><small>${s}</small></span></span>`}${icon('chevron-left', 18)}</a>`;
  shell('more', `${head('المزيد', '')}<div class="card"><div class="list">${item('requests', 'inbox', L(`الطلبات${state.badge ? ` (<span class="num">${state.badge}</span>)` : ''}`, `Requests${state.badge ? ` (<span class="num">${state.badge}</span>)` : ''}`), 'تجميد وتجديد ودعوات')}${item('notify', 'megaphone', 'التنبيهات والعروض', 'حملات لشرائح الأعضاء وتنبيهات تلقائية')}${item('offers', 'badge-percent', 'العروض والخدمات', 'عروض يطلبها العضو بضغطة')}${isFull() ? item('complaints', 'flag', 'الشكاوى', 'بتوصلك إنت بس') : ''}${item('team', 'users-round', 'فريق المدربين', 'كل مدرب ومتدربينه وأداؤه')}${item('board', 'activity', 'متابعة الالتزام', 'مين ملتزم بالتمرين والأكل ومين محتاج متابعة')}${item('chat', 'message-circle', 'الرسايل', 'محادثات مع الأعضاء والمدربين')}${item('retention', 'user-x', 'بطلوا ييجوا', 'الغايبين ورسالة واتساب جاهزة')}${item('shop', 'shopping-bag', 'المتجر', 'بيع سريع ومخزون')}${item('leads', 'user-plus', 'العملاء المحتملين', 'متابعة اللي سألوا ولسه ما اشتركوش')}${item('challenges', 'trophy', 'التحديات', 'لوحة الأبطال والجوايز')}${isFull() ? item('reports', 'chart-column', 'التقارير', 'ساعات الذروة، التجديد، تصدير Excel') : ''}${item('templates', 'list-checks', 'قوالب التمارين', 'برامج جاهزة توزعها بضغطة')}${item('library', 'person-standing', 'مكتبة التمارين', 'رسوم متحركة، خريطة الجسم، ولينكات اليوتيوب')}${item('quick', 'timer', 'تمارين سريعة', '10 و15 و20 دقيقة من غير أدوات')}${item('music', 'headphones', 'الموسيقى', 'قايمة الصالة وإيقاع التمرين')}${item('equipment', 'wrench', 'الأجهزة والصيانة', 'الأعطال ومواعيد الصيانة')}${item('coaches', 'dumbbell', 'المدربين', 'إضافة المدربين ومتابعتهم')}${item('classes', 'calendar-days', 'الحصص', 'جدول الحصص الجماعية')}${isFull() ? item('settings', 'settings', 'إعدادات الصالة', 'الأوقات، العقد، الموظفين، الرقم الضريبي') : ''}${item('account', 'user', 'حسابي', 'الصورة، كلمة السر، شكل التطبيق')}</div></div>`);
}

/* ---------- الحصص (للجميع) ---------- */
async function classesPage() {
  const u = state.me, list = await api('/classes');
  const coaches = u.role === 'owner' ? await api('/coaches') : [];
  const start = WEEK.indexOf(todayName()), order = [...WEEK.slice(start), ...WEEK.slice(0, start)];
  const byDay = order.map((d) => [d, list.filter((c) => c.day === d)]).filter(([, l]) => l.length);
  shell('classes', `${head('الحصص الجماعية', 'جدول الأسبوع', u.role !== 'member' ? `<button class="btn" id="add">${icon('plus', 18)} حصة جديدة</button>` : '')}
    ${byDay.length ? `<div class="grid g3">${byDay.flatMap(([d, l]) => l.map((c) => {
      const full = c.booked >= c.capacity, can = u.role === 'owner' || (u.role === 'coach' && c.coach_id === u.id);
      return `<div class="pcard"><div class="pcard-img" style="${ph(classPhoto(c))}"><div class="corner">${c.mine ? `<span class="tag" style="background:var(--accent);color:var(--on-accent)">محجوزة</span>` : ''}<span class="tag">${tr(d === todayName() ? 'اليوم' : d)} · ${time12(c.time)}</span></div><h2>${esc(c.title)}</h2><small>${esc(c.coach_name || 'بدون مدرب')}</small></div>
        <div class="pcard-body"><div class="row small"><span class="muted">${full ? 'مكتملة' : L(`باقي <span class="num">${c.capacity - c.booked}</span> مكان`, `<span class="num">${c.capacity - c.booked}</span> spots left`)}</span><b class="num">${c.booked}/${c.capacity}</b></div><div class="meter"><i style="width:${Math.min(100, c.booked / c.capacity * 100)}%"></i></div>
        ${u.role === 'member' ? (!c.mine && full ? `<button class="btn ${c.my_wait ? 'line' : 'ghost'}" data-wait="${c.id}">${icon('hourglass', 16)} ${c.my_wait ? L(`في قائمة الانتظار (رقم ${c.my_wait})`, `On waitlist (#${c.my_wait})`) : L('انضم لقائمة الانتظار', 'Join the waitlist')}</button>` : `<button class="btn ${c.mine ? 'danger' : ''}" data-book="${c.id}">${c.mine ? 'إلغاء الحجز' : 'احجز مكانك'}</button>`)
          : `<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-roster="${c.id}">${icon('users', 15)} ${L('الحاضرين', 'Roster')}${c.waiting ? ` · ${L('انتظار', 'waitlist')} <span class="num">${c.waiting}</span>` : ''}</button>${can ? `<button class="btn ghost sm" data-del="${c.id}" style="color:var(--bad)">${icon('trash-2', 15)} حذف</button>` : ''}</div>`}</div></div>`;
    })).join('')}</div>` : `<div class="card">${empty('calendar-days', 'لا يوجد حصص في الجدول')}</div>`}`);
  if ($('#add')) $('#add').onclick = () => form('حصة جديدة', [
    { name: 'title', label: 'اسم الحصة', required: true, placeholder: 'مثال: كروس فت' },
    { name: 'day', label: 'اليوم', type: 'select', options: WEEK.map((d) => [d, d]) },
    { name: 'time', label: 'الوقت', type: 'time', required: true, value: '18:00' },
    { name: 'capacity', label: 'أقصى عدد', type: 'number', value: 15, required: true },
    ...(u.role === 'owner' ? [{ name: 'coach_id', label: 'المدرب', type: 'select', options: [['', 'بدون مدرب'], ...coaches.map((c) => [c.id, c.name])] }] : []),
    { html: photoPick('photo', 'group') },
  ], (d) => api('/classes', 'POST', d));
  on('[data-book]', (b) => act(async () => { const r = await api(`/classes/${b.dataset.book}/book`, 'POST'); toast(r.booked ? 'تم الحجز' : 'تم إلغاء الحجز'); native.remind(); }));
  on('[data-wait]', (b) => act(async () => { const r = await api(`/classes/${b.dataset.wait}/waitlist`, 'POST'); toast(r.waiting ? L(`انضميت لقائمة الانتظار، دورك رقم ${r.position}. هنبلغك أول ما يفضى مكان`, `You're #${r.position} on the waitlist. We'll notify you when a spot opens`) : 'اتشالت من قائمة الانتظار'); }));
  on('[data-roster]', (b) => rosterSheet(b.dataset.roster));
  on('[data-del]', (b) => confirm(tr('حذف الحصة؟')) && act(() => api('/classes/' + b.dataset.del, 'DELETE')));
}

/* ---------- أجزاء مشتركة لملف العضو ---------- */
const weightPoints = (rows) => rows.filter((r) => r.weight != null).slice(-8).map((r) => ({ label: `${+r.day.slice(8)}/${+r.day.slice(5, 7)}`, value: r.weight }));
function weightDelta(rows) {
  const pts = rows.filter((r) => r.weight != null);
  if (pts.length < 2) return null;
  return Math.round((pts.at(-1).weight - pts[0].weight) * 10) / 10;
}
function workoutCard(w, mode) {
  return `<div class="pcard"><div class="pcard-img" style="${ph(focusOf(w))}"><div class="corner">${w.done_today ? `<span class="tag" style="background:var(--accent);color:var(--on-accent)">${icon('check', 13)} تم اليوم</span>` : ''}${w.day ? `<span class="tag">${esc(tr(w.day))}${w.day === todayName() ? ` · ${tr('اليوم')}` : ''}</span>` : ''}</div>
      <h2>${esc(w.title)}</h2><small><span class="num">${w.exercises.length}</span> ${L('تمارين', 'exercises')}</small></div>
    <div class="pcard-body"><div>${w.exercises.map((e, i) => `<div class="ex ${exInfo(e.name) ? 'has-anim' : ''}" ${exInfo(e.name) ? `data-exs="${esc(e.name)}"` : ''}>${exInfo(e.name) ? moveSvg(exInfo(e.name).anim, 40, 'still') : `<i class="num">${i + 1}</i>`}<span><b>${esc(e.name)}</b>${e.weight ? `<small>${esc(e.weight)}</small>` : ''}</span><em class="num">${esc(e.sets)} × ${esc(e.reps)}</em></div>`).join('') || '<div class="muted small">لا يوجد تمارين</div>'}</div>
      <div style="display:flex;gap:8px;margin-top:auto">${mode === 'edit' ? `<button class="btn ghost sm" data-edit="${w.id}">${icon('pencil', 15)} تعديل</button><button class="btn danger sm" data-delw="${w.id}">${icon('trash-2', 15)} حذف</button>`
        : `<a class="btn ${w.done_today ? 'ghost' : ''}" style="flex:1" href="#/session/${w.id}">${icon(w.done_today ? 'circle-check' : 'play', 17)} ${w.done_today ? L('خلّصته اليوم · تاني؟', 'Done today · again?') : L('ابدأ التمرين', 'Start workout')}</a><button class="btn line sm" data-done="${w.id}" title="${tr('خلّصت التمرين')}">${icon('check', 16)}</button>`}</div></div></div>`;
}
function workoutForm(memberId, w) {
  const row = (e = {}) => `<div class="exrow"><input placeholder="التمرين" data-k="name" list="exlib" value="${esc(e.name || '')}"><input placeholder="جولات" data-k="sets" value="${esc(e.sets || '')}"><input placeholder="عدّات" data-k="reps" value="${esc(e.reps || '')}"><input placeholder="الوزن" data-k="weight" value="${esc(e.weight || '')}"><button type="button" data-rm>${icon('x', 15)}</button></div>`;
  form(w ? 'تعديل التمرين' : 'تمرين جديد', [
    { name: 'title', label: 'اسم التمرين', value: w?.title, required: true, placeholder: 'مثال: صدر وترايسبس' },
    { name: 'day', label: 'اليوم', type: 'select', value: w?.day ?? '', options: [['', 'أي يوم'], ...WEEK.map((d) => [d, d])] },
    { html: photoPick('focus', w ? focusOf(w) : 'chest') },
    { html: `<div class="small muted" style="margin-bottom:6px">التمارين</div><datalist id="exlib">${EXLIB.map((x) => `<option value="${esc(x.ar)}">`).join('')}</datalist><div id="exs">${(w?.exercises?.length ? w.exercises : [{}, {}, {}]).map(row).join('')}</div><button type="button" class="btn ghost sm" id="addex" style="margin-bottom:14px">${icon('plus', 15)} تمرين</button>` },
  ], (d, f) => {
    d.exercises = $$('.exrow', f).map((r) => Object.fromEntries($$('input', r).map((i) => [i.dataset.k, i.value])));
    return w ? api('/workouts/' + w.id, 'PUT', d) : api(`/members/${memberId}/workouts`, 'POST', d);
  }, { setup: (f) => {
    $('#addex', f).onclick = () => $('#exs', f).insertAdjacentHTML('beforeend', row());
    $('#exs', f).onclick = (e) => { e.target.closest('[data-rm]')?.parentElement.remove(); };
  } });
}
const progressForm = (memberId) => form('تسجيل قياس جديد', [
  { html: '<div class="two">' }, { name: 'weight', label: 'الوزن (كجم)', type: 'number', step: '0.1' }, { name: 'body_fat', label: 'نسبة الدهون %', type: 'number', step: '0.1' }, { html: '</div>' },
  { html: `<details class="more-f"><summary>${icon('ruler', 15)} ${tr('قياسات InBody (اختياري)')}</summary><div class="two">` },
  { name: 'muscle', label: 'كتلة العضل (كجم)', type: 'number', step: '0.1' }, { name: 'water', label: 'نسبة الماء %', type: 'number', step: '0.1' },
  { name: 'waist', label: 'محيط الوسط (سم)', type: 'number', step: '0.1' }, { name: 'visceral', label: 'الدهون الحشوية', type: 'number', step: '1' }, { html: '</div></details>' },
  { name: 'note', label: 'ملاحظة', placeholder: 'اختياري' },
], (d) => api(`/members/${memberId}/progress`, 'POST', d));
const progressTable = (rows) => (rows.length ? `<div class="card"><div class="ch"><h2>سجل القياسات</h2></div><div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>الوزن</th><th>الدهون</th><th>ملاحظة</th></tr></thead><tbody>${[...rows].reverse().map((p) => `<tr><td>${dateAr(p.day)}</td><td><b class="num">${p.weight ?? '—'}</b></td><td class="num">${p.body_fat != null ? p.body_fat + '%' : '—'}</td><td class="muted">${esc(p.note || '')}</td></tr>`).join('')}</tbody></table></div></div>` : '');
function weightCard(rows, action = '') {
  const d = weightDelta(rows);
  return `<div class="card"><div class="ch"><h2>الوزن ${d === null ? '' : `<span class="tag acc" style="margin-inline-start:6px"><span class="num">${d > 0 ? '+' : ''}${d}</span> ${L('كجم منذ البداية', 'kg since start')}</span>`}</h2>${action}</div>${areaChart(weightPoints(rows), (v) => v)}</div>`;
}
const MEAL_ICON = [['فطور', 'alarm-clock'], ['غداء', 'salad'], ['عشاء', 'salad'], ['تمرين', 'dumbbell'], ['ماء', 'target'], ['سناك', 'flame']];
function dietView(diet) {
  if (!diet) return `<div class="card">${empty('salad', 'لا يوجد نظام غذائي بعد')}</div>`;
  return `<div class="card">${diet.split('\n').filter((l) => l.trim()).map((l) => {
    const i = l.indexOf(':'), label = i > 0 ? l.slice(0, i).trim() : '', body = i > 0 ? l.slice(i + 1).trim() : l.trim();
    return `<div class="meal"><i>${icon((MEAL_ICON.find(([k]) => label.includes(k)) || [0, 'salad'])[1], 19)}</i><span>${label ? `<small>${esc(label)}</small>` : ''}<b>${esc(body)}</b></span></div>`;
  }).join('')}</div>`;
}

/* ---------- ملف العضو (المالك والمدرب) ---------- */
let memberTab = 'info';
async function memberPage(id) {
  const owner = state.me.role === 'owner';
  const d = await api('/members/' + id), m = d.member, s = d.subscription;
  const tabs = [['info', 'الاشتراك'], ['workouts', 'التمارين'], ['diet', 'الأكل'], ['progress', 'التقدم'], ['pt', 'التدريب الشخصي']];
  let body = '';
  if (memberTab === 'info') {
    const total = s ? Math.max(1, Math.round((Date.parse(s.end_date) - Date.parse(s.start_date)) / 864e5) + 1) : 1;
    body = `<div class="grid g2"><div class="card"><div class="ch"><h2>الاشتراك الحالي</h2>${subTag(s)}</div>
      ${s ? `<div style="display:flex;gap:16px;align-items:center;margin-bottom:14px">${ring(s.started ? s.days_left / total : 1, s.days_left, tr('يوم باقي'))}<div><b style="font-size:17px">${esc(s.plan_name)}</b><p class="muted small">${L('من', 'From')} ${dateAr(s.start_date)} ${L('إلى', 'to')} ${dateAr(s.end_date)}</p>
        <p class="small" style="margin-top:6px">${L('السعر', 'Price')} ${money(s.price)} · ${L('المدفوع', 'Paid')} ${money(s.paid)}${s.due ? `<br><b style="color:var(--warn)">${L('الباقي', 'Due')} ${money(s.due)}</b>` : ''}</p></div></div>` : `<p class="muted" style="margin-bottom:14px">لا يوجد اشتراك ساري.</p>`}
      ${owner ? `<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="renew">${icon('credit-card', 17)} ${s ? 'تجديد الاشتراك' : 'اشتراك جديد'}</button>${s?.due ? `<button class="btn ghost" id="pay">${icon('banknote', 17)} تحصيل الباقي</button>` : ''}<button class="btn line" id="in">${icon('check', 17)} تسجيل حضور</button>${s ? `<button class="btn line" id="freeze">${icon('snowflake', 17)} تجميد</button>` : ''}</div>` : ''}
      ${s?.freeze ? `<div class="notice" style="margin-top:14px">${icon('snowflake', 20)}<span><b>${s.freeze.status === 'pending' ? L('طلب تجميد مستني ردك', 'Freeze request waiting for you') : s.freeze.now ? L('الاشتراك مجمّد دلوقتي', 'Plan is frozen now') : L('تجميد قادم', 'Upcoming freeze')}</b><small>${daysWord(s.freeze.days)} · ${dateAr(s.freeze.start_date)} – ${dateAr(s.freeze.end_date)}</small></span>${owner ? `<a class="btn ghost sm" href="#/requests">${L('الطلبات', 'Requests')}</a>` : ''}</div>` : ''}
      ${d.renewal ? `<div class="notice ok" style="margin-top:10px">${icon('refresh-cw', 20)}<span><b>${L(`طلب تجديد من التطبيق: ${d.renewal.plan_name}`, `Renewal request from the app: ${tr(d.renewal.plan_name)}`)}</b><small>${money(d.renewal.price)}</small></span>${owner ? `<a class="btn sm" href="#/requests">${L('تأكيد', 'Confirm')}</a>` : ''}</div>` : ''}</div>
      <div class="card"><div class="ch"><h2>بيانات العضو</h2></div><div class="kv-list">
        <div><span>الجوال</span><span class="num">${esc(m.phone)}</span></div>
        <div><span>المدرب</span><span>${esc(d.coach?.name || 'بدون مدرب')}</span></div>
        <div><span>الهدف</span><span>${esc(m.goal || '—')}</span></div>
        <div><span>حضور هذا الشهر</span><b class="num">${d.checkins_month}</b></div>
        <div><span>تمارين آخر 7 أيام</span><b class="num">${d.workouts_done_week}</b></div>${m.birthday ? `<div><span>${tr('تاريخ الميلاد')}</span><span>${dateAr(m.birthday)}</span></div>` : ''}</div></div></div>
      ${healthCard(d)}<div id="mfields"></div><div id="mhealth"></div>
      ${owner && d.subscriptions.length ? `<div class="card"><div class="ch"><h2>سجل الاشتراكات</h2></div><div class="table-wrap"><table><thead><tr><th>الباقة</th><th>من</th><th>إلى</th><th>السعر</th><th>المدفوع</th></tr></thead><tbody>${d.subscriptions.map((x) => `<tr><td><b style="font-weight:600">${esc(x.plan_name)}</b></td><td>${dateAr(x.start_date)}</td><td>${dateAr(x.end_date)}</td><td>${money(x.price)}</td><td>${money(x.paid)}${x.discount ? `<br><small class="tag acc" data-raw>${esc(x.code)} −${n(x.discount)}</small>` : ''}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
  } else if (memberTab === 'workouts') {
    body = `<div class="row"><span class="muted">برنامج التمرين الأسبوعي</span><button class="btn" id="addw">${icon('plus', 18)} تمرين</button></div>
      ${d.workouts.length ? `<div class="grid g3">${d.workouts.map((w) => workoutCard(w, 'edit')).join('')}</div>` : `<div class="card">${empty('dumbbell', 'لم يُكتب برنامج تمرين بعد')}</div>`}
      ${trainingCards(await api(`/members/${id}/training`), false)}`;
  } else if (memberTab === 'diet') {
    body = await memberFoodTab(id);
  } else if (memberTab === 'pt') {
    body = memberPtTab(d, id);
  } else {
    body = `${weightCard(d.progress, `<button class="btn" id="addp">${icon('plus', 18)} قياس</button>`)}${inbodyCards(d.progress)}${photosCard(d, id)}${progressTable(d.progress)}`;
  }
  shell('members', `<a class="back" href="#/${owner ? 'members' : ''}">${icon('arrow-right', 16)} رجوع للقائمة</a>
    <div class="card profile"><span class="av-edit">${av(m, 88)}${owner ? `<button id="photo" title="تغيير الصورة">${icon('camera', 15)}</button>` : ''}</span>
      <div class="info"><h1>${esc(m.name)}</h1><div class="tags">${subTag(s)}${m.goal ? `<span class="tag acc">${icon('target', 13)} ${esc(m.goal)}</span>` : ''}${d.checked_in_today ? '<span class="tag ok">في الصالة اليوم</span>' : ''}${s?.freeze?.now ? `<span class="tag">${icon('snowflake', 13)} ${L('مجمّد', 'Frozen')}</span>` : ''}${m.gender ? `<span class="tag">${icon(m.gender === 'أنثى' ? 'venus' : 'mars', 13)} ${m.gender === 'أنثى' ? tr('قسم السيدات') : tr('قسم الرجال')}</span>` : ''}${d.streak > 1 ? `<span class="tag">${icon('flame', 13)} <span class="num">${d.streak}</span> ${L('أيام متتالية', 'day streak')}</span>` : ''}${d.health?.answers?.some((a) => a.yes) ? `<span class="tag warn">${icon('heart-pulse', 13)} ${tr('ملاحظة صحية')}</span>` : ''}${d.pt?.some((p) => p.used < p.sessions) ? `<span class="tag acc">${icon('dumbbell', 13)} ${tr('تدريب شخصي')}</span>` : ''}</div></div>
      <div class="head-actions"><a class="btn line" href="#/chat/${m.id}">${icon('message-circle', 16)} ${L('رسالة', 'Message')}</a><a class="btn line" href="#/weekly/${m.id}">${icon('sparkles', 16)} ${L('تقرير الأسبوع', 'Weekly report')}</a>${owner ? `<button class="btn line" id="edit">${icon('pencil', 16)} تعديل</button><button class="btn danger" id="del">إيقاف</button>` : ''}</div></div>
    <div class="chips">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${k === memberTab ? 'on' : ''}">${l}</button>`).join('')}</div>${body}`);
  on('[data-tab]', (b) => { memberTab = b.dataset.tab; route(); });
  on('#photo', () => pickPhoto(`/users/${id}/photo`));
  on('#edit', () => memberForm(m));
  on('#del', () => confirm(tr('إيقاف حساب العضو؟ سجله المالي يبقى محفوظاً.')) && act(async () => { await api('/members/' + id, 'DELETE'); location.hash = '#/members'; }, 'تم الإيقاف'));
  on('#in', () => act(async () => { const r = await ownerCheckin(`/members/${id}/checkin`); if (r) toast(r.already ? 'مسجل حضوره اليوم من قبل' : 'تم تسجيل الحضور'); }));
  const methods = [['نقدي', 'نقدي'], ['شبكة', 'شبكة'], ['تحويل', 'تحويل بنكي']];
  on('#renew', async () => {
    const plans = await api('/plans');
    if (!plans.length) return toast('أضف باقة أولاً من صفحة المالية');
    form(s ? 'تجديد الاشتراك' : 'اشتراك جديد', [
      { name: 'plan_id', label: 'الباقة', type: 'select', options: plans.map((p) => [p.id, `${tr(p.name)} · ${n(p.price)} ${tr(state.gym.currency)}`]) },
      { name: 'paid', label: 'المبلغ المدفوع الآن (اتركه فارغاً إذا دفع كامل السعر)', type: 'number', step: 'any' },
      { name: 'method', label: 'طريقة الدفع', type: 'select', options: methods },
      { name: 'code', label: 'كود خصم (اختياري)', ltr: true, value: d.renewal?.code || '' },
    ], async (v) => { const r = await api(`/members/${id}/subscriptions`, 'POST', v); toast(L('تم الاشتراك حتى ', 'Subscribed until ') + r.end_date.split('-').reverse().join('/')); }, { ok: 'تأكيد الاشتراك' });
  });
  on('#freeze', () => form('تجميد الاشتراك', [
    { name: 'start_date', label: 'من يوم', type: 'date', value: state.today, required: true },
    { name: 'days', label: L(`كام يوم (المسموح لحد ${state.gym.freeze_max})`, `How many days (up to ${state.gym.freeze_max})`), type: 'number', value: 7, required: true },
    { name: 'reason', label: 'السبب', placeholder: 'مثال: سفر، إصابة' },
  ], async (v) => { await api(`/members/${id}/freezes`, 'POST', { ...v, days: +v.days }); toast('اتجمد الاشتراك واتمد تاريخه'); }, { ok: 'تجميد' }));
  on('#pay', () => form('تحصيل الباقي', [{ name: 'amount', label: 'المبلغ', type: 'number', step: 'any', value: s.due, required: true }, { name: 'method', label: 'طريقة الدفع', type: 'select', options: methods }], (v) => api(`/subscriptions/${s.id}/payments`, 'POST', v)));
  on('#addw', () => workoutForm(id));
  on('[data-edit]', (b) => workoutForm(id, d.workouts.find((w) => w.id === +b.dataset.edit)));
  on('[data-delw]', (b) => confirm(tr('حذف التمرين؟')) && act(() => api('/workouts/' + b.dataset.delw, 'DELETE')));
  on('#diet', () => form('النظام الغذائي', [{ name: 'diet', label: 'كل وجبة في سطر', type: 'textarea', value: d.diet, placeholder: 'الفطور: 3 بيضات + شوفان' }], (v) => api(`/members/${id}/diet`, 'PUT', v)));
  on('#addp', () => progressForm(id));
  if (memberTab === 'diet') wireMemberFood(id);
  wireMemberExtras(d, id);
  if (memberTab === 'info') { memberFieldsCard(id); memberHealthCard(id); }
}

/* ---------- المدرب ---------- */
async function coachHome() {
  const [d, pt] = await Promise.all([api('/coach/dashboard'), api('/coach/pt')]);
  d.members.sort((a, b) => (b.workouts ? 1 : 0) - (a.workouts ? 1 : 0) || (b.here_today ? 1 : 0) - (a.here_today ? 1 : 0));
  const here = d.members.filter((m) => m.here_today).length, noPlan = d.members.filter((m) => !m.workouts).length;
  shell('', `${head(`${tr(greet())}${L('، كابتن', ', Coach')} ${esc(first(state.me.name))}`, `${tr(todayName())} ${dateAr(state.today)}`)}
    <section class="banner" style="${ph('hall')}"><div><small>متدربوك في الصالة الآن</small><b class="big"><span class="num count">${here}</span> <span>${L('من', 'of')} <span class="num">${d.members.length}</span></span></b><p>${noPlan ? L(`<span class="num">${noPlan}</span> متدرب بدون برنامج تمرين`, `<span class="num">${noPlan}</span> trainees have no workout plan`) : 'كل متدربيك عندهم برنامج تمرين'}</p></div>
      <div class="faces">${d.members.slice(0, 5).map((m) => av(m, 42)).join('')}</div></section>
    <div id="ctasks"><div class="card skel" style="height:120px"></div></div>
    <section class="grid g3">${statCard('dumbbell', 'حصص خاصة الشهر ده', `<span class="num count">${pt.sessions_month}</span>`, L(`<span class="num">${pt.clients.filter((c) => c.used < c.sessions).length}</span> متدرب عنده باقة شغالة`, `<span class="num">${pt.clients.filter((c) => c.used < c.sessions).length}</span> clients with an active package`), 'flat')}
      ${statCard('wallet', 'عمولتك الشهر ده', moneyBig(pt.commission_month), L('بتتحسب على كل حصة بتسجلها', 'Counted per session you log'), 'flat')}
      ${statCard('star', 'تقييم المتدربين', pt.rating.avg ? `<span class="num">${pt.rating.avg}</span> <em>/ 5</em>` : '—', pt.rating.n ? L(`من <span class="num">${pt.rating.n}</span> تقييم`, `from <span class="num">${pt.rating.n}</span> ratings`) : L('لسه مفيش تقييمات', 'No ratings yet'), 'flat')}</section>
    ${pt.clients.length ? `<div class="card"><div class="ch"><h2>${icon('dumbbell', 18)} ${L('التدريب الشخصي', 'Personal training')}</h2></div><div class="list">${pt.clients.map((c) => `<a href="#/member/${c.member_id}" data-pt>${who({ id: c.member_id, name: c.name, photo_v: c.photo_v }, L(`<span class="num">${c.sessions - c.used}</span> حصة باقية من <span class="num">${c.sessions}</span>`, `<span class="num">${c.sessions - c.used}</span> of <span class="num">${c.sessions}</span> sessions left`), 40)}<div class="sess sm">${Array.from({ length: c.sessions }, (_, i) => `<i class="${i < c.used ? 'on' : ''}"></i>`).join('')}</div></a>`).join('')}</div></div>` : ''}
    ${pt.reviews.length ? `<div class="card"><div class="ch"><h2>${icon('star', 18)} ${L('آراء متدربينك', 'What your trainees say')}</h2></div><div class="list">${pt.reviews.map((r) => `<div><span><span class="stars-sm">${'★'.repeat(r.stars)}</span> ${esc(r.comment)}</span><small class="muted">${esc(first(r.name))}</small></div>`).join('')}</div></div>` : ''}
    <div class="ch" style="margin:6px 0 -4px"><h2>متدربيني</h2><a href="#/classes">${L('حصصي', 'My classes')} (<span class="num">${d.classes.length}</span>)</a></div>
    <div class="grid g2">${d.members.map((m) => {
      const diff = m.weight != null && m.weight_start != null ? Math.round((m.weight - m.weight_start) * 10) / 10 : null;
      return `<a class="card" href="#/member/${m.id}"><div class="row">${who(m, esc(m.goal || 'بدون هدف محدد'), 52)}${m.here_today ? '<span class="tag ok">في الصالة</span>' : subTag(m.subscription)}</div>
        <div class="kv" style="justify-content:space-between;margin:16px 4px 4px"><div><b class="num">${m.done_week}</b><small>تمارين هذا الأسبوع</small></div><div><b class="num">${m.weight ?? '—'}</b><small>الوزن كجم</small></div>
        <div><b class="num" style="color:var(--accent-ink)">${diff === null ? '—' : (diff > 0 ? '+' : '') + diff}</b><small>التغيّر</small></div><div><b class="num">${m.workouts}</b><small>برامج</small></div></div></a>`;
    }).join('') || `<div class="card">${empty('users', 'لم يُسند لك متدربون بعد')}</div>`}</div>`);
  coachTasksCard().then((h) => { const b = $('#ctasks'); if (b) { b.innerHTML = h; translateNode(b); } }).catch(() => { const b = $('#ctasks'); if (b) b.innerHTML = ''; });
}

/* ---------- المتدرب ---------- */
async function showQr() {
  const svg = await (await fetch('/api/member/qr', { credentials: 'same-origin' })).text();
  sheet(`<div style="text-align:center"><h2>رمز الدخول</h2><div class="qr-box">${svg}</div><p class="muted" style="margin-bottom:16px">اعرض الرمز على الاستقبال لتسجيل حضورك</p><button class="btn line" data-x>إغلاق</button></div>`);
}
async function memberHome(page) {
  const d = await api('/member/home'), s = d.subscription, me = state.me;
  let body;
  if (page === 'workouts') {
    body = `${head('برنامجي', d.coach ? `${L('من المدرب', 'By coach')} ${esc(d.coach.name)}` : '')}${d.workouts.length ? `<div class="grid g3">${d.workouts.map((w) => workoutCard(w)).join('')}</div>` : `<div class="card">${empty('dumbbell', 'مدربك لم يكتب البرنامج بعد')}</div>`}`;
  } else if (page === 'progress') {
    body = `${head('تقدمي', '', `<button class="btn" id="addp">${icon('plus', 18)} قياس جديد</button>`)}
      <div class="mini"><div class="card"><span class="stat-ic">${icon('calendar-check', 17)}</span><b class="num">${d.checkins_month}</b><small>حضور هذا الشهر</small></div>
        <div class="card"><span class="stat-ic">${icon('dumbbell', 17)}</span><b class="num">${d.workouts_done_week}</b><small>تمارين آخر 7 أيام</small></div>
        <div class="card"><span class="stat-ic">${icon('flame', 17)}</span><b class="num">${d.streak}</b><small>أيام متتالية</small></div></div>
      <div class="grid g3 prog-links"><a class="card quick-cta" href="#/strength">${icon('chart-spline', 22)}<span><b>${L('تقدم القوة', 'Strength progress')}</b><small>${L('رسم لكل تمرين', 'A chart per exercise')}</small></span>${icon('chevron-left', 18)}</a><a class="card quick-cta" href="#/photos">${icon('image', 22)}<span><b>${L('قبل وبعد', 'Before & after')}</b><small>${L('قارن صورك بسلايدر', 'Compare with a slider')}</small></span>${icon('chevron-left', 18)}</a><a class="card quick-cta" href="#/calc">${icon('calculator', 22)}<span><b>${L('الحاسبات', 'Calculators')}</b><small>${L('أقصى وزن، الدهون، الكتلة', '1RM, body fat, BMI')}</small></span>${icon('chevron-left', 18)}</a></div>
      <div class="grid g2"><a class="card quick-cta" href="#/badges">${icon('medal', 22)}<span><b>${L('إنجازاتي', 'My badges')}</b><small>${L('شارات تفتحها بالالتزام وتشاركها', 'Badges you unlock and share')}</small></span>${icon('chevron-left', 18)}</a><a class="card quick-cta" href="#/weekly">${icon('sparkles', 22)}<span><b>${L('تقريري الأسبوعي', 'My weekly report')}</b><small>${L('التمرين والأكل والوزن في أسبوع', 'Training, food and weight this week')}</small></span>${icon('chevron-left', 18)}</a></div>
      ${trainingCards(await api('/member/training'), true)}${weightCard(d.progress)}${inbodyCards(d.progress)}${photosCard({ photos: d.photos || [] }, me.id)}${progressTable(d.progress)}`;
  } else {
    const classes = await api('/classes');
    const total = s ? Math.max(1, Math.round((Date.parse(s.end_date) - Date.parse(s.start_date)) / 864e5) + 1) : 1;
    const w = d.workouts.find((x) => x.day === todayName()), wd = weightDelta(d.progress);
    const start = WEEK.indexOf(todayName()), sorted = [...classes].sort((a, b) => ((WEEK.indexOf(a.day) - start + 7) % 7) - ((WEEK.indexOf(b.day) - start + 7) % 7) || a.time.localeCompare(b.time));
    body = `<section class="mhero bold" style="${ph(w ? focusOf(w) : 'hall')}">
        <div class="row">${who(me, '', 44, 'أهلاً بعودتك')}<span style="display:flex;gap:8px">${bellBtn()}${langBtn()}<button class="ibtn" id="qr2" title="رمز الدخول">${icon('qr-code', 19)}</button></span></div>
        <div>${w ? `<span class="kick">${L('تمرين النهارده', "Today's workout")} · ${tr(todayName())}</span><h2>${esc(w.title)}</h2><div class="hstats"><span><b class="num">${w.exercises.length}</b>${L('تمارين', 'exercises')}</span><span><b class="num">${w.exercises.length * 12 + 10}</b>${L('دقيقة', 'minutes')}</span><span><b class="num">${w.exercises.reduce((n, x) => n + (Number(x.sets) || 3), 0)}</b>${L('جولة', 'sets')}</span>${w.done_today ? `<span class="done">${icon('circle-check', 18)}${L('خلصته', 'Done')}</span>` : ''}</div>`
          : `<span class="kick">${tr(todayName())}</span><h2>${L('يوم راحة', 'Rest day')}</h2><div class="meta"><span>${L('جسمك بيبني عضل وهو مرتاح. لو عايز تتحرك، جرّب تمرين سريع أو إطالة', 'Your body builds muscle while resting. Fancy a quick workout or stretch?')}</span></div>`}</div></section>
      <a class="btn hero-cta" href="${w ? '#/' + (w.done_today ? 'workouts' : 'session/' + w.id) : '#/quick'}">${icon(w && w.done_today ? 'list-checks' : 'play', 20)} ${w ? (w.done_today ? L('عرض التمرين', 'View workout') : L('ابدأ التمرين', 'Start workout')) : L('تمرين سريع', 'Quick workout')}</a>
      <div class="bstats"><div><b class="num">${d.streak}<em>🔥</em></b><small>${L('يوم متتالي', 'day streak')}</small></div><div><b class="num">${d.checkins_month}</b><small>${L('حضور الشهر', 'visits this month')}</small></div><div><b class="num">${wd === null ? '—' : (wd > 0 ? '+' : '') + wd}</b><small>${L('كجم من البداية', 'kg since start')}</small></div></div>
      ${!me.signed_at ? `<a class="notice act" href="#/contract">${icon('pen-line', 20)}<span><b>${L('وقّع عقد الاشتراك', 'Sign your membership contract')}</b><small>${L('دقيقة واحدة من موبايلك: الشروط والإقرار الصحي', 'One minute: terms and health form')}</small></span>${icon('chevron-left', 18)}</a>` : ''}
      ${s?.freeze?.now ? `<div class="notice">${icon('snowflake', 20)}<span><b>${L('اشتراكك مجمّد', 'Your plan is frozen')}</b><small>${L('لحد', 'until')} ${dateAr(s.freeze.end_date)}</small></span></div>` : ''}
      <div class="quick q4"><button id="in" class="${d.checked_in_today ? 'on' : ''}" ${d.checked_in_today ? 'disabled' : ''}>${icon(d.checked_in_today ? 'circle-check' : 'scan-line', 22)}<span>${d.checked_in_today ? L('اتسجّل حضورك', 'Checked in') : L('سجّل حضوري', 'Check in')}</span></button><a href="#/quick">${icon('timer', 22)}<span>${L('تمرين سريع', 'Quick')}</span></a><a href="#/library">${icon('person-standing', 22)}<span>${L('التمارين', 'Exercises')}</span></a><a href="#/more">${icon('layout-grid', 22)}<span>${L('كل حاجة', 'Everything')}</span></a></div>
      <div id="today" data-sec="today"><div class="card today skel"></div></div>
      <div data-sec="classes" class="secw">${sorted.length ? `<div class="ch" style="margin-bottom:-4px"><h2>حصص قريبة</h2><a href="#/classes">الكل</a></div><div class="rail">${sorted.slice(0, 6).map((c) => `<a class="rc" href="#/classes" style="${ph(classPhoto(c))}">${c.mine ? '<span class="tag">محجوزة</span>' : ''}<b>${esc(c.title)}</b><small>${tr(c.day === todayName() ? 'اليوم' : c.day)} ${time12(c.time)}</small></a>`).join('')}</div>` : ''}
      </div>
      <div id="mextra" class="mextra" data-sec="extras"></div>
      <div class="card subcard" data-sec="sub">${s && s.started ? `${ring(s.days_left / total, s.days_left, tr('يوم'))}<div class="st"><small>${L('اشتراكك', 'Your plan')} · ${esc(tr(s.plan_name))}</small><b>${L('ينتهي', 'Ends')} ${dateAr(s.end_date)}</b>${(s.days_left <= 7 ? subTag(s) : `<span class="tag ok">${L('ساري', 'Active')}</span>`)}${s.due ? ` <span class="tag warn">${L('عليك', 'Due')} ${money(s.due)}</span>` : ''}</div>`
        : `${ring(0, 0, tr('يوم'))}<div class="st"><small>اشتراكك</small><b>${s ? L('يبدأ ', 'Starts ') + dateAr(s.start_date) : 'لا يوجد اشتراك ساري'}</b><span class="tag bad">${s ? 'لم يبدأ' : 'راجع الاستقبال للتجديد'}</span></div>`}
        <button class="qrbtn" id="qr">${icon('qr-code', 26)}${L('دخول', 'Entry')}</button></div>
      ${d.coach ? `<div class="card row" data-sec="coach">${who(d.coach, '', 46, 'مدربك')}<span style="display:flex;gap:8px"><button class="btn ghost sm" id="rate">${icon('star', 15)} ${L('قيّم مدربك', 'Rate')}</button><a class="ibtn" href="tel:${esc(d.coach.phone)}" title="اتصال">${icon('phone', 18)}</a></span></div>` : ''}
      <a class="promo" data-sec="promo" href="#/invite" style="${ph('group')}"><span class="kick">${icon('gift', 15)} ${L('هات صاحبك', 'Bring a friend')}</span><b>${L(`صاحبك يتمرن يوم ببلاش، وأنت تاخد ${state.gym.referral_days} يوم هدية`, `Your friend trains free for a day, you get ${state.gym.referral_days} days`)}</b>${icon('chevron-left', 20)}</a>
      ${d.hours.length ? `<div class="card row"><span class="who"><span class="stat-ic" style="margin:0">${icon('clock')}</span><span><small>${L('مواعيد قسمك النهارده', "Your section today")}</small><b>${(() => { const k = new Date(state.today + 'T00:00:00Z').getUTCDay(), rows = d.hours.filter((h) => h.weekday === k); return rows.length ? hoursText(rows) : L('مقفول النهارده', 'Closed today'); })()}</b></span></span><a class="link small" href="#/plan">${L('كل الأيام', 'All days')}</a></div>` : ''}`;
  }
  shell(page, body);
  if (!page) orderHome();
  on('#in', () => act(() => api('/member/checkin', 'POST'), 'تم تسجيل حضورك، تمرين موفق'));
  on('#qr, #qr2', () => showQr().catch((e) => toast(e.message)));
  on('#addp', () => progressForm(me.id));
  on('#rate', () => rateCoach(d.coach));
  on('[data-dels]', (b) => confirm(L('تحذف الجلسة دي؟', 'Delete this session?')) && act(() => api('/member/sessions/' + b.dataset.dels, 'DELETE')));
  if (page === 'progress') wireMemberExtras({ member: me }, me.id);
  if (!page) memberHomeExtras().then((x) => { const b = $('#mextra'); if (b) { b.innerHTML = x.html; translateNode(b); x.wire(b); startMoves(b); } }).catch(() => {});
  if (!page) todayCard().then((h) => { const b = $('#today'); if (b) { b.innerHTML = h; translateNode(b); wireToday(); } }).catch(() => { const b = $('#today'); if (b) b.innerHTML = ''; });
  on('[data-done]', (b) => act(async () => { const r = await api(`/workouts/${b.dataset.done}/done`, 'POST'); toast(r.done ? 'عاش يا بطل' : 'تم الإلغاء'); }));
}

function accountPage() {
  const u = state.me;
  shell('account', `${head('حسابي', `${tr(ROLE[u.role])} ${L('في', 'at')} ${esc(state.gym.name)}`)}
    <div class="card profile"><span class="av-edit">${av(u, 88)}<button id="photo" title="تغيير الصورة">${icon('camera', 15)}</button></span><div class="info"><h1>${esc(u.name)}</h1><p class="muted num">${esc(u.phone)}</p></div></div>
    <div class="card"><div class="ch"><h2>${icon('palette', 18)} شكل التطبيق</h2></div><div class="grid g3">${THEMES.map(([k, l, bg, ac]) => `<button class="btn ${k === theme ? '' : 'line'}" data-theme="${k}" style="justify-content:flex-start"><span style="width:22px;height:22px;border-radius:50%;background:linear-gradient(135deg, ${bg} 50%, ${ac} 50%);border:1px solid var(--line)"></span>${l}</button>`).join('')}</div></div>
    <div class="card"><div class="ch"><h2>اللغة</h2></div><div class="grid g2"><button class="btn ${lang === 'ar' ? '' : 'line'}" data-setlang="ar" data-raw>العربية</button><button class="btn ${lang === 'en' ? '' : 'line'}" data-setlang="en" data-raw>English</button></div></div>
    ${u.role === 'member' ? `<div class="card"><div class="list"><a href="#/plan"><span class="who"><span class="stat-ic" style="margin:0">${icon('credit-card')}</span><b>${tr('اشتراكي')}</b></span>${icon('chevron-left', 18)}</a><a href="#/invite"><span class="who"><span class="stat-ic" style="margin:0">${icon('gift')}</span><b>${tr('هات صاحبك')}</b></span>${icon('chevron-left', 18)}</a><a href="#/contract"><span class="who"><span class="stat-ic" style="margin:0">${icon('file-text')}</span><b>${tr('عقد الاشتراك')}</b></span>${u.signed_at ? `<span class="tag ok">${tr('موقّع')}</span>` : `<span class="tag warn">${tr('محتاج توقيع')}</span>`}</a><a href="#/challenges"><span class="who"><span class="stat-ic" style="margin:0">${icon('trophy')}</span><b>${tr('التحديات')}</b></span>${icon('chevron-left', 18)}</a><a href="#/pt"><span class="who"><span class="stat-ic" style="margin:0">${icon('dumbbell')}</span><b>${tr('التدريب الشخصي')}</b></span>${icon('chevron-left', 18)}</a><a href="#/weekly"><span class="who"><span class="stat-ic" style="margin:0">${icon('sparkles')}</span><b>${tr('تقريري الأسبوعي')}</b></span>${icon('chevron-left', 18)}</a><a href="#/inbox"><span class="who"><span class="stat-ic" style="margin:0">${icon('bell')}</span><b>${L('التنبيهات واللي يوصلك', 'Notifications & preferences')}</b></span>${icon('chevron-left', 18)}</a><a href="#/complaints"><span class="who"><span class="stat-ic" style="margin:0">${icon('flag')}</span><b>${L('ملاحظاتي وشكاوي', 'Feedback & complaints')}</b></span>${icon('chevron-left', 18)}</a><a href="#/calc"><span class="who"><span class="stat-ic" style="margin:0">${icon('calculator')}</span><b>${L('حاسبات الرياضة', 'Fitness calculators')}</b></span>${icon('chevron-left', 18)}</a></div></div>
    <div class="card"><div class="ch"><h2>${icon('bell-ring', 18)} ${L('التذكيرات على الموبايل', 'Phone reminders')}</h2></div><div class="list rem">${[['meals', 'utensils', L('مواعيد الوجبات', 'Meal times')], ['water', 'droplet', L('شرب المية', 'Drinking water')], ['workout', 'dumbbell', L('تمرين اليوم', "Today's workout")], ['classes', 'calendar-days', L('الحصص المحجوزة', 'Booked classes')]].map(([k, ic, l]) => `<label class="row"><span class="who"><span class="stat-ic" style="margin:0">${icon(ic)}</span><b>${l}</b></span><input type="checkbox" class="sw" data-rem="${k}" ${remindPrefs()[k] ? 'checked' : ''}></label>`).join('')}</div>${NATIVE ? '' : `<p class="small muted" style="margin:8px 0 0">${L('التذكيرات بتشتغل في تطبيق الموبايل.', 'Reminders work in the mobile app.')}</p>`}</div>` : ''}
    ${u.role === 'owner' && isFull() ? `<div class="card"><div class="list"><a href="#/settings/gym"><span class="who"><span class="stat-ic" style="margin:0">${icon('receipt')}</span><b>${tr('بيانات الصالة والرقم الضريبي')}</b></span>${icon('chevron-left', 18)}</a><a href="#/settings/staff"><span class="who"><span class="stat-ic" style="margin:0">${icon('user-cog')}</span><b>${tr('الموظفين')}</b></span>${icon('chevron-left', 18)}</a><a href="#/settings/audit"><span class="who"><span class="stat-ic" style="margin:0">${icon('history')}</span><b>${tr('سجل العمليات')}</b></span>${icon('chevron-left', 18)}</a></div></div>` : ''}
    ${!NATIVE && state.apk ? `<a class="card apk-card" href="/download/gym.apk" download><span class="who"><span class="stat-ic" style="margin:0">${icon('smartphone')}</span><span><b>${L('تطبيق أندرويد', 'Android app')}</b><small>${L('نزّله على موبايلك: تنبيهات بالحصص ونهاية الاشتراك', 'Install it: reminders for classes and plan end')}</small></span></span>${icon('download', 18)}</a>` : ''}
    <div class="card"><div class="list"><button class="link row" id="pw" style="width:100%;color:var(--ink);font-size:inherit"><span class="who"><span class="stat-ic" style="margin:0">${icon('key-round')}</span><b>تغيير كلمة السر</b></span>${icon('chevron-left', 18)}</button>
      <button class="link row" data-out style="width:100%;color:var(--bad);font-size:inherit"><span class="who"><span class="stat-ic" style="margin:0;color:var(--bad);background:var(--bad-bg)">${icon('log-out')}</span><b>تسجيل الخروج</b></span></button></div></div>`);
  on('#photo', () => pickPhoto('/me/photo'));
  $$('[data-rem]').forEach((c) => { c.onchange = () => { const r = remindPrefs(); r[c.dataset.rem] = c.checked; localStorage.setItem('gym-rem', JSON.stringify(r)); if (NATIVE) native.remind(); toast('تم الحفظ'); }; });
  on('[data-setlang]', (b) => setLang(b.dataset.setlang));
  on('[data-theme]', (b) => { theme = applyTheme(b.dataset.theme); localStorage.setItem('gym-theme', theme); route(); });
  on('#pw', () => form('تغيير كلمة السر', [
    { name: 'current', label: 'كلمة السر الحالية', type: 'password', required: true }, { name: 'next', label: 'كلمة السر الجديدة', type: 'password', required: true },
  ], async (d) => { await api('/me/password', 'PUT', d); toast('تم تغيير كلمة السر'); }));
  on('[data-out]', async () => { await api('/logout', 'POST'); state.me = null; route.reminded = false; route(); });
}

/* ---------- التوجيه ---------- */
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
async function route() {
  closeModal();
  if (state.me) api('/notifications').then((r) => { if (r.unread !== state.unread) { state.unread = r.unread; $$('[data-bell]').forEach((b) => { b.outerHTML = bellBtn(); }); } }).catch(() => {});
  const [, page = '', arg] = location.hash.replace(/^#/, '').split('/');
  if (page === 'i' && arg) return publicInvitePage(arg);
  if (!state.me) return loginView();
  if (NATIVE && !route.reminded) { route.reminded = true; native.remind(); }
  const role = state.me.role;
  try {
    if (page === 'invoice' && arg) return await invoicePage(arg);
    if (page === 'classes') return await classesPage();
    if (page === 'challenges') return await challengesPage();
    if (page === 'contract' && role === 'member') return await contractPage();
    if (page === 'pt' && role === 'member') return await memberPtPage();
    if ((page === 'templates') && role !== 'member') return await templatesPage();
    if ((page === 'equipment') && role !== 'member') return await equipmentPage();
    if (page === 'account') return accountPage();
    if (page === 'more') return hubPage();
    if (page === 'look') return lookPage();
    if (page === 'feed') return await feedPage();
    if (page === 'events') return await eventsPage();
    if (page === 'timer') return timerPage();
    if (page === 'calm') return calmPage();
    if (page === 'myex') return await myExPage();
    if (page === 'book' && role !== 'coach') return await bookPage();
    if (page === 'rewards' && role !== 'coach') return await rewardsPage();
    if (role === 'owner' && isFull() && page === 'brand') return await brandPage();
    if (role === 'owner' && isFull() && page === 'plans') return await plansPage();
    if (role === 'owner' && isFull() && page === 'fields') return await fieldsPage();
    if (role === 'member') {
      const P8 = { build: buildPage, run: runPage, recovery: recoveryPage, injuries: injuriesPage, measures: measuresPage, buddy: buddyPage, grocery: groceryPage, eatout: eatoutPage, guests: guestsPage, card: cardPage };
      if (P8[page]) return await P8[page]();
    }
    if (page === 'library') return await libraryPage();
    if (page === 'music') return await musicPage();
    if (page === 'offers') return await offersPage();
    if (page === 'complaints' && role !== 'coach') return await complaintsPage();
    if (page === 'inbox') return await inboxPage();
    if (page === 'calc') return calcPage();
    if (page === 'crowd') return await crowdPage();
    if (page === 'recipes') return recipesPage(arg);
    if (page === 'notify' && role !== 'member') return await notifyPage(arg);
    if (page === 'team' && role === 'owner') return await teamPage(arg);
    if (page === 'programs' && role === 'member') return await programsPage(arg);
    if (page === 'habits' && role === 'member') return await habitsPage();
    if (page === 'photos' && role === 'member') return await photosPage();
    if (page === 'strength' && role === 'member') return await strengthPage(arg && decodeURIComponent(arg));
    if (page === 'quick') return arg ? quickPlayer(arg) : quickPage();
    if (page === 'chat') return arg ? await chatPage(arg) : await chatList();
    if (page === 'board' && role !== 'member') return await boardPage();
    if (page === 'weekly') return await weeklyPage(role === 'member' ? null : arg);
    if (page === 'badges' && role === 'member') return await badgesPage();
    if (page === 'diet' && role === 'member') return await dietPage();
    if (page === 'session' && arg && role === 'member') return await sessionPage(arg);
    if (role === 'member' && page === 'plan') return await memberPlanPage();
    if (role === 'member' && page === 'invite') return await memberInvitePage();
    if (role === 'member') return await memberHome(['workouts', 'diet', 'progress'].includes(page) ? page : '');
    if (page === 'member' && arg) return await memberPage(arg);
    if (role === 'coach') return page === 'members' ? await membersPage() : await coachHome();
    if (page === 'members') return await membersPage();
    if (page === 'attendance') return await attendancePage();
    if (page === 'coaches') return await coachesPage();
    if (page === 'money') return arg && arg !== 'payments' ? await financeTab(arg) : await moneyPage();
    if (page === 'requests') return await requestsPage();
    if (page === 'retention') return await retentionPage();
    if (page === 'settings') return await settingsHub(arg);
    if (page === 'shop') return await shopPage();
    if (page === 'leads') return await leadsPage();
    if (page === 'reports') return await reportsPage();
    return await ownerHome();
  } catch (e) {
    if (state.me) shell(page, `<div class="card">${empty('circle-alert', esc(e.message))}<p style="text-align:center"><a class="link" href="#/">رجوع للرئيسية</a></p></div>`);
  }
}
async function boot() {
  api('/app').then((r) => { state.apk = r.apk; if (state.apk && !state.me) route(); }).catch(() => {});
  try { const d = await api('/me'); state.me = d.user; state.gym = d.gym; state.today = d.today; state.badge = d.badge; applyBrand(); }
  catch { state.me = null; }
  const st = state.me?.prefs?.start;
  if (st && (!location.hash || location.hash === '#/' || location.hash === '#')) { history.replaceState(null, '', '#/' + st); }
  route();
}
let lastMember = '';
window.addEventListener('hashchange', () => {
  const [, page, arg] = location.hash.replace(/^#/, '').split('/');
  if (page !== 'member' || arg !== lastMember) memberTab = 'info';
  if (page === 'member') lastMember = arg;
  window.scrollTo(0, 0); route();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
