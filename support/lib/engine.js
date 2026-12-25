const H = require('./hours');
const U = require('./util');
const Countries = require('./countries');
const { bad, HttpError } = U;

const DAY = 864e5, WINDOW = DAY; // واتساب: الرد الحر مسموح خلال 24 ساعة من آخر رسالة للعميل
const DEFAULTS = {
  hours: { tz: 'Asia/Riyadh', always: false, week: { 0: [['09:00', '18:00']], 1: [['09:00', '18:00']], 2: [['09:00', '18:00']], 3: [['09:00', '18:00']], 4: [['09:00', '18:00']], 5: [], 6: [] }, holidays: [] },
  sla: { urgent: { first: 15, next: 15, resolve: 240 }, high: { first: 60, next: 60, resolve: 480 }, normal: { first: 120, next: 120, resolve: 1440 }, low: { first: 480, next: 480, resolve: 2880 } }, // بالدقايق
  reopen_days: 3, close_days: 7, agents_see: 'all', auto_assign: true, rate_text: 'شكراً لتواصلك معنا. قيّم خدمتنا من هنا:', rate_on: true,
  assign_mode: 'load', rate_question: '', rate_why: ['التأخير في الرد', 'المشكلة ما اتحلتش', 'أسلوب التعامل'],
  brand: { name: '', color: '#0b5c7a', rail: '#0a3b50', logo: '', cover: '' }, nav: [], status_names: {},
  chat: { side: 'left', shape: 'round', label: '', title: '', greeting: '', offline: '', phone: 'optional', email: 'hidden', files: true },
  bot: { on: false, greeting: '', items: [] }, banner: { on: false, text: '', tone: 'info' },
  breaks: ['بريك', 'غدا', 'صلاة', 'تدريب'], approvals: ['استرجاع مبلغ', 'كوبون تعويض', 'استبدال استثنائي'],
  scorecard: [{ name: 'فهم المشكلة', weight: 1 }, { name: 'سرعة الرد', weight: 1 }, { name: 'الأسلوب', weight: 1 }, { name: 'الحل كان كامل', weight: 2 }],
  goals: { first_reply: 30, on_time: 90, rating: 4.5 }, perms: {},
};
// كل صلاحية بتتفتح وتتقفل لكل دور، ومسؤول النظام معاه كل حاجة
const PERMS = {
  phones: ['agent', 'manager', 'light'], customers_edit: ['agent', 'manager'], bulk: ['agent', 'manager'], merge: ['agent', 'manager'], macros: ['manager'], rules: ['manager'], reports: ['manager'],
  publish: ['manager'], incidents: ['manager'], approve: ['manager'], quality: ['manager'], export: ['manager'], share_views: ['manager'],
};
const ORDER = ['placed', 'shipped', 'delivered', 'exchange', 'refunded', 'cancelled'];
const LIVE = ['new', 'open', 'pending'];
const EVENTS = ['created', 'customer_replied', 'agent_replied', 'solved', 'waiting', 'rated'];
const FIELDS = ['source', 'priority', 'status', 'group_id', 'assignee_id', 'text', 'tag', 'in_hours', 'type_id', 'vip', 'label', 'rating_low'];
const OPS = ['is', 'not', 'has', 'has_not'];
const ACTIONS = ['status', 'priority', 'group_id', 'assignee_id', 'auto_assign', 'tag', 'untag', 'reply', 'note', 'type_id', 'task', 'notify'];

module.exports = function engine({ q, tx, clock, live = () => {}, publicUrl = '', hook = () => {} }) {
  const id = (r) => Number(r.lastInsertRowid);
  const company = (cid) => { const c = q('SELECT * FROM companies WHERE id = ?').get(cid); const s = JSON.parse(c.settings); c.cfg = { ...DEFAULTS, ...s };
    for (const k of ['brand', 'chat', 'bot', 'banner', 'goals']) c.cfg[k] = { ...DEFAULTS[k], ...s[k] };
    return c; };
  const allowed = (u, perm) => u.role === 'admin' || (company(u.company_id).cfg.perms[u.role] ?? Object.keys(PERMS).filter((k) => PERMS[k].includes(u.role))).includes(perm);
  // جرس التنبيهات: اللي عمل الحاجة ما بيتنبهش بيها
  function notify(cid, userId, kind, ticketId, body = '', by = null) {
    if (!userId || userId === by) return;
    q('INSERT INTO alerts (company_id, user_id, kind, ticket_id, body, at) VALUES (?,?,?,?,?,?)').run(cid, userId, kind, ticketId, U.text(body, 200), clock());
    live(cid, { alert: userId });
  }
  // مواعيد النوع لو ليه مواعيد خاصة، وإلا مواعيد الأهمية
  function sla(c, t) { const own = t.type_id && q('SELECT sla FROM types WHERE id = ? AND company_id = ?').get(t.type_id, t.company_id)?.sla; return own ? JSON.parse(own) : c.cfg.sla[t.priority]; }
  const ticket = (tid) => q('SELECT * FROM tickets WHERE id = ?').get(tid);
  const event = (t, body, userId = null) => q("INSERT INTO messages (company_id, ticket_id, kind, user_id, auto, body, at) VALUES (?,?,'event',?,?,?,?)").run(t.company_id, t.id, userId, userId ? 0 : 1, body, clock());
  function patch(t, set) {
    const keys = Object.keys(set);
    q(`UPDATE tickets SET ${keys.map((k) => `${k} = ?, `).join('')}updated_at = ? WHERE id = ?`).run(...keys.map((k) => set[k]), clock(), t.id);
    Object.assign(t, set);
    live(t.company_id, { ticket: t.id });
  }

  // ---------- العملاء ----------
  function reindex(customerId) {
    const c = q('SELECT * FROM customers WHERE id = ?').get(customerId), ids = q('SELECT value FROM identities WHERE customer_id = ?').all(customerId);
    q('UPDATE customers SET search = ? WHERE id = ?').run(U.norm([c.name, ...ids.map((x) => x.value), ...Object.values(JSON.parse(c.fields))].join(' ')), customerId);
  }
  function customer(cid, { kind, value, name, fields }) {
    const found = kind && q('SELECT customer_id FROM identities WHERE company_id = ? AND kind = ? AND value = ?').get(cid, kind, value);
    if (found) return found.customer_id;
    const cust = id(q('INSERT INTO customers (company_id, name, fields, search, created_at) VALUES (?,?,?,?,?)').run(cid, U.text(name, 80) || value || 'زائر', JSON.stringify(fields || {}), '', clock()));
    if (kind) q('INSERT INTO identities (company_id, kind, value, customer_id) VALUES (?,?,?,?)').run(cid, kind, value, cust);
    reindex(cust);
    return cust;
  }

  // ---------- مواعيد الرد ----------
  const inWait = (t) => ['new', 'open'].includes(t.status);
  function startReplyClock(c, t, from = clock()) { // من أول رسالة مستنية رد، ومش بيتجدد كل ما العميل يكتب
    if (t.waiting_since) return {};
    const s = sla(c, t);
    return { waiting_since: from, reply_due: H.add(from, t.first_reply_at ? s.next : s.first, c.cfg.hours) };
  }
  // المهلة بتقف لما نستنى العميل، وتكمل من مكانها
  const pauseResolve = (c, t) => (t.resolve_due == null ? {} : { resolve_left: t.resolve_due > clock() ? H.between(clock(), t.resolve_due, c.cfg.hours) : 0, resolve_due: null });
  const resumeResolve = (c, t) => (t.resolve_due != null ? {} : { resolve_due: H.add(clock(), t.resolve_left ?? sla(c, t).resolve, c.cfg.hours), resolve_left: null });

  function retime(t, set) { // الأهمية أو النوع اتغير، فالمواعيد بتتحسب من تاني
    const c = company(t.company_id), old = sla(c, t), s = sla(c, { ...t, ...set });
    if (t.waiting_since) set.reply_due = H.add(t.waiting_since, t.first_reply_at ? s.next : s.first, c.cfg.hours);
    // الوقت اللي اتحسب فعلاً بيفضل محسوب، والفرق بين المهلتين هو اللي بيتغير
    if (LIVE.includes(t.status)) {
      const left = t.resolve_due == null ? t.resolve_left ?? 0 : t.resolve_due > clock() ? H.between(clock(), t.resolve_due, c.cfg.hours) : -H.between(t.resolve_due, clock(), c.cfg.hours);
      const now = left + s.resolve - old.resolve;
      if (t.resolve_due == null) set.resolve_left = Math.max(0, now); else set.resolve_due = now > 0 ? H.add(clock(), now, c.cfg.hours) : clock();
    }
    return set;
  }
  function setPriority(t, priority, by) { if (t.priority === priority) return; patch(t, retime(t, { priority })); event(t, `priority:${priority}`, by); }
  function setType(t, typeId, by) {
    if (t.type_id === typeId) return;
    const y = typeId && q('SELECT * FROM types WHERE id = ? AND company_id = ?').get(typeId, t.company_id);
    if (typeId && !y) throw bad('النوع مش موجود');
    patch(t, retime(t, { type_id: typeId })); event(t, `type:${y?.name || ''}`, by);
    if (y?.group_id && !t.group_id) setGroup(t, y.group_id, by);
  }
  // الخانات المطلوبة لنوع التذكرة، ولو من غير نوع يبقى الخانات اللي مش مربوطة بأي نوع
  function fieldsOf(t) {
    const all = q("SELECT * FROM fields WHERE company_id = ? AND target = 'ticket' ORDER BY position, id").all(t.company_id), types = q('SELECT id, fields FROM types WHERE company_id = ?').all(t.company_id), used = new Set(types.flatMap((y) => JSON.parse(y.fields))), mine = JSON.parse(types.find((y) => y.id === t.type_id)?.fields || '[]');
    return all.filter((f) => mine.includes(f.id) || !used.has(f.id));
  }
  function checkFields(cid, target, input, old = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad('البيانات غير صحيحة');
    const out = { ...old };
    for (const [k, raw] of Object.entries(input)) {
      const f = q('SELECT * FROM fields WHERE id = ? AND company_id = ? AND target = ?').get(Number(k) || 0, cid, target); if (!f) throw bad('الخانة مش موجودة');
      let v = f.kind === 'check' ? !!raw : U.text(raw, 500);
      if (v === '' || v === false) { delete out[f.id]; continue; }
      if (f.kind === 'number') { v = Number(U.digits(v)); if (!Number.isFinite(v)) throw bad(`"${f.name}" لازم يكون رقم`); }
      if (f.kind === 'date' && !(/^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)))) throw bad(`"${f.name}" لازم يكون تاريخ`);
      if (f.kind === 'select' && !JSON.parse(f.options).includes(v)) throw bad(`اختار من قايمة "${f.name}"`);
      out[f.id] = v;
    }
    return out;
  }
  function setStatus(t, status, by, { quiet, statusId = null } = {}) {
    if (statusId) { const x = q('SELECT * FROM statuses WHERE id = ? AND company_id = ?').get(statusId, t.company_id); if (!x) throw bad('الحالة مش موجودة'); status = x.base; }
    if (t.status === status) { if ((t.status_id ?? null) !== statusId && !t.merged_into && t.status !== 'closed') { patch(t, { status_id: statusId }); event(t, statusId ? `state:${q('SELECT name FROM statuses WHERE id = ?').get(statusId).name}` : `status:${status}`, by); } return; }
    if (t.merged_into) throw bad('التذكرة دي اتدمجت في تذكرة تانية');
    if (t.status === 'closed') throw bad('التذكرة اتقفلت، افتح تذكرة جديدة');
    if (status === 'solved' && by) { const has = JSON.parse(t.fields), miss = fieldsOf(t).filter((f) => f.required && has[f.id] === undefined); if (miss.length) throw bad(`كمّل قبل الحل: ${miss.map((f) => f.name).join('، ')}`); }
    const c = company(t.company_id), set = { status, status_id: statusId, status_at: clock(), snooze_until: null, snooze_by: null }, was = t.status;
    if (status === 'open' || status === 'new') Object.assign(set, resumeResolve(c, t));
    else Object.assign(set, pauseResolve(c, t), { waiting_since: null, reply_due: null });
    if (status === 'solved') { set.solved_at = clock(); set.rate_token = t.rate_token || U.token(16); }
    if (was === 'solved' && LIVE.includes(status)) { set.solved_at = null; set.reopened = t.reopened + 1; }
    patch(t, set); event(t, statusId ? `state:${q('SELECT name FROM statuses WHERE id = ?').get(statusId).name}` : `status:${status}`, by);
    if (status === 'solved' && !quiet) {
      if (c.cfg.rate_on && !t.rating && publicUrl && canSend(t)) send(t, { body: `${c.cfg.rate_text}\n${publicUrl}/rate/${t.rate_token}`, auto: true });
      fire('solved', t); hook(t.company_id, 'ticket.solved', t);
    }
  }

  // ---------- التوزيع ----------
  function assign(t, userId, by) {
    if (t.assignee_id === userId) return;
    if (userId) {
      const u = q('SELECT * FROM users WHERE id = ? AND company_id = ? AND active = 1').get(userId, t.company_id);
      if (!u || u.role === 'light') throw bad('اختار موظف بيرد على العملاء');
    }
    patch(t, { assignee_id: userId }); event(t, `assignee:${userId ?? ''}`, by);
    if (userId) { q('UPDATE users SET last_assigned = ? WHERE id = ?').run(clock(), userId); notify(t.company_id, userId, 'assigned', t.id, t.subject, by); }
  }
  function setGroup(t, groupId, by) {
    if (t.group_id === groupId) return;
    if (groupId && !q('SELECT 1 FROM groups WHERE id = ? AND company_id = ?').get(groupId, t.company_id)) throw bad('الفريق مش موجود');
    patch(t, { group_id: groupId }); event(t, `group:${groupId ?? ''}`, by);
    if (t.assignee_id && groupId && !q('SELECT 1 FROM members WHERE group_id = ? AND user_id = ?').get(groupId, t.assignee_id)) assign(t, null, by);
  }
  // الأقل شغل بالنسبة لطاقته، واللي عنده المهارة المطلوبة، ولو اتساووا اللي بقاله أكتر من غير تذكرة
  function autoAssign(t) {
    const tags = JSON.parse(t.tags);
    const staff = q(`SELECT u.*, (SELECT COUNT(*) FROM tickets x WHERE x.assignee_id = u.id AND x.status IN ('new','open')) load FROM users u
      WHERE u.company_id = ? AND u.active = 1 AND u.available = 1 AND u.role IN ('agent','manager') AND (? IS NULL OR EXISTS (SELECT 1 FROM members m WHERE m.user_id = u.id AND m.group_id = ?))`).all(t.company_id, t.group_id, t.group_id);
    const skillsUsed = new Set(staff.flatMap((u) => JSON.parse(u.skills))), needs = tags.filter((x) => skillsUsed.has(x));
    const free = staff.filter((u) => u.load < u.capacity && needs.every((n) => JSON.parse(u.skills).includes(n)));
    const turn = company(t.company_id).cfg.assign_mode === 'turn'; // بالدور: اللي بقاله أكتر من غير تذكرة
    free.sort((a, b) => (turn ? a.last_assigned - b.last_assigned || a.id - b.id : 0) || a.load / a.capacity - b.load / b.capacity || a.last_assigned - b.last_assigned || a.id - b.id);
    if (free[0]) assign(t, free[0].id, null);
    return !!free[0];
  }

  // ---------- الرسايل ----------
  const windowOpen = (t) => t.source !== 'whatsapp' || (t.last_in_at && clock() < t.last_in_at + WINDOW);
  const canSend = (t) => !!t.channel_id && windowOpen(t) && !!q('SELECT 1 FROM channels WHERE id = ? AND active = 1').get(t.channel_id);
  function send(t, { body, userId = null, auto = false, template = null, media = null }) {
    const m = id(q("INSERT INTO messages (company_id, ticket_id, kind, user_id, auto, body, template, media, delivery, next_try, at) VALUES (?,?,'out',?,?,?,?,?,?,?,?)")
      .run(t.company_id, t.id, userId, auto ? 1 : 0, body, template && JSON.stringify(template), media && JSON.stringify(media), ['whatsapp', 'email'].includes(t.source) ? 'queued' : t.source === 'web' ? 'sent' : null, clock(), clock()));
    live(t.company_id, { ticket: t.id });
    return m;
  }
  function reply(t, { body, user, template, status, statusId, media }) {
    if (t.merged_into) throw bad('التذكرة دي اتدمجت في تذكرة تانية');
    if (t.status === 'closed') throw bad('التذكرة اتقفلت، افتح تذكرة جديدة');
    if (!t.channel_id) throw bad('التذكرة دي مش مربوطة بقناة ترد عليها، سجّل اللي حصل كملاحظة');
    if (!q('SELECT 1 FROM channels WHERE id = ? AND active = 1').get(t.channel_id)) throw bad('القناة دي موقوفة');
    if (t.source !== 'whatsapp' && template) throw bad('القوالب لواتساب بس');
    if (!template && !windowOpen(t)) throw new HttpError(409, 'عدّى 24 ساعة على آخر رسالة من العميل، واتساب بيسمح بقالب معتمد بس');
    const c = company(t.company_id), m = send(t, { body, userId: user.id, template, media });
    const set = { waiting_since: null, reply_due: null };
    if (!t.first_reply_at) { set.first_reply_at = clock(); set.first_reply_min = H.between(t.created_at, clock(), c.cfg.hours); }
    if (t.reply_due && clock() > t.reply_due) set.reply_late = 1;
    patch(t, set);
    if (!t.assignee_id && user.role !== 'light') assign(t, user.id, user.id);
    if (statusId) setStatus(t, null, user.id, { statusId }); else if (status) setStatus(t, status, user.id); else if (t.status === 'new' || t.status === 'solved') setStatus(t, 'open', user.id);
    fire('agent_replied', t, body);
    return m;
  }
  function note(t, body, userId = null) {
    const m = id(q("INSERT INTO messages (company_id, ticket_id, kind, user_id, auto, body, at) VALUES (?,?,'note',?,?,?,?)").run(t.company_id, t.id, userId, userId ? 0 : 1, body, clock()));
    patch(t, {});
    // @الاسم في الملاحظة بينبه صاحبه
    if (body.includes('@')) { const people = q('SELECT id, name FROM users WHERE company_id = ? AND active = 1').all(t.company_id), first = (n) => n.split(' ')[0];
      for (const u of people) if (body.includes(`@${u.name}`) || (body.includes(`@${first(u.name)}`) && people.filter((x) => first(x.name) === first(u.name)).length === 1)) notify(t.company_id, u.id, 'mention', t.id, body, userId); }
    return m;
  }
  function task(t, { title, userId = null, due = null, by = null }) {
    if (userId && !q('SELECT 1 FROM users WHERE id = ? AND company_id = ? AND active = 1').get(userId, t.company_id)) throw bad('الموظف مش موجود');
    const k = id(q('INSERT INTO tasks (company_id, ticket_id, title, user_id, due_at, by_user, at) VALUES (?,?,?,?,?,?,?)').run(t.company_id, t.id, U.need(title, 'اكتب المهمة', 200), userId, due, by, clock()));
    notify(t.company_id, userId, 'task', t.id, title, by); live(t.company_id, { ticket: t.id }); return k;
  }
  function create(cid, { customerId, source, channelId = null, subject, body, priority = 'normal', groupId = null, assigneeId = null, tags = [], by = null, externalId = null, media = null, typeId = null, fields = {}, replyTo = null, at = clock() }) {
    const c = company(cid), number = c.next_number, now = clock();
    q('UPDATE companies SET next_number = next_number + 1 WHERE id = ?').run(cid);
    const t = ticket(id(q('INSERT INTO tickets (company_id, number, subject, customer_id, source, channel_id, priority, tags, last_in_at, status_at, created_at, updated_at, fields, reply_to) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(cid, number, U.text(subject || U.text(body, 400).replace(/^(السلام عليكم( ورحمة الله( وبركاته)?)?|مرحبا|أهلا[ًا]?|اهلا|هاي|هلا)[،,.!\s]+/, ''), 120) || 'محادثة جديدة', customerId, source, channelId, priority, JSON.stringify(tags), at, now, now, now, JSON.stringify(fields), replyTo)));
    q("INSERT INTO messages (company_id, ticket_id, kind, user_id, body, media, external_id, at) VALUES (?,?,'in',?,?,?,?,?)").run(cid, t.id, by, body, media && JSON.stringify(media), externalId, at);
    patch(t, { ...(channelId ? startReplyClock(c, t, now) : {}), ...resumeResolve(c, t) }); // المكالمة ما ليهاش رد مكتوب، ليها ميعاد حل بس
    if (groupId) setGroup(t, groupId, by);
    if (typeId) setType(t, typeId, by);
    if (assigneeId) assign(t, assigneeId, by);
    fire('created', t, body); hook(cid, 'ticket.created', t);
    if (!t.assignee_id && c.cfg.auto_assign && LIVE.includes(t.status)) autoAssign(t);
    return t;
  }
  // رسالة من العميل: تكمل تذكرته المفتوحة على نفس القناة، أو ترجّع المحلولة قريب، أو تفتح جديدة
  function incoming(cid, { customerId, source, channelId, body, externalId = null, media = null, subject, threadId, fresh, typeId, groupId, fields, replyTo = null, at = clock() }) {
    return tx(() => {
      if (q('SELECT blocked FROM customers WHERE id = ?').get(customerId)?.blocked) return null;
      if (externalId && q('SELECT 1 FROM messages WHERE company_id = ? AND external_id = ?').get(cid, externalId)) return null;
      const c = company(cid);
      // الإيميل: كل موضوع تذكرة، والرد على موضوع قديم يكمل تذكرته
      const t = (threadId || !fresh) && q(`SELECT * FROM tickets WHERE company_id = ? AND customer_id = ? AND source = ? AND channel_id = ? AND merged_into IS NULL ${threadId ? `AND id = ${Number(threadId)}` : ''}
        AND (status IN ('new','open','pending') OR (status = 'solved' AND solved_at > ?)) ORDER BY id DESC LIMIT 1`).get(cid, customerId, source, channelId, clock() - c.cfg.reopen_days * DAY);
      if (!t) return create(cid, { customerId, source, channelId, subject, body, externalId, media, typeId, groupId, fields, replyTo, at });
      q("INSERT INTO messages (company_id, ticket_id, kind, body, media, external_id, at) VALUES (?,?,'in',?,?,?,?)").run(cid, t.id, body, media && JSON.stringify(media), externalId, at);
      if (!inWait(t)) setStatus(t, 'open', null);
      if (t.snooze_until) wake(t);
      for (const s of q("SELECT * FROM scheduled WHERE ticket_id = ? AND state = 'waiting'").all(t.id)) { q("UPDATE scheduled SET state = 'cancelled' WHERE id = ?").run(s.id); notify(cid, s.user_id, 'unscheduled', t.id, s.body); } // العميل كتب حاجة جديدة، فالرد المتجدول ممكن يبقى غلط
      patch(t, { last_in_at: Math.max(at, t.last_in_at || 0), ...startReplyClock(c, t), ...(replyTo ? { reply_to: replyTo } : {}) });
      if (t.assignee_id && !q('SELECT 1 FROM users WHERE id = ? AND active = 1').get(t.assignee_id)) assign(t, null, null);
      if (t.assignee_id) notify(cid, t.assignee_id, 'reply', t.id, body);
      fire('customer_replied', t, body); hook(cid, 'ticket.customer_replied', t);
      if (!t.assignee_id && c.cfg.auto_assign && inWait(t)) autoAssign(t);
      return t;
    });
  }
  function wake(t) { const who = t.snooze_by; patch(t, { snooze_until: null, snooze_by: null }); event(t, 'awake'); notify(t.company_id, who, 'awake', t.id, t.subject); }
  function mergeCustomers(from, into) { // نفس الشخص كلمنا من واتساب ومن الموقع
    if (from.id === into.id) throw bad('اختار عميل تاني');
    for (const table of ['tickets', 'orders', 'identities', 'web_visitors']) q(`UPDATE ${table} SET customer_id = ? WHERE customer_id = ?`).run(into.id, from.id);
    q('UPDATE customers SET fields = ?, labels = ?, note = ?, vip = ?, created_at = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(from.fields), ...JSON.parse(into.fields) }), JSON.stringify([...new Set([...JSON.parse(into.labels), ...JSON.parse(from.labels)])]), [into.note, from.note].filter(Boolean).join('\n').slice(0, 1000), into.vip || from.vip, Math.min(into.created_at, from.created_at), into.id);
    q('DELETE FROM customers WHERE id = ?').run(from.id); reindex(into.id);
  }
  function merge(from, into, by) {
    if (from.id === into.id) throw bad('اختار تذكرة تانية');
    if (from.customer_id !== into.customer_id) throw bad('التذكرتين لازم يكونوا لنفس العميل');
    if (from.source !== into.source || from.channel_id !== into.channel_id) throw bad('التذكرتين لازم يكونوا على نفس القناة');
    if (from.merged_into || into.merged_into || from.status === 'closed' || into.status === 'closed') throw bad('واحدة من التذكرتين مقفولة');
    const c = company(into.company_id);
    q("UPDATE messages SET ticket_id = ? WHERE ticket_id = ? AND kind != 'event'").run(into.id, from.id);
    q('UPDATE tasks SET ticket_id = ? WHERE ticket_id = ?').run(into.id, from.id); q('UPDATE approvals SET ticket_id = ? WHERE ticket_id = ?').run(into.id, from.id); q('UPDATE files SET ticket_id = ? WHERE ticket_id = ?').run(into.id, from.id); q('UPDATE scheduled SET ticket_id = ? WHERE ticket_id = ?').run(into.id, from.id);
    patch(into, { fields: JSON.stringify({ ...JSON.parse(from.fields), ...JSON.parse(into.fields) }) });
    const tags = [...new Set([...JSON.parse(into.tags), ...JSON.parse(from.tags)])];
    const waiting = from.waiting_since || into.waiting_since;
    if (waiting && !inWait(into)) setStatus(into, 'open', by);
    patch(into, { tags: JSON.stringify(tags), last_in_at: Math.max(from.last_in_at || 0, into.last_in_at || 0) || null });
    if (waiting) {
      const start = Math.min(from.waiting_since || Infinity, into.waiting_since || Infinity), s = sla(c, into);
      patch(into, { waiting_since: start, reply_due: H.add(start, into.first_reply_at ? s.next : s.first, c.cfg.hours) });
    }
    setStatus(from, 'closed', by, { quiet: true });
    patch(from, { merged_into: into.id }); event(into, `merged:${from.number}`, by);
  }

  // ---------- الأتمتة ----------
  function matches(rule, t, body) {
    return JSON.parse(rule.conditions).every(({ field, op, value }) => {
      let hit;
      if (field === 'text') hit = [].concat(value).some((v) => U.norm(`${t.subject} ${body || ''}`).includes(U.norm(v)));
      else if (field === 'tag') hit = JSON.parse(t.tags).some((x) => [].concat(value).includes(x));
      else if (field === 'in_hours') hit = H.isOpen(clock(), company(t.company_id).cfg.hours) === (value === true);
      else if (field === 'vip') hit = !!q('SELECT vip FROM customers WHERE id = ?').get(t.customer_id).vip === (value === true);
      else if (field === 'label') hit = JSON.parse(q('SELECT labels FROM customers WHERE id = ?').get(t.customer_id).labels).some((x) => [].concat(value).includes(x));
      else if (field === 'rating_low') hit = (t.rating != null && t.rating <= 3) === (value === true);
      else hit = [].concat(value).some((v) => (v ?? null) === (t[field] ?? null));
      return op === 'is' || op === 'has' ? hit : !hit;
    });
  }
  function act(t, { do: name, value }, by = null) {
    const tags = JSON.parse(t.tags);
    if (name === 'status') setStatus(t, value, by, { quiet: true });
    else if (name === 'priority') setPriority(t, value, by);
    else if (name === 'group_id') setGroup(t, value, by);
    else if (name === 'assignee_id') assign(t, value, by);
    else if (name === 'auto_assign') { if (!t.assignee_id) autoAssign(t); }
    else if (name === 'tag') { if (!tags.includes(value)) patch(t, { tags: JSON.stringify([...tags, value]) }); }
    else if (name === 'untag') patch(t, { tags: JSON.stringify(tags.filter((x) => x !== value)) });
    else if (name === 'note') note(t, value, by);
    else if (name === 'type_id') setType(t, value, by);
    else if (name === 'task') task(t, { title: value, userId: t.assignee_id, by });
    else if (name === 'notify') notify(t.company_id, value, 'rule', t.id, t.subject);
    else if (name === 'reply') {
      // رد آلي واحد في الساعة للتذكرة، عشان ما نتبادلش رسايل مع رد آلي عند العميل
      const recent = q("SELECT 1 FROM messages WHERE ticket_id = ? AND kind = 'out' AND auto = 1 AND at > ?").get(t.id, clock() - 36e5);
      if (!recent && canSend(t)) send(t, { body: value, auto: true });
    }
  }
  let depth = 0; // إجراءات القاعدة ما بتشغلش قواعد تانية
  function fire(name, t, body) {
    if (depth) return;
    depth++;
    try {
      for (const r of q('SELECT * FROM rules WHERE company_id = ? AND event = ? AND active = 1 ORDER BY position, id').all(t.company_id, name)) if (matches(r, t, body)) run(r, t);
    } finally { depth--; }
  }
  function run(r, t) {
    for (const a of JSON.parse(r.actions)) {
      try { act(t, a); } catch (e) { if (!(e instanceof HttpError)) throw e; event(t, `rule_failed:${r.name}: ${e.message}`); } // قاعدة قديمة بتشاور على موظف اتمسح ما توقفش رسالة العميل
    }
    event(t, `rule:${r.name}`);
  }
  function checkActions(cid, list) {
    if (!Array.isArray(list) || list.length > 10) throw bad('الإجراءات غير صحيحة');
    return list.map(({ do: name, value }) => {
      U.oneOf(name, ACTIONS, 'إجراء غير معروف');
      if (name === 'auto_assign') return { do: name };
      if (name === 'status') U.oneOf(value, ['open', 'pending', 'solved']);
      else if (name === 'priority') U.oneOf(value, Object.keys(DEFAULTS.sla));
      else if (name === 'group_id') { if (!q('SELECT 1 FROM groups WHERE id = ? AND company_id = ?').get(Number(value) || 0, cid)) throw bad('الفريق مش موجود'); value = Number(value); }
      else if (name === 'assignee_id') { if (!q("SELECT 1 FROM users WHERE id = ? AND company_id = ? AND active = 1 AND role != 'light'").get(Number(value) || 0, cid)) throw bad('الموظف مش موجود'); value = Number(value); }
      else if (name === 'type_id') { if (!q('SELECT 1 FROM types WHERE id = ? AND company_id = ?').get(Number(value) || 0, cid)) throw bad('النوع مش موجود'); value = Number(value); }
      else if (name === 'notify') { if (!q('SELECT 1 FROM users WHERE id = ? AND company_id = ? AND active = 1').get(Number(value) || 0, cid)) throw bad('الموظف مش موجود'); value = Number(value); }
      else value = U.need(value, 'اكتب النص', name === 'reply' || name === 'note' ? 3000 : name === 'task' ? 200 : 40);
      return { do: name, value };
    });
  }
  function checkRule(cid, b) {
    const ev = U.oneOf(b.event, EVENTS, 'اختار القاعدة تشتغل إمتى');
    if (!Array.isArray(b.conditions) || b.conditions.length > 10) throw bad('الشروط غير صحيحة');
    const conditions = b.conditions.map(({ field, op, value }) => { U.oneOf(field, FIELDS, 'شرط غير معروف'); U.oneOf(op, OPS); if (JSON.stringify(value ?? null).length > 1000) throw bad('الشرط طويل زيادة'); return { field, op, value: value ?? null }; });
    const actions = checkActions(cid, b.actions);
    if (!actions.length) throw bad('اختار إجراء واحد على الأقل');
    const after = ev === 'waiting' ? Math.round(Number(b.after_min)) : null;
    if (ev === 'waiting' && !(after >= 5 && after <= 43200)) throw bad('المدة من 5 دقايق لشهر');
    return { name: U.need(b.name, 'اكتب اسم القاعدة', 80), event: ev, after, conditions: JSON.stringify(conditions), actions: JSON.stringify(actions) };
  }

  // ---------- كل نص دقيقة ----------
  function tick() {
    tx(() => {
      const now = clock();
      for (const t of q("SELECT * FROM tickets WHERE status IN ('new','open') AND ((reply_late = 0 AND reply_due < ?) OR (resolve_late = 0 AND resolve_due < ?))").all(now, now)) {
        const set = {};
        if (!t.reply_late && t.reply_due && t.reply_due < now) { set.reply_late = 1; event(t, 'late:reply'); notify(t.company_id, t.assignee_id, 'late', t.id, t.subject); }
        if (!t.resolve_late && t.resolve_due && t.resolve_due < now) { set.resolve_late = 1; event(t, 'late:resolve'); }
        patch(t, set);
      }
      for (const t of q('SELECT * FROM tickets WHERE snooze_until <= ?').all(now)) wake(t);
      for (const k of q('SELECT * FROM tasks WHERE done_at IS NULL AND warned = 0 AND due_at <= ?').all(now)) { q('UPDATE tasks SET warned = 1 WHERE id = ?').run(k.id); notify(k.company_id, k.user_id, 'task_due', k.ticket_id, k.title); }
      for (const s of q("SELECT * FROM scheduled WHERE state = 'waiting' AND send_at <= ?").all(now)) {
        const u = q('SELECT * FROM users WHERE id = ? AND active = 1').get(s.user_id);
        try { if (!u) throw bad('الموظف مش موجود'); reply(ticket(s.ticket_id), { body: s.body, user: u, status: s.status }); q("UPDATE scheduled SET state = 'sent' WHERE id = ?").run(s.id); }
        catch (x) { if (!(x instanceof HttpError)) throw x; q("UPDATE scheduled SET state = 'failed' WHERE id = ?").run(s.id); notify(s.company_id, s.user_id, 'schedule_failed', s.ticket_id, x.message); }
      }
      // "فضلت على حالها كذا": مرة واحدة لكل قاعدة في كل حالة
      depth++;
      try {
        for (const r of q("SELECT * FROM rules WHERE event = 'waiting' AND active = 1 ORDER BY position, id").all()) {
          for (const t of q(`SELECT * FROM tickets t WHERE company_id = ? AND status IN ('new','open','pending') AND status_at <= ? AND NOT EXISTS (SELECT 1 FROM rule_runs x WHERE x.rule_id = ? AND x.ticket_id = t.id AND x.status_at = t.status_at)`).all(r.company_id, now - r.after_min * H.MIN, r.id)) {
            if (!matches(r, t)) continue;
            q('INSERT INTO rule_runs (rule_id, ticket_id, status_at) VALUES (?,?,?)').run(r.id, t.id, t.status_at);
            run(r, t);
          }
        }
      } finally { depth--; }
      for (const c of q('SELECT id FROM companies').all()) {
        const days = company(c.id).cfg.close_days;
        for (const t of q("SELECT * FROM tickets WHERE company_id = ? AND status = 'solved' AND solved_at < ?").all(c.id, now - days * DAY)) setStatus(t, 'closed', null);
        // حد بقى فاضي: ناخد من اللي مستني
        if (company(c.id).cfg.auto_assign) for (const t of q("SELECT * FROM tickets WHERE company_id = ? AND status IN ('new','open') AND assignee_id IS NULL ORDER BY reply_due IS NULL, reply_due LIMIT 50").all(c.id)) autoAssign(t);
      }
    });
  }

  // اقتراح رد من مقالات الشركة: بحث بالكلمات، من غير ذكاء اصطناعي
  function suggest(t) {
    const last = q("SELECT body FROM messages WHERE ticket_id = ? AND kind = 'in' ORDER BY id DESC LIMIT 4").all(t.id).map((m) => m.body).join(' ');
    const ask = U.words(`${t.subject} ${last}`);
    if (!ask.length) return [];
    return q("SELECT id, title, body, reply, status FROM articles WHERE company_id = ? AND status != 'draft'").all(t.company_id).map((a) => {
      const title = U.words(a.title), all = new Set(U.words(`${a.title} ${a.body} ${a.reply}`));
      return { id: a.id, title: a.title, reply: a.reply, status: a.status, score: ask.reduce((n, w) => n + (title.includes(w) ? 3 : all.has(w) ? 1 : 0), 0) };
    }).filter((a) => a.score >= 3).sort((a, b) => b.score - a.score).slice(0, 3);
  }
  // طلبات المتجر بتوصل من نظام الشركة، والربط بالرقم الدولي
  function order(cid, b) {
    const p = U.phone(b.phone, company(cid).country);
    if (!p) throw bad('رقم العميل غير صحيح');
    const cust = customer(cid, { kind: 'whatsapp', value: p, name: b.name }), img = U.text(b.image, 500);
    if (img && !/^https:\/\/|^\/demo\/[\w-]+\.jpg$/.test(img)) throw bad('رابط الصورة لازم يبدأ بـ https');
    q('INSERT INTO orders (company_id, customer_id, ref, title, amount, status, image, at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (company_id, ref) DO UPDATE SET customer_id = excluded.customer_id, title = excluded.title, amount = excluded.amount, status = excluded.status, image = excluded.image, at = excluded.at')
      .run(cid, cust, U.need(b.ref, 'رقم الطلب مطلوب', 40), U.need(b.title, 'اسم المنتج مطلوب', 120), Countries.money(b.amount, company(cid).country), U.oneOf(b.status || 'placed', ORDER, 'حالة الطلب غير صحيحة'), img, Number(b.at) || clock());
    live(cid, { customer: cust });
  }
  function exchange(t, o, by) {
    if (o.status === 'exchange') throw bad('الاستبدال بدأ قبل كده');
    if (o.status !== 'delivered') throw bad('الاستبدال للطلبات اللي وصلت بس');
    q("UPDATE orders SET status = 'exchange' WHERE id = ?").run(o.id);
    note(t, `بدأ استبدال الطلب ${o.ref}: ${o.title}`, by); act(t, { do: 'tag', value: 'استبدال' }, by);
  }
  return { allowed, notify, setType, fieldsOf, checkFields, task, wake, mergeCustomers, fire, send, order, exchange, company, ticket, customer, reindex, incoming, create, reply, note, merge, setStatus, setPriority, setGroup, assign, autoAssign, act, checkActions, checkRule, tick, suggest, canSend, windowOpen, patch, event };
};
module.exports.DEFAULTS = DEFAULTS; module.exports.PERMS = PERMS;
