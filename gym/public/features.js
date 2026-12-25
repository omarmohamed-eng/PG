/* مزايا يناير: تجميد الاشتراك، الأعضاء اللي بطلوا ييجوا، أوقات الرجال والسيدات، هات صاحبك، طلب التجديد.
   الملف يُحمّل قبل app.js ويستخدم أدواته (shell, head, form, act, ...) وقت التشغيل. */
const WD = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const GENDERS = [['ذكر', 'قسم الرجال', 'mars'], ['أنثى', 'قسم السيدات', 'venus']];
const plusDays = (day, k) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
const daysWord = (k) => L(`<span class="num">${k}</span> ${k > 2 && k < 11 ? 'أيام' : 'يوم'}`, `<span class="num">${k}</span> day${k === 1 ? '' : 's'}`);
// رقم سعودي محلي 05xxxxxxxx يتحول لصيغة واتساب الدولية
const waPhone = (p) => { const d = String(p || '').replace(/\D/g, ''); return /^05\d{8}$/.test(d) ? '966' + d.slice(1) : /^5\d{8}$/.test(d) ? '966' + d : /^01[0125]\d{8}$/.test(d) ? '20' + d.slice(1) : d; };
const waLink = (phone, msg) => `https://wa.me/${waPhone(phone)}?text=${encodeURIComponent(msg)}`;
const hoursText = (rows) => rows.map((r) => `${time12(r.start)} – ${time12(r.end)}`).join(L('، ', ', '));

/* ---------- تسجيل الحضور مع أوقات الأقسام ----------
   لو الوقت مش وقت قسم العضو، المالك يقدر يسجله برضو بعد التأكيد */
async function ownerCheckin(path, body = {}) {
  try { return await api(path, 'POST', body); }
  catch (e) {
    if (!/وقت قسم|نوع العضو|not the|gender/i.test(e.message)) throw e;
    if (!confirm(`${e.message}\n\n${tr('تسجيل الحضور رغم ذلك؟')}`)) return null;
    return api(path, 'POST', { ...body, force: true });
  }
}

/* ---------- المالك: صندوق الطلبات ---------- */
async function requestsPage() {
  const [r, inv] = await Promise.all([api('/requests'), api('/invites')]);
  const count = r.freezes.length + r.renewals.length;
  const invTag = { sent: ['', 'اتبعتت'], visited: ['warn', 'جه يوم مجاني'], joined: ['ok', 'اشترك'] };
  shell('requests', `${head('الطلبات', count ? L(`<span class="num">${count}</span> طلب ينتظر ردك`, `<span class="num">${count}</span> waiting for you`) : 'مفيش طلبات جديدة')}
    <section class="grid g2">
      <div class="card"><div class="ch"><h2>${icon('snowflake', 18)} طلبات التجميد</h2><span class="tag acc num">${r.freezes.length}</span></div>
        ${r.freezes.length ? `<div class="list">${r.freezes.map((f) => `<div class="req">${who({ id: f.member_id, name: f.name, photo_v: f.photo_v }, `${daysWord(f.days)} · ${L('من', 'from')} ${dateAr(f.start_date)} ${L('لـ', 'to')} ${dateAr(f.end_date)}${f.reason ? ` · <span>${esc(f.reason)}</span>` : ''}`)}
          <div class="req-act"><button class="btn sm" data-fok="${f.id}">${icon('check', 15)} موافقة</button><button class="btn line sm" data-fno="${f.id}">رفض</button></div></div>`).join('')}</div>` : empty('snowflake', 'مفيش طلبات تجميد')}</div>
      <div class="card"><div class="ch"><h2>${icon('refresh-cw', 18)} طلبات التجديد من التطبيق</h2><span class="tag acc num">${r.renewals.length}</span></div>
        ${r.renewals.length ? `<div class="list">${r.renewals.map((x) => `<div class="req">${who({ id: x.member_id, name: x.name, photo_v: x.photo_v }, `${esc(tr(x.plan_name))} · ${money(x.price)}`)}
          <div class="req-act"><button class="btn sm" data-rok="${x.id}">${icon('credit-card', 15)} تأكيد ودفع</button><button class="btn line sm" data-rno="${x.id}">رفض</button></div></div>`).join('')}</div>` : empty('refresh-cw', 'مفيش طلبات تجديد')}</div>
    </section>
    <section class="grid g2">
      <div class="card"><div class="ch"><h2>${icon('hourglass', 18)} مجمّدين دلوقتي أو قريب</h2><span class="tag num">${r.frozen.length}</span></div>
        ${r.frozen.length ? `<div class="list">${r.frozen.map((f) => `<div class="req">${who({ id: f.member_id, name: f.name, photo_v: f.photo_v }, `${dateAr(f.start_date)} – ${dateAr(f.end_date)}${f.reason ? ` · <span>${esc(f.reason)}</span>` : ''}`)}
          <div class="req-act">${f.start_date <= state.today ? `<button class="btn ghost sm" data-fend="${f.id}">إنهاء التجميد</button>` : '<span class="tag">يبدأ قريباً</span>'}</div></div>`).join('')}</div>` : empty('hourglass', 'مفيش أعضاء مجمّدين')}</div>
      <div class="card"><div class="ch"><h2>${icon('gift', 18)} دعوات هات صاحبك</h2><span class="tag acc">${L('المكافأة', 'Reward')} ${daysWord(inv.reward_days)}</span></div>
        ${inv.invites.length ? `<div class="list">${inv.invites.slice(0, 12).map((i) => `<div class="req">${who({ name: i.name }, `${L('دعوة من', 'Invited by')} ${esc(i.referrer_name)} · <span class="num">${esc(i.phone)}</span>`)}
          <div class="req-act"><span class="tag ${invTag[i.status][0]}">${invTag[i.status][1]}</span>${i.status !== 'joined' ? `<button class="btn ghost sm" data-join="${i.id}">${icon('user-plus', 15)} سجّله</button>` : ''}</div></div>`).join('')}</div>` : empty('gift', 'لسه مفيش دعوات')}</div>
    </section>`);
  const methods = [['نقدي', 'نقدي'], ['شبكة', 'شبكة'], ['تحويل', 'تحويل بنكي']];
  on('[data-fok]', (b) => act(async () => { const x = await api(`/freezes/${b.dataset.fok}/approve`, 'POST'); toast(L('اتجمد الاشتراك لحد ', 'Frozen until ') + x.end_date.split('-').reverse().join('/')); }));
  on('[data-fno]', (b) => confirm(tr('رفض طلب التجميد؟')) && act(() => api(`/freezes/${b.dataset.fno}/reject`, 'POST'), 'تم الرفض'));
  on('[data-fend]', (b) => confirm(tr('إنهاء التجميد النهارده؟ الأيام اللي ما استخدمهاش هتتشال من آخر الاشتراك.')) && act(() => api(`/freezes/${b.dataset.fend}/end`, 'POST'), 'انتهى التجميد'));
  on('[data-rno]', (b) => confirm(tr('رفض طلب التجديد؟')) && act(() => api(`/renewals/${b.dataset.rno}/reject`, 'POST'), 'تم الرفض'));
  on('[data-rok]', (b) => {
    const x = r.renewals.find((y) => y.id === +b.dataset.rok);
    form(L(`تجديد ${x.name}`, `Renew ${tr(x.name)}`), [
      { html: `<p class="muted" style="margin-bottom:12px">${esc(tr(x.plan_name))} · ${money(x.price)}</p>` },
      { name: 'paid', label: 'المبلغ المدفوع الآن (اتركه فارغاً إذا دفع كامل السعر)', type: 'number', step: 'any' },
      { name: 'method', label: 'طريقة الدفع', type: 'select', options: methods },
    ], async (v) => { const s = await api(`/renewals/${x.id}/approve`, 'POST', v); toast(L('تم الاشتراك حتى ', 'Subscribed until ') + s.end_date.split('-').reverse().join('/')); }, { ok: 'تأكيد الاشتراك' });
  });
  on('[data-join]', (b) => { const i = inv.invites.find((y) => y.id === +b.dataset.join); memberForm(null, { name: i.name, phone: i.phone, invite_id: i.id }); });
}

/* ---------- المالك: الأعضاء اللي بطلوا ييجوا ---------- */
function comebackMsg(m) {
  return L(`أهلاً ${first(m.name)} 👋\nوحشتنا في ${state.gym.name}! بقالك ${m.days_absent} يوم ما جيتش، واشتراكك لسه ساري لحد ${m.end_date.split('-').reverse().join('/')}.\nمستنيينك تكمّل اللي بدأته 💪`,
    `Hi ${tr(first(m.name))} 👋\nWe miss you at ${tr(state.gym.name)}! It's been ${m.days_absent} days since your last visit, and your plan is active until ${m.end_date.split('-').reverse().join('/')}.\nCome back and keep going 💪`);
}
const riskRow = (m) => `<div class="req">${who(m, `${m.never ? L('ما حضرش من أول الاشتراك', 'No visits since joining') : `${L('آخر حضور', 'Last visit')} ${dateAr(m.last_in)}`}${m.contacted ? ` · <span class="ok-ink">${L('اتكلمنا معاه', 'Contacted')} ${dateAr(m.contacted)}</span>` : ''}`)}
  <div class="req-act"><span class="tag ${m.days_absent >= 20 ? 'bad' : 'warn'}">${daysWord(m.days_absent)}</span><a class="btn sm wa" href="${waLink(m.phone, comebackMsg(m))}" target="_blank" rel="noopener" data-wa="${m.id}">${icon('message-circle', 15)} واتساب</a></div></div>`;
function wireWa() { on('[data-wa]', (a) => { api(`/members/${a.dataset.wa}/contacted`, 'POST').then(() => setTimeout(route, 400)).catch(() => {}); }); }
async function retentionPage() {
  const r = await api('/owner/at-risk');
  const fresh = r.members.filter((m) => !m.contacted), done = r.members.filter((m) => m.contacted);
  shell('retention', `${head('بطلوا ييجوا', L(`أعضاء اشتراكهم ساري وغايبين <span class="num">${r.days}</span> يوم أو أكتر`, `Active members absent <span class="num">${r.days}</span>+ days`), `<a class="btn line" href="#/settings">${icon('settings', 17)} تغيير المدة</a>`)}
    <section class="banner" style="${ph('hall')}"><div><small>محتاجين رسالة النهارده</small><b class="big"><span class="num count">${fresh.length}</span> <span>${L('عضو', 'members')}</span></b><p>${L('رسالة واتساب جاهزة بضغطة، وبتتسجل إنك كلمته', 'One-tap WhatsApp message, logged as contacted')}</p></div>
      ${fresh.length ? `<div class="faces">${fresh.slice(0, 5).map((m) => av(m, 42)).join('')}</div>` : ''}</section>
    <section class="grid g2">
      <div class="card"><div class="ch"><h2>لسه ما اتكلمناش معاهم</h2><span class="tag warn num">${fresh.length}</span></div>${fresh.length ? `<div class="list">${fresh.map(riskRow).join('')}</div>` : empty('circle-check', 'كلمت كل الغايبين')}</div>
      <div class="card"><div class="ch"><h2>اتبعتلهم رسالة</h2><span class="tag ok num">${done.length}</span></div>${done.length ? `<div class="list">${done.map(riskRow).join('')}</div>` : empty('message-circle', 'لسه ما بعتش رسائل')}</div>
    </section>`);
  wireWa();
}

/* ---------- المالك: إعدادات الصالة وأوقات الأقسام ---------- */
async function settingsPage() {
  const s = await api('/settings');
  const rule = (g, d) => s.hours.find((h) => h.gender === g && h.weekday === d);
  const hasRules = (g) => s.hours.some((h) => h.gender === g);
  const order = [6, 0, 1, 2, 3, 4, 5];
  const genderCard = ([g, label, ic]) => `<div class="card" data-g="${g}"><div class="ch"><h2>${icon(ic, 18)} ${label}</h2>
      <label class="switch"><input type="checkbox" data-limit ${hasRules(g) ? 'checked' : ''}><span></span><em>${L('أوقات محددة', 'Set hours')}</em></label></div>
    <p class="muted small open-all" ${hasRules(g) ? 'hidden' : ''}>${L('مفتوح طول اليوم كل الأيام. فعّل "أوقات محددة" لو القسم له مواعيد.', 'Open all day, every day. Turn on "Set hours" if this section has fixed times.')}</p>
    <div class="hours" ${hasRules(g) ? '' : 'hidden'}>${order.map((d) => { const r = rule(g, d); return `<div class="hrow" data-d="${d}"><label class="chk"><input type="checkbox" data-on ${!hasRules(g) || r ? 'checked' : ''}><span>${tr(WD[d])}</span></label>
      <input type="time" data-s value="${r?.start || (g === 'أنثى' ? '08:00' : '05:00')}"><span class="muted">–</span><input type="time" data-e value="${r?.end || (g === 'أنثى' ? '22:00' : '02:00')}"></div>`; }).join('')}
      <p class="muted small">${L('لو وقت النهاية قبل البداية، يعني القسم مفتوح لبعد نص الليل.', 'An end time before the start means the section stays open past midnight.')}</p></div></div>`;
  shell('settings', `${head('إعدادات الصالة', 'التجميد، الغياب، هات صاحبك، وأوقات الأقسام')}
    <form id="sf"><div class="err" hidden></div>
    <section class="grid g3">
      <div class="card"><span class="stat-ic">${icon('snowflake')}</span><label>أقصى أيام تجميد لكل اشتراك<input name="freeze_max" type="number" min="0" max="180" value="${s.freeze_max}"></label><p class="muted small">العضو يطلب من التطبيق، وأنت توافق</p></div>
      <div class="card"><span class="stat-ic">${icon('user-x')}</span><label>تنبيه الغياب بعد كام يوم<input name="risk_days" type="number" min="3" max="60" value="${s.risk_days}"></label><p class="muted small">يظهر في "بطلوا ييجوا" مع رسالة جاهزة</p></div>
      <div class="card"><span class="stat-ic">${icon('gift')}</span><label>مكافأة هات صاحبك (أيام)<input name="referral_days" type="number" min="0" max="60" value="${s.referral_days}"></label><p class="muted small">تتضاف لاشتراك صاحب الدعوة لما صاحبه يشترك</p></div>
    </section>
    <div class="ch" style="margin:6px 0 -4px;flex-wrap:wrap;gap:4px 14px"><h2>أوقات الرجال والسيدات</h2><span class="muted small">${L('الحضور بالـ QR أو من التطبيق بيتقبل في وقت قسم العضو بس.', 'QR and in-app check-in only work during the member\'s section hours.')}</span></div>
    <section class="grid g2">${GENDERS.map(genderCard).join('')}</section>
    <div class="actions" style="justify-content:flex-start"><button class="btn big">${icon('check', 18)} حفظ الإعدادات</button></div></form>`);
  on('[data-limit]', (c) => { const card = c.closest('[data-g]'); $('.hours', card).hidden = !c.checked; $('.open-all', card).hidden = c.checked; });
  $('#sf').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, hours = [];
    for (const card of $$('[data-g]', f)) {
      if (!$('[data-limit]', card).checked) continue;
      for (const row of $$('.hrow', card)) if ($('[data-on]', row).checked) hours.push({ gender: card.dataset.g, weekday: +row.dataset.d, start: $('[data-s]', row).value, end: $('[data-e]', row).value });
    }
    try {
      await api('/settings', 'PUT', { freeze_max: +f.freeze_max.value, risk_days: +f.risk_days.value, referral_days: +f.referral_days.value, hours });
      toast('تم حفظ الإعدادات'); route();
    } catch (err) { const box = $('.err', f); box.textContent = err.message; box.hidden = false; window.scrollTo(0, 0); }
  };
}

/* ---------- المتدرب: اشتراكي (تجديد وتجميد) ---------- */
async function memberPlanPage() {
  const [d, plans, pays] = await Promise.all([api('/member/home'), api('/member/plans'), api('/member/payments')]);
  const s = d.subscription, fr = s?.freeze, pending = d.freezes.find((f) => f.status === 'pending');
  const fTag = { pending: ['warn', 'مستني الموافقة'], approved: ['ok', 'اتوافق عليه'], rejected: ['bad', 'اترفض'], cancelled: ['', 'اتلغى'] };
  shell('plan', `${head('اشتراكي', s ? `${esc(tr(s.plan_name))} · ${L('ينتهي', 'ends')} ${dateAr(s.end_date)}` : 'لا يوجد اشتراك ساري')}
    <div id="prules"></div>
    ${fr?.now ? `<div class="notice">${icon('snowflake', 20)}<span><b>${L('اشتراكك مجمّد', 'Your plan is frozen')}</b><small>${L('لحد', 'until')} ${dateAr(fr.end_date)}${L('، والأيام دي اتضافت لآخر اشتراكك', ', and these days were added to the end of your plan')}</small></span></div>` : ''}
    ${d.bonus_days ? `<div class="notice ok">${icon('gift', 20)}<span><b>${L(`عندك ${d.bonus_days} يوم هدية`, `You have ${d.bonus_days} bonus days`)}</b><small>${L('هتتضاف لاشتراكك الجاي', 'They will be added to your next plan')}</small></span></div>` : ''}
    <div class="ch" style="margin:6px 0 -4px"><h2>${icon('refresh-cw', 18)} جدّد اشتراكك</h2></div>
    ${d.renewal ? `<div class="card row"><span class="who"><span class="stat-ic" style="margin:0">${icon('hourglass')}</span><span><b>${L(`طلبت تجديد ${d.renewal.plan_name}`, `You asked to renew: ${tr(d.renewal.plan_name)}`)}</b><small>${L('ادفع في الاستقبال والاشتراك يتفعل على طول', 'Pay at reception and it starts right away')}</small></span></span><button class="btn line sm" id="cancelR">إلغاء الطلب</button></div>` : `
    <div class="grid g3">${plans.map((p, i) => `<div class="card plan ${i === 1 ? 'best' : ''}">${i === 1 ? `<span class="tag acc">${L('الأوفر', 'Best value')}</span>` : ''}<h2>${esc(tr(p.name))}</h2><b class="price">${money(p.price)}</b><p class="muted small">${daysWord(p.days)} · ${L('يعني', 'that is')} ${money(p.price / p.days * 30)} ${L('في الشهر', '/ month')}</p><button class="btn ${i === 1 ? '' : 'line'}" data-plan="${p.id}">اطلب التجديد</button></div>`).join('')}</div>
    <div class="paybar"><span class="muted small">${icon('wallet', 15)} ${L('الدفع في الاستقبال دلوقتي.', 'Pay at reception for now.')}</span><span class="paylogos" data-raw><i>mada</i><i>Apple Pay</i><i>tabby</i><i>tamara</i><em>${L('قريباً', 'Soon')}</em></span></div>`}
    <div class="ch" style="margin:10px 0 -4px"><h2>${icon('snowflake', 18)} تجميد الاشتراك</h2><span class="tag">${L('مسموح لحد', 'Up to')} ${daysWord(state.gym.freeze_max)}</span></div>
    <div class="grid g2"><div class="card">${pending ? `<div class="row"><span class="who"><span class="stat-ic" style="margin:0">${icon('hourglass')}</span><span><b>${L('طلبك مستني موافقة الصالة', 'Waiting for the gym to approve')}</b><small>${daysWord(pending.days)} · ${L('من', 'from')} ${dateAr(pending.start_date)}</small></span></span><button class="btn line sm" data-fc="${pending.id}">إلغاء</button></div>`
      : s ? `<form id="ff"><div class="err" hidden></div><div class="two"><label>من يوم<input name="start_date" type="date" required min="${state.today}" max="${s.end_date}" value="${plusDays(state.today, 1)}"></label><label>كام يوم<input name="days" type="number" min="1" max="${state.gym.freeze_max}" value="7" required></label></div>
        <label>السبب<input name="reason" placeholder="مثال: سفر، إصابة، امتحانات"></label><button class="btn">${icon('snowflake', 17)} اطلب التجميد</button></form>` : empty('snowflake', 'التجميد متاح لما يكون عندك اشتراك ساري')}</div>
      <div class="card"><div class="ch"><h2>طلباتي</h2></div>${d.freezes.length ? `<div class="list">${d.freezes.map((f) => `<div><span><b>${daysWord(f.days)}</b> <small class="muted">${dateAr(f.start_date)} – ${dateAr(f.end_date)}</small></span><span class="tag ${fTag[f.status][0]}">${fTag[f.status][1]}</span></div>`).join('')}</div>` : empty('snowflake', 'ما طلبتش تجميد قبل كده')}</div></div>
    ${pays.length ? `<div class="card"><div class="ch"><h2>${icon('receipt', 18)} ${L('فواتيري', 'My invoices')}</h2></div><div class="list">${pays.map((p) => `<a href="#/invoice/${p.id}"><span><b>${esc(tr(p.label || (p.kind === 'shop' ? 'المتجر' : 'اشتراك')))}</b><small class="muted" style="display:block">${dateAr(p.paid_on)} · ${esc(tr(p.method))}</small></span><span style="display:flex;gap:10px;align-items:center"><b>${money(p.amount)}</b>${icon('chevron-left', 16)}</span></a>`).join('')}</div></div>` : ''}
    ${d.hours.length ? `<div class="card"><div class="ch"><h2>${icon('clock', 18)} ${L('مواعيد قسمك', 'Your section hours')}</h2></div><div class="kv-list">${[6, 0, 1, 2, 3, 4, 5].map((k) => { const rows = d.hours.filter((h) => h.weekday === k); return `<div><span>${tr(WD[k])}${WD[k] === todayName() ? ` <span class="tag acc">${tr('اليوم')}</span>` : ''}</span><span>${rows.length ? hoursText(rows) : `<span class="muted">${L('مقفول', 'Closed')}</span>`}</span></div>`; }).join('')}</div></div>` : ''}`);
  api('/member/plan-rules').then((r) => { const b = $('#prules'); if (!b || !r || r.kind === 'time') return; const K = { visits: ['ticket', L(`باقي ${r.visits_left} زيارة من ${r.visits}`, `${r.visits_left} of ${r.visits} visits left`)], offpeak: ['sunrise', L(`باقتك بتسمح بالدخول ${r.hours}`, `Your plan allows entry ${r.hours}`)], student: ['graduation-cap', L('باقة طلاب', 'Student plan')], family: ['users', L('باقة عائلية', 'Family plan')], class: ['calendar-days', L('باقة حصص', 'Classes plan')] }[r.kind]; if (!K) return; b.innerHTML = `<div class="notice">${icon(K[0], 20)}<span><b>${K[1]}</b>${r.note ? `<small>${esc(r.note)}</small>` : ''}</span></div>`; }).catch(() => {});
  on('[data-plan]', (b) => {
    const p = plans.find((x) => x.id === +b.dataset.plan);
    form(L(`تجديد ${p.name}`, `Renew: ${tr(p.name)}`), [{ html: `<div class="cart-total" style="margin-top:0"><span>${tr('السعر')}</span><b id="cp">${money(p.price)}</b></div>` },
      { html: `<label>${tr('كود خصم (لو معاك)')}<span style="display:flex;gap:8px"><input name="code" dir="ltr" placeholder="RAMADAN25" style="text-transform:uppercase"><button type="button" class="btn line" id="chk">${tr('تطبيق')}</button></span></label><p class="small" id="cmsg" style="margin:-6px 0 12px"></p>` }],
    async (v) => { await api('/member/renewals', 'POST', { plan_id: p.id, code: v.code.trim() }); toast('وصل طلبك للاستقبال'); },
    { ok: 'اطلب التجديد', setup: (f) => { $('#chk', f).onclick = async () => { const c = f.code.value.trim(), msg = $('#cmsg', f); if (!c) return; try { const r = await api(`/codes/check?plan_id=${p.id}&code=${encodeURIComponent(c)}`); $('#cp', f).innerHTML = `<s class="muted" style="font-weight:400">${n(p.price)}</s> ${money(r.price)}`; msg.className = 'small ok-ink'; msg.textContent = L(`تم! وفّرت ${n(r.off, 2)} ${state.gym.currency}`, `Done! You save ${n(r.off, 2)} ${tr(state.gym.currency)}`); } catch (e) { msg.className = 'small bad-ink'; msg.textContent = e.message; } }; } });
  });
  on('#cancelR', () => act(() => api('/member/renewals/' + d.renewal.id, 'DELETE'), 'اتلغى الطلب'));
  on('[data-fc]', (b) => act(() => api('/member/freezes/' + b.dataset.fc, 'DELETE'), 'اتلغى الطلب'));
  const ff = $('#ff');
  if (ff) ff.onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/member/freezes', 'POST', { start_date: ff.start_date.value, days: +ff.days.value, reason: ff.reason.value }); toast('وصل طلب التجميد للصالة'); route(); }
    catch (err) { const box = $('.err', ff); box.textContent = err.message; box.hidden = false; }
  };
}

/* ---------- المتدرب: هات صاحبك ---------- */
const inviteUrl = (token) => `${location.origin}/#/i/${token}`;
const inviteMsg = (name, token) => L(`يا ${first(name)}، تعالى جرّب ${state.gym.name} يوم كامل مجاناً على حسابي 💪\nافتح الدعوة واعرض الرمز على الاستقبال:\n${inviteUrl(token)}`,
  `Hey ${first(name)}, come try ${tr(state.gym.name)} free for a day on me 💪\nOpen the invite and show the code at reception:\n${inviteUrl(token)}`);
async function memberInvitePage() {
  const r = await api('/member/invites');
  const joined = r.invites.filter((i) => i.status === 'joined'), earned = joined.reduce((a, i) => a + (i.reward_days || 0), 0);
  const st = { sent: ['', 'اتبعتت'], visited: ['warn', 'جه يوم مجاني'], joined: ['ok', 'اشترك'] };
  shell('invite', `${head('هات صاحبك', '')}
    <section class="invite-hero" style="${ph('group')}"><div><span class="kick">${icon('gift', 15)} ${L('دعوة ليوم مجاني', 'Free day pass')}</span><h2>${L(`هات صاحبك، وخد <em>${r.reward_days} يوم</em> هدية`, `Bring a friend, get <em>${r.reward_days} days</em> free`)}</h2>
      <p>${L('صاحبك يجرب الصالة يوم كامل ببلاش، ولو اشترك بتتضاف الأيام لاشتراكك على طول.', 'Your friend trains free for a day. If they join, the days are added to your plan right away.')}</p></div>
      <div class="kv"><div><b class="num">${r.invites.length}</b><small>دعوات</small></div><div><b class="num">${joined.length}</b><small>اشتركوا</small></div><div><b class="num">${earned}</b><small>${L('يوم كسبتهم', 'days earned')}</small></div></div></section>
    <div class="grid g2">
      <div class="card"><div class="ch"><h2>${icon('send', 18)} ابعت دعوة</h2></div><form id="if"><div class="err" hidden></div>
        <label>اسم صاحبك<input name="name" required></label><label>رقم جواله<input name="phone" required inputmode="tel" dir="ltr" style="text-align:right"></label>
        <button class="btn wa">${icon('message-circle', 17)} ابعتها على واتساب</button></form></div>
      <div class="card"><div class="ch"><h2>دعواتي</h2></div>${r.invites.length ? `<div class="list">${r.invites.map((i) => `<div><span class="who">${av({ name: i.name }, 38)}<span><b>${esc(i.name)}</b><small>${i.status === 'joined' && i.reward_days ? L(`كسبت ${i.reward_days} يوم`, `You earned ${i.reward_days} days`) : `<span class="num">${esc(i.phone)}</span>`}</small></span></span>
        <span class="req-act"><span class="tag ${st[i.status][0]}">${st[i.status][1]}</span>${i.status !== 'joined' ? `<button class="ibtn" data-copy="${i.token}" title="نسخ الرابط">${icon('copy', 16)}</button>` : ''}</span></div>`).join('')}</div>` : empty('gift', 'لسه ما بعتش دعوات')}</div>
    </div>`);
  const f = $('#if');
  f.onsubmit = async (e) => {
    e.preventDefault();
    // نفتح نافذة واتساب قبل الطلب حتى لا يمنعها المتصفح، ونملأ رابطها بعد ما الدعوة تتعمل
    const w = window.open('about:blank', '_blank');
    try {
      const x = await api('/member/invites', 'POST', { name: f.name.value, phone: f.phone.value });
      const url = waLink(f.phone.value, inviteMsg(f.name.value, x.token));
      if (w) w.location = url; else location.href = url;
      toast('اتعملت الدعوة'); route();
    } catch (err) { w?.close(); const box = $('.err', f); box.textContent = err.message; box.hidden = false; }
  };
  on('[data-copy]', async (b) => { try { await navigator.clipboard.writeText(inviteUrl(b.dataset.copy)); toast('اتنسخ الرابط'); } catch { prompt(tr('انسخ الرابط'), inviteUrl(b.dataset.copy)); } });
}

/* ---------- صفحة الدعوة العامة (بدون تسجيل دخول) ---------- */
async function publicInvitePage(token) {
  let d;
  try { d = await (await fetch('/api/invite/' + encodeURIComponent(token))).json(); } catch { d = { error: 'تعذر فتح الدعوة' }; }
  // نخلي اسم الصالة معروف حتى تتترجم بيانات الصالة التجريبية في الوضع الإنجليزي
  if (!state.me && d.gym) state.gym = { name: d.gym.name, currency: '' };
  if (d.error || !d.gym) {
    $('#app').innerHTML = `<div class="pub"><div class="card">${empty('circle-alert', esc(tr(d.error || 'الدعوة غير موجودة')))}<p style="text-align:center"><a class="link" href="#/">${tr('دخول')}</a></p></div></div>`;
    return;
  }
  $('#app').innerHTML = `<div class="pub"><div class="pub-card">
    <div class="pub-top" style="${ph('gym')}"><div class="row"><div class="brand"><span class="brand-mark">${icon('dumbbell', 20)}</span><span><b data-raw>${esc(d.gym.name)}</b><small data-raw>${esc(d.gym.city || '')}</small></span></div>${langBtn()}</div>
      <div><span class="kick">${icon('ticket', 15)} ${L('دعوة ليوم مجاني', 'Free day pass')}</span><h1>${L(`${esc(d.from)} عازمك تتمرن معاه`, `${esc(tr(d.from))} invited you to train`)}</h1><p>${L(`أهلاً ${esc(first(d.name))}، اليوم ده على حسابنا.`, `Hi ${esc(first(d.name))}, today is on us.`)}</p></div></div>
    <div class="pub-body">${d.status === 'joined' ? `<div class="notice ok">${icon('party-popper', 20)}<span><b>${L('أنت مشترك معانا بالفعل', 'You are already a member')}</b><small>${L('ادخل التطبيق برقم جوالك', 'Sign in with your phone number')}</small></span></div>`
      : `<div class="qr-box">${d.qr}</div><p class="muted" style="text-align:center">${L('اعرض الرمز ده على الاستقبال لما توصل', 'Show this code at reception when you arrive')}</p>
      ${d.visit_day ? `<p style="text-align:center"><span class="tag warn">${L('اليوم المجاني اتستخدم', 'Free day used')} ${dateAr(d.visit_day)}</span></p>` : ''}`}
      <div class="pfeats"><span>${icon('dumbbell', 16)} ${L('كل الأجهزة', 'All equipment')}</span><span>${icon('calendar-days', 16)} ${L('الحصص الجماعية', 'Group classes')}</span><span>${icon('user', 16)} ${L('مدربين معاك', 'Coaches on the floor')}</span></div>
      ${d.gym.phone ? `<a class="btn line" href="tel:${esc(d.gym.phone)}">${icon('phone', 16)} ${L('كلّم الصالة', 'Call the gym')}</a>` : ''}</div></div></div>`;
}
