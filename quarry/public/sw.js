// الشاشات بتفتح من غير نت، والبيانات عمرها ما بتتخزن هنا
const V = 'metr-2', SHELL = ['/', '/app.css', '/app.js', '/ui.js', '/pages.js', '/gate.js', '/icons.js', '/start.js', '/sa/app.js', '/sa/ui.js', '/sa/pages.js', '/sa/gate.js', '/sa/icons.js', '/fonts/ibm-plex-sans-arabic-arabic-400-normal.woff2', '/fonts/ibm-plex-sans-arabic-arabic-600-normal.woff2', '/fonts/ibm-plex-sans-arabic-latin-400-normal.woff2', '/fonts/ibm-plex-sans-arabic-latin-600-normal.woff2'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== V).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api')) return;
  const key = e.request.mode === 'navigate' ? '/' : e.request;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(V).then((x) => x.put(key, c)); } return r; }).catch(() => caches.match(key).then((r) => r || Response.error())));
});
