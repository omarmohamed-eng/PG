// شاشة غرفة المدرسين: بتتحدث كل نص دقيقة، ولو النت فصل بتفضل على آخر بيانات
const T = location.pathname.split('/').pop(), box = document.getElementById('tv');
let D = null, skew = 0;
const say = (k) => (typeof k === 'string' && D?.country === 'SA' ? sayIt(k) : k); // صياغة بلد المدرسة
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k != null && k !== false).map(say)); return e; };
const hij = (d) => (D.hijri ? ` · ${new Date(d + 'T12:00:00Z').toLocaleDateString('ar-SA-u-ca-islamic-umalqura-nu-latn', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' })}` : '');
const fmt = (o) => new Date(Date.now() + skew).toLocaleString('ar-EG-u-nu-latn-ca-gregory', { timeZone: D.tz, ...o });
const day = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('ar-EG-u-nu-latn-ca-gregory', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const card = (title, rows, none) => el('section', '', el('h2', '', title), ...(rows.length ? rows : [el('p', 'mu', none)]));
const line = (a, b, c) => el('div', 'ln', el('div', '', el('b', '', a), b && el('small', '', b)), c);
function draw() {
  if (!D) return;
  const [H, M] = fmt({ hour: '2-digit', minute: '2-digit', hour12: false }).split(':').map(Number), min = (H % 24) * 60 + M, cur = !D.off && D.periods.find((p) => min < p.e), left = cur && (min < cur.s ? `الحصة ${cur.n} بعد ${cur.s - min} دقيقة` : `الحصة ${cur.n} · فاضل ${cur.e - min} دقيقة`);
  const open = (D.covers || []).filter((c) => !c.teacher).length;
  box.replaceChildren(
    el('header', '', el('div', 'f1', el('h1', '', D.school), el('p', '', D.hijri ? day(D.day) + hij(D.day) : D.motto || day(D.day))), el('div', 'now', el('b', '', fmt({ hour: '2-digit', minute: '2-digit' })), el('span', '', D.off || left || 'اليوم الدراسي خلص'))),
    D.notice ? el('div', 'nt', D.notice) : '',
    el('main', '', ...[
      D.covers && card(open ? `الحصص البديلة · ${open} لسه من غير مدرس` : 'الحصص البديلة', D.covers.slice(0, 9).map((c) => line(`الحصة ${c.period} · ${c.class}`, `${c.subject} · بدل ${c.absent}`, el('strong', c.teacher ? '' : 'r', c.teacher || 'محتاجة مدرس'))), 'كل المدرسين في حصصهم'),
      D.duty && card('الإشراف', D.duty.slice(0, 5).map((d) => line(d.name, `${d.start} - ${d.end}`, el('strong', d.people.length ? '' : 'r', d.people.join('، ') || 'محدش'))), 'مفيش إشراف باقي النهارده'),
      (D.events?.length || D.kudos?.length) && el('div', 'cl', D.events?.length ? card('جاي قريب', D.events.map((e) => line(e.title, day(e.from_day))), '') : null,
        D.kudos?.length ? card('شكر لـ', D.kudos.map((k) => el('div', 'kk', el('b', '', k.name), el('p', '', k.body))), '') : null),
    ].filter(Boolean)));
  fit();
}
// التلفزيون محدش بيمرر عليه، فكل حاجة لازم تبان في شاشة واحدة
function fit() {
  let z = 1; box.style.zoom = 1; if (innerWidth <= 900) return;
  while (z > 0.5 && document.documentElement.scrollHeight > innerHeight + 1) { z -= 0.04; box.style.zoom = z; }
}
async function load() {
  try { const r = await fetch(`/api/tv/${T}`), d = await r.json(); if (!r.ok) { if (!D) box.replaceChildren(el('h1', 'er', d.error)); return; } D = d; skew = d.now - Date.now(); document.body.classList.remove('offline'); document.documentElement.style.setProperty('--g', d.color); draw(); }
  catch { document.body.classList.add('offline'); }
}
load(); setInterval(load, 30000); setInterval(draw, 5000);
navigator.wakeLock?.request('screen').catch(() => {});
