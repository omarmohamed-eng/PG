// بيانات تجربة كلها وهمية: حضانة في مصر وحضانة في السعودية
const fs = require('node:fs');
const path = require('node:path');
const U = require('./lib/util');
const { install } = require('./lib/skills');
const TZ = 'Africa/Cairo';

// أرقام ثابتة كل مرة بدل العشوائي، عشان التجربة تطلع هي هي
let R = 7; const rnd = () => { R = (R * 16807) % 2147483647; return R / 2147483647; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

const EG = {
  name: 'حضانة زهرة النيل', country: 'EG', motto: 'كل طفل بيزهر في وقته', dial: '+2010', plans: [['يوم كامل', 3500], ['نص يوم', 2400], ['يوم كامل بالغدا', 4200]],
  staff: [['هالة منصور', 'manager', 'المديرة', 0], ['سمر جلال', 'accountant', 'محاسبة', 8000], ['أميرة فؤاد', 'reception', 'استقبال', 6500]],
  rooms: [['الأرنب', 'rabbit-face', 'green', 48, 60, ['مروة عادل', 'هدير سامي']], ['النحلة', 'honeybee', 'yellow', 48, 60, ['سارة ماجد']], ['الفراشة', 'butterfly', 'violet', 36, 48, ['نهى كامل', 'إسراء حسن']], ['السمكة', 'tropical-fish', 'blue', 36, 48, ['دينا وجدي']], ['العصفور', 'hatching-chick', 'coral', 24, 36, ['ريم صلاح', 'شيرين علي']], ['السلحفاة', 'turtle', 'teal', 15, 24, ['أمل جابر']]], per: 14,
  girls: ['جنى', 'كنزي', 'فريدة', 'ريتال', 'ملك', 'سلمى', 'هنا', 'تالا', 'لينا', 'جود', 'مريم', 'نور', 'روان', 'ياسمين', 'حلا', 'آسيا', 'تولين', 'زينة', 'فرح', 'لارا'], boys: ['ياسين', 'آدم', 'عمر', 'مالك', 'حمزة', 'سليم', 'يحيى', 'زين', 'كريم', 'يوسف', 'علي', 'مروان', 'تيم', 'آسر', 'إياد', 'نوح', 'مازن', 'أنس', 'فارس', 'سيف'],
  fathers: ['خالد', 'سامح', 'هاني', 'وائل', 'حازم', 'عماد', 'أشرف', 'طارق', 'محمد', 'أحمد', 'رامي', 'أيمن', 'كمال', 'عادل', 'حسام', 'شادي', 'وليد', 'تامر', 'ياسر', 'مصطفى'], mothers: ['رشا', 'سلمى', 'منى', 'دعاء', 'إيمان', 'نهال', 'شيماء', 'هبة', 'مي', 'رانيا', 'نرمين', 'ياسمين', 'أسماء', 'سحر', 'غادة', 'ولاء'],
  hero: { girl: 'ليلى شريف', boy: 'سيف شريف', mother: 'نهى سمير', father: 'شريف عزت', uncle: 'عمرو سمير' }, methods: ['cash', 'cash', 'cash', 'instapay', 'instapay', 'wallet', 'bank'], pay: { instapay: 'zahra@instapay', wallet: '01000000000' }, food: [['جبنة بيضاء وخيار وعيش بلدي', ['milk', 'wheat']], ['مكرونة بالصلصة وفراخ', ['wheat']], ['موز وبسكوت', ['wheat', 'milk']], ['فول وبيض مسلوق', ['egg', 'wheat']], ['رز وكفتة وسلطة', []], ['زبادي بالفراولة', ['milk', 'berry']], ['بان كيك بالعسل', ['egg', 'milk', 'wheat']], ['شوربة خضار وفراخ مشوية', []], ['برتقال وبلح', []], ['توست بالجبنة', ['wheat', 'milk']], ['سمك فيليه ورز', ['fish']], ['تفاح مقطع', []], ['بليلة باللبن', ['wheat', 'milk']], ['بطاطس مهروسة ولحمة', ['milk']], ['كيك برتقال', ['egg', 'wheat', 'milk']]], trip: ['رحلة حديقة الحيوان', 'الجيزة', 350],
};
const SA = {
  name: 'حضانة واحة الطفولة', country: 'SA', motto: 'نكبر ونتعلم سوا', dial: '+96650', plans: [['يوم كامل', 1800], ['نصف يوم', 1200]],
  staff: [['منيرة العتيبي', 'manager', 'المديرة', 0], ['هند الشهري', 'accountant', 'محاسبة', 6000], ['عبير الحربي', 'reception', 'استقبال', 5000]],
  rooms: [['النخلة', 'palm-tree', 'green', 48, 60, ['نورة القحطاني', 'ريم الزهراني']], ['النجمة', 'glowing-star', 'yellow', 36, 48, ['لطيفة الدوسري']], ['الفراشة', 'butterfly', 'violet', 24, 36, ['مها الغامدي']]], per: 14,
  girls: ['لمى', 'ريناد', 'الجوري', 'رهف', 'دانة', 'شهد', 'لجين', 'سارة', 'غلا', 'وسن', 'نوف', 'ريما'], boys: ['سلطان', 'فهد', 'تركي', 'ناصر', 'عبدالعزيز', 'خالد', 'سعود', 'راكان', 'بندر', 'مشاري', 'فيصل', 'نواف'],
  fathers: ['العنزي', 'المطيري', 'الشمري', 'السبيعي', 'القرني', 'الخالدي', 'الرشيدي', 'البقمي', 'الحارثي', 'المالكي', 'السلمي', 'العمري'], mothers: ['أمل', 'هيا', 'نوال', 'سمية', 'منال', 'خلود', 'بدرية', 'وفاء'],
  hero: { girl: 'جود العبدالله', boy: 'سعد العبدالله', mother: 'أروى السالم', father: 'ماجد العبدالله', uncle: 'بدر السالم' }, methods: ['mada', 'mada', 'bank', 'stc', 'cash'], pay: { bank: 'SA00 0000 0000 0000 0000', stc: '0500000000' }, food: [['جبن وخيار وخبز بر', ['milk', 'wheat']], ['كبسة دجاج', []], ['تمر وحليب', ['milk']], ['بيض وخبز', ['egg', 'wheat']], ['مكرونة بالخضار', ['wheat']], ['زبادي بالفراولة', ['milk', 'berry']], ['بان كيك بالعسل', ['egg', 'milk', 'wheat']], ['رز ولحم وسلطة', []], ['برتقال', []], ['توست بالجبن', ['wheat', 'milk']], ['سمك ورز', ['fish']], ['تفاح مقطع', []], ['شوفان بالحليب', ['wheat', 'milk']], ['شوربة عدس ودجاج', []], ['كيك تمر', ['egg', 'wheat', 'milk']]], trip: ['رحلة حديقة الحيوان', 'الرياض', 60],
};

// كلام الناس في الحضانة السعودية
const SAUDI = {
  'مدرسة الفصل': 'معلمة الفصل', 'مش بتحب الطماطم': 'لا تحب الطماطم', 'حساسية صدر خفيفة، البخاخة في شنطته': 'ربو خفيف، البخاخ في حقيبته', 'خصم الإخوات': 'خصم الإخوة', 'عنده برد': 'مصاب بالزكام', 'خلصت الطبق وطلبت خيار تاني': 'أنهت طبقها وطلبت خيارًا مرة أخرى',
  'حكت القصة لزمايلها لوحدها': 'حكت القصة لزميلاتها بنفسها', 'حكت القصة لزمايلها لوحدها النهارده، وكانت مستنية دورها.': 'حكت القصة لزميلاتها بنفسها اليوم، وانتظرت دورها.', 'عدت لحد 14': 'عدّت حتى 14', 'هادي وبيشرب مياه': 'هادئ ويشرب الماء',
  'وقع وهو بيجري، خدش بسيط في الركبة': 'سقط أثناء الجري، خدش بسيط في الركبة', 'غسلنا مكان الخدش وحطينا لزقة، ورجع يلعب': 'نظفنا مكان الخدش ووضعنا لاصقًا، وعاد يلعب', 'يوم اللعبة المفضلة': 'يوم اللعبة المفضلة', 'كل طفل جاب لعبته من البيت وحكى لزمايله عنها.': 'أحضر كل طفل لعبته من البيت وتحدث عنها لزملائه.',
  'اشتغلوا مع بعض وقسموا الشوارع على الفرق.': 'عملوا معًا وقسموا الشوارع على الفرق.', 'لوّنّا حرف الباء': 'لوّنّا حرف الباء', 'اتعرفنا على حرف الباء، وكل طفل لوّن بطة وباب.': 'تعرفنا على حرف الباء، ولوّن كل طفل بطة وبابًا.', 'ركّبنا أسامينا بالحروف الخشب والصلصال.': 'كوّنّا أسماءنا بالحروف الخشبية والصلصال.',
  'صباح الخير، الأسبوع ده هنبدأ التجهيز لحفلة نص السنة. الفساتين والبدل مش مطلوبة، لبس مريح كفاية.': 'صباح الخير، نبدأ هذا الأسبوع التجهيز لحفل منتصف العام. لا حاجة إلى ملابس خاصة، الملابس المريحة تكفي.', 'محتاجين كوباية زبادي فاضية مع كل طفل بكرة عشان نزرع فيها.': 'نحتاج غدًا إلى كوب زبادي فارغ مع كل طفل لنزرع فيه.',
  'صباح الخير، جود نامت متأخر امبارح، ممكن تكون نعسانة شوية.': 'صباح الخير، نامت جود متأخرة أمس، قد تكون نعسانة قليلًا.', 'صباح النور، ولا يهمك. هخليها ترتاح شوية بعد الفطار.': 'صباح النور، لا تقلقي. سأتركها ترتاح قليلًا بعد الإفطار.', 'هي دلوقتي مبسوطة جداً وبتلوّن مع زمايلها.': 'هي الآن سعيدة جدًا وتلوّن مع زميلاتها.', 'ميعاد الدوا الساعة 12 بعد الأكل لو سمحتي.': 'موعد الدواء الساعة 12 بعد الأكل لو سمحتِ.',
  'الأتوبيس بيتحرك 9 ونرجع 1. مع كل فصل مدرستين.': 'تتحرك الحافلة 9 ونعود 1. مع كل فصل معلمتان.', 'حفلة نص السنة': 'حفل منتصف العام', 'كل فصل بيقدم فقرة، وأهلاً بالأهل كلهم.': 'يقدم كل فصل فقرة، وأهلًا بجميع الأهالي.', 'ساعدت زميلتها تلم الألعاب': 'ساعدت زميلتها في ترتيب الألعاب', 'النباتات حوالينا': 'النباتات من حولنا', 'وسايل المواصلات': 'وسائل المواصلات',
  'تقرير نص الترم': 'تقرير منتصف الفصل', 'بتحكي قصص كاملة وبتستنى دورها، وبقت بتعرف أغلب الحروف.': 'تحكي قصصًا كاملة وتنتظر دورها، وأصبحت تعرف معظم الحروف.', 'هنشتغل على كتابة اسمها والقص على خط.': 'سنعمل على كتابة اسمها والقص على خط.', 'مر علينا': 'زيارة', 'عايزة تشوف الفصول الأول': 'ترغب في رؤية الفصول أولًا', 'نقطتين': 'نقطتان', 'ترشيح': 'توصية', 'مامته': 'والدته',
};

// التجربة بتفتح دايماً الساعة 11:05 الصبح في يوم شغل
function demoClock() {
  let d = U.local(Date.now(), TZ).day; while ([5, 6].includes(U.weekday(d))) d = U.addDays(d, -1);
  const start = Date.parse(U.instant(d, '11:05', TZ)), real = Date.now(); return () => start + (Date.now() - real);
}

function reset(db, now) {
  R = 7;
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((t) => t.name);
  db.exec('PRAGMA foreign_keys = OFF; BEGIN');
  // جلسة التجربة بتفضل شغالة لأن أرقام الحسابات ثابتة
  for (const t of tables) if (!['sessions', 'kv', 'push_subs'].includes(t)) db.exec(`DELETE FROM ${t}`);
  db.exec("DELETE FROM kv WHERE k != 'vapid'");
  const cache = new Map(), q = (s) => { let p = cache.get(s); if (!p) cache.set(s, p = db.prepare(s)); return p; };
  for (const [i, s] of [EG, SA].entries()) nursery(q, s, i + 1, now);
  db.exec('COMMIT; PRAGMA foreign_keys = ON');
}

function nursery(q, S, nid, now) {
  const say = (v) => (S.country === 'SA' && typeof v === 'string' ? SAUDI[v] || v : v);
  const ins = (t, o) => Number(q(`INSERT INTO ${t} (${Object.keys(o).join(',')}) VALUES (${Object.keys(o).map(() => '?').join(',')})`).run(...Object.values(o).map(say)).lastInsertRowid);
  const L = U.local(now, TZ), D = L.day, M = L.month, at = (d, t) => U.instant(d, t, TZ), clip = (d) => (d > D ? D : d), work = []; for (let i = 1; work.length < 30; i++) { const x = U.addDays(D, -i); if (![5, 6].includes(U.weekday(x))) work.push(x); }
  let tel = 10000000 + nid * 1000; const phone = () => `${S.dial}${String(tel++).slice(-8).padStart(S.country === 'EG' ? 8 : 7, '0').slice(S.country === 'EG' ? 0 : 1)}`;
  ins('nurseries', { id: nid, name: S.name, country: S.country, settings: JSON.stringify({ motto: S.motto, pay_info: S.pay, fever: 37.8, ...(nid === 1 ? { approve_posts: 1 } : {}) }), secret: 'demo-secret', created_at: at(U.addDays(D, -300), '09:00') });
  install(q, nid); const skills = q('SELECT id, area FROM skills WHERE nursery_id = ? ORDER BY sort').all(nid);
  const plans = S.plans.map(([name, a]) => ins('plans', { nursery_id: nid, name, amount: a * 100 }));
  const user = (name, role, job = '', salary = 0, gender = 'f') => ins('users', { nursery_id: nid, name, phone: phone(), role, job, salary: salary * 100, gender, hired: role === 'parent' ? null : U.addDays(D, -400), pass: 'demo', seen_at: at(D, '08:00') });
  const [boss, acc, rec] = S.staff.map(([n, r, j, s]) => user(n, r, j, s)), staff = [boss, acc, rec];
  const pic = (file, uid, kind, ref) => { const b = fs.readFileSync(path.join(__dirname, 'public', 'img', `${file}.jpg`)); return ins('files', { nursery_id: nid, user_id: uid, kind, ref, mime: 'image/jpeg', size: b.length, data: b, at: at(D, '09:00') }); };
  const rooms = S.rooms.map(([name, p, color, a, b, t], i) => { const id = ins('rooms', { nursery_id: nid, name, pic: p, color, capacity: S.per + (i % 2 ? 2 : 0), ratio: i < 4 ? 14 : 7, age_from: a, age_to: b }); const ts = t.map((x, j) => { const u = user(x, 'teacher', j ? 'مساعدة' : 'مدرسة الفصل', j ? 5500 : 7500); staff.push(u); ins('room_staff', { room_id: id, user_id: u, lead: j ? 0 : 1 }); return u; }); return { id, name, a, b, t: ts }; });

  // ---------- الأطفال وأهاليهم ----------
  const kids = [], fam = [], guard = (c, u, relation, main) => ins('guardians', { child_id: c, user_id: u, relation, main, can_pickup: 1, sees_fees: 1 });
  const kid = (name, gender, room, months, plan, x = {}) => { const k = { id: ins('children', { nursery_id: nid, name, gender, birth: U.addDays(D, -Math.round(months * 30.44) - Math.floor(rnd() * 25)), room_id: room.id, plan_id: plans[plan], joined: U.addDays(D, -150 - Math.floor(rnd() * 120)), photo_ok: 1, group_ok: 1, ...x }), name, room, months, gender }; kids.push(k); return k; };
  const H = S.hero, hero = kid(H.girl, 'f', rooms[0], 52, 0, { food: 'مش بتحب الطماطم', docs: JSON.stringify({ birth: 1, vaccines: 1, ids: 1, photos: 1 }) }), hb = kid(H.boy, 'm', rooms.at(-1), 21, 0), mum = user(H.mother, 'parent'), dad = user(H.father, 'parent', '', 0, 'm');
  for (const k of [hero, hb]) { guard(k.id, mum, 'mother', 1); guard(k.id, dad, 'father', 0); } fam.push([hero, hb]);
  let used = new Set([H.girl, H.boy]), prev = null;
  for (const [ri, room] of rooms.entries()) for (let i = kids.filter((k) => k.room === room).length; i < S.per; i++) {
    const g = rnd() < 0.5 ? 'f' : 'm'; let name, father = pick(S.fathers); const sib = prev && rnd() < 0.12;
    if (sib) father = prev.father; do { name = `${pick(g === 'f' ? S.girls : S.boys)} ${father}`; if (used.has(name)) { if (!sib) father = pick(S.fathers); else father = prev.father; } } while (used.has(name)); used.add(name);
    const months = room.a + 2 + Math.floor(rnd() * (room.b - room.a - 3)), al = rnd() < 0.09 ? [pick(['egg', 'milk', 'nuts', 'fish', 'berry'])] : [];
    const k = kid(name, g, room, months, rnd() < 0.72 ? 0 : S.plans.length > 2 && rnd() < 0.5 ? 2 : 1, { allergies: JSON.stringify(al), health: rnd() < 0.05 ? 'حساسية صدر خفيفة، البخاخة في شنطته' : '', group_ok: rnd() < 0.92 ? 1 : 0, docs: JSON.stringify(rnd() < 0.8 ? { birth: 1, vaccines: 1, ids: 1, photos: 1, contract: 1 } : { birth: 1, ids: 1 }), ...(rnd() < 0.05 ? { disc_kind: 'pct', disc: 1500, disc_why: 'ابن موظفة' } : {}) });
    if (sib) { guard(k.id, prev.mum, 'mother', 1); if (prev.dad) guard(k.id, prev.dad, 'father', 0); fam.push([prev.k, k]); prev = null; }
    else { const m = user(`${pick(S.mothers)} ${pick(S.fathers)}`, 'parent'), f = rnd() < 0.5 ? user(S.country === 'EG' ? `${father} ${pick(S.fathers)}` : `${pick(S.boys)} ${father}`, 'parent', '', 0, 'm') : null; guard(k.id, m, 'mother', 1); if (f) guard(k.id, f, 'father', 0); prev = { k, father, mum: m, dad: f }; }
  }
  const sibs = new Set(fam.map(([, b]) => b.id));

  // ---------- التحصيل: 6 شهور، والشهر الحالي فيه اللي دفع واللي لسه واللي اتأخر ----------
  let no = 0; const pay = (k, inv, amount, day, method) => { const p = ins('payments', { nursery_id: nid, child_id: k.id, amount, method, status: 'ok', receipt: ++no, ref: method === 'cash' ? '' : String(400000 + no * 37), at: at(day, `${String(8 + (no % 3)).padStart(2, '0')}:${String(10 + (no * 7) % 50)}`), day, by_id: acc }); ins('pay_items', { payment_id: p, invoice_id: inv, amount }); };
  const others = kids.filter((k) => k !== hero && k !== hb), nLate = Math.max(3, Math.round(kids.length * 0.06)), nDue = Math.round(kids.length * 0.11), late = others.filter((_, i) => i % 13 === 4).slice(0, nLate), due = others.filter((k, i) => i % 7 === 2 && !late.includes(k)).slice(0, nDue);
  for (let mi = -5; mi <= 0; mi++) { const m = U.addMonths(M, mi); const todo = [];
    for (const k of kids) {
      const c = q('SELECT * FROM children WHERE id = ?').get(k.id), p = q('SELECT * FROM plans WHERE id = ?').get(c.plan_id); let d = 0; const why = []; if (c.disc_kind === 'pct') { d += p.amount * c.disc / 10000; why.push(c.disc_why); } if (sibs.has(k.id)) { d += p.amount * 0.1; why.push('خصم الإخوات'); } d = Math.round(d);
      const li = late.indexOf(k), open = mi === 0 && (li >= 0 || due.includes(k)), old = mi === -1 && li === 0; let dd = `${m}-05`; if (mi === 0 && li >= 0) dd = U.addDays(D, -(li === 0 ? 14 : 12 - li)); else if (mi === 0 && due.includes(k)) dd = U.addDays(D, 3);
      const i = ins('invoices', { nursery_id: nid, child_id: k.id, month: m, title: p.name, amount: p.amount, discount: d, why: why.join(' + '), due: dd, created_at: at(`${m}-01`, '08:00') });
      if (!open && !old) todo.push([k, i, p.amount - d, mi === 0 ? null : `${m}-${String(1 + Math.floor(rnd() * 9)).padStart(2, '0')}`]); else if (li === 2) pay(k, i, 100000 * (nid === 1 ? 1 : 0.5), clip(`${m}-06`), 'cash');
    }
    // دفعات الشهر الحالي موزعة لحد النهارده
    const today = Number(D.slice(8)); todo.forEach((t, i) => { if (!t[3]) t[3] = `${m}-${String(Math.max(1, i % 12 === 0 ? today : Math.min(today, 1 + (i % 9)))).padStart(2, '0')}`; }); todo.sort((a, b) => a[3].localeCompare(b[3])); for (const [k, i, a, d] of todo) pay(k, i, a, d, pick(S.methods));
  }
  q('UPDATE nurseries SET receipt_seq = ? WHERE id = ?').run(no, nid);
  const claimK = due[0], ck = q('SELECT user_id u FROM guardians WHERE child_id = ? AND main = 1').get(claimK.id).u, left = q('SELECT amount - discount l FROM invoices WHERE child_id = ? AND month = ?').get(claimK.id, M).l;
  ins('payments', { nursery_id: nid, child_id: claimK.id, amount: left, method: S.methods.at(-1) === 'cash' ? 'bank' : S.methods[3], ref: '7719204', status: 'claimed', at: at(D, '09:41'), day: D, by_id: ck });
  ins('reminders', { nursery_id: nid, child_id: late[0].id, by_id: acc, at: at(U.addDays(D, -6), '12:00'), amount: 700000 });
  const kEx = nid === 1 ? 1 : 0.5; for (let mi = -5; mi <= 0; mi++) for (const [cat, a, d] of [['rent', 45000, '01'], ['food', 18500 + mi * 400, '03'], ['bills', 6200 + mi * 150, '08'], ['supplies', 4800 + ((mi + 6) % 3) * 900, '12'], ['salaries', 96000, '27'], ['repairs', mi % 2 ? 2200 : 0, '15']]) { const day = `${U.addMonths(M, mi)}-${d}`; if (a && day <= D) ins('expenses', { nursery_id: nid, day, cat, amount: Math.round(a * kEx) * 100, note: '', by_id: acc }); }

  // ---------- الحضور ----------
  const away = kids.filter((k, i) => k !== hero && k !== hb && i % 10 === 7);
  for (const d of [...work].reverse()) for (const k of kids) { const x = rnd() < (k.id % 17 === 3 ? 0.25 : 0.06); ins('attendance', { child_id: k.id, day: d, nursery_id: nid, status: x ? 'absent' : 'out', in_at: x ? null : at(d, `08:${String(Math.floor(rnd() * 45)).padStart(2, '0')}`), out_at: x ? null : at(d, `14:${String(10 + Math.floor(rnd() * 45))}`), out_with: x ? null : 'مامته', reason: x ? pick(['تعبان', 'سفر', '']) : '' }); }
  for (const [i, k] of kids.entries()) { if (away.includes(k)) { if (i % 3) ins('attendance', { child_id: k.id, day: D, nursery_id: nid, status: 'absent', reason: i % 2 ? 'عنده برد' : 'سفر', in_by: rec }); continue; } ins('attendance', { child_id: k.id, day: D, nursery_id: nid, status: 'in', in_at: at(D, `08:${String(5 + (i * 11) % 50).padStart(2, '0')}`), in_by: rec, in_with: k === hero ? H.father : '' }); }
  for (const u of staff) for (const d of [D, ...work.slice(0, 22)]) { const x = d === D ? (u === rooms[0].t[1] && nid === 1 ? 'leave' : 'in') : rnd() < 0.04 ? pick(['absent', 'leave']) : 'in'; ins('staff_days', { user_id: u, day: d, nursery_id: nid, status: x, in_at: x === 'in' ? at(d, `07:${String(25 + Math.floor(rnd() * 30))}`) : null, out_at: x === 'in' && d !== D ? at(d, '15:30') : null }); }

  // ---------- يوم الفصول ----------
  const inn = kids.filter((k) => !away.includes(k)), log = (k, d, t, kind, value, note = '', end) => ins('logs', { nursery_id: nid, child_id: k.id, day: d, at: at(d, t), end_at: end ? at(d, end) : null, kind, value, note, by_id: k.room.t[0] });
  for (const [i, k] of inn.entries()) { if (k !== hero) log(k, D, '09:10', 'meal', `breakfast:${['all', 'all', 'most', 'all', 'some'][i % 5]}`); if (i % 2) log(k, D, '08:40', 'mood', ['happy', 'happy', 'calm', 'tired'][i % 4]); if (k.months < 36) log(k, D, '10:05', 'diaper', pick(['wet', 'dirty', 'dry'])); if (k.room === rooms.at(-1) && k !== hb) log(k, D, '10:40', 'nap', 'start'); }
  log(hero, D, '08:15', 'mood', 'happy'); log(hero, D, '09:10', 'meal', 'breakfast:all', 'خلصت الطبق وطلبت خيار تاني'); log(hero, D, '09:50', 'activity', '', 'حكت القصة لزمايلها لوحدها'); log(hero, D, '10:55', 'note', '', 'حكت القصة لزمايلها لوحدها النهارده، وكانت مستنية دورها.');
  log(hb, D, '10:20', 'nap', 'done', '', '10:58');
  for (const [i, d] of work.slice(0, 6).entries()) { log(hero, d, '09:12', 'meal', `breakfast:${i % 3 ? 'all' : 'most'}`); log(hero, d, '12:35', 'meal', `lunch:${i % 2 ? 'most' : 'all'}`); log(hero, d, '13:00', 'nap', 'done', '', `13:${35 + i}`); log(hero, d, '10:30', 'activity', '', ['لعبت بالمكعبات', 'رسمت بيتها', 'زرعت بذرة', 'غنت مع الفصل', 'لعبت في الرمل', 'عدت لحد 14'][i]); }
  const hot = inn.find((k) => k.room === rooms[0] && k.gender === 'm') || inn[3]; log(hot, D, '09:20', 'temp', '37.9', 'هادي وبيشرب مياه');
  const w0 = U.addDays(D, -U.weekday(D)); let fi = 0;
  for (let i = 0; i < 12; i++) { const d = U.addDays(w0, i); if ([5, 6].includes(U.weekday(d))) continue; for (const meal of ['breakfast', 'lunch', 'snack']) { const [body, al] = S.food[fi++ % S.food.length]; ins('menu', { nursery_id: nid, day: d, meal, body, allergens: JSON.stringify(al) }); } }
  const mk = inn.find((k) => k.room === rooms[0] && k !== hero && k !== hot), mp = q('SELECT user_id u FROM guardians WHERE child_id = ? LIMIT 1').get(mk.id).u;
  ins('meds', { nursery_id: nid, child_id: mk.id, name: 'مضاد حيوي', dose: '5 مل', times: '["12:00"]', from_day: U.addDays(D, -2), to_day: U.addDays(D, 3), note: 'بعد الأكل', status: 'approved', by_id: mp, decided_by: boss, at: at(D, '08:00') });
  ins('meds', { nursery_id: nid, child_id: hb.id, name: 'فيتامين د', dose: 'نقطتين', times: '["10:00"]', from_day: D, to_day: U.addDays(D, 20), note: '', status: 'pending', by_id: mum, at: at(D, '08:20') });
  const ik = inn.filter((k) => k.room === rooms[1])[2]; ins('incidents', { nursery_id: nid, child_id: ik.id, at: at(D, '10:10'), place: 'الحديقة', what: 'وقع وهو بيجري، خدش بسيط في الركبة', action: 'غسلنا مكان الخدش وحطينا لزقة، ورجع يلعب', by_id: rooms[1].t[0] });
  for (let i = 0; i < 6; i++) ins('growth', { child_id: hero.id, day: U.addDays(D, -150 + i * 30), height: 100 + i * 0.6, weight: 15.4 + i * 0.25, by_id: rec });

  // ---------- الاستلام ----------
  const per = (k, name, relation, status, x = {}) => ins('persons', { nursery_id: nid, child_id: k.id, name, relation, phone: phone(), status, by_id: mum, at: at(D, '08:30'), ...x });
  per(hero, H.uncle, 'uncle', 'pending', { only_day: D }); per(hero, S.country === 'EG' ? 'سعاد عبد الله' : 'حصة السالم', 'grandma', 'approved', { decided_by: boss }); per(ik, S.country === 'EG' ? 'رأفت حسين' : 'صالح الحربي', 'other', 'blocked', { note: 'قرار من الأم، راجعوا المديرة', decided_by: boss });
  q('UPDATE attendance SET eta = ?, eta_who = ? WHERE child_id = ? AND day = ?').run(at(D, '11:25'), q('SELECT u.name n FROM guardians g JOIN users u ON u.id = g.user_id WHERE g.child_id = ? LIMIT 1').get(inn[8].id).n, inn[8].id, D);

  // ---------- الصور والرسايل والمناسبات ----------
  const post = (room, title, body, area, files, t, status, list, by = room.t[0]) => { const p = ins('posts', { nursery_id: nid, room_id: room.id, title, body, area, status, by_id: by, ok_by: status === 'live' ? boss : null, at: at(...t) }); for (const k of list) ins('post_kids', { post_id: p, child_id: k.id }); for (const f of files) pic(f, by, 'post', p); return p; };
  const inR = (r) => inn.filter((k) => k.room === r && q('SELECT group_ok g FROM children WHERE id = ?').get(k.id).g);
  post(rooms[0], 'يوم اللعبة المفضلة', 'كل طفل جاب لعبته من البيت وحكى لزمايله عنها.', 'speech', ['teddy'], [work[1], '10:40'], 'live', inR(rooms[0]));
  post(rooms[0], 'بنينا مدينة بالمكعبات', 'اشتغلوا مع بعض وقسموا الشوارع على الفرق.', 'social', ['blocks'], [work[0], '11:10'], 'live', inR(rooms[0]));
  const p1 = post(rooms[0], 'لوّنّا حرف الباء', 'اتعرفنا على حرف الباء، وكل طفل لوّن بطة وباب.', 'letters', ['hands', 'paint'], [D, '10:15'], 'live', inR(rooms[0])); for (const u of [mum, dad]) ins('likes', { post_id: p1, user_id: u });
  post(rooms[1], 'الحروف بالخشب', 'ركّبنا أسامينا بالحروف الخشب والصلصال.', 'letters', ['letters'], [D, '10:35'], nid === 1 ? 'wait' : 'live', inR(rooms[1]));
  const msg = (room, uid, body, t, x = {}) => ins('messages', { nursery_id: nid, room, user_id: uid, body, at: at(...t), ...x }), T = rooms[0].t[0];
  msg('all', boss, 'صباح الخير، الأسبوع ده هنبدأ التجهيز لحفلة نص السنة. الفساتين والبدل مش مطلوبة، لبس مريح كفاية.', [work[2], '09:00'], { need_ack: 1 }); msg(`r:${rooms[0].id}`, T, 'محتاجين كوباية زبادي فاضية مع كل طفل بكرة عشان نزرع فيها.', [work[2], '13:00']);
  const cr = `c:${hero.id}`; msg(cr, mum, 'صباح الخير، ليلى نامت متأخر امبارح، ممكن تكون نعسانة شوية.'.replace('ليلى', H.girl.split(' ')[0]), [D, '08:12']); msg(cr, T, 'صباح النور، ولا يهمك. هخليها ترتاح شوية بعد الفطار.', [D, '08:25']); msg(cr, T, 'هي دلوقتي مبسوطة جداً وبتلوّن مع زمايلها.', [D, '10:20']);
  const m2 = q('SELECT user_id u FROM guardians WHERE child_id = ? LIMIT 1').get(mk.id).u; msg(`c:${mk.id}`, m2, 'ميعاد الدوا الساعة 12 بعد الأكل لو سمحتي.', [D, '08:40']);
  const ev = (kind, title, dd, x = {}) => ins('events', { nursery_id: nid, kind, title, day: U.addDays(D, dd), by_id: boss, ...x }), tr = ev('trip', S.trip[0], 9, { time: '09:00', place: S.trip[1], body: 'الأتوبيس بيتحرك 9 ونرجع 1. مع كل فصل مدرستين.', consent: 1, fee: S.trip[2] * 100, rooms: JSON.stringify(rooms.slice(0, 2).map((r) => r.id)) }); ev('party', 'حفلة نص السنة', 16, { time: '11:00', place: 'قاعة الحضانة', body: 'كل فصل بيقدم فقرة، وأهلاً بالأهل كلهم.' }); ev('meeting', 'اجتماع أولياء الأمور', 5, { time: '15:00', place: 'الحضانة' });
  for (const k of kids.filter((k) => rooms.slice(0, 2).includes(k.room) && k !== hero).slice(0, 13)) ins('event_answers', { event_id: tr, child_id: k.id, answer: k.id % 6 ? 'yes' : 'no', by_id: mum, at: at(D, '09:00') });

  // ---------- التعليم والألعاب ----------
  for (const k of kids) for (const [i, s] of skills.entries()) { if (rnd() < 0.25) continue; const p = Math.min(0.95, k.months / 66 - (i % 5) * 0.09); const r = rnd(); ins('assess', { child_id: k.id, skill_id: s.id, level: r < p ? 2 : r < p + 0.25 ? 1 : 0, at: at(work[i % 20], '11:00'), by_id: k.room.t[0] }); }
  const G = ['letters', 'count', 'colors', 'memory', 'shadow', 'trace', 'listen', 'pattern', 'odd', 'bigger'], AB = [...'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'];
  const play = (k, g, d, t, good, items = {}, lv = 2) => ins('plays', { nursery_id: nid, child_id: k.id, game: g, level: lv, good, total: 6, stars: good >= 5 ? 3 : good >= 4 ? 2 : 1, secs: 95 + Math.floor(rnd() * 80), items: JSON.stringify(items), day: d, at: at(d, t), place: 'home' });
  for (const k of kids) if (k === hero || rnd() < 0.6) for (let i = 0; i < (k === hero ? 14 : 4); i++) { const g = G[(i + k.id) % G.length], d = work[i % 9]; let it = {}; if (['letters', 'listen', 'trace'].includes(g)) for (const x of AB.slice((i * 3) % 14, (i * 3) % 14 + 5)) it[x] = [3, 3]; play(k, g, d, `17:${String(10 + i * 3).padStart(2, '0')}`, 3 + Math.floor(rnd() * 4), it); }
  play(hero, 'letters', D, '07:20', 6, { ب: [3, 3], ت: [2, 3] }); ins('stars', { nursery_id: nid, child_id: hero.id, n: 1, why: 'ساعدت زميلتها تلم الألعاب', by_id: T, at: at(D, '10:30') });
  for (const p of ['butterfly', 'cat', 'rainbow']) ins('stickers', { child_id: hero.id, pic: p, at: at(work[3], '18:00') });
  for (const [i, r] of rooms.entries()) ins('weeks', { room_id: r.id, week: w0, theme: ['النباتات حوالينا', 'وسايل المواصلات', 'الحيوانات الأليفة', 'البحر', 'جسمي', 'الألوان'][i], letter: i < 4 ? ['ب', 'ت', 'ا', 'ب'][i] : '', number: [5, 6, 3, 4, 2, 1][i], color: ['green', 'yellow', 'red', 'blue', 'orange', 'red'][i], body: ['الأحد: قصة البذرة. الاثنين: حرف الباء. الثلاثاء: زراعة. الأربعاء: رسم. الخميس: عرض للأهل.', '', '', '', '', ''][i], games: JSON.stringify([['letters', 'trace', 'count'], ['letters', 'count'], ['shadow', 'colors'], ['colors', 'memory'], ['colors'], ['colors']][i]), by_id: r.t[0] });
  ins('reports', { nursery_id: nid, child_id: hero.id, title: 'تقرير نص الترم', good: 'بتحكي قصص كاملة وبتستنى دورها، وبقت بتعرف أغلب الحروف.', next: 'هنشتغل على كتابة اسمها والقص على خط.', data: JSON.stringify({ areas: [], letters: ['ا', 'ب', 'ت', 'ث'], came: 41, away: 2 }), by_id: T, at: at(work[8], '13:00') });

  // ---------- طلبات التقديم والإشعارات ----------
  const leads = [['new', 'تالين', 30, 'فيسبوك', 0], ['new', 'عبد الرحمن', 41, 'ترشيح', 1], ['visit', 'سيلين', 26, 'إنستجرام', 0], ['visit', 'يامن', 50, 'ترشيح', 2], ['wait', 'لمار', 19, 'فيسبوك', 6], ['wait', 'زياد', 22, 'مر علينا', 9], ['joined', 'مكة', 37, 'ترشيح', null], ['lost', 'ساجد', 44, 'فيسبوك', null]];
  for (const [stage, n, m, source, nx] of leads) ins('leads', { nursery_id: nid, child: `${n} ${pick(S.fathers)}`, birth: U.addDays(D, -m * 30), parent: `${pick(S.mothers)} ${pick(S.fathers)}`, phone: phone(), source, stage, next_day: nx === null ? null : U.addDays(D, nx), note: stage === 'visit' ? 'عايزة تشوف الفصول الأول' : '', at: at(work[4], '10:00') });
  const note = (uid, title, body, link, icon, t, child = null) => ins('notes', { nursery_id: nid, user_id: uid, child_id: child, title, body, link, icon, at: at(D, t), pushed: 1 });
  note(mum, `${H.girl} في الحضانة`, 'الوصول 08:05', `#/day/${hero.id}`, 'log-in', '08:05', hero.id); note(mum, `صور جديدة لـ ${H.girl}`, 'لوّنّا حرف الباء', `#/day/${hero.id}`, 'camera', '10:15', hero.id); note(mum, `نجمة جديدة لـ ${H.girl}`, 'ساعدت زميلتها تلم الألعاب', `#/day/${hero.id}`, 'star', '10:30', hero.id);
  note(boss, `حد جديد هيستلم ${H.girl}`, H.uncle, '#/gate', 'shield-alert', '08:30'); note(boss, `بلاغ عن ${ik.name}`, 'خدش بسيط في الركبة', '#/care', 'bandage', '10:12'); note(acc, `تحويل من أهل ${claimK.name}`, 'محتاج تأكيد', '#/fees', 'receipt', '09:41'); note(T, `رسالة من ${H.mother}`, 'صباح الخير', `#/chat/${cr}`, 'message-circle', '08:12');
}
module.exports = { reset, demoClock, EG, SA };
if (require.main === module) { const { open } = require('./db'); reset(open(), demoClock()()); console.log('تم'); }
