/* The owner's routine: the morning brief on the dashboard, getting a new clinic ready, and closing the month. */
const SETUP_TEXT = {
  profile: ['بيانات العيادة الرسمية', 'الرقم الضريبي والسجل التجاري وترخيص الوزارة والعنوان الوطني. بتظهر في الفواتير ومطلوبة للربط مع فاتورة.', 'cog'],
  hours: ['ساعات العمل ومدة الموعد', 'عشان صفحة الحجز تعرض المواعيد الصح، والتقارير تحسب انشغال الأطباء.', 'clock'],
  team: ['الأطباء والموظفين', 'كل واحد بحسابه وصلاحياته: الطبيب يشوف ملفاته، والاستقبال ما يشوفش الأرباح.', 'users'],
  services: ['الخدمات والأسعار', 'الأسعار الموجودة للتجربة بس، عدّلها لأسعار عيادتك.', 'list'],
  doctors: ['رقم ترخيص وختم كل طبيب', 'بيظهروا في الروشتة والإجازة المرضية والتقارير الطبية.', 'shield'],
  insurers: ['شركات التأمين', 'أضف الشركات ونسبة التغطية. لو العيادة نقدي بس، علّم الخطوة إنها خلصت.', 'heart'],
  print: ['شعار العيادة وشكل المطبوعات', 'الشعار واللون والتذييل اللي بيظهروا في الفواتير والروشتات.', 'print'],
  fatoora: ['الربط مع فاتورة (المرحلة الثانية)', 'إلزامي على العيادات. محتاج رمز OTP من بوابة فاتورة بتاعة الهيئة.', 'inv'],
  booking: ['رابط الحجز الإلكتروني', 'فعّله وشاركه في انستقرام وخرائط قوقل، والمرضى يحجزوا لوحدهم.', 'link'],
  patients: ['انقل بيانات المرضى', 'من ملف Excel أو من البرنامج القديم، بدل ما تكتبهم من الأول.', 'download'],
};
const CLOSE_TEXT = {
  appts: ['كل مواعيد الشهر اتقفلت', (c) => `${c.n} موعد لسه مفتوح (محجوز أو وصل ولم يُقفل)`],
  zatca: ['كل الفواتير اتبلغت لفاتورة', (c) => (c.info ? 'العيادة لسه مش مربوطة بفاتورة' : `${c.n} فاتورة لسه ما اتبلغتش أو مرفوضة`)],
  claims: ['مطالبات التأمين اتبعتت', (c) => `${c.n} فاتورة عليها حصة تأمين وما اتبعتتش`],
  unpaid: ['مبالغ لسه على المرضى', (c) => `${c.n} فاتورة بمبلغ ${fmtNum(c.v, 0)} ر.س، تابعها من تقرير المتأخرات`],
  rent: ['الإيجار متسجل في المصروفات', () => 'ما فيش مصروف إيجار في الشهر ده'],
  payroll: ['الرواتب اتعتمدت', () => 'رواتب الشهر لسه ما اتعتمدتش من الفريق والرواتب'],
};

/* ---------- dashboard: morning brief and setup progress ---------- */
const dashboardBase = routes.dashboard;
routes.dashboard = async (view) => {
  await dashboardBase(view);
  if (!can('admin', 'accountant')) return;
  const [b, s] = await Promise.all([api('/owner/brief').catch(() => null), can('admin') ? api('/owner/setup').catch(() => null) : null]);
  if (location.hash && !/^#\/(dashboard)?$/.test(location.hash)) return; // the person moved on while this loaded
  const head = $('.head', view);
  if (!head) return;
  head.insertAdjacentHTML('afterend', `${s && s.done < s.total ? setupCard(s) : ''}${b ? briefCard(b) : ''}`);
};

function briefLines(b) {
  const L = [];
  L.push(['cal', `<b class="num">${b.appts}</b> موعد النهارده${b.unconfirmed ? `، منهم <b class="num">${b.unconfirmed}</b> لسه ما أكدوش` : ''}`, b.unconfirmed ? '#/appointments' : null, b.unconfirmed ? 'warn' : '']);
  if (b.expected) L.push(['cash', `الإيراد المتوقع النهارده حوالي <b>${money(b.expected, 0)}</b>`, null, '']);
  if (b.avg) { const d = Math.round(((b.yesterday - b.avg) / b.avg) * 100); L.push(['chart', `إيراد امبارح ${money(b.yesterday, 0)}، ${d >= 0 ? 'أعلى' : 'أقل'} من متوسط الشهر بـ <b class="num">${Math.abs(d)}%</b>`, '#/reports/pnl', d >= 0 ? 'good' : '']); }
  if (b.lastMonthSame) { const d = Math.round(((b.monthToDate - b.lastMonthSame) / b.lastMonthSame) * 100); L.push(['wallet', `الشهر لحد النهارده ${money(b.monthToDate, 0)}، ${d >= 0 ? 'زيادة' : 'نقص'} <b class="num">${Math.abs(d)}%</b> عن نفس الفترة الشهر اللي فات`, '#/reports/pnl', d >= 0 ? 'good' : 'warn']); }
  if (b.owed.v) L.push(['users', `${money(b.owed.v, 0)} على المرضى في <b class="num">${b.owed.n}</b> فاتورة`, '#/reports/aging', '']);
  if (b.oldClaims.n) L.push(['shield', `<b class="num">${b.oldClaims.n}</b> مطالبة تأمين عدّت 90 يوم بمبلغ ${money(b.oldClaims.v, 0)}`, '#/reports/aging', 'bad']);
  if (b.vatDue) L.push(['inv', `إقرار الضريبة آخر ميعاده ${fmtShort(b.vatDue.date)}، باقي <b class="num">${b.vatDue.days}</b> يوم`, '#/reports/vat', b.vatDue.days < 10 ? 'bad' : 'warn']);
  if (b.monthOpen) L.push(['check', `شهر ${repMonth(b.monthOpen, true)} لسه ما اتقفلش`, '#/finance/month', 'warn']);
  if (b.zatcaLate) L.push(['alert', `<b class="num">${b.zatcaLate}</b> فاتورة مستنية أو مرفوضة في فاتورة`, '#/settings/einvoice', 'bad']);
  if (b.lowStock) L.push(['box', `<b class="num">${b.lowStock}</b> صنف في المخزون تحت الحد الأدنى`, '#/stock', 'warn']);
  for (const l of b.licenses) L.push(['file', `${esc(l.name)} ينتهي ${fmtShort(l.expires_on)}`, '#/growth', 'bad']);
  if (b.reviews.n) L.push(['star', `تقييم امبارح <b class="num">★ ${b.reviews.avg}</b> من <b class="num">${b.reviews.n}</b> مريض`, '#/reports', '']);
  if (b.birthdays) L.push(['heart', `<b class="num">${b.birthdays}</b> مريض عيد ميلادهم النهارده`, '#/patients', '']);
  return L;
}
function briefText(b) {
  const tmp = document.createElement('div');
  return `موجز ${b.clinic}، ${fmtDate(b.date)}\n` + briefLines(b).map((l) => { tmp.innerHTML = l[1]; return '• ' + tmp.innerText.replace(/\s+/g, ' ').trim(); }).join('\n');
}
function briefCard(b) {
  const lines = briefLines(b);
  const hour = +nowHM().slice(0, 2);
  const hello = hour < 12 ? 'صباح الخير' : hour < 17 ? 'نهارك سعيد' : 'مساء الخير';
  state.briefText = briefText(b);
  return `<div class="card brief mb"><div class="brief-h"><div><h2>${hello}، ${esc(state.me.name.split(' ')[0])}</h2><div class="xs muted">موجز العيادة النهارده في سطور</div></div>
      <div class="row nowrap no-print" style="gap:6px"><a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(state.briefText)}">${ic('wa')}ابعته واتساب</a><button class="btn sm ghost" onclick="copyBrief()">${ic('file')}نسخ</button></div></div>
    <div class="brief-grid">${lines.map(([i, t, link, tone]) => `<${link ? `a href="${link}"` : 'div'} class="brief-line ${tone}"><span class="chip-ic">${ic(i)}</span><span>${t}</span></${link ? 'a' : 'div'}>`).join('')}</div></div>`;
}
window.copyBrief = async () => { try { await navigator.clipboard.writeText(state.briefText || ''); toast('اتنسخ الموجز'); } catch { toast('ما قدرناش ننسخ', true); } };

function setupRing(done, total, size = 64) {
  const r = size / 2 - 6, c = 2 * Math.PI * r, f = done / total;
  return `<svg viewBox="0 0 ${size} ${size}" style="width:${size}px;height:${size}px;flex:none"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--line)" stroke-width="6"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--brand)" stroke-width="6" stroke-linecap="round" stroke-dasharray="${c * f} ${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    <text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle" style="font-size:${size / 4.2}px;font-weight:700;fill:var(--ink)">${done}/${total}</text></svg>`;
}
function setupCard(s) {
  const next = s.steps.find((x) => !x.done);
  return `<a href="#/setup" class="card setup-card mb">${setupRing(s.done, s.total)}<div class="grow"><b>جهّز عيادتك للشغل الحقيقي</b><div class="small muted">باقي <span class="num">${s.total - s.done}</span> خطوات. الخطوة الجاية: ${SETUP_TEXT[next.key][0]}</div></div><span class="btn primary sm">كمّل التجهيز ${ic('left')}</span></a>`;
}

/* ---------- getting a new clinic ready ---------- */
routes.setup = async (view) => {
  if (!can('admin')) { location.hash = '#/dashboard'; return; }
  const s = await api('/owner/setup');
  view.innerHTML = `${pageHead('تجهيز العيادة', 'خطوات بسيطة قبل ما تستقبل أول مريض حقيقي')}
    <div class="card setup-hero mb">${setupRing(s.done, s.total, 92)}<div class="grow"><h2>${s.done === s.total ? 'عيادتك جاهزة تماماً 🎉' : `خلّصت <span class="num">${s.done}</span> من <span class="num">${s.total}</span> خطوات`}</h2>
      <p class="muted" style="margin:4px 0 0">كل خطوة بتاخد دقايق. تقدر ترجع هنا في أي وقت من الرئيسية.</p></div>
      ${s.slug ? `<a class="btn" target="_blank" rel="noopener" href="/book/${esc(s.slug)}">${ic('link')}صفحة الحجز</a>` : ''}</div>
    <div class="card flush"><div class="setup-list">${s.steps.map((st, i) => {
      const [title, why, icon] = SETUP_TEXT[st.key];
      const state_ = st.done ? 'done' : st.partial ? 'partial' : '';
      return `<div class="setup-step ${state_}"><div class="setup-n">${st.done ? ic('check') : `<span class="num">${i + 1}</span>`}</div>
        <div class="grow"><b>${title}</b><div class="small muted">${why}</div>
          ${st.missing?.length && !st.done ? `<div class="xs" style="color:var(--amber);margin-top:4px">ناقص: ${st.missing.map(esc).join('، ')}</div>` : ''}
          ${st.partial && !st.done ? '<div class="xs" style="color:var(--amber);margin-top:4px">مربوطة ببيئة التجربة. الربط الحقيقي محتاج رمز OTP من حساب العيادة في فاتورة.</div>' : ''}</div>
        <div class="row nowrap" style="gap:6px">${st.ack && !st.done ? `<button class="btn sm ghost" onclick="setupAck('${st.key}')">${ic('check')}تمام</button>` : ''}<a class="btn sm ${st.done ? 'ghost' : 'primary'}" href="${st.link}">${st.done ? 'مراجعة' : 'ابدأ'}</a></div></div>`;
    }).join('')}</div></div>`;
};
window.setupAck = async (key) => { try { await api('/owner/setup/' + key, { body: { done: true } }); route(); } catch (e) { fail(e); } };

/* ---------- closing the month (a tab under Finance) ---------- */
window.monthCloseView = async (view, tabsHtml) => {
  const list = await api('/owner/months');
  const m = state.closeMonth || list.months[0].month;
  const d = await api('/owner/months/' + m);
  const closed = d.close && !d.close.reopened_at;
  const p = d.pnl;
  view.innerHTML = `${pageHead('المالية', 'إقفال الشهر: راجع، اقفل، واحتفظ بنسخة', `<select id="cm" style="width:auto">${list.months.map((x) => `<option value="${x.month}" ${x.month === m ? 'selected' : ''}>${repMonth(x.month, true)}${x.close && !x.close.reopened_at ? ' ✓' : ''}</option>`).join('')}</select>`)}${tabsHtml}
    <div class="grid g21">
      <div class="card"><div class="card-h"><h2>قائمة إقفال ${repMonth(m, true)}</h2>${closed ? `<span class="badge b-ok">مقفول ${fmtShort(d.close.closed_at)}</span>` : d.ready ? '<span class="badge b-ok">جاهز للإقفال</span>' : '<span class="badge b-warn">فيه خطوات ناقصة</span>'}</div>
        <div class="close-list">${d.checks.map((c) => { const [t, why] = CLOSE_TEXT[c.key]; const tone = c.ok ? 'ok' : c.warn || c.info ? 'warn' : 'bad';
          return `<div class="close-item ${tone}"><span class="close-ic">${ic(c.ok ? 'check' : 'alert')}</span><div class="grow"><b>${t}</b>${c.ok ? '' : `<div class="small muted">${why(c)}</div>`}</div>${c.ok ? '' : `<a class="btn sm ghost" href="${c.link}">افتح</a>`}</div>`; }).join('')}</div>
        ${closed ? `<div class="rep-note mt">${ic('shield')}<div>الشهر مقفول بواسطة ${esc(d.close.closed_by_name || '')}. ما ينفعش تضيف أو تمسح مصروفات بتاريخه، عشان أرقام الإقرار والأرباح تفضل زي ما هي.</div></div>
          ${can('admin') ? `<div class="row mt" style="gap:8px"><button class="btn" onclick="reopenMonth('${m}')">فتح الشهر لتعديل</button></div>` : ''}`
        : can('admin') ? `<div class="row mt" style="gap:8px"><button class="btn primary" onclick="closeMonth('${m}', ${d.ready ? 0 : 1})">${ic('check')}${d.ready ? `اقفل ${repMonth(m, true)}` : 'اقفل رغم الملاحظات'}</button><span class="xs muted">بعد الإقفال المصروفات بتاريخ الشهر بتتقفل.</span></div>` : ''}
      </div>
      <div class="card"><div class="card-h"><h2>ملخص الشهر</h2></div>
        ${p ? `<div class="close-sum"><div><span>الإيراد بدون الضريبة</span><b>${money(p.revenue, 0)}</b></div><div><span>التكاليف</span><b>${money(p.cost, 0)}</b></div><div><span>صافي الربح</span><b style="color:${p.net >= 0 ? 'var(--green)' : 'var(--red)'}">${money(p.net, 0)}</b></div><div><span>الهامش</span><b>${pct(p.margin)}</b></div><div><span>الضريبة المحصلة</span><b>${money(p.vat, 0)}</b></div><div><span>عدد الفواتير</span><b class="num">${p.invoices}</b></div></div>` : emptyBox('لا توجد بيانات', 'chart')}
        <div class="row mt" style="gap:8px"><a class="btn sm" href="#/reports/pnl">${ic('chart')}الأرباح الشهرية</a><a class="btn sm" href="#/reports/vat">${ic('inv')}إقرار الضريبة</a><button class="btn sm" onclick="monthPack('${m}')">${ic('download')}ملف الشهر للمحاسب</button></div></div>
    </div>`;
  $('#cm').onchange = (e) => { state.closeMonth = e.target.value; route(); };
};
window.closeMonth = async (m, force) => {
  if (force && !confirm('فيه خطوات لسه ما خلصتش. تقفل الشهر برضه؟')) return;
  try { await api(`/owner/months/${m}/close`, { body: { force: !!force } }); toast('تم إقفال الشهر'); route(); } catch (e) { fail(e); }
};
window.reopenMonth = (m) => {
  modal(`<h2>فتح شهر ${repMonth(m, true)}</h2><form id="rf"><div class="field"><label>سبب الفتح (بيتسجل في سجل النشاط)</label><input name="reason" required></div>
    <div class="modal-foot"><button class="btn primary">فتح الشهر</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#rf').onsubmit = async (e) => { e.preventDefault(); try { await api(`/owner/months/${m}/reopen`, { body: formData(e.target) }); closeModal(); toast('تم فتح الشهر'); route(); } catch (err) { fail(err); } };
};
// One file per month for the accountant: invoices and expenses with totals.
window.monthPack = async (m) => {
  try {
    const to = `${m}-${String(new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate()).padStart(2, '0')}`;
    const [inv, exp] = await Promise.all([api(`/invoices?from=${m}-01&to=${to}`), api(`/expenses?from=${m}-01&to=${to}`)]);
    const rows = [['فواتير'], ...inv.map((i) => ['فاتورة', i.invoice_no, i.issued_at.slice(0, 10), i.patient_name || '', i.subtotal - (i.discount || 0), i.vat, i.total, i.paid, i.status]),
      [], ['مصروفات'], ...exp.map((e) => ['مصروف', e.category, e.spent_on, e.description || '', e.amount - (e.vat || 0), e.vat || 0, e.amount, '', e.pay_method || ''])];
    downloadCsv(`month-${m}.csv`, ['النوع', 'الرقم أو البند', 'التاريخ', 'الاسم أو الوصف', 'قبل الضريبة', 'الضريبة', 'الإجمالي', 'المدفوع', 'الحالة أو طريقة الدفع'], rows);
  } catch (e) { fail(e); }
};
