// الشاشات السهلة: الرئيسية اللي بتقول تعمل إيه، تسجيل الشحنة بالرسالة أو الصوت، الرحلة السريعة، وإرسال الروابط
const sendTo = (title, text, phone, url, note) => modal(title, h`<div class="stack">${note && h`<p class="mut">${note}</p>`}<a class="btn p big" target="_blank" rel="noopener" href="${phone ? wa(phone, `${text}\n${url}`) : `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`}">${ic('message-circle')}<span>ابعت على واتساب</span></a><button class="btn big" data-act="copy" data-text="${url}">${ic('copy')}<span>نسخ الرابط</span></button></div>`);

// ---------- رابط السائق والمندوب ----------
ACT.sendLink = async ({ id }) => {
  const l = await post(`/users/${id}/link`), d = sendTo(l.role === 'driver' ? 'رابط السائق' : 'رابط المندوب', `${tr('مرحباً')} ${l.name}، ${tr('ده رابط شغلك. افتحه واضغط ابدأ')}:`, l.phone, l.url, 'يفتح الرابط من موبايله ويضغط ابدأ. من غير تحميل ولا كلمة سر، ومكانه يظهر عندك على الخريطة.');
  d.addEventListener('close', () => refresh());
};
ACT.unlink = ({ id, name }) => confirmBox('إيقاف الروابط', h`<b>${name}</b>: <span>كل الروابط القديمة هتقف، وهيخرج من البرنامج لحد ما تبعت له رابط جديد.</span>`, () => post(`/users/${id}/unlink`), 'إيقاف', true);
ACT.sendWork = async () => { const L = await get('/lists'); modal('ابعت الشغل للمناديب', h`<p class="mut" style="margin-bottom:8px">كل مندوب يفتح الرابط يلاقي توصيلاته بالترتيب.</p>${L.couriers.map((c) => h`<div class="row sp" style="padding:10px 0;border-top:1px solid var(--line)"><b>${c.name}</b>${btn('sendLink', 'message-circle', 'ابعت الرابط', 's p', { id: c.id })}</div>`)}`); };

// ---------- شاشة البداية للسائق والمندوب ----------
const field2 = () => ['courier', 'driver'].includes(ME?.user.role);
async function mustStart(viaLink) {
  if (!field2() || APP || !navigator.geolocation) return false;
  if (ME.company.demo) return viaLink && sessionStorage.getItem('realgps') !== '1';
  try { return (await navigator.permissions.query({ name: 'geolocation' })).state === 'prompt'; } catch { return !localStorage.getItem('geo-asked'); }
}
function startScreen() {
  document.body.className = '';
  paint($('#app'), h`<main class="app go"><div class="ph" style="--im:url(/img/${ME.user.role === 'driver' ? 'truck' : 'courier'}.jpg)"></div><h1>أهلاً ${ME.user.name.split(' ')[0]}</h1><p>اضغط ابدأ ووافق على الموقع. الشركة هتشوف مكانك وإنت شغال، وشغلك كله هيظهر هنا.</p>${!!ME.company.demo && h`<p class="warn" style="text-align:start">${ic('circle-alert')}<span>${DEMO_GPS}</span></p>`}<button class="btn p big go-b" data-act="begin">ابدأ</button><button class="btn" data-act="beginNo">كمّل من غير موقع</button></main>`);
}
const enterApp = async () => { shell(); await route(); };
ACT.begin = async () => { sessionStorage.setItem('realgps', '1'); localStorage.setItem('geo-asked', '1'); await enterApp(); locate(); };
ACT.beginNo = async () => { localStorage.setItem('geo-asked', '1'); await enterApp(); };

// ---------- عندي مشكلة ----------
const PROB = { breakdown: ['عطل في العربية', 'wrench'], accident: ['حادثة', 'circle-alert'], traffic: ['زحمة أو طريق مقفول', 'route'], customer: ['مشكلة عند العميل', 'user'], goods: ['البضاعة اتأثرت', 'package'], other: ['مشكلة تانية', 'message-circle'] };
ACT.problem = () => ask({ title: 'عندي مشكلة', ok: 'بلّغ الشركة', intro: h`<div class="pick" style="margin-bottom:14px">${Object.entries(PROB).map(([k, [l, i]], n) => h`<label><input type="radio" name="kind" value="${k}" ${raw(n ? '' : 'checked')}>${ic(i)}<span>${l}</span></label>`)}</div>`, fields: [{ k: 'note', l: 'اكتب أي تفاصيل، لو حابب', w: 1 }], send: async (v) => post('/problems', { ...v, ...(await where()) }), done: (r) => { const d = modal('الشركة وصلها البلاغ', h`<div class="stack"><p>مكانك ونوع المشكلة ظهروا عند الشركة دلوقتي.</p>${r.phone && h`<a class="btn p big" href="tel:${r.phone}">${ic('phone')}<span>اتصل بالشركة</span></a>`}</div>`); d.addEventListener('close', () => refresh()); } });
ACT.closeProblem = async ({ id }) => { await post(`/problems/${id}/close`); toast('اتقفلت المشكلة'); refresh(); };
const problemBar = (p) => p.open && h`<div class="warn r">${ic('circle-alert')}<span class="f1"><b>بلاغك وصل الشركة</b><small class="sub" style="color:inherit"><span>${p.open.title}</span></small></span>${p.phone && h`<a class="btn s" href="tel:${p.phone}">${ic('phone')}<span>اتصال</span></a>`}</div>`;

// ---------- صورة التسليم ----------
const photoField = () => h`<div class="w"><label class="btn shot">${ic('camera')}<span data-shot>صوّر التسليم</span><input type="file" accept="image/*" capture="environment" name="shot" class="vh"></label></div>`;
document.addEventListener('change', (e) => { if (e.target.name === 'shot') { const s = $('[data-shot]', e.target.closest('label')); s.textContent = tr(e.target.files[0] ? 'الصورة جاهزة' : 'صوّر التسليم'); } });
async function photoOf(form) {
  const f = form.shot?.files[0]; if (!f) return undefined;
  const im = await createImageBitmap(f).catch(() => { throw new Error('الصورة غير صالحة، صوّر تاني'); }), k = Math.min(1, 1200 / Math.max(im.width, im.height)), c = document.createElement('canvas');
  c.width = im.width * k; c.height = im.height * k; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7);
}

// ---------- الصوت: من المتصفح نفسه ----------
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
let hearing = null;
ACT.mic = (_d, b) => {
  if (hearing) { hearing.stop(); return; }
  const box = $('textarea', b.closest('[data-paste]')), before = box.value ? box.value + '\n' : '', r = hearing = new Speech();
  r.lang = LANG === 'en' ? 'en-US' : ME.company.country === 'SA' ? 'ar-SA' : 'ar-EG'; r.interimResults = true; r.continuous = true;
  const label = (t) => { $('span', b).textContent = tr(t); b.classList.toggle('rec', !!hearing); };
  r.onresult = (e) => { box.value = before + [...e.results].map((x) => x[0].transcript).join(' '); };
  r.onerror = (e) => toast(e.error === 'not-allowed' ? 'اسمح للبرنامج باستخدام الميكروفون' : 'الصوت ما وصلش، جرّب تاني');
  r.onend = () => { hearing = null; label('اتكلم'); if (box.value.trim()) box.dispatchEvent(new Event('ready', { bubbles: true })); };
  r.start(); label('خلصت');
};
const pasteBox = () => h`<div class="paste" data-paste><label class="f"><span>الصق رسالة العميل هنا والسيستم يملأ البيانات</span><textarea rows="3" data-msg placeholder="${ME.company.country === 'SA' ? 'نورة السبيعي 0551234567 الرياض حي الملقا RQMA4821 المبلغ 320 ريال' : 'منى عبدالله 01012345678 مدينة نصر شارع عباس العقاد 12 المبلغ 1250 جنيه'}"></textarea></label><div class="row wrap" style="margin-top:9px"><button type="button" class="btn s p" data-act="readMsg">${ic('pencil')}<span>املأ البيانات</span></button>${Speech && h`<button type="button" class="btn s" data-act="mic">${ic('mic')}<span>اتكلم</span></button>`}<span class="sm good b" data-got role="status"></span></div></div>`;
ACT.readMsg = (_d, b) => $('textarea', b.closest('[data-paste]')).dispatchEvent(new Event('ready', { bubbles: true }));
// قراءة الرسالة في الخانات. لو فيها أكتر من شحنة نفتح جدول مراجعة
const wirePaste = (f, url, many) => {
  const box = $('[data-msg]', f), got = $('[data-got]', f);
  const run = async () => {
    if (!box.value.trim()) { box.focus(); return; }
    let rows; try { rows = (await post(url, { text: box.value })).rows; } catch (e) { toast(e.message); return; }
    if (rows.length > 1 && many) return many(rows);
    const r = rows[0] || {}; let n = 0;
    for (const [k, v] of Object.entries(r)) if (f[k]) { f[k].value = v; n++; f[k].classList.add('hit'); }
    if ((r.to_phone2 || r.content || r.landmark || r.weight || r.pieces) && $('details', f)) $('details', f).open = true;
    got.textContent = tr(n ? `اتملت ${n} خانات، راجعها` : 'مفيش بيانات واضحة في الرسالة'); f.dispatchEvent(new Event('change', { bubbles: true }));
  };
  box.addEventListener('ready', run); box.addEventListener('paste', () => setTimeout(run)); box.addEventListener('input', () => f.querySelectorAll('.hit').forEach((x) => x.classList.remove('hit')));
};

// ---------- شحنة جديدة ----------
ACT.newShip = async () => {
  const L = await get('/lists'), mine = merchant(), sa = ME.company.country === 'SA', cities = Object.keys(ME.cities).map((c) => [c, c]);
  if (!mine && !L.clients.length) { toast('أضف عميل أولاً'); location.hash = '#/clients'; return; }
  const home = localStorage.getItem('from') || L.warehouses[0]?.city, last = localStorage.getItem('client');
  const f0 = (o) => field(o), d = ask({ title: 'شحنة جديدة', ok: 'حفظ الشحنة', intro: pasteBox(), fields: [
    ...(mine || L.clients.length < 2 ? [h`${!mine && h`<input type="hidden" name="client_id" value="${L.clients[0].id}">`}`] : [{ k: 'client_id', l: 'العميل', opts: L.clients.map((c) => [c.id, c.name]), v: last, w: 1 }]),
    ...shipFields(), { k: 'to_city', l: 'المدينة', opts: cities, v: home }, { k: 'to_area', l: 'الحي' }, ...(sa ? [{ k: 'nat_address', l: 'العنوان الوطني المختصر', ph: 'RQMA4821', hint: 'لو مش معاك، سيبه والعميل يكمّله برسالة' }] : []), { k: 'cod', l: 'المطلوب تحصيله', type: 'num', ph: '0', w: !sa },
    h`<details class="w more"><summary>تفاصيل أكتر</summary><div class="form">${[{ k: 'to_street', l: 'الشارع ورقم المبنى' }, { k: 'landmark', l: 'علامة مميزة', ph: 'بجوار أو أمام' }, { k: 'to_phone2', l: 'جوال تاني', type: 'tel' }, { k: 'content', l: 'المحتوى' }, { k: 'weight', l: 'الوزن بالكيلو', type: 'num', v: 1 }, { k: 'pieces', l: 'عدد القطع', type: 'num', v: 1 }, { k: 'service', l: 'الخدمة', opts: SERVICE }, { k: 'from_city', l: 'خارجة من', opts: cities, v: home }, { k: 'promised', l: 'موعد التسليم', type: 'date', min: ME.today }, { k: 'container_no', l: 'رقم الحاوية' }, ...(sa ? [] : [{ k: 'acid_no', l: 'رقم ACID', hint: '19 رقم من منصة نافذة' }]), { k: 'free_until', l: 'نهاية أيام السماح', type: 'date' }].map(f0)}</div></details>`,
    h`<div class="w cod" style="margin:0"><span>سعر الشحن</span><b data-quote>-</b></div>`],
    setup: (f) => {
      toggleService(f); let t;
      const quote = () => { clearTimeout(t); t = setTimeout(async () => { const el = $('[data-quote]', f); try { const v = values(f), r = await post('/quote', v), fee = Number(v.cod) > 0 ? r.cod_fee : 0; paint(el, h`${mny(r.price + fee)} <small class="mut sm">+ <span>ضريبة</span></small>`); } catch (e) { el.textContent = tr(e.message); } }, 250); };
      f.addEventListener('input', quote); f.addEventListener('change', quote); quote();
      wirePaste(f, '/parse', (rows) => { const client = f.client_id?.value; d.close(); manyShips(rows, L, client, home); });
    },
    send: (v) => { localStorage.setItem('from', v.from_city); if (v.client_id) localStorage.setItem('client', v.client_id); return post('/shipments', v); }, done: (r) => { toast('اتسجلت الشحنة'); location.hash = '#/shipments/' + r.id; } });
};
// رسالة فيها كذا طلب: مراجعة ثم حفظ الكل مرة واحدة
function manyShips(rows, L, client, home) {
  const sa = ME.company.country === 'SA', cities = Object.keys(ME.cities).map((c) => [c, c]); let list = rows;
  const card = (r, i) => h`<div class="mini" data-row="${i}"><b class="n">${i + 1}</b><div class="form f1">${[{ k: 'to_name', l: 'اسم المستلم', v: r.to_name }, { k: 'to_phone', l: 'جوال المستلم', v: r.to_phone, type: 'tel' }, { k: 'to_city', l: 'المدينة', opts: cities, v: r.to_city, blank: 'اختر المدينة' }, { k: 'cod', l: 'المطلوب تحصيله', v: r.cod, type: 'num', ph: '0' }, ...(sa ? [{ k: 'nat_address', l: 'العنوان الوطني المختصر', v: r.nat_address, w: 1 }] : [])].map(field)}${r.error && h`<div class="w bad b">${r.error}</div>`}</div></div>`;
  const body = () => h`${L.clients?.length > 1 && field({ k: 'client_id', l: 'العميل', opts: L.clients.map((c) => [c.id, c.name]), v: client })}<div data-rows>${list.map(card)}</div>`;
  const d = modal(h`<span>لقينا ${rows.length} شحنة في الرسالة</span>`, h`<div data-body>${body()}</div>`, { wide: true, foot: h`<button class="btn p" data-save>${ic('check')}<span>حفظ الكل</span></button><button class="btn" data-x>إلغاء</button>` });
  $('[data-save]', d).addEventListener('click', async (e) => {
    const b = e.currentTarget; client = $('[name=client_id]', d)?.value || client;
    list = [...d.querySelectorAll('[data-row]')].map((x) => ({ ...list[x.dataset.row], error: null, ...Object.fromEntries([...x.querySelectorAll('[name]')].map((i) => [i.name, i.value])) }));
    b.disabled = true;
    try { const r = await post('/shipments/import', { client_id: client, from_city: home, rows: list }); toast(`اتسجلت ${r.ok} شحنة`); refresh();
      if (!r.errors.length) { d.close(); location.hash = '#/shipments'; return; }
      list = r.errors.map((x) => ({ ...list[x.row - 2], error: x.error })); paint($('[data-body]', d), body()); } catch (x) { toast(x.message); }
    b.disabled = false;
  });
}

// ---------- رحلة سريعة ----------
ACT.quickTrip = async ({ from, to }) => {
  const q = await get('/quick/trip' + (from ? `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}` : '')), p = q.plan;
  if (!p) return modal('رحلة سريعة', h`${empty('truck', 'مفيش بضاعة مستنية تسافر دلوقتي')}<div style="text-align:center">${btn('newShip', 'plus', 'شحنة جديدة', 'p')}</div>`);
  const addD = !q.drivers.length, addV = !q.vehicles.length;
  const d = ask({ title: 'رحلة سريعة', ok: 'تمام، احفظ وابعت للسائق', intro: h`<p class="mut" style="margin-bottom:12px">السيستم اختار الشاحنة والسائق والشحنات. غيّر اللي تحبه، أو احفظ على طول.</p>${(addD || addV) && h`<div class="warn r" style="margin-bottom:12px">${ic('circle-alert')}<b>${addV ? 'مفيش شاحنة فاضية، أضف شاحنة أو استنى رحلة تخلص' : 'مفيش سائق فاضي، أضف سائق أو استنى رحلة تخلص'}</b></div>`}`, fields: [
    { k: 'route', l: 'الرحلة', opts: q.routes.map((r) => [`${r.from}|${r.to}`, `${tr(r.from)} ${LANG === 'ar' ? '←' : '→'} ${tr(r.to)} · ${tr(`${r.count} شحنة`)}`]), v: `${p.from}|${p.to}`, w: 1 },
    { k: 'vehicle_id', l: 'الشاحنة', opts: q.vehicles.map((v) => [v.id, `${v.plate} · ${tr(`${nf(v.max_kg)} كجم`)}`]), v: p.vehicle_id }, { k: 'driver_id', l: 'السائق', opts: q.drivers.map((x) => [x.id, x.name]), v: p.driver_id },
    ...(ME.company.country === 'SA' ? [{ k: 'waybill_no', l: 'رقم وثيقة النقل', w: 1, hint: 'من بوابة نقل، ولازم قبل التحرك. ممكن تكتبه بعدين' }] : []),
    h`<details class="w more"><summary><span>${p.ships.filter((s) => s.on).length} شحنة</span> · <span>${nf(p.weight)} كجم</span></summary>${p.ships.map((s) => h`<label class="row" style="padding:9px 0;border-top:1px solid var(--line)"><input type="checkbox" data-ship="${s.id}" ${raw(s.on ? 'checked' : '')}><span class="f1"><b>${s.to_name}</b><small class="sub"><span class="ltr">${s.code}</span> · <span>${s.client}</span></small></span><span class="mut"><span>${nf(s.weight)} كجم</span></span></label>`)}</details>`,
    h`${p.left > 0 && h`<p class="w sm mut"><span>${p.left} شحنة مش هتكفي في الشاحنة، هتستنى الرحلة الجاية</span></p>`}`],
    setup: (f) => { f.route.addEventListener('change', () => { const [a, b] = f.route.value.split('|'); d.close(); ACT.quickTrip({ from: a, to: b }).catch((e) => toast(e.message)); }); },
    send: async (v, f) => { const r = await post('/trips', { from_city: p.from, to_city: p.to, driver_id: v.driver_id, vehicle_id: v.vehicle_id, waybill_no: v.waybill_no, warehouse_id: p.warehouse?.id || '', shipments: [...f.querySelectorAll('[data-ship]:checked')].map((x) => Number(x.dataset.ship)) }); return { ...r, driver: v.driver_id }; },
    done: async (r) => { toast('اتسجلت الرحلة'); refresh(); await ACT.sendLink({ id: r.driver }); } });
};

// ---------- مهام بضغطة ----------
const pickList = (rows, line) => h`<div class="picks">${rows.map((r) => h`<label class="row"><input type="checkbox" checked data-id="${r.id}"><span class="f1">${line(r)}</span></label>`)}</div>`;
const picked2 = (f) => [...f.querySelectorAll('[data-id]:checked')].map((x) => Number(x.dataset.id));
ACT.receiveAll = async () => { const r = await get('/quick/receive'); if (!r.length) return toast('مفيش شحنات مستنية استلام'); ask({ title: 'وصلت المستودع؟', ok: 'أيوه، استلمتها', intro: h`<p class="mut" style="margin-bottom:8px">شيل العلامة من أي شحنة لسه ما وصلتش.</p>${pickList(r, (s) => h`<b>${s.to_name}</b><small class="sub"><span class="ltr">${s.code}</span> · <span>${s.client}</span></small>`)}`, send: (_v, f) => post('/quick/receive', { ids: picked2(f) }), done: (x) => { toast(`${x.ok} شحنة دخلت المستودع`); refresh(); } }); };
ACT.requests = async () => {
  const r = await get('/requests'); if (!r.length) return toast('مفيش طلبات جديدة');
  const d = ask({ title: 'طلبات وصلت من العملاء', ok: 'اقبل وسجّل الشحنات', intro: pickList(r, (x) => h`<b>${x.data.to_name}</b><small class="sub"><span>${x.client}</span> · <span>${x.data.to_city}</span>${x.data.to_area && h` · <span>${x.data.to_area}</span>`} · ${x.data.cod ? mny(x.data.cod * 100) : 'مدفوع'}</small>`), fields: [h`<button type="button" class="btn s d w" data-no>ارفض اللي عليه علامة</button>`],
    setup: (f) => $('[data-no]', f).addEventListener('click', async () => { try { await post('/requests', { ids: picked2(f), reject: 1 }); d.close(); toast('اترفضت الطلبات'); refresh(); } catch (e) { toast(e.message); } }),
    send: (_v, f) => post('/requests', { ids: picked2(f) }), done: (x) => { refresh(); if (x.errors.length) modal('نتيجة الطلبات', h`<p class="b good"><span>اتسجلت ${x.ok} شحنة</span></p>${x.errors.map((e) => h`<p class="bad">${e}</p>`)}`); else toast(`اتسجلت ${x.ok} شحنة`); } });
};
ACT.askAddress = async () => { const r = await get('/quick/address'); modal('خلّي العميل يكمّل عنوانه', h`<p class="mut" style="margin-bottom:8px">ابعت الرسالة، والعميل يفتح الرابط ويكتب عنوانه بنفسه، ويوصلك على طول.</p>${r.map((s) => h`<div class="row sp" style="padding:10px 0;border-top:1px solid var(--line)"><span><b>${s.to_name}</b><small class="sub ltr">${s.code}</small></span><a class="btn s p" target="_blank" rel="noopener" href="${wa(s.to_phone, `${tr('مرحباً')} ${s.to_name}، ${tr('وضّح عنوانك من الرابط ده عشان شحنتك توصل')}: ${trackUrl(s)}`)}">${ic('message-circle')}<span>واتساب</span></a></div>`)}`); };
ACT.orderLink = async ({ id }) => { const l = await post(`/clients/${id}/order-link`); sendTo('رابط الطلبات', `${tr('مرحباً')} ${l.name}، ${tr('سجّل أي شحنة جديدة من الرابط ده وهتوصلنا على طول')}:`, l.phone, l.url, 'العميل يفتح الرابط ويكتب طلبه بنفسه من غير حساب. الطلب يظهر عندك في الرئيسية وتقبله بضغطة.'); };
ACT.autoSend = async () => { const r = await post('/delivery/auto'); toast(`${r.ok} شحنة خرجت مع المناديب`); await refresh(); if (r.ok) await ACT.sendWork(); };

const TASK = {
  problem: (t) => ['circle-alert', 'r', t.title, h`<bdi>${t.name}</bdi> · <bdi>${since(t.at)}</bdi>${t.note && h` · <bdi>${t.note}</bdi>`}`, h`<a class="btn s p" href="tel:${t.phone}">${ic('phone')}<span>اتصال</span></a>${t.lat != null && h`<a class="btn s" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${t.lat},${t.lng}">${ic('map-pin')}<span>مكانه</span></a>`}${btn('closeProblem', 'check', 'اتحلت', 's', { id: t.id })}`],
  requests: (t) => ['shopping-bag', 'g', h`<span>${t.count} طلب جديد من العملاء</span>`, 'العميل كتب بياناته بنفسه', btn('requests', 'check', 'راجع واقبل', 's p')],
  deliver: (t) => ['bike', 'g', h`<span>${t.count} شحنة جاهزة للتوصيل</span>`, h`<span>السيستم يوزعها على ${t.team} مندوب حسب المنطقة</span>`, btn('autoSend', 'route', 'وزّعها', 's p')],
  sendtrip: (t) => ['truck', 'g', h`<span>${t.from} ← ${t.to}</span>`, h`<span>الرحلة جاهزة</span> · <span>${t.name}</span>`, btn('sendLink', 'message-circle', 'ابعت للسائق', 's p', { id: t.id })],
  trip: (t) => ['container', 'g', h`<span>${t.count} شحنة مستنية تسافر</span>`, h`<span>${t.from} ← ${t.to}</span>`, btn('quickTrip', 'truck', 'جهّز الرحلة', 's p', { from: t.from, to: t.to })],
  receive: (t) => ['warehouse', 'g', h`<span>${t.count} شحنة لسه ما دخلتش المستودع</span>`, 'لو وصلت عندك، استلمها مرة واحدة', btn('receiveAll', 'check', 'استلمها', 's p')],
  cash: (t) => ['wallet', t.full ? 'r' : 'y', h`<span>معاه كاش:</span> <span>${t.name}</span>`, mny(t.cash), btn('handover', 'hand-coins', 'استلم الكاش', 's p', { id: t.id, name: t.name, cash: t.cash })],
  settle: (t) => ['handshake', 'y', h`<span>حوّل فلوس العميل:</span> <span>${t.name}</span>`, h`${mny(t.amount)} · <span>${t.count} شحنة</span>`, btn('settle', 'check', 'اعمل التسوية', 's p', { id: t.id })],
  return: (t) => ['undo-2', 'y', h`<span>${t.count} شحنة لازم ترجع للتاجر</span>`, 'خلصت محاولات التسليم', h`<a class="btn s p" href="#/shipments?stage=problem">شوفها</a>`],
  address: (t) => ['map-pin', 'y', h`<span>${t.count} شحنة عنوانها ناقص</span>`, 'العميل يكمّله بنفسه من رابط', btn('askAddress', 'message-circle', 'اطلب العنوان', 's p')],
};
const task = (t) => { const [i, c, title, sub, b] = TASK[t.kind](t); return h`<div class="task ${c}"><span class="c">${ic(i)}</span><div class="f1"><b>${title}</b><div class="mut sm">${sub}</div></div><div class="row wrap do">${b}</div></div>`; };
const setupCard = (s) => { const step = (ok, icon, title, sub, b) => h`<div class="task ${ok ? 'done' : 'g'}"><span class="c">${ic(ok ? 'check' : icon)}</span><div class="f1"><b>${title}</b><div class="mut sm">${sub}</div></div>${!ok && h`<div class="do">${b}</div>`}</div>`; return h`<section class="card"><header><h2>ابدأ شغلك</h2></header>${step(s.shipment, 'package', 'سجّل أول شحنة', 'الصق رسالة العميل والسيستم يملأ البيانات', btn('newShip', 'plus', 'شحنة جديدة', 's p'))}${admin() && step(s.courier, 'bike', 'أضف مندوب', 'الاسم ورقم الجوال بس', btn('person', 'plus', 'أضف', 's p', { role: 'courier' }))}${admin() && step(s.driver, 'user', 'أضف سائق', 'لو عندك شاحنات بين المدن', btn('person', 'plus', 'أضف', 's p', { role: 'driver' }))}${step(s.vehicle, 'truck', 'أضف شاحنة', 'رقم اللوحة ونوعها', btn('vehicle', 'plus', 'أضف', 's p'))}<p class="mut sm" style="margin-top:12px"><span>حطينا لك أسعار مبدئية.</span> <a href="#/settings">راجعها وعدّلها</a></p></section>`; };
ACT.person = ({ role }) => ask({ title: role === 'driver' ? 'سائق جديد' : 'مندوب جديد', ok: 'حفظ وابعت الرابط', fields: [{ k: 'name', l: 'الاسم', req: 1, w: 1 }, { k: 'phone', l: 'رقم الواتساب', type: 'tel', req: 1, w: 1 }, ...(role === 'courier' ? [{ k: 'areas', l: 'الأحياء بتاعته', ph: ME.company.country === 'SA' ? 'مثال: الملقا، حطين' : 'مثال: المعادي، حلوان', w: 1 }] : [])], send: (v) => post('/users', { ...v, role }), done: async (r) => { refresh(); await ACT.sendLink({ id: r.id }); } });

let allTasks = false;
ACT.moreTasks = () => { allTasks = !allTasks; refresh(); };
VIEW.home = async () => {
  if (merchant()) return merchantHome();
  const [d, T] = await Promise.all([get('/dashboard'), get('/todo')]), s = d.stages, sa = ME.company.country === 'SA', max = Math.max(1, ...d.week.map((x) => x.n)), _t = (T.tasks = T.tasks.filter((t) => ME.user.job !== 'dispatch' || !['cash', 'settle'].includes(t.kind))), shown = allTasks ? T.tasks : T.tasks.slice(0, 5), moving = s.source + s.road + s.warehouse + s.courier;
  const warn = d.alerts.filter((a) => !['cash', 'docs'].includes(a.kind) && a.level !== 'low').slice(0, 4), icon = { fake: 'message-square-warning', late: 'clock', free: 'ship', vehicle: 'truck', ticket: 'message-square-warning', gps: 'satellite-dish', pallet: 'layers' };
  const html = h`<div class="stack">
    <section class="hero" style="--im:url(/img/${sa ? 'truck' : 'courier'}.jpg)"><h1><span>أهلاً</span> ${ME.user.name.split(' ')[0]}</h1><p><span>${moving} شحنة في رحلتها الآن</span>، <span>${s.delivered} وصلت اليوم</span></p><div class="row wrap">${btn('newShip', 'plus', 'شحنة جديدة', 'big2')}${hasKind(['freight']) ? btn('quickTrip', 'truck', 'رحلة سريعة', 'big2') : ''}${!ME.user.job && btn('dayReport', 'message-circle', 'تقرير النهارده', 'big2')}</div></section>
    ${T.setup && setupCard(T.setup)}
    ${(!T.setup || T.tasks.length > 0) && h`<section class="card"><header><h2>اعمل ده دلوقتي</h2>${T.tasks.length > 0 && h`<span class="pill wait">${T.tasks.length}</span>`}</header>${shown.length ? shown.map(task) : empty('circle-check', 'خلصت كل المطلوب دلوقتي')}${T.tasks.length > 5 && h`<button class="btn s" style="margin-top:14px" data-act="moreTasks"><span>${allTasks ? 'عرض أقل' : `وكمان ${T.tasks.length - 5} مهام`}</span></button>`}</section>`}
    <section class="card steps">${['source', 'road', 'warehouse', 'courier', 'delivered'].map((k) => h`<a href="#/shipments?stage=${k}"><span class="c">${ic(STAGE[k][2])}</span><b>${nf(s[k])}</b><span class="mut">${k === 'delivered' ? 'تم التسليم اليوم' : STAGE[k][0]}</span></a>`)}</section>
    <div class="grid g2"><section class="card mapcard"><header><h2>الشاحنات على الطريق</h2><a href="#/map">الخريطة المباشرة</a></header>${d.trips.length ? mapBox('fill', 'خريطة الشاحنات على الطريق') : empty('truck', 'مفيش شاحنات على الطريق الآن')}</section>
      <div class="stack">${warn.length > 0 && h`<section class="card"><header><h2>خد بالك</h2></header><div class="alerts">${warn.map((a) => h`<a href="${a.link}" class="${a.level}">${ic(icon[a.kind] || 'circle-alert')}<div><b>${a.title}</b><div class="mut sm">${a.detail.split(' · ').filter(Boolean).map((x, i) => h`${i > 0 && ' · '}<bdi>${x.replace(/\d{4}-\d\d-\d\d/, dd)}</bdi>`)}</div></div></a>`)}</div></section>`}
      <section class="card"><header><h2>التسليم آخر 7 أيام</h2><span class="mut sm"><span>تحصيل اليوم</span> <b>${mny(d.cash)}</b></span></header><div class="week">${d.week.map((x) => h`<div><b>${x.n}</b><i style="height:${Math.round(x.n / max * 68)}%"></i><span>${new Date(x.day + 'T12:00:00Z').toLocaleDateString(loc(), { weekday: 'short', timeZone: 'UTC' })}</span></div>`)}</div></section></div></div></div>`;
  html.after = async (v) => { const off = d.trips.length ? await homeMap($('[data-map]', v), d.trips) : null, stop = every(60, async () => { if (!$('dialog[open]')) await refresh(); }); return () => { off?.(); stop(); }; };
  return html;
};

// ---------- المزيد، والفلوس، والمسح الذكي ----------
VIEW.more = async () => h`${head('المزيد')}<div class="stack">${MORE().map(([t, l]) => h`<section><h2 style="margin-bottom:10px">${t}</h2><div class="tiles">${l.map(([k, i, n]) => h`<a class="card" href="#/${k}"><span class="c">${ic(i)}</span><b>${n}</b></a>`)}</div></section>`)}</div>`;
const moneyTabs = (on) => h`<div class="seg" style="margin-bottom:18px">${[['books', 'الحسابات'], ['cash', 'كاش المناديب'], ['settlements', 'فلوس العملاء'], ['invoices', 'الفواتير'], ['pay', 'مستحقات الفريق'], ['costs', 'مصاريف الشركة']].filter(([k]) => canOpen(k)).map(([k, l]) => h`<a href="#/${k}" class="${k === on ? 'on' : ''}">${l}</a>`)}</div>`;
for (const k of ['books', 'cash', 'settlements', 'invoices', 'pay', 'costs']) { const f = VIEW[k]; VIEW[k] = async (...a) => { const r = await f(...a); return staff() ? h`${moneyTabs(k)}${r}` : r; }; }
VIEW.scan = async () => { const L = await get('/lists'); return h`${head('امسح أي كود', 'شحنة أو بلتة، والسيستم يعرف المطلوب ويعمله')}<div class="stack"><section class="card stack">${L.warehouses.length > 1 ? whPick(L) : h`<input type="hidden" id="wh" value="${L.warehouses[0]?.id}">`}${scanBox('any', 'كود الشحنة أو البلتة')}</section>${['warehouse', 'admin', 'ops'].includes(ME.user.role) && h`<div class="row wrap">${btn('receiveAll', 'check', 'استلام كل اللي وصل')}</div>`}<section class="card"><header><h2>اتعمل دلوقتي</h2><span class="pill ok" id="sc-n">${scanned.length}</span></header><div id="sc">${scanRows()}</div></section></div>`; };
SCAN.any = async (code) => {
  const r = await post('/scan/any', { code });
  if (r.do === 'open') { location.hash = r.link; return; }
  if (r.do === 'load') { const x = await post(`/trips/${r.trip_id}/load`, { code: r.code }); toast(`اتحملت على ${r.trip}، ${x.loaded} من ${x.total} بلتة`); return; }
  await SCAN.receive(r.code);
};
