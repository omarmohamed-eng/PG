/* v8: ابني تمرينك، مؤقت التمارين، يوجا وتنفس، الجري والمشي، الاستشفاء، الإصابات، القياسات، مجتمع الصالة،
   الفعاليات، النقاط والمكافآت، زميل التمرين، قايمة المشتريات، أكل المطاعم، حجز المرافق، الضيوف، كارت العضوية */

const pad2 = (n) => String(n).padStart(2, '0');
const mmss8 = (s) => `${pad2(Math.floor(s / 60))}:${pad2(Math.floor(s % 60))}`;
const isStaff = () => state.me.role !== 'member';
const pickImg8 = (cb) => { const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' }); i.onchange = async () => { if (i.files[0]) cb(await resizePhoto(i.files[0], 1100)); }; i.click(); };
const ringBig = (frac, inner, cls = '') => { const r = 88, c = 2 * Math.PI * r; return `<svg class="ring-big ${cls}" viewBox="0 0 200 200"><circle cx="100" cy="100" r="${r}" class="rb-bg"/><circle cx="100" cy="100" r="${r}" class="rb-fg" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.max(0, Math.min(1, frac)))}"/></svg><div class="rb-in">${inner}</div>`; };

/* ---------- 6) ابني تمرينك ---------- */
const INJ_RISK = {
  knee: /سكوات|لانج|طعن|نط|بيربي|جري|ليج|ركبة عالية|جمبينج|ستيب/, lower_back: /ديدلفت|رفعة ميتة|سكوات|تجديف بار|صباح الخير|جود مورنينج|سوبرمان/,
  shoulder: /ضغط كتف|ضغط عسكري|بنش|ديبس|رفرفة|عقلة|أرنولد|ضغط فوق/, wrist: /ضغط|بنش|بلانك|كيرل|بيربي/, elbow: /ترايسبس|تراي|ديبس|كيرل|بايسبس|هامر/,
  ankle: /نط|جري|سمانة|بيربي|جمبينج|ركبة عالية|حبل/, neck: /شراغ|ضغط كتف|ضغط عسكري|كرنش/, hip: /لانج|طعن|ديدلفت|هيب|سكوات|كيك/,
};
const INJ_NAME = { knee: ['الركبة', 'Knee'], lower_back: ['أسفل الضهر', 'Lower back'], shoulder: ['الكتف', 'Shoulder'], wrist: ['الرسغ', 'Wrist'], elbow: ['الكوع', 'Elbow'], ankle: ['الكاحل', 'Ankle'], neck: ['الرقبة', 'Neck'], hip: ['الحوض', 'Hip'] };
const INJ_SAFE = {
  knee: ['دراجة ثابتة بمقاومة خفيفة', 'سباحة', 'جسر الأرداف', 'تمارين الجزء العلوي كلها'], lower_back: ['بلانك جانبي', 'بيرد دوج', 'جهاز ضغط الرجل بزاوية مريحة', 'مشي'],
  shoulder: ['تمارين الرجل كلها', 'دوران خارجي بالحبل خفيف', 'مشي مائل', 'بطن على الأرض'], wrist: ['جهاز صدر بمقابض محايدة', 'تمارين الرجل', 'دراجة'],
  elbow: ['تمارين الرجل', 'بلانك على الساعد بحذر', 'مشي ودراجة'], ankle: ['دراجة', 'تجديف جهاز', 'تمارين الجزء العلوي وانت قاعد'],
  neck: ['تمارين الرجل', 'مشي', 'إطالة خفيفة للرقبة'], hip: ['تمارين الجزء العلوي', 'سباحة', 'دراجة خفيفة'],
};
let MY_INJ = null;
async function myInjuries() { if (state.me.role !== 'member') return []; if (!MY_INJ) MY_INJ = await api('/member/injuries').catch(() => []); return MY_INJ.filter((i) => !i.healed_at); }
const riskyFor = (name, inj) => inj.find((i) => INJ_RISK[i.area]?.test(name));

async function buildPage() {
  const [list, cx, inj] = await Promise.all([api('/member/own-workouts'), loadCustomEx(), myInjuries()]);
  shell('more', `${head(L('ابني تمرينك', 'Build your workout'), L('اختار تمارينك من المكتبة، حدد المجموعات والعدات، وابدأ الجلسة', 'Pick moves from the library, set sets and reps, then start'), `<button class="btn" id="bnew">${icon('plus', 17)} ${L('تمرين جديد', 'New workout')}</button>`)}
    ${inj.length ? `<div class="notice">${icon('bandage', 20)}<span><b>${L('عندك إصابة مسجلة', 'You have a logged injury')}</b><small>${L('التمارين اللي ممكن تضرها بتتعلّم عليها في الاختيار', 'Moves that may aggravate it are flagged when you pick')}</small></span></div>` : ''}
    ${list.length ? `<div class="grid g3">${list.map((w) => `<div class="card own-w"><div class="ch"><h2>${esc(w.title)}</h2>${w.day ? `<span class="tag">${tr(w.day)}</span>` : ''}</div>
      <div class="ex-mini">${w.exercises.map((e) => { const x = exInfo(e.name); return `<div>${x?.anim ? moveSvg(x.anim, 38, 'still') : `<span class="exi">${icon('dumbbell', 16)}</span>`}<span><b>${esc(tr(e.name))}</b><small class="num" dir="ltr">${e.sets} × ${esc(e.reps)}</small></span></div>`; }).join('')}</div>
      <div style="display:flex;gap:8px;margin-top:12px"><a class="btn sm" href="#/session/${w.id}">${icon('play', 15)} ${L('ابدأ', 'Start')}</a><button class="btn line sm" data-bed="${w.id}">${icon('pencil', 15)}</button><button class="btn line sm" data-bdel="${w.id}">${icon('trash-2', 15)}</button></div></div>`).join('')}</div>`
    : `<div class="card build-empty">${icon('hammer', 34)}<h2>${L('اعمل تمرينك بإيدك', 'Make your own workout')}</h2><p class="muted">${L('اختار من أكتر من 50 تمرين متحرك، وكمان تمارين مدربين الصالة', 'Choose from 50+ animated moves plus your gym coaches’ exercises')}</p><button class="btn" id="bnew2">${icon('plus', 17)} ${L('يلا نبدأ', "Let's start")}</button></div>`}`);
  const open = (w) => builder(w, cx, inj);
  on('#bnew, #bnew2', () => open());
  on('[data-bed]', (b) => open(list.find((w) => w.id === +b.dataset.bed)));
  on('[data-bdel]', (b) => confirm(L('تمسح التمرين ده؟', 'Delete this workout?')) && act(() => api('/member/own-workouts/' + b.dataset.bdel, 'DELETE')));
}
function builder(w, cx, inj) {
  let items = w ? w.exercises.map((e) => ({ ...e })) : [], filter = 'all', q = '';
  const all = [...EXLIB.map((x) => ({ name: x.ar, en: x.en, m: x.m, anim: x.anim })), ...cx.map((x) => ({ name: x.name, en: x.name, m: x.muscle, custom: true, id: x.id, photo: x.has_photo }))];
  const el = sheet(`<div class="bld"><div class="ch"><h2>${w ? L('تعديل التمرين', 'Edit workout') : L('تمرين جديد', 'New workout')}</h2><button class="ibtn" data-x>${icon('x', 18)}</button></div>
    <div class="grid g2"><label>${L('اسم التمرين', 'Workout name')}<input id="btitle" value="${esc(w?.title || '')}" placeholder="${L('مثال: صدر وتراي', 'e.g. Chest & triceps')}"></label><label>${L('اليوم (اختياري)', 'Day (optional)')}<select id="bday"><option value="">—</option>${WEEK.map((d) => `<option ${w?.day === d ? 'selected' : ''}>${d}</option>`).join('')}</select></label></div>
    <div id="bsel"></div>
    <div class="search">${icon('search', 18)}<input id="bq" placeholder="${L('دوّر على تمرين…', 'Search moves…')}" autocomplete="off"></div>
    <div class="chips" id="bm"><button class="chip on" data-m="all">${L('الكل', 'All')}</button>${MUSCLES.map(([k, a, e]) => `<button class="chip" data-m="${k}">${L(a, e)}</button>`).join('')}${cx.length ? `<button class="chip" data-m="gym">${L('تمارين الصالة', 'Gym moves')}</button>` : ''}</div>
    <div class="bpick" id="bpick"></div>
    <div class="actions sticky"><button class="btn" id="bsave">${icon('check', 17)} ${L('حفظ', 'Save')}</button><button class="btn line" data-x>${L('إلغاء', 'Cancel')}</button></div></div>`);
  el.classList.add('wide');
  const drawSel = () => {
    $('#bsel', el).innerHTML = items.length ? `<div class="bsel">${items.map((it, i) => `<div class="bs-row"><b>${esc(tr(it.name))}</b><label>${L('مجموعات', 'Sets')}<input type="number" min="1" max="10" data-i="${i}" data-k="sets" value="${it.sets}"></label><label>${L('عدات', 'Reps')}<input data-i="${i}" data-k="reps" value="${esc(it.reps)}"></label><label>${L('راحة ث', 'Rest s')}<input type="number" min="0" max="300" step="15" data-i="${i}" data-k="rest" value="${it.rest}"></label><span class="bs-act"><button class="ibtn sm" data-mu="${i}" ${i ? '' : 'disabled'}>${icon('chevron-up', 15)}</button><button class="ibtn sm" data-rm="${i}">${icon('x', 15)}</button></span></div>`).join('')}</div>` : `<p class="muted small">${L('اضغط على أي تمرين تحت عشان تضيفه', 'Tap any move below to add it')}</p>`;
    $$('#bsel input', el).forEach((inp) => { inp.oninput = () => { items[+inp.dataset.i][inp.dataset.k] = inp.value; }; });
    $$('[data-rm]', el).forEach((b) => { b.onclick = () => { items.splice(+b.dataset.rm, 1); drawSel(); drawPick(); }; });
    $$('[data-mu]', el).forEach((b) => { b.onclick = () => { const i = +b.dataset.mu; [items[i - 1], items[i]] = [items[i], items[i - 1]]; drawSel(); }; });
    translateNode($('#bsel', el));
  };
  const drawPick = () => {
    const v = q.trim().toLowerCase();
    const rows = all.filter((x) => (filter === 'all' || (filter === 'gym' ? x.custom : x.m === filter)) && (!v || x.name.includes(v) || x.en.toLowerCase().includes(v)));
    $('#bpick', el).innerHTML = rows.slice(0, 60).map((x) => { const r = riskyFor(x.name, inj), on2 = items.some((i) => i.name === x.name); return `<button type="button" class="bp ${on2 ? 'on' : ''} ${r ? 'risk' : ''}" data-add="${esc(x.name)}">${x.anim ? moveSvg(x.anim, 54, 'still') : x.photo ? `<img src="/api/custom-ex-photo/${x.id}" alt="">` : `<span class="exi">${icon('dumbbell', 20)}</span>`}<b>${esc(L(x.name, x.en))}</b>${r ? `<small class="warn">${icon('bandage', 12)} ${L('خلي بالك: ' + INJ_NAME[r.area][0], 'Careful: ' + INJ_NAME[r.area][1])}</small>` : x.custom ? `<small>${L('من الصالة', 'Gym')}</small>` : ''}${on2 ? `<i>${icon('check', 14)}</i>` : ''}</button>`; }).join('') || `<p class="muted small">${L('مفيش نتايج', 'No results')}</p>`;
    $$('[data-add]', el).forEach((b) => { b.onclick = () => { const n = b.dataset.add, i = items.findIndex((x) => x.name === n); if (i >= 0) items.splice(i, 1); else { const r = riskyFor(n, inj); if (r && !confirm(L(`التمرين ده ممكن يضغط على ${INJ_NAME[r.area][0]}. تضيفه برضو؟`, `This may stress your ${INJ_NAME[r.area][1]}. Add anyway?`))) return; items.push({ name: n, sets: 3, reps: '10', rest: 60 }); } drawSel(); drawPick(); }; });
  };
  $('#bq', el).oninput = (e) => { q = e.target.value; drawPick(); };
  $$('#bm [data-m]', el).forEach((b) => { b.onclick = () => { filter = b.dataset.m; $$('#bm .chip', el).forEach((c) => c.classList.toggle('on', c === b)); drawPick(); }; });
  $('#bsave', el).onclick = async () => {
    const body = { title: $('#btitle', el).value, day: $('#bday', el).value, exercises: items };
    try { if (w) await api('/member/own-workouts/' + w.id, 'PUT', body); else await api('/member/own-workouts', 'POST', body); closeModal(); toast(L('اتحفظ تمرينك', 'Workout saved')); route(); } catch (e) { toast(e.message); }
  };
  drawSel(); drawPick();
}

/* ---------- 7) مؤقت التمارين ---------- */
const TIMER_MODES = [
  ['tabata', 'تاباتا', 'Tabata', '20 ثانية شغل و10 راحة × 8', '20s work, 10s rest × 8', { work: 20, rest: 10, rounds: 8 }],
  ['emom', 'EMOM', 'EMOM', 'تمرين أول كل دقيقة', 'A set at the top of every minute', { work: 60, rest: 0, rounds: 10 }],
  ['amrap', 'AMRAP', 'AMRAP', 'أكبر عدد جولات في وقت محدد', 'As many rounds as possible', { work: 600, rest: 0, rounds: 1 }],
  ['hiit', 'هيت 40/20', 'HIIT 40/20', '40 شغل و20 راحة × 10', '40 on, 20 off × 10', { work: 40, rest: 20, rounds: 10 }],
  ['custom', 'على مزاجك', 'Custom', 'إنت تحدد كل حاجة', 'You set everything', { work: 30, rest: 15, rounds: 6 }],
];
let TM = null;
function timerPage() {
  const mode = TIMER_MODES.find((m) => m[0] === (TM?.mode || 'tabata')), cfg = TM?.cfg || { ...mode[5] };
  shell('more', `${head(L('مؤقت التمارين', 'Interval timer'), L('تاباتا وEMOM وAMRAP بصوت بيعدّ معاك', 'Tabata, EMOM and AMRAP with voice cues'))}
    <div class="chips">${TIMER_MODES.map((m) => `<button class="chip ${m[0] === mode[0] ? 'on' : ''}" data-tm="${m[0]}">${L(m[1], m[2])}</button>`).join('')}</div>
    <div class="timer-wrap"><div class="card timer-card" id="tcard"><div class="ring-wrap" id="tring">${ringBig(1, `<small id="tph">${L('جاهز', 'Ready')}</small><b class="num" id="tt">${mmss8(cfg.work)}</b><span id="tr"><span class="num">1</span>/<span class="num">${cfg.rounds}</span></span>`)}</div>
      <div class="t-ctl"><button class="ibtn big" id="trst" title="${L('من الأول', 'Reset')}">${icon('rotate-ccw', 22)}</button><button class="btn big round" id="tgo">${icon('play', 28)}</button><button class="ibtn big" id="tskip" title="${L('اللي بعده', 'Skip')}">${icon('skip-forward', 22)}</button></div>
      <p class="muted small center">${L(mode[3], mode[4])}</p></div>
      <div class="card"><div class="ch"><h2>${icon('settings', 18)} ${L('الإعدادات', 'Settings')}</h2></div>
        <div class="grid g3 tset"><label>${mode[0] === 'amrap' ? L('المدة (دقايق)', 'Duration (min)') : L('شغل (ثانية)', 'Work (s)')}<input type="number" id="tw" value="${mode[0] === 'amrap' ? cfg.work / 60 : cfg.work}" min="5"></label>
        ${mode[0] === 'amrap' || mode[0] === 'emom' ? '' : `<label>${L('راحة (ثانية)', 'Rest (s)')}<input type="number" id="trs" value="${cfg.rest}" min="0"></label>`}
        ${mode[0] === 'amrap' ? '' : `<label>${L('الجولات', 'Rounds')}<input type="number" id="trd" value="${cfg.rounds}" min="1" max="50"></label>`}</div>
        <label class="chk"><input type="checkbox" id="tvoice" ${localStorage.getItem('gym-speak') === '0' ? '' : 'checked'}> ${L('صوت بيعدّ معايا', 'Voice countdown')}</label>
        ${mode[0] === 'amrap' ? `<div class="amrap-c"><span>${L('الجولات اللي خلصتها', 'Rounds done')}</span><button class="ibtn" id="am-">${icon('minus', 18)}</button><b class="num" id="amn">${TM?.am || 0}</b><button class="btn sm" id="am+">${icon('plus', 16)}</button></div>` : ''}</div></div>`);
  let st = { phase: 'ready', left: cfg.work, round: 1, run: false }, timer = null;
  const tot = () => (st.phase === 'rest' ? cfg.rest : cfg.work);
  const draw = () => {
    const tt = $('#tt'); if (!tt) { clearInterval(timer); return; }
    tt.textContent = mmss8(st.left); $('#tph').textContent = st.phase === 'rest' ? L('راحة', 'Rest') : st.phase === 'done' ? L('خلصت! 🔥', 'Done! 🔥') : st.phase === 'ready' ? L('جاهز', 'Ready') : L('شغل', 'Work');
    $('#tr').innerHTML = `<span class="num">${Math.min(st.round, cfg.rounds)}</span>/<span class="num">${cfg.rounds}</span>`;
    const c = $('#tring .rb-fg'), len = 2 * Math.PI * 88; c.style.strokeDashoffset = len * (1 - st.left / (tot() || 1));
    $('#tcard').className = 'card timer-card ' + st.phase;
    $('#tgo').innerHTML = icon(st.run ? 'pause' : 'play', 28);
  };
  const say2 = (t) => { if ($('#tvoice')?.checked) speak(t); };
  const next = () => {
    if (st.phase === 'work' && cfg.rest > 0) { st.phase = 'rest'; st.left = cfg.rest; say2(L('راحة', 'Rest')); }
    else if (st.round < cfg.rounds) { st.round++; st.phase = 'work'; st.left = cfg.work; say2(L(`الجولة ${st.round}، يلا`, `Round ${st.round}, go`)); }
    else { st.phase = 'done'; st.run = false; st.left = 0; clearInterval(timer); say2(L('عاش يا بطل، خلصت', 'Great job, all done')); beep(); }
    beep();
  };
  const tick = () => { if (!st.run) return; st.left--; if (st.left > 0 && st.left <= 3) say2(String(st.left)); if (st.left <= 0) next(); draw(); };
  const readCfg = () => { const w = Number($('#tw').value) || mode[5].work; cfg.work = mode[0] === 'amrap' ? Math.max(1, w) * 60 : Math.max(5, w); cfg.rest = mode[0] === 'amrap' || mode[0] === 'emom' ? 0 : Math.max(0, Number($('#trs')?.value) || 0); cfg.rounds = mode[0] === 'amrap' ? 1 : Math.max(1, Math.min(50, Number($('#trd')?.value) || 1)); TM = { mode: mode[0], cfg: { ...cfg }, am: TM?.am || 0 }; };
  $('#tgo').onclick = () => {
    if (st.phase === 'done' || st.phase === 'ready') { readCfg(); st = { phase: 'work', left: cfg.work, round: 1, run: true }; say2(L('يلا بينا', "Let's go")); beep(); }
    else st.run = !st.run;
    clearInterval(timer); if (st.run) timer = setInterval(tick, 1000); draw();
  };
  $('#trst').onclick = () => { clearInterval(timer); readCfg(); st = { phase: 'ready', left: cfg.work, round: 1, run: false }; draw(); };
  $('#tskip').onclick = () => { if (st.phase !== 'ready' && st.phase !== 'done') { next(); draw(); } };
  $('#tvoice').onchange = (e) => localStorage.setItem('gym-speak', e.target.checked ? '1' : '0');
  $$('.tset input').forEach((i) => { i.onchange = () => { if (!st.run) { readCfg(); st.left = cfg.work; draw(); } }; });
  on('[data-tm]', (b) => { clearInterval(timer); const m = TIMER_MODES.find((x) => x[0] === b.dataset.tm); TM = { mode: m[0], cfg: { ...m[5] }, am: 0 }; timerPage(); });
  const amn = (d) => { TM = { mode: mode[0], cfg: { ...cfg }, am: Math.max(0, (TM?.am || 0) + d) }; $('#amn').textContent = TM.am; };
  on('#am\\+', () => amn(1)); on('#am-', () => amn(-1));
  draw();
}

/* ---------- 9) يوجا وإطالة وتنفس وتأمل ---------- */
const CALM = [
  ['box', 'wind', 'تنفس الصندوق', 'Box breathing', '4 ثواني شهيق، 4 حبس، 4 زفير، 4 حبس. بيهدّي التوتر في دقايق', '4 in, 4 hold, 4 out, 4 hold. Calms stress in minutes', 'breath', [[4, 'شهيق', 'Breathe in', 'in'], [4, 'احبس', 'Hold', 'hold'], [4, 'زفير', 'Breathe out', 'out'], [4, 'احبس', 'Hold', 'hold']], 6],
  ['478', 'moon', 'تنفس 4-7-8 للنوم', '4-7-8 for sleep', 'شهيق 4، حبس 7، زفير 8. جربه قبل النوم', 'In 4, hold 7, out 8. Try it before bed', 'breath', [[4, 'شهيق', 'Breathe in', 'in'], [7, 'احبس', 'Hold', 'hold'], [8, 'زفير طويل', 'Long breath out', 'out']], 5],
  ['morning', 'sunrise', 'إطالة الصبح', 'Morning stretch', '7 دقايق تصحّي جسمك كله', '7 minutes to wake your whole body', 'flow', [[45, 'لف الرقبة بالراحة', 'Slow neck circles'], [45, 'لف الكتف لقدام ولورا', 'Shoulder rolls'], [60, 'القطة والجمل', 'Cat–cow'], [60, 'وضع الطفل', "Child's pose"], [60, 'إطالة الفخذ الخلفي', 'Hamstring stretch'], [60, 'لانج الحوض', 'Hip flexor lunge'], [60, 'لف الضهر وانت نايم', 'Lying spinal twist'], [30, 'نفس عميق وابتسم', 'Deep breath and smile']], 1],
  ['yoga', 'person-standing', 'يوجا للمبتدئين', 'Beginner yoga', '12 دقيقة توازن ومرونة', '12 minutes of balance and flexibility', 'flow', [[60, 'وضع الجبل', 'Mountain pose'], [60, 'الكلب لتحت', 'Downward dog'], [60, 'المحارب 1 يمين', 'Warrior I right'], [60, 'المحارب 1 شمال', 'Warrior I left'], [60, 'المحارب 2 يمين', 'Warrior II right'], [60, 'المحارب 2 شمال', 'Warrior II left'], [60, 'الشجرة يمين', 'Tree pose right'], [60, 'الشجرة شمال', 'Tree pose left'], [60, 'الكوبرا', 'Cobra'], [60, 'وضع الطفل', "Child's pose"], [60, 'الكوبري', 'Bridge'], [120, 'استرخاء تام', 'Final relaxation']], 1],
  ['post', 'activity', 'إطالة بعد التمرين', 'Post-workout stretch', '6 دقايق تقلل الشد ووجع العضل', '6 minutes to cut soreness', 'flow', [[45, 'إطالة الصدر على الحيطة', 'Wall chest stretch'], [45, 'إطالة التراي فوق الراس', 'Overhead triceps stretch'], [45, 'إطالة الكتف عبر الصدر', 'Cross-body shoulder'], [60, 'إطالة الفخذ الأمامي', 'Quad stretch'], [60, 'إطالة الفخذ الخلفي', 'Hamstring stretch'], [45, 'إطالة السمانة', 'Calf stretch'], [60, 'الحمامة', 'Pigeon pose']], 1],
  ['med5', 'brain', 'تأمل 5 دقايق', '5-minute meditation', 'ركّز على نفسك وصفّي دماغك', 'Focus on your breath and clear your head', 'med', [[300, 'ركّز على نفسك، ولو سرحت ارجع بهدوء', 'Focus on your breath; if you drift, gently return']], 1],
  ['med10', 'sparkles', 'تأمل 10 دقايق', '10-minute meditation', 'استرخاء أعمق قبل النوم أو بعد يوم طويل', 'Deeper relaxation after a long day', 'med', [[600, 'خد نفس عميق، وسيب جسمك يرتاح حتة حتة', 'Breathe deep and relax one body part at a time']], 1],
];
function calmPage() {
  shell('more', `${head(L('يوجا وتنفس', 'Yoga & breathing'), L('إطالة وتأمل وتنفس بمؤقت بيمشّيك خطوة بخطوة', 'Stretching, meditation and breathing with a guided timer'))}
    <div class="calm-grid">${CALM.map(([k, ic, ar, en, dAr, dEn, kind, steps, rep]) => { const secs = steps.reduce((a, s) => a + s[0], 0) * rep; return `<button class="card calm-c ${kind}" data-calm="${k}"><span class="calm-ic">${icon(ic, 24)}</span><b>${L(ar, en)}</b><small>${L(dAr, dEn)}</small><span class="tag"><span class="num">${Math.round(secs / 60) || 1}</span> ${L('دقيقة', 'min')}</span></button>`; }).join('')}</div>`);
  on('[data-calm]', (b) => calmPlayer(CALM.find((c) => c[0] === b.dataset.calm)));
}
function calmPlayer(c) {
  const [, ic, ar, en, , , kind, steps, rep] = c, seq = Array.from({ length: rep }, () => steps).flat();
  let i = 0, left = seq[0][0], run = true, t = null;
  const el = sheet(`<div class="calm-p ${kind}"><button class="ibtn vs-x" data-x>${icon('x', 18)}</button><small class="muted">${L(ar, en)}</small><div class="orb" id="orb"><span id="cl" class="num"></span></div><h2 id="cs"></h2><p class="muted small" id="cn"></p><div class="t-ctl"><button class="btn big round" id="cgo">${icon('pause', 26)}</button></div></div>`);
  onModalClose = () => clearInterval(t);
  const draw = () => {
    const s = seq[i];
    $('#cs', el).textContent = L(s[1], s[2]); $('#cl', el).textContent = kind === 'breath' ? left : mmss8(left);
    $('#cn', el).textContent = i < seq.length - 1 ? L('اللي بعده: ', 'Next: ') + L(seq[i + 1][1], seq[i + 1][2]) : '';
    const o = $('#orb', el); o.dataset.ph = s[3] || 'flow'; o.style.transitionDuration = s[0] + 's';
  };
  const go = () => { const s = seq[i]; if (kind !== 'breath' || i % steps.length === 0) speak(L(s[1], s[2])); else speak(L(s[1], s[2])); draw(); };
  t = setInterval(() => {
    if (!run) return; left--;
    if (left <= 0) { i++; if (i >= seq.length) { clearInterval(t); $('#cs', el).textContent = L('خلصت، أحسنت 🌿', 'Done, well done 🌿'); $('#cl', el).textContent = '✓'; $('#cn', el).textContent = ''; speak(L('أحسنت', 'Well done')); beep(); return; } left = seq[i][0]; if (kind !== 'breath') beep(); go(); } else $('#cl', el).textContent = kind === 'breath' ? left : mmss8(left);
  }, 1000);
  $('#cgo', el).onclick = () => { run = !run; $('#cgo', el).innerHTML = icon(run ? 'pause' : 'play', 26); };
  go();
}

/* ---------- 10) الجري والمشي ---------- */
const hav = (a, b) => { const R = 6371000, r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r, x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const pace = (m, s) => (m > 0 ? mmss8(Math.round(s / (m / 1000))) : '--:--');
const pathSvg = (path, w = 300, h = 160) => {
  if (!path || path.length < 2) return `<div class="nopath">${icon('map-pin', 26)}</div>`;
  const la = path.map((p) => p[0]), lo = path.map((p) => p[1]), a = Math.min(...la), b = Math.max(...la), c = Math.min(...lo), d = Math.max(...lo), sx = (w - 20) / ((d - c) || 1e-5), sy = (h - 20) / ((b - a) || 1e-5), k = Math.min(sx, sy);
  const pts = path.map((p) => `${(10 + (p[1] - c) * k).toFixed(1)},${(h - 10 - (p[0] - a) * k).toFixed(1)}`);
  return `<svg class="runpath" viewBox="0 0 ${w} ${h}"><polyline points="${pts.join(' ')}" fill="none" stroke="var(--accent)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${pts[0].split(',')[0]}" cy="${pts[0].split(',')[1]}" r="6" fill="var(--ok, #22c55e)"/><circle cx="${pts.at(-1).split(',')[0]}" cy="${pts.at(-1).split(',')[1]}" r="6" fill="var(--accent)"/></svg>`;
};
let RUN = null;
async function runPage() {
  const d = await api('/member/runs'), goal = Number(localStorage.getItem('gym-run-goal') || 50), km = d.month.m / 1000;
  const KIND = { run: ['جري', 'Run', 'footprints'], walk: ['مشي', 'Walk', 'person-standing'], bike: ['دراجة', 'Bike', 'bike'] };
  shell('more', `${head(L('الجري والمشي', 'Run & walk'), L('سجّل مسافتك بالـ GPS ونافس أعضاء الصالة', 'Track with GPS and compete with gym members'))}
    <div class="run-live card" id="rlive">${RUN ? '' : `<div class="rl-kinds">${Object.entries(KIND).map(([k, v], i) => `<button class="chip ${i ? '' : 'on'}" data-rk="${k}">${icon(v[2], 15)} ${L(v[0], v[1])}</button>`).join('')}</div>`}
      <div class="rl-stats"><div><b class="num" id="rkm">0.00</b><small>${L('كم', 'km')}</small></div><div><b class="num" id="rtime">00:00</b><small>${L('الوقت', 'Time')}</small></div><div><b class="num" id="rpace">--:--</b><small>${L('دقيقة/كم', 'min/km')}</small></div></div>
      <div id="rmap">${pathSvg([])}</div>
      <div class="t-ctl"><button class="btn big" id="rgo">${icon('play', 20)} ${L('ابدأ', 'Start')}</button><button class="btn line big" id="rstop" hidden>${icon('square', 18)} ${L('خلصت', 'Finish')}</button></div>
      <p class="muted small center" id="rmsg">${'geolocation' in navigator ? L('سيب الصفحة مفتوحة وانت بتجري', 'Keep this page open while you run') : L('الـ GPS مش متاح هنا، سجّل يدوي', 'GPS is not available here; log manually')}</p>
      <button class="link small" id="rman">${icon('plus', 14)} ${L('سجّل يدوي (من ساعة أو جهاز المشاية)', 'Log manually (watch or treadmill)')}</button></div>
    <div class="grid g2">
      <div class="card"><div class="ch"><h2>${icon('target', 18)} ${L('تحدي الشهر', 'Monthly challenge')}</h2><button class="link small" id="rgoal">${L('غيّر الهدف', 'Change goal')}</button></div>
        <div class="goalbar"><b class="num">${km.toFixed(1)}</b><span>/ <span class="num">${goal}</span> ${L('كم', 'km')}</span></div><div class="meter"><i style="width:${Math.min(100, (km / goal) * 100)}%"></i></div>
        <div class="mini3"><span><b class="num">${d.month.n}</b><small>${L('مرة', 'sessions')}</small></span><span><b class="num">${Math.round(d.month.s / 60)}</b><small>${L('دقيقة', 'minutes')}</small></span><span><b class="num">${Math.round(km * 60)}</b><small>${L('سعرة تقريباً', 'kcal approx')}</small></span></div></div>
      <div class="card"><div class="ch"><h2>${icon('trophy', 18)} ${L('أبطال المسافة الشهر ده', 'Distance leaders this month')}</h2></div>${d.board.length ? `<div class="list">${d.board.map((r, i) => `<div class="row ${r.id === state.me.id ? 'me' : ''}"><span class="who"><span class="rank num">${i + 1}</span>${av(r, 34)}<b>${esc(r.name)}</b></span><b class="num">${(r.m / 1000).toFixed(1)} ${L('كم', 'km')}</b></div>`).join('')}</div>` : `<p class="muted small">${L('كن أول واحد', 'Be the first')}</p>`}</div>
    </div>
    <div class="card"><div class="ch"><h2>${L('آخر مرات', 'Recent')}</h2></div>${d.runs.length ? `<div class="runs">${d.runs.slice(0, 12).map((r) => `<div class="run-i">${pathSvg(r.path, 120, 70)}<span><b>${L(KIND[r.kind][0], KIND[r.kind][1])} · <span class="num">${(r.meters / 1000).toFixed(2)}</span> ${L('كم', 'km')}</b><small>${dateAr(r.day)} · <span class="num">${mmss8(r.secs)}</span> · <span class="num">${pace(r.meters, r.secs)}</span>/${L('كم', 'km')}</small></span><button class="ibtn sm" data-rdel="${r.id}">${icon('trash-2', 15)}</button></div>`).join('')}</div>` : empty('footprints', L('لسه مفيش جري مسجل', 'No runs yet'))}</div>`);
  let kind = 'run';
  on('[data-rk]', (b) => { kind = b.dataset.rk; $$('[data-rk]').forEach((x) => x.classList.toggle('on', x === b)); });
  on('[data-rdel]', (b) => confirm(L('تمسحها؟', 'Delete it?')) && act(() => api('/member/runs/' + b.dataset.rdel, 'DELETE')));
  on('#rgoal', () => { const g = prompt(L('هدفك الشهر ده كام كيلو؟', 'Your monthly goal in km?'), goal); if (g && Number(g) > 0) { localStorage.setItem('gym-run-goal', Math.round(Number(g))); runPage(); } });
  on('#rman', () => form(L('سجّل يدوي', 'Log manually'), [
    { name: 'kind', label: L('النوع', 'Type'), type: 'select', options: Object.entries(KIND).map(([k, v]) => [k, L(v[0], v[1])]) },
    { name: 'km', label: L('المسافة (كم)', 'Distance (km)'), type: 'number', step: '0.01', required: true },
    { name: 'min', label: L('الوقت (دقايق)', 'Time (minutes)'), type: 'number', required: true },
  ], (v) => api('/member/runs', 'POST', { kind: v.kind, meters: Number(v.km) * 1000, secs: Number(v.min) * 60 })));
  const upd = () => { if (!RUN || !$('#rkm')) return; const s = Math.round((Date.now() - RUN.t0) / 1000); $('#rkm').textContent = (RUN.m / 1000).toFixed(2); $('#rtime').textContent = mmss8(s); $('#rpace').textContent = pace(RUN.m, s); $('#rmap').innerHTML = pathSvg(RUN.path); };
  on('#rgo', () => {
    if (!('geolocation' in navigator)) return toast(L('الـ GPS مش متاح', 'GPS not available'));
    RUN = { t0: Date.now(), m: 0, path: [], kind };
    RUN.watch = navigator.geolocation.watchPosition((p) => {
      if (p.coords.accuracy > 40) return; const pt = [p.coords.latitude, p.coords.longitude], last = RUN.path.at(-1);
      if (!last) RUN.path.push(pt); else { const dd = hav(last, pt); if (dd > 4 && dd < 120) { RUN.m += dd; RUN.path.push(pt); } }
      upd();
    }, (e) => { $('#rmsg').textContent = L('مش قادر أوصل للموقع: اسمح للتطبيق بالموقع', 'Cannot get location: allow location access') + ` (${e.message})`; }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
    RUN.tick = setInterval(upd, 1000);
    $('#rgo').hidden = true; $('#rstop').hidden = false; $('.rl-kinds')?.remove(); speak(L('بدأنا، بالتوفيق', 'Started, good luck'));
  });
  on('#rstop', async () => {
    if (!RUN) return; navigator.geolocation.clearWatch(RUN.watch); clearInterval(RUN.tick);
    const r = RUN, secs = Math.round((Date.now() - r.t0) / 1000); RUN = null;
    if (r.m < 50) { toast(L('المسافة قليلة أوي عشان تتسجل', 'Too short to save')); return runPage(); }
    await act(() => api('/member/runs', 'POST', { kind: r.kind, meters: Math.round(r.m), secs, path: r.path }), L(`اتسجل ${(r.m / 1000).toFixed(2)} كم 🔥`, `Saved ${(r.m / 1000).toFixed(2)} km 🔥`));
  });
  if (RUN) { $('#rgo').hidden = true; $('#rstop').hidden = false; clearInterval(RUN.tick); RUN.tick = setInterval(upd, 1000); upd(); }
}

/* ---------- 11) الاستشفاء ---------- */
async function recoveryPage() {
  const d = await api('/member/recovery'), c = d.checkin || { soreness: 2, energy: 3, stress: 2 };
  const col = d.score >= 75 ? 'ok' : d.score >= 50 ? 'warn' : 'bad';
  const sl = (k, ar, en, lo, hi) => `<label class="rsl"><span>${L(ar, en)} <b class="num" id="v_${k}">${c[k]}</b></span><input type="range" min="1" max="5" name="${k}" value="${c[k]}"><span class="rsl-e"><small>${lo}</small><small>${hi}</small></span></label>`;
  shell('more', `${head(L('الاستشفاء', 'Recovery'), L('جسمك جاهز للتقيل النهارده ولا محتاج راحة؟', 'Is your body ready for a hard session today?'))}
    <div class="grid g2"><div class="card rec-main ${col}"><div class="ring-wrap">${ringBig(d.score / 100, `<b class="num">${d.score}</b><small>${L('من 100', 'of 100')}</small>`, col)}</div>
      <h2>${L(d.advice[0], d.advice[1])}</h2><p class="muted">${tr(d.advice[2])}</p>
      ${d.why.length ? `<div class="why">${d.why.map(([ic, t]) => `<span class="tag">${icon(ic, 13)} ${tr(t)}</span>`).join('')}</div>` : ''}
      ${d.sleep == null ? `<a class="small link" href="#/habits">${icon('moon', 14)} ${L('سجّل ساعات نومك في العادات عشان الرقم يبقى أدق', 'Log your sleep in Habits for a better score')}</a>` : ''}</div>
      <form class="card" id="rf"><div class="ch"><h2>${icon('heart-pulse', 18)} ${L('حاسس بإيه النهارده؟', 'How do you feel today?')}</h2>${d.checkin ? `<span class="tag ok">${L('اتسجل', 'Logged')}</span>` : ''}</div>
        ${sl('soreness', 'وجع العضلات', 'Muscle soreness', L('مفيش', 'None'), L('جامد', 'Severe'))}${sl('energy', 'الطاقة', 'Energy', L('تعبان', 'Drained'), L('فل', 'Full'))}${sl('stress', 'الضغط والتوتر', 'Stress', L('رايق', 'Calm'), L('عالي', 'High'))}
        <button class="btn">${L('احسب', 'Calculate')}</button></form></div>
    <div class="card"><div class="ch"><h2>${L('آخر 7 أيام', 'Last 7 days')}</h2></div><div class="rec-week">${d.week.map((w) => `<div><i class="${w.score >= 75 ? 'ok' : w.score >= 50 ? 'warn' : 'bad'}" style="height:${w.score}%"></i><b class="num">${w.score}</b><small>${tr(WEEK[(new Date(w.day + 'T12:00:00Z').getUTCDay() + 1) % 7]).slice(0, 3)}</small></div>`).join('')}</div></div>
    <div class="grid g3"><a class="card quick-cta" href="#/calm">${icon('wind', 22)}<span><b>${L('يوجا وإطالة', 'Yoga & stretching')}</b><small>${L('لأيام الراحة النشطة', 'For active recovery days')}</small></span></a><a class="card quick-cta" href="#/habits">${icon('moon', 22)}<span><b>${L('النوم والمية', 'Sleep & water')}</b><small>${L('أهم حاجتين للاستشفاء', 'The two biggest recovery levers')}</small></span></a><a class="card quick-cta" href="#/injuries">${icon('bandage', 22)}<span><b>${L('الإصابات', 'Injuries')}</b><small>${L('سجّل أي وجع', 'Log any pain')}</small></span></a></div>`);
  $$('#rf input[type=range]').forEach((r) => { r.oninput = () => { $('#v_' + r.name).textContent = r.value; }; });
  $('#rf').onsubmit = (e) => { e.preventDefault(); act(() => api('/member/recovery', 'POST', Object.fromEntries(new FormData(e.target))), L('اتسجل', 'Saved')); };
}

/* ---------- 12) الإصابات ---------- */
async function injuriesPage() {
  MY_INJ = null; const list = await api('/member/injuries'); MY_INJ = list;
  const act2 = list.filter((i) => !i.healed_at), old = list.filter((i) => i.healed_at);
  const avoid = (area) => EXLIB.filter((x) => INJ_RISK[area].test(x.ar)).slice(0, 8);
  shell('more', `${head(L('الإصابات', 'Injuries'), L('سجّل أي وجع، وهنقولك تبعد عن إيه وتعمل إيه بداله', 'Log pain and we’ll show what to avoid and what to do instead'), `<button class="btn" id="iadd">${icon('plus', 17)} ${L('سجّل إصابة', 'Log injury')}</button>`)}
    <div class="notice">${icon('shield-check', 20)}<span><b>${L('ده مش تشخيص طبي', 'This is not medical advice')}</b><small>${L('لو الوجع شديد أو مستمر اكشف عند دكتور علاج طبيعي', 'If pain is severe or lasting, see a physiotherapist')}</small></span></div>
    ${act2.length ? act2.map((i) => `<div class="card inj"><div class="ch"><h2>${icon('bandage', 18)} ${L(INJ_NAME[i.area][0], INJ_NAME[i.area][1])}</h2><span style="display:flex;gap:6px"><button class="btn sm" data-heal="${i.id}">${icon('check', 15)} ${L('خفّت', 'Healed')}</button><button class="ibtn sm" data-idel="${i.id}">${icon('trash-2', 15)}</button></span></div>
      <small class="muted">${L('من', 'Since')} ${dateAr(i.since)}${i.note ? ' · ' + esc(i.note) : ''}</small>
      <div class="grid g2" style="margin-top:12px"><div><h3 class="bad-t">${icon('x', 15)} ${L('ابعد عن', 'Avoid')}</h3><div class="ex-mini">${avoid(i.area).map((x) => `<div>${moveSvg(x.anim, 38, 'still')}<b>${L(x.ar, x.en)}</b></div>`).join('')}</div></div>
      <div><h3 class="ok-t">${icon('check', 15)} ${L('اعمل بداله', 'Do instead')}</h3><ul class="safe">${INJ_SAFE[i.area].map((s) => `<li>${tr(s)}</li>`).join('')}</ul></div></div></div>`).join('') : `<div class="card">${empty('shield-check', L('مفيش إصابات، ربنا يديم الصحة', 'No injuries, stay healthy'))}</div>`}
    ${old.length ? `<div class="card"><div class="ch"><h2>${L('إصابات قديمة', 'Past injuries')}</h2></div><div class="list">${old.map((i) => `<div class="row"><span>${L(INJ_NAME[i.area][0], INJ_NAME[i.area][1])}<small class="muted"> · ${dateAr(i.since)} ← ${dateAr(i.healed_at)}</small></span><button class="link small" data-unheal="${i.id}">${L('رجعت', 'It’s back')}</button></div>`).join('')}</div></div>` : ''}`);
  on('#iadd', () => form(L('سجّل إصابة', 'Log injury'), [
    { name: 'area', label: L('مكان الوجع', 'Where it hurts'), type: 'select', options: Object.entries(INJ_NAME).map(([k, v]) => [k, L(v[0], v[1])]) },
    { name: 'since', label: L('من إمتى', 'Since'), type: 'date', value: state.today },
    { name: 'note', label: L('تفاصيل (اختياري)', 'Details (optional)'), placeholder: L('مثال: وجع لما بنزل سكوات', 'e.g. hurts when squatting') },
  ], async (v) => { await api('/member/injuries', 'POST', v); MY_INJ = null; }));
  on('[data-heal]', (b) => act(async () => { await api('/member/injuries/' + b.dataset.heal, 'PUT', { healed: true }); MY_INJ = null; }, L('الحمد لله على السلامة', 'Glad you’re better')));
  on('[data-unheal]', (b) => act(async () => { await api('/member/injuries/' + b.dataset.unheal, 'PUT', { healed: false }); MY_INJ = null; }));
  on('[data-idel]', (b) => confirm(L('تمسحها؟', 'Delete it?')) && act(async () => { await api('/member/injuries/' + b.dataset.idel, 'DELETE'); MY_INJ = null; }));
}

/* ---------- 13) قياسات الجسم ---------- */
const MEAS = [['waist', 'الوسط', 'Waist'], ['chest', 'الصدر', 'Chest'], ['arm', 'الدراع', 'Arm'], ['hips', 'الحوض', 'Hips'], ['thigh', 'الفخذ', 'Thigh'], ['calf', 'السمانة', 'Calf'], ['neck', 'الرقبة', 'Neck']];
let measKey = 'waist';
async function measuresPage() {
  const rows = await api('/member/measures'), last = rows.at(-1), first = rows[0];
  const pts = rows.filter((r) => r[measKey] != null).map((r) => ({ day: r.day, v: r[measKey] }));
  const lastOf = (k) => [...rows].reverse().find((r) => r[k] != null)?.[k], firstOf = (k) => rows.find((r) => r[k] != null)?.[k];
  shell('more', `${head(L('قياسات الجسم', 'Body measurements'), L('المازورة بتقول الحقيقة أكتر من الميزان', 'The tape tells more truth than the scale'), `<button class="btn" id="madd">${icon('plus', 17)} ${L('قياس جديد', 'New entry')}</button>`)}
    ${rows.length ? `<div class="meas-grid">${MEAS.map(([k, ar, en]) => { const l = lastOf(k), f = firstOf(k), dd = l != null && f != null ? Math.round((l - f) * 10) / 10 : null; return `<button class="card meas ${measKey === k ? 'on' : ''}" data-mk="${k}"><small>${L(ar, en)}</small><b><span class="num">${l ?? '—'}</span> <em>${L('سم', 'cm')}</em></b>${dd ? `<span class="tag ${(k === 'waist' || k === 'hips') === dd < 0 ? 'ok' : ''}"><span class="num">${dd > 0 ? '+' : ''}${dd}</span></span>` : '<span class="tag">—</span>'}</button>`; }).join('')}</div>
      <div class="card"><div class="ch"><h2>${L(MEAS.find((m) => m[0] === measKey)[1], MEAS.find((m) => m[0] === measKey)[2])}</h2><small class="muted">${dateAr(first.day)} ← ${dateAr(last.day)}</small></div>${lineChart(pts, 'v', L('سم', 'cm'))}</div>
      <div class="card"><div class="ch"><h2>${L('السجل', 'History')}</h2></div><div class="table-wrap"><table><thead><tr><th>${L('اليوم', 'Day')}</th>${MEAS.map((m) => `<th>${L(m[1], m[2])}</th>`).join('')}<th></th></tr></thead><tbody>${[...rows].reverse().map((r) => `<tr><td>${dateAr(r.day)}</td>${MEAS.map((m) => `<td class="num">${r[m[0]] ?? '—'}</td>`).join('')}<td><button class="ibtn sm" data-mdel="${r.id}">${icon('trash-2', 14)}</button></td></tr>`).join('')}</tbody></table></div></div>`
    : `<div class="card build-empty">${icon('ruler', 34)}<h2>${L('سجّل أول قياس', 'Log your first measurements')}</h2><p class="muted">${L('قيس الصبح قبل الأكل، والمازورة على الجلد من غير شد', 'Measure in the morning before eating, tape snug on skin')}</p></div>`}`);
  on('[data-mk]', (b) => { measKey = b.dataset.mk; measuresPage(); });
  on('[data-mdel]', (b) => confirm(L('تمسح القياس؟', 'Delete entry?')) && act(() => api('/member/measures/' + b.dataset.mdel, 'DELETE')));
  on('#madd', () => form(L('قياس جديد (بالسنتي)', 'New entry (cm)'), [{ name: 'day', label: L('اليوم', 'Day'), type: 'date', value: state.today }, ...MEAS.map(([k, ar, en]) => ({ name: k, label: L(ar, en), type: 'number', step: '0.1', value: lastOf(k) ?? '' }))], (v) => api('/member/measures', 'POST', v)));
}

/* ---------- 14) مجتمع الصالة ---------- */
const POST_KIND = { post: ['بوست', 'Post', 'message-circle'], win: ['إنجاز', 'Win', 'trophy'], news: ['خبر من الصالة', 'Gym news', 'megaphone'] };
async function feedPage() {
  const list = await api('/feed'), me = state.me, mod = me.role === 'owner' && me.perm !== 'reception';
  let photo = null, kind = 'post';
  shell('feed', `${head(L('مجتمع الصالة', 'Gym community'), L('شارك إنجازك، شجّع غيرك، واعرف أخبار الصالة', 'Share wins, cheer others on, catch gym news'))}
    <form class="card composer" id="pf"><div class="row" style="align-items:flex-start;gap:12px">${av(me, 42)}<textarea name="body" rows="2" placeholder="${L('شارك حاجة مع أعضاء الصالة…', 'Share something with the gym…')}"></textarea></div>
      <div id="pfimg"></div><div class="comp-bar"><div class="chips">${Object.entries(POST_KIND).filter(([k]) => k !== 'news' || isStaff()).map(([k, v], i) => `<button type="button" class="chip ${i ? '' : 'on'}" data-pk="${k}">${icon(v[2], 14)} ${L(v[0], v[1])}</button>`).join('')}</div><span style="display:flex;gap:8px"><button type="button" class="ibtn" id="pfph">${icon('camera', 18)}</button><button class="btn sm">${L('انشر', 'Post')}</button></span></div></form>
    <div class="feed">${list.length ? list.map((p) => `<article class="card post ${p.kind} ${p.hidden ? 'hid' : ''}" data-id="${p.id}">
      <div class="row">${who({ id: p.user_id, name: p.name, photo_v: p.photo_v }, `${p.role === 'member' ? '' : tr(ROLE[p.role]) + ' · '}${ago(p.created_at)}`, 40)}<span class="post-tags">${p.pinned ? `<span class="tag acc">${icon('pin', 12)} ${L('مثبّت', 'Pinned')}</span>` : ''}${p.kind !== 'post' ? `<span class="tag">${icon(POST_KIND[p.kind][2], 12)} ${L(POST_KIND[p.kind][0], POST_KIND[p.kind][1])}</span>` : ''}${p.hidden ? `<span class="tag bad">${L('مخفي', 'Hidden')}</span>` : ''}</span></div>
      ${p.body ? `<p class="post-b">${esc(p.body).replace(/\n/g, '<br>')}</p>` : ''}${p.has_photo ? `<img class="post-img" loading="lazy" src="/api/feed-photo/${p.id}" alt="">` : ''}
      <div class="post-act"><button class="${p.liked ? 'on' : ''}" data-like="${p.id}">${icon('heart', 18)} <span class="num">${p.likes || ''}</span></button><button data-cm="${p.id}">${icon('message-circle', 18)} <span class="num">${p.ncom || ''}</span></button>
        <span class="sp"></span>${mod ? `<button data-pin="${p.id}" title="${L('تثبيت', 'Pin')}">${icon('pin', 17)}</button><button data-hide="${p.id}" title="${L('إخفاء', 'Hide')}">${icon(p.hidden ? 'eye' : 'eye-off', 17)}</button>` : ''}${mod || p.user_id === me.id ? `<button data-pdel="${p.id}">${icon('trash-2', 17)}</button>` : ''}</div>
      ${p.comments.length ? `<div class="cmts">${p.comments.map((c) => `<div class="cmt">${av({ id: c.user_id, name: c.name, photo_v: c.photo_v }, 28)}<span><b>${esc(c.name.split(' ')[0])}</b> ${esc(c.body)}</span></div>`).join('')}${p.ncom > 3 ? `<small class="muted">${L(`و${p.ncom - 3} تعليقات كمان`, `+${p.ncom - 3} more`)}</small>` : ''}</div>` : ''}
      <form class="cmt-f" data-cf="${p.id}" hidden><input placeholder="${L('اكتب تعليق…', 'Write a comment…')}"><button class="ibtn sm">${icon('send-horizontal', 16)}</button></form></article>`).join('') : `<div class="card">${empty('messages-square', L('لسه مفيش بوستات، ابدأ إنت', 'No posts yet, be the first'))}</div>`}</div>`);
  const f = $('#pf');
  on('[data-pk]', (b) => { kind = b.dataset.pk; $$('[data-pk]').forEach((x) => x.classList.toggle('on', x === b)); });
  on('#pfph', () => pickImg8((d) => { photo = d; $('#pfimg').innerHTML = `<div class="pf-img"><img src="${d}"><button type="button" class="ibtn sm" id="pfx">${icon('x', 14)}</button></div>`; on('#pfx', () => { photo = null; $('#pfimg').innerHTML = ''; }); }));
  f.onsubmit = (e) => { e.preventDefault(); act(() => api('/feed', 'POST', { body: f.body.value, kind, photo }), L('اتنشر', 'Posted')); };
  on('[data-like]', async (b) => { try { const r = await api(`/feed/${b.dataset.like}/like`, 'POST'); b.classList.toggle('on', r.liked); b.querySelector('.num').textContent = r.likes || ''; if (r.liked) native.tap?.(); } catch (e) { toast(e.message); } });
  on('[data-cm]', (b) => { const fm = $(`[data-cf="${b.dataset.cm}"]`); fm.hidden = !fm.hidden; if (!fm.hidden) fm.querySelector('input').focus(); });
  $$('[data-cf]').forEach((fm) => { fm.onsubmit = (e) => { e.preventDefault(); const v = fm.querySelector('input').value.trim(); if (v) act(() => api(`/feed/${fm.dataset.cf}/comments`, 'POST', { body: v })); }; });
  on('[data-pin]', (b) => { const p = list.find((x) => x.id === +b.dataset.pin); act(() => api('/feed/' + p.id, 'PUT', { pinned: !p.pinned })); });
  on('[data-hide]', (b) => { const p = list.find((x) => x.id === +b.dataset.hide); act(() => api('/feed/' + p.id, 'PUT', { hidden: !p.hidden }), p.hidden ? L('ظهر تاني', 'Visible again') : L('اتخفى عن الأعضاء', 'Hidden from members')); });
  on('[data-pdel]', (b) => confirm(L('تمسح البوست؟', 'Delete the post?')) && act(() => api('/feed/' + b.dataset.pdel, 'DELETE')));
}

/* ---------- 15) الفعاليات ---------- */
async function eventsPage() {
  const list = await api('/events'), staff = isStaff();
  shell('more', `${head(L('الفعاليات', 'Events'), L('بطولات، أيام مفتوحة، ورش، وتحديات جماعية', 'Competitions, open days, workshops and group challenges'), staff ? `<button class="btn" id="eadd">${icon('plus', 17)} ${L('فعالية جديدة', 'New event')}</button>` : '')}
    ${list.length ? `<div class="grid g3">${list.map((e) => { const full = e.cap && e.going >= e.cap; return `<div class="pcard ev"><div class="pcard-img" style="${ph(e.photo || 'group')}"><div class="corner"><span class="tag">${dateAr(e.day)} · ${time12(e.time)}</span>${e.mine ? `<span class="tag" style="background:var(--accent);color:var(--on-accent)">${L('رايح', 'Going')}</span>` : ''}</div><h2>${esc(e.title)}</h2><small>${icon('map-pin', 13)} ${esc(e.place || state.gym.name)}</small></div>
      <div class="pcard-body">${e.body ? `<p class="small">${esc(e.body)}</p>` : ''}<div class="row small"><span class="muted">${e.price ? `<span class="num">${e.price}</span> ${esc(state.gym.currency || 'ر.س')}` : L('مجاني', 'Free')}</span><b><span class="num">${e.going}</span>${e.cap ? `/<span class="num">${e.cap}</span>` : ''} ${L('رايح', 'going')}</b></div>${e.cap ? `<div class="meter"><i style="width:${Math.min(100, (e.going / e.cap) * 100)}%"></i></div>` : ''}
        ${staff ? `<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-epp="${e.id}">${icon('users', 15)} ${L('المشتركين', 'Attendees')}</button><button class="btn line sm" data-eed="${e.id}">${icon('pencil', 15)}</button><button class="btn line sm" data-edel="${e.id}">${icon('trash-2', 15)}</button></div>`
        : `<button class="btn ${e.mine ? 'line' : ''}" data-rsvp="${e.id}" ${full && !e.mine ? 'disabled' : ''}>${e.mine ? L('مش هقدر أجي', "Can't make it") : full ? L('الأماكن خلصت', 'Full') : `${icon('party-popper', 16)} ${L('هحضر (+5 نقط)', "I'm in (+5 pts)")}`}</button>`}</div></div>`; }).join('')}</div>`
    : `<div class="card">${empty('party-popper', L('مفيش فعاليات جاية دلوقتي', 'No upcoming events'))}</div>`}`);
  const evForm = (e) => form(e ? L('تعديل الفعالية', 'Edit event') : L('فعالية جديدة', 'New event'), [
    { name: 'title', label: L('الاسم', 'Title'), required: true, value: e?.title, placeholder: L('مثال: بطولة الديدلفت', 'e.g. Deadlift competition') },
    { name: 'day', label: L('اليوم', 'Day'), type: 'date', required: true, value: e?.day || state.today },
    { name: 'time', label: L('الساعة', 'Time'), type: 'time', value: e?.time || '18:00' },
    { name: 'place', label: L('المكان', 'Place'), value: e?.place, placeholder: L('مثال: الصالة الرئيسية', 'e.g. Main hall') },
    { name: 'cap', label: L('أقصى عدد (0 = مفتوح)', 'Capacity (0 = open)'), type: 'number', value: e?.cap ?? 0 },
    { name: 'price', label: L('السعر (0 = مجاني)', 'Price (0 = free)'), type: 'number', value: e?.price ?? 0 },
    { name: 'body', label: L('التفاصيل', 'Details'), type: 'textarea', value: e?.body },
    { html: photoPick('photo', e?.photo || 'group') },
  ], (v) => (e ? api('/events/' + e.id, 'PUT', v) : api('/events', 'POST', v)));
  on('#eadd', () => evForm());
  on('[data-eed]', (b) => evForm(list.find((x) => x.id === +b.dataset.eed)));
  on('[data-edel]', (b) => confirm(L('تلغي الفعالية؟', 'Cancel this event?')) && act(() => api('/events/' + b.dataset.edel, 'DELETE')));
  on('[data-rsvp]', (b) => act(async () => { const r = await api(`/events/${b.dataset.rsvp}/rsvp`, 'POST'); toast(r.going ? L('اتسجلت، نشوفك هناك 🎉', 'You’re in, see you there 🎉') : L('اتلغى حضورك', 'RSVP cancelled')); }));
  on('[data-epp]', async (b) => { const ppl = await api(`/events/${b.dataset.epp}/people`); const el = sheet(`<h2>${L('المشتركين', 'Attendees')} (<span class="num">${ppl.length}</span>)</h2>${ppl.length ? `<div class="list">${ppl.map((p) => `<a href="#/member/${p.id}">${who(p, `<span class="num">${esc(p.phone)}</span>`)}</a>`).join('')}</div>` : empty('users', L('لسه محدش سجّل', 'Nobody yet'))}<div class="actions"><button class="btn line" data-x>${L('قفل', 'Close')}</button></div>`); translateNode(el); });
}

/* ---------- 16) النقاط والمكافآت ---------- */
const RW_ICONS = ['gift', 'coffee', 'shirt', 'dumbbell', 'ticket', 'cup-soda', 'crown', 'star'];
const PT_WHY = { checkin: ['حضور', 'Check-in', 'scan-line'], workout: ['تمرين', 'Workout', 'dumbbell'], run: ['جري', 'Run', 'footprints'], event: ['فعالية', 'Event', 'party-popper'], post: ['بوست', 'Post', 'messages-square'], bonus: ['هدية', 'Bonus', 'gift'] };
const RD_ST = { new: ['مستني التسليم', 'Waiting', 'warn'], done: ['اتسلّمت', 'Collected', 'ok'], cancelled: ['اتلغت', 'Cancelled', 'bad'] };
async function rewardsPage() {
  if (state.me.role === 'owner') return rewardsAdmin();
  const d = await api('/points'), lv = d.level, frac = lv.next ? (d.earned - lv.from) / (lv.next - lv.from) : 1;
  shell('more', `${head(L('النقاط والمكافآت', 'Points & rewards'), L('كل حضور وتمرين وجري بيجيبلك نقط، بدّلها بهدايا من الصالة', 'Every visit, workout and run earns points; swap them for gym rewards'))}
    <section class="pts-hero"><div><small>${L('رصيدك', 'Your balance')}</small><b class="num">${d.balance}</b><span>${L('نقطة', 'points')}</span></div>
      <div class="lvl"><span class="tag acc">${icon('crown', 13)} ${L(lv.ar, lv.en)}</span><div class="meter"><i style="width:${Math.round(frac * 100)}%"></i></div><small>${lv.next ? L(`باقي <span class="num">${lv.next - d.earned}</span> نقطة لمستوى ${lv.next_ar}`, `<span class="num">${lv.next - d.earned}</span> pts to ${lv.next_en}`) : L('وصلت لأعلى مستوى 👑', 'Top level reached 👑')}</small></div></section>
    <div class="earn"><span>${icon('scan-line', 15)} ${L('حضور +10', 'Check-in +10')}</span><span>${icon('dumbbell', 15)} ${L('تمرين +15', 'Workout +15')}</span><span>${icon('footprints', 15)} ${L('كل كيلو جري +3', 'Each km +3')}</span><span>${icon('party-popper', 15)} ${L('فعالية +5', 'Event +5')}</span></div>
    <div class="ch"><h2>${L('متجر المكافآت', 'Reward store')}</h2></div>
    <div class="grid g3">${d.rewards.map((r) => `<div class="card rw ${d.balance >= r.cost ? '' : 'lock'}"><span class="rw-ic">${icon(r.icon || 'gift', 24)}</span><b>${esc(r.title)}</b>${r.body ? `<small class="muted">${esc(r.body)}</small>` : ''}<div class="row"><span class="tag acc"><span class="num">${r.cost}</span> ${L('نقطة', 'pts')}</span>${r.stock != null ? `<small class="muted">${L(`باقي ${r.stock}`, `${r.stock} left`)}</small>` : ''}</div><button class="btn sm" data-redeem="${r.id}" ${d.balance >= r.cost && (r.stock == null || r.stock > 0) ? '' : 'disabled'}>${d.balance >= r.cost ? L('بدّل', 'Redeem') : icon('lock', 14)}</button></div>`).join('') || `<div class="card">${empty('gift', L('الصالة لسه ما ضافتش مكافآت', 'No rewards yet'))}</div>`}</div>
    <div class="grid g2">
      <div class="card"><div class="ch"><h2>${L('مكافآتي', 'My rewards')}</h2></div>${d.mine.length ? `<div class="list">${d.mine.map((x) => `<div class="row"><span><b>${esc(x.title)}</b><small class="muted"> · <span class="num" dir="ltr">${x.code}</span></small></span><span class="tag ${RD_ST[x.status][2]}">${L(RD_ST[x.status][0], RD_ST[x.status][1])}</span></div>`).join('')}</div><p class="muted small">${L('ورّي الكود للاستقبال عشان تستلم', 'Show the code at reception to collect')}</p>` : `<p class="muted small">${L('لسه ما بدّلتش حاجة', 'Nothing redeemed yet')}</p>`}</div>
      <div class="card"><div class="ch"><h2>${icon('trophy', 18)} ${L('أبطال النقط الشهر ده', 'Points leaders this month')}</h2></div><div class="list">${d.board.map((r, i) => `<div class="row ${r.id === state.me.id ? 'me' : ''}"><span class="who"><span class="rank num">${i + 1}</span>${av(r, 32)}<b>${esc(r.name)}</b></span><b class="num">${r.n}</b></div>`).join('')}</div></div></div>
    <div class="card"><div class="ch"><h2>${L('آخر النقط', 'Recent points')}</h2></div><div class="list">${d.history.map((h) => { const w = PT_WHY[h.reason] || PT_WHY.bonus; return `<div class="row"><span class="who"><span class="stat-ic" style="margin:0">${icon(w[2], 16)}</span><span><b>${L(w[0], w[1])}</b><small>${dateAr(h.created_at.slice(0, 10))}</small></span></span><b class="num ok-t">+${h.pts}</b></div>`; }).join('')}</div></div>`);
  on('[data-redeem]', (b) => { const r = d.rewards.find((x) => x.id === +b.dataset.redeem); if (confirm(L(`تبدّل ${r.cost} نقطة بـ «${r.title}»؟`, `Spend ${r.cost} points on “${r.title}”?`))) act(async () => { const x = await api(`/rewards/${r.id}/redeem`, 'POST'); toast(L(`تمام! الكود ${x.code}`, `Done! Code ${x.code}`)); }); });
}
async function rewardsAdmin() {
  const d = await api('/rewards/admin'), canEdit = isFull();
  shell('more', `${head(L('النقاط والمكافآت', 'Points & rewards'), L('الأعضاء بيجمعوا نقط بالحضور والتمرين، ويبدلوها بمكافآت إنت بتحددها', 'Members earn points by attending and training, and redeem rewards you define'), canEdit ? `<button class="btn" id="rwadd">${icon('plus', 17)} ${L('مكافأة جديدة', 'New reward')}</button>` : '')}
    <div class="card"><div class="ch"><h2>${L('طلبات الاستلام', 'Redemptions')}</h2></div>${d.redemptions.length ? `<div class="list">${d.redemptions.map((x) => `<div class="row">${who(x, `${esc(x.title)} · <span class="num" dir="ltr">${x.code}</span>`, 38)}${x.status === 'new' ? `<span style="display:flex;gap:6px"><button class="btn sm" data-rdone="${x.id}">${icon('check', 15)} ${L('سلّمت', 'Handed over')}</button><button class="btn line sm" data-rcan="${x.id}">${L('إلغاء', 'Cancel')}</button></span>` : `<span class="tag ${RD_ST[x.status][2]}">${L(RD_ST[x.status][0], RD_ST[x.status][1])}</span>`}</div>`).join('')}</div>` : `<p class="muted small">${L('مفيش طلبات', 'No requests')}</p>`}</div>
    <div class="grid g3">${d.rewards.map((r) => `<div class="card rw"><span class="rw-ic">${icon(r.icon || 'gift', 24)}</span><b>${esc(r.title)}</b>${r.body ? `<small class="muted">${esc(r.body)}</small>` : ''}<div class="row"><span class="tag acc"><span class="num">${r.cost}</span> ${L('نقطة', 'pts')}</span><small class="muted">${L(`اتبدّلت ${r.used}`, `${r.used} redeemed`)}${r.stock != null ? ` · ${L(`باقي ${r.stock}`, `${r.stock} left`)}` : ''}</small></div>${canEdit ? `<div style="display:flex;gap:6px"><button class="btn line sm" data-rwed="${r.id}">${icon('pencil', 15)}</button><button class="btn line sm" data-rwdel="${r.id}">${icon('trash-2', 15)}</button></div>` : ''}</div>`).join('')}</div>`);
  const rwForm = (r) => form(r ? L('تعديل المكافأة', 'Edit reward') : L('مكافأة جديدة', 'New reward'), [
    { name: 'title', label: L('الاسم', 'Title'), required: true, value: r?.title, placeholder: L('مثال: شيكر بلوجو الصالة', 'e.g. Branded shaker') },
    { name: 'cost', label: L('كام نقطة', 'Points'), type: 'number', required: true, value: r?.cost ?? 300 },
    { name: 'stock', label: L('الكمية (فاضي = مفتوح)', 'Stock (blank = unlimited)'), type: 'number', value: r?.stock ?? '' },
    { name: 'body', label: L('وصف قصير', 'Short description'), value: r?.body },
    { name: 'icon', label: L('الأيقونة', 'Icon'), type: 'select', value: r?.icon || 'gift', options: RW_ICONS.map((i) => [i, i]) },
  ], (v) => (r ? api('/rewards/' + r.id, 'PUT', v) : api('/rewards', 'POST', v)));
  on('#rwadd', () => rwForm());
  on('[data-rwed]', (b) => rwForm(d.rewards.find((x) => x.id === +b.dataset.rwed)));
  on('[data-rwdel]', (b) => confirm(L('توقف المكافأة دي؟', 'Retire this reward?')) && act(() => api('/rewards/' + b.dataset.rwdel, 'DELETE')));
  on('[data-rdone]', (b) => act(() => api(`/redemptions/${b.dataset.rdone}/done`, 'POST'), L('اتسلّمت', 'Marked collected')));
  on('[data-rcan]', (b) => confirm(L('تلغي الطلب؟ النقط هترجع للعضو', 'Cancel? Points go back to the member')) && act(() => api(`/redemptions/${b.dataset.rcan}/cancel`, 'POST')));
}

/* ---------- 17) زميل التمرين ---------- */
const BTIME = { morning: ['الصبح', 'Morning'], noon: ['الضهر', 'Midday'], evening: ['بالليل بدري', 'Evening'], night: ['متأخر', 'Late night'] };
const BLEVEL = { beginner: ['مبتدئ', 'Beginner'], mid: ['متوسط', 'Intermediate'], pro: ['متقدم', 'Advanced'] };
const BGOAL = [['', '—'], ['تضخيم', 'تضخيم'], ['تخسيس', 'تخسيس'], ['لياقة', 'لياقة'], ['قوة', 'قوة'], ['جري', 'جري']];
async function buddyPage() {
  const d = await api('/member/buddy'), me = d.me || { on: false, time: 'evening', level: 'mid', goal: '' }, uid = state.me.id;
  const inc = d.requests.filter((r) => r.to_id === uid && r.status === 'new'), out = d.requests.filter((r) => r.from_id === uid && r.status === 'new'), ok = d.requests.filter((r) => r.status === 'ok');
  shell('more', `${head(L('زميل تمرين', 'Workout buddy'), L('لاقي حد من الصالة يتمرن معاك في نفس الميعاد ونفس الهدف', 'Find a gym member with your schedule and goal'))}
    <form class="card" id="bf"><div class="ch"><h2>${icon('handshake', 18)} ${L('بياناتي', 'My preferences')}</h2><label class="switch"><input type="checkbox" name="on" ${me.on ? 'checked' : ''}><span></span> ${L('ظاهر للزملاء', 'Visible')}</label></div>
      <div class="grid g3"><label>${L('بتتمرن إمتى', 'When you train')}<select name="time">${Object.entries(BTIME).map(([k, v]) => `<option value="${k}" ${me.time === k ? 'selected' : ''}>${L(v[0], v[1])}</option>`).join('')}</select></label><label>${L('هدفك', 'Goal')}<select name="goal">${BGOAL.map(([k, l]) => `<option value="${k}" ${me.goal === k ? 'selected' : ''}>${tr(l)}</option>`).join('')}</select></label><label>${L('مستواك', 'Level')}<select name="level">${Object.entries(BLEVEL).map(([k, v]) => `<option value="${k}" ${me.level === k ? 'selected' : ''}>${L(v[0], v[1])}</option>`).join('')}</select></label></div>
      <label>${L('كلمة عنك (اختياري)', 'About you (optional)')}<input name="note" value="${esc(me.note || '')}" placeholder="${L('مثال: بحب أتمرن رجل يوم السبت', 'e.g. Leg day on Saturdays')}"></label><button class="btn">${L('حفظ', 'Save')}</button><p class="muted small">${L('بنعرض اسمك الأول بس، ونفس النوع (رجالة مع رجالة، وستات مع ستات)', 'Only your first name is shown, and only to the same gender')}</p></form>
    ${inc.length ? `<div class="card"><div class="ch"><h2>${L('طلبات ليك', 'Requests for you')}</h2></div><div class="list">${inc.map((r) => `<div class="row">${who({ id: r.from_id, name: r.from_name, photo_v: r.from_photo }, L('عايز يتمرن معاك', 'Wants to train with you'), 40)}<span style="display:flex;gap:6px"><button class="btn sm" data-bok="${r.id}">${L('موافق', 'Accept')}</button><button class="btn line sm" data-bno="${r.id}">${L('لا', 'Decline')}</button></span></div>`).join('')}</div></div>` : ''}
    ${ok.length ? `<div class="card"><div class="ch"><h2>${L('زمايلي', 'My buddies')}</h2></div><div class="list">${ok.map((r) => { const o = r.from_id === uid ? { id: r.to_id, name: r.to_name, photo_v: r.to_photo } : { id: r.from_id, name: r.from_name, photo_v: r.from_photo }; return `<div class="row">${who(o, '', 40)}<a class="btn sm" href="#/chat/${o.id}">${icon('message-circle', 15)} ${L('كلّمه', 'Message')}</a></div>`; }).join('')}</div></div>` : ''}
    <div class="ch"><h2>${L('مقترحين ليك', 'Suggested for you')}</h2></div>
    ${!me.on ? `<div class="card">${empty('handshake', L('شغّل «ظاهر للزملاء» عشان نلاقيلك زميل', 'Turn on “Visible” to find a buddy'))}</div>` : d.matches.length ? `<div class="grid g3">${d.matches.map((m) => `<div class="card buddy-c">${av(m, 64)}<b>${esc(m.name)}</b><div class="why">${m.time ? `<span class="tag ${m.time === me.time ? 'acc' : ''}">${icon('clock', 12)} ${L(BTIME[m.time][0], BTIME[m.time][1])}</span>` : ''}${m.goal ? `<span class="tag ${m.goal === me.goal ? 'acc' : ''}">${icon('target', 12)} ${tr(m.goal)}</span>` : ''}<span class="tag">${L(BLEVEL[m.level]?.[0] || '', BLEVEL[m.level]?.[1] || '')}</span></div>${m.note ? `<small class="muted">«${esc(m.note)}»</small>` : ''}<div class="match"><i style="width:${m.score}%"></i></div><small class="muted">${L(`توافق ${m.score}%`, `${m.score}% match`)}</small><button class="btn sm" data-breq="${m.id}">${icon('user-plus', 15)} ${L('اطلب تتمرنوا سوا', 'Ask to train')}</button></div>`).join('')}</div>` : `<div class="card">${empty('users', L('مفيش حد متاح دلوقتي، جرّب بعدين', 'Nobody available now, try later'))}</div>`}
    ${out.length ? `<p class="muted small">${L(`مستني رد من: ${out.map((r) => esc(r.to_name)).join('، ')}`, `Waiting on: ${out.map((r) => esc(r.to_name)).join(', ')}`)}</p>` : ''}`);
  $('#bf').onsubmit = (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); v.on = !!v.on; act(() => api('/member/buddy', 'PUT', v), L('اتحفظ', 'Saved')); };
  on('[data-breq]', (b) => act(() => api('/member/buddy/' + b.dataset.breq, 'POST'), L('اتبعت الطلب', 'Request sent')));
  on('[data-bok]', (b) => act(() => api(`/buddy-requests/${b.dataset.bok}/accept`, 'POST'), L('اتفقتوا! ابعتله رسالة', 'Matched! Send a message')));
  on('[data-bno]', (b) => act(() => api(`/buddy-requests/${b.dataset.bno}/decline`, 'POST')));
}

/* ---------- 18) قايمة المشتريات وتحضير الأكل ---------- */
const GROC_CAT = { protein: 'لحوم وفراخ وسمك', egg: 'بيض وألبان', grain: 'نشويات وخبز', legume: 'بقوليات', veg: 'خضار', fruit: 'فواكه', nuts: 'مكسرات وبذور' };
const PREP_TIPS = [['flame', 'اشوي الفراخ كلها مرة واحدة يوم الجمعة، وقسمها على علب', 'Grill all the chicken on Friday and portion it into boxes'], ['clock', 'الرز والمكرونة يتطبخوا على 3 أيام بالكتير في التلاجة', 'Cooked rice and pasta keep 3 days max in the fridge'], ['snowflake', 'جمّد وجبات آخر الأسبوع من أوله، وطلّعها بليل', 'Freeze end-of-week meals and thaw them overnight'], ['salad', 'اغسل وقطّع الخضار مرة واحدة، وحطها في علب بمناديل', 'Wash and chop veg once, store with a paper towel'], ['scale', 'استعمل ميزان مطبخ أول أسبوعين لحد ما عينك تتعلم الكميات', 'Use a kitchen scale for two weeks until you can eyeball portions'], ['droplet', 'جهّز إزايز المية من بليل عشان تشرب كفاية', 'Fill water bottles the night before']];
async function groceryPage() {
  const d = await api('/member/nutrition'), days = Number(localStorage.getItem('gym-groc-days') || 7);
  let checks = {}; try { checks = JSON.parse(localStorage.getItem('gym-groc') || '{}'); } catch {}
  if (!d.plan) { shell('more', `${head(L('قايمة المشتريات', 'Grocery list'), '')}<div class="card build-empty">${icon('shopping-cart', 34)}<h2>${L('محتاج نظام أكل الأول', 'You need a meal plan first')}</h2><p class="muted">${L('اعمل نظامك في صفحة الأكل، وإحنا نطلعلك قايمة المشتريات', 'Create your plan on the Food page and we’ll build the list')}</p><a class="btn" href="#/diet">${L('روح للأكل', 'Go to food')}</a></div>`); return; }
  const sum = {};
  for (const m of d.plan.meals) for (const it of m.items) sum[it.food_id] = (sum[it.food_id] || 0) + it.grams * days;
  const byCat = {};
  for (const [id, g] of Object.entries(sum)) { const f = FOOD[id]; if (!f) continue; const c = GROC_CAT[f.cat] ? f.cat : 'other'; (byCat[c] ||= []).push({ f, g }); }
  const qty = (f, g) => (g >= 1000 ? `<span class="num">${(g / 1000).toFixed(1)}</span> ${L('كيلو', 'kg')}` : `<span class="num">${Math.round(g / 10) * 10}</span> ${L('جم', 'g')}`) + (f.uG && f.uG !== 100 && (f.cat === 'egg' || f.cat === 'fruit' || f.cat === 'grain') ? ` <small class="muted">(≈ <span class="num">${Math.max(1, Math.round(g / f.uG))}</span> ${L(f.uAr, f.uEn)})</small>` : '');
  const total = Object.keys(sum).length, done = Object.keys(sum).filter((k) => checks[k]).length;
  shell('more', `${head(L('قايمة المشتريات', 'Grocery list'), L('محسوبة من نظام أكلك، علّم على اللي اشتريته', 'Built from your meal plan; tick what you’ve bought'), `<button class="btn line" id="gshare">${icon('share-2', 16)} ${L('شارك', 'Share')}</button>`)}
    <div class="card row"><div class="seg">${[3, 7, 14].map((n) => `<button class="${days === n ? 'on' : ''}" data-gd="${n}">${L(`${n} أيام`, `${n} days`)}</button>`).join('')}</div><span class="muted small"><span class="num">${done}</span>/<span class="num">${total}</span> ${L('اشتريتهم', 'bought')}</span><button class="link small" id="gclr">${L('ابدأ من جديد', 'Reset')}</button></div>
    <div class="grid g2">${Object.entries(byCat).map(([c, items]) => `<div class="card"><div class="ch"><h2>${tr(GROC_CAT[c] || 'أخرى')}</h2></div><div class="groc">${items.sort((a, b) => b.g - a.g).map(({ f, g }) => `<label class="${checks[f.id] ? 'done' : ''}"><input type="checkbox" data-g="${f.id}" ${checks[f.id] ? 'checked' : ''}><span>${esc(L(f.ar, f.en))}</span><b>${qty(f, g)}</b></label>`).join('')}</div></div>`).join('')}</div>
    <div class="card"><div class="ch"><h2>${icon('chef-hat', 18)} ${L('تحضير الأكل للأسبوع', 'Weekly meal prep')}</h2></div><div class="tips">${PREP_TIPS.map(([ic, a, e]) => `<div>${icon(ic, 18)}<span>${L(a, e)}</span></div>`).join('')}</div></div>`);
  on('[data-gd]', (b) => { localStorage.setItem('gym-groc-days', b.dataset.gd); groceryPage(); });
  $$('[data-g]').forEach((c) => { c.onchange = () => { checks[c.dataset.g] = c.checked; localStorage.setItem('gym-groc', JSON.stringify(checks)); c.closest('label').classList.toggle('done', c.checked); }; });
  on('#gclr', () => { localStorage.removeItem('gym-groc'); groceryPage(); });
  on('#gshare', async () => { const txt = Object.entries(byCat).map(([c, items]) => `${tr(GROC_CAT[c] || 'أخرى')}:\n` + items.map(({ f, g }) => `- ${L(f.ar, f.en)} ${g >= 1000 ? (g / 1000).toFixed(1) + (lang === 'en' ? ' kg' : ' كيلو') : Math.round(g / 10) * 10 + (lang === 'en' ? ' g' : ' جم')}`).join('\n')).join('\n\n'); try { if (navigator.share) await navigator.share({ text: txt }); else { await navigator.clipboard.writeText(txt); toast(L('اتنسخت القايمة', 'List copied')); } } catch {} });
}

/* ---------- 19) أكل المطاعم ---------- */
const EAT_TIPS = [['اطلب الفراخ مشوية بدل المقلية، بتوفر 150 لـ 300 سعرة', 'Choose grilled over fried: saves 150–300 kcal'], ['شيل الصوص أو اطلبه على جنب', 'Skip the sauce or get it on the side'], ['المشروب الغازي الدايت أو مية بدل العادي', 'Diet soda or water instead of regular'], ['البطاطس الصغيرة أو سلطة بدلها', 'Small fries or a salad instead'], ['ربع فرخة بالرز أحسن من نص فرخة بالبطاطس', 'A quarter chicken with rice beats half with fries']];
function eatoutPage() {
  const list = FOODS.filter((f) => f.cat === 'rest');
  shell('more', `${head(L('أكل المطاعم', 'Eating out'), L('سعرات الوجبات المشهورة تقريباً، وتسجلها في يومك بضغطة', 'Approximate calories of popular meals; log them in one tap'))}
    <div class="search">${icon('search', 18)}<input id="eq" placeholder="${L('البيك، ماك، شاورما…', 'Albaik, McDonald’s, shawarma…')}" autocomplete="off"></div>
    <div class="eat-grid" id="elist">${list.map((f) => { const k = Math.round((f.kcal * f.uG) / 100), p = Math.round((f.p * f.uG) / 100); return `<div class="card eat" data-q="${esc((f.ar + ' ' + f.en).toLowerCase())}"><div><b>${esc(L(f.ar, f.en))}</b><small class="muted">${esc(L(f.uAr, f.uEn))}</small></div><div class="eat-n"><span class="kc"><b class="num">${k}</b><small>${L('سعرة', 'kcal')}</small></span><span><b class="num">${p}</b><small>${L('بروتين', 'protein')}</small></span></div><button class="btn sm line" data-eat="${f.id}">${icon('plus', 15)} ${L('سجّل', 'Log')}</button></div>`; }).join('')}</div>
    <div class="card"><div class="ch"><h2>${icon('lightbulb', 18)} ${L('إزاي تاكل برا وانت ماشي على نظام', 'Eating out on a plan')}</h2></div><ul class="safe">${EAT_TIPS.map(([a, e]) => `<li>${L(a, e)}</li>`).join('')}</ul><p class="muted small">${L('الأرقام تقريبية وبتختلف حسب الفرع والحجم', 'Values are approximate and vary by branch and size')}</p></div>`);
  $('#eq').oninput = (e) => { const v = e.target.value.trim().toLowerCase(); $$('#elist .eat').forEach((c) => { c.hidden = v && !c.dataset.q.includes(v) && !c.textContent.toLowerCase().includes(v); }); };
  on('[data-eat]', (b) => { const f = FOOD[b.dataset.eat]; form(L('سجّل الوجبة', 'Log meal'), [
    { name: 'meal', label: L('الوجبة', 'Meal'), type: 'select', options: [['lunch', L('غدا', 'Lunch')], ['dinner', L('عشا', 'Dinner')], ['breakfast', L('فطار', 'Breakfast')], ['snack', L('سناك', 'Snack')]] },
    { name: 'n', label: L(`العدد (${f.uAr})`, `Servings (${f.uEn})`), type: 'number', step: '0.5', value: 1 },
  ], async (v) => { await api('/member/food', 'POST', { food_id: f.id, grams: f.uG * (Number(v.n) || 1), meal: v.meal }); toast(L('اتسجلت في أكل النهارده', 'Logged to today')); }); });
}

/* ---------- 20) حجز المرافق ---------- */
const FAC = { court: ['ملعب', 'Court', 'trophy'], locker: ['خزنة', 'Locker', 'lock'], towel: ['فوطة', 'Towel', 'shirt'], sauna: ['ساونا', 'Sauna', 'flame'], pool: ['حمام سباحة', 'Pool', 'waves'], rack: ['راك سكوات', 'Squat rack', 'dumbbell'], room: ['غرفة', 'Room', 'door-open'] };
let bookFac = null, bookDay = null;
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
async function bookPage() {
  if (state.me.role === 'owner') return bookAdmin();
  const facs = await api('/facilities');
  if (!facs.length) { shell('more', `${head(L('احجز', 'Book'), '')}<div class="card">${empty('calendar-check', L('الصالة لسه ما ضافتش أماكن للحجز', 'No bookable facilities yet'))}</div>`); return; }
  bookFac = facs.find((f) => f.id === bookFac)?.id || facs[0].id; bookDay = bookDay && bookDay >= state.today ? bookDay : state.today;
  const [s, mine] = await Promise.all([api(`/facilities/${bookFac}/slots?day=${bookDay}`), api('/bookings/mine')]), f = s.facility;
  shell('more', `${head(L('احجز ملعب أو ساونا', 'Book a court or sauna'), L('اختار المكان واليوم والميعاد', 'Pick a place, day and time'))}
    <div class="fac-row">${facs.map((x) => `<button class="fac ${x.id === bookFac ? 'on' : ''}" data-fac="${x.id}"><span>${icon(FAC[x.kind]?.[2] || 'calendar-check', 20)}</span><b>${esc(x.name)}</b><small>${x.price ? `<span class="num">${x.price}</span> ${esc(state.gym.currency || 'ر.س')}` : L('مجاني', 'Free')}</small></button>`).join('')}</div>
    <div class="days">${Array.from({ length: 14 }, (_, i) => addDays(state.today, i)).map((d) => `<button class="${d === bookDay ? 'on' : ''}" data-bd="${d}"><small>${i18day(d)}</small><b class="num">${+d.slice(8)}</b></button>`).join('')}</div>
    <div class="card"><div class="ch"><h2>${esc(f.name)} · ${tr(dayName(bookDay))}</h2><small class="muted">${L(`كل حجز ${f.slot_min} دقيقة`, `${f.slot_min}-minute slots`)}${f.cap > 1 ? ` · ${L(`يساع ${f.cap}`, `fits ${f.cap}`)}` : ''}</small></div>
      <div class="slots">${s.slots.map((x) => `<button class="slot ${x.mine ? 'mine' : x.left <= 0 ? 'full' : ''}" data-slot="${x.start}" ${x.past || (x.left <= 0 && !x.mine) ? 'disabled' : ''}>${time12(x.start)}${x.mine ? `<small>${L('حجزك', 'Yours')}</small>` : f.cap > 1 && x.left > 0 ? `<small>${L(`باقي ${x.left}`, `${x.left} left`)}</small>` : x.left <= 0 ? `<small>${L('محجوز', 'Taken')}</small>` : ''}</button>`).join('')}</div></div>
    <div class="card"><div class="ch"><h2>${L('حجوزاتي', 'My bookings')}</h2></div>${mine.length ? `<div class="list">${mine.map((b) => `<div class="row"><span class="who"><span class="stat-ic" style="margin:0">${icon(FAC[b.kind]?.[2] || 'calendar-check', 16)}</span><span><b>${esc(b.name)}</b><small>${tr(dayName(b.day))} ${dateAr(b.day)} · ${time12(b.start)}</small></span></span><button class="btn line sm" data-bcan="${b.id}">${L('إلغاء', 'Cancel')}</button></div>`).join('')}</div>` : `<p class="muted small">${L('مفيش حجوزات جاية', 'No upcoming bookings')}</p>`}</div>`);
  on('[data-fac]', (b) => { bookFac = +b.dataset.fac; bookPage(); });
  on('[data-bd]', (b) => { bookDay = b.dataset.bd; bookPage(); });
  on('[data-slot]', (b) => { const x = s.slots.find((y) => y.start === b.dataset.slot); if (x.mine) { const m = mine.find((y) => y.day === bookDay && y.start === x.start && y.name === f.name); if (m && confirm(L('تلغي الحجز؟', 'Cancel booking?'))) act(() => api('/bookings/' + m.id, 'DELETE')); return; } act(() => api('/bookings', 'POST', { facility_id: bookFac, day: bookDay, start: x.start }), L('اتحجز ✓', 'Booked ✓')); });
  on('[data-bcan]', (b) => confirm(L('تلغي الحجز؟', 'Cancel booking?')) && act(() => api('/bookings/' + b.dataset.bcan, 'DELETE')));
}
const i18day = (d) => (d === state.today ? L('النهارده', 'Today') : tr(dayName(d)).slice(0, lang === 'en' ? 3 : 10));
async function bookAdmin() {
  bookDay = bookDay || state.today;
  const [facs, list] = await Promise.all([api('/facilities'), api('/bookings?day=' + bookDay)]), canEdit = isFull();
  shell('more', `${head(L('المرافق والحجوزات', 'Facilities & bookings'), L('ملاعب، ساونا، خزن، فوط… الأعضاء بيحجزوا من التطبيق', 'Courts, sauna, lockers, towels… members book in the app'), canEdit ? `<button class="btn" id="fadd">${icon('plus', 17)} ${L('مكان جديد', 'New facility')}</button>` : '')}
    <div class="grid g3">${facs.map((f) => `<div class="card fac-c"><div class="row"><span class="who"><span class="stat-ic" style="margin:0">${icon(FAC[f.kind]?.[2] || 'calendar-check', 18)}</span><span><b>${esc(f.name)}</b><small>${L(FAC[f.kind]?.[0] || '', FAC[f.kind]?.[1] || '')} · ${time12(f.open)} – ${time12(f.close)}</small></span></span>${canEdit ? `<span style="display:flex;gap:4px"><button class="ibtn sm" data-fed="${f.id}">${icon('pencil', 14)}</button><button class="ibtn sm" data-fdel="${f.id}">${icon('trash-2', 14)}</button></span>` : ''}</div><small class="muted">${L(`حجز ${f.slot_min} دقيقة`, `${f.slot_min}-min slots`)} · ${L(`يساع ${f.cap}`, `fits ${f.cap}`)} · ${f.price ? `<span class="num">${f.price}</span> ${esc(state.gym.currency || 'ر.س')}` : L('مجاني', 'Free')}</small><b class="num">${list.filter((b) => b.facility === f.name).length}</b><small>${L('حجز في اليوم ده', 'bookings this day')}</small></div>`).join('')}</div>
    <div class="days">${Array.from({ length: 14 }, (_, i) => addDays(state.today, i)).map((d) => `<button class="${d === bookDay ? 'on' : ''}" data-bd="${d}"><small>${i18day(d)}</small><b class="num">${+d.slice(8)}</b></button>`).join('')}</div>
    <div class="card"><div class="ch"><h2>${L('حجوزات', 'Bookings')} ${tr(dayName(bookDay))} ${dateAr(bookDay)}</h2><span class="tag acc"><span class="num">${list.length}</span></span></div>${list.length ? `<div class="list">${list.map((b) => `<div class="row">${who(b, `${esc(b.facility)} · ${time12(b.start)}`, 38)}<span style="display:flex;gap:6px"><a class="btn line sm" href="#/member/${b.member_id}">${icon('user', 14)}</a><button class="btn line sm" data-bcan="${b.id}">${L('إلغاء', 'Cancel')}</button></span></div>`).join('')}</div>` : empty('calendar-check', L('مفيش حجوزات في اليوم ده', 'No bookings this day'))}</div>`);
  const fForm = (f) => form(f ? L('تعديل المكان', 'Edit facility') : L('مكان جديد', 'New facility'), [
    { name: 'name', label: L('الاسم', 'Name'), required: true, value: f?.name, placeholder: L('مثال: ملعب بادل 1', 'e.g. Padel court 1') },
    { name: 'kind', label: L('النوع', 'Type'), type: 'select', value: f?.kind, options: Object.entries(FAC).map(([k, v]) => [k, L(v[0], v[1])]) },
    { name: 'slot_min', label: L('مدة الحجز', 'Slot length'), type: 'select', value: f?.slot_min || 60, options: [30, 45, 60, 90, 120].map((n) => [n, L(`${n} دقيقة`, `${n} min`)]) },
    { name: 'open', label: L('يفتح', 'Opens'), type: 'time', value: f?.open || '06:00' }, { name: 'close', label: L('يقفل', 'Closes'), type: 'time', value: f?.close || '23:00' },
    { name: 'cap', label: L('يساع كام في نفس الوقت', 'Capacity per slot'), type: 'number', value: f?.cap || 1 },
    { name: 'price', label: L('السعر (0 = مجاني)', 'Price (0 = free)'), type: 'number', value: f?.price ?? 0 },
  ], (v) => (f ? api('/facilities/' + f.id, 'PUT', v) : api('/facilities', 'POST', v)));
  on('#fadd', () => fForm());
  on('[data-fed]', (b) => fForm(facs.find((x) => x.id === +b.dataset.fed)));
  on('[data-fdel]', (b) => confirm(L('توقف المكان ده؟', 'Retire this facility?')) && act(() => api('/facilities/' + b.dataset.fdel, 'DELETE')));
  on('[data-bd]', (b) => { bookDay = b.dataset.bd; bookAdmin(); });
  on('[data-bcan]', (b) => confirm(L('تلغي الحجز؟', 'Cancel booking?')) && act(() => api('/bookings/' + b.dataset.bcan, 'DELETE')));
}

/* ---------- تصاريح الضيوف ---------- */
async function guestsPage() {
  const d = await api('/member/guests'), left = Math.max(0, d.max - d.used);
  shell('more', `${head(L('تصاريح الضيوف', 'Guest passes'), L('دخّل صاحبك يتمرن معاك يوم، بكود يتمسح على الباب', 'Bring a friend for a day with a code scanned at the door'), left ? `<button class="btn" id="gadd">${icon('user-plus', 17)} ${L('تصريح جديد', 'New pass')}</button>` : '')}
    <div class="card row"><span class="who"><span class="stat-ic" style="margin:0">${icon('ticket', 18)}</span><span><b>${L(`باقيلك ${left} من ${d.max} الشهر ده`, `${left} of ${d.max} left this month`)}</b><small>${L('بيتجددوا أول كل شهر', 'Renew on the 1st of each month')}</small></span></span><div class="meter" style="width:120px"><i style="width:${d.max ? (d.used / d.max) * 100 : 100}%"></i></div></div>
    ${d.passes.length ? `<div class="grid g2">${d.passes.map((p) => `<div class="card gpass ${p.used_at ? 'used' : p.day < state.today ? 'old' : ''}"><div><small class="muted">${L('ضيف', 'Guest')}</small><b>${esc(p.guest_name)}</b><small>${tr(dayName(p.day))} ${dateAr(p.day)}</small><span class="tag ${p.used_at ? 'ok' : p.day < state.today ? 'bad' : 'acc'}">${p.used_at ? L('دخل ✓', 'Used ✓') : p.day < state.today ? L('انتهى', 'Expired') : L('جاهز', 'Ready')}</span></div>${!p.used_at && p.day >= state.today ? `<div style="display:flex;flex-direction:column;gap:6px"><button class="btn sm" data-gqr="${p.id}">${icon('qr-code', 15)} QR</button><button class="btn line sm" data-gsh="${p.id}">${icon('share-2', 15)}</button><button class="btn line sm" data-gdel="${p.id}">${icon('trash-2', 15)}</button></div>` : ''}</div>`).join('')}</div>` : `<div class="card">${empty('user-plus', L('لسه ما عملتش تصاريح', 'No passes yet'))}</div>`}`);
  on('#gadd', () => form(L('تصريح ضيف', 'Guest pass'), [{ name: 'guest_name', label: L('اسم الضيف', 'Guest name'), required: true }, { name: 'guest_phone', label: L('جواله (اختياري)', 'Phone (optional)'), ltr: true }, { name: 'day', label: L('اليوم', 'Day'), type: 'date', value: state.today }], (v) => api('/member/guests', 'POST', v)));
  on('[data-gdel]', (b) => confirm(L('تلغي التصريح؟', 'Cancel pass?')) && act(() => api('/member/guests/' + b.dataset.gdel, 'DELETE')));
  on('[data-gqr]', async (b) => { const p = d.passes.find((x) => x.id === +b.dataset.gqr), svg = await (await fetch(`/api/member/guests/${p.id}/qr`, { credentials: 'same-origin' })).text(); sheet(`<div class="qr-sheet"><h2>${esc(p.guest_name)}</h2><small class="muted">${tr(dayName(p.day))} ${dateAr(p.day)}</small><div class="qr-box">${svg}</div><p class="num" dir="ltr" style="letter-spacing:2px">${p.code}</p><p class="muted small">${L('الضيف يوري الكود ده للاستقبال', 'The guest shows this at reception')}</p><div class="actions"><button class="btn line" data-x>${L('قفل', 'Close')}</button></div></div>`); });
  on('[data-gsh]', async (b) => { const p = d.passes.find((x) => x.id === +b.dataset.gsh), txt = L(`أهلاً ${p.guest_name}! ده تصريح دخولك ${state.gym.name} يوم ${p.day}. الكود: ${p.code}`, `Hi ${p.guest_name}! Your guest pass for ${state.gym.name} on ${p.day}. Code: ${p.code}`); try { if (navigator.share) await navigator.share({ text: txt }); else { await navigator.clipboard.writeText(txt); toast(L('اتنسخ', 'Copied')); } } catch {} });
}

/* ---------- كارت العضوية ---------- */
async function cardPage() {
  const [d, svg] = await Promise.all([api('/member/home'), fetch('/api/member/qr', { credentials: 'same-origin' }).then((r) => r.text()).catch(() => '')]), s = d.subscription, me = state.me, g = state.gym;
  shell('more', `${head(L('كارت العضوية', 'Member card'), L('ورّيه على الباب أو امسحه بالـ QR', 'Show it at the door or scan the QR'))}
    <div class="mcard-wrap"><div class="mcard" style="${ph(g.login_photo || 'gym')}"><div class="mc-top">${brandMark()}<span><b>${brandName()}</b><small>${esc(g.tagline || g.city || '')}</small></span></div>
      <div class="mc-mid">${av(me, 64)}<span><b>${esc(me.name)}</b><small class="num" dir="ltr">#${String(me.id).padStart(5, '0')}</small></span></div>
      <div class="mc-bot"><span><small>${L('الباقة', 'Plan')}</small><b>${s ? esc(tr(s.plan_name)) : '—'}</b></span><span><small>${L('سارية لحد', 'Valid until')}</small><b>${s ? dateAr(s.end_date) : '—'}</b></span><span class="tag ${s && s.days_left > 0 ? 'ok' : 'bad'}">${s && s.days_left > 0 ? L('ساري', 'Active') : L('منتهي', 'Expired')}</span></div></div>
      <div class="card mc-qr"><div class="qr-box">${svg}</div><small class="muted">${L('امسحه على جهاز الاستقبال لتسجيل الحضور', 'Scan at reception to check in')}</small></div></div>
    <div class="grid g3"><a class="card quick-cta" href="#/plan">${icon('credit-card', 22)}<span><b>${L('اشتراكي', 'My plan')}</b><small>${L('جدّد أو جمّد', 'Renew or freeze')}</small></span></a><a class="card quick-cta" href="#/guests">${icon('ticket', 22)}<span><b>${L('تصاريح الضيوف', 'Guest passes')}</b><small>${L('دخّل صاحبك', 'Bring a friend')}</small></span></a><a class="card quick-cta" href="#/rewards">${icon('gift', 22)}<span><b>${L('نقطي', 'My points')}</b><small>${L('بدّلها بهدايا', 'Swap for rewards')}</small></span></a></div>`);
}

/* ---------- بيانات العضو للمدرب والمالك: إصابات واستشفاء وقياسات ---------- */
async function memberHealthCard(id) {
  const box = $('#mhealth'); if (!box) return;
  const [inj, rec, ms] = await Promise.all([api(`/members/${id}/injuries`).catch(() => []), api(`/members/${id}/recovery`).catch(() => null), api(`/members/${id}/measures`).catch(() => [])]);
  const act2 = inj.filter((i) => !i.healed_at), last = ms.at(-1);
  if (!act2.length && !rec?.checkin && !last) { box.remove(); return; }
  box.innerHTML = `<div class="card"><div class="ch"><h2>${icon('heart-pulse', 18)} ${L('الصحة والاستشفاء', 'Health & recovery')}</h2>${rec ? `<span class="tag ${rec.score >= 75 ? 'ok' : rec.score >= 50 ? 'warn' : 'bad'}">${L('الاستشفاء', 'Recovery')} <span class="num">${rec.score}</span></span>` : ''}</div>
    ${act2.length ? `<div class="why">${act2.map((i) => `<span class="tag bad">${icon('bandage', 12)} ${L(INJ_NAME[i.area][0], INJ_NAME[i.area][1])}${i.note ? ': ' + esc(i.note) : ''}</span>`).join('')}</div>` : ''}
    ${last ? `<div class="kv">${MEAS.filter(([k]) => last[k] != null).map(([k, a, e]) => `<div><small>${L(a, e)}</small><b><span class="num">${last[k]}</span> ${L('سم', 'cm')}</b></div>`).join('')}</div><small class="muted">${L('آخر قياس', 'Last measured')} ${dateAr(last.day)}</small>` : ''}</div>`;
  translateNode(box);
}
