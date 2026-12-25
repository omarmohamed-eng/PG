// كل اللي بيختلف من دولة للتانية في مكان واحد. الدولة بتتحدد لكل محجر وقت فتح الحساب
const { AsyncLocalStorage } = require('node:async_hooks');
const COUNTRIES = {
  EG: { tz: 'Africa/Cairo', currency: 'جنيه', vat: 14, materials: [['رمل', 125, 125, 1.6, 0, '#E0B65A'], ['زلط', 275, 275, 1.65, 0, '#8E9AA0'], ['سن', 250, 250, 1.5, 0, '#5F7480']] },
  SA: { tz: 'Asia/Riyadh', currency: 'ريال', vat: 15, materials: [['رمل', 35, 0.53, 1.6, 15, '#E0B65A'], ['بحص 3/4', 50, 0.67, 1.65, 15, '#8E9AA0'], ['بحص 3/8', 55, 0.67, 1.5, 15, '#5F7480']],
    accounts: { 2200: 'مقابل مالي مستحق', 2210: 'مستحقات حكومية أخرى', 2220: 'أجور سطحية مستحقة', 5500: 'المقابل المالي للاستغلال', 5510: 'الأجور السطحية', 5100: 'ديزل', 1400: 'مخزون الديزل', 5600: 'نقل', 5700: 'تكسير وتفجير', 5900: 'عجز وزيادة الخزنة' } },
};
// منصة تعدين، المقابل المالي لمعادن الفئة (ج): ريال للطن، والحد الأدنى بالطن في السنة لكل شريحة مساحة (0.25 ثم 0.5 ثم 0.75 ثم 1 كم²)
const ORES = [
  ['gravel', 'بحص وصخور تكسير', 0.67, [200000, 300000, 400000, 500000]], ['sand', 'رمل وحصى', 0.53, [130000, 195000, 260000, 325000]], ['subbase', 'مواد ما تحت الأساس', 4, [15000, 22500, 33000, 50000]],
  ['basalt', 'بازلت', 3, [45000, 67500, 100000, 150000]], ['scoria', 'سكوريا', 3.5, [40000, 80000, 160000, 200000]], ['clay', 'طين', 2.25, [40000, 60000, 90000, 135000]],
  ['silica', 'رمل سيليكا منخفض النقاوة', 5, [50000, 75000, 112000, 168000]], ['marble_crush', 'كسر رخام', 3.5, [40000, 80000, 160000, 200000]], ['granite', 'أحجار زينة، جرانيت وجابرو', 9, [9000, 18000, 32000, 45000]],
  ['schist', 'أحجار زينة، شست', 2.25, [30000, 45000, 67500, 100000]], ['marble', 'أحجار زينة، رخام', 4.2, [12000, 24000, 42000, 60000]], ['limestone', 'أحجار زينة، حجر جيري ودولوميت', 2.8, [20000, 40000, 70000, 100000]], ['sandstone', 'أحجار زينة، حجر رملي', 1.3, [20000, 40000, 70000, 100000]],
].map(([key, name, rate, min]) => ({ key, name, rate, min }));
// فوق 1 كم² الجدول مش بيحدد رقم، فلازم يتكتب من الرخصة
function minimum(s) {
  const o = ORES.find((x) => x.key === s.ore); if (!o) return null;
  const band = s.area_m2 > 0 && s.area_m2 <= 1e6 ? Math.ceil(s.area_m2 / 250000) - 1 : -1, tons = Number(s.min_tons) || o.min[band] || 0;
  return tons ? { ore: o.name, rate: o.rate, tons, fee: Math.round(tons * o.rate * 100) } : null;
}
const store = new AsyncLocalStorage();
const code = () => store.getStore() || 'EG';
const within = (country, fn) => store.run(COUNTRIES[country] ? country : 'EG', fn);
const tz = () => COUNTRIES[code()].tz;

// كود QR للفاتورة الضريبية السعودية: خمس خانات TLV زي مواصفات هيئة الزكاة والضريبة والجمارك، المرحلة الأولى
function zatcaQr({ seller, vat_no, at, total, vat }) {
  return Buffer.concat([seller, vat_no, new Date(at).toISOString().replace(/\.\d+Z$/, 'Z'), (total / 100).toFixed(2), (vat / 100).toFixed(2)].map((v, i) => { const b = Buffer.from(String(v), 'utf8'); if (b.length > 255) throw new Error('tlv'); return Buffer.concat([Buffer.from([i + 1, b.length]), b]); })).toString('base64');
}
module.exports = { COUNTRIES, ORES, minimum, code, within, tz, zatcaQr };
