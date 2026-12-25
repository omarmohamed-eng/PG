const express = require('express');
const U = require('./util');
const H = require('./hours');
const Countries = require('./countries');
const packs = require('./packs');
const net = require('./net');
const { PERMS, DEFAULTS } = require('./engine');
const { HttpError, bad, need, text, oneOf } = U;
const J = JSON.parse, DAY = 864e5;
const PAGES = ['inbox', 'board', 'desk', 'customers', 'articles', 'rules', 'reports'];
const color = (c) => { if (!/^#[0-9a-f]{6}$/i.test(c || '')) throw bad('اللون غير صحيح'); return c.toLowerCase(); };
const list = (v, max, len, msg = 'القايمة غير صحيحة') => { if (!Array.isArray(v) || v.length > max) throw bad(msg); return [...new Set(v.map((x) => text(x, len)).filter(Boolean))]; };

// ---------- الإعدادات الجديدة، كل جزء بيتراجع لوحده ----------
function cleanBot(b, cid, q) {
  let n = 0;
  const walk = (items, depth) => {
    if (!Array.isArray(items) || items.length > 8 || depth > 3) throw bad('البوت: 8 زراير بالكتير، و3 مستويات');
    return items.map((x) => {
      if (++n > 60) throw bad('زراير البوت كتير زيادة');
      const act = oneOf(x.do, ['answer', 'menu', 'order', 'human']), type = x.type_id ? Number(x.type_id) : null;
      if (type && !q('SELECT 1 FROM types WHERE id = ? AND company_id = ?').get(type, cid)) throw bad('النوع مش موجود');
      return { label: need(x.label, 'اكتب كلام الزرار', 40), do: act, text: act === 'answer' ? need(x.text, 'اكتب الإجابة', 1000) : text(x.text, 1000), type_id: act === 'human' ? type : null, items: act === 'menu' ? walk(x.items || [], depth + 1) : [] };
    });
  };
  const items = walk(b.items || [], 1); if (b.on && !items.length) throw bad('ضيف زرار واحد على الأقل');
  return { on: !!b.on, greeting: text(b.greeting, 300), items };
}
function settings(b, cfg, cid, q) {
  const ownFile = (tok) => { if (!tok) return ''; const f = q("SELECT 1 FROM files WHERE token = ? AND company_id = ? AND mime LIKE 'image/%'").get(String(tok), cid); if (!f) throw bad('الصورة مش موجودة'); return String(tok); };
  if (b.brand) cfg.brand = { name: text(b.brand.name, 40), color: color(b.brand.color), rail: color(b.brand.rail), logo: ownFile(b.brand.logo), cover: ownFile(b.brand.cover) };
  if (b.nav) { if (!Array.isArray(b.nav) || b.nav.length > 7 || new Set(b.nav.map((x) => x.k)).size !== b.nav.length) throw bad('القايمة غير صحيحة'); cfg.nav = b.nav.map((x) => ({ k: oneOf(x.k, PAGES), label: text(x.label, 24), hidden: !!x.hidden && x.k !== 'inbox' })); }
  if (b.status_names) cfg.status_names = Object.fromEntries(['new', 'open', 'pending', 'solved'].map((k) => [k, text(b.status_names[k], 30)]).filter((x) => x[1]));
  if (b.chat) cfg.chat = { side: oneOf(b.chat.side, ['left', 'right']), shape: oneOf(b.chat.shape, ['round', 'square', 'pill']), label: text(b.chat.label, 24), title: text(b.chat.title, 40), greeting: text(b.chat.greeting, 300), offline: text(b.chat.offline, 300), phone: oneOf(b.chat.phone, ['required', 'optional', 'hidden']), email: oneOf(b.chat.email, ['required', 'optional', 'hidden']), files: !!b.chat.files };
  if (b.bot) cfg.bot = cleanBot(b.bot, cid, q);
  if (b.banner) cfg.banner = { on: !!b.banner.on, text: b.banner.on ? need(b.banner.text, 'اكتب التنبيه', 300) : text(b.banner.text, 300), tone: oneOf(b.banner.tone, ['info', 'warn', 'good']) };
  if (b.breaks) cfg.breaks = list(b.breaks, 10, 24);
  if (b.approvals) cfg.approvals = list(b.approvals, 12, 40);
  if (b.rate_why) cfg.rate_why = list(b.rate_why, 8, 40);
  if (b.rate_question !== undefined) cfg.rate_question = text(b.rate_question, 120);
  if (b.assign_mode) cfg.assign_mode = oneOf(b.assign_mode, ['load', 'turn']);
  if (b.scorecard) { if (!Array.isArray(b.scorecard) || !b.scorecard.length || b.scorecard.length > 10) throw bad('بنود التقييم من 1 لـ 10'); cfg.scorecard = b.scorecard.map((x) => ({ name: need(x.name, 'اكتب اسم البند', 60), weight: oneOf(Number(x.weight), [1, 2, 3]) })); }
  if (b.goals) cfg.goals = Object.fromEntries([['first_reply', 1, 10080], ['on_time', 1, 100], ['rating', 1, 5]].map(([k, a, z]) => { const n = Number(b.goals[k]); if (!(n >= a && n <= z)) throw bad('الهدف غير صحيح'); return [k, n]; }));
  if (b.perms) cfg.perms = Object.fromEntries(['agent', 'manager', 'light'].map((r) => { const p = list(b.perms[r], 30, 30); if (p.some((x) => !Object.hasOwn(PERMS, x)) || (r === 'light' && p.some((x) => x !== 'phones'))) throw bad('الصلاحية غير صحيحة'); return [r, p]; }));
}

// ---------- CSV ----------
const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; // الشرطة العليا بتمنع إكسل يشغّل كلام العميل كمعادلة
const csv = (rows) => `\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`;
function parseCsv(s) {
  const rows = []; let row = [], c = '', quoted = false; s = String(s).replace(/^\ufeff/, ''); const first = s.split('\n', 1)[0], sep = first.split(';').length > first.split(',').length ? ';' : ',';
  for (let i = 0; i < s.length; i++) {
    const x = s[i];
    if (quoted) { if (x === '"') { if (s[i + 1] === '"') { c += '"'; i++; } else quoted = false; } else c += x; }
    else if (x === '"' && !c) quoted = true; else if (x === sep) { row.push(c); c = ''; } else if (x === '\n') { row.push(c.replace(/\r$/, '')); rows.push(row); row = []; c = ''; } else c += x;
  }
  if (c || row.length) { row.push(c.replace(/\r$/, '')); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

function mount(app, { q, tx, once, clock, E, F, live, demo, secret, publicUrl, auth, perm, own, getTicket, scope, audit, throttle, bySlug, CARD, card }) {
  const id = (r) => Number(r.lastInsertRowid), staff = auth(), admin = auth('admin'), replier = auth('admin', 'manager', 'agent'), cidOf = (req) => req.user.company_id;
  const ok = (res) => res.json({ ok: true });
  const crud = (path, table, who, clean, label, usable) => { // قوايم التخصيص كلها بنفس الشكل
    const put = (req, old) => { const v = clean(req, old), ks = Object.keys(v); if (old) { q(`UPDATE ${table} SET ${ks.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...ks.map((k) => v[k]), old.id); return old.id; } if (q(`SELECT COUNT(*) n FROM ${table} WHERE company_id = ?`).get(cidOf(req)).n >= 60) throw bad('وصلت لأقصى عدد'); return id(q(`INSERT INTO ${table} (company_id, ${ks.join(', ')}) VALUES (?${', ?'.repeat(ks.length)})`).run(cidOf(req), ...ks.map((k) => v[k]))); };
    app.post(`/api/${path}`, who, (req, res) => { const n = tx(() => put(req)); audit(req, `${table}.create`, req.body.name); live(cidOf(req), { users: 1 }); res.json({ id: n }); });
    app.put(`/api/${path}/:id`, who, (req, res) => { const o = own(req, table, req.params.id, label); tx(() => put(req, o)); audit(req, `${table}.update`, req.body.name); live(cidOf(req), { users: 1 }); ok(res); });
    app.delete(`/api/${path}/:id`, who, (req, res) => { const o = own(req, table, req.params.id, label); tx(() => { usable?.(o); q(`DELETE FROM ${table} WHERE id = ?`).run(o.id); }); audit(req, `${table}.delete`, o.name); live(cidOf(req), { users: 1 }); ok(res); });
  };
  const usedIn = (o, action, field) => { for (const [n, sql] of [['قاعدة', 'SELECT name, conditions c, actions a FROM rules WHERE company_id = ?'], ['رد جاهز', "SELECT name, '[]' c, actions a FROM macros WHERE company_id = ?"]]) for (const r of q(sql).all(o.company_id)) if (J(r.a).some((x) => x.do === action && x.value === o.id) || J(r.c).some((x) => x.field === field && x.value === o.id)) throw bad(`مستخدم في ${n} "${r.name}"، شيله من هناك الأول`); };
  crud('fields', 'fields', admin, (req, old) => {
    const b = req.body, kind = old ? old.kind : oneOf(b.kind, ['text', 'number', 'date', 'select', 'check']), options = kind === 'select' ? list(b.options, 40, 60) : []; if (kind === 'select' && options.length < 2) throw bad('اكتب اختيارين على الأقل');
    return { name: need(b.name, 'اكتب اسم الخانة', 40), kind, target: old ? old.target : oneOf(b.target, ['ticket', 'customer']), options: JSON.stringify(options), required: b.required ? 1 : 0, position: Math.min(999, Math.max(0, Number(b.position) | 0)) };
  }, 'الخانة', (o) => {
    for (const y of q('SELECT id, fields FROM types WHERE company_id = ?').all(o.company_id)) if (J(y.fields).includes(o.id)) q('UPDATE types SET fields = ? WHERE id = ?').run(JSON.stringify(J(y.fields).filter((x) => x !== o.id)), y.id);
    q(`UPDATE ${o.target === 'ticket' ? 'tickets' : 'customers'} SET fields = json_remove(fields, ?) WHERE company_id = ?`).run(`$."${o.target === 'ticket' ? '' : 'f'}${o.id}"`, o.company_id);
  });
  crud('types', 'types', admin, (req) => {
    const b = req.body, f = Array.isArray(b.fields) ? [...new Set(b.fields.map(Number))] : []; for (const x of f) if (own(req, 'fields', x, 'الخانة').target !== 'ticket') throw bad('الخانة دي للعميل');
    let sla = null; if (b.sla) sla = JSON.stringify(Object.fromEntries(['first', 'next', 'resolve'].map((k) => { const n = Number(b.sla[k]); if (!(Number.isInteger(n) && n >= 1 && n <= 43200)) throw bad('مواعيد الرد بالدقايق من 1 لـ 43200'); return [k, n]; })));
    return { name: need(b.name, 'اكتب اسم النوع', 40), color: color(b.color), group_id: b.group_id ? own(req, 'groups', b.group_id, 'الفريق').id : null, fields: JSON.stringify(f), sla };
  }, 'النوع', (o) => {
    usedIn(o, 'type_id', 'type_id'); const c = E.company(o.company_id), has = (l) => l.some((x) => x.type_id === o.id || has(x.items)); if (has(c.cfg.bot.items)) throw bad('مستخدم في بوت الشات، شيله من هناك الأول');
    q('UPDATE tickets SET type_id = NULL WHERE type_id = ?').run(o.id);
  });
  crud('statuses', 'statuses', admin, (req, old) => ({ name: need(req.body.name, 'اكتب اسم الحالة', 30), base: old ? old.base : oneOf(req.body.base, ['open', 'pending', 'solved']), color: color(req.body.color) }), 'الحالة', (o) => q('UPDATE tickets SET status_id = NULL WHERE status_id = ?').run(o.id));

  // ---------- القوايم المحفوظة ----------
  const FILTER = { status: ['new', 'open', 'pending', 'solved'], source: ['whatsapp', 'web', 'email', 'phone', 'manual'], priority: ['low', 'normal', 'high', 'urgent'] };
  function cleanFilters(f) {
    const o = {}; if (!f || typeof f !== 'object') throw bad('اختار شرط واحد على الأقل');
    for (const k in FILTER) if (f[k]?.length) o[k] = [].concat(f[k]).map((x) => oneOf(x, FILTER[k]));
    for (const k of ['type_id', 'group_id', 'status_id']) if (f[k]) o[k] = Number(f[k]) || 0;
    if (f.assignee) o.assignee = f.assignee === 'me' || f.assignee === 'none' ? f.assignee : Number(f.assignee) || 0;
    for (const k of ['tag', 'label']) if (f[k]) o[k] = text(f[k], 40);
    for (const k of ['vip', 'late']) if (f[k]) o[k] = true;
    if (f.older) o.older = Math.min(8760, Math.max(1, Number(f.older) | 0));
    if (!Object.keys(o).length) throw bad('اختار شرط واحد على الأقل'); return o;
  }
  function viewSql(f, u) {
    let sql = 't.merged_into IS NULL'; const args = [];
    for (const k in FILTER) if (f[k]) { sql += ` AND t.${k} IN (${f[k].map(() => '?').join(',')})`; args.push(...f[k]); }
    for (const k of ['type_id', 'group_id', 'status_id']) if (f[k]) { sql += ` AND t.${k} = ?`; args.push(f[k]); }
    if (f.assignee === 'none') sql += ' AND t.assignee_id IS NULL'; else if (f.assignee) { sql += ' AND t.assignee_id = ?'; args.push(f.assignee === 'me' ? u.id : f.assignee); }
    if (f.tag) { sql += ' AND EXISTS (SELECT 1 FROM json_each(t.tags) WHERE value = ?)'; args.push(f.tag); }
    if (f.label) { sql += ' AND EXISTS (SELECT 1 FROM customers x, json_each(x.labels) l WHERE x.id = t.customer_id AND l.value = ?)'; args.push(f.label); }
    if (f.vip) sql += ' AND EXISTS (SELECT 1 FROM customers x WHERE x.id = t.customer_id AND x.vip = 1)';
    if (f.late) { sql += " AND t.status IN ('new','open') AND (t.reply_due < ? OR t.resolve_due < ?)"; args.push(clock(), clock()); }
    if (f.older) { sql += ' AND t.created_at < ?'; args.push(clock() - f.older * 36e5); }
    return { sql, args };
  }
  const viewsOf = (u) => q('SELECT id, name, filters, user_id FROM views WHERE company_id = ? AND (user_id IS NULL OR user_id = ?) ORDER BY user_id IS NOT NULL, id').all(u.company_id, u.id).map((v) => ({ ...v, filters: J(v.filters), shared: v.user_id == null, user_id: undefined }));
  const viewRow = (req) => { const v = own(req, 'views', req.params.id, 'القايمة'); if (v.user_id != null && v.user_id !== req.user.id) throw new HttpError(404, 'القايمة مش موجودة'); if (v.user_id == null && !E.allowed(req.user, 'share_views')) throw new HttpError(403, 'القايمة دي للفريق كله، وبيعدلها المدير'); return v; };
  const shared = (req) => { if (!req.body.shared) return req.user.id; if (!E.allowed(req.user, 'share_views')) throw new HttpError(403, 'مش من صلاحياتك'); return null; };
  app.post('/api/views', staff, (req, res) => { if (viewsOf(req.user).length >= 30) throw bad('وصلت لأقصى عدد'); const n = id(q('INSERT INTO views (company_id, user_id, name, filters) VALUES (?,?,?,?)').run(cidOf(req), shared(req), need(req.body.name, 'اكتب اسم القايمة', 30), JSON.stringify(cleanFilters(req.body.filters)))); live(cidOf(req), { users: 1 }); res.json({ id: n }); });
  app.put('/api/views/:id', staff, (req, res) => { const v = viewRow(req); q('UPDATE views SET name = ?, filters = ?, user_id = ? WHERE id = ?').run(need(req.body.name, 'اكتب اسم القايمة', 30), JSON.stringify(cleanFilters(req.body.filters)), shared(req), v.id); live(cidOf(req), { users: 1 }); ok(res); });
  app.delete('/api/views/:id', staff, (req, res) => { q('DELETE FROM views WHERE id = ?').run(viewRow(req).id); live(cidOf(req), { users: 1 }); ok(res); });

  // ---------- كل موظف على ذوقه ----------
  const CARDS = ['numbers', 'days', 'heat', 'team', 'sources', 'tags', 'types', 'bot', 'quality', 'breaks', 'why', 'ratings', 'missing'];
  app.put('/api/me/prefs', staff, (req, res) => {
    const b = req.body, p = J(req.user.prefs);
    if (b.theme) p.theme = oneOf(b.theme, ['light', 'dark', 'auto']); if (b.density) p.density = oneOf(b.density, ['easy', 'tight']); if (b.size) p.size = oneOf(b.size, ['s', 'm', 'l']); if (b.start) p.start = oneOf(b.start, PAGES);
    for (const k of ['sound', 'desktop']) if (b[k] !== undefined) p[k] = !!b[k]; if (b.hide_cards) p.hide_cards = list(b.hide_cards, 20, 20).filter((x) => CARDS.includes(x));
    if (b.signature !== undefined) p.signature = text(b.signature, 200);
    q('UPDATE users SET prefs = ? WHERE id = ?').run(JSON.stringify(p), req.user.id); res.json(p);
  });
  app.post('/api/me/away', replier, (req, res) => {
    const u = req.user, name = req.body.name ? oneOf(req.body.name, E.company(u.company_id).cfg.breaks) : null;
    tx(() => { q('UPDATE breaks SET stop = ? WHERE user_id = ? AND stop IS NULL').run(clock(), u.id); if (name) q('INSERT INTO breaks (company_id, user_id, name, start) VALUES (?,?,?,?)').run(u.company_id, u.id, name, clock()); q('UPDATE users SET away = ?, available = ? WHERE id = ?').run(name, name ? 0 : 1, u.id); });
    live(u.company_id, { users: 1 }); ok(res);
  });
  app.get('/api/me/stats', replier, (req, res) => {
    const c = E.company(cidOf(req)), sum = (a, z) => q('SELECT COUNT(*) n, SUM(solved_at IS NOT NULL) solved, ROUND(AVG(first_reply_min)) first_reply, SUM(reply_late) late, SUM(reply_late = 0 AND first_reply_at IS NOT NULL) on_time, ROUND(AVG(rating), 1) rating FROM tickets WHERE assignee_id = ? AND merged_into IS NULL AND created_at >= ? AND created_at < ?').get(req.user.id, a, z), now = clock();
    res.json({ now: sum(now - 7 * DAY, now + 1), before: sum(now - 14 * DAY, now - 7 * DAY), goals: c.cfg.goals, reviews: q('SELECT r.score, r.note, r.at, t.number, t.subject FROM reviews r JOIN tickets t ON t.id = r.ticket_id WHERE r.agent_id = ? ORDER BY r.at DESC LIMIT 5').all(req.user.id) });
  });
  app.get('/api/alerts', staff, (req, res) => res.json(q('SELECT a.id, a.kind, a.body, a.read, a.at, t.number, c.name customer FROM alerts a LEFT JOIN tickets t ON t.id = a.ticket_id LEFT JOIN customers c ON c.id = t.customer_id WHERE a.user_id = ? ORDER BY a.id DESC LIMIT 50').all(req.user.id)));
  app.post('/api/alerts/read', staff, (req, res) => { q('UPDATE alerts SET read = 1 WHERE user_id = ? AND (? IS NULL OR id = ?)').run(req.user.id, req.body.id ? Number(req.body.id) : null, req.body.id ? Number(req.body.id) : null); ok(res); });

  // ---------- الملفات ----------
  const raw = express.raw({ type: 'application/octet-stream', limit: '8mb' });
  const upload = (req, extra) => { let name = 'ملف'; try { name = decodeURIComponent(req.get('x-file-name') || name); } catch { /* اسم مكسور */ } if (!Buffer.isBuffer(req.body) || !req.body.length) throw bad('الملف فاضي'); const f = F.save(extra.cid, { name, data: req.body, ...extra }); if (!f) throw bad('النوع ده مش مسموح. ابعت صورة أو فيديو أو صوت أو PDF أو ملف أوفيس'); return f; };
  const room = (cid, n) => { if (demo && (n > 2e6 || q('SELECT COUNT(*) n FROM files WHERE company_id = ?').get(cid).n > 40)) throw bad('نسخة التجربة بتقبل ملفات صغيرة وعددها محدود'); };
  app.post('/api/files', replier, raw, (req, res) => { throttle(`f:${req.user.id}`, 60, 36e5); room(cidOf(req), req.body.length); const f = upload(req, { cid: cidOf(req) }); res.json({ id: f.id, token: f.token, name: f.name, type: f.media.type }); });
  app.get('/f/:token', (req, res, next) => { const f = /^[a-f0-9]{48}$/.test(req.params.token) && q('SELECT name, mime, data FROM files WHERE token = ?').get(req.params.token); if (!f) return next(new HttpError(404, 'الملف مش موجود')); F.serve(res, f); });
  const fileFor = (req, fid) => { const f = own(req, 'files', fid, 'الملف'); return { id: f.id, name: f.name, media: { type: f.mime.startsWith('image/') ? 'image' : f.mime.startsWith('audio/') ? 'audio' : f.mime.startsWith('video/') ? 'video' : 'document', fid: f.id, token: f.token, name: f.name, mime: f.mime } }; };

  // ---------- شغل الفريق على التذكرة ----------
  const time = (v, msg = 'اختار وقت بعد دلوقتي') => { const n = Number(v); if (!(Number.isFinite(n) && n > clock() && n < clock() + 366 * DAY)) throw bad(msg); return Math.round(n); };
  app.post('/api/tickets/:n/tasks', replier, (req, res) => { const t = getTicket(req), b = req.body; if (q('SELECT COUNT(*) n FROM tasks WHERE ticket_id = ?').get(t.id).n >= 30) throw bad('المهام كتير زيادة'); res.json({ id: tx(() => E.task(t, { title: b.title, userId: b.user_id ? Number(b.user_id) : null, due: b.due_at ? time(b.due_at) : null, by: req.user.id })) }); });
  const taskOf = (req) => { const k = own(req, 'tasks', req.params.id, 'المهمة'), s = scope(req.user); if (k.user_id !== req.user.id && !q(`SELECT 1 FROM tickets t WHERE ${s.sql} AND t.id = ?`).get(...s.args, k.ticket_id)) throw new HttpError(404, 'المهمة مش موجودة'); return k; };
  app.post('/api/tasks/:id/done', staff, (req, res) => { const k = taskOf(req); if (req.user.role === 'light' && k.user_id !== req.user.id) throw new HttpError(403, 'مش من صلاحياتك'); q('UPDATE tasks SET done_at = ? WHERE id = ?').run(req.body.on ? clock() : null, k.id); if (req.body.on) E.notify(k.company_id, k.by_user, 'task_done', k.ticket_id, k.title, req.user.id); live(k.company_id, { ticket: k.ticket_id }); ok(res); });
  app.delete('/api/tasks/:id', replier, (req, res) => { const k = taskOf(req); q('DELETE FROM tasks WHERE id = ?').run(k.id); live(k.company_id, { ticket: k.ticket_id }); ok(res); });
  app.post('/api/tickets/:n/snooze', replier, (req, res) => { const t = getTicket(req); if (!['new', 'open', 'pending'].includes(t.status)) throw bad('التذكرة دي خلصت'); tx(() => { if (req.body.until) { E.patch(t, { snooze_until: time(req.body.until), snooze_by: req.user.id }); E.event(t, `snooze:${t.snooze_until}`, req.user.id); } else E.patch(t, { snooze_until: null, snooze_by: null }); }); ok(res); });
  app.post('/api/tickets/:n/schedule', replier, (req, res) => { const t = getTicket(req), at = time(req.body.at); if (!t.channel_id || t.status === 'closed') throw bad('التذكرة دي ما ينفعش يتردّ عليها'); if (t.source === 'whatsapp' && at >= (t.last_in_at || 0) + DAY) throw bad('واتساب بيسمح بالرد 24 ساعة بس من آخر رسالة للعميل، اختار وقت أقرب'); if (q("SELECT COUNT(*) n FROM scheduled WHERE ticket_id = ? AND state = 'waiting'").get(t.id).n >= 5) throw bad('فيه 5 ردود متجدولة بالفعل'); q('INSERT INTO scheduled (company_id, ticket_id, user_id, body, status, send_at, at) VALUES (?,?,?,?,?,?,?)').run(t.company_id, t.id, req.user.id, need(req.body.body, 'اكتب الرد', 4000), req.body.status ? oneOf(req.body.status, ['pending', 'solved']) : null, at, clock()); live(t.company_id, { ticket: t.id }); ok(res); });
  app.delete('/api/scheduled/:id', replier, (req, res) => { const s = own(req, 'scheduled', req.params.id, 'الرد'); getTicket(req, E.ticket(s.ticket_id).number); if (s.state !== 'waiting') throw bad('الرد ده اتبعت أو اتلغى'); q("UPDATE scheduled SET state = 'cancelled' WHERE id = ?").run(s.id); live(s.company_id, { ticket: s.ticket_id }); ok(res); });
  app.get('/api/tickets/:n/track', replier, (req, res) => { const t = getTicket(req); if (!t.track_token) { t.track_token = U.token(16); q('UPDATE tickets SET track_token = ? WHERE id = ?').run(t.track_token, t.id); } res.json({ url: `${publicUrl || `${req.protocol}://${req.get('host')}`}/track/${t.track_token}` }); });

  // الموافقات: الموظف يطلب والمدير يقرر، ومحدش يوافق لنفسه
  app.post('/api/tickets/:n/approvals', replier, (req, res) => {
    const t = getTicket(req), b = req.body, c = E.company(t.company_id), kind = oneOf(b.kind, c.cfg.approvals, 'اختار نوع الموافقة'), reason = need(b.reason, 'اكتب السبب', 500), amount = Countries.money(b.amount, c.country);
    tx(() => { q('INSERT INTO approvals (company_id, ticket_id, kind, amount, reason, by_user, at) VALUES (?,?,?,?,?,?,?)').run(c.id, t.id, kind, amount, reason, req.user.id, clock()); E.event(t, `ask:${kind}`, req.user.id); for (const u of q("SELECT * FROM users WHERE company_id = ? AND active = 1 AND role != 'light'").all(c.id)) if (E.allowed(u, 'approve')) E.notify(c.id, u.id, 'approval', t.id, `${kind}${amount ? ` ${amount}` : ''}`, req.user.id); }); live(c.id, { ticket: t.id }); ok(res);
  });
  app.post('/api/approvals/:id', perm('approve'), (req, res) => {
    const a = own(req, 'approvals', req.params.id, 'الطلب'), t = E.ticket(a.ticket_id); getTicket(req, t.number);
    if (a.state !== 'waiting') throw new HttpError(409, 'حد تاني قرر قبلك'); if (a.by_user === req.user.id) throw bad('ما ينفعش توافق على طلبك انت');
    tx(() => { q('UPDATE approvals SET state = ?, decided_by = ?, answer = ?, decided_at = ? WHERE id = ?').run(req.body.yes ? 'yes' : 'no', req.user.id, text(req.body.answer, 300), clock(), a.id); E.event(t, `${req.body.yes ? 'yes' : 'no'}:${a.kind}`, req.user.id); E.notify(a.company_id, a.by_user, req.body.yes ? 'approved' : 'refused', t.id, a.kind, req.user.id); }); audit(req, req.body.yes ? 'approval.yes' : 'approval.no', `${a.kind} ${a.amount}`); live(a.company_id, { ticket: t.id }); ok(res);
  });

  // عطل عام: تذاكر كتير ومشكلة واحدة، ورد واحد للكل
  app.post('/api/incidents', perm('incidents'), (req, res) => { const n = id(q('INSERT INTO incidents (company_id, title, note, public, by_user, at) VALUES (?,?,?,?,?,?)').run(cidOf(req), need(req.body.title, 'اكتب المشكلة في سطر', 120), text(req.body.note, 500), req.body.public ? 1 : 0, req.user.id, clock())); audit(req, 'incident.create', req.body.title); live(cidOf(req), { users: 1 }); res.json({ id: n }); });
  app.put('/api/incidents/:id', perm('incidents'), (req, res) => { const i = own(req, 'incidents', req.params.id, 'العطل'); q('UPDATE incidents SET title = ?, note = ?, public = ? WHERE id = ?').run(need(req.body.title, 'اكتب المشكلة في سطر', 120), text(req.body.note, 500), req.body.public ? 1 : 0, i.id); live(i.company_id, { users: 1 }); ok(res); });
  app.post('/api/tickets/:n/incident', replier, (req, res) => { const t = getTicket(req), i = req.body.id ? own(req, 'incidents', req.body.id, 'العطل') : null; if (i?.solved_at) throw bad('العطل ده اتحل'); tx(() => { E.patch(t, { incident_id: i?.id ?? null }); E.event(t, `incident:${i?.title || ''}`, req.user.id); }); ok(res); });
  app.post('/api/incidents/:id/reply', perm('incidents'), (req, res) => {
    const i = own(req, 'incidents', req.params.id, 'العطل'), body = need(req.body.body, 'اكتب الرد', 3000); if (i.solved_at) throw bad('العطل ده اتحل'); throttle(`inc:${i.id}`, 10, 36e5);
    const r = tx(() => { let sent = 0; const missed = []; for (const t of q("SELECT * FROM tickets WHERE incident_id = ? AND status IN ('new','open','pending') AND merged_into IS NULL").all(i.id)) { if (!E.canSend(t)) { missed.push(t.number); continue; } E.reply(t, { body, user: req.user }); sent++; if (req.body.solve) { try { E.setStatus(t, 'solved', req.user.id, { quiet: true }); } catch (e) { if (!(e instanceof HttpError)) throw e; missed.push(t.number); } } } if (req.body.solve) q('UPDATE incidents SET solved_at = ? WHERE id = ?').run(clock(), i.id); return { sent, missed }; });
    audit(req, req.body.solve ? 'incident.solve' : 'incident.reply', i.title); live(i.company_id, { users: 1 }); res.json(r);
  });

  app.get('/api/desk', staff, (req, res) => {
    const u = req.user, s = scope(u), now = clock(), see = (f) => `EXISTS (SELECT 1 FROM tickets t WHERE t.id = ${f} AND ${s.sql})`;
    res.json({ now,
      tasks: q('SELECT k.id, k.title, k.due_at, k.done_at, k.user_id, t.number, c.name customer FROM tasks k JOIN tickets t ON t.id = k.ticket_id JOIN customers c ON c.id = t.customer_id WHERE k.user_id = ? AND (k.done_at IS NULL OR k.done_at > ?) ORDER BY k.done_at IS NOT NULL, k.due_at IS NULL, k.due_at LIMIT 100').all(u.id, now - DAY),
      approvals: q(`SELECT a.*, x.number, c.name customer FROM approvals a JOIN tickets x ON x.id = a.ticket_id JOIN customers c ON c.id = x.customer_id WHERE a.company_id = ? AND (a.by_user = ? OR ?) AND ${see('x.id')} ORDER BY a.state != 'waiting', a.id DESC LIMIT 60`).all(u.company_id, u.id, E.allowed(u, 'approve') ? 1 : 0, ...s.args),
      incidents: q("SELECT i.*, (SELECT COUNT(*) FROM tickets t WHERE t.incident_id = i.id AND t.status IN ('new','open','pending')) open, (SELECT COUNT(*) FROM tickets t WHERE t.incident_id = i.id) n FROM incidents i WHERE i.company_id = ? AND (i.solved_at IS NULL OR i.solved_at > ?) ORDER BY i.solved_at IS NOT NULL, i.id DESC LIMIT 40").all(u.company_id, now - 14 * DAY),
      snoozed: q(`${CARD} WHERE ${s.sql} AND t.snooze_until IS NOT NULL ORDER BY t.snooze_until LIMIT 60`).all(...s.args).map(card),
      scheduled: q(`SELECT d.id, d.body, d.send_at, d.user_id, x.number, c.name customer FROM scheduled d JOIN tickets x ON x.id = d.ticket_id JOIN customers c ON c.id = x.customer_id WHERE d.company_id = ? AND d.state = 'waiting' AND ${see('x.id')} ORDER BY d.send_at LIMIT 60`).all(u.company_id, ...s.args) });
  });

  // ---------- مراجعة جودة الردود ----------
  app.get('/api/quality/next', perm('quality'), (req, res) => { const r = q("SELECT number FROM tickets WHERE company_id = ? AND status IN ('solved','closed') AND merged_into IS NULL AND assignee_id IS NOT NULL AND assignee_id != ? AND solved_at > ? AND first_reply_at IS NOT NULL AND id NOT IN (SELECT ticket_id FROM reviews) ORDER BY rating IS NULL, rating > 3, random() LIMIT 1").get(cidOf(req), req.user.id, clock() - 30 * DAY); if (!r) throw new HttpError(404, 'مفيش محادثات محتاجة مراجعة'); res.json(r); });
  app.post('/api/tickets/:n/review', perm('quality'), (req, res) => {
    const t = getTicket(req), card_ = E.company(t.company_id).cfg.scorecard; if (!t.assignee_id) throw bad('التذكرة من غير مسؤول'); if (t.assignee_id === req.user.id) throw bad('ما ينفعش تقيّم نفسك'); const s = req.body.scores;
    if (!Array.isArray(s) || s.length !== card_.length || s.some((x) => !(Number.isInteger(x) && x >= 1 && x <= 5))) throw bad('قيّم كل البنود من 1 لـ 5');
    const score = Math.round((s.reduce((a, x, i) => a + x * card_[i].weight, 0) / card_.reduce((a, x) => a + x.weight, 0)) * 20);
    q('INSERT INTO reviews (ticket_id, company_id, agent_id, by_user, scores, score, note, at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (ticket_id) DO UPDATE SET agent_id = excluded.agent_id, by_user = excluded.by_user, scores = excluded.scores, score = excluded.score, note = excluded.note, at = excluded.at').run(t.id, t.company_id, t.assignee_id, req.user.id, JSON.stringify(card_.map((x, i) => [x.name, s[i]])), score, text(req.body.note, 1000), clock());
    E.notify(t.company_id, t.assignee_id, 'review', t.id, `${score}%`, req.user.id); live(t.company_id, { ticket: t.id }); res.json({ score });
  });

  // ---------- العملاء ----------
  app.post('/api/customers/:id/merge', perm('merge'), (req, res) => { const a = own(req, 'customers', req.params.id, 'العميل'), b = own(req, 'customers', req.body.into, 'العميل'); tx(() => E.mergeCustomers(a, b)); audit(req, 'customer.merge', `${a.name} > ${b.name}`); res.json({ id: b.id }); });
  app.get('/api/export/:what', perm('export'), (req, res) => {
    const cid = cidOf(req), tz = E.company(cid).cfg.hours.tz, what = oneOf(req.params.what, ['tickets', 'customers']), when = (x) => (x ? H.local(x, tz).day : ''), s = scope(req.user), F_ = q('SELECT id, name FROM fields WHERE company_id = ? AND target = ? ORDER BY position, id').all(cid, what === 'tickets' ? 'ticket' : 'customer'); let rows;
    if (what === 'tickets') rows = [['رقم', 'العنوان', 'العميل', 'القناة', 'الحالة', 'الأهمية', 'النوع', 'المسؤول', 'الفريق', 'علامات', 'اتفتحت', 'اتحلت', 'أول رد بالدقايق', 'التقييم', ...F_.map((f) => f.name)], ...q(`SELECT t.*, c.name customer, y.name type, u.name who, g.name grp FROM tickets t JOIN customers c ON c.id = t.customer_id LEFT JOIN types y ON y.id = t.type_id LEFT JOIN users u ON u.id = t.assignee_id LEFT JOIN groups g ON g.id = t.group_id WHERE ${s.sql} AND t.merged_into IS NULL ORDER BY t.id DESC LIMIT 20000`).all(...s.args).map((t) => { const f = J(t.fields); return [t.number, t.subject, t.customer, t.source, t.status, t.priority, t.type, t.who, t.grp, J(t.tags).join(' | '), when(t.created_at), when(t.solved_at), t.first_reply_min == null ? '' : Math.round(t.first_reply_min), t.rating, ...F_.map((x) => f[x.id])]; })];
    else { const see = E.allowed(req.user, 'phones'); rows = [['الاسم', 'الموبايل', 'الإيميل', 'مهم', 'تصنيفات', 'ملاحظة', ...F_.map((f) => f.name)], ...q("SELECT c.*, (SELECT value FROM identities WHERE customer_id = c.id AND kind = 'whatsapp' LIMIT 1) phone, (SELECT value FROM identities WHERE customer_id = c.id AND kind = 'email' LIMIT 1) email FROM customers c WHERE company_id = ? ORDER BY id DESC LIMIT 20000").all(cid).map((c) => { const f = J(c.fields); return [c.name, see ? c.phone : '', see ? c.email : '', c.vip ? 'أيوه' : '', J(c.labels).join(' | '), c.note, ...F_.map((x) => f[`f${x.id}`])]; })]; }
    audit(req, `export.${what}`, String(rows.length - 1)); res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${what}.csv"` }).send(csv(rows));
  });
  app.post('/api/import/customers', perm('export'), (req, res) => { // معاينة الأول، وبعدها التنفيذ
    const c = E.company(cidOf(req)), rows = parseCsv(req.body.csv || ''), head = (rows.shift() || []).map((x) => U.norm(x.trim())), col = (...n) => head.findIndex((h) => n.map(U.norm).includes(h)), at = { name: col('الاسم', 'اسم العميل', 'name'), phone: col('الموبايل', 'الجوال', 'رقم الموبايل', 'phone', 'mobile'), email: col('الإيميل', 'البريد', 'email'), labels: col('تصنيفات', 'labels', 'tags'), note: col('ملاحظة', 'ملاحظات', 'note') };
    if (at.name < 0) throw bad('الملف محتاج عمود اسمه "الاسم"'); if (rows.length > 5000) throw bad('5,000 عميل بالكتير في المرة');
    const out = { new: 0, old: 0, bad: [] }, seen = new Set(), g = (r, k) => (at[k] < 0 ? '' : text(r[at[k]], k === 'note' ? 1000 : 200));
    tx(() => rows.forEach((r, i) => {
      const name = g(r, 'name'), rawP = g(r, 'phone'), rawE = g(r, 'email'), phone = rawP && U.phone(rawP, c.country), mail = rawE && U.email(rawE);
      if (!name || (rawP && !phone) || (rawE && !mail) || (!phone && !mail)) { if (out.bad.length < 20) out.bad.push(i + 2); else out.bad.more = 1; return; }
      const find = (k, v) => v && q('SELECT customer_id i FROM identities WHERE company_id = ? AND kind = ? AND value = ?').get(c.id, k, v)?.i, had = find('whatsapp', phone) || find('email', mail) || seen.has(phone) || (mail && seen.has(mail)); out[had ? 'old' : 'new']++; [phone, mail].filter(Boolean).forEach((x) => seen.add(x));
      if (!req.body.go) return;
      const cust = find('whatsapp', phone) || find('email', mail) || E.customer(c.id, phone ? { kind: 'whatsapp', value: phone, name } : { kind: 'email', value: mail, name });
      for (const [k, v] of [['whatsapp', phone], ['email', mail]]) if (v) q('INSERT OR IGNORE INTO identities (company_id, kind, value, customer_id) VALUES (?,?,?,?)').run(c.id, k, v, cust);
      const o = q('SELECT labels, note FROM customers WHERE id = ?').get(cust), l = g(r, 'labels').split(/[|،,]/).map((x) => text(x, 40)).filter(Boolean); q('UPDATE customers SET labels = ?, note = ? WHERE id = ?').run(JSON.stringify([...new Set([...J(o.labels), ...l])].slice(0, 20)), o.note || g(r, 'note'), cust); E.reindex(cust);
    }));
    if (req.body.go) audit(req, 'import.customers', String(out.new)); res.json(out);
  });

  // ---------- البداية الجاهزة ----------
  app.get('/api/packs', admin, (_req, res) => res.json(packs.list));
  app.post('/api/packs/:key', admin, (req, res) => { if (!packs.has(req.params.key)) throw new HttpError(404, 'غير موجود'); const c = E.company(cidOf(req)); const n = tx(() => { const r = packs.apply(req.params.key, c.id, { q, clock, cfg: c.cfg, country: c.country }); q("UPDATE companies SET settings = json_set(settings, '$.bot', json(?)) WHERE id = ?").run(JSON.stringify(r.bot), c.id); return r.n; }); audit(req, 'pack', req.params.key); live(c.id, { users: 1 }); res.json(n); });

  // ---------- الربط ببرامج تانية ----------
  const HOOKS = ['ticket.created', 'ticket.customer_replied', 'ticket.solved', 'ticket.rated'];
  app.post('/api/hooks', admin, async (req, res, next) => { try {
    if (demo) throw bad('مقفول في نسخة التجربة'); const url = text(req.body.url, 500); let u; try { u = new URL(url); } catch { throw bad('الرابط غير صحيح'); } if (u.protocol !== 'https:') throw bad('الرابط لازم يبدأ بـ https'); await net.publicIp(u.hostname);
    if (q('SELECT COUNT(*) n FROM hooks WHERE company_id = ?').get(cidOf(req)).n >= 10) throw bad('وصلت لأقصى عدد'); const ev = list(req.body.events, 10, 40).map((x) => oneOf(x, HOOKS)); if (!ev.length) throw bad('اختار حدث واحد على الأقل'); const key = `whsec_${U.token(20)}`;
    q('INSERT INTO hooks (company_id, url, events, secret) VALUES (?,?,?,?)').run(cidOf(req), url, JSON.stringify(ev), U.seal(key, secret)); audit(req, 'hook.create', u.hostname); res.json({ key }); } catch (e) { next(e); } });
  app.delete('/api/hooks/:id', admin, (req, res) => { const h = own(req, 'hooks', req.params.id, 'الربط'); q('DELETE FROM hooks WHERE id = ?').run(h.id); audit(req, 'hook.delete'); ok(res); });
  const v1 = (req, _res, next) => { throttle(`api:${req.ip}`, 600, 60e3); const k = /^Bearer (sk_[a-f0-9]{48})$/.exec(req.get('authorization') || '')?.[1], c = k && q('SELECT id FROM companies WHERE api_hash = ?').get(U.sha(k)); if (!c) throw new HttpError(401, 'المفتاح غلط'); req.cid = c.id; next(); };
  const pub = (t) => ({ number: t.number, subject: t.subject, status: t.status, priority: t.priority, source: t.source, type: t.type_id ? q('SELECT name FROM types WHERE id = ?').get(t.type_id)?.name : null, tags: J(t.tags), rating: t.rating, created_at: t.created_at, updated_at: t.updated_at, solved_at: t.solved_at });
  app.get('/api/v1/tickets', v1, (req, res) => res.json(q('SELECT * FROM tickets WHERE company_id = ? AND merged_into IS NULL AND updated_at >= ? ORDER BY updated_at LIMIT 100').all(req.cid, Number(req.query.since) || 0).map(pub)));
  app.get('/api/v1/tickets/:n', v1, (req, res) => { const t = q('SELECT * FROM tickets WHERE company_id = ? AND number = ?').get(req.cid, Number(req.params.n) || 0); if (!t) throw new HttpError(404, 'التذكرة مش موجودة'); res.json(pub(t)); });
  app.post('/api/v1/tickets', v1, (req, res) => { const b = req.body, c = E.company(req.cid), p = b.phone && U.phone(b.phone, c.country), m = U.email(b.email); if (!p && !m) throw bad('رقم أو إيميل العميل مطلوب'); const y = b.type && q('SELECT id FROM types WHERE company_id = ? AND name = ?').get(c.id, text(b.type, 40)); if (b.type && !y) throw bad('النوع مش موجود'); const t = tx(() => E.create(c.id, { customerId: E.customer(c.id, p ? { kind: 'whatsapp', value: p, name: b.name } : { kind: 'email', value: m, name: b.name }), source: 'manual', subject: need(b.subject, 'العنوان مطلوب', 120), body: need(b.body || b.subject, 'اكتب التفاصيل', 4000), priority: oneOf(b.priority || 'normal', FILTER.priority), typeId: y?.id })); res.json(pub(E.ticket(t.id))); });

  // ---------- صفحات العميل ----------
  app.get('/api/track/:t', (req, res) => {
    throttle(`tr:${req.ip}`, 200); const t = /^[a-f0-9]{32}$/.test(req.params.t) && q('SELECT * FROM tickets WHERE track_token = ?').get(req.params.t); if (!t) throw new HttpError(404, 'الرابط غير صحيح'); const k = t.merged_into ? E.ticket(t.merged_into) : t, c = E.company(k.company_id);
    res.json({ number: k.number, subject: k.subject, status: k.status, state: k.status_id ? q('SELECT name FROM statuses WHERE id = ?').get(k.status_id)?.name : null, created_at: k.created_at, updated_at: k.updated_at, solved_at: k.solved_at, resolve_due: ['new', 'open'].includes(k.status) && k.resolve_due > clock() ? k.resolve_due : null, agent: k.assignee_id ? q('SELECT name FROM users WHERE id = ?').get(k.assignee_id).name.split(' ')[0] : null,
      incident: k.incident_id ? q('SELECT title, note, solved_at FROM incidents WHERE id = ? AND public = 1').get(k.incident_id) || null : null, last: q("SELECT body, at FROM messages WHERE ticket_id = ? AND kind = 'out' AND auto = 0 ORDER BY id DESC LIMIT 1").get(k.id) || null, look: look(c) });
  });
  const look = (c) => ({ name: c.cfg.brand.name || c.name, color: c.cfg.brand.color, rail: c.cfg.brand.rail, logo: c.cfg.brand.logo && `/f/${c.cfg.brand.logo}`, cover: c.cfg.brand.cover && `/f/${c.cfg.brand.cover}`, slug: c.slug, country: c.country });
  app.post('/api/help/:slug/search', (req, res) => { // اللي الناس بتدور عليه ومش بتلاقيه
    const c = bySlug(req.params.slug); throttle(`hs:${req.ip}`, 40); const term = U.norm(text(req.body.q, 60)); if (term.length < 3 || /\d{6,}|@/.test(term)) return ok(res);
    if (q('SELECT COUNT(*) n FROM searches WHERE company_id = ?').get(c.id).n < 2000) q('INSERT INTO searches (company_id, term, n, found, at) VALUES (?,?,1,?,?) ON CONFLICT (company_id, term) DO UPDATE SET n = n + 1, found = excluded.found, at = excluded.at').run(c.id, term, req.body.found ? 1 : 0, clock()); ok(res);
  });
  const nodeAt = (items, path) => { let x = null; for (const i of path) { x = (x ? x.items : items)?.[i]; if (!x) return null; } return x; };
  const botPath = (cfg, path) => { if (!cfg.bot.on || !Array.isArray(path) || !path.length || path.length > 3) return null; const labels = path.map((_, i) => nodeAt(cfg.bot.items, path.slice(0, i + 1))?.label), node = nodeAt(cfg.bot.items, path); return node && { node, label: labels.join(' > ') }; };
  function botHit(c, label, key) { const day = H.local(clock(), c.cfg.hours.tz).day; q(`INSERT INTO bot_hits (company_id, day, label, ${key}) VALUES (?,?,?,1) ON CONFLICT (company_id, day, label) DO UPDATE SET ${key} = ${key} + 1`).run(c.id, day, label); }
  // الطلب بيظهر بس لو الزائر عارف رقمه وآخر 4 أرقام من موبايل صاحبه
  function botOrder(c, ip, ref, last4) { throttle(`ord:${ip}`, 10, 36e5); throttle(`ordr:${c.id}:${U.norm(ref)}`, 8, 36e5); const o = q("SELECT o.ref, o.title, o.status, o.at, (SELECT value FROM identities WHERE customer_id = o.customer_id AND kind = 'whatsapp' LIMIT 1) phone FROM orders o WHERE company_id = ? AND ref = ?").get(c.id, text(U.digits(ref), 40)); if (!o || !o.phone || !/^\d{4}$/.test(U.digits(last4)) || o.phone.slice(-4) !== U.digits(last4)) throw new HttpError(404, 'مش لاقيين طلب بالرقمين دول، راجعهم أو كلم موظف'); return { ref: o.ref, title: o.title, status: o.status, at: o.at }; }

  // ---------- تقارير زيادة ----------
  function extra(cid, from, tz) {
    const heat = Array.from({ length: 7 }, () => Array(24).fill(0)); for (const t of q('SELECT created_at a FROM tickets WHERE company_id = ? AND merged_into IS NULL AND created_at >= ?').all(cid, from)) { const l = H.local(t.a, tz), d = new Date(l.asUtc); heat[d.getUTCDay()][d.getUTCHours()]++; }
    const day = H.local(from, tz).day;
    return { heat, types: q('SELECT y.name, y.color, COUNT(*) n, ROUND(AVG((t.solved_at - t.created_at) / 36e5), 1) hours FROM tickets t JOIN types y ON y.id = t.type_id WHERE t.company_id = ? AND t.created_at >= ? AND t.merged_into IS NULL GROUP BY y.id ORDER BY n DESC').all(cid, from),
      bot: q('SELECT label, SUM(shown) shown, SUM(helped) helped FROM bot_hits WHERE company_id = ? AND day >= ? GROUP BY label ORDER BY shown DESC LIMIT 10').all(cid, day),
      quality: q('SELECT u.name, COUNT(*) n, ROUND(AVG(r.score)) score FROM reviews r JOIN users u ON u.id = r.agent_id WHERE r.company_id = ? AND r.at >= ? GROUP BY u.id ORDER BY score DESC').all(cid, from),
      breaks: q('SELECT u.name, b.name kind, COUNT(*) n, ROUND(SUM(COALESCE(b.stop, ?) - b.start) / 6e4) mins FROM breaks b JOIN users u ON u.id = b.user_id WHERE b.company_id = ? AND b.start >= ? GROUP BY u.id, b.name ORDER BY mins DESC').all(clock(), cid, from),
      why: q('SELECT j.value why, COUNT(*) n FROM tickets t, json_each(t.rating_why) j WHERE t.company_id = ? AND t.rated_at >= ? GROUP BY j.value ORDER BY n DESC').all(cid, from),
      missing: q('SELECT term, n FROM searches WHERE company_id = ? AND found = 0 AND at >= ? ORDER BY n DESC LIMIT 8').all(cid, from) };
  }
  return { viewsOf, viewSql, fileFor, upload, raw, room, look, botPath, botHit, botOrder, extra };
}
// إرسال الأحداث للبرامج المربوطة: ممكن توصل مرتين، ومعاها رقم ثابت يمنع التكرار عندهم
function hooks({ q, clock, demo, secret, post = net.post }) {
  const add = (cid, event, t) => { if (demo) return; for (const h of q('SELECT id, events FROM hooks WHERE company_id = ? AND active = 1').all(cid)) if (J(h.events).includes(event)) q('INSERT INTO hook_jobs (hook_id, body, next_try) VALUES (?,?,?)').run(h.id, JSON.stringify({ id: U.token(12), event, at: clock(), ticket: { number: t.number, subject: t.subject, status: t.status, priority: t.priority, source: t.source, rating: t.rating } }), clock()); };
  let busy = false;
  async function flush() {
    if (busy || demo) return; busy = true;
    try { for (const j of q('SELECT j.*, h.url, h.secret FROM hook_jobs j JOIN hooks h ON h.id = j.hook_id WHERE j.next_try <= ? ORDER BY j.id LIMIT 30').all(clock())) {
      let code = 0; try { code = await post(j.url, j.body, { 'X-Signature': `sha256=${U.crypto.createHmac('sha256', U.unseal(j.secret, secret)).update(j.body).digest('hex')}` }); } catch { /* هنعيد */ }
      const fine = code >= 200 && code < 300; q('UPDATE hooks SET last = ?, last_at = ? WHERE id = ?').run(fine ? 'ok' : `${code || 'النت'}`, clock(), j.hook_id);
      if (fine || j.tries >= 5) q('DELETE FROM hook_jobs WHERE id = ?').run(j.id); else q('UPDATE hook_jobs SET tries = tries + 1, next_try = ? WHERE id = ?').run(clock() + 4 ** (j.tries + 1) * 60e3, j.id);
    } } finally { busy = false; }
  }
  return { add, flush };
}
module.exports = { mount, hooks, settings, PAGES, parseCsv, csv, DEFAULTS };
