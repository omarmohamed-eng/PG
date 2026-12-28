// كل اللي بيختلف من بلد لبلد في مكان واحد. بلد جديدة = خانة جديدة هنا
const COUNTRIES = {
  EG: { name: 'مصر', tz: 'Africa/Cairo', currency: 'ج.م', dial: '20', speech: 'ar-EG', weekend: [5, 6], mobile: /^1[0125]\d{8}$/, phone: '01012345678',
    methods: { cash: 'كاش', instapay: 'إنستاباي', wallet: 'محفظة موبايل', bank: 'تحويل بنكي', card: 'كارت' }, hijri: 0, open: '07:30', close: '16:00' },
  SA: { name: 'السعودية', tz: 'Asia/Riyadh', currency: 'ر.س', dial: '966', speech: 'ar-SA', weekend: [5, 6], mobile: /^5\d{8}$/, phone: '0512345678',
    methods: { cash: 'كاش', mada: 'مدى', stc: 'STC Pay', bank: 'تحويل بنكي', card: 'بطاقة ائتمان' }, hijri: 1, open: '07:00', close: '15:00' },
};
const of = (code) => COUNTRIES[code] || COUNTRIES.EG;

// الموبايل بيتحفظ بصيغة واحدة فيها كود البلد (+20... أو +966...)، أيًا كانت الطريقة اللي اتكتب بيها
function mobile(raw) {
  const s = String(raw ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^\d+]/g, '').replace(/^00/, '+');
  for (const c of Object.values(COUNTRIES)) {
    const n = s.replace(new RegExp(`^\\+?${c.dial}0?(?=\\d{9,10}$)`), '').replace(/^0/, '');
    if (c.mobile.test(n) && !(s.startsWith('+') && !s.startsWith(`+${c.dial}`))) return `+${c.dial}${n}`;
  }
  // رقم من بلد تانية يتقبل لو مكتوب بكود البلد
  if (/^\+[1-9]\d{8,14}$/.test(s) && !Object.values(COUNTRIES).some((c) => s.startsWith(`+${c.dial}`))) return s;
  return null;
}
module.exports = { COUNTRIES, of, mobile };
