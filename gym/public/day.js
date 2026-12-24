/* اليوم بتاع المتدرب: كارت «النهارده»، التقرير الأسبوعي، الإنجازات والشارات، لوحة المدرب، والشات */

/* ---------- كارت النهارده في الرئيسية ---------- */
async function todayCard() {
  const t = await api('/member/today'), p = t.profile, tot = t.totals;
  const meals = t.plan_meals.length, ate = t.checks.length;
  const row = (done, ic, label, sub, href) => `<a class="td-row ${done ? 'done' : ''}" href="${href}"><i>${icon(done ? 'check' : ic, 16)}</i><span><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span>${icon('chevron-left', 16)}</a>`;
  return `<section class="card today"><div class="ch"><h2>${icon('sun', 18)} ${L('النهارده', 'Today')}</h2><span class="tag acc">${icon('flame', 13)} <span class="num">${t.streak}</span> ${L('أيام ورا بعض', 'day streak')}</span></div>
    <div class="td-grid">${p ? `<a class="td-ring" href="#/diet">${bigRing(Math.round(tot.kcal), p.kcal, 132)}</a>` : `<a class="td-ring empty" href="#/diet">${icon('ruler', 28)}<b>${L('احسب احتياجك', 'Work out your needs')}</b><small>${L('طولك ووزنك وهدفك، ونعملك نظام أكل', 'Height, weight, goal: we build your plan')}</small></a>`}
      <div class="td-list">
        ${row(t.checked_in, 'scan-line', L('الحضور', 'Check-in'), t.checked_in ? L('سجّلت النهارده', 'Done today') : t.away > 2 ? L(`آخر مرة من ${t.away} أيام`, `Last visit ${t.away} days ago`) : '', '#/')}
        ${row(t.trained, 'dumbbell', L('التمرين', 'Workout'), t.trained ? L('خلّصته 💪', 'Done 💪') : L('أو تمرين سريع 10 دقايق', 'or a quick 10-minute one'), t.trained ? '#/progress' : '#/workouts')}
        ${meals ? row(ate >= meals, 'utensils', L('الوجبات', 'Meals'), L(`<span class="num">${ate}</span> من <span class="num">${meals}</span>`, `<span class="num">${ate}</span> of <span class="num">${meals}</span>`), '#/diet') : ''}
        ${p ? `<div class="td-row ${t.water >= p.water ? 'done' : ''}"><i>${icon(t.water >= p.water ? 'check' : 'droplet', 16)}</i><span><b>${L('المية', 'Water')}</b><small><span class="num">${t.water}</span> / <span class="num">${p.water}</span> ${L('كوباية', 'glasses')}</small></span><button class="ibtn sm" id="cup">${icon('plus', 16)}</button></div>` : ''}
      </div></div>
    <div class="td-foot">${t.next_badge ? `<a href="#/badges" class="td-badge">${icon(t.next_badge.icon, 16)}<span><small>${L('الشارة الجاية', 'Next badge')}: <b>${esc(L(t.next_badge.ar, t.next_badge.en))}</b></small><i><span style="width:${(t.next_badge.have / t.next_badge.need) * 100}%"></span></i></span><em class="num">${t.badges_done}/${t.badges_total}</em></a>` : ''}
      <a href="#/weekly" class="link small">${icon('chart-line', 15)} ${L('تقريري الأسبوعي', 'My weekly report')}</a>${t.unread_chat ? `<a href="#/chat" class="tag warn">${icon('message-circle', 13)} <span class="num">${t.unread_chat}</span> ${L('رسالة', 'new')}</a>` : ''}</div></section>`;
}
function wireToday() { on('#cup', async () => { native.tap(); await api('/member/water', 'POST', { delta: 1 }); route(); }); }

/* ---------- التقرير الأسبوعي ---------- */
async function weeklyPage(memberId) {
  const w = await api(memberId ? `/members/${memberId}/weekly` : '/member/weekly');
  const delta = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
  const vd = delta(w.volume, w.volume_prev), cmp = (v) => (v === null ? '' : `<span class="${v < 0 ? 'down' : ''}"><span class="num">${v > 0 ? '+' : ''}${v}%</span> ${L('عن الأسبوع اللي فات', 'vs last week')}</span>`);
  const good = [w.train_days >= 3 && L('اتمرنت 3 أيام أو أكتر 👏', 'Trained 3+ days 👏'), w.on_target >= 4 && L('أكلك كان مظبوط معظم الأسبوع', 'Your eating was on target most days'), w.prs > 0 && L(`كسرت ${w.prs} رقم قياسي`, `Broke ${w.prs} personal record${w.prs > 1 ? 's' : ''}`), w.water_days >= 4 && L('شربت مية كفاية', 'Drank enough water')].filter(Boolean);
  const next = [w.train_days < 3 && L('حاول توصل 3 تمرينات الأسبوع الجاي، حتى لو تمرين سريع 10 دقايق', 'Aim for 3 workouts next week, even quick 10-minute ones'), w.food_days < 4 && L('سجّل أكلك 4 أيام على الأقل علشان تعرف ماشي صح ولا لأ', 'Log your food at least 4 days to know where you stand'), w.protein_target && w.avg_protein && w.avg_protein < w.protein_target * 0.8 && L(`البروتين قليل: متوسطك ${w.avg_protein} جم والمطلوب ${w.protein_target}`, `Protein is low: ${w.avg_protein} g vs ${w.protein_target} g target`), w.water_days < 3 && L('زوّد المية، خلي معاك زجاجة طول اليوم', 'Drink more water: keep a bottle with you')].filter(Boolean);
  shell(memberId ? 'members' : '', `${memberId ? `<a class="back" href="#/member/${memberId}">${icon('arrow-right', 16)} ${L('رجوع', 'Back')}</a>` : ''}${head(L('التقرير الأسبوعي', 'Weekly report'), `${dateAr(w.from)} – ${dateAr(w.to)}`)}
    <section class="grid g4">${statCard('calendar-check', L('زيارات', 'Visits'), `<span class="num count">${w.visits}</span>`, w.visits_prev ? L(`الأسبوع اللي فات <span class="num">${w.visits_prev}</span>`, `Last week <span class="num">${w.visits_prev}</span>`) : '', w.visits < w.visits_prev ? 'down' : 'flat')}
      ${statCard('dumbbell', L('أيام تمرين', 'Training days'), `<span class="num count">${w.train_days}</span> <em>/ 7</em>`, L(`<span class="num">${w.minutes}</span> دقيقة تمرين`, `<span class="num">${w.minutes}</span> minutes`), 'flat')}
      ${statCard('weight', L('حجم التمرين', 'Volume'), `<span class="num count">${n(w.volume)}</span> <em>${L('كجم', 'kg')}</em>`, cmp(vd), vd < 0 ? 'down' : '')}
      ${statCard(w.weight_change < 0 ? 'trending-down' : 'trending-up', L('الوزن', 'Weight'), `<span class="num">${w.weight_change == null ? '—' : (w.weight_change > 0 ? '+' : '') + w.weight_change}</span> <em>${L('كجم', 'kg')}</em>`, L('التغيّر الأسبوع ده', 'change this week'), 'flat')}</section>
    <section class="grid g21"><div class="card"><div class="ch"><h2>${icon('salad', 18)} ${L('الأكل', 'Food')}</h2><span class="tag acc"><span class="num">${w.on_target}</span> / 7 ${L('على الهدف', 'on target')}</span></div>
        ${bars(w.days.map((d) => ({ label: L(dayName(d.day), tr(dayName(d.day)).slice(0, 3)).replace('ال', ''), value: d.kcal, on: d.on_target })))}
        <div class="kv" style="justify-content:space-around;margin-top:12px"><div><b class="num">${n(w.avg_kcal)}</b><small>${L('متوسط السعرات', 'Avg kcal')}${w.kcal_target ? ` / ${n(w.kcal_target)}` : ''}</small></div><div><b class="num">${w.avg_protein}</b><small>${L('متوسط البروتين', 'Avg protein')}${w.protein_target ? ` / ${w.protein_target}` : ''}</small></div><div><b class="num">${w.water_days}</b><small>${L('أيام مية كاملة', 'Full water days')}</small></div></div></div>
      <div class="card"><div class="ch"><h2>${icon('sparkles', 18)} ${L('الخلاصة', 'Summary')}</h2></div>
        ${good.length ? `<div class="wk-list ok">${good.map((g) => `<p>${icon('circle-check', 16)} ${esc(g)}</p>`).join('')}</div>` : ''}
        ${next.length ? `<small class="muted">${L('للأسبوع الجاي', 'For next week')}</small><div class="wk-list">${next.map((g) => `<p>${icon('target', 16)} ${esc(g)}</p>`).join('')}</div>` : `<p class="muted">${L('أسبوع ممتاز، كمّل كده 🔥', 'Excellent week, keep it up 🔥')}</p>`}
        <div class="kv" style="justify-content:space-around;margin-top:10px"><div><b class="num">${w.streak}</b><small>${L('أيام ورا بعض', 'Day streak')}</small></div><div><b class="num">${w.prs}</b><small>${L('أرقام قياسية', 'Records')}</small></div><div><b class="num">${w.sessions}</b><small>${L('جلسات', 'Sessions')}</small></div></div></div></section>`);
}

/* ---------- الإنجازات والشارات ---------- */
async function badgesPage() {
  const b = await api('/member/badges'), done = b.filter((x) => x.done);
  shell('progress', `${head(L('إنجازاتي', 'My badges'), L(`<span class="num">${done.length}</span> من <span class="num">${b.length}</span> شارة`, `<span class="num">${done.length}</span> of <span class="num">${b.length}</span> badges`))}
    <div class="grid g4 badges">${b.map((x) => `<button class="card badge-c ${x.done ? 'on' : ''}" data-b="${x.key}"><span class="bdg">${icon(x.icon, 26)}</span><b>${esc(L(x.ar, x.en))}</b>${x.done ? `<small class="ok">${icon('check', 13)} ${L('اتفتحت', 'Unlocked')}</small>` : `<i class="bprog"><span style="width:${(x.have / x.need) * 100}%"></span></i><small class="num">${x.have} / ${x.need}</small>`}</button>`).join('')}</div>`);
  on('[data-b]', (el) => { const x = b.find((y) => y.key === el.dataset.b); if (!x.done) return toast(L(`باقي ${x.need - x.have} وتفتحها`, `${x.need - x.have} more to unlock`));
    sheet(`<div class="done-sheet"><div class="done-ic">${icon(x.icon, 40)}</div><h2>${esc(L(x.ar, x.en))}</h2><p class="muted">${esc(state.gym.name)}</p><div class="actions"><button class="btn" id="shareb">${icon('share-2', 16)} ${L('شارك الإنجاز', 'Share it')}</button><button class="btn line" data-x>${L('تمام', 'Done')}</button></div></div>`);
    on('#shareb', () => shareBadge(x)); });
}
// صورة مربعة للإنجاز باسم الصالة، تتشارك على السوشيال أو تتنزل
async function shareBadge(x) {
  const c = Object.assign(document.createElement('canvas'), { width: 1080, height: 1080 }), g = c.getContext('2d');
  const css = getComputedStyle(document.documentElement), acc = css.getPropertyValue('--accent').trim() || '#c8f135';
  const grd = g.createLinearGradient(0, 0, 1080, 1080); grd.addColorStop(0, '#0c0e0d'); grd.addColorStop(1, '#1b2418'); g.fillStyle = grd; g.fillRect(0, 0, 1080, 1080);
  g.fillStyle = acc; g.globalAlpha = 0.12; g.beginPath(); g.arc(540, 470, 330, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
  g.beginPath(); g.arc(540, 470, 190, 0, Math.PI * 2); g.fillStyle = acc; g.fill();
  const img = new Image(); img.src = 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 24 24" fill="none" stroke="#0c0e0d" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[x.icon] || ICONS.medal}</svg>`);
  await img.decode().catch(() => {}); g.drawImage(img, 440, 370, 200, 200);
  g.textAlign = 'center'; g.direction = lang === 'en' ? 'ltr' : 'rtl'; g.fillStyle = '#fff'; g.font = '700 76px Cairo, Tajawal, sans-serif'; g.fillText(L(x.ar, x.en), 540, 790);
  g.fillStyle = 'rgba(255,255,255,.7)'; g.font = '500 44px Cairo, Tajawal, sans-serif'; g.fillText(state.me.name, 540, 860);
  g.fillStyle = acc; g.font = '700 40px Cairo, Tajawal, sans-serif'; g.fillText(state.gym.name, 540, 990);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png')), file = new File([blob], 'badge.png', { type: 'image/png' });
  try { if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], text: `${L(x.ar, x.en)} · ${state.gym.name}` }); } catch { return; }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'badge.png' }); a.click();
}

/* ---------- لوحة المدرب: مين ملتزم ومين محتاج متابعة ---------- */
let boardF = 'all';
async function boardPage() {
  const rows = await api('/coach/board'), owner = state.me.role === 'owner';
  const kinds = { all: () => true, low: (r) => r.score < 45, ok: (r) => r.score >= 45 };
  const dot = (v, good, mid) => (v >= good ? 'ok' : v >= mid ? 'warn' : 'bad');
  shell(owner ? 'board' : 'board', `${head(L('متابعة الالتزام', 'Commitment board'), L('اللي محتاج متابعة بيظهر الأول', 'Those who need attention come first'))}
    <div class="chips">${[['all', L('الكل', 'All')], ['low', L('محتاجين متابعة', 'Need attention')], ['ok', L('ماشيين كويس', 'On track')]].map(([k, l]) => `<button data-bf="${k}" class="${boardF === k ? 'on' : ''}">${l}<span class="num">${rows.filter(kinds[k]).length}</span></button>`).join('')}</div>
    <div class="card"><div class="board-h"><span>${L('المتدرب', 'Trainee')}</span><span>${icon('dumbbell', 14)} ${L('التمرين', 'Training')}</span><span>${icon('salad', 14)} ${L('الأكل', 'Food')}</span><span>${icon('scale', 14)} ${L('الوزن 30 يوم', 'Weight 30d')}</span><span>${L('الالتزام', 'Score')}</span></div>
    <div class="list board">${rows.filter(kinds[boardF]).map((r) => `<a href="#/member/${r.id}" class="board-r"><span>${who(r, r.away >= 99 ? L('ما جاش خالص', 'Never visited') : r.away === 0 ? L('جه النهارده', 'Here today') : L(`آخر زيارة من ${r.away} يوم`, `Last visit ${r.away}d ago`), 40)}</span>
      <span class="bcell ${dot(r.train_days, 3, 1)}"><b class="num">${r.train_days}</b><small>/7</small></span>
      <span class="bcell ${r.has_profile ? dot(r.on_target, 4, 2) : ''}">${r.has_profile ? `<b class="num">${r.food_days}</b><small>/7</small>` : `<small class="muted">${L('مفيش بيانات', 'No data')}</small>`}</span>
      <span class="bcell">${r.weight_30 == null ? '<small class="muted">—</small>' : `<b class="num">${r.weight_30 > 0 ? '+' : ''}${r.weight_30}</b><small>${L('كجم', 'kg')}</small>`}</span>
      <span class="bscore ${r.score < 45 ? 'bad' : r.score < 70 ? 'warn' : 'ok'}"><b class="num">${r.score}</b>${r.unread ? `<i class="badge num">${r.unread}</i>` : ''}</span></a>`).join('') || empty('users', L('مفيش متدربين', 'No trainees'))}</div></div>
    <p class="small muted">${L('الالتزام من 100: التمرين (50)، تسجيل الأكل والالتزام بالسعرات (35)، وآخر زيارة (15).', 'Score out of 100: training (50), food logging and calorie target (35), last visit (15).')}</p>`);
  on('[data-bf]', (b) => { boardF = b.dataset.bf; boardPage(); });
}

/* ---------- الشات بين المتدرب ومدربه ---------- */
let chatT = null;
const hhmm = (s) => { const d = new Date(s.replace(' ', 'T') + 'Z'); return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh' }).format(d); };
async function chatList() {
  const th = await api('/chat');
  if (state.me.role === 'member' && th.length === 1) { location.replace('#/chat/' + th[0].id); return; }
  shell('chat', `${head(L('الرسايل', 'Messages'), '')}<div class="card"><div class="list">${th.map((t) => `<a href="#/chat/${t.id}">${who(t, t.last ? esc((t.last.from_id === state.me.id ? L('أنت: ', 'You: ') : '') + (t.last.body || (t.last.has_audio ? '🎤 ' + L('رسالة صوتية', 'Voice note') : '📷'))) : `<span class="muted">${L('ابدأ المحادثة', 'Start the chat')}</span>`, 44)}${t.unread ? `<i class="badge num">${t.unread}</i>` : t.last ? `<small class="muted">${hhmm(t.last.created_at)}</small>` : ''}</a>`).join('') || empty('message-circle', state.me.role === 'member' ? L('مفيش مدرب متسجّل ليك لسه', 'No coach assigned yet') : L('لسه مفيش رسايل. افتح ملف أي متدرب وابعتله.', 'No messages yet. Open a trainee to message them.'))}</div></div>`);
}
async function chatPage(id) {
  let d = await api('/chat/' + id), last = d.messages.at(-1)?.id || 0;
  const bubble = (m) => msgBubble(m, m.from_id === state.me.id);
  shell('chat', `<div class="chat"><div class="chat-h"><a class="ibtn" href="#/${state.me.role === 'member' ? '' : 'chat'}">${icon('arrow-right', 18)}</a>${who(d.peer, tr(ROLE[d.peer.role]), 40)}${d.peer.role === 'member' ? `<a class="ibtn" href="#/member/${d.peer.id}" title="${L('الملف', 'Profile')}">${icon('user', 18)}</a>` : ''}</div>
    <div class="chat-b" id="cb">${d.messages.map(bubble).join('') || `<p class="muted chat-empty">${state.me.role === 'member' ? L('اسأل مدربك عن أي حاجة، أو ابعتله صورة أكلتك أو فيديو تمرينك', 'Ask your coach anything, or send a photo of your meal') : L('ابعت للمتدرب تشجيع أو تعديل', 'Send your trainee encouragement or a tweak')}</p>`}</div>
    <form class="chat-f" id="cf"><button type="button" class="ibtn" id="cph" title="${L('صورة', 'Photo')}">${icon('camera', 18)}</button><button type="button" class="ibtn mic" id="cmic" title="${L('رسالة صوتية', 'Voice note')}">${icon('mic', 18)}</button><span class="rec" id="crec" hidden><i></i><b class="num">0:00</b><small>${L('بيسجّل… اضغط تاني للإرسال', 'Recording… tap again to send')}</small><button type="button" class="link" id="ccancel">${L('إلغاء', 'Cancel')}</button></span><input id="ct" placeholder="${L('اكتب رسالة…', 'Type a message…')}" autocomplete="off"><button class="btn" title="${L('إرسال', 'Send')}">${icon('send', 17)}</button></form></div>`);
  const box = $('#cb'); box.scrollTop = box.scrollHeight;
  const pull = async () => {
    if (!location.hash.startsWith('#/chat/' + id)) return clearInterval(chatT);
    const r = await api(`/chat/${id}?after=${last}`).catch(() => null);
    if (r?.messages.length) { $('.chat-empty', box)?.remove(); box.insertAdjacentHTML('beforeend', r.messages.map(bubble).join('')); last = r.messages.at(-1).id; box.scrollTop = box.scrollHeight; }
  };
  const send = async (payload) => { try { await api('/chat/' + id, 'POST', payload); native.tap(); await pull(); } catch (e) { toast(e.message); } };
  $('#cf').onsubmit = (e) => { e.preventDefault(); const i = $('#ct'), v = i.value.trim(); if (!v) return; i.value = ''; send({ body: v }); };
  on('#cph', () => { const inp = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' }); inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return; const bmp = await createImageBitmap(f), k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height)), c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); send({ photo: c.toDataURL('image/jpeg', 0.8) }); }; inp.click(); });
  // رسالة صوتية: ضغطة تبدأ التسجيل وضغطة تبعت
  let rec = null;
  on('#cmic', async () => {
    if (rec) return rec.stop();
    try {
      rec = await voiceRecorder((r) => { $('#crec b').textContent = mmss(r); });
      $('#crec').hidden = false; $('#ct').hidden = true; $('#cmic').classList.add('on');
      rec.done.then((v) => { $('#crec').hidden = true; $('#ct').hidden = false; $('#cmic').classList.remove('on'); rec = null; if (v && v.ms > 700) send({ audio: v.data, ms: v.ms }); });
    } catch (e) { rec = null; toast(L('لازم تسمح للتطبيق يستخدم المايك', 'Allow microphone access first')); }
  });
  on('#ccancel', () => { if (rec) { rec.cancel(); } });
  clearInterval(chatT); chatT = setInterval(pull, 4000);
}
const mmss = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
function msgBubble(m, mine) {
  return `<div class="msg ${mine ? 'me' : ''}">${m.has_photo ? `<img src="/api/chat-photo/${m.id}" alt="" loading="lazy">` : ''}${m.has_audio ? `<button type="button" class="vn" data-vn="${m.id}">${icon('circle-play', 26)}<span class="vn-w">${Array.from({ length: 22 }, (_, i) => `<i style="height:${6 + ((i * 37 + m.id * 11) % 17)}px"></i>`).join('')}</span><small class="num">${mmss(m.audio_ms || 0)}</small></button>` : ''}${m.body ? `<p>${esc(m.body)}</p>` : ''}<small>${hhmm(m.created_at)}</small></div>`;
}
/* تسجيل صوت من المايك، بيرجع data URL */
async function voiceRecorder(onTick) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
  const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : {}), parts = [], t0 = Date.now();
  let cancelled = false, resolve;
  const done = new Promise((r) => { resolve = r; });
  const timer = setInterval(() => { const ms = Date.now() - t0; onTick?.(ms); if (ms > 120000) mr.stop(); }, 250);
  mr.ondataavailable = (e) => e.data.size && parts.push(e.data);
  mr.onstop = () => {
    clearInterval(timer); stream.getTracks().forEach((t) => t.stop());
    if (cancelled) return resolve(null);
    const blob = new Blob(parts, { type: (mr.mimeType || type || 'audio/webm').split(';')[0] }), ms = Date.now() - t0, fr = new FileReader();
    fr.onload = () => resolve({ data: fr.result, ms }); fr.readAsDataURL(blob);
  };
  mr.start(250);
  return { done, stop: () => mr.state !== 'inactive' && mr.stop(), cancel: () => { cancelled = true; if (mr.state !== 'inactive') mr.stop(); } };
}
/* تشغيل الرسايل الصوتية */
let vnAudio = null, vnId = null;
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-vn]'); if (!b) return;
  if (vnAudio && vnId === b.dataset.vn && !vnAudio.paused) { vnAudio.pause(); b.classList.remove('play'); return; }
  vnAudio?.pause(); $$('.vn.play').forEach((x) => x.classList.remove('play'));
  vnAudio = new Audio('/api/chat-audio/' + b.dataset.vn); vnId = b.dataset.vn;
  b.classList.add('play'); vnAudio.onended = () => b.classList.remove('play');
  vnAudio.ontimeupdate = () => { const p = vnAudio.currentTime / (vnAudio.duration || 1); b.style.setProperty('--p', Math.min(1, p)); };
  vnAudio.play().catch(() => b.classList.remove('play'));
});
