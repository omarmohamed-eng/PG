// Clinic features from the January plan, second set: family file (122), refer a friend (128), leads (129),
// where each patient came from and what it cost (130), material batches and expiry (133), dental lab orders (135),
// licenses that expire (137), and moving patients and appointments over from an old program (143).
const db = require('./db');
const sheet = require('./sheet');

const SOURCES = ['snapchat', 'instagram', 'tiktok', 'google', 'x', 'whatsapp', 'referral', 'walkin', 'website', 'insurance', 'other'];
const LEAD_STATES = ['new', 'contacted', 'booked', 'lost'];
const LAB_STATES = ['sent', 'received', 'fitted', 'remake'];
const LICENSE_KINDS = ['doctor', 'clinic', 'device', 'other'];
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isMonth = (s) => typeof s === 'string' && /^\d{4}-\d{2}$/.test(s);

// Old programs export phones and dates in many shapes. Bring them to 05xxxxxxxx and YYYY-MM-DD, or drop them.
function normPhone(v) {
  let d = String(v || '').replace(/[^\d+]/g, '').replace(/^\+/, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('966')) d = '0' + d.slice(3);
  if (/^5\d{8}$/.test(d)) d = '0' + d;
  return /^05\d{8}$/.test(d) ? d : null;
}
function normDate(v) {
  const s = String(v || '').trim();
  if (!s) return null;
  if (/^\d{5}(\.\d+)?$/.test(s)) return sheet.serialDate(s);
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}
function normTime(v) {
  const s = String(v || '').trim();
  if (/^0?\.\d+$|^0$/.test(s)) { const min = Math.round(Number(s) * 1440); return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`; }
  const m = s.match(/^(\d{1,2}):(\d{2})\s*(ص|م|am|pm|AM|PM)?/);
  if (!m) return null;
  let h = +m[1];
  if (/م|pm/i.test(m[3] || '') && h < 12) h += 12;
  if (/ص|am/i.test(m[3] || '') && h === 12) h = 0;
  return h < 24 ? `${String(h).padStart(2, '0')}:${m[2]}` : null;
}
function normGender(v) {
  const s = String(v || '').trim().toLowerCase();
  if (['ذكر', 'm', 'male', 'رجل', 'man'].includes(s)) return 'ذكر';
  if (['أنثى', 'انثى', 'f', 'female', 'امرأة', 'woman'].includes(s)) return 'أنثى';
  return null;
}

module.exports = function growth(app, h) {
  const { auth, role, wrap, HttpError, audit, pick, updateRow, today, nowLocal, round2, assertFree, createPatient } = h;
  const own = (table, id, cid, msg = 'غير موجود') => {
    const row = db.prepare(`SELECT * FROM ${table} WHERE id=? AND clinic_id=?`).get(id, cid);
    if (!row) throw new HttpError(404, msg);
    return row;
  };
  const ownPatient = (id, cid) => own('patients', id, cid, 'المريض غير موجود');
  const balanceOf = (pid) => db.prepare("SELECT COALESCE(SUM(patient_share-paid),0) n FROM invoices WHERE patient_id=? AND status IN ('issued','partial')").get(pid).n;

  /* ---------- 122 family file ---------- */
  const headOf = (p) => (p.family_head_id ? db.prepare('SELECT * FROM patients WHERE id=? AND clinic_id=?').get(p.family_head_id, p.clinic_id) || p : p);
  function family(cid, id) {
    const head = headOf(ownPatient(id, cid));
    const rows = db.prepare('SELECT * FROM patients WHERE clinic_id=? AND (id=? OR family_head_id=?) ORDER BY (id=?) DESC, birth_date').all(cid, head.id, head.id, head.id);
    const next = db.prepare("SELECT start_at FROM appointments WHERE patient_id=? AND status IN ('booked','confirmed') AND start_at >= ? ORDER BY start_at LIMIT 1");
    const members = rows.map((m) => ({ id: m.id, name: m.name, file_no: m.file_no, phone: m.phone, gender: m.gender, birth_date: m.birth_date, relation: m.id === head.id ? 'head' : m.relation,
      balance: round2(balanceOf(m.id)), next_appt: (next.get(m.id, nowLocal()) || {}).start_at || null }));
    return { head_id: head.id, head_name: head.name, members, total_balance: round2(members.reduce((s, m) => s + m.balance, 0)) };
  }
  app.get('/api/patients/:id/family', auth, wrap((req) => family(req.user.clinic_id, req.params.id)));
  app.post('/api/patients/:id/family', auth, role('admin', 'reception', 'doctor'), wrap((req) => {
    const cid = req.user.clinic_id;
    const head = headOf(ownPatient(req.params.id, cid));
    const relation = String(req.body.relation || '').slice(0, 30) || null;
    let memberId;
    if (req.body.member_id) {
      const m = ownPatient(req.body.member_id, cid);
      if (m.id === head.id) throw new HttpError(400, 'هذا هو رب العائلة');
      if (db.prepare('SELECT 1 FROM patients WHERE family_head_id=?').get(m.id)) throw new HttpError(409, 'هذا المريض رب عائلة أخرى');
      db.prepare('UPDATE patients SET family_head_id=?, relation=? WHERE id=?').run(head.id, relation, m.id);
      memberId = m.id;
    } else {
      const n = req.body.new || {};
      const r = createPatient(cid, { name: n.name, gender: n.gender || null, birth_date: n.birth_date || null, phone: head.phone, city: head.city, source: head.source || null });
      db.prepare('UPDATE patients SET family_head_id=?, relation=? WHERE id=?').run(head.id, relation, r.id);
      memberId = r.id;
      audit(req, 'create', 'patient', r.id);
    }
    if (head.family_head_id) db.prepare('UPDATE patients SET family_head_id=NULL WHERE id=?').run(head.id);
    audit(req, 'update', 'family', head.id);
    return { ...family(cid, head.id), member_id: memberId };
  }));
  app.delete('/api/patients/:id/family/:member', auth, role('admin', 'reception'), wrap((req) => {
    const cid = req.user.clinic_id;
    const head = headOf(ownPatient(req.params.id, cid));
    const r = db.prepare('UPDATE patients SET family_head_id=NULL, relation=NULL WHERE id=? AND family_head_id=? AND clinic_id=?').run(req.params.member, head.id, cid);
    if (!r.changes) throw new HttpError(404, 'غير موجود');
    return family(cid, head.id);
  }));
  // One payment for the whole family, applied to the oldest unpaid invoices first.
  app.post('/api/patients/:id/family/pay', auth, role('admin', 'reception', 'accountant'), wrap((req) => {
    const cid = req.user.clinic_id;
    const f = family(cid, req.params.id);
    let left = round2(Number(req.body.amount) || 0);
    if (left <= 0) throw new HttpError(400, 'اكتب المبلغ');
    if (left > f.total_balance) throw new HttpError(400, 'المبلغ أكبر من رصيد العائلة');
    const ids = f.members.map((m) => m.id);
    const unpaid = db.prepare(`SELECT i.*, p.name patient_name FROM invoices i JOIN patients p ON p.id=i.patient_id WHERE i.clinic_id=? AND i.status IN ('issued','partial')
      AND i.patient_id IN (${ids.map(() => '?').join(',')}) ORDER BY i.issued_at, i.id`).all(cid, ...ids);
    const applied = [];
    db.transaction(() => {
      for (const inv of unpaid) {
        if (left <= 0) break;
        const amt = Math.min(left, round2(inv.patient_share - inv.paid));
        const paid = round2(inv.paid + amt);
        db.prepare('UPDATE invoices SET paid=?, status=?, pay_method=COALESCE(?,pay_method) WHERE id=?').run(paid, paid >= inv.patient_share ? 'paid' : 'partial', req.body.pay_method || null, inv.id);
        applied.push({ invoice_id: inv.id, invoice_no: inv.invoice_no, patient_name: inv.patient_name, amount: round2(amt) });
        left = round2(left - amt);
      }
    })();
    for (const a of applied) audit(req, 'pay', 'invoice', a.invoice_id);
    return { applied, ...family(cid, f.head_id) };
  }));

  /* ---------- 128 refer a friend ---------- */
  function onPatientCreated(cid, patientId, f) {
    if (!f.referred_by) return;
    const ref = db.prepare('SELECT id FROM patients WHERE id=? AND clinic_id=?').get(f.referred_by, cid);
    if (!ref || ref.id === patientId) { db.prepare('UPDATE patients SET referred_by=NULL WHERE id=?').run(patientId); return; }
    const reward = db.prepare('SELECT referral_reward r FROM clinics WHERE id=?').get(cid).r;
    db.prepare('INSERT OR IGNORE INTO referrals (clinic_id,referrer_id,referred_id,reward) VALUES (?,?,?,?)').run(cid, ref.id, patientId, reward);
    if (!f.source) db.prepare("UPDATE patients SET source='referral' WHERE id=?").run(patientId);
  }
  const creditsOf = (cid, pid) => [
    ...db.prepare('SELECT r.id, r.reward amount, p.name other_name FROM referrals r JOIN patients p ON p.id=r.referred_id WHERE r.clinic_id=? AND r.referrer_id=? AND r.referrer_invoice_id IS NULL AND r.reward>0').all(cid, pid).map((r) => ({ ...r, side: 'referrer' })),
    ...db.prepare('SELECT r.id, r.reward amount, p.name other_name FROM referrals r JOIN patients p ON p.id=r.referrer_id WHERE r.clinic_id=? AND r.referred_id=? AND r.referred_invoice_id IS NULL AND r.reward>0').all(cid, pid).map((r) => ({ ...r, side: 'referred' })),
  ];
  app.get('/api/patients/:id/referral-credits', auth, wrap((req) => { ownPatient(req.params.id, req.user.clinic_id); return creditsOf(req.user.clinic_id, Number(req.params.id)); }));
  // Called by invoice creation: the credits picked become extra discount, and are marked used on that invoice.
  function referralDiscount(cid, patientId, picks) {
    if (!Array.isArray(picks) || !picks.length) return { amount: 0, mark: () => {} };
    const avail = creditsOf(cid, Number(patientId));
    const chosen = avail.filter((c) => picks.some((p) => Number(p.id) === c.id && p.side === c.side));
    return {
      amount: round2(chosen.reduce((s, c) => s + c.amount, 0)),
      mark: (invoiceId) => { for (const c of chosen) db.prepare(`UPDATE referrals SET ${c.side === 'referrer' ? 'referrer_invoice_id' : 'referred_invoice_id'}=? WHERE id=?`).run(invoiceId, c.id); },
    };
  }
  app.get('/api/referrals', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const list = db.prepare(`SELECT r.*, a.name referrer_name, a.phone referrer_phone, b.name referred_name, b.file_no referred_file,
        (SELECT COALESCE(SUM(total),0) FROM invoices WHERE patient_id=r.referred_id AND status<>'void') referred_revenue
      FROM referrals r JOIN patients a ON a.id=r.referrer_id JOIN patients b ON b.id=r.referred_id WHERE r.clinic_id=? ORDER BY r.id DESC`).all(cid);
    const top = Object.values(list.reduce((o, r) => {
      const t = o[r.referrer_id] || (o[r.referrer_id] = { id: r.referrer_id, name: r.referrer_name, phone: r.referrer_phone, count: 0, revenue: 0 });
      t.count++; t.revenue = round2(t.revenue + r.referred_revenue); return o;
    }, {})).sort((a, b) => b.count - a.count || b.revenue - a.revenue).slice(0, 10);
    return { reward: db.prepare('SELECT referral_reward r FROM clinics WHERE id=?').get(cid).r, list, top };
  }));

  /* ---------- 129 leads ---------- */
  const leadQuery = `SELECT l.*, s.name service_name, u.name assigned_name,
      (SELECT note FROM lead_notes n WHERE n.lead_id=l.id ORDER BY n.id DESC LIMIT 1) last_note,
      (SELECT COUNT(*) FROM lead_notes n WHERE n.lead_id=l.id) notes_count
    FROM leads l LEFT JOIN services s ON s.id=l.service_id LEFT JOIN users u ON u.id=l.assigned_to WHERE l.clinic_id=?`;
  const LEAD_FIELDS = ['name', 'phone', 'source', 'service_id', 'notes', 'assigned_to', 'next_follow_up'];
  const cleanLead = (f) => {
    if (f.phone !== undefined && f.phone !== null) { const p = normPhone(f.phone); if (!p) throw new HttpError(400, 'رقم الجوال غير صحيح (مثال 05xxxxxxxx)'); f.phone = p; }
    if (f.source && !SOURCES.includes(f.source)) throw new HttpError(400, 'المصدر غير صحيح');
    if (f.next_follow_up && !isDate(f.next_follow_up)) throw new HttpError(400, 'التاريخ غير صحيح');
    return f;
  };
  app.get('/api/leads', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const list = db.prepare(leadQuery + ' ORDER BY (l.status IN (\'new\',\'contacted\')) DESC, COALESCE(l.next_follow_up, \'9999\'), l.id DESC').all(cid);
    const d = today(), month = d.slice(0, 7);
    const thisMonth = list.filter((l) => l.created_at.slice(0, 7) === month);
    const lost = Object.entries(list.filter((l) => l.status === 'lost').reduce((o, l) => { const k = l.lost_reason || 'غير محدد'; o[k] = (o[k] || 0) + 1; return o; }, {})).sort((a, b) => b[1] - a[1]);
    return {
      list,
      summary: {
        open: list.filter((l) => ['new', 'contacted'].includes(l.status)).length,
        due: list.filter((l) => ['new', 'contacted'].includes(l.status) && l.next_follow_up && l.next_follow_up <= d).length,
        month: thisMonth.length,
        booked_month: thisMonth.filter((l) => l.status === 'booked').length,
        rate: thisMonth.length ? Math.round(thisMonth.filter((l) => l.status === 'booked').length / thisMonth.length * 100) : 0,
        lost,
      },
    };
  }));
  app.get('/api/leads/:id', auth, wrap((req) => {
    const l = db.prepare(leadQuery + ' AND l.id=?').get(req.user.clinic_id, req.params.id);
    if (!l) throw new HttpError(404, 'غير موجود');
    l.history = db.prepare('SELECT n.*, u.name user_name FROM lead_notes n LEFT JOIN users u ON u.id=n.user_id WHERE n.lead_id=? ORDER BY n.id DESC').all(l.id);
    return l;
  }));
  app.post('/api/leads', auth, role('admin', 'reception'), wrap((req) => {
    const f = cleanLead(pick(req.body, LEAD_FIELDS));
    if (!f.name) throw new HttpError(400, 'الاسم مطلوب');
    const keys = Object.keys(f);
    const id = db.prepare(`INSERT INTO leads (clinic_id,${keys.join(',')}) VALUES (@clinic_id,${keys.map((k) => '@' + k).join(',')})`).run({ ...f, clinic_id: req.user.clinic_id }).lastInsertRowid;
    audit(req, 'create', 'lead', id);
    return { id };
  }));
  app.put('/api/leads/:id', auth, role('admin', 'reception'), wrap((req) => {
    const f = cleanLead(pick(req.body, [...LEAD_FIELDS, 'status', 'lost_reason']));
    if (f.status && !LEAD_STATES.includes(f.status)) throw new HttpError(400, 'الحالة غير صحيحة');
    updateRow('leads', req.params.id, req.user.clinic_id, { ...f, updated_at: nowLocal() });
    return { ok: true };
  }));
  // Log a call or message: a note, and optionally the new state and the next follow-up date.
  app.post('/api/leads/:id/notes', auth, role('admin', 'reception'), wrap((req) => {
    const l = own('leads', req.params.id, req.user.clinic_id);
    const note = String(req.body.note || '').trim().slice(0, 500);
    if (!note) throw new HttpError(400, 'اكتب ملاحظة');
    const status = req.body.status && LEAD_STATES.includes(req.body.status) ? req.body.status : (l.status === 'new' ? 'contacted' : l.status);
    const next = req.body.next_follow_up === '' ? null : (isDate(req.body.next_follow_up) ? req.body.next_follow_up : l.next_follow_up);
    db.transaction(() => {
      db.prepare('INSERT INTO lead_notes (lead_id,user_id,note) VALUES (?,?,?)').run(l.id, req.user.id, note);
      db.prepare('UPDATE leads SET status=?, next_follow_up=?, lost_reason=?, updated_at=? WHERE id=?').run(status, status === 'lost' || status === 'booked' ? null : next, status === 'lost' ? String(req.body.lost_reason || '').slice(0, 80) || null : null, nowLocal(), l.id);
    })();
    return { ok: true, status };
  }));
  // Open a patient file for the lead (or use the one that already has this phone and name), ready to book.
  app.post('/api/leads/:id/convert', auth, role('admin', 'reception'), wrap((req) => {
    const cid = req.user.clinic_id;
    const l = own('leads', req.params.id, cid);
    let p = l.patient_id && db.prepare('SELECT id, name, file_no FROM patients WHERE id=? AND clinic_id=?').get(l.patient_id, cid);
    if (!p && l.phone) p = db.prepare('SELECT id, name, file_no FROM patients WHERE clinic_id=? AND phone=? AND name=?').get(cid, l.phone, l.name);
    if (!p) { const r = createPatient(cid, { name: l.name, phone: l.phone, source: l.source || null }); p = { id: r.id, name: l.name, file_no: r.file_no }; audit(req, 'create', 'patient', r.id); }
    db.prepare('UPDATE leads SET patient_id=?, updated_at=? WHERE id=?').run(p.id, nowLocal(), l.id);
    return { patient: p, service_id: l.service_id };
  }));

  /* ---------- 130 where patients come from, and what each source costs ---------- */
  app.get('/api/marketing', auth, role('admin', 'accountant', 'reception'), wrap((req) => {
    const cid = req.user.clinic_id;
    const to = isMonth(req.query.to) ? req.query.to : today().slice(0, 7);
    const from = isMonth(req.query.from) ? req.query.from : to;
    const end = to + '-31';
    // Patients are counted in the month their file was opened (created_at is UTC; three hours make it Riyadh time).
    const pats = db.prepare(`SELECT COALESCE(source,'unknown') source, COUNT(*) n FROM patients WHERE clinic_id=? AND substr(datetime(created_at,'+3 hours'),1,7) BETWEEN ? AND ? GROUP BY 1`).all(cid, from, to);
    const rev = db.prepare(`SELECT COALESCE(p.source,'unknown') source, COALESCE(SUM(i.total),0) revenue, COUNT(DISTINCT i.patient_id) paying FROM invoices i JOIN patients p ON p.id=i.patient_id
      WHERE i.clinic_id=? AND i.status<>'void' AND substr(datetime(p.created_at,'+3 hours'),1,7) BETWEEN ? AND ? AND substr(i.issued_at,1,10) <= ? GROUP BY 1`).all(cid, from, to, end);
    const leads = db.prepare(`SELECT COALESCE(source,'unknown') source, COUNT(*) n, SUM(status='booked') booked FROM leads WHERE clinic_id=? AND substr(created_at,1,7) BETWEEN ? AND ? GROUP BY 1`).all(cid, from, to);
    const spend = db.prepare('SELECT source, SUM(amount) amount FROM marketing_spend WHERE clinic_id=? AND month BETWEEN ? AND ? GROUP BY source').all(cid, from, to);
    const spendRows = db.prepare('SELECT month, source, amount FROM marketing_spend WHERE clinic_id=? AND month BETWEEN ? AND ? ORDER BY month, source').all(cid, from, to);
    const keys = [...new Set([...pats, ...rev, ...leads, ...spend].map((r) => r.source))];
    const get = (arr, k, f) => (arr.find((r) => r.source === k) || {})[f] || 0;
    const rows = keys.map((k) => {
      const r = { source: k, patients: get(pats, k, 'n'), revenue: round2(get(rev, k, 'revenue')), paying: get(rev, k, 'paying'), leads: get(leads, k, 'n'), leads_booked: get(leads, k, 'booked'), spend: round2(get(spend, k, 'amount')) };
      r.cost_per_patient = r.patients && r.spend ? round2(r.spend / r.patients) : null;
      r.return = r.spend ? round2(r.revenue / r.spend) : null;
      return r;
    }).sort((a, b) => b.patients - a.patients || b.revenue - a.revenue);
    const sum = (f) => round2(rows.reduce((s, r) => s + r[f], 0));
    return { from, to, rows, spendRows, totals: { patients: sum('patients'), revenue: sum('revenue'), spend: sum('spend'), leads: sum('leads') } };
  }));
  app.put('/api/marketing/spend', auth, role('admin', 'accountant'), wrap((req) => {
    const { month, source } = req.body || {};
    const amount = round2(Math.max(0, Number(req.body.amount) || 0));
    if (!isMonth(month) || !SOURCES.includes(source)) throw new HttpError(400, 'الشهر أو المصدر غير صحيح');
    db.prepare('INSERT INTO marketing_spend (clinic_id,month,source,amount) VALUES (?,?,?,?) ON CONFLICT(clinic_id,month,source) DO UPDATE SET amount=excluded.amount').run(req.user.clinic_id, month, source, amount);
    return { ok: true };
  }));

  /* ---------- 133 batches, expiry, and who got which batch ---------- */
  const syncExpiry = (itemId) => db.prepare('UPDATE stock_items SET expiry=(SELECT MIN(expires_on) FROM stock_batches WHERE item_id=? AND qty_left>0 AND expires_on IS NOT NULL) WHERE id=? AND EXISTS (SELECT 1 FROM stock_batches WHERE item_id=?)').run(itemId, itemId, itemId);
  app.get('/api/stock/:id/batches', auth, wrap((req) => {
    own('stock_items', req.params.id, req.user.clinic_id, 'الصنف غير موجود');
    return db.prepare(`SELECT b.*, (SELECT COUNT(DISTINCT patient_id) FROM batch_uses u WHERE u.batch_id=b.id) patients FROM stock_batches b WHERE b.item_id=? ORDER BY (b.qty_left>0) DESC, COALESCE(b.expires_on,'9999'), b.id`).all(req.params.id);
  }));
  app.post('/api/stock/:id/batches', auth, role('admin', 'accountant', 'reception'), wrap((req) => {
    const cid = req.user.clinic_id;
    const item = own('stock_items', req.params.id, cid, 'الصنف غير موجود');
    const batchNo = String(req.body.batch_no || '').trim().slice(0, 40);
    const qty = Number(req.body.qty);
    if (!batchNo) throw new HttpError(400, 'اكتب رقم التشغيلة');
    if (!(qty > 0)) throw new HttpError(400, 'اكتب الكمية');
    if (req.body.expires_on && !isDate(req.body.expires_on)) throw new HttpError(400, 'تاريخ الانتهاء غير صحيح');
    if (req.body.expires_on && req.body.expires_on < today()) throw new HttpError(400, 'هذه التشغيلة منتهية الصلاحية');
    const id = db.transaction(() => {
      const b = db.prepare('INSERT INTO stock_batches (clinic_id,item_id,batch_no,expires_on,qty_in,qty_left,received_on) VALUES (?,?,?,?,?,?,?)').run(cid, item.id, batchNo, req.body.expires_on || null, qty, qty, isDate(req.body.received_on) ? req.body.received_on : today()).lastInsertRowid;
      db.prepare('UPDATE stock_items SET qty=qty+? WHERE id=?').run(qty, item.id);
      db.prepare('INSERT INTO stock_moves (item_id,delta,reason,user_id) VALUES (?,?,?,?)').run(item.id, qty, `توريد تشغيلة ${batchNo}`, req.user.id);
      syncExpiry(item.id);
      return b;
    })();
    audit(req, 'stock_in', 'stock', item.id);
    return { id };
  }));
  app.post('/api/batches/:id/use', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const b = own('stock_batches', req.params.id, cid, 'التشغيلة غير موجودة');
    const p = ownPatient(req.body.patient_id, cid);
    const qty = Number(req.body.qty);
    if (!(qty > 0)) throw new HttpError(400, 'اكتب الكمية');
    if (qty > b.qty_left) throw new HttpError(400, 'الكمية المتبقية في هذه التشغيلة لا تكفي');
    if (b.expires_on && b.expires_on < today()) throw new HttpError(409, 'هذه التشغيلة منتهية الصلاحية ولا يجوز استخدامها');
    if (req.body.visit_id) own('visits', req.body.visit_id, cid);
    const item = db.prepare('SELECT * FROM stock_items WHERE id=?').get(b.item_id);
    db.transaction(() => {
      db.prepare('UPDATE stock_batches SET qty_left=qty_left-? WHERE id=?').run(qty, b.id);
      db.prepare('UPDATE stock_items SET qty=MAX(0, qty-?) WHERE id=?').run(qty, b.item_id);
      db.prepare('INSERT INTO stock_moves (item_id,delta,reason,user_id) VALUES (?,?,?,?)').run(b.item_id, -qty, `${p.name} · تشغيلة ${b.batch_no}`, req.user.id);
      db.prepare('INSERT INTO batch_uses (clinic_id,batch_id,patient_id,visit_id,qty,user_id) VALUES (?,?,?,?,?,?)').run(cid, b.id, p.id, req.body.visit_id || null, qty, req.user.id);
      syncExpiry(b.item_id);
    })();
    audit(req, 'stock_out', 'stock', b.item_id);
    return { ok: true, left: b.qty_left - qty, item: item.name };
  }));
  // Every patient who received a batch, for a recall if the supplier withdraws it.
  app.get('/api/batches/:id', auth, wrap((req) => {
    const b = own('stock_batches', req.params.id, req.user.clinic_id, 'التشغيلة غير موجودة');
    const item = db.prepare('SELECT name, unit FROM stock_items WHERE id=?').get(b.item_id);
    const uses = db.prepare('SELECT u.*, p.name patient_name, p.phone, p.file_no, us.name user_name FROM batch_uses u JOIN patients p ON p.id=u.patient_id LEFT JOIN users us ON us.id=u.user_id WHERE u.batch_id=? ORDER BY u.id DESC').all(b.id);
    return { ...b, item_name: item.name, unit: item.unit, uses };
  }));
  app.get('/api/batches', auth, wrap((req) => db.prepare(`SELECT b.id, b.batch_no, b.expires_on, b.qty_left, i.id item_id, i.name item_name, i.unit FROM stock_batches b JOIN stock_items i ON i.id=b.item_id
    WHERE b.clinic_id=? AND b.qty_left>0 AND (b.expires_on IS NULL OR b.expires_on >= ?) ORDER BY i.name, COALESCE(b.expires_on,'9999')`).all(req.user.clinic_id, today())));
  app.get('/api/patients/:id/materials', auth, wrap((req) => {
    ownPatient(req.params.id, req.user.clinic_id);
    return db.prepare(`SELECT u.id, u.qty, u.used_at, u.visit_id, b.batch_no, b.expires_on, i.name item_name, i.unit, us.name user_name FROM batch_uses u JOIN stock_batches b ON b.id=u.batch_id
      JOIN stock_items i ON i.id=b.item_id LEFT JOIN users us ON us.id=u.user_id WHERE u.patient_id=? AND u.clinic_id=? ORDER BY u.id DESC`).all(req.params.id, req.user.clinic_id);
  }));

  /* ---------- 135 dental lab orders ---------- */
  const LAB_FIELDS = ['patient_id', 'doctor_id', 'lab_name', 'work_type', 'teeth', 'shade', 'sent_on', 'due_on', 'cost', 'notes'];
  const labQuery = `SELECT o.*, p.name patient_name, p.phone, p.file_no, u.name doctor_name FROM lab_orders o JOIN patients p ON p.id=o.patient_id LEFT JOIN users u ON u.id=o.doctor_id WHERE o.clinic_id=?`;
  app.get('/api/lab-orders', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    let sql = labQuery; const args = [cid];
    if (req.query.patient_id) { sql += ' AND o.patient_id=?'; args.push(req.query.patient_id); }
    if (req.query.open) sql += " AND o.status IN ('sent','remake')";
    return db.prepare(sql + " ORDER BY (o.status IN ('sent','remake')) DESC, COALESCE(o.due_on,'9999'), o.id DESC").all(...args).map((o) => ({ ...o, late: ['sent', 'remake'].includes(o.status) && o.due_on && o.due_on < today() }));
  }));
  app.post('/api/lab-orders', auth, role('admin', 'doctor', 'reception'), wrap((req) => {
    const cid = req.user.clinic_id;
    const f = pick(req.body, LAB_FIELDS);
    ownPatient(f.patient_id, cid);
    if (!f.lab_name || !f.work_type) throw new HttpError(400, 'اكتب اسم المعمل ونوع العمل');
    f.sent_on = isDate(f.sent_on) ? f.sent_on : today();
    if (f.due_on && !isDate(f.due_on)) throw new HttpError(400, 'تاريخ الاستلام غير صحيح');
    if (f.due_on && f.due_on < f.sent_on) throw new HttpError(400, 'تاريخ الاستلام قبل تاريخ الإرسال');
    const keys = Object.keys(f);
    const id = db.prepare(`INSERT INTO lab_orders (clinic_id,${keys.join(',')}) VALUES (@clinic_id,${keys.map((k) => '@' + k).join(',')})`).run({ ...f, clinic_id: cid }).lastInsertRowid;
    audit(req, 'create', 'lab_order', id);
    return { id };
  }));
  app.put('/api/lab-orders/:id', auth, role('admin', 'doctor', 'reception'), wrap((req) => {
    const f = pick(req.body, [...LAB_FIELDS.filter((k) => k !== 'patient_id'), 'status']);
    if (f.status && !LAB_STATES.includes(f.status)) throw new HttpError(400, 'الحالة غير صحيحة');
    if (f.status === 'received') f.received_on = today();
    if (f.status === 'remake') { f.received_on = null; f.sent_on = today(); }
    updateRow('lab_orders', req.params.id, req.user.clinic_id, f);
    return { ok: true };
  }));

  /* ---------- 137 licenses ---------- */
  const LIC_FIELDS = ['kind', 'name', 'holder', 'number', 'issuer', 'expires_on', 'notes'];
  const cleanLic = (f, all) => {
    if (all && (!f.name || !f.expires_on)) throw new HttpError(400, 'اكتب اسم الترخيص وتاريخ انتهائه');
    if (f.kind && !LICENSE_KINDS.includes(f.kind)) throw new HttpError(400, 'النوع غير صحيح');
    if (f.expires_on && !isDate(f.expires_on)) throw new HttpError(400, 'التاريخ غير صحيح');
    return f;
  };
  app.get('/api/licenses', auth, wrap((req) => db.prepare('SELECT * FROM licenses WHERE clinic_id=? ORDER BY expires_on').all(req.user.clinic_id)
    .map((l) => ({ ...l, days: Math.round((new Date(l.expires_on + 'T00:00:00Z') - new Date(today() + 'T00:00:00Z')) / 864e5) }))));
  app.post('/api/licenses', auth, role('admin'), wrap((req) => {
    const f = cleanLic({ kind: 'other', ...pick(req.body, LIC_FIELDS) }, true);
    const keys = Object.keys(f);
    const id = db.prepare(`INSERT INTO licenses (clinic_id,${keys.join(',')}) VALUES (@clinic_id,${keys.map((k) => '@' + k).join(',')})`).run({ ...f, clinic_id: req.user.clinic_id }).lastInsertRowid;
    audit(req, 'create', 'license', id);
    return { id };
  }));
  app.put('/api/licenses/:id', auth, role('admin'), wrap((req) => { updateRow('licenses', req.params.id, req.user.clinic_id, cleanLic(pick(req.body, LIC_FIELDS))); return { ok: true }; }));
  app.delete('/api/licenses/:id', auth, role('admin'), wrap((req) => {
    const r = db.prepare('DELETE FROM licenses WHERE id=? AND clinic_id=?').run(req.params.id, req.user.clinic_id);
    if (!r.changes) throw new HttpError(404, 'غير موجود');
    audit(req, 'delete', 'license', Number(req.params.id));
    return { ok: true };
  }));

  /* ---------- alerts from this set ---------- */
  function alerts(cid) {
    const d = today();
    return {
      licenses: db.prepare("SELECT id, name, holder, expires_on FROM licenses WHERE clinic_id=? AND expires_on <= date(?, '+60 days') ORDER BY expires_on LIMIT 20").all(cid, d),
      labLate: db.prepare("SELECT o.id, o.work_type, o.lab_name, o.due_on, p.id patient_id, p.name FROM lab_orders o JOIN patients p ON p.id=o.patient_id WHERE o.clinic_id=? AND o.status IN ('sent','remake') AND o.due_on < ? ORDER BY o.due_on LIMIT 20").all(cid, d),
      batches: db.prepare("SELECT b.id, b.batch_no, b.expires_on, b.qty_left, i.name FROM stock_batches b JOIN stock_items i ON i.id=b.item_id WHERE b.clinic_id=? AND b.qty_left>0 AND b.expires_on <= date(?, '+30 days') ORDER BY b.expires_on LIMIT 20").all(cid, d),
      leadsDue: db.prepare("SELECT COUNT(*) n FROM leads WHERE clinic_id=? AND status IN ('new','contacted') AND next_follow_up <= ?").get(cid, d).n,
    };
  }

  /* ---------- 143 moving over from an old program ---------- */
  app.post('/api/import/parse', auth, role('admin'), wrap((req) => {
    const { data, name } = req.body || {};
    if (typeof data !== 'string' || !data) throw new HttpError(400, 'اختر ملفاً');
    let out;
    try { out = sheet.parse(Buffer.from(data, 'base64'), String(name || '')); } catch (e) { throw new HttpError(400, e.message || 'تعذر قراءة الملف'); }
    return { headers: out.headers, rows: out.rows.map((r) => r.map((c) => c.v)), total: out.rows.length };
  }));
  app.post('/api/import/patients', auth, role('admin'), wrap((req) => {
    const cid = req.user.clinic_id;
    const rows = Array.isArray(req.body.rows) ? req.body.rows.slice(0, 5000) : [];
    if (!rows.length) throw new HttpError(400, 'لا توجد صفوف');
    const out = { created: 0, duplicates: 0, errors: [], warnings: 0 };
    const byNid = db.prepare('SELECT id FROM patients WHERE clinic_id=? AND national_id=?');
    const byPhoneName = db.prepare('SELECT id FROM patients WHERE clinic_id=? AND phone=? AND name=?');
    db.transaction(() => {
      rows.forEach((r, i) => {
        const name = String(r.name || '').trim().replace(/\s+/g, ' ').slice(0, 100);
        if (!name) { out.errors.push({ row: i + 2, error: 'الاسم فارغ' }); return; }
        const f = { name };
        const phone = normPhone(r.phone); if (phone) f.phone = phone; else if (r.phone) out.warnings++;
        const nid = String(r.national_id || '').replace(/\D/g, ''); if (/^[12]\d{9}$/.test(nid)) f.national_id = nid; else if (r.national_id) out.warnings++;
        const g = normGender(r.gender); if (g) f.gender = g;
        const bd = normDate(r.birth_date); if (bd) f.birth_date = bd;
        for (const k of ['city', 'allergies', 'chronic', 'notes', 'email', 'nationality', 'blood_type']) if (r[k]) f[k] = String(r[k]).trim().slice(0, 300);
        if (r.source && SOURCES.includes(r.source)) f.source = r.source;
        if ((f.national_id && byNid.get(cid, f.national_id)) || (f.phone && byPhoneName.get(cid, f.phone, name))) { out.duplicates++; return; }
        createPatient(cid, f);
        out.created++;
      });
    })();
    audit(req, 'import', 'patients', out.created);
    return out;
  }));
  app.post('/api/import/appointments', auth, role('admin'), wrap((req) => {
    const cid = req.user.clinic_id;
    const rows = Array.isArray(req.body.rows) ? req.body.rows.slice(0, 5000) : [];
    if (!rows.length) throw new HttpError(400, 'لا توجد صفوف');
    const doctors = db.prepare("SELECT id, name FROM users WHERE clinic_id=? AND role='doctor'").all(cid);
    const services = db.prepare('SELECT id, name, duration_min FROM services WHERE clinic_id=?').all(cid);
    const bare = (s) => String(s || '').replace(/^(د\.|د |dr\.?\s*)/i, '').replace(/\s+/g, ' ').trim().toLowerCase();
    const findDoc = (n) => { const b = bare(n); return b && doctors.find((d) => bare(d.name) === b || bare(d.name).includes(b) || b.includes(bare(d.name))); };
    const slot = db.prepare('SELECT slot_min FROM clinics WHERE id=?').get(cid).slot_min || 20;
    const out = { created: 0, patients_created: 0, skipped: [] };
    db.transaction(() => {
      rows.forEach((r, i) => {
        const row = i + 2;
        const date = normDate(r.date), time = normTime(r.time);
        if (!date || !time) return out.skipped.push({ row, reason: 'التاريخ أو الوقت غير مفهوم' });
        const doc = findDoc(r.doctor);
        if (!doc) return out.skipped.push({ row, reason: 'لم يتم العثور على الطبيب' });
        const name = String(r.name || '').trim().replace(/\s+/g, ' ');
        const phone = normPhone(r.phone);
        if (!name && !phone) return out.skipped.push({ row, reason: 'لا يوجد اسم أو جوال للمريض' });
        let p = phone && (name ? db.prepare('SELECT id FROM patients WHERE clinic_id=? AND phone=? AND name=?').get(cid, phone, name) : db.prepare('SELECT id FROM patients WHERE clinic_id=? AND phone=? ORDER BY id LIMIT 1').get(cid, phone));
        if (!p && name) p = db.prepare('SELECT id FROM patients WHERE clinic_id=? AND name=? ORDER BY id LIMIT 1').get(cid, name);
        if (!p && !name) return out.skipped.push({ row, reason: 'المريض غير موجود ولا يوجد اسم' });
        const svc = r.service && services.find((s) => s.name === String(r.service).trim());
        const dur = svc ? svc.duration_min : slot;
        const start = `${date} ${time}`;
        const past = start < nowLocal().slice(0, 16);
        try { assertFree(cid, doc.id, start, dur); } catch (e) { return out.skipped.push({ row, reason: 'الطبيب لديه موعد آخر في هذا الوقت' }); }
        if (!p) { p = createPatient(cid, phone ? { name, phone } : { name }); out.patients_created++; }
        db.prepare('INSERT INTO appointments (clinic_id,patient_id,doctor_id,service_id,start_at,duration_min,status,notes,source) VALUES (?,?,?,?,?,?,?,?,?)')
          .run(cid, p.id, doc.id, svc ? svc.id : null, start, dur, past ? 'done' : 'booked', r.notes ? String(r.notes).slice(0, 300) : null, 'import');
        out.created++;
      });
    })();
    audit(req, 'import', 'appointments', out.created);
    return out;
  }));

  return { onPatientCreated, referralDiscount, alerts, SOURCES };
};
module.exports.normPhone = normPhone;
module.exports.normDate = normDate;
module.exports.normTime = normTime;
