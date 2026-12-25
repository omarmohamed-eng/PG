// شاشة باب المدرسة: كود جديد كل 30 ثانية، وتكمل ساعتين من غير نت
const T = location.pathname.split('/').pop(), STEP = 30000, el = document.getElementById('gate');
let data = null, skew = 0, shown = null;
async function load() {
  try { const r = await fetch(`/api/gate/${T}`); const d = await r.json(); if (!r.ok) { if (!data) el.textContent = sayIt(d.error); return; } data = d; skew = d.now - Date.now(); document.body.classList.remove('offline'); shown = null; draw(); }
  catch { document.body.classList.add('offline'); }
}
function path([n, b64]) {
  const b = atob(b64); let p = '';
  for (let i = 0; i < n * n; i++) if (b.charCodeAt(i >> 3) >> (7 - (i & 7)) & 1) p += `M${i % n} ${Math.floor(i / n)}h1v1h-1z`;
  return `<svg viewBox="-1 -1 ${n + 2} ${n + 2}" shape-rendering="crispEdges" role="img" aria-label="QR"><path d="${p}"/></svg>`;
}
function draw() {
  if (!data) return;
  const now = Date.now() + skew, i = Math.floor(now / STEP) - data.step, left = 1 - (now % STEP) / STEP;
  if (i >= data.codes.length) { el.innerHTML = data.country === 'SA' ? '<h1>لا يوجد إنترنت</h1><p>صِل الشاشة بالإنترنت ليتجدد الرمز</p>' : '<h1>مفيش نت</h1><p>وصّل الشاشة بالنت عشان الكود يتجدد</p>'; return; }
  if (i !== shown) {
    shown = i; const c = data.codes[i];
    el.innerHTML = `<h1></h1><p>${data.country === 'SA' ? 'امسح الرمز بكاميرا الجوال، أو اكتب الرقم في التطبيق' : 'امسح الكود بكاميرا الموبايل، أو اكتب الرقم في التطبيق'}</p><div class="qrbox">${path(data.qr[i])}</div><div class="code" dir="ltr">${c.slice(0, 3)} ${c.slice(3)}</div><div class="left"><i></i></div><p class="n"></p>`;
    el.querySelector('h1').textContent = data.school; el.querySelector('.n').textContent = `حضر ${data.present} من ${data.total}`;
  }
  const bar = el.querySelector('.left i'); if (bar) bar.style.width = `${left * 100}%`;
}
load(); setInterval(draw, 500); setInterval(load, 60000); addEventListener('online', load);
navigator.wakeLock?.request('screen').catch(() => {});
