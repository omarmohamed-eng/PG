// الواجهة والألعاب تفتح من غير نت. البيانات (/api) ما بتتخزنش عشان ما تظهرش أرقام قديمة أو صور أطفال على الجهاز
const CACHE = 'nursery-v3';
const SHELL = ['/', '/style.css', '/manifest.webmanifest', '/icons/icon-192.png', '/fonts/readex-pro-arabic-wght-normal.woff2', '/fonts/readex-pro-latin-wght-normal.woff2', ...['icons', 'pics', 'en', 'sa', 'core', 'fees', 'day', 'kids', 'talk', 'learn', 'games', 'family', 'setup', 'native', 'app'].map((f) => `/js/${f}.js`)];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/download/')) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok && r.status === 200) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request).then((r) => r || Response.error())));
});
self.addEventListener('push', (e) => { const d = e.data?.json() || {}; e.waitUntil(self.registration.showNotification(d.title || 'براعم', { body: d.body, icon: '/icons/icon-192.png', dir: 'auto', data: d.link || '#/' })); });
self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then((ws) => { const w = ws[0], url = `/${e.notification.data}`; return w ? w.focus().then(() => w.navigate(url)) : self.clients.openWindow(url); })); });
