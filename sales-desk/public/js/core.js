import ICONS from './icons.js';

export const S = {}; // boot data: user, users, stages, sequences, templates, company, facets, views
export const A = {}; // click actions by data-a
export const F = {}; // form handlers by data-f
export const C = {}; // change handlers by data-c
export const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const e = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const ic = (n) => `<svg class="i" viewBox="0 0 256 256" aria-hidden="true">${ICONS[n] || ''}</svg>`;
export const num = (n) => `<bdi>${Math.round(Number(n) || 0).toLocaleString('en-US')}</bdi>`;
export const curName = (c) => CUR[c] || `<bdi>${e(c)}</bdi>`;
export const money = (n, c = S.company.currency) => `${num(n)} ${curName(c)}`;
/** Short amount for lists: the currency shows only when it is not the main one. */
export const amount = (d) => num(d.value) + (d.currency && d.currency !== S.company.currency ? ` <small>${curName(d.currency)}</small>` : '');
export const market = (country) => S.markets.countries[country] || { currency: S.company.currency, vat: S.company.vat };
export const curs = (v) => opts(S.markets.currencies.map((x) => [x, `${CUR[x]} (${x})`]), v || S.company.currency);
/** One currency into another with the rates from Settings. */
export const convert = (n, from, to) => (from === to ? n : Math.round(n / S.markets.rates[from] * S.markets.rates[to]));
export const CUR = { SAR: 'ريال', AED: 'درهم', EGP: 'جنيه', USD: 'دولار', KWD: 'دينار كويتي', QAR: 'ريال قطري', BHD: 'دينار بحريني', OMR: 'ريال عماني' };

export async function api(method, path, body, type) {
  let r;
  try { r = await fetch('/api' + path, { method, headers: method === 'GET' ? {} : { 'content-type': type || 'application/json' }, body: method === 'GET' ? undefined : type ? body : JSON.stringify(body || {}) }); } catch { throw new Error('النت مقطوع. جرب تاني'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/login') { location.reload(); throw new Error('سجل دخولك'); }
  if (!r.ok) throw Object.assign(new Error(j.error || 'حصلت مشكلة'), j, { status: r.status });
  return j;
}
export const get = (p) => api('GET', p), post = (p, b) => api('POST', p, b), patch = (p, b) => api('PATCH', p, b), put = (p, b) => api('PUT', p, b), del = (p) => api('DELETE', p);
export const qs = (o) => { const p = new URLSearchParams(); for (const k in o) if (o[k] !== '' && o[k] != null) p.set(k, o[k]); return p.toString(); };

export function toast(m, err) { const d = document.createElement('div'); d.textContent = m; if (err) d.className = 'e'; $('#toasts').append(d); setTimeout(() => d.remove(), err ? 6000 : 3200); }
export function modal(title, html, { form, wide, footer = '', data = {} } = {}) {
  $('dialog')?.remove();
  const d = document.createElement('dialog'); if (wide) d.className = 'wide';
  const T = form ? 'form' : 'div';
  d.innerHTML = `<${T} ${form ? `data-f="${form}" novalidate` : ''}><header><h2>${e(title)}</h2><button type="button" class="ib" data-a="close" aria-label="إغلاق">${ic('x')}</button></header>${html}<p class="err" role="alert"></p>${footer ? `<footer>${footer}</footer>` : ''}</${T}>`;
  d.firstElementChild._data = data; document.body.append(d); d.addEventListener('close', () => d.remove()); d.showModal();
  $('input:not([type=hidden]),select,textarea', d)?.focus(); return d;
}
A.close = () => $('dialog')?.close();
export const ask = (title, text, yes, go, danger) => { const d = modal(title, `<p>${e(text)}</p>`, { footer: `<button class="b ${danger ? '' : 'o'}" data-a="confirm">${e(yes)}</button><button class="b t" data-a="close">رجوع</button>` }); d.firstElementChild._go = go; };
A.confirm = async (el) => { const go = el.closest('dialog>div')._go; await go(); $('dialog')?.close(); };

export const user = (id) => S.users.find((u) => u.id === id);
export const av = (id) => { const u = user(id); return u ? `<span class="av" style="background:${e(u.color || '#6f5f57')}" title="${e(u.name)}">${e(u.name.trim()[0])}</span>` : `<span class="av" style="background:#b7a79a" title="من غير مسؤول">-</span>`; };
export const people = (sel, none) => (none ? `<option value="">${none}</option>` : '') + S.users.filter((u) => u.active || u.id === sel).map((u) => `<option value="${u.id}" ${u.id === sel ? 'selected' : ''}>${e(u.name)}</option>`).join('');
export const opts = (list, sel) => list.map(([v, l]) => `<option value="${e(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${e(l)}</option>`).join('');
export const can = (p) => S.user.perms.includes(p);
export const STATUS = () => S.statuses;
export const chip = (s) => `<span class="chip k" style="--k:${e(S.statuses[s]?.[1] || '#6f5f57')}">${e(S.statuses[s]?.[0] || s)}</span>`;
export const tagIds = (t) => String(t || '').split('|').filter(Boolean).map(Number);
export const tag = (id, x = '') => { const t = S.tags.find((y) => y.id === id); return t ? `<span class="tag" style="--k:${e(t.color)}">${e(t.name)}${x}</span>` : ''; };
export const tags = (t) => tagIds(t).map((id) => tag(id)).join(' ');
export const line = (pid) => S.stages.filter((s) => s.pipeline_id === (pid || S.pipelines[0].id));
export const PERIOD = { once: 'مرة واحدة', month: 'كل شهر', quarter: 'كل 3 شهور', year: 'كل سنة' };
export const fieldsOf = (en) => S.fields.filter((f) => f.entity === en);
/* one input for each kind of field the team can add */
export function fieldInput(f, v, name = 'x_f' + f.id) {
  const a = `name="${name}"`;
  if (f.type === 'long') return `<textarea ${a}>${e(v)}</textarea>`;
  if (f.type === 'select') return `<select ${a}>${opts([['', 'مش محدد'], ...f.options.map((o) => [o, o])], v)}</select>`;
  if (f.type === 'check') return `<select ${a}>${opts([['', 'مش محدد'], ['نعم', 'نعم'], ['لا', 'لا']], v)}</select>`;
  if (f.type === 'multi') return `<span class="f w" style="gap:6px 16px">${f.options.map((o) => `<label class="f" style="gap:6px"><input type="checkbox" ${a} value="${e(o)}" ${(v || []).includes(o) ? 'checked' : ''}>${e(o)}</label>`).join('')}<input type="hidden" ${a} value=""></span>`;
  return `<input ${a} type="${{ number: 'number', date: 'date' }[f.type] || 'text'}" ${f.type === 'number' ? 'step="any"' : ''} ${f.type === 'link' ? 'class="ltr"' : ''} value="${e(v)}">`;
}
export const fieldForm = (en, x = {}) => fieldsOf(en).map((f) => `<label class="l">${e(f.label)}${f.required ? ' *' : ''}${fieldInput(f, x['f' + f.id])}</label>`).join('');
/** Splits a form into plain values and the team's own fields. */
export function split(form) { const d = new FormData(form), o = {}, x = {}; for (const k of new Set(d.keys())) { if (k.startsWith('x_')) { const f = S.fields.find((y) => 'x_f' + y.id === k); x[k.slice(2)] = f?.type === 'multi' ? d.getAll(k).filter(Boolean) : d.get(k); } else o[k] = d.get(k); } return { ...o, x }; }
export const fieldText = (f, v) => v === undefined || v === '' || v === null ? '' : f.type === 'link' && /^https?:/.test(v) ? `<a class="lk" style="min-height:0" href="${e(v)}" target="_blank" rel="noopener noreferrer"><bdi>${e(v.replace(/^https?:\/\//, ''))}</bdi></a>` : f.type === 'number' ? num2(v) : f.type === 'date' ? date(v) : e([v].flat().join('، '));
export const num2 = (n) => `<bdi>${(Math.round((Number(n) || 0) * 10) / 10).toLocaleString('en-US')}</bdi>`;
export async function upload(path, file) { return api('POST', path, await file.arrayBuffer(), 'application/octet-stream'); }
export const size = (n) => `<bdi>${n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB'}</bdi>`;
export const pref = async (o) => { Object.assign(S.user.prefs, o); await api('PATCH', '/me', { prefs: o }); };
export const TIER = { 1: 'ابدأ بيه', 2: 'قوي', 3: 'مناسب', 4: 'احتياطي' };
export const KIND = { call: ['phone', 'مكالمة'], whatsapp: ['whatsapp-logo-f', 'واتساب'], email: ['envelope-simple', 'إيميل'], meeting: ['calendar-check', 'ميعاد'], todo: ['check-circle', 'مهمة'], note: ['note-pencil', 'ملاحظة'], deal: ['briefcase', 'صفقة'], quote: ['file-text', 'عرض سعر'], system: ['gear', 'السيستم'] };
export const OUT = new Proxy({}, { get: (_, k) => ({ sent: 'اتبعت', held: 'الميعاد تم', no_show: 'مجوش الميعاد' }[k] || S.outcomes.find((o) => o.key === k)?.done || '') });
const PIC = [[/أسنان/, 'dental2'], [/صيدل/, 'pharm2'], [/جيم|رياض|بيلاتس|يوغا|فنون قتال|ملاكمة/, 'gym'], [/عيادة|عيادات|صحة|عيون|ولادة|تأهيل|طبي/, 'health'], [/كافيه|حلويات|قهوة/, 'cafe'], [/مطعم|مطاعم/, 'food'], [/سيارات|نقليات/, 'cars'], [/عقار/, 'estate2'], [/تجميل|عطور|جلدية/, 'beauty'], [/شاليه|فندق|سكن/, 'hotel'], [/سفر|سياحة|طيران/, 'travel'], [/أثاث|مفروشات|منزلي?ة?$/, 'furn'], [/تعليم|تدريب|دروس/, 'edu'], [/أزياء|مجوهرات/, 'fashion'], [/مغاسل|خدمات منزلية/, 'laundry'], [/إلكترون|موبايل|أجهزة|اتصالات|بث/, 'elec'], [/سوبر ماركت|بقالة/, 'groc'], [/شحن|لوجست|نقل|طرود|توصيل|تخليص|مستودع/, 'ship2'], [/بنوك|بنك|تمويل|تأمين|صرافة|مدفوعات|تقسيط/, 'fin'], [/ترفيه|سينما/, 'fun'], [/أونلاين|متجر/, 'online'], [/تجزئة|تسوق|هدايا|ورد/, 'retail']];
export const pic = (ind, small) => `/img/${(PIC.find((p) => p[0].test(ind || '')) || [0, 'office'])[1]}${small ? '-s' : ''}.jpg`;

const zone = () => S.markets?.tz || 'Africa/Cairo';
const fmt = (o) => { const made = {}; return { format: (d) => (made[zone()] ||= new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: zone(), ...o })).format(d) }; };
const DF = fmt({ weekday: 'long', day: 'numeric', month: 'long' }), DS = fmt({ day: 'numeric', month: 'long' }), TF = fmt({ hour: 'numeric', minute: '2-digit' });
export const dayOf = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: zone() }).format(new Date(d));
export const shift = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const today = () => dayOf(new Date());
export const time = (d) => TF.format(new Date(d));
export const slot = (s) => { if (!s) return ''; const [h, m] = s.split(':').map(Number); return `<bdi>${h % 12 || 12}:${String(m).padStart(2, '0')}</bdi> ${h < 12 ? 'ص' : 'م'}`; };
export function when(d, t = true) {
  const x = dayOf(d), n = today(), tm = t ? ' ' + time(d) : '';
  if (x === n) return 'النهارده' + tm; if (x === shift(n, 1)) return 'بكرة' + tm; if (x === shift(n, -1)) return 'امبارح' + tm;
  return (Math.abs(Date.parse(x) - Date.parse(n)) < 6 * 864e5 ? DF : DS).format(new Date(d)) + tm;
}
export const date = (d) => DS.format(new Date(d + 'T12:00:00Z'));
export const count = (n, one, two, few, many) => n === 1 ? one : n === 2 ? two : `${num(n)} ${n >= 3 && n <= 10 ? few : many}`;
export const companies = (n) => n === 0 ? 'مفيش شركات' : count(n, 'شركة واحدة', 'شركتين', 'شركات', 'شركة');
export const cash = (o) => Object.entries(o).map(([c, v]) => `${num(v)} ${CUR[c] || `<bdi>${e(c)}</bdi>`}`).join(' + ') || num(0);
export const vals = (f) => Object.fromEntries(new FormData(f));
export const main = () => $('#main');
export const empty = (t, s, b = '') => `<div class="empty"><b>${t}</b>${s}${b ? `<div>${b}</div>` : ''}</div>`;
export const go = (h) => { if (location.hash === h) dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = h; };
export const reload = () => dispatchEvent(new Event('refresh'));
