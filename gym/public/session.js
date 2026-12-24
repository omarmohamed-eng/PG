/* جلسة التمرين الحية: وزن × عدّات لكل جولة، مؤقت راحة، وأرقام قياسية */
const exName = (n) => { const x = exInfo(n); return x ? L(x.ar, x.en) : tr(n); };
const numOf = (s) => { const m = /[\d.]+/.exec(String(s || '')); return m ? +m[0] : ''; };
let restT = null, clockT = null;

async function sessionPage(wid) {
  const d = await api('/member/home'), w = d.workouts.find((x) => x.id === +wid);
  if (!w) { location.hash = '#/workouts'; return; }
  const key = 'gym-session-' + w.id, last = await api('/member/last-sets?names=' + encodeURIComponent(w.exercises.map((e) => e.name).join('|')));
  let S = JSON.parse(localStorage.getItem(key) || 'null');
  if (!S || S.day !== state.today) {
    S = { day: state.today, start: Date.now(), rest: 90, ex: w.exercises.map((e) => {
      const prev = last[e.name], n = Math.max(1, Math.min(8, +numOf(e.sets) || prev?.length || 3));
      return { name: e.name, sets: Array.from({ length: n }, (_, i) => ({ w: prev?.[i]?.weight ?? prev?.at(-1)?.weight ?? numOf(e.weight), r: prev?.[i]?.reps ?? numOf(e.reps) ?? '', done: false })) };
    }) };
  }
  const save = () => localStorage.setItem(key, JSON.stringify(S));
  const doneCount = () => S.ex.reduce((a, e) => a + e.sets.filter((s) => s.done).length, 0), total = () => S.ex.reduce((a, e) => a + e.sets.length, 0);
  const draw = () => {
    shell('workouts', `<a class="back" href="#/workouts">${icon('arrow-right', 16)} ${tr('برنامجي')}</a>
      <section class="sess-head" style="${ph(focusOf(w))}"><div><span class="kick">${L('جلسة تمرين', 'Workout session')}</span><h1>${esc(w.title)}</h1>
        <div class="meta"><span>${icon('clock', 15)} <b class="num" id="clock">0:00</b></span><span>${icon('list-checks', 15)} <b class="num" id="prog">${doneCount()}/${total()}</b> ${L('جولة', 'sets')}</span></div></div>
        <div class="sess-bar"><i style="width:${total() ? doneCount() / total() * 100 : 0}%"></i></div></section>
      ${S.ex.map((e, ei) => { const info = exInfo(e.name), prev = last[e.name]; return `<div class="card sx"><div class="ch"><h2><span class="sx-n num">${ei + 1}</span> ${esc(exName(e.name))}</h2>${info ? `<button class="link small" data-tip="${ei}">${icon('circle-alert', 14)} ${L('الطريقة الصحيحة', 'Form tip')}</button>` : ''}</div>
        ${prev ? `<p class="small muted" style="margin:-6px 0 10px">${L('آخر مرة', 'Last time')}: <span class="num" dir="ltr">${prev.map((p) => `${p.weight}×${p.reps}`).join('  ')}</span></p>` : ''}
        <div class="sx-tip" id="tip${ei}" hidden>${info ? esc(L(info.tipAr, info.tipEn)) : ''}</div>
        <div class="sx-rows"><div class="sx-row sx-h"><span>#</span><span>${L('الوزن (كجم)', 'Weight (kg)')}</span><span>${L('عدّات', 'Reps')}</span><span></span></div>
        ${e.sets.map((s, si) => `<div class="sx-row ${s.done ? 'done' : ''}"><span class="num">${si + 1}</span><input type="number" inputmode="decimal" step="0.5" value="${s.w}" data-w="${ei}:${si}"><input type="number" inputmode="numeric" value="${s.r}" data-r="${ei}:${si}"><button class="sx-ok" data-ok="${ei}:${si}">${icon('check', 18)}</button></div>`).join('')}</div>
        <button class="btn ghost sm" data-add="${ei}" style="margin-top:8px">${icon('plus', 15)} ${L('جولة', 'Set')}</button></div>`; }).join('')}
      <button class="btn big" id="finish">${icon('trophy', 19)} ${L('خلّصت التمرين', 'Finish workout')}</button>
      <button class="link small" id="reset" style="align-self:center;color:var(--muted)">${L('ابدأ من الأول', 'Start over')}</button>
      <div class="rest" id="rest" hidden><div><small>${L('راحة', 'Rest')}</small><b class="num" id="restN">1:30</b></div><button class="ibtn" data-rest="-15">−15</button><button class="ibtn" data-rest="15">+15</button><button class="btn sm" id="skip">${L('كمّل', 'Skip')}</button></div>`);
    $$('[data-w],[data-r]').forEach((i) => { i.oninput = () => { const [a, b] = (i.dataset.w || i.dataset.r).split(':'); S.ex[a].sets[b][i.dataset.w ? 'w' : 'r'] = i.value; save(); }; });
    on('[data-ok]', (b) => { const [a, c] = b.dataset.ok.split(':'), s = S.ex[a].sets[c]; if (!s.done && !(+s.r > 0)) return toast(L('اكتب عدد العدّات', 'Enter the reps')); s.done = !s.done; save(); draw(); if (s.done) { native.tap('MEDIUM'); startRest(); } });
    on('[data-add]', (b) => { const e = S.ex[b.dataset.add], l = e.sets.at(-1) || {}; e.sets.push({ w: l.w ?? '', r: l.r ?? '', done: false }); save(); draw(); });
    on('[data-tip]', (b) => { const t = $('#tip' + b.dataset.tip); t.hidden = !t.hidden; });
    on('[data-rest]', (b) => { restLeft = Math.max(5, restLeft + +b.dataset.rest); S.rest = Math.max(15, S.rest + +b.dataset.rest); save(); tickRest(); });
    on('#skip', () => stopRest());
    on('#reset', () => { if (confirm(L('تمسح الجلسة دي وتبدأ من الأول؟', 'Clear this session and start over?'))) { localStorage.removeItem(key); route(); } });
    on('#finish', finish);
    clearInterval(clockT); const tick = () => { const el = $('#clock'); if (!el) return clearInterval(clockT); const s = Math.floor((Date.now() - S.start) / 1000); el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }; tick(); clockT = setInterval(tick, 1000);
    if (restLeft > 0) { $('#rest').hidden = false; tickRest(); }
  };
  let restLeft = 0;
  const tickRest = () => { const el = $('#restN'); if (el) el.textContent = `${Math.floor(restLeft / 60)}:${String(restLeft % 60).padStart(2, '0')}`; };
  const startRest = () => { restLeft = S.rest; $('#rest').hidden = false; tickRest(); clearInterval(restT); restT = setInterval(() => { restLeft--; tickRest(); if (restLeft <= 0) { stopRest(); beep(); native.ok(); navigator.vibrate?.([200, 100, 200]); toast(L('يلا الجولة الجاية 💪', 'Next set 💪')); } }, 1000); };
  const stopRest = () => { clearInterval(restT); restLeft = 0; const r = $('#rest'); if (r) r.hidden = true; };
  async function finish() {
    const sets = S.ex.flatMap((e) => e.sets.map((s, i) => ({ exercise: e.name, set_no: i + 1, weight: +s.w || 0, reps: +s.r || 0, done: s.done }))).filter((s) => s.done);
    if (!sets.length) return toast(L('علّم على الجولات اللي خلصتها الأول', 'Tick the sets you finished first'));
    try {
      const r = await api('/member/sessions', 'POST', { workout_id: w.id, sets, duration: Math.round((Date.now() - S.start) / 1000) });
      localStorage.removeItem(key); stopRest(); clearInterval(clockT); native.ok();
      history.replaceState(null, '', '#/workouts'); await route();
      sheet(`<div class="done-sheet"><div class="done-ic">${icon('trophy', 40)}</div><h2>${L('عاش يا بطل! 🔥', 'Great work! 🔥')}</h2><p class="muted">${esc(w.title)}</p>
        <div class="kv" style="justify-content:space-around;margin:18px 0"><div><b class="num">${Math.round(r.duration / 60)}</b><small>${L('دقيقة', 'min')}</small></div><div><b class="num">${r.sets}</b><small>${L('جولة', 'sets')}</small></div><div><b class="num">${n(r.volume)}</b><small>${L('كجم إجمالي', 'kg lifted')}</small></div></div>
        ${r.prs.length ? `<div class="pr-box">${icon('medal', 20)}<div><b>${L('رقم قياسي جديد!', 'New personal record!')}</b>${r.prs.map((p) => `<small>${esc(exName(p.exercise))}: <span class="num" dir="ltr">${p.weight} kg × ${p.reps}</span></small>`).join('')}</div></div>` : ''}
        <div class="actions"><a class="btn" href="#/progress" data-x>${L('شوف تقدمك', 'See your progress')}</a><button class="btn line" data-x>${L('تمام', 'Done')}</button></div></div>`);
    } catch (e) { toast(e.message); }
  }
  draw();
}
function beep() { try { const c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain(); o.connect(g); g.connect(c.destination); o.frequency.value = 880; g.gain.setValueAtTime(0.25, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.6); o.start(); o.stop(c.currentTime + 0.6); } catch { /* مفيش صوت */ } }

/* كارت التدريب: الأرقام القياسية، حجم التمرين كل أسبوع، وآخر الجلسات */
function trainingCards(t, canDelete) {
  if (!t.history.length && !t.records.length) return `<div class="card"><div class="ch"><h2>${icon('medal', 18)} ${L('أرقامي القياسية', 'Personal records')}</h2></div>${empty('dumbbell', L('ابدأ تمرين من "برنامجي" وسجّل أوزانك، والأرقام هتظهر هنا', 'Start a workout from "My plan" and log your weights; records show up here'))}</div>`;
  return `<section class="grid g2"><div class="card"><div class="ch"><h2>${icon('medal', 18)} ${L('الأرقام القياسية', 'Personal records')}</h2></div><div class="list">${t.records.slice(0, 8).map((r) => `<div><span><b>${esc(exName(r.exercise))}</b><small class="muted" style="display:block">${dateAr(r.day)} · ${L(`${r.sets} جولة`, `${r.sets} sets`)}</small></span><span style="text-align:end"><b class="num" dir="ltr">${r.weight} kg × ${r.reps}</b><small class="muted" style="display:block">${L('أقصى متوقع', 'Est. 1RM')} <span class="num">${r.e1rm}</span></small></span></div>`).join('')}</div></div>
    <div class="card"><div class="ch"><h2>${icon('chart-column', 18)} ${L('حجم التمرين أسبوعياً (كجم)', 'Weekly volume (kg)')}</h2></div>${bars(t.weekly.map((x, i) => ({ label: i === t.weekly.length - 1 ? tr('الأسبوع ده') : `${+x.to.slice(8)}/${+x.to.slice(5, 7)}`, value: x.volume, on: i === t.weekly.length - 1 })))}</div></section>
    <div class="card"><div class="ch"><h2>${icon('history', 18)} ${L('آخر الجلسات', 'Recent sessions')}</h2></div><div class="list">${t.history.map((s) => `<details class="sess-row"><summary><span><b>${esc(tr(s.title) || L('تمرين', 'Workout'))}</b><small class="muted" style="display:block">${dateAr(s.day)} · <span class="num">${Math.round(s.duration / 60)}</span> ${L('دقيقة', 'min')} · <span class="num">${s.sets}</span> ${L('جولة', 'sets')}</small></span><b class="num">${n(s.volume)} kg</b></summary>
      <div class="sess-detail">${[...new Set(s.detail.map((x) => x.exercise))].map((ex) => `<div><span>${esc(exName(ex))}</span><span class="num" dir="ltr">${s.detail.filter((x) => x.exercise === ex).map((x) => `${x.weight}×${x.reps}`).join('  ')}</span></div>`).join('')}${canDelete ? `<button class="link small" style="color:var(--bad)" data-dels="${s.id}">${icon('trash-2', 13)} ${L('حذف الجلسة', 'Delete session')}</button>` : ''}</div></details>`).join('')}</div></div>`;
}

/* مكتبة التمارين */
let libMuscle = '', libQ = '';
function libraryPage() {
  const list = EXLIB.filter((x, i, a) => a.findIndex((y) => y.en === x.en) === i).filter((x) => (!libMuscle || x.m === libMuscle) && (!libQ || (x.ar + ' ' + x.en).toLowerCase().includes(libQ.toLowerCase())));
  shell('library', `${head(L('مكتبة التمارين', 'Exercise library'), L(`<span class="num">${list.length}</span> تمرين بالطريقة الصحيحة`, `<span class="num">${list.length}</span> exercises with form tips`))}
    <div class="search" style="max-width:420px">${icon('search', 18)}<input id="lq" placeholder="${L('ابحث عن تمرين', 'Search exercises')}" value="${esc(libQ)}"></div>
    <div class="chips"><button data-m="" class="${libMuscle ? '' : 'on'}">${L('الكل', 'All')}</button>${MUSCLES.map(([k, a, e]) => `<button data-m="${k}" class="${libMuscle === k ? 'on' : ''}">${L(a, e)}</button>`).join('')}</div>
    <div class="grid g3">${list.map((x) => `<div class="pcard lib"><div class="pcard-img" style="${ph(x.m === 'shoulders' ? 'shoulders' : x.m)}"><div class="corner"><span class="tag">${esc(L(x.eqAr, x.eqEn))}</span></div><h2>${esc(L(x.ar, x.en))}</h2><small>${esc(L(MUSCLES.find((m) => m[0] === x.m)[1], MUSCLES.find((m) => m[0] === x.m)[2]))}</small></div>
      <div class="pcard-body"><p class="small" style="margin:0;line-height:1.8">${icon('circle-check', 14)} ${esc(L(x.tipAr, x.tipEn))}</p></div></div>`).join('') || `<div class="card">${empty('search', L('مفيش نتايج', 'No results'))}</div>`}</div>`);
  on('[data-m]', (b) => { libMuscle = b.dataset.m; libraryPage(); });
  const q = $('#lq'); q.oninput = () => { libQ = q.value; clearTimeout(q.t); q.t = setTimeout(() => { libraryPage(); const i = $('#lq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
}
