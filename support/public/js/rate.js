import { S, t, h, $, put, ic, api, toast } from './core.js';
document.documentElement.dir = S.lang === 'en' ? 'ltr' : 'rtl'; document.documentElement.lang = S.lang;
const tok = location.pathname.split('/')[2]; let n = 0;
const L = ['', 'سيئة جداً', 'مش كويسة', 'عادية', 'كويسة', 'ممتازة'];
try {
  const d = await api(`rate/${tok}`); n = d.rating || 0;
  const draw = () => { const v = $('#nt')?.value ?? d.note ?? ''; put('#app', h`<div class="rt"><form class="card" id="f"><span class="mu">${d.company}</span><h1>${d.agent ? t('خدمة {n} كانت عاملة إزاي؟', { n: d.agent }) : t('الخدمة كانت عاملة إزاي؟')}</h1><div class="st5">${[1, 2, 3, 4, 5].map((i) => h`<button type="button" data-n="${i}" class="${i <= n ? 'on' : ''}" aria-label="${i}: ${t(L[i])}">${ic('star', 42)}</button>`)}</div><b style="min-height:24px">${n ? t(L[n]) : ''}</b><textarea id="nt" rows="3" maxlength="500" placeholder="${n && n < 4 ? t('إيه اللي ضايقك؟') : t('تحب تقول حاجة؟')}">${v}</textarea><button class="btn" ${n ? '' : 'disabled'}>${t('ابعت التقييم')}</button></form></div>`); $('#f').onsubmit = async (e) => { e.preventDefault(); try { await api(`rate/${tok}`, { rating: n, note: $('#nt').value }); put('#app', h`<div class="rt"><div class="card"><span style="color:var(--grn);margin:auto">${ic('circle-check', 56)}</span><h1>${t('شكراً، رأيك وصل')}</h1></div></div>`); } catch (x) { toast(x.message, 1); } }; };
  draw(); $('#app').onclick = (e) => { const b = e.target.closest('[data-n]'); if (b) { n = +b.dataset.n; draw(); } };
} catch (e) { put('#app', h`<div class="rt"><div class="card"><h2>${e.message}</h2></div></div>`); }
