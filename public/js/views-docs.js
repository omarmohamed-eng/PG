/* Documents: prescription, sick leave, medical report, referral letter, attendance note, fitness certificate, lab request,
   receipt, statement of account and free documents. Each opens as an editable A4 page that can be saved (with history),
   downloaded as PDF, printed, or sent to the patient on WhatsApp as a link with a QR check. Also: invoice PDF and
   invoice correction by credit note, the print settings (logo, colour, header, footer) and the template editor. */

const DOC_KINDS = {
  rx: ['وصفة طبية (روشتة)', 'pill', 'الأدوية والجرعات من الزيارة'], leave: ['إجازة مرضية', 'file', 'بعدد أيام الإجازة المكتوبة في الزيارة'],
  report: ['تقرير طبي', 'file', 'الشكوى والفحص والتشخيص والخطة'], referral: ['خطاب تحويل', 'link', 'لطبيب أو مستشفى آخر'],
  attendance: ['إفادة مراجعة', 'check', 'لجهة العمل أو المدرسة'], fitness: ['شهادة لياقة صحية', 'heart', 'بعد الكشف الطبي'],
  labreq: ['طلب تحاليل وأشعة', 'lab', 'الفحوصات المطلوبة في الزيارة'], statement: ['كشف حساب', 'list', 'كل فواتير المريض ورصيده'],
  receipt: ['سند قبض', 'cash', 'من الفاتورة بعد التحصيل'], custom: ['مستند حر', 'edit', 'اكتب ما تريد على ورق العيادة'],
};
const DOC_STATUS = { active: ['ساري', 'b-ok'], cancelled: ['ملغي', 'b-bad'] };
const VISIT_KINDS = ['rx', 'leave', 'report', 'referral', 'attendance', 'fitness', 'labreq'];
const PH = [['بيانات_المريض', 'بيانات المريض (جدول)'], ['اسم_المريض', 'اسم المريض'], ['رقم_الملف', 'رقم الملف'], ['رقم_الهوية', 'رقم الهوية'], ['العمر', 'العمر'], ['الجنس', 'الجنس'],
  ['الجنسية', 'الجنسية'], ['الجوال', 'الجوال'], ['فصيلة_الدم', 'فصيلة الدم'], ['تاريخ_الزيارة', 'تاريخ الزيارة'], ['التشخيص', 'التشخيص'], ['رمز_التشخيص', 'رمز التشخيص'],
  ['الشكوى', 'الشكوى'], ['الفحص', 'الفحص'], ['العلامات_الحيوية', 'العلامات الحيوية'], ['الخطة', 'الخطة'], ['جدول_الأدوية', 'جدول الأدوية'], ['قائمة_الفحوصات', 'قائمة الفحوصات'],
  ['موعد_المراجعة', 'موعد المراجعة'], ['أيام_الإجازة', 'أيام الإجازة'], ['من_تاريخ', 'من تاريخ'], ['إلى_تاريخ', 'إلى تاريخ'], ['اسم_الطبيب', 'اسم الطبيب'],
  ['المبلغ', 'المبلغ'], ['المبلغ_كتابة', 'المبلغ كتابة'], ['رقم_الفاتورة', 'رقم الفاتورة'], ['جدول_كشف_الحساب', 'جدول كشف الحساب'], ['التاريخ', 'تاريخ اليوم'], ['التاريخ_الهجري', 'التاريخ الهجري']];

/* ---------- creating ---------- */
window.newDoc = async (kind, ids, extra = {}) => {
  try {
    const r = await api('/documents', { body: { kind, ...ids, ...extra } });
    closeModal();
    location.hash = '#/doc/' + r.id;
  } catch (e) { fail(e); }
};
// From the visit screen: save the visit first so the document has the latest medicines and diagnosis.
window.visitDoc = async (kind) => {
  try {
    if (state.collectVisit && state.curVisit) await api('/visits/' + state.curVisit.id, { method: 'PUT', body: state.collectVisit() });
    await newDoc(kind, { visit_id: state.curVisit.id });
  } catch (e) { fail(e); }
};
window.docMenu = (patient, visit) => {
  const isDoc = can('doctor', 'admin');
  const kinds = Object.keys(DOC_KINDS).filter((k) => k !== 'receipt');
  modal(`<h2>مستند جديد</h2><p class="muted small" style="margin-top:-6px">${esc(patient.name)}${visit ? ` · زيارة ${fmtDate(visit.created_at)}` : ''}. يُملأ تلقائياً من بيانات المريض${visit ? ' والزيارة' : ''}، وتقدر تعدّل أي كلمة قبل الحفظ.</p>
    <div class="doc-kinds">${kinds.map((k) => { const off = VISIT_KINDS.includes(k) && !isDoc; return `<a class="${off ? 'off' : ''}" data-kind="${k}"><div class="chip-ic c-brand" style="width:36px;height:36px">${ic(DOC_KINDS[k][1])}</div><b>${DOC_KINDS[k][0]}</b><span class="xs muted">${DOC_KINDS[k][2]}</span></a>`; }).join('')}</div>
    ${visit ? '' : '<p class="xs muted mt">الوصفة والإجازة تُصدر من شاشة الزيارة ليأخذ الأدوية والتشخيص منها. من هنا تُفتح بدون زيارة وتملأها بنفسك.</p>'}
    <div class="modal-foot"><button class="btn ghost" onclick="closeModal()">إلغاء</button></div>`, true);
  $$('[data-kind]').forEach((a) => (a.onclick = () => newDoc(a.dataset.kind, visit ? { visit_id: visit.id } : { patient_id: patient.id }, visit ? {} : { new: 1 })));
};

/* ---------- patient tab ---------- */
async function docsTab(p) {
  const list = await api('/documents?patient_id=' + p.id);
  return `<div class="card flush"><div class="card-h" style="padding:16px 18px 10px"><div><h2>المستندات</h2><div class="xs muted">الوصفات والتقارير والإجازات وسندات القبض. كل مستند قابل للتعديل والتحميل PDF.</div></div>
    <div class="row" style="gap:6px"><button class="btn sm" onclick="newDoc('statement',{patient_id:${p.id}},{new:1})">${ic('list')}كشف حساب</button><button class="btn primary sm" onclick="docMenu(state.curPatient)">${ic('plus')}مستند جديد</button></div></div>
    ${list.length ? `<div class="list" style="padding:0 18px 10px">${list.map((d) => `<a href="#/doc/${d.id}" style="color:inherit"><div class="chip-ic ${d.status === 'cancelled' ? 'c-red' : 'c-brand'}" style="width:38px;height:38px">${ic((DOC_KINDS[d.kind] || DOC_KINDS.custom)[1])}</div>
      <div class="grow"><b>${esc(d.title)}</b> <span class="badge plain num">${esc(d.doc_no)}</span><div class="xs muted">${fmtDate(d.created_at)}${d.doctor_name ? ' · ' + esc(d.doctor_name) : ''}${d.edits ? ` · عُدّل <span class="num">${d.edits}</span> مرة` : ''}</div></div>${badge(DOC_STATUS, d.status)}${ic('left')}</a>`).join('')}</div>` : emptyBox('لا توجد مستندات بعد', 'file')}</div>`;
}
window.growthTabs = Object.assign(window.growthTabs || {}, { docs: docsTab });

/* ---------- the editor ---------- */
const fmtBar = () => `<div class="fmt"><button type="button" data-cmd="bold" title="عريض">B</button><button type="button" data-cmd="italic" title="مائل"><i>I</i></button><button type="button" data-cmd="underline" title="تسطير"><u>U</u></button></div>
  <div class="fmt"><button type="button" data-cmd="insertUnorderedList" title="نقاط">•</button><button type="button" data-cmd="insertOrderedList" title="ترقيم">1.</button></div>
  <div class="fmt"><button type="button" data-cmd="justifyRight" title="يمين">⇥</button><button type="button" data-cmd="justifyCenter" title="وسط">≡</button><button type="button" data-cmd="justifyLeft" title="يسار">⇤</button></div>
  <div class="fmt"><button type="button" data-cmd="bigger" title="تكبير الخط">A+</button><button type="button" data-cmd="smaller" title="تصغير الخط">A-</button><button type="button" data-cmd="table" title="إدراج جدول">▦</button><button type="button" data-cmd="hr" title="خط فاصل">―</button><button type="button" data-cmd="removeFormat" title="إزالة التنسيق">⌫</button></div>
  <div class="fmt"><button type="button" data-cmd="undo" title="تراجع">↶</button><button type="button" data-cmd="redo" title="إعادة">↷</button></div>`;
function bindFmt(root, target) {
  $$('[data-cmd]', root).forEach((b) => b.addEventListener('mousedown', (ev) => {
    ev.preventDefault();
    const c = b.dataset.cmd;
    if (document.activeElement !== target && !target.contains(document.activeElement)) target.focus();
    if (c === 'bigger' || c === 'smaller') { const cur = Number(document.queryCommandValue('fontSize')) || 3; document.execCommand('fontSize', false, String(Math.max(1, Math.min(7, cur + (c === 'bigger' ? 1 : -1))))); }
    else if (c === 'table') document.execCommand('insertHTML', false, '<table><tbody><tr><th>&nbsp;</th><th>&nbsp;</th><th>&nbsp;</th></tr><tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr><tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr></tbody></table><p><br></p>');
    else if (c === 'hr') document.execCommand('insertHTML', false, '<hr><p><br></p>');
    else document.execCommand(c, false, null);
    target.dispatchEvent(new Event('input'));
  }));
}
const fitStage = () => { const st = $('.doc-stage'); const a4 = st && $('.a4', st); if (!a4) return; const f = Math.min(1, (st.clientWidth - 4) / 794); a4.style.setProperty('--fit', f); st.style.height = f < 1 ? (a4.offsetHeight * f + 30) + 'px' : ''; };
window.addEventListener('resize', fitStage);

let docDirty = false;
routes.doc = async (view, id) => {
  const d = await api('/documents/' + id);
  state.curDoc = d; docDirty = false;
  const L = await lookups();
  const active = d.status === 'active';
  const back = d.visit_id && can('doctor', 'admin') ? `#/visit/${d.visit_id}` : d.patient ? `#/patient/${d.patient.id}` : '#/dashboard';
  view.innerHTML = `<a href="${back}" class="crumb no-print" onclick="state.ptab='docs'">${ic('back')}${d.patient ? esc(d.patient.name) : 'رجوع'}</a>
    ${pageHead(`${esc(d.title)} <span class="badge plain num">${esc(d.doc_no)}</span>`, `${badge(DOC_STATUS, d.status)} ${d.edits ? `<a onclick="docVersions(${d.id})">عُدّل <span class="num">${d.edits}</span> مرة · السجل</a>` : '<span class="xs muted">لم يُعدّل بعد</span>'}`,
      `${active ? `<button class="btn primary" id="docSave">${ic('check')}حفظ</button>` : ''}<button class="btn" id="docPdf">${ic('download')}تحميل PDF</button><button class="btn" id="docPrint">${ic('print')}طباعة</button>${d.patient && d.patient.phone ? `<button class="btn" id="docWa">${ic('wa')}واتساب</button>` : ''}`)}
    ${active ? `<div class="doc-tools no-print">${fmtBar()}<div class="grow"></div>
      <label class="row nowrap xs" style="gap:6px">يوقّعه<select id="docDoctor" style="width:auto;min-width:150px">${opts(L.doctors, d.doctor_id || '', undefined, 'بدون توقيع')}</select></label>
      ${d.visit_id || d.invoice_id || ['statement'].includes(d.kind) ? `<button class="btn sm ghost" id="docRegen" title="يعيد ملء المستند من بيانات الزيارة الحالية">${ic('clock')}تحديث من البيانات</button>` : ''}
      <button class="btn sm ghost" id="docLink">${ic('link')}نسخ الرابط</button>${can('doctor', 'admin') ? `<button class="btn sm ghost danger" id="docCancel">إلغاء المستند</button>` : ''}</div>` : `<div class="note red mb">${ic('alert')}<div>هذا المستند ملغي. رابط التحقق يظهر للجميع أنه ملغي.</div></div>`}
    <div class="doc-stage">${docPageHtml(d, { editable: active })}</div>`;
  fitStage();
  const body = $('#docBody'), title = $('#docTitle');
  const mark = () => { docDirty = true; const b = $('#docSave'); if (b) b.classList.add('pulse'); };
  if (body) { body.addEventListener('input', mark); title.addEventListener('input', mark); title.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); }); bindFmt(view, body); }
  const save = async (quiet) => {
    if (!active || !docDirty) return state.curDoc;
    const doctor = $('#docDoctor');
    const r = await api('/documents/' + id, { method: 'PUT', body: { title: title.innerText.trim() || d.title, body: body.innerHTML, doctor_id: doctor ? doctor.value || null : undefined } });
    state.curDoc = r; docDirty = false; $('#docSave')?.classList.remove('pulse');
    if (!quiet) toast('تم حفظ المستند');
    return r;
  };
  state.saveDoc = save;
  if ($('#docSave')) $('#docSave').onclick = async () => { try { await save(); route(); } catch (e) { fail(e); } };
  if ($('#docDoctor')) $('#docDoctor').onchange = () => { docDirty = true; save().then(() => route()).catch(fail); };
  $('#docPdf').onclick = async (ev) => { try { const cur = await save(true); await downloadPdf(docPageHtml(cur), `${cur.title} ${cur.doc_no}`, ev.currentTarget); } catch (e) { fail(e); } };
  $('#docPrint').onclick = async () => { try { printHtml(docPageHtml(await save(true))); } catch (e) { fail(e); } };
  if ($('#docWa')) $('#docWa').onclick = async () => { try { const cur = await save(true); window.open(waLink(cur.patient.phone, `مرحباً ${firstOf(cur.patient.name)}، هذه ${cur.title} من ${state.clinic.name}. تقدر تفتحها وتحملها PDF من الرابط: ${cur.url}`), '_blank'); } catch (e) { fail(e); } };
  if ($('#docLink')) $('#docLink').onclick = async () => { try { const cur = await save(true); await navigator.clipboard.writeText(cur.url); toast('تم نسخ رابط المستند'); } catch (e) { toast(state.curDoc.url); } };
  if ($('#docRegen')) $('#docRegen').onclick = async () => { if (!confirm('إعادة ملء المستند من البيانات الحالية؟ النص الحالي يُحفظ في السجل ويمكن استرجاعه.')) return; try { await api(`/documents/${id}/regenerate`, { body: {} }); docDirty = false; toast('تم التحديث'); route(); } catch (e) { fail(e); } };
  if ($('#docCancel')) $('#docCancel').onclick = async () => { if (!confirm('إلغاء هذا المستند؟ يبقى محفوظاً ويظهر في رابط التحقق أنه ملغي.')) return; try { await api(`/documents/${id}/cancel`, { body: {} }); toast('تم إلغاء المستند'); route(); } catch (e) { fail(e); } };
};
// Leaving the editor with unsaved changes saves them quietly.
window.addEventListener('hashchange', () => { if (docDirty && state.saveDoc) { state.saveDoc(true).then(() => toast('تم حفظ التعديلات')).catch(() => {}); } });
window.addEventListener('beforeunload', (e) => { if (docDirty) { e.preventDefault(); e.returnValue = ''; } });

window.docVersions = async (id) => {
  const list = await api(`/documents/${id}/versions`);
  modal(`<h2>سجل تعديلات المستند</h2><p class="muted small" style="margin-top:-6px">كل حفظ يحتفظ بالنسخة السابقة. تقدر تعرض أي نسخة أو ترجع لها.</p>
    <div class="list">${list.map((v, i) => `<div><span class="badge plain num">${list.length - i}</span><div class="grow"><b>${esc(v.title)}</b><div class="xs muted">قبل تعديل ${fmtShort(v.saved_at)} · <span class="num">${v.saved_at.slice(11, 16)}</span> · ${esc(v.user_name || '')}</div></div><button class="btn sm" onclick="docVersionView(${id},${v.id})">عرض</button></div>`).join('')}</div>
    <div class="modal-foot"><button class="btn ghost" onclick="closeModal()">إغلاق</button></div>`);
};
window.docVersionView = async (id, vid) => {
  const v = await api(`/documents/${id}/versions/${vid}`);
  const d = state.curDoc;
  modal(`<div class="row between mb"><h2 style="margin:0">نسخة سابقة · ${fmtShort(v.saved_at)}</h2><div class="row" style="gap:6px">${d.status === 'active' ? `<button class="btn primary sm" id="vRestore">استرجاع هذه النسخة</button>` : ''}<button class="btn ghost sm" onclick="docVersions(${id})">رجوع</button></div></div>
    <div class="doc-stage" style="max-height:70vh;overflow:auto">${docPageHtml({ ...d, title: v.title, body: v.body })}</div>`, true);
  if ($('#vRestore')) $('#vRestore').onclick = async () => { try { await api('/documents/' + id, { method: 'PUT', body: { title: v.title, body: v.body } }); closeModal(); toast('تم استرجاع النسخة'); route(); } catch (e) { fail(e); } };
};

/* ---------- invoices: PDF, receipt, correction by credit note ---------- */
function invoicePageData(i) {
  const credit = i.doc_type === 'credit';
  const due = i.patient_share - i.paid;
  const rows = i.items.map((it, n) => `<tr><td>${n + 1}</td><td>${esc(it.description)}</td><td>${it.qty}</td><td>${fmtNum(it.unit_price)}</td><td>${fmtNum(it.line_total)}</td></tr>`).join('');
  const tr = (k, v, b) => `<tr><td>${b ? `<b>${k}</b>` : k}</td><td style="text-align: left">${b ? `<b>${v}</b>` : v}</td></tr>`;
  const body = `<table class="pt"><tbody><tr><td><b>العميل:</b> ${esc(i.patient_name)}</td><td><b>رقم الملف:</b> ${i.file_no}</td><td><b>الهوية:</b> ${esc(i.national_id || '-')}</td></tr>
      <tr><td><b>طريقة الدفع:</b> ${esc(i.pay_method || '-')}</td><td colspan="2">${i.insurer_name ? `<b>التأمين:</b> ${esc(i.insurer_name)} ${esc(i.member_no || '')}` : '<b>نقدي</b>'}</td></tr></tbody></table>
    ${credit && i.links.ref ? `<p><b>إشعار دائن عن الفاتورة رقم:</b> <span dir="ltr">${esc(i.links.ref.invoice_no)}</span>${i.credit_reason ? ` · <b>السبب:</b> ${esc(i.credit_reason)}` : ''}</p>` : ''}
    ${i.links && i.links.replaces ? `<p><b>بدلاً من الفاتورة رقم:</b> <span dir="ltr">${esc(i.links.replaces.invoice_no)}</span></p>` : ''}
    <table><thead><tr><th>#</th><th>البيان</th><th>الكمية</th><th>سعر الوحدة (ر.س)</th><th>الإجمالي (ر.س)</th></tr></thead><tbody>${rows}</tbody></table>
    <table style="width: 340px; margin-inline-start: auto"><tbody>${tr('المجموع', fmtNum(i.subtotal))}${i.discount ? tr('الخصم', fmtNum(i.discount)) : ''}${tr(`ضريبة القيمة المضافة ${i.vat_rate}%`, fmtNum(i.vat))}
      ${tr('الإجمالي شامل الضريبة', fmtNum(i.total) + ' ر.س', true)}${i.insurance_share ? tr('حصة التأمين', fmtNum(i.insurance_share)) + tr('حصة المريض', fmtNum(i.patient_share)) : ''}${credit ? '' : tr('المدفوع', fmtNum(i.paid)) + (due > 0.005 ? tr('المتبقي', fmtNum(due), true) : '')}</tbody></table>
    <p><small>المبلغ كتابة: ${esc(i.total_words || '')}</small></p>`;
  return { title: credit ? 'إشعار دائن' : ctry().code === 'EG' ? 'فاتورة' : 'فاتورة ضريبية مبسطة', doc_no: i.invoice_no, created_at: i.issued_at, body, qr: ctry().code === 'EG' ? null : i.qr_image, status: i.status === 'void' && !credit ? 'cancelled' : 'active',
    clinic: { ...state.clinic, ...i.clinic, doc_qr: 1 } };
}
window.invoicePdf = async (id, btn) => {
  try {
    const i = await api('/invoices/' + id);
    const d = invoicePageData(i);
    await downloadPdf(docPageHtml(d, { noSign: true, forceQr: true, qrLabel: 'رمز هيئة الزكاة والضريبة والجمارك', extraMeta: [['وقت الإصدار', `<span dir="ltr">${i.issued_at.slice(11, 16)}</span>`]] }), `${d.title} ${i.invoice_no}`, btn);
  } catch (e) { fail(e); }
};
window.invoiceReceipt = (id) => newDoc('receipt', { invoice_id: id });
window.editInvoice = async (id) => {
  const i = await api('/invoices/' + id);
  const d = await api('/patients/' + i.patient_id);
  invoiceForm(d.patient, i.visit_id, i);
};
window.voidInvoice = (id) => {
  modal(`<h2>إلغاء الفاتورة</h2><p class="muted small" style="margin-top:-6px">الفاتورة الضريبية لا تُحذف. يصدر البرنامج إشعاراً دائناً مرتبطاً بها في سلسلة الفواتير الإلكترونية، وتظهر الفاتورة ملغاة.</p>
    <form id="vdf"><div class="field"><label>سبب الإلغاء</label><input name="reason" required placeholder="مثل: طلب المريض، خطأ في الخدمة"></div>
    <div class="modal-foot"><button class="btn danger">إصدار إشعار دائن وإلغاء الفاتورة</button><button type="button" class="btn ghost" onclick="closeModal()">رجوع</button></div></form>`);
  $('#vdf').onsubmit = async (e) => { e.preventDefault(); try { const r = await api(`/invoices/${id}/void`, { body: { reason: e.target.reason.value } }); closeModal(); toast('صدر الإشعار الدائن ' + r.credit_note.invoice_no); route(); } catch (err) { fail(err); } };
};
window.invoiceLinksNote = (i) => {
  const L = i.links || {};
  const parts = [];
  if (i.doc_type === 'credit' && L.ref) parts.push(`إشعار دائن يلغي الفاتورة <a href="#/invoice/${L.ref.id}" class="num">${esc(L.ref.invoice_no)}</a>${i.credit_reason ? `. السبب: ${esc(i.credit_reason)}` : ''}`);
  if (L.replaces) parts.push(`فاتورة معدّلة بدلاً من <a href="#/invoice/${L.replaces.id}" class="num">${esc(L.replaces.invoice_no)}</a>`);
  if (L.credit_note) parts.push(`أُلغيت بالإشعار الدائن <a href="#/invoice/${L.credit_note.id}" class="num">${esc(L.credit_note.invoice_no)}</a>${L.credit_note.credit_reason ? ` (${esc(L.credit_note.credit_reason)})` : ''}`);
  if (L.replaced_by) parts.push(`الفاتورة الصحيحة: <a href="#/invoice/${L.replaced_by.id}" class="num">${esc(L.replaced_by.invoice_no)}</a>`);
  return parts.length ? `<div class="note brand mb no-print">${ic('inv')}<div>${parts.join(' · ')}</div></div>` : '';
};

/* ---------- settings: letterhead and templates ---------- */
const sampleDoc = () => ({ title: 'وصفة طبية', doc_no: 'RX-2027-00001', created_at: todayStr(), status: 'active', clinic: state.clinic,
  doctor: { name: state.me.role === 'doctor' ? state.me.name : 'د. خالد العتيبي', specialty: 'باطنية', license_no: '12-R-345678', stamp: state.me.stamp },
  body: '<table class="pt"><tbody><tr><td><b>المريض:</b> محمد أحمد</td><td><b>رقم الملف:</b> 1001</td><td><b>العمر:</b> 34 سنة</td></tr></tbody></table><h2 style="font-size: 26px">℞</h2><table><thead><tr><th>الدواء</th><th>الجرعة</th><th>عدد المرات</th><th>المدة</th></tr></thead><tbody><tr><td><b>Paracetamol 500mg</b></td><td>قرص</td><td>3 مرات يومياً</td><td>5 أيام</td></tr></tbody></table>' });
window.printsHtml = async () => {
  const c = state.clinic;
  const tpls = await api('/doc-templates');
  state.cache.tpls = tpls;
  return `<div class="grid g21"><div><form id="lhf" class="card mb"><div class="card-h"><div><h2>ورق العيادة (الترويسة)</h2><div class="xs muted">يظهر على الوصفات والتقارير والفواتير وملفات PDF</div></div></div>
      <div class="row" style="gap:14px;align-items:center;margin-bottom:12px"><div style="width:120px;height:80px;border:1px dashed var(--line);border-radius:12px;display:grid;place-items:center;background:#fff;overflow:hidden">${c.logo ? `<img src="${esc(c.logo)}" style="max-width:110px;max-height:72px">` : '<span class="xs muted">بدون شعار</span>'}</div>
        <div class="row" style="gap:6px"><label class="btn sm">${ic('download')}رفع الشعار<input type="file" accept="image/png,image/jpeg" hidden id="logoIn"></label>${c.logo ? `<button type="button" class="btn sm ghost danger" id="logoDel">حذف الشعار</button>` : ''}</div></div>
      <div class="grid g2" style="gap:10px"><div class="field"><label>لون الورق</label><input type="color" name="doc_color" value="${esc(c.doc_color || '#0e7c86')}" style="height:42px;padding:4px"></div>
        <div class="field"><label>رمز التحقق QR</label><select name="doc_qr"><option value="1" ${c.doc_qr !== 0 ? 'selected' : ''}>يظهر على المستندات</option><option value="0" ${c.doc_qr === 0 ? 'selected' : ''}>لا يظهر</option></select></div></div>
      <div class="field"><label>سطر تحت الترويسة (اختياري)</label><input name="doc_header" value="${esc(c.doc_header || '')}" placeholder="مثل: استشاريون في الجلدية والتجميل والأسنان"></div>
      <div class="field"><label>نص أسفل الصفحة (اختياري)</label><input name="doc_footer" value="${esc(c.doc_footer || '')}" placeholder="مثل: الرياض، حي النخيل، طريق الملك فهد · واتساب 0551234567"></div>
      <button class="btn primary">حفظ</button></form>
    <div class="card flush"><div class="card-h" style="padding:16px 18px 6px"><div><h2>قوالب المستندات</h2><div class="xs muted">النص الذي يُملأ تلقائياً عند إنشاء كل مستند. عدّله بصيغة عيادتك.</div></div></div>
      <div class="list" style="padding:0 18px 8px">${tpls.map((t) => `<div><div class="chip-ic c-brand" style="width:36px;height:36px">${ic((DOC_KINDS[t.kind] || DOC_KINDS.custom)[1])}</div><div class="grow"><b>${esc(t.title)}</b><div class="xs muted">${t.builtin ? 'القالب الأصلي' : 'معدّل من العيادة'}</div></div><button class="btn sm" onclick="tplEditor('${t.kind}')">${ic('edit')}تعديل</button></div>`).join('')}</div></div></div>
    <div class="card"><div class="card-h"><h2>معاينة</h2></div><div style="height:480px;overflow:hidden"><div class="a4-mini" id="lhPrev">${docPageHtml(sampleDoc())}</div></div></div></div>`;
};
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'lhf') return;
  e.preventDefault();
  try { state.clinic = await api('/clinic', { method: 'PUT', body: { ...formData(e.target), doc_qr: Number(e.target.doc_qr.value) } }); toast('تم الحفظ'); route(); } catch (err) { fail(err); }
});
document.addEventListener('input', (e) => {
  const f = e.target.form;
  if (!f || f.id !== 'lhf' || !$('#lhPrev')) return;
  const d = formData(f);
  $('#lhPrev').innerHTML = docPageHtml({ ...sampleDoc(), clinic: { ...state.clinic, ...d, doc_qr: Number(d.doc_qr) } });
});
// Shrinks an uploaded image in the browser; PNG keeps transparency (stamps), JPEG for photos.
const shrinkImage = (file, max, png) => new Promise((res, rej) => {
  const img = new Image();
  img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.9)); URL.revokeObjectURL(img.src); };
  img.onerror = () => rej(new Error('الصورة غير صالحة'));
  img.src = URL.createObjectURL(file);
});
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'logoIn' || !e.target.files[0]) return;
  try { const logo = await shrinkImage(e.target.files[0], 420, e.target.files[0].type === 'image/png'); state.clinic = await api('/clinic', { method: 'PUT', body: { logo } }); toast('تم رفع الشعار'); route(); } catch (err) { fail(err); }
});
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#logoDel')) return;
  try { state.clinic = await api('/clinic', { method: 'PUT', body: { logo: '' } }); route(); } catch (err) { fail(err); }
});
window.tplEditor = (kind) => {
  const t = state.cache.tpls.find((x) => x.kind === kind);
  modal(`<h2>قالب: ${esc(DOC_KINDS[kind][0])}</h2><div class="field"><label>عنوان المستند</label><input id="tplTitle" value="${esc(t.title)}"></div>
    <div class="xs muted">اضغط على أي خانة لإضافتها في مكان المؤشر. تُستبدل ببيانات المريض والزيارة عند إنشاء المستند.</div>
    <div class="ph-chips">${PH.map(([k, l]) => `<button type="button" data-ph="${k}">${l}</button>`).join('')}</div>
    <div class="doc-tools" style="position:static">${fmtBar()}</div>
    <div class="tpl-edit" id="tplBody" contenteditable="true" data-noi18n>${t.body}</div>
    <div class="modal-foot"><button class="btn primary" id="tplSave">حفظ القالب</button>${t.builtin ? '' : `<button class="btn ghost" id="tplReset">استرجاع القالب الأصلي</button>`}<button class="btn ghost" onclick="closeModal()">إلغاء</button></div>`, true);
  const ed = $('#tplBody');
  bindFmt($('.modal'), ed);
  $$('[data-ph]').forEach((b) => b.addEventListener('mousedown', (ev) => { ev.preventDefault(); ed.focus(); document.execCommand('insertText', false, `{${b.dataset.ph}}`); }));
  $('#tplSave').onclick = async () => { try { await api('/doc-templates/' + kind, { method: 'PUT', body: { title: $('#tplTitle').value, body: ed.innerHTML } }); closeModal(); toast('تم حفظ القالب'); route(); } catch (e) { fail(e); } };
  if ($('#tplReset')) $('#tplReset').onclick = async () => { if (!confirm('استرجاع النص الأصلي لهذا القالب؟')) return; try { await api('/doc-templates/' + kind, { method: 'DELETE' }); closeModal(); route(); } catch (e) { fail(e); } };
};
// Each doctor's own stamp/signature and license number, from the account menu.
window.myStamp = () => {
  const me = state.me;
  modal(`<h2>ختمي وتوقيعي</h2><p class="muted small" style="margin-top:-6px">يظهر تحت اسمك على الوصفات والتقارير التي توقّعها. ارفع صورة الختم أو التوقيع (PNG بخلفية شفافة أفضل)، أو وقّع بإصبعك.</p>
    <div class="field"><label>رقم التصنيف المهني</label><input id="stLic" value="${esc(me.license_no || '')}" dir="ltr" placeholder="12-R-345678"></div>
    <div class="row" style="gap:6px;margin-bottom:8px"><label class="btn sm">${ic('download')}رفع صورة<input type="file" accept="image/png,image/jpeg" hidden id="stIn"></label><span class="xs muted">أو وقّع هنا:</span></div>
    ${sigBox('stSig')}<div id="stPrev" style="height:90px;display:flex;align-items:center">${me.stamp ? `<img src="${esc(me.stamp)}" style="max-height:88px">` : ''}</div>
    <div class="modal-foot"><button class="btn primary" id="stSave">حفظ</button>${me.stamp ? '<button class="btn ghost danger" id="stDel">حذف الختم</button>' : ''}<button class="btn ghost" onclick="closeModal()">إلغاء</button></div>`);
  const pad = mountSig('stSig');
  let img = null;
  $('#stIn').onchange = async (e) => { try { img = await shrinkImage(e.target.files[0], 360, true); $('#stPrev').innerHTML = `<img src="${img}" style="max-height:88px">`; } catch (err) { fail(err); } };
  const send = async (stamp) => { await api('/my-stamp', { method: 'PUT', body: { stamp, license_no: $('#stLic').value } }); state.me.stamp = stamp; state.me.license_no = $('#stLic').value; closeModal(); toast('تم الحفظ'); };
  $('#stSave').onclick = async () => { try { await send(img || (!pad.empty() ? pad.toDataURL() : me.stamp || null)); } catch (e) { fail(e); } };
  if ($('#stDel')) $('#stDel').onclick = async () => { try { await send(null); } catch (e) { fail(e); } };
};
