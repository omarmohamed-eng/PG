const U = require('./lib/util');
const MIN = 60e3, HR = 60 * MIN, DAY = 24 * HR;
// بيانات وهمية لمتجر خيالي. كل حاجة بتعدي على محرك السيستم نفسه بساعة قديمة، فالأرقام في التقارير متحسبة مش مكتوبة.
function reset(db, { E, q, tx, newCompany }, setShift) {
  const real = Date.now();
  const at = (ts) => setShift(ts - Date.now());
  for (const t of ['audit', 'web_visitors', 'articles', 'rule_runs', 'rules', 'macros', 'orders', 'messages', 'tickets', 'identities', 'customers', 'channels', 'sessions', 'members', 'users', 'groups', 'companies']) db.exec(`DELETE FROM ${t}`);
  let r = 7; const rnd = (n) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor((r / 2147483648) * n); };
  tx(() => {
    at(real - 31 * DAY);
    const { cid, uid: adminId } = newCompany({ company: 'متجر نغمة', name: 'ليان الشمري', email: 'admin@demo.sa', password: U.token(16) });
    q('UPDATE companies SET id = 1, slug = ? WHERE id = ?').run('naghma', cid);
    q('UPDATE companies SET settings = ? WHERE id = 1').run(JSON.stringify({ hours: { tz: 'Asia/Riyadh', always: true, week: { 0: [['09:00', '18:00']], 1: [['09:00', '18:00']], 2: [['09:00', '18:00']], 3: [['09:00', '18:00']], 4: [['09:00', '18:00']] }, holidays: [] }, auto_assign: false, rate_on: false }));
    const user = (name, role, email, skills = []) => Number(q('INSERT INTO users (company_id, name, email, role, pass, capacity, skills) VALUES (1,?,?,?,?,6,?)').run(name, email, role, 'x:00', JSON.stringify(skills)).lastInsertRowid);
    const sara = user('سارة نبيل', 'agent', 'sara@demo.sa', ['استبدال']), karim = user('كريم عادل', 'agent', 'karim@demo.sa', ['شحن']), youssef = user('يوسف حمدان', 'agent', 'youssef@demo.sa'), mona = user('منى زاهر', 'agent', 'mona@demo.sa', ['فواتير']);
    const hind = user('هند سالم', 'manager', 'hind@demo.sa'); user('فيصل المخزن', 'light', 'faisal@demo.sa');
    const grp = (name, ...m) => { const g = Number(q('INSERT INTO groups (company_id, name) VALUES (1,?)').run(name).lastInsertRowid); m.forEach((u) => q('INSERT INTO members (group_id, user_id) VALUES (?,?)').run(g, u)); return g; };
    const gSup = grp('الدعم', sara, youssef, karim, mona, hind), gShip = grp('الشحن', karim, youssef), gBill = grp('الفواتير', mona, sara);
    const wa = Number(q("INSERT INTO channels (company_id, kind, name, public_key) VALUES (1,'whatsapp','واتساب المتجر',?)").run(U.token(12)).lastInsertRowid);
    q("UPDATE channels SET public_key = 'demo' WHERE company_id = 1 AND kind = 'web'").run(); const web = q("SELECT id FROM channels WHERE kind = 'web'").get().id;
    const art = (section, title, body, reply, status = 'public') => q('INSERT INTO articles (company_id, section, title, body, reply, status, helpful, updated_at) VALUES (1,?,?,?,?,?,?,?)').run(section, title, body, reply, status, 5 + rnd(60), real - rnd(20) * DAY);
    art('الاستبدال والاسترجاع', 'الاستبدال خلال 14 يوم', 'تقدر تستبدل أي سماعة أو منتج وصلك تالف أو جنب واحد منه مش شغال خلال 14 يوم من الاستلام.\n\n1. ابعتلنا صورة المنتج ورقم الطلب.\n2. المندوب ياخد القديم ويسلمك الجديد في نفس الزيارة.\n3. الاستبدال مجاني لو العيب من المصنع.', 'حقك علينا. نستبدلها لك مجاناً: المندوب ياخد القديمة ويسلمك الجديدة بكرة، يناسبك العصر؟');
    art('الاستبدال والاسترجاع', 'فلوسي ترجع إمتى؟', 'بعد ما المنتج يوصل المخزن ويتراجع، استرجاع المبلغ بياخد من 3 لـ 7 أيام عمل على نفس طريقة الدفع.', 'استرجاع المبلغ بياخد من 3 لـ 7 أيام عمل على نفس طريقة الدفع. هبلغك أول ما يتحول.');
    art('الشحن', 'أغيّر عنوان التوصيل', 'تقدر تغيّر العنوان لحد ما الشحنة تخرج مع المندوب. ابعتلنا رقم الطلب والعنوان الجديد.', 'أكيد، ابعتلي العنوان الجديد ورقم الطلب وهغيّره لك دلوقتي.');
    art('الشحن', 'الشحنة متأخرة أو واقفة', 'لو الشحنة ما اتحركتش من يومين كلمنا وهنتابعها مع شركة الشحن.', 'آسفين على التأخير. راجعت الشحنة مع شركة الشحن وهبعتلك ميعاد مؤكد خلال ساعة.');
    art('الفواتير', 'الفاتورة الضريبية', 'الفاتورة الضريبية بتوصل على إيميلك بعد التوصيل. لو محتاجها باسم شركة ابعتلنا الاسم والرقم الضريبي.', 'أكيد، ابعتلي اسم الشركة والرقم الضريبي وهبعتلك الفاتورة الضريبية فوراً.');
    art('الضمان', 'الضمان بيغطي إيه؟', 'ضمان سنة على عيوب التصنيع. الكسر والمية مش داخلين في الضمان.', 'الضمان سنة على عيوب التصنيع من تاريخ الاستلام.');
    art('للفريق', 'تعويض العميل: مين يوافق', 'كوبون لحد 50 ر.س الموظف يقرره. أكتر من كده موافقة هند.', '', 'internal');
    const macro = (name, body, actions = []) => q('INSERT INTO macros (company_id, name, body, actions) VALUES (1,?,?,?)').run(name, body, JSON.stringify(actions));
    macro('أهلاً وسهلاً', 'أهلاً {الاسم}، معاك {الموظف} من متجر نغمة. أقدر أساعدك في إيه؟'); macro('محتاج رقم الطلب', 'ممكن رقم الطلب يا {الاسم}؟ هتلاقيه في رسالة التأكيد.', [{ do: 'status', value: 'pending' }]); macro('حوّل للشحن', 'هحوّلك لفريق الشحن وهيردوا عليك حالاً.', [{ do: 'group_id', value: gShip }, { do: 'tag', value: 'شحن' }]);
    const rule = (name, event, conditions, actions, after = null) => q('INSERT INTO rules (company_id, name, event, after_min, conditions, actions, position) VALUES (1,?,?,?,?,?,?)').run(name, event, after, JSON.stringify(conditions), JSON.stringify(actions), 1);
    rule('شكاوى المنتج التالف', 'created', [{ field: 'text', op: 'has', value: ['تالف', 'جنب واحد', 'مكسور'] }], [{ do: 'priority', value: 'high' }, { do: 'tag', value: 'منتج تالف' }]);
    rule('الشحن لفريق الشحن', 'created', [{ field: 'text', op: 'has', value: ['شحنة', 'توصيل', 'المندوب'] }], [{ do: 'group_id', value: gShip }, { do: 'tag', value: 'شحن' }]);
    rule('الفواتير لفريق الفواتير', 'created', [{ field: 'text', op: 'has', value: ['فاتورة'] }], [{ do: 'group_id', value: gBill }, { do: 'tag', value: 'فاتورة' }]);
    rule('العميل ما ردش من 3 أيام', 'waiting', [{ field: 'status', op: 'is', value: 'pending' }], [{ do: 'status', value: 'solved' }], 4320);
    const U_ = (i) => q('SELECT * FROM users WHERE id = ?').get(i);
    const cust = (name, phone) => (phone ? E.customer(1, { kind: 'whatsapp', value: phone, name }) : E.customer(1, { name }));
    const inc = (c, body, o = {}) => E.incoming(1, { customerId: c, source: o.web ? 'web' : 'whatsapp', channelId: o.web ? web : wa, body, media: o.media });
    // شهر من الشغل عشان التقارير
    const names = ['عبدالله الغامدي', 'أمل الحارثي', 'تركي الشهراني', 'جواهر العمري', 'فهد البقمي', 'رنا الصاعدي', 'مشعل الرشيدي', 'أسماء الجهني', 'وليد باوزير', 'غادة المالكي', 'سعود الخالدي', 'مها العسيري', 'راكان السهلي', 'لطيفة النعيمي'];
    const asks = [['الشحنة متأخرة عن ميعادها', karim], ['محتاج فاتورة ضريبية', mona], ['السماعة وصلت جنب واحد شغال', sara], ['ينفع أغيّر عنوان التوصيل؟', youssef], ['الضمان بيغطي إيه؟', youssef], ['فلوسي ترجع إمتى؟', sara], ['كود الخصم مش شغال', mona], ['اللون الأبيض متوفر؟', youssef]];
    for (let d = 30; d >= 1; d--) for (let k = 0; k < 5 + rnd(5) + (d < 8 ? 2 : 0); k++) {
      const start = real - d * DAY - 8 * HR + rnd(9 * 60) * MIN, [ask, who] = asks[rnd(asks.length)], i = rnd(names.length);
      at(start); const t = inc(cust(names[i], `9665${String(10000000 + i * 7654321).slice(0, 8)}`), ask, { web: rnd(4) === 0 });
      E.assign(t, who, hind); at(start + (rnd(9) ? 2 + rnd(38) : 130 + rnd(60)) * MIN);
      let x = E.ticket(t.id); if (x.status === 'pending' || x.status === 'closed') continue;
      E.reply(x, { body: 'أهلاً بيك، بتابعها لك حالاً', user: U_(who) }); at(start + (60 + rnd(400)) * MIN); E.setStatus(x = E.ticket(t.id), 'solved', who);
      if (rnd(3)) { const n = [5, 5, 5, 4, 4, 5, 3, 5, 4, 2][rnd(10)]; E.patch(x, { rating: n, rating_note: n === 5 ? ['رد سريع وواضح', 'شكراً على الاهتمام', null][rnd(3)] : n < 4 ? 'استنيت كتير لحد ما اتحلت' : null, rated_at: start + 9 * HR }); }
    }
    q("UPDATE tickets SET reply_late = 0 WHERE first_reply_min < 60");
    // شهد: القصة الكاملة
    const shahd = cust('شهد العتيبي', '966552108834');
    q('UPDATE customers SET fields = ?, note = ?, created_at = ? WHERE id = ?').run(JSON.stringify({ العنوان: 'الرياض، حي الملقا' }), 'بتفضّل واتساب بعد العصر', real - 640 * DAY, shahd); E.reindex(shahd);
    at(real - 42 * DAY); let s1 = E.create(1, { customerId: shahd, source: 'whatsapp', channelId: wa, body: 'الشحنة اتأخرت يومين' }); at(real - 42 * DAY + 20 * MIN); E.reply(s1, { body: 'حقك علينا، اتعوضتي بكوبون 30 ر.س', user: U_(karim), status: 'solved' }); E.patch(s1, { rating: 4, rated_at: real - 41 * DAY });
    at(real - 4 * DAY); const s2 = E.create(1, { customerId: shahd, source: 'phone', subject: 'سألت عن ميعاد التوصيل', body: 'مكالمة 3 دقايق، واتأكد لها إن التوصيل يوم الأربع', by: youssef, assigneeId: youssef }); E.setStatus(s2, 'solved', youssef);
    const order = (phone, name, ref, title, amount, status, image, days) => E.order(1, { phone, name, ref, title, amount, status, image, at: real - days * DAY });
    order('966552108834', 'شهد', '4402', 'سماعة نغمة برو', '349 ر.س', 'delivered', '/demo/headphones.jpg', 1); order('966552108834', 'شهد', '4188', 'سماعة استوديو', '520 ر.س', 'delivered', '/demo/headset.jpg', 44);
    const setAt = (min, fn) => { at(real - min * MIN); return fn(); };
    // دلوقتي
    let t = setAt(190, () => inc(cust('هيا القحطاني', '966555120077'), 'رجّعت الطلب 4390 ولسه المبلغ ما وصلش')); E.assign(t, sara, hind); setAt(100, () => E.reply(E.ticket(t.id), { body: 'المبلغ اتحول امبارح، ممكن تتأكدي من البنك؟', user: U_(sara), status: 'pending' }));
    t = setAt(162, () => inc(cust('سلطان العنزي', '966544330091'), 'الشحنة واقفة من يومين في جدة')); E.assign(t, karim, hind);
    t = setAt(118, () => inc(cust('ماجد الحربي', '966503344556'), 'محتاج فاتورة ضريبية للطلب 4417')); E.assign(t, sara, hind);
    order('966503344556', 'ماجد', '4417', 'سماعة نغمة برو', '349 ر.س', 'delivered', '/demo/headphones.jpg', 3);
    t = setAt(75, () => inc(cust('ريم الدوسري', '966566778899'), 'السماعة الاستوديو متوفرة باللون الأبيض؟'));
    t = setAt(64, () => E.create(1, { customerId: cust('نوف السبيعي', '966538812345'), source: 'phone', subject: 'اتصلت مرتين ومحدش رد', body: 'عايزة تستلم من الفرع بدل التوصيل', by: youssef, assigneeId: youssef }));
    t = setAt(52, () => inc(cust('شهد العتيبي', '966552108834'), 'السلام عليكم، السماعة وصلت امبارح وجنب واحد بس شغال')); E.assign(t, sara, hind);
    setAt(51.5, () => inc(shahd, '[صورة]', { media: { type: 'image', file: 'headphones.jpg' } })); setAt(47, () => E.reply(E.ticket(t.id), { body: 'وعليكم السلام يا شهد، حقك علينا. جربتي تفصليها وتوصليها تاني من البلوتوث؟', user: U_(sara) }));
    setAt(45, () => inc(shahd, 'أيوه مرتين ونفس المشكلة')); setAt(44, () => E.note(E.ticket(t.id), '@كريم الدفعة دي جالنا منها 3 شكاوى الأسبوع ده، راجع المخزن', sara));
    q('UPDATE tickets SET waiting_since = ?, reply_due = ? WHERE id = ?').run(real - 45 * MIN, real + 15 * MIN, t.id);
    t = setAt(26, () => inc(cust('خالد منصور', '966559990011'), 'مش عارف أغيّر عنوان التوصيل من الموقع')); E.assign(t, sara, hind);
    t = setAt(14, () => inc(cust('لمى الشهري', '966540001122'), 'كود الخصم WINTER مش شغال معايا'));
    t = setAt(9, () => inc(cust('شركة أفق', null), 'عايزين عرض سعر لـ 40 سماعة للموظفين', { web: true })); E.assign(t, mona, hind);
    t = setAt(6, () => E.create(1, { customerId: cust('بدر المطيري', '966531113355'), source: 'manual', subject: 'شكوى من سلوك المندوب', body: 'المندوب رفض يستنى العميل يفتح الكرتونة', priority: 'urgent', by: hind }));
    q('UPDATE companies SET settings = json_set(settings, \'$.auto_assign\', json(\'false\'), \'$.rate_on\', json(\'true\')) WHERE id = 1').run();
    void adminId; void gSup;
  });
  setShift(0); E.tick();
}
module.exports = { reset };
