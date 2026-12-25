// مولد الجدول: توزيع من غير أي تعارض، وبعده تحسين يراعي رغبات المدرسين وراحة الفصول
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

function rng(a) { return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// loads: [{ c, s, t, n }]، days: عدد الأيام، per: حصص اليوم، no: { مدرس: [خانات مش عايزها] }
function build({ loads, days, per, no = {}, same = 1, run = 4, ms = 2500, seed = 5 }) {
  const N = days * per, R = rng(seed), edges = [];
  for (const l of loads) for (let i = 0; i < l.n; i++) edges.push({ t: l.t, c: l.c, s: l.s, k: 0, x: `${l.c}|${l.s}` });
  const T = new Map(), C = new Map(), row = (m, k) => { let r = m.get(k); if (!r) m.set(k, r = Array(N).fill(null)); return r; };
  const set = (e, k) => { e.k = k; row(T, e.t)[k] = e; row(C, e.c)[k] = e; };
  const blocked = new Map(Object.entries(no).map(([t, a]) => [Number(t), new Set(a)]));
  const maxSame = new Map(loads.map((l) => [`${l.c}|${l.s}`, Math.max(same, Math.ceil(l.n / days))]));
  // سلسلة تبديل خانتين: تبدّل كل الحصص المرتبطة ببعض، فالجدول يفضل من غير تعارض
  function chain(e0, a, b) { const seen = new Set([e0]), st = [e0]; while (st.length) { const e = st.pop(); for (const r of [row(T, e.t), row(C, e.c)]) for (const k of [a, b]) { const x = r[k]; if (x && !seen.has(x)) { seen.add(x); st.push(x); } } } return seen; }
  function flip(set0, a, b) { for (const e of set0) { row(T, e.t)[e.k] = null; row(C, e.c)[e.k] = null; } for (const e of set0) set(e, e.k === a ? b : a); }
  edges.sort(() => R() - 0.5);
  for (const e of edges) {
    const rt = row(T, e.t), rc = row(C, e.c), both = []; for (let k = 0; k < N; k++) if (!rt[k] && !rc[k]) both.push(k);
    if (both.length) { set(e, both[Math.floor(R() * both.length)]); continue; }
    const a = rt.findIndex((x) => !x), b = rc.findIndex((x) => !x);
    flip(chain(rt[b], a, b), a, b); set(e, b);
  }
  const costC = (c) => { const r = row(C, c); let v = 0; for (let d = 0; d < days; d++) { const n = {}; let hole = 0; for (let p = 0; p < per; p++) { const e = r[d * per + p]; if (!e) { hole++; continue; } if (hole) { v += 6 * hole; hole = 0; } const m = n[e.s] = (n[e.s] || 0) + 1; if (m > maxSame.get(e.x)) v += 8; else if (m === 2) { const q = r[d * per + p - 1]; if (!q || q.s !== e.s) v += 2; } } } return v; };
  const costT = (t) => { const r = row(T, t), no1 = blocked.get(t); let v = 0; for (let d = 0; d < days; d++) { let n = 0, first = -1, last = -1, cnt = 0; for (let p = 0; p < per; p++) { const k = d * per + p; if (r[k]) { n++; cnt++; if (first < 0) first = p; last = p; if (n > run) v += 5; if (no1?.has(k)) v += 12; } else n = 0; } if (cnt) v += (last - first + 1 - cnt) * 0.25; if (cnt === per) v += 6; } return v; };
  const total = () => [...C.keys()].reduce((n, c) => n + costC(c), 0) + [...T.keys()].reduce((n, t) => n + costT(t), 0);
  let cur = total(), temp = 4; const end = Date.now() + ms, t0 = Date.now(); let best = cur, keep = edges.map((e) => e.k), i = 0;
  while (edges.length && cur > 0) {
    if ((++i & 63) === 0) { const now = Date.now(); if (now > end) break; temp = 4 * Math.pow(0.02, (now - t0) / ms); }
    const e = edges[Math.floor(R() * edges.length)], a = e.k, b = Math.floor(R() * N); if (a === b) continue;
    const g = chain(e, a, b); if (g.size > 40) continue;
    const cs = new Set(), ts = new Set(); for (const x of g) { cs.add(x.c); ts.add(x.t); }
    let before = 0, after = 0; for (const c of cs) before += costC(c); for (const t of ts) before += costT(t);
    flip(g, a, b); for (const c of cs) after += costC(c); for (const t of ts) after += costT(t);
    const d = after - before;
    if (d <= 0 || R() < Math.exp(-d / temp)) { cur += d; if (cur < best - 1e-9) { best = cur; keep = edges.map((x) => x.k); } } else flip(g, b, a);
  }
  const out = edges.map((e, j) => ({ t: e.t, c: e.c, s: e.s, d: Math.floor(keep[j] / per), p: keep[j] % per + 1 }));
  return { slots: out, tries: i };
}
// في خيط لوحده عشان السيستم ما يقفش وهو بيحسب
const run = (data) => new Promise((ok, no) => { const w = new Worker(__filename, { workerData: data }); w.once('message', ok); w.once('error', no); });
if (!isMainThread && workerData?.loads) parentPort.postMessage(build(workerData));
module.exports = { build, run };
