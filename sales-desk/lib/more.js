'use strict';
/** Customising, customers after the sale, dashboards, calendar, files, public forms and the API. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const U = require('./util');
const { bad } = U;
const { PERMS, LISTS, STATUSES } = require('./schema');
const pages = require('./public-pages');

module.exports = ({ on, db, core, env, need, admin, company, deal, mine, custom, query, userId, text, pick, clean, throttle, DEALS, dir }) => {
  const now = core.now, W = require('./widgets')(db, core);
  const DAY = /^\d{4}-\d\d-\d\d$/, hex = (c, d = '#6f5f57') => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : d);
  const str = (v, n = 200) => String(v ?? '').trim().slice(0, n), must = (v, m, n = 200) => str(v, n) || (() => { throw bad(m); })();
  const row = (t, id, m = 'مش موجود') => { const r = db.get(`SELECT * FROM ${t} WHERE id=?`, Number(id)); if (!r) throw bad(m, 404); return r; };
  const dayStart = (d) => U.at(d, '00:00').toISOString();

  /* ---------- settings the team can shape ---------- */
  const TYPES = ['text', 'long', 'number', 'date', 'select', 'multi', 'check', 'link'];
  on('PUT', '/fields', ({ body, user }) => {
    need(user, 'settings'); const entity = ['company', 'deal', 'contact'].includes(body.entity) ? body.entity : 'company', list = (body.fields || []).slice(0, 60);
    db.tx(() => {
      const keep = new Set(list.map((f) => Number(f.id)).filter(Boolean));
      for (const f of db.all('SELECT * FROM fields WHERE entity=?', entity)) if (!keep.has(f.id)) { db.run('DELETE FROM fields WHERE id=?', f.id); const t = { company: 'companies', deal: 'deals', contact: 'contacts' }[entity]; db.raw.prepare(`UPDATE ${t} SET x=json_remove(x,?) WHERE json_extract(x,?) IS NOT NULL`).run(`$.f${f.id}`, `$.f${f.id}`); }
      list.forEach((f, pos) => {
        const type = TYPES.includes(f.type) ? f.type : 'text', options = [...new Set((f.options || []).map((o) => str(o, 80)).filter(Boolean))].slice(0, 60);
        if (['select', 'multi'].includes(type) && !options.length) throw bad(`اكتب اختيارات "${str(f.label)}"`);
        const v = { entity, label: must(f.label, 'اكتب اسم الخانة', 60), type, options: JSON.stringify(options), pos, required: f.required ? 1 : 0 };
        // A field keeps its type once people have written in it.
        if (f.id) { const old = row('fields', f.id); db.update('fields', old.id, { ...v, type: old.type }); } else db.insert('fields', v);
      });
    });
    return { ok: 1 };
  });
  on('PUT', '/tags', ({ body, user }) => {
    need(user, 'settings'); const list = (body.tags || []).slice(0, 80), keep = new Set(list.map((t) => Number(t.id)).filter(Boolean));
    if (new Set(list.map((t) => str(t.name))).size !== list.length) throw bad('فيه علامتين بنفس الاسم');
    db.tx(() => {
      for (const t of db.all('SELECT * FROM tags')) if (!keep.has(t.id)) { db.run('DELETE FROM tags WHERE id=?', t.id); db.run("UPDATE companies SET tags=replace(tags,?,'|') WHERE tags LIKE ?", `|${t.id}|`, `%|${t.id}|%`); }
      for (const t of list) if (t.id) db.update('tags', Number(t.id), { name: `~${t.id}` });
      for (const t of list) { const v = { name: must(t.name, 'اكتب اسم العلامة', 40), color: hex(t.color) }; if (t.id) db.update('tags', Number(t.id), v); else db.insert('tags', v); }
    });
    return { ok: 1 };
  });
  on('POST', '/pipelines', ({ body, user }) => {
    need(user, 'settings'); return db.tx(() => {
      const id = db.insert('pipelines', { name: must(body.name, 'اكتب اسم المسار', 60), pos: db.get('SELECT COUNT(*) n FROM pipelines').n });
      const from = core.line(body.copy || 1); from.forEach((s) => db.insert('stages', { name: s.name, prob: s.prob, color: s.color, kind: s.kind, pos: s.pos, pipeline_id: id, checklist: JSON.stringify(s.checklist) })); return { id };
    });
  });
  on('PATCH', '/pipelines/:id', ({ p, body, user }) => { need(user, 'settings'); db.update('pipelines', row('pipelines', p.id).id, { name: must(body.name, 'اكتب اسم المسار', 60) }); return { ok: 1 }; });
  on('DELETE', '/pipelines/:id', ({ p, user }) => {
    need(user, 'settings'); const id = row('pipelines', p.id).id; if (db.get('SELECT COUNT(*) n FROM pipelines').n < 2) throw bad('لازم مسار واحد على الأقل');
    if (db.get('SELECT 1 x FROM deals d JOIN stages s ON s.id=d.stage_id WHERE s.pipeline_id=?', id)) throw bad('المسار فيه صفقات. انقلها أو امسحها الأول');
    db.tx(() => { db.run('DELETE FROM stages WHERE pipeline_id=?', id); db.run('DELETE FROM pipelines WHERE id=?', id); }); return { ok: 1 };
  });
  const thing = (t, make) => {
    on('POST', '/' + t, ({ body, user }) => { need(user, 'settings'); return { id: db.insert(t, make(body)) }; });
    on('PUT', `/${t}/:id`, ({ p, body, user }) => { need(user, 'settings'); db.update(t, row(t, p.id).id, make(body)); return { ok: 1 }; });
    on('DELETE', `/${t}/:id`, ({ p, user }) => { need(user, 'settings'); db.run(`DELETE FROM ${t} WHERE id=?`, Number(p.id)); return { ok: 1 }; });
  };
  const PERIOD = ['once', 'month', 'quarter', 'year'];
  thing('products', (b) => { const price = Number(b.price); if (!(price >= 0)) throw bad('السعر لازم يكون رقم'); return { name: must(b.name, 'اكتب اسم المنتج'), descr: str(b.descr, 1000), price, prices: JSON.stringify(Object.fromEntries(Object.entries(b.prices || {}).filter(([k, v]) => core.markets.known(k) && Number(v) > 0).map(([k, v]) => [k, Number(v)]))), period: PERIOD.includes(b.period) ? b.period : 'once', active: b.active === false || b.active === 0 || b.active === '' ? 0 : 1 }; });
  thing('scripts', (b) => ({ name: must(b.name, 'اكتب اسم السكريبت'), offer: str(b.offer), steps: JSON.stringify((b.steps || []).map((s) => str(s, 500)).filter(Boolean).slice(0, 20)), objections: JSON.stringify((b.objections || []).map((o) => ({ q: str(o.q), a: str(o.a, 1000) })).filter((o) => o.q && o.a).slice(0, 30)) }));

  function saveSettings(b, user) {
    if (b.outcomes) {
      const old = core.outcomes(), base = ['interested', 'no_answer', 'later', 'not_fit', 'done'], sys = old.filter((o) => ['meeting', 'interested', 'no_answer', 'not_fit', 'later', 'wrong_number'].includes(o.key));
      const list = b.outcomes.slice(0, 20).map((o, i) => { const s = sys.find((x) => x.key === o.key), key = s ? s.key : /^c[a-z0-9]{4,12}$/.test(o.key || '') ? o.key : 'c' + crypto.randomBytes(4).toString('hex'); return { key, label: must(o.label, 'اكتب اسم النتيجة', 40), done: str(o.done, 40) || str(o.label, 40), icon: /^[a-z-]{2,30}$/.test(o.icon || '') ? o.icon : 'check-circle', base: s ? s.base : base.includes(o.base) ? o.base : 'done', big: o.big ? 1 : 0, off: o.off && key !== 'interested' && key !== 'no_answer' ? 1 : 0, ...(Number(o.days) > 0 ? { days: Math.min(365, Number(o.days)) } : {}), ...(o.next ? { next: str(o.next, 120) } : {}), ...(Number(o.tag) ? { tag: Number(o.tag) } : {}), ...(o.color ? { color: hex(o.color) } : {}) }; });
      for (const s of sys) if (!list.some((o) => o.key === s.key)) list.push({ ...s, off: 1 });
      // An outcome with history stays, switched off, so old calls keep their name.
      for (const o of old) if (!list.some((x) => x.key === o.key) && db.get('SELECT 1 x FROM activities WHERE outcome=?', o.key)) list.push({ ...o, off: 1, gone: 1 });
      db.set('outcomes', list);
    }
    if (b.lists) { const v = { ...core.lists() }; for (const k in LISTS) if (Array.isArray(b.lists[k])) { v[k] = [...new Set(b.lists[k].map((x) => str(x, 80)).filter(Boolean))].slice(0, 40); if (!v[k].length) throw bad('اكتب سبب واحد على الأقل'); } const stop = LISTS.reject.at(-1); if (!v.reject.includes(stop)) v.reject.push(stop); db.set('lists', v); }
    if (b.statuses) { const v = core.statuses(); for (const k in STATUSES) if (b.statuses[k]) v[k] = [must(b.statuses[k][0], 'اكتب اسم الحالة', 40), hex(b.statuses[k][1])]; db.set('statuses', v); }
    if (b.queue) { const q = b.queue, t = (x, d) => (/^\d\d:\d\d$/.test(x || '') ? x : d); db.set('queue', { gap: Math.min(120, Math.max(5, Number(q.gap) || 15)), end: t(q.end, '18:00'), sameDay: !!q.sameDay, retry: (q.retry || []).slice(0, 10).map((r) => ({ d: Math.min(90, Math.max(1, Number(r.d) || 1)), t: t(r.t, '11:00') })), rest: Math.min(365, Math.max(1, Number(q.rest) || 60)), minScore: Math.min(100, Math.max(0, Number(q.minScore) || 0)) }); }
    if (b.offDays) { const v = {}; for (const c in U.COUNTRIES) if (Array.isArray(b.offDays[c])) { v[c] = b.offDays[c].map(Number).filter((d) => d >= 0 && d < 7); if (v[c].length > 5) throw bad('لازم يومين شغل على الأقل في الأسبوع'); } db.set('offDays', { ...db.setting('offDays', {}), ...v }); core.applyDays(); }
    if (b.scoreRules) { db.set('scoreRules', b.scoreRules.slice(0, 30).map((r) => ({ f: str(r.f, 30), o: str(r.o, 10), v: Array.isArray(r.v) ? r.v.slice(0, 40) : r.v, label: must(r.label, 'اكتب اسم القاعدة', 80), points: Math.max(-100, Math.min(100, Number(r.points) || 0)) }))); core.rescoreAll(); }
    if (b.markets) { core.markets.save(b.markets); core.rescoreAll(); }
    if (b.assign) db.set('assign', { rules: b.assign.slice(0, 30).map((r) => ({ countries: (r.countries || []).filter((c) => U.COUNTRIES[c]), industry: str(r.industry, 80), users: (r.users || []).map(userId).filter(Boolean) })) });
    if (b.layout) db.set('layout', { main: (b.layout.main || []).map(String).slice(0, 20), side: (b.layout.side || []).map(String).slice(0, 20), hide: (b.layout.hide || []).map(String).slice(0, 20) });
    if (b.roles) {
      admin(user); const list = b.roles.slice(0, 12).map((r) => ({ key: /^[a-z][a-z0-9]{1,20}$/.test(r.key || '') && r.key !== 'admin' ? r.key : 'r' + crypto.randomBytes(4).toString('hex'), name: must(r.name, 'اكتب اسم الدور', 40), perms: (r.perms || []).filter((k) => PERMS[k]) }));
      for (const u of db.all("SELECT DISTINCT role FROM users WHERE role<>'admin'")) if (!list.some((r) => r.key === u.role)) throw bad('فيه ناس على الدور ده. انقلهم الأول');
      db.set('roles', list);
    }
  }

  /* ---------- trash, merge, duplicates ---------- */
  const KIDS = ['contacts', 'deals', 'activities', 'tasks', 'quotes', 'enrolments', 'files', 'contracts', 'payments', 'doc_links'];
  function toTrash(id, user_id) {
    const c = db.get('SELECT * FROM companies WHERE id=?', id); if (!c) return;
    db.tx(() => {
      const kids = {}; for (const t of KIDS) kids[t] = db.raw.prepare(`SELECT * FROM ${t} WHERE company_id=?`).all(id);
      db.insert('trash', { kind: 'company', title: c.name, data: JSON.stringify({ c, kids }), user_id, at: now() }); db.run('UPDATE companies SET parent_id=NULL WHERE parent_id=?', id); db.run('DELETE FROM companies WHERE id=?', id);
    });
  }
  function restore(tid) {
    const t = row('trash', tid);
    return db.tx(() => {
      const d = JSON.parse(t.data), free = (tb, o) => { if (db.raw.prepare(`SELECT 1 x FROM ${tb} WHERE id=?`).get(o.id)) { const { id, ...r } = o; return db.insert(tb, r); } return db.insert(tb, o); };
      const stage = (o) => (core.stages().some((s) => s.id === o.stage_id) ? o : { ...o, stage_id: core.stages()[0].id });
      if (t.kind === 'deal') { if (!db.get('SELECT 1 x FROM companies WHERE id=?', d.company_id)) throw bad('الشركة نفسها اتمسحت. رجعها الأول'); free('deals', stage(d)); db.run('DELETE FROM trash WHERE id=?', t.id); return d.company_id; }
      const c = free('companies', d.c), map = { deal: {}, enrolment: {}, contract: {} };
      for (const [tb, k] of [['deals', 'deal'], ['enrolments', 'enrolment'], ['contracts', 'contract']]) for (const o of d.kids[tb] || []) { if (tb === 'enrolments' && !db.get('SELECT 1 x FROM sequences WHERE id=?', o.sequence_id)) continue; map[k][o.id] = free(tb, tb === 'deals' ? stage({ ...o, company_id: c }) : { ...o, company_id: c, ...(o.deal_id ? { deal_id: map.deal[o.deal_id] } : {}) }); }
      for (const tb of KIDS) if (!['deals', 'enrolments', 'contracts'].includes(tb)) for (const o of d.kids[tb] || []) {
        const n = { ...o, company_id: c }; for (const k in map) if (n[k + '_id']) n[k + '_id'] = map[k][n[k + '_id']] ?? null;
        if (tb === 'doc_links' && !db.get('SELECT 1 x FROM docs WHERE id=?', o.doc_id)) continue; free(tb, n);
      }
      db.run('DELETE FROM trash WHERE id=?', t.id); return c;
    });
  }
  on('GET', '/trash', ({ user }) => { need(user, 'delete'); return db.all('SELECT t.id,t.kind,t.title,t.at,u.name who FROM trash t LEFT JOIN users u ON u.id=t.user_id ORDER BY t.id DESC LIMIT 200'); });
  on('POST', '/trash/:id/restore', ({ p, user }) => { need(user, 'delete'); const id = restore(p.id); core.audit(user.id, 'رجع حاجة من المحذوف'); return { id }; });
  on('GET', '/duplicates', ({ user }) => {
    need(user, 'settings'); const skip = new Set(db.setting('notTwins', [])), seen = new Set(), out = [];
    const S = 'id,name,main_country,phones,email,domain,status,score,last_contact';
    const add = (why, rows) => { for (let i = 1; i < rows.length && out.length < 60; i++) { const k = [rows[0].id, rows[i].id].sort((a, b) => a - b).join('-'); if (seen.has(k) || skip.has(k)) continue; seen.add(k); out.push({ k, why, a: rows[0], b: rows[i] }); } };
    for (const g of db.all("SELECT name_key k FROM companies WHERE length(name_key)>4 GROUP BY name_key HAVING COUNT(*)>1 ORDER BY MAX(score) DESC LIMIT 60")) add('نفس الاسم', db.all(`SELECT ${S} FROM companies WHERE name_key=? ORDER BY last_contact IS NULL,score DESC LIMIT 4`, g.k));
    for (const g of db.all("SELECT email k FROM companies WHERE email<>'' GROUP BY email HAVING COUNT(*)=2 ORDER BY MAX(score) DESC LIMIT 60")) { const r = db.all(`SELECT ${S} FROM companies WHERE email=? ORDER BY last_contact IS NULL,score DESC`, g.k), a = U.words(r[0].name); if ([...U.words(r[1].name)].some((w) => a.has(w))) add('نفس الإيميل', r); }
    return out;
  });
  on('POST', '/duplicates/skip', ({ body, user }) => { need(user, 'settings'); db.set('notTwins', [...db.setting('notTwins', []), str(body.k, 40)].slice(-3000)); return { ok: 1 }; });
  on('POST', '/merge', ({ body, user }) => {
    need(user, 'delete'); const a = company(body.keep, user), b = company(body.drop, user); if (a.id === b.id) throw bad('دي نفس الشركة');
    db.tx(() => {
      const ch = {}; for (const k of ['country', 'main_country', 'city', 'industry', 'segment', 'offer', 'email', 'domain', 'why', 'pitch', 'contact_role', 'first_message', 'evidence', 'egypt', 'egypt_note', 'map', 'agency', 'owner_id', 'consent']) if (!a[k] && b[k]) ch[k] = b[k];
      ch.phones = [...new Set([...U.splitPhones(a.phones), ...U.splitPhones(b.phones)])].join(' / '); ch.bad_phones = [...new Set([...U.splitPhones(a.bad_phones), ...U.splitPhones(b.bad_phones)])].join(' / ');
      ch.notes = [a.notes, b.notes].filter(Boolean).join('\n'); ch.x = JSON.stringify({ ...JSON.parse(b.x), ...JSON.parse(a.x) }); const tg = [...new Set([...String(a.tags).split('|'), ...String(b.tags).split('|')].filter(Boolean))]; ch.tags = tg.length ? `|${tg.join('|')}|` : '';
      if (b.last_contact && (!a.last_contact || b.last_contact > a.last_contact)) ch.last_contact = b.last_contact; ch.tier = Math.min(a.tier, b.tier);
      const rank = ['new', 'resting', 'working', 'rejected', 'interested', 'customer', 'dnc']; if (rank.indexOf(b.status) > rank.indexOf(a.status)) ch.status = b.status;
      if (db.get("SELECT 1 x FROM enrolments WHERE company_id=? AND status='active'", a.id)) core.stopSequences(b.id);
      for (const t of KIDS) db.raw.prepare(`UPDATE ${t} SET company_id=? WHERE company_id=?`).run(a.id, b.id);
      db.run('UPDATE companies SET parent_id=? WHERE parent_id=? AND id<>?', a.id, b.id, a.id); db.run('DELETE FROM queue WHERE company_id=?', b.id);
      toTrash(b.id, user.id); db.update('companies', a.id, { ...ch, parent_id: a.parent_id === b.id ? null : a.parent_id, updated_at: now() }); core.rescore(a.id); core.act(a.id, user.id, 'system', `اتدمجت معاها: ${b.name}`); core.audit(user.id, `دمج ${b.name} مع ${a.name}`);
    });
    return { id: a.id };
  });
  on('GET', '/imports', ({ user }) => { need(user, 'import'); return db.all('SELECT i.*,u.name who FROM imports i LEFT JOIN users u ON u.id=i.user_id ORDER BY i.id DESC LIMIT 40'); });
  on('POST', '/imports/:id/undo', ({ p, user }) => {
    need(user, 'import'); const i = row('imports', p.id); if (i.undone) throw bad('التحميل ده اتلغى قبل كده');
    const ids = db.all("SELECT id FROM companies c WHERE import_id=? AND NOT EXISTS(SELECT 1 FROM activities a WHERE a.company_id=c.id AND a.user_id IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM deals d WHERE d.company_id=c.id)", i.id).map((x) => x.id);
    db.tx(() => { for (const id of ids) db.run('DELETE FROM companies WHERE id=?', id); db.update('imports', i.id, { undone: 1 }); core.audit(user.id, `لغى تحميل "${i.name}": ${ids.length} شركة اتشالت`); });
    return { removed: ids.length, kept: db.get('SELECT COUNT(*) n FROM companies WHERE import_id=?', i.id).n };
  });

  /* ---------- company extras ---------- */
  function companyExtra(c, user) {
    const off = core.can(user, 'money');
    return {
      star: !!db.get('SELECT 1 x FROM stars WHERE user_id=? AND company_id=?', user.id, c.id), files: db.all('SELECT f.id,f.name,f.size,f.at,f.user_id FROM files f LEFT JOIN docs d ON d.file_id=f.id WHERE f.company_id=? AND d.id IS NULL ORDER BY f.id DESC', c.id),
      docs: db.all('SELECT l.*,d.name FROM doc_links l JOIN docs d ON d.id=l.doc_id WHERE l.company_id=? ORDER BY l.id DESC', c.id), money: off, contracts: off ? db.all('SELECT * FROM contracts WHERE company_id=? ORDER BY id DESC', c.id) : [], payments: off ? db.all('SELECT * FROM payments WHERE company_id=? ORDER BY paid_at IS NOT NULL,due', c.id) : [],
      parent: c.parent_id ? db.get('SELECT id,name FROM companies WHERE id=?', c.parent_id) || null : null, children: db.all('SELECT id,name,status FROM companies WHERE parent_id=? LIMIT 50', c.id), best: bestHour(c),
    };
  }
  /** The hour people like this one answer most, once there are enough calls to say so. */
  function bestHour(c) {
    const good = new Set(core.outcomes().filter((o) => ['meeting', 'interested', 'later', 'not_fit', 'done'].includes(o.base)).map((o) => o.key)), h = {}; let n = 0;
    for (const a of db.all("SELECT a.at,a.outcome FROM activities a JOIN companies k ON k.id=a.company_id WHERE a.type='call' AND k.main_country IS ? AND k.industry IS ? ORDER BY a.id DESC LIMIT 1000", c.main_country, c.industry)) { n++; const x = h[U.clock(new Date(a.at)).slice(0, 2)] ||= [0, 0]; x[0]++; if (good.has(a.outcome)) x[1]++; }
    if (n < 20) return null; const b = Object.entries(h).filter((x) => x[1][0] >= 5).sort((p, q) => q[1][1] / q[1][0] - p[1][1] / p[1][0])[0]; return b && b[1][1] ? { hour: b[0], rate: Math.round((b[1][1] / b[1][0]) * 100) } : null;
  }
  on('POST', '/companies/:id/star', ({ p, user }) => { const c = company(p.id, user); if (db.run('DELETE FROM stars WHERE user_id=? AND company_id=?', user.id, c.id).changes) return { star: false }; db.run('INSERT INTO stars VALUES(?,?)', user.id, c.id); return { star: true }; }, { self: true });
  on('POST', '/companies/:id/tag', ({ p, body, user }) => { const c = company(p.id, user), t = row('tags', body.tag, 'العلامة مش موجودة'), add = body.on !== false; if (core.setTag(c.id, t.id, add) && add) core.fire('tag_added', { company_id: c.id, tag: t.id }); core.rescore(c.id); return { ok: 1 }; });
  on('POST', '/activities/:id/pin', ({ p, user }) => { const a = row('activities', p.id); company(a.company_id, user); db.update('activities', a.id, { pinned: a.pinned ? 0 : 1 }); return { ok: 1 }; });
  on('DELETE', '/activities/:id', ({ p, user }) => { const a = row('activities', p.id); company(a.company_id, user); if (a.type !== 'note') throw bad('الملاحظات بس اللي بتتمسح'); if (a.user_id !== user.id) need(user, 'delete'); db.run('DELETE FROM activities WHERE id=?', a.id); return { ok: 1 }; });

  /* ---------- a deal's own page ---------- */
  on('GET', '/deals/:id', ({ p, user }) => {
    const d = deal(p.id, user), full = db.get(DEALS() + ' WHERE d.id=?', d.id);
    return { ...full, items: JSON.parse(d.items), checks: JSON.parse(d.checks), x: JSON.parse(d.x), phones: db.get('SELECT phones,email FROM companies WHERE id=?', d.company_id), log: db.all('SELECT stage_id,at FROM stage_log WHERE deal_id=? ORDER BY id', d.id), contacts: db.all('SELECT * FROM contacts WHERE company_id=? ORDER BY id', d.company_id), tasks: db.all('SELECT * FROM tasks WHERE company_id=? AND done_at IS NULL ORDER BY due LIMIT 8', d.company_id), activities: db.all('SELECT * FROM activities WHERE company_id=? AND (deal_id=? OR deal_id IS NULL) ORDER BY id DESC LIMIT 40', d.company_id, d.id), quotes: db.all('SELECT * FROM quotes WHERE deal_id=? ORDER BY id DESC', d.id).map((q) => ({ ...q, items: JSON.parse(q.items), ...core.totals(q) })), contracts: core.can(user, 'money') ? db.all('SELECT * FROM contracts WHERE deal_id=?', d.id) : [], money: core.can(user, 'money') };
  });

  /* ---------- customers: contracts and payments ---------- */
  const MONTHS = { month: 1, quarter: 3, year: 12 };
  const addMonths = (d, n) => { const [y, m, dd] = d.split('-').map(Number), last = new Date(Date.UTC(y, m + n, 0)).getUTCDate(); return new Date(Date.UTC(y, m - 1 + n, Math.min(dd, last))).toISOString().slice(0, 10); };
  const cur = (c) => (/^[A-Z]{3}$/.test(c || '') ? c : db.setting('company', {}).currency);
  const contract = (b) => { const value = Number(b.value); if (!(value >= 0)) throw bad('القيمة لازم تكون رقم'); if (!DAY.test(b.start || '')) throw bad('اكتب تاريخ البداية'); if (b.ends && (!DAY.test(b.ends) || b.ends < b.start)) throw bad('تاريخ النهاية لازم يكون بعد البداية'); return { title: must(b.title, 'اكتب اسم العقد'), value, currency: cur(b.currency), period: PERIOD.includes(b.period) ? b.period : 'month', start: b.start, ends: b.ends || null, remind: Math.min(365, Math.max(1, Number(b.remind) || 30)), status: b.status === 'ended' ? 'ended' : 'active', note: str(b.note, 2000) }; };
  on('GET', '/customers', ({ user }) => {
    need(user, 'money'); const w = mine(user, 'c.owner_id'), today = U.day();
    const K = query(`SELECT k.*,c.name cname,c.industry,c.main_country,c.owner_id,c.score FROM contracts k JOIN companies c ON c.id=k.company_id WHERE 1=1${w} ORDER BY k.status,k.ends IS NULL,k.ends`, []), P = query(`SELECT p.*,c.name cname,c.industry,c.owner_id FROM payments p JOIN companies c ON c.id=p.company_id WHERE (p.paid_at IS NULL OR p.paid_at>?)${w} ORDER BY p.paid_at IS NOT NULL,p.due`, [dayStart(U.addDays(today, -90))]);
    const sum = (rows, f) => { const o = {}; for (const r of rows) { const v = f(r); if (v) o[r.currency] = Math.round(((o[r.currency] || 0) + v) * 100) / 100; } return o; }, live = K.filter((k) => k.status === 'active' && k.start <= today);
    return { contracts: K, payments: P, monthly: sum(live, (k) => (MONTHS[k.period] ? k.value / MONTHS[k.period] : 0)), late: sum(P.filter((p) => !p.paid_at && p.due < today), (p) => p.amount), soon: sum(P.filter((p) => !p.paid_at && p.due >= today && p.due <= U.addDays(today, 30)), (p) => p.amount), ending: live.filter((k) => k.ends && k.ends <= U.addDays(today, 60)).length, customers: query(`SELECT c.id,c.name,c.industry,c.main_country,c.owner_id,c.last_contact FROM companies c WHERE c.status='customer'${w} ORDER BY c.last_contact IS NULL DESC,c.last_contact LIMIT 300`, []) };
  });
  on('POST', '/contracts', ({ body, user }) => {
    need(user, 'money'); const c = company(body.company_id, user), v = contract(body); if (body.deal_id) deal(body.deal_id, user);
    return db.tx(() => {
      const id = db.insert('contracts', { ...v, company_id: c.id, deal_id: Number(body.deal_id) || null, user_id: user.id, at: now() }); let made = 0;
      if (body.schedule) { const step = MONTHS[v.period], stop = v.ends || addMonths(v.start, step ? 12 : 0); for (let i = 0, d = v.start; i < 60 && (d < stop || i === 0); i++, d = addMonths(v.start, i * step)) { db.insert('payments', { company_id: c.id, contract_id: id, deal_id: Number(body.deal_id) || null, title: v.title, amount: v.value, currency: v.currency, due: d, at: now() }); made++; if (!step) break; } }
      if (c.status !== 'customer') db.update('companies', c.id, { status: 'customer' });
      core.act(c.id, user.id, 'system', `عقد جديد: ${v.title}`); return { id, payments: made };
    });
  });
  on('PUT', '/contracts/:id', ({ p, body, user }) => { need(user, 'money'); const k = row('contracts', p.id); company(k.company_id, user); db.update('contracts', k.id, contract(body)); return { ok: 1 }; });
  on('DELETE', '/contracts/:id', ({ p, user }) => { need(user, 'money'); const k = row('contracts', p.id); company(k.company_id, user); db.tx(() => { db.run('DELETE FROM payments WHERE contract_id=? AND paid_at IS NULL', k.id); db.run('DELETE FROM contracts WHERE id=?', k.id); core.act(k.company_id, user.id, 'system', `العقد اتمسح: ${k.title}`); }); return { ok: 1 }; });
  on('POST', '/payments', ({ body, user }) => { need(user, 'money'); const c = company(body.company_id, user), amount = Number(body.amount); if (!(amount > 0)) throw bad('اكتب المبلغ'); if (!DAY.test(body.due || '')) throw bad('اكتب الميعاد'); return { id: db.insert('payments', { company_id: c.id, deal_id: Number(body.deal_id) || null, title: must(body.title, 'اكتب الدفعة دي عن إيه'), amount, currency: cur(body.currency), due: body.due, at: now() }) }; });
  on('PATCH', '/payments/:id', ({ p, body, user }) => { need(user, 'money'); const x = row('payments', p.id), c = company(x.company_id, user), o = {}; if (body.paid !== undefined) { o.paid_at = body.paid ? now() : null; if (!!x.paid_at !== !!body.paid) core.act(c.id, user.id, 'system', `${body.paid ? 'اتدفعت' : 'رجعت مش مدفوعة'}: ${x.title} · ${x.amount} ${x.currency}`); } if (DAY.test(body.due || '')) o.due = body.due; if (body.amount !== undefined) { o.amount = Number(body.amount); if (!(o.amount > 0)) throw bad('اكتب المبلغ'); } db.update('payments', x.id, o); return { ok: 1 }; });
  on('DELETE', '/payments/:id', ({ p, user }) => { need(user, 'money'); const x = row('payments', p.id); company(x.company_id, user); if (x.paid_at) throw bad('الدفعة دي اتدفعت. رجعها الأول'); db.run('DELETE FROM payments WHERE id=?', x.id); return { ok: 1 }; });

  /* ---------- dashboards and deeper reports ---------- */
  const widgets = (a) => (Array.isArray(a) ? a : []).slice(0, 24).map((w) => ({ id: str(w.id, 20) || U.token(6), kind: ['number', 'bar', 'column', 'donut', 'table', 'goal', 'tasks', 'deals', 'notes', 'late'].includes(w.kind) ? w.kind : 'number', metric: str(w.metric, 30), by: str(w.by, 20), days: Math.min(730, Math.max(1, Number(w.days) || 30)), who: str(w.who, 12), size: [1, 2, 3, 4].includes(Number(w.size)) ? Number(w.size) : 1, title: str(w.title, 80), goal: Math.max(0, Number(w.goal) || 0), text: str(w.text, 2000), color: w.color ? hex(w.color) : '' }));
  const START = [{ kind: 'number', metric: 'calls', days: 7 }, { kind: 'number', metric: 'meetings', days: 7 }, { kind: 'number', metric: 'open_value' }, { kind: 'number', metric: 'won_value', days: 30 }, { kind: 'column', metric: 'calls', by: 'day', days: 30, size: 2 }, { kind: 'donut', metric: 'calls', by: 'outcome', days: 30, size: 2 }, { kind: 'bar', metric: 'interested', by: 'industry', days: 90, size: 2 }, { kind: 'tasks', size: 2 }];
  const boards = (u) => db.all('SELECT * FROM dashboards WHERE user_id=? OR shared=1 ORDER BY id', u.id).map((d) => ({ ...d, widgets: JSON.parse(d.widgets), mine: d.user_id === u.id }));
  on('GET', '/dashboards', ({ user }) => { if (!boards(user).length) db.insert('dashboards', { user_id: user.id, name: 'لوحتي', widgets: JSON.stringify(widgets(START)) }); return { boards: boards(user), ...W.catalog() }; });
  on('POST', '/dashboards', ({ body, user }) => ({ id: db.insert('dashboards', { user_id: user.id, name: must(body.name, 'اكتب اسم اللوحة', 60), shared: body.shared && core.can(user, 'assign') ? 1 : 0, widgets: JSON.stringify(widgets(body.widgets || [])) }) }), { self: true });
  on('PUT', '/dashboards/:id', ({ p, body, user }) => { const d = row('dashboards', p.id); if (d.user_id !== user.id) throw bad('اللوحة دي بتاعة حد تاني. انسخها وعدل براحتك', 403); db.update('dashboards', d.id, { name: must(body.name, 'اكتب اسم اللوحة', 60), shared: body.shared && core.can(user, 'assign') ? 1 : 0, widgets: JSON.stringify(widgets(body.widgets)) }); return { ok: 1 }; }, { self: true });
  on('DELETE', '/dashboards/:id', ({ p, user }) => { const d = row('dashboards', p.id); if (d.user_id !== user.id) throw bad('اللوحة دي بتاعة حد تاني', 403); db.run('DELETE FROM dashboards WHERE id=?', d.id); return { ok: 1 }; }, { self: true });
  on('GET', '/widget', ({ q, user }) => W.run(q, user));
  on('GET', '/insights', ({ q, user }) => {
    need(user, 'reports'); const days = Math.min(365, Math.max(7, Number(q.days) || 90)), from = dayStart(U.addDays(U.day(), 1 - days)), who = core.can(user, 'see_all') ? Number(q.user) || null : user.id, u = who ? ` AND a.user_id=${who}` : '', du = who ? ` AND d.owner_id=${who}` : '';
    const good = new Set(core.outcomes().filter((o) => ['meeting', 'interested', 'later', 'not_fit', 'done'].includes(o.base)).map((o) => o.key)), hot = new Set(core.outcomes().filter((o) => ['meeting', 'interested'].includes(o.base)).map((o) => o.key)), heat = {};
    for (const a of query(`SELECT a.at,a.outcome FROM activities a WHERE a.type='call' AND a.at>=?${u}`, [from])) { const d = new Date(a.at), k = `${U.weekday(U.day(d))}-${Number(U.clock(d).slice(0, 2))}`, x = heat[k] ||= [0, 0]; x[0]++; if (good.has(a.outcome)) x[1]++; }
    const hots = [...hot].map((k) => `'${k}'`).join(',') || "''";
    const messages = query(`SELECT t.id,t.name,COUNT(DISTINCT a.company_id) n,COUNT(DISTINCT CASE WHEN EXISTS(SELECT 1 FROM activities z WHERE z.company_id=a.company_id AND z.outcome IN(${hots}) AND z.at>a.at AND julianday(z.at)-julianday(a.at)<=14) THEN a.company_id END) good FROM activities a JOIN templates t ON t.id=a.template_id WHERE a.at>=?${u} GROUP BY t.id ORDER BY good DESC,n DESC`, [from]);
    const ST = core.stages(), entered = Object.fromEntries(query(`SELECT l.stage_id k,COUNT(DISTINCT l.deal_id) n FROM stage_log l JOIN deals d ON d.id=l.deal_id WHERE l.at>=?${du} GROUP BY 1`, [from]).map((r) => [r.k, r.n])), logs = query(`SELECT l.deal_id,l.stage_id,l.at FROM stage_log l JOIN deals d ON d.id=l.deal_id WHERE l.at>=?${du} ORDER BY l.deal_id,l.id`, [from]), spent = {};
    logs.forEach((l, i) => { const nx = logs[i + 1]; if (nx?.deal_id === l.deal_id) { const s = spent[l.stage_id] ||= [0, 0]; s[0] += (Date.parse(nx.at) - Date.parse(l.at)) / 864e5; s[1]++; } });
    return { heat, messages, stages: ST.map((s) => ({ id: s.id, name: s.name, kind: s.kind, pipeline: s.pipeline_id, n: entered[s.id] || 0, days: spent[s.id] ? Math.round((spent[s.id][0] / spent[s.id][1]) * 10) / 10 : null })) };
  });
  const COUNTS = (from, to) => { const m = core.outcomes().filter((o) => o.base === 'meeting').map((o) => `'${o.key}'`).join(','); return query(`SELECT user_id,SUM(type='call') calls,SUM(type IN('whatsapp','email')) messages,SUM(outcome IN(${m})) meetings,SUM(COALESCE(secs,0)) secs FROM activities WHERE user_id IS NOT NULL AND at>=? AND at<? GROUP BY user_id`, [from, to]); };
  const today = (user) => { const d = U.day(), r = COUNTS(dayStart(d), dayStart(U.addDays(d, 1))).find((x) => x.user_id === user.id) || {}; return { calls: r.calls || 0, messages: r.messages || 0, meetings: r.meetings || 0 }; };
  on('GET', '/race', ({ q, user }) => {
    need(user, 'reports'); const days = [1, 7, 30, 90].includes(Number(q.days)) ? Number(q.days) : 7, d = U.day(), from = dayStart(U.addDays(d, 1 - days)), rows = Object.fromEntries(COUNTS(from, dayStart(U.addDays(d, 1))).map((r) => [r.user_id, r])), won = Object.fromEntries(query(`SELECT d.owner_id k,SUM(${core.markets.sql('d.value', 'd.currency')}) v,COUNT(*) n FROM deals d JOIN stages s ON s.id=d.stage_id WHERE s.kind='won' AND d.closed_at>=? GROUP BY 1`, [from]).map((r) => [r.k, r]));
    const active = {}; for (const a of query("SELECT user_id u,at FROM activities WHERE type='call' AND at>=? AND user_id IS NOT NULL", [dayStart(U.addDays(d, -60))])) (active[a.u] ||= new Set()).add(U.day(new Date(a.at)));
    return db.all('SELECT * FROM users WHERE active=1').map((u) => { const r = rows[u.id] || {}, w = won[u.id] || {}, set = active[u.id] || new Set(); let streak = set.has(d) ? 1 : 0; for (let x = U.addDays(d, -1); x > U.addDays(d, -60); x = U.addDays(x, -1)) { if (set.has(x)) streak++; else if (![5, 6].includes(U.weekday(x))) break; } return { id: u.id, calls: r.calls || 0, messages: r.messages || 0, meetings: r.meetings || 0, minutes: Math.round((r.secs || 0) / 60), won: w.v || 0, deals: w.n || 0, streak, goals: JSON.parse(u.goals), points: (r.calls || 0) + (r.messages || 0) + (r.meetings || 0) * 10 + (w.n || 0) * 50 }; }).sort((a, b) => b.points - a.points);
  });
  on('GET', '/coverage', ({ user }) => query(`SELECT main_country c,industry i,COUNT(*) n,SUM(status<>'new') done,SUM(status IN('interested','customer')) good FROM companies WHERE main_country IS NOT NULL AND industry<>''${mine(user, 'owner_id')} GROUP BY 1,2`, []));

  /* ---------- calendar ---------- */
  function events(user, from, to, all) {
    const a = dayStart(from), b = dayStart(U.addDays(to, 1)), w = all ? '' : ` AND t.user_id=${Number(user.id)}`;
    return [
      ...query(`SELECT t.id,t.kind,t.title,t.due,t.done_at,t.user_id,t.company_id,c.name cname FROM tasks t LEFT JOIN companies c ON c.id=t.company_id WHERE t.due>=? AND t.due<?${w} ORDER BY t.due LIMIT 1500`, [a, b]).map((t) => ({ type: 'task', ...t, day: U.day(new Date(t.due)), time: U.clock(new Date(t.due)) })),
      ...query(`SELECT d.id,d.title,d.close_date day,d.owner_id user_id,d.company_id,c.name cname,d.value,d.currency FROM deals d JOIN stages s ON s.id=d.stage_id JOIN companies c ON c.id=d.company_id WHERE s.kind='open' AND d.close_date BETWEEN ? AND ?${all ? '' : ` AND d.owner_id=${Number(user.id)}`}`, [from, to]).map((d) => ({ type: 'deal', ...d })),
      ...(core.can(user, 'money') ? [...query(`SELECT p.id,p.title,p.due day,p.amount,p.currency,p.paid_at done_at,p.company_id,c.name cname FROM payments p JOIN companies c ON c.id=p.company_id WHERE p.due BETWEEN ? AND ?${mine(user, 'c.owner_id')}`, [from, to]).map((d) => ({ type: 'payment', ...d })), ...query(`SELECT k.id,k.title,k.ends day,k.company_id,c.name cname FROM contracts k JOIN companies c ON c.id=k.company_id WHERE k.status='active' AND k.ends BETWEEN ? AND ?${mine(user, 'c.owner_id')}`, [from, to]).map((d) => ({ type: 'contract', ...d }))] : []),
    ];
  }
  on('GET', '/calendar', ({ q, user }) => { if (!DAY.test(q.from) || !DAY.test(q.to) || q.to < q.from || Date.parse(q.to) - Date.parse(q.from) > 62 * 864e5) throw bad('الفترة مش صحيحة'); return events(user, q.from, q.to, q.all && core.can(user, 'team')); });
  on('POST', '/calendar/link', ({ body, user }) => { let t = user.ics; if (!t || body.renew) { t = U.token(); db.update('users', user.id, { ics: t }); } return { path: `/cal/${t}.ics` }; }, { self: true });

  /* ---------- files and tracked documents ---------- */
  const SHOW = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
  const save = (raw, name, extra) => { if (!raw.length) throw bad('الملف فاضي'); name = path.basename(str(name, 200).replace(/[\u0000-\u001f\\/]/g, '_')) || 'file'; fs.mkdirSync(dir, { recursive: true }); const f = U.token(18); fs.writeFileSync(path.join(dir, f), raw); return db.insert('files', { name, size: raw.length, path: f, at: now(), ...extra }); };
  const drop = (f) => { db.run('DELETE FROM files WHERE id=?', f.id); fs.rmSync(path.join(dir, f.path), { force: true }); };
  const send = (res, f, inline) => { const ext = path.extname(f.name).toLowerCase(), p = path.join(dir, f.path); if (!fs.existsSync(p)) throw bad('الملف مش موجود', 404); res.setHeader('content-type', (inline && SHOW[ext]) || 'application/octet-stream'); res.setHeader('content-length', fs.statSync(p).size); res.setHeader('cache-control', 'private, no-store'); res.setHeader('content-disposition', `${inline && SHOW[ext] ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`); fs.createReadStream(p).pipe(res); };
  const UP = { raw: true, max: 25e6, type: /^application\/octet-stream/ };
  on('POST', '/companies/:id/files', ({ p, q, raw, user }) => { const c = company(p.id, user), id = save(raw, q.name, { company_id: c.id, user_id: user.id }); core.act(c.id, user.id, 'system', `ملف جديد: ${str(q.name)}`); return { id }; }, UP);
  on('GET', '/files/:id', ({ p, user, res }) => { const f = row('files', p.id, 'الملف مش موجود'); if (f.company_id) company(f.company_id, user); send(res, f); return new Promise((ok) => res.on('close', ok)); });
  on('DELETE', '/files/:id', ({ p, user }) => { const f = row('files', p.id); if (f.company_id) company(f.company_id, user); if (f.user_id !== user.id) need(user, 'delete'); drop(f); return { ok: 1 }; });
  on('GET', '/docs', () => db.all('SELECT d.*,f.name file,f.size,(SELECT COUNT(*) FROM doc_links l WHERE l.doc_id=d.id) links,(SELECT COALESCE(SUM(l.views),0) FROM doc_links l WHERE l.doc_id=d.id) views,(SELECT COUNT(*) FROM doc_links l WHERE l.doc_id=d.id AND l.views>0) opened FROM docs d JOIN files f ON f.id=d.file_id ORDER BY d.id DESC'));
  on('POST', '/docs', ({ q, raw, user }) => { need(user, 'settings'); if (!SHOW[path.extname(q.name || '').toLowerCase()]) throw bad('PDF أو صورة بس'); return db.tx(() => ({ id: db.insert('docs', { name: must(q.title, 'اكتب اسم الملف'), file_id: save(raw, q.name, { user_id: user.id }), at: now() }) })); }, UP);
  on('DELETE', '/docs/:id', ({ p, user }) => { need(user, 'settings'); const d = row('docs', p.id); drop(row('files', d.file_id)); return { ok: 1 }; });
  on('POST', '/companies/:id/doc', ({ p, body, user }) => { const c = company(p.id, user), d = row('docs', body.doc_id, 'اختار الملف'); const old = db.get('SELECT token FROM doc_links WHERE doc_id=? AND company_id=?', d.id, c.id); if (old) return { token: old.token }; const token = U.token(); db.insert('doc_links', { doc_id: d.id, company_id: c.id, user_id: user.id, token, at: now() }); core.act(c.id, user.id, 'system', `رابط ملف: ${d.name}`); return { token }; });

  /* ---------- public forms ---------- */
  const formCfg = (b) => { const ok = ['name', 'person', 'phone', 'email', 'country', 'industry', 'message'], f = (b.fields || []).filter((x) => ok.includes(x.k) || (/^f\d+$/.test(x.k) && db.get("SELECT 1 x FROM fields WHERE id=? AND entity='company'", Number(x.k.slice(1))))).slice(0, 20).map((x) => ({ k: x.k, label: str(x.label, 80), req: x.req ? 1 : 0 })); if (!f.some((x) => x.k === 'name' || x.k === 'person')) throw bad('الفورم محتاج اسم الشركة أو اسم الشخص'); if (!f.some((x) => x.k === 'phone' || x.k === 'email')) throw bad('الفورم محتاج تليفون أو إيميل'); return { title: must(b.title, 'اكتب عنوان الفورم'), intro: str(b.intro, 600), button: str(b.button, 40) || 'ابعت', thanks: str(b.thanks, 300) || 'وصلنا طلبك، وهنكلمك قريب.', lang: b.lang === 'en' ? 'en' : 'ar', color: hex(b.color, '#c94a14'), owner: b.owner ? userId(b.owner) : null, tag: Number(b.tag) || null, sequence: Number(b.sequence) || null, fields: f }; };
  on('GET', '/forms', ({ user }) => { need(user, 'settings'); return db.all('SELECT * FROM forms ORDER BY id DESC').map((f) => ({ ...f, config: JSON.parse(f.config) })); });
  on('POST', '/forms', ({ body, user }) => { need(user, 'settings'); return { id: db.insert('forms', { name: must(body.name, 'اكتب اسم الفورم'), token: U.token(12), config: JSON.stringify(formCfg(body)) }) }; });
  on('PUT', '/forms/:id', ({ p, body, user }) => { need(user, 'settings'); db.update('forms', row('forms', p.id).id, { name: must(body.name, 'اكتب اسم الفورم'), active: body.active === false ? 0 : 1, config: JSON.stringify(formCfg(body)) }); return { ok: 1 }; });
  on('DELETE', '/forms/:id', ({ p, user }) => { need(user, 'settings'); db.run('DELETE FROM forms WHERE id=?', Number(p.id)); return { ok: 1 }; });
  function submit(f, b) {
    const c = JSON.parse(f.config), v = {}; for (const x of c.fields) { v[x.k] = str(b.get(x.k), x.k === 'message' ? 3000 : 300); if (x.req && !v[x.k]) throw bad(c.lang === 'en' ? `Please fill in: ${x.label}` : `اكتب: ${x.label}`); }
    if (!v.phone && !v.email) throw bad(c.lang === 'en' ? 'Leave a phone number or an email' : 'اكتب تليفون أو إيميل');
    if (v.email && !/^\S+@\S+\.\S+$/.test(v.email)) throw bad(c.lang === 'en' ? 'Check the email address' : 'راجع الإيميل');
    const name = v.name || v.person, country = U.mainCountry(v.country) || U.phoneCountry(v.phone) || U.HOME, phones = U.splitPhones(v.phone, country).join(' / '), key = U.nameKey(name);
    db.tx(() => {
      // Someone typing a known name on a public page adds a note to that company, and never changes its data.
      const twin = db.get("SELECT * FROM companies WHERE (name_key=? AND main_country IS ?) OR (email<>'' AND email=? COLLATE NOCASE)", key, country, v.email || '-'); let id = twin?.id;
      if (!id) {
        const o = { name, name_key: key, country, main_country: country, industry: v.industry || '', phones, email: v.email || '', source: `فورم: ${f.name}`, offer: 'خدمات DigiTell', why: 'هما اللي طلبوا نكلمهم', tier: 1, created_at: now(), updated_at: now() };
        const x = {}; for (const k in v) if (/^f\d+$/.test(k) && v[k]) x[k] = v[k]; o.x = JSON.stringify(x); o.owner_id = c.owner || core.assignee(o); id = db.insert('companies', o); core.rescore(id);
        if (v.person) db.insert('contacts', { company_id: id, name: v.person, phone: phones.split(' / ')[0] || '', email: v.email || '', created_at: now() });
      }
      const k = db.get('SELECT * FROM companies WHERE id=?', id), who = k.owner_id || c.owner;
      core.act(id, null, 'note', [`من فورم "${f.name}"`, ...c.fields.filter((x) => v[x.k]).map((x) => `${x.label}: ${v[x.k]}`)].join('\n'));
      db.run('UPDATE forms SET sent=sent+1 WHERE id=?', f.id);
      if (k.status === 'dnc') { db.update('companies', id, { status: 'working' }); core.act(id, null, 'system', 'رجعوا طلبوا التواصل من الفورم'); }
      if (c.tag) core.setTag(id, c.tag);
      if (c.sequence && db.get('SELECT 1 x FROM sequences WHERE id=? AND active=1', c.sequence)) core.enrol(id, c.sequence, who); else core.addTask({ company_id: id, user_id: who, kind: 'call', title: 'طلبوا نكلمهم من الفورم', due: new Date(Date.now() + 6e5).toISOString() });
      for (const u of who ? [who] : db.all("SELECT id FROM users WHERE role='admin' AND active=1").map((x) => x.id)) core.notify(u, `${name} ملا فورم "${f.name}"`, `#/c/${id}`);
      if (!twin) core.fire('company_new', { company_id: id }); core.fire('form_submitted', { company_id: id, form: f.id });
    });
  }
  const BOT = /bot|crawl|spider|preview|whatsapp|facebookexternalhit|telegram|slack/i;
  async function pub(req, res, url, ip, { read, staff }) {
    res.setHeader('x-robots-tag', 'noindex'); const html = (code, s) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(s); };
    const m = /^\/(f|d|cal)\/([\w-]{10,60})(\.ics)?$/.exec(url.pathname); if (!m) return html(404, pages.missing());
    if (m[1] === 'f') {
      res.removeHeader('x-frame-options'); res.setHeader('content-security-policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors *");
      const f = db.get('SELECT * FROM forms WHERE token=? AND active=1', m[2]); if (!f) return html(404, pages.missing()); const c = JSON.parse(f.config);
      const fields = Object.fromEntries(db.all("SELECT * FROM fields WHERE entity='company'").map((x) => ['f' + x.id, { ...x, options: JSON.parse(x.options) }]));
      if (req.method !== 'POST') { if (!staff()) db.run('UPDATE forms SET opens=opens+1 WHERE id=?', f.id); return html(200, pages.form(f, c, fields)); }
      throttle('f' + ip, 8, 6e5); const b = new URLSearchParams((await read(req, 20000)).toString());
      if (!b.get('website2')) try { submit(f, b); } catch (e) { if (!e.status) throw e; return html(400, pages.form(f, c, fields, b, e.message)); } // The hidden box is only ever filled by bots.
      return html(200, pages.thanks(c));
    }
    if (m[1] === 'd') {
      const l = db.get('SELECT l.*,d.name,d.file_id FROM doc_links l JOIN docs d ON d.id=l.doc_id WHERE l.token=?', m[2]); if (!l) return html(404, pages.missing());
      if (req.method === 'GET' && !staff() && !BOT.test(req.headers['user-agent'] || '') && !(l.last_view && Date.now() - Date.parse(l.last_view) < 6e5)) db.tx(() => { db.run('UPDATE doc_links SET views=views+1,last_view=? WHERE id=?', now(), l.id); if (!l.views) { const c = db.get('SELECT name FROM companies WHERE id=?', l.company_id); core.act(l.company_id, null, 'system', `فتحوا الملف: ${l.name}`); core.notify(l.user_id, `${c.name} فتحوا "${l.name}"`, `#/c/${l.company_id}`); core.fire('doc_opened', { company_id: l.company_id }); } });
      return send(res, row('files', l.file_id), true);
    }
    const u = db.get('SELECT * FROM users WHERE ics=? AND active=1', m[2]); if (!u) return html(404, pages.missing());
    const t = U.day(); res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store' });
    res.end(pages.ics(events(u, U.addDays(t, -14), U.addDays(t, 90)).filter((x) => x.type === 'task' && !x.done_at), env.PUBLIC_URL || ''));
  }

  /* ---------- API for other programs ---------- */
  on('GET', '/tokens', ({ user }) => { need(user, 'settings'); return db.all('SELECT t.id,t.name,t.last_used,t.at,u.name who FROM tokens t JOIN users u ON u.id=t.user_id ORDER BY t.id DESC'); });
  on('POST', '/tokens', ({ body, user }) => { need(user, 'settings'); const t = 'dsk_' + U.token(24); db.insert('tokens', { user_id: user.id, name: must(body.name, 'اكتب اسم البرنامج'), hash: U.sha(t), at: now() }); core.audit(user.id, `عمل كود ربط: ${str(body.name)}`); return { token: t }; });
  on('DELETE', '/tokens/:id', ({ p, user }) => { need(user, 'settings'); db.run('DELETE FROM tokens WHERE id=?', Number(p.id)); return { ok: 1 }; });
  const byToken = (t) => { const k = db.get('SELECT t.id tid,u.* FROM tokens t JOIN users u ON u.id=t.user_id WHERE t.hash=? AND u.active=1', U.sha(t)); if (k) db.update('tokens', k.tid, { last_used: now() }); return k || null; };
  const OPEN = [['GET', /^\/api\/(companies|deals|tasks|quotes|customers|reports|forecast|widget)$/], ['GET', /^\/api\/(companies|deals)\/\d+$/], ['POST', /^\/api\/(companies|deals|tasks|quotes|payments|contracts)$/], ['POST', /^\/api\/companies\/\d+\/(log|contacts|tag|sequence)$/], ['PATCH', /^\/api\/(companies|deals|tasks|payments)\/\d+$/]];
  const openApi = (m, p) => OPEN.some((o) => o[0] === m && o[1].test(p));

  return { saveSettings, toTrash, restore, companyExtra, today, pub, byToken, open: openApi };
};
