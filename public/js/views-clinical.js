/* Patients, visits, lab & radiology */
routes.patients = async (view) => {
  view.innerHTML = `${pageHead('المرضى', '<span id="pcount"></span>', `<button class="btn" onclick="exportPatients()">${ic('download')}تصدير Excel</button><button class="btn primary" onclick="patientForm()">${ic('plus')}مريض جديد</button>`)}
    <div class="row mb"><div class="search" style="max-width:420px">${ic('search')}<input id="q" placeholder="بحث بالاسم، الجوال، الهوية، رقم الملف" value="${esc(state.pq || '')}"></div></div>
    <div class="card flush" id="plist"></div>`;
  const load = async () => {
    const list = await api('/patients?q=' + encodeURIComponent(state.pq || ''));
    $('#pcount').innerHTML = `<span class="num">${list.length}</span> مريض${list.length === 100 ? ' (أول 100 نتيجة)' : ''}`;
    $('#plist').innerHTML = list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>المريض</th><th>رقم الملف</th><th>الهوية</th><th>الجوال</th><th>التأمين</th><th>آخر زيارة</th></tr></thead><tbody>
      ${list.map((p) => `<tr class="click" onclick="location.hash='#/patient/${p.id}'"><td>${who(p.name, `${esc(p.gender || '')}${p.birth_date ? ' · ' + age(p.birth_date) : ''}`)}</td>
        <td data-l="رقم الملف"><span class="num">${p.file_no}</span></td><td data-l="الهوية"><span class="num">${esc(p.national_id || '')}</span></td><td data-l="الجوال"><span class="num">${esc(p.phone || '')}</span></td>
        <td data-l="التأمين">${p.insurer_name ? `<span class="badge plain b-info">${esc(p.insurer_name)}</span>` : '<span class="muted">نقدي</span>'}</td><td data-l="آخر زيارة" class="small">${p.last_visit ? fmtDate(p.last_visit) : '<span class="muted">لا يوجد</span>'}</td></tr>`).join('')}</tbody></table></div>` : emptyBox('لا يوجد مرضى مطابقون', 'users');
  };
  let t; $('#q').oninput = (e) => { state.pq = e.target.value; clearTimeout(t); t = setTimeout(load, 220); };
  await load();
};

window.patientForm = async (p = {}) => {
  closePops();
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
      <div class="field"><label>من أين عرف العيادة</label><select name="source">${srcOpts(p.source)}</select></div>
      ${p.id ? '' : `<div class="field"><label>رشّحه مريض (اختياري)</label><input id="pfref" autocomplete="off" placeholder="ابحث بالاسم أو الجوال"><input type="hidden" name="referred_by"><div id="pfrefr" class="row" style="margin-top:6px;gap:6px"></div></div>`}
    </div>
    <h3 style="margin-top:8px">التأمين</h3>
    <div class="grid g2" style="gap:10px">
      <div class="field"><label>شركة التأمين</label><select name="insurer_id">${opts(L.insurers, p.insurer_id, undefined, 'بدون تأمين (نقدي)')}</select></div>
      <div class="field"><label>رقم الوثيقة</label><input name="policy_no" value="${v('policy_no')}" dir="ltr"></div>
      <div class="field"><label>رقم العضوية</label><input name="member_no" value="${v('member_no')}" dir="ltr"></div>
      <div class="field"><label>انتهاء التأمين</label><input type="date" name="insurance_expiry" value="${v('insurance_expiry')}"></div>
    </div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`, true);
  if ($('#pfref')) patientPicker($('#pfref'), $('#pfrefr'), (r) => { $('#pf').referred_by.value = r.id; if (!$('#pf').source.value) $('#pf').source.value = 'referral'; });
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const body = formData(e.target);
      if (!body.source) body.source = null;
      if (!body.referred_by) delete body.referred_by;
      if (p.id) { await api('/patients/' + p.id, { method: 'PUT', body }); closeModal(); toast('تم الحفظ'); route(); }
      else { const r = await api('/patients', { body }); closeModal(); toast('تم فتح ملف رقم ' + r.file_no); location.hash = '#/patient/' + r.id; }
    } catch (err) { fail(err); }
  };
};

const orderBadge = (o) => (o.status === 'done' ? (o.abnormal ? '<span class="badge b-bad">غير طبيعي</span>' : '<span class="badge b-ok">طبيعي</span>') : '<span class="badge b-warn">بانتظار النتيجة</span>');
const orderRow = (o, withPatient) => `<div><div class="chip-ic ${o.kind === 'rad' ? 'c-violet' : 'c-blue'}" style="width:36px;height:36px">${ic(o.kind === 'rad' ? 'heart' : 'lab')}</div><div class="grow"><b>${esc(o.name)}</b><div class="xs muted">${withPatient ? `<a href="#/patient/${o.patient_id}">${esc(o.patient_name)}</a> · ` : ''}${fmtDate(o.created_at)}${o.doctor_name ? ' · ' + esc(o.doctor_name) : ''}</div>${o.result ? `<div class="small" style="margin-top:3px">${esc(o.result)}</div>` : ''}</div>${orderBadge(o)}${o.status === 'ordered' ? `<button class="btn sm soft" onclick="resultForm(${o.id},'${esc(o.name).replace(/'/g, '')}')">إدخال النتيجة</button>` : ''}</div>`;

routes.patient = async (view, id) => {
  const d = await api('/patients/' + id);
  const p = d.patient;
  state.curPatient = p;
  const tab = state.ptab || 'overview';
  const expSoon = p.insurance_expiry && p.insurance_expiry <= addDays(todayStr(), 30);
  const next = d.appointments.filter((a) => a.start_at.slice(0, 10) >= todayStr() && !['cancelled', 'no_show', 'done'].includes(a.status)).pop();
  const visitsHtml = d.visits.length ? `<div class="list">${d.visits.map((v) => `<a href="#/visit/${v.id}" style="color:inherit;align-items:flex-start"><div class="chip-ic c-brand" style="width:36px;height:36px">${ic('heart')}</div><div class="grow"><div class="row between nowrap"><b>${esc(v.diagnosis || 'كشف بدون تشخيص')}</b><span class="xs muted">${fmtDate(v.created_at)}</span></div>
      <div class="xs muted">${esc(v.doctor_name)}${v.icd10 ? ' · <span class="num">' + esc(v.icd10) + '</span>' : ''}${v.bp ? ' · ضغط <span class="num">' + esc(v.bp) + '</span>' : ''}</div>
      ${v.complaint ? `<div class="small" style="margin-top:3px">${esc(v.complaint)}</div>` : ''}${v.prescriptions.length ? `<div class="row" style="gap:5px;margin-top:6px">${v.prescriptions.map((r) => `<span class="badge plain">${esc(r.drug)}</span>`).join('')}</div>` : ''}</div></a>`).join('')}</div>` : emptyBox('لا توجد زيارات سابقة', 'heart');
  const invHtml = d.invoices.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>الرقم</th><th>التاريخ</th><th>الإجمالي</th><th>حصة المريض</th><th>الحالة</th></tr></thead><tbody>${d.invoices.map((i) => `<tr class="click" onclick="location.hash='#/invoice/${i.id}'"><td><b class="num">${i.invoice_no}</b></td><td data-l="التاريخ" class="small">${fmtDate(i.issued_at)}</td><td data-l="الإجمالي">${money(i.total)}</td><td data-l="حصة المريض">${money(i.patient_share)}</td><td>${badge(INV_STATUS, i.status)}</td></tr>`).join('')}</tbody></table></div>` : emptyBox('لا توجد فواتير', 'inv');
  const ordersHtml = d.orders.length ? `<div class="list">${d.orders.map((o) => orderRow(o)).join('')}</div>` : emptyBox('لا توجد تحاليل أو أشعة', 'lab');
  const apptsHtml = d.appointments.length ? `<div class="list">${d.appointments.slice(0, 12).map((a) => `<div><b class="num small" style="width:112px">${a.start_at.slice(0, 16)}</b><div class="grow"><b>${esc(a.doctor_name)}</b><div class="xs muted">${esc(a.service_name || '')}</div></div>${badge(STATUS, a.status)}</div>`).join('')}</div>` : emptyBox('لا توجد مواعيد', 'cal');
  const tabs = [['overview', 'نظرة عامة'], ['visits', `الزيارات (${d.visits.length})`], ['orders', `التحاليل والأشعة (${d.orders.length})`], ['files', `المرفقات (${d.attachments.length})`], ['invoices', `الفواتير (${d.invoices.length})`], ['appts', 'المواعيد'], ['charts', 'المؤشرات والنمو'], ...(p.gender === 'أنثى' ? [['pregnancy', 'متابعة الحمل']] : []), ['plans', 'خطط العلاج'], ['packages', 'الباقات'], ['teeth', 'الأسنان'], ['map', 'خريطة الوجه والجسم'], ['photos', 'قبل وبعد'], ['consents', 'الموافقات'], ['docs', 'المستندات'], ['wallet', 'المحفظة والعضوية'], ['family', 'العائلة'], ['materials', 'المواد المستخدمة']];
  const body = { files: attachmentsHtml(d), visits: `<div class="card">${visitsHtml}</div>`, orders: `<div class="card">${ordersHtml}</div>`, invoices: `<div class="card flush">${invHtml}</div>`, appts: `<div class="card">${apptsHtml}</div>`,
    overview: `<div class="grid g21"><div>${vitalsHtml(d.visits)}<div class="card"><div class="card-h"><h2>آخر الزيارات</h2><a class="small" onclick="state.ptab='visits';route()">الكل</a></div>${d.visits.length ? `<div class="list">${d.visits.slice(0, 3).map((v) => `<a href="#/visit/${v.id}" style="color:inherit"><div class="chip-ic c-brand" style="width:36px;height:36px">${ic('heart')}</div><div class="grow"><b>${esc(v.diagnosis || 'كشف بدون تشخيص')}</b><div class="xs muted">${fmtDate(v.created_at)} · ${esc(v.doctor_name)}</div></div>${ic('left')}</a>`).join('')}</div>` : emptyBox('لا توجد زيارات سابقة', 'heart')}</div></div>
      <div><div class="card mb"><div class="card-h"><h2>البيانات الشخصية</h2></div><dl class="dl"><dt>الهوية</dt><dd><span class="num">${esc(p.national_id || 'غير مسجل')}</span></dd><dt>الجوال</dt><dd><span class="num">${esc(p.phone || '')}</span></dd><dt>تاريخ الميلاد</dt><dd><span class="num">${esc(p.birth_date || '')}</span></dd><dt>المدينة</dt><dd>${esc(p.city || '')}</dd><dt>فصيلة الدم</dt><dd><span class="num">${esc(p.blood_type || '')}</span></dd></dl></div>
      <div class="card"><div class="card-h"><h2>التأمين</h2>${p.insurer_name ? (expSoon ? '<span class="badge b-bad">ينتهي قريباً</span>' : '<span class="badge b-ok">ساري</span>') : ''}</div>${p.insurer_name ? `<dl class="dl"><dt>الشركة</dt><dd>${esc(p.insurer_name)}</dd><dt>الوثيقة</dt><dd><span class="num">${esc(p.policy_no || '')}</span></dd><dt>العضوية</dt><dd><span class="num">${esc(p.member_no || '')}</span></dd><dt>الانتهاء</dt><dd><span class="num">${esc(p.insurance_expiry || '')}</span></dd></dl>` : '<div class="muted small">مريض نقدي بدون تأمين</div>'}</div></div></div>` };
  view.innerHTML = `
    <a href="#/patients" class="crumb">${ic('back')}المرضى</a>
    <div class="card mb"><div class="row between" style="gap:16px">
      <div class="row nowrap" style="gap:16px">${avatar(p.name, 'lg')}<div><h1>${esc(p.name)}</h1><div class="muted small">ملف <span class="num">${p.file_no}</span> · ${esc(p.gender || '')} · ${age(p.birth_date)} · ${esc(p.nationality || '')}</div>
        <div class="row" style="gap:6px;margin-top:8px">${p.blood_type ? `<span class="badge plain b-bad num">${esc(p.blood_type)}</span>` : ''}${p.chronic ? `<span class="badge plain b-warn">${esc(p.chronic)}</span>` : ''}${p.allergies ? `<span class="badge plain b-bad">حساسية: ${esc(p.allergies)}</span>` : ''}${p.insurer_name ? `<span class="badge plain b-info">${esc(p.insurer_name)}</span>` : '<span class="badge plain">نقدي</span>'}${p.family_head_id ? `<a class="badge plain b-brand" onclick="state.ptab='family';route()">${ic('users')}${esc(p.relation || 'فرد')} في عائلة</a>` : ''}${typeof srcBadge === 'function' ? srcBadge(p.source) : ''}</div></div></div>
      <div class="row no-print">${waBtn(p.phone, `مرحباً ${p.name}، معك ${state.clinic.name}.`, 'واتساب', '')}<button class="btn" onclick="patientForm(state.curPatient)">${ic('edit')}تعديل</button><button class="btn" onclick="apptForm(state.curPatient)">${ic('cal')}حجز موعد</button><button class="btn" onclick="invoiceForm(state.curPatient)">${ic('inv')}فاتورة</button><button class="btn" title="رشّح صديق" onclick="referFriend(state.curPatient)">${ic('heart')}رشّح صديق</button>${can('doctor', 'admin') ? `<button class="btn primary" onclick="walkIn(${p.id})">${ic('plus')}كشف جديد</button>` : ''}</div></div>
      <div class="grid g4 mt" style="gap:12px">
        <div><div class="xs muted">عدد الزيارات</div><b class="num" style="font-size:18px">${d.visits.length}</b></div>
        <div><div class="xs muted">آخر زيارة</div><b>${d.visits[0] ? fmtShort(d.visits[0].created_at) : 'لا يوجد'}</b></div>
        <div><div class="xs muted">الموعد القادم</div><b>${next ? `${fmtShort(next.start_at)} · <span class="num">${next.start_at.slice(11, 16)}</span>` : 'لا يوجد'}</b></div>
        <div><div class="xs muted">الرصيد المستحق</div><b style="font-size:18px;color:${d.balance > 0 ? 'var(--red)' : 'inherit'}">${money(d.balance)}</b></div>
      </div></div>
    <div class="tabs no-print">${tabs.map((t) => `<a data-tab="${t[0]}" class="${t[0] === tab ? 'active' : ''}">${t[1]}</a>`).join('')}</div>${body[tab] ?? '<div id="xtab"></div>'}`;
  $$('[data-tab]').forEach((a) => (a.onclick = () => { state.ptab = a.dataset.tab; route(); }));
  if (!(tab in body)) patientTab(tab, p);
};
window.walkIn = async (patientId) => { try { const r = await api('/visits', { body: { patient_id: patientId } }); location.hash = '#/visit/' + r.id; } catch (e) { fail(e); } };

/* ---------- visit ---------- */
const COMMON_DX = [['J06.9', 'التهاب الجهاز التنفسي العلوي'], ['E11.9', 'داء السكري من النوع الثاني'], ['I10', 'ارتفاع ضغط الدم الأساسي'], ['K29.7', 'التهاب المعدة'], ['G44.2', 'صداع توتري'], ['L20.9', 'التهاب الجلد التأتبي'], ['J45.9', 'ربو'], ['N39.0', 'التهاب المسالك البولية'], ['M54.5', 'ألم أسفل الظهر'], ['A09', 'نزلة معوية'], ['H10.9', 'التهاب الملتحمة'], ['J30.4', 'التهاب الأنف التحسسي']];
const LAB_TESTS = ['صورة دم كاملة CBC', 'سكر صائم', 'سكر تراكمي HbA1c', 'وظائف كلى', 'وظائف كبد', 'دهون شاملة', 'فيتامين د', 'وظائف الغدة الدرقية TSH', 'تحليل بول', 'CRP'];
const RAD_TESTS = ['أشعة سينية للصدر', 'سونار بطن', 'أشعة مقطعية CT', 'رنين مغناطيسي MRI', 'تخطيط قلب ECG', 'إيكو قلب'];
routes.visit = async (view, id) => {
  const v = await api('/visits/' + id);
  const [d, templates] = await Promise.all([api('/patients/' + v.patient_id), api('/rx-templates')]);
  state.rxTemplates = templates;
  const p = d.patient;
  const canEdit = can('doctor', 'admin');
  const val = (k) => esc(v[k] ?? '');
  const vital = (k, label, ph) => `<div class="field" style="margin:0"><label>${label}</label><input name="${k}" value="${val(k)}" placeholder="${ph}" dir="ltr"></div>`;
  const rxRow = window.rxRow = (r = {}) => `<tr><td><input name="drug" value="${esc(r.drug || '')}" placeholder="اسم الدواء والتركيز"></td><td><input name="dose" value="${esc(r.dose || '')}" placeholder="قرص"></td><td><input name="frequency" value="${esc(r.frequency || '')}" placeholder="3 مرات يومياً"></td><td><input name="duration" value="${esc(r.duration || '')}" placeholder="5 أيام"></td><td><button type="button" class="btn sm ghost danger" onclick="this.closest('tr').remove()">${ic('x')}</button></td></tr>`;
  const prev = d.visits.filter((x) => x.id !== v.id).slice(0, 3);
  view.innerHTML = `
    <a href="#/patient/${p.id}" class="crumb no-print">${ic('back')}ملف المريض</a>
    <div class="head no-print"><div class="row nowrap" style="gap:14px">${avatar(p.name, 'lg')}<div><h1>${esc(p.name)}</h1><div class="muted small">${fmtDate(v.created_at)} · ${esc(v.doctor_name)} · ملف <span class="num">${p.file_no}</span> · ${age(p.birth_date)} · ${esc(p.gender || '')}</div></div></div>
      <div class="row"><button class="btn" onclick="visitDoc('rx')">${ic('pill')}الروشتة</button><button class="btn" onclick="visitDoc('leave')">${ic('file')}إجازة مرضية</button><button class="btn" onclick="docMenu(state.curPatient, state.curVisit)">${ic('plus')}مستند</button>${v.invoice ? `<a class="btn" href="#/invoice/${v.invoice.id}">${ic('inv')}<span class="num">${esc(v.invoice.invoice_no)}</span></a>` : `<button class="btn soft" onclick="invoiceForm(state.curPatient, ${v.id})">${ic('inv')}إصدار فاتورة</button>`}</div></div>
    ${p.allergies ? `<div class="note red mb no-print">${ic('alert')}<div><b>حساسية:</b> ${esc(p.allergies)}</div></div>` : ''}
    <div class="grid g21 no-print"><form id="vf"><fieldset ${canEdit ? '' : 'disabled'} style="border:0;padding:0;margin:0;min-width:0">
      <div class="card mb"><div class="card-h"><h2>العلامات الحيوية</h2></div><div class="grid g6" style="gap:10px">${vital('bp', 'الضغط', '120/80')}${vital('pulse', 'النبض', '72')}${vital('temp', 'الحرارة', '36.8')}${vital('spo2', 'الأكسجين %', '98')}${vital('weight', 'الوزن كجم', '70')}${vital('height', 'الطول سم', '170')}</div></div>
      <div class="card mb"><div class="card-h"><h2>الكشف</h2>${canEdit ? `<button type="button" class="btn sm soft voice-btn" onclick="dictateVisit()">${ic('mic')}إملاء بالصوت</button>` : ''}</div>
        <div class="field"><label>الشكوى الرئيسية</label><textarea name="complaint">${val('complaint')}</textarea></div>
        <div class="grid g2" style="gap:10px"><div class="field"><label>التاريخ المرضي</label><textarea name="history">${val('history')}</textarea></div><div class="field"><label>الفحص السريري</label><textarea name="exam">${val('exam')}</textarea></div></div>
        <div class="grid g21" style="gap:10px"><div class="field"><label>التشخيص</label><input name="diagnosis" value="${val('diagnosis')}" list="dx" autocomplete="off"><datalist id="dx">${COMMON_DX.map((x) => `<option value="${x[1]}">${x[0]}</option>`).join('')}</datalist></div><div class="field"><label>رمز ICD-10</label><input name="icd10" value="${val('icd10')}" dir="ltr"></div></div>
        <div class="field"><label>الخطة العلاجية والتعليمات</label><textarea name="plan">${val('plan')}</textarea></div>
        <div class="grid g2" style="gap:10px"><div class="field" style="margin:0"><label>إجازة مرضية (أيام)</label><input type="number" min="0" name="sick_leave_days" value="${val('sick_leave_days')}"></div><div class="field" style="margin:0"><label>موعد المراجعة</label><input type="date" name="followup_date" value="${val('followup_date')}"></div></div></div>
      <div class="card mb"><div class="card-h"><h2>${ic('pill')} الروشتة</h2><div class="row nowrap" style="gap:6px"><select id="rxTpl" style="width:150px;padding:5px 8px"><option value="">قالب جاهز</option>${templates.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select><button type="button" class="btn sm ghost" id="saveTpl" title="حفظ الروشتة الحالية كقالب">حفظ كقالب</button><button type="button" class="btn sm soft" id="addrx">${ic('plus')}دواء</button></div></div>
        <table class="rxt"><thead><tr><th>الدواء</th><th>الجرعة</th><th>التكرار</th><th>المدة</th><th></th></tr></thead><tbody id="rx">${(v.prescriptions.length ? v.prescriptions : [{}]).map(rxRow).join('')}</tbody></table></div>
      ${canEdit ? `<div class="row"><button class="btn primary" name="finish" value="1">${ic('check')}حفظ وإنهاء الكشف</button><button class="btn" name="save">حفظ فقط</button></div>` : ''}
    </fieldset></form>
    <div>
      <div class="card mb"><div class="card-h"><h2>التحاليل والأشعة</h2>${canEdit ? `<button class="btn sm soft" onclick="orderForm(${v.id})">${ic('plus')}طلب</button>` : ''}</div>${v.orders.length ? `<div class="list">${v.orders.map((o) => `<div><div class="grow"><b>${esc(o.name)}</b>${o.result ? `<div class="xs muted">${esc(o.result)}</div>` : ''}</div>${orderBadge(o)}</div>`).join('')}</div>` : '<div class="small muted">لم يُطلب شيء في هذه الزيارة</div>'}</div>
      <div id="vx"></div>      <div class="card mb"><div class="card-h"><h2>ملخص المريض</h2></div><dl class="dl"><dt>أمراض مزمنة</dt><dd>${esc(p.chronic || 'لا يوجد')}</dd><dt>فصيلة الدم</dt><dd><span class="num">${esc(p.blood_type || '')}</span></dd><dt>التأمين</dt><dd>${esc(p.insurer_name || 'نقدي')}</dd></dl></div>
      <div class="card"><div class="card-h"><h2>زيارات سابقة</h2></div>${prev.length ? `<div class="list">${prev.map((x) => `<a href="#/visit/${x.id}" style="color:inherit"><div class="grow"><b>${esc(x.diagnosis || 'كشف')}</b><div class="xs muted">${fmtDate(x.created_at)} · ${esc(x.doctor_name)}</div></div></a>`).join('')}</div>` : '<div class="small muted">هذه أول زيارة</div>'}</div>
    </div></div>
    <div id="sheet" class="hidden"></div>`;
  state.curPatient = p; state.curVisit = v;
  visitExtras(v);
  if (canEdit) {
    $('#addrx').onclick = () => $('#rx').insertAdjacentHTML('beforeend', rxRow());
    $('#rxTpl').onchange = (e) => { const t = templates.find((x) => String(x.id) === e.target.value); if (!t) return; const empty = [...$('#rx').rows].every((tr) => !$('[name=drug]', tr).value.trim()); if (empty) $('#rx').innerHTML = ''; $('#rx').insertAdjacentHTML('beforeend', t.items.map(rxRow).join('')); e.target.value = ''; toast('تمت إضافة أدوية القالب'); };
    $('#saveTpl').onclick = async () => { const items = state.collectVisit().prescriptions.filter((r) => r.drug); if (!items.length) return toast('أضف دواءً أولاً', true); const name = prompt('اسم القالب (مثال: نزلة برد للبالغين)'); if (!name) return; try { await api('/rx-templates', { body: { name, items } }); toast('تم حفظ القالب'); } catch (err) { fail(err); } };
  }
  addMics($('#vf'));
  $('#vf').diagnosis.onchange = (e) => { const m = COMMON_DX.find((x) => x[1] === e.target.value); if (m) $('#vf').icd10.value = m[0]; };
  const collect = () => {
    const body = {};
    for (const el of $('#vf').elements) if (el.name && !['drug', 'dose', 'frequency', 'duration', 'finish', 'save'].includes(el.name)) body[el.name] = el.value.trim();
    body.prescriptions = [...$('#rx').rows].map((tr) => Object.fromEntries($$('input', tr).map((i) => [i.name, i.value.trim()])));
    return body;
  };
  state.collectVisit = collect;
  $('#vf').onsubmit = async (e) => {
    e.preventDefault();
    const body = collect(); body.finish = e.submitter?.name === 'finish';
    try { await api('/visits/' + id, { method: 'PUT', body }); toast(body.finish ? 'تم إنهاء الكشف' : 'تم الحفظ'); if (body.finish) location.hash = '#/appointments'; } catch (err) { fail(err); }
  };
};

window.printSheet = (kind) => {
  const p = state.curPatient, v = state.curVisit, c = state.clinic, b = state.collectVisit();
  const rx = b.prescriptions.filter((r) => r.drug);
  const headHtml = `<div class="top"><div><h1>${esc(c.name)}</h1><div class="small muted">${esc(c.address || '')} ${esc(c.city || '')} · <span class="num">${esc(c.phone || '')}</span></div>${c.license_number ? `<div class="small muted">ترخيص <span class="num">${esc(c.license_number)}</span></div>` : ''}</div><div style="text-align:end"><b>${esc(v.doctor_name)}</b><div class="small muted">${esc(v.specialty || '')}</div></div></div>
    <div class="row between small" style="margin-bottom:16px"><span>المريض: <b>${esc(p.name)}</b> · ${age(p.birth_date)}</span><span>ملف <span class="num">${p.file_no}</span> · هوية <span class="num">${esc(p.national_id || '')}</span> · ${fmtDate(v.created_at)}</span></div>`;
  const sign = '<div style="margin-top:60px;text-align:end">توقيع وختم الطبيب: ______________</div>';
  if (kind === 'leave') {
    const days = Number(b.sick_leave_days);
    if (!(days > 0)) return toast('اكتب عدد أيام الإجازة أولاً', true);
    const from = v.created_at.slice(0, 10);
    $('#sheet').innerHTML = `<div class="sheet">${headHtml}<h2 style="text-align:center;font-size:20px;margin:20px 0">تقرير إجازة مرضية</h2>
      <p style="line-height:2.2">نفيد بأن المريض/ة <b>${esc(p.name)}</b> راجع/ت العيادة بتاريخ ${fmtDate(from)}${b.diagnosis ? `، وبعد الكشف تبيّن أنه/أنها يعاني/تعاني من <b>${esc(b.diagnosis)}</b>` : ''}، وننصح بمنحه/ـا إجازة مرضية لمدة <b class="num">${days}</b> يوم، من ${fmtDate(from)} إلى ${fmtDate(addDays(from, days - 1))}.</p>
      <p class="small muted">هذا التقرير صادر من العيادة ولا يغني عن الإجازة المسجلة في منصة صحتي عند اشتراط جهة العمل لذلك.</p>${sign}</div>`;
  } else {
    $('#sheet').innerHTML = `<div class="sheet">${headHtml}${b.diagnosis ? `<p><b>التشخيص:</b> ${esc(b.diagnosis)} ${b.icd10 ? `<span class="num">(${esc(b.icd10)})</span>` : ''}</p>` : ''}
      <h2 style="font-size:28px;margin:12px 0">℞</h2>
      ${rx.length ? `<table><thead><tr><th>الدواء</th><th>الجرعة</th><th>التكرار</th><th>المدة</th></tr></thead><tbody>${rx.map((r) => `<tr><td><b>${esc(r.drug)}</b></td><td>${esc(r.dose)}</td><td>${esc(r.frequency)}</td><td>${esc(r.duration)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">لا توجد أدوية</p>'}
      ${b.plan ? `<p style="margin-top:16px"><b>التعليمات:</b> ${esc(b.plan)}</p>` : ''}${b.followup_date ? `<p><b>المراجعة:</b> ${fmtDate(b.followup_date)}</p>` : ''}${sign}</div>`;
  }
  $('#sheet').classList.remove('hidden');
  window.print();
  $('#sheet').classList.add('hidden');
};

/* ---------- lab & radiology ---------- */
window.orderForm = (visitId) => {
  const boxes = (list) => list.map((t) => `<label class="check"><input type="checkbox" value="${esc(t)}">${esc(t)}</label>`).join('');
  modal(`<h2>طلب تحاليل وأشعة</h2><form id="of"><div class="grid g2"><div><h3>تحاليل مخبرية</h3><div data-kind="lab">${boxes(LAB_TESTS)}</div></div><div><h3>أشعة وفحوصات</h3><div data-kind="rad">${boxes(RAD_TESTS)}</div></div></div>
    <div class="field mt"><label>فحص آخر (اختياري)</label><input name="other" placeholder="اكتب اسم الفحص"></div>
    <div class="modal-foot"><button class="btn primary">إرسال الطلب</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`, true);
  $('#of').onsubmit = async (e) => {
    e.preventDefault();
    const pickNames = (k) => $$(`[data-kind=${k}] input:checked`).map((i) => i.value);
    const lab = pickNames('lab'), rad = pickNames('rad');
    if (e.target.other.value.trim()) lab.push(e.target.other.value.trim());
    if (!lab.length && !rad.length) return toast('اختر فحصاً واحداً على الأقل', true);
    try {
      if (state.collectVisit) await api('/visits/' + visitId, { method: 'PUT', body: state.collectVisit() });
      if (lab.length) await api('/orders', { body: { visit_id: visitId, kind: 'lab', names: lab } });
      if (rad.length) await api('/orders', { body: { visit_id: visitId, kind: 'rad', names: rad } });
      closeModal(); toast('تم إرسال الطلب'); loadAlerts(); route();
    } catch (err) { fail(err); }
  };
};
window.resultForm = (id, name) => {
  modal(`<h2>نتيجة: ${esc(name)}</h2><form id="rf"><div class="field"><label>النتيجة</label><textarea name="result" required placeholder="مثال: HbA1c 7.2%"></textarea></div>
    <label class="check"><input type="checkbox" name="abnormal">النتيجة خارج المعدل الطبيعي</label>
    <div class="modal-foot"><button class="btn primary">حفظ النتيجة</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#rf').onsubmit = async (e) => { e.preventDefault(); try { await api('/orders/' + id, { method: 'PUT', body: formData(e.target) }); closeModal(); toast('تم حفظ النتيجة'); loadAlerts(); route(); } catch (err) { fail(err); } };
};
routes.labs = async (view) => {
  const tab = state.labTab || 'ordered';
  const list = tab === 'dental' ? [] : await api('/orders?status=' + tab);
  view.innerHTML = `${pageHead('التحاليل والأشعة', 'الطلبات الصادرة من الأطباء ونتائجها')}
    <div class="seg mb">${[['ordered', 'بانتظار النتيجة'], ['done', 'النتائج المكتملة'], ['dental', 'معمل الأسنان']].map((t) => `<a data-t="${t[0]}" class="${tab === t[0] ? 'active' : ''}">${t[1]}</a>`).join('')}</div>
    ${tab === 'dental' ? await dentalLabView() : `<div class="card">${list.length ? `<div class="list">${list.map((o) => orderRow(o, true)).join('')}</div>` : emptyBox(tab === 'ordered' ? 'لا توجد طلبات معلّقة' : 'لا توجد نتائج بعد', 'lab')}</div>`}`;
  $$('[data-t]').forEach((a) => (a.onclick = () => { state.labTab = a.dataset.t; route(); }));
};
