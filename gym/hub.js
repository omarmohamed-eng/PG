// v6: الشكاوى، نظام التنبيهات (حملات + قواعد تلقائية + عروض)، فريق المدربين، مهام المدرب،
// البرامج الجاهزة، العادات اليومية والمكملات، زحمة الصالة، تاريخ القوة، الموسيقى، وتفضيلات العضو
const { PROGRAMS } = require('./public/programs');

const RULES = {
  end7: { title: 'اشتراكك هيخلص بعد أسبوع', body: 'جدّد بدري وخليك مكمّل على نفس الحماس 💪' },
  end1: { title: 'بكرة آخر يوم في اشتراكك', body: 'جدّد من التطبيق بضغطة عشان تمرينك ما يقفش' },
  expired: { title: 'وحشتنا! اشتراكك خلص من 3 أيام', body: 'ارجع النهارده، وعندنا عرض مخصوص ليك' },
  absent: { title: 'بقالك أسبوع ما جيتش', body: 'تمرين خفيف النهارده يرجّعك على الطريق' },
  welcome: { title: 'أهلاً بيك في الصالة 🎉', body: 'اختار برنامج جاهز، واكتب طولك ووزنك عشان نعملك نظام أكل' },
};
const SEGMENTS = ['all', 'active', 'ending', 'expired', 'absent', 'new', 'women', 'men', 'coach', 'birthday'];
const CATS = ['offers', 'gym', 'coach'];
const HABITS = [
  { key: 'sleep', ar: 'النوم', en: 'Sleep', icon: 'moon', unit: 'h', goal: 8, kind: 'num' },
  { key: 'steps', ar: 'الخطوات', en: 'Steps', icon: 'footprints', unit: 'k', goal: 8, kind: 'num' },
  { key: 'stretch', ar: 'إطالة 10 دقايق', en: '10 min stretch', icon: 'person-standing', kind: 'check' },
  { key: 'nosugar', ar: 'من غير سكر', en: 'No sugar', icon: 'cookie', kind: 'check' },
  { key: 'creatine', ar: 'كرياتين', en: 'Creatine', icon: 'pill', kind: 'check', supp: true },
  { key: 'whey', ar: 'واي بروتين', en: 'Whey protein', icon: 'cup-soda', kind: 'check', supp: true },
  { key: 'vitd', ar: 'فيتامين د', en: 'Vitamin D', icon: 'sun', kind: 'check', supp: true },
  { key: 'omega', ar: 'أوميجا 3', en: 'Omega 3', icon: 'fish', kind: 'check', supp: true },
  { key: 'multi', ar: 'ملتي فيتامين', en: 'Multivitamin', icon: 'pill', kind: 'check', supp: true },
  { key: 'magnesium', ar: 'ماغنسيوم', en: 'Magnesium', icon: 'pill', kind: 'check', supp: true },
];
const DEFAULT_HABITS = ['sleep', 'steps', 'stretch', 'creatine'];
const musicOk = (u) => /^https:\/\/(open\.spotify\.com|(www\.|m\.|music\.)?youtube\.com|youtu\.be|play\.anghami\.com|soundcloud\.com)\//.test(u);

module.exports = function hub(app, h) {
  const { db, q, auth, memberFor, HttpError, bad, text, today, isDay, notify, nutri } = h;
  const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const full = (u) => u.role === 'owner' && u.perm !== 'reception';
  const ownersOf = (g) => q("SELECT id FROM users WHERE gym_id = ? AND role = 'owner' AND active = 1 AND perm <> 'reception'").all(g).map((r) => r.id);
  const photoOf = (v) => {
    if (!v) return null;
    const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(v));
    if (!m) throw bad('الصورة غير صالحة');
    const b = Buffer.from(m[2], 'base64');
    if (b.length > 1.5e6) throw bad('الصورة كبيرة');
    return b;
  };

  // ---------- توصيل تنبيه للعضو مع احترام اختياراته ----------
  const deliver = (g, uid, title, body, link, icon, key, cat, campaign) => {
    if (cat && CATS.includes(cat)) {
      const off = q('SELECT notif_off FROM users WHERE id = ?').get(uid)?.notif_off || '';
      if (off.split(',').includes(cat)) return 0;
    }
    return q('INSERT OR IGNORE INTO notifications (gym_id, user_id, icon, title, body, link, key, cat, campaign_id) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(g, uid, icon, title, body, link, key, cat || '', campaign || null).changes;
  };

  // ---------- مين يدخل في كل شريحة ----------
  function segment(g, seg, days, coachId) {
    const t = today(), d = Math.max(1, Math.min(90, Number(days) || 7));
    const last = `(SELECT MAX(end_date) FROM subscriptions s WHERE s.member_id = u.id)`;
    let where = '1';
    const args = [];
    if (seg === 'active') { where = `${last} >= ?`; args.push(t); }
    else if (seg === 'ending') { where = `${last} BETWEEN ? AND ?`; args.push(t, addDays(t, d)); }
    else if (seg === 'expired') { where = `${last} < ? AND ${last} >= ?`; args.push(t, addDays(t, -Math.max(d, 30))); }
    else if (seg === 'absent') { where = `${last} >= ? AND NOT EXISTS (SELECT 1 FROM checkins c WHERE c.member_id = u.id AND c.day >= ?)`; args.push(t, addDays(t, -d)); }
    else if (seg === 'new') { where = `date(u.created_at) >= ?`; args.push(addDays(t, -30)); }
    else if (seg === 'women') where = `u.gender = 'أنثى'`;
    else if (seg === 'men') where = `COALESCE(u.gender,'') <> 'أنثى'`;
    else if (seg === 'birthday') { where = `substr(u.birthday,6,2) = ?`; args.push(t.slice(5, 7)); }
    else if (seg === 'coach') { where = `u.coach_id = ?`; args.push(Number(days) || 0); }
    const extra = coachId ? ' AND u.coach_id = ' + Number(coachId) : '';
    return q(`SELECT u.id FROM users u WHERE u.gym_id = ? AND u.role = 'member' AND u.active = 1 AND ${where}${extra}`).all(g, ...args).map((r) => r.id);
  }

  // ---------- العروض والخدمات ----------
  const offerView = (o) => o && { ...o, wants: q('SELECT COUNT(*) n FROM offer_requests WHERE offer_id = ?').get(o.id).n };
  app.get('/api/offers', auth(), (req, res) => {
    const u = req.user, t = today();
    if (u.role === 'member') {
      const rows = q("SELECT id, kind, title, body, price, old_price, code, photo, until FROM offers WHERE gym_id = ? AND active = 1 AND (until IS NULL OR until >= ?) ORDER BY id DESC").all(u.gym_id, t);
      const mine = new Set(q('SELECT offer_id FROM offer_requests WHERE member_id = ?').all(u.id).map((r) => r.offer_id));
      return res.json(rows.map((o) => ({ ...o, wanted: mine.has(o.id) })));
    }
    const offers = q('SELECT * FROM offers WHERE gym_id = ? AND active = 1 ORDER BY id DESC').all(u.gym_id).map(offerView);
    const requests = u.role === 'owner' ? q(`SELECT r.id, r.status, r.created_at, r.offer_id, o.title, u.id member_id, u.name, u.phone, u.photo_v FROM offer_requests r
      JOIN offers o ON o.id = r.offer_id JOIN users u ON u.id = r.member_id WHERE r.gym_id = ? ORDER BY r.status = 'done', r.id DESC LIMIT 100`).all(u.gym_id) : [];
    res.json({ offers, requests });
  });
  const cleanOffer = (b) => {
    const title = text(b.title, 80);
    if (!title) throw bad('اكتب اسم العرض');
    const num = (v) => (v === '' || v == null || !(Number(v) >= 0) ? null : Math.round(Number(v) * 100) / 100);
    return { kind: b.kind === 'service' ? 'service' : 'offer', title, body: text(b.body, 500), price: num(b.price), old_price: num(b.old_price),
      code: text(b.code, 30).toUpperCase(), photo: ['gym', 'hall', 'food', 'food2', 'yoga', 'group', 'cardio', 'arms', 'legs', 'core', 'chest', 'back', 'cross', 'shoulders'].includes(b.photo) ? b.photo : 'gym',
      until: isDay(b.until) ? b.until : null };
  };
  app.post('/api/offers', auth('owner'), (req, res) => {
    const o = cleanOffer(req.body || {});
    const id = q('INSERT INTO offers (gym_id, kind, title, body, price, old_price, code, photo, until) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(req.user.gym_id, o.kind, o.title, o.body, o.price, o.old_price, o.code, o.photo, o.until).lastInsertRowid;
    res.json({ id: Number(id) });
  });
  app.put('/api/offers/:id', auth('owner'), (req, res) => {
    const o = cleanOffer(req.body || {});
    const r = q('UPDATE offers SET kind=?, title=?, body=?, price=?, old_price=?, code=?, photo=?, until=? WHERE id = ? AND gym_id = ?')
      .run(o.kind, o.title, o.body, o.price, o.old_price, o.code, o.photo, o.until, Number(req.params.id), req.user.gym_id);
    if (!r.changes) throw new HttpError(404, 'غير موجود');
    res.json({ ok: true });
  });
  app.delete('/api/offers/:id', auth('owner'), (req, res) => { q('UPDATE offers SET active = 0 WHERE id = ? AND gym_id = ?').run(Number(req.params.id), req.user.gym_id); res.json({ ok: true }); });
  app.post('/api/offers/:id/want', auth('member'), (req, res) => {
    const u = req.user, o = q('SELECT * FROM offers WHERE id = ? AND gym_id = ? AND active = 1').get(Number(req.params.id), u.gym_id);
    if (!o) throw new HttpError(404, 'العرض خلص');
    const r = q('INSERT OR IGNORE INTO offer_requests (gym_id, offer_id, member_id) VALUES (?,?,?)').run(u.gym_id, o.id, u.id);
    if (r.changes) notify(u.gym_id, ownersOf(u.gym_id), 'عضو مهتم بعرض: ' + o.title, u.name, '#/offers', 'tag', 'want-' + o.id + '-' + u.id);
    res.json({ ok: true });
  });
  app.post('/api/offer-requests/:id/done', auth('owner'), (req, res) => {
    q("UPDATE offer_requests SET status = 'done' WHERE id = ? AND gym_id = ?").run(Number(req.params.id), req.user.gym_id);
    res.json({ ok: true });
  });

  // ---------- الحملات: تنبيه لشريحة، فوراً أو في ميعاد ----------
  function sendCampaign(c) {
    const by = q('SELECT role FROM users WHERE id = ?').get(c.by_user);
    const ids = segment(c.gym_id, c.segment, c.days, by?.role === 'coach' ? c.by_user : null);
    const offer = c.offer_id ? q('SELECT id FROM offers WHERE id = ?').get(c.offer_id) : null;
    const cat = by?.role === 'coach' ? 'coach' : offer ? 'offers' : 'gym';
    let n = 0;
    for (const id of ids) n += deliver(c.gym_id, id, c.title, c.body, offer ? '#/offers' : '#/inbox', by?.role === 'coach' ? 'dumbbell' : offer ? 'tag' : 'megaphone', 'camp-' + c.id, cat, c.id);
    q("UPDATE campaigns SET sent_at = datetime('now'), sent = ? WHERE id = ?").run(n, c.id);
    return n;
  }
  function dueCampaigns() {
    for (const c of q("SELECT * FROM campaigns WHERE sent_at IS NULL AND send_at IS NOT NULL AND send_at <= strftime('%Y-%m-%dT%H:%M', 'now', '+3 hours')").all()) sendCampaign(c);
  }
  app.get('/api/campaigns', auth('owner', 'coach'), (req, res) => {
    dueCampaigns();
    const u = req.user;
    const rows = q(`SELECT c.*, u.name by_name, (SELECT COUNT(*) FROM notifications n WHERE n.campaign_id = c.id AND n.read = 1) reads FROM campaigns c JOIN users u ON u.id = c.by_user
      WHERE c.gym_id = ? ${u.role === 'coach' ? 'AND c.by_user = ' + u.id : ''} ORDER BY c.id DESC LIMIT 50`).all(u.gym_id);
    res.json(rows);
  });
  app.post('/api/campaigns/preview', auth('owner', 'coach'), (req, res) => {
    const b = req.body || {};
    if (!SEGMENTS.includes(b.segment)) throw bad('اختار مين هيوصله التنبيه');
    res.json({ count: segment(req.user.gym_id, b.segment, b.days, req.user.role === 'coach' ? req.user.id : null).length });
  });
  app.post('/api/campaigns', auth('owner', 'coach'), (req, res) => {
    const u = req.user, b = req.body || {};
    if (u.role === 'owner' && u.perm === 'reception') throw new HttpError(403, 'غير مسموح');
    const title = text(b.title, 80);
    if (!title) throw bad('اكتب عنوان التنبيه');
    if (!SEGMENTS.includes(b.segment)) throw bad('اختار مين هيوصله التنبيه');
    if (u.role === 'coach' && !['all', 'absent', 'ending', 'active'].includes(b.segment)) throw bad('اختار من متدربينك');
    const offer = b.offer_id && u.role === 'owner' ? q('SELECT id FROM offers WHERE id = ? AND gym_id = ?').get(Number(b.offer_id), u.gym_id) : null;
    const sendAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(b.send_at || '') ? b.send_at : null;
    const id = Number(q('INSERT INTO campaigns (gym_id, by_user, title, body, segment, days, offer_id, send_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(u.gym_id, u.id, title, text(b.body, 400), b.segment, Number(b.days) || null, offer?.id || null, sendAt).lastInsertRowid);
    const c = q('SELECT * FROM campaigns WHERE id = ?').get(id);
    const sent = sendAt ? null : sendCampaign(c);
    res.json({ id, sent, scheduled: !!sendAt });
  });
  app.delete('/api/campaigns/:id', auth('owner', 'coach'), (req, res) => {
    q('DELETE FROM campaigns WHERE id = ? AND gym_id = ? AND sent_at IS NULL AND (by_user = ? OR ? = \'owner\')').run(Number(req.params.id), req.user.gym_id, req.user.id, req.user.role);
    res.json({ ok: true });
  });

  // ---------- القواعد التلقائية ----------
  const rulesOf = (g) => Object.entries(RULES).map(([key, d]) => {
    const r = q('SELECT * FROM auto_rules WHERE gym_id = ? AND key = ?').get(g, key);
    return { key, on: r ? !!r.on_ : true, title: r?.title || d.title, body: r ? r.body : d.body, offer_id: r?.offer_id || null };
  });
  function runRules(g, onlyMember) {
    const t = today(), rules = rulesOf(g).filter((r) => r.on);
    if (!rules.length) return;
    const mem = onlyMember ? ' AND u.id = ' + Number(onlyMember) : '';
    const members = q(`SELECT u.id, u.created_at, (SELECT MAX(end_date) FROM subscriptions s WHERE s.member_id = u.id) last_end,
      (SELECT MAX(day) FROM checkins c WHERE c.member_id = u.id) last_visit FROM users u WHERE u.gym_id = ? AND u.role = 'member' AND u.active = 1${mem}`).all(g);
    for (const r of rules) {
      const link = r.offer_id ? '#/offers' : r.key.startsWith('end') || r.key === 'expired' ? '#/plan' : r.key === 'welcome' ? '#/programs' : '#/quick';
      const icon = r.offer_id ? 'tag' : r.key === 'welcome' ? 'sparkles' : r.key === 'absent' ? 'heart' : 'alarm-clock';
      for (const m of members) {
        let hit = false, k = '';
        if (r.key === 'end7') { hit = m.last_end === addDays(t, 7); k = m.last_end; }
        else if (r.key === 'end1') { hit = m.last_end === addDays(t, 1); k = m.last_end; }
        else if (r.key === 'expired') { hit = m.last_end === addDays(t, -3); k = m.last_end; }
        else if (r.key === 'absent') { hit = m.last_end >= t && !!m.last_visit && m.last_visit === addDays(t, -7); k = m.last_visit; }
        else if (r.key === 'welcome') { hit = m.created_at.slice(0, 10) >= addDays(t, -2); k = 'once'; }
        if (hit) deliver(g, m.id, r.title, r.body, link, icon, `rule-${r.key}-${k}`, r.offer_id ? 'offers' : 'gym');
      }
    }
  }
  app.get('/api/rules', auth('owner'), (req, res) => res.json(rulesOf(req.user.gym_id)));
  app.put('/api/rules/:key', auth('owner'), (req, res) => {
    const key = req.params.key, d = RULES[key];
    if (!d || !full(req.user)) throw new HttpError(404, 'غير موجود');
    const b = req.body || {}, offer = b.offer_id ? q('SELECT id FROM offers WHERE id = ? AND gym_id = ?').get(Number(b.offer_id), req.user.gym_id) : null;
    q(`INSERT INTO auto_rules (gym_id, key, on_, title, body, offer_id) VALUES (?,?,?,?,?,?)
       ON CONFLICT (gym_id, key) DO UPDATE SET on_ = excluded.on_, title = excluded.title, body = excluded.body, offer_id = excluded.offer_id`)
      .run(req.user.gym_id, key, b.on === false ? 0 : 1, text(b.title, 80) || d.title, b.body == null ? d.body : text(b.body, 300), offer?.id || null);
    res.json({ ok: true });
  });
  // كل 10 دقايق: الحملات المتأجلة والقواعد
  const tick = () => { try { dueCampaigns(); for (const g of q('SELECT id FROM gyms').all()) runRules(g.id); } catch (e) { console.error('hub tick', e.message); } };
  const timer = setInterval(tick, 10 * 60e3); timer.unref?.();
  setTimeout(tick, 5e3).unref?.();
  // العضو لما يفتح التنبيهات نشغّل قواعده هو بس
  app.locals.onNotifs = (u) => { if (u.role === 'member') runRules(u.gym_id, u.id); else dueCampaigns(); };

  // ---------- تفضيلات التنبيهات ----------
  app.get('/api/me/prefs', auth(), (req, res) => {
    const u = q('SELECT notif_off, home, habits FROM users WHERE id = ?').get(req.user.id);
    res.json({ notif_off: u.notif_off ? u.notif_off.split(',') : [], home: u.home ? JSON.parse(u.home) : null, habits: u.habits ? u.habits.split(',') : DEFAULT_HABITS });
  });
  app.put('/api/me/prefs', auth(), (req, res) => {
    const b = req.body || {};
    if (Array.isArray(b.notif_off)) q('UPDATE users SET notif_off = ? WHERE id = ?').run(b.notif_off.filter((c) => CATS.includes(c)).join(','), req.user.id);
    if (b.home && typeof b.home === 'object') {
      const home = { hide: (Array.isArray(b.home.hide) ? b.home.hide : []).map((x) => text(x, 20)).slice(0, 20), goals: (Array.isArray(b.home.goals) ? b.home.goals : []).map((x) => text(x, 20)).slice(0, 6) };
      q('UPDATE users SET home = ? WHERE id = ?').run(JSON.stringify(home), req.user.id);
    }
    if (Array.isArray(b.habits)) q('UPDATE users SET habits = ? WHERE id = ?').run(b.habits.filter((k) => HABITS.some((x) => x.key === k)).join(','), req.user.id);
    res.json({ ok: true });
  });

  // ---------- الشكاوى: بتروح للمالك بس ----------
  app.get('/api/complaints/targets', auth('member'), (req, res) => {
    res.json({ coaches: q("SELECT id, name FROM users WHERE gym_id = ? AND role = 'coach' AND active = 1 ORDER BY name").all(req.user.gym_id) });
  });
  app.post('/api/complaints', auth('member'), (req, res) => {
    const u = req.user, b = req.body || {};
    const about = ['coach', 'member', 'place', 'staff', 'other'].includes(b.about) ? b.about : 'other';
    const body = text(b.body, 1500);
    if (body.length < 5) throw bad('اكتب تفاصيل الملاحظة');
    let target = null, tname = text(b.target_name, 60);
    if (about === 'coach') { target = q("SELECT id, name FROM users WHERE id = ? AND gym_id = ? AND role = 'coach'").get(Number(b.target_id), u.gym_id); if (!target) throw bad('اختار المدرب'); tname = target.name; }
    const id = Number(q('INSERT INTO complaints (gym_id, member_id, about, target_id, target_name, body, photo) VALUES (?,?,?,?,?,?,?)')
      .run(u.gym_id, u.id, about, target?.id || null, tname, body, photoOf(b.photo)).lastInsertRowid);
    notify(u.gym_id, ownersOf(u.gym_id), 'شكوى جديدة', `${u.name}${tname ? ' · ' + tname : ''}`, '#/complaints', 'flag', 'cmp-' + id);
    res.json({ id });
  });
  app.get('/api/complaints', auth('owner', 'member'), (req, res) => {
    const u = req.user;
    if (u.role === 'member') return res.json(q('SELECT id, about, target_name, body, status, reply, created_at, updated_at, photo IS NOT NULL has_photo FROM complaints WHERE member_id = ? ORDER BY id DESC').all(u.id));
    if (!full(u)) throw new HttpError(403, 'غير مسموح');
    res.json(q(`SELECT c.id, c.about, c.target_id, c.target_name, c.body, c.status, c.reply, c.created_at, c.updated_at, c.photo IS NOT NULL has_photo, m.id member_id, m.name, m.phone, m.photo_v
      FROM complaints c JOIN users m ON m.id = c.member_id WHERE c.gym_id = ? ORDER BY c.status = 'closed', c.id DESC LIMIT 200`).all(u.gym_id));
  });
  app.put('/api/complaints/:id', auth('owner'), (req, res) => {
    if (!full(req.user)) throw new HttpError(403, 'غير مسموح');
    const c = q('SELECT * FROM complaints WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.user.gym_id);
    if (!c) throw new HttpError(404, 'غير موجود');
    const status = ['new', 'working', 'closed'].includes(req.body?.status) ? req.body.status : c.status, reply = req.body?.reply != null ? text(req.body.reply, 1000) : c.reply;
    q("UPDATE complaints SET status = ?, reply = ?, updated_at = datetime('now') WHERE id = ?").run(status, reply, c.id);
    if (reply && reply !== c.reply) notify(c.gym_id, c.member_id, 'الإدارة ردّت على ملاحظتك', reply.slice(0, 80), '#/complaints', 'flag', 'cmpr-' + c.id + '-' + Date.now());
    res.json({ ok: true });
  });
  app.get('/api/complaint-photo/:id', auth('owner', 'member'), (req, res) => {
    const c = q('SELECT member_id, gym_id, photo FROM complaints WHERE id = ?').get(Number(req.params.id));
    if (!c || !c.photo || c.gym_id !== req.user.gym_id || (req.user.role === 'member' && c.member_id !== req.user.id) || (req.user.role === 'owner' && !full(req.user))) throw new HttpError(404, 'غير موجود');
    res.set('Content-Type', 'image/jpeg').send(Buffer.from(c.photo));
  });

  // ---------- فريق المدربين: كل مدرب ومتدربينه وأداؤه ----------
  app.get('/api/team', auth('owner'), (req, res) => {
    const g = req.user.gym_id, t = today(), from = addDays(t, -30);
    const members = q(`SELECT u.id, u.name, u.photo_v, u.coach_id, u.gender, (SELECT MAX(end_date) FROM subscriptions s WHERE s.member_id = u.id) end_date,
      (SELECT MAX(day) FROM checkins c WHERE c.member_id = u.id) last_visit, (SELECT COUNT(*) FROM checkins c WHERE c.member_id = u.id AND c.day >= ?) visits30
      FROM users u WHERE u.gym_id = ? AND u.role = 'member' AND u.active = 1 ORDER BY u.name`).all(from, g);
    const coaches = q("SELECT id, name, photo_v, specialty, phone FROM users WHERE gym_id = ? AND role = 'coach' AND active = 1 ORDER BY name").all(g).map((c) => {
      const mine = members.filter((m) => m.coach_id === c.id);
      const rating = q('SELECT ROUND(AVG(stars),1) avg, COUNT(*) n FROM coach_ratings WHERE coach_id = ?').get(c.id);
      // متوسط وقت الرد: أول رد من المدرب بعد رسالة المتدرب
      const gaps = q(`SELECT (julianday((SELECT MIN(r.created_at) FROM messages r WHERE r.from_id = ? AND r.to_id = m.from_id AND r.id > m.id)) - julianday(m.created_at)) * 1440 g
        FROM messages m WHERE m.to_id = ? AND m.created_at >= ?`).all(c.id, c.id, from).map((r) => r.g).filter((x) => x != null);
      return { ...c, members: mine.map((m) => ({ ...m, unread: q('SELECT COUNT(*) n FROM messages WHERE from_id = ? AND to_id = ? AND read = 0').get(m.id, c.id).n,
        msgs: q('SELECT COUNT(*) n FROM messages WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)').get(m.id, c.id, c.id, m.id).n })),
        stats: { members: mine.length, active: mine.filter((m) => m.end_date >= t).length, visits: mine.length ? Math.round(mine.reduce((a, m) => a + m.visits30, 0) / mine.length * 10) / 10 : 0,
          rating: rating.avg, ratings: rating.n, complaints: q("SELECT COUNT(*) n FROM complaints WHERE target_id = ? AND about = 'coach' AND created_at >= ?").get(c.id, from).n,
          reply_min: gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null,
          sessions: q('SELECT COUNT(*) n FROM workout_sessions w JOIN users u ON u.id = w.member_id WHERE u.coach_id = ? AND w.day >= ?').get(c.id, from).n } };
    });
    res.json({ coaches, unassigned: members.filter((m) => !m.coach_id) });
  });
  // المالك يراجع محادثة مدرب مع متدرب (قراءة بس)
  app.get('/api/team/chat/:coach/:member', auth('owner'), (req, res) => {
    if (!full(req.user)) throw new HttpError(403, 'غير مسموح');
    const g = req.user.gym_id;
    const c = q("SELECT id, name FROM users WHERE id = ? AND gym_id = ? AND role = 'coach'").get(Number(req.params.coach), g);
    const m = q("SELECT id, name FROM users WHERE id = ? AND gym_id = ? AND role = 'member'").get(Number(req.params.member), g);
    if (!c || !m) throw new HttpError(404, 'غير موجود');
    res.json({ coach: c, member: m, messages: q('SELECT id, from_id, body, photo IS NOT NULL has_photo, audio IS NOT NULL has_audio, audio_ms, created_at FROM messages WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?) ORDER BY id DESC LIMIT 200').all(c.id, m.id, m.id, c.id).reverse() });
  });

  // ---------- مهام المدرب النهارده ----------
  app.get('/api/coach/tasks', auth('coach'), (req, res) => {
    const u = req.user, t = today(), out = [];
    const mine = q(`SELECT u.id, u.name, u.photo_v, u.created_at, (SELECT MAX(end_date) FROM subscriptions s WHERE s.member_id = u.id) end_date,
      (SELECT MAX(day) FROM checkins c WHERE c.member_id = u.id) last_visit FROM users u WHERE u.coach_id = ? AND u.active = 1 AND u.role = 'member'`).all(u.id);
    for (const m of mine) {
      const unread = q('SELECT COUNT(*) n FROM messages WHERE from_id = ? AND to_id = ? AND read = 0').get(m.id, u.id).n;
      if (unread) out.push({ kind: 'chat', pri: 0, icon: 'message-circle', member: m, ar: `رد على ${m.name}`, en: `Reply to ${m.name}`, n: unread, link: '#/chat/' + m.id });
      if (m.created_at.slice(0, 10) >= addDays(t, -7) && !q('SELECT 1 FROM workouts WHERE member_id = ?').get(m.id)) out.push({ kind: 'new', pri: 1, icon: 'user-plus', member: m, ar: `اكتب برنامج لـ ${m.name}`, en: `Write a plan for ${m.name}`, link: '#/member/' + m.id });
      if (m.end_date >= t && m.last_visit && m.last_visit <= addDays(t, -5)) out.push({ kind: 'absent', pri: 2, icon: 'user-x', member: m, ar: `اطمن على ${m.name}`, en: `Check in on ${m.name}`, days: Math.round((Date.parse(t) - Date.parse(m.last_visit)) / 864e5), link: '#/chat/' + m.id });
      if (!q('SELECT 1 FROM body_profiles WHERE member_id = ?').get(m.id)) out.push({ kind: 'diet', pri: 3, icon: 'salad', member: m, ar: `كمّل بيانات أكل ${m.name}`, en: `Set up ${m.name}'s nutrition`, link: '#/member/' + m.id });
      if (m.end_date >= t && m.end_date <= addDays(t, 3)) out.push({ kind: 'ending', pri: 4, icon: 'alarm-clock', member: m, ar: `شجّع ${m.name} يجدد`, en: `Encourage ${m.name} to renew`, link: '#/chat/' + m.id });
    }
    const prs = q(`SELECT s.member_id, s.exercise, MAX(s.weight) w FROM workout_sets s JOIN users u ON u.id = s.member_id WHERE u.coach_id = ? AND s.day = ? GROUP BY s.member_id, s.exercise
      HAVING w > COALESCE((SELECT MAX(x.weight) FROM workout_sets x WHERE x.member_id = s.member_id AND x.exercise = s.exercise AND x.day < ?), 0) AND w > 0`).all(u.id, t, t);
    for (const p of prs) { const m = mine.find((x) => x.id === p.member_id); if (m) out.push({ kind: 'pr', pri: 5, icon: 'trophy', member: m, ar: `باركله على رقم ${p.exercise}`, en: `Congratulate on ${p.exercise} PR`, w: p.w, link: '#/chat/' + m.id }); }
    res.json(out.sort((a, b) => a.pri - b.pri).map(({ member, ...x }) => ({ ...x, member_id: member.id, name: member.name, photo_v: member.photo_v })));
  });

  // ---------- البرامج الجاهزة ----------
  app.get('/api/programs', auth('member'), (req, res) => {
    const e = q('SELECT * FROM program_enroll WHERE member_id = ?').get(req.user.id);
    const counts = Object.fromEntries(q('SELECT program, COUNT(*) n FROM program_enroll p JOIN users u ON u.id = p.member_id WHERE u.gym_id = ? GROUP BY program').all(req.user.gym_id).map((r) => [r.program, r.n]));
    res.json({ current: e ? { ...e, week: Math.floor((Date.parse(today()) - Date.parse(e.start_day)) / (7 * 864e5)) + 1 } : null, counts });
  });
  app.post('/api/programs/:key', auth('member'), (req, res) => {
    const u = req.user, p = PROGRAMS.find((x) => x.key === req.params.key);
    if (!p) throw new HttpError(404, 'البرنامج غير موجود');
    db.exec('BEGIN');
    try {
      q("DELETE FROM workouts WHERE member_id = ? AND program <> ''").run(u.id);
      const ins = q('INSERT INTO workouts (gym_id, member_id, coach_id, title, day, exercises, focus, program) VALUES (?,?,?,?,?,?,?,?)');
      for (const [day, ar, , ex] of p.days) ins.run(u.gym_id, u.id, u.coach_id || null, ar, day, JSON.stringify(ex.map(([name, sets, reps]) => ({ name, sets: String(sets), reps, weight: '' }))), p.img === 'gym' || p.img === 'hall' ? '' : p.img, p.key);
      q('INSERT INTO program_enroll (member_id, program, start_day) VALUES (?,?,?) ON CONFLICT(member_id) DO UPDATE SET program = excluded.program, start_day = excluded.start_day').run(u.id, p.key, today());
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    if (u.coach_id) notify(u.gym_id, u.coach_id, `${u.name} بدأ برنامج ${p.ar}`, '', '#/member/' + u.id, 'dumbbell', 'prog-' + u.id + '-' + p.key + '-' + today());
    res.json({ ok: true, days: p.days.length });
  });
  app.delete('/api/programs', auth('member'), (req, res) => {
    q("DELETE FROM workouts WHERE member_id = ? AND program <> ''").run(req.user.id);
    q('DELETE FROM program_enroll WHERE member_id = ?').run(req.user.id);
    res.json({ ok: true });
  });

  // ---------- العادات اليومية والمكملات ----------
  const habitsView = (m, day) => {
    const keys = (q('SELECT habits FROM users WHERE id = ?').get(m.id)?.habits || DEFAULT_HABITS.join(',')).split(',').filter(Boolean);
    const vals = Object.fromEntries(q('SELECT key, value FROM habit_logs WHERE member_id = ? AND day = ?').all(m.id, day).map((r) => [r.key, r.value]));
    const from = addDays(day, -6);
    const week = q('SELECT day, key, value FROM habit_logs WHERE member_id = ? AND day BETWEEN ? AND ?').all(m.id, from, day);
    return { day, keys, all: HABITS, values: vals, week };
  };
  app.get('/api/member/habits', auth('member'), (req, res) => res.json(habitsView(req.user, isDay(req.query.day) ? req.query.day : today())));
  app.get('/api/members/:id/habits', auth('owner', 'coach'), (req, res) => res.json(habitsView(memberFor(req, req.params.id), today())));
  app.post('/api/member/habits', auth('member'), (req, res) => {
    const b = req.body || {}, h = HABITS.find((x) => x.key === b.key), day = isDay(b.day) && b.day <= today() ? b.day : today();
    if (!h) throw bad('العادة غير موجودة');
    const v = h.kind === 'num' ? Math.max(0, Math.min(h.key === 'sleep' ? 16 : 60, Number(b.value) || 0)) : (b.value ? 1 : 0);
    if (!v) q('DELETE FROM habit_logs WHERE member_id = ? AND day = ? AND key = ?').run(req.user.id, day, h.key);
    else q('INSERT INTO habit_logs (member_id, day, key, value) VALUES (?,?,?,?) ON CONFLICT(member_id, day, key) DO UPDATE SET value = excluded.value').run(req.user.id, day, h.key, v);
    res.json(habitsView(req.user, day));
  });

  // ---------- زحمة الصالة دلوقتي وأحسن وقت تيجي فيه ----------
  app.get('/api/crowd', auth(), (req, res) => {
    const g = req.user.gym_id, t = today();
    const now = q("SELECT COUNT(*) n FROM checkins WHERE gym_id = ? AND day = ? AND at >= datetime('now', '-90 minutes')").get(g, t).n;
    const dow = new Date(t + 'T12:00:00Z').getUTCDay();
    const rows = q(`SELECT CAST(strftime('%H', at, '+3 hours') AS INTEGER) h, COUNT(*) n FROM checkins WHERE gym_id = ? AND day >= ? AND day < ?
      AND CAST(strftime('%w', day) AS INTEGER) = ? GROUP BY h`).all(g, addDays(t, -28), t, dow);
    const hours = Array.from({ length: 18 }, (_, i) => { const h = i + 6, r = rows.find((x) => x.h === h); return { h, avg: r ? Math.round((r.n / 4) * 10) / 10 : 0 }; });
    const peak = Math.max(1, ...hours.map((x) => x.avg));
    const hourNow = (new Date().getUTCHours() + 3) % 24;
    const expect = hours.find((x) => x.h === hourNow)?.avg || 0;
    const score = Math.max(now, expect) / Math.max(peak, 12);
    const best = hours.filter((x) => x.h > hourNow && x.h <= 23).sort((a, b) => a.avg - b.avg).slice(0, 3).map((x) => x.h).sort((a, b) => a - b);
    res.json({ now, level: score < 0.35 ? 'low' : score < 0.7 ? 'mid' : 'high', hours, peak, best, hour: hourNow });
  });

  // ---------- تاريخ القوة في تمرين معين ----------
  const strength = (mid, name) => q(`SELECT day, MAX(weight) weight, MAX(weight * (1 + reps / 30.0)) e1rm, SUM(weight * reps) volume, COUNT(*) sets
    FROM workout_sets WHERE member_id = ? AND exercise = ? AND weight > 0 GROUP BY day ORDER BY day DESC LIMIT 30`).all(mid, name).reverse()
    .map((r) => ({ ...r, e1rm: Math.round(r.e1rm * 10) / 10 }));
  app.get('/api/member/strength', auth('member'), (req, res) => {
    const name = text(req.query.name, 80);
    res.json({ name, points: name ? strength(req.user.id, name) : [], exercises: q('SELECT exercise, COUNT(DISTINCT day) days, MAX(weight) best FROM workout_sets WHERE member_id = ? AND weight > 0 GROUP BY exercise ORDER BY days DESC LIMIT 30').all(req.user.id) });
  });
  app.get('/api/members/:id/strength', auth('owner', 'coach'), (req, res) => {
    const m = memberFor(req, req.params.id), name = text(req.query.name, 80);
    res.json({ name, points: name ? strength(m.id, name) : [], exercises: q('SELECT exercise, COUNT(DISTINCT day) days, MAX(weight) best FROM workout_sets WHERE member_id = ? AND weight > 0 GROUP BY exercise ORDER BY days DESC LIMIT 30').all(m.id) });
  });

  // ---------- صور التقدم للمقارنة ----------
  app.get('/api/member/photos', auth('member'), (req, res) => res.json(q('SELECT id, day FROM progress_photos WHERE member_id = ? ORDER BY day').all(req.user.id)));

  // ---------- الموسيقى: قايمة الصالة وقايمة المدرب ----------
  app.get('/api/music', auth(), (req, res) => {
    const u = req.user, g = q('SELECT playlist FROM gyms WHERE id = ?').get(u.gym_id).playlist;
    const coachId = u.role === 'member' ? u.coach_id : u.role === 'coach' ? u.id : null;
    const coach = coachId ? q('SELECT name, playlist FROM users WHERE id = ?').get(coachId) : null;
    res.json({ gym: g, coach: coach?.playlist || '', coach_name: coach?.name || '' });
  });
  app.put('/api/music', auth('owner', 'coach'), (req, res) => {
    const url = String(req.body?.url || '').trim();
    if (url && !musicOk(url)) throw bad('حط لينك سبوتيفاي أو يوتيوب أو أنغامي');
    if (req.user.role === 'owner') q('UPDATE gyms SET playlist = ? WHERE id = ?').run(url, req.user.gym_id);
    else q('UPDATE users SET playlist = ? WHERE id = ?').run(url, req.user.id);
    res.json({ ok: true });
  });

  // ---------- نظام الأكل: نوع النظام (عادي، بروتين عالي، كارب قليل، نباتي، رمضان) ----------
  app.put('/api/member/diet-style', auth('member'), (req, res) => {
    const st = ['balanced', 'high_protein', 'low_carb', 'vegetarian', 'ramadan'].includes(req.body?.style) ? req.body.style : 'balanced';
    if (!q('SELECT 1 FROM body_profiles WHERE member_id = ?').get(req.user.id)) throw bad('اكتب بياناتك الأول');
    q('UPDATE body_profiles SET style = ? WHERE member_id = ?').run(st, req.user.id);
    nutri.regenerate(req.user, req.user.id);
    res.json({ ok: true, style: st });
  });

  // ---------- تسجيل وصفة أو أكتر من صنف مرة واحدة (من الصوت أو الوصفات) ----------
  app.post('/api/member/food/bulk', auth('member'), (req, res) => {
    const b = req.body || {}, items = Array.isArray(b.items) ? b.items.slice(0, 15) : [];
    if (!items.length) throw bad('مفيش أصناف');
    const n = nutri.logItems(req.user, items, ['breakfast', 'lunch', 'dinner', 'snack'].includes(b.meal) ? b.meal : 'snack', b.source === 'voice' ? 'voice' : 'recipe');
    res.json({ ok: true, n });
  });

  return { segment, runRules, HABITS };
};
module.exports.PROGRAMS = PROGRAMS;
module.exports.HABITS = HABITS;
