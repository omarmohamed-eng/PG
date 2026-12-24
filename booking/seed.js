// Demo data. Fills an empty demo database and starts it afresh on each new day in Riyadh.
const { DAY, MIN, wallToUtc, dateIn, addDays, weekday } = require('./lib/time');
const { token } = require('./lib/secure');
const TZ = 'Asia/Riyadh', CAIRO = 'Africa/Cairo';

module.exports = function seed(db, now) {
  const today = dateIn(now, TZ);
  if (db.setting('demo_day') === today) return;
  db.tx(() => {
    for (const t of ['outbox', 'booking_hosts', 'bookings', 'routes', 'type_hosts', 'types', 'overrides', 'sessions', 'users']) db.run(`DELETE FROM ${t}`);
    db.set('company', 'DigiTell'); db.set('demo_day', today);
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
    const qs = [{ label: 'إيه أهم حاجة عايز نوصلها؟', label_en: 'What matters most to you?', kind: 'long', required: false, options: [] }];
    const size = [{ label: 'عدد عملائك تقريباً', label_en: 'Roughly how many customers do you have?', kind: 'choice', required: true, options: [{ ar: 'أقل من 10 آلاف', en: 'Under 10,000' }, { ar: 'من 10 إلى 100 ألف', en: '10,000 to 100,000' }, { ar: 'أكتر من 100 ألف', en: 'Over 100,000' }] }, ...qs];
    const types = [
      ['intro', 'تعارف', 'Intro call', 'مكالمة قصيرة نفهم فيها شغلك ونقولك نقدر نساعدك في إيه.', 'A short call to understand your business and how we can help.', 20, 'round', 1, 20, 5, 'riyadh', size, ['karim', 'nada', 'yasser']],
      ['plan', 'عرض خطة', 'Plan walkthrough', 'هنراجع أهدافك ونطلع بخطة أول شهر.', 'We review your goals and leave with a plan for the first month.', 45, 'solo', 1, 45, 15, 'riyadh', qs, ['hadeer']],
      ['team', 'اجتماع مع الفريق كله', 'Meet the whole team', 'الاستراتيجية والبيانات والأتمتة في اجتماع واحد.', 'Strategy, data and automation in one meeting.', 60, 'collective', 1, 60, 0, 'meeting', qs, ['hadeer', 'nada', 'yasser']],
      ['workshop', 'ورشة حملات رمضان', 'Ramadan campaigns workshop', 'ورشة جماعية فيها أمثلة وأسئلة مفتوحة.', 'A group workshop with examples and open questions.', 90, 'group', 12, 120, 0, 'team', [], ['yasser']],
    ];
    const tid = {};
    for (const [slug, name, en, about, aen, mins, kind, cap, step, after, cover, questions, hosts] of types) {
      tid[slug] = { id: db.run(`INSERT INTO types(slug,name,name_en,about,about_en,mins,kind,capacity,step,buffer_after,cover,questions,notice_mins) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, slug, name, en, about, aen, mins, kind, cap, step, after, cover, JSON.stringify(questions), 120).lastInsertRowid, mins, after };
      for (const x of hosts) db.run('INSERT INTO type_hosts VALUES(?,?)', tid[slug].id, id[x]);
    }
    db.run('INSERT INTO routes(slug,title,title_en,question,question_en,options,cover) VALUES(?,?,?,?,?,?,?)', 'start', 'نبدأ منين؟', 'Where shall we start?', 'محتاج إيه دلوقتي؟', 'What do you need right now?', JSON.stringify([
      { ar: 'أول مرة أكلمكم', en: 'This is our first conversation', type_id: tid.intro.id }, { ar: 'عايز خطة لحملاتي', en: 'I want a plan for my campaigns', type_id: tid.plan.id }, { ar: 'مشروع كبير فيه بيانات وأتمتة', en: 'A larger project with data and automation', type_id: tid.team.id }]), 'riyadh');

    const clients = [['نورة السالم', 'متجر واحة'], ['سامي الحربي', 'شركة مدار'], ['لينا مراد', 'عيادات نقاء'], ['ماجد العتيبي', 'مطاعم ركن'], ['دانة القحطاني', 'سفريات أفق'], ['طارق سليم', 'أكاديمية نبض'], ['ريم الشهري', 'بيت العود'], ['هشام فاروق', 'عقارات مرسى'], ['عبير الغامدي', 'نظارات بصيرة'], ['وليد عمران', 'مجموعة سند']];
    let n = 0;
    const put = (slug, host, date, mins, status, source = '') => {
      const [name, company] = clients[n % clients.length], t = tid[slug], start = wallToUtc(date, mins, TZ); n++;
      const r = db.run('INSERT INTO bookings(token,type_id,start,end,before,after,status,name,email,phone,company,tz,answers,source,created) VALUES(?,?,?,?,0,?,?,?,?,?,?,?,?,?,?)', token(), t.id, start, start + t.mins * MIN, t.after,
        status, name, `client${(n - 1) % clients.length + 1}@example.com`, '', company, TZ, JSON.stringify(slug === 'plan' ? [{ q: qs[0].label, a: 'نزود الطلبات المتكررة قبل رمضان' }] : []), source, start - (1 + n % 6) * DAY);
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
  });
};
