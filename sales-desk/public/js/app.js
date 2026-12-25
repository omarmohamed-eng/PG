import { S, A, F, C, $, $$, e, ic, get, post, toast, modal, av, pic, when, main, empty, vals, can } from './core.js';
import { theme } from './theme.js';
import { desk, companyPage } from './desk.js';
import { companies } from './companies.js';
import { deals } from './deals.js';
import { dealPage } from './deal.js';
import { tasks, reports } from './work.js';
import { calendar } from './cal.js';
import { customers } from './money.js';
import { dash } from './dash.js';
import { settings } from './settings.js';
import './palette.js';

const ALL = [['', 'phone', 'مكالمات النهارده', 'المكالمات'], ['companies', 'buildings', 'الشركات'], ['deals', 'briefcase', 'الصفقات'], ['tasks', 'list-checks', 'المهام'], ['calendar', 'calendar-blank', 'التقويم'], ['customers', 'handshake', 'العملاء', 0, 'money'], ['dash', 'squares-four', 'لوحاتي'], ['reports', 'chart-bar', 'التقارير', 0, 'reports']];
export const pages = () => ALL.filter((n) => !n[4] || can(n[4]));
/** The person's own order; pages they hid stay reachable from the menu. */
export const navList = () => { const p = S.user.prefs, o = p.nav || [], h = p.navHide || [], a = pages(); return [...o.map((k) => a.find((n) => n[0] === k)).filter(Boolean), ...a.filter((n) => !o.includes(n[0]))].filter((n) => !h.includes(n[0]) || n[0] === ''); };
function login(err = '') {
  $('#app').innerHTML = `<div class="login"><form data-f="login"><img src="/img/logo.png" alt="DigiTell"><h1>متابعة العملاء والبيع</h1><label class="l">الإيميل<input name="email" type="email" class="ltr" autocomplete="username" required autofocus></label><label class="l">الباسورد<input name="password" type="password" class="ltr" autocomplete="current-password" required></label><button class="b o" style="width:100%;min-height:54px;margin-top:6px">دخول</button><p class="bad err" role="alert" style="margin-top:12px">${err}</p></form><div class="pic"></div></div>`;
}
F.login = async (f) => { await post('/login', vals(f)); await boot(); };
A.logout = async () => { await post('/logout'); location.hash = ''; location.reload(); };

async function boot() {
  const r = await fetch('/api/boot'); if (r.status === 401) return login();
  if (!r.ok) { $('#app').innerHTML = empty('السيستم مش بيرد', 'جرب تاني كمان دقيقة.'); return; }
  Object.assign(S, await r.json()); theme();
  if (!location.hash && S.user.prefs.home && pages().some((n) => n[0] === S.user.prefs.home)) history.replaceState(null, '', '#/' + S.user.prefs.home);
  const NAV = navList();
  $('#app').innerHTML = `<header class="top"><a href="#/" aria-label="الرئيسية"><img class="logo" src="/img/logo.png" alt="DigiTell"></a><nav aria-label="الأقسام">${NAV.map((n) => `<a href="#/${n[0]}" data-n="${n[0]}">${n[2]}</a>`).join('')}</nav><div class="find">${ic('magnifying-glass')}<input id="find" type="search" placeholder="دور في ${S.total.toLocaleString('en')} شركة" aria-label="بحث في الشركات" autocomplete="off"><div class="hits" hidden></div></div><button class="ib" data-a="bell" aria-label="التنبيهات">${ic('bell')}<span class="dot" ${S.unseen ? '' : 'hidden'}>${S.unseen}</span></button><button data-a="menu" aria-label="حسابي" style="display:flex">${av(S.user.id)}</button></header><main id="main"></main><nav class="bn" aria-label="الأقسام">${NAV.slice(0, 4).map((n) => `<a href="#/${n[0]}" data-n="${n[0]}">${ic(n[1])}${n[3] || n[2]}</a>`).join('')}<button data-a="menu">${ic('list')}المزيد</button></nav>`;
  await route();
}
let seq = 0;
async function route() {
  if (!S.user) return;
  const [path, search] = location.hash.replace(/^#\/?/, '').split('?'), [a, b] = path.split('/'), my = ++seq;
  $$('[data-n]').forEach((x) => { const on = x.dataset.n === ({ c: 'companies', d: 'deals' }[a] || a); x.classList.toggle('on', on); on ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current'); });
  delete main().dataset.sel;
  try {
    const P = { '': desk, companies: () => companies(new URLSearchParams(search)), c: () => companyPage(Number(b)), deals: () => deals(b), d: () => dealPage(Number(b)), tasks, calendar, customers: () => customers(b), dash: () => dash(b), reports: () => reports(b), settings: () => settings(b) };
    await (P[a] || desk)();
  } catch (x) { if (my === seq) main().innerHTML = empty('الصفحة مفتحتش', e(x.message), '<button class="b" data-a="again">جرب تاني</button>'); }
}
A.again = route;
addEventListener('hashchange', () => { $('dialog')?.close(); if ($('#find')) { $('#find').value = ''; $('.hits').hidden = true; } scrollTo(0, 0); route(); }); addEventListener('refresh', route); addEventListener('reboot', boot);

async function run(fn, el, ev, box) {
  if (el.dataset.busy) return; el.dataset.busy = 1;
  try { return await fn(el, ev); } catch (x) { const err = box && $('.err', box); if (err) err.textContent = x.message; else toast(x.message, 1); if (x.id && x.status === 409) toast('افتحها من البحث'); } finally { delete el.dataset.busy; }
}
addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-a]'); if (!el || el.disabled) return; const fn = A[el.dataset.a]; if (!fn) return;
  const inner = ev.target.closest('a[href]'); if (inner && inner !== el && el.contains(inner)) return; // A link inside a clickable row stays a link.
  // Actions that return 'native' keep the browser's own behaviour (tel:, WhatsApp, links).
  if (el.tagName === 'A' || el.dataset.a === 'openCo') { const r = fn(el, ev); if (r !== 'native') ev.preventDefault(); return; }
  ev.preventDefault(); run(fn, el, ev, el.closest('dialog'));
});
addEventListener('submit', (ev) => { const f = ev.target.closest('[data-f]'); if (!f) return; ev.preventDefault(); const bad = [...f.elements].find((x) => x.willValidate && !x.checkValidity()); if (bad) { bad.reportValidity(); return; } const er = $('.err', f); if (er) er.textContent = ''; run(F[f.dataset.f], f, ev, f); });
addEventListener('change', (ev) => { const el = ev.target.closest('[data-c]'); if (el) run(C[el.dataset.c], el, ev); });

let t; addEventListener('input', (ev) => { if (ev.target.id !== 'find') return; clearTimeout(t); t = setTimeout(async () => { const v = ev.target.value.trim(), h = $('.hits'); if (v.length < 2) { h.hidden = true; return; } const r = await get('/companies?q=' + encodeURIComponent(v)); if ($('#find').value.trim() !== v) return; h.hidden = false; h.innerHTML = r.rows.slice(0, 7).map((c) => `<a href="#/c/${c.id}"><b><bdi>${e(c.name)}</bdi></b><div class="sm mut">${e([c.industry, c.main_country].filter(Boolean).join(' · '))}</div></a>`).join('') + (r.total > 7 ? `<a href="#/companies?q=${encodeURIComponent(v)}" class="lk">كل النتايج (${r.total})</a>` : '') || '<p style="padding:10px 12px" class="mut">مفيش شركة بالاسم ده.</p>'; }, 220); });
addEventListener('click', (ev) => { const h = $('.hits'); if (h && !ev.target.closest('#find')) h.hidden = true; });
addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.id === 'find' && ev.target.value.trim()) { $('.hits').hidden = true; location.hash = '#/companies?q=' + encodeURIComponent(ev.target.value.trim()); } if ((ev.key === '/' || ev.code === 'Slash' && !ev.shiftKey) && !ev.ctrlKey && !$('dialog') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && $('#find')) { ev.preventDefault(); $('#find').focus(); } });

A.bell = async () => { const n = await get('/notices'); $('.dot').hidden = true; modal('التنبيهات', n.length ? n.map((x) => `<a class="row" href="${e(x.link || '#/')}" data-a="closeGo"><div class="g"><b style="font-weight:${x.seen ? 400 : 600}">${e(x.text)}</b><div class="sm mut">${when(x.at)}</div></div></a>`).join('') : '<p class="mut">مفيش تنبيهات. أول ما عميل يفتح عرض سعر أو يوافق، هتلاقيه هنا.</p>'); };
A.menu = () => modal(S.user.name, `${pages().map((n) => `<a class="row" href="#/${n[0]}" data-a="closeGo">${ic(n[1])} ${n[2]}</a>`).join('')}<a class="row" href="#/settings/look" data-a="closeGo">${ic('palette')} شكل السيستم</a><a class="row" href="#/settings" data-a="closeGo">${ic('gear')} الإعدادات</a><button class="row" style="width:100%" data-a="palette">${ic('keyboard')} الأوامر السريعة <kbd style="margin-inline-start:auto">Ctrl K</kbd></button><button class="row" style="width:100%" data-a="logout">${ic('sign-out')} خروج</button>`);
let day = null;
setInterval(async () => { if (!S.user || document.hidden || $('dialog') || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return; try { const r = await get('/unseen'); const d = $('.dot'); if (d) { d.textContent = r.n; d.hidden = !r.n; } if (day && day !== r.today && !$('dialog')) route(); day = r.today; } catch { /* offline: try again next minute */ } }, 6e4);
boot();
