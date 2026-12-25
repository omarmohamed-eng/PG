// قلب النظام: كل عملية بتكتب قيد متوازن، والإلغاء قيد عكسي، ومفيش مسح
const U = require('./util');
const C = require('./countries');
const { W, tr, bad, HttpError, dayOf, addDays, daysBetween, need, text, num, money, plateKey } = U;

const ACCOUNTS = [
  ['1100', 'الخزنة', 'asset'], ['1110', 'البنك', 'asset'], ['1120', 'المحفظة الإلكترونية', 'asset'], ['1200', 'العملاء', 'asset'],
  ['1300', 'ضريبة مخصومة لينا', 'asset'], ['1400', 'مخزون السولار', 'asset'], ['1500', 'معدات وأصول', 'asset'],
  ['2100', 'الموردين', 'liability'], ['2200', 'إتاوة مستحقة', 'liability'], ['2210', 'مساهمة مجتمعية مستحقة', 'liability'], ['2220', 'إيجار المحجر المستحق', 'liability'],
  ['2300', 'مستحقات العمال', 'liability'], ['2400', 'ضريبة القيمة المضافة', 'liability'],
  ['3100', 'رأس المال', 'equity'], ['3200', 'مسحوبات صاحب المحجر', 'equity'],
  ['4100', 'مبيعات الخامات', 'income'], ['4200', 'إيراد النقل', 'income'], ['4900', 'إيرادات أخرى', 'income'],
  ['5100', 'سولار', 'expense'], ['5200', 'إيجار معدات', 'expense'], ['5300', 'عمالة', 'expense'], ['5400', 'صيانة وقطع غيار', 'expense'],
  ['5500', 'إتاوة ومساهمة مجتمعية', 'expense'], ['5510', 'إيجار أرض المحجر', 'expense'], ['5600', 'نقل ومشال', 'expense'],
  ['5700', 'تكسير وتفجير', 'expense'], ['5800', 'مصاريف إدارية', 'expense'], ['5900', 'عجز وزيادة الخزنة', 'expense'],
];
const METHODS = { cash: '1100', bank: '1110', wallet: '1120' };
const GOV = { royalty: '2200', community: '2210', rent: '2220', vat: '2400' };
// النسب من اللائحة التنفيذية 108 لسنة 2020، وكلها قابلة للتعديل من التخصيص
const DEFAULTS = {
  royalty_pct: 13, community_pct: 6, area_m2: 0, rent_per_m2: 4, licence_no: '', licence_until: '', licence_from: '',
  vat_no: '', cr_no: '', address: '', ore: '', min_tons: 0, rent_year: 0,
  accent: '#0F6B62', slip_footer: '', slip_prefix: '', tiles: ['meter', 'money', 'debts', 'alerts', 'stock'], hidden: [],
  tare_tolerance_pct: 5, scale_baud: 9600, allow_below_price: false,
};

function make(db) {
  const cache = new Map();
  const q = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
  let depth = 0;
  const tx = (fn) => {
    if (depth) return fn();
    db.exec('BEGIN IMMEDIATE'); depth = 1;
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } finally { depth = 0; }
  };
  const id = (r) => Number(r.lastInsertRowid);
  const now = () => new Date().toISOString();
  const settings = (co) => ({ ...DEFAULTS, ...JSON.parse(co.settings || '{}') });
  const log = (co, user, what) => q('INSERT INTO audit (company_id, at, user_id, what) VALUES (?,?,?,?)').run(co.id, now(), user?.id ?? null, what);

  const LABEL = { materials: 'الخامة', customers: 'العميل', suppliers: 'المورد', equipment: 'المعدة', workers: 'العامل', orders: 'الطلبية', tickets: 'البون', vouchers: 'السند', purchases: 'الفاتورة', equipment_logs: 'التشغيل', users: 'المستخدم' };
  function own(co, table, rowId) {
    const n = Number(rowId);
    const r = Number.isInteger(n) && q(`SELECT * FROM ${table} WHERE id = ? AND company_id = ?`).get(n, co.id);
    if (!r) throw new HttpError(404, `${LABEL[table]}: مش موجود`);
    return r;
  }
  const active = (co, table, rowId) => { const r = own(co, table, rowId); if (r.active === 0) throw bad(`${LABEL[table]} موقوف`); return r; };

  // ---------- القيود ----------
  function openDay(co, day) {
    if (day > dayOf()) throw bad('التاريخ لسه ماجاش');
    const lock = q('SELECT lock_day FROM companies WHERE id = ?').get(co.id).lock_day;
    if (lock && day <= lock) throw bad(`الحسابات مقفولة لحد ${lock}`);
    return day;
  }
  function post(co, { day, memo, ref, refId = null, user, at, reverses = null }, rows) {
    openDay(co, day);
    const ls = rows.filter((r) => r && (r[1] || r[2]));
    let d = 0, c = 0;
    for (const r of ls) {
      if (!Number.isSafeInteger(r[1]) || !Number.isSafeInteger(r[2]) || r[1] < 0 || r[2] < 0) throw new Error(`bad line ${r}`);
      d += r[1]; c += r[2];
    }
    if (d !== c) throw new Error(`unbalanced entry ${ref}: ${d} / ${c}`);
    if (!ls.length) return null;
    const e = id(q('INSERT INTO entries (company_id, day, memo, ref, ref_id, user_id, at, reverses) VALUES (?,?,?,?,?,?,?,?)').run(co.id, day, memo, ref, refId, user?.id ?? null, at || now(), reverses));
    for (const [acc, dr, cr, party = null, pid = null] of ls) q('INSERT INTO lines (entry_id, company_id, day, account, debit, credit, party, party_id) VALUES (?,?,?,?,?,?,?,?)').run(e, co.id, day, acc, dr, cr, party, pid);
    return e;
  }
  function reverse(co, user, ref, refId, memo) {
    const e = q('SELECT * FROM entries WHERE company_id = ? AND ref = ? AND ref_id = ? AND reverses IS NULL AND NOT EXISTS (SELECT 1 FROM entries r WHERE r.reverses = entries.id)').get(co.id, ref, refId);
    if (!e) return;
    const lock = q('SELECT lock_day FROM companies WHERE id = ?').get(co.id).lock_day;
    const rows = q('SELECT * FROM lines WHERE entry_id = ?').all(e.id).map((l) => [l.account, l.credit, l.debit, l.party, l.party_id]);
    post(co, { day: lock && e.day <= lock ? dayOf() : e.day, memo, ref, refId, user, reverses: e.id }, rows);
  }
  const sum = (co, acc, { from = '0000', to = '9999', party, pid } = {}) => (party
    ? q('SELECT COALESCE(SUM(debit-credit),0) v FROM lines WHERE company_id=? AND account=? AND day BETWEEN ? AND ? AND party=? AND party_id=?').get(co.id, acc, from, to, party, pid)
    : q('SELECT COALESCE(SUM(debit-credit),0) v FROM lines WHERE company_id=? AND account=? AND day BETWEEN ? AND ?').get(co.id, acc, from, to)).v;
  const byAccount = (co, from, to) => Object.fromEntries(q('SELECT account, SUM(debit) d, SUM(credit) c FROM lines WHERE company_id=? AND day BETWEEN ? AND ? GROUP BY account').all(co.id, from, to).map((r) => [r.account, r]));
  const customerBalance = (co, cid) => sum(co, '1200', { party: 'customer', pid: cid });

  // في مصر بالمتر المربع، وفي السعودية الأجور السطحية رقم سنوي من الرخصة
  const yearlyRent = (co, s = settings(co)) => Math.round((co.country === 'SA' ? s.rent_year : s.area_m2 * s.rent_per_m2) * 100);
  // إيجار الأرض بيتحمّل على كل يوم بالتساوي، بدل ما ييجي مرة واحدة في السنة
  function accrueRent(co) {
    const c = q('SELECT * FROM companies WHERE id = ?').get(co.id), s = settings(c), today = dayOf();
    const yearly = yearlyRent(c, s);
    if (!yearly) return;
    let d = c.rent_posted ? addDays(c.rent_posted, 1) : [s.licence_from, dayOf(c.created_at)].filter(Boolean).sort().at(-1);
    if (c.lock_day && d <= c.lock_day) d = addDays(c.lock_day, 1);
    if (d > today) return;
    tx(() => {
      for (; d <= today; d = addDays(d, 1)) {
        if (s.licence_until && d > s.licence_until) break;
        const n = daysBetween(`${d.slice(0, 4)}-01-01`, d), v = Math.floor(yearly * (n + 1) / 365) - Math.floor(yearly * n / 365);
        post(co, { day: d, memo: co.country === 'SA' ? 'نصيب اليوم من الأجور السطحية' : 'نصيب اليوم من إيجار أرض المحجر', ref: 'rent' }, [['5510', v, 0], ['2220', 0, v]]);
      }
      q('UPDATE companies SET rent_posted = ? WHERE id = ?').run(today, co.id);
    });
  }

  function createCompany(o, at = now()) {
    const country = C.COUNTRIES[o.country] ? o.country : 'EG', names = C.COUNTRIES[country].accounts || {};
    const cid = id(q('INSERT INTO companies (name, governorate, demo, settings, created_at, country) VALUES (?,?,?,?,?,?)').run(o.name, o.governorate || null, o.demo ? 1 : 0, JSON.stringify(o.settings || {}), at, country));
    for (const [c, n, t] of ACCOUNTS) q('INSERT INTO accounts (company_id, code, name, type, system) VALUES (?,?,?,?,1)').run(cid, c, names[c] || n, t);
    return q('SELECT * FROM companies WHERE id = ?').get(cid);
  }

  // ---------- بون النقلة ----------
  const stockOf = (co, mid) => q("SELECT COALESCE(SUM(m3),0) v FROM stock_moves WHERE company_id=? AND material_id=?").get(co.id, mid).v
    - q("SELECT COALESCE(SUM(m3),0) v FROM tickets WHERE company_id=? AND material_id=? AND status='ok'").get(co.id, mid).v;

  function measure(b, mat) {
    let kg = null, m3, gross = null, tare = null, dims = null;
    if (b.measure === 'scale') {
      gross = num(b.gross, 'الوزن محمّل', { min: 1, max: 200000, dp: 0 }); tare = num(b.tare, 'الوزن فاضي', { min: 1, max: 100000, dp: 0 });
      if (gross <= tare) throw bad('الوزن محمّل لازم يكون أكبر من الفاضي');
      kg = gross - tare; m3 = kg / 1000 / mat.density;
    } else if (b.measure === 'box') {
      dims = ['l', 'w', 'h'].map((k, n) => num(b[k], ['الطول', 'العرض', 'الارتفاع'][n], { min: 0.01, max: 30 }));
      m3 = dims[0] * dims[1] * dims[2];
    } else if (b.measure === 'direct') {
      const v = num(b.qty, 'الكمية', { min: 0.001, max: 500 });
      m3 = mat.unit === 'ton' ? v / mat.density : v;
    } else throw bad('اختار طريقة القياس');
    m3 = Number(m3.toFixed(3));
    const qty = mat.unit === 'ton' ? Number((kg ? kg / 1000 : m3 * mat.density).toFixed(3)) : m3;
    if (!(qty > 0)) throw bad('الكمية صغيرة جدًا');
    return { gross, tare, dims, m3, qty };
  }
  function priceFor(co, mat, cust, order) {
    if (order) return order.price;
    const sp = cust && q('SELECT price FROM customer_prices WHERE customer_id=? AND material_id=?').get(cust.id, mat.id);
    return sp ? sp.price : mat.price;
  }

  function addTicket(co, user, b, o = {}) {
    return tx(() => {
      const uuid = text(b.uuid, 64) || U.token();
      const dup = q('SELECT * FROM tickets WHERE company_id=? AND uuid=?').get(co.id, uuid);
      if (dup) return dup;
      const s = settings(co), boss = ['owner', 'accountant'].includes(user.role);
      let at = o.at || now(), offline = 0;
      if (b.offline_at) {
        const t = Date.parse(b.offline_at);
        if (!Number.isFinite(t) || t > Date.now() + 5 * 60e3 || t < Date.now() - 7 * 864e5) throw bad('وقت البون المحفوظ على الجهاز غير صحيح، راجع ساعة الجهاز');
        at = new Date(Math.min(t, Date.now())).toISOString(); offline = 1;
      }
      const day = openDay(co, dayOf(at)), flags = [];
      // بون من غير نت: العربية خرجت خلاص، فلازم يتسجل ويتعلّم عليه بدل ما يترفض
      const block = (msg, status = 400) => { if (!offline) throw new HttpError(status, msg); flags.push(W`اتعمل من غير نت: ${msg}`); };
      const mat = active(co, 'materials', b.material_id);
      const cust = b.customer_id ? active(co, 'customers', b.customer_id) : null;
      const order = b.order_id ? own(co, 'orders', b.order_id) : null;
      if (order && (order.status !== 'open' || order.customer_id !== cust?.id || order.material_id !== mat.id)) throw bad('الطلبية مش مطابقة للعميل والخامة');
      const plate = need(b.plate, 'نمرة العربية', 24), key = plateKey(plate), driver = text(b.driver, 60);
      const m = measure(b, mat);
      if (order) {
        const left = order.qty - q("SELECT COALESCE(SUM(qty),0) v FROM tickets WHERE order_id=? AND status='ok'").get(order.id).v;
        if (m.qty > left + 0.001 && !boss) block(`باقي في الطلبية ${Number(left.toFixed(2))} بس`);
      }
      const list = priceFor(co, mat, cust, order);
      let price = list;
      if (b.price !== undefined && b.price !== null && b.price !== '') {
        price = money(b.price, 'السعر', { min: 0.01 });
        if (price < list && !boss && !s.allow_below_price) block('السعر أقل من المتفق عليه، محتاج صاحب المحجر أو المحاسب');
      }
      const amount = Math.round(m.qty * price), haul = money(b.haul, 'النقل', { def: 0 }) || 0, vat = Math.round((amount + haul) * mat.vat / 100), total = amount + haul + vat;
      const pay = ['cash', 'bank', 'wallet', 'credit'].includes(b.pay) ? b.pay : null;
      if (!pay) throw bad('اختار طريقة الدفع');
      let paid = pay === 'credit' ? 0 : total;
      if (pay !== 'credit' && b.paid !== undefined && b.paid !== '' && b.paid !== null) paid = money(b.paid, 'المدفوع');
      if (paid > total) throw bad('المدفوع أكبر من المطلوب');
      const owed = total - paid;
      if (owed && !cust) throw bad('الآجل محتاج عميل مسجل');
      if (owed && !o.seed) {
        const after = customerBalance(co, cust.id) + owed;
        if (after > cust.credit_limit && after > 0 && !(boss && b.override)) block(W`العميل هيعدّي حده بـ ${((after - cust.credit_limit) / 100).toLocaleString('en-US')} جنيه`, 409);
      }
      const truck = q('SELECT * FROM trucks WHERE company_id=? AND plate_key=?').get(co.id, key);
      if (m.tare && truck?.tare && Math.abs(m.tare - truck.tare) / truck.tare * 100 > s.tare_tolerance_pct) flags.push(`الوزن الفاضي ${m.tare}، والمعتاد ${truck.tare}`);
      if (price < list) flags.push(`سعر ${price / 100} بدل ${list / 100}`);
      // مصر: نسبة من القيمة. السعودية: مقابل مالي ثابت لكل طن
      const tons = m.gross ? (m.gross - m.tare) / 1000 : m.m3 * mat.density, SA = co.country === 'SA';
      const roy = SA ? Math.round(tons * mat.gov_price) : Math.round(m.qty * mat.gov_price * s.royalty_pct / 100), com = SA ? 0 : Math.round(m.qty * mat.gov_price * s.community_pct / 100);
      const no = q('SELECT COALESCE(MAX(no),10000)+1 v FROM tickets WHERE company_id=?').get(co.id).v;
      const tid = id(q(`INSERT INTO tickets (company_id,no,uuid,day,at,material_id,customer_id,buyer,order_id,plate,plate_key,driver,measure,gross,tare,dims,qty,m3,unit,price,amount,haul,vat,total,gov,pay,paid,note,flags,user_id,token,offline)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(co.id, no, uuid, day, at, mat.id, cust?.id ?? null, cust ? null : text(b.buyer, 80), order?.id ?? null, plate, key, driver, b.measure,
        m.gross, m.tare, m.dims && m.dims.join('×'), m.qty, m.m3, mat.unit, price, amount, haul, vat, total, roy + com, pay, paid, text(b.note, 200), flags.join('، ') || null, user.id, U.token(), offline));
      if (b.photo) {
        if (typeof b.photo !== 'string' || !/^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(b.photo) || b.photo.length > 600000) throw bad('الصورة كبيرة أو غير صحيحة');
        q('INSERT INTO ticket_photos (ticket_id, data) VALUES (?,?)').run(tid, b.photo);
      }
      // الوزن الفاضي المعتاد يفضل ثابت لو القراءة الجديدة بعيدة عنه، عشان التلاعب ما يبقاش هو الطبيعي
      const tare = m.tare && !(truck?.tare && flags.some((f) => f.startsWith('الوزن الفاضي'))) ? m.tare : truck?.tare ?? null;
      q(`INSERT INTO trucks (company_id, plate, plate_key, driver, tare, customer_id, last_at) VALUES (?,?,?,?,?,?,?)
         ON CONFLICT (company_id, plate_key) DO UPDATE SET driver=COALESCE(excluded.driver, driver), tare=excluded.tare, customer_id=COALESCE(excluded.customer_id, customer_id), last_at=excluded.last_at`).run(co.id, plate, key, driver, tare, cust?.id ?? null, at);
      post(co, { day, memo: W`بون ${no}، ${mat.name}${cust ? `، ${cust.name}` : ''}`, ref: 'ticket', refId: tid, user, at }, [
        paid && [METHODS[pay], paid, 0], owed && ['1200', owed, 0, 'customer', cust.id],
        ['4100', 0, amount], ['4200', 0, haul], ['2400', 0, vat],
        ['5500', roy + com, 0], ['2200', 0, roy], ['2210', 0, com]]);
      return q('SELECT * FROM tickets WHERE id=?').get(tid);
    });
  }
  function voidTicket(co, user, tid, reason) {
    return tx(() => {
      const t = own(co, 'tickets', tid);
      if (t.status !== 'ok') throw bad('البون ملغي قبل كده');
      const why = need(reason, 'سبب الإلغاء', 200);
      reverse(co, user, 'ticket', t.id, W`إلغاء بون ${t.no}: ${why}`);
      q("UPDATE tickets SET status='void', void_reason=?, voided_by=?, voided_at=? WHERE id=?").run(why, user.id, now(), t.id);
      log(co, user, W`ألغى بون ${t.no}: ${why}`);
    });
  }

  // ---------- السندات ----------
  const KINDS = { receipt: 'قبض من عميل', supplier: 'دفع لمورد', worker: 'صرف لعامل', gov: 'سداد حق الدولة', draw: 'مسحوبات صاحب المحجر', capital: 'إيداع من صاحب المحجر', transfer: 'تحويل بين الخزن', income: 'إيراد آخر' };
  function addVoucher(co, user, b, o = {}) {
    return tx(() => {
      const kind = KINDS[b.kind] ? b.kind : null; if (!kind) throw bad('اختار نوع السند');
      const day = openDay(co, U.day(b.day, 'التاريخ', dayOf()));
      const amount = money(b.amount, 'المبلغ', { min: 0.01 }), acc = METHODS[b.method]; if (!acc) throw bad('اختار الخزنة أو البنك');
      let withheld = 0, party = null, target = null, rows;
      if (kind === 'receipt') {
        party = own(co, 'customers', b.party_id); withheld = money(b.withheld, 'ضريبة الخصم', { def: 0 }) || 0;
        rows = [[acc, amount, 0], ['1300', withheld, 0], ['1200', 0, amount + withheld, 'customer', party.id]];
      } else if (kind === 'supplier') { party = own(co, 'suppliers', b.party_id); rows = [['2100', amount, 0, 'supplier', party.id], [acc, 0, amount]]; }
      else if (kind === 'worker') { party = own(co, 'workers', b.party_id); rows = [['2300', amount, 0, 'worker', party.id], [acc, 0, amount]]; }
      else if (kind === 'gov') { target = GOV[b.target]; if (!target) throw bad('اختار نوع الرسوم'); rows = [[target, amount, 0], [acc, 0, amount]]; }
      else if (kind === 'draw') rows = [['3200', amount, 0], [acc, 0, amount]];
      else if (kind === 'capital') rows = [[acc, amount, 0], ['3100', 0, amount]];
      else if (kind === 'income') rows = [[acc, amount, 0], ['4900', 0, amount]];
      else { target = METHODS[b.to]; if (!target || target === acc) throw bad('اختار الخزنة التانية'); rows = [[target, amount, 0], [acc, 0, amount]]; }
      const no = q('SELECT COALESCE(MAX(no),1000)+1 v FROM vouchers WHERE company_id=?').get(co.id).v, at = o.at || now();
      const vid = id(q('INSERT INTO vouchers (company_id,no,kind,day,at,party_id,target,amount,withheld,method,note,user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(co.id, no, kind, day, at, party?.id ?? null, target, amount, withheld, b.method, text(b.note, 200), user.id));
      post(co, { day, memo: W`سند ${no}، ${tr(KINDS[kind])}${party ? `، ${party.name}` : ''}`, ref: 'voucher', refId: vid, user, at }, rows);
      return q('SELECT * FROM vouchers WHERE id=?').get(vid);
    });
  }
  // ---------- المشتريات والمصاريف ----------
  const litersNow = (co) => q("SELECT COALESCE(SUM(liters),0) v FROM purchases WHERE company_id=? AND account='1400' AND status='ok'").get(co.id).v - q("SELECT COALESCE(SUM(liters),0) v FROM equipment_logs WHERE company_id=? AND status='ok'").get(co.id).v;
  function addPurchase(co, user, b, o = {}) {
    return tx(() => {
      const day = openDay(co, U.day(b.day, 'التاريخ', dayOf()));
      const acc = q("SELECT * FROM accounts WHERE company_id=? AND code=? AND (type='expense' OR code IN ('1400','1500'))").get(co.id, String(b.account || ''));
      if (!acc) throw bad('اختار بند المصروف');
      const sup = b.supplier_id ? active(co, 'suppliers', b.supplier_id) : null;
      const amount = money(b.amount, 'المبلغ', { min: 0.01 }), vat = money(b.vat, 'الضريبة', { def: 0 }) || 0, total = amount + vat;
      const liters = acc.code === '1400' ? num(b.liters, 'عدد اللترات', { min: 1, max: 1e6 }) : null;
      const eq = b.equipment_id ? own(co, 'equipment', b.equipment_id) : null;
      const paid = b.paid === undefined || b.paid === null || b.paid === '' ? total : money(b.paid, 'المدفوع');
      if (paid > total) throw bad('المدفوع أكبر من الفاتورة');
      if (paid < total && !sup) throw bad('الباقي آجل محتاج مورد مسجل');
      const mAcc = METHODS[b.method || 'cash']; if (!mAcc) throw bad('اختار طريقة الدفع');
      const at = o.at || now();
      const pid = id(q('INSERT INTO purchases (company_id,day,at,supplier_id,account,what,liters,equipment_id,amount,vat,paid,method,user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(co.id, day, at, sup?.id ?? null, acc.code, text(b.what, 120) || acc.name, liters, eq?.id ?? null, amount, vat, paid, b.method || 'cash', user.id));
      post(co, { day, memo: `${text(b.what, 120) || acc.name}${sup ? `، ${sup.name}` : ''}`, ref: 'purchase', refId: pid, user, at }, [[acc.code, amount, 0], ['2400', vat, 0], [mAcc, 0, paid], ['2100', 0, total - paid, 'supplier', sup?.id ?? null]]);
      return q('SELECT * FROM purchases WHERE id=?').get(pid);
    });
  }
  function voidDoc(co, user, table, ref, rowId, reason) {
    return tx(() => {
      const r = own(co, table, rowId); if (r.status !== 'ok') throw bad('ملغي قبل كده');
      const why = need(reason, 'سبب الإلغاء', 200);
      if (table === 'purchases' && r.account === '1400' && litersNow(co) < r.liters - 0.001) throw bad('جزء من السولار ده اتصرف للمعدات، ألغي الصرف الأول');
      reverse(co, user, ref, r.id, `إلغاء: ${why}`);
      q(`UPDATE ${table} SET status='void' WHERE id=?`).run(r.id);
      log(co, user, `ألغى ${LABEL[table]} رقم ${r.no || r.id}: ${why}`);
    });
  }
  // ---------- تشغيل المعدات ----------
  function addLog(co, user, b, o = {}) {
    return tx(() => {
      const day = openDay(co, U.day(b.day, 'التاريخ', dayOf())), eq = active(co, 'equipment', b.equipment_id);
      const hours = num(b.hours, 'الساعات', { max: 24, def: 0 }), liters = num(b.liters, 'السولار', { max: 20000, def: 0 });
      if (!hours && !liters) throw bad('اكتب الساعات أو السولار');
      const have = litersNow(co), value = sum(co, '1400');
      if (liters > have + 0.001) throw bad(`السولار المسجل عندك ${Math.max(0, Math.round(have))} لتر بس، سجّل شراء السولار الأول`);
      const fuel = liters ? (Math.abs(liters - have) < 0.001 ? value : Math.round(value * liters / have)) : 0, rent = Math.round(hours * eq.hour_rate);
      if (rent && !eq.supplier_id) throw bad('المعدة ليها سعر ساعة ومفيش مورد إيجار متحدد');
      const lid = id(q('INSERT INTO equipment_logs (company_id,equipment_id,day,hours,liters,fuel_cost,rent_cost,note,user_id) VALUES (?,?,?,?,?,?,?,?,?)').run(co.id, eq.id, day, hours, liters, fuel, rent, text(b.note, 200), user.id));
      post(co, { day, memo: W`تشغيل ${eq.name}، ${hours} ساعة و${liters} لتر`, ref: 'log', refId: lid, user, at: o.at }, [['5100', fuel, 0], ['1400', 0, fuel], ['5200', rent, 0], ['2100', 0, rent, 'supplier', eq.supplier_id]]);
      return q('SELECT * FROM equipment_logs WHERE id=?').get(lid);
    });
  }
  // ---------- الحضور ----------
  function setAttendance(co, user, dayIn, rows, o = {}) {
    return tx(() => {
      const day = openDay(co, U.day(dayIn, 'التاريخ', dayOf()));
      if (!Array.isArray(rows) || rows.length > 500) throw bad('الحضور غير صحيح');
      for (const r of rows) {
        const w = own(co, 'workers', r.worker_id), part = num(r.part, 'اليوم', { max: 2 }), extra = money(r.extra, 'الإضافي', { def: 0 }) || 0;
        const old = q('SELECT * FROM attendance WHERE worker_id=? AND day=?').get(w.id, day), amount = Math.round(w.day_rate * part) + extra;
        if (old && old.part === part && old.extra === extra) continue;
        const diff = amount - (old?.amount || 0);
        q('INSERT INTO attendance (company_id,worker_id,day,part,extra,amount) VALUES (?,?,?,?,?,?) ON CONFLICT (worker_id,day) DO UPDATE SET part=excluded.part, extra=excluded.extra, amount=excluded.amount').run(co.id, w.id, day, part, extra, amount);
        post(co, { day, memo: `يومية ${w.name}${old ? ' (تعديل)' : ''}`, ref: 'wage', refId: w.id, user, at: o.at }, diff > 0 ? [['5300', diff, 0], ['2300', 0, diff, 'worker', w.id]] : [['2300', -diff, 0, 'worker', w.id], ['5300', 0, -diff]]);
      }
    });
  }
  function addMove(co, user, b, o = {}) {
    return tx(() => {
      const mat = own(co, 'materials', b.material_id), day = openDay(co, U.day(b.day, 'التاريخ', dayOf()));
      let m3, kind = b.kind;
      if (kind === 'production' || kind === 'open') m3 = num(b.m3, 'الكمية', { min: 0.001, max: 1e7 });
      else if (kind === 'count') { m3 = Number((num(b.m3, 'الكمية الفعلية', { max: 1e7 }) - stockOf(co, mat.id)).toFixed(3)); }
      else throw bad('اختار نوع الحركة');
      if (m3) q('INSERT INTO stock_moves (company_id,material_id,day,at,kind,m3,note,user_id) VALUES (?,?,?,?,?,?,?,?)').run(co.id, mat.id, day, o.at || now(), kind, m3, text(b.note, 200), user.id);
      if (kind === 'count') log(co, user, `جرد ${mat.name}: الفرق ${m3} متر`);
      return { m3, stock: stockOf(co, mat.id) };
    });
  }
  // رصيد أول المدة لعميل أو مورد أو خزنة
  function opening(co, user, rows, day = dayOf()) {
    for (const [acc, amount, party, pid] of rows) if (amount) post(co, { day, memo: 'رصيد أول المدة', ref: 'opening', refId: pid ?? null, user },
      amount > 0 ? [[acc, amount, 0, party, pid], ['3100', 0, amount]] : [['3100', -amount, 0], [acc, 0, -amount, party, pid]]);
  }
  return { q, tx, id, now, settings, log, own, active, post, reverse, openDay, sum, byAccount, customerBalance, accrueRent, yearlyRent, createCompany, stockOf, addTicket, voidTicket, priceFor, addVoucher, addPurchase, voidDoc, addLog, setAttendance, addMove, opening, litersNow };
}
module.exports = { make, ACCOUNTS, METHODS, GOV, DEFAULTS };
