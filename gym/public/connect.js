/* التواصل: الشكاوى (بتروح للإدارة)، العروض والخدمات، مركز التنبيهات والحملات والقواعد التلقائية،
   صندوق تنبيهات العضو واختياراته، فريق المدربين للمالك، ومهام المدرب النهارده */
const ABOUT = { coach: ['مدرب', 'A coach', 'dumbbell'], member: ['عضو في الصالة', 'Another member', 'users'], staff: ['موظف', 'Staff', 'user-cog'], place: ['المكان والأجهزة', 'Place & equipment', 'wrench'], other: ['حاجة تانية', 'Something else', 'circle-dot'] };
const CSTAT = { new: ['جديدة', 'New', 'warn'], working: ['بنشتغل عليها', 'In progress', 'acc'], closed: ['اتقفلت', 'Closed', 'ok'] };
const ago = (dt) => { const m = Math.round((Date.now() - Date.parse(dt.replace(' ', 'T') + 'Z')) / 60000); return m < 60 ? L(`من ${Math.max(1, m)} د`, `${Math.max(1, m)}m ago`) : m < 1440 ? L(`من ${Math.round(m / 60)} س`, `${Math.round(m / 60)}h ago`) : L(`من ${Math.round(m / 1440)} يوم`, `${Math.round(m / 1440)}d ago`); };
const resizePhoto = async (f, max = 1024) => { const bmp = await createImageBitmap(f), k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) }); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.8); };

/* ---------- الشكاوى والملاحظات ---------- */
async function complaintsPage() {
  const role = state.me.role, rows = await api('/complaints');
  if (role === 'member') {
    shell('complaints', `${head(L('ملاحظاتي وشكاوي', 'Feedback & complaints'), L('أي حاجة مضايقاك، اكتبها هنا وهتوصل للإدارة على طول', 'Anything bothering you? Write it here and management gets it right away'))}
      <div class="card cmp-cta"><span class="stat-ic">${icon('shield-check')}</span><div><b>${L('محدش هيشوف الشكوى غير الإدارة', 'Only management sees it')}</b><small>${L('المدرب أو العضو اللي بتشتكي منه مش هيعرف إنك بعت', 'The person you report is not told it was you')}</small></div><button class="btn" id="newc">${icon('plus', 16)} ${L('ملاحظة جديدة', 'New')}</button></div>
      ${rows.length ? rows.map((c) => `<div class="card cmp"><div class="row"><span class="tag">${icon(ABOUT[c.about][2], 13)} ${L(ABOUT[c.about][0], ABOUT[c.about][1])}${c.target_name ? ' · ' + esc(c.target_name) : ''}</span><span class="tag ${CSTAT[c.status][2]}">${L(CSTAT[c.status][0], CSTAT[c.status][1])}</span></div>
        <p>${esc(c.body)}</p>${c.has_photo ? `<img class="cmp-ph" src="/api/complaint-photo/${c.id}" alt="">` : ''}<small class="muted">${dateAr(c.created_at.slice(0, 10))}</small>
        ${c.reply ? `<div class="cmp-reply">${icon('message-circle', 16)}<div><small>${L('رد الإدارة', 'Management reply')}</small><p>${esc(c.reply)}</p></div></div>` : ''}</div>`).join('') : `<div class="card">${empty('flag', L('مفيش ملاحظات لحد دلوقتي، يارب دايماً', 'No complaints so far'))}</div>`}`);
    on('#newc', () => complaintForm());
    return;
  }
  const open = rows.filter((c) => c.status !== 'closed');
  shell('complaints', `${head(L('الشكاوى', 'Complaints'), L('بتوصلك إنت بس، ومحدش من المدربين بيشوفها', 'Only you see these, coaches never do'))}
    <section class="mini"><div class="card"><span class="stat-ic">${icon('flag', 17)}</span><b class="num">${rows.filter((c) => c.status === 'new').length}</b><small>${L('جديدة', 'New')}</small></div><div class="card"><span class="stat-ic">${icon('clock', 17)}</span><b class="num">${rows.filter((c) => c.status === 'working').length}</b><small>${L('بنشتغل عليها', 'In progress')}</small></div><div class="card"><span class="stat-ic">${icon('circle-check', 17)}</span><b class="num">${rows.filter((c) => c.status === 'closed').length}</b><small>${L('اتقفلت', 'Closed')}</small></div></section>
    ${rows.length ? rows.map((c) => `<div class="card cmp ${c.status}"><div class="row">${who({ id: c.member_id, name: c.name, photo_v: c.photo_v }, `<span class="num">${esc(c.phone)}</span> · ${ago(c.created_at)}`, 40)}<span class="tag ${CSTAT[c.status][2]}">${L(CSTAT[c.status][0], CSTAT[c.status][1])}</span></div>
      <div class="cmp-about">${icon(ABOUT[c.about][2], 15)} ${L(ABOUT[c.about][0], ABOUT[c.about][1])}${c.target_name ? ` · <b>${esc(c.target_name)}</b>` : ''}</div><p>${esc(c.body)}</p>${c.has_photo ? `<img class="cmp-ph" src="/api/complaint-photo/${c.id}" alt="">` : ''}
      ${c.reply ? `<div class="cmp-reply">${icon('message-circle', 16)}<div><small>${L('ردك', 'Your reply')}</small><p>${esc(c.reply)}</p></div></div>` : ''}
      <div class="actions"><button class="btn sm" data-crep="${c.id}">${icon('message-circle', 15)} ${c.reply ? L('عدّل الرد', 'Edit reply') : L('رد', 'Reply')}</button>${c.status === 'new' ? `<button class="btn ghost sm" data-cst="${c.id}" data-v="working">${L('بنشتغل عليها', 'In progress')}</button>` : ''}${c.status !== 'closed' ? `<button class="btn ghost sm" data-cst="${c.id}" data-v="closed">${icon('check', 15)} ${L('اقفلها', 'Close')}</button>` : ''}<a class="btn line sm" href="#/chat/${c.member_id}">${L('كلّمه', 'Message')}</a>${c.target_id ? `<a class="btn line sm" href="#/team">${L('ملف المدرب', 'Coach file')}</a>` : ''}</div></div>`).join('') : `<div class="card">${empty('flag', L('مفيش شكاوى', 'No complaints'))}</div>`}`);
  void open;
  on('[data-cst]', (b) => act(() => api('/complaints/' + b.dataset.cst, 'PUT', { status: b.dataset.v }), 'اتحفظ'));
  on('[data-crep]', (b) => { const c = rows.find((x) => x.id === +b.dataset.crep); form(L('الرد على الشكوى', 'Reply'), [{ name: 'reply', label: L('الرد هيوصل للعضو كتنبيه', 'The member gets it as a notification'), type: 'textarea', value: c.reply, required: true }], (v) => api('/complaints/' + c.id, 'PUT', { reply: v.reply, status: c.status === 'new' ? 'working' : c.status })); });
}
async function complaintForm() {
  const t = await api('/complaints/targets');
  let photo = null;
  form(L('ملاحظة للإدارة', 'Note to management'), [
    { html: `<div class="small muted">${L('الملاحظة عن', 'About')}</div><div class="seg wrap">${Object.entries(ABOUT).map(([k, a], i) => `<label><input type="radio" name="about" value="${k}" ${i === 0 ? 'checked' : ''}><span>${icon(a[2], 15)} ${L(a[0], a[1])}</span></label>`).join('')}</div>` },
    { html: `<label data-tg="coach">${L('المدرب', 'Coach')}<select name="target_id">${t.coaches.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label><label data-tg="name" hidden>${L('الاسم لو تعرفه (اختياري)', 'Name if you know it (optional)')}<input name="target_name"></label>` },
    { name: 'body', label: L('اكتب اللي حصل', 'What happened'), type: 'textarea', required: true, placeholder: L('مثال: المدرب مش بيرد على رسايلي من أسبوع', "e.g. My coach hasn't answered for a week") },
    { html: `<button type="button" class="btn line sm" id="cmpph">${icon('camera', 15)} ${L('صورة (اختياري)', 'Photo (optional)')}</button><span class="small muted" id="cmpphn"></span>` },
  ], (v) => api('/complaints', 'POST', { ...v, photo }).then(() => toast(L('وصلت للإدارة، وهنرد عليك قريب', 'Sent to management, we will reply soon'))), {
    ok: L('ابعت', 'Send'),
    setup: (f) => {
      const sync = () => { const a = $('[name=about]:checked', f).value; $('[data-tg=coach]', f).hidden = a !== 'coach'; $('[data-tg=name]', f).hidden = !['member', 'staff'].includes(a); };
      $$('[name=about]', f).forEach((r) => { r.onchange = sync; }); sync();
      $('#cmpph', f).onclick = () => { const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' }); i.onchange = async () => { if (i.files[0]) { photo = await resizePhoto(i.files[0]); $('#cmpphn', f).textContent = '✓'; } }; i.click(); };
    },
  });
}

/* ---------- العروض والخدمات ---------- */
const OFFER_PH = ['gym', 'hall', 'food', 'yoga', 'group', 'cardio', 'arms', 'legs', 'core', 'cross'];
const offerCard = (o, member) => `<div class="offer" style="${ph(o.photo || 'gym')}"><div class="offer-b"><span class="tag ${o.kind === 'service' ? '' : 'acc'}">${icon(o.kind === 'service' ? 'heart-handshake' : 'badge-percent', 13)} ${o.kind === 'service' ? L('خدمة', 'Service') : L('عرض', 'Offer')}</span>
  <b>${esc(o.title)}</b>${o.body ? `<p>${esc(o.body)}</p>` : ''}<div class="offer-p">${o.price != null ? `<strong>${money(o.price)}</strong>` : ''}${o.old_price ? `<s class="num">${n(o.old_price)}</s>` : ''}${o.code ? `<span class="code num">${esc(o.code)}</span>` : ''}${o.until ? `<small>${L('لحد', 'Until')} ${dateAr(o.until)}</small>` : ''}</div>
  ${member ? `<button class="btn ${o.wanted ? 'ghost' : ''}" data-want="${o.id}" ${o.wanted ? 'disabled' : ''}>${icon(o.wanted ? 'circle-check' : 'hand', 16)} ${o.wanted ? L('وصل طلبك، هنكلمك', "Request sent, we'll call you") : L('أنا عايز ده', 'I want this')}</button>` : `<div class="row small"><span>${icon('users', 14)} <span class="num">${o.wants}</span> ${L('مهتم', 'interested')}</span><span><button class="link" data-oed="${o.id}">${L('تعديل', 'Edit')}</button> · <button class="link" data-odel="${o.id}">${L('إيقاف', 'Stop')}</button></span></div>`}</div></div>`;
async function offersPage() {
  const role = state.me.role, d = await api('/offers');
  if (role === 'member') {
    shell('offers', `${head(L('العروض والخدمات', 'Offers & services'), L('عروض الصالة وخدمات إضافية ليك', 'Gym offers and extra services for you'))}
      ${d.length ? `<div class="offers">${d.map((o) => offerCard(o, true)).join('')}</div>` : `<div class="card">${empty('badge-percent', L('مفيش عروض دلوقتي، هنبلغك أول ما ينزل عرض', "No offers now, we'll notify you"))}</div>`}`);
    on('[data-want]', (b) => act(() => api(`/offers/${b.dataset.want}/want`, 'POST'), L('وصل طلبك للصالة', 'Request sent')));
    return;
  }
  shell('offers', `${head(L('العروض والخدمات', 'Offers & services'), L('اعمل عرض أو خدمة، وابعته للأعضاء من التنبيهات', 'Create an offer or service, then send it from notifications'), `<button class="btn" id="newo">${icon('plus', 17)} ${L('عرض جديد', 'New offer')}</button>`)}<div class="seg navseg"><a href="#/notify" class="${location.hash.startsWith('#/notify') ? 'on' : ''}">${L('التنبيهات', 'Notifications')}</a><a href="#/offers" class="${location.hash.startsWith('#/offers') ? 'on' : ''}">${L('العروض والخدمات', 'Offers & services')}</a></div>
    ${d.requests.filter((r) => r.status !== 'done').length ? `<div class="card"><div class="ch"><h2>${icon('hand', 18)} ${L('أعضاء طالبين عروض', 'Members asking for offers')}</h2></div><div class="list">${d.requests.filter((r) => r.status !== 'done').map((r) => `<div>${who({ id: r.member_id, name: r.name, photo_v: r.photo_v }, esc(r.title), 40)}<span style="display:flex;gap:6px"><a class="ibtn" href="tel:${esc(r.phone)}">${icon('phone', 16)}</a><a class="ibtn" href="#/chat/${r.member_id}">${icon('message-circle', 16)}</a><button class="btn ghost sm" data-rdone="${r.id}">${icon('check', 14)} ${L('خلصت', 'Done')}</button></span></div>`).join('')}</div></div>` : ''}
    ${d.offers.length ? `<div class="offers">${d.offers.map((o) => offerCard(o, false)).join('')}</div>` : `<div class="card">${empty('badge-percent', L('اعمل أول عرض: مثلاً خصم 20% على التجديد، أو جلسة InBody، أو استشارة تغذية', 'Create your first offer: e.g. 20% off renewal, an InBody session or a nutrition consult'))}</div>`}`);
  on('#newo', () => offerForm());
  on('[data-oed]', (b) => offerForm(d.offers.find((o) => o.id === +b.dataset.oed)));
  on('[data-odel]', (b) => confirm(L('توقف العرض ده؟', 'Stop this offer?')) && act(() => api('/offers/' + b.dataset.odel, 'DELETE'), 'اتوقف'));
  on('[data-rdone]', (b) => act(() => api(`/offer-requests/${b.dataset.rdone}/done`, 'POST')));
}
function offerForm(o = {}) {
  form(o.id ? L('تعديل العرض', 'Edit offer') : L('عرض أو خدمة جديدة', 'New offer or service'), [
    { html: `<div class="seg"><label><input type="radio" name="kind" value="offer" ${o.kind !== 'service' ? 'checked' : ''}><span>${L('عرض / خصم', 'Offer / discount')}</span></label><label><input type="radio" name="kind" value="service" ${o.kind === 'service' ? 'checked' : ''}><span>${L('خدمة', 'Service')}</span></label></div>` },
    { name: 'title', label: L('العنوان', 'Title'), value: o.title, required: true, placeholder: L('مثال: جدّد 3 شهور وخد الرابع ببلاش', 'e.g. Renew 3 months, get the 4th free') },
    { name: 'body', label: L('التفاصيل', 'Details'), type: 'textarea', value: o.body },
    { html: `<div class="grid g2"><label>${L('السعر', 'Price')}<input name="price" type="number" step="0.01" value="${o.price ?? ''}"></label><label>${L('السعر قبل الخصم', 'Old price')}<input name="old_price" type="number" step="0.01" value="${o.old_price ?? ''}"></label></div><div class="grid g2"><label>${L('كود خصم (اختياري)', 'Discount code (optional)')}<input name="code" dir="ltr" value="${esc(o.code || '')}"></label><label>${L('ينتهي يوم', 'Ends on')}<input name="until" type="date" value="${o.until || ''}"></label></div>` },
    { html: `<div class="small muted">${L('الصورة', 'Photo')}</div><div class="pick">${OFFER_PH.map((k) => `<label><input type="radio" name="photo" value="${k}" ${(o.photo || 'gym') === k ? 'checked' : ''}><span style="${ph(k)}"></span></label>`).join('')}</div>` },
  ], (v) => api(o.id ? '/offers/' + o.id : '/offers', o.id ? 'PUT' : 'POST', v));
}

/* ---------- مركز التنبيهات: حملات + قواعد تلقائية ---------- */
const SEG = { all: ['كل الأعضاء', 'All members', 'users'], active: ['المشتركين حالياً', 'Active members', 'circle-check'], ending: ['اشتراكهم قرب يخلص', 'Ending soon', 'alarm-clock'], expired: ['اشتراكهم خلص', 'Expired', 'user-x'], absent: ['غايبين', 'Absent', 'door-open'], new: ['أعضاء جداد', 'New members', 'user-plus'], women: ['السيدات', 'Women', 'venus'], men: ['الرجال', 'Men', 'mars'], birthday: ['عيد ميلادهم الشهر ده', 'Birthday this month', 'party-popper'] };
const RULE_N = { end7: ['قبل نهاية الاشتراك بأسبوع', 'A week before plan ends', 'alarm-clock'], end1: ['قبل نهاية الاشتراك بيوم', 'A day before plan ends', 'alarm-clock'], expired: ['بعد ما الاشتراك يخلص بـ 3 أيام', '3 days after plan ends', 'user-x'], absent: ['لو غاب أسبوع', 'After a week away', 'heart'], welcome: ['أول ما يشترك عضو جديد', 'When a new member joins', 'sparkles'] };
const TEMPLATES = [
  ['خصم التجديد', 'Renewal discount', 'ending', 'جدّد دلوقتي وخد خصم 15% 🔥', 'العرض لحد آخر الأسبوع، جدّد من التطبيق بضغطة'],
  ['وحشتنا', 'We miss you', 'absent', 'وحشتنا في الصالة 💪', 'ارجع النهارده، والمدرب مستنيك بتمرين خفيف'],
  ['حصة جديدة', 'New class', 'all', 'حصة جديدة في الجدول', 'احجز مكانك من التطبيق قبل ما يخلص'],
  ['رجوع المنتهين', 'Win back', 'expired', 'ارجع بعرض مخصوص ليك', 'اشترك تاني الأسبوع ده وخد أسبوع هدية'],
  ['عيد ميلاد', 'Birthday', 'birthday', 'كل سنة وأنت طيب 🎉', 'هديتك عندنا: جلسة InBody مجانية الشهر ده'],
];
async function notifyPage(pre) {
  const role = state.me.role, owner = role === 'owner';
  const [camps, rules, offers] = await Promise.all([api('/campaigns'), owner ? api('/rules') : [], owner ? api('/offers').then((r) => r.offers) : []]);
  const segs = owner ? Object.keys(SEG) : ['all', 'active', 'ending', 'absent'];
  shell('notify', `${head(L('التنبيهات والعروض', 'Notifications & offers'), owner ? L('ابعت تنبيه لشريحة من الأعضاء، أو سيب التطبيق يبعت لوحده في الوقت الصح', 'Send to a member segment, or let the app send at the right time') : L('ابعت تنبيه لمتدربينك', 'Notify your trainees'))}${owner ? `<div class="seg navseg"><a href="#/notify" class="${location.hash.startsWith('#/notify') ? 'on' : ''}">${L('التنبيهات', 'Notifications')}</a><a href="#/offers" class="${location.hash.startsWith('#/offers') ? 'on' : ''}">${L('العروض والخدمات', 'Offers & services')}</a></div>` : ''}
    <div class="card"><div class="ch"><h2>${icon('megaphone', 18)} ${L('تنبيه جديد', 'New notification')}</h2></div>
      ${owner ? `<div class="tpls">${TEMPLATES.map((t, i) => `<button class="chip" data-tpl="${i}">${L(t[0], t[1])}</button>`).join('')}</div>` : ''}
      <form id="cmf" class="cmf">
        <div class="small muted">${L('يوصل لمين؟', 'Who gets it?')}</div>
        <div class="segs">${segs.map((k) => `<label><input type="radio" name="segment" value="${k}" ${k === (pre && segs.includes(pre) ? pre : 'all') ? 'checked' : ''}><span>${icon(SEG[k][2], 15)} ${role === 'coach' && k === 'all' ? L('كل متدربيني', 'All my trainees') : L(SEG[k][0], SEG[k][1])}</span></label>`).join('')}</div>
        <label data-days>${L('خلال كام يوم؟', 'Within how many days?')}<input name="days" type="number" min="1" max="90" value="7"></label>
        <label>${L('العنوان', 'Title')}<input name="title" required maxlength="80"></label>
        <label>${L('الرسالة', 'Message')}<textarea name="body" maxlength="400"></textarea></label>
        ${owner && offers.length ? `<label>${L('اربط عرض (العضو يقدر يطلبه بضغطة)', 'Attach an offer (one-tap request)')}<select name="offer_id"><option value="">${L('من غير عرض', 'No offer')}</option>${offers.map((o) => `<option value="${o.id}">${esc(o.title)}</option>`).join('')}</select></label>` : ''}
        <label class="row" style="gap:8px;align-items:center"><input type="checkbox" id="later" class="sw"> ${L('ابعته في ميعاد', 'Schedule')}</label><input type="datetime-local" name="send_at" hidden>
        <div class="cm-prev" id="cmprev"><div class="np"><span class="np-ic">${icon('bell', 16)}</span><div><b id="pvt">${L('العنوان', 'Title')}</b><small id="pvb"></small></div></div><span class="muted small" id="pvc"></span></div>
        <div class="actions"><button class="btn">${icon('send-horizontal', 16)} ${L('ابعت', 'Send')}</button></div>
      </form></div>
    ${owner ? `<div class="card"><div class="ch"><h2>${icon('wand-sparkles', 18)} ${L('تنبيهات تلقائية', 'Automatic notifications')}</h2><small class="muted">${L('بتتبعت لوحدها لكل عضو في وقتها', 'Sent automatically to each member at the right time')}</small></div>
      <div class="list rules">${rules.map((r) => `<div class="rule"><span class="who"><span class="stat-ic" style="margin:0">${icon(RULE_N[r.key][2])}</span><span><small>${L(RULE_N[r.key][0], RULE_N[r.key][1])}</small><b>${esc(r.title)}</b>${r.offer_id ? `<small class="acc">${icon('badge-percent', 12)} ${esc(offers.find((o) => o.id === r.offer_id)?.title || '')}</small>` : ''}</span></span><span style="display:flex;gap:8px;align-items:center"><button class="link" data-red="${r.key}">${L('تعديل', 'Edit')}</button><input type="checkbox" class="sw" data-ron="${r.key}" ${r.on ? 'checked' : ''}></span></div>`).join('')}</div></div>` : ''}
    <div class="card"><div class="ch"><h2>${icon('inbox', 18)} ${L('اللي اتبعت', 'Sent')}</h2></div>${camps.length ? `<div class="list">${camps.map((c) => `<div><span class="who"><span class="stat-ic" style="margin:0">${icon(c.offer_id ? 'badge-percent' : 'megaphone')}</span><span><b>${esc(c.title)}</b><small>${L(SEG[c.segment]?.[0] || '', SEG[c.segment]?.[1] || '')}${owner && c.by_name !== state.me.name ? ' · ' + esc(c.by_name) : ''} · ${c.sent_at ? ago(c.sent_at) : `${L('متجدول', 'Scheduled')} ${esc(c.send_at.replace('T', ' '))}`}</small></span></span>${c.sent_at ? `<span class="camp-st"><b class="num">${c.sent}</b><small>${L('وصل', 'sent')}</small><b class="num">${c.reads}</b><small>${L('قرا', 'read')}</small></span>` : `<button class="link" data-cdel="${c.id}">${L('إلغاء', 'Cancel')}</button>`}</div>`).join('')}</div>` : empty('megaphone', L('لسه ما بعتش تنبيهات', 'Nothing sent yet'))}</div>`);
  const f = $('#cmf');
  const sync = async () => {
    const seg = $('[name=segment]:checked', f).value;
    $('[data-days]', f).hidden = !['ending', 'absent', 'expired'].includes(seg);
    $('#pvt').textContent = f.title.value || L('العنوان', 'Title'); $('#pvb').textContent = f.body.value;
    const r = await api('/campaigns/preview', 'POST', { segment: seg, days: f.days.value }).catch(() => null);
    if (r) $('#pvc').innerHTML = L(`هيوصل لـ <b class="num">${r.count}</b> عضو`, `Reaches <b class="num">${r.count}</b> members`);
  };
  $$('[name=segment]', f).forEach((x) => { x.onchange = sync; }); f.days.oninput = sync; f.title.oninput = () => { $('#pvt').textContent = f.title.value || L('العنوان', 'Title'); }; f.body.oninput = () => { $('#pvb').textContent = f.body.value; };
  $('#later').onchange = (e) => { f.send_at.hidden = !e.target.checked; if (!e.target.checked) f.send_at.value = ''; };
  on('[data-tpl]', (b) => { const t = TEMPLATES[+b.dataset.tpl]; f.title.value = t[3]; f.body.value = t[4]; $(`[name=segment][value=${t[2]}]`, f).checked = true; sync(); f.title.oninput(); f.body.oninput(); });
  f.onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f));
    try { const r = await api('/campaigns', 'POST', v); toast(r.scheduled ? L('اتجدول التنبيه', 'Scheduled') : L(`اتبعت لـ ${r.sent} عضو`, `Sent to ${r.sent} members`)); route(); } catch (err) { toast(err.message); }
  };
  sync();
  on('[data-cdel]', (b) => act(() => api('/campaigns/' + b.dataset.cdel, 'DELETE'), 'اتلغى'));
  $$('[data-ron]').forEach((x) => { x.onchange = () => { const r = rules.find((y) => y.key === x.dataset.ron); api('/rules/' + r.key, 'PUT', { ...r, on: x.checked }).then(() => toast(x.checked ? L('اتشغّل', 'On') : L('اتقفل', 'Off'))); }; });
  on('[data-red]', (b) => { const r = rules.find((y) => y.key === b.dataset.red); form(L(RULE_N[r.key][0], RULE_N[r.key][1]), [{ name: 'title', label: L('العنوان', 'Title'), value: r.title, required: true }, { name: 'body', label: L('الرسالة', 'Message'), type: 'textarea', value: r.body },
    ...(offers.length ? [{ name: 'offer_id', label: L('اربط عرض', 'Attach offer'), type: 'select', value: r.offer_id || '', options: [['', L('من غير عرض', 'No offer')], ...offers.map((o) => [o.id, o.title])] }] : [])], (v) => api('/rules/' + r.key, 'PUT', { ...v, on: r.on })); });
}

/* ---------- صندوق تنبيهات العضو واختياراته ---------- */
const CAT_N = { offers: ['العروض والخصومات', 'Offers & discounts', 'badge-percent'], gym: ['أخبار الصالة', 'Gym news', 'megaphone'], coach: ['رسايل المدرب الجماعية', "Coach's group messages", 'dumbbell'] };
async function inboxPage() {
  const [r, p] = await Promise.all([api('/notifications'), api('/me/prefs')]);
  shell('inbox', `${head(L('التنبيهات', 'Notifications'), '', `<button class="btn line sm" id="rall">${icon('check', 15)} ${L('قريت الكل', 'Mark all read')}</button>`)}
    <div class="card"><div class="list inbox">${r.items.map((x) => `<a href="${esc(x.link || '#/inbox')}" class="${x.read ? '' : 'unread'}" data-nid="${x.id}"><span class="who"><span class="stat-ic" style="margin:0">${icon(x.icon || 'bell')}</span><span><b>${esc(tr(x.title))}</b>${x.body ? `<small>${esc(tr(x.body))}</small>` : ''}</span></span><small class="muted">${ago(x.created_at)}</small></a>`).join('') || empty('bell', L('مفيش تنبيهات', 'No notifications'))}</div></div>
    ${state.me.role === 'member' ? `<div class="card"><div class="ch"><h2>${icon('sliders-horizontal', 18)} ${L('عايز يوصلك إيه؟', 'What do you want to get?')}</h2></div><div class="list rem">${Object.entries(CAT_N).map(([k, c]) => `<label class="row"><span class="who"><span class="stat-ic" style="margin:0">${icon(c[2])}</span><b>${L(c[0], c[1])}</b></span><input type="checkbox" class="sw" data-cat="${k}" ${p.notif_off.includes(k) ? '' : 'checked'}></label>`).join('')}</div><p class="small muted" style="margin:8px 0 0">${L('تنبيهات الاشتراك والرسايل الشخصية بتوصل دايماً', 'Plan alerts and personal messages always arrive')}</p></div>` : ''}`);
  on('#rall', () => act(() => api('/notifications/read', 'POST', {})));
  $$('[data-nid]').forEach((a) => a.addEventListener('click', () => api('/notifications/read', 'POST', { id: +a.dataset.nid }).catch(() => {})));
  $$('[data-cat]').forEach((x) => { x.onchange = () => api('/me/prefs', 'PUT', { notif_off: $$('[data-cat]').filter((y) => !y.checked).map((y) => y.dataset.cat) }).then(() => toast(L('اتحفظ', 'Saved'))); });
}

/* ---------- فريق المدربين (المالك) ---------- */
let teamTab = null;
async function teamPage(arg) {
  const d = await api('/team'), t = state.today;
  if (arg && d.coaches.some((c) => c.id === +arg)) teamTab = +arg;
  if (!teamTab || !d.coaches.some((c) => c.id === teamTab)) teamTab = d.coaches[0]?.id || 'none';
  const c = d.coaches.find((x) => x.id === teamTab);
  const st = (ic, label, val, cls = '') => `<div class="tm-st ${cls}">${icon(ic, 16)}<b class="num">${val}</b><small>${label}</small></div>`;
  shell('team', `${head(L('فريق المدربين', 'Coaching team'), L('كل مدرب ومتدربينه، وأداؤه آخر 30 يوم', 'Each coach, their trainees and last 30 days performance'), `<a class="btn ghost" href="#/coaches">${icon('user-cog', 17)} ${L('إدارة حسابات المدربين', 'Manage coach accounts')}</a>`)}
    <div class="tabs tm-tabs">${d.coaches.map((x) => `<button class="${x.id === teamTab ? 'on' : ''}" data-tt="${x.id}">${av(x, 26)} ${esc(first(x.name))} <span class="num muted">${x.stats.members}</span>${x.members.some((m) => m.unread) ? '<i class="dot"></i>' : ''}</button>`).join('')}${d.unassigned.length ? `<button class="${teamTab === 'none' ? 'on' : ''}" data-tt="none">${icon('user-x', 16)} ${L('من غير مدرب', 'No coach')} <span class="num muted">${d.unassigned.length}</span></button>` : ''}</div>
    ${c ? `<div class="card tm-head"><div class="row">${who(c, esc(c.specialty || tr(ROLE.coach)), 56)}<span style="display:flex;gap:8px"><a class="btn sm" href="#/chat/${c.id}">${icon('message-circle', 15)} ${L('رسالة', 'Message')}</a><a class="ibtn" href="tel:${esc(c.phone)}">${icon('phone', 17)}</a></span></div>
      <div class="tm-stats">${st('users', L('متدرب', 'trainees'), c.stats.members)}${st('circle-check', L('اشتراكهم ساري', 'active'), c.stats.active)}${st('calendar-check', L('زيارة لكل متدرب', 'visits each'), c.stats.visits)}${st('dumbbell', L('جلسة تمرين', 'sessions'), c.stats.sessions)}${st('star', L('التقييم', 'rating'), c.stats.rating ?? '—')}${st('clock', L('متوسط الرد', 'avg reply'), c.stats.reply_min == null ? '—' : c.stats.reply_min < 60 ? c.stats.reply_min + L('د', 'm') : Math.round(c.stats.reply_min / 60) + L('س', 'h'), c.stats.reply_min > 240 ? 'bad' : '')}${st('flag', L('شكاوى', 'complaints'), c.stats.complaints, c.stats.complaints ? 'bad' : '')}</div></div>
      <div class="card"><div class="ch"><h2>${L('متدربين', 'Trainees of')} ${esc(first(c.name))}</h2></div><div class="list">${c.members.map((m) => memberRow(m, t, c)).join('') || empty('users', L('مفيش متدربين', 'No trainees'))}</div></div>`
      : `<div class="card"><div class="ch"><h2>${L('أعضاء من غير مدرب', 'Members without a coach')}</h2></div><div class="list">${d.unassigned.map((m) => memberRow(m, t)).join('')}</div></div>`}`);
  on('[data-tt]', (b) => { teamTab = b.dataset.tt === 'none' ? 'none' : +b.dataset.tt; teamPage(); });
  on('[data-tv]', (b) => teamChat(b.dataset.tc, b.dataset.tv));
}
const memberRow = (m, t, c) => `<div>${who(m, `${m.end_date ? (m.end_date >= t ? L('ساري لحد ', 'Active until ') + dateAr(m.end_date) : `<span class="bad">${L('خلص ', 'Ended ')}${dateAr(m.end_date)}</span>`) : L('من غير اشتراك', 'No plan')} · <span class="num">${m.visits30}</span> ${L('زيارة', 'visits')}`, 40)}
  <span style="display:flex;gap:6px;align-items:center">${c && m.msgs ? `<button class="btn ghost sm" data-tc="${c.id}" data-tv="${m.id}" title="${L('راجع المحادثة', 'Review chat')}">${icon('eye', 15)} <span class="num">${m.msgs}</span>${m.unread ? `<i class="badge num">${m.unread}</i>` : ''}</button>` : ''}<a class="ibtn" href="#/chat/${m.id}" title="${L('رسالة', 'Message')}">${icon('message-circle', 16)}</a><a class="ibtn" href="#/member/${m.id}">${icon('chevron-left', 16)}</a></span></div>`;
async function teamChat(coachId, memberId) {
  const d = await api(`/team/chat/${coachId}/${memberId}`);
  sheet(`<h2>${icon('eye', 18)} ${esc(first(d.coach.name))} ↔ ${esc(first(d.member.name))}</h2><p class="small muted">${L('مراجعة بس، الرسايل مش هتتعلّم إنها اتقرت', "Review only, messages won't be marked read")}</p>
    <div class="chat-b tc">${d.messages.map((m) => msgBubble(m, m.from_id === d.coach.id)).join('') || `<p class="muted">${L('مفيش رسايل', 'No messages')}</p>`}</div><div class="actions"><button class="btn line" data-x>${L('إغلاق', 'Close')}</button></div>`);
}

/* ---------- مهام المدرب النهارده (في رئيسية المدرب) ---------- */
async function coachTasksCard() {
  const rows = await api('/coach/tasks');
  const kinds = { chat: 'acc', new: 'warn', absent: 'bad', diet: '', ending: 'warn', pr: 'ok' };
  return `<div class="card tasks"><div class="ch"><h2>${icon('clipboard-list', 18)} ${L('مهامك النهارده', 'Your tasks today')}</h2><span class="tag ${rows.length ? 'acc' : 'ok'}"><span class="num">${rows.length}</span></span></div>
    ${rows.length ? `<div class="list">${rows.slice(0, 6).map((r) => `<a href="${r.link}" class="task">${av({ id: r.member_id, name: r.name, photo_v: r.photo_v }, 38)}<span><b>${esc(L(r.ar, r.en))}</b><small>${r.kind === 'chat' ? L(`${r.n} رسالة مستنية ردك`, `${r.n} unread`) : r.kind === 'absent' ? L(`غايب من ${r.days} يوم`, `Away ${r.days} days`) : r.kind === 'pr' ? L(`رفع ${r.w} كجم`, `Lifted ${r.w} kg`) : r.kind === 'new' ? L('عضو جديد من غير برنامج', 'New member, no plan') : r.kind === 'diet' ? L('لسه ما عندوش نظام أكل', 'No meal plan yet') : L('اشتراكه بيخلص خلال 3 أيام', 'Plan ends within 3 days')}</small></span><span class="tag ${kinds[r.kind]}">${icon(r.icon, 13)}</span></a>`).join('')}</div>${rows.length > 6 ? `<p class="small muted" style="text-align:center">+<span class="num">${rows.length - 6}</span></p>` : ''}` : empty('circle-check', L('كله تمام النهارده 👌', 'All caught up 👌'))}</div>`;
}
