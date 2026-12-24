// الدخول والتنقل. آخر ملف يتحمل
// ---------- الدخول ----------
let demo = false, PUB = {}, land = localStorage.getItem('land') || 'EG';
const RICON = { admin: 'layout-dashboard', ops: 'route', warehouse: 'warehouse', driver: 'truck', courier: 'bike', client: 'shopping-bag' };
const demoSwitch = () => h`<section class="card"><header><h2>جرّب دور تاني</h2></header>${demoPick()}</section>`;
const demoPick = () => h`<div class="seg" style="margin-bottom:14px">${[['EG', 'نسخة مصر'], ['SA', 'نسخة السعودية']].map(([k, l]) => h`<button type="button" data-act="land" data-k="${k}" class="${land === k ? 'on' : ''}">${l}</button>`)}</div><div class="roles">${Object.entries(ROLE).map(([k, l]) => h`<button type="button" data-act="demo" data-role="${k}">${ic(RICON[k])}<span>${l}</span></button>`)}</div>`;
ACT.land = ({ k }) => { land = k; localStorage.setItem('land', k); boot.redraw(); };
ACT.demo = async ({ role }) => { await post('/demo-login', { country: land, role }); scanned = []; location.hash = ''; await boot(); };
let mode = 'login';
ACT.mode = ({ m }) => { mode = m; login(); };
function login() {
  document.body.className = '';
  const reg = mode === 'register', box = $('#app');
  paint(box, h`<div class="auth"><div class="ph"><h1>شحنتك من المصدر لحد باب العميل</h1><p>شاحنات ومستودعات وتوصيل وتحصيل في برنامج واحد، بنسخة لمصر ونسخة للسعودية.</p></div><div class="bx"><div class="row sp" style="margin-bottom:22px"><div class="brand" style="padding:0">${ic('route')}<span>دربك</span></div>${btn('lang', 'languages', LANG === 'ar' ? 'English' : 'العربية', 's')}</div>
    ${demo && !reg && h`<h2 style="margin-bottom:10px">جرّب البرنامج</h2>${demoPick()}<p class="mut sm" style="margin:10px 0 26px">الأسماء والأرقام في التجربة وهمية.</p>`}
    <h2 style="margin-bottom:14px">${reg ? 'حساب شركة جديد' : 'دخول'}</h2><form id="auth" class="stack" style="gap:13px" novalidate>${reg ? [field({ k: 'country', l: 'البلد', opts: { EG: 'مصر', SA: 'السعودية' } }), field({ k: 'company', l: 'اسم الشركة' }), field({ k: 'name', l: 'اسمك' })] : ''}${field({ k: 'phone', l: 'رقم الجوال', type: 'tel' })}<label class="f"><span>كلمة السر</span><input name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}"></label><div class="err-box" role="alert" style="margin:0" hidden></div><button class="btn p big">${reg ? 'إنشاء الحساب' : 'دخول'}</button></form><p style="margin-top:16px;text-align:center"><a href="#" data-act="mode" data-m="${reg ? 'login' : 'register'}">${reg ? 'عندي حساب' : 'شركة جديدة؟ افتح حساب'}</a></p></div></div>`);
  $('#auth').addEventListener('submit', async (e) => { e.preventDefault(); const er = $('.err-box'); er.hidden = true; try { await post(reg ? '/register' : '/login', values(e.target)); mode = 'login'; location.hash = ''; await boot(); } catch (x) { er.hidden = false; er.textContent = tr(x.message); } });
}

// ---------- التنقل ----------
const NAV = {
  staff: [[null, [['home', 'layout-dashboard', 'الرئيسية'], ['shipments', 'package', 'الشحنات'], ['delivery', 'bike', 'التوصيل'], ['trips', 'truck', 'الرحلات'], ['map', 'map', 'الخريطة'], ['cash', 'wallet', 'الفلوس'], ['more', 'menu', 'المزيد']]]],
  more: [['المستودع', [['scan', 'scan-line', 'امسح أي كود'], ['pallets', 'layers', 'البلتات'], ['orders', 'shopping-bag', 'طلبات المتاجر'], ['stock', 'boxes', 'المخزون']]], ['الشغل', [['clients', 'building-2', 'العملاء'], ['team', 'users', 'الفريق'], ['fleet', 'wrench', 'الأسطول والصيانة'], ['tickets', 'message-square-warning', 'الشكاوى']]], ['الشركة', [['reports', 'bar-chart-3', 'التقارير'], ['settings', 'settings', 'الأسعار والإعدادات'], ['account', 'user', 'حسابي']]]],
  client: [[null, [['home', 'layout-dashboard', 'الرئيسية'], ['shipments', 'package', 'الشحنات'], ['settlements', 'wallet', 'رصيدي'], ['orders', 'shopping-bag', 'طلبات المخزن'], ['stock', 'boxes', 'المخزون'], ['invoices', 'receipt', 'الفواتير'], ['tickets', 'message-square-warning', 'الشكاوى'], ['account', 'user', 'حسابي']]]],
  warehouse: [['scan', 'scan-line', 'امسح'], ['pallets', 'layers', 'البلتات'], ['orders', 'shopping-bag', 'تجهيز'], ['stock', 'boxes', 'المخزون'], ['delivery', 'bike', 'التوزيع'], ['account', 'user', 'حسابي']],
  courier: [['route', 'route', 'خط السير'], ['mycash', 'wallet', 'العهدة'], ['account', 'user', 'حسابي']],
  driver: [['drive', 'truck', 'رحلتي'], ['mytrips', 'route', 'كل الرحلات'], ['account', 'user', 'حسابي']],
};
const MORE = () => NAV.more.map(([t, l]) => [t, l.filter(([k]) => k !== 'team' || admin())]);
// الصفحات اللي جوه "الفلوس" و"المزيد" وصفحات بتتفتح من غيرها
const HIDDEN = [['settlements'], ['invoices'], ['receive']], UNDER = (k) => (staff() ? ['settlements', 'invoices'].includes(k) ? 'cash' : NAV.more.some(([, l]) => l.some((x) => x[0] === k)) ? 'more' : k : k);
const nav = () => (staff() ? NAV.staff : NAV[ME.user.role]), isApp = () => ['warehouse', 'courier', 'driver'].includes(ME.user.role);
const flat = () => (isApp() ? nav() : nav().flatMap((g) => g[1])), pages = () => (staff() ? [...flat(), ...MORE().flatMap((g) => g[1]), ...HIDDEN] : ME.user.role === 'warehouse' ? [...flat(), ['receive']] : flat());
function shell() {
  document.body.className = isApp() ? 'always' : '';
  const link = ([k, i, l]) => h`<a href="#/${k}" data-nav="${k}">${ic(i)}<span>${l}</span></a>`;
  if (isApp()) return paint($('#app'), h`<main class="app" id="view"></main><nav class="tabs-b">${flat().map(link)}</nav>`);
  paint($('#app'), h`<div class="shell"><aside class="side"><div class="brand">${ic('route')}<span class="f1">دربك</span><button class="btn ic s" data-act="menu" data-close id="mx" aria-label="إغلاق القائمة">${ic('x')}</button></div><nav>${nav().map(([t, l]) => h`${t && h`<p>${t}</p>`}${l.map(link)}`)}</nav><div class="me"><span class="av">${ME.user.name[0]}</span><div><b>${ME.user.name}</b><div class="mut sm">${ME.company.name}</div></div><button class="btn ic s" data-act="lang" aria-label="تغيير اللغة">${ic('languages')}</button></div></aside><main class="main" id="view"></main></div><nav class="tabs-b">${staff() ? ['home', 'shipments', 'map', 'cash', 'more'].map((k) => link(flat().find((x) => x[0] === k))) : h`${flat().slice(0, 4).map(link)}<button data-act="menu">${ic('menu')}<span>المزيد</span></button>`}</nav>`);
}
ACT.menu = () => $('.side').classList.toggle('open');
let seq = 0, leave = null;
async function route(quiet) {
  if (!ME) return; stopCam();
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?'), seg = path.split('/'), ok = pages().map((x) => x[0]);
  let k = seg[0]; if (k !== 'shipments' || !ME || isApp()) { if (!ok.includes(k) && !(k === 'shipments' && ME.user.role === 'warehouse')) k = ok[0]; }
  const my = ++seq, v = $('#view'), top = UNDER(k); if (!v) return;
  document.querySelectorAll('[data-nav]').forEach((a) => { a.classList.toggle('on', a.dataset.nav === top); a.toggleAttribute('aria-current', a.dataset.nav === top); }); $('.side')?.classList.remove('open');
  try { const html = await VIEW[k](seg.slice(1), new URLSearchParams(query)); if (my !== seq) return; const y = scrollY; paint(v, h`<div class="${quiet ? '' : 'fade'}">${html}</div>`); scrollTo(0, quiet ? y : 0); leave?.(); leave = null;
    if (html.after) html.after(v).then((off) => { if (my !== seq) off?.(); else leave = off; }).catch((e) => toast(e.message));
    document.title = `${tr('دربك')} · ${$('h1', v)?.textContent || ''}`; }
  catch (e) { if (my !== seq) return; if (e.status === 401) { ME = null; return login(); } paint(v, h`<section class="card">${empty('circle-alert', e.message)}<div style="text-align:center"><button class="btn" data-act="retry">حاول تاني</button></div></section>`); }
}
ACT.retry = () => route();
refresh = () => route(true);
boot.redraw = () => (ME ? refresh() : login());
async function boot() {
  // رابط السائق من واتساب: يدخل على طول، والرابط يختفي من شريط العنوان
  const link = /^\/d\/([\w-]{20,})$/.exec(location.pathname)?.[1]; let linkErr = '';
  if (link) { history.replaceState(null, '', '/'); try { await post('/enter/' + link); scanned = []; } catch (e) { linkErr = e.message; } }
  try { PUB = await get('/public'); demo = PUB.demo; ME = await get('/me'); land = ME.company.country; } catch (e) { ME = null; if (linkErr) { paint($('#app'), h`<div class="app">${empty('circle-alert', linkErr)}<button class="btn big" data-act="reload">حاول تاني</button></div>`); return; } if (e.status !== 401) { paint($('#app'), h`<div class="app">${empty('circle-alert', e.message)}<button class="btn big" data-act="reload">حاول تاني</button></div>`); return; } return login(); }
  if (await mustStart(!!link)) return startScreen();
  shell(); await route(); locate(); if (linkErr) toast(linkErr);
}
ACT.reload = () => location.reload();
addEventListener('hashchange', () => { document.querySelectorAll('dialog').forEach((d) => d.close()); route(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
