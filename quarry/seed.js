// شركة تجريبية بأسماء وأرقام مش حقيقية، بتترجع لحالتها الأولى مرتين في اليوم
const U = require('./util');
const { dayOf, addDays } = U;
const DAYS = 84;
function rng(a) { return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

module.exports = function seed(K, { force } = {}) {
  const { q, tx } = K, today = dayOf(), nowMs = Date.now();
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  const key = `${today}${hour < 13 ? 'a' : 'b'}`, old = q('SELECT * FROM companies WHERE demo=1').get();
  if (old && !force && JSON.parse(old.settings).seed_key === key) return old;
  return tx(() => {
    if (old) q('DELETE FROM companies WHERE id=?').run(old.id);
    const r = rng(20261225), pick = (a) => a[Math.floor(r() * a.length)], int = (a, b) => a + Math.floor(r() * (b - a + 1));
    const start = addDays(today, -DAYS);
    const co = K.createCompany({ name: 'محجر الوادي', governorate: 'المنيا', demo: true, settings: { seed_key: key, area_m2: 40000, rent_per_m2: 4, licence_no: 'م/2214', licence_from: addDays(today, -580), licence_until: addDays(today, 150), slip_footer: 'البون لازم يفضل مع السواق لحد نقطة التسليم' } }, new Date(`${start}T08:00:00Z`).toISOString());
    const users = {};
    for (const [role, name] of [['owner', 'عادل فوزي'], ['accountant', 'منال شكري'], ['gate', 'محمود عاشور'], ['guard', 'صبحي رزق'], ['supervisor', 'أيمن حلمي']]) users[role] = { id: K.id(q('INSERT INTO users (company_id,name,login,pass,role) VALUES (?,?,?,?,?)').run(co.id, name, `demo-${role}-${co.id}`, U.hashPass(U.token()), role)), role, name };
    const O = users.owner, A = users.accountant, S = users.supervisor;
    const mat = {}; for (const [k, n, p, d, c] of [['sand', 'رمل', 125, 1.6, '#E0B65A'], ['fine', 'سن', 250, 1.5, '#5F7480'], ['gravel', 'زلط', 275, 1.65, '#8E9AA0'], ['soil', 'تربة', 80, 1.7, '#A9784F']]) mat[k] = { id: K.id(q('INSERT INTO materials (company_id,name,price,gov_price,density,color) VALUES (?,?,?,?,?,?)').run(co.id, n, p * 100, p * 100, d, c)), d };
    const cust = {}; for (const [k, n, lim, terms] of [['nile', 'النيل للخرسانة', 300000, 5], ['safa', 'الصفا للمقاولات', 200000, 21], ['mix', 'محطة خلط المستقبل', 150000, 21], ['hassan', 'حسن عبد الله', 40000, 7], ['sameh', 'سامح لبيب', 25000, 7], ['karim', 'كريم الجندي', 25000, 7]]) cust[k] = K.id(q('INSERT INTO customers (company_id,name,phone,credit_limit,terms_days,token) VALUES (?,?,?,?,?,?)').run(co.id, n, `0100000${String(1000 + Object.keys(cust).length * 137)}`, lim * 100, terms, U.token()));
    const order = K.id(q('INSERT INTO orders (company_id,customer_id,material_id,qty,price,note,at) VALUES (?,?,?,?,?,?,?)').run(co.id, cust.nile, mat.fine.id, 5000, 25000, 'توريد شهر، محطة بني مزار', new Date(nowMs).toISOString()));
    const sup = {}; for (const [k, n, t] of [['fuel', 'وادي النيل للبترول', 'سولار'], ['rent', 'الشروق لتأجير المعدات', 'معدات'], ['parts', 'ورشة الأسطى جابر', 'صيانة']]) sup[k] = K.id(q('INSERT INTO suppliers (company_id,name,phone,kind) VALUES (?,?,?,?)').run(co.id, n, null, t));
    const eq = {}; for (const [k, n, kind, s, rate, lph, every, paper] of [['ex1', 'حفار 1', 'حفار', sup.rent, 1000, 29, null, null], ['ex2', 'حفار 2', 'حفار', sup.rent, 1000, 29, null, null], ['load', 'لودر', 'لودر', sup.rent, 700, 20, null, null], ['crush', 'الكسارة', 'كسارة', null, 0, 56, 1000, null], ['gen', 'المولد', 'مولد', null, 0, 25, 1000, addDays(today, 70)]]) eq[k] = K.id(q('INSERT INTO equipment (company_id,name,kind,supplier_id,hour_rate,normal_lph,service_every,paper_until) VALUES (?,?,?,?,?,?,?,?)').run(co.id, n, kind, s, rate * 100, lph, every, paper));
    const rates = [1400, 1200, 1200, 1100, 1100, 1000, 1000, 1000, 1000, 900, 900, 900, 900, 800, 800, 700, 700, 700, 700], names = ['رضا الشامي', 'علاء منصور', 'هاني جرجس', 'سعيد بدر', 'مجدي فهيم', 'طارق نجيب', 'عماد رشدي', 'فتحي سلامة', 'ناصر عيد', 'جمال صابر', 'وليد حافظ', 'أشرف زكي', 'خالد مراد', 'بهاء رمزي', 'حمادة شاكر', 'يوسف عزت', 'عزت كامل', 'مينا عادل', 'إسلام طه'], jobs = ['سواق حفار', 'سواق حفار', 'سواق لودر', 'فني كسارة', 'فني كسارة', 'أمين ميزان', 'ميكانيكي', 'كهربائي', 'مشرف وردية', 'عامل كسارة', 'عامل كسارة', 'عامل كسارة', 'عامل كسارة', 'عامل موقع', 'عامل موقع', 'حارس', 'حارس', 'عامل نظافة', 'عامل بوفيه'];
    const workers = names.map((n, i) => K.id(q('INSERT INTO workers (company_id,name,job,day_rate) VALUES (?,?,?,?)').run(co.id, n, jobs[i], rates[i] * 100)));
    const L = 'ابجدرسصطعفقلمنهوي'.split(''), plates = Array.from({ length: 46 }, () => ({ plate: `${pick(L)} ${pick(L)} ${pick(L)} ${int(1000, 9899)}`, tare: int(145, 178) * 100, driver: `${pick(['رمضان', 'شعبان', 'عبده', 'مصطفى', 'كرم', 'إبراهيم', 'سيد', 'ممدوح'])} ${pick(['شوقي', 'فاروق', 'عوض', 'لطفي', 'حسني', 'صدقي'])}` }));
    K.opening(co, O, [['1100', 18000000], ['1110', 60000000], ['1500', 320000000]], start);
    const sold = {}, made = {};
    const ticket = (k, m3, pay, cid, at, buyer, bend = 0, truck = pick(plates)) => {
      const m = mat[k], tare = truck.tare + bend; sold[k] = (sold[k] || 0) + m3;
      return K.addTicket(co, users.gate, { material_id: m.id, measure: 'scale', tare, gross: tare + Math.round(m3 * m.d * 1000), plate: truck.plate, driver: truck.driver, customer_id: cid, buyer, pay, order_id: k === 'fine' && cid === cust.nile && Date.parse(at) > nowMs - 6 * 864e5 ? order : null }, { at, seed: true });
    };
    const buyers = ['مقاول أفراد', 'محمد السيد', 'ورشة بلاط النور', 'عمرو حجازي', 'أبو كريم', 'مؤسسة الهدى'];
    let fuelStock = 0, week = 0;
    for (let d = 0; d <= DAYS; d++) {
      const dayS = addDays(start, d), isToday = d === DAYS, fri = new Date(`${dayS}T12:00:00Z`).getUTCDay() === 5, last = d >= DAYS - 1;
      // مواعيد النقلات: من 7 الصبح بتوقيت القاهرة تقريبًا، واليوم الحالي لحد دلوقتي بس
      const dayStart = isToday ? Math.max(nowMs - 5.7 * 3600e3, Date.parse(`${dayS}T00:00:00Z`) - 2.9 * 3600e3) : Date.parse(`${dayS}T05:00:00Z`), end = isToday ? nowMs - 60e3 : dayStart + 9.5 * 3600e3;
      const n = isToday ? 51 : fri ? int(14, 20) : int(42, 56), at = (i) => new Date(dayStart + (end - dayStart) * ((i + 0.5) / n)).toISOString();
      const need = isToday ? 1600 : fri ? 700 : int(1430, 1600);
      if (fuelStock < need + 100) { K.addPurchase(co, A, { account: '1400', what: 'سولار تانك', liters: 8000, amount: 8000 * 22.5, supplier_id: sup.fuel, paid: r() < 0.5 ? 0 : 180000, method: 'bank', day: dayS }, { at: at(0) }); fuelStock += 8000; }
      const plan = [];
      if (isToday) {
        const cr = ['nile', 'mix', 'nile', 'safa', 'nile', 'mix', 'nile', 'safa', 'nile', 'mix', 'nile'];
        for (let i = 0; i < 22; i++) plan.push(['sand', 20, 'cash', i % 3 ? null : pick([cust.hassan, cust.sameh])]);
        for (let i = 0; i < 18; i++) plan.push(['fine', 20, i < 11 ? 'credit' : 'cash', i < 11 ? cust[cr[i]] : cust.karim]);
        for (let i = 0; i < 11; i++) plan.push(['gravel', 20, i < 4 ? 'credit' : 'cash', i < 4 ? cust.safa : null]);
        for (let i = plan.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [plan[i], plan[j]] = [plan[j], plan[i]]; }
      } else for (let i = 0; i < n; i++) {
        const x = r(), k = x < 0.42 ? 'sand' : x < 0.76 ? 'fine' : x < 0.97 ? 'gravel' : 'soil', big = k !== 'soil' && k !== 'sand' && r() < 0.42;
        plan.push([k, pick([16, 18, 20, 20, 20, 22, 24]), big ? 'credit' : pick(['cash', 'cash', 'cash', 'cash', 'bank', 'wallet']), big ? cust[pick(['nile', 'safa', 'mix'])] : r() < 0.3 ? cust[pick(['hassan', 'sameh', 'karim'])] : null]);
      }
      const bag = plates.slice().sort(() => r() - 0.5);
      plan.forEach(([k, m3, pay, cid], i) => {
        const truck = bag[i % bag.length], t = ticket(k, m3, pay, cid, at(i), cid ? null : pick(buyers), isToday && i === 33 ? 1350 : 0, truck);
        if (last) q('INSERT INTO exits (company_id,day,at,plate,plate_key,user_id) VALUES (?,?,?,?,?,?)').run(co.id, dayS, new Date(Math.min(nowMs, Date.parse(t.at) + 120e3)).toISOString(), truck.plate, U.plateKey(truck.plate), users.guard.id);
      });
      if (isToday) q('INSERT INTO exits (company_id,day,at,plate,plate_key,user_id) VALUES (?,?,?,?,?,?)').run(co.id, dayS, at(38), 'ط ر ب 4821', U.plateKey('ط ر ب 4821'), users.guard.id);
      const logs = isToday ? [['ex1', 9, 261], ['ex2', 8, 304], ['load', 10, 200], ['crush', 10, 560], ['gen', 11, 275]] : fri ? [['ex1', 4, 116], ['load', 5, 100], ['crush', 4, 224], ['gen', 5, 125]] : (() => { const h = need / 1600; return [['ex1', 9, 261], ['ex2', 8.5, 247], ['load', 10, 205], ['crush', 10, 565], ['gen', 11, 280]].map(([k, a, l]) => [k, Math.max(1, Math.round(a * h * 2) / 2), Math.round(l * h)]); })();
      for (const [k, hours, liters] of logs) { K.addLog(co, S, { equipment_id: eq[k], hours, liters, day: dayS }, { at: at(n - 1) }); fuelStock -= liters; }
      K.setAttendance(co, S, dayS, workers.map((w, i) => ({ worker_id: w, part: isToday ? 1 : fri ? (i % 3 ? 0 : 1) : r() < 0.04 ? 0 : 1 })), { at: at(0) });
      if (isToday) K.addPurchase(co, A, { account: '5400', what: 'سير الكسارة وتغيير زيت', amount: 9500, supplier_id: sup.parts, equipment_id: eq.crush, day: dayS }, { at: at(20) });
      else if (r() < 0.45) K.addPurchase(co, A, { account: '5400', what: pick(['فلاتر وزيت', 'لحام بوكيت', 'كاوتش لودر', 'فكوك الكسارة']), amount: int(4, 26) * 500, supplier_id: sup.parts, equipment_id: eq[pick(['crush', 'gen', 'crush'])], day: dayS }, { at: at(10) });
      if (d % 10 === 4 && !isToday) K.addPurchase(co, A, { account: '5700', what: 'تكسير بالهيدروليك', amount: int(12, 20) * 1000, day: dayS }, { at: at(5) });
      if (d % 30 === 12 && !isToday) K.addPurchase(co, A, { account: '5800', what: 'تليفونات وأدوات مكتبية', amount: 6400, day: dayS }, { at: at(5) });
      for (const [k, v] of Object.entries(isToday ? { sand: 300, fine: 330, gravel: 210 } : fri ? { sand: 80, fine: 100, gravel: 70 } : { sand: int(340, 390), fine: int(290, 330), gravel: int(170, 200) })) { K.addMove(co, S, { kind: 'production', material_id: mat[k].id, m3: v, day: dayS }, { at: at(n - 1) }); made[k] = (made[k] || 0) + v; }
      // آخر كل أسبوع: دفع العمال والموردين، وتحصيل الآجل، وترحيل الكاش للبنك
      if (d % 7 === 6 && !isToday) {
        week++;
        for (const w of workers) { const b = -K.sum(co, '2300', { party: 'worker', pid: w }); if (b > 0) K.addVoucher(co, A, { kind: 'worker', party_id: w, amount: b / 100, method: 'cash', day: dayS }, { at: at(n - 1) }); }
        for (const s of [sup.fuel, sup.rent]) { const b = -K.sum(co, '2100', { party: 'supplier', pid: s }); if (b > 0) K.addVoucher(co, A, { kind: 'supplier', party_id: s, amount: Math.round(b * 0.8 / 100000) * 1000 || b / 100, method: 'cash', day: dayS }, { at: at(n - 1) }); }
      }
      for (const [k, keep, when] of [['nile', 131000, 26], ['safa', 62500, 9], ['mix', 46000, 9]]) if (!isToday && (DAYS - d === when - (k === 'nile' ? 0 : 7) || (d % 14 === 8 && DAYS - d > when))) {
        const b = K.customerBalance(co, cust[k]) / 100; if (b > 20000) K.addVoucher(co, A, { kind: 'receipt', party_id: cust[k], amount: Math.round(b * 0.9 / 500) * 500, method: 'bank', day: dayS, note: 'تحويل بنكي' }, { at: at(n - 1) });
      }
      if (d === DAYS - 1) for (const [k, target] of [['nile', 186000 - 30000], ['safa', 94500 - 32000], ['mix', 61000 - 15000]]) { const extra = K.customerBalance(co, cust[k]) / 100 - target; if (extra > 0) K.addVoucher(co, A, { kind: 'receipt', party_id: cust[k], amount: extra, method: 'bank', day: dayS }, { at: at(n - 1) }); }
      if (!isToday && (d % 7 === 6 || d === DAYS - 1)) {
        const c = K.sum(co, '1100') / 100; if (c > 45000) K.addVoucher(co, A, { kind: 'transfer', to: 'bank', method: 'cash', amount: Math.floor(c - 40000), day: dayS, note: 'توريد الخزنة للبنك' }, { at: at(n - 1) });
        const wl = K.sum(co, '1120') / 100; if (wl > 1000) K.addVoucher(co, A, { kind: 'transfer', to: 'bank', method: 'wallet', amount: wl, day: dayS }, { at: at(n - 1) });
        const cap = 700000 + d / DAYS * 820000, b = K.sum(co, '1110') / 100; if (b > cap + 5000) K.addVoucher(co, O, { kind: 'draw', method: 'bank', amount: Math.floor((b - cap) / 1000) * 1000, day: dayS }, { at: at(n - 1) });
      }
    }
    for (const [k, target] of Object.entries({ sand: 8400, fine: 3150, gravel: 2640, soil: 1900 })) K.addMove(co, O, { kind: 'open', material_id: mat[k].id, m3: Math.max(1, target + (sold[k] || 0) - (made[k] || 0)), day: start, note: 'رصيد أول المدة' });
    K.accrueRent(co);
    return co;
  });
};
