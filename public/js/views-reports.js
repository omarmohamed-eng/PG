/* Reports centre for the clinic owner: monthly profit, VAT return, money owed, patients, busy hours, stock.
   Every table can be downloaded for Excel, and every page prints cleanly to PDF. */
const REP_TABS = [['overview', 'نظرة عامة', 'chart'], ['pnl', 'الأرباح الشهرية', 'cash'], ['vat', 'إقرار الضريبة', 'inv'], ['aging', 'المتأخرات', 'clock'],
  ['patients', 'المرضى', 'users'], ['appointments', 'المواعيد والزحمة', 'cal'], ['stock', 'المخزون', 'box']];
const DOW = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const repMonth = (m, long) => new Date(m + '-15T12:00:00').toLocaleDateString(LOCALE, { month: long ? 'long' : 'short', ...(long ? { year: 'numeric' } : {}) });
const compact = (n) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n || 0);
const pct = (v) => `<span class="num">${fmtNum(v, Number.isInteger(v) ? 0 : 1)}%</span>`;
const hourLabel = (h) => `${((h + 11) % 12) + 1}${h < 12 ? 'ص' : 'م'}`;
const delta = (now, before, goodUp = true) => {
  if (!before) return '';
  const d = Math.round(((now - before) / Math.abs(before)) * 100);
  const up = d >= 0;
  return `<span class="rep-delta ${up === goodUp ? 'good' : 'bad'}">${up ? '▲' : '▼'} <span class="num">${Math.abs(d)}%</span></span>`;
};
const repTable = (id, head, rows, foot) => (rows.length ? `<div class="table-wrap"><table id="${id}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ''}</table></div>` : emptyBox('لا توجد بيانات', 'chart'));
// Download any report table as a CSV that Excel opens with Arabic intact.
window.repCsv = (id, name) => {
  const t = document.getElementById(id);
  if (!t) return;
  const rows = [...t.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => c.innerText.replace(/\s+/g, ' ').replace(/ر\.س/g, '').trim()));
  downloadCsv(`${name}-${todayStr()}.csv`, rows[0], rows.slice(1));
};
const n0 = (v) => `<span class="num">${fmtNum(v, 0)}</span>`;
const csvBtn = (id, name) => `<button class="btn sm ghost no-print" onclick="repCsv('${id}','${name}')">${ic('download')}Excel</button>`;

/* Grouped columns, one value axis, a legend for two or more series, a tooltip on every column. */
function colChart(cats, series, { height = 230, fmt = (v) => fmtNum(v, 0), highlightLast, w = 720 } = {}) {
  const padL = 46, padB = 26, padT = 12;
  const all = series.flatMap((s) => s.values);
  const max = Math.max(1, ...all) * 1.08, min = Math.min(0, ...all);
  const span = max - min, ph = height - padB - padT;
  const y = (v) => padT + ph * (1 - (v - min) / span);
  const band = (w - padL) / cats.length, gap = 2, inner = Math.min(band * 0.72, series.length * 26);
  const bw = (inner - gap * (series.length - 1)) / series.length;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => min + span * f / 1.08 * (f ? 1 : 0)).filter((v, i, a) => a.indexOf(v) === i);
  const bars = cats.map((c, i) => series.map((s, k) => {
    const v = s.values[i], x = padL + i * band + (band - inner) / 2 + k * (bw + gap);
    const top = y(Math.max(0, v)), bot = y(Math.min(0, v)), hgt = Math.max(1, bot - top);
    const r = Math.min(4, bw / 2, hgt);
    const d = v >= 0 ? `M${x} ${bot}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + bw - r}Q${x + bw} ${top} ${x + bw} ${top + r}V${bot}Z` : `M${x} ${top}V${bot - r}Q${x} ${bot} ${x + r} ${bot}H${x + bw - r}Q${x + bw} ${bot} ${x + bw} ${bot - r}V${top}Z`;
    const faded = highlightLast && i === cats.length - 1 ? ' opacity=".55"' : '';
    return `<path d="${d}" fill="${s.color}"${faded}/><rect x="${padL + i * band}" y="${padT}" width="${band}" height="${ph}" fill="transparent"><title>${esc(c.label)}\n${series.map((ss) => `${ss.name}: ${fmt(ss.values[i])}`).join('\n')}</title></rect>`;
  }).join('')).join('');
  return `${series.length > 1 ? `<div class="rep-legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('')}</div>` : ''}
    <svg class="chart" viewBox="0 0 ${w} ${height}" style="width:100%;height:auto;direction:ltr">
    ${ticks.map((v) => `<line x1="${padL}" x2="${w}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line-2)"/><text x="${padL - 8}" y="${y(v) + 4}" text-anchor="end">${compact(v)}</text>`).join('')}
    ${min < 0 ? `<line x1="${padL}" x2="${w}" y1="${y(0)}" y2="${y(0)}" stroke="var(--faint)"/>` : ''}
    ${bars}
    ${cats.map((c, i) => `<text x="${padL + i * band + band / 2}" y="${height - 8}" text-anchor="middle">${esc(c.short)}</text>`).join('')}</svg>`;
}

/* One-hue heat grid: the darker the cell, the more bookings in that hour. */
function heatGrid(heat, hours, days) {
  const max = Math.max(1, ...Object.values(heat));
  return `<div class="table-wrap"><table class="heat" id="rep-heat"><thead><tr><th></th>${hours.map((h) => `<th>${hourLabel(h)}</th>`).join('')}</tr></thead><tbody>
    ${days.map((d) => `<tr><th>${DOW[d]}</th>${hours.map((h) => { const n = heat[`${d}-${h}`] || 0; const a = n ? 0.1 + 0.9 * (n / max) : 0; return `<td title="${DOW[d]} ${hourLabel(h)}: ${n}" style="--a:${a.toFixed(2)}" class="${a > 0.55 ? 'dark' : ''}">${n || ''}</td>`; }).join('')}</tr>`).join('')}
  </tbody></table></div><div class="rep-scale xs muted"><span>أقل</span><i></i><span>أكثر</span></div>`;
}

/* Stacked bar for age buckets, with each part named under it. */
function ageBar(b, labels, colors) {
  const total = Object.values(b).reduce((s, v) => s + v, 0);
  if (!total) return emptyBox('لا توجد مبالغ متأخرة', 'check');
  const keys = Object.keys(labels);
  return `<div class="rep-stack">${keys.map((k, i) => (b[k] ? `<i style="flex:${b[k]};background:${colors[i]}" title="${labels[k]}: ${fmtNum(b[k], 0)}"></i>` : '')).join('')}</div>
    <div class="grid g4" style="gap:10px;margin-top:12px">${keys.map((k, i) => `<div><div class="xs muted"><i class="dot" style="background:${colors[i]}"></i> ${labels[k]}</div><b>${money(b[k], 0)}</b><div class="xs muted">${pct(Math.round((b[k] / total) * 100))}</div></div>`).join('')}</div>`;
}

const repHead = (title, sub, actions = '') => pageHead('التقارير', sub, `${actions}<button class="btn" onclick="window.print()">${ic('print')}طباعة أو PDF</button>`);
const repTabs = (tab) => `<div class="tabs rep-tabs no-print">${REP_TABS.map(([k, l, i]) => `<a href="#/reports/${k}" class="${k === tab ? 'active' : ''}">${ic(i)}${l}</a>`).join('')}<a href="#/profit">${ic('chart')}ربح كل إجراء</a></div>`;

const reportsOverview = routes.reports;
routes.reports = async (view, tab = 'overview') => {
  if (!REP_TABS.some((t) => t[0] === tab)) tab = 'overview';
  if (tab === 'overview') {
    await reportsOverview(view);
    $('.head', view)?.insertAdjacentHTML('afterend', repTabs(tab));
    return;
  }
  view.innerHTML = `${repHead('', '')}${repTabs(tab)}<div class="card">${emptyBox('جاري التحميل…', 'chart')}</div>`;
  const html = await REP[tab]();
  view.innerHTML = html.replace('%TABS%', repTabs(tab));
  REP_AFTER[tab]?.();
};

const C_A = 'var(--rep-a)', C_B = 'var(--rep-b)';
const REP = {};
const REP_AFTER = {};

/* ---------- monthly profit and loss ---------- */
REP.pnl = async () => {
  const r = await api('/reports/pnl?months=12');
  const cur = r.current, prev = r.previous;
  const cats = r.months.map((m, i) => ({ label: repMonth(m.month, true) + (i === r.months.length - 1 ? ' (الشهر الجاري)' : ''), short: repMonth(m.month) }));
  const done = r.months.slice(0, -1);
  return `${repHead('', 'الإيراد والمصروفات وصافي الربح شهراً بشهر')}%TABS%
    <div class="grid g4 mb">
      ${kpi('cash', 'green', `إيراد ${repMonth(cur.month, true)} حتى اليوم`, money(cur.revenue, 0), `المتوقع للشهر كله ${money(r.forecast.revenue, 0)}`)}
      ${kpi('chart', prev.net >= 0 ? 'brand' : 'red', `صافي ربح ${repMonth(prev.month, true)}`, money(prev.net, 0), `هامش ${pct(prev.margin)} ${delta(prev.net, r.months[r.months.length - 3]?.net)} عن الشهر اللي قبله`)}
      ${kpi('wallet', 'blue', `صافي الربح من بداية ${cur.month.slice(0, 4)}`, money(r.ytd.net, 0), `من إيراد ${money(r.ytd.revenue, 0)} في <span class="num">${r.ytd.months}</span> شهر`)}
      ${kpi('star', 'amber', 'أفضل شهر', r.best ? repMonth(r.best.month, true) : '-', r.best ? `صافي ${money(r.best.net, 0)}` : '')}
    </div>
    <div class="card mb"><div class="card-h"><h2>الإيراد مقابل التكاليف</h2><span class="xs muted">الإيراد بدون الضريبة · التكاليف بعد خصم ضريبة المشتريات</span></div>
      ${colChart(cats, [{ name: 'الإيراد', color: C_A, values: r.months.map((m) => m.revenue) }, { name: 'التكاليف', color: C_B, values: r.months.map((m) => m.cost) }], { highlightLast: true })}
      <p class="xs muted" style="margin:6px 0 0">الشهر الجاري باهت لأنه لسه ما خلصش.</p></div>
    <div class="grid g21 mb">
      <div class="card"><div class="card-h"><h2>صافي الربح كل شهر</h2></div>${colChart(cats.slice(0, -1), [{ name: 'صافي الربح', color: C_A, values: done.map((m) => m.net) }], { height: 230, w: 460 })}<p class="xs muted" style="margin:6px 0 0">الشهور اللي خلصت بس، لأن رواتب الشهر الجاري لسه ما اتصرفتش.</p></div>
      <div class="card"><div class="card-h"><h2>أين تذهب المصروفات</h2><span class="xs muted">آخر 12 شهر</span></div>${hbars(r.categories.map((c) => ({ label: c, v: r.months.reduce((s, m) => s + (m.byCat[c] || 0), 0), color: C_B })))}</div>
    </div>
    <div class="card flush"><div class="card-h"><h2>قائمة الدخل الشهرية</h2>${csvBtn('rep-pnl', 'profit-loss')}</div>
      ${repTable('rep-pnl', ['الشهر', 'الفواتير', 'الإيراد', 'الضريبة المحصلة', ...r.categories, 'إجمالي التكاليف', 'صافي الربح', 'الهامش'],
        r.months.map((m, i) => `<tr><td class="nowrap"><b>${repMonth(m.month, true)}</b>${i === r.months.length - 1 ? ' <span class="badge plain">جاري</span>' : ''}</td><td class="num">${m.invoices}</td><td>${n0(m.revenue)}</td><td>${n0(m.vat)}</td>${r.categories.map((c) => `<td>${n0(m.byCat[c] || 0)}</td>`).join('')}<td>${n0(m.cost)}</td><td><b style="color:${m.net >= 0 ? 'var(--green)' : 'var(--red)'}">${n0(m.net)}</b></td><td>${pct(m.margin)}</td></tr>`),
        `<tr><td><b>المجموع</b></td><td>${n0(r.months.reduce((s, m) => s + m.invoices, 0))}</td><td>${n0(r.months.reduce((s, m) => s + m.revenue, 0))}</td><td>${n0(r.months.reduce((s, m) => s + m.vat, 0))}</td>${r.categories.map((c) => `<td>${n0(r.months.reduce((s, m) => s + (m.byCat[c] || 0), 0))}</td>`).join('')}<td>${n0(r.months.reduce((s, m) => s + m.cost, 0))}</td><td>${n0(r.months.reduce((s, m) => s + m.net, 0))}</td><td></td></tr>`)}
      <p class="xs muted" style="padding:8px 16px 14px;margin:0">كل المبالغ بالريال السعودي.</p></div>`;
};

/* ---------- VAT return ---------- */
REP.vat = async () => {
  const r = await api('/reports/vat' + (state.vatPeriod ? '?period=' + state.vatPeriod : ''));
  const P = r.period, b = r.box;
  const qName = (k) => { const [y, q] = k.split('-Q'); return `الربع ${['الأول', 'الثاني', 'الثالث', 'الرابع'][q - 1]} ${y}`; };
  const reported = r.zatca.filter((z) => ['reported', 'cleared', 'warning'].includes(z.s)).reduce((s, z) => s + z.n, 0);
  const all = r.zatca.reduce((s, z) => s + z.n, 0);
  const line = (no, label, sub, base, vat, cls = '') => `<tr class="${cls}"><td class="num muted">${no}</td><td><b>${label}</b>${sub ? `<div class="xs muted">${sub}</div>` : ''}</td><td>${base == null ? '' : money(base)}</td><td>${vat == null ? '' : money(vat)}</td></tr>`;
  return `${repHead('', 'المبالغ اللي تكتبها في إقرار ضريبة القيمة المضافة على بوابة الهيئة', `<select id="vatp" style="width:auto">${r.periods.map((p) => `<option value="${p}" ${p === P.key ? 'selected' : ''}>${qName(p)}</option>`).join('')}</select>`)}%TABS%
    <div class="grid g4 mb">
      ${kpi('inv', r.net >= 0 ? 'red' : 'green', r.net >= 0 ? 'الضريبة المستحقة للدفع' : 'رصيد مسترد لصالحك', money(Math.abs(r.net)), qName(P.key))}
      ${kpi('cal', r.daysLeft < 10 ? 'red' : 'amber', 'آخر موعد للتقديم والدفع', fmtDate(P.due), r.daysLeft >= 0 ? `باقي <span class="num">${r.daysLeft}</span> يوم` : 'فات الموعد')}
      ${kpi('cash', 'blue', 'إجمالي المبيعات في الفترة', money(b.standard.base + b.zero.base - b.credits.base, 0), `<span class="num">${b.standard.n + b.zero.n}</span> فاتورة`)}
      ${kpi('shield', all && reported === all ? 'green' : 'amber', 'فواتير اتبلغت لفاتورة', `<span class="num">${reported}/${all}</span>`, all && reported === all ? 'كلها متبلغة' : 'كمّل الربط من الإعدادات')}
    </div>
    <div class="grid g21">
      <div class="card flush"><div class="card-h"><h2>نموذج الإقرار</h2>${csvBtn('rep-vat', 'vat-return')}</div>
        ${repTable('rep-vat', ['#', 'البند', 'المبلغ قبل الضريبة', 'الضريبة'], [
          line(1, 'المبيعات الخاضعة للنسبة الأساسية 15%', `<span class="num">${b.standard.n}</span> فاتورة، أغلبها لغير السعوديين`, b.standard.base, b.standard.vat),
          line(4, 'المبيعات المحلية الخاضعة للنسبة الصفرية', `خدمات صحية للمواطنين، <span class="num">${b.zero.n}</span> فاتورة`, b.zero.base, 0),
          line('', 'التعديلات (إشعارات دائنة)', `<span class="num">${b.credits.n}</span> إشعار`, -b.credits.base, -b.credits.vat),
          line(6, 'إجمالي ضريبة المبيعات', '', null, r.output, 'rep-sum'),
          line(7, 'المشتريات الخاضعة للنسبة الأساسية', `<span class="num">${b.purchases.n}</span> فاتورة مصروفات عليها ضريبة`, b.purchases.base, b.purchases.vat),
          line(13, r.net >= 0 ? 'صافي الضريبة المستحقة' : 'صافي الضريبة المستردة', '', null, r.net, 'rep-total'),
        ])}</div>
      <div class="card"><div class="card-h"><h2>كل شهر في الفترة</h2></div>
        ${r.monthly.map((m) => `<div class="row between nowrap" style="padding:10px 0;border-bottom:1px solid var(--line-2)"><div><b>${repMonth(m.month, true)}</b><div class="xs muted">مبيعات ${money(m.sales, 0)}</div></div><div style="text-align:left"><b>${money(m.net)}</b><div class="xs muted">محصّل ${money(m.output, 0)} · مخصوم ${money(m.input, 0)}</div></div></div>`).join('')}
        <div class="rep-note" style="margin-top:14px">${ic('alert')}<div>الأرقام دي للمراجعة قبل التقديم. ضريبة المشتريات بتتحسب من المصروفات اللي متعلم عليها إن فاتورتها فيها ضريبة، فراجعها مع المحاسب.</div></div></div>
    </div>`;
};
REP_AFTER.vat = () => { $('#vatp').onchange = (e) => { state.vatPeriod = e.target.value; route(); }; };

/* ---------- money owed ---------- */
REP.aging = async () => {
  const r = await api('/reports/aging');
  const L = { b30: 'أقل من 30 يوم', b60: '31 إلى 60 يوم', b90: '61 إلى 90 يوم', b90p: 'أكثر من 90 يوم' };
  const colors = ['var(--age-1)', 'var(--age-2)', 'var(--age-3)', 'var(--age-4)'];
  const remind = (d) => `مرحباً ${d.name}، نذكّرك بوجود مبلغ ${fmtNum(d.due, 2)} ريال مستحق لعيادة ${state.clinic.name}. يسعدنا السداد في زيارتك القادمة أو عبر الرابط. شكراً لك.`;
  return `${repHead('', 'الفلوس اللي لسه ما اتحصلتش من المرضى وشركات التأمين')}%TABS%
    <div class="grid g4 mb">
      ${kpi('users', 'amber', 'على المرضى', money(r.patientsTotal, 0), `<span class="num">${r.debtorsCount}</span> مريض`)}
      ${kpi('shield', 'blue', 'مطالبات تأمين مفتوحة', money(r.insuranceTotal, 0), `منها ${money(r.insurance.b90p, 0)} أقدم من 90 يوم`)}
      ${kpi('alert', 'red', 'مطالبات مرفوضة', money(r.rejectedTotal, 0), 'راجعها وأعد إرسالها')}
      ${kpi('wallet', 'brand', 'إجمالي المستحق', money(r.patientsTotal + r.insuranceTotal, 0), 'مرضى وتأمين')}
    </div>
    <div class="grid g2 mb">
      <div class="card"><div class="card-h"><h2>عمر ديون المرضى</h2></div>${ageBar(r.patients, L, colors)}</div>
      <div class="card"><div class="card-h"><h2>عمر مطالبات التأمين</h2></div>${ageBar(r.insurance, L, colors)}</div>
    </div>
    <div class="grid g2">
      <div class="card flush"><div class="card-h"><h2>أكبر المبالغ على المرضى</h2>${csvBtn('rep-debt', 'patients-owing')}</div>
        ${repTable('rep-debt', ['المريض', 'المبلغ', 'الفواتير', 'أقدم فاتورة', ''], r.debtors.slice(0, 10).map((d) => `<tr><td><a href="#/patient/${d.patient_id}">${esc(d.name)}</a><div class="xs muted" dir="ltr" style="text-align:right">${esc(d.phone || '')}</div></td><td><b>${money(d.due)}</b></td><td class="num">${d.invoices}</td><td><span class="badge ${d.oldest > 90 ? 'b-bad' : d.oldest > 30 ? 'b-warn' : 'plain'}"><span class="num">${d.oldest}</span> يوم</span></td><td class="no-print">${d.phone ? waBtn(d.phone, remind(d), 'تذكير') : ''}</td></tr>`))}</div>
      <div class="card flush"><div class="card-h"><h2>شركات التأمين</h2>${csvBtn('rep-ins', 'insurance-claims')}</div>
        ${repTable('rep-ins', ['الشركة', 'مفتوح', 'أكثر من 90 يوم', 'مرفوض', 'نسبة الرفض'], r.insurers.map((i) => `<tr><td><b>${esc(i.insurer)}</b></td><td>${money(i.open, 0)}</td><td>${i.b90p ? `<b style="color:var(--red)">${money(i.b90p, 0)}</b>` : money(0, 0)}</td><td>${money(i.rejectedAmt, 0)}</td><td><span class="badge ${i.rejectRate > 10 ? 'b-bad' : i.rejectRate > 5 ? 'b-warn' : 'b-ok'}">${pct(i.rejectRate)}</span></td></tr>`))}</div>
    </div>`;
};

/* ---------- patients ---------- */
REP.patients = async () => {
  const r = await api('/reports/patients?months=12');
  const cats = r.months.map((m) => ({ label: repMonth(m.month, true), short: repMonth(m.month) }));
  const src = (s) => (typeof SOURCES !== 'undefined' && SOURCES[s]) || s;
  const cohorts = r.cohorts.filter((c) => c.fresh);
  const rateCell = (c) => { const a = Math.min(1, c.rate / 80); return `<td style="min-width:130px"><div class="row nowrap" style="gap:8px"><div class="progress grow"><i style="width:${a * 100}%;background:var(--rep-a);opacity:${c.mature ? 1 : 0.45}"></i></div><b>${pct(c.rate)}</b>${c.mature ? '' : '<span class="xs muted">*</span>'}</div></td>`; };
  return `${repHead('', 'مين بييجي، مين بيرجع، ومنين بيعرفوا العيادة')}%TABS%
    <div class="grid g4 mb">
      ${kpi('users', 'brand', 'مرضى زاروا العيادة في 12 شهر', `<span class="num">${fmtNum(r.seen, 0)}</span>`, `متوسط <span class="num">${r.visitsPerPatient}</span> زيارة للمريض`)}
      ${kpi('heart', 'green', 'نسبة الرجوع خلال 90 يوم', pct(r.retention), 'من المرضى الجدد')}
      ${kpi('cash', 'blue', 'متوسط دخل المريض في السنة', money(r.perPatient, 0), 'بدون الضريبة')}
      ${kpi('alert', 'amber', 'مرضى بعدوا عن العيادة', `<span class="num">${r.status.slipping}</span>`, `آخر زيارة من 6 لـ 12 شهر · <a href="#/recall">استدعهم</a>`)}
    </div>
    <div class="card mb"><div class="card-h"><h2>المرضى الجدد والراجعين كل شهر</h2></div>
      ${colChart(cats, [{ name: 'مرضى جدد', color: C_A, values: r.months.map((m) => m.fresh) }, { name: 'مرضى راجعين', color: C_B, values: r.months.map((m) => m.returning) }], { highlightLast: true })}</div>
    <div class="grid g2 mb">
      <div class="card flush"><div class="card-h"><h2>منين بييجوا المرضى الجدد</h2>${csvBtn('rep-src', 'patient-sources')}</div>
        ${repTable('rep-src', ['المصدر', 'مرضى جدد', 'دخلهم', 'الإعلانات', 'العائد'], r.bySource.map((s) => `<tr><td>${typeof srcBadge === 'function' && s.source !== 'unknown' ? srcBadge(s.source) : esc(src(s.source))}</td><td class="num">${s.patients}</td><td>${money(s.revenue, 0)}</td><td>${s.spend ? money(s.spend, 0) : '<span class="muted">-</span>'}</td><td>${s.spend ? `<b>${fmtNum(s.revenue / s.spend, 1)}x</b>` : ''}</td></tr>`))}</div>
      <div class="card"><div class="card-h"><h2>هل المريض الجديد بيرجع؟</h2><span class="xs muted">نسبة اللي رجعوا خلال 90 يوم من أول زيارة</span></div>
        ${repTable('rep-coh', ['شهر أول زيارة', 'مرضى جدد', 'رجعوا', 'النسبة'], cohorts.map((c) => `<tr><td><b>${repMonth(c.month, true)}</b></td><td class="num">${c.fresh}</td><td class="num">${c.back}</td>${rateCell(c)}</tr>`))}
        <p class="xs muted" style="margin:8px 0 0">* الشهور الأخيرة لسه ما عدّاش عليها 90 يوم، فالنسبة هتزيد.</p></div>
    </div>
    <div class="grid g3">
      <div class="card"><div class="card-h"><h2>الأعمار</h2></div>${hbars(r.ages.map((a) => ({ label: a.label + ' سنة', v: a.v })))}</div>
      <div class="card"><div class="card-h"><h2>الجنسية</h2></div>${hbars(r.nationality.map((a) => ({ label: a.label, v: a.v })))}</div>
      <div class="card"><div class="card-h"><h2>الجنس والمدينة</h2></div>${hbars([...r.gender, ...r.city].map((a) => ({ label: a.label, v: a.v })))}</div>
    </div>`;
};

/* ---------- appointments and busy hours ---------- */
REP.appointments = async () => {
  const from = state.apFrom || addDays(todayStr(), -89), to = state.apTo || todayStr();
  const r = await api(`/reports/appointments?from=${from}&to=${to}`);
  const days = [6, 0, 1, 2, 3, 4, 5].filter((d) => r.byDow[d].total > 0);
  const t = r.totals;
  const trendCats = r.trend.map((m) => ({ label: repMonth(m.m, true), short: repMonth(m.m) }));
  const rate = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  return `${repHead('', `من ${fmtDate(r.from)} إلى ${fmtDate(r.to)}`, `<div class="row nowrap" style="gap:6px"><input type="date" id="apf" value="${r.from}" style="width:150px"><span class="small muted">إلى</span><input type="date" id="apt" value="${r.to}" style="width:150px"></div>`)}%TABS%
    <div class="grid g4 mb">
      ${kpi('cal', 'brand', 'المواعيد', `<span class="num">${fmtNum(t.total, 0)}</span>`, `<span class="num">${r.workDays}</span> يوم عمل · متوسط <span class="num">${Math.round(t.total / r.workDays)}</span> في اليوم`)}
      ${kpi('alert', 'red', 'نسبة عدم الحضور', pct(rate(t.noShow, t.total)), `<span class="num">${t.noShow}</span> موعد ضاع`)}
      ${kpi('clock', 'amber', 'أزحم وقت', r.peak ? `${DOW[r.peak.dow]} ${hourLabel(r.peak.h)}` : '-', r.quiet ? `أهدى وقت ${DOW[r.quiet.dow]} ${hourLabel(r.quiet.h)}، مناسب للعروض` : '')}
      ${kpi('booked', 'blue', 'المريض بيحجز قبلها بـ', `<span class="num">${r.lead}</span> يوم`, 'في المتوسط')}
    </div>
    <div class="card mb"><div class="card-h"><h2>أوقات الزحمة</h2><span class="xs muted">عدد المواعيد في كل ساعة من أيام الأسبوع</span>${csvBtn('rep-heat', 'busy-hours')}</div>${heatGrid(r.heat, r.hours, days)}</div>
    <div class="grid g2 mb">
      <div class="card"><div class="card-h"><h2>عدم الحضور والإلغاء كل شهر</h2><span class="xs muted">% من المواعيد</span></div>
        ${colChart(trendCats, [{ name: 'لم يحضر', color: C_B, values: r.trend.map((m) => rate(m.no_show, m.total)) }, { name: 'ألغى', color: C_A, values: r.trend.map((m) => rate(m.cancelled, m.total)) }], { height: 230, w: 460, fmt: (v) => fmtNum(v, 1) + '%' })}</div>
      <div class="card"><div class="card-h"><h2>الحجز الإلكتروني كل شهر</h2><span class="xs muted">% من المواعيد اللي اتحجزت أونلاين</span></div>
        ${colChart(trendCats, [{ name: 'حجز إلكتروني', color: C_A, values: r.trend.map((m) => rate(m.online, m.total)) }], { height: 230, w: 460, fmt: (v) => fmtNum(v, 1) + '%' })}</div>
    </div>
    <div class="grid g21">
      <div class="card flush"><div class="card-h"><h2>انشغال الأطباء</h2><span class="xs muted">وقت المواعيد من وردية 8 ساعات</span>${csvBtn('rep-docs', 'doctor-load')}</div>
        ${repTable('rep-docs', ['الطبيب', 'المواعيد', 'تمت', 'لم يحضر', 'الانشغال'], r.doctors.map((d) => `<tr><td>${who(d.name, '', 'sm')}</td><td class="num">${d.total}</td><td class="num">${d.done}</td><td><span class="num">${d.no_show}</span> <span class="xs muted">(${pct(d.noShowRate)})</span></td><td style="min-width:140px"><div class="row nowrap" style="gap:8px"><div class="progress grow"><i style="width:${d.util}%"></i></div><b>${pct(d.util)}</b></div></td></tr>`))}</div>
      <div class="card"><div class="card-h"><h2>عدم الحضور حسب اليوم</h2></div>${hbars(days.map((d) => ({ label: DOW[d], v: r.byDow[d].rate, color: C_B })), (v) => fmtNum(v, 1) + '%')}</div>
    </div>`;
};
REP_AFTER.appointments = () => { $('#apf').onchange = (e) => { state.apFrom = e.target.value; route(); }; $('#apt').onchange = (e) => { state.apTo = e.target.value; route(); }; };

/* ---------- stock ---------- */
REP.stock = async () => {
  const r = await api('/reports/stock');
  return `${repHead('', 'قيمة المخزون، اللي قرّب يخلص، واللي قرّب ينتهي')}%TABS%
    <div class="grid g4 mb">
      ${kpi('box', 'brand', 'قيمة المخزون بسعر التكلفة', money(r.total, 0), `<span class="num">${r.items.length}</span> صنف`)}
      ${kpi('alert', 'red', 'ينتهي خلال 30 يوم', money(r.expiringValue, 0), 'استخدمه أولاً أو رجّعه للمورد')}
      ${kpi('clock', 'amber', 'أصناف تحت الحد الأدنى', `<span class="num">${r.low.length}</span>`, 'محتاجة طلب شراء')}
      ${kpi('chart', 'blue', 'استهلاك آخر 30 يوم', money(r.used.reduce((s, u) => s + u.value, 0), 0), 'بسعر التكلفة')}
    </div>
    <div class="grid g2 mb">
      <div class="card flush"><div class="card-h"><h2>قرّب ينتهي (90 يوم)</h2>${csvBtn('rep-exp', 'expiring-stock')}</div>
        ${repTable('rep-exp', ['الصنف', 'التشغيلة', 'تاريخ الانتهاء', 'الكمية', 'القيمة'], r.expiring.map((e) => `<tr><td><b>${esc(e.name)}</b></td><td class="num">${esc(e.batch || '-')}</td><td><span class="badge ${e.daysLeft <= 30 ? 'b-bad' : 'b-warn'}">${fmtShort(e.expires)} · <span class="num">${e.daysLeft}</span> يوم</span></td><td><span class="num">${fmtNum(e.qty, 0)}</span> ${esc(e.unit || '')}</td><td>${money(e.value, 0)}</td></tr>`))}</div>
      <div class="card flush"><div class="card-h"><h2>تحت الحد الأدنى</h2></div>
        ${repTable('rep-low', ['الصنف', 'الموجود', 'الحد الأدنى'], r.low.map((i) => `<tr><td><b>${esc(i.name)}</b></td><td><b style="color:var(--red)" class="num">${fmtNum(i.qty, 0)}</b> ${esc(i.unit || '')}</td><td class="num">${fmtNum(i.min_qty, 0)}</td></tr>`))}</div>
    </div>
    <div class="card flush"><div class="card-h"><h2>كل الأصناف</h2>${csvBtn('rep-stock', 'stock-value')}</div>
      ${repTable('rep-stock', ['الصنف', 'الكمية', 'سعر التكلفة', 'القيمة', 'الانتهاء'], [...r.items].sort((a, b) => b.value - a.value).map((i) => `<tr><td><b>${esc(i.name)}</b></td><td><span class="num">${fmtNum(i.qty, 0)}</span> ${esc(i.unit || '')}</td><td>${money(i.cost || 0)}</td><td><b>${money(i.value, 0)}</b></td><td>${i.expiry ? fmtShort(i.expiry) : '<span class="muted">-</span>'}</td></tr>`),
        `<tr><td><b>المجموع</b></td><td></td><td></td><td><b>${money(r.total, 0)}</b></td><td></td></tr>`)}</div>`;
};
