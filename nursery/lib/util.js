const crypto = require('node:crypto');
const { mobile, of: countryOf } = require('./countries');

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (m) => new HttpError(400, m);
const text = (s, max = 200) => String(s ?? '').trim().slice(0, max);
const need = (s, msg, max) => { const v = text(s, max); if (!v) throw bad(msg); return v; };
// الأرقام العربية تتحول لأرقام إنجليزية قبل أي فحص
const digits = (s) => String(s ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.').replace(/[,٬\s]/g, '');
const phone = (s, country) => { const p = mobile(s); if (!p) throw bad(`رقم الموبايل مش صحيح. اكتبه زي ${countryOf(country).phone}`); return p; };
// تحويل مبلغ مكتوب إلى قرش أو هللة، والحساب كله بأعداد صحيحة
function money(v, { min = 0, name = 'المبلغ' } = {}) {
  const n = Number(digits(v === undefined || v === null || v === '' ? 0 : v));
  if (!Number.isFinite(n) || n < min || n > 1e7) throw bad(`${name} غير صحيح`);
  return Math.round(n * 100);
}
function num(v, { min = 0, max = 1e6, name = 'الرقم', int = false } = {}) {
  const n = Number(digits(v));
  if (String(v ?? '').trim() === '' || !Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) throw bad(`${name} غير صحيح`);
  return n;
}
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const day = (s, msg = 'التاريخ غير صحيح') => { if (!s) return null; if (!isDay(s)) throw bad(msg); return s; };
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s));
const isMonth = (s) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(String(s));
const pick = (v, list, msg = 'اختيار غير صحيح') => { if (!list.includes(v)) throw bad(msg); return v; };
const ids = (a, max = 200) => { const l = [...new Set((Array.isArray(a) ? a : [a]).map(Number))].filter((x) => Number.isInteger(x) && x > 0); if (!l.length) throw bad('اختار طفل واحد على الأقل'); if (l.length > max) throw bad('العدد كبير زيادة'); return l; };
function hashPassword(p) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(p, salt, 32).toString('hex')}`;
}
function checkPassword(p, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  return crypto.timingSafeEqual(crypto.scryptSync(p, salt, 32), Buffer.from(hash, 'hex'));
}
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const now = () => new Date().toISOString();
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const addMonths = (m, n) => { const [y, k] = m.split('-').map(Number), x = new Date(Date.UTC(y, k - 1 + n, 1)); return x.toISOString().slice(0, 7); };
const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const ageMonths = (birth, today) => { if (!birth) return null; const [a, b, c] = birth.split('-').map(Number), [x, y, z] = today.split('-').map(Number); return Math.max(0, (x - a) * 12 + y - b - (z < c ? 1 : 0)); };
// الوقت المحلي للحضانة من لحظة معينة
function local(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, month: `${p.year}-${p.month}`, time: `${p.hour}:${p.minute}`, min: Number(p.hour) * 60 + Number(p.minute) };
}
// لحظة UTC لساعة محلية في يوم معين
function instant(d, time, tz) {
  const guess = Date.parse(`${d}T${time}:00Z`), l = local(guess, tz);
  return new Date(guess - (Date.parse(`${l.day}T${l.time}:00Z`) - guess)).toISOString();
}
const toMin = (t) => { const [a, b] = String(t).split(':').map(Number); return a * 60 + b; };
// خانة CSV: علامات الجرد في الأول بتتعطل عشان Excel ما ينفذهاش كمعادلة
const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (rows) => '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
// الكلام عن طفل: ولد أو بنت
const g = (kid, m, f) => (kid.gender === 'f' ? f : m);
module.exports = { g, HttpError, bad, text, need, digits, phone, mobile, countryOf, money, num, isDay, day, isTime, isMonth, pick, ids, hashPassword, checkPassword, sha, now, addDays, addMonths, weekday, ageMonths, local, instant, toMin, csv, crypto };
