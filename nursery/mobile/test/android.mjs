// تجربة التطبيق نفسه على موبايل أندرويد وهمي: دخول، شاشات، ألعاب، زرار الرجوع، وإشعار والتطبيق مقفول
import { _android } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const PKG = 'co.digitell.nursery', API = process.env.API || 'http://127.0.0.1:3111', OUT = process.env.OUT || 'shots';
mkdirSync(OUT, { recursive: true });
const sh = (...a) => execFileSync('adb', ['shell', ...a], { encoding: 'utf8' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, f, ms = 60000) => { const end = Date.now() + ms; for (;;) { const r = await Promise.resolve().then(f).catch(() => null); if (r) return r; if (Date.now() > end) throw new Error(`ما حصلش: ${what}`); await wait(1000); } };

const [phone] = await _android.devices(); phone.setDefaultTimeout(60000);
const shot = async (n) => { await wait(900); writeFileSync(`${OUT}/${n}.png`, await phone.screenshot()); console.log('📷', n); };
sh('am', 'start', '-n', `${PKG}/.MainActivity`);
const page = await (await phone.webView({ pkg: PKG })).page(); page.setDefaultTimeout(45000);
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
process.on('uncaughtException', async (e) => { // سبب الفشل: الشاشة وقتها، ومكان الصفحة، وأخطاءها
  console.log('failed:', e.message, '\nurl', page.url(), '\nerrors', errors, '\ntext', await page.evaluate(() => document.body?.innerText.slice(0, 400)).catch((x) => x.message)); await shot('99-failed').catch(() => {});
  console.log(sh('logcat', '-d', '-t', '4000').split('\n').filter((l) => /Capacitor|chromium|AndroidRuntime/.test(l)).slice(-60).join('\n')); process.exit(1);
});
for (let i = 0; i < 5; i++) { // الموبايل الوهمي ساعات بيبدأ قبل ما شبكته تشتغل: صفحة "مفيش اتصال" تظهر، وزرارها لازم يكمل
  await page.waitForSelector('.roles button, #again'); if (!(await page.$('#again'))) break; console.log('offline page first'); await shot(`0-offline-${i}`); await page.click('#again').catch(() => {}); await wait(3000);
}
await page.waitForSelector('.roles button'); await wait(1500); await shot('1-login');

const plugins = await page.evaluate(() => Object.keys(window.Capacitor.Plugins)); console.log('plugins', plugins.join(' '));
for (const p of ['Phone', 'TextToSpeech', 'Haptics', 'StatusBar', 'LocalNotifications', 'App']) assert.ok(plugins.includes(p), p);
console.log('WebView', await page.evaluate(() => navigator.userAgent.match(/Chrome\/\S+/)?.[0]), 'safe top', await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--safe-area-inset-top')));
console.log('voices', JSON.stringify(await page.evaluate(() => window.Capacitor.Plugins.TextToSpeech.getSupportedLanguages().then((r) => r.languages.filter((x) => /^(ar|en)/.test(x))).catch((e) => String(e)))));

// ولي الأمر
await page.locator('.roles button').last().click(); await page.waitForSelector('.tabs-b a'); await wait(1500); await shot('2-parent-day');
for (const [i, k] of [['3', 'pay'], ['4', 'chat'], ['5', 'kid']]) { await page.evaluate((x) => { location.hash = `#/${x}`; }, k); await wait(2000); await shot(`${i}-parent-${k}`); }
await page.evaluate(() => { location.hash = '#/play'; }); await page.click('[data-act=startplay]'); await page.waitForSelector('.gtile'); await shot('6-games');
await page.locator('.gtile').first().click(); await page.waitForSelector('.gopts button'); await shot('7-game');
sh('input', 'keyevent', '4'); await page.waitForSelector('.gtile'); // زرار الرجوع يرجع للألعاب مش يقفل التطبيق
console.log('back button ok');

// إشعار من السيرفر والتطبيق مش قدام المستخدم
const me = await page.evaluate(() => fetch('/api/me').then((r) => r.json())), kid = me.kids[0];
const demo = await (await fetch(`${API}/api/public`)).json(), boss = demo.nurseries.find((n) => n.country === me.nursery.country).people.find((p) => p.role === 'manager');
const as = async (cookie, path, body) => { const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) }); assert.equal(r.status, 200, await r.clone().text()); return r; };
const cookie = (await as('', '/api/demo-login', { id: boss.id })).headers.get('set-cookie').split(';')[0];
await as(cookie, '/api/incidents', { id: kid.id, place: 'الجنينة', what: 'وقعة بسيطة على الركبة', action: 'اتنضفت وحطينا لزقة' });
await page.evaluate((after) => window.Capacitor.Plugins.Phone.alerts({ on: false }).then(() => window.Capacitor.Plugins.Phone.alerts({ on: true, lang: 'ar', after })), me.last_note);
sh('input', 'keyevent', '3');
await until('الإشعار يظهر', () => sh('dumpsys', 'notification', '--noredact').includes('بلاغ عن'));
sh('cmd', 'statusbar', 'expand-notifications'); await wait(2500); await shot('8-notification');
await until('الإشعار يتداس', () => { // مكان الإشعار من شجرة الشاشة، والضغط باللمس زي المستخدم
  sh('uiautomator', 'dump', '/sdcard/ui.xml');
  const nodes = [...sh('cat', '/sdcard/ui.xml').matchAll(/<node [^>]*?text="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)];
  const n = nodes.find((m) => m[1].replace(/&#(\d+);/g, (_, c) => String.fromCodePoint(+c)).includes('بلاغ عن'));
  if (!n) { console.log('on screen:', nodes.map((m) => m[1]).filter(Boolean).join(' | ')); return false; }
  const [x1, y1, x2, y2] = n.slice(2).map(Number); sh('input', 'tap', String((x1 + x2) >> 1), String((y1 + y2) >> 1)); return true;
});
await until('الإشعار يفتح يوم الطفل', () => page.evaluate(() => location.hash.startsWith('#/day/'))); await wait(2000); await shot('9-opened-from-notification');
console.log('notification ok');

// المدرسة
await page.evaluate(async (id) => { await fetch('/api/demo-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }); location.hash = ''; location.reload(); }, demo.nurseries[0].people.find((p) => p.role === 'teacher').id);
await wait(5000); await shot('10-teacher');
assert.deepEqual(errors, []); await phone.close(); console.log('✓ التطبيق شغال على أندرويد');
