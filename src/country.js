/* Countries the product is sold in. A clinic picks one, and it drives the phone code, currency, VAT,
   the tax invoice system, the time zone, the weekend and a few local words.
   Phones are kept in local form (05XXXXXXXX in Saudi, 01XXXXXXXXX in Egypt) on patients, and in
   international form (9665XXXXXXXX / 201XXXXXXXXX) on staff logins. The two local forms never overlap,
   so any phone can be read without knowing the clinic. */
const { AsyncLocalStorage } = require('async_hooks');

const COUNTRIES = {
  SA: {
    code: 'SA', name: 'السعودية', nameEn: 'Saudi Arabia', flag: '🇸🇦', dial: '966', tz: 'Asia/Riyadh',
    currency: 'SAR', cur: 'ر.س', curEn: 'SAR', vat: 15, einvoice: 'zatca', weekend: [5, 6],
    mobileHint: '05XXXXXXXX', mobilePlaceholder: '5X XXX XXXX',
    idLabel: 'رقم الهوية/الإقامة', idHint: '10 أرقام تبدأ بـ 1 أو 2', idRe: /^[12]\d{9}$/,
    taxLabel: 'الرقم الضريبي', citizen: 'سعودي', cities: ['الرياض', 'جدة', 'الدمام', 'مكة', 'المدينة', 'الخبر'],
  },
  EG: {
    code: 'EG', name: 'مصر', nameEn: 'Egypt', flag: '🇪🇬', dial: '20', tz: 'Africa/Cairo',
    // Medical services are on the VAT law's exempt list, so a clinic starts at 0%; cosmetic or product
    // sales can still be taxed at the 14% standard rate. A tax accountant should confirm per clinic.
    currency: 'EGP', cur: 'ج.م', curEn: 'EGP', vat: 0, standardVat: 14, einvoice: 'eta', weekend: [5, 6],
    mobileHint: '01XXXXXXXXX', mobilePlaceholder: '1X XXXX XXXX',
    idLabel: 'الرقم القومي', idHint: '14 رقم', idRe: /^[23]\d{13}$/,
    taxLabel: 'رقم التسجيل الضريبي', citizen: 'مصري', cities: ['القاهرة', 'الجيزة', 'الإسكندرية', 'المنصورة', 'طنطا', 'أسيوط'],
  },
};
const of = (code) => COUNTRIES[code] || COUNTRIES.SA;
const digits = (v) => String(v == null ? '' : v).replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[^\d]/g, '');

// Any Saudi or Egyptian mobile in any common shape -> international digits, or null.
function intlPhone(v) {
  let d = digits(v);
  if (!d) return null;
  if (d.startsWith('00')) d = d.slice(2);
  let m = /^(?:966|0)?(5\d{8})$/.exec(d);
  if (m) return '966' + m[1];
  m = /^(?:20|0)?(1[0125]\d{8})$/.exec(d);
  if (m) return '20' + m[1];
  return null;
}
// ... -> local form (05XXXXXXXX / 01XXXXXXXXX), or null.
function localPhone(v) {
  const i = intlPhone(v);
  if (!i) return null;
  return i.startsWith('966') ? '0' + i.slice(3) : '0' + i.slice(2);
}
const countryOfPhone = (v) => { const i = intlPhone(v); return i ? (i.startsWith('966') ? 'SA' : 'EG') : null; };
function maskPhone(p) {
  const i = intlPhone(p) || String(p || '');
  const cc = i.startsWith('966') ? '966' : '20';
  const rest = i.slice(cc.length);
  return `+${cc} ${rest.slice(0, 2)} ••• ${rest.slice(-4)}`;
}
const phoneError = (code) => (code === 'EG' ? 'رقم الموبايل غير صحيح (مثال 01xxxxxxxxx)' : 'رقم الجوال غير صحيح (مثال 05xxxxxxxx)');

// Wall-clock time in a time zone as 'YYYY-MM-DD HH:MM:SS'. Egypt has summer time, so use the zone rules.
const fmtCache = {};
function nowIn(tz, at = Date.now()) {
  const f = fmtCache[tz] || (fmtCache[tz] = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }));
  const p = Object.fromEntries(f.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}
// Offset of a zone from UTC in hours right now (Riyadh 3, Cairo 2 or 3).
function offsetHours(tz, at = Date.now()) {
  const local = Date.parse(nowIn(tz, at).replace(' ', 'T') + 'Z');
  return Math.round((local - Math.floor(at / 1000) * 1000) / 36e5);
}

// The clinic a request works for, so "now" and "today" follow its country without passing it around.
const als = new AsyncLocalStorage();
const current = () => (als.getStore() || {}).country || 'SA';
const withCountry = (code, fn) => als.run({ country: of(code).code }, fn);
const enterCountry = (code) => als.enterWith({ country: of(code).code });
const nowLocal = () => nowIn(of(current()).tz);
const today = () => nowLocal().slice(0, 10);

module.exports = { COUNTRIES, of, intlPhone, localPhone, countryOfPhone, maskPhone, phoneError, nowIn, offsetHours, current, withCountry, enterCountry, nowLocal, today };
