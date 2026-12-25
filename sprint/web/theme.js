// Runs before the page is drawn, so the saved look and language are there from the first moment.
const s = (() => {
  try {
    return JSON.parse(localStorage.getItem('sprint.look') || '{}');
  } catch {
    return {};
  }
})();
const d = document.documentElement,
  dark = s.theme === 'dark' || (s.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
d.dataset.look = s.look === 'digitell' ? 'digitell' : 'classic';
d.dataset.theme = dark ? 'dark' : 'light';
d.dataset.dense = s.dense ? '1' : '';
d.dataset.accent = s.accent || '';
d.lang = s.lang || (/^ar/i.test(navigator.language) ? 'ar' : 'en');
d.dir = d.lang === 'ar' ? 'rtl' : 'ltr';
