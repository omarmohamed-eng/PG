const H = require('./hours');
const U = require('./util');
const { bad, HttpError } = U;

const DAY = 864e5, WINDOW = DAY; // واتساب: الرد الحر مسموح خلال 24 ساعة من آخر رسالة للعميل
const DEFAULTS = {
  hours: { tz: 'Asia/Riyadh', always: false, week: { 0: [['09:00', '18:00']], 1: [['09:00', '18:00']], 2: [['09:00', '18:00']], 3: [['09:00', '18:00']], 4: [['09:00', '18:00']], 5: [], 6: [] }, holidays: [] },
  sla: { urgent: { first: 15, next: 15, resolve: 240 }, high: { first: 60, next: 60, resolve: 480 }, normal: { first: 120, next: 120, resolve: 1440 }, low: { first: 480, next: 480, resolve: 2880 } }, // بالدقايق
  reopen_days: 3, close_days: 7, agents_see: 'all', auto_assign: true, rate_text: 'شكراً لتواصلك معنا. قيّم خدمتنا من هنا:', rate_on: true,
};
const ORDER = ['placed', 'shipped', 'delivered', 'exchange', 'refunded', 'cancelled'];
const LIVE = ['new', 'open', 'pending'];
const EVENTS = ['created', 'customer_replied', 'agent_replied', 'solved', 'waiting'];
const FIELDS = ['source', 'priority', 'status', 'group_id', 'assignee_id', 'text', 'tag', 'in_hours'];
const OPS = ['is', 'not', 'has', 'has_not'];
const ACTIONS = ['status', 'priority', 'group_id', 'assignee_id', 'auto_assign', 'tag', 'untag', 'reply', 'note'];

module.exports = function engine({ q, tx, clock, live = () => {}, publicUrl = '' }) {
  const id = (r) => Number(r.lastInsertRowid);
  const company = (cid) => { const c = q('SELECT * FROM companies WHERE id = ?').get(cid); c.cfg = { ...DEFAULTS, ...JSON.parse(c.settings) }; return c; };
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
    const s = c.cfg.sla[t.priority];
    return { waiting_since: from, reply_due: H.add(from, t.first_reply_at ? s.next : s.first, c.cfg.hours) };
  }
  // المهلة بتقف لما نستنى العميل، وتكمل من مكانها
  const pauseResolve = (c, t) => (t.resolve_due == null ? {} : { resolve_left: t.resolve_due > clock() ? H.between(clock(), t.resolve_due, c.cfg.hours) : 0, resolve_due: null });
  const resumeResolve = (c, t) => (t.resolve_due != null ? {} : { resolve_due: H.add(clock(), t.resolve_left ?? c.cfg.sla[t.priority].resolve, c.cfg.hours), resolve_left: null });

  function setPriority(t, priority, by) {
    if (t.priority === priority) return;
    const c = company(t.company_id), s = c.cfg.sla[priority], set = { priority };
    if (t.waiting_since) set.reply_due = H.add(t.waiting_since, t.first_reply_at ? s.next : s.first, c.cfg.hours);
    // الوقت اللي اتحسب فعلاً بيفضل محسوب، والفرق بين المهلتين هو اللي بيتغير
    if (LIVE.includes(t.status)) {
      const left = t.resolve_due == null ? t.resolve_left ?? 0 : t.resolve_due > clock() ? H.between(clock(), t.resolve_due, c.cfg.hours) : -H.between(t.resolve_due, clock(), c.cfg.hours);
      const now = left + s.resolve - c.cfg.sla[t.priority].resolve;
      if (t.resolve_due == null) set.resolve_left = Math.max(0, now); else set.resolve_due = now > 0 ? H.add(clock(), now, c.cfg.hours) : clock();
    }
    patch(t, set); event(t, `priority:${priority}`, by);
  }
  function setStatus(t, status, by, { quiet } = {}) {
    if (t.status === status) return;
    if (t.merged_into) throw bad('التذكرة دي اتدمجت في تذكرة تانية');
    if (t.status === 'closed') throw bad('التذكرة اتقفلت، افتح تذكرة جديدة');
    const c = company(t.company_id), set = { status, status_at: clock() }, was = t.status;
    if (status === 'open' || status === 'new') Object.assign(set, resumeResolve(c, t));
    else Object.assign(set, pauseResolve(c, t), { waiting_since: null, reply_due: null });
    if (status === 'solved') { set.solved_at = clock(); set.rate_token = t.rate_token || U.token(16); }
    if (was === 'solved' && LIVE.includes(status)) { set.solved_at = null; set.reopened = t.reopened + 1; }
    patch(t, set); event(t, `status:${status}`, by);
    if (status === 'solved' && !quiet) {
      if (c.cfg.rate_on && !t.rating && publicUrl && canSend(t)) send(t, { body: `${c.cfg.rate_text}\n${publicUrl}/rate/${t.rate_token}`, auto: true });
      fire('solved', t);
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
    if (userId) q('UPDATE users SET last_assigned = ? WHERE id = ?').run(clock(), userId);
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
    free.sort((a, b) => a.load / a.capacity - b.load / b.capacity || a.last_assigned - b.last_assigned || a.id - b.id);
    if (free[0]) assign(t, free[0].id, null);
    return !!free[0];
  }

  // ---------- الرسايل ----------
  const windowOpen = (t) => t.source !== 'whatsapp' || (t.last_in_at && clock() < t.last_in_at + WINDOW);
  const canSend = (t) => !!t.channel_id && windowOpen(t) && !!q('SELECT 1 FROM channels WHERE id = ? AND active = 1').get(t.channel_id);
  function send(t, { body, userId = null, auto = false, template = null }) {
    const m = id(q("INSERT INTO messages (company_id, ticket_id, kind, user_id, auto, body, template, delivery, next_try, at) VALUES (?,?,'out',?,?,?,?,?,?,?)")
      .run(t.company_id, t.id, userId, auto ? 1 : 0, body, template && JSON.stringify(template), t.source === 'whatsapp' ? 'queued' : t.source === 'web' ? 'sent' : null, clock(), clock()));
    live(t.company_id, { ticket: t.id });
    return m;
  }
  function reply(t, { body, user, template, status }) {
    if (t.merged_into) throw bad('التذكرة دي اتدمجت في تذكرة تانية');
    if (t.status === 'closed') throw bad('التذكرة اتقفلت، افتح تذكرة جديدة');
    if (!t.channel_id) throw bad('التذكرة دي مش مربوطة بقناة ترد عليها، سجّل اللي حصل كملاحظة');
    if (!q('SELECT 1 FROM channels WHERE id = ? AND active = 1').get(t.channel_id)) throw bad('القناة دي موقوفة');
    if (t.source !== 'whatsapp' && template) throw bad('القوالب لواتساب بس');
    if (!template && !windowOpen(t)) throw new HttpError(409, 'عدّى 24 ساعة على آخر رسالة من العميل، واتساب بيسمح بقالب معتمد بس');
    const c = company(t.company_id), m = send(t, { body, userId: user.id, template });
    const set = { waiting_since: null, reply_due: null };
    if (!t.first_reply_at) { set.first_reply_at = clock(); set.first_reply_min = H.between(t.created_at, clock(), c.cfg.hours); }
    if (t.reply_due && clock() > t.reply_due) set.reply_late = 1;
    patch(t, set);
    if (!t.assignee_id && user.role !== 'light') assign(t, user.id, user.id);
    if (status) setStatus(t, status, user.id); else if (t.status === 'new' || t.status === 'solved') setStatus(t, 'open', user.id);
    fire('agent_replied', t, body);
    return m;
  }
  function note(t, body, userId = null) {
    const m = id(q("INSERT INTO messages (company_id, ticket_id, kind, user_id, auto, body, at) VALUES (?,?,'note',?,?,?,?)").run(t.company_id, t.id, userId, userId ? 0 : 1, body, clock()));
    patch(t, {}); return m;
  }
  function create(cid, { customerId, source, channelId = null, subject, body, priority = 'normal', groupId = null, assigneeId = null, tags = [], by = null, externalId = null, media = null, at = clock() }) {
    const c = company(cid), number = c.next_number, now = clock();
    q('UPDATE companies SET next_number = next_number + 1 WHERE id = ?').run(cid);
    const t = ticket(id(q('INSERT INTO tickets (company_id, number, subject, customer_id, source, channel_id, priority, tags, last_in_at, status_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(cid, number, U.text(subject || U.text(body, 400).replace(/^(السلام عليكم( ورحمة الله( وبركاته)?)?|مرحبا|أهلا[ًا]?|اهلا|هاي|هلا)[،,.!\s]+/, ''), 120) || 'محادثة جديدة', customerId, source, channelId, priority, JSON.stringify(tags), at, now, now, now)));
    q("INSERT INTO messages (company_id, ticket_id, kind, user_id, body, media, external_id, at) VALUES (?,?,'in',?,?,?,?,?)").run(cid, t.id, by, body, media && JSON.stringify(media), externalId, at);
    patch(t, { ...(channelId ? startReplyClock(c, t, now) : {}), ...resumeResolve(c, t) }); // المكالمة ما ليهاش رد مكتوب، ليها ميعاد حل بس
    if (groupId) setGroup(t, groupId, by);
    if (assigneeId) assign(t, assigneeId, by);
    fire('created', t, body);
    if (!t.assignee_id && c.cfg.auto_assign && LIVE.includes(t.status)) autoAssign(t);
    return t;
  }
  // رسالة من العميل: تكمل تذكرته المفتوحة على نفس القناة، أو ترجّع المحلولة قريب، أو تفتح جديدة
  function incoming(cid, { customerId, source, channelId, body, externalId = null, media = null, at = clock() }) {
    return tx(() => {
      if (externalId && q('SELECT 1 FROM messages WHERE company_id = ? AND external_id = ?').get(cid, externalId)) return null;
      const c = company(cid);
      const t = q(`SELECT * FROM tickets WHERE company_id = ? AND customer_id = ? AND source = ? AND channel_id = ? AND merged_into IS NULL
        AND (status IN ('new','open','pending') OR (status = 'solved' AND solved_at > ?)) ORDER BY id DESC LIMIT 1`).get(cid, customerId, source, channelId, clock() - c.cfg.reopen_days * DAY);
      if (!t) return create(cid, { customerId, source, channelId, body, externalId, media, at });
      q("INSERT INTO messages (company_id, ticket_id, kind, body, media, external_id, at) VALUES (?,?,'in',?,?,?,?)").run(cid, t.id, body, media && JSON.stringify(media), externalId, at);
      if (!inWait(t)) setStatus(t, 'open', null);
      patch(t, { last_in_at: Math.max(at, t.last_in_at || 0), ...startReplyClock(c, t) });
      if (t.assignee_id && !q('SELECT 1 FROM users WHERE id = ? AND active = 1').get(t.assignee_id)) assign(t, null, null);
      fire('customer_replied', t, body);
      if (!t.assignee_id && c.cfg.auto_assign && inWait(t)) autoAssign(t);
      return t;
    });
  }
  function merge(from, into, by) {
    if (from.id === into.id) throw bad('اختار تذكرة تانية');
    if (from.customer_id !== into.customer_id) throw bad('التذكرتين لازم يكونوا لنفس العميل');
    if (from.source !== into.source || from.channel_id !== into.channel_id) throw bad('التذكرتين لازم يكونوا على نفس القناة');
    if (from.merged_into || into.merged_into || from.status === 'closed' || into.status === 'closed') throw bad('واحدة من التذكرتين مقفولة');
    const c = company(into.company_id);
    q("UPDATE messages SET ticket_id = ? WHERE ticket_id = ? AND kind != 'event'").run(into.id, from.id);
    const tags = [...new Set([...JSON.parse(into.tags), ...JSON.parse(from.tags)])];
    const waiting = from.waiting_since || into.waiting_since;
    if (waiting && !inWait(into)) setStatus(into, 'open', by);
    patch(into, { tags: JSON.stringify(tags), last_in_at: Math.max(from.last_in_at || 0, into.last_in_at || 0) || null });
    if (waiting) {
      const start = Math.min(from.waiting_since || Infinity, into.waiting_since || Infinity), s = c.cfg.sla[into.priority];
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
      else value = U.need(value, 'اكتب النص', name === 'reply' || name === 'note' ? 3000 : 40);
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
        if (!t.reply_late && t.reply_due && t.reply_due < now) { set.reply_late = 1; event(t, 'late:reply'); }
        if (!t.resolve_late && t.resolve_due && t.resolve_due < now) { set.resolve_late = 1; event(t, 'late:resolve'); }
        patch(t, set);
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
    const p = U.phone(b.phone, company(cid).country === 'EG' ? '20' : '966');
    if (!p) throw bad('رقم العميل غير صحيح');
    const cust = customer(cid, { kind: 'whatsapp', value: p, name: b.name }), img = U.text(b.image, 500);
    if (img && !/^https:\/\/|^\/demo\/[\w-]+\.jpg$/.test(img)) throw bad('رابط الصورة لازم يبدأ بـ https');
    q('INSERT INTO orders (company_id, customer_id, ref, title, amount, status, image, at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (company_id, ref) DO UPDATE SET customer_id = excluded.customer_id, title = excluded.title, amount = excluded.amount, status = excluded.status, image = excluded.image, at = excluded.at')
      .run(cid, cust, U.need(b.ref, 'رقم الطلب مطلوب', 40), U.need(b.title, 'اسم المنتج مطلوب', 120), U.text(b.amount, 30), U.oneOf(b.status || 'placed', ORDER, 'حالة الطلب غير صحيحة'), img, Number(b.at) || clock());
    live(cid, { customer: cust });
  }
  function exchange(t, o, by) {
    if (o.status === 'exchange') throw bad('الاستبدال بدأ قبل كده');
    if (o.status !== 'delivered') throw bad('الاستبدال للطلبات اللي وصلت بس');
    q("UPDATE orders SET status = 'exchange' WHERE id = ?").run(o.id);
    note(t, `بدأ استبدال الطلب ${o.ref}: ${o.title}`, by); act(t, { do: 'tag', value: 'استبدال' }, by);
  }
  return { order, exchange, company, ticket, customer, reindex, incoming, create, reply, note, merge, setStatus, setPriority, setGroup, assign, autoAssign, act, checkActions, checkRule, tick, suggest, canSend, windowOpen, patch, event };
};
module.exports.DEFAULTS = DEFAULTS;
