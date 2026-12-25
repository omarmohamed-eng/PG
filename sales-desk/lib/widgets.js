'use strict';
const U = require('./util');
const { bad } = U;
/** Numbers behind dashboards and reports: one metric, split by one thing, over one period. */
const ACT = "FROM activities b JOIN companies c ON c.id=b.company_id", DEAL = 'FROM deals b JOIN companies c ON c.id=b.company_id JOIN stages s ON s.id=b.stage_id', QUO = 'FROM quotes b JOIN companies c ON c.id=b.company_id', PAY = 'FROM payments b JOIN companies c ON c.id=b.company_id';
module.exports = (db, core) => {
  const SUM_D = () => core.markets.sql('b.value', 'b.currency');
  const good = (base) => core.outcomes().filter((o) => base.includes(o.base)).map((o) => `'${o.key}'`).join(',') || "''";
  const M = {
    calls: ['مكالمات', () => [ACT + " WHERE b.type='call'", 'b.at', 'b.user_id']],
    messages: ['رسايل', () => [ACT + " WHERE b.type IN('whatsapp','email')", 'b.at', 'b.user_id']],
    meetings: ['مواعيد اتحددت', () => [ACT + ` WHERE b.outcome IN(${good(['meeting'])})`, 'b.at', 'b.user_id']],
    interested: ['ردود مهتمة', () => [ACT + ` WHERE b.outcome IN(${good(['meeting', 'interested'])})`, 'b.at', 'b.user_id']],
    reached: ['شركات كلمناها', () => [ACT + " WHERE b.type IN('call','whatsapp','email')", 'b.at', 'b.user_id', 'b.company_id', 'distinct']],
    talk: ['دقايق كلام', () => [ACT + " WHERE b.type='call' AND b.secs>0", 'b.at', 'b.user_id', 'b.secs/60.0']],
    companies: ['شركات عندنا', () => ['FROM companies c JOIN companies b ON b.id=c.id WHERE 1=1', null, 'c.owner_id']],
    new_companies: ['شركات جديدة', () => ['FROM companies c JOIN companies b ON b.id=c.id WHERE 1=1', 'c.created_at', 'c.owner_id']],
    open_value: ['قيمة الصفقات المفتوحة', () => [DEAL + " WHERE s.kind='open'", null, 'b.owner_id', SUM_D()], 1],
    open_count: ['صفقات مفتوحة', () => [DEAL + " WHERE s.kind='open'", null, 'b.owner_id']],
    expected: ['المتوقع من المفتوح', () => [DEAL + " WHERE s.kind='open'", null, 'b.owner_id', SUM_D() + '*COALESCE(b.prob,s.prob)/100.0'], 1],
    won_value: ['مبيعات اتقفلت', () => [DEAL + " WHERE s.kind='won'", 'b.closed_at', 'b.owner_id', SUM_D()], 1],
    won_count: ['صفقات اتقفلت', () => [DEAL + " WHERE s.kind='won'", 'b.closed_at', 'b.owner_id']],
    lost_count: ['صفقات مكملتش', () => [DEAL + " WHERE s.kind='lost'", 'b.closed_at', 'b.owner_id']],
    win_rate: ['نسبة القفل', () => [DEAL + " WHERE s.kind<>'open'", 'b.closed_at', 'b.owner_id', "CASE WHEN s.kind='won' THEN 100 ELSE 0 END", 'avg'], 2],
    avg_deal: ['متوسط الصفقة', () => [DEAL + " WHERE s.kind='won'", 'b.closed_at', 'b.owner_id', SUM_D(), 'avg'], 1],
    cycle: ['أيام لحد القفل', () => [DEAL + " WHERE s.kind='won'", 'b.closed_at', 'b.owner_id', 'julianday(b.closed_at)-julianday(b.created_at)', 'avg']],
    quotes: ['عروض أسعار', () => [QUO + ' WHERE 1=1', 'b.created_at', 'b.user_id']],
    quotes_ok: ['عروض اتوافق عليها', () => [QUO + " WHERE b.status='accepted'", 'b.accepted_at', 'b.user_id']],
    paid: ['فلوس اتحصلت', () => [PAY + ' WHERE b.paid_at IS NOT NULL', 'b.paid_at', 'c.owner_id', core.markets.sql('b.amount', 'b.currency')], 1],
    due: ['فلوس لسه متحصلتش', () => [PAY + ' WHERE b.paid_at IS NULL', null, 'c.owner_id', core.markets.sql('b.amount', 'b.currency')], 1],
    late_tasks: ['مهام متأخرة', () => [`FROM tasks b JOIN companies c ON c.id=b.company_id WHERE b.done_at IS NULL AND b.due<'${new Date().toISOString()}'`, null, 'b.user_id']],
  };
  const D = {
    day: 'اليوم', week: 'الأسبوع', month: 'الشهر', user: 'الشخص', country: 'الدولة', industry: 'المجال', segment: 'حجم الشركة', offer: 'بنبيع لهم إيه', status: 'الحالة', source: 'المصدر', tag: 'العلامة', outcome: 'نتيجة المكالمة', stage: 'المرحلة', pipeline: 'مسار البيع', reason: 'السبب',
  };
  const catalog = () => ({ metrics: Object.entries(M).map(([k, m]) => ({ k, label: m[0], unit: m[2] || 0, timed: !!m[1]()[1] })), by: [...Object.entries(D).map(([k, label]) => ({ k, label })), ...db.all("SELECT id,label FROM fields WHERE entity='company' AND type IN('select','check') ORDER BY pos").map((f) => ({ k: 'x' + f.id, label: f.label }))] });
  function run(w, user) {
    const m = M[w.metric]; if (!m) throw bad('الرقم ده مش موجود');
    const [from, date, uid, val = '1', agg = 'sum'] = m[1](), args = []; let sql = '';
    const days = Math.min(730, Math.max(1, Number(w.days) || 30)), end = U.day(), start = U.addDays(end, 1 - days);
    if (date) { sql += ` AND ${date}>=?`; args.push(date === 'b.paid_at' ? U.at(start, '00:00').toISOString() : U.at(start, '00:00').toISOString()); }
    const who = core.can(user, 'see_all') && core.can(user, 'reports') ? (w.who === 'me' ? user.id : Number(w.who) || null) : user.id;
    if (who) { sql += ` AND ${uid}=?`; args.push(who); }
    const by = w.by || ''; if (by && !D[by] && !/^x\d+$/.test(by)) throw bad('التقسيم ده مش موجود');
    const time = ['day', 'week', 'month'].includes(by); if (time && !date) throw bad('الرقم ده ملوش تاريخ. قسمه بحاجة تانية');
    const act = from.startsWith('FROM activities'), deal = from.startsWith('FROM deals');
    if ((by === 'outcome' && !act) || (['stage', 'pipeline'].includes(by) && !deal)) throw bad('التقسيم ده مش مناسب للرقم ده');
    const g = time ? date : { user: uid, country: 'c.main_country', industry: 'c.industry', segment: 'c.segment', offer: 'c.offer', status: 'c.status', source: 'c.source', tag: 'c.tags', outcome: 'b.outcome', stage: 's.name', pipeline: 's.pipeline_id', reason: deal ? 'b.lost_reason' : 'c.reason' }[by] || (by ? `json_extract(c.x,'$.f${by.slice(1)}')` : "''");
    const rows = db.raw.prepare(`SELECT ${g} g,${agg === 'distinct' ? val + ' v,1 n' : `SUM(${val}) v,COUNT(*) n`} ${from}${sql} GROUP BY 1${agg === 'distinct' ? ',2' : ''}`).all(...args);
    const names = by === 'user' ? Object.fromEntries(db.all('SELECT id,name FROM users').map((u) => [u.id, u.name])) : by === 'pipeline' ? Object.fromEntries(db.all('SELECT id,name FROM pipelines').map((u) => [u.id, u.name])) : by === 'tag' ? Object.fromEntries(db.all('SELECT id,name FROM tags').map((u) => [u.id, u.name])) : by === 'status' ? Object.fromEntries(Object.entries(core.statuses()).map(([k, v]) => [k, v[0]])) : by === 'outcome' ? Object.fromEntries(core.outcomes().map((o) => [o.key, o.done])) : null;
    const box = new Map(), put = (k, r) => { const b = box.get(k) || { v: 0, n: 0, set: agg === 'distinct' ? new Set() : null }; if (b.set) b.set.add(r.v); else { b.v += r.v || 0; b.n += r.n; } box.set(k, b); };
    const key = (d) => { const x = U.day(new Date(d)); return by === 'day' ? x : by === 'month' ? x.slice(0, 7) : U.addDays(x, -((U.weekday(x) + 0) % 7)); };
    for (const r of rows) { if (time) { if (r.g) put(key(r.g), r); } else if (by === 'tag') { const t = String(r.g || '').split('|').filter(Boolean); for (const x of t.length ? t : ['']) put(names[x] || 'من غير علامة', r); } else put(by ? (names ? names[r.g] : r.g) || 'غير محدد' : '', r); }
    const end1 = (b) => (b.set ? b.set.size : agg === 'avg' ? (b.n ? b.v / b.n : 0) : b.v);
    if (time) for (let d = start; d <= end; d = U.addDays(d, 1)) { const k = by === 'day' ? d : by === 'month' ? d.slice(0, 7) : U.addDays(d, -U.weekday(d)); if (!box.has(k)) box.set(k, { v: 0, n: 0, set: agg === 'distinct' ? new Set() : null }); }
    const all = new Set(); if (agg === 'distinct') rows.forEach((r) => all.add(r.v));
    const total = agg === 'distinct' ? all.size : agg === 'avg' ? (() => { const n = rows.reduce((a, r) => a + r.n, 0); return n ? rows.reduce((a, r) => a + (r.v || 0), 0) / n : 0; })() : rows.reduce((a, r) => a + (r.v || 0), 0);
    let out = [...box].map(([k, b]) => [k, Math.round(end1(b) * 100) / 100]);
    out = time ? out.sort((a, b) => (a[0] < b[0] ? -1 : 1)) : out.sort((a, b) => b[1] - a[1]);
    const res = { rows: by ? (time ? out : out.slice(0, 60)) : [], total: Math.round(total * 100) / 100, unit: m[2] || 0, label: m[0] };
    if (!by && date && w.compare !== false) { const p = db.raw.prepare(`SELECT ${agg === 'distinct' ? `COUNT(DISTINCT ${val})` : `${agg === 'avg' ? 'AVG' : 'SUM'}(${val})`} v ${from} AND ${date}>=? AND ${date}<?${who ? ` AND ${uid}=?` : ''}`).get(U.at(U.addDays(start, -days), '00:00').toISOString(), U.at(start, '00:00').toISOString(), ...(who ? [who] : [])); res.before = Math.round((p.v || 0) * 100) / 100; }
    return res;
  }
  return { run, catalog };
};
