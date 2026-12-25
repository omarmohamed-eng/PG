const U = require('./lib/util');
const MIN = 60e3, HR = 60 * MIN, DAY = 24 * HR;
const Countries = require('./lib/countries');
// المتجر المصري نفس القصة، بأسماء وأرقام ومدن وأسعار مصرية. آخر 8 أرقام من كل موبايل زي ما هي.
const EGYPT = [['9665', '2010'], ['العتيبي', 'المنشاوي'], ['ليان الشمري', 'نورهان الشناوي'], ['فيصل المخزن', 'فتحي المخزن'], ['هيا القحطاني', 'هايدي فؤاد'], ['سلطان العنزي', 'حسام عبد الله'], ['ماجد الحربي', 'ماجد حلمي'], ['ريم الدوسري', 'ريم الدسوقي'], ['نوف السبيعي', 'نهى السباعي'], ['لمى الشهري', 'لمى شاهين'], ['أروى الزهيب', 'أروى الزيات'], ['بدر المطيري', 'بدر المليجي'],
  ['عبدالله الغامدي', 'عبد الله غنيم'], ['أمل الحارثي', 'أمل الحريري'], ['تركي الشهراني', 'طارق شهاب'], ['جواهر العمري', 'جيهان العمري'], ['فهد البقمي', 'فادي البقلي'], ['رنا الصاعدي', 'رنا الصعيدي'], ['مشعل الرشيدي', 'مصطفى الرشيدي'], ['أسماء الجهني', 'أسماء الجندي'], ['وليد باوزير', 'وليد الوزير'], ['سعود الخالدي', 'سعد الخولي'], ['مها العسيري', 'مها العسال'], ['راكان السهلي', 'رامي السهيلي'], ['لطيفة النعيمي', 'لطيفة نعيم'],
  ['الرياض، حي الملقا', 'القاهرة، مدينة نصر'], ['الرياض', 'القاهرة'], ['لجدة', 'لإسكندرية'], ['جدة', 'إسكندرية'], ['الدمام', 'المنصورة'], ['مكة', 'أسيوط'], ['349 ر.س', '4,250 ج.م'], ['520 ر.س', '6,400 ج.م'], ['80 ر.س', '1,000 ج.م'], ['50 ر.س', '600 ج.م'], ['30 ر.س', '350 ج.م'], ['ر.س', 'ج.م'], ['@demo.sa', '@demo.eg']];
const egypt = (s) => EGYPT.reduce((x, [a, b]) => x.replaceAll(a, b), s);
// بيانات وهمية لمتجر خيالي. كل حاجة بتعدي على محرك السيستم نفسه بساعة قديمة، فالأرقام في التقارير متحسبة مش مكتوبة.
const TABLES = ['hook_jobs', 'hooks', 'alerts', 'breaks', 'reviews', 'scheduled', 'approvals', 'tasks', 'views', 'searches', 'bot_hits', 'audit', 'web_visitors', 'articles', 'rule_runs', 'rules', 'macros', 'orders', 'messages', 'tickets', 'incidents', 'statuses', 'types', 'fields', 'files', 'identities', 'customers', 'channels', 'sessions', 'members', 'users', 'groups', 'companies'];
function reset(db, app, setShift) {
  for (const t of TABLES) db.exec(`DELETE FROM ${t}`);
  shop(db, app, setShift, 1, 'SA'); shop(db, app, setShift, 2, 'EG');
}
function shop(db, app, setShift, C, country) {
  // كل كلام رايح للسيستم بيعدي على لهجة وأسماء البلد
  const say = (v) => Countries.deep(v, country === 'EG' ? egypt : (s) => Countries.speak('SA', s)), { tx } = app, newCompany = (b) => app.newCompany(say(b)), q = (sql) => { const s = app.q(sql); return { run: (...a) => s.run(...a.map(say)), get: (...a) => s.get(...a.map(say)), all: (...a) => s.all(...a.map(say)) }; };
  const E = Object.fromEntries(Object.entries(app.E).map(([k, f]) => [k, (...a) => f(...a.map(say))])), H = require('./lib/hours'), tz = Countries.of(country).tz, tail = country === 'EG' ? '-eg' : '';
  const real = Date.now(), midnight = (ts) => { const l = H.local(ts, tz); return ts - (l.asUtc % DAY) - (ts % 1000); };
  const at = (ts) => setShift(ts - Date.now());
  let r = 7; const rnd = (n) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor((r / 2147483648) * n); };
  tx(() => {
    at(real - 31 * DAY);
    const { cid, uid: adminId } = newCompany({ company: 'متجر نغمة', name: 'ليان الشمري', email: 'admin@demo.sa', password: U.token(16), country });
    q('UPDATE companies SET id = ?, slug = ? WHERE id = ?').run(C, `naghma${tail}`, cid);
    q(`UPDATE companies SET settings = ? WHERE id = ${C}`).run(JSON.stringify({ hours: { tz, always: true, week: { 0: [['09:00', '18:00']], 1: [['09:00', '18:00']], 2: [['09:00', '18:00']], 3: [['09:00', '18:00']], 4: [['09:00', '18:00']] }, holidays: [] }, auto_assign: false, rate_on: false }));
    const user = (name, role, email, skills = []) => Number(q(`INSERT INTO users (company_id, name, email, role, pass, capacity, skills) VALUES (${C},?,?,?,?,6,?)`).run(name, email, role, 'x:00', JSON.stringify(skills)).lastInsertRowid);
    const sara = user('سارة نبيل', 'agent', 'sara@demo.sa', ['استبدال']), karim = user('كريم عادل', 'agent', 'karim@demo.sa', ['شحن']), youssef = user('يوسف حمدان', 'agent', 'youssef@demo.sa'), mona = user('منى زاهر', 'agent', 'mona@demo.sa', ['فواتير']);
    const hind = user('هند سالم', 'manager', 'hind@demo.sa'); user('فيصل المخزن', 'light', 'faisal@demo.sa');
    const grp = (name, ...m) => { const g = Number(q(`INSERT INTO groups (company_id, name) VALUES (${C},?)`).run(name).lastInsertRowid); m.forEach((u) => q('INSERT INTO members (group_id, user_id) VALUES (?,?)').run(g, u)); return g; };
    const gSup = grp('الدعم', sara, youssef, karim, mona, hind), gShip = grp('الشحن', karim, youssef), gBill = grp('الفواتير', mona, sara);
    const wa = Number(q(`INSERT INTO channels (company_id, kind, name, public_key) VALUES (${C},'whatsapp','واتساب المتجر',?)`).run(U.token(12)).lastInsertRowid);
    q(`UPDATE channels SET public_key = 'demo${tail}' WHERE company_id = ${C} AND kind = 'web'`).run(); const web = q(`SELECT id FROM channels WHERE company_id = ${C} AND kind = 'web'`).get().id;
    const art = (section, title, body, reply, status = 'public') => q(`INSERT INTO articles (company_id, section, title, body, reply, status, helpful, updated_at) VALUES (${C},?,?,?,?,?,?,?)`).run(section, title, body, reply, status, 5 + rnd(60), real - rnd(20) * DAY);
    art('الاستبدال والاسترجاع', 'الاستبدال خلال 14 يوم', 'تقدر تستبدل أي سماعة أو منتج وصلك تالف أو جنب واحد منه مش شغال خلال 14 يوم من الاستلام.\n\n1. ابعتلنا صورة المنتج ورقم الطلب.\n2. المندوب ياخد القديم ويسلمك الجديد في نفس الزيارة.\n3. الاستبدال مجاني لو العيب من المصنع.', 'حقك علينا. نستبدلها لك مجاناً: المندوب ياخد القديمة ويسلمك الجديدة بكرة، يناسبك العصر؟');
    art('الاستبدال والاسترجاع', 'فلوسي ترجع إمتى؟', 'بعد ما المنتج يوصل المخزن ويتراجع، استرجاع المبلغ بياخد من 3 لـ 7 أيام عمل على نفس طريقة الدفع.', 'استرجاع المبلغ بياخد من 3 لـ 7 أيام عمل على نفس طريقة الدفع. هبلغك أول ما يتحول.');
    art('الشحن', 'أغيّر عنوان التوصيل', 'تقدر تغيّر العنوان لحد ما الشحنة تخرج مع المندوب. ابعتلنا رقم الطلب والعنوان الجديد.', 'أكيد، ابعتلي العنوان الجديد ورقم الطلب وهغيّره لك دلوقتي.');
    art('الشحن', 'الشحنة متأخرة أو واقفة', 'لو الشحنة ما اتحركتش من يومين كلمنا وهنتابعها مع شركة الشحن.', 'آسفين على التأخير. راجعت الشحنة مع شركة الشحن وهبعتلك ميعاد مؤكد خلال ساعة.');
    art('الفواتير', 'الفاتورة الضريبية', 'الفاتورة الضريبية بتوصل على إيميلك بعد التوصيل. لو محتاجها باسم شركة ابعتلنا الاسم والرقم الضريبي.', 'أكيد، ابعتلي اسم الشركة والرقم الضريبي وهبعتلك الفاتورة الضريبية فوراً.');
    art('الضمان', 'الضمان بيغطي إيه؟', 'ضمان سنة على عيوب التصنيع. الكسر والمية مش داخلين في الضمان.', 'الضمان سنة على عيوب التصنيع من تاريخ الاستلام.');
    art('للفريق', 'تعويض العميل: مين يوافق', 'كوبون لحد 50 ر.س الموظف يقرره. أكتر من كده موافقة هند.', '', 'internal');
    const macro = (name, body, actions = []) => q(`INSERT INTO macros (company_id, name, body, actions) VALUES (${C},?,?,?)`).run(name, body, JSON.stringify(actions));
    macro('أهلاً وسهلاً', 'أهلاً {الاسم}، معاك {الموظف} من متجر نغمة. أقدر أساعدك في إيه؟'); macro('محتاج رقم الطلب', 'ممكن رقم الطلب يا {الاسم}؟ هتلاقيه في رسالة التأكيد.', [{ do: 'status', value: 'pending' }]); macro('حوّل للشحن', 'هحوّلك لفريق الشحن وهيردوا عليك حالاً.', [{ do: 'group_id', value: gShip }, { do: 'tag', value: 'شحن' }]);
    const rule = (name, event, conditions, actions, after = null) => q(`INSERT INTO rules (company_id, name, event, after_min, conditions, actions, position) VALUES (${C},?,?,?,?,?,?)`).run(name, event, after, JSON.stringify(conditions), JSON.stringify(actions), 1);
    rule('شكاوى المنتج التالف', 'created', [{ field: 'text', op: 'has', value: ['تالف', 'جنب واحد', 'مكسور'] }], [{ do: 'priority', value: 'high' }, { do: 'tag', value: 'منتج تالف' }]);
    rule('الشحن لفريق الشحن', 'created', [{ field: 'text', op: 'has', value: ['شحنة', 'توصيل', 'المندوب'] }], [{ do: 'group_id', value: gShip }, { do: 'tag', value: 'شحن' }]);
    rule('الفواتير لفريق الفواتير', 'created', [{ field: 'text', op: 'has', value: ['فاتورة'] }], [{ do: 'group_id', value: gBill }, { do: 'tag', value: 'فاتورة' }]);
    rule('العميل ما ردش من 3 أيام', 'waiting', [{ field: 'status', op: 'is', value: 'pending' }], [{ do: 'status', value: 'solved' }], 4320);
    // تخصيص المتجر: خانات وأنواع وحالات وقوايم وبوت
    const field = (name, kind = 'text', options = [], target = 'ticket', required = 0) => Number(q(`INSERT INTO fields (company_id, target, name, kind, options, required, position) VALUES (${C},?,?,?,?,?,?)`).run(target, name, kind, JSON.stringify(options), required, rnd(9)).lastInsertRowid);
    const fRef = field('رقم الطلب'), fWhy = field('سبب الاستبدال', 'select', ['وصل تالف', 'لون غلط', 'غيّر رأيه'], 'ticket', 1), fShip = field('شركة الشحن', 'select', ['سريع', 'وصلني', 'دربك']), fCity = field('المدينة', 'select', ['الرياض', 'جدة', 'الدمام', 'مكة'], 'customer'), fBirth = field('طريقة التواصل المفضلة', 'select', ['واتساب', 'مكالمة', 'إيميل'], 'customer');
    const type = (name, color, words, fields, group = null, sla = null) => { const n = Number(q(`INSERT INTO types (company_id, name, color, fields, group_id, sla) VALUES (${C},?,?,?,?,?)`).run(name, color, JSON.stringify(fields), group, sla && JSON.stringify(sla)).lastInsertRowid); if (words) rule(`نوع: ${name}`, 'created', [{ field: 'text', op: 'has', value: words }], [{ do: 'type_id', value: n }]); return n; };
    const tEx = type('استبدال واسترجاع', '#a02d1f', ['جنب واحد', 'استبدال', 'فلوسي', 'المبلغ', 'رجّعت'], [fRef, fWhy]), tShip = type('شحن', '#2b4f9c', ['شحنة', 'توصيل'], [fRef, fShip]), tBill = type('فواتير', '#7a4b12', ['فاتورة', 'كود الخصم'], [fRef]), tSale = type('قبل الشراء', '#1c6b41', ['متوفر', 'عرض سعر', 'الضمان'], []);
    const status = (name, base, color) => Number(q(`INSERT INTO statuses (company_id, name, base, color) VALUES (${C},?,?,?)`).run(name, base, color).lastInsertRowid), stWh = status('عند المخزن', 'open', '#5b3f8c'); status('عند شركة الشحن', 'pending', '#2b4f9c');
    const view = (name, filters, u = null) => q(`INSERT INTO views (company_id, user_id, name, filters) VALUES (${C},?,?,?)`).run(u, name, JSON.stringify(filters)); view('عملاء مهمين', { vip: true, status: ['new', 'open', 'pending'] }); view('شحن مفتوح', { type_id: tShip, status: ['new', 'open'] }); view('استبدالات سارة', { type_id: tEx, assignee: 'me' }, sara);
    rule('تقييم ضعيف يوصل لهند', 'rated', [{ field: 'rating_low', op: 'is', value: true }], [{ do: 'notify', value: hind }]);
    macro('ابعت رابط المتابعة', 'تقدر تتابع طلبك أول بأول من هنا يا {الاسم}: {المتابعة}');
    const human = (label, type_id = null, text = '') => ({ label, do: 'human', text, type_id, items: [] }), ans = (label, text) => ({ label, do: 'answer', text, type_id: null, items: [] });
    const bot = { on: true, greeting: 'أهلاً بيك في نغمة. تحب نساعدك في إيه؟', items: [{ label: 'فين طلبي؟', do: 'order', text: '', type_id: null, items: [] }, { label: 'استبدال واسترجاع', do: 'menu', text: 'تمام، اختار اللي يناسبك', type_id: null, items: [ans('شروط الاستبدال', 'الاستبدال خلال 14 يوم من الاستلام، ومجاني لو العيب من المصنع.'), ans('فلوسي ترجع إمتى؟', 'من 3 لـ 7 أيام عمل بعد ما المنتج يوصل المخزن.'), human('أبدأ استبدال', tEx, 'ابعتلنا رقم الطلب والمشكلة، وحد من الفريق هيكمل معاك.')] }, ans('مواعيد التوصيل', 'الرياض يوم واحد، وباقي المدن من يومين لـ 4 أيام.'), human('أكلم موظف')] };
    q(`UPDATE companies SET settings = json_patch(settings, ?) WHERE id = ${C}`).run(JSON.stringify({ bot, brand: { name: 'نغمة', color: '#0b5c7a', rail: '#0a3b50', logo: '', cover: '' }, banner: { on: true, text: 'التوصيل لجدة بيتأخر يوم زيادة الأسبوع ده.', tone: 'warn' }, chat: { side: 'left', shape: 'pill', label: 'محتاج مساعدة؟', title: 'خدمة عملاء نغمة', greeting: '', offline: '', phone: 'optional', email: 'hidden', files: true } }));
    const em = Number(q(`INSERT INTO channels (company_id, kind, name, public_key, address) VALUES (${C},'email','متجر نغمة',?,'care@naghma${tail}.example')`).run(U.token(12)).lastInsertRowid);
    const mailIn = (name, address, subject, body) => E.incoming(C, { customerId: E.customer(C, { kind: 'email', value: address, name }), source: 'email', channelId: em, subject, body, fresh: true, replyTo: address });
    const U_ = (i) => q('SELECT * FROM users WHERE id = ?').get(i);
    const cust = (name, phone) => (phone ? E.customer(C, { kind: 'whatsapp', value: phone, name }) : E.customer(C, { name }));
    const inc = (c, body, o = {}) => E.incoming(C, { customerId: c, source: o.web ? 'web' : 'whatsapp', channelId: o.web ? web : wa, body, media: o.media });
    // شهر من الشغل عشان التقارير
    const names = ['عبدالله الغامدي', 'أمل الحارثي', 'تركي الشهراني', 'جواهر العمري', 'فهد البقمي', 'رنا الصاعدي', 'مشعل الرشيدي', 'أسماء الجهني', 'وليد باوزير', 'غادة المالكي', 'سعود الخالدي', 'مها العسيري', 'راكان السهلي', 'لطيفة النعيمي'];
    const asks = [['الشحنة متأخرة عن ميعادها', karim], ['محتاج فاتورة ضريبية', mona], ['السماعة وصلت جنب واحد شغال', sara], ['ينفع أغيّر عنوان التوصيل؟', youssef], ['الضمان بيغطي إيه؟', youssef], ['فلوسي ترجع إمتى؟', sara], ['كود الخصم مش شغال', mona], ['اللون الأبيض متوفر؟', youssef]];
    for (let d = 30; d >= 1; d--) for (let k = 0; k < 5 + rnd(5) + (d < 8 ? 2 : 0); k++) {
      const start = midnight(real - d * DAY) + (9 + rnd(6) + rnd(6)) * HR + rnd(60) * MIN, [ask, who] = asks[rnd(asks.length)], i = rnd(names.length);
      at(start); const t = inc(cust(names[i], `9665${String(10000000 + i * 7654321).slice(0, 8)}`), ask, { web: rnd(4) === 0 });
      E.assign(t, who, hind); at(start + (rnd(9) ? 2 + rnd(38) : 130 + rnd(60)) * MIN);
      let x = E.ticket(t.id); if (x.status === 'pending' || x.status === 'closed') continue;
      E.reply(x, { body: 'أهلاً بيك، بتابعها لك حالاً', user: U_(who) }); at(Math.min(real - 3 * HR, start + (60 + rnd(400)) * MIN)); x = E.ticket(t.id); if (x.type_id === tEx) E.patch(x, { fields: JSON.stringify({ [fRef]: String(4000 + rnd(400)), [fWhy]: ['وصل تالف', 'لون غلط', 'غيّر رأيه'][rnd(3)] }) }); E.setStatus(x, 'solved', who);
      if (rnd(3)) { const n = [5, 5, 5, 4, 4, 5, 3, 5, 4, 2][rnd(10)]; E.patch(x, { rating: n, rating_why: n < 4 ? JSON.stringify([['التأخير في الرد', 'المشكلة ما اتحلتش', 'أسلوب التعامل'][rnd(3)]]) : null, rating_note: n === 5 ? ['رد سريع وواضح', 'شكراً على الاهتمام', null][rnd(3)] : n < 4 ? 'استنيت كتير لحد ما اتحلت' : null, rated_at: start + 9 * HR }); }
      if (rnd(6) === 0) q(`INSERT OR IGNORE INTO reviews (ticket_id, company_id, agent_id, by_user, scores, score, note, at) VALUES (?,${C},?,?,?,?,?,?)`).run(...((s) => [t.id, who, hind, JSON.stringify([['فهم المشكلة', s[0]], ['سرعة الرد', s[1]], ['الأسلوب', s[2]], ['الحل كان كامل', s[3]]]), (s[0] + s[1] + s[2] + s[3] * 2) * 4, s[1] < 4 ? 'الرد اتأخر شوية' : '', start + 10 * HR])([4 + rnd(2), 3 + rnd(3), 4 + rnd(2), 4 + rnd(2)]));
    }
    for (let d = 20; d >= 1; d--) { for (const u of [sara, karim, youssef]) q(`INSERT INTO breaks (company_id, user_id, name, start, stop) VALUES (${C},?,?,?,?)`).run(u, ['بريك', 'غدا', 'صلاة'][rnd(3)], real - d * DAY, real - d * DAY + (12 + rnd(30)) * MIN); const day = require('./lib/hours').local(real - d * DAY, tz).day; for (const [l, n, k] of [['فين طلبي؟', 14, 9], ['استبدال واسترجاع > شروط الاستبدال', 7, 5], ['مواعيد التوصيل', 6, 4], ['أكلم موظف', 8, 0]]) { const s = 2 + rnd(n); q(`INSERT INTO bot_hits (company_id, day, label, shown, helped) VALUES (${C},?,?,?,?)`).run(day, l, s, Math.min(s, k ? rnd(k) : 0)); } }
    for (const [term, n] of [['تقسيط', 23], ['توصيل دبي', 14], ['تغليف هدايا', 9]]) q(`INSERT INTO searches (company_id, term, n, found, at) VALUES (${C},?,?,0,?)`).run(U.norm(term), n, real - DAY);
    q("UPDATE tickets SET reply_late = 0 WHERE first_reply_min < 60");
    // شهد: القصة الكاملة
    const shahd = cust('شهد العتيبي', '966552108834');
    q('UPDATE customers SET fields = ?, note = ?, created_at = ? WHERE id = ?').run(JSON.stringify({ العنوان: 'الرياض، حي الملقا' }), 'بتفضّل واتساب بعد العصر', real - 640 * DAY, shahd); E.reindex(shahd);
    at(real - 42 * DAY); let s1 = E.create(C, { customerId: shahd, source: 'whatsapp', channelId: wa, body: 'الشحنة اتأخرت يومين' }); at(real - 42 * DAY + 20 * MIN); E.reply(s1, { body: 'حقك علينا، اتعوضتي بكوبون 30 ر.س', user: U_(karim), status: 'solved' }); E.patch(s1, { rating: 4, rated_at: real - 41 * DAY });
    at(real - 4 * DAY); const s2 = E.create(C, { customerId: shahd, source: 'phone', subject: 'سألت عن ميعاد التوصيل', body: 'مكالمة 3 دقايق، واتأكد لها إن التوصيل يوم الأربع', by: youssef, assigneeId: youssef }); E.setStatus(s2, 'solved', youssef);
    const order = (phone, name, ref, title, amount, status, image, days) => E.order(C, { phone, name, ref, title, amount, status, image, at: real - days * DAY });
    order('966552108834', 'شهد', '4402', 'سماعة نغمة برو', '349 ر.س', 'delivered', '/demo/headphones.jpg', 1); order('966552108834', 'شهد', '4188', 'سماعة استوديو', '520 ر.س', 'delivered', '/demo/headset.jpg', 44);
    const setAt = (min, fn) => { at(real - min * MIN); return fn(); };
    // دلوقتي
    let t = setAt(190, () => inc(cust('هيا القحطاني', '966555120077'), 'رجّعت الطلب 4390 ولسه المبلغ ما وصلش')); E.assign(t, sara, hind); setAt(100, () => E.reply(E.ticket(t.id), { body: 'المبلغ اتحول امبارح، ممكن تتأكدي من البنك؟', user: U_(sara), status: 'pending' }));
    t = setAt(162, () => inc(cust('سلطان العنزي', '966544330091'), 'الشحنة واقفة من يومين في جدة')); E.assign(t, karim, hind);
    t = setAt(118, () => inc(cust('ماجد الحربي', '966503344556'), 'محتاج فاتورة ضريبية للطلب 4417')); E.assign(t, sara, hind);
    order('966503344556', 'ماجد', '4417', 'سماعة نغمة برو', '349 ر.س', 'delivered', '/demo/headphones.jpg', 3);
    t = setAt(75, () => inc(cust('ريم الدوسري', '966566778899'), 'السماعة الاستوديو متوفرة باللون الأبيض؟'));
    t = setAt(64, () => E.create(C, { customerId: cust('نوف السبيعي', '966538812345'), source: 'phone', subject: 'اتصلت مرتين ومحدش رد', body: 'عايزة تستلم من الفرع بدل التوصيل', by: youssef, assigneeId: youssef }));
    t = setAt(52, () => inc(cust('شهد العتيبي', '966552108834'), 'السلام عليكم، السماعة وصلت امبارح وجنب واحد بس شغال')); E.assign(t, sara, hind);
    setAt(51.5, () => inc(shahd, '[صورة]', { media: { type: 'image', file: 'headphones.jpg' } })); setAt(47, () => E.reply(E.ticket(t.id), { body: 'وعليكم السلام يا شهد، حقك علينا. جربتي تفصليها وتوصليها تاني من البلوتوث؟', user: U_(sara) }));
    setAt(45, () => inc(shahd, 'أيوه مرتين ونفس المشكلة')); setAt(44, () => E.note(E.ticket(t.id), '@كريم الدفعة دي جالنا منها 3 شكاوى الأسبوع ده، راجع المخزن', sara));
    q('UPDATE tickets SET waiting_since = ?, reply_due = ? WHERE id = ?').run(real - 45 * MIN, real + 15 * MIN, t.id);
    t = setAt(26, () => inc(cust('خالد منصور', '966559990011'), 'مش عارف أغيّر عنوان التوصيل من الموقع')); E.assign(t, sara, hind);
    t = setAt(14, () => inc(cust('لمى الشهري', '966540001122'), 'كود الخصم WINTER مش شغال معايا'));
    t = setAt(9, () => inc(cust('شركة أفق', null), 'عايزين عرض سعر لـ 40 سماعة للموظفين', { web: true })); E.assign(t, mona, hind);
    t = setAt(38, () => mailIn('أروى الزهيب', 'arwa@example.com', 'استفسار عن الضمان لسماعة استوديو', 'السلام عليكم،\nاشتريت سماعة استوديو من شهرين والصوت بيقطع. هل الضمان يغطي ده؟\n\nأروى')); E.assign(t, sara, hind);
    t = setAt(6, () => E.create(C, { customerId: cust('بدر المطيري', '966531113355'), source: 'manual', subject: 'شكوى من سلوك المندوب', body: 'المندوب رفض يستنى العميل يفتح الكرتونة', priority: 'urgent', by: hind }));
    // شغل الفريق: مهام وموافقات وعطل عام وتأجيل وجدولة
    at(real - 20 * MIN); const one = (subject) => q(`SELECT * FROM tickets WHERE company_id = ${C} AND subject LIKE ? ORDER BY id DESC LIMIT 1`).get(`%${subject}%`), vip = (n, labels) => q(`UPDATE customers SET vip = 1, labels = ? WHERE company_id = ${C} AND name = ?`).run(JSON.stringify(labels), n);
    vip('شهد العتيبي', ['عميل دائم']); vip('شركة أفق', ['شركات']); for (const n of ['أمل الحارثي', 'تركي الشهراني']) q(`UPDATE customers SET labels = ? WHERE company_id = ${C} AND name = ?`).run('["عميل دائم"]', n);
    q('UPDATE customers SET fields = json_set(fields, ?, ?, ?, ?) WHERE id = ?').run(`$."f${fCity}"`, 'الرياض', `$."f${fBirth}"`, 'واتساب', shahd);
    const kS = one('جنب واحد بس شغال'); E.patch(kS, { fields: JSON.stringify({ [fRef]: '4402' }) }); E.task(kS, { title: 'اتأكد من المخزن إن فيه قطعة بديلة', userId: sara, due: real + 3 * HR, by: hind }); E.task(kS, { title: 'راجع الدفعة رقم 118', userId: karim, due: real + 26 * HR, by: sara });
    const appr = (k, kind, amount, reason, by) => q(`INSERT INTO approvals (company_id, ticket_id, kind, amount, reason, by_user, at) VALUES (${C},?,?,?,?,?,?)`).run(k.id, kind, amount, reason, by, real - 18 * MIN), kH = one('رجّعت الطلب 4390'); appr(kS, 'كوبون تعويض', '80 ر.س', 'دي تاني مشكلة ليها في شهرين', sara); E.event(kS, 'ask:كوبون تعويض', sara); E.notify(C, hind, 'approval', kS.id, 'كوبون تعويض 80 ر.س', sara); appr(kH, 'استرجاع مبلغ', '349 ر.س', 'البنك رجّع الحوالة ومحتاجين نحولها تاني', sara);
    const inc1 = Number(q(`INSERT INTO incidents (company_id, title, note, public, by_user, at) VALUES (${C},?,?,1,?,?)`).run('الشحن لجدة واقف', 'شركة الشحن بتحل المشكلة، والشحنات هتتحرك بكرة.', hind, real - 3 * HR).lastInsertRowid), kJ = one('واقفة من يومين في جدة'); E.patch(kJ, { incident_id: inc1, status_id: stWh });
    const kZ = one('أغيّر عنوان التوصيل من الموقع'); E.patch(kZ, { snooze_until: real + 4 * HR, snooze_by: sara });
    q(`INSERT INTO scheduled (company_id, ticket_id, user_id, body, status, send_at, at) VALUES (${C},?,?,?,'pending',?,?)`).run(one('الضمان لسماعة استوديو').id, sara, 'صباح الخير يا أروى، الضمان بيغطي المشكلة دي. ابعتيلنا رقم الطلب ونرتب الصيانة.', real + 5 * HR, real - 10 * MIN);
    q('DELETE FROM alerts WHERE at < ?').run(real - 6 * HR); void tBill; void tSale;
    q(`UPDATE companies SET settings = json_set(settings, '$.auto_assign', json('false'), '$.rate_on', json('true')) WHERE id = ${C}`).run();
    void adminId; void gSup;
  });
  setShift(0); E.tick();
}
module.exports = { reset };
