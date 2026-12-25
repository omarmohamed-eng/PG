'use strict';
const e = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shell = (lang, title, body, color) => `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)}</title><link rel="stylesheet" href="/css/quote.css"><style>:root{--c:${color || '#c94a14'}}</style><body class="pf">${body}</body></html>`;
exports.missing = () => shell('ar', 'DigiTell', '<main><h1>الرابط ده مش شغال</h1><p>اطلب من فريق DigiTell رابط جديد.</p></main>');
exports.thanks = (c) => shell(c.lang, c.title, `<main><img class="lg" src="/img/logo.png" alt="DigiTell"><h1>${c.lang === 'en' ? 'Thank you' : 'شكرا'}</h1><p>${e(c.thanks)}</p></main>`, c.color);
exports.form = (f, c, fields, v, err) => {
  const val = (k) => e(v?.get(k) || ''), type = { phone: 'tel', email: 'email' };
  const box = (x) => {
    const d = fields[x.k], a = `name="${x.k}" id="i-${x.k}" ${x.req ? 'required' : ''} maxlength="${x.k === 'message' ? 3000 : 300}"`;
    if (x.k === 'message' || d?.type === 'long') return `<textarea ${a} rows="4">${val(x.k)}</textarea>`;
    if (d && ['select', 'multi'].includes(d.type)) return `<select ${a}><option value=""></option>${d.options.map((o) => `<option ${v?.get(x.k) === o ? 'selected' : ''}>${e(o)}</option>`).join('')}</select>`;
    return `<input ${a} type="${type[x.k] || { number: 'number', date: 'date' }[d?.type] || 'text'}" value="${val(x.k)}" ${type[x.k] ? 'dir="ltr"' : ''}>`;
  };
  return shell(c.lang, c.title, `<main><img class="lg" src="/img/logo.png" alt="DigiTell"><h1>${e(c.title)}</h1>${c.intro ? `<p>${e(c.intro)}</p>` : ''}<form method="post" action="/f/${e(f.token)}" class="ff">${c.fields.map((x) => `<label for="i-${x.k}">${e(x.label)}${x.req ? ' *' : ''}</label>${box(x)}`).join('')}<input name="website2" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">${err ? `<p class="err" role="alert">${e(err)}</p>` : ''}<button>${e(c.button)}</button></form></main>`, c.color);
};
const t = (s) => String(s || '').replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
const z = (d) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, '');
/** Calendar lines are limited to 75 bytes, so long ones are folded. */
const fold = (l) => { const out = []; let c = '', n = 0; for (const ch of l) { const b = Buffer.byteLength(ch); if (n + b > 73) { out.push(c); c = ' '; n = 1; } c += ch; n += b; } out.push(c); return out.join('\r\n'); };
exports.ics = (list, base) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DigiTell//Sales//AR', 'X-WR-CALNAME:DigiTell Sales', ...list.flatMap((x) => ['BEGIN:VEVENT', `UID:task-${x.id}@digitell-sales`, `DTSTAMP:${z(Date.now())}`, `DTSTART:${z(x.due)}`, `DTEND:${z(Date.parse(x.due) + 18e5)}`, `SUMMARY:${t([x.cname, x.title].filter(Boolean).join(' - '))}`, ...(base && x.company_id ? [`URL:${base}/#/c/${x.company_id}`] : []), 'END:VEVENT']), 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
