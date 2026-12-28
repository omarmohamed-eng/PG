// إعدادات كل حضانة، بقيمة افتراضية لكل خانة
const { countryOf, isTime, bad, num, money, text } = require('./util');
const ALLERGENS = { egg: 'بيض', milk: 'لبن', nuts: 'مكسرات', peanut: 'فول سوداني', fish: 'سمك', wheat: 'قمح', sesame: 'سمسم', soy: 'صويا', berry: 'فراولة', other: 'حاجة تانية' };
const COLORS = ['violet', 'teal', 'blue', 'rose', 'orange'];
const PARTS = ['games', 'leads', 'events', 'menu', 'meds', 'expenses', 'staff', 'reports'];
const base = (n) => { const c = countryOf(n.country); return { motto: '', logo: null, color: 'violet', open: c.open, close: c.close, due_day: 5, auto_invoice: 1, sibling_pct: 10, vat: 0, pay_info: {}, late_note: '',
  approve_posts: 0, need_code: 0, fever: 37.8, chat_from: '08:00', chat_to: '18:00', quiet_from: '21:00', quiet_to: '07:00', game_min: 20, off: [], bank: '' }; };
const read = (n) => ({ ...base(n), ...JSON.parse(n.settings || '{}') });
// بيتحفظ المعروف بس، وكل خانة بفحصها
function clean(n, b) {
  const s = read(n), o = {};
  const time = (k) => { if (b[k] !== undefined) { if (!isTime(b[k])) throw bad('الوقت غير صحيح'); o[k] = b[k]; } };
  for (const k of ['open', 'close', 'chat_from', 'chat_to', 'quiet_from', 'quiet_to']) time(k);
  for (const k of ['auto_invoice', 'approve_posts', 'need_code']) if (b[k] !== undefined) o[k] = Number(b[k]) ? 1 : 0;
  if (b.motto !== undefined) o.motto = text(b.motto, 120);
  if (b.color !== undefined) { if (!COLORS.includes(b.color)) throw bad('اللون غير صحيح'); o.color = b.color; }
  if (b.due_day !== undefined) o.due_day = num(b.due_day, { min: 1, max: 28, int: true, name: 'يوم الاستحقاق' });
  if (b.sibling_pct !== undefined) o.sibling_pct = num(b.sibling_pct, { max: 100, name: 'خصم الإخوات' });
  if (b.vat !== undefined) o.vat = num(b.vat, { max: 50, name: 'نسبة الضريبة' });
  if (b.fever !== undefined) o.fever = num(b.fever, { min: 37, max: 40, name: 'درجة الحرارة' });
  if (b.game_min !== undefined) o.game_min = num(b.game_min, { min: 5, max: 120, int: true, name: 'وقت اللعب' });
  if (b.pay_info !== undefined) o.pay_info = Object.fromEntries(Object.keys(countryOf(n.country).methods).filter((k) => k !== 'cash' && text(b.pay_info?.[k], 120)).map((k) => [k, text(b.pay_info[k], 120)]));
  if (b.off !== undefined) o.off = PARTS.filter((k) => (b.off || []).includes(k));
  if (b.logo === null || Number.isInteger(b.logo)) o.logo = b.logo;
  return { ...s, ...o };
}
module.exports = { ALLERGENS, COLORS, PARTS, read, clean, money };
