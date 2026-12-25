// كل الحسابات هنا، من غير أي واجهة، عشان نقدر نختبرها لوحدها.
export const OZ = 31.1034768;
const DAY = 86400e3;
const pad = (n) => String(n).padStart(2, '0');
const utc = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const iso = (d) => d.toISOString().slice(0, 10);
export const localISO = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (s, n) => iso(new Date(utc(s).getTime() + n * DAY));
export const diffDays = (a, b) => Math.round((utc(b) - utc(a)) / DAY);
export const dayOf = (s) => Number(s.slice(8, 10));
// يوم 31 بيبقى آخر يوم في الشهر القصير، ويرجع 31 تاني بعده
export function addMonths(s, n, anchor = dayOf(s)) {
  const d = utc(s), y = d.getUTCFullYear(), m = d.getUTCMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m, Math.min(anchor, last))));
}
export function advance(date, cyc, anchor) {
  if (!cyc || cyc.u === 'once') return null;
  if (cyc.u === 'day') return addDays(date, cyc.n);
  if (cyc.u === 'week') return addDays(date, 7 * cyc.n);
  return addMonths(date, cyc.u === 'year' ? 12 * cyc.n : cyc.n, anchor);
}
export function monthly(amt, cyc) {
  if (!cyc || cyc.u === 'once') return 0;
  const per = { day: 365.25 / 12, week: 365.25 / 84, month: 1, year: 1 / 12 }[cyc.u];
  return amt * per / cyc.n;
}
// مواعيد التجديد بين تاريخين (الاتنين داخلين)
export function occurrences(r, from, to, max = 400) {
  const out = []; let d = r.next, left = r.left ?? Infinity;
  for (let i = 0; d && d <= to && left > 0 && i < 5000 && out.length < max; i++, left--) {
    if (d >= from) out.push(d);
    d = advance(d, r.cyc, r.ad);
  }
  return out;
}
export function period(date, startDay = 1) {
  const first = `${date.slice(0, 8)}${pad(startDay)}`;
  const from = date >= first ? first : addMonths(first, -1);
  return { from, to: addDays(addMonths(from, 1), -1) };
}

export function convert(amt, from, to, fx) {
  if (from === to) return amt;
  if (!fx?.[from] || !fx?.[to]) return null;
  return amt / fx[from] * fx[to];
}
export function gramPrice(karat, usdOz, cur, fx, adj = 1) {
  if (!usdOz) return null;
  const c = convert(usdOz / OZ * karat / 24, 'USD', cur, fx);
  return c === null ? null : c * adj;
}

const live = (st, t) => Object.values(st.recs).filter((r) => r.t === t && !r.del);
export const settingsOf = (st) => ({ base: 'EGP', start: 1, budgets: {}, adj: 1, lang: 'ar', ...st.recs.settings });

// كل الأرقام اللي الشاشات محتاجاها، في مكان واحد
export function view(st, rates, today) {
  const S = settingsOf(st), fx = rates?.fx?.rates, usdOz = rates?.gold?.usdOz;
  const missing = new Set();
  const toBase = (amt, cur) => { const v = convert(amt, cur, S.base, fx); if (v === null) { if (amt) missing.add(cur); return 0; } return v; };
  const expBase = (e) => (e.fxb === S.base && e.fx ? e.amt * e.fx : toBase(e.amt, e.cur));
  const exps = live(st, 'exp'), incs = live(st, 'inc'), deps = live(st, 'dep');
  const rens = live(st, 'ren').sort((a, b) => (a.next < b.next ? -1 : a.next > b.next ? 1 : a.id < b.id ? -1 : 1));
  const active = rens.filter((r) => !r.paused && !r.done);
  const goalCur = Object.fromEntries(live(st, 'goal').map((g) => [g.id, g.cur]));
  const depBase = (d) => (goalCur[d.goal] ? toBase(d.amt, goalCur[d.goal]) : 0);
  const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);

  const month = (p) => {
    const inP = (d) => d >= p.from && d <= p.to;
    const income = sum(incs, (i) => (i.monthly ? (i.d <= p.to && (!i.end || i.end >= p.from)) : inP(i.d)) ? toBase(i.amt, i.cur) : 0);
    const list = exps.filter((e) => inP(e.d));
    const cats = {};
    for (const e of list) cats[e.cat] = (cats[e.cat] || 0) + expBase(e);
    return { ...p, income, list, cats, spent: sum(list, expBase), saved: sum(deps.filter((d) => inP(d.d) && !d.pre), depBase) };
  };
  const now = month(period(today, S.start));
  // اللي لسه هيتسحب قبل آخر الشهر، ومعاه أي حاجة فات ميعادها
  const due = active.filter((r) => r.amt > 0).flatMap((r) => occurrences(r, '0000-01-01', now.to).map((d) => ({ r, d, base: toBase(r.amt, r.cur) })));
  const reserved = sum(due, (x) => x.base);
  const remaining = now.income - now.spent - now.saved - reserved;
  const daysLeft = diffDays(today, now.to) + 1;
  const perDay = Math.max(0, remaining / daysLeft);

  const gold = live(st, 'gold').map((g) => {
    const price = gramPrice(g.k, usdOz, S.base, fx, S.adj), value = price === null ? null : price * g.g;
    const cost = g.cost ? toBase(g.cost, g.cur) : null;
    return { ...g, price, value, cost0: cost, profit: value !== null && cost ? value - cost : null };
  });
  const goldValue = sum(gold, (g) => g.value || 0);
  const withCost = gold.filter((g) => g.profit !== null), goldCost = sum(withCost, (g) => g.cost0), goldProfit = sum(withCost, (g) => g.profit);
  const cash = live(st, 'cash').map((c) => ({ ...c, base: toBase(c.amt, c.cur) }));
  const cashValue = sum(cash, (c) => c.base), pots = sum(deps, depBase);
  const debts = live(st, 'debt').map((d) => ({ ...d, left: Math.max(0, d.amt - (d.paid || 0)), base: toBase(Math.max(0, d.amt - (d.paid || 0)), d.cur) }));
  const owedToMe = sum(debts.filter((d) => d.dir === 'them'), (d) => d.base), iOwe = sum(debts.filter((d) => d.dir === 'me'), (d) => d.base);
  const net = goldValue + cashValue + pots + owedToMe - iOwe;

  const subs = active.filter((r) => r.kind === 'sub');
  const subsMonthly = sum(subs, (r) => toBase(monthly(r.amt, r.cyc), r.cur));
  const commit = sum(active, (r) => toBase(monthly(r.amt || 0, r.cyc), r.cur));
  // متوسط الصرف الحر: آخر 3 شهور كاملة فيها بيانات، ولو مفيش نقدّر من الشهر ده
  const past = [1, 2, 3].map((n) => month(period(addMonths(now.from, -n), S.start))).filter((m) => m.list.length);
  const free = (m) => sum(m.list.filter((e) => !e.ren), expBase);
  const elapsed = diffDays(now.from, today) + 1, len = diffDays(now.from, now.to) + 1;
  const variable = past.length ? sum(past, free) / past.length : free(now) / Math.max(elapsed, 5) * len;
  const salary = sum(incs.filter((i) => i.monthly && i.d <= today && (!i.end || i.end >= today)), (i) => toBase(i.amt, i.cur));
  const surplus = salary - commit - variable;

  const goals = live(st, 'goal').sort((a, b) => a.c - b.c).map((g) => {
    const own = deps.filter((d) => d.goal === g.id);
    const saved = g.src === 'all' ? (convert(net, S.base, g.cur, fx) ?? 0) : sum(own, (d) => d.amt);
    return { ...g, deps: own, saved, ...plan({ target: g.target, saved, by: g.d, today, surplus: convert(surplus, S.base, g.cur, fx) ?? 0 }) };
  });
  return { S, now, month, due, reserved, remaining, daysLeft, perDay, gold, goldValue, goldCost, goldProfit, cash, cashValue, pots, debts, owedToMe, iOwe, net, rens, active, subs, subsMonthly, commit, variable, salary, surplus, goals, exps, incs, toBase, expBase, missing: [...missing] };
}

// التارجت: محتاج كام في الشهر، وهيوصل إمتى لو كمل كده
export function plan({ target, saved, by, today, surplus }) {
  const left = Math.max(0, target - saved), pct = target > 0 ? Math.min(1, Math.max(0, saved / target)) : 0;
  if (!left) return { left, pct, status: 'done' };
  const months = by ? Math.max(diffDays(today, by) / (365.25 / 12), 0) : null;
  const need = months === null ? null : left / Math.max(months, 1);
  const n = surplus > 0 ? Math.ceil(left / surplus) : null;
  const eta = n !== null && n <= 600 ? addMonths(today, n) : null;
  const status = by && by < today ? 'late' : surplus <= 0 ? 'stuck' : need === null ? 'open' : need <= surplus ? 'ok' : 'short';
  return { left, pct, months, need, eta, status, gap: need === null ? 0 : Math.max(0, need - surplus) };
}
export function zakat(v, rates) {
  const g = gramPrice(24, rates?.gold?.usdOz, v.S.base, rates?.fx?.rates, 1);
  if (g === null) return null;
  const nisab = 85 * g, pool = v.goldValue + v.cashValue + v.pots;
  return { nisab, pool, due: pool >= nisab ? pool * 0.025 : 0 };
}

// دمج نسختين (موبايل وويب): أحدث تعديل لكل عنصر بيكسب، والمسح بيتسجل كتعديل
export function merge(a, b) {
  const recs = { ...a.recs };
  for (const [id, r] of Object.entries(b.recs)) {
    const o = recs[id];
    if (!o || r.u > o.u || (r.u === o.u && JSON.stringify(r) > JSON.stringify(o))) recs[id] = r;
  }
  return { v: 1, recs };
}

// ---- فهم الكلام: "دفعت 350 جنيه أوبر امبارح" ----
const ONES = { واحد: 1, واحده: 1, اتنين: 2, اثنين: 2, اثنا: 2, تلاته: 3, ثلاثه: 3, تلات: 3, ثلاث: 3, اربعه: 4, اربع: 4, خمسه: 5, خمس: 5, سته: 6, ست: 6, سبعه: 7, سبع: 7, تمانيه: 8, ثمانيه: 8, تمن: 8, تمان: 8, ثمان: 8, تسعه: 9, تسع: 9, عشره: 10, عشر: 10, حداشر: 11, اتناشر: 12, تلتاشر: 13, اربعتاشر: 14, خمستاشر: 15, ستاشر: 16, سبعتاشر: 17, تمنتاشر: 18, تسعتاشر: 19, عشرين: 20, تلاتين: 30, ثلاثين: 30, اربعين: 40, خمسين: 50, ستين: 60, سبعين: 70, تمانين: 80, ثمانين: 80, تسعين: 90, ميه: 100, مايه: 100, ميتين: 200, مايتين: 200, تلتميه: 300, ثلاثمايه: 300, ثلاثميه: 300, ربعميه: 400, اربعمايه: 400, خمسميه: 500, خمسمايه: 500, ستميه: 600, ستمايه: 600, سبعميه: 700, سبعمايه: 700, تمنميه: 800, ثمانمايه: 800, ثمانميه: 800, تسعميه: 900, تسعمايه: 900 };
// نفس الكلمة بتتقال على عملة أكتر من بلد: لو عملة المستخدم منهم فهي المقصودة
const SAME = { SAR: ['QAR', 'OMR', 'YER'], KWD: ['BHD', 'JOD', 'IQD', 'LYD', 'TND', 'DZD'], AED: ['MAD'], EGP: ['GBP', 'SDG'] };
const TZ = { 'Africa/Cairo': 'EGP', 'Asia/Riyadh': 'SAR', 'Asia/Dubai': 'AED', 'Asia/Kuwait': 'KWD', 'Asia/Qatar': 'QAR' };
export const homeCur = (tz = Intl.DateTimeFormat().resolvedOptions().timeZone) => TZ[tz] || 'EGP';
const CUR = [['SAR', /^(ريال|ريالات|sar|riyals?)$/], ['USD', /^(دولار|دولارات|usd|dollars?|\$)$/], ['EUR', /^(يورو|eur|euros?|€)$/], ['AED', /^(درهم|دراهم|aed|dirhams?)$/], ['KWD', /^(دينار|دنانير|kwd)$/], ['GBP', /^(استرليني|gbp|£)$/], ['EGP', /^(جنيه|جنيهات|جنيها|egp|pounds?)$/]];
export const CATS = {
  food: /^(اكل|غدا|غداء|عشا|عشاء|فطار|مطعم|مطاعم|كافيه|قهوه|كوفي|طلبات|بيتزا|برجر|شاورما|كشري|food|lunch|dinner|breakfast|coffee|restaurant|cafe|talabat|hungerstation|jahez|جاهز|هنقرستيشن|كبسه|مندي|بيك|كيتا)$/,
  grocery: /^(بقاله|سوبرماركت|سوبر|ماركت|خضار|فاكهه|كارفور|بنده|لولو|تموينات|عثيم|تميمي|دانوب|groceries|grocery|supermarket|carrefour)$/,
  transport: /^(اوبر|كريم|تاكسي|مواصلات|بنزين|مترو|ديدي|اندرايف|باص|قطر|قطار|باركنج|مواقف|uber|careem|taxi|gas|fuel|bus|metro|train|didi|parking)$/,
  home: /^(ايجار|كهربا|كهرباء|كهرب|مياه|ماء|مويه|غاز|نت|انترنت|بواب|صيانه|عفش|rent|electricity|water|internet|furniture)$/,
  phone: /^(موبايل|شحن|رصيد|باقه|فودافون|اورنج|اتصالات|جوال|موبايلي|زين|stc|mobily|zain|phone|recharge|vodafone|orange)$/,
  health: /^(دكتور|صيدليه|نهدي|دوا|دواء|علاج|تحاليل|مستشفي|كشف|اسنان|doctor|pharmacy|medicine|hospital|dentist)$/,
  shopping: /^(هدوم|لبس|جزمه|شنطه|امازون|نون|شوبنج|clothes|shoes|amazon|noon|shopping|shein|شي ان)$/,
  fun: /^(سينما|خروجه|لعبه|العاب|فسحه|cinema|movie|game|games|outing)$/,
  gym: /^(جيم|نادي|بروتين|gym|club|protein)$/,
  travel: /^(سفر|طيران|فندق|تذكره|travel|flight|hotel|ticket)$/,
  edu: /^(كورس|دروس|درس|مدرسه|جامعه|كتاب|كتب|course|school|university|books?)$/,
  gift: /^(هديه|هدايا|صدقه|تبرع|gift|charity|donation)$/,
  sub: /^(اشتراك|نتفليكس|سبوتيفاي|شاهد|subscription|netflix|spotify)$/,
};
export const digits = (s) => String(s).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/٫/g, '.').replace(/٬/g, ',');
export const num = (s) => { const v = Number(digits(s ?? '').replace(/[,\s]/g, '')); return Number.isFinite(v) ? v : NaN; };
const norm = (s) => digits(s).toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ئ/g, 'ي').replace(/ة/g, 'ه');

export function parseSpeech(text, base, today) {
  const raw = digits(text).replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/(\d)([^\d\s.])/g, '$1 $2').replace(/([$€£])(\d)/g, '$1 $2').split(/[\s،,؛!؟?"«»]+/).filter(Boolean);
  const T = raw.map((w) => norm(w).replace(/\.$/, ''));
  const used = new Set(), out = { type: 'exp', amt: null, cur: base, cat: 'other', note: '', d: today };
  let curSet = false;
  T.forEach((w, i) => { const c = CUR.find(([, re]) => re.test(w)); if (c && !curSet) { out.cur = SAME[c[0]]?.includes(base) ? base : c[0]; curSet = true; used.add(i); } });
  // جنيه مصري / استرليني
  T.forEach((w, i) => { const n = { مصري: 'EGP', سعودي: 'SAR', اماراتي: 'AED', كويتي: 'KWD', امريكي: 'USD' }[w]; if (n && used.has(i - 1)) { out.cur = n; used.add(i); } if (w === 'استرليني' && used.has(i - 1)) { out.cur = 'GBP'; used.add(i); } });
  // المبلغ: رقم أو كلام، والأقرب للعملة أو للفعل هو الأول
  const word = (w) => ONES[w] ?? (/^[وب]/.test(w) ? ONES[w.slice(1)] : undefined);
  const isK = (w) => /^و?(الف|الاف|تلاف|k|thousand)$/.test(w), isM = (w) => /^و?(مليون|million|m)$/.test(w);
  for (let i = 0; i < T.length && out.amt === null; i++) {
    let total = 0, part = 0, any = false, j = i;
    for (; j < T.length; j++) {
      const w = T[j];
      if (/^\d+(\.\d+)?$/.test(w)) { if (any && !(part === 0)) break; part += Number(w); any = true; }
      else if (word(w) !== undefined) { part += word(w); any = true; }
      else if (isK(w)) { total += (part || 1) * 1000; part = 0; any = true; }
      else if (/^و?الفين$/.test(w)) { total += 2000; any = true; }
      else if (isM(w)) { total += (part || 1) * 1e6; part = 0; any = true; }
      else if (any && /^و?(نص|half)$/.test(w)) { if (total && !part) total += 500; else part += 0.5; }
      else break;
    }
    if (any) { out.amt = total + part; for (let k = i; k < j; k++) used.add(k); }
  }
  const mark = (re, f) => T.forEach((w, i) => { if (re.test(w)) { used.add(i); f?.(); } });
  mark(/^(قبضت|مرتب|مرتبي|المرتب|راتب|راتبي|الراتب|استلمت|جالي|دخل|كسبت|received|salary|earned|got)$/, () => { out.type = 'inc'; });
  // بونص أو مكافأة: دخل، إلا لو الكلام عن حاجة اتصرفت
  if (T.some((w) => /^(ال)?(بونص|بونس|مكافاه|حافز|عموله)$|^(bonus|commission)$/.test(w)) && !T.some((w) => /^(دفعت|صرفت|اشتريت|شريت|سددت|جبت|paid|spent|bought)$/.test(w))) { out.type = 'inc'; out.bonus = true; }
  mark(/^(حوشت|وفرت|ادخرت|شلت|saved)$/, () => { out.type = 'dep'; });
  mark(/^(امبارح|امس|البارح|البارحه|yesterday)$/, () => { out.d = addDays(today, -1); });
  mark(/^(اول)$/, () => { if (T.includes('امبارح') || T.includes('امس')) out.d = addDays(today, -2); });
  mark(/^(دفعت|صرفت|اشتريت|شريت|سددت|جبت|انهارده|النهارده|اليوم|paid|spent|bought|today|on|for|i|علي|في|من|ب|بـ)$/);
  outer: for (const w of T) for (const v of [w, w.replace(/^(وال|بال|لل|ال)/, ''), w.replace(/^[لبو]/, '')]) for (const [c, re] of Object.entries(CATS)) if (re.test(v)) { out.cat = c; break outer; }
  out.note = raw.filter((_, i) => !used.has(i)).join(' ').slice(0, 80);
  return out;
}

// ---- ملف تقويم فيه كل التجديدات، بيشتغل على أي موبايل حتى الآيفون ----
export function calendar(rens, title, stamp) {
  const esc = (s) => String(s).replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
  const fold = (l) => { const out = []; let cur = '', n = 0; for (const ch of l) { const b = new TextEncoder().encode(ch).length; if (n + b > 73) { out.push(cur); cur = ' '; n = 1; } cur += ch; n += b; } return [...out, cur].join('\r\n'); };
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DigiTell//Fakkarni//AR', 'CALSCALE:GREGORIAN'];
  for (const r of rens) {
    const day = r.next.replaceAll('-', '');
    L.push('BEGIN:VEVENT', `UID:${r.id}@fakkarni`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day}`, `SUMMARY:${esc(title(r))}`);
    if (r.cyc.u !== 'once') {
      const f = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[r.cyc.u], ad = r.ad || dayOf(r.next);
      // يوم 29-31: آخر يوم موجود في الشهر، بدل ما التقويم يفوّت الشهر القصير
      const by = ad > 28 && (r.cyc.u === 'month' || r.cyc.u === 'year') ? `;${r.cyc.u === 'year' ? `BYMONTH=${Number(r.next.slice(5, 7))};` : ''}BYMONTHDAY=${Array.from({ length: ad - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1` : '';
      L.push(`RRULE:FREQ=${f};INTERVAL=${r.cyc.n}${r.left ? `;COUNT=${r.left}` : ''}${by}`);
    }
    for (const n of r.rem || []) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(title(r))}`, `TRIGGER:${n === 0 ? 'PT10H' : n === 1 ? '-PT14H' : `-P${n - 1}DT14H`}`, 'END:VALARM');
    L.push('END:VEVENT');
  }
  return `${[...L, 'END:VCALENDAR'].map(fold).join('\r\n')}\r\n`;
}
