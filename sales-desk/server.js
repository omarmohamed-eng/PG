'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const U = require('./lib/util');
const { bad } = U;
const { open } = require('./db');
const makeCore = require('./lib/core');
const quotePage = require('./lib/quote-page');

const PUB = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const STATUS = ['new', 'working', 'interested', 'customer', 'resting', 'rejected', 'dnc'];
const COLORS = ['#d4501a', '#5b6bd6', '#157f5b', '#a2489a', '#c26a10', '#2f7f93', '#8a4b3a', '#4d5d2a'];

function createApp(opts = {}) {
  const env = opts.env || process.env;
  const db = open(opts.db || path.join(env.DATA_DIR || path.join(__dirname, 'data'), 'sales.db'));
  const core = makeCore(db, opts);
  const now = core.now;

  if (env.ADMIN_EMAIL && !db.get('SELECT 1 x FROM users WHERE email=?', env.ADMIN_EMAIL)) {
    db.insert('users', { name: env.ADMIN_NAME || 'Admin', email: env.ADMIN_EMAIL, pass: env.ADMIN_PASSWORD ? U.hash(env.ADMIN_PASSWORD) : null, role: 'admin', color: COLORS[0], created_at: now() });
  }

  /* ---------- helpers ---------- */
  const tries = new Map();
  function throttle(key, max, ms) {
    const t = Date.now(), a = (tries.get(key) || []).filter((x) => t - x < ms);
    if (a.length >= max) throw bad('محاولات كتير. جرب بعد شوية', 429);
    a.push(t); tries.set(key, a);
    if (tries.size > 5000) tries.clear();
  }
  const me = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, color: u.color, daily: u.daily, start: u.start, focus: JSON.parse(u.focus), target: u.target, active: u.active });
  const admin = (u) => { if (u.role !== 'admin') throw bad('دي للمدير بس', 403); };
  const company = (id) => { const c = db.get('SELECT * FROM companies WHERE id=?', Number(id)); if (!c) throw bad('الشركة مش موجودة', 404); return c; };
  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, typeof o[k] === 'string' ? o[k].trim() : o[k]]));
  const text = (o) => { for (const k in o) if (o[k] !== null && typeof o[k] !== 'string') throw bad('بيانات غير صحيحة'); else if (o[k] && o[k].length > 4000) throw bad('النص طويل زيادة'); return o; };
  const userId = (v) => { if (v === null || v === '' || v === undefined) return null; const u = db.get('SELECT id FROM users WHERE id=? AND active=1', Number(v)); if (!u) throw bad('الشخص ده مش موجود'); return u.id; };

  function where(q, user) {
    const w = [], a = [];
    if (q.q) { const s = `%${String(q.q).trim().replace(/[%_\\]/g, '\\$&')}%`, p = String(q.q).replace(/[^\d]/g, ''); w.push(`(name LIKE ? ESCAPE '\\' OR domain LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\'${p.length > 4 ? ' OR phones LIKE ?' : ''})`); a.push(s, s, s); if (p.length > 4) a.push(`%${p.replace(/^0+/, '')}%`); }
    for (const [k, col] of [['country', 'main_country'], ['industry', 'industry'], ['segment', 'segment'], ['status', 'status']]) if (q[k]) { const v = String(q[k]).split('|').slice(0, 30); w.push(`${col} IN(${v.map(() => '?').join(',')})`); a.push(...v); }
    if (q.tier) { w.push('tier=?'); a.push(Number(q.tier)); }
    if (q.offer) { w.push('offer LIKE ?'); a.push(`%${q.offer}%`); }
    if (q.owner === 'me') { w.push('owner_id=?'); a.push(user.id); } else if (q.owner === 'none') w.push('owner_id IS NULL'); else if (q.owner) { w.push('owner_id=?'); a.push(Number(q.owner)); }
    if (q.agency) w.push("agency<>''");
    if (q.egypt) w.push("egypt<>'' AND egypt NOT LIKE '%من المكتب%'");
    if (q.has === 'phone') w.push("phones<>''"); if (q.has === 'email') w.push("email<>''");
    return { sql: w.length ? ' WHERE ' + w.join(' AND ') : '', args: a };
  }
  const SORT = { score: 'score DESC,id', name: 'name COLLATE NOCASE,id', last: 'last_contact IS NULL,last_contact DESC,id' };
  const query = (sql, args) => db.raw.prepare(sql).all(...args);

  const DEALS = 'SELECT d.*,c.name cname,c.industry,c.main_country,s.name sname,s.kind,s.prob,s.pos FROM deals d JOIN companies c ON c.id=d.company_id JOIN stages s ON s.id=d.stage_id';

  function report(from, to, uid) {
    const a = U.at(from, '00:00').toISOString(), b = U.at(U.addDays(to, 1), '00:00').toISOString();
    const u = uid ? ' AND a.user_id=' + Number(uid) : '', du = uid ? ' AND d.owner_id=' + Number(uid) : '';
    const acts = db.raw.prepare(`SELECT a.at,a.type,a.outcome,a.user_id FROM activities a WHERE a.at>=? AND a.at<? AND a.type IN('call','whatsapp','email','meeting')${u}`).all(a, b);
    const days = {}; for (let d = from; d <= to; d = U.addDays(d, 1)) days[d] = 0;
    const out = {}, people = {}, types = { call: 0, whatsapp: 0, email: 0, meeting: 0 };
    for (const x of acts) {
      types[x.type]++; const p = people[x.user_id] ||= { calls: 0, messages: 0, meetings: 0 };
      if (x.type === 'call') { const d = U.day(new Date(x.at)); if (d in days) days[d]++; out[x.outcome] = (out[x.outcome] || 0) + 1; p.calls++; } else if (x.type !== 'meeting') p.messages++;
      if (x.outcome === 'meeting') p.meetings++;
    }
    const won = db.raw.prepare(`${DEALS} WHERE s.kind='won' AND d.closed_at>=? AND d.closed_at<?${du}`).all(a, b), lost = db.raw.prepare(`${DEALS} WHERE s.kind='lost' AND d.closed_at>=? AND d.closed_at<?${du}`).all(a, b);
    for (const d of won) { const p = people[d.owner_id] ||= { calls: 0, messages: 0, meetings: 0 }; p.won = (p.won || 0) + d.value; p.deals = (p.deals || 0) + 1; }
    const group = (rows, k) => Object.entries(rows.reduce((o, r) => { const x = r[k] || 'غير محدد'; o[x] = (o[x] || 0) + 1; return o; }, {})).sort((x, y) => y[1] - x[1]);
    const touched = db.raw.prepare(`SELECT c.industry,c.main_country,COUNT(DISTINCT c.id) n,COUNT(DISTINCT CASE WHEN c.status IN('interested','customer') THEN c.id END) good FROM companies c JOIN activities a ON a.company_id=c.id WHERE a.at>=? AND a.at<? AND a.type IN('call','whatsapp','email')${u} GROUP BY c.industry,c.main_country`).all(a, b);
    const roll = (k) => Object.values(touched.reduce((o, r) => { const x = o[r[k]] ||= { name: r[k] || 'غير محدد', n: 0, good: 0 }; x.n += r.n; x.good += r.good; return o; }, {})).sort((x, y) => y.good - x.good || y.n - x.n).slice(0, 8);
    const contacted = db.raw.prepare(`SELECT COUNT(DISTINCT a.company_id) n FROM activities a WHERE a.at>=? AND a.at<? AND a.type IN('call','whatsapp','email')${u}`).get(a, b).n;
    const answered = db.raw.prepare(`SELECT COUNT(DISTINCT a.company_id) n FROM activities a WHERE a.at>=? AND a.at<? AND a.type='call' AND a.outcome IN('meeting','interested','later','not_fit')${u}`).get(a, b).n;
    const good = db.raw.prepare(`SELECT COUNT(DISTINCT a.company_id) n FROM activities a WHERE a.at>=? AND a.at<? AND a.outcome IN('meeting','interested')${u}`).get(a, b).n;
    return { days: Object.entries(days), out, types, people, won: won.reduce((s, d) => s + d.value, 0), wonCount: won.length, lostCount: lost.length, lostWhy: group(lost, 'lost_reason'), industries: roll('industry'), countries: roll('main_country'), funnel: [['اتكلمنا معاهم', contacted], ['ردوا', answered], ['مهتمين أو ميعاد', good], ['اتفقنا', won.length]] };
  }
  function forecast() {
    const m = U.day().slice(0, 7), months = [0, 1, 2].map((i) => { const [y, mo] = m.split('-').map(Number), d = new Date(Date.UTC(y, mo - 1 + i, 1)); return d.toISOString().slice(0, 7); });
    const all = db.all(DEALS), users = db.all('SELECT id,name,color,target FROM users WHERE active=1'), team = db.setting('company', {}).target || users.reduce((a, u) => a + u.target, 0);
    const calc = (rows, mo) => ({ won: rows.filter((d) => d.kind === 'won' && U.day(new Date(d.closed_at)).startsWith(mo)).reduce((a, d) => a + d.value, 0), open: rows.filter((d) => d.kind === 'open' && ((d.close_date || '').slice(0, 7) === mo || (mo === m && (d.close_date || '') < m))).reduce((a, d) => { a.sum += d.value; a.weighted += d.value * d.prob / 100; a.n++; return a; }, { sum: 0, weighted: 0, n: 0 }) });
    return { target: team, months: months.map((mo) => ({ month: mo, ...calc(all, mo) })), people: users.map((u) => ({ ...u, ...calc(all.filter((d) => d.owner_id === u.id), m) })) };
  }

  /* ---------- API ---------- */
  const R = [];
  const on = (method, p, fn, o = {}) => R.push({ method, re: new RegExp('^/api' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn, ...o });

  on('POST', '/login', async ({ body, ip, res }) => {
    const email = String(body.email || '').trim().toLowerCase(), pw = String(body.password || '');
    throttle('ip' + ip, 30, 9e5); throttle('em' + email, 8, 9e5);
    const u = db.get('SELECT * FROM users WHERE email=? AND active=1', email);
    let ok = !!u && !!pw && U.verify(pw, u.pass);
    if (!ok && u && pw && env.PM_LOGIN_URL) {
      const r = await (opts.fetch || fetch)(env.PM_LOGIN_URL, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email, password: pw }) }).catch(() => null);
      ok = !!r && r.status >= 300 && r.status < 400 && /(^|[\s,;])sid=/.test(r.headers.get('set-cookie') || '');
    }
    if (!ok) throw bad('الإيميل أو الباسورد غلط', 401);
    tries.delete('em' + email);
    const t = U.token(32); db.insert('sessions', { token: U.sha(t), user_id: u.id, expires: Date.now() + 30 * 864e5 });
    res.setHeader('set-cookie', `sd=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30 * 86400}${env.PUBLIC_URL?.startsWith('https') ? '; Secure' : ''}`);
    return { user: me(u) };
  }, { open: true });
  on('POST', '/logout', ({ sid, res }) => { db.run('DELETE FROM sessions WHERE token=?', sid); res.setHeader('set-cookie', 'sd=; HttpOnly; Path=/; Max-Age=0'); return { ok: 1 }; });

  on('GET', '/boot', ({ user }) => ({
    user: me(user), today: U.day(), users: db.all('SELECT * FROM users ORDER BY id').map((u) => ({ id: u.id, name: u.name, color: u.color, active: u.active })),
    stages: core.stages(), sequences: db.all('SELECT * FROM sequences').map((s) => ({ ...s, steps: JSON.parse(s.steps) })), templates: db.all('SELECT * FROM templates'), company: db.setting('company', {}),
    total: db.get('SELECT COUNT(*) n FROM companies').n,
    facets: { industry: db.all("SELECT industry v,COUNT(*) n FROM companies WHERE industry<>'' GROUP BY 1 ORDER BY 2 DESC LIMIT 60"), country: db.all("SELECT main_country v,COUNT(*) n FROM companies WHERE main_country IS NOT NULL GROUP BY 1 ORDER BY 2 DESC"), segment: db.all("SELECT segment v,COUNT(*) n FROM companies WHERE segment<>'' GROUP BY 1 ORDER BY 2 DESC") },
    views: db.all('SELECT * FROM views WHERE user_id=?', user.id), unseen: db.get('SELECT COUNT(*) n FROM notices WHERE user_id=? AND seen=0', user.id).n,
  }));

  const queueInfo = (user, o) => { const rows = core.buildQueue(user, o), today = U.day(); return { rows, off: Object.keys(U.COUNTRIES).filter((c) => c !== 'مصر' && U.isOff(today, c)), messages: db.get("SELECT COUNT(*) n FROM tasks WHERE user_id=? AND done_at IS NULL AND kind IN('whatsapp','email','todo') AND due<?", user.id, U.at(U.addDays(today, 1), '00:00').toISOString()).n }; };
  on('GET', '/queue', ({ user }) => queueInfo(user));
  on('POST', '/queue/more', ({ user, body }) => queueInfo(user, { more: Math.min(50, Math.max(1, Number(body.n) || 10)), force: !!body.force }));

  on('GET', '/companies', ({ q, user }) => {
    const { sql, args } = where(q, user), size = 50, page = Math.max(0, Number(q.page) || 0);
    return { total: db.raw.prepare('SELECT COUNT(*) n FROM companies' + sql).get(...args).n, size, rows: query(`SELECT id,name,country,main_country,city,industry,segment,offer,tier,phones,email,domain,status,owner_id,score,last_contact FROM companies${sql} ORDER BY ${SORT[q.sort] || SORT.score} LIMIT ${size} OFFSET ${page * size}`, args) };
  });
  const EDIT = ['name', 'country', 'city', 'industry', 'segment', 'phones', 'email', 'domain', 'why', 'pitch', 'contact_role', 'first_message', 'notes', 'consent'];
  function clean(b) {
    const o = text(pick(b, EDIT));
    if (o.name !== undefined) { if (!o.name) throw bad('اكتب اسم الشركة'); o.name_key = U.nameKey(o.name); }
    if (o.phones !== undefined) o.phones = U.splitPhones(o.phones).join(' / ');
    if (o.domain !== undefined) o.domain = U.domainOf(o.domain);
    if (o.email && !/^\S+@\S+\.\S+$/.test(o.email)) throw bad('الإيميل مش مكتوب صح');
    if (o.country !== undefined) o.main_country = U.mainCountry(o.country);
    return o;
  }
  on('POST', '/companies', ({ body, user }) => {
    const o = clean({ country: 'السعودية', ...body, name: body.name || '' });
    const twin = db.get('SELECT id,name FROM companies WHERE (name_key=? AND main_country IS ?) OR (domain<>\'\' AND domain=?)', o.name_key, o.main_country, U.SHARED.has(o.domain) ? '-' : o.domain || '-');
    if (twin) throw Object.assign(bad(`الشركة دي موجودة: ${twin.name}`, 409), { extra: { id: twin.id } });
    const id = db.insert('companies', { offer: 'خدمات DigiTell', ...o, source: 'إضافة يدوي', owner_id: user.id, created_at: now(), updated_at: now() });
    core.rescore(id); core.act(id, user.id, 'system', 'اتضافت يدوي'); return { id };
  });
  on('GET', '/companies/:id', ({ p, user }) => {
    const c = company(p.id), cty = U.COUNTRIES[c.main_country] || U.COUNTRIES['السعودية'];
    return {
      ...c, phones: core.goodPhones(c).map((n) => ({ n, wa: U.isMobile(n) || core.onWhatsapp(c, n), local: U.localOnly(n) })), bad: U.splitPhones(c.bad_phones), scoreWhy: core.score(c).why, theirTime: U.clock(new Date(), cty.tz), nextWork: U.workday(U.day(), 1, c.country), theirOff: U.isOff(U.day(new Date(), cty.tz), c.country),
      message: core.fill('{message}', c, user), contacts: db.all('SELECT * FROM contacts WHERE company_id=? ORDER BY id', c.id), deals: db.all(DEALS + ' WHERE d.company_id=? ORDER BY d.id DESC', c.id),
      activities: db.all('SELECT * FROM activities WHERE company_id=? ORDER BY at DESC,id DESC LIMIT 100', c.id), tasks: db.all('SELECT * FROM tasks WHERE company_id=? AND done_at IS NULL ORDER BY due', c.id),
      quotes: db.all('SELECT * FROM quotes WHERE company_id=? ORDER BY id DESC', c.id).map((x) => ({ ...x, items: JSON.parse(x.items), ...core.totals(x) })),
      sequence: db.get("SELECT e.id,e.step,s.name,s.steps FROM enrolments e JOIN sequences s ON s.id=e.sequence_id WHERE e.company_id=? AND e.status='active'", c.id) || null,
    };
  });
  on('PATCH', '/companies/:id', ({ p, body, user }) => {
    const c = company(p.id), o = clean(body);
    if (body.owner_id !== undefined) { o.owner_id = userId(body.owner_id); if (o.owner_id !== c.owner_id) { core.act(c.id, user.id, 'system', 'المسؤول بقى ' + (o.owner_id ? db.get('SELECT name FROM users WHERE id=?', o.owner_id).name : 'محدش')); if (o.owner_id !== user.id) core.notify(o.owner_id, `${c.name} بقت معاك`, `#/c/${c.id}`); db.run('UPDATE tasks SET user_id=? WHERE company_id=? AND done_at IS NULL', o.owner_id, c.id); db.run('DELETE FROM queue WHERE company_id=? AND day=? AND done IS NULL', c.id, U.day()); } }
    if (body.status !== undefined) { if (!STATUS.includes(body.status)) throw bad('الحالة غير معروفة'); o.status = body.status; if (['dnc', 'rejected'].includes(o.status)) { core.stopSequences(c.id); db.run('DELETE FROM tasks WHERE company_id=? AND done_at IS NULL', c.id); } if (o.status !== c.status) core.act(c.id, user.id, 'system', 'الحالة اتغيرت'); }
    if (body.tier !== undefined) { if (![1, 2, 3, 4].includes(Number(body.tier))) throw bad('الترشيح غير صحيح'); o.tier = Number(body.tier); }
    if (body.restore_phone) o.bad_phones = U.splitPhones(c.bad_phones).filter((x) => x !== body.restore_phone).join(' / ');
    db.update('companies', c.id, { ...o, updated_at: now() }); core.rescore(c.id); return { ok: 1 };
  });
  on('DELETE', '/companies/:id', ({ p, user }) => { admin(user); const c = company(p.id); core.audit(user.id, `مسح شركة ${c.name}`); db.run('DELETE FROM companies WHERE id=?', c.id); return { ok: 1 }; });
  on('POST', '/companies/:id/log', ({ p, body, user }) => core.log(user, Number(p.id), body));
  on('POST', '/companies/:id/contacts', ({ p, body }) => { const o = text(pick(body, ['name', 'role', 'phone', 'email'])); if (!o.name) throw bad('اكتب الاسم'); return { id: db.insert('contacts', { company_id: company(p.id).id, ...o, created_at: now() }) }; });
  on('DELETE', '/contacts/:id', ({ p }) => { db.run('DELETE FROM contacts WHERE id=?', Number(p.id)); return { ok: 1 }; });
  on('POST', '/companies/:id/sequence', ({ p, body, user }) => { if (!core.enrol(company(p.id).id, Number(body.sequence_id), user.id)) throw bad('الشركة في متابعة تانية، أو مش مناسبة'); return { ok: 1 }; });
  on('DELETE', '/companies/:id/sequence', ({ p, user }) => { const c = company(p.id); core.stopSequences(c.id); core.act(c.id, user.id, 'system', 'المتابعة وقفت'); return { ok: 1 }; });
  on('POST', '/companies/:id/message', ({ p, body, user }) => { const t = db.get('SELECT * FROM templates WHERE id=?', Number(body.template_id)), c = company(p.id); if (!t) throw bad('الرسالة مش موجودة', 404); return { subject: core.fill(t.subject, c, user), body: core.fill(t.body, c, user) }; });

  on('POST', '/bulk', ({ body, user }) => {
    let ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(Number.isInteger) : null;
    if (body.query) { const { sql, args } = where(body.query, user); ids = query(`SELECT id FROM companies${sql} ORDER BY score DESC,id LIMIT ?`, [...args, Math.min(5000, Number(body.limit) || 5000)]).map((x) => x.id); }
    if (!ids?.length) throw bad('مفيش شركات متعلمة');
    let done = 0;
    db.tx(() => {
      if (body.action === 'owner') { admin(user); const o = userId(body.owner_id); for (const id of ids) { done += db.run('UPDATE companies SET owner_id=?,updated_at=? WHERE id=?', o, now(), id).changes; db.run('UPDATE tasks SET user_id=? WHERE company_id=? AND done_at IS NULL', o, id); db.run('DELETE FROM queue WHERE company_id=? AND day=? AND done IS NULL', id, U.day()); } if (o && o !== user.id) core.notify(o, `${done} شركة بقوا معاك`, '#/companies?owner=me'); }
      else if (body.action === 'share') { admin(user); const us = (body.users || []).map(userId).filter(Boolean); if (!us.length) throw bad('اختار الناس'); for (const id of ids) { const o = us[done % us.length]; db.run('UPDATE companies SET owner_id=?,updated_at=? WHERE id=?', o, now(), id); db.run('UPDATE tasks SET user_id=? WHERE company_id=? AND done_at IS NULL', o, id); db.run('DELETE FROM queue WHERE company_id=? AND day=? AND done IS NULL', id, U.day()); done++; } us.forEach((o) => o !== user.id && core.notify(o, 'اتوزعت عليك شركات جديدة', '#/companies?owner=me')); }
      else if (body.action === 'sequence') { if (ids.length > 200) throw bad('200 شركة بالكتير في المرة، عشان المهام متتراكمش'); for (const id of ids) if (core.enrol(id, Number(body.sequence_id), user.id)) done++; }
      else if (body.action === 'tier') { if (![1, 2, 3, 4].includes(Number(body.tier))) throw bad('الترشيح غير صحيح'); for (const id of ids) { db.run('UPDATE companies SET tier=? WHERE id=?', Number(body.tier), id); core.rescore(id); done++; } }
      else if (body.action === 'queue') { if (ids.length > 100) throw bad('100 شركة بالكتير في قايمة اليوم'); let t = Math.ceil(Date.now() / 9e5) * 9e5; for (const id of ids) { const c = company(id); if (['dnc', 'rejected'].includes(c.status) || (c.owner_id && c.owner_id !== user.id)) continue; const d = new Date(t); if (db.run('INSERT OR IGNORE INTO queue(user_id,day,company_id,slot,why) VALUES(?,?,?,?,?)', user.id, U.day(), id, U.day(d) === U.day() && U.clock(d) < '18:00' ? U.clock(d) : '', 'انت ضفتها').changes) { if (!c.owner_id) db.run('UPDATE companies SET owner_id=? WHERE id=?', user.id, id); done++; t += 9e5; } } }
      else throw bad('الإجراء غير معروف');
      core.audit(user.id, `${body.action} على ${done} شركة`);
    });
    return { done, skipped: ids.length - done };
  });

  on('GET', '/deals', () => db.all(DEALS + " WHERE s.kind='open' OR d.closed_at>? ORDER BY d.stage_at DESC", new Date(Date.now() - 60 * 864e5).toISOString()));
  on('POST', '/deals', ({ body, user }) => ({ id: db.tx(() => core.addDeal(user, { ...body, owner_id: body.owner_id ? userId(body.owner_id) : null, title: String(body.title || '').slice(0, 200) })) }));
  on('PATCH', '/deals/:id', ({ p, body, user }) => {
    const id = Number(p.id), d = db.get('SELECT * FROM deals WHERE id=?', id); if (!d) throw bad('الصفقة مش موجودة', 404);
    db.tx(() => {
      const o = {}; if (body.title) o.title = String(body.title).slice(0, 200);
      if (body.value !== undefined) { o.value = Number(body.value); if (!(o.value >= 0)) throw bad('القيمة لازم تكون رقم'); }
      if (body.close_date) { if (!/^\d{4}-\d\d-\d\d$/.test(body.close_date)) throw bad('التاريخ مش صحيح'); o.close_date = body.close_date; }
      if (body.owner_id !== undefined) o.owner_id = userId(body.owner_id);
      db.update('deals', id, o);
      if (body.stage_id) core.moveDeal(user, id, body.stage_id, String(body.reason || '').slice(0, 300));
    });
    return { ok: 1 };
  });
  on('DELETE', '/deals/:id', ({ p, user }) => { const d = db.get('SELECT * FROM deals WHERE id=?', Number(p.id)); if (!d) throw bad('الصفقة مش موجودة', 404); if (user.role !== 'admin' && d.owner_id !== user.id) throw bad('الصفقة مع حد تاني', 403); db.run('DELETE FROM deals WHERE id=?', d.id); core.act(d.company_id, user.id, 'deal', `الصفقة اتمسحت: ${d.title}`); return { ok: 1 }; });
  on('GET', '/forecast', () => forecast());
  on('GET', '/reports', ({ q }) => { const to = /^\d{4}-\d\d-\d\d$/.test(q.to) ? q.to : U.day(), from = /^\d{4}-\d\d-\d\d$/.test(q.from) ? q.from : U.addDays(to, -29); if (from > to || Date.parse(to) - Date.parse(from) > 400 * 864e5) throw bad('الفترة مش صحيحة'); return report(from, to, q.user); });

  on('GET', '/tasks', ({ q, user }) => { const who = q.user === 'all' && user.role === 'admin' ? null : user.id; return query(`SELECT t.*,c.name cname,c.industry,c.main_country,c.phones,c.email cemail FROM tasks t LEFT JOIN companies c ON c.id=t.company_id WHERE t.done_at IS NULL${who ? ' AND t.user_id=?' : ''} ORDER BY t.due LIMIT 500`, who ? [who] : []); });
  on('POST', '/tasks', ({ body, user }) => { if (!String(body.title || '').trim()) throw bad('اكتب المهمة'); return { id: core.addTask({ company_id: body.company_id ? company(body.company_id).id : null, user_id: body.user_id ? userId(body.user_id) : user.id, kind: ['call', 'whatsapp', 'email', 'meeting', 'todo'].includes(body.kind) ? body.kind : 'todo', title: String(body.title).trim().slice(0, 300), due: U.at(body.date || U.day(), body.time || '12:00').toISOString() }) }; });
  on('PATCH', '/tasks/:id', ({ p, body, user }) => { const t = db.get('SELECT * FROM tasks WHERE id=?', Number(p.id)); if (!t) throw bad('المهمة مش موجودة', 404); if (user.role !== 'admin' && t.user_id !== user.id) throw bad('المهمة مع حد تاني', 403); db.tx(() => { if (body.done) core.finishTask(t); if (body.date) db.update('tasks', t.id, { due: U.at(body.date, body.time || U.clock(new Date(t.due))).toISOString() }); }); return { ok: 1 }; });
  on('DELETE', '/tasks/:id', ({ p, user }) => { const t = db.get('SELECT * FROM tasks WHERE id=?', Number(p.id)); if (t && user.role !== 'admin' && t.user_id !== user.id) throw bad('المهمة مع حد تاني', 403); if (t?.enrolment_id) throw bad('دي من متابعة متسلسلة. وقف المتابعة من ملف الشركة'); db.run('DELETE FROM tasks WHERE id=?', Number(p.id)); return { ok: 1 }; });

  on('GET', '/quotes', () => db.all('SELECT q.*,c.name cname FROM quotes q JOIN companies c ON c.id=q.company_id ORDER BY q.id DESC LIMIT 300').map((x) => ({ ...x, items: JSON.parse(x.items), ...core.totals(x) })));
  on('POST', '/quotes', ({ body, user }) => { const q = db.get('SELECT * FROM quotes WHERE id=?', core.saveQuote(user, body)); return { id: q.id, token: q.token, number: q.number }; });
  on('POST', '/quotes/:id/sent', ({ p, user }) => { const q = db.get('SELECT * FROM quotes WHERE id=?', Number(p.id)); if (!q) throw bad('العرض مش موجود', 404); if (q.status === 'draft') { db.update('quotes', q.id, { status: 'sent' }); core.act(q.company_id, user.id, 'quote', `العرض ${q.number} اتبعت`, { deal_id: q.deal_id }); } return { ok: 1 }; });

  on('GET', '/notices', ({ user }) => { const r = db.all('SELECT * FROM notices WHERE user_id=? ORDER BY id DESC LIMIT 40', user.id); db.run('UPDATE notices SET seen=1 WHERE user_id=?', user.id); return r; });
  on('GET', '/unseen', ({ user }) => ({ n: db.get('SELECT COUNT(*) n FROM notices WHERE user_id=? AND seen=0', user.id).n, today: U.day() }));
  on('POST', '/views', ({ body, user }) => { if (!body.name) throw bad('اكتب اسم القايمة'); return { id: db.insert('views', { user_id: user.id, name: String(body.name).slice(0, 80), query: JSON.stringify(body.query || {}) }) }; });
  on('DELETE', '/views/:id', ({ p, user }) => { db.run('DELETE FROM views WHERE id=? AND user_id=?', Number(p.id), user.id); return { ok: 1 }; });

  /* settings */
  on('PATCH', '/me', ({ body, user }) => {
    const o = {}; if (body.daily) o.daily = Math.min(200, Math.max(1, Number(body.daily) || 25)); if (/^\d\d:\d\d$/.test(body.start || '')) o.start = body.start;
    if (body.focus) o.focus = JSON.stringify({ countries: (body.focus.countries || []).filter((c) => U.COUNTRIES[c]), offers: (body.focus.offers || []).map(String).slice(0, 6) });
    if (body.password) { if (body.password.length < 8) throw bad('الباسورد 8 حروف على الأقل'); if (user.pass && !U.verify(String(body.old || ''), user.pass)) throw bad('الباسورد القديم غلط'); o.pass = U.hash(body.password); }
    db.update('users', user.id, o); return { ok: 1 };
  });
  on('GET', '/admin', ({ user }) => { admin(user); const t = db.setting('tasksApi', {}); return { users: db.all('SELECT * FROM users ORDER BY id').map(me), rules: db.all('SELECT * FROM rules ORDER BY id').map((r) => ({ ...r, cond: JSON.parse(r.cond), action: JSON.parse(r.action) })), score: db.setting('score', {}), tasksApi: { url: t.url || '', team: t.team || '', tasks: t.tasks || [], on: !!t.token }, audit: db.all('SELECT a.*,u.name FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 60'), pm: !!env.PM_LOGIN_URL }; });
  on('POST', '/users', ({ body, user }) => {
    admin(user); const email = String(body.email || '').trim().toLowerCase(); if (!body.name || !/^\S+@\S+\.\S+$/.test(email)) throw bad('اكتب الاسم والإيميل');
    if (db.get('SELECT 1 x FROM users WHERE email=?', email)) throw bad('الإيميل ده موجود', 409);
    if (body.password ? body.password.length < 8 : !env.PM_LOGIN_URL) throw bad('اكتب باسورد 8 حروف على الأقل');
    const n = db.get('SELECT COUNT(*) n FROM users').n; core.audit(user.id, `ضاف ${body.name}`);
    return { id: db.insert('users', { name: String(body.name).slice(0, 80), email, pass: body.password ? U.hash(body.password) : null, role: body.role === 'admin' ? 'admin' : 'rep', color: COLORS[n % COLORS.length], created_at: now() }) };
  });
  on('PATCH', '/users/:id', ({ p, body, user }) => {
    admin(user); const id = Number(p.id), o = {};
    if (body.name) o.name = String(body.name).slice(0, 80); if (['admin', 'rep'].includes(body.role)) o.role = body.role; if (body.active !== undefined) o.active = body.active ? 1 : 0;
    if (body.target !== undefined) o.target = Math.max(0, Number(body.target) || 0); if (body.daily) o.daily = Math.min(200, Math.max(1, Number(body.daily) || 25));
    if (body.password) { if (body.password.length < 8) throw bad('الباسورد 8 حروف على الأقل'); o.pass = U.hash(body.password); }
    if (id === user.id && (o.active === 0 || o.role === 'rep')) throw bad('مينفعش تشيل صلاحيتك بنفسك');
    db.update('users', id, o); if (o.active === 0 || o.pass) db.run('DELETE FROM sessions WHERE user_id=? AND token<>?', id, id === user.id ? user.sid : ''); return { ok: 1 };
  });
  on('PUT', '/settings', ({ body, user }) => {
    admin(user);
    if (body.company) { const c = body.company, old = db.setting('company', {}); if (c.currency && !/^[A-Z]{3}$/.test(c.currency)) throw bad('العملة 3 حروف، زي SAR'); db.set('company', { ...old, ...pick(c, ['name', 'currency', 'quoteNote']), vat: Math.min(100, Math.max(0, Number(c.vat ?? old.vat) || 0)), target: Math.max(0, Number(c.target ?? old.target) || 0), quoteDays: Math.max(1, Number(c.quoteDays ?? old.quoteDays) || 14) }); }
    if (body.score) { const s = db.setting('score', {}); for (const k in s) if (body.score[k] !== undefined) s[k] = Math.max(-100, Math.min(100, Number(body.score[k]) || 0)); db.set('score', s); core.rescoreAll(); }
    if (body.tasksApi) { const t = body.tasksApi, old = db.setting('tasksApi', {}); if (t.url && !/^https?:\/\//.test(t.url)) throw bad('العنوان لازم يبدأ بـ https'); db.set('tasksApi', { url: t.url ?? old.url, team: t.team ?? old.team, tasks: Array.isArray(t.tasks) ? t.tasks.filter((x) => x.title).slice(0, 20) : old.tasks || [], token: t.off ? '' : t.token || old.token }); }
    core.audit(user.id, 'عدل الإعدادات'); return { ok: 1 };
  });
  const crud = (name, make) => {
    on('POST', `/${name}`, ({ body, user }) => { admin(user); return { id: db.insert(name, make(body)) }; });
    on('PUT', `/${name}/:id`, ({ p, body, user }) => { admin(user); db.update(name, Number(p.id), make(body)); return { ok: 1 }; });
  };
  const need = (v, m) => { const s = String(v || '').trim(); if (!s) throw bad(m); return s.slice(0, 4000); };
  crud('templates', (b) => ({ name: need(b.name, 'اكتب اسم الرسالة'), channel: b.channel === 'email' ? 'email' : 'whatsapp', lang: b.lang === 'en' ? 'en' : 'ar', subject: b.subject ? String(b.subject).slice(0, 300) : null, body: need(b.body, 'اكتب الرسالة') }));
  crud('sequences', (b) => { const steps = (b.steps || []).map((s) => ({ day: Math.max(0, Number(s.day) || 0), kind: ['call', 'whatsapp', 'email', 'todo'].includes(s.kind) ? s.kind : 'call', title: String(s.title || '').slice(0, 200) || 'متابعة', template: Number(s.template) || undefined })).sort((x, y) => x.day - y.day); if (!steps.length) throw bad('ضيف خطوة واحدة على الأقل'); return { name: need(b.name, 'اكتب اسم المتابعة'), active: b.active === false || b.active === 0 ? 0 : 1, steps: JSON.stringify(steps) }; });
  const TRIG = ['outcome', 'stage_changed', 'quote_viewed', 'quote_accepted', 'deal_stuck', 'quiet'], ACT = ['task', 'notify', 'stage', 'owner', 'sequence', 'webhook'];
  crud('rules', (b) => {
    if (!TRIG.includes(b.trigger) || !ACT.includes(b.action?.type)) throw bad('اختار إيه اللي يحصل');
    const a = pick(b.action, ['type', 'kind', 'title', 'days', 'text', 'stage', 'user', 'sequence', 'url', 'reason']);
    if (a.type === 'webhook' && !/^https?:\/\/\S+$/.test(a.url || '')) throw bad('اكتب الرابط كامل');
    if (a.type === 'owner') a.user = userId(a.user) || (() => { throw bad('اختار الشخص'); })();
    if (a.type === 'stage' && !core.stages().some((s) => s.id === Number(a.stage))) throw bad('اختار المرحلة');
    if (a.type === 'sequence' && !db.get('SELECT 1 x FROM sequences WHERE id=?', Number(a.sequence))) throw bad('اختار المتابعة');
    return { name: need(b.name, 'اكتب اسم القاعدة'), active: b.active === false || b.active === 0 ? 0 : 1, trigger: b.trigger, cond: JSON.stringify(pick(b.cond || {}, ['outcome', 'stage', 'days'])), action: JSON.stringify(a) };
  });
  on('DELETE', '/rules/:id', ({ p, user }) => { admin(user); db.run('DELETE FROM rules WHERE id=?', Number(p.id)); return { ok: 1 }; });
  on('PUT', '/stages', ({ body, user }) => {
    admin(user); const s = body.stages || [], cur = core.stages();
    if (s.filter((x) => x.kind === 'won').length !== 1 || s.filter((x) => x.kind === 'lost').length !== 1 || !s.some((x) => x.kind === 'open')) throw bad('لازم مرحلة اتفاق واحدة، ومرحلة مكملناش واحدة، ومرحلة مفتوحة على الأقل');
    db.tx(() => {
      for (const o of cur) if (!s.some((x) => Number(x.id) === o.id)) { if (db.get('SELECT 1 x FROM deals WHERE stage_id=?', o.id)) throw bad(`انقل صفقات "${o.name}" الأول`); db.run('DELETE FROM stages WHERE id=?', o.id); }
      s.forEach((x, pos) => { const v = { name: need(x.name, 'اكتب اسم المرحلة').slice(0, 60), prob: x.kind === 'won' ? 100 : x.kind === 'lost' ? 0 : Math.min(99, Math.max(1, Number(x.prob) || 10)), color: /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : '#7b6b63', kind: ['won', 'lost'].includes(x.kind) ? x.kind : 'open', pos }; if (x.id) db.update('stages', Number(x.id), v); else db.insert('stages', v); });
    }); return { ok: 1 };
  });
  on('POST', '/import', ({ raw, user }) => { admin(user); const rows = U.parseCSV(raw.toString('utf8')); if (!rows.length) throw bad('الملف فاضي'); if (!Object.keys(rows[0]).some((h) => ['name', 'Name', 'Company', 'الشركة', 'اسم الشركة'].includes(h))) throw bad('مفيش عمود باسم "الشركة"'); return core.importRows(rows, user.id); }, { raw: true, max: 60e6 });
  on('GET', '/export', ({ q, user, res }) => {
    admin(user); const { sql, args } = where(q, user), names = Object.fromEntries(db.all('SELECT id,name FROM users').map((u) => [u.id, u.name]));
    const H = [['الشركة', 'name'], ['الدولة', 'country'], ['المدينة', 'city'], ['المجال', 'industry'], ['الفئة', 'segment'], ['تليفون', 'phones'], ['إيميل', 'email'], ['الموقع', 'domain'], ['حالة التواصل', 'status'], ['الترتيب', 'score'], ['المسؤول', 'owner_id'], ['تاريخ آخر تواصل', 'last_contact'], ['ملاحظات', 'notes']];
    const rows = query(`SELECT * FROM companies${sql} ORDER BY score DESC,id`, args); core.audit(user.id, `نزل ${rows.length} شركة في ملف`);
    res.setHeader('content-type', 'text/csv; charset=utf-8'); res.setHeader('content-disposition', 'attachment; filename="companies.csv"');
    res.end('\uFEFF' + [H.map((h) => h[0]).join(','), ...rows.map((r) => H.map((h) => U.cell(h[1] === 'owner_id' ? names[r.owner_id] : r[h[1]])).join(','))].join('\r\n')); return undefined;
  });

  /* ---------- http ---------- */
  function session(req) {
    const m = /(?:^|;\s*)sd=([\w-]+)/.exec(req.headers.cookie || ''); if (!m) return null;
    const sid = U.sha(m[1]), u = db.get('SELECT u.*,s.token sid FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.active=1', sid, Date.now());
    return u || null;
  }
  const read = (req, max) => new Promise((ok, no) => { const a = []; let n = 0; req.on('data', (c) => { n += c.length; if (n > max) { no(bad('الملف كبير زيادة', 413)); req.destroy(); } else a.push(c); }).on('end', () => ok(Buffer.concat(a))).on('error', no); });
  const json = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x'), ip = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress;
    res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'same-origin'); res.setHeader('x-frame-options', 'DENY');
    res.setHeader('content-security-policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    if (url.pathname === '/healthz') return json(res, 200, { ok: 1 });
    const qm = /^\/q\/([\w-]{20,60})(\/accept)?$/.exec(url.pathname);
    if (qm) {
      const q = db.get('SELECT * FROM quotes WHERE token=?', qm[1]), staff = session(req); res.setHeader('x-robots-tag', 'noindex');
      if (!q) { res.writeHead(404, { 'content-type': TYPES['.html'] }); return res.end(quotePage.missing()); }
      if (qm[2]) { if (req.method !== 'POST') throw bad('غير مسموح', 405); throttle('q' + ip, 20, 6e5); const b = new URLSearchParams((await read(req, 5000)).toString()); let err = ''; try { core.acceptQuote(q, b.get('name')); } catch (e) { if (!e.status) throw e; err = e.message; } if (!err) { res.writeHead(303, { location: '/q/' + q.token }); return res.end(); } res.writeHead(400, { 'content-type': TYPES['.html'] }); return res.end(page(q, err)); }
      // Link previews in chat apps open the page too; only a real browser counts as a view.
      if (req.method === 'GET' && !staff && !/bot|crawl|spider|preview|whatsapp|facebookexternalhit|telegram|slack/i.test(req.headers['user-agent'] || '')) core.viewQuote(q);
      res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' }); return res.end(page(db.get('SELECT * FROM quotes WHERE id=?', q.id)));
    }
    if (url.pathname.startsWith('/api/')) {
      const user = session(req);
      for (const r of R) {
        const m = req.method === r.method && r.re.exec(url.pathname); if (!m) continue;
        if (!r.open && !user) throw bad('سجل دخولك', 401);
        let raw, body = {};
        if (req.method !== 'GET') {
          // Browsers cannot send these types across sites without a preflight, which closes cross-site posts.
          const ct = req.headers['content-type'] || ''; if (!(r.raw ? /^text\/csv/ : /^application\/json/).test(ct)) throw bad('نوع البيانات غير مقبول', 415);
          raw = await read(req, r.max || 1e6);
          if (!r.raw) { try { body = JSON.parse(raw.toString() || '{}') || {}; } catch { throw bad('بيانات غير صحيحة'); } }
        }
        const out = await r.fn({ req, res, user, body, raw, ip, p: m.groups || {}, q: Object.fromEntries(url.searchParams), sid: user?.sid });
        if (!res.writableEnded) json(res, 200, out); return;
      }
      throw bad('مش موجود', 404);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw bad('غير مسموح', 405);
    let f = path.normalize(path.join(PUB, decodeURIComponent(url.pathname))); if (!f.startsWith(PUB + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(PUB, 'index.html');
    const ext = path.extname(f), st = fs.statSync(f), tag = `"${st.size}-${st.mtimeMs | 0}"`;
    res.setHeader('etag', tag); res.setHeader('cache-control', /woff2|jpg|png/.test(ext) ? 'public, max-age=604800' : 'no-cache');
    if (req.headers['if-none-match'] === tag) { res.writeHead(304); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }
  const page = (q, err) => quotePage.render(q, core.totals(q), db.get('SELECT * FROM companies WHERE id=?', q.company_id), db.get('SELECT * FROM users WHERE id=?', q.user_id), db.setting('company', {}), U.day(), err);

  const server = http.createServer((req, res) => handle(req, res).catch((e) => {
    if (!e.status) console.error(new Date().toISOString(), req.method, req.url.split('?')[0], e);
    if (res.headersSent) return res.destroy();
    json(res, e.status || 500, { error: e.status ? e.message : 'حصلت مشكلة عندنا. جرب تاني', ...e.extra });
  }));
  return { server, db, core };
}

if (require.main === module) {
  const { server, db, core } = createApp();
  const tick = () => { try { core.tick(); } catch (e) { console.error('tick', e); } };
  setInterval(tick, 15 * 6e4); tick();
  const keep = path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'backups');
  const backup = () => { try { // One copy a day, last 14 kept.
    fs.mkdirSync(keep, { recursive: true }); const f = path.join(keep, `sales-${U.day()}.db`);
    if (!fs.existsSync(f)) db.raw.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`);
    fs.readdirSync(keep).filter((x) => /^sales-.*\.db$/.test(x)).sort().slice(0, -14).forEach((x) => fs.unlinkSync(path.join(keep, x)));
  } catch (e) { console.error('backup', e); } };
  setInterval(backup, 36e5); setTimeout(backup, 6e4);
  server.listen(process.env.PORT || 3000, () => console.log('sales desk on ' + (process.env.PORT || 3000)));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => server.close(() => process.exit(0)));
}
module.exports = { createApp };
