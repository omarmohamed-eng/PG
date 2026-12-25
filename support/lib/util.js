const crypto = require('node:crypto');
const Countries = require('./countries');

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (m) => new HttpError(400, m);
const text = (s, max = 200) => String(s ?? '').trim().slice(0, max);
const need = (s, msg, max) => { const v = text(s, max); if (!v) throw bad(msg); return v; };
const digits = (s) => String(s ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const oneOf = (v, list, msg = 'اختيار غير صحيح') => { if (!list.includes(v)) throw bad(msg); return v; };
// الرقم الدولي من غير + ولا أصفار، عشان نفس العميل ما يتكررش
// بلد الشركة هو الأصل، بس الموبايل المصري أو السعودي الواضح بياخد مفتاحه هو. 05 في مصر ممكن تبقى رقم أرضي، فبتفضل مصرية.
function phone(s, country = 'SA') {
  let p = digits(s).replace(/[^\d+]/g, ''); const eg = country === 'EG';
  if (p.startsWith('+')) p = p.slice(1);
  else if (p.startsWith('00')) p = p.slice(2);
  else if (/^01[0125]\d{8}$/.test(p)) p = `20${p.slice(1)}`;
  else if (p.startsWith('0')) p = Countries.of(country).dial + p.slice(1);
  else if (eg ? /^1[0125]\d{8}$/.test(p) : /^5\d{8}$/.test(p)) p = Countries.of(country).dial + p;
  p = p.replace(/^(966|20)0/, '$1');
  return p.length >= 8 && p.length <= 15 ? p : '';
}
const email = (s) => { const e = text(s, 200).toLowerCase(); return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e) ? e : ''; };
// توحيد الحروف العربية للبحث: أ إ آ = ا، ة = ه، ى = ي، ومن غير تشكيل
const norm = (s) => digits(s).toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
const words = (s) => [...new Set(norm(s).split(/[^\p{L}\p{N}]+/u).map((w) => w.replace(/^(وال|بال|لل|ال)(?=.{3})/, '')).filter((w) => w.length > 2))];

function hashPassword(p) { const salt = crypto.randomBytes(16).toString('hex'); return `${salt}:${crypto.scryptSync(p, salt, 32).toString('hex')}`; }
function checkPassword(p, stored) {
  const [salt, hash] = String(stored).split(':');
  return !!salt && !!hash && crypto.timingSafeEqual(crypto.scryptSync(p, salt, 32), Buffer.from(hash, 'hex'));
}
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const token = (n = 24) => crypto.randomBytes(n).toString('hex');

// مفاتيح القنوات بتتخزن مشفرة، ومن غير SECRET_KEY ما بنخزنهاش خالص
const keyOf = (secret) => { if (!secret || secret.length < 16) throw new HttpError(503, 'السيرفر محتاج SECRET_KEY قبل ربط القنوات'); return crypto.createHash('sha256').update(secret).digest(); };
function seal(plain, secret) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const body = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
function unseal(sealed, secret) {
  const b = Buffer.from(sealed, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', keyOf(secret), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
module.exports = { HttpError, bad, text, need, digits, oneOf, phone, email, norm, words, hashPassword, checkPassword, sha, token, seal, unseal, crypto };
