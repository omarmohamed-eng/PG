import { S, A, F, C, $, $$, e, ic, num, money, get, post, patch, del, toast, modal, ask, av, people, opts, pic, when, today, shift, date, dayOf, main, empty, vals, count, reload } from './core.js';
import { current, refreshCompany, QS } from './company.js';

let D = [], tab = 'board';
const head = () => `<div class="ph"><h1>الصفقات</h1><div class="seg">${[['', 'اللوحة'], ['quotes', 'عروض الأسعار'], ['forecast', 'التوقع']].map(([k, l]) => `<a class="${(tab === 'board' ? '' : tab) === k ? 'on' : ''}" href="#/deals${k ? '/' + k : ''}">${l}</a>`).join('')}</div></div>`;
export async function deals(t) {
  tab = t || 'board';
  if (tab === 'quotes') return quotes(await get('/quotes')); if (tab === 'forecast') return forecast(await get('/forecast'));
  const [d, f] = await Promise.all([get('/deals'), get('/forecast')]); D = d; board(f.months[0], f.target);
}
function goal(m, target) { const exp = m.won + m.open.weighted, max = Math.max(target, exp, 1); return `<div class="g" style="max-width:560px"><div class="f sb w sm" style="margin-bottom:7px"><span>اتقفل <b>${money(m.won)}</b></span><span>متوقع ${money(exp)}</span>${target ? `<span class="mut">الهدف ${num(target)}</span>` : S.user.role === 'admin' ? '<a class="lk" style="min-height:0" href="#/settings/general">حدد هدف الشهر</a>' : ''}</div><div class="goal"><i style="width:${exp / max * 100}%;background:#a9d9c5"></i><i style="width:${m.won / max * 100}%;background:var(--ok)"></i></div></div>`; }
function card(d) {
  const days = Math.floor((Date.now() - Date.parse(d.stage_at)) / 864e5), stuck = d.kind === 'open' && days >= 7;
  return `<button class="dc" draggable="true" data-a="openDeal" data-id="${d.id}"><img src="${pic(d.industry)}" alt="" loading="lazy"><div><div class="f sb" style="align-items:baseline"><b class="cut g nmx" dir="auto">${e(d.cname)}</b><b>${num(d.value)}</b></div><div class="sm mut cut">${e(d.title)}</div><div class="f sm" style="margin-top:8px">${av(d.owner_id)}<span class="${stuck ? 'bad' : 'mut'}">${d.kind === 'won' ? 'اتقفلت ' + when(d.closed_at, 0) : d.kind === 'lost' ? e(d.lost_reason) : stuck ? `واقفة من ${num(days)} ${days < 11 ? 'أيام' : 'يوم'}` : 'متوقعة ' + date(d.close_date)}</span></div></div></button>`;
}
function board(m, target) {
  main().innerHTML = `<div class="page">${head()}${D.length ? `<div class="f w sb" style="margin-bottom:18px">${goal(m, target)}<button class="b o" data-a="pickCo">${ic('plus')} صفقة جديدة</button></div><div class="kan">${S.stages.map((s) => { const x = D.filter((d) => d.stage_id === s.id); return `<section class="col" style="--c:${e(s.color)}" data-stage="${s.id}"><div class="f sb"><b>${e(s.name)}</b><span class="sm mut">${num(x.reduce((a, d) => a + d.value, 0))}</span></div>${x.map(card).join('') || '<p class="sm mut" style="padding:20px 4px">فاضية</p>'}</section>`; }).join('')}</div>` : empty('لسه مفيش صفقات', 'أول ما تسجل مكالمة "مهتم" أو "ميعاد"، الصفقة بتتفتح هنا لوحدها.', '<a class="b" href="#/">روح للمكالمات</a>')}</div>`;
}
addEventListener('dragstart', (ev) => { const c = ev.target.closest?.('.dc'); if (c) ev.dataTransfer.setData('text/plain', c.dataset.id); });
addEventListener('dragover', (ev) => { const c = ev.target.closest?.('.col'); $$('.col.over').forEach((x) => x !== c && x.classList.remove('over')); if (c) { ev.preventDefault(); c.classList.add('over'); } });
addEventListener('drop', async (ev) => { const c = ev.target.closest?.('.col'); if (!c) return; ev.preventDefault(); c.classList.remove('over'); const d = D.find((x) => x.id == ev.dataTransfer.getData('text/plain')); if (d && d.stage_id != c.dataset.stage) try { await move(d, Number(c.dataset.stage)); } catch (x) { toast(x.message, 1); } });
async function move(d, stage) {
  const s = S.stages.find((x) => x.id === stage);
  if (s.kind === 'lost') return void modal('مكملتش ليه؟', `<select name="reason" aria-label="السبب">${opts(['السعر', 'اختاروا شركة تانية', 'أجلوا الموضوع', 'مردوش بعد العرض', 'مش محتاجين دلوقتي'].map((x) => [x, x]))}</select>`, { form: 'lost', data: { id: d.id, stage }, footer: '<button class="b o">حفظ</button>' });
  await patch('/deals/' + d.id, { stage_id: stage }); toast(s.kind === 'won' ? `مبروك، ${d.cname} بقوا عملاء` : `اتنقلت لـ${s.name}`); await after();
}
F.lost = async (f) => { await patch('/deals/' + f._data.id, { stage_id: f._data.stage, reason: vals(f).reason }); A.close(); await after(); };
const after = async () => { if (location.hash.startsWith('#/deals')) reload(); else await refreshCompany(); };
A.openDeal = async (el) => {
  const d = D.find((x) => x.id == el.dataset.id) || current()?.deals.find((x) => x.id == el.dataset.id); if (!d) return;
  modal(d.cname, `<label class="l">الصفقة<input name="title" value="${e(d.title)}"></label><div class="two"><label class="l">القيمة<input name="value" type="number" min="0" value="${d.value}"></label><label class="l">تقفل إمتى<input name="close_date" type="date" value="${e(d.close_date)}"></label><label class="l">المرحلة<select name="stage_id">${opts(S.stages.map((s) => [s.id, s.name]), d.stage_id)}</select></label><label class="l">المسؤول<select name="owner_id">${people(d.owner_id, 'محدش')}</select></label></div><div class="f w" style="gap:0 18px"><a class="lk" href="#/c/${d.company_id}" data-a="closeGo">${ic('buildings')} ملف الشركة</a>${/^https/.test(d.project_url || '') ? `<a class="lk" href="${e(d.project_url)}" target="_blank" rel="noopener">${ic('list-checks')} المشروع في Tasks</a>` : ''}</div>`, { form: 'deal', data: d, footer: '<button class="b o">حفظ</button><button type="button" class="b t bad" data-a="delDeal">مسح</button>' });
};
A.closeGo = () => { $('dialog')?.close(); return 'native'; };
F.deal = async (f) => { const d = f._data, { stage_id, ...o } = vals(f); await patch('/deals/' + d.id, o); A.close(); if (Number(stage_id) !== d.stage_id) await move(d, Number(stage_id)); else { toast('اتحفظ'); await after(); } };
A.delDeal = (el) => { const d = el.closest('form')._data; ask('مسح الصفقة', `${d.title} هتتمسح ومش هترجع.`, 'امسحها', async () => { await del('/deals/' + d.id); await after(); }, 1); };
const newDeal = (c) => modal('صفقة جديدة', `<p style="margin-bottom:12px"><b><bdi>${e(c.name)}</bdi></b></p><label class="l">الصفقة<input name="title" value="${e(c.pitch)}" required></label><div class="two"><label class="l">القيمة<input name="value" type="number" min="0" required></label><label class="l">تقفل إمتى<input name="close_date" type="date" value="${shift(today(), 30)}"></label></div><label class="l">المرحلة<select name="stage_id">${opts(S.stages.filter((s) => s.kind === 'open').map((s) => [s.id, s.name]))}</select></label>`, { form: 'newDeal', data: { company_id: c.id }, footer: '<button class="b o">افتح الصفقة</button>' });
A.newDeal = () => newDeal(current());
F.newDeal = async (f) => { await post('/deals', { ...vals(f), ...f._data }); A.close(); toast('الصفقة اتفتحت'); await after(); };
/* company picker shared by deals and quotes */
let pickGo = null;
const pickCo = (fn) => { pickGo = fn; modal('أنهي شركة؟', `<input data-i="pick" placeholder="اسم الشركة" aria-label="اسم الشركة"><div id="picks" style="min-height:220px;margin-top:10px"></div>`); };
A.pickCo = () => pickCo(newDeal); A.pickQuote = () => pickCo((c) => editor(c));
let t; addEventListener('input', (ev) => { if (ev.target.dataset?.i !== 'pick') return; clearTimeout(t); t = setTimeout(async () => { const v = ev.target.value.trim(); if (v.length < 2) return; const r = await get('/companies?q=' + encodeURIComponent(v)); if ($('#picks')) $('#picks').innerHTML = r.rows.slice(0, 7).map((c) => `<button class="row" style="width:100%;text-align:start" data-a="picked" data-id="${c.id}"><img src="${pic(c.industry, 1)}" alt="" style="width:42px;height:42px;border-radius:9px"><span class="g"><b><bdi>${e(c.name)}</bdi></b><br><span class="sm mut">${e(c.main_country)}</span></span></button>`).join('') || '<p class="mut">مفيش شركة بالاسم ده.</p>'; }, 250); });
A.picked = async (el) => { const c = await get('/companies/' + el.dataset.id); pickGo(c); };
/* quotes */
let Q = [];
function quotes(q) {
  Q = q;
  main().innerHTML = `<div class="page">${head()}<div class="f" style="justify-content:flex-end;margin-bottom:10px"><button class="b o" data-a="pickQuote">${ic('plus')} عرض سعر</button></div>${q.length ? `<table class="tb"><thead><tr><th>العرض</th><th>الشركة</th><th>المبلغ</th><th>الحالة</th><th>اتفتح</th><th>ساري لحد</th><th></th></tr></thead><tbody>${q.map((x) => `<tr data-a="editQuote" data-id="${x.id}"><td class="hm"><b><bdi>${e(x.number)}</bdi></b></td><td class="nm"><bdi>${e(x.cname)}</bdi></td><td>${num(x.total)} <bdi>${e(x.currency)}</bdi></td><td><span class="chip ${QS[x.status][1]}">${QS[x.status][0]}</span></td><td class="hm mut">${x.views ? num(x.views) + ' · ' + when(x.last_view) : 'لسه'}</td><td class="hm ${x.valid_until < today() && x.status !== 'accepted' ? 'bad' : 'mut'}">${date(x.valid_until)}</td><td><button class="ib" data-a="shareQuote" data-id="${x.id}" aria-label="ابعت العرض">${ic('paper-plane-tilt')}</button></td></tr>`).join('')}</tbody></table>` : empty('لسه مفيش عروض أسعار', 'العميل بيفتح العرض من رابط، وانت بتعرف أول ما يفتحه، ويقدر يوافق عليه من موبايله.')}</div>`;
}
const line = (i = {}) => `<div class="qi"><input name="n" placeholder="البند" aria-label="البند" value="${e(i.name)}"><input name="q" type="number" min="0" step="any" value="${i.qty ?? 1}" aria-label="الكمية"><input name="p" type="number" min="0" step="any" value="${i.price ?? ''}" placeholder="السعر" aria-label="السعر"><button type="button" class="ib" data-a="rmLine" aria-label="شيل البند">${ic('x')}</button></div>`;
function editor(c, q) {
  modal(q ? 'تعديل ' + q.number : 'عرض سعر جديد', `<p style="margin-bottom:12px"><b><bdi>${e(c.name)}</bdi></b></p><div id="lines">${(q?.items || [{ name: c.pitch }]).map(line).join('')}</div><button type="button" class="lk" data-a="addLine">${ic('plus')} بند</button><div class="two" style="margin-top:10px"><label class="l">خصم %<input name="discount" type="number" min="0" max="100" step="any" value="${q?.discount ?? 0}"></label><label class="l">ضريبة %<input name="vat" type="number" min="0" max="100" step="any" value="${q?.vat ?? S.company.vat}"></label><label class="l">العملة<select name="currency">${opts(['SAR', 'AED', 'KWD', 'QAR', 'BHD', 'OMR', 'USD', 'EGP'].map((x) => [x, x]), q?.currency || S.company.currency)}</select></label><label class="l">ساري لحد<input name="valid_until" type="date" value="${e(q?.valid_until || shift(today(), S.company.quoteDays))}"></label><label class="l">لغة العرض<select name="lang">${opts([['ar', 'عربي'], ['en', 'English']], q?.lang)}</select></label></div><label class="l">ملاحظات وشروط<textarea name="notes">${e(q ? q.notes : S.company.quoteNote)}</textarea></label><div class="f sb"><span>المطلوب</span><b style="font-size:23px" id="qtot"></b></div>`, { form: 'quote', wide: 1, data: { id: q?.id, company_id: c.id }, footer: '<button class="b o">حفظ العرض</button>' }); sum();
}
const lines = () => $$('.qi').map((r) => ({ name: $('[name=n]', r).value.trim(), qty: Number($('[name=q]', r).value), price: Number($('[name=p]', r).value) }));
function sum() { const f = $('[data-f=quote]'); if (!f) return; const s = lines().reduce((a, i) => a + i.qty * i.price, 0) * (1 - f.discount.value / 100); $('#qtot').innerHTML = `${num(s * (1 + f.vat.value / 100))} <bdi>${e(f.currency.value)}</bdi>`; }
addEventListener('input', (ev) => { if (ev.target.closest?.('[data-f=quote]')) sum(); });
A.addLine = () => { $('#lines').insertAdjacentHTML('beforeend', line()); $('.qi:last-child input').focus(); }; A.rmLine = (el) => { if ($$('.qi').length > 1) el.closest('.qi').remove(); sum(); };
A.newQuote = () => editor(current());
A.editQuote = (el) => { const q = Q.find((x) => x.id == el.dataset.id); if (q.status === 'accepted') return share(q); editor({ id: q.company_id, name: q.cname }, q); };
F.quote = async (f) => { const { n, q, p, ...o } = vals(f), r = await post('/quotes', { ...o, items: lines(), ...f._data }); A.close(); await after(); share({ ...r, lang: o.lang }); };
A.shareQuote = (el) => share(Q.find((x) => x.id == el.dataset.id) || current().quotes.find((x) => x.id == el.dataset.id));
function share(q) {
  const u = `${location.origin}/q/${q.token}`, text = q.lang === 'en' ? `Here is our quote ${q.number}: ${u}` : `عرض السعر ${q.number}: ${u}`;
  modal('ابعت العرض', `<p class="mut" style="margin-bottom:12px">هنعرفك أول ما العميل يفتحه أو يوافق عليه.</p><input readonly class="ltr" value="${e(u)}" aria-label="رابط العرض"><div class="f w" style="margin-top:14px"><button class="b o" data-a="copyQ">${ic('copy')} انسخ الرابط</button><a class="b gr" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}" data-a="sentQ">${ic('whatsapp-logo-f')} واتساب</a><a class="b" target="_blank" href="${e(u)}">${ic('eye')} شوفه</a></div>`, { data: q });
}
const mark = (el) => post(`/quotes/${el.closest('dialog>div')._data.id}/sent`).then(after);
A.copyQ = async (el) => { await navigator.clipboard.writeText($('dialog input').value); toast('الرابط اتنسخ'); await mark(el); }; A.sentQ = (el) => { mark(el).catch(() => {}); return 'native'; };
/* forecast */
const MN = (m) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + '-15T00:00:00Z'));
function forecast(f) {
  const max = Math.max(1, ...f.people.map((p) => Math.max(p.target, p.won + p.open.weighted)));
  main().innerHTML = `<div class="page">${head()}<div class="gr2" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">${f.months.map((m) => `<section class="card"><h2>${MN(m.month)}</h2><p style="font-size:30px;font-weight:700;margin-top:6px">${money(m.won + m.open.weighted)}</p><p class="mut">متوقع. اتقفل منهم ${money(m.won)}</p><p class="sm mut" style="margin-top:8px">${m.open.n ? `${count(m.open.n, 'صفقة واحدة مفتوحة', 'صفقتين مفتوحتين', 'صفقات مفتوحة', 'صفقة مفتوحة')} بـ${money(m.open.sum)}` : 'مفيش صفقات مفتوحة متوقعة'}</p></section>`).join('')}</div>
  <section class="card" style="margin-top:18px"><h2 style="margin-bottom:10px">الفريق في ${MN(f.months[0].month)}</h2>${f.people.map((p) => `<div class="row">${av(p.id)}<div style="width:140px" class="cut">${e(p.name)}</div><div class="goal g"><i style="width:${(p.won + p.open.weighted) / max * 100}%;background:#a9d9c5"></i><i style="width:${p.won / max * 100}%;background:var(--ok)"></i></div><div class="sm" style="min-width:150px">${money(p.won)}${p.target ? ` <span class="mut">من ${num(p.target)}</span>` : ''}</div></div>`).join('')}<p class="sm mut" style="margin-top:12px">الأخضر الغامق اتقفل. الفاتح متوقع، يعني قيمة كل صفقة في نسبة نجاح مرحلتها.</p></section></div>`;
}
