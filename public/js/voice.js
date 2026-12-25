/* ---------- voice dictation for the visit screen ----------
   Uses the browser's own speech recognition (Chrome, Edge, Safari). Nothing is sent to our server;
   the browser maker's speech service does the recognition. */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const VOICE_SECTIONS = [
  ['complaint', ['الشكوى الرئيسية', 'الشكوى', 'شكوى', 'chief complaint', 'complaint']],
  ['history', ['التاريخ المرضي', 'السوابق المرضية', 'التاريخ', 'history']],
  ['exam', ['الفحص السريري', 'الفحص', 'examination', 'exam']],
  ['diagnosis', ['التشخيص', 'diagnosis']],
  ['plan', ['الخطة العلاجية', 'الخطة', 'التعليمات', 'treatment plan', 'plan']],
  ['rx', ['الروشتة', 'روشتة', 'الوصفة', 'العلاج الدوائي', 'prescription']],
];
const VOICE_FIELD_LABEL = { complaint: 'الشكوى', history: 'التاريخ المرضي', exam: 'الفحص السريري', diagnosis: 'التشخيص', plan: 'الخطة', rx: 'الروشتة' };
const VOICE_PUNCT = '\\s،,.؛:';
let voiceRec = null;

function voiceStart(lang, onText, onEnd) {
  if (!SR) { toast('الإملاء الصوتي غير مدعوم في هذا المتصفح. استخدم Chrome أو Edge أو Safari.', true); return false; }
  voiceStop();
  const rec = new SR();
  rec.lang = lang; rec.continuous = true; rec.interimResults = true;
  let finalText = '';
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finalText += (finalText ? ' ' : '') + e.results[i][0].transcript.trim();
      else interim += e.results[i][0].transcript;
    }
    onText(finalText, interim);
  };
  rec.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { toast('اسمح للبرنامج باستخدام الميكروفون من إعدادات المتصفح', true); rec.wanted = false; }
    else if (e.error === 'network') { toast('الإملاء الصوتي يحتاج اتصال إنترنت', true); rec.wanted = false; }
  };
  // Browsers stop listening after a pause; start again until the doctor presses stop.
  rec.onend = () => {
    if (rec.wanted) { try { rec.start(); return; } catch (err) { /* fall through */ } }
    voiceRec = null;
    if (onEnd) onEnd(finalText);
  };
  rec.wanted = true;
  try { rec.start(); } catch (e) { toast('تعذر تشغيل الميكروفون', true); return false; }
  voiceRec = rec;
  return true;
}
function voiceStop() { if (voiceRec) { voiceRec.wanted = false; try { voiceRec.stop(); } catch (e) { /* already stopped */ } } }

const voiceTrim = (s) => s.replace(new RegExp(`^[${VOICE_PUNCT}]+|[${VOICE_PUNCT}]+$`, 'g'), '');

// Split a dictation into visit sections by the spoken headings ("الشكوى ... الفحص ... التشخيص ...").
function splitDictation(text) {
  const marks = [];
  const lower = text.toLowerCase();
  for (const [field, words] of VOICE_SECTIONS) {
    for (const w of words) {
      const re = new RegExp(`(^|[${VOICE_PUNCT}])${w.replace(/\s+/g, '\\s+')}(?=$|[${VOICE_PUNCT}])`, 'g');
      let m;
      while ((m = re.exec(lower))) marks.push({ field, at: m.index + m[1].length, end: m.index + m[0].length });
    }
  }
  // Longest heading wins where two overlap ("الفحص السريري" over "الفحص").
  marks.sort((a, b) => a.at - b.at || b.end - a.end);
  const clean = [];
  for (const m of marks) if (!clean.length || m.at >= clean[clean.length - 1].end) clean.push(m);
  const out = {};
  const add = (field, s) => { s = voiceTrim(s); if (s) out[field] = out[field] ? out[field] + ' ' + s : s; };
  add('complaint', text.slice(0, clean.length ? clean[0].at : text.length));
  clean.forEach((m, i) => add(m.field, text.slice(m.end, i + 1 < clean.length ? clean[i + 1].at : text.length)));
  return out;
}
// One prescription line per drug: the words "دواء", "ثم" or "then" start the next drug.
const splitDrugs = (s) => s.split(/(?:^|\s)(?:دواء|ثم|then)(?=\s)|[؛;\n]/).map((x) => voiceTrim(x.trim())).filter(Boolean);

function applyDictation(form, parts) {
  for (const [field, text] of Object.entries(parts)) {
    if (field === 'rx') {
      for (const drug of splitDrugs(text)) {
        let row = [...form.querySelectorAll('#rx tr')].find((tr) => !tr.querySelector('[name=drug]').value.trim());
        if (!row) { form.querySelector('#rx').insertAdjacentHTML('beforeend', rxRow({})); row = form.querySelector('#rx tr:last-child'); }
        row.querySelector('[name=drug]').value = drug;
      }
      continue;
    }
    const el = form.elements[field];
    if (!el) continue;
    el.value = field === 'diagnosis' || !el.value.trim() ? text : el.value.trim() + '\n' + text;
    if (field === 'diagnosis') {
      const m = COMMON_DX.find((x) => text.includes(x[1]) || x[1].includes(text));
      if (m) { el.value = m[1]; form.icd10.value = m[0]; }
    }
    el.classList.add('voice-filled');
    setTimeout(() => el.classList.remove('voice-filled'), 1600);
  }
}

const voiceLang = () => localStorage.voiceLang || (EN ? 'en-US' : 'ar-SA');
window.dictateVisit = () => {
  const form = $('#vf');
  modal(`<h2>${ic('mic')}إملاء الكشف بالصوت</h2>
    <p class="muted small" style="margin-top:-8px">تكلم بشكل طبيعي وقل اسم كل جزء قبله، مثل: <b>الشكوى</b> كحة من ثلاثة أيام، <b>الفحص</b> احتقان بالحلق، <b>التشخيص</b> التهاب الحلق، <b>الخطة</b> راحة وسوائل، <b>الروشتة</b> باراسيتامول 500 ثلاث مرات يومياً <b>ثم</b> فيتامين سي.</p>
    <div class="row" style="gap:6px;margin-bottom:10px"><button type="button" class="btn sm ${voiceLang() === 'ar-SA' ? 'primary' : 'ghost'}" data-vl="ar-SA">عربي</button><button type="button" class="btn sm ${voiceLang() === 'en-US' ? 'primary' : 'ghost'}" data-vl="en-US">English</button></div>
    <div class="voice-live" id="vlive"><div class="voice-dot"></div><div id="vtext" class="grow" data-noi18n><span class="muted">جارٍ الاستماع…</span></div></div>
    <div id="vparts" class="voice-parts"></div>
    <div class="modal-foot"><button type="button" class="btn primary" id="vdone">${ic('check')}إضافة للكشف</button><button type="button" class="btn" id="vagain">${ic('mic')}من جديد</button><button type="button" class="btn ghost" id="vcancel">إلغاء</button></div>`);
  let text = '';
  const render = (interim = '') => {
    $('#vtext').innerHTML = text || interim ? `${esc(text)} <span class="muted">${esc(interim)}</span>` : `<span class="muted">${tr('جارٍ الاستماع…')}</span>`;
    const parts = splitDictation(text);
    $('#vparts').innerHTML = Object.entries(parts).map(([f, t]) => `<div><span class="badge b-brand">${VOICE_FIELD_LABEL[f]}</span> <span data-noi18n>${esc(f === 'rx' ? splitDrugs(t).join(' · ') : t)}</span></div>`).join('');
  };
  const listen = () => {
    $('#vlive').classList.add('on');
    voiceStart(voiceLang(), (fin, interim) => { text = fin; render(interim); }, () => { const el = $('#vlive'); if (el) el.classList.remove('on'); });
  };
  $$('[data-vl]').forEach((b) => (b.onclick = () => {
    localStorage.voiceLang = b.dataset.vl;
    $$('[data-vl]').forEach((x) => (x.className = 'btn sm ' + (x === b ? 'primary' : 'ghost')));
    voiceStop(); setTimeout(listen, 300);
  }));
  $('#vagain').onclick = () => { voiceStop(); text = ''; render(); setTimeout(listen, 300); };
  $('#vcancel').onclick = () => { voiceStop(); closeModal(); };
  $('#vdone').onclick = () => {
    voiceStop();
    if (text.trim()) { applyDictation(form, splitDictation(text)); toast('تمت إضافة الإملاء، راجعه قبل الحفظ'); }
    closeModal();
  };
  listen();
};

// A small mic on each text field: dictate straight into that field.
window.addMics = (form) => {
  if (!form || form.querySelector('fieldset[disabled]')) return;
  for (const name of ['complaint', 'history', 'exam', 'diagnosis', 'plan']) {
    const el = form.elements[name];
    const label = el && el.closest('.field') && el.closest('.field').querySelector('label');
    if (!label || label.querySelector('.mic')) continue;
    label.insertAdjacentHTML('beforeend', `<button type="button" class="mic" title="إملاء بالصوت" aria-label="إملاء بالصوت">${ic('mic')}</button>`);
    const btn = label.querySelector('.mic');
    btn.onclick = () => {
      if (btn.classList.contains('on')) { voiceStop(); return; }
      const before = el.value.trim();
      $$('.mic.on').forEach((b) => b.classList.remove('on'));
      const ok = voiceStart(voiceLang(), (fin, interim) => {
        const t = (fin + ' ' + interim).trim();
        el.value = name === 'diagnosis' || !before ? t : before + '\n' + t;
      }, () => btn.classList.remove('on'));
      if (ok) btn.classList.add('on');
    };
  }
};
