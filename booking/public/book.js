import { esc, ic, $, lang, T, L, setLang, fmt, hm, dayName, DAYS, isoIn, mins, city, zones, face, api, say } from '/ui.js';

const [, kind, slug] = location.pathname.split('/');
const params = new URLSearchParams(location.search);
const page = $('#page');
const S = { cfg: null, type: null, booking: null, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Riyadh', month: null, data: null, day: null, start: null, step: 'pick', draft: {} };
const cover = (c) => { $('#bg').style.backgroundImage = `url(/img/${c}.jpg)`; };
const keep = () => { const p = new URLSearchParams(); if (params.get('lang')) p.set('lang', params.get('lang')); for (const k of ['source', 'utm_source']) if (params.get(k)) p.set('source', params.get(k)); return p; };
const to = (path, extra = {}) => { const p = keep(); for (const [k, v] of Object.entries(extra)) p.set(k, v); const s = p.toString(); return path + (s ? `?${s}` : ''); };

const shell = (left, right) => {
  page.innerHTML = `${S.cfg.demo ? `<div class="demo">${T('نسخة تجريبية ببيانات وهمية، ومفيش إيميلات بتتبعت', 'Demo with made-up data. No emails are sent')}</div>` : ''}<div class="top"><span class="logo"><img src="${esc(S.cfg.logo || '/img/logo.png')}" alt="${esc(S.cfg.company)}"></span>
    <button class="lang row" data-act="lang">${ic('languages')}${T('English', 'العربية')}</button></div>
    <div class="wrap"><section class="who">${left}</section><section class="panel" id="panel">${right}</section></div>`;
};
const place = (t) => ({ meet: ['video', T('Google Meet، الرابط بيوصلك بعد الحجز', 'Google Meet, link sent after booking')], phone: ['phone', T('مكالمة على جوالك', 'A call to your phone')], place: ['map-pin', t.place] }[t.location]);
const names = (list) => list.map((p) => L(p, 'name')).join(T('، ', ', '));

function about(t, hosts, title) {
  const [i, text] = place(t), one = hosts.length === 1;
  return `<div class="stack">${hosts.map((h) => face(h, one ? 104 : 76)).join('')}</div><h1>${title}</h1>
    ${one && L(hosts[0], 'title') ? `<div class="soft">${esc(L(hosts[0], 'title'))}</div>` : ''}<div class="about">${esc(L(t, 'about'))}</div>
    <div class="facts"><span class="row">${ic('clock')}${mins(t.mins)}</span><span class="row">${ic(i)}${esc(text)}</span>
    ${t.kind === 'group' ? `<span class="row">${ic('users')}${T(`اجتماع جماعي لحد ${t.capacity} شخص`, `Group session for up to ${t.capacity} people`)}</span>` : ''}</div>`;
}
function headline(t) {
  if (t.kind === 'round' && t.hosts.length > 1) return esc(L(t, 'name'));
  if (t.kind === 'collective' || t.kind === 'group') return esc(L(t, 'name'));
  return T(`اجتماعك مع<br>${esc(L(t.hosts[0], 'name'))}`, `Your meeting with<br>${esc(L(t.hosts[0], 'name'))}`);
}

// ---- choosing a time
async function load(month, seek) {
  S.data = null; S.failed = null; draw();
  const p = new URLSearchParams({ month, tz: S.tz }); if (seek) p.set('seek', '1'); if (params.get('with')) p.set('with', params.get('with')); if (S.booking) p.set('token', S.booking.token);
  const ask = S.ask = (S.ask || 0) + 1;
  try {
    const d = await api(`/p/slots/${S.type.slug}?${p}`); if (ask !== S.ask) return;
    S.data = d; S.month = d.month; if (!d.days[S.day]) S.day = Object.keys(d.days)[0] || null;
    if (!S.day || !d.days[S.day].some((x) => x.t === S.start)) S.start = null;
  } catch (e) { if (ask !== S.ask) return; S.failed = say(e); }
  draw();
}
function picker() {
  if (S.failed) return `<div class="empty"><p class="err" style="justify-content:center">${ic('circle-alert')}${esc(S.failed)}</p><button class="btn alt" data-act="retry" style="margin-top:16px">${T('جرّب تاني', 'Try again')}</button></div>`;
  if (!S.data) return `<div class="spin" role="status" aria-label="${T('بنشوف المواعيد', 'Loading times')}"></div>`;
  const { month, first, last, days } = S.data, [y, m] = month.split('-').map(Number), mid = Date.UTC(y, m - 1, 15), lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const heads = DAYS.map((d) => `<span>${d}</span>`).join('');
  const cells = Array.from({ length: n }, (_, i) => { const d = `${month}-${String(i + 1).padStart(2, '0')}`; return days[d] ? `<button data-day="${d}" aria-pressed="${d === S.day}" aria-label="${dayName(Date.parse(`${d}T12:00Z`), 'UTC')}">${i + 1}</button>` : `<i>${i + 1}</i>`; }).join('');
  const list = S.day ? days[S.day] : [];
  return `<div class="row sp"><h2>${fmt(mid, { timeZone: 'UTC', month: 'long', year: 'numeric' })}</h2><div class="arrows">
      <button data-act="prev" ${month <= first ? 'disabled' : ''} aria-label="${T('الشهر اللي فات', 'Previous month')}">${ic('chevron-right', 'flip')}</button><button data-act="next" ${month >= last ? 'disabled' : ''} aria-label="${T('الشهر الجاي', 'Next month')}">${ic('chevron-left', 'flip')}</button></div></div>
    <div class="cal">${heads}${'<i></i>'.repeat(lead)}${cells}</div>
    <div class="row sp daybar"><h3>${S.day ? dayName(Date.parse(`${S.day}T12:00Z`), 'UTC') : T('مفيش مواعيد فاضية الشهر ده', 'No open times this month')}</h3>
      <label class="tz">${ic('globe')}<select id="tz" aria-label="${T('التوقيت', 'Time zone')}">${zones(S.tz)}</select></label></div>
    <div class="times">${list.map((x) => `<button class="t" data-start="${x.t}" aria-pressed="${x.t === S.start}">${hm(x.t, S.tz)}${x.seats ? `<small>${T(`فاضل ${x.seats}`, `${x.seats} left`)}</small>` : ''}</button>`).join('')}</div>
    <div class="go ${S.start ? 'on' : ''}">${S.error ? `<p class="err" role="alert" style="margin-bottom:10px">${ic('circle-alert')}${esc(S.error)}</p>` : ''}
    <button class="btn wide" data-act="${S.booking ? 'move' : 'form'}" ${S.start ? '' : 'disabled'}>${S.start ? (S.booking ? T('غيّر الميعاد لـ ', 'Move to ') : T('كمّل الحجز ', 'Continue with ')) + hm(S.start, S.tz) : T('اختار الوقت', 'Pick a time')}</button>
    ${S.booking ? `<button class="btn alt wide" data-act="stay" style="margin-top:10px">${T('سيب ميعادي زي ما هو', 'Keep my current time')}</button>` : ''}</div>`;
}

// ---- client details
const field = (id, label, extra = '', full = '') => `<label class="${full}"><span class="lb">${label}</span><input class="in" name="${id}" value="${esc(S.draft[id])}" ${extra}></label>`;
function form() {
  const t = S.type, opt = ` ${T('(اختياري)', '(optional)')}`;
  return `<button class="row soft" data-act="back" style="min-height:44px">${ic('arrow-right', 'flip')}${T('غيّر الوقت', 'Change the time')}</button>
    <div class="chosen"><b>${esc(L(t, 'name'))}</b><div>${dayName(S.start, S.tz)}${T('، ', ', ')}${hm(S.start, S.tz)}</div><div class="soft small">${T('بتوقيت', 'Time zone:')} ${esc(city(S.tz))}</div></div>
    <form class="form" id="form" novalidate>
      ${field('name', T('اسمك', 'Your name'), 'autocomplete="name" maxlength="100" required')}${field('email', T('الإيميل', 'Email'), 'type="email" dir="ltr" autocomplete="email" maxlength="200" required')}
      ${field('company', T('الشركة', 'Company') + opt, 'autocomplete="organization" maxlength="120"')}${field('phone', T('الجوال', 'Phone') + (t.location === 'phone' ? '' : opt), 'type="tel" dir="ltr" autocomplete="tel" maxlength="25"')}
      ${t.questions.map((q, i) => { const lb = `<span class="lb">${esc(L(q, 'label'))}${q.required ? '' : opt}</span>`, v = S.draft[`q${i}`] || '';
    if (q.kind === 'choice') return `<label class="full">${lb}<select class="in" name="q${i}"><option value="">${T('اختار', 'Choose')}</option>${q.options.map((o) => `<option value="${esc(o.ar)}" ${o.ar === v ? 'selected' : ''}>${esc(lang === 'en' ? o.en || o.ar : o.ar)}</option>`).join('')}</select></label>`;
    return `<label class="full">${lb}${q.kind === 'long' ? `<textarea class="in" name="q${i}" maxlength="1000">${esc(v)}</textarea>` : `<input class="in" name="q${i}" maxlength="1000" value="${esc(v)}">`}</label>`; }).join('')}
      <div class="trap" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div>
      <div class="full"><p class="err" role="alert" ${S.error ? '' : 'hidden'} style="margin-bottom:10px">${ic('circle-alert')}<span>${esc(S.error)}</span></p><button class="btn wide">${T('أكّد الحجز', 'Confirm booking')}</button></div></form>`;
}
function draw() { const p = $('#panel'); if (p) p.innerHTML = S.step === 'form' ? form() : picker(); }

// ---- after booking
function ticket() {
  const b = S.booking, off = b.status === 'cancelled', over = b.past && !off;
  document.title = L(b, 'type'); cover(b.cover);
  const gcal = `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: L(b, 'type'), dates: [b.start, b.end].map((x) => new Date(x).toISOString().replace(/[-:]|\.\d{3}/g, '')).join('/'), details: b.join, location: b.where })}`;
  const hosts = b.people;
  shell(`<div class="stack">${hosts.map((h) => face(h, hosts.length === 1 ? 104 : 76)).join('')}</div><h1>${T('ميعادك مع', 'Your meeting with')}<br>${esc(names(hosts))}</h1>`,
    S.step === 'move' ? '' : `<div class="done ${off ? 'off' : ''}">${ic(off ? 'calendar-x' : 'check')}</div>
    <h2>${off ? T('الميعاد اتلغى', 'This meeting was cancelled') : over ? T('الميعاد ده عدّى', 'This meeting has passed') : T('ميعادك محجوز', 'You are booked')}</h2>
    ${!off && !over ? `<p class="soft">${b.mail ? T(`التفاصيل هتوصلك على ${esc(b.email)}`, `Details are on their way to ${esc(b.email)}`) : T('احتفظ بالصفحة دي، منها تدخل الاجتماع وتغيّر الميعاد.', 'Keep this page. Use it to join or change your meeting.')}</p>` : ''}
    <div class="ticket"><span>${esc(L(b, 'type'))}، ${mins(b.mins)}</span><b>${dayName(b.start, S.tz, true)}<br>${hm(b.start, S.tz)}</b><span class="small">${T('بتوقيت', 'Time zone:')} ${esc(city(S.tz))}</span></div>
    ${b.where ? `<p class="row" style="margin-bottom:16px">${ic(b.location === 'phone' ? 'phone' : 'map-pin')}${esc(b.where)}</p>` : ''}${b.location === 'meet' && !b.join && !off && !over ? `<p class="row soft" style="margin-bottom:16px">${ic('video')}${T('رابط الاجتماع هيظهر هنا قبل الميعاد.', 'The meeting link will show here before the meeting.')}</p>` : ''}
    <p class="err" id="msg" role="alert" hidden></p>
    <div class="acts" id="acts">${off || over ? `<a class="btn full" href="${esc(to(`/b/${b.type_slug}`))}">${T('احجز ميعاد تاني', 'Book another time')}</a>` : `${b.join ? `<a class="btn full wide" href="${esc(b.join)}" target="_blank" rel="noopener noreferrer">${ic('video')}${T('ادخل الاجتماع', 'Join the meeting')}</a>` : ''}
      <a class="btn alt" href="${esc(gcal)}" target="_blank" rel="noopener noreferrer">${ic('calendar-plus')}${T('تقويم Google', 'Google Calendar')}</a><a class="btn alt" href="/m/${esc(b.token)}/meeting.ics">${ic('calendar-plus')}${T('تقويم آخر', 'Other calendar')}</a>
      <button class="btn alt" data-act="resched">${ic('calendar-sync')}${T('غيّر الميعاد', 'Reschedule')}</button><button class="btn alt" data-act="askcancel">${ic('calendar-x')}${T('إلغاء', 'Cancel')}</button>`}</div>`);
}
function askCancel() {
  $('#acts').innerHTML = `<label class="full"><span class="lb">${T('تحب تقولنا السبب؟ (اختياري)', 'Would you like to tell us why? (optional)')}</span><textarea class="in" id="why" maxlength="500"></textarea></label>
    <button class="btn bad" data-act="cancel">${T('ألغي الميعاد', 'Cancel the meeting')}</button><button class="btn alt" data-act="keep">${T('لا، سيبه', 'No, keep it')}</button>`; $('#why').focus();
}

const act = {
  lang: () => setLang(lang === 'en' ? 'ar' : 'en'), retry: () => load(S.month || isoIn(Date.now(), S.tz).slice(0, 7), true),
  prev: () => step(-1), next: () => step(1),
  form: () => { S.step = 'form'; S.error = ''; draw(); $('[name=name]').focus(); window.scrollTo({ top: $('#panel').offsetTop - 12 }); }, back: () => { stash(); S.step = 'pick'; S.error = ''; draw(); },
  resched: async () => { S.step = 'move'; S.error = ''; S.day = null; S.start = null; try { S.type = S.type || { slug: S.booking.type_slug }; ticket(); await load(isoIn(Date.now(), S.tz).slice(0, 7), true); } catch (e) { S.failed = say(e); draw(); } },
  stay: () => { S.step = 'pick'; ticket(); }, keep: () => ticket(), askcancel: askCancel,
  move: async (el) => { el.disabled = true; try { S.booking = { ...S.booking, ...await api(`/p/booking/${S.booking.token}/move`, 'POST', { start: S.start }) }; S.step = 'pick'; ticket(); window.scrollTo({ top: 0 }); } catch (e) { S.error = say(e); if (e.code === 'taken') await load(S.month); else draw(); } },
  cancel: async (el) => { el.disabled = true; try { S.booking = { ...S.booking, ...await api(`/p/booking/${S.booking.token}/cancel`, 'POST', { reason: $('#why').value }) }; ticket(); } catch (e) { const m = $('#msg'); m.hidden = false; m.textContent = say(e); el.disabled = false; } },
};
const step = (n) => { const [y, m] = S.month.split('-').map(Number); S.day = null; load(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)); };
const stash = () => { const f = $('#form'); if (f) S.draft = Object.fromEntries(new FormData(f)); };

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act],[data-day],[data-start]'); if (!el) return;
  if (el.dataset.day) { S.day = el.dataset.day; S.start = null; S.error = ''; draw(); if (innerWidth <= 940) $('.daybar').scrollIntoView({ block: 'start', behavior: 'smooth' }); } else if (el.dataset.start) { S.start = +el.dataset.start; S.error = ''; const y = $('.times').scrollTop; draw(); $('.times').scrollTop = y; } else act[el.dataset.act](el);
});
document.addEventListener('change', (e) => { if (e.target.id === 'tz') { S.tz = e.target.value; const s = S.start; if (s) S.day = isoIn(s, S.tz); load(S.day ? S.day.slice(0, 7) : S.month); } });
document.addEventListener('submit', async (e) => {
  e.preventDefault(); stash(); const d = S.draft, btn = $('#form .btn'); btn.disabled = true;
  try {
    const r = await api(`/p/book/${S.type.slug}`, 'POST', { start: S.start, tz: S.tz, lang, with: params.get('with') || '', name: d.name, email: d.email, phone: d.phone, company: d.company, website: d.website, source: params.get('source') || params.get('utm_source') || '', answers: S.type.questions.map((_, i) => d[`q${i}`] || '') });
    location.replace(to(`/m/${r.token}`));
  } catch (err) {
    S.error = say(err); if (err.code === 'taken') { S.step = 'pick'; await load(S.month); return; }
    const p = $('#form .err'); p.hidden = false; $('span', p).textContent = S.error; btn.disabled = false; const bad = $(`[name=${['email', 'name', 'phone'].includes(err.code) ? err.code : 'q0'}]`); if (bad) bad.focus();
  }
});

(async () => {
  try {
    S.cfg = await api('/p/config'); document.title = S.cfg.company;
    if (kind === 'b') {
      S.type = await api(`/p/type/${encodeURIComponent(slug)}?${new URLSearchParams(params.get('with') ? { with: params.get('with') } : {})}`);
      document.title = `${L(S.type, 'name')} | ${S.cfg.company}`; cover(S.type.cover); shell(about(S.type, S.type.hosts, headline(S.type)), ''); await load(isoIn(Date.now(), S.tz).slice(0, 7), true);
    } else if (kind === 'u') {
      const u = await api(`/p/user/${encodeURIComponent(slug)}`); document.title = `${L(u, 'name')} | ${S.cfg.company}`; cover('riyadh');
      shell(`${face(u, 104)}<h1>${esc(L(u, 'name'))}</h1><div class="about">${esc(L(u, 'title'))}</div>`, `<h2>${T('تحب نتقابل في إيه؟', 'What would you like to meet about?')}</h2>${u.types.length ? u.types.map((t) => `<a class="choice" href="${esc(to(`/b/${t.slug}`, { with: u.slug }))}"><span class="g"><b>${esc(L(t, 'name'))}</b><span class="soft small" style="display:block">${mins(t.mins)}</span></span>${ic('chevron-left', 'flip')}</a>`).join('') : `<p class="soft" style="margin-top:14px">${T('مفيش مواعيد مفتوحة دلوقتي.', 'Nothing is open right now.')}</p>`}`);
    } else if (kind === 'r') {
      const r = await api(`/p/route/${encodeURIComponent(slug)}`); document.title = `${L(r, 'title')} | ${S.cfg.company}`; cover(r.cover);
      shell(`<h1>${esc(L(r, 'title'))}</h1><div class="about">${T('سؤال واحد ونوصلك بالشخص المناسب.', 'One question and we connect you with the right person.')}</div>`, `<h2>${esc(L(r, 'question'))}</h2>${r.options.map((o) => `<a class="choice" href="${esc(to(`/b/${o.slug}`))}"><span class="g">${esc(lang === 'en' ? o.en || o.ar : o.ar)}</span>${ic('chevron-left', 'flip')}</a>`).join('')}`);
    } else if (kind === 'm') { S.booking = await api(`/p/booking/${encodeURIComponent(slug)}`); ticket(); } else throw Object.assign(new Error(), { code: 'missing' });
  } catch (e) {
    page.innerHTML = `<div class="empty"><div class="done off" style="margin:0 auto 16px">${ic('circle-alert')}</div><h2>${esc(say(e))}</h2></div>`;
  }
})();
