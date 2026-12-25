const nodemailer = require('nodemailer');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CITY = { 'Asia/Riyadh': { ar: 'الرياض', en: 'Riyadh' }, 'Africa/Cairo': { ar: 'القاهرة', en: 'Cairo' } };
function when(ts, tz, lang) {
  const loc = lang === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn';
  return {
    day: new Intl.DateTimeFormat(loc, { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(ts),
    time: new Intl.DateTimeFormat(loc, { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(ts),
    zone: (CITY[tz] || {})[lang === 'en' ? 'en' : 'ar'] || new Intl.DateTimeFormat(loc, { timeZone: tz, timeZoneName: 'longGeneric' }).formatToParts(ts).find((p) => p.type === 'timeZoneName').value,
  };
}

const icsText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const icsDate = (ts) => new Date(ts).toISOString().replace(/[-:]|\.\d{3}/g, '');
// RFC 5545 limits a line to 75 octets. Arabic letters take two.
function fold(line) {
  const out = []; let cur = '', size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (size + n > 74) { out.push(cur); cur = ' '; size = 1; }
    cur += ch; size += n;
  }
  return [...out, cur].join('\r\n');
}
const event = (v) => ['BEGIN:VEVENT', `UID:${v.uid}`, `SEQUENCE:${v.seq}`, `DTSTAMP:${icsDate(Date.now())}`, `DTSTART:${icsDate(v.start)}`, `DTEND:${icsDate(v.end)}`,
    `SUMMARY:${icsText(v.title)}`, `DESCRIPTION:${icsText(v.description)}`, `LOCATION:${icsText(v.where)}`, `STATUS:${v.cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
  'END:VEVENT'];
const calendar = (method, name, list) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DigiTell//Booking//EN', 'CALSCALE:GREGORIAN', `METHOD:${method}`, ...(name ? [`X-WR-CALNAME:${icsText(name)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'] : []),
  ...list.flatMap(event), 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
const ics = (v) => calendar(v.cancelled ? 'CANCEL' : 'PUBLISH', '', [v]);

const COPY = {
  ar: {
    confirm: ['تم تأكيد موعدك', 'تم حجز موعدك. التفاصيل أدناه.'], moved: ['تم تغيير موعدك', 'هذا هو الموعد الجديد.'],
    cancel: ['تم إلغاء الموعد', 'تم إلغاء هذا الموعد، ولا يلزمك أي إجراء.'], remind: ['تذكير بموعدك', 'موعدك يقترب.'], host: ['حجز جديد', 'حجز معك عميل موعداً.'],
    request: ['وصلنا طلبك', 'سنراجع الموعد ونؤكده لك في أقرب وقت.'], declined: ['تعذّر تأكيد الموعد', 'هذا الوقت غير مناسب. يمكنك اختيار وقت آخر.'], assigned: ['سيقابلك زميل آخر', 'الموعد كما هو، وسيقابلك شخص آخر من الفريق.'],
    rate: ['ما رأيك في الاجتماع؟', 'تقييمك يستغرق ثواني ويساعدنا على التحسن.'], waitlist: ['يوجد موعد متاح الآن', 'اليوم الذي كنت تنتظره أصبح فيه وقت متاح. احجزه قبل غيرك.'], rateIt: 'قيّم الاجتماع', bookIt: 'احجز الآن',
    with: 'مع', zone: 'التوقيت', where: 'المكان', join: 'دخول الاجتماع', manage: 'تغيير الموعد أو إلغاؤه', again: 'احجز موعداً آخر', open: 'افتح المواعيد', later: 'سيصلك رابط الاجتماع قبل الموعد',
  },
  en: {
    confirm: ['Your meeting is booked', 'You are all set. The details are below.'], moved: ['Your meeting has moved', 'Here is the new time.'],
    cancel: ['Your meeting was cancelled', 'This meeting was cancelled. There is nothing you need to do.'], remind: ['Meeting reminder', 'Your meeting is coming up.'], host: ['New booking', 'A client booked a meeting with you.'],
    request: ['We got your request', 'We will review the time and confirm it soon.'], declined: ['We could not confirm this time', 'That time does not work. You can pick another one.'], assigned: ['Someone else will meet you', 'The time is the same, but another person from the team will meet you.'],
    rate: ['How was the meeting?', 'It takes a few seconds and helps us improve.'], waitlist: ['A time just opened', 'The day you were waiting for has a free time. Book it before it goes.'], rateIt: 'Rate the meeting', bookIt: 'Book now',
    with: 'With', zone: 'Time zone', where: 'Where', join: 'Join the meeting', manage: 'Reschedule or cancel', again: 'Book another time', open: 'Open meetings', later: 'The meeting link will reach you before the meeting',
  },
};

// Fills {client}, {date} and the other placeholders people can use in their own wording.
const VARS = ['client', 'company', 'our_company', 'meeting', 'date', 'time', 'host', 'link', 'join'];
function vars(v, { company, baseUrl }, lang = v.lang) {
  const t = when(v.start, v.tz, lang), en = lang === 'en';
  return { client: v.name || '', company: v.company || '', our_company: company, meeting: en ? v.type_en : v.type, date: t.day, time: t.time, host: en ? v.hosts_en : v.hosts, link: v.token ? `${baseUrl}/m/${v.token}` : `${baseUrl}/b/${v.type_slug}`, join: v.join || '' };
}
const fill = (text, values) => String(text).replace(/\{(\w+)\}/g, (all, k) => (k in values ? values[k] : all));
const onColor = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? '#1B2230' : '#FFFFFF'; };

// A plain message from an automation rule.
function plain(subject, body, { company, accent }) {
  const rtl = /[\u0600-\u06FF]/.test(body), color = accent || '#E9C58B';
  const html = `<!doctype html><html dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"></head><body style="margin:0;background:#EEF0F4;font-family:Tahoma,Arial,sans-serif"><table role="presentation" width="100%"><tr><td align="center" style="padding:28px 14px"><table role="presentation" width="100%" style="max-width:520px;background:#fff;color:#1B2230;border-radius:22px;border-top:6px solid ${esc(color)}"><tr><td style="padding:28px;text-align:${rtl ? 'right' : 'left'};font-size:16px;line-height:1.8"><div style="font-size:14px;color:#5B6577">${esc(company)}</div>${esc(body).replace(/https:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`).replace(/\n/g, '<br>')}</td></tr></table></td></tr></table></body></html>`;
  return { subject, html, text: body };
}

// v: view of a booking from service.view()
function render(kind, v, { company, baseUrl, wording = {}, accent }) {
  const base = kind.startsWith('remind') ? 'remind' : kind;
  const lang = kind === 'host' ? 'ar' : v.lang, c = COPY[lang], own = (wording[base] || {})[lang] || {}, values = vars(v, { company, baseUrl }, lang);
  const title = own.title ? fill(own.title, values) : c[base][0], intro = own.body ? fill(own.body, values) : c[base][1], color = accent || '#E9C58B';
  const tz = kind === 'host' ? v.host_tz : v.tz, t = when(v.start, tz, lang), type = lang === 'en' ? v.type_en : v.type;
  const people = kind === 'host' ? [v.name, v.company].filter(Boolean).join('، ') : (lang === 'en' ? v.hosts_en : v.hosts);
  const manage = kind === 'host' ? `${baseUrl}/app/meetings` : ['cancel', 'declined', 'waitlist'].includes(base) ? `${baseUrl}/b/${v.type_slug}` : `${baseUrl}/m/${v.token}`;
  const label = kind === 'host' ? c.open : base === 'rate' ? c.rateIt : base === 'waitlist' ? c.bookIt : ['cancel', 'declined'].includes(base) ? c.again : c.manage;
  const gone = ['cancel', 'declined'].includes(base), join = v.join && !gone && base !== 'rate';
  const place = v.join ? '' : v.where || (v.location === 'meet' ? c.later : '');
  const rows = [...(people ? [[c.with, people]] : []), [c.zone, t.zone], ...(place ? [[c.where, place]] : [])];
  const btn = (url, text, main) => `<a href="${esc(url)}" style="display:block;text-align:center;text-decoration:none;border-radius:12px;padding:15px;margin-top:12px;font-weight:bold;font-size:16px;${main ? `background:${color};color:${onColor(color)}` : 'background:#1E283B;color:#F4F1EA'}">${esc(text)}</a>`;
  const html = `<!doctype html><html lang="${lang}" dir="${lang === 'en' ? 'ltr' : 'rtl'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;background:#EEF0F4;font-family:Tahoma,Arial,sans-serif"><table role="presentation" width="100%"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" style="max-width:520px;background:#121A29;color:#F4F1EA;border-radius:22px"><tr><td style="padding:30px 28px;text-align:${lang === 'en' ? 'left' : 'right'}">
<div style="color:#C3CAD6;font-size:14px">${esc(company)}</div><h1 style="font-size:25px;margin:8px 0 6px">${esc(title)}</h1><div style="color:#C3CAD6;font-size:15px;line-height:1.8">${esc(intro).replace(/\n/g, '<br>')}</div>
<div style="background:#1E283B;border-radius:16px;padding:20px;margin:22px 0"><div style="font-size:18px;font-weight:bold">${esc(type)}</div>
<div style="font-size:21px;margin-top:8px${gone ? ';text-decoration:line-through' : ''}">${esc(t.day)}<br>${esc(t.time)}</div>
${rows.map(([a, b]) => `<div style="margin-top:10px;font-size:14px"><span style="color:#C3CAD6">${esc(a)}:</span> ${esc(b)}</div>`).join('')}</div>
${join ? btn(v.join, c.join, true) : ''}${v.guest ? '' : btn(manage, label, ['rate', 'waitlist'].includes(base))}
</td></tr></table></td></tr></table></body></html>`;
  const text = [title, '', intro, '', type, `${t.day} ${t.time} (${t.zone})`, ...rows.map((r) => r.join(': ')), ...(join ? [`${c.join}: ${v.join}`] : []), ...(v.guest ? [] : [`${label}: ${manage}`])].join('\n');
  return { subject: (own.title ? title : `${title}: ${type}${lang === 'en' ? ',' : '،'} ${t.day}`).replace(/[\r\n]+/g, ' '), html, text };
}

function mailer({ db, vault }) {
  const config = () => ({ host: db.setting('smtp_host'), port: +db.setting('smtp_port', '465'), user: db.setting('smtp_user'), pass: vault.open(db.setting('smtp_pass')), from: db.setting('smtp_from') });
  const configured = () => { const c = config(); return !!(c.host && c.from); };
  async function send(to, msg, calendar, hidden) {
    const c = config();
    const tr = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.port === 465, requireTLS: c.port === 587, auth: c.user ? { user: c.user, pass: c.pass } : undefined, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 20_000 });
    try {
      await tr.sendMail({ from: { name: db.setting('company', 'DigiTell'), address: c.from }, ...(hidden ? { to: c.from, bcc: to } : { to }), subject: msg.subject, text: msg.text, html: msg.html,
        attachments: calendar ? [{ filename: 'meeting.ics', content: calendar, contentType: 'text/calendar; charset=utf-8' }] : [] });
    } finally { tr.close(); }
  }
  return { configured, send };
}
module.exports = { mailer, render, plain, vars, fill, VARS, COPY, ics, calendar, when };
