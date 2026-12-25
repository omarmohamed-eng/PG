// تخصيص المدرسة: الشكل، الأقسام المفتوحة، الأسماء، الصلاحيات، القوايم، والتنبيهات
const U = require('./util');
const { bad, text, need, num, money, HttpError } = U;

// الأقسام اللي المدرسة تقدر تقفلها. الأساس (الحضور والجدول والحصص الإضافية والرسايل) دايماً شغال
const MODS = ['swaps', 'duty', 'exams', 'gen', 'tasks', 'meetings', 'rooms', 'requests', 'assets', 'docs', 'polls', 'events', 'box', 'plan', 'score', 'papers', 'kudos', 'follow', 'reports', 'daily', 'tv'];
// مين يقدر يعمل إيه. المدير ليه كل حاجة دايماً. choose = الوظايف اللي ينفع تاخد الصلاحية
const PERMS = {
  leave: { on: ['deputy'], choose: ['deputy', 'supervisor'] }, pay: { on: ['deputy', 'accountant'], choose: ['deputy', 'accountant'] },
  swap: { on: ['deputy', 'supervisor'], choose: ['deputy', 'supervisor'] }, duty: { on: ['deputy'], choose: ['deputy', 'supervisor'] }, exam: { on: ['deputy'], choose: ['deputy', 'supervisor'] }, gen: { on: ['deputy'], choose: ['deputy'] },
  task: { on: ['deputy', 'supervisor'], choose: ['deputy', 'supervisor', 'teacher', 'accountant'] }, meeting: { on: ['deputy', 'supervisor'], choose: ['deputy', 'supervisor', 'accountant'] },
  room: { on: ['deputy'], choose: ['deputy', 'supervisor'] }, request: { on: ['deputy'], choose: ['deputy', 'supervisor', 'accountant'] }, asset: { on: ['deputy', 'accountant'], choose: ['deputy', 'supervisor', 'accountant'] },
  doc: { on: ['deputy', 'supervisor'], choose: ['deputy', 'supervisor', 'teacher'] }, poll: { on: ['deputy', 'supervisor'], choose: ['deputy', 'supervisor'] }, event: { on: ['deputy'], choose: ['deputy', 'supervisor'] }, box: { on: [], choose: ['deputy'] },
  plan: { on: ['deputy', 'supervisor'], choose: ['deputy', 'supervisor'] }, score: { on: ['deputy'], choose: ['deputy', 'supervisor'] }, paper: { on: ['deputy'], choose: ['deputy', 'accountant'] }, kudos: { on: ['deputy', 'supervisor', 'teacher', 'accountant'], choose: ['deputy', 'supervisor', 'teacher', 'accountant'] },
};
const WEIGHTS = { attendance: 20, ontime: 15, visits: 25, preps: 15, plan: 15, tasks: 5, extras: 5 };
const ALERTS = {
  late: { on: 1, n: 3, to: 'managers', max: 30 }, absent: { on: 1, n: 3, to: 'managers', max: 30 }, prep: { on: 1, n: 3, to: 'self', max: 6 },
  paper: { on: 1, n: 30, to: 'both', max: 180 }, task: { on: 1, n: 1, to: 'both', max: 30 }, plan: { on: 1, n: 7, to: 'both', max: 60 },
};
const DEFAULTS = {
  color: '#9c3b2c', logo: null, hero: null, motto: '', off: [], names: {}, roles: {}, perms: {}, leave_types: [], extra_types: [], profile_fields: [],
  weights: WEIGHTS, show_score: 1, swap_ok: 1, alerts: ALERTS, home: [], tv: { covers: 1, duty: 1, events: 1, kudos: 1, notice: '' }, tv_token: null,
  gen: { same_day: 1, run: 4 }, hijri: null, // التاريخ الهجري: من غير اختيار يمشي على بلد المدرسة
};
const uid = () => `x${U.crypto.randomBytes(4).toString('hex')}`;

module.exports = ({ q }) => {
  const raw = (s) => JSON.parse(q('SELECT data FROM prefs WHERE school_id = ?').get(s.id)?.data || '{}');
  function prefs(s) {
    const d = raw(s), o = { ...DEFAULTS, ...d };
    o.tv = { ...DEFAULTS.tv, ...d.tv }; o.weights = { ...WEIGHTS, ...d.weights }; o.gen = { ...DEFAULTS.gen, ...d.gen };
    o.alerts = Object.fromEntries(Object.entries(ALERTS).map(([k, v]) => [k, { ...v, ...d.alerts?.[k], max: v.max }]));
    return o;
  }
  const save = (s, patch) => q('INSERT INTO prefs (school_id, data) VALUES (?,?) ON CONFLICT (school_id) DO UPDATE SET data = excluded.data').run(s.id, JSON.stringify({ ...raw(s), ...patch }));
  const allowed = (s, u, key) => u.role === 'principal' || (PERMS[key].choose.includes(u.role) && (prefs(s).perms[key] ?? PERMS[key].on).includes(u.role));
  const can = (key) => (req, _res, next) => next(allowed(req.school, req.user, key) ? undefined : new HttpError(403, 'مش من صلاحياتك'));
  const mod = (key) => (req, _res, next) => next(prefs(req.school).off.includes(key) ? new HttpError(403, 'القسم ده مقفول من إعدادات المدرسة') : undefined);

  // فحص أي تعديل قبل الحفظ، والخانات الغريبة تتساب
  function clean(s, b) {
    const cur = prefs(s), o = {};
    if (b.color !== undefined) { if (!/^#[0-9a-f]{6}$/i.test(b.color)) throw bad('اللون مش صحيح'); o.color = b.color.toLowerCase(); }
    for (const k of ['logo', 'hero']) if (b[k] !== undefined) {
      const f = b[k] && q("SELECT id FROM files WHERE id = ? AND school_id = ? AND private = 0 AND mime LIKE 'image/%'").get(Number(b[k]) || 0, s.id);
      if (b[k] && !f) throw bad('الصورة مش موجودة'); o[k] = f ? f.id : null;
    }
    if (b.motto !== undefined) o.motto = text(b.motto, 120);
    if (b.off !== undefined) o.off = MODS.filter((k) => b.off.includes(k));
    if (b.names !== undefined) o.names = Object.fromEntries(Object.entries(b.names).filter(([k]) => /^[a-z]{2,12}$/.test(k)).map(([k, v]) => [k, text(v, 30)]).filter(([, v]) => v).slice(0, 60));
    if (b.roles !== undefined) o.roles = Object.fromEntries(['principal', 'deputy', 'supervisor', 'teacher', 'accountant'].map((k) => [k, text(b.roles[k], 24)]).filter(([, v]) => v));
    if (b.perms !== undefined) o.perms = Object.fromEntries(Object.entries(PERMS).map(([k, p]) => [k, p.choose.filter((r) => (b.perms[k] ?? cur.perms[k] ?? p.on).includes(r))]));
    const list = (a, max) => { if (!Array.isArray(a) || a.length > max) throw bad(`أقصى عدد ${max}`); return a; };
    const keep = (k, old) => (old.some((x) => x.k === k) ? k : uid());
    if (b.leave_types !== undefined) o.leave_types = list(b.leave_types, 15).map((x) => ({ k: keep(x.k, cur.leave_types), name: need(x.name, 'اكتب اسم نوع الإجازة', 40), balance: x.balance ? 1 : 0 }));
    if (b.extra_types !== undefined) o.extra_types = list(b.extra_types, 15).map((x) => ({ k: keep(x.k, cur.extra_types), name: need(x.name, 'اكتب اسم نوع الحصة', 40), rate: x.rate === '' || x.rate == null ? null : money(x.rate, { name: 'سعر الحصة' }) }));
    if (b.profile_fields !== undefined) o.profile_fields = list(b.profile_fields, 12).map((x) => ({ k: keep(x.k, cur.profile_fields), name: need(x.name, 'اكتب اسم الخانة', 40) }));
    if (b.weights !== undefined) { o.weights = Object.fromEntries(Object.keys(WEIGHTS).map((k) => [k, num(b.weights[k] ?? 0, { min: 0, max: 100, int: true, name: 'الوزن' })])); if (!Object.values(o.weights).some(Boolean)) throw bad('لازم بند واحد على الأقل يكون له وزن'); }
    for (const k of ['show_score', 'swap_ok', 'hijri']) if (b[k] !== undefined) o[k] = b[k] ? 1 : 0;
    if (b.alerts !== undefined) o.alerts = Object.fromEntries(Object.entries(ALERTS).map(([k, v]) => { const x = b.alerts[k] || cur.alerts[k]; return [k, { on: x.on ? 1 : 0, n: num(x.n, { min: 1, max: v.max, int: true, name: 'الرقم' }), to: ['self', 'managers', 'both'].includes(x.to) ? x.to : v.to }]; }));
    if (b.tv !== undefined) o.tv = { ...Object.fromEntries(['covers', 'duty', 'events', 'kudos'].map((k) => [k, b.tv[k] ? 1 : 0])), notice: text(b.tv.notice, 200) };
    if (b.gen !== undefined) o.gen = { same_day: num(b.gen.same_day, { min: 1, max: 3, int: true, name: 'عدد الحصص' }), run: num(b.gen.run, { min: 2, max: 8, int: true, name: 'الحصص المتتالية' }) };
    return o;
  }
  // تفضيلات الشخص نفسه: حجم الخط، الوضع الليلي، وترتيب الصفحة الرئيسية
  const mine = (u) => ({ size: 1, dark: 'off', home: null, pins: [], ...JSON.parse(q('SELECT data FROM user_prefs WHERE user_id = ?').get(u.id)?.data || '{}') });
  const hijri = (s) => prefs(s).hijri ?? U.countryOf(s.country).hijri;
  return { mine, prefs, hijri, save, allowed, can, mod, clean };
};
Object.assign(module.exports, { MODS, PERMS, ALERTS, WEIGHTS });
