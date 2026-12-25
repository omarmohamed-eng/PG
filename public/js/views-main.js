/* Dashboard and appointments */
const kpi = (icon, color, label, value, sub) => `<div class="kpi g-${color}"><div class="label">${label}</div><div class="value">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ''}${ic(icon)}</div>`;
function sparkline14(points) {
  const w = 300, h = 64, max = Math.max(1, ...points.map((p) => p.v));
  const xy = points.map((p, i) => [(i * w) / (points.length - 1), 6 + (h - 12) * (1 - p.v / max)]);
  const d = xy.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="width:100%;height:${h}px;direction:ltr"><path d="${d} L${w} ${h} L0 ${h}Z" fill="rgba(94,234,212,.12)"/><path d="${d}" fill="none" stroke="#5eead4" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

routes.dashboard = async (view) => {
  const [d, appts, alerts] = await Promise.all([api('/dashboard'), api('/appointments?date=' + todayStr()), api('/alerts')]);
  state.alerts = alerts; state.dayAppts = appts;
  const s = d.byStatus;
  const waiting = (s.arrived || 0) + (s.in_visit || 0);
  const arrived = appts.filter((a) => a.status === 'arrived' && a.arrived_at);
  const avgWait = arrived.length ? Math.round(arrived.reduce((t, a) => t + Math.max(0, toMin(nowHM()) - toMin(a.arrived_at.slice(11, 16))), 0) / arrived.length) : 0;
  const delta = d.yesterday ? Math.round(((d.revenue.billed - d.yesterday) / d.yesterday) * 100) : null;
  const days = [...Array(14)].map((_, i) => addDays(d.date, i - 13));
  const series = days.map((day) => ({ v: d.week.find((x) => x.day === day)?.total || 0, label: fmtDate(day), short: fmtDM(day) }));
  const upcoming = appts.filter((a) => !['done', 'cancelled', 'no_show'].includes(a.status));
  const al = alertItems(alerts, 5);
  const next = upcoming.find((a) => a.status === 'arrived') || upcoming.find((a) => ['confirmed', 'booked'].includes(a.status) && a.start_at.slice(11, 16) >= nowHM()) || upcoming[0];
  const total14 = series.reduce((t, p) => t + p.v, 0);
  view.innerHTML = `
    ${pageHead('لوحة اليوم', `${fmtDate(d.date)} · ${hijri(d.date)} · ${esc(state.clinic.name)}`, `<button class="btn" onclick="patientForm()">${ic('user')}مريض جديد</button><button class="btn primary" onclick="apptForm()">${ic('plus')}موعد جديد</button>`)}
    <div class="grid g4 mb">
      ${kpi('cal', 'brand', 'مواعيد اليوم', `<span class="num">${d.total}</span>`, `<span class="num">${s.done || 0}</span> انتهى · <span class="num">${s.no_show || 0}</span> لم يحضر`)}
      ${kpi('cash', 'blue', 'إيراد اليوم', money(d.revenue.billed, 0), delta === null ? `محصّل ${money(d.revenue.cash, 0)}` : `<span class="num">${delta >= 0 ? '+' : ''}${delta}%</span> عن أمس`)}
      ${kpi('clock', 'amber', 'في الانتظار الآن', `<span class="num">${waiting}</span>`, avgWait ? `متوسط الانتظار <span class="num">${avgWait}</span> دقيقة` : `<span class="num">${s.in_visit || 0}</span> عند الطبيب`)}
      ${kpi('shield', 'violet', 'مطالبات تأمين مفتوحة', money(d.pendingClaims.amt, 0), `<span class="num">${d.pendingClaims.n}</span> مطالبة`)}
    </div>
    <div class="grid hero-row mb">
      <div class="card welcome"><img src="/img/consult.jpg" alt="">
        <div class="grow"><h2>مرحباً ${esc(state.me.name)}</h2>
          ${next ? `<p class="muted">المريض التالي: <b>${esc(next.patient_name)}</b> · ${esc(next.service_name || '')} · <span class="num">${next.start_at.slice(11, 16)}</span></p>
          <div class="row"><button class="btn primary" onclick="apptDetail(${next.id})">${ic('heart')}فتح الموعد</button><a href="#/appointments">كل المواعيد</a></div>`
          : `<p class="muted">لا توجد مواعيد قادمة اليوم.</p><div class="row"><button class="btn primary" onclick="apptForm()">${ic('plus')}موعد جديد</button></div>`}
        </div></div>
      <div class="card dark-card"><div class="small" style="opacity:.75">الإيراد · آخر 14 يوماً</div><div class="big">${money(total14, 0)}</div>${sparkline14(series)}<div class="small" style="opacity:.8">ذمم على المرضى ${money(d.unpaid, 0)}</div></div>
    </div>
    <div class="grid g21 mb">
      <div class="card flush"><div class="card-h"><h2>القادمون اليوم</h2><a href="#/appointments" class="small">كل المواعيد</a></div>
        <div class="list" style="padding:0 18px 8px">${upcoming.slice(0, 6).map(apptRow).join('') || emptyBox('لا توجد مواعيد قادمة اليوم', 'cal')}</div></div>
      <div class="card"><div class="card-h"><h2>الأطباء اليوم</h2></div><div class="doc-list">${d.doctors.map((doc) => `<div class="doc">${avatar(doc.name, 'md')}<div class="grow"><div class="row between nowrap"><b>${esc(doc.name)}</b><span class="small muted num">${doc.done}/${doc.total}</span></div><div class="xs muted">${esc(doc.specialty || '')}${doc.waiting ? ` · <span style="color:var(--amber)"><span class="num">${doc.waiting}</span> بالانتظار</span>` : ''}</div><div class="progress" style="margin-top:6px"><i style="width:${doc.total ? Math.round((doc.done / doc.total) * 100) : 0}%"></i></div></div></div>`).join('') || emptyBox('أضف الأطباء من الإعدادات', 'users')}</div></div>
    </div>
    <div class="grid g2">
      <div class="card"><div class="card-h"><h2>حالة مواعيد اليوم</h2></div>
        ${donut([{ label: 'انتهى', v: s.done || 0, color: 'var(--green)' }, { label: 'عند الطبيب', v: s.in_visit || 0, color: 'var(--brand)' }, { label: 'وصل', v: s.arrived || 0, color: '#d97706' }, { label: 'مؤكد', v: s.confirmed || 0, color: 'var(--blue)' }, { label: 'محجوز', v: s.booked || 0, color: 'var(--faint)' }, { label: 'لم يحضر / ملغي', v: (s.no_show || 0) + (s.cancelled || 0), color: 'var(--red)' }], 'موعد')}</div>
      <div class="card flush"><div class="card-h"><h2>تحتاج متابعة</h2>${alerts.pendingOrders ? `<a href="#/labs" class="badge b-violet plain"><span class="num">${alerts.pendingOrders}</span> نتيجة معلّقة</a>` : ''}</div><div style="padding:0 8px 8px">${al.join('') || emptyBox('لا توجد تنبيهات الآن', 'check')}</div></div>
    </div>`;
};

/* ---------- appointment pieces ---------- */
function apptActions(a, compact) {
  const isDoc = can('doctor', 'admin');
  const b = (label, fn, cls = '') => `<button class="btn sm ${cls}" onclick="event.stopPropagation();${fn}">${label}</button>`;
  const out = [];
  if (a.status === 'booked') out.push(b('تأكيد', `setAppt(${a.id},'confirmed')`));
  if (['booked', 'confirmed'].includes(a.status)) out.push(b('وصل', `setAppt(${a.id},'arrived')`, 'primary'));
  if (a.status === 'arrived' && isDoc) out.push(b('بدء الكشف', `startVisit(${a.id})`, 'primary'));
  if (a.visit_id) out.push(b(a.status === 'done' ? 'عرض الكشف' : 'متابعة الكشف', `location.hash='#/visit/${a.visit_id}'`, a.status === 'done' ? '' : 'primary'));
  if (!compact && ['booked', 'confirmed'].includes(a.status)) out.push(b('لم يحضر', `setAppt(${a.id},'no_show')`), b('إلغاء', `setAppt(${a.id},'cancelled')`, 'danger'));
  return out.join('');
}
const apptRow = (a) => `<div style="cursor:pointer" onclick="apptDetail(${a.id})"><b class="num" style="width:44px">${a.start_at.slice(11, 16)}</b>${avatar(a.patient_name)}<div class="grow"><b>${esc(a.patient_name)}</b><div class="xs muted">${esc(a.doctor_name)}${a.service_name ? ' · ' + esc(a.service_name) : ''}</div></div>${badge(STATUS, a.status)}<span class="row nowrap hide-sm" style="gap:6px">${apptActions(a, true)}</span></div>`;

window.setAppt = async (id, status) => { try { const r = await api('/appointments/' + id, { method: 'PATCH', body: { status } }); closeModal(); toast('تم التحديث'); await route(); if (r && r.waitlistMatches) waitlistOffer(id); } catch (e) { fail(e); } };
window.startVisit = async (appointmentId) => { try { const r = await api('/visits', { body: { appointment_id: appointmentId } }); closeModal(); location.hash = '#/visit/' + r.id; } catch (e) { fail(e); } };
window.apptDetail = (id) => {
  const a = (state.dayAppts || []).find((x) => x.id === id);
  if (!a) return;
  modal(`<div class="row between nowrap" style="margin-bottom:14px">${who(a.patient_name, `ملف <span class="num">${a.file_no}</span> · <span class="num">${esc(a.phone || '')}</span>`)}${badge(STATUS, a.status)}</div>
    <dl class="dl"><dt>الموعد</dt><dd>${fmtDate(a.start_at)} · <span class="num">${a.start_at.slice(11, 16)}</span> (<span class="num">${a.duration_min}</span> د)</dd><dt>الطبيب</dt><dd>${esc(a.doctor_name)}</dd><dt>الخدمة</dt><dd>${esc(a.service_name || 'غير محدد')}</dd><dt>المصدر</dt><dd>${a.source === 'online' ? 'حجز إلكتروني' : 'الاستقبال'}</dd>${a.notes ? `<dt>ملاحظات</dt><dd>${esc(a.notes)}</dd>` : ''}</dl>
    <div id="apx"></div>${a.rating ? `<div class="note brand mt">${ic('star')}<div>تقييم المريض: <b class="num">${a.rating}/5</b>${a.rating_comment ? ' · ' + esc(a.rating_comment) : ''}</div></div>` : ''}
    <div class="modal-foot">${apptActions(a)}${['booked', 'confirmed'].includes(a.status) ? `<button class="btn sm" onclick="reschedule(${a.id})">${ic('clock')}تغيير الوقت</button>` : ''}${a.status === 'done' && a.rate_token && !a.rating ? waBtn(a.phone, `شكراً لزيارتك ${state.clinic.name}. يسعدنا تقييمك للزيارة: ${(window.API_BASE || location.origin)}/rate/${a.rate_token}`, 'طلب تقييم', 'sm') : waBtn(a.phone, remindText(a), 'تذكير واتساب', 'sm')}<a class="btn sm ghost" href="#/patient/${a.patient_id}" onclick="closeModal()">ملف المريض</a></div>`);
  apptExtras(id);
};

/* ---------- appointments page: calendar / list / board ---------- */
routes.appointments = async (view) => {
  const L = await lookups();
  const date = state.apptDate || todayStr();
  const mode = state.apptMode || (innerWidth < 900 ? 'list' : 'calendar');
  const doc = state.apptDoc || '';
  const list = await api(`/appointments?date=${date}${doc ? '&doctor_id=' + doc : ''}`);
  state.dayAppts = list;
  const live = list.filter((a) => a.status !== 'cancelled');
  view.innerHTML = `
    ${pageHead('المواعيد', `${fmtDate(date)} · ${hijri(date)} · <span class="num">${live.length}</span> موعد`, `<button class="btn hide-sm" onclick="openTv()">${ic('board')}شاشة الانتظار</button><button class="btn primary" onclick="apptForm()">${ic('plus')}موعد جديد</button>`)}
    <div class="row between mb no-print">
      <div class="seg">${[['calendar', 'cal', 'التقويم'], ['list', 'list', 'القائمة'], ['board', 'board', 'الانتظار'], ['rooms', 'box', 'الغرف والأجهزة'], ['waitlist', 'clock', 'قائمة الانتظار']].map((m) => `<a data-mode="${m[0]}" class="${mode === m[0] ? 'active' : ''}">${ic(m[1])}${m[2]}</a>`).join('')}</div>
      <div class="row">${dateNav(date)}<button class="btn" id="todayBtn">اليوم</button><select id="doc" style="width:170px">${opts(L.doctors, doc, undefined, 'كل الأطباء')}</select></div>
    </div>
    <div id="apptBody"></div>`;
  const body = $('#apptBody');
  if (mode === 'calendar') body.innerHTML = calendarView(live, doc ? L.doctors.filter((d) => String(d.id) === String(doc)) : L.doctors, date);
  else if (mode === 'board') body.innerHTML = boardView(list);
  else if (mode === 'rooms') body.innerHTML = await roomsView(date);
  else if (mode === 'waitlist') body.innerHTML = await waitlistView();
  else body.innerHTML = `<div class="card flush">${list.length ? `<div class="list" style="padding:2px 18px">${list.map(apptRow).join('')}</div>` : emptyBox('لا توجد مواعيد في هذا اليوم', 'cal')}</div>`;
  const go = (d) => { state.apptDate = d; route(); };
  $('#date').onchange = (e) => go(e.target.value); $('#prev').onclick = () => go(addDays(date, -1)); $('#next').onclick = () => go(addDays(date, 1)); $('#todayBtn').onclick = () => go(todayStr());
  $('#doc').onchange = (e) => { state.apptDoc = e.target.value; route(); };
  $$('[data-mode]').forEach((a) => (a.onclick = () => { state.apptMode = a.dataset.mode; route(); }));
  $$('.cal-slot').forEach((el) => (el.onclick = () => apptForm(null, { doctor_id: el.dataset.doc, time: el.dataset.time, date })));
  const nl = $('.nowline'); if (nl) nl.scrollIntoView({ block: 'center' });
};

function calendarView(list, doctors, date) {
  if (!doctors.length) return `<div class="card">${emptyBox('أضف الأطباء من الإعدادات لعرض التقويم', 'users')}</div>`;
  const c = state.clinic, open = toMin(c.open_time), close = toMin(c.close_time), px = 2.2;
  const slots = []; for (let m = Math.floor(open / 30) * 30; m < close; m += 30) slots.push(m);
  const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const start = slots[0];
  const nowM = toMin(nowHM());
  const showNow = date === todayStr() && nowM >= start && nowM <= close;
  return `<div class="card flush"><div class="cal" style="grid-template-columns:56px repeat(${doctors.length}, minmax(170px, 1fr))">
    <div class="cal-head"></div>${doctors.map((d) => `<div class="cal-head">${avatar(d.name, 'sm')}<div class="grow"><b style="display:block;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(d.name)}</b><span class="xs muted">${esc(d.specialty || '')} · <span class="num">${list.filter((a) => a.doctor_id === d.id).length}</span></span></div></div>`).join('')}
    <div>${slots.map((m) => `<div class="cal-time" style="height:${30 * px}px">${m % 60 === 0 ? hm(m) : ''}</div>`).join('')}</div>
    ${doctors.map((d) => `<div class="cal-col">${slots.map((m) => `<div class="cal-slot ${m % 60 ? 'half' : ''}" style="height:${30 * px}px" data-doc="${d.id}" data-time="${hm(m)}"></div>`).join('')}
      ${list.filter((a) => a.doctor_id === d.id).map((a) => { const top = (toMin(a.start_at.slice(11, 16)) - start) * px; const h = Math.max(a.duration_min * px - 2, 40); return `<div class="ev ${a.status}" style="top:${top + 1}px;height:${h}px" onclick="event.stopPropagation();apptDetail(${a.id})"><b>${esc(a.patient_name)}</b><span class="num">${a.start_at.slice(11, 16)}</span> ${esc(a.service_name || '')}</div>`; }).join('')}
      ${showNow ? `<div class="nowline" style="top:${(nowM - start) * px}px"></div>` : ''}</div>`).join('')}
  </div></div><div class="row small muted mt" style="gap:14px">${Object.entries(STATUS).filter(([k]) => k !== 'cancelled').map(([k, v]) => `<span class="badge ${v[1]}">${v[0]}</span>`).join('')}<span>اضغط على أي خانة فارغة لحجز موعد</span></div>`;
}

function boardView(list) {
  const lanes = [['المنتظر حضورهم', ['booked', 'confirmed'], 'c-blue'], ['في الانتظار', ['arrived'], 'c-amber'], ['عند الطبيب', ['in_visit'], 'c-brand'], ['انتهى', ['done'], 'c-green']];
  const nowM = toMin(nowHM());
  return `<div class="board">${lanes.map(([title, sts, color]) => { const items = list.filter((a) => sts.includes(a.status));
    return `<div class="lane"><div class="lane-h"><span>${title}</span><span class="badge plain ${color.replace('c-', 'b-').replace('b-amber', 'b-warn').replace('b-blue', 'b-info').replace('b-green', 'b-ok')}">${items.length}</span></div>
      ${items.map((a) => { const wait = a.status === 'arrived' && a.arrived_at ? Math.max(0, nowM - toMin(a.arrived_at.slice(11, 16))) : null;
        return `<div class="ticket" onclick="apptDetail(${a.id})"><div class="row between nowrap"><b>${a.queue_no ? `<span class="qno num">${a.queue_no}</span>` : ''}${esc(a.patient_name)}</b><span class="num small muted">${a.start_at.slice(11, 16)}</span></div><div class="xs muted">${esc(a.doctor_name)}${a.service_name ? ' · ' + esc(a.service_name) : ''}</div>${wait !== null ? `<div class="xs" style="color:${wait > 20 ? 'var(--red)' : 'var(--amber)'};margin-top:4px">ينتظر منذ <span class="num">${wait}</span> دقيقة</div>` : ''}<div class="acts">${apptActions(a, true)}${['arrived', 'in_visit'].includes(a.status) ? `<button class="btn sm soft" onclick="event.stopPropagation();callPatient(${a.id})">${ic('bell')}${a.called_at ? 'نداء مرة أخرى' : 'نداء'}</button>` : ''}</div></div>`; }).join('') || '<div class="xs muted" style="text-align:center;padding:18px 0">لا يوجد</div>'}</div>`; }).join('')}</div>`;
}

window.apptForm = async (patient, preset = {}) => {
  const L = await lookups();
  if (!L.doctors.length) return toast('أضف طبيباً أولاً من الإعدادات', true);
  modal(`<h2>موعد جديد</h2><form id="af">
    ${patient ? `<div class="field"><label>المريض</label>${who(patient.name, `ملف <span class="num">${patient.file_no}</span>`)}<input type="hidden" name="patient_id" value="${patient.id}"></div>` : `
    <div class="field"><label>المريض</label><input id="pq" autocomplete="off" placeholder="ابحث بالاسم أو الجوال أو الهوية أو رقم الملف">
      <input type="hidden" name="patient_id"><div id="pres" class="row" style="margin-top:8px;gap:6px"></div></div>
    <div id="newp" class="hidden grid g2" style="gap:10px"><div class="field"><label>اسم المريض الجديد</label><input name="np_name"></div><div class="field"><label>الجوال</label><input name="np_phone" dir="ltr" placeholder="05xxxxxxxx"></div></div>`}
    <div class="grid g2" style="gap:10px">
      <div class="field"><label>الطبيب</label><select name="doctor_id" required>${opts(L.doctors, preset.doctor_id || (state.me.role === 'doctor' ? state.me.id : ''), (d) => d.name + (d.specialty ? ' - ' + d.specialty : ''))}</select></div>
      <div class="field"><label>الخدمة</label><select name="service_id">${opts(L.services.filter((s) => s.active), preset.service_id || '', (s) => `${s.name} (${s.price} ر.س)`)}</select></div>
      <div class="field"><label>التاريخ</label><input type="date" name="date" value="${preset.date || state.apptDate || todayStr()}" required></div>
      <div class="field"><label>الوقت</label><input type="time" name="time" required step="300" value="${preset.time || ''}"></div>
      ${L.resources && L.resources.length ? `<div class="field"><label>الغرفة أو الجهاز</label><select name="resource_id">${opts(L.resources, '', (r) => r.name, 'بدون')}</select></div>` : ''}
      <div class="field"><label>التكرار</label><div class="row nowrap" style="gap:6px"><select name="every_weeks">${[['', 'مرة واحدة'], ['1', 'كل أسبوع'], ['2', 'كل أسبوعين'], ['3', 'كل 3 أسابيع'], ['4', 'كل 4 أسابيع']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select><select name="count" style="width:96px" disabled>${[2, 3, 4, 5, 6, 8, 10, 12].map((n) => `<option value="${n}" ${n === 4 ? 'selected' : ''}>${n} مرات</option>`).join('')}</select></div></div>
    </div>
    <div class="field"><label>ملاحظات</label><input name="notes"></div>
    <div class="modal-foot"><button class="btn primary">حفظ الموعد</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  const f = $('#af');
  const syncRes = () => { if (!f.resource_id) return; const s = L.services.find((x) => String(x.id) === f.service_id.value); f.resource_id.value = s && s.resource_id ? s.resource_id : ''; };
  f.service_id.onchange = syncRes; syncRes();
  f.every_weeks.onchange = () => (f.count.disabled = !f.every_weeks.value);
  if (!patient) {
    let timer;
    $('#pq').focus();
    $('#pq').oninput = (e) => {
      clearTimeout(timer); f.patient_id.value = '';
      const q = e.target.value.trim();
      if (q.length < 2) { $('#pres').innerHTML = ''; return; }
      timer = setTimeout(async () => {
        const res = await api('/patients?q=' + encodeURIComponent(q));
        $('#pres').innerHTML = res.slice(0, 6).map((p) => `<a class="badge plain" data-id="${p.id}" data-name="${esc(p.name)}">${esc(p.name)} · <span class="num">${esc(p.phone || '')}</span></a>`).join('') + `<a class="badge plain b-brand" id="addnew">+ مريض جديد</a>`;
        $$('#pres [data-id]').forEach((a) => (a.onclick = () => { f.patient_id.value = a.dataset.id; $('#pq').value = a.dataset.name; $('#pres').innerHTML = ''; $('#newp').classList.add('hidden'); }));
        $('#addnew').onclick = () => { $('#newp').classList.remove('hidden'); f.np_name.value = q; $('#pres').innerHTML = ''; };
      }, 220);
    };
  }
  f.onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(f);
    const body = { doctor_id: d.doctor_id, service_id: d.service_id, start_at: `${d.date} ${d.time}`, notes: d.notes, resource_id: d.resource_id || null };
    if (d.every_weeks) body.repeat = { every_weeks: Number(d.every_weeks), count: Number(d.count) };
    if (d.patient_id) body.patient_id = d.patient_id; else if (d.np_name) body.new_patient = { name: d.np_name, phone: d.np_phone }; else return toast('اختر المريض', true);
    try { const r = await api('/appointments', { body }); closeModal(); toast(r.skipped && r.skipped.length ? `تم حجز ${r.created.length} مواعيد، وتم تخطي ${r.skipped.length} لتعارضها` : r.created.length > 1 ? `تم حجز ${r.created.length} مواعيد` : 'تم حفظ الموعد'); if (preset.onSaved) await preset.onSaved().catch(() => {}); state.apptDate = d.date; if (location.hash.startsWith('#/appointments')) route(); else location.hash = '#/appointments'; } catch (err) { fail(err); }
  };
};

window.reschedule = (id) => {
  const a = state.dayAppts.find((x) => x.id === id);
  modal(`<h2>تغيير وقت الموعد</h2><div class="mb">${who(a.patient_name, esc(a.doctor_name))}</div><form id="rsf"><div class="grid g2" style="gap:10px">
    <div class="field"><label>التاريخ</label><input type="date" name="date" value="${a.start_at.slice(0, 10)}" required></div><div class="field"><label>الوقت</label><input type="time" name="time" value="${a.start_at.slice(11, 16)}" step="300" required></div></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#rsf').onsubmit = async (e) => { e.preventDefault(); try { await api('/appointments/' + id, { method: 'PATCH', body: { start_at: `${e.target.date.value} ${e.target.time.value}` } }); closeModal(); toast('تم تغيير الموعد'); state.apptDate = e.target.date.value; route(); } catch (err) { fail(err); } };
};
