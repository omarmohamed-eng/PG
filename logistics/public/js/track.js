// صفحة التتبع للمستلم: من غير تسجيل دخول
const token = location.pathname.split('/').pop();
let T = null;
const steps = () => [['created', 'package', 'تم تسجيل الشحنة'], ...(T.from_city !== T.to_city ? [['departed', 'truck', 'على الطريق لمدينتك']] : []), ['received', 'warehouse', 'في مستودع مدينتك'], ['assigned', 'bike', 'مع المندوب'], ['delivered', 'circle-check', 'تم التسليم']];
let liveMap = null, liveOff = null;
async function draw() {
  liveOff?.(); liveOff = null; drop(liveMap?.map); liveMap = null;
  try { T = await get('/track/' + token); } catch (e) { return paint($('#app'), h`<div class="app">${empty('search', e.message)}</div>`); }
  ME = { currency: T.currency, company: { country: T.country } };
  const at = {}; for (const e of T.events) at[e.kind] = e.at; if (at.arrived && !at.received) at.received = at.arrived;
  const S = steps(), reached = Math.max(...S.map(([k], i) => (at[k] ? i : 0))), open = !['delivered', 'returned', 'cancelled'].includes(T.stage), sa = T.country === 'SA';
  const title = T.stage === 'delivered' ? 'شحنتك وصلت' : T.stage === 'returned' ? 'الشحنة رجعت للمتجر' : T.stage === 'cancelled' ? 'الشحنة اتلغت' : T.flag ? 'المندوب لم يقدر يسلمك' : T.stage === 'courier' ? 'المندوب في الطريق ليك' : T.stage === 'road' ? 'شحنتك على الطريق لمدينتك' : 'شحنتك بتتجهز';
  paint($('#app'), h`<main class="app" style="padding-bottom:40px"><div class="row sp" style="margin-bottom:14px"><b style="font-size:20px">${T.company}</b><button class="btn s" data-act="lang">${LANG === 'ar' ? 'English' : 'العربية'}</button></div><div class="stack">
    <section class="hero" style="--im:url(/img/${T.stage === 'road' ? 'truck' : T.stage === 'courier' || T.stage === 'delivered' ? 'courier' : 'hub'}.jpg)"><p style="margin:0"><span>مرحباً</span> ${T.name}</p><h1>${title}</h1><p style="margin-bottom:0"><span>من</span> <span>${T.client}</span> · <span class="ltr">${T.code}</span></p></section>
    ${T.courier && !T.flag && h`<section class="card row"><span class="av">${T.courier.name[0]}</span><div class="f1"><b>${T.courier.name}</b><small class="sub">${T.courier.ahead ? h`<span>قبلك ${T.courier.ahead} عميل</span>` : 'إنت العميل الجاي'}</small></div><a class="btn" href="tel:${T.courier.phone}">${ic('phone')}<span>اتصال</span></a></section>`}
    ${T.live && h`<section class="card"><header><h2>${T.live.kind === 'courier' ? 'المندوب فين دلوقتي' : 'الشاحنة فين دلوقتي'}</h2><span class="mut sm" data-seen>${since(T.live.loc_at)}</span></header>${mapBox('', 'مكان الشحنة الآن')}${T.live.left && h`<p class="mut sm" style="margin-top:10px"><span>باقي حوالي ${nf(T.live.left.km)} كم</span></p>`}</section>`}
    ${T.otp && h`<section class="card"><div class="cod" style="margin:0"><span>رمز التسليم، قوله للمندوب بعد ما تستلم</span><b class="ltr">${T.otp}</b></div></section>`}
    ${open && T.attempt && T.flag && h`<section class="card"><h2>المندوب سجّل: <span>${REASON[T.attempt.reason]}</span></h2><p class="mut">${dt(T.attempt.at)}</p>${T.attempt.disputed ? h`<p class="b good" style="margin-top:10px">وصلنا اعتراضك وهنراجعه</p>` : h`<div class="row wrap" style="margin-top:12px">${btn2('dispute', 'المندوب لم يحضر', 'd')}${btn2('reschedule', 'اختار موعد تاني', 'p')}</div>`}</section>`}
    ${open && !T.confirmed && h`<section class="card"><h2>الطلب ده بتاعك؟</h2><p class="mut" style="margin-bottom:12px">تأكيدك بيخلي الشحنة تطلع أسرع.</p>${btn2('confirm', 'أيوه، أكد الطلب', 'p big')}</section>`}
    <section class="card"><ul class="tl">${S.map(([k, i, l], n) => h`<li class="${n <= reached ? '' : 'todo'}"><span class="c">${ic(i)}</span><div><b>${l}</b><div class="mut sm">${at[k] ? dt(at[k]) : ''}</div></div></li>`)}</ul></section>
    <section class="card"><dl class="kv"><dt>المطلوب دفعه</dt><dd>${T.stage === 'delivered' ? 'تم' : T.cod ? mny(T.cod) : 'مدفوع'}</dd>${T.promised && open && h`<dt>موعد التسليم</dt><dd>${dd(T.promised)}</dd>`}${sa && h`<dt>العنوان الوطني</dt><dd class="ltr">${T.nat_address || '-'}</dd>`}${T.landmark && h`<dt>علامة مميزة</dt><dd>${T.landmark}</dd>`}</dl>${open && h`<div class="row wrap" style="margin-top:16px">${btn2('address', 'وضّح عنوانك', 's')}${!T.flag && btn2('reschedule', 'غيّر الموعد', 's')}</div>`}</section>
    ${T.stage === 'delivered' && (T.rating ? h`<section class="card"><b class="good">شكراً على تقييمك</b></section>` : h`<section class="card"><h2>إيه رأيك في الخدمة؟</h2><div class="row" style="margin-top:12px">${[1, 2, 3, 4, 5].map((n) => h`<button class="btn f1" data-act="rate" data-n="${n}" aria-label="${n} من 5">${n}</button>`)}</div></section>`)}
    <p style="text-align:center"><a href="#" data-act="complain">عندك مشكلة؟ ابعت شكوى</a></p></div></main>`);
  if (!T.live) return;
  // المكان بيتحدث لوحده، ولو الحالة اتغيرت الصفحة كلها تتجدد
  liveMap = await oneMap($('[data-map]'), T.live).catch(() => null);
  liveOff = every(15, async () => { const n = await get('/track/' + token); if (!n.live || n.stage !== T.stage || n.flag !== T.flag) return draw(); liveMap?.move(n.live); const s = $('[data-seen]'); if (s) paint(s, since(n.live.loc_at)); });
}
const btn2 = (a, t, c) => h`<button class="btn ${c}" data-act="${a}"><span>${t}</span></button>`;
const send = async (a, b, m) => { await post(`/track/${token}/${a}`, b); toast(m); await draw(); };
refresh = draw;
ACT.lang = () => { setLang(LANG === 'ar' ? 'en' : 'ar'); draw(); };
ACT.confirm = () => send('confirm', {}, 'تم تأكيد الطلب');
ACT.dispute = () => send('dispute', {}, 'وصلنا اعتراضك وهنراجعه');
ACT.rate = ({ n }) => ask({ title: 'تقييمك', ok: 'إرسال', fields: [{ k: 'note', l: 'تحب تقول حاجة؟', type: 'area', w: 1 }], send: (v) => post(`/track/${token}/rate`, { rating: n, note: v.note }) });
ACT.reschedule = () => ask({ title: 'اختار موعد تاني', fields: [{ k: 'date', l: 'اليوم', type: 'date', v: plus(T.today, 1), min: plus(T.today, 1), w: 1, req: 1 }], send: (v) => post(`/track/${token}/reschedule`, v) });
ACT.address = () => ask({ title: 'وضّح عنوانك', fields: [...(T.country === 'SA' ? [{ k: 'nat_address', l: 'العنوان الوطني المختصر', v: T.nat_address, ph: 'RQMA4821', w: 1 }] : []), { k: 'landmark', l: 'علامة مميزة', v: T.landmark, ph: 'بجوار أو أمام', w: 1 }, { k: 'here', l: 'الموقع', type: 'check', text: 'أنا في مكان التسليم دلوقتي، استخدم موقعي', w: 1 }], send: async (v) => post(`/track/${token}/address`, { ...v, ...(v.here ? await where() : {}) }) });
ACT.complain = () => ask({ title: 'إرسال شكوى', ok: 'إرسال', fields: [{ k: 'text', l: 'اكتب المشكلة', type: 'area', w: 1, req: 1 }], send: (v) => post(`/track/${token}/complain`, v), done: () => toast('وصلتنا الشكوى وهنرد خلال 7 أيام') });
draw();
