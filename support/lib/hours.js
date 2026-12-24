// حساب مواعيد الرد بساعات العمل بس. كل اللحظات بالملي ثانية.
const MIN = 60e3, DAY = 864e5;
const fmts = new Map();
function local(ts, tz) {
  let f = fmts.get(tz);
  if (!f) fmts.set(tz, f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  const p = Object.fromEntries(f.formatToParts(ts).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, asUtc: Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) };
}
// لحظة ساعة معينة في يوم معين بتوقيت الشركة، ومرتين عشان يوم تغيير التوقيت الصيفي
function at(day, hhmm, tz) {
  const [h, m] = hhmm.split(':').map(Number), wall = Date.parse(`${day}T00:00:00Z`) + (h * 60 + m) * MIN;
  let ts = wall;
  for (let i = 0; i < 2; i++) ts = wall - (local(ts, tz).asUtc - Math.floor(ts / 1000) * 1000);
  return ts;
}
const nextDay = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
// hours = { tz, week: { 0: [['09:00','17:00']], ... }, holidays: ['2026-12-25'], always: false }
function* spans(from, hours) {
  let day = local(from, hours.tz).day;
  for (let i = 0; i < 400; i++, day = nextDay(day)) {
    if (hours.holidays?.includes(day)) continue;
    for (const [a, b] of hours.week?.[new Date(`${day}T00:00:00Z`).getUTCDay()] || []) {
      const s = at(day, a, hours.tz), e = at(day, b, hours.tz);
      if (e > from) yield [Math.max(s, from), e];
    }
  }
}
function add(from, minutes, hours) {
  if (hours.always) return from + minutes * MIN;
  let left = minutes * MIN;
  for (const [s, e] of spans(from, hours)) { if (e - s >= left) return s + left; left -= e - s; }
  return from + minutes * MIN; // شركة من غير ساعات عمل: نحسبها متواصلة
}
function between(from, to, hours) {
  if (to <= from) return 0;
  if (hours.always) return (to - from) / MIN;
  let sum = 0;
  for (const [s, e] of spans(from, hours)) { if (s >= to) break; sum += Math.min(e, to) - s; }
  return sum / MIN;
}
const isOpen = (ts, hours) => { if (hours.always) return true; for (const [s] of spans(ts, hours)) return s === ts; return false; };
function valid(h) {
  try { new Intl.DateTimeFormat('en', { timeZone: h.tz }); } catch { return false; }
  if (h.always) return true;
  const t = /^([01]\d|2[0-3]):[0-5]\d$/;
  const list = Object.entries(h.week || {});
  return list.some(([, x]) => x.length) && list.every(([d, x]) => /^[0-6]$/.test(d) && Array.isArray(x) && x.every(([a, b], i) => t.test(a) && t.test(b) && a < b && (!i || x[i - 1][1] <= a)))
    && (h.holidays || []).every((d) => /^\d{4}-\d\d-\d\d$/.test(d));
}
module.exports = { add, between, isOpen, local, valid, MIN };
