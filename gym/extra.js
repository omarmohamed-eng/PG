// الدفعة الكبيرة من المزايا: متجر ومخزون، مصروفات وربح، تدريب شخصي، أكواد خصم، عملاء محتملين، تنبيهات،
// تحديات ولوحة أبطال، قائمة انتظار وحضور الحصص، تقارير وتصدير، صور التقدم، قوالب تمارين، عقد وإقرار صحي،
// سجل العمليات، فاتورة ضريبية، موظفين استقبال، صيانة الأجهزة، تقييم المدربين، أعياد الميلاد.
const QRCode = require('qrcode');

module.exports = function extra(app, ctx) {
  const { db, q, auth, memberFor, coachInGym, HttpError, bad, text, isDay, today, addDays, notify, ownersOf, codeDiscount, parseExercises, photoKey, hashPassword } = ctx;
  const num = (v, lo, hi, msg) => { const x = Number(v); if (!(Number.isFinite(x) && x >= lo && x <= hi)) throw bad(msg); return x; };
  const int = (v, lo, hi, msg) => { const x = num(v, lo, hi, msg); if (!Number.isInteger(x)) throw bad(msg); return x; };
  const tx = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const fullOwner = (req) => { if (req.user.perm === 'reception') throw new HttpError(403, 'الصلاحية دي للمالك بس'); };
  const month = () => today().slice(0, 7);
  const payment = (gymId, memberId, amount, method, kind, note) =>
    q('INSERT INTO payments (gym_id, member_id, amount, method, paid_on, note, kind) VALUES (?,?,?,?,?,?,?)').run(gymId, memberId, amount, text(method, 20) || 'نقدي', today(), note, kind);

  // ================= المتجر والمخزون =================
  app.get('/api/products', auth('owner'), (req, res) => {
    const g = req.user.gym_id, m = month();
    const sold = q(`SELECT COALESCE(SUM(i.qty),0) v FROM sale_items i JOIN sales s ON s.id = i.sale_id WHERE i.product_id = ? AND substr(s.day,1,7) = ?`);
    res.json(q('SELECT * FROM products WHERE gym_id = ? AND active = 1 ORDER BY category, name').all(g).map((p) => ({ ...p, sold_month: sold.get(p.id, m).v })));
  });
  const productBody = (b) => ({
    name: text(b.name, 60) || (() => { throw bad('اكتب اسم المنتج'); })(), category: text(b.category, 30),
    price: num(b.price, 0, 100000, 'السعر غير صحيح'), cost: num(b.cost || 0, 0, 100000, 'التكلفة غير صحيحة'),
    stock: int(b.stock || 0, 0, 100000, 'الكمية غير صحيحة'), min_stock: int(b.min_stock ?? 5, 0, 10000, 'حد التنبيه غير صحيح'),
  });
  app.post('/api/products', auth('owner'), (req, res) => {
    const p = productBody(req.body || {});
    const id = q('INSERT INTO products (gym_id, name, category, price, cost, stock, min_stock) VALUES (?,?,?,?,?,?,?)')
      .run(req.user.gym_id, p.name, p.category, p.price, p.cost, p.stock, p.min_stock).lastInsertRowid;
    res.json({ id: Number(id) });
  });
  const ownProduct = (req) => {
    const p = q('SELECT * FROM products WHERE id = ? AND gym_id = ? AND active = 1').get(Number(req.params.id), req.user.gym_id);
    if (!p) throw new HttpError(404, 'المنتج غير موجود');
    return p;
  };
  app.put('/api/products/:id', auth('owner'), (req, res) => {
    const old = ownProduct(req), p = productBody({ ...old, ...req.body });
    q('UPDATE products SET name = ?, category = ?, price = ?, cost = ?, stock = ?, min_stock = ? WHERE id = ?').run(p.name, p.category, p.price, p.cost, p.stock, p.min_stock, old.id);
    res.json({ ok: true });
  });
  app.delete('/api/products/:id', auth('owner'), (req, res) => { q('UPDATE products SET active = 0 WHERE id = ?').run(ownProduct(req).id); res.json({ ok: true }); });
  // استلام بضاعة (مسموح للاستقبال)
  app.post('/api/products/:id/stock', auth('owner'), (req, res) => {
    const p = ownProduct(req), qty = int(req.body?.qty, 1, 10000, 'الكمية غير صحيحة');
    q('UPDATE products SET stock = stock + ? WHERE id = ?').run(qty, p.id);
    res.json({ ok: true, stock: p.stock + qty });
  });
  app.post('/api/sales', auth('owner'), (req, res) => {
    const b = req.body || {}, g = req.user.gym_id;
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map((i) => ({ id: Number(i.product_id), qty: int(i.qty, 1, 1000, 'الكمية غير صحيحة') }));
    if (!items.length) throw bad('اختار منتج واحد على الأقل');
    const member = b.member_id ? memberFor(req, b.member_id) : null;
    const out = tx(() => {
      let total = 0, cost = 0;
      const lines = items.map((i) => {
        const p = q('SELECT * FROM products WHERE id = ? AND gym_id = ? AND active = 1').get(i.id, g);
        if (!p) throw bad('منتج غير موجود');
        if (p.stock < i.qty) throw bad(`الكمية المتاحة من ${p.name} ${p.stock} بس`);
        total += p.price * i.qty; cost += p.cost * i.qty;
        return { p, qty: i.qty };
      });
      const sid = Number(q('INSERT INTO sales (gym_id, member_id, total, cost, method, day, by_user) VALUES (?,?,?,?,?,?,?)')
        .run(g, member?.id ?? null, total, cost, text(b.method, 20) || 'نقدي', today(), req.user.id).lastInsertRowid);
      for (const { p, qty } of lines) {
        q('INSERT INTO sale_items (sale_id, product_id, name, qty, price) VALUES (?,?,?,?,?)').run(sid, p.id, p.name, qty, p.price);
        q('UPDATE products SET stock = stock - ? WHERE id = ?').run(qty, p.id);
        if (p.stock - qty <= p.min_stock) notify(g, ownersOf(g), 'منتج قرب يخلص', `${p.name} · ${p.stock - qty}`, '#/shop', 'circle-alert', `low:${p.id}:${today()}`);
      }
      // البيع بيتسجل كدفعة عشان يدخل في دخل الشهر والفاتورة الضريبية
      const pid = Number(payment(g, member?.id ?? req.user.id, total, b.method, 'shop', 'متجر: ' + lines.map((l) => `${l.p.name} × ${l.qty}`).join('، ')).lastInsertRowid);
      return { id: sid, total, payment_id: pid };
    });
    res.json(out);
  });
  app.get('/api/sales', auth('owner'), (req, res) => {
    const g = req.user.gym_id, t = today(), m = month();
    const rows = q(`SELECT s.*, u.name member_name FROM sales s LEFT JOIN users u ON u.id = s.member_id WHERE s.gym_id = ? ORDER BY s.id DESC LIMIT 60`).all(g);
    const items = q('SELECT name, qty, price FROM sale_items WHERE sale_id = ?');
    res.json({
      today: q('SELECT COALESCE(SUM(total),0) v, COUNT(*) n FROM sales WHERE gym_id = ? AND day = ?').get(g, t),
      month: q('SELECT COALESCE(SUM(total),0) v, COALESCE(SUM(total - cost),0) profit FROM sales WHERE gym_id = ? AND substr(day,1,7) = ?').get(g, m),
      top: q(`SELECT i.name, SUM(i.qty) qty, SUM(i.qty * i.price) total FROM sale_items i JOIN sales s ON s.id = i.sale_id
              WHERE s.gym_id = ? AND substr(s.day,1,7) = ? GROUP BY i.name ORDER BY qty DESC LIMIT 5`).all(g, m),
      sales: rows.map((s) => ({ ...s, items: items.all(s.id) })),
    });
  });

  // ================= المصروفات والربح =================
  app.get('/api/expenses', auth('owner'), (req, res) => {
    const m = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : month();
    res.json(q('SELECT * FROM expenses WHERE gym_id = ? AND substr(day,1,7) = ? ORDER BY day DESC, id DESC').all(req.user.gym_id, m));
  });
  app.post('/api/expenses', auth('owner'), (req, res) => {
    const b = req.body || {}, cat = text(b.category, 30);
    if (!cat) throw bad('اختار نوع المصروف');
    const id = q('INSERT INTO expenses (gym_id, category, amount, day, note) VALUES (?,?,?,?,?)')
      .run(req.user.gym_id, cat, num(b.amount, 0.01, 10000000, 'المبلغ غير صحيح'), isDay(b.day) ? b.day : today(), text(b.note, 200)).lastInsertRowid;
    res.json({ id: Number(id) });
  });
  app.delete('/api/expenses/:id', auth('owner'), (req, res) => {
    q('DELETE FROM expenses WHERE id = ? AND gym_id = ?').run(Number(req.params.id), req.user.gym_id); res.json({ ok: true });
  });
  function commissions(gymId, m, coachId = null) {
    return q(`SELECT COALESCE(SUM(p.price * 1.0 / p.sessions * p.commission / 100),0) v FROM pt_sessions s JOIN pt_subs p ON p.id = s.pt_sub_id
              WHERE p.gym_id = ? AND substr(s.day,1,7) = ? ${coachId ? 'AND p.coach_id = ?' : ''}`).get(...[gymId, m, coachId].filter((x) => x !== null)).v;
  }
  app.get('/api/profit', auth('owner'), (req, res) => {
    const g = req.user.gym_id, t = today(), out = [];
    for (let i = 5; i >= 0; i--) {
      const m = new Date(Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1 - i, 1)).toISOString().slice(0, 7);
      const byKind = Object.fromEntries(q("SELECT kind, COALESCE(SUM(amount),0) v FROM payments WHERE gym_id = ? AND substr(paid_on,1,7) = ? GROUP BY kind").all(g, m).map((r) => [r.kind, r.v]));
      const shopCost = q('SELECT COALESCE(SUM(cost),0) v FROM sales WHERE gym_id = ? AND substr(day,1,7) = ?').get(g, m).v;
      const exp = q('SELECT category, SUM(amount) v FROM expenses WHERE gym_id = ? AND substr(day,1,7) = ? GROUP BY category ORDER BY v DESC').all(g, m);
      const expTotal = exp.reduce((a, e) => a + e.v, 0), comm = commissions(g, m);
      const income = (byKind.sub || 0) + (byKind.pt || 0) + (byKind.shop || 0);
      out.push({ month: m, subs: byKind.sub || 0, pt: byKind.pt || 0, shop: byKind.shop || 0, income, shop_cost: shopCost,
        expenses: expTotal, expense_cats: exp, commissions: Math.round(comm * 100) / 100, net: Math.round((income - shopCost - expTotal - comm) * 100) / 100 });
    }
    res.json(out);
  });

  // ================= التدريب الشخصي =================
  app.get('/api/pt-packages', auth('owner', 'coach'), (req, res) => res.json(q('SELECT * FROM pt_packages WHERE gym_id = ? AND active = 1 ORDER BY sessions').all(req.user.gym_id)));
  app.post('/api/pt-packages', auth('owner'), (req, res) => {
    const b = req.body || {}, name = text(b.name, 60);
    if (!name) throw bad('اكتب اسم الباقة');
    const id = q('INSERT INTO pt_packages (gym_id, name, sessions, price, commission) VALUES (?,?,?,?,?)')
      .run(req.user.gym_id, name, int(b.sessions, 1, 200, 'عدد الحصص غير صحيح'), num(b.price, 0, 100000, 'السعر غير صحيح'), num(b.commission ?? 40, 0, 100, 'العمولة بين 0 و 100')).lastInsertRowid;
    res.json({ id: Number(id) });
  });
  app.delete('/api/pt-packages/:id', auth('owner'), (req, res) => { q('UPDATE pt_packages SET active = 0 WHERE id = ? AND gym_id = ?').run(Number(req.params.id), req.user.gym_id); res.json({ ok: true }); });
  app.post('/api/members/:id/pt', auth('owner'), (req, res) => {
    const m = memberFor(req, req.params.id), b = req.body || {};
    const pk = q('SELECT * FROM pt_packages WHERE id = ? AND gym_id = ? AND active = 1').get(Number(b.package_id), req.user.gym_id);
    if (!pk) throw bad('اختار باقة التدريب');
    const coach = coachInGym(req, b.coach_id ?? m.coach_id);
    if (!coach) throw bad('اختار المدرب');
    const paid = b.paid === '' || b.paid == null ? pk.price : num(b.paid, 0, pk.price, 'المبلغ المدفوع غير صحيح');
    const id = tx(() => {
      const id = Number(q('INSERT INTO pt_subs (gym_id, member_id, coach_id, name, sessions, price, commission, created_day) VALUES (?,?,?,?,?,?,?,?)')
        .run(req.user.gym_id, m.id, coach, pk.name, pk.sessions, pk.price, pk.commission, today()).lastInsertRowid);
      if (paid > 0) payment(req.user.gym_id, m.id, paid, b.method, 'pt', 'تدريب شخصي: ' + pk.name);
      return id;
    });
    notify(req.user.gym_id, coach, 'متدرب جديد في التدريب الشخصي', `${m.name} · ${pk.name}`, '#/member/' + m.id, 'dumbbell');
    notify(req.user.gym_id, m.id, 'اشتركت في التدريب الشخصي', `${pk.name} · ${pk.sessions}`, '#/pt', 'dumbbell');
    res.json({ id });
  });
  app.post('/api/pt/:id/session', auth('owner', 'coach'), (req, res) => {
    const p = q('SELECT * FROM pt_subs WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!p) throw new HttpError(404, 'غير موجود');
    if (req.user.role === 'coach' && p.coach_id !== req.user.id) throw new HttpError(403, 'غير مسموح');
    const used = q('SELECT COUNT(*) v FROM pt_sessions WHERE pt_sub_id = ?').get(p.id).v;
    if (used >= p.sessions) throw bad('الحصص خلصت، محتاج يجدد الباقة');
    q('INSERT INTO pt_sessions (pt_sub_id, day, note) VALUES (?,?,?)').run(p.id, today(), text(req.body?.note, 200));
    const left = p.sessions - used - 1;
    notify(p.gym_id, p.member_id, 'اتسجلت حصة تدريب شخصي', left ? `باقي ${left}` : 'دي كانت آخر حصة في الباقة', '#/pt', 'dumbbell');
    res.json({ ok: true, left });
  });
  app.get('/api/member/pt', auth('member'), (req, res) => {
    res.json(q(`SELECT p.*, (SELECT COUNT(*) FROM pt_sessions s WHERE s.pt_sub_id = p.id) used, u.name coach_name, u.photo_v coach_photo_v, u.id coach_user_id
                FROM pt_subs p JOIN users u ON u.id = p.coach_id WHERE p.member_id = ? ORDER BY p.id DESC`).all(req.user.id)
      .map((p) => ({ ...p, log: q('SELECT day, note FROM pt_sessions WHERE pt_sub_id = ? ORDER BY id DESC LIMIT 30').all(p.id) })));
  });
  app.get('/api/coach/pt', auth('coach'), (req, res) => {
    const u = req.user, m = month();
    res.json({
      commission_month: Math.round(commissions(u.gym_id, m, u.id) * 100) / 100,
      sessions_month: q('SELECT COUNT(*) v FROM pt_sessions s JOIN pt_subs p ON p.id = s.pt_sub_id WHERE p.coach_id = ? AND substr(s.day,1,7) = ?').get(u.id, m).v,
      clients: q(`SELECT p.*, (SELECT COUNT(*) FROM pt_sessions s WHERE s.pt_sub_id = p.id) used, x.name, x.photo_v, x.id member_id
                  FROM pt_subs p JOIN users x ON x.id = p.member_id WHERE p.coach_id = ? ORDER BY p.id DESC`).all(u.id),
      rating: q("SELECT ROUND(AVG(stars),1) avg, COUNT(*) n FROM coach_ratings WHERE coach_id = ?").get(u.id),
      reviews: q("SELECT r.stars, r.comment, r.month, x.name FROM coach_ratings r JOIN users x ON x.id = r.member_id WHERE r.coach_id = ? AND r.comment <> '' ORDER BY r.id DESC LIMIT 5").all(u.id),
    });
  });

  // ================= أكواد الخصم =================
  app.get('/api/codes', auth('owner'), (req, res) => res.json(q('SELECT * FROM codes WHERE gym_id = ? AND active = 1 ORDER BY id DESC').all(req.user.gym_id)));
  app.post('/api/codes', auth('owner'), (req, res) => {
    const b = req.body || {}, code = text(b.code, 30).toUpperCase().replace(/\s+/g, '');
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw bad('الكود حروف إنجليزي وأرقام (3 على الأقل)');
    const kind = b.kind === 'amount' ? 'amount' : 'pct';
    const value = num(b.value, 0.01, kind === 'pct' ? 100 : 100000, 'قيمة الخصم غير صحيحة');
    if (q('SELECT 1 FROM codes WHERE gym_id = ? AND code = ?').get(req.user.gym_id, code)) throw bad('الكود موجود من قبل');
    const id = q('INSERT INTO codes (gym_id, code, kind, value, max_uses, expires) VALUES (?,?,?,?,?,?)')
      .run(req.user.gym_id, code, kind, value, int(b.max_uses || 0, 0, 100000, 'عدد المرات غير صحيح'), isDay(b.expires) ? b.expires : null).lastInsertRowid;
    res.json({ id: Number(id) });
  });
  app.delete('/api/codes/:id', auth('owner'), (req, res) => { q('UPDATE codes SET active = 0 WHERE id = ? AND gym_id = ?').run(Number(req.params.id), req.user.gym_id); res.json({ ok: true }); });
  app.get('/api/codes/check', auth('owner', 'member'), (req, res) => {
    const plan = q('SELECT * FROM plans WHERE id = ? AND gym_id = ?').get(Number(req.query.plan_id), req.user.gym_id);
    if (!plan) throw bad('اختر باقة');
    const d = codeDiscount(req.user.gym_id, req.query.code, plan.price);
    res.json({ code: d.code, off: d.off, price: Math.round((plan.price - d.off) * 100) / 100 });
  });

  // ================= العملاء المحتملين =================
  const LEAD = ['new', 'contacted', 'trial', 'won', 'lost'];
  app.get('/api/leads', auth('owner'), (req, res) => {
    const g = req.user.gym_id;
    // لو العميل اشترك برقم جواله يتقفل كـ "اشترك" لوحده
    q(`UPDATE leads SET status = 'won', member_id = (SELECT id FROM users u WHERE u.phone = leads.phone AND u.gym_id = leads.gym_id AND u.role = 'member')
       WHERE gym_id = ? AND status <> 'won' AND EXISTS (SELECT 1 FROM users u WHERE u.phone = leads.phone AND u.gym_id = leads.gym_id AND u.role = 'member')`).run(g);
    res.json(q('SELECT * FROM leads WHERE gym_id = ? ORDER BY CASE status WHEN \'won\' THEN 1 WHEN \'lost\' THEN 2 ELSE 0 END, COALESCE(next_day, \'9999\'), id DESC').all(g));
  });
  app.post('/api/leads', auth('owner'), (req, res) => {
    const b = req.body || {}, name = text(b.name, 60), phone = String(b.phone || '').replace(/[^\d+]/g, '');
    if (!name) throw bad('اكتب الاسم');
    if (phone.length < 8) throw bad('رقم الجوال غير صحيح');
    const id = q('INSERT INTO leads (gym_id, name, phone, source, note, next_day) VALUES (?,?,?,?,?,?)')
      .run(req.user.gym_id, name, phone, text(b.source, 30), text(b.note, 300), isDay(b.next_day) ? b.next_day : today()).lastInsertRowid;
    res.json({ id: Number(id) });
  });
  app.put('/api/leads/:id', auth('owner'), (req, res) => {
    const l = q('SELECT * FROM leads WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!l) throw new HttpError(404, 'غير موجود');
    const b = req.body || {}, status = b.status ?? l.status;
    if (!LEAD.includes(status)) throw bad('الحالة غير صحيحة');
    q('UPDATE leads SET status = ?, note = ?, next_day = ? WHERE id = ?').run(status, text(b.note ?? l.note, 300), b.next_day !== undefined ? (isDay(b.next_day) ? b.next_day : null) : l.next_day, l.id);
    res.json({ ok: true });
  });
  app.delete('/api/leads/:id', auth('owner'), (req, res) => { q('DELETE FROM leads WHERE id = ? AND gym_id = ?').run(Number(req.params.id), req.user.gym_id); res.json({ ok: true }); });

  // ================= التنبيهات =================
  function autoNotices(u) {
    const t = today(), g = u.gym_id;
    if (u.role === 'member') {
      const s = q('SELECT * FROM subscriptions WHERE member_id = ? AND end_date >= ? ORDER BY end_date DESC LIMIT 1').get(u.id, t);
      if (s) { const left = Math.round((Date.parse(s.end_date) - Date.parse(t)) / 864e5); if (left <= 3) notify(g, u.id, 'اشتراكك قرب يخلص', `باقي ${left} · ${s.end_date}`, '#/plan', 'alarm-clock', 'end:' + s.id); }
      if (u.birthday && u.birthday.slice(5) === t.slice(5)) notify(g, u.id, 'كل سنة وأنت طيب 🎉', 'الصالة كلها بتتمنالك سنة مليانة إنجازات', '', 'party-popper', 'bd:' + t.slice(0, 4));
      if (!u.signed_at) notify(g, u.id, 'وقّع عقد الاشتراك', 'خطوة واحدة من موبايلك', '#/contract', 'pencil', 'sign');
    } else if (u.role === 'owner' && u.perm !== 'reception') {
      const due = q("SELECT COUNT(*) v FROM leads WHERE gym_id = ? AND status IN ('new','contacted','trial') AND next_day <= ?").get(g, t).v;
      if (due) notify(g, u.id, 'متابعة عملاء محتملين النهارده', `${due}`, '#/leads', 'user-plus', 'leads:' + t);
      const eq = q("SELECT COUNT(*) v FROM equipment WHERE gym_id = ? AND active = 1 AND (status <> 'ok' OR date(COALESCE(last_service,'2000-01-01'), '+' || every_days || ' days') <= ?)").get(g, t).v;
      if (eq) notify(g, u.id, 'أجهزة محتاجة صيانة', `${eq}`, '#/equipment', 'settings', 'eq:' + t);
      const bd = q("SELECT COUNT(*) v FROM users WHERE gym_id = ? AND role = 'member' AND active = 1 AND substr(birthday,6) = ?").get(g, t.slice(5)).v;
      if (bd) notify(g, u.id, 'أعياد ميلاد النهارده', `${bd}`, '#/', 'party-popper', 'bd:' + t);
    }
  }
  app.get('/api/notifications', auth(), (req, res) => {
    autoNotices(req.user);
    app.locals.onNotifs?.(req.user);
    res.json({
      unread: q('SELECT COUNT(*) v FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).v,
      items: q('SELECT id, icon, title, body, link, read, cat, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 40').all(req.user.id),
    });
  });
  app.post('/api/notifications/read', auth(), (req, res) => {
    if (req.body?.id) q('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?').run(Number(req.body.id), req.user.id);
    else q('UPDATE notifications SET read = 1 WHERE user_id = ?').run(req.user.id);
    res.json({ ok: true });
  });

  // ================= التحديات ولوحة الأبطال =================
  const pointsSql = `SELECT u.id, u.name, u.photo_v,
      (SELECT COUNT(*) FROM checkins c WHERE c.member_id = u.id AND c.day BETWEEN ? AND ?) * 10 +
      (SELECT COUNT(*) FROM workout_logs w WHERE w.member_id = u.id AND w.day BETWEEN ? AND ?) * 5 +
      (SELECT COUNT(*) FROM class_attendance a WHERE a.member_id = u.id AND a.day BETWEEN ? AND ?) * 5 points,
      (SELECT COUNT(*) FROM checkins c WHERE c.member_id = u.id AND c.day BETWEEN ? AND ?) visits
      FROM users u WHERE u.gym_id = ? AND u.role = 'member' AND u.active = 1 ORDER BY points DESC, visits DESC, u.name`;
  function board(gymId, from, to) {
    return q(pointsSql).all(from, to, from, to, from, to, from, to, gymId).filter((r) => r.points > 0).map((r, i) => ({ ...r, rank: i + 1 }));
  }
  app.get('/api/leaderboard', auth(), (req, res) => {
    const t = today(), from = t.slice(0, 8) + '01';
    const all = board(req.user.gym_id, from, t);
    res.json({ month: t.slice(0, 7), top: all.slice(0, 10), me: all.find((r) => r.id === req.user.id) || null, total: all.length });
  });
  function challengeView(c, userId) {
    const sql = c.kind === 'checkins'
      ? 'SELECT member_id id, COUNT(*) n FROM checkins WHERE gym_id = ? AND day BETWEEN ? AND ? GROUP BY member_id ORDER BY n DESC'
      : 'SELECT l.member_id id, COUNT(*) n FROM workout_logs l JOIN users u ON u.id = l.member_id WHERE u.gym_id = ? AND l.day BETWEEN ? AND ? GROUP BY l.member_id ORDER BY n DESC';
    const rows = q(sql).all(c.gym_id, c.start_day, c.end_day);
    const name = q('SELECT name, photo_v FROM users WHERE id = ?');
    return { ...c, done: rows.filter((r) => r.n >= c.target).length, joined: rows.length,
      mine: userId ? (rows.find((r) => r.id === userId)?.n || 0) : null,
      top: rows.slice(0, 3).map((r) => ({ id: r.id, n: r.n, ...name.get(r.id) })) };
  }
  app.get('/api/challenges', auth(), (req, res) => {
    const t = today();
    res.json(q('SELECT * FROM challenges WHERE gym_id = ? AND end_day >= ? ORDER BY start_day').all(req.user.gym_id, addDays(t, -30))
      .map((c) => ({ ...challengeView(c, req.user.role === 'member' ? req.user.id : null), active: c.start_day <= t && c.end_day >= t })));
  });
  app.post('/api/challenges', auth('owner', 'coach'), (req, res) => {
    const b = req.body || {}, title = text(b.title, 80);
    if (!title) throw bad('اكتب اسم التحدي');
    if (!isDay(b.start_day) || !isDay(b.end_day) || b.end_day < b.start_day) throw bad('التواريخ غير صحيحة');
    const id = q('INSERT INTO challenges (gym_id, title, kind, target, start_day, end_day, reward, photo) VALUES (?,?,?,?,?,?,?,?)')
      .run(req.user.gym_id, title, b.kind === 'workouts' ? 'workouts' : 'checkins', int(b.target, 1, 365, 'الهدف غير صحيح'), b.start_day, b.end_day, text(b.reward, 100), photoKey(b.photo)).lastInsertRowid;
    const members = q("SELECT id FROM users WHERE gym_id = ? AND role = 'member' AND active = 1").all(req.user.gym_id).map((r) => r.id);
    notify(req.user.gym_id, members, 'تحدي جديد: ' + title, text(b.reward, 100), '#/challenges', 'trophy', 'ch:' + id);
    res.json({ id: Number(id) });
  });
  app.delete('/api/challenges/:id', auth('owner', 'coach'), (req, res) => { q('DELETE FROM challenges WHERE id = ? AND gym_id = ?').run(Number(req.params.id), req.user.gym_id); res.json({ ok: true }); });

  // ================= قائمة الانتظار وحضور الحصص =================
  const ownClass = (req) => {
    const c = q('SELECT * FROM classes WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!c) throw new HttpError(404, 'الحصة غير موجودة');
    return c;
  };
  app.post('/api/classes/:id/waitlist', auth('member'), (req, res) => {
    const c = ownClass(req);
    const had = q('DELETE FROM class_waitlist WHERE class_id = ? AND member_id = ?').run(c.id, req.user.id).changes;
    if (!had) {
      if (q('SELECT 1 FROM bookings WHERE class_id = ? AND member_id = ?').get(c.id, req.user.id)) throw bad('أنت حاجز في الحصة بالفعل');
      q('INSERT INTO class_waitlist (class_id, member_id) VALUES (?,?)').run(c.id, req.user.id);
    }
    const pos = had ? null : q('SELECT COUNT(*) v FROM class_waitlist WHERE class_id = ? AND id <= (SELECT id FROM class_waitlist WHERE class_id = ? AND member_id = ?)').get(c.id, c.id, req.user.id).v;
    res.json({ waiting: !had, position: pos });
  });
  app.get('/api/classes/:id/roster', auth('owner', 'coach'), (req, res) => {
    const c = ownClass(req), t = today();
    const came = q('SELECT 1 FROM class_attendance WHERE class_id = ? AND member_id = ? AND day = ?');
    res.json({
      class: c,
      booked: q('SELECT u.id, u.name, u.phone, u.photo_v FROM bookings b JOIN users u ON u.id = b.member_id WHERE b.class_id = ? ORDER BY u.name').all(c.id).map((m) => ({ ...m, came: !!came.get(c.id, m.id, t) })),
      waitlist: q('SELECT u.id, u.name, u.photo_v FROM class_waitlist w JOIN users u ON u.id = w.member_id WHERE w.class_id = ? ORDER BY w.id').all(c.id),
    });
  });
  app.post('/api/classes/:id/attend', auth('owner', 'coach'), (req, res) => {
    const c = ownClass(req), m = q("SELECT id FROM users WHERE id = ? AND gym_id = ? AND role = 'member'").get(Number(req.body?.member_id), req.user.gym_id);
    if (!m) throw new HttpError(404, 'العضو غير موجود');
    const had = q('DELETE FROM class_attendance WHERE class_id = ? AND member_id = ? AND day = ?').run(c.id, m.id, today()).changes;
    if (!had) q('INSERT INTO class_attendance (class_id, member_id, day) VALUES (?,?,?)').run(c.id, m.id, today());
    res.json({ came: !had });
  });

  // ================= التقارير والتصدير =================
  app.get('/api/reports', auth('owner'), (req, res) => {
    const g = req.user.gym_id, t = today();
    const from = isDay(req.query.from) ? req.query.from : addDays(t, -29), to = isDay(req.query.to) ? req.query.to : t;
    const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
    for (const r of q('SELECT day, at FROM checkins WHERE gym_id = ? AND day BETWEEN ? AND ?').all(g, from, to)) {
      const h = +String(r.at).slice(11, 13); if (h >= 0 && h < 24) heat[new Date(r.day + 'T00:00:00Z').getUTCDay()][h]++;
    }
    // نسبة التجديد: من الاشتراكات اللي خلصت في الفترة، كام واحد جدد خلال 15 يوم
    const ended = q('SELECT id, member_id, end_date FROM subscriptions WHERE gym_id = ? AND end_date BETWEEN ? AND ?').all(g, from, to);
    const renewedQ = q('SELECT 1 FROM subscriptions WHERE member_id = ? AND start_date > ? AND start_date <= ?');
    const renewed = ended.filter((s) => renewedQ.get(s.member_id, addDays(s.end_date, -30), addDays(s.end_date, 15))).length;
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const m = new Date(Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1 - i, 1)).toISOString().slice(0, 7);
      months.push({ month: m, joined: q("SELECT COUNT(*) v FROM users WHERE gym_id = ? AND role = 'member' AND substr(created_at,1,7) = ?").get(g, m).v,
        visits: q('SELECT COUNT(*) v FROM checkins WHERE gym_id = ? AND substr(day,1,7) = ?').get(g, m).v });
    }
    res.json({
      from, to,
      by_kind: q('SELECT kind, SUM(amount) v, COUNT(*) n FROM payments WHERE gym_id = ? AND paid_on BETWEEN ? AND ? GROUP BY kind ORDER BY v DESC').all(g, from, to),
      by_method: q('SELECT method, SUM(amount) v, COUNT(*) n FROM payments WHERE gym_id = ? AND paid_on BETWEEN ? AND ? GROUP BY method ORDER BY v DESC').all(g, from, to),
      by_plan: q('SELECT plan_name, COUNT(*) n, SUM(price) v FROM subscriptions WHERE gym_id = ? AND start_date BETWEEN ? AND ? GROUP BY plan_name ORDER BY v DESC').all(g, from, to),
      heat, renewal: { ended: ended.length, renewed, pct: ended.length ? Math.round(renewed / ended.length * 100) : null }, months,
      coaches: q(`SELECT u.id, u.name, u.photo_v,
                  (SELECT COUNT(*) FROM users m WHERE m.coach_id = u.id AND m.active = 1) members,
                  (SELECT COUNT(*) FROM pt_sessions s JOIN pt_subs p ON p.id = s.pt_sub_id WHERE p.coach_id = u.id AND s.day BETWEEN ? AND ?) pt_sessions,
                  (SELECT ROUND(AVG(stars),1) FROM coach_ratings r WHERE r.coach_id = u.id) rating,
                  (SELECT COUNT(*) FROM checkins c JOIN users m ON m.id = c.member_id WHERE m.coach_id = u.id AND c.day BETWEEN ? AND ?) visits
                  FROM users u WHERE u.gym_id = ? AND u.role = 'coach' AND u.active = 1 ORDER BY members DESC`).all(from, to, from, to, g),
      discounts: q("SELECT code, COUNT(*) n, SUM(discount) v FROM subscriptions WHERE gym_id = ? AND code <> '' AND start_date BETWEEN ? AND ? GROUP BY code").all(g, from, to),
    });
  });
  // ملفات CSV بترميز UTF-8 مع BOM عشان Excel يقرا العربي صح
  const EXPORTS = {
    members: ["SELECT u.name AS 'الاسم', u.phone AS 'الجوال', u.gender AS 'النوع', u.goal AS 'الهدف', c.name AS 'المدرب', (SELECT MAX(end_date) FROM subscriptions s WHERE s.member_id = u.id) AS 'نهاية الاشتراك', substr(u.created_at,1,10) AS 'تاريخ التسجيل' FROM users u LEFT JOIN users c ON c.id = u.coach_id WHERE u.gym_id = ? AND u.role = 'member' AND u.active = 1 ORDER BY u.name"],
    payments: ["SELECT p.paid_on AS 'التاريخ', u.name AS 'العضو', p.kind AS 'النوع', p.method AS 'الطريقة', p.amount AS 'المبلغ', COALESCE(s.plan_name, p.note, '') AS 'البيان' FROM payments p JOIN users u ON u.id = p.member_id LEFT JOIN subscriptions s ON s.id = p.subscription_id WHERE p.gym_id = ? ORDER BY p.paid_on DESC"],
    checkins: ["SELECT c.day AS 'اليوم', substr(c.at,12,5) AS 'الوقت', u.name AS 'العضو', u.phone AS 'الجوال' FROM checkins c JOIN users u ON u.id = c.member_id WHERE c.gym_id = ? ORDER BY c.at DESC LIMIT 20000"],
    sales: ["SELECT s.day AS 'اليوم', i.name AS 'المنتج', i.qty AS 'الكمية', i.price AS 'السعر', i.qty * i.price AS 'الإجمالي', s.method AS 'الطريقة' FROM sale_items i JOIN sales s ON s.id = i.sale_id WHERE s.gym_id = ? ORDER BY s.id DESC"],
    expenses: ["SELECT day AS 'اليوم', category AS 'النوع', amount AS 'المبلغ', note AS 'ملاحظة' FROM expenses WHERE gym_id = ? ORDER BY day DESC"],
  };
  app.get('/api/export/:kind', auth('owner'), (req, res) => {
    const kind = String(req.params.kind).replace(/\.csv$/, ''), e = EXPORTS[kind];
    if (!e) throw new HttpError(404, 'غير موجود');
    const rows = q(e[0]).all(req.user.gym_id);
    const cols = rows.length ? Object.keys(rows[0]) : [];
    const cell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const csv = '\uFEFF' + [cols.map(cell).join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${kind}-${today()}.csv"` }).send(csv);
  });

  // ================= صور التقدم (قبل وبعد) =================
  app.post('/api/members/:id/photos', auth(), (req, res) => {
    const m = memberFor(req, req.params.id);
    const mm = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.data || ''));
    if (!mm) throw bad('الصورة غير صحيحة');
    const buf = Buffer.from(mm[2], 'base64');
    if (buf.length < 100 || buf.length > 350 * 1024) throw bad('حجم الصورة كبير');
    const id = q('INSERT INTO progress_photos (gym_id, member_id, day, photo) VALUES (?,?,?,?)').run(req.user.gym_id, m.id, isDay(req.body?.day) ? req.body.day : today(), buf).lastInsertRowid;
    res.json({ id: Number(id) });
  });
  app.get('/api/progress-photo/:id', auth(), (req, res) => {
    const p = q('SELECT * FROM progress_photos WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!p) throw new HttpError(404, 'غير موجود');
    memberFor(req, p.member_id);
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' }).send(Buffer.from(p.photo));
  });
  app.delete('/api/progress-photo/:id', auth(), (req, res) => {
    const p = q('SELECT * FROM progress_photos WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!p) throw new HttpError(404, 'غير موجود');
    memberFor(req, p.member_id);
    q('DELETE FROM progress_photos WHERE id = ?').run(p.id);
    res.json({ ok: true });
  });

  // ================= قوالب التمارين =================
  app.get('/api/templates', auth('owner', 'coach'), (req, res) => {
    const rows = q(`SELECT t.*, u.name coach_name FROM workout_templates t LEFT JOIN users u ON u.id = t.coach_id WHERE t.gym_id = ? ORDER BY t.id DESC`).all(req.user.gym_id);
    res.json(rows.map((t) => ({ ...t, exercises: JSON.parse(t.exercises), mine: t.coach_id === req.user.id })));
  });
  app.post('/api/templates', auth('owner', 'coach'), (req, res) => {
    const b = req.body || {}, title = text(b.title, 80);
    if (!title) throw bad('اكتب اسم القالب');
    const ex = parseExercises(b.exercises || []);
    if (!ex.length) throw bad('ضيف تمرين واحد على الأقل');
    const id = q('INSERT INTO workout_templates (gym_id, coach_id, title, focus, exercises) VALUES (?,?,?,?,?)').run(req.user.gym_id, req.user.id, title, photoKey(b.focus), JSON.stringify(ex)).lastInsertRowid;
    res.json({ id: Number(id) });
  });
  app.delete('/api/templates/:id', auth('owner', 'coach'), (req, res) => {
    const t = q('SELECT * FROM workout_templates WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!t) throw new HttpError(404, 'غير موجود');
    if (req.user.role === 'coach' && t.coach_id !== req.user.id) throw new HttpError(403, 'غير مسموح');
    q('DELETE FROM workout_templates WHERE id = ?').run(t.id);
    res.json({ ok: true });
  });
  app.post('/api/templates/:id/assign', auth('owner', 'coach'), (req, res) => {
    const t = q('SELECT * FROM workout_templates WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!t) throw new HttpError(404, 'غير موجود');
    const ids = (Array.isArray(req.body?.member_ids) ? req.body.member_ids : []).slice(0, 300);
    if (!ids.length) throw bad('اختار متدرب واحد على الأقل');
    const day = text(req.body?.day, 20);
    const n = tx(() => {
      let n = 0;
      for (const id of ids) {
        const m = memberFor(req, id);
        q('INSERT INTO workouts (gym_id, member_id, coach_id, title, day, exercises, focus) VALUES (?,?,?,?,?,?,?)').run(req.user.gym_id, m.id, req.user.role === 'coach' ? req.user.id : m.coach_id, t.title, day, t.exercises, t.focus);
        notify(req.user.gym_id, m.id, 'تمرين جديد في برنامجك', t.title, '#/workouts', 'dumbbell');
        n++;
      }
      return n;
    });
    res.json({ assigned: n });
  });

  // ================= العقد والإقرار الصحي =================
  const DEFAULT_CONTRACT = `1. الاشتراك شخصي ولا يجوز التنازل عنه لشخص آخر.
2. المبالغ المدفوعة لا تُسترد بعد بداية الاشتراك، ويمكن تجميد الاشتراك حسب سياسة الصالة.
3. يلتزم العضو بتعليمات المدربين واستخدام الأجهزة بالطريقة الصحيحة.
4. الصالة غير مسؤولة عن الأغراض الشخصية التي تُترك خارج الخزائن.
5. يقر العضو بأن المعلومات الصحية التي قدمها صحيحة، وأنه سيبلغ المدرب بأي تغيير في حالته الصحية.`;
  const HEALTH = ['هل عندك مشاكل في القلب أو الضغط؟', 'هل عندك سكر؟', 'هل عندك إصابة أو عملية في آخر 12 شهر؟', 'هل عندك ربو أو مشاكل في التنفس؟', 'هل بتاخد أدوية بشكل منتظم؟'];
  app.get('/api/contract', auth(), (req, res) => {
    res.json({ text: req.gym.contract || DEFAULT_CONTRACT, health: HEALTH, signed_at: req.user.signed_at || null, gym: req.gym.name });
  });
  app.put('/api/contract', auth('owner'), (req, res) => {
    fullOwner(req);
    q('UPDATE gyms SET contract = ? WHERE id = ?').run(text(req.body?.text, 6000), req.user.gym_id);
    res.json({ ok: true });
  });
  app.post('/api/member/sign', auth('member'), (req, res) => {
    const mm = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.signature || ''));
    if (!mm) throw bad('ارسم توقيعك الأول');
    const buf = Buffer.from(mm[1], 'base64');
    if (buf.length < 200 || buf.length > 200 * 1024) throw bad('التوقيع غير صحيح');
    const answers = HEALTH.map((qn, i) => ({ q: qn, yes: !!req.body?.answers?.[i] }));
    const note = text(req.body?.note, 300);
    q("UPDATE users SET signature = ?, signed_at = datetime('now'), health = ? WHERE id = ?").run(buf, JSON.stringify({ answers, note }), req.user.id);
    if (answers.some((a) => a.yes) && req.user.coach_id) notify(req.user.gym_id, req.user.coach_id, 'متدرب عنده ملاحظة صحية', req.user.name, '#/member/' + req.user.id, 'circle-alert');
    res.json({ ok: true });
  });
  app.get('/api/users/:id/signature', auth('owner', 'coach'), (req, res) => {
    const m = memberFor(req, req.params.id);
    const row = q('SELECT signature FROM users WHERE id = ?').get(m.id);
    if (!row.signature) throw new HttpError(404, 'لم يوقّع بعد');
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' }).send(Buffer.from(row.signature));
  });

  // ================= سجل العمليات =================
  app.get('/api/audit', auth('owner'), (req, res) => {
    res.json(q(`SELECT a.id, a.method, a.path, a.at, u.name, u.role, u.perm, u.photo_v, u.id user_id FROM audit a LEFT JOIN users u ON u.id = a.user_id
                WHERE a.gym_id = ? AND a.path NOT LIKE '/notifications%' ORDER BY a.id DESC LIMIT 300`).all(req.user.gym_id));
  });

  // ================= الفاتورة الضريبية المبسطة (المرحلة الأولى) =================
  // رمز QR بصيغة TLV: اسم البائع، الرقم الضريبي، الوقت، الإجمالي شامل الضريبة، قيمة الضريبة
  function tlv(fields) {
    return Buffer.concat(fields.map((v, i) => { const b = Buffer.from(String(v), 'utf8'); return Buffer.concat([Buffer.from([i + 1, b.length]), b]); })).toString('base64');
  }
  async function invoice(req, id) {
    const p = q(`SELECT p.*, u.name member_name, u.phone member_phone, s.plan_name, s.start_date, s.end_date, s.discount, s.code
                 FROM payments p JOIN users u ON u.id = p.member_id LEFT JOIN subscriptions s ON s.id = p.subscription_id WHERE p.id = ? AND p.gym_id = ?`).get(Number(id), req.user.gym_id);
    if (!p) throw new HttpError(404, 'الفاتورة غير موجودة');
    if (req.user.role === 'member' && p.member_id !== req.user.id) throw new HttpError(403, 'غير مسموح');
    if (req.user.role === 'coach') throw new HttpError(403, 'غير مسموح');
    const g = req.gym, rate = g.vat_rate || 15, vat = Math.round(p.amount * rate / (100 + rate) * 100) / 100;
    const ts = `${p.paid_on}T12:00:00Z`;
    // السعودية: QR الزكاة والضريبة (TLV). مصر: إيصال برقم التسجيل الضريبي (ربط الإيصال الإلكتروني مع مصلحة الضرائب لاحقاً)
    const eg = g.country === 'EG';
    const qr = eg ? '' : await QRCode.toString(tlv([g.name, g.vat_number || '-', ts, p.amount.toFixed(2), vat.toFixed(2)]), { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    const desc = p.plan_name ? `${p.plan_name}${p.start_date ? ` (${p.start_date} – ${p.end_date})` : ''}` : (p.note || '');
    return { number: `INV-${String(p.id).padStart(6, '0')}`, date: p.paid_on, method: p.method, kind: p.kind, description: desc, member: { name: p.member_name, phone: p.member_phone },
      gym: { name: g.name, city: g.city, phone: g.phone, vat_number: g.vat_number, country: g.country || 'SA', currency: g.currency }, total: p.amount, vat, subtotal: Math.round((p.amount - vat) * 100) / 100, rate, qr };
  }
  app.get('/api/invoices/:id', auth('owner', 'member'), async (req, res, next) => { try { res.json(await invoice(req, req.params.id)); } catch (e) { next(e); } });
  app.get('/api/member/payments', auth('member'), (req, res) => {
    res.json(q(`SELECT p.id, p.amount, p.method, p.paid_on, p.kind, COALESCE(s.plan_name, p.note, '') label FROM payments p LEFT JOIN subscriptions s ON s.id = p.subscription_id
                WHERE p.member_id = ? ORDER BY p.paid_on DESC, p.id DESC LIMIT 50`).all(req.user.id));
  });
  app.put('/api/gym', auth('owner'), (req, res) => {
    fullOwner(req);
    const b = req.body || {};
    const country = ['SA', 'EG'].includes(b.country) ? b.country : req.gym.country || 'SA';
    const vat = String(b.vat_number ?? '').replace(/\D/g, '');
    if (vat && country === 'SA' && !/^3\d{13}3$/.test(vat)) throw bad('الرقم الضريبي 15 رقم يبدأ وينتهي بـ 3');
    if (vat && country === 'EG' && !/^\d{9}$/.test(vat)) throw bad('رقم التسجيل الضريبي المصري 9 أرقام');
    const changed = country !== (req.gym.country || 'SA');
    const D = { SA: ['ر.س', 15], EG: ['ج.م', 14] }[country];
    q('UPDATE gyms SET name = ?, city = ?, phone = ?, vat_number = ?, country = ?, currency = ?, vat_rate = ? WHERE id = ?').run(text(b.name, 80) || req.gym.name, text(b.city, 60), text(b.phone, 20), changed ? '' : vat, country, changed ? D[0] : req.gym.currency, changed ? D[1] : req.gym.vat_rate, req.user.gym_id);
    res.json({ ok: true });
  });

  // ================= موظفين الاستقبال =================
  app.get('/api/staff', auth('owner'), (req, res) => {
    res.json(q("SELECT id, name, phone, photo_v, perm, created_at FROM users WHERE gym_id = ? AND role = 'owner' AND active = 1 ORDER BY perm, name").all(req.user.gym_id));
  });
  app.post('/api/staff', auth('owner'), (req, res) => {
    const b = req.body || {}, name = text(b.name, 80), phone = String(b.phone || '').replace(/[^\d+]/g, '');
    if (!name) throw bad('اكتب الاسم');
    if (phone.length < 8) throw bad('رقم الجوال غير صحيح');
    if (String(b.password || '').length < 6) throw bad('كلمة السر 6 أحرف على الأقل');
    if (q('SELECT 1 FROM users WHERE phone = ?').get(phone)) throw bad('رقم الجوال مسجل من قبل');
    const id = q("INSERT INTO users (gym_id, role, name, phone, password_hash, perm) VALUES (?,'owner',?,?,?,'reception')").run(req.user.gym_id, name, phone, hashPassword(b.password)).lastInsertRowid;
    res.json({ id: Number(id) });
  });
  app.delete('/api/staff/:id', auth('owner'), (req, res) => {
    const s = q("SELECT id FROM users WHERE id = ? AND gym_id = ? AND role = 'owner' AND perm = 'reception'").get(Number(req.params.id), req.user.gym_id);
    if (!s) throw new HttpError(404, 'غير موجود');
    q('UPDATE users SET active = 0 WHERE id = ?').run(s.id);
    q('DELETE FROM sessions WHERE user_id = ?').run(s.id);
    res.json({ ok: true });
  });

  // ================= الأجهزة والصيانة =================
  const eqView = (e) => {
    const next = addDays(e.last_service || today(), e.every_days);
    return { ...e, next_service: next, due: e.status !== 'ok' || !e.last_service || next <= today() };
  };
  app.get('/api/equipment', auth('owner', 'coach'), (req, res) => {
    const logs = q('SELECT l.*, u.name by_name FROM equipment_logs l LEFT JOIN users u ON u.id = l.by_user WHERE l.equipment_id = ? ORDER BY l.id DESC LIMIT 5');
    res.json(q('SELECT * FROM equipment WHERE gym_id = ? AND active = 1 ORDER BY CASE status WHEN \'broken\' THEN 0 WHEN \'maintenance\' THEN 1 ELSE 2 END, area, name').all(req.user.gym_id)
      .map((e) => ({ ...eqView(e), logs: logs.all(e.id) })));
  });
  app.post('/api/equipment', auth('owner'), (req, res) => {
    const b = req.body || {}, name = text(b.name, 60);
    if (!name) throw bad('اكتب اسم الجهاز');
    const id = q('INSERT INTO equipment (gym_id, name, area, every_days, last_service) VALUES (?,?,?,?,?)')
      .run(req.user.gym_id, name, text(b.area, 30), int(b.every_days || 90, 7, 730, 'مدة الصيانة غير صحيحة'), isDay(b.last_service) ? b.last_service : today()).lastInsertRowid;
    res.json({ id: Number(id) });
  });
  app.delete('/api/equipment/:id', auth('owner'), (req, res) => { q('UPDATE equipment SET active = 0 WHERE id = ? AND gym_id = ?').run(Number(req.params.id), req.user.gym_id); res.json({ ok: true }); });
  // المدرب أو الاستقبال يبلغ عن عطل، والمالك يسجل الصيانة أو التصليح وتكلفته
  app.post('/api/equipment/:id/log', auth('owner', 'coach'), (req, res) => {
    const e = q('SELECT * FROM equipment WHERE id = ? AND gym_id = ? AND active = 1').get(Number(req.params.id), req.user.gym_id);
    if (!e) throw new HttpError(404, 'الجهاز غير موجود');
    const kind = ['broken', 'service', 'repair'].includes(req.body?.kind) ? req.body.kind : null;
    if (!kind) throw bad('نوع العملية غير صحيح');
    if (kind !== 'broken' && req.user.role === 'coach') throw new HttpError(403, 'المدرب يقدر يبلغ عن عطل بس');
    const cost = kind === 'broken' ? 0 : num(req.body?.cost || 0, 0, 1000000, 'التكلفة غير صحيحة'), note = text(req.body?.note, 200);
    tx(() => {
      q('INSERT INTO equipment_logs (equipment_id, day, kind, note, cost, by_user) VALUES (?,?,?,?,?,?)').run(e.id, today(), kind, note, cost, req.user.id);
      if (kind === 'broken') q("UPDATE equipment SET status = 'broken' WHERE id = ?").run(e.id);
      else q("UPDATE equipment SET status = 'ok', last_service = ? WHERE id = ?").run(today(), e.id);
      if (cost > 0) q('INSERT INTO expenses (gym_id, category, amount, day, note) VALUES (?,?,?,?,?)').run(e.gym_id, 'صيانة', cost, today(), e.name + (note ? ' · ' + note : ''));
    });
    if (kind === 'broken') notify(e.gym_id, ownersOf(e.gym_id), 'جهاز عطلان', `${e.name}${note ? ' · ' + note : ''}`, '#/equipment', 'circle-alert');
    res.json({ ok: true });
  });

  // ================= تقييم المدربين =================
  app.post('/api/member/rate', auth('member'), (req, res) => {
    const coach = req.user.coach_id;
    if (!coach) throw bad('مفيش مدرب مسؤول عنك');
    const stars = int(req.body?.stars, 1, 5, 'اختار من 1 لـ 5 نجوم');
    q(`INSERT INTO coach_ratings (gym_id, coach_id, member_id, stars, comment, month) VALUES (?,?,?,?,?,?)
       ON CONFLICT (coach_id, member_id, month) DO UPDATE SET stars = excluded.stars, comment = excluded.comment`).run(req.user.gym_id, coach, req.user.id, stars, text(req.body?.comment, 300), month());
    res.json({ ok: true });
  });
  app.get('/api/member/rate', auth('member'), (req, res) => {
    res.json(q('SELECT stars, comment FROM coach_ratings WHERE member_id = ? AND coach_id = ? AND month = ?').get(req.user.id, req.user.coach_id || 0, month()) || null);
  });
  app.get('/api/ratings', auth('owner'), (req, res) => {
    res.json(q(`SELECT u.id, ROUND(AVG(r.stars),1) avg, COUNT(r.id) n FROM users u LEFT JOIN coach_ratings r ON r.coach_id = u.id WHERE u.gym_id = ? AND u.role = 'coach' GROUP BY u.id`).all(req.user.gym_id));
  });

  // ================= أعياد الميلاد =================
  app.get('/api/birthdays', auth('owner'), (req, res) => {
    const t = today(), days = Array.from({ length: 8 }, (_, i) => addDays(t, i).slice(5));
    const rows = q("SELECT id, name, phone, photo_v, birthday FROM users WHERE gym_id = ? AND role = 'member' AND active = 1 AND birthday IS NOT NULL").all(req.user.gym_id)
      .filter((u) => days.includes(u.birthday.slice(5))).map((u) => ({ ...u, in_days: days.indexOf(u.birthday.slice(5)), age: +t.slice(0, 4) - +u.birthday.slice(0, 4) - (u.birthday.slice(5) > t.slice(5) ? 1 : 0) + (u.birthday.slice(5) === t.slice(5) ? 0 : 1) }));
    res.json(rows.sort((a, b) => a.in_days - b.in_days));
  });

};
