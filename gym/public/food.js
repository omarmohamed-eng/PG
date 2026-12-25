/* الأكل: حاسبة السعرات، يوميات الأكل بعلامات صح، النظام الغذائي الجاهز وتبديل الأصناف، المية، والوجبات المفضلة */
const FOOD = Object.fromEntries(FOODS.map((f) => [f.id, f]));
const MEAL_N = { breakfast: ['الفطار', 'Breakfast', 'sunrise'], lunch: ['الغدا', 'Lunch', 'utensils'], dinner: ['العشا', 'Dinner', 'soup'], snack: ['سناك', 'Snack', 'apple'] };
const MEAL_KEYS = Object.keys(MEAL_N);
let dietStyleNow = 'balanced';
const RAMADAN_N = { breakfast: ['الفطار (المغرب)', 'Iftar'], lunch: ['بعد التراويح', 'After taraweeh'], dinner: ['السحور', 'Suhoor'], snack: ['سناك', 'Snack'] };
const mealName = (m) => (dietStyleNow === 'ramadan' && state.me?.role === 'member' ? L(RAMADAN_N[m][0], RAMADAN_N[m][1]) : L(MEAL_N[m][0], MEAL_N[m][1]));
const foodName = (id) => { const f = FOOD[id]; return f ? L(f.ar, f.en) : id; };
const ACT = [['low', 'قاعد معظم اليوم', 'Mostly sitting'], ['light', 'نشاط خفيف (1-3 تمرين في الأسبوع)', 'Light (1-3 workouts a week)'], ['mid', 'متوسط (3-5 تمرين)', 'Moderate (3-5 workouts)'], ['high', 'عالي (6-7 تمرين)', 'High (6-7 workouts)'], ['athlete', 'رياضي محترف أو شغل بدني', 'Athlete or physical job']];
const GOAL = [['lose', 'تخسيس', 'Lose fat'], ['keep', 'ثبات الوزن', 'Maintain'], ['gain', 'تضخيم وبناء عضل', 'Build muscle']];
const r0 = (v) => Math.round(v || 0);
const mac = (id, g) => { const f = FOOD[id], k = g / 100; return f ? { kcal: f.kcal * k, p: f.p * k, c: f.c * k, f: f.f * k } : { kcal: 0, p: 0, c: 0, f: 0 }; };
const sumMac = (items) => items.reduce((a, i) => { const m = mac(i.food_id, i.grams); a.kcal += m.kcal; a.p += m.p; a.c += m.c; a.f += m.f; return a; }, { kcal: 0, p: 0, c: 0, f: 0 });
// الكمية بالوحدة لو قريبة من رقم صحيح، وإلا بالجرام
function qty(id, g) {
  const f = FOOD[id]; if (!f) return `<span class="num">${r0(g)}</span> ${L('جم', 'g')}`;
  const u = g / f.uG, nice = Math.abs(u * 2 - Math.round(u * 2)) < 0.08 && u >= 0.5 && u <= 12;
  return nice ? `<span class="num">${Math.round(u * 2) / 2}</span> ${esc(L(f.uAr, f.uEn))} <small class="muted">(<span class="num">${r0(g)}</span> ${L('جم', 'g')})</small>` : `<span class="num">${r0(g)}</span> ${L('جم', 'g')}`;
}
// نفس معادلة السيرفر، للمعاينة وانت بتكتب
function calcTargets({ sex, age, height, weight, activity, goal }) {
  const F = { low: 1.2, light: 1.375, mid: 1.55, high: 1.725, athlete: 1.9 };
  const bmr = 10 * weight + 6.25 * height - 5 * age + (sex === 'f' ? -161 : 5), tdee = bmr * (F[activity] || 1.375);
  const kcal = Math.round((goal === 'lose' ? tdee * 0.8 : goal === 'gain' ? tdee * 1.1 : tdee) / 10) * 10;
  const protein = Math.round(weight * (goal === 'lose' ? 2 : goal === 'gain' ? 1.8 : 1.6)), fat = Math.round((kcal * 0.27) / 9);
  return { kcal, protein, fat, carbs: Math.max(60, Math.round((kcal - protein * 4 - fat * 9) / 4)), tdee: Math.round(tdee) };
}
function bigRing(eaten, target, size = 168) {
  const sw = size > 140 ? 14 : 11, r = (size - sw) / 2, c = 2 * Math.PI * r, p = target ? Math.min(1, eaten / target) : 0, over = target && eaten > target * 1.05;
  const left = target - eaten;
  return `<div class="kring" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--ring-bg)" stroke-width="${sw}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${over ? 'var(--warn)' : 'var(--accent)'}" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${c * p} ${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>
    <div><b class="num">${n(Math.abs(left))}</b><small>${left >= 0 ? L('سعر فاضل', 'kcal left') : L('سعر زيادة', 'kcal over')}</small><em class="num">${n(eaten)} / ${n(target)}</em></div></div>`;
}
const macroBar = (label, have, need, cls) => `<div class="mbar ${cls}"><div class="row"><small>${label}</small><small><b class="num">${r0(have)}</b> / <span class="num">${r0(need)}</span> ${L('جم', 'g')}</small></div><i><span style="width:${need ? Math.min(100, (have / need) * 100) : 0}%"></span></i></div>`;
const waterRow = (cups, goal) => `<div class="water">${Array.from({ length: Math.max(goal, cups) }, (_, i) => `<button data-cup="${i < cups ? -1 : 1}" class="${i < cups ? 'on' : ''}" title="${L('كوباية 250 مل', '250 ml glass')}">${icon('droplet', 20)}</button>`).join('')}</div>`;

/* ---------- بيانات الجسم ---------- */
function profileForm(pre, save, staff) {
  const p = pre || {};
  const fields = [
    { html: `<div class="seg"><label><input type="radio" name="sex" value="m" ${p.sex !== 'f' ? 'checked' : ''}><span>${icon('mars', 16)} ${L('ذكر', 'Male')}</span></label><label><input type="radio" name="sex" value="f" ${p.sex === 'f' ? 'checked' : ''}><span>${icon('venus', 16)} ${L('أنثى', 'Female')}</span></label></div>` },
    { html: `<div class="grid g3 tight"><label>${L('السن', 'Age')}<input name="age" type="number" inputmode="numeric" required value="${esc(p.age ?? '')}"></label><label>${L('الطول (سم)', 'Height (cm)')}<input name="height" type="number" inputmode="decimal" required value="${esc(p.height ?? '')}"></label><label>${L('الوزن (كجم)', 'Weight (kg)')}<input name="weight" type="number" step="0.1" inputmode="decimal" required value="${esc(p.weight ?? '')}"></label></div>` },
    { name: 'activity', label: L('نشاطك اليومي', 'Daily activity'), type: 'select', value: p.activity || 'light', options: ACT.map(([k, a, e]) => [k, L(a, e)]) },
    { html: `<div class="small muted" style="margin-bottom:6px">${L('هدفك', 'Your goal')}</div><div class="seg goal">${GOAL.map(([k, a, e]) => `<label><input type="radio" name="goal" value="${k}" ${(p.goal || 'lose') === k ? 'checked' : ''}><span>${L(a, e)}</span></label>`).join('')}</div>` },
    ...(staff ? [{ html: `<details class="ovr"><summary>${L('تعديل الأرقام بإيدك (اختياري)', 'Set numbers manually (optional)')}</summary><div class="grid g4 tight">${[['kcal', 'سعرات', 'kcal'], ['protein', 'بروتين', 'Protein'], ['carbs', 'كارب', 'Carbs'], ['fat', 'دهون', 'Fat']].map(([k, a, e]) => `<label>${L(a, e)}<input name="${k}" type="number" placeholder="${esc(p[k] ?? '')}"></label>`).join('')}</div></details>` }] : []),
    { html: '<div class="calc-prev" id="cprev"></div>' },
  ];
  form(L('بيانات جسمك', 'Your body details'), fields, save, { ok: L('احسب واحفظ', 'Calculate & save'), setup: (f) => {
    const upd = () => {
      const d = Object.fromEntries(new FormData(f)), ok = +d.age > 11 && +d.height > 119 && +d.weight > 29;
      $('#cprev', f).innerHTML = ok ? (() => { const t = calcTargets({ ...d, age: +d.age, height: +d.height, weight: +d.weight }); return `<div><b class="num">${n(+d.kcal || t.kcal)}</b><small>${L('سعر في اليوم', 'kcal a day')}</small></div><div><b class="num">${+d.protein || t.protein}</b><small>${L('بروتين جم', 'protein g')}</small></div><div><b class="num">${+d.carbs || t.carbs}</b><small>${L('كارب جم', 'carbs g')}</small></div><div><b class="num">${+d.fat || t.fat}</b><small>${L('دهون جم', 'fat g')}</small></div>`; })() : `<small class="muted">${L('اكتب السن والطول والوزن وهنحسبلك احتياجك', 'Enter age, height and weight to see your needs')}</small>`;
      translateNode($('#cprev', f));
    };
    f.oninput = upd; upd();
  } });
}

/* ---------- البحث في الأكلات ---------- */
let foodCat = '';
function foodPicker({ meal = 'snack', recent = [], onPick, title }) {
  const el = sheet(`<div class="fp"><h2>${esc(title || L('أضف أكل', 'Add food'))}</h2>
    <div class="search" style="margin:0 0 10px">${icon('search', 18)}<input id="fq" placeholder="${L('ابحث: شوفان، فراخ، كبسة، تمر…', 'Search: oats, chicken, kabsa, dates…')}"></div>
    <div class="chips" id="fcats"><button data-c="" class="on">${L('الكل', 'All')}</button>${FOOD_CATS.map(([k, a, e]) => `<button data-c="${k}">${L(a, e)}</button>`).join('')}</div>
    <div class="fp-list" id="flist"></div><div class="fp-amt" id="famt" hidden></div>
    <div class="actions"><button class="btn line" data-x>${L('إغلاق', 'Close')}</button></div></div>`);
  foodCat = '';
  const list = $('#flist', el), amt = $('#famt', el), q = $('#fq', el);
  const norm = (s) => String(s).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  const draw = () => {
    const t = norm(q.value.trim());
    let rows = FOODS.filter((f) => (!foodCat || f.cat === foodCat) && (!t || norm(f.ar + ' ' + f.en).includes(t)));
    if (!t && !foodCat && recent.length) rows = [...recent.map((r) => FOOD[r.food_id]).filter(Boolean), ...rows.filter((f) => !recent.some((r) => r.food_id === f.id))];
    list.innerHTML = rows.slice(0, 80).map((f) => `<button class="fp-row" data-f="${f.id}"><span><b>${esc(L(f.ar, f.en))}</b><small>${L('لكل 100 جم', 'per 100 g')}: <span class="num">${f.kcal}</span> ${L('سعر', 'kcal')} · ${L('بروتين', 'P')} <span class="num">${f.p}</span> · ${L('كارب', 'C')} <span class="num">${f.c}</span> · ${L('دهون', 'F')} <span class="num">${f.f}</span></small></span>${icon('plus', 18)}</button>`).join('') || empty('search', L('مش لاقيين الصنف ده', 'No food found'));
    on('[data-f]', (b) => pick(b.dataset.f));
  };
  const pick = (id) => {
    const f = FOOD[id]; let mode = 'unit';
    list.hidden = true; $('#fcats', el).hidden = true; q.parentElement.hidden = true; amt.hidden = false;
    const paint = () => {
      const v = +($('#fv', amt)?.value || 1), g = mode === 'unit' ? v * f.uG : v, m = mac(id, g);
      $('#fout', amt).innerHTML = `<div><b class="num">${r0(m.kcal)}</b><small>${L('سعر', 'kcal')}</small></div><div><b class="num">${n(m.p, 1)}</b><small>${L('بروتين', 'protein')}</small></div><div><b class="num">${n(m.c, 1)}</b><small>${L('كارب', 'carbs')}</small></div><div><b class="num">${n(m.f, 1)}</b><small>${L('دهون', 'fat')}</small></div>`;
      translateNode($('#fout', amt));
      return g;
    };
    const body = () => {
      amt.innerHTML = `<button class="link small" id="fback">${icon('arrow-right', 14)} ${L('رجوع للبحث', 'Back to search')}</button>
        <h3>${esc(L(f.ar, f.en))}</h3><div class="seg sm"><button data-mode="unit" class="${mode === 'unit' ? 'on' : ''}">${esc(L(f.uAr, f.uEn))} (<span class="num">${f.uG}</span> ${L('جم', 'g')})</button><button data-mode="g" class="${mode === 'g' ? 'on' : ''}">${L('بالجرام', 'Grams')}</button></div>
        <div class="fp-qty"><button class="ibtn" data-step="-1">${icon('minus', 18)}</button><input id="fv" type="number" inputmode="decimal" step="${mode === 'unit' ? 0.5 : 10}" value="${mode === 'unit' ? 1 : 100}"><button class="ibtn" data-step="1">${icon('plus', 18)}</button></div>
        <div class="fp-out" id="fout"></div>
        ${onPick.noMeal ? '' : `<div class="seg sm mealpick">${MEAL_KEYS.map((k) => `<label><input type="radio" name="fmeal" value="${k}" ${k === meal ? 'checked' : ''}><span>${mealName(k)}</span></label>`).join('')}</div>`}
        <button class="btn big" id="fadd">${icon('check', 18)} ${L('أضف', 'Add')}</button>`;
      translateNode(amt);
      $('#fv', amt).oninput = paint; paint();
      on('[data-mode]', (b) => { mode = b.dataset.mode; body(); });
      on('[data-step]', (b) => { const i = $('#fv', amt); i.value = Math.max(mode === 'unit' ? 0.5 : 5, +i.value + +b.dataset.step * (mode === 'unit' ? 0.5 : 10)); paint(); });
      on('#fback', () => { amt.hidden = true; list.hidden = false; $('#fcats', el).hidden = false; q.parentElement.hidden = false; });
      on('#fadd', async () => { const g = paint(); if (!(g > 0)) return; const mm = amt.querySelector('[name=fmeal]:checked')?.value || meal; try { await onPick(id, Math.round(g * 10) / 10, mm); } catch (e) { toast(e.message); } });
    };
    body();
  };
  on('[data-c]', (b) => { foodCat = b.dataset.c; $$('#fcats button', el).forEach((x) => x.classList.toggle('on', x === b)); draw(); });
  q.oninput = () => { clearTimeout(q.t); q.t = setTimeout(draw, 150); };
  draw(); q.focus();
}

/* تبديل صنف بصنف شبهه بنفس البروتين أو الكارب، والكمية بتتظبط لوحدها */
function roleOf(f) { if (['veg', 'fruit', 'drink'].includes(f.cat)) return f.cat; const k = f.kcal || 1; return (f.p * 4) / k >= 0.35 ? 'p' : (f.c * 4) / k >= 0.5 ? 'c' : 'f'; }
function swapOptions(item) {
  const f = FOOD[item.food_id], role = roleOf(f), key = role === 'p' ? 'p' : role === 'c' ? 'c' : role === 'f' ? 'f' : 'kcal';
  const okCat = ['protein', 'egg', 'grain', 'legume', 'veg', 'fruit', 'nuts', 'fat', 'supp'];
  return FOODS.filter((x) => x.id !== f.id && roleOf(x) === role && x[key] > 0 && (okCat.includes(x.cat) || x.cat === f.cat))
    .map((x) => { let g = (item.grams * f[key]) / x[key]; g = g > 30 ? Math.round(g / 10) * 10 : Math.max(5, Math.round(g / 5) * 5); return { food_id: x.id, grams: g, kcal: mac(x.id, g).kcal }; })
    .filter((x) => x.grams <= 900).sort((a, b) => Math.abs(a.kcal - mac(f.id, item.grams).kcal) - Math.abs(b.kcal - mac(f.id, item.grams).kcal)).slice(0, 14);
}
function swapSheet(item, onSwap) {
  const opts = swapOptions(item), m0 = mac(item.food_id, item.grams);
  sheet(`<h2>${icon('repeat', 18)} ${L('بدّل', 'Swap')} ${esc(foodName(item.food_id))}</h2><p class="small muted" style="margin:-4px 0 10px">${L('بدائل بنفس القيمة تقريباً', 'Alternatives with about the same value')} (<span class="num">${r0(m0.kcal)}</span> ${L('سعر', 'kcal')} · ${L('بروتين', 'protein')} <span class="num">${r0(m0.p)}</span>)</p>
    <div class="fp-list">${opts.map((o) => { const m = mac(o.food_id, o.grams); return `<button class="fp-row" data-sw="${o.food_id}:${o.grams}"><span><b>${esc(foodName(o.food_id))}</b><small>${qty(o.food_id, o.grams)} · <span class="num">${r0(m.kcal)}</span> ${L('سعر', 'kcal')} · ${L('بروتين', 'P')} <span class="num">${r0(m.p)}</span></small></span>${icon('repeat', 16)}</button>`; }).join('') || empty('search', L('مفيش بدائل', 'No alternatives'))}</div>
    <div class="actions"><button class="btn line" data-x>${L('إلغاء', 'Cancel')}</button></div>`);
  on('[data-sw]', async (b) => { const [id, g] = b.dataset.sw.split(':'); try { await onSwap({ food_id: id, grams: +g }); closeModal(); } catch (e) { toast(e.message); } });
}

/* ---------- صفحة الأكل للمتدرب ---------- */
let foodDay = null;
async function dietPage() {
  if (!foodDay || foodDay > state.today) foodDay = state.today;
  const d = await api('/member/nutrition?day=' + foodDay), p = d.profile, isToday = foodDay === state.today;
  dietStyleNow = p?.style || 'balanced';
  if (!p) {
    shell('diet', `${head(L('الأكل', 'Food'), '')}
      <section class="food-hero" style="${ph('food')}"><div><span class="kick">${icon('salad', 15)} ${L('نظامك الغذائي', 'Your meal plan')}</span><h2>${L('خلّينا نحسب احتياجك', "Let's work out what you need")}</h2><p>${L('اكتب طولك ووزنك وهدفك، والتطبيق هيحسب سعراتك وبروتينك، ويعملك نظام أكل يومي على مقاسك تمشي عليه بعلامات صح.', 'Enter your height, weight and goal. The app works out your calories and protein and builds a daily plan you tick off.')}</p><button class="btn" id="setp">${icon('ruler', 17)} ${L('ابدأ دلوقتي', 'Start now')}</button></div></section>
      ${d.coach_note ? `<div class="ch" style="margin-bottom:-4px"><h2>${L('ملاحظات المدرب', "Coach's notes")}</h2></div>${dietView(d.coach_note)}` : ''}`);
    on('#setp', () => profileForm(d.prefill, async (v) => { await api('/member/profile', 'PUT', v); toast(L('جاهز! ده نظامك', 'Ready! Here is your plan')); }));
    return;
  }
  const t = d.totals, plan = d.plan, logsBy = (m) => d.logs.filter((l) => l.meal === m);
  const prevDay = new Date(Date.parse(foodDay) - 864e5).toISOString().slice(0, 10), nextDay = new Date(Date.parse(foodDay) + 864e5).toISOString().slice(0, 10);
  const mealCard = (m) => {
    const pm = plan?.meals.find((x) => x.meal === m), checked = d.checks.includes(m), extra = logsBy(m).filter((l) => l.source !== 'plan'), pk = pm ? sumMac(pm.items) : null;
    const loggedK = logsBy(m).reduce((a, l) => a + l.kcal, 0);
    return `<div class="card mealc ${checked ? 'done' : ''}"><div class="ch"><h2>${icon(MEAL_N[m][2], 18)} ${mealName(m)}</h2><span class="muted small"><span class="num">${r0(loggedK)}</span>${pk ? ` / <span class="num">${r0(pk.kcal)}</span>` : ''} ${L('سعر', 'kcal')}</span></div>
      ${pm && pm.items.length ? `<div class="plan-items">${pm.items.map((i, ix) => { const mm = mac(i.food_id, i.grams); return `<div class="pi"><span><b>${esc(foodName(i.food_id))}</b><small>${qty(i.food_id, i.grams)} · <span class="num">${r0(mm.kcal)}</span> ${L('سعر', 'kcal')} · ${L('بروتين', 'P')} <span class="num">${r0(mm.p)}</span></small></span>${isToday && !checked ? `<button class="ibtn sm" data-swap="${m}:${ix}" title="${L('بدّل', 'Swap')}">${icon('repeat', 15)}</button>` : ''}</div>`; }).join('')}</div>
        <button class="check-btn ${checked ? 'on' : ''}" data-check="${m}">${icon(checked ? 'circle-check' : 'check', 18)} ${checked ? L('أكلتها، اتسجلت', 'Eaten, logged') : L('أكلت الوجبة دي', 'I ate this meal')}</button>` : ''}
      ${extra.length ? `<div class="logs">${extra.map((l) => `<div class="pi log"><span><b>${esc(foodName(l.food_id))}</b><small>${qty(l.food_id, l.grams)} · <span class="num">${r0(l.kcal)}</span> ${L('سعر', 'kcal')}</small></span><button class="ibtn sm" data-del="${l.id}" title="${L('حذف', 'Delete')}">${icon('x', 15)}</button></div>`).join('')}</div>` : ''}
      <div class="meal-act"><button class="link small" data-add="${m}">${icon('plus', 15)} ${L('أضف أكل', 'Add food')}</button>${logsBy(m).length > 1 ? `<button class="link small muted" data-fav="${m}">${icon('bookmark', 14)} ${L('احفظها كوجبة مفضلة', 'Save as favourite')}</button>` : ''}</div></div>`;
  };
  shell('diet', `${head(L('الأكل', 'Food'), plan?.by_name && plan.by_user !== state.me.id ? `${L('النظام من', 'Plan by')} ${esc(plan.by_name)}` : L(GOAL.find((g) => g[0] === p.goal)[1], GOAL.find((g) => g[0] === p.goal)[2]), `<button class="btn line" id="editp">${icon('ruler', 16)} ${L('بياناتي', 'My details')}</button>`)}
    <div class="dayer"><a class="ibtn" href="#/diet" data-day="${prevDay}">${icon('arrow-right', 16)}</a><b>${isToday ? L('النهارده', 'Today') : `${tr(dayName(foodDay))} ${dateAr(foodDay)}`}</b>${isToday ? '<span style="width:40px"></span>' : `<a class="ibtn" href="#/diet" data-day="${nextDay}">${icon('chevron-left', 16)}</a>`}</div>
    <section class="card food-sum">${bigRing(r0(t.kcal), p.kcal)}<div class="mbars">${macroBar(L('بروتين', 'Protein'), t.protein, p.protein, 'p')}${macroBar(L('كارب', 'Carbs'), t.carbs, p.carbs, 'c')}${macroBar(L('دهون', 'Fat'), t.fat, p.fat, 'f')}
      <div class="wbox"><div class="row"><small>${icon('droplet', 14)} ${L('المية', 'Water')}</small><small><b class="num">${d.water}</b> / <span class="num">${p.water}</span> ${L('كوباية', 'glasses')}</small></div>${waterRow(d.water, p.water)}</div></div></section>
    ${d.favs.length ? `<div class="favs"><small class="muted">${icon('bookmark', 13)} ${L('وجباتك المفضلة', 'Your favourites')}</small><div class="chips">${d.favs.map((f) => `<button data-uf="${f.id}">${esc(f.name)} <span class="num">${r0(sumMac(f.items).kcal)}</span></button>`).join('')}</div></div>` : ''}
    <div class="grid g2 mealgrid">${MEAL_KEYS.map(mealCard).join('')}</div>
    <section class="card"><div class="ch"><h2>${icon('chart-column', 18)} ${L('آخر 7 أيام', 'Last 7 days')}</h2><span class="tag acc"><span class="num">${d.history.filter((h) => h.on_target).length}</span> ${L('يوم على الهدف', 'days on target')}</span></div>
      ${bars(d.history.map((h) => ({ label: h.day === state.today ? tr('اليوم') : L(dayName(h.day), tr(dayName(h.day)).slice(0, 3)).replace('ال', ''), value: h.kcal, on: h.on_target })))}
      <p class="small muted" style="margin:6px 0 0">${L(`هدفك <span class="num">${n(p.kcal)}</span> سعر. العمود الملوّن يعني اليوم كان قريب من هدفك.`, `Your target is <span class="num">${n(p.kcal)}</span> kcal. Highlighted bars were close to target.`)}</p></section>
    <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn ghost sm" id="dstyle">${icon('utensils', 15)} ${L('نوع النظام', 'Diet style')}: ${L(DSTYLE[p.style || 'balanced'][0], DSTYLE[p.style || 'balanced'][1])}</button><a class="btn ghost sm" href="#/recipes">${icon('chef-hat', 15)} ${L('وصفات', 'Recipes')}</a><button class="btn ghost sm" id="regen">${icon('refresh-cw', 15)} ${L('اعملي نظام جديد من أرقامي', 'Build a new plan from my numbers')}</button></div>
    ${d.coach_note ? `<div class="ch" style="margin-bottom:-4px"><h2>${L('ملاحظات المدرب', "Coach's notes")}</h2></div>${dietView(d.coach_note)}` : ''}`);
  on('[data-day]', (b, e) => { e.preventDefault(); foodDay = b.dataset.day; dietPage(); });
  on('#editp', () => profileForm(p, async (v) => { await api('/member/profile', 'PUT', v); toast('تم الحفظ'); }));
  on('[data-cup]', async (b) => { native.tap(); await api('/member/water', 'POST', { delta: +b.dataset.cup, day: foodDay }); dietPage(); });
  on('[data-check]', async (b) => { try { const r = await api('/member/plan/check', 'POST', { meal: b.dataset.check, day: foodDay }); if (r.on) { native.ok(); toast(L('عاش! اتسجلت', 'Nice! Logged')); } dietPage(); } catch (e) { toast(e.message); } });
  on('[data-del]', async (b) => { await api('/member/food/' + b.dataset.del, 'DELETE'); dietPage(); });
  on('[data-add]', (b) => foodPicker({ meal: b.dataset.add, recent: d.recent, onPick: async (id, g, meal) => { await api('/member/food', 'POST', { food_id: id, grams: g, meal, day: foodDay }); closeModal(); native.tap(); toast(L('اتضاف', 'Added')); dietPage(); } }));
  on('[data-swap]', (b) => { const [m, ix] = b.dataset.swap.split(':'), meals = JSON.parse(JSON.stringify(plan.meals)), it = meals.find((x) => x.meal === m).items[ix];
    swapSheet(it, async (nw) => { meals.find((x) => x.meal === m).items[ix] = nw; await api('/member/plan', 'PUT', { meals }); toast(L('اتبدّل', 'Swapped')); dietPage(); }); });
  on('[data-fav]', (b) => { const items = logsBy(b.dataset.fav).map((l) => ({ food_id: l.food_id, grams: l.grams }));
    form(L('احفظ وجبة مفضلة', 'Save a favourite meal'), [{ name: 'name', label: L('اسمها', 'Name'), value: mealName(b.dataset.fav) + ' ' + L('بتاعي', 'usual'), required: true }], async (v) => { await api('/member/favs', 'POST', { name: v.name, items }); toast('تم الحفظ'); }); });
  on('[data-uf]', (b) => { const f = d.favs.find((x) => x.id === +b.dataset.uf);
    sheet(`<h2>${icon('bookmark', 18)} ${esc(f.name)}</h2><div class="plan-items">${f.items.map((i) => `<div class="pi"><span><b>${esc(foodName(i.food_id))}</b><small>${qty(i.food_id, i.grams)}</small></span></div>`).join('')}</div>
      <div class="seg sm mealpick" style="margin:12px 0">${MEAL_KEYS.map((k) => `<label><input type="radio" name="um" value="${k}" ${k === 'snack' ? 'checked' : ''}><span>${mealName(k)}</span></label>`).join('')}</div>
      <div class="actions"><button class="btn" id="ufgo">${icon('plus', 16)} ${L('سجّلها', 'Log it')}</button><button class="btn ghost" id="ufdel">${icon('trash-2', 15)}</button><button class="btn line" data-x>${L('إلغاء', 'Cancel')}</button></div>`);
    on('#ufgo', async () => { await api(`/member/favs/${f.id}/log`, 'POST', { meal: $('[name=um]:checked').value, day: foodDay }); closeModal(); toast(L('اتسجلت', 'Logged')); dietPage(); });
    on('#ufdel', async () => { await api('/member/favs/' + f.id, 'DELETE'); closeModal(); dietPage(); }); });
  on('#dstyle', () => dietStyleSheet(p.style));
  on('#regen', () => confirm(L('هنعمل نظام جديد مكان الحالي. موافق؟', 'Replace your current plan with a new one?')) && act(() => api('/member/plan/generate', 'POST'), L('نظام جديد جاهز', 'New plan ready')));
}

/* ---------- المدرب: أكل المتدرب ---------- */
async function memberFoodTab(id) {
  const d = await api(`/members/${id}/nutrition`), p = d.profile, plan = d.plan;
  if (!p) return `<div class="card">${empty('ruler', L('المتدرب لسه ما كتبش طوله ووزنه. تقدر تكتبهم له.', 'No body details yet. You can enter them for this trainee.'))}<p style="text-align:center"><button class="btn" id="cprof">${icon('ruler', 16)} ${L('اكتب بياناته', 'Enter details')}</button></p></div>
    <div class="row"><span class="muted">${L('ملاحظات المدرب', "Coach's notes")}</span><button class="btn line sm" id="diet">${icon('pencil', 15)} ${L('اكتب ملاحظات', 'Write notes')}</button></div>${d.coach_note ? dietView(d.coach_note) : ''}`;
  const hist = d.history, logged = hist.filter((h) => h.logged).length, on = hist.filter((h) => h.on_target).length;
  return `<section class="grid g4">${statCard('flame', L('السعرات المطلوبة', 'Calorie target'), `<span class="num">${n(p.kcal)}</span>`, `${L(GOAL.find((g) => g[0] === p.goal)[1], GOAL.find((g) => g[0] === p.goal)[2])} · <span class="num">${p.weight}</span> ${L('كجم', 'kg')}`, 'flat')}
      ${statCard('beef', L('بروتين / كارب / دهون', 'Protein / carbs / fat'), `<span class="num">${p.protein}</span><em>/</em><span class="num">${p.carbs}</span><em>/</em><span class="num">${p.fat}</span>`, L('جرام في اليوم', 'grams a day'), 'flat')}
      ${statCard('list-checks', L('سجّل أكله', 'Logged food'), `<span class="num">${logged}</span> <em>/ 7</em>`, L('أيام من آخر أسبوع', 'days last week'), logged < 3 ? 'down' : 'flat')}
      ${statCard('target', L('على الهدف', 'On target'), `<span class="num">${on}</span> <em>/ 7</em>`, L('أيام قريبة من سعراته', 'days near his calories'), on < 3 ? 'down' : 'flat')}</section>
    <div class="card"><div class="ch"><h2>${icon('salad', 18)} ${L('النظام الغذائي', 'Meal plan')}</h2><span style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost sm" id="cprof">${icon('ruler', 15)} ${L('البيانات والأرقام', 'Details & numbers')}</button><button class="btn ghost sm" id="cregen">${icon('refresh-cw', 15)} ${L('نظام جديد تلقائي', 'Auto new plan')}</button></span></div>
      ${plan ? `<p class="small muted" style="margin:-6px 0 10px">${L('إجمالي النظام', 'Plan total')}: <span class="num">${r0(d.plan_totals.kcal)}</span> ${L('سعر', 'kcal')} · ${L('بروتين', 'P')} <span class="num">${r0(d.plan_totals.protein)}</span> · ${L('كارب', 'C')} <span class="num">${r0(d.plan_totals.carbs)}</span> · ${L('دهون', 'F')} <span class="num">${r0(d.plan_totals.fat)}</span>${plan.by_name ? ` · ${L('آخر تعديل', 'Last edit')}: ${esc(plan.by_name)}` : ''}</p>
      <div class="grid g2">${plan.meals.map((m) => `<div class="meal-ed"><div class="row"><b>${icon(MEAL_N[m.meal][2], 16)} ${mealName(m.meal)}</b><small class="muted"><span class="num">${r0(sumMac(m.items).kcal)}</span> ${L('سعر', 'kcal')}</small></div>
        ${m.items.map((i, ix) => `<div class="pi"><span><b>${esc(foodName(i.food_id))}</b><small>${qty(i.food_id, i.grams)}</small></span><span class="pi-act"><button class="ibtn sm" data-cg="${m.meal}:${ix}" title="${L('الكمية', 'Amount')}">${icon('pencil', 14)}</button><button class="ibtn sm" data-cs="${m.meal}:${ix}" title="${L('بدّل', 'Swap')}">${icon('repeat', 14)}</button><button class="ibtn sm" data-cr="${m.meal}:${ix}" title="${L('شيل', 'Remove')}">${icon('x', 14)}</button></span></div>`).join('')}
        <button class="link small" data-ca="${m.meal}">${icon('plus', 14)} ${L('أضف صنف', 'Add item')}</button></div>`).join('')}</div>` : ''}</div>
    <div class="card"><div class="ch"><h2>${icon('chart-column', 18)} ${L('أكله آخر 7 أيام', 'Food, last 7 days')}</h2></div>${bars(hist.map((h) => ({ label: L(dayName(h.day), tr(dayName(h.day)).slice(0, 3)).replace('ال', ''), value: h.kcal, on: h.on_target })))}</div>
    <div class="row"><span class="muted">${L('ملاحظات المدرب', "Coach's notes")}</span><button class="btn line sm" id="diet">${icon('pencil', 15)} ${d.coach_note ? L('تعديل', 'Edit') : L('اكتب ملاحظات', 'Write notes')}</button></div>${d.coach_note ? dietView(d.coach_note) : ''}`;
}
function wireMemberFood(id) {
  const reload = () => route();
  on('#cprof', async () => { const d = await api(`/members/${id}/nutrition`); profileForm(d.profile, async (v) => { await api(`/members/${id}/profile`, 'PUT', v); toast('تم الحفظ'); }, true); });
  on('#cregen', () => act(() => api(`/members/${id}/plan/generate`, 'POST'), L('نظام جديد جاهز', 'New plan ready')));
  const edit = async (fn) => { const d = await api(`/members/${id}/nutrition`), meals = JSON.parse(JSON.stringify(d.plan.meals)); if ((await fn(meals)) === false) return; await api(`/members/${id}/plan`, 'PUT', { meals }); toast('تم الحفظ'); reload(); };
  const at = (meals, k) => { const [m, ix] = k.split(':'); return [meals.find((x) => x.meal === m).items, +ix]; };
  on('[data-cr]', (b) => edit((meals) => { const [it, ix] = at(meals, b.dataset.cr); it.splice(ix, 1); }));
  on('[data-cg]', async (b) => { const d = await api(`/members/${id}/nutrition`), [it, ix] = at(d.plan.meals, b.dataset.cg);
    form(foodName(it[ix].food_id), [{ name: 'grams', label: L('الكمية بالجرام', 'Amount in grams'), type: 'number', value: it[ix].grams, required: true }], async (v) => { await edit((meals) => { const [x, i] = at(meals, b.dataset.cg); x[i].grams = +v.grams; }); }); });
  on('[data-cs]', async (b) => { const d = await api(`/members/${id}/nutrition`), [it, ix] = at(d.plan.meals, b.dataset.cs);
    swapSheet(it[ix], (nw) => edit((meals) => { const [x, i] = at(meals, b.dataset.cs); x[i] = nw; })); });
  on('[data-ca]', (b) => { const pick = async (fid, g) => { closeModal(); await edit((meals) => { meals.find((x) => x.meal === b.dataset.ca).items.push({ food_id: fid, grams: g }); }); }; pick.noMeal = true;
    foodPicker({ meal: b.dataset.ca, onPick: pick, title: L('أضف صنف للنظام', 'Add item to plan') }); });
}
