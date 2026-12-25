'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const U = require('./lib/util');
const { bad } = U;
const { open } = require('./db');
const makeCore = require('./lib/core');
const quotePage = require('./lib/quote-page');
const { PERMS } = require('./lib/schema');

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
  const me = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, color: u.color, daily: u.daily, start: u.start, focus: JSON.parse(u.focus), target: u.target, active: u.active, prefs: JSON.parse(u.prefs), goals: JSON.parse(u.goals), perms: u.role === 'admin' ? Object.keys(PERMS) : core.roles().find((r) => r.key === u.role)?.perms || [] });
  const admin = (u) => { if (u.role !== 'admin') throw bad('دي للمدير بس', 403); };
  const need = (u, perm) => { if (!core.can(u, perm)) throw bad('صلاحيتك متسمحش بده', 403); };
  /** With a user, companies that belong to someone else are hidden unless their role may see them. */
  const company = (id, u) => { const c = db.get('SELECT * FROM companies WHERE id=?', Number(id)); if (!c || (u && c.owner_id && c.owner_id !== u.id && !core.can(u, 'see_all'))) throw bad('الشركة مش موجودة', 404); return c; };
  const deal = (id, u) => { const d = db.get('SELECT * FROM deals WHERE id=?', Number(id)); if (!d || (d.owner_id !== u.id && !core.can(u, 'see_all'))) throw bad('الصفقة مش موجودة', 404); return d; };
  const mine = (u, col) => (core.can(u, 'see_all') ? '' : ` AND (${col} IS NULL OR ${col}=${Number(u.id)})`);
  /** Values of the team's own fields, checked against their type. */
  function custom(entity, b, old = '{}') {
    if (!b || typeof b !== 'object') return old; const x = JSON.parse(old);
    for (const f of db.all('SELECT * FROM fields WHERE entity=?', entity)) {
      const k = 'f' + f.id; if (b[k] === undefined) continue; let v = b[k];
      if (f.type === 'multi') v = (Array.isArray(v) ? v : [v]).filter(Boolean).map(String).slice(0, 30); else v = String(v ?? '').trim().slice(0, 2000);
      if (f.type === 'number' && v !== '') { v = Number(v); if (!Number.isFinite(v)) throw bad(`"${f.label}" لازم يكون رقم`); }
      if (f.type === 'date' && v && !/^\d{4}-\d\d-\d\d$/.test(v)) throw bad(`"${f.label}" لازم يكون تاريخ`);
      if (f.type === 'link' && v && !/^https?:\/\//.test(v)) v = 'https://' + v;
      if (f.required && (v === '' || (Array.isArray(v) && !v.length))) throw bad(`اكتب "${f.label}"`);
      if (v === '' || (Array.isArray(v) && !v.length)) delete x[k]; else x[k] = v;
    }
    return JSON.stringify(x);
  }
  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, typeof o[k] === 'string' ? o[k].trim() : o[k]]));
  const text = (o) => { for (const k in o) if (o[k] !== null && typeof o[k] !== 'string') throw bad('بيانات غير صحيحة'); else if (o[k] && o[k].length > 4000) throw bad('النص طويل زيادة'); return o; };
  const userId = (v) => { if (v === null || v === '' || v === undefined) return null; const u = db.get('SELECT id FROM users WHERE id=? AND active=1', Number(v)); if (!u) throw bad('الشخص ده مش موجود'); return u.id; };

  function where(q, user) {
    const w = [], a = [];
    if (!core.can(user, 'see_all')) { w.push('(owner_id IS NULL OR owner_id=?)'); a.push(user.id); }
    if (q.adv) { let f; try { f = core.filter(JSON.parse(q.adv), user); } catch (x) { throw x.status ? x : bad('الفلتر مش مفهوم'); } if (f.sql) { w.push(f.sql); a.push(...f.args); } }
    if (q.tag) { w.push('tags LIKE ?'); a.push(`%|${Number(q.tag)}|%`); }
    if (q.star) { w.push('EXISTS(SELECT 1 FROM stars s WHERE s.company_id=companies.id AND s.user_id=?)'); a.push(user.id); }
    if (q.q) { const s = `%${String(q.q).trim().replace(/[%_\\]/g, '\\$&')}%`, p = String(q.q).replace(/[^\d]/g, ''); w.push(`(name LIKE ? ESCAPE '\\' OR domain LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\'${p.length > 4 ? ' OR phones LIKE ?' : ''})`); a.push(s, s, s); if (p.length > 4) a.push(`%${p.replace(/^0+/, '')}%`); }
    for (const [k, col] of [['country', 'main_country'], ['industry', 'industry'], ['segment', 'segment'], ['status', 'status']]) if (q[k]) { const v = String(q[k]).split('|').slice(0, 30); w.push(`${col} IN(${v.map(() => '?').join(',')})`); a.push(...v); }
    if (q.tier) { w.push('tier=?'); a.push(Number(q.tier)); }
    if (q.offer) { w.push('offer LIKE ?'); a.push(`%${q.offer}%`); }
    if (q.owner === 'me') { w.push('owner_id=?'); a.push(user.id); } else if (q.owner === 'none') w.push('owner_id IS NULL'); else if (q.owner) { w.push('owner_id=?'); a.push(Number(q.owner)); }
    if (q.tool) w.push("tool<>''");
    if (q.agency) w.push("agency<>''");
    if (q.egypt) w.push("egypt<>'' AND egypt NOT LIKE '%من المكتب%'");
    if (q.has === 'phone') w.push("phones<>''"); if (q.has === 'email') w.push("email<>''");
    return { sql: w.length ? ' WHERE ' + w.join(' AND ') : '', args: a };
  }
  const SORT = { score: 'score DESC,id', name: 'name COLLATE NOCASE,id', last: 'last_contact IS NULL,last_contact DESC,id', old: 'last_contact IS NULL DESC,last_contact,id', added: 'id DESC', country: 'main_country,score DESC,id', industry: 'industry,score DESC,id', low: 'score,id' };
  const query = (sql, args) => db.raw.prepare(sql).all(...args);

  const DEALS = () => `SELECT d.*,${core.markets.sql('d.value', 'd.currency')} base,c.name cname,c.industry,c.main_country,s.name sname,s.kind,d.prob own_prob,COALESCE(d.prob,s.prob) prob,s.pos,s.pipeline_id FROM deals d JOIN companies c ON c.id=d.company_id JOIN stages s ON s.id=d.stage_id`;

  function report(from, to, uid) {
    const a = U.at(from, '00:00').toISOString(), b = U.at(U.addDays(to, 1), '00:00').toISOString();
    const u = uid ? ' AND a.user_id=' + Number(uid) : '', du = uid ? ' AND d.owner_id=' + Number(uid) : '';
    const acts = db.raw.prepare(`SELECT a.at,a.type,a.outcome,a.user_id FROM activities a WHERE a.at>=? AND a.at<? AND a.type IN('call','whatsapp','email','meeting')${u}`).all(a, b);
    const days = {}; for (let d = from; d <= to; d = U.addDays(d, 1)) days[d] = 0;
    const base = (...b) => core.outcomes().filter((o) => b.includes(o.base)).map((o) => `'${o.key}'`).join(',') || "''", isMeeting = new Set(core.outcomes().filter((o) => o.base === 'meeting').map((o) => o.key));
    const out = {}, people = {}, types = { call: 0, whatsapp: 0, email: 0, meeting: 0 };
    for (const x of acts) {
      if (x.type !== 'meeting' || x.outcome === 'held') types[x.type]++; const p = people[x.user_id] ||= { calls: 0, messages: 0, meetings: 0 };
      if (x.type === 'call') { const d = U.day(new Date(x.at)); if (d in days) days[d]++; out[x.outcome] = (out[x.outcome] || 0) + 1; p.calls++; } else if (x.type !== 'meeting') p.messages++;
      if (isMeeting.has(x.outcome)) p.meetings++;
    }
    const won = db.raw.prepare(`${DEALS()} WHERE s.kind='won' AND d.closed_at>=? AND d.closed_at<?${du}`).all(a, b), lost = db.raw.prepare(`${DEALS()} WHERE s.kind='lost' AND d.closed_at>=? AND d.closed_at<?${du}`).all(a, b);
    for (const d of won) { const p = people[d.owner_id] ||= { calls: 0, messages: 0, meetings: 0 }; p.won = (p.won || 0) + d.base; p.deals = (p.deals || 0) + 1; }
    const group = (rows, k) => Object.entries(rows.reduce((o, r) => { const x = r[k] || 'غير محدد'; o[x] = (o[x] || 0) + 1; return o; }, {})).sort((x, y) => y[1] - x[1]);
    const touched = db.raw.prepare(`SELECT c.industry,c.main_country,COUNT(DISTINCT c.id) n,COUNT(DISTINCT CASE WHEN c.status IN('interested','customer') THEN c.id END) good FROM companies c JOIN activities a ON a.company_id=c.id WHERE a.at>=? AND a.at<? AND a.type IN('call','whatsapp','email')${u} GROUP BY c.industry,c.main_country`).all(a, b);
    const roll = (k) => Object.values(touched.reduce((o, r) => { const x = o[r[k]] ||= { name: r[k] || 'غير محدد', n: 0, good: 0 }; x.n += r.n; x.good += r.good; return o; }, {})).sort((x, y) => y.good - x.good || y.n - x.n).slice(0, 8);
    const contacted = db.raw.prepare(`SELECT COUNT(DISTINCT a.company_id) n FROM activities a WHERE a.at>=? AND a.at<? AND a.type IN('call','whatsapp','email')${u}`).get(a, b).n;
    const answered = db.raw.prepare(`SELECT COUNT(DISTINCT a.company_id) n FROM activities a WHERE a.at>=? AND a.at<? AND a.type='call' AND a.outcome IN(${base('meeting', 'interested', 'later', 'not_fit', 'done')})${u}`).get(a, b).n;
    const good = db.raw.prepare(`SELECT COUNT(DISTINCT a.company_id) n FROM activities a WHERE a.at>=? AND a.at<? AND a.outcome IN(${base('meeting', 'interested')})${u}`).get(a, b).n;
    return { days: Object.entries(days), out, types, people, won: won.reduce((s, d) => s + d.base, 0), wonCount: won.length, lostCount: lost.length, lostWhy: group(lost, 'lost_reason'), industries: roll('industry'), countries: roll('main_country'), funnel: [['اتكلمنا معاهم', contacted], ['ردوا', answered], ['مهتمين أو ميعاد', good], ['اتفقنا', won.length]] };
  }
  function forecast() {
    const m = U.day().slice(0, 7), months = [0, 1, 2].map((i) => { const [y, mo] = m.split('-').map(Number), d = new Date(Date.UTC(y, mo - 1 + i, 1)); return d.toISOString().slice(0, 7); });
    const all = db.all(DEALS()), users = db.all('SELECT id,name,color,target FROM users WHERE active=1'), team = db.setting('company', {}).target || users.reduce((a, u) => a + u.target, 0);
    const calc = (rows, mo) => ({ won: rows.filter((d) => d.kind === 'won' && U.day(new Date(d.closed_at)).startsWith(mo)).reduce((a, d) => a + d.base, 0), open: rows.filter((d) => d.kind === 'open' && ((d.close_date || '').slice(0, 7) === mo || (mo === m && (d.close_date || '') < m))).reduce((a, d) => { a.sum += d.base; a.weighted += d.base * d.prob / 100; a.n++; return a; }, { sum: 0, weighted: 0, n: 0 }) });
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
  on('POST', '/logout', ({ sid, res }) => { db.run('DELETE FROM sessions WHERE token=?', sid); res.setHeader('set-cookie', 'sd=; HttpOnly; Path=/; Max-Age=0'); return { ok: 1 }; }, { self: true });

  on('GET', '/boot', ({ user }) => ({
    user: me(user), today: U.day(), users: db.all('SELECT * FROM users ORDER BY id').map((u) => ({ id: u.id, name: u.name, color: u.color, active: u.active })),
    stages: core.stages(), sequences: db.all('SELECT * FROM sequences').map((s) => ({ ...s, steps: JSON.parse(s.steps) })), templates: db.all('SELECT * FROM templates'), company: db.setting('company', {}),
    pipelines: db.all('SELECT * FROM pipelines ORDER BY pos,id'), fields: db.all('SELECT * FROM fields ORDER BY pos,id').map((f) => ({ ...f, options: JSON.parse(f.options) })), tags: db.all('SELECT * FROM tags ORDER BY id'), products: db.all('SELECT * FROM products ORDER BY name').map((p) => ({ ...p, prices: JSON.parse(p.prices) })), markets: core.markets.all(), scripts: db.all('SELECT * FROM scripts').map((s) => ({ ...s, steps: JSON.parse(s.steps), objections: JSON.parse(s.objections) })),
    outcomes: core.outcomes(), lists: core.lists(), statuses: core.statuses(), queue: core.queueCfg(), roles: core.roles().map((r) => ({ key: r.key, name: r.name })), forms: db.all('SELECT id,name FROM forms'), docs: db.all('SELECT id,name FROM docs'), layout: db.setting('layout', {}),
    total: db.raw.prepare('SELECT COUNT(*) n FROM companies' + where({}, user).sql).get(...where({}, user).args).n,
    facets: { industry: db.all("SELECT industry v,COUNT(*) n FROM companies WHERE industry<>'' GROUP BY 1 ORDER BY 2 DESC LIMIT 60"), country: db.all("SELECT main_country v,COUNT(*) n FROM companies WHERE main_country IS NOT NULL GROUP BY 1 ORDER BY 2 DESC").concat(Object.keys(U.COUNTRIES).map((v) => ({ v, n: 0 }))).filter((x, i, a) => a.findIndex((y) => y.v === x.v) === i), segment: db.all("SELECT segment v,COUNT(*) n FROM companies WHERE segment<>'' GROUP BY 1 ORDER BY 2 DESC") },
    views: db.all('SELECT * FROM views WHERE user_id=? OR shared=1', user.id), unseen: db.get('SELECT COUNT(*) n FROM notices WHERE user_id=? AND seen=0', user.id).n,
  }));

  /** Countries we have companies in that are on their weekend today. */
  const closed = (today) => { const all = db.all('SELECT DISTINCT main_country c FROM companies WHERE main_country IS NOT NULL').map((x) => x.c), off = all.filter((c) => U.isOff(today, c)); return { off, allOff: all.length > 0 && off.length === all.length }; };
  const queueInfo = (user, o) => { const rows = core.buildQueue(user, o), today = U.day(); return { rows, did: more.today(user), ...closed(today), messages: db.get("SELECT COUNT(*) n FROM tasks WHERE user_id=? AND done_at IS NULL AND kind IN('whatsapp','email','todo') AND due<?", user.id, U.at(U.addDays(today, 1), '00:00').toISOString()).n }; };
  on('GET', '/queue', ({ user }) => queueInfo(user));
  on('POST', '/queue/more', ({ user, body }) => queueInfo(user, { more: Math.min(50, Math.max(1, Number(body.n) || 10)), force: !!body.force }));

  on('GET', '/companies', ({ q, user }) => {
    const { sql, args } = where(q, user), size = 50, page = Math.max(0, Number(q.page) || 0);
    return { total: db.raw.prepare('SELECT COUNT(*) n FROM companies' + sql).get(...args).n, size, rows: query(`SELECT id,name,country,main_country,city,industry,segment,offer,tier,phones,email,domain,status,owner_id,score,last_contact,created_at,misses,source,agency,tags,branches,tool,platform,x FROM companies${sql} ORDER BY ${SORT[q.sort] || SORT.score} LIMIT ${size} OFFSET ${page * size}`, args) };
  });
  const EDIT = ['name', 'country', 'city', 'industry', 'segment', 'phones', 'email', 'domain', 'why', 'pitch', 'contact_role', 'first_message', 'notes', 'consent', 'source', 'agency'];
  function clean(b, was) {
    const o = text(pick(b, EDIT));
    if (o.name !== undefined) { if (!o.name) throw bad('اكتب اسم الشركة'); o.name_key = U.nameKey(o.name); }
    if (o.phones !== undefined) o.phones = U.splitPhones(o.phones, U.mainCountry(o.country ?? was?.country)).join(' / ');
    if (o.domain !== undefined) o.domain = U.domainOf(o.domain);
    if (o.email && !/^\S+@\S+\.\S+$/.test(o.email)) throw bad('الإيميل مش مكتوب صح');
    if (o.country !== undefined) o.main_country = U.mainCountry(o.country);
    return o;
  }
  on('POST', '/companies', ({ body, user }) => {
    const o = clean({ ...body, country: body.country || U.phoneCountry(body.phones) || 'السعودية', name: body.name || '' }); o.x = custom('company', body.x || {});
    const twin = db.get('SELECT id,name FROM companies WHERE (name_key=? AND main_country IS ?) OR (domain<>\'\' AND domain=?)', o.name_key, o.main_country, U.SHARED.has(o.domain) ? '-' : o.domain || '-');
    if (twin) throw Object.assign(bad(`الشركة دي موجودة: ${twin.name}`, 409), { extra: { id: twin.id } });
    const id = db.insert('companies', { offer: 'خدمات DigiTell', ...o, source: o.source || 'إضافة يدوي', owner_id: user.id, created_at: now(), updated_at: now() });
    core.rescore(id); core.act(id, user.id, 'system', 'اتضافت يدوي'); core.fire('company_new', { company_id: id }); return { id };
  });
  on('GET', '/companies/:id', ({ p, user }) => {
    const c = company(p.id, user), cty = U.COUNTRIES[c.main_country] || U.COUNTRIES['السعودية'];
    return {
      ...c, phones: core.goodPhones(c).map((n) => ({ n, wa: U.isMobile(n) || core.onWhatsapp(c, n), local: U.localOnly(n) })), bad: U.splitPhones(c.bad_phones), scoreWhy: core.score(c).why, theirTime: U.clock(new Date(), cty.tz), nextWork: U.workday(U.day(), 1, c.country), theirOff: U.isOff(U.day(new Date(), cty.tz), c.country),
      message: core.fill('{message}', c, user), contacts: db.all('SELECT * FROM contacts WHERE company_id=? ORDER BY id', c.id), deals: db.all(DEALS() + ' WHERE d.company_id=? ORDER BY d.id DESC', c.id),
      activities: db.all('SELECT * FROM activities WHERE company_id=? ORDER BY pinned DESC,at DESC,id DESC LIMIT 150', c.id), tasks: db.all('SELECT * FROM tasks WHERE company_id=? AND done_at IS NULL ORDER BY due', c.id),
      quotes: db.all('SELECT * FROM quotes WHERE company_id=? ORDER BY id DESC', c.id).map((x) => ({ ...x, items: JSON.parse(x.items), ...core.totals(x) })),
      sequence: db.get("SELECT e.id,e.step,s.name,s.steps FROM enrolments e JOIN sequences s ON s.id=e.sequence_id WHERE e.company_id=? AND e.status='active'", c.id) || null,
      ...more.companyExtra(c, user),
    };
  });
  on('PATCH', '/companies/:id', ({ p, body, user }) => {
    const c = company(p.id, user), o = clean(body, c); if (body.x) o.x = custom('company', body.x, c.x);
    if (body.owner_id !== undefined) { o.owner_id = userId(body.owner_id); if (o.owner_id !== c.owner_id) { core.act(c.id, user.id, 'system', 'المسؤول بقى ' + (o.owner_id ? db.get('SELECT name FROM users WHERE id=?', o.owner_id).name : 'محدش')); if (o.owner_id !== user.id) core.notify(o.owner_id, `${c.name} بقت معاك`, `#/c/${c.id}`); db.run('UPDATE tasks SET user_id=? WHERE company_id=? AND done_at IS NULL', o.owner_id, c.id); db.run('DELETE FROM queue WHERE company_id=? AND day=? AND done IS NULL', c.id, U.day()); } }
    if (body.status !== undefined) { if (!STATUS.includes(body.status)) throw bad('الحالة غير معروفة'); o.status = body.status; if (['dnc', 'rejected'].includes(o.status)) { core.stopSequences(c.id); db.run('DELETE FROM tasks WHERE company_id=? AND done_at IS NULL', c.id); } if (o.status !== c.status) core.act(c.id, user.id, 'system', `الحالة بقت: ${core.statuses()[o.status][0]}`); }
    if (body.parent_id !== undefined) { o.parent_id = body.parent_id ? company(body.parent_id, user).id : null; if (o.parent_id === c.id) throw bad('الشركة مينفعش تتبع نفسها'); }
    if (body.tier !== undefined) { if (![1, 2, 3, 4].includes(Number(body.tier))) throw bad('الترشيح غير صحيح'); o.tier = Number(body.tier); }
    if (body.restore_phone) o.bad_phones = U.splitPhones(c.bad_phones).filter((x) => x !== body.restore_phone).join(' / ');
    db.update('companies', c.id, { ...o, updated_at: now() }); core.rescore(c.id); if (o.status && o.status !== c.status) core.fire('status_changed', { company_id: c.id, status: o.status }); return { ok: 1 };
  });
  on('DELETE', '/companies/:id', ({ p, user }) => { need(user, 'delete'); const c = company(p.id, user); core.audit(user.id, `مسح شركة ${c.name}`); more.toTrash(c.id, user.id); return { ok: 1 }; });
  on('POST', '/companies/:id/log', ({ p, body, user }) => core.log(user, company(p.id, user).id, body));
  const PHONE = (o, c) => { if (o.phone) o.phone = U.splitPhones(o.phone, c.main_country)[0] || o.phone; };
  on('POST', '/companies/:id/contacts', ({ p, body, user }) => { const o = text(pick(body, ['name', 'role', 'phone', 'email']));  PHONE(o, company(p.id, user)); if (!o.name) throw bad('اكتب الاسم'); return { id: db.insert('contacts', { company_id: company(p.id, user).id, ...o, x: custom('contact', body.x || {}), created_at: now() }) }; });
  on('PATCH', '/contacts/:id', ({ p, body, user }) => { const k = db.get('SELECT * FROM contacts WHERE id=?', Number(p.id)); if (!k) throw bad('الشخص مش موجود', 404); const own = company(k.company_id, user); const o = text(pick(body, ['name', 'role', 'phone', 'email'])); PHONE(o, own); if (o.name === '') throw bad('اكتب الاسم'); db.update('contacts', k.id, { ...o, x: custom('contact', body.x, k.x) }); return { ok: 1 }; });
  on('DELETE', '/contacts/:id', ({ p, user }) => { const k = db.get('SELECT * FROM contacts WHERE id=?', Number(p.id)); if (k) company(k.company_id, user); db.run('DELETE FROM contacts WHERE id=?', Number(p.id)); return { ok: 1 }; });
  on('POST', '/companies/:id/sequence', ({ p, body, user }) => { if (!core.enrol(company(p.id, user).id, Number(body.sequence_id), user.id)) throw bad('الشركة في متابعة تانية، أو مش مناسبة'); return { ok: 1 }; });
  on('DELETE', '/companies/:id/sequence', ({ p, user }) => { const c = company(p.id, user); core.stopSequences(c.id); core.act(c.id, user.id, 'system', 'المتابعة وقفت'); return { ok: 1 }; });
  on('POST', '/companies/:id/message', ({ p, body, user }) => { const t = db.get('SELECT * FROM templates WHERE id=?', Number(body.template_id)), c = company(p.id, user); if (!t) throw bad('الرسالة مش موجودة', 404); return { subject: core.fill(t.subject, c, user), body: core.fill(t.body, c, user) }; });

  on('POST', '/bulk', ({ body, user }) => {
    let ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(Number.isInteger) : null;
    if (body.query) { const { sql, args } = where(body.query, user); ids = query(`SELECT id FROM companies${sql} ORDER BY score DESC,id LIMIT ?`, [...args, Math.min(5000, Number(body.limit) || 5000)]).map((x) => x.id); }
    if (!ids?.length) throw bad('مفيش شركات متعلمة');
    if (!body.query && !core.can(user, 'see_all')) ids.forEach((id) => company(id, user));
    let done = 0;
    db.tx(() => {
      if (body.action === 'owner') { need(user, 'assign'); const o = userId(body.owner_id); for (const id of ids) { done += db.run('UPDATE companies SET owner_id=?,updated_at=? WHERE id=?', o, now(), id).changes; db.run('UPDATE tasks SET user_id=? WHERE company_id=? AND done_at IS NULL', o, id); db.run('DELETE FROM queue WHERE company_id=? AND day=? AND done IS NULL', id, U.day()); } if (o && o !== user.id) core.notify(o, `${done} شركة بقوا معاك`, '#/companies?owner=me'); }
      else if (body.action === 'share') { need(user, 'assign'); const us = (body.users || []).map(userId).filter(Boolean); if (!us.length) throw bad('اختار الناس'); for (const id of ids) { const o = us[done % us.length]; db.run('UPDATE companies SET owner_id=?,updated_at=? WHERE id=?', o, now(), id); db.run('UPDATE tasks SET user_id=? WHERE company_id=? AND done_at IS NULL', o, id); db.run('DELETE FROM queue WHERE company_id=? AND day=? AND done IS NULL', id, U.day()); done++; } us.forEach((o) => o !== user.id && core.notify(o, 'اتوزعت عليك شركات جديدة', '#/companies?owner=me')); }
      else if (body.action === 'sequence') { if (ids.length > 200) throw bad('200 شركة بالكتير في المرة، عشان المهام متتراكمش'); for (const id of ids) if (core.enrol(id, Number(body.sequence_id), user.id)) done++; }
      else if (body.action === 'tier') { if (![1, 2, 3, 4].includes(Number(body.tier))) throw bad('الترشيح غير صحيح'); for (const id of ids) { db.run('UPDATE companies SET tier=? WHERE id=?', Number(body.tier), id); core.rescore(id); done++; } }
      else if (body.action === 'tag' || body.action === 'untag') { if (!db.get('SELECT 1 x FROM tags WHERE id=?', Number(body.tag))) throw bad('اختار العلامة'); const on1 = body.action === 'tag'; for (const id of ids) if (core.setTag(id, body.tag, on1)) { done++; if (on1 && ids.length <= 500) core.fire('tag_added', { company_id: id, tag: Number(body.tag) }); } }
      else if (body.action === 'status') { if (!STATUS.includes(body.status)) throw bad('الحالة غير معروفة'); for (const id of ids) { done += db.run('UPDATE companies SET status=?,updated_at=? WHERE id=? AND status<>?', body.status, now(), id, body.status).changes; if (['dnc', 'rejected'].includes(body.status)) { core.stopSequences(id); db.run('DELETE FROM tasks WHERE company_id=? AND done_at IS NULL', id); } } }
      else if (body.action === 'field') { const k = Number(body.field); if (!db.get("SELECT 1 x FROM fields WHERE id=? AND entity='company'", k)) throw bad('اختار الخانة'); for (const id of ids) { const c = db.get('SELECT x FROM companies WHERE id=?', id); if (c) { db.update('companies', id, { x: custom('company', { ['f' + k]: body.value ?? '' }, c.x) }); done++; } } }
      else if (body.action === 'delete') { need(user, 'delete'); if (ids.length > 1000) throw bad('1000 شركة بالكتير في المرة'); for (const id of ids) { more.toTrash(id, user.id); done++; } }
      else if (body.action === 'star') for (const id of ids) done += db.run('INSERT OR IGNORE INTO stars VALUES(?,?)', user.id, id).changes;
      else if (body.action === 'queue') { if (ids.length > 100) throw bad('100 شركة بالكتير في قايمة اليوم'); let t = Math.ceil(Date.now() / 9e5) * 9e5; for (const id of ids) { const c = company(id); if (['dnc', 'rejected'].includes(c.status) || (c.owner_id && c.owner_id !== user.id)) continue; const d = new Date(t); if (db.run('INSERT OR IGNORE INTO queue(user_id,day,company_id,slot,why) VALUES(?,?,?,?,?)', user.id, U.day(), id, U.day(d) === U.day() && U.clock(d) < '18:00' ? U.clock(d) : '', 'انت ضفتها').changes) { if (!c.owner_id) db.run('UPDATE companies SET owner_id=? WHERE id=?', user.id, id); done++; t += 9e5; } } }
      else throw bad('الإجراء غير معروف');
      core.audit(user.id, `${body.action} على ${done} شركة`);
    });
    return { done, skipped: ids.length - done };
  });

  on('GET', '/deals', ({ user }) => db.all(DEALS() + ` WHERE (s.kind='open' OR d.closed_at>?)${mine(user, 'd.owner_id')} ORDER BY d.stage_at DESC`, new Date(Date.now() - 60 * 864e5).toISOString()));
  on('POST', '/deals', ({ body, user }) => ({ id: db.tx(() => core.addDeal(user, { ...body, company_id: company(body.company_id, user).id, x: JSON.parse(custom('deal', body.x || {})), owner_id: body.owner_id ? userId(body.owner_id) : null, title: String(body.title || '').slice(0, 200) })) }));
  on('PATCH', '/deals/:id', ({ p, body, user }) => {
    const id = Number(p.id), d = deal(id, user);
    db.tx(() => {
      const o = {}; if (body.title) o.title = String(body.title).slice(0, 200);
      if (body.value !== undefined) { o.value = Number(body.value); if (!(o.value >= 0)) throw bad('القيمة لازم تكون رقم'); }
      if (body.currency !== undefined) { if (!core.markets.known(body.currency)) throw bad('اختار العملة'); o.currency = body.currency; }
      if (body.close_date) { if (!/^\d{4}-\d\d-\d\d$/.test(body.close_date)) throw bad('التاريخ مش صحيح'); o.close_date = body.close_date; }
      if (body.owner_id !== undefined) o.owner_id = userId(body.owner_id);
      if (body.x) o.x = custom('deal', body.x, d.x);
      if (body.items) { const it = core.cleanItems(body.items); o.items = JSON.stringify(it); if (it.length && body.value === undefined) o.value = Math.round(it.reduce((a, i) => a + i.qty * i.price, 0) * 100) / 100; }
      if (body.prob !== undefined) o.prob = body.prob === '' || body.prob === null ? null : Math.min(100, Math.max(0, Number(body.prob) || 0));
      if (body.notes !== undefined) o.notes = String(body.notes).slice(0, 4000);
      if (Array.isArray(body.checks)) o.checks = JSON.stringify(body.checks.map(String).slice(0, 200));
      db.update('deals', id, o);
      if (body.stage_id) core.moveDeal(user, id, body.stage_id, String(body.reason || '').slice(0, 300));
    });
    return { ok: 1 };
  });
  on('DELETE', '/deals/:id', ({ p, user }) => { const d = deal(p.id, user); if (!core.can(user, 'delete') && d.owner_id !== user.id) throw bad('الصفقة مع حد تاني', 403); db.insert('trash', { kind: 'deal', title: d.title, data: JSON.stringify(d), user_id: user.id, at: now() }); db.run('DELETE FROM deals WHERE id=?', d.id); core.act(d.company_id, user.id, 'deal', `الصفقة اتمسحت: ${d.title}`); return { ok: 1 }; });
  on('GET', '/forecast', ({ user }) => { const f = forecast(); if (!core.can(user, 'see_all')) f.people = f.people.filter((p) => p.id === user.id); return f; });
  on('GET', '/reports', ({ q, user }) => { need(user, 'reports'); if (!core.can(user, 'see_all')) q.user = user.id; const to = /^\d{4}-\d\d-\d\d$/.test(q.to) ? q.to : U.day(), from = /^\d{4}-\d\d-\d\d$/.test(q.from) ? q.from : U.addDays(to, -29); if (from > to || Date.parse(to) - Date.parse(from) > 400 * 864e5) throw bad('الفترة مش صحيحة'); return report(from, to, q.user); });

  on('GET', '/tasks', ({ q, user }) => { const who = q.user === 'all' && core.can(user, 'team') ? null : user.id; return query(`SELECT t.*,c.name cname,c.industry,c.main_country,c.phones,c.email cemail FROM tasks t LEFT JOIN companies c ON c.id=t.company_id WHERE t.done_at IS NULL${who ? ' AND t.user_id=?' : ''} ORDER BY t.due LIMIT 500`, who ? [who] : []); });
  on('POST', '/tasks', ({ body, user }) => { if (!String(body.title || '').trim()) throw bad('اكتب المهمة'); return { id: core.addTask({ company_id: body.company_id ? company(body.company_id, user).id : null, user_id: body.user_id ? userId(body.user_id) : user.id, kind: ['call', 'whatsapp', 'email', 'meeting', 'todo'].includes(body.kind) ? body.kind : 'todo', title: String(body.title).trim().slice(0, 300), due: U.at(body.date || U.day(), body.time || '12:00').toISOString() }) }; });
  on('PATCH', '/tasks/:id', ({ p, body, user }) => { const t = db.get('SELECT * FROM tasks WHERE id=?', Number(p.id)); if (!t) throw bad('المهمة مش موجودة', 404); if (!core.can(user, 'team') && t.user_id !== user.id) throw bad('المهمة مع حد تاني', 403); db.tx(() => { if (body.done) core.finishTask(t); if (body.date) db.update('tasks', t.id, { due: U.at(body.date, body.time || U.clock(new Date(t.due))).toISOString() }); }); return { ok: 1 }; });
  on('DELETE', '/tasks/:id', ({ p, user }) => { const t = db.get('SELECT * FROM tasks WHERE id=?', Number(p.id)); if (t && !core.can(user, 'team') && t.user_id !== user.id) throw bad('المهمة مع حد تاني', 403); if (t?.enrolment_id) throw bad('دي من متابعة متسلسلة. وقف المتابعة من ملف الشركة'); db.run('DELETE FROM tasks WHERE id=?', Number(p.id)); return { ok: 1 }; });

  on('GET', '/quotes', ({ user }) => db.all(`SELECT q.*,c.name cname,c.main_country FROM quotes q JOIN companies c ON c.id=q.company_id WHERE 1=1${mine(user, 'c.owner_id')} ORDER BY q.id DESC LIMIT 300`).map((x) => ({ ...x, items: JSON.parse(x.items), ...core.totals(x) })));
  on('POST', '/quotes', ({ body, user }) => { need(user, 'quotes'); if (body.company_id) company(body.company_id, user); const q = db.get('SELECT * FROM quotes WHERE id=?', core.saveQuote(user, body)); return { id: q.id, token: q.token, number: q.number }; });
  on('POST', '/quotes/:id/approve', ({ p, user }) => { need(user, 'approve'); const q = db.get('SELECT * FROM quotes WHERE id=?', Number(p.id)); if (!q) throw bad('العرض مش موجود', 404); db.update('quotes', q.id, { approval: 0 }); core.notify(q.user_id, `الخصم في ${q.number} اتوافق عليه. ابعته للعميل`, `#/c/${q.company_id}`); core.act(q.company_id, user.id, 'quote', `وافق على خصم ${q.discount}% في ${q.number}`, { deal_id: q.deal_id }); return { ok: 1 }; });
  on('POST', '/quotes/:id/sent', ({ p, user }) => { const q = db.get('SELECT * FROM quotes WHERE id=?', Number(p.id)); if (!q) throw bad('العرض مش موجود', 404); if (q.approval) throw bad('العرض مستني موافقة على الخصم'); if (q.status === 'draft') { db.update('quotes', q.id, { status: 'sent' }); core.act(q.company_id, user.id, 'quote', `العرض ${q.number} اتبعت`, { deal_id: q.deal_id }); } return { ok: 1 }; });

  on('GET', '/notices', ({ user }) => { const r = db.all('SELECT * FROM notices WHERE user_id=? ORDER BY id DESC LIMIT 40', user.id); db.run('UPDATE notices SET seen=1 WHERE user_id=?', user.id); return r; });
  on('GET', '/unseen', ({ user }) => ({ n: db.get('SELECT COUNT(*) n FROM notices WHERE user_id=? AND seen=0', user.id).n, today: U.day() }));
  on('POST', '/views', ({ body, user }) => { if (!body.name) throw bad('اكتب اسم القايمة'); return { id: db.insert('views', { user_id: user.id, name: String(body.name).slice(0, 80), query: JSON.stringify(body.query || {}), shared: body.shared && core.can(user, 'assign') ? 1 : 0 }) }; });
  on('DELETE', '/views/:id', ({ p, user }) => { const v = db.get('SELECT * FROM views WHERE id=?', Number(p.id)); if (v && v.user_id !== user.id && !core.can(user, 'settings')) throw bad('القايمة دي بتاعة حد تاني', 403); db.run('DELETE FROM views WHERE id=?', Number(p.id)); return { ok: 1 }; });

  /* settings */
  on('PATCH', '/me', ({ body, user }) => {
    const o = {}; if (body.daily) o.daily = Math.min(200, Math.max(1, Number(body.daily) || 25)); if (/^\d\d:\d\d$/.test(body.start || '')) o.start = body.start;
    if (body.focus) o.focus = JSON.stringify({ countries: (body.focus.countries || []).filter((c) => U.COUNTRIES[c]), offers: (body.focus.offers || []).map(String).slice(0, 6), industries: (body.focus.industries || []).map(String).slice(0, 30), minScore: Math.min(100, Math.max(0, Number(body.focus.minScore) || 0)) });
    if (body.prefs && typeof body.prefs === 'object') { const v = { ...JSON.parse(user.prefs), ...body.prefs }; o.prefs = JSON.stringify(v); if (o.prefs.length > 20000) throw bad('الاختيارات كتير زيادة'); }
    if (body.password) { if (body.password.length < 8) throw bad('الباسورد 8 حروف على الأقل'); if (user.pass && !U.verify(String(body.old || ''), user.pass)) throw bad('الباسورد القديم غلط'); o.pass = U.hash(body.password); }
    db.update('users', user.id, o); return { ok: 1 };
  }, { self: true });
  on('GET', '/admin', ({ user }) => { need(user, 'settings'); const t = db.setting('tasksApi', {}); return { users: db.all('SELECT * FROM users ORDER BY id').map(me), rules: db.all('SELECT * FROM rules ORDER BY id').map((r) => ({ ...r, cond: JSON.parse(r.cond), action: JSON.parse(r.action) })), score: db.setting('score', {}), scoreRules: db.setting('scoreRules', []), roles: core.roles(), perms: PERMS, assign: db.setting('assign', { rules: [] }).rules, offDays: Object.fromEntries(Object.entries(U.COUNTRIES).map(([k, v]) => [k, v.off])), tasksApi: { url: t.url || '', team: t.team || '', tasks: t.tasks || [], on: !!t.token }, audit: db.all('SELECT a.*,u.name FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 60'), pm: !!env.PM_LOGIN_URL }; });
  const roleKey = (k) => (k === 'admin' || core.roles().some((r) => r.key === k) ? k : null);
  on('POST', '/users', ({ body, user }) => {
    admin(user); const email = String(body.email || '').trim().toLowerCase(); if (!body.name || !/^\S+@\S+\.\S+$/.test(email)) throw bad('اكتب الاسم والإيميل');
    if (db.get('SELECT 1 x FROM users WHERE email=?', email)) throw bad('الإيميل ده موجود', 409);
    if (body.password ? body.password.length < 8 : !env.PM_LOGIN_URL) throw bad('اكتب باسورد 8 حروف على الأقل');
    const n = db.get('SELECT COUNT(*) n FROM users').n; core.audit(user.id, `ضاف ${body.name}`);
    return { id: db.insert('users', { name: String(body.name).slice(0, 80), email, pass: body.password ? U.hash(body.password) : null, role: roleKey(body.role) || 'rep', color: COLORS[n % COLORS.length], created_at: now() }) };
  });
  on('PATCH', '/users/:id', ({ p, body, user }) => {
    admin(user); const id = Number(p.id), o = {};
    if (body.name) o.name = String(body.name).slice(0, 80); if (roleKey(body.role)) o.role = body.role; if (/^#[0-9a-f]{6}$/i.test(body.color || '')) o.color = body.color; if (body.goals) o.goals = JSON.stringify(Object.fromEntries(['calls', 'messages', 'meetings'].map((k) => [k, Math.max(0, Math.min(500, Number(body.goals[k]) || 0))]))); if (body.active !== undefined) o.active = body.active ? 1 : 0;
    if (body.target !== undefined) o.target = Math.max(0, Number(body.target) || 0); if (body.daily) o.daily = Math.min(200, Math.max(1, Number(body.daily) || 25));
    if (body.password) { if (body.password.length < 8) throw bad('الباسورد 8 حروف على الأقل'); o.pass = U.hash(body.password); }
    if (id === user.id && (o.active === 0 || (o.role && o.role !== 'admin'))) throw bad('مينفعش تشيل صلاحيتك بنفسك');
    db.update('users', id, o); if (o.active === 0 || o.pass) db.run('DELETE FROM sessions WHERE user_id=? AND token<>?', id, id === user.id ? user.sid : ''); return { ok: 1 };
  });
  on('PUT', '/settings', ({ body, user }) => {
    need(user, 'settings');
    if (body.company) { const c = body.company, old = db.setting('company', {}); if (c.currency && !/^[A-Z]{3}$/.test(c.currency)) throw bad('العملة 3 حروف، زي SAR'); db.set('company', { ...old, ...pick(c, ['name', 'currency', 'quoteNote']), vat: Math.min(100, Math.max(0, Number(c.vat ?? old.vat) || 0)), target: Math.max(0, Number(c.target ?? old.target) || 0), quoteDays: Math.max(1, Number(c.quoteDays ?? old.quoteDays) || 14), maxDiscount: Math.min(100, Math.max(0, Number(c.maxDiscount ?? old.maxDiscount) || 0)), color: /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : old.color, ...pick(c, ['quoteFooter', 'address', 'taxNo']) }); }
    more.saveSettings(body, user);
    if (body.score) { const s = db.setting('score', {}); for (const k in s) if (body.score[k] !== undefined) s[k] = Math.max(-100, Math.min(100, Number(body.score[k]) || 0)); db.set('score', s); core.rescoreAll(); }
    if (body.tasksApi) { const t = body.tasksApi, old = db.setting('tasksApi', {}); if (t.url && !/^https?:\/\//.test(t.url)) throw bad('العنوان لازم يبدأ بـ https'); db.set('tasksApi', { url: t.url ?? old.url, team: t.team ?? old.team, tasks: Array.isArray(t.tasks) ? t.tasks.filter((x) => x.title).slice(0, 20) : old.tasks || [], token: t.off ? '' : t.token || old.token }); }
    core.audit(user.id, 'عدل الإعدادات'); return { ok: 1 };
  });
  const crud = (name, make) => {
    on('POST', `/${name}`, ({ body, user }) => { need(user, 'settings'); return { id: db.insert(name, make(body)) }; });
    on('PUT', `/${name}/:id`, ({ p, body, user }) => { need(user, 'settings'); db.update(name, Number(p.id), make(body)); return { ok: 1 }; });
    if (name !== 'rules') on('DELETE', `/${name}/:id`, ({ p, user }) => { need(user, 'settings'); if (name === 'sequences') for (const e of db.all("SELECT DISTINCT company_id c FROM enrolments WHERE sequence_id=? AND status='active'", Number(p.id))) core.stopSequences(e.c); db.run(`DELETE FROM ${name} WHERE id=?`, Number(p.id)); return { ok: 1 }; });
  };
  const must = (v, m) => { const s = String(v || '').trim(); if (!s) throw bad(m); return s.slice(0, 4000); };
  crud('templates', (b) => ({ name: must(b.name, 'اكتب اسم الرسالة'), channel: b.channel === 'email' ? 'email' : 'whatsapp', lang: b.lang === 'en' ? 'en' : 'ar', subject: b.subject ? String(b.subject).slice(0, 300) : null, body: must(b.body, 'اكتب الرسالة') }));
  crud('sequences', (b) => { const steps = (b.steps || []).map((s) => ({ day: Math.max(0, Number(s.day) || 0), kind: ['call', 'whatsapp', 'email', 'todo'].includes(s.kind) ? s.kind : 'call', title: String(s.title || '').slice(0, 200) || 'متابعة', template: Number(s.template) || undefined })).sort((x, y) => x.day - y.day); if (!steps.length) throw bad('ضيف خطوة واحدة على الأقل'); return { name: must(b.name, 'اكتب اسم المتابعة'), active: b.active === false || b.active === 0 ? 0 : 1, steps: JSON.stringify(steps) }; });
  const TRIG = ['outcome', 'stage_changed', 'quote_viewed', 'quote_accepted', 'deal_stuck', 'quiet', 'company_new', 'form_submitted', 'tag_added', 'status_changed', 'deal_new', 'task_late', 'contract_ending', 'payment_late', 'doc_opened'], ACT = ['task', 'notify', 'stage', 'owner', 'sequence', 'webhook', 'tag', 'untag', 'status', 'field', 'deal', 'share', 'tasksapp'];
  const action = (b) => {
    if (!ACT.includes(b?.type)) throw bad('اختار إيه اللي يحصل');
    const a = pick(b, ['type', 'kind', 'title', 'days', 'text', 'stage', 'user', 'sequence', 'url', 'reason', 'tag', 'status', 'field', 'value', 'pipeline', 'assignee']);
    if (a.type === 'webhook' && !/^https?:\/\/\S+$/.test(a.url || '')) throw bad('اكتب الرابط كامل');
    if (a.type === 'owner') a.user = userId(a.user) || (() => { throw bad('اختار الشخص'); })();
    if (a.type === 'stage' && !core.stages().some((s) => s.id === Number(a.stage))) throw bad('اختار المرحلة');
    if (a.type === 'sequence' && !db.get('SELECT 1 x FROM sequences WHERE id=?', Number(a.sequence))) throw bad('اختار المتابعة');
    if (['tag', 'untag'].includes(a.type) && !db.get('SELECT 1 x FROM tags WHERE id=?', Number(a.tag))) throw bad('اختار العلامة');
    if (a.type === 'status' && !STATUS.includes(a.status)) throw bad('اختار الحالة');
    if (a.type === 'field' && !db.get("SELECT 1 x FROM fields WHERE id=? AND entity='company'", Number(a.field))) throw bad('اختار الخانة');
    return a;
  };
  crud('rules', (b) => {
    if (!TRIG.includes(b.trigger)) throw bad('اختار إيه اللي يحصل');
    const a = action(b.action), also = (Array.isArray(b.action.also) ? b.action.also : []).slice(0, 5).map(action); if (also.length) a.also = also;
    return { name: must(b.name, 'اكتب اسم القاعدة'), active: b.active === false || b.active === 0 ? 0 : 1, trigger: b.trigger, cond: JSON.stringify(pick(b.cond || {}, ['outcome', 'stage', 'days', 'tag', 'status', 'form', 'filter'])), action: JSON.stringify(a) };
  });
  on('DELETE', '/rules/:id', ({ p, user }) => { need(user, 'settings'); db.run('DELETE FROM rules WHERE id=?', Number(p.id)); return { ok: 1 }; });
  on('PUT', '/stages', ({ body, user }) => {
    need(user, 'settings'); const s = body.stages || [], cur = core.stages().filter((x) => x.pipeline_id === (Number(body.pipeline_id) || 1));
    const pid = Number(body.pipeline_id) || 1; if (!db.get('SELECT 1 x FROM pipelines WHERE id=?', pid)) throw bad('المسار مش موجود', 404);
    if (s.filter((x) => x.kind === 'won').length !== 1 || s.filter((x) => x.kind === 'lost').length !== 1 || !s.some((x) => x.kind === 'open')) throw bad('لازم مرحلة اتفاق واحدة، ومرحلة مكملناش واحدة، ومرحلة مفتوحة على الأقل');
    db.tx(() => {
      for (const o of cur) if (!s.some((x) => Number(x.id) === o.id)) { if (db.get('SELECT 1 x FROM deals WHERE stage_id=?', o.id)) throw bad(`انقل صفقات "${o.name}" الأول`); db.run('DELETE FROM stages WHERE id=?', o.id); }
      s.forEach((x, pos) => { const v = { name: must(x.name, 'اكتب اسم المرحلة').slice(0, 60), prob: x.kind === 'won' ? 100 : x.kind === 'lost' ? 0 : Math.min(99, Math.max(1, Number(x.prob) || 10)), color: /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : '#7b6b63', kind: ['won', 'lost'].includes(x.kind) ? x.kind : 'open', pos, pipeline_id: pid, ...(Array.isArray(x.checklist) ? { checklist: JSON.stringify(x.checklist.filter((c) => c?.t).slice(0, 15).map((c) => ({ t: String(c.t).slice(0, 120), must: c.must ? 1 : 0 }))) } : {}) }; if (x.id && cur.some((o) => o.id === Number(x.id))) db.update('stages', Number(x.id), v); else db.insert('stages', v); });
    }); return { ok: 1 };
  });
  on('POST', '/import', ({ raw, user, q }) => { need(user, 'import'); const rows = U.parseCSV(raw.toString('utf8')); if (!rows.length) throw bad('الملف فاضي'); if (!Object.keys(rows[0]).some((h) => ['name', 'Name', 'Company', 'الشركة', 'اسم الشركة'].includes(h))) throw bad('مفيش عمود باسم "الشركة"'); return core.importRows(rows, user.id, { name: q.name, tag: q.tag, assign: q.assign }); }, { raw: true, max: 60e6 });
  on('GET', '/export', async ({ q, user, res }) => {
    need(user, 'export'); const { sql, args } = where(q, user), names = Object.fromEntries(db.all('SELECT id,name FROM users').map((u) => [u.id, u.name]));
    const H = [['الشركة', 'name'], ['الدولة', 'country'], ['المدينة', 'city'], ['المجال', 'industry'], ['الفئة', 'segment'], ['تليفون', 'phones'], ['إيميل', 'email'], ['الموقع', 'domain'], ['حالة التواصل', 'status'], ['الترتيب', 'score'], ['المسؤول', 'owner_id'], ['تاريخ آخر تواصل', 'last_contact'], ['أداة التسويق', 'tool'], ['منصة المتجر', 'platform'], ['ملاحظات', 'notes'], ['العلامات', 'tags'], ...db.all("SELECT * FROM fields WHERE entity='company' ORDER BY pos,id").map((f) => [f.label, 'f' + f.id])], tg = Object.fromEntries(db.all('SELECT id,name FROM tags').map((t) => [t.id, t.name])), sts = core.statuses();
    const val = (r, k) => (k === 'owner_id' ? names[r.owner_id] : k === 'status' ? sts[r.status][0] : k === 'tags' ? String(r.tags).split('|').filter(Boolean).map((t) => tg[t]).join('، ') : /^f\d+$/.test(k) ? [JSON.parse(r.x)[k]].flat().join('، ') : r[k]);
    const ids = query(`SELECT id FROM companies${sql} ORDER BY score DESC,id`, args).map((r) => r.id); core.audit(user.id, `نزل ${ids.length} شركة في ملف`);
    res.setHeader('content-type', 'text/csv; charset=utf-8'); res.setHeader('content-disposition', 'attachment; filename="companies.csv"');
    // Sent in parts: 100,000 companies in one piece need more memory than the container has.
    res.write('\uFEFF' + H.map((h) => h[0]).join(','));
    const one = db.raw.prepare('SELECT * FROM companies WHERE id=?');
    for (let i = 0; i < ids.length && !res.destroyed; i += 1000) {
      const part = ids.slice(i, i + 1000).map((id) => one.get(id)).filter(Boolean).map((r) => '\r\n' + H.map((h) => U.cell(val(r, h[1]))).join(',')).join('');
      if (!res.write(part)) await new Promise((ok) => { const go = () => { res.off('drain', go); res.off('close', go); ok(); }; res.on('drain', go); res.on('close', go); });
      else await new Promise(setImmediate);
    }
    res.end(); return undefined;
  });

  const more = require('./lib/more')({ on, db, core, env, opts, need, admin, company, deal, mine, custom, where, query, userId, text, pick, clean, throttle, DEALS, dir: opts.files || path.join(env.DATA_DIR || path.join(__dirname, 'data'), 'files') });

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
    if (/^\/(f|d|cal)\//.test(url.pathname)) return more.pub(req, res, url, ip, { read, staff: () => session(req) });
    const qm = /^\/q\/([\w-]{20,60})(\/accept)?$/.exec(url.pathname);
    if (qm) {
      const q = db.get('SELECT * FROM quotes WHERE token=?', qm[1]), staff = session(req); res.setHeader('x-robots-tag', 'noindex');
      if (!q || (q.approval && !staff)) { res.writeHead(404, { 'content-type': TYPES['.html'] }); return res.end(quotePage.missing()); }
      if (qm[2]) { if (req.method !== 'POST') throw bad('غير مسموح', 405); throttle('q' + ip, 20, 6e5); const b = new URLSearchParams((await read(req, 5000)).toString()); let err = ''; try { core.acceptQuote(q, b.get('name')); } catch (e) { if (!e.status) throw e; err = e.message; } if (!err) { res.writeHead(303, { location: '/q/' + q.token }); return res.end(); } res.writeHead(400, { 'content-type': TYPES['.html'] }); return res.end(page(q, err)); }
      // Link previews in chat apps open the page too; only a real browser counts as a view.
      if (req.method === 'GET' && !staff && !/bot|crawl|spider|preview|whatsapp|facebookexternalhit|telegram|slack/i.test(req.headers['user-agent'] || '')) core.viewQuote(q);
      res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' }); return res.end(page(db.get('SELECT * FROM quotes WHERE id=?', q.id)));
    }
    if (url.pathname.startsWith('/api/')) {
      let user = session(req), api = false;
      const key = /^Bearer (\S+)$/.exec(req.headers.authorization || '');
      if (url.pathname.startsWith('/api/v1/')) { throttle('api' + ip, 600, 6e4); user = key && more.byToken(key[1]); if (!user) throw bad('Token is missing or wrong', 401); url.pathname = url.pathname.replace('/v1', ''); api = true; if (!more.open(req.method, url.pathname)) throw bad('Not available in the API', 404); }
      for (const r of R) {
        const m = req.method === r.method && r.re.exec(url.pathname); if (!m) continue;
        if (!r.open && !user) throw bad('سجل دخولك', 401);
        if (user && req.method !== 'GET' && !r.self && !core.can(user, 'edit')) throw bad('صلاحيتك مشاهدة بس', 403);
        if (req.method !== 'GET' && /^\/api\/deals/.test(url.pathname)) need(user, 'deals');
        let raw, body = {};
        if (req.method !== 'GET') {
          // Browsers cannot send these types across sites without a preflight, which closes cross-site posts.
          const ct = req.headers['content-type'] || ''; if (!(r.type || (r.raw ? /^text\/csv/ : /^application\/json/)).test(ct)) throw bad('نوع البيانات غير مقبول', 415);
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
  const page = (q, err) => quotePage.render(q, core.totals(q), db.get('SELECT * FROM companies WHERE id=?', q.company_id), db.get('SELECT * FROM users WHERE id=?', q.user_id), { ...db.setting('company', {}), taxNo: core.markets.market(db.get('SELECT main_country m FROM companies WHERE id=?', q.company_id)?.m).taxNo }, U.day(), err);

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
