// شاشات المدرس: يومي، جدولي، حسابي، وتسجيل الحضور
const DEV = (() => { let d = localStorage.getItem('dev'); if (!d) localStorage.setItem('dev', d = crypto.randomUUID?.() || String(Math.random()).slice(2)); return d; })();
const toM = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
// اللي المدرس الغايب كتبه للبديل
const hand = (c) => c.handover && h`<div class="thr"><b>${c.handover.name} كاتب لك:</b><p translate="no">${c.handover.body}</p>${c.handover.link && h`<a target="_blank" rel="noopener noreferrer" href="${c.handover.link}">افتح الملف</a>`}</div>`;
const lesson = (x) => h`<div class="les-row ${x.extra ? 'extra' : x.base ? (x.base.away ? 'gone' : 'base') : 'e'}"><div class="t"><b>${x.n}</b><small>${x.start}</small></div><div class="f1">${x.extra ? h`<b>${[x.extra.class, x.extra.subject || x.extra.title].filter(Boolean).join(' · ')}</b><small class="sub">${x.extra.kind === 'merge' ? h`فصل اتضم ليك` : x.extra.absent ? h`بدل ${x.extra.absent}` : 'حصة إضافية'}</small>${x.base && h`<small class="sub">مع ${x.base.class}</small>`}${hand(x.extra)}` : x.base ? h`<b>${x.base.class} · ${x.base.subject}</b><small class="sub">${x.base.away ? (x.base.by ? h`معاها ${x.base.by}` : 'بندور على بديل') : h`${x.start} لـ ${x.end}`}${x.base.swapped ? ' · بالتبديل' : ''}</small>` : h`<span class="mut">فاضية</span>`}</div>${x.extra && extraEnd(x.extra)}</div>`;
const extraEnd = (c) => (c.status === 'done' ? h`<span class="pill ok">${c.rate ? h`+${mny(c.rate)}` : 'اتاخدت'}</span>` : c.status === 'requested' ? h`<span class="pill wait">مستني الموافقة</span>` : c.started ? h`<button class="btn s p" data-act="did" data-id="${c.id}">دخلت الحصة</button>` : h`<button class="btn s" data-act="sorry" data-id="${c.id}">مش هقدر</button>`);

VIEW.my = async () => {
  const [d, o] = await Promise.all([get('/mine'), get('/home')]), a = d.attendance, rest = d.items.filter((x) => (x.base || x.extra) && (d.now == null || d.now < x.e)), past = d.items.filter((x) => x.extra?.status === 'accepted' && d.now >= x.e), q = queued();
  return h`<div class="hi">${ME.photo && face(ME.name, ME.photo)}<div class="f1"><div class="mut">${dmh(d.day)}</div><h1>${ME.name}</h1></div><a class="bell" href="#/notes" aria-label="الإشعارات">${ic('bell')}${ME.unread > 0 && h`<i class="cnt">${ME.unread}</i>`}</a></div>
    ${d.off ? h`<section class="card">${empty('sun', d.off)}</section>` : a?.status === 'present' ? h`<div class="warn g">${ic('circle-check')}<b class="f1">حضورك اتسجل ${tm(a.in_at)}${a.late ? ` · متأخر ${minsN(a.late)}` : ''}</b>${a.out_at ? h`<span>انصراف ${tm(a.out_at)}</span>` : h`<button class="btn s" data-act="checkin" data-mode="out">انصراف</button>`}</div>`
      : d.leave ? h`<div class="warn">${ic('calendar-check')}انت في إجازة ${KIND[d.leave]} النهارده</div>` : h`<section class="card in">${a?.status === 'absent' && h`<p class="bad b">متسجل غايب. لو وصلت سجّل حضورك دلوقتي.</p>`}${q ? h`<p class="b">${ic('wifi-off')} تسجيلك محفوظ على الموبايل، وهيتبعت أول ما النت يرجع.</p>` : ''}<button class="btn p big" data-act="checkin" data-mode="in">${ic('scan-line')}سجّل حضورك</button><small class="mut">امسح الكود اللي على باب المدرسة${d.expected != null ? h` · ميعادك ${hm(d.expected)}` : ''}</small></section>`}
    ${d.offers.map((c) => h`<section class="card offer"><div class="row b" style="color:var(--gl)">${ic('bell-ring')}حصة إضافية ليك<span class="f1"></span><small>فاضل ${minsN(mins(c.expires_at))}</small></div><h2>${what(c)}</h2><p class="mut">${c.day === ME.today ? 'النهارده' : dm(c.day)} · الحصة ${c.period} · من ${c.start} لـ ${c.end}</p>${hand(c)}${c.rate > 0 && h`<div class="cod"><span>هتتضاف لحسابك</span><b>${mny(c.rate)}</b></div>`}<div class="row"><button class="btn p big" data-act="yes" data-id="${c.id}">موافق</button><button class="btn big no-b" data-act="no" data-id="${c.id}">مش هقدر</button></div></section>`)}
    ${[...past.map((x) => x.extra), ...d.loose.filter((c) => c.status === 'accepted')].map((c) => h`<section class="card"><b>دخلت ${what(c)}؟</b><p class="mut sm">أكد عشان تتحسب في مستحقاتك.</p><button class="btn p big" data-act="did" data-id="${c.id}">أيوه، دخلت الحصة</button></section>`)}
    ${(o.myduty || []).map((x) => h`<section class="card duty-c"><span class="ib b">${ic('shield-check')}</span><div class="f1"><b>إشراف ${x.name}</b><small class="sub num">${x.start} - ${x.end}</small></div>${x.done ? h`<span class="pill ok">أكدت</span>` : x.open ? h`<button class="btn s p" data-act="dutyok" data-id="${x.id}">أنا في مكاني</button>` : h`<span class="pill off">${d.now > toM(x.end) ? 'عدّى' : 'لسه'}</span>`}</section>`)}
    ${!d.off && h`<h2>${rest.length ? 'باقي يومك' : d.items.some((x) => x.base || x.extra) ? 'خلصت حصصك النهارده' : 'مفيش حصص عليك النهارده'}</h2><div class="stack s8">${rest.map(lesson)}</div>`}
    ${waitStrip(o)}
    <a class="card go" href="#/me">${ic('wallet')}<span class="f1">إضافي ${mName(ME.today.slice(0, 7))}</span><b>${lessons(d.month.count)} · ${mny(d.month.total)}</b></a><div class="grid g2 top0">${homeCards(o)}</div>`;
};
ACT.yes = async ({ id }) => { await post(`/covers/${id}/answer`, { ok: 1 }); toast('تمام، الحصة بقت ليك'); refresh(); };
ACT.no = ({ id }) => ask({ title: 'مش هتقدر تاخدها؟', ok: 'ابعت الاعتذار', fields: [{ k: 'reason', l: 'السبب', opts: { busy: 'مشغول', tired: 'تعبان', leaving: 'ماشي بدري', other: 'سبب تاني' }, w: 1 }], send: (v) => post(`/covers/${id}/answer`, { ...v, ok: 0 }), done: () => { toast('الحصة راحت لمدرس تاني'); refresh(); } });
ACT.sorry = ({ id }) => ask({ title: 'الاعتذار عن الحصة', ok: 'اعتذر', danger: 1, fields: [{ k: 'reason', l: 'السبب', w: 1 }], send: (v) => post(`/covers/${id}/withdraw`, v), done: () => { toast('اعتذارك وصل'); refresh(); } });
ACT.did = async ({ id }) => { await post(`/covers/${id}/done`); toast('اتحسبت في مستحقاتك'); refresh(); };

// ---------- تسجيل الحضور، ولو النت فاصل يتحفظ ويتبعت لوحده ----------
const queued = () => { try { const q = JSON.parse(localStorage.getItem('checkin')); return q && Date.now() - q.real < 12 * 3600e3 && q.u === ME.id ? q : null; } catch { return null; } };
async function checkin(code, mode) {
  const p = ME.school.gps ? await where() : {}, body = { code, mode, device: DEV, ...p };
  try { const r = await post('/checkin', body); localStorage.removeItem('checkin'); return r.out ? 'انصرافك اتسجل' : r.late ? `حضورك اتسجل، متأخر ${minsN(r.late)}` : 'حضورك اتسجل'; }
  catch (e) { if (!e.offline) throw e; localStorage.setItem('checkin', JSON.stringify({ ...body, at: Date.now() + SKEW, real: Date.now(), u: ME.id })); return 'مفيش نت. التسجيل محفوظ وهيتبعت لوحده'; }
}
async function flushQueue() { const q = ME && queued(); if (!q) return; try { await post('/checkin', q); localStorage.removeItem('checkin'); toast('حضورك اتبعت'); refresh(); } catch (e) { if (!e.offline) { localStorage.removeItem('checkin'); toast(e.message); } } }
addEventListener('online', flushQueue);
let CAM = null;
const stopCam = () => { CAM?.getTracks().forEach((t) => t.stop()); CAM = null; };
ACT.checkin = ({ mode }) => {
  const d = ask({ title: mode === 'out' ? 'تسجيل الانصراف' : 'تسجيل الحضور', ok: 'سجّل', intro: h`<video playsinline muted hidden></video><button type="button" class="btn big cam">${ic('scan-line')}امسح الكود بالكاميرا</button>`, fields: [{ k: 'code', l: 'أو اكتب الـ 6 أرقام اللي على الشاشة', type: 'num', w: 1, req: 1 }],
    setup: (f) => { const i = f.elements.code; i.maxLength = 7; i.classList.add('six'); i.dir = 'ltr'; $('.cam', f).addEventListener('click', () => scan(f)); }, send: (v) => checkin(v.code, mode), done: (m) => { toast(m); refresh(); } });
  d.addEventListener('close', stopCam);
};
async function scan(f) {
  try {
    if (!window.jsQR) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/vendor/jsqr.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
    CAM = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
  } catch { return toast('الكاميرا مش متاحة، اكتب الأرقام'); }
  const v = $('video', f), c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); v.hidden = false; $('.cam', f).hidden = true; v.srcObject = CAM; await v.play();
  const loop = () => { if (!CAM || !f.isConnected) return; if (v.videoWidth) { c.width = 480; c.height = 480 * v.videoHeight / v.videoWidth; x.drawImage(v, 0, 0, c.width, c.height); const m = /#\/in\/(\d{6})$/.exec(jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data || ''); if (m) { stopCam(); f.elements.code.value = m[1]; f.requestSubmit(); return; } } setTimeout(loop, 160); }; loop();
}
// لينك الكود من كاميرا الموبايل مباشرة
VIEW.in = async (seg) => { let m, ok = true; try { m = await checkin(seg[0], 'in'); } catch (e) { m = e.message; ok = false; } return h`<section class="card center"><span class="okc ${ok ? '' : 'no'}">${ic(ok ? 'circle-check' : 'circle-alert')}</span><h1>${m}</h1><a class="btn p big" href="#/">افتح يومي</a></section>`; };

VIEW.schedule = async (_s, qs) => {
  const day = qs.get('day') || ME.today, d = await get(`/mine?day=${day}`), w = plus(ME.today, -new Date(ME.today + 'T12:00:00Z').getUTCDay()), base = Math.floor((Date.parse(day) - Date.parse(w)) / 6048e5), start = plus(w, base * 7);
  return h`<div class="hi"><h1 class="f1">جدولي</h1><a class="btn ic s" href="#/schedule?day=${plus(day, -7)}" aria-label="الأسبوع اللي قبله">${ic('chevron-right')}</a><a class="btn ic s" href="#/schedule?day=${plus(day, 7)}" aria-label="الأسبوع اللي بعده">${ic('chevron-left')}</a></div>
    <div class="days">${[0, 1, 2, 3, 4, 5, 6].map((i) => { const x = plus(start, i); return h`<a href="#/schedule?day=${x}" class="${x === day ? 'on' : ''}">${new Date(x + 'T12:00:00Z').toLocaleDateString(loc(), { weekday: 'short', timeZone: 'UTC' })}<b>${Number(x.slice(8))}</b></a>`; })}</div>
    ${d.off ? h`<section class="card">${empty('sun', d.off)}</section>` : h`<div class="stack s8">${d.items.map(lesson)}${d.loose.map((c) => h`<div class="les-row extra"><div class="t">${ic('plus')}</div><div class="f1"><b>${what(c)}</b><small class="sub">بعد اليوم الدراسي</small></div>${extraEnd(c)}</div>`)}</div>`}
    <div class="tiles">${['swaps', 'wishes'].filter(sees).map(tile)}</div><button class="btn big" data-act="leave">${ic('calendar-x')}طلب إجازة أو إذن</button>`;
};
ACT.leave = () => ask({ title: 'طلب إجازة أو إذن', ok: 'ابعت الطلب', fields: leaveFields, setup: leaveSetup, send: (v) => post('/leaves', v), done: () => { toast('الطلب اتبعت للإدارة'); refresh(); } });

VIEW.me = async (_s, qs) => {
  const teach = ME.teaches || ME.role === 'supervisor', [p, l, v, pr] = teach ? await Promise.all([get(`/payroll/me?month=${qs.get('month') || ''}`), get('/leaves'), get('/visits'), get('/preps')]) : [null, await get('/leaves'), { list: [] }, { list: [], subjects: [] }];
  PREPS = pr.list; const mine = pr.list.filter((x) => x.teacher_id === ME.id), vis = v.list.filter((x) => x.teacher_id === ME.id);
  return h`<div class="hi">${face(ME.name, ME.photo)}<div class="f1"><h1>${ME.name}</h1><div class="mut">${ROLE[ME.role]} · ${ME.school.name}</div></div><a class="btn s" href="#/profile/${ME.id}">${ic('user')}ملفي</a></div>
    ${teach && h`<section class="card"><header><h2>مستحقاتي</h2>${monthPick(p.month)}</header><div class="cod"><span>${lessons(p.count)}${p.closed ? ' · الشهر اتقفل' : ''}</span><b>${mny(p.total)}</b></div>
      ${p.lines.map((x) => h`<div class="line"><div class="f1"><b>${[x.class, x.subject || x.title].filter(Boolean).join(' · ')}</b><small class="sub">${dm(x.day)}${x.period ? h` · الحصة ${x.period}` : ''}${x.note ? h` · ${x.note}` : ''}</small>${x.dispute && h`<small class="sub">اعتراضك: ${x.dispute}${x.dispute_answer ? h` · الرد: ${x.dispute_answer}` : ' · مستني الرد'}</small>`}</div><b>${mny(x.amount)}</b>${!x.dispute && h`<button class="btn s" data-act="dispute" data-id="${x.id}">اعترض</button>`}</div>`)}${p.adjustments.map((x) => h`<div class="line"><div class="f1"><b>تسوية</b><small class="sub">${x.note}</small></div><b>${mny(x.amount)}</b></div>`)}
      <button class="btn big mt" data-act="logextra">${ic('plus')}أخدت حصة إضافية ومش متسجلة</button></section>`}
    <section class="card"><header><h2>إجازاتي</h2><span class="mut">باقي ${l.left} من ${l.total} يوم</span></header>${l.list.slice(0, 6).map((x) => h`<div class="line"><div class="f1"><b>${KIND[x.kind]}</b><small class="sub">${leaveText(x)}${x.answer ? h` · ${x.answer}` : ''}</small></div><span class="pill ${LST[x.status][1]}">${LST[x.status][0]}</span>${['pending', 'approved'].includes(x.status) && x.to_day >= ME.today && h`<button class="btn s d" data-act="leavex" data-id="${x.id}">الغي</button>`}</div>`)}<button class="btn big mt" data-act="leave">${ic('calendar-x')}طلب جديد</button></section>
    ${pr.subjects.length > 0 && h`<section class="card"><header><h2>تحضير الدروس</h2><button class="btn s p" data-act="newprep">${ic('plus')}تحضير</button></header>${mine.length ? mine.slice(0, 8).map(prepCard) : h`<p class="mut">لسه ما بعتش تحضير.</p>`}</section>`}
    ${vis.length > 0 && h`<section class="card"><header><h2>الزيارات الصفية</h2></header>${vis.slice(0, 5).map(visitCard)}</section>`}
    <section class="card"><header><h2>الشكل على جهازك</h2></header><div class="row2"><span class="mut">حجم الكلام</span><div class="seg">${[[1, 'عادي'], [1.12, 'كبير'], [1.25, 'أكبر']].map(([k, l]) => h`<a href="#" data-act="mylook" data-size="${k}" class="${ME.mine.size === k ? 'on' : ''}">${l}</a>`)}</div></div><div class="row2 mt"><span class="mut">الوضع الليلي</span><div class="seg">${[['off', 'فاتح'], ['on', 'غامق'], ['auto', 'زي الجهاز']].map(([k, l]) => h`<a href="#" data-act="mylook" data-dark="${k}" class="${ME.mine.dark === k ? 'on' : ''}">${l}</a>`)}</div></div><button class="btn s mt" data-act="arrange">${ic('layout-grid')}رتّب صفحتك</button></section>
    <section class="card"><header><h2>الحساب</h2></header><div class="row wrap"><button class="btn" data-act="push">${ic('bell')}شغّل الإشعارات</button><button class="btn" data-act="lang">${ic('languages')}<span>${raw(LANG === 'ar' ? 'English' : 'العربية')}</span></button>${!ME.demo && h`<button class="btn" data-act="pass">${ic('lock')}كلمة السر</button>`}<button class="btn d" data-act="logout">${ic('log-out')}خروج</button></div></section>`;
};
ACT.mylook = async ({ size, dark }) => { await myPrefs(size ? { size: Number(size) } : { dark }); applyLook(ME.look, ME.mine); refresh(); };
ACT.dispute = ({ id }) => ask({ title: 'اعتراض على الحصة', ok: 'ابعت', fields: [{ k: 'text', l: 'إيه المشكلة؟', type: 'area', req: 1, w: 1 }], send: (v) => post(`/covers/${id}/dispute`, v) });
// أنواع الحصص الإضافية اللي المدرسة حددتها، وكل نوع ممكن يكون له سعره
const extraType = () => [ME.look.extra_types.length > 0 && { k: 'type', l: 'نوع الحصة', opts: ME.look.extra_types.map((t) => [t.k, t.rate == null ? t.name : `${t.name} · ${nf(t.rate / 100, 2)} ${ME.currency}`]), blank: 'نوع تاني' }, { k: 'title', l: ME.look.extra_types.length ? 'اسم النوع' : 'نوع الحصة', ph: 'تقوية، نشاط، مراجعة', req: 1 }].filter(Boolean);
const extraSetup = (f) => { const s = f.elements.type; if (!s) return; const u = () => { $('[data-f=title]', f).hidden = !!s.value; }; s.selectedIndex = 1; s.addEventListener('change', u); u(); };
ACT.logextra = () => ask({ title: 'حصة إضافية أخدتها', ok: 'ابعت للموافقة', fields: [...extraType(), { k: 'day', l: 'اليوم', type: 'date', v: ME.today, req: 1, hint: 'خلال آخر أسبوع' }, { k: 'period', l: 'الحصة', type: 'num', hint: 'سيبها فاضية لو بعد اليوم الدراسي' }], setup: extraSetup, send: (v) => post('/extras', v), done: () => { toast('اتبعتت للموافقة'); refresh(); } });
ACT.newprep = async ({ id }) => { const old = PREPS.find((x) => x.id === Number(id)), s = (await get('/preps')).subjects; ask({ title: old ? 'تعديل التحضير' : 'تحضير جديد', ok: 'ابعت للمشرف', fields: [{ k: 'subject_id', l: 'المادة', opts: s.map((x) => [x.id, x.name]), v: old?.subject_id }, { k: 'grade', l: 'الصف', v: old?.grade, req: 1 }, { k: 'title', l: 'عنوان الدرس', v: old?.title, req: 1, w: 1 }, { k: 'body', l: 'التحضير', type: 'area', v: old?.body, w: 1 }, { k: 'link', l: 'أو رابط ملف', v: old?.link, ph: 'https://', w: 1 }], send: (v) => post('/preps', { ...v, id: old?.id, week: old?.week }), done: () => { closeAll(); toast('اتبعت للمشرف'); refresh(); } }); };
ACT.pass = () => ask({ title: 'تغيير كلمة السر', fields: [{ k: 'old', l: 'الحالية', type: 'password', req: 1, w: 1 }, { k: 'password', l: 'الجديدة', type: 'password', req: 1, w: 1, hint: '8 حروف أو أرقام على الأقل' }], send: (v) => post('/password', v) });
ACT.logout = async () => { await post('/logout'); ME = null; location.hash = ''; login(); };
ACT.lang = () => { setLang(LANG === 'ar' ? 'en' : 'ar'); if (ME) { shell(); route(); } else login(); };
ACT.push = async () => {
  if (!('PushManager' in window)) return toast('على iPhone ضيف جرس للشاشة الرئيسية الأول، وبعدها شغّل الإشعارات');
  if (await Notification.requestPermission() !== 'granted') return toast('الإشعارات مقفولة من إعدادات المتصفح');
  const r = await navigator.serviceWorker.ready, k = Uint8Array.from(atob(ME.vapid.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  let s; try { s = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k }); } catch { return toast('الجهاز ده مش بيدعم الإشعارات'); }
  await post('/push', { sub: s.toJSON() }); toast('الإشعارات اشتغلت');
};
VIEW.notes = async () => { const d = await get('/notes'); post('/notes/read').then(() => { ME.unread = 0; document.querySelectorAll('.bell .cnt').forEach((x) => x.remove()); }); return h`<div class="hi"><h1 class="f1">الإشعارات</h1></div><section class="card">${d.list.length ? d.list.map((n) => h`<a class="line lnk ${n.read_at ? '' : 'new'}" href="${n.link || '#/'}"><div class="f1"><b>${n.title}</b>${n.body && h`<small class="sub">${n.body}</small>`}<small class="sub">${dt(n.at)}</small></div></a>`) : empty('bell', 'مفيش إشعارات')}</section>`; };
