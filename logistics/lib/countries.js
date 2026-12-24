// كل ما يختلف بين نسخة مصر ونسخة السعودية في مكان واحد.
const { bad, text, digits } = require('./util');

const COUNTRIES = {
  EG: {
    name: 'مصر', currency: 'ج.م', tz: 'Africa/Cairo', dial: '20', vat: 14, codLimit: 2000000,
    // أسعار بداية للشركة الجديدة: الخدمة، السعر، الكيلو المشمول، سعر الكيلو الزيادة، رسوم التحصيل، رسوم المرتجع
    starter: [['parcel', 70, 5, 6, 10, 35], ['freight', 9000, 5000, 1.5, 0, 0], ['container', 25000, 26000, 0, 0, 0]],
    payments: ['cash', 'instapay', 'wallet', 'card'],
    cities: { 'القاهرة': [30.04, 31.24], 'الجيزة': [30.01, 31.21], 'الإسكندرية': [31.2, 29.92], 'دمياط': [31.42, 31.81], 'بورسعيد': [31.26, 32.3], 'السويس': [29.97, 32.53], 'الإسماعيلية': [30.6, 32.27], 'العاشر من رمضان': [30.3, 31.74], 'المنصورة': [31.04, 31.38], 'طنطا': [30.79, 31], 'المنيا': [28.1, 30.75], 'أسيوط': [27.18, 31.18], 'سوهاج': [26.56, 31.69], 'قنا': [26.16, 32.72], 'الأقصر': [25.69, 32.64], 'أسوان': [24.09, 32.9], 'الغردقة': [27.26, 33.81] },
  },
  SA: {
    name: 'السعودية', currency: 'ر.س', tz: 'Asia/Riyadh', dial: '966', vat: 15, codLimit: 300000,
    starter: [['parcel', 25, 5, 2, 5, 12], ['freight', 1800, 5000, 0.3, 0, 0], ['container', 5000, 26000, 0, 0, 0]],
    payments: ['cash', 'mada', 'applepay', 'stcpay'],
    cities: { 'الرياض': [24.71, 46.72], 'جدة': [21.49, 39.19], 'مكة': [21.39, 39.86], 'المدينة المنورة': [24.47, 39.61], 'الدمام': [26.42, 50.1], 'الخبر': [26.22, 50.2], 'بريدة': [26.33, 43.97], 'تبوك': [28.38, 36.57], 'حائل': [27.52, 41.69], 'أبها': [18.22, 42.5], 'جازان': [16.89, 42.57], 'نجران': [17.57, 44.23], 'الطائف': [21.27, 40.42], 'الأحساء': [25.38, 49.59] },
  },
};

function checkCity(c, v, label) {
  const city = text(v, 40);
  if (!COUNTRIES[c].cities[city]) throw bad(`${label} غير موجودة في القائمة`);
  return city;
}
// العنوان الوطني المختصر: 4 حروف ثم 4 أرقام
function natAddress(v) {
  const s = digits(v).toUpperCase();
  if (!s) return null;
  if (!/^[A-Z]{4}\d{4}$/.test(s)) throw bad('العنوان الوطني لازم يكون 4 حروف و4 أرقام، مثل RQMA4821');
  return s;
}
// رقم ACID في منصة نافذة: 19 رقم
function acid(v) {
  const s = digits(v);
  if (!s) return null;
  if (!/^\d{19}$/.test(s)) throw bad('رقم ACID لازم يكون 19 رقم');
  return s;
}
// ما الذي ينقص الشحنة حسب قواعد البلد. blocks تمنع الخروج، والباقي تنبيه.
function missing(country, s) {
  const out = [];
  if (country === 'SA' && s.service === 'parcel' && !s.nat_address) out.push({ code: 'nat', blocks: true, text: 'العنوان الوطني ناقص' });
  if (country === 'EG' && s.service === 'container' && !s.acid_no) out.push({ code: 'acid', blocks: true, text: 'رقم ACID ناقص' });
  if (country === 'EG' && s.service === 'parcel' && !s.landmark) out.push({ code: 'landmark', blocks: false, text: 'أضف علامة مميزة للعنوان' });
  return out;
}
// رمز QR للفاتورة السعودية المبسطة (المرحلة الأولى): TLV ثم base64
function zatcaQr({ seller, vatNo, at, total, vat }) {
  const tlv = [seller, vatNo, at.slice(0, 19) + 'Z', (total / 100).toFixed(2), (vat / 100).toFixed(2)].map((v, i) => {
    const b = Buffer.from(String(v), 'utf8').subarray(0, 255);
    return Buffer.concat([Buffer.from([i + 1, b.length]), b]);
  });
  return Buffer.concat(tlv).toString('base64');
}
module.exports = { COUNTRIES, checkCity, natAddress, acid, missing, zatcaQr };
