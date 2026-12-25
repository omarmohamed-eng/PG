/* التمارين بالحركة: المكتبة، خريطة الجسم، تفاصيل التمرين، «الجهاز مشغول؟»، لينك اليوتيوب، والتمارين السريعة */
let libMuscle = '', libQ = '', libKind = '', VIDEOS = null;
const tName = (t) => (TARGETS[t] ? L(TARGETS[t][0], TARGETS[t][1]) : '');
const uniqEx = () => EXLIB.filter((x, i, a) => a.findIndex((y) => y.ar === x.ar) === i);
async function videos() { if (!VIDEOS) VIDEOS = await api('/videos').catch(() => ({ channel: '', videos: {} })); return VIDEOS; }
const ytBtn = (x, v) => {
  const url = v.videos[x.ar] || (v.channel ? v.channel.replace(/\/$/, '') + '/search?query=' + encodeURIComponent(x.ar) : '');
  return url ? `<a class="btn line sm" href="${esc(url)}" target="_blank" rel="noopener">${icon('circle-play', 16)} ${L('شوف الفيديو', 'Watch video')}</a>` : '';
};

/* ---------- خريطة الجسم: دوس على العضلة تطلعلك تمارينها ---------- */
const E = (cx, cy, rx, ry, r = 0) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" ${r ? `transform="rotate(${r} ${cx} ${cy})"` : ''}/>`;
const BODY_FRONT = [
  ['shoulders', E(64, 76, 13, 11, -20) + E(136, 76, 13, 11, 20)],
  ['chest', '<path d="M100 72 C88 70 76 74 74 84 C73 96 86 102 100 98 Z"/><path d="M100 72 C112 70 124 74 126 84 C127 96 114 102 100 98 Z"/>'],
  ['biceps', E(57, 106, 8, 17, 12) + E(143, 106, 8, 17, -12)],
  ['abs', '<rect x="87" y="102" width="26" height="52" rx="9"/>'],
  ['quads', E(87, 196, 12, 33, 4) + E(113, 196, 12, 33, -4)],
  ['calves', E(86, 266, 8, 22, 2) + E(114, 266, 8, 22, -2)],
];
const BODY_BACK = [
  ['shoulders', E(64, 76, 13, 11, -20) + E(136, 76, 13, 11, 20)],
  ['back', '<path d="M100 64 L80 72 C74 84 76 104 86 124 L100 132 L114 124 C124 104 126 84 120 72 Z"/>'],
  ['triceps', E(57, 104, 8, 17, 12) + E(143, 104, 8, 17, -12)],
  ['glutes', E(89, 154, 12, 12) + E(111, 154, 12, 12)],
  ['hams', E(87, 202, 11, 28, 4) + E(113, 202, 11, 28, -4)],
  ['calves', E(86, 264, 9, 22, 2) + E(114, 264, 9, 22, -2)],
];
const SIL = `<g class="sil"><circle cx="100" cy="34" r="16"/><path d="M92 48 h16 v12 h-16z"/><path d="M70 64 Q100 56 130 64 Q140 70 138 86 L132 132 Q128 150 130 160 L70 160 Q72 150 68 132 L62 86 Q60 70 70 64 Z"/></g>
  <g class="sil-l"><line x1="62" y1="82" x2="54" y2="122"/><line x1="54" y1="122" x2="50" y2="160"/><line x1="138" y1="82" x2="146" y2="122"/><line x1="146" y1="122" x2="150" y2="160"/>
  <line x1="88" y1="160" x2="87" y2="232" class="leg"/><line x1="87" y1="232" x2="86" y2="292" class="leg"/><line x1="112" y1="160" x2="113" y2="232" class="leg"/><line x1="113" y1="232" x2="114" y2="292" class="leg"/></g>`;
let mapSide = 'front';
function bodyMap(sel) {
  const parts = mapSide === 'front' ? BODY_FRONT : BODY_BACK;
  return `<div class="bmap"><svg viewBox="30 10 140 295" class="bodysvg">${SIL}
    ${parts.map(([t, d]) => `<g class="mz ${sel === t ? 'on' : ''}" data-t="${t}"><title>${esc(tName(t))}</title>${d}</g>`).join('')}
  </svg><div class="seg sm bm-side"><button data-side="front" class="${mapSide === 'front' ? 'on' : ''}">${L('من قدام', 'Front')}</button><button data-side="back" class="${mapSide === 'back' ? 'on' : ''}">${L('من ورا', 'Back')}</button></div></div>`;
}

/* ---------- المكتبة ---------- */
const TIMG = { chest: 'chest', back: 'back', shoulders: 'shoulders', biceps: 'arms', triceps: 'arms', abs: 'core', quads: 'legs', hams: 'legs', glutes: 'legs', calves: 'legs', cardio: 'cardio' };
const LVL = { body: 1, machine: 1, cardio: 1, db: 2, cable: 2, bar: 3 };
const LVLN = [null, ['مبتدئ', 'Beginner'], ['متوسط', 'Intermediate'], ['متقدم', 'Advanced']];
const EQI = { body: 'person-standing', machine: 'settings', db: 'dumbbell', bar: 'dumbbell', cable: 'link', cardio: 'heart-pulse' };
let libMap = false;
const favs = () => JSON.parse(localStorage.getItem('gym-favex') || '[]');
const favToggle = (n) => { const f = favs(), i = f.indexOf(n); i >= 0 ? f.splice(i, 1) : f.unshift(n); localStorage.setItem('gym-favex', JSON.stringify(f.slice(0, 40))); return i < 0; };
const exCard = (x, v, cls = '') => `<div class="exc2 ${cls}" data-ex="${esc(x.ar)}" role="button" tabindex="0"><div class="exc2-a" style="--tc:var(--t-${x.t})">${moveSvg(x.anim, 150)}<button class="fav ${favs().includes(x.ar) ? 'on' : ''}" data-fav="${esc(x.ar)}" title="${L('المفضلة', 'Favourite')}">${icon('heart', 16)}</button>${v.videos[x.ar] ? `<span class="exc2-v">${icon('circle-play', 13)}</span>` : ''}</div>
  <div class="exc2-b"><b>${esc(L(x.ar, x.en))}</b><small>${icon(EQI[x.kind] || 'dumbbell', 12)} ${esc(L(x.eqAr, x.eqEn))}</small><span class="lvl l${LVL[x.kind] || 1}">${'<i></i>'.repeat(LVL[x.kind] || 1)}<em>${L(LVLN[LVL[x.kind] || 1][0], LVLN[LVL[x.kind] || 1][1])}</em></span></div></div>`;
async function libraryPage() {
  const v = await videos(), staff = state.me.role !== 'member', all = uniqEx();
  const filtering = !!(libMuscle || libQ || libKind);
  const list = all.filter((x) => (!libMuscle || x.t === libMuscle || x.m === libMuscle) && (!libKind || (libKind === 'home' ? x.kind === 'body' : libKind === 'fav' ? favs().includes(x.ar) : x.kind === libKind))
    && (!libQ || (x.ar + ' ' + x.en).toLowerCase().includes(libQ.toLowerCase())));
  const kinds = [['', L('الكل', 'All')], ['fav', L('المفضلة', 'Favourites')], ['home', L('في البيت', 'At home')], ['machine', L('أجهزة', 'Machines')], ['db', L('دمبل', 'Dumbbells')], ['bar', L('بار', 'Barbell')], ['cable', L('كيبل', 'Cable')]];
  const dayIx = Math.floor(Date.parse(state.today) / 864e5), pick = all[dayIx % all.length];
  const byT = Object.keys(TARGETS).map((t) => [t, all.filter((x) => x.t === t)]).filter(([, a]) => a.length);
  const fav = all.filter((x) => favs().includes(x.ar));
  shell('library', `<section class="lib-hero" style="${ph(libMuscle ? TIMG[libMuscle] : 'gym')}"><div class="lib-hero-b">
      <div class="row"><span class="kick">${icon('person-standing', 15)} ${L('مكتبة التمارين', 'Exercise library')}</span><span style="display:flex;gap:8px">${state.me.role === 'owner' ? `<button class="ibtn" id="yt" title="${L('قناة اليوتيوب', 'YouTube channel')}">${icon('video', 18)}</button>` : ''}${bellBtn()}${langBtn()}</span></div>
      <h1>${libMuscle ? esc(tName(libMuscle)) : L('اتعلم كل حركة صح', 'Master every move')}</h1>
      <p>${L(`<span class="num">${all.length}</span> تمرين متحرك، الطريقة الصحيحة، أشهر غلطة، والبديل لو الجهاز مشغول`, `<span class="num">${all.length}</span> animated moves with form, common mistakes and swaps`)}</p>
      <div class="search lib-search">${icon('search', 18)}<input id="lq" placeholder="${L('ابحث: سكوات، بنش، بطن…', 'Search: squat, bench, abs…')}" value="${esc(libQ)}">${filtering ? `<button class="ibtn sm" data-clear>${icon('x', 15)}</button>` : ''}</div></div></section>
    <div class="mtiles">${byT.map(([t, a]) => `<button class="mtile ${libMuscle === t ? 'on' : ''}" data-m="${t}" style="${ph(TIMG[t])}"><b>${esc(tName(t))}</b><small class="num">${a.length}</small></button>`).join('')}<button class="mtile map ${libMap ? 'on' : ''}" id="tmap">${icon('person-standing', 26)}<b>${L('خريطة الجسم', 'Body map')}</b></button></div>
    ${libMap ? `<div class="card bm-card lib-map">${bodyMap(libMuscle)}<p class="small muted" style="text-align:center;margin:6px 0 0">${L('دوس على أي عضلة في الرسمة', 'Tap any muscle on the figure')}</p></div>` : ''}
    <div class="chips lib-kinds">${kinds.map(([k, l]) => `<button data-k="${k}" class="chip ${libKind === k ? 'on' : ''}">${k === 'fav' ? icon('heart', 13) + ' ' : ''}${l}</button>`).join('')}</div>
    ${filtering ? `<div class="ch"><h2><span class="num">${list.length}</span> ${L('تمرين', 'exercises')}</h2></div><div class="lib-grid2">${list.map((x) => exCard(x, v)).join('') || `<div class="card">${empty('search', L('مفيش تمارين بالبحث ده', 'No exercises match'))}</div>`}</div>`
      : `<section class="lib-feat card"><div class="lib-feat-a">${moveSvg(pick.anim, 210, 'big')}</div><div class="lib-feat-b"><span class="kick">${icon('sparkles', 14)} ${L('حركة النهارده', 'Move of the day')}</span><h2>${esc(L(pick.ar, pick.en))}</h2><p class="muted">${esc(L(pick.tipAr, pick.tipEn))}</p><div class="row" style="gap:8px;justify-content:flex-start"><button class="btn" data-ex="${esc(pick.ar)}">${icon('circle-play', 16)} ${L('اتعلمها', 'Learn it')}</button><a class="btn line" href="#/quick">${icon('timer', 16)} ${L('تمرين سريع', 'Quick workout')}</a></div></div></section>
      ${fav.length ? `<div class="ch"><h2>${icon('heart', 18)} ${L('مفضلاتي', 'My favourites')}</h2></div><div class="lib-row">${fav.map((x) => exCard(x, v)).join('')}</div>` : ''}
      ${byT.map(([t, a]) => `<div class="ch"><h2>${esc(tName(t))} <small class="muted num">${a.length}</small></h2><button class="link" data-m="${t}">${L('الكل', 'All')}</button></div><div class="lib-row">${a.map((x) => exCard(x, v)).join('')}</div>`).join('')}`}
    <a class="card quick-cta" href="#/programs">${icon('layers', 22)}<span><b>${L('برامج جاهزة', 'Ready programs')}</b><small>${L('اختار برنامج والتمارين تتوزع على أسبوعك', 'Pick one and it fills your week')}</small></span>${icon('chevron-left', 18)}</a>`);
  startMoves($('#app'));
  const rerun = () => libraryPage();
  on('[data-m]', (b) => { libMuscle = libMuscle === b.dataset.m ? '' : b.dataset.m; rerun(); });
  on('.mz', (b) => { libMuscle = libMuscle === b.dataset.t ? '' : b.dataset.t; rerun(); });
  on('[data-side]', (b) => { mapSide = b.dataset.side; rerun(); });
  on('#tmap', () => { libMap = !libMap; rerun(); });
  on('[data-clear]', () => { libMuscle = ''; libQ = ''; libKind = ''; rerun(); });
  on('[data-k]', (b) => { libKind = b.dataset.k; rerun(); });
  $$('[data-fav]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); const onn = favToggle(b.dataset.fav); b.classList.toggle('on', onn); native.tap(); toast(onn ? L('اتضاف للمفضلة', 'Added to favourites') : L('اتشال من المفضلة', 'Removed')); }; });
  on('[data-ex]', (b, e) => { if (!e.target.closest('[data-fav]')) exerciseSheet(b.dataset.ex); });
  on('#yt', () => form(L('قناة اليوتيوب بتاعة الصالة', "Gym's YouTube channel"), [{ name: 'url', label: L('لينك القناة (لما تحطه، زرار «شوف الفيديو» يدوّر في قناتكم)', 'Channel link ("Watch video" searches your channel)'), value: v.channel, ltr: true, placeholder: 'https://www.youtube.com/@yourgym' }],
    async (d) => { await api('/videos/channel', 'PUT', d); VIDEOS = null; toast('تم الحفظ'); }));
  const q = $('#lq'); q.oninput = () => { libQ = q.value; clearTimeout(q.t); q.t = setTimeout(async () => { await libraryPage(); const i = $('#lq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 300); };
  void staff;
}

/* تفاصيل التمرين: الرسم كبير، الطريقة الصحيحة، أشهر غلطة، البدائل، والفيديو */
async function exerciseSheet(name, opts = {}) {
  const x = exInfo(name);
  if (!x) return toast(L('التمرين ده مش في المكتبة', 'This exercise is not in the library'));
  const v = await videos(), alts = exAlternatives(x.ar), staff = state.me.role !== 'member';
  const el = sheet(`<div class="ex-sheet"><div class="ex-anim">${moveSvg(x.anim, 230, 'big')}</div>
    <h2>${esc(L(x.ar, x.en))}</h2><p class="muted small" style="margin:2px 0 12px">${esc(tName(x.t))} · ${esc(L(x.eqAr, x.eqEn))}</p>
    <div class="ex-row ok">${icon('circle-check', 18)}<span><b>${L('الطريقة الصحيحة', 'Correct form')}</b>${esc(L(x.tipAr, x.tipEn))}</span></div>
    <div class="ex-plan">${[['dumbbell', L('عضل', 'Muscle'), '3–4 × 8–12'], ['trophy', L('قوة', 'Strength'), '5 × 5'], ['flame', L('شد وحرق', 'Tone'), '3 × 15–20']].map(([ic, l, v2]) => `<div>${icon(ic, 15)}<small>${l}</small><b class="num">${x.kind === 'cardio' || x.t === 'cardio' ? (ic === 'flame' ? '20–30 د' : '10–15 د') : v2}</b></div>`).join('')}</div>
    ${x.errAr ? `<div class="ex-row bad">${icon('circle-alert', 18)}<span><b>${L('أشهر غلطة', 'Most common mistake')}</b>${esc(L(x.errAr, x.errEn))}</span></div>` : ''}
    ${alts.length ? `<div class="ex-alts"><b>${icon('shuffle', 16)} ${opts.busy ? L('الجهاز مشغول؟ اعمل بدله:', 'Machine busy? Do this instead:') : L('بدائل لنفس العضلة', 'Alternatives for the same muscle')}</b><div>${alts.map((a) => `<button class="alt" data-alt="${esc(a.ar)}">${moveSvg(a.anim, 64, 'still')}<span><b>${esc(L(a.ar, a.en))}</b><small>${esc(L(a.eqAr, a.eqEn))}</small></span>${opts.onSwap ? `<i class="tag acc">${L('بدّل', 'Swap')}</i>` : ''}</button>`).join('')}</div></div>` : ''}
    <div class="actions">${ytBtn(x, v)}${staff ? `<button class="btn ghost sm" id="setvid">${icon('link', 15)} ${v.videos[x.ar] ? L('غيّر لينك الفيديو', 'Change video link') : L('حط لينك فيديو', 'Add video link')}</button>` : ''}<button class="btn line sm" data-x>${L('تمام', 'Done')}</button></div></div>`);
  startMoves(el);
  if (state.me.role === 'member') api('/member/strength?name=' + encodeURIComponent(x.ar)).then((d) => { const p = d.points; if (!p.length) return; const box = document.createElement('div'); box.className = 'ex-hist'; box.innerHTML = `${icon('chart-spline', 16)}<span><small>${L('أرقامك', 'Your numbers')}</small><b>${L('أتقل', 'Best')} <span class="num">${Math.max(...p.map((y) => y.weight))}</span> ${L('كجم', 'kg')} · ${L('آخر مرة', 'Last')} <span class="num">${p.at(-1).weight}</span> ${L('كجم', 'kg')}</b></span><a class="link" href="#/strength">${L('الرسم', 'Chart')}</a>`; $('.ex-plan', el)?.after(box); }).catch(() => {});
  on('[data-alt]', (b) => { if (opts.onSwap) { opts.onSwap(b.dataset.alt); closeModal(); } else exerciseSheet(b.dataset.alt); });
  on('#setvid', () => form(L('لينك فيديو التمرين', 'Exercise video link'), [{ name: 'url', label: esc(L(x.ar, x.en)), value: v.videos[x.ar] || '', ltr: true, placeholder: 'https://youtu.be/…' }],
    async (d) => { await api('/videos', 'PUT', { name: x.ar, url: d.url }); VIDEOS = null; toast('تم الحفظ'); }));
}

/* ---------- التمارين السريعة ---------- */
const QUICK = [
  { id: 'full10', ar: 'جسم كامل في 10 دقايق', en: 'Full body in 10 minutes', min: 10, lvl: 1, work: 40, rest: 20, photo: 'cross',
    moves: ['جمبينج جاك', 'سكوات بوزن الجسم', 'ضغط', 'متسلق الجبال', 'جسر المؤخرة', 'ركبة عالية', 'بلانك', 'طعنات دمبل', 'سوبرمان', 'كرنش'] },
  { id: 'abs10', ar: 'بطن 10 دقايق', en: 'Abs in 10 minutes', min: 10, lvl: 1, work: 45, rest: 15, photo: 'core',
    moves: ['كرنش', 'بلانك', 'روسيان تويست', 'متسلق الجبال', 'بلانك جانبي', 'بيرد دوج', 'كرنش', 'بلانك', 'روسيان تويست', 'متسلق الجبال'] },
  { id: 'morning10', ar: 'تنشيط الصبح', en: 'Morning wake-up', min: 10, lvl: 1, work: 50, rest: 10, photo: 'yoga',
    moves: ['إطالة الفخذ الخلفي', 'بيرد دوج', 'جسر المؤخرة', 'سكوات بوزن الجسم', 'جمبينج جاك', 'سوبرمان', 'بلانك', 'إطالة الفخذ الخلفي', 'ركبة عالية', 'بلانك جانبي'] },
  { id: 'legs15', ar: 'أرجل ومؤخرة 15 دقيقة', en: 'Legs and glutes, 15 minutes', min: 15, lvl: 2, work: 40, rest: 20, photo: 'legs',
    moves: ['سكوات بوزن الجسم', 'طعنات دمبل', 'جسر المؤخرة', 'كرسي الحيطة', 'سكوات بالقفز', 'طلوع على بوكس', 'سمانة واقف', 'سكوات بوزن الجسم', 'جسر المؤخرة', 'طعنات دمبل', 'كرسي الحيطة', 'سكوات بالقفز', 'طلوع على بوكس', 'جسر المؤخرة', 'سمانة واقف'] },
  { id: 'upper15', ar: 'جزء علوي من غير أدوات', en: 'Upper body, no equipment', min: 15, lvl: 2, work: 40, rest: 20, photo: 'chest',
    moves: ['ضغط', 'سوبرمان', 'متوازي', 'بلانك', 'بيرد دوج', 'ضغط', 'بلانك جانبي', 'سوبرمان', 'متوازي', 'ضغط', 'بلانك', 'متسلق الجبال', 'سوبرمان', 'ضغط', 'بلانك جانبي'] },
  { id: 'busy15', ar: 'اليوم المشغول', en: 'The busy day', min: 15, lvl: 1, work: 45, rest: 15, photo: 'hall',
    moves: ['جمبينج جاك', 'سكوات بوزن الجسم', 'ضغط', 'جسر المؤخرة', 'بلانك', 'ركبة عالية', 'طعنات دمبل', 'سوبرمان', 'متسلق الجبال', 'كرنش', 'سكوات بالقفز', 'بيرد دوج', 'بيربي', 'بلانك جانبي', 'إطالة الفخذ الخلفي'] },
  { id: 'hiit20', ar: 'حرق دهون 20 دقيقة', en: 'Fat burn HIIT, 20 minutes', min: 20, lvl: 3, work: 40, rest: 20, photo: 'cardio',
    moves: ['جمبينج جاك', 'بيربي', 'ركبة عالية', 'سكوات بالقفز', 'متسلق الجبال', 'ضغط', 'جمبينج جاك', 'بيربي', 'ركبة عالية', 'سكوات بالقفز'].flatMap((x, i, a) => (i === a.length - 1 ? [x, ...a] : [x])) },
  { id: 'full20', ar: 'جسم كامل 20 دقيقة', en: 'Full body, 20 minutes', min: 20, lvl: 2, work: 45, rest: 15, photo: 'group',
    moves: ['سكوات بوزن الجسم', 'ضغط', 'طعنات دمبل', 'سوبرمان', 'جسر المؤخرة', 'بلانك', 'جمبينج جاك', 'متوازي', 'كرسي الحيطة', 'روسيان تويست'].flatMap((x, i, a) => (i === a.length - 1 ? [x, ...a] : [x])) },
];
const lvlName = (v) => [L('سهل', 'Easy'), L('متوسط', 'Medium'), L('صعب', 'Hard')][v - 1];
function quickPage() {
  const by = [10, 15, 20];
  shell('library', `<a class="back" href="#/library">${icon('arrow-right', 16)} ${tr('مكتبة التمارين')}</a>${head(L('تمارين سريعة', 'Quick workouts'), L('من غير أدوات. التطبيق بيعدّلك الوقت وبيقولك الحركة الجاية', 'No equipment. The app times you and tells you the next move'))}
    ${by.map((m) => `<div class="ch" style="margin:6px 0 -4px"><h2>${icon('timer', 18)} <span class="num">${m}</span> ${L('دقيقة', 'minutes')}</h2></div><div class="grid g3">${QUICK.filter((x) => x.min === m).map((x) => `<a class="pcard qk" href="#/quick/${x.id}"><div class="pcard-img" style="${ph(x.photo)}"><div class="corner"><span class="tag">${lvlName(x.lvl)}</span></div><h2>${esc(L(x.ar, x.en))}</h2><small><span class="num">${x.moves.length}</span> ${L('حركة', 'moves')} · <span class="num">${x.work}</span>${L('ث شغل', 's work')} / <span class="num">${x.rest}</span>${L('ث راحة', 's rest')}</small></div>
      <div class="pcard-body qk-moves">${[...new Set(x.moves)].slice(0, 5).map((nm) => moveSvg(exInfo(nm)?.anim, 46, 'still')).join('')}${icon('play', 20)}</div></a>`).join('')}</div>`).join('')}`);
}
let qkT = null;
const qVoice = () => localStorage.getItem('gym-qvoice') !== '0';
function quickPlayer(id) {
  const W = QUICK.find((x) => x.id === id);
  if (!W) { location.hash = '#/quick'; return; }
  const steps = W.moves.flatMap((nm, i) => [{ nm, sec: W.work, rest: false }, ...(i < W.moves.length - 1 ? [{ nm: W.moves[i + 1], sec: W.rest, rest: true }] : [])]);
  let i = -1, left = 5, paused = false; const started = Date.now();
  const total = steps.reduce((a, s) => a + s.sec, 0);
  const draw = () => {
    const s = steps[i] || { nm: W.moves[0], sec: 5, rest: true, ready: true }, x = exInfo(s.nm), pct = 1 - left / s.sec;
    const done = steps.slice(0, Math.max(0, i)).reduce((a, q) => a + q.sec, 0) + (i >= 0 ? s.sec - left : 0);
    shell('library', `<div class="qp ${s.rest ? 'rest' : ''}"><div class="qp-top"><a class="ibtn" href="#/quick" id="qx">${icon('x', 18)}</a><button class="ibtn ${beat.on ? 'on' : ''}" data-music title="${L('موسيقى', 'Music')}">${icon('headphones', 18)}</button><button class="ibtn ${qVoice() ? 'on' : ''}" id="qvoice" title="${L('مدرب صوتي', 'Voice coach')}">${icon(qVoice() ? 'volume-2' : 'mic-off', 18)}</button><div class="qp-bar"><i style="width:${(done / total) * 100}%"></i></div><b class="num">${Math.floor((total - done) / 60)}:${String((total - done) % 60).padStart(2, '0')}</b></div>
      <small class="kick">${i < 0 ? L('استعد', 'Get ready') : s.rest ? L('راحة، الجاي:', 'Rest. Next up:') : L(`حركة ${W.moves.indexOf(s.nm) + 1} من ${W.moves.length}`, `Move ${W.moves.indexOf(s.nm) + 1} of ${W.moves.length}`)}</small>
      <h1>${esc(x ? L(x.ar, x.en) : s.nm)}</h1>
      <div class="qp-anim">${moveSvg(x?.anim, 260, 'big')}<svg class="qp-ring" viewBox="0 0 120 120"><circle cx="60" cy="60" r="54" class="trk"/><circle cx="60" cy="60" r="54" class="val" style="stroke-dasharray:${339.3};stroke-dashoffset:${339.3 * (1 - pct)}"/></svg><b class="qp-n num">${left}</b></div>
      <p class="muted qp-tip">${x ? esc(L(x.tipAr, x.tipEn)) : ''}</p>
      <div class="qp-ctl"><button class="ibtn" id="qprev">${icon('arrow-right', 20)}</button><button class="btn big" id="qpause">${icon(paused ? 'play' : 'hourglass', 20)} ${paused ? L('كمّل', 'Resume') : L('وقفة', 'Pause')}</button><button class="ibtn" id="qnext">${icon('chevron-left', 20)}</button></div></div>`);
    startMoves($('#app'));
    on('#qpause', () => { paused = !paused; draw(); });
    on('#qnext', () => { left = 0; tick(true); });
    on('#qprev', () => { i = Math.max(-1, i - 2); left = 0; tick(true); });
    on('#qx', () => clearInterval(qkT));
    on('#qvoice', () => { localStorage.setItem('gym-qvoice', qVoice() ? '0' : '1'); draw(); });
  };
  const finish = async () => {
    clearInterval(qkT); native.ok(); beep();
    const minutes = Math.max(1, Math.round((Date.now() - started) / 60000));
    if (state.me.role === 'member') await api('/member/quick', 'POST', { title: W.ar, minutes, moves: W.moves.length }).catch(() => {});
    history.replaceState(null, '', '#/quick'); await route();
    sheet(`<div class="done-sheet"><div class="done-ic">${icon('trophy', 40)}</div><h2>${L('خلّصت! 🔥', 'Done! 🔥')}</h2><p class="muted">${esc(L(W.ar, W.en))}</p>
      <div class="kv" style="justify-content:space-around;margin:18px 0"><div><b class="num">${minutes}</b><small>${L('دقيقة', 'min')}</small></div><div><b class="num">${W.moves.length}</b><small>${L('حركة', 'moves')}</small></div></div>
      <div class="actions"><a class="btn" href="#/badges" data-x>${L('شوف إنجازاتك', 'See your badges')}</a><button class="btn line" data-x>${L('تمام', 'Done')}</button></div></div>`);
  };
  // كل ثانية بنحدّث العداد والدايرة بس، والصفحة كلها بتترسم لما الحركة تتغير
  const soft = () => {
    const s = steps[i] || { sec: 5 }, done = steps.slice(0, Math.max(0, i)).reduce((a, q) => a + q.sec, 0) + (i >= 0 ? s.sec - left : 0);
    const n1 = $('.qp-n'), v = $('.qp-ring .val'), bar = $('.qp-bar i'), tm = $('.qp-top b');
    if (!n1) return draw();
    n1.textContent = left; v.style.strokeDashoffset = 339.3 * (left / s.sec); bar.style.width = (done / total) * 100 + '%';
    tm.textContent = `${Math.floor((total - done) / 60)}:${String((total - done) % 60).padStart(2, '0')}`;
  };
  const tick = (jump) => {
    if (!location.hash.startsWith('#/quick/')) return clearInterval(qkT);
    if (paused && !jump) return;
    if (!jump) left--;
    if (left <= 3 && left > 0 && !jump) beep();
    if (left <= 0) { i++; if (i >= steps.length) { if (qVoice()) speak(L('عاش يا بطل! خلّصت', 'Great job, you are done')); return finish(); } left = steps[i].sec; native.tap('MEDIUM'); if (qVoice()) { const x = exInfo(steps[i].nm), nm = x ? L(x.ar, x.en) : steps[i].nm; speak(steps[i].rest ? L(`راحة. الجاي ${nm}`, `Rest. Next: ${nm}`) : L(`${nm}، ${steps[i].sec} ثانية. يلا!`, `${nm}, ${steps[i].sec} seconds. Go!`)); } return draw(); }
    if (qVoice() && !steps[i]?.rest && left === Math.floor((steps[i]?.sec || 0) / 2) && !jump) speak(L('نص الوقت، كمّل!', 'Halfway, keep going!'));
    if (jump) return draw();
    soft();
  };
  clearInterval(qkT); qkT = setInterval(() => tick(false), 1000); draw();
}

document.addEventListener('click', (e) => { const x = e.target.closest('[data-exs]'); if (x) { e.preventDefault(); exerciseSheet(x.dataset.exs); } });
