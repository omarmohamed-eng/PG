// يجعل التطبيق قابلاً للتثبيت ويفتح الواجهة حتى مع انقطاع الإنترنت.
// البيانات (/api) لا تُخزَّن أبداً حتى لا تظهر أرقام قديمة.
const CACHE = 'gym-shell-v11';
const SHELL = ['/', '/style.css', '/app.js', '/features.js', '/more.js', '/native.js', '/library.js', '/session.js', '/moves.js', '/foods.js', '/train2.js', '/food.js', '/day.js', '/programs.js', '/music.js', '/voice.js', '/connect.js', '/plus.js', '/brand.js', '/life8.js', '/icons.js', '/i18n.js', '/fonts/plex-ar-400.woff2', '/fonts/plex-ar-600.woff2', '/fonts/plex-ar-700.woff2', '/manifest.webmanifest', '/icons/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match('/'))));
});
