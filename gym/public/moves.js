/* رسوم التمارين المتحركة: شخص مرسوم بخطوط ناعمة بيعمل الحركة من وضع البداية لوضع النهاية ويرجع.
   الرسم كله بتاعنا (من غير صور من النت): هيكل جسم بأطوال ثابتة، والذراع والرجل بتتحسب بالكينماتيكا العكسية،
   والعضلة اللي شغالة بتنوّر بلون التطبيق. المنظر جانبي (side) أو من قدام (front). */
const FIG = { torso: 50, neck: 8, head: 10.5, upper: 29, fore: 27, thigh: 40, shin: 39, hipW: 11, shW: 19 };
const FLOOR = 184;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const P = (p, v) => [p[0] + v[0], p[1] + v[1]];
const limb = (a, L) => [Math.sin(rad(a)) * L, Math.cos(rad(a)) * L]; // للأطراف: 0 = لتحت، 90 = لقدام، 180 = لفوق
const up = (a, L) => [Math.sin(rad(a)) * L, -Math.cos(rad(a)) * L]; // للجذع: 0 = لفوق، 90 = لقدام
function ik(root, target, L1, L2, bend) {
  const dx = target[0] - root[0], dy = target[1] - root[1];
  const d = Math.max(Math.abs(L1 - L2) + 0.5, Math.min(L1 + L2 - 0.3, Math.hypot(dx, dy)));
  const a = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)))), base = Math.atan2(dy, dx), j = base + bend * a;
  const joint = [root[0] + Math.cos(j) * L1, root[1] + Math.sin(j) * L1];
  return [joint, [root[0] + Math.cos(base) * d, root[1] + Math.sin(base) * d]];
}
const angOf = (a, b) => deg(Math.atan2(b[0] - a[0], b[1] - a[1])); // زاوية بنفس نظام limb

function solveLimb(root, spec, L1, L2, shoulder) {
  if (!spec) return null;
  if (spec.a) { const j = P(root, limb(spec.a[0], L1)); return [j, P(j, limb(spec.a[1], L2))]; }
  const t = spec.H ? spec.H : P(shoulder || root, spec.h);
  if (spec.str) { const d = Math.hypot(t[0] - root[0], t[1] - root[1]) || 1, u = [(t[0] - root[0]) / d, (t[1] - root[1]) / d]; return [P(root, [u[0] * L1, u[1] * L1]), P(root, [u[0] * (L1 + L2), u[1] * (L1 + L2)])]; }
  return ik(root, t, L1, L2, spec.e ?? 1);
}
// يحوّل وضع (pose) لنقط الجسم
function solveSide(p) {
  const hip = p.hip;
  const t = p.sh ? deg(Math.atan2(p.sh[0] - hip[0], -(p.sh[1] - hip[1]))) : p.t || 0;
  const sh = P(hip, up(t, FIG.torso)), hd = t + (p.hd || 0);
  const neck = P(sh, up(hd, FIG.neck)), head = P(neck, up(hd, FIG.head));
  const legs = [p.l1, p.l2 || p.l1].map((s) => { const [k, a] = solveLimb(hip, s, FIG.thigh, FIG.shin); const fa = s.fa ?? angOf(k, a) + 90; return { k, a, toe: P(a, limb(fa, 13)) }; });
  const arms = [p.a1, p.a2 || p.a1].map((s) => { const [e, h] = solveLimb(sh, s, FIG.upper, FIG.fore, sh); return { e, h }; });
  return { hip, sh, neck, head, legs, arms, t };
}
function solveFront(p) {
  const hip = p.hip, sh = P(hip, [0, -FIG.torso]), head = P(sh, [0, -FIG.neck - FIG.head]);
  const side = (s) => {
    const shp = P(sh, [s * FIG.shW, 2]), hp = P(hip, [s * FIG.hipW, 0]);
    const mir = (spec) => (spec.a ? { a: spec.a.map((x) => x * s) } : spec.H ? { H: [100 + (spec.H[0] - 100) * s, spec.H[1]], e: (spec.e ?? 1) * s } : { h: [spec.h[0] * s, spec.h[1]], e: (spec.e ?? 1) * s });
    const [e, h] = solveLimb(shp, mir(p.arm), FIG.upper, FIG.fore, shp);
    const [k, a] = solveLimb(hp, mir(p.leg), FIG.thigh, FIG.shin);
    return { shp, hp, e, h, k, a, toe: P(a, [s * 7, 2]) };
  };
  return { hip, sh, head, R: side(1), Lf: side(-1) };
}
// مزج وضعين: كل رقم في A بيتحرك ناحية نفس الرقم في B
function lerpPose(A, B, k) {
  if (typeof A === 'number') return A + ((B ?? A) - A) * k;
  if (Array.isArray(A)) return A.map((v, i) => lerpPose(v, B?.[i], k));
  if (A && typeof A === 'object') {
    const o = {};
    for (const key of new Set([...Object.keys(A), ...Object.keys(B || {})])) {
      if (key in A && B && key in B) o[key] = lerpPose(A[key], B[key], k);
      else { const v = k < 0.5 ? A[key] : B?.[key]; if (v !== undefined) o[key] = v; }
    }
    return o;
  }
  return A;
}

const ln = (a, b, w, cls) => `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke-width="${w}" class="${cls}"/>`;
// طرف بشكل عضلة: عريض من فوق، بطن العضلة في الثلث الأول، ورفيع عند المفصل، وأطرافه مدوّرة
function mseg(a, b, w1, wm, w2, cls) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
  const W = (t) => (w1 * (1 - t) + w2 * t + (wm - (w1 + w2) / 2) * Math.sin(Math.PI * Math.min(1, t * 1.3))) / 2;
  const L1 = [], R1 = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8, cx = a[0] + dx * t, cy = a[1] + dy * t, w = W(t); L1.push([cx + nx * w, cy + ny * w]); R1.push([cx - nx * w, cy - ny * w]); }
  const f = (p) => p[0].toFixed(1) + ',' + p[1].toFixed(1);
  return `<path d="M${f(L1[0])} L${L1.slice(1).map(f).join(' L')} A${(w2 / 2).toFixed(1)},${(w2 / 2).toFixed(1)} 0 0 0 ${f(R1[8])} L${R1.slice(0, 8).reverse().map(f).join(' L')} A${(w1 / 2).toFixed(1)},${(w1 / 2).toFixed(1)} 0 0 0 ${f(L1[0])}Z" class="${cls} m"/>`;
}
const poly = (pts, cls) => `<path d="M${pts.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' L')}Z" class="${cls} m"/>`;
const pl = (pts, w, cls) => `<polyline points="${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}" stroke-width="${w}" class="${cls}" fill="none"/>`;
function propSvg(pr, j, front) {
  const at = (w) => (w === 'shoulder' ? j.sh : w === 'hip' ? j.hip : w === 'foot' ? (front ? j.R.a : j.legs[0].a) : w === 'knee' ? j.legs[0].k : front ? j.R.h : j.arms[0].h);
  const p = at(pr.at || 'hand');
  switch (pr.k) {
    case 'bar': {
      if (front) { const a = j.Lf.h, b = j.R.h; return `${ln([a[0] - 26, a[1]], [b[0] + 26, b[1]], 4, 'eq')}<rect x="${(a[0] - 34).toFixed(1)}" y="${(a[1] - 15).toFixed(1)}" width="8" height="30" rx="2" class="eqf"/><rect x="${(b[0] + 26).toFixed(1)}" y="${(b[1] - 15).toFixed(1)}" width="8" height="30" rx="2" class="eqf"/>`; }
      return `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="15" class="eqf"/><circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4" class="eqh"/>`;
    }
    case 'db': {
      const pts = front ? [j.Lf.h, j.R.h] : [p];
      return pts.map((q) => `<rect x="${(q[0] - 9).toFixed(1)}" y="${(q[1] - 3).toFixed(1)}" width="18" height="6" rx="2" class="eqf"/><rect x="${(q[0] - 11).toFixed(1)}" y="${(q[1] - 6).toFixed(1)}" width="5" height="12" rx="1.5" class="eqf"/><rect x="${(q[0] + 6).toFixed(1)}" y="${(q[1] - 6).toFixed(1)}" width="5" height="12" rx="1.5" class="eqf"/>`).join('');
    }
    case 'cable': {
      const q = front ? P(j.R.h, [-(j.R.h[0] - 100), 0]) : p, m = front ? [100, (j.R.h[1] + j.Lf.h[1]) / 2] : q;
      return `${ln(pr.from, m, 1.6, 'cab')}<circle cx="${pr.from[0]}" cy="${pr.from[1]}" r="5" class="eqh"/>${front ? ln([j.Lf.h[0] - 8, j.Lf.h[1]], [j.R.h[0] + 8, j.R.h[1]], 4, 'eq') : `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="4" class="eqh"/>`}`;
    }
    case 'seat': return `<rect x="${(p[0] - (pr.w || 26) / 2).toFixed(1)}" y="${(p[1] + 8).toFixed(1)}" width="${pr.w || 26}" height="6" rx="3" class="eqf"/>`;
    case 'plate': { const a = j.legs[0].a, d = angOf(j.legs[0].k, a); const n = limb(d + 90, 20); return ln(P(a, [n[0] + 4, n[1]]), P(a, [-n[0] + 4, -n[1]]), 6, 'eq'); }
    case 'pad': return `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="6" class="eqf"/>`;
    case 'rope': { const a = j.arms[0].h, b = j.arms[1].h; return `<path d="M${a[0].toFixed(1)},${a[1].toFixed(1)} Q${(a[0] + 30).toFixed(1)},${(a[1] + 18).toFixed(1)} 186,${(a[1] * 0.5 + 75).toFixed(1)}" class="cab" stroke-width="3" fill="none"/><path d="M${b[0].toFixed(1)},${b[1].toFixed(1)} Q${(b[0] + 30).toFixed(1)},${(b[1] - 14).toFixed(1)} 186,${(b[1] * 0.5 + 75).toFixed(1)}" class="cab dim" stroke-width="3" fill="none"/>`; }
    default: return '';
  }
}
function sceneSvg(s) {
  switch (s.k) {
    case 'bench': return `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="8" rx="4" class="eqf"/>${ln([s.x + 12, s.y + 8], [s.x + 12, FLOOR], 4, 'eq')}${ln([s.x + s.w - 12, s.y + 8], [s.x + s.w - 12, FLOOR], 4, 'eq')}`;
    case 'ibench': { const a = [s.x, s.y], b = P(a, up(s.ang, s.len)); return `${ln(a, b, 9, 'eqs')}${ln([s.x, s.y + 4], [s.x, FLOOR], 4, 'eq')}${ln([s.x - 26, s.y + 2], [s.x + 10, s.y + 2], 9, 'eqs')}`; }
    case 'pullbar': return `${ln([s.x1, s.y], [s.x2, s.y], 5, 'eq')}${ln([s.x1, s.y], [s.x1, 8], 3, 'eq dim')}${ln([s.x2, s.y], [s.x2, 8], 3, 'eq dim')}`;
    case 'post': return `${ln([s.x, 10], [s.x, FLOOR], 6, 'eq dim')}`;
    case 'tread': return `<rect x="30" y="${FLOOR - 9}" width="150" height="9" rx="4.5" class="eqf"/>${ln([168, FLOOR - 9], [176, 92], 4, 'eq')}${ln([176, 92], [154, 96], 4, 'eq')}`;
    case 'bike': return `${ln([92, 118], [104, 168], 5, 'eq')}${ln([82, 116], [102, 116], 6, 'eq')}${ln([104, 168], [148, 120], 5, 'eq')}${ln([148, 120], [150, 92], 4, 'eq')}${ln([142, 90], [156, 92], 5, 'eq')}<circle cx="120" cy="152" r="11" class="eqh"/>${ln([72, FLOOR], [170, FLOOR], 6, 'eq')}`;
    case 'rail': return `${ln([20, 170], [186, 170], 5, 'eq')}<rect x="172" y="132" width="16" height="40" rx="6" class="eqf"/>`;
    case 'mat': return `<rect x="${s.x || 24}" y="${FLOOR - 4}" width="${s.w || 152}" height="4" rx="2" class="eqf soft"/>`;
    case 'box': return `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${FLOOR - s.y}" rx="3" class="eqf"/>`;
    case 'dips': return `${ln([s.x - 30, s.y], [s.x + 22, s.y], 6, 'eq')}${ln([s.x + 16, s.y], [s.x + 16, FLOOR], 4, 'eq')}${ln([s.x - 24, s.y], [s.x - 24, FLOOR], 4, 'eq dim')}`;
    case 'machine': return `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="${s.r ?? 5}" class="eqf"/>`;
    case 'col': return `${ln([s.x, s.y], [s.x, FLOOR], 5, 'eq dim')}`;
    default: return '';
  }
}
const HI = {
  chest: ['torso', 'upper'], back: ['torso'], shoulders: ['upper'], biceps: ['upper'], triceps: ['upper'], forearms: ['fore'],
  quads: ['thigh'], hams: ['thigh'], glutes: ['thigh', 'torso'], calves: ['shin'], abs: ['torso'], cardio: ['thigh', 'shin'], full: ['thigh', 'torso', 'upper'],
};
function figSvg(def, k) {
  const pose = lerpPose(def.A, def.B || def.A, k), hi = new Set(HI[def.hi] || []);
  const c = (seg, far) => `body ${hi.has(seg) ? 'on' : ''} ${far ? 'far' : ''}`;
  let out = (def.scene || []).map(sceneSvg).join('');
  if (def.view === 'front') {
    const j = solveFront(pose);
    out += (def.props || []).filter((x) => x.back).map((x) => propSvg(x, j, true)).join('');
    for (const s of [j.Lf, j.R]) out += mseg(s.hp, s.k, 16, 19, 11, c('thigh')) + mseg(s.k, s.a, 11, 13, 7, c('shin')) + ln(s.a, s.toe, 7, 'body');
    const hx = j.hip[0], hy = j.hip[1], sx = j.sh[0], sy = j.sh[1];
    out += poly([[hx - FIG.hipW - 5, hy + 4], [hx - FIG.hipW - 3, hy - 16], [sx - FIG.shW - 6, sy + 6], [sx - FIG.shW + 2, sy - 3], [sx + FIG.shW - 2, sy - 3], [sx + FIG.shW + 6, sy + 6], [hx + FIG.hipW + 3, hy - 16], [hx + FIG.hipW + 5, hy + 4]], c('torso'));
    out += ln(j.sh, [j.sh[0], j.sh[1] - FIG.neck], 9, 'body') + `<circle cx="${j.head[0].toFixed(1)}" cy="${j.head[1].toFixed(1)}" r="${FIG.head}" class="head"/>`;
    for (const s of [j.Lf, j.R]) out += mseg(s.shp, s.e, 13, 14, 9, c('upper')) + mseg(s.e, s.h, 10, 11, 7, c('fore'));
    out += (def.props || []).filter((x) => !x.back).map((x) => propSvg(x, j, true)).join('');
  } else {
    const j = solveSide(pose), [L1, L2] = j.legs, [A1, A2] = j.arms;
    out += (def.props || []).filter((x) => x.back).map((x) => propSvg(x, j)).join('');
    out += mseg(j.hip, L2.k, 16, 19, 11, c('thigh', 1)) + mseg(L2.k, L2.a, 11, 13, 7, c('shin', 1)) + ln(L2.a, L2.toe, 7, 'body far');
    out += mseg(j.sh, A2.e, 12, 13, 8, c('upper', 1)) + mseg(A2.e, A2.h, 9, 10, 6, c('fore', 1));
    out += mseg(j.hip, j.sh, 20, 27, 21, c('torso')) + ln(j.sh, j.neck, 7, 'body');
    out += `<circle cx="${j.head[0].toFixed(1)}" cy="${j.head[1].toFixed(1)}" r="${FIG.head}" class="head"/>`;
    out += mseg(j.hip, L1.k, 17, 20, 11, c('thigh')) + mseg(L1.k, L1.a, 11, 13.5, 7, c('shin')) + ln(L1.a, L1.toe, 7, 'body');
    out += (def.props || []).filter((x) => !x.back && x.under).map((x) => propSvg(x, j)).join('');
    out += mseg(j.sh, A1.e, 13, 14, 9, c('upper')) + mseg(A1.e, A1.h, 10, 11, 7, c('fore'));
    out += (def.props || []).filter((x) => !x.back && !x.under).map((x) => propSvg(x, j)).join('');
  }
  return out;
}

/* ---------- الحركات ---------- */
const SQ = (hip, t, a1, foot = [96, 176]) => ({ hip, t, l1: { H: foot, e: -1 }, a1 });
const STAND = { hip: [100, 99], t: 0, l1: { H: [100, 176], e: -1 } };
const ANIMS = {
  squat: { hi: 'quads', A: SQ([97, 100], 6, { h: [-12, 6], e: 1 }), B: SQ([72, 138], 40, { h: [-12, 6], e: 1 }), props: [{ k: 'bar', at: 'shoulder', back: true }] },
  goblet: { hi: 'quads', A: SQ([97, 100], 4, { h: [14, 4], e: -1 }), B: SQ([74, 140], 30, { h: [14, 4], e: -1 }), props: [{ k: 'db' }] },
  air_squat: { hi: 'quads', A: SQ([97, 100], 4, { a: [80, 90] }), B: SQ([72, 140], 38, { a: [100, 95] }), scene: [{ k: 'mat' }] },
  jump_squat: { hi: 'quads', A: SQ([74, 140], 36, { a: [-30, -10] }), B: { hip: [98, 86], t: 0, l1: { H: [98, 178], e: -1 }, a1: { a: [170, 175] } }, scene: [{ k: 'mat' }] },
  deadlift: { hi: 'back', A: { hip: [76, 128], t: 64, l1: { H: [100, 176], e: -1 }, a1: { h: [0, 55], e: 1 } }, B: { hip: [99, 100], t: 0, l1: { H: [100, 176], e: -1 }, a1: { h: [0, 55], e: 1 } }, props: [{ k: 'bar' }] },
  rdl: { hi: 'hams', A: { hip: [99, 100], t: 0, l1: { H: [100, 176], e: -1 }, a1: { h: [0, 55], e: 1 } }, B: { hip: [84, 106], t: 72, l1: { H: [100, 176], e: -1 }, a1: { h: [0, 55], e: 1 } }, props: [{ k: 'bar' }] },
  bench: { hi: 'chest', A: { hip: [74, 118], t: 90, hd: 0, l1: { H: [44, 176], e: -1 }, a1: { h: [0, -55], e: -1 } }, B: { hip: [74, 118], t: 90, l1: { H: [44, 176], e: -1 }, a1: { h: [-5, -8], e: -1 } }, props: [{ k: 'bar' }], scene: [{ k: 'bench', x: 54, y: 126, w: 106 }] },
  db_bench: { hi: 'chest', A: { hip: [74, 118], t: 90, l1: { H: [44, 176], e: -1 }, a1: { h: [0, -55], e: -1 } }, B: { hip: [74, 118], t: 90, l1: { H: [44, 176], e: -1 }, a1: { h: [-6, -6], e: -1 } }, props: [{ k: 'db' }], scene: [{ k: 'bench', x: 54, y: 126, w: 106 }] },
  incline: { hi: 'chest', A: { hip: [78, 132], t: 56, l1: { H: [52, 176], e: -1 }, a1: { h: [8, -55], e: -1 } }, B: { hip: [78, 132], t: 56, l1: { H: [52, 176], e: -1 }, a1: { h: [-2, -8], e: -1 } }, props: [{ k: 'db' }], scene: [{ k: 'ibench', x: 82, y: 140, ang: 56, len: 66 }] },
  fly: { hi: 'chest', A: { hip: [74, 118], t: 90, l1: { H: [44, 176], e: -1 }, a1: { h: [0, -54], e: -1 } }, B: { hip: [74, 118], t: 90, l1: { H: [44, 176], e: -1 }, a1: { h: [-34, 6], e: -1 } }, props: [{ k: 'db' }], scene: [{ k: 'bench', x: 54, y: 126, w: 106 }] },
  cable_fly: { hi: 'chest', A: { hip: [100, 99], t: 14, l1: { H: [92, 176], e: -1 }, l2: { H: [116, 176], e: -1 }, a1: { h: [-26, 18], e: 1 } }, B: { hip: [100, 99], t: 14, l1: { H: [92, 176], e: -1 }, l2: { H: [116, 176], e: -1 }, a1: { h: [44, 26], e: 1 } }, props: [{ k: 'cable', from: [176, 30] }], scene: [{ k: 'col', x: 176, y: 20 }] },
  pushup: { hi: 'chest', A: { hip: [70, 146], sh: [118, 122], l1: { H: [26, 174], str: 1, fa: 160 }, a1: { H: [120, 178], e: -1 } }, B: { hip: [70, 160], sh: [118, 150], l1: { H: [26, 174], str: 1, fa: 160 }, a1: { H: [120, 178], e: -1 } }, scene: [{ k: 'mat' }] },
  dips: { hi: 'triceps', A: { hip: [98, 128], t: 8, l1: { a: [-20, -70] }, a1: { H: [112, 104], e: -1 } }, B: { hip: [96, 150], t: 18, l1: { a: [-20, -70] }, a1: { H: [112, 104], e: -1 } }, scene: [{ k: 'dips', x: 112, y: 106 }] },
  pulldown: { view: 'front', hi: 'back', A: { hip: [100, 132], arm: { h: [22, -52], e: -1 }, leg: { a: [80, -2] } }, B: { hip: [100, 132], arm: { h: [14, -4], e: -1 }, leg: { a: [80, -2] } }, props: [{ k: 'cable', from: [100, 14], back: true }, { k: 'bar' }], scene: [{ k: 'machine', x: 74, y: 140, w: 52, h: 8 }] },
  pulldown_back: { hi: 'back', A: { hip: [100, 138], t: 0, l1: { a: [90, 0] }, a1: { h: [-4, -55], e: 1 } }, B: { hip: [100, 138], t: 6, l1: { a: [90, 0] }, a1: { h: [-16, -6], e: 1 } }, props: [{ k: 'cable', from: [98, 12] }, { k: 'bar' }], scene: [{ k: 'machine', x: 80, y: 146, w: 44, h: 8 }, { k: 'machine', x: 128, y: 124, w: 22, h: 10 }] },
  pullup: { view: 'front', hi: 'back', A: { hip: [100, 136], arm: { H: [134, 34], e: -1 }, leg: { a: [4, 4] } }, B: { hip: [100, 106], arm: { H: [134, 34], e: -1 }, leg: { a: [4, 4] } }, scene: [{ k: 'pullbar', y: 34, x1: 50, x2: 150 }] },
  row: { hi: 'back', A: { hip: [84, 104], t: 66, l1: { H: [100, 176], e: -1 }, a1: { h: [0, 55], e: 1 } }, B: { hip: [84, 104], t: 66, l1: { H: [100, 176], e: -1 }, a1: { h: [-14, 24], e: 1 } }, props: [{ k: 'bar' }] },
  db_row: { hi: 'back', A: { hip: [70, 108], t: 76, l1: { H: [62, 176], e: -1 }, a1: { h: [0, 54], e: 1 }, a2: { H: [138, 128], e: -1 } }, B: { hip: [70, 108], t: 76, l1: { H: [62, 176], e: -1 }, a1: { h: [-18, 18], e: 1 }, a2: { H: [138, 128], e: -1 } }, props: [{ k: 'db' }], scene: [{ k: 'bench', x: 110, y: 130, w: 60 }] },
  cable_row: { hi: 'back', A: { hip: [70, 158], t: 10, l1: { H: [138, 166], e: 1 }, a1: { h: [52, 10], e: 1 } }, B: { hip: [70, 158], t: -8, l1: { H: [138, 166], e: 1 }, a1: { h: [12, 22], e: 1 } }, props: [{ k: 'cable', from: [182, 160] }], scene: [{ k: 'machine', x: 46, y: 166, w: 52, h: 6 }, { k: 'machine', x: 140, y: 150, w: 8, h: 28 }] },
  ohp: { hi: 'shoulders', A: { ...STAND, a1: { h: [12, -2], e: -1 } }, B: { ...STAND, a1: { h: [4, -55], e: -1 } }, props: [{ k: 'bar' }] },
  db_press: { view: 'front', hi: 'shoulders', A: { hip: [100, 140], arm: { h: [12, -4], e: 1 }, leg: { a: [84, 0] } }, B: { hip: [100, 140], arm: { h: [6, -55], e: 1 }, leg: { a: [84, 0] } }, props: [{ k: 'db' }], scene: [{ k: 'machine', x: 76, y: 148, w: 48, h: 8 }] },
  lateral: { view: 'front', hi: 'shoulders', A: { hip: [100, 99], arm: { a: [8, 6] }, leg: { a: [3, 3] } }, B: { hip: [100, 99], arm: { a: [86, 78] }, leg: { a: [3, 3] } }, props: [{ k: 'db' }] },
  front_raise: { hi: 'shoulders', A: { ...STAND, a1: { a: [6, 6] } }, B: { ...STAND, a1: { a: [92, 92] } }, props: [{ k: 'db' }] },
  rear_fly: { hi: 'shoulders', A: { hip: [86, 104], t: 70, l1: { H: [100, 176], e: -1 }, a1: { a: [0, 0] } }, B: { hip: [86, 104], t: 70, l1: { H: [100, 176], e: -1 }, a1: { a: [-80, -84] } }, props: [{ k: 'db' }] },
  face_pull: { hi: 'shoulders', A: { hip: [96, 99], t: -6, l1: { H: [92, 176], e: -1 }, l2: { H: [80, 176], e: -1 }, a1: { h: [54, 2], e: -1 } }, B: { hip: [96, 99], t: -6, l1: { H: [92, 176], e: -1 }, l2: { H: [80, 176], e: -1 }, a1: { h: [10, -16], e: -1 } }, props: [{ k: 'cable', from: [178, 40] }], scene: [{ k: 'col', x: 178, y: 20 }] },
  curl: { hi: 'biceps', A: { ...STAND, a1: { a: [2, 8] } }, B: { ...STAND, a1: { a: [4, 160] } }, props: [{ k: 'db' }] },
  bb_curl: { hi: 'biceps', A: { ...STAND, a1: { a: [2, 8] } }, B: { ...STAND, a1: { a: [6, 156] } }, props: [{ k: 'bar' }] },
  pushdown: { hi: 'triceps', A: { hip: [98, 99], t: 10, l1: { H: [98, 176], e: -1 }, a1: { a: [4, 110] } }, B: { hip: [98, 99], t: 10, l1: { H: [98, 176], e: -1 }, a1: { a: [4, 4] } }, props: [{ k: 'cable', from: [132, 18] }], scene: [{ k: 'col', x: 146, y: 12 }] },
  overhead_tri: { hi: 'triceps', A: { ...STAND, a1: { a: [172, -6] } }, B: { ...STAND, a1: { a: [172, 176] } }, props: [{ k: 'db' }] },
  lunge: { hi: 'quads', A: { hip: [98, 102], t: 0, l1: { H: [124, 176], e: -1 }, l2: { H: [72, 176], e: -1, fa: 70 }, a1: { a: [0, 0] } }, B: { hip: [98, 136], t: 2, l1: { H: [124, 176], e: -1 }, l2: { H: [66, 176], e: -1, fa: 70 }, a1: { a: [0, 0] } }, props: [{ k: 'db' }] },
  step_up: { hi: 'quads', A: { hip: [86, 98], t: 4, l1: { H: [120, 140], e: -1 }, l2: { H: [84, 176], e: -1 }, a1: { a: [10, 20] } }, B: { hip: [114, 66], t: 2, l1: { H: [120, 140], e: -1 }, l2: { H: [104, 132], e: -1 }, a1: { a: [-10, 0] } }, scene: [{ k: 'box', x: 104, y: 142, w: 60 }] },
  leg_press: { hi: 'quads', A: { hip: [64, 146], t: -48, l1: { H: [112, 116], e: -1 }, a1: { H: [74, 150], e: 1 } }, B: { hip: [64, 146], t: -48, l1: { H: [138, 100], e: -1 }, a1: { H: [74, 150], e: 1 } }, props: [{ k: 'plate', at: 'foot' }], scene: [{ k: 'ibench', x: 74, y: 156, ang: -48, len: 60 }] },
  leg_ext: { hi: 'quads', A: { hip: [86, 134], t: -6, l1: { a: [90, 4] }, a1: { H: [84, 148], e: 1 } }, B: { hip: [86, 134], t: -6, l1: { a: [90, 84] }, a1: { H: [84, 148], e: 1 } }, props: [{ k: 'pad', at: 'foot' }], scene: [{ k: 'machine', x: 66, y: 142, w: 54, h: 8 }, { k: 'machine', x: 64, y: 80, w: 8, h: 66 }] },
  leg_curl: { hi: 'hams', A: { hip: [100, 126], t: -90, l1: { a: [90, 90], fa: 180 }, a1: { a: [-80, -30] } }, B: { hip: [100, 126], t: -90, l1: { a: [90, 176], fa: 270 }, a1: { a: [-80, -30] } }, props: [{ k: 'pad', at: 'foot' }], scene: [{ k: 'bench', x: 40, y: 132, w: 110 }] },
  calf: { hi: 'calves', A: { ...STAND, l1: { H: [100, 176], e: -1, fa: 92 }, a1: { a: [0, 0] } }, B: { hip: [102, 89], t: 0, l1: { H: [102, 166], e: -1, fa: 140 }, a1: { a: [0, 0] } } },
  hip_thrust: { hi: 'glutes', A: { hip: [100, 168], sh: [56, 132], l1: { H: [134, 176], e: -1 }, a1: { a: [70, 100] } }, B: { hip: [100, 128], sh: [56, 126], l1: { H: [134, 176], e: -1 }, a1: { a: [70, 100] } }, props: [{ k: 'bar', at: 'hip' }], scene: [{ k: 'bench', x: 14, y: 134, w: 50 }] },
  glute_bridge: { hi: 'glutes', A: { hip: [96, 172], sh: [46, 174], l1: { H: [130, 176], e: -1 }, a1: { a: [-90, -90] } }, B: { hip: [96, 142], sh: [48, 168], l1: { H: [130, 176], e: -1 }, a1: { a: [-80, -90] } }, scene: [{ k: 'mat' }] },
  plank: { hi: 'abs', A: { hip: [76, 154], sh: [124, 150], l1: { H: [28, 174], str: 1, fa: 160 }, a1: { a: [0, 90] } }, B: { hip: [76, 151], sh: [124, 150], l1: { H: [28, 174], str: 1, fa: 160 }, a1: { a: [0, 90] } }, scene: [{ k: 'mat' }] },
  side_plank: { hi: 'abs', A: { hip: [78, 160], sh: [124, 140], l1: { H: [28, 178], str: 1, fa: 160 }, a1: { a: [0, 90] } }, B: { hip: [78, 146], sh: [124, 140], l1: { H: [28, 178], str: 1, fa: 160 }, a1: { a: [0, 90] } }, scene: [{ k: 'mat' }] },
  crunch: { hi: 'abs', A: { hip: [96, 170], t: 88, hd: -10, l1: { H: [58, 176], e: 1 }, a1: { h: [-6, -4], e: 1 } }, B: { hip: [96, 170], t: 56, hd: -20, l1: { H: [58, 176], e: 1 }, a1: { h: [-6, -4], e: 1 } }, scene: [{ k: 'mat' }] },
  leg_raise: { hi: 'abs', A: { hip: [100, 106], t: 0, l1: { a: [2, 2] }, a1: { H: [106, 32], e: 1 } }, B: { hip: [100, 106], t: -6, l1: { a: [88, 92] }, a1: { H: [106, 32], e: 1 } }, scene: [{ k: 'pullbar', y: 32, x1: 70, x2: 150 }] },
  twist: { hi: 'abs', A: { hip: [96, 168], t: -32, l1: { H: [136, 150], e: -1 }, a1: { h: [26, 34], e: 1 } }, B: { hip: [96, 168], t: -32, l1: { H: [136, 150], e: -1 }, a1: { h: [-4, 44], e: 1 } }, props: [{ k: 'db' }], scene: [{ k: 'mat' }] },
  mountain: { hi: 'abs', A: { hip: [74, 140], sh: [120, 120], l1: { a: [-50, -50], fa: 160 }, l2: { a: [58, -62] }, a1: { H: [122, 178], e: -1 } }, B: { hip: [74, 140], sh: [120, 120], l1: { a: [58, -62] }, l2: { a: [-50, -50], fa: 160 }, a1: { H: [122, 178], e: -1 } }, scene: [{ k: 'mat' }] },
  superman: { hi: 'back', A: { hip: [100, 172], t: -90, hd: 0, l1: { a: [90, 90], fa: 180 }, a1: { a: [-90, -90] } }, B: { hip: [100, 168], t: -76, hd: -10, l1: { a: [76, 76], fa: 170 }, a1: { a: [-104, -104] } }, scene: [{ k: 'mat' }] },
  run: { hi: 'cardio', A: { hip: [100, 98], t: 12, l1: { a: [40, -20] }, l2: { a: [-26, -80] }, a1: { a: [-40, 50] }, a2: { a: [40, 120] } }, B: { hip: [100, 98], t: 12, l1: { a: [-26, -80] }, l2: { a: [40, -20] }, a1: { a: [40, 120] }, a2: { a: [-40, 50] } }, scene: [{ k: 'tread' }] },
  walk: { hi: 'cardio', A: { hip: [100, 100], t: 8, l1: { a: [24, 4] }, l2: { a: [-18, -24] }, a1: { a: [-20, 0] }, a2: { a: [22, 40] } }, B: { hip: [100, 100], t: 8, l1: { a: [-18, -24] }, l2: { a: [24, 4] }, a1: { a: [22, 40] }, a2: { a: [-20, 0] } }, scene: [{ k: 'tread' }] },
  high_knees: { hi: 'cardio', A: { hip: [100, 98], t: 2, l1: { a: [90, 0] }, l2: { a: [0, 0] }, a1: { a: [-30, 60] }, a2: { a: [40, 140] } }, B: { hip: [100, 98], t: 2, l1: { a: [0, 0] }, l2: { a: [90, 0] }, a1: { a: [40, 140] }, a2: { a: [-30, 60] } }, scene: [{ k: 'mat' }] },
  jacks: { view: 'front', hi: 'cardio', A: { hip: [100, 99], arm: { a: [8, 4] }, leg: { a: [3, 3] } }, B: { hip: [100, 96], arm: { a: [160, 172] }, leg: { a: [18, 16] } }, scene: [{ k: 'mat' }] },
  burpee: { hi: 'full', A: { hip: [86, 146], sh: [124, 114], l1: { H: [96, 176], e: -1 }, a1: { H: [120, 176], e: -1 } }, B: { hip: [76, 144], sh: [120, 122], l1: { H: [30, 174], str: 1, fa: 160 }, a1: { H: [122, 178], e: -1 } }, scene: [{ k: 'mat' }] },
  bike: { hi: 'cardio', A: { hip: [94, 110], t: 40, l1: { H: [126, 140], e: -1 }, l2: { H: [114, 164], e: -1 }, a1: { H: [148, 90], e: -1 } }, B: { hip: [94, 110], t: 40, l1: { H: [114, 164], e: -1 }, l2: { H: [126, 140], e: -1 }, a1: { H: [148, 90], e: -1 } }, scene: [{ k: 'bike' }] },
  rower: { hi: 'back', A: { hip: [100, 160], t: 30, l1: { H: [150, 168], e: -1 }, a1: { h: [44, 30], e: 1 } }, B: { hip: [64, 160], t: -18, l1: { H: [150, 168], e: -1 }, a1: { h: [12, 26], e: 1 } }, props: [{ k: 'seat', at: 'hip' }, { k: 'cable', from: [174, 140] }], scene: [{ k: 'rail' }] },
  ropes: { hi: 'shoulders', A: { hip: [86, 128], t: 22, l1: { H: [100, 176], e: -1 }, a1: { a: [90, 70] }, a2: { a: [40, 60] } }, B: { hip: [86, 128], t: 22, l1: { H: [100, 176], e: -1 }, a1: { a: [40, 60] }, a2: { a: [90, 70] } }, props: [{ k: 'rope' }] },
  wall_sit: { hi: 'quads', A: { hip: [60, 132], t: 0, l1: { H: [100, 176], e: -1 }, a1: { a: [0, 30] } }, B: { hip: [60, 133], t: 0, l1: { H: [100, 176], e: -1 }, a1: { a: [0, 30] } }, scene: [{ k: 'machine', x: 40, y: 20, w: 8, h: 164, r: 2 }] },
  bird_dog: { hi: 'back', A: { hip: [76, 134], sh: [124, 126], l1: { a: [0, -90] }, l2: { a: [0, -90] }, a1: { a: [0, 0] } }, B: { hip: [76, 134], sh: [124, 126], l1: { a: [-92, -92] }, l2: { a: [0, -90] }, a1: { a: [100, 100] }, a2: { a: [0, 0] } }, scene: [{ k: 'mat' }] },
  stretch: { hi: 'hams', A: { hip: [96, 100], t: 10, l1: { H: [100, 176], e: -1 }, a1: { a: [0, 0] } }, B: { hip: [90, 104], t: 100, l1: { H: [100, 176], e: -1 }, a1: { a: [10, 10] } }, scene: [{ k: 'mat' }] },
};

/* تشغيل الرسم: بداية ← نهاية ← رجوع، مع وقفة صغيرة في كل طرف. بيشتغل بس لما يكون ظاهر على الشاشة */
const MOVE_VIEWS = new Map();
let moveRaf = 0;
function moveSvg(key, size = 160, cls = '') {
  if (!ANIMS[key]) return '';
  return `<svg class="move ${cls}" viewBox="0 0 200 200" width="${size}" height="${size}" data-move="${key}" aria-hidden="true"><ellipse cx="100" cy="${FLOOR + 1}" rx="70" ry="4" class="shadow"/>${ln([12, FLOOR], [188, FLOOR], 2, 'floor')}<g>${figSvg(ANIMS[key], 0.5)}</g></svg>`;
}
const moveObs = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((list) => {
  for (const e of list) { if (e.isIntersecting) MOVE_VIEWS.set(e.target, e.target.dataset.move); else MOVE_VIEWS.delete(e.target); }
  if (MOVE_VIEWS.size && !moveRaf) moveRaf = requestAnimationFrame(moveTick);
}) : null;
function moveTick(ts) {
  moveRaf = 0;
  for (const [el, key] of MOVE_VIEWS) {
    if (!el.isConnected) { MOVE_VIEWS.delete(el); continue; }
    const per = +(el.dataset.speed || 2600), ph = (ts % per) / per;
    // 0-0.42 نزول، 0.42-0.5 وقفة، 0.5-0.92 رجوع، 0.92-1 وقفة
    const lin = ph < 0.42 ? ph / 0.42 : ph < 0.5 ? 1 : ph < 0.92 ? 1 - (ph - 0.5) / 0.42 : 0;
    const k = lin < 0.5 ? 2 * lin * lin : 1 - (-2 * lin + 2) ** 2 / 2;
    el.lastElementChild.innerHTML = figSvg(ANIMS[key], k);
  }
  if (MOVE_VIEWS.size) moveRaf = requestAnimationFrame(moveTick);
}
function startMoves(root = document) {
  if (!moveObs) return;
  for (const el of root.querySelectorAll('svg[data-move]:not(.still)')) moveObs.observe(el);
}
