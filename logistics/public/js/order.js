// صفحة طلب شحنة للعميل: من غير حساب
const key = location.pathname.split('/').pop();
let O = null, sent = 0;
ACT.lang = () => { setLang(LANG === 'ar' ? 'en' : 'ar'); draw(); };
ACT.again = () => draw();
async function draw(done) {
  try { O ||= await get('/order/' + key); } catch (e) { return paint($('#app'), h`<div class="app">${empty('circle-alert', e.message)}</div>`); }
  const sa = O.country === 'SA', top = h`<div class="row sp" style="margin-bottom:14px"><b style="font-size:20px">${O.company}</b><button class="btn s" data-act="lang">${LANG === 'ar' ? 'English' : 'العربية'}</button></div>`;
  if (done) return paint($('#app'), h`<main class="app go">${top}<span class="okc">${ic('check')}</span><h1>طلبك وصل</h1><p><span>${O.company}</span> · <span>هنراجعه ونبدأ الشحن</span></p><p class="mut"><span>بعت ${sent} طلب دلوقتي</span></p><button class="btn p big go-b" data-act="again">سجّل شحنة تانية</button></main>`);
  paint($('#app'), h`<main class="app" style="padding-bottom:40px">${top}<h1>شحنة جديدة</h1><p class="mut" style="margin-bottom:16px">${O.client}</p><form class="card" novalidate><div class="paste"><label class="f"><span>الصق رسالة العميل هنا والسيستم يملأ البيانات</span><textarea rows="3" data-msg></textarea></label><div class="row" style="margin-top:9px"><button type="button" class="btn s p" data-read>${ic('pencil')}<span>املأ البيانات</span></button><span class="sm good b" data-got role="status"></span></div></div>
    <div class="form">${[{ k: 'to_name', l: 'اسم المستلم', req: 1 }, { k: 'to_phone', l: 'جوال المستلم', type: 'tel', req: 1 }, { k: 'to_city', l: 'المدينة', opts: O.cities.map((c) => [c, c]) }, { k: 'to_area', l: 'الحي' }, { k: 'to_street', l: 'الشارع ورقم المبنى' }, sa ? { k: 'nat_address', l: 'العنوان الوطني المختصر', ph: 'RQMA4821' } : { k: 'landmark', l: 'علامة مميزة', ph: 'بجوار أو أمام' }, { k: 'cod', l: 'المطلوب تحصيله', type: 'num', ph: '0' }, { k: 'content', l: 'المحتوى' }].map(field)}</div><div class="err-box" role="alert" hidden></div><button class="btn p big" style="margin-top:18px">ابعت الطلب</button></form></main>`);
  const f = $('form'), box = $('[data-msg]'), err = $('.err-box'), show = (m) => { err.hidden = false; err.textContent = tr(m); };
  const read = async () => { if (!box.value.trim()) return box.focus(); try { const r = (await post(`/order/${key}/parse`, { text: box.value })).rows[0] || {}; let n = 0; for (const [k, v] of Object.entries(r)) if (f[k]) { f[k].value = v; n++; } $('[data-got]').textContent = tr(n ? `اتملت ${n} خانات، راجعها` : 'مفيش بيانات واضحة في الرسالة'); } catch (e) { toast(e.message); } };
  $('[data-read]').addEventListener('click', read); box.addEventListener('paste', () => setTimeout(read));
  f.addEventListener('submit', async (e) => { e.preventDefault(); const b = $('button.big', f); b.disabled = true; err.hidden = true; try { await post('/order/' + key, values(f)); sent++; await draw(true); scrollTo(0, 0); } catch (x) { show(x.message); } b.disabled = false; });
}
draw();
