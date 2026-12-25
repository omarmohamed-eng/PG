import * as C from './calc.js';
import { store, api, pin, local, ApiError } from './core.js';
import { ICONS, BRANDS } from './icons.js';
import * as N from './native.js';
import { newWidget, syncWidget, dropWidget } from './widget.js';
import { syncPush, dropPush, pushable, isIOS, installed } from './push.js';

const $ = (s, r = document) => r.querySelector(s);
const app = $('#app'), sheetRoot = $('#sheet-root');
let lang = localStorage.getItem('fk-lang') || 'ar', tab = 'home', monthOff = 0, ratesData = null, V = null, today = C.localISO(), meta = {}, hide = localStorage.getItem('fk-hide') === '1', calOpen = false;
const L = (ar, en) => (lang === 'ar' ? ar : en);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const nm = (s) => `<bdi>${esc(s)}</bdi>`;
const id = () => crypto.randomUUID();
const i = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 256 256" aria-hidden="true">${ICONS[n]}</svg>`;
const em = (c, s = 28) => `<img src="/emoji/${esc(c)}.webp" alt="" width="${s}" height="${s}" style="width:${s}px;height:${s}px">`;
const nf = (n, d) => n.toLocaleString('en-US', { maximumFractionDigits: d ?? (Math.abs(n) < 100 && n % 1 ? 2 : 0) });
const curName = (c) => ({ EGP: L('ج.م', 'EGP'), SAR: L('ر.س', 'SAR'), AED: L('د.إ', 'AED'), KWD: L('د.ك', 'KWD'), QAR: L('ر.ق', 'QAR'), USD: '$', EUR: '€', GBP: '£' })[c] || esc(c);
const m = (n, c = V.S.base, d) => (hide ? '••••' : `<span class="num">${nf(n, d)}</span> <i class="cu">${curName(c)}</i>`);
const mt = (n, c) => (hide ? '••••' : `${nf(n)} ${curName(c)}`); // نص عادي للتذكيرات
const loc = () => (lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');
const date = (s, o = { day: 'numeric', month: 'long' }) => new Intl.DateTimeFormat(loc(), { ...o, timeZone: 'UTC' }).format(new Date(`${s}T00:00:00Z`));
const when = (d) => {
  const n = C.diffDays(today, d);
  if (n < 0) return L(`فات ميعاده من ${n === -1 ? 'يوم' : n === -2 ? 'يومين' : `${-n} ${-n <= 10 ? 'أيام' : 'يوم'}`}`, `${-n} day${n === -1 ? '' : 's'} late`);
  if (n === 0) return L('النهارده', 'Today'); if (n === 1) return L('بكرة', 'Tomorrow');
  if (n > 60) return date(d, { day: 'numeric', month: 'short', year: 'numeric' });
  return L(n === 2 ? 'بعد يومين' : `بعد ${n} ${n <= 10 ? 'أيام' : 'يوم'}`, `In ${n} days`);
};
const CAT = { food: ['1f354', 'أكل برّه', 'Eating out'], grocery: ['1f6d2', 'بقالة وسوبرماركت', 'Groceries'], transport: ['1f695', 'مواصلات', 'Transport'], home: ['1f3e0', 'البيت والفواتير', 'Home & bills'], sub: ['1f4c5', 'اشتراكات', 'Subscriptions'], phone: ['1f4f1', 'موبايل ونت', 'Phone'], shopping: ['1f6cd-fe0f', 'شوبنج', 'Shopping'], health: ['1f48a', 'صحة وعلاج', 'Health'], fun: ['1f3ae', 'خروج وترفيه', 'Fun'], gym: ['1f4aa', 'رياضة', 'Fitness'], travel: ['2708-fe0f', 'سفر', 'Travel'], edu: ['1f393', 'تعليم', 'Education'], gift: ['1f381', 'هدايا وصدقة', 'Gifts & charity'], debt: ['1f4b3', 'أقساط وجمعيات', 'Installments'], other: ['2728', 'حاجات تانية', 'Other'] };
const cat = (c) => { const x = CAT[c] || CAT.other; return { e: x[0], n: L(x[1], x[2]) }; };
const KIND = { sub: ['1f4c5', 'اشتراك', 'Subscription'], bill: ['1f9fe', 'فاتورة أو إيجار', 'Bill or rent'], inst: ['1f4b3', 'قسط', 'Installment'], jam: ['1f91d', 'جمعية', 'Savings circle'], doc: ['1faaa', 'ورق رسمي', 'Document'] };
const kind = (k) => { const x = KIND[k] || KIND.sub; return { e: x[0], n: L(x[1], x[2]) }; };
const CYC = { 'week:1': ['كل أسبوع', 'Weekly'], 'month:1': ['كل شهر', 'Monthly'], 'month:3': ['كل 3 شهور', 'Every 3 months'], 'month:6': ['كل 6 شهور', 'Every 6 months'], 'year:1': ['كل سنة', 'Yearly'], 'year:3': ['كل 3 سنين', 'Every 3 years'], 'once:0': ['مرة واحدة', 'Once'] };
const curWord = () => { const c = V.S.base, w = { EGP: ['جنيه', 'pounds'], SAR: ['ريال', 'riyals'] }[c]; return w ? L(...w) : c; };
const CURS = ['EGP', 'SAR', 'USD', 'EUR', 'AED', 'KWD', 'QAR', 'GBP'];
const PICS = { beach: ['مصيف', 'Beach'], japan: ['سفر', 'Travel'], car: ['عربية', 'Car'], bike: ['موتوسيكل', 'Bike'], house: ['بيت', 'Home'], wedding: ['جواز', 'Wedding'], umrah: ['عمرة', 'Umrah'], laptop: ['لابتوب', 'Laptop'], phone: ['موبايل', 'Phone'], money: ['تحويشة', 'Savings'], gold: ['دهب', 'Gold'] };
const pic = (g) => (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(g.img || '') ? g.img : `/img/${PICS[g.img] ? g.img : 'money'}.jpg`);
const EMO = '1f3e0 1f4a1 1f6b0 1f525 1f310 1f4f1 1f4aa 1f697 1f3e5 1f48a 1f393 1f476 1f436 1f9f9 1faaa 1f6c2 1f4c4 1f4b3 1f91d 1f6e1-fe0f 1f3ae 1f3ac 1f4bb 1f381 1f9fe 1f4c5'.split(' ');
const ic = (r, s = 30) => {
  const [t, k] = String(r.ic || '').split(':');
  if (t === 'b' && BRANDS[k]) { const b = BRANDS[k]; const dark = /^#0{6}$/.test(b.c); const bright = parseInt(b.c.slice(1, 3), 16) * 0.3 + parseInt(b.c.slice(3, 5), 16) * 0.59 + parseInt(b.c.slice(5, 7), 16) * 0.11 > 190; return `<span class="br" style="background:${k === 'netflix' ? '#141414' : dark ? '#26262c' : b.c};color:${k === 'netflix' ? '#E50914' : bright ? '#111' : '#fff'}">${b.p ? `<svg viewBox="0 0 24 24" fill="currentColor"><path d="${b.p}"/></svg>` : b.l}</span>`; }
  return em(EMO.includes(k) ? k : kind(r.kind).e, s);
};
const row = (icon, t, s, v, act = '') => `<${act ? `button data-act="${act}"` : 'div'} class="row"><span class="ibx">${icon}</span><span class="g"><b>${t}</b><small>${s}</small></span><span class="v">${v}</span>${/^(inc|exp|gold|cash|debt):/.test(act) ? i('pencil-simple', 'ed') : ''}</${act ? 'button' : 'div'}>`;
const sec = (t, a = '', label = '') => `<div class="sec"><h3>${t}</h3>${a ? `<button data-act="${a}">${label}</button>` : ''}</div>`;
const ring = (p, s, w, col, inn) => { const r = (s - w) / 2, c = 2 * Math.PI * r; return `<div class="ring" style="width:${s}px;height:${s}px"><svg width="${s}" height="${s}" aria-hidden="true"><defs><linearGradient id="gg"><stop stop-color="#7CF5D0"/><stop offset="1" stop-color="#A78BFA"/></linearGradient></defs><circle cx="${s / 2}" cy="${s / 2}" r="${r}" fill="none" stroke="#ffffff14" stroke-width="${w}"/>${p > 0.004 ? `<circle class="arc" cx="${s / 2}" cy="${s / 2}" r="${r}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${c * Math.min(p, 1)} ${c}"/>` : ''}</svg><div class="in">${inn}</div></div>`; };
const empty = (e, t, p, act, label) => `<div class="glass empty">${em(e, 72).replace('<img', '<img class="c"').replace('style="', 'style="margin:0 auto 8px;display:block;')}<h3>${t}</h3><p>${p}</p>${act ? `<button class="btn" data-act="${act}">${label}</button>` : ''}</div>`;
const pc = (x) => `${Math.floor(x * 100)}%`;

// ================= الشاشات =================
const upcoming = () => V.active;
const statusNote = () => ({ offline: L('مفيش نت. كل حاجة بتتحفظ على الجهاز، وهتترفع لما النت يرجع.', 'You are offline. Changes are saved here and will sync later.'), error: L('السيرفر مش بيرد دلوقتي. بياناتك محفوظة على الجهاز.', 'The server is not responding. Your data is saved on this device.'), disk: L('مقدرتش أحفظ على الجهاز. فضّي مساحة وسيب التطبيق مفتوح لحد ما يترفع.', 'Could not save on this device. Free some space and keep the app open.') })[store.status];
const banner = () => {
  const s = statusNote(); const out = [];
  if (s) out.push(`<div class="note w flex wide">${i('cloud-slash')}<span>${s}</span></div>`);
  if (V.missing.length) out.push(`<div class="note w wide">${L('مفيش سعر صرف دلوقتي لـ', 'No exchange rate right now for ')}${V.missing.map(esc).join('، ')}${L('، فمبالغها مش داخلة في الأرقام دي.', ', so those amounts are left out.')}</div>`);
  return out.join('');
};

function home() {
  const n = V.now, over = V.remaining < 0, used = n.income ? (n.income - V.remaining) / n.income : 0, name = V.S.name || '';
  const near = upcoming().slice(0, 3), g = V.goals.find((x) => x.main && x.status !== 'done') || V.goals.find((x) => x.status !== 'done');
  const last = [...V.exps].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : b.c - a.c)).slice(0, 4);
  const alerts = Object.entries(V.S.budgets).filter(([c, b]) => b > 0 && (n.cats[c] || 0) >= b * 0.8);
  const urgent = V.active.some((r) => C.diffDays(today, r.next) <= 1);
  return `<div class="top wide"><button class="av" data-act="go:me" aria-label="${L('حسابي', 'Account')}">${esc([...name][0] || '؟')}</button><div class="g"><small>${date(today, { weekday: 'long', day: 'numeric', month: 'long' })}</small><b>${L('أهلا', 'Hi')} ${esc(name)}</b></div>
  <button class="ib" data-act="hide" aria-label="${L('إخفاء أو إظهار المبالغ', 'Hide or show amounts')}">${i(hide ? 'eye-slash' : 'eye')}</button><button class="ib" data-act="go:ren" aria-label="${L('التجديدات', 'Renewals')}">${i('bell')}${urgent ? '<u></u>' : ''}</button></div>${banner()}
  <div class="blk">${n.income ? `${ring(used, 236, 20, over ? '#FF7A90' : 'url(#gg)', `<small>${over ? L('زيادة عن دخلك', 'Over your income') : L('فاضل معاك', 'Left to spend')}</small><h2>${hide ? '••••' : nf(Math.abs(V.remaining), 0)}</h2><small>${curName(V.S.base)} ${L('من', 'of')} ${hide ? '••••' : nf(n.income, 0)}</small>`)}
    <div class="chips"><span class="chip">${em('1f525', 20)} ${m(V.perDay, V.S.base, 0)} ${L('في اليوم', 'a day')}</span><span class="chip">${em('1f3af', 20)} ${L('حوشت', 'Saved')} ${m(n.saved, V.S.base, 0)}</span></div>
    ${V.reserved ? `<small style="text-align:center">${L('بعد ما حجزت', 'After setting aside')} ${m(V.reserved, V.S.base, 0)} ${L('لحاجات هتتدفع قبل', 'for payments due by')} ${date(n.to)}</small>` : ''}` : empty('1f4b0', L('حط دخلك الشهري', 'Add your monthly income'), L('عشان أقولك فاضل معاك كام، وتقدر تصرف كام في اليوم.', 'So I can tell you what is left and what you can spend a day.'), 'newinc:sal', L('ضيف المرتب', 'Add income'))}
    ${n.income ? `<div class="two"><button class="btn gh sm" data-act="inc">${i('pencil-simple')} ${L('عدّل دخلك', 'Edit income')}</button><button class="btn gh sm" data-act="newinc:bonus">${i('plus')} ${L('بونص أو دخل', 'Bonus or income')}</button></div>` : ''}
    <button class="glass mic" data-act="talk"><span class="mi">${i('microphone.f')}</span><span class="g"><b>${L('اتكلم أو اكتب وأنا أسجّل', 'Say it or type it')}</b><small style="display:block">«${L(`دفعت 350 ${curWord()} أوبر`, `Paid 350 ${curWord()} Uber`)}»</small></span></button></div>
  <div class="blk">${alerts.map(([c, b]) => { const s = n.cats[c] || 0; return `<button class="note ${s > b ? 'w' : ''} flex" data-act="go:rep">${em(cat(c).e, 26)}<span>${s > b ? L(`عديت حد ${cat(c).n} بـ`, `Over your ${cat(c).n} limit by `) : L(`قربت من حد ${cat(c).n}، فاضل`, `Close to your ${cat(c).n} limit, left: `)} ${m(Math.abs(b - s))}</span></button>`; }).join('')}
    ${sec(L('قرّب ميعادها', 'Coming up'), 'go:ren', L('عرض الكل', 'See all'))}
    ${near.length ? `<div class="hs">${near.map((r) => `<button class="glass tile ${C.diffDays(today, r.next) <= 1 ? 'hot' : ''}" data-act="ren:${r.id}">${ic(r, 32)}<b>${nm(r.name)}</b><small>${when(r.next)}</small><strong>${r.amt ? m(r.amt, r.cur) : kind(r.kind).n}</strong></button>`).join('')}</div>` : empty('1f514', L('مفيش تجديدات لسه', 'No renewals yet'), L('ضيف أول اشتراك أو إيجار، وأنا أفكرك قبلها.', 'Add a subscription or your rent and I will remind you.'), 'newren', L('إضافة تجديد', 'Add renewal'))}
    ${g ? `${sec(L('التارجت بتاعك', 'Your target'), 'go:money', L('كل الأهداف', 'All goals'))}${target(g)}` : `<button class="glass mic" data-act="newgoal"><span class="ibx">${em('1f3af', 30)}</span><span class="g"><b>${L('عايز توصل لكام؟', 'What do you want to reach?')}</b><small style="display:block">${L('حط الرقم وأنا أحسبلك الخطة من مرتبك', 'Set a number and I will plan it from your income')}</small></span></button>`}
    ${last.length ? `${sec(L('آخر المصروفات', 'Latest spending'), 'go:rep', L('التقرير', 'Report'))}<div class="glass">${last.map(expRow).join('')}</div>` : ''}</div>`;
}
const expRow = (e) => { const c = cat(e.cat); return row(em(c.e, 28), nm(e.note || c.n), `${e.note ? `${c.n}، ` : ''}${when2(e.d)}`, m(e.amt, e.cur), `exp:${e.id}`); };
const when2 = (d) => { const n = C.diffDays(d, today); return n === 0 ? L('النهارده', 'Today') : n === 1 ? L('امبارح', 'Yesterday') : date(d); };
const planLine = (g) => ({
  done: () => L('وصلت! مبروك', 'You made it!'),
  late: () => L('الميعاد فات، عدّل التاريخ عشان أحسبها تاني', 'The date has passed. Change it to plan again'),
  stuck: () => V.salary ? L('مصروفاتك واخدة دخلك كله، مفيش فايض تحوش منه', 'Your spending takes all your income') : L('حط مرتبك عشان أقولك هتوصل إمتى', 'Add your income to see when you get there'),
  open: () => g.eta ? L(`لو حوشت كل اللي بيفيض هتوصل ${date(g.eta, { month: 'long', year: 'numeric' })}`, `Saving everything left over, you get there in ${date(g.eta, { month: 'long', year: 'numeric' })}`) : L('محتاج سنين كتير بالفايض الحالي', 'This takes many years at your current surplus'),
  ok: () => L(`محتاج ${mt(Math.ceil(g.need), g.cur)} في الشهر، ومقدور عليها`, `Needs ${mt(Math.ceil(g.need), g.cur)} a month, and you can do it`),
  short: () => L(`محتاج ${mt(Math.ceil(g.need), g.cur)} في الشهر، ناقصك منهم ${mt(Math.ceil(g.gap), g.cur)}`, `Needs ${mt(Math.ceil(g.need), g.cur)} a month, you are ${mt(Math.ceil(g.gap), g.cur)} short`),
})[g.status]();
const target = (g) => `<button class="tgt" data-act="goal:${g.id}" style="background-image:linear-gradient(0deg,#0C0C14f5,#0C0C1477),url('${pic(g)}')"><span class="hd"><b style="font-size:18px">${nm(g.name)}</b><b>${pc(g.pct)}</b></span><h2 style="font-size:27px;margin-top:20px">${m(g.saved, g.cur, 0)}</h2><small>${L('من', 'of')} ${m(g.target, g.cur, 0)}</small><div class="bar m"><i style="width:${g.pct * 100}%"></i></div><small>${planLine(g)}</small></button>`;

function calendarGrid() {
  const start = today, days = Array.from({ length: 35 }, (_, k) => C.addDays(start, k)), map = {};
  for (const r of V.active) for (const d of C.occurrences(r, days[0], days[34])) (map[d] ||= []).push(r);
  return `<div class="cal">${days.slice(0, 7).map((d) => `<em>${date(d, { weekday: lang === 'ar' ? 'narrow' : 'short' })}</em>`).join('')}${days.map((d) => `<button class="d ${d === today ? 'td' : ''}" data-act="day:${d}" ${map[d] ? '' : 'disabled'} aria-label="${date(d)}"><span>${C.dayOf(d)}</span>${map[d] ? ic(map[d][0], 22) : ''}${map[d]?.length > 1 ? `<i>+${map[d].length - 1}</i>` : ''}</button>`).join('')}</div>`;
}
function renewals() {
  const paused = V.rens.filter((r) => r.paused && !r.done), done = V.rens.filter((r) => r.done);
  const useless = V.subs.filter((r) => r.use === 'no');
  return `<div class="hd wide"><h1>${L('التجديدات', 'Renewals')}</h1><div class="flex">${V.active.length ? `<button class="ib" data-act="cal" aria-label="${L('تقويم', 'Calendar')}">${i(calOpen ? 'list' : 'calendar-blank')}</button>` : ''}<button class="chip on" data-act="newren">${i('plus')} ${L('إضافة', 'Add')}</button></div></div>${banner()}
  <div class="blk">${V.subs.length ? `<div class="big"><small>${L('اشتراكاتك بتكلفك في الشهر', 'Your subscriptions cost a month')}</small><h2>${m(V.subsMonthly, V.S.base, 0)}</h2><small>${L('يعني', 'That is')} ${m(V.subsMonthly * 12, V.S.base, 0)} ${L('في السنة', 'a year')}</small><div class="lg">${V.subs.slice(0, 8).map((r) => ic(r, 36)).join('')}</div></div>` : ''}
  ${useless.length ? `<div class="note">${L(`قلت إنك مش بتستخدم ${useless.map((r) => esc(r.name)).join(' و')}. لو لغيتها هتوفر`, `You said you do not use ${useless.map((r) => esc(r.name)).join(', ')}. Cancelling saves`)} <b>${m(useless.reduce((a, r) => a + V.toBase(C.monthly(r.amt, r.cyc), r.cur), 0) * 12, V.S.base, 0)}</b> ${L('في السنة.', 'a year.')}</div>` : ''}
  ${calOpen && V.active.length ? calendarGrid() : ''}
  ${V.active.length ? `<button class="btn gh sm" data-act="ics">${i('calendar-blank')} ${L('ضيف التذكيرات لتقويم موبايلك', 'Add reminders to your phone calendar')}</button>` : ''}</div>
  <div class="blk">${V.active.length ? `<div class="tl">${V.active.map((r) => { const hot = C.diffDays(today, r.next) <= 1; return `<div class="ti ${hot ? 'hot' : ''}"><div class="glass ${hot ? 'hot' : ''}">${row(ic(r), nm(r.name), when(r.next) + (r.trial ? ` · ${L('تجربة مجانية', 'free trial')}` : '') + (r.left ? ` · ${L('فاضل', 'left')} ${r.left}` : '') + (r.kill ? ` · ${L('ناوي تلغيه', 'to cancel')}` : ''), r.amt ? m(r.amt, r.cur) : kind(r.kind).n, `ren:${r.id}`)}</div></div>`; }).join('')}</div>` : empty('1f514', L('إيه أول حاجة أفكرك بيها؟', 'What should I remind you about?'), L('اشتراك، إيجار، قسط، جمعية، أو رخصة وجواز سفر.', 'A subscription, rent, an installment, or a passport.'), 'newren', L('إضافة تجديد', 'Add renewal'))}
  ${paused.length ? `${sec(L('متوقفة', 'Paused'))}<div class="glass">${paused.map((r) => row(ic(r), nm(r.name), L('مش محسوبة', 'Not counted'), r.amt ? m(r.amt, r.cur) : '', `ren:${r.id}`)).join('')}</div>` : ''}
  ${done.length ? `${sec(L('خلصت', 'Finished'))}<div class="glass">${done.map((r) => row(ic(r), nm(r.name), L('خلصت', 'Finished'), '', `ren:${r.id}`)).join('')}</div>` : ''}</div>`;
}

function goldChart() {
  const h = ratesData?.hist; if (!h || h.length < 5) return '';
  const p = h.map(([d, c]) => [d, C.gramPrice(21, c, V.S.base, ratesData.fx?.rates, 1)]).filter((x) => x[1]); if (p.length < 5) return '';
  const lo = Math.min(...p.map((x) => x[1])), hi = Math.max(...p.map((x) => x[1])), X = (k) => k / (p.length - 1) * 320, Y = (v) => 64 - (v - lo) / (hi - lo || 1) * 54;
  const d = p.map((x, k) => `${k ? 'L' : 'M'}${X(k).toFixed(1)} ${Y(x[1]).toFixed(1)}`).join('');
  return `<div class="hd" style="padding-top:6px"><small>${L('جرام عيار 21 عالميا', '21k gram, world price')}</small><small>${L(`آخر ${C.diffDays(p[0][0], p.at(-1)[0])} يوم`, `last ${C.diffDays(p[0][0], p.at(-1)[0])} days`)}</small></div><div class="chart" dir="ltr" data-pts="${esc(JSON.stringify(p.map((x) => [x[0], Math.round(x[1])])))}"><svg viewBox="0 0 320 70" preserveAspectRatio="none" height="74" role="img" aria-label="${L('سعر الجرام من', 'Gram price from')} ${nf(p[0][1], 0)} ${L('إلى', 'to')} ${nf(p.at(-1)[1], 0)}"><path d="${d}L320 70H0Z" fill="#F5C45120"/><path d="${d}" fill="none" stroke="#F5C451" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg><div class="tip"></div></div>`;
}
function money() {
  const g21 = C.gramPrice(21, ratesData?.gold?.usdOz, V.S.base, ratesData?.fx?.rates, V.S.adj), z = C.zakat(V, ratesData);
  const kar = [24, 21, 18].map((k) => [k, C.gramPrice(k, ratesData?.gold?.usdOz, V.S.base, ratesData?.fx?.rates, V.S.adj)]);
  return `<div class="hd wide"><h1>${L('فلوسي', 'My money')}</h1><button class="chip" data-act="hide">${i(hide ? 'eye-slash' : 'eye')} ${hide ? L('إظهار', 'Show') : L('إخفاء', 'Hide')}</button></div>${banner()}
  <div class="blk"><div class="big"><small>${L('كل اللي معاك', 'Everything you have')}</small><h2>${m(V.net, V.S.base, 0)}</h2><small>${L('دهب وعملات وتحويش', 'Gold, cash and savings')}${V.debts.some((d) => d.left) ? L('، بعد الديون', ', after debts') : ''}</small></div>
  ${V.gold.length ? `<div class="gimg"><small>${L('دهبك النهارده', 'Your gold today')}</small><h2>${g21 ? m(V.goldValue, V.S.base, 0) : L('السعر مش متاح', 'No price yet')}</h2>${V.goldCost && g21 ? `<span class="${V.goldProfit >= 0 ? 'up' : 'down'}">${i(V.goldProfit >= 0 ? 'trend-up' : 'trend-down')} ${V.goldProfit >= 0 ? L('كسبان', 'Up') : L('خسران', 'Down')} ${m(Math.abs(V.goldProfit), V.S.base, 0)} <span class="num">(${nf(Math.abs(V.goldProfit / V.goldCost * 100), 1)}%)</span></span>` : ''}</div>` : ''}
  <div class="glass">${goldChart()}${g21 ? `<div class="kar">${kar.map(([k, p]) => `<div><small>${L('عيار', '')} ${k}${L('', 'k')}</small><b class="num">${nf(p, 0)}</b></div>`).join('')}</div>` : `<p class="mut" style="padding:10px 0">${L('سعر الدهب لسه ماوصلش، هجرب تاني لوحدي.', 'The gold price has not arrived yet. I will retry.')}</p>`}
  ${V.gold.map((g) => row(em('1fa99', 30), `<span class="num">${nf(g.g, 2)}</span> ${L('جرام عيار', 'g,')} ${g.k}${L('', 'k')}`, g.name ? esc(g.name) : g.d ? `${L('شراء', 'Bought')} ${date(g.d, { month: 'short', year: 'numeric' })}` : '', g.value !== null ? m(g.value, V.S.base, 0) : '', `gold:${g.id}`)).join('')}
  <div class="btns" style="padding:8px 0"><button class="btn gh sm" data-act="newgold">${L('ضيف دهب', 'Add gold')}</button>${V.gold.length && g21 ? `<button class="btn gh sm" data-act="sell">${L('لو بعت؟', 'If I sell?')}</button>` : ''}<button class="btn gh sm" data-act="shop">${L('سعر المحل', 'Shop price')}</button></div></div></div>
  <div class="blk">${sec(L('أهداف وتارجت', 'Goals and targets'), 'newgoal', L('إضافة', 'Add'))}${V.goals.length ? `<div class="gls">${V.goals.map((g) => `<button class="glass goal" data-act="goal:${g.id}"><div class="im" style="background-image:url('${pic(g)}')"><span>${pc(g.pct)}</span></div><b>${nm(g.name)}</b><div class="bar m"><i style="width:${g.pct * 100}%"></i></div><small>${g.status === 'done' ? L('وصلت!', 'Done!') : `${L('فاضل', 'Left')} ${m(g.left, g.cur, 0)}`}</small></button>`).join('')}</div>` : empty('1f3af', L('عايز توصل لكام؟', 'What do you want to reach?'), L('عربية، سفرية، أو رقم معين في حسابك.', 'A car, a trip, or a number in the bank.'), 'newgoal', L('حط تارجت', 'Set a target'))}
  ${sec(L('كاش وعملات وحسابات', 'Cash and accounts'), 'newcash', L('إضافة', 'Add'))}${V.cash.length ? `<div class="glass">${V.cash.map((c) => row(`<b style="font-size:16px">${curName(c.cur)}</b>`, nm(c.name || c.cur), c.cur === V.S.base ? c.cur : m(c.amt, c.cur), m(c.base, V.S.base, 0), `cash:${c.id}`)).join('')}</div>` : `<p class="mut">${L('ضيف رصيدك أو أي دولارات وريالات معاك.', 'Add your balance or any foreign cash.')}</p>`}
  ${sec(L('ليك وعليك', 'Owed to and by you'), 'newdebt', L('إضافة', 'Add'))}${V.debts.length ? `<div class="glass">${V.debts.map((d) => row(em(d.dir === 'them' ? '1f91d' : '1f4b8', 28), nm(d.who), `${d.dir === 'them' ? L('ليك عنده', 'Owes you') : L('عليك له', 'You owe')}${d.left && d.due ? `، ${when(d.due)}` : ''}`, d.left ? m(d.left, d.cur) : L('اتسدد', 'Settled'), `debt:${d.id}`)).join('')}</div>` : `<p class="mut">${L('سلفت حد أو استلفت؟ سجلها هنا.', 'Lent or borrowed? Keep it here.')}</p>`}
  ${z ? `<button class="glass mic" data-act="zakat"><span class="ibx">${em('1f54c', 28)}</span><span class="g"><b>${L('حاسبة الزكاة', 'Zakat calculator')}</b><small style="display:block">${L('على دهبك وفلوسك بسعر النهارده', 'On your gold and money at today’s price')}</small></span></button>` : ''}
  <small>${L('الدهب:', 'Gold:')} <a href="https://xaus.com" target="_blank" rel="noopener">xaus.com</a>${ratesData?.gold ? ` (${stamp(ratesData.gold.at)})` : ''}<br><a href="https://www.exchangerate-api.com" target="_blank" rel="noopener">Rates By Exchange Rate API</a>${ratesData?.fx ? ` (${stamp(ratesData.fx.at)})` : ''}</small></div>`;
}
const stamp = (s) => { const d = new Date(s); return Number.isNaN(+d) ? '' : new Intl.DateTimeFormat(loc(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(d); };

function report() {
  const at = (k) => V.month(C.period(C.addMonths(V.now.from, -k), V.S.start)), P = at(monthOff), prev = at(monthOff + 1);
  const months = [5, 4, 3, 2, 1, 0].map((k) => ({ k, ...at(k) })), top = Math.max(1, ...months.flatMap((x) => [x.income, x.spent]));
  const cats = Object.entries(P.cats).sort((a, b) => b[1] - a[1]), max = cats[0]?.[1] || 1;
  const name = (p) => date(V.S.start > 15 ? p.to : p.from, { month: 'long' });
  const d = prev.spent && monthOff ? (P.spent - prev.spent) / prev.spent : null;
  return `<div class="hd wide"><h1>${L('التقرير', 'Report')}</h1><div class="flex" style="gap:6px"><button class="ib" data-act="mon:1" aria-label="${L('الشهر اللي قبله', 'Previous month')}">${i('caret-left', 'flip')}</button><b style="min-width:74px;text-align:center">${name(P)}</b><button class="ib" data-act="mon:-1" ${monthOff ? '' : 'disabled style="opacity:.35"'} aria-label="${L('الشهر اللي بعده', 'Next month')}">${i('caret-right', 'flip')}</button></div></div>${banner()}
  <div class="blk"><div class="hs"><div class="glass pad"><small>${L('الدخل', 'Income')}</small><b style="display:block">${m(P.income, V.S.base, 0)}</b></div><div class="glass pad"><small>${L('اتصرف', 'Spent')}</small><b style="display:block">${m(P.spent, V.S.base, 0)}</b></div><div class="glass pad"><small>${L('ادخار', 'Saved')}</small><b style="display:block">${m(P.saved, V.S.base, 0)}</b></div></div>
  ${d !== null ? `<div class="note">${d > 0 ? L(`صرفت ${nf(d * 100, 0)}% أكتر من الشهر اللي قبله.`, `You spent ${nf(d * 100, 0)}% more than the month before.`) : L(`صرفت ${nf(-d * 100, 0)}% أقل من الشهر اللي قبله.`, `You spent ${nf(-d * 100, 0)}% less than the month before.`)}</div>` : ''}
  <div class="glass pad"><div class="hd"><h3>${L('آخر 6 شهور', 'Last 6 months')}</h3><div class="leg"><span><i class="k2"></i>${L('دخل', 'Income')}</span><span><i class="k1"></i>${L('صرف', 'Spent')}</span></div></div><div class="cols" style="margin-top:12px">${months.map((x) => `<button class="col ${x.k === monthOff ? 'on' : ''}" data-act="monset:${x.k}" title="${hide ? '' : `${nf(x.income, 0)} / ${nf(x.spent, 0)}`}" aria-label="${name(x)}: ${L('دخل', 'income')} ${hide ? '' : nf(x.income, 0)}، ${L('صرف', 'spent')} ${hide ? '' : nf(x.spent, 0)}"><div><i class="k2" style="${x.income ? '' : 'min-height:0;'}height:${x.income / top * 100}%"></i><i class="k1" style="${x.spent ? '' : 'min-height:0;'}height:${x.spent / top * 100}%"></i></div><span>${date(V.S.start > 15 ? x.to : x.from, { month: 'short' })}</span></button>`).join('')}</div></div>
  ${sec(L('إنجازاتك', 'Your badges'))}<div class="badges">${badges().map(([e, t, on]) => `<div class="${on ? '' : 'off'}">${em(e, 42)}${t}</div>`).join('')}</div></div>
  <div class="blk">${sec(L('راحت فين؟', 'Where did it go?'), 'budgets', L('حدود الصرف', 'Limits'))}${cats.length ? `<div class="glass pad stack">${cats.map(([c, v]) => { const b = V.S.budgets[c], w = b ? v / b : v / max; return `<div class="flex">${em(cat(c).e, 28)}<div class="g"><div class="hd"><b style="font-weight:600">${cat(c).n}</b><b>${m(v, V.S.base, 0)}</b></div><div class="bar ${b && v > b ? 'over' : ''}"><i style="width:${Math.min(100, w * 100)}%"></i></div>${b ? `<small>${v > b ? L('عديت الحد', 'Over the limit') : L('من حد', 'of limit')} ${m(b, V.S.base, 0)}</small>` : ''}</div></div>`; }).join('')}</div>` : empty('1f331', L('مفيش مصروفات في الشهر ده', 'No spending this month'), '', 'talk', L('سجّل أول مصروف', 'Add an expense'))}
  ${P.list.length ? `${sec(L('كل المصروفات', 'All spending'))}<div class="glass">${[...P.list].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : b.c - a.c)).map(expRow).join('')}</div>` : ''}</div>`;
}
function streak() { const s = new Set(V.exps.map((e) => C.localISO(new Date(e.c)))); let d = s.has(today) ? today : C.addDays(today, -1), n = 0; while (s.has(d)) { n++; d = C.addDays(d, -1); } return n; }
function badges() {
  const s = streak(), last = V.month(C.period(C.addMonths(V.now.from, -1), V.S.start));
  return [['1f331', L('أول خطوة', 'First step'), V.exps.length > 0], ['1f525', L(`7 أيام ورا بعض (${Math.min(s, 7)}/7)`, `7-day streak (${Math.min(s, 7)}/7)`), s >= 7], ['1f514', L('فاكر 5 تجديدات', '5 renewals tracked'), V.rens.length >= 5], ['1f437', L('بدأت تحوش', 'Started saving'), V.pots > 0], ['1f48e', L('معاك دهب', 'Gold owner'), V.gold.length > 0], ['1f947', L('شهر تحت الدخل', 'Month under income'), last.income > 0 && last.list.length > 0 && last.spent <= last.income], ['1f680', L('نص الطريق لهدف', 'Halfway to a goal'), V.goals.some((g) => g.pct >= 0.5)], ['1f3c6', L('حققت هدف', 'Goal reached'), V.goals.some((g) => g.status === 'done')]];
}

function me() {
  const item = (icon, t, s, act, e = '') => `<button class="row" data-act="${act}"><span class="ibx">${i(icon)}</span><span class="g"><b>${t}</b><small>${s}</small></span>${e || i('caret-right', 'flip')}</button>`;
  return `<div class="hd wide"><h1>${L('حسابي', 'Account')}</h1></div>${banner()}
  <div class="blk"><div class="glass flex pad"><span class="av">${esc([...(V.S.name || '؟')][0])}</span><div class="g"><b>${esc(V.S.name)}</b><small style="display:block"><bdi>${esc(store.email)}</bdi></small></div><button class="chip" data-act="profile">${L('تعديل', 'Edit')}</button></div>
  ${sec(L('دخلك', 'Your income'), 'inc', L('تعديل وإضافة', 'Edit and add'))}<div class="glass">${V.incs.length ? V.incs.filter((x) => !(x.monthly ? x.end && x.end < V.now.from : x.d < V.now.from)).sort((a, b) => !!b.monthly - !!a.monthly || (a.d < b.d ? 1 : -1)).slice(0, 8).map(incRow).join('') : `<p class="mut pad">${L('لسه ماضفتش مرتبك.', 'No income yet.')}</p>`}</div>
  ${sec(L('التقارير', 'Reports'))}<div class="glass">${item('chart-donut', L('التقرير والإنجازات', 'Report and badges'), L('راحت فين فلوسك كل شهر', 'Where your money goes'), 'go:rep')}${item('sliders-horizontal', L('حدود الصرف', 'Spending limits'), L('حد لكل نوع مصروف', 'A limit per category'), 'budgets')}</div></div>
  <div class="blk">${sec(L('الإعدادات', 'Settings'))}<div class="glass">${item('bell', L('التذكيرات', 'Reminders'), L('الساعة كام أفكرك، والتقويم', 'What time, and your calendar'), 'rem')}${item('device-mobile', L('ويدجت', 'Widget'), L('التجديدات والفاضل على شاشة موبايلك', 'Renewals and what is left, on your phone'), 'widget')}${item('currency-circle-dollar', L('العملة وبداية الشهر', 'Currency and month start'), `${V.S.base}، ${L('يوم', 'day')} ${V.S.start}`, 'money')}${item('translate', L('اللغة', 'Language'), 'العربية / English', 'lang')}</div>
  ${sec(L('الخصوصية والأمان', 'Privacy and security'))}<div class="note flex">${i('shield-check')}<span>${L('بياناتك متشفرة على جهازك، والسيرفر مايقدرش يقراها.', 'Your data is encrypted on your device. The server cannot read it.')}</span></div><div class="glass">${item('lock-simple.f', L('قفل التطبيق برقم سري', 'App lock'), L('4 أرقام عند الفتح', 'A 4-digit PIN'), 'pin')}${item('key', L('تغيير الباسورد وكود الاسترجاع', 'Change password and recovery code'), L('هيطلعلك كود جديد', 'You get a new code'), 'pass')}${item('file-csv', L('تنزيل بياناتك', 'Download your data'), L('ملف Excel أو نسخة كاملة', 'Spreadsheet or full copy'), 'export')}${item('trash', L('مسح الحساب', 'Delete account'), L('بيمسح كل حاجة نهائي', 'Removes everything for good'), 'destroy')}</div>
  ${isIOS && !N.native && !installed() ? `<button class="btn gh" data-act="install">${i('device-mobile')} ${L('ضيفه لشاشة الآيفون', 'Add to your iPhone')}</button>` : ''}${meta.apk && !N.native && !isIOS ? `<a class="btn gh" href="/download/fakkarni.apk" download>${i('device-mobile')} ${L('نزّل تطبيق أندرويد', 'Get the Android app')}</a>` : ''}<button class="btn gh" data-act="logout">${i('sign-out')} ${L('خروج', 'Sign out')}</button></div>`;
}

const TABS = [['home', 'house', 'الرئيسية', 'Home'], ['ren', 'bell-ringing', 'التجديدات', 'Renewals'], ['add'], ['money', 'coins', 'فلوسي', 'Money'], ['me', 'user', 'حسابي', 'Account']];
const SCREENS = { home, ren: renewals, money, rep: report, me };
function render(keep = true) {
  if (!store.state) return;
  today = C.localISO(); V = C.view(store.state, ratesData, today);
  if (V.S.lang !== lang) setLang(V.S.lang, false);
  const y = keep ? scrollY : 0, xs = [...app.querySelectorAll('.scroll')].map((e) => e.scrollLeft);
  app.innerHTML = `<main class="main">${SCREENS[tab]()}</main><nav class="nav"><div class="brand">${em('1f514', 40)}${L('فكرني', 'Fakkarni')}</div>${TABS.map(([k, icon, ar, en]) => (k === 'add' ? `<button class="fab" data-act="add" aria-label="${L('إضافة', 'Add')}">${i('plus')}<span>${L('إضافة', 'Add')}</span></button>` : `<button class="${tab === k || (tab === 'rep' && k === 'me') ? 'on' : ''}" data-act="go:${k}">${i(tab === k ? `${icon}.f` : icon)}<span>${L(ar, en)}</span></button>`)).join('')}</nav>`;
  scrollTo(0, y); app.querySelectorAll('.scroll').forEach((e, k) => { e.scrollLeft = xs[k] || 0; });
}
function go(t) { if (t === 'rep' && tab !== 'rep') monthOff = 0; tab = t; render(false); }
function setLang(l, save = true) { lang = l; localStorage.setItem('fk-lang', l); document.documentElement.lang = l; document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr'; document.title = L('فكرني', 'Fakkarni'); if (save && store.state) saveS({ lang: l }); }
const saveS = (o) => store.put({ ...store.state.recs.settings, id: 'settings', t: 'settings', ...o });

// ================= النوافذ والفورمات =================
let onSubmit = null, opener = null, guard = null;
function sheet(title, html, submit, after) {
  if (!sheetRoot.firstChild) opener = document.activeElement;
  onSubmit = submit || null; guard = null;
  sheetRoot.innerHTML = `<div class="shade" data-act="close"></div><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title.replace(/<[^>]+>/g, ''))}" tabindex="-1"><div class="hd"><h1>${title}</h1><button class="ib" data-act="close" aria-label="${L('قفل', 'Close')}">${i('x')}</button></div>${submit ? `<form novalidate>${html}<div class="err" role="alert"></div></form>` : `<div class="stack">${html}</div>`}</div>`;
  document.body.style.overflow = 'hidden'; $('.sheet').focus({ preventScroll: true }); after?.($('.sheet'));
}
function close() { if (guard && !guard()) return; onSubmit = null; guard = null; sheetRoot.innerHTML = ''; document.body.style.overflow = ''; if (opener?.isConnected) opener.focus({ preventScroll: true }); }
let toastT; function toast(t, undo) { const el = $('#toast'); el.innerHTML = `<span>${t}</span>${undo ? `<button>${L('تراجع', 'Undo')}</button>` : ''}`; if (undo) el.querySelector('button').onclick = () => { undo(); el.classList.remove('on'); }; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), undo ? 6000 : 2600); }
const F = (label, input) => `<label class="f"><span>${label}</span>${input}</label>`;
const text = (n, v = '', a = '') => `<input name="${n}" value="${esc(v)}" maxlength="80" autocomplete="off" ${a}>`;
const dateIn = (n, v, a = '') => `<input type="date" name="${n}" value="${esc(v || '')}" ${a}>`;
const curSel = (n, v) => { const all = Object.keys(ratesData?.fx?.rates || {}).filter((c) => !CURS.includes(c)).sort(), list = [...CURS, ...all]; if (v && !list.includes(v)) list.push(v); return `<select name="${n}" aria-label="${L('العملة', 'Currency')}">${list.map((c) => `<option value="${c}" ${c === v ? 'selected' : ''}>${c}</option>`).join('')}</select>`; };
const amount = (label, v, cur, n = 'amt') => `<div class="f"><span>${label}</span><div class="amt"><input name="${n}" inputmode="decimal" value="${v ?? ''}" placeholder="0" aria-label="${label}" autocomplete="off">${curSel('cur', cur)}</div></div>`;
const radios = (n, opts, v) => `<input type="hidden" name="${n}" value="${esc(v)}">${opts.map(([k, l]) => `<button type="button" class="chip ${String(k) === String(v) ? 'on' : ''}" data-pick="${n}" data-val="${esc(k)}">${l}</button>`).join('')}`;
const sw = (n, label, on) => `<label class="sw"><span>${label}</span><input type="checkbox" name="${n}" ${on ? 'checked' : ''}></label>`;
const submitBtn = (l = L('حفظ', 'Save')) => `<button class="btn">${l}</button>`;
class Bad extends Error {}
const must = (ok, t) => { if (!ok) throw new Bad(t); };
const amtOf = (v, zero) => { const n = C.num(v); must(v !== '' && n >= 0 && n < 1e12 && (zero || n > 0), L('اكتب مبلغ صحيح', 'Enter a valid amount')); return n; };
const dOf = (v) => { must(/^\d{4}-\d\d-\d\d$/.test(v), L('اختار التاريخ', 'Pick a date')); return v; };
const fxNow = (cur) => { const f = C.convert(1, cur, V.S.base, ratesData?.fx?.rates); return f ? { fx: f, fxb: V.S.base } : { fx: undefined, fxb: undefined }; };
const remove = (r, extra = []) => { const old = [r, ...extra].map((x) => ({ ...store.state.recs[x.id] })); store.del(...old.map((x) => x.id)); guard = null; close(); toast(L('اتمسح', 'Deleted'), () => store.put(...old)); };
const delBtn = (a) => `<button type="button" class="btn rd sm" data-act="${a}">${i('trash')} ${L('مسح', 'Delete')}</button>`;
const rec = (x) => store.state.recs[x];

function expForm(e = {}, title) {
  sheet(title || (e.id ? L('تعديل مصروف', 'Edit expense') : L('مصروف جديد', 'New expense')), `${amount(L('المبلغ', 'Amount'), e.amt, e.cur || V.S.base)}<div><span class="lab">${L('النوع', 'Category')}</span><div class="pick"><input type="hidden" name="cat" value="${e.cat || 'food'}">${Object.keys(CAT).map((c) => `<button type="button" class="${(e.cat || 'food') === c ? 'on' : ''}" data-pick="cat" data-val="${c}">${em(cat(c).e, 28)}${cat(c).n}</button>`).join('')}</div></div>${F(L('على إيه؟ (اختياري)', 'What for? (optional)'), text('note', e.note))}${F(L('التاريخ', 'Date'), dateIn('d', e.d || today, `max="${today}"`))}${submitBtn()}${e.id ? delBtn(`delete:${e.id}`) : ''}`, (f) => {
    const amt = amtOf(f.amt), d = dOf(f.d); must(d <= today, L('التاريخ ده لسه ماجاش', 'That date is in the future'));
    const same = e.id && e.cur === f.cur && e.fxb === V.S.base;
    store.put({ ...e, id: e.id || id(), t: 'exp', amt, cur: f.cur, cat: f.cat, note: f.note.trim(), d, ...(same ? {} : fxNow(f.cur)) }); close(); toast(L('اتسجل', 'Saved'));
  }, (s) => { if (!e.id && !e.amt) $('[name=amt]', s).focus(); });
}
const INC = { sal: ['1f4b0', 'المرتب', 'Salary', true], bonus: ['1f389', 'بونص', 'Bonus', false], side: ['1f4bb', 'شغل إضافي', 'Side work', false], rent: ['1f3e0', 'إيجار بيجيلي', 'Rent I receive', true], gift: ['1f381', 'هدية', 'Gift', false], other: ['1f4b8', 'دخل تاني', 'Other income', false] };
const incKind = (x) => (INC[x.k] ? x.k : x.monthly ?? true ? 'sal' : 'other');
const incRow = (x) => row(em(INC[incKind(x)][0], 28), nm(x.name || L('دخل', 'Income')), x.monthly ? (x.end && x.end < today ? L(`لحد ${date(x.end)}`, `Until ${date(x.end)}`) : L('كل شهر', 'Monthly')) : date(x.d), m(x.amt, x.cur), `inc:${x.id}`);
function incomes() {
  const p = V.now, old = (x) => (x.monthly ? x.end && x.end < p.from : x.d < p.from), by = (a, b) => !!b.monthly - !!a.monthly || (a.d < b.d ? 1 : -1);
  const now = V.incs.filter((x) => !old(x)).sort(by), past = V.incs.filter(old).sort(by).slice(0, 30);
  sheet(L('دخلك', 'Your income'), `<div class="glass"><div class="row"><span class="g">${L('دخلك الشهر ده', 'Income this month')}</span><span class="v">${m(p.income, V.S.base, 0)}</span></div></div>
    ${now.length ? `<div class="glass">${now.map(incRow).join('')}</div><small class="mut">${L('دوس على أي دخل عشان تعدله أو تمسحه.', 'Tap any income to edit or delete it.')}</small>` : ''}
    <h3>${L('ضيف دخل', 'Add income')}</h3><div class="pick" style="grid-template-columns:repeat(3,1fr)">${Object.entries(INC).map(([k, v]) => `<button type="button" data-act="newinc:${k}" style="padding:12px 4px;font-size:13px">${em(v[0], 32)}${L(v[1], v[2])}</button>`).join('')}</div>
    ${past.length ? `<h3>${L('قبل كده', 'Earlier')}</h3><div class="glass">${past.map(incRow).join('')}</div>` : ''}`);
}
function incForm(x = {}) {
  const k = incKind(x), names = Object.values(INC).flatMap((v) => [v[1], v[2]]), now = C.period(today, V.S.start).from;
  sheet(x.id ? L('تعديل الدخل', 'Edit income') : L('دخل جديد', 'New income'), `<div class="pick" style="grid-template-columns:repeat(3,1fr)"><input type="hidden" name="k" value="${k}">${Object.entries(INC).map(([q, v]) => `<button type="button" class="${q === k ? 'on' : ''}" data-pick="k" data-val="${q}">${em(v[0], 28)}${L(v[1], v[2])}</button>`).join('')}</div>${amount(L('المبلغ', 'Amount'), x.amt, x.cur || V.S.base)}${F(L('الاسم', 'Name'), text('name', x.name ?? L(INC[k][1], INC[k][2])))}${sw('monthly', L('بييجي كل شهر', 'Comes every month'), x.monthly ?? INC[k][3])}${F(L('التاريخ', 'Date'), dateIn('d', x.d || (INC[k][3] ? V.now.from : today)))}${x.id && x.monthly && x.d < now ? `<div class="note">${L('لو غيرت المبلغ، الجديد هيتحسب من الشهر ده، والشهور اللي فاتت هتفضل زي ما هي.', 'A new amount counts from this month. Past months stay as they were.')}</div>` : ''}${submitBtn()}${x.id ? delBtn(`delete:${x.id}`) : ''}`, (f) => {
    const amt = amtOf(f.amt), d = dOf(f.d), o = { t: 'inc', name: f.name.trim(), amt, cur: f.cur, k: f.k };
    // مرتب اتغير: الشهور اللي فاتت بتفضل بالرقم القديم
    if (x.id && x.monthly && f.monthly && (amt !== x.amt || f.cur !== x.cur) && x.d < now && d === x.d) store.put({ ...x, end: C.addDays(now, -1) }, { ...o, id: id(), monthly: true, d: now });
    else store.put({ ...x, ...o, id: x.id || id(), monthly: !!f.monthly, d });
    close(); toast(L('اتسجل', 'Saved'));
  }, (s) => {
    // النوع بيظبط الاسم والتكرار، إلا لو الاسم مكتوب بالإيد
    s.querySelectorAll('[data-pick=k]').forEach((b) => b.addEventListener('click', () => { const v = INC[b.dataset.val], n = $('[name=name]', s), q = $('[name=monthly]', s); if (!n.value.trim() || names.includes(n.value.trim())) n.value = L(v[1], v[2]); if (!x.id) { q.checked = v[3]; $('[name=d]', s).value = v[3] ? V.now.from : today; } }));
    if (!x.id && !x.amt) $('[name=amt]', s).focus();
  });
}

const REMS = [[0, 'نفس اليوم', 'Same day'], [1, 'قبلها بيوم', '1 day'], [3, '3 أيام', '3 days'], [7, 'أسبوع', '1 week'], [14, 'أسبوعين', '2 weeks'], [30, 'شهر', '1 month']];
function renForm(r = {}) {
  const k = r.kind || 'sub', cyc = r.cyc ? `${r.cyc.u}:${r.cyc.n}` : k === 'doc' ? 'year:1' : 'month:1', rem = r.rem || (k === 'doc' ? [7, 30] : [0, 1, 3]);
  const icon = r.ic || (k === 'sub' ? '' : `e:${kind(k).e}`), money = k !== 'doc';
  sheet(r.id ? L('تعديل', 'Edit') : L('إضافة تجديد', 'Add renewal'), `<input type="hidden" name="ic" value="${esc(icon)}"><div class="scroll">${Object.keys(KIND).map((x) => `<button type="button" class="chip ${x === k ? 'on' : ''}" data-act="kind:${x}">${em(kind(x).e, 20)} ${kind(x).n}</button>`).join('')}</div>
  ${k === 'sub' ? `<div><input class="inp" name="q" placeholder="${L('دوّر: نتفليكس، ChatGPT…', 'Search: Netflix, ChatGPT…')}" aria-label="${L('دوّر على الخدمة', 'Search services')}" style="margin-bottom:9px"><div class="pick tall" id="brands">${brandGrid('', icon)}</div></div>` : `<div><span class="lab">${L('الأيقونة', 'Icon')}</span><div class="scroll">${EMO.map((e) => `<button type="button" class="ibx" style="${icon === `e:${e}` ? 'outline:2px solid var(--mint);outline-offset:-2px' : ''}" data-act="emo:${e}" aria-label="icon">${em(e, 26)}</button>`).join('')}</div></div>`}
  ${F(L('الاسم', 'Name'), text('name', r.name, `placeholder="${{ bill: L('إيجار الشقة', 'Rent'), inst: L('قسط الموبايل', 'Phone installment'), jam: L('جمعية الشغل', 'Work circle'), doc: L('رخصة العربية', 'Car licence') }[k] || L('اسم الاشتراك', 'Service name')}"`))}
  ${amount(money ? L('بتدفع كام', 'Amount') : L('الرسوم (اختياري)', 'Fee (optional)'), r.amt || null, r.cur || V.S.base)}
  <div class="two">${F(L('بيتكرر', 'Repeats'), `<select name="cyc">${[...Object.entries(CYC), ...(CYC[cyc] ? [] : [[cyc, [cyc, cyc]]])].map(([v, [ar, en]]) => `<option value="${v}" ${v === cyc ? 'selected' : ''}>${L(ar, en)}</option>`).join('')}</select>`)}${F(k === 'doc' ? L('بينتهي يوم', 'Expires on') : L('الميعاد الجاي', 'Next date'), dateIn('next', r.next))}</div>
  ${k === 'inst' || k === 'jam' ? F(k === 'jam' ? L('فاضل كام دفعة', 'Payments left') : L('فاضل كام قسط', 'Installments left'), `<input name="left" inputmode="numeric" value="${r.left ?? ''}" placeholder="12">`) : ''}
  ${k === 'jam' ? `<div class="two">${F(L('هتقبضها يوم', 'Your payout date'), dateIn('payD', r.payD))}${F(L('هتقبض كام', 'Payout'), `<input name="payA" inputmode="decimal" value="${r.payA ?? ''}">`)}</div>` : ''}
  <div><span class="lab">${L('أفكرك إمتى؟', 'Remind me')}</span><div class="chips" style="justify-content:flex-start">${REMS.map(([n, ar, en]) => `<label class="chip"><input type="checkbox" name="rem" value="${n}" ${rem.includes(n) ? 'checked' : ''}> ${L(ar, en)}</label>`).join('')}</div></div>
  ${k === 'sub' ? sw('trial', L('فترة تجربة مجانية بتخلص في الميعاد ده', 'Free trial that ends on this date'), r.trial) : ''}
  ${F(L('ملاحظة (اختياري)', 'Note (optional)'), text('note', r.note))}${submitBtn()}`, (f, fd) => {
    must(f.name.trim(), L('اكتب الاسم', 'Enter a name')); const amt = f.amt === '' && !money ? 0 : amtOf(f.amt, !money), next = dOf(f.next), [u, n] = f.cyc.split(':');
    let left; if (f.left !== undefined && f.left !== '') { left = C.num(f.left); must(Number.isInteger(left) && left > 0 && left < 1000, L('اكتب عدد الدفعات الباقية', 'Enter how many payments are left')); }
    const o = { ...r, id: r.id || id(), t: 'ren', kind: k, ic: f.ic, name: f.name.trim(), amt, cur: f.cur, cyc: { u, n: Number(n) }, next, ad: r.next === next && r.ad ? r.ad : C.dayOf(next), rem: fd.getAll('rem').map(Number), note: f.note.trim(), trial: !!f.trial, left, done: false };
    if (k === 'jam') { o.payD = f.payD || undefined; o.payA = f.payA ? amtOf(f.payA) : undefined; }
    store.put(o); close(); toast(L('تمام، هفكرك', 'Done, I will remind you')); askOnce();
  }, () => { sheet.ren = { ...r, kind: k }; });
}
const brandGrid = (q, sel) => { const s = q.trim().toLowerCase(); const l = Object.entries(BRANDS).filter(([k, b]) => !s || k.includes(s) || b.n.toLowerCase().includes(s) || (AR[k] || '').includes(s)); return l.map(([k, b]) => `<button type="button" class="${sel === `b:${k}` ? 'on' : ''}" data-act="brand:${k}">${ic({ ic: `b:${k}` })}<span>${nm(b.n)}</span></button>`).join('') || `<small style="grid-column:1/-1;text-align:center;padding:12px">${L('مش في القائمة؟ اكتب الاسم تحت عادي.', 'Not listed? Just type the name below.')}</small>`; };
const AR = { netflix: 'نتفليكس', spotify: 'سبوتيفاي', youtube: 'يوتيوب', chatgpt: 'شات جي بي تي', icloud: 'ايكلاود', shahid: 'شاهد', disney: 'ديزني', prime: 'برايم امازون', watchit: 'واتش ات', anghami: 'انغامي', playstation: 'بلايستيشن', xbox: 'اكس بوكس', canva: 'كانفا', claude: 'كلود', vodafone: 'فودافون', orange: 'اورنج', uber: 'اوبر', telegram: 'تليجرام', adobe: 'ادوبي فوتوشوب', duolingo: 'دولينجو', stc: 'اس تي سي', mobily: 'موبايلي', zain: 'زين', jahez: 'جاهز', hunger: 'هنقرستيشن', talabat: 'طلبات', gone: 'جوجل ون', m365: 'مايكروسوفت اوفيس' };
const PAYCAT = { sub: 'sub', bill: 'home', inst: 'debt', jam: 'debt', doc: 'other' };
function pay(r) {
  const d = r.next, next = C.advance(d, r.cyc, r.ad), left = r.left ? r.left - 1 : undefined, before = { ...r }, eid = `p-${r.id}-${d}`, out = [];
  if (r.amt) out.push({ id: eid, t: 'exp', amt: r.amt, cur: r.cur, cat: PAYCAT[r.kind] || 'other', note: r.name, d: today, ren: r.id, ...fxNow(r.cur) });
  out.push(next && left !== 0 ? { ...r, next, left, trial: false, kill: false } : { ...r, left, done: true });
  store.put(...out); N.haptic(); close();
  toast(next && left !== 0 ? L(`اتسجل. الجاي ${date(next)}`, `Saved. Next: ${date(next)}`) : L('اتسجل، وخلصت!', 'Saved, and finished!'), () => { if (r.amt) store.del(eid); store.put(before); });
}
function renView(r) {
  const y = V.toBase(C.monthly(r.amt || 0, r.cyc), r.cur) * 12, hist = V.exps.filter((e) => e.ren === r.id).sort((a, b) => (a.d < b.d ? 1 : -1));
  sheet(nm(r.name), `<div class="flex"><span class="ibx">${ic(r)}</span><div class="g"><b style="font-size:20px">${r.amt ? m(r.amt, r.cur) : kind(r.kind).n}</b><small style="display:block">${L(...(CYC[`${r.cyc.u}:${r.cyc.n}`] || ['', '']))} · ${r.done ? L('خلصت', 'Finished') : `${when(r.next)}، ${date(r.next)}`}</small></div></div>
  ${r.trial ? `<div class="note w">${L('دي تجربة مجانية. لو مش عايزه ألغيه قبل الميعاد ده.', 'This is a free trial. Cancel before this date if you do not want it.')}</div>` : ''}
  ${y ? `<div class="note">${L('بيكلفك', 'Costs you')} <b>${m(y, V.S.base, 0)}</b> ${L('في السنة', 'a year')}${r.left ? ` · ${L('فاضل', 'left')} ${r.left} ${L('دفعات', 'payments')} = ${m(r.left * r.amt, r.cur, 0)}` : ''}</div>` : ''}
  ${r.kind === 'jam' && r.payD ? `<div class="note">${L('هتقبض', 'Payout')} ${r.payA ? m(r.payA, r.cur, 0) : ''} ${L('يوم', 'on')} ${date(r.payD, { day: 'numeric', month: 'long', year: 'numeric' })}${r.got ? `، ${L('واتقبضت', 'received')}` : ''}</div>${!r.got && r.payA ? `<button class="btn gh sm" data-act="payout:${r.id}">${L('قبضتها', 'I received it')}</button>` : ''}` : ''}
  ${r.note ? `<p class="mut">${esc(r.note)}</p>` : ''}
  ${!r.done && !r.paused ? `<button class="btn" data-act="pay:${r.id}">${i('check')} ${r.amt ? L('دفعتها', 'Paid') : L('جددتها', 'Renewed')}</button>` : ''}
  ${r.kind === 'sub' && !r.done && !r.paused ? `<div><span class="lab">${L('بتستخدمه؟', 'Do you use it?')}</span><div class="btns">${[['yes', L('كتير', 'A lot')], ['some', L('أحيانا', 'Sometimes')], ['no', L('لأ', 'No')]].map(([k, l]) => `<button class="chip ${r.use === k ? 'on' : ''}" style="flex:1;justify-content:center" data-act="use:${r.id}:${k}">${l}</button>`).join('')}</div></div>
  <button class="btn gh sm" data-act="kill:${r.id}">${i('bell')} ${r.kill ? L('خلاص، هكمل فيه', 'I am keeping it') : L('فكرني ألغيه قبل الميعاد', 'Remind me to cancel it')}</button>` : ''}
  <div class="btns"><button class="btn gh sm" data-act="edit:${r.id}">${i('pencil-simple')} ${L('تعديل', 'Edit')}</button>${!r.done ? `<button class="btn gh sm" data-act="pause:${r.id}">${i(r.paused ? 'play' : 'pause')} ${r.paused ? L('شغّله', 'Resume') : r.kind === 'sub' ? L('لغيته', 'Cancelled') : L('وقّفه', 'Pause')}</button>` : ''}${delBtn(`delete:${r.id}`)}</div>
  ${hist.length ? `${sec(L('اللي اتدفع قبل كده', 'Paid before'))}<div class="glass">${hist.slice(0, 12).map((e) => `<div class="row"><span class="g">${date(e.d, { day: 'numeric', month: 'long', year: 'numeric' })}</span><span class="v">${m(e.amt, e.cur)}</span></div>`).join('')}</div>` : ''}`);
}

function goldForm(g = {}) {
  sheet(g.id ? L('تعديل الدهب', 'Edit gold') : L('ضيف دهب', 'Add gold'), `<div><span class="lab">${L('العيار', 'Karat')}</span><div class="chips" style="justify-content:flex-start">${radios('k', [24, 22, 21, 18, 14].map((x) => [x, x]), g.k || 21)}</div></div>${F(L('الوزن بالجرام', 'Weight in grams'), `<input name="g" inputmode="decimal" value="${g.g ?? ''}" placeholder="10">`)}${amount(L('اشتريته كله بكام (اختياري)', 'What you paid in total (optional)'), g.cost, g.cur || V.S.base, 'cost')}${F(L('تاريخ الشراء (اختياري)', 'Bought on (optional)'), dateIn('d', g.d, `max="${today}"`))}${F(L('إيه هو؟ (اختياري)', 'What is it? (optional)'), text('name', g.name, `placeholder="${L('سبيكة، غويشة، جنيه دهب', 'Bar, bracelet, coin')}"`))}${submitBtn()}${g.id ? delBtn(`delete:${g.id}`) : ''}`, (f) => {
    const w = C.num(f.g); must(w > 0 && w < 1e6, L('اكتب الوزن', 'Enter the weight'));
    store.put({ ...g, id: g.id || id(), t: 'gold', k: Number(f.k), g: w, cost: f.cost ? amtOf(f.cost) : null, cur: f.cur, d: f.d || null, name: f.name.trim() }); close(); toast(L('اتسجل', 'Saved'));
  });
}
function sellForm() {
  const max = (k) => V.gold.filter((g) => g.k === k).reduce((a, g) => a + g.g, 0), ks = [...new Set(V.gold.map((g) => g.k))];
  sheet(L('لو بعت النهارده؟', 'If you sold today?'), `<div class="chips" style="justify-content:flex-start">${radios('k', ks.map((k) => [k, `${L('عيار', '')} ${k}`]), ks[0])}</div>${F(L('كام جرام', 'How many grams'), `<input name="g" inputmode="decimal" value="${max(ks[0])}">`)}<div class="note" id="sellout" style="text-align:center"></div><small>${L('ده تقدير. المحل بيخصم منه، والمصنعية مش بترجع. لو عرفت سعر الشراء عند المحل حطه في «سعر المحل».', 'An estimate. Shops deduct from it and workmanship is not refunded. Put the shop’s buying price in “Shop price”.')}</small>`, () => {}, (s) => {
    const calc = () => { const k = Number($('[name=k]', s).value), g = C.num($('[name=g]', s).value) || 0, p = C.gramPrice(k, ratesData?.gold?.usdOz, V.S.base, ratesData?.fx?.rates, V.S.adj) * g, own = V.gold.filter((x) => x.k === k && x.cost0), w = own.reduce((a, x) => a + x.g, 0), c = w ? own.reduce((a, x) => a + x.cost0, 0) / w * g : null; $('#sellout', s).innerHTML = g > max(k) + 1e-9 ? L(`معاك ${nf(max(k), 2)} جرام بس`, `You only have ${nf(max(k), 2)} g`) : `<h2>${m(p, V.S.base, 0)}</h2>${c ? `<span class="${p >= c ? 'up' : 'down'}">${p >= c ? L('مكسب', 'Profit') : L('خسارة', 'Loss')} ${m(Math.abs(p - c), V.S.base, 0)}</span>` : ''}`; };
    s.addEventListener('input', calc); s.addEventListener('click', () => setTimeout(calc)); calc();
  });
}
function shopForm() {
  const p = C.gramPrice(21, ratesData?.gold?.usdOz, V.S.base, ratesData?.fx?.rates, 1);
  if (!p) return toast(L('سعر الدهب لسه ماوصلش', 'No gold price yet'));
  sheet(L('سعر المحل', 'Shop price'), `<p class="mut">${L('السعر العالمي لجرام 21 دلوقتي', 'World price for a 21k gram now:')} <b>${m(p, V.S.base, 0)}</b>. ${L('لو المحل عندك بسعر تاني اكتبه، وهحافظ على نفس الفرق مع كل تحديث.', 'If your shop differs, type its price and I will keep that gap on every update.')}</p>${F(L(`سعر جرام 21 عند المحل (${curName(V.S.base)})`, `Shop price, 21k gram (${curName(V.S.base)})`), `<input name="p" inputmode="decimal" value="${Math.round(p * V.S.adj)}">`)}${submitBtn()}<button type="button" class="btn gh sm" data-act="shop0">${L('ارجع للسعر العالمي', 'Use the world price')}</button>`, (f) => { const a = amtOf(f.p) / p; must(a > 0.5 && a < 2, L('الرقم بعيد أوي عن السعر العالمي، راجعه', 'That is too far from the world price')); saveS({ adj: a }); close(); toast(L('تمام', 'Done')); });
}
function goalForm(g = {}) {
  sheet(g.id ? L('تعديل الهدف', 'Edit goal') : L('عايز توصل لكام؟', 'What do you want to reach?'), `${amount(L('التارجت', 'Target'), g.target, g.cur || V.S.base, 'target')}${F(L('عشان إيه؟', 'What for?'), text('name', g.name, `placeholder="${L('عربية، سفرية، أول مليون', 'Car, trip, first million')}"`))}${F(L('عايز توصله إمتى؟ (اختياري)', 'By when? (optional)'), dateIn('d', g.d, `min="${today}"`))}
  ${g.id ? '' : F(L('معاك منه كام دلوقتي؟ (اختياري)', 'How much do you have already? (optional)'), '<input name="have" inputmode="decimal" placeholder="0">')}
  <div><span class="lab">${L('أحسب من إيه؟', 'Count from')}</span><div class="stack">${radios('src', [['pot', L('اللي هحوشه للهدف ده بس', 'Only what I put aside for it')], ['all', L('كل اللي معايا: دهب وعملات وتحويش', 'Everything I have: gold, cash, savings')]], g.src || 'pot')}</div></div>
  <div><span class="lab">${L('الصورة', 'Picture')}</span><input type="hidden" name="img" value="${esc(g.img || 'money')}"><div class="pick">${Object.entries(PICS).map(([k, [ar, en]]) => `<button type="button" class="${(g.img || 'money') === k ? 'on' : ''}" data-pick="img" data-val="${k}"><span class="im" style="background-image:url(/img/${k}.jpg)"></span>${L(ar, en)}</button>`).join('')}<button type="button" data-act="photo" class="${/^data:/.test(g.img || '') ? 'on' : ''}">${i('image')}${L('صورتك', 'Yours')}</button></div><input type="file" accept="image/*" id="photo" hidden></div>
  ${sw('main', L('ده التارجت الأساسي على الرئيسية', 'Show as main target on Home'), g.main ?? !V.goals.length)}${submitBtn()}${g.id ? delBtn(`delete:${g.id}`) : ''}`, (f) => {
    const target = amtOf(f.target); must(f.name.trim(), L('اكتب الهدف عشان إيه', 'Enter what it is for')); must(!f.d || f.d > today, L('اختار تاريخ جاي', 'Pick a future date'));
    const o = { ...g, id: g.id || id(), t: 'goal', target, name: f.name.trim(), d: f.d || null, src: f.src, img: f.img, main: !!f.main };
    // تغيير العملة بيحوّل اللي اتحوش، مش بيغير قيمته
    const extra = []; if (g.id && g.cur !== f.cur) { const k = C.convert(1, g.cur, f.cur, ratesData?.fx?.rates); must(k || !V.goals.find((x) => x.id === g.id)?.deps.length, L('مفيش سعر صرف دلوقتي لتغيير العملة', 'No exchange rate to change currency right now')); for (const d of Object.values(store.state.recs)) if (d.t === 'dep' && !d.del && d.goal === g.id) extra.push({ ...d, amt: d.amt * k }); }
    if (f.have && f.src === 'pot') { const have = amtOf(f.have, true); if (have) extra.push({ id: id(), t: 'dep', goal: o.id, amt: have, d: today, pre: true }); }
    o.cur = f.cur; if (o.main) for (const x of V.goals) if (x.main && x.id !== o.id) extra.push({ ...rec(x.id), main: false });
    store.put(o, ...extra); close(); goalView(o.id);
  });
}
function goalView(gid) {
  const g = V.goals.find((x) => x.id === gid); if (!g) return close();
  const cut = [...V.subs.filter((r) => r.use === 'no').map((r) => [L(`إلغاء ${nm(r.name)}`, `Cancel ${nm(r.name)}`), V.toBase(C.monthly(r.amt, r.cyc), r.cur)]), ...Object.entries(V.now.cats).filter(([c]) => ['food', 'shopping', 'fun', 'grocery', 'transport'].includes(c)).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c, v]) => [L(`تقليل ${cat(c).n} بنسبة 20%`, `Cut ${cat(c).n} by 20%`), v * 0.2])].filter((x) => x[1] >= 1);
  sheet(nm(g.name), `<div class="tgt" style="min-height:130px;background-image:linear-gradient(0deg,#171722f0,#17172266),url('${pic(g)}')"><h2 style="margin-top:28px">${m(g.saved, g.cur, 0)}</h2><small>${L('من', 'of')} ${m(g.target, g.cur, 0)} · ${pc(g.pct)}</small><div class="bar m"><i style="width:${g.pct * 100}%"></i></div></div>
  <div class="note ${g.status === 'short' || g.status === 'stuck' ? 'w' : ''}">${planLine(g)}</div>
  ${g.status !== 'done' && V.salary ? `<div class="glass"><div class="row"><span class="g">${L('دخلك الشهري', 'Monthly income')}</span><span class="v">${m(V.salary, V.S.base, 0)}</span></div><div class="row"><span class="g">${L('اشتراكات والتزامات', 'Commitments')}</span><span class="v">- ${m(V.commit, V.S.base, 0)}</span></div><div class="row"><span class="g">${L('متوسط مصروفاتك', 'Average spending')}</span><span class="v">- ${m(V.variable, V.S.base, 0)}</span></div><div class="row"><b class="g">${L('تقدر تحوش', 'You can save')}</b><span class="v">${m(V.surplus, V.S.base, 0)}</span></div></div>
  ${F(L('جرّب: لو حوشت كام في الشهر؟', 'Try it: saving how much a month?'), `<input id="what" inputmode="decimal" placeholder="${Math.round(g.need || Math.max(g.surplus || 0, g.left / 12))}">`)}<div class="note" id="whatout" hidden></div>` : ''}
  ${(g.status === 'short' || g.status === 'stuck') && cut.length ? `<div>${sec(L('توفرهم منين؟', 'Where to find it'))}<div class="glass">${cut.slice(0, 4).map(([t, v]) => `<div class="row"><span class="g">${t}</span><span class="v">+ ${m(v, V.S.base, 0)}</span></div>`).join('')}</div></div>` : ''}
  ${g.src === 'pot' || !g.src ? `<div class="btns"><button class="btn" data-act="dep:${g.id}">${i('plus')} ${L('حوّش فيه', 'Put money in')}</button>${g.saved > 0 ? `<button class="btn gh" data-act="wd:${g.id}">${L('اسحب', 'Take out')}</button>` : ''}</div>` : `<small>${L('الرقم ده بيتحدث لوحده مع دهبك وعملاتك وتحويشك.', 'This updates by itself with your gold, cash and savings.')}</small>`}
  ${g.deps.length ? `<div class="glass">${[...g.deps].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : b.c - a.c)).slice(0, 10).map((d) => `<button class="row" data-act="depdel:${d.id}"><span class="g">${date(d.d)}</span><span class="v">${d.amt > 0 ? '+' : '-'} ${m(Math.abs(d.amt), g.cur)}</span></button>`).join('')}</div>` : ''}
  <button class="btn gh sm" data-act="goaledit:${g.id}">${i('pencil-simple')} ${L('تعديل', 'Edit')}</button>`, null, (s) => {
    $('#what', s)?.addEventListener('input', (e) => { const v = C.num(e.target.value), o = $('#whatout', s), n = Math.ceil(g.left / v); o.hidden = !(v > 0); if (v > 0) o.innerHTML = n > 1200 ? L('كده هتاخد وقت طويل جدا', 'That would take far too long') : L(`هتوصل في ${date(C.addMonths(today, n), { month: 'long', year: 'numeric' })} (${n} شهر)`, `You get there in ${date(C.addMonths(today, n), { month: 'long', year: 'numeric' })} (${n} months)`); });
  });
}
function depForm(g, sign, amt) {
  const pots = V.goals.filter((x) => x.src !== 'all');
  if (!g && !pots.length) { goalForm(); return toast(L('اعمل هدف الأول عشان تحوش فيه', 'Create a goal first')); }
  g ||= pots[0];
  sheet(sign > 0 ? L('حوّش', 'Save money') : L('اسحب من الهدف', 'Take out'), `${pots.length > 1 && sign > 0 ? `<div class="chips" style="justify-content:flex-start">${radios('goal', pots.map((x) => [x.id, esc(x.name)]), g.id)}</div>` : `<input type="hidden" name="goal" value="${g.id}"><b>${nm(g.name)}</b>`}${F(L('المبلغ بعملة الهدف', 'Amount in the goal’s currency'), `<input name="amt" inputmode="decimal" value="${amt ?? ''}" placeholder="0">`)}${F(L('التاريخ', 'Date'), dateIn('d', today, `max="${today}"`))}${submitBtn()}`, (f) => {
    const a = amtOf(f.amt), t = V.goals.find((x) => x.id === f.goal); must(sign > 0 || a <= t.saved + 1e-9, L('المبلغ أكبر من اللي في الهدف', 'More than the goal holds'));
    const was = t.status; store.put({ id: id(), t: 'dep', goal: t.id, amt: a * sign, d: dOf(f.d) }); close(); goalView(t.id);
    toast(was !== 'done' && V.goals.find((x) => x.id === t.id).status === 'done' ? L('وصلت لهدفك! مبروك', 'You reached your goal!') : L('اتسجل', 'Saved'));
  }, (s) => $('[name=amt]', s).focus());
}
const cashForm = (c = {}) => sheet(c.id ? L('تعديل الرصيد', 'Edit balance') : L('كاش أو حساب', 'Cash or account'), `${amount(L('معاك كام', 'How much'), c.amt, c.cur || 'USD')}${F(L('الاسم', 'Name'), text('name', c.name, `placeholder="${L('دولارات في البيت، حساب البنك', 'Dollars at home, bank account')}"`))}${submitBtn()}${c.id ? delBtn(`delete:${c.id}`) : ''}`, (f) => { store.put({ ...c, id: c.id || id(), t: 'cash', amt: amtOf(f.amt, true), cur: f.cur, name: f.name.trim() }); close(); toast(L('اتسجل', 'Saved')); });
const debtForm = (d = {}) => sheet(d.id ? L('تعديل', 'Edit') : L('ليك وعليك', 'Debt'), `<div class="chips" style="justify-content:flex-start">${radios('dir', [['them', L('أنا سلّفت حد', 'I lent')], ['me', L('أنا استلفت', 'I borrowed')]], d.dir || 'them')}</div>${F(L('مين؟', 'Who?'), text('who', d.who))}${amount(L('المبلغ كله', 'Total amount'), d.amt, d.cur || V.S.base)}${F(L('اتسدد منه كام', 'Paid back so far'), `<input name="paid" inputmode="decimal" value="${d.paid || ''}" placeholder="0">`)}${F(L('ميعاد السداد (اختياري)', 'Due date (optional)'), dateIn('due', d.due))}${submitBtn()}${d.id ? delBtn(`delete:${d.id}`) : ''}`, (f) => { must(f.who.trim(), L('اكتب الاسم', 'Enter a name')); const amt = amtOf(f.amt), paid = f.paid ? amtOf(f.paid, true) : 0; must(paid <= amt, L('المسدد أكبر من المبلغ كله', 'Paid is more than the total')); store.put({ ...d, id: d.id || id(), t: 'debt', dir: f.dir, who: f.who.trim(), amt, cur: f.cur, paid, due: f.due || null }); close(); toast(L('اتسجل', 'Saved')); });
function zakatView() { const z = C.zakat(V, ratesData); sheet(L('حاسبة الزكاة', 'Zakat calculator'), `<div class="glass"><div class="row"><span class="g">${L('دهب وعملات وتحويش', 'Gold, cash and savings')}</span><span class="v">${m(z.pool, V.S.base, 0)}</span></div><div class="row"><span class="g">${L('النصاب (85 جرام عيار 24)', 'Nisab (85 g of 24k)')}</span><span class="v">${m(z.nisab, V.S.base, 0)}</span></div></div><div class="note" style="text-align:center"><small>${z.due ? L('الزكاة 2.5%', 'Zakat at 2.5%') : L('تحت النصاب', 'Below the nisab')}</small><h2>${m(z.due, V.S.base, 0)}</h2></div><small>${L('حساب تقريبي، بشرط يعدي سنة هجرية على المبلغ. الديون ودهب الزينة فيهم آراء مختلفة، فارجع لدار الإفتاء.', 'An estimate that assumes the money was held for a lunar year. Rules on debts and worn jewellery differ, so check with a scholar.')}</small>`); }

function talkForm() {
  sheet(L('قولّي صرفت إيه', 'Tell me what you spent'), `${N.canListen ? `<button type="button" class="mi" data-act="listen" style="width:84px;height:84px;margin:8px auto;font-size:34px" aria-label="${L('اتكلم', 'Speak')}">${i('microphone.f')}</button><p class="mut" id="lst" style="text-align:center">${L('دوس واتكلم، أو اكتب تحت', 'Tap and speak, or type below')}</p>` : `<p class="mut">${L('المتصفح ده مابيدعمش الصوت، اكتبها وأنا أفهمها.', 'This browser has no voice support. Type it instead.')}</p>`}${F(L(`مثال: دفعت 350 ${curWord()} أوبر امبارح`, `Example: paid 350 ${curWord()} uber yesterday`), `<input name="q" id="say" maxlength="160" autocomplete="off">`)}${submitBtn(L('كمّل', 'Continue'))}${N.canListen ? `<small>${L('الصوت بيتحول لكلام عن طريق خدمة موبايلك أو المتصفح (جوجل أو آبل). لو عايز خصوصية كاملة اكتبها.', 'Your phone or browser (Google or Apple) turns speech into text. Type instead for full privacy.')}</small>` : ''}`, (f) => understood(f.q), (s) => { if (!N.canListen) $('#say', s).focus(); });
}
function understood(q) {
  must(q.trim(), L('قول أو اكتب حاجة الأول', 'Say or type something first'));
  const p = C.parseSpeech(q, V.S.base, today); must(p.amt > 0, L(`مافهمتش المبلغ، جرب: دفعت 50 ${curWord()} قهوة`, `I did not catch the amount. Try: paid 50 ${curWord()} coffee`));
  if (p.bonus) return incForm({ k: 'bonus', amt: p.amt, cur: p.cur, name: p.note || L('بونص', 'Bonus'), d: p.d, monthly: false });
  if (p.type === 'inc') return incForm({ amt: p.amt, cur: p.cur, name: p.note || L('المرتب', 'Salary'), d: p.d, monthly: /مرتب|salary/i.test(q) && !V.salary });
  if (p.type === 'dep') return depForm(null, 1, p.amt);
  expForm(p, L('فهمت كده، صح؟', 'Did I get it right?'));
}
async function listenNow() {
  const b = $('.sheet .mi'), l = $('#lst'); if (!b || b.classList.contains('rec')) return;
  b.classList.add('rec'); l.textContent = L('سامعك…', 'Listening…');
  try { const t = await N.listen(lang !== 'ar' ? 'en-US' : V.S.base === 'SAR' ? 'ar-SA' : 'ar-EG'); if (!b.isConnected) return; if (!t) l.textContent = L('ماسمعتش حاجة، جرب تاني', 'I heard nothing. Try again'); else { $('#say').value = t; l.textContent = `«${t}»`; try { understood(t); } catch (e) { $('.err').textContent = e.message; } } } catch (e) { if (b.isConnected) l.textContent = e.message === 'denied' ? L('محتاج إذن الميكروفون من الإعدادات', 'Allow the microphone in settings') : L('الصوت مش شغال دلوقتي، اكتبها تحت', 'Voice is not working. Type it below'); }
  b.classList.remove('rec');
}
const addMenu = () => sheet(L('تضيف إيه؟', 'What to add?'), `<div class="pick" style="grid-template-columns:repeat(3,1fr)">${[['1f4b8', L('مصروف', 'Expense'), 'newexp'], ['1f514', L('اشتراك أو تجديد', 'Renewal'), 'newren'], ['1f4b0', L('دخل', 'Income'), 'inc'], ['1f437', L('حوّش', 'Save'), 'newdep'], ['1f3af', L('تارجت', 'Target'), 'newgoal'], ['1fa99', L('دهب', 'Gold'), 'newgold'], ['1f4b3', L('كاش أو حساب', 'Cash'), 'newcash'], ['1f91d', L('ليك وعليك', 'Debt'), 'newdebt'], ['1f3a4', L('بالصوت', 'By voice'), 'talk']].map(([e, t, a]) => `<button data-act="${a}" style="padding:14px 4px;font-size:13px">${em(e, 38)}${t}</button>`).join('')}</div>`);

// ================= الإعدادات =================
const passIn = (n, label, ac = 'current-password') => F(label, `<input type="password" name="${n}" autocomplete="${ac}" dir="ltr" maxlength="200">`);
const goodPass = (p) => must(p.length >= 8, L('الباسورد لازم 8 حروف أو أكتر', 'Use at least 8 characters'));
function codeView(code, done) {
  sheet(L('احفظ كود الاسترجاع', 'Save your recovery code'), `<p>${L('ده الطريق الوحيد لبياناتك لو نسيت الباسورد. إحنا مانقدرش نرجعها من غيره. صوّره أو اكتبه في مكان آمن.', 'This is the only way back to your data if you forget your password. We cannot recover it for you. Keep it somewhere safe.')}</p><div class="code">${code.slice(0, 19)}<br>${code.slice(20)}</div><button type="button" class="btn gh sm" data-act="copy:${code}">${L('نسخ الكود', 'Copy')}</button>${sw('ok', L('حفظته في مكان آمن', 'I saved it somewhere safe'), false)}${submitBtn(L('تمام', 'Done'))}`, (f) => { must(f.ok, L('علّم إنك حفظته الأول', 'Confirm that you saved it')); guard = null; close(); done?.(); });
  guard = () => { $('.err').textContent = L('احفظ الكود وعلّم إنك حفظته الأول', 'Save the code and confirm first'); return false; };
}
const A = {
  go: (t) => go(t), close: () => close(), add: addMenu, talk: talkForm, listen: listenNow,
  hide: () => { hide = !hide; localStorage.setItem('fk-hide', hide ? '1' : '0'); render(); plan(); },
  cal: () => { calOpen = !calOpen; render(); }, mon: (n) => { monthOff = Math.max(0, monthOff + Number(n)); render(); }, monset: (n) => { monthOff = Number(n); render(); },
  newexp: () => expForm(), exp: (x) => expForm(rec(x)), inc: (x) => (x ? incForm(rec(x)) : incomes()), newinc: (k) => incForm({ k, monthly: INC[k][3] }), newren: () => renForm(), ren: (x) => renView(rec(x)), edit: (x) => renForm(rec(x)),
  newgold: () => goldForm(), gold: (x) => goldForm(rec(x)), sell: sellForm, shop: shopForm, shop0: () => { saveS({ adj: 1 }); close(); }, newgoal: () => goalForm(), goal: goalView, goaledit: (x) => goalForm(rec(x)),
  newdep: () => depForm(null, 1), dep: (x) => depForm(V.goals.find((g) => g.id === x), 1), wd: (x) => depForm(V.goals.find((g) => g.id === x), -1),
  depdel: (x) => { const d = { ...rec(x) }; store.del(x); goalView(d.goal); toast(L('اتمسح', 'Deleted'), () => { store.put(d); if ($('.sheet')) goalView(d.goal); }); },
  newcash: () => cashForm(), cash: (x) => cashForm(rec(x)), newdebt: () => debtForm(), debt: (x) => debtForm(rec(x)), zakat: zakatView,
  delete: (x) => { const r = rec(x); remove(r, r.t === 'goal' ? Object.values(store.state.recs).filter((d) => d.t === 'dep' && !d.del && d.goal === x) : []); },
  day: (d) => { const l = V.active.filter((r) => C.occurrences(r, d, d).length); sheet(date(d, { weekday: 'long', day: 'numeric', month: 'long' }), `<div class="glass">${l.map((r) => row(ic(r), nm(r.name), kind(r.kind).n, r.amt ? m(r.amt, r.cur) : '', `ren:${r.id}`)).join('')}</div>`); },
  kind: (k) => { const f = Object.fromEntries(new FormData($('.sheet form'))), o = sheet.ren; renForm({ ...o, kind: k, ic: o.id && o.kind === k ? f.ic : undefined, cyc: o.id ? o.cyc : undefined, rem: o.id ? o.rem : undefined, name: f.name, amt: f.amt, cur: f.cur, next: f.next, note: f.note }); },
  brand: (k) => { const s = $('.sheet'), b = BRANDS[k], n = $('[name=name]', s); $('[name=ic]', s).value = `b:${k}`; if (!n.value || Object.values(BRANDS).some((x) => x.n === n.value)) n.value = b.n; $('#brands').innerHTML = brandGrid($('[name=q]', s).value, `b:${k}`); $('[name=amt]', s).focus(); },
  emo: (e, b) => { $('.sheet [name=ic]').value = `e:${e}`; b.parentNode.querySelectorAll('button').forEach((x) => { x.style.outline = x === b ? '2px solid var(--mint)' : ''; x.style.outlineOffset = '-2px'; }); },
  pay: (x) => pay(rec(x)), pause: (x) => { const r = rec(x), on = !r.paused; let next = r.next; while (!on && next < today && r.cyc.u !== 'once') next = C.advance(next, r.cyc, r.ad); store.put({ ...r, paused: on, next, kill: false }); close(); toast(on ? L('وقفته، ومش هيتحسب عليك', 'Paused and not counted') : L('رجع شغال', 'Active again')); },
  use: (a) => { const [x, u] = a.split(':'); store.put({ ...rec(x), use: u }); renView(rec(x)); }, kill: (x) => { const r = rec(x); store.put({ ...r, kill: !r.kill }); renView(rec(x)); toast(rec(x).kill ? L('هفكرك تلغيه قبلها بـ3 أيام وبيوم', 'I will remind you 3 days and 1 day before') : L('تمام', 'Done')); askOnce(); },
  payout: (x) => { const r = rec(x); store.put({ id: `j-${x}`, t: 'inc', name: r.name, amt: r.payA, cur: r.cur, monthly: false, d: today }, { ...r, got: true }); renView(rec(x)); toast(L('مبروك، اتسجلت في الدخل', 'Added to your income')); },
  ics: () => N.saveFile('fakkarni.ics', 'text/calendar', C.calendar(V.active, (r) => `${r.kill ? L('الغي ', 'Cancel ') : ''}${r.name}${r.amt ? ` (${r.amt} ${r.cur})` : ''}`, new Date().toISOString().replace(/[-:]|\.\d+/g, ''))).then(() => toast(L('افتح الملف وضيفه لتقويمك', 'Open the file to add it'))),
  photo: () => { const f = $('#photo'); f.onchange = async () => { try { const b = await createImageBitmap(f.files[0]), c = document.createElement('canvas'), k = Math.max(480 / b.width, 300 / b.height); c.width = 480; c.height = 300; c.getContext('2d').drawImage(b, (480 - b.width * k) / 2, (300 - b.height * k) / 2, b.width * k, b.height * k); $('.sheet [name=img]').value = c.toDataURL('image/jpeg', 0.72); document.querySelectorAll('[data-pick=img]').forEach((x) => x.classList.remove('on')); $('[data-act=photo]').classList.add('on'); toast(L('الصورة جاهزة', 'Picture ready')); } catch { toast(L('مقدرتش أفتح الصورة', 'Could not open that picture')); } }; f.click(); },
  budgets: () => sheet(L('حدود الصرف في الشهر', 'Monthly limits'), `<p class="mut">${L('سيبها فاضية لو مش عايز حد. هنبهك لما تقرب.', 'Leave empty for no limit. I will warn you when close.')}</p>${Object.keys(CAT).map((c) => `<label class="f flex">${em(cat(c).e, 28)}<span class="g" style="margin:0;color:var(--ink);font-size:15px">${cat(c).n}</span><input name="${c}" inputmode="decimal" style="width:130px" value="${V.S.budgets[c] || ''}" placeholder="${curName(V.S.base)}"></label>`).join('')}${submitBtn()}`, (f) => { const b = {}; for (const c of Object.keys(CAT)) if (f[c]) b[c] = amtOf(f[c], true); saveS({ budgets: b }); close(); toast(L('اتحفظ', 'Saved')); }),
  profile: () => sheet(L('اسمك', 'Your name'), `${F(L('الاسم', 'Name'), text('name', V.S.name))}${submitBtn()}`, (f) => { must(f.name.trim(), L('اكتب اسمك', 'Enter your name')); saveS({ name: f.name.trim() }); close(); }),
  money: () => sheet(L('العملة وبداية الشهر', 'Currency and month start'), `${F(L('العملة الأساسية', 'Main currency'), curSel('base', V.S.base))}${F(L('شهرك بيبدأ يوم كام؟ (يوم القبض)', 'Your month starts on (payday)'), `<select name="start">${Array.from({ length: 28 }, (_, k) => `<option ${k + 1 === V.S.start ? 'selected' : ''}>${k + 1}</option>`).join('')}</select>`)}${submitBtn()}`, (f) => { const o = { base: f.base, start: Number(f.start) }; if (f.base !== V.S.base) { const k = C.convert(1, V.S.base, f.base, ratesData?.fx?.rates); must(k || !Object.keys(V.S.budgets).length, L('مفيش سعر صرف دلوقتي، جرب بعدين', 'No exchange rate right now, try later')); o.budgets = Object.fromEntries(Object.entries(V.S.budgets).map(([c, v]) => [c, Math.round(v * k)])); o.adj = 1; } saveS(o); close(); toast(L('اتحفظ', 'Saved')); }),
  lang: () => { setLang(lang === 'ar' ? 'en' : 'ar'); render(); },
  rem: async () => { const ok = await N.canNotify(), ios = isIOS && !N.native && !installed(), live = N.native || pushable(); sheet(L('التذكيرات', 'Reminders'), `${F(L('أفكرك الساعة كام؟', 'Remind me at'), `<select name="h">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === (V.S.hour ?? 10) ? 'selected' : ''}>${new Intl.DateTimeFormat(loc(), { hour: 'numeric' }).format(new Date(2026, 0, 1, h))}</option>`).join('')}</select>`)}<div class="note">${ios ? L('على الآيفون، ضيف فكرني للشاشة الرئيسية الأول وافتحه من هناك، وبعدها فعّل التذكيرات.', 'On iPhone, add Fakkarni to your Home Screen first, open it from there, then turn reminders on.') : live ? (ok ? L('التذكيرات شغالة على الجهاز ده.', 'Reminders are on for this device.') : L('لسه محتاج إذن الإشعارات.', 'Notifications are not allowed yet.')) : L('المتصفح ده مابيدعمش التذكيرات. نزّل التطبيق أو ضيف المواعيد لتقويم موبايلك.', 'This browser has no reminders. Use the app or add them to your phone calendar.')}</div>${ios ? `<button type="button" class="btn gh sm" data-act="install">${i('share-network')} ${L('إزاي أضيفه؟', 'How to add it')}</button>` : ok || !live ? '' : `<button type="button" class="btn gh sm" data-act="allow">${i('bell')} ${L('اسمح بالإشعارات', 'Allow notifications')}</button>`}<button type="button" class="btn gh sm" data-act="ics">${i('calendar-blank')} ${L('ضيفها للتقويم', 'Add to calendar')}</button>${submitBtn()}`, (f) => { saveS({ hour: Number(f.h) }); close(); toast(L('اتحفظ', 'Saved')); }); },
  widget: () => sheet(L('ويدجت على الشاشة الرئيسية', 'Home Screen widget'), `<p class="mut">${L('أقرب تجديدات والفاضل معاك، من غير ما تفتح التطبيق. أي حد يشوف شاشة موبايلك هيشوفها.', 'Your next renewals and what is left, without opening the app. Anyone who sees your screen can see it.')}</p>
    <h3>${L('آيفون', 'iPhone')}</h3><div class="glass">${[L('نزّل تطبيق Scriptable المجاني من App Store', 'Get the free Scriptable app from the App Store'), L('دوس «انسخ كود الويدجت» تحت', 'Tap “Copy widget code” below'), L('افتح Scriptable، دوس +، والصق الكود، وسميه فكرني', 'Open Scriptable, tap +, paste the code and name it Fakkarni'), L('من الشاشة الرئيسية ضيف ويدجت Scriptable، ودوس عليه مطولا، واختار فكرني من Script', 'Add a Scriptable widget to your Home Screen, hold it, and pick Fakkarni under Script')].map((t, k) => `<div class="flex" style="padding:9px 0"><span class="ibx">${k + 1}</span><span class="g">${t}</span></div>`).join('')}</div>
    <button type="button" class="btn" data-act="wcopy">${L('انسخ كود الويدجت', 'Copy widget code')}</button><div class="note">${L('الكود فيه مفتاحك، ماتبعتوش لحد.', 'The code holds your key. Do not share it.')}</div>
    ${V.S.widget ? `<button type="button" class="btn gh sm" data-act="woff">${L('اقفل ويدجت الآيفون', 'Turn off the iPhone widget')}</button>` : ''}
    <h3>${L('أندرويد', 'Android')}</h3><div class="note">${L('من تطبيق فكرني: دوس مطولا على الشاشة الرئيسية، واختار ويدجت، وبعدها فكرني.', 'With the Fakkarni app: hold your home screen, choose Widgets, then Fakkarni.')}</div>`),
  wcopy: async () => {
    // Safari بيسمح بالنسخ بس لو بدأ مع الدوسة نفسها، فبنديله النص كوعد
    const code = (async () => {
      const w = V.S.widget || newWidget(); await syncWidget(w, widgetData(), true); if (!V.S.widget) saveS({ widget: w });
      const r = await fetch('/widget-iphone.js'); if (!r.ok) throw new ApiError(r.status);
      return (await r.text()).replace('__URL__', location.origin).replace('__ID__', w.id).replace('__KEY__', w.key);
    })();
    try {
      if (window.ClipboardItem && navigator.clipboard?.write) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': code.then((t) => new Blob([t], { type: 'text/plain' })) })]);
      else await navigator.clipboard.writeText(await code);
      toast(L('اتنسخ، الصقه في Scriptable', 'Copied. Paste it in Scriptable'));
    } catch (e) { const t = await code.catch(() => null); if (t) sheet(L('كود الويدجت', 'Widget code'), `<div class="note">${L('حدد الكود كله وانسخه.', 'Select all and copy.')}</div><textarea readonly rows="8" dir="ltr">${esc(t)}</textarea>`); else toast(errText(e)); }
  },
  woff: async () => { try { await dropWidget(); saveS({ widget: undefined }); close(); toast(L('الويدجت اتقفل', 'Widget turned off')); } catch (e) { toast(errText(e)); } },
  install: () => sheet(L('فكرني على الآيفون', 'Fakkarni on iPhone'), `<div class="glass">${[[L('افتح اللينك ده في Safari', 'Open this page in Safari')], [L('دوس زرار المشاركة (المربع اللي فيه سهم لفوق)', 'Tap Share (the square with an arrow)')], [L('اختار «إضافة إلى الشاشة الرئيسية»', 'Choose “Add to Home Screen”')], [L('افتح فكرني من الأيقونة وادخل بحسابك', 'Open Fakkarni from its icon and sign in')], [L('من حسابي، التذكيرات، دوس «اسمح بالإشعارات»', 'In Account, Reminders, tap “Allow notifications”')]].map(([t], k) => `<div class="flex" style="padding:10px 0"><span class="ibx">${k + 1}</span><span class="g">${t}</span></div>`).join('')}</div>`),
  allow: async () => { const ok = await N.askNotify(); if (ok && !N.native) await syncPush(reminders(), true); else plan(); if (ok) A.rem(); else toast(L('الإشعارات مقفولة من إعدادات الجهاز', 'Notifications are blocked in settings')); },
  pin: async () => { const has = await pin.get(); sheet(L('قفل التطبيق', 'App lock'), `<p class="mut">${L('4 أرقام على الجهاز ده بس. لو نسيته، ادخل بالباسورد.', 'A 4-digit PIN for this device only. If you forget it, sign in with your password.')}</p>${F(L('الرقم الجديد', 'New PIN'), '<input name="p" type="password" inputmode="numeric" maxlength="4" autocomplete="off" dir="ltr">')}${submitBtn()}${has ? `<button type="button" class="btn rd sm" data-act="pinoff">${L('شيل القفل', 'Remove lock')}</button>` : ''}`, async (f) => { const p = C.digits(f.p); must(/^\d{4}$/.test(p), L('اكتب 4 أرقام', 'Enter 4 digits')); await pin.set(p); close(); toast(L('القفل اتفعل', 'Lock is on')); }); },
  pinoff: async () => { await pin.set(null); close(); toast(L('القفل اتشال', 'Lock removed')); },
  pass: () => sheet(L('تغيير الباسورد', 'Change password'), `${passIn('o', L('الباسورد الحالي', 'Current password'))}${passIn('n', L('الباسورد الجديد', 'New password'), 'new-password')}<small>${L('هتخرج من الأجهزة التانية، والكود القديم هيبطل.', 'Other devices sign out and the old code stops working.')}</small>${submitBtn()}`, async (f) => { goodPass(f.n); codeView(await store.changePassword(f.o, f.n), () => toast(L('الباسورد اتغير', 'Password changed'))); }),
  export: () => sheet(L('تنزيل بياناتك', 'Download your data'), `<div class="note w">${L('الملفات دي مش متشفرة، خلي بالك هتحفظها فين.', 'These files are not encrypted. Mind where you keep them.')}</div><button class="btn gh" data-act="csv">${i('file-csv')} ${L('المصروفات (Excel)', 'Expenses (Excel)')}</button><button class="btn gh" data-act="json">${i('download-simple')} ${L('نسخة كاملة', 'Full copy')}</button><button class="btn gh" data-act="import">${i('upload-simple')} ${L('رجّع نسخة كاملة', 'Restore a full copy')}</button><input type="file" id="imp" accept=".json,application/json" hidden>`),
  csv: () => { const q = (s) => { let t = String(s ?? ''); if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = `'${t}`; return `"${t.replaceAll('"', '""')}"`; }; N.saveFile(`fakkarni-${today}.csv`, 'text/csv', `\ufeff${[[L('التاريخ', 'Date'), L('المبلغ', 'Amount'), L('العملة', 'Currency'), L('النوع', 'Category'), L('ملاحظة', 'Note'), V.S.base], ...[...V.exps].sort((a, b) => (a.d < b.d ? -1 : 1)).map((e) => [e.d, e.amt, e.cur, cat(e.cat).n, e.note, V.expBase(e).toFixed(2)])].map((r) => r.map(q).join(',')).join('\r\n')}`); },
  json: () => N.saveFile(`fakkarni-${today}.json`, 'application/json', JSON.stringify({ app: 'fakkarni', ...store.state })),
  import: () => { const f = $('#imp'); f.onchange = async () => { try { const j = JSON.parse(await f.files[0].text()); must(j.app === 'fakkarni' && j.recs && typeof j.recs === 'object'); const good = Object.entries(j.recs).filter(([k, r]) => r && typeof r === 'object' && r.id === k && /^[\w-]+$/.test(k) && Number.isFinite(r.u) && !r.del && sane(r)); store.put(...good.filter(([k]) => !rec(k) || rec(k).del || rec(k).u < j.recs[k].u).map(([, r]) => ({ ...r }))); close(); toast(L('النسخة رجعت', 'Copy restored')); } catch { toast(L('الملف ده مش نسخة من فكرني', 'That is not a Fakkarni copy')); } }; f.click(); },
  destroy: () => sheet(L('مسح الحساب', 'Delete account'), `<div class="note w">${L('كل بياناتك هتتمسح من السيرفر والجهاز ده، ومش هترجع. لو عايز نسخة نزّلها الأول.', 'All your data is removed from the server and this device for good. Download a copy first if you want one.')}</div>${passIn('p', L('الباسورد للتأكيد', 'Password to confirm'))}<button class="btn rd">${L('امسح حسابي نهائي', 'Delete my account')}</button>`, async (f) => { await store.destroy(f.p); N.schedule([]); N.setWidget(null); await dropPush().catch(() => {}); close(); auth('in'); toast(L('حسابك اتمسح', 'Account deleted')); }),
  logout: async () => { try { await dropPush().catch(() => {}); await store.logout(); N.schedule([]); N.setWidget(null); auth('in'); } catch { toast(L('فيه تعديلات لسه ماترفعتش. افتح النت وجرب تاني.', 'Some changes are not uploaded yet. Go online and try again.')); } },
  copy: async (c) => { try { await navigator.clipboard.writeText(c); toast(L('اتنسخ', 'Copied')); } catch { toast(L('مقدرتش أنسخ، اكتبه بإيدك', 'Could not copy, write it down')); } },
  auth: (k) => auth(k), langauth: () => { setLang(lang === 'ar' ? 'en' : 'ar', false); auth(auth.mode); },
  key: (k) => typePin(k), forgot: async () => { await local.set('needpw', store.email); locked = false; store.key = null; auth('in', store.email); },
};
// نسخة بايظة ماتكسرش التطبيق
const isD = (v) => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v), isN = (v) => Number.isFinite(v) && Math.abs(v) < 1e12, isC = (v) => /^[A-Z]{3}$/.test(v);
const sane = (r) => ['d', 'next', 'end', 'due', 'payD'].every((k) => r[k] === undefined || r[k] === null || isD(r[k])) && (r.cur === undefined || isC(r.cur)) && ({
  settings: () => r.id === 'settings' && isC(r.base) && r.start >= 1 && r.start <= 28 && isN(r.adj) && typeof r.budgets === 'object' && ['ar', 'en'].includes(r.lang), exp: () => isN(r.amt) && r.cur && isD(r.d), inc: () => isN(r.amt) && r.cur && isD(r.d), dep: () => isN(r.amt) && isD(r.d),
  ren: () => isN(r.amt) && r.cur && isD(r.next) && ((r.cyc?.u === 'once') || (['day', 'week', 'month', 'year'].includes(r.cyc?.u) && Number.isInteger(r.cyc.n) && r.cyc.n > 0)), gold: () => isN(r.g) && isN(r.k) && r.cur, cash: () => isN(r.amt) && r.cur, goal: () => isN(r.target) && r.cur, debt: () => isN(r.amt) && r.cur }[r.t]?.() ?? false);
async function askOnce() { if ((N.native || (pushable() && (!isIOS || installed()) && Notification.permission === 'default')) && !(await N.canNotify()) && !localStorage.getItem('fk-asked')) { localStorage.setItem('fk-asked', '1'); if (N.native) { if (await N.askNotify()) plan(); } else A.rem(); } }

// ================= التذكيرات =================
const reminders = () => {
  const out = [], h = V.S.hour ?? 10, now = Date.now(), at = (d) => { const [y, mo, da] = d.split('-').map(Number); return new Date(y, mo - 1, da, h); };
  const lbl = (n) => (n === 0 ? L('النهارده', 'today') : n === 1 ? L('بكرة', 'tomorrow') : n === 2 ? L('بعد يومين', 'in 2 days') : L(`بعد ${n} ${n <= 10 ? 'أيام' : 'يوم'}`, `in ${n} days`));
  for (const r of V.active) for (const d of C.occurrences(r, today, C.addDays(today, 200)).slice(0, 4)) {
    const first = d === r.next, days = new Set([...(r.rem || []), ...(r.kill && first ? [1, 3] : [])]);
    for (const n of days) { const t = at(C.addDays(d, -n)); if (t.getTime() > now) out.push({ at: t, title: r.kill && first ? L(`الغي ${r.name}`, `Cancel ${r.name}`) : `${r.name} ${lbl(n)}`, body: r.trial && first ? L('التجربة المجانية هتخلص', 'The free trial is ending') : r.amt ? mt(r.amt, r.cur) : L('ميعاد التجديد', 'Renewal date') }); }
  }
  for (const d of V.debts) if (d.left && d.due) for (const n of [0, 1]) { const t = at(C.addDays(d.due, -n)); if (t.getTime() > now) out.push({ at: t, title: d.dir === 'me' ? L(`سداد ${d.who} ${lbl(n)}`, `Pay ${d.who} ${lbl(n)}`) : L(`ليك فلوس عند ${d.who} ${lbl(n)}`, `${d.who} owes you, due ${lbl(n)}`), body: mt(d.left, d.cur) }); }
  return out.sort((a, b) => a.at - b.at);
};
let planT; function plan() { clearTimeout(planT); planT = setTimeout(() => { if (!store.state || !store.key) return; const l = reminders(); if (N.native) N.schedule(l); else syncPush(l).catch(() => {}); if (N.native) N.setWidget(widgetData()); if (V.S.widget) syncWidget(V.S.widget, widgetData()).catch(() => {}); }, N.native ? 600 : 2500); }
const widgetData = () => ({ lang, left: V.now.income ? mt(V.remaining, V.S.base) : '', upto: V.now.to, list: V.active.flatMap((r) => C.occurrences(r, '0000-01-01', C.addDays(today, 60)).slice(0, 4).map((d) => ({ n: r.name.slice(0, 40), d, a: r.amt ? mt(r.amt, r.cur) : '' }))).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)).slice(0, 12) });
async function webNotify() {
  if (N.native || pushable() || !(await N.canNotify()) || localStorage.getItem('fk-day') === today) return;
  const l = V.active.filter((r) => { const n = C.diffDays(today, r.next); return n <= 0 || (r.rem || []).includes(n); }); localStorage.setItem('fk-day', today); if (!l.length) return;
  const reg = await navigator.serviceWorker?.ready; reg?.showNotification(L('فكرني', 'Fakkarni'), { body: l.map((r) => `${r.name}: ${when(r.next)}`).join('\n'), icon: '/img/icon-192.png', tag: 'due', dir: lang === 'ar' ? 'rtl' : 'ltr' });
}

// ================= الدخول =================
const ERR = () => ({ email_taken: L('الإيميل ده مسجل قبل كده، ادخل بيه', 'That email already has an account'), wrong_login: L('الإيميل أو الباسورد غلط', 'Wrong email or password'), wrong_password: L('الباسورد غلط', 'Wrong password'), wrong_code: L('الإيميل أو الكود غلط', 'Wrong email or code'), too_many: L('محاولات كتير، استنى ربع ساعة', 'Too many tries. Wait 15 minutes'), offline: L('مفيش اتصال بالسيرفر', 'Cannot reach the server'), login: L('ادخل تاني', 'Sign in again'), too_big: L('البيانات كبيرة أوي', 'Too much data') });
const errText = (e) => (e instanceof Bad ? e.message : ERR()[e instanceof ApiError ? e.message : ''] || L('حصلت مشكلة، جرب تاني', 'Something went wrong. Try again'));
function auth(mode, email = '') {
  auth.mode = mode; const up = mode === 'up', rc = mode === 'rec', lockMail = email && mode === 'in';
  app.innerHTML = `<div class="auth"><div class="logo"><img src="/emoji/1f514.webp" alt=""><h1>${L('فكرني', 'Fakkarni')}</h1><p class="mut">${L('مصروفاتك وتجديداتك ودهبك وتحويشك في مكان واحد', 'Your spending, renewals, gold and savings in one place')}</p></div>
  <form class="glass pad" novalidate>${lockMail ? `<div class="note">${L('ادخل تاني عشان نكمل. أي حاجة ماترفعتش هتفضل موجودة.', 'Sign in again to continue. Unsynced changes are kept.')}</div>` : ''}${up ? F(L('اسمك', 'Your name'), text('name', '', 'autocomplete="given-name"')) : ''}${F(L('الإيميل', 'Email'), `<input name="email" type="email" autocomplete="username" dir="ltr" value="${esc(email)}" ${lockMail ? 'readonly' : ''}>`)}${rc ? F(L('كود الاسترجاع', 'Recovery code'), '<input name="code" dir="ltr" autocomplete="off" autocapitalize="characters">') : ''}${passIn('pass', rc ? L('باسورد جديد', 'New password') : L('الباسورد', 'Password'), up || rc ? 'new-password' : 'current-password')}
  ${up ? `<div class="two">${F(L('العملة', 'Currency'), curSel('base', C.homeCur()))}${F(L('مرتبك (اختياري)', 'Income (optional)'), '<input name="sal" inputmode="decimal" placeholder="0">')}</div><small>${L('بياناتك بتتشفر على جهازك قبل ما تتحفظ، ومحدش غيرك يقدر يقراها.', 'Your data is encrypted on your device before it is saved. Only you can read it.')}</small>` : ''}<div class="err" role="alert"></div>${submitBtn(up ? L('ابدأ مجانا', 'Start free') : rc ? L('رجّع حسابي', 'Recover') : L('دخول', 'Sign in'))}</form>
  <div>${mode !== 'in' ? `<button class="link" data-act="auth:in">${L('عندي حساب', 'I have an account')}</button>` : `<button class="link" data-act="auth:up">${L('حساب جديد', 'Create an account')}</button><button class="link" data-act="auth:rec" style="color:var(--mut)">${L('نسيت الباسورد', 'Forgot password')}</button>`}<button class="link" data-act="langauth" style="color:var(--mut)">${lang === 'ar' ? 'English' : 'العربية'}</button>${isIOS && !N.native && !installed() ? `<button class="link" data-act="install">${L('ضيفه لشاشة الآيفون', 'Add to your iPhone')}</button>` : ''}${meta.apk && !N.native && !isIOS ? `<a class="link" style="display:block" href="/download/fakkarni.apk" download>${L('نزّل تطبيق أندرويد', 'Get the Android app')}</a>` : ''}</div></div>`;
  onAuth = async (f) => {
    must(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim()), L('اكتب إيميل صحيح', 'Enter a valid email'));
    if (up) {
      goodPass(f.pass); must(f.name.trim(), L('اكتب اسمك', 'Enter your name')); const sal = f.sal ? amtOf(f.sal, true) : 0;
      const code = await store.signup(f.email, f.pass, [{ id: 'settings', t: 'settings', name: f.name.trim(), base: f.base, start: 1, budgets: {}, adj: 1, lang }, ...(sal ? [{ id: id(), t: 'inc', name: L('المرتب', 'Salary'), amt: sal, cur: f.base, monthly: true, d: C.period(C.localISO()).from }] : [])]);
      start(); codeView(code);
    } else if (rc) { goodPass(f.pass); await store.recover(f.email, f.code, f.pass); start(); } else { await store.login(f.email, f.pass); start(); }
  };
}
let onAuth = null;

// ================= القفل =================
let locked = false, typed = '', hiddenAt = 0;
async function lock() { if (!store.state || !(await pin.get())) return false; locked = true; typed = ''; guard = null; close(); drawPin(); return true; }
function drawPin(msg = '') { app.innerHTML = `<div class="auth"><div class="logo">${em('1f512', 84).replace('style="', 'style="margin:auto;')}<h3>${msg || L('اكتب الرقم السري', 'Enter your PIN')}</h3></div><div class="dots">${[0, 1, 2, 3].map((k) => `<i class="${k < typed.length ? 'on' : ''}"></i>`).join('')}</div><div class="pins">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, 'x'].map((k) => (k === '' ? '<span></span>' : `<button data-act="key:${k}">${k === 'x' ? i('caret-left') : k}</button>`)).join('')}</div><button class="link" data-act="forgot">${L('نسيته؟ ادخل بالباسورد', 'Forgot it? Use your password')}</button></div>`; }
let fails = 0;
async function typePin(k) {
  if (!locked || typed.length === 4) return; typed = k === 'x' ? typed.slice(0, -1) : typed + k; drawPin(); if (typed.length < 4) return;
  if (await pin.check(typed)) { locked = false; fails = 0; start(); } else if (++fails >= 5) { fails = 0; A.forgot(); } else { typed = ''; drawPin(L('الرقم غلط', 'Wrong PIN')); }
}

// ================= التشغيل =================
async function loadRates() {
  try { const r = await api('GET', 'rates'); if (r.gold || r.fx) { ratesData = r; await local.set('rates', r); } } catch { ratesData ||= await local.get('rates').catch(() => null); }
}
function start() {
  local.get('needpw').then((n) => { if (n) { pin.set(null); local.set('needpw', null); } });
  document.body.style.overflow = ''; tab = location.hash === '#ren' ? 'ren' : 'home'; render(false); plan(); webNotify();
  store.sync(); loadRates().then(() => { if (!locked && store.state) { render(); plan(); } });
}
store.onchange = (w) => { if (locked || !store.state || !store.key) return; render(); if (w !== 'status') plan(); };
store.onexpired = () => { if (!locked) { guard = null; close(); auth('in', store.email); } };

document.addEventListener('click', async (e) => {
  const p = e.target.closest('[data-pick]');
  if (p) { const f = p.closest('form'), n = p.dataset.pick; f.elements[n].value = p.dataset.val; f.querySelectorAll(`[data-pick="${n}"]`).forEach((x) => x.classList.toggle('on', x === p)); if (n === 'img') $('[data-act=photo]')?.classList.remove('on'); return; }
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  const [k, ...rest] = b.dataset.act.split(':'); e.preventDefault();
  try { await A[k]?.(rest.join(':') || undefined, b); } catch (err) { const box = $('.sheet .err'); if (box) box.textContent = errText(err); else toast(errText(err)); if (!(err instanceof Bad || err instanceof ApiError)) console.error(err); }
});
document.addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target, h = f.closest('.sheet') ? onSubmit : onAuth, box = $('.err', f), btn = $('.btn:not([type=button])', f); if (!h || btn?.disabled) return;
  const fd = new FormData(f); box.textContent = ''; if (btn) btn.disabled = true;
  try { await h(Object.fromEntries(fd), fd); } catch (err) { box.textContent = errText(err); box.scrollIntoView({ block: 'nearest' }); if (!(err instanceof Bad || err instanceof ApiError)) console.error(err); } finally { if (btn?.isConnected) btn.disabled = false; }
});
document.addEventListener('input', (e) => { if (e.target.name === 'q' && $('#brands')) $('#brands').innerHTML = brandGrid(e.target.value, $('.sheet [name=ic]').value); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetRoot.firstChild) close(); if (locked && /^\d$/.test(e.key)) typePin(e.key); if (locked && e.key === 'Backspace') typePin('x');
  if (e.key === 'Tab' && sheetRoot.firstChild) { const l = [...sheetRoot.querySelectorAll('button,input:not([type=hidden]):not([hidden]),select,a')].filter((x) => x.offsetParent), a = l[0], z = l.at(-1); if (e.shiftKey ? document.activeElement === a || document.activeElement.classList.contains('sheet') : document.activeElement === z) { e.preventDefault(); (e.shiftKey ? z : a)?.focus(); } } });
document.addEventListener('pointermove', chartTip); document.addEventListener('pointerdown', chartTip);
function chartTip(e) { const c = e.target.closest?.('.chart'); document.querySelectorAll('.chart .tip').forEach((t) => { if (t.parentNode !== c) t.style.opacity = 0; }); if (!c) return; const p = JSON.parse(c.dataset.pts), r = c.getBoundingClientRect(), k = Math.max(0, Math.min(p.length - 1, Math.round((e.clientX - r.left) / r.width * (p.length - 1)))), t = $('.tip', c); t.textContent = `${date(p[k][0], { day: 'numeric', month: 'short' })}: ${nf(p[k][1], 0)}`; t.style.left = `${Math.max(14, Math.min(86, k / (p.length - 1) * 100))}%`; t.style.opacity = 1; }
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { hiddenAt = Date.now(); if (store.dirty) store.sync(); return; }
  if (locked || !store.state || !store.key) return; if (Date.now() - hiddenAt > 60e3 && await lock()) return;
  if (!sheetRoot.firstChild) render(); store.sync(); loadRates().then(() => { if (!locked && !sheetRoot.firstChild) render(); });
});
addEventListener('online', () => store.sync());
N.onBack(() => { if (sheetRoot.firstChild) { close(); return true; } if (store.key && !locked && tab !== 'home') { go('home'); return true; } return false; });

(async () => {
  setLang(lang, false);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
  api('GET', 'meta').then((r) => { meta = r; if (auth.mode && !store.key) auth(auth.mode); }).catch(() => {});
  ratesData = await local.get('rates').catch(() => null);
  let ok = false; try { ok = await store.resume(); } catch (e) { console.error(e); }
  const need = ok && await local.get('needpw'); if (need) { store.key = null; return auth('in', need); }
  if (!ok) return auth(new URLSearchParams(location.search).has('new') ? 'up' : 'in');
  if (!(await lock())) start();
})();
