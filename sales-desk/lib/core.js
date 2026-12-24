'use strict';
const U = require('./util');
const { bad } = U;
const now = () => new Date().toISOString();
const TIER = { 'ابدأ بيه': 1, 'كبيرة': 1, 'قوي': 2, 'أ': 2, 'مناسب': 3, 'ب': 3, 'احتياطي': 4, 'ج': 4 };
const DEFAULT_PITCH = [
  ['عيادات', 'سيستم للعيادات: المواعيد وملف المريض والفواتير', 'السلام عليكم، معاكم [الاسم] من DigiTell. عندنا سيستم للعيادات بيجمع المواعيد وملف المريض والفواتير في مكان واحد، بالعربي والإنجليزي. ينفع أوريكم تجربة 15 دقيقة على {company}؟'],
  ['جيمات', 'سيستم للجيمات: الاشتراكات والحضور وتطبيق للمشترك', 'السلام عليكم، معاكم [الاسم] من DigiTell. عندنا سيستم للجيمات بيتابع الاشتراكات والحضور، ومعاه تطبيق للمشترك والمدرب. ينفع أوريكم تجربة 15 دقيقة على {company}؟'],
  ['لوجستيات', 'سيستم للشحن: الشحنة من المصدر لحد التسليم', 'السلام عليكم، معاكم [الاسم] من DigiTell. عندنا سيستم بيتابع الشحنة من المصدر لحد التسليم، ومعاه تطبيق للسواق وتسويات العملاء. ينفع أوريكم تجربة 15 دقيقة على {company}؟'],
];

module.exports = function core(db, opts = {}) {
  const fetcher = opts.fetch || fetch;
  const goodPhones = (c) => { const b = U.splitPhones(c.bad_phones); return U.splitPhones(c.phones).filter((p) => !b.includes(p)).sort((x, y) => U.localOnly(x) - U.localOnly(y)); };
  const callable = (c) => goodPhones(c).some((p) => !U.localOnly(p));
  const onWhatsapp = (c, p) => U.splitPhones(c.wa_phones).includes(p);
  const act = (company_id, user_id, type, body, extra = {}) => db.insert('activities', { company_id, user_id, type, body, at: now(), ...extra });
  const notify = (user_id, text, link) => user_id && db.insert('notices', { user_id, text, link, at: now() });
  const audit = (user_id, what) => db.insert('audit', { user_id, what, at: now() });

  /* ---------- score ---------- */
  function score(c, w = db.setting('score', {})) {
    const why = [];
    const add = (k, label) => { if (w[k]) why.push([label, w[k]]); };
    add('tier' + c.tier, ['', 'مكتوب قدامها "ابدأ بيه"', 'ترشيحها قوي', 'مناسبة', 'احتياطي'][c.tier]);
    const ph = goodPhones(c);
    if (callable(c)) add('phone', 'عندها تليفون');
    if (ph.some((p) => U.isMobile(p) || onWhatsapp(c, p))) add('mobile', 'عندها موبايل، ينفع واتساب');
    if (c.email) add('email', 'عندها إيميل');
    if (/مؤكد|فريق أو مكتب/.test(c.egypt || '')) add('egyptSure', 'بيشتغلوا مع مصر');
    else if (/مؤشر/.test(c.egypt || '')) add('egyptHint', 'فيه مؤشر إنهم بيشتغلوا ريموت');
    if (c.agency) add('agency', 'بيشتغلوا مع وكالة بره');
    if (/MoEngage|Klaviyo|Braze|CleverTap|HubSpot|Salesforce|Mailchimp|WebEngage/i.test(c.why || '')) add('tool', 'عندهم أداة CRM');
    if (/كبار/.test(c.segment || '')) add('big', 'من كبار السوق');
    else if (/خبرة/.test(c.segment || '')) add('mid', 'أصحاب خبرة');
    if (c.site_check) add('siteCheck', 'الموقع محتاج تأكيد');
    return { score: Math.max(0, Math.min(100, why.reduce((a, x) => a + x[1], 0))), why };
  }
  const rescore = (id) => { const c = db.get('SELECT * FROM companies WHERE id=?', id); db.update('companies', id, { score: score(c).score }); };
  function rescoreAll() {
    const w = db.setting('score', {});
    db.tx(() => { for (const c of db.all('SELECT * FROM companies')) { const s = score(c, w).score; if (s !== c.score) db.run('UPDATE companies SET score=? WHERE id=?', s, c.id); } });
  }

  /* ---------- import ---------- */
  function normalise(r) {
    const g = (...k) => { for (const x of k) if (r[x]) return String(r[x]).trim(); return ''; };
    const name = g('name', 'الشركة', 'اسم الشركة', 'Company', 'Name');
    if (!name) return null;
    const country = g('country', 'الدولة', 'Country') || 'السعودية';
    const pr = g('priority', 'الترشيح', 'الأولوية');
    const phones = U.splitPhones([g('phones', 'تليفون', 'Phone'), r['جوال'], r['هاتف أرضي'], r['رقم موحد']].filter(Boolean).join('/'));
    const offer = g('offer') || 'خدمات DigiTell';
    const d = DEFAULT_PITCH.find((x) => offer.includes(x[0]));
    return {
      name, country, main_country: U.mainCountry(country), city: g('city', 'المدينة'), industry: g('industry', 'المجال', 'النوع'), segment: g('segment', 'الفئة'), offer,
      tier: TIER[pr] || 3, phones: phones.join(' / '), wa_phones: g('wa_phones') || (/واتساب/.test(r['تليفون'] || '') ? U.splitPhones(r['تليفون'].split(/[\/،,]/).filter((x) => /واتساب/.test(x)).join('/')).join(' / ') : ''), email: g('email', 'إيميل', 'الإيميل', 'Email'), domain: U.domainOf(g('domain', 'الموقع', 'Website')),
      why: g('why', 'ليه عميل محتمل'), pitch: g('pitch', 'نعرض عليهم إيه') || (d ? d[1] : ''), contact_role: g('contact_role', 'نكلم مين'),
      first_message: g('first_message', 'الرسالة الأولى') || (d ? d[2].replace('{company}', name) : ''), evidence: g('evidence', 'رابط الدليل'),
      egypt: g('egypt', 'الشغل مع مصر / ريموت').replace('غير معروف', ''), egypt_note: g('egypt_note', 'الدليل'), source: g('source', 'المصدر'), map: g('map', 'الخريطة'),
      agency: g('agency', 'الوكالة الهندية', 'الوكالة الحالية أو السابقة'), site_check: g('site_check', 'تأكيد الموقع'), source_id: g('source_id', 'id'),
      consent: g('consent', 'موافق على الرسائل؟'), notes: g('notes', 'ملاحظات'), name_key: U.nameKey(name),
      _status: g('status', 'حالة التواصل'), _owner: g('owner', 'المسؤول'), _last: g('last_contact', 'تاريخ آخر تواصل'),
    };
  }
  /** Existing companies keep everything the team wrote. New files only fill gaps and refresh list data. */
  function importRows(rows, userId) {
    const w = db.setting('score', {}), res = { rows: rows.length, added: 0, merged: 0, skipped: 0 };
    const byName = new Map(), byDom = new Map(), byPhone = new Map(), names = new Map();
    const index = (id, c) => {
      const nk = c.name_key + '|' + (c.main_country || '');
      if (!byName.has(nk)) byName.set(nk, id);
      if (c.domain && !U.SHARED.has(c.domain) && !byDom.has(c.domain)) byDom.set(c.domain, id);
      for (const p of U.splitPhones(c.phones)) if (!byPhone.has(p)) byPhone.set(p, id);
      names.set(id, U.words(c.name));
    };
    for (const c of db.all('SELECT id,name,name_key,main_country,domain,phones FROM companies')) index(c.id, c);
    const users = db.all('SELECT id,name FROM users');
    db.tx(() => {
      for (const r of rows) {
        const c = normalise(r);
        if (!c) { res.skipped++; continue; }
        const { _status, _owner, _last, ...o } = c;
        let hit = byName.get(c.name_key + '|' + (c.main_country || '')) ?? (c.domain && !U.SHARED.has(c.domain) ? byDom.get(c.domain) : undefined);
        // A shared phone alone is not enough: malls and groups publish one number for many companies.
        if (hit === undefined) { const mine = U.words(c.name); for (const p of U.splitPhones(c.phones)) { const h = byPhone.get(p); if (h !== undefined && [...names.get(h)].some((x) => mine.has(x))) { hit = h; break; } } }
        if (hit !== undefined) {
          const e = db.get('SELECT * FROM companies WHERE id=?', hit), ch = {};
          for (const [k, v] of Object.entries(o)) if (v && !e[k]) ch[k] = v;
          const all = [...new Set([...U.splitPhones(e.phones), ...U.splitPhones(o.phones)])].join(' / ');
          if (all !== e.phones) ch.phones = all;
          if (o.offer && !String(e.offer || '').includes(o.offer)) ch.offer = [e.offer, o.offer].filter(Boolean).join(' + ');
          if (o.tier < e.tier) ch.tier = o.tier;
          if (Object.keys(ch).length) { ch.updated_at = now(); ch.score = score({ ...e, ...ch }, w).score; db.update('companies', hit, ch); }
          index(hit, { ...e, ...ch });
          res.merged++; continue;
        }
        const t = now(), owner = _owner && users.find((u) => U.nameKey(u.name) === U.nameKey(_owner));
        const row = { ...o, score: score(o, w).score, created_at: t, updated_at: t, owner_id: owner ? owner.id : null };
        if (/مهتم/.test(_status) && !/غير|مش/.test(_status)) row.status = 'interested';
        else if (/غير مهتم|مش مناسب|رفض/.test(_status)) row.status = 'rejected';
        else if (_status && _status !== 'لم يتم') row.status = 'working';
        if (/^\d{4}-\d\d-\d\d/.test(_last)) row.last_contact = U.at(_last.slice(0, 10)).toISOString();
        const id = db.insert('companies', row);
        if (_status && _status !== 'لم يتم') act(id, null, 'note', `من الملف: ${_status}${_last ? ' · ' + _last : ''}${_owner ? ' · ' + _owner : ''}`);
        index(id, row); res.added++;
      }
      if (userId) audit(userId, `استيراد ${rows.length} صف: ${res.added} جديد و${res.merged} موجود قبل كده`);
    });
    return res;
  }

  /* ---------- tasks and sequences ---------- */
  function fill(text, c, user) {
    const me = user ? user.name.split(' ')[0] : 'DigiTell';
    return String(text || '').replaceAll('{message}', c.first_message || `السلام عليكم، معاكم ${me} من DigiTell.`).replaceAll('[الاسم]', me).replaceAll('{me}', me).replaceAll('{company}', c.name).replaceAll('{pitch}', c.pitch || 'رسايل عملائكم');
  }
  const addTask = (o) => db.insert('tasks', { created_at: now(), ...o });
  function stopSequences(company_id, status = 'stopped') {
    for (const e of db.all("SELECT id FROM enrolments WHERE company_id=? AND status='active'", company_id)) {
      db.update('enrolments', e.id, { status });
      db.run('DELETE FROM tasks WHERE enrolment_id=? AND done_at IS NULL', e.id);
    }
  }
  function stepTask(e) {
    const s = db.get('SELECT * FROM sequences WHERE id=?', e.sequence_id), steps = JSON.parse(s.steps), step = steps[e.step];
    if (!step) { db.update('enrolments', e.id, { status: 'finished' }); return; }
    const c = db.get('SELECT country FROM companies WHERE id=?', e.company_id);
    let date = U.workday(U.day(new Date(e.started_at)), step.day, c.country);
    if (date < U.day()) date = U.workday(U.day(), 0, c.country);
    let due = U.at(date, '11:00');
    if (due < new Date()) due = U.clock() < '17:00' ? new Date(Date.now() + 18e5) : U.at(U.workday(U.day(), 1, c.country), '11:00');
    addTask({ company_id: e.company_id, user_id: e.user_id, kind: step.kind, title: step.title, due: due.toISOString(), enrolment_id: e.id, template_id: step.template || null });
  }
  function enrol(company_id, sequence_id, user_id) {
    const c = db.get('SELECT * FROM companies WHERE id=?', company_id), s = db.get('SELECT * FROM sequences WHERE id=? AND active=1', sequence_id);
    if (!c || !s) throw bad('المتابعة أو الشركة مش موجودة', 404);
    if (['dnc', 'rejected'].includes(c.status)) return false;
    if (db.get("SELECT 1 x FROM enrolments WHERE company_id=? AND status='active'", company_id)) return false;
    const who = c.owner_id || user_id;
    if (!c.owner_id && who) db.update('companies', company_id, { owner_id: who });
    const id = db.insert('enrolments', { company_id, sequence_id, user_id: who, started_at: now() });
    stepTask(db.get('SELECT * FROM enrolments WHERE id=?', id));
    act(company_id, user_id, 'system', `دخلت متابعة "${s.name}"`);
    return true;
  }
  function finishTask(t) {
    if (t.done_at) return;
    db.update('tasks', t.id, { done_at: now() });
    const e = t.enrolment_id && db.get("SELECT * FROM enrolments WHERE id=? AND status='active'", t.enrolment_id);
    if (e) { db.update('enrolments', e.id, { step: e.step + 1 }); stepTask({ ...e, step: e.step + 1 }); }
  }

  /* ---------- today's calls ---------- */
  function buildQueue(user, { more = 0, force = false } = {}) {
    const today = U.day(), t = new Date();
    return db.tx(() => {
      const have = db.all('SELECT company_id,slot,done FROM queue WHERE user_id=? AND day=?', user.id, today);
      const seen = new Set(have.map((x) => x.company_id));
      const endOfDay = U.at(U.addDays(today, 1), '00:00').toISOString();
      const put = (company_id, slot, why) => { if (seen.has(company_id)) return false; db.insert('queue', { user_id: user.id, day: today, company_id, slot, why }); seen.add(company_id); return true; };
      for (const k of db.all(`SELECT t.* FROM tasks t JOIN companies c ON c.id=t.company_id WHERE t.user_id=? AND t.done_at IS NULL AND t.due<? AND t.kind IN('call','meeting') AND c.status NOT IN('dnc','rejected') ORDER BY t.due`, user.id, endOfDay)) {
        const due = new Date(k.due), slot = U.day(due) === today ? U.clock(due) : '09:30';
        if (!put(k.company_id, slot, k.title)) db.run('UPDATE queue SET done=NULL,why=?,slot=? WHERE user_id=? AND day=? AND company_id=? AND done IS NOT NULL AND NOT EXISTS(SELECT 1 FROM activities a WHERE a.company_id=queue.company_id AND a.at>?)', k.title, slot, user.id, today, k.company_id, k.created_at);
      }
      const openedToday = db.setting('queue:' + user.id) === today;
      let room = openedToday ? more : Math.max(0, user.daily - seen.size) + more;
      if (room > 0) {
        const focus = JSON.parse(user.focus || '{}');
        const open = Object.keys(U.COUNTRIES).filter((c) => force || !U.isOff(today, c)).filter((c) => !focus.countries?.length || focus.countries.includes(c));
        if (open.length) {
          const off = (focus.offers || []).map((o) => `%${o}%`);
          const q = `SELECT * FROM companies WHERE status='new' AND phones<>'' AND (owner_id=? OR owner_id IS NULL) AND main_country IN(${open.map(() => '?').join(',')})${off.length ? ` AND (${off.map(() => 'offer LIKE ?').join(' OR ')})` : ''} ORDER BY owner_id IS NULL, score DESC, id LIMIT ?`;
          const last = have.map((x) => x.slot).sort().pop();
          let slot = Math.max(U.at(today, user.start).getTime(), Math.ceil(t.getTime() / 9e5) * 9e5, last && last > user.start && last < '18:00' ? U.at(today, last).getTime() + 9e5 : 0);
          for (const c of db.raw.prepare(q).all(user.id, ...open, ...off, room + seen.size + 50)) {
            if (!room) break;
            if (!callable(c)) continue;
            const d = new Date(slot);
            // After 6 pm the list still has an order, but no call times.
            if (!put(c.id, U.day(d) === today && U.clock(d) < '18:00' ? U.clock(d) : '', 'أول مكالمة')) continue;
            if (!c.owner_id) db.update('companies', c.id, { owner_id: user.id });
            slot += 9e5; room--;
          }
          if (have.length || seen.size) db.set('queue:' + user.id, today);
        }
      }
      return db.all(`SELECT q.id qid,q.slot,q.why,q.done,c.id,c.name,c.industry,c.main_country,c.country,c.city,c.status,c.score FROM queue q JOIN companies c ON c.id=q.company_id WHERE q.user_id=? AND q.day=? ORDER BY q.done IS NOT NULL,q.slot='',q.slot,q.id`, user.id, today);
    });
  }

  /* ---------- deals ---------- */
  const stages = () => db.all('SELECT * FROM stages ORDER BY pos');
  function addDeal(user, o) {
    const s = o.stage_id ? stages().find((x) => x.id === Number(o.stage_id)) : stages()[0];
    if (!s) throw bad('المرحلة مش موجودة');
    const value = Number(o.value) || 0; if (value < 0) throw bad('القيمة لازم تكون رقم موجب');
    const c = db.get('SELECT * FROM companies WHERE id=?', o.company_id); if (!c) throw bad('الشركة مش موجودة', 404);
    const id = db.insert('deals', { company_id: c.id, title: o.title || c.pitch || 'صفقة', value, stage_id: s.id, owner_id: o.owner_id || c.owner_id || user?.id, close_date: o.close_date || U.addDays(U.day(), 30), stage_at: now(), created_at: now() });
    act(c.id, user?.id, 'deal', `صفقة جديدة: ${o.title || c.pitch || 'صفقة'}`, { deal_id: id });
    if (s.kind !== 'open') { const first = stages()[0].id; db.update('deals', id, { stage_id: first }); moveDeal(user, id, s.id, o.lost_reason); }
    return id;
  }
  function moveDeal(user, id, stage_id, reason, depth = 0) {
    const d = db.get('SELECT * FROM deals WHERE id=?', id), s = stages().find((x) => x.id === Number(stage_id));
    if (!d || !s) throw bad('الصفقة أو المرحلة مش موجودة', 404);
    if (d.stage_id === s.id) return;
    if (s.kind === 'lost' && !reason) throw bad('اكتب سبب إن الصفقة مكملتش');
    db.update('deals', id, { stage_id: s.id, stage_at: now(), closed_at: s.kind === 'open' ? null : now(), lost_reason: s.kind === 'lost' ? reason : null });
    act(d.company_id, user?.id, 'deal', `${d.title}: ${s.name}${reason ? ' · ' + reason : ''}`, { deal_id: id });
    if (s.kind === 'won') {
      db.update('companies', d.company_id, { status: 'customer' }); stopSequences(d.company_id);
      notify(d.owner_id, `مبروك، ${companyName(d.company_id)} بقوا عملاء`, `#/c/${d.company_id}`);
      setImmediate(() => openProject(id).catch((e) => notify(d.owner_id, `المشروع متفتحش في Tasks: ${e.message}`, `#/c/${d.company_id}`)));
    }
    fire('stage_changed', { company_id: d.company_id, deal_id: id, stage: s.id }, depth);
  }
  const companyName = (id) => db.get('SELECT name FROM companies WHERE id=?', id)?.name || '';

  /** Opens the client's work in DigiTell Tasks. Off until an admin saves the address and token. */
  async function openProject(id) {
    const cfg = db.setting('tasksApi', {}); if (!cfg.url || !cfg.token) return false;
    const d = db.get('SELECT d.*,c.name cname,c.phones,c.email FROM deals d JOIN companies c ON c.id=d.company_id WHERE d.id=?', id);
    if (!d || d.project_url) return false;
    // Tasks answers with the existing project when the name repeats, so a client's later deals carry the deal title too.
    const earlier = db.get('SELECT 1 x FROM deals WHERE company_id=? AND id<>? AND project_url IS NOT NULL', d.company_id, id);
    const owner = db.get('SELECT name FROM users WHERE id=?', d.owner_id);
    const r = await fetcher(cfg.url.replace(/\/+$/, '') + '/api/v1/create_project', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.token }, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        name: earlier ? `${d.cname} - ${d.title}` : d.cname, team: cfg.team || undefined, private: false,
        description: [d.title, `القيمة: ${d.value} ${db.setting('company', {}).currency}`, d.phones, d.email].filter(Boolean).join('\n'),
        tasks: (cfg.tasks || []).map((t) => ({ title: t.title, assignee: t.assignee || owner?.name, due_in_days: Number(t.days) || 0 })),
      }),
    });
    if (!r.ok) throw new Error('الرد كان ' + r.status);
    const j = await r.json().catch(() => ({}));
    const url = /^https:\/\//.test(j.url || '') ? j.url : null;
    db.update('deals', id, { project_url: url || 'done' });
    act(d.company_id, null, 'system', 'اتفتح شغل العميل في DigiTell Tasks');
    return true;
  }

  /* ---------- logging a contact ---------- */
  function log(user, id, o) {
    const c = db.get('SELECT * FROM companies WHERE id=?', id); if (!c) throw bad('الشركة مش موجودة', 404);
    const kinds = ['call', 'whatsapp', 'email', 'meeting', 'note'];
    if (!kinds.includes(o.type)) throw bad('نوع التواصل غير معروف');
    const note = String(o.note || '').slice(0, 4000);
    return db.tx(() => {
      if (o.type === 'note') { if (!note) throw bad('اكتب الملاحظة'); act(id, user.id, 'note', note); return { ok: 1 }; }
      if (c.status === 'dnc') throw bad('الشركة دي طلبت محدش يكلمها');
      const ch = { last_contact: now(), updated_at: now() };
      if (!c.owner_id) ch.owner_id = user.id;
      const today = U.day(); let next = null, outcome = o.outcome || null;
      const later = (date, time, title, kind = 'call') => { const due = U.at(date, time); next = { due: due.toISOString(), title }; addTask({ company_id: id, user_id: c.owner_id || user.id, kind, title, due: due.toISOString() }); };
      const closeCalls = () => { for (const t of db.all("SELECT * FROM tasks WHERE company_id=? AND done_at IS NULL AND kind IN('call','meeting') AND due<?", id, U.at(U.addDays(today, 1), '00:00').toISOString())) finishTask(t); };
      const openDeal = (stagePos, title) => {
        const d = db.get("SELECT d.* FROM deals d JOIN stages s ON s.id=d.stage_id WHERE d.company_id=? AND s.kind='open' ORDER BY d.id DESC LIMIT 1", id);
        const s = stages().filter((x) => x.kind === 'open')[stagePos] || stages()[0];
        if (!d) return addDeal(user, { company_id: id, stage_id: s.id, title, value: o.value });
        const cur = stages().find((x) => x.id === d.stage_id); if (cur.pos < s.pos) moveDeal(user, d.id, s.id);
        return d.id;
      };
      if (o.type === 'call' || o.type === 'meeting') {
        const inSeq = db.get("SELECT 1 x FROM enrolments WHERE company_id=? AND status='active'", id);
        if (outcome === 'meeting') {
          if (!o.date || !o.time) throw bad('حدد يوم وساعة الميعاد');
          if (U.at(o.date, o.time) < new Date()) throw bad('الميعاد ده عدى');
          stopSequences(id); closeCalls(); ch.status = c.status === 'customer' ? 'customer' : 'interested'; ch.misses = 0;
          openDeal(1); later(o.date, o.time, 'ميعاد مع ' + c.name, 'meeting');
        } else if (outcome === 'interested') {
          stopSequences(id); closeCalls(); ch.status = c.status === 'customer' ? 'customer' : 'interested'; ch.misses = 0; openDeal(0);
          later(o.date || U.workday(today, 2, c.country), o.time || '11:00', 'مهتمين، كمل معاهم');
        } else if (outcome === 'no_answer') {
          const n = c.misses + 1; ch.misses = n; if (c.status === 'new') ch.status = 'working';
          closeCalls();
          if (!inSeq) {
            const [h] = U.clock().split(':').map(Number);
            if (n === 1 && h < 13) later(today, `${String(h + 3).padStart(2, '0')}:00`, 'مردوش، جرب تاني');
            else if (n === 1) later(U.workday(today, 1, c.country), '10:00', 'مردوش، جرب تاني');
            else if (n === 2) later(U.workday(today, 2, c.country), '13:00', 'تالت محاولة، في وقت مختلف');
            else if (n === 3) later(U.workday(today, 4, c.country), '11:00', 'آخر محاولة');
            else { if (c.status !== 'interested' && c.status !== 'customer') ch.status = 'resting'; later(U.workday(today, 60, c.country), '11:00', 'مردوش 4 مرات، جربهم من جديد'); }
          }
        } else if (outcome === 'later') {
          if (!o.date) throw bad('حدد يوم المكالمة الجاية');
          const time = o.time || '11:00'; if (U.at(o.date, time) < new Date()) throw bad('الميعاد ده عدى');
          closeCalls(); if (['new', 'resting'].includes(c.status)) ch.status = 'working'; ch.misses = 0; later(o.date, time, 'طلبوا نكلمهم في الوقت ده');
        } else if (outcome === 'not_fit') {
          if (!o.reason) throw bad('اختار السبب');
          closeCalls(); stopSequences(id); ch.reason = o.reason; ch.status = o.reason === 'طلبوا محدش يكلمهم' ? 'dnc' : 'rejected';
          db.run('DELETE FROM tasks WHERE company_id=? AND done_at IS NULL', id);
        } else if (outcome === 'wrong_number') {
          const p = U.splitPhones(o.phone)[0] || goodPhones(c)[0]; if (!p) throw bad('مفيش رقم');
          ch.bad_phones = [...new Set([...U.splitPhones(c.bad_phones), p])].join(' / ');
          const left = goodPhones({ ...c, bad_phones: ch.bad_phones });
          if (left.length) { act(id, user.id, 'call', `الرقم ${p} غلط${note ? ' · ' + note : ''}`, { outcome }); db.update('companies', id, ch); rescore(id); return { ok: 1, left: left.length }; }
          closeCalls(); if (c.status === 'new') ch.status = c.email ? 'working' : 'resting';
          if (c.email) later(U.clock() < '15:30' ? U.day() : U.workday(U.day(), 1, c.country), U.clock() < '15:30' ? '16:00' : '10:30', 'الأرقام غلط، ابعت إيميل', 'email');
        } else throw bad('اختار نتيجة المكالمة');
      } else {
        if (c.status === 'new') ch.status = 'working';
        for (const t of db.all('SELECT * FROM tasks WHERE company_id=? AND done_at IS NULL AND kind=? AND due<?', id, o.type, U.at(U.addDays(today, 1), '00:00').toISOString())) finishTask(t);
        if (!db.get('SELECT 1 x FROM tasks WHERE company_id=? AND done_at IS NULL', id)) later(U.workday(today, 2, c.country), '11:00', o.type === 'email' ? 'متابعة الإيميل' : 'متابعة الواتساب');
        outcome = 'sent';
      }
      db.update('companies', id, ch); rescore(id);
      act(id, user.id, o.type, [o.reason, note].filter(Boolean).join(' · '), { outcome });
      if (o.type === 'call' || o.type === 'meeting') db.run('UPDATE queue SET done=? WHERE company_id=? AND day=? AND user_id=?', outcome, id, today, user.id);
      fire('outcome', { company_id: id, outcome });
      return { ok: 1, next };
    });
  }

  /* ---------- rules ---------- */
  function runRule(r, ctx, depth) {
    const a = JSON.parse(r.action), c = db.get('SELECT * FROM companies WHERE id=?', ctx.company_id); if (!c || c.status === 'dnc') return;
    const d = ctx.deal_id && db.get('SELECT * FROM deals WHERE id=?', ctx.deal_id), who = d?.owner_id || c.owner_id;
    if (a.type === 'task') addTask({ company_id: c.id, deal_id: d?.id, user_id: who, kind: a.kind || 'call', title: a.title || r.name, due: (Number(a.days) ? U.at(U.workday(U.day(), Number(a.days), c.country), '11:00') : new Date(Date.now() + 18e5)).toISOString() });
    else if (a.type === 'notify') notify(a.user || who, `${c.name}: ${a.text || r.name}`, `#/c/${c.id}`);
    else if (a.type === 'stage' && d) moveDeal(null, d.id, a.stage, a.reason || 'قاعدة تلقائية', depth + 1);
    else if (a.type === 'owner') db.update('companies', c.id, { owner_id: a.user });
    else if (a.type === 'sequence') enrol(c.id, a.sequence, who);
    else if (a.type === 'webhook' && /^https?:\/\//.test(a.url || '')) fetcher(a.url, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000), body: JSON.stringify({ rule: r.name, trigger: r.trigger, company: { id: c.id, name: c.name, country: c.country, phones: c.phones, email: c.email }, deal: d ? { id: d.id, title: d.title, value: d.value } : null }) }).catch(() => {});
    else return;
    db.run('UPDATE rules SET runs=runs+1,last_run=? WHERE id=?', now(), r.id);
  }
  function fire(trigger, ctx, depth = 0) {
    if (depth > 3) return; // Two rules that move a deal back and forth must not loop.
    for (const r of db.all('SELECT * FROM rules WHERE active=1 AND trigger=?', trigger)) {
      const k = JSON.parse(r.cond);
      if (k.outcome && k.outcome !== ctx.outcome) continue;
      if (k.stage && Number(k.stage) !== ctx.stage) continue;
      runRule(r, ctx, depth);
    }
  }
  function tick() {
    db.run('DELETE FROM sessions WHERE expires<?', Date.now());
    for (const r of db.all("SELECT * FROM rules WHERE active=1 AND trigger IN('deal_stuck','quiet')")) {
      const n = Number(JSON.parse(r.cond).days) || 7, cut = new Date(Date.now() - n * 864e5).toISOString();
      const hits = r.trigger === 'deal_stuck'
        ? db.all("SELECT d.id deal_id,d.company_id,d.stage_at mark FROM deals d JOIN stages s ON s.id=d.stage_id WHERE s.kind='open' AND d.stage_at<?", cut)
        : db.all("SELECT id company_id,last_contact mark FROM companies WHERE status='interested' AND last_contact<? AND NOT EXISTS(SELECT 1 FROM tasks t WHERE t.company_id=companies.id AND t.done_at IS NULL)", cut);
      for (const h of hits) db.tx(() => {
        const ref = `${h.deal_id || 'c' + h.company_id}:${h.mark}`; // once per stay in a stage
        if (db.run('INSERT OR IGNORE INTO rule_hits VALUES(?,?)', r.id, ref).changes) runRule(r, h, 0);
      });
    }
  }

  /* ---------- quotes ---------- */
  function totals(q) {
    const items = typeof q.items === 'string' ? JSON.parse(q.items) : q.items;
    const r = (x) => Math.round(x * 100) / 100;
    const sub = r(items.reduce((a, i) => a + r(i.qty * i.price), 0)), disc = r(sub * q.discount / 100), vat = r((sub - disc) * q.vat / 100);
    return { sub, disc, vat, total: r(sub - disc + vat) };
  }
  function saveQuote(user, o) {
    const items = (Array.isArray(o.items) ? o.items : []).map((i) => ({ name: String(i.name || '').slice(0, 300), qty: Number(i.qty), price: Number(i.price) })).filter((i) => i.name);
    if (!items.length) throw bad('ضيف بند واحد على الأقل');
    if (items.some((i) => !(i.qty > 0) || !(i.price >= 0))) throw bad('راجع الكمية والسعر');
    const pc = (x) => { const n = Number(x) || 0; if (n < 0 || n > 100) throw bad('النسبة لازم تكون من 0 لـ 100'); return n; };
    const s = db.setting('company', {}), v = { lang: o.lang === 'en' ? 'en' : 'ar', items: JSON.stringify(items), discount: pc(o.discount), vat: pc(o.vat ?? s.vat), currency: /^[A-Z]{3}$/.test(o.currency) ? o.currency : s.currency, notes: String(o.notes || '').slice(0, 2000), valid_until: /^\d{4}-\d\d-\d\d$/.test(o.valid_until) ? o.valid_until : U.addDays(U.day(), s.quoteDays || 14) };
    return db.tx(() => {
      if (o.id) {
        const q = db.get('SELECT * FROM quotes WHERE id=?', o.id); if (!q) throw bad('العرض مش موجود', 404);
        if (q.status === 'accepted') throw bad('العميل وافق على العرض ده. اعمل عرض جديد');
        db.update('quotes', q.id, v); return q.id;
      }
      const c = db.get('SELECT * FROM companies WHERE id=?', o.company_id); if (!c) throw bad('الشركة مش موجودة', 404);
      const y = U.day().slice(0, 4), n = db.setting('quoteNo:' + y, 0) + 1; db.set('quoteNo:' + y, n);
      const st = stages().filter((x) => x.kind === 'open'), quoteStage = st.find((x) => /عرض/.test(x.name)) || st[0];
      let d = db.get("SELECT d.* FROM deals d JOIN stages s ON s.id=d.stage_id WHERE d.company_id=? AND s.kind='open' ORDER BY d.id DESC LIMIT 1", c.id);
      const total = totals({ ...v, items }).total;
      if (!d) d = { id: addDeal(user, { company_id: c.id, stage_id: quoteStage.id, title: items[0].name, value: total }) };
      else { db.update('deals', d.id, { value: total }); if (st.find((x) => x.id === d.stage_id).pos < quoteStage.pos) moveDeal(user, d.id, quoteStage.id); }
      const id = db.insert('quotes', { ...v, number: `Q-${y}-${String(n).padStart(4, '0')}`, company_id: c.id, deal_id: d.id, user_id: user.id, token: U.token(), created_at: now() });
      act(c.id, user.id, 'quote', `عرض سعر Q-${y}-${String(n).padStart(4, '0')}`, { deal_id: d.id });
      return id;
    });
  }
  function viewQuote(q) {
    db.tx(() => {
      const recent = q.last_view && Date.now() - Date.parse(q.last_view) < 18e5;
      db.run("UPDATE quotes SET views=views+?,last_view=?,status=CASE WHEN status IN('draft','sent') THEN 'viewed' ELSE status END WHERE id=?", recent ? 0 : 1, now(), q.id);
      if (!q.views) { act(q.company_id, null, 'quote', `فتحوا العرض ${q.number}`, { deal_id: q.deal_id }); notify(q.user_id, `${companyName(q.company_id)} فتحوا عرض السعر`, `#/c/${q.company_id}`); fire('quote_viewed', { company_id: q.company_id, deal_id: q.deal_id }); }
    });
  }
  function acceptQuote(q, name) {
    name = String(name || '').trim().slice(0, 120); if (name.length < 2) throw bad('اكتب اسمك');
    if (q.status === 'accepted') throw bad('العرض ده اتوافق عليه قبل كده', 409);
    if (q.valid_until < U.day()) throw bad('العرض ده انتهى. كلمنا ونجدده', 409);
    db.tx(() => {
      db.update('quotes', q.id, { status: 'accepted', accepted_name: name, accepted_at: now() });
      act(q.company_id, null, 'quote', `${name} وافق على العرض ${q.number}`, { deal_id: q.deal_id });
      notify(q.user_id, `${companyName(q.company_id)} وافقوا على عرض السعر`, `#/c/${q.company_id}`);
      fire('quote_accepted', { company_id: q.company_id, deal_id: q.deal_id });
    });
  }

  return { now, goodPhones, callable, onWhatsapp, act, notify, audit, score, rescore, rescoreAll, importRows, fill, addTask, stopSequences, enrol, finishTask, buildQueue, stages, addDeal, moveDeal, openProject, log, fire, tick, totals, saveQuote, viewQuote, acceptQuote };
};
