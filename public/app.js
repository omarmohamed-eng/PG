/* عيادتي - single page app (vanilla JS) */
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `<span class="num">${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span> ر.س`;
const state = { token: localStorage.getItem('token'), me: null, clinic: null, cache: {} };

const STATUS = {
  booked: ['محجوز', ''], confirmed: ['مؤكد', 'b-info'], arrived: ['وصل', 'b-warn'], in_visit: ['عند الطبيب', 'b-brand'],
  done: ['انتهى', 'b-ok'], no_show: ['لم يحضر', 'b-bad'], cancelled: ['ملغي', 'b-bad'],
};
const INV_STATUS = { issued: ['غير مدفوعة', 'b-warn'], partial: ['مدفوعة جزئياً', 'b-warn'], paid: ['مدفوعة', 'b-ok'], void: ['ملغاة', 'b-bad'] };
const CLAIM = { pending: ['بانتظار الرفع', 'b-warn'], submitted: ['مرفوعة', 'b-info'], approved: ['موافق عليها', 'b-ok'], rejected: ['مرفوضة', 'b-bad'], paid: ['محصّلة', 'b-ok'] };
const ROLES = { admin: 'مدير', doctor: 'طبيب', reception: 'استقبال', accountant: 'محاسب' };
const badge = (map, k) => (map[k] ? `<span class="badge ${map[k][1]}">${map[k][0]}</span>` : '');

async function api(path, opts = {}) {
  const res = await fetch((window.API_BASE || '') + '/api' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}) },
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
  for (const el of form.elements) if (el.name) o[el.name] = el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.value.trim();
  return o;
}
const todayStr = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const fmtDate = (d) => (d ? new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '');
const hijri = (d) => new Date(d + 'T12:00:00').toLocaleDateString('ar-SA-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
const age = (b) => (b ? Math.floor((Date.now() - new Date(b)) / 31557600000) + ' سنة' : '');

/* ---------- modal ---------- */
function modal(html, wide) {
  $('#modal').innerHTML = `<div class="modal-bg"><div class="modal ${wide ? 'wide' : ''}">${html}</div></div>`;
  $('#modal .modal-bg').addEventListener('mousedown', (e) => { if (e.target.classList.contains('modal-bg')) closeModal(); });
  $('#modal input, #modal select')?.focus();
}
const closeModal = () => ($('#modal').innerHTML = '');

/* ---------- auth ---------- */
function logout(silent) {
  if (!silent && state.token) api('/logout', { method: 'POST' }).catch(() => {});
  state.token = null; state.me = null; localStorage.removeItem('token'); location.hash = ''; renderAuth();
}
function renderAuth(mode = 'login') {
  $('#app').innerHTML = `<div class="auth">
    <div class="auth-hero">
      <div class="logo"><div class="logo-mark">✚</div>عيادتي</div>
      <h1>نظام واحد يدير عيادتك<br>من الحجز إلى الفاتورة</h1>
      <ul>
        <li>مواعيد وحجز إلكتروني للمرضى</li>
        <li>ملف طبي كامل وروشتة مطبوعة</li>
        <li>فواتير ضريبية برمز QR متوافقة مع هيئة الزكاة والضريبة</li>
        <li>تأمين ومطالبات وتقارير يومية</li>
      </ul>
    </div>
    <div class="auth-form"><div class="card">
      ${mode === 'login' ? `
      <h2>تسجيل الدخول</h2>
      <form id="f">
        <div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" required dir="ltr"></div>
        <div class="field"><label>كلمة المرور</label><input name="password" type="password" required dir="ltr"></div>
        <button class="btn primary" style="width:100%">دخول</button>
      </form>
      <p class="small muted" style="margin:14px 0 0">عيادة جديدة؟ <a id="sw">ابدأ تجربة مجانية 14 يوماً</a></p>` : `
      <h2>تجربة مجانية 14 يوماً</h2>
      <form id="f">
        <div class="field"><label>اسم العيادة</label><input name="clinicName" required></div>
        <div class="grid g2" style="gap:10px">
          <div class="field"><label>المدينة</label><input name="city"></div>
          <div class="field"><label>هاتف العيادة</label><input name="phone" dir="ltr"></div>
        </div>
        <div class="field"><label>اسمك</label><input name="adminName" required></div>
        <div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" required dir="ltr"></div>
        <div class="field"><label>كلمة المرور (8 أحرف على الأقل)</label><input name="password" type="password" minlength="8" required dir="ltr"></div>
        <button class="btn primary" style="width:100%">إنشاء الحساب</button>
      </form>
      <p class="small muted" style="margin:14px 0 0">لديك حساب؟ <a id="sw">سجّل الدخول</a></p>`}
    </div></div></div>`;
  $('#sw').onclick = () => renderAuth(mode === 'login' ? 'signup' : 'login');
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api(mode === 'login' ? '/login' : '/signup', { body: formData(e.target) });
      state.token = r.token; localStorage.setItem('token', r.token); await boot();
    } catch (err) { fail(err); }
  };
}

/* ---------- shell & router ---------- */
const NAV = [
  ['dashboard', 'الرئيسية', '▦'], ['appointments', 'المواعيد', '◷'], ['patients', 'المرضى', '☺'],
  ['invoices', 'الفواتير', '▤'], ['reports', 'التقارير', '◔', ['admin', 'accountant']], ['settings', 'الإعدادات', '⚙', ['admin']],
];
function shell() {
  const r = state.me.role;
  $('#app').innerHTML = `<div class="shell">
    <header class="mtop"><div class="logo"><div class="logo-mark">✚</div>عيادتي</div><div class="small">${esc(state.clinic.name)} · <a id="logout2">خروج</a></div></header>
    <aside class="side">
      <div class="logo"><div class="logo-mark">✚</div>عيادتي</div>
      <nav class="nav">${NAV.filter((n) => !n[3] || n[3].includes(r)).map((n) => `<a href="#/${n[0]}" data-nav="${n[0]}"><span class="ico">${n[2]}</span>${n[1]}</a>`).join('')}</nav>
      <div class="side-foot"><b>${esc(state.me.name)}</b>${ROLES[r]} · ${esc(state.clinic.name)}<br><a id="logout" style="color:#8fd3cb">تسجيل الخروج</a></div>
    </aside>
    <main class="main" id="view"></main></div>`;
  $('#logout').onclick = $('#logout2').onclick = () => logout();
}
const routes = {};
async function route() {
  if (!state.me) return;
  const [name, id] = (location.hash.replace(/^#\//, '') || 'dashboard').split('/');
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === name || (name === 'patient' && a.dataset.nav === 'patients') || (name === 'visit' && a.dataset.nav === 'appointments') || (name === 'invoice' && a.dataset.nav === 'invoices')));
  const view = $('#view');
  try { await (routes[name] || routes.dashboard)(view, id); } catch (e) { view.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; }
  window.scrollTo(0, 0);
}
async function boot() {
  if (!state.token) return renderAuth();
  try {
    const r = await api('/me'); state.me = r.user; state.clinic = r.clinic; state.cache = {};
    shell(); route();
  } catch { renderAuth(); }
}
async function lookups() {
  if (!state.cache.users) {
    const [users, services, insurers] = await Promise.all([api('/users'), api('/services'), api('/insurers')]);
    Object.assign(state.cache, { users, services, insurers, doctors: users.filter((u) => u.role === 'doctor' && u.active) });
  }
  return state.cache;
}
const opts = (list, sel, label = (x) => x.name, empty) =>
  (empty ? `<option value="">${empty}</option>` : '') + list.map((x) => `<option value="${x.id}" ${String(x.id) === String(sel) ? 'selected' : ''}>${esc(label(x))}</option>`).join('');

/* ---------- dashboard ---------- */
routes.dashboard = async (view) => {
  const [d, appts] = await Promise.all([api('/dashboard'), api('/appointments?date=' + todayStr())]);
  const s = d.byStatus;
  const waiting = (s.arrived || 0) + (s.in_visit || 0);
  const max = Math.max(1, ...d.week.map((w) => w.total));
  const days = [...Array(7)].map((_, i) => new Date(new Date(d.date + 'T12:00:00').getTime() - (6 - i) * 864e5).toISOString().slice(0, 10));
  view.innerHTML = `
    <div class="head"><div><h1>مرحباً، ${esc(state.me.name)}</h1><div class="muted small">${fmtDate(d.date)} · ${hijri(d.date)}</div></div>
      <div class="row"><button class="btn" onclick="patientForm()">مريض جديد</button><button class="btn primary" onclick="apptForm()">+ موعد جديد</button></div></div>
    ${state.clinic.plan === 'trial' ? `<div class="alert" style="margin-bottom:16px">أنت على التجربة المجانية حتى ${esc(state.clinic.trial_ends)}.</div>` : ''}
    <div class="grid g4" style="margin-bottom:16px">
      <div class="card kpi"><div class="label">مواعيد اليوم</div><div class="value num">${d.total}</div><div class="sub">${s.done || 0} انتهى · ${s.no_show || 0} لم يحضر</div></div>
      <div class="card kpi"><div class="label">في الانتظار الآن</div><div class="value num">${waiting}</div><div class="sub">${s.in_visit || 0} عند الطبيب</div></div>
      <div class="card kpi"><div class="label">إيراد اليوم</div><div class="value">${money(d.revenue.billed)}</div><div class="sub">محصّل نقداً ${money(d.revenue.cash)}</div></div>
      <div class="card kpi"><div class="label">مطالبات تأمين مفتوحة</div><div class="value">${money(d.pendingClaims.amt)}</div><div class="sub">${d.pendingClaims.n} مطالبة · ذمم المرضى ${money(d.unpaid)}</div></div>
    </div>
    <div class="grid g21">
      <div class="card"><div class="head" style="margin-bottom:8px"><h2 style="margin:0">قائمة اليوم</h2><a href="#/appointments">كل المواعيد</a></div>${apptTable(appts)}</div>
      <div class="card"><h2>إيراد آخر 7 أيام</h2>
        <div class="bars">${days.map((day) => { const w = d.week.find((x) => x.day === day); const t = w ? w.total : 0;
          return `<div class="bar ${day === d.date ? 'today' : ''}"><span class="num">${t ? Math.round(t).toLocaleString('en-US') : ''}</span><i style="height:${Math.round((t / max) * 85)}%"></i><span>${new Date(day + 'T12:00:00').toLocaleDateString('ar-SA', { weekday: 'short' })}</span></div>`; }).join('')}</div>
        <p class="small muted" style="margin:14px 0 0">مرضى جدد اليوم: <b class="num">${d.newPatients}</b></p>
      </div>
    </div>`;
};

/* ---------- appointments ---------- */
function apptActions(a) {
  const isDoc = ['doctor', 'admin'].includes(state.me.role);
  const b = (label, fn, cls = '') => `<button class="btn sm ${cls}" onclick="event.stopPropagation();${fn}">${label}</button>`;
  const out = [];
  if (a.status === 'booked') out.push(b('تأكيد', `setAppt(${a.id},'confirmed')`));
  if (['booked', 'confirmed'].includes(a.status)) out.push(b('وصل', `setAppt(${a.id},'arrived')`, 'primary'), b('لم يحضر', `setAppt(${a.id},'no_show')`), b('إلغاء', `setAppt(${a.id},'cancelled')`, 'danger'));
  if (a.status === 'arrived' && isDoc) out.push(b('بدء الكشف', `startVisit(${a.id})`, 'primary'));
  if (a.visit_id) out.push(b(a.status === 'done' ? 'عرض الكشف' : 'متابعة الكشف', `location.hash='#/visit/${a.visit_id}'`, a.status === 'done' ? '' : 'primary'));
  return out.join(' ');
}
function apptTable(list) {
  if (!list.length) return '<div class="empty">لا توجد مواعيد في هذا اليوم</div>';
  return `<div class="table-wrap"><table class="stack appt"><thead><tr><th>الوقت</th><th>المريض</th><th>الطبيب</th><th>الخدمة</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${list.map((a) => `<tr class="click" onclick="location.hash='#/patient/${a.patient_id}'">
      <td class="num"><b>${a.start_at.slice(11, 16)}</b></td>
      <td>${esc(a.patient_name)}<div class="small muted">ملف <span class="num">${a.file_no}</span>${a.source === 'online' ? ' · حجز إلكتروني' : ''}</div></td>
      <td class="small">${esc(a.doctor_name)}</td><td class="small muted">${esc(a.service_name || '')}</td><td>${badge(STATUS, a.status)}</td>
      <td><div class="row acts" style="gap:6px;justify-content:flex-end">${apptActions(a)}</div></td></tr>`).join('')}</tbody></table></div>`;
}
window.setAppt = async (id, status) => { try { await api('/appointments/' + id, { method: 'PATCH', body: { status } }); toast('تم التحديث'); route(); } catch (e) { fail(e); } };
window.startVisit = async (appointmentId) => { try { const r = await api('/visits', { body: { appointment_id: appointmentId } }); location.hash = '#/visit/' + r.id; } catch (e) { fail(e); } };

routes.appointments = async (view) => {
  const L = await lookups();
  const date = state.apptDate || todayStr();
  const doc = state.apptDoc || '';
  const list = await api(`/appointments?date=${date}${doc ? '&doctor_id=' + doc : ''}`);
  view.innerHTML = `
    <div class="head"><div><h1>المواعيد</h1><div class="muted small">${fmtDate(date)} · ${hijri(date)}</div></div>
      <div class="row">
        <button class="btn" id="prev">→</button><input type="date" id="date" value="${date}" style="width:160px"><button class="btn" id="next">←</button>
        <select id="doc" style="width:180px">${opts(L.doctors, doc, undefined, 'كل الأطباء')}</select>
        <button class="btn primary" onclick="apptForm()">+ موعد جديد</button>
      </div></div>
    <div class="card">${apptTable(list)}</div>
    <p class="small muted">رابط الحجز الإلكتروني للمرضى: <a href="${(window.API_BASE || location.origin)}/book/${esc(state.clinic.slug)}" target="_blank" dir="ltr">${(window.API_BASE || location.origin)}/book/${esc(state.clinic.slug)}</a></p>`;
  const go = (d) => { state.apptDate = d; route(); };
  const shift = (n) => go(new Date(new Date(date + 'T12:00:00').getTime() + n * 864e5).toISOString().slice(0, 10));
  $('#date').onchange = (e) => go(e.target.value); $('#prev').onclick = () => shift(-1); $('#next').onclick = () => shift(1);
  $('#doc').onchange = (e) => { state.apptDoc = e.target.value; route(); };
};

window.apptForm = async (patient) => {
  const L = await lookups();
  if (!L.doctors.length) return toast('أضف طبيباً أولاً من الإعدادات', true);
  modal(`<h2>موعد جديد</h2><form id="af">
    ${patient ? `<div class="field"><label>المريض</label><input value="${esc(patient.name)}" disabled><input type="hidden" name="patient_id" value="${patient.id}"></div>` : `
    <div class="field"><label>ابحث عن المريض (اسم، جوال، هوية، رقم ملف)</label><input id="pq" autocomplete="off" placeholder="اكتب للبحث...">
      <input type="hidden" name="patient_id"><div id="pres" class="small" style="margin-top:6px"></div></div>
    <div id="newp" class="hidden grid g2" style="gap:10px"><div class="field"><label>اسم المريض الجديد</label><input name="np_name"></div><div class="field"><label>الجوال</label><input name="np_phone" dir="ltr" placeholder="05xxxxxxxx"></div></div>`}
    <div class="grid g2" style="gap:10px">
      <div class="field"><label>الطبيب</label><select name="doctor_id" required>${opts(L.doctors, state.me.role === 'doctor' ? state.me.id : '', (d) => d.name + (d.specialty ? ' - ' + d.specialty : ''))}</select></div>
      <div class="field"><label>الخدمة</label><select name="service_id">${opts(L.services.filter((s) => s.active), '', (s) => `${s.name} (${s.price} ر.س)`)}</select></div>
      <div class="field"><label>التاريخ</label><input type="date" name="date" value="${state.apptDate || todayStr()}" required></div>
      <div class="field"><label>الوقت</label><input type="time" name="time" required step="300"></div>
    </div>
    <div class="field"><label>ملاحظات</label><input name="notes"></div>
    <div class="modal-foot"><button class="btn primary">حفظ الموعد</button><button type="button" class="btn" onclick="closeModal()">إلغاء</button></div></form>`);
  const f = $('#af');
  if (!patient) {
    let timer;
    $('#pq').oninput = (e) => {
      clearTimeout(timer); f.patient_id.value = '';
      const q = e.target.value.trim();
      if (q.length < 2) { $('#pres').innerHTML = ''; return; }
      timer = setTimeout(async () => {
        const res = await api('/patients?q=' + encodeURIComponent(q));
        $('#pres').innerHTML = res.slice(0, 6).map((p) => `<a class="badge" style="margin:2px" data-id="${p.id}" data-name="${esc(p.name)}">${esc(p.name)} · ${esc(p.phone || '')}</a>`).join('') + ` <a class="badge b-brand" id="addnew">+ مريض جديد</a>`;
        $('#pres').querySelectorAll('[data-id]').forEach((a) => (a.onclick = () => { f.patient_id.value = a.dataset.id; $('#pq').value = a.dataset.name; $('#pres').innerHTML = ''; $('#newp').classList.add('hidden'); }));
        $('#addnew').onclick = () => { $('#newp').classList.remove('hidden'); f.np_name.value = q; $('#pres').innerHTML = ''; };
      }, 250);
    };
  }
  f.onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(f);
    const body = { doctor_id: d.doctor_id, service_id: d.service_id, start_at: `${d.date} ${d.time}`, notes: d.notes };
    if (d.patient_id) body.patient_id = d.patient_id; else if (d.np_name) body.new_patient = { name: d.np_name, phone: d.np_phone }; else return toast('اختر المريض', true);
    try { await api('/appointments', { body }); closeModal(); toast('تم حفظ الموعد'); state.apptDate = d.date; if (location.hash.startsWith('#/appointments')) route(); else location.hash = '#/appointments'; } catch (err) { fail(err); }
  };
};

/* ---------- patients ---------- */
routes.patients = async (view) => {
  view.innerHTML = `<div class="head"><h1>المرضى</h1><div class="row"><input id="q" placeholder="بحث بالاسم، الجوال، الهوية، رقم الملف" style="width:300px" value="${esc(state.pq || '')}"><button class="btn primary" onclick="patientForm()">+ مريض جديد</button></div></div><div class="card" id="plist"></div>`;
  const load = async () => {
    const list = await api('/patients?q=' + encodeURIComponent(state.pq || ''));
    $('#plist').innerHTML = list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>الملف</th><th>الاسم</th><th>الهوية</th><th>الجوال</th><th>التأمين</th><th>آخر زيارة</th></tr></thead><tbody>
      ${list.map((p) => `<tr class="click" onclick="location.hash='#/patient/${p.id}'"><td class="num">${p.file_no}</td><td><b>${esc(p.name)}</b><div class="small muted">${esc(p.gender || '')} ${p.birth_date ? '· ' + age(p.birth_date) : ''}</div></td>
        <td class="num" data-l="الهوية">${esc(p.national_id || '')}</td><td class="num" data-l="الجوال">${esc(p.phone || '')}</td><td data-l="التأمين">${p.insurer_name ? `<span class="badge b-info">${esc(p.insurer_name)}</span>` : '<span class="muted">نقدي</span>'}</td><td class="small" data-l="آخر زيارة">${p.last_visit ? fmtDate(p.last_visit) : '<span class="muted">لا يوجد</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">لا يوجد مرضى مطابقون</div>';
  };
  let t; $('#q').oninput = (e) => { state.pq = e.target.value; clearTimeout(t); t = setTimeout(load, 250); };
  await load();
};

window.patientForm = async (p = {}) => {
  const L = await lookups();
  const v = (k) => esc(p[k] ?? '');
  const sel = (name, list, cur) => `<select name="${name}">${list.map((o) => `<option ${o === (cur || '') ? 'selected' : ''}>${o}</option>`).join('')}</select>`;
  modal(`<h2>${p.id ? 'تعديل بيانات المريض' : 'مريض جديد'}</h2><form id="pf">
    <div class="grid g2" style="gap:10px">
      <div class="field"><label>الاسم الكامل *</label><input name="name" value="${v('name')}" required></div>
      <div class="field"><label>الجوال</label><input name="phone" value="${v('phone')}" dir="ltr" placeholder="05xxxxxxxx"></div>
      <div class="field"><label>رقم الهوية / الإقامة</label><input name="national_id" value="${v('national_id')}" dir="ltr" maxlength="10"></div>
      <div class="field"><label>الجنسية</label><input name="nationality" value="${esc(p.nationality ?? 'سعودي')}"></div>
      <div class="field"><label>الجنس</label>${sel('gender', ['', 'ذكر', 'أنثى'], p.gender)}</div>
      <div class="field"><label>تاريخ الميلاد</label><input type="date" name="birth_date" value="${v('birth_date')}"></div>
      <div class="field"><label>فصيلة الدم</label>${sel('blood_type', ['', 'O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'], p.blood_type)}</div>
      <div class="field"><label>المدينة</label><input name="city" value="${v('city')}"></div>
      <div class="field"><label>حساسية</label><input name="allergies" value="${v('allergies')}"></div>
      <div class="field"><label>أمراض مزمنة</label><input name="chronic" value="${v('chronic')}"></div>
    </div>
    <h3 style="margin-top:6px">التأمين</h3>
    <div class="grid g2" style="gap:10px">
      <div class="field"><label>شركة التأمين</label><select name="insurer_id">${opts(L.insurers, p.insurer_id, undefined, 'بدون تأمين (نقدي)')}</select></div>
      <div class="field"><label>رقم الوثيقة</label><input name="policy_no" value="${v('policy_no')}" dir="ltr"></div>
      <div class="field"><label>رقم العضوية</label><input name="member_no" value="${v('member_no')}" dir="ltr"></div>
      <div class="field"><label>انتهاء التأمين</label><input type="date" name="insurance_expiry" value="${v('insurance_expiry')}"></div>
    </div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn" onclick="closeModal()">إلغاء</button></div></form>`, true);
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const body = formData(e.target);
      if (p.id) { await api('/patients/' + p.id, { method: 'PUT', body }); closeModal(); toast('تم الحفظ'); route(); }
      else { const r = await api('/patients', { body }); closeModal(); toast('تم فتح ملف رقم ' + r.file_no); location.hash = '#/patient/' + r.id; }
    } catch (err) { fail(err); }
  };
};

routes.patient = async (view, id) => {
  const d = await api('/patients/' + id);
  const p = d.patient;
  state.curPatient = p;
  const canVisit = ['doctor', 'admin'].includes(state.me.role);
  view.innerHTML = `
    <div class="head"><div><a href="#/patients" class="small">→ المرضى</a><h1>${esc(p.name)}</h1><div class="muted small">ملف <span class="num">${p.file_no}</span> · ${esc(p.gender || '')} · ${age(p.birth_date)} · ${esc(p.nationality || '')}</div></div>
      <div class="row"><button class="btn" onclick="patientForm(state.curPatient)">تعديل</button><button class="btn" onclick="apptForm(state.curPatient)">حجز موعد</button>
      <button class="btn" onclick="invoiceForm(state.curPatient)">فاتورة</button>${canVisit ? `<button class="btn primary" onclick="walkIn(${p.id})">كشف جديد</button>` : ''}</div></div>
    ${p.allergies ? `<div class="alert" style="margin-bottom:16px;background:var(--bad-soft);color:var(--bad)"><b>حساسية:</b> ${esc(p.allergies)}</div>` : ''}
    <div class="grid g21">
      <div>
        <div class="card" style="margin-bottom:16px"><h2>السجل الطبي</h2>
          ${d.visits.length ? d.visits.map((v) => `<div style="border-bottom:1px solid var(--line);padding:10px 0"><div class="row" style="justify-content:space-between"><b>${esc(v.diagnosis || 'كشف بدون تشخيص')}</b><a href="#/visit/${v.id}" class="small">فتح</a></div>
            <div class="small muted">${fmtDate(v.created_at)} · ${esc(v.doctor_name)}${v.icd10 ? ' · <span class="num">' + esc(v.icd10) + '</span>' : ''}</div>
            ${v.complaint ? `<div class="small">الشكوى: ${esc(v.complaint)}</div>` : ''}${v.prescriptions.length ? `<div class="small">العلاج: ${v.prescriptions.map((r) => esc(r.drug)).join('، ')}</div>` : ''}</div>`).join('') : '<div class="empty">لا توجد زيارات سابقة</div>'}
        </div>
        <div class="card"><h2>الفواتير</h2>${d.invoices.length ? `<table><tbody>${d.invoices.map((i) => `<tr class="click" onclick="location.hash='#/invoice/${i.id}'"><td class="num">${i.invoice_no}</td><td class="small">${fmtDate(i.issued_at)}</td><td>${money(i.total)}</td><td>${badge(INV_STATUS, i.status)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">لا توجد فواتير</div>'}</div>
      </div>
      <div>
        <div class="card" style="margin-bottom:16px"><h2>البيانات</h2><dl class="dl">
          <dt>الهوية</dt><dd class="num">${esc(p.national_id || 'غير مسجل')}</dd><dt>الجوال</dt><dd class="num">${esc(p.phone || '')}</dd>
          <dt>فصيلة الدم</dt><dd class="num">${esc(p.blood_type || '')}</dd><dt>أمراض مزمنة</dt><dd>${esc(p.chronic || 'لا يوجد')}</dd>
          <dt>التأمين</dt><dd>${esc(p.insurer_name || 'نقدي')}</dd>${p.insurer_name ? `<dt>الوثيقة</dt><dd class="num">${esc(p.policy_no || '')}</dd><dt>العضوية</dt><dd class="num">${esc(p.member_no || '')}</dd><dt>الانتهاء</dt><dd class="num">${esc(p.insurance_expiry || '')}</dd>` : ''}</dl></div>
        <div class="card"><h2>المواعيد</h2>${d.appointments.slice(0, 8).map((a) => `<div class="row small" style="justify-content:space-between;padding:5px 0"><span><span class="num">${a.start_at.slice(0, 16)}</span> · ${esc(a.doctor_name)}</span>${badge(STATUS, a.status)}</div>`).join('') || '<div class="empty">لا توجد مواعيد</div>'}</div>
      </div>
    </div>`;
};
window.walkIn = async (patientId) => { try { const r = await api('/visits', { body: { patient_id: patientId } }); location.hash = '#/visit/' + r.id; } catch (e) { fail(e); } };

/* ---------- visit ---------- */
const COMMON_DX = [['J06.9', 'التهاب الجهاز التنفسي العلوي'], ['E11.9', 'داء السكري من النوع الثاني'], ['I10', 'ارتفاع ضغط الدم الأساسي'], ['K29.7', 'التهاب المعدة'], ['G44.2', 'صداع توتري'], ['L20.9', 'التهاب الجلد التأتبي'], ['J45.9', 'ربو'], ['N39.0', 'التهاب المسالك البولية'], ['M54.5', 'ألم أسفل الظهر'], ['A09', 'نزلة معوية'], ['H10.9', 'التهاب الملتحمة'], ['J30.4', 'التهاب الأنف التحسسي']];
routes.visit = async (view, id) => {
  const v = await api('/visits/' + id);
  const d = await api('/patients/' + v.patient_id);
  const p = d.patient;
  const canEdit = ['doctor', 'admin'].includes(state.me.role);
  const val = (k) => esc(v[k] ?? '');
  const vital = (k, label, ph) => `<div class="field"><label>${label}</label><input name="${k}" value="${val(k)}" placeholder="${ph}" dir="ltr"></div>`;
  const rxRow = (r = {}) => `<tr><td><input name="drug" value="${esc(r.drug || '')}" placeholder="اسم الدواء والتركيز"></td><td><input name="dose" value="${esc(r.dose || '')}" placeholder="قرص"></td><td><input name="frequency" value="${esc(r.frequency || '')}" placeholder="3 مرات يومياً"></td><td><input name="duration" value="${esc(r.duration || '')}" placeholder="5 أيام"></td><td><button type="button" class="btn sm danger" onclick="this.closest('tr').remove()">×</button></td></tr>`;
  view.innerHTML = `
    <div class="head no-print"><div><a href="#/patient/${p.id}" class="small">→ ملف المريض</a><h1>كشف: ${esc(p.name)}</h1><div class="muted small">${fmtDate(v.created_at)} · ${esc(v.doctor_name)} · ملف <span class="num">${p.file_no}</span> · ${age(p.birth_date)}</div></div>
      <div class="row"><button class="btn" onclick="printRx()">طباعة الروشتة</button>${v.invoice ? `<a class="btn" href="#/invoice/${v.invoice.id}">الفاتورة ${esc(v.invoice.invoice_no)}</a>` : `<button class="btn" onclick="invoiceForm(state.curPatient, ${v.id})">إصدار فاتورة</button>`}</div></div>
    ${p.allergies || p.chronic ? `<div class="alert no-print" style="margin-bottom:16px">${p.allergies ? `<b>حساسية:</b> ${esc(p.allergies)} ` : ''}${p.chronic ? `<b>مزمن:</b> ${esc(p.chronic)}` : ''}</div>` : ''}
    <form id="vf" class="no-print"><fieldset ${canEdit ? '' : 'disabled'} style="border:0;padding:0;margin:0">
      <div class="card" style="margin-bottom:16px"><h2>العلامات الحيوية</h2><div class="grid g6" style="gap:10px">
        ${vital('bp', 'الضغط', '120/80')}${vital('pulse', 'النبض', '72')}${vital('temp', 'الحرارة', '36.8')}${vital('spo2', 'الأكسجين %', '98')}${vital('weight', 'الوزن كجم', '70')}${vital('height', 'الطول سم', '170')}</div></div>
      <div class="grid g2" style="margin-bottom:16px">
        <div class="card"><div class="field"><label>الشكوى الرئيسية</label><textarea name="complaint">${val('complaint')}</textarea></div><div class="field"><label>التاريخ المرضي</label><textarea name="history">${val('history')}</textarea></div><div class="field" style="margin:0"><label>الفحص السريري</label><textarea name="exam">${val('exam')}</textarea></div></div>
        <div class="card"><div class="field"><label>التشخيص</label><input name="diagnosis" value="${val('diagnosis')}" list="dx" autocomplete="off"><datalist id="dx">${COMMON_DX.map((x) => `<option value="${x[1]}">${x[0]}</option>`).join('')}</datalist></div>
          <div class="field"><label>رمز ICD-10</label><input name="icd10" value="${val('icd10')}" dir="ltr"></div>
          <div class="field"><label>الخطة العلاجية والتعليمات</label><textarea name="plan">${val('plan')}</textarea></div>
          <div class="grid g2" style="gap:10px"><div class="field" style="margin:0"><label>إجازة مرضية (أيام)</label><input type="number" min="0" name="sick_leave_days" value="${val('sick_leave_days')}"></div><div class="field" style="margin:0"><label>موعد المراجعة</label><input type="date" name="followup_date" value="${val('followup_date')}"></div></div></div>
      </div>
      <div class="card" style="margin-bottom:16px"><div class="head" style="margin-bottom:6px"><h2 style="margin:0">الروشتة</h2><button type="button" class="btn sm" id="addrx">+ دواء</button></div>
        <table class="rxt"><thead><tr><th>الدواء</th><th>الجرعة</th><th>التكرار</th><th>المدة</th><th></th></tr></thead><tbody id="rx">${(v.prescriptions.length ? v.prescriptions : [{}]).map(rxRow).join('')}</tbody></table></div>
      ${canEdit ? `<div class="row"><button class="btn primary" name="finish" value="1">حفظ وإنهاء الكشف</button><button class="btn" name="save">حفظ فقط</button></div>` : ''}
    </fieldset></form>
    <div id="rxprint" class="hidden"></div>`;
  state.curPatient = p; state.curVisit = v;
  if (canEdit) $('#addrx').onclick = () => $('#rx').insertAdjacentHTML('beforeend', rxRow());
  $('#vf').diagnosis.onchange = (e) => { const m = COMMON_DX.find((x) => x[1] === e.target.value); if (m) $('#vf').icd10.value = m[0]; };
  const collect = () => {
    const body = {};
    for (const el of $('#vf').elements) if (el.name && !['drug', 'dose', 'frequency', 'duration', 'finish', 'save'].includes(el.name)) body[el.name] = el.value.trim();
    body.prescriptions = [...$('#rx').rows].map((tr) => Object.fromEntries([...tr.querySelectorAll('input')].map((i) => [i.name, i.value.trim()])));
    return body;
  };
  state.collectVisit = collect;
  $('#vf').onsubmit = async (e) => {
    e.preventDefault();
    const body = collect(); body.finish = e.submitter?.name === 'finish';
    try { await api('/visits/' + id, { method: 'PUT', body }); toast(body.finish ? 'تم إنهاء الكشف' : 'تم الحفظ'); if (body.finish) location.hash = '#/appointments'; } catch (err) { fail(err); }
  };
};
window.printRx = () => {
  const p = state.curPatient, v = state.curVisit, c = state.clinic, b = state.collectVisit();
  const rx = b.prescriptions.filter((r) => r.drug);
  $('#rxprint').innerHTML = `<div class="rx-sheet">
    <div class="row" style="justify-content:space-between;border-bottom:2px solid var(--ink);padding-bottom:10px;margin-bottom:14px"><div><h1>${esc(c.name)}</h1><div class="small muted">${esc(c.address || '')} ${esc(c.city || '')} · <span class="num">${esc(c.phone || '')}</span></div></div><div style="text-align:end"><b>${esc(v.doctor_name)}</b><div class="small muted">${esc(v.specialty || '')}</div></div></div>
    <div class="row small" style="justify-content:space-between;margin-bottom:14px"><span>المريض: <b>${esc(p.name)}</b> · ${age(p.birth_date)}</span><span>ملف <span class="num">${p.file_no}</span> · ${fmtDate(v.created_at)}</span></div>
    ${b.diagnosis ? `<p><b>التشخيص:</b> ${esc(b.diagnosis)} ${b.icd10 ? `<span class="num">(${esc(b.icd10)})</span>` : ''}</p>` : ''}
    <h2 style="font-size:26px;margin:10px 0">℞</h2>
    ${rx.length ? `<table><thead><tr><th>الدواء</th><th>الجرعة</th><th>التكرار</th><th>المدة</th></tr></thead><tbody>${rx.map((r) => `<tr><td><b>${esc(r.drug)}</b></td><td>${esc(r.dose)}</td><td>${esc(r.frequency)}</td><td>${esc(r.duration)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">لا توجد أدوية</p>'}
    ${b.plan ? `<p style="margin-top:14px"><b>التعليمات:</b> ${esc(b.plan)}</p>` : ''}
    ${b.sick_leave_days > 0 ? `<p><b>إجازة مرضية:</b> <span class="num">${esc(b.sick_leave_days)}</span> يوم</p>` : ''}${b.followup_date ? `<p><b>المراجعة:</b> ${fmtDate(b.followup_date)}</p>` : ''}
    <div style="margin-top:50px;text-align:end">توقيع وختم الطبيب: ______________</div></div>`;
  $('#rxprint').classList.remove('hidden');
  window.print();
  $('#rxprint').classList.add('hidden');
};

/* ---------- invoices ---------- */
window.invoiceForm = async (patient, visitId) => {
  if (!patient) return toast('افتح ملف المريض أولاً', true);
  const L = await lookups();
  const services = L.services.filter((s) => s.active);
  const row = () => `<tr><td><select name="service_id">${opts(services, '', (s) => s.name)}</select></td><td style="width:80px"><input name="qty" type="number" min="1" value="1"></td><td style="width:120px"><input name="unit_price" type="number" min="0" step="0.01"></td><td style="width:40px"><button type="button" class="btn sm danger" data-del>×</button></td></tr>`;
  modal(`<h2>فاتورة جديدة: ${esc(patient.name)}</h2><form id="if">
    <table><thead><tr><th>الخدمة</th><th>الكمية</th><th>السعر</th><th></th></tr></thead><tbody id="items">${row()}</tbody></table>
    <button type="button" class="btn sm" id="additem" style="margin:8px 0 14px">+ خدمة</button>
    <div class="grid g3" style="gap:10px">
      <div class="field"><label>خصم (ر.س)</label><input name="discount" type="number" min="0" step="0.01" value="0"></div>
      <div class="field"><label>طريقة الدفع</label><select name="pay_method"><option>مدى</option><option>نقدي</option><option>بطاقة ائتمانية</option><option>تحويل</option><option>Apple Pay</option></select></div>
      <div class="field"><label>التأمين</label><select name="use_insurance" ${patient.insurer_id ? '' : 'disabled'}><option value="1">${patient.insurer_id ? esc(patient.insurer_name) : 'لا يوجد تأمين'}</option>${patient.insurer_id ? '<option value="0">نقدي بدون تأمين</option>' : ''}</select></div>
    </div>
    <div class="card" id="calc" style="background:#fafbfc;box-shadow:none"></div>
    <label class="row" style="margin-top:10px;color:var(--ink)"><input type="checkbox" name="pay_now" checked style="width:auto"> تحصيل حصة المريض الآن</label>
    <div class="modal-foot"><button class="btn primary">إصدار الفاتورة</button><button type="button" class="btn" onclick="closeModal()">إلغاء</button></div></form>`, true);
  const f = $('#if');
  let last = null;
  const read = () => ({
    patient_id: patient.id, visit_id: visitId || null, discount: f.discount.value, pay_method: f.pay_method.value,
    use_insurance: patient.insurer_id && f.use_insurance.value === '1',
    items: [...$('#items').rows].map((tr) => ({ service_id: tr.querySelector('[name=service_id]').value, qty: tr.querySelector('[name=qty]').value, unit_price: tr.querySelector('[name=unit_price]').value })),
  });
  const calc = async () => {
    try {
      last = await api('/invoices/preview', { body: read() });
      $('#calc').innerHTML = `<div class="row" style="justify-content:space-between;gap:18px"><span>الإجمالي قبل الضريبة ${money(last.subtotal - last.discount)}</span><span>ضريبة <span class="num">${last.vatRate}%</span> ${money(last.vat)}</span><b>الإجمالي ${money(last.total)}</b>${last.insuranceShare ? `<span>على التأمين ${money(last.insuranceShare)}</span>` : ''}<b style="color:var(--brand)">على المريض ${money(last.patientShare)}</b></div>${last.vatRate === 0 ? '<div class="small muted">ضريبة صفرية: مواطن سعودي تتحمل الدولة ضريبته في الخدمات الصحية الخاصة.</div>' : ''}`;
    } catch (e) { fail(e); }
  };
  const fillPrice = (tr) => { const s = services.find((x) => String(x.id) === tr.querySelector('[name=service_id]').value); tr.querySelector('[name=unit_price]').value = s ? s.price : 0; };
  fillPrice($('#items').rows[0]);
  f.addEventListener('change', (e) => { if (e.target.name === 'service_id') fillPrice(e.target.closest('tr')); calc(); });
  f.addEventListener('click', (e) => { if (e.target.dataset.del !== undefined && $('#items').rows.length > 1) { e.target.closest('tr').remove(); calc(); } });
  $('#additem').onclick = () => { $('#items').insertAdjacentHTML('beforeend', row()); fillPrice($('#items').rows[$('#items').rows.length - 1]); calc(); };
  calc();
  f.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await calc();
      const body = read(); body.paid = f.pay_now.checked ? last.patientShare : 0;
      const r = await api('/invoices', { body }); closeModal(); toast('صدرت الفاتورة ' + r.invoice_no); location.hash = '#/invoice/' + r.id;
    } catch (err) { fail(err); }
  };
};

routes.invoices = async (view) => {
  const from = state.invFrom || todayStr().slice(0, 8) + '01', to = state.invTo || todayStr();
  const list = await api(`/invoices?from=${from}&to=${to}`);
  const live = list.filter((i) => i.status !== 'void');
  const sum = (k) => live.reduce((s, i) => s + i[k], 0);
  const canClaim = ['admin', 'accountant'].includes(state.me.role);
  view.innerHTML = `<div class="head"><h1>الفواتير</h1><div class="row"><span class="small muted">من</span><input type="date" id="from" value="${from}" style="width:160px"><span class="small muted">إلى</span><input type="date" id="to" value="${to}" style="width:160px"></div></div>
    <div class="grid g4" style="margin-bottom:16px">
      <div class="card kpi"><div class="label">إجمالي الفواتير</div><div class="value">${money(sum('total'))}</div><div class="sub"><span class="num">${live.length}</span> فاتورة</div></div>
      <div class="card kpi"><div class="label">المحصّل من المرضى</div><div class="value">${money(sum('paid'))}</div></div>
      <div class="card kpi"><div class="label">على شركات التأمين</div><div class="value">${money(sum('insurance_share'))}</div></div>
      <div class="card kpi"><div class="label">ضريبة القيمة المضافة</div><div class="value">${money(sum('vat'))}</div></div></div>
    <div class="card">${list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>الرقم</th><th>التاريخ</th><th>المريض</th><th>الإجمالي</th><th>حصة المريض</th><th>التأمين</th><th>الحالة</th><th>المطالبة</th></tr></thead><tbody>
      ${list.map((i) => `<tr class="click" onclick="location.hash='#/invoice/${i.id}'"><td class="num">${i.invoice_no}</td><td class="small num">${i.issued_at.slice(0, 16)}</td><td>${esc(i.patient_name)}</td><td data-l="الإجمالي">${money(i.total)}</td><td data-l="حصة المريض">${money(i.patient_share)}</td><td data-l="التأمين">${i.insurer_name ? esc(i.insurer_name) + '<div class="small">' + money(i.insurance_share) + '</div>' : '<span class="muted">نقدي</span>'}</td><td>${badge(INV_STATUS, i.status)}</td>
        <td onclick="event.stopPropagation()">${i.claim_status ? (canClaim && i.status !== 'void' ? `<select onchange="setClaim(${i.id},this.value)" style="width:150px;padding:4px 8px">${Object.entries(CLAIM).map(([k, v]) => `<option value="${k}" ${k === i.claim_status ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>` : badge(CLAIM, i.claim_status)) : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">لا توجد فواتير في هذه الفترة</div>'}</div>`;
  $('#from').onchange = (e) => { state.invFrom = e.target.value; route(); }; $('#to').onchange = (e) => { state.invTo = e.target.value; route(); };
};
window.setClaim = async (id, claim_status) => { try { await api(`/invoices/${id}/claim`, { body: { claim_status } }); toast('تم تحديث المطالبة'); } catch (e) { fail(e); } };

routes.invoice = async (view, id) => {
  const i = await api('/invoices/' + id);
  const c = i.clinic, due = i.patient_share - i.paid;
  const canPay = ['admin', 'reception', 'accountant'].includes(state.me.role);
  view.innerHTML = `<div class="head no-print"><div><a href="#/invoices" class="small">→ الفواتير</a><h1>فاتورة <span class="num">${i.invoice_no}</span> ${badge(INV_STATUS, i.status)}</h1></div>
    <div class="row">${due > 0.005 && i.status !== 'void' && canPay ? `<button class="btn primary" onclick="payInvoice(${i.id},${due})">تحصيل ${due.toFixed(2)} ر.س</button>` : ''}<button class="btn" onclick="window.print()">طباعة</button>${state.me.role === 'admin' && i.status !== 'void' ? `<button class="btn danger" onclick="voidInvoice(${i.id})">إلغاء الفاتورة</button>` : ''}</div></div>
    <div class="invoice">
      <div class="top"><div><h1>${esc(c.name)}</h1>${c.name_en ? `<div dir="ltr" style="text-align:end">${esc(c.name_en)}</div>` : ''}<div class="small muted">${esc(c.address || '')} ${esc(c.city || '')}</div>
        <div class="small">الرقم الضريبي: <span class="num">${esc(c.vat_number || 'غير مسجل')}</span></div>${c.cr_number ? `<div class="small">السجل التجاري: <span class="num">${esc(c.cr_number)}</span></div>` : ''}</div>
        <div style="text-align:center"><img src="${i.qr_image}" alt="QR" width="130" height="130"><div class="small muted">فاتورة ضريبية مبسطة</div></div></div>
      <div class="grid g2" style="margin-bottom:14px"><dl class="dl"><dt>رقم الفاتورة</dt><dd class="num">${i.invoice_no}</dd><dt>التاريخ</dt><dd class="num">${i.issued_at}</dd><dt>طريقة الدفع</dt><dd>${esc(i.pay_method || '')}</dd></dl>
        <dl class="dl"><dt>المريض</dt><dd>${esc(i.patient_name)}</dd><dt>رقم الملف</dt><dd class="num">${i.file_no}</dd><dt>الهوية</dt><dd class="num">${esc(i.national_id || '')}</dd>${i.insurer_name ? `<dt>التأمين</dt><dd>${esc(i.insurer_name)} <span class="num">${esc(i.member_no || '')}</span></dd>` : ''}</dl></div>
      <table><thead><tr><th>#</th><th>الخدمة</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th></tr></thead><tbody>${i.items.map((it, n) => `<tr><td class="num">${n + 1}</td><td>${esc(it.description)}</td><td class="num">${it.qty}</td><td>${money(it.unit_price)}</td><td>${money(it.line_total)}</td></tr>`).join('')}</tbody></table>
      <table class="totals" style="margin-top:14px"><tbody>
        <tr><td>المجموع</td><td>${money(i.subtotal)}</td></tr>${i.discount ? `<tr><td>الخصم</td><td>${money(i.discount)}</td></tr>` : ''}
        <tr><td>ضريبة القيمة المضافة <span class="num">${i.vat_rate}%</span></td><td>${money(i.vat)}</td></tr>
        <tr class="grand"><td>الإجمالي شامل الضريبة</td><td>${money(i.total)}</td></tr>
        ${i.insurance_share ? `<tr><td>حصة التأمين</td><td>${money(i.insurance_share)}</td></tr><tr><td>حصة المريض</td><td>${money(i.patient_share)}</td></tr>` : ''}
        <tr><td>المدفوع</td><td>${money(i.paid)}</td></tr>${due > 0.005 ? `<tr><td><b>المتبقي</b></td><td><b>${money(due)}</b></td></tr>` : ''}</tbody></table>
    </div>`;
};
window.payInvoice = async (id, amount) => { try { await api(`/invoices/${id}/pay`, { body: { amount, pay_method: 'مدى' } }); toast('تم التحصيل'); route(); } catch (e) { fail(e); } };
window.voidInvoice = async (id) => { if (!confirm('إلغاء الفاتورة نهائياً؟')) return; try { await api(`/invoices/${id}/void`, { method: 'POST' }); toast('تم الإلغاء'); route(); } catch (e) { fail(e); } };

/* ---------- reports ---------- */
routes.reports = async (view) => {
  const from = state.repFrom || todayStr().slice(0, 8) + '01', to = state.repTo || todayStr();
  const r = await api(`/reports?from=${from}&to=${to}`);
  const t = r.totals;
  const st = Object.fromEntries(r.appts.map((a) => [a.status, a.n]));
  const totalAppts = r.appts.reduce((s, a) => s + a.n, 0);
  const tbl = (head, rows) => rows.length ? `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>` : '<div class="empty">لا توجد بيانات</div>';
  view.innerHTML = `<div class="head"><h1>التقارير</h1><div class="row no-print"><span class="small muted">من</span><input type="date" id="from" value="${from}" style="width:160px"><span class="small muted">إلى</span><input type="date" id="to" value="${to}" style="width:160px"><button class="btn" onclick="window.print()">طباعة</button></div></div>
    <div class="grid g4" style="margin-bottom:16px">
      <div class="card kpi"><div class="label">الإيراد شامل الضريبة</div><div class="value">${money(t.total)}</div><div class="sub"><span class="num">${t.invoices}</span> فاتورة</div></div>
      <div class="card kpi"><div class="label">ضريبة القيمة المضافة المستحقة</div><div class="value">${money(t.vat)}</div><div class="sub">للإقرار الضريبي</div></div>
      <div class="card kpi"><div class="label">مستحق على التأمين</div><div class="value">${money(t.insurance)}</div><div class="sub">محصّل من المرضى ${money(t.paid)}</div></div>
      <div class="card kpi"><div class="label">نسبة عدم الحضور</div><div class="value num">${totalAppts ? Math.round(((st.no_show || 0) / totalAppts) * 100) : 0}%</div><div class="sub"><span class="num">${totalAppts}</span> موعد · <span class="num">${st.done || 0}</span> مكتمل</div></div></div>
    <div class="grid g2">
      <div class="card"><h2>أداء الأطباء</h2>${tbl(['الطبيب', 'الزيارات', 'الإيراد'], r.byDoctor.map((d) => `<tr><td>${esc(d.doctor)}</td><td class="num">${d.visits}</td><td>${money(d.revenue)}</td></tr>`))}</div>
      <div class="card"><h2>الخدمات الأكثر طلباً</h2>${tbl(['الخدمة', 'العدد', 'الإيراد'], r.byService.map((d) => `<tr><td>${esc(d.service)}</td><td class="num">${d.qty}</td><td>${money(d.revenue)}</td></tr>`))}</div>
      <div class="card"><h2>حسب جهة الدفع</h2>${tbl(['الجهة', 'الفواتير', 'على التأمين', 'على المريض'], r.byInsurer.map((d) => `<tr><td>${esc(d.insurer)}</td><td class="num">${d.n}</td><td>${money(d.insurance)}</td><td>${money(d.patient)}</td></tr>`))}</div>
    </div>`;
  $('#from').onchange = (e) => { state.repFrom = e.target.value; route(); }; $('#to').onchange = (e) => { state.repTo = e.target.value; route(); };
};

/* ---------- settings ---------- */
routes.settings = async (view, tab = 'clinic') => {
  state.cache = {};
  const L = await lookups();
  const c = state.clinic;
  const v = (k) => esc(c[k] ?? '');
  const tabs = [['clinic', 'بيانات العيادة'], ['users', 'المستخدمون'], ['services', 'الخدمات والأسعار'], ['insurers', 'شركات التأمين']];
  let body = '';
  if (tab === 'clinic') body = `<form id="cf" class="card"><div class="grid g2" style="gap:10px">
      <div class="field"><label>اسم العيادة (عربي)</label><input name="name" value="${v('name')}" required></div><div class="field"><label>اسم العيادة (إنجليزي)</label><input name="name_en" value="${v('name_en')}" dir="ltr"></div>
      <div class="field"><label>الرقم الضريبي (15 رقماً)</label><input name="vat_number" value="${v('vat_number')}" dir="ltr" maxlength="15"></div><div class="field"><label>السجل التجاري</label><input name="cr_number" value="${v('cr_number')}" dir="ltr"></div>
      <div class="field"><label>رقم ترخيص وزارة الصحة</label><input name="license_number" value="${v('license_number')}" dir="ltr"></div><div class="field"><label>الهاتف</label><input name="phone" value="${v('phone')}" dir="ltr"></div>
      <div class="field"><label>المدينة</label><input name="city" value="${v('city')}"></div><div class="field"><label>العنوان</label><input name="address" value="${v('address')}"></div>
      <div class="field"><label>بداية الدوام</label><input type="time" name="open_time" value="${v('open_time')}"></div><div class="field"><label>نهاية الدوام</label><input type="time" name="close_time" value="${v('close_time')}"></div>
      <div class="field"><label>مدة الموعد (دقيقة)</label><input type="number" name="slot_min" min="5" value="${v('slot_min')}"></div><div class="field"><label>نسبة الضريبة %</label><input type="number" name="vat_rate" min="0" step="0.01" value="${v('vat_rate')}"></div></div>
      <label class="row" style="color:var(--ink)"><input type="checkbox" name="zero_vat_citizens" ${c.zero_vat_citizens ? 'checked' : ''} style="width:auto"> ضريبة صفرية للمواطنين السعوديين (تتحملها الدولة)</label>
      <label class="row" style="color:var(--ink)"><input type="checkbox" name="online_booking" ${c.online_booking ? 'checked' : ''} style="width:auto"> تفعيل الحجز الإلكتروني للمرضى</label>
      <div class="modal-foot"><button class="btn primary">حفظ</button></div></form>`;
  if (tab === 'users') body = `<div class="card"><div class="head" style="margin-bottom:6px"><h2 style="margin:0">المستخدمون</h2><button class="btn primary sm" onclick="userForm()">+ مستخدم</button></div><table><thead><tr><th>الاسم</th><th>البريد</th><th>الدور</th><th>التخصص</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${L.users.map((u) => `<tr><td>${esc(u.name)}</td><td dir="ltr" style="text-align:end">${esc(u.email)}</td><td>${ROLES[u.role]}</td><td>${esc(u.specialty || '')}</td><td>${u.active ? '<span class="badge b-ok">فعّال</span>' : '<span class="badge b-bad">موقوف</span>'}</td><td>${u.id !== state.me.id ? `<button class="btn sm" onclick="toggleUser(${u.id},${u.active ? 0 : 1})">${u.active ? 'إيقاف' : 'تفعيل'}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  if (tab === 'services') body = `<div class="card"><div class="head" style="margin-bottom:6px"><h2 style="margin:0">الخدمات والأسعار</h2><button class="btn primary sm" onclick="simpleForm('services')">+ خدمة</button></div><table><thead><tr><th>الخدمة</th><th>الرمز</th><th>السعر</th><th>المدة</th><th></th></tr></thead><tbody>
      ${L.services.map((s) => `<tr><td>${esc(s.name)} ${s.active ? '' : '<span class="badge b-bad">موقوفة</span>'}</td><td class="num">${esc(s.code || '')}</td><td>${money(s.price)}</td><td class="num">${s.duration_min} د</td><td><button class="btn sm" onclick="simpleForm('services',${s.id})">تعديل</button></td></tr>`).join('')}</tbody></table></div>`;
  if (tab === 'insurers') body = `<div class="card"><div class="head" style="margin-bottom:6px"><h2 style="margin:0">شركات التأمين</h2><button class="btn primary sm" onclick="simpleForm('insurers')">+ شركة</button></div>${L.insurers.length ? `<table><thead><tr><th>الشركة</th><th>نسبة التغطية</th><th>حد التحمل الأقصى</th><th></th></tr></thead><tbody>
      ${L.insurers.map((s) => `<tr><td>${esc(s.name)}</td><td class="num">${s.coverage_pct}%</td><td>${s.max_copay != null ? money(s.max_copay) : '<span class="muted">بدون حد</span>'}</td><td><button class="btn sm" onclick="simpleForm('insurers',${s.id})">تعديل</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">لم تُضف شركات تأمين بعد</div>'}</div>`;
  view.innerHTML = `<div class="head"><h1>الإعدادات</h1></div><div class="tabs">${tabs.map((t) => `<a href="#/settings/${t[0]}" class="${t[0] === tab ? 'active' : ''}">${t[1]}</a>`).join('')}</div>${body}`;
  if (tab === 'clinic') $('#cf').onsubmit = async (e) => { e.preventDefault(); try { state.clinic = await api('/clinic', { method: 'PUT', body: formData(e.target) }); toast('تم الحفظ'); shell(); route(); } catch (err) { fail(err); } };
};
window.toggleUser = async (id, active) => { try { await api('/users/' + id, { method: 'PUT', body: { active } }); route(); } catch (e) { fail(e); } };
window.userForm = () => {
  modal(`<h2>مستخدم جديد</h2><form id="uf"><div class="grid g2" style="gap:10px">
    <div class="field"><label>الاسم</label><input name="name" required></div><div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" required dir="ltr"></div>
    <div class="field"><label>الدور</label><select name="role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${k === 'doctor' ? 'selected' : ''}>${v}</option>`).join('')}</select></div><div class="field"><label>التخصص (للأطباء)</label><input name="specialty"></div>
    <div class="field"><label>كلمة المرور</label><input name="password" type="password" minlength="8" required dir="ltr"></div></div>
    <div class="modal-foot"><button class="btn primary">إضافة</button><button type="button" class="btn" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#uf').onsubmit = async (e) => { e.preventDefault(); try { await api('/users', { body: formData(e.target) }); closeModal(); toast('تمت الإضافة'); route(); } catch (err) { fail(err); } };
};
window.simpleForm = (kind, id) => {
  const cur = id ? state.cache[kind].find((x) => x.id === id) : {};
  const v = (k) => esc(cur[k] ?? '');
  const fields = kind === 'services'
    ? `<div class="field"><label>اسم الخدمة</label><input name="name" value="${v('name')}" required></div><div class="field"><label>الرمز</label><input name="code" value="${v('code')}" dir="ltr"></div><div class="field"><label>السعر (ر.س)</label><input name="price" type="number" min="0" step="0.01" value="${v('price')}" required></div><div class="field"><label>المدة (دقيقة)</label><input name="duration_min" type="number" min="5" value="${esc(cur.duration_min ?? 20)}"></div>${id ? `<label class="row" style="color:var(--ink)"><input type="checkbox" name="active" ${cur.active ? 'checked' : ''} style="width:auto"> فعّالة</label>` : ''}`
    : `<div class="field"><label>اسم الشركة</label><input name="name" value="${v('name')}" required></div><div class="field"><label>نسبة التغطية %</label><input name="coverage_pct" type="number" min="0" max="100" value="${esc(cur.coverage_pct ?? 80)}"></div><div class="field"><label>حد التحمل الأقصى على المريض (ر.س، اختياري)</label><input name="max_copay" type="number" min="0" value="${v('max_copay')}"></div>`;
  modal(`<h2>${id ? 'تعديل' : 'إضافة'}</h2><form id="sf"><div class="grid g2" style="gap:10px">${fields}</div><div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#sf').onsubmit = async (e) => { e.preventDefault(); try { await api(`/${kind}${id ? '/' + id : ''}`, { method: id ? 'PUT' : 'POST', body: formData(e.target) }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};

window.state = state; window.closeModal = closeModal;
window.addEventListener('hashchange', route);
boot();
