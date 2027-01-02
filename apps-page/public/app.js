import { icons } from './icons.js';
import { teamsView } from './teams.js';
const root = document.getElementById('root'), $ = (s) => root.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const api = async (path, body) => {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true } : {});
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error), { status: r.status });
  return d;
};
const toast = (t, act) => {
  const e = document.getElementById('toast');
  e.textContent = t;
  if (act) {
    const b = document.createElement('button');
    b.textContent = act.label;
    b.onclick = () => { e.classList.remove('on'); act.run(); };
    e.append(b);
  }
  e.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => e.classList.remove('on'), act ? 7000 : 2200);
};
const logo = '<img class="logo l" src="/logo-light.png" alt="DigiTell"><img class="logo d" src="/logo-dark.png" alt="DigiTell">';
let D, tab = localStorage.tab || 'all', q = '', menu = false, view = localStorage.view || 'teams';

// Arabic is typed in many ways: one form for alef, yeh and teh marbuta, and no marks.
const norm = (s) => s.toLowerCase().replace(/[\u064b-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/(^|\s)ال(?=\S{3})/g, '$1').replace(/ة/g, 'ه');
const T = teamsView({ api, toast, esc, norm, $, redraw: () => draw(), signedOut: () => signIn() });
const groupName = (a) => D.groups.find((g) => g.id === a.group).name;
const pic = (a) => (a.cover ? `--pic:url(/covers/${a.id}.jpg);` : '');

function signIn(msg = '') {
  const wall = ['circle-check-big', 'stethoscope', 'truck', 'dumbbell', 'school', 'wallet', 'headset', 'calendar-check', 'send'],
    c = ['#c9531f', '#1d6b7c', '#14705a', '#5f7d12', '#8e2f2a', '#5b4bb5', '#17617f', '#27406b', '#a3406a'];
  root.innerHTML = `<div class="in"><form>${logo}<div><h1>أدوات وأبلكيشنز DigiTell</h1><p>ادخل بحساب DigiTell Tasks</p></div>
    <label>الإيميل<input name="email" type="email" autocomplete="username" required></label><label>الباسورد<input name="password" type="password" autocomplete="current-password" required></label>
    <button class="go">دخول</button><p class="err" role="alert">${esc(msg)}</p></form><div class="wall" aria-hidden="true">${wall.map((n, i) => `<div class="ti" style="--c:${c[i]}">${icons[n]}</div>`).join('')}</div></div>`;
  $('form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, b = $('.go');
    b.disabled = true;
    $('.err').textContent = '';
    try {
      await api('/api/login', { email: f.email.value, password: f.password.value });
      await load();
    } catch (x) {
      $('.err').textContent = { bad_login: 'الإيميل أو الباسورد مش مظبوط.', wait: 'محاولات كتير. استنى ربع ساعة وجرب تاني.', not_allowed: 'الحساب ده مش مضاف على الصفحة دي.', tasks_down: 'DigiTell Tasks مش بيرد دلوقتي. جرب بعد شوية.' }[x.message] || 'مفيش اتصال. جرب تاني.';
      b.disabled = false;
    }
  };
  $('input').focus();
}

function card(a) {
  const inner = `<div class="cv ${a.id === 'fakkarni' && a.cover ? 'tall' : ''}">${a.id === 'fakkarni' && a.cover ? `<img src="/covers/${a.id}.jpg" alt="">` : a.cover ? '' : icons[a.icon]}</div>${a.like ? `<span class="like">${a.logo ? `<img src="/like/${esc(a.like.toLowerCase())}.svg" alt="">` : ''}بديل ${esc(a.like)}</span>` : ''}
    <div class="t"><div class="ti">${icons[a.icon]}</div><div><b>${esc(a.name)}</b>${a.soon ? '<span class="sn">قريب</span>' : a.down ? '<span class="bad">مش شغال دلوقتي</span>' : `<span>${esc(a.about)}</span>`}</div></div>`;
  const pinned = D.pins.includes(a.id), st = `--c:${a.color};${a.id === 'fakkarni' ? '' : pic(a)}`;
  if (a.soon) return `<div class="k" style="${st}"><div class="no">${inner}</div></div>`;
  return `<div class="k" style="${st}"><a href="${esc(a.url)}" target="_blank" rel="noopener" data-open="${a.id}">${inner}</a>
    <div class="ac"><button data-pin="${a.id}" aria-pressed="${pinned}" aria-label="ثبّت ${esc(a.name)} فوق" title="ثبّته فوق">${icons.star}</button><button class="cp" data-copy="${a.id}" aria-label="انسخ لينك ${esc(a.name)}" title="انسخ اللينك">${icons.link}</button></div></div>`;
}
function list() {
  const words = norm(q).split(/\s+/).filter(Boolean), by = (id) => D.apps.find((a) => a.id === id);
  const hit = D.apps.filter((a) => (tab === 'all' || a.group === tab || words.length) && words.every((w) => norm(`${a.name} ${a.about} ${a.words || ''} ${a.like || ''} ${groupName(a)} ${a.id}`).includes(w)));
  if (words.length) return hit.length ? `<h2>نتيجة البحث</h2><div class="g">${hit.map(card).join('')}</div>` : '<p class="none">مفيش أبلكيشن بالاسم ده.</p>';
  let out = '';
  const pins = tab === 'all' ? D.pins.map(by).filter((a) => a && !a.soon) : [];
  if (tab === 'all') {
    const last = D.recent.map(by).find((a) => a && !a.soon), a = last || by('tasks');
    out += `<section class="hero" style="--c:${a.color};${pic(a.wide ? { cover: 1, id: a.wide } : a)}"><h1>${last ? 'كمّل في' : 'ابدأ بـ'} ${esc(a.name)}</h1><p>${last ? 'آخر أبلكيشن فتحته. ' : ''}${esc(a.about)}</p><a class="go" href="${esc(a.url)}" target="_blank" rel="noopener" data-open="${a.id}">افتح</a></section>`;
    if (pins.length) out += `<h2>المثبتة</h2><div class="g">${pins.map(card).join('')}</div>`;
  }
  for (const g of D.groups) {
    const l = hit.filter((a) => a.group === g.id && !pins.includes(a));
    if (l.length) out += `<h2>${esc(g.name)} <small>${l.length}</small></h2><div class="g">${l.map(card).join('')}</div>`;
  }
  return out;
}
const draw = () => ($('main').innerHTML = view === 'teams' ? T.html(q) : list());
const drawMenu = () => {
  const dark = document.documentElement.dataset.theme === 'dark';
  $('.av').setAttribute('aria-expanded', menu);
  $('.slot').innerHTML = menu ? `<div class="pop"><p><b>${esc(D.me.name)}</b><small dir="ltr">${esc(D.me.email)}</small></p><button data-theme-flip>${icons[dark ? 'sun' : 'moon']}${dark ? 'الشكل الفاتح' : 'الشكل الغامق'}</button><button data-out>${icons['log-out']}خروج</button></div>` : '';
};
function page() {
  const both = T.on() && D.groups;
  if (!T.on()) view = 'apps';
  else if (!D.groups) view = 'teams';
  if (D.groups && tab !== 'all' && !D.groups.some((g) => g.id === tab)) tab = 'all';
  const find = view === 'teams' ? 'دور على شيت أو أداة' : 'دور على أبلكيشن';
  root.innerHTML = `<header>${logo}${both ? `<nav class="views" aria-label="الصفحات">${[['teams', 'أدوات الفرق'], ['apps', 'الأبلكيشنز']].map(([id, n]) => `<button data-view="${id}" aria-pressed="${id === view}">${n}</button>`).join('')}</nav>` : ''}
    ${view === 'apps' ? `<nav class="tabs" aria-label="الأقسام">${[{ id: 'all', name: 'الكل' }, ...D.groups].map((g) => `<button data-tab="${g.id}" aria-pressed="${g.id === tab}">${esc(g.name)}</button>`).join('')}</nav>` : ''}
    <label class="find">${icons.search}<input type="search" placeholder="${find}" aria-label="${find}"></label><div class="menu"><button class="av" aria-label="حسابي">${esc([...(D.me.name || D.me.email)][0].toUpperCase())}</button><div class="slot"></div></div></header><main></main>`;
  $('.find input').value = q;
  $('.find input').oninput = (e) => { q = e.target.value; draw(); };
  $('.find input').onkeydown = (e) => { if (e.key === 'Enter' && q.trim()) $('main [data-open], main [data-tool]')?.click(); };
  draw();
}
async function load() {
  try {
    const t = await api('/api/teams');
    T.set(t);
    D = t.me.full ? await api('/api/apps') : { me: t.me };
  } catch (e) { return signIn(e.status === 401 ? '' : 'مفيش اتصال. جرب تاني.'); }
  D.me.name ||= D.me.email.split('@')[0];
  page();
}
document.addEventListener('click', async (e) => {
  const el = (s) => e.target.closest?.(s), b = el('button');
  if (!D) return;
  if (menu && !el('.menu')) { menu = false; drawMenu(); }
  const open = el('[data-open]');
  if (open) {
    const id = open.dataset.open;
    D.recent = [id, ...D.recent.filter((x) => x !== id)];
    api('/api/open', { app: id }).catch(() => {});
    return setTimeout(draw, 300); // after the browser has followed the link
  }
  if (!b) return;
  if (b.dataset.view) {
    view = localStorage.view = b.dataset.view;
    q = '';
    menu = false;
    page();
    return $(`[data-view=${view}]`)?.focus();
  }
  if (await T.click(b, () => { q = $('.find input').value = ''; })) return;
  if (b.dataset.tab) {
    tab = localStorage.tab = b.dataset.tab;
    root.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    q = $('.find input').value = '';
    draw();
  } else if (b.matches('.av')) { menu = !menu; drawMenu(); }
  else if ('themeFlip' in b.dataset) { const h = document.documentElement; localStorage.theme = h.dataset.theme = h.dataset.theme === 'dark' ? 'light' : 'dark'; drawMenu(); }
  else if ('out' in b.dataset) { await api('/api/logout', {}).catch(() => {}); D = null; menu = false; signIn(); }
  else if (b.dataset.pin) {
    const id = b.dataset.pin, on = !D.pins.includes(id), before = D.pins;
    D.pins = on ? [...before, id] : before.filter((x) => x !== id);
    draw();
    try { await api('/api/pin', { app: id, on }); toast(on ? 'اتثبت فوق' : 'اتشال من فوق'); } catch { D.pins = before; draw(); toast('ماتحفظش. جرب تاني.'); }
  } else if (b.dataset.copy) {
    try { await navigator.clipboard.writeText(D.apps.find((a) => a.id === b.dataset.copy).url); toast('اللينك اتنسخ'); } catch { toast('ماعرفتش أنسخه'); }
  }
});
document.addEventListener('keydown', (e) => {
  if (!D) return;
  if (e.key === 'Escape' && menu) { menu = false; drawMenu(); $('.av').focus(); }
  if (e.key === '/' && !/INPUT|SELECT/.test(document.activeElement.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); $('.find input').focus(); }
});
load();
