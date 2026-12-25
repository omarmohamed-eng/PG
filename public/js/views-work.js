/* Team tools: automation rules, tasks and patient notes, quick staff messages, promo codes, monthly goals,
   the report builder, the after-visit survey, the doctor's queue, quick phrases, thermal receipts and patient labels. */
CUSTOM_TABS.push(
  ['rules', 'القواعد التلقائية', 'zap', 'لو حصل كذا، البرنامج يعمل كذا لوحده'],
  ['promos', 'أكواد الخصم والعروض', 'ticket', 'رمضان واليوم الوطني وأي عرض، بحدود واضحة'],
  ['goals', 'الأهداف الشهرية', 'target', 'هدف للعيادة ولكل طبيب، وتشوف وصلتوا لفين'],
  ['survey', 'استبيان رضا المرضى', 'star2', 'أسئلة بعد الزيارة تعرف منها رأي المرضى'],
  ['phrases', 'عبارات الطبيب الجاهزة', 'quote', 'يكتب الكشف والتعليمات بضغطة'],
  ['printing', 'الطابعة الحرارية والملصقات', 'receipt', 'إيصال صغير وملصق باركود لملف المريض'],
);
NAV.splice(NAV.findIndex((n) => n.id === 'patients') + 1, 0, { id: 'tasks', label: 'المهام والمتابعة', icon: 'task' });
NAV.splice(NAV.findIndex((n) => n.id === 'appointments') + 1, 0, { id: 'queue', label: 'دور المرضى', icon: 'queue', roles: ['admin', 'doctor', 'reception'] });
const PRIO = { high: ['مهم', 'b-bad'], normal: ['عادي', ''] };
const relDay = (d) => { if (!d) return ''; const t = todayStr(); if (d === t) return 'النهارده'; if (d < t) return `متأخرة من ${fmtShort(d)}`; return fmtShort(d); };

/* ---------- 14. tasks ---------- */
const taskRow = (t, compact) => `<div class="task ${t.status === 'done' ? 'done' : ''} ${t.due_date && t.due_date < todayStr() && t.status !== 'done' ? 'late' : ''}">
  <button class="tick" title="${t.status === 'done' ? 'رجّعها' : 'خلصت'}" onclick="taskDone(${t.id}, ${t.status === 'done' ? 0 : 1})">${ic('check')}</button>
  <div class="grow"><b data-noi18n>${esc(t.title)}</b>${t.priority === 'high' ? ' <span class="badge plain b-bad">مهم</span>' : ''}${t.source === 'rule' ? ' <span class="badge plain b-violet">تلقائي</span>' : ''}
    <div class="xs muted">${t.patient ? `<a href="#/patient/${t.patient_id}">${esc(t.patient)}</a> · ` : ''}${t.assignee ? esc(t.assignee) : 'بدون مسؤول'}${t.due_date ? ` · <span class="due">${relDay(t.due_date)}</span>` : ''}${!compact && t.notes ? ` · <span data-noi18n>${esc(t.notes)}</span>` : ''}</div></div>
  ${compact ? '' : `<button class="btn sm ghost" onclick="taskForm(${t.id})">${ic('edit')}</button>`}</div>`;
routes.tasks = async (view, tab = 'mine') => {
  const L = await lookups();
  const tabs = [['mine', 'مهامي'], ['all', 'كل الفريق'], ['unassigned', 'بدون مسؤول'], ['done', 'اللي خلص'], ['outbox', 'رسايل جاهزة للإرسال']];
  view.innerHTML = `${pageHead('المهام والمتابعة', 'كل اللي محتاج يتعمل، مين هيعمله وإمتى', `<button class="btn primary" onclick="taskForm()">${ic('plus')}مهمة</button>`)}
    <div class="tabs">${tabs.map(([k, t]) => `<a href="#/tasks/${k}" class="${k === tab ? 'active' : ''}">${t}</a>`).join('')}</div><div id="tbox"></div>`;
  if (tab === 'outbox') return outboxView($('#tbox'));
  const list = await api(`/tasks?scope=${tab === 'done' ? 'all' : tab}${tab === 'done' ? '&status=done' : ''}`);
  state.tasks = list;
  const late = list.filter((t) => t.due_date && t.due_date < todayStr());
  const today = list.filter((t) => t.due_date === todayStr());
  const later = list.filter((t) => !t.due_date || t.due_date > todayStr());
  const sec = (title, items, cls = '') => (items.length ? `<div class="card mb ${cls}"><div class="card-h"><h2>${title}</h2><span class="badge plain"><span class="num">${items.length}</span></span></div><div class="tasks">${items.map((t) => taskRow(t)).join('')}</div></div>` : '');
  $('#tbox').innerHTML = `<form class="card mb quick-task" id="qt"><input name="title" placeholder="اكتب مهمة واضغط Enter، مثال: كلم سارة بخصوص نتيجة التحليل" autocomplete="off"><select name="assignee_id">${opts(L.users.filter((u) => u.active), tab === 'mine' ? state.me.id : '', (u) => u.name, 'بدون مسؤول')}</select><input type="date" name="due_date" value="${todayStr()}"><button class="btn primary">${ic('plus')}</button></form>
    ${tab === 'done' ? sec('خلصت آخر أسبوعين', list) : `${sec('متأخرة', late, 'late-card')}${sec('النهارده', today)}${sec('الجاية', later)}`}${list.length ? '' : `<div class="card">${emptyBox(tab === 'mine' ? 'ما عندكش مهام مفتوحة 👌' : 'ما فيش مهام هنا', 'task')}</div>`}`;
  $('#qt').onsubmit = async (e) => { e.preventDefault(); if (!e.target.title.value.trim()) return; try { await api('/tasks', { body: formData(e.target) }); route(); } catch (err) { fail(err); } };
};
window.taskDone = async (id, done) => { try { await api('/tasks/' + id, { method: 'PUT', body: { status: done ? 'done' : 'open' } }); if (done) toast('برافو، خلصت 👏'); route(); } catch (e) { fail(e); } };
window.taskForm = async (id, preset = {}) => {
  const L = await lookups();
  const t = id ? (state.tasks || state.ptasks || []).find((x) => x.id === id) : { priority: 'normal', due_date: todayStr(), ...preset };
  modal(`<h2>${id ? 'تعديل مهمة' : 'مهمة جديدة'}</h2><form id="tkf"><div class="field"><label>المهمة</label><input name="title" value="${esc(t.title || '')}" required maxlength="160"></div>
    <div class="grid g3" style="gap:10px"><div class="field"><label>المسؤول</label><select name="assignee_id">${opts(L.users.filter((u) => u.active), t.assignee_id, (u) => u.name, 'بدون مسؤول')}</select></div><div class="field"><label>الميعاد</label><input type="date" name="due_date" value="${esc(t.due_date || '')}"></div><div class="field"><label>الأهمية</label><select name="priority"><option value="normal">عادي</option><option value="high" ${t.priority === 'high' ? 'selected' : ''}>مهم</option></select></div></div>
    <div class="field"><label>تفاصيل</label><textarea name="notes" rows="2">${esc(t.notes || '')}</textarea></div><input type="hidden" name="patient_id" value="${t.patient_id || ''}">
    ${t.patient ? `<div class="xs muted">المريض: ${esc(t.patient)}</div>` : ''}
    <div class="modal-foot"><button class="btn primary">حفظ</button>${id ? `<button type="button" class="btn ghost danger" onclick="taskDel(${id})">${ic('trash')}مسح</button>` : ''}<button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  $('#tkf').onsubmit = async (e) => { e.preventDefault(); try { await api('/tasks' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: formData(e.target) }); closeModal(); toast('اتحفظت المهمة'); route(); } catch (err) { fail(err); } };
};
window.taskDel = async (id) => { try { await api('/tasks/' + id, { method: 'DELETE' }); closeModal(); route(); } catch (e) { fail(e); } };
async function outboxView(box) {
  const list = await api('/outbox');
  const ready = list.filter((o) => o.status === 'ready');
  box.innerHTML = `<div class="note mb">${ic('info')}<div>الرسايل دي جهزتها القواعد التلقائية. اضغط "ابعت" هيفتح واتساب العيادة بالرسالة جاهزة، وبعدها علّمها إنها اتبعتت. لما تربطوا حساب واتساب للأعمال هتتبعت لوحدها.</div></div>
    <div class="card flush">${list.length ? `<div class="list" style="padding:4px 18px">${list.map((o) => `<div class="${o.status === 'ready' ? '' : 'faint'}" style="align-items:flex-start"><span class="chip-ic c-green" style="width:36px;height:36px">${ic('wa')}</span><div class="grow"><b>${esc(o.patient || '')}</b> <span class="xs muted">· ${esc(o.source || '')}</span><div class="small" style="white-space:pre-wrap" data-noi18n>${esc(o.body)}</div></div>
      ${o.status === 'ready' ? `<a class="btn sm wa" href="${esc(waLink(o.phone, o.body))}" target="_blank" rel="noopener" onclick="outboxMark(${o.id},'sent')">${ic('wa')}ابعت</a><button class="btn sm ghost" onclick="outboxMark(${o.id},'skip')">تخطي</button>` : `<span class="badge plain">${o.status === 'sent' ? 'اتبعتت' : 'اتخطت'}</span>`}</div>`).join('')}</div>` : emptyBox('ما فيش رسايل مستنية', 'wa')}</div>
    ${ready.length ? `<p class="xs muted"><span class="num">${ready.length}</span> رسالة مستنية</p>` : ''}`;
}
window.outboxMark = async (id, act) => { try { await api(`/outbox/${id}/${act}`, { method: 'POST' }); setTimeout(route, 300); } catch (e) { fail(e); } };

/* home cards */
DASH_EXTRA.push({ key: 'tasks', label: 'مهامي', render: async () => {
  const list = await api('/tasks?scope=mine');
  state.tasks = list;
  return `<div class="card"><div class="card-h"><h2>${ic('task')} مهامي</h2><a class="small" href="#/tasks">الكل (<span class="num">${list.length}</span>)</a></div>${list.length ? `<div class="tasks">${list.slice(0, 5).map((t) => taskRow(t, true)).join('')}</div>` : `<div class="xs muted">ما عندكش مهام مفتوحة. <a onclick="taskForm()">ضيف مهمة</a></div>`}</div>`;
} });
DASH_EXTRA.push({ key: 'goals', label: 'أهداف الشهر', render: async () => {
  const g = await api('/goals');
  if (!g.goals.length) return can('admin') ? `<a class="card goal-empty" href="#/custom/goals">${ic('target')}<div><b>حط أهداف الشهر</b><div class="xs muted">إيراد، زيارات، مرضى جدد، لكل طبيب أو للعيادة كلها</div></div></a>` : '';
  return `<div class="card"><div class="card-h"><h2>${ic('target')} أهداف ${repMonth(g.month, true)}</h2><span class="xs muted">يوم <span class="num">${g.dayNow}</span> من <span class="num">${g.daysIn}</span></span></div><div class="goals">${g.goals.slice(0, 6).map((x) => goalBar(x, g)).join('')}</div></div>`;
} });

/* ---------- 15. quick staff messages ---------- */
const QUICK = ['المريض وصل ✅', 'ادخّل المريض اللي بعده', 'محتاج الملف', 'محتاج مساعدة في الغرفة', 'خمس دقايق وأخلص', 'فيه مريض مستعجل', 'تمام 👍'];
const shellBeforeWork = shell;
shell = function () {
  shellBeforeWork();
  const fav = $('#favBtn') || $('#themeBtn');
  if (fav && !$('#msgBtn')) fav.insertAdjacentHTML('beforebegin', `<div style="position:relative"><button class="icon-btn" id="msgBtn" data-pop title="رسايل الفريق">${ic('msg')}<span class="cnt hidden" id="msgCnt"></span></button></div>`);
  $('#msgBtn').onclick = (e) => { e.stopPropagation(); showMsgs(); };
  pollMsgs();
};
let msgTimer = null;
async function pollMsgs(first) {
  clearTimeout(msgTimer);
  if (!state.me || !state.token) return;
  try {
    const r = await api('/staff-msgs');
    const cnt = $('#msgCnt'); if (cnt) { cnt.textContent = r.unread; cnt.classList.toggle('hidden', !r.unread); }
    const newest = r.rows.find((m) => !m.mine);
    if (newest && state.lastMsgId && newest.id > state.lastMsgId && !newest.seen) msgToast(newest);
    state.lastMsgId = Math.max(state.lastMsgId || 0, ...r.rows.map((m) => m.id));
    state.msgs = r.rows;
  } catch { /* offline */ }
  msgTimer = setTimeout(pollMsgs, document.hidden ? 60000 : 15000);
}
function msgToast(m) {
  $('#msgPop')?.remove();
  document.body.insertAdjacentHTML('beforeend', `<div id="msgPop" class="msg-pop" role="status">${avatar(m.from_name || '', 'sm')}<div class="grow"><b class="small">${esc(m.from_name || 'النظام')}</b><div>${esc(m.body)}</div>${m.patient ? `<a class="xs" href="#/patient/${m.patient_id}">${esc(m.patient)}</a>` : ''}</div><button class="btn sm ghost" onclick="this.parentElement.remove()">${ic('x')}</button></div>`);
  try { const a = new AudioContext(); const o = a.createOscillator(); const g = a.createGain(); o.frequency.value = 880; g.gain.value = 0.04; o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + 0.12); } catch { /* sound blocked */ }
  setTimeout(() => $('#msgPop')?.remove(), 9000);
}
async function showMsgs() {
  closePops();
  const L = await lookups();
  const rows = state.msgs || [];
  $('#msgBtn').parentElement.insertAdjacentHTML('beforeend', `<div class="pop msg-panel" data-pop><h3>رسايل الفريق</h3>
    <div class="msg-list">${rows.length ? rows.slice(0, 25).map((m) => `<div class="msg ${m.mine ? 'mine' : ''} ${!m.mine && !m.seen ? 'new' : ''}"><div class="xs muted">${m.mine ? `انت ← ${esc(m.to_name || (m.to_role ? ROLES[m.to_role] : 'الكل'))}` : esc(m.from_name || 'النظام')} · <span class="num">${esc(m.created_at.slice(11, 16))}</span></div><div data-noi18n>${esc(m.body)}</div>${m.patient ? `<a class="xs" href="#/patient/${m.patient_id}">${esc(m.patient)}</a>` : ''}</div>`).join('') : '<div class="empty" style="padding:18px">ما فيش رسايل</div>'}</div>
    <div class="quick-row">${QUICK.map((q) => `<button class="chipbtn" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    <div class="row nowrap" style="gap:6px"><select id="msgTo" style="width:120px;padding:5px 6px"><option value="role:">الكل</option>${Object.entries(ROLES).map(([k, v]) => `<option value="role:${k}">${v}</option>`).join('')}${L.users.filter((u) => u.active && u.id !== state.me.id).map((u) => `<option value="u:${u.id}">${esc(u.name)}</option>`).join('')}</select><input id="msgText" placeholder="اكتب رسالة" class="grow"><button class="btn sm primary" id="msgSend">${ic('send')}</button></div></div>`);
  const pop = $('.msg-panel');
  pop.onclick = (e) => { e.stopPropagation(); const q = e.target.closest('[data-q]'); if (q) { $('#msgText').value = q.dataset.q; sendMsg(); } };
  const sendMsg = async () => {
    const body = $('#msgText').value.trim(); if (!body) return;
    const [k, v] = $('#msgTo').value.split(':');
    try { await api('/staff-msgs', { body: { body, to_id: k === 'u' ? +v : null, to_role: k === 'role' ? v : null, patient_id: state.curPatient && /#\/(patient|visit)\//.test(location.hash) ? state.curPatient.id : null } }); $('#msgText').value = ''; toast('اتبعتت'); closePops(); pollMsgs(); } catch (err) { fail(err); }
  };
  $('#msgSend').onclick = sendMsg;
  $('#msgText').onkeydown = (e) => { if (e.key === 'Enter') sendMsg(); };
  if (rows.some((m) => !m.mine && !m.seen)) { api('/staff-msgs/read', { method: 'POST' }).then(() => { rows.forEach((m) => (m.seen = 1)); $('#msgCnt')?.classList.add('hidden'); }).catch(() => {}); }
}

/* ---------- patient page: team notes, tasks, label ---------- */
const patientBeforeWork = routes.patient;
routes.patient = async (view, id) => {
  await patientBeforeWork(view, id);
  const p = state.curPatient; if (!p || String(p.id) !== String(id)) return;
  const btns = [...$$('#view .row.no-print')].find((r) => r.querySelector('.btn'));
  if (btns) btns.insertAdjacentHTML('beforeend', `<button class="btn" onclick="printLabel(state.curPatient)" title="ملصق باركود للملف">${ic('barcode')}ملصق</button>`);
  if ((state.ptab || 'overview') !== 'overview') return;
  const [notes, tasks, L] = await Promise.all([api(`/patients/${id}/notes`), api(`/tasks?scope=all&patient_id=${id}`), lookups()]);
  state.ptasks = tasks;
  const first = [...$$('#view .card h2')].find((h) => h.textContent.trim() === 'البيانات الشخصية');
  const host = first ? first.closest('.card') : null; if (!host) return;
  host.insertAdjacentHTML('beforebegin', `<div class="card mb notes-card"><div class="card-h"><h2>${ic('msg')} ملاحظات الفريق</h2><button class="btn sm soft no-print" onclick="taskForm(null, {patient_id:${p.id}, patient:${esc(JSON.stringify(p.name))}, title:''})">${ic('task')}مهمة</button></div>
    ${tasks.length ? `<div class="tasks mb">${tasks.map((t) => taskRow(t, true)).join('')}</div>` : ''}
    <form id="nf" class="no-print"><textarea name="body" rows="2" placeholder="ملاحظة للفريق، مثال: بتفضل مواعيد بعد العصر. اكتب @ عشان تنبّه زميل"></textarea>
      <div class="row between" style="margin-top:6px"><select id="nMention" style="width:160px;padding:4px 6px"><option value="">نبّه زميل (اختياري)</option>${L.users.filter((u) => u.active && u.id !== state.me.id).map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select><label class="check xs" style="margin:0"><input type="checkbox" name="pinned">تثبيت</label><button class="btn sm primary">حفظ</button></div></form>
    <div class="notes">${notes.map((n) => `<div class="pnote ${n.pinned ? 'pinned' : ''}"><div class="xs muted">${n.pinned ? '📌 ' : ''}${esc(n.author)} · ${fmtShort(n.created_at)}<span class="no-print"> · <a onclick="pinNote(${n.id}, ${n.pinned ? 0 : 1})">${n.pinned ? 'فك التثبيت' : 'تثبيت'}</a>${n.user_id === state.me.id || can('admin') ? ` · <a onclick="delNote(${n.id})">مسح</a>` : ''}</span></div><div class="small" data-noi18n>${esc(n.body)}</div></div>`).join('')}</div></div>`);
  $('#nf').onsubmit = async (e) => { e.preventDefault(); const body = e.target.body.value.trim(); if (!body) return; const m = $('#nMention').value; try { await api(`/patients/${p.id}/notes`, { body: { body, pinned: e.target.pinned.checked, mentions: m ? [+m] : [] } }); toast(m ? 'اتحفظت ووصل تنبيه لزميلك' : 'اتحفظت الملاحظة'); route(); } catch (err) { fail(err); } };
};
window.pinNote = async (id, pinned) => { try { await api('/notes/' + id, { method: 'PUT', body: { pinned } }); route(); } catch (e) { fail(e); } };
window.delNote = async (id) => { try { await api('/notes/' + id, { method: 'DELETE' }); route(); } catch (e) { fail(e); } };

/* ---------- 19. quick phrases on the visit screen ---------- */
const visitBeforeWork = routes.visit;
routes.visit = async (view, id) => {
  await visitBeforeWork(view, id);
  if (!can('doctor', 'admin') || !$('#vf')) return;
  const d = await api('/phrases');
  state.phrases = d;
  for (const field of Object.keys(d.fields)) {
    const el = $(`#vf [name=${field}]`); if (!el) continue;
    const label = el.closest('.field')?.querySelector('label'); if (!label) continue;
    label.insertAdjacentHTML('beforeend', `<button type="button" class="phr-btn" data-phr="${field}" title="عبارات جاهزة">${ic('quote')}</button>`);
  }
  $('#vf').addEventListener('click', (e) => { const b = e.target.closest('[data-phr]'); if (!b) return; e.preventDefault(); e.stopPropagation(); phraseMenu(b, b.dataset.phr); });
};
function phraseMenu(btn, field) {
  closePops();
  const list = state.phrases.phrases.filter((p) => p.field === field);
  btn.closest('.field').style.position = 'relative';
  btn.closest('.field').insertAdjacentHTML('beforeend', `<div class="pop phr-pop" data-pop>${list.map((p) => `<a data-id="${p.id}" data-noi18n>${esc(p.text)}</a>`).join('') || '<div class="xs muted" style="padding:8px">ما فيش عبارات لسه</div>'}<div class="row nowrap" style="gap:6px;margin-top:6px"><input id="phrNew" placeholder="عبارة جديدة"><button class="btn sm soft" id="phrAdd">${ic('plus')}</button></div></div>`);
  const pop = $('.phr-pop');
  pop.onclick = async (e) => {
    e.stopPropagation();
    const a = e.target.closest('[data-id]');
    if (a) {
      const el = $(`#vf [name=${field}]`); const txt = a.textContent;
      el.value = field === 'diagnosis' || !el.value.trim() ? txt : el.value.replace(/\s*$/, '') + (el.tagName === 'TEXTAREA' ? '\n' : '، ') + txt;
      el.dispatchEvent(new Event('change', { bubbles: true })); el.focus(); closePops();
      api(`/phrases/${a.dataset.id}/use`, { method: 'POST' }).catch(() => {});
    }
    if (e.target.closest('#phrAdd')) { const text = $('#phrNew').value.trim(); if (!text) return; try { await api('/phrases', { body: { field, text } }); state.phrases = await api('/phrases'); phraseMenu($(`[data-phr=${field}]`), field); } catch (err) { fail(err); } }
  };
  $('#phrNew').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#phrAdd').click(); } };
}
CUSTOM_RENDER.phrases = async (box) => {
  const d = await api('/phrases');
  box.innerHTML = `<div class="note mb">${ic('info')}<div>في شاشة الكشف جنب كل خانة فيه زرار ${ic('quote')}، بيطلع العبارات دي والطبيب يختار بضغطة. العبارات اللي بتتستخدم أكتر بتطلع الأول.</div></div><div class="grid g2">${Object.entries(d.fields).map(([k, t]) => { const list = d.phrases.filter((p) => p.field === k); return `<div class="card"><div class="card-h"><h2>${t}</h2><span class="badge plain"><span class="num">${list.length}</span></span></div>
    <div class="list">${list.map((p) => `<div><div class="grow small" data-noi18n>${esc(p.text)}</div>${p.uses ? `<span class="xs muted"><span class="num">${p.uses}</span> مرة</span>` : ''}${p.user_id ? '<span class="badge plain">ليك بس</span>' : ''}<button class="btn sm ghost" onclick="delPhrase(${p.id})">${ic('x')}</button></div>`).join('')}</div>
    <form class="row nowrap phr-add" data-field="${k}" style="gap:6px;margin-top:8px"><input placeholder="عبارة جديدة" class="grow"><label class="check xs" style="margin:0"><input type="checkbox">لكل الأطباء</label><button class="btn sm soft">${ic('plus')}</button></form></div>`; }).join('')}</div>`;
  $$('.phr-add', box).forEach((f) => (f.onsubmit = async (e) => { e.preventDefault(); const text = $('input:not([type])', f).value.trim(); if (!text) return; try { await api('/phrases', { body: { field: f.dataset.field, text, shared: $('[type=checkbox]', f).checked } }); route(); } catch (err) { fail(err); } }));
};
window.delPhrase = async (id) => { try { await api('/phrases/' + id, { method: 'DELETE' }); route(); } catch (e) { fail(e); } };

/* ---------- 11. automation rules ---------- */
const RULE_N = { noshow: ['عدد مرات الغياب (آخر 6 شهور)', 2], after_visit: ['بعد كام يوم من الزيارة', 1], inactive: ['ما جاش من كام يوم', 180], unpaid: ['الفاتورة عدّى عليها كام يوم', 14], low_rating: ['التقييم أقل من أو يساوي', 2], big_spender: ['إجمالي اللي دفعه (ريال)', 5000] };
const RULE_IDEAS = [
  { name: 'غاب مرتين: رسالة حجز جديد', trigger: 'noshow', n: 2, action: 'message', params: { template: 'noshow' } },
  { name: 'شكر بعد الزيارة بيوم', trigger: 'after_visit', n: 1, action: 'message', params: { template: 'thanks' } },
  { name: 'ما جاش من 6 شهور: نرجّعه', trigger: 'inactive', n: 180, action: 'message', params: { template: 'recall' } },
  { name: 'تهنئة عيد الميلاد', trigger: 'birthday', n: 0, action: 'message', params: { template: 'birthday' } },
  { name: 'فاتورة متأخرة 14 يوم: مهمة للاستقبال', trigger: 'unpaid', n: 14, action: 'task', params: { title: 'تابع المبلغ المتبقي مع {fullname}' } },
  { name: 'تقييم 2 نجوم أو أقل: تنبيه المدير', trigger: 'low_rating', n: 2, action: 'notify', params: { role: 'admin', text: '{fullname} قيّم الزيارة بتقييم قليل، كلمه' } },
];
CUSTOM_RENDER.rules = async (box) => {
  const [d, tags] = await Promise.all([api('/rules'), allTags(true)]);
  state.rules = d; state.tagsList = tags;
  const desc = (r) => `${esc(d.triggers[r.trigger])}${RULE_N[r.trigger] ? ` (<span class="num">${r.n}</span>)` : ''} ← ${esc(d.actions[r.action])}${r.action === 'tag' ? ': ' + esc((tags.find((t) => t.id === r.params.tag_id) || {}).name || '') : ''}`;
  box.innerHTML = `<div class="grid g21"><div><div class="card flush mb"><div class="card-h" style="padding-bottom:14px"><h2>قواعد عيادتك</h2><button class="btn primary sm" onclick="ruleForm()">${ic('plus')}قاعدة</button></div>
      ${d.rules.length ? `<div class="list" style="padding:0 18px 8px">${d.rules.map((r) => `<div><span class="chip-ic ${r.active ? 'c-violet' : 'c-slate'}" style="width:38px;height:38px">${ic('zap')}</span><div class="grow"><b>${esc(r.name)}</b>${r.active ? '' : ' <span class="badge plain">موقوفة</span>'}<div class="xs muted">${desc(r)} · اتنفذت <span class="num">${r.runs}</span> مرة${r.last_run ? ' · آخر مرة ' + fmtShort(r.last_run) : ''}</div></div><button class="btn sm" onclick="runRule(${r.id})">شغّلها دلوقتي</button><button class="btn sm ghost" onclick="ruleForm(${r.id})">${ic('edit')}</button></div>`).join('')}</div>` : emptyBox('ما فيش قواعد لسه. ابدأ بفكرة من اللي جنبك.', 'zap')}</div>
      <div class="card"><div class="card-h"><h2>آخر حاجات اتعملت لوحدها</h2><a class="small" href="#/tasks/outbox">الرسايل الجاهزة</a></div>${d.log.length ? `<div class="list">${d.log.map((l) => `<div><div class="grow small"><b>${esc(l.patient || '')}</b> · ${esc(l.rule)}</div><span class="badge plain">${esc(l.result || '')}</span><span class="xs muted num">${esc(l.created_at.slice(5, 16))}</span></div>`).join('')}</div>` : '<div class="xs muted">لسه ما اتنفذش حاجة</div>'}</div></div>
    <div class="card"><div class="card-h"><h2>أفكار جاهزة</h2></div><div class="list">${RULE_IDEAS.map((x, i) => `<div><div class="grow"><b class="small">${esc(x.name)}</b></div><button class="btn sm soft" onclick="ruleForm(null, ${i})">${ic('plus')}</button></div>`).join('')}</div><p class="xs muted">البرنامج بيراجع القواعد كل 10 دقايق، وكل مريض بيتطبق عليه نفس القاعدة مرة واحدة بس.</p></div></div>`;
};
window.runRule = async (id) => { try { const r = await api(`/rules/${id}/run`, { method: 'POST' }); toast(r.done ? `اتطبقت على ${r.done} مريض` : 'ما فيش مرضى جدد ينطبق عليهم الشرط'); route(); } catch (e) { fail(e); } };
window.ruleForm = async (id, idea) => {
  const d = state.rules; const L = await lookups(); const tags = state.tagsList; const msgs = await msgTemplates();
  const r = id ? d.rules.find((x) => x.id === id) : idea !== undefined ? { ...RULE_IDEAS[idea], active: 1 } : { name: '', trigger: 'noshow', n: 2, action: 'message', params: {}, active: 1 };
  modal(`<h2>${id ? 'تعديل قاعدة' : 'قاعدة جديدة'}</h2><form id="rlf"><div class="field"><label>اسم القاعدة</label><input name="name" value="${esc(r.name)}" required></div>
    <div class="rule-flow"><div class="rf-box"><div class="rf-h">${ic('zap')} لو</div><select name="trigger">${Object.entries(d.triggers).map(([k, v]) => `<option value="${k}" ${r.trigger === k ? 'selected' : ''}>${v}</option>`).join('')}</select><div class="field" id="rfN" style="margin:8px 0 0"><label id="rfNl"></label><input name="n" type="number" min="0" value="${r.n ?? ''}"></div></div>
    <div class="rf-arrow">${ic('left')}</div>
    <div class="rf-box"><div class="rf-h">${ic('check')} يعمل</div><select name="action">${Object.entries(d.actions).map(([k, v]) => `<option value="${k}" ${r.action === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <div data-a="message" class="field" style="margin:8px 0 0"><label>الرسالة</label><select name="template">${msgs.map((m) => `<option value="${m.key}" ${r.params.template === m.key ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
      <div data-a="tag" class="field" style="margin:8px 0 0"><label>العلامة</label><select name="tag_id">${tags.map((t) => `<option value="${t.id}" ${r.params.tag_id === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>
      <div data-a="task" style="margin-top:8px"><div class="field"><label>عنوان المهمة</label><input name="title" value="${esc(r.params.title || 'تابع مع {fullname}')}"></div><div class="grid g2" style="gap:8px"><div class="field" style="margin:0"><label>لمين</label><select name="assignee_id">${opts(L.users.filter((u) => u.active), r.params.assignee_id, (u) => u.name, 'أي حد')}</select></div><div class="field" style="margin:0"><label>خلال كام يوم</label><input name="due_days" type="number" min="0" value="${r.params.due_days || 0}"></div></div></div>
      <div data-a="notify" style="margin-top:8px"><div class="field"><label>نبّه</label><select name="role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${r.params.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div><div class="field" style="margin:0"><label>نص التنبيه</label><input name="text" value="${esc(r.params.text || '{fullname}')}"></div></div></div></div>
    <div class="note brand" id="rfPrev" style="margin-top:12px">${ic('info')}<div>…</div></div>
    ${id ? `<label class="check" style="margin-top:10px"><input type="checkbox" name="active" ${r.active ? 'checked' : ''}>القاعدة شغالة</label>` : ''}
    <div class="modal-foot"><button class="btn primary">حفظ</button>${id ? `<button type="button" class="btn ghost danger" onclick="delRule(${id})">${ic('trash')}مسح</button>` : ''}<button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`, true);
  const f = $('#rlf');
  const body = () => ({ name: f.name.value || 'معاينة', trigger: f.trigger.value, n: f.n.value, action: f.action.value, active: f.active ? f.active.checked : true,
    params: { template: f.template.value, tag_id: f.tag_id?.value, title: f.title.value, assignee_id: f.assignee_id.value, due_days: f.due_days.value, role: f.role.value, text: f.action.value === 'notify' ? f.text.value : '' } });
  let t;
  const sync = () => {
    const n = RULE_N[f.trigger.value]; $('#rfN').classList.toggle('hidden', !n); if (n) { $('#rfNl').textContent = n[0]; if (!f.n.value) f.n.value = n[1]; }
    $$('[data-a]', f).forEach((x) => x.classList.toggle('hidden', x.dataset.a !== f.action.value));
    clearTimeout(t); t = setTimeout(async () => { try { const p = await api('/rules/preview', { body: body() }); $('#rfPrev div').innerHTML = p.count ? `لو حفظتها دلوقتي هتتطبق على <b class="num">${p.count}</b> مريض${p.sample.length ? `، زي: ${p.sample.map(esc).join('، ')}` : ''}` : 'ما فيش مرضى ينطبق عليهم الشرط دلوقتي، وهتشتغل أول ما حد ينطبق عليه'; } catch (e) { $('#rfPrev div').textContent = e.message; } }, 300);
  };
  f.oninput = sync; f.onchange = sync; sync();
  f.onsubmit = async (e) => { e.preventDefault(); try { await api('/rules' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: body() }); closeModal(); toast('اتحفظت القاعدة'); route(); } catch (err) { fail(err); } };
};
window.delRule = async (id) => { if (!confirm('تمسح القاعدة؟')) return; try { await api('/rules/' + id, { method: 'DELETE' }); closeModal(); route(); } catch (e) { fail(e); } };

/* ---------- 13. promo codes ---------- */
CUSTOM_RENDER.promos = async (box) => {
  const [d, L] = await Promise.all([api('/promos'), lookups()]);
  state.promos = d;
  const live = (p) => p.active && (!p.ends || p.ends >= todayStr()) && (!p.starts || p.starts <= todayStr()) && (!p.max_uses || p.uses < p.max_uses);
  box.innerHTML = `<div class="grid g21"><div class="card flush"><div class="card-h" style="padding-bottom:14px"><h2>الأكواد</h2><button class="btn primary sm" onclick="promoForm()">${ic('plus')}كود</button></div>
    ${d.promos.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>الكود</th><th>الخصم</th><th>الفترة</th><th>الاستخدام</th><th>الإيراد منه</th><th></th></tr></thead><tbody>${d.promos.map((p) => `<tr><td><b class="code num">${esc(p.code)}</b> ${live(p) ? '<span class="badge b-ok">شغال</span>' : '<span class="badge">مش شغال</span>'}<div class="xs muted">${esc(p.name)}${p.new_only ? ' · للمرضى الجدد' : ''}${p.services ? ` · <span class="num">${p.services.length}</span> خدمة` : ''}</div></td>
      <td data-l="الخصم"><b class="num">${p.kind === 'pct' ? p.value + '%' : fmtNum(p.value, 0) + ' ر.س'}</b>${p.max_amount ? `<div class="xs muted">بحد أقصى <span class="num">${fmtNum(p.max_amount, 0)}</span></div>` : ''}</td>
      <td data-l="الفترة" class="small">${p.starts ? `<span class="num">${p.starts.slice(5)}</span>` : 'من دلوقتي'} ← ${p.ends ? `<span class="num">${p.ends.slice(5)}</span>` : 'مفتوح'}</td>
      <td data-l="الاستخدام"><span class="num">${p.uses}</span>${p.max_uses ? ` / <span class="num">${p.max_uses}</span>` : ''}</td><td data-l="الإيراد منه">${money(p.revenue, 0)}<div class="xs muted">خصم ${money(p.given, 0)}</div></td><td><button class="btn sm ghost" onclick="promoForm(${p.id})">${ic('edit')}</button></td></tr>`).join('')}</tbody></table></div>` : emptyBox('ما فيش أكواد. اعمل كود من عروض المواسم اللي جنبك.', 'ticket')}</div>
    <div class="card"><div class="card-h"><h2>عروض المواسم</h2></div><div class="list">${Object.entries(d.seasons).map(([k, s]) => `<div><div class="grow"><b class="small">${esc(s.name)}</b><div class="xs muted">${esc(s.hint)}</div></div><button class="btn sm soft" onclick="promoForm(null, '${k}')">جهّزه</button></div>`).join('')}</div>
      <p class="xs muted">الكود بيتكتب في الفاتورة والبرنامج بيحسب الخصم لوحده. أقصى خصم يدوي لكل دور بيتظبط من الأدوار والصلاحيات.</p></div></div>`;
  state.promoServices = L.services.filter((s) => s.active);
};
window.promoForm = (id, season) => {
  const d = state.promos; const s = season ? d.seasons[season] : null;
  const p = id ? d.promos.find((x) => x.id === id) : { code: s ? s.code : '', name: s ? s.name : '', kind: 'pct', value: s ? 15 : 10, starts: s ? s.starts : todayStr(), ends: s ? s.ends : '', active: 1, season };
  const sel = new Set(p.services || []);
  modal(`<h2>${id ? 'تعديل كود' : 'كود خصم'}</h2><form id="pf"><div class="grid g2" style="gap:10px"><div class="field"><label>الكود</label><input name="code" value="${esc(p.code)}" dir="ltr" required style="text-transform:uppercase"></div><div class="field"><label>الاسم</label><input name="name" value="${esc(p.name)}"></div>
    <div class="field"><label>نوع الخصم</label><select name="kind"><option value="pct">نسبة %</option><option value="amount" ${p.kind === 'amount' ? 'selected' : ''}>مبلغ ثابت</option></select></div><div class="field"><label>القيمة</label><input name="value" type="number" min="0" step="0.01" value="${p.value}" required></div>
    <div class="field"><label>من</label><input type="date" name="starts" value="${esc(p.starts || '')}"></div><div class="field"><label>إلى</label><input type="date" name="ends" value="${esc(p.ends || '')}"></div>
    <div class="field"><label>أقصى مبلغ خصم (اختياري)</label><input name="max_amount" type="number" min="0" value="${p.max_amount || ''}"></div><div class="field"><label>أقل مبلغ فاتورة (اختياري)</label><input name="min_total" type="number" min="0" value="${p.min_total || ''}"></div>
    <div class="field"><label>عدد مرات الاستخدام (اختياري)</label><input name="max_uses" type="number" min="0" value="${p.max_uses || ''}"></div></div>
    <details ${sel.size ? 'open' : ''}><summary class="small" style="cursor:pointer;font-weight:600">على خدمات معينة بس</summary><div class="perm-grid" style="margin-top:6px">${state.promoServices.map((x) => `<label class="check"><input type="checkbox" data-s="${x.id}" ${sel.has(x.id) ? 'checked' : ''}>${esc(x.name)}</label>`).join('')}</div></details>
    <label class="check"><input type="checkbox" name="new_only" ${p.new_only ? 'checked' : ''}>للمرضى الجدد بس (أول فاتورة)</label>${id ? `<label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}>الكود شغال</label>` : ''}
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`, true);
  $('#pf').onsubmit = async (e) => { e.preventDefault(); const f = e.target; const body = { code: f.code.value, name: f.name.value, kind: f.kind.value, value: f.value.value, starts: f.starts.value, ends: f.ends.value, max_amount: f.max_amount.value, min_total: f.min_total.value, max_uses: f.max_uses.value, new_only: f.new_only.checked, active: f.active ? f.active.checked : true, season: p.season, services: $$('[data-s]', f).filter((c) => c.checked).map((c) => +c.dataset.s) };
    try { await api('/promos' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body }); closeModal(); toast('اتحفظ الكود'); route(); } catch (err) { fail(err); } };
};
/* the promo box inside the invoice form */
const plusBoxBeforeWork = window.invoicePlusBox;
window.invoicePlusBox = async (patient, box, form, calc) => {
  if (plusBoxBeforeWork) await plusBoxBeforeWork(patient, box, form, calc);
  state.pendingPromo = null;
  const baseRead = box.read;
  box.insertAdjacentHTML('afterend', `<div class="promo-box" id="promoBox"><span class="chip-ic c-violet" style="width:32px;height:32px">${ic('ticket')}</span><input id="promoCode" placeholder="كود خصم (اختياري)" dir="ltr"><button type="button" class="btn sm" id="promoApply">تطبيق</button><span id="promoMsg" class="small"></span></div>`);
  const items = () => [...$('#items').rows].map((tr) => ({ service_id: $('[name=service_id]', tr).value, qty: $('[name=qty]', tr).value, unit_price: $('[name=unit_price]', tr).value }));
  box.read = (it) => (baseRead ? baseRead(it) : 0) + (state.pendingPromo ? state.pendingPromo.amount : 0);
  const apply = async (quiet) => {
    const code = $('#promoCode').value.trim();
    if (!code) { state.pendingPromo = null; $('#promoMsg').textContent = ''; calc(); return; }
    try { const r = await api('/promos/check', { body: { code, patient_id: patient.id, items: items() } }); state.pendingPromo = r; $('#promoMsg').innerHTML = `<span style="color:var(--green)">${esc(r.name)}: خصم ${money(r.amount)}</span>`; }
    catch (e) { state.pendingPromo = null; $('#promoMsg').innerHTML = `<span style="color:var(--red)">${esc(e.message)}</span>`; if (!quiet) toast(e.message, true); }
    calc();
  };
  $('#promoApply').onclick = () => apply();
  $('#promoCode').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } };
  form.addEventListener('change', (e) => { if (state.pendingPromo && e.target.closest('#items')) apply(true); });
};
const apiBeforeWork = api;
api = function (path, opts = {}) {
  if (path === '/invoices' && opts.body && state.pendingPromo && $('#promoCode')?.value.trim()) { opts = { ...opts, body: { ...opts.body, promo_code: state.pendingPromo.code } }; state.pendingPromo = null; }
  return apiBeforeWork(path, opts);
};

/* ---------- 17. goals ---------- */
function goalBar(x, g) {
  const fmt = (v) => (x.metric === 'revenue' || x.metric === 'collected' ? money(v, 0) : x.metric === 'noshow' ? `<span class="num">${fmtNum(v, 1)}%</span>` : x.metric === 'rating' ? `<span class="num">★ ${fmtNum(v, 2)}</span>` : `<span class="num">${fmtNum(v, 0)}</span>`);
  const w = Math.max(2, Math.min(100, x.pct));
  const mark = x.expected && x.target ? Math.min(100, (x.expected / x.target) * 100) : null;
  return `<div class="goal ${x.onTrack ? 'ok' : 'behind'}"><div class="row between nowrap"><b class="small">${x.user_name ? esc(x.user_name) + ' · ' : ''}${esc(g.metrics[x.metric])}</b><span class="small">${fmt(x.actual)} <span class="muted">من ${fmt(x.target)}</span></span></div>
    <div class="gbar"><i style="width:${w}%"></i>${mark !== null ? `<u style="inset-inline-start:${mark}%" title="المفروض نكون هنا النهارده"></u>` : ''}</div><div class="xs ${x.onTrack ? 'muted' : ''}" style="${x.onTrack ? '' : 'color:var(--amber)'}">${x.pct >= 100 && x.metric !== 'noshow' ? 'وصلتوا للهدف 🎉' : x.onTrack ? 'ماشيين صح' : x.metric === 'rating' && x.pct >= 90 ? 'قريبين من الهدف' : x.expected ? `محتاجين ${fmt(Math.max(0, x.expected - x.actual))} عشان نلحق` : 'لسه بعيد عن الهدف'}</div></div>`;
}
CUSTOM_RENDER.goals = async (box) => {
  const month = state.goalMonth || todayStr().slice(0, 7);
  const [g, L] = await Promise.all([api('/goals?month=' + month), lookups()]);
  const val = (metric, uid) => (g.goals.find((x) => x.metric === metric && (x.user_id || null) === (uid || null)) || {}).target || '';
  const docs = L.doctors;
  const months = [0, 1, 2].map((i) => { const d = new Date(todayStr() + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + i - 1); return d.toISOString().slice(0, 7); });
  box.innerHTML = `<div class="row mb"><div class="seg">${months.map((m) => `<a data-m="${m}" class="${m === month ? 'active' : ''}">${repMonth(m, true)}</a>`).join('')}</div></div>
    <div class="grid g21"><form id="gf" class="card"><div class="card-h"><h2>أهداف ${repMonth(month, true)}</h2></div><div class="table-wrap"><table class="goal-t"><thead><tr><th></th>${Object.entries(g.metrics).filter(([k]) => k !== 'collected').map(([, v]) => `<th>${v}</th>`).join('')}</tr></thead><tbody>
      ${[{ id: null, name: 'العيادة كلها' }, ...docs].map((u) => `<tr><td><b class="small">${esc(u.name)}</b></td>${Object.keys(g.metrics).filter((k) => k !== 'collected').map((k) => `<td><input type="number" min="0" step="${k === 'rating' ? '0.1' : '1'}" data-m="${k}" data-u="${u.id || ''}" value="${val(k, u.id)}" placeholder="—"></td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="modal-foot"><button class="btn primary">${ic('check')}حفظ الأهداف</button><button type="button" class="btn ghost" id="gSuggest">اقترح من الشهور اللي فاتت</button></div></form>
    <div class="card"><div class="card-h"><h2>وصلنا لفين</h2></div>${g.goals.length ? `<div class="goals">${g.goals.map((x) => goalBar(x, g)).join('')}</div>` : emptyBox('حط الأهداف وهتظهر هنا وفي الصفحة الرئيسية', 'target')}</div></div>`;
  $$('[data-m]', box.querySelector('.seg')).forEach((a) => (a.onclick = () => { state.goalMonth = a.dataset.m; route(); }));
  $('#gf').onsubmit = async (e) => { e.preventDefault(); const goals = $$('#gf input[data-m]').map((i) => ({ metric: i.dataset.m, user_id: i.dataset.u ? +i.dataset.u : null, target: i.value })); try { await api('/goals', { method: 'PUT', body: { month, goals } }); toast('اتحفظت الأهداف'); route(); } catch (err) { fail(err); } };
  $('#gSuggest').onclick = async () => {
    try {
      const r = await api('/custom-reports/run', { body: { metric: 'revenue', group: 'doctor', from: addDays(todayStr(), -90), to: todayStr() } });
      const v = await api('/custom-reports/run', { body: { metric: 'visits', group: 'doctor', from: addDays(todayStr(), -90), to: todayStr() } });
      const set = (m, u, x) => { const i = $(`#gf input[data-m="${m}"][data-u="${u || ''}"]`); if (i && !i.value) i.value = x; };
      set('revenue', null, Math.round((r.total / 3) * 1.1 / 1000) * 1000); set('visits', null, Math.round((v.total / 3) * 1.1));
      r.rows.forEach((x) => +x.key && set('revenue', +x.key, Math.round((x.value / 3) * 1.1 / 500) * 500));
      v.rows.forEach((x) => set('visits', +x.key, Math.round((x.value / 3) * 1.1)));
      set('noshow', null, 8); set('rating', null, 4.6);
      toast('اقترحنا أهداف أعلى 10% من متوسط آخر 3 شهور. راجعها واحفظ');
    } catch (err) { fail(err); }
  };
};

/* ---------- 12. report builder (Reports > تقرير مخصص) ---------- */
REP_TABS.push(['custom', 'تقرير مخصص', 'sliders'], ['survey', 'رضا المرضى', 'star2']);
const PERIODS = { 7: 'آخر 7 أيام', 30: 'آخر 30 يوم', 90: 'آخر 3 شهور', 365: 'آخر سنة', month: 'الشهر ده', last_month: 'الشهر اللي فات', year: 'السنة دي' };
function periodRange(p) {
  const t = todayStr();
  if (p === 'month') return [t.slice(0, 8) + '01', t];
  if (p === 'last_month') { const d = new Date(t.slice(0, 8) + '01T12:00:00Z'); d.setUTCDate(0); const e = d.toISOString().slice(0, 10); return [e.slice(0, 8) + '01', e]; }
  if (p === 'year') return [t.slice(0, 4) + '-01-01', t];
  return [addDays(t, -(Number(p) || 30) + 1), t];
}
REP.custom = async () => {
  const meta = await api('/custom-reports');
  state.crMeta = meta;
  const cfg = state.crCfg || { metric: 'revenue', group: 'month', period: '365', chart: 'bar', doctor_id: '' };
  state.crCfg = cfg;
  const L = await lookups();
  return `${repHead('', 'اعمل التقرير اللي محتاجه بنفسك واحفظه')}%TABS%
    <div class="grid cr-grid"><div class="card cr-side"><div class="field"><label>عايز تشوف</label><select id="crM">${Object.entries(meta.metrics).map(([k, m]) => `<option value="${k}" ${cfg.metric === k ? 'selected' : ''}>${m.label}</option>`).join('')}</select></div>
      <div class="field"><label>مقسّم حسب</label><select id="crG"></select></div>
      <div class="field"><label>الفترة</label><select id="crP">${Object.entries(PERIODS).map(([k, v]) => `<option value="${k}" ${String(cfg.period) === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label>الطبيب</label><select id="crD">${opts(L.doctors, cfg.doctor_id, (d) => d.name, 'كل الأطباء')}</select></div>
      <div class="field"><label>شكل العرض</label><div class="seg" id="crC">${[['bar', 'أعمدة'], ['line', 'خط'], ['donut', 'دائرة'], ['table', 'جدول']].map(([k, v]) => `<a data-c="${k}" class="${cfg.chart === k ? 'active' : ''}">${v}</a>`).join('')}</div></div>
      <button class="btn primary" id="crSave" style="width:100%">${ic('star2')}احفظ التقرير</button>
      ${meta.saved.length ? `<div class="nav-label" style="color:var(--muted);padding:14px 0 4px">تقاريرك المحفوظة</div><div class="list">${meta.saved.map((s) => `<div><a class="grow small" onclick='loadCr(${JSON.stringify(s.config)})'>${esc(s.name)}</a><button class="btn sm ghost" onclick="delCr(${s.id})">${ic('x')}</button></div>`).join('')}</div>` : ''}</div>
    <div class="card" id="crOut">${emptyBox('جاري التحميل…', 'chart')}</div></div>`;
};
REP_AFTER.custom = () => {
  const meta = state.crMeta; const cfg = state.crCfg;
  const fillGroups = () => { const g = meta.metrics[$('#crM').value].groups; if (!g.includes(cfg.group)) cfg.group = g.includes('month') ? 'month' : g[0]; $('#crG').innerHTML = `<option value="none">بدون تقسيم</option>` + g.map((k) => `<option value="${k}" ${cfg.group === k ? 'selected' : ''}>${meta.groups[k]}</option>`).join(''); };
  fillGroups();
  const run = async () => {
    Object.assign(cfg, { metric: $('#crM').value, group: $('#crG').value, period: $('#crP').value, doctor_id: $('#crD').value });
    const [from, to] = periodRange(cfg.period);
    try { const r = await api('/custom-reports/run', { body: { ...cfg, from, to } }); state.crLast = r; drawCr(r, cfg.chart); } catch (e) { $('#crOut').innerHTML = emptyBox(esc(e.message), 'alert'); }
  };
  $('#crM').onchange = () => { fillGroups(); run(); };
  ['#crG', '#crP', '#crD'].forEach((s) => ($(s).onchange = run));
  $('#crC').onclick = (e) => { const a = e.target.closest('[data-c]'); if (!a) return; cfg.chart = a.dataset.c; $$('#crC a').forEach((x) => x.classList.toggle('active', x === a)); if (state.crLast) drawCr(state.crLast, cfg.chart); };
  $('#crSave').onclick = async () => { const name = prompt('اسم التقرير', `${meta.metrics[cfg.metric].label}${cfg.group !== 'none' ? ' حسب ' + meta.groups[cfg.group] : ''}`); if (!name) return; try { await api('/custom-reports', { body: { name, config: cfg } }); toast('اتحفظ التقرير'); route(); } catch (e) { fail(e); } };
  run();
};
window.loadCr = (c) => { state.crCfg = { ...c, doctor_id: c.doctor_id || '' }; route(); };
window.delCr = async (id) => { try { await api('/custom-reports/' + id, { method: 'DELETE' }); route(); } catch (e) { fail(e); } };
function drawCr(r, chart) {
  const fmt = (v) => (r.money ? money(v, 0) : r.pct ? `<span class="num">${fmtNum(v, 1)}%</span>` : `<span class="num">${fmtNum(v, Number.isInteger(v) ? 0 : 2)}</span>`);
  const fmtPlain = (v) => (r.pct ? fmtNum(v, 1) + '%' : fmtNum(v, 0));
  const ch = r.prev ? Math.round(((r.total - r.prev) / Math.abs(r.prev)) * 100) : null;
  const labels = r.rows.map((x) => (r.group === 'month' ? repMonth(x.label) : r.group === 'day' || r.group === 'week' ? fmtShort(x.label) : x.label));
  let body = '';
  if (!r.rows.length) body = emptyBox('ما فيش بيانات في الفترة دي', 'chart');
  else if (chart === 'table' || r.group === 'none') body = '';
  else if (chart === 'line' && window.lineChart) body = lineChart({ series: [{ name: r.label, color: 'var(--rep-a)', points: r.rows.map((x, i) => ({ x: i, y: x.value, label: `${labels[i]} · ${fmtPlain(x.value)}` })) }], xKind: 'months', xMax: Math.max(1, r.rows.length - 1), height: 260, w: 680, fmtY: fmtPlain, legend: false }).replace(/>(\d+)<\/text>/g, (m, n) => `>${esc(labels[+n] || '')}</text>`);
  else if (chart === 'donut') body = crDonut(r.rows.slice(0, 8), labels, fmtPlain);
  else body = colChart(labels.slice(0, 24).map((l) => ({ label: l, short: l.length > 11 ? l.slice(0, 10) + '…' : l })), [{ name: r.label, color: 'var(--rep-a)', values: r.rows.slice(0, 24).map((x) => x.value) }], { height: 260, fmt: fmtPlain, w: 720 });
  const sum = r.rows.reduce((s, x) => s + x.value, 0); const top = Math.max(1, ...r.rows.map((x) => x.value));
  $('#crOut').innerHTML = `<div class="card-h"><div><h2>${esc(r.label)}${r.groupLabel ? ' حسب ' + esc(r.groupLabel) : ''}</h2><div class="xs muted">${fmtDate(r.from)} ← ${fmtDate(r.to)}</div></div><div style="text-align:end"><div class="cr-total">${fmt(r.total)}</div>${ch !== null ? `<div class="xs" style="color:${ch >= 0 ? 'var(--green)' : 'var(--red)'}">${ch >= 0 ? '▲' : '▼'} <span class="num">${Math.abs(ch)}%</span> عن الفترة اللي قبلها</div>` : ''}</div></div>
    ${body}${r.rows.length && r.group !== 'none' ? `<div class="row between" style="margin-top:12px"><b class="small">التفاصيل</b>${csvBtn('crTable', 'custom-report')}</div>${repTable('crTable', [r.groupLabel, r.label, ...(r.money || r.metric.endsWith('s') || r.metric === 'invoices' || r.metric === 'new_patients' ? ['النسبة'] : [])], r.rows.map((x, i) => `<tr><td>${esc(labels[i])}</td><td>${fmt(x.value)}</td>${r.money || ['visits', 'appointments', 'invoices', 'new_patients', 'service_count', 'expenses'].includes(r.metric) ? `<td><div class="share"><i style="width:${(x.value / top) * 100}%"></i></div><span class="num xs">${sum ? fmtNum((x.value / sum) * 100, 1) : 0}%</span></td>` : ''}</tr>`))}` : ''}`;
}
function crDonut(rows, labels, fmtPlain) {
  const pal = ['var(--rep-a)', 'var(--rep-b)', '#6366f1', '#e11d48', '#16a34a', '#0ea5e9', '#a855f7', '#94a3b8'];
  const tot = rows.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
  let a = -Math.PI / 2; const R = 80, r0 = 50, c = 100;
  const arcs = rows.map((x, i) => { const f = Math.max(0, x.value) / tot; const a2 = a + f * Math.PI * 2; const large = a2 - a > Math.PI ? 1 : 0; const p = (ang, rr) => `${c + rr * Math.cos(ang)},${c + rr * Math.sin(ang)}`; const d = f >= 0.999 ? `M${c},${c - R}A${R},${R} 0 1 1 ${c - 0.01},${c - R}L${c - 0.01},${c - r0}A${r0},${r0} 0 1 0 ${c},${c - r0}Z` : `M${p(a, R)}A${R},${R} 0 ${large} 1 ${p(a2, R)}L${p(a2, r0)}A${r0},${r0} 0 ${large} 0 ${p(a, r0)}Z`; a = a2; return `<path d="${d}" fill="${pal[i]}" stroke="var(--surface)" stroke-width="2"><title>${esc(labels[i])}: ${fmtPlain(x.value)}</title></path>`; }).join('');
  return `<div class="row" style="gap:24px;justify-content:center"><svg viewBox="0 0 200 200" style="width:200px;height:200px">${arcs}</svg><div class="legend-v">${rows.map((x, i) => `<div><i style="background:${pal[i]}"></i>${esc(labels[i])} <b class="num">${fmtNum((x.value / tot) * 100, 0)}%</b></div>`).join('')}</div></div>`;
}

/* ---------- 16. survey: questions and results ---------- */
const Q_TYPES = { nps: 'ترشيح من 0 لـ 10', stars: 'نجوم من 5', choice: 'اختيار', yesno: 'نعم / لا', text: 'رأي مكتوب' };
CUSTOM_RENDER.survey = async (box) => {
  const d = await api('/surveys');
  state.survey = d;
  box.innerHTML = `<div class="grid g21"><div class="card flush"><div class="card-h" style="padding-bottom:14px"><h2>الأسئلة</h2><button class="btn primary sm" onclick="qForm()">${ic('plus')}سؤال</button></div>
    <div class="list" style="padding:0 18px 8px">${d.questions.map((q, i) => `<div class="${q.active ? '' : 'faint'}"><span class="qnum num">${i + 1}</span><div class="grow"><b class="small">${esc(q.text)}</b><div class="xs muted">${Q_TYPES[q.type]}${q.options ? ': ' + q.options.map(esc).join('، ') : ''}${q.active ? '' : ' · موقوف'}</div></div><button class="btn sm ghost" onclick="qForm(${q.id})">${ic('edit')}</button></div>`).join('')}</div></div>
    <div class="card"><div class="card-h"><h2>إزاي بيوصل للمريض؟</h2></div><p class="small muted" style="margin-top:0">بعد الزيارة المريض بيوصله رابط التقييم. بعد ما يختار النجوم بتظهر له الأسئلة دي في نفس الصفحة، وكلها اختيارية.</p><a class="btn sm" href="#/reports/survey">${ic('chart')}شوف النتايج</a></div></div>`;
};
window.qForm = (id) => {
  const q = id ? state.survey.questions.find((x) => x.id === id) : { text: '', type: 'stars', active: 1 };
  modal(`<h2>${id ? 'تعديل سؤال' : 'سؤال جديد'}</h2><form id="qf"><div class="field"><label>السؤال</label><input name="text" value="${esc(q.text)}" required maxlength="160"></div>
    <div class="grid g2" style="gap:10px"><div class="field"><label>نوع الإجابة</label><select name="type">${Object.entries(Q_TYPES).map(([k, v]) => `<option value="${k}" ${q.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div><div class="field"><label>الترتيب</label><input name="sort" type="number" value="${q.sort ?? 99}"></div></div>
    <div class="field" id="qo"><label>الاختيارات (افصل بفاصلة)</label><input name="options" value="${esc((q.options || []).join('، '))}"></div>${id ? `<label class="check"><input type="checkbox" name="active" ${q.active ? 'checked' : ''}>السؤال ظاهر</label>` : ''}
    <div class="modal-foot"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" onclick="closeModal()">إلغاء</button></div></form>`);
  const f = $('#qf'); const sync = () => $('#qo').classList.toggle('hidden', f.type.value !== 'choice'); f.type.onchange = sync; sync();
  f.onsubmit = async (e) => { e.preventDefault(); try { await api('/surveys/questions' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: { text: f.text.value, type: f.type.value, options: f.options.value, sort: f.sort.value, active: f.active ? f.active.checked : true } }); closeModal(); route(); } catch (err) { fail(err); } };
};
REP.survey = async () => {
  const d = await api('/surveys');
  const byId = Object.fromEntries(d.stats.map((s) => [s.id, s]));
  const nps = d.questions.map((q) => byId[q.id]).find((s) => s && s.nps);
  const npsQ = nps && nps.nps;
  const tone = (s) => (s >= 50 ? 'var(--green)' : s >= 0 ? 'var(--amber)' : 'var(--red)');
  const bars = (dist, labels) => { const max = Math.max(1, ...dist.map((x) => x.n ?? x)); return `<div class="sbars">${dist.map((x, i) => `<div><span class="small">${esc(labels ? labels[i] : x.label)}</span><div class="sbar"><i style="width:${((x.n ?? x) / max) * 100}%"></i></div><b class="num small">${x.n ?? x}</b></div>`).join('')}</div>`; };
  return `${repHead('', 'رأي المرضى بعد الزيارة، آخر 3 شهور')}%TABS%
    <div class="grid g4 mb">${kpi('star2', 'brand', 'مؤشر الترشيح (NPS)', npsQ ? `<span class="num">${npsQ.score > 0 ? '+' : ''}${npsQ.score}</span>` : '—', npsQ ? `من <span class="num">${npsQ.n}</span> مريض` : 'لسه ما فيش ردود')}
      ${kpi('heart', 'green', 'مرشحين (9-10)', npsQ ? `<span class="num">${npsQ.promoters}</span>` : '—', npsQ ? `<span class="num">${Math.round((npsQ.promoters / npsQ.n) * 100)}%</span>` : '')}
      ${kpi('alert', 'red', 'مش راضيين (0-6)', npsQ ? `<span class="num">${npsQ.detractors}</span>` : '—', npsQ ? `<span class="num">${Math.round((npsQ.detractors / npsQ.n) * 100)}%</span>` : '')}
      ${kpi('users', 'blue', 'نسبة الرد', d.asked ? `<span class="num">${Math.round((d.responses / d.asked) * 100)}%</span>` : '—', `<span class="num">${d.responses}</span> رد من <span class="num">${d.asked}</span> زيارة`)}</div>
    <div class="grid g2">${d.questions.filter((q) => q.active).map((q) => { const s = byId[q.id] || {}; let inner = '<div class="xs muted">لسه ما فيش ردود</div>';
      if (s.n) {
        if (q.type === 'nps') inner = `<div class="nps-scale">${[...Array(11)].map((_, i) => `<span class="${i >= 9 ? 'p' : i >= 7 ? 'm' : 'd'}">${i}</span>`).join('')}</div>${s.byDoctor && s.byDoctor.length ? `<div class="list" style="margin-top:10px">${s.byDoctor.map((x) => `<div><b class="small grow">${esc(x.doctor)}</b><span class="xs muted"><span class="num">${x.n}</span> رد</span><b class="num" style="color:${tone(x.score)}">${x.score > 0 ? '+' : ''}${x.score}</b></div>`).join('')}</div>` : ''}`;
        if (q.type === 'stars') inner = `<div class="row" style="gap:10px;align-items:baseline"><b class="num" style="font-size:26px">★ ${fmtNum(s.avg, 2)}</b><span class="xs muted">من <span class="num">${s.n}</span> رد</span></div>${bars(s.dist.slice().reverse(), ['5 ★', '4 ★', '3 ★', '2 ★', '1 ★'])}`;
        if (q.type === 'choice' || q.type === 'yesno') inner = bars(s.dist);
        if (q.type === 'text') inner = s.recent && s.recent.length ? `<div class="quotes">${s.recent.slice(0, 6).map((x) => `<blockquote><span data-noi18n>${esc(x.text)}</span><div class="xs muted">${esc(x.patient)} · ${esc(x.doctor)} · ${fmtShort(x.at)}</div></blockquote>`).join('')}</div>` : '<div class="xs muted">ما فيش آراء مكتوبة</div>';
      }
      return `<div class="card"><div class="card-h"><h2>${esc(q.text)}</h2><span class="badge plain"><span class="num">${s.n || 0}</span></span></div>${inner}</div>`; }).join('')}</div>
    <p class="xs muted no-print">مؤشر الترشيح = نسبة اللي اختاروا 9 أو 10 ناقص نسبة اللي اختاروا من 0 لـ 6. فوق +50 ممتاز، وفوق صفر كويس. ${can('admin') ? '<a href="#/custom/survey">عدّل الأسئلة</a>' : ''}</p>`;
};

/* ---------- 18. the doctor's queue ---------- */
routes.queue = async (view) => {
  const L = await lookups();
  const mine = state.me.role === 'doctor';
  const docId = mine ? state.me.id : state.queueDoc || '';
  const d = await api('/queue' + (docId ? '?doctor_id=' + docId : ''));
  const tags = await allTags();
  const tagsOf = (ids) => tags.filter((t) => ids.includes(t.id)).map((t) => tagChip(t)).join('');
  const toMin = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  const nowM = toMin(d.now.slice(11, 16));
  const since = (ts) => (ts ? Math.max(0, nowM - toMin(ts.slice(11, 16))) : 0);
  const current = d.rows.filter((a) => a.status === 'in_visit');
  const waiting = d.rows.filter((a) => a.status === 'arrived').sort((a, b) => (a.called_at || 'z').localeCompare(b.called_at || 'z') || (a.arrived_at || '').localeCompare(b.arrived_at || ''));
  const coming = d.rows.filter((a) => ['booked', 'confirmed'].includes(a.status));
  const done = d.rows.filter((a) => a.status === 'done');
  const noshow = d.rows.filter((a) => a.status === 'no_show');
  const ageOf = (b) => (b ? Math.floor((Date.now() - new Date(b)) / 31557600000) : '');
  const card = (a, kind) => `<div class="q-card ${kind}"><div class="row nowrap" style="gap:12px">${avatar(a.name, 'md')}<div class="grow"><div class="row" style="gap:6px"><b>${esc(a.name)}</b>${a.visits ? '' : '<span class="badge plain b-info">أول زيارة</span>'}${tagsOf(a.tags)}</div>
      <div class="xs muted">${a.queue_no ? `دور <b class="num">${a.queue_no}</b> · ` : ''}<span class="num">${a.start_at.slice(11, 16)}</span> · ${esc(a.service || 'كشف')}${a.gender ? ' · ' + esc(a.gender) : ''}${a.birth_date ? ` · <span class="num">${ageOf(a.birth_date)}</span> سنة` : ''}${!mine && !docId ? ' · ' + esc(a.doctor) : ''}</div>
      ${a.allergies ? `<div class="xs" style="color:var(--red)">${ic('alert')} حساسية: ${esc(a.allergies)}</div>` : ''}${a.chronic ? `<div class="xs muted">${esc(a.chronic)}</div>` : ''}</div>
      ${kind === 'now' ? `<div class="q-timer"><b class="num">${since(a.called_at || a.arrived_at)}</b><span class="xs">دقيقة</span></div>` : kind === 'wait' ? `<div class="q-timer ${since(a.arrived_at) > 20 ? 'late' : ''}"><b class="num">${since(a.arrived_at)}</b><span class="xs">مستني</span></div>` : ''}</div>
    <div class="row" style="gap:6px;margin-top:10px">${kind === 'now' ? `<button class="btn primary sm" onclick="startVisit(${a.id})">${ic('heart')}افتح الكشف</button>` : ''}
      ${kind === 'wait' ? `<button class="btn primary sm" onclick="qCall(${a.id})">${ic('bell')}${a.called_at ? 'نادي تاني' : 'نادي'}</button>${can('doctor', 'admin') ? `<button class="btn sm" onclick="startVisit(${a.id})">${ic('heart')}ابدأ الكشف</button>` : ''}` : ''}
      ${kind === 'coming' ? `<button class="btn sm" onclick="qArrive(${a.id})">${ic('check')}وصل</button>` : ''}
      <a class="btn sm ghost" href="#/patient/${a.patient_id}">${ic('user')}الملف</a></div></div>`;
  view.innerHTML = `${pageHead('دور المرضى النهارده', `${mine ? 'دورك' : docId ? 'دور ' + esc((L.doctors.find((x) => x.id === +docId) || {}).name || '') : 'كل الأطباء'} · بيتحدث لوحده كل 20 ثانية`, `${mine ? '' : `<select id="qDoc" style="width:180px">${opts(L.doctors, docId, (x) => x.name, 'كل الأطباء')}</select>`}<button class="btn" onclick="route()">${ic('clock')}تحديث</button>`)}
    <div class="grid g4 mb">${kpi('users', 'amber', 'مستنيين', `<span class="num">${waiting.length}</span>`, waiting.length ? `أطول انتظار <span class="num">${Math.max(...waiting.map((a) => since(a.arrived_at)))}</span> دقيقة` : '')}${kpi('heart', 'brand', 'عند الطبيب', `<span class="num">${current.length}</span>`)}${kpi('cal', 'blue', 'جايين', `<span class="num">${coming.length}</span>`, coming[0] ? `الجاي <span class="num">${coming[0].start_at.slice(11, 16)}</span>` : '')}${kpi('check', 'green', 'خلصوا', `<span class="num">${done.length}</span>`, d.avgMin ? `متوسط الكشف <span class="num">${d.avgMin}</span> دقيقة` : '')}</div>
    <div class="grid g2 q-grid"><div><h3 class="q-h">عند الطبيب دلوقتي</h3>${current.map((a) => card(a, 'now')).join('') || `<div class="card q-empty">${waiting.length ? 'الغرفة فاضية، نادي المريض اللي عليه الدور' : 'ما فيش حد في الكشف'}</div>`}
      <h3 class="q-h">مستنيين <span class="num">${waiting.length}</span></h3>${waiting.map((a) => card(a, 'wait')).join('') || '<div class="card q-empty">ما فيش حد مستني</div>'}</div>
      <div><h3 class="q-h">جايين النهارده <span class="num">${coming.length}</span></h3>${coming.slice(0, 8).map((a) => card(a, 'coming')).join('') || '<div class="card q-empty">ما فيش مواعيد تانية النهارده</div>'}
      ${done.length || noshow.length ? `<details class="card" style="margin-top:12px"><summary class="small" style="cursor:pointer"><b>خلصوا (<span class="num">${done.length}</span>)${noshow.length ? ` · غابوا (<span class="num">${noshow.length}</span>)` : ''}</b></summary><div class="list" style="margin-top:8px">${[...done, ...noshow].map((a) => `<a href="${a.visit_id ? '#/visit/' + a.visit_id : '#/patient/' + a.patient_id}" style="color:inherit"><span class="num small muted">${a.start_at.slice(11, 16)}</span><b class="small grow">${esc(a.name)}</b>${a.status === 'no_show' ? '<span class="badge b-bad">غاب</span>' : '<span class="badge b-ok">خلص</span>'}</a>`).join('')}</div></details>` : ''}</div></div>`;
  $('#qDoc') && ($('#qDoc').onchange = (e) => { state.queueDoc = e.target.value; route(); });
  clearTimeout(state.queueTimer);
  state.queueTimer = setTimeout(() => { if (location.hash.startsWith('#/queue') && !$('#modal').innerHTML) route(); }, 20000);
};
window.qCall = async (id) => { try { const r = await api(`/appointments/${id}/call`, { method: 'POST' }); toast(`اتنادى دور ${r.queue_no} على شاشة الانتظار`); route(); } catch (e) { fail(e); } };
window.qArrive = async (id) => { try { await api('/appointments/' + id, { method: 'PUT', body: { status: 'arrived' } }); route(); } catch (e) { fail(e); } };

/* ---------- 20. thermal receipt and patient label ---------- */
CUSTOM_RENDER.printing = async (box) => {
  const p = clinicPrefs().print || {};
  const c = { paper: p.paper || '80', qr: p.qr !== false, footer: p.footer || 'شكراً لزيارتكم، نتمنى لكم الصحة', label: p.label || '50x25', labelPhone: p.labelPhone !== false, labelDob: p.labelDob !== false };
  box.innerHTML = `<div class="grid g2"><form class="card" id="prf"><div class="card-h"><h2>${ic('receipt')} الإيصال الحراري</h2></div>
      <div class="field"><label>عرض الورق</label><div class="seg">${['80', '58'].map((w) => `<a data-paper="${w}" class="${c.paper === w ? 'active' : ''}"><span class="num">${w}</span> مم</a>`).join('')}</div></div>
      <label class="check"><input type="checkbox" name="qr" ${c.qr ? 'checked' : ''}>رمز QR بتاع الفاتورة الإلكترونية</label>
      <div class="field"><label>سطر في آخر الإيصال</label><input name="footer" value="${esc(c.footer)}" maxlength="140"></div>
      <div class="card-h" style="margin-top:18px"><h2>${ic('barcode')} ملصق ملف المريض</h2></div>
      <div class="field"><label>مقاس الملصق</label><div class="seg">${['50x25', '40x30', '60x40'].map((w) => `<a data-label="${w}" class="${c.label === w ? 'active' : ''}"><span class="num">${w}</span> مم</a>`).join('')}</div></div>
      <label class="check"><input type="checkbox" name="labelPhone" ${c.labelPhone ? 'checked' : ''}>رقم الجوال</label><label class="check"><input type="checkbox" name="labelDob" ${c.labelDob ? 'checked' : ''}>تاريخ الميلاد</label>
      <div class="modal-foot"><button class="btn primary">حفظ</button></div></form>
    <div class="card"><div class="card-h"><h2>معاينة</h2></div><div class="row" style="gap:20px;align-items:flex-start"><div class="rcpt-prev" id="rcptPrev"></div><div class="label-prev" id="labelPrev"></div></div><p class="xs muted">بيشتغل مع أي طابعة حرارية متعرفة على الجهاز (Xprinter، Epson، Zebra وغيرهم). من شاشة الفاتورة اضغط "إيصال"، ومن ملف المريض "ملصق".</p></div></div>`;
  const f = $('#prf');
  const pv = () => { const cfg = { ...c, qr: f.qr.checked, footer: f.footer.value, labelPhone: f.labelPhone.checked, labelDob: f.labelDob.checked }; $('#rcptPrev').innerHTML = receiptHtml(sampleInvoice(), cfg); $('#rcptPrev').style.width = (cfg.paper === '58' ? 180 : 240) + 'px'; $('#labelPrev').innerHTML = labelHtml({ name: 'سارة أحمد القحطاني', file_no: 5003, phone: '0551234567', birth_date: '1992-04-18' }, cfg); };
  $$('[data-paper]', f).forEach((a) => (a.onclick = () => { c.paper = a.dataset.paper; $$('[data-paper]', f).forEach((x) => x.classList.toggle('active', x === a)); pv(); }));
  $$('[data-label]', f).forEach((a) => (a.onclick = () => { c.label = a.dataset.label; $$('[data-label]', f).forEach((x) => x.classList.toggle('active', x === a)); pv(); }));
  f.oninput = pv; pv();
  f.onsubmit = async (e) => { e.preventDefault(); try { await saveClinicPrefs({ print: { ...c, qr: f.qr.checked, footer: f.footer.value, labelPhone: f.labelPhone.checked, labelDob: f.labelDob.checked } }); toast('اتحفظ'); } catch (err) { fail(err); } };
};
const sampleInvoice = () => ({ invoice_no: 'INV-2026-00123', issued_at: todayStr() + ' 17:42', patient_name: 'سارة أحمد', items: [{ description: 'كشف جلدية', qty: 1, unit_price: 250, line_total: 250 }, { description: 'جلسة تقشير', qty: 1, unit_price: 400, line_total: 400 }], subtotal: 650, discount: 50, vat: 90, total: 690, patient_share: 690, paid: 690, pay_method: 'مدى', clinic: state.clinic, qr_image: '' });
function receiptHtml(i, cfg) {
  const c = i.clinic || state.clinic;
  return `<div class="rcpt"><div class="c"><b style="font-size:1.15em">${esc(c.name)}</b>${c.vat_number ? `<div>${ctry().taxLabel} <span class="num">${esc(c.vat_number)}</span></div>` : ''}${c.phone ? `<div class="num">${esc(c.phone)}</div>` : ''}</div><hr>
    <div class="c"><b>${ctry().code === 'EG' ? 'إيصال' : 'فاتورة ضريبية مبسطة'}</b></div><div class="r"><span>رقم</span><span class="num">${esc(i.invoice_no)}</span></div><div class="r"><span>التاريخ</span><span class="num">${esc(String(i.issued_at).slice(0, 16))}</span></div>${i.patient_name ? `<div class="r"><span>المريض</span><span>${esc(i.patient_name)}</span></div>` : ''}<hr>
    ${(i.items || []).map((x) => `<div>${esc(x.description || x.service_name || '')}</div><div class="r"><span class="num">${x.qty} × ${fmtNum(x.unit_price)}</span><span class="num">${fmtNum(x.line_total)}</span></div>`).join('')}<hr>
    <div class="r"><span>المجموع</span><span class="num">${fmtNum(i.subtotal)}</span></div>${i.discount ? `<div class="r"><span>الخصم</span><span class="num">-${fmtNum(i.discount)}</span></div>` : ''}<div class="r"><span>الضريبة</span><span class="num">${fmtNum(i.vat)}</span></div><div class="r big"><span>الإجمالي</span><span class="num">${fmtNum(i.total)} ر.س</span></div>
    ${i.insurance_share ? `<div class="r"><span>حصة التأمين</span><span class="num">${fmtNum(i.insurance_share)}</span></div><div class="r"><span>حصة المريض</span><span class="num">${fmtNum(i.patient_share)}</span></div>` : ''}<div class="r"><span>المدفوع${i.pay_method ? ' (' + esc(i.pay_method) + ')' : ''}</span><span class="num">${fmtNum(i.paid)}</span></div>
    ${ctry().code === 'EG' ? '' : cfg.qr && i.qr_image ? `<div class="c"><img src="${i.qr_image}" alt="QR" style="width:42mm;height:42mm"></div>` : cfg.qr ? '<div class="c qr-ph">QR</div>' : ''}<hr><div class="c">${esc(cfg.footer || '')}</div></div>`;
}
window.printReceipt = async (id) => {
  const i = await api('/invoices/' + id);
  const cfg = { paper: '80', qr: true, footer: 'شكراً لزيارتكم', ...(clinicPrefs().print || {}) };
  printWindow(`<style>@page { size: ${cfg.paper}mm auto; margin: 2mm; } body { width: ${cfg.paper === '58' ? 54 : 74}mm; margin: 0 auto; }</style>${receiptHtml(i, cfg)}`, 'receipt');
};
/* Code 128 (set B) barcode, drawn as SVG bars. */
const C128 = '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ');
function code128(text, h = 40) {
  const vals = [104, ...[...String(text)].map((ch) => Math.max(0, Math.min(94, ch.charCodeAt(0) - 32)))];
  const check = vals.reduce((s, v, i) => s + v * (i || 1), 0) % 103;
  const seq = [...vals, check, 106].map((v) => C128[v]).join('');
  let x = 10, bars = '';
  [...seq].forEach((w, i) => { const n = +w; if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${n}" height="${h}"/>`; x += n; });
  return `<svg viewBox="0 0 ${x + 10} ${h}" preserveAspectRatio="none" style="width:100%;height:100%" fill="#000">${bars}</svg>`;
}
window.code128 = code128;
function labelHtml(p, cfg) {
  const [w, h] = (cfg.label || '50x25').split('x').map(Number);
  return `<div class="plabel" style="width:${w}mm;height:${h}mm"><b class="pl-name">${esc(p.name)}</b><div class="pl-meta"><span>ملف <b class="num">${p.file_no}</b></span>${cfg.labelDob && p.birth_date ? `<span class="num">${esc(p.birth_date)}</span>` : ''}${cfg.labelPhone && p.phone ? `<span class="num">${esc(p.phone)}</span>` : ''}</div><div class="pl-bar">${code128('P' + p.file_no)}</div></div>`;
}
window.printLabel = (p) => {
  const cfg = { label: '50x25', labelPhone: true, labelDob: true, ...(clinicPrefs().print || {}) };
  const [w, h] = cfg.label.split('x');
  printWindow(`<style>@page { size: ${w}mm ${h}mm; margin: 0; } body { margin: 0; }</style>${labelHtml(p, cfg)}`, 'label');
};
function printWindow(inner, kind) {
  const css = [...document.styleSheets].map((s) => { try { return [...s.cssRules].map((r) => r.cssText).filter((t) => /\.(rcpt|plabel|pl-|qr-ph)/.test(t)).join('\n'); } catch { return ''; } }).join('\n');
  const w = window.open('', '_blank', 'width=420,height=640');
  if (!w) return toast('المتصفح منع النافذة، اسمح بالنوافذ المنبثقة', true);
  w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${kind}</title><style>body { font-family: "IBM Plex Sans Arabic", Tahoma, sans-serif; color: #000; } .num { direction: ltr; unicode-bidi: isolate; } ${css}</style></head><body>${inner}<script>window.onload = () => { setTimeout(() => { window.print(); }, 250); };<\/script></body></html>`);
  w.document.close();
}
const invoiceBeforeWork = routes.invoice;
routes.invoice = async (view, id) => {
  await invoiceBeforeWork(view, id);
  const actions = $('.head .row', view) || $('.head', view);
  if (actions && !$('#rcptBtn')) actions.insertAdjacentHTML('afterbegin', `<button class="btn" id="rcptBtn" onclick="printReceipt(${+id})">${ic('receipt')}إيصال حراري</button>`);
};

/* If the first screen was drawn before these scripts loaded, draw it again with the new pages. */
if (state.me && $('.shell')) { shell(); route(); }
