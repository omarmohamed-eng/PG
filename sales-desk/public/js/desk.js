import { S, A, $, e, ic, num, get, post, toast, pic, slot, can, main, empty, OUT, count, companies } from './core.js';
import * as Co from './company.js';

let q = null, sel = null, open = false;
export async function desk() {
  q = await get('/queue');
  if (!q.rows.some((r) => r.id === sel)) sel = (q.rows.find((r) => !r.done) || q.rows[0])?.id || null;
  Co.onPaint(paint); Co.setAfterLog(next);
  if (sel) await Co.load(sel);
  paint();
}
async function next(refresh) {
  q = await get('/queue'); const n = q.rows.find((r) => !r.done);
  if (!n) { sel = null; paint(); return; }
  sel = n.id; await Co.load(sel); paint(); (innerWidth < 860 ? window : $('.co')).scrollTo(0, 0);
}
const row = (r) => `<button class="qr ${r.id === sel ? 'on' : ''} ${r.done ? 'dn' : ''}" data-a="pickQ" data-id="${r.id}" ${r.id === sel ? 'aria-current="true"' : ''}><img src="${pic(r.industry, 1)}" alt=""><span class="g"><b class="cut nmx" dir="auto">${e(r.name)}</b><small class="cut">${r.done ? OUT[r.done] || '' : r.why && r.why !== 'أول مكالمة' ? e(r.why) : [r.industry, r.main_country].filter(Boolean).map(e).join(' · ')}</small></span><time>${r.done ? ic('check') : slot(r.slot)}</time></button>`;
/** Today against the person's own daily goals. */
const goals = () => { const g = S.user.goals || {}, x = [['calls', 'مكالمات'], ['messages', 'رسايل'], ['meetings', 'مواعيد']].filter(([k]) => g[k]); return x.length ? `<div class="meter">${x.map(([k, l]) => `<span class="${q.did[k] >= g[k] ? 'okc' : ''}">${l} <b>${num(q.did[k])}</b> من ${num(g[k])}${q.did[k] >= g[k] ? ' ' + ic('check') : ''}</span>`).join('')}</div>` : ''; };
const kept = () => Object.fromEntries([...document.querySelectorAll('.co details[data-keep],.page details[data-keep]')].map((d) => [d.dataset.keep, d.open]));
const keep = (k) => Object.entries(k).forEach(([n, o]) => { const d = $(`details[data-keep=${n}]`); if (d) d.open = o; });
function paint() {
  const was = main().dataset.sel === String(sel) ? kept() : {};
  const done = q.rows.filter((r) => r.done).length, all = q.rows.length, cur = q.rows.find((r) => r.id === sel), y = $('.q')?.scrollTop || 0, y2 = $('.co')?.scrollTop || 0, same = main().dataset.sel === String(sel);
  main().dataset.sel = sel;
  main().innerHTML = `<div class="desk"><aside class="q ${open ? 'open' : ''}" aria-label="قايمة النهارده"><div class="hd"><div class="f sb"><h2>قايمة ${e(S.user.name.split(' ')[0])}</h2><span class="sm mut">${num(done)} من ${num(all)} خلصوا</span></div><div class="bar" style="margin:8px 0 14px"><i style="width:${all ? done / all * 100 : 0}%"></i></div>${goals()}</div>
  ${q.messages ? `<a class="qr" href="#/tasks"><span class="av" style="width:50px;height:50px;border-radius:10px;background:var(--ok);font-size:21px">${ic('paper-plane-tilt')}</span><span class="g"><b>رسايل ومهام النهارده</b><small>${count(q.messages, 'واحدة مستنية', 'اتنين مستنيين', 'مستنيين', 'مستنية')}</small></span></a>` : ''}
  ${q.rows.map(row).join('')}<div style="padding:12px 10px">${can('edit') ? `<button class="b" style="width:100%" data-a="more">${ic('plus')} هات 10 كمان</button>` : ''}${q.off.length ? `<p class="sm mut" style="margin-top:10px">إجازة النهارده في ${q.off.join(' و')}.</p>` : ''}</div></aside>
  <div class="co">${sel ? `<button class="mq" data-a="openQ"><b>${num(done)} من ${num(all)} خلصوا</b><span class="bar g"><i style="width:${all ? done / all * 100 : 0}%"></i></span><span class="lk">القايمة ${ic('list')}</span></button>${Co.view()}` : all ? empty('خلصت قايمة النهارده', 'كل المكالمات اتسجلت، والمتابعات اتحددت لوحدها.', `<button class="b" data-a="more">هات 10 كمان</button>`) : q.off.length === 6 ? empty('النهارده إجازة في الخليج كله', 'القايمة هتتجهز أول يوم شغل. لو عايز تشتغل النهارده برضه:', `<button class="b" data-a="moreForce">جهز قايمة</button>`) : empty('القايمة فاضية', q.off.length ? `إجازة النهارده في ${q.off.join(' و')}.` : 'مفيش شركات جديدة تناسب اختياراتك. غيرها من الإعدادات.', `<button class="b" data-a="moreForce">جهز قايمة برضه</button>`)}</div></div>`;
  $('.q').scrollTop = y; if (same) $('.co').scrollTop = y2; keep(was);
}
A.pickQ = async (el) => { sel = Number(el.dataset.id); open = false; await Co.load(sel); paint(); if (innerWidth < 860) scrollTo(0, 0); };
A.openQ = () => { open = !open; paint(); };
const more = async (force) => { const n = q.rows.length; q = await post('/queue/more', { n: force ? S.user.daily : 10, force }); const add = q.rows.length - n; toast(add ? `اتضاف ${companies(add).replace(/<\/?bdi>/g, '')}` : 'مفيش شركات جديدة تناسب اختياراتك'); if (!sel && add) { sel = q.rows.find((r) => !r.done)?.id; await Co.load(sel); } paint(); };
A.more = () => more(q.off.length === 6); A.moreForce = () => more(true);

export async function companyPage(id) {
  const p = () => { const was = kept(); main().innerHTML = `<div class="page" style="max-width:1200px"><button class="lk" data-a="back" style="margin-bottom:8px">${ic('caret-right')} رجوع</button>${Co.view()}</div>`; keep(was); };
  await Co.load(id); Co.onPaint(p); Co.setAfterLog((r) => r()); p();
}
A.back = () => history.length > 1 ? history.back() : (location.hash = '#/companies');
