/* Sign-in: mobile number + one-time code (WhatsApp or SMS), quick PIN on the reception computer,
   email and password as a fallback, a one-click demo and the free-trial sign-up. */
const LOGIN = { phone: '', channel: 'whatsapp', opts: null, timer: null, kioskUser: null, pin: '' };
// Saudi or Egyptian number: start from the clinic used last on this device, else guess from the device's time zone.
LOGIN.cc = localStorage.getItem('loginCountry') || localStorage.getItem('country') || (/Cairo/.test(Intl.DateTimeFormat().resolvedOptions().timeZone || '') ? 'EG' : 'SA');
const loginOpts = async () => { if (!LOGIN.opts) { try { LOGIN.opts = await api('/login/options?country=' + LOGIN.cc); } catch { LOGIN.opts = { demo: false, sms: false }; } } return LOGIN.opts; };
const loginPhone = () => { const C = COUNTRIES[LOGIN.cc] || COUNTRIES.SA; const d = String(LOGIN.phone || '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/\D/g, ''); return d.startsWith(C.dial) || d.startsWith('00') ? d : '+' + C.dial + d.replace(/^0/, ''); };
const kioskToken = () => localStorage.getItem('kiosk');
async function signedIn(token, kiosk) {
  state.token = token; localStorage.setItem('token', token);
  if (kiosk) localStorage.setItem('kioskSession', '1'); else localStorage.removeItem('kioskSession');
  clearInterval(LOGIN.timer);
  await boot();
}

function loginPanel(o) {
  const s = o && o.stats;
  const up = s && s.week ? Math.round(((s.yesterday - s.week) / s.week) * 100) : null;
  const cards = s ? [
    ['wa', 'c-wa', `<b class="num">${s.confirmed}</b> مريض أكدوا موعد اليوم`, 'ردوا على تذكير واتساب'],
    ['chart', 'c-up', `إيراد أمس <b class="num">${fmtNum(s.yesterday, 0)}</b> ${(COUNTRIES[o.demoCountry] || COUNTRIES.SA).cur}`, up === null ? 'من الفواتير الضريبية' : `${up >= 0 ? 'أعلى' : 'أقل'} من متوسط الأسبوع بـ <span class="num">${Math.abs(up)}%</span>`],
    ['check', 'c-ok', `<b class="num">${s.reported || s.issued}</b> فاتورة ${s.reported && LOGIN.cc !== 'EG' ? 'اتبلغت للهيئة' : 'الشهر ده'}`, (LOGIN.cc === 'EG' ? 'إيصالات وفواتير بالجنيه' : 'فاتورة، المرحلة الثانية')],
  ] : [
    ['wa', 'c-wa', 'المواعيد بتتأكد لوحدها', 'تذكير واتساب قبل الموعد'],
    ['chart', 'c-up', 'ملخص يومك جاهز الصبح', 'الإيراد والمواعيد والمتأخرات'],
    ['check', 'c-ok', LOGIN.cc === 'EG' ? 'الفواتير والإيصالات جاهزة' : 'الفواتير بتتبلغ للهيئة', LOGIN.cc === 'EG' ? 'إيصالات وفواتير بالجنيه' : 'فاتورة، المرحلة الثانية'],
  ];
  return `<div class="auth2-panel">
    <h1>كل صباح، عيادتك جاهزة قبل ما توصل</h1>
    <p>${LOGIN.cc === 'EG' ? 'المواعيد اتأكدت، التذكيرات اتبعتت، والفواتير طلعت بالجنيه لوحدها.' : 'المواعيد اتأكدت، التذكيرات اتبعتت، والفواتير اتسجلت في فاتورة تلقائياً.'}</p>
    <div class="auth2-stage"><img src="/img/doctor-f.jpg" alt="">
      ${cards.map((c, i) => `<div class="auth2-card k${i}"><span class="${c[1]}">${ic(c[0])}</span><div><b>${c[2]}</b><small>${c[3]}</small></div></div>`).join('')}
    </div></div>`;
}
function shellAuth(inner, o) {
  $('#app').innerHTML = `<div class="auth2">
    <div class="auth2-form"><div class="auth2-top">${brandHtml()}${langSwitch()}</div><div class="auth2-box">${inner}</div>
      <div class="auth2-foot">بياناتك محفوظة ومشفرة، ومتوافقة مع نظام حماية البيانات الشخصية</div></div>
    ${loginPanel(o)}</div>`;
}
const newHere = (o) => `<div class="auth2-or"><span>جديد على عيادتي؟</span></div>
  <div class="grid g2" style="gap:10px">${o.demo ? `<button type="button" class="btn auth2-alt" id="demoBtn">${ic('star')}جرّب ببيانات وهمية</button>` : ''}<button type="button" class="btn auth2-soft" id="trialBtn" ${o.demo ? '' : 'style="grid-column:1/-1"'}>ابدأ تجربة 14 يوم</button></div>`;
function bindCommon() {
  const d = $('#demoBtn'); if (d) d.onclick = async () => { d.disabled = true; try { await signedIn((await api('/login/demo', { body: { country: LOGIN.cc } })).token); toast('أهلاً بيك في العيادة التجريبية. كل البيانات وهمية'); } catch (e) { d.disabled = false; fail(e); } };
  const t = $('#trialBtn'); if (t) t.onclick = () => renderAuth('signup');
  $$('[data-go]').forEach((a) => (a.onclick = () => renderAuth(a.dataset.go)));
}

window.renderAuth = renderAuth = async function (mode) {
  clearInterval(LOGIN.timer);
  if (!mode) mode = kioskToken() ? 'kiosk' : 'phone';
  const o = await loginOpts();
  if (mode === 'kiosk') return kioskView(o);
  if (mode === 'phone') {
    shellAuth(`<h2>أهلاً بعودتك</h2><p class="muted">${LOGIN.cc === 'EG' ? 'ادخل برقم موبايلك' : 'ادخل برقم جوالك'}، وهيوصلك رمز دخول من 6 أرقام.</p>
      <form id="f"><div class="field"><label>${LOGIN.cc === 'EG' ? 'رقم الموبايل' : 'رقم الجوال'}</label><div class="auth2-phone"><span class="auth2-cc" data-noi18n><select id="ccSel" aria-label="الدولة">${Object.values(COUNTRIES).map((c) => `<option value="${c.code}" ${LOGIN.cc === c.code ? 'selected' : ''}>${c.flag} +${c.dial}</option>`).join('')}</select></span><input name="phone" inputmode="tel" dir="ltr" autocomplete="tel" placeholder="${(COUNTRIES[LOGIN.cc] || COUNTRIES.SA).ph}" value="${esc(LOGIN.phone)}" required></div></div>
        <div class="auth2-ch">${[['whatsapp', 'wa', 'واتساب'], ['sms', 'msg', 'رسالة SMS']].map(([k, i, l]) => `<button type="button" data-ch="${k}" class="${LOGIN.channel === k ? 'on' : ''}">${ic(i)}${l}</button>`).join('')}</div>
        <button class="btn primary auth2-go">إرسال الرمز</button></form>
      <div class="row between auth2-links"><a data-go="email">الدخول بالبريد بدلاً من ذلك</a>${kioskToken() ? '<a data-go="kiosk">شاشة الموظفين</a>' : ''}</div>
      ${o.demo && o.demoPhone ? `<div class="auth2-hint">${ic('info')}<span>للتجربة: رقم المدير <b class="num">${o.demoPhone}</b>، والرمز هيظهر لك على الشاشة.</span></div>` : ''}
      ${newHere(o)}`, o);
    $$('[data-ch]').forEach((b) => (b.onclick = () => { LOGIN.channel = b.dataset.ch; $$('[data-ch]').forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#ccSel').onchange = (e) => { LOGIN.cc = e.target.value; localStorage.setItem('loginCountry', LOGIN.cc); LOGIN.opts = null; LOGIN.phone = $('#f [name=phone]').value.trim(); renderAuth('phone'); };
    $('#f').onsubmit = async (e) => {
      e.preventDefault();
      LOGIN.phone = e.target.phone.value.trim();
      const btn = $('.auth2-go'); btn.disabled = true;
      try { LOGIN.sent = await api('/login/code', { body: { phone: loginPhone(), channel: LOGIN.channel } }); renderAuth('code'); } catch (err) { btn.disabled = false; fail(err); }
    };
    bindCommon();
    setTimeout(() => $('#f [name=phone]') && $('#f [name=phone]').focus(), 50);
    return;
  }
  if (mode === 'code') return codeView(o);
  if (mode === 'email') {
    shellAuth(`<h2>الدخول بالبريد</h2><p class="muted">سجّل الدخول بالبريد وكلمة المرور.</p>
      <form id="f"><div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" required dir="ltr" autocomplete="username"></div>
        <div class="field"><label>كلمة المرور</label><input name="password" type="password" required dir="ltr" autocomplete="current-password"></div>
        <button class="btn primary auth2-go">دخول</button></form>
      <div class="auth2-links"><a data-go="phone">${ic('phone')}الدخول برقم الجوال</a></div>${newHere(o)}`, o);
    $('#f').onsubmit = async (e) => { e.preventDefault(); try { await signedIn((await api('/login', { body: formData(e.target) })).token); } catch (err) { fail(err); } };
    return bindCommon();
  }
  // sign-up
  shellAuth(`<h2>ابدأ تجربتك المجانية</h2><p class="muted">14 يوماً بدون بطاقة ائتمانية</p>
    <form id="f"><div class="field"><label>دولة العيادة</label><div class="seg-pick" data-noi18n>${Object.values(COUNTRIES).map((c) => `<label><input type="radio" name="country" value="${c.code}" ${LOGIN.cc === c.code ? 'checked' : ''}><span>${c.flag} ${tr(c.name)}</span></label>`).join('')}</div></div>
      <div class="field"><label>اسم العيادة</label><input name="clinicName" required></div>
      <div class="grid g2" style="gap:10px"><div class="field"><label>المدينة</label><input name="city"></div><div class="field"><label>هاتف العيادة</label><input name="phone" dir="ltr"></div></div>
      <div class="field"><label>اسمك</label><input name="adminName" required></div>
      <div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" required dir="ltr"></div>
      <div class="field"><label>كلمة المرور (8 أحرف على الأقل)</label><input name="password" type="password" minlength="8" required dir="ltr"></div>
      <button class="btn primary auth2-go">إنشاء الحساب</button></form>
    <div class="auth2-links"><a data-go="phone">لديك حساب؟ سجّل الدخول</a></div>`, o);
  $('#f').onsubmit = async (e) => { e.preventDefault(); try { await signedIn((await api('/signup', { body: formData(e.target) })).token); } catch (err) { fail(err); } };
  bindCommon();
};

function codeView(o, choose) {
  const s = LOGIN.sent || {};
  shellAuth(`<h2>أدخل رمز التحقق</h2><p class="muted">أرسلنا رمز من 6 أرقام على ${s.channel === 'sms' ? 'رسالة SMS' : 'واتساب'} للرقم <b class="num" dir="ltr">${esc(s.phone || '')}</b> <a data-go="phone">تغيير</a></p>
    ${s.demoCode ? `<div class="auth2-demo">${ic('info')}<div class="grow"><b>نسخة تجريبية</b><div class="small">خدمة الرسائل لسه مش مربوطة، فالرمز ظاهر هنا: <b class="num">${s.demoCode}</b></div></div><button type="button" class="btn sm" id="fillCode">املأ الرمز</button></div>` : ''}
    <form id="f"><div class="otp" dir="ltr">${[0, 1, 2, 3, 4, 5].map((i) => `<input inputmode="numeric" maxlength="1" autocomplete="${i ? 'off' : 'one-time-code'}" data-i="${i}">`).join('')}</div>
      <div class="auth2-resend" id="resend"></div>
      <div class="auth2-ch">${[['whatsapp', 'wa', 'واتساب'], ['sms', 'msg', 'رسالة SMS']].map(([k, i, l]) => `<button type="button" data-rs="${k}" class="${(s.channel || 'whatsapp') === k ? 'on' : ''}">${ic(i)}${l}</button>`).join('')}</div>
      ${choose ? `<div class="auth2-choose"><div class="small muted">الرقم ده مسجل في أكتر من حساب، اختار حسابك:</div>${choose.map((u) => `<label><input type="radio" name="uid" value="${u.id}">${avatar(u.name)}<div><b>${esc(u.name)}</b><small>${esc(u.clinic)} · ${esc(ROLES[u.role] || u.role)}</small></div></label>`).join('')}</div>` : ''}
      <button class="btn primary auth2-go">تأكيد والدخول</button>
      <label class="auth2-remember"><input type="checkbox" name="remember" checked> تذكّر هذا الجهاز 30 يوم</label></form>`, o);
  const boxes = $$('.otp input');
  const code = () => boxes.map((b) => b.value).join('');
  const submit = () => $('#f').requestSubmit();
  boxes.forEach((b, i) => {
    b.oninput = () => {
      const v = b.value.replace(/\D/g, '');
      if (v.length > 1) { v.split('').slice(0, 6 - i).forEach((d, k) => (boxes[i + k].value = d)); boxes[Math.min(5, i + v.length - 1)].focus(); } else { b.value = v; if (v && i < 5) boxes[i + 1].focus(); }
      if (code().length === 6 && !choose) submit();
    };
    b.onkeydown = (e) => { if (e.key === 'Backspace' && !b.value && i) { boxes[i - 1].value = ''; boxes[i - 1].focus(); } };
  });
  boxes[0].focus();
  const fill = $('#fillCode'); if (fill) fill.onclick = () => { s.demoCode.split('').forEach((d, k) => (boxes[k].value = d)); if (!choose) submit(); };
  let left = s.resendIn || 45;
  const tick = () => { const r = $('#resend'); if (!r) return clearInterval(LOGIN.timer); r.innerHTML = left > 0 ? `إعادة الإرسال بعد <b class="num">0:${String(left).padStart(2, '0')}</b>` : 'ما وصلكش الرمز؟ اختار طريقة وابعته تاني'; $$('[data-rs]').forEach((x) => (x.disabled = left > 0)); left--; };
  tick(); LOGIN.timer = setInterval(tick, 1000);
  $$('[data-rs]').forEach((b) => (b.onclick = async () => { LOGIN.channel = b.dataset.rs; try { LOGIN.sent = await api('/login/code', { body: { phone: loginPhone(), channel: LOGIN.channel } }); toast('تم إرسال رمز جديد'); codeView(o, choose); } catch (e) { fail(e); } }));
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    if (code().length !== 6) return toast('اكتب الرمز كامل', true);
    const uid = $('[name=uid]:checked');
    if (choose && !uid) return toast('اختار الحساب', true);
    try {
      const r = await api('/login/verify', { body: { phone: loginPhone(), code: code(), remember: e.target.remember.checked, user_id: uid ? uid.value : undefined } });
      if (r.choose) return codeView(o, r.choose);
      await signedIn(r.token);
    } catch (err) { fail(err); boxes.forEach((b) => (b.value = '')); boxes[0].focus(); }
  };
  bindCommon();
}

/* ---------- reception computer: pick your photo, type your 4-digit PIN ---------- */
async function kioskView(o) {
  let d;
  try { d = await api('/kiosk/staff', { headers: { 'X-Kiosk': kioskToken() } }); } catch { localStorage.removeItem('kiosk'); return renderAuth('phone'); }
  const u = LOGIN.kioskUser && d.staff.find((x) => x.id === LOGIN.kioskUser);
  const clock = () => new Date().toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', timeZone: ctry().tz });
  $('#app').innerHTML = `<div class="kiosk">
    <div class="kiosk-top">${brandHtml(esc(d.clinic))}<div class="kiosk-clock num">${clock()}</div>${langSwitch()}</div>
    ${u ? `<div class="kiosk-pin"><button class="btn ghost sm" id="kback">${ic('back')}رجوع</button>
        ${u.photo ? `<img src="${esc(u.photo)}" alt="">` : avatar(u.name, 'xl')}<h2>${esc(u.name)}</h2><p class="muted">اكتب رقمك السري</p>
        <div class="pin-dots" dir="ltr">${[0, 1, 2, 3].map((i) => `<i class="${LOGIN.pin.length > i ? 'on' : ''}"></i>`).join('')}</div>
        <div class="pin-pad" dir="ltr">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map((k) => k === '' ? '<span></span>' : `<button data-k="${k}">${k}</button>`).join('')}</div></div>`
    : `<div class="kiosk-who"><h1>مين بيستخدم الجهاز؟</h1><p class="muted">دوس على صورتك واكتب رقمك السري. الجهاز بيقفل لوحده بعد 5 دقايق من غير استخدام.</p>
        <div class="kiosk-grid">${d.staff.map((x) => `<button data-u="${x.id}">${x.photo ? `<img src="${esc(x.photo)}" alt="">` : avatar(x.name, 'xl')}<b>${esc(x.name)}</b><small>${esc(ROLES[x.role] || x.role)}</small></button>`).join('') || `<div class="muted">مفيش موظفين عندهم رقم سري لسه. كل موظف يحط رقمه من "حسابي".</div>`}</div>
        <div class="kiosk-links"><a data-go="phone">${ic('phone')}الدخول برقم الجوال</a><a data-go="email">الدخول بالبريد</a></div></div>`}
    <div class="kiosk-foot">${esc(d.kiosk)} · جهاز استقبال مسجل</div></div>`;
  $$('[data-go]').forEach((a) => (a.onclick = () => renderAuth(a.dataset.go)));
  $$('[data-u]').forEach((b) => (b.onclick = () => { LOGIN.kioskUser = +b.dataset.u; LOGIN.pin = ''; kioskView(o); }));
  const back = $('#kback'); if (back) back.onclick = () => { LOGIN.kioskUser = null; LOGIN.pin = ''; kioskView(o); };
  LOGIN.timer = setInterval(() => { const c = $('.kiosk-clock'); if (c) c.textContent = clock(); else clearInterval(LOGIN.timer); }, 15000);
  const press = async (k) => {
    if (k === '⌫') LOGIN.pin = LOGIN.pin.slice(0, -1); else if (LOGIN.pin.length < 4) LOGIN.pin += k;
    $$('.pin-dots i').forEach((i, n) => i.classList.toggle('on', n < LOGIN.pin.length));
    if (LOGIN.pin.length === 4) {
      const pin = LOGIN.pin; LOGIN.pin = '';
      try { const r = await api('/kiosk/login', { body: { user_id: u.id, pin }, headers: { 'X-Kiosk': kioskToken() } }); LOGIN.kioskUser = null; await signedIn(r.token, true); }
      catch (e) { fail(e); $('.pin-dots').classList.add('shake'); setTimeout(() => { $$('.pin-dots i').forEach((i) => i.classList.remove('on')); const p = $('.pin-dots'); if (p) p.classList.remove('shake'); }, 450); }
    }
  };
  $$('[data-k]').forEach((b) => (b.onclick = () => press(String(b.dataset.k))));
  if (u) document.onkeydown = (e) => { if (!$('.pin-pad')) { document.onkeydown = null; return; } if (/^\d$/.test(e.key)) press(e.key); if (e.key === 'Backspace') press('⌫'); };
}

/* Auto-lock: a PIN session on the reception computer locks after 5 idle minutes. */
(() => {
  let last = Date.now();
  ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'].forEach((ev) => document.addEventListener(ev, () => (last = Date.now()), { passive: true }));
  setInterval(() => {
    if (state.token && localStorage.getItem('kioskSession') && kioskToken() && Date.now() - last > 5 * 60e3) { localStorage.removeItem('kioskSession'); logout(); }
  }, 20000);
})();
window.lockKiosk = () => { localStorage.removeItem('kioskSession'); logout(); };

/* ---------- my PIN and the reception computers (account settings) ---------- */
window.pinForm = () => {
  modal(`<h2>رقمك السري لجهاز الاستقبال</h2><p class="muted small">4 أرقام تدخل بيهم بسرعة على جهاز الاستقبال المشترك. ماتستخدمش 1234 أو 0000.</p>
    <form id="pnf"><div class="field"><label>الرقم السري الجديد</label><input name="pin" inputmode="numeric" pattern="\\d{4}" maxlength="4" dir="ltr" required autocomplete="new-password" type="password"></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#pnf').onsubmit = async (e) => { e.preventDefault(); try { await api('/me/pin', { body: formData(e.target) }); closeModal(); toast('تم حفظ الرقم السري'); } catch (err) { fail(err); } };
};
window.kioskSetup = async () => {
  const list = await api('/kiosks');
  modal(`<h2>أجهزة الاستقبال</h2><p class="muted small">سجّل الكمبيوتر اللي في الاستقبال، وبعد كده كل موظف يدخل عليه بصورته ورقمه السري من غير جوال أو كلمة مرور. الجهاز بيقفل لوحده بعد 5 دقايق.</p>
    ${kioskToken() ? '<div class="note mb">الجهاز ده مسجل كجهاز استقبال.</div>' : ''}
    <div class="list mb">${list.map((k) => `<div><div class="chip-ic c-brand">${ic('home')}</div><div class="grow"><b>${esc(k.name)}</b><div class="xs muted">اتسجل ${fmtDate(k.created_at)}${k.last_used ? ` · آخر دخول ${fmtDate(k.last_used)}` : ''}</div></div><button class="btn sm ghost danger" onclick="kioskRevoke(${k.id})">إلغاء</button></div>`).join('') || '<div class="muted small">مفيش أجهزة مسجلة.</div>'}</div>
    <form id="ksf" class="row nowrap" style="gap:8px"><input name="name" value="جهاز الاستقبال" style="flex:1"><button class="btn primary">${ic('plus')}سجّل الجهاز ده</button></form>
    <div class="modal-foot"><button class="btn ghost" onclick="closeModal()">تم</button></div>`);
  $('#ksf').onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/kiosks', { body: formData(e.target) }); localStorage.setItem('kiosk', r.kioskToken); toast('الجهاز ده بقى جهاز استقبال'); kioskSetup(); } catch (err) { fail(err); } };
};
window.kioskRevoke = async (id) => { if (!confirm('إلغاء تسجيل الجهاز؟')) return; try { await api('/kiosks/' + id, { method: 'DELETE' }); kioskSetup(); } catch (e) { fail(e); } };
