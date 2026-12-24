// تجربة التطبيق على محاكي أندرويد: دخول، تشغيل الموقع، قفل الشاشة، والتأكد إن السيرفر بيستقبل الحركة
const { execFileSync } = require('node:child_process');
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8' }), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const APP = 'co.digitell.darbak', B = 'http://127.0.0.1:4100', fix = (lat, lng) => adb('emu', 'geo', 'fix', String(lng), String(lat));
let id = 0;
async function page() {
  for (let i = 0; i < 40; i++) {
    try {
      const pid = adb('shell', 'pidof', APP).trim(); adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
      const t = (await (await fetch('http://127.0.0.1:9333/json', { signal: AbortSignal.timeout(5000) })).json()).find((x) => x.type === 'page' && x.url.includes(':4100'));
      if (t) { const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); if (await run(ws, `document.readyState === 'complete' && location.origin !== 'null' && !!document.querySelector('.roles, #view h2')`)) return ws; ws.close(); }
    } catch { /* التطبيق لسه بيفتح */ }
    await wait(2000);
  }
  throw new Error('page not found');
}
const run = (ws, js) => new Promise((ok, no) => { const n = ++id; setTimeout(() => no(new Error(`no answer: ${js.slice(0, 80)}`)), 20000); const f = (e) => { const m = JSON.parse(e.data); if (m.id !== n) return; ws.removeEventListener('message', f); m.result.exceptionDetails ? no(new Error(JSON.stringify(m.result.exceptionDetails).slice(0, 400))) : ok(m.result.result.value); }; ws.addEventListener('message', f); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression: js, awaitPromise: true, returnByValue: true, userGesture: true } })); });
const note = (m) => console.log(`::notice title=emulator::${m}`);
(async () => {
  const login = await fetch(`${B}/api/demo-login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"country":"EG","role":"admin"}' }), cookie = login.headers.get('set-cookie').split(';')[0];
  const truck = async () => (await (await fetch(`${B}/api/live`, { headers: { cookie } })).json()).trucks.find((t) => t.src === 'phone');
  const until = async (lat, name) => { for (let i = 0; i < 30; i++) { fix(lat, 30.9); const t = await truck(); if (t && Math.abs(t.lat - lat) < 0.0005) { note(`${name}: ${t.lat},${t.lng} battery ${t.battery}`); return; } await wait(3000); } throw new Error(`${name}: no position, last ${JSON.stringify(await truck())} log ${adb('logcat', '-d', '-t', '60', '*:E').slice(-2500)}`); };
  adb('install', '-r', '-g', process.argv[2]); adb('shell', 'dumpsys', 'deviceidle', 'whitelist', `+${APP}`); adb('shell', 'am', 'start', '-n', `${APP}/.MainActivity`);
  let ws = await page(); await run(ws, `fetch('/api/demo-login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"country":"EG","role":"driver"}'}).then(()=>{setTimeout(()=>location.reload(),200)})`); ws.close(); await wait(5000);
  ws = await page(); note(`bar before: ${await run(ws, `document.querySelector('[data-geo]').innerText`)}`);
  await run(ws, `document.querySelector('[data-act=natOn]').click()`); await wait(1000); await run(ws, `document.querySelector('dialog[open] footer .btn').click()`);
  await until(30.1, 'open'); await wait(6000); note(`bar after: ${await run(ws, `document.querySelector('[data-geo]').innerText`)}`); ws.close();
  adb('shell', 'input', 'keyevent', 'KEYCODE_HOME'); await until(30.15, 'background');
  adb('shell', 'input', 'keyevent', 'KEYCODE_SLEEP'); await wait(2000); note(`awake: ${/mWakefulness=(\w+)/.exec(adb('shell', 'dumpsys', 'power'))[1]}`);
  await until(30.2, 'screen off'); await wait(90000); await until(30.25, 'screen off 90s later');
  // قطع النت: النقاط تتحفظ وتوصل بعدها
  adb('shell', 'svc', 'wifi', 'disable'); adb('shell', 'svc', 'data', 'disable'); for (let i = 0; i < 5; i++) { fix(30.3 + i / 100, 30.9); await wait(9000); }
  adb('shell', 'svc', 'wifi', 'enable'); adb('shell', 'svc', 'data', 'enable'); await until(30.4, 'after offline');
  const trip = (await truck()).trip.id, pts = (await (await fetch(`${B}/api/trips/${trip}/path`, { headers: { cookie } })).json()).points.map((p) => p[0]); note(`offline points kept: ${pts.filter((x) => x > 30.295 && x < 30.345).length}`);
  adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP'); adb('shell', 'wm', 'dismiss-keyguard'); adb('shell', 'am', 'start', '-n', `${APP}/.MainActivity`); ws = await page();
  await run(ws, `post('/logout').then(()=>ACT.logout()).catch(()=>ACT.logout().catch(()=>{}))`); await wait(5000);
  const on = adb('shell', 'dumpsys', 'activity', 'services', APP).includes('GpsService'); note(`service after logout: ${on}`); if (on) throw new Error('service still running after logout');
  note('ALL PASSED'); process.exit(0);
})().catch((e) => { console.log(`::error title=emulator::${String(e.message).replace(/\n/g, '%0A')}`); process.exit(1); });
