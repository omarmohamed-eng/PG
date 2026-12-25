// الدخول والتنقل. آخر ملف يتحمل
let PUB = {};
const RICON = { principal: 'sun', supervisor: 'clipboard-check', teacher: 'calendar-days', accountant: 'banknote' };
const authPage = (body) => h`<div class="auth"><div class="ph"><h1>المدير والمشرف والمدرس على جدول واحد</h1><p>الحضور، والبديل لكل مدرس غايب، والحصص الإضافية محسوبة لوحدها.</p></div><div class="bx"><div class="row sp" style="margin-bottom:26px"><div class="brand">${ic('bell-ring')}جرس</div><button class="btn s" data-act="lang">${ic('languages')}<span>${raw(LANG === 'ar' ? 'English' : 'العربية')}</span></button></div>${body}</div></div>`;
function login(pick) {
  document.body.className = '';
  paint($('#app'), authPage(h`${PUB.demo ? h`<h2>جرّب السيستم</h2><p class="mut" style="margin:4px 0 16px">اختار هتدخل بدور مين. الأسماء والأرقام كلها وهمية.</p><div class="roles">${PUB.people.map((p) => h`<button data-act="demo" data-id="${p.id}">${ic(RICON[p.role])}<span>${ROLE[p.role]}<small class="sub">${p.name}</small></span></button>`)}</div><p class="mut sm mt">التجربة بتبدأ الساعة 9:33 الصبح في يوم دراسة، والبيانات بترجع لأولها كل 4 ساعات.</p>`
    : h`<h2 style="margin-bottom:14px">دخول</h2><form id="auth" class="stack s14" novalidate>${field({ k: 'phone', l: 'رقم الموبايل', type: 'tel' })}<label class="f"><span>كلمة السر</span><input name="password" type="password" autocomplete="current-password"></label>${pick && field({ k: 'school_id', l: 'اختار المدرسة', opts: pick.map((s) => [s.id, s.name]) })}<div class="err-box" role="alert" hidden></div><button class="btn p big">دخول</button><p class="mut sm">نسيت كلمة السر؟ اطلب من إدارة المدرسة رابط دخول جديد.</p></form>`}`));
  $('#auth')?.addEventListener('submit', async (e) => { e.preventDefault(); const v = values(e.target), er = $('.err-box'); er.hidden = true; try { const r = await post('/login', v); if (r.schools) { login(r.schools); $('[name=phone]').value = v.phone; $('[name=password]').value = v.password; return; } await boot(); } catch (x) { er.hidden = false; er.textContent = tr(x.message); } });
}
async function invite(token) {
  let d; try { d = await get(`/invite/${token}`); } catch (e) { paint($('#app'), authPage(h`${empty('circle-alert', e.message)}`)); return; }
  paint($('#app'), authPage(h`<h2>أهلاً ${d.name}</h2><p class="mut" style="margin:4px 0 16px">${d.school}. اعمل كلمة سر، وبعدها ادخل برقمك ${d.phone}.</p><form id="inv" class="stack s14">${field({ k: 'password', l: 'كلمة سر جديدة', type: 'password', hint: '8 حروف أو أرقام على الأقل' })}<div class="err-box" role="alert" hidden></div><button class="btn p big">احفظ وادخل</button></form>`));
  $('#inv').addEventListener('submit', async (e) => { e.preventDefault(); try { await post(`/invite/${token}`, values(e.target)); history.replaceState(null, '', '/'); await boot(); } catch (x) { const er = $('.err-box'); er.hidden = false; er.textContent = tr(x.message); } });
}
ACT.demo = async ({ id }) => { await post('/demo-login', { id }); location.hash = ''; await boot(); };

const NAV = () => (isApp() ? [['my', 'sun', 'النهارده'], ['schedule', 'calendar-days', 'جدولي'], ['services', 'layout-grid', 'الخدمات'], ['chat', 'message-circle', nm('chat')], ['me', 'user', 'حسابي']] : pages().map((k) => [k, PAGE[k][0], nm(k)]));
const HIDE = { leaves: 'attendance', me: 'me', notes: 'notes', in: 'in', schedule: 'my', profile: 'team', services: 'services', handover: 'handover' };
const home = () => (isApp() ? 'my' : pages()[0]);
const logo = () => (ME.look.logo ? h`<img src="/api/files/${ME.look.logo}" alt="">` : ic('bell-ring'));
// القايمة: المهم فوق، والباقي مجموعات بتتفتح وتتقفل، واللي ثبته الشخص في الأول
let OPENG = JSON.parse(localStorage.getItem('groups') || '[]');
function shell() {
  document.body.className = isApp() ? 'always' : '';
  const link = ([k, i, l]) => h`<a href="#/${k}" data-nav="${k}">${ic(i)}<span>${l}</span></a>`, n = NAV();
  if (isApp()) return paint($('#app'), h`<main class="app stack" id="view"></main><nav class="tabs-b">${n.map(link)}</nav>`);
  const of = (g) => n.filter(([k]) => PAGE[k][2] === g && !ME.mine.pins.includes(k)), pins = n.filter(([k]) => ME.mine.pins.includes(k)), top = of('top');
  const nav = h`${top.map(link)}${pins.map(link)}${Object.entries(GROUPS).filter(([g]) => g !== 'top' && of(g).length).map(([g, l]) => h`<details name="nav" data-g="${g}" ${raw(OPENG.includes(g) ? 'open' : '')}><summary><span>${l}</span>${ic('chevron-down')}</summary>${of(g).map(link)}</details>`)}`;
  paint($('#app'), h`<div class="shell"><aside class="side"><div class="brand">${logo()}<span class="f1 nm2">${ME.look.logo ? ME.school.name : 'جرس'}${ME.look.logo ? '' : h`<small class="cut">${ME.school.name}</small>`}</span><button class="btn ic s" data-act="menu" data-close aria-label="إغلاق القايمة">${ic('x')}</button></div><nav>${nav}</nav><a class="me" href="#/me" data-nav="me">${face(ME.name, ME.photo)}<div><b>${ME.name}</b><small class="sub">${ROLE[ME.role]}</small></div></a></aside>
    <main class="main"><div class="bar-t"><button class="btn ic only-m" data-act="menu" aria-label="القايمة">${ic('menu')}</button><button class="find" data-act="find" aria-label="بحث">${ic('search')}<span>ابحث عن مدرس أو قسم</span><kbd class="ltr">Ctrl K</kbd></button><span class="f1"></span>${ME.demo && h`<button class="btn s" data-act="logout">${ic('users')}<span>جرّب دور تاني</span></button>`}<button class="btn s" data-act="lang">${raw(LANG === 'ar' ? 'EN' : 'ع')}</button><a class="bell" href="#/notes" aria-label="الإشعارات">${ic('bell')}${ME.unread > 0 && h`<i class="cnt">${ME.unread}</i>`}</a></div><div id="view" class="stack"></div></main></div><nav class="tabs-b">${[...top, ...n.filter((x) => !top.includes(x))].filter(([k]) => k !== 'my').slice(0, 4).map(([k, i, l]) => link([k, i, ME.look.names[k] || SHORT[k] || l]))}<button data-act="menu">${ic('menu')}<span>المزيد</span></button></nav>`);
  for (const d of document.querySelectorAll('.side details')) d.addEventListener('toggle', () => { OPENG = [...document.querySelectorAll('.side details[open]')].map((x) => x.dataset.g); localStorage.setItem('groups', JSON.stringify(OPENG)); });
}
ACT.menu = () => $('.side').classList.toggle('open');
let seq = 0, leave = null, timer = null;
const go = (o) => { const [p, qs] = location.hash.split('?'), q = new URLSearchParams(qs); for (const [k, v] of Object.entries(o)) if (v) q.set(k, v); else q.delete(k); const s = q.toString(); location.hash = (p || `#/${home()}`) + (s ? `?${s}` : ''); };
async function route(quiet) {
  if (!ME) return; stopCam();
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?'), seg = path.split('/'), ok = isApp() ? [...pages(), 'my', 'schedule', 'services', 'me'] : pages();
  let k = seg[0]; if (!(ok.includes(k) || (HIDE[k] && (k !== 'leaves' || ok.includes('attendance'))))) k = home();
  const tab = isApp() && !NAV().some((x) => x[0] === k) && k !== 'notes' ? 'services' : ok.includes(k) ? k : HIDE[k];
  const my = ++seq, v = $('#view'); if (!v) return;
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === tab)); const grp = $(`.side details [data-nav="${tab}"]`)?.closest('details'); if (grp) grp.open = true; $('.side')?.classList.remove('open');
  try {
    const html = await VIEW[k](seg.slice(1), new URLSearchParams(query)); if (my !== seq) return;
    const y = scrollY; paint(v, html); v.classList.toggle('fade', !quiet); scrollTo(0, quiet ? y : 0); leave?.(); leave = null;
    if (html.after) html.after(v).then((off) => { if (my !== seq) off?.(); else leave = off; }).catch((e) => toast(e.message));
    document.title = `${tr('جرس')} · ${$('h1', v)?.textContent || ''}`;
  } catch (e) { if (my !== seq) return; if (e.status === 401) { ME = null; return login(); } if (quiet && e.offline) return; paint(v, h`<section class="card">${empty(e.offline ? 'wifi-off' : 'circle-alert', e.message)}<div class="center"><button class="btn" data-act="retry">جرّب تاني</button></div></section>`); if (k === 'my' && e.offline) $('.card', v).insertAdjacentHTML('beforeend', `<button class="btn p big mt" data-act="checkin" data-mode="in">${tr('سجّل حضورك من غير نت')}</button>`); }
}
ACT.retry = () => route();
VIEW.services = async () => h`<div class="hi"><h1 class="f1">الخدمات</h1><button class="btn ic s" data-act="find" aria-label="بحث">${ic('search')}</button></div>${tiles()}`;
refresh = () => route(true);
async function boot() {
  const inv = /^#\/invite\/(\w+)/.exec(location.hash)?.[1]; if (inv) return invite(inv);
  try { PUB = await get('/public'); ME = await get('/me'); localStorage.setItem('me', JSON.stringify(ME)); useMe(); }
  catch (e) { // من غير نت: التطبيق يفتح باسم آخر واحد دخل عشان يقدر يسجل حضوره
    ME = null; try { if (e.offline) { ME = JSON.parse(localStorage.getItem('me')); if (ME) useMe(); } } catch { ME = null; }
    if (!ME) { localStorage.removeItem('me'); return login(); }
  }
  SKEW = ME.now ? ME.now - Date.now() : 0; if (PUB.demo === undefined) SKEW = 0;
  shell(); await route(); flushQueue();
  clearInterval(timer);
  // تحديث لوحده كل نص دقيقة في الشاشات الحية، من غير ما يقاطع حد بيكتب
  timer = setInterval(async () => { if (!ME || document.hidden || $('dialog[open]') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return; const k = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || home(); if (['today', 'my', 'board', 'duty'].includes(k)) { try { const m = await get('/me'); if (m.today !== ME.today) return location.reload(); ME = m; SKEW = m.now - Date.now(); } catch { return; } refresh(); } }, 30000);
}
document.addEventListener('change', (e) => { const f = CHG[e.target.dataset?.chg]; if (f) f(e.target); });
addEventListener('hashchange', () => { closeAll(); if (/^#\/invite\//.test(location.hash)) boot(); else route(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
