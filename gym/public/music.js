/* موسيقى التمرين: قايمة الصالة وقايمة المدرب (سبوتيفاي/يوتيوب)، قوايم حماسية حسب المود،
   وإيقاع تمرين بنعمله جوه التطبيق (من غير أغاني عليها حقوق) بسرعة تختارها */
const MOODS = [
  { k: 'hype', ar: 'حماس إنجليزي', en: 'English hype', q: 'gym hype workout', icon: 'zap', c: '#c8f135' },
  { k: 'phonk', ar: 'فونك للجيم', en: 'Gym phonk', q: 'gym phonk', icon: 'flame', c: '#ff6b4a' },
  { k: 'rap', ar: 'راب وهيب هوب', en: 'Rap & hip-hop', q: 'workout rap', icon: 'audio-lines', c: '#ffb020' },
  { k: 'rock', ar: 'روك وميتال', en: 'Rock & metal', q: 'workout rock', icon: 'radio', c: '#e24b6c' },
  { k: 'edm', ar: 'إلكترونيك EDM', en: 'EDM', q: 'workout edm', icon: 'sparkles', c: '#7c6cff' },
  { k: 'arabic', ar: 'مهرجانات وعربي حماسي', en: 'Arabic hype', q: 'اغاني حماسية تمرين', icon: 'music', c: '#20c4a5' },
  { k: 'run', ar: 'جري 160 BPM', en: 'Running 160 BPM', q: 'running 160 bpm', icon: 'footprints', c: '#4aa3ff' },
  { k: 'chill', ar: 'هدوء وإطالة', en: 'Cool-down & stretch', q: 'stretching chill', icon: 'moon', c: '#9aa7b4' },
];
const musicLinks = (q) => [
  ['Spotify', `https://open.spotify.com/search/${encodeURIComponent(q)}/playlists`],
  ['YouTube Music', `https://music.youtube.com/search?q=${encodeURIComponent(q)}`],
  ['Anghami', `https://play.anghami.com/search/${encodeURIComponent(q)}`],
];
/* تحويل لينك سبوتيفاي/يوتيوب لـ embed يشتغل جوه الصفحة */
function embedOf(url) {
  if (!url) return null;
  let m = /open\.spotify\.com\/(?:intl-\w+\/)?(playlist|album|track|artist)\/([A-Za-z0-9]+)/.exec(url);
  if (m) return { src: `https://open.spotify.com/embed/${m[1]}/${m[2]}?utm_source=generator&theme=0`, h: 352, kind: 'Spotify' };
  m = /[?&]list=([\w-]+)/.exec(url);
  if (m && /youtube|youtu\.be/.test(url)) return { src: `https://www.youtube.com/embed/videoseries?list=${m[1]}`, h: 220, kind: 'YouTube' };
  m = /(?:youtu\.be\/|v=)([\w-]{11})/.exec(url);
  if (m) return { src: `https://www.youtube.com/embed/${m[1]}`, h: 220, kind: 'YouTube' };
  return { link: url, kind: /anghami/.test(url) ? 'Anghami' : 'SoundCloud' };
}
const embedHtml = (url) => { const e = embedOf(url); if (!e) return ''; return e.src ? `<iframe class="mframe" src="${esc(e.src)}" style="height:${e.h}px" loading="lazy" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" title="${e.kind}"></iframe>` : `<a class="btn line" href="${esc(e.link)}" target="_blank" rel="noopener">${icon('music', 16)} ${L('افتح على', 'Open on')} ${e.kind}</a>`; };

/* ---------- إيقاع التمرين: drum machine بسيط بالـ Web Audio ---------- */
const beat = { ctx: null, on: false, bpm: 128, step: 0, next: 0, timer: null, style: 'drive', vol: 0.7, gain: null };
const BEATS = {
  drive: { ar: 'قوة', en: 'Drive', kick: [0, 4, 8, 12], clap: [4, 12], hat: [2, 6, 10, 14], bass: [0, 3, 6, 8, 11, 14], notes: [41, 41, 44, 39] },
  hiit: { ar: 'هيت سريع', en: 'HIIT', kick: [0, 4, 8, 10, 12], clap: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], bass: [0, 2, 4, 6, 8, 10, 12, 14], notes: [43, 43, 46, 41] },
  trap: { ar: 'تراب تقيل', en: 'Heavy trap', kick: [0, 7, 10], clap: [8], hat: [0, 2, 3, 4, 6, 8, 10, 11, 12, 14, 15], bass: [0, 7, 10], notes: [36, 36, 39, 34] },
  run: { ar: 'جري', en: 'Run', kick: [0, 4, 8, 12], clap: [], hat: [2, 6, 10, 14], bass: [0, 4, 8, 12], notes: [45, 45, 48, 43] },
};
function beatVoice(t, s) {
  const c = beat.ctx, B = BEATS[beat.style], out = beat.gain, bar = Math.floor(beat.step / 16) % 4;
  if (B.kick.includes(s)) { const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12); g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.connect(g).connect(out); o.start(t); o.stop(t + 0.3); }
  const noise = (dur, hp, vol) => { const n = c.createBufferSource(), b = c.createBuffer(1, c.sampleRate * dur, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; n.buffer = b; const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); n.connect(f).connect(g).connect(out); n.start(t); };
  if (B.clap.includes(s)) noise(0.18, 1200, 0.5);
  if (B.hat.includes(s)) noise(0.05, 7000, 0.18);
  if (B.bass.includes(s)) { const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = 440 * 2 ** ((B.notes[bar] - 69) / 12); f.type = 'lowpass'; f.frequency.value = 420; g.gain.setValueAtTime(0.28, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22); o.connect(f).connect(g).connect(out); o.start(t); o.stop(t + 0.25); }
}
function beatLoop() {
  const c = beat.ctx, spb = 60 / beat.bpm / 4;
  while (beat.next < c.currentTime + 0.12) { beatVoice(beat.next, beat.step % 16); beat.next += spb; beat.step++; }
}
function beatToggle(force) {
  const want = force ?? !beat.on;
  if (want && !beat.on) {
    beat.ctx = beat.ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (!beat.gain) { beat.gain = beat.ctx.createGain(); beat.gain.connect(beat.ctx.destination); }
    beat.gain.gain.value = beat.vol; beat.ctx.resume(); beat.next = beat.ctx.currentTime + 0.05; beat.step = 0; beat.on = true; beat.timer = setInterval(beatLoop, 25);
  } else if (!want && beat.on) { clearInterval(beat.timer); beat.on = false; }
  $$('[data-beat]').forEach((b) => b.classList.toggle('on', beat.on));
  beatPill();
}
/* علامة صغيرة ثابتة إن الإيقاع شغال وانت بتتنقل في التطبيق */
function beatPill() {
  let p = $('#beatpill');
  if (!beat.on) { p?.remove(); return; }
  if (!p) { p = document.createElement('button'); p.id = 'beatpill'; p.className = 'beatpill'; p.onclick = () => musicSheet(); document.body.appendChild(p); }
  p.innerHTML = `<span class="eq"><i></i><i></i><i></i></span><b class="num">${beat.bpm}</b><small>BPM</small>`;
}
const beatControls = () => `<div class="beat"><button class="beat-play ${beat.on ? 'on' : ''}" data-beat>${icon('play', 26)}${icon('pause', 26)}</button>
  <div class="beat-body"><b>${L('إيقاع التمرين', 'Workout beat')}</b><small>${L('إيقاع بنعمله جوه التطبيق، يشتغل من غير نت', 'Made in the app, works offline')}</small>
  <div class="seg sm">${Object.entries(BEATS).map(([k, b]) => `<label><input type="radio" name="bstyle" value="${k}" ${beat.style === k ? 'checked' : ''}><span>${L(b.ar, b.en)}</span></label>`).join('')}</div>
  <div class="beat-bpm"><button class="ibtn sm" data-bpm="-4">${icon('minus', 15)}</button><b class="num" id="bpmv">${beat.bpm}</b><small>BPM</small><button class="ibtn sm" data-bpm="4">${icon('plus', 15)}</button><input type="range" min="0" max="100" value="${beat.vol * 100}" id="bvol" aria-label="volume"></div></div></div>`;
function wireBeat(root = document) {
  $$('[data-beat]', root).forEach((b) => { b.onclick = () => beatToggle(); });
  $$('[name=bstyle]', root).forEach((r) => { r.onchange = () => { beat.style = r.value; beat.bpm = { drive: 128, hiit: 150, trap: 140, run: 160 }[r.value]; $('#bpmv', root).textContent = beat.bpm; beatPill(); }; });
  $$('[data-bpm]', root).forEach((b) => { b.onclick = () => { beat.bpm = Math.max(80, Math.min(190, beat.bpm + Number(b.dataset.bpm))); $('#bpmv', root).textContent = beat.bpm; beatPill(); }; });
  const v = $('#bvol', root); if (v) v.oninput = () => { beat.vol = v.value / 100; if (beat.gain) beat.gain.gain.value = beat.vol; };
}
const moodGrid = () => `<div class="moods">${MOODS.map((m) => `<button class="mood" data-mood="${m.k}" style="--mc:${m.c}">${icon(m.icon, 22)}<b>${L(m.ar, m.en)}</b></button>`).join('')}</div>`;
function moodSheet(k) {
  const m = MOODS.find((x) => x.k === k);
  sheet(`<h2>${icon(m.icon, 20)} ${L(m.ar, m.en)}</h2><p class="muted">${L('اختار التطبيق اللي عندك، وهيفتحلك قوايم جاهزة للمود ده', 'Pick your app and it opens ready playlists for this mood')}</p>
    <div class="list">${musicLinks(m.q).map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener"><span class="who"><span class="stat-ic" style="margin:0">${icon('headphones')}</span><b>${n}</b></span>${icon('chevron-left', 18)}</a>`).join('')}</div>
    <div class="actions"><button class="btn line" data-x>${L('إغلاق', 'Close')}</button></div>`);
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-mood]'); if (b) moodSheet(b.dataset.mood); const mu = e.target.closest('[data-music]'); if (mu) musicSheet(); });

async function musicPage() {
  const d = await api('/music'), role = state.me.role, mine = role === 'owner' ? d.gym : role === 'coach' ? d.coach : '';
  shell('music', `${head(L('موسيقى التمرين', 'Workout music'), L('حماس طول التمرين، في الصالة أو في البيت', 'Energy for every session, at the gym or at home'))}
    <section class="music-hero" style="${ph('cross')}"><div><span class="kick">${icon('headphones', 15)} ${L('شغّل وابدأ', 'Press play')}</span><h2>${L('الصوت العالي بيرفع الأداء', 'Loud music, better sets')}</h2></div></section>
    <div class="card">${beatControls()}</div>
    ${d.gym ? `<div class="card"><div class="ch"><h2>${icon('list-music', 18)} ${L('قايمة الصالة', 'Gym playlist')}</h2><small class="muted">${L('اللي بتشتغل في الصالة', 'What plays at the gym')}</small></div>${embedHtml(d.gym)}</div>` : ''}
    ${d.coach && role === 'member' ? `<div class="card"><div class="ch"><h2>${icon('dumbbell', 18)} ${L('قايمة مدربك', "Your coach's playlist")}</h2><small class="muted">${esc(d.coach_name)}</small></div>${embedHtml(d.coach)}</div>` : ''}
    <div class="ch" style="margin:4px 0 -4px"><h2>${L('اختار المود', 'Pick a mood')}</h2></div>${moodGrid()}
    ${role !== 'member' ? `<div class="card"><div class="ch"><h2>${icon('link', 18)} ${role === 'owner' ? L('قايمة الصالة للأعضاء', 'Gym playlist for members') : L('قايمتك لمتدربينك', 'Your playlist for trainees')}</h2></div>
      <p class="muted small">${L('حط لينك قايمة من سبوتيفاي أو يوتيوب أو أنغامي، وهتظهر لكل ', 'Paste a Spotify, YouTube or Anghami playlist link and it shows to all ')}${role === 'owner' ? L('الأعضاء', 'members') : L('متدربينك', 'your trainees')}</p>
      <form id="plf" class="row" style="gap:8px"><input id="plu" dir="ltr" placeholder="https://open.spotify.com/playlist/…" value="${esc(mine)}" style="flex:1"><button class="btn">${L('حفظ', 'Save')}</button></form></div>` : ''}
    <p class="small muted" style="text-align:center">${L('الأغاني بتشتغل من سبوتيفاي ويوتيوب وأنغامي بحساب كل واحد، والإيقاع بنعمله إحنا', 'Songs play from Spotify, YouTube and Anghami with your own account. The beat is made by the app.')}</p>`);
  wireBeat();
  const f = $('#plf'); if (f) f.onsubmit = (e) => { e.preventDefault(); act(() => api('/music', 'PUT', { url: $('#plu').value.trim() }), 'اتحفظت القايمة'); };
}
/* شيت سريع من جوه التمرين */
async function musicSheet() {
  const d = await api('/music').catch(() => ({}));
  const url = d.coach && state.me.role === 'member' ? d.coach : d.gym;
  const el = sheet(`<h2>${icon('headphones', 20)} ${L('موسيقى', 'Music')}</h2>${beatControls()}${url ? embedHtml(url) : ''}${moodGrid()}<div class="actions"><a class="btn line" href="#/music">${L('صفحة الموسيقى', 'Music page')}</a><button class="btn line" data-x>${L('إغلاق', 'Close')}</button></div>`);
  wireBeat(el);
}
