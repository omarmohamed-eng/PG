import { S, t, h, $, put, ic, api, toast, look } from './core.js';
document.documentElement.dir = S.lang === 'en' ? 'ltr' : 'rtl'; document.documentElement.lang = S.lang;
const tok = location.pathname.split('/')[2]; let n = 0;
const L = ['', 'سيئة جداً', 'مش كويسة', 'عادية', 'كويسة', 'ممتازة'];
try {
  const d = await api(`rate/${tok}`), why = new Set(d.picked); n = d.rating || 0; look(d.look); document.title = d.company;
  const draw = () => {
    const v = $('#nt')?.value ?? d.note ?? '';
    put('#app', h`<div class="rt"><form class="card" id="f">${d.look.logo && h`<span class="lg" style="margin:auto"><img src="${d.look.logo}" alt="${d.company}"></span>`}<span class="mu">${d.company}</span><h1>${d.question || (d.agent ? t('خدمة {n} كانت عاملة إزاي؟', { n: d.agent }) : t('الخدمة كانت عاملة إزاي؟'))}</h1><div class="st5">${[1, 2, 3, 4, 5].map((i) => h`<button type="button" data-n="${i}" class="${i <= n ? 'on' : ''}" aria-label="${i}: ${t(L[i])}">${ic('star', 42)}</button>`)}</div><b style="min-height:24px">${n ? t(L[n]) : ''}</b>${n > 0 && n < 4 && d.why.length > 0 && h`<div><div class="mu s" style="margin-bottom:9px">${t('إيه السبب؟')}</div><div class="why">${d.why.map((w) => h`<button type="button" data-w="${w}" class="${why.has(w) ? 'on' : ''}" aria-pressed="${why.has(w)}">${w}</button>`)}</div></div>`}<textarea id="nt" rows="3" maxlength="500" placeholder="${n && n < 4 ? t('إيه اللي ضايقك؟') : t('تحب تقول حاجة؟')}">${v}</textarea><button class="btn" ${n ? '' : 'disabled'}>${t('ابعت التقييم')}</button></form></div>`);
    $('#f').onsubmit = async (e) => { e.preventDefault(); try { await api(`rate/${tok}`, { rating: n, note: $('#nt').value, why: [...why] }); put('#app', h`<div class="rt"><div class="card"><span style="color:var(--grn);margin:auto">${ic('circle-check', 56)}</span><h1>${t('شكراً، رأيك وصل')}</h1></div></div>`); } catch (x) { toast(x.message, 1); } };
  };
  draw(); $('#app').onclick = (e) => { const b = e.target.closest('[data-n]'), w = e.target.closest('[data-w]'); if (b) n = +b.dataset.n; else if (w) why.has(w.dataset.w) ? why.delete(w.dataset.w) : why.add(w.dataset.w); else return; draw(); };
} catch (e) { put('#app', h`<div class="rt"><div class="card"><h2>${e.message}</h2></div></div>`); }
