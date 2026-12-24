// بيانات تجريبية: شركة في مصر وشركة في السعودية. كل الأسماء والأرقام وهمية.
const { crypto, hashPassword, addDays } = require('./lib/util');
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

function seed(db) {
  let x = 20261224;
  const rnd = () => ((x = (x * 48271) % 2147483647) - 1) / 2147483646;
  const pick = (a) => a[Math.floor(rnd() * a.length)], int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const run = (sql, ...a) => Number(db.prepare(sql).run(...a).lastInsertRowid);
  const ago = (h) => new Date(Date.now() - h * 36e5).toISOString();
  // كلمة سر عشوائية: الدخول للتجربة بزر فقط
  const pw = hashPassword(crypto.randomBytes(18).toString('hex'));
  const makeCompany = (cc) => {
    const d = DATA[cc], C = COUNTRIES[cc], [clat, clng] = C.cities[d.city], today = new Intl.DateTimeFormat('en-CA', { timeZone: C.tz }).format(new Date());
    const co = run('INSERT INTO companies (name, country, phone, vat_no, address, vat_rate, cod_limit, demo, created_at) VALUES (?,?,?,?,?,?,?,1,?)', d.company, cc, d.phone + '0000', d.vat, d.city, C.vat, C.codLimit, ago(2000));
    const wh = run('INSERT INTO warehouses (company_id, name, city, lat, lng) VALUES (?,?,?,?,?)', co, `مستودع ${d.city}`, d.city, clat, clng);
    const wh2 = run('INSERT INTO warehouses (company_id, name, city, lat, lng) VALUES (?,?,?,?,?)', co, `مستودع ${d.city2}`, d.city2, ...C.cities[d.city2]);
    const clients = d.clients.map(([n, city], i) => run('INSERT INTO clients (company_id, name, contact, phone, city, settle_days, created_at) VALUES (?,?,?,?,?,?,?)', co, n, pick(d.names), d.phone + (2000 + i), city, [7, 3, 7, 14, 3, 7][i], ago(1500)));
    let n = 100;
    const user = (role, name, o = {}) => run('INSERT INTO users (company_id, role, name, phone, password_hash, client_id, warehouse_id, areas, lat, lng, loc_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', co, role, name, d.phone + (n++ + 1000), pw, o.client || null, o.wh || null, o.areas || null, o.lat || null, o.lng || null, o.lat ? ago(0.1) : null, ago(1500));
    const admin = user('admin', d.staff[0]); user('ops', d.staff[1]); user('warehouse', d.staff[2], { wh }); user('client', pick(d.names), { client: clients[1] });
    const drivers = d.drivers.map((x) => user('driver', x));
    const couriers = d.couriers.map((x, i) => user('courier', x, { areas: d.areas.filter((_, k) => k % 4 === i).map((a) => a[0]).join('، '), lat: d.areas[i][1] + 0.004, lng: d.areas[i][2] + 0.003 }));
    const vehicles = d.plates.map((p, i) => run('INSERT INTO vehicles (company_id, plate, type, max_kg, owner, partner_name, license_exp, insurance_exp, inspection_exp, odometer, service_km) VALUES (?,?,?,?,?,?,?,?,?,?,?)', co, p, ['تريلا', 'جامبو', 'تريلا', 'دينا'][i], [25000, 9000, 25000, 5000][i], i === 2 ? 'partner' : 'own', i === 2 ? 'ناقل خارجي' : '', addDays(today, [210, 18, 300, 95][i]), addDays(today, [120, 160, 25, 240][i]), addDays(today, [80, 200, 150, 60][i]), [184200, 96350, 220100, 61800][i], [190000, 96500, 230000, 70000][i]));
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
    trip(3, d.ports[0], d.city, 'road', 5, 2.5); trip(4, d.other[2], d.city, 'road', 4, 3.5); trip(5, d.city, d.other[3], 'road', 8, -1.5);
    trip(6, d.city, d.other[1], 'planned', 0, 16);
    ship({ service: 'container', stage: 'source', from: d.ports[0], h: 2, free: 12 }); ship({ stage: 'courier', courier: couriers[3], area: d.areas[3], h: 3, confirmed: 1 }); ship({ stage: 'delivered', courier: couriers[0], h: 26, closed: 0.1 }); ship({ stage: 'warehouse', h: 2, confirmed: 1 });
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
    // ترتيب المحطات
    for (const c of couriers) db.prepare("SELECT id FROM shipments WHERE courier_id = ? AND stage = 'courier' ORDER BY to_area, lat").all(c).forEach((s, i) => db.prepare('UPDATE shipments SET stop_no = ? WHERE id = ?').run(i + 1, s.id));
  };
  db.exec('BEGIN');
  try { makeCompany('EG'); makeCompany('SA'); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
}

if (require.main === module) {
  const db = require('./db').open();
  if (db.prepare('SELECT 1 FROM companies LIMIT 1').get()) { console.log('قاعدة البيانات فيها بيانات بالفعل، لم يتغير شيء'); process.exit(0); }
  seed(db); console.log('تمت إضافة البيانات التجريبية. شغّل البرنامج بـ DEMO=1');
}
module.exports = { seed };
