// شاشات الإدارة والعمليات والتاجر
const VIEW = {};
const staff = () => ['admin', 'ops'].includes(ME.user.role), admin = () => ME.user.role === 'admin', merchant = () => ME.user.role === 'client';
const head = (title, sub, btns) => h`<div class="top"><div><h1>${title}</h1>${sub && h`<p class="mut">${sub}</p>`}</div>${btns}</div>`;
const btn = (act, icon, text, cls = '', data = {}) => h`<button class="btn ${cls}" data-act="${act}" ${raw(Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' '))}>${icon && ic(icon)}<span>${text}</span></button>`;
const place = (s) => (s.stage === 'warehouse' ? h`${s.warehouse || s.to_city}` : s.stage === 'courier' ? h`${s.courier || ''}` : s.from_city === s.to_city ? h`${s.to_area || s.to_city}` : h`${s.from_city} ← ${s.to_city}`);
const shipTable = (rows) => h`<div class="tbl"><table class="r"><thead><tr><th>المستلم</th><th>الخدمة</th><th>المكان</th><th>التحصيل</th><th>الحالة</th></tr></thead><tbody>${rows.map((s) => h`<tr data-go="#/shipments/${s.id}" tabindex="0"><td><b>${s.to_name}</b><small><span class="ltr">${s.code}</span> · <span>${s.client}</span></small></td><td>${SERVICE[s.service]}</td><td>${place(s)}</td><td>${s.cod ? mny(s.cod) : h`<span class="mut">بدون</span>`}</td><td>${stage(s)}${s.missing?.some((m) => m.blocks) && h`<small class="bad">${s.missing[0].text}</small>`}</td></tr>`)}</tbody></table></div>`;

// خريطة البلد: مكان كل شاحنة محسوب من وقت التحرك والموعد المتوقع
function map(trips) {
  const m = MAPS[ME.company.country], xy = (c) => { const [la, ln] = ME.cities[c]; return [(ln - m.x0) * m.sx, (m.y1 - la) * m.sy]; };
  const named = new Set();
  const lines = trips.map((t) => {
    const a = xy(t.from_city), b = xy(t.to_city), d0 = Date.parse(t.departed_at), d1 = Date.parse(t.eta), p = Math.min(0.96, Math.max(0.04, (Date.now() - d0) / (d1 - d0))), late = Date.now() > d1;
    named.add(t.from_city); named.add(t.to_city);
    const x = a[0] + (b[0] - a[0]) * p, y = a[1] + (b[1] - a[1]) * p;
    return h`<path class="rt ${late ? 'late' : ''}" d="M${a.join(' ')}L${b.join(' ')}"/><path class="rd ${late ? 'late' : ''}" d="M${a.join(' ')}L${x} ${y}"/><g transform="translate(${x} ${y})"><circle r="15" fill="${late ? '#cf5a3f' : '#0f6b5c'}" stroke="#fff" stroke-width="3"/><g transform="translate(-9 -9) scale(.75)" fill="none" stroke="#fff" stroke-width="2.2">${raw(ICONS.truck)}</g></g>`;
  });
  return h`<svg class="map" viewBox="-20 -20 ${m.w + 40} ${m.h + 40}" role="img" aria-label="خريطة الشاحنات على الطريق"><path class="land" d="${m.d}"/>${lines}${[...named].map((c) => { const [x, y] = xy(c); return h`<circle cx="${x}" cy="${y}" r="5" fill="#fff" stroke="#0f6b5c" stroke-width="3"/><text x="${x}" y="${y - 21}">${c}</text>`; })}</svg>`;
}

VIEW.home = async () => {
  if (merchant()) return merchantHome();
  const d = await get('/dashboard'), s = d.stages, moving = s.source + s.road + s.warehouse + s.courier, urgent = d.alerts.filter((a) => a.level !== 'low').length;
  const max = Math.max(1, ...d.week.map((x) => x.n)), sa = ME.company.country === 'SA';
  const icon = { fake: 'message-square-warning', late: 'clock', cash: 'wallet', docs: 'file-text', free: 'ship', vehicle: 'truck', service: 'wrench', ticket: 'message-square-warning' };
  return h`<div class="stack">
    <section class="hero" style="--im:url(/img/${sa ? 'truck' : 'courier'}.jpg)"><h1><span>${moving} شحنة في رحلتها الآن</span></h1><p><span>${s.delivered} وصلت اليوم</span>، <span>${urgent} تحتاج تدخل منك</span></p><div class="row wrap">${btn('newShip', 'plus', 'شحنة جديدة')}${btn('newTrip', 'truck', 'رحلة جديدة')}</div></section>
    <section class="card steps">${['source', 'road', 'warehouse', 'courier', 'delivered'].map((k) => h`<a href="#/shipments?stage=${k}"><span class="c">${ic(STAGE[k][2])}</span><b>${nf(s[k])}</b><span class="mut">${k === 'delivered' ? 'تم التسليم اليوم' : STAGE[k][0]}</span></a>`)}</section>
    <div class="grid main2">
      <div class="stack">
        <section class="card"><header><h2>آخر الشحنات</h2><a href="#/shipments">عرض الكل</a></header>${d.latest.length ? shipTable(d.latest) : empty('package', 'لسه مفيش شحنات، ابدأ بشحنة جديدة')}</section>
        <div class="grid g2">
          <section class="card"><header><h2>الشاحنات على الطريق</h2><a href="#/trips">الرحلات</a></header>${d.trips.length ? h`${map(d.trips)}<p class="mut sm">مكان الشاحنة تقديري، محسوب من وقت التحرك وموعد الوصول.</p>` : empty('truck', 'مفيش شاحنات على الطريق الآن')}</section>
          <section class="card"><header><h2>التسليم آخر 7 أيام</h2></header><div class="week">${d.week.map((x) => h`<div><b>${x.n}</b><i style="height:${Math.round(x.n / max * 68)}%"></i><span>${new Date(x.day + 'T12:00:00Z').toLocaleDateString(loc(), { weekday: 'short', timeZone: 'UTC' })}</span></div>`)}</div>
            <dl class="kv" style="margin-top:20px"><dt>تحصيل اليوم</dt><dd>${mny(d.cash)}</dd><dt>محاولات لم تنجح اليوم</dt><dd>${d.failed}</dd><dt>طلبات لم يؤكدها العميل</dt><dd>${d.unconfirmed}</dd></dl></section>
        </div>
      </div>
      <div class="stack">
        <section class="card"><header><h2>محتاج انتباهك</h2>${d.alerts.length > 0 && h`<span class="pill no">${d.alerts.length}</span>`}</header><div class="alerts">${d.alerts.length ? d.alerts.slice(0, 9).map((a) => h`<a href="${a.link}" class="${a.level}">${ic(icon[a.kind] || 'circle-alert')}<div><b>${a.title}</b><div class="mut sm">${a.detail.split(' · ').filter(Boolean).map((x, i) => h`${i > 0 && ' · '}<bdi>${x.replace(/\d{4}-\d\d-\d\d/, dd)}</bdi>`)}</div></div></a>`) : empty('circle-check', 'كل حاجة ماشية تمام')}</div></section>
        <section class="card"><header><h2>${sa ? 'مستندات السعودية' : 'مستندات مصر'}</h2></header><dl class="kv">${d.docs.map((x) => h`<dt>${x.name}</dt><dd class="${x.ok < x.all ? 'bad' : 'good'}"><span>${x.ok} من ${x.all}</span></dd>`)}</dl></section>
      </div>
    </div></div>`;
};

async function merchantHome() {
  const [d, x] = await Promise.all([get('/settlements'), get('/shipments')]), b = d.clients[0];
  return h`<div class="stack"><section class="hero" style="--im:url(/img/shelves.jpg)"><h1>رصيدك الجاهز للتحويل: ${mny(b.ready)}</h1><p>من <span>${b.count} شحنة</span> بعد خصم الشحن والضريبة</p><div class="row wrap">${btn('newShip', 'plus', 'شحنة جديدة')}${btn('importShips', 'upload', 'رفع ملف')}</div></section>
    <div class="grid g3"><div class="card kpi"><span>كاش مع المناديب</span><b>${mny(b.with_couriers)}</b></div><div class="card kpi"><span>شحنات في الطريق للعملاء</span><b>${mny(b.on_the_way)}</b></div><div class="card kpi"><span>آخر تسوية</span><b>${b.last ? dd(b.last) : '-'}</b></div></div>
    <section class="card"><header><h2>آخر الشحنات</h2><a href="#/shipments">عرض الكل</a></header>${x.rows.length ? shipTable(x.rows.slice(0, 8)) : empty('package', 'لسه مفيش شحنات، ابدأ بشحنة جديدة')}</section></div>`;
}

// ---------- الشحنات ----------
VIEW.shipments = async ([sid], p) => {
  if (sid) return shipment(sid);
  const qs = new URLSearchParams(p), pg = Number(qs.get('page') || 0), d = await get('/shipments?' + qs), st = qs.get('stage') || '';
  const link = (o) => { const n = new URLSearchParams(p); n.delete('page'); for (const k in o) o[k] ? n.set(k, o[k]) : n.delete(k); return '#/shipments?' + n; };
  return h`${head('الشحنات', h`<span>${nf(d.total)} شحنة</span>`, h`${ME.user.role !== 'warehouse' && h`${btn('importShips', 'upload', 'رفع ملف')}${btn('newShip', 'plus', 'شحنة جديدة', 'p')}`}`)}
    <div class="stack"><div class="row wrap"><form class="f1" data-search style="min-width:230px"><input name="q" type="search" value="${qs.get('q') || ''}" placeholder="ابحث برقم الشحنة أو الاسم أو الجوال" aria-label="بحث"></form>
    <select style="width:auto" data-filter="service" aria-label="الخدمة">${opts(SERVICE, qs.get('service'), 'كل الخدمات')}</select><select style="width:auto" data-filter="city" aria-label="المدينة">${opts(Object.keys(ME.cities).map((c) => [c, c]), qs.get('city'), 'كل المدن')}</select></div>
    <div class="seg" style="align-self:flex-start">${[['', 'الكل'], ['problem', 'فيها مشكلة'], ...Object.entries(STAGE).slice(0, 6).map(([k, v]) => [k, v[0]])].map(([k, l]) => h`<a href="${link({ stage: k })}" class="${st === k ? 'on' : ''}">${l}</a>`)}</div>
    <section class="card">${d.rows.length ? shipTable(d.rows) : empty('search', 'مفيش شحنات بالبحث ده')}${d.total > 50 && h`<div class="row sp" style="margin-top:14px"><button class="btn s" data-act="page" data-n="${pg - 1}" ${raw(pg ? '' : 'disabled')}>السابق</button><span class="mut">${pg * 50 + 1} - ${Math.min(d.total, pg * 50 + 50)}</span><button class="btn s" data-act="page" data-n="${pg + 1}" ${raw((pg + 1) * 50 < d.total ? '' : 'disabled')}>التالي</button></div>`}</section></div>`;
};
ACT.page = ({ n }) => { const [a, b] = location.hash.split('?'), q = new URLSearchParams(b); q.set('page', n); location.hash = a + '?' + q; };
const setFilter = (k, v) => { const [a, b] = location.hash.split('?'), q = new URLSearchParams(b); q.delete('page'); v ? q.set(k, v) : q.delete(k); location.hash = a + '?' + q; };
document.addEventListener('submit', (e) => { if (e.target.matches('[data-search]')) { e.preventDefault(); setFilter('q', e.target.q.value.trim()); } });
document.addEventListener('change', (e) => { if (e.target.dataset.filter) setFilter(e.target.dataset.filter, e.target.value); });

async function shipment(sid) {
  const s = await get('/shipments/' + sid), open = !['delivered', 'returned', 'cancelled'].includes(s.stage), own = staff() || (merchant() && s.stage === 'source'), eg = ME.company.country === 'EG';
  const msg = tr('مرحباً') + ` ${s.to_name}، ` + tr('تابع شحنتك من هنا') + `: ${trackUrl(s)}`;
  const kv = (k, v) => v && h`<dt>${k}</dt><dd>${v}</dd>`;
  return h`${head(s.code, h`<span>${SERVICE[s.service]}</span> · <span>${s.client}</span>`, h`<a class="btn" href="#/shipments">رجوع</a>${btn('label', 'printer', 'البوليصة', '', { id: s.id })}${own && open && btn('editShip', 'pencil', 'تعديل', '', { id: s.id })}<a class="btn p" target="_blank" rel="noopener" href="${wa(s.to_phone, msg)}">${ic('message-circle')}<span>رسالة تتبع</span></a>`)}
    <div class="stack">${s.missing.map((m) => h`<div class="warn ${m.blocks ? 'r' : ''}">${ic('circle-alert')}<span><b>${m.text}</b>${m.blocks && h` <span>والشحنة مش هتخرج من غيره</span>`}</span></div>`)}
    ${s.flag === 'toreturn' && h`<div class="warn r">${ic('undo-2')}<b>${s.stage === 'warehouse' ? 'سلّمها للتاجر واقفلها كمرتجع' : 'لازم ترجع المستودع ثم للتاجر'}</b></div>`}
    <div class="grid main2"><div class="stack">
      <section class="card"><header><h2>رحلة الشحنة</h2>${stage(s)}</header><ul class="tl">${s.events.map((e) => { const v = EVENT[e.kind] || [e.kind, 'circle-check'], n = e.kind === 'failed' ? REASON[e.note] : e.kind === 'rescheduled' ? dd(e.note) : e.note; return h`<li class="${['failed', 'disputed'].includes(e.kind) ? 'err' : ''}"><span class="c">${ic(v[1])}</span><div><b>${v[0]}</b>${n && h` · <span>${n}</span>`}<div class="mut sm">${dt(e.at)}${e.user && h` · <span>${e.user}</span>`}</div></div></li>`; })}${open && Object.keys(STAGE).slice(0, 5).slice(Object.keys(STAGE).indexOf(s.stage) + 1).filter((k) => s.service === 'parcel' ? k !== 'road' || s.from_city !== s.to_city : !['courier'].includes(k) && (k !== 'warehouse')).map((k) => h`<li class="todo"><span class="c">${ic(STAGE[k][2])}</span><div style="padding-top:8px" class="mut">${STAGE[k][0]}</div></li>`)}</ul></section>
      ${s.tries.length > 0 && h`<section class="card"><header><h2>محاولات التسليم</h2></header>${s.tries.map((a) => h`<div class="row sp wrap" style="padding:10px 0;border-top:1px solid var(--line)"><div><b>${REASON[a.reason]}</b><div class="mut sm"><span>${a.courier}</span> · ${dt(a.at)}</div></div><div class="row wrap">${a.distance != null ? h`<span class="mut sm">بعد المندوب عن العنوان: <b class="num">${a.distance > 999 ? nf(a.distance / 1000, 1) : a.distance}</b> <span>${a.distance > 999 ? 'كم' : 'متر'}</span></span>` : h`<span class="mut sm">مكان المندوب غير معروف</span>`}${a.suspicious ? h`<span class="pill no">مشكوك فيها</span>` : h`<span class="pill ok">المندوب كان هناك</span>`}${!!a.disputed && h`<span class="pill no">العميل اعترض</span>`}</div></div>`)}</section>`}
    </div><div class="stack">
      <section class="card"><header><h2>المستلم</h2></header><dl class="kv">${kv('الاسم', s.to_name)}${kv('الجوال', h`<a class="ltr" href="tel:${s.to_phone}">${s.to_phone}</a>`)}${kv('المدينة', s.to_city)}${kv('الحي', s.to_area)}${kv('الشارع', s.to_street)}${kv('علامة مميزة', s.landmark)}${!eg && kv('العنوان الوطني', s.nat_address && h`<span class="ltr">${s.nat_address}</span>`)}${kv('الموعد', dd(s.promised))}${kv('تأكيد العميل', s.confirmed ? 'مؤكد' : 'لم يؤكد')}${kv('رمز التسليم', !!ME.company.require_otp && s.otp)}</dl></section>
      <section class="card"><header><h2>التفاصيل</h2></header><dl class="kv">${kv('القطع', s.pieces)}${kv('الوزن', h`<span>${nf(s.weight, 1)} كجم</span>`)}${kv('المحتوى', s.content)}${kv('رقم ACID', s.acid_no && h`<span class="ltr">${s.acid_no}</span>`)}${kv('رقم الحاوية', s.container_no && h`<span class="ltr">${s.container_no}</span>`)}${kv('نهاية أيام السماح', dd(s.free_until))}${kv('التحصيل', mny(s.cod))}${kv('طريقة الدفع', PAY[s.paid_by])}${s.price != null && kv('سعر الشحن', mny(s.price + s.cod_fee))}${kv('الرحلة', s.trip)}${kv('المندوب', s.courier)}${kv('التقييم', s.rating && `${s.rating} / 5`)}${kv('ملاحظات', s.notes)}</dl></section>
      ${open && ME.user.role !== 'warehouse' && h`<div class="row wrap">${!s.confirmed && btn('confirmShip', 'check', 'العميل أكد', 's', { id: s.id })}${staff() && s.stage === 'warehouse' && btn('returnShip', 'undo-2', 'مرتجع للتاجر', 's', { id: s.id })}${(staff() ? ['source', 'warehouse'] : ['source']).includes(s.stage) && btn('cancelShip', 'x', 'إلغاء الشحنة', 's d', { id: s.id })}</div>`}
      ${ME.user.role !== 'warehouse' && btn('ticket', 'message-square-warning', 'تسجيل شكوى', 's', { id: s.id })}
    </div></div></div>`;
}
ACT.confirmShip = async ({ id }) => { await post(`/shipments/${id}/confirm`); refresh(); };
ACT.returnShip = ({ id }) => confirmBox('مرتجع للتاجر', 'سلّمت الشحنة للتاجر؟ هتتقفل وتتحسب رسوم المرتجع.', () => post(`/shipments/${id}/return`));
ACT.cancelShip = ({ id }) => confirmBox('إلغاء الشحنة', 'الشحنة هتتقفل ومش هينفع ترجع تاني.', () => post(`/shipments/${id}/cancel`), 'إلغاء الشحنة', true);
ACT.ticket = ({ id }) => ask({ title: 'تسجيل شكوى', fields: [{ k: 'text', l: 'الشكوى', type: 'area', w: 1, req: 1 }], send: (v) => post('/tickets', { ...v, shipment_id: Number(id) }) });
ACT.label = async ({ id }) => {
  const s = await get(`/shipments/${id}/label`);
  modal('البوليصة', h`<div class="label"><div class="row sp"><div><b style="font-size:20px">${s.company}</b><div>${s.client}</div></div><div class="q">${raw(s.qr)}</div></div><div style="font-size:30px;font-weight:800" class="ltr">${s.code}</div><hr style="margin:8px 0"><b style="font-size:20px">${s.to_name}</b><div class="ltr" style="text-align:start">${s.to_phone}</div><div><span>${s.to_city}</span>${s.to_area && h` · <span>${s.to_area}</span>`}${s.to_street && h` · <span>${s.to_street}</span>`}</div><div>${s.landmark}</div>${s.nat_address && h`<b class="ltr" style="font-size:19px">${s.nat_address}</b>`}<hr style="margin:8px 0"><div class="row sp"><span><span>${s.pieces} قطعة</span> · <span>${nf(s.weight, 1)} كجم</span></span><b style="font-size:20px">${s.cod ? mny(s.cod) : 'مدفوع'}</b></div></div>`, { foot: h`<button class="btn p" data-act="print">${ic('printer')}<span>طباعة</span></button>` });
};
ACT.print = () => window.print();

const shipFields = (s = {}, sa = ME.company.country === 'SA') => [
  { k: 'to_name', l: 'اسم المستلم', v: s.to_name, req: 1 }, { k: 'to_phone', l: 'جوال المستلم', v: s.to_phone, type: 'tel', req: 1 }];
const addrFields = (s = {}, sa = ME.company.country === 'SA') => [
  { k: 'to_area', l: 'الحي', v: s.to_area }, { k: 'to_street', l: 'الشارع ورقم المبنى', v: s.to_street },
  ...(sa ? [{ k: 'nat_address', l: 'العنوان الوطني المختصر', v: s.nat_address, ph: 'RQMA4821', hint: 'مطلوب للطرود: 4 حروف و4 أرقام' }] : []), { k: 'landmark', l: 'علامة مميزة', v: s.landmark, ph: 'بجوار أو أمام', w: !sa }];
const toggleService = (f) => {
  const on = () => { const v = f.service.value, set = (k, x) => { const e = $(`[data-f=${k}]`, f); if (e) e.hidden = !x; }; for (const k of ['container_no', 'acid_no', 'free_until']) set(k, v === 'container'); set('nat_address', v === 'parcel'); };
  f.service.addEventListener('change', on); on();
};
ACT.newShip = async () => {
  const L = staff() ? await get('/lists') : null, sa = ME.company.country === 'SA', cities = Object.keys(ME.cities).map((c) => [c, c]);
  if (L && !L.clients.length) { toast('أضف عميل أولاً'); location.hash = '#/clients'; return; }
  ask({ title: 'شحنة جديدة', ok: 'حفظ الشحنة', fields: [
    { k: 'service', l: 'الخدمة', opts: SERVICE, w: !L }, ...(L ? [{ k: 'client_id', l: 'العميل', opts: L.clients.map((c) => [c.id, c.name]) }] : []),
    { k: 'from_city', l: 'من', opts: cities }, { k: 'to_city', l: 'إلى', opts: cities }, ...shipFields(), ...addrFields(),
    { k: 'weight', l: 'الوزن بالكيلو', type: 'num', v: 1 }, { k: 'pieces', l: 'عدد القطع', type: 'num', v: 1 }, { k: 'cod', l: 'المطلوب تحصيله', type: 'num', ph: '0' }, { k: 'content', l: 'المحتوى' },
    { k: 'container_no', l: 'رقم الحاوية' }, ...(sa ? [] : [{ k: 'acid_no', l: 'رقم ACID', hint: '19 رقم من منصة نافذة' }]), { k: 'free_until', l: 'نهاية أيام السماح', type: 'date' }, { k: 'promised', l: 'موعد التسليم', type: 'date', min: ME.today },
    h`<div class="w cod" style="margin:0"><span>سعر الشحن المتوقع</span><b data-quote>-</b></div>`],
    setup: (f) => { toggleService(f); let t; const quote = () => { clearTimeout(t); t = setTimeout(async () => { const el = $('[data-quote]', f); try { const v = values(f), r = await post('/quote', v), fee = Number(v.cod) > 0 ? r.cod_fee : 0; paint(el, h`${mny(r.price + fee)} <small class="mut sm">+ <span>ضريبة</span></small>`); } catch (e) { el.textContent = tr(e.message); } }, 250); }; f.addEventListener('input', quote); f.addEventListener('change', quote); quote(); },
    send: (v) => post('/shipments', v), done: (r) => { toast('اتسجلت الشحنة'); location.hash = '#/shipments/' + r.id; } });
};
ACT.editShip = async ({ id }) => {
  const s = await get('/shipments/' + id), box = s.service === 'container';
  ask({ title: 'تعديل الشحنة', fields: [...shipFields(s), ...addrFields(s), { k: 'cod', l: 'المطلوب تحصيله', type: 'num', v: s.cod / 100 }, { k: 'promised', l: 'موعد التسليم', type: 'date', v: s.promised }, ...(box ? [{ k: 'container_no', l: 'رقم الحاوية', v: s.container_no }, ...(ME.company.country === 'EG' ? [{ k: 'acid_no', l: 'رقم ACID', v: s.acid_no }] : []), { k: 'free_until', l: 'نهاية أيام السماح', type: 'date', v: s.free_until }] : []), { k: 'notes', l: 'ملاحظات', type: 'area', v: s.notes, w: 1 }], send: (v) => api('PATCH', '/shipments/' + id, v) });
};
// رفع CSV: يقبل الفاصلة أو الفاصلة المنقوطة، والعناوين بالعربي
const COLS = { to_name: 'اسم المستلم', to_phone: 'الجوال', to_city: 'المدينة', to_area: 'الحي', to_street: 'الشارع', landmark: 'علامة مميزة', nat_address: 'العنوان الوطني', weight: 'الوزن', pieces: 'القطع', cod: 'التحصيل', content: 'المحتوى' };
function parseCsv(text) {
  text = text.replace(/^\uFEFF/, ''); const first = text.split('\n')[0], sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [[]]; let cell = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"') q = true; else if (c === sep) { rows.at(-1).push(cell); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); } else if (c !== '\r') cell += c; }
  rows.at(-1).push(cell);
  const [hd, ...body] = rows.filter((r) => r.some((c) => c.trim())), keys = hd.map((x) => Object.keys(COLS).find((k) => COLS[k] === x.trim() || k === x.trim()));
  for (const k of ['to_name', 'to_phone', 'to_city']) if (!keys.includes(k)) throw new Error(`عمود ناقص في الملف: ${COLS[k]}`);
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] || '').trim()]).filter(([k]) => k)));
}
const save = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
const csv = (rows) => rows.map((r) => r.map((c) => { let s = String(c ?? ''); if (/^[=+\-@]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; }).join(',')).join('\r\n');
ACT.template = () => save('shipments-template.csv', csv([Object.values(COLS), ['منى عبدالله', ME.company.country === 'SA' ? '0500000000' : '01000000000', Object.keys(ME.cities)[0], '', '', '', ME.company.country === 'SA' ? 'RQMA4821' : '', 1, 1, 250, 'ملابس']]));
ACT.importShips = async () => {
  const L = staff() ? await get('/lists') : null, cities = Object.keys(ME.cities).map((c) => [c, c]);
  ask({ title: 'رفع شحنات من ملف', ok: 'رفع', intro: h`<div class="row wrap" style="margin-bottom:16px"><p class="mut f1">نزّل النموذج، املأه في Excel، واحفظه بصيغة CSV ثم ارفعه هنا.</p>${btn('template', 'download', 'النموذج', 's')}</div>`,
    fields: [...(L ? [{ k: 'client_id', l: 'العميل', opts: L.clients.map((c) => [c.id, c.name]) }] : []), { k: 'from_city', l: 'الشحن من', opts: cities }, h`<label class="f w"><span>الملف</span><input type="file" name="file" accept=".csv,text/csv"></label>`],
    send: async (v, f) => { const file = f.file.files[0]; if (!file) throw new Error('اختر الملف'); return post('/shipments/import', { client_id: v.client_id, from_city: v.from_city, rows: parseCsv(await file.text()) }); },
    done: (r) => { refresh(); modal('نتيجة الرفع', h`<p class="b good"><span>${r.ok} شحنة اتسجلت</span></p>${r.errors.length > 0 && h`<p class="b bad" style="margin:12px 0 6px"><span>${r.errors.length} سطر محتاج تصحيح</span></p><div class="tbl" style="max-height:300px;overflow:auto"><table>${r.errors.map((e) => h`<tr><td><span>سطر ${e.row}</span></td><td>${e.error}</td></tr>`)}</table></div>`}`); } });
};

// ---------- الرحلات ----------
const TRIPS = { planned: ['مجدولة', 'wait'], road: ['على الطريق', 'out'], done: ['وصلت', 'ok'], cancelled: ['ملغاة', 'off'] };
const lateTrip = (t) => t.status === 'road' && t.eta < new Date().toISOString();
const tripPill = (t) => (lateTrip(t) ? h`<span class="pill no">متأخرة</span>` : h`<span class="pill ${TRIPS[t.status][1]}">${TRIPS[t.status][0]}</span>`);
VIEW.trips = async ([tid]) => {
  if (tid) return trip(tid);
  const r = await get('/trips');
  return h`${head('الرحلات', 'كل شاحنة وحمولتها ومصاريفها وربحها', btn('newTrip', 'plus', 'رحلة جديدة', 'p'))}<section class="card">${r.length ? h`<div class="tbl"><table class="r"><thead><tr><th>الرحلة</th><th>السائق</th><th>الحمولة</th><th>موعد الوصول</th><th>الحالة</th></tr></thead><tbody>${r.map((t) => h`<tr data-go="#/trips/${t.id}" tabindex="0"><td><b>${t.from_city} ← ${t.to_city}</b><small><span class="ltr">${t.code}</span> · <span>${nf(t.km)} كم</span></small></td><td>${t.driver}<small>${t.plate}</small></td><td>${t.status === 'done' ? h`<span class="mut">تم التفريغ</span>` : h`<span>${t.loads} شحنة</span><small><span>${nf(t.weight)} كجم</span></small>`}</td><td>${dt(t.eta)}</td><td>${tripPill(t)}</td></tr>`)}</tbody></table></div>` : empty('truck', 'لسه مفيش رحلات')}</section>`;
};
async function trip(id) {
  const t = await get('/trips/' + id), full = Math.round(t.weight / t.max_kg * 100), profit = t.revenue - t.cost, sa = ME.company.country === 'SA';
  return h`${head(h`<span>${t.from_city} ← ${t.to_city}</span>`, h`<span class="ltr">${t.code}</span> · <span>${t.driver}</span> · <span>${t.plate}</span>`, h`<a class="btn" href="#/trips">رجوع</a>${t.status !== 'cancelled' && btn('expense', 'receipt', 'مصروف', '', { id })}${t.status === 'planned' && h`${btn('cancelTrip', 'x', 'إلغاء', 'd', { id })}${btn('depart', 'truck', 'تحركت', 'p', { id })}`}${t.status === 'road' && btn('arrive', 'check', 'وصلت', 'p', { id, wh: t.warehouse || '' })}`)}
    <div class="stack"><div class="grid g4"><div class="card kpi"><span>إيراد الرحلة</span><b>${mny(t.revenue)}</b></div><div class="card kpi"><span>التكلفة</span><b>${mny(t.cost)}</b></div><div class="card kpi"><span>الربح</span><b class="${profit < 0 ? 'bad' : 'good'}">${mny(profit)}</b></div><div class="card kpi"><span>امتلاء الشاحنة</span><b>${full}%</b><div class="bar"><i style="width:${Math.min(100, full)}%"></i></div></div></div>
    ${sa && t.status === 'planned' && !t.waybill_no && h`<div class="warn r">${ic('file-text')}<b class="f1">الرحلة محتاجة رقم وثيقة النقل من بوابة نقل قبل التحرك</b>${btn('waybill', null, 'إضافة الرقم', 's', { id })}</div>`}
    <div class="grid main2"><div class="stack"><section class="card"><header><h2>الشحنات</h2>${tripPill(t)}</header>${shipTable(t.shipments)}</section>
      ${['planned', 'road'].includes(t.status) && h`<section class="card"><header><h2>حمولة للرجوع</h2></header>${t.backhaul.length ? h`<p class="mut" style="margin-bottom:8px">شحنات واقفة في مدينة الوصول ورايحة لنفس مدينة البداية، بدل ما الشاحنة ترجع فاضية.</p>${shipTable(t.backhaul)}` : h`<p class="mut">مفيش شحنات مستنية في طريق الرجوع دلوقتي.</p>`}</section>`}</div>
      <div class="stack"><section class="card"><header><h2>التفاصيل</h2></header><dl class="kv"><dt>السائق</dt><dd>${t.driver}</dd><dt>الجوال</dt><dd><a class="ltr" href="tel:${t.driver_phone}">${t.driver_phone}</a></dd><dt>الشاحنة</dt><dd><span>${t.vehicle_type}</span> · <span>${t.plate}</span></dd><dt>الملكية</dt><dd>${t.owner === 'partner' ? 'ناقل خارجي' : 'ملك الشركة'}</dd><dt>المسافة</dt><dd><span>${nf(t.km)} كم</span></dd><dt>التحرك</dt><dd>${dt(t.departed_at) || '-'}</dd><dt>الوصول المتوقع</dt><dd>${dt(t.eta)}</dd><dt>التفريغ في</dt><dd>${t.warehouse || 'موقع العميل'}</dd>${sa && h`<dt>وثيقة النقل</dt><dd class="ltr">${t.waybill_no || '-'}</dd>`}</dl></section>
      <section class="card"><header><h2>المصاريف</h2></header>${t.expenses.length || t.partner_cost ? h`<dl class="kv">${t.partner_cost > 0 && h`<dt>أجرة الناقل</dt><dd>${mny(t.partner_cost)}</dd>`}${t.expenses.map((e) => h`<dt>${EXP[e.kind]}</dt><dd>${mny(e.amount)}</dd>`)}</dl>` : h`<p class="mut">لسه مفيش مصاريف</p>`}</section></div></div></div>`;
}
ACT.expense = ({ id }) => ask({ title: 'مصروف على الرحلة', fields: [{ k: 'kind', l: 'النوع', opts: EXP }, { k: 'amount', l: 'المبلغ', type: 'num', req: 1 }, { k: 'note', l: 'ملاحظة', w: 1 }], send: (v) => post(`/trips/${id}/expenses`, v) });
ACT.waybill = ({ id }) => ask({ title: 'وثيقة النقل', fields: [{ k: 'waybill_no', l: 'رقم الوثيقة من بوابة نقل', w: 1, req: 1 }], send: (v) => api('PATCH', '/trips/' + id, v) });
ACT.depart = ({ id }) => confirmBox('بدء الرحلة', 'كل الشحنات هتتحول إلى على الطريق.', () => post(`/trips/${id}/depart`), 'الشاحنة تحركت');
ACT.arrive = ({ id, wh }) => ask({ title: 'وصول الرحلة', ok: 'تأكيد الوصول', intro: wh ? h`<p>الشحنات هتدخل <b>${wh}</b></p>` : null, fields: wh ? [] : [{ k: 'receiver', l: 'اسم من استلم البضاعة', w: 1, req: 1 }], send: (v) => post(`/trips/${id}/arrive`, v) });
ACT.cancelTrip = ({ id }) => confirmBox('إلغاء الرحلة', 'الشحنات هترجع لقائمة الانتظار.', () => post(`/trips/${id}/cancel`), 'إلغاء الرحلة', true);
ACT.newTrip = async () => {
  const [L, a, b] = await Promise.all([get('/lists'), get('/shipments?stage=source'), get('/shipments?stage=warehouse')]), cities = Object.keys(ME.cities).map((c) => [c, c]);
  if (!L.drivers.length || !L.vehicles.length) return toast('أضف سائق وشاحنة أولاً');
  const free = [...a.rows, ...b.rows].filter((s) => !s.trip_id), city = (s) => (s.stage === 'warehouse' ? L.warehouses.find((w) => w.id === s.warehouse_id)?.city : s.from_city);
  const from0 = free.find((s) => s.service !== 'parcel' && city(s) !== s.to_city) || free.find((s) => city(s) !== s.to_city);
  ask({ title: 'رحلة جديدة', ok: 'حفظ الرحلة', fields: [{ k: 'from_city', l: 'من', opts: cities, v: from0 && city(from0) }, { k: 'to_city', l: 'إلى', opts: cities, v: from0?.to_city || cities[1][0] }, { k: 'driver_id', l: 'السائق', opts: L.drivers.map((x) => [x.id, x.name]) }, { k: 'vehicle_id', l: 'الشاحنة', opts: L.vehicles.map((x) => [x.id, `${x.plate} · ${nf(x.max_kg)} كجم`]) }, { k: 'warehouse_id', l: 'التفريغ في', opts: L.warehouses.map((w) => [w.id, w.name]), blank: 'موقع العميل مباشرة' }, { k: 'partner_cost', l: 'أجرة الناقل الخارجي', type: 'num', ph: 'لو الشاحنة مش ملكك' }, ...(ME.company.country === 'SA' ? [{ k: 'waybill_no', l: 'رقم وثيقة النقل', w: 1 }] : []), h`<div class="w"><div class="row sp"><b>الشحنات المتاحة</b><span class="mut sm" data-sum></span></div><div data-list style="max-height:230px;overflow:auto"></div></div>`],
    setup: (f) => { const list = $('[data-list]', f), sum = $('[data-sum]', f);
      const total = () => { const on = [...f.querySelectorAll('[data-ship]:checked')], v = L.vehicles.find((x) => x.id === Number(f.vehicle_id.value)), kg = on.reduce((t, x) => t + Number(x.dataset.kg), 0); sum.textContent = tr(`${nf(kg)} من ${nf(v.max_kg)} كجم`); sum.className = kg > v.max_kg ? 'bad b' : 'mut sm'; };
      const draw = () => { const r = free.filter((s) => city(s) === f.from_city.value && s.to_city === f.to_city.value); paint(list, r.length ? r.map((s) => h`<label class="row" style="padding:9px 0;border-top:1px solid var(--line)"><input type="checkbox" data-ship="${s.id}" data-kg="${s.weight}"><span class="f1"><b>${s.to_name}</b><small class="sub"><span class="ltr">${s.code}</span> · <span>${s.client}</span></small></span><span class="mut"><span>${nf(s.weight)} كجم</span></span></label>`) : h`<p class="mut" style="padding:12px 0">مفيش شحنات مستنية بين المدينتين دول</p>`); const w = L.warehouses.find((x) => x.city === f.to_city.value); f.warehouse_id.value = w ? w.id : ''; total(); };
      f.from_city.addEventListener('change', draw); f.to_city.addEventListener('change', draw); f.addEventListener('change', total); draw(); },
    send: (v, f) => post('/trips', { ...v, shipments: [...f.querySelectorAll('[data-ship]:checked')].map((x) => Number(x.dataset.ship)) }), done: (r) => { toast('اتسجلت الرحلة'); location.hash = '#/trips/' + r.id; } });
};

// ---------- الأسطول ----------
VIEW.fleet = async () => {
  const r = await get('/vehicles'), soon = plus(ME.today, 30), date = (d) => (d ? h`<span class="${d < ME.today ? 'bad b' : d <= soon ? 'bad' : ''}">${dd(d)}</span>` : '-');
  return h`${head('الأسطول والصيانة', 'المستندات والصيانة وتكلفة كل شاحنة', btn('vehicle', 'plus', 'شاحنة جديدة', 'p'))}${r.length ? h`<div class="grid g2">${r.map((v) => { const p = v.service_km ? Math.min(100, Math.round(v.odometer / v.service_km * 100)) : 0; return h`<section class="card"><header><span class="av" style="background:var(--soft);color:var(--g)">${ic('truck')}</span><h2><span>${v.plate}</span><small class="sub"><span>${v.type}</span> · <span>${nf(v.max_kg)} كجم</span> · <span>${v.owner === 'partner' ? 'ناقل خارجي' : 'ملك الشركة'}</span></small></h2>${v.trip ? h`<span class="pill out">على الطريق</span>` : h`<span class="pill ok">متاحة</span>`}</header><dl class="kv"><dt>الرخصة</dt><dd>${date(v.license_exp)}</dd><dt>التأمين</dt><dd>${date(v.insurance_exp)}</dd><dt>الفحص</dt><dd>${date(v.inspection_exp)}</dd><dt>مصاريف الرحلات</dt><dd>${mny(v.spent)}</dd>${v.service_km && h`<dt>الصيانة عند</dt><dd><span>${nf(v.service_km)} كم</span></dd>`}</dl>${v.service_km && h`<div class="row sm mut" style="margin-top:12px"><div class="bar f1 ${v.odometer >= v.service_km - 500 ? 'hot' : ''}"><i style="width:${p}%"></i></div><span>العداد ${nf(v.odometer)}</span></div>`}<div style="margin-top:14px">${btn('vehicle', 'pencil', 'تعديل', 's', { id: v.id })}</div></section>`; })}</div>` : empty('truck', 'لسه مفيش شاحنات')}`;
};
ACT.vehicle = async ({ id }) => {
  const v = id ? (await get('/vehicles')).find((x) => x.id === Number(id)) : {};
  ask({ title: id ? 'تعديل الشاحنة' : 'شاحنة جديدة', fields: [{ k: 'plate', l: 'رقم اللوحة', v: v.plate, req: 1 }, { k: 'type', l: 'النوع', v: v.type, ph: 'تريلا، جامبو، دينا', req: 1 }, { k: 'max_kg', l: 'أقصى حمولة بالكيلو', type: 'num', v: v.max_kg, req: 1 }, { k: 'owner', l: 'الملكية', opts: { own: 'ملك الشركة', partner: 'ناقل خارجي' }, v: v.owner }, { k: 'license_exp', l: 'نهاية الرخصة', type: 'date', v: v.license_exp }, { k: 'insurance_exp', l: 'نهاية التأمين', type: 'date', v: v.insurance_exp }, { k: 'inspection_exp', l: 'نهاية الفحص', type: 'date', v: v.inspection_exp }, { k: 'odometer', l: 'قراءة العداد', type: 'num', v: v.odometer }, { k: 'service_km', l: 'الصيانة القادمة عند', type: 'num', v: v.service_km }, { k: 'partner_name', l: 'اسم الناقل الخارجي', v: v.partner_name }], send: (x) => api(id ? 'PUT' : 'POST', '/vehicles' + (id ? '/' + id : ''), x) });
};

// ---------- التوصيل ----------
VIEW.delivery = async () => {
  const d = await get('/delivery');
  return h`${head('التوصيل', 'وزّع الشحنات الجاهزة على المناديب', h`${staff() && btn('auto', 'route', 'توزيع تلقائي', '')}${btn('assign', 'bike', 'تسليم للمندوب', 'p')}`)}
    <div class="stack"><div class="grid g4">${d.couriers.map((c) => { const all = c.open + c.done, p = Math.round(c.cash / c.limit * 100); return h`<section class="card"><div class="row"><span class="av">${c.name[0]}</span><div class="f1"><b>${c.name}</b><div class="mut sm">${c.areas || 'بدون مناطق'}</div></div></div><div class="row sp sm" style="margin:14px 0 6px"><b><span>${c.done} من ${all}</span></b><span class="mut"><span>باقي ${c.open}</span></span></div><div class="bar"><i style="width:${all ? c.done / all * 100 : 0}%"></i></div><div class="row sp sm" style="margin-top:12px"><span class="mut">العهدة</span><b class="${p >= 100 ? 'bad' : ''}">${mny(c.cash)}</b></div></section>`; })}</div>
    <section class="card"><header><h2>جاهزة للخروج</h2><span class="pill wait">${d.ready.length}</span></header>${d.ready.length ? h`<div class="tbl"><table class="r"><thead><tr><th><label class="row"><input type="checkbox" data-all aria-label="اختيار الكل"> <span>المستلم</span></label></th><th>الحي</th><th>التحصيل</th><th>الموعد</th></tr></thead><tbody>${d.ready.map((s) => { const m = s.missing.find((x) => x.blocks); return h`<tr><td><label class="row"><input type="checkbox" name="pick" value="${s.id}" ${raw(m || s.flag === 'toreturn' ? 'disabled' : '')}><span><b>${s.to_name}</b><small><span class="ltr">${s.code}</span> · <span>${s.client}</span></small>${m && h`<small class="bad">${m.text}</small>`}${s.flag === 'toreturn' && h`<small class="bad">لازم ترجع للتاجر</small>`}</span></label></td><td>${s.to_area || '-'}</td><td>${s.cod ? mny(s.cod) : h`<span class="mut">بدون</span>`}</td><td>${s.promised ? dd(s.promised) : h`<span class="mut">بدون موعد</span>`}</td></tr>`; })}</tbody></table></div>` : empty('circle-check', 'كل الشحنات خرجت مع المناديب')}</section></div>`;
};
document.addEventListener('change', (e) => { if (e.target.matches('[data-all]')) document.querySelectorAll('input[name=pick]:not(:disabled)').forEach((x) => { x.checked = e.target.checked; }); });
ACT.auto = async () => { const r = await post('/delivery/auto'); refresh(); if (r.skipped.length) modal('نتيجة التوزيع', h`<p class="b good"><span>${r.ok} شحنة خرجت مع المناديب</span></p><p class="b bad" style="margin-top:12px"><span>${r.skipped.length} شحنة لم تخرج</span></p>${[...new Set(r.skipped)].slice(0, 20).map((x) => h`<div class="sm" style="padding:5px 0">${x}</div>`)}`); else toast(`${r.ok} شحنة خرجت مع المناديب`); };
ACT.assign = async () => {
  const ids = [...document.querySelectorAll('input[name=pick]:checked')].map((x) => Number(x.value)); if (!ids.length) return toast('اختر شحنة واحدة على الأقل');
  const L = await get('/lists');
  ask({ title: 'تسليم للمندوب', ok: 'تسليم', intro: h`<p style="margin-bottom:12px"><span>${ids.length} شحنة</span></p>`, fields: [{ k: 'courier_id', l: 'المندوب', opts: L.couriers.map((c) => [c.id, c.name]), w: 1 }], send: (v) => post('/delivery/assign', { ...v, ids }) });
};

// ---------- الفلوس ----------
VIEW.cash = async () => {
  const d = await get('/cash');
  return h`${head('عهدة المناديب', 'الكاش اللي مع كل مندوب لحد ما يورّده')}<div class="stack"><div class="grid g2">${d.couriers.map((c) => { const p = Math.round(c.cash / c.limit * 100); return h`<section class="card"><div class="row"><span class="av">${c.name[0]}</span><div class="f1"><b>${c.name}</b><div class="mut sm">الحد الأقصى ${mny(c.limit)}</div></div><b style="font-size:21px" class="${p >= 100 ? 'bad' : ''}">${mny(c.cash)}</b></div><div class="bar ${p >= 100 ? 'hot' : ''}" style="margin:14px 0"><i style="width:${Math.min(100, p)}%"></i></div>${p >= 100 && h`<p class="bad sm b" style="margin-bottom:10px">موقوف عن استلام شحنات جديدة لحد ما يورّد</p>`}${btn('handover', 'hand-coins', 'استلام العهدة', 's p', { id: c.id, name: c.name, cash: c.cash })}</section>`; })}</div>
    <section class="card"><header><h2>آخر التوريدات</h2></header>${d.handovers.length ? h`<div class="tbl"><table class="r"><thead><tr><th>المندوب</th><th>المبلغ</th><th>العجز</th><th>استلمها</th></tr></thead><tbody>${d.handovers.map((x) => h`<tr><td><b>${x.courier}</b><small>${dt(x.at)}</small></td><td>${mny(x.amount)}</td><td>${x.expected > x.amount ? h`<span class="bad b">${mny(x.expected - x.amount)}</span><small>${x.note}</small>` : h`<span class="good">مظبوط</span>`}</td><td>${x.user}</td></tr>`)}</tbody></table></div>` : empty('wallet', 'لسه مفيش توريدات')}</section></div>`;
};
ACT.handover = ({ id, name, cash }) => { if (!Number(cash)) return toast('لا توجد عهدة على هذا المندوب'); ask({ title: 'استلام العهدة', ok: 'استلمت المبلغ', intro: h`<div class="cod" style="margin-top:0"><span>${name}</span><b>${mny(cash)}</b></div>`, fields: [{ k: 'amount', l: 'المبلغ المستلم فعلاً', type: 'num', v: cash / 100, req: 1 }, { k: 'note', l: 'سبب العجز لو فيه' }], send: (v) => post('/cash/handover', { ...v, courier_id: Number(id) }) }); };
VIEW.settlements = async () => {
  const d = await get('/settlements'), mine = merchant();
  return h`${head(mine ? 'رصيدي والتسويات' : 'تسويات العملاء', mine ? 'فلوس طلباتك خطوة بخطوة' : 'فلوس كل تاجر بعد خصم الشحن، وتسوية بضغطة واحدة')}<div class="stack"><div class="grid ${mine ? '' : 'g2'}">${d.clients.map((c) => h`<section class="card"><header><h2><span>${c.name}</span><small class="sub"><span>تسوية كل ${c.settle_days} يوم</span></small></h2>${c.late && h`<span class="pill no">تأخرت</span>`}</header><div class="cod" style="margin-top:0"><span>جاهز للتحويل</span><b>${mny(c.ready)}</b></div><dl class="kv"><dt>التحصيل</dt><dd>${mny(c.cod)}</dd><dt>الشحن والضريبة</dt><dd>${mny(c.fees + c.vat)}</dd><dt>كاش مع المناديب</dt><dd>${mny(c.with_couriers)}</dd><dt>لسه في الطريق</dt><dd>${mny(c.on_the_way)}</dd></dl>${!mine && h`<div class="row wrap" style="margin-top:16px">${c.count > 0 && btn('settle', 'handshake', 'عمل تسوية', 's p', { id: c.id })}${c.bill_count > 0 && btn('bill', 'receipt', `فاتورة بـ ${c.bill_count} شحنة`, 's', { id: c.id })}</div>`}</section>`)}</div>
    <section class="card"><header><h2>التسويات السابقة</h2></header>${d.history.length ? h`<div class="tbl"><table class="r"><thead><tr><th>العميل</th><th>الصافي</th><th>الشحنات</th><th>الحالة</th></tr></thead><tbody>${d.history.map((s) => h`<tr data-go="#/settlements" ><td><b>${s.client}</b><small>${dd(s.created_at)}</small></td><td>${mny(s.net)}</td><td>${s.count}</td><td class="row">${s.status === 'paid' ? h`<span class="pill ok">اتحولت</span>` : h`<span class="pill wait">في انتظار التحويل</span>`}${btn('settleView', 'file-text', 'التفاصيل', 's', { id: s.id })}</td></tr>`)}</tbody></table></div>` : empty('handshake', 'لسه مفيش تسويات')}</section></div>`;
};
ACT.settle = async ({ id }) => { const r = await post('/settlements', { client_id: Number(id) }); refresh(); ACT.settleView(r); };
ACT.settleView = async ({ id }) => {
  const s = await get('/settlements/' + id);
  modal('كشف التسوية', h`<h3>${s.client}</h3><p class="mut">${dt(s.created_at)}${s.ref && h` · <span>رقم التحويل</span> <span class="ltr">${s.ref}</span>`}</p><div class="tbl" style="margin:14px 0"><table><thead><tr><th>الشحنة</th><th>المستلم</th><th>التحصيل</th><th>الشحن</th></tr></thead><tbody>${s.rows.map((r) => h`<tr><td class="ltr">${r.code}</td><td>${r.to_name}</td><td>${mny(r.collected)}</td><td>${mny(r.fee)}</td></tr>`)}</tbody></table></div><dl class="kv"><dt>إجمالي التحصيل</dt><dd>${mny(s.cod)}</dd><dt>الشحن والضريبة</dt><dd>${mny(s.fees)}</dd><dt>الصافي للعميل</dt><dd style="font-size:20px">${mny(s.net)}</dd></dl>`, { wide: 1, foot: h`<button class="btn" data-act="print">${ic('printer')}<span>طباعة</span></button>${admin() && s.status !== 'paid' && btn('paySettle', 'check', 'تم التحويل', 'p', { id })}` });
};
ACT.paySettle = ({ id }) => ask({ title: 'تأكيد التحويل', fields: [{ k: 'ref', l: 'رقم التحويل', w: 1, req: 1 }], send: (v) => post(`/settlements/${id}/pay`, v), done: () => { document.querySelectorAll('dialog').forEach((d) => d.close()); toast('تم الحفظ'); refresh(); } });
ACT.bill = async ({ id }) => { const r = await post('/invoices', { client_id: Number(id) }); refresh(); ACT.invoice(r); };
VIEW.invoices = async () => {
  const r = await get('/invoices');
  return h`${head('الفواتير', 'فواتير الشحن والتسويات')}<section class="card">${r.length ? h`<div class="tbl"><table class="r"><thead><tr><th>الفاتورة</th><th>الإجمالي</th><th>النوع</th><th>الحالة</th></tr></thead><tbody>${r.map((i) => h`<tr><td><b class="ltr">${i.no}</b><small><span>${i.client}</span> · ${dd(i.issued_at)}</small></td><td>${mny(i.total)}</td><td>${i.kind === 'settlement' ? 'مع تسوية' : 'فاتورة شحن'}</td><td class="row">${i.status === 'paid' ? h`<span class="pill ok">مدفوعة</span>` : h`<span class="pill wait">مستحقة</span>`}${btn('invoice', 'file-text', 'عرض', 's', { id: i.id })}</td></tr>`)}</tbody></table></div>` : empty('receipt', 'لسه مفيش فواتير')}</section>`;
};
ACT.invoice = async ({ id }) => {
  const i = await get('/invoices/' + id);
  modal('فاتورة', h`<div class="inv"><div class="row sp"><div><h2>${i.company}</h2><div class="mut">${i.company_address}</div>${i.company_vat && h`<div class="sm"><span>الرقم الضريبي</span> <span class="ltr">${i.company_vat}</span></div>`}</div>${i.qr && h`<div class="q">${raw(i.qr)}</div>`}</div><dl class="kv" style="margin:14px 0"><dt>رقم الفاتورة</dt><dd class="ltr">${i.no}</dd><dt>التاريخ</dt><dd>${dt(i.issued_at)}</dd><dt>العميل</dt><dd>${i.client}</dd></dl><div class="tbl"><table><thead><tr><th>الشحنة</th><th>الخدمة</th><th>المدينة</th><th>المبلغ</th></tr></thead><tbody>${i.rows.map((r) => h`<tr><td class="ltr">${r.code}</td><td>${r.stage === 'returned' ? 'رسوم مرتجع' : SERVICE[r.service]}</td><td>${r.to_city}</td><td>${mny(r.fee)}</td></tr>`)}</tbody></table></div><dl class="kv" style="margin-top:14px"><dt>قبل الضريبة</dt><dd>${mny(i.subtotal)}</dd><dt><span>ضريبة القيمة المضافة ${i.vat_rate}%</span></dt><dd>${mny(i.vat)}</dd><dt>الإجمالي</dt><dd style="font-size:20px">${mny(i.total)}</dd></dl></div>`, { wide: 1, foot: h`<button class="btn" data-act="print">${ic('printer')}<span>طباعة</span></button>${admin() && i.status !== 'paid' && btn('payInvoice', 'check', 'اتدفعت', 'p', { id })}` });
};
ACT.payInvoice = async ({ id }) => { await post(`/invoices/${id}/pay`); document.querySelectorAll('dialog').forEach((d) => d.close()); toast('تم الحفظ'); refresh(); };

// ---------- الشكاوى والعملاء والفريق ----------
VIEW.tickets = async () => {
  const r = await get('/tickets');
  return h`${head('الشكاوى', 'كل شكوى لها مهلة رد 7 أيام')}<div class="stack">${r.length ? r.map((t) => { const late = t.status === 'open' && t.due < ME.today; return h`<section class="card"><div class="row sp wrap"><div class="f1" style="min-width:220px"><b>${t.text}</b><div class="mut sm">${t.code && h`<a class="ltr" href="#/shipments/${t.shipment_id}">${t.code}</a> · `}<span>${t.client}</span> · <span>${{ receiver: 'من المستلم', client: 'من التاجر', staff: 'من الفريق' }[t.source]}</span></div>${t.reply && h`<p style="margin-top:8px"><span class="mut">الرد:</span> <span>${t.reply}</span></p>`}</div><div class="row">${t.status === 'closed' ? h`<span class="pill ok">تم الرد</span>` : h`<span class="pill ${late ? 'no' : 'wait'}"><span>${late ? 'تأخر الرد' : 'آخر موعد'}</span> ${dd(t.due)}</span>${staff() && btn('closeTicket', 'check', 'رد وإغلاق', 's p', { id: t.id })}`}</div></div></section>`; }) : h`<section class="card">${empty('circle-check', 'مفيش شكاوى')}</section>`}</div>`;
};
ACT.closeTicket = ({ id }) => ask({ title: 'الرد على الشكوى', ok: 'رد وإغلاق', fields: [{ k: 'reply', l: 'الرد', type: 'area', w: 1, req: 1 }], send: (v) => post(`/tickets/${id}/close`, v) });
VIEW.clients = async () => {
  const r = await get('/clients');
  return h`${head('العملاء', 'المتاجر والشركات اللي بتشحن معاك', btn('client', 'plus', 'عميل جديد', 'p'))}<section class="card">${r.length ? h`<div class="tbl"><table class="r"><thead><tr><th>العميل</th><th>الشحنات</th><th>نسبة التسليم</th><th>التسوية</th><th></th></tr></thead><tbody>${r.map((c) => { const e = c.delivered + c.returned; return h`<tr><td><b>${c.name}</b><small><span>${c.contact}</span> · <span class="ltr">${c.phone}</span></small></td><td>${nf(c.shipments)}</td><td>${e ? Math.round(c.delivered / e * 100) + '%' : '-'}</td><td><span>كل ${c.settle_days} يوم</span></td><td>${btn('client', 'pencil', 'تعديل', 's', { id: c.id })}</td></tr>`; })}</tbody></table></div>` : empty('building-2', 'أضف أول عميل')}</section>`;
};
ACT.client = async ({ id }) => {
  const c = id ? (await get('/clients')).find((x) => x.id === Number(id)) : { settle_days: 7 };
  ask({ title: id ? 'تعديل العميل' : 'عميل جديد', fields: [{ k: 'name', l: 'اسم الشركة أو المتجر', v: c.name, req: 1 }, { k: 'contact', l: 'المسؤول', v: c.contact }, { k: 'phone', l: 'الجوال', v: c.phone, type: 'tel' }, { k: 'city', l: 'المدينة', opts: Object.keys(ME.cities).map((x) => [x, x]), v: c.city }, { k: 'vat_no', l: 'الرقم الضريبي', v: c.vat_no }, { k: 'settle_days', l: 'التسوية كل كام يوم', type: 'num', v: c.settle_days }], send: (v) => api(id ? 'PUT' : 'POST', '/clients' + (id ? '/' + id : ''), v) });
};
const ROLE = { admin: 'مدير', ops: 'موظف عمليات', warehouse: 'موظف مستودع', driver: 'سائق شاحنة', courier: 'مندوب توصيل', client: 'تاجر' };
VIEW.team = async () => {
  const r = await get('/users');
  return h`${head('الفريق والصلاحيات', 'كل واحد يشوف شغله بس', btn('user', 'plus', 'حساب جديد', 'p'))}<section class="card"><div class="tbl"><table class="r"><thead><tr><th>الاسم</th><th>الوظيفة</th><th>المكان</th><th></th></tr></thead><tbody>${r.map((u) => h`<tr><td><b>${u.name}</b><small class="ltr">${u.phone}</small></td><td><span class="pill ${u.active ? 'ok' : 'off'}">${ROLE[u.role]}</span></td><td>${u.client || u.warehouse || u.areas || '-'}</td><td class="row">${u.role === 'courier' && btn('areas', 'map-pin', 'المناطق', 's', { id: u.id, v: u.areas || '' })}${u.id !== ME.user.id && btn('toggleUser', null, u.active ? 'إيقاف' : 'تفعيل', 's', { id: u.id, on: u.active ? 0 : 1 })}</td></tr>`)}</tbody></table></div></section>`;
};
ACT.areas = ({ id, v }) => ask({ title: 'مناطق المندوب', fields: [{ k: 'areas', l: 'أسماء الأحياء، بينها فاصلة', v, w: 1 }], send: (x) => api('PATCH', '/users/' + id, x) });
ACT.toggleUser = ({ id, on }) => confirmBox(Number(on) ? 'تفعيل الحساب' : 'إيقاف الحساب', Number(on) ? 'الموظف هيقدر يدخل تاني.' : 'الموظف مش هيقدر يدخل على البرنامج.', () => api('PATCH', '/users/' + id, { active: Number(on) }));
ACT.user = async () => { const L = await get('/lists'); ask({ title: 'حساب جديد', fields: [{ k: 'role', l: 'الوظيفة', opts: ROLE, w: 1 }, { k: 'name', l: 'الاسم', req: 1 }, { k: 'phone', l: 'الجوال', type: 'tel', req: 1 }, { k: 'password', l: 'كلمة سر مؤقتة', type: 'password', req: 1, hint: '8 أحرف على الأقل' }, { k: 'client_id', l: 'التاجر', opts: L.clients.map((c) => [c.id, c.name]) }, { k: 'warehouse_id', l: 'المستودع', opts: L.warehouses.map((c) => [c.id, c.name]) }, { k: 'areas', l: 'أحياء المندوب', ph: 'مثال: الملقا، حطين' }], setup: (f) => { const on = () => { for (const [k, r] of [['client_id', 'client'], ['warehouse_id', 'warehouse'], ['areas', 'courier']]) $(`[data-f=${k}]`, f).hidden = f.role.value !== r; }; f.role.addEventListener('change', on); on(); }, send: (v) => post('/users', v) }); };

// ---------- التقارير والإعدادات ----------
VIEW.reports = async (_a, p) => {
  const days = p.get('days') || 30, d = await get('/reports?days=' + days), t = d.total, all = t.delivered + t.returned, pc = (a, b) => (b ? Math.round(a / b * 100) + '%' : '-');
  const tab = (title, rows) => h`<section class="card"><header><h2>${title}</h2></header>${rows.length ? h`<div class="tbl"><table><thead><tr><th>الاسم</th><th>تم التسليم</th><th>النسبة</th><th>الإيراد</th></tr></thead><tbody>${rows.map((r) => h`<tr><td><b>${r.name}</b></td><td>${r.delivered}</td><td>${pc(r.delivered, r.delivered + r.returned)}</td><td>${mny(r.revenue)}</td></tr>`)}</tbody></table></div>` : empty('bar-chart-3', 'مفيش بيانات في الفترة دي')}</section>`;
  const rs = d.reasons.reduce((a, r) => a + r.n, 0);
  return h`${head('التقارير', null, h`<div class="seg">${[7, 30, 90].map((n) => h`<a href="#/reports?days=${n}" class="${Number(days) === n ? 'on' : ''}"><span>${n} يوم</span></a>`)}</div>${btn('exportReport', 'download', 'تنزيل', '', { days })}`)}
    <div class="stack"><div class="grid g4"><div class="card kpi"><span>نسبة التسليم</span><b>${pc(t.delivered, all)}</b></div><div class="card kpi"><span>من أول محاولة</span><b>${pc(t.first, t.delivered)}</b></div><div class="card kpi"><span>إيراد الشحن</span><b>${mny(t.revenue)}</b></div><div class="card kpi"><span>تقييم العملاء</span><b>${t.rating ? nf(t.rating, 1) : '-'} <small class="mut sm"><span>من ${t.ratings} تقييم</span></small></b></div></div>
    <div class="grid g2">${tab('العملاء', d.clients)}${tab('المناديب', d.couriers)}
    <section class="card"><header><h2>أسباب عدم التسليم</h2></header>${d.reasons.length ? d.reasons.map((r) => h`<div style="margin-bottom:14px"><div class="row sp"><span>${REASON[r.reason]}</span><b>${r.n}</b></div><div class="bar"><i style="width:${r.n / rs * 100}%"></i></div>${r.suspicious > 0 && h`<small class="bad"><span>${r.suspicious} منها مشكوك فيها</span></small>`}</div>`) : empty('circle-check', 'مفيش محاولات فاشلة')}</section>
    <section class="card"><header><h2>ربح الرحلات</h2></header>${d.trips.length ? h`<div class="tbl"><table><thead><tr><th>الرحلة</th><th>الإيراد</th><th>التكلفة</th><th>الربح</th></tr></thead><tbody>${d.trips.map((x) => h`<tr data-go="#/trips/${x.id}"><td><b>${x.from_city} ← ${x.to_city}</b><small class="ltr">${x.code}</small></td><td>${mny(x.revenue)}</td><td>${mny(x.cost)}</td><td class="b ${x.revenue < x.cost ? 'bad' : 'good'}">${mny(x.revenue - x.cost)}</td></tr>`)}</tbody></table></div>` : empty('truck', 'مفيش بيانات في الفترة دي')}</section>${tab('المدن', d.cities)}</div></div>`;
};
ACT.exportReport = async ({ days }) => { const d = await get('/reports?days=' + days), T = (a) => a.map(tr); save(`report-${days}.csv`, csv([T(['القسم', 'الاسم', 'تم التسليم', 'مرتجع', 'الإيراد']), ...[['العملاء', d.clients], ['المناديب', d.couriers], ['المدن', d.cities]].flatMap(([n, r]) => r.map((x) => [tr(n), tr(x.name), x.delivered, x.returned, x.revenue / 100]))])); };
VIEW.settings = async () => {
  const d = await get('/settings'), c = d.company, kv = (k, v) => h`<dt>${k}</dt><dd>${v}</dd>`;
  return h`${head('الأسعار والإعدادات', null, admin() && btn('rate', 'plus', 'سعر جديد', 'p'))}<div class="grid main2"><section class="card"><header><h2>أسعار الشحن</h2></header><p class="mut sm" style="margin-bottom:8px">السعر الخاص بعميل يسبق السعر العام، وسعر المدينة يسبق سعر كل المدن.</p>${d.rates.length ? h`<div class="tbl"><table class="r"><thead><tr><th>الخدمة</th><th>السعر</th><th>الكيلو الزيادة</th><th>التحصيل</th><th>المرتجع</th><th></th></tr></thead><tbody>${d.rates.map((r) => h`<tr><td><b>${SERVICE[r.service]}</b><small><span>${r.client || 'كل العملاء'}</span> · <span>${r.city || 'كل المدن'}</span></small></td><td>${mny(r.base)}<small><span>حتى ${nf(r.included_kg)} كجم</span></small></td><td>${mny(r.per_kg)}</td><td>${mny(r.cod_fee)}</td><td>${mny(r.return_fee)}</td><td>${admin() && h`<button class="btn s ic" data-act="delRate" data-id="${r.id}" aria-label="حذف السعر">${ic('trash-2')}</button>`}</td></tr>`)}</tbody></table></div>` : empty('banknote', 'أضف أول سعر عشان تقدر تسجل شحنات')}</section>
    <div class="stack"><section class="card"><header><h2>الشركة</h2>${admin() && btn('company', 'pencil', 'تعديل', 's')}</header><dl class="kv">${kv('الاسم', c.name)}${kv('النسخة', c.country === 'SA' ? 'السعودية' : 'مصر')}${kv('الرقم الضريبي', h`<span class="ltr">${c.vat_no || '-'}</span>`)}${kv('الضريبة', c.vat_rate + '%')}${kv('حد عهدة المندوب', mny(c.cod_limit))}${kv('أقصى محاولات', c.max_attempts)}${kv('مسافة التحقق من المندوب', h`<span>${c.fake_radius} متر</span>`)}${kv('رمز تسليم للعميل', c.require_otp ? 'مفعّل' : 'غير مفعّل')}</dl></section>
    <section class="card"><header><h2>المستودعات</h2>${admin() && btn('addWh', 'plus', 'إضافة', 's')}</header>${d.warehouses.map((w) => h`<div class="row" style="padding:7px 0">${ic('warehouse')}<b>${w.name}</b><span class="mut">${w.city}</span></div>`)}</section></div></div>`;
};
ACT.company = async () => { const c = (await get('/settings')).company; ask({ title: 'بيانات الشركة', fields: [{ k: 'name', l: 'اسم الشركة', v: c.name, req: 1 }, { k: 'phone', l: 'الجوال', v: c.phone, type: 'tel' }, { k: 'vat_no', l: 'الرقم الضريبي', v: c.vat_no }, { k: 'address', l: 'العنوان', v: c.address }, { k: 'vat_rate', l: 'نسبة الضريبة', type: 'num', v: c.vat_rate }, { k: 'cod_limit', l: 'حد عهدة المندوب', type: 'num', v: c.cod_limit / 100 }, { k: 'max_attempts', l: 'أقصى محاولات قبل الرجوع', type: 'num', v: c.max_attempts }, { k: 'fake_radius', l: 'مسافة التحقق بالمتر', type: 'num', v: c.fake_radius, hint: 'لو المندوب أبعد من كده وقت الفشل، المحاولة تتعلم مشكوك فيها' }, { k: 'require_otp', l: 'أمان التسليم', type: 'check', text: 'المندوب يطلب رمز من العميل قبل التسليم', v: c.require_otp, w: 1 }], send: (v) => api('PUT', '/settings', v) }); };
ACT.addWh = () => ask({ title: 'مستودع جديد', fields: [{ k: 'name', l: 'الاسم', req: 1 }, { k: 'city', l: 'المدينة', opts: Object.keys(ME.cities).map((x) => [x, x]) }], send: (v) => post('/warehouses', v) });
ACT.delRate = ({ id }) => confirmBox('حذف السعر', 'الشحنات القديمة مش هتتأثر.', () => api('DELETE', '/rates/' + id), 'حذف', true);
ACT.rate = async () => { const L = await get('/lists'); ask({ title: 'سعر جديد', intro: h`<p class="mut sm" style="margin-bottom:12px">لو فيه سعر لنفس الخدمة والعميل والمدينة، الجديد هياخد مكانه.</p>`, fields: [{ k: 'service', l: 'الخدمة', opts: SERVICE }, { k: 'client_id', l: 'العميل', opts: L.clients.map((c) => [c.id, c.name]), blank: 'كل العملاء' }, { k: 'city', l: 'المدينة', opts: Object.keys(ME.cities).map((x) => [x, x]), blank: 'كل المدن' }, { k: 'base', l: 'السعر', type: 'num', req: 1 }, { k: 'included_kg', l: 'الوزن المشمول بالكيلو', type: 'num', v: 5 }, { k: 'per_kg', l: 'سعر الكيلو الزيادة', type: 'num', v: 0 }, { k: 'cod_fee', l: 'رسوم التحصيل', type: 'num', v: 0 }, { k: 'return_fee', l: 'رسوم المرتجع', type: 'num', v: 0 }], send: (v) => post('/rates', v) }); };
