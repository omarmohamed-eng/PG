/* حياة المتدرب في مكان واحد: البرامج الجاهزة، العادات والمكملات، الحاسبات، تقدم القوة، الوصفات،
   صور قبل وبعد، زحمة الصالة، نوع النظام الغذائي، وتخصيص الرئيسية */

/* ---------- البرامج الجاهزة ---------- */
const LEVEL = [null, ['مبتدئ', 'Beginner'], ['متوسط', 'Intermediate'], ['متقدم', 'Advanced']];
const PGOAL = { all: ['لياقة عامة', 'General fitness'], gain: ['تضخيم', 'Muscle gain'], lose: ['تخسيس', 'Fat loss'], shape: ['شد وتنسيق', 'Toning'] };
let progFilter = 'all';
async function programsPage(key) {
  const d = await api('/programs'), cur = d.current && PROGRAMS.find((p) => p.key === d.current.program);
  const list = PROGRAMS.filter((p) => progFilter === 'all' || (progFilter === 'home' ? p.place === 'home' : ['gain', 'lose', 'shape'].includes(progFilter) ? p.goal === progFilter && (p.cat || 'gym') === 'gym' : (p.cat || 'gym') === progFilter));
  shell('programs', `${head(L('برامج جاهزة', 'Ready programs'), L('اختار برنامج، والتمارين هتتوزع على أيامك لوحدها', 'Pick a program and workouts fill your week automatically'))}
    ${cur ? `<section class="prog-cur" style="${ph(cur.img)}"><div><span class="kick">${icon('circle-play', 15)} ${L('برنامجك دلوقتي', 'Your program')}</span><h2>${L(cur.ar, cur.en)}</h2>
      <div class="prog-wk">${Array.from({ length: cur.weeks }, (_, i) => `<i class="${i < d.current.week ? 'on' : ''}"></i>`).join('')}</div><small>${L(`الأسبوع ${Math.min(d.current.week, cur.weeks)} من ${cur.weeks}`, `Week ${Math.min(d.current.week, cur.weeks)} of ${cur.weeks}`)}</small>
      <div class="row" style="gap:8px;justify-content:flex-start"><a class="btn" href="#/workouts">${icon('dumbbell', 16)} ${L('تمارين الأسبوع', "This week's workouts")}</a><button class="btn line" id="pstop">${L('وقّف البرنامج', 'Stop')}</button></div></div></section>` : ''}
    <div class="chips">${[...PROGRAM_CATS.map(([k, a, e]) => [k, L(a, e)]), ['gain', L('تضخيم', 'Muscle')], ['lose', L('تخسيس', 'Fat loss')], ['shape', L('شد', 'Toning')]].map(([k, l]) => `<button class="chip ${progFilter === k ? 'on' : ''}" data-pf="${k}">${l}</button>`).join('')}</div>
    <div class="progs">${list.map((p) => `<a class="prog" href="#/programs/${p.key}" style="${ph(p.img)}"><div class="prog-b">${cur?.key === p.key ? `<span class="tag ok">${L('شغال', 'Active')}</span>` : `<span class="tag">${L(LEVEL[p.level][0], LEVEL[p.level][1])}</span>`}
      <b>${L(p.ar, p.en)}</b><small>${L(p.subAr, p.subEn)}</small><div class="prog-m"><span>${icon('calendar-days', 14)} <span class="num">${p.days.length}</span> ${L('أيام', 'days')}</span><span>${icon('clock', 14)} <span class="num">${p.weeks}</span> ${L('أسابيع', 'weeks')}</span>${d.counts[p.key] ? `<span>${icon('users', 14)} <span class="num">${d.counts[p.key]}</span></span>` : ''}</div></div></a>`).join('')}</div>`);
  on('[data-pf]', (b) => { progFilter = b.dataset.pf; programsPage(); });
  on('#pstop', () => confirm(L('توقف البرنامج؟ تمارينه هتتشال من برنامجك', 'Stop the program? Its workouts will be removed')) && act(() => api('/programs', 'DELETE'), 'اتوقف'));
  if (key) programSheet(PROGRAMS.find((p) => p.key === key), d);
}
function programSheet(p, d) {
  if (!p) { location.hash = '#/programs'; return; }
  const active = d.current?.program === p.key;
  onModalClose = () => { if (location.hash.startsWith('#/programs/')) history.replaceState(null, '', '#/programs'); };
  const el = sheet(`<div class="prog-hero" style="${ph(p.img)}"><button class="ibtn" data-x>${icon('x', 18)}</button><div><span class="tag">${L(LEVEL[p.level][0], LEVEL[p.level][1])} · ${L(PGOAL[p.goal][0], PGOAL[p.goal][1])}</span><h2>${L(p.ar, p.en)}</h2><small>${L(p.subAr, p.subEn)}</small></div></div>
    <div class="prog-days">${p.days.map(([day, ar, en, ex]) => `<div class="pday"><div class="ch"><h3>${tr(day)} · ${L(ar, en)}</h3><small class="muted"><span class="num">${ex.length}</span> ${L('تمارين', 'exercises')}</small></div>
      <div class="pex">${ex.map(([name, sets, reps]) => { const x = exInfo(name); return `<button type="button" class="pexi" data-exs="${esc(name)}">${x?.anim ? moveSvg(x.anim, 46, 'still') : icon('dumbbell', 20)}<span><b>${esc(L(name, x?.en || name))}</b><small><span class="num">${sets}</span> × <span class="num">${esc(reps)}</span></small></span></button>`; }).join('')}</div></div>`).join('')}</div>
    <div class="actions sticky"><button class="btn big" id="penr" ${active ? 'disabled' : ''}>${icon(active ? 'circle-check' : 'circle-play', 18)} ${active ? L('ده برنامجك دلوقتي', 'This is your program') : L('ابدأ البرنامج ده', 'Start this program')}</button></div>`);
  el.classList.add('wide');
  $('#penr', el).onclick = async () => { if (d.current && !confirm(L('هيتشال برنامجك الجاهز الحالي ويتحط ده. تمام؟', 'Your current ready program will be replaced. OK?'))) return; try { await api('/programs/' + p.key, 'POST'); native.ok(); toast(L('يلا بينا! التمارين اتوزعت على أيامك', "Let's go! Workouts added to your week")); location.hash = '#/workouts'; } catch (e) { toast(e.message); } };
}

/* ---------- العادات اليومية والمكملات ---------- */
const habitRow = (h, v, week, day) => {
  const done = h.kind === 'num' ? v >= h.goal : !!v;
  const days = Array.from({ length: 7 }, (_, i) => plusDays(day, i - 6)), hit = (d) => { const r = week.find((w) => w.day === d && w.key === h.key); return r && (h.kind === 'num' ? r.value >= h.goal : r.value); };
  return `<div class="habit ${done ? 'done' : ''}"><span class="stat-ic">${icon(h.icon)}</span><div class="hb-b"><b>${L(h.ar, h.en)}</b><span class="hb-w">${days.map((d) => `<i class="${hit(d) ? 'on' : ''}"></i>`).join('')}</span></div>
    ${h.kind === 'num' ? `<div class="hb-num"><button class="ibtn sm" data-hm="${h.key}" data-d="-1">${icon('minus', 14)}</button><b class="num">${v || 0}</b><small>${h.unit === 'h' ? L('س', 'h') : L('ألف', 'k')} / <span class="num">${h.goal}</span></small><button class="ibtn sm" data-hm="${h.key}" data-d="1">${icon('plus', 14)}</button></div>` : `<button class="check-btn ${done ? 'on' : ''}" data-hc="${h.key}">${icon('check', 18)}</button>`}</div>`;
};
async function habitsPage() {
  const d = await api('/member/habits'), mine = d.all.filter((h) => d.keys.includes(h.key));
  const done = mine.filter((h) => (h.kind === 'num' ? (d.values[h.key] || 0) >= h.goal : d.values[h.key])).length;
  shell('habits', `${head(L('عاداتي والمكملات', 'Habits & supplements'), L('النوم والخطوات والمكملات، كل يوم بضغطة', 'Sleep, steps and supplements, one tap a day'), `<button class="btn line sm" id="hedit">${icon('sliders-horizontal', 15)} ${L('اختار', 'Choose')}</button>`)}
    <div class="card hb-top">${ring(mine.length ? done / mine.length : 0, done, `/ ${mine.length}`)}<div><b>${done === mine.length && mine.length ? L('يوم كامل! 🔥', 'Perfect day! 🔥') : L('كمّل عاداتك النهارده', 'Finish your habits today')}</b><small class="muted">${L('العادات الصغيرة كل يوم بتعمل الفرق الكبير', 'Small daily habits make the big difference')}</small></div></div>
    <div class="card"><div class="list habits">${mine.map((h) => habitRow(h, d.values[h.key], d.week, d.day)).join('') || empty('sparkles', L('اختار عاداتك من زرار "اختار"', 'Pick your habits with "Choose"'))}</div></div>
    <p class="small muted" style="text-align:center">${L('تقدر تقول للمساعد الصوتي: "نمت 7 ساعات" أو "خدت كرياتين"', 'Tell the voice assistant: "I slept 7 hours" or "Took creatine"')}</p>`);
  wireHabits(d, habitsPage);
  on('#hedit', () => {
    const el = sheet(`<h2>${L('اختار عاداتك ومكملاتك', 'Choose habits & supplements')}</h2><div class="small muted">${L('عادات', 'Habits')}</div><div class="hb-pick">${d.all.filter((h) => !h.supp).map((h) => `<label><input type="checkbox" value="${h.key}" ${d.keys.includes(h.key) ? 'checked' : ''}><span>${icon(h.icon, 16)} ${L(h.ar, h.en)}</span></label>`).join('')}</div>
      <div class="small muted">${L('مكملات', 'Supplements')}</div><div class="hb-pick">${d.all.filter((h) => h.supp).map((h) => `<label><input type="checkbox" value="${h.key}" ${d.keys.includes(h.key) ? 'checked' : ''}><span>${icon(h.icon, 16)} ${L(h.ar, h.en)}</span></label>`).join('')}</div>
      <div class="actions"><button class="btn" id="hsave">${L('حفظ', 'Save')}</button><button class="btn line" data-x>${L('إلغاء', 'Cancel')}</button></div>`);
    $('#hsave', el).onclick = () => act(() => api('/me/prefs', 'PUT', { habits: $$('input:checked', el).map((x) => x.value) }), 'اتحفظ');
  });
}
function wireHabits(d, redraw) {
  on('[data-hc]', (b) => api('/member/habits', 'POST', { key: b.dataset.hc, value: !b.classList.contains('on') }).then(() => { native.tap(); redraw(); }));
  on('[data-hm]', (b) => { const h = d.all.find((x) => x.key === b.dataset.hm), v = Math.max(0, (d.values[h.key] || 0) + Number(b.dataset.d)); d.values[h.key] = v; api('/member/habits', 'POST', { key: h.key, value: v }).then(() => redraw()); });
}

/* ---------- الحاسبات ---------- */
function calcPage() {
  const p = state.calc || {};
  shell('calc', `${head(L('حاسبات الرياضة', 'Fitness calculators'), L('أقصى وزن، كتلة الجسم، الدهون، الوزن المثالي', 'One-rep max, BMI, body fat, ideal weight'))}
    <div class="grid g2">
      <div class="card calc"><div class="ch"><h2>${icon('dumbbell', 18)} ${L('أقصى وزن لعدة واحدة (1RM)', 'One-rep max (1RM)')}</h2></div>
        <div class="grid g2"><label>${L('الوزن كجم', 'Weight kg')}<input type="number" id="rw" value="${p.rw || 80}"></label><label>${L('العدات', 'Reps')}<input type="number" id="rr" value="${p.rr || 6}"></label></div><div id="rmo"></div></div>
      <div class="card calc"><div class="ch"><h2>${icon('scale', 18)} ${L('مؤشر كتلة الجسم والوزن المثالي', 'BMI & ideal weight')}</h2></div>
        <div class="grid g2"><label>${L('الطول سم', 'Height cm')}<input type="number" id="bh" value="${p.bh || 175}"></label><label>${L('الوزن كجم', 'Weight kg')}<input type="number" id="bw" value="${p.bw || 80}"></label></div>
        <div class="seg sm"><label><input type="radio" name="bs" value="m" checked><span>${L('راجل', 'Male')}</span></label><label><input type="radio" name="bs" value="f"><span>${L('ست', 'Female')}</span></label></div><div id="bmo"></div></div>
      <div class="card calc"><div class="ch"><h2>${icon('activity', 18)} ${L('نسبة الدهون (طريقة البحرية الأمريكية)', 'Body fat (US Navy)')}</h2></div>
        <div class="grid g2"><label>${L('الوسط سم', 'Waist cm')}<input type="number" id="fw" value="${p.fw || 88}"></label><label>${L('الرقبة سم', 'Neck cm')}<input type="number" id="fn" value="${p.fn || 38}"></label></div><label data-hip hidden>${L('الحوض سم', 'Hip cm')}<input type="number" id="fh" value="${p.fh || 100}"></label><div id="fo"></div></div>
      <div class="card calc"><div class="ch"><h2>${icon('flame', 18)} ${L('السعرات اللي بتحرقها في التمرين', 'Calories burned training')}</h2></div>
        <div class="grid g2"><label>${L('الوزن كجم', 'Weight kg')}<input type="number" id="kw" value="${p.kw || 80}"></label><label>${L('الدقايق', 'Minutes')}<input type="number" id="km" value="${p.km || 45}"></label></div>
        <select id="kt">${[[5, L('أوزان عادي', 'Weights, moderate')], [6, L('أوزان بسرعة', 'Weights, intense')], [8, L('هيت / دائري', 'HIIT / circuit')], [9.8, L('جري 10 كم/س', 'Running 10 km/h')], [7, L('دراجة', 'Cycling')], [3.5, L('مشي', 'Walking')]].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select><div id="ko"></div></div>
    </div>`);
  const v = (id) => Number($('#' + id).value) || 0, out = (id, html) => { $('#' + id).innerHTML = html; };
  const big = (val, unit, sub) => `<div class="calc-o"><b class="num">${val}</b><em>${unit}</em>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const draw = () => {
    const w = v('rw'), r = Math.max(1, Math.min(20, v('rr'))), rm = r === 1 ? w : w * (1 + r / 30);
    out('rmo', big(Math.round(rm * 2) / 2, L('كجم', 'kg'), L('تقدير معادلة Epley', 'Epley estimate')) + `<div class="pct">${[95, 90, 85, 80, 75, 70].map((p2) => `<span><small>${p2}%</small><b class="num">${Math.round((rm * p2) / 100 * 2) / 2}</b></span>`).join('')}</div>`);
    const h = v('bh') / 100, bw = v('bw'), bmi = bw / (h * h), sex = $('[name=bs]:checked').value, ideal = (sex === 'm' ? 50 : 45.5) + 0.9 * (v('bh') - 152);
    const cat = bmi < 18.5 ? L('نحافة', 'Underweight') : bmi < 25 ? L('طبيعي', 'Normal') : bmi < 30 ? L('وزن زايد', 'Overweight') : L('سمنة', 'Obese');
    out('bmo', big(bmi.toFixed(1), 'BMI', cat) + `<p class="small muted">${L('الوزن المثالي التقريبي', 'Approx. ideal weight')}: <b class="num">${Math.round(ideal - 4)}–${Math.round(ideal + 4)}</b> ${L('كجم', 'kg')}</p>`);
    $('[data-hip]').hidden = sex !== 'f';
    const H = v('bh'), W = v('fw'), N = v('fn'), P = v('fh');
    const bf = sex === 'm' ? 495 / (1.0324 - 0.19077 * Math.log10(W - N) + 0.15456 * Math.log10(H)) - 450 : 495 / (1.29579 - 0.35004 * Math.log10(W + P - N) + 0.221 * Math.log10(H)) - 450;
    out('fo', isFinite(bf) && bf > 2 && bf < 70 ? big(bf.toFixed(1), '%', L(`كتلة دهون ≈ ${(bw * bf / 100).toFixed(1)} كجم`, `Fat mass ≈ ${(bw * bf / 100).toFixed(1)} kg`)) : `<p class="muted small">${L('راجع المقاسات', 'Check the measurements')}</p>`);
    out('ko', big(Math.round(Number($('#kt').value) * v('kw') * (v('km') / 60)), L('سعر', 'kcal'), L('تقريبي حسب شدة التمرين', 'Approximate by intensity')));
  };
  $$('.calc input, .calc select').forEach((x) => { x.oninput = draw; x.onchange = draw; });
  draw();
}

/* ---------- تقدم القوة في كل تمرين ---------- */
function lineChart(pts, key, unit) {
  if (pts.length < 2) return `<p class="muted small">${L('محتاج جلستين على الأقل عشان الرسم يظهر', 'Needs at least two sessions')}</p>`;
  const W = 640, H = 220, pad = 34, vals = pts.map((p) => p[key]), mn = Math.min(...vals) * 0.95, mx = Math.max(...vals) * 1.03 || 1;
  const x = (i) => pad + (i * (W - pad * 2)) / (pts.length - 1), y = (v) => H - pad - ((v - mn) / (mx - mn || 1)) * (H - pad * 2);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  return `<svg class="lchart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs><linearGradient id="lg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".35"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    <path d="${d} L${x(pts.length - 1)},${H - pad} L${pad},${H - pad} Z" fill="url(#lg)"/><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linejoin="round"/>
    ${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p[key])}" r="4" fill="var(--accent)"/>`).join('')}
    <text x="${pad}" y="${H - 8}" class="lc-t">${+pts[0].day.slice(8)}/${+pts[0].day.slice(5, 7)}</text><text x="${W - pad}" y="${H - 8}" text-anchor="end" class="lc-t">${+pts.at(-1).day.slice(8)}/${+pts.at(-1).day.slice(5, 7)}</text>
    <text x="${W - pad}" y="${Math.max(18, y(vals.at(-1)) - 12)}" text-anchor="end" class="lc-v" style="direction:ltr;unicode-bidi:plaintext">${vals.at(-1)} ${unit}</text></svg>`;
}
async function strengthPage(name) {
  const base = state.me.role === 'member' ? '/member/strength' : null;
  let d = await api(base + (name ? '?name=' + encodeURIComponent(name) : ''));
  if (!name && d.exercises.length) { name = d.exercises[0].exercise; d = await api(base + '?name=' + encodeURIComponent(name)); }
  const pts = d.points, first2 = pts[0], last = pts.at(-1), gain = first2 && last ? Math.round((last.e1rm - first2.e1rm) * 10) / 10 : 0, x = exInfo(name || '');
  shell('strength', `${head(L('تقدم القوة', 'Strength progress'), L('شوف أرقامك بتطلع إزاي في كل تمرين', 'See your numbers climb in every exercise'))}
    ${d.exercises.length ? `<div class="chips">${d.exercises.map((e) => `<button class="chip ${e.exercise === name ? 'on' : ''}" data-sx="${esc(e.exercise)}">${esc(tr(e.exercise))}</button>`).join('')}</div>
    <div class="card"><div class="st-head">${x?.anim ? moveSvg(x.anim, 64) : '<span></span>'}<div><h2>${esc(tr(name))}</h2><small class="muted">${L('أقصى وزن متوقع لعدة واحدة', 'Estimated one-rep max')}</small></div><div class="calc-o"><b class="num">${last?.e1rm ?? '—'}</b><em>${L('كجم', 'kg')}</em>${gain ? `<small class="${gain > 0 ? 'ok' : 'bad'}">${gain > 0 ? '+' : ''}${gain} ${L('من أول جلسة', 'since first')}</small>` : ''}</div></div>
      ${lineChart(pts, 'e1rm', L('كجم', 'kg'))}</div>
    <div class="mini"><div class="card"><span class="stat-ic">${icon('trophy', 17)}</span><b class="num">${Math.max(0, ...pts.map((p) => p.weight))}</b><small>${L('أتقل وزن', 'Heaviest')}</small></div><div class="card"><span class="stat-ic">${icon('layers', 17)}</span><b class="num">${pts.length}</b><small>${L('جلسات', 'Sessions')}</small></div><div class="card"><span class="stat-ic">${icon('activity', 17)}</span><b class="num">${n(last?.volume || 0)}</b><small>${L('حجم آخر جلسة', 'Last volume')}</small></div></div>`
    : `<div class="card">${empty('chart-spline', L('سجّل جلسة تمرين بالأوزان وهتلاقي رسم تقدمك هنا', 'Log a weighted session to see your progress here'))}</div>`}
    <a class="card quick-cta" href="#/calc">${icon('calculator', 22)}<span><b>${L('حاسبة أقصى وزن', '1RM calculator')}</b><small>${L('واعرف أوزان النسب المئوية', 'Plus percentage weights')}</small></span>${icon('chevron-left', 18)}</a>`);
  on('[data-sx]', (b) => strengthPage(b.dataset.sx));
}

/* ---------- وصفات صحية بالماكروز ---------- */
const RECIPES = [
  { k: 'oats_pb', ar: 'شوفان بزبدة الفول السوداني والموز', en: 'PB banana oats', meal: 'breakfast', min: 5, img: 'food2', items: [['oats', 60], ['milk_low', 200], ['banana', 100], ['pb', 15]], stepsAr: ['اطبخ الشوفان مع اللبن 3 دقايق', 'قطّع الموز فوقه', 'حط معلقة زبدة فول سوداني'], stepsEn: ['Cook oats in milk for 3 minutes', 'Slice banana on top', 'Add a spoon of peanut butter'] },
  { k: 'egg_wrap', ar: 'راب بيض وجبنة قريش', en: 'Egg & cottage wrap', meal: 'breakfast', min: 8, img: 'food', items: [['egg', 100], ['egg_white', 66], ['cottage', 50], ['tortilla', 60], ['tomato', 60]], stepsAr: ['اخفق البيض والبياض واعمله أومليت', 'افرد القريش على التورتيلا', 'حط الأومليت والطماطم ولفّها'], stepsEn: ['Whisk eggs and whites, cook an omelette', 'Spread cottage cheese on the tortilla', 'Add omelette and tomato, roll'] },
  { k: 'protein_pancake', ar: 'بان كيك بروتين', en: 'Protein pancakes', meal: 'breakfast', min: 12, img: 'food2', items: [['oats', 40], ['egg', 100], ['whey', 30], ['banana', 60], ['honey', 10]], stepsAr: ['اطحن الشوفان', 'اخلط مع البيض والواي والموز', 'سوّي على طاسة مدهونة خفيف', 'زوّد عسل'], stepsEn: ['Blend the oats', 'Mix with eggs, whey and banana', 'Cook on a lightly oiled pan', 'Drizzle honey'] },
  { k: 'foul_egg', ar: 'فول وبيض مسلوق وعيش بلدي', en: 'Foul, boiled eggs & baladi bread', meal: 'breakfast', min: 5, img: 'food', items: [['foul', 150], ['egg', 100], ['bread_baladi', 45], ['cucumber', 80]], stepsAr: ['سخّن الفول بالكمون والليمون', 'سلق بيضتين', 'نص رغيف بلدي وخيار'], stepsEn: ['Heat foul with cumin and lemon', 'Boil two eggs', 'Half baladi bread and cucumber'] },
  { k: 'chk_rice', ar: 'صدور فراخ مشوية ورز بسمتي', en: 'Grilled chicken & basmati', meal: 'lunch', min: 25, img: 'food', items: [['chk_breast', 180], ['rice_basmati', 180], ['salad_green', 150], ['olive_oil', 10]], stepsAr: ['تبّل الفراخ بالليمون والثوم والبابريكا', 'اشويها 6 دقايق كل ناحية', 'رز بسمتي وسلطة بمعلقة زيت زيتون'], stepsEn: ['Season chicken with lemon, garlic, paprika', 'Grill 6 minutes each side', 'Basmati rice and salad with olive oil'] },
  { k: 'kabsa_light', ar: 'كبسة دجاج خفيفة', en: 'Light chicken kabsa', meal: 'lunch', min: 40, img: 'food', items: [['chk_breast', 170], ['rice_basmati', 170], ['tomato', 80], ['onion', 40], ['olive_oil', 8]], stepsAr: ['حمّر البصل بمعلقة زيت', 'ضيف الطماطم وبهارات الكبسة', 'ضيف الفراخ والرز والمية', 'سيبها على نار هادية 25 دقيقة'], stepsEn: ['Sauté onion in a spoon of oil', 'Add tomato and kabsa spices', 'Add chicken, rice and water', 'Simmer 25 minutes'] },
  { k: 'beef_potato', ar: 'لحم مفروم قليل الدهن وبطاطا', en: 'Lean mince & sweet potato', meal: 'lunch', min: 30, img: 'food', items: [['beef_mince_lean', 160], ['sweet_potato', 250], ['broccoli', 120]], stepsAr: ['اشوي البطاطا في الفرن 25 دقيقة', 'شوّح المفروم بالبصل والبهارات', 'بروكلي على البخار'], stepsEn: ['Bake sweet potato 25 minutes', 'Brown the mince with onion and spices', 'Steam broccoli'] },
  { k: 'salmon', ar: 'سلمون وكينوا', en: 'Salmon & quinoa', meal: 'lunch', min: 20, img: 'food2', items: [['salmon', 150], ['quinoa', 150], ['spinach', 80], ['lemon', 20]], stepsAr: ['اشوي السلمون في الفرن 12 دقيقة', 'كينوا مسلوقة', 'سبانخ وليمون'], stepsEn: ['Bake salmon 12 minutes', 'Boiled quinoa', 'Spinach and lemon'] },
  { k: 'koshari_fit', ar: 'كشري صحي', en: 'Healthy koshari', meal: 'lunch', min: 35, img: 'food', items: [['lentils', 120], ['rice_brown', 100], ['pasta_whole', 80], ['tomato_sauce', 60], ['chickpeas', 40]], stepsAr: ['عدس بجبة مسلوق', 'رز بني ومكرونة قمح كامل', 'صلصة طماطم بالخل والثوم من غير تقلية'], stepsEn: ['Boil brown lentils', 'Brown rice and wholewheat pasta', 'Tomato-vinegar-garlic sauce, no fried onions'] },
  { k: 'tuna_salad', ar: 'سلطة تونة بالذرة', en: 'Tuna corn salad', meal: 'dinner', min: 5, img: 'food2', items: [['tuna_water', 120], ['corn', 60], ['lettuce', 80], ['cucumber', 80], ['bread_brown', 40]], stepsAr: ['صفّي التونة', 'اخلطها مع الذرة والخس والخيار', 'ليمون وفلفل، ونص رغيف بني'], stepsEn: ['Drain the tuna', 'Mix with corn, lettuce, cucumber', 'Lemon, pepper and half brown bread'] },
  { k: 'cottage_bowl', ar: 'بول قريش وخضار', en: 'Cottage veggie bowl', meal: 'dinner', min: 5, img: 'food2', items: [['cottage', 200], ['tomato', 100], ['cucumber', 100], ['olives', 20], ['bread_brown', 40]], stepsAr: ['قطّع الخضار مكعبات', 'حطها على القريش', 'زيتون وزعتر'], stepsEn: ['Dice the vegetables', 'Put over cottage cheese', 'Olives and thyme'] },
  { k: 'shakshuka', ar: 'شكشوكة بالخضار', en: 'Veggie shakshuka', meal: 'dinner', min: 15, img: 'food', items: [['egg', 150], ['tomato', 150], ['pepper', 60], ['onion', 30], ['olive_oil', 5], ['bread_brown', 40]], stepsAr: ['شوّح البصل والفلفل', 'ضيف الطماطم 5 دقايق', 'اكسر البيض وغطّيه لحد ما يستوي'], stepsEn: ['Sauté onion and pepper', 'Add tomato for 5 minutes', 'Crack eggs in, cover until set'] },
  { k: 'chk_wrap', ar: 'راب شيش طاووق', en: 'Shish tawook wrap', meal: 'dinner', min: 20, img: 'food', items: [['shish_tawook', 150], ['tortilla', 60], ['lettuce', 50], ['garlic_sauce', 15]], stepsAr: ['اشوي قطع الطاووق', 'خس وصوص ثوم خفيف', 'لفّها في التورتيلا'], stepsEn: ['Grill the tawook pieces', 'Lettuce and light garlic sauce', 'Wrap in the tortilla'] },
  { k: 'greek_bowl', ar: 'زبادي يوناني بالتوت والجرانولا', en: 'Greek yogurt berry bowl', meal: 'snack', min: 3, img: 'food2', items: [['greek', 170], ['blueberry', 80], ['granola', 30], ['honey', 10]], stepsAr: ['زبادي يوناني في بول', 'توت وجرانولا', 'شوية عسل'], stepsEn: ['Greek yogurt in a bowl', 'Berries and granola', 'A little honey'] },
  { k: 'shake', ar: 'شيك بعد التمرين', en: 'Post-workout shake', meal: 'snack', min: 2, img: 'food2', items: [['whey', 30], ['milk_low', 250], ['banana', 100], ['oats', 30]], stepsAr: ['كل حاجة في الخلاط', 'دقيقة واحدة', 'اشربه خلال ساعة من التمرين'], stepsEn: ['Everything in the blender', 'One minute', 'Drink within an hour of training'] },
  { k: 'dates_nuts', ar: 'تمر ولوز قبل التمرين', en: 'Pre-workout dates & almonds', meal: 'snack', min: 1, img: 'food', items: [['dates', 48], ['almonds', 15], ['laban', 200]], stepsAr: ['6 تمرات تقريباً', 'حفنة لوز', 'كوباية لبن'], stepsEn: ['About 6 dates', 'A handful of almonds', 'A glass of laban'] },
];
const recipeTotals = (r) => r.items.reduce((a, [id, g]) => { const f = FOOD[id]; if (f) { a.kcal += (f.kcal * g) / 100; a.p += (f.p * g) / 100; a.c += (f.c * g) / 100; a.f += (f.f * g) / 100; } return a; }, { kcal: 0, p: 0, c: 0, f: 0 });
let recMeal = 'all';
function recipesPage(key) {
  const list = RECIPES.filter((r) => recMeal === 'all' || r.meal === recMeal || (recMeal === 'hp' && recipeTotals(r).p >= 35));
  shell('recipes', `${head(L('وصفات صحية', 'Healthy recipes'), L('أكل حلو بماكروز محسوبة، وتسجّله في يومك بضغطة', 'Tasty food with counted macros, logged in one tap'))}
    <div class="chips">${[['all', L('الكل', 'All')], ['breakfast', mealName('breakfast')], ['lunch', mealName('lunch')], ['dinner', mealName('dinner')], ['snack', mealName('snack')], ['hp', L('بروتين عالي', 'High protein')]].map(([k, l]) => `<button class="chip ${recMeal === k ? 'on' : ''}" data-rm="${k}">${l}</button>`).join('')}</div>
    <div class="recs">${list.map((r) => { const t = recipeTotals(r); return `<a class="rec" href="#/recipes/${r.k}"><span class="rec-ph" style="${ph(r.img)}"><span class="tag">${icon('clock', 12)} <span class="num">${r.min}</span> ${L('د', 'min')}</span></span><div><b>${esc(L(r.ar, r.en))}</b>
      <div class="rec-m"><span><b class="num">${Math.round(t.kcal)}</b> ${L('سعر', 'kcal')}</span><span><b class="num">${Math.round(t.p)}</b>${L('ج بروتين', 'g P')}</span><span><b class="num">${Math.round(t.c)}</b>${L('ج كارب', 'g C')}</span></div></div></a>`; }).join('')}</div>`);
  on('[data-rm]', (b) => { recMeal = b.dataset.rm; recipesPage(); });
  if (key) recipeSheet(RECIPES.find((r) => r.k === key));
}
function recipeSheet(r) {
  if (!r) { location.hash = '#/recipes'; return; }
  const t = recipeTotals(r);
  onModalClose = () => { if (location.hash.startsWith('#/recipes/')) history.replaceState(null, '', '#/recipes'); };
  const el = sheet(`<div class="prog-hero" style="${ph(r.img)}"><button class="ibtn" data-x>${icon('x', 18)}</button><div><span class="tag">${mealName(r.meal)} · <span class="num">${r.min}</span> ${L('دقيقة', 'min')}</span><h2>${esc(L(r.ar, r.en))}</h2></div></div>
    <div class="rec-macros">${[[Math.round(t.kcal), L('سعر', 'kcal')], [Math.round(t.p), L('بروتين', 'Protein')], [Math.round(t.c), L('كارب', 'Carbs')], [Math.round(t.f), L('دهون', 'Fat')]].map(([v, l]) => `<div><b class="num">${v}</b><small>${l}</small></div>`).join('')}</div>
    <h3>${L('المكونات', 'Ingredients')}</h3><div class="list">${r.items.map(([id, g]) => `<div><span>${esc(L(FOOD[id]?.ar, FOOD[id]?.en))}</span><span>${qty(id, g)}</span></div>`).join('')}</div>
    <h3>${L('الطريقة', 'Method')}</h3><ol class="steps">${(lang === 'en' ? r.stepsEn : r.stepsAr).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    ${state.me.role === 'member' ? `<div class="actions sticky"><button class="btn big" id="rlog">${icon('plus', 18)} ${L('سجّلها في', 'Log to')} ${mealName(r.meal)}</button></div>` : ''}`);
  el.classList.add('wide');
  const b = $('#rlog', el); if (b) b.onclick = async () => { try { await api('/member/food/bulk', 'POST', { meal: r.meal, items: r.items.map(([food_id, grams]) => ({ food_id, grams })), source: 'recipe' }); native.ok(); toast(L('اتسجلت في يومك', 'Logged to your day')); closeModal(); } catch (e) { toast(e.message); } };
}

/* ---------- صور قبل وبعد بسلايدر ---------- */
async function photosPage() {
  const ps = await api('/member/photos');
  const a = ps[0], b = ps.at(-1);
  shell('photos', `${head(L('قبل وبعد', 'Before & after'), L('اسحب الخط في النص وشوف الفرق', 'Drag the line to see the change'), `<button class="btn" id="addph">${icon('camera', 17)} ${L('صورة جديدة', 'New photo')}</button>`)}
    ${ps.length >= 2 ? `<div class="card"><div class="cmp-sel"><label>${L('قبل', 'Before')}<select id="pa">${ps.map((p) => `<option value="${p.id}" ${p.id === a.id ? 'selected' : ''}>${p.day}</option>`).join('')}</select></label><label>${L('بعد', 'After')}<select id="pb">${ps.map((p) => `<option value="${p.id}" ${p.id === b.id ? 'selected' : ''}>${p.day}</option>`).join('')}</select></label></div>
      <div class="ba" id="ba"><img id="ia" src="/api/progress-photo/${a.id}" alt=""><div class="ba-top" id="bt"><img id="ib" src="/api/progress-photo/${b.id}" alt=""></div><div class="ba-line" id="bl"><span>${icon('chevrons-left-right', 18)}</span></div><span class="ba-l">${L('قبل', 'Before')}</span><span class="ba-r">${L('بعد', 'After')}</span></div></div>` : `<div class="card">${empty('image', L('صوّر نفسك كل أسبوعين بنفس الوقفة والإضاءة، ولما يبقى عندك صورتين هتلاقي المقارنة هنا', 'Take a photo every two weeks in the same pose and light. With two photos you get the comparison here'))}</div>`}
    ${ps.length ? `<div class="ph-strip">${ps.map((p) => `<figure><img src="/api/progress-photo/${p.id}" alt="" loading="lazy"><figcaption class="num">${p.day}</figcaption></figure>`).join('')}</div>` : ''}`);
  on('#addph', () => { const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' }); i.onchange = async () => { if (!i.files[0]) return; await act(async () => api(`/members/${state.me.id}/photos`, 'POST', { photo: await resizePhoto(i.files[0], 1080) }), 'اتحفظت الصورة'); }; i.click(); });
  const ba = $('#ba'); if (!ba) return;
  const set = (x) => { const r = ba.getBoundingClientRect(); let p = (x - r.left) / r.width; p = Math.max(0.02, Math.min(0.98, p)); $('#bt').style.clipPath = `inset(0 0 0 ${p * 100}%)`; $('#bl').style.left = p * 100 + '%'; };
  set(ba.getBoundingClientRect().left + ba.getBoundingClientRect().width / 2);
  let drag = false;
  ba.onpointerdown = (e) => { drag = true; ba.setPointerCapture(e.pointerId); set(e.clientX); };
  ba.onpointermove = (e) => drag && set(e.clientX);
  ba.onpointerup = () => { drag = false; };
  $('#pa').onchange = () => { $('#ia').src = '/api/progress-photo/' + $('#pa').value; };
  $('#pb').onchange = () => { $('#ib').src = '/api/progress-photo/' + $('#pb').value; };
}

/* ---------- زحمة الصالة ---------- */
const CROWD = { low: ['هادية', 'Quiet', 'ok'], mid: ['متوسطة', 'Moderate', 'warn'], high: ['زحمة', 'Busy', 'bad'] };
const hh = (h) => L(`${h % 12 || 12}${h < 12 ? 'ص' : 'م'}`, `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`);
async function crowdCard(compact) {
  const d = await api('/crowd');
  return `<a class="card crowd ${d.level}" href="#/crowd"><div class="cr-h"><span class="cr-dot"></span><div><small>${L('الصالة دلوقتي', 'The gym now')}</small><b>${L(CROWD[d.level][0], CROWD[d.level][1])}</b></div><span class="tag ${CROWD[d.level][2]}">${icon('users', 13)} <span class="num">${d.now}</span></span></div>
    <div class="cr-bars">${d.hours.map((h) => `<i class="${h.h === d.hour ? 'now' : ''}" style="height:${8 + (h.avg / d.peak) * 52}px" title="${h.h}"></i>`).join('')}</div>
    ${compact ? '' : `<div class="cr-ax"><span>${hh(6)}</span><span>${hh(12)}</span><span>${hh(18)}</span><span>${hh(23)}</span></div>`}
    ${d.best.length ? `<small class="muted">${icon('sparkles', 13)} ${L('أهدى وقت النهارده', 'Quietest later today')}: ${d.best.map(hh).join(L('، ', ', '))}</small>` : ''}</a>`;
}
async function crowdPage() {
  shell('crowd', `${head(L('زحمة الصالة', 'Gym crowd'), L('محسوبة من الحضور الفعلي في نفس اليوم آخر 4 أسابيع', 'Based on real check-ins on this weekday over the last 4 weeks'))}${await crowdCard(false)}`);
}

/* ---------- نوع النظام الغذائي ---------- */
const DSTYLE = { balanced: ['متوازن', 'Balanced', 'salad', 'أكل عادي متقسم صح', 'Regular food, well split'], high_protein: ['بروتين عالي', 'High protein', 'beef', 'للي بيبني عضل', 'For building muscle'], low_carb: ['كارب قليل', 'Low carb', 'leaf', 'نشويات أقل ودهون صحية أكتر', 'Fewer carbs, more healthy fats'], vegetarian: ['نباتي', 'Vegetarian', 'apple', 'من غير لحوم ولا فراخ ولا سمك', 'No meat, chicken or fish'], ramadan: ['رمضان', 'Ramadan', 'moon', 'فطار وسحور وسناك بعد التراويح', 'Iftar, suhoor and a post-taraweeh snack'] };
function dietStyleSheet(cur = 'balanced') {
  const el = sheet(`<h2>${icon('utensils', 20)} ${L('نوع نظامك', 'Your diet style')}</h2><p class="muted">${L('هنعمل نظامك من جديد على النوع اللي تختاره، بنفس سعراتك', "We'll rebuild your plan in this style with the same calories")}</p>
    <div class="dstyles">${Object.entries(DSTYLE).map(([k, s]) => `<label><input type="radio" name="ds" value="${k}" ${k === cur ? 'checked' : ''}><span>${icon(s[2], 22)}<b>${L(s[0], s[1])}</b><small>${L(s[3], s[4])}</small></span></label>`).join('')}</div>
    <div class="actions"><button class="btn" id="dsok">${L('اعمل النظام', 'Build plan')}</button><button class="btn line" data-x>${L('إلغاء', 'Cancel')}</button></div>`);
  $('#dsok', el).onclick = () => act(() => api('/member/diet-style', 'PUT', { style: $('[name=ds]:checked', el).value }), L('نظامك الجديد جاهز', 'Your new plan is ready'));
}

/* ---------- تخصيص الرئيسية: اهتماماتك والأقسام اللي تظهر ---------- */
const HOME_SECTIONS = { today: ['يومي (السعرات والمية)', 'My day (calories & water)'], habits: ['العادات والمكملات', 'Habits & supplements'], crowd: ['زحمة الصالة', 'Gym crowd'], program: ['البرامج الجاهزة', 'Ready programs'], offers: ['العروض', 'Offers'], classes: ['الحصص القريبة', 'Upcoming classes'], music: ['الموسيقى', 'Music'], invite: ['هات صاحبك', 'Bring a friend'] };
const GOALS_I = { lose: ['أخس', 'Lose weight', 'flame'], muscle: ['أبني عضل', 'Build muscle', 'dumbbell'], fit: ['لياقة', 'Fitness', 'activity'], strength: ['قوة', 'Strength', 'trophy'], health: ['صحة', 'Health', 'heart'], home: ['أتمرن في البيت', 'Train at home', 'house'] };
function homeCustomize(prefs) {
  const p = prefs.home || { hide: [], goals: [] };
  const el = sheet(`<h2>${icon('layout-grid', 20)} ${L('خصّص الرئيسية', 'Customise home')}</h2>
    <div class="small muted">${L('هدفك إيه؟ (اختار أكتر من واحد)', 'Your goals (pick any)')}</div><div class="hb-pick">${Object.entries(GOALS_I).map(([k, g]) => `<label><input type="checkbox" name="g" value="${k}" ${p.goals.includes(k) ? 'checked' : ''}><span>${icon(g[2], 16)} ${L(g[0], g[1])}</span></label>`).join('')}</div>
    <div class="small muted">${L('الأقسام اللي تظهرلك', 'Sections to show')}</div><div class="list rem">${Object.entries(HOME_SECTIONS).map(([k, s]) => `<label class="row"><b>${L(s[0], s[1])}</b><input type="checkbox" class="sw" name="s" value="${k}" ${p.hide.includes(k) ? '' : 'checked'}></label>`).join('')}</div>
    <div class="actions"><button class="btn" id="hcs">${L('حفظ', 'Save')}</button><button class="btn line" data-x>${L('إلغاء', 'Cancel')}</button></div>`);
  $('#hcs', el).onclick = () => act(() => api('/me/prefs', 'PUT', { home: { goals: $$('[name=g]:checked', el).map((x) => x.value), hide: $$('[name=s]', el).filter((x) => !x.checked).map((x) => x.value) } }), 'اتحفظ');
}
/* أقسام إضافية في رئيسية المتدرب حسب اختياره */
async function memberHomeExtras() {
  const [prefs, prog, hab] = await Promise.all([api('/me/prefs'), api('/programs'), api('/member/habits')]);
  const hide = new Set(prefs.home?.hide || []), goals = prefs.home?.goals || [], out = [];
  if (!hide.has('habits') && hab.keys.length) {
    const mine = hab.all.filter((h) => hab.keys.includes(h.key)).slice(0, 4);
    out.push(`<div class="card"><div class="ch"><h2>${icon('sparkles', 18)} ${L('عاداتك النهارده', 'Your habits today')}</h2><a href="#/habits">${L('الكل', 'All')}</a></div><div class="list habits">${mine.map((h) => habitRow(h, hab.values[h.key], hab.week, hab.day)).join('')}</div></div>`);
  }
  if (!hide.has('crowd')) out.push(await crowdCard(true).catch(() => ''));
  if (!hide.has('program') && !prog.current) {
    const pick = PROGRAMS.filter((p) => (goals.includes('home') ? p.place === 'home' : true) && (goals.includes('lose') ? p.goal === 'lose' || p.goal === 'all' : goals.includes('muscle') || goals.includes('strength') ? p.goal === 'gain' : true)).slice(0, 4);
    out.push(`<div class="ch" style="margin-bottom:-4px"><h2>${L('برامج جاهزة ليك', 'Programs for you')}</h2><a href="#/programs">${L('الكل', 'All')}</a></div><div class="rail">${pick.map((p) => `<a class="rc" href="#/programs/${p.key}" style="${ph(p.img)}"><span class="tag">${L(LEVEL[p.level][0], LEVEL[p.level][1])}</span><b>${L(p.ar, p.en)}</b><small><span class="num">${p.days.length}</span> ${L('أيام في الأسبوع', 'days a week')}</small></a>`).join('')}</div>`);
  }
  if (!hide.has('offers')) { const of = await api('/offers').catch(() => []); if (of.length) out.push(`<a class="promo" href="#/offers" style="${ph(of[0].photo || 'gym')}"><span class="kick">${icon('badge-percent', 15)} ${L('عرض', 'Offer')}</span><b>${esc(of[0].title)}</b>${icon('chevron-left', 20)}</a>`); }
  if (!hide.has('music')) out.push(`<button class="card quick-cta" data-music>${icon('headphones', 22)}<span><b>${L('شغّل موسيقى التمرين', 'Play workout music')}</b><small>${L('إيقاع حماسي أو قايمة الصالة', 'A hype beat or the gym playlist')}</small></span>${icon('chevron-left', 18)}</button>`);
  out.push(`<button class="link hc-link" id="hcust">${icon('layout-grid', 15)} ${L('خصّص الرئيسية', 'Customise home')}</button>`);
  return { html: out.join(''), prefs, wire: (root) => { wireHabits(hab, () => route()); const b = $('#hcust', root); if (b) b.onclick = () => homeCustomize(prefs); } };
}
