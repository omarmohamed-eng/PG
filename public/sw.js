/* Offline shell: static files are cached, patient data (/api) always goes to the network. */
const CACHE = 'clinic-shell-v17';
const SHELL = ['/', '/style.css', '/config.js', '/js/en.js', '/js/i18n.js', '/js/core.js', '/js/views-main.js', '/js/views-clinical.js', '/js/views-finance.js', '/js/views-extra.js', '/js/voice.js', '/js/sigpad.js', '/js/views-jan.js', '/js/views-growth.js', '/js/pdf.js', '/js/docs-render.js', '/js/views-docs.js', '/js/views-plus.js', '/js/views-reports.js', '/js/views-owner.js', '/js/views-clinical2.js', '/js/views-login.js', '/js/views-branches.js', '/js/views-custom.js', '/js/views-work.js', '/manifest.webmanifest', '/img/clinic.jpg', '/img/consult.jpg', '/icons/icon-192.png', '/icons/icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request).then((hit) => hit || caches.match('/'))));
});
