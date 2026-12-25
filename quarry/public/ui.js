import I from './icons.js';
export const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const ic = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n] || ''}</svg>`;
export const latin = (v) => String(v ?? '').replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 0x660).replace(/٫/g, '.').replace(/[٬,]/g, '');
export const n = (v, d = 0) => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: d });
// المبالغ جاية بالقرش
export const egp = (v) => { const x = (v || 0) / 100; return x.toLocaleString('en-US', { maximumFractionDigits: Number.isInteger(x) ? 0 : 2, minimumFractionDigits: Number.isInteger(x) ? 0 : 2 }); };
export const egp0 = (v) => n((v || 0) / 100);
export const unit = (u) => (u === 'ton' ? 'طن' : 'متر');
export const PAY = { cash: 'كاش', bank: 'بنك', wallet: 'محفظة', credit: 'آجل' };
// نفس الملف بيتقدم من /sa/ بالمصطلحات السعودية
export const SA = new URL(import.meta.url).pathname.startsWith('/sa/'), TZ = SA ? 'Asia/Riyadh' : 'Africa/Cairo';
export function useCountry(c) { if ((c === 'SA') === SA) return false; try { localStorage.setItem('metr-country', c); if (localStorage.getItem('metr-country') !== c) return false; } catch { return false; } location.reload(); return true; }
const df = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }), ds = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'UTC', day: 'numeric', month: 'short' }), tf = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
export const longDay = (d) => df.format(new Date(`${d}T12:00:00Z`)), shortDay = (d) => (d ? ds.format(new Date(`${d}T12:00:00Z`)) : ''), time = (at) => tf.format(new Date(at)).replace(/\s/g, '\u00a0');
export const cairoDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
export const addDays = (day, k) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
export class Offline extends Error {}
export async function api(path, body, method) {
  let r;
  try { r = await fetch(`/api${path}`, body !== undefined || method ? { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) } : undefined); } catch { throw new Offline('مفيش نت دلوقتي'); }
  const j = await r.json().catch(() => null);
  if (!r.ok) { const e = new Error(j?.error || 'السيرفر مش بيرد، جرّب تاني'); e.status = r.status; if (!j || r.status === 502 || r.status === 503 || r.status === 504) throw Object.assign(new Offline(e.message), { status: r.status }); throw e; }
  return j;
}
let tt; export function toast(m, err) { $('#toast').innerHTML = `<div class="${err ? 'e' : ''}">${esc(m)}</div>`; clearTimeout(tt); tt = setTimeout(() => { $('#toast').innerHTML = ''; }, err ? 5000 : 2800); }
let back; export function closeModal() { $('#modal').innerHTML = ''; document.body.style.overflow = ''; back?.focus?.(); back = null; }
export function modal(title, html, wide) {
  back = back || document.activeElement;
  $('#modal').innerHTML = `<div class="mod ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="row sp noprint" style="margin-bottom:14px"><h2>${esc(title)}</h2><button class="icb" data-x aria-label="إغلاق">${ic('x', 22)}</button></div>${html}</div>`;
  document.body.style.overflow = 'hidden'; $('[data-x]', $('#modal')).onclick = closeModal; return $('.mod');
}
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });
addEventListener('keydown', (e) => { const m = $('.mod'); if (!m) return; if (e.key === 'Escape') closeModal(); if (e.key === 'Tab') { const f = $$('button,input,select,textarea,a[href]', m).filter((x) => !x.disabled && x.offsetParent); if (e.shiftKey && document.activeElement === f[0]) { f.at(-1).focus(); e.preventDefault(); } else if (!e.shiftKey && document.activeElement === f.at(-1)) { f[0].focus(); e.preventDefault(); } } });
export function field(f) {
  const a = `class="in" name="${f.k}" ${f.req ? 'required' : ''} ${f.id ? `id="${f.id}"` : ''}`;
  if (f.type === 'check') return `<label class="ck ${f.w ? 'w' : ''}"><input type="checkbox" name="${f.k}" ${f.v ? 'checked' : ''}>${esc(f.l)}</label>`;
  const inp = f.opts ? `<select ${a}>${f.ph ? `<option value="">${esc(f.ph)}</option>` : ''}${f.opts.map(([v, l]) => `<option value="${esc(v)}" ${String(f.v ?? '') === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`
    : f.type === 'area' ? `<textarea ${a}>${esc(f.v)}</textarea>`
      : `<input ${a} type="${f.type === 'num' ? 'text' : f.type || 'text'}" ${f.type === 'num' ? 'inputmode="decimal"' : ''} value="${esc(f.v)}" placeholder="${esc(f.ph)}" autocomplete="${f.ac || 'off'}">`;
  return `<label class="f ${f.w ? 'w' : ''}" ${f.wrap ? `data-w="${f.wrap}"` : ''}><span>${esc(f.l)}</span>${inp}${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</label>`;
}
export const values = (form) => Object.fromEntries($$('[name]', form).map((e) => [e.name, e.type === 'checkbox' ? e.checked : e.value]));
export async function busy(btn, fn) { if (btn?.disabled) return; if (btn) btn.disabled = true; try { return await fn(); } catch (e) { toast(e.message, true); } finally { if (btn) btn.disabled = false; } }
export function form(title, fields, save, o = {}) {
  const m = modal(title, `<form class="form" novalidate>${fields.map(field).join('')}<div class="w row" style="margin-top:4px"><button class="btn g">${esc(o.btn || 'احفظ')}</button>${o.extra || ''}</div></form>`), f = $('form', m);
  f.onsubmit = (e) => { e.preventDefault(); busy($('button.btn', f), async () => { const r = await save(values(f)); if (r === false) return; closeModal(); toast(o.done || 'اتحفظ'); o.after?.(r); }); };
  $('.in', f)?.focus(); o.ready?.(f); return f;
}
export const askVoid = (title, path, after) => form(title, [{ k: 'reason', l: 'سبب الإلغاء', w: 1, req: 1, hint: 'السبب بيتسجل باسمك، والمبلغ بيرجع بقيد عكسي' }], (v) => api(path, v), { btn: 'ألغيه', done: 'اتلغى', after });
// cols: [label, fn(row) -> html, 'n' للأرقام, 'w' لسطر كامل على الموبايل]
export const table = (cols, rows, o = {}) => (rows.length ? `<div class="tw"><table class="r"><thead><tr>${cols.map((c) => `<th class="${c[2] === 'n' ? 'n' : ''}">${esc(c[0])}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr class="${o.click ? 'click' : ''} ${o.cls?.(r) || ''}" ${o.click ? `data-i="${i}" tabindex="0"` : ''}>${cols.map((c) => `<td class="${c[2] || ''}" ${c[0] ? `data-l="${esc(c[0])}"` : ''}>${c[1](r) ?? ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : `<div class="empty">${ic(o.icon || 'clipboard-list', 30)}${esc(o.empty || 'مفيش حاجة هنا لسه')}</div>`);
export const onRows = (root, rows, fn) => $$('tr[data-i]', root).forEach((t) => { t.onclick = (e) => { if (!e.target.closest('button,a')) fn(rows[t.dataset.i]); }; t.onkeydown = (e) => { if (e.key === 'Enter' && e.target === t) fn(rows[t.dataset.i]); }; });
export const PERIODS = { today: 'النهارده', yesterday: 'امبارح', week: 'آخر 7 أيام', month: 'الشهر ده' };
export function period(st) {
  const t = cairoDay();
  if (st.p === 'yesterday') return [addDays(t, -1), addDays(t, -1)]; if (st.p === 'week') return [addDays(t, -6), t]; if (st.p === 'month') return [`${t.slice(0, 7)}-01`, t]; if (st.p === 'custom') return [st.from, st.to]; return [t, t];
}
export const periodChips = (st) => `<div class="chips">${Object.entries(PERIODS).map(([k, l]) => `<button class="chip ${st.p === k ? 'on' : ''}" data-p="${k}">${l}</button>`).join('')}<button class="chip ${st.p === 'custom' ? 'on' : ''}" data-p="custom">${st.p === 'custom' ? `${shortDay(st.from)} لـ ${shortDay(st.to)}` : 'فترة تانية'}</button></div>`;
export const bindPeriod = (root, st, go) => $$('[data-p]', root).forEach((b) => { b.onclick = () => { if (b.dataset.p !== 'custom') { st.p = b.dataset.p; return go(); } const [f, t] = period(st); form('اختار الفترة', [{ k: 'from', l: 'من', type: 'date', v: f }, { k: 'to', l: 'إلى', type: 'date', v: t }], async (v) => { if (!v.from || !v.to || v.from > v.to) { toast('راجع التاريخين', true); return false; } Object.assign(st, { p: 'custom', from: v.from, to: v.to }); }, { btn: 'اعرض', done: 'تمام', after: go }); }; });
export const waLink = (phone, msg) => { let p = latin(phone).replace(/\D/g, ''); if (/^01\d{9}$/.test(p)) p = `2${p}`; else if (/^0?5\d{8}$/.test(p)) p = `966${p.replace(/^0/, '')}`; return `https://wa.me/${p}?text=${encodeURIComponent(msg)}`; };
export const copy = async (s) => { try { await navigator.clipboard.writeText(s); toast('اتنسخ'); } catch { prompt('انسخ الرابط', s); } };
