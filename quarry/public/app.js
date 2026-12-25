import { $, $$, esc, ic, api, toast, Offline, closeModal, egp, egp0, n, shortDay, longDay, time, busy, field, values, unit, modal, cairoDay, SA, useCountry } from './ui.js';
import { gate, guard, queue, sync } from './gate.js';
import * as P from './pages.js';

const S = { boot: null, p: 'today' }; window.metr = S;
const NAV = [['home', 'layout-dashboard', 'النهارده'], ['gate', 'scale', 'البوابة والميزان'], ['tickets', 'truck', 'النقلات والبونات'], ['customers', 'users', 'العملاء'], ['cash', 'wallet', 'الخزنة'], ['purchases', 'shopping-cart', 'المشتريات والموردين'], ['fuel', 'fuel', 'السولار والمعدات'], ['stock', 'layers', 'التشوينات'], ['workers', 'hard-hat', 'العمال'], ['gov', 'landmark', 'حق الدولة'], ['accounts', 'book-open', 'الحسابات'], ['reports', 'chart-column', 'التقارير'], ['custom', 'settings-2', 'التخصيص']];
const FIXED = ['home', 'gate', 'custom'], ROLE = { gate: ['gate'], guard: ['guard'], supervisor: ['fuel', 'stock', 'workers'] };
export const nav = () => { const r = S.boot.user.role; if (r === 'guard') return [['guard', 'truck', 'خروج العربيات']]; const h = S.boot.company.settings.hidden || []; return NAV.filter(([k]) => (ROLE[r] ? ROLE[r].includes(k) : !h.includes(k) || FIXED.includes(k))); };
const boss = () => ['owner', 'accountant'].includes(S.boot.user.role);

S.reload = async () => { const b = await api('/boot'); if (useCountry(b.company.country)) await new Promise(() => {}); S.boot = b; try { localStorage.setItem('metr-boot', JSON.stringify(S.boot)); } catch { /* المساحة */ } document.documentElement.style.setProperty('--ac', S.boot.company.settings.accent || '#0F6B62'); };
let seq = 0;
S.go = async () => {
  if (!S.boot) return login();
  const [r, id] = (location.hash.slice(2) || '').split('?')[0].split('/'), q = new URLSearchParams(location.hash.split('?')[1] || ''), items = nav();
  let page = items.some((x) => x[0] === r) || (boss() && ['customer', 'supplier', 'worker', 'ticket'].includes(r)) ? r : items[0][0];
  if (page === 'ticket') { page = 'tickets'; q.set('open', id); }
  const my = ++seq, act = { customer: 'customers', supplier: 'purchases', worker: 'workers' }[page] || page, C = S.boot.company;
  const pend = queue.all().filter((x) => x.user === S.boot.user.id), bad = pend.filter((x) => x.error);
  const quick = [...items.filter((x) => ['home', 'gate', 'tickets', 'customers', 'cash'].includes(x[0])), ...items].filter((x, i, a) => a.indexOf(x) === i).slice(0, 4), more = items.length > 4;
  if (!$('.shell')) $('#app').innerHTML = '<div class="shell"><nav class="side" aria-label="القائمة"></nav><main class="main"><div id="off"></div><div id="view"></div></main></div><nav class="bot" aria-label="القائمة السريعة"></nav>';
  $('.side').innerHTML = `<div class="brand">${C.logo ? `<img src="${esc(C.logo)}" alt="">` : `<i>${ic('mountain', 23)}</i>`}<span>${C.logo ? esc(C.name) : 'متر'}</span></div>${items.map(([k, i, l]) => `<a class="nv ${act === k ? 'on' : ''}" href="#/${k}" ${act === k ? 'aria-current="page"' : ''}>${ic(i)}${l}</a>`).join('')}<div class="g"></div><div class="row sp" style="padding:14px 10px 0"><div><div class="b">${esc(S.boot.user.name)}</div><div class="mu sm">${esc(S.boot.user.role_name)}</div></div><button class="icb" data-out aria-label="خروج">${ic('log-out')}</button></div>`;
  $('.bot').innerHTML = `${quick.map(([k, i, l]) => `<a href="#/${k}" class="${act === k ? 'on' : ''}">${ic(i, 23)}${{ gate: 'البوابة', tickets: 'النقلات', fuel: 'المعدات' }[k] || l}</a>`).join('')}<button data-more>${ic(more ? 'menu' : 'log-out', 23)}${more ? 'الباقي' : 'خروج'}</button>`;
  $('#off').innerHTML = pend.length || !navigator.onLine ? `<div class="off">${ic('wifi-off')}<span class="g">${bad.length ? `${bad.length} بون محفوظ على الجهاز ما اتقبلش: ${esc(bad[0].error)}` : pend.length ? `${pend.length} بون محفوظ على الجهاز، هيترفع لما النت يرجع` : 'مفيش نت. البوابة شغالة والبونات هتتحفظ على الجهاز'}</span>${pend.length ? '<button class="btn s soft" data-sync>ارفع دلوقتي</button>' : ''}</div>` : '';
  $$('[data-out]').forEach((b) => { b.onclick = logout; }); $('[data-more]').onclick = () => { if (!more) return logout(); const m = modal('كل الأقسام', `${items.map(([k, i, l]) => `<a class="nv ${act === k ? 'on' : ''}" href="#/${k}">${ic(i)}${l}</a>`).join('')}<button class="nv red" data-o>${ic('log-out')}خروج</button>`); $$('a', m).forEach((a) => { a.onclick = closeModal; }); $('[data-o]', m).onclick = logout; };
  const sy = $('[data-sync]'); if (sy) sy.onclick = () => busy(sy, async () => { await sync(S, S.go); if (queue.all().some((x) => x.user === S.boot.user.id)) S.go(); });
  const el = document.createElement('div'); el.className = page === 'home' ? '' : 'body';
  try { await ({ gate, guard }[page] || P[page])(S, attach(el, my), { id, q }); } catch (e) {
    if (my !== seq) return; if (e.status === 401) { S.boot = null; closeModal(); return login(); }
    el.innerHTML = `<div class="card empty">${ic(e instanceof Offline ? 'wifi-off' : 'triangle-alert', 30)}${esc(e.message)}<br><button class="btn soft" style="margin-top:12px" data-re>جرّب تاني</button></div>`; attach(el, my); $('[data-re]', el).onclick = S.go;
  }
};
// الصفحة بتتحط في مكانها قبل ما تترسم، والقديمة ما بترجعش فوق الجديدة
function attach(el, my) { if (my === seq) $('#view').replaceChildren(el); return el; }
async function logout() { if (queue.all().some((x) => x.user === S.boot?.user.id)) return toast('في بونات لسه ما اترفعتش، استنى النت يرجع', true); try { await api('/logout', {}); } catch (e) { return toast(e.message, true); } localStorage.removeItem('metr-boot'); S.boot = null; closeModal(); location.hash = ''; login(); }

async function login() {
  const pub = await api('/public').catch(() => ({})); let up = false; document.documentElement.style.removeProperty('--ac');
  const draw = () => {
    $('#app').innerHTML = `<div class="login"><div class="pic"><h1>كل نقلة تخرج من المحجر حسابها معاها</h1><p>البون والخزنة والآجل والسولار وحق الدولة، ومكسبك في كل متر.</p></div><div class="box"><div class="brand" style="padding:0">${`<i>${ic('mountain', 24)}</i>`}متر</div>
    <div class="chips" role="group" aria-label="الدولة">${[['EG', 'مصر'], ['SA', 'السعودية']].map(([k, l]) => `<button type="button" class="chip ${(k === 'SA') === SA ? 'on' : ''}" data-cy="${k}">${l}</button>`).join('')}</div>
    ${pub.demo ? `<h2>ادخل النسخة التجريبية</h2><div class="stack" style="gap:8px">${[['owner', 'صاحب المحجر', 'المكسب والفلوس وكل الشاشات', 'mountain'], ['accountant', 'المحاسب', 'العملاء والخزنة والحسابات', 'book-open'], ['gate', 'أمين الميزان', 'البونات بس', 'scale'], ['guard', 'حارس البوابة', 'العربيات اللي خارجة', 'truck'], ['supervisor', 'مشرف الموقع', 'المعدات والسولار والحضور', 'hard-hat']].map(([k, l, d, i]) => `<button class="nv" style="background:var(--bg);padding:13px 15px" data-r="${k}">${ic(i, 23)}<span><b>${l}</b><br><span class="mu sm">${d}</span></span></button>`).join('')}</div><div class="mu sm">الأسماء والأرقام تجريبية وبترجع لأولها كل يوم.</div>`
    : `<h2>${up ? 'افتح حساب لمحجرك' : 'سجّل الدخول'}</h2><form class="stack" style="gap:14px">${(up ? [{ k: 'quarry', l: 'اسم المحجر' }, { k: 'governorate', l: 'المحافظة' }, { k: 'name', l: 'اسمك', ac: 'name' }] : []).concat([{ k: 'login', l: 'اسم الدخول أو الموبايل', ac: 'username' }, { k: 'password', l: 'كلمة السر', type: 'password', ac: up ? 'new-password' : 'current-password' }]).map(field).join('')}<button class="btn">${up ? 'افتح الحساب' : 'ادخل'}</button></form>${pub.signup ? `<button class="ok b" data-up style="min-height:40px">${up ? 'عندي حساب' : 'محجر جديد؟ افتح حساب'}</button>` : ''}`}</div></div>`;
    $$('[data-r]').forEach((b) => { b.onclick = () => busy(b, async () => { await api('/demo-login', { role: b.dataset.r, country: SA ? 'SA' : 'EG' }); await enter(); }); });
    $$('[data-cy]').forEach((b) => { b.onclick = () => useCountry(b.dataset.cy); });
    const f = $('form'); if (f) f.onsubmit = (e) => { e.preventDefault(); busy($('button', f), async () => { await api(up ? '/signup' : '/login', { ...values(f), country: SA ? 'SA' : 'EG' }); await enter(); }); }; const u = $('[data-up]'); if (u) u.onclick = () => { up = !up; draw(); };
  };
  draw();
}
async function enter() { await S.reload(); $('#app').innerHTML = ''; await S.go(); sync(S, S.go); }

// ---------- الروابط العامة ----------
async function publicPage(kind, t) {
  const box = (h) => { $('#app').innerHTML = `<div class="pubp stack">${h}</div>`; };
  try {
    const d = await api(`/p/${kind}/${encodeURIComponent(t)}`); if (useCountry(d.country)) return; if (d.accent) document.documentElement.style.setProperty('--ac', d.accent);
    const logo = d.logo ? `<img src="${esc(d.logo)}" alt="" width="54">` : `<div class="brand" style="padding:0"><i>${ic('mountain', 24)}</i></div>`;
    if (kind === 'slip') box(`<div class="card"><div class="row">${logo}<div><h2>${esc(d.quarry)}</h2><div class="mu">${esc(d.governorate || '')}${d.licence_no ? `، رخصة ${esc(d.licence_no)}` : ''}</div></div></div><div class="row" style="margin:18px 0;border-radius:12px;padding:15px;${d.status === 'ok' ? 'background:var(--ac-soft);color:var(--ac)' : 'background:#FBEAE8;color:var(--red)'}">${ic(d.status === 'ok' ? 'circle-check' : 'ban', 28)}<b style="font-size:19px">${d.status === 'ok' ? 'بون حمولة سليم' : 'البون ده ملغي'}</b></div>${[['رقم البون', d.prefix + d.no], ['وقت الخروج', `${longDay(cairoDay(new Date(d.at)))}، ${time(d.at)}`], ['العربية', d.plate], ['السواق', d.driver], ['الخامة', d.material], ['الكمية', `${n(d.qty, 3)} ${unit(d.unit)}`], d.gross && ['الوزن الصافي', `${n(d.gross - d.tare)} كجم`]].filter((r) => r && r[1]).map((r) => `<div class="li"><span class="mu">${r[0]}</span><b>${esc(r[1])}</b></div>`).join('')}</div>`);
    else box(`<div class="row">${logo}<div><h1>${esc(d.quarry)}</h1><div class="mu">كشف حساب ${esc(d.name)}، من ${shortDay(d.from)} لـ ${shortDay(d.to)}</div></div></div><div class="card"><div class="mu">${d.close >= 0 ? 'المطلوب' : 'رصيد ليك'}</div><div class="big">${egp(Math.abs(d.close))} <span class="mu" style="font-size:16px">جنيه</span></div></div><div class="card">${P.statement(d)}</div><button class="btn line noprint">${ic('printer')}اطبع</button>`);
    const pr = $('.btn.line'); if (pr) pr.onclick = () => print();
  } catch (e) { box(`<div class="card empty">${ic('triangle-alert', 30)}${esc(e.message)}</div>`); }
}
const pm = location.pathname.match(/^\/(b|k)\/([\w-]+)$/);
if (pm) publicPage(pm[1] === 'b' ? 'slip' : 'statement', pm[2]);
else {
  addEventListener('hashchange', () => { closeModal(); scrollTo(0, 0); S.go(); }); addEventListener('online', () => { sync(S, S.go); S.boot && S.go(); }); addEventListener('offline', () => S.boot && S.go());
  setInterval(() => sync(S, S.go), 60e3);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  enter().catch((e) => { const c = localStorage.getItem('metr-boot'); if (e instanceof Offline && c) { S.boot = JSON.parse(c); S.go(); } else login(); });
}
