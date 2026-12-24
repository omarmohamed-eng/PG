/* January clinic features (plan items 107 to 119): rooms and devices, recurring appointments, smart waitlist,
   QR check-in, waiting-room screen, pre-visit questionnaire, post-procedure instructions, session packages,
   treatment plans with quotes, signed consents, dental chart, face and body map, before/after photos. */

const pubUrl = (p) => (window.API_BASE || location.origin) + p;
const firstOf = (n) => String(n || '').split(' ')[0];
function printHtml(html) {
  let box = $('#printx');
  if (!box) { box = document.createElement('div'); box.id = 'printx'; document.body.appendChild(box); }
  box.innerHTML = html;
  document.body.classList.add('printing-x');
  setTimeout(() => { window.print(); document.body.classList.remove('printing-x'); }, 150);
}
const sigBox = (id = 'sig') => `<canvas class="sig" id="${id}"></canvas><div class="row between" style="margin:6px 0 4px"><span class="xs muted">وقّع بإصبعك أو بالقلم داخل المربع</span><a class="small" id="${id}Clr">مسح</a></div>`;
const mountSig = (id = 'sig') => { const pad = sigPad($('#' + id)); $('#' + id + 'Clr').onclick = () => pad.clear(); return pad; };

/* ---------- appointment detail: extras ---------- */
window.apptExtras = async (id) => {
  const box = $('#apx');
  if (!box) return;
  try {
    const [a, pk] = await Promise.all([api('/appointments/' + id), api(`/appointments/${id}/packages`)]);
    if (!$('#apx')) return;
    const open = !['cancelled', 'no_show'].includes(a.status);
    const chips = [];
    if (a.resource_name) chips.push(`<span class="badge plain b-info">${ic('box')}${esc(a.resource_name)}</span>`);
    if (a.queue_no) chips.push(`<span class="badge plain b-brand">رقم الانتظار <span class="num">${a.queue_no}</span></span>`);
    if (a.series_id) chips.push(`<span class="badge plain">${ic('cal')}موعد متكرر</span>`);
    if (a.package_use_id) chips.push('<span class="badge b-ok">مخصوم من الباقة</span>');
    const intake = a.intake ? `<div class="note brand mt" style="display:block"><b>${ic('file')} استبيان المريض قبل الزيارة</b><dl class="dl" style="margin-top:6px">${intakeRows(a.intake)}</dl></div>` : '';
    const btn = (label, fn, cls = 'sm') => `<button class="btn ${cls}" onclick="${fn}">${label}</button>`;
    const acts = [];
    if (open && ['arrived', 'in_visit'].includes(a.status) && can('admin', 'doctor', 'reception')) acts.push(btn(`${ic('bell')}نداء`, `callPatient(${a.id})`, 'sm soft'));
    if (open && ['booked', 'confirmed'].includes(a.status)) acts.push(btn(`${ic('link')}رابط الوصول والاستبيان`, `sendApptLink(${a.id})`));
    if (a.instructions && ['in_visit', 'done', 'arrived'].includes(a.status)) acts.push(waBtn(a.phone, instructionsText(a), 'تعليمات بعد الإجراء'));
    if (open && !a.package_use_id) pk.forEach((k) => acts.push(btn(`${ic('check')}خصم جلسة من ${esc(k.name)} (متبقي <span class="num">${k.remaining}</span>)`, `usePackage(${k.id},${a.id})`, 'sm soft')));
    if (a.series_id && ['booked', 'confirmed'].includes(a.status)) acts.push(btn('إلغاء هذا الموعد وما بعده', `cancelSeries(${a.id})`, 'sm danger'));
    box.innerHTML = `${chips.length ? `<div class="row" style="gap:6px;margin-top:10px">${chips.join('')}</div>` : ''}${intake}${acts.length ? `<div class="row" style="gap:6px;margin-top:12px">${acts.join('')}</div>` : ''}`;
  } catch (e) { box.innerHTML = ''; }
};
const INTAKE_LABELS = { complaint: 'سبب الزيارة', allergies: 'الحساسية', chronic: 'أمراض مزمنة', medications: 'أدوية حالية', surgeries: 'عمليات سابقة', smoker: 'التدخين', pregnant: 'الحمل', notes: 'ملاحظات' };
const intakeRows = (d) => Object.entries(INTAKE_LABELS).filter(([k]) => d[k]).map(([k, l]) => `<dt>${l}</dt><dd data-noi18n>${esc(d[k])}</dd>`).join('');
const instructionsText = (a) => `مرحباً ${firstOf(a.patient_name)}، شكراً لزيارتك ${state.clinic.name}. تعليمات ما بعد ${a.service_name}:\n${a.instructions}\nلأي استفسار تواصل معنا على ${state.clinic.phone || ''}.`;
window.callPatient = async (id) => { try { const r = await api(`/appointments/${id}/call`, { body: {} }); toast(`تم نداء الرقم ${r.queue_no}`); closeModal(); route(); } catch (e) { fail(e); } };
window.sendApptLink = async (id) => {
  try {
    const [a, l] = await Promise.all([api('/appointments/' + id), api(`/appointments/${id}/links`)]);
    const url = pubUrl('/a/' + l.token);
    const text = `مرحباً ${firstOf(a.patient_name)}، موعدك في ${state.clinic.name} يوم ${fmtDate(a.start_at)} الساعة ${a.start_at.slice(11, 16)}. لتوفير وقتك املأ الاستبيان الطبي، وسجّل وصولك من نفس الرابط عند حضورك: ${url}`;
    window.open(waLink(a.phone, text), '_blank');
  } catch (e) { fail(e); }
};
window.usePackage = async (pkgId, apptId) => { try { const r = await api(`/packages/${pkgId}/use`, { body: { appointment_id: apptId || null } }); toast(`تم خصم جلسة، المتبقي ${r.remaining}`); closeModal(); route(); } catch (e) { fail(e); } };
window.cancelSeries = async (id) => { if (!confirm('إلغاء هذا الموعد وكل المواعيد التالية في السلسلة؟')) return; try { const r = await api(`/appointments/${id}/cancel-series`, { body: {} }); toast(`تم إلغاء ${r.cancelled} موعد`); closeModal(); route(); } catch (e) { fail(e); } };

/* ---------- 115 rooms and devices: day view ---------- */
window.roomsView = async (date) => {
  const d = await api('/resources/day?date=' + date);
  if (!d.resources.length) return `<div class="card">${emptyBox(can('admin') ? 'أضف الغرف والأجهزة من الإعدادات' : 'لا توجد غرف أو أجهزة', 'box')}</div>`;
  const c = state.clinic, open = toMin(c.open_time), close = toMin(c.close_time), px = 2.2;
  const slots = []; for (let m = Math.floor(open / 30) * 30; m < close; m += 30) slots.push(m);
  const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const start = slots[0];
  return `<div class="card flush"><div class="cal" style="grid-template-columns:56px repeat(${d.resources.length}, minmax(160px, 1fr))">
    <div class="cal-head"></div>${d.resources.map((r) => `<div class="cal-head"><span class="chip-ic ${r.kind === 'device' ? 'c-violet' : 'c-blue'}" style="width:32px;height:32px">${ic(r.kind === 'device' ? 'heart' : 'box')}</span><div class="grow"><b>${esc(r.name)}</b><span class="xs muted">${r.kind === 'device' ? 'جهاز' : 'غرفة'} · <span class="num">${r.appointments.length}</span></span></div></div>`).join('')}
    <div>${slots.map((m) => `<div class="cal-time" style="height:${30 * px}px">${m % 60 === 0 ? hm(m) : ''}</div>`).join('')}</div>
    ${d.resources.map((r) => `<div class="cal-col">${slots.map((m) => `<div class="cal-slot ${m % 60 ? 'half' : ''}" style="height:${30 * px}px"></div>`).join('')}
      ${r.appointments.map((a) => { const top = (toMin(a.start_at.slice(11, 16)) - start) * px; const h = Math.max(a.duration_min * px - 2, 40); return `<div class="ev ${a.status}" style="top:${top + 1}px;height:${h}px" onclick="apptDetail(${a.id})"><b>${esc(a.patient_name)}</b><span class="num">${a.start_at.slice(11, 16)}</span> ${esc(a.service_name || '')}<div class="xs">${esc(a.doctor_name)}</div></div>`; }).join('')}</div>`).join('')}
  </div></div><div class="small muted mt">كل غرفة وجهاز لا يمكن حجزه لموعدين في نفس الوقت.</div>`;
};

/* ---------- 114 smart waitlist ---------- */
const PART = { any: 'أي وقت', morning: 'صباحاً', evening: 'مساءً' };
window.waitlistView = async () => {
  const list = await api('/waitlist');
  state.cache.waitlist = list;
  return `<div class="card flush"><div class="card-h" style="padding:16px 18px 6px"><div><h2>قائمة الانتظار</h2><div class="xs muted">عند إلغاء أي موعد يقترح البرنامج المرضى المناسبين لنفس الوقت</div></div><button class="btn primary sm" onclick="waitlistForm()">${ic('plus')}إضافة مريض</button></div>
    ${list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>المريض</th><th>الطبيب والخدمة</th><th>الفترة المناسبة</th><th>الحالة</th><th></th></tr></thead><tbody>${list.map((w) => `<tr>
      <td>${who(w.patient_name, `<span class="num" dir="ltr">${esc(w.phone || '')}</span>`)}</td>
      <td data-l="الطبيب والخدمة">${esc(w.doctor_name || 'أي طبيب')}<div class="xs muted">${esc(w.service_name || '')}</div></td>
      <td data-l="الفترة المناسبة">${w.from_date ? `${fmtShort(w.from_date)} إلى ${fmtShort(w.to_date || w.from_date)}` : 'أقرب موعد'}<div class="xs muted">${PART[w.part_of_day]}${w.notes ? ' · ' + esc(w.notes) : ''}</div></td>
      <td data-l="الحالة">${w.status === 'offered' ? `<span class="badge b-warn">تم عرض موعد</span>` : '<span class="badge b-info">ينتظر</span>'}<div class="xs muted">أضيف ${fmtShort(w.created_at)}</div></td>
      <td><div class="row nowrap" style="gap:6px;justify-content:flex-end"><button class="btn sm soft" onclick="waitlistBookForm(${w.id})">${ic('cal')}حجز</button><button class="btn sm ghost" onclick="waitlistRemove(${w.id})">${ic('x')}</button></div></td></tr>`).join('')}</tbody></table></div>`
      : emptyBox('لا يوجد أحد في قائمة الانتظار', 'clock')}</div>`;
};
window.waitlistForm = async (patient) => {
  const L = await lookups();
  modal(`<h2>إضافة لقائمة الانتظار</h2><form id="wlf">
    ${patient ? `<input type="hidden" name="patient_id" value="${patient.id}"><div class="field"><label>المريض</label>${who(patient.name)}</div>` : `<div class="field"><label>المريض</label><input id="wlq" autocomplete="off" placeholder="ابحث بالاسم أو الجوال"><input type="hidden" name="patient_id"><div id="wlr" class="row" style="margin-top:8px;gap:6px"></div></div>`}
    <div class="grid g2" style="gap:10px"><div class="field"><label>الطبيب</label><select name="doctor_id">${opts(L.doctors, '', undefined, 'أي طبيب')}</select></div><div class="field"><label>الخدمة</label><select name="service_id">${opts(L.services.filter((s) => s.active), '', undefined, 'أي خدمة')}</select></div>
    <div class="field"><label>من تاريخ</label><input type="date" name="from_date" value="${todayStr()}"></div><div class="field"><label>إلى تاريخ</label><input type="date" name="to_date" value="${addDays(todayStr(), 14)}"></div>
    <div class="field"><label>الفترة</label><select name="part_of_day">${Object.entries(PART).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div><div class="field"><label>ملاحظة</label><input name="notes"></div></div>
    <div class="modal-foot"><button class="btn primary">إضافة</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  if (!patient) patientPicker($('#wlq'), $('#wlr'), (p) => { $('#wlf').patient_id.value = p.id; });
  $('#wlf').onsubmit = async (e) => { e.preventDefault(); const d = formData(e.target); if (!d.patient_id) return toast('اختر المريض', true); try { await api('/waitlist', { body: d }); closeModal(); toast('تمت الإضافة لقائمة الانتظار'); route(); } catch (err) { fail(err); } };
};
function patientPicker(input, out, onPick) {
  let timer;
  input.oninput = () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { out.innerHTML = ''; return; }
    timer = setTimeout(async () => {
      const res = await api('/patients?q=' + encodeURIComponent(q));
      out.innerHTML = res.slice(0, 6).map((p) => `<a class="badge plain" data-id="${p.id}">${esc(p.name)} · <span class="num">${esc(p.phone || '')}</span></a>`).join('') || '<span class="xs muted">لا توجد نتائج</span>';
      $$('[data-id]', out).forEach((a) => (a.onclick = () => { const p = res.find((x) => String(x.id) === a.dataset.id); input.value = p.name; out.innerHTML = ''; onPick(p); }));
    }, 220);
  };
}
window.waitlistRemove = async (id) => { if (!confirm('حذف المريض من قائمة الانتظار؟')) return; try { await api('/waitlist/' + id, { method: 'PATCH', body: { status: 'removed' } }); route(); } catch (e) { fail(e); } };
window.waitlistBookForm = async (id) => {
  const w = state.cache.waitlist.find((x) => x.id === id);
  const p = (await api('/patients/' + w.patient_id)).patient;
  apptForm(p, { doctor_id: w.doctor_id, service_id: w.service_id, date: w.from_date && w.from_date > todayStr() ? w.from_date : todayStr(), onSaved: () => api('/waitlist/' + id, { method: 'PATCH', body: { status: 'booked' } }) });
};
// After a cancellation: offer the freed slot.
window.waitlistOffer = async (apptId) => {
  const { slot, matches } = await api(`/appointments/${apptId}/waitlist`);
  if (!matches.length) return;
  const when = `${fmtDate(slot.start_at)} الساعة ${slot.start_at.slice(11, 16)}`;
  modal(`<h2>${ic('clock')}موعد متاح الآن</h2><p class="muted" style="margin-top:-6px">${when} مع ${esc(slot.doctor_name)}. هؤلاء في قائمة الانتظار ويناسبهم هذا الوقت:</p>
    <div class="list">${matches.map((m) => `<div><div class="grow">${who(m.patient_name, `${esc(m.service_name || 'أي خدمة')} · ${PART[m.part_of_day]}`)}</div><div class="row nowrap" style="gap:6px">
      ${waBtn(m.phone, `مرحباً ${firstOf(m.patient_name)}، توفر موعد في ${state.clinic.name} ${when} مع ${slot.doctor_name}. هل يناسبك؟ رد علينا لتأكيده.`, 'عرض الموعد')}
      <button class="btn sm primary" onclick="waitlistTake(${m.id},${apptId})">حجز له</button></div></div>`).join('')}</div>
    <div class="modal-foot"><button class="btn ghost" onclick="closeModal()">لاحقاً</button></div>`);
  $$('#modal .wa').forEach((a, i) => a.addEventListener('click', () => api('/waitlist/' + matches[i].id, { method: 'PATCH', body: { status: 'offered' } }).catch(() => {})));
};
window.waitlistTake = async (wid, apptId) => {
  try { const { slot } = await api(`/appointments/${apptId}/waitlist`); await api(`/waitlist/${wid}/book`, { body: slot }); closeModal(); toast('تم حجز الموعد من قائمة الانتظار'); route(); } catch (e) { fail(e); }
};

/* ---------- 118 waiting room screen + 117 check-in poster ---------- */
window.openTv = async () => { try { const { token } = await api('/tv'); window.open(pubUrl('/tv/' + token), '_blank'); } catch (e) { fail(e); } };
window.checkinPoster = async () => {
  const url = pubUrl('/checkin/' + state.clinic.slug);
  const { image } = await api('/qr', { body: { text: url } });
  printHtml(`<div class="poster"><h1>${esc(state.clinic.name)}</h1><h2>سجّل وصولك بدون انتظار</h2><img src="${image}" alt=""><p>امسح الرمز بكاميرا الجوال واكتب رقمك المسجل في الموعد</p><p class="num" dir="ltr">${esc(url)}</p></div>`);
};

/* ---------- patient tabs ---------- */
window.patientTab = async (tab, p) => {
  const box = $('#xtab');
  if (!box) return;
  box.innerHTML = `<div class="card">${emptyBox('جاري التحميل...', 'clock')}</div>`;
  try {
    const html = await ({ packages: packagesTab, plans: plansTab, consents: consentsTab, teeth: teethTab, map: mapTab, photos: photosTab, ...(window.growthTabs || {}) }[tab])(p);
    if ($('#xtab')) { $('#xtab').innerHTML = html; afterTab[tab] && afterTab[tab](p); }
  } catch (e) { box.innerHTML = `<div class="card">${emptyBox(esc(e.message), 'alert')}</div>`; }
};
const afterTab = {};

/* ---------- 110 session packages ---------- */
async function packagesTab(p) {
  const list = await api(`/patients/${p.id}/packages`);
  state.cache.ppk = list;
  const ST = { active: ['سارية', 'b-ok'], finished: ['انتهت الجلسات', 'b-info'], expired: ['منتهية', 'b-bad'], cancelled: ['ملغية', 'b-bad'] };
  return `<div class="card"><div class="card-h"><h2>باقات الجلسات</h2>${can('admin', 'reception', 'accountant') ? `<button class="btn primary sm" onclick="sellPackage(${p.id})">${ic('plus')}بيع باقة</button>` : ''}</div>
    ${list.length ? `<div class="pk-grid">${list.map((k) => `<div class="pk ${k.status}"><div class="row between nowrap"><b>${esc(k.name)}</b>${badge(ST, k.status)}</div>
      <div class="pk-dots">${Array.from({ length: k.sessions }, (_, i) => `<span class="${i < k.used ? 'on' : ''}"></span>`).join('')}</div>
      <div class="row between small"><span><span>استُخدم</span> <b class="num">${k.used}</b> / <b class="num">${k.sessions}</b></span><span class="muted">ينتهي ${fmtShort(k.expires_on)}</span></div>
      ${k.uses.length ? `<div class="xs muted" style="margin-top:8px">${k.uses.map((u, i) => `<span class="pk-use">${ic('check')}جلسة <span class="num">${i + 1}</span> · ${fmtShort(u.start_at || u.used_at)}${can('admin', 'reception') ? ` <a onclick="undoUse(${u.id})">تراجع</a>` : ''}</span>`).join('')}</div>` : ''}
      <div class="row between" style="margin-top:10px">${k.invoice_no ? `<a class="xs" href="#/invoice/${k.invoice_id}">فاتورة <span class="num">${esc(k.invoice_no)}</span></a>` : '<span></span>'}${k.status === 'active' ? `<button class="btn sm soft" onclick="usePackage(${k.id})">${ic('check')}خصم جلسة</button>` : ''}</div></div>`).join('')}</div>`
      : emptyBox('لا توجد باقات لهذا المريض', 'box')}</div>`;
}
window.undoUse = async (id) => { if (!confirm('التراجع عن خصم هذه الجلسة؟')) return; try { await api('/package-uses/' + id, { method: 'DELETE' }); toast('تم التراجع'); patientTab('packages', state.curPatient); } catch (e) { fail(e); } };
window.sellPackage = async (pid) => {
  const types = (await api('/package-types')).filter((t) => t.active);
  if (!types.length) return toast('أضف أنواع الباقات من الإعدادات أولاً', true);
  modal(`<h2>بيع باقة</h2><form id="spf"><div class="field"><label>الباقة</label><select name="type_id">${types.map((t) => `<option value="${t.id}">${esc(t.name)} · ${fmtNum(t.price)} ر.س</option>`).join('')}</select></div>
    <div id="spInfo" class="note brand mb"></div>
    <div class="grid g2" style="gap:10px"><div class="field"><label>طريقة الدفع</label><select name="pay_method">${PAY_METHODS.map((m) => `<option>${m}</option>`).join('')}</select></div><label class="check" style="align-self:end"><input type="checkbox" name="paid" checked>تم الدفع كاملاً</label></div>
    <div class="modal-foot"><button class="btn primary">إصدار الفاتورة وتفعيل الباقة</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  const info = () => { const t = types.find((x) => String(x.id) === $('#spf').type_id.value); $('#spInfo').innerHTML = `<div><div><span>عدد الجلسات</span>: <b class="num">${t.sessions}</b>${t.service_name ? ' · ' + esc(t.service_name) : ''} · <span>صالحة لمدة</span>: <b class="num">${t.valid_days}</b> <span>يوم</span></div><div class="xs">تضاف الضريبة على الفاتورة حسب حالة المريض.</div></div>`; };
  info(); $('#spf').type_id.onchange = info;
  $('#spf').onsubmit = async (e) => { e.preventDefault(); const d = formData(e.target); try { const r = await api(`/patients/${pid}/packages`, { body: { type_id: d.type_id, pay_method: d.pay_method, paid: d.paid ? 1e9 : 0 } }); closeModal(); toast(`تم تفعيل الباقة، فاتورة ${r.invoice_no}`); patientTab('packages', state.curPatient); } catch (err) { fail(err); } };
};

/* ---------- 111 treatment plans with a quote ---------- */
const PLAN_ST = { draft: ['مسودة', ''], sent: ['بانتظار موافقة المريض', 'b-warn'], accepted: ['وافق المريض', 'b-ok'], declined: ['اعتذر المريض', 'b-bad'], done: ['اكتملت', 'b-info'] };
async function plansTab(p) {
  const list = await api(`/patients/${p.id}/plans`);
  return `<div class="card"><div class="card-h"><h2>خطط العلاج وعروض الأسعار</h2>${can('admin', 'doctor', 'reception') ? `<button class="btn primary sm" onclick="planEditor(null,${p.id})">${ic('plus')}خطة جديدة</button>` : ''}</div>
    ${list.length ? `<div class="list">${list.map((pl) => { const done = pl.items.filter((i) => i.done).length;
      return `<a onclick="planView(${pl.id})" style="cursor:pointer;color:inherit;align-items:flex-start"><div class="chip-ic c-violet" style="width:38px;height:38px">${ic('file')}</div><div class="grow"><div class="row between nowrap"><b>${esc(pl.title)}</b>${badge(PLAN_ST, pl.status)}</div>
        <div class="xs muted">${esc(pl.doctor_name || '')} · ${fmtShort(pl.created_at)} · <span class="num">${pl.items.length}</span> بند · منجز <span class="num">${done}</span></div>
        <div class="progress" style="margin-top:6px"><i style="width:${pl.items.length ? Math.round(done / pl.items.length * 100) : 0}%"></i></div></div><b style="white-space:nowrap">${money(pl.total)}</b></a>`; }).join('')}</div>` : emptyBox('لا توجد خطط علاج', 'file')}</div>`;
}
window.planEditor = async (id, patientId, preset) => {
  const L = await lookups();
  const pl = id ? await api('/plans/' + id) : { title: preset?.title || 'خطة علاج', items: preset?.items || [{ phase: 1 }], discount: 0, doctor_id: state.me.role === 'doctor' ? state.me.id : '' };
  const row = (it = {}) => `<tr data-done="${it.done ? 1 : 0}"><td><select name="phase" style="width:62px">${[1, 2, 3, 4, 5].map((n) => `<option ${Number(it.phase || 1) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></td>
    <td><select name="service_id" style="min-width:130px">${opts(L.services.filter((s) => s.active), it.service_id || '', undefined, 'بند حر')}</select><input name="description" value="${esc(it.description || '')}" placeholder="الوصف" style="margin-top:4px"></td>
    <td><input name="tooth" value="${esc(it.tooth || '')}" dir="ltr" style="width:58px" placeholder="سن"></td><td><input name="qty" type="number" min="1" value="${it.qty || 1}" style="width:58px"></td>
    <td><input name="price" type="number" min="0" step="0.01" value="${it.price ?? ''}" style="width:92px"></td><td><button type="button" class="btn sm ghost" onclick="this.closest('tr').remove();planSum()">${ic('x')}</button></td></tr>`;
  modal(`<h2>${id ? 'تعديل خطة العلاج' : 'خطة علاج جديدة'}</h2>${id && pl.signature ? '<div class="note mb"><div>هذه الخطة موقّعة. أي تغيير في البنود أو الأسعار يلغي التوقيع ويحتاج توقيعاً جديداً.</div></div>' : ''}<form id="plf">
    <div class="grid g2" style="gap:10px"><div class="field"><label>عنوان الخطة</label><input name="title" value="${esc(pl.title)}" required></div><div class="field"><label>الطبيب</label><select name="doctor_id">${opts(L.doctors, pl.doctor_id || '', undefined, 'اختر')}</select></div></div>
    <div class="table-wrap"><table class="rxt plan-t"><thead><tr><th>المرحلة</th><th>الخدمة</th><th>السن</th><th>الكمية</th><th>السعر</th><th></th></tr></thead><tbody id="pli">${pl.items.map(row).join('')}</tbody></table></div>
    <button type="button" class="btn sm ghost" id="pladd">${ic('plus')}بند</button>
    <div class="grid g2" style="gap:10px;margin-top:10px"><div class="field"><label>ملاحظات للمريض</label><input name="notes" value="${esc(pl.notes || '')}"></div><div class="field"><label>خصم (ر.س)</label><input name="discount" type="number" min="0" step="0.01" value="${pl.discount || 0}"></div></div>
    <div class="row between"><span class="muted">الإجمالي قبل الضريبة</span><b id="plsum" style="font-size:18px"></b></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`, true);
  const f = $('#plf');
  window.planSum = () => { let s = 0; $$('#pli tr').forEach((tr) => { s += (Number(tr.querySelector('[name=qty]').value) || 1) * (Number(tr.querySelector('[name=price]').value) || 0); }); $('#plsum').innerHTML = money(Math.max(0, s - (Number(f.discount.value) || 0))); };
  const wire = () => $$('#pli tr').forEach((tr) => {
    const sel = tr.querySelector('[name=service_id]');
    sel.onchange = () => { const s = L.services.find((x) => String(x.id) === sel.value); if (s) { tr.querySelector('[name=description]').value = s.name; tr.querySelector('[name=price]').value = s.price; } planSum(); };
    tr.querySelectorAll('input').forEach((i) => (i.oninput = planSum));
  });
  wire(); planSum(); f.discount.oninput = planSum;
  $('#pladd').onclick = () => { $('#pli').insertAdjacentHTML('beforeend', row({ phase: ($$('#pli tr').length ? $$('#pli tr [name=phase]').pop().value : 1) })); wire(); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const items = $$('#pli tr').map((tr) => Object.fromEntries(['phase', 'service_id', 'description', 'tooth', 'qty', 'price'].map((k) => [k, tr.querySelector(`[name=${k}]`).value.trim()]).concat([['done', tr.dataset.done === '1']]))).filter((it) => it.description);
    if (!items.length) return toast('أضف بنداً واحداً على الأقل', true);
    const body = { title: f.title.value, doctor_id: f.doctor_id.value || null, notes: f.notes.value, discount: f.discount.value, items };
    try {
      if (id) { const r = await api('/plans/' + id, { method: 'PUT', body }); if (r.resigned) toast('تم الحفظ، والخطة تحتاج توقيعاً جديداً'); else toast('تم الحفظ'); planView(id); }
      else { const r = await api('/plans', { body: { ...body, patient_id: patientId } }); toast('تم إنشاء الخطة'); planView(r.id); }
      if (state.ptab === 'plans' || state.ptab === 'teeth') patientTab(state.ptab, state.curPatient);
    } catch (err) { fail(err); }
  };
};
window.planView = async (id) => {
  const pl = await api('/plans/' + id);
  const phases = [...new Set(pl.items.map((i) => i.phase))];
  const canEdit = can('admin', 'doctor', 'reception');
  const signed = pl.status === 'accepted' || pl.status === 'done';
  modal(`<div class="row between nowrap" style="margin-bottom:8px"><h2 style="margin:0">${esc(pl.title)}</h2>${badge(PLAN_ST, pl.status)}</div>
    <div class="muted small">${esc(pl.patient_name)} · ${esc(pl.doctor_name || '')} · ${fmtDate(pl.created_at)}</div>${pl.notes ? `<p class="small">${esc(pl.notes)}</p>` : ''}
    ${phases.map((ph) => { const its = pl.items.filter((i) => i.phase === ph); const open = its.filter((i) => !i.done);
      return `<div class="row between" style="margin-top:14px"><b class="small">المرحلة <span class="num">${ph}</span></b>${signed && open.length && can('admin', 'reception', 'accountant') ? `<button class="btn sm soft" onclick="planInvoice(${pl.id},[${open.map((i) => i.id).join(',')}])">${ic('inv')}فاتورة المرحلة</button>` : ''}</div>
      <div class="list">${its.map((i) => `<div><label class="check" style="margin:0"><input type="checkbox" ${i.done ? 'checked' : ''} ${canEdit ? `onchange="planItemDone(${i.id},this.checked)"` : 'disabled'}></label><div class="grow">${esc(i.description)}${i.tooth ? ` <span class="badge plain num">سن ${esc(i.tooth)}</span>` : ''}${i.qty > 1 ? ` <span class="xs muted">× <span class="num">${i.qty}</span></span>` : ''}</div><b>${money(i.qty * i.price)}</b></div>`).join('')}</div>`; }).join('')}
    <table class="totals" style="margin-top:14px"><tbody><tr><td>المجموع</td><td>${money(pl.subtotal)}</td></tr>${pl.discount ? `<tr><td>الخصم</td><td>${money(pl.discount)}</td></tr>` : ''}<tr class="grand"><td>الإجمالي قبل الضريبة</td><td>${money(pl.total)}</td></tr></tbody></table>
    ${pl.signature ? `<div class="sig-show"><img src="${pl.signature}" alt=""><div class="xs muted">وقّع <b>${esc(pl.signed_name)}</b> · <span class="num">${esc(pl.signed_at)}</span></div></div>` : ''}
    <div class="modal-foot">${!signed && canEdit ? `<button class="btn primary" onclick="planSign(${pl.id})">${ic('edit')}توقيع المريض الآن</button><button class="btn" onclick="planSend(${pl.id})">${ic('wa')}إرسال للمريض</button>` : ''}
      ${canEdit ? `<button class="btn" onclick="planEditor(${pl.id})">${ic('edit')}تعديل</button>` : ''}<button class="btn" onclick="planPrint(${pl.id})">${ic('print')}طباعة</button><button class="btn ghost" onclick="closeModal()">إغلاق</button></div>`, true);
};
window.planItemDone = async (id, done) => { try { await api('/plan-items/' + id, { method: 'PATCH', body: { done } }); } catch (e) { fail(e); } };
window.planSend = async (id) => {
  try {
    const pl = await api('/plans/' + id);
    const { token } = await api(`/plans/${id}/send`, { body: {} });
    window.open(waLink(pl.phone, `مرحباً ${firstOf(pl.patient_name)}، هذه خطة العلاج وعرض السعر من ${state.clinic.name}: ${pubUrl('/plan/' + token)}\nيمكنك مراجعتها والموافقة عليها بالتوقيع من نفس الرابط.`), '_blank');
    planView(id);
  } catch (e) { fail(e); }
};
window.planSign = async (id) => {
  const pl = await api('/plans/' + id);
  modal(`<h2>توقيع خطة العلاج</h2><p class="muted small" style="margin-top:-6px">${esc(pl.title)} · الإجمالي ${money(pl.total)} قبل الضريبة</p>
    <div class="field"><label>اسم الموقّع</label><input id="snm" value="${esc(pl.patient_name)}"></div>${sigBox()}
    <div class="modal-foot"><button class="btn primary" id="sok">أوافق على الخطة</button><button class="btn ghost" onclick="planView(${id})">رجوع</button></div>`);
  const pad = mountSig();
  $('#sok').onclick = async () => { if (pad.empty()) return toast('وقّع داخل المربع أولاً', true); try { await api(`/plans/${id}/sign`, { body: { name: $('#snm').value, signature: pad.toDataURL() } }); toast('تم التوقيع'); planView(id); if (state.ptab === 'plans') patientTab('plans', state.curPatient); } catch (e) { fail(e); } };
};
window.planInvoice = async (id, itemIds) => {
  if (!confirm('إصدار فاتورة لبنود هذه المرحلة؟')) return;
  try { const r = await api(`/plans/${id}/invoice`, { body: { item_ids: itemIds } }); for (const it of itemIds) await api('/plan-items/' + it, { method: 'PATCH', body: { done: true } }); closeModal(); toast('تم إصدار الفاتورة'); location.hash = '#/invoice/' + r.id; } catch (e) { fail(e); }
};
window.planPrint = async (id) => {
  const pl = await api('/plans/' + id), c = state.clinic;
  printHtml(`<div class="sheet"><div class="top"><div><h1>${esc(c.name)}</h1><div class="small muted">${esc(c.address || '')} ${esc(c.city || '')} · <span class="num">${esc(c.phone || '')}</span></div></div></div>
    <h2 style="text-align:center">${esc(pl.title)}</h2><p class="small">المريض: <b>${esc(pl.patient_name)}</b> · ملف <span class="num">${pl.file_no}</span> · ${esc(pl.doctor_name || '')} · ${fmtDate(pl.created_at)}</p>
    <table><thead><tr><th>المرحلة</th><th>البند</th><th>السن</th><th>الكمية</th><th>السعر</th></tr></thead><tbody>${pl.items.map((i) => `<tr><td class="num">${i.phase}</td><td>${esc(i.description)}</td><td class="num">${esc(i.tooth || '')}</td><td class="num">${i.qty}</td><td>${money(i.qty * i.price)}</td></tr>`).join('')}</tbody></table>
    <table class="totals" style="margin-top:12px"><tbody><tr><td>المجموع</td><td>${money(pl.subtotal)}</td></tr>${pl.discount ? `<tr><td>الخصم</td><td>${money(pl.discount)}</td></tr>` : ''}<tr class="grand"><td>الإجمالي قبل الضريبة</td><td>${money(pl.total)}</td></tr></tbody></table>
    ${pl.notes ? `<p>${esc(pl.notes)}</p>` : ''}${pl.signature ? `<div class="sig-show"><img src="${pl.signature}" alt=""><div class="small">${esc(pl.signed_name)} · <span class="num">${esc(pl.signed_at)}</span></div></div>` : '<div style="margin-top:50px">توقيع المريض: ______________</div>'}</div>`);
};

/* ---------- 112 signed consents ---------- */
async function consentsTab(p) {
  const list = await api(`/patients/${p.id}/consents`);
  return `<div class="card"><div class="card-h"><h2>الموافقات الموقّعة</h2><button class="btn primary sm" onclick="consentForm(${p.id})">${ic('edit')}موافقة جديدة</button></div>
    ${p.photo_consent ? '' : '<div class="note mb"><div>لم يوقّع المريض موافقة التصوير بعد، وهي مطلوبة قبل صور قبل وبعد.</div></div>'}
    ${list.length ? `<div class="list">${list.map((c) => `<a onclick="consentView(${c.id})" style="cursor:pointer;color:inherit"><div class="chip-ic c-green" style="width:36px;height:36px">${ic('shield')}</div><div class="grow"><b>${esc(c.title)}</b><div class="xs muted">وقّع ${esc(c.signed_name)} · ${fmtDate(c.signed_at)}${c.witness ? ' · بحضور ' + esc(c.witness) : ''}</div></div>${ic('left')}</a>`).join('')}</div>` : emptyBox('لا توجد موافقات موقّعة', 'shield')}</div>`;
}
window.consentForm = async (pid, preferPhoto) => {
  const [templates, d] = await Promise.all([api('/consent-templates'), api('/patients/' + pid)]);
  if (!templates.length) return toast('أضف نماذج الموافقات من الإعدادات أولاً', true);
  const p = d.patient;
  const pre = preferPhoto ? templates.find((t) => t.title.includes('تصوير')) : null;
  modal(`<h2>${ic('shield')}موافقة جديدة</h2><div class="field"><label>النموذج</label><select id="ctp">${templates.map((t) => `<option value="${t.id}" ${pre && pre.id === t.id ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}</select></div>
    <div class="consent-text" id="ctx" data-noi18n></div>
    <div class="field"><label>اسم الموقّع</label><input id="cnm" value="${esc(p.name)}"></div>${sigBox()}
    <div class="xs muted">يحفظ النص كما هو وقت التوقيع، ولا يتغير لو عُدّل النموذج لاحقاً.</div>
    <div class="modal-foot"><button class="btn primary" id="cok">حفظ الموافقة الموقّعة</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div>`, true);
  const show = () => { const t = templates.find((x) => String(x.id) === $('#ctp').value); $('#ctx').textContent = t.body.replaceAll('{name}', p.name).replaceAll('{date}', todayStr()); };
  show(); $('#ctp').onchange = show;
  const pad = mountSig();
  $('#cok').onclick = async () => {
    if (pad.empty()) return toast('وقّع داخل المربع أولاً', true);
    const t = templates.find((x) => String(x.id) === $('#ctp').value);
    try { await api(`/patients/${pid}/consents`, { body: { template_id: t.id, signed_name: $('#cnm').value, signature: pad.toDataURL(), photo: t.title.includes('تصوير') } }); closeModal(); toast('تم حفظ الموافقة'); route(); } catch (e) { fail(e); }
  };
};
window.consentView = async (id) => {
  const c = await api('/consents/' + id);
  const html = `<h2>${esc(c.title)}</h2><div class="consent-text" data-noi18n>${esc(c.body)}</div><div class="sig-show"><img src="${c.signature}" alt=""><div class="xs muted">وقّع <b>${esc(c.signed_name)}</b> · <span class="num">${esc(c.signed_at)}</span>${c.witness ? ' · بحضور ' + esc(c.witness) : ''}</div></div>`;
  modal(`${html}<div class="modal-foot"><button class="btn" id="cpr">${ic('print')}طباعة</button><button class="btn ghost" onclick="closeModal()">إغلاق</button></div>`);
  $('#cpr').onclick = () => printHtml(`<div class="sheet"><div class="top"><div><h1>${esc(state.clinic.name)}</h1></div></div><p class="small">المريض: <b>${esc(c.patient_name)}</b> · ملف <span class="num">${c.file_no}</span> · هوية <span class="num">${esc(c.national_id || '')}</span></p>${html}</div>`);
};

/* ---------- 107 dental chart ---------- */
const TOOTH = { healthy: ['سليم', '#ffffff'], caries: ['تسوس', '#fecaca'], filling: ['حشوة', '#bfdbfe'], root_canal: ['علاج عصب', '#ddd6fe'], crown: ['تاج', '#fde68a'], missing: ['مفقود', '#e5e7eb'], implant: ['زراعة', '#99f6e4'], bridge: ['جسر', '#fed7aa'], extract: ['يحتاج خلع', '#fca5a5'] };
const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28], LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
function toothSvg(n, t, lower) {
  const molar = n % 10 >= 6, premolar = n % 10 >= 4 && !molar;
  const w = molar ? 34 : premolar ? 28 : 24;
  const st = t ? t.condition : 'healthy';
  const fill = TOOTH[st][1];
  const crown = lower ? `M2 18 Q2 4 ${w / 2} 4 Q${w - 2} 4 ${w - 2} 18 L${w - 3} 30 Q${w / 2} 34 3 30 Z` : `M3 6 Q${w / 2} 2 ${w - 3} 6 L${w - 2} 18 Q${w - 2} 32 ${w / 2} 32 Q2 32 2 18 Z`;
  return `<button type="button" class="tooth ${st}" data-tooth="${n}" title="${n}${t && t.notes ? ' · ' + esc(t.notes) : ''}" style="width:${Math.round(w * 1.45) + 4}px">
    ${lower ? `<span class="num">${n}</span>` : ''}<svg viewBox="0 0 ${w} 36" width="${Math.round(w * 1.45)}" height="52"><path d="${crown}" fill="${fill}" stroke="${st === 'missing' ? '#94a3b8' : '#64748b'}" stroke-width="1.4" ${st === 'missing' ? 'stroke-dasharray="3 2"' : ''}/>
    ${st === 'extract' ? `<path d="M5 8 L${w - 5} 28 M${w - 5} 8 L5 28" stroke="#dc2626" stroke-width="2"/>` : ''}${st === 'implant' ? `<path d="M${w / 2} 10 V30 M${w / 2 - 5} 15 H${w / 2 + 5} M${w / 2 - 5} 21 H${w / 2 + 5}" stroke="#0f766e" stroke-width="1.6"/>` : ''}${st === 'root_canal' ? `<path d="M${w / 2} 8 V28" stroke="#7c3aed" stroke-width="2"/>` : ''}</svg>${lower ? '' : `<span class="num">${n}</span>`}</button>`;
}
async function teethTab(p) {
  const teeth = await api(`/patients/${p.id}/teeth`);
  state.cache.teeth = Object.fromEntries(teeth.map((t) => [t.tooth, t]));
  const T = state.cache.teeth;
  const counts = Object.keys(TOOTH).map((k) => [k, teeth.filter((t) => t.condition === k).length]).filter(([k, n]) => n && k !== 'healthy');
  return `<div class="card"><div class="card-h"><h2>مخطط الأسنان</h2><div class="row" style="gap:6px">${counts.map(([k, n]) => `<span class="badge plain"><i class="dot" style="background:${TOOTH[k][1]}"></i>${TOOTH[k][0]} <span class="num">${n}</span></span>`).join('')}</div></div>
    <div class="teeth" dir="ltr"><div class="arch">${UPPER.map((n) => toothSvg(n, T[n])).join('')}</div><div class="arch-sep"><span>يمين المريض</span><span>يسار المريض</span></div><div class="arch">${LOWER.map((n) => toothSvg(n, T[n], true)).join('')}</div></div>
    <div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap">${Object.entries(TOOTH).map(([k, v]) => `<span class="xs"><i class="dot" style="background:${v[1]};border:1px solid #94a3b8"></i>${v[0]}</span>`).join('')}</div>
    <div class="xs muted" style="margin-top:8px">اضغط على أي سن لتسجيل حالته أو إضافة علاج له في خطة العلاج. الترقيم بنظام FDI.</div></div>
    ${teeth.filter((t) => t.notes).length ? `<div class="card mt"><div class="card-h"><h2>ملاحظات الأسنان</h2></div><div class="list">${teeth.filter((t) => t.notes).sort((a, b) => a.tooth - b.tooth).map((t) => `<div><span class="badge plain num">${t.tooth}</span><div class="grow">${esc(t.notes)}<div class="xs muted">${TOOTH[t.condition][0]} · ${esc(t.updated_by || '')} · ${fmtShort(t.updated_at)}</div></div></div>`).join('')}</div></div>` : ''}`;
}
afterTab.teeth = (p) => $$('.tooth').forEach((b) => (b.onclick = () => toothForm(p, b.dataset.tooth)));
window.toothForm = async (p, n) => {
  const L = await lookups();
  const t = state.cache.teeth[n] || {};
  const canEdit = can('admin', 'doctor');
  modal(`<h2>السن <span class="num">${n}</span></h2><form id="tf"><div class="field"><label>الحالة</label><div class="chips-pick">${Object.entries(TOOTH).map(([k, v]) => `<label><input type="radio" name="condition" value="${k}" ${(t.condition || 'healthy') === k ? 'checked' : ''} ${canEdit ? '' : 'disabled'}><span><i class="dot" style="background:${v[1]};border:1px solid #94a3b8"></i>${v[0]}</span></label>`).join('')}</div></div>
    <div class="field"><label>ملاحظة</label><input name="notes" value="${esc(t.notes || '')}" ${canEdit ? '' : 'disabled'}></div>
    <div class="card soft-card"><b class="small">${ic('plus')}إضافة علاج لهذا السن في خطة العلاج</b><div class="grid g2" style="gap:10px;margin-top:8px"><div class="field" style="margin:0"><label>العلاج</label><select name="service_id">${opts(L.services.filter((s) => s.active), '', (s) => `${s.name} (${s.price})`, 'بدون')}</select></div><div class="field" style="margin:0"><label>المرحلة</label><select name="phase">${[1, 2, 3].map((x) => `<option>${x}</option>`).join('')}</select></div></div></div>
    <div class="modal-foot">${canEdit ? '<button class="btn primary">حفظ</button>' : ''}<button type="button" class="btn ghost" onclick="closeModal()">إغلاق</button></div></form>`);
  $('#tf').onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    try {
      await api(`/patients/${p.id}/teeth/${n}`, { method: 'PUT', body: { condition: e.target.querySelector('[name=condition]:checked').value, notes: d.notes } });
      if (d.service_id) {
        const s = L.services.find((x) => String(x.id) === d.service_id);
        const plans = await api(`/patients/${p.id}/plans`);
        const draft = plans.find((x) => x.status === 'draft');
        const item = { phase: d.phase, service_id: s.id, description: s.name, tooth: n, qty: 1, price: s.price };
        if (draft) { const full = await api('/plans/' + draft.id); await api('/plans/' + draft.id, { method: 'PUT', body: { items: [...full.items, item] } }); }
        else await api('/plans', { body: { patient_id: p.id, title: 'خطة علاج الأسنان', items: [item] } });
        toast(`تمت إضافة ${s.name} للسن ${n} في خطة العلاج`);
      } else toast('تم الحفظ');
      closeModal(); patientTab('teeth', p);
    } catch (err) { fail(err); }
  };
};

/* ---------- 109 face and body map ---------- */
const FACE_SVG = `<ellipse cx="50" cy="48" rx="31" ry="40" fill="#fdf2e9" stroke="#c9a88a" stroke-width="1"/><path d="M19 40 Q17 20 35 12 Q50 6 65 12 Q83 20 81 40" fill="none" stroke="#a3826a" stroke-width="1"/>
  <path d="M30 33 Q37 29 44 33 M56 33 Q63 29 70 33" stroke="#8b6b55" stroke-width="1.6" fill="none"/><ellipse cx="37" cy="40" rx="6" ry="2.8" fill="#fff" stroke="#8b6b55" stroke-width=".8"/><ellipse cx="63" cy="40" rx="6" ry="2.8" fill="#fff" stroke="#8b6b55" stroke-width=".8"/>
  <circle cx="37" cy="40" r="1.6" fill="#5b4636"/><circle cx="63" cy="40" r="1.6" fill="#5b4636"/><path d="M50 42 L46 57 Q50 60 54 57" stroke="#b08d74" stroke-width="1" fill="none"/><path d="M40 69 Q50 64 60 69 Q50 76 40 69 Z" fill="#e7a9a0" stroke="#c58378" stroke-width=".8"/><path d="M19 48 Q15 52 19 58 M81 48 Q85 52 81 58" stroke="#c9a88a" fill="none"/>`;
const BODY_SVG = `<g fill="#fdf2e9" stroke="#c9a88a" stroke-width="1"><circle cx="50" cy="10" r="7"/><path d="M38 20 Q50 16 62 20 L65 50 Q50 54 35 50 Z"/><path d="M38 21 L28 46 L31 47 L40 27 Z M62 21 L72 46 L69 47 L60 27 Z"/><path d="M36 50 L39 95 L46 95 L49 54 Z M64 50 L61 95 L54 95 L51 54 Z"/></g>`;
const mapSvg = (kind, points, cls = '') => `<svg viewBox="0 0 100 100" class="map-svg ${cls}" data-map="${kind}">${kind === 'face' ? FACE_SVG : BODY_SVG}${points.map((pt, i) => `<g class="pt" data-i="${i}"><circle cx="${pt.x}" cy="${pt.y}" r="3.1" fill="${pt.product.includes('فيلر') ? '#8b5cf6' : pt.product.includes('ليزر') ? '#f59e0b' : '#0d9488'}" stroke="#fff" stroke-width=".8"/><text x="${pt.x}" y="${pt.y + 1.1}" text-anchor="middle" font-size="3" fill="#fff" font-weight="700">${pt.qty || ''}</text></g>`).join('')}</svg>`;
async function mapTab(p) {
  const maps = await api(`/patients/${p.id}/maps`);
  state.mapDraft = state.mapDraft && state.mapDraft.patient === p.id ? state.mapDraft : { patient: p.id, map: 'face', points: [] };
  const D = state.mapDraft;
  const sum = (pts) => Object.entries(pts.reduce((o, pt) => { const k = `${pt.product} (${pt.unit})`; o[k] = (o[k] || 0) + Number(pt.qty || 0); return o; }, {})).map(([k, v]) => `<span class="badge plain">${esc(k)}: <b class="num">${v}</b></span>`).join(' ');
  return `<div class="grid g21"><div class="card"><div class="card-h"><h2>خريطة الحقن والليزر</h2><div class="seg">${[['face', 'الوجه'], ['body', 'الجسم']].map(([k, l]) => `<a class="${D.map === k ? 'active' : ''}" onclick="state.mapDraft.map='${k}';state.mapDraft.points=[];patientTab('map',state.curPatient)">${l}</a>`).join('')}</div></div>
      <div class="map-wrap">${mapSvg(D.map, D.points, 'edit')}</div>
      <div class="xs muted" style="text-align:center">${can('admin', 'doctor') ? 'اضغط على مكان الحقن أو الجلسة لإضافة نقطة بالمادة والكمية' : ''}</div>
      ${D.points.length ? `<div class="list" style="margin-top:10px">${D.points.map((pt, i) => `<div><span class="badge plain num">${i + 1}</span><div class="grow">${esc(pt.product)} · <b class="num">${pt.qty}</b> ${esc(pt.unit)}${pt.note ? ` <span class="xs muted">${esc(pt.note)}</span>` : ''}</div><button class="btn sm ghost" onclick="state.mapDraft.points.splice(${i},1);patientTab('map',state.curPatient)">${ic('x')}</button></div>`).join('')}</div>
        <div class="row between" style="margin-top:10px"><div>${sum(D.points)}</div><button class="btn primary" onclick="saveMap()">${ic('check')}حفظ الجلسة</button></div>` : ''}</div>
    <div class="card"><div class="card-h"><h2>الجلسات السابقة</h2></div>${maps.length ? `<div class="maps-hist">${maps.map((m) => `<div class="mh"><div class="mh-svg">${mapSvg(m.map, m.points)}</div><div class="grow"><b>${fmtDate(m.created_at)}</b><div class="xs muted">${esc(m.user_name || '')}</div><div style="margin-top:4px">${sum(m.points)}</div>${m.notes ? `<div class="xs" style="margin-top:4px">${esc(m.notes)}</div>` : ''}</div></div>`).join('')}</div>` : emptyBox('لا توجد جلسات مسجلة', 'heart')}</div></div>`;
}
afterTab.map = () => {
  const svg = $('.map-svg.edit');
  if (!svg || !can('admin', 'doctor')) return;
  svg.onclick = (e) => {
    const r = svg.getBoundingClientRect();
    const x = Math.round((e.clientX - r.left) / r.width * 1000) / 10, y = Math.round((e.clientY - r.top) / r.height * 1000) / 10;
    const last = state.mapDraft.points[state.mapDraft.points.length - 1] || {};
    modal(`<h2>نقطة جديدة</h2><form id="mpf"><div class="grid g2" style="gap:10px"><div class="field"><label>المادة أو الجلسة</label><input name="product" list="prods" value="${esc(last.product || 'بوتوكس')}" required><datalist id="prods">${['بوتوكس', 'فيلر', 'ليزر', 'ميزوثيرابي', 'بلازما', 'إبر نضارة'].map((x) => `<option>${x}</option>`).join('')}</datalist></div>
      <div class="field"><label>الكمية</label><input name="qty" type="number" min="0" step="0.1" value="${last.qty || 4}" required></div><div class="field"><label>الوحدة</label><select name="unit">${['وحدة', 'مل', 'نبضة', 'جلسة'].map((u) => `<option ${last.unit === u ? 'selected' : ''}>${u}</option>`).join('')}</select></div><div class="field"><label>ملاحظة</label><input name="note" placeholder="مثل: الجبهة يمين"></div></div>
      <div class="modal-foot"><button class="btn primary">إضافة</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
    $('#mpf').onsubmit = (ev) => { ev.preventDefault(); const d = formData(ev.target); state.mapDraft.points.push({ x, y, ...d, qty: Number(d.qty) }); closeModal(); patientTab('map', state.curPatient); };
  };
};
window.saveMap = async () => {
  const notes = prompt('ملاحظة على الجلسة (اختياري)') || '';
  try { await api(`/patients/${state.curPatient.id}/maps`, { body: { map: state.mapDraft.map, points: state.mapDraft.points, notes, visit_id: state.curVisit && state.curVisit.patient_id === state.curPatient.id ? state.curVisit.id : null } }); state.mapDraft.points = []; toast('تم حفظ الجلسة'); patientTab('map', state.curPatient); } catch (e) { fail(e); }
};

/* ---------- 108 before/after photos ---------- */
state.photoUrls = state.photoUrls || {};
async function photoUrl(id) {
  if (state.photoUrls[id]) return state.photoUrls[id];
  const res = await fetch((window.API_BASE || '') + '/api/attachments/' + id, { headers: { Authorization: 'Bearer ' + state.token } });
  if (!res.ok) throw new Error('تعذر فتح الصورة');
  return (state.photoUrls[id] = URL.createObjectURL(await res.blob()));
}
const STAGE = { before: ['قبل', 'b-warn'], progress: ['أثناء العلاج', 'b-info'], after: ['بعد', 'b-ok'] };
async function photosTab(p) {
  const d = await api(`/patients/${p.id}/photos`);
  state.cache.photos = d.photos;
  if (!d.consent) return `<div class="card">${emptyBox('يلزم توقيع المريض على موافقة التصوير قبل حفظ أي صور', 'shield')}<div style="text-align:center"><button class="btn primary" onclick="consentForm(${p.id},true)">${ic('edit')}توقيع موافقة التصوير</button></div></div>`;
  const areas = [...new Set(d.photos.map((x) => x.area || 'عام'))];
  return `<div class="card"><div class="card-h"><h2>صور قبل وبعد</h2><div class="row" style="gap:6px">${d.photos.length > 1 ? `<button class="btn sm" onclick="photoCompare()">${ic('board')}مقارنة</button>` : ''}<button class="btn sm" onclick="photoCapture()">${ic('phone')}تصوير بنفس الزاوية</button><label class="btn primary sm">${ic('plus')}رفع صورة<input type="file" accept="image/*" capture="environment" hidden onchange="photoUpload(this.files[0])"></label></div></div>
    ${d.photos.length ? areas.map((ar) => `<div class="xs muted" style="font-weight:600;margin:10px 0 6px">${esc(ar)}</div><div class="ph-grid">${d.photos.filter((x) => (x.area || 'عام') === ar).map((x) => `<figure class="ph" onclick="openAttachment(${x.id})"><img data-photo="${x.id}" alt=""><figcaption>${badge(STAGE, x.stage)}<span class="xs">${fmtShort(x.taken_on)}</span></figcaption></figure>`).join('')}</div>`).join('')
      : emptyBox('لا توجد صور بعد. ابدأ بصورة "قبل" لكل منطقة علاج.', 'file')}</div>`;
}
afterTab.photos = () => $$('img[data-photo]').forEach(async (img) => { try { img.src = await photoUrl(img.dataset.photo); } catch (e) { /* leave empty */ } });
const PHOTO_AREAS = ['الوجه', 'الجبهة', 'حول العين', 'الشفايف', 'الذقن', 'الرقبة', 'اليدين', 'الإبط', 'الساقين', 'الأسنان', 'الظهر'];
function photoMeta(onDone, preset = {}) {
  modal(`<h2>بيانات الصورة</h2><form id="phf"><div class="grid g2" style="gap:10px"><div class="field"><label>المنطقة</label><input name="area" list="phareas" value="${esc(preset.area || '')}" required><datalist id="phareas">${PHOTO_AREAS.map((a) => `<option>${a}</option>`).join('')}</datalist></div>
    <div class="field"><label>المرحلة</label><select name="stage">${Object.entries(STAGE).map(([k, v]) => `<option value="${k}" ${preset.stage === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></div><div class="field"><label>تاريخ التصوير</label><input type="date" name="taken_on" value="${todayStr()}"></div></div>
    <div class="modal-foot"><button class="btn primary">حفظ الصورة</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#phf').onsubmit = (e) => { e.preventDefault(); onDone(formData(e.target)); };
}
async function shrink(blob, max = 1600) {
  const img = await createImageBitmap(blob);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}
async function sendPhoto(data, meta) {
  await api(`/patients/${state.curPatient.id}/attachments`, { body: { name: `${meta.area}-${meta.stage}-${meta.taken_on}.jpg`, mime: 'image/jpeg', data, kind: 'photo', ...meta } });
  closeModal(); toast('تم حفظ الصورة'); patientTab('photos', state.curPatient);
}
window.photoUpload = (file) => { if (!file) return; photoMeta(async (meta) => { try { await sendPhoto(await shrink(file), meta); } catch (e) { fail(e); } }); };
// Camera with the last photo of the same area as a see-through guide, so after-photos match the angle.
window.photoCapture = async () => {
  const photos = state.cache.photos || [];
  const areas = [...new Set(photos.map((x) => x.area).filter(Boolean))];
  modal(`<h2>${ic('phone')}تصوير بنفس الزاوية</h2><div class="row" style="gap:8px;margin-bottom:8px"><select id="cga" style="max-width:200px">${areas.map((a) => `<option>${esc(a)}</option>`).join('')}<option value="">بدون صورة إرشادية</option></select><label class="xs muted row nowrap" style="gap:6px">الشفافية <input type="range" id="cgo" min="0" max="80" value="40"></label></div>
    <div class="cam"><video id="cv" playsinline autoplay muted></video><img id="cg" alt=""></div>
    <div class="xs muted" style="margin-top:6px">طابق الصورة الإرشادية مع المريض ثم التقط.</div>
    <div class="modal-foot"><button class="btn primary" id="csnap">${ic('check')}التقاط</button><button class="btn ghost" id="ccl">إغلاق</button></div>`, true);
  let stream;
  const stop = () => stream && stream.getTracks().forEach((t) => t.stop());
  $('#ccl').onclick = () => { stop(); closeModal(); };
  const guide = async () => { const a = $('#cga').value; const last = photos.filter((x) => x.area === a).pop(); $('#cg').src = last ? await photoUrl(last.id) : ''; $('#cg').style.display = last ? '' : 'none'; };
  $('#cga').onchange = guide; $('#cgo').oninput = (e) => ($('#cg').style.opacity = e.target.value / 100);
  $('#cg').style.opacity = 0.4; guide();
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); $('#cv').srcObject = stream; }
  catch (e) { toast('تعذر فتح الكاميرا. استخدم "رفع صورة" بدلاً منها.', true); }
  $('#csnap').onclick = async () => {
    const v = $('#cv'); if (!v.videoWidth) return toast('الكاميرا غير جاهزة', true);
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
    stop();
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    const area = $('#cga').value;
    photoMeta(async (meta) => { try { await sendPhoto(await shrink(blob), meta); } catch (e) { fail(e); } }, { area, stage: 'after' });
  };
};
window.photoCompare = async () => {
  const photos = state.cache.photos;
  const label = (x) => `${x.area || 'عام'} · ${(STAGE[x.stage] || ['صورة'])[0]} · ${x.taken_on}`;
  const firstB = photos.find((x) => x.stage === 'before') || photos[0];
  const lastA = [...photos].reverse().find((x) => x.stage === 'after' && x.area === firstB.area) || photos[photos.length - 1];
  modal(`<h2>${ic('board')}مقارنة قبل وبعد</h2><div class="grid g2" style="gap:10px"><div class="field"><label>الصورة الأولى</label><select id="pa">${photos.map((x) => `<option value="${x.id}" ${x.id === firstB.id ? 'selected' : ''}>${esc(label(x))}</option>`).join('')}</select></div><div class="field"><label>الصورة الثانية</label><select id="pb">${photos.map((x) => `<option value="${x.id}" ${x.id === lastA.id ? 'selected' : ''}>${esc(label(x))}</option>`).join('')}</select></div></div>
    <div class="cmp" id="cmp" dir="ltr"><img id="ia" alt=""><div class="cmp-top" id="ct"><img id="ib" alt=""></div><div class="cmp-bar" id="cb"></div><span class="cmp-l">قبل</span><span class="cmp-r">بعد</span></div>
    <input type="range" id="cr" dir="ltr" min="0" max="100" value="50" style="width:100%;margin-top:10px">
    <div class="modal-foot"><button class="btn ghost" onclick="closeModal()">إغلاق</button></div>`, true);
  const load = async () => { $('#ia').src = await photoUrl($('#pa').value); $('#ib').src = await photoUrl($('#pb').value); };
  const move = (v) => { $('#ct').style.clipPath = `inset(0 0 0 ${v}%)`; $('#cb').style.left = v + '%'; };
  $('#pa').onchange = load; $('#pb').onchange = load; $('#cr').oninput = (e) => move(e.target.value);
  const cmp = $('#cmp');
  const drag = (e) => { const r = cmp.getBoundingClientRect(); const v = Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100)); $('#cr').value = v; move(v); };
  cmp.onpointerdown = (e) => { cmp.setPointerCapture(e.pointerId); drag(e); cmp.onpointermove = drag; };
  cmp.onpointerup = () => (cmp.onpointermove = null);
  move(50); load();
};

/* ---------- visit screen extras: questionnaire, instructions ---------- */
window.visitExtras = async (v) => {
  const box = $('#vx');
  if (!box) return;
  const go = (t) => `<a class="btn sm" href="#/patient/${v.patient_id}" onclick="state.ptab='${t[0]}'">${ic(t[1])}${t[2]}</a>`;
  const quick = `<div class="card mb"><div class="card-h"><h2>أدوات الإجراء</h2></div><div class="row" style="gap:6px">${[['teeth', 'heart', 'مخطط الأسنان'], ['map', 'heart', 'خريطة الحقن'], ['photos', 'file', 'قبل وبعد'], ['plans', 'list', 'خطة العلاج'], ['consents', 'shield', 'موافقة']].map(go).join('')}</div></div>`;
  box.innerHTML = quick;
  if (!v.appointment_id) return;
  try {
    const a = await api('/appointments/' + v.appointment_id);
    if (!$('#vx')) return;
    box.innerHTML = quick + `${a.intake ? `<div class="card mb intake-card"><div class="card-h"><h2>${ic('file')}استبيان المريض</h2><span class="xs muted">${fmtShort(a.intake_at)}</span></div><dl class="dl">${intakeRows(a.intake)}</dl>
      ${can('admin', 'doctor', 'reception') && (a.intake.allergies || a.intake.chronic) ? `<button class="btn sm soft" style="margin-top:10px" onclick="applyIntake(${a.id})">نقل الحساسية والأمراض المزمنة للملف</button>` : ''}</div>` : ''}
      ${a.instructions ? `<div class="card mb"><div class="card-h"><h2>تعليمات بعد ${esc(a.service_name)}</h2></div><p class="small" data-noi18n style="white-space:pre-line">${esc(a.instructions)}</p>${waBtn(a.phone, instructionsText(a), 'إرسال للمريض بالواتساب')}</div>` : ''}`;
  } catch (e) { /* the visit works without these */ }
};
window.applyIntake = async (id) => { try { await api(`/appointments/${id}/intake/apply`, { body: {} }); toast('تم تحديث ملف المريض'); route(); } catch (e) { fail(e); } };

/* ---------- settings: rooms, packages, consent templates, services ---------- */
window.settingsExtra = async (tab) => {
  const L = await lookups(true);
  if (tab === 'rooms') {
    const all = await api('/resources');
    return `<div class="grid g2"><div class="card flush"><div class="card-h" style="padding:16px 18px 10px"><h2>الغرف والأجهزة</h2><button class="btn primary sm" onclick="resourceForm()">${ic('plus')}إضافة</button></div>
      ${all.length ? `<div class="list" style="padding:0 18px 12px">${all.map((r) => `<div><span class="chip-ic ${r.kind === 'device' ? 'c-violet' : 'c-blue'}" style="width:34px;height:34px">${ic(r.kind === 'device' ? 'heart' : 'box')}</span><div class="grow"><b>${esc(r.name)}</b><div class="xs muted">${r.kind === 'device' ? 'جهاز' : 'غرفة'}${r.active ? '' : ' · موقوف'}</div></div><button class="btn sm ghost" onclick="resourceForm(${r.id},'${esc(r.name)}','${r.kind}',${r.active})">${ic('edit')}</button></div>`).join('')}</div>` : emptyBox('لا توجد غرف أو أجهزة', 'box')}</div>
      <div><div class="card mb"><div class="card-h"><h2>غرفة كل طبيب</h2></div><p class="xs muted" style="margin-top:-6px">تظهر على شاشة الانتظار عند نداء المريض.</p>${L.doctors.map((d) => `<div class="row between nowrap" style="margin-top:8px">${who(d.name, esc(d.specialty || ''))}<input style="width:150px" value="${esc(d.room || '')}" placeholder="مثل: غرفة 2" onchange="setRoom(${d.id},this.value)"></div>`).join('')}</div>
      <div class="card"><div class="card-h"><h2>شاشة الانتظار وتسجيل الوصول</h2></div><p class="small muted">افتح شاشة الانتظار على تلفزيون الصالة، وتظهر عليها أرقام المرضى والغرفة بصوت عربي عند النداء، بدون أسماء.</p>
        <div class="row" style="gap:8px;margin-top:10px"><button class="btn primary" onclick="openTv()">${ic('board')}فتح شاشة الانتظار</button><button class="btn" onclick="checkinPoster()">${ic('print')}طباعة رمز تسجيل الوصول</button>${can('admin') ? `<button class="btn ghost" onclick="resetTv()">رابط جديد للشاشة</button>` : ''}</div></div></div></div>`;
  }
  if (tab === 'packages') {
    const types = await api('/package-types');
    state.cache.ptypes = types;
    return `<div class="card flush"><div class="card-h" style="padding:16px 18px 10px"><h2>أنواع الباقات</h2><button class="btn primary sm" onclick="ptypeForm()">${ic('plus')}باقة</button></div>
      ${types.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>الباقة</th><th>الخدمة</th><th>الجلسات</th><th>الصلاحية</th><th>السعر</th><th></th></tr></thead><tbody>${types.map((t) => `<tr><td><b>${esc(t.name)}</b> ${t.active ? '' : '<span class="badge b-bad">موقوفة</span>'}</td><td data-l="الخدمة">${esc(t.service_name || 'أي خدمة')}</td><td data-l="الجلسات" class="num">${t.sessions}</td><td data-l="الصلاحية"><span class="num">${t.valid_days}</span> يوم</td><td data-l="السعر">${money(t.price)}</td><td><button class="btn sm ghost" onclick="ptypeForm(${t.id})">${ic('edit')}</button></td></tr>`).join('')}</tbody></table></div>` : emptyBox('لا توجد باقات', 'box')}</div>`;
  }
  if (tab === 'consents') {
    const list = await api('/consent-templates');
    state.cache.ctpl = list;
    return `<div class="card flush"><div class="card-h" style="padding:16px 18px 10px"><h2>نماذج الموافقات</h2><button class="btn primary sm" onclick="ctplForm()">${ic('plus')}نموذج</button></div>
      <p class="xs muted" style="padding:0 18px">اكتب {name} لاسم المريض و{date} للتاريخ. النموذج الذي في عنوانه كلمة "تصوير" يفعّل موافقة التصوير لصور قبل وبعد.</p>
      ${list.length ? `<div class="list" style="padding:0 18px 12px">${list.map((t) => `<div><span class="chip-ic c-green" style="width:34px;height:34px">${ic('shield')}</span><div class="grow"><b>${esc(t.title)}</b><div class="xs muted clamp2" data-noi18n>${esc(t.body)}</div></div><button class="btn sm ghost" onclick="ctplForm(${t.id})">${ic('edit')}</button></div>`).join('')}</div>` : emptyBox('لا توجد نماذج', 'shield')}</div>`;
  }
  return '';
};
window.setRoom = async (id, room) => { try { await api('/users/' + id, { method: 'PUT', body: { room } }); toast('تم الحفظ'); } catch (e) { fail(e); } };
window.resetTv = async () => { if (!confirm('إنشاء رابط جديد؟ الرابط القديم سيتوقف عن العمل.')) return; try { await api('/tv/reset', { body: {} }); toast('تم إنشاء رابط جديد'); } catch (e) { fail(e); } };
window.resourceForm = (id, name = '', kind = 'room', active = 1) => {
  modal(`<h2>${id ? 'تعديل' : 'إضافة غرفة أو جهاز'}</h2><form id="rsf2"><div class="grid g2" style="gap:10px"><div class="field"><label>الاسم</label><input name="name" value="${esc(name)}" required></div><div class="field"><label>النوع</label><select name="kind"><option value="room" ${kind === 'room' ? 'selected' : ''}>غرفة</option><option value="device" ${kind === 'device' ? 'selected' : ''}>جهاز</option></select></div></div>
    ${id ? `<label class="check"><input type="checkbox" name="active" ${active ? 'checked' : ''}>مفعّل</label>` : ''}<div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#rsf2').onsubmit = async (e) => { e.preventDefault(); try { await api('/resources' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: formData(e.target) }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};
window.ptypeForm = async (id) => {
  const L = await lookups();
  const t = id ? state.cache.ptypes.find((x) => x.id === id) : { sessions: 6, valid_days: 365 };
  const v = (k) => esc(t[k] ?? '');
  modal(`<h2>${id ? 'تعديل باقة' : 'باقة جديدة'}</h2><form id="ptf"><div class="grid g2" style="gap:10px"><div class="field"><label>الاسم</label><input name="name" value="${v('name')}" required placeholder="مثل: باقة 6 جلسات ليزر"></div><div class="field"><label>الخدمة</label><select name="service_id">${opts(L.services.filter((s) => s.active), t.service_id || '', undefined, 'أي خدمة')}</select></div>
    <div class="field"><label>عدد الجلسات</label><input name="sessions" type="number" min="1" value="${v('sessions')}" required></div><div class="field"><label>الصلاحية (يوم)</label><input name="valid_days" type="number" min="1" value="${v('valid_days')}"></div><div class="field"><label>السعر قبل الضريبة (ر.س)</label><input name="price" type="number" min="0" step="0.01" value="${v('price')}" required></div></div>
    ${id ? `<label class="check"><input type="checkbox" name="active" ${t.active ? 'checked' : ''}>متاحة للبيع</label>` : ''}<div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#ptf').onsubmit = async (e) => { e.preventDefault(); try { await api('/package-types' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: formData(e.target) }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};
window.ctplForm = (id) => {
  const t = id ? state.cache.ctpl.find((x) => x.id === id) : {};
  modal(`<h2>${id ? 'تعديل نموذج' : 'نموذج موافقة جديد'}</h2><form id="ctf"><div class="field"><label>العنوان</label><input name="title" value="${esc(t.title || '')}" required></div><div class="field"><label>النص</label><textarea name="body" rows="8" required>${esc(t.body || '')}</textarea></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`, true);
  $('#ctf').onsubmit = async (e) => { e.preventDefault(); try { await api('/consent-templates' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: formData(e.target) }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};
// Services get a room or device, a consent form and after-care instructions.
window.serviceForm = async (id) => {
  const L = await lookups();
  const templates = await api('/consent-templates');
  const s = id ? L.services.find((x) => x.id === id) : { duration_min: 20, active: 1 };
  const v = (k) => esc(s[k] ?? '');
  modal(`<h2>${id ? 'تعديل خدمة' : 'خدمة جديدة'}</h2><form id="svf"><div class="grid g2" style="gap:10px">
    <div class="field"><label>اسم الخدمة</label><input name="name" value="${v('name')}" required></div><div class="field"><label>الرمز</label><input name="code" value="${v('code')}" dir="ltr"></div>
    <div class="field"><label>السعر (ر.س)</label><input name="price" type="number" min="0" step="0.01" value="${v('price')}" required></div><div class="field"><label>المدة (دقيقة)</label><input name="duration_min" type="number" min="5" value="${v('duration_min')}"></div>
    <div class="field"><label>تحجز غرفة أو جهاز</label><select name="resource_id">${opts(L.resources, s.resource_id || '', (r) => r.name, 'لا')}</select></div><div class="field"><label>نموذج الموافقة</label><select name="consent_id">${opts(templates, s.consent_id || '', (t) => t.title, 'لا يوجد')}</select></div></div>
    <div class="field"><label>تعليمات ما بعد الإجراء (ترسل للمريض بالواتساب)</label><textarea name="instructions" rows="4">${v('instructions')}</textarea></div>
    ${id ? `<label class="check"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}>مفعّلة</label>` : ''}
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`, true);
  $('#svf').onsubmit = async (e) => { e.preventDefault(); const d = formData(e.target); if (!d.resource_id) d.resource_id = null; if (!d.consent_id) d.consent_id = null; try { await api('/services' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: d }); closeModal(); toast('تم الحفظ'); await lookups(true); route(); } catch (err) { fail(err); } };
};
