// بيانات تجريبية: شركة في مصر وشركة في السعودية. كل الأسماء والأرقام وهمية.
const { crypto, hashPassword, addDays, distance } = require('./lib/util');
const { COUNTRIES } = require('./lib/countries');

const DATA = {
  EG: {
    company: 'دربك مصر', city: 'القاهرة', ports: ['الإسكندرية', 'دمياط', 'بورسعيد'], other: ['الإسكندرية', 'المنصورة', 'أسيوط', 'طنطا', 'الغردقة'],
    areas: [['مدينة نصر', 30.056, 31.33, 'بجوار جامع النور'], ['المعادي', 29.96, 31.257, 'أمام محطة المترو'], ['مصر الجديدة', 30.09, 31.322, 'خلف سنترال المنطقة'], ['التجمع الخامس', 30.008, 31.428, 'بجوار البنك'], ['شبرا', 30.08, 31.245, 'أول الشارع جنب الصيدلية'], ['حلوان', 29.849, 31.334, 'قدام المدرسة']],
    streets: ['شارع عباس العقاد', 'شارع 9', 'شارع الحجاز', 'شارع التسعين', 'شارع شبرا', 'شارع راغب'],
    clients: [['شركة لمسة للتجارة', 'القاهرة'], ['عطور الندى', 'القاهرة'], ['بيت القهوة', 'الإسكندرية'], ['مصنع الرواد', 'دمياط'], ['ركن الطفل', 'القاهرة'], ['أثاث المدار', 'دمياط']],
    staff: ['محمد عبدالرحمن', 'هبة صلاح', 'سامح فؤاد'], drivers: ['محمود السيد', 'حسن رمضان', 'ياسر فتحي'], couriers: ['أحمد جمال', 'كريم عادل', 'مصطفى علي', 'عمرو حسين'],
    names: ['منى عبدالله', 'خالد إبراهيم', 'سارة محمود', 'يوسف طارق', 'نهى سمير', 'علاء حسن', 'دينا أشرف', 'مروان خالد', 'ريهام عصام', 'شريف نبيل', 'إيمان رضا', 'هاني فوزي'],
    phone: '0100000', plates: ['ط ن ر 4821', 'س ج ل 1937', 'ن ق ل 6605', 'م ص ر 3318'], freight: [18000, 65000], cod: [350, 2800], parcel: 65, exp: [['fuel', 6200], ['toll', 480], ['food', 300]], city2: 'الإسكندرية', vat: '',
  },
  SA: {
    company: 'دربك السعودية', city: 'الرياض', ports: ['جدة', 'الدمام'], other: ['جدة', 'الدمام', 'بريدة', 'أبها', 'تبوك'],
    areas: [['الملقا', 24.807, 46.61, 'بجوار الجامع'], ['العليا', 24.695, 46.683, 'خلف البرج'], ['النرجس', 24.838, 46.673, 'أمام الحديقة'], ['الياسمين', 24.823, 46.643, 'بجوار الصيدلية'], ['السليمانية', 24.704, 46.7, 'قريب من المدرسة'], ['حطين', 24.765, 46.6, 'مقابل البقالة']],
    streets: ['طريق أنس بن مالك', 'شارع العليا', 'طريق عثمان بن عفان', 'شارع التخصصي', 'شارع الأمير ممدوح', 'طريق الأمير محمد بن سعد'],
    clients: [['شركة لمسة للتجارة', 'جدة'], ['عطور الندى', 'الرياض'], ['بيت القهوة', 'الرياض'], ['مصنع الرواد', 'الدمام'], ['ركن الطفل', 'الرياض'], ['أثاث المدار', 'الدمام']],
    staff: ['سلطان العمري', 'ريم الشمري', 'سعد العنزي'], drivers: ['ماجد الحربي', 'سعود المالكي', 'نايف الرشيدي'], couriers: ['فهد القحطاني', 'تركي الشهري', 'بندر الدوسري', 'عمر عسيري'],
    names: ['نورة السبيعي', 'خالد الدوسري', 'سارة العتيبي', 'عبدالله المطيري', 'هند الغامدي', 'ياسر البقمي', 'منيرة الخالدي', 'بدر الزهراني', 'أمل الحارثي', 'فيصل القرني', 'لمى الشهراني', 'راشد التميمي'],
    phone: '050000', plates: ['أ ب ح 4821', 'د ر س 1937', 'ك ل م 6605', 'ن هـ و 3318'], freight: [2800, 9800], cod: [60, 480], parcel: 22, exp: [['fuel', 640], ['food', 90]], city2: 'جدة', vat: '300000000000003',
  },
};

// نقاط تقريبية على الطرق الرئيسية، لحركة الشاحنات التجريبية فقط
const ROADS = {
  'الإسكندرية|القاهرة': [[31.2, 29.92], [31.02, 29.8], [30.86, 29.93], [30.62, 30.17], [30.4, 30.42], [30.2, 30.7], [30.07, 30.98], [30.04, 31.24]],
  'أسيوط|القاهرة': [[27.18, 31.18], [27.56, 30.8], [28.1, 30.75], [28.65, 30.84], [29.07, 31.09], [29.34, 31.2], [29.7, 31.27], [30.04, 31.24]],
  'القاهرة|طنطا': [[30.04, 31.24], [30.18, 31.21], [30.46, 31.18], [30.56, 31.15], [30.79, 31]],
  'جدة|الرياض': [[21.49, 39.19], [21.43, 39.75], [21.27, 40.42], [22.1, 41.6], [22.72, 42.17], [23.5, 43.6], [24.05, 45.27], [24.47, 46.27], [24.71, 46.72]],
  'بريدة|الرياض': [[26.33, 43.97], [26.1, 44.1], [25.9, 45.35], [25.3, 45.95], [24.71, 46.72]],
  'الرياض|أبها': [[24.71, 46.72], [24.15, 47.3], [23.52, 46.84], [22.28, 46.73], [20.46, 45.57], [20.49, 44.8], [19.53, 43.5], [18.3, 42.73], [18.22, 42.5]],
};
const xy = ([lat, lng]) => ({ lat, lng });
function along(road, f) {
  const d = road.slice(1).map((p, i) => distance(xy(road[i]), xy(p))), all = d.reduce((a, b) => a + b, 0);
  let left = Math.max(0, Math.min(1, f)) * all, i = 0;
  while (i < d.length - 1 && left > d[i]) left -= d[i++];
  const k = left / d[i], a = road[i], b = road[i + 1];
  return { lat: a[0] + (b[0] - a[0]) * k, lng: a[1] + (b[1] - a[1]) * k, km: all / 1000, heading: Math.round((Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI + 360) % 360) };
}
const point = (p, speed, at) => ({ lat: p.lat, lng: p.lng, speed, heading: p.heading ?? null, accuracy: 8, battery: null, at });

function seed(db, G = require('./lib/gps').gps((sql) => db.prepare(sql))) {
  let x = 20261224;
  const rnd = () => ((x = (x * 48271) % 2147483647) - 1) / 2147483646;
  const pick = (a) => a[Math.floor(rnd() * a.length)], int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const run = (sql, ...a) => Number(db.prepare(sql).run(...a).lastInsertRowid);
  const ago = (h) => new Date(Date.now() - h * 36e5).toISOString();
  // كلمة سر عشوائية: الدخول للتجربة بزر فقط
  const pw = hashPassword(crypto.randomBytes(18).toString('hex'));
  const makeCompany = (cc) => {
    const d = DATA[cc], C = COUNTRIES[cc], [clat, clng] = C.cities[d.city], today = new Intl.DateTimeFormat('en-CA', { timeZone: C.tz }).format(new Date());
    const co = run('INSERT INTO companies (name, country, phone, vat_no, address, vat_rate, cod_limit, off_days, demo, created_at) VALUES (?,?,?,?,?,?,?,?,1,?)', d.company, cc, d.phone + '0000', d.vat, d.city, C.vat, C.codLimit, C.off, ago(2000));
    const wh = run('INSERT INTO warehouses (company_id, name, city, lat, lng) VALUES (?,?,?,?,?)', co, `مستودع ${d.city}`, d.city, clat, clng);
    const wh2 = run('INSERT INTO warehouses (company_id, name, city, lat, lng) VALUES (?,?,?,?,?)', co, `مستودع ${d.city2}`, d.city2, ...C.cities[d.city2]);
    const clients = d.clients.map(([n, city], i) => run('INSERT INTO clients (company_id, name, contact, phone, city, settle_days, created_at) VALUES (?,?,?,?,?,?,?)', co, n, pick(d.names), d.phone + (2000 + i), city, [7, 3, 7, 14, 3, 7][i], ago(1500)));
    let n = 100;
    const user = (role, name, o = {}) => run('INSERT INTO users (company_id, role, name, phone, password_hash, client_id, warehouse_id, areas, lat, lng, loc_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', co, role, name, d.phone + (n++ + 1000), pw, o.client || null, o.wh || null, o.areas || null, o.lat || null, o.lng || null, o.lat ? ago(0.1) : null, ago(1500));
    const admin = user('admin', d.staff[0]); user('ops', d.staff[1]); user('warehouse', d.staff[2], { wh }); user('client', pick(d.names), { client: clients[1] });
    const drivers = d.drivers.map((x) => user('driver', x));
    const couriers = d.couriers.map((x, i) => user('courier', x, { areas: d.areas.filter((_, k) => k % 4 === i).map((a) => a[0]).join('، '), lat: d.areas[i][1] + 0.004, lng: d.areas[i][2] + 0.003 }));
    const vehicles = d.plates.map((p, i) => run('INSERT INTO vehicles (company_id, plate, type, max_kg, owner, partner_name, license_exp, insurance_exp, inspection_exp, odometer, service_km) VALUES (?,?,?,?,?,?,?,?,?,?,?)', co, p, ['تريلا', 'جامبو', 'تريلا', 'دينا'][i], [25000, 9000, 25000, 5000][i], i === 2 ? 'partner' : 'own', i === 2 ? 'ناقل خارجي' : '', addDays(today, [210, 18, 300, 95][i]), addDays(today, [120, 160, 25, 240][i]), addDays(today, [80, 200, 150, 60][i]), [184200, 96350, 220100, 61800][i], [190000, 96500, 230000, 70000][i]));
    // سائق وشاحنة فاضيين، عشان الرحلة السريعة يبقى ليها اختيار جاهز
    user('driver', cc === 'EG' ? 'وليد شعبان' : 'عادل الزهراني');
    run('INSERT INTO vehicles (company_id, plate, type, max_kg, license_exp, insurance_exp, inspection_exp, odometer) VALUES (?,?,?,?,?,?,?,?)', co, cc === 'EG' ? 'ر ق د 7240' : 'ب ط س 7240', 'تريلا', 25000, addDays(today, 260), addDays(today, 260), addDays(today, 260), 41200);
    const rate = (service, client, city, base, kg, per, cod, ret) => run('INSERT INTO rates (company_id, service, client_id, city, base, included_kg, per_kg, cod_fee, return_fee) VALUES (?,?,?,?,?,?,?,?,?)', co, service, client, city, base * 100, kg, per * 100, cod * 100, ret * 100);
    rate('parcel', null, null, d.parcel * 1.5, 5, cc === 'EG' ? 8 : 2, cc === 'EG' ? 12 : 5, d.parcel * 0.6); rate('parcel', null, d.city, d.parcel, 5, cc === 'EG' ? 6 : 1, cc === 'EG' ? 10 : 4, d.parcel * 0.5);
    rate('freight', null, null, d.freight[0], 5000, cc === 'EG' ? 2 : 0.3, 0, d.freight[0] / 2); rate('container', null, null, d.freight[1], 26000, 0, 0, d.freight[1] / 2); rate('parcel', clients[1], d.city, d.parcel * 0.85, 5, 1, 3, d.parcel * 0.4);

    let seq = 20100;
    const ship = (o) => {
      seq++;
      const a = o.area || pick(d.areas), parcel = (o.service || 'parcel') === 'parcel', toCity = o.to || d.city;
      const s = { service: 'parcel', stage: 'warehouse', client: parcel ? pick([clients[1], clients[2], clients[4], clients[0]]) : pick([clients[0], clients[3], clients[5]]), h: 24, ...o };
      const hit = toCity === d.city && parcel, cod = parcel && s.cod !== 0 ? int(...d.cod) : 0, r = parcel ? (s.client === clients[1] ? d.parcel * 0.85 : hit ? d.parcel : d.parcel * 1.5) : s.service === 'container' ? d.freight[1] : d.freight[0] + int(0, 8) * 100;
      const docs = s.nodocs ? 0 : 1;
      const id = run(`INSERT INTO shipments (company_id, code, client_id, service, stage, flag, from_city, to_city, to_name, to_phone, to_area, to_street, landmark, nat_address, lat, lng, pieces, weight, content, acid_no, container_no, free_until,
        cod, price, cod_fee, return_fee, confirmed, otp, track, courier_id, trip_id, warehouse_id, attempts, paid_by, collected, handover_id, rating, created_at, closed_at) VALUES (${Array(39).fill('?').join(',')})`,
        co, `SH-${seq}`, s.client, s.service, s.stage, s.flag || null, s.from || d.city, toCity, s.name || (parcel ? pick(d.names) : `${pick(d.clients)[0]} - فرع ${toCity}`), d.phone + int(3000, 9999), hit ? a[0] : null, hit ? pick(d.streets) : null, cc === 'EG' && (docs || !parcel) ? a[3] : null,
        cc === 'SA' && docs && parcel ? `R${pick(['Q', 'H', 'K'])}${pick(['M', 'A', 'D'])}${pick(['A', 'B', 'C'])}${int(1000, 9999)}` : null, hit ? a[1] + (rnd() - 0.5) * 0.02 : null, hit ? a[2] + (rnd() - 0.5) * 0.02 : null,
        parcel ? int(1, 3) : int(8, 24), parcel ? int(1, 6) : s.weight || int(1500, 5000), parcel ? pick(['ملابس', 'عطور', 'أدوات منزلية', 'إكسسوارات']) : pick(['أثاث', 'مواد غذائية', 'أجهزة']),
        cc === 'EG' && s.service === 'container' && docs ? `${int(100000000, 999999999)}${int(1000000000, 9999999999)}` : null, s.service === 'container' ? `MSKU${int(1000000, 9999999)}` : null, s.service === 'container' ? addDays(today, s.free ?? 9) : null,
        cod * 100, Math.round(r * 100), cod ? (cc === 'EG' ? 1000 : 400) : 0, Math.round(r * 50), s.confirmed ?? (rnd() < 0.7 ? 1 : 0), String(int(1000, 9999)), crypto.randomBytes(9).toString('base64url'),
        s.courier || null, s.trip || null, ['warehouse', 'courier', 'delivered', 'returned'].includes(s.stage) && parcel ? wh : null, s.attempts || 0, s.stage === 'delivered' && cod ? s.paid || 'cash' : null, s.stage === 'delivered' ? cod * 100 : 0, s.handover || null, s.stage === 'delivered' && rnd() < 0.5 ? pick([5, 5, 5, 4, 4, 3]) : null, ago(s.h), s.closed !== undefined ? ago(s.closed) : null);
      const ev = (kind, h, note) => run('INSERT INTO events (company_id, shipment_id, kind, note, user_id, at) VALUES (?,?,?,?,?,?)', co, id, kind, note || null, admin, ago(h));
      ev('created', s.h);
      if (['warehouse', 'courier', 'delivered', 'returned'].includes(s.stage) && parcel) ev('received', s.h * 0.7, `مستودع ${d.city}`);
      if (s.courier) ev('assigned', s.stage === 'delivered' ? s.closed + 4 : 3, '');
      if (s.stage === 'delivered') ev('delivered', s.closed);
      if (s.stage === 'returned') ev('returned', s.closed);
      return { id, cod: cod * 100 };
    };
    // آخر 30 يوم: شحنات انتهت، وعهدتها اتورّدت
    const old = couriers.map((c) => ({ c, sum: 0, ids: [] }));
    for (let i = 0; i < 260; i++) {
      const k = int(0, 3), closed = 26 + rnd() * 24 * 28, back = rnd() < 0.09;
      const s = ship({ stage: back ? 'returned' : 'delivered', courier: couriers[k], h: closed + int(20, 60), closed, attempts: back ? 3 : rnd() < 0.12 ? 1 : 0, paid: rnd() < 0.3 ? C.payments[1] : 'cash' });
      if (!back && db.prepare('SELECT paid_by FROM shipments WHERE id = ?').get(s.id).paid_by === 'cash') { old[k].sum += s.cod; old[k].ids.push(s.id); }
      if (back || rnd() < 0.12) run('INSERT INTO attempts (company_id, shipment_id, courier_id, reason, distance, suspicious, at) VALUES (?,?,?,?,?,?,?)', co, s.id, couriers[k], pick(['noanswer', 'noanswer', 'refused', 'postponed', 'address']), int(20, 300), 0, ago(closed + 5));
    }
    for (const o of old) { const h = run('INSERT INTO cash_handovers (company_id, courier_id, expected, amount, user_id, note, at) VALUES (?,?,?,?,?,?,?)', co, o.c, o.sum, o.sum, admin, '', ago(25)); for (const i of o.ids) db.prepare('UPDATE shipments SET handover_id = ? WHERE id = ?').run(h, i); }
    // تسويات سابقة: كل ما مر عليه أكثر من مدة تسوية التاجر اتحوّل له
    let inv = 0;
    for (const [i, days] of [[0, 9], [1, 6], [2, 6], [4, 2]]) {
      const rows = db.prepare("SELECT id, collected, price + cod_fee fee FROM shipments WHERE client_id = ? AND stage = 'delivered' AND closed_at < ? AND cod > 0").all(clients[i], ago(days * 24));
      const cod = rows.reduce((t, r) => t + r.collected, 0), fees = rows.reduce((t, r) => t + r.fee, 0), v = Math.round(fees * C.vat / 100), at = ago(days * 24 - 2);
      const no = run("INSERT INTO invoices (company_id, client_id, no, subtotal, vat, total, vat_rate, status, kind, issued_at, paid_at) VALUES (?,?,?,?,?,?,?,'paid','settlement',?,?)", co, clients[i], `INV-${String(++inv).padStart(5, '0')}`, fees, v, fees + v, C.vat, at, at);
      const st = run("INSERT INTO settlements (company_id, client_id, invoice_id, cod, fees, net, count, status, ref, created_at, paid_at) VALUES (?,?,?,?,?,?,?,'paid',?,?,?)", co, clients[i], no, cod, fees + v, cod - fees - v, rows.length, `TRF-${int(10000, 99999)}`, at, at);
      for (const r of rows) db.prepare('UPDATE shipments SET settlement_id = ?, invoice_id = ? WHERE id = ?').run(st, no, r.id);
    }
    db.prepare('UPDATE companies SET inv_seq = ? WHERE id = ?').run(inv, co);
    // اليوم
    for (let i = 0; i < 34; i++) ship({ stage: 'delivered', courier: couriers[i % 4], h: int(26, 50), closed: 0.2 + rnd() * 2.5, paid: rnd() < 0.35 ? C.payments[1] : 'cash' });
    for (let i = 0; i < 38; i++) ship({ stage: 'courier', courier: couriers[i % 4], area: d.areas[(i % 4 + (i % 8 > 3 ? 4 : 0)) % 6], h: int(20, 48), confirmed: 1 });
    for (let i = 0; i < 3; i++) {
      const s = ship({ stage: 'courier', courier: couriers[i], flag: 'failed', attempts: 1, h: 40 });
      run('INSERT INTO attempts (company_id, shipment_id, courier_id, reason, distance, suspicious, at) VALUES (?,?,?,?,?,?,?)', co, s.id, couriers[i], 'noanswer', [6200, 60, 45][i], i === 0 ? 1 : 0, ago(1.5));
      run("INSERT INTO events (company_id, shipment_id, kind, note, user_id, at) VALUES (?,?,'failed','noanswer',?,?)", co, s.id, couriers[i], ago(1.5));
    }
    for (let i = 0; i < 26; i++) ship({ stage: 'warehouse', h: int(4, 30), nodocs: i > 23 });
    for (let i = 0; i < 9; i++) ship({ stage: 'source', h: int(1, 8), confirmed: i % 2 });
    for (let i = 0; i < 5; i++) ship({ service: 'container', stage: 'source', from: pick(d.ports), to: d.city, h: int(30, 90), free: [2, 6, 9, 11, 14][i], nodocs: i === 1, cod: 0 });
    for (let i = 0; i < 5; i++) ship({ service: 'freight', stage: 'source', from: i < 2 ? d.city : pick(d.ports), to: i < 2 ? d.ports[0] : d.city, h: int(3, 20) });
    // رحلات على الطريق
    const trip = (i, from, to, status, dep, eta) => {
      const [A, B] = [C.cities[from], C.cities[to]], km = Math.round(Math.hypot(A[0] - B[0], (A[1] - B[1]) * 0.9) * 111 * 1.2);
      const t = run('INSERT INTO trips (company_id, code, driver_id, vehicle_id, from_city, to_city, warehouse_id, status, km, waybill_no, partner_cost, eta, departed_at, arrived_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', co, `TR-${101 + i}`, drivers[i % 3], vehicles[i % 4], from, to, to === d.city ? wh : null, status, km, cc === 'SA' ? `WB-${int(100000, 999999)}` : null, i % 4 === 2 ? d.freight[0] * 55 : 0, ago(-eta), status === 'planned' ? null : ago(dep), status === 'done' ? ago(-eta) : null, ago(dep + 5));
      for (let k = 0; k < 3; k++) {
        const s = ship({ service: k === 0 && d.ports.includes(from) ? 'container' : 'freight', from, to, stage: status === 'road' ? 'road' : status === 'done' ? 'delivered' : 'source', trip: t, weight: Math.round([25000, 9000, 25000, 5000][i % 4] * (0.2 + rnd() * 0.12)), h: dep + 12, closed: status === 'done' ? -eta : undefined });
        run("INSERT INTO events (company_id, shipment_id, kind, note, user_id, at) VALUES (?,?,'loaded',?,?,?)", co, s.id, `TR-${101 + i}`, admin, ago(dep + 1));
        if (status !== 'planned') run("INSERT INTO events (company_id, shipment_id, kind, note, user_id, at) VALUES (?,?,'departed',?,?,?)", co, s.id, `${from} ← ${to}`, admin, ago(dep));
      }
      if (status !== 'planned') for (const [k, v] of d.exp) run('INSERT INTO trip_expenses (company_id, trip_id, kind, amount, note, user_id, at) VALUES (?,?,?,?,?,?,?)', co, t, k, Math.round(v * (0.7 + rnd() * 0.6)) * 100, '', drivers[i % 3], ago(dep - 1));
      return t;
    };
    trip(0, d.other[1], d.city, 'done', 90, -80); trip(1, d.city, d.other[0], 'done', 70, -60); trip(2, d.ports[0], d.city, 'done', 50, -40);
    const [r1, r2, r3] = cc === 'EG' ? [[2, 1.2], [3, 2.6], [4, -1.5]] : [[8, 5], [2, 2.8], [22, -1.5]];
    const live = [trip(3, d.ports[0], d.city, 'road', ...r1), trip(4, d.other[2], d.city, 'road', ...r2), trip(5, d.city, d.other[3], 'road', ...r3)];
    const plan = trip(6, d.city, d.other[1], 'planned', 0, 16);
    ship({ service: 'container', stage: 'source', from: d.ports[0], h: 2, free: 12 }); ship({ stage: 'courier', courier: couriers[3], area: d.areas[3], h: 3, confirmed: 1 }); ship({ stage: 'delivered', courier: couriers[0], h: 26, closed: 0.1 }); ship({ stage: 'warehouse', h: 2, confirmed: 1 });
    // بلاغ من الطريق، وطلبات كتبها عميل بنفسه من رابطه
    const [plat, plng] = C.cities[d.city];
    run("INSERT INTO problems (company_id, user_id, trip_id, kind, note, lat, lng, at) VALUES (?,?,?,'traffic',?,?,?,?)", co, couriers[1], null, 'الطريق مقفول وهتأخر نص ساعة', plat + 0.02, plng + 0.02, ago(0.2));
    run('INSERT INTO order_links (client_id, company_id, key) VALUES (?,?,?)', clients[1], co, crypto.randomBytes(12).toString('base64url'));
    for (let i = 0; i < 3; i++) run('INSERT INTO requests (company_id, client_id, data, created_at) VALUES (?,?,?,?)', co, clients[1], JSON.stringify({ to_name: d.names[i + 5], to_phone: d.phone + (8100 + i), to_city: d.city, to_area: d.areas[i][0], to_street: d.streets[i], landmark: d.areas[i][3], nat_address: cc === 'SA' ? `RHDA${3120 + i}` : null, cod: int(...d.cod), content: 'عطور' }), ago(1 - i * 0.2));
    // المخزون والطلبات
    const items = [['عطر الندى 100 مل', 1], ['عطر الندى 50 مل', 1], ['بخور فاخر', 1], ['قهوة مختصة 250 جم', 2], ['قهوة مختصة 1 كجم', 2], ['لعبة تركيب', 4]].map(([name, c], i) => run('INSERT INTO items (company_id, client_id, name, barcode, min_qty) VALUES (?,?,?,?,?)', co, clients[c], name, `62200000${cc === 'EG' ? 1 : 2}${100 + i}`, 40));
    items.forEach((it, i) => { for (let k = 0; k < 2; k++) run('INSERT INTO stock (company_id, item_id, warehouse_id, bin, lot, expiry, qty) VALUES (?,?,?,?,?,?,?)', co, it, wh, `${'ABC'[i % 3]}-${10 + i}-0${k + 1}`, i < 5 ? `L${k + 1}` : '', i < 5 ? addDays(today, 20 + k * 150 + i * 12) : null, i === 2 ? 12 : int(30, 160)); });
    const a = d.areas;
    [[1, [0, 2]], [1, [1]], [2, [3, 4]], [4, [5]]].forEach(([c, its], i) => {
      const o = run('INSERT INTO orders (company_id, client_id, warehouse_id, code, dest, created_at) VALUES (?,?,?,?,?,?)', co, clients[c], wh, `ORD-${1001 + i}`, JSON.stringify({ to_name: d.names[i], to_phone: d.phone + (7000 + i), to_city: d.city, to_area: a[i][0], to_street: d.streets[i], landmark: a[i][3], nat_address: cc === 'SA' ? `RQMA${4821 + i}` : null, cod: int(...d.cod), weight: 2 }), ago(3 - i * 0.5));
      its.forEach((k) => run('INSERT INTO order_lines (order_id, item_id, qty) VALUES (?,?,?)', o, items[k], int(1, 3)));
    });
    const any = db.prepare("SELECT id, client_id FROM shipments WHERE company_id = ? AND stage = 'returned' LIMIT 2").all(co);
    any.forEach((s, i) => run('INSERT INTO tickets (company_id, shipment_id, client_id, source, text, due, created_at) VALUES (?,?,?,?,?,?,?)', co, s.id, s.client_id, 'receiver', ['الشحنة وصلت متأخرة يومين', 'الكرتونة وصلت مفتوحة'][i], addDays(today, 1 + i * 4), ago(130 - i * 90)));
    db.prepare('UPDATE companies SET seq = ? WHERE id = ?').run(seq, co);
    // بلتات: على الطريق، ونص محمّلة، ومجمّعة طرود، ومخزنة
    let plt = 1000;
    const pallet = (kind, status, o = {}) => { const code = `PLT-${++plt}`, id = run('INSERT INTO pallets (company_id, code, kind, shipment_id, no, total, status, warehouse_id, bin, trip_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', co, code, kind, o.ship || null, o.no || null, o.total || null, status, o.wh || null, o.bin || null, o.trip || null, ago(6)); run("INSERT INTO pallet_moves (company_id, pallet_id, kind, note, user_id, at) VALUES (?,?,'created',?,?,?)", co, id, o.bin || null, admin, ago(6)); return { id, code }; };
    const loadsOf = (t) => db.prepare('SELECT id FROM shipments WHERE trip_id = ? ORDER BY id').all(t);
    for (const t of live) for (const x of loadsOf(t)) { const n = int(4, 8); db.prepare('UPDATE shipments SET pieces = ? WHERE id = ?').run(n, x.id); for (let i = 1; i <= n; i++) pallet('load', 'road', { ship: x.id, no: i, total: n, trip: t }); }
    loadsOf(plan).forEach((x, k) => { db.prepare('UPDATE shipments SET pieces = 6 WHERE id = ?').run(x.id); for (let i = 1; i <= 6; i++) { const on = k === 0 || (k === 1 && i <= 4); pallet('load', on ? 'loaded' : 'open', { ship: x.id, no: i, total: 6, trip: on ? plan : null }); } });
    const mix = pallet('mixed', 'stored', { wh, bin: 'D-01-01' }); pallet('mixed', 'open', { wh });
    for (const x of db.prepare("SELECT id, code FROM shipments WHERE company_id = ? AND stage = 'warehouse' AND service = 'parcel' ORDER BY id LIMIT 6").all(co)) { db.prepare('UPDATE shipments SET pallet_id = ? WHERE id = ?').run(mix.id, x.id); run("INSERT INTO pallet_moves (company_id, pallet_id, kind, note, user_id, at) VALUES (?,?,'added',?,?,?)", co, mix.id, x.code, admin, ago(3)); }
    [0, 0, 3, 4].forEach((k, i) => { const bin = `P-0${i + 1}-01`, p = pallet('stock', 'stored', { wh, bin }); run('INSERT INTO stock (company_id, item_id, warehouse_id, bin, lot, expiry, pallet, qty) VALUES (?,?,?,?,?,?,?,?)', co, items[k], wh, bin, 'L9', addDays(today, 420), p.code, 240); });
    db.prepare('UPDATE companies SET plt_seq = ? WHERE id = ?').run(plt, co);
    // أثر حركة الشاحنات من وقت التحرك حتى الآن. الثالثة واقفة على الطريق
    live.forEach((tid, i) => {
      const t = db.prepare('SELECT * FROM trips WHERE id = ?').get(tid), road = ROADS[`${t.from_city}|${t.to_city}`], v = { id: t.vehicle_id }, a = Date.parse(t.departed_at), b = Date.parse(t.eta), end = i === 2 ? Date.now() - 95 * 6e4 : Date.now(), stop = 0.78;
      const n = 160; for (let k = 0; k <= n; k++) { const at = a + (end - a) * k / n, f = i === 2 ? stop * k / n : (at - a) / (b - a), p = along(road, f); G.record(co, { vehicle: v }, point(p, i === 2 ? (k === n ? 0 : 74) : Math.round(p.km / ((b - a) / 36e5) + Math.sin(k) * 9), new Date(at)), 'sim'); }
      if (i === 2) for (let k = 9; k >= 0; k--) G.record(co, { vehicle: v }, point(along(road, stop), 0, new Date(Date.now() - k * 10 * 6e4)), 'sim');
    });
    for (const v of db.prepare("SELECT id FROM vehicles WHERE company_id = ?").all(co).map((x) => x.id)) if (!db.prepare('SELECT loc_at FROM vehicles WHERE id = ?').get(v).loc_at) G.record(co, { vehicle: { id: v } }, point({ lat: clat + 0.012, lng: clng + 0.01 }, 0, new Date()), 'sim');
    // شغل كل دور: حسابات الوظائف، والعمولات، والسلف، والفحص، والصيانة، ومواعيد المخزن، والتخليص
    const eg = cc === 'EG', up = (sql, ...x) => db.prepare(sql).run(...x), job = (role, j, name, o) => { const u = user(role, name, o); up('UPDATE users SET job = ? WHERE id = ?', j, u); return u; };
    const N = eg ? ['طارق منصور', 'وائل زكي', 'نجلاء فتحي', 'مي صبري', 'رأفت سليم', 'ممدوح شاكر'] : ['ناصر الشهراني', 'سامي الحربي', 'هدى العنزي', 'أروى القحطاني', 'صالح العمري', 'وليد الغامدي'];
    job('ops', 'dispatch', N[0]); const boss = job('warehouse', 'whmanager', N[1], { wh }); const acc = job('ops', 'accounts', N[2]); job('ops', 'support', N[3]); job('ops', 'fleet', N[4]); job('ops', 'customs', N[5]);
    const picker = db.prepare("SELECT id FROM users WHERE company_id = ? AND role = 'warehouse' AND job IS NULL").get(co).id, allDrivers = db.prepare("SELECT id FROM users WHERE company_id = ? AND role = 'driver' ORDER BY id").all(co).map((r) => r.id), M = (v) => Math.round(v * (eg ? 10 : 1)) * 100;
    up("UPDATE users SET fee = ? WHERE company_id = ? AND role = 'courier'", eg ? 1500 : 500, co); up("UPDATE users SET fee = ? WHERE company_id = ? AND role = 'driver'", eg ? 60000 : 15000, co);
    allDrivers.forEach((u, i) => { up('UPDATE users SET license_exp = ? WHERE id = ?', addDays(today, [220, 14, 400, 120][i]), u); const spent = db.prepare('SELECT COALESCE(SUM(amount),0) v FROM trip_expenses WHERE user_id = ?').get(u).v; if (i < 3) run('INSERT INTO advances (company_id, user_id, amount, note, by_id, at) VALUES (?,?,?,?,?,?)', co, u, i === 1 ? Math.max(0, spent - M(40)) : spent + M(90 + i * 35), 'سلفة رحلات', acc, ago(100)); });
    couriers.forEach((u) => run('INSERT INTO payouts (company_id, user_id, count, amount, by_id, at) VALUES (?,?,?,?,?,?)', co, u, 58, 58 * (eg ? 1500 : 500), acc, ago(24 * 9)));
    up("UPDATE shipments SET accepted = 1 WHERE company_id = ? AND stage = 'courier' AND (courier_id <> ? OR flag IS NOT NULL OR id % 2 = 0)", co, couriers[0]);
    up("UPDATE shipments SET pieces = 3 WHERE company_id = ? AND stage = 'courier' AND service = 'parcel' AND (courier_id = ? OR id % 3 <> 1)", co, couriers[0]);
    up("UPDATE shipments SET client_id = (SELECT client_id FROM users WHERE company_id = ? AND role = 'client' ORDER BY id LIMIT 1) WHERE id IN (SELECT id FROM shipments WHERE company_id = ? AND flag = 'failed' AND stage IN ('courier','warehouse') ORDER BY id LIMIT 2)", co, co);
    [[4, 12, null, 'new'], [1, 25, null, 'new'], [2, 8, couriers[0], 'assigned'], [0, 15, couriers[1], 'done']].forEach(([c, cnt, k, st], i) => run('INSERT INTO pickups (company_id, client_id, day, count, place, note, courier_id, status, got, at, done_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', co, clients[c], today, cnt, `${d.areas[i][0]}، ${d.streets[i]}`, i === 1 ? 'كراتين كبيرة' : '', k, st, st === 'done' ? 15 : null, ago(4), st === 'done' ? ago(1) : null));
    const vs = db.prepare('SELECT id, odometer FROM vehicles WHERE company_id = ? ORDER BY id').all(co);
    [[1, 'service', 'صيانة دورية قربت', null], [3, 'tires', 'كاوتش خلفي متآكل', null], [0, 'oil', '', 320], [2, 'brakes', 'تغيير تيل', 540], [1, 'battery', '', 210]].forEach(([v, kind, note, cost], i) => run('INSERT INTO repairs (company_id, vehicle_id, kind, note, cost, odometer, status, at, done_at) VALUES (?,?,?,?,?,?,?,?,?)', co, vs[v].id, kind, note, cost ? M(cost) : 0, cost ? vs[v].odometer - 4000 : null, cost ? 'done' : 'open', ago(30 + i * 200), cost ? ago(28 + i * 180) : null));
    run('INSERT INTO checks (company_id, trip_id, vehicle_id, user_id, bad, stop, note, at) VALUES (?,?,?,?,?,?,?,?)', co, live[0], vs[3].id, drivers[0], '', 0, '', ago(5)); run('INSERT INTO checks (company_id, trip_id, vehicle_id, user_id, bad, stop, note, at) VALUES (?,?,?,?,?,?,?,?)', co, live[1], vs[0].id, drivers[1], 'mirrors', 0, 'شرخ في مراية اليمين', ago(6));
    up('UPDATE trips SET load_in = ? WHERE id = ?', ago(2.2), plan);
    up('UPDATE warehouses SET shelves = 24 WHERE id = ?', wh);
    [['in', '09:00', 'مصنع الرواد', d.plates[2], 'done'], ['in', '11:30', 'بيت القهوة', '', 'arrived'], ['out', '14:00', d.company, d.plates[0], 'booked'], ['in', '16:30', 'عطور الندى', '', 'booked']].forEach(([kind, time, name, plate, st]) => run('INSERT INTO docks (company_id, warehouse_id, kind, day, time, who, plate, status, at, arrived_at, done_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', co, wh, kind, today, time, name, plate, st, ago(20), st === 'booked' ? null : ago(st === 'done' ? 3 : 0.6), st === 'done' ? ago(2.1) : null));
    run("INSERT INTO wtasks (company_id, warehouse_id, kind, text, user_id, by_id, at) VALUES (?,?,'other',?,?,?,?)", co, wh, 'رتّب كراتين المرتجعات جنب الباب', picker, boss, ago(3));
    for (const s of db.prepare("SELECT id FROM stock WHERE warehouse_id = ? AND pallet = '' ORDER BY bin LIMIT 2").all(wh)) run("INSERT INTO wtasks (company_id, warehouse_id, kind, stock_id, by_id, at) VALUES (?,?,'count',?,?,?)", co, wh, s.id, boss, ago(3));
    [[1, 'IN-101', [[0, 120], [1, 80]]], [2, 'IN-102', [[3, 60]]]].forEach(([c, code, ls]) => { const b = run('INSERT INTO inbound (company_id, client_id, warehouse_id, code, day, at) VALUES (?,?,?,?,?,?)', co, clients[c], wh, code, today, ago(20)); for (const [it, cnt] of ls) run('INSERT INTO inbound_lines (company_id, inbound_id, item_id, qty, got) VALUES (?,?,?,?,?)', co, b, items[it], cnt, 0); });
    items.forEach((it, i) => { for (let k = 0; k < 4; k++) run("INSERT INTO stock_moves (company_id, item_id, warehouse_id, bin, qty, kind, note, user_id, at) VALUES (?,?,?,?,?,'pick',?,?,?)", co, it, wh, `${'ABC'[i % 3]}-${10 + i}-01`, -int(4, 14), 'طلب', picker, ago(k ? k * 90 : 1.5)); }); run("INSERT INTO stock_moves (company_id, item_id, warehouse_id, bin, qty, kind, note, user_id, at) VALUES (?,?,?,?,?,'damage',?,?,?)", co, items[0], wh, 'A-10-01', -3, 'مكسور وقت التفريغ', picker, ago(26));
    [['rent', 900, 0], ['salary', 2600, 0], ['packing', 140, 1], ['power', 95, 2], ['office', 60, 2]].forEach(([kind, v, back]) => run('INSERT INTO costs (company_id, kind, amount, note, day, by_id, at) VALUES (?,?,?,?,?,?,?)', co, kind, M(v), '', addDays(today, Math.max(-back, 1 - Number(today.slice(8)))), acc, ago(24)));
    // فواتير نقل مستحقة بأعمار مختلفة
    [[3, 72], [5, 41], [0, 12]].forEach(([c, days]) => { const rows = db.prepare("SELECT id, price FROM shipments WHERE client_id = ? AND stage = 'delivered' AND cod = 0 AND invoice_id IS NULL ORDER BY id LIMIT 3").all(clients[c]); if (!rows.length) return; const sub = rows.reduce((a, r) => a + r.price, 0), v = Math.round(sub * C.vat / 100), no = run("INSERT INTO invoices (company_id, client_id, no, subtotal, vat, total, vat_rate, status, kind, issued_at) VALUES (?,?,?,?,?,?,?,'due','invoice',?)", co, clients[c], `INV-${String(++inv).padStart(5, '0')}`, sub, v, sub + v, C.vat, ago(days * 24)); for (const r of rows) up('UPDATE shipments SET invoice_id = ? WHERE id = ?', no, r.id); }); up('UPDATE companies SET inv_seq = ? WHERE id = ?', inv, co);
    const docs = eg ? ['bl', 'invoice', 'packing', 'origin', 'form4'] : ['bl', 'invoice', 'packing', 'origin', 'saber'];
    db.prepare("SELECT id, acid_no FROM shipments WHERE company_id = ? AND service = 'container' AND stage = 'source' ORDER BY free_until").all(co).forEach((s, i) => { const full = i % 3 !== 0 && (s.acid_no || !eg); run('INSERT INTO clearance (shipment_id, company_id, step, docs, duties, day_fee, at) VALUES (?,?,?,?,?,?,?)', s.id, co, !full ? 'arrived' : ['docs', 'inspection', 'duties'][i % 3], (full ? docs : docs.slice(0, 2 + i % 2)).join(','), full && i % 3 === 2 ? M(480) : 0, M(eg ? 25 : 30), ago(20)); });
    up("UPDATE shipments SET free_until = ? WHERE id = (SELECT id FROM shipments WHERE company_id = ? AND service = 'container' AND stage = 'source' ORDER BY free_until LIMIT 1)", addDays(today, -2), co);
    // أوراق النقل: ترخيص الشركة وبطاقات تشغيل الشاحنات
    db.prepare('UPDATE companies SET lic_no = ?, lic_exp = ? WHERE id = ?').run(cc === 'EG' ? '104-2219' : '70-88214', addDays(today, 240), co);
    db.prepare('SELECT id FROM vehicles WHERE company_id = ? ORDER BY id').all(co).forEach((v, i) => db.prepare('UPDATE vehicles SET card_exp = ? WHERE id = ?').run(addDays(today, [190, 22, 260, 140, 300][i]), v.id));
    // ترتيب المحطات
    for (const c of couriers) db.prepare("SELECT id FROM shipments WHERE courier_id = ? AND stage = 'courier' ORDER BY to_area, lat").all(c).forEach((s, i) => db.prepare('UPDATE shipments SET stop_no = ? WHERE id = ?').run(i + 1, s.id));
    // مسار المناديب اليوم بين العناوين اللي سلّموها
    for (const c of couriers) {
      const done = db.prepare("SELECT lat, lng, closed_at FROM shipments WHERE courier_id = ? AND stage = 'delivered' AND closed_at > ? AND lat IS NOT NULL ORDER BY closed_at").all(c, ago(3));
      let prev = { lat: clat, lng: clng, t: Date.now() - 2.9 * 36e5 };
      for (const x of done) { const t = Date.parse(x.closed_at); for (let k = 1; k <= 6; k++) G.record(co, { user: { id: c } }, point({ lat: prev.lat + (x.lat - prev.lat) * k / 6, lng: prev.lng + (x.lng - prev.lng) * k / 6 }, k === 6 ? 0 : 32, new Date(prev.t + (t - prev.t) * k / 6)), 'sim'); prev = { ...x, t }; }
      G.record(co, { user: { id: c } }, point(prev, 18, new Date()), 'sim');
    }
  };
  db.exec('BEGIN');
  try { makeCompany('EG'); makeCompany('SA'); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// حركة تجريبية كل 10 ثواني. أي شاحنة أو مندوب بيبعت موقع حقيقي لا تلمسه المحاكاة
function tick(db, G) {
  const q = (sql) => db.prepare(sql), busy = (r) => r.loc_src && r.loc_src !== 'sim' && Date.now() - Date.parse(r.loc_at) < 10 * 6e4;
  for (const t of q("SELECT t.*, v.loc_src, v.loc_at, v.speed FROM trips t JOIN vehicles v ON v.id = t.vehicle_id JOIN companies c ON c.id = t.company_id WHERE c.demo = 1 AND t.status = 'road'").all()) {
    const road = ROADS[`${t.from_city}|${t.to_city}`]; if (!road || busy(t)) continue;
    let a = Date.parse(t.departed_at), b = Date.parse(t.eta), f = (Date.now() - a) / (b - a);
    if (f > 1) { const last = q('SELECT lat, lng FROM vehicles WHERE id = ?').get(t.vehicle_id); G.record(t.company_id, { vehicle: { id: t.vehicle_id } }, point(last, 0, new Date()), 'sim'); continue; }
    if (f > 0.95) { // وصلت تقريباً: تبدأ الطريق من الأول عشان التجربة تفضل حية
      const len = b - a; a = Date.now() - len * 0.1; b = a + len; f = 0.1;
      q('DELETE FROM positions WHERE trip_id = ?').run(t.id); q('UPDATE trips SET departed_at = ?, eta = ? WHERE id = ?').run(new Date(a).toISOString(), new Date(b).toISOString(), t.id);
    }
    const p = along(road, f); G.record(t.company_id, { vehicle: { id: t.vehicle_id } }, point(p, Math.round(p.km / ((b - a) / 36e5) + Math.sin(Date.now() / 6e4) * 7), new Date()), 'sim');
  }
  for (const u of q("SELECT u.* FROM users u JOIN companies c ON c.id = u.company_id WHERE c.demo = 1 AND u.role = 'courier' AND u.active = 1 AND u.lat IS NOT NULL").all()) {
    if (busy(u)) continue;
    const next = q("SELECT lat, lng FROM shipments WHERE courier_id = ? AND stage = 'courier' AND flag IS NULL AND lat IS NOT NULL ORDER BY stop_no LIMIT 1").get(u.id), d = next ? distance(u, next) : 0, k = d > 120 ? 60 / d : 0;
    G.record(u.company_id, { user: u }, point(next ? { lat: u.lat + (next.lat - u.lat) * k, lng: u.lng + (next.lng - u.lng) * k } : u, k ? 22 : 0, new Date()), 'sim');
  }
}
function wipe(db) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  db.exec('PRAGMA foreign_keys = OFF; BEGIN');
  try {
    db.exec('DELETE FROM order_lines WHERE order_id IN (SELECT id FROM orders WHERE company_id IN (SELECT id FROM companies WHERE demo = 1)); DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE company_id IN (SELECT id FROM companies WHERE demo = 1));');
    for (const t of tables) if (db.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === 'company_id')) db.exec(`DELETE FROM ${t} WHERE company_id IN (SELECT id FROM companies WHERE demo = 1)`);
    db.exec('DELETE FROM companies WHERE demo = 1; COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; } finally { db.exec('PRAGMA foreign_keys = ON'); }
}
// الشركات التجريبية ترجع لحالتها الأولى كل يوم. الشركات الحقيقية لا تتأثر
function keepFresh(db, G) {
  const check = () => {
    const c = db.prepare('SELECT MIN(created_at) d FROM companies WHERE demo = 1').get().d, age = c ? (Date.now() - Date.parse(c)) / 36e5 - 2000 : Infinity;
    if (age > 30 || (age > 12 && new Date().getUTCHours() === 2)) { if (c) wipe(db); seed(db, G); }
  };
  check(); setInterval(() => { try { check(); } catch (e) { console.error(e); } }, 6e5).unref();
  setInterval(() => { try { tick(db, G); } catch (e) { console.error(e); } }, 10000).unref();
}

if (require.main === module) {
  const db = require('./db').open();
  if (db.prepare('SELECT 1 FROM companies LIMIT 1').get()) { console.log('قاعدة البيانات فيها بيانات بالفعل، لم يتغير شيء'); process.exit(0); }
  seed(db); console.log('تمت إضافة البيانات التجريبية. شغّل البرنامج بـ DEMO=1');
}
module.exports = { seed, tick, wipe, keepFresh };
