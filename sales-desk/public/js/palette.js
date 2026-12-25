import { S, A, $, $$, e, ic, get, modal, can, toast, go } from './core.js';
import { pages } from './app.js';
/** Ctrl+K: jump to any page, company or action by typing. */
let at = 0;
const cmds = () => [...pages().map((n) => [n[2], n[1], '#/' + n[0]]), ...(can('edit') ? [['شركة جديدة', 'plus', 'newCo'], ['مهمة جديدة', 'plus', 'soloTask']] : []), ...(can('deals') ? [['صفقة جديدة', 'plus', 'pickCo']] : []), ...(can('quotes') ? [['عرض سعر جديد', 'file-text', 'pickQuote']] : []), ['شكل السيستم والألوان', 'palette', '#/settings/look'], ['ترتيب ملف الشركة', 'layout', '#/settings/file'], ...(can('settings') ? [['خانات خاصة بينا', 'text-aa', '#/settings/fields'], ['القواعد التلقائية', 'lightning', '#/settings/rules'], ['تحميل ملف', 'upload-simple', '#/settings/import'], ['المحذوف', 'trash', '#/settings/trash']] : []), ['الإعدادات', 'gear', '#/settings'], ['الاختصارات', 'keyboard', 'keys'], ['التنبيهات', 'bell', 'bell'], ...S.views.map((v) => [v.name, 'bookmark-simple', '#/companies?' + new URLSearchParams(JSON.parse(v.query))])];
const item = ([l, i, to], sub) => `<li>${to.startsWith('#') ? `<a href="${e(to)}" data-a="closeGo">` : `<button data-a="${to}">`}${ic(i)}<span class="g"><bdi>${e(l)}</bdi>${sub ? `<span class="sm mut"> ${e(sub)}</span>` : ''}</span>${to.startsWith('#') ? '</a>' : '</button>'}</li>`;
const mark = () => $$('.pal li').forEach((x, i) => { x.classList.toggle('on', i === at); if (i === at) x.scrollIntoView({ block: 'nearest' }); });
A.palette = () => { const d = modal('', ''); d.innerHTML = `<div class="pal"><input data-i="pal" placeholder="اكتب اسم شركة أو صفحة أو أمر" aria-label="بحث" autocomplete="off"><ul>${cmds().slice(0, 12).map((c) => item(c)).join('')}</ul></div>`; at = 0; mark(); $('input', d).focus(); };
let t; addEventListener('input', (ev) => {
  if (ev.target.dataset?.i !== 'pal') return; const v = ev.target.value.trim(), ul = $('.pal ul'), base = cmds().filter((c) => c[0].includes(v)).slice(0, v ? 6 : 12); ul.innerHTML = base.map((c) => item(c)).join(''); at = 0; mark();
  clearTimeout(t); if (v.length > 1) t = setTimeout(async () => { const r = await get('/companies?q=' + encodeURIComponent(v)); if ($('.pal input')?.value.trim() !== v) return; ul.innerHTML = base.map((c) => item(c)).join('') + r.rows.slice(0, 8).map((c) => item([c.name, 'buildings', '#/c/' + c.id], [c.industry, c.main_country].filter(Boolean).join(' · '))).join('') || '<li class="mut" style="padding:12px">مفيش نتايج.</li>'; mark(); }, 200);
});
A.keys = () => modal('الاختصارات', [['Ctrl K', 'بحث وأوامر سريعة'], ['/', 'بحث في الشركات'], ['1 لحد 9', 'نتيجة المكالمة بترتيب الزراير'], ['J', 'الشركة اللي بعدها في القايمة'], ['K', 'الشركة اللي قبلها'], ['C', 'اتصل'], ['N', 'اكتب ملاحظة'], ['?', 'الاختصارات دي']].map(([k, l]) => `<div class="row"><span class="g">${l}</span><kbd>${k}</kbd></div>`).join(''));
addEventListener('keydown', (ev) => {
  if (!S.user) return;
  if ((ev.ctrlKey || ev.metaKey) && ev.code === 'KeyK') { ev.preventDefault(); return A.palette(); }
  if ($('.pal')) { const n = $$('.pal li').length; if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); at = (at + (ev.key === 'ArrowDown' ? 1 : n - 1)) % n; mark(); } else if (ev.key === 'Enter') { ev.preventDefault(); $('.pal li.on')?.firstElementChild?.click(); } return; }
  if ($('dialog') || ev.ctrlKey || ev.metaKey || ev.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  if (ev.key === '?' || ev.key === '؟') { ev.preventDefault(); return A.keys(); }
  const co = $('.hero'); if (!co) return;
  if (/^Digit[1-9]$/.test(ev.code) && !ev.shiftKey) { const b = $$('#res [data-a=out]')[Number(ev.code.slice(5)) - 1]; if (b) { ev.preventDefault(); b.click(); } } else if (ev.code === 'KeyN') { const i = $('[data-f=note] input'); if (i) { ev.preventDefault(); i.focus(); } } else if (ev.code === 'KeyC') $('.acts a[href^="tel:"]')?.click(); else if (ev.code === 'KeyJ' || ev.code === 'KeyK') { const r = $$('.qr[data-a=pickQ]'), i = r.findIndex((x) => x.classList.contains('on')), n = r[i + (ev.code === 'KeyJ' ? 1 : -1)]; if (n) n.click(); }
});
