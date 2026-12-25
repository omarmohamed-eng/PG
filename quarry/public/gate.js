import { $, $$, esc, ic, n, egp, unit, PAY, api, toast, modal, form, busy, time, table, Offline, latin, waLink, copy, cairoDay, SA, closeModal, shortDay, askVoid } from './ui.js';

const QK = 'metr-queue';
export const queue = { all: () => JSON.parse(localStorage.getItem(QK) || '[]'), save: (q) => localStorage.setItem(QK, JSON.stringify(q)) };
let syncing;
// البونات المحفوظة على الجهاز بتترفع أول ما النت يرجع، ورقمها الفريد يمنع التكرار
export async function sync(S, after) {
  if (syncing || !S.boot) return; const mine = queue.all().filter((x) => x.user === S.boot.user.id); if (!mine.length) return;
  syncing = true; let done = 0;
  try {
    for (const x of mine) {
      let error = null;
      try { await api('/tickets', x.body); } catch (e) { if (e instanceof Offline || e.status === 401 || e.status >= 500 || e.status === 429) break; error = e.message; }
      queue.save(error ? queue.all().map((k) => (k.body.uuid === x.body.uuid ? { ...k, error } : k)) : queue.all().filter((k) => k.body.uuid !== x.body.uuid)); if (!error) done++;
    }
  } finally { syncing = false; }
  if (done) { toast(`اترفع ${done} بون كان محفوظ على الجهاز`); after?.(); }
}
const key = (p) => latin(p).replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/[\s\-_.ـ]/g, '').toUpperCase();
const fresh = () => ({ uuid: crypto.randomUUID?.() || String(Date.now()) + Math.random(), measure: 'scale', pay: 'cash', plate: '', driver: '', gross: '', tare: '', l: '', w: '', h: '', qty: '', price: '', haul: '', paid: '', buyer: '', customer_id: '', order_id: '', material_id: null });
let T = fresh(), port;

export async function gate(S, el) {
  const B = S.boot, boss = ['owner', 'accountant'].includes(B.user.role), M = B.materials;
  if (!T.material_id && M[0]) T.material_id = M[0].id;
  const cur = () => {
    const m = M.find((x) => x.id === T.material_id); if (!m) return {};
    const f = (k) => Number(latin(T[k]).trim() || 0), o = B.orders.find((x) => x.id === Number(T.order_id));
    let kg = 0, m3 = 0; if (T.measure === 'scale') { kg = f('gross') - f('tare'); m3 = f('gross') && f('tare') && kg > 0 ? kg / 1000 / m.density : 0; } else if (T.measure === 'box') m3 = f('l') * f('w') * f('h'); else m3 = m.unit === 'ton' ? f('qty') / m.density : f('qty');
    m3 = Number(m3.toFixed(3)); const qty = m.unit === 'ton' ? Number((kg > 0 ? kg / 1000 : m3 * m.density).toFixed(3)) : m3;
    const sp = B.prices.find((p) => p.customer_id === Number(T.customer_id) && p.material_id === m.id), list = o ? o.price : sp ? sp.price : m.price, price = T.price ? Math.round(f('price') * 100) : list;
    const amount = Math.round(qty * price), haul = Math.round(f('haul') * 100), vat = Math.round((amount + haul) * m.vat / 100);
    return { m, kg, m3, qty, price, list, haul, vat, total: amount + haul + vat, order: o };
  };
  if (!M.length) { el.innerHTML = `<div class="card empty">${ic('package', 30)}ضيف الخامات وأسعارها من التخصيص الأول</div>`; return; }
  const orders = () => B.orders.filter((o) => o.customer_id === Number(T.customer_id) && o.material_id === T.material_id);
  el.innerHTML = `<div class="head"><h1>البوابة والميزان</h1><div class="row"><button class="btn line s" id="sc">${ic('scale')}${port ? 'الميزان متوصل' : 'وصّل الميزان'}</button></div></div>
  <div class="gate"><div class="stack"><div class="card stack">
    <div class="form"><label class="f"><span>نمرة العربية</span><input class="in" id="plate" data-k="plate" list="pl" value="${esc(T.plate)}" autocomplete="off" style="font-weight:700;font-size:20px"></label><datalist id="pl">${B.trucks.slice(0, 200).map((t) => `<option value="${esc(t.plate)}">${esc(t.driver || '')}</option>`).join('')}</datalist>
    <label class="f"><span>السواق</span><input class="in" id="driver" data-k="driver" value="${esc(T.driver)}" autocomplete="off"></label></div>
    <div><h3 style="margin-bottom:8px">الخامة</h3><div class="mats" id="mats"></div></div>
    <div><div class="row sp wrap" style="margin-bottom:10px"><h3>الكمية</h3><div class="chips" id="ms"></div></div><div id="meas"></div></div></div>
    <div class="card stack"><div class="form"><label class="f"><span>العميل</span><select class="in" id="cust" data-k="customer_id"><option value="">عميل نقدي</option>${B.customers.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select><div class="hint" id="left"></div></label><label class="f" id="bw"><span>اسم المشتري، اختياري</span><input class="in" data-k="buyer" value="${esc(T.buyer)}"></label><label class="f" id="ow"><span>الطلبية</span><select class="in" id="ord" data-k="order_id"></select></label></div>
    <div><h3 style="margin-bottom:8px">الدفع</h3><div class="chips" id="pay"></div></div>
    <details ${T.price || T.haul || T.paid ? 'open' : ''}><summary style="cursor:pointer;min-height:36px" class="ok b">سعر مختلف، أو نقل، أو دفع جزء</summary><div class="form" style="margin-top:10px"><label class="f"><span>سعر الوحدة</span><input class="in" inputmode="decimal" data-k="price" id="price" value="${esc(T.price)}"></label><label class="f"><span>نقل على حسابنا</span><input class="in" inputmode="decimal" data-k="haul" value="${esc(T.haul)}"></label><label class="f"><span>المدفوع دلوقتي</span><input class="in" inputmode="decimal" data-k="paid" value="${esc(T.paid)}" placeholder="كله"></label></div></details>
    <label class="btn line" style="align-self:flex-start">${ic('camera')}<span id="phl">${T.photo ? 'الصورة اتاخدت' : 'صوّر الحمولة'}</span><input type="file" accept="image/*" capture="environment" id="ph" hidden></label></div></div>
    <div class="slip" id="slip"></div></div>
  <div class="card"><div class="row sp wrap"><h2>بونات النهارده</h2><div class="mu" id="tsum"></div></div><div id="tl" style="margin-top:8px"></div></div>`;
  const draw = () => {
    const c = cur(), cust = B.customers.find((x) => x.id === Number(T.customer_id));
    $('#mats').innerHTML = M.map((m) => { const sp = B.prices.find((p) => p.customer_id === Number(T.customer_id) && p.material_id === m.id); return `<button type="button" data-m="${m.id}" class="${m.id === T.material_id ? 'on' : ''}" style="--c:${esc(m.color || '#9AA7AD')}"><b>${esc(m.name)}</b>${egp(sp ? sp.price : m.price)} لل${unit(m.unit)}</button>`; }).join('');
    $('#ms').innerHTML = [['scale', 'ميزان'], ['box', 'تكعيب الصندوق'], ['direct', `${unit(c.m.unit)} مباشر`]].map(([k, l]) => `<button type="button" class="chip ${T.measure === k ? 'on' : ''}" data-ms="${k}">${l}</button>`).join('');
    $('#pay').innerHTML = Object.entries(PAY).map(([k, l]) => `<button type="button" class="chip ${T.pay === k ? 'on' : ''}" data-pay="${k}" style="flex:1;min-height:46px">${l}</button>`).join('');
    $('#left').textContent = cust ? (cust.left > 0 ? `باقي له ${egp(cust.left)} من حد الآجل` : 'مفيش آجل متاح له') : ''; $('#bw').hidden = !!cust;
    const os = orders(); $('#ow').hidden = !os.length; if (!os.some((o) => o.id === Number(T.order_id))) T.order_id = ''; $('#ord').innerHTML = `<option value="">من غير طلبية</option>${os.map((o) => `<option value="${o.id}" ${o.id === Number(T.order_id) ? 'selected' : ''}>باقي ${n(o.left, 1)} بسعر ${egp(o.price)}</option>`).join('')}`; $('#price').placeholder = egp(c.list); $('#cust').value = T.customer_id;
    slip();
  };
  const meas = () => { $('#meas').innerHTML = T.measure === 'scale' ? `<div class="form wgt">${[['gross', 'محمّلة بالكيلو'], ['tare', 'فاضية بالكيلو']].map(([k, l]) => `<label class="f"><span>${l}</span><input class="in" inputmode="numeric" data-k="${k}" id="${k}" value="${esc(T[k])}">${port ? `<button type="button" class="btn soft s" data-read="${k}" style="margin-top:6px">اقرأ من الميزان</button>` : ''}</label>`).join('')}</div>` : T.measure === 'box' ? `<div class="form wgt" style="grid-template-columns:repeat(3,1fr)">${[['l', 'الطول بالمتر'], ['w', 'العرض'], ['h', 'الارتفاع']].map(([k, l]) => `<label class="f"><span>${l}</span><input class="in" inputmode="decimal" data-k="${k}" value="${esc(T[k])}"></label>`).join('')}</div>` : `<div class="wgt"><label class="f"><span>الكمية بال${unit(cur().m.unit)}</span><input class="in" inputmode="decimal" data-k="qty" value="${esc(T.qty)}"></label></div>`; };
  const slip = () => {
    const c = cur(), cu = B.customers.find((x) => x.id === Number(T.customer_id));
    $('#slip').innerHTML = `<h2 style="font-size:22px">بون حمولة</h2><div class="dash"></div>${[['العميل', cu?.name || T.buyer || 'عميل نقدي'], ['العربية', T.plate || '—'], ['الصنف', c.m.name], T.measure === 'scale' && ['الوزن الصافي', c.kg > 0 && c.m3 ? `${n(c.kg)} كجم` : '—'], ['الكمية', c.qty ? `${n(c.qty, 2)} ${unit(c.m.unit)}` : '—'], ['السعر', egp(c.price)], c.haul && ['النقل', egp(c.haul)], c.vat && ['الضريبة', egp(c.vat)]].filter(Boolean).map((r) => `<div class="ln"><span class="mu">${r[0]}</span><b>${esc(r[1])}</b></div>`).join('')}<div class="dash"></div><div class="mu">المطلوب ${PAY[T.pay]}</div><div class="tot">${egp(c.total)} <span class="mu sm">جنيه</span></div><button class="btn sun" id="save" style="width:100%;margin-top:16px;padding:15px;font-size:18px">${ic('printer', 22)}سجّل البون واطبعه</button>`;
    $('#save').onclick = (e) => busy(e.currentTarget, () => save());
  };
  const save = async (override) => {
    const c = cur(); if (!T.plate.trim()) { toast('اكتب نمرة العربية', true); return $('#plate').focus(); } if (!(c.qty > 0)) return toast('اكتب الوزن أو الكمية', true);
    if (T.pay === 'credit' && !T.customer_id) return toast('الآجل محتاج عميل مسجل', true);
    const body = { ...T, override };
    let r;
    try { r = await api('/tickets', body); } catch (e) {
      if (e instanceof Offline) {
        const at = new Date().toISOString(); try { queue.save([...queue.all(), { user: B.user.id, body: { ...body, photo: undefined, offline_at: at }, total: c.total }]); } catch { return toast('مساحة الجهاز خلصت، البون ما اتحفظش', true); }
        const cu = B.customers.find((x) => x.id === Number(T.customer_id));
        show({ offline: true, at, day: cairoDay(), customer: cu?.name || T.buyer || 'عميل نقدي', plate: T.plate, driver: T.driver, material: c.m.name, gross: T.measure === 'scale' ? Number(latin(T.gross)) : null, tare: Number(latin(T.tare)), qty: c.qty, unit: c.m.unit, price: c.price, haul: c.haul, vat: c.vat, total: c.total, pay: T.pay, status: 'ok' }, B); T = fresh(); return S.go();
      }
      if (e.status === 409 && boss) return form('العميل عدّى حد الآجل', [{ k: 'x', l: `${e.message}. أسجله برضه؟`, type: 'check', v: true, w: 1 }], async (v) => { if (!v.x) return false; setTimeout(() => save(true)); }, { btn: 'كمّل', done: 'تمام' });
      throw e;
    }
    T = fresh(); const full = await api(`/tickets/${r.id}`); await S.reload(); await S.go(); show(full, S.boot, true);
  };
  el.oninput = (e) => {
    const k = e.target.dataset.k; if (!k) return; T[k] = e.target.value;
    if (k === 'plate') { const t = B.trucks.find((x) => x.plate_key === key(T.plate)); if (t) { if (!T.driver && t.driver) { T.driver = t.driver; $('#driver').value = t.driver; } if (!T.tare && t.tare) { T.tare = String(t.tare); if ($('#tare')) $('#tare').value = t.tare; } if (!T.customer_id && t.customer_id && B.customers.some((c) => c.id === t.customer_id)) { T.customer_id = String(t.customer_id); return draw(); } } }
    if (k === 'customer_id' || k === 'order_id') return draw(); slip();
  };
  el.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.m) { T.material_id = Number(b.dataset.m); draw(); meas(); } else if (b.dataset.ms) { T.measure = b.dataset.ms; draw(); meas(); } else if (b.dataset.pay) { T.pay = b.dataset.pay; draw(); }
    else if (b.dataset.read) { if (!live.kg) return toast('الميزان لسه ما بعتش وزن', true); T[b.dataset.read] = String(live.kg); $(`#${b.dataset.read}`).value = live.kg; slip(); }
    else if (b.id === 'sc') connect(B, () => S.go());
  };
  $('#ph').onchange = async (e) => { try { T.photo = await shrink(e.target.files[0]); $('#phl').textContent = 'الصورة اتاخدت'; } catch { toast('الصورة ما اتقرتش', true); } };
  meas(); draw(); if (!T.plate && matchMedia('(min-width:900px)').matches) $('#plate').focus();
  try {
    const r = await api('/tickets'); if (!$('#tl')) return; $('#tsum').textContent = `${n(r.sum.n - r.sum.voided)} نقلة، كاش في إيدك من البونات ${egp(r.sum.cash)}`;
    $('#tl').innerHTML = ticketTable(r.rows.slice(0, 25)); $$('#tl tr[data-i]').forEach((t) => { t.onclick = () => openTicket(S, r.rows[t.dataset.i].id); });
  } catch (e) { if ($('#tl')) $('#tl').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
export const ticketTable = (rows) => table([['العميل', (t) => `${esc(t.customer)}${t.flags ? ` <span class="tag y">راجع</span>` : ''}`], ['البون', (t) => t.no], ['الوقت', (t) => `${t.day === cairoDay() ? '' : `${shortDay(t.day)}، `}${time(t.at)}`], ['العربية', (t) => esc(t.plate)], ['الخامة', (t) => esc(t.material)], ['الكمية', (t) => `${n(t.qty, 2)} ${unit(t.unit)}`, 'n'], ['الدفع', (t) => `<span class="tag ${t.status === 'void' ? 'r' : t.pay === 'credit' ? 'y' : 'gr'}">${t.status === 'void' ? 'ملغي' : PAY[t.pay]}</span>`], ['المبلغ', (t) => `<b>${egp(t.total)}</b>`, 'n']], rows, { click: 1, cls: (t) => (t.status === 'void' ? 'void' : ''), icon: 'truck', empty: 'مفيش نقلات في الفترة دي' });

const live = { kg: 0 };
// قراءة رأس الميزان عن طريق كابل السيريال، على كروم وإيدج في الكمبيوتر
async function connect(B, done) {
  if (!navigator.serial) return toast('توصيل الميزان بيشتغل من كروم أو إيدج على الكمبيوتر', true);
  try {
    if (port) { return toast(`آخر وزن وصل: ${n(live.kg)}`); }
    const p = await navigator.serial.requestPort(); await p.open({ baudRate: B.company.settings.scale_baud || 9600 }); port = p; toast('الميزان اتوصل'); done();
    const rd = p.readable.pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
    for (;;) { const { value, done: end } = await rd.read(); if (end) break; buf = (buf + value).slice(-400); const parts = buf.split(/[\r\n\x02\x03]+/); buf = parts.pop(); for (const l of parts) { const m = l.match(/(\d{2,7})(?:\.\d+)?/); if (m) live.kg = Number(m[1]); } }
  } catch (e) { if (e.name !== 'NotFoundError') toast('الاتصال بالميزان وقف', true); } port = null;
}
export async function shrink(file, max = 1100, q = 0.6, type = 'image/jpeg') { const b = await createImageBitmap(file), k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = b.width * k; c.height = b.height * k; c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); return c.toDataURL(type, q); }

export async function openTicket(S, id) { await busy(null, async () => show(await api(`/tickets/${id}`), S.boot, false, S)); }
export function show(t, B, print, S) {
  const C = B.company, boss = ['owner', 'accountant'].includes(B.user.role);
  const tax = !!t.tax_qr, base = t.amount + t.haul;
  const m = modal(t.offline ? 'البون محفوظ على الجهاز' : `بون ${C.settings.slip_prefix || ''}${t.no}`, `${t.offline ? `<div class="tag y noprint" style="white-space:normal;margin-bottom:10px">هياخد رقم لوحده أول ما النت يرجع</div>` : ''}${t.status === 'void' ? `<div class="tag r" style="white-space:normal">ملغي: ${esc(t.void_reason)}</div>` : ''}
  <div class="row sp" style="align-items:flex-start"><div class="row">${C.logo ? `<img src="${esc(C.logo)}" alt="" width="52">` : ''}<div><h2>${esc(C.name)}</h2><div class="mu">${esc(C.governorate || '')}${C.settings.licence_no ? `، رخصة ${esc(C.settings.licence_no)}` : ''}</div><div class="mu">${t.no ? `بون ${esc(C.settings.slip_prefix || '')}${t.no}، ` : ''}${shortDay(t.day)}، ${time(t.at)}</div>${C.settings.vat_no ? `<div class="mu">الرقم الضريبي ${esc(C.settings.vat_no)}</div>` : ''}${C.settings.cr_no ? `<div class="mu">السجل التجاري ${esc(C.settings.cr_no)}</div>` : ''}${C.settings.address ? `<div class="mu">${esc(C.settings.address)}</div>` : ''}</div></div>${tax ? `<img src="${t.tax_qr}" width="118" height="118" alt="كود الفاتورة الضريبية">` : t.qr ? `<img src="${t.qr}" width="104" height="104" alt="كود التحقق من البون">` : ''}</div>
  ${tax ? `<h2 style="text-align:center;margin-top:12px">${t.customer_tax ? 'فاتورة ضريبية' : 'فاتورة ضريبية مبسطة'}</h2>` : ''}<div class="slip" style="padding:0;position:static"><div class="dash"></div>${[['العميل', t.customer], t.customer_tax && ['الرقم الضريبي للعميل', t.customer_tax], tax && t.customer_address && ['عنوان العميل', t.customer_address], ['العربية', t.plate], t.driver && ['السواق', t.driver], ['الصنف', t.material], t.gross && ['محمّلة', `${n(t.gross)} كجم`], t.gross && ['فاضية', `${n(t.tare)} كجم`], t.dims && ['أبعاد الصندوق', t.dims], ['الكمية', `${n(t.qty, 3)} ${unit(t.unit)}`], ['السعر', egp(t.price)], t.haul && ['النقل', egp(t.haul)], t.vat && t.amount && ['الإجمالي قبل الضريبة', egp(base)], t.vat && [t.amount ? `ضريبة القيمة المضافة ${n(t.vat / base * 100, 1)}%` : 'الضريبة', egp(t.vat)], t.user && ['أمين الميزان', t.user]].filter(Boolean).map((r) => `<div class="ln"><span class="mu">${r[0]}</span><b>${esc(r[1])}</b></div>`).join('')}<div class="dash"></div><div class="row sp"><span>${PAY[t.pay]}${t.paid !== undefined && t.paid < t.total && t.paid ? `، مدفوع ${egp(t.paid)}` : ''}</span><span class="tot">${egp(t.total)} <span class="sm mu">جنيه${tax ? ' شامل الضريبة' : ''}</span></span></div>${tax && t.qr ? `<div class="row" style="margin-top:10px"><img src="${t.qr}" width="72" height="72" alt="كود التحقق من البون"><span class="mu sm">امسح الكود للتحقق من الحمولة على الطريق</span></div>` : ''}${SA && t.offline ? '<div class="mu noprint">الفاتورة الضريبية بتطلع بعد ما النت يرجع</div>' : ''}${C.settings.slip_footer ? `<div class="mu" style="margin-top:8px">${esc(C.settings.slip_footer)}</div>` : ''}</div>
  ${t.flags ? `<div class="tag y noprint" style="white-space:normal;margin-top:10px">${esc(t.flags)}</div>` : ''}${t.gov !== undefined ? `<div class="mu noprint" style="margin-top:8px">حق الدولة في البون ده ${egp(t.gov)} جنيه</div>` : ''}${t.photo ? `<img class="noprint" src="${esc(t.photo)}" alt="صورة الحمولة" style="width:100%;border-radius:12px;margin-top:12px">` : ''}
  <div class="row wrap noprint" style="margin-top:16px"><button class="btn sun g" data-pr>${ic('printer')}اطبع</button>${t.url ? `<a class="btn soft" target="_blank" rel="noopener" href="${esc(waLink('', `بون ${t.no} من ${C.name}: ${t.url}`))}">${ic('message-circle')}واتساب</a><button class="btn line" data-cp>${ic('link')}الرابط</button>` : ''}${boss && !t.offline && t.status === 'ok' ? `<button class="btn dang" data-vo>${ic('ban')}ألغي</button>` : ''}</div>`);
  const pr = () => { document.body.classList.add('slipprint'); window.print(); document.body.classList.remove('slipprint'); };
  $('[data-pr]', m).onclick = pr; if (t.url) $('[data-cp]', m).onclick = () => copy(t.url);
  const v = $('[data-vo]', m); if (v) v.onclick = () => askVoid(`إلغاء بون ${t.no}`, `/tickets/${t.id}/void`, async () => { await window.metr?.reload(); window.metr?.go(); });
  if (print) setTimeout(pr, 350);
}
export async function guard(S, el) {
  el.innerHTML = `<h1>خروج العربيات</h1><form class="card form" id="gf"><label class="f w"><span>نمرة العربية اللي خارجة</span><input class="in" name="plate" autocomplete="off" style="font-size:26px;font-weight:700;min-height:62px"></label><button class="btn sun w" style="padding:15px;font-size:18px">${ic('truck', 22)}خرجت</button></form><div class="card"><h2>خرجوا النهارده</h2><div id="gl"></div></div>`;
  const load = async () => { const r = await api('/exits'); $('#gl').innerHTML = exitTable(r); };
  $('#gf').onsubmit = (e) => { e.preventDefault(); const i = $('[name=plate]', e.target); busy($('button', e.target), async () => { const r = await api('/exits', { plate: i.value }); i.value = ''; i.focus(); toast(r.ticket ? `تمام، بون ${r.ticket}` : 'مفيش بون للعربية دي! وقّفها', !r.ticket); await load(); }); };
  await load(); $('[name=plate]').focus();
}
export const exitTable = (rows) => table([['العربية', (x) => esc(x.plate)], ['الوقت', (x) => `${shortDay(x.day)}، ${time(x.at)}`], ['البون', (x) => (x.ticket ? `<span class="tag gr">${x.ticket}</span>` : '<span class="tag r">من غير بون</span>')]], rows, { icon: 'truck', empty: 'مفيش عربيات خرجت لسه' });
export { closeModal };
