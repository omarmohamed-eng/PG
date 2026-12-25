/* Customisation: each clinic shapes the app to itself. Look and logo, the sidebar, each person's home page,
   extra patient fields, visit forms per specialty, custom roles, WhatsApp texts, the booking page, patient tags, doctor hours. */
Object.assign(ICONS, {
  palette: '<circle cx="13.5" cy="6.5" r="1.2"/><circle cx="17.5" cy="10.5" r="1.2"/><circle cx="8.5" cy="7.5" r="1.2"/><circle cx="6.5" cy="12.5" r="1.2"/><path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A5.6 5.6 0 0 0 22 9.8C22 5.5 17.5 2 12 2z"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  ticket: '<path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z"/><path d="M13 6v2M13 11v2M13 16v2"/>',
  queue: '<rect x="3" y="4" width="18" height="5" rx="1.5"/><rect x="3" y="11" width="18" height="4" rx="1.5"/><rect x="3" y="17" width="12" height="3" rx="1.5"/>',
  receipt: '<path d="M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
  form: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  task: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/>',
  quote: '<path d="M7 11h4v6H5v-4a6 6 0 0 1 4-5.7M17 11h4v6h-6v-4a6 6 0 0 1 4-5.7"/>',
  star2: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>',
  up: '<path d="m6 15 6-6 6 6"/>', down: '<path d="m6 9 6 6 6-6"/>', trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>', barcode: '<path d="M3 5v14M7 5v14M10 5v14M14 5v14M17 5v14M21 5v14"/>',
});

const CLOOK = {
  teal: { name: 'فيروزي هادي', a: '#0ea5a4', b: '#2563eb', brand: '#0d9488', side: ['#0b1f3a', '#0a2a3f', '#0b3a44'], mint: '#5eead4', dark: '#2dd4bf' },
  ocean: { name: 'أزرق المحيط', a: '#0284c7', b: '#4f46e5', brand: '#0369a1', side: ['#0b1a3c', '#0f2350', '#14306b'], mint: '#7dd3fc', dark: '#38bdf8' },
  royal: { name: 'بنفسجي ملكي', a: '#7c3aed', b: '#c026d3', brand: '#6d28d9', side: ['#1c1033', '#241446', '#2e1a5a'], mint: '#c4b5fd', dark: '#a78bfa' },
  rose: { name: 'وردي ناعم', a: '#e11d48', b: '#f97316', brand: '#be123c', side: ['#2a0d17', '#3a1020', '#4a1428'], mint: '#fda4af', dark: '#fb7185' },
  amber: { name: 'ذهبي فاخر', a: '#d97706', b: '#a16207', brand: '#b45309', side: ['#16130f', '#1f1a14', '#2a2219'], mint: '#fcd34d', dark: '#fbbf24' },
  forest: { name: 'أخضر طبيعي', a: '#16a34a', b: '#0d9488', brand: '#15803d', side: ['#07261a', '#0a3020', '#0d3b28'], mint: '#86efac', dark: '#4ade80' },
};
function lookOf(p = {}) {
  if (p.theme === 'custom' && /^#[0-9a-f]{6}$/i.test(p.brand || '')) {
    const h = p.brand;
    return { a: h, b: `color-mix(in srgb, ${h} 55%, #1e3a8a)`, brand: `color-mix(in srgb, ${h} 88%, #000)`, side: [`color-mix(in srgb, ${h} 14%, #070b14)`, `color-mix(in srgb, ${h} 20%, #070b14)`, `color-mix(in srgb, ${h} 28%, #070b14)`], mint: `color-mix(in srgb, ${h} 45%, #fff)`, dark: `color-mix(in srgb, ${h} 70%, #fff)` };
  }
  return CLOOK[p.theme] || CLOOK.teal;
}
function applyLook(p = {}) {
  const t = lookOf(p);
  const r = { sharp: ['8px', '6px'], soft: ['14px', '9px'], round: ['20px', '10px'] }[p.radius || 'round'];
  let el = document.getElementById('lookVars');
  if (!el) { el = document.createElement('style'); el.id = 'lookVars'; document.head.appendChild(el); }
  el.textContent = `html:root { --brand: ${t.brand}; --brand-2: color-mix(in srgb, ${t.brand} 85%, #000); --brand-soft: color-mix(in srgb, ${t.brand} 11%, #fff); --brand-ink: color-mix(in srgb, ${t.brand} 72%, #000);
      --grad: linear-gradient(135deg, ${t.a}, ${t.b}); --side-1: ${t.side[0]}; --side-2: ${t.side[1]}; --side-3: ${t.side[2]}; --mint: ${t.mint}; --r: ${r[0]}; --r-sm: ${r[1]}; }
    html[data-theme="dark"] { --brand: ${t.dark}; --brand-2: color-mix(in srgb, ${t.dark} 85%, #000); --brand-soft: color-mix(in srgb, ${t.dark} 16%, #0a1220); --brand-ink: color-mix(in srgb, ${t.dark} 70%, #fff); }
    .btn.primary, [data-theme="dark"] .btn.primary { box-shadow: 0 6px 16px color-mix(in srgb, ${t.a} 28%, transparent); }
    .brand-mark { box-shadow: 0 6px 14px color-mix(in srgb, ${t.a} 30%, transparent); }
    ${p.density === 'compact' ? '.card { padding: 13px 14px; } .grid { gap: 12px; } .list > * { padding: 8px 0; } td, th { padding-top: 7px !important; padding-bottom: 7px !important; }' : ''}
    ${p.font === 'large' ? 'body { font-size: 16px; } .small { font-size: 13.5px; } .xs { font-size: 12.5px; }' : ''}`;
}
const clinicPrefs = () => { try { return JSON.parse(state.clinic?.prefs || '{}') || {}; } catch { return {}; } };
const myPrefs = () => { try { return JSON.parse(state.me?.prefs || '{}') || {}; } catch { return {}; } };
state.myRole = null;
const permOff = (k) => !!(state.myRole && state.myRole.perms && state.myRole.perms[k] === false);

/* ---------- sidebar: clinic order and hidden pages, each person's favourites ---------- */
let NAV_ALL = null;
const NAV_GROUP_OF = {};
function arrangeNav() {
  if (!NAV_ALL) {
    NAV_ALL = NAV.slice();
    let g = '';
    for (const n of NAV_ALL) { if (n.group) g = n.group; NAV_GROUP_OF[n.id] = g; }
  }
  const sb = clinicPrefs().sidebar || {};
  const hidden = new Set(sb.hidden || []);
  if (permOff('view_finance')) hidden.add('finance');
  if (permOff('view_reports')) hidden.add('reports');
  const order = sb.order || [];
  const pos = (n) => { const i = order.indexOf(n.id); return i < 0 ? 1000 + NAV_ALL.indexOf(n) : i; };
  const list = NAV_ALL.filter((n) => !hidden.has(n.id) || n.id === 'settings' || n.id === 'custom').map((n) => ({ ...n }));
  list.sort((a, b) => (NAV_GROUP_OF[a.id] === NAV_GROUP_OF[b.id] ? pos(a) - pos(b) : NAV_ALL.indexOf(a) - NAV_ALL.indexOf(b)));
  let last = null;
  for (const n of list) { const g = NAV_GROUP_OF[n.id]; n.group = g !== last ? g : undefined; last = g; }
  NAV.length = 0; NAV.push(...list);
}
const shellBeforeCustom = shell;
shell = function () {
  applyLook(clinicPrefs());
  arrangeNav();
  shellBeforeCustom();
  const cp = clinicPrefs();
  if (state.clinic.logo) { const m = $('.side .brand-mark'); if (m) m.innerHTML = `<img src="${esc(state.clinic.logo)}" alt="" style="width:100%;height:100%;object-fit:contain;border-radius:inherit;background:#fff">`; }
  if (cp.brandName === 'clinic') { const b = $('.side .brand > div:last-child'); if (b) b.innerHTML = `${esc(state.clinic.name)}<small>${esc(state.clinic.city || 'نظام إدارة العيادة')}</small>`; }
  renderFavs();
  const top = $('.topbar #themeBtn');
  if (top && !$('#favBtn')) top.insertAdjacentHTML('beforebegin', `<button class="icon-btn" id="favBtn" title="أضف الصفحة للمفضلة" onclick="toggleFav()">${ic('star2')}</button>`);
};
function renderFavs() {
  const nav = $('.side .nav'); if (!nav) return;
  $('#favNav')?.remove();
  const favs = (myPrefs().favorites || []).map((s) => s.split('|'));
  if (!favs.length) return;
  nav.insertAdjacentHTML('afterbegin', `<div id="favNav"><div class="nav-label">المفضلة</div>${favs.map(([h, t]) => `<a href="${esc(h)}" class="fav-link">${ic('star2')}${esc(t)}</a>`).join('')}</div>`);
}
function favMark() {
  const b = $('#favBtn'); if (!b) return;
  const on = (myPrefs().favorites || []).some((s) => s.split('|')[0] === (location.hash || '#/dashboard'));
  b.classList.toggle('on', on); b.title = on ? 'شيل الصفحة من المفضلة' : 'أضف الصفحة للمفضلة';
}
window.addEventListener('hashchange', () => setTimeout(favMark, 50));
window.toggleFav = async () => {
  const h = location.hash || '#/dashboard';
  const p = myPrefs(); let favs = p.favorites || [];
  if (favs.some((s) => s.split('|')[0] === h)) favs = favs.filter((s) => s.split('|')[0] !== h);
  else {
    if (favs.length >= 8) return toast('أقصى عدد 8 صفحات في المفضلة', true);
    const title = [$('#view h1')?.textContent, $('#view .tabs a.active')?.textContent].filter(Boolean).join(' · ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'صفحة';
    favs = [...favs, `${h}|${title}`];
  }
  try { const r = await api('/me/prefs', { method: 'PUT', body: { favorites: favs } }); state.me.prefs = JSON.stringify(r); renderFavs(); favMark(); toast(favs.some((s) => s.startsWith(h + '|')) ? 'اتضافت للمفضلة' : 'اتشالت من المفضلة'); } catch (e) { fail(e); }
};

const bootBeforeCustom = boot;
boot = async function () {
  try { applyLook(JSON.parse(localStorage.getItem('look') || '{}')); } catch { /* first visit */ }
  await bootBeforeCustom();
};
const routeBeforeCustom = route;
route = async function () {
  if (state.me && state.myRole === null && state.token) {
    try { const r = await api('/custom/prefs'); state.myRole = r.role || false; localStorage.setItem('look', JSON.stringify(r.clinic || {})); if (r.role) shell(); } catch { state.myRole = false; }
  }
  await routeBeforeCustom();
  favMark();
};

/* ---------- home page: each person shows, hides and orders the cards ---------- */
window.DASH_EXTRA = window.DASH_EXTRA || [];
const DASH_LABELS = { setup: 'تجهيز العيادة', brief: 'موجز الصباح', kpis: 'أرقام اليوم', hero: 'الترحيب والإيراد', today: 'القادمون والأطباء النهارده', status: 'حالة المواعيد واللي محتاج متابعة' };
function dashKey(el) {
  if (el.dataset.dash) return el.dataset.dash;
  if (el.classList.contains('setup-card')) return 'setup';
  if (el.classList.contains('brief')) return 'brief';
  if (el.classList.contains('g4')) return 'kpis';
  if (el.classList.contains('hero-row')) return 'hero';
  if (el.classList.contains('g21')) return 'today';
  if (el.classList.contains('g2')) return 'status';
  return null;
}
const dashBeforeCustom = routes.dashboard;
routes.dashboard = async (view) => {
  await dashBeforeCustom(view);
  if (location.hash && !/^#\/(dashboard)?$/.test(location.hash)) return;
  const head = $('.head', view);
  const extras = await Promise.all(DASH_EXTRA.filter((x) => !x.show || x.show()).map(async (x) => { try { return [x, await x.render()]; } catch { return [x, '']; } }));
  for (const [x, html] of extras) if (html) view.insertAdjacentHTML('beforeend', `<div data-dash="${x.key}" class="mb">${html}</div>`);
  const pref = myPrefs().dashboard || {};
  const blocks = [...view.children].filter((el) => el !== head && dashKey(el));
  const hidden = new Set(pref.hidden || []);
  const order = pref.order || [];
  blocks.forEach((el) => { el.classList.toggle('hidden', hidden.has(dashKey(el))); if (!el.classList.contains('mb') && el.nextElementSibling) el.classList.add('mb'); });
  if (order.length) blocks.slice().sort((a, b) => { const ia = order.indexOf(dashKey(a)), ib = order.indexOf(dashKey(b)); return (ia < 0 ? 99 + blocks.indexOf(a) : ia) - (ib < 0 ? 99 + blocks.indexOf(b) : ib); }).forEach((el) => view.appendChild(el));
  state.dashBlocks = blocks.map((el) => dashKey(el));
  if (head && !$('#dashCustom', head)) {
    const host = head.querySelector('.row') || head;
    host.insertAdjacentHTML('beforeend', `<button class="btn sm ghost no-print" id="dashCustom" onclick="dashForm()">${ic('sliders')}رتّب الرئيسية</button>`);
  }
};
window.dashForm = () => {
  const pref = myPrefs().dashboard || {};
  const hidden = new Set(pref.hidden || []);
  const keys = (pref.order || []).filter((k) => state.dashBlocks.includes(k)).concat(state.dashBlocks.filter((k) => !(pref.order || []).includes(k)));
  const label = (k) => DASH_LABELS[k] || (DASH_EXTRA.find((x) => x.key === k) || {}).label || k;
  modal(`<h2>رتّب صفحتك الرئيسية</h2><p class="small muted" style="margin:4px 0 12px">اختار الكروت اللي تظهر لك ورتّبها بالأسهم. الترتيب ده ليك انت بس، كل موظف له ترتيبه.</p>
    <div class="list dash-list" id="dl">${keys.map((k) => `<div data-k="${k}"><label class="check grow" style="margin:0"><input type="checkbox" ${hidden.has(k) ? '' : 'checked'}>${esc(label(k))}</label><button class="btn sm ghost" data-mv="-1" title="لفوق">${ic('up')}</button><button class="btn sm ghost" data-mv="1" title="لتحت">${ic('down')}</button></div>`).join('')}</div>
    <div class="modal-foot"><button class="btn primary" id="dsave">حفظ</button><button class="btn ghost" onclick="dashReset()">رجّع الأصلي</button><button class="btn ghost" onclick="closeModal()">إلغاء</button></div>`);
  $('#dl').onclick = (e) => { const b = e.target.closest('[data-mv]'); if (!b) return; const row = b.closest('[data-k]'); const mv = +b.dataset.mv; if (mv < 0 && row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling); if (mv > 0 && row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row); };
  $('#dsave').onclick = async () => {
    const rows = $$('#dl [data-k]');
    await saveDash({ order: rows.map((r) => r.dataset.k), hidden: rows.filter((r) => !$('input', r).checked).map((r) => r.dataset.k) });
  };
};
window.dashReset = () => saveDash({ order: [], hidden: [] });
async function saveDash(dashboard) { try { const r = await api('/me/prefs', { method: 'PUT', body: { dashboard } }); state.me.prefs = JSON.stringify(r); closeModal(); route(); } catch (e) { fail(e); } }

/* ---------- the customisation page ---------- */
const CUSTOM_TABS = [
  ['look', 'الألوان والهوية', 'palette', 'ثيم العيادة ولونها وشعارها وشكل الخط'],
  ['sidebar', 'القائمة الجانبية', 'menu', 'رتّب الصفحات واخفي اللي مش محتاجها'],
  ['fields', 'خانات ملف المريض', 'form', 'ضيف أي معلومة محتاج تسجلها عن المريض'],
  ['forms', 'نماذج الكشف', 'file', 'نموذج لكل تخصص: أسنان، جلدية، أطفال وغيرهم'],
  ['roles', 'الأدوار والصلاحيات', 'shield', 'مين يشوف الأرباح ومين يعمل خصم أو يلغي فاتورة'],
  ['hours', 'مواعيد الأطباء والإجازات', 'clock', 'أيام وساعات كل طبيب، وصفحة الحجز بتمشي عليها'],
  ['messages', 'رسايل واتساب الجاهزة', 'wa', 'نصوص التذكير والشكر والمتابعة بأسلوب عيادتك'],
  ['tags', 'علامات المرضى', 'tag', 'VIP، حساس، متأخر في الدفع، وأي علامة تحبها'],
  ['booking', 'شكل صفحة الحجز', 'link', 'الغلاف والنبذة والأسئلة الشائعة'],
];
window.CUSTOM_TABS = CUSTOM_TABS;
window.CUSTOM_RENDER = window.CUSTOM_RENDER || {};
NAV.splice(NAV.findIndex((n) => n.id === 'settings'), 0, { id: 'custom', label: 'تخصيص العيادة', icon: 'sliders', roles: ['admin'] });
SECTION['custom'] = 'custom';

routes.custom = async (view, tab) => {
  if (!can('admin')) { location.hash = '#/dashboard'; return; }
  if (!tab) {
    view.innerHTML = `${pageHead('تخصيص العيادة', 'خلّي البرنامج على مقاس عيادتك. كل تغيير هنا بيظهر فوراً لكل الفريق.')}
      <div class="ctiles">${CUSTOM_TABS.map(([k, t, i, d]) => `<a class="card ctile" href="#/custom/${k}"><span class="chip-ic c-brand">${ic(i)}</span><div class="grow"><b>${t}</b><div class="small muted">${d}</div></div>${ic('left')}</a>`).join('')}</div>`;
    return;
  }
  const meta = CUSTOM_TABS.find((x) => x[0] === tab);
  if (!meta || !CUSTOM_RENDER[tab]) { location.hash = '#/custom'; return; }
  view.innerHTML = `${pageHead(meta[1], meta[3], '', `<a href="#/custom" class="crumb">${ic('back')}تخصيص العيادة</a>`)}<div id="cbox"><div class="card"><div class="empty">جاري التحميل...</div></div></div>`;
  await CUSTOM_RENDER[tab]($('#cbox'));
};
const saveClinicPrefs = async (body) => { const r = await api('/custom/prefs', { method: 'PUT', body }); state.clinic.prefs = JSON.stringify(r); localStorage.setItem('look', JSON.stringify(r)); return r; };

/* 1. look */
CUSTOM_RENDER.look = async (box) => {
  const p = clinicPrefs();
  const cur = { theme: p.theme || 'teal', brand: p.brand || '#0d9488', radius: p.radius || 'round', density: p.density || 'comfy', font: p.font || 'default', brandName: p.brandName || 'product' };
  const sw = (k, t) => `<button type="button" class="theme-sw ${cur.theme === k ? 'on' : ''}" data-theme-k="${k}" style="--a:${t.a};--b:${t.b};--s:${t.side[0]}"><span class="sw-side"></span><span class="sw-body"><i></i><i></i><i></i></span><b>${t.name}</b></button>`;
  const seg = (name, list) => `<div class="seg">${list.map(([v, t]) => `<a data-${name}="${v}" class="${cur[name] === v ? 'active' : ''}">${t}</a>`).join('')}</div>`;
  box.innerHTML = `<div class="grid g21"><div>
    <div class="card mb"><div class="card-h"><h2>ثيم العيادة</h2><span class="xs muted">بيتطبق على كل الشاشات والأزرار والقائمة</span></div>
      <div class="theme-grid">${Object.entries(CLOOK).map(([k, t]) => sw(k, t)).join('')}
        <label class="theme-sw custom ${cur.theme === 'custom' ? 'on' : ''}" data-theme-k="custom" style="--a:${cur.brand};--b:${cur.brand};--s:#0b1220"><span class="sw-side"></span><span class="sw-body"><i></i><i></i><i></i></span><b>لون عيادتك</b><input type="color" id="brandColor" value="${esc(cur.brand)}"></label></div></div>
    <div class="card mb"><div class="card-h"><h2>الشكل</h2></div>
      <div class="opt-row"><div><b>حواف الكروت</b><div class="xs muted">مدورة، ناعمة، أو حادة</div></div>${seg('radius', [['round', 'مدورة'], ['soft', 'ناعمة'], ['sharp', 'حادة']])}</div>
      <div class="opt-row"><div><b>المسافات</b><div class="xs muted">المضغوط بيعرض بيانات أكتر في الشاشة</div></div>${seg('density', [['comfy', 'مريح'], ['compact', 'مضغوط']])}</div>
      <div class="opt-row"><div><b>حجم الخط</b><div class="xs muted">الكبير أريح للقراءة الطويلة</div></div>${seg('font', [['default', 'عادي'], ['large', 'كبير']])}</div>
      <div class="opt-row"><div><b>الاسم في أعلى القائمة</b><div class="xs muted">اسم البرنامج أو اسم عيادتك</div></div>${seg('brandName', [['product', 'عيادتي'], ['clinic', 'اسم العيادة']])}</div></div>
    <div class="row"><button class="btn primary" id="lookSave">${ic('check')}حفظ الشكل لكل الفريق</button><button class="btn ghost" id="lookReset">رجّع الأصلي</button></div></div>
    <div><div class="card mb"><div class="card-h"><h2>شعار العيادة</h2></div>
      <div class="logo-box">${state.clinic.logo ? `<img src="${esc(state.clinic.logo)}" alt="">` : `<div class="brand-mark big">${ic('plus')}</div>`}</div>
      <p class="small muted">الشعار بيظهر أعلى القائمة وفي الفواتير والروشتات. بيتغير من إعدادات المطبوعات.</p><a class="btn sm" href="#/settings/prints">${ic('print')}تغيير الشعار</a></div>
      <div class="card look-preview"><div class="card-h"><h2>معاينة</h2></div><div class="lp"><div class="lp-side"><i></i><i class="on"></i><i></i><i></i></div><div class="lp-main"><div class="kpi g-brand" style="min-height:0;padding:12px"><div class="label">إيراد اليوم</div><div class="value" style="font-size:20px">4,850</div></div><button class="btn primary sm" style="margin-top:10px">${ic('plus')}موعد جديد</button> <span class="badge b-brand" style="margin-top:10px">مؤكد</span></div></div></div></div></div>`;
  const preview = () => applyLook(cur);
  $$('[data-theme-k]', box).forEach((b) => (b.onclick = (e) => { if (e.target.id === 'brandColor') return; cur.theme = b.dataset.themeK; $$('[data-theme-k]', box).forEach((x) => x.classList.toggle('on', x === b)); preview(); }));
  $('#brandColor').oninput = (e) => { cur.brand = e.target.value; cur.theme = 'custom'; const l = e.target.closest('label'); l.style.setProperty('--a', cur.brand); l.style.setProperty('--b', cur.brand); $$('[data-theme-k]', box).forEach((x) => x.classList.toggle('on', x === l)); preview(); };
  for (const name of ['radius', 'density', 'font', 'brandName']) $$(`[data-${name}]`, box).forEach((a) => (a.onclick = () => { cur[name] = a.dataset[name]; $$(`[data-${name}]`, box).forEach((x) => x.classList.toggle('active', x === a)); preview(); }));
  $('#lookSave').onclick = async () => { try { await saveClinicPrefs(cur); toast('اتحفظ الشكل، وهيظهر لكل الفريق'); shell(); route(); } catch (e) { fail(e); } };
  $('#lookReset').onclick = async () => { try { await saveClinicPrefs({ theme: 'teal', brand: null, radius: 'round', density: 'comfy', font: 'default', brandName: 'product' }); shell(); route(); } catch (e) { fail(e); } };
};

/* 7. sidebar */
CUSTOM_RENDER.sidebar = async (box) => {
  arrangeNav();
  const sb = clinicPrefs().sidebar || {};
  const hidden = new Set(sb.hidden || []);
  const groups = {};
  for (const n of NAV_ALL) (groups[NAV_GROUP_OF[n.id]] = groups[NAV_GROUP_OF[n.id]] || []).push(n);
  const order = sb.order || [];
  const sorted = (list) => list.slice().sort((a, b) => { const ia = order.indexOf(a.id), ib = order.indexOf(b.id); return (ia < 0 ? 1000 + NAV_ALL.indexOf(a) : ia) - (ib < 0 ? 1000 + NAV_ALL.indexOf(b) : ib); });
  const locked = (id) => id === 'settings' || id === 'custom' || id === 'dashboard';
  box.innerHTML = `<div class="grid g21"><div class="card"><p class="small muted" style="margin-top:0">الصفحات المخفية بتختفي من القائمة لكل الفريق، والبيانات نفسها ما بتتمسحش. الصفحة الرئيسية والإعدادات والتخصيص دايماً ظاهرين.</p>
      ${Object.entries(groups).map(([g, list]) => `<div class="nav-label" style="color:var(--muted);padding:10px 0 4px">${esc(g)}</div><div class="list dash-list" data-group>${sorted(list).map((n) => `<div data-k="${n.id}"><span class="chip-ic c-slate" style="width:32px;height:32px">${ic(n.icon)}</span><label class="check grow" style="margin:0"><input type="checkbox" ${hidden.has(n.id) ? '' : 'checked'} ${locked(n.id) ? 'disabled' : ''}>${esc(n.label)}</label><button class="btn sm ghost" data-mv="-1">${ic('up')}</button><button class="btn sm ghost" data-mv="1">${ic('down')}</button></div>`).join('')}</div>`).join('')}
      <div class="modal-foot"><button class="btn primary" id="sbSave">${ic('check')}حفظ القائمة</button><button class="btn ghost" id="sbReset">رجّع الأصلي</button></div></div>
    <div class="card"><div class="card-h"><h2>${ic('star2')} المفضلة</h2></div><p class="small muted" style="margin:0">كل موظف يقدر يثبّت الصفحات اللي بيفتحها كتير، زي تقرير معين أو صفحة المخزون. افتح الصفحة واضغط النجمة اللي فوق، هتظهر له في أول القائمة.</p></div></div>`;
  box.onclick = (e) => { const b = e.target.closest('[data-mv]'); if (!b) return; const row = b.closest('[data-k]'); if (+b.dataset.mv < 0 && row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling); if (+b.dataset.mv > 0 && row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row); };
  $('#sbSave').onclick = async () => { const rows = $$('[data-group] [data-k]', box); try { await saveClinicPrefs({ sidebar: { order: rows.map((r) => r.dataset.k), hidden: rows.filter((r) => !$('input', r).checked).map((r) => r.dataset.k) } }); toast('اتحفظت القائمة'); shell(); route(); } catch (e) { fail(e); } };
  $('#sbReset').onclick = async () => { try { await saveClinicPrefs({ sidebar: { order: [], hidden: [] } }); shell(); route(); } catch (e) { fail(e); } };
};

/* 3. extra patient fields */
const FIELD_TYPES = { text: 'نص', number: 'رقم', select: 'اختيار من قائمة', date: 'تاريخ', yesno: 'نعم / لا' };
CUSTOM_RENDER.fields = async (box) => {
  const list = await api('/custom/fields');
  state.cfields = list;
  box.innerHTML = `<div class="grid g21"><div class="card flush"><div class="card-h" style="padding-bottom:14px"><h2>الخانات الإضافية</h2><button class="btn primary sm" onclick="fieldForm()">${ic('plus')}خانة</button></div>
    ${list.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>الخانة</th><th>النوع</th><th>الاختيارات</th><th></th></tr></thead><tbody>${list.map((f) => `<tr class="${f.active ? '' : 'faint'}"><td><b>${esc(f.label)}</b>${f.required ? ' <span class="badge plain b-warn">مطلوبة</span>' : ''}${f.active ? '' : ' <span class="badge plain">موقوفة</span>'}</td><td data-l="النوع">${FIELD_TYPES[f.type]}</td><td data-l="الاختيارات" class="small">${esc((f.options || []).join('، '))}</td><td><button class="btn sm ghost" onclick="fieldForm(${f.id})">${ic('edit')}</button></td></tr>`).join('')}</tbody></table></div>` : emptyBox('لسه ما فيش خانات إضافية. أمثلة: الوظيفة، اسم ولي الأمر، رقم الملف القديم، المدرسة، فصيلة البشرة.', 'form')}</div>
    <div class="card"><div class="card-h"><h2>أفكار جاهزة</h2></div><div class="list">${[['الوظيفة', 'text'], ['اسم ولي الأمر', 'text'], ['جوال ولي الأمر', 'text'], ['رقم الملف في النظام القديم', 'text'], ['الحالة الاجتماعية', 'select', 'أعزب، متزوج، مطلق، أرمل'], ['مدخن', 'yesno'], ['عرفتنا منين بالتفصيل', 'text'], ['تاريخ آخر تنظيف أسنان', 'date'], ['المدرسة', 'text'], ['جهة العمل (للتقارير الطبية)', 'text']].filter(([l]) => !list.some((f) => f.label === l)).map(([l, t, o]) => `<div><div class="grow"><b class="small">${l}</b><div class="xs muted">${FIELD_TYPES[t]}</div></div><button class="btn sm soft" onclick='quickField(${JSON.stringify(l)}, ${JSON.stringify(t)}, ${JSON.stringify(o || '')})'>${ic('plus')}</button></div>`).join('')}</div></div></div>`;
};
window.quickField = async (label, type, options) => { try { await api('/custom/fields', { body: { label, type, options } }); toast('اتضافت الخانة'); route(); } catch (e) { fail(e); } };
window.fieldForm = (id) => {
  const f = id ? state.cfields.find((x) => x.id === id) : { type: 'text', active: 1 };
  modal(`<h2>${id ? 'تعديل خانة' : 'خانة جديدة'}</h2><form id="ff"><div class="field"><label>اسم الخانة</label><input name="label" value="${esc(f.label || '')}" required maxlength="60"></div>
    <div class="grid g2" style="gap:10px"><div class="field"><label>النوع</label><select name="type">${Object.entries(FIELD_TYPES).map(([k, v]) => `<option value="${k}" ${f.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div><div class="field"><label>الترتيب</label><input name="sort" type="number" value="${f.sort || 0}"></div></div>
    <div class="field" id="optsF"><label>الاختيارات (افصل بفاصلة)</label><input name="options" value="${esc((f.options || []).join('، '))}" placeholder="مثال: أعزب، متزوج"></div>
    <label class="check"><input type="checkbox" name="required" ${f.required ? 'checked' : ''}>مطلوبة قبل حفظ بيانات المريض</label><label class="check"><input type="checkbox" name="active" ${f.active ? 'checked' : ''}>ظاهرة</label>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  const sync = () => $('#optsF').classList.toggle('hidden', $('#ff').type.value !== 'select'); $('#ff').type.onchange = sync; sync();
  $('#ff').onsubmit = async (e) => { e.preventDefault(); const t = e.target; const body = { label: t.label.value, type: t.type.value, options: t.options.value, sort: t.sort.value, required: t.required.checked, active: t.active.checked };
    try { await api('/custom/fields' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};
const fieldInput = (f, v, attr = 'data-cf') => {
  const a = `${attr}="${f.id ?? f.key}"`;
  if (f.type === 'select') return `<select ${a}><option value=""></option>${(f.options || []).map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  if (f.type === 'yesno') return `<select ${a}><option value=""></option><option value="1" ${v === true || v === 1 || v === '1' ? 'selected' : ''}>نعم</option><option value="0" ${v === false || v === 0 || v === '0' ? 'selected' : ''}>لا</option></select>`;
  return `<input ${a} type="${f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}" value="${esc(v ?? '')}" ${f.type === 'number' ? 'step="any"' : ''}>`;
};
const fieldShow = (f, v) => (v === undefined || v === null || v === '' ? '<span class="faint">لا يوجد</span>' : f.type === 'yesno' ? (v ? 'نعم' : 'لا') : f.type === 'date' ? fmtDate(v) : esc(v));
window.fieldInput = fieldInput;

/* 4. visit forms */
CUSTOM_RENDER.forms = async (box) => {
  const d = await api('/custom/visit-forms');
  state.vforms = d;
  box.innerHTML = `<div class="grid g2"><div class="card"><div class="card-h"><h2>نماذج جاهزة</h2><span class="xs muted">انسخ أي نموذج وعدّل عليه</span></div><div class="list">${d.builtin.map((f) => `<div><span class="chip-ic c-brand" style="width:36px;height:36px">${ic('file')}</span><div class="grow"><b>${esc(f.name)}</b><div class="xs muted">${f.fields.map((x) => esc(x.label)).join('، ')}</div></div><button class="btn sm soft" onclick="vformForm('${f.id}')">نسخ وتعديل</button></div>`).join('')}</div></div>
    <div class="card"><div class="card-h"><h2>نماذج عيادتك</h2><button class="btn primary sm" onclick="vformForm()">${ic('plus')}نموذج جديد</button></div>${d.mine.length ? `<div class="list">${d.mine.map((f) => `<div><span class="chip-ic c-violet" style="width:36px;height:36px">${ic('form')}</span><div class="grow"><b>${esc(f.name)}</b>${f.active ? '' : ' <span class="badge plain">موقوف</span>'}<div class="xs muted">${esc(f.specialty || 'كل التخصصات')} · <span class="num">${f.fields.length}</span> خانة</div></div><button class="btn sm ghost" onclick="vformForm(${f.id})">${ic('edit')}</button></div>`).join('')}</div>` : emptyBox('لسه ما عملتش نموذج. النماذج بتظهر للطبيب في شاشة الكشف حسب تخصصه.', 'form')}</div></div>`;
};
window.vformForm = (id) => {
  const src = typeof id === 'string' ? state.vforms.builtin.find((x) => x.id === id) : id ? state.vforms.mine.find((x) => x.id === id) : { name: '', specialty: '', fields: [{ label: '', type: 'text' }], active: 1 };
  const editing = typeof id === 'number';
  const row = (x = {}) => `<div class="fb-row"><input data-l value="${esc(x.label || '')}" placeholder="اسم الخانة"><select data-t>${Object.entries(FIELD_TYPES).map(([k, v]) => `<option value="${k}" ${x.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select><input data-o value="${esc((x.options || []).join('، '))}" placeholder="الاختيارات" class="${x.type === 'select' ? '' : 'hidden'}"><input type="hidden" data-key value="${esc(x.key || '')}"><button type="button" class="btn sm ghost" data-del>${ic('x')}</button></div>`;
  modal(`<h2>${editing ? 'تعديل نموذج' : 'نموذج كشف'}</h2><form id="vff"><div class="grid g2" style="gap:10px"><div class="field"><label>اسم النموذج</label><input name="name" value="${esc(editing ? src.name : src.name ? src.name + ' (عيادتي)' : '')}" required></div><div class="field"><label>التخصص</label><input name="specialty" value="${esc(src.specialty || '')}" placeholder="أسنان، جلدية..."></div></div>
    <label style="font-weight:600;font-size:13px">الخانات</label><div id="fbRows">${src.fields.map(row).join('')}</div><button type="button" class="btn sm soft" id="fbAdd">${ic('plus')}خانة</button>
    ${editing ? `<label class="check" style="margin-top:10px"><input type="checkbox" name="active" ${src.active ? 'checked' : ''}>النموذج شغال</label>` : ''}
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`, true);
  $('#fbAdd').onclick = () => $('#fbRows').insertAdjacentHTML('beforeend', row());
  $('#fbRows').onclick = (e) => { if (e.target.closest('[data-del]')) e.target.closest('.fb-row').remove(); };
  $('#fbRows').onchange = (e) => { if (e.target.matches('[data-t]')) $('[data-o]', e.target.closest('.fb-row')).classList.toggle('hidden', e.target.value !== 'select'); };
  $('#vff').onsubmit = async (e) => {
    e.preventDefault();
    const fields = $$('#fbRows .fb-row').map((r, i) => ({ key: $('[data-key]', r).value || 'f' + i, label: $('[data-l]', r).value.trim(), type: $('[data-t]', r).value, options: $('[data-o]', r).value }));
    const body = { name: e.target.name.value, specialty: e.target.specialty.value, fields, active: editing ? e.target.active.checked : true };
    try { await api('/custom/visit-forms' + (editing ? '/' + id : ''), { method: editing ? 'PUT' : 'POST', body }); closeModal(); toast('اتحفظ النموذج'); route(); } catch (err) { fail(err); }
  };
};

/* 5. roles */
CUSTOM_RENDER.roles = async (box) => {
  const [d, L] = await Promise.all([api('/custom/roles'), lookups(true)]);
  state.croles = d;
  box.innerHTML = `<div class="grid g21"><div class="card flush"><div class="card-h" style="padding-bottom:14px"><h2>الأدوار</h2><button class="btn primary sm" onclick="roleForm()">${ic('plus')}دور جديد</button></div>
    <div class="list" style="padding:0 18px 8px">${Object.entries(ROLES).map(([k, v]) => `<div><span class="chip-ic c-slate" style="width:36px;height:36px">${ic('user')}</span><div class="grow"><b>${v}</b><div class="xs muted">دور أساسي، صلاحياته ثابتة</div></div><span class="badge plain"><span class="num">${L.users.filter((u) => u.role === k && !u.custom_role_id && u.active).length}</span> موظف</span></div>`).join('')}
    ${d.roles.map((r) => { const off = Object.keys(d.perms).filter((k) => r.perms[k] === false); return `<div><span class="chip-ic c-brand" style="width:36px;height:36px">${ic('shield')}</span><div class="grow"><b>${esc(r.name)}</b><div class="xs muted">مبني على ${ROLES[r.base]}${off.length ? ` · ممنوع: ${off.map((k) => d.perms[k]).join('، ')}` : ''}${r.perms.max_discount_pct ? ` · أقصى خصم <span class="num">${r.perms.max_discount_pct}%</span>` : ''}</div></div><span class="badge plain"><span class="num">${r.users}</span> موظف</span><button class="btn sm ghost" onclick="roleForm(${r.id})">${ic('edit')}</button></div>`; }).join('')}</div></div>
    <div class="card flush"><div class="card-h" style="padding-bottom:10px"><h2>دور كل موظف</h2></div><div class="list" style="padding:0 18px 8px">${L.users.filter((u) => u.active && u.id !== state.me.id).map((u) => `<div>${avatar(u.name, 'sm')}<div class="grow"><b class="small">${esc(u.name)}</b><div class="xs muted">${ROLES[u.role]}</div></div><select style="width:140px;padding:5px 8px" onchange="setRole(${u.id}, this.value)"><option value="">${ROLES[u.role]} (أساسي)</option>${d.roles.map((r) => `<option value="${r.id}" ${u.custom_role_id === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>`).join('')}</div></div></div>`;
};
window.setRole = async (uid, rid) => { try { await api(`/users/${uid}/custom-role`, { method: 'PUT', body: { role_id: rid || null } }); toast('اتغيّر الدور'); route(); } catch (e) { fail(e); } };
window.roleForm = (id) => {
  const d = state.croles; const r = id ? d.roles.find((x) => x.id === id) : { name: '', base: 'reception', perms: {} };
  modal(`<h2>${id ? 'تعديل دور' : 'دور جديد'}</h2><form id="rf"><div class="grid g2" style="gap:10px"><div class="field"><label>اسم الدور</label><input name="name" value="${esc(r.name)}" placeholder="مثال: استقبال بدون خصومات" required></div><div class="field"><label>مبني على</label><select name="base">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${r.base === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    <label style="font-weight:600;font-size:13px">يقدر:</label><div class="perm-grid">${Object.entries(d.perms).map(([k, v]) => `<label class="check"><input type="checkbox" data-p="${k}" ${r.perms[k] === false ? '' : 'checked'}>${v}</label>`).join('')}</div>
    <div class="field" style="margin-top:10px"><label>أقصى خصم مسموح % (فاضي = بدون حد)</label><input name="max" type="number" min="1" max="100" value="${r.perms.max_discount_pct || ''}"></div>
    <p class="xs muted">الصلاحيات دي بتتطبق على السيرفر نفسه، يعني حتى لو حد حاول من برة البرنامج هيترفض.</p>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#rf').onsubmit = async (e) => { e.preventDefault(); const perms = {}; $$('[data-p]', e.target).forEach((c) => { if (!c.checked) perms[c.dataset.p] = false; }); if (+e.target.max.value) perms.max_discount_pct = +e.target.max.value;
    try { await api('/custom/roles' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: { name: e.target.name.value, base: e.target.base.value, perms } }); closeModal(); toast('اتحفظ الدور'); route(); } catch (err) { fail(err); } };
};

/* 10. doctor hours and leave */
const DOW_SHORT = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
const DOWS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
CUSTOM_RENDER.hours = async (box) => {
  const docs = await api('/doctors/schedule');
  state.dsched = docs;
  const week = (d) => DOWS.map((n, i) => { const h = d.hours.filter((x) => x.dow === i); return `<div class="wk ${h.length ? 'on' : ''}"><b>${DOW_SHORT[i]}</b>${h.length ? h.map((x) => `<span class="num">${x.start}-${x.end}</span>`).join('') : '<span>إجازة</span>'}</div>`; }).join('');
  box.innerHTML = `<div class="note mb">${ic('info')}<div>الطبيب اللي ما لوش مواعيد خاصة بيشتغل بمواعيد العيادة (<span class="num">${esc(state.clinic.open_time)} - ${esc(state.clinic.close_time)}</span>). صفحة الحجز بتعرض للمريض الأوقات اللي الطبيب موجود فيها بس، وأيام الإجازة بتتقفل.</div></div>
    <div class="grid g2">${docs.map((d) => `<div class="card"><div class="row nowrap" style="gap:12px;margin-bottom:12px">${d.photo ? `<img src="${esc(d.photo)}" alt="" style="width:46px;height:46px;border-radius:50%;object-fit:cover;flex:none">` : avatar(d.name, 'md')}<div class="grow"><b>${esc(d.name)}</b><div class="xs muted">${esc(d.specialty || '')}</div></div><button class="btn sm" onclick="hoursForm(${d.id})">${ic('clock')}المواعيد</button><button class="btn sm ghost" onclick="leaveForm(${d.id})">${ic('cal')}إجازة</button></div>
      <div class="week">${d.hours.length ? week(d) : `<div class="xs muted" style="grid-column:1/-1">بمواعيد العيادة كل الأيام</div>`}</div>
      ${d.leaves.length ? `<div class="list" style="margin-top:10px">${d.leaves.map((l) => `<div><span class="badge b-warn plain">إجازة</span><div class="grow small"><span class="num">${l.from_date}</span> ← <span class="num">${l.to_date}</span>${l.reason ? ' · ' + esc(l.reason) : ''}</div><button class="btn sm ghost" onclick="delLeave(${l.id})">${ic('x')}</button></div>`).join('')}</div>` : ''}
      ${d.bio ? `<p class="small muted" style="margin:10px 0 0">${esc(d.bio)}</p>` : ''}</div>`).join('')}</div>`;
};
window.hoursForm = (id) => {
  const d = state.dsched.find((x) => x.id === id);
  const day = (i) => { const h = d.hours.filter((x) => x.dow === i); const a = h[0] || {}, b = h[1] || {}; return `<div class="hrow" data-d="${i}"><label class="check" style="margin:0;width:100px"><input type="checkbox" data-on ${h.length || !d.hours.length ? (i === 5 && !d.hours.length ? '' : 'checked') : ''}>${DOWS[i]}</label><input type="time" data-s1 value="${a.start || state.clinic.open_time}"><span>-</span><input type="time" data-e1 value="${a.end || state.clinic.close_time}"><span class="xs muted">و</span><input type="time" data-s2 value="${b.start || ''}"><span>-</span><input type="time" data-e2 value="${b.end || ''}"></div>`; };
  modal(`<h2>مواعيد ${esc(d.name)}</h2><p class="small muted" style="margin:2px 0 10px">تقدر تحط فترتين في اليوم، زي صباحي ومسائي. سيب الفترة التانية فاضية لو مش محتاجها.</p><div id="hrs">${DOWS.map((_, i) => day(i)).join('')}</div>
    <div class="field" style="margin-top:10px"><label>نبذة عن الطبيب (بتظهر في صفحة الحجز)</label><textarea id="bio" rows="2" maxlength="400" placeholder="مثال: استشاري جلدية وتجميل، خبرة 12 سنة، زمالة جامعة الملك سعود">${esc(d.bio || '')}</textarea></div>
    <div class="modal-foot"><button class="btn primary" id="hsave">حفظ</button><button class="btn ghost" id="hclinic">بمواعيد العيادة</button><button class="btn ghost" onclick="closeModal()">إلغاء</button></div>`, true);
  const save = async (hours) => { try { await api(`/doctors/${id}/hours`, { method: 'PUT', body: { hours, bio: $('#bio').value } }); closeModal(); toast('اتحفظت المواعيد'); route(); } catch (e) { fail(e); } };
  $('#hsave').onclick = () => { const hours = []; $$('#hrs .hrow').forEach((r) => { if (!$('[data-on]', r).checked) return; const dow = +r.dataset.d; const s1 = $('[data-s1]', r).value, e1 = $('[data-e1]', r).value, s2 = $('[data-s2]', r).value, e2 = $('[data-e2]', r).value; if (s1 && e1) hours.push({ dow, start: s1, end: e1 }); if (s2 && e2) hours.push({ dow, start: s2, end: e2 }); }); if (!hours.length) return toast('اختار يوم واحد على الأقل، أو اضغط "بمواعيد العيادة"', true); save(hours); };
  $('#hclinic').onclick = () => save([]);
};
window.leaveForm = (id) => {
  const d = state.dsched.find((x) => x.id === id);
  modal(`<h2>إجازة ${esc(d.name)}</h2><form id="lf"><div class="grid g2" style="gap:10px"><div class="field"><label>من</label><input type="date" name="from_date" value="${todayStr()}" required></div><div class="field"><label>إلى</label><input type="date" name="to_date" value="${todayStr()}" required></div></div>
    <div class="field"><label>السبب (اختياري)</label><input name="reason" placeholder="إجازة سنوية، مؤتمر..."></div><div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#lf').onsubmit = async (e) => { e.preventDefault(); try { const r = await api(`/doctors/${id}/leaves`, { body: formData(e.target) }); closeModal(); toast(r.appointmentsToMove ? `اتحفظت. فيه ${r.appointmentsToMove} موعد في الأيام دي محتاجين يتنقلوا` : 'اتحفظت الإجازة', !!r.appointmentsToMove); route(); } catch (err) { fail(err); } };
};
window.delLeave = async (id) => { try { await api('/leaves/' + id, { method: 'DELETE' }); route(); } catch (e) { fail(e); } };

/* 6. WhatsApp texts */
const MSG_VARS = { name: 'اسم المريض', clinic: 'اسم العيادة', date: 'التاريخ', time: 'الوقت', doctor: 'الطبيب', address: 'العنوان', amount: 'المبلغ', currency: 'العملة' };
function fillMsg(body, v) { v = { currency: ctry().code === 'EG' ? 'جنيه' : 'ريال', ...v }; return String(body || '').replace(/\{(\w+)\}/g, (m, k) => (v[k] !== undefined && v[k] !== null && v[k] !== '' ? v[k] : m)); }
window.fillMsg = fillMsg;
CUSTOM_RENDER.messages = async (box) => {
  const list = await api('/custom/messages');
  const sample = { name: 'سارة', clinic: state.clinic.name, date: fmtDate(todayStr()), time: '05:30', doctor: 'د. خالد', address: state.clinic.address || 'الرياض', amount: '250' };
  box.innerHTML = `<div class="note mb">${ic('info')}<div>اضغط على أي متغير عشان يتحط في الرسالة، وهيتملي تلقائي باسم المريض والموعد وقت الإرسال. الرسايل دي بتستخدمها شاشات التذكير وملف المريض والقواعد التلقائية.</div></div>
    <div class="grid g2">${list.map((m) => `<div class="card msg-card" data-key="${m.key}"><div class="card-h"><h2>${esc(m.name)}</h2>${m.changed ? '<span class="badge plain b-brand">معدّلة</span>' : '<span class="badge plain">الأصلية</span>'}</div>
      <textarea rows="4">${esc(m.body)}</textarea><div class="row" style="gap:4px;margin:6px 0 10px">${Object.entries(MSG_VARS).map(([k, v]) => `<button type="button" class="chipbtn" data-var="${k}">${v}</button>`).join('')}</div>
      <div class="wa-preview" data-noi18n><div class="bubble"></div></div>
      <div class="row" style="margin-top:10px"><button class="btn sm primary" data-save>حفظ</button><button class="btn sm ghost" data-reset>رجّع الأصلية</button></div></div>`).join('')}</div>`;
  $$('.msg-card', box).forEach((c) => {
    const ta = $('textarea', c); const pv = () => ($('.bubble', c).textContent = fillMsg(ta.value, sample)); pv(); ta.oninput = pv;
    c.onclick = async (e) => {
      const v = e.target.closest('[data-var]');
      if (v) { const s = ta.selectionStart, t = `{${v.dataset.var}}`; ta.value = ta.value.slice(0, s) + t + ta.value.slice(ta.selectionEnd); ta.focus(); ta.selectionStart = ta.selectionEnd = s + t.length; pv(); }
      if (e.target.closest('[data-save]')) { try { await api('/custom/messages/' + c.dataset.key, { method: 'PUT', body: { body: ta.value } }); toast('اتحفظت الرسالة'); state.msgTpl = null; } catch (err) { fail(err); } }
      if (e.target.closest('[data-reset]')) { try { await api('/custom/messages/' + c.dataset.key, { method: 'PUT', body: { body: '' } }); state.msgTpl = null; route(); } catch (err) { fail(err); } }
    };
  });
};
async function msgTemplates() { if (!state.msgTpl) state.msgTpl = await api('/custom/messages'); return state.msgTpl; }
window.msgTemplates = msgTemplates;
window.sendTemplate = async (patient, extra = {}) => {
  const list = await msgTemplates();
  const vars = { name: (patient.name || '').split(' ')[0], clinic: state.clinic.name, address: state.clinic.address || '', ...extra };
  modal(`<h2>رسالة جاهزة لـ ${esc(patient.name)}</h2><div class="list" id="tpl">${list.map((m) => `<a data-k="${m.key}" style="color:inherit;align-items:flex-start"><span class="chip-ic c-green" style="width:34px;height:34px">${ic('wa')}</span><div class="grow"><b class="small">${esc(m.name)}</b><div class="xs muted">${esc(fillMsg(m.body, vars)).slice(0, 140)}</div></div></a>`).join('')}</div>
    <div class="field" style="margin-top:10px"><textarea id="tplText" rows="4" placeholder="اختار رسالة أو اكتب رسالتك"></textarea></div>
    <div class="modal-foot"><a class="btn primary wa" id="tplGo" target="_blank" rel="noopener">${ic('wa')}افتح واتساب</a><button class="btn ghost" onclick="closeModal()">إغلاق</button></div>`);
  const go = () => { const l = waLink(patient.phone, $('#tplText').value); $('#tplGo').href = l || '#'; $('#tplGo').classList.toggle('disabled', !l); };
  $('#tpl').onclick = (e) => { const a = e.target.closest('[data-k]'); if (!a) return; $('#tplText').value = fillMsg(list.find((m) => m.key === a.dataset.k).body, vars); $$('#tpl a').forEach((x) => x.classList.toggle('sel', x === a)); go(); };
  $('#tplText').oninput = go; go();
  $('#tplGo').onclick = (e) => { if (!waLink(patient.phone, '')) { e.preventDefault(); toast('المريض ما لوش رقم جوال', true); } };
};

/* 9. patient tags */
const TAG_COLORS = { blue: 'أزرق', green: 'أخضر', red: 'أحمر', amber: 'برتقالي', violet: 'بنفسجي', teal: 'فيروزي', pink: 'وردي', slate: 'رمادي' };
const tagChip = (t, extra = '') => `<span class="tag t-${esc(t.color)}" ${extra}>${esc(t.name)}</span>`;
window.tagChip = tagChip;
async function allTags(fresh) { if (fresh || !state.tags) state.tags = await api('/tags'); return state.tags; }
window.allTags = allTags;
CUSTOM_RENDER.tags = async (box) => {
  const tags = await allTags(true);
  box.innerHTML = `<div class="grid g21"><div class="card flush"><div class="card-h" style="padding-bottom:14px"><h2>العلامات</h2><button class="btn primary sm" onclick="tagForm()">${ic('plus')}علامة</button></div>
    ${tags.length ? `<div class="list" style="padding:0 18px 8px">${tags.map((t) => `<div>${tagChip(t)}<div class="grow"></div><a class="small" href="#/patients" onclick="state.ptag=${t.id}"><span class="num">${t.patients}</span> مريض</a><button class="btn sm ghost" onclick="tagForm(${t.id})">${ic('edit')}</button><button class="btn sm ghost danger" onclick="delTag(${t.id})">${ic('trash')}</button></div>`).join('')}</div>` : emptyBox('ما فيش علامات لسه', 'tag')}</div>
    <div class="card"><div class="card-h"><h2>إزاي بتتستخدم؟</h2></div><div class="small muted"><p style="margin-top:0">العلامة بتظهر جنب اسم المريض في ملفه، وفي شاشة دور الطبيب، وتقدر تفلتر بيها قائمة المرضى.</p><p>القواعد التلقائية تقدر تحط علامة لوحدها، زي "متأخر في الدفع" لما فاتورة تعدي 30 يوم.</p></div></div></div>`;
};
window.tagForm = (id) => {
  const t = id ? state.tags.find((x) => x.id === id) : { name: '', color: 'blue' };
  modal(`<h2>${id ? 'تعديل علامة' : 'علامة جديدة'}</h2><form id="tf"><div class="field"><label>الاسم</label><input name="name" value="${esc(t.name)}" maxlength="30" required></div>
    <div class="field"><label>اللون</label><div class="row" style="gap:6px" id="tcol">${Object.entries(TAG_COLORS).map(([k, v]) => `<label class="tag t-${k} pick"><input type="radio" name="color" value="${k}" ${t.color === k ? 'checked' : ''}>${v}</label>`).join('')}</div></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#tf').onsubmit = async (e) => { e.preventDefault(); try { await api('/tags' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: formData(e.target) }); closeModal(); state.tags = null; route(); } catch (err) { fail(err); } };
};
window.delTag = async (id) => { if (!confirm('تمسح العلامة من كل المرضى؟')) return; try { await api('/tags/' + id, { method: 'DELETE' }); state.tags = null; route(); } catch (e) { fail(e); } };
window.patientTagsForm = async (p) => {
  const tags = await allTags(true); const mine = new Set(JSON.parse(p.tags || '[]'));
  modal(`<h2>علامات ${esc(p.name)}</h2><div class="row" style="gap:8px" id="ptags">${tags.map((t) => `<label class="tag t-${t.color} pick ${mine.has(t.id) ? 'on' : ''}"><input type="checkbox" value="${t.id}" ${mine.has(t.id) ? 'checked' : ''}>${esc(t.name)}</label>`).join('') || '<span class="muted small">ما فيش علامات، اعملها من تخصيص العيادة</span>'}</div>
    <div class="row" style="margin-top:12px;gap:6px"><input id="newTag" placeholder="علامة جديدة" style="max-width:200px"><button class="btn sm soft" id="addTag">${ic('plus')}ضيف</button></div>
    <div class="modal-foot"><button class="btn primary" id="ptsave">حفظ</button><button class="btn ghost" onclick="closeModal()">إلغاء</button></div>`);
  $('#ptags').onchange = (e) => e.target.closest('label').classList.toggle('on', e.target.checked);
  $('#addTag').onclick = async () => { const name = $('#newTag').value.trim(); if (!name) return; try { await api('/tags', { body: { name, color: Object.keys(TAG_COLORS)[tags.length % 8] } }); p.tags = JSON.stringify([...$$('#ptags input:checked').map((i) => +i.value)]); patientTagsForm(p); } catch (e) { fail(e); } };
  $('#ptsave').onclick = async () => { try { await api(`/patients/${p.id}/tags`, { method: 'PUT', body: { tags: $$('#ptags input:checked').map((i) => +i.value) } }); closeModal(); state.tags = null; route(); } catch (e) { fail(e); } };
};

/* 8. booking page look */
CUSTOM_RENDER.booking = async (box) => {
  const b = clinicPrefs().booking || {};
  const url = (window.API_BASE || location.origin) + '/book/' + state.clinic.slug;
  const faq = b.faq && b.faq.length ? b.faq : [{ q: 'هل تقبلون التأمين؟', a: 'نعم، نتعامل مع أغلب شركات التأمين. أحضر بطاقة التأمين والهوية.' }, { q: 'هل أقدر ألغي أو أغير الموعد؟', a: 'أكيد، ردّ على رسالة التأكيد أو كلمنا قبل الموعد بساعتين.' }];
  const covers = [['clinic', 'العيادة'], ['consult', 'استشارة'], ['doctor-f', 'طبيبة']];
  box.innerHTML = `<div class="grid g21"><form id="bk" class="card"><div class="field"><label>الصورة</label><div class="row" style="gap:8px">${covers.map(([k, t]) => `<label class="cover-pick ${(b.cover || 'clinic') === k ? 'on' : ''}" style="background-image:url(/img/${k}.jpg)"><input type="radio" name="cover" value="${k}" ${(b.cover || 'clinic') === k ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
      <div class="field"><label>الجملة اللي فوق</label><input name="tagline" maxlength="120" value="${esc(b.tagline || '')}" placeholder="احجز موعدك في دقيقة"></div>
      <div class="field"><label>نبذة عن العيادة</label><textarea name="about" rows="3" maxlength="1200" placeholder="مثال: عيادة متخصصة في الجلدية والتجميل في حي العليا، أجهزة ليزر حديثة وفريق نسائي.">${esc(b.about || '')}</textarea></div>
      <div class="grid g2" style="gap:10px"><div class="field"><label>حساب انستقرام</label><input name="instagram" dir="ltr" value="${esc(b.instagram || '')}" placeholder="clinic.sa"></div><div class="field"><label>رابط خرائط قوقل</label><input name="maps" dir="ltr" value="${esc(b.maps || '')}" placeholder="https://maps.app.goo.gl/..."></div></div>
      <label class="check"><input type="checkbox" name="showPrices" ${b.showPrices === false ? '' : 'checked'}>عرض أسعار الخدمات</label>
      <label style="font-weight:600;font-size:13px;display:block;margin-top:10px">الأسئلة الشائعة</label><div id="faq">${faq.map((x) => `<div class="faq-row"><input data-q value="${esc(x.q)}" placeholder="السؤال"><textarea data-a rows="2" placeholder="الإجابة">${esc(x.a)}</textarea><button type="button" class="btn sm ghost" data-del>${ic('x')}</button></div>`).join('')}</div><button type="button" class="btn sm soft" id="faqAdd">${ic('plus')}سؤال</button>
      <div class="modal-foot"><button class="btn primary">${ic('check')}حفظ</button><a class="btn" href="${esc(url)}" target="_blank" rel="noopener">${ic('link')}افتح صفحة الحجز</a></div></form>
    <div class="card"><div class="card-h"><h2>معاينة</h2></div><div class="book-mini"><div class="bm-hero" id="bmHero"><b id="bmTag"></b></div><div class="bm-body"><b>${esc(state.clinic.name)}</b><p class="xs muted" id="bmAbout"></p><div class="bm-btn">احجز الآن</div></div></div>
      <p class="xs muted" style="margin-bottom:0">صور الأطباء ونبذة كل طبيب بتتظبط من مواعيد الأطباء.</p></div></div>`;
  const f = $('#bk');
  const pv = () => { $('#bmHero').style.backgroundImage = `linear-gradient(0deg, rgba(0,0,0,.55), transparent), url(/img/${f.cover.value}.jpg)`; $('#bmTag').textContent = f.tagline.value || 'احجز موعدك في دقيقة'; $('#bmAbout').textContent = f.about.value || 'اختار الطبيب والوقت المناسب.'; };
  f.oninput = pv; f.onchange = (e) => { if (e.target.name === 'cover') $$('.cover-pick', f).forEach((l) => l.classList.toggle('on', $('input', l).checked)); pv(); }; pv();
  $('#faqAdd').onclick = () => $('#faq').insertAdjacentHTML('beforeend', '<div class="faq-row"><input data-q placeholder="السؤال"><textarea data-a rows="2" placeholder="الإجابة"></textarea><button type="button" class="btn sm ghost" data-del>' + ic('x') + '</button></div>');
  $('#faq').onclick = (e) => { if (e.target.closest('[data-del]')) e.target.closest('.faq-row').remove(); };
  f.onsubmit = async (e) => { e.preventDefault(); const booking = { cover: f.cover.value, tagline: f.tagline.value, about: f.about.value, instagram: f.instagram.value, maps: f.maps.value, showPrices: f.showPrices.checked, faq: $$('#faq .faq-row').map((r) => ({ q: $('[data-q]', r).value.trim(), a: $('[data-a]', r).value.trim() })) };
    try { await saveClinicPrefs({ booking }); toast('اتحفظت صفحة الحجز'); } catch (err) { fail(err); } };
};

/* ---------- patient page: tags, extra fields, ready messages ---------- */
const patientBeforeCustom = routes.patient;
routes.patient = async (view, id) => {
  await patientBeforeCustom(view, id);
  const p = state.curPatient; if (!p || String(p.id) !== String(id)) return;
  const [tags, fields] = await Promise.all([allTags(), api('/custom/fields').catch(() => [])]);
  const mine = JSON.parse(p.tags || '[]');
  const h1 = $('#view h1');
  if (h1) h1.parentElement.insertAdjacentHTML('beforeend', `<div class="row tagrow" style="gap:6px;margin-top:8px">${tags.filter((t) => mine.includes(t.id)).map((t) => tagChip(t)).join('')}<button class="chipbtn no-print" onclick="patientTagsForm(state.curPatient)">${ic('tag')}${mine.length ? 'تعديل' : 'علامة'}</button></div>`);
  const btns = [...$$('#view .row.no-print')].find((r) => r.querySelector('.btn'));
  if (btns) btns.insertAdjacentHTML('afterbegin', `<button class="btn" onclick="sendTemplate(state.curPatient)">${ic('wa')}رسالة جاهزة</button>`);
  const live = fields.filter((f) => f.active);
  const card = [...$$('#view .card h2')].find((h) => h.textContent.trim() === 'البيانات الشخصية');
  if (card && live.length) {
    const vals = JSON.parse(p.custom || '{}');
    card.closest('.card').insertAdjacentHTML('afterend', `<div class="card mb"><div class="card-h"><h2>بيانات إضافية</h2><button class="btn sm ghost no-print" onclick="customValuesForm()">${ic('edit')}</button></div><dl class="dl">${live.map((f) => `<dt>${esc(f.label)}</dt><dd>${fieldShow(f, vals[f.id])}</dd>`).join('')}</dl></div>`);
    state.cfieldsLive = live;
  }
};
window.customValuesForm = () => {
  const p = state.curPatient; const vals = JSON.parse(p.custom || '{}');
  modal(`<h2>بيانات إضافية</h2><form id="cvf"><div class="grid g2" style="gap:10px">${state.cfieldsLive.map((f) => `<div class="field"><label>${esc(f.label)}${f.required ? ' *' : ''}</label>${fieldInput(f, vals[f.id])}</div>`).join('')}</div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#cvf').onsubmit = async (e) => { e.preventDefault(); const values = {}; $$('[data-cf]', e.target).forEach((i) => (values[i.dataset.cf] = i.value)); try { await api(`/patients/${p.id}/custom`, { method: 'PUT', body: { values } }); closeModal(); toast('تم الحفظ'); route(); } catch (err) { fail(err); } };
};

/* patients list: filter by tag */
const patientsBeforeCustom = routes.patients;
routes.patients = async (view) => {
  await patientsBeforeCustom(view);
  const tags = await allTags(true);
  if (!tags.length) return;
  const bar = $('#q')?.closest('.row'); if (!bar) return;
  bar.insertAdjacentHTML('beforeend', `<div class="row tagfilter" style="gap:6px">${tags.map((t) => tagChip(t, `data-tf="${t.id}" role="button"`)).join('')}</div>`);
  const show = async (tid) => {
    $$('[data-tf]').forEach((x) => x.classList.toggle('on', +x.dataset.tf === tid));
    if (!tid) { $('#q').dispatchEvent(new Event('input')); return; }
    const list = await api(`/tags/${tid}/patients`);
    const t = tags.find((x) => x.id === tid);
    $('#pcount').innerHTML = `<span class="num">${list.length}</span> مريض عليهم علامة ${esc(t.name)}`;
    $('#plist').innerHTML = list.length ? `<div class="list" style="padding:4px 18px">${list.map((p) => `<a href="#/patient/${p.id}" style="color:inherit">${avatar(p.name, 'sm')}<div class="grow"><b>${esc(p.name)}</b><div class="xs muted">ملف <span class="num">${p.file_no}</span></div></div><span class="num small muted">${esc(p.phone || '')}</span></a>`).join('')}</div>` : emptyBox('ما فيش مرضى عليهم العلامة دي', 'tag');
  };
  $('.tagfilter').onclick = (e) => { const c = e.target.closest('[data-tf]'); if (!c) return; state.ptag = state.ptag === +c.dataset.tf ? null : +c.dataset.tf; show(state.ptag); };
  if (state.ptag) show(state.ptag);
};

/* ---------- visit screen: the specialty form ---------- */
const visitBeforeCustom = routes.visit;
routes.visit = async (view, id) => {
  await visitBeforeCustom(view, id);
  const v = state.curVisit; if (!v || String(v.id) !== String(id)) return;
  const [forms, saved] = await Promise.all([api('/custom/visit-forms'), api(`/visits/${id}/form`).catch(() => null)]);
  const all = [...forms.mine.filter((f) => f.active).map((f) => ({ ...f, id: String(f.id) })), ...forms.builtin];
  if (!all.length) return;
  const L = await lookups();
  const doc = L.users.find((u) => u.id === v.doctor_id) || {};
  const spec = (doc.specialty || '').trim();
  const dob = state.curPatient?.dob || state.curPatient?.birth_date;
  const age = dob ? (Date.now() - new Date(dob)) / 31557600000 : null;
  const fits = (f) => !(age != null && age >= 16 && /أطفال/.test(f.specialty || '')) && !(age != null && age < 12 && /نساء/.test(f.specialty || ''));
  const pick = saved?.template && all.find((f) => f.id === String(saved.template)) || (spec && all.find((f) => f.specialty && fits(f) && (spec.includes(f.specialty) || f.specialty.includes(spec)))) || null;
  const exam = [...$$('#vf .card h2')].find((h) => h.textContent.trim() === 'الكشف');
  if (!exam) return;
  const canEdit = can('doctor', 'admin');
  exam.closest('.card').insertAdjacentHTML('afterend', `<div class="card mb" id="sform"><div class="card-h"><h2>${ic('form')} نموذج التخصص</h2><select id="sfPick" style="width:200px;padding:5px 8px" ${canEdit ? '' : 'disabled'}><option value="">بدون نموذج</option>${all.map((f) => `<option value="${f.id}" ${pick && pick.id === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></div><div id="sfBody"></div></div>`);
  const draw = () => {
    const f = all.find((x) => x.id === $('#sfPick').value);
    const vals = saved && f && String(saved.template) === f.id ? saved.values : {};
    $('#sfBody').innerHTML = f ? `<div class="grid g3" style="gap:10px">${f.fields.map((x) => `<div class="field" style="margin:0"><label>${esc(x.label)}</label>${fieldInput(x, vals[x.key], 'data-sf')}</div>`).join('')}</div>` : '<div class="xs muted">اختار نموذج تخصصك عشان تسجل بيانات الكشف بشكل منظم.</div>';
  };
  $('#sfPick').onchange = draw; draw();
  if (!canEdit) $$('#sfBody [data-sf]').forEach((i) => (i.disabled = true));
  $('#vf').addEventListener('submit', async () => {
    const t = $('#sfPick').value; if (!t) return;
    const values = {}; $$('#sfBody [data-sf]').forEach((i) => (values[i.dataset.sf] = i.value));
    try { await api(`/visits/${id}/form`, { method: 'PUT', body: { template: t, values } }); } catch (e) { fail(e); }
  });
};
