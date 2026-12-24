import { S, t, h, $, put, ic, av, ch, api, toast, sync, now, span, clockT, dayName, sameDay, dayT, uname, gname, due, dialog, opts, busy, can, stars, ask, SRC, PRI, ST } from './core.js';

const VIEWS = { mine: 'ليا', unassigned: 'من غير مسؤول', open: 'الكل', waiting: 'مستنية', solved: 'اتحلت' };
const O = { placed: ['اتأكد', ''], shipped: ['في الطريق', 'amb'], delivered: ['وصل', 'grn'], exchange: ['بيتستبدل', 'amb'], refunded: ['اترجع', 'gry'], cancelled: ['اتلغى', 'gry'] };
let view, rows = [], counts = {}, cur, mode = 'reply', timer, typing, seq = 0, page = 0, more;
const drafts = new Map();
const viewsOf = () => (can() ? VIEWS : { open: VIEWS.open, waiting: VIEWS.waiting, solved: VIEWS.solved });

export async function open(n, same) {
  view ||= can() && S.me.role === 'agent' ? 'mine' : 'open';
  if (!same || !$('.inbox')) put('#view', h`<div class="inbox"><section class="list"><div class="top"><div class="r sp"><h1>${t('المحادثات')}</h1>${can() && h`<button class="btn sm" data-new>${ic('plus', 17)}${t('تذكرة')}</button>`}</div><div class="q">${ic('search', 18)}<input id="q" type="search" placeholder="${t('اسم أو رقم أو كلمة')}" aria-label="${t('بحث')}"></div><div class="tabs" id="tabs"></div></div><div class="rows" id="rows"></div></section><section class="convo" id="convo"></section><aside class="panel" id="panel"></aside></div>`);
  bind();
  await list();
  if (n) await show(n); else { if (!matchMedia('(max-width:820px)').matches && rows[0] && !$('#q').value) await show(rows[0].number); else { cur = null; none(); } }
  clearInterval(timer); timer = setInterval(() => { drawList(); if (cur) here(); }, 25e3);
}
export function leave() { clearInterval(timer); if (cur) api(`tickets/${cur.number}/here`, { leave: true }).catch(() => {}); cur = null; }
export async function live(d) {
  if (d.customer && d.customer !== cur?.customer_id && !d.ticket) return;
  if (d.here) { if (cur?.id === d.here) here(); return; }
  await list();
  if (cur && (!d.ticket || d.ticket === cur.id)) refresh();
}
const end = () => { const m = $('#msgs'); if (m) m.scrollTop = m.scrollHeight; };
const none = () => { put('#convo', h`<div class="empty">${ic('inbox', 40)}<b>${t('اختار محادثة')}</b></div>`); put('#panel', ''); $('.inbox').classList.remove('has'); };

async function list() {
  const q = $('#q')?.value.trim() || '', my = ++seq;
  if (q.length > 1) { const d = await api(`search?q=${encodeURIComponent(q)}`); if (my !== seq) return; rows = d.tickets; more = false; } else {
    let all = [], d; for (let p = 0; p <= page; p++) { d = await api(`tickets?view=${view}&page=${p}`); all = all.concat(d.rows); } if (my !== seq) return; rows = all; more = d.more; counts = d.counts; sync(d.now); }
  drawList();
}
function drawList() {
  if (!$('#rows')) return;
  put('#tabs', Object.entries(viewsOf()).map(([k, n]) => h`<button data-view="${k}" class="${k === view ? 'on' : ''}">${t(n)}${counts[k] ? ` ${counts[k]}` : ''}</button>`));
  put('#rows', rows.length ? h`${rows.map((r) => h`<a class="row ${cur?.number === r.number ? 'on' : ''}" href="#/inbox/${r.number}" style="color:inherit;text-decoration:none"><span class="who">${av(r.customer, 46)}${ch(r.source, 23)}</span><span class="f1"><span class="r sp"><b class="el">${r.customer}</b><span class="mu s">${span(now() - (r.last?.at || r.updated_at))}</span></span><span class="mu el" style="display:block;font-size:14px;margin:1px 0 6px">${r.last?.kind === 'out' ? h`${t('الرد')}: ` : ''}${r.last?.body || r.subject}</span><span class="r wrap" style="gap:6px">${due(r)}${r.priority === 'urgent' || r.priority === 'high' ? h`<span class="pill ${r.priority === 'urgent' ? 'red' : 'amb'}">${t(PRI[r.priority])}</span>` : ''}</span></span></a>`)}${more && h`<div style="padding:14px;text-align:center"><button class="btn g sm" data-more>${t('عرض أكتر')}</button></div>`}`
    : h`<div class="empty">${ic('circle-check', 34)}<b>${$('#q').value ? t('مفيش نتيجة') : t('مفيش حاجة هنا')}</b><span class="s">${$('#q').value ? t('جرّب اسم أو رقم تاني') : view === 'mine' ? t('خد تذكرة من "من غير مسؤول"') : ''}</span></div>`);
}
async function show(n) {
  if (cur && String(cur.number) !== String(n)) { save(); api(`tickets/${cur.number}/here`, { leave: true }).catch(() => {}); }
  const d = await api(`tickets/${Number(n) || 0}`); mode = d.can_reply && can() ? 'reply' : 'note'; cur = d; sync(d.now);
  $('.inbox').classList.add('has'); $('.shell').classList.add('chat');
  put('#convo', h`<div class="head r sp" id="head"></div><div class="msgs" id="msgs" tabindex="0"></div><div class="comp" id="comp"></div>`);
  drawList(); draw(true); composer(); end(); here();
}
function save() { const x = $('#txt'); if (cur && x) drafts.set(`${cur.number}:${mode}`, x.value); }
async function refresh() {
  if (!cur) return; const n = cur.number, d = await api(`tickets/${n}`).catch(() => null); if (!d || cur?.number !== n) return;
  const was = [cur.status, cur.can_reply, cur.window_open, JSON.stringify(cur.suggestions)].join(); cur = d; draw();
  if ([d.status, d.can_reply, d.window_open, JSON.stringify(d.suggestions)].join() !== was) { save(); composer(); }
}
const who = (m) => (m.user_id ? uname(m.user_id)?.split(' ')[0] : t('رد آلي'));
const EV = {
  status: (v) => t('الحالة بقت: {v}', { v: t(ST[v]?.[0] || v) }), priority: (v) => t('الأهمية بقت: {v}', { v: t(PRI[v] || v) }), assignee: (v) => (v ? t('المسؤول بقى {v}', { v: uname(+v) || '' }) : t('بقت من غير مسؤول')), group: (v) => (v ? t('راحت لفريق {v}', { v: gname(+v) || '' }) : t('بقت من غير فريق')),
  rule: (v) => t('قاعدة اشتغلت: {v}', { v }), rule_failed: (v) => t('قاعدة ما كملتش: {v}', { v }), merged: (v) => t('اتدمجت فيها التذكرة {v}', { v }), late: (v) => t(v === 'reply' ? 'عدّى ميعاد الرد' : 'عدّى ميعاد الحل'), rated: (v) => t('العميل قيّم {v} من 5', { v }),
};
const DL = { queued: 'بتتبعت', sending: 'بتتبعت', sent: 'اتبعتت', delivered: 'وصلت', read: 'اتقرت', failed: 'ما اتبعتتش', unknown: 'مش متأكدين إنها وصلت' };
function bubbles() {
  let last = 0, evs = null; const out = []; // الأحداث اللي ورا بعض في سطر واحد
  for (const m of cur.messages) {
    if (!last || !sameDay(last, m.at)) out.push(h`<div class="day">${dayName(m.at)}</div>`); last = m.at;
    if (m.kind === 'event') { const i = m.body.indexOf(':'), k = m.body.slice(0, i); const s = `${EV[k]?.(m.body.slice(i + 1)) || m.body}${m.user_id ? ` (${who(m)})` : ''}`; if (evs) evs.push(s); else { evs = [s]; const list = evs, at = clockT(m.at); out.push({ toString: () => '', get ev() { return h`<div class="ev">${list.join(' · ')} · ${at}</div>`; } }); } continue; }
    evs = null;
    const img = m.media?.type === 'image', src = `/api/messages/${m.id}/media`;
    out.push(h`<div class="m ${m.kind} ${img ? 'pic' : ''}">${m.kind === 'note' && h`<b class="r s" style="gap:6px">${ic('lock', 14)}${t('ملاحظة للفريق بس')}</b>`}${img ? h`<a href="${src}" target="_blank"><img src="${src}" alt="${t('صورة من العميل')}" loading="lazy"></a>` : m.media ? h`<a href="${src}" target="_blank" class="r" style="color:inherit">${ic('file-text', 18)}${m.media.name || m.body}</a>` : m.body}</div>
      <div class="meta ${m.kind === 'in' ? '' : 'e'}">${m.kind !== 'in' ? `${who(m)} · ` : m.user_id ? `${t('كتبها')} ${who(m)} · ` : ''}${clockT(m.at)}${m.delivery && h` · <span style="${['failed', 'unknown'].includes(m.delivery) ? 'color:var(--red);font-weight:600' : ''}">${t(DL[m.delivery])}${m.error ? `: ${t(m.error)}` : ''}</span>${['failed', 'unknown'].includes(m.delivery) && can() && h`<button class="b" style="color:var(--ac)" data-retry="${m.id}" data-sure="${m.delivery === 'unknown' ? 1 : ''}">${t('ابعتها تاني')}</button>`}`}</div>`);
  }
  return out.map((x) => x.ev || x);
}
function draw(first) {
  const el = $('#msgs'), stick = first || el.scrollHeight - el.scrollTop - el.clientHeight < 80, live = ['new', 'open', 'pending'].includes(cur.status);
  put('#head', h`<div class="r f1"><a class="ib mob" href="#/inbox" aria-label="${t('رجوع')}">${ic('arrow-right', 21, 'flip')}</a><span class="hide-m">${av(cur.customer.name, 46)}</span><div class="f1"><h2 class="el">${cur.customer.name}</h2><div class="mu s r el" style="gap:7px">${ch(cur.source, 21)}<span class="el">${t(SRC[cur.source][1])} · ${t('تذكرة')} ${cur.number} · ${cur.assignee_id ? uname(cur.assignee_id) : t('من غير مسؤول')}</span></div></div></div>
    <div class="r" style="gap:4px"><span class="hide-m">${due(cur)}</span>${can() && cur.status !== 'closed' && h`${!cur.assignee_id && h`<button class="btn g sm" data-take>${ic('user-plus', 17)}${t('خدها ليك')}</button>`}${live ? h`<button class="btn sm" data-st="solved">${ic('circle-check', 17)}${t('اتحلت')}</button>` : h`<button class="btn g sm" data-st="open">${ic('rotate-ccw', 17)}${t('افتحها تاني')}</button>`}<button class="ib" data-menu aria-label="${t('خيارات')}">${ic('ellipsis')}</button>`}<button class="ib only-w" data-panel aria-label="${t('بيانات العميل')}">${ic('info')}</button></div>`);
  put(el, bubbles()); if (stick) end();
  panel(); others(cur.others);
}
function others(l) { let e = $('#oth'); if (!e) { e = document.createElement('div'); e.id = 'oth'; $('#msgs')?.after(e); } put(e, l?.length ? h`<div class="s" style="padding:0 22px 8px;color:var(--amb)">${l.map((o) => t(o.typing ? '{n} بيكتب رد دلوقتي' : '{n} فاتح التذكرة', { n: uname(o.id) })).join(' · ')}</div>` : ''); }
async function here() { if (!cur) return; const n = cur.number, d = await api(`tickets/${n}/here`, { typing: mode === 'reply' && !!$('#txt')?.value.trim() }).catch(() => null); if (d && cur?.number === n) others(d.others); }

function composer() {
  if (cur.merged_number) return put('#comp', h`<div class="box r sp" style="padding:14px">${t('التذكرة دي اتدمجت في {n}', { n: cur.merged_number })}<a class="btn sm" href="#/inbox/${cur.merged_number}">${t('افتحها')}</a></div>`);
  const reply = cur.can_reply && can(), sug = mode === 'reply' && cur.window_open && cur.suggestions.find((s) => s.reply), blocked = mode === 'reply' && !cur.window_open;
  put('#comp', h`${sug && h`<button class="sug" data-sug><span class="r sp s b" style="color:var(--ac);margin-bottom:3px"><span class="r" style="gap:6px">${ic('sparkles', 16)}${t('رد مقترح من مقال')} "${sug.title}"</span><span>${t('استخدمه')}</span></span>${sug.reply}</button>`}
    <div class="box ${mode === 'note' ? 'nt' : ''}"><div class="r" style="padding:0 4px;gap:2px">${reply && h`<button class="ib-t s b" data-mode="reply" style="padding:4px 9px;border-radius:8px;${mode === 'reply' ? 'background:var(--on);color:var(--ac)' : 'color:var(--mut)'}">${t('رد للعميل')}</button>`}<button class="s b" data-mode="note" style="padding:4px 9px;border-radius:8px;${mode === 'note' ? 'background:#f7e3a8;color:#5f4300' : 'color:var(--mut)'}">${t('ملاحظة للفريق')}</button></div>
    ${blocked ? h`<div class="r wrap" style="padding:10px 8px"><span class="f1" style="min-width:220px">${t('عدّى 24 ساعة على آخر رسالة من العميل، وواتساب بيسمح بقالب معتمد بس.')}</span><button class="btn sm" data-tpl>${t('ابعت قالب')}</button></div>` : h`<textarea id="txt" rows="2" placeholder="${mode === 'note' ? t('الفريق بس اللي هيشوفها') : t('اكتب ردك')}" aria-label="${mode === 'note' ? t('ملاحظة للفريق') : t('رد للعميل')}">${drafts.get(`${cur.number}:${mode}`) || ''}</textarea>
    <div class="r sp"><div class="r" style="gap:0">${mode === 'reply' && S.me.macros.length > 0 && h`<button class="ib" data-macros title="${t('ردود جاهزة')}" aria-label="${t('ردود جاهزة')}">${ic('zap')}</button>`}${('webkitSpeechRecognition' in window) && h`<button class="ib" data-mic title="${t('اكتب بصوتك')}" aria-label="${t('اكتب بصوتك')}">${ic('mic')}</button>`}</div>
    <div class="r">${mode === 'reply' && h`<button class="btn g sm" data-send="pending">${t('ابعت واستنى رده')}</button>`}<button class="btn sm" data-send>${mode === 'reply' ? h`${ic('send', 16)}${t('ابعت')}` : t('سجّل')}</button></div></div>`}</div>`);
  grow();
}
const grow = () => { const x = $('#txt'); if (x) { x.style.height = 'auto'; x.style.height = `${Math.min(180, x.scrollHeight)}px`; } };
const name1 = () => cur.customer.name.split(' ')[0];
function insert(s) { const x = $('#txt'); if (!x) return; x.value = x.value.trim() ? `${x.value.trim()}\n${s}` : s; grow(); x.focus(); save(); }
async function send(btn, status) {
  const x = $('#txt'), body = x.value.trim(); if (!body) return x.focus();
  await busy(btn, async () => {
    const seen = cur.messages.filter((m) => ['in', 'out'].includes(m.kind) && !m.auto).reduce((a, m) => Math.max(a, m.id), 0), n = cur.number, md = mode;
    try { const d = await api(`tickets/${n}/${md}`, md === 'note' ? { body } : { body, status, seen }); drafts.delete(`${n}:${md}`); if (cur?.number !== n) return; cur = d; x.value = ''; draw(true); composer(); end(); list(); } catch (e) { if (e.status === 409) await refresh(); throw e; }
  });
}
function panel() {
  const c = cur.customer, o = c.orders[0];
  put('#panel', h`<section><div class="r sp"><h3>${t('العميل')}</h3>${can() && h`<button class="ib" style="width:30px;height:30px" data-editc aria-label="${t('عدّل بيانات العميل')}">${ic('pencil', 16)}</button>`}</div><div class="mu" style="font-size:14px;line-height:2.1">${c.contacts.map((x) => h`<div class="r" style="gap:8px">${ic('phone', 16)}<bdi dir="ltr">+${x.value}</bdi></div>`)}${Object.entries(c.fields).map(([k, v]) => h`<div class="r" style="gap:8px" title="${k}">${ic(/عنوان|address/i.test(k) ? 'map-pin' : 'info', 16)}<span>${/عنوان|address/i.test(k) ? '' : `${k}: `}${v}</span></div>`)}<div class="r" style="gap:8px">${ic('clock', 16)}${t('عميل من')} ${dayT(c.since)}</div></div>${c.note && h`<div class="s" style="background:var(--note);color:#5f4300;border-radius:10px;padding:8px 10px;margin-top:8px">${c.note}</div>`}<a class="btn g sm" style="width:100%;margin-top:12px" href="#/customers/${c.id}">${t('قصة العميل كلها')}</a></section>
    ${o && h`<section class="o"><h3>${t('الطلب')} ${o.ref}</h3>${o.image && h`<img src="${o.image}" alt="${o.title}">`}<b>${o.title}</b><div class="r sp" style="margin-top:4px"><span class="mu">${o.amount}</span><span class="pill ${O[o.status][1]}">${t(O[o.status][0])} ${o.status === 'delivered' ? dayName(o.at) : ''}</span></div>${o.status === 'delivered' && can() && cur.status !== 'closed' && h`<button class="btn g sm" style="width:100%;margin-top:11px" data-ex="${o.id}">${ic('repeat', 17)}${t('ابدأ استبدال')}</button>`}${c.orders.length > 1 && h`<div class="mu s" style="margin-top:8px">${t('طلبات تانية: {n}', { n: c.orders.length - 1 })}</div>`}</section>`}
    <section><h3>${t('التذكرة')}</h3><div class="col" style="gap:9px">${[['assignee_id', 'المسؤول', [[null, t('من غير مسؤول')], ...S.me.users.filter((u) => u.active && u.role !== 'light').map((u) => [u.id, u.name + (u.available ? '' : ` (${t('مش متاح')})`)])]], ['group_id', 'الفريق', [[null, t('من غير فريق')], ...S.me.groups.map((g) => [g.id, g.name])]], ['priority', 'الأهمية', Object.entries(PRI).map(([k, v]) => [k, t(v)])]].map(([k, l, os]) => h`<label class="f"><span class="mu" style="font-weight:500">${t(l)}</span><select data-set="${k}" ${can() && cur.status !== 'closed' ? '' : 'disabled'}>${opts(os, cur[k])}</select></label>`)}
    <div class="r wrap" style="gap:6px">${cur.tags.map((g) => h`<span class="pill">${g}${can() && h`<button data-untag="${g}" aria-label="${t('شيل العلامة')}">${ic('x', 13)}</button>`}</span>`)}${can() && h`<button class="pill gry" data-tag>${ic('plus', 13)}${t('علامة')}</button>`}</div></div></section>
    ${cur.history.length > 0 && h`<section><h3>${t('كلمنا قبل كده')}</h3>${cur.history.map((x) => h`<a class="r sp" style="padding:6px 0;font-size:14px;color:inherit;text-decoration:none" href="#/inbox/${x.number}"><span class="el">${x.subject}</span>${x.rating ? stars(x.rating) : h`<span class="mu s">${dayT(x.created_at)}</span>`}</a>`)}</section>`}`);
}
const patch = (b) => busy(null, async () => { const n = cur.number; await api(`tickets/${n}`, b, 'PATCH'); if (cur?.number === n) await refresh(); list(); });
function menu(btn, items) {
  $('.menu')?.remove(); const m = document.createElement('div'); m.className = 'menu'; put(m, items.map(([i, n], k) => h`<button data-i="${k}">${ic(i, 18)}${n}</button>`)); document.body.append(m);
  const r = btn.getBoundingClientRect(), x = Math.min(innerWidth - m.offsetWidth - 8, Math.max(8, document.dir === 'rtl' ? r.left : r.right - m.offsetWidth)); m.style.left = `${x}px`; m.style.top = `${r.bottom + m.offsetHeight + 8 > innerHeight ? r.top - m.offsetHeight - 6 : r.bottom + 6}px`;
  m.onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) { m.remove(); items[b.dataset.i][2](); } }; setTimeout(() => addEventListener('click', () => m.remove(), { once: true }));
}
export function newTicket(customer) {
  dialog(h`<form><h2>${t('تذكرة من مكالمة أو شكوى')}</h2><div class="seg" id="src"><button type="button" class="on" data-s="phone">${t('مكالمة')}</button><button type="button" data-s="manual">${t('شكوى مسجلة')}</button></div>${customer ? h`<div class="r">${av(customer.name, 38)}<b>${customer.name}</b></div>` : h`<div class="two"><label class="f"><span>${t('اسم العميل')}</span><input name="name" required maxlength="80"></label><label class="f"><span>${t('الموبايل')}</span><input name="phone" inputmode="tel" dir="ltr"></label></div>`}
    <label class="f"><span>${t('المشكلة في سطر')}</span><input name="subject" required maxlength="120"></label><label class="f"><span>${t('التفاصيل')}</span><textarea name="body" rows="4" maxlength="4000"></textarea></label><div class="two"><label class="f"><span>${t('الأهمية')}</span><select name="priority">${opts(Object.entries(PRI).map(([k, v]) => [k, t(v)]), 'normal')}</select></label><label class="f"><span>${t('المسؤول')}</span><select name="assignee_id">${opts([[null, t('توزيع')], ...S.me.users.filter((u) => u.active && u.role !== 'light').map((u) => [u.id, u.name])], S.me.id)}</select></label></div><div class="r"><button class="btn">${t('سجّل التذكرة')}</button><button type="button" class="btn g" data-close>${t('إلغاء')}</button></div></form>`,
  async (f, d) => { const r = await api('tickets', { ...f, source: $('#src .on', d).dataset.s, customer_id: customer?.id }); location.hash = `#/inbox/${r.number}`; toast(t('اتسجلت التذكرة {n}', { n: r.number })); })
    .querySelector('#src').onclick = (e) => { const b = e.target.closest('button'); if (b) [...b.parentNode.children].forEach((x) => x.classList.toggle('on', x === b)); };
}
export function editCustomer(c, done) {
  dialog(h`<form><h2>${t('بيانات العميل')}</h2><label class="f"><span>${t('الاسم')}</span><input name="name" value="${c.name}" required maxlength="80"></label><label class="f"><span>${t('العنوان')}</span><input name="addr" value="${c.fields['العنوان'] || ''}" maxlength="200"></label><label class="f"><span>${t('ملاحظة تظهر للفريق مع كل محادثة')}</span><textarea name="note" rows="3" maxlength="1000">${c.note}</textarea></label><div class="r"><button class="btn">${t('احفظ')}</button><button type="button" class="btn g" data-close>${t('إلغاء')}</button></div></form>`,
    async (f) => { await api(`customers/${c.id}`, { name: f.name, note: f.note, fields: { ...c.fields, العنوان: f.addr } }, 'PATCH'); await done(); });
}
let bound; let deb;
function bind() {
  if (bound) return; bound = true;
  document.addEventListener('click', async (e) => {
    const c = (s) => e.target.closest(s); let b;
    if (!$('.inbox')) return;
    if ((b = c('[data-view]'))) { view = b.dataset.view; page = 0; $('#q').value = ''; await list(); } else if (c('[data-more]')) { page++; list(); } else if (c('[data-new]')) newTicket();
    if (!cur) return;
    if ((b = c('[data-mode]'))) { save(); mode = b.dataset.mode; composer(); $('#txt')?.focus(); } else if ((b = c('[data-send]'))) send(b, b.dataset.send || undefined);
    else if (c('[data-sug]')) insert(cur.suggestions.find((s) => s.reply).reply);
    else if ((b = c('[data-st]'))) patch({ status: b.dataset.st }); else if ((b = c('[data-take]'))) busy(b, async () => { await api(`tickets/${cur.number}/take`, {}); await refresh(); list(); });
    else if ((b = c('[data-retry]'))) { if (!b.dataset.sure || await ask(t('ممكن تكون وصلت للعميل، نبعتها تاني؟'), t('ابعتها تاني'))) busy(b, async () => { await api(`messages/${b.dataset.retry}/retry`, {}); refresh(); }); }
    else if ((b = c('[data-ex]'))) { if (await ask(t('نبدأ استبدال الطلب؟ هتتسجل ملاحظة للفريق على التذكرة.'), t('ابدأ استبدال'))) busy(b, async () => { cur = await api(`tickets/${cur.number}/exchange`, { order_id: +b.dataset.ex }); draw(); list(); }); }
    else if ((b = c('[data-untag]'))) patch({ tags: cur.tags.filter((x) => x !== b.dataset.untag) });
    else if (c('[data-tag]')) dialog(h`<form><h2>${t('علامة جديدة')}</h2><input name="v" required maxlength="40" autofocus><div class="r"><button class="btn">${t('ضيف')}</button></div></form>`, (f) => patch({ tags: [...cur.tags, f.v] }));
    else if (c('[data-panel]')) { e.stopPropagation(); $('#panel').classList.toggle('open'); } else if (c('[data-editc]')) editCustomer(cur.customer, refresh);
    else if ((b = c('[data-macros]'))) menu(b, S.me.macros.map((m) => ['zap', m.name, () => busy(null, async () => { insert(m.body.replaceAll('{الاسم}', name1()).replaceAll('{الموظف}', S.me.name.split(' ')[0])); if (m.actions.length) { cur = await api(`tickets/${cur.number}/macro`, { id: m.id }); draw(); list(); } })]));
    else if ((b = c('[data-menu]'))) menu(b, [cur.status !== 'pending' && ['clock', t('مستنيين العميل'), () => patch({ status: 'pending' })], ['pencil', t('غيّر العنوان'), () => dialog(h`<form><h2>${t('عنوان التذكرة')}</h2><input name="subject" value="${cur.subject}" required maxlength="120"><button class="btn">${t('احفظ')}</button></form>`, (f) => patch(f))], ['merge', t('ادمجها في تذكرة تانية'), () => dialog(h`<form><h2>${t('ادمجها في تذكرة تانية')}</h2><p class="mu">${t('الرسايل بتتنقل، والتذكرة دي بتتقفل. ما ينفعش ترجع فيها.')}</p><label class="f"><span>${t('رقم التذكرة التانية لنفس العميل')}</span><input name="into" inputmode="numeric" required></label><button class="btn">${t('ادمج')}</button></form>`, async (f) => { const r = await api(`tickets/${cur.number}/merge`, { into: +f.into }); location.hash = `#/inbox/${r.number}`; })]].filter(Boolean));
    else if (c('[data-tpl]')) dialog(h`<form><h2>${t('ابعت قالب واتساب')}</h2><p class="mu s">${t('اكتب اسم القالب زي ما هو معتمد عند ميتا. القوالب ليها تكلفة عند واتساب.')}</p><label class="f"><span>${t('اسم القالب')}</span><input name="name" required dir="ltr"></label><label class="f"><span>${t('اللغة')}</span><input name="language" value="ar" dir="ltr"></label><label class="f"><span>${t('بيانات القالب، كل واحدة في سطر')}</span><textarea name="p" rows="3"></textarea></label><button class="btn">${t('ابعت')}</button></form>`, async (f) => { cur = await api(`tickets/${cur.number}/reply`, { template: { name: f.name, language: f.language, params: f.p.split('\n').map((x) => x.trim()).filter(Boolean) } }); draw(true); });
    else if ((b = c('[data-mic]'))) { const r = new window.webkitSpeechRecognition(); r.lang = S.lang === 'en' ? 'en-US' : S.me.company.country === 'EG' ? 'ar-EG' : 'ar-SA'; b.style.color = 'var(--red)'; r.onresult = (x) => insert(x.results[0][0].transcript); r.onerror = () => toast(t('الميكروفون مش متاح'), 1); r.onend = () => { b.style.color = ''; }; r.start(); }
    else if (!c('#panel') && !c('dialog,.menu')) $('#panel')?.classList.remove('open');
  });
  document.addEventListener('change', (e) => { const k = e.target.dataset?.set; if (k && cur) patch({ [k]: k === 'priority' ? e.target.value : +e.target.value || null }); });
  document.addEventListener('input', (e) => { if (e.target.id === 'q') { clearTimeout(deb); deb = setTimeout(() => list().catch((x) => toast(x.message, 1)), 250); } if (e.target.id === 'txt') { grow(); save(); clearTimeout(typing); typing = setTimeout(here, 700); } });
  document.addEventListener('keydown', (e) => { if (e.target.id === 'txt' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send($('[data-send=""]')); } });
}

