import { S, t, h, $, put, ic, av, api, toast, sync, boss, can, busy, ROLE, dialog } from './core.js';
import * as inbox from './inbox.js';
import * as manage from './manage.js';
import * as setup from './setup.js';

const PAGES = {
  inbox: ['inbox', 'المحادثات', inbox, true], board: ['timer', 'على الساعة', { open: manage.board, live: manage.board }, true], customers: ['users', 'العملاء', { open: manage.customers }, true],
  articles: ['book-open', 'المقالات', { open: setup.articles }, true], rules: ['zap', 'الأتمتة', { open: setup.rules }, 'boss'], reports: ['chart-column', 'التقارير', { open: manage.reports }, 'boss'], settings: ['settings', 'الإعدادات', { open: setup.settings }, 'boss'],
};
const allowed = (k) => PAGES[k] && (PAGES[k][3] === true || boss());
let cur;
function lang() { document.documentElement.lang = S.lang; document.documentElement.dir = S.lang === 'en' ? 'ltr' : 'rtl'; document.title = t('سامعك'); }
export async function loadMe() { S.me = await api('me'); sync(S.me.now); }
function shell() {
  const n = (k, c = '') => allowed(k) && h`<a class="n ${c}" href="#/${k}" data-nav="${k}">${ic(PAGES[k][0], 22)}${t(PAGES[k][1])}</a>`;
  put('#app', h`<div class="shell"><nav class="rail"><span class="logo">${ic('ear', 32)}</span>${n('inbox')}${n('board')}${n('customers')}${n('articles', 'dk')}${n('rules', 'dk')}${n('reports', boss() ? '' : 'dk')}${n('settings', 'dk')}<button class="n me" data-me aria-label="${t('حسابي')}"><span style="position:relative">${av(S.me.name, 38)}<span class="dot ${S.me.available ? '' : 'off'}"></span></span></button></nav><div id="view" style="display:contents"></div></div>`);
}
async function route() {
  if (!S.me) return;
  const [k, ...rest] = location.hash.replace(/^#\//, '').split('/'), key = allowed(k) ? k : 'inbox';
  if (cur && cur !== key) PAGES[cur][2].leave?.();
  const same = cur === key; cur = key;
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === key));
  $('.shell').classList.remove('chat');
  try { await PAGES[key][2].open(rest[0], same); } catch (e) { toast(e.message, 1); if (e.status === 404) location.hash = `#/${key}`; }
}
function login(info) {
  put('#app', h`<div class="login"><div class="fm"><div class="r sp"><span class="r" style="color:var(--ac)">${ic('ear', 32)}<b style="font-size:25px">${t('سامعك')}</b></span><button class="btn g sm" data-lang>${ic('languages', 17)}${S.lang === 'en' ? 'عربي' : 'English'}</button></div>
    ${info.demo ? h`<div><h1>${t('ادخل جرّب بضغطة')}</h1><p class="mu">${t('بيانات متجر وهمي، ومفيش رسايل بتتبعت لحد حقيقي.')}</p></div>${info.people.map((p) => h`<button class="demo" data-demo="${p.id}">${av(p.name, 42)}<span class="f1"><b>${p.name}</b><br><span class="mu s">${t(ROLE[p.role])}</span></span>${ic('chevron-left', 20, 'flip')}</button>`)}<a class="demo" href="/help/${info.help}" target="_blank" style="color:inherit;text-decoration:none"><span class="av" style="width:42px;height:42px">${ic('headset', 20)}</span><span class="f1"><b>${t('عميل المتجر')}</b><br><span class="mu s">${t('صفحة المساعدة والشات')}</span></span>${ic('chevron-left', 20, 'flip')}</a>`
    : h`<h1>${t('تسجيل الدخول')}</h1><form id="lg" class="col"><label class="f"><span>${t('الإيميل')}</span><input name="email" type="email" autocomplete="username" required dir="ltr"></label><label class="f"><span>${t('كلمة السر')}</span><input name="password" type="password" autocomplete="current-password" required dir="ltr"></label><button class="btn">${t('ادخل')}</button></form>`}
    </div><div class="im"><h2>${t('كل عميل كلمك، في شاشة واحدة')}</h2><p>${t('واتساب والموقع والمكالمات والشكاوى، ومعاهم ميعاد الرد.')}</p></div></div>`);
  $('#lg')?.addEventListener('submit', (e) => { e.preventDefault(); busy(e.submitter, async () => { await api('login', Object.fromEntries(new FormData(e.target))); start(); }); });
}
function me() {
  const d = dialog(h`<form><div class="r">${av(S.me.name, 48)}<div class="f1"><h2>${S.me.name}</h2><div class="mu s">${t(ROLE[S.me.role])} · ${S.me.company.name}</div></div><button type="button" class="ib" data-close aria-label="${t('اقفل')}">${ic('x')}</button></div>
    ${can() && h`<button type="button" class="r sp demo" data-av><span><b>${t('متاح لاستلام تذاكر')}</b><br><span class="mu s">${t('لما تقفلها، التذاكر الجديدة تروح لباقي الفريق')}</span></span><span class="sw ${S.me.available ? 'on' : ''}"></span></button>`}
    <div class="r wrap">${allowed('rules') && h`<a class="btn g mob" href="#/rules" data-close>${ic('zap', 17)}${t('الأتمتة')}</a><a class="btn g mob" href="#/settings" data-close>${ic('settings', 17)}${t('الإعدادات')}</a>`}<a class="btn g mob" href="#/articles" data-close>${ic('book-open', 17)}${t('المقالات')}</a><button type="button" class="btn g" data-lang>${ic('languages', 17)}${S.lang === 'en' ? 'عربي' : 'English'}</button><button type="button" class="btn del" data-out>${ic('log-out', 17)}${t('خروج')}</button></div></form>`);
  d.addEventListener('click', (e) => {
    if (e.target.closest('[data-av]')) busy(null, async () => { await api('me/available', { on: !S.me.available }); S.me.available = !S.me.available; $('.sw', d).classList.toggle('on', S.me.available); $('.dot').classList.toggle('off', !S.me.available); });
  });
}
let es, lt;
function stream() {
  es?.close(); es = new EventSource('/api/live');
  let lost = false; es.onerror = () => { lost = true; };
  es.onopen = () => { if (lost) { lost = false; PAGES[cur]?.[2].live?.({}); } }; // اللي فاتنا وقت قطع النت
  es.onmessage = (e) => { const d = JSON.parse(e.data); if (d.users) loadMe().catch(() => {}); clearTimeout(lt); lt = setTimeout(() => PAGES[cur]?.[2].live?.(d), 150); };
}
async function start() {
  lang();
  try { await loadMe(); } catch { S.me = null; return login(await api('public')); }
  shell(); stream(); await route();
}
document.addEventListener('click', (e) => {
  const c = (s) => e.target.closest(s);
  if (c('[data-lang]')) { S.lang = localStorage.lang = S.lang === 'en' ? 'ar' : 'en'; document.querySelectorAll('dialog').forEach((d) => d.close()); start(); }
  else if (c('[data-demo]')) busy(c('[data-demo]'), async () => { await api('demo-login', { id: +c('[data-demo]').dataset.demo }); location.hash = '#/inbox'; start(); });
  else if (c('[data-out]')) api('logout', {}).then(() => location.reload());
  else if (c('[data-me]')) me();
  else if (c('[data-go]') && !c('button,a:not([data-go])')) location.hash = c('[data-go]').dataset.go;
});
addEventListener('hashchange', () => { document.querySelectorAll('dialog').forEach((d) => d.close()); route(); });
start();
