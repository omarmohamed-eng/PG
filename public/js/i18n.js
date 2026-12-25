/* Language layer. Arabic is the source language of every screen; when English is chosen,
   text and a few attributes are translated as they enter the page, using the dictionary in en.js.
   Text that is not fully covered by the dictionary (names, clinical notes) is left as typed. */
(function () {
  const LANG = localStorage.getItem('lang') === 'en' ? 'en' : 'ar';
  window.LANG = LANG;
  document.documentElement.lang = LANG;
  document.documentElement.dir = LANG === 'en' ? 'ltr' : 'rtl';
  window.setLang = (l) => { localStorage.setItem('lang', l); location.reload(); };
  window.langSwitch = () => `<div class="langsw" data-noi18n><button type="button" class="${LANG === 'ar' ? 'on' : ''}" onclick="setLang('ar')">العربية</button><button type="button" class="${LANG === 'en' ? 'on' : ''}" onclick="setLang('en')">English</button></div>`;
  // Country words: a clinic in Egypt sees its own currency and local words (موبايل، الرقم القومي) on every
  // screen, in both languages, without each screen knowing about countries.
  const COUNTRY = ['SA', 'EG'].includes(localStorage.getItem('country')) ? localStorage.getItem('country') : 'SA';
  window.COUNTRY = COUNTRY;
  const LOCAL = {
    EG: {
      ar: [['ريال سعودي', 'جنيه مصري'], ['رقم الهوية/الإقامة', 'الرقم القومي'], ['الهوية/الإقامة', 'الرقم القومي'], ['هيئة الزكاة والضريبة والجمارك', 'مصلحة الضرائب'], ['هيئة الزكاة', 'مصلحة الضرائب'],
        ['رقم الجوال', 'رقم الموبايل'], ['الجوال', 'الموبايل'], ['جوال', 'موبايل'], ['ر.س', 'ج.م'], ['ريال', 'جنيه'], ['الهوية', 'الرقم القومي']],
      en: [['SAR', 'EGP'], ['Saudi riyal', 'Egyptian pound'], ['National ID / Iqama', 'National ID']],
    },
  };
  const local = (LOCAL[COUNTRY] || {})[LANG] || [];
  const localize = (t) => { if (!t) return t; for (const [a, b] of local) if (t.includes(a)) t = t.split(a).join(b); return t; };
  window.localize = localize;
  if (LANG !== 'en' && !local.length) { window.tr = (s) => s; return; }

  const dict = LANG === 'en' ? (window.I18N_EN || {}) : {};
  const patterns = LANG === 'en' ? (window.I18N_EN_PATTERNS || []) : [];
  const AR = /[\u0600-\u06FF]/;
  // Arabic letters and marks only: the Arabic comma and question mark end a run.
  const RUN = /[\u0621-\u065F\u0670-\u06D3]+(?:[\s\u0640]+[\u0621-\u065F\u0670-\u06D3]+)*/g;

  // Keys that hold more than Arabic words (a currency mark, a Latin abbreviation) are replaced as plain substrings first.
  const mixed = Object.keys(dict).filter((k) => k.replace(RUN, '').trim() !== '').sort((a, b) => b.length - a.length);

  // Translate one run of Arabic words: the whole run, or else phrase by phrase, and only if every word is covered.
  function run(text) {
    if (dict[text] !== undefined) return dict[text];
    const words = text.split(/\s+/), out = [];
    for (let i = 0; i < words.length;) {
      let hit = 0;
      for (let n = Math.min(6, words.length - i); n > 0; n--) {
        const phrase = words.slice(i, i + n).join(' ');
        if (dict[phrase] !== undefined) { out.push(dict[phrase]); hit = n; break; }
      }
      if (!hit) return text;
      i += hit;
    }
    return out.join(' ');
  }
  function tr(text) {
    if (LANG !== 'en') return localize(text);
    return localize(trEn(text));
  }
  function trEn(text) {
    if (!text || !AR.test(text)) return text;
    const core = text.trim().replace(/\s+/g, ' ');
    const lead = text.match(/^\s*/)[0], tail = text.match(/\s*$/)[0];
    if (dict[core] !== undefined) return lead + dict[core] + tail;
    for (const [re, to] of patterns) if (re.test(core)) return lead + core.replace(re, (...m) => to.replace(/\$(\d)/g, (_, k) => tr(m[k]))) + tail;
    let out = core;
    for (const k of mixed) if (out.includes(k)) out = out.split(k).join(dict[k]);
    return lead + out.replace(RUN, run).replace(/،/g, ',').replace(/؟/g, '?') + tail;
  }
  window.tr = tr;

  const ATTRS = ['placeholder', 'title', 'aria-label', 'data-l'];
  const skip = (el) => el && el.closest && el.closest('[data-noi18n], script, style, textarea');
  // Remember what we wrote, so a translation that still holds Arabic (a name, a note) is not translated again in a loop.
  const wrote = new WeakMap();
  function textNode(n) {
    if (wrote.get(n) === n.nodeValue || skip(n.parentElement)) return;
    const t = tr(n.nodeValue);
    wrote.set(n, t);
    if (t !== n.nodeValue) n.nodeValue = t;
  }
  function element(el) {
    if (!el.closest || el.closest('[data-noi18n]')) return;
    let seen = wrote.get(el);
    for (const a of ATTRS) {
      const v = el.getAttribute && el.getAttribute(a);
      if (!v || (LANG === 'en' && !AR.test(v)) || (seen && seen[a] === v)) continue;
      const t = tr(v);
      if (!seen) wrote.set(el, (seen = {}));
      seen[a] = t;
      if (t !== v) el.setAttribute(a, t);
    }
  }
  function walk(root) {
    if (root.nodeType === 3) return textNode(root);
    if (root.nodeType !== 1) return;
    element(root);
    root.querySelectorAll('[placeholder], [title], [aria-label], [data-l]').forEach(element);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) textNode(n);
  }
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') textNode(m.target);
      else if (m.type === 'attributes') element(m.target);
      else m.addedNodes.forEach(walk);
    }
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  document.addEventListener('DOMContentLoaded', () => { walk(document.body); document.title = tr(document.title); });

  const nativeConfirm = window.confirm.bind(window), nativePrompt = window.prompt.bind(window);
  window.confirm = (m) => nativeConfirm(tr(m));
  window.prompt = (m, d) => nativePrompt(tr(m), d);
})();
