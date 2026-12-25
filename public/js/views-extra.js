/* Inventory, attachments, exports, activity log and app install */
function downloadCsv(filename, head, rows) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '\ufeff' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  toast('تم تنزيل الملف');
}
window.exportPatients = async () => {
  const list = await api('/patients?q=');
  downloadCsv('patients.csv', ['رقم الملف', 'الاسم', 'الهوية', 'الجوال', 'الجنس', 'تاريخ الميلاد', 'الجنسية', 'التأمين', 'آخر زيارة'],
    list.map((p) => [p.file_no, p.name, p.national_id, p.phone, p.gender, p.birth_date, p.nationality, p.insurer_name || 'نقدي', (p.last_visit || '').slice(0, 10)]));
};
window.exportInvoices = (list) => downloadCsv('invoices.csv', ['رقم الفاتورة', 'التاريخ', 'المريض', 'قبل الضريبة', 'الضريبة', 'الإجمالي', 'حصة التأمين', 'حصة المريض', 'المدفوع', 'طريقة الدفع', 'التأمين', 'الحالة', 'المطالبة'],
  list.map((i) => [i.invoice_no, i.issued_at, i.patient_name, (i.subtotal - i.discount).toFixed(2), i.vat.toFixed(2), i.total.toFixed(2), i.insurance_share.toFixed(2), i.patient_share.toFixed(2), i.paid.toFixed(2), i.pay_method, i.insurer_name || 'نقدي', INV_STATUS[i.status]?.[0], CLAIM[i.claim_status]?.[0] || '']));
window.exportExpenses = (list) => downloadCsv('expenses.csv', ['التاريخ', 'البند', 'الوصف', 'طريقة الدفع', 'المبلغ'], list.map((e) => [e.spent_on, e.category, e.description, e.pay_method, e.amount.toFixed(2)]));

/* ---------- inventory ---------- */
routes.stock = async (view) => {
  const list = await api('/stock');
  state.cache.stock = list;
  const soon = addDays(todayStr(), 30);
  const low = list.filter((i) => i.qty <= i.min_qty).length;
  const expiring = list.filter((i) => i.expiry && i.expiry <= soon).length;
  const batchSoon = (state.alerts && state.alerts.batches) || [];
  const value = list.reduce((s, i) => s + (i.cost || 0) * i.qty, 0);
  const canEdit = can('admin', 'accountant', 'reception');
  view.innerHTML = `${pageHead('المخزون', 'المستلزمات الطبية والأدوية، رقم التشغيلة وتاريخ الصلاحية، وتنبيه النواقص', `<button class="btn" onclick="batchUseForm()">${ic('user')}صرف مادة لمريض</button>` + (canEdit ? `<button class="btn primary" onclick="stockForm()">${ic('plus')}صنف جديد</button>` : ''))}
    <div class="grid g4 mb">${kpi('box', 'brand', 'عدد الأصناف', `<span class="num">${list.length}</span>`, 'في المخزون')}${kpi('alert', low ? 'red' : 'green', 'أصناف ناقصة', `<span class="num">${low}</span>`, 'وصلت حد إعادة الطلب')}${kpi('clock', expiring ? 'amber' : 'green', 'تنتهي صلاحيتها قريباً', `<span class="num">${expiring}</span>`, batchSoon.length ? `منها <span class="num">${batchSoon.length}</span> تشغيلة خلال 30 يوماً` : 'خلال 30 يوماً')}${kpi('cash', 'blue', 'قيمة المخزون', money(value, 0), 'بسعر التكلفة')}</div>
    <div class="card flush">${list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>الصنف</th><th>المتوفر</th><th>حد إعادة الطلب</th><th>الصلاحية</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${list.map((i) => { const isLow = i.qty <= i.min_qty, exp = i.expiry && i.expiry <= soon;
        return `<tr><td><b>${esc(i.name)}</b><div class="xs muted">${i.cost != null ? 'تكلفة الوحدة ' + fmtNum(i.cost) + ' ر.س' : ''}</div></td><td data-l="المتوفر"><b class="num" style="font-size:16px;color:${isLow ? 'var(--red)' : 'inherit'}">${fmtNum(i.qty, 0)}</b> <span class="xs muted">${esc(i.unit || '')}</span></td><td data-l="حد إعادة الطلب"><span class="num">${fmtNum(i.min_qty, 0)}</span></td><td data-l="الصلاحية"><span class="num small">${esc(i.expiry || '')}</span></td>
          <td>${isLow ? '<span class="badge b-bad">غير مكتمل</span>' : exp ? '<span class="badge b-warn">ينتهي قريباً</span>' : '<span class="badge b-ok">متوفر</span>'}</td>
          <td><div class="row nowrap" style="gap:6px;justify-content:flex-end"><button class="btn sm" onclick="batchesView(${i.id})">${ic('list')}التشغيلات${i.batches ? ` <span class="num">${i.batches}</span>` : ''}</button><button class="btn sm" onclick="stockMove(${i.id},-1)">صرف</button><button class="btn sm soft" onclick="stockMove(${i.id},1)">توريد</button>${canEdit ? `<button class="btn sm ghost" onclick="stockForm(${i.id})">${ic('edit')}</button>` : ''}</div></td></tr>`; }).join('')}</tbody></table></div>` : emptyBox('أضف أول صنف لمتابعة المخزون', 'box')}</div>`;
};
window.stockForm = (id) => {
  const cur = id ? state.cache.stock.find((x) => x.id === id) : {};
  const v = (k) => esc(cur[k] ?? '');
  modal(`<h2>${id ? 'تعديل صنف' : 'صنف جديد'}</h2><form id="stf"><div class="grid g2" style="gap:10px">
    <div class="field"><label>اسم الصنف</label><input name="name" value="${v('name')}" required></div><div class="field"><label>الوحدة</label><input name="unit" value="${v('unit')}" placeholder="علبة، حبة، عبوة"></div>
    ${id ? '' : '<div class="field"><label>الكمية الحالية</label><input name="qty" type="number" min="0" value="0"></div>'}<div class="field"><label>حد إعادة الطلب</label><input name="min_qty" type="number" min="0" value="${esc(cur.min_qty ?? 5)}"></div>
    <div class="field"><label>تكلفة الوحدة (ر.س)</label><input name="cost" type="number" min="0" step="0.01" value="${v('cost')}"></div><div class="field"><label>تاريخ انتهاء الصلاحية</label><input name="expiry" type="date" value="${v('expiry')}"></div></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#stf').onsubmit = async (e) => { e.preventDefault(); try { await api('/stock' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: formData(e.target) }); closeModal(); toast('تم الحفظ'); loadAlerts(); route(); } catch (err) { fail(err); } };
};
window.stockMove = (id, sign) => {
  const item = state.cache.stock.find((x) => x.id === id);
  modal(`<h2>${sign > 0 ? 'توريد' : 'صرف'}: ${esc(item.name)}</h2><p class="muted small" style="margin-top:-8px">المتوفر الآن <b class="num">${fmtNum(item.qty, 0)}</b> ${esc(item.unit || '')}</p><form id="mvf"><div class="grid g2" style="gap:10px">
    <div class="field"><label>الكمية</label><input name="qty" type="number" min="1" value="1" required></div><div class="field"><label>ملاحظة</label><input name="reason" placeholder="${sign > 0 ? 'فاتورة مورد' : 'استخدام العيادة'}"></div></div>
    <div class="modal-foot"><button class="btn primary">تأكيد</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#mvf').onsubmit = async (e) => { e.preventDefault(); try { await api(`/stock/${id}/move`, { body: { delta: sign * Number(e.target.qty.value), reason: e.target.reason.value } }); closeModal(); toast('تم التحديث'); loadAlerts(); route(); } catch (err) { fail(err); } };
};

/* ---------- attachments ---------- */
window.uploadAttachment = (patientId, input) => {
  const file = input.files[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) return toast('حجم الملف يجب ألا يتجاوز 5 ميجابايت', true);
  const reader = new FileReader();
  reader.onload = async () => {
    try { await api(`/patients/${patientId}/attachments`, { body: { name: file.name, mime: file.type, data: String(reader.result).split(',')[1] } }); toast('تم رفع الملف'); route(); } catch (e) { fail(e); }
  };
  reader.readAsDataURL(file);
};
window.openAttachment = async (id) => {
  try {
    const res = await fetch((window.API_BASE || '') + '/api/attachments/' + id, { headers: { Authorization: 'Bearer ' + state.token } });
    if (!res.ok) throw new Error('تعذر فتح الملف');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    if (blob.type.startsWith('image/')) modal(`<img src="${url}" alt="" style="max-width:100%;border-radius:12px;display:block;margin:0 auto"><div class="modal-foot"><button class="btn ghost" onclick="closeModal()">إغلاق</button></div>`, true);
    else window.open(url, '_blank');
  } catch (e) { fail(e); }
};
window.delAttachment = async (id) => { if (!confirm('حذف هذا المرفق؟')) return; try { await api('/attachments/' + id, { method: 'DELETE' }); route(); } catch (e) { fail(e); } };
const attachmentsHtml = (d) => `<div class="card"><div class="card-h"><h2>المرفقات</h2><label class="btn sm soft" style="margin:0;cursor:pointer">${ic('plus')}رفع ملف<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" class="hidden" onchange="uploadAttachment(${d.patient.id}, this)"></label></div>
  ${d.attachments.length ? `<div class="list">${d.attachments.map((a) => `<div><div class="chip-ic ${a.mime === 'application/pdf' ? 'c-red' : 'c-blue'}" style="width:36px;height:36px">${ic('file')}</div><a class="grow" onclick="openAttachment(${a.id})" style="color:inherit"><b>${esc(a.name)}</b><div class="xs muted">${fmtDate(a.created_at)} · <span class="num">${(a.size / 1024).toFixed(0)} KB</span></div></a>${can('admin', 'doctor') ? `<button class="btn sm ghost danger" onclick="delAttachment(${a.id})">${ic('trash')}</button>` : ''}</div>`).join('')}</div>` : emptyBox('ارفع تقارير المختبر وصور الأشعة والمستندات (صور أو PDF حتى 5 ميجابايت)', 'file')}</div>`;

/* ---------- vitals trend ---------- */
function sparkline(values, color) {
  const w = 220, h = 46, min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const pts = values.map((v, i) => [values.length > 1 ? (i * w) / (values.length - 1) : w / 2, 6 + (h - 12) * (1 - (v - min) / span)]);
  return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:${h}px;direction:ltr" preserveAspectRatio="none"><path d="${pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ')}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke"/>${pts.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="2.6" fill="${color}"/>`).join('')}</svg>`;
}
function vitalsHtml(visits) {
  const chron = [...visits].reverse();
  const series = [['الضغط الانقباضي', chron.map((v) => parseFloat(String(v.bp || '').split('/')[0])), 'var(--red)', 'mmHg'], ['النبض', chron.map((v) => parseFloat(v.pulse)), 'var(--violet)', 'نبضة/د'], ['الوزن', chron.map((v) => parseFloat(v.weight)), 'var(--blue)', 'كجم']]
    .map(([label, vals, color, unit]) => [label, vals.filter((x) => !isNaN(x)), color, unit]).filter((s) => s[1].length >= 2);
  if (!series.length) return '';
  return `<div class="card mb"><div class="card-h"><h2>تطور العلامات الحيوية</h2><span class="xs muted">آخر ${series[0][1].length} زيارات</span></div><div class="grid g3">${series.map(([label, vals, color, unit]) => `<div><div class="row between nowrap"><span class="small muted">${label}</span><b><span class="num">${vals[vals.length - 1]}</span> <span class="xs muted">${unit}</span></b></div>${sparkline(vals, color)}</div>`).join('')}</div></div>`;
}

/* ---------- activity log ---------- */
const AUDIT_ACTION = { create: 'إضافة', update: 'تعديل', view: 'عرض', delete: 'حذف', pay: 'تحصيل', void: 'إلغاء', claim: 'تحديث مطالبة', result: 'إدخال نتيجة', upload: 'رفع ملف', stock_in: 'توريد مخزون', stock_out: 'صرف مخزون' };
const AUDIT_ENTITY = { patient: 'ملف مريض', appointment: 'موعد', visit: 'كشف', invoice: 'فاتورة', user: 'مستخدم', clinic: 'بيانات العيادة', order: 'طلب تحليل', expense: 'مصروف', attachment: 'مرفق', stock: 'صنف مخزون' };
async function auditHtml() {
  const list = await api('/audit');
  return `<div class="card flush"><div class="card-h" style="padding-bottom:14px"><h2>سجل النشاط</h2><span class="xs muted">آخر 200 عملية</span></div><div class="table-wrap"><table><thead><tr><th>الوقت</th><th>المستخدم</th><th>العملية</th><th>على</th></tr></thead><tbody>
    ${list.map((l) => `<tr><td class="num small">${l.at}</td><td>${esc(l.user_name || '')}</td><td><span class="badge plain ${l.action === 'view' ? '' : l.action === 'delete' || l.action === 'void' ? 'b-bad' : 'b-brand'}">${AUDIT_ACTION[l.action] || esc(l.action)}</span></td><td>${AUDIT_ENTITY[l.entity] || esc(l.entity)} <span class="num muted">#${l.entity_id ?? ''}</span></td></tr>`).join('')}</tbody></table></div></div>`;
}

/* ---------- profile photos ---------- */
window.pickUserPhoto = (id) => {
  const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*';
  input.onchange = () => {
    const file = input.files[0]; if (!file) return;
    const img = new Image();
    img.onload = async () => {
      // Square centre crop, 240px: small enough to keep with the user record.
      const side = Math.min(img.width, img.height), c = document.createElement('canvas'); c.width = c.height = 240;
      c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 240, 240);
      URL.revokeObjectURL(img.src);
      try { await api('/users/' + id, { method: 'PUT', body: { photo: c.toDataURL('image/jpeg', 0.82) } }); await loadPhotos(); await lookups(true); toast('تم حفظ الصورة'); route(); } catch (e) { fail(e); }
    };
    img.onerror = () => toast('تعذر قراءة الصورة', true);
    img.src = URL.createObjectURL(file);
  };
  input.click();
};

/* ---------- install as an app ---------- */
let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; $$('.install-btn').forEach((b) => b.classList.remove('hidden')); });
window.installApp = async () => {
  if (installEvent && !state.androidApk) { installEvent.prompt(); installEvent = null; return; }
  modal(`<h2>تثبيت التطبيق</h2><div class="list">
    <div><div class="chip-ic c-brand">${ic('phone')}</div><div class="grow"><b>أندرويد</b><div class="small muted">${state.androidApk ? 'نزّل ملف التطبيق وافتحه على الجوال، أو ثبّته من Chrome عبر القائمة ⋮ ثم "تثبيت التطبيق".' : 'افتح الرابط في Chrome، ثم القائمة ⋮ واختر "تثبيت التطبيق" أو "إضافة إلى الشاشة الرئيسية".'}</div></div>${state.androidApk ? `<a class="btn sm primary" href="${window.API_BASE || ''}/download/eyadati.apk" download>${ic('download')}تنزيل</a>` : ''}</div>
    <div><div class="chip-ic c-slate">${ic('phone')}</div><div class="grow"><b>آيفون وآيباد</b><div class="small muted">افتح الرابط في Safari، اضغط زر المشاركة ثم "إضافة إلى الشاشة الرئيسية".</div></div></div>
    <div><div class="chip-ic c-blue">${ic('home')}</div><div class="grow"><b>الكمبيوتر</b><div class="small muted">في Chrome أو Edge اضغط أيقونة التثبيت في شريط العنوان.</div></div></div></div>
    <div class="modal-foot"><button class="btn ghost" onclick="closeModal()">تم</button></div>`);
};
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('/sw.js').catch(() => {});

boot();

/* ---------- patient recall ---------- */
const RECALL_DEFAULT_MSG = 'مرحباً {name}، نتمنى أن تكون بخير. مرّت فترة على آخر زيارة لك في {clinic} مع {doctor}، ونحب نطمئن على صحتك. يسعدنا حجز موعد مراجعة لك، ويمكنك الحجز مباشرة من هنا: {link}';
const RECALL_OUTCOME = { contacted: ['تم التواصل', 'b-info'], no_answer: ['لم يرد', 'b-warn'], booked: ['تم الحجز', 'b-ok'], declined: ['غير مهتم', 'b-bad'] };
const recallText = (r) => (state.clinic.recall_msg || RECALL_DEFAULT_MSG)
  .replaceAll('{name}', r.name.split(' ')[0]).replaceAll('{clinic}', state.clinic.name).replaceAll('{doctor}', r.doctor_name)
  .replaceAll('{link}', (window.API_BASE || location.origin) + '/book/' + state.clinic.slug);
const recallSince = (days) => days >= 60 ? `${Math.round(days / 30)} شهر` : `${days} يوم`;
routes.recall = async (view) => {
  const months = Number(state.recallMonths || 6);
  const filter = state.recallFilter || 'all';
  const data = await api('/recall?months=' + months);
  state.cache.recall = data.list;
  const fu = data.list.filter((r) => r.reason === 'followup').length;
  const list = data.list.filter((r) => filter === 'all' || r.reason === filter);
  const rate = data.stats.contacted ? Math.round(data.stats.booked / data.stats.contacted * 100) : 0;
  const chip = (key, val, label) => `<button class="btn sm ${(key === 'm' ? months === val : filter === val) ? 'primary' : 'ghost'}" onclick="recallSet('${key}','${val}')">${label}</button>`;
  view.innerHTML = `${pageHead('استدعاء المرضى', 'مرضى فاتهم موعد المراجعة أو غابوا عن العيادة من فترة، برسالة واتساب جاهزة', `<a class="btn" href="#/risk">${ic('alert')}مواعيد قد يغيب عنها</a>` + can('admin') ? `<button class="btn" onclick="recallMsgForm()">${ic('edit')}نص الرسالة</button>` : '')}
    <div class="grid g4 mb">${kpi('users', 'brand', 'بحاجة لاتصال', `<span class="num">${data.list.length}</span>`, 'مريض في القائمة')}${kpi('clock', fu ? 'amber' : 'green', 'فاتهم موعد المراجعة', `<span class="num">${fu}</span>`, 'حدده الطبيب ولم يحجزوا')}${kpi('phone', 'blue', 'اتصالات هذا الأسبوع', `<span class="num">${data.stats.week}</span>`, 'سجلها الفريق')}${kpi('check', 'violet', 'نسبة الرجوع', `<span class="num">${rate}%</span>`, `حجز ${data.stats.booked} من ${data.stats.contacted} خلال 90 يوم`)}</div>
    <div class="card mb"><div class="row" style="justify-content:space-between;gap:10px;flex-wrap:wrap">
      <div class="row" style="gap:6px;flex-wrap:wrap"><span class="muted small">آخر زيارة قبل</span>${chip('m', 3, '3 أشهر')}${chip('m', 6, '6 أشهر')}${chip('m', 12, 'سنة كاملة')}</div>
      <div class="row" style="gap:6px;flex-wrap:wrap">${chip('f', 'all', 'الكل')}${chip('f', 'followup', 'فاتهم موعد المراجعة')}${chip('f', 'inactive', 'لم يزوروا العيادة')}</div>
    </div><div class="xs muted" style="margin-top:8px">من يتم التواصل معه يختفي من القائمة <span class="num">${data.quietDays}</span> يوماً، ومن يختار "غير مهتم" لا يظهر لمدة سنة.</div></div>
    <div class="card flush">${list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>المريض</th><th>السبب</th><th>آخر زيارة</th><th>آخر تواصل</th><th></th></tr></thead><tbody>
      ${list.map((r) => `<tr><td>${who(r.name, `ملف <span class="num">${r.file_no}</span> · <span dir="ltr" class="num">${esc(r.phone || '')}</span>`)}</td>
        <td data-l="السبب">${r.reason === 'followup' ? `<span class="badge b-warn">فاته موعد المراجعة</span><div class="xs muted">كان المفروض ${fmtDate(r.followup_date)}، متأخر ${recallSince(r.days)}</div>` : `<span class="badge b-info">لم يزر العيادة</span><div class="xs muted">منذ ${recallSince(r.days)}</div>`}</td>
        <td data-l="آخر زيارة"><b>${fmtDate(r.last_visit)}</b><div class="xs muted">${esc(r.doctor_name)}${r.diagnosis ? ' · ' + esc(r.diagnosis) : ''}</div></td>
        <td data-l="آخر تواصل">${r.last_outcome ? `<span class="badge ${RECALL_OUTCOME[r.last_outcome][1]}">${RECALL_OUTCOME[r.last_outcome][0]}</span><div class="xs muted">${fmtDate(r.last_contact)} · محاولات <span class="num">${r.attempts}</span></div>` : '<span class="muted small">لم يتم بعد</span>'}</td>
        <td><div class="row nowrap" style="gap:6px;justify-content:flex-end">${r.phone ? `<a class="btn sm wa" href="${esc(waLink(r.phone, recallText(r)))}" target="_blank" rel="noopener" onclick="recallLog(${r.patient_id},'contacted')">${ic('wa')}واتساب</a>` : ''}
          <button class="btn sm soft" onclick="recallBook(${r.patient_id})">${ic('cal')}حجز</button><button class="btn sm ghost" onclick="recallLog(${r.patient_id},'no_answer')">لم يرد</button><button class="btn sm ghost" onclick="recallLog(${r.patient_id},'declined')">غير مهتم</button></div></td></tr>`).join('')}
      </tbody></table></div>` : emptyBox('لا يوجد مرضى بحاجة لاتصال حالياً', 'check')}</div>`;
};
window.recallSet = (key, val) => { if (key === 'm') state.recallMonths = Number(val); else state.recallFilter = val; route(); };
window.recallLog = async (pid, outcome) => {
  if (outcome === 'declined' && !confirm('إخفاء هذا المريض من القائمة لمدة سنة؟')) return;
  try { await api('/recall/' + pid, { body: { outcome } }); toast('تم تسجيل التواصل'); setTimeout(route, outcome === 'contacted' ? 600 : 0); } catch (e) { fail(e); }
};
window.recallBook = async (pid) => {
  const r = state.cache.recall.find((x) => x.patient_id === pid);
  try {
    const patient = await api('/patients/' + pid);
    apptForm(patient.patient, { doctor_id: r?.doctor_id, onSaved: () => api('/recall/' + pid, { body: { outcome: 'booked' } }) });
  } catch (e) { fail(e); }
};
window.recallMsgForm = () => {
  modal(`<h2>نص رسالة الاستدعاء</h2><p class="muted small" style="margin-top:-8px">يمكنك استخدام: <span dir="ltr">{name}</span> اسم المريض، <span dir="ltr">{doctor}</span> الطبيب، <span dir="ltr">{clinic}</span> العيادة، <span dir="ltr">{link}</span> رابط الحجز.</p>
    <form id="rmf"><div class="field"><textarea name="recall_msg" rows="5" required>${esc(state.clinic.recall_msg || RECALL_DEFAULT_MSG)}</textarea></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="$('#rmf textarea').value=RECALL_DEFAULT_MSG">النص الافتراضي</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#rmf').onsubmit = async (e) => { e.preventDefault(); try { state.clinic = await api('/clinic', { method: 'PUT', body: formData(e.target) }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};

/* ---------- backups & data export ---------- */
async function backupHtml() {
  const b = await api('/backup/status');
  const last = b.last ? new Date(b.last.at) : null;
  const fresh = last && Date.now() - last.getTime() < 36 * 3600e3;
  return `<div class="grid g2 mb">
    <div class="card"><div class="card-h"><h2>${ic('shield')}النسخ الاحتياطي التلقائي</h2>${fresh ? '<span class="badge b-ok">يعمل</span>' : '<span class="badge b-warn">لا توجد نسخة حديثة</span>'}</div>
      <p class="muted small">يحفظ النظام نسخة كاملة من قاعدة البيانات كل يوم الساعة <span class="num">${String(b.hour).padStart(2, '0')}:00</span> بتوقيت الرياض، ويحتفظ بآخر <span class="num">${b.keep}</span> نسخة. يتم فحص كل نسخة بعد حفظها للتأكد من سلامتها.</p>
      <div class="grid g2" style="gap:10px;margin-top:12px">
        <div><div class="xs muted">آخر نسخة</div><b>${last ? fmtDate(b.last.at) + ' · <span class="num">' + last.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', timeZone: ctry().tz }) + '</span>' : 'لم تُحفظ بعد'}</b></div>
        <div><div class="xs muted">النسخ المحفوظة</div><b class="num">${b.count}</b></div>
      </div>${b.error ? `<div class="badge b-bad" style="margin-top:10px">فشلت آخر محاولة: ${esc(b.error.message)}</div>` : ''}</div>
    <div class="card"><div class="card-h"><h2>${ic('download')}تنزيل بيانات العيادة</h2></div>
      <p class="muted small">ملف واحد فيه كل بيانات عيادتك: المرضى والمواعيد والزيارات والروشتات والفواتير والمصروفات والمخزون. لا يحتوي على كلمات المرور. احفظه في مكان آمن لأنه يحتوي على بيانات صحية.</p>
      <button class="btn primary" style="margin-top:12px" onclick="downloadClinicData(this)">${ic('download')}تنزيل البيانات (JSON)</button></div>
  </div>`;
}
window.downloadClinicData = async (btn) => {
  btn.disabled = true;
  try {
    const res = await fetch((window.API_BASE || '') + '/api/export/clinic', { headers: { Authorization: 'Bearer ' + state.token } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'تعذر التنزيل');
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: `clinic-data-${todayStr()}.json` });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('تم التنزيل');
  } catch (e) { fail(e); } finally { btn.disabled = false; }
};

/* ---------- e-invoice (ZATCA phase 2) ---------- */
const EINV_FIELDS = { vat_number: 'الرقم الضريبي (15 رقماً)', cr_number: 'السجل التجاري (10 أرقام)', street: 'الشارع', building_no: 'رقم المبنى (4 أرقام)', district: 'الحي', city: 'المدينة', postal_code: 'الرمز البريدي (5 أرقام)' };
const FATOORA_ENVS = { sandbox: 'بيئة التجارب (بيانات وهمية)', simulation: 'بيئة المحاكاة (قبل التشغيل)', production: 'التشغيل الفعلي' };
async function einvoiceHtml() {
  if (ctry().code === 'EG') return etaHtml();
  const s = await api('/fatoora');
  const ready = s.readiness.every((r) => r.ok);
  const e = s.egs;
  const on = e.status === 'active';
  const c = s.counts || {};
  const step = (ok, title, sub) => `<div class="einv-step ${ok ? 'ok' : ''}"><span class="einv-ic">${ic(ok ? 'check' : 'clock')}</span><div><b>${title}</b>${sub ? `<div class="xs muted">${sub}</div>` : ''}</div></div>`;
  const stat = (n, label, cls) => `<div class="fz-stat ${cls || ''}"><b class="num">${Number(n || 0).toLocaleString("en")}</b><span>${label}</span></div>`;
  const msg = (p) => { const r = p.zatca_response || {}; return esc((r.errors || []).concat(r.warnings || [])[0] || r.status || ''); };
  return `<div class="card mb fz-hero ${on ? 'on' : ''}"><div class="row" style="gap:14px;align-items:flex-start">
      <div class="chip-ic ${on ? 'c-green' : 'c-amber'}" style="width:46px;height:46px">${ic('shield')}</div>
      <div class="grow"><h2 style="margin:0 0 4px">${on ? 'العيادة مربوطة ببوابة فاتورة' : 'اربط العيادة ببوابة فاتورة (المرحلة الثانية)'}</h2>
        <div class="muted small">${on ? `${FATOORA_ENVS[e.env]} · مربوطة منذ ${fmtShort(e.onboarded_at)}${e.cert_valid_to ? ` · الشهادة صالحة حتى <span class="num">${esc(e.cert_valid_to)}</span>` : ''}. كل فاتورة وإشعار دائن يتوقّعوا تلقائياً ويوصلوا للهيئة خلال دقيقة.`
          : 'المنشآت اللي إيراداتها فوق 187,500 ريال لازم تكون مربوطة قبل 1 فبراير 2027. بعد الربط، البرنامج يوقّع كل فاتورة ويبعتها للهيئة لوحده.'}</div>
        ${e.last_error ? `<div class="badge b-bad" style="margin-top:8px">${esc(e.last_error)}</div>` : ''}</div>
      ${on ? `<div class="row nowrap" style="gap:6px"><button class="btn sm" onclick="fatooraReport(this)">${ic('check')}إرسال المعلّق الآن</button><button class="btn sm ghost" onclick="fatooraDisconnect()">فصل الربط</button></div>`
        : `<button class="btn primary" ${ready ? '' : 'disabled title="أكمل بيانات المنشأة أولاً"'} onclick="fatooraConnect()">${ic('link')}ربط العيادة</button>`}
    </div>
    ${on ? `<div class="fz-stats">${stat(c.reported, 'قبلتها الهيئة', 'ok')}${stat(c.warning, 'قُبلت مع ملاحظات')}${stat(c.pending, 'في انتظار الإرسال')}${stat(c.rejected, 'مرفوضة', c.rejected ? 'bad' : '')}${stat(c.not_reported, 'قبل الربط', 'muted')}</div>
      ${s.late ? `<div class="badge b-warn" style="margin-top:10px"><span class="num">${s.late}</span> فاتورة عدّى عليها 20 ساعة من غير إرسال</div>` : ''}` : ''}
    ${e.checks ? `<div class="fz-checks">${e.checks.map((k) => `<span class="badge ${['PASS', 'REPORTED', 'CLEARED'].includes(k.status) ? 'b-ok' : 'b-bad'}">${{ invoice: 'فاتورة مبسطة', credit: 'إشعار دائن', debit: 'إشعار مدين' }[k.kind]}: ${['PASS', 'REPORTED', 'CLEARED'].includes(k.status) ? 'اجتاز فحص الهيئة' : esc(k.errors[0] || k.status)}</span>`).join('')}</div>` : ''}
  </div>
  ${s.problems.length ? `<div class="card flush mb"><div class="card-h" style="padding-bottom:12px"><h2>فواتير تحتاج انتباه</h2></div><div class="table-wrap"><table class="stack"><thead><tr><th>الفاتورة</th><th>التاريخ</th><th>الحالة</th><th>رد الهيئة</th><th></th></tr></thead><tbody>
    ${s.problems.map((p) => `<tr><td><a href="#/invoice/${p.id}" class="num">${esc(p.invoice_no)}</a></td><td data-l="التاريخ">${fmtShort(p.issued_at)}</td><td data-l="الحالة">${badge({ rejected: ['مرفوضة', 'b-bad'], warning: ['مع ملاحظات', 'b-warn'], pending: ['لم تُرسل', 'b-info'] }, p.zatca_status)}</td><td data-l="رد الهيئة"><span class="xs" dir="ltr">${msg(p)}</span></td><td>${p.zatca_status !== 'warning' ? `<button class="btn sm" onclick="fatooraResend(${p.id})">إعادة الإرسال</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
  <div class="grid g2 mb">
    <div class="card"><div class="card-h"><h2>${ic('shield')}خطوات المرحلة الثانية</h2>${ready ? '<span class="badge b-ok">البيانات مكتملة</span>' : '<span class="badge b-warn">بيانات ناقصة</span>'}</div>
      <div class="einv-steps">
        ${step(true, 'ملف XML لكل فاتورة بصيغة UBL 2.1', 'يُنشأ تلقائياً مع كل فاتورة ويمكن تنزيله من صفحة الفاتورة')}
        ${step(s.chain.ok, 'سلسلة الفواتير (العداد والبصمة)', s.chain.ok ? `<span class="num">${s.chain.count}</span> فاتورة مربوطة ببعضها، ولا يمكن تعديل أي فاتورة دون أن يظهر ذلك` : 'يوجد خلل في السلسلة عند الفاتورة ' + esc(s.chain.brokenAt))}
        ${step(ready, 'بيانات المنشأة والعنوان الوطني', ready ? 'مكتملة' : 'أكمل الحقول الناقصة من تبويب بيانات العيادة')}
        ${step(on, 'شهادة الجهاز من الهيئة (CSID)', on ? 'صادرة، والفواتير بتتوقّع بمفتاح العيادة' : 'تصدر لما تضغط ربط العيادة وتكتب رمز OTP من بوابة فاتورة')}
        ${step(on && !c.rejected && !s.late, 'إرسال كل فاتورة للهيئة خلال 24 ساعة', on ? 'تلقائي كل دقيقة' : '')}
      </div></div>
    <div class="card"><div class="card-h"><h2>بيانات المنشأة</h2><a class="btn sm" href="#/settings/clinic">${ic('edit')}تعديل</a></div>
      <div class="list">${s.readiness.map((r) => `<div><div class="grow">${EINV_FIELDS[r.field]}</div>${r.ok ? '<span class="badge b-ok">مكتمل</span>' : '<span class="badge b-bad">غير مكتمل</span>'}</div>`).join('')}</div>
      ${s.chain.last ? `<div class="xs muted" style="margin-top:12px">آخر فاتورة في السلسلة: العداد <span class="num">${s.chain.last.icv}</span> · البصمة <span class="num" dir="ltr">${esc(s.chain.last.hash.slice(0, 20))}…</span></div>` : ''}</div>
  </div>`;
}
window.fatooraConnect = () => {
  modal(`<div class="modal-head"><h2>${ic('link')}ربط العيادة ببوابة فاتورة</h2></div><form id="fzf">
    <div class="field"><label>البيئة</label><select name="env" id="fzenv">${Object.entries(FATOORA_ENVS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
    <div class="field" id="fzotp" style="display:none"><label>رمز OTP من بوابة فاتورة (6 أرقام)</label><input name="otp" inputmode="numeric" maxlength="6" dir="ltr" placeholder="123456"></div>
    <div class="note small" id="fzhelp">بيئة التجارب بتستخدم بيانات وهمية وما بتحتاجش رمز. مناسبة للتجربة قبل التشغيل.</div>
    <div class="modal-foot"><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button><button class="btn primary" id="fzgo">${ic('link')}ربط</button></div></form>`);
  const help = { sandbox: 'بيئة التجارب بتستخدم بيانات وهمية وما بتحتاجش رمز. مناسبة للتجربة قبل التشغيل.',
    simulation: 'ادخل بوابة فاتورة بحساب المنشأة، واختار بيئة المحاكاة، واطلب رمز OTP للجهاز. الرمز صالح لساعة.',
    production: 'ادخل fatoora.zatca.gov.sa بحساب المنشأة، ومن "إضافة جهاز جديد" اطلب رمز OTP وانسخه هنا. الرمز صالح لساعة.' };
  $('#fzenv').onchange = (e) => { $('#fzotp').style.display = e.target.value === 'sandbox' ? 'none' : ''; $('#fzhelp').textContent = help[e.target.value]; };
  $('#fzf').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#fzgo'); btn.disabled = true; btn.textContent = 'جاري الربط وفحص النماذج مع الهيئة…';
    try { await api('/fatoora/onboard', { method: 'POST', body: formData(e.target) }); closeModal(); toast('تم ربط العيادة ببوابة فاتورة'); route(); }
    catch (err) { fail(err); btn.disabled = false; btn.textContent = 'حاول تاني'; }
  };
};
window.fatooraReport = async (btn) => {
  btn.disabled = true;
  try { const r = await api('/fatoora/report', { method: 'POST', body: {} }); toast(`اتبعت ${r.reported + r.warning} فاتورة${r.rejected ? `، ورُفضت ${r.rejected}` : ''}${r.failed ? `، و${r.failed} لم تصل` : ''}`); route(); }
  catch (e) { fail(e); btn.disabled = false; }
};
window.fatooraDisconnect = () => {
  modal(`<div class="modal-head"><h2>فصل الربط مع فاتورة؟</h2></div><p class="muted">الفواتير الجديدة مش هتتوقّع ولا هتتبعت للهيئة لحد ما تربط تاني. الفواتير اللي اتبعتت قبل كده مش هتتأثر.</p>
    <div class="modal-foot"><button class="btn ghost" onclick="closeModal()">إلغاء</button><button class="btn danger" onclick="fatooraDisconnectGo()">فصل الربط</button></div>`);
};
window.fatooraDisconnectGo = async () => { try { await api('/fatoora/disconnect', { method: 'POST', body: {} }); closeModal(); toast('تم فصل الربط'); route(); } catch (e) { fail(e); } };
window.downloadInvoiceXml = async (id, no) => {
  try {
    const res = await fetch((window.API_BASE || '') + `/api/invoices/${id}/xml`, { headers: { Authorization: 'Bearer ' + state.token } });
    if (!res.ok) throw new Error('تعذر التنزيل');
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: no + '.xml' });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) { fail(e); }
};

/* Egypt: the tax authority's e-receipt (B2C) and e-invoice (B2B) systems. The link itself needs the clinic's
   own ETA registration (client ID and secret for e-receipts, a signing token for e-invoices), so this page
   shows where the clinic stands and what to prepare. */
function etaHtml() {
  const c = state.clinic;
  const row = (ok, t, sub) => `<div class="einv-step ${ok ? 'ok' : ''}"><span class="einv-ic">${ic(ok ? 'check' : 'clock')}</span><div><b>${t}</b>${sub ? `<div class="xs muted">${sub}</div>` : ''}</div></div>`;
  return `<div class="grid g2"><div class="card"><div class="card-h"><h2>الإيصال والفاتورة الإلكترونية (مصلحة الضرائب المصرية)</h2></div>
    <div class="einv-steps">
      ${row(!!c.vat_number, 'رقم التسجيل الضريبي', c.vat_number ? `<span class="num">${esc(c.vat_number)}</span>` : 'اكتبه في بيانات العيادة')}
      ${row(!!c.eta_activity, 'كود النشاط', c.eta_activity ? `<span class="num">${esc(c.eta_activity)}</span>` : 'من شهادة التسجيل، مثلاً 8620 للعيادات')}
      ${row(false, 'التسجيل على منظومة الإيصال الإلكتروني', 'من بوابة مصلحة الضرائب، وبعدها بتاخد رقم تعريف الجهاز وكلمة السر بتاعته')}
      ${row(false, 'ربط البرنامج بالمنظومة', 'أول ما تبعتلنا بيانات الربط، كل فاتورة هتتبعت لوحدها وهيتطبع عليها كود المصلحة')}
    </div></div>
    <div class="card"><div class="card-h"><h2>الضريبة على خدمات العيادة</h2></div>
      <p class="small"><span>الخدمات الطبية في مصر معفاة من ضريبة القيمة المضافة.</span> <span>نسبة العيادة دلوقتي</span> <b class="num">${Number(c.vat_rate || 0)}%</b></p>
      <p class="small"><span>لو بتبيع منتجات أو خدمات تجميل خاضعة للضريبة، النسبة العامة</span> <b class="num">14%</b><span>، وتقدر تغيّرها من بيانات العيادة.</span></p>
      <div class="note amber small">${ic('info')}<div>راجع النسبة ونوع الإيصال مع محاسب العيادة قبل التشغيل الفعلي.</div></div></div></div>`;
}
