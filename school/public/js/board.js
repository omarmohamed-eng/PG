// لوحة الحصص: كل المدرسين × حصص اليوم
VIEW.board = async (_seg, qs) => {
  const day = qs.get('day') || ME.today, sub = qs.get('subject') || '', d = await get(`/board?day=${day}&subject=${sub}`);
  const url = (o) => `#/board?${new URLSearchParams({ day, subject: sub, ...o })}`;
  if (!sub) d.rows = d.rows.filter((r) => r.cells.some(Boolean)); // المشرف اللي معندوش حصص ما ياخدش سطر
  const open = d.rows.flatMap((r) => r.cells).filter((c) => c?.k === 'open').length;
  const cell = (c) => {
    if (!c) return h`<div class="c e"></div>`;
    const t = { base: c.merge ? `ومعاه ${c.merge}` : c.swapped ? `${c.subject} · تبديل` : c.subject, extra: 'إضافي', covered: `مع ${(c.by || '').split(' ')[0]}`, offered: 'مستني الرد', open: 'محتاجة مدرس' }[c.k];
    const body = h`<b>${c.class || c.subject}</b><span>${t}</span>`;
    return c.cover && !(d.day < ME.today) ? h`<button class="c ${c.k}" data-act="pick" data-id="${c.cover}">${body}</button>` : h`<div class="c ${c.k}">${body}</div>`;
  };
  return h`<div class="top"><div><h1>جدول الحصص</h1><div class="mut">${dm(day)}${d.bell ? h` · ${d.bell}` : ''}${open ? h` · ${open} محتاجة مدرس` : ''}</div></div>
      <div class="row"><a class="btn ic" href="${url({ day: plus(day, -1) })}" aria-label="اليوم اللي قبله">${ic('chevron-right')}</a><input type="date" value="${day}" data-chg="bday" aria-label="اليوم" style="width:160px"><a class="btn ic" href="${url({ day: plus(day, 1) })}" aria-label="اليوم اللي بعده">${ic('chevron-left')}</a></div>
      <select data-chg="bsub" aria-label="المادة" style="width:170px">${opts(d.subjects.map((s) => [s.id, s.name]), sub, 'كل المواد')}</select>
      ${open > 0 && day >= ME.today && h`<button class="btn p" data-act="sendday" data-day="${day}">${ic('wand-sparkles')}غطّي الحصص الفاضية</button>`}</div>
    ${d.off ? h`<section class="card">${empty('sun', d.off)}</section>` : h`<section class="card bd"><div class="gr" style="--n:${d.periods.length}"><span></span>${d.periods.map((p) => h`<div class="ph ${d.now != null && d.now >= p.s && d.now < p.e ? 'on' : ''}"><b>${p.n}</b><small>${p.start}</small></div>`)}
        ${d.rows.map((r) => h`<div class="nm">${av(r.name, r.away ? 'no' : '')}<div><b>${r.name}</b><small class="${r.away ? 'bad' : 'mut'}">${r.away === 'absent' ? 'غايب · ' : r.away ? 'إجازة · ' : ''}${r.subject || 'مشرف'}</small></div></div>${r.cells.map(cell)}`)}</div>
      ${d.rows.length === 0 && empty('users', 'مفيش مدرسين في المادة دي')}
      <div class="keys"><span><i class="base"></i>حصة أساسية</span><span><i class="extra"></i>حصة إضافية</span><span><i class="covered"></i>غايب والحصة اتغطت</span><span><i class="offered"></i>مستني الرد</span><span><i class="open"></i>محتاجة مدرس</span></div></section>`}`;
};
CHG.bday = (el) => { if (el.value) go({ day: el.value }); };
CHG.bsub = (el) => go({ subject: el.value });
CHG.month = (el) => { if (el.value) go({ month: el.value }); };
CHG.day = (el) => { if (el.value) go({ day: el.value }); };
ACT.sendday = async ({ day }) => { const r = await post('/covers/offer-all', { day }); toast(r.none ? `اتبعت ${r.sent}، و${r.none} مفيش ليها بديل` : `اتبعت ${lessons(r.sent)}`); refresh(); };

// ---------- الحصص الإضافية: السجل والعدالة ----------
const CST = { open: ['محتاجة مدرس', 'no'], offered: ['مستني الرد', 'wait'], accepted: ['وافق', 'src'], requested: ['طلب مدرس', 'wait'], done: ['اتاخدت', 'ok'], missed: ['ما دخلش', 'no'] };
const monthPick = (m) => h`<input type="month" value="${m}" data-chg="month" aria-label="الشهر" style="width:180px">`;
VIEW.extras = async (_s, qs) => {
  const d = await get(`/covers?month=${qs.get('month') || ''}`), max = Math.max(1, ...d.fair.map((x) => x.n)), avg = d.fair.reduce((n, x) => n + x.n, 0) / (d.fair.length || 1);
  return h`<div class="top"><div><h1>الحصص الإضافية</h1><div class="mut">${mName(d.month)} · ${lessons(d.rows.filter((r) => r.status === 'done').length)} اتاخدت</div></div>${monthPick(d.month)}<button class="btn p" data-act="newextra">${ic('plus')}حصة إضافية</button></div>
    <div class="grid main2"><section class="card"><header><h2>السجل</h2></header>${d.rows.length ? h`<div class="tbl"><table class="r"><thead><tr><th>المدرس</th><th>الحصة</th><th>بدل</th><th>الحالة</th></tr></thead><tbody>${d.rows.map((c) => h`<tr><td><b>${c.teacher || 'من غير مدرس'}</b><small>${dm(c.day)}</small></td><td>${what(c)}<small>${c.kind === 'merge' ? 'ضم فصل' : c.period ? h`الحصة ${c.period}` : 'بعد اليوم الدراسي'}</small></td><td class="mut">${c.absent || 'من غير غياب'}</td><td><span class="pill ${CST[c.status][1]}">${CST[c.status][0]}</span></td></tr>`)}</tbody></table></div>` : empty('repeat', 'مفيش حصص إضافية الشهر ده')}</section>
      <section class="card"><header><h2>التوزيع على المدرسين</h2></header><p class="mut sm">المتوسط ${nf(avg, 1)} حصة للمدرس. السيستم بيرشح الأقل الأول.</p>${d.fair.map((x) => h`<div class="fair"><span class="f1">${x.name}${x.can_extra ? '' : h` <small class="mut">معفي</small>`}${x.declined > 0 && h` <small class="mut">اعتذر ${x.declined}</small>`}</span><div class="bar ${x.n > avg * 2 && x.n > 3 ? 'hot' : ''}"><i style="width:${x.n / max * 100}%"></i></div><b class="num">${x.n}</b></div>`)}</section></div>`;
};
ACT.newextra = async () => {
  const s = await get('/staff');
  ask({ title: 'حصة إضافية من غير غياب', ok: 'سجّل', fields: [{ k: 'user_id', l: 'المدرس', opts: s.list.filter((x) => x.active && ['teacher', 'supervisor'].includes(x.role)).map((x) => [x.id, x.name]), blank: 'اختار', req: 1 }, ...extraType(), { k: 'day', l: 'اليوم', type: 'date', v: ME.today, req: 1 }, { k: 'period', l: 'الحصة', opts: Array.from({ length: 12 }, (_, i) => [i + 1, `الحصة ${i + 1}`]), blank: 'بعد اليوم الدراسي' }, { k: 'class_id', l: 'الفصل', opts: s.classes.map((c) => [c.id, c.name]), blank: 'من غير فصل' }, { k: 'until', l: 'تتكرر كل أسبوع لحد', type: 'date', hint: 'سيبها فاضية لو مرة واحدة' }],
    setup: extraSetup, send: (v) => post('/extras', v), done: (r) => { toast(r.skipped.length ? `اتسجلت ${r.n}، و${r.skipped.length} اتسابوا عشان إجازة أو تعارض` : `اتسجلت ${lessons(r.n)}`); refresh(); } });
};
