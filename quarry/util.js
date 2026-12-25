const crypto = require('node:crypto');
const C = require('./countries'), words = require('./words');
// كلام السيرفر الثابت بلهجة دولة المحجر، والأسماء اللي جوه القالب ما بتتغيرش
const tr = (s) => (C.code() === 'SA' ? words.server(s) : s);
const W = (s, ...v) => s.map((x, i) => tr(x) + (i < v.length ? v[i] : '')).join('');
class HttpError extends Error { constructor(status, msg) { super(tr(msg)); this.status = status; } }
const bad = (m) => new HttpError(400, m);
const dayFmt = Object.fromEntries(Object.values(C.COUNTRIES).map((c) => [c.tz, new Intl.DateTimeFormat('en-CA', { timeZone: c.tz, year: 'numeric', month: '2-digit', day: '2-digit' })]));
const dayOf = (d = new Date()) => dayFmt[C.tz()].format(new Date(d));
const addDays = (day, n) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
const latin = (v) => String(v ?? '').replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, (c) => c.charCodeAt(0) - 0x6f0).replace(/٫/g, '.').replace(/[٬,]/g, '');
const text = (v, max = 120) => { const s = String(v ?? '').trim().replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, ' '); return s ? s.slice(0, max) : null; };
const need = (v, label, max) => { const s = text(v, max); if (!s) throw bad(`اكتب ${label}`); return s; };
function num(v, label, { min = 0, max = 1e9, def, dp = 3 } = {}) {
  if (v === undefined || v === null || v === '') { if (def !== undefined) return def; throw bad(`اكتب ${label}`); }
  const n = Number(latin(v).trim());
  if (!Number.isFinite(n) || n < min || n > max) throw bad(`${label}: رقم غير صحيح`);
  return Number(n.toFixed(dp));
}
const money = (v, label, o = {}) => { const n = num(v, label, { max: 1e10, ...o, dp: 2 }); return n === undefined || n === null ? n : Math.round(n * 100); };
function day(v, label = 'التاريخ', def) {
  if (!v && def !== undefined) return def;
  const s = latin(v).trim();
  if (!/^\d{4}-\d\d-\d\d$/.test(s) || Number.isNaN(Date.parse(`${s}T12:00:00Z`)) || new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) !== s) throw bad(`${label}: تاريخ غير صحيح`);
  return s;
}
const phone = (v) => { const s = latin(v).replace(/[^\d+]/g, ''); if (!s) return null; if (s.length < 8 || s.length > 16) throw bad('رقم الموبايل غير صحيح'); return s; };
const plateKey = (p) => latin(p).replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/[\s\-_.ـ]/g, '').toUpperCase();
const token = (n = 16) => crypto.randomBytes(n).toString('base64url');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hashPass = (p) => { const salt = crypto.randomBytes(16).toString('hex'); return `${salt}:${crypto.scryptSync(p, salt, 32).toString('hex')}`; };
const checkPass = (p, h) => { const [salt, x] = h.split(':'); return crypto.timingSafeEqual(Buffer.from(x, 'hex'), crypto.scryptSync(p, salt, 32)); };
module.exports = { tr, W, HttpError, bad, dayOf, addDays, daysBetween, latin, text, need, num, money, day, phone, plateKey, token, sha, hashPass, checkPass, crypto };
