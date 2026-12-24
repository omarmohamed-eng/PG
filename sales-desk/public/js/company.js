import { S, A, F, C, $, $$, e, ic, num, money, get, post, patch, del, toast, modal, ask, av, people, opts, chip, STATUS, TIER, KIND, OUT, pic, when, time, today, shift, date, vals, reload } from './core.js';

let c = null, msg = null, sent = null, asking = null, called = false;
export const current = () => c;
const link = (u, label) => /^https?:\/\//.test(u || '') ? `<a class="lk" href="${e(u)}" target="_blank" rel="noopener noreferrer">${ic('link')} ${label}</a>` : '';

export async function load(id) { c = await get('/companies/' + id); msg = { body: c.message, subject: `فكرة لـ ${c.name}`, edit: false, tpl: '' }; sent = asking = null; called = false; return c; }

export function view() {
  const p = c.phones[0], wa = c.phones.find((x) => x.wa), blocked = c.status === 'dnc', q = c.why ? c.why + (c.egypt_note ? '. ' + c.egypt_note : '') : c.egypt_note;
  return `<div class="hero"><img src="${pic(c.industry)}" alt=""><div class="tl"><button class="b s" data-a="editCo">${ic('pencil-simple')} تعديل</button></div>
  <div class="tx"><div class="f w" style="margin-bottom:6px;gap:7px">${chip(c.status)}<span class="chip">${TIER[c.tier]}</span></div><h1><bdi>${e(c.name)}</bdi></h1><p>${[c.industry, [c.city, c.country].filter(Boolean).join('، '), c.segment].filter(Boolean).map(e).join(' · ')}</p></div></div>
  ${blocked ? `<div class="sent" style="background:var(--badt);margin-top:16px">${ic('prohibit')} الشركة دي طلبت محدش يكلمها.</div>` : `<div class="acts">
  ${p ? `<a class="b o" href="tel:${e(p.n)}" data-a="called">${ic('phone-f')} اتصل <bdi>${e(p.n)}</bdi></a>` : `<button class="b" disabled>${ic('phone-x')} مفيش رقم شغال</button>`}
  ${wa ? `<a class="b gr" href="${waLink(wa.n)}" target="_blank" rel="noopener" data-a="wa">${ic('whatsapp-logo-f')} واتساب</a>` : `<button class="b" disabled title="الواتساب محتاج رقم موبايل">${ic('whatsapp-logo-f')} مفيش موبايل</button>`}
  ${c.email ? `<a class="b" href="${mailLink()}" data-a="mail">${ic('envelope-simple')} إيميل</a>` : `<button class="b" disabled>${ic('envelope-simple')} مفيش إيميل</button>`}</div>
  ${sent ? `<div class="sent"><span class="g">${sent === 'email' ? 'بعت الإيميل؟' : 'بعت رسالة الواتساب؟'}</span><button class="b s gr" data-a="didSend">${ic('check')} اتبعت</button><button class="b s" data-a="noSend">لأ</button></div>` : ''}`}
  <div class="f w sm mut" style="gap:4px 18px">${c.phones.slice(1, 5).map((x) => `<a class="lk" href="tel:${e(x.n)}" data-a="called"><bdi>${e(x.n)}</bdi></a>`).join('')}${c.bad.map((x) => `<span>الرقم <bdi>${e(x)}</bdi> غلط <button class="lk" data-a="restore" data-n="${e(x)}">رجعه</button></span>`).join('')}<span class="f" style="gap:6px">${ic('clock')} عندهم دلوقتي ${e(clock12(c.theirTime))}${c.theirOff ? ' · إجازة النهارده' : ''}</span>${p?.local ? '<span class="bad">رقم 800 بيشتغل من جوه البلد بس</span>' : ''}</div>
  <div class="cg"><div>
  <section><h3>ليه الشركة دي</h3><p style="font-size:17.5px">${e(q || 'لسه مفيش سبب مكتوب.')}</p>${c.agency ? `<p style="margin-top:4px">بيشتغلوا مع: ${e(c.agency)}</p>` : ''}${c.pitch ? `<p style="margin-top:4px"><b>نعرض عليهم:</b> ${e(c.pitch)}</p>` : ''}
  <div class="f w" style="gap:0 18px">${c.domain ? link('https://' + c.domain, `<bdi>${e(c.domain)}</bdi>`) : ''}${link(c.evidence, 'الدليل')}${link(c.map, 'الخريطة')}</div>${c.site_check ? `<p class="sm mut">الموقع محتاج تتأكد إنه بتاعهم.</p>` : ''}</section>
  ${blocked ? '' : `<section><h3>تقول إيه</h3><div class="msg">${msg.edit ? `<textarea id="msgt" aria-label="الرسالة">${e(msg.body)}</textarea>` : `<p dir="auto">${e(msg.body)}</p>`}<div class="f w"><button class="lk" data-a="copyMsg">${ic('copy')} نسخ</button><button class="lk" data-a="editMsg">${ic(msg.edit ? 'check' : 'pencil-simple')} ${msg.edit ? 'تمام' : 'تعديل'}</button><select data-c="tpl" aria-label="رسالة تانية" style="width:auto;min-height:38px;max-width:210px">${opts([['', 'رسالة تانية'], ...S.templates.map((t) => [t.id, t.name])], msg.tpl)}</select></div></div></section>
  <section id="res"><h3>المكالمة خلصت على إيه؟</h3><div class="res">${[['meeting', 'calendar-check', 'ميعاد'], ['interested', 'thumbs-up', 'مهتم'], ['no_answer', 'phone-x', 'مردش'], ['not_fit', 'prohibit', 'مش مناسب']].map(([k, i, l]) => `<button class="b ${asking === k ? 'on' : called ? 'hot' : ''}" data-a="out" data-k="${k}">${ic(i)} ${l}</button>`).join('')}</div>
  <div class="f w" style="gap:0 22px;margin-top:6px"><button class="lk" data-a="out" data-k="later">${ic('clock')} نكلمهم وقت تاني</button>${p ? `<button class="lk" data-a="out" data-k="wrong_number">${ic('phone-x')} الرقم غلط</button>` : ''}</div>${asking ? askForm() : ''}</section>`}
  <section><h3>اللي حصل قبل كده</h3><form class="f" data-f="note" style="margin-bottom:4px"><input name="note" placeholder="اكتب ملاحظة" aria-label="ملاحظة" autocomplete="off"><button class="b s" style="min-height:46px">حفظ</button></form>${hist(c.activities.slice(0, 8))}${c.activities.length > 8 ? `<details><summary>كل اللي حصل</summary>${hist(c.activities.slice(8))}</details>` : ''}</section></div>
  <div><section><h3>نكلم مين</h3>${c.contacts.map((x) => `<div class="row"><div class="g"><b>${e(x.name)}</b><div class="sm mut">${e(x.role || '')}</div><div class="sm">${x.phone ? `<a href="tel:${e(x.phone)}"><bdi>${e(x.phone)}</bdi></a>` : ''} ${x.email ? `<a href="mailto:${e(x.email)}"><bdi>${e(x.email)}</bdi></a>` : ''}</div></div><button class="ib" data-a="delContact" data-id="${x.id}" aria-label="مسح ${e(x.name)}">${ic('trash')}</button></div>`).join('') || `<p><b>${e(c.contact_role || 'صاحب الشركة أو مدير التسويق')}</b></p>`}${c.email ? `<p class="mut"><bdi>${e(c.email)}</bdi></p>` : ''}<button class="lk" data-a="addContact">${ic('plus')} ضيف شخص</button></section>
  <section><h3>الخطوة الجاية</h3>${c.tasks.map((t) => `<div class="row"><span style="font-size:19px;color:var(--acc2);display:flex">${ic((KIND[t.kind] || KIND.todo)[0])}</span><div class="g">${e(t.title)}<div class="sm ${new Date(t.due) < Date.now() ? 'bad' : 'mut'}">${when(t.due)}</div></div><button class="ib" data-a="doneTask" data-id="${t.id}" aria-label="خلصت">${ic('check')}</button></div>`).join('') || '<p class="mut">مفيش خطوة جاية.</p>'}${blocked ? '' : `<button class="lk" data-a="newTask">${ic('plus')} مهمة أو ميعاد</button>`}
  ${c.sequence ? `<p class="sm" style="margin-top:6px">${ic('repeat')} في متابعة "${e(c.sequence.name)}" <button class="lk" data-a="stopSeq">وقفها</button></p>` : blocked || !S.sequences.some((s) => s.active) ? '' : `<select data-c="enrol" aria-label="متابعة متسلسلة" style="margin-top:6px">${opts([['', 'ابدأ متابعة متسلسلة'], ...S.sequences.filter((s) => s.active).map((s) => [s.id, s.name])])}</select>`}</section>
  <section><h3>الصفقات وعروض الأسعار</h3>${c.deals.map((d) => `<button class="row g" style="width:100%;text-align:start" data-a="openDeal" data-id="${d.id}"><div class="g"><b>${e(d.title)}</b><div class="sm mut">${e(d.sname)} · ${money(d.value)}</div></div>${/^https/.test(d.project_url || '') ? ic('check-circle') : ''}</button>`).join('')}${c.quotes.map((q) => `<div class="row"><div class="g"><b><bdi>${e(q.number)}</bdi></b> <span class="chip ${QS[q.status][1]}">${QS[q.status][0]}</span><div class="sm mut">${num(q.total)} <bdi>${e(q.currency)}</bdi>${q.views ? ` · اتفتح ${q.views === 1 ? 'مرة' : q.views === 2 ? 'مرتين' : num(q.views) + ' مرات'}` : ''}</div></div><button class="ib" data-a="shareQuote" data-id="${q.id}" aria-label="ابعت العرض">${ic('paper-plane-tilt')}</button></div>`).join('')}
  <div class="f w" style="gap:0 18px"><button class="lk" data-a="newDeal">${ic('plus')} صفقة</button><button class="lk" data-a="newQuote">${ic('file-text')} عرض سعر</button></div></section>
  <section><h3>المسؤول</h3><select data-c="owner" aria-label="المسؤول">${people(c.owner_id, 'محدش')}</select></section>
  <section><h3>الترتيب <bdi>${c.score}</bdi> من 100</h3>${c.scoreWhy.map(([l, n]) => `<div class="f sb sm" style="padding:3px 0"><span>${e(l)}</span><b class="${n < 0 ? 'bad' : ''}"><bdi>${n > 0 ? '+' : ''}${n}</bdi></b></div>`).join('') || '<p class="mut sm">مفيش بيانات كفاية.</p>'}</section>
  ${c.notes ? `<section><h3>ملاحظات</h3><p style="white-space:pre-line">${e(c.notes)}</p></section>` : ''}<p class="sm mut">المصدر: ${e(c.source || 'غير مكتوب')}</p></div></div>`;
}
export const QS = { draft: ['لسه متبعتش', ''], sent: ['اتبعت', 'g2'], viewed: ['فتحوه', 'g2'], accepted: ['وافقوا', 'g1'] };
const clock12 = (s) => { const [h, m] = s.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`; };
const hist = (a) => a.map((x) => `<div class="tl1">${ic((KIND[x.type] || KIND.system)[0])}<div>${x.type === 'note' || x.type === 'system' || x.type === 'deal' || x.type === 'quote' ? e(x.body) : `<b style="font-weight:600">${KIND[x.type][1]}: ${OUT[x.outcome] || ''}</b>${x.body ? '<br>' + e(x.body) : ''}`}<small>${x.user_id ? e(S.users.find((u) => u.id === x.user_id)?.name || '') + ' · ' : ''}${when(x.at)}</small></div></div>`).join('') || '<p class="mut">لسه محدش كلمهم.</p>';
const waLink = (n) => `https://wa.me/${n.replace(/\D/g, '')}?text=${encodeURIComponent(msg.body)}`;
const mailLink = () => `mailto:${encodeURIComponent(c.email).replace('%40', '@')}?subject=${encodeURIComponent(msg.subject || '')}&body=${encodeURIComponent(msg.body)}`;

const WHY = ['مش محتاجين الخدمة', 'عندهم حد بيعملها', 'السعر', 'الشركة قفلت', 'مش هي الشركة المقصودة', 'طلبوا محدش يكلمهم'];
function askForm() {
  const d = `<div class="two"><label class="l">اليوم<input type="date" name="date" min="${today()}" value="${asking === 'later' ? shift(c.nextWork, 7) : c.nextWork}" required></label><label class="l">الساعة بتوقيت مصر<input type="time" name="time" value="11:00" required></label></div>`;
  const value = c.deals.some((x) => x.kind === 'open') ? '' : `<label class="l">قيمة الصفقة المتوقعة، لو تعرفها<input type="number" name="value" min="0" inputmode="numeric"></label>`;
  const body = { meeting: d + value, interested: value, later: d, not_fit: `<label class="l">السبب<select name="reason">${opts(WHY.map((x) => [x, x]))}</select></label>`, wrong_number: `<label class="l">أنهي رقم؟<select name="phone" class="ltr">${opts(c.phones.map((x) => [x.n, x.n]))}</select></label>`, no_answer: '' }[asking];
  return `<form class="ask" data-f="outcome">${body}<label class="l">ملاحظة<input name="note" autocomplete="off"></label><div class="f"><button class="b o">حفظ</button><button type="button" class="b t" data-a="noAsk">رجوع</button></div></form>`;
}

let paint = () => {};
export const onPaint = (fn) => { paint = fn; };
const refresh = async () => { const keep = msg; await load(c.id); if (keep.tpl || keep.edited) msg = keep; paint(); };
export let afterLog = async () => {};
export const setAfterLog = (fn) => { afterLog = fn; };

async function log(o) {
  const r = await post(`/companies/${c.id}/log`, o);
  toast(r.left ? 'اتشال الرقم. جرب الرقم التاني' : r.next ? `اتسجل. الخطوة الجاية: ${r.next.title}، ${when(r.next.due)}` : 'اتسجل');
  if (r.left || o.type !== 'call') await refresh(); else { asking = null; await afterLog(refresh); }
}
A.called = () => { called = true; setTimeout(() => { paint(); if (innerWidth < 860) $('#res')?.scrollIntoView({ behavior: 'smooth' }); }, 400); return 'native'; };
A.wa = () => { sent = 'whatsapp'; setTimeout(paint, 400); return 'native'; };
A.mail = () => { sent = 'email'; setTimeout(paint, 400); return 'native'; };
A.didSend = () => log({ type: sent }); A.noSend = () => { sent = null; paint(); };
A.out = async (el) => { const k = el.dataset.k; if (k === 'no_answer') return log({ type: 'call', outcome: k }); asking = asking === k ? null : k; paint(); $('.ask input,.ask select')?.focus(); };
A.noAsk = () => { asking = null; paint(); };
F.outcome = (f) => log({ type: 'call', outcome: asking, ...vals(f) });
F.note = async (f) => { await post(`/companies/${c.id}/log`, { type: 'note', ...vals(f) }); await refresh(); };
A.copyMsg = async () => { await navigator.clipboard.writeText($('#msgt')?.value ?? msg.body); toast('الرسالة اتنسخت'); };
A.editMsg = () => { if (msg.edit) { msg.body = $('#msgt').value; msg.edited = true; } msg.edit = !msg.edit; paint(); $('#msgt')?.focus(); };
C.tpl = async (el) => { if (!el.value) return; msg = { ...(await post(`/companies/${c.id}/message`, { template_id: el.value })), tpl: el.value, edit: false }; paint(); };
C.owner = async (el) => { await patch('/companies/' + c.id, { owner_id: el.value || null }); toast('المسؤول اتغير'); await refresh(); };
C.enrol = async (el) => { if (!el.value) return; await post(`/companies/${c.id}/sequence`, { sequence_id: el.value }); toast('المتابعة بدأت'); await refresh(); };
A.stopSeq = async () => { await del(`/companies/${c.id}/sequence`); await refresh(); };
A.restore = async (el) => { await patch('/companies/' + c.id, { restore_phone: el.dataset.n }); await refresh(); };
A.doneTask = async (el) => { await patch('/tasks/' + el.dataset.id, { done: 1 }); toast('خلصت'); if (el.closest('[data-tasks]')) reload(); else await refresh(); };
A.addContact = () => modal('ضيف شخص', `<label class="l">الاسم<input name="name" required></label><div class="two"><label class="l">الوظيفة<input name="role"></label><label class="l">الموبايل<input name="phone" class="ltr" inputmode="tel"></label></div><label class="l">الإيميل<input name="email" type="email" class="ltr"></label>`, { form: 'contact', footer: '<button class="b o">حفظ</button>' });
F.contact = async (f) => { await post(`/companies/${c.id}/contacts`, vals(f)); A.close(); await refresh(); };
A.delContact = async (el) => { const x = c.contacts.find((y) => y.id == el.dataset.id); ask('مسح شخص', `${x.name} هيتمسح من الشركة.`, 'امسحه', async () => { await del('/contacts/' + x.id); await refresh(); }, 1); };
A.newTask = () => modal('مهمة أو ميعاد', `<label class="l">إيه المطلوب<input name="title" required></label><label class="l">النوع<select name="kind">${opts(['call', 'whatsapp', 'email', 'meeting', 'todo'].map((k) => [k, KIND[k][1]]))}</select></label><div class="two"><label class="l">اليوم<input type="date" name="date" value="${shift(today(), 1)}"></label><label class="l">الساعة بتوقيت مصر<input type="time" name="time" value="11:00"></label></div>`, { form: 'task', data: { company_id: c?.id }, footer: '<button class="b o">حفظ</button>' });
F.task = async (f) => { await post('/tasks', { ...vals(f), ...f._data }); A.close(); toast('اتضافت'); if (f._data.company_id) await refresh(); else reload(); };

const FIELDS = (x = {}) => `<label class="l">اسم الشركة<input name="name" required value="${e(x.name)}"></label><div class="two"><label class="l">الدولة<input name="country" list="cty" value="${e(x.country || 'السعودية')}"></label><label class="l">المدينة<input name="city" value="${e(x.city)}"></label><label class="l">المجال<input name="industry" list="ind" value="${e(x.industry)}"></label><label class="l">الموقع<input name="domain" class="ltr" value="${e(x.domain)}"></label></div><label class="l">التليفونات، وبين كل رقم والتاني /<input name="phones" class="ltr" value="${e(x.phones)}"></label><label class="l">الإيميل<input name="email" class="ltr" value="${e(x.email)}"></label>
<datalist id="cty">${S.facets.country.map((v) => `<option value="${e(v.v)}">`).join('')}</datalist><datalist id="ind">${S.facets.industry.map((v) => `<option value="${e(v.v)}">`).join('')}</datalist>`;
A.newCo = () => modal('شركة جديدة', FIELDS() + `<label class="l">ليه عميل محتمل<input name="why"></label><label class="l">نعرض عليهم إيه<input name="pitch"></label>`, { form: 'newCo', wide: 1, footer: '<button class="b o">ضيف الشركة</button>' });
F.newCo = async (f) => { const r = await post('/companies', vals(f)); A.close(); location.hash = '#/c/' + r.id; };
A.editCo = () => modal('تعديل الشركة', FIELDS({ ...c, phones: [...c.phones.map((x) => x.n), ...c.bad].join(' / ') }) + `<div class="two"><label class="l">الحالة<select name="status">${opts(Object.entries(STATUS).map(([k, v]) => [k, v[0]]), c.status)}</select></label><label class="l">الترشيح<select name="tier">${opts(Object.entries(TIER), c.tier)}</select></label></div><label class="l">ليه عميل محتمل<textarea name="why">${e(c.why)}</textarea></label><label class="l">نعرض عليهم إيه<input name="pitch" value="${e(c.pitch)}"></label><label class="l">نكلم مين<input name="contact_role" value="${e(c.contact_role)}"></label><label class="l">أول رسالة<textarea name="first_message">${e(c.first_message)}</textarea></label><label class="l">ملاحظات<textarea name="notes">${e(c.notes)}</textarea></label>`, { form: 'editCo', wide: 1, footer: `<button class="b o">حفظ</button>${S.user.role === 'admin' ? '<button type="button" class="b t bad" data-a="delCo">مسح الشركة</button>' : ''}` });
F.editCo = async (f) => { await patch('/companies/' + c.id, vals(f)); A.close(); toast('اتحفظ'); await refresh(); };
A.delCo = () => ask('مسح الشركة', `${c.name} وكل اللي اتسجل عنها هيتمسح، ومش هيرجع.`, 'امسحها', async () => { await del('/companies/' + c.id); location.hash = '#/companies'; }, 1);
export const refreshCompany = refresh;
