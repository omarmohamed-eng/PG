// الدخول والتنقل. آخر ملف يتحمل
// ---------- الدخول ----------
let demo = false, PUB = {}, land = localStorage.getItem('land') || (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Riyadh' ? 'SA' : 'EG');
const demoSwitch = () => h`<section class="card"><header><h2>جرّب دور تاني</h2></header>${demoPick()}</section>`;
// سؤالين بس: شغلك إيه؟ وانت مين؟ وكل إجابة تظهر مزاياها
const demoPick = () => { const k0 = demoKind(), list = WHO.filter((w) => !k0 || !w[5] || w[5].includes(k0)); return h`<div class="seg" style="margin-bottom:16px">${[['EG', 'نسخة مصر'], ['SA', 'نسخة السعودية']].map(([k, l]) => h`<button type="button" data-act="land" data-k="${k}" class="${land === k ? 'on' : ''}">${l}</button>`)}</div>
  <h3 class="q"><i>1</i><span>شغلك إيه؟</span></h3><div class="kpick">${[['', ['كل حاجة', 'boxes']], ...Object.entries(KIND)].map(([k, [l, i]]) => h`<button type="button" data-act="kind" data-k="${k}" class="${k0 === k ? 'on' : ''}">${ic(i)}<span>${l}</span></button>`)}</div>
  <h3 class="q"><i>2</i><span>انت مين؟</span></h3><div class="roles">${list.map(([l, role, job, i, d]) => h`<button type="button" data-act="demo" data-role="${role}" data-job="${job}">${ic(i)}<span>${l}<small class="sub">${d}</small></span></button>`)}</div>`; };
ACT.land = ({ k }) => { land = k; localStorage.setItem('land', k); redrawPick(); };
ACT.kind = ({ k }) => { localStorage.setItem('kind', k); redrawPick(); };
const redrawPick = () => { const d = $('dialog[open] [data-pick]'); if (d) return paint(d, demoPick()); if (ME) shell(); boot.redraw(); };
ACT.switchRole = () => modal('جرّب دور تاني', h`<div data-pick>${demoPick()}</div>`, { wide: 1 });
ACT.demo = async ({ role, job }) => { await post('/demo-login', { country: land, role, job: job || undefined }); document.querySelectorAll('dialog').forEach((d) => d.close()); scanned = []; skip = 0; location.hash = ''; await boot(); };
let mode = 'login';
ACT.mode = ({ m }) => { mode = m; login(); };
function login() {
  document.body.className = '';
  const reg = mode === 'register', box = $('#app');
  paint(box, h`<div class="auth"><div class="ph"><h1>شحنتك من المصدر لحد باب العميل</h1><p>شاحنات ومستودعات وتوصيل وتحصيل في برنامج واحد، بنسخة لمصر ونسخة للسعودية.</p></div><div class="bx"><div class="row sp" style="margin-bottom:22px"><div class="brand" style="padding:0">${ic('route')}<span>دربك</span></div>${btn('lang', 'languages', LANG === 'ar' ? 'English' : 'العربية', 's')}</div>
    ${demo && !reg && h`<h2 style="margin-bottom:10px">جرّب البرنامج</h2>${demoPick()}<p class="mut sm" style="margin:10px 0 26px">الأسماء والأرقام في التجربة وهمية.</p>`}
    <h2 style="margin-bottom:14px">${reg ? 'حساب شركة جديد' : 'دخول'}</h2><form id="auth" class="stack" style="gap:13px" novalidate>${reg ? [field({ k: 'country', l: 'البلد', opts: { EG: 'مصر', SA: 'السعودية' }, v: land, hint: 'بيحدد العملة والضريبة والمدن والإجازة وأوراق النقل' }), field({ k: 'company', l: 'اسم الشركة' }), field({ k: 'name', l: 'اسمك' }), h`<div><b>شغلك إيه؟</b><p class="mut sm" style="margin-bottom:9px">اختار كل اللي بتعمله، والبرنامج يظهر لك مزاياه</p>${kindPick(Object.keys(KIND))}</div>`] : ''}${field({ k: 'phone', l: 'رقم الجوال', type: 'tel', ph: '01xxxxxxxxx / 05xxxxxxxx', hint: 'رقم مصري أو سعودي، بكود الدولة أو من غيره' })}<label class="f"><span>كلمة السر</span><input name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}"></label><div class="err-box" role="alert" style="margin:0" hidden></div><button class="btn p big">${reg ? 'إنشاء الحساب' : 'دخول'}</button></form><p style="margin-top:16px;text-align:center"><a href="#" data-act="mode" data-m="${reg ? 'login' : 'register'}">${reg ? 'عندي حساب' : 'شركة جديدة؟ افتح حساب'}</a></p></div></div>`);
  $('#auth').addEventListener('submit', async (e) => { e.preventDefault(); const er = $('.err-box'); er.hidden = true; try { await post(reg ? '/register' : '/login', { ...values(e.target), ...(reg ? { kinds: kindsOf(e.target) } : {}) }); mode = 'login'; location.hash = ''; await boot(); } catch (x) { er.hidden = false; er.textContent = tr(x.message); } });
}

// ---------- التنقل ----------
// كل صفحة وأنواع الشغل اللي محتاجاها. من غير نوع = للكل
const FOR = { delivery: ['courier'], board: ['courier', 'freight'], pickups: ['courier'], trips: ['freight'], fleet: ['freight'], garage: ['freight'], whday: ['warehouse', 'courier'], mywork: ['warehouse', 'courier'], scan: ['warehouse', 'courier'], pallets: ['warehouse', 'freight'], orders: ['warehouse'], stock: ['warehouse'], inbound: ['warehouse'], customs: ['customs'] };
const P = {
  home: ['layout-dashboard', 'الرئيسية'], shipments: ['package', 'الشحنات'], delivery: ['bike', 'التوصيل'], trips: ['truck', 'الرحلات'], map: ['map', 'الخريطة'], more: ['menu', 'المزيد'], account: ['user', 'حسابي'],
  board: ['users', 'مين شغال'], pickups: ['package', 'استلام من التجار'], whday: ['warehouse', 'يوم المخزن'], mywork: ['route', 'جولة التجهيز'], inbound: ['download', 'بضاعة جاية'], scan: ['scan-line', 'امسح أي كود'], pallets: ['layers', 'البلتات'], orders: ['shopping-bag', 'طلبات المتاجر'], stock: ['boxes', 'المخزون'],
  desk: ['phone', 'خدمة العملاء'], calls: ['message-circle', 'مكالمات النهارده'], tickets: ['message-square-warning', 'الشكاوى'], clients: ['building-2', 'العملاء'], books: ['wallet', 'الحسابات'], cash: ['wallet', 'كاش المناديب'], settlements: ['handshake', 'فلوس العملاء'], invoices: ['receipt', 'الفواتير'], pay: ['hand-coins', 'مستحقات الفريق'], costs: ['banknote', 'مصاريف الشركة'],
  reports: ['bar-chart-3', 'التقارير'], garage: ['wrench', 'حالة الأسطول'], fleet: ['truck', 'الشاحنات والمستندات'], customs: ['ship', 'التخليص والحاويات'], team: ['users', 'الفريق'], settings: ['settings', 'الأسعار والإعدادات'], insight: ['bar-chart-3', 'أداء متجري'],
  route: ['route', 'خط السير'], mycash: ['wallet', 'العهدة'], mywallet: ['hand-coins', 'أرباحي'], drive: ['truck', 'رحلتي'], mytrips: ['route', 'كل الرحلات'], papers: ['file-text', 'أوراقي'],
};
const NAV = {
  admin: 'home shipments delivery trips whday customs map books more', ops: 'home shipments delivery trips map cash more',
  dispatch: 'home board shipments delivery trips pickups map more', accounts: 'books cash settlements invoices pay costs clients reports account', support: 'desk calls shipments tickets pickups map account', fleet: 'garage fleet trips map account', customs: 'customs shipments tickets clients account',
  whmanager: 'whday inbound orders stock mywork delivery pallets scan account', warehouse: 'mywork scan stock pallets account', courier: 'route mycash mywallet account', driver: 'drive mywallet papers mytrips account',
  client: 'home shipments settlements pickups orders stock inbound invoices insight tickets account',
};
const GROUPS = [['المخزن', 'whday mywork inbound stock orders pallets scan'], ['الطريق', 'board pickups delivery trips garage fleet'], ['العملاء', 'desk calls clients tickets'], ['الفلوس', 'books cash pay costs reports'], ['التخليص', 'customs'], ['الشركة', 'team settings account']];
const HIDE = { dispatch: 'books cash pay costs settlements invoices team settings reports' };
const canOpen = (k) => { const j = ME.user.job; if (k === 'team' && !admin()) return false; if (j && (HIDE[j] || '').split(' ').includes(k)) return false; return !['books', 'pay', 'costs'].includes(k) || !j || j === 'accounts'; };
const who = () => ME.user.job || ME.user.role;
const item = (k) => [k, P[k][0], (ME.user.role === 'driver' && k === 'mywallet' && 'فلوسي') || (ME.user.role === 'warehouse' && !ME.user.job && k === 'mywork' && 'شغلي') || (k === 'settlements' && merchant() && 'رصيدي') || (k === 'books' && admin() && 'الفلوس') || P[k][1]];
const list = (keys) => keys.split(' ').filter((k) => hasKind(FOR[k]) && canOpen(k)).map(item);
const MORE = () => GROUPS.map(([t, l]) => [t, list(l)]).filter(([, l]) => l.length);
const isApp = () => ['warehouse', 'courier', 'driver'].includes(ME.user.role) && !ME.user.job;
const flat = () => list(NAV[who()]);
// الموظف يقدر يفتح أي صفحة من رابط داخل صفحة تانية، والخادم هو اللي بيحدد التعديل
const EXTRA = () => (staff() ? Object.keys(P).filter((k) => !['route', 'mycash', 'mywallet', 'drive', 'mytrips', 'papers', 'insight'].includes(k) && canOpen(k)) : ME.user.role === 'warehouse' ? ['receive', 'orders', 'inbound', 'delivery', 'whday'] : []);
const pages = () => [...flat().map((x) => x[0]), ...EXTRA(), ...(staff() ? ['receive'] : [])];
const UNDER = (k) => { const f = flat().map((x) => x[0]); return f.includes(k) ? k : ['settlements', 'invoices', 'pay', 'costs', 'cash', 'books'].includes(k) ? (f.includes('books') ? 'books' : 'cash') : 'more'; };
function shell() {
  document.body.className = isApp() ? 'always' : '';
  const link = ([k, i, l]) => h`<a href="#/${k}" data-nav="${k}">${ic(i)}<span>${l}</span></a>`;
  if (isApp()) return paint($('#app'), h`<main class="app" id="view"></main><nav class="tabs-b">${flat().map(link)}</nav>`);
  paint($('#app'), h`<div class="shell"><aside class="side"><div class="brand">${ic('route')}<span class="f1">دربك</span><button class="btn ic s" data-act="menu" data-close id="mx" aria-label="إغلاق القائمة">${ic('x')}</button></div><nav>${flat().map(link)}</nav>${!!ME.company.demo && h`<button class="btn s" style="margin:8px 4px 0" data-act="switchRole">${ic('users')}<span>جرّب دور تاني</span></button>`}<div class="me"><span class="av">${ME.user.name[0]}</span><div><b>${ME.user.name}</b><div class="mut sm">${jobName(ME.user.role, ME.user.job)}</div></div><button class="btn ic s" data-act="lang" aria-label="تغيير اللغة">${ic('languages')}</button></div></aside><main class="main" id="view"></main></div><nav class="tabs-b">${flat().some((x) => x[0] === 'more') ? ['home', 'shipments', ME.user.job === 'dispatch' ? 'board' : 'map', ME.user.job === 'dispatch' ? 'map' : admin() ? 'books' : 'cash', 'more'].map((k) => link(item(k))) : h`${flat().slice(0, 4).map(link)}<button data-act="menu">${ic('menu')}<span>المزيد</span></button>`}</nav>`);
}
ACT.menu = () => $('.side').classList.toggle('open');
let seq = 0, leave = null;
async function route(quiet) {
  if (!ME) return; stopCam();
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?'), seg = path.split('/'), ok = pages();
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
