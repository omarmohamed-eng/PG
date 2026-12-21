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
  const value = list.reduce((s, i) => s + (i.cost || 0) * i.qty, 0);
  const canEdit = can('admin', 'accountant', 'reception');
  view.innerHTML = `${pageHead('المخزون', 'المستلزمات الطبية والأدوية وتنبيه النواقص', canEdit ? `<button class="btn primary" onclick="stockForm()">${ic('plus')}صنف جديد</button>` : '')}
    <div class="grid g4 mb">${kpi('box', 'brand', 'عدد الأصناف', `<span class="num">${list.length}</span>`, 'في المخزون')}${kpi('alert', low ? 'red' : 'green', 'أصناف ناقصة', `<span class="num">${low}</span>`, 'وصلت حد إعادة الطلب')}${kpi('clock', expiring ? 'amber' : 'green', 'تنتهي صلاحيتها قريباً', `<span class="num">${expiring}</span>`, 'خلال 30 يوماً')}${kpi('cash', 'blue', 'قيمة المخزون', money(value, 0), 'بسعر التكلفة')}</div>
    <div class="card flush">${list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>الصنف</th><th>المتوفر</th><th>حد إعادة الطلب</th><th>الصلاحية</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${list.map((i) => { const isLow = i.qty <= i.min_qty, exp = i.expiry && i.expiry <= soon;
        return `<tr><td><b>${esc(i.name)}</b><div class="xs muted">${i.cost != null ? 'تكلفة الوحدة ' + fmtNum(i.cost) + ' ر.س' : ''}</div></td><td data-l="المتوفر"><b class="num" style="font-size:16px;color:${isLow ? 'var(--red)' : 'inherit'}">${fmtNum(i.qty, 0)}</b> <span class="xs muted">${esc(i.unit || '')}</span></td><td data-l="حد إعادة الطلب"><span class="num">${fmtNum(i.min_qty, 0)}</span></td><td data-l="الصلاحية"><span class="num small">${esc(i.expiry || '')}</span></td>
          <td>${isLow ? '<span class="badge b-bad">ناقص</span>' : exp ? '<span class="badge b-warn">ينتهي قريباً</span>' : '<span class="badge b-ok">متوفر</span>'}</td>
          <td><div class="row nowrap" style="gap:6px;justify-content:flex-end"><button class="btn sm" onclick="stockMove(${i.id},-1)">صرف</button><button class="btn sm soft" onclick="stockMove(${i.id},1)">توريد</button>${canEdit ? `<button class="btn sm ghost" onclick="stockForm(${i.id})">${ic('edit')}</button>` : ''}</div></td></tr>`; }).join('')}</tbody></table></div>` : emptyBox('أضف أول صنف لمتابعة المخزون', 'box')}</div>`;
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
