import { esc, ic, $, $$, lang, T, L, setLang, fmt, hm, dayName, DAYS, isoIn, mins, city, zones, face, api, say, applyDesign, coverUrl, PLACE, phoneField, dialOf } from '/ui.js';

const [, kind, slug] = location.pathname.split('/');
const params = new URLSearchParams(location.search);
const page = $('#page');
const S = { cfg: null, type: null, booking: null, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || '', month: null, data: null, day: null, start: null, step: 'pick', draft: {}, mins: 0, key: '' };
const preview = params.get('preview') === '1', embed = params.get('embed') === '1';
if (embed) document.documentElement.classList.add('embed');
const cover = (c) => { S.cover = c; $('#bg').style.backgroundImage = `url("${coverUrl(c)}")`; };
// A meeting type may carry its own look. Otherwise the company's look is used.
const look = (t) => { S.look = { ...(t && t.design && t.design.own ? t.design : S.cfg.design) }; if (embed) S.look.layout = 'center'; applyDesign(S.look); };
const keep = () => { const p = new URLSearchParams(); if (params.get('lang')) p.set('lang', params.get('lang')); for (const k of ['source', 'utm_source']) if (params.get(k)) p.set('source', params.get(k)); return p; };
const to = (path, extra = {}) => { const p = keep(); for (const [k, v] of Object.entries(extra)) p.set(k, v); const s = p.toString(); return path + (s ? `?${s}` : ''); };

const shell = (left, right) => {
  page.innerHTML = `${S.cfg.demo ? `<div class="demo">${T('نسخة تجريبية ببيانات وهمية، ولا تُرسل أي رسائل', 'Demo with made-up data. No emails are sent')}</div>` : ''}<div class="top"><span class="logo"><img src="${esc(S.cfg.logo || '/img/logo.png')}" alt="${esc(S.cfg.company)}"></span>
    ${S.look.hide_lang ? '' : `<button class="lang row" data-act="lang">${ic('languages')}${T('English', 'العربية')}</button>`}</div>
    <div class="wrap"><section class="who">${L(S.look, 'welcome') ? `<div class="kick">${esc(L(S.look, 'welcome'))}</div>` : ''}${left}${L(S.look, 'note') ? `<div class="foot">${esc(L(S.look, 'note'))}</div>` : ''}</section><section class="panel" id="panel">${right}</section></div>`;
};
const place = (p) => [PLACE[p.kind][0], p.detail || (p.kind === 'meet' ? T('Google Meet، يصلك الرابط بعد الحجز', 'Google Meet, link sent after booking') : T(PLACE[p.kind][1], PLACE[p.kind][2]))];
const names = (list) => list.map((p) => L(p, 'name')).join(T('، ', ', '));

function about(t, hosts, title) {
  const one = hosts.length === 1;
  return `${S.look.hide_people ? '' : `<div class="stack">${hosts.slice(0, 6).map((h) => face(h, one ? 104 : 76)).join('')}</div>`}<h1>${title}</h1>
    ${one && L(hosts[0], 'title') ? `<div class="soft">${esc(L(hosts[0], 'title'))}</div>` : ''}<div class="about">${esc(L(t, 'about'))}</div>
    <div class="facts"><span class="row">${ic('clock')}${[t.mins, ...t.durations].sort((a, b) => a - b).map(mins).join(T(' أو ', ' or '))}</span>${t.places.map(place).map(([i, text]) => `<span class="row">${ic(i)}${esc(text)}</span>`).join('')}
    ${t.approval ? `<span class="row">${ic('hourglass')}${T('نؤكد الموعد بعد مراجعة طلبك', 'We confirm after reviewing your request')}</span>` : ''}
    ${t.kind === 'group' ? `<span class="row">${ic('users')}${T(`اجتماع جماعي حتى ${t.capacity} شخصاً`, `Group session for up to ${t.capacity} people`)}</span>` : ''}</div>`;
}
function headline(t) {
  if (t.kind === 'round' && t.hosts.length > 1) return esc(L(t, 'name'));
  if (t.kind === 'collective' || t.kind === 'group') return esc(L(t, 'name'));
  return T(`اجتماعك مع<br>${esc(L(t.hosts[0], 'name'))}`, `Your meeting with<br>${esc(L(t.hosts[0], 'name'))}`);
}

// ---- choosing a time
async function load(month, seek) {
  S.data = null; S.failed = null; draw();
  const p = new URLSearchParams({ month, tz: S.tz }); if (seek) p.set('seek', '1'); if (params.get('with')) p.set('with', params.get('with')); if (S.booking) p.set('token', S.booking.token); else { if (S.mins) p.set('mins', S.mins); if (S.key) p.set('key', S.key); if (preview) p.set('preview', '1'); }
  const ask = S.ask = (S.ask || 0) + 1;
  try {
    const d = await api(`/p/slots/${S.type.slug}?${p}`); if (ask !== S.ask) return;
    S.data = d; S.month = d.month; if (!d.days[S.day]) S.day = Object.keys(d.days)[0] || null;
    S.wait = false; if (!S.day || !d.days[S.day].some((x) => x.t === S.start)) S.start = null;
  } catch (e) { if (ask !== S.ask) return; S.failed = say(e); }
  draw();
}
function picker() {
  if (S.failed) return `<div class="empty"><p class="err" style="justify-content:center">${ic('circle-alert')}${esc(S.failed)}</p><button class="btn alt" data-act="retry" style="margin-top:16px">${T('حاول مرة أخرى', 'Try again')}</button></div>`;
  if (!S.data) return `<div class="spin" role="status" aria-label="${T('جارٍ تحميل المواعيد', 'Loading times')}"></div>`;
  const { month, first, last, days, full } = S.data, [y, m] = month.split('-').map(Number), mid = Date.UTC(y, m - 1, 15), lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const heads = DAYS.map((d) => `<span>${d}</span>`).join('');
  const cells = Array.from({ length: n }, (_, i) => { const d = `${month}-${String(i + 1).padStart(2, '0')}`; return days[d] ? `<button data-day="${d}" aria-pressed="${d === S.day}" aria-label="${dayName(Date.parse(`${d}T12:00Z`), 'UTC')}">${i + 1}</button>` : full.includes(d) ? `<button class="full" data-wait="${d}" aria-pressed="${S.wait && S.day === d}" aria-label="${dayName(Date.parse(`${d}T12:00Z`), 'UTC')}${T('، مكتمل', ', full')}">${i + 1}</button>` : `<i>${i + 1}</i>`; }).join('');
  const list = S.day && !S.wait ? days[S.day] : [], t = S.type;
  const pills = !S.booking && t.durations.length ? `<div class="pills" role="group" aria-label="${T('المدة', 'Length')}">${[t.mins, ...t.durations].sort((a, b) => a - b).map((m) => `<button class="pill" data-act="mins" data-v="${m}" aria-pressed="${m === (S.mins || t.mins)}">${ic('clock')}${mins(m)}</button>`).join('')}</div>` : '';
  return `${pills}<div class="row sp"><h2>${fmt(mid, { timeZone: 'UTC', month: 'long', year: 'numeric' })}</h2><div class="arrows">
      <button data-act="prev" ${month <= first ? 'disabled' : ''} aria-label="${T('الشهر السابق', 'Previous month')}">${ic('chevron-right', 'flip')}</button><button data-act="next" ${month >= last ? 'disabled' : ''} aria-label="${T('الشهر التالي', 'Next month')}">${ic('chevron-left', 'flip')}</button></div></div>
    <div class="cal">${heads}${'<i></i>'.repeat(lead)}${cells}</div>
    <div class="row sp daybar"><h3>${S.day ? dayName(Date.parse(`${S.day}T12:00Z`), 'UTC') : T('لا توجد مواعيد متاحة هذا الشهر', 'No open times this month')}</h3>
      <label class="tz">${ic('globe')}<select id="tz" aria-label="${T('التوقيت', 'Time zone')}">${zones(S.tz)}</select></label></div>
    ${S.wait ? waitForm() : ''}<div class="times" ${S.wait ? 'hidden' : ''}>${list.map((x) => `<button class="t" data-start="${x.t}" aria-pressed="${x.t === S.start}">${hm(x.t, S.tz)}${x.seats ? `<small>${T(`متبقٍ ${x.seats}`, `${x.seats} left`)}</small>` : ''}</button>`).join('')}</div>
    <div class="go ${S.start ? 'on' : ''}" ${S.wait ? 'hidden' : ''}>${S.error ? `<p class="err" role="alert" style="margin-bottom:10px">${ic('circle-alert')}${esc(S.error)}</p>` : ''}
    <button class="btn wide" data-act="${S.booking ? 'move' : 'form'}" ${S.start ? '' : 'disabled'}>${S.start ? (S.booking ? T('تغيير الموعد إلى ', 'Move to ') : T('متابعة الحجز ', 'Continue with ')) + hm(S.start, S.tz) : T('اختر الوقت', 'Pick a time')}</button>
    ${S.booking ? `<button class="btn alt wide" data-act="stay" style="margin-top:10px">${T('إبقاء موعدي كما هو', 'Keep my current time')}</button>` : ''}</div>`;
}

// ---- client details
const field = (id, label, extra = '', full = '') => `<label class="${full}"><span class="lb">${label}</span><input class="in" name="${id}" value="${esc(S.draft[id])}" ${extra}></label>`;
const opt = ` ${T('(اختياري)', '(optional)')}`;
const waitForm = () => (S.waited === S.day ? `<p class="chosen" role="status">${T('تم. سنراسلك إذا توفر وقت في هذا اليوم.', 'Done. We will write to you if a time opens on this day.')}</p>` : `<form class="form" id="wait" novalidate><p class="full soft">${T('هذا اليوم مكتمل. اترك بريدك وسنبلغك إذا توفر وقت.', 'This day is full. Leave your email and we will tell you if a time opens.')}</p>${field('name', T('اسمك', 'Your name'), 'autocomplete="name" maxlength="100"')}${field('email', T('البريد الإلكتروني', 'Email'), 'type="email" dir="ltr" autocomplete="email" maxlength="200"')}
  <div class="trap" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div><div class="full"><p class="err" role="alert" hidden style="margin-bottom:10px">${ic('circle-alert')}<span></span></p><button class="btn wide">${ic('bell')}${T('أبلغوني', 'Tell me')}</button></div></form>`);
const stars = (name, v) => `<span class="stars">${[1, 2, 3, 4, 5].map((n) => `<label class="${n <= v ? 'on' : ''}"><input type="radio" name="${name}" value="${n}" ${n === +v ? 'checked' : ''} aria-label="${n} ${T('من 5', 'of 5')}">${ic('star')}</label>`).join('')}</span>`;
function ask(q, i) {
  const n = `q${i}`, v = S.draft[n] || '', name = esc(L(q, 'label')) + (q.required ? '' : opt), lb = `<span class="lb">${name}</span>`, text = (o) => esc(lang === 'en' ? o.en || o.ar : o.ar), wrap = `data-q="${i}" ${shown(i) ? '' : 'hidden'}`;
  if (q.kind === 'choice') return q.options.length <= 4 ? `<fieldset class="full" ${wrap}><legend class="lb">${name}</legend><div class="radio">${q.options.map((o) => `<label><input type="radio" name="${n}" value="${esc(o.ar)}" ${o.ar === v ? 'checked' : ''}>${text(o)}</label>`).join('')}</div></fieldset>` : `<label class="full" ${wrap}>${lb}<select class="in" name="${n}"><option value="">${T('اختر', 'Choose')}</option>${q.options.map((o) => `<option value="${esc(o.ar)}" ${o.ar === v ? 'selected' : ''}>${text(o)}</option>`).join('')}</select></label>`;
  if (q.kind === 'multi') return `<fieldset class="full" ${wrap}><legend class="lb">${name}</legend><div class="radio">${q.options.map((o) => `<label><input type="checkbox" name="${n}" value="${esc(o.ar)}" ${[].concat(v).includes(o.ar) ? 'checked' : ''}>${text(o)}</label>`).join('')}</div></fieldset>`;
  if (q.kind === 'rating') return `<fieldset class="full" ${wrap}><legend class="lb">${name}</legend>${stars(n, v)}</fieldset>`;
  if (q.kind === 'consent') return `<label class="full tick" ${wrap}><input type="checkbox" name="${n}" value="yes" ${v ? 'checked' : ''}><span>${name}</span></label>`;
  if (q.kind === 'long') return `<label class="full" ${wrap}>${lb}<textarea class="in" name="${n}" maxlength="1000">${esc(v)}</textarea></label>`;
  const type = { number: 'type="number" step="any" dir="ltr"', date: 'type="date"', url: 'type="url" dir="ltr" placeholder="https://"' }[q.kind] || '';
  return `<label class="${['number', 'date'].includes(q.kind) ? '' : 'full'}" ${wrap}>${lb}<input class="in" name="${n}" maxlength="1000" value="${esc(v)}" ${type}></label>`;
}
const shown = (i) => { const w = S.type.questions[i].when; return !w || (shown(w.q) && [].concat(S.draft[`q${w.q}`] || []).includes(w.is)); };
function form() {
  const t = S.type, f = t.form || {}, call = ['phone', 'whatsapp'].includes(t.places[+S.draft.place || 0].kind), phone = call || f.phone === 'required';
  return `<button class="row soft" data-act="back" style="min-height:44px">${ic('arrow-right', 'flip')}${T('تغيير الوقت', 'Change the time')}</button>
    <div class="chosen"><b>${esc(L(t, 'name'))}${T('، ', ', ')}${mins(S.mins || t.mins)}</b><div>${dayName(S.start, S.tz)}${T('، ', ', ')}${hm(S.start, S.tz)}</div><div class="soft small">${T('بتوقيت', 'Time zone:')} ${esc(city(S.tz))}</div></div>
    <form class="form" id="form" novalidate>
      ${t.places.length > 1 ? `<fieldset class="full"><legend class="lb">${T('كيف نلتقي؟', 'How shall we meet?')}</legend><div class="radio">${t.places.map((p, i) => `<label><input type="radio" name="place" value="${i}" ${i === (+S.draft.place || 0) ? 'checked' : ''}>${ic(PLACE[p.kind][0])}<span>${esc(p.detail || T(PLACE[p.kind][1], PLACE[p.kind][2]))}</span></label>`).join('')}</div></fieldset>` : ''}
      ${field('name', T('اسمك', 'Your name'), 'autocomplete="name" maxlength="100" required')}${field('email', T('البريد الإلكتروني', 'Email'), 'type="email" dir="ltr" autocomplete="email" maxlength="200" required')}
      ${f.company === 'off' ? '' : field('company', T('الشركة', 'Company') + (f.company === 'required' ? '' : opt), 'autocomplete="organization" maxlength="120"')}${f.phone === 'off' && !t.places.some((p) => ['phone', 'whatsapp'].includes(p.kind)) ? '' : phoneField(`${T('رقم الجوال', 'Mobile number')}<span id="popt">${phone ? '' : opt}</span>`, S.draft.phone, S.draft.dial || dialOf(S.tz) || dialOf(S.cfg.country))}
      ${t.questions.map(ask).join('')}
      ${t.guests ? field('guests', T(`البريد الإلكتروني لمن سيحضر معك، حتى ${t.guests}، بينها فاصلة`, `Emails of people joining you, up to ${t.guests}, separated by commas`) + opt, 'dir="ltr" maxlength="900" placeholder="name@company.com, name2@company.com"', 'full') : ''}
      ${t.repeat_max > 1 ? `<label class="full"><span class="lb">${T('تكرار الموعد نفسه كل أسبوع', 'Repeat at the same time every week')}</span><select class="in" name="repeat"><option value="1">${T('مرة واحدة فقط', 'Just once')}</option>${Array.from({ length: t.repeat_max - 1 }, (_, i) => i + 2).map((n) => `<option value="${n}" ${+S.draft.repeat === n ? 'selected' : ''}>${T(n === 2 ? 'أسبوعين متتاليين' : n < 11 ? `${n} أسابيع متتالية` : `${n} أسبوعاً متتالياً`, `${n} weeks in a row`)}</option>`).join('')}</select></label>` : ''}
      <div class="trap" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div>
      <div class="full"><p class="err" role="alert" ${S.error ? '' : 'hidden'} style="margin-bottom:10px">${ic('circle-alert')}<span>${esc(S.error)}</span></p><button class="btn wide" ${preview ? 'disabled' : ''}>${t.approval ? T('إرسال الطلب', 'Send request') : T('تأكيد الحجز', 'Confirm booking')}</button></div></form>`;
}
function draw() { const p = $('#panel'); if (p) p.innerHTML = S.step === 'form' ? form() : picker(); }

// ---- after booking
function ticket() {
  const b = S.booking, off = b.status === 'cancelled', over = b.past && !off, ask = b.ended && b.ask_rating && ['confirmed', 'attended'].includes(b.status);
  document.title = L(b, 'type'); look(b); cover(b.cover);
  const icon = PLACE[b.location][0], th = b.thanks || {}, again = b.secret === 2 ? '' : `<a class="btn full" href="${esc(to(`/b/${b.type_slug}`))}">${T('احجز موعداً آخر', 'Book another time')}</a>`;
  const gcal = `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: L(b, 'type'), dates: [b.start, b.end].map((x) => new Date(x).toISOString().replace(/[-:]|\.\d{3}/g, '')).join('/'), details: b.join, location: b.where })}`;
  const hosts = b.people;
  shell(`${S.look.hide_people ? '' : `<div class="stack">${hosts.slice(0, 6).map((h) => face(h, hosts.length === 1 ? 104 : 76)).join('')}</div>`}<h1>${T('موعدك مع', 'Your meeting with')}<br>${esc(names(hosts))}</h1>`,
    S.step === 'move' ? '' : `<div class="done ${off ? 'off' : ''}">${ic(off ? 'calendar-x' : b.waiting ? 'hourglass' : 'check')}</div>
    <h2>${off ? T('تم إلغاء الموعد', 'This meeting was cancelled') : over ? T('انتهى هذا الموعد', 'This meeting has passed') : b.waiting ? T('وصلنا طلبك', 'We got your request') : T('تم حجز موعدك', 'You are booked')}</h2>
    ${!off && !over ? `<p class="soft">${b.waiting ? T('الوقت محجوز لك حتى نراجعه. سيظهر الرد في هذه الصفحة.', 'The time is held for you while we review it. The answer will show on this page.') : L(th, 'text') ? esc(L(th, 'text')) : b.mail ? T(`ستصلك التفاصيل على ${esc(b.email)}`, `Details are on their way to ${esc(b.email)}`) : T('احتفظ بهذه الصفحة، فمنها تدخل الاجتماع أو تغيّر الموعد.', 'Keep this page. Use it to join or change your meeting.')}</p>` : ''}
    <div class="ticket ${off || b.waiting ? 'pale' : ''}"><span>${esc(L(b, 'type'))}، ${mins(b.mins)}</span><b>${dayName(b.start, S.tz, true)}<br>${hm(b.start, S.tz)}</b><span class="small">${T('بتوقيت', 'Time zone:')} ${esc(city(S.tz))}</span></div>
    ${S.skipped ? `<p class="err" style="margin-bottom:16px">${ic('circle-alert')}${T('أسابيع لم يتوفر فيها الوقت نفسه: ', 'Weeks when this time was not free: ')}${S.skipped.map((x) => dayName(x, S.tz)).join(T('، ', ', '))}</p>` : ''}
    ${b.series.length > 1 ? `<div class="chosen" style="margin:0 0 16px"><b class="row">${ic('repeat')}${T('كل مواعيد السلسلة', 'All meetings in this series')}</b>${b.series.map((x) => `<a class="row sp" style="min-height:44px;${x.token === b.token ? 'font-weight:700;text-decoration:none' : ''}" href="${esc(to(`/m/${x.token}`))}"><span ${x.status === 'cancelled' ? 'style="text-decoration:line-through"' : ''}>${dayName(x.start, S.tz)}</span><span>${hm(x.start, S.tz)}</span></a>`).join('')}</div>` : ''}
    ${b.guests.length && !off ? `<p class="row soft" style="margin-bottom:16px">${ic('users')}<bdi dir="ltr">${esc(b.guests.join(', '))}</bdi></p>` : ''}
    ${ask ? `<form id="rate" class="chosen" style="margin:0 0 16px"><b>${b.rating ? T('شكراً على تقييمك', 'Thank you for your rating') : T('ما رأيك في الاجتماع؟', 'How was the meeting?')}</b><div>${stars('stars', b.rating)}</div><textarea class="in" name="note" maxlength="1000" placeholder="${T('هل تود إضافة شيء؟', 'Anything to add?')}" aria-label="${T('تعليق', 'Comment')}">${esc(b.rating_note)}</textarea><button class="btn" style="margin-top:10px">${T('إرسال التقييم', 'Send rating')}</button></form>` : ''}
    ${b.where ? `<p class="row" style="margin-bottom:16px">${ic(icon)}${esc(b.where)}</p>` : ''}${b.location === 'meet' && !b.join && !off && !over && !b.waiting ? `<p class="row soft" style="margin-bottom:16px">${ic('video')}${T('سيظهر رابط الاجتماع هنا قبل الموعد.', 'The meeting link will show here before the meeting.')}</p>` : ''}
    <p class="err" id="msg" role="alert" hidden></p>
    <div class="acts" id="acts">${off || over ? again : `${b.join ? `<a class="btn full wide" href="${esc(b.join)}" target="_blank" rel="noopener noreferrer">${ic('video')}${T('دخول الاجتماع', 'Join the meeting')}</a>` : ''}
      ${L(th, 'button') && !b.waiting ? `<a class="btn full" href="${esc(th.url)}" target="_blank" rel="noopener noreferrer">${ic('gift')}${esc(L(th, 'button'))}</a>` : ''}
      ${b.waiting ? '' : `<a class="btn alt" href="${esc(gcal)}" target="_blank" rel="noopener noreferrer">${ic('calendar-plus')}${T('تقويم Google', 'Google Calendar')}</a><a class="btn alt" href="/m/${esc(b.token)}/meeting.ics">${ic('calendar-plus')}${T('تقويم آخر', 'Other calendar')}</a>`}
      <button class="btn alt" data-act="resched">${ic('calendar-sync')}${T('تغيير الموعد', 'Reschedule')}</button><button class="btn alt" data-act="askcancel">${ic('calendar-x')}${T('إلغاء', 'Cancel')}</button>`}</div>`);
}
function askCancel() {
  $('#acts').innerHTML = `<label class="full"><span class="lb">${T('هل تود إخبارنا بالسبب؟ (اختياري)', 'Would you like to tell us why? (optional)')}</span><textarea class="in" id="why" maxlength="500"></textarea></label>
    <button class="btn bad" data-act="cancel">${T('إلغاء الموعد', 'Cancel the meeting')}</button><button class="btn alt" data-act="keep">${T('لا، إبقاؤه', 'No, keep it')}</button>`; $('#why').focus();
}

const act = {
  mins: (el) => { S.mins = +el.dataset.v; load(S.month); },
  lang: () => setLang(lang === 'en' ? 'ar' : 'en'), retry: () => load(S.month || isoIn(Date.now(), S.tz).slice(0, 7), true),
  prev: () => step(-1), next: () => step(1),
  form: () => { S.step = 'form'; S.error = ''; draw(); $('[name=name]').focus(); window.scrollTo({ top: $('#panel').offsetTop - 12 }); }, back: () => { stash(); S.step = 'pick'; S.error = ''; draw(); },
  resched: async () => { S.step = 'move'; S.error = ''; S.day = null; S.start = null; try { S.type = S.type || { slug: S.booking.type_slug }; ticket(); await load(isoIn(Date.now(), S.tz).slice(0, 7), true); } catch (e) { S.failed = say(e); draw(); } },
  stay: () => { S.step = 'pick'; ticket(); }, keep: () => ticket(), askcancel: askCancel,
  move: async (el) => { el.disabled = true; try { S.booking = { ...S.booking, ...await api(`/p/booking/${S.booking.token}/move`, 'POST', { start: S.start }) }; S.step = 'pick'; ticket(); window.scrollTo({ top: 0 }); } catch (e) { S.error = say(e); if (e.code === 'taken') await load(S.month); else draw(); } },
  cancel: async (el) => { el.disabled = true; try { S.booking = { ...S.booking, ...await api(`/p/booking/${S.booking.token}/cancel`, 'POST', { reason: $('#why').value }) }; ticket(); } catch (e) { const m = $('#msg'); m.hidden = false; m.textContent = say(e); el.disabled = false; } },
};
const step = (n) => { const [y, m] = S.month.split('-').map(Number); S.day = null; load(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)); };
const stash = () => { const f = $('#form'); if (!f) return; const d = new FormData(f); S.draft = Object.fromEntries(d); S.type.questions.forEach((q, i) => { if (q.kind === 'multi') S.draft[`q${i}`] = d.getAll(`q${i}`); }); };

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act],[data-day],[data-start],[data-wait],[data-opt]'); if (!el) return;
  if (el.dataset.wait) { S.day = el.dataset.wait; S.wait = true; S.start = null; draw(); $('.daybar').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
  if (el.dataset.opt) { const v = +el.dataset.opt; S.pick = S.pick.includes(v) ? S.pick.filter((x) => x !== v) : [...S.pick, v]; el.setAttribute('aria-pressed', S.pick.includes(v)); return; }
  if (el.dataset.day) { S.day = el.dataset.day; S.wait = false; S.start = null; S.error = ''; draw(); if (innerWidth <= 940) $('.daybar').scrollIntoView({ block: 'start', behavior: 'smooth' }); } else if (el.dataset.start) { S.start = +el.dataset.start; S.error = ''; const y = $('.times').scrollTop; draw(); $('.times').scrollTop = y; } else act[el.dataset.act](el);
});
document.addEventListener('change', (e) => {
  const st = e.target.closest('.stars'); if (st) $$('label', st).forEach((l, i) => l.classList.toggle('on', i < +e.target.value));
  if (e.target.closest('#form')) {
    stash(); $$('[data-q]').forEach((el) => { el.hidden = !shown(+el.dataset.q); });
    if (e.target.name === 'place') { const need = ['phone', 'whatsapp'].includes(S.type.places[+e.target.value].kind) || S.type.form.phone === 'required'; $('#popt').textContent = need ? '' : opt; }
  }
  if (e.target.id === 'tz') { S.tz = e.target.value; const s = S.start; if (s) S.day = isoIn(s, S.tz); load(S.day ? S.day.slice(0, 7) : S.month); } });
const showErr = (f, text) => { const p = $('.err', f); p.hidden = false; $('span', p).textContent = text; };
document.addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target, btn = $('.btn', f); btn.disabled = true; const d0 = Object.fromEntries(new FormData(f));
  if (f.id === 'wait') { try { await api(`/p/wait/${S.type.slug}`, 'POST', { ...d0, date: S.day, tz: S.tz, lang, key: S.key }); S.waited = S.day; draw(); } catch (x) { showErr(f, say(x)); btn.disabled = false; } return; }
  if (f.id === 'rate') { try { S.booking = { ...S.booking, ...await api(`/p/booking/${S.booking.token}/rate`, 'POST', { stars: +d0.stars, note: d0.note }) }; ticket(); } catch (x) { const m = $('#msg'); m.hidden = false; m.textContent = say(x); btn.disabled = false; } return; }
  if (f.id === 'vote') { try { S.poll = await api(`/p/poll/${slug}`, 'POST', { ...d0, choices: S.pick, tz: S.tz, lang }); S.voted = true; poll(); } catch (x) { showErr(f, say(x)); btn.disabled = false; } return; }
  stash(); const d = S.draft;
  try {
    const r = await api(`/p/book/${S.type.slug}`, 'POST', { start: S.start, tz: S.tz, lang, key: S.key, mins: S.mins || undefined, place: +d.place || 0, repeat: +d.repeat || 1, guests: String(d.guests || '').split(/[,،;\s]+/).filter(Boolean), with: params.get('with') || '', name: d.name, email: d.email, phone: d.phone, dial: d.dial, company: d.company, website: d.website, source: params.get('source') || params.get('utm_source') || '', answers: S.type.questions.map((_, i) => d[`q${i}`] || '') });
    location.replace(to(`/m/${r.token}`, { ...(embed ? { embed: 1 } : {}), ...(r.skipped.length ? { skipped: r.skipped.join(',') } : {}) }));
  } catch (err) {
    S.error = say(err); if (err.code === 'taken') { S.step = 'pick'; await load(S.month); return; }
    showErr(f, S.error); btn.disabled = false; const bad = $(`[name=${{ email: 'email', name: 'name', phone: 'phone', guests: 'guests', company_name: 'company' }[err.code] || 'zz'}]`); if (bad) bad.focus();
  }
});

// ---- voting on a time
function poll() {
  const p = S.poll, most = Math.max(1, ...p.options.map((o) => o.n));
  shell(`<div class="stack">${face(p.host, 104)}</div><h1>${esc(p.title)}</h1><div class="soft">${esc(L(p.host, 'name'))}</div>${p.note ? `<div class="about">${esc(p.note)}</div>` : ''}<div class="facts"><span class="row">${ic('clock')}${esc(L(p, 'type'))}${T('، ', ', ')}${mins(p.mins)}</span></div>`,
    p.booked ? `<div class="done">${ic('check')}</div><h2>${T('تم تحديد الموعد', 'The time is set')}</h2><div class="ticket"><b>${dayName(p.booked, S.tz, true)}<br>${hm(p.booked, S.tz)}</b><span class="small">${T('بتوقيت', 'Time zone:')} ${esc(city(S.tz))}</span></div>`
      : `<h2>${S.voted ? T('تم تسجيل صوتك، شكراً', 'Your vote is in, thank you') : T('ما المواعيد التي تناسبك؟', 'Which times work for you?')}</h2><p class="soft">${S.voted ? T('سنرسل لك الموعد عند تحديده.', 'We will tell you when the time is set.') : T('اختر كل ما يناسبك.', 'Pick all that work.')} ${T('بتوقيت', 'Time zone:')} ${esc(city(S.tz))}</p>
      ${p.options.map((o) => `<button class="choice" data-opt="${o.start}" aria-pressed="${S.pick.includes(o.start)}" ${S.voted ? 'disabled' : ''}><span class="g"><b>${dayName(o.start, S.tz)}</b><span class="soft" style="display:block">${hm(o.start, S.tz)}</span><span style="display:block;height:6px;border-radius:6px;margin-top:8px;background:var(--gold);width:${Math.round(o.n / most * 100)}%;${o.n ? '' : 'visibility:hidden'}"></span></span><span class="soft small">${T(`${o.n} صوت`, `${o.n} votes`)}</span></button>`).join('')}
      ${S.voted ? '' : `<form class="form" id="vote" novalidate>${field('name', T('اسمك', 'Your name'), 'autocomplete="name" maxlength="100"')}${field('email', T('البريد الإلكتروني', 'Email'), 'type="email" dir="ltr" autocomplete="email" maxlength="200"')}<div class="trap" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div><div class="full"><p class="err" role="alert" hidden style="margin-bottom:10px">${ic('circle-alert')}<span></span></p><button class="btn wide">${T('تسجيل صوتي', 'Send my vote')}</button></div></form>`}`);
}
const openType = () => { const t = S.type; look(t); cover(S.coverNow || t.cover); shell(about(t, t.hosts, headline(t)), ''); };

// The designer sends unsaved changes here so they show at once.
if (preview) addEventListener('message', (e) => {
  if (e.origin !== location.origin || !e.data || !e.data.design || !S.cfg) return;
  const had = JSON.stringify(S.look); S.cfg.design = e.data.design; if (S.type) S.type.design = {}; if (e.data.cover) S.coverNow = e.data.cover;
  look(null); cover(S.coverNow || S.cover || 'riyadh'); if (had !== JSON.stringify(S.look) && S.type) { openType(); draw(); }
});

(async () => {
  try {
    S.cfg = await api('/p/config'); if (!S.tz) S.tz = S.cfg.country === 'eg' ? 'Africa/Cairo' : 'Asia/Riyadh'; document.title = S.cfg.company; look(null);
    if (kind === 'l') { const l = await api(`/p/link/${encodeURIComponent(slug)}`); S.key = slug; S.slug = l.slug; S.draft = { name: l.name, email: l.email, company: l.company }; }
    if (kind === 'b' || kind === 'l') {
      const q = new URLSearchParams(); if (params.get('with')) q.set('with', params.get('with')); if (S.key) q.set('key', S.key); if (preview) q.set('preview', '1'); const src = params.get('source') || params.get('utm_source'); if (src) q.set('source', src);
      S.type = await api(`/p/type/${encodeURIComponent(S.slug || slug)}?${q}`);
      document.title = `${L(S.type, 'name')} | ${S.cfg.company}`; openType(); await load(isoIn(Date.now(), S.tz).slice(0, 7), true);
    } else if (kind === 'u') {
      const u = await api(`/p/user/${encodeURIComponent(slug)}`); document.title = `${L(u, 'name')} | ${S.cfg.company}`; cover('riyadh');
      shell(`${face(u, 104)}<h1>${esc(L(u, 'name'))}</h1><div class="about">${esc(L(u, 'title'))}</div>${L(u, 'bio') ? `<div class="foot" style="display:block">${esc(L(u, 'bio'))}</div>` : ''}`, `<h2>${T('ما موضوع اجتماعنا؟', 'What would you like to meet about?')}</h2>${u.types.length ? u.types.map((t) => `<a class="choice" href="${esc(to(`/b/${t.slug}`, { with: u.slug }))}"><span class="g"><b>${esc(L(t, 'name'))}</b><span class="soft small" style="display:block">${mins(t.mins)}</span></span>${ic('chevron-left', 'flip')}</a>`).join('') : `<p class="soft" style="margin-top:14px">${T('لا توجد مواعيد متاحة الآن.', 'Nothing is open right now.')}</p>`}`);
    } else if (kind === 'r') {
      const r = await api(`/p/route/${encodeURIComponent(slug)}`); document.title = `${L(r, 'title')} | ${S.cfg.company}`; cover(r.cover);
      shell(`<h1>${esc(L(r, 'title'))}</h1><div class="about">${T('سؤال واحد ونصلك بالشخص المناسب.', 'One question and we connect you with the right person.')}</div>`, `<h2>${esc(L(r, 'question'))}</h2>${r.options.map((o) => `<a class="choice" href="${esc(to(`/b/${o.slug}`))}"><span class="g">${esc(lang === 'en' ? o.en || o.ar : o.ar)}</span>${ic('chevron-left', 'flip')}</a>`).join('')}`);
    } else if (kind === 'v') { S.pick = []; S.poll = await api(`/p/poll/${encodeURIComponent(slug)}`); document.title = S.poll.title; cover(S.poll.cover); poll();
    } else if (kind === 'm') { S.skipped = (params.get('skipped') || '').split(',').map(Number).filter((x) => x > 1e12).slice(0, 12); if (!S.skipped.length) S.skipped = null; S.booking = await api(`/p/booking/${encodeURIComponent(slug)}`); ticket(); } else throw Object.assign(new Error(), { code: 'missing' });
  } catch (e) {
    if (!e.code) console.error(e);
    page.innerHTML = `<div class="empty"><div class="done off" style="margin:0 auto 16px">${ic('circle-alert')}</div><h2>${esc(say(e))}</h2></div>`;
  }
})();
