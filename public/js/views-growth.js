/* January clinic features, second set: family file (122), refer a friend (128), leads (129), patient source and ad
   spend (130), material batches (133), dental lab orders (135), licenses (137), import from an old program (143). */

const SOURCES = { snapchat: 'سناب شات', instagram: 'انستقرام', tiktok: 'تيك توك', google: 'جوجل', x: 'إكس', whatsapp: 'واتساب', referral: 'ترشيح من مريض', walkin: 'زيارة مباشرة', website: 'الموقع', insurance: 'شركة التأمين', other: 'أخرى', unknown: 'غير محدد' };
const SRC_COLOR = { snapchat: '#facc15', instagram: '#e1306c', tiktok: '#0f172a', google: '#4285f4', x: '#334155', whatsapp: '#22c55e', referral: '#8b5cf6', walkin: '#14b8a6', website: '#0ea5e9', insurance: '#f97316', other: '#94a3b8', unknown: '#cbd5e1' };
const srcBadge = (s) => (s ? `<span class="badge plain"><i class="dot" style="background:${SRC_COLOR[s] || '#94a3b8'}"></i>${SOURCES[s] || esc(s)}</span>` : '');
const srcOpts = (cur, empty = 'غير محدد') => `<option value="">${empty}</option>` + Object.entries(SOURCES).filter(([k]) => k !== 'unknown').map(([k, v]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${v}</option>`).join('');
const daysLeft = (d) => Math.round((new Date(d + 'T00:00:00Z') - new Date(todayStr() + 'T00:00:00Z')) / 864e5);
const expiryBadge = (d, warn = 60) => { if (!d) return ''; const n = daysLeft(d); return n < 0 ? `<span class="badge b-bad">منتهي منذ <span class="num">${-n}</span> يوم</span>` : n <= warn ? `<span class="badge b-warn">ينتهي خلال <span class="num">${n}</span> يوم</span>` : `<span class="badge b-ok">ساري</span>`; };

/* ---------- 122 family file ---------- */
async function familyTab(p) {
  const f = await api(`/patients/${p.id}/family`);
  state.cache.family = f;
  const alone = f.members.length === 1;
  const age = (b) => (b ? Math.floor((Date.now() - new Date(b)) / 3.156e10) : null);
  return `<div class="grid g21"><div class="card"><div class="card-h"><div><h2>ملف العائلة</h2><div class="xs muted">${alone ? 'أضف أفراد العائلة ليحجز ويدفع لهم شخص واحد من حساب واحد' : `رب العائلة: <b>${esc(f.head_name)}</b>`}</div></div>
      <div class="row" style="gap:6px"><button class="btn sm" onclick="familyLink(${p.id})">${ic('link')}ربط مريض مسجل</button><button class="btn primary sm" onclick="familyAdd(${p.id})">${ic('plus')}إضافة فرد</button></div></div>
      <div class="list">${f.members.map((m) => `<div><a href="#/patient/${m.id}" onclick="state.ptab='overview'" class="grow" style="color:inherit">${who(m.name, `${m.relation === 'head' ? '<span class="badge plain b-brand">رب العائلة</span>' : esc(m.relation || 'فرد')} · ملف <span class="num">${m.file_no}</span>${age(m.birth_date) !== null ? ` · <span class="num">${age(m.birth_date)}</span> سنة` : ''}`)}</a>
        <div class="row nowrap" style="gap:8px">${m.next_appt ? `<span class="xs muted hide-sm">${ic('cal')} ${fmtShort(m.next_appt)}</span>` : ''}${m.balance > 0 ? `<b style="color:var(--red)">${money(m.balance)}</b>` : '<span class="xs muted">لا يوجد رصيد</span>'}
        <button class="btn sm soft" onclick="familyBook(${m.id})">${ic('cal')}حجز</button>${m.relation !== 'head' && can('admin', 'reception') ? `<button class="btn sm ghost" title="فك الربط" onclick="familyUnlink(${p.id},${m.id})">${ic('x')}</button>` : ''}</div></div>`).join('')}</div></div>
    <div class="card"><div class="card-h"><h2>حساب العائلة</h2></div><div style="text-align:center;padding:10px 0"><div class="muted small">إجمالي المستحق على العائلة</div><div style="font-size:30px;font-weight:700;color:${f.total_balance > 0 ? 'var(--red)' : 'var(--green)'}">${money(f.total_balance)}</div>
      <div class="xs muted">${f.members.length} أفراد</div>${f.total_balance > 0 && can('admin', 'reception', 'accountant') ? `<button class="btn primary" style="margin-top:12px" onclick="familyPay(${p.id})">${ic('cash')}تحصيل رصيد العائلة</button>` : ''}</div>
      <p class="xs muted">الدفعة تسدد الفواتير الأقدم أولاً لكل أفراد العائلة، وكل فاتورة تبقى باسم صاحبها.</p></div></div>`;
}
window.familyBook = async (id) => { const d = await api('/patients/' + id); apptForm(d.patient); };
window.familyAdd = (pid) => {
  modal(`<h2>إضافة فرد للعائلة</h2><form id="faf"><div class="grid g2" style="gap:10px"><div class="field"><label>الاسم الكامل</label><input name="name" required></div><div class="field"><label>صلة القرابة</label><select name="relation">${['ابن', 'ابنة', 'زوج', 'زوجة', 'أب', 'أم', 'أخ', 'أخت', 'عاملة منزلية', 'سائق', 'أخرى'].map((r) => `<option>${r}</option>`).join('')}</select></div>
    <div class="field"><label>الجنس</label><select name="gender"><option value="">-</option><option>ذكر</option><option>أنثى</option></select></div><div class="field"><label>تاريخ الميلاد</label><input type="date" name="birth_date"></div></div>
    <div class="xs muted">يأخذ جوال رب العائلة ومدينته. يمكن تعديل بياناته من ملفه لاحقاً.</div>
    <div class="modal-foot"><button class="btn primary">إضافة</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#faf').onsubmit = async (e) => { e.preventDefault(); const d = formData(e.target); try { await api(`/patients/${pid}/family`, { body: { relation: d.relation, new: { name: d.name, gender: d.gender, birth_date: d.birth_date } } }); closeModal(); toast('تمت إضافة الفرد وفتح ملف له'); patientTab('family', state.curPatient); } catch (err) { fail(err); } };
};
window.familyLink = (pid) => {
  modal(`<h2>ربط مريض مسجل بالعائلة</h2><form id="flf"><div class="field"><label>المريض</label><input id="flq" autocomplete="off" placeholder="ابحث بالاسم أو الجوال"><input type="hidden" name="member_id"><div id="flr" class="row" style="margin-top:8px;gap:6px"></div></div>
    <div class="field"><label>صلة القرابة</label><select name="relation">${['زوجة', 'زوج', 'ابن', 'ابنة', 'أب', 'أم', 'أخ', 'أخت', 'عاملة منزلية', 'سائق', 'أخرى'].map((r) => `<option>${r}</option>`).join('')}</select></div>
    <div class="modal-foot"><button class="btn primary">ربط</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  patientPicker($('#flq'), $('#flr'), (m) => { $('#flf').member_id.value = m.id; });
  $('#flf').onsubmit = async (e) => { e.preventDefault(); const d = formData(e.target); if (!d.member_id) return toast('اختر المريض', true); try { await api(`/patients/${pid}/family`, { body: d }); closeModal(); toast('تم الربط'); patientTab('family', state.curPatient); } catch (err) { fail(err); } };
};
window.familyUnlink = async (pid, mid) => { if (!confirm('فك ربط هذا الفرد من العائلة؟ ملفه وفواتيره تبقى كما هي.')) return; try { await api(`/patients/${pid}/family/${mid}`, { method: 'DELETE' }); patientTab('family', state.curPatient); } catch (e) { fail(e); } };
window.familyPay = (pid) => {
  const f = state.cache.family;
  modal(`<h2>تحصيل رصيد العائلة</h2><form id="fpf"><div class="grid g2" style="gap:10px"><div class="field"><label>المبلغ (ر.س)</label><input name="amount" type="number" min="1" step="0.01" max="${f.total_balance}" value="${f.total_balance}" required></div>
    <div class="field"><label>طريقة الدفع</label><select name="pay_method">${PAY_METHODS.map((m) => `<option>${m}</option>`).join('')}</select></div></div>
    <div class="modal-foot"><button class="btn primary">تحصيل</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#fpf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api(`/patients/${pid}/family/pay`, { body: formData(e.target) });
      modal(`<h2>${ic('check')}تم التحصيل</h2><div class="list">${r.applied.map((a) => `<a href="#/invoice/${a.invoice_id}" onclick="closeModal()" style="color:inherit"><div class="grow"><b>${esc(a.patient_name)}</b><div class="xs muted num">${esc(a.invoice_no)}</div></div><b>${money(a.amount)}</b></a>`).join('')}</div>
        <div class="modal-foot"><button class="btn primary" onclick="closeModal();patientTab('family',state.curPatient)">تم</button></div>`);
    } catch (err) { fail(err); }
  };
};

/* ---------- 128 refer a friend ---------- */
window.referFriend = (p) => {
  const reward = state.clinic.referral_reward || 50;
  const text = `مرحباً ${firstOf(p.name)}، شكراً لثقتك في ${state.clinic.name}. رشّح صديقاً أو قريباً لزيارتنا، وعند أول زيارة له يحصل كل منكما على خصم ${reward} ريال. يكفي أن يذكر اسمك (${p.name}) أو رقم ملفك ${p.file_no} عند الحجز.`;
  window.open(waLink(p.phone, text), '_blank');
};
// Invoice form: show unused referral rewards as ticks; they become discount on this invoice.
window.referralCreditsBox = async (patientId, box, onChange) => {
  try {
    const credits = await api(`/patients/${patientId}/referral-credits`);
    if (!credits.length || !box.isConnected) return;
    box.innerHTML = `<div class="note brand" style="display:block;margin-bottom:10px"><b>${ic('users')}مكافأة الترشيح متاحة</b>${credits.map((c, i) => `<label class="check" style="margin:6px 0 0"><input type="checkbox" data-ref="${i}" checked>${c.side === 'referrer' ? `رشّح ${esc(c.other_name)}` : `بترشيح من ${esc(c.other_name)}`}: خصم ${money(c.amount)}</label>`).join('')}</div>`;
    const read = () => $$('[data-ref]', box).filter((x) => x.checked).map((x) => credits[x.dataset.ref]);
    box.read = read;
    $$('[data-ref]', box).forEach((x) => (x.onchange = onChange));
    onChange();
  } catch (e) { /* the invoice works without it */ }
};

/* ---------- growth page: leads, sources, referrals ---------- */
const LEAD = { new: ['جديد', 'b-info'], contacted: ['تم التواصل', 'b-warn'], booked: ['حجز', 'b-ok'], lost: ['لم يحجز', 'b-bad'] };
routes.growth = async (view) => {
  const tab = state.growthTab || 'leads';
  const body = tab === 'leads' ? await leadsView() : tab === 'sources' ? await sourcesView() : await referralsView();
  view.innerHTML = `${pageHead('العملاء والتسويق', 'من سأل ولم يحجز، ومن أين يأتي مرضاك، وكم تكلفة كل مصدر', tab === 'leads' && can('admin', 'reception') ? `<button class="btn primary" onclick="leadForm()">${ic('plus')}عميل محتمل</button>` : '')}
    <div class="seg mb">${[['leads', 'users', 'العملاء المحتملين'], ['sources', 'chart', 'مصادر المرضى'], ['referrals', 'heart', 'الترشيحات']].map((t) => `<a data-g="${t[0]}" class="${tab === t[0] ? 'active' : ''}">${ic(t[1])}${t[2]}</a>`).join('')}</div>${body}`;
  $$('[data-g]').forEach((a) => (a.onclick = () => { state.growthTab = a.dataset.g; route(); }));
  if (tab === 'sources') bindSources();
};
async function leadsView() {
  const { list, summary: s } = await api('/leads');
  state.cache.leads = list;
  const filter = state.leadFilter || 'open';
  const shown = list.filter((l) => (filter === 'open' ? ['new', 'contacted'].includes(l.status) : filter === 'due' ? ['new', 'contacted'].includes(l.status) && l.next_follow_up && l.next_follow_up <= todayStr() : l.status === filter));
  return `<div class="grid g4 mb">${kpi('users', 'brand', 'عملاء مفتوحين', `<span class="num">${s.open}</span>`, 'لم يحجزوا بعد')}${kpi('clock', s.due ? 'red' : 'green', 'متابعة اليوم', `<span class="num">${s.due}</span>`, 'موعد متابعتهم اليوم أو فات')}
      ${kpi('chart', 'blue', 'هذا الشهر', `<span class="num">${s.month}</span>`, `حجز منهم <span class="num">${s.booked_month}</span>`)}${kpi('check', 'violet', 'نسبة التحويل', `<span class="num">${s.rate}%</span>`, 'من سأل وحجز هذا الشهر')}</div>
    <div class="row between mb"><div class="seg">${[['open', 'المفتوحين'], ['due', 'متابعة اليوم'], ['booked', 'حجزوا'], ['lost', 'لم يحجزوا']].map((t) => `<a data-lf="${t[0]}" class="${filter === t[0] ? 'active' : ''}">${t[1]}</a>`).join('')}</div>
      ${s.lost.length ? `<div class="xs muted">أسباب عدم الحجز: ${s.lost.slice(0, 3).map(([r, n]) => `${esc(r)} (<span class="num">${n}</span>)`).join('، ')}</div>` : ''}</div>
    <div class="card flush">${shown.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>العميل</th><th>مهتم بـ</th><th>المصدر</th><th>آخر تواصل</th><th>المتابعة</th><th></th></tr></thead><tbody>${shown.map((l) => { const late = l.next_follow_up && l.next_follow_up <= todayStr() && ['new', 'contacted'].includes(l.status);
      return `<tr style="cursor:pointer" onclick="leadView(${l.id})"><td>${who(l.name, `<span class="num" dir="ltr">${esc(l.phone || '')}</span>`)}</td><td data-l="مهتم بـ">${esc(l.service_name || '')}<div class="xs muted clamp2">${esc(l.notes || '')}</div></td><td data-l="المصدر">${srcBadge(l.source)}</td>
        <td data-l="آخر تواصل"><div class="xs clamp2">${esc(l.last_note || 'لم يتم التواصل بعد')}</div><div class="xs muted">${esc(l.assigned_name || '')}</div></td>
        <td data-l="المتابعة">${badge(LEAD, l.status)}${l.next_follow_up ? `<div class="xs" style="color:${late ? 'var(--red)' : 'var(--muted)'}">${fmtShort(l.next_follow_up)}</div>` : ''}${l.lost_reason ? `<div class="xs muted">${esc(l.lost_reason)}</div>` : ''}</td>
        <td onclick="event.stopPropagation()"><div class="row nowrap" style="gap:6px;justify-content:flex-end">${l.phone ? waBtn(l.phone, `مرحباً ${firstOf(l.name)}، معك ${state.clinic.name}. بخصوص استفسارك عن ${l.service_name || 'خدماتنا'}، يسعدنا حجز موعد لك. ما الوقت المناسب لك؟`, '', 'sm') : ''}${l.status !== 'booked' ? `<button class="btn sm primary" onclick="leadBook(${l.id})">${ic('cal')}حجز</button>` : ''}</div></td></tr>`; }).join('')}</tbody></table></div>` : emptyBox('لا يوجد عملاء هنا', 'users')}</div>`;
}
document.addEventListener('click', (e) => { const a = e.target.closest('[data-lf]'); if (a) { state.leadFilter = a.dataset.lf; route(); } });
window.leadForm = async (id) => {
  const L = await lookups();
  const l = id ? state.cache.leads.find((x) => x.id === id) : { next_follow_up: todayStr(), assigned_to: state.me.id };
  const v = (k) => esc(l[k] ?? '');
  modal(`<h2>${id ? 'تعديل عميل محتمل' : 'عميل محتمل جديد'}</h2><form id="ldf"><div class="grid g2" style="gap:10px">
    <div class="field"><label>الاسم</label><input name="name" value="${v('name')}" required></div><div class="field"><label>الجوال</label><input name="phone" value="${v('phone')}" dir="ltr" placeholder="05xxxxxxxx"></div>
    <div class="field"><label>من أين عرف العيادة</label><select name="source">${srcOpts(l.source)}</select></div><div class="field"><label>مهتم بـ</label><select name="service_id">${opts(L.services.filter((s) => s.active), l.service_id || '', undefined, 'غير محدد')}</select></div>
    <div class="field"><label>المسؤول عن المتابعة</label><select name="assigned_to">${opts(L.users.filter((u) => u.active), l.assigned_to || '', undefined, 'بدون')}</select></div><div class="field"><label>موعد المتابعة</label><input type="date" name="next_follow_up" value="${v('next_follow_up')}"></div></div>
    <div class="field"><label>ماذا طلب</label><input name="notes" value="${v('notes')}" placeholder="مثل: سأل عن سعر البوتوكس"></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#ldf').onsubmit = async (e) => { e.preventDefault(); const d = formData(e.target); for (const k of ['source', 'service_id', 'assigned_to', 'next_follow_up', 'phone']) if (!d[k]) d[k] = null; try { await api('/leads' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: d }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};
window.leadView = async (id) => {
  const l = await api('/leads/' + id);
  modal(`<div class="row between nowrap mb">${who(l.name, `<span class="num" dir="ltr">${esc(l.phone || '')}</span>`)}${badge(LEAD, l.status)}</div>
    <dl class="dl"><dt>المصدر</dt><dd>${srcBadge(l.source) || '-'}</dd><dt>مهتم بـ</dt><dd>${esc(l.service_name || '-')}</dd><dt>ماذا طلب</dt><dd>${esc(l.notes || '-')}</dd><dt>المسؤول</dt><dd>${esc(l.assigned_name || '-')}</dd><dt>أضيف</dt><dd>${fmtDate(l.created_at)}</dd></dl>
    <h3 style="margin-top:14px">سجل التواصل</h3>${l.history.length ? `<div class="list">${l.history.map((n) => `<div><div class="grow">${esc(n.note)}<div class="xs muted">${esc(n.user_name || '')} · ${fmtShort(n.at)}</div></div></div>`).join('')}</div>` : '<div class="xs muted">لا يوجد</div>'}
    ${['new', 'contacted'].includes(l.status) && can('admin', 'reception') ? `<form id="lnf" class="soft-card card" style="margin-top:12px"><div class="field"><label>تسجيل تواصل جديد</label><input name="note" required placeholder="ماذا قال العميل؟"></div>
      <div class="grid g2" style="gap:10px"><div class="field" style="margin:0"><label>الحالة</label><select name="status"><option value="contacted">ما زال يفكر</option><option value="lost">لن يحجز</option></select></div><div class="field" style="margin:0"><label>المتابعة القادمة</label><input type="date" name="next_follow_up" value="${addDays(todayStr(), 2)}"></div></div>
      <div class="field hidden" id="lrw" style="margin-top:10px"><label>السبب</label><select name="lost_reason">${['السعر مرتفع', 'حجز في عيادة أخرى', 'لا نقبل تأمينه', 'الموقع بعيد', 'لا يرد', 'أخرى'].map((r) => `<option>${r}</option>`).join('')}</select></div>
      <button class="btn primary sm" style="margin-top:10px">حفظ</button></form>` : ''}
    <div class="modal-foot">${l.status !== 'booked' ? `<button class="btn primary" onclick="leadBook(${l.id})">${ic('cal')}فتح ملف وحجز موعد</button>` : ''}${l.patient_id ? `<a class="btn" href="#/patient/${l.patient_id}" onclick="closeModal()">ملف المريض</a>` : ''}<button class="btn" onclick="leadForm(${l.id})">${ic('edit')}تعديل</button><button class="btn ghost" onclick="closeModal()">إغلاق</button></div>`, true);
  const f = $('#lnf');
  if (f) {
    f.status.onchange = () => $('#lrw').classList.toggle('hidden', f.status.value !== 'lost');
    f.onsubmit = async (e) => { e.preventDefault(); try { await api(`/leads/${id}/notes`, { body: formData(f) }); toast('تم الحفظ'); closeModal(); route(); } catch (err) { fail(err); } };
  }
};
window.leadBook = async (id) => {
  try {
    const r = await api(`/leads/${id}/convert`, { body: {} });
    const d = await api('/patients/' + r.patient.id);
    apptForm(d.patient, { service_id: r.service_id, onSaved: () => api('/leads/' + id, { method: 'PUT', body: { status: 'booked' } }) });
  } catch (e) { fail(e); }
};

async function sourcesView() {
  const to = state.mktTo || todayStr().slice(0, 7), from = state.mktFrom || to;
  const m = await api(`/marketing?from=${from}&to=${to}`);
  state.cache.mkt = m;
  const max = Math.max(1, ...m.rows.map((r) => r.patients));
  const canSpend = can('admin', 'accountant');
  return `<div class="row between mb"><div class="row nowrap" style="gap:6px"><input type="month" id="mf" value="${from}" style="width:160px"><span class="small muted">إلى</span><input type="month" id="mt" value="${to}" style="width:160px"></div>${canSpend ? `<button class="btn" onclick="spendForm()">${ic('cash')}تسجيل مصروف إعلانات</button>` : ''}</div>
    <div class="grid g4 mb">${kpi('users', 'brand', 'مرضى جدد', `<span class="num">${m.totals.patients}</span>`, 'ملفات فُتحت في الفترة')}${kpi('cash', 'green', 'إيرادهم', money(m.totals.revenue, 0), 'من فواتير المرضى الجدد')}
      ${kpi('chart', 'amber', 'مصروف الإعلانات', money(m.totals.spend, 0), 'كل المصادر')}${kpi('check', 'violet', 'تكلفة المريض الجديد', m.totals.patients && m.totals.spend ? money(m.totals.spend / m.totals.patients, 0) : '-', 'متوسط كل المصادر')}</div>
    <div class="card flush">${m.rows.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>المصدر</th><th>مرضى جدد</th><th>عملاء محتملين</th><th>الإيراد</th><th>المصروف</th><th>تكلفة المريض</th><th>العائد</th></tr></thead><tbody>${m.rows.map((r) => `<tr>
      <td>${srcBadge(r.source)}<div class="progress" style="margin-top:6px;max-width:160px"><i style="width:${Math.round(r.patients / max * 100)}%;background:${SRC_COLOR[r.source] || 'var(--brand)'}"></i></div></td>
      <td data-l="مرضى جدد"><b class="num">${r.patients}</b></td><td data-l="عملاء محتملين"><span class="num">${r.leads}</span>${r.leads ? ` <span class="xs muted">(حجز <span class="num">${r.leads_booked}</span>)</span>` : ''}</td>
      <td data-l="الإيراد">${money(r.revenue, 0)}</td><td data-l="المصروف">${r.spend ? money(r.spend, 0) : '<span class="muted">-</span>'}</td><td data-l="تكلفة المريض">${r.cost_per_patient != null ? money(r.cost_per_patient, 0) : '<span class="muted">-</span>'}</td>
      <td data-l="العائد">${r.return != null ? `<b class="num" style="color:${r.return >= 1 ? 'var(--green)' : 'var(--red)'}">${fmtNum(r.return, 1)}x</b>` : '<span class="muted">-</span>'}</td></tr>`).join('')}</tbody></table></div>` : emptyBox('لا توجد بيانات في هذه الفترة', 'chart')}</div>
    <div class="xs muted mt">العائد = إيراد المرضى الجدد من هذا المصدر ÷ ما صُرف عليه. يُسجل مصدر كل مريض عند فتح ملفه.</div>`;
}
function bindSources() {
  const go = () => { state.mktFrom = $('#mf').value; state.mktTo = $('#mt').value; route(); };
  $('#mf').onchange = go; $('#mt').onchange = go;
}
window.spendForm = () => {
  const m = state.cache.mkt;
  modal(`<h2>مصروف الإعلانات</h2><form id="spf2"><div class="grid g2" style="gap:10px"><div class="field"><label>الشهر</label><input type="month" name="month" value="${m.to}" required></div><div class="field"><label>المصدر</label><select name="source">${srcOpts('', 'اختر').replace('<option value="">اختر</option>', '')}</select></div>
    <div class="field"><label>المبلغ (ر.س)</label><input type="number" name="amount" min="0" step="1" required></div></div>
    ${m.spendRows.length ? `<div class="xs muted" style="margin:6px 0">المسجل في الفترة:</div><div class="row" style="gap:6px">${m.spendRows.map((r) => `<span class="badge plain"><span class="num">${r.month}</span> · ${SOURCES[r.source]} · ${money(r.amount, 0)}</span>`).join('')}</div>` : ''}
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#spf2').onsubmit = async (e) => { e.preventDefault(); try { await api('/marketing/spend', { method: 'PUT', body: formData(e.target) }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};
async function referralsView() {
  const r = await api('/referrals');
  return `<div class="grid g21"><div class="card flush"><div class="card-h" style="padding:16px 18px 6px"><h2>الترشيحات</h2></div>${r.list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>المريض الجديد</th><th>رشّحه</th><th>المكافأة</th><th>إيراده</th></tr></thead><tbody>${r.list.map((x) => `<tr>
      <td><a href="#/patient/${x.referred_id}" style="color:inherit">${who(x.referred_name, `ملف <span class="num">${x.referred_file}</span> · ${fmtShort(x.created_at)}`)}</a></td><td data-l="رشّحه"><a href="#/patient/${x.referrer_id}">${esc(x.referrer_name)}</a></td>
      <td data-l="المكافأة">${money(x.reward, 0)}<div class="xs muted">${x.referrer_invoice_id ? 'استخدمها المرشِّح' : 'لم يستخدمها المرشِّح'} · ${x.referred_invoice_id ? 'استخدمها الجديد' : 'لم يستخدمها الجديد'}</div></td><td data-l="إيراده">${money(x.referred_revenue, 0)}</td></tr>`).join('')}</tbody></table></div>` : emptyBox('لا توجد ترشيحات بعد', 'heart')}</div>
    <div><div class="card mb"><div class="card-h"><h2>أكثر المرضى ترشيحاً</h2></div>${r.top.length ? `<div class="list">${r.top.map((t, i) => `<div><span class="badge plain num">${i + 1}</span><div class="grow"><b>${esc(t.name)}</b><div class="xs muted">رشّح <span class="num">${t.count}</span> · إيرادهم ${money(t.revenue, 0)}</div></div>${waBtn(t.phone, `مرحباً ${firstOf(t.name)}، شكراً لترشيحك أصدقاءك لـ ${state.clinic.name}. نقدّر ثقتك كثيراً.`, 'شكر', 'sm')}</div>`).join('')}</div>` : emptyBox('لا يوجد', 'users')}</div>
    <div class="card"><div class="card-h"><h2>مكافأة الترشيح</h2></div><p class="small muted">عند أول زيارة للمريض المرشَّح يحصل هو ومن رشّحه على هذا الخصم، ويظهر تلقائياً عند إصدار فاتورة لأي منهما.</p>
      ${can('admin') ? `<form id="rwf" class="row nowrap" style="gap:8px"><input name="referral_reward" type="number" min="0" step="1" value="${r.reward}" style="width:120px"><span class="small">ر.س لكل طرف</span><button class="btn sm primary">حفظ</button></form>` : `<b>${money(r.reward, 0)}</b>`}</div></div></div>`;
}
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'rwf') return;
  e.preventDefault();
  try { state.clinic = await api('/clinic', { method: 'PUT', body: { referral_reward: Number(e.target.referral_reward.value) || 0 } }); toast('تم الحفظ'); } catch (err) { fail(err); }
});

/* ---------- 133 batches ---------- */
window.batchesView = async (itemId) => {
  const item = state.cache.stock.find((x) => x.id === itemId);
  const list = await api(`/stock/${itemId}/batches`);
  const canEdit = can('admin', 'accountant', 'reception');
  modal(`<h2>${ic('box')}تشغيلات: ${esc(item.name)}</h2><p class="xs muted" style="margin-top:-6px">الصرف يبدأ من الأقرب انتهاءً. كل عبوة تُصرف لمريض تسجل باسمه، للرجوع إليه عند سحب أي تشغيلة.</p>
    ${list.length ? `<div class="list">${list.map((b) => `<div><div class="grow"><b class="num">${esc(b.batch_no)}</b> ${expiryBadge(b.expires_on, 30)}<div class="xs muted">ينتهي ${b.expires_on ? fmtDate(b.expires_on) : '-'} · المتبقي <b class="num">${fmtNum(b.qty_left, 0)}</b> / <span class="num">${fmtNum(b.qty_in, 0)}</span> · <span class="num">${b.patients}</span> مريض</div></div>
      <div class="row nowrap" style="gap:6px"><button class="btn sm" onclick="batchDetail(${b.id})">المرضى</button>${b.qty_left > 0 && (!b.expires_on || b.expires_on >= todayStr()) ? `<button class="btn sm soft" onclick="batchUseForm(null,${b.id})">صرف لمريض</button>` : ''}</div></div>`).join('')}</div>` : emptyBox('لا توجد تشغيلات مسجلة لهذا الصنف', 'box')}
    <div class="modal-foot">${canEdit ? `<button class="btn primary" onclick="batchForm(${itemId})">${ic('plus')}توريد تشغيلة</button>` : ''}<button class="btn ghost" onclick="closeModal()">إغلاق</button></div>`, true);
};
window.batchForm = (itemId) => {
  modal(`<h2>توريد تشغيلة جديدة</h2><form id="bf"><div class="grid g2" style="gap:10px"><div class="field"><label>رقم التشغيلة (Lot)</label><input name="batch_no" dir="ltr" required></div><div class="field"><label>تاريخ الانتهاء</label><input type="date" name="expires_on" required></div>
    <div class="field"><label>الكمية</label><input type="number" name="qty" min="1" value="1" required></div><div class="field"><label>تاريخ الاستلام</label><input type="date" name="received_on" value="${todayStr()}"></div></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="batchesView(${itemId})">رجوع</button></div></form>`);
  $('#bf').onsubmit = async (e) => { e.preventDefault(); try { await api(`/stock/${itemId}/batches`, { body: formData(e.target) }); toast('تمت إضافة التشغيلة'); state.cache.stock = await api('/stock'); batchesView(itemId); loadAlerts(); } catch (err) { fail(err); } };
};
window.batchUseForm = async (patient, batchId) => {
  const batches = await api('/batches');
  if (!batches.length) return toast('لا توجد تشغيلات صالحة في المخزون', true);
  modal(`<h2>صرف مادة لمريض</h2><form id="buf">${patient ? `<input type="hidden" name="patient_id" value="${patient.id}"><div class="field"><label>المريض</label>${who(patient.name)}</div>` : `<div class="field"><label>المريض</label><input id="buq" autocomplete="off" placeholder="ابحث بالاسم أو الجوال"><input type="hidden" name="patient_id"><div id="bur" class="row" style="margin-top:8px;gap:6px"></div></div>`}
    <div class="field"><label>المادة والتشغيلة</label><select name="batch">${batches.map((b) => `<option value="${b.id}" ${b.id === batchId ? 'selected' : ''}>${esc(b.item_name)} · ${esc(b.batch_no)} · ينتهي ${b.expires_on || '-'} · متبقي ${fmtNum(b.qty_left, 0)}</option>`).join('')}</select></div>
    <div class="field"><label>الكمية</label><input type="number" name="qty" min="0.1" step="0.1" value="1" required></div>
    <div class="modal-foot"><button class="btn primary">صرف</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  if (!patient) patientPicker($('#buq'), $('#bur'), (p) => { $('#buf').patient_id.value = p.id; });
  $('#buf').onsubmit = async (e) => {
    e.preventDefault(); const d = formData(e.target);
    if (!d.patient_id) return toast('اختر المريض', true);
    try { const r = await api(`/batches/${d.batch}/use`, { body: { patient_id: d.patient_id, qty: d.qty, visit_id: state.curVisit && String(state.curVisit.patient_id) === String(d.patient_id) ? state.curVisit.id : null } }); closeModal(); toast(`تم صرف ${r.item}، المتبقي في التشغيلة ${fmtNum(r.left, 0)}`); loadAlerts(); route(); } catch (err) { fail(err); }
  };
};
window.batchDetail = async (id) => {
  const b = await api('/batches/' + id);
  modal(`<h2>التشغيلة <span class="num">${esc(b.batch_no)}</span></h2><p class="muted small" style="margin-top:-6px">${esc(b.item_name)} · ينتهي ${b.expires_on ? fmtDate(b.expires_on) : '-'} ${expiryBadge(b.expires_on, 30)}</p>
    <h3>المرضى الذين استخدموا هذه التشغيلة</h3>${b.uses.length ? `<div class="list">${b.uses.map((u) => `<div><a class="grow" href="#/patient/${u.patient_id}" onclick="closeModal()" style="color:inherit">${who(u.patient_name, `ملف <span class="num">${u.file_no}</span> · ${fmtShort(u.used_at)} · <span class="num">${fmtNum(u.qty, 1)}</span> ${esc(b.unit || '')} · ${esc(u.user_name || '')}`)}</a>${waBtn(u.phone, `مرحباً ${firstOf(u.patient_name)}، معك ${state.clinic.name}. نود التواصل معك بخصوص متابعة الإجراء الذي أجريته لدينا بتاريخ ${fmtDate(u.used_at)}. نرجو الاتصال بنا.`, '', 'sm')}</div>`).join('')}</div>` : '<div class="xs muted">لم تُصرف لأي مريض بعد</div>'}
    <div class="modal-foot"><button class="btn ghost" onclick="batchesView(${b.item_id})">رجوع</button></div>`, true);
};
async function materialsCard(p) {
  const list = await api(`/patients/${p.id}/materials`);
  return `<div class="card mt"><div class="card-h"><h2>المواد المستخدمة ورقم التشغيلة</h2><button class="btn sm soft" onclick="batchUseForm(state.curPatient)">${ic('plus')}صرف مادة</button></div>
    ${list.length ? `<div class="list">${list.map((u) => `<div><div class="grow"><b>${esc(u.item_name)}</b> <span class="xs muted">× <span class="num">${fmtNum(u.qty, 1)}</span></span><div class="xs muted">تشغيلة <span class="num">${esc(u.batch_no)}</span> · ينتهي ${u.expires_on || '-'} · ${fmtShort(u.used_at)} · ${esc(u.user_name || '')}</div></div></div>`).join('')}</div>` : emptyBox('لم تُسجل مواد لهذا المريض', 'box')}</div>`;
}

/* ---------- 135 dental lab orders ---------- */
const LAB = { sent: ['في المعمل', 'b-info'], received: ['وصلت العيادة', 'b-warn'], fitted: ['تم التركيب', 'b-ok'], remake: ['إعادة عمل', 'b-bad'] };
const WORK_TYPES = ['تاج زيركون', 'تاج بورسلين', 'جسر', 'قشور (فينير)', 'طقم كامل', 'طقم جزئي', 'واقي ليلي', 'مثبت تقويم', 'تلبيسة على زراعة', 'أخرى'];
const labRow = (o, withPatient) => `<div><div class="chip-ic ${o.late ? 'c-red' : 'c-violet'}" style="width:38px;height:38px">${ic('lab')}</div><div class="grow"><b>${esc(o.work_type)}</b>${o.teeth ? ` <span class="badge plain num">سن ${esc(o.teeth)}</span>` : ''}${o.shade ? ` <span class="badge plain">اللون ${esc(o.shade)}</span>` : ''}
  <div class="xs muted">${withPatient ? `<a href="#/patient/${o.patient_id}">${esc(o.patient_name)}</a> · ` : ''}${esc(o.lab_name)} · أرسلت ${fmtShort(o.sent_on)}${o.due_on ? ` · تعود ${fmtShort(o.due_on)}` : ''}${o.received_on ? ` · استُلمت ${fmtShort(o.received_on)}` : ''}${o.cost ? ` · ${money(o.cost, 0)}` : ''}</div>
  ${o.late ? `<div class="xs" style="color:var(--red)">متأخرة <span class="num">${-daysLeft(o.due_on)}</span> يوم عن موعدها</div>` : ''}</div>
  <div class="row nowrap" style="gap:6px">${badge(LAB, o.status)}${['sent', 'remake'].includes(o.status) ? `<button class="btn sm soft" onclick="labSet(${o.id},'received')">استلام من المعمل</button>` : o.status === 'received' ? `<button class="btn sm primary" onclick="labSet(${o.id},'fitted')">تم التركيب</button><button class="btn sm ghost" onclick="labSet(${o.id},'remake')">إعادة</button>` : ''}</div></div>`;
window.labSet = async (id, status) => { try { await api('/lab-orders/' + id, { method: 'PUT', body: { status } }); toast('تم التحديث'); loadAlerts(); route(); } catch (e) { fail(e); } };
window.labOrderForm = async (patient) => {
  const L = await lookups();
  const labs = [...new Set((await api('/lab-orders')).map((o) => o.lab_name))];
  modal(`<h2>${ic('lab')}طلب معمل أسنان</h2><form id="lof">${patient ? `<input type="hidden" name="patient_id" value="${patient.id}"><div class="field"><label>المريض</label>${who(patient.name)}</div>` : `<div class="field"><label>المريض</label><input id="loq" autocomplete="off" placeholder="ابحث بالاسم أو الجوال"><input type="hidden" name="patient_id"><div id="lor" class="row" style="margin-top:8px;gap:6px"></div></div>`}
    <div class="grid g2" style="gap:10px"><div class="field"><label>المعمل</label><input name="lab_name" list="labl" required value="${esc(labs[0] || '')}"><datalist id="labl">${labs.map((l) => `<option>${esc(l)}</option>`).join('')}</datalist></div><div class="field"><label>نوع العمل</label><select name="work_type">${WORK_TYPES.map((w) => `<option>${w}</option>`).join('')}</select></div>
    <div class="field"><label>الأسنان</label><input name="teeth" dir="ltr" placeholder="26 أو 44-46"></div><div class="field"><label>اللون</label><input name="shade" dir="ltr" placeholder="A2"></div>
    <div class="field"><label>تاريخ الإرسال</label><input type="date" name="sent_on" value="${todayStr()}"></div><div class="field"><label>تاريخ العودة المتوقع</label><input type="date" name="due_on" value="${addDays(todayStr(), 7)}"></div>
    <div class="field"><label>الطبيب</label><select name="doctor_id">${opts(L.doctors, state.me.role === 'doctor' ? state.me.id : (L.doctors.find((d) => /أسنان/.test(d.specialty || '')) || {}).id || '')}</select></div><div class="field"><label>تكلفة المعمل (ر.س)</label><input type="number" name="cost" min="0" step="1"></div></div>
    <div class="field"><label>ملاحظات للمعمل</label><input name="notes"></div>
    <div class="modal-foot"><button class="btn primary">إرسال الطلب</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`, true);
  if (!patient) patientPicker($('#loq'), $('#lor'), (p) => { $('#lof').patient_id.value = p.id; });
  $('#lof').onsubmit = async (e) => { e.preventDefault(); const d = formData(e.target); if (!d.patient_id) return toast('اختر المريض', true); try { await api('/lab-orders', { body: d }); closeModal(); toast('تم تسجيل الطلب'); loadAlerts(); route(); } catch (err) { fail(err); } };
};
window.dentalLabView = async () => {
  const list = await api('/lab-orders');
  const open = list.filter((o) => ['sent', 'remake', 'received'].includes(o.status)), done = list.filter((o) => o.status === 'fitted');
  return `<div class="row between mb"><div class="small muted">تركيبات الأسنان: متى أُرسلت ومتى تعود، والمتأخر منها باللون الأحمر.</div><button class="btn primary" onclick="labOrderForm()">${ic('plus')}طلب معمل</button></div>
    <div class="card mb"><div class="card-h"><h2>قيد التنفيذ <span class="badge plain num">${open.length}</span></h2></div>${open.length ? `<div class="list">${open.map((o) => labRow(o, true)).join('')}</div>` : emptyBox('لا توجد طلبات مفتوحة', 'lab')}</div>
    ${done.length ? `<div class="card"><div class="card-h"><h2>تم التركيب</h2></div><div class="list">${done.slice(0, 20).map((o) => labRow(o, true)).join('')}</div></div>` : ''}`;
};
async function patientLabCard(p) {
  const list = await api('/lab-orders?patient_id=' + p.id);
  return `<div class="card mt"><div class="card-h"><h2>طلبات المعمل</h2><button class="btn sm soft" onclick="labOrderForm(state.curPatient)">${ic('plus')}طلب معمل</button></div>${list.length ? `<div class="list">${list.map((o) => labRow(o)).join('')}</div>` : emptyBox('لا توجد طلبات معمل', 'lab')}</div>`;
}

/* ---------- 137 licenses ---------- */
const LIC_KIND = { doctor: 'ترخيص طبيب', clinic: 'ترخيص العيادة', device: 'جهاز', other: 'أخرى' };
window.licensesHtml = async () => {
  const list = await api('/licenses');
  state.cache.lic = list;
  const soon = list.filter((l) => l.days <= 60).length;
  return `<div class="card flush"><div class="card-h" style="padding:16px 18px 10px"><div><h2>التراخيص والشهادات</h2><div class="xs muted">${soon ? `<span style="color:var(--red)"><span class="num">${soon}</span> تنتهي خلال 60 يوماً أو انتهت</span>` : 'كلها سارية'}. يظهر تنبيه قبل الانتهاء بـ 60 يوماً.</div></div><button class="btn primary sm" onclick="licenseForm()">${ic('plus')}ترخيص</button></div>
    ${list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>الترخيص</th><th>صاحبه</th><th>الرقم والجهة</th><th>ينتهي</th><th></th></tr></thead><tbody>${list.map((l) => `<tr><td><b>${esc(l.name)}</b><div class="xs muted">${LIC_KIND[l.kind] || ''}</div></td><td data-l="صاحبه">${esc(l.holder || '-')}</td>
      <td data-l="الرقم والجهة"><span class="num" dir="ltr">${esc(l.number || '')}</span><div class="xs muted">${esc(l.issuer || '')}</div></td><td data-l="ينتهي">${fmtDate(l.expires_on)}<div>${expiryBadge(l.expires_on)}</div></td>
      <td><button class="btn sm ghost" onclick="licenseForm(${l.id})">${ic('edit')}</button></td></tr>`).join('')}</tbody></table></div>` : emptyBox('لا توجد تراخيص مسجلة', 'shield')}</div>`;
};
window.licenseForm = (id) => {
  const l = id ? state.cache.lic.find((x) => x.id === id) : { kind: 'doctor' };
  const v = (k) => esc(l[k] ?? '');
  modal(`<h2>${id ? 'تعديل ترخيص' : 'ترخيص جديد'}</h2><form id="lcf"><div class="grid g2" style="gap:10px"><div class="field"><label>النوع</label><select name="kind">${Object.entries(LIC_KIND).map(([k, n]) => `<option value="${k}" ${l.kind === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="field"><label>اسم الترخيص</label><input name="name" value="${v('name')}" required list="licn"><datalist id="licn">${['التصنيف المهني', 'ترخيص المنشأة الصحية', 'رخصة البلدية', 'شهادة السلامة', 'تسجيل جهاز طبي', 'السجل التجاري'].map((x) => `<option>${x}</option>`).join('')}</datalist></div>
    <div class="field"><label>صاحب الترخيص</label><input name="holder" value="${v('holder')}"></div><div class="field"><label>رقم الترخيص</label><input name="number" value="${v('number')}" dir="ltr"></div>
    <div class="field"><label>الجهة المصدرة</label><input name="issuer" value="${v('issuer')}"></div><div class="field"><label>تاريخ الانتهاء</label><input type="date" name="expires_on" value="${v('expires_on')}" required></div></div>
    <div class="field"><label>ملاحظة</label><input name="notes" value="${v('notes')}"></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button>${id ? `<button type="button" class="btn danger" id="lcdel">حذف</button>` : ''}<button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#lcf').onsubmit = async (e) => { e.preventDefault(); try { await api('/licenses' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: formData(e.target) }); closeModal(); toast('تم الحفظ'); loadAlerts(); route(); } catch (err) { fail(err); } };
  if (id) $('#lcdel').onclick = async () => { if (!confirm('حذف هذا الترخيص؟')) return; try { await api('/licenses/' + id, { method: 'DELETE' }); closeModal(); loadAlerts(); route(); } catch (e) { fail(e); } };
};

/* ---------- 143 import from an old program ---------- */
const IMPORT_FIELDS = {
  patients: [['name', 'اسم المريض', /^(name|full ?name|patient|الاسم|اسم|اسم المريض|الاسم الكامل)$/i], ['phone', 'الجوال', /(phone|mobile|tel|جوال|هاتف|موبايل|رقم التواصل)/i], ['national_id', 'رقم الهوية', /(national|id ?no|iqama|هوية|إقامة|اقامة|السجل المدني)/i],
    ['gender', 'الجنس', /(gender|sex|الجنس|النوع)/i], ['birth_date', 'تاريخ الميلاد', /(birth|dob|ميلاد)/i], ['city', 'المدينة', /(city|المدينة)/i], ['nationality', 'الجنسية', /(nationality|الجنسية)/i],
    ['allergies', 'الحساسية', /(allerg|حساسية)/i], ['chronic', 'أمراض مزمنة', /(chronic|مزمن)/i], ['notes', 'ملاحظات', /(note|ملاحظ)/i]],
  appointments: [['name', 'اسم المريض', /^(name|patient|الاسم|اسم المريض|المريض)$/i], ['phone', 'الجوال', /(phone|mobile|جوال|هاتف)/i], ['doctor', 'الطبيب', /(doctor|dr|الطبيب|الدكتور)/i],
    ['date', 'التاريخ', /(date|التاريخ|اليوم)/i], ['time', 'الوقت', /(time|الوقت|الساعة)/i], ['service', 'الخدمة', /(service|الخدمة|نوع الزيارة)/i], ['notes', 'ملاحظات', /(note|ملاحظ)/i]],
};
window.importHtml = () => `<div class="grid g21"><div class="card"><div class="card-h"><div><h2>نقل البيانات من برنامج قديم</h2><div class="xs muted">ارفع ملف Excel أو CSV، وطابق الأعمدة، وراجع قبل الاستيراد.</div></div></div>
    <div class="seg mb">${[['patients', 'المرضى'], ['appointments', 'المواعيد']].map(([k, l]) => `<a data-imk="${k}" class="${(state.importKind || 'patients') === k ? 'active' : ''}">${l}</a>`).join('')}</div>
    <label class="drop"><input type="file" accept=".xlsx,.csv" hidden onchange="importFile(this.files[0])">${ic('download')}<b>اختر ملف Excel (.xlsx) أو CSV</b><span class="xs muted">الصف الأول يكون أسماء الأعمدة · حتى 5000 صف</span></label>
    <div id="impx"></div></div>
  <div class="card"><div class="card-h"><h2>قبل ما تبدأ</h2></div><ul class="small" style="padding-inline-start:18px;line-height:2">
    <li>صدّر المرضى من البرنامج القديم كملف Excel.</li><li>المريض المكرر (نفس الهوية، أو نفس الجوال والاسم) لا يُضاف مرتين.</li><li>أرقام الجوال تتحول تلقائياً لصيغة 05xxxxxxxx، والتواريخ لصيغة يوم/شهر/سنة.</li>
    <li>في المواعيد: لازم الطبيب يكون مضافاً في البرنامج بنفس الاسم تقريباً. المواعيد القديمة تُسجل كزيارات منتهية.</li></ul>
    <div class="row" style="gap:6px;margin-top:8px"><button class="btn sm" onclick="importTemplate('patients')">${ic('download')}نموذج المرضى</button><button class="btn sm" onclick="importTemplate('appointments')">${ic('download')}نموذج المواعيد</button></div></div></div>`;
document.addEventListener('click', (e) => { const a = e.target.closest('[data-imk]'); if (a) { state.importKind = a.dataset.imk; route(); } });
window.importTemplate = (kind) => {
  const f = IMPORT_FIELDS[kind];
  const sample = kind === 'patients' ? ['محمد أحمد', '0551234567', '1012345678', 'ذكر', '15/03/1988', 'الرياض', 'سعودي', '', '', ''] : ['محمد أحمد', '0551234567', 'د. خالد العتيبي', addDays(todayStr(), 3), '10:30', 'كشف عام', ''];
  const csv = '\uFEFF' + [f.map((x) => x[1]).join(','), sample.join(',')].join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `${kind}-template.csv`; a.click();
};
window.importFile = (file) => {
  if (!file) return;
  if (file.size > 6 * 1024 * 1024) return toast('حجم الملف يجب ألا يتجاوز 6 ميجابايت', true);
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const d = await api('/import/parse', { body: { name: file.name, data: String(reader.result).split(',')[1] } });
      state.importData = d;
      importMap();
    } catch (e) { fail(e); }
  };
  reader.readAsDataURL(file);
};
function importMap() {
  const kind = state.importKind || 'patients', d = state.importData, fields = IMPORT_FIELDS[kind];
  const guess = (re) => d.headers.findIndex((h) => re.test(String(h).trim()));
  $('#impx').innerHTML = `<div class="note brand" style="margin:12px 0"><div>في الملف <b class="num">${d.total}</b> صف. طابق كل حقل مع العمود المناسب.</div></div>
    <div class="grid g2" style="gap:10px">${fields.map(([k, label, re]) => { const g = guess(re); return `<div class="field" style="margin:0"><label>${label}${k === 'name' ? ' *' : ''}</label><select data-map="${k}"><option value="-1">لا يوجد</option>${d.headers.map((h, i) => `<option value="${i}" ${i === g ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></div>`; }).join('')}</div>
    <h3 style="margin-top:14px">معاينة أول 5 صفوف</h3><div class="table-wrap" id="impPrev"></div>
    <div class="modal-foot"><button class="btn primary" id="impGo">${ic('check')}استيراد <span class="num">${d.total}</span> صف</button></div>`;
  const mapped = () => { const m = Object.fromEntries($$('[data-map]').map((s) => [s.dataset.map, Number(s.value)])); return d.rows.map((r) => Object.fromEntries(Object.entries(m).filter(([, i]) => i >= 0).map(([k, i]) => [k, r[i] ?? '']))); };
  const prev = () => { const rows = mapped().slice(0, 5); const keys = fields.filter(([k]) => rows.some((r) => r[k] !== undefined)); $('#impPrev').innerHTML = `<table><thead><tr>${keys.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead><tbody data-noi18n>${rows.map((r) => `<tr>${keys.map(([k]) => `<td>${esc(r[k] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`; };
  $$('[data-map]').forEach((s) => (s.onchange = prev)); prev();
  $('#impGo').onclick = async () => {
    const rows = mapped();
    if (!rows.some((r) => r.name || r.phone)) return toast('اختر عمود اسم المريض', true);
    $('#impGo').disabled = true;
    try {
      const r = await api('/import/' + kind, { body: { rows } });
      const skipped = r.skipped || r.errors || [];
      $('#impx').innerHTML = `<div class="note brand" style="display:block;margin-top:12px"><b>${ic('check')}تم الاستيراد</b><div style="margin-top:6px">${kind === 'patients' ? `أضيف <b class="num">${r.created}</b> مريض · مكرر لم يُضف <b class="num">${r.duplicates}</b>${r.warnings ? ` · <b class="num">${r.warnings}</b> رقم جوال أو هوية غير صحيح تُرك فارغاً` : ''}` : `أضيف <b class="num">${r.created}</b> موعد · ملفات مرضى جديدة <b class="num">${r.patients_created}</b>`}</div></div>
        ${skipped.length ? `<h3 style="margin-top:12px">صفوف لم تُستورد (<span class="num">${skipped.length}</span>)</h3><div class="list">${skipped.slice(0, 50).map((s) => `<div><span class="badge plain num">صف ${s.row}</span><div class="grow small">${esc(s.reason || s.error)}</div></div>`).join('')}</div>` : ''}`;
      state.importData = null;
    } catch (e) { fail(e); $('#impGo').disabled = false; }
  };
}

/* ---------- patient tabs from this set ---------- */
window.growthTabs = {
  family: familyTab,
  materials: async (p) => (await materialsCard(p)).replace('card mt', 'card'),
  teeth: async (p) => (await teethTab(p)) + (await patientLabCard(p)),
};

/* ---------- alerts from this set ---------- */
window.growthAlertItems = (a) => {
  const rows = [];
  if (a.leadsDue) rows.push(`<a class="item" href="#/growth" onclick="state.growthTab='leads';state.leadFilter='due'"><div class="chip-ic c-blue" style="width:34px;height:34px">${ic('users')}</div><div class="grow"><b><span class="num">${a.leadsDue}</span> عملاء محتملين للمتابعة اليوم</b><div class="xs muted">سألوا ولم يحجزوا بعد</div></div></a>`);
  for (const o of a.labLate || []) rows.push(`<a class="item" href="#/patient/${o.patient_id}"><div class="chip-ic c-red" style="width:34px;height:34px">${ic('lab')}</div><div class="grow"><b>${esc(o.work_type)} · ${esc(o.name)}</b><div class="xs muted">تأخر المعمل، كان موعدها ${fmtShort(o.due_on)} · ${esc(o.lab_name)}</div></div></a>`);
  for (const l of a.licenses || []) rows.push(`<a class="item" href="#/settings/licenses"><div class="chip-ic c-amber" style="width:34px;height:34px">${ic('shield')}</div><div class="grow"><b>${esc(l.name)}${l.holder ? ' · ' + esc(l.holder) : ''}</b><div class="xs muted">${daysLeft(l.expires_on) < 0 ? 'منتهي' : 'ينتهي'} ${fmtDate(l.expires_on)}</div></div></a>`);
  for (const b of a.batches || []) rows.push(`<a class="item" href="#/stock"><div class="chip-ic c-red" style="width:34px;height:34px">${ic('box')}</div><div class="grow"><b>${esc(b.name)} · <span class="num">${esc(b.batch_no)}</span></b><div class="xs muted">التشغيلة تنتهي ${fmtDate(b.expires_on)} · متبقي <span class="num">${fmtNum(b.qty_left, 0)}</span></div></div></a>`);
  return rows;
};
window.growthAlertCount = (a) => (a.leadsDue ? 1 : 0) + (a.labLate || []).length + (a.licenses || []).length + (a.batches || []).length;
