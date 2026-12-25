import { S, t, h, put, ic, api, look, stamp, dayT } from './core.js';
document.documentElement.dir = S.lang === 'en' ? 'ltr' : 'rtl'; document.documentElement.lang = S.lang;
const tok = location.pathname.split('/')[2];
async function draw() {
  try {
    const d = await api(`track/${tok}`); look(d.look); document.title = `${d.look.name} · ${d.number}`;
    const step = { new: 1, open: 2, pending: 2, solved: 3, closed: 3 }[d.status], say = d.state || { new: t('وصلتنا، وهنرد عليك قريب'), open: d.agent ? t('{n} شغال عليها دلوقتي', { n: d.agent }) : t('شغالين عليها دلوقتي'), pending: t('مستنيين ردك عشان نكمل'), solved: t('اتحلت'), closed: t('اتحلت') }[d.status];
    put('#app', h`<div class="rt"><div class="card tr"><div class="r sp">${d.look.logo ? h`<span class="lg"><img src="${d.look.logo}" alt="${d.look.name}"></span>` : h`<b>${d.look.name}</b>`}<span class="pill gry">${t('رقم')} ${d.number}</span></div><h1>${d.subject}</h1><div><div class="steps">${[1, 2, 3].map((i) => h`<i class="${i <= step ? 'on' : ''}"></i>`)}</div><div class="r" style="margin-top:12px;color:${d.status === 'pending' ? 'var(--amb)' : step === 3 ? 'var(--grn)' : 'var(--ac)'}">${ic(step === 3 ? 'circle-check' : d.status === 'pending' ? 'message-circle' : 'timer', 22)}<b>${say}</b></div>${d.resolve_due && h`<div class="mu s" style="margin-top:4px">${t('متوقع تخلص قبل {v}', { v: stamp(d.resolve_due) })}</div>`}</div>
      ${d.incident && h`<div class="ban ${d.incident.solved_at ? 'good' : 'warn'}">${ic(d.incident.solved_at ? 'circle-check' : 'siren', 21)}<div><b>${d.incident.title}</b>${d.incident.note && h`<div class="s">${d.incident.note}</div>`}</div></div>`}
      ${d.last && h`<div style="background:var(--page);border-radius:14px;padding:13px 15px"><div class="mu s">${t('آخر رد مننا')} · ${stamp(d.last.at)}</div><div class="art">${d.last.body}</div></div>`}<div class="r sp wrap" style="border-top:1px solid var(--line);padding-top:14px"><span class="mu s">${t('اتسجلت')} ${dayT(d.created_at)}</span><a class="btn g sm" href="/help/${d.look.slug}">${ic('headset', 16)}${t('المساعدة')}</a></div></div></div>`);
  } catch (e) { put('#app', h`<div class="rt"><div class="card"><h2>${e.message}</h2></div></div>`); return false; }
}
if (await draw() !== false) setInterval(() => { if (!document.hidden) draw(); }, 30e3);
