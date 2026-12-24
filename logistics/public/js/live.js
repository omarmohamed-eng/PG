// الخرائط المباشرة: مشتركة بين البرنامج وصفحة التتبع
const loaded = {};
// المكتبات الكبيرة تتحمل عند الحاجة فقط
const load = (src) => loaded[src] ||= new Promise((ok, no) => { const el = document.createElement(src.endsWith('.css') ? 'link' : 'script'); if (src.endsWith('.css')) { el.rel = 'stylesheet'; el.href = src; } else el.src = src; el.onload = ok; el.onerror = () => { delete loaded[src]; el.remove(); no(new Error('لا يوجد اتصال بالإنترنت')); }; document.head.append(el); });
let MAPCFG = null;
const LIVE = { moving: ['بيتحرك الآن', 'ok', '#0f6b5c'], stopped: ['واقف', 'wait', '#b07d0e'], offline: ['الإشارة مقطوعة', 'no', '#a63a24'], none: ['لسه مش مربوط', 'off', '#7b8f89'] };
const SRC = { device: 'جهاز تتبع', phone: 'موبايل السائق', sim: 'حركة تجريبية' };
const livePill = (s) => h`<span class="pill ${LIVE[s][1]}">${LIVE[s][0]}</span>`;
function since(at) {
  if (!at) return ''; const s = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 1000));
  return s < 60 ? h`<span>من ${s} ثانية</span>` : s < 3600 ? h`<span>من ${Math.floor(s / 60)} دقيقة</span>` : s < 172800 ? h`<span>من ${Math.floor(s / 3600)} ساعة</span>` : h`<span>${dd(at)}</span>`;
}
const mapBox = (cls = '', label = 'خريطة') => h`<div class="lmap ${cls}" data-map role="region" aria-label="${label}"></div>`;
async function mkMap(el, { center, zoom = 6, scroll = false } = {}) {
  MAPCFG ||= (await get('/public')).map; await Promise.all([load('/vendor/leaflet.css'), load('/vendor/leaflet.js')]);
  if (!el.isConnected) return null;
  const m = L.map(el, { scrollWheelZoom: scroll, attributionControl: true, zoomControl: false }).setView(center || [26, 38], zoom);
  L.control.zoom({ position: 'topright' }).addTo(m); m.attributionControl.setPrefix(false);
  let bad = 0; const tiles = L.tileLayer(MAPCFG.url, { attribution: MAPCFG.attr, maxZoom: 19 }).addTo(m);
  tiles.on('tileerror', () => { if (++bad === 4 && !$('.nomap', el)) { const n = document.createElement('div'); n.className = 'nomap'; n.textContent = tr('الشوارع لم تتحمل، لكن المواقع صحيحة'); el.append(n); } });
  tiles.on('tileload', () => { bad = -1e9; $('.nomap', el)?.remove(); });
  return m;
}
const pin = (icon, color, { heading = null, on = false, small = false } = {}) => L.divIcon({ className: '', iconSize: small ? [26, 26] : [40, 40], html: out(h`<div class="pin ${on ? 'on' : ''} ${small ? 'sm' : ''}" style="--c:${color}">${heading !== null && h`<i style="transform:rotate(${Number(heading)}deg)"></i>`}<span>${ic(icon)}</span></div>`) });
const spot = (p) => pin(p.kind === 'courier' ? 'bike' : 'truck', LIVE[p.state || 'moving'][2], { heading: p.state === 'moving' ? p.heading : null });
const tip = (html) => { const d = document.createElement('div'); paint(d, html); return d; };
const polyline = (pts, o = {}) => L.polyline(pts.map((p) => [p[0], p[1]]), { color: '#0f6b5c', weight: 5, opacity: 0.85, ...o });
const fit = (m, pts, max = 14) => { if (pts.length) m.fitBounds(L.latLngBounds(pts), { padding: [46, 46], maxZoom: max, animate: false }); };
// تحديث دوري يقف لما الصفحة تتقفل أو تتخبى
const every = (sec, f) => { const t = setInterval(() => { if (!document.hidden) f().catch(() => {}); }, sec * 1000); return () => clearInterval(t); };
// خريطة صغيرة لمكان شيء واحد ووجهته
async function oneMap(el, p) {
  const m = await mkMap(el, { center: [p.lat, p.lng], zoom: 12 }); if (!m) return null;
  const k = L.marker([p.lat, p.lng], { icon: spot(p), zIndexOffset: 500 }).addTo(m);
  if (p.dest) { L.marker(p.dest, { icon: pin(p.kind === 'courier' ? 'map-pin' : 'warehouse', '#142b26', { small: true }) }).addTo(m); polyline([[p.lat, p.lng], p.dest], { weight: 3, dashArray: '5 8', opacity: 0.6 }).addTo(m); fit(m, [[p.lat, p.lng], p.dest]); }
  return { map: m, move: (n) => { k.setLatLng([n.lat, n.lng]); k.setIcon(spot(n)); } };
}
const drop = (m) => { try { m?.remove(); } catch { /* الصفحة اتقفلت قبلها */ } };
