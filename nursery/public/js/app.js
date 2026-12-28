// الدخول والتنقل. آخر ملف يتحمل
let PUB = {};
const APP = 'براعم';
const authPage = (body) => h`<div class="auth"><div class="ph"><h1>الحضانة كلها في مكان واحد</h1><p>المصاريف واضحة، ويوم الطفل عند أهله لحظة بلحظة، وألعاب بتعلمه بجد.</p></div><div class="bx"><div class="row sp" style="margin-bottom:22px"><div class="brand">${ic('flower-2')}${APP}</div><button class="btn s" data-act="lang">${ic('languages')}<span translate="no">${raw(LANG === 'ar' ? 'English' : 'العربية')}</span></button></div>${body}</div></div>`;
const landSeg = () => h`<div class="seg" role="group" aria-label="البلد">${PUB.countries.map((c) => h`<button type="button" data-act="land" data-c="${c.code}" class="${c.code === LAND ? 'on' : ''}" aria-pressed="${c.code === LAND}">${c.name}</button>`)}</div>`;
const apk = () => PUB.apk && !window.Capacitor && h`<a class="btn mt" href="/download/nursery.apk" download>${ic('smartphone')}تنزيل تطبيق أندرويد</a>`;
function login(pickN) {
  document.documentElement.dataset.c = 'violet'; const n = PUB.demo && (PUB.nurseries.find((x) => x.country === LAND) || PUB.nurseries[0]);
  paint($('#app'), authPage(PUB.demo ? h`<h2>جرّب السيستم</h2><p class="mut" style="margin:4px 0 14px">اختار البلد، وبعدها هتدخل بدور مين. الأسماء والأرقام كلها وهمية.</p>${landSeg()}<p class="b" style="margin:14px 0 10px">${n.name}</p><div class="roles">${n.people.map((p) => h`<button data-act="demo" data-id="${p.id}"><span class="tone t-v">${ic(RICON[p.role])}</span><span>${RN[p.role]}<small class="sub">${p.name}</small></span></button>`)}</div><p class="mut sm mt">التجربة بتبدأ 11:05 الصبح في يوم شغل، والبيانات بترجع لأولها كل 4 ساعات.</p>${apk()}`
    : h`<h2 style="margin-bottom:14px">دخول</h2><form id="auth" class="stack" novalidate>${field({ k: 'phone', l: 'رقم الموبايل', type: 'tel', hint: PUB.countries && PUB.countries.map((c) => `${c.name} ${c.phone}`).join(' · ') })}<label class="f"><span>كلمة السر</span><input name="password" type="password" autocomplete="current-password"></label>${pickN && field({ k: 'nursery_id', l: 'اختار الحضانة', opts: pickN.map((s) => [s.id, s.name]) })}<div class="err-box" role="alert" hidden></div><button class="btn p big">دخول</button><p class="mut sm">نسيت كلمة السر؟ اطلب من الحضانة رابط دخول جديد.</p>${PUB.signup && h`<a class="btn" href="#/start">افتح حساب لحضانتك</a>`}${apk()}</form>`));
  $('#auth')?.addEventListener('submit', async (e) => { e.preventDefault(); const v = values(e.target), er = $('.err-box'); er.hidden = true; try { const r = await post('/login', v); if (r.nurseries) { login(r.nurseries); $('[name=phone]').value = v.phone; $('[name=password]').value = v.password; return; } await boot(); } catch (x) { er.hidden = false; er.textContent = tr(x.message); } });
}
function start() { // حضانة جديدة: البلد أول اختيار
  if (!PUB.signup) return login(); const c = PUB.countries.find((x) => x.code === LAND);
  paint($('#app'), authPage(h`<h2>افتح حساب لحضانتك</h2><p class="mut" style="margin:4px 0 14px">البلد بتظبط العملة وكود الموبايل والتوقيت.</p>${landSeg()}<form id="su" class="stack mt" novalidate>${[{ k: 'nursery', l: 'اسم الحضانة' }, { k: 'name', l: 'اسم المديرة' }, { k: 'phone', l: 'رقم الموبايل', type: 'tel', ph: c.phone }, { k: 'password', l: 'كلمة السر', type: 'password', hint: '8 حروف أو أرقام على الأقل' }, { k: 'code', l: 'كود الاشتراك' }].map(field)}<div class="err-box" role="alert" hidden></div><button class="btn p big">افتح الحساب</button><a class="btn" href="#/">عندي حساب</a></form>`));
  $('#su').addEventListener('submit', async (e) => { e.preventDefault(); const er = $('.err-box'); er.hidden = true; try { await post('/signup', { ...values(e.target), country: LAND }); location.hash = '#/'; await boot(); } catch (x) { er.hidden = false; er.textContent = tr(x.message); } });
}
ACT.land = ({ c }) => { const f = $('#su'), v = f && values(f); setLand(c); if (!f) return login(); start(); for (const [k, x] of Object.entries(v)) $(`#su [name=${k}]`).value = x; };
async function invite(token) {
  let d; try { PUB = await get('/public'); d = await get(`/invite/${token}`); setLand(d.country); } catch (e) { paint($('#app'), authPage(empty('circle-alert', e.message))); return; }
  paint($('#app'), authPage(h`<h2>أهلاً ${d.name}</h2><p class="mut" style="margin:4px 0 16px">${d.nursery}. اعمل كلمة سر، وبعدها ادخل برقمك ${tel(d.phone, PUB.countries.find((c) => c.code === d.country)?.dial || '')}.</p><form id="inv" class="stack">${field({ k: 'password', l: 'كلمة سر جديدة', type: 'password', hint: '8 حروف أو أرقام على الأقل' })}<div class="err-box" role="alert" hidden></div><button class="btn p big">احفظ وادخل</button></form>`));
  $('#inv').addEventListener('submit', async (e) => { e.preventDefault(); try { await post(`/invite/${token}`, values(e.target)); history.replaceState(null, '', '/'); await boot(); } catch (x) { const er = $('.err-box'); er.hidden = false; er.textContent = tr(x.message); } });
}
ACT.demo = async ({ id }) => { await post('/demo-login', { id }); location.hash = ''; await boot(); };
ACT.logout = async () => { hush(NP.Phone?.alerts({ on: false })); await post('/logout'); ME = null; RM = null; FEE = null; SEL.clear(); location.hash = ''; PUB = await get('/public'); login(); };
ACT.retry = () => route();
ACT.reboot = () => location.reload();

// ---------- القوايم حسب الدور ----------
const MENU = {
  manager: [['fees', 'wallet', 'التحصيل'], ['today', 'sun', 'النهارده'], ['rooms', 'blocks', 'الفصول'], ['kids', 'baby', 'الأطفال'], ['gate', 'shield-check', 'الاستلام'], ['chat', 'message-circle', 'الرسايل'], ['posts', 'camera', 'الأنشطة والصور'], ['learn', 'puzzle', 'التعليم والألعاب'], ['care', 'utensils', 'الأكل والصحة'], ['staff', 'users', 'المدرسات'], ['events', 'calendar-heart', 'المناسبات'], ['leads', 'user-plus', 'طلبات التقديم'], ['expenses', 'banknote', 'المصروفات'], ['reports', 'chart-column', 'التقارير'], ['settings', 'settings', 'الإعدادات']],
  accountant: [['fees', 'wallet', 'التحصيل'], ['expenses', 'banknote', 'المصروفات'], ['money', 'chart-column', 'التقرير'], ['events', 'calendar-heart', 'المناسبات']],
  reception: [['gate', 'shield-check', 'الاستلام'], ['kids', 'baby', 'الأطفال'], ['rooms', 'blocks', 'الفصول'], ['leads', 'user-plus', 'طلبات التقديم'], ['care', 'utensils', 'الأكل والصحة'], ['posts', 'camera', 'الأنشطة والصور'], ['events', 'calendar-heart', 'المناسبات']],
  teacher: [['room', 'sun', 'الفصل'], ['posts', 'camera', 'الصور'], ['chat', 'message-circle', 'الرسايل'], ['learn', 'clipboard-check', 'التقييم'], ['gate', 'shield-check', 'الاستلام'], ['kids', 'baby', 'الأطفال'], ['care', 'utensils', 'الأكل والصحة'], ['events', 'calendar-heart', 'المناسبات']],
  parent: [['day', 'sun', 'النهارده'], ['chat', 'message-circle', 'الرسايل'], ['pay', 'wallet', 'المصاريف'], ['play', 'puzzle', 'الألعاب'], ['grow', 'sparkles', 'التقدم والتقارير'], ['album', 'image', 'ألبوم الصور'], ['kid', 'shield-check', 'الاستلام والبيانات'], ['events', 'calendar-heart', 'المناسبات'], ['food', 'utensils', 'قايمة الأكل']],
};
const OFF = { leads: 'leads', events: 'events', expenses: 'expenses', food: 'menu', reports: 'reports', play: 'games' };
const EXTRA = { manager: ['room', 'child', 'money', 'report', 'notes', 'more'], accountant: ['notes', 'more'], reception: ['room', 'child', 'notes', 'more'], teacher: ['rooms', 'child', 'report', 'notes', 'more', 'day', 'pay', 'play', 'grow', 'kid', 'album'], parent: ['report', 'notes', 'more'] };
const PARENT_OF = { child: 'kids', room: 'rooms', rooms: 'room', money: 'fees', report: 'learn' };
const navAll = () => MENU[ME.role].filter(([k]) => !ME.nursery.off.includes(OFF[k]));
const navTabs = () => (ME.role === 'manager' ? navAll().filter(([k]) => ['fees', 'today', 'rooms', 'chat'].includes(k)) : navAll().slice(0, 4));
const home = () => navAll()[0][0];
function shell() {
  document.documentElement.dataset.c = ME.nursery.color; const link = ([k, i, l]) => h`<a href="#/${k}" data-nav="${k}">${ic(i)}<span>${l}</span></a>`;
  paint($('#app'), h`<div class="shell"><aside class="side"><div class="brand ${ME.nursery.logo ? 'long' : ''}">${ME.nursery.logo ? h`<img src="/api/files/${ME.nursery.logo}" alt=""><span>${ME.nursery.name}</span>` : h`${ic('flower-2')}${APP}`}</div><nav>${navAll().map(link)}</nav><a class="me" href="#/more" data-nav="more">${av(ME)}<div class="f1"><b class="cut" style="display:block">${ME.name}</b><small class="sub">${RN[ME.role]}</small></div></a></aside>
    <main class="main"><div class="bar-t"><span class="kidsw mut sm cut">${ME.nursery.name}</span>${ME.demo && h`<button class="btn s" data-act="logout">${ic('users')}<span>دور تاني</span></button>`}<button class="btn s" data-act="lang" translate="no">${raw(LANG === 'ar' ? 'EN' : 'ع')}</button><a class="bell" href="#/notes" aria-label="الإشعارات">${ic('bell')}${ME.unread > 0 && h`<i class="cnt">${ME.unread}</i>`}</a></div><div id="view" class="stack"></div></main></div><nav class="tabs-b">${navTabs().map(([k, i, l]) => link([k, i, k === 'leads' ? 'التقديم' : l]))}<a href="#/more" data-nav="more">${ic('layout-grid')}<span>المزيد</span></a></nav>`);
}
let seq = 0, leave = null, timer = null, WHO = ''; // WHO: الصفحة عن بنت ولا ولد
async function route(soft) {
  if (!ME) return; const [path, query] = location.hash.replace(/^#\/?/, '').split('?'), seg = path.split('/').map(decodeURIComponent), ok = [...navAll().map(([k]) => k), ...EXTRA[ME.role]]; let k = seg[0]; if (!VIEW[k] || !ok.includes(k)) k = home();
  const my = ++seq, v = $('#view'); if (!v) return; const has = (x) => document.querySelector(`[data-nav="${x}"]`), on = has(k) ? k : PARENT_OF[k];
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === on)); if (!soft) { v.style.opacity = .5; }
  try {
    WHO = ''; const html = await VIEW[k](seg.slice(1), new URLSearchParams(query)); if (my !== seq) return; v.dataset.g = WHO; const y = scrollY; leave?.(); leave = null; paint(v, html); v.style.opacity = ''; scrollTo(0, soft ? y : 0);
    if (html.after) html.after(v).then((off) => { if (typeof off !== 'function') return; if (my !== seq) off(); else leave = off; }).catch((e) => toast(e.message)); document.title = `${$('h1', v)?.textContent || ''} · ${tr(APP)}`;
  } catch (e) { if (my !== seq) return; v.style.opacity = ''; if (e.status === 401) { ME = null; return login(); } if (soft && e.offline) return; if (!e.status && !e.offline) console.error(e); paint(v, h`<section class="card">${empty(e.offline ? 'wifi-off' : 'circle-alert', e.offline || e.status ? e.message : 'حصلت مشكلة، جرّب تاني')}<div class="center"><button class="btn" data-act="retry">جرّب تاني</button></div></section>`); }
}
refresh = () => route(true);
async function boot() {
  const inv = /^#\/invite\/([\w-]+)/.exec(location.hash)?.[1]; if (inv) return invite(inv);
  try { PUB = await get('/public'); ME = await get('/me'); setLand(ME.nursery.country); } catch (e) { ME = null; if (e.offline) { paint($('#app'), h`<div class="auth" style="display:block">${empty('wifi-off', 'مفيش نت دلوقتي')}<div class="center"><button class="btn p" data-act="reboot">جرّب تاني</button></div></div>`); return; } return location.hash === '#/start' ? start() : login(); }
  SKEW = ME.now - Date.now(); shell(); await route(); nativeReady(true); countUnread(); flushPlays().catch(() => {}); clearInterval(timer);
  // تحديث كل نص دقيقة في الشاشات الحية، من غير ما نقاطع حد بيكتب أو بيختار
  timer = setInterval(async () => { if (!ME || document.hidden || P || $('dialog[open]') || SEL.size || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return; const k = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || home(); try { const m = await get('/me'); if (m.today !== ME.today) return location.reload(); const fresh = m.last_note > ME.last_note && m.unread > ME.unread && k !== 'notes'; ME = m; if (fresh) { toast('عندك إشعار جديد'); buzz(); } nativeReady(); const b = $('.bell'); b?.querySelector('.cnt')?.remove(); if (m.unread && k !== 'notes') b?.insertAdjacentHTML('beforeend', `<i class="cnt">${m.unread}</i>`); countUnread(); } catch { return; } if (['today', 'room', 'gate', 'day', 'rooms'].includes(k)) refresh(); }, 30000);
}
document.addEventListener('change', (e) => { CHG[e.target.dataset?.chg]?.(e.target); });
addEventListener('hashchange', () => { closeAll(); if (P) { $('#game')?.remove(); document.body.classList.remove('playing'); quiet(); P = G = null; } if (/^#\/(invite\/|start$)/.test(location.hash) || (!ME && $('.auth'))) boot(); else route(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
