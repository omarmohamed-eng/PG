/* v8: هوية الصالة (لون، لوجو، اسم)، تخصيص كل مستخدم (لون، حجم الخط، الوحدة، أول صفحة، ترتيب الرئيسية)،
   لوحة المالك القابلة للترتيب، الحقول الإضافية، الباقات المرنة، تمارين المدربين، وصفحة «كل حاجة» بالعناوين */

const BRAND_COLORS = ['#ff5a1f', '#e11d48', '#f59e0b', '#22c55e', '#10b981', '#06b6d4', '#3b82f6', '#6366f1', '#a855f7', '#ec4899', '#c8f135', '#f5f5f4'];
const LOGIN_PHOTOS = ['gym', 'hall', 'group', 'cardio', 'cross', 'yoga', 'arms', 'legs', 'chest', 'back', 'core', 'shoulders'];
const SIZES = { s: 0.92, m: 1, l: 1.1, xl: 1.22 };
const myPrefs = () => (typeof state !== 'undefined' && state.me && state.me.prefs) || {};

function mix(hexA, hexB, k) {
  const a = hexA.match(/\w\w/g).map((x) => parseInt(x, 16)), b = hexB.match(/\w\w/g).map((x) => parseInt(x, 16));
  return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * k).toString(16).padStart(2, '0')).join('');
}
const lightOf = (hex) => { const [r, g, b] = hex.match(/\w\w/g).map((x) => parseInt(x, 16)); return (r * 299 + g * 587 + b * 114) / 1000 > 160; };

// يطبّق لون الصالة (أو لون العضو) وحجم الخط على التطبيق كله
function applyBrand() {
  const root = document.documentElement.style, p = myPrefs(), g = state.gym || {};
  const c = p.accent || g.brand_color || '';
  if (c) {
    const hi = mix(c, '#ffffff', 0.18), lo = mix(c, '#000000', 0.12), ink = lightOf(c) ? '#0b0b0c' : '#fff';
    root.setProperty('--accent', c); root.setProperty('--accent-ink', mix(c, '#ffffff', 0.1)); root.setProperty('--kicker', mix(c, '#ffffff', 0.1));
    root.setProperty('--btn', `linear-gradient(90deg, ${lo}, ${hi})`); root.setProperty('--nav-on', `linear-gradient(90deg, ${lo}, ${hi})`);
    root.setProperty('--on-accent', ink); root.setProperty('--nav-on-ink', ink);
  } else ['--accent', '--accent-ink', '--kicker', '--btn', '--nav-on', '--on-accent', '--nav-on-ink'].forEach((k) => root.removeProperty(k));
  document.body.style.zoom = SIZES[p.size] && p.size !== 'm' ? SIZES[p.size] : '';
  document.body.classList.toggle('compact', p.density === 'compact');
  if (g.id) localStorage.setItem('gym-brand', JSON.stringify({ id: g.id, name: g.app_name || g.name, has_logo: g.has_logo, logo_v: g.logo_v, color: g.brand_color, photo: g.login_photo, tagline: g.tagline }));
}
const cachedBrand = () => { try { return JSON.parse(localStorage.getItem('gym-brand') || 'null'); } catch { return null; } };
const logoUrl = (g) => `/api/gym-logo/${g.id}?v=${g.logo_v || 0}`;
const brandMark = (g = state.gym || {}) => (g.has_logo ? `<span class="brand-mark logo"><img src="${logoUrl(g)}" alt=""></span>` : `<span class="brand-mark">${icon('dumbbell', 22)}</span>`);
const brandName = (g = state.gym || {}) => esc(g.app_name || g.name || '');

/* ---------- الوزن بالباوند ---------- */
const LB = 2.20462;
const unitLb = () => myPrefs().unit === 'lb';
function lbPass(root) {
  if (!unitLb() || !root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const re = /(\d+(?:[.,]\d+)?)(\s*)(كجم|كيلو|kg)\b/g;
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.parentElement?.closest('input,textarea,[data-nolb]')) continue;
    const v = n.nodeValue;
    if (re.test(v)) { re.lastIndex = 0; n.nodeValue = v.replace(re, (m, x, sp) => `${Math.round(Number(x.replace(',', '.')) * LB * 10) / 10}${sp}${lang === 'en' ? 'lb' : 'رطل'}`); continue; }
    // <span class="num">60</span> كجم
    const t = v.trim();
    if (/^(كجم|kg)\b/.test(t) && n.previousSibling?.nodeType === 1 && n.previousSibling.classList?.contains('num') && !n.previousSibling.dataset.lb) {
      const s = n.previousSibling, x = Number(s.textContent.replace(/[^\d.\-+]/g, ''));
      if (Number.isFinite(x)) { s.textContent = (s.textContent.trim().startsWith('+') ? '+' : '') + Math.round(x * LB * 10) / 10; s.dataset.lb = 1; n.nodeValue = v.replace(/كجم|kg/, lang === 'en' ? 'lb' : 'رطل'); }
    }
  }
}
if (typeof MutationObserver !== 'undefined') {
  let lbT = 0;
  new MutationObserver(() => { if (!unitLb()) return; clearTimeout(lbT); lbT = setTimeout(() => lbPass(document.getElementById('app')), 30); }).observe(document.documentElement, { childList: true, subtree: true });
}

/* ---------- صفحة «كل حاجة» بالعناوين ---------- */
function hubGroups() {
  const u = state.me, full = u.role === 'owner' && u.perm !== 'reception';
  const T = (href, ic, ar, en, sar, sen) => ({ href, ic, t: L(ar, en), s: L(sar, sen) });
  if (u.role === 'member') return [
    [L('تمريني', 'My training'), 'dumbbell', [T('workouts', 'dumbbell', 'برنامجي', 'My plan', 'تمارين مدربك', 'From your coach'), T('build', 'hammer', 'ابني تمرينك', 'Build a workout', 'اختار من المكتبة', 'Pick from the library'), T('programs', 'layers', 'برامج جاهزة', 'Ready programs', '20 برنامج متنوع', '20 varied programs'), T('quick', 'timer', 'تمارين سريعة', 'Quick workouts', '10 و15 و20 دقيقة', '10, 15, 20 min'), T('timer', 'alarm-clock', 'مؤقت التمارين', 'Interval timer', 'تاباتا، EMOM، AMRAP', 'Tabata, EMOM, AMRAP'), T('library', 'person-standing', 'مكتبة التمارين', 'Exercise library', 'رسوم متحركة', 'Animated moves'), T('run', 'footprints', 'الجري والمشي', 'Run & walk', 'GPS وتحديات', 'GPS and challenges'), T('calm', 'wind', 'يوجا وتنفس', 'Yoga & breathing', 'إطالة وتأمل', 'Stretch and meditate')]],
    [L('جسمي وصحتي', 'Body & health'), 'heart-pulse', [T('progress', 'chart-line', 'تقدمي', 'My progress', 'الوزن والقياسات', 'Weight and stats'), T('measures', 'ruler', 'قياسات الجسم', 'Body measurements', 'صدر، دراع، وسط', 'Chest, arms, waist'), T('photos', 'image', 'قبل وبعد', 'Before & after', 'قارن صورك', 'Compare photos'), T('strength', 'chart-spline', 'تقدم القوة', 'Strength', 'رسم لكل تمرين', 'A chart per lift'), T('recovery', 'battery-charging', 'الاستشفاء', 'Recovery', 'جاهز النهارده؟', 'Ready today?'), T('injuries', 'bandage', 'الإصابات', 'Injuries', 'تمارين آمنة', 'Safe alternatives'), T('habits', 'sparkles', 'عاداتي والمكملات', 'Habits & supplements', 'علامة صح كل يوم', 'Daily check'), T('calc', 'calculator', 'الحاسبات', 'Calculators', 'أقصى وزن والدهون', '1RM and body fat')]],
    [L('أكلي', 'My food'), 'salad', [T('diet', 'salad', 'نظام الأكل', 'Meal plan', 'سعراتك ووجباتك', 'Calories and meals'), T('recipes', 'chef-hat', 'وصفات صحية', 'Healthy recipes', '16 وصفة بقيمها', '16 recipes'), T('grocery', 'shopping-cart', 'قايمة المشتريات', 'Grocery list', 'من نظامك للأسبوع', 'From your weekly plan'), T('eatout', 'utensils', 'أكل المطاعم', 'Eating out', 'البيك، ماك، شاورما', 'Albaik, McD, shawarma')]],
    [L('الصالة', 'The gym'), 'building-2', [T('classes', 'calendar-days', 'الحصص', 'Classes', 'احجز مكانك', 'Book your spot'), T('book', 'calendar-check', 'احجز ملعب أو ساونا', 'Book a court or sauna', 'بادل، اسكواش، خزنة', 'Padel, squash, locker'), T('events', 'party-popper', 'الفعاليات', 'Events', 'بطولات وأيام مفتوحة', 'Competitions and open days'), T('crowd', 'gauge', 'زحمة الصالة', 'Gym crowd', 'أهدى وقت تروح', 'Quietest time'), T('card', 'id-card', 'كارت العضوية', 'Member card', 'كارت رقمي', 'Digital card'), T('music', 'headphones', 'الموسيقى', 'Music', 'قوايم حماسية', 'Hype playlists')]],
    [L('المجتمع', 'Community'), 'users', [T('feed', 'messages-square', 'مجتمع الصالة', 'Gym community', 'بوستات وإنجازات', 'Posts and wins'), T('buddy', 'handshake', 'زميل تمرين', 'Workout buddy', 'لاقي حد يتمرن معاك', 'Find a partner'), T('rewards', 'gift', 'النقاط والمكافآت', 'Points & rewards', 'بدّل نقطك', 'Redeem points'), T('challenges', 'trophy', 'التحديات', 'Challenges', 'لوحة الأبطال', 'Leaderboard'), T('badges', 'medal', 'إنجازاتي', 'Badges', 'شارات بالالتزام', 'Earned badges'), T('invite', 'gift', 'هات صاحبك', 'Bring a friend', 'يوم ببلاش', 'Free day'), T('guests', 'user-plus', 'تصاريح الضيوف', 'Guest passes', 'دخّل ضيف', 'Bring a guest')]],
    [L('اشتراكي وحسابي', 'Plan & account'), 'user', [T('plan', 'credit-card', 'اشتراكي', 'My plan', 'جدّد أو جمّد', 'Renew or freeze'), T('offers', 'badge-percent', 'العروض', 'Offers', 'عروض الصالة', 'Gym offers'), T('pt', 'dumbbell', 'التدريب الشخصي', 'Personal training', 'حصصك', 'Your sessions'), T('chat', 'message-circle', 'الرسايل', 'Messages', 'مدربك والإدارة', 'Coach and staff'), T('inbox', 'bell', 'التنبيهات', 'Notifications', 'اختار اللي يوصلك', 'Choose what you get'), T('complaints', 'flag', 'ملاحظة للإدارة', 'Feedback', 'بتوصل للإدارة بس', 'Only management sees it'), T('look', 'palette', 'شكل التطبيق', 'Look & feel', 'اللون والخط والترتيب', 'Colour, size, order'), T('account', 'user', 'حسابي', 'Account', 'الصورة وكلمة السر', 'Photo and password')]],
  ];
  if (u.role === 'coach') return [
    [L('متدربيني', 'My trainees'), 'users', [T('', 'users', 'متدربيني', 'Trainees', 'كل متدرب وبرنامجه', 'Each trainee'), T('board', 'activity', 'الالتزام', 'Compliance', 'مين محتاج متابعة', 'Who needs follow-up'), T('chat', 'message-circle', 'الرسايل', 'Messages', 'متدربينك والإدارة', 'Trainees and staff'), T('notify', 'megaphone', 'تنبيه لمتدربيني', 'Notify trainees', 'رسالة لكلهم', 'Message them all')]],
    [L('التمارين', 'Training'), 'dumbbell', [T('templates', 'list-checks', 'القوالب', 'Templates', 'برامج جاهزة', 'Ready plans'), T('myex', 'square-plus', 'تماريني الخاصة', 'My exercises', 'بصورة وفيديو', 'With photo and video'), T('library', 'person-standing', 'المكتبة', 'Library', 'رسوم متحركة', 'Animated moves'), T('quick', 'timer', 'تمارين سريعة', 'Quick workouts', 'من غير أدوات', 'No equipment'), T('timer', 'alarm-clock', 'مؤقت التمارين', 'Interval timer', 'للحصص', 'For classes'), T('classes', 'calendar-days', 'الحصص', 'Classes', 'الجدول', 'Schedule')]],
    [L('الصالة', 'The gym'), 'building-2', [T('feed', 'messages-square', 'مجتمع الصالة', 'Community', 'انشر نصيحة', 'Post a tip'), T('events', 'party-popper', 'الفعاليات', 'Events', 'نظّم بطولة', 'Run an event'), T('challenges', 'trophy', 'التحديات', 'Challenges', 'لوحة الأبطال', 'Leaderboard'), T('equipment', 'wrench', 'الأجهزة', 'Equipment', 'بلّغ عن عطل', 'Report a fault'), T('music', 'headphones', 'الموسيقى', 'Music', 'قايمتك', 'Your playlist'), T('look', 'palette', 'شكل التطبيق', 'Look & feel', 'اللون والخط', 'Colour and size'), T('account', 'user', 'حسابي', 'Account', 'الصورة وكلمة السر', 'Photo and password')]],
  ];
  return [
    [L('الأعضاء والحضور', 'Members & check-ins'), 'users', [T('members', 'users', 'الأعضاء', 'Members', 'كل الأعضاء', 'All members'), T('attendance', 'scan-line', 'الحضور', 'Check-ins', 'QR والضيوف', 'QR and guests'), T('requests', 'inbox', 'الطلبات', 'Requests', 'تجميد وتجديد', 'Freeze and renew'), T('retention', 'user-x', 'بطلوا ييجوا', 'Lapsed', 'رسالة جاهزة', 'Ready message'), T('leads', 'user-plus', 'عملاء محتملين', 'Leads', 'المتابعة', 'Follow-up')]],
    [L('التواصل والتسويق', 'Communication & marketing'), 'megaphone', [T('notify', 'megaphone', 'التنبيهات والعروض', 'Notifications & offers', 'حملات وتنبيهات تلقائية', 'Campaigns and auto alerts'), T('chat', 'message-circle', 'الرسايل', 'Messages', 'الأعضاء والمدربين', 'Members and coaches'), T('feed', 'messages-square', 'مجتمع الصالة', 'Community', 'بوستات ومراجعة', 'Posts and moderation'), T('events', 'party-popper', 'الفعاليات', 'Events', 'بطولات وأيام مفتوحة', 'Competitions'), T('rewards', 'gift', 'النقاط والمكافآت', 'Points & rewards', 'متجر المكافآت', 'Reward store'), T('challenges', 'trophy', 'التحديات', 'Challenges', 'لوحة الأبطال', 'Leaderboard'), ...(full ? [T('complaints', 'flag', 'الشكاوى', 'Complaints', 'بتوصلك إنت بس', 'Only you see them')] : [])]],
    [L('المدربين والتمارين', 'Coaches & training'), 'dumbbell', [T('team', 'users-round', 'فريق المدربين', 'Coach team', 'الأداء والمتدربين', 'Performance'), T('board', 'activity', 'متابعة الالتزام', 'Compliance', 'التمرين والأكل', 'Training and food'), T('classes', 'calendar-days', 'الحصص', 'Classes', 'الجدول', 'Schedule'), T('templates', 'list-checks', 'قوالب التمارين', 'Templates', 'برامج توزعها', 'Plans to assign'), T('myex', 'square-plus', 'تمارين المدربين', 'Coach exercises', 'بصورة وفيديو', 'Photo and video'), T('library', 'person-standing', 'مكتبة التمارين', 'Library', 'رسوم متحركة', 'Animated moves'), T('music', 'headphones', 'الموسيقى', 'Music', 'قايمة الصالة', 'Gym playlist')]],
    [L('المكان والمرافق', 'Facilities'), 'building-2', [T('book', 'calendar-check', 'المرافق والحجوزات', 'Facilities & bookings', 'ملاعب، ساونا، خزن', 'Courts, sauna, lockers'), T('shop', 'shopping-bag', 'المتجر', 'Shop', 'بيع ومخزون', 'Sales and stock'), T('equipment', 'wrench', 'الأجهزة', 'Equipment', 'الصيانة', 'Maintenance')]],
    ...(full ? [[L('الإدارة والتخصيص', 'Admin & customisation'), 'settings', [T('brand', 'paintbrush', 'هوية الصالة', 'Gym brand', 'اللوجو واللون والاسم', 'Logo, colour, name'), T('plans', 'tags', 'الباقات', 'Plans', 'زيارات، طلاب، عائلي', 'Visits, students, family'), T('fields', 'list-plus', 'حقول الأعضاء', 'Member fields', 'بيانات إضافية', 'Extra details'), T('money', 'wallet', 'المالية', 'Finance', 'الدخل والمصاريف', 'Income and costs'), T('reports', 'chart-column', 'التقارير', 'Reports', 'Excel', 'Excel'), T('settings', 'settings', 'الإعدادات', 'Settings', 'الأوقات والعقد', 'Hours and contract'), T('look', 'palette', 'شكل التطبيق', 'Look & feel', 'لونك وحجم الخط', 'Your colour and size'), T('account', 'user', 'حسابي', 'Account', 'الصورة وكلمة السر', 'Photo and password')]]] : [[L('حسابي', 'Account'), 'user', [T('look', 'palette', 'شكل التطبيق', 'Look & feel', 'لونك وحجم الخط', 'Colour and size'), T('account', 'user', 'حسابي', 'Account', 'الصورة وكلمة السر', 'Photo and password')]]]),
  ];
}
function hubPage() {
  const groups = hubGroups();
  shell('more', `${head(L('كل حاجة', 'Everything'), L('كل أقسام التطبيق في مكان واحد', 'Every section in one place'))}
    <div class="search hub-q">${icon('search', 18)}<input id="hq" placeholder="${L('دوّر على قسم: جري، وصفات، حجز…', 'Find a section: run, recipes, booking…')}" autocomplete="off"></div>
    ${groups.map(([title, ic, items]) => `<section class="hub-g"><h2>${icon(ic, 18)} ${title}</h2><div class="hub-grid">${items.map((x) => `<a class="hub-t" href="#/${x.href}" data-q="${esc((x.t + ' ' + x.s).toLowerCase())}"><span class="hub-ic">${icon(x.ic, 21)}</span><b>${x.t}</b><small>${x.s}</small></a>`).join('')}</div></section>`).join('')}
    <p class="muted small hub-none" hidden>${L('مفيش قسم بالاسم ده', 'No section matches')}</p>`);
  const qi = $('#hq');
  qi.oninput = () => {
    const v = qi.value.trim().toLowerCase(); let any = false;
    $$('.hub-g').forEach((g) => { let n = 0; $$('.hub-t', g).forEach((t) => { const ok = !v || t.dataset.q.includes(v) || t.textContent.toLowerCase().includes(v); t.hidden = !ok; if (ok) n++; }); g.hidden = !n; any ||= n > 0; });
    $('.hub-none').hidden = any;
  };
}

/* ---------- شكل التطبيق لكل مستخدم ---------- */
const HOME_SECS = [['today', 'النهارده', 'Today'], ['classes', 'حصص قريبة', 'Upcoming classes'], ['extras', 'العادات والزحمة والعروض', 'Habits, crowd, offers'], ['sub', 'اشتراكي', 'My plan'], ['coach', 'مدربي', 'My coach'], ['promo', 'هات صاحبك', 'Bring a friend']];
function lookPage() {
  const p = myPrefs(), u = state.me, order = (p.order && p.order.length ? p.order : HOME_SECS.map((x) => x[0])).filter((k) => HOME_SECS.some((x) => x[0] === k));
  HOME_SECS.forEach(([k]) => { if (!order.includes(k)) order.push(k); });
  const starts = u.role === 'member' ? [['', L('الرئيسية', 'Home')], ['workouts', L('برنامجي', 'My plan')], ['diet', L('الأكل', 'Food')], ['progress', L('تقدمي', 'Progress')], ['feed', L('المجتمع', 'Community')], ['more', L('كل حاجة', 'Everything')]]
    : u.role === 'coach' ? [['', L('متدربيني', 'Trainees')], ['board', L('الالتزام', 'Compliance')], ['chat', L('الرسايل', 'Messages')]] : [['', L('الرئيسية', 'Home')], ['members', L('الأعضاء', 'Members')], ['attendance', L('الحضور', 'Check-ins')]];
  shell('more', `${head(L('شكل التطبيق', 'Look & feel'), L('خليه على مزاجك: اللون والخط والترتيب', 'Make it yours: colour, size and order'))}
    <div class="card"><div class="ch"><h2>${icon('palette', 18)} ${L('الثيم', 'Theme')}</h2></div><div class="grid g3">${THEMES.map(([k, l, bg, ac]) => `<button class="btn ${k === theme ? '' : 'line'}" data-theme="${k}" style="justify-content:flex-start"><span class="sw2" style="background:linear-gradient(135deg, ${bg} 50%, ${ac} 50%)"></span>${tr(l)}</button>`).join('')}</div></div>
    <div class="card"><div class="ch"><h2>${icon('droplet', 18)} ${L('لونك المفضل', 'Your colour')}</h2></div><div class="swatches"><button class="swatch def ${!p.accent ? 'on' : ''}" data-acc="" title="${L('لون الصالة', 'Gym colour')}">${icon('rotate-ccw', 16)}</button>${BRAND_COLORS.map((c) => `<button class="swatch ${p.accent === c ? 'on' : ''}" data-acc="${c}" style="background:${c}"></button>`).join('')}<label class="swatch pick" title="${L('لون تاني', 'Other colour')}">${icon('plus', 16)}<input type="color" id="accpick" value="${p.accent || '#ff5a1f'}"></label></div><p class="muted small">${L('الزرار الأول يرجّعك للون الصالة', 'The first button resets to the gym colour')}</p></div>
    <div class="grid g2">
      <div class="card"><div class="ch"><h2>${icon('type', 18)} ${L('حجم الخط', 'Text size')}</h2></div><div class="seg wide">${[['s', 'A-'], ['m', 'A'], ['l', 'A+'], ['xl', 'A++']].map(([k, l]) => `<button class="${(p.size || 'm') === k ? 'on' : ''}" data-size="${k}">${l}</button>`).join('')}</div></div>
      <div class="card"><div class="ch"><h2>${icon('rows-3', 18)} ${L('المسافات', 'Spacing')}</h2></div><div class="seg wide"><button class="${p.density !== 'compact' ? 'on' : ''}" data-den="cozy">${L('مريحة', 'Comfortable')}</button><button class="${p.density === 'compact' ? 'on' : ''}" data-den="compact">${L('مضغوطة', 'Compact')}</button></div></div>
      ${u.role === 'member' ? `<div class="card"><div class="ch"><h2>${icon('weight', 18)} ${L('وحدة الوزن', 'Weight unit')}</h2></div><div class="seg wide"><button class="${!unitLb() ? 'on' : ''}" data-unit="kg">${L('كيلو', 'kg')}</button><button class="${unitLb() ? 'on' : ''}" data-unit="lb">${L('رطل (باوند)', 'lb')}</button></div><p class="muted small">${L('الأرقام بتتعرض بالرطل، والإدخال لسه بالكيلو', 'Shown in pounds; entries stay in kg')}</p></div>` : ''}
      <div class="card"><div class="ch"><h2>${icon('door-open', 18)} ${L('أول صفحة تفتح', 'Start page')}</h2></div><select id="startp" class="sel">${starts.map(([k, l]) => `<option value="${k}" ${(p.start || '') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    </div>
    ${u.role === 'member' ? `<div class="card"><div class="ch"><h2>${icon('arrow-up-down', 18)} ${L('ترتيب أقسام الرئيسية', 'Home section order')}</h2></div><div class="list order">${order.map((k, i) => { const s = HOME_SECS.find((x) => x[0] === k); return `<div class="row" data-k="${k}"><b>${L(s[1], s[2])}</b><span style="display:flex;gap:6px"><button class="ibtn sm" data-up="${i}" ${i ? '' : 'disabled'}>${icon('chevron-up', 16)}</button><button class="ibtn sm" data-down="${i}" ${i < order.length - 1 ? '' : 'disabled'}>${icon('chevron-down', 16)}</button></span></div>`; }).join('')}</div></div>` : ''}`);
  const save = async (b, msg) => { try { const r = await api('/me/look', 'PUT', b); state.me.prefs = r.prefs; applyBrand(); if (msg !== false) toast(msg || L('اتحفظ', 'Saved')); lookPage(); } catch (e) { toast(e.message); } };
  on('[data-theme]', (b) => { theme = applyTheme(b.dataset.theme); localStorage.setItem('gym-theme', theme); applyBrand(); lookPage(); });
  on('[data-acc]', (b) => save({ accent: b.dataset.acc }));
  $('#accpick').onchange = (e) => save({ accent: e.target.value });
  on('[data-size]', (b) => save({ size: b.dataset.size }));
  on('[data-den]', (b) => save({ density: b.dataset.den }));
  on('[data-unit]', (b) => save({ unit: b.dataset.unit }));
  $('#startp').onchange = (e) => save({ start: e.target.value });
  const move = (i, d) => { const o = [...order]; [o[i], o[i + d]] = [o[i + d], o[i]]; save({ order: o }, false); };
  on('[data-up]', (b) => move(Number(b.dataset.up), -1));
  on('[data-down]', (b) => move(Number(b.dataset.down), 1));
}
// ترتيب أقسام رئيسية المتدرب حسب اختياره
function orderHome() {
  const o = myPrefs().order;
  if (!o || !o.length) return;
  const main = $('.main'), secs = {};
  $$('.main > [data-sec]').forEach((el) => { secs[el.dataset.sec] = el; });
  const anchor = $('.main > [data-sec]');
  if (!anchor) return;
  const marker = document.createComment('secs'); anchor.before(marker);
  let at = marker;
  for (const k of o) if (secs[k]) { at.after(secs[k]); at = secs[k]; }
  for (const [k, el] of Object.entries(secs)) if (!o.includes(k)) { at.after(el); at = el; }
  marker.remove();
}

/* ---------- هوية الصالة ---------- */
async function brandPage() {
  const g = (await api('/me')).gym; state.gym = g;
  const pal = g.brand_color || '';
  shell('more', `${head(L('هوية الصالة', 'Gym brand'), L('اللوجو واللون والاسم بيظهروا لكل أعضاءك، وفي شاشة الدخول', 'Logo, colour and name appear for all members and on the sign-in screen'))}
    <div class="brand-grid">
      <div class="col">
        <div class="card"><div class="ch"><h2>${icon('image', 18)} ${L('اللوجو', 'Logo')}</h2></div><div class="logo-row">${g.has_logo ? `<img class="logo-big" src="${logoUrl(g)}" alt="">` : `<span class="logo-big empty">${icon('dumbbell', 34)}</span>`}<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" id="lup">${icon('upload', 15)} ${L('ارفع لوجو', 'Upload logo')}</button>${g.has_logo ? `<button class="btn line sm" id="ldel">${L('شيله', 'Remove')}</button>` : ''}</div></div><p class="muted small">${L('صورة مربعة PNG أو JPG، أحسن بخلفية شفافة', 'Square PNG or JPG, ideally transparent')}</p></div>
        <div class="card"><div class="ch"><h2>${icon('droplet', 18)} ${L('لون البراند', 'Brand colour')}</h2></div><div class="swatches"><button class="swatch def ${!pal ? 'on' : ''}" data-bc="" title="${L('لون الثيم', 'Theme colour')}">${icon('rotate-ccw', 16)}</button>${BRAND_COLORS.map((c) => `<button class="swatch ${pal === c ? 'on' : ''}" data-bc="${c}" style="background:${c}"></button>`).join('')}<label class="swatch pick">${icon('plus', 16)}<input type="color" id="bcpick" value="${pal || '#ff5a1f'}"></label></div></div>
        <form class="card" id="bf"><div class="ch"><h2>${icon('type', 18)} ${L('الاسم والجملة', 'Name and tagline')}</h2></div>
          <label>${L('اسم التطبيق (اختياري، بدل اسم الصالة)', 'App name (optional, instead of gym name)')}<input name="app_name" value="${esc(g.app_name || '')}" placeholder="${esc(g.name)}"></label>
          <label>${L('جملة تحت الاسم', 'Tagline')}<input name="tagline" value="${esc(g.tagline || '')}" placeholder="${L('اتمرن صح، وشوف الفرق', 'Train right, see the change')}"></label>
          <label>${L('عدد تصاريح الضيوف لكل عضو في الشهر', 'Guest passes per member per month')}<input name="guest_max" type="number" min="0" max="10" value="${g.guest_max ?? 2}"></label>
          <input type="hidden" name="brand_color" value="${pal}"><input type="hidden" name="login_photo" value="${g.login_photo || 'gym'}">
          <button class="btn">${L('حفظ', 'Save')}</button></form>
        <div class="card"><div class="ch"><h2>${icon('image', 18)} ${L('صورة شاشة الدخول', 'Sign-in photo')}</h2></div><div class="photo-pick">${LOGIN_PHOTOS.map((k) => `<button class="${(g.login_photo || 'gym') === k ? 'on' : ''}" data-lp="${k}" style="${ph(k)}"></button>`).join('')}</div></div>
      </div>
      <div class="col"><div class="card prev-card"><small class="muted">${L('معاينة', 'Preview')}</small><div class="phone-prev" id="pprev"></div></div></div>
    </div>`);
  const f = $('#bf');
  const preview = () => {
    const c = f.brand_color.value || getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ff5a1f';
    $('#pprev').innerHTML = `<div class="pp-top" style="${ph(f.login_photo.value)}"><div class="pp-brand">${g.has_logo ? `<img src="${logoUrl(g)}">` : `<span style="background:${c}">${icon('dumbbell', 16)}</span>`}<b>${esc(f.app_name.value || g.name)}</b></div><h3>${esc(f.tagline.value || L('اتمرن صح، وشوف الفرق', 'Train right, see the change'))}</h3></div><div class="pp-body"><span class="pp-btn" style="background:linear-gradient(90deg, ${mix(c, '#000000', 0.12)}, ${mix(c, '#ffffff', 0.18)});color:${lightOf(c) ? '#000' : '#fff'}">${L('ابدأ التمرين', 'Start workout')}</span><div class="pp-row"><i style="background:${c}"></i><i></i><i></i></div><div class="pp-nav">${['house', 'dumbbell', 'salad', 'user'].map((x, i) => `<span style="${i ? '' : `color:${c}`}">${icon(x, 18)}</span>`).join('')}</div></div>`;
  };
  preview();
  f.oninput = preview;
  const pickC = (c) => { f.brand_color.value = c; $$('[data-bc]').forEach((b) => b.classList.toggle('on', b.dataset.bc === c)); preview(); };
  on('[data-bc]', (b) => pickC(b.dataset.bc));
  $('#bcpick').oninput = (e) => pickC(e.target.value);
  on('[data-lp]', (b) => { f.login_photo.value = b.dataset.lp; $$('[data-lp]').forEach((x) => x.classList.toggle('on', x === b)); preview(); });
  f.onsubmit = (e) => { e.preventDefault(); act(async () => { await api('/brand', 'PUT', Object.fromEntries(new FormData(f))); const d = await api('/me'); state.gym = d.gym; applyBrand(); }, L('اتحفظت هوية الصالة', 'Brand saved')); };
  on('#lup', () => { const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/webp' }); i.onchange = async () => { if (!i.files[0]) return; const bmp = await createImageBitmap(i.files[0]), k = Math.min(1, 512 / Math.max(bmp.width, bmp.height)), c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) }); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); await act(async () => { await api('/brand/logo', 'POST', { photo: c.toDataURL('image/png') }); const d = await api('/me'); state.gym = d.gym; applyBrand(); }, L('اترفع اللوجو', 'Logo uploaded')); }; i.click(); });
  on('#ldel', () => act(async () => { await api('/brand/logo', 'DELETE'); const d = await api('/me'); state.gym = d.gym; applyBrand(); }, L('اتشال اللوجو', 'Logo removed')));
}

/* ---------- لوحة المالك القابلة للتخصيص ---------- */
const DASH_W = [['banner', 'صورة الحضور', 'Check-in banner'], ['kpis', 'الأرقام الأساسية', 'Key numbers'], ['income', 'الدخل وحالة الاشتراكات', 'Income and memberships'], ['week', 'الحضور وحصص اليوم', 'Check-ins and classes'], ['extras', 'الفعاليات والحجوزات والمكافآت', 'Events, bookings, rewards'], ['lists', 'التجديدات والأكثر التزاماً', 'Renewals and top members'], ['birthdays', 'أعياد الميلاد', 'Birthdays'], ['risk', 'بطلوا ييجوا', 'Lapsed members']];
function dashOrder() { try { const d = JSON.parse(state.gym?.dash || '[]'); return Array.isArray(d) && d.length ? d : null; } catch { return null; } }
function applyDash() {
  const o = dashOrder(); if (!o) return;
  const els = {}; $$('.main [data-w]').forEach((e) => { els[e.dataset.w] = e; });
  const first = $('.main [data-w]'); if (!first) return;
  const marker = document.createComment('w'); first.before(marker); let at = marker;
  for (const k of o) if (els[k]) { els[k].hidden = false; at.after(els[k]); at = els[k]; }
  for (const [k, e] of Object.entries(els)) if (!o.includes(k)) e.hidden = true;
  marker.remove();
}
function dashCustomize() {
  let cur = dashOrder() || DASH_W.map((x) => x[0]);
  const draw = () => `<h2>${L('خصّص لوحتك', 'Customise your dashboard')}</h2><p class="muted small" style="margin:-8px 0 12px">${L('شغّل اللي يهمك ورتبه', 'Turn on what matters and order it')}</p><div class="list order">${[...cur, ...DASH_W.map((x) => x[0]).filter((k) => !cur.includes(k))].map((k) => { const w = DASH_W.find((x) => x[0] === k), onn = cur.includes(k), i = cur.indexOf(k); return `<div class="row"><label class="chk"><input type="checkbox" data-wk="${k}" ${onn ? 'checked' : ''}> <b>${L(w[1], w[2])}</b></label><span style="display:flex;gap:6px">${onn ? `<button class="ibtn sm" data-wu="${k}" ${i ? '' : 'disabled'}>${icon('chevron-up', 16)}</button><button class="ibtn sm" data-wd="${k}" ${i < cur.length - 1 ? '' : 'disabled'}>${icon('chevron-down', 16)}</button>` : ''}</span></div>`; }).join('')}</div><div class="actions"><button class="btn" id="dsave">${L('حفظ', 'Save')}</button><button class="btn line" data-x>${L('إلغاء', 'Cancel')}</button></div>`;
  const el = sheet(`<div id="dc">${draw()}</div>`);
  const wire = () => {
    $$('[data-wk]', el).forEach((c) => { c.onchange = () => { cur = c.checked ? [...cur, c.dataset.wk] : cur.filter((k) => k !== c.dataset.wk); $('#dc', el).innerHTML = draw(); wire(); }; });
    $$('[data-wu],[data-wd]', el).forEach((b) => { b.onclick = () => { const k = b.dataset.wu || b.dataset.wd, i = cur.indexOf(k), j = b.dataset.wu ? i - 1 : i + 1; [cur[i], cur[j]] = [cur[j], cur[i]]; $('#dc', el).innerHTML = draw(); wire(); }; });
    $('#dsave', el).onclick = () => act(async () => { await api('/dash', 'PUT', { widgets: cur }); state.gym.dash = JSON.stringify(cur); closeModal(); }, L('اتحفظت اللوحة', 'Dashboard saved'));
    translateNode(el);
  };
  wire();
}
// أقسام جديدة في لوحة المالك
async function ownerExtras() {
  const box = $('#oextra'); if (!box) return;
  const x = await api('/owner/extras').catch(() => null); if (!x) return;
  box.innerHTML = `<div class="card"><div class="ch"><h2>${icon('party-popper', 18)} ${L('الفعاليات الجاية', 'Upcoming events')}</h2><a href="#/events">${L('الكل', 'All')}</a></div>${x.events.length ? `<div class="list">${x.events.map((e) => `<a class="row" href="#/events"><span><b>${esc(e.title)}</b><small class="muted">${dateAr(e.day)} · ${time12(e.time)}</small></span><span class="tag acc"><span class="num">${e.going}</span>${e.cap ? `/<span class="num">${e.cap}</span>` : ''} ${L('رايح', 'going')}</span></a>`).join('')}</div>` : `<p class="muted small">${L('مفيش فعاليات جاية', 'No upcoming events')}</p>`}</div>
    <div class="stack"><a class="card stat-link" href="#/book"><span class="stat-ic">${icon('calendar-check', 18)}</span><b class="num">${x.bookings}</b><small>${L('حجز ملاعب وساونا النهارده', 'Facility bookings today')}${x.guests ? ` · <span class="num">${x.guests}</span> ${L('ضيف', 'guests')}` : ''}</small></a>
    <a class="card stat-link" href="#/rewards"><span class="stat-ic">${icon('gift', 18)}</span><b class="num">${x.redeem}</b><small>${L('طلبات مكافآت مستنية', 'Reward requests waiting')}</small></a><a class="card stat-link" href="#/feed"><span class="stat-ic">${icon('messages-square', 18)}</span><b class="num">${x.posts}</b><small>${L('بوست جديد في المجتمع النهارده', 'New community posts today')}</small></a></div>`;
  translateNode(box);
}

/* ---------- الحقول الإضافية ---------- */
async function fieldsPage() {
  const g = (await api('/me')).gym; let defs = []; try { defs = JSON.parse(g.fields || '[]'); } catch {}
  const row = (f = { label: '', type: 'text', opts: [] }) => `<div class="frow"><input data-f="label" placeholder="${L('اسم الحقل', 'Field name')}" value="${esc(f.label)}"><select data-f="type">${[['text', L('نص', 'Text')], ['number', L('رقم', 'Number')], ['date', L('تاريخ', 'Date')], ['select', L('اختيارات', 'Choices')]].map(([k, l]) => `<option value="${k}" ${f.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select><input data-f="opts" placeholder="${L('الاختيارات بفاصلة: أ، ب، ج', 'Choices, comma separated')}" value="${esc((f.opts || []).join('، '))}" ${f.type === 'select' ? '' : 'hidden'}><input type="hidden" data-f="key" value="${esc(f.key || '')}"><button class="ibtn sm" data-rm>${icon('trash-2', 15)}</button></div>`;
  shell('more', `${head(L('حقول الأعضاء', 'Member fields'), L('بيانات إضافية تسجلها لكل عضو: فصيلة الدم، عرفنا منين، رقم الطوارئ…', 'Extra details per member: blood type, source, emergency contact…'))}
    <div class="card"><div id="frows">${(defs.length ? defs : [{ label: '', type: 'text', opts: [] }]).map(row).join('')}</div><div style="display:flex;gap:8px;margin-top:12px"><button class="btn line sm" id="fadd">${icon('plus', 15)} ${L('حقل جديد', 'New field')}</button><button class="btn" id="fsave">${L('حفظ', 'Save')}</button></div></div>
    <p class="muted small">${L('الحقول بتظهر في صفحة كل عضو تحت «بيانات إضافية»', 'Fields appear on each member page under “Extra details”')}</p>`);
  const wire = () => { $$('[data-rm]').forEach((b) => { b.onclick = () => b.closest('.frow').remove(); }); $$('[data-f=type]').forEach((s) => { s.onchange = () => { s.parentElement.querySelector('[data-f=opts]').hidden = s.value !== 'select'; }; }); };
  wire();
  on('#fadd', () => { $('#frows').insertAdjacentHTML('beforeend', row()); translateNode($('#frows')); wire(); });
  on('#fsave', () => act(() => api('/fields', 'PUT', { fields: $$('.frow').map((r) => ({ label: $('[data-f=label]', r).value, type: $('[data-f=type]', r).value, opts: $('[data-f=opts]', r).value, key: $('[data-f=key]', r).value })) }), L('اتحفظت الحقول', 'Fields saved')));
}
async function memberFieldsCard(id) {
  const box = $('#mfields'); if (!box) return;
  const d = await api(`/members/${id}/fields`).catch(() => null);
  if (!d || !d.defs.length) { box.remove(); return; }
  box.innerHTML = `<div class="card"><div class="ch"><h2>${icon('list-plus', 18)} ${L('بيانات إضافية', 'Extra details')}</h2>${state.me.role === 'owner' ? `<button class="link small" id="mfedit">${L('تعديل', 'Edit')}</button>` : ''}</div><div class="kv">${d.defs.map((f) => `<div><small>${esc(f.label)}</small><b>${esc(String(d.values[f.key] ?? '—'))}</b></div>`).join('')}</div></div>`;
  translateNode(box);
  on('#mfedit', () => form(L('بيانات إضافية', 'Extra details'), d.defs.map((f) => ({ name: f.key, label: f.label, type: f.type === 'select' ? 'select' : f.type, options: f.type === 'select' ? [['', '—'], ...f.opts.map((o) => [o, o])] : undefined, value: d.values[f.key] ?? '' })), (v) => api(`/members/${id}/fields`, 'PUT', { values: v })));
}

/* ---------- الباقات المرنة ---------- */
const PLAN_KINDS = [['time', 'مدة عادية', 'Time based', 'calendar'], ['visits', 'باقة زيارات', 'Visit pack', 'ticket'], ['offpeak', 'أوقات هادية', 'Off-peak', 'sunrise'], ['student', 'طلاب', 'Students', 'graduation-cap'], ['family', 'عائلية', 'Family', 'users'], ['class', 'حصص بس', 'Classes only', 'calendar-days']];
async function plansPage() {
  const list = await api('/plans/all');
  shell('more', `${head(L('الباقات', 'Plans'), L('باقات بالمدة أو بعدد الزيارات أو بالأوقات الهادية، وطلاب وعائلات', 'By time, visit count, off-peak hours, students and families'), `<button class="btn" id="padd">${icon('plus', 17)} ${L('باقة جديدة', 'New plan')}</button>`)}
    <div class="grid g3">${list.map((p) => { const k = PLAN_KINDS.find((x) => x[0] === (p.kind || 'time')) || PLAN_KINDS[0]; return `<div class="card plan-c"><div class="row"><span class="tag acc">${icon(k[3], 13)} ${L(k[1], k[2])}</span><button class="ibtn sm" data-pdel="${p.id}">${icon('trash-2', 15)}</button></div><h3>${esc(tr(p.name))}</h3><b class="price"><span class="num">${p.price}</span> <small>${esc(state.gym.currency || 'ر.س')}</small></b><small class="muted">${L(`<span class="num">${p.days}</span> يوم`, `<span class="num">${p.days}</span> days`)}${p.kind === 'visits' ? ` · <span class="num">${p.visits}</span> ${L('زيارة', 'visits')}` : ''}${p.kind === 'offpeak' && p.hours ? ` · <span class="num" dir="ltr">${p.hours}</span>` : ''}</small>${p.note ? `<p class="muted small">${esc(p.note)}</p>` : ''}</div>`; }).join('')}</div>`);
  on('[data-pdel]', (b) => confirm(L('توقف الباقة دي؟', 'Retire this plan?')) && act(() => api('/plans/' + b.dataset.pdel, 'DELETE')));
  on('#padd', () => form(L('باقة جديدة', 'New plan'), [
    { name: 'name', label: L('اسم الباقة', 'Plan name'), required: true, placeholder: L('مثال: 12 زيارة', 'e.g. 12 visits') },
    { name: 'kind', label: L('نوع الباقة', 'Plan type'), type: 'select', options: PLAN_KINDS.map((k) => [k[0], L(k[1], k[2])]) },
    { name: 'days', label: L('صالحة لكام يوم', 'Valid for (days)'), type: 'number', required: true, value: 30 },
    { name: 'price', label: L('السعر', 'Price'), type: 'number', required: true, step: '0.01' },
    { name: 'visits', label: L('عدد الزيارات (لباقة الزيارات)', 'Visits (for visit packs)'), type: 'number', value: 12 },
    { name: 'hours', label: L('الأوقات المسموحة (للأوقات الهادية) مثال 06:00-15:00', 'Allowed hours (off-peak), e.g. 06:00-15:00'), value: '06:00-15:00', ltr: true },
    { name: 'note', label: L('ملاحظة تظهر للعضو', 'Note shown to members'), placeholder: L('مثال: بالكارنيه الجامعي', 'e.g. With student ID') },
  ], (d) => api('/plans', 'POST', d), { setup: (f) => { const sync = () => { f.visits.closest('label').hidden = f.kind.value !== 'visits'; f.hours.closest('label').hidden = f.kind.value !== 'offpeak'; }; f.kind.onchange = sync; sync(); } }));
}

/* ---------- تمارين المدربين الخاصة ---------- */
let CUSTOM_EX = null;
async function loadCustomEx(force) { if (!CUSTOM_EX || force) CUSTOM_EX = await api('/custom-ex').catch(() => []); return CUSTOM_EX; }
async function myExPage() {
  const list = await loadCustomEx(true), staff = state.me.role !== 'member';
  shell('more', `${head(staff ? L('تمارين المدربين', 'Coach exercises') : L('تمارين الصالة', 'Gym exercises'), L('تمارين خاصة بالصالة بصورة وفيديو وخطوات', 'Gym-specific moves with photo, video and steps'), staff ? `<button class="btn" id="cxadd">${icon('plus', 17)} ${L('تمرين جديد', 'New exercise')}</button>` : '')}
    ${list.length ? `<div class="grid g3">${list.map((x) => `<div class="card cx">${x.has_photo ? `<div class="cx-img" style="background-image:url(/api/custom-ex-photo/${x.id})"></div>` : `<div class="cx-img empty">${icon('dumbbell', 34)}</div>`}<div class="cx-b"><span class="tag">${esc(tr(MUSCLES.find((m) => m[0] === x.muscle)?.[1] || x.muscle))}${x.equip ? ' · ' + esc(x.equip) : ''}</span><h3>${esc(x.name)}</h3><small class="muted">${L('من', 'By')} ${esc(x.by_name)}</small>${x.steps ? `<ol class="steps">${x.steps.split('\n').filter(Boolean).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}${x.tips ? `<p class="small">${icon('lightbulb', 14)} ${esc(x.tips)}</p>` : ''}<div style="display:flex;gap:8px;flex-wrap:wrap">${x.video ? `<a class="btn sm" href="${esc(x.video)}" target="_blank" rel="noopener">${icon('play', 15)} ${L('الفيديو', 'Video')}</a>` : ''}${staff && (state.me.role === 'owner' || x.by_user === state.me.id) ? `<button class="btn line sm" data-cxdel="${x.id}">${icon('trash-2', 15)}</button>` : ''}</div></div></div>`).join('')}</div>` : `<div class="card">${empty('square-plus', staff ? L('ضيف أول تمرين خاص بالصالة', 'Add your first gym exercise') : L('لسه مفيش تمارين خاصة', 'No gym exercises yet'))}</div>`}`);
  on('[data-cxdel]', (b) => confirm(L('تمسح التمرين ده؟', 'Delete this exercise?')) && act(async () => { await api('/custom-ex/' + b.dataset.cxdel, 'DELETE'); await loadCustomEx(true); }));
  on('#cxadd', () => {
    let photo = null;
    form(L('تمرين جديد', 'New exercise'), [
      { name: 'name', label: L('اسم التمرين', 'Exercise name'), required: true },
      { name: 'muscle', label: L('العضلة', 'Muscle'), type: 'select', options: MUSCLES.map((m) => [m[0], L(m[1], m[2])]) },
      { name: 'equip', label: L('الأداة', 'Equipment'), placeholder: L('بار، دمبل، جهاز…', 'Bar, dumbbell, machine…') },
      { name: 'steps', label: L('الخطوات (كل خطوة في سطر)', 'Steps (one per line)'), type: 'textarea' },
      { name: 'tips', label: L('نصيحة', 'Tip') },
      { name: 'video', label: L('لينك فيديو يوتيوب (اختياري)', 'YouTube link (optional)'), ltr: true },
      { html: `<button type="button" class="btn line sm" id="cxph" style="margin-bottom:12px">${icon('camera', 15)} ${L('صورة للتمرين', 'Exercise photo')} <span id="cxphn"></span></button>` },
    ], async (d) => { await api('/custom-ex', 'POST', { ...d, photo }); await loadCustomEx(true); }, { setup: (f) => { $('#cxph', f).onclick = () => { const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' }); i.onchange = async () => { if (i.files[0]) { photo = await resizePhoto(i.files[0], 900); $('#cxphn', f).textContent = '✓'; } }; i.click(); }; } });
  });
}
