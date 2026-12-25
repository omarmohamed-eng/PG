import { S, t, h, $, put, ic, av, api, toast, sync, boss, can, busy, ROLE, dialog, look, perm, opts, chk, stamp, contact, COUNTRY } from './core.js';
import * as inbox from './inbox.js';
import * as desk from './desk.js';
import * as manage from './manage.js';
import * as setup from './setup.js';

const PAGES = {
  inbox: ['inbox', 'المحادثات', inbox], board: ['timer', 'على الساعة', { open: manage.board, live: manage.board }], desk: ['list-checks', 'المتابعات', desk], customers: ['users', 'العملاء', { open: manage.customers }],
  articles: ['book-open', 'المقالات', { open: setup.articles }], rules: ['zap', 'الأتمتة', { open: setup.rules }, () => perm('rules')], reports: ['chart-column', 'التقارير', { open: manage.reports }, () => perm('reports')], settings: ['settings', 'الإعدادات', { open: setup.settings }, boss],
};
const allowed = (k) => Object.hasOwn(PAGES, k) && (PAGES[k][3]?.() ?? true);
// ترتيب القايمة وأسماؤها من اختيار الشركة، والإعدادات ثابتة في الآخر
export const navOf = () => { const n = S.me.cfg.nav, all = Object.keys(PAGES).filter((k) => k !== 'settings'); return [...n, ...all.filter((k) => !n.some((x) => x.k === k)).map((k) => ({ k, label: '', hidden: false }))].concat({ k: 'settings', label: '' }); };
const nav = () => navOf().filter((x) => !x.hidden && allowed(x.k)).map((x) => [x.k, PAGES[x.k][0], x.label || t(PAGES[x.k][1])]);
export const pageName = (k) => t(PAGES[k][1]);
let cur, publicInfo;
const brand = () => S.me?.cfg.brand.name || t('سامعك');
function lang() { document.documentElement.lang = S.lang; document.documentElement.dir = S.lang === 'en' ? 'ltr' : 'rtl'; document.title = brand(); }
export async function loadMe() { S.me = await api('me'); sync(S.me.now); look(S.me.cfg.brand, S.me.prefs); document.title = brand(); rail(); }
function rail() {
  const el = $('.rail'); if (!el) return; const n = nav(), b = S.me.cfg.brand;
  put(el, h`<span class="logo" title="${brand()}">${b.logo ? h`<img src="/f/${b.logo}" alt="${brand()}">` : ic('ear', 32)}</span>${n.map(([k, i, l], x) => h`<a class="n ${x > 3 ? 'dk' : ''} ${k === cur ? 'on' : ''}" href="#/${k}" data-nav="${k}">${ic(i, 22)}<span>${l}</span></a>`)}<button class="n bell" data-bell aria-label="${t('التنبيهات')}${S.me.unread ? ` ${S.me.unread}` : ''}">${ic('bell', 22)}${S.me.unread > 0 && h`<span class="bdg">${S.me.unread > 99 ? '99+' : S.me.unread}</span>`}</button><button class="n me" data-me aria-label="${t('حسابي')}"><span style="position:relative">${av(S.me.name, 38)}<span class="dot ${S.me.available ? '' : 'off'}"></span></span>${S.me.away && h`<span class="s">${S.me.away}</span>`}</button>`);
}
function shell() { put('#app', h`<div class="shell"><nav class="rail"></nav><div id="view" style="display:contents"></div></div>`); rail(); }
async function route() {
  if (!S.me) return;
  const [k, ...rest] = location.hash.replace(/^#\//, '').split('/'), key = allowed(k) ? k : allowed(S.me.prefs.start) ? S.me.prefs.start : 'inbox';
  if (cur && cur !== key) PAGES[cur][2].leave?.();
  const same = cur === key; cur = key;
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === key));
  $('.shell').classList.remove('chat');
  try { await PAGES[key][2].open(k === key ? rest[0] : undefined, same); } catch (e) { toast(e.message, 1); if (e.status === 404) location.hash = `#/${key}`; }
}
function login(info, land = info.shops[0]?.country) {
  const shop = info.shops.find((x) => x.country === land);
  put('#app', h`<div class="login"><div class="fm"><div class="r sp"><span class="r" style="color:var(--ac)">${ic('ear', 32)}<b style="font-size:25px">${t('سامعك')}</b></span><button class="btn g sm" data-lang>${ic('languages', 17)}${S.lang === 'en' ? 'عربي' : 'English'}</button></div>
    ${info.demo ? h`<div><h1>${t('ادخل جرّب بضغطة')}</h1><p class="mu">${t('بيانات متجر وهمي، ومفيش رسايل بتتبعت لحد حقيقي.')}</p></div><div class="seg" role="group" aria-label="${t('بلد المتجر')}">${info.shops.map((x) => h`<button type="button" class="${x === shop ? 'on' : ''}" data-shop="${x.country}">${t(x.country === 'EG' ? 'متجر في مصر' : 'متجر في السعودية')}</button>`)}</div>${shop.people.map((p) => h`<button class="demo" data-demo="${p.id}">${av(p.name, 42)}<span class="f1"><b>${p.name}</b><br><span class="mu s">${t(ROLE[p.role])}</span></span>${ic('chevron-left', 20, 'flip')}</button>`)}<a class="demo" href="/help/${shop.help}" target="_blank" style="color:inherit;text-decoration:none"><span class="av" style="width:42px;height:42px">${ic('headset', 20)}</span><span class="f1"><b>${t('عميل المتجر')}</b><br><span class="mu s">${t('صفحة المساعدة والشات')}</span></span>${ic('chevron-left', 20, 'flip')}</a>`
    : h`<h1>${t('تسجيل الدخول')}</h1><form id="lg" class="col"><label class="f"><span>${t('الإيميل')}</span><input name="email" type="email" autocomplete="username" required dir="ltr"></label><label class="f"><span>${t('كلمة السر')}</span><input name="password" type="password" autocomplete="current-password" required dir="ltr"></label><button class="btn">${t('ادخل')}</button></form>`}
    </div><div class="im"><h2>${t('كل عميل كلمك، في شاشة واحدة')}</h2><p>${t('واتساب والموقع والإيميل والمكالمات والشكاوى، ومعاهم ميعاد الرد.')}</p></div></div>`);
  $('#lg')?.addEventListener('submit', (e) => { e.preventDefault(); busy(e.submitter, async () => { await api('login', Object.fromEntries(new FormData(e.target))); start(); }); });
}

// ---------- حسابي ----------
function me() {
  const more = nav().slice(4);
  const d = dialog(h`<form><div class="r">${av(S.me.name, 48)}<div class="f1"><h2>${S.me.name}</h2><div class="mu s">${t(ROLE[S.me.role])} · ${S.me.company.name}</div></div><button type="button" class="ib" data-close aria-label="${t('اقفل')}">${ic('x')}</button></div>
    ${can() && h`<div><b class="s">${t('حالتك دلوقتي')}</b><div class="r wrap" style="gap:8px;margin-top:7px">${[['', t('متاح'), 'circle-check'], ...S.me.cfg.breaks.map((b) => [b, b, 'coffee'])].map(([v, l, i]) => h`<button type="button" class="btn sm ${(S.me.away || (S.me.available ? '' : null)) === v ? '' : 'g'}" data-away="${v}">${ic(i, 16)}${l}</button>`)}</div><p class="mu s" style="margin-top:6px">${t('وانت مش متاح، التذاكر الجديدة تروح لباقي الفريق')}</p></div>`}
    <div class="col" style="gap:8px">${can() && h`<button type="button" class="demo" data-stats><span class="av" style="width:38px;height:38px">${ic('trophy', 19)}</span><b class="f1">${t('أرقامي')}</b>${ic('chevron-left', 19, 'flip')}</button>`}<button type="button" class="demo" data-prefs><span class="av" style="width:38px;height:38px">${ic('sliders-horizontal', 19)}</span><span class="f1"><b>${t('الشاشة على ذوقي')}</b><br><span class="mu s">${t('الوضع الغامق، الحجم، الصوت، الاختصارات')}</span></span>${ic('chevron-left', 19, 'flip')}</button></div>
    <div class="r wrap">${more.map(([k, i, l]) => h`<a class="btn g mob" href="#/${k}">${ic(i, 17)}${l}</a>`)}<button type="button" class="btn g" data-lang>${ic('languages', 17)}${S.lang === 'en' ? 'عربي' : 'English'}</button><button type="button" class="btn del" data-out>${ic('log-out', 17)}${t('خروج')}</button></div></form>`);
  d.addEventListener('click', (e) => {
    const a = e.target.closest('[data-away]');
    if (a) busy(a, async () => { await api('me/away', { name: a.dataset.away || null }); await loadMe(); toast(a.dataset.away ? t('حالتك: {v}', { v: a.dataset.away }) : t('رجعت متاح')); d.close(); });
    else if (e.target.closest('[data-stats]')) { d.close(); stats(); } else if (e.target.closest('[data-prefs]')) { d.close(); prefs(); } else if (e.target.closest('a')) d.close();
  });
}
const mins = (m) => (m == null ? '-' : m < 90 ? t('{n} د', { n: Math.round(m) }) : t('{n} س', { n: (m / 60).toFixed(1) }));
async function stats() {
  const r = await api('me/stats'), n = r.now, b = r.before, g = r.goals, on = n.on_time + n.late ? Math.round((n.on_time / (n.on_time + n.late)) * 100) : null, row = (l, v, goal, ok, p) => h`<div class="card" style="padding:15px"><div class="r sp"><span class="mu s">${l}</span>${ok != null && h`<span class="pill ${ok ? 'grn' : 'amb'}">${ok ? t('حققت الهدف') : t('الهدف {v}', { v: goal })}</span>`}</div><b class="num" style="font-size:25px">${v}</b>${p != null && h`<div class="goal"><i style="width:${Math.max(4, Math.min(100, p))}%"></i></div>`}</div>`;
  dialog(h`<form><div class="r sp"><h2>${t('أرقامي في آخر 7 أيام')}</h2><button type="button" class="ib" data-close aria-label="${t('اقفل')}">${ic('x')}</button></div><div class="two" style="gap:10px">${row(t('تذاكر حليتها'), n.solved || 0)}${row(t('متوسط أول رد'), mins(n.first_reply), mins(g.first_reply), n.first_reply == null ? null : n.first_reply <= g.first_reply, n.first_reply == null ? null : (g.first_reply / Math.max(1, n.first_reply)) * 100)}${row(t('ردود في ميعادها'), on == null ? '-' : `${on}%`, `${g.on_time}%`, on == null ? null : on >= g.on_time, on == null ? null : (on / g.on_time) * 100)}${row(t('رضا العملاء من 5'), n.rating ?? '-', g.rating, n.rating == null ? null : n.rating >= g.rating, n.rating == null ? null : (n.rating / g.rating) * 100)}</div><p class="mu s">${t('الأسبوع اللي قبله حليت {a}، ومتوسط ردك كان {b}.', { a: b.solved || 0, b: mins(b.first_reply) })}</p>${r.reviews.length > 0 && h`<h3>${t('آخر تقييمات الجودة')}</h3>${r.reviews.map((x) => h`<a class="line" href="#/inbox/${x.number}" style="color:inherit;text-decoration:none"><b class="num" style="width:52px">${x.score}%</b><span class="f1"><span class="el" style="display:block">${x.subject}</span>${x.note && h`<span class="mu s">${x.note}</span>`}</span></a>`)}`}</form>`);
}
const KEYS = [['J / K', 'التذكرة اللي بعدها / قبلها'], ['R', 'اكتب رد'], ['N', 'اكتب ملاحظة'], ['E', 'علّمها اتحلت'], ['S', 'فكرني بيها بعدين'], ['Ctrl K', 'دوّر وروح لأي حاجة'], ['?', 'الاختصارات دي']];
const keysHelp = () => dialog(h`<form><h2>${t('اختصارات الكيبورد')}</h2>${KEYS.map(([k, l]) => h`<div class="line"><span class="f1">${t(l)}</span><kbd dir="ltr">${k}</kbd></div>`)}<button type="button" class="btn g" data-close>${t('تمام')}</button></form>`);
function prefs() {
  const p = { theme: 'light', density: 'easy', size: 'm', ...S.me.prefs }, sel = (n, l, o) => h`<label class="f"><span>${t(l)}</span><select name="${n}">${opts(o.map(([v, x]) => [v, t(x)]), p[n])}</select></label>`;
  const d = dialog(h`<form><h2>${t('الشاشة على ذوقي')}</h2><div class="two" style="gap:12px">${sel('theme', 'الوضع', [['light', 'فاتح'], ['dark', 'غامق'], ['auto', 'زي الجهاز']])}${sel('density', 'المسافات', [['easy', 'مريحة'], ['tight', 'مضغوطة']])}${sel('size', 'حجم الخط', [['s', 'صغير'], ['m', 'عادي'], ['l', 'كبير']])}<label class="f"><span>${t('أول صفحة تفتح')}</span><select name="start">${opts(nav().filter((x) => x[0] !== 'settings').map(([k, , l]) => [k, l]), p.start || 'inbox')}</select></label></div>
    <label class="r"><input type="checkbox" name="sound" ${chk(p.sound)}>${ic('volume-2', 17)}${t('صوت مع كل تنبيه')}</label><label class="r"><input type="checkbox" name="desktop" ${chk(p.desktop)}>${ic('bell', 17)}${t('تنبيه على الجهاز وأنا في برنامج تاني')}</label>
    ${can() && h`<label class="f"><span>${t('توقيعي في الإيميلات')}</span><textarea name="signature" rows="2" maxlength="200" placeholder="${t('مثال: سارة، خدمة عملاء نغمة')}">${p.signature || ''}</textarea></label>`}
    <div class="r wrap"><button class="btn">${t('احفظ')}</button><button type="button" class="btn g" data-keys>${ic('keyboard', 17)}${t('الاختصارات')}</button>${!S.me.demo && h`<button type="button" class="btn g" data-pass>${ic('lock', 17)}${t('كلمة السر')}</button>`}</div></form>`,
  async (f) => { if (f.desktop && 'Notification' in window && Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') { f.desktop = false; toast(t('المتصفح مانع التنبيهات، افتحها من إعداداته'), 1); } S.me.prefs = await api('me/prefs', { ...f, sound: !!f.sound, desktop: !!f.desktop }, 'PUT'); look(S.me.cfg.brand, S.me.prefs); toast(t('اتحفظ')); });
  d.addEventListener('change', (e) => { if (['theme', 'density', 'size'].includes(e.target.name)) look(S.me.cfg.brand, { ...S.me.prefs, ...Object.fromEntries(new FormData($('form', d))) }); }); // معاينة على طول
  d.addEventListener('close', () => look(S.me.cfg.brand, S.me.prefs));
  d.addEventListener('click', (e) => { if (e.target.closest('[data-keys]')) { d.close(); keysHelp(); } else if (e.target.closest('[data-pass]')) { d.close(); dialog(h`<form><h2>${t('غيّر كلمة السر')}</h2><label class="f"><span>${t('الحالية')}</span><input name="old" type="password" required dir="ltr" autocomplete="current-password"></label><label class="f"><span>${t('الجديدة')}</span><input name="password" type="password" required minlength="8" dir="ltr" autocomplete="new-password"></label><button class="btn">${t('احفظ')}</button></form>`, async (f) => { await api('me/password', f); toast(t('اتحفظ')); }); } });
}

// ---------- التنبيهات ----------
const AL = { assigned: ['user-plus', 'اتحولتلك تذكرة'], mention: ['message-square', 'حد نبّهك في ملاحظة'], task: ['list-checks', 'مهمة جديدة عليك'], task_due: ['alarm-clock', 'ميعاد مهمة جه'], task_done: ['circle-check', 'مهمة طلبتها خلصت'], reply: ['message-circle', 'عميل رد عليك'], late: ['timer', 'تذكرة اتأخرت'], awake: ['alarm-clock', 'تذكرة مؤجلة رجعت'], unscheduled: ['calendar-clock', 'رد متجدول اتلغى لأن العميل كتب'], schedule_failed: ['triangle-alert', 'رد متجدول ما اتبعتش'], approval: ['badge-check', 'طلب محتاج موافقتك'], approved: ['circle-check', 'طلبك اتوافق عليه'], refused: ['x', 'طلبك اترفض'], review: ['clipboard-check', 'تقييم جودة جديد'], rule: ['zap', 'تنبيه من الأتمتة'], low_rating: ['star', 'تقييم ضعيف من عميل'] };
async function bell() {
  const l = await api('alerts');
  const d = dialog(h`<form><div class="r sp"><h2>${t('التنبيهات')}</h2><div class="r">${l.some((x) => !x.read) && h`<button type="button" class="btn g sm" data-all>${ic('check', 16)}${t('قريتهم')}</button>`}<button type="button" class="ib" data-close aria-label="${t('اقفل')}">${ic('x')}</button></div></div><div>${l.length ? l.map((a) => h`<button type="button" class="line" data-al="${a.id}" data-n="${a.number || ''}" style="${a.read ? 'opacity:.65' : ''}"><span class="av" style="width:38px;height:38px">${ic(AL[a.kind]?.[0] || 'bell', 18)}</span><span class="f1"><b>${t(AL[a.kind]?.[1] || 'تنبيه')}</b><br><span class="mu s">${[a.customer, a.body].filter(Boolean).join(' · ')}</span></span><span class="mu s">${stamp(a.at)}</span></button>`) : h`<div class="empty">${ic('bell', 34)}<b>${t('مفيش تنبيهات')}</b></div>`}</div></form>`);
  d.addEventListener('click', (e) => { const b = e.target.closest('[data-al]'); if (b) busy(b, async () => { await api('alerts/read', { id: +b.dataset.al }); await loadMe(); d.close(); if (b.dataset.n) location.hash = `#/inbox/${b.dataset.n}`; }); else if (e.target.closest('[data-all]')) busy(null, async () => { await api('alerts/read', {}); await loadMe(); d.close(); }); });
}
let snd;
function ping() { try { snd ||= new AudioContext(); const o = snd.createOscillator(), g = snd.createGain(), x = snd.currentTime; o.frequency.setValueAtTime(880, x); o.frequency.setValueAtTime(1175, x + 0.12); g.gain.setValueAtTime(0.09, x); g.gain.exponentialRampToValueAtTime(0.001, x + 0.45); o.connect(g).connect(snd.destination); o.start(x); o.stop(x + 0.45); } catch { /* المتصفح مانع الصوت */ } }
async function alerted() {
  const a = (await api('alerts'))[0]; await loadMe(); if (!a || a.read) return; const m = `${t(AL[a.kind]?.[1] || 'تنبيه')}${a.customer ? `: ${a.customer}` : ''}`; toast(m);
  if (S.me.prefs.sound) ping();
  if (S.me.prefs.desktop && document.hidden && 'Notification' in window && Notification.permission === 'granted') { const n = new Notification(brand(), { body: m, tag: String(a.id) }); n.onclick = () => { focus(); if (a.number) location.hash = `#/inbox/${a.number}`; n.close(); }; }
}

// ---------- دوّر وروح لأي حاجة ----------
function palette() {
  if ($('.pal') || !S.me) return; const base = [...nav().map(([k, i, l]) => [i, l, t('صفحة'), () => { location.hash = `#/${k}`; }]), ...(can() ? [['plus', t('تذكرة جديدة'), t('إجراء'), () => inbox.newTicket()], ['trophy', t('أرقامي'), t('إجراء'), stats]] : []), ['sliders-horizontal', t('الشاشة على ذوقي'), t('إجراء'), prefs], ['bell', t('التنبيهات'), t('إجراء'), bell], ['moon', t('بدّل الوضع الغامق'), t('إجراء'), async () => { S.me.prefs = await api('me/prefs', { theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' }, 'PUT'); look(S.me.cfg.brand, S.me.prefs); }]];
  let l = base, i = 0, x, n = 0;
  const d = dialog(h`<input type="text" placeholder="${t('اكتب اسم عميل أو رقم تذكرة أو صفحة')}" aria-label="${t('بحث')}" autocomplete="off"><div class="l"></div>`, null, 'pal'), q = $('input', d);
  const draw = () => put($('.l', d), l.length ? l.map(([c, a, b], j) => h`<button data-i="${j}" class="${j === i ? 'on' : ''}">${ic(c, 19)}<span class="f1 el">${a}</span><span class="mu s">${b}</span></button>`) : h`<div class="empty">${t('مفيش نتيجة')}</div>`);
  const run = (j) => { const f = l[j]?.[3]; if (f) { d.close(); Promise.resolve(f()).catch((e) => toast(e.message, 1)); } };
  q.oninput = () => { const v = q.value.trim(), my = ++n; i = 0; l = base.filter((y) => y[1].toLowerCase().includes(v.toLowerCase())); draw(); clearTimeout(x); if (v.length < 2 && !/^\d+$/.test(v)) return; x = setTimeout(async () => { const [k, c] = await Promise.all([api(`search?q=${encodeURIComponent(v)}`), api(`customers?q=${encodeURIComponent(v)}`)]).catch(() => [{ tickets: [] }, []]); if (my !== n) return; l = [...l, ...k.tickets.slice(0, 7).map((r) => ['inbox', `${r.number} · ${r.subject}`, r.customer, () => { location.hash = `#/inbox/${r.number}`; }]), ...c.slice(0, 5).map((r) => ['user', r.name, contact(r.contact), () => { location.hash = `#/customers/${r.id}`; }])]; draw(); }, 220); };
  q.onkeydown = (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); i = (i + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % Math.max(1, l.length); draw(); $('.on', d)?.scrollIntoView({ block: 'nearest' }); } else if (e.key === 'Enter') { e.preventDefault(); run(i); } };
  d.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) run(+b.dataset.i); }); draw(); q.focus();
}

let es, lt;
function stream() {
  es?.close(); es = new EventSource('/api/live');
  let lost = false; es.onerror = () => { lost = true; };
  es.onopen = () => { if (lost) { lost = false; loadMe().catch(() => {}); PAGES[cur]?.[2].live?.({}); } }; // اللي فاتنا وقت قطع النت
  es.onmessage = (e) => { const d = JSON.parse(e.data); if (d.alert) { if (d.alert === S.me?.id) alerted().catch(() => {}); return; } if (d.users) loadMe().catch(() => {}); clearTimeout(lt); lt = setTimeout(() => PAGES[cur]?.[2].live?.(d), 150); };
}
async function start() {
  lang();
  try { S.me = await api('me'); } catch { S.me = null; look({}, {}); return login(publicInfo = await api('public')); }
  sync(S.me.now); look(S.me.cfg.brand, S.me.prefs); lang(); shell(); stream(); await route();
}
document.addEventListener('click', (e) => {
  const c = (s) => e.target.closest(s);
  if (c('[data-lang]')) { S.lang = localStorage.lang = S.lang === 'en' ? 'ar' : 'en'; document.querySelectorAll('dialog').forEach((d) => d.close()); start(); }
  else if (c('[data-shop]')) login(publicInfo, c('[data-shop]').dataset.shop);
  else if (c('[data-demo]')) busy(c('[data-demo]'), async () => { await api('demo-login', { id: +c('[data-demo]').dataset.demo }); location.hash = ''; start(); });
  else if (c('[data-out]')) api('logout', {}).then(() => { location.hash = ''; location.reload(); });
  else if (c('[data-me]')) me(); else if (c('[data-bell]')) busy(c('[data-bell]'), bell); else if (c('[data-find]')) palette();
  else if (c('[data-go]') && !c('button,input,a:not([data-go])')) location.hash = c('[data-go]').dataset.go;
});
document.addEventListener('keydown', (e) => { if (!S.me) return; if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') { e.preventDefault(); palette(); } else if (e.key === '?' && !$('dialog') && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) keysHelp(); });
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => { if (S.me) look(S.me.cfg.brand, S.me.prefs); });
addEventListener('hashchange', () => { document.querySelectorAll('dialog').forEach((d) => d.close()); route(); });
start();
