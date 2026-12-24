'use strict';
const e = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const T = {
  ar: { q: 'عرض سعر', to: 'مقدم إلى', from: 'من', valid: 'ساري لحد', item: 'البند', qty: 'الكمية', price: 'السعر', sum: 'الإجمالي', sub: 'المجموع', disc: 'خصم', vat: 'ضريبة', total: 'المطلوب', ok: 'موافق على العرض', name: 'اسمك بالكامل', done: 'تمت الموافقة', by: 'وافق عليه', old: 'العرض ده انتهى. كلمنا ونجدده.', print: 'طباعة أو حفظ PDF', note: 'لما تدوس موافق، فريقنا هيكلمك عشان نبدأ.' },
  en: { q: 'Quote', to: 'Prepared for', from: 'From', valid: 'Valid until', item: 'Item', qty: 'Qty', price: 'Price', sum: 'Amount', sub: 'Subtotal', disc: 'Discount', vat: 'VAT', total: 'Total', ok: 'Accept quote', name: 'Your full name', done: 'Quote accepted', by: 'Accepted by', old: 'This quote has expired. Contact us to renew it.', print: 'Print or save as PDF', note: 'Once you accept, our team will contact you to get started.' },
};
const shell = (lang, title, body) => `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)}</title><link rel="stylesheet" href="/css/quote.css"><body>${body}<script src="/js/quote.js"></script></body></html>`;
exports.missing = () => shell('ar', 'DigiTell', '<main><h1>الرابط ده مش شغال</h1><p>اطلب من فريق DigiTell رابط جديد.</p></main>');
exports.render = (q, t, c, u, co, today, err) => {
  const L = T[q.lang] || T.ar, n = (x) => `<bdi>${Number(x).toLocaleString('en-US', { minimumFractionDigits: x % 1 ? 2 : 0, maximumFractionDigits: 2 })}</bdi>`, items = JSON.parse(q.items);
  return shell(q.lang, `${L.q} ${q.number}`, `<main><header><img src="/img/logo.png" alt="DigiTell"><div><h1>${L.q}</h1><p><bdi>${e(q.number)}</bdi></p></div></header>
<section class="who"><div><small>${L.to}</small><b>${e(c.name)}</b></div><div><small>${L.from}</small><b>${e(u?.name || co.name)}</b><span><bdi>${e(u?.email || '')}</bdi></span></div><div><small>${L.valid}</small><b><bdi>${e(q.valid_until)}</bdi></b></div></section>
<table><thead><tr><th>${L.item}<th>${L.qty}<th>${L.price}<th>${L.sum}</thead><tbody>${items.map((i) => `<tr><td>${e(i.name)}<td>${n(i.qty)}<td>${n(i.price)}<td>${n(i.qty * i.price)}`).join('')}</tbody></table>
<dl>${t.disc || t.vat ? `<div><dt>${L.sub}<dd>${n(t.sub)}</div>` : ''}${t.disc ? `<div><dt>${L.disc} <bdi>${q.discount}%</bdi><dd>${n(-t.disc)}</div>` : ''}${t.vat ? `<div><dt>${L.vat} <bdi>${q.vat}%</bdi><dd>${n(t.vat)}</div>` : ''}<div class="total"><dt>${L.total}<dd>${n(t.total)} <bdi>${e(q.currency)}</bdi></div></dl>
${q.notes ? `<p class="notes">${e(q.notes)}</p>` : ''}
${q.status === 'accepted' ? `<div class="done"><b>${L.done}</b><span>${L.by} ${e(q.accepted_name)} · <bdi>${e(q.accepted_at.slice(0, 10))}</bdi></span></div>` : q.valid_until < today ? `<div class="old">${L.old}</div>` : `<form method="post" action="/q/${e(q.token)}/accept"><label for="n">${L.name}</label><div><input id="n" name="name" required minlength="2" maxlength="120" autocomplete="name"><button>${L.ok}</button></div>${err ? `<p class="err" role="alert">${e(err)}</p>` : `<p>${L.note}</p>`}</form>`}
<button type="button" id="print">${L.print}</button></main>`);
};
