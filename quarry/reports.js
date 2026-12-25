const { dayOf, addDays, daysBetween, W, tr } = require('./util');
const C = require('./countries');
const { GOV } = require('./core');

// تقسيم التكلفة زي ما بتظهر في الصفحة الأولى
const GROUPS = [['gov', 'حق الدولة', ['5500', '5510']], ['fuel', 'سولار', ['5100']], ['equipment', 'إيجار معدات', ['5200']], ['wages', 'عمالة', ['5300']], ['repair', 'صيانة', ['5400']]];

module.exports = (K) => {
  const { q, settings, sum, byAccount } = K;
  const accounts = (co) => q('SELECT * FROM accounts WHERE company_id=? ORDER BY code').all(co.id);

  function pnl(co, from, to) {
    const b = byAccount(co, from, to), acc = accounts(co);
    const val = (a) => { const r = b[a.code]; return r ? (a.type === 'income' ? r.c - r.d : r.d - r.c) : 0; };
    const income = acc.filter((a) => a.type === 'income').map((a) => ({ code: a.code, name: a.name, value: val(a) })).filter((r) => r.value);
    const expense = acc.filter((a) => a.type === 'expense').map((a) => ({ code: a.code, name: a.name, value: val(a) })).filter((r) => r.value);
    const tot = (l) => l.reduce((s, r) => s + r.value, 0);
    return { income, expense, income_total: tot(income), expense_total: tot(expense), net: tot(income) - tot(expense) };
  }
  function meter(co, from, to) {
    const p = pnl(co, from, to), m3 = q("SELECT COALESCE(SUM(m3),0) v FROM tickets WHERE company_id=? AND status='ok' AND day BETWEEN ? AND ?").get(co.id, from, to).v;
    const known = GROUPS.flatMap((g) => g[2]);
    const parts = GROUPS.map(([key, name, codes]) => ({ key, name: tr(name), value: p.expense.filter((e) => codes.includes(e.code)).reduce((s, e) => s + e.value, 0) }));
    parts.push({ key: 'other', name: 'مصاريف تانية', value: p.expense.filter((e) => !known.includes(e.code)).reduce((s, e) => s + e.value, 0) });
    return { m3, income: p.income_total, expense: p.expense_total, net: p.net, parts: parts.filter((x) => x.value) };
  }
  function materials(co, from, to) {
    const rows = q(`SELECT m.id, m.name, m.unit, m.color, m.price list_price, COUNT(t.id) trips, COALESCE(SUM(t.qty),0) qty, COALESCE(SUM(t.m3),0) m3, COALESCE(SUM(t.amount),0) sales, COALESCE(SUM(t.gov),0) gov
      FROM materials m LEFT JOIN tickets t ON t.material_id=m.id AND t.status='ok' AND t.day BETWEEN ? AND ? WHERE m.company_id=? GROUP BY m.id ORDER BY sales DESC, m.id`).all(from, to, co.id);
    const p = pnl(co, from, to), m3 = rows.reduce((s, r) => s + r.m3, 0), gov = rows.reduce((s, r) => s + r.gov, 0);
    // إيراد النقل بيغطي مصروف النقل، والباقي بيتوزع على الخامات بعدد الأمتار
    const other = p.income_total - rows.reduce((s, r) => s + r.sales, 0), shared = p.expense_total - gov - other;
    return rows.map((r) => { const sh = m3 ? Math.round(shared * r.m3 / m3) : 0, cost = r.gov + sh; return { ...r, shared: sh, cost, net: r.sales - cost, per_m3: r.m3 ? Math.round((r.sales - cost) / r.m3) : 0, cost_per_unit: r.qty ? Math.round(cost / r.qty) : 0 }; });
  }
  // أقدم فاتورة بتتسدد الأول
  function aging(co) {
    const today = dayOf(), out = [];
    const all = q("SELECT party_id, day, debit, credit, entry_id FROM lines WHERE company_id=? AND account='1200' AND party='customer' ORDER BY day, id").all(co.id), by = new Map();
    // العمليات الملغية وعكسها بيتشالوا مع بعض
    const dead = new Set(q('SELECT id a, reverses b FROM entries WHERE company_id=? AND reverses IS NOT NULL').all(co.id).flatMap((r) => [r.a, r.b]));
    for (const l of all) if (!dead.has(l.entry_id)) { if (!by.has(l.party_id)) by.set(l.party_id, []); by.get(l.party_id).push(l); }
    for (const c of q('SELECT * FROM customers WHERE company_id=? ORDER BY name').all(co.id)) {
      const ls = by.get(c.id) || [], bal = ls.reduce((s, l) => s + l.debit - l.credit, 0);
      let credit = ls.reduce((s, l) => s + l.credit, 0), overdue = 0, first = null; const buckets = [0, 0, 0, 0];
      for (const l of ls) {
        const left = Math.max(0, l.debit - credit); credit = Math.max(0, credit - l.debit);
        if (!left) continue;
        const due = addDays(l.day, c.terms_days), late = daysBetween(due, today);
        first = first ?? due;
        if (late > 0) overdue += left;
        buckets[late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : 3] += left;
      }
      out.push({ id: c.id, name: c.name, phone: c.phone, token: c.token, tax_no: c.tax_no, address: c.address, notes: c.notes, credit_limit: c.credit_limit, terms_days: c.terms_days, active: c.active, balance: bal, overdue, due: first, late_days: first ? Math.max(0, daysBetween(first, today)) : 0, buckets });
    }
    return out;
  }
  function stock(co) {
    const since = addDays(dayOf(), -13);
    return q('SELECT * FROM materials WHERE company_id=? AND active=1 ORDER BY id').all(co.id).map((m) => {
      const have = K.stockOf(co, m.id), sold = q("SELECT COALESCE(SUM(m3),0) v FROM tickets WHERE company_id=? AND material_id=? AND status='ok' AND day>=?").get(co.id, m.id, since).v / 14;
      return { id: m.id, name: m.name, color: m.color, stock: Number(have.toFixed(2)), daily: sold, days: sold > 0 ? Math.max(0, Math.floor(have / sold)) : null };
    });
  }
  function quarterOf(day) { const y = +day.slice(0, 4), n = Math.floor((+day.slice(5, 7) - 1) / 3), end = new Date(Date.UTC(y, n * 3 + 3, 0)).toISOString().slice(0, 10); return { key: `${y}-${n + 1}`, from: `${y}-${String(n * 3 + 1).padStart(2, '0')}-01`, to: end }; }
  function gov(co) {
    // مصر بتحاسب كل ربع، والسعودية فترتها السنة المالية وليها حد أدنى بالطن
    const SA = co.country === 'SA', periodOf = SA ? (x) => ({ key: x.slice(0, 4), from: `${x.slice(0, 4)}-01-01`, to: `${x.slice(0, 4)}-12-31` }) : quarterOf;
    const s = settings(co), today = dayOf(), cur = periodOf(today), quarters = [], min = SA ? C.minimum(s) : null;
    let d = cur.from;
    for (let i = 0; i < 4; i++) {
      const Q = periodOf(d), t = q("SELECT COALESCE(SUM(t.m3),0) m3, COALESCE(SUM(CASE WHEN t.gross THEN (t.gross-t.tare)/1000.0 ELSE t.m3*m.density END),0) tons FROM tickets t JOIN materials m ON m.id=t.material_id WHERE t.company_id=? AND t.status='ok' AND t.day BETWEEN ? AND ?").get(co.id, Q.from, Q.to);
      const c = (a) => q("SELECT COALESCE(SUM(l.credit-l.debit),0) v FROM lines l JOIN entries e ON e.id=l.entry_id WHERE l.company_id=? AND l.account=? AND l.day BETWEEN ? AND ? AND e.ref='ticket'").get(co.id, a, Q.from, Q.to).v;
      const royalty = c('2200'), topped = SA ? q("SELECT COALESCE(SUM(l.credit),0) v FROM lines l JOIN entries e ON e.id=l.entry_id WHERE l.company_id=? AND l.account='2200' AND e.ref='govmin' AND e.ref_id=?").get(co.id, Number(Q.key)).v : 0;
      quarters.push({ ...Q, m3: t.m3, tons: t.tons, royalty, community: c('2210'), topped, gap: min && t.tons ? Math.max(0, min.fee - royalty - topped) : 0, over: Q.to < today });
      d = addDays(Q.from, -1);
    }
    const owed = Object.fromEntries(Object.entries(GOV).map(([k, a]) => [k, -sum(co, a) || 0]));
    const money = ['1100', '1110', '1120'].reduce((x, a) => x + sum(co, a), 0);
    return { settings: s, quarters, owed, money, due: cur.to, days: daysBetween(today, cur.to), yearly_rent: K.yearlyRent(co, s), min, short: Math.max(0, owed.royalty + (SA ? owed.vat : 0) - money) };
  }
  function equipment(co, from, to) {
    return q(`SELECT e.*, s.name supplier, COALESCE(SUM(l.hours),0) hours, COALESCE(SUM(l.liters),0) liters, COALESCE(SUM(l.fuel_cost),0) fuel_cost, COALESCE(SUM(l.rent_cost),0) rent_cost,
        (SELECT COALESCE(SUM(hours),0) FROM equipment_logs x WHERE x.equipment_id=e.id AND x.status='ok') all_hours,
        (SELECT COALESCE(SUM(amount),0) FROM purchases p WHERE p.equipment_id=e.id AND p.status='ok' AND p.day BETWEEN ? AND ?) repair_cost
      FROM equipment e LEFT JOIN suppliers s ON s.id=e.supplier_id LEFT JOIN equipment_logs l ON l.equipment_id=e.id AND l.status='ok' AND l.day BETWEEN ? AND ? WHERE e.company_id=? GROUP BY e.id ORDER BY e.id`).all(from, to, from, to, co.id)
      .map((r) => ({ ...r, lph: r.hours ? r.liters / r.hours : null, high: !!(r.hours && r.normal_lph && r.liters / r.hours > r.normal_lph * 1.2), service_left: r.service_every ? r.service_every - (r.all_hours - r.serviced_at_hours) : null }));
  }
  function exits(co, from, to) {
    const ex = q('SELECT * FROM exits WHERE company_id=? AND day BETWEEN ? AND ? ORDER BY at').all(co.id, from, to), used = new Set();
    const ts = q("SELECT id, no, at, plate_key FROM tickets WHERE company_id=? AND status='ok' AND day BETWEEN ? AND ? ORDER BY at").all(co.id, addDays(from, -1), to), by = new Map();
    for (const t of ts) { if (!by.has(t.plate_key)) by.set(t.plate_key, []); by.get(t.plate_key).push(t); }
    return ex.map((x) => {
      const X = Date.parse(x.at), t = (by.get(x.plate_key) || []).find((k) => !used.has(k.id) && Date.parse(k.at) <= X + 10 * 60e3 && Date.parse(k.at) >= X - 3 * 3600e3);
      if (t) used.add(t.id);
      return { ...x, ticket: t?.no ?? null };
    }).reverse();
  }
  const egp = (v) => Math.round(v / 100).toLocaleString('en-US');
  function alerts(co) {
    const today = dayOf(), y = addDays(today, -1), s = settings(co), out = [], add = (key, icon, title, detail, link, high) => out.push({ key, icon, title: tr(title), detail, link, high: !!high });
    const till = sum(co, '1100'); if (till < 0) add(`till-${today}`, 'wallet', 'رصيد الخزنة بالسالب', W`ناقص ${(-till / 100).toLocaleString('en')} جنيه، في قبض ما اتسجلش أو صرف متسجل غلط`, 'cash', true);
    const time = (at) => new Intl.DateTimeFormat('en-GB', { timeZone: C.tz(), hour: '2-digit', minute: '2-digit' }).format(new Date(at));
    const when = (d) => tr(d === today ? 'النهارده' : 'امبارح');
    for (const x of exits(co, y, today)) if (!x.ticket) add(`exit:${x.id}`, 'truck', 'نقلة خرجت من غير بون', `${when(x.day)} ${time(x.at)}، ${tr('نمرة')} ${x.plate}`, 'gate', true);
    for (const l of q("SELECT l.*, e.name, e.normal_lph FROM equipment_logs l JOIN equipment e ON e.id=l.equipment_id WHERE l.company_id=? AND l.status='ok' AND l.day>=? AND l.hours>0 AND e.normal_lph>0 AND l.liters/l.hours > e.normal_lph*1.2").all(co.id, y)) add(`fuel:${l.id}`, 'fuel', `${l.name} صرف سولار زيادة`, `${when(l.day)}، ${Math.round(l.liters / l.hours)} لتر في الساعة، المعتاد ${l.normal_lph}`, 'fuel', true);
    for (const t of q("SELECT * FROM tickets WHERE company_id=? AND status='ok' AND day>=? AND (flags LIKE '%الوزن الفاضي%' OR flags LIKE '%من غير نت%')").all(co.id, y)) add(`tare:${t.id}`, 'scale', `${t.flags.includes('الوزن الفاضي') ? 'وزن فاضي مختلف' : 'مراجعة'} في بون ${t.no}`, t.flags, `ticket/${t.id}`, true);
    const vd = q("SELECT COUNT(*) n, COALESCE(SUM(total),0) v FROM tickets WHERE company_id=? AND status='void' AND day=?").get(co.id, today);
    if (vd.n) add(`void:${today}:${vd.n}`, 'ban', `${vd.n === 1 ? 'بون ملغي' : `${vd.n} بونات ملغية`} النهارده`, W`بقيمة ${egp(vd.v)} جنيه`, 'tickets?status=void');
    const g = gov(co);
    if (g.owed.royalty > 0 && g.days <= 15) add(`gov:${g.due}`, 'landmark', co.country === 'SA' ? 'نهاية سنة المقابل المالي اقتربت' : 'إتاوة الربع قربت', W`ميعادها ${g.due}، ${g.short ? `ناقصك ${egp(g.short)}` : `المطلوب ${egp(g.owed.royalty)}`}`, 'gov', !!g.short);
    if (g.min && g.days <= 60 && g.quarters[0].gap) add(`min:${g.due}`, 'landmark', 'ما وصلت للحد الأدنى للرخصة', `باقي ${egp(g.quarters[0].gap)} ريال لنهاية السنة`, 'gov');
    if (s.licence_until) { const n = daysBetween(today, s.licence_until); if (n <= 180) add(`lic:${s.licence_until}`, 'file-clock', n < 0 ? 'رخصة المحجر انتهت' : 'جدّد رخصة المحجر', n < 0 ? `من ${-n} يوم` : `باقي ${n} يوم`, 'gov', n < 60); }
    for (const e of equipment(co, today, today)) {
      if (!e.active) continue;
      if (e.paper_until && daysBetween(today, e.paper_until) <= 30) add(`paper:${e.id}:${e.paper_until}`, 'file-clock', `ورق ${e.name} قرب ينتهي`, e.paper_until, 'fuel');
      if (e.service_left !== null && e.service_left <= 20) add(`service:${e.id}:${e.serviced_at_hours}`, 'wrench', `${e.name} محتاج صيانة`, e.service_left <= 0 ? `فات ميعادها بـ ${Math.round(-e.service_left)} ساعة` : `باقي ${Math.round(e.service_left)} ساعة`, 'fuel');
    }
    for (const m of stock(co)) if (m.days !== null && m.days <= 5) add(`stock:${m.id}:${today}`, 'layers', `تشوينة ${m.name} بتخلص`, m.stock <= 0 ? 'الرصيد خلص، راجع الإنتاج المسجل' : `تكفي ${m.days} يوم`, 'stock');
    const hide = new Set(q('SELECT key FROM dismissed WHERE company_id=?').all(co.id).map((r) => r.key));
    return out.filter((a) => !hide.has(a.key)).sort((a, b) => b.high - a.high);
  }
  function home(co, from, to) {
    const T = q("SELECT COUNT(*) trips, COALESCE(SUM(m3),0) m3, COALESCE(SUM(total),0) total, COALESCE(SUM(paid),0) paid, MAX(at) last FROM tickets WHERE company_id=? AND status='ok' AND day BETWEEN ? AND ?").get(co.id, from, to);
    const ag = aging(co).filter((c) => c.balance > 0).sort((a, b) => b.overdue - a.overdue || b.balance - a.balance);
    const span = daysBetween(from, to) + 1, pf = addDays(from, -span), pt = addDays(to, -span);
    return { meter: meter(co, from, to), prev: meter(co, pf, pt), tickets: { ...T, credit: T.total - T.paid }, materials: materials(co, from, to).filter((r) => r.trips),
      debts: { total: ag.reduce((s, c) => s + c.balance, 0), overdue: ag.reduce((s, c) => s + c.overdue, 0), rows: ag.slice(0, 3) }, alerts: alerts(co), stock: stock(co),
      cash: { cash: sum(co, '1100'), bank: sum(co, '1110'), wallet: sum(co, '1120') }, liters: q("SELECT COALESCE(SUM(liters),0) v FROM equipment_logs WHERE company_id=? AND status='ok' AND day BETWEEN ? AND ?").get(co.id, from, to).v,
      last: q("SELECT t.id,t.no,t.at,t.qty,t.unit,t.total,m.name material, COALESCE(c.name,t.buyer,'عميل نقدي') customer FROM tickets t JOIN materials m ON m.id=t.material_id LEFT JOIN customers c ON c.id=t.customer_id WHERE t.company_id=? AND t.status='ok' ORDER BY t.at DESC LIMIT 4").all(co.id) };
  }
  function trend(co, days = 30) {
    const from = addDays(dayOf(), -(days - 1)), inc = new Map(), m3 = new Map();
    for (const r of q("SELECT l.day, a.type, SUM(l.debit) d, SUM(l.credit) c FROM lines l JOIN accounts a ON a.company_id=l.company_id AND a.code=l.account WHERE l.company_id=? AND l.day>=? AND a.type IN ('income','expense') GROUP BY l.day, a.type").all(co.id, from)) { const x = inc.get(r.day) || { income: 0, expense: 0 }; x[r.type] = r.type === 'income' ? r.c - r.d : r.d - r.c; inc.set(r.day, x); }
    for (const r of q("SELECT day, SUM(m3) v FROM tickets WHERE company_id=? AND status='ok' AND day>=? GROUP BY day").all(co.id, from)) m3.set(r.day, r.v);
    return Array.from({ length: days }, (_, i) => { const d = addDays(from, i), x = inc.get(d) || { income: 0, expense: 0 }; return { day: d, ...x, net: x.income - x.expense, m3: m3.get(d) || 0 }; });
  }
  function trial(co, to) { const b = byAccount(co, '0000', to); return accounts(co).map((a) => { const v = b[a.code] ? b[a.code].d - b[a.code].c : 0; return { code: a.code, name: a.name, type: a.type, debit: Math.max(0, v), credit: Math.max(0, -v) }; }).filter((r) => r.debit || r.credit); }
  function balance(co, to) {
    const t = trial(co, to), side = (ty, sign) => t.filter((r) => r.type === ty).map((r) => ({ code: r.code, name: r.name, value: sign * (r.debit - r.credit) })), S = (l) => l.reduce((s, r) => s + r.value, 0);
    const assets = side('asset', 1), liabilities = side('liability', -1), equity = side('equity', -1), profit = S(side('income', -1)) - S(side('expense', 1));
    equity.push({ code: '', name: 'صافي الربح من البداية', value: profit });
    return { assets, liabilities, equity, assets_total: S(assets), other_total: S(liabilities) + S(equity) };
  }
  // كشف الكميات اللي اللائحة بتطلبه: المستخرج والمنقول والمخزون
  function quantities(co, from, to) {
    return q('SELECT * FROM materials WHERE company_id=? ORDER BY id').all(co.id).map((m) => {
      const mv = (a, b, kinds) => q(`SELECT COALESCE(SUM(m3),0) v FROM stock_moves WHERE company_id=? AND material_id=? AND day BETWEEN ? AND ? AND kind IN (${kinds})`).get(co.id, m.id, a, b).v;
      const out = (a, b) => q("SELECT COALESCE(SUM(m3),0) v, COUNT(*) n, COALESCE(SUM(amount),0) s FROM tickets WHERE company_id=? AND material_id=? AND status='ok' AND day BETWEEN ? AND ?").get(co.id, m.id, a, b);
      const before = addDays(from, -1), all = "'production','open','count'", open = mv('0000', before, all) - out('0000', before).v + mv(from, to, "'open'"), prod = mv(from, to, "'production'"), adj = mv(from, to, "'count'"), sold = out(from, to);
      const tons = q("SELECT COALESCE(SUM(CASE WHEN gross THEN (gross-tare)/1000.0 ELSE m3*? END),0) v FROM tickets WHERE company_id=? AND material_id=? AND status='ok' AND day BETWEEN ? AND ?").get(m.density, co.id, m.id, from, to).v;
      return { name: m.name, tons, open, production: prod, moved: sold.v, trips: sold.n, adjust: adj, close: open + prod + adj - sold.v, sales: sold.s };
    });
  }
  // ضريبة المبيعات ناقص ضريبة المشتريات، للإقرار
  function vat(co, from, to) {
    const s = q("SELECT COALESCE(SUM(CASE WHEN vat>0 THEN amount+haul END),0) base, COALESCE(SUM(CASE WHEN vat=0 THEN amount+haul END),0) zero, COALESCE(SUM(vat),0) vat FROM tickets WHERE company_id=? AND status='ok' AND day BETWEEN ? AND ?").get(co.id, from, to);
    const p = q("SELECT COALESCE(SUM(amount),0) base, COALESCE(SUM(vat),0) vat FROM purchases WHERE company_id=? AND status='ok' AND vat>0 AND day BETWEEN ? AND ?").get(co.id, from, to);
    return { sales: s, purchases: p, net: s.vat - p.vat };
  }
  function party(co, kind, acc, pid, from, to) {
    const sign = kind === 'customer' ? 1 : -1, open = sign * sum(co, acc, { to: addDays(from, -1), party: kind, pid });
    let b = open;
    const rows = q('SELECT l.day, l.debit, l.credit, e.memo, e.ref, e.ref_id FROM lines l JOIN entries e ON e.id=l.entry_id WHERE l.company_id=? AND l.account=? AND l.party=? AND l.party_id=? AND l.day BETWEEN ? AND ? ORDER BY l.day, l.id').all(co.id, acc, kind, pid, from, to)
      .map((r) => { b += sign * (r.debit - r.credit); return { ...r, balance: b }; });
    return { open, rows, close: b };
  }
  return { pnl, meter, materials, aging, stock, gov, equipment, exits, alerts, home, trend, trial, balance, quantities, vat, party, accounts };
};
