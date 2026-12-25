const crypto = require('node:crypto');
const { mobile, of: countryOf } = require('./countries');

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (m) => new HttpError(400, m);
const text = (s, max = 200) => String(s ?? '').trim().slice(0, max);
const need = (s, msg, max) => { const v = text(s, max); if (!v) throw bad(msg); return v; };
// الأرقام العربية تتحول لأرقام إنجليزية قبل أي فحص
const digits = (s) => String(s ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.').replace(/[,٬\s]/g, '');
// رقم الموبايل بصيغة واحدة بكود البلد، أو خطأ فيه مثال من بلد المدرسة
const phone = (s, country) => { const p = mobile(s); if (!p) throw bad(`رقم الموبايل مش صحيح. اكتبه زي ${countryOf(country).phone}`); return p; };
// تحويل مبلغ مكتوب إلى قرش أو هللة، والحساب كله بأعداد صحيحة
function money(v, { min = 0, name = 'المبلغ' } = {}) {
  const n = Number(digits(v === undefined || v === null || v === '' ? 0 : v));
  if (!Number.isFinite(n) || n < min || n > 1e8) throw bad(`${name} غير صحيح`);
  return Math.round(n * 100);
}
function num(v, { min = 0, max = 1e6, name = 'الرقم', int = false } = {}) {
  const n = Number(digits(v));
  if (String(v ?? '').trim() === '' || !Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) throw bad(`${name} غير صحيح`);
  return n;
}
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const day = (s, msg = 'التاريخ غير صحيح') => { if (!s) return null; if (!isDay(s)) throw bad(msg); return s; };
function coords(b) {
  if (b?.lat === undefined || b?.lat === null || b?.lat === '') return { lat: null, lng: null };
  const lat = Number(b.lat), lng = Number(b.lng);
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) throw bad('المكان غير صحيح');
  return { lat, lng };
}
function distance(a, b) { // بالمتر
  if (a.lat == null || b.lat == null) return null;
  const r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2;
  return Math.round(12742000 * Math.asin(Math.sqrt(h)));
}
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
module.exports = { HttpError, bad, text, need, digits, phone, mobile, countryOf, money, num, isDay, day, coords, distance, hashPassword, checkPassword, sha, now, addDays, crypto };
