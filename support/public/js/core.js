import ICONS from './icons.js';
import EN from './en.js';
export const S = { me: null, lang: localStorage.lang === 'en' ? 'en' : 'ar' };
export const t = (s, v) => { let x = S.lang === 'en' ? EN[s] ?? s : s; if (v) for (const k in v) x = x.replace(`{${k}}`, v[k]); return x; };
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const show = (v) => (v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(show).join('') : esc(v));
// كل حاجة بتتحط في الصفحة بتتنضف لوحدها، إلا اللي طالع من h نفسها
export const h = (a, ...v) => new Raw(a.reduce((o, s, i) => o + s + (i < v.length ? show(v[i]) : ''), ''));
export const $ = (s, r = document) => r.querySelector(s);
export const put = (el, html) => { const n = typeof el === 'string' ? $(el) : el; if (n) n.innerHTML = show(html); return n; };
export const ic = (n, s = 20, c = '') => new Raw(`<svg class="${c}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`);
export const av = (n, s = 40) => h`<span class="av" style="width:${s}px;height:${s}px;font-size:${s * 0.4}px">${(n || '?').trim()[0]}</span>`;
export const SRC = { whatsapp: ['message-circle', 'واتساب'], web: ['globe', 'شات الموقع'], phone: ['phone', 'مكالمة'], manual: ['clipboard-pen', 'شكوى مسجلة'] };
export const ch = (k, s = 26) => h`<span class="ch ${k}" style="--z:${s}px" title="${t(SRC[k][1])}">${ic(SRC[k][0], s * 0.58)}</span>`;
export const ROLE = { admin: 'مسؤول النظام', manager: 'مدير خدمة العملاء', agent: 'موظف خدمة عملاء', light: 'مشاهد وملاحظات' };
export const PRI = { urgent: 'عاجلة', high: 'مهمة', normal: 'عادية', low: 'مش مستعجلة' };
export const ST = { new: ['جديدة', ''], open: ['مفتوحة', ''], pending: ['مستنية العميل', 'gry'], solved: ['اتحلت', 'grn'], closed: ['مقفولة', 'gry'] };
export async function api(path, body, method) {
  const r = await fetch(`/api/${path}`, body === undefined && !method ? {} : { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  const d = await r.json().catch(() => ({ error: 'حصلت مشكلة، جرّب تاني' }));
  if (r.status === 401 && S.me) location.reload();
  if (!r.ok) throw Object.assign(new Error(t(d.error)), { status: r.status });
  return d;
}
let tm;
export function toast(m, bad) { const e = $('#toast'); e.textContent = m; e.className = `on${bad ? ' bad' : ''}`; clearTimeout(tm); tm = setTimeout(() => { e.className = ''; }, 3200); }
// فرق ساعة السيرفر عن جهاز الموظف
let skew = 0; export const sync = (now) => { skew = now - Date.now(); }; export const now = () => Date.now() + skew;
const loc = () => (S.lang === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn'), tz = () => S.me?.company.tz;
export const span = (ms) => { const m = Math.max(0, Math.round(ms / 6e4)); return m < 1 ? t('أقل من دقيقة') : m < 60 ? t('{n} د', { n: m }) : m < 1440 ? t('{n} س', { n: Math.floor(m / 60) }) : t('{n} ي', { n: Math.floor(m / 1440) }); };
export const clockT = (x) => new Intl.DateTimeFormat(loc(), { hour: 'numeric', minute: '2-digit', timeZone: tz() }).format(x);
export const dayT = (x) => new Intl.DateTimeFormat(loc(), { day: 'numeric', month: 'long', ...(now() - x > 300 * 864e5 ? { year: 'numeric' } : {}), timeZone: tz() }).format(x);
const key = (x) => new Intl.DateTimeFormat('en-CA', { timeZone: tz() }).format(x);
export const dayName = (x) => (key(x) === key(now()) ? t('النهارده') : key(x) === key(now() - 864e5) ? t('امبارح') : dayT(x)); export const sameDay = (a, b) => key(a) === key(b);
export const uname = (id) => S.me.users.find((u) => u.id === id)?.name; export const gname = (id) => S.me.groups.find((g) => g.id === id)?.name;
export const boss = () => ['admin', 'manager'].includes(S.me.role); export const can = () => S.me.role !== 'light';
export function due(k) {
  if (k.status === 'pending' || k.status === 'solved' || k.status === 'closed') return h`<span class="pill ${ST[k.status][1]}">${t(ST[k.status][0])}</span>`;
  const d = Math.min(k.reply_due || Infinity, k.resolve_due || Infinity); if (d === Infinity) return h`<span class="pill">${t(ST[k.status][0])}</span>`;
  const l = d - now(); return h`<span class="pill ${l < 0 ? 'red' : l < 36e5 ? 'amb' : ''}">${ic('timer', 14)}${l < 0 ? t('متأخرة {n}', { n: span(-l) }) : t('باقي {n}', { n: span(l) })}</span>`;
}
export const stars = (n) => h`<span class="r" style="gap:2px;color:#b97d0a" title="${n}">${[1, 2, 3, 4, 5].map((i) => h`<svg width="16" height="16" viewBox="0 0 24 24" fill="${i <= n ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round">${new Raw(ICONS.star)}</svg>`)}</span>`;
export const opts = (list, val) => list.map(([v, n]) => h`<option value="${v ?? ''}" ${String(v ?? '') === String(val ?? '') ? new Raw('selected') : ''}>${n}</option>`);
export const chk = (b) => (b ? new Raw('checked') : '');
export function dialog(html, onSubmit) {
  const d = document.createElement('dialog'); d.innerHTML = show(html); document.body.append(d); d.showModal(); d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
  $('form', d)?.addEventListener('submit', async (e) => { e.preventDefault(); const b = e.submitter; if (b) b.disabled = true; try { if (await onSubmit(Object.fromEntries(new FormData(e.target)), d, b) !== false) d.close(); } catch (x) { toast(x.message, 1); } finally { if (b) b.disabled = false; } });
  return d;
}
export const ask = (q, yes) => new Promise((ok) => { let v = false; dialog(h`<form><h2>${q}</h2><div class="r"><button class="btn">${yes}</button><button type="button" class="btn g" data-close>${t('لأ، رجوع')}</button></div></form>`, () => { v = true; }).addEventListener('close', () => ok(v)); });
// اللي فتح صفحة تانية وإحنا بنحمّل، ما نرجّعوش للقديمة
export const on = (k) => location.hash.startsWith(`#/${k}`);
export const busy = async (el, fn) => { if (el?.disabled) return; if (el) el.disabled = true; try { return await fn(); } catch (e) { toast(e.message, 1); } finally { if (el) el.disabled = false; } };
