/* Multi-branch: pick a branch in the top bar (the calendar and booking follow it), manage branches
   in Settings, and compare branches in Reports. Doctors work from a home branch. */
state.branch = Number(localStorage.getItem('branch')) || 0;
async function loadBranches() { try { state.branches = (await api('/branches')).filter((b) => b.active); } catch { state.branches = []; } if (!state.branches.some((b) => b.id === state.branch)) state.branch = 0; }

// Top-bar picker, shown only when the clinic has two branches or more.
function branchPicker() {
  const bar = $('.topbar .grow');
  if (!bar || $('#branchSel') || !state.branches || state.branches.length < 2) return;
  bar.insertAdjacentHTML('afterend', `<label class="branch-pick" title="الفرع">${ic('home')}<select id="branchSel"><option value="0">كل الفروع</option>${state.branches.map((b) => `<option value="${b.id}" ${b.id === state.branch ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>`);
  $('#branchSel').onchange = (e) => { state.branch = Number(e.target.value); localStorage.setItem('branch', state.branch || ''); state.cache = {}; route(); };
}
const _shell = shell;
shell = function () {
  _shell.apply(this, arguments);
  if (state.branches === undefined) loadBranches().then(() => { branchPicker(); if (state.branch) route(); }); else branchPicker();
};
const _boot = boot;
boot = async function () { if (state.token) await loadBranches(); return _boot.apply(this, arguments); };

// The calendar asks for the picked branch only; booking offers that branch's doctors.
const _api = api;
api = function (path, opts = {}) {
  if (state.branch && !opts.body && /^\/appointments\?/.test(path) && !/[?&]branch=/.test(path)) path += '&branch=' + state.branch;
  return _api(path, opts);
};
const _lookups = lookups;
lookups = async function (fresh) {
  const L = await _lookups(fresh);
  if (state.branch && L.users) L.doctors = L.users.filter((u) => u.role === 'doctor' && u.active && u.branch_id === state.branch);
  else if (L.users) L.doctors = L.users.filter((u) => u.role === 'doctor' && u.active);
  return L;
};
const branchName = (id) => (state.branches || []).find((b) => b.id === id)?.name;

/* ---------- Settings > Branches ---------- */
window.branchesTab = async (box, L) => {
  const list = await api('/branches');
  const staff = L.users.filter((u) => u.active && u.role !== 'accountant');
  box.innerHTML = `<div class="grid g21">
    <div class="card flush"><div class="card-h" style="padding-bottom:14px"><h2>الفروع</h2><button class="btn primary sm" onclick="branchForm()">${ic('plus')}فرع</button></div>
      ${list.length ? `<div class="list" style="padding:0 18px">${list.map((b) => `<div><div class="chip-ic ${b.active ? 'c-brand' : 'c-slate'}">${ic('home')}</div><div class="grow"><b>${esc(b.name)}</b>${b.active ? '' : ' <span class="badge b-bad">موقوف</span>'}<div class="xs muted">${esc([b.city, b.address].filter(Boolean).join('، '))}${b.phone ? ` · <span class="num">${esc(b.phone)}</span>` : ''} · <span class="num">${b.staff}</span> موظف</div></div><button class="btn sm ghost" onclick='branchForm(${JSON.stringify(b).replace(/'/g, '&#39;')})'>${ic('edit')}</button></div>`).join('')}</div>`
        : `<div style="padding:0 18px 18px">${emptyBox('العيادة فرع واحد. ضيف فرع تاني عشان تفصل المواعيد والإيراد والمصروفات لكل فرع.', 'home')}</div>`}</div>
    <div class="card flush"><div class="card-h"><h2>الطاقم في كل فرع</h2></div>
      ${list.length ? `<div class="list" style="padding:0 18px">${staff.map((u) => `<div>${avatar(u.name, 'sm')}<div class="grow"><b class="small">${esc(u.name)}</b><div class="xs muted">${ROLES[u.role]}</div></div><select data-ub="${u.id}" style="width:auto"><option value="">كل الفروع</option>${list.filter((b) => b.active).map((b) => `<option value="${b.id}" ${u.branch_id === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>`).join('')}</div>
        <p class="xs muted" style="padding:0 18px 14px">المواعيد والزيارات والفواتير بتتحسب على فرع الطبيب.</p>` : '<p class="muted small" style="padding:0 18px 18px">ضيف فرع الأول.</p>'}</div></div>`;
  $$('[data-ub]', box).forEach((s) => (s.onchange = async () => { try { await api(`/users/${s.dataset.ub}/branch`, { method: 'PUT', body: { branch_id: s.value ? Number(s.value) : null } }); toast('تم الحفظ'); state.cache = {}; } catch (e) { fail(e); } }));
};
window.branchForm = (b = {}) => {
  modal(`<h2>${b.id ? 'تعديل الفرع' : 'فرع جديد'}</h2><form id="bf"><div class="grid g2" style="gap:10px">
    <div class="field"><label>اسم الفرع</label><input name="name" value="${esc(b.name || '')}" required placeholder="مثال: فرع النرجس"></div><div class="field"><label>المدينة</label><input name="city" value="${esc(b.city || '')}"></div>
    <div class="field"><label>العنوان</label><input name="address" value="${esc(b.address || '')}"></div><div class="field"><label>هاتف الفرع</label><input name="phone" value="${esc(b.phone || '')}" dir="ltr"></div></div>
    ${b.id ? `<label class="row nowrap small" style="gap:8px"><input type="checkbox" name="active" ${b.active ? 'checked' : ''} style="width:auto"> الفرع شغال</label>` : ''}
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#bf').onsubmit = async (e) => {
    e.preventDefault();
    const f = formData(e.target);
    if (b.id) f.active = e.target.active.checked ? 1 : 0;
    try { await api('/branches' + (b.id ? '/' + b.id : ''), { method: b.id ? 'PUT' : 'POST', body: f }); closeModal(); toast('تم الحفظ'); await loadBranches(); shell(); route(); } catch (err) { fail(err); }
  };
};

/* ---------- Reports > Branches ---------- */
REP_TABS.push(['branches', 'الفروع', 'home']);
REP.branches = async () => {
  const month = state.brMonth || '';
  const r = await api('/reports/branches' + (month ? '?month=' + month : ''));
  const real = r.branches.filter((b) => b.id);
  if (!real.length) return `${repHead('', 'مقارنة الفروع')}%TABS%<div class="card">${emptyBox('العيادة فرع واحد. ضيف الفروع من الإعدادات وبعدها تقدر تقارن بينها هنا.', 'home')}<div style="text-align:center"><a class="btn primary" href="#/settings/branches">${ic('plus')}إضافة فرع</a></div></div>`;
  const best = [...real].sort((a, b) => b.net - a.net)[0];
  const cats = r.months.map((m) => repMonth(m));
  const pal = [C_A, C_B];
  const chart = real.length <= 2
    ? `<div class="card mb"><div class="card-h"><h2>إيراد كل فرع آخر 6 شهور</h2></div>${colChart(cats, real.map((b, k) => ({ name: b.name, color: pal[k], values: b.trend })))}</div>`
    : `<div class="grid g3 mb">${real.map((b) => `<div class="card"><div class="card-h"><h2>${esc(b.name)}</h2></div>${colChart(cats, [{ name: 'الإيراد', color: C_A, values: b.trend }], { w: 460 })}</div>`).join('')}</div>`;
  const months = [...Array(12).keys()].map((k) => { const d = new Date(); d.setUTCDate(15); d.setUTCMonth(d.getUTCMonth() - k); return d.toISOString().slice(0, 7); });
  return `${repHead('', 'إيراد ومصروفات وصافي ربح كل فرع', `<select id="brMonth" style="width:auto">${months.map((m) => `<option value="${m}" ${m === r.month ? 'selected' : ''}>${repMonth(m, true)}</option>`).join('')}</select>`)}%TABS%
    <div class="grid ${real.length > 2 ? 'g3' : 'g2'} mb">${real.map((b) => `<div class="card br-card ${b === best && real.length > 1 ? 'best' : ''}"><div class="row between nowrap"><div><h2>${esc(b.name)}</h2><div class="xs muted">${esc(b.city || '')} · <span class="num">${b.share}%</span> من إيراد العيادة</div></div>${b === best && real.length > 1 ? '<span class="badge b-ok">الأعلى ربحاً</span>' : ''}</div>
      <div class="br-nums"><div><span>الإيراد</span><b>${n0(b.revenue)} <small>ر.س</small></b></div><div><span>المصروفات</span><b>${n0(b.cost + b.sharedCost)} <small>ر.س</small></b></div><div><span>صافي الربح</span><b style="color:${b.net < 0 ? 'var(--red)' : 'var(--green)'}">${n0(b.net)} <small>ر.س</small></b></div><div><span>هامش الربح</span><b class="num">${b.margin}%</b></div></div>
      <div class="br-mini"><span><b class="num">${b.patients}</b> مريض</span><span><b class="num">${b.appointments}</b> موعد</span><span>غياب <b class="num">${b.noShow}%</b></span></div>
      ${b.doctors.length ? `<div class="list mt">${b.doctors.map((d) => `<div>${avatar(d.name, 'sm')}<span class="grow small">${esc(d.name)}</span><b class="small">${money(d.revenue, 0)}</b></div>`).join('')}</div>` : ''}</div>`).join('')}</div>
    ${chart}
    <div class="card flush"><div class="card-h"><h2>المقارنة بالتفصيل</h2>${csvBtn('rep-br', 'branches-' + r.month)}</div>
      ${repTable('rep-br', ['الفرع', 'الإيراد', 'الفواتير', 'المرضى', 'المواعيد', 'نسبة الغياب', 'مصروفات الفرع', 'نصيبه من المصروفات المشتركة', 'صافي الربح', 'الهامش'],
        r.branches.map((b) => `<tr><td><b>${esc(b.name)}</b></td><td class="nowrap">${n0(b.revenue)}</td><td class="num">${b.invoices}</td><td class="num">${b.patients}</td><td class="num">${b.appointments}</td><td class="num">${b.noShow}%</td><td class="nowrap">${n0(b.cost)}</td><td class="nowrap">${n0(b.sharedCost)}</td><td class="nowrap"><b style="color:${b.net < 0 ? 'var(--red)' : 'inherit'}">${n0(b.net)}</b></td><td class="num">${b.margin}%</td></tr>`),
        `<tr><td><b>المجموع</b></td><td><b>${n0(r.total)}</b></td><td colspan="4"></td><td><b>${n0(r.branches.reduce((s, b) => s + b.cost, 0))}</b></td><td><b>${n0(r.shared)}</b></td><td><b>${n0(r.branches.reduce((s, b) => s + b.net, 0))}</b></td><td></td></tr>`)}
      <p class="rep-note">كل المبالغ بالريال وقبل الضريبة. المصروفات المشتركة (زي الرواتب والتسويق اللي مش متسجلة على فرع) بتتقسم على الفروع حسب نصيب كل فرع من الإيراد.</p></div>`;
};
REP_AFTER.branches = () => { const s = $('#brMonth'); if (s) s.onchange = () => { state.brMonth = s.value; route(); }; };

// Expense form: which branch the expense belongs to.
const _expenseForm = window.expenseForm;
window.expenseForm = function () {
  _expenseForm.apply(this, arguments);
  if (!state.branches || state.branches.length < 2) return;
  const anchor = $('#ef [name=category]')?.closest('.field');
  if (anchor) anchor.insertAdjacentHTML('afterend', `<div class="field"><label>الفرع</label><select name="branch_id"><option value="">مشترك لكل الفروع</option>${state.branches.map((b) => `<option value="${b.id}" ${b.id === state.branch ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>`);
};
