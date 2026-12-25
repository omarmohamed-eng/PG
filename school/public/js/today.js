// شاشة "النهارده": اللي محتاج قرار أول حاجة
const VIEW = {};
const heroImg = () => (ME.look.hero ? `/api/files/${ME.look.hero}` : '/img/school.jpg');
const FAIL = { declined: 'اعتذر', expired: 'ما ردش', withdrawn: 'اعتذر بعد الموافقة', away: 'غاب', moved: 'اتنقل', offered: 'مستني الرد', accepted: 'وافق' };
const mins = (iso) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now() - SKEW) / 60000));
const plural = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`);
const lessons = (n) => (n ? plural(n, 'حصة واحدة', 'حصتين', 'حصص', 'حصة') : 'مفيش حصص');
const daysN = (n) => plural(n, 'يوم واحد', 'يومين', 'أيام', 'يوم'), minsN = (n) => plural(n, 'دقيقة واحدة', 'دقيقتين', 'دقايق', 'دقيقة'), timesN = (n) => plural(n, 'مرة واحدة', 'مرتين', 'مرات', 'مرة'), teachersN = (n) => plural(n, 'مدرس واحد', 'مدرسين اتنين', 'مدرسين', 'مدرس');
const what = (c) => [c.class, c.subject || c.title].filter(Boolean).join(' · ');

VIEW.today = async () => {
  const [d, o] = await Promise.all([get('/today'), get('/home')]);
  if (d.setup) return startSteps();
  const n = d.open.length, send = d.open.filter((c) => c.status === 'open' && c.best && !c.started).length, st = d.state, here = st.present + st.late;
  const when = d.current ? (d.now < d.current.s ? `الحصة ${d.current.n} تبدأ بعد ${minsN(d.current.s - d.now)}` : `الحصة ${d.current.n} شغالة لحد ${d.current.end}`) : 'اليوم الدراسي خلص';
  const title = d.off ? d.off : n ? (n === 1 ? 'حصة واحدة لسه من غير مدرس' : n === 2 ? 'حصتين لسه من غير مدرس' : `${n} ${n <= 10 ? 'حصص' : 'حصة'} لسه من غير مدرس`) : d.needed ? 'كل حصص الغايبين اتغطت' : 'كل المدرسين في حصصهم';
  const people = h`<section class="card"><header><h2>حضور المدرسين</h2><a href="#/attendance">${here} من ${d.total}</a></header>
        <div class="split">${[['present', 'ok'], ['late', 'wait'], ['missing', 'miss'], ['absent', 'no'], ['leave', 'off']].map(([k, c]) => st[k] > 0 && h`<i class="${c}" style="flex:${st[k]}"></i>`)}</div>
        <ul class="legend">${[['present', 'حضروا في ميعادهم', 'ok'], ['late', 'اتأخروا', 'wait'], ['missing', 'لسه ماوصلوش', 'miss'], ['absent', 'غايبين', 'no'], ['leave', 'إجازة', 'off']].map(([k, l, c]) => (st[k] > 0 || k === 'present') && h`<li><i class="${c}"></i><span>${l}</span><b>${st[k]}</b></li>`)}</ul>
        ${d.missing.slice(0, 4).map((m) => h`<div class="line"><div class="f1"><b>${m.name}</b><small class="sub">لسه ماوصلش · عنده ${lessons(m.periods)}</small></div><a class="btn s ic" href="tel:${m.phone}" aria-label="اتصال">${ic('phone')}</a><button class="btn s" data-act="absent" data-id="${m.id}" data-n="${m.name}">سجله غايب</button></div>`)}
        ${d.absent.length > 0 && h`<p class="mut sm" style="margin-top:12px">الغايبين: ${d.absent.join('، ')}</p>`}</section>`;
  const top = h`<section class="card"><header><h2>الحصص الإضافية في ${mName(d.day.slice(0, 7))}</h2>${d.pay && h`<a href="#/money">${lessons(d.pay.count)} · ${mny(d.pay.total)}</a>`}</header>
        ${d.top.length ? d.top.map((t) => h`<div class="rank">${av(t.name)}<div class="who"><b>${t.name}</b><small class="sub">${t.subject}</small></div><div class="bar"><i style="width:${t.n / d.top[0].n * 100}%"></i></div><b class="num">${lessons(t.n)}</b></div>`) : empty('repeat', 'لسه مفيش حصص إضافية الشهر ده')}</section>`;
  return h`<section class="hero" style="--im:url(${heroImg()})"><div>${dm(d.day)} · ${d.off ? 'مفيش دراسة' : when}</div><h1>${title}</h1><p>${d.needed ? h`${d.covered} من ${lessons(d.needed)} اتغطت النهارده${d.lost ? h`، و${d.lost} عدّوا من غير مدرس` : ''}` : 'مفيش حصص محتاجة بديل'}${ME.look.motto ? h`<span class="motto">${ME.look.motto}</span>` : ''}</p>
      <div class="row wrap"><button class="btn" data-act="voice">${ic('mic')}قول المطلوب بصوتك</button></div></section>
    ${d.broken && h`<div class="warn r">${ic('triangle-alert')}<div class="f1"><b>${teachersN(st.missing)} ما سجلوش حضور.</b> غالبًا شاشة الباب واقفة، مش غياب.</div><button class="btn s" data-act="allhere">سجّل الكل حاضر</button></div>`}
    ${n > 0 && h`<section class="card"><header><h2>محتاجة قرارك دلوقتي</h2>${send > 1 && h`<button class="btn p" data-act="sendall">${ic('send')}وزّع الـ ${send} مرة واحدة</button>`}</header>${d.open.map(openRow)}</section>`}
    ${waitStrip(o)}
    ${d.requested.length > 0 && h`<section class="card"><header><h2>مدرسين سجلوا حصص إضافية</h2></header>${d.requested.map((c) => h`<div class="line"><div class="f1"><b>${c.teacher}</b><small class="sub">${what(c)} · ${dm(c.day)}</small></div><button class="btn s" data-act="approve" data-id="${c.id}" data-ok="">رفض</button><button class="btn s p" data-act="approve" data-id="${c.id}" data-ok="1">موافق</button></div>`)}</section>`}
    ${d.confirm.length > 0 && h`<section class="card"><header><h2>حصص خلصت ومحتاجة تأكيد</h2><span class="mut">من غير تأكيد مش هتتحسب</span></header>${d.confirm.map((c) => h`<div class="line"><div class="f1"><b>${c.teacher}</b><small class="sub">${dm(c.day)}${c.period ? h` · الحصة ${c.period}` : ''} · ${what(c)}</small></div><button class="btn s" data-act="missed" data-id="${c.id}" data-n="${c.teacher}">ما دخلش</button><button class="btn s p" data-act="done" data-id="${c.id}">دخل الحصة</button></div>`)}</section>`}
    ${(d.leaves > 0 || d.preps > 0) && h`<div class="grid g2">${d.leaves > 0 && h`<a class="card go" href="#/leaves">${ic('calendar-x')}<b class="f1">طلبات الإجازة والأذون: ${d.leaves} مستنية ردك</b>${ic('chevron-left')}</a>`}${d.preps > 0 && h`<a class="card go" href="#/follow">${ic('clipboard-check')}<b class="f1">التحضير: ${d.preps} مستني مراجعة</b>${ic('chevron-left')}</a>`}</div>`}
    <div class="grid g2 top0">${homeCards(o, { people, top })}</div><div class="center"><button class="btn s" data-act="arrange">${ic('layout-grid')}رتّب صفحتك</button></div>`;
};
function openRow(c) {
  const tried = c.tried.length > 0 && h`<small class="sub">${c.tried.map((t) => h`${t.name}: ${FAIL[t.state]}`).reduce((a, x) => (a ? h`${a} · ${x}` : x), '')}</small>`;
  const right = c.status === 'offered' ? h`<div class="cand">${av(c.teacher, 'wait')}<div class="f1"><b>${c.teacher}</b><small class="sub">مستنيين رده، فاضل ${minsN(mins(c.expires_at))}</small>${tried}</div></div><div class="do"><a class="btn" target="_blank" rel="noopener" href="${wa(c.phone, `${c.teacher}، ليك حصة إضافية: الحصة ${c.period} · ${what(c)}. افتح جرس ووافق أو اعتذر.`)}">${ic('message-circle')}واتساب</a><button class="btn" data-act="pick" data-id="${c.id}">غيّر</button></div>`
    : c.best ? h`<div class="cand">${av(c.best.name)}<div class="f1"><b>${c.best.name}</b><small class="sub">${c.best.why.join('، ')}</small>${tried}</div></div><div class="do"><button class="btn" data-act="pick" data-id="${c.id}">غيّر</button><button class="btn o" data-act="offer" data-id="${c.id}" data-u="${c.best.id}">ابعت الحصة</button></div>`
      : h`<div class="cand">${av('؟', 'no')}<div class="f1"><b>مفيش بديل فاضي</b><small class="sub">ضم الفصل مع مدرس تاني أو كلّم حد بنفسك</small>${tried}</div></div><div class="do"><button class="btn o" data-act="pick" data-id="${c.id}">شوف الحلول</button></div>`;
  return h`<div class="need"><div class="les"><b>الحصة ${c.period} · ${what(c)}</b><small class="sub">بدل ${c.absent}${c.started ? ' · بدأت' : ''}</small></div>${right}</div>`;
}
ACT.offer = async ({ id, u }) => { const r = await post(`/covers/${id}/offer`, { user_id: u }); toast(`اتبعت لـ ${r.name}`); refresh(); };
ACT.sendall = async () => { const r = await post('/covers/offer-all'); toast(r.none ? `اتبعت ${r.sent}، و${r.none} مفيش ليها بديل` : `اتبعت ${lessons(r.sent)}`); refresh(); };
ACT.done = async ({ id }) => { await post(`/covers/${id}/done`); toast('اتأكدت واتحسبت'); refresh(); };
ACT.missed = ({ id, n }) => confirmBox('المدرس ما دخلش الحصة؟', `${n} مش هيتحسب له الحصة دي، وهياخد إشعار.`, () => post(`/covers/${id}/missed`), 'ما دخلش', true);
ACT.approve = async ({ id, ok }) => { await post(`/covers/${id}/approve`, { ok: !!ok }); toast(ok ? 'اتوافق عليها' : 'اترفضت'); refresh(); };
ACT.absent = ({ id, n }) => confirmBox('تسجيل غياب', `${n} هيتسجل غايب النهارده، وحصصه هتدور على بديل.`, () => post('/attendance', { id, status: 'absent' }), 'سجله غايب');
ACT.allhere = async () => { const d = await get('/attendance'), ids = d.list.filter((x) => x.status === 'missing').map((x) => x.id); confirmBox('تسجيل الكل حاضر', `${teachersN(ids.length)} هيتسجلوا حاضرين في ميعادهم. لو حد غايب فعلاً غيّره بعدها.`, () => post('/attendance', { ids, status: 'present', ontime: 1, note: 'شاشة الباب كانت واقفة' })); };

// اختيار البديل: القايمة مرتبة ومكتوب جنب كل واحد السبب
ACT.pick = async ({ id }) => {
  const r = await get(`/covers/${id}/candidates`), c = r.cover;
  const row = (x, act, sub) => h`<div class="line">${av(x.name)}<div class="f1"><b>${x.name}</b><small class="sub">${sub}</small></div>${act}</div>`;
  const d = modal(`الحصة ${c.period} · ${what(c)}`, h`<p class="mut">${dm(c.day)} · بدل ${c.absent}</p>
    ${c.status === 'accepted' ? h`<div class="line">${av(c.teacher)}<div class="f1"><b>${c.teacher}</b><small class="sub">وافق على الحصة</small></div><button class="btn s d" data-act="uncover" data-id="${c.id}">الغي</button></div>`
    : h`<h3 class="mt">مدرسين فاضيين</h3>${r.list.length ? r.list.map((x) => row(x, h`<button class="btn s" data-act="send" data-id="${c.id}" data-u="${x.id}" data-direct="1">سجّله على طول</button><button class="btn s p" data-act="send" data-id="${c.id}" data-u="${x.id}">ابعتله</button>`, x.why.join('، '))) : h`<p class="mut">مفيش مدرس فاضي في الحصة دي ولسه ما وصلش لأقصى عدد.</p>`}
      ${r.merge.length > 0 && h`<details class="more" ${raw(r.list.length ? '' : 'open')}><summary>ضم الفصل مع فصل تاني</summary>${r.merge.slice(0, 12).map((x) => row(x, h`<button class="btn s" data-act="merge" data-id="${c.id}" data-u="${x.id}">ضم</button>`, h`معاه ${x.class} · ${x.subject}`))}</details>`}`}
    ${r.offers.length > 0 && h`<h3 class="mt">اللي حصل قبل كده</h3>${r.offers.map((o) => h`<p class="mut sm">${o.name}: ${FAIL[o.state]}${o.reason ? h` · ${o.reason}` : ''}</p>`)}`}`);
  return d;
};
const closeAll = () => document.querySelectorAll('dialog').forEach((d) => d.close());
ACT.send = async ({ id, u, direct }) => { const r = await post(`/covers/${id}/offer`, { user_id: u, direct: !!direct }); closeAll(); toast(direct ? `اتسجلت لـ ${r.name}` : `اتبعت لـ ${r.name}`); refresh(); };
ACT.merge = async ({ id, u }) => { await post(`/covers/${id}/merge`, { user_id: u }); closeAll(); toast('الفصل اتضم'); refresh(); };
ACT.uncover = async ({ id }) => { await post(`/covers/${id}/cancel`); closeAll(); toast('اتلغت، والحصة محتاجة بديل'); refresh(); };

// ---------- الأمر الصوتي ----------
ACT.voice = () => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  ask({ title: 'قول المطلوب', ok: 'افهم الكلام', fields: [{ k: 'text', l: 'مثلاً: "أحمد سمير غايب النهارده" أو "بلّغ الكل إن فيه اجتماع الساعة 2"', type: 'area', w: 1, req: 1 }],
    intro: SR ? h`<button type="button" class="btn big rec-b">${ic('mic')}<span>اضغط واتكلم</span></button>` : h`<p class="warn">${ic('mic')}المتصفح ده مش بيسمع الصوت، اكتب الجملة.</p>`,
    setup: (f) => { const b = $('.rec-b', f); if (!b) return; let r = null; b.addEventListener('click', () => { if (r) return r.stop(); r = new SR(); r.lang = ME.school.country === 'SA' ? 'ar-SA' : 'ar-EG'; r.interimResults = true; r.onresult = (e) => { f.elements.text.value = [...e.results].map((x) => x[0].transcript).join(' '); }; r.onend = () => { r = null; b.classList.remove('rec'); $('span', b).textContent = tr('اضغط واتكلم'); }; r.onerror = () => toast('ما سمعتش كويس، جرّب تاني أو اكتب'); b.classList.add('rec'); $('span', b).textContent = tr('بسمعك، اضغط لما تخلص'); r.start(); }); },
    send: (v) => post('/voice', v),
    done: (r) => {
      if (r.kind === 'none') return toast('ما فهمتش مين أو إيه المطلوب. اكتب اسم المدرس والحالة.');
      if (r.kind === 'announce') return ACT.announce({ body: r.body });
      const lbl = r.kind === 'absent' ? 'غايب' : 'حاضر', future = r.day !== ME.today;
      ask({ title: 'أكد قبل التنفيذ', ok: 'نفّذ', intro: h`<p>${dm(r.day)} · ${lbl}</p>`, fields: [{ k: 'id', l: 'المدرس', opts: r.people.map((p) => [p.id, p.name]), w: 1 }],
        send: (v) => (future && r.kind === 'absent' ? post('/leaves', { user_id: v.id, kind: 'casual', from_day: r.day, note: 'اتسجلت بالصوت' }) : post('/attendance', { id: v.id, status: r.kind, day: r.day })) });
    } });
};
function startSteps() {
  const s = [['users', 'ضيف المدرسين', 'الصقهم من Excel مرة واحدة', 'staff'], ['calendar-days', 'ضيف جدول الحصص', 'الصقه من Excel، وهنقولك لو فيه تعارض', 'timetable'], ['clock', 'راجع مواعيد الحصص', 'والإجازات الأسبوعية وسعر الحصة الإضافية', 'rules'], ['qr-code', 'افتح شاشة الباب', 'على تابلت أو موبايل قديم عند باب المدرسة', 'gate']];
  return h`<section class="hero" style="--im:url(${heroImg()})"><div>${ME.school.name}</div><h1>أربع خطوات ونبدأ</h1><p>ابدأ بالمدرسين، والباقي هيمشي ورا بعض.</p></section><section class="card">${s.map(([i, t, x, k], n) => h`<a class="line lnk" href="#/setup/${k}"><span class="av">${n + 1}</span><div class="f1"><b>${t}</b><small class="sub">${x}</small></div>${ic(i)}</a>`)}</section>`;
}
