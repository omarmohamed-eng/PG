// باب للتجربة على iPhone وهمي: يمرر كل حاجة لسيرفر التجربة، ويدخل بالدور المطلوب، ويسجل اللي التطبيق شايفه. للاختبار بس
import http from 'node:http';
const UP = { host: '127.0.0.1', port: 3111 };
const probe = `addEventListener('load', () => setTimeout(() => fetch('/__seen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hash: location.hash, title: document.title, native: document.documentElement.className, plugins: Object.keys(window.Capacitor?.Plugins || {}), top: getComputedStyle(document.querySelector('.bar-t') || document.body).paddingTop, voices: speechSynthesis.getVoices().filter((v) => v.lang.startsWith('ar')).map((v) => v.lang) }) }), 4000));`;
let next = null; // الدور والصفحة اللي التطبيق هيفتح عليهم المرة الجاية
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__next') { next = u.search; return res.end('ok\n'); }
  if (u.pathname === '/' && next) { const to = next; next = null; return res.writeHead(302, { Location: `/__as${to}`, 'Cache-Control': 'no-store' }).end(); }
  if (u.pathname === '/__probe.js') return res.setHeader('Content-Type', 'text/javascript').end(probe);
  if (u.pathname === '/__seen') { let b = ''; req.on('data', (c) => { b += c; }).on('end', () => { console.log('SEEN', b); res.end('{}'); }); return; }
  if (u.pathname === '/__as') return fetch(`http://127.0.0.1:3111/api/public`).then((r) => r.json()).then(async (d) => {
    const id = d.nurseries[0].people.find((p) => p.role === u.searchParams.get('role')).id;
    const r = await fetch('http://127.0.0.1:3111/api/demo-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
    res.writeHead(302, { 'Set-Cookie': r.headers.get('set-cookie'), Location: `/#/${u.searchParams.get('go')}` }).end();
  });
  const up = http.request({ ...UP, method: req.method, path: req.url, headers: { ...req.headers, 'accept-encoding': 'identity' } }, (r) => {
    if (u.pathname !== '/') { res.writeHead(r.statusCode, r.headers); return r.pipe(res); }
    let b = ''; r.setEncoding('utf8').on('data', (c) => { b += c; }).on('end', () => { const h = { ...r.headers }; delete h['content-length']; delete h.etag; res.writeHead(r.statusCode, h).end(b.replace('</body>', '<script src="/__probe.js"></script></body>')); });
  });
  up.on('error', () => res.writeHead(502).end()); req.pipe(up);
}).listen(3112, () => console.log('door 3112'));
