/* Finance (invoices, expenses, daily closing), reports and settings */
const PAY_METHODS = ['مدى', 'نقدي', 'بطاقة ائتمانية', 'تحويل', 'Apple Pay'];
const EXP_CATS = ['رواتب', 'إيجار', 'مستلزمات طبية', 'كهرباء ومياه', 'صيانة', 'تسويق', 'اتصالات وبرامج', 'رسوم حكومية', 'أخرى'];

window.invoiceForm = async (patient, visitId, edit) => {
  if (!patient) return toast('افتح ملف المريض أولاً', true);
  const L = await lookups();
  const services = L.services.filter((s) => s.active);
  const row = () => `<tr><td><select name="service_id">${opts(services, '', (s) => s.name)}</select></td><td style="width:84px"><input name="qty" type="number" min="1" value="1"></td><td style="width:120px"><input name="unit_price" type="number" min="0" step="0.01"></td><td style="width:44px"><button type="button" class="btn sm ghost danger" data-del>${ic('x')}</button></td></tr>`;
  modal(`<h2>${edit ? `تعديل الفاتورة <span class="num">${esc(edit.invoice_no)}</span>` : 'فاتورة جديدة'}</h2>${edit ? '<div class="note brand mb"><div>الفاتورة الضريبية لا تُعدّل مباشرة. عند الحفظ يصدر إشعار دائن يلغي الفاتورة الحالية، وتصدر فاتورة جديدة صحيحة، وينتقل المبلغ المدفوع إليها تلقائياً.</div></div>' : ''}<div class="mb">${who(patient.name, `ملف <span class="num">${patient.file_no}</span> · ${esc(patient.insurer_name || 'نقدي')}`)}</div><form id="if">
    <table class="rxt"><thead><tr><th>الخدمة</th><th>الكمية</th><th>السعر</th><th></th></tr></thead><tbody id="items">${row()}</tbody></table>
    <button type="button" class="btn sm soft" id="additem" style="margin:10px 0 14px">${ic('plus')}خدمة</button>
    <div class="grid g3" style="gap:10px">
      <div class="field"><label>خصم (ر.س)</label><input name="discount" type="number" min="0" step="0.01" value="0"></div>
      <div class="field"><label>طريقة الدفع</label><select name="pay_method">${PAY_METHODS.map((m) => `<option>${m}</option>`).join('')}</select></div>
      <div class="field"><label>التأمين</label><select name="use_insurance" ${patient.insurer_id ? '' : 'disabled'}><option value="1">${patient.insurer_id ? esc(patient.insurer_name) : 'لا يوجد تأمين'}</option>${patient.insurer_id ? '<option value="0">نقدي بدون تأمين</option>' : ''}</select></div>
    </div>
    <div id="refbox"></div><div id="plusbox"></div><div class="card" id="calc" style="background:var(--surface-2);box-shadow:none"></div>
    ${edit ? '<div class="field" style="margin-top:12px"><label>سبب التعديل</label><input name="reason" required placeholder="مثل: خطأ في السعر، إضافة خدمة"></div>' : '<label class="check" style="margin-top:12px"><input type="checkbox" name="pay_now" checked>تحصيل حصة المريض الآن</label>'}
    <div class="modal-foot"><button class="btn primary">${edit ? 'حفظ التعديل' : 'إصدار الفاتورة'}</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`, true);
  const f = $('#if');
  let last = null;
  const refs = () => ($('#refbox').read ? $('#refbox').read() : []);
  const memberOff = (items) => ($('#plusbox').read ? $('#plusbox').read(items) : 0);
  const itemsOf = () => [...$('#items').rows].map((tr) => ({ qty: $('[name=qty]', tr).value, unit_price: $('[name=unit_price]', tr).value }));
  const read = (forPreview = true) => ({
    patient_id: patient.id, visit_id: visitId || null, discount: forPreview ? (Number(f.discount.value) || 0) + refs().reduce((s, c) => s + c.amount, 0) + memberOff(itemsOf()) : f.discount.value,
    use_membership: forPreview ? undefined : !!($('#plusbox').use && $('#plusbox').use()),
    referral_credits: forPreview ? undefined : refs().map((c) => ({ id: c.id, side: c.side })), pay_method: f.pay_method.value,
    use_insurance: patient.insurer_id && f.use_insurance.value === '1',
    items: [...$('#items').rows].map((tr) => ({ service_id: $('[name=service_id]', tr).value, description: !$('[name=service_id]', tr).value && tr.dataset.desc ? tr.dataset.desc : undefined, qty: $('[name=qty]', tr).value, unit_price: $('[name=unit_price]', tr).value })),
  });
  const calc = async () => {
    try {
      last = await api('/invoices/preview', { body: read() });
      $('#calc').innerHTML = `<dl class="dl">${refs().length ? `<dt>منها خصم الترشيح</dt><dd>${money(refs().reduce((s, c) => s + c.amount, 0))}</dd>` : ''}<dt>الإجمالي قبل الضريبة</dt><dd>${money(last.subtotal - last.discount)}</dd><dt>ضريبة القيمة المضافة <span class="num">${last.vatRate}%</span></dt><dd>${money(last.vat)}</dd>${last.insuranceShare ? `<dt>على التأمين</dt><dd>${money(last.insuranceShare)}</dd>` : ''}<dt style="color:var(--ink);font-weight:600">المطلوب من المريض</dt><dd style="font-size:18px;color:var(--brand-ink)">${money(last.patientShare)}</dd></dl>${last.vatRate === 0 ? '<div class="xs muted" style="margin-top:8px">ضريبة صفرية: مواطن سعودي تتحمل الدولة ضريبته في الخدمات الصحية الخاصة.</div>' : ''}`;
    } catch (e) { fail(e); }
  };
  const fillPrice = (tr) => { const s = services.find((x) => String(x.id) === $('[name=service_id]', tr).value); $('[name=unit_price]', tr).value = s ? s.price : 0; };
  if (edit) {
    $('#items').innerHTML = edit.items.map(() => row()).join('');
    [...$('#items').rows].forEach((tr, n) => { const it = edit.items[n]; if (!it.service_id || !services.some((x) => x.id === it.service_id)) { tr.dataset.desc = it.description; $('[name=service_id]', tr).insertAdjacentHTML('afterbegin', `<option value="">${esc(it.description)}</option>`); } $('[name=service_id]', tr).value = it.service_id && services.some((x) => x.id === it.service_id) ? it.service_id : ''; $('[name=qty]', tr).value = it.qty; $('[name=unit_price]', tr).value = it.unit_price; });
    f.discount.value = edit.discount || 0; if (edit.pay_method) f.pay_method.value = edit.pay_method; if (patient.insurer_id) f.use_insurance.value = edit.insurer_id ? '1' : '0';
  } else fillPrice($('#items').rows[0]);
  f.addEventListener('change', (e) => { if (e.target.name === 'service_id') fillPrice(e.target.closest('tr')); calc(); });
  f.addEventListener('click', (e) => { const del = e.target.closest('[data-del]'); if (del && $('#items').rows.length > 1) { del.closest('tr').remove(); calc(); } });
  $('#additem').onclick = () => { $('#items').insertAdjacentHTML('beforeend', row()); fillPrice($('#items').rows[$('#items').rows.length - 1]); calc(); };
  calc();
  if (!edit) { referralCreditsBox(patient.id, $('#refbox'), calc); if (window.invoicePlusBox) invoicePlusBox(patient, $('#plusbox'), f, calc); }
  if (edit && edit.paid > 0) $('#calc').insertAdjacentHTML('afterend', '<label class="check" style="margin-top:10px"><input type="checkbox" name="refund_to_wallet" checked>لو المبلغ الجديد أقل، يُرد الفرق لمحفظة المريض</label>');
  f.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await calc();
      const body = read(false);
      if (edit) { body.reason = f.reason.value; body.refund_to_wallet = !!(f.refund_to_wallet && f.refund_to_wallet.checked); const r = await api(`/invoices/${edit.id}/replace`, { body }); closeModal(); toast(`صدرت الفاتورة ${r.invoice_no} والإشعار الدائن ${r.credit_note.invoice_no}` + (r.refund ? (r.refund_to_wallet ? `، أُضيف ${fmtNum(r.refund)} ر.س لمحفظة المريض` : `، يُرد للمريض ${fmtNum(r.refund)} ر.س`) : '')); location.hash = '#/invoice/' + r.id; return; }
      body.paid = f.pay_now.checked ? last.patientShare : 0;
      const r = await api('/invoices', { body }); closeModal(); toast('صدرت الفاتورة ' + r.invoice_no); location.hash = '#/invoice/' + r.id;
    } catch (err) { fail(err); }
  };
};

const rangeInputs = (from, to) => `<div class="row nowrap" style="gap:6px"><input type="date" id="from" value="${from}" style="width:150px"><span class="small muted">إلى</span><input type="date" id="to" value="${to}" style="width:150px"></div>`;
const bindRange = (keyFrom, keyTo) => { $('#from').onchange = (e) => { state[keyFrom] = e.target.value; route(); }; $('#to').onchange = (e) => { state[keyTo] = e.target.value; route(); }; };

routes.finance = async (view, tab = 'invoices') => {
  const tabs = [['invoices', 'الفواتير'], ['closing', 'إقفال اليوم']];
  if (can('admin', 'accountant')) { tabs.splice(1, 0, ['expenses', 'المصروفات']); tabs.push(['month', 'إقفال الشهر']); }
  if (!tabs.some((t) => t[0] === tab)) tab = 'invoices';
  const tabsHtml = `<div class="tabs no-print">${tabs.map((t) => `<a href="#/finance/${t[0]}" class="${t[0] === tab ? 'active' : ''}">${t[1]}</a>`).join('')}</div>`;
  if (tab === 'month') return monthCloseView(view, tabsHtml);
  const from = state.finFrom || todayStr().slice(0, 8) + '01', to = state.finTo || todayStr();
  if (tab === 'invoices') {
    const list = await api(`/invoices?from=${from}&to=${to}`);
    const live = list.filter((i) => i.status !== 'void');
    const sum = (k) => live.reduce((s, i) => s + i[k], 0);
    const canClaim = can('admin', 'accountant');
    state.invList = list;
    view.innerHTML = `${pageHead('المالية', 'الفواتير والمصروفات وإقفال الصندوق', `${rangeInputs(from, to)}<button class="btn" onclick="exportInvoices(state.invList)">${ic('download')}تصدير Excel</button>`)}${tabsHtml}
      <div class="grid g4 mb">${kpi('inv', 'brand', 'إجمالي الفواتير', money(sum('total'), 0), `<span class="num">${live.length}</span> فاتورة`)}${kpi('cash', 'green', 'المحصّل من المرضى', money(sum('paid'), 0), `متبقٍ ${money(live.reduce((s, i) => s + i.patient_share - i.paid, 0), 0)}`)}${kpi('shield', 'blue', 'على شركات التأمين', money(sum('insurance_share'), 0), `<span class="num">${live.filter((i) => i.claim_status === 'pending').length}</span> بانتظار الرفع`)}${kpi('file', 'amber', 'ضريبة القيمة المضافة', money(sum('vat'), 0), 'للإقرار الضريبي')}</div>
      <div class="card flush">${list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>الفاتورة</th><th>المريض</th><th>الإجمالي</th><th>حصة المريض</th><th>التأمين</th><th>الحالة</th><th>المطالبة</th></tr></thead><tbody>
        ${list.map((i) => `<tr class="click" onclick="location.hash='#/invoice/${i.id}'"><td><b class="num">${i.invoice_no}</b><div class="xs muted num">${i.issued_at.slice(0, 16)}</div></td><td>${who(i.patient_name, '', 'sm')}</td><td data-l="الإجمالي">${money(i.total)}</td><td data-l="حصة المريض">${money(i.patient_share)}</td><td data-l="التأمين">${i.insurer_name ? `${esc(i.insurer_name)}<div class="xs muted">${money(i.insurance_share)}</div>` : '<span class="muted">نقدي</span>'}</td><td>${i.doc_type === 'credit' ? '<span class="badge b-info">إشعار دائن</span>' : badge(INV_STATUS, i.status)}</td>
          <td onclick="event.stopPropagation()">${i.claim_status ? (canClaim && i.status !== 'void' ? `<select onchange="setClaim(${i.id},this.value)" style="width:150px;padding:5px 8px">${Object.entries(CLAIM).map(([k, v]) => `<option value="${k}" ${k === i.claim_status ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>` : badge(CLAIM, i.claim_status)) : ''}</td></tr>`).join('')}</tbody></table></div>` : emptyBox('لا توجد فواتير في هذه الفترة', 'inv')}</div>`;
    bindRange('finFrom', 'finTo');
  } else if (tab === 'expenses') {
    const list = await api(`/expenses?from=${from}&to=${to}`);
    state.expList = list;
    const total = list.reduce((s, e) => s + e.amount, 0);
    const byCat = {}; for (const e of list) byCat[e.category] = (byCat[e.category] || 0) + e.amount;
    view.innerHTML = `${pageHead('المالية', 'الفواتير والمصروفات وإقفال الصندوق', `${rangeInputs(from, to)}<button class="btn" onclick="exportExpenses(state.expList)">${ic('download')}تصدير Excel</button><button class="btn primary" onclick="expenseForm()">${ic('plus')}مصروف</button>`)}${tabsHtml}
      <div class="grid g12"><div class="card"><div class="card-h"><h2>حسب البند</h2><b>${money(total, 0)}</b></div>${hbars(Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([label, v]) => ({ label, v })))}</div>
      <div class="card flush">${list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>التاريخ</th><th>البند</th><th>الوصف</th><th>الدفع</th><th>المبلغ</th><th></th></tr></thead><tbody>${list.map((e) => `<tr><td class="num small">${e.spent_on}</td><td><span class="badge plain">${esc(e.category)}</span></td><td>${esc(e.description || '')}</td><td data-l="الدفع" class="small">${esc(e.pay_method || '')}</td><td data-l="المبلغ"><b>${money(e.amount)}</b></td><td>${can('admin') ? `<button class="btn sm ghost danger" onclick="delExpense(${e.id})">${ic('trash')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : emptyBox('لا توجد مصروفات في هذه الفترة', 'wallet')}</div></div>`;
    bindRange('finFrom', 'finTo');
  } else {
    const date = state.closeDate || todayStr();
    const c = await api('/closing?date=' + date);
    const t = c.totals;
    view.innerHTML = `${pageHead('المالية', 'الفواتير والمصروفات وإقفال الصندوق', `${dateNav(date)}<button class="btn" onclick="window.print()">${ic('print')}طباعة</button>`)}${tabsHtml}
      <div class="sheet" style="max-width:none;color:inherit;background:var(--surface)"><div class="row between mb"><div><h2 style="font-size:18px">تقرير إقفال اليوم</h2><div class="muted small">${esc(state.clinic.name)} · ${fmtDate(date)}</div></div><div style="text-align:end"><div class="xs muted">المفترض وجوده في الصندوق نقداً</div><b style="font-size:24px;color:var(--brand-ink)">${money(c.drawer)}</b></div></div>
        <div class="grid g4 mb">${[['الفواتير', `<span class="num">${t.invoices}</span>`], ['إجمالي المبيعات', money(t.billed)], ['المحصّل', money(t.collected)], ['على التأمين', money(t.insurance)]].map((k) => `<div class="card" style="box-shadow:none"><div class="xs muted">${k[0]}</div><b style="font-size:18px">${k[1]}</b></div>`).join('')}</div>
        <div class="grid g2"><div><h3>التحصيل حسب طريقة الدفع</h3>${c.byMethod.length ? `<table><tbody>${c.byMethod.map((m) => `<tr><td>${esc(m.method)}</td><td class="small muted"><span class="num">${m.n}</span> فاتورة</td><td style="text-align:end"><b>${money(m.amount)}</b></td></tr>`).join('')}</tbody></table>` : '<div class="muted small">لا يوجد تحصيل في هذا اليوم</div>'}</div>
        ${c.extra && (c.extra.topups.length || c.extra.gifts.length) ? `<div style="grid-column:1/-1"><h3>مقبوضات أخرى</h3><table><tbody>${c.extra.topups.map((m) => `<tr><td>شحن محافظ · ${esc(m.method)}</td><td class="small muted"><span class="num">${m.n}</span></td><td style="text-align:end"><b>${money(m.amount)}</b></td></tr>`).join('')}${c.extra.gifts.map((m) => `<tr><td>كروت هدايا · ${esc(m.method)}</td><td class="small muted"><span class="num">${m.n}</span></td><td style="text-align:end"><b>${money(m.amount)}</b></td></tr>`).join('')}</tbody></table></div>` : ''}
        <div><h3>مصروفات اليوم</h3>${c.expenses.length ? `<table><tbody>${c.expenses.map((e) => `<tr><td>${esc(e.category)}</td><td class="small muted">${esc(e.pay_method || '')}</td><td style="text-align:end"><b>${money(e.amount)}</b></td></tr>`).join('')}<tr><td colspan="2"><b>الإجمالي</b></td><td style="text-align:end"><b>${money(c.expensesTotal)}</b></td></tr></tbody></table>` : '<div class="muted small">لا توجد مصروفات في هذا اليوم</div>'}</div></div>
        <div class="row between mt small muted" style="padding-top:14px;border-top:1px solid var(--line)"><span>ذمم على المرضى اليوم: ${money(t.due)}</span><span>ضريبة القيمة المضافة: ${money(t.vat)}</span><span>توقيع المستلم: ____________</span></div></div>`;
    const go = (d) => { state.closeDate = d; route(); };
    $('#date').onchange = (e) => go(e.target.value); $('#prev').onclick = () => go(addDays(date, -1)); $('#next').onclick = () => go(addDays(date, 1));
  }
};
window.setClaim = async (id, claim_status) => { try { await api(`/invoices/${id}/claim`, { body: { claim_status } }); toast('تم تحديث المطالبة'); } catch (e) { fail(e); } };
window.expenseForm = () => {
  modal(`<h2>مصروف جديد</h2><form id="ef"><div class="grid g2" style="gap:10px">
    <div class="field"><label>البند</label><select name="category">${EXP_CATS.map((c) => `<option>${c}</option>`).join('')}</select></div><div class="field"><label>المبلغ (ر.س)</label><input name="amount" type="number" min="0.01" step="0.01" required></div>
    <div class="field"><label>التاريخ</label><input type="date" name="spent_on" value="${todayStr()}" required></div><div class="field"><label>طريقة الدفع</label><select name="pay_method">${['تحويل', 'نقدي', 'مدى', 'بطاقة ائتمانية'].map((m) => `<option>${m}</option>`).join('')}</select></div></div>
    <div class="field"><label>الوصف</label><input name="description"></div>
    <label class="check"><input type="checkbox" id="efv">الفاتورة فيها ضريبة قيمة مضافة 15% (تُخصم في الإقرار الضريبي)</label>
    <input type="hidden" name="vat" value="0">
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  const syncVat = () => { const a = Number($('#ef [name=amount]').value) || 0; $('#ef [name=vat]').value = $('#efv').checked ? (Math.round(a * 15 / 115 * 100) / 100) : 0; };
  $('#efv').onchange = syncVat; $('#ef [name=amount]').oninput = syncVat;
  $('#ef').onsubmit = async (e) => { e.preventDefault(); try { await api('/expenses', { body: formData(e.target) }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};
window.delExpense = async (id) => { if (!confirm('حذف هذا المصروف؟')) return; try { await api('/expenses/' + id, { method: 'DELETE' }); route(); } catch (e) { fail(e); } };

routes.invoice = async (view, id) => {
  const i = await api('/invoices/' + id);
  const c = i.clinic, due = i.patient_share - i.paid;
  view.innerHTML = `<a href="#/finance" class="crumb no-print">${ic('back')}الفواتير</a>
    ${pageHead(`${i.doc_type === 'credit' ? 'إشعار دائن' : 'فاتورة'} <span class="num">${i.invoice_no}</span>`, (i.doc_type === 'credit' ? '<span class="badge b-info">إشعار دائن</span>' : badge(INV_STATUS, i.status)) + (i.claim_status ? ' ' + badge(CLAIM, i.claim_status) : ''), `${due > 0.005 && i.status !== 'void' && can('admin', 'reception', 'accountant') ? `<button class="btn primary" onclick="payInvoice(${i.id},${due},${i.patient_id})">${ic('cash')}تحصيل ${fmtNum(due)} ر.س</button>` : ''}${due >= 1 && i.status !== 'void' && i.doc_type !== 'credit' && can('admin', 'reception', 'accountant') ? `<button class="btn" onclick="installmentForm(${i.id},${due})">${ic('clock')}تقسيط المتبقي</button>` : ''}${waBtn(i.phone, `مرحباً ${i.patient_name}، فاتورتك رقم ${i.invoice_no} من ${c.name} بإجمالي ${fmtNum(i.total)} ر.س، حصتك ${fmtNum(i.patient_share)} ر.س. شكراً لزيارتك.`, 'إرسال واتساب', '')}<button class="btn" onclick="invoicePdf(${i.id}, this)">${ic('download')}تحميل PDF</button><button class="btn" onclick="window.print()">${ic('print')}طباعة</button>${i.paid > 0 && i.status !== 'void' ? `<button class="btn" onclick="invoiceReceipt(${i.id})">${ic('cash')}سند قبض</button>` : ''}${i.status !== 'void' && can('admin', 'accountant', 'reception') ? `<button class="btn" onclick="editInvoice(${i.id})">${ic('edit')}تعديل الفاتورة</button>` : ''}${can('admin') && i.status !== 'void' ? `<button class="btn ghost danger" onclick="voidInvoice(${i.id})">إلغاء الفاتورة</button>` : ''}`)}
    ${invoiceLinksNote(i)}<div id="plusInv"></div>
    ${i.icv && ctry().code === 'SA' ? `<div class="note brand mb no-print einv-note">${ic('shield')}<div class="grow">مربوطة بسلسلة الفواتير الإلكترونية: العداد <b class="num">${i.icv}</b> · البصمة <span class="num xs" dir="ltr">${esc(i.inv_hash.slice(0, 16))}…</span><div class="xs muted">${zatcaLine(i)}</div></div><button class="btn sm" onclick="downloadInvoiceXml(${i.id},'${esc(i.invoice_no)}')">${ic('download')}ملف XML</button></div>` : ''}
    <div class="sheet" data-noi18n>
      <div class="top"><div><h1>${esc(c.name)}</h1>${c.name_en ? `<div dir="ltr" style="text-align:end">${esc(c.name_en)}</div>` : ''}<div class="small muted">${esc(c.address || '')} ${esc(c.city || '')}</div>
        <div class="small">${ctry().taxLabel}: <span class="num">${esc(c.vat_number || 'غير مسجل')}</span></div>${c.cr_number ? `<div class="small">السجل التجاري: <span class="num">${esc(c.cr_number)}</span></div>` : ''}</div>
        ${ctry().code === 'SA' ? `<div style="text-align:center"><img src="${i.qr_image}" alt="QR" width="132" height="132"><div class="small muted">${i.doc_type === 'credit' ? 'إشعار دائن' : 'فاتورة ضريبية مبسطة'}</div></div>` : `<div style="text-align:center"><b>${i.doc_type === 'credit' ? 'إشعار دائن' : 'فاتورة'}</b></div>`}</div>
      <div class="grid g2 mb"><dl class="dl"><dt>رقم الفاتورة</dt><dd><span class="num">${i.invoice_no}</span></dd><dt>التاريخ</dt><dd><span class="num">${i.issued_at}</span></dd><dt>طريقة الدفع</dt><dd>${esc(i.pay_method || '')}</dd></dl>
        <dl class="dl"><dt>المريض</dt><dd>${esc(i.patient_name)}</dd><dt>رقم الملف</dt><dd><span class="num">${i.file_no}</span></dd><dt>${ctry().code === 'EG' ? 'الرقم القومي' : 'الهوية'}</dt><dd><span class="num">${esc(i.national_id || '')}</span></dd>${i.insurer_name ? `<dt>التأمين</dt><dd>${esc(i.insurer_name)} <span class="num">${esc(i.member_no || '')}</span></dd>` : ''}</dl></div>
      <table><thead><tr><th>#</th><th>الخدمة</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th></tr></thead><tbody>${i.items.map((it, n) => `<tr><td class="num">${n + 1}</td><td>${esc(it.description)}</td><td class="num">${it.qty}</td><td>${money(it.unit_price)}</td><td>${money(it.line_total)}</td></tr>`).join('')}</tbody></table>
      <table class="totals" style="margin-top:16px"><tbody>
        <tr><td>المجموع</td><td>${money(i.subtotal)}</td></tr>${i.discount ? `<tr><td>الخصم</td><td>${money(i.discount)}</td></tr>` : ''}
        <tr><td>ضريبة القيمة المضافة <span class="num">${i.vat_rate}%</span></td><td>${money(i.vat)}</td></tr>
        <tr class="grand"><td>الإجمالي شامل الضريبة</td><td>${money(i.total)}</td></tr>
        ${i.insurance_share ? `<tr><td>حصة التأمين</td><td>${money(i.insurance_share)}</td></tr><tr><td>حصة المريض</td><td>${money(i.patient_share)}</td></tr>` : ''}
        <tr><td>المدفوع</td><td>${money(i.paid)}</td></tr>${due > 0.005 ? `<tr><td><b>المتبقي</b></td><td><b>${money(due)}</b></td></tr>` : ''}</tbody></table>
    </div>`;
  if (window.invoicePlusHtml) invoicePlusHtml(i).then((h) => { const b = $('#plusInv'); if (b) b.innerHTML = h; });
};
window.payInvoice = (id, amount, pid) => {
  modal(`<h2>تحصيل ${fmtNum(amount)} ر.س</h2><form id="payf"><div class="field"><label>طريقة الدفع</label><select name="pay_method">${PAY_METHODS.map((m) => `<option>${m}</option>`).join('')}</select></div>
    <div class="modal-foot"><button class="btn primary">تأكيد التحصيل</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  if (pid && window.walletPayOption) walletPayOption(pid, $('#payf').pay_method, amount);
  $('#payf').onsubmit = async (e) => { e.preventDefault(); try { await api(`/invoices/${id}/pay`, { body: { amount, pay_method: e.target.pay_method.value } }); closeModal(); toast('تم التحصيل'); route(); } catch (err) { fail(err); } };
};

/* ---------- reports ---------- */
routes.reports = async (view) => {
  const from = state.repFrom || todayStr().slice(0, 8) + '01', to = state.repTo || todayStr();
  const r = await api(`/reports?from=${from}&to=${to}`);
  const t = r.totals;
  const st = Object.fromEntries(r.appts.map((a) => [a.status, a.n]));
  const totalAppts = r.appts.reduce((s, a) => s + a.n, 0);
  const online = r.sources.find((s) => s.source === 'online')?.n || 0;
  const net = r.net;
  const tbl = (head, rows) => (rows.length ? `<div class="table-wrap"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : emptyBox('لا توجد بيانات', 'chart'));
  view.innerHTML = `${pageHead('التقارير', `من ${fmtDate(from)} إلى ${fmtDate(to)}`, `${rangeInputs(from, to)}<a class="btn" href="#/profit">${ic('chart')}ربح كل إجراء</a><button class="btn" onclick="window.print()">${ic('print')}طباعة</button>`)}
    <div class="grid g4 mb">
      ${kpi('cash', 'green', 'الإيراد شامل الضريبة', money(t.total, 0), `<span class="num">${t.invoices}</span> فاتورة`)}
      ${kpi('wallet', 'red', 'المصروفات', money(r.expensesTotal, 0), `ضريبة مستحقة ${money(t.vat, 0)}`)}
      ${kpi('chart', net >= 0 ? 'brand' : 'red', 'صافي الربح', money(net, 0), 'بعد الضريبة والمصروفات')}
      ${kpi('cal', 'amber', 'نسبة عدم الحضور', `<span class="num">${totalAppts ? Math.round(((st.no_show || 0) / totalAppts) * 100) : 0}%</span>`, `<span class="num">${totalAppts}</span> موعد · <span class="num">${online}</span> حجز إلكتروني`)}
    </div>
    <div class="grid g21 mb"><div class="card"><div class="card-h"><h2>الإيراد اليومي</h2></div>${areaChart(r.daily.map((x) => ({ v: x.total, label: fmtDate(x.day), short: fmtDM(x.day) })), { height: 190 })}</div>
      <div class="card"><div class="card-h"><h2>المصروفات حسب البند</h2></div>${hbars(r.expenses.map((e) => ({ label: e.category, v: e.amount, color: 'var(--red)' })))}</div></div>
    <div class="grid g2 mb">
      <div class="card flush"><div class="card-h"><h2>أداء الأطباء</h2></div>${tbl(['الطبيب', 'الزيارات', 'الإيراد', 'العمولة', 'التقييم'], r.byDoctor.map((d) => `<tr><td>${who(d.doctor, '', 'sm')}</td><td class="num">${d.visits}</td><td><b>${money(d.revenue, 0)}</b></td><td>${d.commission_pct ? `${money(d.commission, 0)} <span class="xs muted num">${d.commission_pct}%</span>` : '<span class="muted">لا يوجد</span>'}</td><td>${d.rating ? `<span class="badge plain b-warn num">★ ${d.rating}</span>` : ''}</td></tr>`))}</div>
      <div class="card flush"><div class="card-h"><h2>حسب جهة الدفع</h2></div>${tbl(['الجهة', 'الفواتير', 'على التأمين', 'على المريض'], r.byInsurer.map((d) => `<tr><td>${esc(d.insurer)}</td><td class="num">${d.n}</td><td>${money(d.insurance, 0)}</td><td>${money(d.patient, 0)}</td></tr>`))}</div>
    </div>
    <div class="grid g2">
      <div class="card"><div class="card-h"><h2>الخدمات الأعلى إيراداً</h2></div>${hbars(r.byService.slice(0, 6).map((d) => ({ label: `${d.service} (${d.qty})`, v: d.revenue })))}</div>
      <div class="card"><div class="card-h"><h2>أكثر التشخيصات</h2></div>${hbars(r.topDx.map((d) => ({ label: d.diagnosis, v: d.n, color: 'var(--violet)' })))}</div>
    </div>
    <div class="card mt"><div class="card-h"><h2>تقييمات المرضى</h2>${r.ratings.n ? `<b><span class="num" style="font-size:20px;color:#d97706">★ ${r.ratings.avg}</span> <span class="xs muted">من <span class="num">${r.ratings.n}</span> تقييم</span></b>` : ''}</div>
      ${r.reviews.length ? `<div class="grid g3">${r.reviews.map((x) => `<div class="card" style="box-shadow:none"><div style="color:#d97706;letter-spacing:2px">${'★'.repeat(x.rating)}<span style="color:var(--line)">${'★'.repeat(5 - x.rating)}</span></div><div class="small" style="margin:6px 0">${esc(x.rating_comment || 'بدون تعليق')}</div><div class="xs muted">${esc(x.patient_name)} · ${esc(x.doctor_name)}</div></div>`).join('')}</div>` : emptyBox('لا توجد تقييمات بعد. يُرسل رابط التقييم للمريض من نافذة الموعد بعد انتهاء الكشف.', 'star')}</div>`;
  bindRange('repFrom', 'repTo');
};

/* ---------- settings ---------- */
routes.settings = async (view, tab = 'clinic') => {
  const L = await lookups(true);
  const c = state.clinic;
  const v = (k) => esc(c[k] ?? '');
  const tabs = [['clinic', 'بيانات العيادة'], ['users', 'المستخدمون'], ['branches', 'الفروع'], ['services', 'الخدمات والأسعار'], ['insurers', 'شركات التأمين'], ['rooms', 'الغرف وشاشة الانتظار'], ['packages', 'الباقات'], ['consents', 'نماذج الموافقات'], ['prints', 'المطبوعات والقوالب'], ['licenses', 'التراخيص'], ['import', 'استيراد البيانات'], ['einvoice', 'الفاتورة الإلكترونية'], ['backup', 'النسخ الاحتياطي'], ['audit', 'سجل النشاط']];
  let body = '';
  const EG = (c.country || 'SA') === 'EG';
  if (tab === 'clinic') body = `<form id="cf" class="card">
      <div class="field"><label>دولة العيادة</label><div class="seg-pick" data-noi18n style="max-width:420px">${Object.values(COUNTRIES).map((k) => `<label><input type="radio" name="country" value="${k.code}" ${(c.country || 'SA') === k.code ? 'checked' : ''}><span>${k.flag} ${tr(k.name)}</span></label>`).join('')}</div>
        <div class="xs muted" style="margin-top:6px"><span>${EG ? 'بالجنيه المصري، أرقام موبايل 01، الرقم القومي، توقيت القاهرة، والخدمات الطبية معفاة من ضريبة القيمة المضافة (راجعها مع محاسبك).' : 'بالريال، أرقام جوال 05، رقم الهوية/الإقامة، توقيت الرياض، والفاتورة الإلكترونية مع هيئة الزكاة (فاتورة).'}</span> <span>لو غيّرت الدولة، العملة والتوقيت ونسبة الضريبة هيتغيروا للعيادة كلها.</span></div></div>
      <div class="grid g2" style="gap:10px">
      <div class="field"><label>اسم العيادة (عربي)</label><input name="name" value="${v('name')}" required></div><div class="field"><label>اسم العيادة (إنجليزي)</label><input name="name_en" value="${v('name_en')}" dir="ltr"></div>
      <div class="field"><label>${EG ? 'رقم التسجيل الضريبي (9 أرقام)' : 'الرقم الضريبي (15 رقماً)'}</label><input name="vat_number" value="${v('vat_number')}" dir="ltr" maxlength="${EG ? 11 : 15}"></div><div class="field"><label>السجل التجاري</label><input name="cr_number" value="${v('cr_number')}" dir="ltr"></div>
      <div class="field"><label>${EG ? 'رقم ترخيص العيادة' : 'رقم ترخيص وزارة الصحة'}</label><input name="license_number" value="${v('license_number')}" dir="ltr"></div><div class="field"><label>الهاتف</label><input name="phone" value="${v('phone')}" dir="ltr"></div>
      <div class="field"><label>المدينة</label><input name="city" value="${v('city')}"></div><div class="field"><label>العنوان</label><input name="address" value="${v('address')}"></div>
      <div class="field"><label>الشارع</label><input name="street" value="${v('street')}"></div><div class="field"><label>${EG ? 'المنطقة' : 'الحي'}</label><input name="district" value="${v('district')}"></div>
      ${EG ? `<div class="field"><label>رقم المبنى</label><input name="building_no" value="${v('building_no')}" dir="ltr" maxlength="6"></div><div class="field"><label>كود النشاط في مصلحة الضرائب (4 أرقام)</label><input name="eta_activity" value="${v('eta_activity')}" dir="ltr" maxlength="4" placeholder="8620"></div>` : `<div class="field"><label>رقم المبنى (4 أرقام)</label><input name="building_no" value="${v('building_no')}" dir="ltr" maxlength="4"></div><div class="field"><label>الرمز البريدي (5 أرقام)</label><input name="postal_code" value="${v('postal_code')}" dir="ltr" maxlength="5"></div>`}
      <div class="field"><label>بداية الدوام</label><input type="time" name="open_time" value="${v('open_time')}"></div><div class="field"><label>نهاية الدوام</label><input type="time" name="close_time" value="${v('close_time')}"></div>
      <div class="field"><label>مدة الموعد (دقيقة)</label><input type="number" name="slot_min" min="5" value="${v('slot_min')}"></div><div class="field"><label>نسبة الضريبة %</label><input type="number" name="vat_rate" min="0" step="0.01" value="${v('vat_rate')}"></div></div>
      ${EG ? '' : `<label class="check"><input type="checkbox" name="zero_vat_citizens" ${c.zero_vat_citizens ? 'checked' : ''}>ضريبة صفرية للمواطنين السعوديين (تتحملها الدولة)</label>`}
      <label class="check"><input type="checkbox" name="online_booking" ${c.online_booking ? 'checked' : ''}>تفعيل الحجز الإلكتروني للمرضى</label>
      <div class="modal-foot"><button class="btn primary">حفظ التغييرات</button></div></form>`;
  if (tab === 'audit') body = await auditHtml();
  if (['rooms', 'packages', 'consents'].includes(tab)) body = await settingsExtra(tab);
  if (tab === 'prints') body = await printsHtml();
  if (tab === 'licenses') body = await licensesHtml();
  if (tab === 'import') body = importHtml();
  if (tab === 'backup') body = await backupHtml();
  if (tab === 'einvoice') body = await einvoiceHtml();
  if (tab === 'users') body = `<div class="card flush"><div class="card-h" style="padding-bottom:14px"><h2>المستخدمون</h2><button class="btn primary sm" onclick="userForm()">${ic('plus')}مستخدم</button></div><div class="table-wrap"><table class="stack"><thead><tr><th>المستخدم</th><th>الدور</th><th>التخصص</th><th>العمولة</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${L.users.map((u) => `<tr><td>${who(u.name, `<span dir="ltr">${esc(u.email)}</span>${u.phone ? ` · <span class="num">${esc(localNum(u.phone))}</span>` : ''}${u.has_pin ? ' · <span class="badge plain">رقم سري</span>' : ''}`)}</td><td data-l="الدور">${ROLES[u.role]}</td><td data-l="التخصص">${esc(u.specialty || '')}</td><td data-l="العمولة">${u.role === 'doctor' ? `<a onclick="setCommission(${u.id},${u.commission_pct})"><span class="num">${u.commission_pct}%</span></a>` : ''}</td><td>${u.active ? '<span class="badge b-ok">فعّال</span>' : '<span class="badge b-bad">موقوف</span>'}</td><td><div class="row nowrap" style="gap:6px;justify-content:flex-end"><button class="btn sm" onclick="pickUserPhoto(${u.id})">${ic('user')}صورة</button><button class="btn sm" onclick="setUserPhone(${u.id},'${u.phone ? '0' + u.phone.slice(3) : ''}')">${ic('phone')}الجوال</button>${u.id !== state.me.id ? `<button class="btn sm" onclick="toggleUser(${u.id},${u.active ? 0 : 1})">${u.active ? 'إيقاف' : 'تفعيل'}</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div></div>`;
  if (tab === 'services') body = `<div class="card flush"><div class="card-h" style="padding-bottom:14px"><h2>الخدمات والأسعار</h2><button class="btn primary sm" onclick="serviceForm()">${ic('plus')}خدمة</button></div><div class="table-wrap"><table><thead><tr><th>الخدمة</th><th>الرمز</th><th>السعر</th><th>المدة</th><th></th></tr></thead><tbody>
      ${L.services.map((s) => `<tr><td><b>${esc(s.name)}</b> ${s.active ? '' : '<span class="badge b-bad">موقوفة</span>'}</td><td class="num">${esc(s.code || '')}</td><td>${money(s.price)}</td><td><span class="num">${s.duration_min}</span> د</td><td><button class="btn sm ghost" onclick="serviceForm(${s.id})">${ic('edit')}</button></td></tr>`).join('')}</tbody></table></div></div>`;
  if (tab === 'insurers') body = `<div class="card flush"><div class="card-h" style="padding-bottom:14px"><h2>شركات التأمين</h2><button class="btn primary sm" onclick="simpleForm('insurers')">${ic('plus')}شركة</button></div>${L.insurers.length ? `<div class="table-wrap"><table><thead><tr><th>الشركة</th><th>نسبة التغطية</th><th>حد التحمل الأقصى</th><th></th></tr></thead><tbody>
      ${L.insurers.map((s) => `<tr><td><b>${esc(s.name)}</b></td><td><span class="num">${s.coverage_pct}%</span></td><td>${s.max_copay != null ? money(s.max_copay) : '<span class="muted">بدون حد</span>'}</td><td><button class="btn sm ghost" onclick="simpleForm('insurers',${s.id})">${ic('edit')}</button></td></tr>`).join('')}</tbody></table></div>` : emptyBox('لم تُضف شركات تأمين بعد', 'shield')}</div>`;
  if (tab === 'branches') body = '<div id="brbox"></div>';
  view.innerHTML = `${pageHead('الإعدادات', 'بيانات العيادة والمستخدمون والأسعار')}<div class="tabs">${tabs.map((t) => `<a href="#/settings/${t[0]}" class="${t[0] === tab ? 'active' : ''}">${t[1]}</a>`).join('')}</div>${body}`;
  if (tab === 'branches' && window.branchesTab) branchesTab($('#brbox'), L);
  if (tab === 'clinic') $('#cf').onsubmit = async (e) => { e.preventDefault(); try { state.clinic = await api('/clinic', { method: 'PUT', body: formData(e.target) }); if (syncCountry(state.clinic)) return; toast('تم الحفظ'); shell(); route(); } catch (err) { fail(err); } };
};
window.setUserPhone = async (id, cur) => { const v = prompt('رقم جوال الموظف للدخول برمز التحقق (05XXXXXXXX)، اتركه فاضي للإلغاء', cur); if (v === null) return; try { await api('/users/' + id, { method: 'PUT', body: { phone: v.trim() } }); toast('تم الحفظ'); route(); } catch (e) { fail(e); } };
window.toggleUser = async (id, active) => { try { await api('/users/' + id, { method: 'PUT', body: { active } }); route(); } catch (e) { fail(e); } };
window.setCommission = async (id, cur) => { const v = prompt('نسبة عمولة الطبيب من الإيراد قبل الضريبة (%)', cur); if (v === null) return; try { await api('/users/' + id, { method: 'PUT', body: { commission_pct: Number(v) || 0 } }); route(); } catch (e) { fail(e); } };
window.userForm = () => {
  modal(`<h2>مستخدم جديد</h2><form id="uf"><div class="grid g2" style="gap:10px">
    <div class="field"><label>الاسم</label><input name="name" required></div><div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" required dir="ltr"></div>
    <div class="field"><label>الدور</label><select name="role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${k === 'doctor' ? 'selected' : ''}>${v}</option>`).join('')}</select></div><div class="field"><label>التخصص (للأطباء)</label><input name="specialty"></div>
    <div class="field"><label>كلمة المرور</label><input name="password" type="password" minlength="8" required dir="ltr"></div><div class="field"><label>عمولة الطبيب % (اختياري)</label><input name="commission_pct" type="number" min="0" max="100" value="0"></div>
    <div class="field" style="grid-column:1/-1"><label>رقم الجوال (للدخول برمز التحقق)</label><input name="phone" inputmode="tel" dir="ltr" placeholder="05XXXXXXXX"></div></div>
    <div class="modal-foot"><button class="btn primary">إضافة</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#uf').onsubmit = async (e) => { e.preventDefault(); try { await api('/users', { body: formData(e.target) }); closeModal(); toast('تمت الإضافة'); route(); } catch (err) { fail(err); } };
};
window.simpleForm = (kind, id) => {
  const cur = id ? state.cache[kind].find((x) => x.id === id) : {};
  const v = (k) => esc(cur[k] ?? '');
  const fields = kind === 'services'
    ? `<div class="field"><label>اسم الخدمة</label><input name="name" value="${v('name')}" required></div><div class="field"><label>الرمز</label><input name="code" value="${v('code')}" dir="ltr"></div><div class="field"><label>السعر (ر.س)</label><input name="price" type="number" min="0" step="0.01" value="${v('price')}" required></div><div class="field"><label>المدة (دقيقة)</label><input name="duration_min" type="number" min="5" value="${esc(cur.duration_min ?? 20)}"></div>${id ? `<label class="check"><input type="checkbox" name="active" ${cur.active ? 'checked' : ''}>فعّالة</label>` : ''}`
    : `<div class="field"><label>اسم الشركة</label><input name="name" value="${v('name')}" required></div><div class="field"><label>نسبة التغطية %</label><input name="coverage_pct" type="number" min="0" max="100" value="${esc(cur.coverage_pct ?? 80)}"></div><div class="field"><label>حد التحمل الأقصى على المريض (ر.س، اختياري)</label><input name="max_copay" type="number" min="0" value="${v('max_copay')}"></div>`;
  modal(`<h2>${id ? 'تعديل' : 'إضافة'}</h2><form id="sf"><div class="grid g2" style="gap:10px">${fields}</div><div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#sf').onsubmit = async (e) => { e.preventDefault(); try { await api(`/${kind}${id ? '/' + id : ''}`, { method: id ? 'PUT' : 'POST', body: formData(e.target) }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};


window.zatcaLine = (i) => {
  const r = i.zatca_response ? JSON.parse(i.zatca_response) : null;
  const why = r && (r.errors || []).concat(r.warnings || [])[0];
  return {
    reported: `${ic('check')} موقّعة وقبلتها هيئة الزكاة ${i.zatca_reported_at ? '· ' + fmtShort(i.zatca_reported_at) : ''}`,
    warning: `موقّعة وقبلتها الهيئة مع ملاحظة: <span dir="ltr">${esc(why || '')}</span>`,
    rejected: `<span style="color:var(--red)">رفضتها الهيئة: <span dir="ltr">${esc(why || '')}</span></span> <a onclick="fatooraResend(${i.id})">إعادة الإرسال</a>`,
    pending: `موقّعة وفي انتظار الإرسال لهيئة الزكاة (تُرسل تلقائياً خلال دقيقة)${i.zatca_tries ? ' · <a onclick="fatooraResend(' + i.id + ')">إرسال الآن</a>' : ''}`,
  }[i.zatca_status] || 'لم تُرسل لهيئة الزكاة (صدرت قبل ربط العيادة ببوابة فاتورة)';
};
window.fatooraResend = async (id) => {
  try { const r = await api(`/invoices/${id}/fatoora-resend`, { method: 'POST', body: {} }); toast(r.reported || r.warning ? 'تم الإرسال للهيئة' : 'لم تقبلها الهيئة، راجع السبب'); route(); } catch (e) { fail(e); }
};
