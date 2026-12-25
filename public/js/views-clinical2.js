/* Clinical safety and follow-up: live prescription checks on the visit screen, vital-sign charts,
   WHO growth charts for children under five, and pregnancy follow-up. */

/* ---------- line chart with a time axis, one value axis and optional reference bands ---------- */
function lineChart({ series, bands = [], height = 220, w = 640, yMin, yMax, xKind = 'date', xMax, fmtY = (v) => fmtNum(v, 0), legend = true, dashed = [] }) {
  const pts = series.flatMap((s) => s.points);
  if (!pts.length) return emptyBox('لا توجد قراءات بعد', 'chart');
  const padL = 40, padR = 12, padT = 10, padB = 26;
  const xs = pts.map((p) => p.x);
  let x0 = Math.min(...xs), x1 = Math.max(...xs);
  if (xMax != null) { x0 = 0; x1 = xMax; }
  if (x1 === x0) { x0 -= xKind === 'date' ? 864e5 * 7 : 1; x1 += xKind === 'date' ? 864e5 * 7 : 1; }
  const ys = [...pts.map((p) => p.y), ...bands.flatMap((b) => [b.from, b.to]).filter((v) => v != null && Number.isFinite(v))];
  const lo = yMin ?? Math.floor(Math.min(...ys) * 0.95), hi = yMax ?? Math.ceil(Math.max(...ys) * 1.05);
  const X = (x) => padL + ((x - x0) / (x1 - x0)) * (w - padL - padR);
  const Y = (y) => padT + (1 - (y - lo) / (hi - lo)) * (height - padT - padB);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => lo + (hi - lo) * f);
  const xt = xKind === 'date' ? [0, 0.25, 0.5, 0.75, 1].map((f) => x0 + (x1 - x0) * f) : [...Array(7).keys()].map((i) => (x1 * i) / 6);
  const xLabel = (x) => (xKind === 'date' ? fmtShort(new Date(x).toISOString().slice(0, 10)) : xKind === 'weeks' ? `${Math.round(x)} أ` : `${Math.round(x)} ش`);
  const bandSvg = bands.map((b) => `<rect x="${padL}" width="${w - padL - padR}" y="${Y(Math.min(hi, b.to))}" height="${Math.max(0, Y(Math.max(lo, b.from)) - Y(Math.min(hi, b.to)))}" fill="${b.color}" opacity="${b.opacity ?? 0.12}"/>${b.label ? `<text x="${w - padR - 4}" y="${Y(Math.min(hi, b.to)) + 12}" text-anchor="end" style="font-size:10px;fill:var(--muted)">${b.label}</text>` : ''}`).join('');
  const lines = series.map((s, k) => {
    const sorted = [...s.points].sort((a, b) => a.x - b.x);
    const d = sorted.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}`).join(' ');
    const dots = s.noDots ? '' : sorted.map((p) => `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${p.home ? 3.5 : 4.5}" fill="${p.home ? 'var(--surface)' : s.color}" stroke="${s.color}" stroke-width="2"/><circle cx="${X(p.x)}" cy="${Y(p.y)}" r="11" fill="transparent"><title>${esc(p.label || '')}${p.label ? '\n' : ''}${s.name}: ${fmtY(p.y)}${p.home ? ' (قراءة منزلية)' : ''}</title></circle>`).join('');
    return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2}" ${dashed.includes(k) || s.dash ? 'stroke-dasharray="4 4"' : ''} stroke-linejoin="round" opacity="${s.opacity ?? 1}"/>${dots}`;
  }).join('');
  const shown = series.filter((s) => !s.hideLegend);
  return `${legend && shown.length > 1 ? `<div class="rep-legend">${shown.map((s) => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('')}</div>` : ''}
    <svg class="chart" viewBox="0 0 ${w} ${height}" style="width:100%;height:auto;direction:ltr">${bandSvg}
    ${ticks.map((v) => `<line x1="${padL}" x2="${w - padR}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line-2)"/><text x="${padL - 6}" y="${Y(v) + 4}" text-anchor="end">${fmtY(v)}</text>`).join('')}
    ${xt.map((x) => `<text x="${X(x)}" y="${height - 8}" text-anchor="middle">${xLabel(x)}</text>`).join('')}${lines}</svg>`;
}
const tms = (at) => Date.parse(String(at).slice(0, 10) + 'T12:00:00Z');

/* ---------- vital signs, sugar and growth ---------- */
const GL_CTX = { fasting: 'صائم', after_meal: 'بعد الأكل بساعتين', random: 'عشوائي', hba1c: 'تراكمي HbA1c' };
const bpClass = (s, d) => (s >= 140 || d >= 90 ? ['مرتفع (درجة 2)', 'b-bad'] : s >= 130 || d >= 80 ? ['مرتفع (درجة 1)', 'b-warn'] : s >= 120 ? ['أعلى من الطبيعي قليلاً', 'b-warn'] : ['طبيعي', 'b-ok']);
const glClass = (v, ctx) => (ctx === 'hba1c' ? (v >= 6.5 ? ['سكري', 'b-bad'] : v >= 5.7 ? ['ما قبل السكري', 'b-warn'] : ['طبيعي', 'b-ok']) : ctx === 'fasting' ? (v >= 126 ? ['مرتفع', 'b-bad'] : v >= 100 ? ['ما قبل السكري', 'b-warn'] : v < 70 ? ['منخفض', 'b-bad'] : ['طبيعي', 'b-ok']) : (v >= 200 ? ['مرتفع', 'b-bad'] : v >= 140 ? ['أعلى من الطبيعي', 'b-warn'] : v < 70 ? ['منخفض', 'b-bad'] : ['طبيعي', 'b-ok']));
const pctLabel = (p) => (p < 3 ? ['أقل من المئين 3', 'b-bad'] : p > 97 ? ['أعلى من المئين 97', 'b-bad'] : p < 15 || p > 85 ? [`المئين ${Math.round(p)}`, 'b-warn'] : [`المئين ${Math.round(p)}`, 'b-ok']);

async function chartsTab(p) {
  const c = await api(`/patients/${p.id}/charts`);
  state.curCharts = c;
  const lastBp = c.bp[c.bp.length - 1], lastFbs = [...c.glucose].reverse().find((g) => g.context === 'fasting'), lastA1c = [...c.glucose].reverse().find((g) => g.context === 'hba1c'), lastW = c.weight[c.weight.length - 1];
  const lastH = c.height[c.height.length - 1];
  const bmi = lastW && lastH && !c.growth ? Math.round((lastW.v / (lastH.v / 100) ** 2) * 10) / 10 : null;
  const kid = !!c.growth;
  const lastHc = c.hc[c.hc.length - 1];
  const gp = (k) => { const d = c.growth && c.growth[k].points; return d && d.length ? d[d.length - 1] : null; };
  const kidHead = kid ? `<div class="grid g4 mb">
    ${kpi('user', 'blue', 'آخر وزن', lastW ? `<span class="num">${lastW.v}</span> <small>كجم</small>` : '-', gp('wfa') ? `المئين <span class="num">${Math.round(gp('wfa').pct)}</span> · ${fmtShort(lastW.at)}` : '')}
    ${kpi('chart', 'green', 'آخر طول', lastH ? `<span class="num">${lastH.v}</span> <small>سم</small>` : '-', gp('lfa') ? `المئين <span class="num">${Math.round(gp('lfa').pct)}</span> · ${fmtShort(lastH.at)}` : '')}
    ${kpi('heart', 'violet', 'محيط الرأس', lastHc ? `<span class="num">${lastHc.v}</span> <small>سم</small>` : '-', gp('hcfa') ? `المئين <span class="num">${Math.round(gp('hcfa').pct)}</span> · ${fmtShort(lastHc.at)}` : '')}
    ${kpi('cal', 'brand', 'العمر', `<span class="num">${fmtNum(c.growth.ageMonths, 1)}</span> <small>شهر</small>`, 'متابعة النمو حتى 5 سنوات')}
  </div>` : '';
  const head = kid ? kidHead : `<div class="grid g4 mb">
    ${kpi('heart', lastBp ? (bpClass(lastBp.sys, lastBp.dia)[1] === 'b-ok' ? 'green' : 'red') : 'brand', 'آخر ضغط', lastBp ? `<span class="num">${lastBp.sys}/${lastBp.dia}</span>` : '-', lastBp ? `${bpClass(lastBp.sys, lastBp.dia)[0]} · ${fmtShort(lastBp.at)}` : 'لا توجد قراءات')}
    ${kpi('lab', lastFbs ? (glClass(lastFbs.v, 'fasting')[1] === 'b-ok' ? 'green' : 'amber') : 'brand', 'آخر سكر صائم', lastFbs ? `<span class="num">${lastFbs.v}</span> <small>mg/dL</small>` : '-', lastFbs ? `${glClass(lastFbs.v, 'fasting')[0]} · ${fmtShort(lastFbs.at)}` : 'لا توجد قراءات')}
    ${kpi('chart', lastA1c ? (lastA1c.v >= 7 ? 'amber' : 'green') : 'brand', 'آخر تراكمي', lastA1c ? `<span class="num">${lastA1c.v}%</span>` : '-', lastA1c ? `${glClass(lastA1c.v, 'hba1c')[0]} · ${fmtShort(lastA1c.at)}` : 'لا يوجد')}
    ${kpi('user', 'blue', 'آخر وزن', lastW ? `<span class="num">${lastW.v}</span> <small>كجم</small>` : '-', bmi ? `مؤشر الكتلة <span class="num">${bmi}</span>` : lastW ? fmtShort(lastW.at) : '')}
  </div>`;
  const addBtns = `<div class="row no-print" style="gap:6px">${[['bp', 'ضغط'], ['glucose', 'سكر'], ['weight', 'وزن'], ['height', 'طول'], ...(c.growth ? [['hc', 'محيط الرأس']] : [])].map(([k, l]) => `<button class="btn sm" onclick="readingForm('${k}')">${ic('plus')}${l}</button>`).join('')}</div>`;
  let growth = '';
  if (c.growth) {
    const g = c.growth;
    const curveSeries = (curves, maxM) => {
      const names = ['P3', 'P15', 'P50', 'P85', 'P97'];
      return names.map((n, i) => ({ name: n, color: 'var(--faint)', width: i === 2 ? 1.8 : 1, opacity: i === 2 ? 0.9 : 0.55, noDots: true, hideLegend: true, dash: i === 0 || i === 4, points: curves.filter((r) => r.m <= maxM).map((r) => ({ x: r.m, y: r.v[i] })) }));
    };
    const maxM = Math.min(60, Math.ceil((g.ageMonths + 3) / 6) * 6);
    const one = (title, key, unit) => {
      const d = g[key];
      const last = d.points[d.points.length - 1];
      const lab = last ? pctLabel(last.pct) : null;
      return `<div class="card"><div class="card-h"><h2>${title}</h2>${last ? `<span class="badge ${lab[1]}">${lab[0]}</span>` : ''}</div>
        ${lineChart({ series: [...curveSeries(d.curves, maxM), { name: 'الطفل', color: 'var(--rep-a)', points: d.points.map((pt) => ({ x: pt.m, y: pt.v, label: `${fmtShort(pt.at)} · عمر ${fmtNum(pt.m, 1)} شهر · المئين ${fmtNum(pt.pct, 0)}` })) }], xKind: 'months', xMax: maxM, height: 240, w: 460, fmtY: (v) => fmtNum(v, 0), legend: false })}
        <div class="xs muted" style="margin-top:4px">الخطوط الرمادية: المئين 3 و15 و50 و85 و97 حسب معايير منظمة الصحة العالمية (${g.sex === 'm' ? 'أولاد' : 'بنات'}). ${unit}</div></div>`;
    };
    growth = `<div class="card mb growth-head"><div class="row between"><div><h2>منحنيات النمو</h2><div class="small muted">العمر الآن <b class="num">${fmtNum(g.ageMonths, 1)}</b> شهر · معايير منظمة الصحة العالمية من الولادة حتى 5 سنوات</div></div></div></div>
      <div class="grid g3 mb">${one('الوزن مقابل العمر', 'wfa', 'الوزن بالكيلوجرام.')}${one('الطول مقابل العمر', 'lfa', 'الطول بالسنتيمتر.')}${one('محيط الرأس', 'hcfa', 'بالسنتيمتر.')}</div>`;
  }
  const bpChart = lineChart({ series: [{ name: 'الانقباضي', color: 'var(--rep-b)', points: c.bp.map((b) => ({ x: tms(b.at), y: b.sys, home: b.source === 'home', label: fmtShort(b.at) })) }, { name: 'الانبساطي', color: 'var(--rep-a)', points: c.bp.map((b) => ({ x: tms(b.at), y: b.dia, home: b.source === 'home', label: fmtShort(b.at) })) }],
    bands: [{ from: 60, to: 80, color: 'var(--green)', opacity: 0.08 }, { from: 90, to: 120, color: 'var(--green)', opacity: 0.08, label: 'المدى الطبيعي' }, { from: 140, to: 250, color: 'var(--red)', opacity: 0.06, label: 'مرتفع' }], yMin: 50, yMax: Math.max(170, ...c.bp.map((b) => b.sys + 10)) });
  const gl = c.glucose.filter((g) => g.context !== 'hba1c');
  const glChart = lineChart({ series: [{ name: 'صائم', color: 'var(--rep-a)', points: gl.filter((g) => g.context === 'fasting').map((g) => ({ x: tms(g.at), y: g.v, home: g.source === 'home', label: fmtShort(g.at) })) }, { name: 'بعد الأكل', color: 'var(--rep-b)', points: gl.filter((g) => g.context !== 'fasting').map((g) => ({ x: tms(g.at), y: g.v, home: g.source === 'home', label: `${fmtShort(g.at)} · ${GL_CTX[g.context]}` })) }],
    bands: [{ from: 70, to: 100, color: 'var(--green)', opacity: 0.1, label: 'صائم طبيعي' }, { from: 200, to: 600, color: 'var(--red)', opacity: 0.06, label: 'مرتفع' }], yMin: 50, yMax: Math.max(260, ...gl.map((g) => g.v + 20)) });
  const a1c = c.glucose.filter((g) => g.context === 'hba1c');
  const wChart = lineChart({ series: [{ name: 'الوزن', color: 'var(--rep-a)', points: c.weight.map((x) => ({ x: tms(x.at), y: x.v, home: x.source === 'home', label: fmtShort(x.at) })) }], fmtY: (v) => fmtNum(v, 0), w: 460 });
  const kidRows = kid ? [...c.weight.map((x) => ({ at: x.at, kind: 'وزن', v: `${x.v} كجم`, cls: gp('wfa') ? pctLabel((c.growth.wfa.points.find((q) => q.at === x.at) || gp('wfa')).pct) : ['', ''], src: x.source, id: x.id })), ...c.height.map((x) => ({ at: x.at, kind: 'طول', v: `${x.v} سم`, cls: pctLabel((c.growth.lfa.points.find((q) => q.at === x.at) || { pct: 50 }).pct), src: x.source, id: x.id })), ...c.hc.map((x) => ({ at: x.at, kind: 'محيط الرأس', v: `${x.v} سم`, cls: pctLabel((c.growth.hcfa.points.find((q) => q.at === x.at) || { pct: 50 }).pct), src: x.source, id: x.id }))] : [];
  const rows = [...kidRows, ...c.bp.map((b) => ({ at: b.at, kind: 'ضغط', v: `${b.sys}/${b.dia}`, cls: bpClass(b.sys, b.dia), src: b.source, id: b.id })), ...c.glucose.map((g) => ({ at: g.at, kind: `سكر ${GL_CTX[g.context] || ''}`, v: g.context === 'hba1c' ? `${g.v}%` : `${g.v} mg/dL`, cls: glClass(g.v, g.context), src: g.source, id: g.id }))].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 14);
  return `${head}${growth}
    <div class="card mb"><div class="card-h"><h2>إضافة قراءة</h2>${addBtns}</div><div class="xs muted">الدوائر المفرغة في الرسم قراءات سجلها المريض في البيت. القراءات المسجلة في الزيارات بتظهر لوحدها.</div></div>
    ${kid && !c.bp.length && !c.glucose.length ? '' : `<div class="grid g2 mb"><div class="card"><div class="card-h"><h2>الضغط</h2><span class="xs muted">mmHg</span></div>${bpChart}</div>
      <div class="card"><div class="card-h"><h2>السكر</h2><span class="xs muted">mg/dL</span></div>${glChart}</div></div>`}
    <div class="grid g21"><div class="card flush"><div class="card-h"><h2>آخر القراءات</h2></div>${rows.length ? `<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>القياس</th><th>القيمة</th><th>التقييم</th><th>المصدر</th><th></th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td class="num">${fmtShort(r.at)}</td><td>${r.kind}</td><td><b class="num">${r.v}</b></td><td><span class="badge ${r.cls[1]}">${r.cls[0]}</span></td><td class="xs muted">${r.src === 'home' ? 'البيت' : r.src === 'visit' ? 'زيارة' : 'العيادة'}</td><td>${r.id && can('admin', 'doctor') ? `<button class="btn sm ghost" onclick="delReading(${r.id})">${ic('x')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : emptyBox('لا توجد قراءات', 'heart')}</div>
      <div class="card"><div class="card-h"><h2>${c.growth ? 'الوزن' : 'الوزن والتراكمي'}</h2></div>${wChart}
        ${a1c.length ? `<div class="list mt">${a1c.slice().reverse().map((g) => `<div><b class="num">${g.v}%</b><span class="grow xs muted">${fmtDate(g.at)}</span><span class="badge ${glClass(g.v, 'hba1c')[1]}">${glClass(g.v, 'hba1c')[0]}</span></div>`).join('')}</div>` : ''}</div></div>`;
}
window.readingForm = (kind) => {
  const p = state.curPatient;
  const title = { bp: 'قراءة ضغط', glucose: 'قراءة سكر', weight: 'وزن', height: 'طول', hc: 'محيط الرأس' }[kind];
  const fields = {
    bp: '<div class="grid g2" style="gap:10px"><div class="field"><label>الانقباضي (العالي)</label><input name="v1" type="number" required min="50" max="260"></div><div class="field"><label>الانبساطي (الواطي)</label><input name="v2" type="number" required min="30" max="200"></div></div>',
    glucose: `<div class="grid g2" style="gap:10px"><div class="field"><label>نوع القياس</label><select name="context">${Object.entries(GL_CTX).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div><div class="field"><label>القيمة (mg/dL أو % للتراكمي)</label><input name="v1" type="number" step="0.1" required></div></div>`,
    weight: '<div class="field"><label>الوزن (كجم)</label><input name="v1" type="number" step="0.1" required></div>',
    height: '<div class="field"><label>الطول (سم)</label><input name="v1" type="number" step="0.1" required></div>',
    hc: '<div class="field"><label>محيط الرأس (سم)</label><input name="v1" type="number" step="0.1" required></div>',
  }[kind];
  modal(`<h2>${title} · ${esc(p.name)}</h2><form id="rdf">${fields}<div class="grid g2" style="gap:10px"><div class="field"><label>التاريخ</label><input type="date" name="d" value="${todayStr()}"></div><div class="field"><label>المصدر</label><select name="source"><option value="clinic">في العيادة</option><option value="home">قراءة المريض في البيت</option></select></div></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#rdf').onsubmit = async (e) => {
    e.preventDefault();
    const f = formData(e.target);
    try { await api(`/patients/${p.id}/readings`, { body: { kind, v1: f.v1, v2: f.v2, context: f.context, source: f.source, taken_at: `${f.d} ${nowHM()}` } }); closeModal(); toast('تم الحفظ'); patientTab('charts', p); } catch (err) { fail(err); }
  };
};
window.delReading = async (id) => { if (!confirm('حذف القراءة؟')) return; try { await api('/readings/' + id, { method: 'DELETE' }); patientTab('charts', state.curPatient); } catch (e) { fail(e); } };

/* ---------- pregnancy follow-up ---------- */
async function pregnancyTab(p) {
  const c = state.curCharts && state.curCharts.patient.name === p.name ? state.curCharts : await api(`/patients/${p.id}/charts`);
  state.curCharts = c;
  const g = c.pregnancies.find((x) => x.status === 'active');
  const past = c.pregnancies.filter((x) => x.status !== 'active');
  if (!g) {
    return `<div class="card mb preg-empty">${ic('heart')}<div class="grow"><h2>لا توجد متابعة حمل مفتوحة</h2><p class="muted">ابدأ متابعة الحمل بتاريخ آخر دورة، والنظام يحسب موعد الولادة وعمر الحمل وجدول الزيارات والتحاليل، ويراجع الأدوية الممنوعة في الحمل في الروشتة.</p></div>${can('admin', 'doctor') ? `<button class="btn primary" onclick="pregForm()">${ic('plus')}بدء متابعة حمل</button>` : ''}</div>
      ${past.length ? `<div class="card flush"><div class="card-h"><h2>حمل سابق</h2></div><div class="list" style="padding:0 18px">${past.map((x) => `<div><b>${x.status === 'delivered' ? 'ولادة' : 'انتهى'}</b><span class="grow xs muted">آخر دورة ${fmtDate(x.lmp)} · ${esc(x.outcome || '')}</span></div>`).join('')}</div></div>` : ''}`;
  }
  const pct = Math.min(100, ((g.weeks * 7 + g.days) / 280) * 100);
  const wPts = g.pre_weight ? g.visits.filter((v) => v.weight).map((v) => ({ x: v.weeks, y: Math.round((v.weight - g.pre_weight) * 10) / 10, label: `${fmtShort(v.visit_date)} · أسبوع ${fmtNum(v.weeks, 1)} · ${v.weight} كجم` })) : [];
  const gainChart = g.gainRange ? lineChart({ series: [{ name: 'الحد الأدنى المقترح', color: 'var(--faint)', noDots: true, dash: true, points: g.gainRange.map((r) => ({ x: r.w, y: r.lo })) }, { name: 'الحد الأعلى المقترح', color: 'var(--faint)', noDots: true, dash: true, points: g.gainRange.map((r) => ({ x: r.w, y: r.hi })) }, { name: 'زيادة الوزن', color: 'var(--rep-a)', points: wPts }], xKind: 'weeks', xMax: 40, yMin: 0, yMax: Math.ceil(Math.max(g.band.total[1] + 2, ...wPts.map((x) => x.y + 1))), height: 230, w: 460, fmtY: (v) => fmtNum(v, 0) })
    : emptyBox('اكتب الوزن قبل الحمل والطول عشان يظهر المدى المقترح لزيادة الوزن', 'user');
  const bpPts = g.visits.filter((v) => v.bp_sys);
  const bpChart = lineChart({ series: [{ name: 'الانقباضي', color: 'var(--rep-b)', points: bpPts.map((v) => ({ x: v.weeks, y: v.bp_sys })) }, { name: 'الانبساطي', color: 'var(--rep-a)', points: bpPts.map((v) => ({ x: v.weeks, y: v.bp_dia })) }], bands: [{ from: 140, to: 220, color: 'var(--red)', opacity: 0.07, label: 'ضغط الحمل' }], xKind: 'weeks', xMax: 40, yMin: 50, yMax: 170, height: 230, w: 460 });
  const planIcon = { done: ['check', 'ok'], missed: ['alert', 'bad'], now: ['clock', 'now'], later: ['cal', 'later'] };
  return `<div class="card mb preg-hero"><div class="row between" style="gap:16px;align-items:flex-start">
      <div><div class="xs muted">عمر الحمل</div><div class="preg-age"><b class="num">${g.weeks}</b> أسبوع${g.days ? ` و<b class="num">${g.days}</b> ${g.days > 2 ? 'أيام' : 'يوم'}` : ''}</div><div class="small muted">الثلث ${['الأول', 'الثاني', 'الثالث'][g.trimester - 1]} · حمل رقم <span class="num">${g.gravida || '-'}</span>${g.para != null ? ` · ولادات سابقة <span class="num">${g.para}</span>` : ''}</div></div>
      <div class="preg-facts"><div><span>موعد الولادة المتوقع</span><b>${fmtDate(g.edd)}</b></div><div><span>باقي</span><b><span class="num">${Math.max(0, g.daysToEdd)}</span> يوم</b></div><div><span>آخر دورة</span><b>${fmtShort(g.lmp)}</b></div>${g.bmi ? `<div><span>مؤشر الكتلة قبل الحمل</span><b><span class="num">${g.bmi}</span> · ${g.band.label}</b></div>` : ''}</div>
      <div class="row no-print" style="gap:6px">${can('admin', 'doctor') ? `<button class="btn primary" onclick="ancForm(${g.id})">${ic('plus')}زيارة متابعة</button><button class="btn ghost" onclick="pregEnd(${g.id})">إنهاء المتابعة</button>` : ''}</div></div>
    <div class="preg-bar"><i style="width:${pct}%"></i>${[13, 27].map((w) => `<span style="inset-inline-start:${(w / 40) * 100}%"></span>`).join('')}</div>
    <div class="row between xs muted"><span>الثلث الأول</span><span>الثلث الثاني</span><span>الثلث الثالث</span><span class="num">40</span></div>
    ${g.risk ? `<div class="note red mt">${ic('alert')}<div><b>عوامل خطورة:</b> ${esc(g.risk)}</div></div>` : ''}</div>
    <div class="grid g2 mb"><div class="card"><div class="card-h"><h2>زيادة الوزن</h2>${g.band ? `<span class="xs muted">المقترح للحمل كله ${g.band.total[0]} إلى ${g.band.total[1]} كجم</span>` : ''}</div>${gainChart}</div>
      <div class="card"><div class="card-h"><h2>الضغط في الحمل</h2></div>${bpChart}</div></div>
    <div class="grid g21"><div class="card flush"><div class="card-h"><h2>زيارات المتابعة</h2></div>${g.visits.length ? `<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>الأسبوع</th><th>الوزن</th><th>الضغط</th><th>ارتفاع الرحم</th><th>نبض الجنين</th><th>ملاحظات</th></tr></thead><tbody>
        ${g.visits.slice().reverse().map((v) => `<tr><td class="num">${fmtShort(v.visit_date)}</td><td class="num">${fmtNum(v.weeks, 1)}</td><td class="num">${v.weight ?? ''}</td><td class="num">${v.bp_sys ? `${v.bp_sys}/${v.bp_dia}` : ''}</td><td class="num">${v.fundal_cm ?? ''}</td><td class="num">${v.fhr ?? ''}</td><td class="small">${esc(v.notes || '')}</td></tr>`).join('')}</tbody></table></div>` : emptyBox('لا توجد زيارات بعد', 'cal')}</div>
      <div class="card"><div class="card-h"><h2>جدول المتابعة</h2><span class="xs muted">حسب بروتوكول العيادة</span></div><div class="anc-plan">${g.plan.map((s) => `<div class="anc-step ${planIcon[s.state][1]}"><span class="close-ic">${ic(planIcon[s.state][0])}</span><div><b class="num">${s.from === s.to ? `أسبوع ${s.from}` : `أسبوع ${s.from} إلى ${s.to}`}</b><div class="small muted">${s.text}</div></div></div>`).join('')}</div></div></div>`;
}
window.pregForm = () => {
  const p = state.curPatient;
  modal(`<h2>بدء متابعة حمل · ${esc(p.name)}</h2><form id="pgf"><div class="grid g2" style="gap:10px">
    <div class="field"><label>أول يوم في آخر دورة</label><input type="date" name="lmp" required max="${todayStr()}"></div><div class="field"><label>موعد الولادة (لو محدد بالسونار)</label><input type="date" name="edd"></div>
    <div class="field"><label>الوزن قبل الحمل (كجم)</label><input type="number" step="0.1" name="pre_weight"></div><div class="field"><label>الطول (سم)</label><input type="number" name="height"></div>
    <div class="field"><label>عدد مرات الحمل (مع الحالي)</label><input type="number" name="gravida" min="1"></div><div class="field"><label>عدد الولادات السابقة</label><input type="number" name="para" min="0"></div></div>
    <div class="field"><label>عوامل خطورة (اختياري)</label><input name="risk" placeholder="مثال: سكر حمل سابق، ضغط، قيصرية سابقة"></div>
    <div class="modal-foot"><button class="btn primary">بدء المتابعة</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#pgf').onsubmit = async (e) => { e.preventDefault(); try { await api(`/patients/${p.id}/pregnancy`, { body: formData(e.target) }); closeModal(); toast('بدأت متابعة الحمل'); state.curCharts = null; patientTab('pregnancy', p); } catch (err) { fail(err); } };
};
window.ancForm = (id) => {
  modal(`<h2>زيارة متابعة حمل</h2><form id="anf"><div class="grid g2" style="gap:10px">
    <div class="field"><label>التاريخ</label><input type="date" name="visit_date" value="${todayStr()}"></div><div class="field"><label>الوزن (كجم)</label><input type="number" step="0.1" name="weight"></div>
    <div class="field"><label>الضغط الانقباضي</label><input type="number" name="bp_sys"></div><div class="field"><label>الضغط الانبساطي</label><input type="number" name="bp_dia"></div>
    <div class="field"><label>ارتفاع قاع الرحم (سم)</label><input type="number" step="0.5" name="fundal_cm"></div><div class="field"><label>نبض الجنين</label><input type="number" name="fhr"></div></div>
    <div class="field"><label>تحليل البول</label><input name="urine" placeholder="سليم / بروتين + / سكر"></div><div class="field"><label>ملاحظات</label><input name="notes"></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#anf').onsubmit = async (e) => { e.preventDefault(); try { await api(`/pregnancies/${id}/visits`, { body: formData(e.target) }); closeModal(); toast('تم الحفظ'); state.curCharts = null; patientTab('pregnancy', state.curPatient); } catch (err) { fail(err); } };
};
window.pregEnd = (id) => {
  modal(`<h2>إنهاء متابعة الحمل</h2><form id="pef"><div class="field"><label>النتيجة</label><select name="status"><option value="delivered">ولادة</option><option value="ended">انتهى الحمل لسبب آخر</option></select></div><div class="field"><label>تفاصيل</label><input name="outcome" placeholder="مثال: ولادة طبيعية، أنثى 3.2 كجم"></div>
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#pef').onsubmit = async (e) => { e.preventDefault(); try { await api(`/pregnancies/${id}/end`, { body: formData(e.target) }); closeModal(); state.curCharts = null; patientTab('pregnancy', state.curPatient); } catch (err) { fail(err); } };
};
window.growthTabs = Object.assign(window.growthTabs || {}, { charts: chartsTab, pregnancy: pregnancyTab });

/* ---------- live prescription check on the visit screen ---------- */
let rxTimer = null;
const RX_KIND = { interaction: 'تداخل دوائي', allergy: 'حساسية', pregnancy: 'حمل', child: 'عمر الطفل', duplicate: 'تكرار' };
async function runRxCheck() {
  const box = $('#rxWarn');
  if (!box || !state.curPatient) return;
  const drugs = [...$$('#rx [name=drug]')].map((i) => i.value.trim()).filter(Boolean);
  if (!drugs.length) { box.innerHTML = ''; return; }
  try {
    const r = await api('/rx/check', { body: { patient_id: state.curPatient.id, visit_id: state.curVisit?.id, drugs } });
    const w = r.warnings;
    box.innerHTML = w.length ? `<div class="rx-warn">${w.map((x) => `<div class="rx-w ${x.severity}"><span class="close-ic">${ic('alert')}</span><div class="grow"><div class="row nowrap" style="gap:6px"><span class="badge ${x.severity === 'major' ? 'b-bad' : 'b-warn'}">${x.severity === 'major' ? 'تجنّب' : 'انتبه'} · ${RX_KIND[x.kind]}</span><b class="small">${esc(x.a)}${x.b ? ` + ${esc(x.b)}` : ''}</b>${x.current ? '<span class="xs muted">(دواء من زيارة قريبة)</span>' : ''}</div><div class="small" style="margin-top:3px">${esc(x.text)}</div></div></div>`).join('')}</div>`
      : `<div class="rx-ok">${ic('check')}<span>تمت مراجعة ${r.known.length} دواء${r.pregnant ? ' مع الحمل' : ''}${state.curPatient.allergies ? ' والحساسية' : ''}: لا توجد تداخلات معروفة.</span>${r.unknown.length ? `<span class="xs muted">(${r.unknown.length} دواء مش في قائمة المراجعة)</span>` : ''}</div>`;
  } catch { box.innerHTML = ''; }
}
// Hook into the visit screen: a drug list for typing help, and a check after each change.
document.addEventListener('input', (e) => { if (e.target.matches && e.target.matches('#rx [name=drug]')) { clearTimeout(rxTimer); rxTimer = setTimeout(runRxCheck, 600); } });
document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#rx .danger')) { clearTimeout(rxTimer); rxTimer = setTimeout(runRxCheck, 200); } });
new MutationObserver(() => {
  const t = $('#rx');
  if (!t || t.dataset.rxHooked) return;
  t.dataset.rxHooked = '1';
  if (!$('#rxWarn')) t.closest('table').insertAdjacentHTML('afterend', '<div id="rxWarn"></div>');
  if (!$('#druglist')) api('/drugs').then((list) => { document.body.insertAdjacentHTML('beforeend', `<datalist id="druglist">${list.map((d) => `<option value="${esc(d.name)}">${esc(d.latin || '')}</option>`).join('')}</datalist>`); }).catch(() => {});
  const setList = () => $$('#rx [name=drug]').forEach((i) => i.setAttribute('list', 'druglist'));
  setList();
  new MutationObserver(() => { setList(); clearTimeout(rxTimer); rxTimer = setTimeout(runRxCheck, 300); }).observe(t, { childList: true });
  runRxCheck();
}).observe(document.getElementById('app') || document.body, { childList: true, subtree: true });
