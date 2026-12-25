// شكل المدرسة وأقسامها: الألوان، الوضع الليلي، أسماء الأقسام، والأدوات اللي كل الشاشات بتستخدمها
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, t) => `#${rgb(a).map((x, i) => Math.round(x + (rgb(b)[i] - x) * t).toString(16).padStart(2, '0')).join('')}`;
const lum = (c) => rgb(c).map((x) => { const v = x / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// نغمّق أو نفتّح اللون لحد ما الكلام عليه يبقى مقروء، أيًا كان اللون اللي المدرسة اختارته
const until = (c, to, bg, min) => { let x = c; for (let i = 0; i < 40 && ratio(x, bg) < min; i++) x = mix(x, to, 0.06); return x; };
const DARKQ = matchMedia('(prefers-color-scheme: dark)');
function applyLook(look, mine) {
  const el = document.documentElement, dark = mine?.dark === 'on' || (mine?.dark === 'auto' && DARKQ.matches), g = until(look?.color || '#9c3b2c', '#000000', '#ffffff', 5), card = '#1b232b';
  const v = dark ? (() => { const soft = mix(card, g, 0.3), t = until(mix(g, '#ffffff', 0.35), '#ffffff', soft, 5.2); return { g: until(g, '#ffffff', card, 2), gl: t, gt: t, g2: mix(g, '#000000', 0.15), gd: mix(g, '#0d1115', 0.75), gb: mix(card, g, 0.65), gm: mix(g, '#ffffff', 0.25), soft, s2: mix(card, g, 0.1) }; })()
    : { g, gl: g, gt: mix(g, '#000000', 0.12), g2: mix(g, '#000000', 0.15), gd: mix(g, '#120d0d', 0.8), gb: mix(g, '#ffffff', 0.62), gm: mix(g, '#ffffff', 0.35), soft: mix(g, '#ffffff', 0.87), s2: mix(g, '#ffffff', 0.93) };
  for (const [k, c] of Object.entries(v)) el.style.setProperty(`--${k}`, c);
  el.toggleAttribute('data-dark', dark); el.style.setProperty('--z', mine?.size || 1); el.style.zoom = mine?.size || 1;
  $('meta[name=theme-color]').content = dark ? card : g;
}
DARKQ.addEventListener('change', () => ME && applyLook(ME.look, ME.mine));

// ---------- الأقسام ----------
const GROUPS = { top: '', sched: 'الجدول', work: 'الشغل اليومي', staff: 'متابعة المدرسين', school: 'حياة المدرسة', admin: 'الإدارة' };
// المفتاح: أيقونة، اسم، مجموعة، لون، وصف قصير
const PAGE = {
  today: ['sun', 'النهارده', 'top'], board: ['calendar-days', 'جدول الحصص', 'top'], attendance: ['user-check', 'الحضور والغياب', 'top'], chat: ['message-circle', 'الرسايل', 'top'], my: ['calendar-check', 'يومي', 'top'],
  extras: ['repeat', 'الحصص الإضافية', 'sched', '', 'مين أخد إيه، والتوزيع عادل ولا لأ'], swaps: ['arrow-left-right', 'تبديل الحصص', 'sched', '', 'بدّل حصة مع زميلك'], duty: ['shield-check', 'الإشراف اليومي', 'sched', 'b', 'الطابور والفسحة والبوابة'], exams: ['clipboard-list', 'لجان الامتحانات', 'sched', 'a', 'اللجان والملاحظين'], gen: ['wand-sparkles', 'مولّد الجدول', 'sched', 'c', 'جدول المدرسة في ثواني'], wishes: ['heart', 'رغباتي في الجدول', 'sched', 'r', 'الأوقات اللي تحب تبقى فاضي فيها'],
  tasks: ['list-checks', 'المهام', 'work', '', 'المطلوب منك وآخر ميعاد'], meetings: ['users-round', 'الاجتماعات', 'work', 'c', 'الدعوات والمحاضر'], requests: ['inbox', 'الطلبات', 'work', 'a', 'صيانة، أدوات، خطابات'], rooms: ['door-open', 'حجز المعامل والقاعات', 'work', 'b', 'احجز المكان بالحصة'], docs: ['folder-open', 'مكتبة الملفات', 'work', 'd', 'لوايح ونماذج وشرح'], assets: ['laptop', 'العهدة', 'work', '', 'الأجهزة اللي باسمك'],
  team: ['users', 'المدرسين والمواد', 'staff'], follow: ['clipboard-check', 'زيارات وتحضير', 'staff'], plan: ['book-open-check', 'خطة المنهج', 'staff', 'b', 'وصلت لفين في كل فصل'], score: ['gauge', 'تقييم الأداء', 'staff', 'c', 'درجتك جاية منين'], papers: ['file-badge', 'الأوراق والتدريب', 'staff', 'd', 'التراخيص والدورات'],
  events: ['party-popper', 'تقويم المدرسة', 'school', 'a', 'الرحلات والمناسبات ومواعيدك'], kudos: ['award', 'لوحة الشكر', 'school', 'r', 'اشكر زميل ساعدك'], polls: ['vote', 'الاستطلاعات', 'school', 'c', 'رأيك في قرارات المدرسة'], box: ['mailbox', 'صندوق المقترحات', 'school', 'b', 'من غير ما حد يعرف اسمك'],
  money: ['banknote', 'كشف المستحقات', 'admin'], daily: ['file-text', 'تقرير اليوم', 'admin'], reports: ['chart-column', 'التقارير', 'admin'], custom: ['palette', 'تخصيص السيستم', 'admin'], setup: ['settings', 'الإعدادات', 'admin'],
};
const SHORT = { board: 'الجدول', attendance: 'الحضور', extras: 'الإضافي', money: 'الكشف' };
const nm = (k) => ME.look.names[k] || PAGE[k][1];
const isApp = () => ME.role === 'teacher';
function sees(k) {
  if (!PAGE[k] || ME.look.off.includes(k)) return false;
  const boss = ME.manager || ME.role === 'supervisor', c = ME.can, staff = ME.role !== 'accountant';
  if (['today', 'board', 'attendance', 'extras', 'team', 'follow', 'reports'].includes(k)) return boss;
  if (['setup', 'custom', 'daily'].includes(k)) return ME.manager;
  if (k === 'my') return !ME.manager; if (k === 'money') return c.pay; if (k === 'gen') return c.gen; if (k === 'wishes') return ME.teaches;
  if (k === 'score') return c.score || (ME.role === 'teacher' && !!ME.look.show_score);
  return ['swaps', 'duty', 'exams', 'plan'].includes(k) ? staff : true;
}
const pages = () => Object.keys(PAGE).filter(sees);
const DEF_ROLE = { principal: 'مدير', deputy: 'وكيل', supervisor: 'مشرف مادة', teacher: 'مدرس', accountant: 'حسابات' };
const DEF_KIND = { sick: 'مرضي', casual: 'عارضة', annual: 'اعتيادية', permission: 'إذن', official: 'مأمورية', unpaid: 'من غير مرتب' };
function useMe() {
  setLand(ME.school.country); // بعد كل تحميل لبيانات الشخص: الألوان والأسماء وأنواع الإجازات بتاعة المدرسة
  applyLook(ME.look, ME.mine); Object.assign(ROLE, DEF_ROLE, ME.look.roles);
  for (const k of Object.keys(KIND)) delete KIND[k]; Object.assign(KIND, DEF_KIND, Object.fromEntries(ME.look.leave_types.map((t) => [t.k, t.name])));
}
const reMe = async () => { ME = await get('/me'); SKEW = ME.now - Date.now(); useMe(); shell(); await refresh(); };
const myPrefs = async (o) => { ME.mine = await post('/my-prefs', o); };

// عنوان الصفحة: في الموبايل فيه رجوع لصفحة الخدمات، وفي الكمبيوتر نجمة للتثبيت
const head = (k, sub, ...acts) => h`<div class="top">${isApp() && h`<a class="btn ic s" href="#/services" aria-label="رجوع">${ic('chevron-right')}</a>`}<div><h1>${nm(k)}</h1>${sub && h`<div class="mut">${sub}</div>`}</div>${!isApp() && PAGE[k][2] !== 'top' && h`<button class="btn ic s pin ${ME.mine.pins.includes(k) ? 'on' : ''}" data-act="pin" data-k="${k}" aria-label="ثبّت في أول القايمة" title="ثبّت في أول القايمة">${ic('star')}</button>`}${acts}</div>`;
ACT.pin = async ({ k }) => { const p = ME.mine.pins; await myPrefs({ pins: p.includes(k) ? p.filter((x) => x !== k) : [...p, k] }); shell(); refresh(); };
const seg = (tabs, on, base) => h`<div class="seg">${tabs.map(([k, l, n]) => h`<a href="${base}${k}" class="${k === on ? 'on' : ''}">${l}${n > 0 && h` <b>${n}</b>`}</a>`)}</div>`;
const face = (name, photo, c = '') => (photo ? h`<img class="av ${c}" src="/api/files/${photo}" alt="" loading="lazy">` : av(name, c));
const whenDay = (d) => (d === ME.today ? 'النهارده' : d === plus(ME.today, 1) ? 'بكرة' : dm(d));

// ---------- اختيار المستهدفين: الكل، مادة، أو أسماء ----------
async function crew() { // مشرف المادة يوصل لمدرسينه بس
  const s = await get('/staff'), mine = ME.role === 'supervisor' ? s.subjects.filter((b) => b.supervisor_id === ME.id) : s.subjects;
  return { subjects: mine, people: s.list.filter((x) => x.active && x.id !== ME.id && (ME.role !== 'supervisor' || x.subjects.some((b) => mine.some((y) => y.id === b.id)))), classes: s.classes };
}
const whoField = (c) => h`<fieldset class="f w"><legend>لمين</legend><select data-who>${opts([['all', ME.role === 'supervisor' ? 'كل مدرسين مادتي' : 'كل المدرسة'], ...c.subjects.map((b) => [`s:${b.id}`, `مادة ${b.name}`]), ['some', 'أسماء أختارها']])}</select><div class="whol" hidden>${c.people.map((x) => h`<label><input type="checkbox" value="${x.id}" data-p>${x.name}<small class="mut">${ROLE[x.role]}</small></label>`)}</div></fieldset>`;
const whoSetup = (f) => { const s = $('[data-who]', f); s.addEventListener('change', () => { $('.whol', f).hidden = s.value !== 'some'; }); };
const whoVal = (f) => { const v = $('[data-who]', f).value; return v === 'some' ? [...f.querySelectorAll('[data-p]:checked')].map((x) => Number(x.value)) : v; };

// ---------- رفع الملفات: الصور بتصغر على الجهاز قبل ما تتبعت ----------
const b64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = () => no(new Error('الملف مش سليم')); r.readAsDataURL(blob); });
async function upload(file, { priv, max = 1600 } = {}) {
  let blob = file, mime = file.type;
  if (/^image\//.test(mime)) {
    const im = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('الصورة دي مش مدعومة، جرّب JPG أو PNG'); }), k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); if (mime !== 'image/png') mime = 'image/jpeg';
    blob = await new Promise((ok) => c.toBlob(ok, mime, 0.84));
  }
  if (blob.size > 6 * 1024 * 1024) throw new Error('أقصى حجم للملف 6 ميجا');
  return (await post('/files', { name: file.name || 'image', mime, data: await b64(blob), private: priv ? 1 : 0 })).id;
}
const DOCS = '.pdf,.docx,.xlsx,.pptx,image/png,image/jpeg,image/webp';
const fileField = (k, l, { photo, w = 1, hint } = {}) => h`<label class="f ${w ? 'w' : ''}" data-f="${k}"><span>${l}</span><input type="file" data-file="${k}" accept="${photo ? 'image/*' : DOCS}">${hint && h`<small class="mut">${hint}</small>`}</label>`;
async function uploads(f, o) { const r = {}; for (const i of f.querySelectorAll('[data-file]')) if (i.files[0]) r[i.dataset.file] = await upload(i.files[0], o); return r; }

// ---------- البحث السريع ----------
let HITS = null;
ACT.find = async () => {
  const d = modal('بتدور على إيه؟', h`<input type="search" id="q" placeholder="اسم مدرس أو قسم" aria-label="بحث" autocomplete="off"><div class="hits mt"></div>`), box = $('.hits', d), q = $('#q', d), clean = (s) => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  const draw = () => {
    const t = clean(q.value.trim()), hit = (s) => !t || clean(s).includes(t) || clean(tr(s)).includes(t), list = pages().filter((k) => hit(nm(k)) || hit(PAGE[k][4] || '')).slice(0, t ? 8 : 6), ppl = t ? (HITS || []).filter((x) => clean(x.name).includes(t)).slice(0, 8) : [];
    paint(box, h`${ppl.map((x) => h`<a href="${ME.manager || ME.can.paper ? `#/profile/${x.id}` : `#/chat/d:${Math.min(ME.id, x.id)}:${Math.max(ME.id, x.id)}`}">${av(x.name)}<div class="f1"><b>${x.name}</b><small class="sub">${ROLE[x.role]}</small></div></a>`)}${list.map((k) => h`<a href="#/${k}">${ic(PAGE[k][0])}<span class="f1">${nm(k)}</span></a>`)}${!ppl.length && !list.length && h`<p class="mut">مفيش نتيجة</p>`}`);
  };
  q.addEventListener('input', draw); q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const a = $('a', box); if (a) location.hash = a.getAttribute('href'); } });
  box.addEventListener('click', (e) => { if (e.target.closest('a')) d.close(); }); draw(); q.focus();
  if (!HITS) { try { HITS = (await get('/rooms')).people; draw(); } catch { HITS = null; } }
};
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && ME && !$('dialog[open]')) { e.preventDefault(); ACT.find(); } });

// ---------- كروت الصفحة الرئيسية ----------
const WAIT = { tasks: ['مهمة عليك', 'مهام عليك'], meetings: ['دعوة اجتماع', 'دعوات اجتماع'], swaps: ['طلب تبديل', 'طلبات تبديل'], requests: ['طلب جديد', 'طلبات جديدة'], docs: ['ملف لازم تقراه', 'ملفات لازم تقراها'], polls: ['استطلاع مستني رأيك', 'استطلاعات مستنية رأيك'], assets: ['عهدة محتاجة تأكيد', 'عهد محتاجة تأكيد'], box: ['رسالة في الصندوق', 'رسايل في الصندوق'], papers: ['ورقة قربت تنتهي', 'أوراق قربت تنتهي'], handover: ['حصة محتاجة توضيح للبديل', 'حصص محتاجة توضيح للبديل'], plan: ['فصل متأخر عن الخطة', 'فصول متأخرة عن الخطة'] };
const EV = { trip: ['رحلة', 'b'], party: ['حفلة', 'r'], exam: ['امتحانات', 'a'], training: ['تدريب', 'c'], visit: ['زيارة', 'd'], other: ['مناسبة', ''] };
const KD = { thanks: ['شكرًا', 'heart', 'r'], help: ['ساعد زميله', 'hand-heart', 'b'], idea: ['فكرة حلوة', 'lightbulb', 'a'], commit: ['التزام', 'medal', 'd'], results: ['نتايج ممتازة', 'trophy', 'c'] };
const CARDS = {
  duty: ['الإشراف النهارده', (o) => o.duty?.length && h`<section class="card"><header><h2>${CARDS.duty[0]}</h2><a href="#/duty">الجدول كله</a></header>${o.duty.map((d) => { const here = d.people.filter((p) => !p.away); return h`<div class="line"><div class="f1"><b>${d.name}</b><small class="sub"><span class="num">${d.start} - ${d.end}</span> · ${here.map((p) => p.name).join('، ') || 'محدش'}</small></div>${here.length < d.need ? h`<span class="pill no">ناقص ${d.need - here.length}</span>` : here.every((p) => p.done) ? h`<span class="pill ok">أكدوا</span>` : h`<span class="pill off">متوزع</span>`}</div>`; })}</section>`],
  meetings: ['اجتماعات الأسبوع', (o) => o.meetings?.length > 0 && h`<section class="card"><header><h2>${CARDS.meetings[0]}</h2><a href="#/meetings">الكل</a></header>${o.meetings.map((m) => h`<a class="line lnk" href="#/meetings"><div class="f1"><b>${m.title}</b><small class="sub">${whenDay(m.day)} · <span class="num">${m.start}</span>${m.place ? h` · ${m.place}` : ''}</small></div></a>`)}</section>`],
  behind: ['متأخر عن خطة المنهج', (o) => o.behind?.length > 0 && h`<section class="card"><header><h2>${CARDS.behind[0]}</h2><a href="#/plan">الخطة</a></header>${o.behind.map((x) => h`<a class="line lnk" href="#/plan/${x.subject_id}/${x.class_id}"><div class="f1"><b>${x.class}</b><small class="sub">${x.teacher} · الدور على: ${x.next}</small></div><span class="pill ${x.days > 7 ? 'no' : 'wait'}">${daysN(x.days)}</span></a>`)}</section>`],
  events: ['جاي قريب', (o) => o.events?.length > 0 && h`<section class="card"><header><h2>${CARDS.events[0]}</h2><a href="#/events">التقويم</a></header>${o.events.map((e) => h`<div class="line"><span class="ib ${EV[e.kind][1]}">${ic(EVI[e.kind])}</span><div class="f1"><b>${e.title}</b><small class="sub">${e.from_day === e.to_day ? whenDay(e.from_day) : h`من ${dm(e.from_day)} لـ ${dm(e.to_day)}`}${e.place ? h` · ${e.place}` : ''}</small></div></div>`)}</section>`],
  kudos: ['شكر جديد', (o) => (o.kudos?.length > 0 || o.birthdays?.length > 0) && h`<section class="card"><header><h2>${CARDS.kudos[0]}</h2>${sees('kudos') && h`<a href="#/kudos">اللوحة</a>`}</header>${o.birthdays.map((b) => h`<div class="line"><span class="ib a">${ic('cake')}</span><div class="f1"><b>${b.name}</b><small class="sub">عيد ميلاده النهارده</small></div></div>`)}${(o.kudos || []).map((k) => h`<div class="line"><span class="ib ${KD[k.kind][2]}">${ic(KD[k.kind][1])}</span><div class="f1"><b>${k.name}</b><small class="sub">${k.body} · من ${k.sender}</small></div></div>`)}</section>`],
};
const EVI = { trip: 'bus', party: 'party-popper', exam: 'clipboard-list', training: 'graduation-cap', visit: 'handshake', other: 'calendar-days' };
const waitStrip = (o) => o.wait.length > 0 && h`<section><h2 class="mini-h">مستني منك</h2><div class="todo">${o.wait.map((w) => h`<a href="#/${w.k === 'handover' ? 'handover' : w.k}">${ic(w.k === 'handover' ? 'notebook-pen' : PAGE[w.k][0])}<b>${w.n}</b><span>${WAIT[w.k][w.n > 1 && w.n < 11 ? 1 : 0]}${w.late > 0 && h`<small class="bad">${w.late === 1 ? 'واحدة فات ميعادها' : `${w.late} فات ميعادهم`}</small>`}</span></a>`)}</div></section>`;
// ترتيب الشخص محفوظ، والكارت المخفي بعلامة ناقص، والكارت الجديد يظهر في الآخر
const order = (all) => { const s = ME.mine.home || [], k = s.map((x) => x.replace('-', '')).filter((x) => all.includes(x)); return [...k, ...all.filter((x) => !k.includes(x))].map((x) => [x, !s.includes(`-${x}`)]); };
const homeKeys = () => (isApp() || ME.role === 'accountant' ? [] : ['people', 'top']).concat(Object.keys(CARDS)).filter((k) => ({ duty: ME.can.duty && sees('duty'), meetings: sees('meetings'), behind: sees('plan'), events: sees('events') })[k] ?? true);
const CNAME = { people: 'حضور المدرسين', top: 'الحصص الإضافية' };
ACT.arrange = () => {
  let l = order(homeKeys()); const d = modal('رتّب صفحتك', h`<p class="mut">الترتيب ده ليك انت بس.</p><div class="lst"></div>`, { foot: h`<button class="btn p" data-ok>احفظ</button>` }), box = $('.lst', d);
  const draw = () => paint(box, h`${l.map(([k, on], i) => h`<div class="sort"><b>${CNAME[k] || CARDS[k][0]}</b><button class="btn s ic" data-m="-1" data-i="${i}" aria-label="لفوق" ${raw(i ? '' : 'disabled')}>${ic('chevron-up')}</button><button class="btn s ic" data-m="1" data-i="${i}" aria-label="لتحت" ${raw(i < l.length - 1 ? '' : 'disabled')}>${ic('chevron-down')}</button><button class="btn s" data-h="${i}">${on ? 'اخفيه' : 'اظهره'}</button></div>`)}`);
  d.addEventListener('click', async (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.m) { const i = Number(b.dataset.i), j = i + Number(b.dataset.m); [l[i], l[j]] = [l[j], l[i]]; draw(); } else if (b.dataset.h) { const x = l[b.dataset.h]; x[1] = !x[1]; draw(); } else if ('ok' in b.dataset) { try { await myPrefs({ home: l.map(([k, on]) => (on ? k : `-${k}`)) }); d.close(); toast('اتحفظ'); refresh(); } catch (x) { toast(x.message); } } });
  draw();
};
const homeCards = (o, extra = {}) => order(homeKeys()).filter(([, on]) => on).map(([k]) => extra[k] || CARDS[k]?.[1](o)).filter(Boolean);

// ---------- صفحة الخدمات (موبايل المدرس) ----------
const tile = (k) => h`<a class="tile" href="#/${k}"><span class="ib ${PAGE[k][3] || ''}">${ic(PAGE[k][0])}</span><div><b>${nm(k)}</b><small class="sub">${PAGE[k][4] || ''}</small></div></a>`;
const tiles = () => Object.entries(GROUPS).filter(([g]) => g !== 'top').map(([g, l]) => [l, pages().filter((k) => PAGE[k][2] === g)]).filter(([, a]) => a.length).map(([l, a]) => h`<h2 class="mini-h">${l}</h2><div class="tiles">${a.map(tile)}</div>`);
