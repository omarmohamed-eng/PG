/* February set: wallet and loyalty points (125), memberships (126), gift cards (127), payment plans (124),
   Google reviews and complaints (131), cost and profit per procedure (134), attendance and payroll (136),
   no-show risk (141) and the patient portal link (121). */
const WALLET_KIND = { topup: ['شحن رصيد', 'b-ok'], spend: ['دفع فاتورة', 'b-info'], refund: ['استرداد', 'b-ok'], gift: ['كرت هدية', 'b-ok'], points: ['استبدال نقاط', 'b-ok'], adjust: ['تسوية', 'b-warn'] };
const GIFT_ST = { active: ['ساري', 'b-ok'], redeemed: ['تم استخدامه', 'b-info'], expired: ['منتهي', 'b-bad'], cancelled: ['ملغي', 'b-bad'] };
const RISK = { high: ['احتمال غياب عالٍ', 'b-bad'], medium: ['احتمال متوسط', 'b-warn'], low: ['احتمال منخفض', 'b-ok'] };
const RISK_WHY = {
  history: (n) => `غاب في <span class="num">${n}%</span> من مواعيده`, missed_before: () => 'غاب عن موعد سابق', last_missed: () => 'غاب عن آخر موعد', new_patient: () => 'مريض جديد',
  booked_long_ago: (n) => `حجز قبل الموعد بـ <span class="num">${n}</span> أيام`, online: () => 'حجز إلكتروني', cancels: (n) => `ألغى <span class="num">${n}</span> مواعيد`, hour: () => 'وقت مبكر أو متأخر',
  confirmed: () => 'أكّد الحضور', called: () => 'تم الاتصال به',
};
const EVERY = { month: 'كل شهر', '2weeks': 'كل أسبوعين', week: 'كل أسبوع' };
const WALLET_PM = 'محفظة';
const monthName = (m) => new Date(m + '-15T12:00:00').toLocaleDateString(LANG === 'en' ? 'en-GB' : 'ar-SA-u-ca-gregory-nu-latn', { month: 'long', year: 'numeric' });
const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const pubLink = (path) => (window.API_BASE || location.origin) + path;
const pmOpts = (withWallet, sel) => [...PAY_METHODS, ...(withWallet ? [WALLET_PM] : [])].map((m) => `<option ${m === sel ? 'selected' : ''}>${m}</option>`).join('');
const tbl = (head, rows, empty = 'لا توجد بيانات', icon = 'list') => (rows.length ? `<div class="table-wrap"><table class="stack"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : emptyBox(empty, icon));

/* ================= loyalty page: wallet, memberships, gift cards, payment plans, reviews ================= */
routes.loyalty = async (view) => {
  const tab = state.loyTab || 'wallet';
  const tabs = [['wallet', 'wallet', 'المحفظة والنقاط'], ['members', 'star', 'العضويات'], ['gifts', 'heart', 'كروت الهدايا'], ['installments', 'clock', 'الأقساط'], ['reviews', 'star', 'التقييمات والشكاوى']];
  const body = await ({ wallet: walletView, members: membersView, gifts: giftsView, installments: installmentsView, reviews: reviewsView }[tab])();
  const act = { members: can('admin') ? `<button class="btn primary" onclick="planForm()">${ic('plus')}نوع عضوية</button>` : '', gifts: `<button class="btn primary" onclick="giftForm()">${ic('plus')}بيع كرت هدية</button>` }[tab] || '';
  view.innerHTML = `${pageHead('الولاء والعضويات', 'محفظة المريض ونقاطه، العضويات الشهرية، كروت الهدايا، الأقساط، وتقييمات جوجل', act)}
    <div class="seg mb" style="flex-wrap:wrap">${tabs.map((t) => `<a data-ly="${t[0]}" class="${tab === t[0] ? 'active' : ''}">${ic(t[1])}${t[2]}</a>`).join('')}</div>${body}`;
  $$('[data-ly]').forEach((a) => (a.onclick = () => { state.loyTab = a.dataset.ly; route(); }));
  if (tab === 'wallet' && can('admin')) bindLoyaltySettings();
  if (tab === 'reviews' && can('admin')) bindReviewSettings();
};

async function walletView() {
  const d = await api('/loyalty');
  const s = d.settings;
  return `<div class="grid g4 mb">${kpi('wallet', 'brand', 'أرصدة المرضى في المحافظ', money(d.held, 0), 'مبالغ مدفوعة مقدماً للعيادة')}${kpi('plus', 'green', 'شحن هذا الشهر', money(d.topups_month, 0), 'نقداً أو بالشبكة')}
      ${kpi('inv', 'blue', 'دُفع من المحافظ', money(d.spent_month, 0), 'هذا الشهر')}${kpi('star', 'amber', 'نقاط لم تُستبدل', `<span class="num">${fmtNum(d.points_open, 0)}</span>`, `قيمتها ${money(d.points_value, 0)}`)}</div>
    <div class="grid g21">
      <div class="card flush"><div class="card-h" style="padding:16px 18px 6px"><h2>المرضى أصحاب الرصيد والنقاط</h2></div>
        ${tbl(['المريض', 'رصيد المحفظة', 'النقاط', ''], d.top.map((r) => `<tr style="cursor:pointer" onclick="state.ptab='wallet';location.hash='#/patient/${r.id}'"><td>${who(r.name, `ملف <span class="num">${r.file_no}</span>`)}</td>
          <td data-l="رصيد المحفظة"><b>${money(r.balance)}</b></td><td data-l="النقاط"><span class="num">${fmtNum(r.points, 0)}</span></td><td>${ic('left')}</td></tr>`), 'لا يوجد مرضى برصيد بعد. اشحن محفظة مريض من ملفه.', 'wallet')}</div>
      <div class="card"><div class="card-h"><h2>برنامج النقاط</h2></div>
        ${can('admin') ? `<form id="lyf"><label class="check mb"><input type="checkbox" name="loyalty_on" ${s.loyalty_on ? 'checked' : ''}>تفعيل نقاط الولاء</label>
          <div class="field"><label>نقاط لكل 10 ر.س مدفوعة</label><input name="loyalty_rate" type="number" min="0" step="0.1" value="${s.loyalty_rate}"></div>
          <div class="field"><label>قيمة النقطة (ر.س)</label><input name="loyalty_value" type="number" min="0" step="0.01" value="${s.loyalty_value}"></div>
          <div class="field"><label>أقل عدد نقاط للاستبدال</label><input name="loyalty_min" type="number" min="0" step="1" value="${s.loyalty_min}"></div>
          <div class="small mb" id="lyEx" style="background:var(--surface-2);border-radius:12px;padding:10px 12px;line-height:1.8"></div><button class="btn primary">حفظ</button></form>`
          : `<div class="small">كل 10 ر.س = <b class="num">${s.loyalty_rate}</b> نقطة، والنقطة بـ <b class="num">${s.loyalty_value}</b> ر.س</div>`}
        <div class="xs muted mt">النقاط تُحسب على المبالغ المدفوعة نقداً أو بالشبكة، لا على الدفع من المحفظة. عند إلغاء فاتورة تُخصم نقاطها ويرجع ما دُفع من المحفظة.</div></div>
    </div>`;
}
function bindLoyaltySettings() {
  const f = $('#lyf'); if (!f) return;
  const ex = () => { const r = Number(f.loyalty_rate.value) || 0, v = Number(f.loyalty_value.value) || 0; const pts = Math.floor(100 * r); $('#lyEx').innerHTML = `مثال: فاتورة <span class="num">1,000</span> ر.س تعطي <b class="num">${pts}</b> نقطة = <b class="num">${fmtNum(pts * v)}</b> ر.س (<span class="num">${fmtNum(r * v * 10, 1)}%</span> استرجاع).`; };
  f.oninput = ex; ex();
  f.onsubmit = async (e) => { e.preventDefault(); const d = formData(f); try { await api('/loyalty/settings', { method: 'PUT', body: { ...d, loyalty_on: f.loyalty_on.checked } }); toast('تم الحفظ'); } catch (err) { fail(err); } };
}

async function membersView() {
  const [plans, m] = await Promise.all([api('/membership-plans'), api('/memberships')]);
  state.cache.mplans = plans;
  const soon = m.list.filter((x) => !x.expired && x.days_left <= 7);
  return `<div class="grid g4 mb">${kpi('users', 'brand', 'أعضاء حاليين', `<span class="num">${m.list.filter((x) => !x.expired).length}</span>`, `في <span class="num">${plans.filter((p) => p.active).length}</span> أنواع عضوية`)}
      ${kpi('cash', 'green', 'دخل شهري ثابت', money(m.mrr, 0), 'من رسوم العضويات')}${kpi('clock', soon.length ? 'amber' : 'green', 'تنتهي خلال أسبوع', `<span class="num">${soon.length}</span>`, 'ذكّرهم بالتجديد')}
      ${kpi('alert', 'red', 'انتهت ولم تُجدد', `<span class="num">${m.list.filter((x) => x.expired).length}</span>`, 'عضوية')}</div>
    <div class="grid g3 mb">${plans.map((p) => `<div class="card" style="border-top:4px solid ${esc(p.color || 'var(--brand)')};${p.active ? '' : 'opacity:.55'}">
      <div class="row between"><h2 style="font-size:17px">${esc(p.name)}</h2>${can('admin') ? `<button class="btn sm ghost" onclick="planForm(${p.id})">${ic('edit')}</button>` : ''}</div>
      <div style="font-size:24px;font-weight:700;margin:6px 0">${money(p.fee, 0)} <span class="small muted">/ ${p.months === 1 ? 'شهر' : `<span class="num">${p.months}</span> أشهر`}</span></div>
      <div class="badge b-ok">خصم <span class="num">${p.discount_pct}%</span> على كل الخدمات</div>
      ${p.perks ? `<div class="small mt" style="white-space:pre-line">${esc(p.perks)}</div>` : ''}<div class="xs muted mt"><span class="num">${p.members}</span> عضو حالياً</div></div>`).join('') || `<div class="card">${emptyBox('أضف نوع عضوية مثل: عضوية البشرة الشهرية', 'star')}</div>`}</div>
    <div class="card flush"><div class="card-h" style="padding:16px 18px 6px"><h2>الأعضاء</h2><span class="xs muted">لإضافة عضو افتح ملف المريض، تبويب المحفظة والعضوية</span></div>
      ${tbl(['العضو', 'العضوية', 'تنتهي', ''], m.list.map((x) => `<tr><td>${who(x.patient_name, `ملف <span class="num">${x.file_no}</span>`)}</td><td data-l="العضوية"><span class="badge plain" style="border-color:${esc(x.color || '')}">${esc(x.plan_name)}</span> <span class="xs muted">خصم <span class="num">${x.discount_pct}%</span></span></td>
        <td data-l="تنتهي">${fmtDate(x.ends_on)}<div class="xs" style="color:${x.expired ? 'var(--red)' : x.days_left <= 7 ? '#d97706' : 'var(--muted)'}">${x.expired ? 'انتهت' : `باقي <span class="num">${x.days_left}</span> يوم`}</div></td>
        <td><div class="row nowrap" style="gap:6px;justify-content:flex-end">${x.phone && (x.expired || x.days_left <= 7) ? waBtn(x.phone, `مرحباً ${firstOf(x.patient_name)}، عضويتك "${x.plan_name}" في ${state.clinic.name} ${x.expired ? 'انتهت' : 'تنتهي ' + fmtDate(x.ends_on)}. جدّدها لتستمر بخصم ${x.discount_pct}% على كل الخدمات.`, 'تذكير', 'sm') : ''}<button class="btn sm primary" onclick="renewMember(${x.id})">${ic('check')}تجديد</button></div></td></tr>`), 'لا يوجد أعضاء بعد', 'users')}</div>`;
}
window.planForm = (id) => {
  const p = id ? state.cache.mplans.find((x) => x.id === id) : { months: 1, discount_pct: 10, color: '#0e7c86', active: 1 };
  const v = (k) => esc(p[k] ?? '');
  modal(`<h2>${id ? 'تعديل العضوية' : 'نوع عضوية جديد'}</h2><form id="mpf"><div class="grid g2" style="gap:10px">
    <div class="field"><label>الاسم</label><input name="name" value="${v('name')}" required placeholder="عضوية البشرة الشهرية"></div>
    <div class="field"><label>اللون</label><input name="color" type="color" value="${v('color') || '#0e7c86'}"></div>
    <div class="field"><label>الرسوم (ر.س)</label><input name="fee" type="number" min="0" step="0.01" value="${v('fee')}" required></div>
    <div class="field"><label>المدة</label><select name="months">${[[1, 'شهر'], [3, '3 أشهر'], [6, '6 أشهر'], [12, 'سنة']].map((o) => `<option value="${o[0]}" ${Number(p.months) === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select></div>
    <div class="field"><label>خصم على الخدمات %</label><input name="discount_pct" type="number" min="0" max="100" step="1" value="${v('discount_pct')}"></div>
    ${id ? `<label class="check" style="align-self:end"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}>متاحة للاشتراك</label>` : '<div></div>'}</div>
    <div class="field"><label>المزايا (سطر لكل ميزة)</label><textarea name="perks" rows="3" placeholder="جلسة تنظيف بشرة مجانية كل شهر&#10;أولوية في الحجز">${v('perks')}</textarea></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#mpf').onsubmit = async (e) => { e.preventDefault(); const d = formData(e.target); if (id) d.active = e.target.active.checked; try { await api('/membership-plans' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: d }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};
window.renewMember = (id, after) => {
  modal(`<h2>تجديد العضوية</h2><form id="rnf"><p class="small muted">تصدر فاتورة برسوم العضوية وتمتد المدة من تاريخ انتهائها.</p>
    <div class="field"><label>طريقة الدفع</label><select name="pay_method">${pmOpts(true)}</select></div><label class="check"><input type="checkbox" name="paid" checked>تم التحصيل الآن</label>
    <div class="modal-foot"><button class="btn primary">تجديد وإصدار الفاتورة</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#rnf').onsubmit = async (e) => { e.preventDefault(); try { const r = await api(`/memberships/${id}/renew`, { body: { pay_method: e.target.pay_method.value, paid: e.target.paid.checked } }); closeModal(); toast(`تم التجديد حتى ${fmtDate(r.ends_on)}${r.invoice ? '، فاتورة ' + r.invoice.invoice_no : ''}`); after ? after() : route(); } catch (err) { fail(err); } };
};

async function giftsView() {
  const d = await api('/gift-cards');
  state.cache.gifts = d.list;
  return `<div class="grid g3 mb">${kpi('heart', 'violet', 'مبيعات هذا الشهر', money(d.sold_month, 0), 'كروت هدايا')}${kpi('wallet', 'amber', 'كروت لم تُستخدم بعد', money(d.open, 0), 'التزام على العيادة')}${kpi('check', 'green', 'استُخدمت', money(d.redeemed, 0), 'تحولت لمحافظ المرضى')}</div>
    <div class="card flush">${tbl(['الكرت', 'من / إلى', 'القيمة', 'الحالة', ''], d.list.map((g) => `<tr><td><b class="num" dir="ltr">${esc(g.code)}</b><div class="xs muted">${fmtDate(g.sold_at)} · ${esc(g.sold_by_name || '')}</div></td>
      <td data-l="من / إلى">${esc(g.buyer_name || '')}${g.recipient_name ? ` ${ic('left')} <b>${esc(g.recipient_name)}</b>` : ''}${g.message ? `<div class="xs muted clamp2">${esc(g.message)}</div>` : ''}</td>
      <td data-l="القيمة"><b>${money(g.amount)}</b></td><td data-l="الحالة">${badge(GIFT_ST, g.status)}${g.redeemed_name ? `<div class="xs muted">${esc(g.redeemed_name)}</div>` : g.expires_on ? `<div class="xs muted">حتى ${fmtDate(g.expires_on)}</div>` : ''}</td>
      <td><div class="row nowrap" style="gap:6px;justify-content:flex-end"><button class="btn sm" onclick="giftPdf(${g.id}, this)">${ic('download')}PDF</button>${g.status === 'active' && g.recipient_phone ? waBtn(g.recipient_phone, giftText(g), 'إرسال', 'sm') : ''}${g.status === 'active' && can('admin') ? `<button class="btn sm ghost" style="color:var(--red)" onclick="giftCancel(${g.id})">إلغاء</button>` : ''}</div></td></tr>`), 'لم يُبع أي كرت هدية بعد', 'heart')}</div>`;
}
const giftText = (g) => `${g.recipient_name ? 'مرحباً ' + firstOf(g.recipient_name) + '، ' : ''}وصلتك هدية من ${g.buyer_name || 'شخص يحبك'}: رصيد ${fmtNum(g.amount, 0)} ر.س في ${state.clinic.name}.${g.message ? '\n«' + g.message + '»' : ''}\nرقم الكرت: ${g.code}\nصالح حتى ${fmtDate(g.expires_on)}. احجز موعدك وقدّم الرقم عند الاستقبال.`;
window.giftForm = () => {
  modal(`<h2>بيع كرت هدية</h2><form id="gff"><div class="grid g2" style="gap:10px">
    <div class="field"><label>القيمة (ر.س)</label><input name="amount" type="number" min="10" step="1" value="500" required></div><div class="field"><label>طريقة الدفع</label><select name="pay_method">${pmOpts(false)}</select></div>
    <div class="field"><label>اسم المشتري</label><input name="buyer_name"></div><div class="field"><label>جوال المشتري</label><input name="buyer_phone" dir="ltr" placeholder="05xxxxxxxx"></div>
    <div class="field"><label>اسم المُهدى إليه</label><input name="recipient_name"></div><div class="field"><label>جوال المُهدى إليه</label><input name="recipient_phone" dir="ltr" placeholder="05xxxxxxxx"></div></div>
    <div class="field"><label>رسالة على الكرت</label><input name="message" maxlength="300" placeholder="كل عام وأنتِ بخير"></div>
    <div class="row" style="gap:6px;flex-wrap:wrap">${[200, 500, 1000, 2000].map((v) => `<button type="button" class="btn sm ghost" data-amt="${v}"><span class="num">${v}</span></button>`).join('')}</div>
    <div class="xs muted mt">الكرت صالح سنة. يتحول لرصيد في محفظة من يستخدمه، ولا تصدر فاتورة ضريبية إلا عند استخدامه في خدمة.</div>
    <div class="modal-foot"><button class="btn primary">بيع وإصدار الكرت</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $$('[data-amt]').forEach((b) => (b.onclick = () => ($('#gff').amount.value = b.dataset.amt)));
  $('#gff').onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/gift-cards', { body: formData(e.target) }); closeModal(); toast('تم إصدار الكرت ' + r.code); state.loyTab = 'gifts'; await route(); giftPdf(r.id); } catch (err) { fail(err); } };
};
window.giftCancel = async (id) => { if (!confirm('إلغاء هذا الكرت؟ لن يمكن استخدامه بعد ذلك.')) return; try { await api(`/gift-cards/${id}/cancel`, { body: {} }); toast('تم الإلغاء'); route(); } catch (e) { fail(e); } };
window.giftPdf = async (id, btn) => {
  const g = (state.cache.gifts || []).find((x) => x.id === id); if (!g) return;
  const c = state.clinic;
  const color = /^#[0-9a-f]{6}$/i.test(c.doc_color || '') ? c.doc_color : '#0e7c86';
  const html = `<div dir="rtl" data-noi18n style="width:794px;padding:60px;background:#fff;font-family:'IBM Plex Sans Arabic',sans-serif">
    <div style="border-radius:28px;padding:44px;color:#fff;background:linear-gradient(135deg,${color},#0f172a);min-height:360px;position:relative;overflow:hidden">
      <div style="position:absolute;left:-80px;top:-80px;width:280px;height:280px;border-radius:50%;background:rgba(255,255,255,.08)"></div>
      <div style="display:flex;justify-content:space-between;align-items:center"><div style="font-size:22px;font-weight:700">${esc(c.name)}</div>${c.logo ? `<img src="${esc(c.logo)}" style="width:64px;height:64px;object-fit:contain;background:#fff;border-radius:14px;padding:6px">` : ''}</div>
      <div style="font-size:18px;opacity:.85;margin-top:40px">كرت هدية</div>
      <div style="font-size:64px;font-weight:700;line-height:1.1">${fmtNum(g.amount, 0)} <span style="font-size:28px">ر.س</span></div>
      ${g.recipient_name ? `<div style="font-size:20px;margin-top:14px">إلى: <b>${esc(g.recipient_name)}</b>${g.buyer_name ? ` · من: ${esc(g.buyer_name)}` : ''}</div>` : ''}
      ${g.message ? `<div style="font-size:18px;margin-top:10px;opacity:.9">«${esc(g.message)}»</div>` : ''}
      <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:36px"><div><div style="font-size:13px;opacity:.7">رقم الكرت</div><div style="font-size:26px;font-weight:700;letter-spacing:2px;direction:ltr">${esc(g.code)}</div></div>
        <div style="font-size:14px;opacity:.8">صالح حتى ${esc(fmtDate(g.expires_on))}</div></div></div>
    <div style="font-size:14px;color:#475569;margin-top:24px;line-height:1.9">قدّم رقم الكرت عند الاستقبال ليُضاف المبلغ إلى رصيدك في العيادة، واستخدمه في أي خدمة. ${c.phone ? `للحجز: <span dir="ltr">${esc(c.phone)}</span>` : ''}</div></div>`;
  downloadPdf(html, `gift-${g.code}.pdf`, btn);
};

async function installmentsView() {
  const d = await api('/installments');
  const today = todayStr();
  const rows = d.list.map((x) => { const late = x.due_on < today; const left = x.amount - x.paid_amount;
    return `<tr><td>${who(x.patient_name, `ملف <span class="num">${x.file_no}</span>`)}</td><td data-l="الفاتورة"><a href="#/invoice/${x.invoice_id}" class="num">${esc(x.invoice_no)}</a><div class="xs muted">دفعة <span class="num">${x.n}</span> من <span class="num">${x.count}</span></div></td>
      <td data-l="الموعد"><span style="color:${late ? 'var(--red)' : 'inherit'}">${fmtDate(x.due_on)}</span>${late ? `<div class="xs" style="color:var(--red)">متأخرة <span class="num">${daysSince(x.due_on)}</span> يوم</div>` : ''}</td><td data-l="المبلغ"><b>${money(left)}</b></td>
      <td><div class="row nowrap" style="gap:6px;justify-content:flex-end">${x.phone ? waBtn(x.phone, instText(x, left), 'تذكير', 'sm') : ''}<button class="btn sm primary" onclick="payInstallment(${x.id}, ${left}, ${x.patient_id})">${ic('cash')}تحصيل</button></div></td></tr>`; });
  return `<div class="grid g4 mb">${kpi('alert', d.overdue_n ? 'red' : 'green', 'متأخرات', money(d.overdue, 0), `<span class="num">${d.overdue_n}</span> دفعة فات موعدها`)}${kpi('clock', 'amber', 'مستحق هذا الأسبوع', money(d.week, 0), 'خلال 7 أيام')}
      ${kpi('wallet', 'brand', 'إجمالي المتبقي', money(d.open, 0), `في <span class="num">${d.plans_active}</span> خطة دفعات`)}${kpi('check', 'green', 'حُصّل هذا الشهر', money(d.collected_month, 0), 'من الأقساط')}</div>
    <div class="card flush"><div class="card-h" style="padding:16px 18px 6px"><h2>الدفعات القادمة والمتأخرة</h2><span class="xs muted">لإنشاء خطة دفعات افتح الفاتورة واضغط "تقسيط المتبقي"</span></div>
      ${tbl(['المريض', 'الفاتورة', 'الموعد', 'المبلغ', ''], rows, 'لا توجد أقساط مفتوحة', 'clock')}</div>`;
}
const daysSince = (d) => Math.max(0, Math.round((new Date(todayStr() + 'T00:00:00') - new Date(d + 'T00:00:00')) / 86400000));
const instText = (x, left) => `مرحباً ${firstOf(x.patient_name)}، تذكير من ${state.clinic.name}: الدفعة رقم ${x.n} من خطة الدفع على الفاتورة ${x.invoice_no} بمبلغ ${fmtNum(left)} ر.س ${x.due_on < todayStr() ? 'كان موعدها' : 'موعدها'} ${fmtDate(x.due_on)}. يمكنك السداد في العيادة. شكراً لك.`;
window.payInstallment = async (id, amount, pid) => {
  let bal = 0; try { bal = (await api('/wallet/' + pid)).balance; } catch {}
  modal(`<h2>تحصيل دفعة ${money(amount)}</h2><form id="ipf"><div class="field"><label>طريقة الدفع</label><select name="pay_method">${pmOpts(bal >= amount)}</select></div>${bal > 0 ? `<div class="xs muted mb">رصيد محفظة المريض ${money(bal)}</div>` : ''}
    <div class="modal-foot"><button class="btn primary">تأكيد التحصيل</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#ipf').onsubmit = async (e) => { e.preventDefault(); try { await api(`/installments/${id}/pay`, { body: { pay_method: e.target.pay_method.value } }); closeModal(); toast('تم تحصيل الدفعة'); route(); } catch (err) { fail(err); } };
};
window.installmentForm = (invoiceId, due) => {
  modal(`<h2>تقسيط المتبقي ${money(due)}</h2><form id="itf"><div class="grid g3" style="gap:10px">
    <div class="field"><label>عدد الدفعات</label><select name="count">${[2, 3, 4, 5, 6, 8, 10, 12].map((n) => `<option ${n === 3 ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="field"><label>كل</label><select name="every">${Object.entries(EVERY).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
    <div class="field"><label>أول دفعة</label><input type="date" name="first_due" value="${addDays(todayStr(), 30)}" required></div></div>
    <div class="card" id="itPrev" style="background:var(--surface-2);box-shadow:none"></div>
    <div class="xs muted mt">تقسيط من العيادة نفسها بدون فوائد. تظهر الدفعات في صفحة الأقساط مع تذكير واتساب، وفي رابط المريض.</div>
    <div class="modal-foot"><button class="btn primary">إنشاء خطة الدفعات</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  const f = $('#itf');
  const prev = () => { const n = Number(f.count.value), base = Math.floor((due / n) * 100) / 100; const dates = []; for (let i = 0; i < n; i++) dates.push(f.every.value === 'month' ? addMonthsStr(f.first_due.value, i) : addDays(f.first_due.value, i * (f.every.value === 'week' ? 7 : 14)));
    $('#itPrev').innerHTML = `<div class="grid g4" style="gap:8px">${dates.map((d, i) => `<div><div class="xs muted">دفعة <span class="num">${i + 1}</span> · ${fmtShort(d)}</div><b>${money(i === n - 1 ? due - base * (n - 1) : base)}</b></div>`).join('')}</div>`; };
  f.oninput = prev; f.onchange = prev; prev();
  f.onsubmit = async (e) => { e.preventDefault(); try { await api(`/invoices/${invoiceId}/installments`, { body: formData(f) }); closeModal(); toast('تم إنشاء خطة الدفعات'); route(); } catch (err) { fail(err); } };
};
const addMonthsStr = (date, n) => { const [y, m, d] = date.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(d, last)); return t.toISOString().slice(0, 10); };
// Shown under the invoice: the plan's payments and what is left.
window.invoicePlusHtml = async (i) => {
  if (i.doc_type === 'credit') return '';
  const plans = await api(`/invoices/${i.id}/installments`).catch(() => []);
  const p = plans.find((x) => x.status === 'active') || plans[0];
  if (!p) return '';
  return `<div class="card mb no-print"><div class="card-h"><h2>خطة الدفعات</h2><span class="badge ${p.status === 'active' ? 'b-info' : p.status === 'done' ? 'b-ok' : 'b-bad'}">${{ active: 'جارية', done: 'مكتملة', cancelled: 'ملغاة' }[p.status]}</span></div>
    <div class="grid g4" style="gap:10px">${p.items.map((x) => { const paid = x.paid_amount >= x.amount - 0.005; const late = !paid && x.due_on < todayStr();
      return `<div class="card" style="box-shadow:none;padding:12px;border-color:${paid ? 'var(--green)' : late ? 'var(--red)' : 'var(--line)'}"><div class="xs muted">دفعة <span class="num">${x.n}</span> · ${fmtShort(x.due_on)}</div><b>${money(x.amount)}</b>
        <div class="xs" style="color:${paid ? 'var(--green)' : late ? 'var(--red)' : 'var(--muted)'}">${paid ? `دُفعت ${fmtShort(x.paid_at)}` : late ? 'فات موعدها' : 'لم تُدفع'}</div>
        ${!paid && p.status === 'active' && can('admin', 'reception', 'accountant') ? `<button class="btn sm soft mt" onclick="payInstallment(${x.id}, ${x.amount - x.paid_amount}, ${p.patient_id})">تحصيل</button>` : ''}</div>`; }).join('')}</div>
    ${p.status === 'active' && can('admin') ? `<button class="btn sm ghost mt" style="color:var(--red)" onclick="cancelPlan(${p.id})">إلغاء الخطة</button>` : ''}</div>`;
};
window.cancelPlan = async (id) => { if (!confirm('إلغاء خطة الدفعات؟ يبقى المتبقي على الفاتورة.')) return; try { await api(`/installment-plans/${id}/cancel`, { body: {} }); toast('تم الإلغاء'); route(); } catch (e) { fail(e); } };

async function reviewsView() {
  const d = await api('/reviews');
  state.cache.reviews = d;
  const m = d.month;
  const open = d.complaints.filter((c) => c.complaint_status === 'open');
  return `<div class="grid g4 mb">${kpi('star', 'amber', 'متوسط التقييم هذا الشهر', m.n ? `<span class="num">★ ${m.avg}</span>` : '—', `من <span class="num">${m.n || 0}</span> تقييم`)}
      ${kpi('heart', 'green', 'مرضى راضين', `<span class="num">${m.happy || 0}</span>`, `ضغط منهم على جوجل <span class="num">${m.google || 0}</span>`)}
      ${kpi('alert', open.length ? 'red' : 'green', 'شكاوى مفتوحة', `<span class="num">${open.length}</span>`, 'تقييم 3 نجوم أو أقل')}${kpi('wa', 'blue', 'طلبات تقييم أُرسلت', `<span class="num">${m.sent || 0}</span>`, 'هذا الشهر')}</div>
    <div class="grid g21">
      <div>
        <div class="card flush mb"><div class="card-h" style="padding:16px 18px 6px"><h2>الشكاوى</h2></div>
          ${d.complaints.length ? `<div class="list" style="padding:0 18px 12px">${d.complaints.map((c) => `<div class="item" style="align-items:flex-start"><div class="chip-ic ${c.complaint_status === 'open' ? 'c-red' : 'c-green'}" style="width:36px;height:36px">${ic(c.complaint_status === 'open' ? 'alert' : 'check')}</div>
            <div class="grow"><b>${esc(c.patient_name)}</b> <span style="color:#d97706">${'★'.repeat(c.rating)}</span><span style="color:var(--line)">${'★'.repeat(5 - c.rating)}</span>
              <div class="small">${esc(c.rating_comment || 'بدون تعليق')}</div><div class="xs muted">${fmtDate(c.start_at)} · ${esc(c.doctor_name)}</div>
              ${c.complaint_note ? `<div class="note brand xs mt">${ic('check')}<div>${esc(c.complaint_note)}</div></div>` : ''}</div>
            ${c.complaint_status === 'open' ? `<div class="row nowrap" style="gap:6px">${c.phone ? waBtn(c.phone, `مرحباً ${firstOf(c.patient_name)}، معك إدارة ${state.clinic.name}. وصلتنا ملاحظتك على زيارتك ونعتذر عن أي إزعاج. نود سماعك ومعالجة الأمر، متى يناسبك الاتصال؟`, '', 'sm') : ''}${can('admin') ? `<button class="btn sm primary" onclick="closeComplaint(${c.id})">إغلاق</button>` : ''}</div>` : ''}</div>`).join('')}</div>` : emptyBox('لا توجد شكاوى. التقييم المنخفض يتحول هنا تلقائياً.', 'heart')}</div>
        <div class="card flush"><div class="card-h" style="padding:16px 18px 6px"><h2>زيارات آخر أسبوع بدون تقييم</h2></div>
          ${tbl(['المريض', 'الزيارة', ''], d.pending.map((a) => `<tr><td>${who(a.patient_name, esc(a.doctor_name))}</td><td data-l="الزيارة">${fmtDate(a.start_at)}${a.review_sent_at ? `<div class="xs muted">أُرسل الطلب ${fmtShort(a.review_sent_at)}</div>` : ''}</td>
            <td><div class="row nowrap" style="justify-content:flex-end">${a.phone ? `<a class="btn sm ${a.review_sent_at ? 'ghost' : 'wa'}" target="_blank" rel="noopener" href="${waLink(a.phone, `شكراً لزيارتك ${state.clinic.name}. رأيك يهمنا، قيّم زيارتك في أقل من دقيقة: ${pubLink('/rate/' + a.rate_token)}`)}" onclick="reviewSent(${a.id})">${ic('wa')}${a.review_sent_at ? 'إعادة الإرسال' : 'طلب تقييم'}</a>` : ''}</div></td></tr>`), 'كل الزيارات الأخيرة تم تقييمها', 'star')}</div>
      </div>
      <div class="card"><div class="card-h"><h2>كيف يعمل</h2></div>
        <ol class="small" style="padding-inline-start:18px;line-height:2"><li>بعد الزيارة يصل المريض رابط تقييم من 5 نجوم.</li><li>من يعطي 4 أو 5 نجوم يظهر له زر "قيّمنا على جوجل".</li><li>من يعطي 3 أو أقل لا يُحوّل لجوجل، وتصل شكواه للمدير هنا وفي التنبيهات.</li></ol>
        ${can('admin') ? `<form id="grf" class="mt"><div class="field"><label>رابط التقييم في جوجل</label><input name="google_review_url" dir="ltr" value="${esc(d.google_review_url || '')}" placeholder="https://g.page/r/.../review"></div>
          <div class="xs muted mb">من Google Business Profile: اطلب تقييمات ثم انسخ الرابط.</div><button class="btn primary">حفظ</button></form>` : ''}</div>
    </div>`;
}
function bindReviewSettings() { const f = $('#grf'); if (f) f.onsubmit = async (e) => { e.preventDefault(); try { await api('/reviews/settings', { method: 'PUT', body: formData(f) }); toast('تم الحفظ'); } catch (err) { fail(err); } }; }
window.reviewSent = (id) => { api(`/reviews/${id}/sent`, { body: {} }).then(() => setTimeout(route, 400)).catch(() => {}); };
window.closeComplaint = (id) => {
  modal(`<h2>إغلاق الشكوى</h2><form id="ccf"><div class="field"><label>ما الذي تم مع المريض؟</label><textarea name="note" rows="3" required placeholder="اتصلنا بالمريض واعتذرنا، وحجزنا له جلسة متابعة مجانية"></textarea></div>
    <div class="modal-foot"><button class="btn primary">إغلاق الشكوى</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#ccf').onsubmit = async (e) => { e.preventDefault(); try { await api(`/reviews/${id}/close`, { body: formData(e.target) }); closeModal(); toast('تم إغلاق الشكوى'); route(); } catch (err) { fail(err); } };
};

/* ================= patient tab: wallet, points, membership, portal ================= */
async function walletTab(p) {
  const d = await api('/wallet/' + p.id);
  state.cache.walletOf = { pid: p.id, ...d };
  const m = d.membership, L = d.loyalty;
  const canMoney = can('admin', 'reception', 'accountant');
  const portal = d.portal.url ? pubLink(d.portal.url) : null;
  return `<div class="grid g3 mb">
      <div class="card" style="background:linear-gradient(135deg,var(--brand),#0f172a);color:#fff"><div class="xs" style="opacity:.8">رصيد المحفظة</div><div style="font-size:28px;font-weight:700;margin:4px 0">${money(d.balance)}</div>
        ${canMoney ? `<div class="row" style="gap:6px;margin-top:10px"><button class="btn sm" onclick="topupForm(${p.id})">${ic('plus')}شحن رصيد</button><button class="btn sm" onclick="redeemGift(${p.id})">${ic('heart')}كرت هدية</button>${can('admin') ? `<button class="btn sm ghost" style="color:#fff" onclick="adjustForm(${p.id})">تسوية</button>` : ''}</div>` : ''}</div>
      <div class="card"><div class="xs muted">نقاط الولاء</div><div style="font-size:28px;font-weight:700;margin:4px 0;color:#d97706"><span class="num">${fmtNum(L.points, 0)}</span> <span class="small muted">نقطة</span></div>
        <div class="xs muted">قيمتها ${money(L.points_value)}${L.on ? ` · الاستبدال من <span class="num">${L.min}</span> نقطة` : ' · البرنامج متوقف'}</div>
        ${canMoney && L.on && L.points >= L.min ? `<button class="btn sm soft mt" onclick="redeemPoints(${p.id}, ${L.points}, ${L.points_value})">${ic('star')}تحويل النقاط لرصيد</button>` : ''}</div>
      <div class="card" style="${m ? `border-top:4px solid ${esc(m.color || 'var(--brand)')}` : ''}"><div class="xs muted">العضوية</div>
        ${m ? `<div style="font-size:18px;font-weight:700;margin:4px 0">${esc(m.plan_name)}</div><div class="xs">خصم <b class="num">${m.discount_pct}%</b> · حتى ${fmtDate(m.ends_on)}</div>
          ${canMoney ? `<div class="row" style="gap:6px;margin-top:10px"><button class="btn sm primary" onclick="renewMember(${m.id}, () => patientTab('wallet', state.curPatient))">تجديد</button><button class="btn sm ghost" onclick="cancelMember(${m.id})">إلغاء</button></div>` : ''}`
          : `<div class="small muted" style="margin:6px 0">لا توجد عضوية سارية</div>${canMoney ? `<button class="btn sm primary" onclick="joinForm(${p.id})">${ic('star')}اشتراك في عضوية</button>` : ''}`}</div></div>
    <div class="grid g21">
      <div class="card flush"><div class="card-h" style="padding:16px 18px 6px"><h2>حركات المحفظة</h2></div>
        ${tbl(['الحركة', 'التاريخ', 'المبلغ'], d.moves.map((w) => `<tr><td>${badge(WALLET_KIND, w.kind)} ${w.invoice_no ? `<a class="num xs" href="#/invoice/${w.invoice_id}">${esc(w.invoice_no)}</a>` : ''}${w.gift_code ? `<span class="num xs" dir="ltr">${esc(w.gift_code)}</span>` : ''}<div class="xs muted">${esc(w.pay_method || '')}${w.kind === 'adjust' && w.note ? esc(w.note) : ''}${w.user_name ? ' · ' + esc(w.user_name) : ''}</div></td>
          <td data-l="التاريخ" class="small">${fmtDate(w.created_at)}</td><td data-l="المبلغ"><b style="color:${w.amount < 0 ? 'var(--red)' : 'var(--green)'}" dir="ltr">${w.amount > 0 ? '+' : ''}${fmtNum(w.amount)}</b></td></tr>`), 'لا توجد حركات بعد', 'wallet')}
        ${d.points.length ? `<div class="card-h" style="padding:14px 18px 6px"><h2 style="font-size:15px">النقاط</h2></div><div class="list" style="padding:0 18px 12px">${d.points.slice(0, 8).map((x) => `<div class="item"><div class="grow small">${{ earn: 'نقاط من فاتورة', redeem: 'استبدال', reverse: 'إلغاء فاتورة', adjust: 'تسوية' }[x.kind] || ''} ${x.invoice_no ? `<span class="num xs">${esc(x.invoice_no)}</span>` : ''}<div class="xs muted">${fmtDate(x.created_at)}</div></div><b class="num" dir="ltr" style="color:${x.points < 0 ? 'var(--red)' : '#d97706'}">${x.points > 0 ? '+' : ''}${x.points}</b></div>`).join('')}</div>` : ''}</div>
      <div>
        <div class="card mb"><div class="card-h"><h2>رابط المريض</h2></div>
          <p class="xs muted">صفحة خاصة يرى فيها المريض مواعيده ووصفاته وفواتيره ورصيده وباقاته. تُفتح بآخر 4 أرقام من جواله.</p>
          ${portal ? `<div class="row" style="gap:6px;flex-wrap:wrap">${waBtn(p.phone, `مرحباً ${firstOf(p.name)}، هذا رابط ملفك في ${state.clinic.name}: مواعيدك ووصفاتك وفواتيرك في مكان واحد.\n${portal}\nيُفتح بآخر 4 أرقام من جوالك.`, 'إرسال', 'sm')}<button class="btn sm" onclick="copyText('${esc(portal)}')">${ic('link')}نسخ</button><a class="btn sm ghost" target="_blank" rel="noopener" href="${esc(portal)}">فتح</a>${can('admin') ? `<button class="btn sm ghost" onclick="makePortal(${p.id}, true)">رابط جديد</button>` : ''}</div>`
            : `<button class="btn sm primary" onclick="makePortal(${p.id})">${ic('link')}إنشاء رابط المريض</button>`}</div>
        ${d.plans.length ? `<div class="card"><div class="card-h"><h2>خطط الدفعات</h2></div><div class="list">${d.plans.map((pl) => { const left = pl.items.reduce((s, x) => s + x.amount - x.paid_amount, 0); const next = pl.items.find((x) => x.paid_amount < x.amount - 0.005);
          return `<a class="item" href="#/invoice/${pl.invoice_id}" style="color:inherit"><div class="grow"><b class="num">${esc(pl.invoice_no)}</b><div class="xs muted"><span class="num">${pl.count}</span> دفعات ${EVERY[pl.every] || ''}${next && pl.status === 'active' ? ` · القادمة ${fmtShort(next.due_on)}` : ''}</div></div><div style="text-align:end"><b>${money(left)}</b><div class="xs muted">${{ active: 'متبقي', done: 'مكتملة', cancelled: 'ملغاة' }[pl.status]}</div></div></a>`; }).join('')}</div></div>` : ''}
      </div></div>`;
}
window.growthTabs = Object.assign(window.growthTabs || {}, { wallet: walletTab });
const reWallet = () => patientTab('wallet', state.curPatient);
window.copyText = async (t) => { try { await navigator.clipboard.writeText(t); toast('تم النسخ'); } catch { prompt('انسخ الرابط', t); } };
window.makePortal = async (pid, renew) => { if (renew && !confirm('إنشاء رابط جديد؟ الرابط القديم يتوقف عن العمل.')) return; try { await api(`/patients/${pid}/portal`, { body: { renew: !!renew } }); toast('تم إنشاء الرابط'); reWallet(); } catch (e) { fail(e); } };
window.topupForm = (pid) => {
  modal(`<h2>شحن رصيد المحفظة</h2><form id="tpf"><div class="grid g2" style="gap:10px"><div class="field"><label>المبلغ (ر.س)</label><input name="amount" type="number" min="1" step="0.01" required></div>
    <div class="field"><label>طريقة الدفع</label><select name="pay_method">${pmOpts(false)}</select></div></div>
    <div class="row" style="gap:6px;flex-wrap:wrap">${[200, 500, 1000, 3000].map((v) => `<button type="button" class="btn sm ghost" data-amt="${v}"><span class="num">${v}</span></button>`).join('')}</div>
    <div class="field mt"><label>ملاحظة</label><input name="note" placeholder="دفعة مقدمة لجلسات الليزر"></div>
    <div class="modal-foot"><button class="btn primary">شحن</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $$('[data-amt]').forEach((b) => (b.onclick = () => ($('#tpf').amount.value = b.dataset.amt)));
  $('#tpf').onsubmit = async (e) => { e.preventDefault(); try { const r = await api(`/wallet/${pid}/topup`, { body: formData(e.target) }); closeModal(); toast(`تم الشحن، الرصيد ${fmtNum(r.balance)} ر.س`); reWallet(); } catch (err) { fail(err); } };
};
window.adjustForm = (pid) => {
  modal(`<h2>تسوية رصيد</h2><form id="adf"><div class="field"><label>المبلغ (موجب للإضافة، سالب للخصم)</label><input name="amount" type="number" step="0.01" required></div>
    <div class="field"><label>السبب</label><input name="note" required placeholder="تعويض عن تأخير الموعد"></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#adf').onsubmit = async (e) => { e.preventDefault(); try { await api(`/wallet/${pid}/adjust`, { body: formData(e.target) }); closeModal(); toast('تم الحفظ'); reWallet(); } catch (err) { fail(err); } };
};
window.redeemPoints = async (pid, pts, value) => { if (!confirm(`تحويل ${pts} نقطة إلى رصيد ${fmtNum(value)} ر.س في المحفظة؟`)) return; try { const r = await api(`/wallet/${pid}/redeem-points`, { body: {} }); toast(`أُضيف ${fmtNum(r.value)} ر.س للمحفظة`); reWallet(); } catch (e) { fail(e); } };
window.redeemGift = (pid) => {
  modal(`<h2>استخدام كرت هدية</h2><form id="rgf"><div class="field"><label>رقم الكرت</label><input name="code" dir="ltr" required placeholder="GC-XXXX-XXXX" style="text-transform:uppercase;letter-spacing:2px"></div>
    <div class="xs muted">قيمة الكرت كاملة تُضاف لرصيد المريض.</div>
    <div class="modal-foot"><button class="btn primary">إضافة للرصيد</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#rgf').onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/gift-cards/redeem', { body: { patient_id: pid, code: e.target.code.value } }); closeModal(); toast(`أُضيف ${fmtNum(r.amount)} ر.س للمحفظة`); reWallet(); } catch (err) { fail(err); } };
};
window.joinForm = async (pid) => {
  const plans = (await api('/membership-plans')).filter((x) => x.active);
  if (!plans.length) return toast('أضف نوع عضوية من صفحة الولاء والعضويات أولاً', true);
  modal(`<h2>اشتراك في عضوية</h2><form id="jnf"><div class="doc-kinds mb">${plans.map((x, n) => `<label class="card" style="box-shadow:none;cursor:pointer;border-top:4px solid ${esc(x.color || 'var(--brand)')}"><input type="radio" name="plan_id" value="${x.id}" ${n ? '' : 'checked'}> <b>${esc(x.name)}</b>
      <div class="small">${money(x.fee, 0)} / ${x.months === 1 ? 'شهر' : `<span class="num">${x.months}</span> أشهر`}</div><div class="xs muted">خصم <span class="num">${x.discount_pct}%</span></div></label>`).join('')}</div>
    <div class="grid g2" style="gap:10px"><div class="field"><label>طريقة الدفع</label><select name="pay_method">${pmOpts(true)}</select></div><div class="field"><label>تبدأ من</label><input type="date" name="starts_on" value="${todayStr()}"></div></div>
    <label class="check"><input type="checkbox" name="paid" checked>تم تحصيل الرسوم الآن</label>
    <div class="modal-foot"><button class="btn primary">اشتراك وإصدار الفاتورة</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`, true);
  $('#jnf').onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { const r = await api('/memberships', { body: { patient_id: pid, plan_id: f.querySelector('[name=plan_id]:checked').value, pay_method: f.pay_method.value, starts_on: f.starts_on.value, paid: f.paid.checked } }); closeModal(); toast('تم الاشتراك' + (r.invoice ? '، فاتورة ' + r.invoice.invoice_no : '')); reWallet(); } catch (err) { fail(err); } };
};
window.cancelMember = async (id) => { if (!confirm('إلغاء العضوية؟ لا يُرد المبلغ تلقائياً.')) return; try { await api(`/memberships/${id}/cancel`, { body: {} }); toast('تم الإلغاء'); reWallet(); } catch (e) { fail(e); } };

/* ---------- invoice form helpers: membership discount and paying from the wallet ---------- */
// Adds a membership line and the wallet option to the new invoice form. Returns the discount the preview should add.
window.invoicePlusBox = async (patient, box, f, onChange) => {
  let d = null; try { d = await api('/wallet/' + patient.id); } catch { return; }
  const m = d.membership;
  if (d.balance > 0 && f.pay_method && ![...f.pay_method.options].some((o) => o.value === WALLET_PM)) f.pay_method.insertAdjacentHTML('beforeend', `<option value="${WALLET_PM}">${WALLET_PM} (${fmtNum(d.balance)} ر.س)</option>`);
  box.innerHTML = m ? `<label class="check mb" style="background:var(--surface-2);padding:10px 12px;border-radius:12px"><input type="checkbox" id="useMember" checked>خصم العضوية "${esc(m.plan_name)}" <b class="num">${m.discount_pct}%</b></label>` : '';
  box.pct = m ? m.discount_pct : 0;
  box.balance = d.balance;
  box.read = (items) => (m && $('#useMember')?.checked ? Math.round(items.reduce((s, it) => s + (Number(it.qty) || 1) * (Number(it.unit_price) || 0), 0) * m.discount_pct) / 100 : 0);
  box.use = () => !!(m && $('#useMember')?.checked);
  if (m) $('#useMember').onchange = onChange;
  onChange();
};
window.walletPayOption = async (pid, sel, amount) => {
  try { const d = await api('/wallet/' + pid); if (d.balance >= amount - 0.005) sel.insertAdjacentHTML('beforeend', `<option value="${WALLET_PM}">${WALLET_PM} (${fmtNum(d.balance)} ر.س)</option>`); } catch {}
};

/* ================= 141 appointments at risk of a no-show ================= */
routes.risk = async (view) => {
  const days = Number(state.riskDays ?? 3);
  const d = await api('/noshow-risk?days=' + days);
  state.cache.risk = d.list;
  const lvl = state.riskLevel || 'high';
  const shown = d.list.filter((a) => lvl === 'all' || a.level === lvl || (lvl === 'high' && a.level === 'high'));
  view.innerHTML = `${pageHead('مواعيد قد يغيب عنها المريض', 'ترتيب المواعيد القادمة حسب احتمال الغياب، من سجل كل مريض وطريقة حجزه. اتصل بالأعلى أولاً.', `<a class="btn" href="#/recall">${ic('phone')}استدعاء المرضى</a>`)}
    <div class="grid g4 mb">${kpi('alert', 'red', 'احتمال عالٍ', `<span class="num">${d.high}</span>`, 'موعد')}${kpi('clock', 'amber', 'احتمال متوسط', `<span class="num">${d.medium}</span>`, 'موعد')}
      ${kpi('cal', 'brand', 'كل المواعيد القادمة', `<span class="num">${d.list.length}</span>`, `خلال <span class="num">${days || 1}</span> ${days ? 'أيام' : 'يوم'}`)}${kpi('chart', 'blue', 'نسبة الغياب آخر 3 أشهر', `<span class="num">${d.rate90}%</span>`, 'في العيادة')}</div>
    <div class="row between mb" style="flex-wrap:wrap;gap:8px"><div class="seg">${[['high', 'عالٍ'], ['medium', 'متوسط'], ['all', 'الكل']].map((t) => `<a data-rl="${t[0]}" class="${lvl === t[0] ? 'active' : ''}">${t[1]}</a>`).join('')}</div>
      <div class="seg">${[[0, 'اليوم'], [1, 'حتى بكرة'], [3, '3 أيام'], [7, 'أسبوع']].map((t) => `<a data-rd="${t[0]}" class="${days === t[0] ? 'active' : ''}">${t[1]}</a>`).join('')}</div></div>
    <div class="card flush">${tbl(['المريض', 'الموعد', 'الاحتمال', 'الأسباب', ''], shown.map((a) => `<tr><td>${who(a.patient_name, `ملف <span class="num">${a.file_no}</span> · <span dir="ltr" class="num">${esc(a.phone || '')}</span>`)}</td>
      <td data-l="الموعد">${fmtShort(a.start_at)} · <span class="num">${a.start_at.slice(11, 16)}</span><div class="xs muted">${esc(a.doctor_name)}${a.service_name ? ' · ' + esc(a.service_name) : ''}</div></td>
      <td data-l="الاحتمال"><div class="row nowrap" style="gap:8px"><div style="width:54px;height:8px;border-radius:9px;background:var(--line-2);overflow:hidden"><i style="display:block;height:100%;width:${a.score}%;background:${a.level === 'high' ? 'var(--red)' : a.level === 'medium' ? '#f59e0b' : 'var(--green)'}"></i></div><b class="num">${a.score}%</b></div>${badge(RISK, a.level)}</td>
      <td data-l="الأسباب"><div class="xs">${a.why.map(([k, n]) => (RISK_WHY[k] ? RISK_WHY[k](n) : '')).filter(Boolean).join(' · ')}</div>${a.risk_called_at ? `<div class="xs muted">اتصلنا ${fmtShort(a.risk_called_at)}</div>` : ''}</td>
      <td><div class="row nowrap" style="gap:6px;justify-content:flex-end">${a.phone ? `<a class="btn sm" href="tel:${esc(a.phone)}">${ic('phone')}</a>` + waBtn(a.phone, `مرحباً ${firstOf(a.patient_name)}، تذكير بموعدك في ${state.clinic.name} ${fmtDate(a.start_at)} الساعة ${a.start_at.slice(11, 16)} مع ${a.doctor_name}.${a.ptoken ? ' للتأكيد أو الإلغاء: ' + pubLink('/a/' + a.ptoken) : ' نرجو تأكيد الحضور بالرد على هذه الرسالة.'}`, 'تذكير', 'sm') : ''}
        <button class="btn sm primary" onclick="riskCall(${a.id})">${ic('check')}نتيجة الاتصال</button></div></td></tr>`), lvl === 'high' ? 'لا توجد مواعيد باحتمال غياب عالٍ' : 'لا توجد مواعيد', 'check')}</div>
    <div class="xs muted mt">الاحتمال تقدير من سجل المريض (غيابه السابق، هل هو جديد، متى حجز، هل أكّد) وليس حكماً نهائياً. يتحسن كلما زاد سجل العيادة.</div>`;
  $$('[data-rl]').forEach((a) => (a.onclick = () => { state.riskLevel = a.dataset.rl; route(); }));
  $$('[data-rd]').forEach((a) => (a.onclick = () => { state.riskDays = Number(a.dataset.rd); route(); }));
};
window.riskCall = (id) => {
  modal(`<h2>نتيجة الاتصال</h2><div class="grid g3" style="gap:10px">${[['confirmed', 'check', 'أكّد الحضور', 'c-green'], ['no_answer', 'phone', 'لم يرد', 'c-amber'], ['cancel', 'x', 'ألغى الموعد', 'c-red']].map((o) => `<a class="card" style="box-shadow:none;cursor:pointer;text-align:center" data-out="${o[0]}"><div class="chip-ic ${o[3]}" style="margin:0 auto 6px">${ic(o[1])}</div><b>${o[2]}</b></a>`).join('')}</div>
    <div class="xs muted mt">إلغاء الموعد يفتح الوقت لقائمة الانتظار.</div><div class="modal-foot"><button class="btn ghost" onclick="closeModal()">إغلاق</button></div>`);
  $$('[data-out]').forEach((a) => (a.onclick = async () => { try { await api(`/noshow-risk/${id}/called`, { body: { outcome: a.dataset.out } }); closeModal(); toast('تم الحفظ'); route(); } catch (e) { fail(e); } }));
};

/* ================= 134 cost and profit per procedure ================= */
routes.profit = async (view) => {
  const from = state.pfFrom || todayStr().slice(0, 8) + '01', to = state.pfTo || todayStr();
  const d = await api(`/service-profit?from=${from}&to=${to}`);
  state.cache.profit = d;
  const sold = d.list.filter((s) => s.qty).sort((a, b) => b.total_profit - a.total_profit);
  const rest = d.list.filter((s) => !s.qty && s.active);
  const mcol = (m) => (m >= 50 ? 'var(--green)' : m >= 25 ? '#d97706' : 'var(--red)');
  const row = (s) => `<tr style="cursor:pointer" onclick="costForm(${s.id})"><td><b>${esc(s.name)}</b><div class="xs muted"><span class="num">${s.duration_min}</span> دقيقة${s.resource_name ? ' · ' + esc(s.resource_name) : ''}</div></td>
    <td data-l="السعر">${money(s.price)}</td><td data-l="التكلفة"><b>${money(s.cost)}</b><div class="xs muted">مواد ${fmtNum(s.mat_cost)} · طبيب ${fmtNum(s.doc_cost)} · جهاز ${fmtNum(s.dev_cost)}${s.extra_cost ? ' · أخرى ' + fmtNum(s.extra_cost) : ''}</div></td>
    <td data-l="الربح"><b style="color:${mcol(s.margin)}">${money(s.profit)}</b><div class="xs" style="color:${mcol(s.margin)}"><span class="num">${s.margin}%</span></div></td>
    <td data-l="العدد"><span class="num">${fmtNum(s.qty, 0)}</span></td><td data-l="ربح الفترة"><b>${money(s.total_profit, 0)}</b></td></tr>`;
  view.innerHTML = `${pageHead('تكلفة كل إجراء والربح الحقيقي', `من ${fmtDate(from)} إلى ${fmtDate(to)}. التكلفة = المواد من المخزون + وقت الطبيب + وقت الجهاز`, `${rangeInputs(from, to)}<a class="btn" href="#/reports">${ic('chart')}التقارير</a>`)}
    <div class="grid g4 mb">${kpi('cash', 'green', 'إيراد الإجراءات', money(d.revenue, 0), 'قبل الضريبة')}${kpi('box', 'red', 'تكلفتها', money(d.cost, 0), 'مواد ووقت')}
      ${kpi('chart', d.profit >= 0 ? 'brand' : 'red', 'الربح الحقيقي', money(d.profit, 0), d.revenue ? `هامش <span class="num">${Math.round((d.profit / d.revenue) * 100)}%</span>` : '')}${kpi('user', 'blue', 'تكلفة دقيقة الطبيب', money(d.doctor_salary / (26 * 8 * 60), 2), d.doctor_salary ? `من متوسط راتب ${money(d.doctor_salary, 0)}` : 'أدخل الرواتب من صفحة الفريق')}</div>
    <div class="grid g2 mb"><div class="card"><div class="card-h"><h2>الأعلى ربحاً</h2></div>${hbars(sold.slice(0, 6).map((s) => ({ label: s.name, v: s.total_profit })))}</div>
      <div class="card"><div class="card-h"><h2>أقل هامش ربح</h2></div>${hbars([...d.list].filter((s) => s.active && s.price).sort((a, b) => a.margin - b.margin).slice(0, 6).map((s) => ({ label: `${s.name} (${s.margin}%)`, v: Math.max(0, s.profit), color: mcol(s.margin) })))}</div></div>
    <div class="card flush mb"><div class="card-h" style="padding:16px 18px 6px"><h2>الإجراءات المنفذة في الفترة</h2><span class="xs muted">اضغط على أي إجراء لتحديد مواده وتكلفته</span></div>${tbl(['الإجراء', 'السعر', 'التكلفة', 'الربح للمرة', 'العدد', 'ربح الفترة'], sold.map(row), 'لا توجد فواتير في هذه الفترة', 'chart')}</div>
    ${rest.length ? `<div class="card flush"><div class="card-h" style="padding:16px 18px 6px"><h2>باقي الخدمات</h2></div>${tbl(['الإجراء', 'السعر', 'التكلفة', 'الربح للمرة', 'العدد', 'ربح الفترة'], rest.map(row))}</div>` : ''}
    ${d.resources.length ? `<div class="card mt"><div class="card-h"><h2>تكلفة ساعة الأجهزة والغرف</h2></div><div class="grid g4" style="gap:10px">${d.resources.map((r) => `<div class="field"><label>${esc(r.name)}</label><input type="number" min="0" step="1" value="${r.hourly_cost || 0}" data-res="${r.id}" ${can('admin', 'accountant') ? '' : 'disabled'}></div>`).join('')}</div><div class="xs muted">قسط الجهاز الشهري والصيانة والكهرباء ÷ ساعات التشغيل.</div></div>` : ''}`;
  bindRange('pfFrom', 'pfTo');
  $$('[data-res]').forEach((i) => (i.onchange = async () => { try { await api(`/resources/${i.dataset.res}/cost`, { method: 'PUT', body: { hourly_cost: i.value } }); toast('تم الحفظ'); route(); } catch (e) { fail(e); } }));
};
window.costForm = (id) => {
  const d = state.cache.profit, s = d.list.find((x) => x.id === id);
  const line = (m = {}) => `<tr><td><select name="stock_item_id">${opts(d.stock, m.stock_item_id || '', (x) => `${x.name}${x.unit ? ' (' + x.unit + ')' : ''} · ${fmtNum(x.cost)}`, 'اختر الصنف')}</select></td><td style="width:100px"><input name="qty" type="number" min="0" step="0.01" value="${m.qty ?? 1}"></td><td style="width:44px"><button type="button" class="btn sm ghost" data-del>${ic('x')}</button></td></tr>`;
  modal(`<h2>تكلفة: ${esc(s.name)}</h2><form id="csf"><p class="xs muted">المواد المستهلكة في كل مرة يُعمل فيها الإجراء. السعر من بطاقة الصنف في المخزون.</p>
    <table class="rxt"><thead><tr><th>المادة</th><th>الكمية</th><th></th></tr></thead><tbody id="mats">${(s.materials.length ? s.materials : [{}]).map(line).join('')}</tbody></table>
    <button type="button" class="btn sm soft" id="addm" style="margin:10px 0">${ic('plus')}مادة</button>
    <div class="grid g2" style="gap:10px"><div class="field"><label>تكاليف أخرى للمرة (ر.س)</label><input name="extra_cost" type="number" min="0" step="0.01" value="${s.extra_cost || 0}"></div>
      <div class="card" style="box-shadow:none;background:var(--surface-2)"><div class="xs muted">وقت الطبيب <span class="num">${s.duration_min}</span> دقيقة = ${money(s.doc_cost)}</div><div class="xs muted">الجهاز ${esc(s.resource_name || 'لا يوجد')} = ${money(s.dev_cost)}</div></div></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`, true);
  $('#addm').onclick = () => $('#mats').insertAdjacentHTML('beforeend', line());
  $('#csf').addEventListener('click', (e) => { const b = e.target.closest('[data-del]'); if (b) b.closest('tr').remove(); });
  $('#csf').onsubmit = async (e) => { e.preventDefault(); const materials = [...$('#mats').rows].map((tr) => ({ stock_item_id: $('[name=stock_item_id]', tr).value, qty: $('[name=qty]', tr).value })).filter((m) => m.stock_item_id);
    try { await api(`/services/${id}/costs`, { method: 'PUT', body: { materials, extra_cost: e.target.extra_cost.value } }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};

/* ================= 136 team: attendance and payroll ================= */
routes.team = async (view) => {
  const tab = state.teamTab || 'attendance';
  const month = state.teamMonth || todayStr().slice(0, 7);
  const body = tab === 'attendance' ? await attendanceView(month) : await payrollView(month);
  view.innerHTML = `${pageHead('الفريق والرواتب', 'حضور الفريق وانصرافه، والراتب الشهري مع عمولة الأطباء', `<div class="row nowrap" style="gap:6px"><button class="btn sm ghost" id="pm">${ic('right')}</button><b style="min-width:120px;text-align:center">${monthName(month)}</b><button class="btn sm ghost" id="nm">${ic('left')}</button></div>`)}
    <div class="seg mb">${[['attendance', 'clock', 'الحضور والانصراف'], ['payroll', 'cash', 'الرواتب']].map((t) => `<a data-tt="${t[0]}" class="${tab === t[0] ? 'active' : ''}">${ic(t[1])}${t[2]}</a>`).join('')}</div>${body}`;
  $$('[data-tt]').forEach((a) => (a.onclick = () => { state.teamTab = a.dataset.tt; route(); }));
  $('#pm').onclick = () => { state.teamMonth = shiftMonth(month, -1); route(); };
  $('#nm').onclick = () => { state.teamMonth = shiftMonth(month, 1); route(); };
};
async function attendanceView(month) {
  const d = await api('/attendance?month=' + month);
  state.cache.att = d;
  const isNow = month === todayStr().slice(0, 7);
  return `<div class="grid g4 mb">${kpi('users', 'brand', 'حاضرين اليوم', `<span class="num">${d.present_today}</span> / <span class="num">${d.list.length}</span>`, isNow ? 'سجلوا الحضور' : '')}
      ${kpi('clock', 'amber', 'مرات التأخير', `<span class="num">${d.list.reduce((s, u) => s + u.late, 0)}</span>`, `الحضور بعد <span class="num">${d.late_after}</span>`)}
      ${kpi('cal', 'green', 'أيام حضور', `<span class="num">${d.list.reduce((s, u) => s + u.days, 0)}</span>`, 'لكل الفريق هذا الشهر')}${kpi('chart', 'blue', 'ساعات العمل', `<span class="num">${fmtNum(d.list.reduce((s, u) => s + u.hours, 0), 0)}</span>`, 'مسجلة')}</div>
    <div class="card flush">${tbl(['الموظف', 'اليوم', 'أيام الحضور', 'التأخير', 'الساعات', ''], d.list.map((u) => `<tr><td>${who(u.name, ROLES[u.role] + (u.specialty ? ' · ' + esc(u.specialty) : ''))}</td>
      <td data-l="اليوم">${u.today ? `<span class="badge ${u.today.late ? 'b-warn' : 'b-ok'}">${u.today.late ? 'تأخر' : 'حاضر'}</span> <span class="num small">${u.today.in_at}${u.today.out_at ? ' ← ' + u.today.out_at : ''}</span>` : '<span class="badge plain">لم يسجل</span>'}</td>
      <td data-l="أيام الحضور"><span class="num">${u.days}</span></td><td data-l="التأخير"><span class="num" style="color:${u.late ? '#d97706' : 'inherit'}">${u.late}</span></td><td data-l="الساعات"><span class="num">${u.hours}</span></td>
      <td><button class="btn sm ghost" onclick="attDays(${u.id})">${ic('list')}السجل</button></td></tr>`), 'لا يوجد موظفين', 'users')}</div>
    <div class="xs muted mt">كل موظف يسجل حضوره وانصرافه من قائمته (أعلى الشاشة). المدير يقدر يعدّل أي يوم.</div>`;
}
window.attDays = (uid) => {
  const d = state.cache.att, u = d.list.find((x) => x.id === uid);
  modal(`<h2>سجل ${esc(u.name)}</h2>${tbl(['اليوم', 'الحضور', 'الانصراف', ''], u.rows.map((r) => `<tr><td>${fmtDate(r.day)}</td><td><span class="num" style="color:${r.in_at > d.late_after ? '#d97706' : 'inherit'}">${r.in_at || ''}</span></td><td><span class="num">${r.out_at || '—'}</span></td>
      <td>${can('admin') ? `<button class="btn sm ghost" onclick="attEdit(${uid}, '${r.day}', '${r.in_at || ''}', '${r.out_at || ''}')">${ic('edit')}</button>` : ''}</td></tr>`), 'لا يوجد حضور هذا الشهر', 'clock')}
    ${can('admin') ? `<button class="btn sm soft mt" onclick="attEdit(${uid}, '${todayStr()}', '', '')">${ic('plus')}إضافة يوم</button>` : ''}<div class="modal-foot"><button class="btn ghost" onclick="closeModal()">إغلاق</button></div>`);
};
window.attEdit = (uid, day, inAt, outAt) => {
  modal(`<h2>تعديل الحضور</h2><form id="aef"><div class="grid g3" style="gap:10px"><div class="field"><label>اليوم</label><input type="date" name="day" value="${day}" required></div><div class="field"><label>الحضور</label><input type="time" name="in_at" value="${inAt}"></div><div class="field"><label>الانصراف</label><input type="time" name="out_at" value="${outAt}"></div></div>
    <div class="xs muted">اترك وقت الحضور فارغاً لحذف اليوم.</div><div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#aef').onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); try { await api(`/attendance/${uid}/${f.day}`, { method: 'PUT', body: f }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};
async function payrollView(month) {
  const d = await api('/payroll?month=' + month);
  state.cache.payroll = d;
  const locked = !!d.run;
  return `<div class="grid g4 mb">${kpi('cash', 'brand', 'إجمالي الرواتب', money(d.total, 0), `<span class="num">${d.list.length}</span> موظف`)}${kpi('wallet', 'blue', 'الرواتب الأساسية', money(d.list.reduce((s, u) => s + u.base_salary, 0), 0), '')}
      ${kpi('chart', 'green', 'عمولات الأطباء', money(d.list.reduce((s, u) => s + u.commission, 0), 0), 'من إيراد زياراتهم قبل الضريبة')}${kpi('check', locked ? 'green' : 'amber', 'الحالة', locked ? 'معتمدة' : 'لم تُعتمد', locked ? `${fmtDate(d.run.approved_at)} · مسجلة في المصروفات` : 'اعتمدها آخر الشهر')}</div>
    <div class="card flush">${tbl(['الموظف', 'الأساسي', 'العمولة', 'إضافات وخصومات', 'الصافي', ''], d.list.map((u) => `<tr><td>${who(u.name, `${ROLES[u.role]} · حضور <span class="num">${u.days}</span> يوم`)}</td>
      <td data-l="الأساسي">${money(u.base_salary)}</td><td data-l="العمولة">${u.commission ? `${money(u.commission)}<div class="xs muted"><span class="num">${u.commission_pct}%</span> من ${money(u.revenue, 0)}</div>` : '—'}</td>
      <td data-l="إضافات وخصومات">${u.adjustments.map((a) => `<div class="xs"><b dir="ltr" style="color:${a.amount < 0 ? 'var(--red)' : 'var(--green)'}">${a.amount > 0 ? '+' : ''}${fmtNum(a.amount)}</b> ${esc(a.note)}${locked ? '' : ` <a onclick="delAdj(${a.id})" style="color:var(--red)">×</a>`}</div>`).join('') || '—'}</td>
      <td data-l="الصافي"><b>${money(u.net)}</b></td>
      <td><div class="row nowrap" style="gap:6px;justify-content:flex-end">${locked ? '' : `<button class="btn sm ghost" onclick="adjForm(${u.id})">${ic('plus')}</button>`}${can('admin') ? `<button class="btn sm ghost" onclick="salaryForm(${u.id})">${ic('edit')}</button>` : ''}</div></td></tr>`), 'لا يوجد موظفين', 'users')}</div>
    <div class="row mt" style="gap:8px">${!locked && can('admin') ? `<button class="btn primary" onclick="approvePayroll('${month}', ${d.total})">${ic('check')}اعتماد رواتب ${monthName(month)}</button>` : ''}<button class="btn" onclick="exportPayroll()">${ic('download')}تصدير Excel</button></div>
    <div class="xs muted mt">العمولة = نسبة الطبيب × إيراد فواتير زياراته في الشهر قبل الضريبة. الاعتماد يسجل الإجمالي كمصروف "رواتب" فيظهر في صافي الربح.</div>`;
}
window.salaryForm = (uid) => {
  const u = state.cache.payroll.list.find((x) => x.id === uid);
  modal(`<h2>راتب ${esc(u.name)}</h2><form id="slf"><div class="grid g2" style="gap:10px"><div class="field"><label>الراتب الأساسي الشهري (ر.س)</label><input name="base_salary" type="number" min="0" step="1" value="${u.base_salary}"></div>
    <div class="field"><label>نسبة العمولة %</label><input name="commission_pct" type="number" min="0" max="100" step="0.5" value="${u.commission_pct || 0}"></div></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#slf').onsubmit = async (e) => { e.preventDefault(); try { await api(`/users/${uid}/salary`, { method: 'PUT', body: formData(e.target) }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};
window.adjForm = (uid) => {
  const u = state.cache.payroll.list.find((x) => x.id === uid);
  modal(`<h2>إضافة أو خصم: ${esc(u.name)}</h2><form id="ajf"><div class="field"><label>المبلغ (موجب مكافأة، سالب خصم)</label><input name="amount" type="number" step="0.01" required></div>
    <div class="field"><label>السبب</label><input name="note" required placeholder="مكافأة أداء، خصم غياب يوم"></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#ajf').onsubmit = async (e) => { e.preventDefault(); try { await api('/payroll/adjust', { body: { ...formData(e.target), user_id: uid, month: state.cache.payroll.month } }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};
window.delAdj = async (id) => { if (!confirm('حذف هذا البند؟')) return; try { await api('/payroll/adjust/' + id, { method: 'DELETE' }); route(); } catch (e) { fail(e); } };
window.approvePayroll = async (month, total) => { if (!confirm(`اعتماد رواتب ${monthName(month)} بإجمالي ${fmtNum(total)} ر.س؟ تُسجل كمصروف ولا يمكن تعديلها بعد ذلك.`)) return; try { await api(`/payroll/${month}/approve`, { body: {} }); toast('تم اعتماد الرواتب'); route(); } catch (e) { fail(e); } };
window.exportPayroll = () => {
  const d = state.cache.payroll;
  const rows = [['الموظف', 'الوظيفة', 'أيام الحضور', 'الأساسي', 'العمولة', 'إضافات وخصومات', 'الصافي'], ...d.list.map((u) => [u.name, ROLES[u.role], u.days, u.base_salary, u.commission, u.extra, u.net])];
  const csv = '\ufeff' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `payroll-${d.month}.csv`; a.click();
};

/* ---------- clock in / out from the user menu ---------- */
window.clockInOut = async () => { try { const r = await api('/attendance/clock', { body: {} }); toast(r.state === 'in' ? `تم تسجيل الحضور ${r.at}` : `تم تسجيل الانصراف ${r.at}`); state.myAtt = null; } catch (e) { fail(e); } };
window.clockLabel = async () => { try { const r = await api('/attendance/me'); return !r ? 'تسجيل الحضور' : r.out_at ? null : `تسجيل الانصراف (حضرت ${r.in_at})`; } catch { return null; } };

/* ---------- alerts from this set ---------- */
window.plusAlertItems = (a) => {
  const rows = [];
  if (a.complaints) rows.push(`<a class="item" href="#/loyalty" onclick="state.loyTab='reviews'"><div class="chip-ic c-red" style="width:34px;height:34px">${ic('alert')}</div><div class="grow"><b><span class="num">${a.complaints}</span> شكوى مفتوحة من المرضى</b><div class="xs muted">تقييم منخفض يحتاج تواصل من المدير</div></div></a>`);
  if (a.riskHigh) rows.push(`<a class="item" href="#/risk" onclick="state.riskDays=1;state.riskLevel='high'"><div class="chip-ic c-amber" style="width:34px;height:34px">${ic('phone')}</div><div class="grow"><b><span class="num">${a.riskHigh}</span> مواعيد قد يغيب عنها المريض</b><div class="xs muted">اليوم وبكرة، اتصل بهم للتأكيد</div></div></a>`);
  if (a.installmentsDue) rows.push(`<a class="item" href="#/loyalty" onclick="state.loyTab='installments'"><div class="chip-ic c-blue" style="width:34px;height:34px">${ic('clock')}</div><div class="grow"><b><span class="num">${a.installmentsDue}</span> دفعات مستحقة</b><div class="xs muted">بإجمالي ${money(a.installmentsDueAmount, 0)}</div></div></a>`);
  if (a.zatcaRejected) rows.push(`<a class="item" href="#/settings/einvoice"><div class="chip-ic c-red" style="width:34px;height:34px">${ic('shield')}</div><div class="grow"><b><span class="num">${a.zatcaRejected}</span> فاتورة رفضتها هيئة الزكاة</b><div class="xs muted">افتح الفاتورة الإلكترونية لمعرفة السبب</div></div></a>`);
  if (a.zatcaLate) rows.push(`<a class="item" href="#/settings/einvoice"><div class="chip-ic c-amber" style="width:34px;height:34px">${ic('clock')}</div><div class="grow"><b><span class="num">${a.zatcaLate}</span> فاتورة لم تُرسل للهيئة منذ 20 ساعة</b><div class="xs muted">لازم توصل الهيئة خلال 24 ساعة من إصدارها</div></div></a>`);
  if (a.membershipsEnding) rows.push(`<a class="item" href="#/loyalty" onclick="state.loyTab='members'"><div class="chip-ic c-violet" style="width:34px;height:34px">${ic('star')}</div><div class="grow"><b><span class="num">${a.membershipsEnding}</span> عضويات تنتهي خلال أسبوع</b><div class="xs muted">ذكّرهم بالتجديد</div></div></a>`);
  return rows;
};
window.plusAlertCount = (a) => (a.zatcaRejected ? 1 : 0) + (a.zatcaLate ? 1 : 0) + (a.complaints ? 1 : 0) + (a.riskHigh ? 1 : 0) + (a.installmentsDue ? 1 : 0) + (a.membershipsEnding ? 1 : 0);
