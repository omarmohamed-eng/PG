/* المساعد الصوتي: اتكلم بالعربي والتطبيق يعمل الحاجة بدالك
   المتدرب: "أكلت 2 بيض و100 جرام شوفان في الفطار"، "شربت 3 كوبايات مية"، "وزني 81"، "نمت 7 ساعات"
   المدرب: "ابعت لفهد شد حيلك النهارده"، "افتح نورة"، "مهامي"
   المالك: "مين اشتراكه بيخلص الأسبوع ده"، "دخل كام النهارده"، "ابعت لسلطان ..." */
const VNUM = { واحد: 1, واحده: 1, وحده: 1, اتنين: 2, اثنين: 2, اتنان: 2, تنين: 2, تلاته: 3, ثلاثه: 3, تلات: 3, ثلاث: 3, اربعه: 4, اربع: 4, خمسه: 5, خمس: 5, سته: 6, ست: 6, سبعه: 7, سبع: 7,
  تمانيه: 8, ثمانيه: 8, تمن: 8, تسعه: 9, تسع: 9, عشره: 10, عشر: 10, حداشر: 11, اتناشر: 12, خمستاشر: 15, عشرين: 20, تلاتين: 30, اربعين: 40, خمسين: 50, ميتين: 200, تلتميه: 300, ربعميه: 400, خمسميه: 500, نص: 0.5, ربع: 0.25 };
const vnorm = (s) => String(s || '').replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .replace(/[،,؟?!.]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const vnumIn = (s) => { const m = /(\d+(?:[.,]\d+)?)/.exec(s); if (m) return Number(m[1].replace(',', '.')); for (const w of s.split(' ')) if (VNUM[w] != null) return VNUM[w]; return null; };
const VMEAL = [[/فطار|فطور|فطرت|الصبح/, 'breakfast'], [/غدا|اتغديت|الضهر/, 'lunch'], [/عشا|اتعشيت|بالليل/, 'dinner'], [/سناك|تصبيره|بين الوجبات/, 'snack']];
const mealNow = () => { const h = new Date().getHours(); return h < 11 ? 'breakfast' : h < 17 ? 'lunch' : h < 21 ? 'dinner' : 'snack'; };
let VFOODS = null;
function foodIndex() {
  if (VFOODS) return VFOODS;
  VFOODS = FOODS.map((f) => ({ f, k: vnorm(f.ar).replace(/\(.*?\)/g, '').trim(), e: f.en.toLowerCase() })).sort((a, b) => b.k.length - a.k.length);
  return VFOODS;
}
/* يطلع الأصناف من جملة زي "2 بيض و100 جرام شوفان ورغيف بلدي" */
const VSYN = { 'ارز': 'رز', 'دجاج': 'فراخ', 'فرخه': 'فراخ', 'حليب': 'لبن', 'جبنه': 'جبنه', 'بيضه': 'بيض', 'بيضات': 'بيض', 'موزه': 'موز', 'موزات': 'موز', 'تفاحه': 'تفاح', 'تفاحات': 'تفاح', 'خبز': 'عيش' };
// الصنف الافتراضي لما الكلمة تكون عامة
const VDEF = { 'فراخ': 'صدر فراخ مشوي', 'رز': 'رز ابيض مطبوخ', 'بيض': 'بيضه مسلوقه', 'لبن': 'لبن كامل الدسم', 'عيش': 'عيش بلدي', 'تونه': 'تونه', 'شوفان': 'شوفان', 'بروتين': 'واي بروتين', 'واي': 'واي بروتين' };
function findFood(name) {
  const words = name.split(' ').filter((w) => w.length >= 2 && !/^ال(غدا|عشا|فطار|فطور)/.test(w));
  const alt = words.map((w) => { const b = w.replace(/^(ال|بال)(?=..)/, ''); return VSYN[w] || VSYN[b] || b; });
  const n = alt.join(' '), idx = foodIndex();
  if (!n) return null;
  if (VDEF[n]) { const d = idx.find((x) => x.k === VDEF[n]) || idx.find((x) => x.k.startsWith(VDEF[n])); if (d) return d; }
  const exact = idx.find((x) => x.k === n); if (exact) return exact;
  let best = null, bs = 0;
  for (const x of idx) {
    const kw = x.k.split(' ').map((k) => k.replace(/^(ال|بال)(?=..)/, '')); let sc = 0;
    alt.forEach((w, i) => { if (kw[0] === w) sc += 3; else if (kw[0].startsWith(w) && w.length >= 3) sc += 2; else if (kw.includes(w)) sc += 1.5; else if (w.length >= 3 && kw.some((k) => k.startsWith(w))) sc += 1; });
    sc -= Math.max(0, kw.length - alt.length) * 0.1;
    if (sc > bs) { best = x; bs = sc; }
  }
  return bs >= 1 ? best : null;
}
function parseFoods(t) {
  const body = t.replace(/^(انا )?(اكلت|كلت|اكلنا|فطرت|اتغديت|اتعشيت|شربت|شربنا|سجل|سجلي|ضيف|اضف)( لي)? /, '').replace(/ (في|علي|ع) (ال)?(فطار|فطور|غدا|غداء|عشا|عشاء|سناك)(?=\s|$).*$/, '').replace(/ (فطار|فطور|غدا|غداء|عشا|عشاء)$/, '');
  const out = [];
  for (let chunk of body.split(/ و(?!احد|احده|نص|ربع)(?=\S)| مع | و /)) {
    chunk = chunk.trim(); if (!chunk) continue;
    // المثنى: بيضتين، رغيفين، كوبايتين
    chunk = chunk.split(' ').map((w) => { const m = /^(.{2,}?)(تين|ين)$/.exec(w); if (m && !VNUM[w] && /^(بيض|رغيف|كوباي|موز|تفاح|علب|معلق|شريح|قطع|حب)/.test(m[1])) return '2 ' + (m[2] === 'تين' ? m[1] + 'ه' : m[1]); return w; }).join(' ');
    let qty = vnumIn(chunk), grams = null;
    if (qty != null && /جرام|جم|غرام|g\b/.test(chunk)) grams = qty;
    if (/كيلو/.test(chunk)) grams = (qty || 1) * 1000;
    const name = chunk.replace(/\d+(?:[.,]\d+)?/g, '').split(' ').filter((w) => VNUM[w] == null && !/^(جرام|جم|غرام|كيلو|حبه|حبات|حبايات|رغيف|ارغفه|كوبايه|كوبايات|كوب|معلقه|معالق|طبق|علبه|علب|قطعه|قطع|شريحه|شرايح|ال|من|في|سكوب|كاس)$/.test(w)).join(' ').trim();
    if (!name) continue;
    const hit = findFood(name);
    if (!hit) { out.push({ miss: name }); continue; }
    const f = hit.f;
    if (grams == null) grams = Math.round((qty || 1) * f.uG);
    out.push({ food_id: f.id, grams: Math.max(1, Math.round(grams)), f });
  }
  return out;
}
const vfind = (list, t) => { const n = vnorm(t); return list.map((x) => ({ x, k: vnorm(x.name) })).find(({ k }) => n.includes(k) || n.includes(k.split(' ')[0]))?.x; };

async function voiceIntent(raw) {
  const t = vnorm(raw), role = state.me.role;
  const go = (h, say) => ({ say, run: () => { location.hash = h; } });
  // تنقّل عام
  const nav = [[/موسيق|اغاني|اغنيه|بلاي ?ليست/, '#/music', 'موسيقى التمرين'], [/عروض|عرض|خصم/, '#/offers', 'العروض'], [/شكو|شكاوي/, '#/complaints', 'الشكاوى'], [/مكتبه|تمارين متحركه/, '#/library', 'مكتبة التمارين'],
    [/رسايل|رسائل|شات|محادث/, '#/chat', 'الرسايل'], [/تنبيهات|اشعارات/, '#/inbox', 'التنبيهات'], [/حاسب|حاسبه/, '#/calc', 'الحاسبات'], [/زحمه|زحمة/, '#/crowd', 'زحمة الصالة']];
  if (role === 'member') {
    nav.push([/برنامج جاهز|برامج/, '#/programs', 'البرامج الجاهزة'], [/وصف|وصفات|اكله صحيه/, '#/recipes', 'الوصفات'], [/عادات|مكملات|مكمل/, '#/habits', 'عاداتي اليومية'], [/اشتراكي|جدد|تجديد/, '#/plan', 'اشتراكي'], [/نظامي|اكلي|الاكل/, '#/diet', 'نظامي الغذائي'], [/صور|قبل وبعد/, '#/photos', 'صور التقدم'], [/قوه|ارقامي|رسم/, '#/strength', 'تقدم القوة']);
    // ميه
    if (/(مي|ميه|مياه|ماي|مايه)\b/.test(t) && /شربت|كوب|كاس|كوبايه|كوبايات|سجل/.test(t)) {
      const n = Math.max(1, Math.min(10, Math.round(vnumIn(t) || 1)));
      return { say: L(`هسجّل ${n} كوبايات مية`, `Log ${n} glasses of water`), run: async () => { for (let i = 0; i < n; i++) await api('/member/water', 'POST', { delta: 1 }); toast(L('اتسجلت المية 💧', 'Water logged 💧')); route(); } };
    }
    // وزن
    if (/وزني|وزنت|وزن/.test(t) && vnumIn(t) > 25) {
      const w = vnumIn(t);
      return { say: L(`هسجّل وزنك ${w} كيلو`, `Log your weight: ${w} kg`), run: () => act(() => api(`/members/${state.me.id}/progress`, 'POST', { weight: w }), 'اتسجل الوزن') };
    }
    // نوم وخطوات ومكملات
    if (/نمت/.test(t) && vnumIn(t)) { const v = vnumIn(t); return { say: L(`هسجّل نومك ${v} ساعات`, `Log ${v} hours of sleep`), run: () => act(() => api('/member/habits', 'POST', { key: 'sleep', value: v }), 'اتسجل') }; }
    if (/خطو|مشيت/.test(t) && vnumIn(t)) { let v = vnumIn(t); if (v > 100) v = Math.round(v / 100) / 10; return { say: L(`هسجّل ${v} ألف خطوة`, `Log ${v}k steps`), run: () => act(() => api('/member/habits', 'POST', { key: 'steps', value: v }), 'اتسجل') }; }
    const supp = [['كرياتين', 'creatine'], ['واي|بروتين', 'whey'], ['فيتامين د', 'vitd'], ['اوميجا', 'omega'], ['ملتي', 'multi'], ['ماغنسيوم|مغنيسيوم', 'magnesium']].find(([re]) => new RegExp(re).test(t));
    if (supp && /خدت|اخدت|شربت|سجل/.test(t) && !/جرام/.test(t)) return { say: L('هعلّم إنك خدته النهارده', 'Mark it taken today'), run: () => act(() => api('/member/habits', 'POST', { key: supp[1], value: 1 }), 'اتسجل') };
    // حضور
    if (/حضور|سجل دخولي|انا في الصاله|وصلت الصاله/.test(t)) return { say: L('هسجّل حضورك', 'Check you in'), run: () => act(() => api('/member/checkin', 'POST'), 'تم تسجيل حضورك، تمرين موفق') };
    // رسالة للمدرب
    const cm = /(قول|ابعت|اكتب|بلغ)( لل?| ل)?(كابتن|مدرب|المدرب|الكابتن|مدربي)( ان)? (.+)/.exec(t);
    if (cm) { const home = await api('/member/home'); if (home.coach) { const msg = raw.split(/(?:كابتن|مدرب|المدرب|الكابتن|مدربي)/).slice(1).join(' ').replace(/^\s*(إن|ان)\s+/, '').trim(); return { say: L(`هبعت لمدربك: "${msg}"`, `Send to your coach: "${msg}"`), run: () => act(() => api('/chat/' + home.coach.id, 'POST', { body: msg }), 'اتبعتت') }; } }
    // تمرين
    if (/تمرين سريع|عشر دقايق|10 دقايق|ربع ساعه/.test(t)) return go(/بطن/.test(t) ? '#/quick/abs10' : /رجل/.test(t) ? '#/quick/legs15' : '#/quick', L('هفتحلك التمارين السريعة', 'Opening quick workouts'));
    if (/ابدا|يلا|ابتدي/.test(t) && /تمرين/.test(t)) {
      const home = await api('/member/home'), w = home.workouts.find((x) => x.day === todayName());
      return w ? go('#/session/' + w.id, L(`هنبدأ ${w.title}`, `Starting ${tr(w.title)}`)) : go('#/quick', L('مفيش تمرين النهارده في برنامجك، خد تمرين سريع', 'No workout today, try a quick one'));
    }
    // أكل
    if (/اكلت|كلت|فطرت|اتغديت|اتعشيت|جرام|بيض|فراخ|شوفان|رز|عيش|رغيف|موز|تونه|زبادي/.test(t)) {
      const items = parseFoods(t), ok = items.filter((x) => x.food_id), miss = items.filter((x) => x.miss);
      const meal = VMEAL.find(([re]) => re.test(t))?.[1] || mealNow();
      if (ok.length) {
        const kcal = ok.reduce((a, x) => a + (x.f.kcal * x.grams) / 100, 0);
        return { say: L(`هسجّل في ${mealName(meal)}: `, `Log to ${mealName(meal)}: `) + ok.map((x) => `${qty(x.food_id, x.grams).replace(/<[^>]+>/g, "")} ${L(x.f.ar, x.f.en)}`).join(L('، ', ', ')) + ` (${Math.round(kcal)} ${L('سعر', 'kcal')})` + (miss.length ? L(` · ما لقيتش: ${miss.map((m) => m.miss).join('، ')}`, ` · not found: ${miss.map((m) => m.miss).join(', ')}`) : ''),
          run: () => act(() => api('/member/food/bulk', 'POST', { meal, items: ok.map(({ food_id, grams }) => ({ food_id, grams })), source: 'voice' }), 'اتسجل الأكل') };
      }
    }
  }
  if (role === 'coach' || role === 'owner') {
    nav.push([/فريق|المدربين/, role === 'owner' ? '#/team' : '#/', 'الفريق'], [/التزام|غايب|مين مش ملتزم/, '#/board', 'متابعة الالتزام'], [/مهام|مهامي/, '#/', 'مهامك النهارده'], [/ابعت تنبيه|حمله|اعلان/, '#/notify', 'التنبيهات والعروض']);
    const people = role === 'owner' ? [...(await api('/members')).map((m) => ({ ...m, kind: 'member' })), ...(await api('/coaches')).map((c) => ({ ...c, kind: 'coach' }))] : (await api('/coach/dashboard')).members.map((m) => ({ ...m, kind: 'member' }));
    // رسالة لشخص
    const sm = /^(ابعت|قول|اكتب|بلغ)( رساله)? (ل|لل)?(\S+)(.*)$/.exec(t);
    if (sm && !/تنبيه|لكل|للكل/.test(t)) {
      const p = vfind(people, sm[4]) || vfind(people, sm[4] + sm[5]);
      if (p) { const msg = raw.trim().split(/\s+/).slice(1).join(' ').replace(new RegExp('^(رسالة\\s+)?ل?' + first(p.name).replace(/[.*+?^${}()|[\]\\]/g, '') + '\\s*'), '').replace(/^(إن|ان)\s+/, '').trim();
        if (msg) return { say: L(`هبعت لـ ${p.name}: "${msg}"`, `Send to ${p.name}: "${msg}"`), run: () => act(() => api('/chat/' + p.id, 'POST', { body: msg }), 'اتبعتت') }; }
    }
    // تنبيه لكل المتدربين
    const bc = /(ابعت|اعمل) (تنبيه|اشعار|رساله) (لكل|للكل|لجميع)( ال)?(متدربين|متدربيني|اعضاء|الاعضاء|المشتركين)? ?(.*)/.exec(t);
    if (bc && bc[6]) { const msg = raw.split(/(?:متدربيني|المتدربين|متدربين|الأعضاء|الاعضاء|اعضاء|المشتركين|للكل|لكل)/).slice(1).join(' ').trim() || bc[6];
      return { say: L(`هبعت تنبيه لكل ${role === 'coach' ? 'متدربينك' : 'الأعضاء'}: "${msg}"`, `Notify all ${role === 'coach' ? 'your trainees' : 'members'}: "${msg}"`), run: () => act(() => api('/campaigns', 'POST', { title: msg.slice(0, 80), body: '', segment: 'all' }), 'اتبعت التنبيه') }; }
    if (role === 'owner') {
      if (/(يخلص|بيخلص|هيخلص|ينتهي|قرب)/.test(t) && /اشتراك/.test(t)) {
        const days = /شهر/.test(t) ? 30 : /بكره/.test(t) ? 1 : 7, r = await api('/campaigns/preview', 'POST', { segment: 'ending', days });
        return { say: L(`${r.count} عضو اشتراكهم بيخلص خلال ${days} يوم. أفتحلك شاشة التنبيهات عشان تبعتلهم عرض؟`, `${r.count} members end within ${days} days. Open notifications to send them an offer?`), run: () => { location.hash = '#/notify/ending'; } };
      }
      if (/(دخل|حضر|جه|جم|حضور).*(النهارده|انهارده|اليوم)|كام واحد (في|ف) الصاله/.test(t)) {
        const d = await api('/owner/dashboard');
        return { say: L(`النهارده دخل ${d.checkins_today} عضو، وعندك ${d.active} اشتراك ساري`, `${d.checkins_today} check-ins today, ${d.active} active plans`), run: () => { location.hash = '#/attendance'; } };
      }
      if (/دخل(ي)? الشهر|ايراد|فلوس الشهر/.test(t)) { const d = await api('/owner/dashboard'); return { say: L(`دخل الشهر لحد دلوقتي ${n(d.revenue_month)} ${state.gym.currency}`, `Revenue this month: ${n(d.revenue_month)}`), run: () => { location.hash = '#/money'; } }; }
      const ci = /سجل (حضور|دخول) (.+)/.exec(t);
      if (ci) { const p = vfind(people.filter((x) => x.kind === 'member'), ci[2]); if (p) return { say: L(`هسجّل حضور ${p.name}`, `Check in ${p.name}`), run: () => act(() => api(`/members/${p.id}/checkin`, 'POST'), 'تم تسجيل الحضور') }; }
    }
    const op = /^(افتح|وريني|ورني|شوف) (ملف )?(.+)$/.exec(t);
    if (op) { const p = vfind(people.filter((x) => x.kind === 'member'), op[3]); if (p) return go('#/member/' + p.id, L(`هفتح ملف ${p.name}`, `Opening ${p.name}`)); }
  }
  const nv = nav.find(([re]) => re.test(t));
  if (nv) return go(nv[1], L(`هفتح ${nv[2]}`, `Opening ${tr(nv[2])}`));
  return null;
}

const VEX = {
  member: ['أكلت 2 بيض و100 جرام شوفان في الفطار', 'شربت 3 كوبايات مية', 'وزني 81', 'نمت 7 ساعات', 'خدت كرياتين', 'ابدأ تمرين النهارده', 'قول للكابتن إني هتأخر نص ساعة', 'افتح الموسيقى'],
  coach: ['ابعت لفهد شد حيلك النهارده', 'افتح نورة', 'ابعت تنبيه لكل متدربيني بكرة تمرين رجل', 'مين مش ملتزم', 'افتح المكتبة'],
  owner: ['مين اشتراكه بيخلص الأسبوع ده', 'دخل كام واحد النهارده', 'دخل الشهر كام', 'ابعت لسلطان قابلني بعد الحصة', 'سجل حضور فهد', 'افتح الشكاوى'],
};
const EX_EN = {
  member: ['I ate 2 eggs and 100 g oats for breakfast', 'I drank 3 glasses of water', 'My weight is 81', 'I slept 7 hours', 'Took creatine', "Start today's workout", "Tell my coach I'll be 30 min late", 'Open music'],
  coach: ['Send Fahad: push hard today', 'Open Noura', 'Notify all my trainees: legs tomorrow', "Who isn't on track", 'Open the library'],
  owner: ['Whose plan ends this week', 'How many checked in today', "This month's revenue", 'Send Sultan: see me after class', 'Check in Fahad', 'Open complaints'],
};
/* محرك التعرّف على الكلام: جوه التطبيق (أندرويد) بالبلجن، وفي المتصفح بالـ Web Speech */
function speechEngine() {
  const plug = NATIVE ? NP.SpeechRecognition : null;
  if (plug) return { kind: 'native', async listen(onPartial) {
    const p = await plug.checkPermissions().catch(() => ({})); if (p.speechRecognition !== 'granted') { const r = await plug.requestPermissions(); if (r.speechRecognition !== 'granted') throw new Error('perm'); }
    // على أندرويد بنستخدم شاشة جوجل للكلام: أدق وبترجع الجملة كاملة
    const r = await plug.start({ language: lang === 'en' ? 'en-US' : 'ar-EG', maxResults: 1, partialResults: false, popup: true });
    return r?.matches?.[0] || '';
  }, stop: () => plug.stop().catch(() => {}) };
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return null;
  let rec = null;
  return { kind: 'web', listen(onPartial) { return new Promise((res, rej) => {
    rec = new SR(); rec.lang = lang === 'en' ? 'en-US' : 'ar-EG'; rec.interimResults = true; rec.maxAlternatives = 1;
    let final = '';
    rec.onresult = (e) => { let s = ''; for (const r of e.results) { s += r[0].transcript; if (r.isFinal) final = s; } onPartial?.(s); if (!final) final = ''; rec._last = s; };
    rec.onerror = (e) => rej(new Error(e.error)); rec.onend = () => res(final || rec._last || '');
    rec.start();
  }); }, stop: () => rec?.stop() };
}
function speak(txt) {
  try { if (!window.speechSynthesis || localStorage.getItem('gym-speak') === '0') return; const u = new SpeechSynthesisUtterance(txt.replace(/<[^>]+>/g, '')); u.lang = lang === 'en' ? 'en-US' : 'ar-SA'; u.rate = 1.05; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { /* مفيش صوت */ }
}
async function voiceSheet() {
  const role = state.me.role, eng = speechEngine(), ex = (lang === 'en' ? EX_EN : VEX)[role];
  const el = sheet(`<div class="vs"><button class="ibtn vs-x" data-x>${icon('x', 18)}</button>
    <button class="vs-mic" id="vmic" ${eng ? '' : 'disabled'}>${icon('mic', 38)}<i></i><i></i></button>
    <p class="vs-said" id="vsaid">${eng ? L('اضغط على المايك واتكلم', 'Tap the mic and speak') : L('الصوت مش متاح في المتصفح ده، اكتب الأمر تحت', 'Voice is not available in this browser, type the command below')}</p>
    <div class="vs-ans" id="vans" hidden></div>
    <form id="vform" class="vs-type"><input id="vtxt" placeholder="${L('أو اكتب الأمر هنا…', 'Or type the command…')}" autocomplete="off"><button class="btn sm">${icon('send-horizontal', 16)}</button></form>
    <div class="vs-ex"><small>${L('جرّب تقول', 'Try saying')}</small>${ex.map((x) => `<button type="button" class="chip" data-vx="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>`);
  el.classList.add('vsheet');
  const said = $('#vsaid', el), ans = $('#vans', el), mic = $('#vmic', el);
  const handle = async (txt) => {
    said.textContent = txt ? `"${txt}"` : L('ما سمعتش حاجة، جرّب تاني', "Didn't catch that, try again");
    if (!txt) return;
    ans.hidden = false; ans.innerHTML = `<span class="spin"></span>`;
    try {
      const it = await voiceIntent(txt);
      if (!it) { ans.innerHTML = `<p>${L('مش فاهم الأمر ده لسه. جرّب واحد من الأمثلة تحت.', "I don't understand that yet. Try one of the examples below.")}</p>`; speak(L('مش فاهم، جرّب تاني', 'Sorry, try again')); return; }
      ans.innerHTML = `<p>${esc(it.say)}</p><div class="actions"><button class="btn" id="vok">${icon('check', 16)} ${L('تمام، نفّذ', 'Do it')}</button><button class="btn line" data-x>${L('إلغاء', 'Cancel')}</button></div>`;
      speak(it.say);
      $('#vok', el).onclick = async () => { closeModal(); await it.run(); native.ok(); };
    } catch (e) { ans.innerHTML = `<p>${esc(e.message)}</p>`; }
  };
  if (eng) mic.onclick = async () => {
    if (mic.classList.contains('on')) return eng.stop();
    mic.classList.add('on'); said.textContent = L('سامعك…', 'Listening…'); ans.hidden = true;
    try { const txt = await eng.listen((p) => { said.textContent = p; }); mic.classList.remove('on'); handle(txt.trim()); }
    catch (e) { mic.classList.remove('on'); said.textContent = e.message === 'perm' || e.message === 'not-allowed' ? L('لازم تسمح باستخدام المايك', 'Allow microphone access') : L('حصلت مشكلة في الصوت، جرّب تاني أو اكتب الأمر', 'Voice error, try again or type'); }
  };
  $('#vform', el).onsubmit = (e) => { e.preventDefault(); const v = $('#vtxt', el).value.trim(); if (v) handle(v); };
  $$('[data-vx]', el).forEach((b) => { b.onclick = () => { $('#vtxt', el).value = b.dataset.vx; handle(b.dataset.vx); }; });
  if (eng) setTimeout(() => mic.click(), 250);
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-voice]')) voiceSheet(); });
