// الواجهة تفتح بدون إنترنت. البيانات (/api) لا تُخزَّن حتى لا تظهر أرقام قديمة.
const CACHE = 'logistics-v5';
const SHELL = ['/', '/style.css', '/js/icons.js', '/js/en.js', '/js/core.js', '/js/live.js', '/js/staff.js', '/js/field.js', '/js/map.js', '/js/pallets.js', '/js/easy.js', '/js/work.js', '/js/app.js', '/vendor/leaflet.js', '/vendor/leaflet.css', '/vendor/jsqr.js', '/manifest.webmanifest', '/icons/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || /^\/[tdo]\//.test(u.pathname) || u.pathname.startsWith('/download/')) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request).then((r) => r || Response.error())));
});
