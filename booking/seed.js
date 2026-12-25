// Demo data. Fills an empty demo database and starts it afresh on each new day in Riyadh.
const { DAY, MIN, wallToUtc, dateIn, addDays, weekday } = require('./lib/time');
const { token } = require('./lib/secure');
const TZ = 'Asia/Riyadh', CAIRO = 'Africa/Cairo';

module.exports = function seed(db, now) {
  const today = dateIn(now, TZ), stamp = `${today} v3`;
  if (db.setting('demo_day') === stamp) return;
  db.tx(() => {
    for (const t of ['runs', 'rules', 'votes', 'polls', 'waitlist', 'links', 'visits', 'notices', 'clients', 'seasons', 'holidays', 'outbox', 'booking_hosts', 'bookings', 'routes', 'type_hosts', 'types', 'overrides', 'sessions', 'users']) db.run(`DELETE FROM ${t}`);
    db.set('company', 'DigiTell'); db.set('country', 'sa'); db.set('demo_day', stamp);
    for (const k of ['messages', 'covers']) db.run('DELETE FROM settings WHERE key=?', k);
    db.set('design', JSON.stringify({ theme: 'night', layout: 'side', corners: 'soft', font: 'readex', accent: '', shade: 70, welcome: '', welcome_en: '', note: '', note_en: '', hide_people: false, hide_lang: false }));
    const week = (a, b) => JSON.stringify([[[a, b]], [[a, b]], [[a, b]], [[a, b]], [[a, b]], [], []]);
    const people = [
      ['hadeer', 'هدير منصور', 'Hadeer Mansour', 'مديرة استراتيجية الحملات', 'Campaign Strategy Lead', 'admin', TZ, 600, 1080],
      ['karim', 'كريم حسن', 'Karim Hassan', 'مدير حسابات', 'Account Manager', 'member', CAIRO, 540, 1020],
      ['nada', 'ندى فؤاد', 'Nada Fouad', 'أخصائية تحليل بيانات', 'Data Analyst', 'member', CAIRO, 540, 1020],
      ['yasser', 'ياسر الدوسري', 'Yasser Aldosari', 'مدير حلول الأتمتة', 'Automation Solutions Manager', 'member', TZ, 600, 1080],
    ];
    const id = {};
    for (const [slug, name, en, title, ten, role, tz, a, b] of people) id[slug] = db.run(`INSERT INTO users(email,slug,name,name_en,title,title_en,photo,role,tz,weekly,meet_link) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      `${slug}@example.com`, slug, name, en, title, ten, `/img/${slug}.jpg`, role, tz, week(a, b), 'https://meet.google.com/').lastInsertRowid;
    const qs = [{ label: 'ما أهم نتيجة تريد الوصول إليها؟', label_en: 'What matters most to you?', kind: 'long', required: false, options: [] }];
    const size = [{ label: 'كم عدد عملائك تقريباً؟', label_en: 'Roughly how many customers do you have?', kind: 'choice', required: true, options: [{ ar: 'أقل من 10 آلاف', en: 'Under 10,000' }, { ar: 'من 10 إلى 100 ألف', en: '10,000 to 100,000' }, { ar: 'أكثر من 100 ألف', en: 'Over 100,000' }] }, ...qs];
    const types = [
      ['intro', 'تعارف', 'Intro call', 'مكالمة قصيرة نتعرف فيها على عملك وكيف يمكننا مساعدتك.', 'A short call to understand your business and how we can help.', 20, 'round', 1, 20, 5, 'riyadh', size, ['karim', 'nada', 'yasser']],
      ['plan', 'عرض خطة', 'Plan walkthrough', 'نراجع أهدافك ونخرج بخطة الشهر الأول.', 'We review your goals and leave with a plan for the first month.', 45, 'solo', 1, 45, 15, 'riyadh', qs, ['hadeer']],
      ['team', 'اجتماع مع الفريق كله', 'Meet the whole team', 'الاستراتيجية والبيانات والأتمتة في اجتماع واحد.', 'Strategy, data and automation in one meeting.', 60, 'collective', 1, 60, 0, 'meeting', qs, ['hadeer', 'nada', 'yasser']],
      ['workshop', 'ورشة حملات رمضان', 'Ramadan campaigns workshop', 'ورشة جماعية فيها أمثلة وأسئلة مفتوحة.', 'A group workshop with examples and open questions.', 90, 'group', 12, 120, 0, 'team', [], ['yasser']],
    ];
    const tid = {};
    for (const [slug, name, en, about, aen, mins, kind, cap, step, after, cover, questions, hosts] of types) {
      tid[slug] = { id: db.run(`INSERT INTO types(slug,name,name_en,about,about_en,mins,kind,capacity,step,buffer_after,cover,questions,notice_mins) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, slug, name, en, about, aen, mins, kind, cap, step, after, cover, JSON.stringify(questions), 120).lastInsertRowid, mins, after };
      for (const x of hosts) db.run('INSERT INTO type_hosts(type_id,user_id) VALUES(?,?)', tid[slug].id, id[x]);
    }
    // The newer options, one example of each.
    const set = (slug, o) => { for (const [k, v] of Object.entries(o)) db.run(`UPDATE types SET ${k}=? WHERE slug=?`, typeof v === 'object' ? JSON.stringify(v) : v, slug); };
    const look = (o) => ({ own: true, layout: 'side', corners: 'soft', font: 'readex', accent: '', shade: 70, welcome: '', welcome_en: '', note: '', note_en: '', hide_people: false, hide_lang: false, ...o });
    set('intro', { durations: [40], places: [{ kind: 'meet', detail: '' }, { kind: 'whatsapp', detail: '' }], rating: 1 });
    set('plan', { rating: 1, repeat_max: 6, guests: 3, thanks: { text: 'جهّز أرقام آخر 3 أشهر إن أمكن، ستفيدنا كثيراً.', text_en: 'If you can, bring your last three months of numbers.', button: '', button_en: '', url: '' } });
    set('workshop', { cover: 'stage', design: look({ theme: 'plum', font: 'alexandria', corners: 'round', welcome: 'مقاعد محدودة', welcome_en: 'Limited seats' }), waitlist: 1 });
    const add = (slug, name, en, about, aen, mins, host, cover, more) => {
      tid[slug] = { id: db.run("INSERT INTO types(slug,name,name_en,about,about_en,mins,kind,step,buffer_after,cover,notice_mins) VALUES(?,?,?,?,?,?,'solo',30,10,?,120)", slug, name, en, about, aen, mins, cover).lastInsertRowid, mins, after: 10 };
      db.run('INSERT INTO type_hosts(type_id,user_id) VALUES(?,?)', tid[slug].id, id[host]); set(slug, more);
    };
    add('consult', 'استشارة مفصلة', 'In-depth consultation', 'نراجع وضعك الحالي ونخرج بخطوات واضحة. نؤكد الموعد بعد قراءة طلبك.', 'We review where you are and leave with clear steps. We confirm after reading your request.', 60, 'hadeer', 'boardroom', { durations: [90], approval: 1, guests: 3, rating: 1,
      places: [{ kind: 'meet', detail: '' }, { kind: 'place', detail: 'مكتب الرياض، حي العليا' }, { kind: 'place', detail: 'مكتب القاهرة، التجمع الخامس' }, { kind: 'whatsapp', detail: '' }], design: look({ theme: 'paper', font: 'plex', layout: 'split' }),
      questions: [{ label: 'في ماذا تحتاج المساعدة؟', label_en: 'What do you need help with?', kind: 'multi', required: true, when: null, options: [{ ar: 'حملات', en: 'Campaigns' }, { ar: 'بيانات', en: 'Data' }, { ar: 'أتمتة', en: 'Automation' }] }, { label: 'ما برنامج الأتمتة الذي تستخدمه؟', label_en: 'Which automation tool do you use?', kind: 'text', required: false, when: { q: 0, is: 'أتمتة' }, options: [] }, { label: 'كيف تقيّم حملاتك الحالية؟', label_en: 'How would you rate your campaigns today?', kind: 'rating', required: false, when: null, options: [] }] });
    add('interview', 'مقابلة توظيف', 'Job interview', 'نتعرف عليك وعلى خبرتك، وتسألنا عن الفريق.', 'We get to know you, and you ask about the team.', 30, 'nada', 'cairo', { form: { company: 'off', phone: 'required' }, design: look({ theme: 'sand', font: 'cairo', layout: 'center' }), secret: 1, questions: [{ label: 'رابط أعمالك', label_en: 'Your portfolio link', kind: 'url', required: false, when: null, options: [] }, { label: 'متى يمكنك البدء؟', label_en: 'You can start from', kind: 'date', required: false, when: null, options: [] }] });
    db.run('INSERT INTO routes(slug,title,title_en,question,question_en,options,cover) VALUES(?,?,?,?,?,?,?)', 'start', 'من أين نبدأ؟', 'Where shall we start?', 'ما الذي تحتاجه الآن؟', 'What do you need right now?', JSON.stringify([
      { ar: 'هذا أول تواصل بيننا', en: 'This is our first conversation', type_id: tid.intro.id }, { ar: 'أريد خطة لحملاتي', en: 'I want a plan for my campaigns', type_id: tid.plan.id }, { ar: 'مشروع كبير يشمل البيانات والأتمتة', en: 'A larger project with data and automation', type_id: tid.team.id }]), 'riyadh');

    const clients = [['نورة السالم', 'متجر واحة', TZ, '+966500000001'], ['سامي الحربي', 'شركة مدار', TZ, '+966500000002'], ['لينا مراد', 'عيادات نقاء', CAIRO, '+201000000003'], ['ماجد العتيبي', 'مطاعم ركن'], ['دانة القحطاني', 'سفريات أفق'], ['طارق سليم', 'أكاديمية نبض', CAIRO, '+201000000006'], ['ريم الشهري', 'بيت العود'], ['هشام فاروق', 'عقارات مرسى', CAIRO, '+201000000008'], ['عبير الغامدي', 'نظارات بصيرة'], ['وليد عمران', 'مجموعة سند', CAIRO, '+201000000010']];
    let n = 0;
    const put = (slug, host, date, mins, status, source = '') => {
      const [name, company, zone = TZ, number = ''] = clients[n % clients.length], t = tid[slug], start = wallToUtc(date, mins, TZ); n++;
      const r = db.run('INSERT INTO bookings(token,type_id,start,end,before,after,status,name,email,phone,company,tz,answers,source,created) VALUES(?,?,?,?,0,?,?,?,?,?,?,?,?,?,?)', token(), t.id, start, start + t.mins * MIN, t.after,
        status, name, `client${(n - 1) % clients.length + 1}@example.com`, number, company, zone, JSON.stringify(slug === 'plan' ? [{ q: qs[0].label, a: 'نزود الطلبات المتكررة قبل رمضان' }] : []), source, start - (1 + n % 6) * DAY);
      for (const x of slug === 'team' ? ['hadeer', 'nada', 'yasser'] : [host]) db.run('INSERT INTO booking_hosts VALUES(?,?)', r.lastInsertRowid, id[x]);
    };
    const plan = [['plan', 'hadeer', 660], ['intro', 'karim', 750], ['intro', 'nada', 840], ['plan', 'hadeer', 870], ['intro', 'yasser', 960], ['workshop', 'yasser', 720]];
    for (let k = -42; k <= 16; k++) {
      const d = addDays(today, k); if (weekday(d) > 4) continue;
      for (let j = 0; j < 3 + (k + 42) % 2; j++) {
        const [slug, host, m] = plan[(k + 42 + j) % 6], at = wallToUtc(d, m, TZ), past = at + 90 * MIN < now, r = (n * 7) % 20;
        put(slug, host, d, m, past ? (r < 15 ? 'attended' : r < 17 ? 'no_show' : 'cancelled') : r === 19 ? 'cancelled' : 'confirmed', n % 3 ? 'website' : 'linkedin');
      }
    }
    // Always leave something to look at today, whatever the hour or weekday.
    const next = Math.ceil((now + 20 * MIN) / (5 * MIN)) * 5 * MIN;
    const clash = db.get("SELECT 1 FROM bookings b JOIN booking_hosts h ON h.booking_id=b.id WHERE h.user_id=? AND b.status='confirmed' AND b.start<? AND b.end>?", id.hadeer, next + 45 * MIN, next);
    if (!clash) { const mid = Math.round((next - wallToUtc(today, 0, TZ)) / MIN); put('plan', 'hadeer', today, mid, 'confirmed', 'linkedin'); }
    // Ratings, client files, a request waiting for an answer, rules, a poll and the rest.
    const words = ['اجتماع مرتب وخرجنا بخطوات واضحة', 'كنت محتاج وقت أطول', 'شرح ممتاز للأرقام'];
    db.all("SELECT id FROM bookings WHERE status='attended' ORDER BY start DESC LIMIT 40").forEach((b, i) => { if (i % 2 === 0) db.run('UPDATE bookings SET rating=?, rating_note=? WHERE id=?', [5, 5, 4, 5, 3][i / 2 % 5], i < 12 && i % 4 === 0 ? words[i / 4] : '', b.id); });
    const colors = { hadeer: '#E9C58B', karim: '#7FB7E8', nada: '#C6A0E8', yasser: '#8ED1A8' }; for (const [k, c] of Object.entries(colors)) db.run('UPDATE users SET color=? WHERE id=?', c, id[k]);
    db.run('UPDATE users SET bio=?, bio_en=? WHERE id=?', 'أساعد الشركات منذ 8 سنوات على تحويل بيانات عملائها إلى حملات تبيع.', 'Eight years turning customer data into campaigns that sell.', id.hadeer);
    [['client1@example.com', ['عميل مهم', 'تجزئة'], 'بيفضّل المواعيد الصبح.'], ['client2@example.com', ['شركات'], ''], ['client4@example.com', ['متابعة'], 'اتغيب مرة، نأكد عليه بالتليفون.'], ['client5@example.com', ['عميل مهم'], '']].forEach(([e, t, n]) => db.run('INSERT INTO clients(email,tags,note) VALUES(?,?,?)', e, JSON.stringify(t), n));
    let ask = addDays(today, 2); while (weekday(ask) > 4) ask = addDays(ask, 1);
    for (const [k, m, name, company] of [[0, 1005, 'أروى الزهراني', 'منصة مسار'], [7, 1005, 'فهد السبيعي', 'مصنع الشرق']]) {
      const start = wallToUtc(addDays(ask, k), m, TZ); if (db.get("SELECT 1 FROM bookings b JOIN booking_hosts h ON h.booking_id=b.id WHERE h.user_id=? AND b.status='confirmed' AND b.start<? AND b.end>?", id.hadeer, start + 70 * MIN, start)) continue;
      const row = db.run("INSERT INTO bookings(token,type_id,start,end,after,name,email,phone,company,tz,answers,source,created,waiting,place_kind) VALUES(?,?,?,?,10,?,?,?,?,?,?,'website',?,1,'meet')", token(), tid.consult.id, start, start + 60 * MIN, name, `new${k}@example.com`, '+966500000000', company, TZ, JSON.stringify([{ q: 'في ماذا تحتاج المساعدة؟', a: 'حملات، أتمتة', kind: 'multi' }]), now - 40 * MIN).lastInsertRowid;
      db.run('INSERT INTO booking_hosts VALUES(?,?)', row, id.hadeer); db.run('INSERT INTO notices(user_id,kind,booking_id,text,start,created) VALUES(?,?,?,?,?,?)', id.hadeer, 'request', row, name, start, now - 40 * MIN);
    }
    const rule = (name, trigger, delay, action, config) => db.run('INSERT INTO rules(name,trigger,delay,action,config) VALUES(?,?,?,?,?)', name, trigger, delay, action, JSON.stringify(config));
    rule('رسالة شكر بعد الاجتماع', 'attended', 60, 'email_client', { subject: 'شكراً يا {client}', body: 'سعدنا بلقائك اليوم في "{meeting}".\nإذا احتجت أي شيء فقط ردّ على هذه الرسالة.' });
    rule('وسم اللي اتغيب', 'no_show', 0, 'tag', { tag: 'متابعة' });
    rule('مهمة تحضير قبل الاجتماع', 'booked', 0, 'task', { title: 'تحضير اجتماع {client}', body: 'الميعاد {date} {time}', assignee: '', days: 0 });
    rule('تنبيه للفريق لو التقييم قليل', 'rated_low', 0, 'notice', { body: '{client} قيّم الاجتماع تقييم قليل، كلّمه' });
    const days = [0, 1, 1, 2].map((d, i) => wallToUtc(addDays(ask, d), [660, 660, 840, 780][i], TZ)), pl = db.run('INSERT INTO polls(slug,title,note,type_id,options,created_by,created) VALUES(?,?,?,?,?,?,?)', 'partners', 'اجتماع الشركاء الربع سنوي', 'نحتاج حضور كل الشركاء معاً، اختاروا كل ما يناسبكم.', tid.plan.id, JSON.stringify([...new Set(days)].sort((a, b) => a - b)), id.hadeer, now - DAY).lastInsertRowid;
    [['نورة السالم', [0, 2]], ['سامي الحربي', [2, 3]], ['لينا مراد', [1, 2]]].forEach(([n, c], i) => db.run('INSERT INTO votes VALUES(?,?,?,?,?,?,?)', pl, `client${i + 1}@example.com`, n, TZ, 'ar', JSON.stringify(c.map((x) => days[x])), now - DAY / 2));
    db.run('INSERT INTO links(key,type_id,name,email,company,max_uses,exp,created_by,created) VALUES(?,?,?,?,?,1,?,?,?)', token(9), tid.plan.id, 'ماجد العتيبي', 'client4@example.com', 'مطاعم ركن', now + 7 * DAY, id.hadeer, now);
    db.run("INSERT INTO waitlist(type_id,date,name,email,tz,lang,created) VALUES(?,?,?,?,?,'ar',?)", tid.workshop.id, addDays(ask, 1), 'ريم الشهري', 'client7@example.com', TZ, now);
    for (let k = 0; k < 30; k++) for (const [src, n] of [['website', 9], ['linkedin', 5], ['', 3]]) db.run('INSERT INTO visits VALUES(?,?,?,?)', addDays(today, -k), tid.intro.id, src, n + (k * 7) % 4);
    // One holiday in each country, so both teams' pages can be compared.
    for (const [md, c, name] of [['02-22', 'sa', 'يوم التأسيس'], ['09-23', 'sa', 'اليوم الوطني'], ['01-07', 'eg', 'عيد الميلاد'], ['01-25', 'eg', '25 يناير']]) { const y = +today.slice(0, 4), d = `${y}-${md}` >= today ? `${y}-${md}` : `${y + 1}-${md}`; db.run('INSERT INTO holidays(date,country,name) VALUES(?,?,?)', d, c, name); }
    // Ramadan's exact days depend on the moon sighting.
    if (today < '2027-03-09') for (const k of Object.keys(id)) db.run('INSERT INTO seasons(user_id,name,from_date,to_date,weekly) VALUES(?,?,?,?,?)', id[k], 'رمضان', '2027-02-08', '2027-03-08', week(600, 960));
  });
};
