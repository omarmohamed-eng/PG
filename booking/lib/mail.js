const nodemailer = require('nodemailer');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function when(ts, tz, lang) {
  const loc = lang === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn';
  return {
    day: new Intl.DateTimeFormat(loc, { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(ts),
    time: new Intl.DateTimeFormat(loc, { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(ts),
    zone: new Intl.DateTimeFormat(loc, { timeZone: tz, timeZoneName: 'longGeneric' }).formatToParts(ts).find((p) => p.type === 'timeZoneName').value,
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
function ics(v) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DigiTell//Booking//EN', 'CALSCALE:GREGORIAN', `METHOD:${v.cancelled ? 'CANCEL' : 'PUBLISH'}`,
    'BEGIN:VEVENT', `UID:${v.uid}`, `SEQUENCE:${v.seq}`, `DTSTAMP:${icsDate(Date.now())}`, `DTSTART:${icsDate(v.start)}`, `DTEND:${icsDate(v.end)}`,
    `SUMMARY:${icsText(v.title)}`, `DESCRIPTION:${icsText(v.description)}`, `LOCATION:${icsText(v.where)}`, `STATUS:${v.cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

const COPY = {
  ar: {
    confirm: ['اتأكد ميعادك', 'ميعادك اتحجز. التفاصيل تحت.'], moved: ['ميعادك اتغيّر', 'ده الميعاد الجديد.'],
    cancel: ['الميعاد اتلغى', 'الميعاد ده اتلغى، ومش محتاج تعمل حاجة.'], remind: ['تذكير بميعادك', 'ميعادك قرّب.'], host: ['حجز جديد', 'عميل حجز معاك ميعاد.'],
    with: 'مع', zone: 'التوقيت', where: 'المكان', join: 'ادخل الاجتماع', manage: 'تغيير الميعاد أو إلغاؤه', again: 'احجز ميعاد تاني', open: 'افتح المواعيد', later: 'رابط الاجتماع هيوصلك قبل الميعاد',
  },
  en: {
    confirm: ['Your meeting is booked', 'You are all set. The details are below.'], moved: ['Your meeting has moved', 'Here is the new time.'],
    cancel: ['Your meeting was cancelled', 'This meeting was cancelled. There is nothing you need to do.'], remind: ['Meeting reminder', 'Your meeting is coming up.'], host: ['New booking', 'A client booked a meeting with you.'],
    with: 'With', zone: 'Time zone', where: 'Where', join: 'Join the meeting', manage: 'Reschedule or cancel', again: 'Book another time', open: 'Open meetings', later: 'The meeting link will reach you before the meeting',
  },
};

// v: view of a booking from service.view()
function render(kind, v, { company, baseUrl }) {
  const base = kind.startsWith('remind') ? 'remind' : kind;
  const lang = kind === 'host' ? 'ar' : v.lang, c = COPY[lang], [title, intro] = c[base];
  const tz = kind === 'host' ? v.host_tz : v.tz, t = when(v.start, tz, lang), type = lang === 'en' ? v.type_en : v.type;
  const people = kind === 'host' ? [v.name, v.company].filter(Boolean).join('، ') : (lang === 'en' ? v.hosts_en : v.hosts);
  const manage = kind === 'host' ? `${baseUrl}/app/meetings` : base === 'cancel' ? `${baseUrl}/b/${v.type_slug}` : `${baseUrl}/m/${v.token}`;
  const place = v.join ? '' : v.where || (v.location === 'meet' ? c.later : '');
  const rows = [[c.with, people], [c.zone, t.zone], ...(place ? [[c.where, place]] : [])];
  const btn = (url, text, main) => `<a href="${esc(url)}" style="display:block;text-align:center;text-decoration:none;border-radius:12px;padding:15px;margin-top:12px;font-weight:bold;font-size:16px;${main ? 'background:#E9C58B;color:#1B2230' : 'background:#1E283B;color:#F4F1EA'}">${esc(text)}</a>`;
  const html = `<!doctype html><html lang="${lang}" dir="${lang === 'en' ? 'ltr' : 'rtl'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;background:#EEF0F4;font-family:Tahoma,Arial,sans-serif"><table role="presentation" width="100%"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" style="max-width:520px;background:#121A29;color:#F4F1EA;border-radius:22px"><tr><td style="padding:30px 28px;text-align:${lang === 'en' ? 'left' : 'right'}">
<div style="color:#E9C58B;font-size:14px">${esc(company)}</div><h1 style="font-size:25px;margin:8px 0 6px">${esc(title)}</h1><div style="color:#C3CAD6;font-size:15px">${esc(intro)}</div>
<div style="background:#1E283B;border-radius:16px;padding:20px;margin:22px 0"><div style="font-size:18px;font-weight:bold">${esc(type)}</div>
<div style="font-size:21px;color:#E9C58B;margin-top:8px${base === 'cancel' ? ';text-decoration:line-through' : ''}">${esc(t.day)}<br>${esc(t.time)}</div>
${rows.map(([a, b]) => `<div style="margin-top:10px;font-size:14px"><span style="color:#C3CAD6">${esc(a)}:</span> ${esc(b)}</div>`).join('')}</div>
${v.join && base !== 'cancel' ? btn(v.join, c.join, true) : ''}${btn(manage, kind === 'host' ? c.open : base === 'cancel' ? c.again : c.manage)}
</td></tr></table></td></tr></table></body></html>`;
  const text = [title, '', type, `${t.day} ${t.time} (${t.zone})`, ...rows.map((r) => r.join(': ')), ...(v.join && base !== 'cancel' ? [`${c.join}: ${v.join}`] : []), `${kind === 'host' ? c.open : base === 'cancel' ? c.again : c.manage}: ${manage}`].join('\n');
  return { subject: `${title}: ${type}، ${t.day}`.replace('،', lang === 'en' ? ',' : '،'), html, text };
}

function mailer({ db, vault }) {
  const config = () => ({ host: db.setting('smtp_host'), port: +db.setting('smtp_port', '465'), user: db.setting('smtp_user'), pass: vault.open(db.setting('smtp_pass')), from: db.setting('smtp_from') });
  const configured = () => { const c = config(); return !!(c.host && c.from); };
  async function send(to, msg, calendar) {
    const c = config();
    const tr = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.port === 465, requireTLS: c.port === 587, auth: c.user ? { user: c.user, pass: c.pass } : undefined, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 20_000 });
    try {
      await tr.sendMail({ from: { name: db.setting('company', 'DigiTell'), address: c.from }, to, subject: msg.subject, text: msg.text, html: msg.html,
        attachments: calendar ? [{ filename: 'meeting.ics', content: calendar, contentType: 'text/calendar; charset=utf-8' }] : [] });
    } finally { tr.close(); }
  }
  return { configured, send };
}
module.exports = { mailer, render, ics, when };
