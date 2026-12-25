// التطبيق بيفتح من غير نت: ملفات الشكل محفوظة، والبيانات محفوظة متشفرة في الجهاز.
const V = 'fk-3';
const CORE = ['/', '/app.css', '/app.js', '/core.js', '/calc.js', '/icons.js', '/native.js', '/push.js', '/widget.js', '/manifest.webmanifest', '/img/icon-192.png',
  ...['arabic', 'latin'].flatMap((s) => [400, 500, 600, 700].map((w) => `/fonts/readex-${s}-${w}.woff2`))];
self.addEventListener('install', (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== V).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/download/')) return;
  const keep = (r) => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(V).then((x) => x.put(e.request, c))); } return r; };
  if (/^\/(fonts|emoji|img)\//.test(u.pathname)) e.respondWith(caches.match(e.request).then((m) => m || fetch(e.request).then(keep)));
  else e.respondWith(fetch(e.request).then(keep).catch(() => caches.match(e.request.mode === 'navigate' ? '/' : e.request).then((m) => m || Response.error())));
});
self.addEventListener('push', (e) => {
  let m = {}; try { m = e.data.json(); } catch { /* نص عام تحت */ }
  e.waitUntil(self.registration.showNotification(m.t || 'فكرني', { body: m.b || '', icon: '/img/icon-192.png', badge: '/img/icon-192.png', tag: m.t, dir: 'auto' }));
});
self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then((c) => (c[0] ? c[0].focus() : self.clients.openWindow('/#ren')))); });
