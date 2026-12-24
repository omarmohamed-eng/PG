// الخريطة المباشرة وربط GPS وإرسال موقع السائق والمندوب
let picked = null, showOnly = '';
const liveName = (x) => (x.kind === 'truck' ? x.plate : x.name);
const liveSub = (x) => (x.kind === 'truck' ? (x.trip ? h`<span>${x.trip.from_city} ← ${x.trip.to_city}</span>` : h`<span>من غير رحلة</span>`) : h`<span>باقي ${x.open} شحنة</span>`);
VIEW.map = async () => {
  let d = await get('/live');
  const all = () => [...d.trucks.map((t) => ({ ...t, kind: 'truck', key: `t${t.id}` })), ...d.couriers.map((c) => ({ ...c, kind: 'courier', key: `c${c.id}` }))].filter((x) => !showOnly || x.kind === showOnly);
  const list = () => all().map((x) => h`<button class="who ${picked === x.key ? 'on' : ''}" data-act="pickLive" data-key="${x.key}"><span class="av" style="background:${LIVE[x.state][2]}">${ic(x.kind === 'truck' ? 'truck' : 'bike')}</span><span class="f1"><b>${liveName(x)}</b><small class="sub">${liveSub(x)}</small></span><span style="text-align:end">${x.state === 'moving' && x.speed !== null ? h`<b class="num"><span>${nf(x.speed)} كم/س</span></b>` : livePill(x.state)}<small class="sub">${since(x.loc_at)}</small></span></button>`);
  const info = () => {
    const x = all().find((y) => y.key === picked); if (!x) return '';
    return h`<div class="livebox"><div class="row"><h2 class="f1">${liveName(x)}</h2>${livePill(x.state)}<button class="btn ic s" data-act="pickLive" data-key="${x.key}" aria-label="إغلاق">${ic('x')}</button></div>
      <dl class="kv" style="margin:12px 0">${x.trip && h`<dt>الرحلة</dt><dd><span>${x.trip.from_city} ← ${x.trip.to_city}</span></dd><dt>السائق</dt><dd>${x.trip.driver}</dd>`}${x.speed !== null && x.state === 'moving' && h`<dt>السرعة</dt><dd><span>${nf(x.speed)} كم/س</span></dd>`}${x.state === 'stopped' && x.still > 2 && h`<dt>واقف من</dt><dd class="${x.still >= 45 && x.trip ? 'bad' : ''}"><span>${nf(x.still)} دقيقة</span></dd>`}${x.left && h`<dt>الباقي</dt><dd><span>حوالي ${nf(x.left.km)} كم</span></dd><dt>الوصول من مكانها</dt><dd class="${x.trip && Date.parse(x.left.eta) > Date.parse(x.trip.eta) + 27e5 ? 'bad' : ''}">${dt(x.left.eta)}</dd>`}<dt>آخر إشارة</dt><dd>${x.loc_at ? since(x.loc_at) : '-'}</dd>${x.src && h`<dt>المصدر</dt><dd>${x.kind === 'courier' && x.src === 'phone' ? 'موبايل المندوب' : SRC[x.src]}</dd>`}${x.battery !== null && x.battery !== undefined && h`<dt>البطارية</dt><dd>${x.battery}%</dd>`}</dl>
      <div class="row wrap">${x.trip && h`<a class="btn s" href="#/trips/${x.trip.id}">الرحلة</a>`}${(x.phone || x.trip?.phone) && h`<a class="btn s" href="tel:${x.phone || x.trip.phone}">${ic('phone')}<span>اتصال</span></a>`}${x.lat !== null && h`<a class="btn s" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${x.lat},${x.lng}">${ic('navigation')}<span>خرائط Google</span></a>`}${x.kind === 'truck' && staff() && btn('gps', 'satellite-dish', 'ربط GPS', 's', { id: x.id })}</div></div>`;
  };
  const count = (s) => all().filter((x) => x.state === s).length;
  const top = () => h`<span class="pill ok"><span>${count('moving')} بيتحرك</span></span><span class="pill wait"><span>${count('stopped')} واقف</span></span>${count('offline') > 0 && h`<span class="pill no"><span>${count('offline')} إشارة مقطوعة</span></span>`}${count('none') > 0 && h`<span class="pill off"><span>${count('none')} مش مربوط</span></span>`}`;
  const html = h`${head('الخريطة المباشرة', 'مكان كل شاحنة ومندوب بالـ GPS، بيتحدث كل 10 ثواني', h`<div class="row wrap" data-count>${top()}</div>`)}
    <div class="livemap"><section class="card"><div class="seg" style="margin-bottom:10px">${[['', 'الكل'], ['truck', 'الشاحنات'], ['courier', 'المناديب']].map(([k, l]) => h`<button data-act="liveOnly" data-k="${k}" class="${showOnly === k ? 'on' : ''}">${l}</button>`)}</div><div class="wholist" data-list>${list()}</div></section><div class="mapwrap">${mapBox('big', 'الخريطة المباشرة')}<div data-info>${info()}</div></div></div>`;
  html.after = async (v) => {
    const m = await mkMap($('[data-map]', v), { scroll: true }); if (!m) return null;
    const marks = {}, trail = L.layerGroup().addTo(m); let first = true;
    for (const w of d.warehouses) if (w.lat != null) L.marker([w.lat, w.lng], { icon: pin('warehouse', '#142b26', { small: true }) }).bindTooltip(tip(h`<b>${w.name}</b>`)).addTo(m);
    const draw = () => {
      const now = all().filter((x) => x.lat !== null), keys = new Set(now.map((x) => x.key));
      for (const k in marks) if (!keys.has(k)) { marks[k].remove(); delete marks[k]; }
      for (const x of now) {
        const icon = pin(x.kind === 'truck' ? 'truck' : 'bike', LIVE[x.state][2], { heading: x.state === 'moving' ? x.heading : null, on: picked === x.key });
        if (marks[x.key]) marks[x.key].setLatLng([x.lat, x.lng]).setIcon(icon);
        else marks[x.key] = L.marker([x.lat, x.lng], { icon, title: liveName(x), alt: liveName(x) }).bindTooltip(tip(h`<b>${liveName(x)}</b>`), { direction: 'top', offset: [0, -20] }).on('click', () => ACT.pickLive({ key: x.key })).addTo(m);
      }
      if (first) { fit(m, now.map((x) => [x.lat, x.lng]), 12); first = false; }
    };
    const texts = () => { paint($('[data-list]', v), list()); paint($('[data-info]', v), info()); paint($('[data-count]', v), top()); v.querySelectorAll('[data-act=liveOnly]').forEach((b) => b.classList.toggle('on', b.dataset.k === showOnly)); };
    const path = async (move) => {
      const key = picked, x = all().find((y) => y.key === key); if (!x || (x.kind === 'truck' && !x.trip) || !staff()) { trail.clearLayers(); if (x?.lat != null && move) m.setView([x.lat, x.lng], 13); return; }
      const p = await get(x.kind === 'truck' ? `/trips/${x.trip.id}/path` : `/couriers/${x.id}/path`); if (picked !== key) return;
      trail.clearLayers(); if (p.points.length > 1) line(p.points).addTo(trail);
      if (p.to) { if (x.lat !== null) line([[x.lat, x.lng], p.to], { weight: 3, dashArray: '5 8', opacity: 0.55 }).addTo(trail); L.marker(p.to, { icon: pin('map-pin', '#142b26', { small: true }) }).addTo(trail); }
      for (const s of p.stops || []) L.marker([s.lat, s.lng], { icon: pin(s.stage === 'delivered' ? 'check' : 'package', s.stage === 'delivered' ? '#17683a' : s.flag ? '#a63a24' : '#5b7d74', { small: true }) }).bindTooltip(tip(h`<b>${s.to_name}</b> <span class="ltr">${s.code}</span>`)).addTo(trail);
      if (move) fit(m, [...p.points.map((q) => [q[0], q[1]]), ...(p.to ? [p.to] : []), ...(p.stops || []).map((s) => [s.lat, s.lng]), ...(x.lat !== null ? [[x.lat, x.lng]] : [])]);
    };
    const update = async () => { d = await get('/live'); if (!v.contains(m.getContainer())) return; draw(); texts(); await path(); };
    pickNow = async (key) => { picked = picked === key ? null : key; draw(); texts(); await path(true); };
    onlyNow = () => { picked = null; trail.clearLayers(); first = true; draw(); texts(); };
    draw(); if (picked) path(true).catch(() => {});
    const stop = every(10, update); return () => { stop(); pickNow = onlyNow = null; drop(m); };
  };
  return html;
};
let pickNow = null, onlyNow = null;
ACT.pickLive = ({ key }) => pickNow?.(key);
ACT.liveOnly = ({ k }) => { showOnly = k; onlyNow?.(); };

// خريطة الشاحنات في الرئيسية
const homeMap = async (el, trips) => {
  const m = await mkMap(el, { center: Object.values(ME.cities)[0] }); if (!m) return null;
  const on = trips.filter((t) => t.lat !== null), pts = [];
  for (const t of on) { const to = ME.cities[t.to_city]; line([[t.lat, t.lng], to], { weight: 3, dashArray: '5 8', opacity: 0.5 }).addTo(m); L.marker(to, { icon: pin('map-pin', '#142b26', { small: true }) }).bindTooltip(tip(h`<span>${t.to_city}</span>`)).addTo(m); L.marker([t.lat, t.lng], { icon: pin('truck', t.eta < new Date().toISOString() ? '#a63a24' : '#0f6b5c'), title: t.driver }).bindTooltip(tip(h`<b><span>${t.from_city} ← ${t.to_city}</span></b><br>${t.driver}`)).on('click', () => { location.hash = `#/trips/${t.id}`; }).addTo(m); pts.push([t.lat, t.lng], to); }
  fit(m, pts, 9); return () => drop(m);
};
// مسار الرحلة الفعلي
const tripMap = async (el, id, live) => {
  const m = await mkMap(el, { center: Object.values(ME.cities)[0] }); if (!m) return null;
  const g = L.layerGroup().addTo(m); let first = true;
  const draw = async () => {
    const p = await get(`/trips/${id}/path`); if (!el.isConnected) return; g.clearLayers();
    if (p.points.length > 1) line(p.points).addTo(g);
    const last = p.live?.lat != null ? p.live : null;
    L.marker(p.from, { icon: pin('package', '#5b7d74', { small: true }) }).addTo(g); L.marker(p.to, { icon: pin('map-pin', '#142b26', { small: true }) }).addTo(g);
    if (last) { line([[last.lat, last.lng], p.to], { weight: 3, dashArray: '5 8', opacity: 0.55 }).addTo(g); L.marker([last.lat, last.lng], { icon: spot({ ...last, kind: 'truck' }), zIndexOffset: 500 }).addTo(g); }
    if (first) { fit(m, [p.from, p.to, ...p.points.map((q) => [q[0], q[1]])]); first = false; }
    const box = $('[data-trip-live]'); if (box) paint(box, h`${last ? h`<div class="row wrap" style="margin-bottom:12px">${livePill(last.state)}<span class="mut sm">آخر إشارة</span><span class="sm">${since(last.loc_at)}</span></div>` : live && h`<div class="warn" style="margin-bottom:12px">${ic('satellite-dish')}<span>الشاحنة لسه مش بتبعت موقعها. اربط GPS من صفحة الأسطول أو خلي السائق يفتح البرنامج.</span></div>`}<dl class="kv">${last?.left && h`<dt>الباقي</dt><dd><span>حوالي ${nf(last.left.km)} كم</span></dd><dt>الوصول من مكانها</dt><dd>${dt(last.left.eta)}</dd>`}${p.points.length > 1 && h`<dt>المسافة الفعلية</dt><dd><span>${nf(p.km, 1)} كم</span></dd><dt>أعلى سرعة</dt><dd class="${p.max > 110 ? 'bad' : ''}"><span>${nf(p.max)} كم/س</span></dd>`}</dl>`);
  };
  await draw(); const stop = live ? every(10, draw) : () => {}; return () => { stop(); drop(m); };
};

// ---------- ربط GPS ----------
ACT.copy = async ({ text }) => { try { await navigator.clipboard.writeText(text); toast('اتنسخ'); } catch { toast('انسخ الرابط يدوياً'); } };
ACT.gps = async ({ id }) => {
  const g = await get(`/vehicles/${id}/gps`), link = (u) => h`<div class="row"><input readonly class="ltr" value="${u}" aria-label="رابط الربط">${btn('copy', 'copy', 'نسخ', '', { text: u })}</div>`;
  const d = modal('ربط GPS', h`<div class="stack"><div class="row sp"><b style="font-size:19px">${g.plate}</b><div class="row">${livePill(g.state)}<span class="sm">${since(g.loc_at)}</span></div></div>
    <div class="way"><span class="n">1</span><div><h3>موبايل السائق</h3><p class="mut" style="margin-bottom:10px">السائق ينزّل التطبيق، يدخل برقمه، ويوافق على الموقع مرة واحدة. مكانه بيوصل لوحده وقت الرحلة، حتى والشاشة مقفولة.</p><div class="row wrap"><div class="qr">${raw(g.app_qr)}</div><div class="stack f1" style="gap:9px"><p class="mut sm">السائق يصوّر الكود ده، أو ابعت له الرابط.</p><div class="row wrap"><a class="btn p" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`${tr('نزّل تطبيق السائق من هنا')}: ${g.app_url}`)}">${ic('message-circle')}<span>إرسال واتساب</span></a>${btn('copy', 'copy', 'نسخ', '', { text: g.app_url })}</div></div></div></div></div>
    <div class="way"><span class="n">2</span><div><h3>جهاز تتبع مركّب في الشاحنة</h3><p class="mut" style="margin-bottom:10px">اكتب رقم الجهاز (IMEI)، وخلي سيرفر الجهاز يبعت على رابط الشركة. ده شغل فني الجهاز مرة واحدة، والسائق مالوش دعوة بيه.</p>${link(g.company_url)}${admin() && h`<form data-imei class="row" style="margin-top:10px"><input name="gps_id" inputmode="numeric" value="${g.gps_id || ''}" placeholder="رقم الجهاز IMEI" aria-label="رقم الجهاز IMEI"><button class="btn p">حفظ</button></form>`}</div></div></div>`, { foot: h`<button class="btn p" data-x>تمام</button>` });
  $('[data-imei]', d)?.addEventListener('submit', async (e) => { e.preventDefault(); try { await post(`/vehicles/${id}/gps`, values(e.target)); toast('تم الحفظ'); refresh(); } catch (x) { toast(x.message); } });
};

// ---------- إرسال موقع السائق والمندوب ----------
const GEO = { watch: null, beat: null, state: '', sent: 0, busy: false, lock: null };
const qKey = () => `gps-${ME.user.id}`, queue = () => { try { return JSON.parse(localStorage.getItem(qKey())) || []; } catch { return []; } };
const geoOn = () => ['courier', 'driver'].includes(ME?.user.role) && (!ME.company.demo || sessionStorage.getItem('realgps') === '1');
const isAndroid = /Android/i.test(navigator.userAgent), appLink = () => PUB.apk && isAndroid && !APP;
function geoBar() {
  if (!['courier', 'driver'].includes(ME.user.role)) return '';
  if (APP) return appBar();
  if (appLink()) return h`<div class="warn geo">${ic('smartphone')}<span class="f1">نزّل التطبيق عشان مكانك يوصل لوحده والشاشة مقفولة</span><a class="btn s p" href="/download/darbak.apk">${ic('download')}<span>تحميل</span></a></div>`;
  if (!geoOn()) return h`<div class="warn geo">${ic('satellite-dish')}<span class="f1">المكان هنا حركة تجريبية</span>${btn('realGps', 'locate-fixed', 'جرّب موقعي', 's')}</div>`;
  const [cls, text] = { ok: ['g', 'موقعك بيوصل للشركة. سيب الصفحة مفتوحة.'], denied: ['r', 'اسمح بالموقع من إعدادات المتصفح عشان الشركة تشوف مكانك'], net: ['', 'مفيش نت، المواقع محفوظة وهتتبعت لوحدها'], fail: ['', 'الموبايل مش قادر يحدد مكانك دلوقتي'] }[GEO.state] || ['', 'بنحدد مكانك'];
  return h`<div class="warn geo ${cls}">${ic('satellite-dish')}<span class="f1">${text}</span></div>`;
}
const geoState = (s) => { if (GEO.state === s) return; GEO.state = s; const el = $('[data-geo]'); if (el) paint(el, geoBar()); };
ACT.realGps = () => confirmBox('جرّب موقعي', DEMO_GPS, async () => { sessionStorage.setItem('realgps', '1'); locate(); }, 'موافق');
// ---------- داخل تطبيق الأندرويد: خدمة الموبايل هي اللي بتبعت ----------
const APP = !!window.Capacitor?.isNativePlatform?.(), native = (m, o = {}) => window.Capacitor.nativePromise('DriverGps', m, o);
let NAT = {};
function appBar() {
  const s = NAT, bar = (cls, text, b) => h`<div class="warn geo ${cls}">${ic('satellite-dish')}<span class="f1">${text}</span>${b}</div>`;
  if (s.running && !s.gps) return bar('r', 'الموقع مقفول في الموبايل', btn('natSet', null, 'افتحه', 's', { what: 'gps' }));
  if (s.running) return s.error === 'net' ? bar('', 'مفيش نت، المواقع محفوظة وهتتبعت لوحدها') : s.sent ? bar('g', 'مكانك بيوصل للشركة، حتى لو قفلت الشاشة') : bar('', 'بنحدد مكانك');
  if (s.asked && !s.allowed) return bar('r', 'لازم توافق على الموقع الدقيق عشان الشركة تشوف مكانك', btn('natSet', null, 'الإعدادات', 's', { what: 'app' }));
  return bar('', 'شغّل الموقع مرة واحدة، وبعدها كله تلقائي', btn('natOn', 'locate-fixed', 'تشغيل', 's p'));
}
const natShow = (s) => { const asked = NAT.asked; NAT = { ...s, asked }; const el = $('[data-geo]'); if (el) paint(el, appBar()); };
const natStart = async () => { const s = await native('start', { title: tr('مكانك بيوصل للشركة'), text: tr('بيقف لوحده لما الشغل يخلص') }); NAT.asked = true; localStorage.setItem('gpsok', ME.user.id); natShow(s); };
ACT.natOn = () => (ME.company.demo ? confirmBox('تشغيل الموقع', DEMO_GPS, natStart, 'موافق') : natStart());
ACT.natSet = ({ what }) => native('settings', { what });
async function natLocate() {
  clearInterval(GEO.beat); const s = await native('status');
  // وافق قبل كده بنفس الحساب: يشتغل من غير أي ضغطة
  if (!s.running && s.allowed && localStorage.getItem('gpsok') === String(ME.user.id)) await natStart(); else natShow(s);
  GEO.beat = setInterval(async () => { if (!document.hidden && ME) natShow(await native('status')); }, 5000);
}
const DEMO_GPS = 'مكانك الحقيقي هيظهر على خريطة النسخة التجريبية، وأي حد معاه رابط التجربة يقدر يشوفه لحد ما البيانات تترجع من الأول كل يوم.';
async function geoSend() {
  if (GEO.busy || !ME) return; const q = queue(); if (!q.length) return;
  GEO.busy = true; const part = q.slice(0, 200);
  try { await post('/me/location', { points: part }); const rest = queue().filter((p) => p.at > part.at(-1).at); localStorage.setItem(qKey(), JSON.stringify(rest)); GEO.sent = Date.now(); geoState('ok'); } catch (e) { if (e.status) localStorage.removeItem(qKey()); else geoState('net'); }
  GEO.busy = false;
}
function geoPoint(p) {
  const q = queue(), c = p.coords, last = q.at(-1), at = Date.now(); if (last && at - last.at < 10000) return;
  q.push({ lat: c.latitude, lng: c.longitude, speed: c.speed, heading: Number.isFinite(c.heading) ? c.heading : null, accuracy: c.accuracy, at }); localStorage.setItem(qKey(), JSON.stringify(q.slice(-2000)));
  if (at - GEO.sent > 14000) geoSend();
}
async function awake() { try { if (geoOn() && document.visibilityState === 'visible') GEO.lock = await navigator.wakeLock?.request('screen'); } catch { /* البطارية ضعيفة أو المتصفح لا يدعمها */ } }
function geoStop() { if (APP) native('stop').catch(() => {}); if (GEO.watch !== null) navigator.geolocation.clearWatch(GEO.watch); clearInterval(GEO.beat); GEO.watch = null; GEO.state = ''; GEO.lock?.release().catch(() => {}); GEO.lock = null; }
function locate() {
  if (APP) { if (['courier', 'driver'].includes(ME?.user.role)) natLocate().catch((e) => toast(e.message)); return; }
  geoStop(); if (!geoOn() || !navigator.geolocation) return;
  const o = { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 }, err = (e) => geoState(e.code === 1 ? 'denied' : 'fail');
  GEO.watch = navigator.geolocation.watchPosition(geoPoint, err, o);
  // وهو واقف المتصفح ممكن ما يبعتش، فنسأله كل دقيقة
  GEO.beat = setInterval(() => { navigator.geolocation.getCurrentPosition(geoPoint, err, o); geoSend(); }, 60000);
  awake(); refresh();
}
document.addEventListener('visibilitychange', () => { if (APP) { if (!document.hidden && ME) locate(); } else awake(); }); addEventListener('online', geoSend);
