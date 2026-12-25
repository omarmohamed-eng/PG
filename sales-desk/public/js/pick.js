import { S, A, F, $, $$, e, ic, get, modal, pic, opts, toast } from './core.js';
/** Small pieces several pages share: the company picker, an order list, link sharing and @names. */
let go = null;
export const pickCo = (fn, title = 'أنهي شركة؟') => { go = fn; modal(title, '<input data-i="pick" placeholder="اسم الشركة" aria-label="اسم الشركة" autocomplete="off"><div id="picks" style="min-height:220px;margin-top:10px"></div>'); };
let t; addEventListener('input', (ev) => { if (ev.target.dataset?.i !== 'pick') return; clearTimeout(t); t = setTimeout(async () => { const v = ev.target.value.trim(); if (v.length < 2) return; const r = await get('/companies?q=' + encodeURIComponent(v)); if ($('#picks')) $('#picks').innerHTML = r.rows.slice(0, 7).map((c) => `<button class="row" style="width:100%;text-align:start" data-a="picked" data-id="${c.id}"><img src="${pic(c.industry, 1)}" alt="" style="width:42px;height:42px;border-radius:9px"><span class="g"><b><bdi>${e(c.name)}</bdi></b><br><span class="sm mut">${e(c.main_country)}</span></span></button>`).join('') || '<p class="mut">مفيش شركة بالاسم ده.</p>'; }, 250); });
A.picked = async (el) => go(await get('/companies/' + el.dataset.id));

/** A list people reorder with arrows and tick to show or hide. `items` = [key, label], in order. */
export const order = (id, items, hide = [], lock = []) => `<div class="ord" data-ord="${id}">${items.map(([k, l]) => `<div class="ol" data-k="${e(k)}"><input type="checkbox" ${hide.includes(k) ? '' : 'checked'} ${lock.includes(k) ? 'disabled' : ''} aria-label="إظهار ${e(l)}"><span class="g">${e(l)}</span><button type="button" class="ib" data-a="ordUp" aria-label="فوق">${ic('arrow-up')}</button><button type="button" class="ib" data-a="ordDn" aria-label="تحت">${ic('arrow-down')}</button></div>`).join('')}</div>`;
A.ordUp = (el) => { const r = el.closest('.ol'); r.previousElementSibling?.before(r); el.focus(); }; A.ordDn = (el) => { const r = el.closest('.ol'); r.nextElementSibling?.after(r); el.focus(); };
export const readOrder = (id) => { const a = $$(`[data-ord=${id}] .ol`); return { keys: a.map((r) => r.dataset.k), hide: a.filter((r) => !$('input', r).checked).map((r) => r.dataset.k) }; };

export const shareLink = (title, url, text, note = '') => modal(title, `${note ? `<p class="mut" style="margin-bottom:12px">${note}</p>` : ''}<input readonly class="ltr" value="${e(url)}" aria-label="الرابط"><div class="f w" style="margin-top:14px"><button class="b o" data-a="copyBox">${ic('copy')} انسخ الرابط</button>${text ? `<a class="b gr" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text + ' ' + url)}">${ic('whatsapp-logo-f')} واتساب</a>` : ''}<a class="b" target="_blank" rel="noopener" href="${e(url)}">${ic('eye')} شوفه</a></div>`);
A.copyBox = async () => { await navigator.clipboard.writeText($('dialog input').value); toast('الرابط اتنسخ'); };

/* @name suggestions under any box marked data-at */
addEventListener('input', (ev) => {
  const i = ev.target; if (i.dataset?.at === undefined) return; $('.sug')?.remove();
  const m = /@([^\s@]*)$/.exec(i.value.slice(0, i.selectionStart)); if (!m) return;
  const u = S.users.filter((x) => x.active && x.id !== S.user.id && x.name.includes(m[1])).slice(0, 5); if (!u.length) return;
  const d = document.createElement('div'); d.className = 'sug'; d.innerHTML = u.map((x) => `<button type="button" class="b s" data-a="atName" data-v="${e(x.name)}">${e(x.name)}</button>`).join(''); (i.closest('form') || i).after(d); d._i = i;
});
A.atName = (el) => { const i = el.closest('.sug')._i, c = i.selectionStart, h = i.value.slice(0, c).replace(/@[^\s@]*$/, '@' + el.dataset.v + ' '); i.value = h + i.value.slice(c); el.closest('.sug').remove(); i.focus(); i.setSelectionRange(h.length, h.length); };
