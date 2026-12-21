/* واجهة البرنامج: صفحة واحدة، ثلاث واجهات حسب الدور (مالك، مدرب، متدرب) */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const state = { me: null, gym: null, today: null };
const WEEK = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
const ROLE = { owner: 'المالك', coach: 'مدرب', member: 'متدرب' };

async function api(path, method = 'GET', body) {
  const res = await fetch('/api' + path, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.me) { state.me = null; render(); }
  if (!res.ok) throw new Error(data.error || 'حدث خطأ');
  return data;
}
const money = (n) => `<span class="num">${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}</span> ${esc(state.gym?.currency || '')}`;
const dateAr = (d) => d ? `<span class="num">${esc(d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4))}</span>` : '—';
const todayName = () => WEEK[(new Date(state.today + 'T00:00:00Z').getUTCDay() + 1) % 7];
const avatar = (name) => `<span class="avatar">${esc(String(name || '?').trim()[0] || '?')}</span>`;

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2600);
}
function subTag(s) {
  if (!s) return '<span class="tag bad">بدون اشتراك</span>';
  if (!s.started) return '<span class="tag gray">يبدأ قريباً</span>';
  if (s.days_left <= 7) return `<span class="tag warn">باقي <span class="num">${s.days_left}</span> يوم</span>`;
  return `<span class="tag ok">ساري · <span class="num">${s.days_left}</span> يوم</span>`;
}

/* نافذة نموذج عامة: fields = [{name,label,type,value,options,required,placeholder}] */
function form(title, fields, onSubmit, opts = {}) {
  const m = $('#modal');
  m.innerHTML = `<form class="sheet"><h2>${esc(title)}</h2><div class="err" hidden></div>
    ${fields.map((f) => {
      if (f.html) return f.html;
      const a = `name="${f.name}" ${f.required ? 'required' : ''} placeholder="${esc(f.placeholder || '')}"`;
      let input;
      if (f.type === 'select') input = `<select ${a}>${f.options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(f.value ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      else if (f.type === 'textarea') input = `<textarea ${a}>${esc(f.value || '')}</textarea>`;
      else input = `<input ${a} type="${f.type || 'text'}" value="${esc(f.value ?? '')}" ${f.step ? `step="${f.step}"` : ''} ${f.ltr ? 'dir="ltr" style="text-align:right"' : ''} ${f.type === 'password' ? 'autocomplete="new-password"' : ''}>`;
      return `<label>${esc(f.label)}${input}</label>`;
    }).join('')}
    <div class="actions"><button class="btn">${esc(opts.ok || 'حفظ')}</button><button type="button" class="btn line" data-x>إلغاء</button></div></form>`;
  m.hidden = false;
  const f = $('form', m), close = () => { m.hidden = true; m.innerHTML = ''; };
  $('[data-x]', m).onclick = close;
  m.onclick = (e) => { if (e.target === m) close(); };
  opts.setup?.(f);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('.actions .btn', f); btn.disabled = true;
    try { await onSubmit(Object.fromEntries(new FormData(f)), f); close(); route(); }
    catch (err) { const el = $('.err', f); el.textContent = err.message; el.hidden = false; btn.disabled = false; }
  };
  f.querySelector('input,select,textarea')?.focus();
}
async function act(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); route(); return r; } catch (e) { toast(e.message); }
}

/* ---------- الدخول ---------- */
function loginView(mode = 'login') {
  const reg = mode === 'register';
  $('#app').innerHTML = `<div class="login">
    <div class="pitch">
      <div class="logo"><img class="logo-mark" src="icons/icon-192.png" alt=""> برنامج الصالات الرياضية</div>
      <h1>صالتك كلها في مكان واحد</h1>
      <ul><li>المالك يتابع الأعضاء والاشتراكات والدخل والحضور</li>
      <li>المدرب يكتب برنامج التمرين والأكل لكل متدرب ويتابع تقدمه</li>
      <li>المتدرب يشوف اشتراكه وبرنامجه ويسجل حضوره من جواله</li></ul>
    </div>
    <div class="box"><form class="card" id="lf">
      <h2 style="margin-bottom:14px">${reg ? 'سجّل صالتك' : 'تسجيل الدخول'}</h2>
      <div class="err" hidden></div>
      ${reg ? `<label>اسم الصالة<input name="gym_name" required></label>
        <div class="two"><label>اسمك<input name="name" required></label><label>المدينة<input name="city"></label></div>` : ''}
      <label>رقم الجوال<input name="phone" required inputmode="tel" dir="ltr" style="text-align:right" autocomplete="username"></label>
      <label>كلمة السر<input name="password" type="password" required minlength="6" autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
      <button class="btn big">${reg ? 'إنشاء حساب الصالة' : 'دخول'}</button>
      <p class="small muted" style="text-align:center;margin:14px 0 0">${reg ? 'عندك حساب؟' : 'صاحب صالة جديد؟'}
        <button type="button" class="link" id="swap">${reg ? 'سجّل الدخول' : 'سجّل صالتك'}</button></p>
      ${reg ? '' : `<div class="demo">جرّب الصالة التجريبية (كلمة السر <span class="num">123456</span>):<br>
        <button type="button" data-d="0500000001">مالك</button><button type="button" data-d="0500000002">مدرب</button><button type="button" data-d="0500000010">متدرب</button></div>`}
    </form></div></div>`;
  const f = $('#lf');
  $('#swap').onclick = () => loginView(reg ? 'login' : 'register');
  f.querySelectorAll('[data-d]').forEach((b) => { b.onclick = () => { f.phone.value = b.dataset.d; f.password.value = '123456'; f.requestSubmit(); }; });
  f.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(reg ? '/register-gym' : '/login', 'POST', Object.fromEntries(new FormData(f)));
      location.hash = '#/'; await boot();
    } catch (err) { const el = $('.err', f); el.textContent = err.message; el.hidden = false; }
  };
}

/* ---------- الهيكل ---------- */
const NAV = {
  owner: [['', '📊', 'الرئيسية'], ['members', '👥', 'الأعضاء'], ['attendance', '✅', 'الحضور'], ['coaches', '🏅', 'المدربين'], ['classes', '📅', 'الحصص'], ['money', '💳', 'المالية']],
  coach: [['', '👥', 'متدربيني'], ['classes', '📅', 'الحصص'], ['account', '⚙️', 'حسابي']],
  member: [['', '🏠', 'الرئيسية'], ['workouts', '🏋', 'برنامجي'], ['diet', '🥗', 'الأكل'], ['progress', '📈', 'تقدمي'], ['classes', '📅', 'الحصص']],
};
function shell(page, html) {
  const u = state.me;
  $('#app').innerHTML = `<div class="shell">
    <aside class="side">
      <div class="logo"><img class="logo-mark" src="icons/icon-192.png" alt=""><span>${esc(state.gym.name)}</span></div>
      <nav>${NAV[u.role].map(([p, ic, l]) => `<a href="#/${p}" class="${p === page ? 'on' : ''}"><span class="ic">${ic}</span><span>${l}</span></a>`).join('')}</nav>
      <div class="who"><b>${esc(u.name)}</b>${ROLE[u.role]}<br><button data-pw>كلمة السر</button> <button data-out>خروج</button></div>
    </aside>
    <main class="main">${html}</main></div>`;
  document.querySelectorAll('[data-out]').forEach((b) => { b.onclick = async () => { await api('/logout', 'POST'); state.me = null; render(); }; });
  document.querySelectorAll('[data-pw]').forEach((b) => { b.onclick = passwordForm; });
}
const head = (title, sub, actions = '') => `<div class="head"><div><h1>${esc(title)}</h1>${sub ? `<p class="muted small">${sub}</p>` : ''}</div>
  <div style="display:flex;gap:8px;flex-wrap:wrap">${actions}<button class="btn line sm mobile-out" data-out>خروج</button></div></div>`;
function passwordForm() {
  form('تغيير كلمة السر', [
    { name: 'current', label: 'كلمة السر الحالية', type: 'password', required: true },
    { name: 'next', label: 'كلمة السر الجديدة', type: 'password', required: true },
  ], async (d) => { await api('/me/password', 'PUT', d); toast('تم تغيير كلمة السر'); });
}

/* ---------- المالك ---------- */
async function ownerHome() {
  const d = await api('/owner/dashboard');
  const max = Math.max(1, ...d.months.map((m) => m.total)), wmax = Math.max(1, ...d.week.map((w) => w.count));
  const people = (rows, empty, tag) => rows.length ? `<div class="list">${rows.map((r) => `<div class="row"><a href="#/member/${r.id}" class="person">${avatar(r.name)}<span><b>${esc(r.name)}</b><br><span class="small muted num">${esc(r.phone)}</span></span></a>
    <span class="tag ${tag}">${r.end_date ? dateAr(r.end_date) : 'بدون اشتراك'}</span></div>`).join('')}</div>` : `<div class="empty">${empty}</div>`;
  shell('', `${head('أهلاً ' + state.me.name.split(' ')[0], todayName() + ' ' + dateAr(state.today), '<button class="btn" id="add">+ عضو جديد</button>')}
    <div class="grid g4">
      <div class="card stat"><div class="k">أعضاء باشتراك ساري</div><div class="v num">${d.active}</div><div class="small muted">من <span class="num">${d.members}</span> عضو</div></div>
      <div class="card stat"><div class="k">حضور اليوم</div><div class="v num">${d.checkins_today}</div><div class="small muted"><span class="num">${d.coaches}</span> مدرب</div></div>
      <div class="card stat"><div class="k">دخل هذا الشهر</div><div class="v">${money(d.revenue_month)}</div></div>
      <div class="card stat"><div class="k">مبالغ لم تُحصّل</div><div class="v" style="color:${d.due_total ? 'var(--warn)' : 'inherit'}">${money(d.due_total)}</div></div>
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><h2>الدخل آخر 6 شهور</h2><div class="bars">${d.months.map((m) => `<div><b class="num">${Math.round(m.total).toLocaleString('en-US')}</b><i style="height:${Math.round(m.total / max * 100)}%"></i><span class="num">${m.month.slice(5)}/${m.month.slice(2, 4)}</span></div>`).join('')}</div></div>
      <div class="card"><h2>الحضور آخر 7 أيام</h2><div class="bars">${d.week.map((w) => `<div><b class="num">${w.count}</b><i style="height:${Math.round(w.count / wmax * 100)}%"></i><span class="num">${w.day.slice(8)}/${w.day.slice(5, 7)}</span></div>`).join('')}</div></div>
      <div class="card"><h2 style="margin-bottom:12px">اشتراكات تنتهي خلال أسبوع</h2>${people(d.expiring, 'لا يوجد اشتراكات تنتهي قريباً', 'warn')}</div>
      <div class="card"><h2 style="margin-bottom:12px">اشتراكات منتهية تحتاج تجديد</h2>${people(d.expired, 'كل الأعضاء اشتراكهم ساري', 'bad')}</div>
    </div>`);
  $('#add').onclick = () => memberForm();
}

async function memberForm(m) {
  const coaches = await api('/coaches');
  form(m ? 'تعديل بيانات العضو' : 'عضو جديد', [
    { name: 'name', label: 'الاسم', value: m?.name, required: true },
    { name: 'phone', label: 'رقم الجوال (يدخل به التطبيق)', value: m?.phone, required: true, ltr: true },
    { name: 'password', label: m ? 'كلمة سر جديدة (اتركها فارغة لعدم التغيير)' : 'كلمة السر', type: 'password', required: !m },
    { name: 'coach_id', label: 'المدرب', type: 'select', value: m?.coach_id ?? '', options: [['', 'بدون مدرب'], ...coaches.map((c) => [c.id, c.name])] },
    { name: 'gender', label: 'النوع', type: 'select', value: m?.gender ?? '', options: [['', '—'], ['ذكر', 'ذكر'], ['أنثى', 'أنثى']] },
    { name: 'goal', label: 'الهدف', value: m?.goal, placeholder: 'مثال: تخسيس 5 كيلو' },
  ], async (d) => {
    if (m && !d.password) delete d.password;
    if (m) await api('/members/' + m.id, 'PUT', d);
    else { const r = await api('/members', 'POST', d); location.hash = '#/member/' + r.id; }
    toast('تم الحفظ');
  });
}

async function membersPage() {
  const owner = state.me.role === 'owner';
  const list = await api('/members');
  shell(owner ? 'members' : '', `${head(owner ? 'الأعضاء' : 'متدربيني', `<span class="num">${list.length}</span> عضو`,
    `<input class="search" id="q" placeholder="بحث بالاسم أو الجوال">${owner ? '<button class="btn" id="add">+ عضو جديد</button>' : ''}`)}
    <div class="card"><div class="table-wrap"><table><thead><tr><th>العضو</th><th>الاشتراك</th><th class="hide-m">الباقة</th><th class="hide-m">المدرب</th><th class="hide-m">آخر حضور</th>${owner ? '<th></th>' : ''}</tr></thead>
    <tbody id="rows"></tbody></table></div></div>`);
  const draw = (term = '') => {
    const rows = list.filter((m) => !term || m.name.includes(term) || m.phone.includes(term));
    $('#rows').innerHTML = rows.length ? rows.map((m) => `<tr class="click" data-id="${m.id}">
      <td><span class="person">${avatar(m.name)}<span><b>${esc(m.name)}</b><br><span class="small muted num">${esc(m.phone)}</span></span></span></td>
      <td>${subTag(m.subscription)}${m.subscription?.due ? ` <span class="tag warn">عليه ${money(m.subscription.due)}</span>` : ''}</td>
      <td class="hide-m">${esc(m.subscription?.plan_name || '—')}</td><td class="hide-m">${esc(m.coach_name || '—')}</td><td class="hide-m">${dateAr(m.last_checkin)}</td>
      ${owner ? `<td><button class="btn ghost sm" data-in="${m.id}">تسجيل حضور</button></td>` : ''}</tr>`).join('')
      : '<tr><td colspan="6" class="empty">لا يوجد أعضاء</td></tr>';
  };
  draw();
  $('#q').oninput = (e) => draw(e.target.value.trim());
  $('#rows').onclick = (e) => {
    const b = e.target.closest('[data-in]');
    if (b) return act(async () => { const r = await api(`/members/${b.dataset.in}/checkin`, 'POST'); toast(r.already ? 'مسجل حضوره اليوم من قبل' : 'تم تسجيل الحضور'); });
    const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = '#/member/' + tr.dataset.id;
  };
  if (owner) $('#add').onclick = () => memberForm();
}

async function attendancePage() {
  const [rows, members] = await Promise.all([api('/checkins'), api('/members')]);
  shell('attendance', `${head('الحضور', 'حضور اليوم: <span class="num">' + rows.length + '</span>')}
    <div class="grid g2">
      <div class="card"><h2 style="margin-bottom:12px">تسجيل حضور عضو</h2>
        <input class="search" id="q" placeholder="اكتب اسم العضو أو جواله" style="width:100%"><div class="list" id="found" style="margin-top:12px"></div></div>
      <div class="card"><h2 style="margin-bottom:12px">الحاضرون اليوم</h2>${rows.length ? `<div class="list">${rows.map((r) => `<div class="row"><a class="person" href="#/member/${r.member_id}">${avatar(r.name)}<b>${esc(r.name)}</b></a><span class="muted small num">${esc((r.at || '').slice(11, 16))}</span></div>`).join('')}</div>` : '<div class="empty">لم يحضر أحد بعد</div>'}</div>
    </div>`);
  const here = new Set(rows.map((r) => r.member_id));
  $('#q').oninput = (e) => {
    const term = e.target.value.trim();
    const hit = term ? members.filter((m) => m.name.includes(term) || m.phone.includes(term)).slice(0, 8) : [];
    $('#found').innerHTML = hit.map((m) => `<div class="row"><span class="person">${avatar(m.name)}<span><b>${esc(m.name)}</b><br>${subTag(m.subscription)}</span></span>
      ${here.has(m.id) ? '<span class="tag ok">حاضر</span>' : `<button class="btn sm" data-in="${m.id}">حضور</button>`}</div>`).join('') || (term ? '<div class="empty">لا يوجد عضو بهذا الاسم</div>' : '');
  };
  $('#found').onclick = (e) => { const b = e.target.closest('[data-in]'); if (b) act(() => api(`/members/${b.dataset.in}/checkin`, 'POST'), 'تم تسجيل الحضور'); };
  $('#q').focus();
}

async function coachesPage() {
  const list = await api('/coaches');
  shell('coaches', `${head('المدربين', '', '<button class="btn" id="add">+ مدرب جديد</button>')}
    <div class="grid g3">${list.map((c) => `<div class="card"><div class="row"><span class="person">${avatar(c.name)}<span><b>${esc(c.name)}</b><br><span class="small muted">${esc(c.specialty || 'مدرب')}</span></span></span>
      <button class="btn danger sm" data-del="${c.id}">إيقاف</button></div>
      <p class="small muted" style="margin:12px 0 0"><span class="num">${esc(c.phone)}</span> · <span class="num">${c.members}</span> متدرب</p></div>`).join('') || '<div class="card empty">لم تضف مدربين بعد</div>'}</div>`);
  $('#add').onclick = () => form('مدرب جديد', [
    { name: 'name', label: 'الاسم', required: true }, { name: 'phone', label: 'رقم الجوال (يدخل به التطبيق)', required: true, ltr: true },
    { name: 'password', label: 'كلمة السر', type: 'password', required: true }, { name: 'specialty', label: 'التخصص', placeholder: 'مثال: كمال أجسام' },
  ], (d) => api('/coaches', 'POST', d));
  document.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => confirm('إيقاف حساب المدرب؟ متدربوه سيبقون بدون مدرب.') && act(() => api('/coaches/' + b.dataset.del, 'DELETE'), 'تم الإيقاف'); });
}

async function moneyPage() {
  const [plans, pays] = await Promise.all([api('/plans'), api('/payments')]);
  shell('money', `${head('المالية', 'الباقات والمدفوعات', '<button class="btn" id="add">+ باقة جديدة</button>')}
    <div class="grid g3">${plans.map((p) => `<div class="card"><div class="row"><h2>${esc(p.name)}</h2><button class="btn danger sm" data-del="${p.id}">حذف</button></div>
      <div class="stat"><div class="v">${money(p.price)}</div><div class="k"><span class="num">${p.days}</span> يوم</div></div></div>`).join('')}</div>
    <div class="card" style="margin-top:16px"><h2 style="margin-bottom:8px">آخر المدفوعات</h2><div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>العضو</th><th>الباقة</th><th>الطريقة</th><th>المبلغ</th></tr></thead><tbody>
    ${pays.map((p) => `<tr><td>${dateAr(p.paid_on)}</td><td>${esc(p.member_name)}</td><td>${esc(p.plan_name || p.note || '—')}</td><td>${esc(p.method)}</td><td><b>${money(p.amount)}</b></td></tr>`).join('') || '<tr><td colspan="5" class="empty">لا يوجد مدفوعات</td></tr>'}</tbody></table></div></div>`);
  $('#add').onclick = () => form('باقة جديدة', [
    { name: 'name', label: 'اسم الباقة', required: true, placeholder: 'مثال: 6 شهور' },
    { name: 'days', label: 'المدة بالأيام', type: 'number', required: true }, { name: 'price', label: 'السعر', type: 'number', step: 'any', required: true },
  ], (d) => api('/plans', 'POST', d));
  document.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => confirm('حذف الباقة؟ الاشتراكات الحالية لا تتأثر.') && act(() => api('/plans/' + b.dataset.del, 'DELETE')); });
}

/* ---------- الحصص (للجميع) ---------- */
async function classesPage() {
  const u = state.me, list = await api('/classes');
  const coaches = u.role === 'owner' ? await api('/coaches') : [];
  const byDay = WEEK.map((d) => [d, list.filter((c) => c.day === d)]).filter(([, l]) => l.length);
  shell('classes', `${head('الحصص الجماعية', 'جدول الأسبوع', u.role !== 'member' ? '<button class="btn" id="add">+ حصة جديدة</button>' : '')}
    ${byDay.map(([d, l]) => `<div class="card"><h2 style="margin-bottom:10px">${d}${d === todayName() ? ' <span class="tag">اليوم</span>' : ''}</h2><div class="list">${l.map((c) => {
      const full = c.booked >= c.capacity, can = u.role === 'owner' || (u.role === 'coach' && c.coach_id === u.id);
      return `<div class="row"><div><b>${esc(c.title)}</b> <span class="tag gray num">${esc(c.time)}</span><br><span class="small muted">${esc(c.coach_name || 'بدون مدرب')} · <span class="num">${c.booked}/${c.capacity}</span> حاجز</span></div>
        ${u.role === 'member' ? `<button class="btn sm ${c.mine ? 'danger' : full ? 'line' : ''}" data-book="${c.id}" ${!c.mine && full ? 'disabled' : ''}>${c.mine ? 'إلغاء الحجز' : full ? 'مكتملة' : 'احجز'}</button>` : can ? `<button class="btn danger sm" data-del="${c.id}">حذف</button>` : ''}</div>`;
    }).join('')}</div></div>`).join('') || '<div class="card empty">لا يوجد حصص في الجدول</div>'}`);
  if ($('#add')) $('#add').onclick = () => form('حصة جديدة', [
    { name: 'title', label: 'اسم الحصة', required: true, placeholder: 'مثال: كروس فت' },
    { name: 'day', label: 'اليوم', type: 'select', options: WEEK.map((d) => [d, d]) },
    { name: 'time', label: 'الوقت', type: 'time', required: true, value: '18:00' },
    { name: 'capacity', label: 'أقصى عدد', type: 'number', value: 15, required: true },
    ...(u.role === 'owner' ? [{ name: 'coach_id', label: 'المدرب', type: 'select', options: [['', 'بدون مدرب'], ...coaches.map((c) => [c.id, c.name])] }] : []),
  ], (d) => api('/classes', 'POST', d));
  document.querySelectorAll('[data-book]').forEach((b) => { b.onclick = () => act(async () => { const r = await api(`/classes/${b.dataset.book}/book`, 'POST'); toast(r.booked ? 'تم الحجز' : 'تم إلغاء الحجز'); }); });
  document.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => confirm('حذف الحصة؟') && act(() => api('/classes/' + b.dataset.del, 'DELETE')); });
}

/* ---------- أجزاء مشتركة لملف العضو ---------- */
function weightChart(rows) {
  const pts = rows.filter((r) => r.weight != null);
  if (pts.length < 2) return '<div class="empty">سجّل الوزن مرتين على الأقل ليظهر الرسم</div>';
  const W = 600, H = 170, P = 26, vs = pts.map((p) => p.weight), lo = Math.min(...vs) - 1, hi = Math.max(...vs) + 1;
  const x = (i) => P + i * (W - 2 * P) / (pts.length - 1), y = (v) => H - P - (v - lo) / (hi - lo) * (H - 2 * P);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.weight).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;direction:ltr" role="img" aria-label="رسم الوزن">
    <path d="${line} L${x(pts.length - 1)},${H - P} L${x(0)},${H - P} Z" fill="#0f766e" opacity=".08"/>
    <path d="${line}" fill="none" stroke="#0f766e" stroke-width="2.5" stroke-linejoin="round"/>
    ${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.weight)}" r="4" fill="#fff" stroke="#0f766e" stroke-width="2"/>
      <text x="${x(i)}" y="${y(p.weight) - 10}" text-anchor="middle" font-size="12" fill="#16211f">${p.weight}</text>
      <text x="${x(i)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="#6b7a77">${p.day.slice(8)}/${p.day.slice(5, 7)}</text>`).join('')}</svg>`;
}
function weightDelta(rows) {
  const pts = rows.filter((r) => r.weight != null);
  if (pts.length < 2) return '';
  const d = Math.round((pts.at(-1).weight - pts[0].weight) * 10) / 10;
  return d === 0 ? '<span class="tag gray">ثابت</span>' : `<span class="tag"><span class="num">${d > 0 ? '+' : ''}${d}</span> كجم منذ البداية</span>`;
}
function workoutCard(w, mode) {
  return `<div class="card"><div class="row"><div><h2>${esc(w.title)}</h2><span class="small muted">${esc(w.day || '')}</span></div>
    <div style="display:flex;gap:6px">${mode === 'edit' ? `<button class="btn ghost sm" data-edit="${w.id}">تعديل</button><button class="btn danger sm" data-delw="${w.id}">حذف</button>`
      : `<button class="btn sm ${w.done_today ? 'ghost' : ''}" data-done="${w.id}">${w.done_today ? '✓ خلّصته اليوم' : 'خلّصت التمرين'}</button>`}</div></div>
    <div style="margin-top:8px">${w.exercises.map((e) => `<div class="ex"><b>${esc(e.name)}</b><span class="num">${esc(e.sets)} × ${esc(e.reps)}</span>${e.weight ? `<span class="small muted" style="grid-column:1/-1">${esc(e.weight)}</span>` : ''}</div>`).join('') || '<div class="muted small">لا يوجد تمارين</div>'}</div></div>`;
}
function workoutForm(memberId, w) {
  const row = (e = {}) => `<div class="exrow"><input placeholder="التمرين" data-k="name" value="${esc(e.name || '')}"><input placeholder="جولات" data-k="sets" value="${esc(e.sets || '')}"><input placeholder="عدّات" data-k="reps" value="${esc(e.reps || '')}"><input placeholder="الوزن" data-k="weight" value="${esc(e.weight || '')}"><button type="button" data-rm>×</button></div>`;
  form(w ? 'تعديل التمرين' : 'تمرين جديد', [
    { name: 'title', label: 'اسم التمرين', value: w?.title, required: true, placeholder: 'مثال: صدر وترايسبس' },
    { name: 'day', label: 'اليوم', type: 'select', value: w?.day ?? '', options: [['', 'أي يوم'], ...WEEK.map((d) => [d, d])] },
    { html: `<div class="small muted" style="margin-bottom:6px">التمارين</div><div id="exs">${(w?.exercises?.length ? w.exercises : [{}, {}, {}]).map(row).join('')}</div><button type="button" class="btn ghost sm" id="addex" style="margin-bottom:14px">+ تمرين</button>` },
  ], (d, f) => {
    d.exercises = [...f.querySelectorAll('.exrow')].map((r) => Object.fromEntries([...r.querySelectorAll('input')].map((i) => [i.dataset.k, i.value])));
    return w ? api('/workouts/' + w.id, 'PUT', d) : api(`/members/${memberId}/workouts`, 'POST', d);
  }, { setup: (f) => {
    $('#addex', f).onclick = () => $('#exs', f).insertAdjacentHTML('beforeend', row());
    $('#exs', f).onclick = (e) => { if (e.target.matches('[data-rm]')) e.target.parentElement.remove(); };
  } });
}
const progressForm = (memberId) => form('تسجيل قياس جديد', [
  { name: 'weight', label: 'الوزن (كجم)', type: 'number', step: '0.1' }, { name: 'body_fat', label: 'نسبة الدهون % (اختياري)', type: 'number', step: '0.1' },
  { name: 'note', label: 'ملاحظة', placeholder: 'اختياري' },
], (d) => api(`/members/${memberId}/progress`, 'POST', d));
const progressTable = (rows) => rows.length ? `<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>الوزن</th><th>الدهون</th><th>ملاحظة</th></tr></thead><tbody>${[...rows].reverse().map((p) => `<tr><td>${dateAr(p.day)}</td><td class="num">${p.weight ?? '—'}</td><td class="num">${p.body_fat != null ? p.body_fat + '%' : '—'}</td><td>${esc(p.note || '')}</td></tr>`).join('')}</tbody></table></div>` : '';

/* ---------- ملف العضو (المالك والمدرب) ---------- */
let memberTab = 'info';
async function memberPage(id) {
  const owner = state.me.role === 'owner';
  const d = await api('/members/' + id), m = d.member, s = d.subscription;
  const tabs = [['info', 'الاشتراك'], ['workouts', 'التمارين'], ['diet', 'الأكل'], ['progress', 'التقدم']];
  let body = '';
  if (memberTab === 'info') {
    body = `<div class="grid g2"><div class="card"><div class="row"><h2>الاشتراك الحالي</h2>${subTag(s)}</div>
      ${s ? `<p style="margin:12px 0 4px"><b>${esc(s.plan_name)}</b> · من ${dateAr(s.start_date)} إلى ${dateAr(s.end_date)}</p>
        <p class="muted small" style="margin:0 0 12px">السعر ${money(s.price)} · المدفوع ${money(s.paid)}${s.due ? ` · <b style="color:var(--warn)">الباقي ${money(s.due)}</b>` : ''}</p>` : '<p class="muted">لا يوجد اشتراك ساري.</p>'}
      ${owner ? `<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="renew">${s ? 'تجديد الاشتراك' : 'اشتراك جديد'}</button>${s?.due ? '<button class="btn ghost" id="pay">تحصيل الباقي</button>' : ''}<button class="btn line" id="in">تسجيل حضور</button></div>` : ''}</div>
      <div class="card"><h2 style="margin-bottom:10px">بيانات العضو</h2><div class="list">
        <div class="row"><span class="muted">الجوال</span><span class="num">${esc(m.phone)}</span></div>
        <div class="row"><span class="muted">المدرب</span><span>${esc(d.coach?.name || 'بدون مدرب')}</span></div>
        <div class="row"><span class="muted">الهدف</span><span>${esc(m.goal || '—')}</span></div>
        <div class="row"><span class="muted">حضور هذا الشهر</span><span class="num">${d.checkins_month}</span></div>
        <div class="row"><span class="muted">تمارين خلّصها آخر 7 أيام</span><span class="num">${d.workouts_done_week}</span></div></div></div></div>
      ${owner && d.subscriptions.length ? `<div class="card"><h2 style="margin-bottom:8px">سجل الاشتراكات</h2><div class="table-wrap"><table><thead><tr><th>الباقة</th><th>من</th><th>إلى</th><th>السعر</th><th>المدفوع</th></tr></thead><tbody>${d.subscriptions.map((x) => `<tr><td>${esc(x.plan_name)}</td><td>${dateAr(x.start_date)}</td><td>${dateAr(x.end_date)}</td><td>${money(x.price)}</td><td>${money(x.paid)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
  } else if (memberTab === 'workouts') {
    body = `<div class="row" style="margin-bottom:12px"><span class="muted small">برنامج التمرين الأسبوعي</span><button class="btn" id="addw">+ تمرين</button></div>
      <div class="grid g2">${d.workouts.map((w) => workoutCard(w, 'edit')).join('')}</div>${d.workouts.length ? '' : '<div class="card empty">لم يُكتب برنامج تمرين بعد</div>'}`;
  } else if (memberTab === 'diet') {
    body = `<div class="card"><div class="row" style="margin-bottom:10px"><h2>النظام الغذائي</h2><button class="btn" id="diet">${d.diet ? 'تعديل' : 'كتابة النظام'}</button></div>
      ${d.diet ? `<pre class="pre">${esc(d.diet)}</pre>` : '<div class="empty">لم يُكتب نظام غذائي بعد</div>'}</div>`;
  } else {
    body = `<div class="card"><div class="row"><h2>الوزن ${weightDelta(d.progress)}</h2><button class="btn" id="addp">+ قياس</button></div>${weightChart(d.progress)}</div>
      ${d.progress.length ? `<div class="card">${progressTable(d.progress)}</div>` : ''}`;
  }
  shell(owner ? 'members' : '', `${head(m.name, `<a href="#/${owner ? 'members' : ''}">→ رجوع للقائمة</a>`, owner ? '<button class="btn line" id="edit">تعديل</button><button class="btn danger" id="del">إيقاف العضو</button>' : '')}
    <div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${k === memberTab ? 'on' : ''}">${l}</button>`).join('')}</div><div class="stack">${body}</div>`);
  document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { memberTab = b.dataset.tab; route(); }; });
  const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
  on('#edit', () => memberForm(m));
  on('#del', () => confirm('إيقاف حساب العضو؟ سجله المالي يبقى محفوظاً.') && act(async () => { await api('/members/' + id, 'DELETE'); location.hash = '#/members'; }, 'تم الإيقاف'));
  on('#in', () => act(async () => { const r = await api(`/members/${id}/checkin`, 'POST'); toast(r.already ? 'مسجل حضوره اليوم من قبل' : 'تم تسجيل الحضور'); }));
  on('#renew', async () => {
    const plans = await api('/plans');
    if (!plans.length) return toast('أضف باقة أولاً من صفحة المالية');
    form(s ? 'تجديد الاشتراك' : 'اشتراك جديد', [
      { name: 'plan_id', label: 'الباقة', type: 'select', options: plans.map((p) => [p.id, `${p.name} · ${p.price} ${state.gym.currency}`]) },
      { name: 'paid', label: 'المبلغ المدفوع الآن (اتركه فارغاً إذا دفع كامل السعر)', type: 'number', step: 'any' },
      { name: 'method', label: 'طريقة الدفع', type: 'select', options: [['نقدي', 'نقدي'], ['شبكة', 'شبكة'], ['تحويل', 'تحويل بنكي']] },
    ], async (v) => { const r = await api(`/members/${id}/subscriptions`, 'POST', v); toast('تم الاشتراك حتى ' + r.end_date.split('-').reverse().join('/')); }, { ok: 'تأكيد الاشتراك' });
  });
  on('#pay', () => form('تحصيل الباقي', [
    { name: 'amount', label: 'المبلغ', type: 'number', step: 'any', value: s.due, required: true },
    { name: 'method', label: 'طريقة الدفع', type: 'select', options: [['نقدي', 'نقدي'], ['شبكة', 'شبكة'], ['تحويل', 'تحويل بنكي']] },
  ], (v) => api(`/subscriptions/${s.id}/payments`, 'POST', v)));
  on('#addw', () => workoutForm(id));
  document.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => workoutForm(id, d.workouts.find((w) => w.id === +b.dataset.edit)); });
  document.querySelectorAll('[data-delw]').forEach((b) => { b.onclick = () => confirm('حذف التمرين؟') && act(() => api('/workouts/' + b.dataset.delw, 'DELETE')); });
  on('#diet', () => form('النظام الغذائي', [{ name: 'diet', label: 'اكتب الوجبات', type: 'textarea', value: d.diet }], (v) => api(`/members/${id}/diet`, 'PUT', v)));
  on('#addp', () => progressForm(id));
}

/* ---------- المدرب ---------- */
async function coachHome() {
  const d = await api('/coach/dashboard');
  const here = d.members.filter((m) => m.here_today).length;
  shell('', `${head('أهلاً كابتن ' + state.me.name.split(' ')[0], todayName() + ' ' + dateAr(state.today))}
    <div class="grid g3">
      <div class="card stat"><div class="k">متدربيني</div><div class="v num">${d.members.length}</div></div>
      <div class="card stat"><div class="k">حاضرون اليوم</div><div class="v num">${here}</div></div>
      <div class="card stat"><div class="k">حصصي في الأسبوع</div><div class="v num">${d.classes.length}</div></div>
    </div>
    <div class="grid g2" style="margin-top:16px">${d.members.map((m) => {
      const diff = m.weight != null && m.weight_start != null ? Math.round((m.weight - m.weight_start) * 10) / 10 : null;
      return `<a class="card" href="#/member/${m.id}" style="margin:0"><div class="row"><span class="person">${avatar(m.name)}<span><b>${esc(m.name)}</b><br><span class="small muted">${esc(m.goal || 'بدون هدف محدد')}</span></span></span>
        ${m.here_today ? '<span class="tag ok">في الصالة</span>' : subTag(m.subscription)}</div>
        <div class="row small muted" style="margin-top:12px"><span>تمارين هذا الأسبوع <b class="num" style="color:var(--ink)">${m.done_week}</b></span>
        <span>الوزن <b class="num" style="color:var(--ink)">${m.weight ?? '—'}</b>${diff ? ` <span class="num">(${diff > 0 ? '+' : ''}${diff})</span>` : ''}</span>
        ${m.workouts ? '' : '<span class="tag warn">بدون برنامج</span>'}</div></a>`;
    }).join('') || '<div class="card empty">لم يُسند لك متدربون بعد</div>'}</div>`);
}

/* ---------- المتدرب ---------- */
async function memberHome(page) {
  const d = await api('/member/home'), s = d.subscription, id = state.me.id;
  let body;
  if (page === 'workouts') {
    body = `${head('برنامجي', d.coach ? 'المدرب: ' + esc(d.coach.name) : '')}<div class="grid g2">${d.workouts.map((w) => workoutCard(w)).join('')}</div>${d.workouts.length ? '' : '<div class="card empty">مدربك لم يكتب البرنامج بعد</div>'}`;
  } else if (page === 'diet') {
    body = `${head('النظام الغذائي', d.coach ? 'من المدرب: ' + esc(d.coach.name) : '')}<div class="card">${d.diet ? `<pre class="pre">${esc(d.diet)}</pre>` : '<div class="empty">لا يوجد نظام غذائي بعد</div>'}</div>`;
  } else if (page === 'progress') {
    body = `${head('تقدمي', '', '<button class="btn" id="addp">+ قياس جديد</button>')}<div class="stack"><div class="card"><h2>الوزن ${weightDelta(d.progress)}</h2>${weightChart(d.progress)}</div>
      <div class="grid g2"><div class="card stat"><div class="k">حضور هذا الشهر</div><div class="v num">${d.checkins_month}</div></div><div class="card stat"><div class="k">تمارين آخر 7 أيام</div><div class="v num">${d.workouts_done_week}</div></div></div>
      ${d.progress.length ? `<div class="card">${progressTable(d.progress)}</div>` : ''}</div>`;
  } else {
    const total = s ? Math.max(1, Math.round((Date.parse(s.end_date) - Date.parse(s.start_date)) / 864e5) + 1) : 1;
    const todayW = d.workouts.filter((w) => w.day === todayName());
    body = `${head('أهلاً ' + state.me.name.split(' ')[0], todayName() + ' ' + dateAr(state.today))}<div class="stack">
      <div class="card hero">${s && s.started ? `<div class="row"><div><div class="muted small">باقي في اشتراكك</div><div class="big-num"><span class="num">${s.days_left}</span> <span style="font-size:18px">يوم</span></div></div>
          <div style="text-align:end"><b>${esc(s.plan_name)}</b><br><span class="muted small">ينتهي ${dateAr(s.end_date)}</span></div></div>
          <div class="meter" style="margin:14px 0 4px"><i style="width:${Math.max(3, Math.min(100, Math.round(s.days_left / total * 100)))}%"></i></div>
          ${s.due ? `<div class="small" style="margin-top:8px">عليك مبلغ ${money(s.due)}</div>` : ''}`
        : `<h2>${s ? 'اشتراكك يبدأ ' + dateAr(s.start_date) : 'لا يوجد اشتراك ساري'}</h2><p class="muted" style="margin:6px 0 0">${s ? '' : 'راجع الاستقبال لتجديد اشتراكك.'}</p>`}</div>
      <button class="btn big ${d.checked_in_today ? 'ghost' : ''}" id="in" ${d.checked_in_today ? 'disabled' : ''}>${d.checked_in_today ? '✓ سجّلت حضورك اليوم' : 'سجّل حضوري الآن'}</button>
      <div class="grid g2" style="grid-template-columns:1fr 1fr"><div class="card stat"><div class="k">حضور هذا الشهر</div><div class="v num">${d.checkins_month}</div></div><div class="card stat"><div class="k">تمارين آخر 7 أيام</div><div class="v num">${d.workouts_done_week}</div></div></div>
      <div><h2 style="margin-bottom:10px">تمرين اليوم</h2>${todayW.map((w) => workoutCard(w)).join('') || `<div class="card empty">لا يوجد تمرين اليوم، يوم راحة 💪 <br><a class="link" href="#/workouts">شوف برنامجك كامل</a></div>`}</div>
      ${d.coach ? `<div class="card row"><span class="person">${avatar(d.coach.name)}<span><span class="small muted">مدربك</span><br><b>${esc(d.coach.name)}</b></span></span><a class="btn ghost sm num" href="tel:${esc(d.coach.phone)}">${esc(d.coach.phone)}</a></div>` : ''}</div>`;
  }
  shell(page, body);
  const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
  on('#in', () => act(() => api('/member/checkin', 'POST'), 'تم تسجيل حضورك، تمرين موفق'));
  on('#addp', () => progressForm(id));
  document.querySelectorAll('[data-done]').forEach((b) => { b.onclick = () => act(async () => { const r = await api(`/workouts/${b.dataset.done}/done`, 'POST'); toast(r.done ? 'عاش يا بطل' : 'تم الإلغاء'); }); });
}

function accountPage() {
  shell('account', `${head('حسابي', ROLE[state.me.role] + ' في ' + esc(state.gym.name))}<div class="card"><div class="list">
    <div class="row"><span class="muted">الاسم</span><b>${esc(state.me.name)}</b></div><div class="row"><span class="muted">الجوال</span><span class="num">${esc(state.me.phone)}</span></div></div>
    <div style="display:flex;gap:8px;margin-top:16px"><button class="btn line" data-pw>تغيير كلمة السر</button><button class="btn danger" data-out>خروج</button></div></div>`);
}

/* ---------- التوجيه ---------- */
function closeModal() { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
async function route() {
  closeModal();
  if (!state.me) return loginView();
  const [, page = '', arg] = location.hash.replace(/^#/, '').split('/');
  const role = state.me.role;
  try {
    if (page === 'classes') return await classesPage();
    if (page === 'account') return accountPage();
    if (role === 'member') return await memberHome(['workouts', 'diet', 'progress'].includes(page) ? page : '');
    if (page === 'member' && arg) return await memberPage(arg);
    if (role === 'coach') return page === 'members' ? await membersPage() : await coachHome();
    if (page === 'members') return await membersPage();
    if (page === 'attendance') return await attendancePage();
    if (page === 'coaches') return await coachesPage();
    if (page === 'money') return await moneyPage();
    return await ownerHome();
  } catch (e) {
    if (state.me) shell(page, `<div class="card empty">${esc(e.message)}<br><a class="link" href="#/">رجوع للرئيسية</a></div>`);
  }
}
const render = route;
async function boot() {
  try { const d = await api('/me'); state.me = d.user; state.gym = d.gym; state.today = d.today; }
  catch { state.me = null; }
  route();
}
let lastHash = '';
window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#/member/') || lastHash.split('/')[2] !== location.hash.split('/')[2]) memberTab = 'info'; lastHash = location.hash; route(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
