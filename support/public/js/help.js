import { S, t, h, $, put, ic, api } from './core.js';
const slug = location.pathname.split('/')[2], D = await api(`help/${slug}`).catch((e) => ({ error: e.message }));
const norm = (s) => s.toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
document.documentElement.dir = S.lang === 'en' ? 'ltr' : 'rtl'; document.documentElement.lang = S.lang;
if (D.error) put('#app', h`<div class="rt"><div class="card"><h2>${D.error}</h2></div></div>`);
else {
  document.title = `${D.name} · ${t('مركز المساعدة')}`;
  put('#app', h`<header class="hh"><div><div class="r sp"><b style="font-size:19px">${D.name}</b><span class="r">${D.chat && h`<a class="btn g sm" href="/chat/${D.chat}">${ic('message-circle', 17)}${t('كلمنا')}</a>`}<button class="btn sm" id="lg" style="background:#ffffff26">${S.lang === 'en' ? 'عربي' : 'English'}</button></span></div><h1>${t('نقدر نساعدك في إيه؟')}</h1><div class="q">${ic('search', 19)}<input id="q" type="search" placeholder="${t('استبدال، شحن، فاتورة')}" aria-label="${t('بحث')}"></div></div></header><main class="hb" id="b"></main>`);
  $('#lg').onclick = () => { localStorage.lang = S.lang === 'en' ? 'ar' : 'en'; location.reload(); };
  const draw = () => {
    const id = +location.hash.slice(1), a = D.articles.find((x) => x.id === id), q = norm($('#q').value.trim()), l = D.articles.filter((x) => !q || norm(`${x.title} ${x.body}`).includes(q));
    const chat = D.chat && h`<section class="card r wrap sp"><div><h2>${t('ما لقيتش إجابتك؟')}</h2><span class="mu">${D.open ? t('الفريق موجود دلوقتي') : t('سيب رسالتك وهنرد أول ما نفتح')}</span></div><a class="btn" href="/chat/${D.chat}">${ic('message-circle', 18)}${t('كلمنا')}</a></section>`;
    if (a && !q) put('#b', h`<article class="card" style="padding:26px"><a class="r mu b" href="#" style="gap:6px;text-decoration:none">${ic('arrow-right', 18, 'flip')}${t('كل الأسئلة')}</a><h1 style="margin:14px 0 10px">${a.title}</h1><div class="art" style="font-size:16px;line-height:1.9">${a.body}</div><div class="r wrap" id="v" style="border-top:1px solid var(--line);margin-top:22px;padding-top:16px"><span class="mu">${t('المقال ده فادك؟')}</span><button class="btn g sm" data-v="1">${ic('thumbs-up', 16)}${t('أيوه')}</button><button class="btn g sm" data-v="">${ic('thumbs-down', 16)}${t('لأ')}</button></div></article>${chat}`);
    else put('#b', h`${l.length ? [...new Set(l.map((x) => x.section))].map((s) => h`<section class="card"><h2 style="margin-bottom:8px">${s || t('أسئلة عامة')}</h2>${l.filter((x) => x.section === s).map((x) => h`<a class="qs" href="#${x.id}" style="color:inherit;text-decoration:none">${x.title}${ic('chevron-left', 19, 'flip mu')}</a>`)}</section>`) : h`<section class="card empty"><b>${t('مفيش نتيجة')}</b></section>`}${chat}`);
  };
  draw(); $('#q').oninput = draw; addEventListener('hashchange', () => { $('#q').value = ''; draw(); scrollTo(0, 0); });
  $('#b').onclick = (e) => { const v = e.target.closest('[data-v]'); if (v) api(`help/${slug}/${location.hash.slice(1)}/vote`, { yes: !!v.dataset.v }).catch(() => {}).then(() => { put('#v', h`<b>${t('شكراً لرأيك')}</b>`); }); };
}
