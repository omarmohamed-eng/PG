// تطبيقات الموبايل: المستودع والمندوب والسائق، ثم الدخول والتنقل
// ---------- المستودع ----------
let camera = null;
const stopCam = () => { camera?.getTracks().forEach((t) => t.stop()); camera = null; };
// قراءة بالكاميرا حيث يدعمها المتصفح، والكتابة أو قارئ الباركود يعملان دائماً
ACT.cam = async (_d, b) => {
  if (!('BarcodeDetector' in window)) return toast('المتصفح ده مش بيدعم الكاميرا، اكتب الكود أو استخدم قارئ باركود');
  const form = b.closest('form'), box = $('[data-cam]', form.parentElement);
  if (camera) { stopCam(); box.innerHTML = ''; return; }
  try { camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); } catch { return toast('اسمح للبرنامج باستخدام الكاميرا'); }
  box.innerHTML = '<video autoplay playsinline muted></video>'; const v = $('video', box); v.srcObject = camera;
  const det = new BarcodeDetector(); let last = '', at = 0;
  const loop = async () => { if (!camera || !v.isConnected) return stopCam(); try { const c = (await det.detect(v))[0]?.rawValue; if (c && (c !== last || Date.now() - at > 4000)) { last = c; at = Date.now(); form.code.value = c; form.requestSubmit(); } } catch { /* الكاميرا لسه بتفتح */ } setTimeout(loop, 250); }; loop();
};
const scanBox = (name, ph) => h`<form class="scan" data-scan="${name}"><input name="code" placeholder="${ph}" aria-label="${ph}" autocomplete="off" autocapitalize="characters"><button type="button" class="btn ic" style="min-height:56px;width:56px" data-act="cam" aria-label="فتح الكاميرا">${ic('camera')}</button><button class="btn p">تأكيد</button></form><div data-cam></div>`;
const SCAN = {};
document.addEventListener('submit', async (e) => { const k = e.target.dataset.scan; if (!k) return; e.preventDefault(); const f = e.target, code = f.code.value.trim(); if (!code) return; f.code.value = ''; try { await SCAN[k](code, f); navigator.vibrate?.(60); } catch (x) { toast(x.message); navigator.vibrate?.([80, 60, 80]); } if (f.isConnected) f.code.focus(); });
let scanned = [];
const whPick = (L) => h`<label class="f"><span>المستودع</span><select id="wh">${opts(L.warehouses.map((w) => [w.id, w.name]), localStorage.getItem('wh') || ME.user.warehouse_id)}</select></label>`;
document.addEventListener('change', (e) => { if (e.target.id === 'wh') localStorage.setItem('wh', e.target.value); });
const scanRows = () => (scanned.length ? scanned.map((s) => h`<div class="row sp" style="padding:12px 0;border-top:1px solid var(--line)"><div><b>${s.to_name}</b><small class="sub"><span class="ltr">${s.code}</span> · <span>${s.to_city}</span></small></div>${s.flag === 'toreturn' ? h`<span class="pill no">مرتجع للتاجر</span>` : h`<span class="pill ok">تم الاستلام</span>`}</div>`) : empty('scan-line', 'امسح أول شحنة'));
VIEW.receive = async () => { const L = await get('/lists'); return h`${head('استلام الشحنات', 'امسح الكود اللي على البوليصة')}<div class="stack"><section class="card stack">${whPick(L)}${scanBox('receive', 'كود الشحنة')}</section><section class="card"><header><h2>استلمت دلوقتي</h2><span class="pill ok" id="sc-n">${scanned.length}</span></header><div id="sc">${scanRows()}</div></section></div>`; };
SCAN.receive = async (code) => { const r = await post('/scan/receive', { code, warehouse_id: Number($('#wh').value) }); scanned.unshift(r); scanned = scanned.slice(0, 50); paint($('#sc'), scanRows()); $('#sc-n').textContent = scanned.length; toast(r.flag === 'toreturn' ? 'الشحنة دي لازم ترجع للتاجر' : 'تم الاستلام'); };

const ORDER = { new: ['جديد', 'wait'], picking: ['بيتجهز', 'out'], packed: ['اتغلف', 'ok'], cancelled: ['ملغي', 'off'] };
VIEW.orders = async ([id]) => {
  const r = await get('/orders'), canPick = !merchant();
  if (id && canPick) {
    const o = r.find((x) => x.id === Number(id)); if (!o) return empty('search', 'الطلب غير موجود');
    const left = o.lines.reduce((a, l) => a + l.qty - l.picked, 0), openO = ['new', 'picking'].includes(o.status);
    return h`${head(o.code, h`<span>${o.client}</span> · <span>${o.dest.to_name}</span>`, h`<a class="btn" href="#/orders">رجوع</a>`)}<div class="stack">${openO && left > 0 && h`<section class="card" data-order="${o.id}">${scanBox('pick', 'باركود الصنف')}</section>`}
      <section class="card"><header><h2>الأصناف</h2><span class="pill ${ORDER[o.status][1]}">${ORDER[o.status][0]}</span></header>${o.lines.map((l) => h`<div class="row" style="padding:13px 0;border-top:1px solid var(--line)"><span class="av" style="border-radius:13px;background:${l.picked >= l.qty ? 'var(--g)' : 'var(--soft)'};color:${l.picked >= l.qty ? '#fff' : 'var(--g)'}">${l.picked >= l.qty ? ic('check') : ic('package')}</span><div class="f1"><b>${l.name}</b><small class="sub"><span class="ltr">${l.barcode}</span>${l.bin && h` · <span>الرف</span> <b class="ltr">${l.bin.bin}</b>${l.bin.expiry && h` · <span>ينتهي</span> ${dd(l.bin.expiry)}`}`}</small></div><b style="font-size:20px" class="num">${l.picked} / ${l.qty}</b></div>`)}</section>
      ${openO && h`<button class="btn p big" data-act="pack" data-id="${o.id}" ${raw(left ? 'disabled' : '')}>${ic('boxes')}<span>${left ? `باقي ${left} قطعة` : 'تغليف وطباعة البوليصة'}</span></button>`}</div>`;
  }
  return h`${head('طلبات المتاجر', canPick ? 'السيستم بيدلك على الرف، والأقرب انتهاءً يخرج الأول' : 'الطلبات اللي بتخرج من بضاعتك المخزنة', ME.user.role !== 'warehouse' && btn('newOrder', 'plus', 'طلب جديد', 'p'))}<section class="card">${r.length ? r.map((o) => h`<div class="row sp wrap" style="padding:14px 0;border-top:1px solid var(--line)"><div class="f1" style="min-width:180px"><b class="ltr">${o.code}</b> <span class="mut">${o.client}</span><small class="sub"><span>${o.dest.to_name}</span> · <span>${o.lines.reduce((a, l) => a + l.qty, 0)} قطعة</span></small></div><span class="pill ${ORDER[o.status][1]}">${ORDER[o.status][0]}</span>${['new', 'picking'].includes(o.status) ? canPick && h`<a class="btn s p" href="#/orders/${o.id}">تجهيز</a>` : o.shipment_id && h`<a class="btn s" href="#/shipments/${o.shipment_id}"><span class="ltr">${o.ship_code}</span></a>`}${o.status === 'new' && ME.user.role !== 'warehouse' && btn('cancelOrder', 'x', 'إلغاء', 's d', { id: o.id })}</div>`) : empty('shopping-bag', 'لسه مفيش طلبات')}</section>`;
};
SCAN.pick = async (barcode, f) => { await post(`/orders/${f.closest('[data-order]').dataset.order}/pick`, { barcode, qty: 1 }); await refresh(); $('[data-scan] input')?.focus(); };
ACT.pack = async ({ id }) => { const r = await post(`/orders/${id}/pack`); await refresh(); ACT.label({ id: r.shipment_id }); };
ACT.cancelOrder = ({ id }) => confirmBox('إلغاء الطلب', 'الكمية هترجع متاحة في المخزون.', () => post(`/orders/${id}/cancel`), 'إلغاء الطلب', true);
ACT.newOrder = async () => {
  const [S, L] = await Promise.all([get('/stock'), get('/lists')]); if (!S.items.length) return toast('لا توجد أصناف في المخزون');
  const cl = [...new Map(S.items.map((i) => [i.client_id, i.client]))], cities = Object.keys(ME.cities).map((c) => [c, c]);
  ask({ title: 'طلب جديد', fields: [...(merchant() ? [] : [{ k: 'client_id', l: 'العميل', opts: cl }]), { k: 'warehouse_id', l: 'المستودع', opts: L.warehouses.map((w) => [w.id, w.name]) }, h`<div class="w" data-items></div>`, ...shipFields(), { k: 'to_city', l: 'المدينة', opts: cities }, ...addrFields(), { k: 'cod', l: 'المطلوب تحصيله', type: 'num', ph: '0' }, { k: 'weight', l: 'الوزن بالكيلو', type: 'num', v: 1 }],
    setup: (f) => { const draw = () => paint($('[data-items]', f), S.items.filter((i) => !f.client_id || i.client_id === Number(f.client_id.value)).map((i) => h`<div class="row" style="padding:8px 0"><span class="f1"><b>${i.name}</b><small class="sub"><span>الرصيد ${i.qty}</span></small></span><input style="width:90px" inputmode="numeric" data-item="${i.id}" placeholder="0" aria-label="الكمية"></div>`)); f.client_id?.addEventListener('change', draw); draw(); },
    send: (v, f) => post('/orders', { client_id: v.client_id, warehouse_id: v.warehouse_id, dest: v, lines: [...f.querySelectorAll('[data-item]')].filter((x) => Number(x.value) > 0).map((x) => ({ item_id: Number(x.dataset.item), qty: x.value })) }) });
};
VIEW.stock = async () => {
  const d = await get('/stock'), soon = plus(ME.today, 60), edit = !merchant();
  return h`${head('المخزون', 'الكميات وأماكن الرفوف وتواريخ الصلاحية', edit && h`${btn('newItem', 'plus', 'صنف جديد')}${btn('stockIn', 'download', 'استلام بضاعة', 'p')}`)}<div class="stack"><div class="grid g3">${d.items.map((i) => h`<section class="card"><div class="row sp"><div><b>${i.name}</b><small class="sub">${i.client}</small></div><div style="text-align:end"><b style="font-size:23px" class="${i.qty < i.min_qty ? 'bad' : ''}">${nf(i.qty)}</b>${i.qty < i.min_qty && h`<small class="sub bad">قرب يخلص</small>`}</div></div></section>`)}</div><section class="card"><header><h2>الرفوف</h2></header>${d.lots.length ? h`<div class="tbl"><table class="r"><thead><tr><th>الصنف</th><th>الرف</th><th>الكمية</th><th>الصلاحية</th><th></th></tr></thead><tbody>${d.lots.map((l) => h`<tr><td><b>${l.item}</b><small><span class="ltr">${l.barcode}</span> · <span>${l.warehouse}</span></small></td><td><b class="ltr">${l.bin}</b></td><td>${nf(l.qty)}</td><td>${l.expiry ? h`<span class="${l.expiry <= soon ? 'bad b' : ''}">${dd(l.expiry)}</span>` : '-'}</td><td>${edit && btn('count', 'refresh-cw', 'جرد', 's', { id: l.id, qty: l.qty, name: l.item })}</td></tr>`)}</tbody></table></div>` : empty('boxes', 'المخزون فاضي')}</section></div>`;
};
ACT.count = ({ id, qty, name }) => ask({ title: 'جرد الرف', intro: h`<p style="margin-bottom:12px"><b>${name}</b></p>`, fields: [{ k: 'qty', l: 'الكمية الموجودة فعلاً', type: 'num', v: qty, req: 1 }, { k: 'note', l: 'سبب الفرق' }], send: (v) => post(`/stock/${id}/count`, v) });
ACT.newItem = async () => { const L = await get('/lists'); ask({ title: 'صنف جديد', fields: [{ k: 'client_id', l: 'العميل', opts: L.clients.map((c) => [c.id, c.name]) }, { k: 'name', l: 'اسم الصنف', req: 1 }, { k: 'barcode', l: 'الباركود', req: 1 }, { k: 'min_qty', l: 'نبهني لو أقل من', type: 'num', v: 0 }], send: (v) => post('/items', v) }); };
ACT.stockIn = async () => { const [S, L] = await Promise.all([get('/stock'), get('/lists')]); if (!S.items.length) return toast('أضف صنف أولاً'); ask({ title: 'استلام بضاعة', fields: [{ k: 'barcode', l: 'الصنف', opts: S.items.map((i) => [i.barcode, i.name]) }, { k: 'warehouse_id', l: 'المستودع', opts: L.warehouses.map((w) => [w.id, w.name]), v: ME.user.warehouse_id }, { k: 'qty', l: 'الكمية', type: 'num', req: 1 }, { k: 'bin', l: 'مكان الرف', ph: 'A-12-03', req: 1 }, { k: 'lot', l: 'رقم الدفعة' }, { k: 'expiry', l: 'تاريخ الصلاحية', type: 'date' }], send: (v) => post('/stock/receive', v) }); };

// ---------- المندوب ----------
const hello = (sub) => h`<div class="row" style="margin-bottom:16px"><span class="av">${ME.user.name[0]}</span><div class="f1"><div class="mut sm">${ROLE[ME.user.role]}</div><h2>${ME.user.name}</h2></div>${sub}</div>`;
const mapsTo = (s) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(s.lat != null ? `${s.lat},${s.lng}` : [s.nat_address, s.to_street, s.to_area, s.to_city].filter(Boolean).join(' '))}`;
const contact = (s) => h`<div class="acts"><a class="btn" href="tel:${s.to_phone}">${ic('phone')}<span>اتصال</span></a><a class="btn" target="_blank" rel="noopener" href="${wa(s.to_phone, `${tr('مرحباً')} ${s.to_name}، ${tr('أنا المندوب ومعايا شحنتك، هوصلك بعد شوية')}: ${trackUrl(s)}`)}">${ic('message-circle')}<span>واتساب</span></a><a class="btn" target="_blank" rel="noopener" href="${mapsTo(s)}">${ic('navigation')}<span>الطريق</span></a></div>`;
const stopCard = (s, n) => h`<section class="card next"><div class="im" style="--im:url(/img/courier.jpg)"><span>المحطة التالية</span><span class="num">${n}</span></div><div class="in"><h1>${s.to_name}</h1><p class="row mut" style="margin-top:4px;align-items:flex-start">${ic('map-pin')}<span><span>${s.to_area || s.to_city}</span>${s.to_street && h` · <span>${s.to_street}</span>`}${s.landmark && h`<b class="sub" style="color:var(--ink)">${s.landmark}</b>`}${s.nat_address && h`<b class="ltr" style="color:var(--ink)">${s.nat_address}</b>`}</span></p><div class="cod"><span>المطلوب تحصيله</span><b>${s.cod ? mny(s.cod) : 'مدفوع'}</b></div>${contact(s)}<button class="btn p big" data-act="deliver" data-id="${s.id}">${ic('check')}<span>تسليم الشحنة</span></button><button class="btn big" style="margin-top:9px;min-height:48px;font-size:16px" data-act="fail" data-id="${s.id}"><span>لم يتم التسليم</span></button></div></section>`;
let stops = [];
VIEW.route = async () => {
  const d = await get('/courier'); stops = d.stops; const todo = d.stops.filter((s) => !s.flag), back = d.stops.filter((s) => s.flag), all = d.open + d.done, near = d.cash / d.limit;
  return h`${hello(h`<a href="#/mycash" class="btn s">${ic('wallet')}${mny(d.cash)}</a>`)}<div class="stack"><div><div class="row sp"><b><span>${d.done} من ${all} توصيلة</span></b><span class="mut"><span>باقي ${todo.length}</span></span></div><div class="bar" style="margin-top:7px"><i style="width:${all ? d.done / all * 100 : 0}%"></i></div></div>
    ${near >= 0.8 && h`<div class="warn ${near >= 1 ? 'r' : ''}">${ic('wallet')}<b>${near >= 1 ? 'عهدتك وصلت الحد، ورّد قبل ما تستلم شحنات جديدة' : 'عهدتك قربت من الحد، جهّز نفسك للتوريد'}</b></div>`}
    ${todo.length ? stopCard(todo[0], `${d.done + 1} / ${all}`) : h`<section class="card">${empty('circle-check', 'خلصت كل التوصيلات')}</section>`}
    ${todo.length > 1 && h`<section class="card"><header><h2>بعد كده</h2></header>${todo.slice(1).map((s) => h`<div class="row" style="padding:12px 0;border-top:1px solid var(--line)"><span class="av" style="background:var(--soft);color:var(--g)">${s.stop_no || ''}</span><div class="f1"><b>${s.to_name}</b><small class="sub"><span>${s.to_area || s.to_city}</span> · ${s.cod ? mny(s.cod) : 'مدفوع'}</small></div>${btn('openStop', null, 'فتح', 's', { id: s.id })}</div>`)}</section>`}
    ${back.length > 0 && h`<section class="card"><header><h2>ترجع المستودع</h2><span class="pill no">${back.length}</span></header>${back.map((s) => h`<div class="row sp" style="padding:12px 0;border-top:1px solid var(--line)"><div><b>${s.to_name}</b><small class="sub ltr">${s.code}</small></div>${btn('openStop', null, 'حاول تاني', 's', { id: s.id })}</div>`)}</section>`}</div>`;
};
ACT.openStop = ({ id }) => { const s = stops.find((x) => x.id === Number(id)), d = modal(s.code, stopCard(s, '')); d.addEventListener('click', (e) => { if (e.target.closest('[data-act]')) setTimeout(() => d.close()); }); };
ACT.deliver = ({ id }) => {
  const s = stops.find((x) => x.id === Number(id)), otp = ME.company.require_otp;
  ask({ title: 'تسليم الشحنة', ok: 'تم التسليم', intro: s.cod ? h`<div class="cod" style="margin-top:0"><span>${s.to_name}</span><b>${mny(s.cod)}</b></div><p class="b" style="margin-bottom:8px">دفع بإيه؟</p><div class="pick" style="margin-bottom:16px">${ME.payments.map((p, i) => h`<label><input type="radio" name="paid_by" value="${p}" ${raw(i ? '' : 'checked')}><span>${PAY[p]}</span></label>`)}</div>` : h`<p style="margin-bottom:14px">الشحنة مدفوعة، مفيش تحصيل.</p>`, fields: [...(otp ? [{ k: 'otp', l: 'رمز التسليم من العميل', type: 'num', req: 1, w: 1 }] : []), { k: 'receiver', l: 'مين استلم؟', v: s.to_name, w: 1 }], send: (v) => post(`/shipments/${id}/deliver`, v), done: () => { toast('تم التسليم'); refresh(); } });
};
ACT.fail = ({ id }) => ask({ title: 'لم يتم التسليم', ok: 'حفظ', intro: h`<p class="mut" style="margin-bottom:14px">مكانك الحالي بيتسجل مع المحاولة، عشان يثبت إنك كنت عند العميل.</p><div class="pick" style="margin-bottom:14px">${Object.entries(REASON).map(([k, l], i) => h`<label><input type="radio" name="reason" value="${k}" ${raw(i ? '' : 'checked')}><span>${l}</span></label>`)}</div>`, fields: [{ k: 'promised', l: 'الموعد الجديد', type: 'date', v: plus(ME.today, 1), min: plus(ME.today, 1), w: 1 }], setup: (f) => { const on = () => { $('[data-f=promised]', f).hidden = values(f).reason !== 'postponed'; }; f.addEventListener('change', on); on(); }, send: async (v) => post(`/shipments/${id}/fail`, { ...v, ...(await where()) }), done: (r) => { toast(r.suspicious ? 'اتسجلت، بس مكانك بعيد عن العنوان أو غير معروف' : 'اتسجلت المحاولة'); refresh(); } });
VIEW.mycash = async () => {
  const d = await get('/courier'), by = {}; for (const s of d.delivered) if (s.cod) by[s.paid_by] = (by[s.paid_by] || 0) + s.collected;
  return h`${head('العهدة', 'الكاش اللي لازم تورّده للشركة')}<div class="stack"><section class="card"><div class="mut">معاك دلوقتي</div><b style="font-size:34px">${mny(d.cash)}</b><div class="bar ${d.cash >= d.limit ? 'hot' : ''}" style="margin:10px 0 6px"><i style="width:${Math.min(100, d.cash / d.limit * 100)}%"></i></div><div class="mut sm">الحد الأقصى ${mny(d.limit)}</div></section><section class="card"><header><h2>تحصيل اليوم</h2></header>${Object.keys(by).length ? h`<dl class="kv">${Object.entries(by).map(([k, v]) => h`<dt>${PAY[k]}</dt><dd>${mny(v)}</dd>`)}</dl>` : h`<p class="mut">لسه مفيش تحصيل</p>`}</section><section class="card"><header><h2>اتسلمت اليوم</h2><span class="pill ok">${d.delivered.length}</span></header>${d.delivered.map((s) => h`<div class="row sp" style="padding:10px 0;border-top:1px solid var(--line)"><div><b>${s.to_name}</b><small class="sub">${tm(s.closed_at)}</small></div>${s.cod ? mny(s.collected) : h`<span class="mut">مدفوع</span>`}</div>`)}</section></div>`;
};

// ---------- السائق ----------
VIEW.drive = async ([id]) => {
  const r = await get('/trips'), cur0 = id ? { id } : r.find((t) => t.status === 'road') || r.filter((t) => t.status === 'planned').at(-1);
  if (!cur0) return h`${hello()}<section class="card">${empty('truck', 'مفيش رحلة ليك دلوقتي')}</section>`;
  const t = await get('/trips/' + cur0.id), sa = ME.company.country === 'SA', left = Math.max(0, Date.parse(t.eta) - Date.now()), p = t.status === 'road' ? Math.min(100, Math.max(3, (Date.now() - Date.parse(t.departed_at)) / (Date.parse(t.eta) - Date.parse(t.departed_at)) * 100)) : t.status === 'done' ? 100 : 0;
  return h`${hello(tripPill(t))}<div class="stack"><section class="card next"><div class="im" style="--im:url(/img/truck.jpg)"><span>${t.from_city} ← ${t.to_city}</span><span>${nf(t.km)} كم</span></div><div class="in"><div class="bar"><i style="width:${p}%"></i></div><div class="row sp" style="margin:12px 0"><div><small class="sub">الوصول المتوقع</small><b>${dt(t.eta)}</b></div>${t.status === 'road' && h`<div style="text-align:end"><small class="sub">الوقت الباقي</small><b class="${left ? '' : 'bad'}">${left ? h`<span>${Math.floor(left / 36e5)} ساعة و ${Math.round(left % 36e5 / 6e4)} دقيقة</span>` : 'فات الموعد'}</b></div>`}</div>
    <div class="acts" style="grid-template-columns:1fr 1fr"><a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${ME.cities[t.to_city].join(',')}">${ic('navigation')}<span>الطريق</span></a>${t.status !== 'cancelled' && btn('expense', 'fuel', 'مصروف', '', { id: t.id })}</div>
    ${t.status === 'planned' && h`${sa && !t.waybill_no && h`<div class="warn r" style="margin-bottom:10px">${ic('file-text')}<b class="f1">محتاج رقم وثيقة النقل</b>${btn('waybill', null, 'إضافة', 's', { id: t.id })}</div>`}<button class="btn p big" data-act="depart" data-id="${t.id}">${ic('truck')}<span>بدء الرحلة</span></button>`}${t.status === 'road' && h`<button class="btn p big" data-act="arrive" data-id="${t.id}" data-wh="${t.warehouse || ''}">${ic('check')}<span>وصلت</span></button>`}</div></section>
    <section class="card"><header><h2>الحمولة</h2><span class="mut"><span>${nf(t.weight)} كجم</span></span></header>${t.shipments.map((s) => h`<div class="row sp" style="padding:11px 0;border-top:1px solid var(--line)"><div><b>${s.to_name}</b><small class="sub"><span class="ltr">${s.code}</span> · <span>${s.pieces} قطعة</span></small></div><span class="mut"><span>${nf(s.weight)} كجم</span></span></div>`)}</section>
    <section class="card"><header><h2>المصاريف</h2></header>${t.expenses.length ? h`<dl class="kv">${t.expenses.map((e) => h`<dt>${EXP[e.kind]}</dt><dd>${mny(e.amount)}</dd>`)}</dl>` : h`<p class="mut">لسه مفيش مصاريف</p>`}</section></div>`;
};
VIEW.mytrips = async () => { const r = await get('/trips'); return h`${head('رحلاتي')}<section class="card">${r.length ? r.map((t) => h`<a href="#/drive/${t.id}" class="row sp" style="padding:13px 0;border-top:1px solid var(--line);color:inherit"><div><b>${t.from_city} ← ${t.to_city}</b><small class="sub"><span class="ltr">${t.code}</span> · ${dd(t.eta)}</small></div>${tripPill(t)}</a>`) : empty('truck', 'لسه مفيش رحلات')}</section>`; };

// ---------- حسابي ----------
VIEW.account = async () => h`${head('حسابي')}<div class="stack"><section class="card"><div class="row"><span class="av">${ME.user.name[0]}</span><div><b>${ME.user.name}</b><small class="sub"><span>${ROLE[ME.user.role]}</span> · <span>${ME.company.name}</span></small></div></div></section>${!!ME.company.demo && demoSwitch()}<div class="row wrap">${btn('lang', 'languages', LANG === 'ar' ? 'English' : 'العربية')}${!ME.company.demo && btn('password', 'key-round', 'تغيير كلمة السر')}${btn('logout', 'log-out', 'خروج', 'd')}</div></div>`;
ACT.password = () => ask({ title: 'تغيير كلمة السر', fields: [{ k: 'old', l: 'كلمة السر الحالية', type: 'password', w: 1, req: 1 }, { k: 'password', l: 'كلمة السر الجديدة', type: 'password', w: 1, req: 1, hint: '8 أحرف على الأقل' }], send: (v) => post('/me/password', v) });
ACT.lang = () => { setLang(LANG === 'ar' ? 'en' : 'ar'); boot(); };
ACT.logout = async () => { await post('/logout'); ME = null; scanned = []; location.hash = ''; boot(); };

// ---------- الدخول ----------
let demo = false, land = localStorage.getItem('land') || 'EG';
const RICON = { admin: 'layout-dashboard', ops: 'route', warehouse: 'warehouse', driver: 'truck', courier: 'bike', client: 'shopping-bag' };
const demoSwitch = () => h`<section class="card"><header><h2>جرّب دور تاني</h2></header>${demoPick()}</section>`;
const demoPick = () => h`<div class="seg" style="margin-bottom:14px">${[['EG', 'نسخة مصر'], ['SA', 'نسخة السعودية']].map(([k, l]) => h`<button type="button" data-act="land" data-k="${k}" class="${land === k ? 'on' : ''}">${l}</button>`)}</div><div class="roles">${Object.entries(ROLE).map(([k, l]) => h`<button type="button" data-act="demo" data-role="${k}">${ic(RICON[k])}<span>${l}</span></button>`)}</div>`;
ACT.land = ({ k }) => { land = k; localStorage.setItem('land', k); boot.redraw(); };
ACT.demo = async ({ role }) => { await post('/demo-login', { country: land, role }); scanned = []; location.hash = ''; await boot(); };
let mode = 'login';
ACT.mode = ({ m }) => { mode = m; login(); };
function login() {
  document.body.className = '';
  const reg = mode === 'register', box = $('#app');
  paint(box, h`<div class="auth"><div class="ph"><h1>شحنتك من المصدر لحد باب العميل</h1><p>شاحنات ومستودعات وتوصيل وتحصيل في برنامج واحد، بنسخة لمصر ونسخة للسعودية.</p></div><div class="bx"><div class="row sp" style="margin-bottom:22px"><div class="brand" style="padding:0">${ic('route')}<span>دربك</span></div>${btn('lang', 'languages', LANG === 'ar' ? 'English' : 'العربية', 's')}</div>
    ${demo && !reg && h`<h2 style="margin-bottom:10px">جرّب البرنامج</h2>${demoPick()}<p class="mut sm" style="margin:10px 0 26px">الأسماء والأرقام في التجربة وهمية.</p>`}
    <h2 style="margin-bottom:14px">${reg ? 'حساب شركة جديد' : 'دخول'}</h2><form id="auth" class="stack" style="gap:13px" novalidate>${reg ? [field({ k: 'country', l: 'البلد', opts: { EG: 'مصر', SA: 'السعودية' } }), field({ k: 'company', l: 'اسم الشركة' }), field({ k: 'name', l: 'اسمك' })] : ''}${field({ k: 'phone', l: 'رقم الجوال', type: 'tel' })}<label class="f"><span>كلمة السر</span><input name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}"></label><div class="err-box" role="alert" style="margin:0" hidden></div><button class="btn p big">${reg ? 'إنشاء الحساب' : 'دخول'}</button></form><p style="margin-top:16px;text-align:center"><a href="#" data-act="mode" data-m="${reg ? 'login' : 'register'}">${reg ? 'عندي حساب' : 'شركة جديدة؟ افتح حساب'}</a></p></div></div>`);
  $('#auth').addEventListener('submit', async (e) => { e.preventDefault(); const er = $('.err-box'); er.hidden = true; try { await post(reg ? '/register' : '/login', values(e.target)); mode = 'login'; location.hash = ''; await boot(); } catch (x) { er.hidden = false; er.textContent = tr(x.message); } });
}

// ---------- التنقل ----------
const NAV = {
  staff: [[null, [['home', 'layout-dashboard', 'الرئيسية'], ['shipments', 'package', 'الشحنات'], ['delivery', 'bike', 'التوصيل'], ['trips', 'truck', 'الرحلات'], ['fleet', 'wrench', 'الأسطول والصيانة']]], ['المستودع', [['receive', 'scan-line', 'استلام الشحنات'], ['orders', 'shopping-bag', 'طلبات المتاجر'], ['stock', 'boxes', 'المخزون']]], ['الفلوس', [['cash', 'wallet', 'عهدة المناديب'], ['settlements', 'handshake', 'تسويات العملاء'], ['invoices', 'receipt', 'الفواتير']]], ['الشركة', [['clients', 'building-2', 'العملاء'], ['tickets', 'message-square-warning', 'الشكاوى'], ['reports', 'bar-chart-3', 'التقارير'], ['team', 'users', 'الفريق'], ['settings', 'settings', 'الأسعار والإعدادات'], ['account', 'user', 'حسابي']]]],
  client: [[null, [['home', 'layout-dashboard', 'الرئيسية'], ['shipments', 'package', 'الشحنات'], ['settlements', 'wallet', 'رصيدي'], ['orders', 'shopping-bag', 'طلبات المخزن'], ['stock', 'boxes', 'المخزون'], ['invoices', 'receipt', 'الفواتير'], ['tickets', 'message-square-warning', 'الشكاوى'], ['account', 'user', 'حسابي']]]],
  warehouse: [['receive', 'scan-line', 'استلام'], ['orders', 'shopping-bag', 'تجهيز'], ['stock', 'boxes', 'المخزون'], ['delivery', 'bike', 'التوزيع'], ['account', 'user', 'حسابي']],
  courier: [['route', 'route', 'خط السير'], ['mycash', 'wallet', 'العهدة'], ['account', 'user', 'حسابي']],
  driver: [['drive', 'truck', 'رحلتي'], ['mytrips', 'route', 'كل الرحلات'], ['account', 'user', 'حسابي']],
};
const nav = () => (staff() ? NAV.staff : NAV[ME.user.role]), isApp = () => ['warehouse', 'courier', 'driver'].includes(ME.user.role);
const flat = () => (isApp() ? nav() : nav().flatMap((g) => g[1])).filter(([k]) => k !== 'team' || admin());
function shell() {
  document.body.className = isApp() ? 'always' : '';
  const link = ([k, i, l]) => h`<a href="#/${k}" data-nav="${k}">${ic(i)}<span>${l}</span></a>`;
  if (isApp()) return paint($('#app'), h`<main class="app" id="view"></main><nav class="tabs-b">${flat().map(link)}</nav>`);
  paint($('#app'), h`<div class="shell"><aside class="side"><div class="brand">${ic('route')}<span class="f1">دربك</span><button class="btn ic s" data-act="menu" data-close id="mx" aria-label="إغلاق القائمة">${ic('x')}</button></div><nav>${nav().map(([t, l]) => h`${t && h`<p>${t}</p>`}${l.filter(([k]) => k !== 'team' || admin()).map(link)}`)}</nav><div class="me"><span class="av">${ME.user.name[0]}</span><div><b>${ME.user.name}</b><div class="mut sm">${ME.company.name}</div></div><button class="btn ic s" data-act="lang" aria-label="تغيير اللغة">${ic('languages')}</button></div></aside><main class="main" id="view"></main></div><nav class="tabs-b">${flat().slice(0, 4).map(link)}<button data-act="menu">${ic('menu')}<span>المزيد</span></button></nav>`);
}
ACT.menu = () => $('.side').classList.toggle('open');
let seq = 0;
async function route(quiet) {
  if (!ME) return; stopCam();
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?'), seg = path.split('/'), ok = flat().map((x) => x[0]);
  let k = seg[0]; if (k !== 'shipments' || !ME || isApp()) { if (!ok.includes(k) && !(k === 'shipments' && ME.user.role === 'warehouse')) k = ok[0]; }
  const my = ++seq, v = $('#view');
  document.querySelectorAll('[data-nav]').forEach((a) => { a.classList.toggle('on', a.dataset.nav === k); a.toggleAttribute('aria-current', a.dataset.nav === k); }); $('.side')?.classList.remove('open');
  try { const html = await VIEW[k](seg.slice(1), new URLSearchParams(query)); if (my !== seq) return; const y = scrollY; paint(v, h`<div class="${quiet ? '' : 'fade'}">${html}</div>`); scrollTo(0, quiet ? y : 0); document.title = `${tr('دربك')} · ${$('h1', v)?.textContent || ''}`; }
  catch (e) { if (my !== seq) return; if (e.status === 401) { ME = null; return login(); } paint(v, h`<section class="card">${empty('circle-alert', e.message)}<div style="text-align:center"><button class="btn" data-act="retry">حاول تاني</button></div></section>`); }
}
ACT.retry = () => route();
refresh = () => route(true);
boot.redraw = () => (ME ? refresh() : login());
async function boot() {
  try { demo = (await get('/public')).demo; ME = await get('/me'); land = ME.company.country; } catch (e) { ME = null; if (e.status !== 401) { paint($('#app'), h`<div class="app">${empty('circle-alert', e.message)}<button class="btn big" data-act="reload">حاول تاني</button></div>`); return; } return login(); }
  shell(); await route(); locate();
}
ACT.reload = () => location.reload();
// مكان المندوب والسائق كل دقيقتين والبرنامج مفتوح فقط
let locT;
function locate() { clearInterval(locT); if (!['courier', 'driver'].includes(ME?.user.role) || ME.company.demo) return; const f = async () => { const l = await where(); if (l.lat && ME) post('/me/location', l).catch(() => {}); }; f(); locT = setInterval(f, 120000); }
addEventListener('hashchange', () => { document.querySelectorAll('dialog').forEach((d) => d.close()); route(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
