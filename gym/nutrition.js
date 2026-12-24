// الأكل: ملف الجسم وحساب السعرات، يوميات الأكل، النظام الغذائي الجاهز، المية، والوجبات المفضلة
const { FOODS } = require('./public/foods');

const FOOD = Object.fromEntries(FOODS.map((f) => [f.id, f]));
const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
const ACTIVITY = { low: 1.2, light: 1.375, mid: 1.55, high: 1.725, athlete: 1.9 };
const GOALS = ['lose', 'keep', 'gain'];
const r1 = (v) => Math.round(v * 10) / 10;

// معادلة Mifflin-St Jeor للحرق الأساسي، وبعدها النشاط والهدف
function targets({ sex, age, height, weight, activity, goal }) {
  const bmr = 10 * weight + 6.25 * height - 5 * age + (sex === 'f' ? -161 : 5);
  const tdee = bmr * (ACTIVITY[activity] || 1.375);
  const kcal = Math.round((goal === 'lose' ? tdee * 0.8 : goal === 'gain' ? tdee * 1.1 : tdee) / 10) * 10;
  const protein = Math.round(weight * (goal === 'lose' ? 2 : goal === 'gain' ? 1.8 : 1.6));
  const fat = Math.round((kcal * 0.27) / 9);
  const carbs = Math.max(60, Math.round((kcal - protein * 4 - fat * 9) / 4));
  const water = Math.max(6, Math.min(16, Math.round((weight * 35) / 250)));
  return { kcal, protein, carbs, fat, water, bmr: Math.round(bmr), tdee: Math.round(tdee) };
}

const macros = (id, grams) => {
  const f = FOOD[id], k = grams / 100;
  return { kcal: r1(f.kcal * k), protein: r1(f.p * k), carbs: r1(f.c * k), fat: r1(f.f * k) };
};
// تقريب الكمية لوحدة تتقاس في البيت: البيض بالحبة، الخبز بنص رغيف، والباقي لأقرب 10 جرام
function roundGrams(id, g) {
  const f = FOOD[id];
  if (['egg', 'bread_arabic', 'bread_brown', 'bread_baladi', 'bread_wholewheat', 'banana', 'dates'].includes(id)) {
    const step = ['bread_arabic', 'bread_brown', 'bread_baladi'].includes(id) ? f.uG / 2 : f.uG;
    return Math.max(step, Math.round(g / step) * step);
  }
  return Math.max(10, Math.round(g / 10) * 10);
}

// قالب كل وجبة: أصناف ثابتة، صنف بروتين، صنف كارب، وصنف دهون يتظبط في الآخر
const TEMPLATE = {
  breakfast: { share: 0.25, fixed: [['cucumber', 100]], P: 'egg', C: 'oats', F: null, extra: [['milk_low', 200]] },
  lunch: { share: 0.35, fixed: [['salad_green', 150]], P: 'chk_breast', C: 'rice_basmati', F: 'olive_oil' },
  dinner: { share: 0.25, fixed: [['tomato', 120]], P: 'tuna_water', C: 'bread_brown', F: null },
  snack: { share: 0.15, fixed: [], P: 'greek', C: 'banana', F: 'almonds' },
};
function solve2(a1, b1, a2, b2, P, C) {
  // a = بروتين/جرام، b = كارب/جرام للصنفين: a1*x + a2*y = P ، b1*x + b2*y = C
  const det = a1 * b2 - a2 * b1;
  if (Math.abs(det) < 1e-6) return [P / Math.max(a1, 0.01), 0];
  return [(P * b2 - a2 * C) / det, (a1 * C - P * b1) / det];
}
function generatePlan(t, prefs = {}) {
  const meals = [];
  for (const meal of MEALS) {
    const tp = { ...TEMPLATE[meal], ...(prefs[meal] || {}) };
    const items = [...tp.fixed, ...(tp.extra || [])].map(([food_id, grams]) => ({ food_id, grams }));
    const fixed = items.reduce((a, i) => { const m = macros(i.food_id, i.grams); a.p += m.protein; a.c += m.carbs; return a; }, { p: 0, c: 0 });
    const P = Math.max(5, t.protein * tp.share - fixed.p), C = Math.max(5, t.carbs * tp.share - fixed.c);
    const fp = FOOD[tp.P], fc = FOOD[tp.C];
    let [x, y] = solve2(fp.p / 100, fp.c / 100, fc.p / 100, fc.c / 100, P, C);
    x = Math.max(0, x); y = Math.max(0, y);
    if (!y) y = Math.max(0, (C - (fp.c / 100) * x) / (fc.c / 100));
    items.push({ food_id: tp.P, grams: roundGrams(tp.P, x || fp.uG) }, { food_id: tp.C, grams: roundGrams(tp.C, y || fc.uG) });
    if (tp.F) items.push({ food_id: tp.F, grams: 10 });
    meals.push({ meal, items });
  }
  // نظبط الدهون في الآخر بزيت الغدا ومكسرات السناك
  const sum = () => meals.flatMap((m) => m.items).reduce((a, i) => a + macros(i.food_id, i.grams).fat, 0);
  const fatItems = meals.flatMap((m) => m.items.filter((i) => FOOD[i.food_id].cat === 'fat' || FOOD[i.food_id].cat === 'nuts'));
  const gap = t.fat - sum();
  if (fatItems.length) for (const i of fatItems) i.grams = Math.max(5, Math.min(40, Math.round((i.grams + (gap / fatItems.length) / (FOOD[i.food_id].f / 100)) / 5) * 5));
  return meals;
}
// أنواع الأنظمة: بتغيّر الأرقام ومصادر البروتين والكارب
const STYLES = {
  balanced: {},
  high_protein: {},
  low_carb: { breakfast: { C: 'bread_brown', extra: [['avocado', 50]] }, lunch: { C: 'sweet_potato' }, dinner: { C: 'bread_brown' } },
  vegetarian: { lunch: { P: 'lentils', C: 'rice_brown' }, dinner: { P: 'cottage', C: 'bread_brown' } },
  ramadan: { breakfast: { share: 0.35, fixed: [['dates', 24], ['lentil_soup', 250]], P: 'chk_breast', C: 'rice_basmati', F: 'olive_oil', extra: [] },
    lunch: { share: 0.2, fixed: [], P: 'greek', C: 'banana', F: 'almonds' }, dinner: { share: 0.3, fixed: [['cucumber', 100]], P: 'cottage', C: 'foul', F: null }, snack: { share: 0.15, fixed: [['apple', 150]], P: 'milk_low', C: 'oats', F: null } },
};
function planFor(p) {
  const t = { ...p }, st = p.style || 'balanced';
  if (st === 'high_protein') { const add = Math.round(t.protein * 0.2); t.protein += add; t.carbs = Math.max(60, t.carbs - add); }
  if (st === 'low_carb') { const cut = Math.round(t.carbs * 0.55); t.carbs = Math.max(60, t.carbs - cut); t.fat += Math.round((cut * 4) / 9); }
  return generatePlan(t, STYLES[st] || {});
}
const totalsOf = (items) => items.reduce((a, i) => { const m = macros(i.food_id, i.grams); a.kcal += m.kcal; a.protein += m.protein; a.carbs += m.carbs; a.fat += m.fat; return a; }, { kcal: 0, protein: 0, carbs: 0, fat: 0 });

module.exports = function nutrition(app, h) {
  const { db, q, auth, memberFor, HttpError, bad, text, today, isDay, notify } = h;
  const tx = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const dayOf = (v) => (isDay(v) ? v : today());
  const cleanItems = (arr) => (Array.isArray(arr) ? arr : []).slice(0, 15).filter((i) => FOOD[i?.food_id])
    .map((i) => ({ food_id: i.food_id, grams: Math.max(1, Math.min(2000, Math.round(Number(i.grams) || FOOD[i.food_id].uG))) }));
  const cleanMeals = (arr) => MEALS.map((meal) => ({ meal, items: cleanItems((Array.isArray(arr) ? arr : []).find((m) => m?.meal === meal)?.items) }));

  const profileOf = (id) => q('SELECT * FROM body_profiles WHERE member_id = ?').get(id) || null;
  const planOf = (id) => { const p = q('SELECT * FROM meal_plans WHERE member_id = ?').get(id); return p ? { meals: JSON.parse(p.meals), by_user: p.by_user, note: p.note, updated_at: p.updated_at, by_name: p.by_user ? q('SELECT name FROM users WHERE id = ?').get(p.by_user)?.name : null } : null; };
  const logsOf = (id, day) => q('SELECT id, meal, food_id, name, grams, kcal, protein, carbs, fat, source FROM food_logs WHERE member_id = ? AND day = ? ORDER BY id').all(id, day);
  const dayTotals = (id, day) => q('SELECT COALESCE(SUM(kcal),0) kcal, COALESCE(SUM(protein),0) protein, COALESCE(SUM(carbs),0) carbs, COALESCE(SUM(fat),0) fat, COUNT(*) n FROM food_logs WHERE member_id = ? AND day = ?').get(id, day);
  const waterOf = (id, day) => q('SELECT cups FROM water_logs WHERE member_id = ? AND day = ?').get(id, day)?.cups || 0;

  // ملخص الأيام اللي فاتت: سجّل أكل؟ وكان قريب من هدفه؟
  function history(id, days = 7) {
    const p = profileOf(id), out = [], t = today();
    for (let i = days - 1; i >= 0; i--) {
      const day = new Date(Date.parse(t) - i * 864e5).toISOString().slice(0, 10), s = dayTotals(id, day);
      const ok = p && s.n ? Math.abs(s.kcal - p.kcal) <= p.kcal * 0.15 : false;
      out.push({ day, kcal: Math.round(s.kcal), protein: Math.round(s.protein), logged: s.n > 0, on_target: ok, water: waterOf(id, day) });
    }
    return out;
  }

  function saveProfile(member, b, by) {
    const sex = b.sex === 'f' ? 'f' : 'm';
    const age = Math.round(Number(b.age)), height = Number(b.height), weight = Number(b.weight);
    if (!(age >= 12 && age <= 90)) throw bad('السن لازم يكون بين 12 و90');
    if (!(height >= 120 && height <= 230)) throw bad('الطول بالسنتيمتر بين 120 و230');
    if (!(weight >= 30 && weight <= 300)) throw bad('الوزن بالكيلو بين 30 و300');
    const activity = ACTIVITY[b.activity] ? b.activity : 'light', goal = GOALS.includes(b.goal) ? b.goal : 'keep';
    const t = targets({ sex, age, height, weight, activity, goal });
    // المدرب يقدر يغيّر الأرقام بإيده
    for (const k of ['kcal', 'protein', 'carbs', 'fat']) if (b[k] != null && b[k] !== '' && Number(b[k]) > 0) t[k] = Math.round(Number(b[k]));
    q(`INSERT INTO body_profiles (member_id, gym_id, sex, age, height, weight, activity, goal, kcal, protein, carbs, fat, water, set_by, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))
       ON CONFLICT(member_id) DO UPDATE SET sex=excluded.sex, age=excluded.age, height=excluded.height, weight=excluded.weight, activity=excluded.activity,
       goal=excluded.goal, kcal=excluded.kcal, protein=excluded.protein, carbs=excluded.carbs, fat=excluded.fat, water=excluded.water, set_by=excluded.set_by, updated_at=excluded.updated_at`)
      .run(member.id, member.gym_id, sex, age, height, weight, activity, goal, t.kcal, t.protein, t.carbs, t.fat, t.water, by);
    // الوزن الجديد يدخل سجل القياسات لو مفيش قياس النهارده
    if (!q('SELECT 1 FROM progress WHERE member_id = ? AND day = ?').get(member.id, today()))
      q('INSERT INTO progress (gym_id, member_id, day, weight) VALUES (?,?,?,?)').run(member.gym_id, member.id, today(), weight);
    // أول مرة: نعمله نظام غذائي على مقاسه
    if (!planOf(member.id)) savePlan(member, planFor({ ...t, style: profileOf(member.id)?.style }), by);
    return { ...profileOf(member.id), ...{ bmr: t.bmr, tdee: t.tdee } };
  }
  function savePlan(member, meals, by, note) {
    q(`INSERT INTO meal_plans (member_id, gym_id, meals, by_user, note, updated_at) VALUES (?,?,?,?,?,datetime('now'))
       ON CONFLICT(member_id) DO UPDATE SET meals=excluded.meals, by_user=excluded.by_user, note=COALESCE(?, meal_plans.note), updated_at=excluded.updated_at`)
      .run(member.id, member.gym_id, JSON.stringify(meals), by, note ?? '', note ?? null);
  }
  const view = (m, day) => {
    const p = profileOf(m.id), plan = planOf(m.id);
    return {
      day, profile: p, plan, plan_totals: plan ? totalsOf(plan.meals.flatMap((x) => x.items)) : null,
      logs: logsOf(m.id, day), totals: dayTotals(m.id, day), water: waterOf(m.id, day),
      checks: q('SELECT meal FROM plan_checks WHERE member_id = ? AND day = ?').all(m.id, day).map((r) => r.meal),
      history: history(m.id), coach_note: m.diet || '',
    };
  };

  // ---------- المتدرب ----------
  app.get('/api/member/nutrition', auth('member'), (req, res) => {
    const day = dayOf(req.query.day), u = req.user;
    const prefill = { sex: u.gender === 'أنثى' ? 'f' : 'm', age: u.birthday ? Math.max(12, Math.floor((Date.parse(today()) - Date.parse(u.birthday)) / (365.25 * 864e5))) : '',
      weight: q('SELECT weight FROM progress WHERE member_id = ? AND weight IS NOT NULL ORDER BY day DESC, id DESC LIMIT 1').get(u.id)?.weight ?? '' };
    res.json({ ...view(u, day), prefill,
      favs: q('SELECT id, name, items, uses FROM meal_favs WHERE member_id = ? ORDER BY uses DESC, id DESC').all(u.id).map((f) => ({ ...f, items: JSON.parse(f.items) })),
      recent: q('SELECT food_id, grams FROM food_logs WHERE member_id = ? GROUP BY food_id ORDER BY MAX(id) DESC LIMIT 12').all(u.id) });
  });
  app.post('/api/nutrition/calc', auth(), (req, res) => {
    const b = req.body || {};
    res.json(targets({ sex: b.sex === 'f' ? 'f' : 'm', age: +b.age || 30, height: +b.height || 170, weight: +b.weight || 70, activity: b.activity, goal: b.goal }));
  });
  app.put('/api/member/profile', auth('member'), (req, res) => {
    const b = { ...req.body }; delete b.kcal; delete b.protein; delete b.carbs; delete b.fat;
    res.json(saveProfile(req.user, b, req.user.id));
  });
  app.post('/api/member/food', auth('member'), (req, res) => {
    const b = req.body || {}, f = FOOD[b.food_id];
    if (!f) throw bad('اختار صنف من الجدول');
    const grams = Math.round(Number(b.grams) * 10) / 10;
    if (!(grams > 0 && grams <= 3000)) throw bad('اكتب الكمية بالجرام');
    const meal = MEALS.includes(b.meal) ? b.meal : 'snack', day = dayOf(b.day), m = macros(f.id, grams);
    const id = q('INSERT INTO food_logs (gym_id, member_id, day, meal, food_id, name, grams, kcal, protein, carbs, fat) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(req.user.gym_id, req.user.id, day, meal, f.id, f.ar, grams, m.kcal, m.protein, m.carbs, m.fat).lastInsertRowid;
    res.json({ id: Number(id), ...m, totals: dayTotals(req.user.id, day) });
  });
  app.delete('/api/member/food/:id', auth('member'), (req, res) => {
    const r = q('DELETE FROM food_logs WHERE id = ? AND member_id = ?').run(Number(req.params.id), req.user.id);
    if (!r.changes) throw new HttpError(404, 'غير موجود');
    res.json({ ok: true });
  });
  app.post('/api/member/water', auth('member'), (req, res) => {
    const day = dayOf(req.body?.day), d = Math.max(-1, Math.min(1, Math.round(Number(req.body?.delta) || 1)));
    q('INSERT INTO water_logs (member_id, day, cups) VALUES (?,?,?) ON CONFLICT(member_id, day) DO UPDATE SET cups = MAX(0, MIN(30, cups + ?))').run(req.user.id, day, Math.max(0, d), d);
    res.json({ cups: waterOf(req.user.id, day) });
  });
  // علّم على وجبة من النظام: أصنافها تدخل اليوميات، وشيل العلامة تشيلها
  app.post('/api/member/plan/check', auth('member'), (req, res) => {
    const u = req.user, meal = req.body?.meal, day = dayOf(req.body?.day), plan = planOf(u.id);
    if (!MEALS.includes(meal) || !plan) throw bad('مفيش نظام غذائي');
    const on = !q('SELECT 1 FROM plan_checks WHERE member_id = ? AND day = ? AND meal = ?').get(u.id, day, meal);
    tx(() => {
      if (on) {
        q('INSERT INTO plan_checks (member_id, day, meal) VALUES (?,?,?)').run(u.id, day, meal);
        const ins = q("INSERT INTO food_logs (gym_id, member_id, day, meal, food_id, name, grams, kcal, protein, carbs, fat, source) VALUES (?,?,?,?,?,?,?,?,?,?,?,'plan')");
        for (const i of plan.meals.find((m) => m.meal === meal)?.items || []) { const m = macros(i.food_id, i.grams); ins.run(u.gym_id, u.id, day, meal, i.food_id, FOOD[i.food_id].ar, i.grams, m.kcal, m.protein, m.carbs, m.fat); }
      } else {
        q('DELETE FROM plan_checks WHERE member_id = ? AND day = ? AND meal = ?').run(u.id, day, meal);
        q("DELETE FROM food_logs WHERE member_id = ? AND day = ? AND meal = ? AND source = 'plan'").run(u.id, day, meal);
      }
    });
    res.json({ on, ...view(u, day) });
  });
  // المتدرب يبدّل صنف في نظامه أو يعمل نظام جديد من أرقامه
  app.put('/api/member/plan', auth('member'), (req, res) => {
    if (!planOf(req.user.id)) throw bad('مفيش نظام غذائي');
    savePlan(req.user, cleanMeals(req.body?.meals), planOf(req.user.id).by_user);
    res.json(view(req.user, today()));
  });
  app.post('/api/member/plan/generate', auth('member'), (req, res) => {
    const p = profileOf(req.user.id);
    if (!p) throw bad('اكتب بياناتك الأول');
    savePlan(req.user, planFor(p), req.user.id);
    res.json(view(req.user, today()));
  });
  app.post('/api/member/favs', auth('member'), (req, res) => {
    const items = cleanItems(req.body?.items);
    if (!items.length) throw bad('الوجبة فاضية');
    const id = q('INSERT INTO meal_favs (member_id, name, items) VALUES (?,?,?)').run(req.user.id, text(req.body?.name, 40) || 'وجبتي', JSON.stringify(items)).lastInsertRowid;
    res.json({ id: Number(id) });
  });
  app.delete('/api/member/favs/:id', auth('member'), (req, res) => {
    q('DELETE FROM meal_favs WHERE id = ? AND member_id = ?').run(Number(req.params.id), req.user.id);
    res.json({ ok: true });
  });
  app.post('/api/member/favs/:id/log', auth('member'), (req, res) => {
    const u = req.user, f = q('SELECT * FROM meal_favs WHERE id = ? AND member_id = ?').get(Number(req.params.id), u.id);
    if (!f) throw new HttpError(404, 'غير موجود');
    const meal = MEALS.includes(req.body?.meal) ? req.body.meal : 'snack', day = dayOf(req.body?.day);
    tx(() => {
      const ins = q("INSERT INTO food_logs (gym_id, member_id, day, meal, food_id, name, grams, kcal, protein, carbs, fat, source) VALUES (?,?,?,?,?,?,?,?,?,?,?,'fav')");
      for (const i of JSON.parse(f.items)) { if (!FOOD[i.food_id]) continue; const m = macros(i.food_id, i.grams); ins.run(u.gym_id, u.id, day, meal, i.food_id, FOOD[i.food_id].ar, i.grams, m.kcal, m.protein, m.carbs, m.fat); }
      q('UPDATE meal_favs SET uses = uses + 1 WHERE id = ?').run(f.id);
    });
    res.json(view(u, day));
  });

  // ---------- المدرب والمالك ----------
  app.get('/api/members/:id/nutrition', auth('owner', 'coach'), (req, res) => {
    const m = memberFor(req, req.params.id);
    res.json(view(m, dayOf(req.query.day)));
  });
  app.put('/api/members/:id/profile', auth('owner', 'coach'), (req, res) => {
    const m = memberFor(req, req.params.id);
    res.json(saveProfile(m, req.body || {}, req.user.id));
  });
  app.put('/api/members/:id/plan', auth('owner', 'coach'), (req, res) => {
    const m = memberFor(req, req.params.id);
    savePlan(m, cleanMeals(req.body?.meals), req.user.id, req.body?.note != null ? text(req.body.note, 500) : null);
    notify(m.gym_id, m.id, 'مدربك عدّل نظامك الغذائي', req.user.name, '#/diet', 'salad');
    res.json(view(m, today()));
  });
  app.post('/api/members/:id/plan/generate', auth('owner', 'coach'), (req, res) => {
    const m = memberFor(req, req.params.id), p = profileOf(m.id);
    if (!p) throw bad('المتدرب لسه ما كتبش طوله ووزنه');
    savePlan(m, planFor(p), req.user.id);
    res.json(view(m, today()));
  });

  // تسجيل كذا صنف مرة واحدة (وصفة أو أمر صوتي)
  function logItems(u, items, meal, source) {
    const clean = cleanItems(items);
    if (!clean.length) throw bad('اختار صنف من الجدول');
    const day = today();
    tx(() => {
      const ins = q('INSERT INTO food_logs (gym_id, member_id, day, meal, food_id, name, grams, kcal, protein, carbs, fat, source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
      for (const i of clean) { const m = macros(i.food_id, i.grams); ins.run(u.gym_id, u.id, day, meal, i.food_id, FOOD[i.food_id].ar, i.grams, m.kcal, m.protein, m.carbs, m.fat, source); }
    });
    return clean.length;
  }
  const regenerate = (m, by) => { const p = profileOf(m.id); if (p) savePlan(m, planFor(p), by); };
  return { profileOf, history, dayTotals, waterOf, planOf, targets, logItems, regenerate };
};
module.exports.targets = targets;
module.exports.generatePlan = generatePlan;
module.exports.planFor = planFor;
module.exports.totalsOf = totalsOf;
