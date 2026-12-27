// يفهم رسالة العميل المكتوبة أو المنطوقة ويطلع منها بيانات الشحنة.
// قواعد ثابتة من غير خدمة خارجية، والنتيجة دايماً بتتراجع من الموظف قبل الحفظ.
const { COUNTRIES } = require('./countries');

// كل حرف يتبدل بحرف واحد، عشان الأماكن في النص الأصلي تفضل زي ما هي
const norm = (s) => s.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase();
const clean = (s) => String(s || '').replace(/[\u064B-\u065F\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.').replace(/(\d)[,٬](?=\d{3}(?!\d))/g, '$1').replace(/\r/g, '');

const AREAS = {
  EG: {
    'القاهرة': ['مدينة نصر', 'المعادي', 'مصر الجديدة', 'التجمع الخامس', 'التجمع الأول', 'التجمع', 'شبرا', 'حلوان', 'الرحاب', 'مدينتي', 'الزيتون', 'عين شمس', 'المقطم', 'الزمالك', 'وسط البلد', 'النزهة', 'المرج', 'المطرية', 'الشروق', 'العبور', 'السلام', 'حدائق القبة', 'العباسية', 'جاردن سيتي'],
    'الجيزة': ['المهندسين', 'الدقي', 'الهرم', 'فيصل', '6 أكتوبر', 'السادس من أكتوبر', 'أكتوبر', 'الشيخ زايد', 'إمبابة', 'العجوزة', 'حدائق الأهرام', 'بولاق الدكرور', 'المنيب'],
    'الإسكندرية': ['سموحة', 'سيدي جابر', 'العجمي', 'المنتزه', 'ميامي', 'سيدي بشر', 'محرم بك', 'لوران', 'جليم', 'المندرة', 'العصافرة', 'رشدي', 'ستانلي'],
  },
  SA: {
    'الرياض': ['الملقا', 'العليا', 'النرجس', 'الياسمين', 'السليمانية', 'حطين', 'الصحافة', 'العقيق', 'قرطبة', 'الربيع', 'الملز', 'اليرموك', 'النسيم', 'العارض', 'القيروان', 'الربوة', 'المونسية', 'الشفا', 'العزيزية', 'ظهرة لبن', 'الروضة', 'النخيل', 'الورود'],
    'جدة': ['الحمراء', 'الصفا', 'المروة', 'أبحر', 'السلامة', 'البوادي', 'الزهراء', 'الشاطئ', 'المحمدية', 'الفيصلية', 'السامر', 'النعيم'],
    'الدمام': ['الشاطئ الغربي', 'المزروعية', 'الجلوية', 'أحد', 'بدر'], 'الخبر': ['العقربية', 'الثقبة', 'الراكة', 'الحزام الذهبي'],
  },
};
const ALIAS = {
  EG: { 'القاهرة': ['cairo', 'مصر'], 'الجيزة': ['giza', 'جيزة'], 'الإسكندرية': ['alexandria', 'alex', 'اسكندرية', 'اسكندريه', 'سكندرية'], 'دمياط': ['damietta'], 'بورسعيد': ['port said', 'بور سعيد'], 'السويس': ['suez'], 'الإسماعيلية': ['ismailia', 'اسماعيلية'], 'العاشر من رمضان': ['العاشر', '10th of ramadan'], 'المنصورة': ['mansoura', 'منصورة'], 'طنطا': ['tanta'], 'المنيا': ['minya'], 'أسيوط': ['assiut', 'asyut'], 'سوهاج': ['sohag'], 'قنا': ['qena'], 'الأقصر': ['luxor'], 'أسوان': ['aswan'], 'الغردقة': ['hurghada', 'غردقة'] },
  SA: { 'الرياض': ['riyadh'], 'جدة': ['jeddah', 'jidda'], 'مكة': ['makkah', 'mecca', 'مكة المكرمة'], 'المدينة المنورة': ['madinah', 'medina', 'المدينة'], 'الدمام': ['dammam'], 'الخبر': ['khobar'], 'بريدة': ['buraydah', 'القصيم'], 'تبوك': ['tabuk'], 'حائل': ['hail'], 'أبها': ['abha'], 'جازان': ['jazan', 'جيزان'], 'نجران': ['najran'], 'الطائف': ['taif'], 'الأحساء': ['ahsa', 'الهفوف', 'الحسا'] },
};
const PHONE = {
  EG: /(?<!\d)(?:(?:\+|00)?20[ \t-]*)?0?(1[0125](?:[ \t-]*\d){8})(?!\d)/g,
  SA: /(?<!\d)(?:(?:\+|00)?966[ \t-]*)?0?(5(?:[ \t-]*\d){8})(?!\d)/g,
};
const L = '[\\u0621-\\u064Aa-z]';
const word = (w) => new RegExp(`(?<!${L})(?:و?ب|و?ل|و?ف)?${norm(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!${L})`, 'g');
const N = '(\\d+(?:\\.\\d+)?)';
const MONEY = `(?:جنيه(?:ا)?|جنيها|ج\\.?م|ج|ريال|ر\\.?س|ر|egp|sar|le)(?!${L})`;
const LABELS = [
  ['to_name', /^(?:ال)?(?:اسم(?: (?:العميل|المستلم|الزبون))?|عميل|مستلم|name|customer)\s*[:：=\-]\s*/],
  ['phone', /^(?:رقم )?(?:ال)?(?:موبايل|جوال|تليفون|هاتف|تلفون|رقم|واتساب|phone|mobile)(?: \S+)?\s*[:：=\-]\s*/],
  ['to_city', /^(?:ال)?(?:مدينه|محافظه|city)\s*[:：=\-]\s*/],
  ['to_area', /^(?:ال)?(?:حي|منطقه|area|district)\s*[:：=\-]\s*/],
  ['nat_address', /^(?:ال)?عنوان (?:ال)?(?:وطني|مختصر)(?: (?:ال)?مختصر)?\s*[:：=\-]\s*/],
  ['to_street', /^(?:ال)?(?:عنوان(?: بالتفصيل)?|شارع|address|street)\s*[:：=\-]\s*/],
  ['landmark', /^(?:ال)?(?:علامه(?: مميزه)?|معلم|landmark)\s*[:：=\-]\s*/],
  ['content', /^(?:ال)?(?:منتج|منتجات|طلب|صنف|محتوي|اوردر|order|product|items?)\s*[:：=\-]\s*/],
  ['notes', /^(?:ال)?(?:ملاحظات|ملاحظه|ملحوظه|notes?)\s*[:：=\-]\s*/],
  ['money', /^(?:ال)?(?:مبلغ|سعر|حساب|اجمالي|تحصيل|مطلوب|total|price|cod|amount)(?: \S+)?\s*[:：=\-]\s*/],
];
const NOTNAME = new RegExp(`(?<!${L})(?:شارع|ش|طريق|عماره|عمارة|شقه|الدور|دور|برج|فيلا|مبني|حي|منطقه|بجوار|امام|خلف|جنب|قدام|مقابل|قريب|شحنه|طلب|اوردر|سعر|مبلغ|السلام عليكم|وعليكم|صباح|مساء|لو سمحت|عايز|ابغي|توصيل|street|road)(?!${L})`);

function one(country, block) {
  const text = clean(block), out = {}, found = new Set();
  const set = (k, v) => { const x = String(v ?? '').replace(/\s+/g, ' ').replace(/^[\s،,.:\-]+|[\s،,:\-]+$/g, '').trim(); if (x && !out[k]) { out[k] = x.slice(0, 160); found.add(k); } };
  const phones = [...text.matchAll(PHONE[country])].map((m) => '0' + m[1].replace(/\D/g, ''));
  if (phones[0]) set('to_phone', phones[0]);
  const second = phones.find((p) => p !== phones[0]); if (second) set('to_phone2', second);
  // من هنا النص من غير أرقام الجوال، عشان ما تتقريش مبلغ
  let rest = text.replace(PHONE[country], ' ');
  const cut = (re, f) => { const m = new RegExp(re.source, re.flags.replace('g', '')).exec(norm(rest)); if (!m) return false; f(m, rest.slice(m.index, m.index + m[0].length)); rest = rest.slice(0, m.index) + '\n' + rest.slice(m.index + m[0].length); return true; };
  if (country === 'SA') cut(/(?<![a-z\d])([a-z]{4}\s?\d{4})(?!\d)/, (m) => set('nat_address', m[1].replace(/\s/, '').toUpperCase()));
  // المبلغ: رقم جنبه عملة، أو رقم بعد كلمة مبلغ
  const paid = /(?:مدفوع|خالص|paid|من غير تحصيل|بدون تحصيل)/.test(norm(rest));
  const amount = (m) => { if (!found.has('cod')) { out.cod = m[1]; found.add('cod'); } };
  cut(new RegExp(`(?:(?:المبلغ|السعر|الحساب|الاجمالي|التحصيل|تحصيل|المطلوب|سعرها|سعره|total|price|cod|amount)[^\\d\\n]{0,14})?(?<![\\d.])${N}\\s*${MONEY}`), amount)
    || cut(new RegExp(`(?:المبلغ|السعر|الحساب|الاجمالي|التحصيل|تحصيل|المطلوب|سعرها|سعره|كاش|total|price|cod|amount)[^\\d\\n]{0,14}${N}`), amount);
  if (paid && !found.has('cod')) { out.cod = '0'; found.add('cod'); }
  cut(new RegExp(`(?:الوزن\\s*:?\\s*|وزن(?:ها|ه)?\\s*:?\\s*)?${N}\\s*(?:كيلو(?:جرام|غرام)?|كجم|كغم?|kg)(?!${L})`), (m) => set('weight', m[1]));
  cut(new RegExp(`(\\d+)\\s*(?:قطعه|قطع|كرتونه|كراتين|طرود|pcs|pieces)(?!${L})`), (m) => set('pieces', m[1]));
  // السطور اللي ليها عنوان واضح
  const free = []; let address = '';
  for (const line of rest.split('\n')) {
    const l = line.trim(); if (!l) continue;
    const lab = LABELS.map(([k, re]) => [k, re.exec(norm(l))]).find(([, m]) => m);
    if (!lab) { free.push(l); continue; }
    const v = l.slice(lab[1][0].length); if (!['phone', 'money'].includes(lab[0])) { if (lab[0] === 'to_city') free.push(v); else if (lab[0] === 'to_street') { address = v; } else set(lab[0], v); }
  }
  rest = free.join('\n');
  // المدينة بالاسم، ولو مش مكتوبة نعرفها من الحي
  const whole = `${out.to_area || ''}\n${rest}\n${address}`, W = norm(whole);
  const cities = Object.keys(COUNTRIES[country].cities);
  let city = null, at = Infinity, len = 0;
  for (const c of cities) for (const [i, a] of [c, ...(ALIAS[country][c] || [])].entries()) { if (a === 'مصر' && /مصر الجديده/.test(W)) continue; const m = word(a).exec(W); if (m && (m.index < at || (m.index === at && m[0].length > len)) ) { city = c; at = m.index; len = m[0].length; if (i === 0) continue; } }
  let area = null;
  for (const [c, list] of Object.entries(AREAS[country])) { if (city && c !== city && !(country === 'EG' && city === 'القاهرة' && c === 'الجيزة')) continue; for (const a of list) if (word(a).test(W) && (!area || a.length > area[1].length)) area = [c, a]; }
  if (area && (!city || area[0] !== city)) city = area[0];
  if (city) { out.to_city = city; found.add('to_city'); }
  if (area) set('to_area', area[1]);
  cut(/(?<![\u0621-\u064A])(?:بجوار|امام|خلف|جنب|قدام|مقابل|قريب من|قرب|بجانب)\s+[^\n،,]+/, (m, s) => set('landmark', s));
  if (!found.has('to_area')) cut(/(?<![\u0621-\u064A])(?:حي|منطقه)\s+[^\n،,\d]+/, (m, s) => set('to_area', (city ? s.replace(new RegExp(`\\s+${city}.*$`), '') : s).trim().split(/\s+/).slice(1, 4).join(' ')));
  cut(/(?<![\u0621-\u064A])(?:\d+\s+)?(?:شارع|ش|طريق)[\s.]+[^\n،,]+(?:[،,]\s*(?:عماره|شقه|الدور|مبني|رقم|برج|فيلا)[^\n،,]*)*/, (m, s) => set('to_street', s));
  // الاسم: بعد كلمة دالة، أو أول سطر شكله اسم
  if (!found.has('to_name')) cut(new RegExp(`(?:باسم|اسمه|اسمها|شحنه (?:ل|الي )|ابعت (?:ل|الي ))\\s*((?:(?!(?:رقم|رقمه|رقمها|موبايل|جوال|تليفون|في|من|عنوان|عنوانه|عنوانها|ب|مبلغ|سعر)\\s)[\\u0600-\\u06FF]+\\s*){1,4})`), (m, s) => set('to_name', s.slice(s.length - m[1].length)));
  const strip = (l) => { let s = l; if (out.to_area) { const m = new RegExp(`(?:حي|منطقه)\\s+(?=${norm(out.to_area).replace(/[^\u0621-\u064Aa-z\d ]/g, '')})`).exec(norm(s)); if (m) s = s.slice(0, m.index) + s.slice(m.index + m[0].length); } for (const w of [out.to_area, city, ...(ALIAS[country][city] || [])].filter(Boolean)) { const m = word(w).exec(norm(s)); if (m) s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length); } return s; };
  const HELLO = /(?:السلام عليكم(?: ورحمه الله)?(?: وبركاته)?|وعليكم السلام|صباح الخير|مساء الخير|لو سمحت|من فضلك|عايز(?:ه)?|ابغي|ابي|توصيل|اوردر جديد|طلب جديد|شكرا)/g;
  rest = rest.split('\n').map((l) => { let s = l; for (const m of [...norm(l).matchAll(HELLO)].reverse()) s = s.slice(0, m.index) + s.slice(m.index + m[0].length); return s; }).join('\n');
  if (address) set('to_street', strip(address));
  const leftover = [];
  for (const l of rest.split('\n')) for (const part of l.split(/[،,]/)) {
    const s = strip(part).replace(/\s+/g, ' ').replace(/^[\s:.\-/]+|[\s:.\-/]+$/g, '').trim(), words = s.split(' ').filter(Boolean); if (!s) continue;
    if (!found.has('to_name') && !/\d/.test(s) && words.length >= 1 && words.length <= 5 && s.length > 2 && !NOTNAME.test(norm(s)) && !/^(?:رقم|رقمها|رقمه|في|من|الي|و|مدفوع|خالص|كاش|تليفون|موبايل|جوال|العنوان|الاسم|شكرا)$/.test(norm(s))) set('to_name', s.replace(/^(?:الأستاذ[ة]?|الاستاذ[ةه]?|أ\/|م\/|د\/|السيد[ة]?)\s*/, ''));
    else if (s.length > 2 && (/\d/.test(s) || NOTNAME.test(norm(s)))) leftover.push(s);
  }
  if (!found.has('to_street') && leftover.length) set('to_street', leftover.join('، '));
  return out;
}

// أكتر من طلب في رسالة واحدة: كل فقرة فيها رقم جوال جديد هي شحنة
function parseMessage(country, message) {
  const all = clean(message).slice(0, 30000), has = (s) => { return s.search(PHONE[country]) >= 0; };
  const blocks = [];
  for (const p of all.split(/\n\s*\n|\n\s*[-=_*]{3,}\s*\n/)) {
    if (!p.trim()) continue; const last = blocks.at(-1);
    if (last && !(has(last) && has(p))) blocks[blocks.length - 1] = `${last}\n${p}`; else blocks.push(p);
  }
  return blocks.slice(0, 100).map((b) => one(country, b));
}
module.exports = { parseMessage };
