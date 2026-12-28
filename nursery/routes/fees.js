// التحصيل: الاشتراكات، المطالبات، الدفعات، الإيصالات، التذكير، والمصروفات
module.exports = (ctx) => {
  const { app, q, tx, id, iso, U, auth, own, audit, cfg, loc, child, guardians, tellParents, tellRole, notify, claim, ticks } = ctx;
  const { bad, HttpError, money, need, text, num } = U;
  const MONEY = ['manager', 'accountant'];
  const CATS = ['rent', 'salaries', 'food', 'supplies', 'bills', 'repairs', 'marketing', 'other'];

  // ---------- حساب المطالبة ----------
  const paidOf = (invId) => q("SELECT COALESCE(SUM(i.amount),0) s FROM pay_items i JOIN payments p ON p.id = i.payment_id WHERE i.invoice_id = ? AND p.status = 'ok'").get(invId).s;
  function view(i, today) {
    const net = i.amount - i.discount, paid = paidOf(i.id), left = Math.max(0, net - paid);
    const state = i.void_at ? 'void' : left === 0 ? 'paid' : i.due < today ? 'late' : paid ? 'part' : 'due';
    return { ...i, net, paid, left, state };
  }
  const invoicesOf = (cid, today) => q('SELECT * FROM invoices WHERE child_id = ? ORDER BY month DESC, id DESC').all(cid).map((i) => view(i, today));
  const openOf = (cid, today) => invoicesOf(cid, today).filter((i) => !i.void_at && i.left > 0).sort((a, b) => a.due.localeCompare(b.due) || a.id - b.id);

  // ترتيب الطفل بين إخواته في نفس الحضانة: الأول من غير خصم، واللي بعده بخصم الإخوات
  const siblings = (cid) => q("SELECT DISTINCT c.id, c.name, c.joined FROM guardians a JOIN guardians b ON b.user_id = a.user_id JOIN children c ON c.id = b.child_id WHERE a.child_id = ? AND c.status = 'active' ORDER BY c.joined, c.id").all(cid);
  function discountFor(n, c, amount) {
    const s = cfg(n), parts = []; let d = 0;
    if (c.disc_kind === 'pct') { d += Math.round(amount * c.disc / 10000); parts.push(c.disc_why || 'خصم'); }
    if (c.disc_kind === 'fixed') { d += c.disc; parts.push(c.disc_why || 'خصم'); }
    if (s.sibling_pct && siblings(c.id).findIndex((x) => x.id === c.id) > 0) { d += Math.round(amount * s.sibling_pct / 100); parts.push('خصم الإخوات'); }
    return { d: Math.min(d, amount), why: parts.join(' + ') };
  }
  function bill(n, c, month) { // مطالبة شهر لطفل واحد، ولو موجودة ما تتكررش
    if (!c.plan_id || q("SELECT 1 FROM invoices WHERE child_id = ? AND month = ? AND kind = 'month' AND void_at IS NULL").get(c.id, month)) return false;
    const p = q('SELECT * FROM plans WHERE id = ?').get(c.plan_id), { d, why } = discountFor(n, c, p.amount);
    const base = `${month}-${String(cfg(n).due_day).padStart(2, '0')}`, due = c.joined > base ? c.joined : base;
    q('INSERT INTO invoices (nursery_id, child_id, month, title, amount, discount, why, due, created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(n.id, c.id, month, p.name, p.amount, d, why, due, iso());
    return true;
  }
  const billMonth = (n, month) => tx(() => q("SELECT * FROM children WHERE nursery_id = ? AND status = 'active' AND plan_id IS NOT NULL AND substr(joined,1,7) <= ?").all(n.id, month).filter((c) => bill(n, c, month)).length);
  // أول الشهر المطالبات بتنزل لوحدها
  ticks.push((n) => { if (!cfg(n).auto_invoice) return; const m = loc(n).month, k = `bill:${n.id}:${m}`; if (q('SELECT 1 FROM kv WHERE k = ?').get(k)) return; billMonth(n, m); q('INSERT INTO kv (k, v) VALUES (?, ?)').run(k, iso()); });

  // ---------- كشف الشهر ----------
  function ledger(n, month, today) {
    const months = [-3, -2, -1, 0].map((x) => U.addMonths(month, x));
    const paid = new Map(q("SELECT i.invoice_id id, SUM(i.amount) s FROM pay_items i JOIN payments p ON p.id = i.payment_id WHERE p.nursery_id = ? AND p.status = 'ok' GROUP BY i.invoice_id").all(n.id).map((r) => [r.id, r.s]));
    const inv = new Map();
    for (const i of q('SELECT * FROM invoices WHERE nursery_id = ? AND void_at IS NULL').all(n.id)) {
      const net = i.amount - i.discount, p = paid.get(i.id) || 0, left = Math.max(0, net - p);
      if (!inv.has(i.child_id)) inv.set(i.child_id, []);
      inv.get(i.child_id).push({ ...i, net, paid: p, left, state: left === 0 ? 'paid' : i.due < today ? 'late' : p ? 'part' : 'due' });
    }
    const claims = new Map(q("SELECT child_id, COUNT(*) n FROM payments WHERE nursery_id = ? AND status = 'claimed' GROUP BY child_id").all(n.id).map((r) => [r.child_id, r.n]));
    const fam = new Map(); // أطفال بيشتركوا في ولي أمر
    for (const r of q('SELECT user_id, child_id FROM guardians g JOIN children c ON c.id = g.child_id WHERE c.nursery_id = ? AND c.status = \'active\'').all(n.id)) { if (!fam.has(r.user_id)) fam.set(r.user_id, new Set()); fam.get(r.user_id).add(r.child_id); }
    const sib = new Set([...fam.values()].filter((s) => s.size > 1).flatMap((s) => [...s]));
    const last = new Map(q('SELECT child_id, MAX(at) at FROM reminders WHERE nursery_id = ? GROUP BY child_id').all(n.id).map((r) => [r.child_id, r.at]));
    const rows = q('SELECT c.id, c.name, c.photo, c.status, c.room_id, r.name room, c.plan_id FROM children c LEFT JOIN rooms r ON r.id = c.room_id WHERE c.nursery_id = ? ORDER BY c.name').all(n.id).map((c) => {
      const all = inv.get(c.id) || [], open = all.filter((i) => i.left > 0 && i.month <= month), g = q('SELECT u.name, u.phone, g.relation FROM guardians g JOIN users u ON u.id = g.user_id WHERE g.child_id = ? ORDER BY g.main DESC LIMIT 1').get(c.id);
      return { ...c, parent: g?.name || '', relation: g?.relation || '', phone: g?.phone || '', left: open.reduce((a, i) => a + i.left, 0), late: open.filter((i) => i.state === 'late').reduce((a, i) => a + i.left, 0), since: open.filter((i) => i.state === 'late').map((i) => i.due).sort()[0] || null,
        claims: claims.get(c.id) || 0, sib: sib.has(c.id), reminded: last.get(c.id) || null,
        cells: months.map((m) => { const l = all.filter((i) => i.month === m); if (!l.length) return null; return { state: ['late', 'part', 'due'].find((s) => l.some((i) => i.state === s)) || 'paid', left: l.reduce((a, i) => a + i.left, 0) }; }) };
    }).filter((r) => r.status === 'active' || r.left > 0);
    return { months, rows, inv: [...inv.values()].flat() };
  }
  const sum = (l, f) => l.reduce((a, x) => a + f(x), 0);
  function totals(inv, month) {
    const l = inv.filter((i) => i.month === month), by = (s) => l.filter((i) => s.includes(i.state)), kids = (x) => new Set(x.map((i) => i.child_id)).size;
    return { expected: sum(l, (i) => i.net), paid: sum(l, (i) => i.paid), due: sum(by(['due', 'part']), (i) => i.left), due_kids: kids(by(['due', 'part'])), late: sum(by(['late']), (i) => i.left), late_kids: kids(by(['late'])), last_due: by(['due', 'part']).map((i) => i.due).sort().at(-1) || null, count: l.length };
  }
  const monthOf = (req) => (U.isMonth(req.query.month) ? req.query.month : loc(req.nursery).month);
  app.get('/api/fees', auth(...MONEY), (req, res) => {
    const n = req.nursery, l = loc(n), month = monthOf(req), g = ledger(n, month, l.day);
    res.json({ month, months: g.months, rows: g.rows, kpi: totals(g.inv, month), old_late: sum(g.inv.filter((i) => i.state === 'late' && i.month < month), (i) => i.left),
      claims: q("SELECT p.id, p.child_id, p.amount, p.method, p.ref, p.proof, p.at, p.note, c.name child, u.name who FROM payments p JOIN children c ON c.id = p.child_id JOIN users u ON u.id = p.by_id WHERE p.nursery_id = ? AND p.status = 'claimed' ORDER BY p.id").all(n.id),
      last: q("SELECT p.id, p.amount, p.method, p.at, p.receipt, c.name child FROM payments p JOIN children c ON c.id = p.child_id WHERE p.nursery_id = ? AND p.status = 'ok' ORDER BY p.at DESC, p.id DESC LIMIT 6").all(n.id),
      plans: q('SELECT * FROM plans WHERE nursery_id = ? ORDER BY active DESC, amount').all(n.id), inside: ctx.inside(n), missing: q("SELECT COUNT(*) n FROM children c WHERE c.nursery_id = ? AND c.status = 'active' AND c.plan_id IS NOT NULL AND substr(c.joined,1,7) <= ? AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.child_id = c.id AND i.month = ? AND i.kind = 'month' AND i.void_at IS NULL)").get(n.id, month, month).n });
  });
  app.post('/api/fees/month', auth(...MONEY), (req, res) => {
    const m = req.body.month; if (!U.isMonth(m) || m > U.addMonths(loc(req.nursery).month, 12)) throw bad('الشهر غير صحيح');
    const made = billMonth(req.nursery, m); audit(req, 'نزّل مطالبات الشهر', `${m}: ${made}`); res.json({ made });
  });

  function statement(n, c, today) {
    const inv = invoicesOf(c.id, today);
    return { child: { id: c.id, name: c.name, photo: c.photo, room: q('SELECT name FROM rooms WHERE id = ?').get(c.room_id)?.name || '', plan_id: c.plan_id, disc_kind: c.disc_kind, disc: c.disc, disc_why: c.disc_why, joined: c.joined }, plan: q('SELECT name, amount FROM plans WHERE id = ?').get(c.plan_id) || null,
      siblings: siblings(c.id).filter((s) => s.id !== c.id).map((s) => ({ id: s.id, name: s.name })), invoices: inv, left: sum(inv.filter((i) => !i.void_at), (i) => i.left), late: sum(inv.filter((i) => i.state === 'late'), (i) => i.left),
      payments: q("SELECT p.id, p.amount, p.method, p.ref, p.status, p.receipt, p.at, p.day, p.note, p.why, p.proof, u.name who FROM payments p JOIN users u ON u.id = p.by_id WHERE p.child_id = ? ORDER BY p.at DESC, p.id DESC").all(c.id) };
  }
  app.get('/api/fees/child/:id', auth(...MONEY), (req, res) => {
    const c = child(req, req.params.id, { money: true });
    res.json({ ...statement(req.nursery, c, loc(req.nursery).day), guardians: guardians(c.id), reminders: q('SELECT at, amount FROM reminders WHERE child_id = ? ORDER BY id DESC LIMIT 5').all(c.id) });
  });

  // ---------- الدفع ----------
  // المبلغ بيقفل الأقدم فالأقدم، وما ينفعش يزيد عن المستحق
  function allocate(payId, c, amount, today) {
    let rest = amount;
    for (const i of openOf(c.id, today)) { if (!rest) break; const a = Math.min(rest, i.left); q('INSERT INTO pay_items (payment_id, invoice_id, amount) VALUES (?,?,?)').run(payId, i.id, a); rest -= a; }
    if (rest) throw bad(`المبلغ أكبر من المستحق بـ ${rest / 100}. لو دفع مقدم، اختار كام شهر قدام`);
  }
  const nextReceipt = (n) => { q('UPDATE nurseries SET receipt_seq = receipt_seq + 1 WHERE id = ?').run(n.id); return q('SELECT receipt_seq s FROM nurseries WHERE id = ?').get(n.id).s; };
  const method = (n, m) => U.pick(m, Object.keys(U.countryOf(n.country).methods), 'اختار طريقة الدفع');
  const ahead = (n, c, k) => { const m = loc(n).month; for (let i = 0; i <= k; i++) bill(n, c, U.addMonths(m, i)); };
  app.post('/api/fees/pay', auth(...MONEY), (req, res) => {
    const n = req.nursery, b = req.body, c = child(req, b.child_id, { money: true }), l = loc(n), amount = money(b.amount, { min: 0.01 }), day = U.day(b.day) || l.day;
    if (day > l.day) throw bad('تاريخ الدفع لسه ما جاش');
    const r = tx(() => {
      if (b.ahead) ahead(n, c, num(b.ahead, { max: 11, int: true, name: 'عدد الشهور' }));
      const pid = id(q("INSERT INTO payments (nursery_id, child_id, amount, method, ref, status, receipt, note, at, day, by_id) VALUES (?,?,?,?,?,'ok',?,?,?,?,?)").run(n.id, c.id, amount, method(n, b.method), text(b.ref, 60), nextReceipt(n), text(b.note, 200), iso(), day, req.user.id));
      allocate(pid, c, amount, l.day); return pid;
    });
    audit(req, 'سجّل دفعة', `${c.name}: ${amount / 100}`);
    tellParents(c, `وصلت دفعة ${c.name}`, { body: `${amount / 100} ${U.countryOf(n.country).currency}. الإيصال جاهز`, link: `#/pay/${c.id}`, icon: 'receipt', fees: true });
    res.json({ id: r });
  });
  app.post('/api/fees/claims/:id', auth(...MONEY), (req, res) => {
    const p = own(req, 'payments', req.params.id), c = own(req, 'children', p.child_id), n = req.nursery;
    if (p.status !== 'claimed') throw new HttpError(409, 'الدفعة دي اتراجعت قبل كده');
    if (req.body.ok) tx(() => { q("UPDATE payments SET status = 'ok', receipt = ?, decided_by = ? WHERE id = ?").run(nextReceipt(n), req.user.id, p.id); allocate(p.id, c, p.amount, loc(n).day); });
    else q("UPDATE payments SET status = 'rejected', decided_by = ?, why = ? WHERE id = ?").run(req.user.id, need(req.body.why, 'اكتب السبب عشان ولي الأمر يعرف', 200), p.id);
    audit(req, req.body.ok ? 'أكد تحويل' : 'رفض تحويل', `${c.name}: ${p.amount / 100}`);
    notify(n.id, p.by_id, req.body.ok ? `اتأكد تحويل ${c.name}` : `تحويل ${c.name} ما اتأكدش`, { body: req.body.ok ? 'الإيصال جاهز' : text(req.body.why, 200), link: `#/pay/${c.id}`, icon: 'receipt', child: c.id });
    res.json({ ok: true });
  });
  app.post('/api/fees/void/:id', auth('manager'), (req, res) => {
    const p = own(req, 'payments', req.params.id); if (p.status !== 'ok') throw bad('الدفعة دي مش متسجلة كدفعة سارية');
    q("UPDATE payments SET status = 'void', why = ?, decided_by = ? WHERE id = ?").run(need(req.body.why, 'اكتب سبب الإلغاء', 200), req.user.id, p.id);
    audit(req, 'لغى دفعة', `إيصال ${p.receipt}: ${p.amount / 100}. ${text(req.body.why, 200)}`); res.json({ ok: true });
  });
  function receipt(req, p) {
    const n = req.nursery, s = cfg(n), c = own(req, 'children', p.child_id);
    return { no: p.receipt, status: p.status, amount: p.amount, method: p.method, ref: p.ref, at: p.at, day: p.day, note: p.note, child: c.name, room: q('SELECT name FROM rooms WHERE id = ?').get(c.room_id)?.name || '', parent: guardians(c.id)[0]?.name || '', by: q('SELECT name FROM users WHERE id = ?').get(p.decided_by || p.by_id)?.name, vat: s.vat, nursery: n.name, logo: s.logo,
      items: q('SELECT v.title, v.month, v.kind, i.amount FROM pay_items i JOIN invoices v ON v.id = i.invoice_id WHERE i.payment_id = ? ORDER BY v.month').all(p.id), left: sum(openOf(c.id, loc(n).day), (i) => i.left) };
  }
  app.get('/api/fees/receipt/:id', auth(), (req, res) => {
    const p = own(req, 'payments', req.params.id);
    if (!MONEY.includes(req.user.role) && !ctx.guardianOf(req.user, p.child_id)?.sees_fees) throw new HttpError(404, 'الدفعة: مش موجود');
    if (!p.receipt) throw bad('الدفعة دي لسه من غير إيصال');
    res.json(receipt(req, p));
  });

  // ---------- المطالبات الإضافية والتعديل ----------
  app.post('/api/fees/invoice', auth(...MONEY), (req, res) => {
    const n = req.nursery, b = req.body, list = U.ids(b.ids).map((x) => child(req, x, { money: true })), title = need(b.title, 'اكتب المطالبة دي عن إيه', 80), amount = money(b.amount, { min: 0.01 }), due = U.day(b.due) || loc(n).day;
    tx(() => { for (const c of list) { q("INSERT INTO invoices (nursery_id, child_id, month, kind, title, amount, due, created_at) VALUES (?,?,?,'extra',?,?,?,?)").run(n.id, c.id, due.slice(0, 7), title, amount, due, iso()); tellParents(c, `مطالبة جديدة: ${title}`, { body: `${amount / 100} ${U.countryOf(n.country).currency}`, link: `#/pay/${c.id}`, icon: 'wallet', fees: true }); } });
    audit(req, 'أضاف مطالبة', `${title} لـ ${list.length}`); res.json({ made: list.length });
  });
  app.post('/api/fees/invoice/:id', auth(...MONEY), (req, res) => {
    const i = own(req, 'invoices', req.params.id), b = req.body, paid = paidOf(i.id); if (i.void_at) throw bad('المطالبة دي ملغية');
    if (b.void) {
      if (paid) throw bad('عليها دفعة، الغي الدفعة الأول');
      q('UPDATE invoices SET void_at = ?, void_why = ? WHERE id = ?').run(iso(), need(b.why, 'اكتب السبب', 200), i.id); audit(req, 'لغى مطالبة', `${i.title}: ${text(b.why)}`);
    } else {
      const d = money(b.discount, { name: 'الخصم' }), due = U.day(b.due) || i.due;
      if (d > i.amount || i.amount - d < paid) throw bad('الخصم أكبر من الباقي');
      const why = d !== i.discount ? need(b.why, 'اكتب سبب الخصم', 120) : text(b.why, 120) || i.why;
      q('UPDATE invoices SET discount = ?, why = ?, due = ? WHERE id = ?').run(d, why, due, i.id); audit(req, 'عدّل مطالبة', `${i.title}: خصم ${d / 100}، ميعاد ${due}`);
    }
    res.json({ ok: true });
  });
  // التذكير: يوصل في التطبيق، ونفس الطفل مرة واحدة في اليوم عشان ما نزعجش الأهل
  app.post('/api/fees/remind', auth(...MONEY), (req, res) => {
    const n = req.nursery, l = loc(n), cur = U.countryOf(n.country).currency, sent = [], skipped = [];
    const list = req.body.all ? ledger(n, l.month, l.day).rows.filter((r) => r.late).map((r) => r.id) : U.ids(req.body.ids);
    for (const cid of list) {
      const c = child(req, cid, { money: true }), left = sum(openOf(c.id, l.day), (i) => i.left), last = q('SELECT MAX(at) at FROM reminders WHERE child_id = ?').get(c.id).at;
      if (!left || (last && Date.parse(iso()) - Date.parse(last) < 20 * 3600e3)) { skipped.push(c.name); continue; }
      q('INSERT INTO reminders (nursery_id, child_id, by_id, at, amount) VALUES (?,?,?,?,?)').run(n.id, c.id, req.user.id, iso(), left);
      tellParents(c, `تذكير بمصاريف ${c.name}`, { body: `المستحق ${left / 100} ${cur}`, link: `#/pay/${c.id}`, icon: 'wallet', fees: true }); sent.push(c.name);
    }
    audit(req, 'بعت تذكير', sent.join('، ')); res.json({ sent: sent.length, skipped });
  });

  // ---------- الاشتراكات والمصروفات ----------
  app.post('/api/plans', auth('manager'), (req, res) => {
    const b = req.body, name = need(b.name, 'اكتب اسم الاشتراك', 60), amount = money(b.amount, { min: 1 });
    if (b.id) { const p = own(req, 'plans', b.id); q('UPDATE plans SET name = ?, amount = ?, note = ?, active = ? WHERE id = ?').run(name, amount, text(b.note), b.active === 0 ? 0 : 1, p.id); audit(req, 'عدّل اشتراك', `${name}: ${amount / 100}`); return res.json({ id: p.id }); }
    res.json({ id: id(q('INSERT INTO plans (nursery_id, name, amount, note) VALUES (?,?,?,?)').run(req.nursery.id, name, amount, text(b.note))) });
  });
  app.post('/api/fees/terms/:id', auth('manager'), (req, res) => { // اشتراك الطفل وخصمه، من الشهر الجاي
    const c = child(req, req.params.id), b = req.body, plan = b.plan_id ? own(req, 'plans', b.plan_id).id : null, kind = U.pick(b.disc_kind || 'none', ['none', 'pct', 'fixed']);
    const d = kind === 'none' ? 0 : kind === 'pct' ? Math.round(num(b.disc, { min: 0.01, max: 100, name: 'الخصم' }) * 100) : money(b.disc, { min: 0.01, name: 'الخصم' });
    q('UPDATE children SET plan_id = ?, disc_kind = ?, disc = ?, disc_why = ? WHERE id = ?').run(plan, kind, d, kind === 'none' ? '' : need(b.disc_why, 'اكتب سبب الخصم', 80), c.id);
    audit(req, 'عدّل اشتراك طفل', c.name); res.json({ ok: true });
  });
  app.get('/api/expenses', auth(...MONEY), (req, res) => { const m = monthOf(req); res.json({ month: m, cats: CATS, list: q('SELECT e.*, u.name who FROM expenses e JOIN users u ON u.id = e.by_id WHERE e.nursery_id = ? AND substr(e.day,1,7) = ? ORDER BY e.day DESC, e.id DESC').all(req.nursery.id, m), salaries: q("SELECT COALESCE(SUM(salary),0) s FROM users WHERE nursery_id = ? AND active = 1 AND role != 'parent'").get(req.nursery.id).s }); });
  app.post('/api/expenses', auth(...MONEY), (req, res) => {
    const b = req.body, day = U.day(b.day) || loc(req.nursery).day, cat = U.pick(b.cat, CATS, 'اختار نوع المصروف');
    if (b.del) { const e = own(req, 'expenses', b.del); q('DELETE FROM expenses WHERE id = ?').run(e.id); audit(req, 'مسح مصروف', `${e.cat} ${e.amount / 100}`); return res.json({ ok: true }); }
    q('INSERT INTO expenses (nursery_id, day, cat, amount, note, by_id) VALUES (?,?,?,?,?,?)').run(req.nursery.id, day, cat, money(b.amount, { min: 0.01 }), text(b.note), req.user.id); res.json({ ok: true });
  });
  app.get('/api/fees/report', auth(...MONEY), (req, res) => {
    const n = req.nursery, m = monthOf(req), g = ledger(n, m, loc(n).day), nid = n.id;
    const rooms = q('SELECT id, name, pic, color FROM rooms WHERE nursery_id = ? ORDER BY id').all(nid).map((r) => { const s = new Set(g.rows.filter((x) => x.room_id === r.id).map((x) => x.id)), l = g.inv.filter((i) => i.month === m && s.has(i.child_id)); return { ...r, expected: sum(l, (i) => i.net), paid: sum(l, (i) => i.paid) }; }).filter((r) => r.expected);
    const trend = [-5, -4, -3, -2, -1, 0].map((x) => { const k = U.addMonths(m, x); return { month: k, got: q("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE nursery_id = ? AND status = 'ok' AND substr(day,1,7) = ?").get(nid, k).s, spent: q('SELECT COALESCE(SUM(amount),0) s FROM expenses WHERE nursery_id = ? AND substr(day,1,7) = ?').get(nid, k).s }; });
    res.json({ month: m, kpi: totals(g.inv, m), rooms, trend, methods: q("SELECT method, COUNT(*) n, SUM(amount) s FROM payments WHERE nursery_id = ? AND status = 'ok' AND substr(day,1,7) = ? GROUP BY method ORDER BY s DESC").all(nid, m),
      expenses: q('SELECT cat, SUM(amount) s FROM expenses WHERE nursery_id = ? AND substr(day,1,7) = ? GROUP BY cat ORDER BY s DESC').all(nid, m), discounts: sum(g.inv.filter((i) => i.month === m), (i) => i.discount), old_late: sum(g.inv.filter((i) => i.state === 'late'), (i) => i.left) });
  });
  app.get('/api/fees/export', auth(...MONEY), (req, res) => {
    const n = req.nursery, m = monthOf(req), g = ledger(n, m, loc(n).day), S = { paid: 'مدفوع', part: 'جزء', due: 'لسه', late: 'متأخر' };
    audit(req, 'نزّل كشف الشهر', m);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="fees-${m}.csv"` });
    res.send(U.csv([['الطفل', 'الفصل', 'ولي الأمر', 'الموبايل', 'حالة الشهر', 'المستحق'], ...g.rows.map((r) => [r.name, r.room, r.parent, r.phone, S[r.cells[3]?.state] || '', r.left / 100])]));
  });

  // ---------- ولي الأمر ----------
  const mine = (req, cid) => { const c = child(req, cid, { parent: true, staff: false }); if (!req.g.sees_fees) throw new HttpError(403, 'المصاريف عند ولي الأمر الأساسي'); return c; };
  app.get('/api/p/fees/:id', auth(), (req, res) => { const c = mine(req, req.params.id), s = statement(req.nursery, c, loc(req.nursery).day); s.invoices = s.invoices.filter((i) => !i.void_at); s.payments = s.payments.filter((p) => p.status !== 'void'); res.json(s); });
  // ولي الأمر بيبعت إثبات التحويل، والدفعة ما تتحسبش غير لما الحضانة تأكدها
  app.post('/api/p/pay', auth(), (req, res) => {
    const n = req.nursery, b = req.body, c = mine(req, b.child_id), amount = money(b.amount, { min: 1 }), m = method(n, b.method); if (m === 'cash') throw bad('الكاش بيتسجل في الحضانة');
    if (q("SELECT 1 FROM payments WHERE child_id = ? AND status = 'claimed' AND amount = ?").get(c.id, amount)) throw new HttpError(409, 'بعت نفس المبلغ قبل كده ومستني التأكيد');
    if (!text(b.ref) && !b.proof) throw bad('اكتب رقم العملية أو ارفع صورة التحويل');
    tx(() => { const pid = id(q("INSERT INTO payments (nursery_id, child_id, amount, method, ref, status, at, day, by_id) VALUES (?,?,?,?,?,'claimed',?,?,?)").run(n.id, c.id, amount, m, text(b.ref, 60), iso(), loc(n).day, req.user.id)); const f = claim(req, b.proof, 'proof', pid, 'image|application/pdf'); if (f) q('UPDATE payments SET proof = ? WHERE id = ?').run(f, pid); });
    tellRole(n.id, MONEY, `تحويل من أهل ${c.name}`, { body: `${amount / 100} ${U.countryOf(n.country).currency} محتاج تأكيد`, link: '#/fees', icon: 'receipt' });
    res.json({ ok: true });
  });
  Object.assign(ctx, { ledger, totals, openOf, billMonth, bill, siblings });
};
