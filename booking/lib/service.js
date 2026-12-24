// Booking rules: availability, assignment, changes, calendar sync and messages.
const { MIN, DAY, wallToUtc, dateIn, addDays } = require('./time');
const { openSlots, cut } = require('./slots');
const { token } = require('./secure');
const { render, ics } = require('./mail');

class Refusal extends Error { constructor(code, status = 409) { super(code); this.code = code; this.status = status; } }

module.exports = function service({ db, google, mail, baseUrl, now = Date.now }) {
  const company = () => db.setting('company', 'DigiTell');
  const type = (id) => parseType(db.get('SELECT * FROM types WHERE id=?', id));
  const parseType = (t) => t && { ...t, questions: JSON.parse(t.questions), reminders: JSON.parse(t.reminders) };
  const typeHosts = (id) => db.all('SELECT u.* FROM users u JOIN type_hosts h ON h.user_id=u.id WHERE h.type_id=? AND u.active=1 ORDER BY u.id', id);
  const bookingHosts = (id) => db.all('SELECT u.* FROM users u JOIN booking_hosts h ON h.user_id=u.id WHERE h.booking_id=? ORDER BY u.id', id);
  const byToken = (t) => db.get('SELECT * FROM bookings WHERE token=?', String(t));

  // Everything openSlots needs to know about one person. `skip` is a booking being moved.
  function hostState(u, from, to, skip) {
    const overrides = {};
    for (const o of db.all('SELECT date,hours FROM overrides WHERE user_id=?', u.id)) overrides[o.date] = JSON.parse(o.hours);
    const bookings = db.all(`SELECT b.id,b.start,b.end,b.before,b.after,b.type_id FROM bookings b JOIN booking_hosts h ON h.booking_id=b.id
      WHERE h.user_id=? AND b.status='confirmed' AND b.end>? AND b.start<?`, u.id, from - 2 * DAY, to + 2 * DAY).filter((b) => b.id !== skip);
    return { id: u.id, tz: u.tz, weekly: JSON.parse(u.weekly), overrides, bookings, external: [] };
  }

  // Google also reports our own events as busy. Those are already counted from the database, so they are cut out.
  async function readBusy(users, from, to, fresh) {
    const out = new Map();
    await Promise.all(users.map(async (u) => {
      if (!u.google_token) return out.set(u.id, []);
      try {
        let list = await google.busyTimes(u, from, to, fresh);
        const own = db.all(`SELECT b.start,b.end FROM bookings b JOIN booking_hosts h ON h.booking_id=b.id
          WHERE h.user_id=? AND b.event_id IS NOT NULL AND b.status='confirmed' AND b.end>? AND b.start<?`, u.id, from, to);
        for (const b of own) list = cut(list, b.start, b.end);
        out.set(u.id, list);
      } catch { out.set(u.id, null); }
    }));
    return out;
  }

  function pick(t, users, busy, from, to, skip) {
    // A calendar that cannot be read may hide a clash, so that person is not offered.
    const readable = users.filter((u) => busy.get(u.id));
    if (t.kind === 'collective' && readable.length < users.length) return [];
    return openSlots(t, readable.map((u) => ({ ...hostState(u, from, to, skip), external: busy.get(u.id) })), from, to, now());
  }

  function candidates(t, withSlug, keep) {
    let users = typeHosts(t.id);
    if (keep) users = keep;
    else if (withSlug && t.kind !== 'collective') users = users.filter((u) => u.slug === withSlug);
    return users;
  }

  async function slots(t, { from, to, withSlug, moving }) {
    const users = candidates(t, withSlug, moving && bookingHosts(moving.id));
    const lo = Math.max(from, now()), hi = Math.min(to, now() + (t.horizon_days + 1) * DAY);
    if (lo >= hi || !users.length) return [];
    // Day-aligned bounds let visitors share cached Google answers.
    const a = Math.floor(lo / DAY) * DAY - DAY, b = Math.ceil(hi / DAY) * DAY + DAY;
    return pick(t, users, await readBusy(users, a, b), lo, hi, moving && moving.id);
  }

  // Round robin: whoever has the fewest recent and coming bookings of this type goes first.
  function assign(t, ids) {
    const load = (id) => db.get(`SELECT count(*) n, coalesce(max(b.created),0) last FROM bookings b JOIN booking_hosts h ON h.booking_id=b.id
      WHERE h.user_id=? AND b.type_id=? AND b.status!='cancelled' AND b.start>?`, id, t.id, now() - 30 * DAY);
    return ids.map((id) => ({ id, ...load(id) })).sort((x, y) => x.n - y.n || x.last - y.last || x.id - y.id)[0].id;
  }

  async function check(t, users, start, moving) {
    const a = Math.floor(start / DAY) * DAY - DAY, b = a + 4 * DAY;
    const busy = await readBusy(users, a, b, true);
    return () => {
      const slot = pick(t, users, busy, start, start + 1, moving && moving.id).find((s) => s.start === start);
      if (!slot) throw new Refusal('taken');
      return slot;
    };
  }

  function queue(b, t, kinds) {
    const add = (kind, due) => db.run('INSERT INTO outbox(booking_id,kind,due,for_start) VALUES(?,?,?,?)', b.id, kind, due, b.start);
    for (const k of kinds) add(k, now());
    if (kinds.includes('confirm') || kinds.includes('moved')) for (const m of t.reminders) if (b.start - m * MIN > now() + 10 * MIN) add(`remind:${m}`, b.start - m * MIN);
  }

  const syncNeeded = (hosts) => (hosts.some((h) => h.google_token) ? 'pending' : 'none');

  async function book(t, input) {
    const users = candidates(t, input.withSlug);
    if (!users.length) throw new Refusal('taken');
    const confirm = await check(t, users, input.start);
    const id = db.tx(() => {
      const fresh = type(t.id);
      if (!fresh.active) throw new Refusal('closed');
      const slot = confirm();
      if (t.kind === 'group' && db.get("SELECT 1 FROM bookings WHERE type_id=? AND start=? AND status='confirmed' AND email=? COLLATE NOCASE", t.id, input.start, input.email)) throw new Refusal('already');
      const hosts = t.kind === 'collective' ? slot.hosts : [assign(t, slot.hosts)];
      const r = db.run(`INSERT INTO bookings(token,type_id,start,end,before,after,name,email,phone,company,tz,lang,answers,source,sync,created)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, token(), t.id, input.start, input.start + t.mins * MIN, t.buffer_before, t.buffer_after,
      input.name, input.email, input.phone, input.company, input.tz, input.lang, JSON.stringify(input.answers), input.source || '',
      syncNeeded(users.filter((u) => hosts.includes(u.id))), now());
      for (const h of hosts) db.run('INSERT INTO booking_hosts VALUES(?,?)', r.lastInsertRowid, h);
      const b = db.get('SELECT * FROM bookings WHERE id=?', r.lastInsertRowid);
      queue(b, t, ['confirm', ...(users.some((u) => hosts.includes(u.id) && u.notify) ? ['host'] : [])]);
      return b.id;
    });
    await sync(id);
    return db.get('SELECT * FROM bookings WHERE id=?', id);
  }

  async function move(b, start) {
    const t = type(b.type_id), hosts = bookingHosts(b.id);
    if (b.status !== 'confirmed' || b.start < now()) throw new Refusal('closed');
    if (start === b.start) throw new Refusal('same');
    const confirm = await check(t, hosts, start, b);
    const old = db.tx(() => {
      const cur = db.get('SELECT * FROM bookings WHERE id=?', b.id);
      if (cur.status !== 'confirmed') throw new Refusal('closed');
      confirm();
      // A shared group event stays with the people who did not move.
      db.run('UPDATE bookings SET start=?, end=?, seq=seq+1, sync=?, sync_tries=0, event_id=?, meet_url=? WHERE id=?',
        start, start + t.mins * MIN, syncNeeded(hosts), t.kind === 'group' ? null : cur.event_id, t.kind === 'group' ? '' : cur.meet_url, b.id);
      db.run("UPDATE outbox SET state='dropped' WHERE booking_id=? AND state='waiting'", b.id);
      queue({ ...cur, start }, t, ['moved']);
      return cur;
    });
    if (t.kind === 'group' && old.event_id) await run(() => settle(old, t, hosts[0]));
    await sync(b.id);
    return db.get('SELECT * FROM bookings WHERE id=?', b.id);
  }

  async function cancel(b, reason, by) {
    if (b.status !== 'confirmed') throw new Refusal('closed');
    db.tx(() => {
      const r = db.run("UPDATE bookings SET status='cancelled', seq=seq+1, cancel_reason=?, cancelled_by=?, sync=CASE WHEN event_id IS NULL THEN 'none' ELSE 'pending' END, sync_tries=0 WHERE id=? AND status='confirmed'", reason, by, b.id);
      if (!r.changes) throw new Refusal('closed');
      db.run("UPDATE outbox SET state='dropped' WHERE booking_id=? AND state='waiting'", b.id);
      queue(b, type(b.type_id), ['cancel']);
    });
    await sync(b.id);
  }

  // ---- calendar sync, one at a time so that two seats of a group never create two events
  let chain = Promise.resolve();
  const run = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };

  // Makes the calendar event at b's time match the confirmed bookings that share it.
  async function settle(b, t, owner) {
    const mates = t.kind === 'group'
      ? db.all(`SELECT b.* FROM bookings b JOIN booking_hosts h ON h.booking_id=b.id WHERE b.type_id=? AND b.start=? AND h.user_id=? AND b.status='confirmed'`, t.id, b.start, owner.id)
      : db.all("SELECT * FROM bookings WHERE id=? AND status='confirmed'", b.id);
    const eventId = b.event_id || (mates.find((m) => m.event_id) || {}).event_id;
    if (!mates.length) { if (eventId) await google.deleteEvent(owner, eventId); google.forget(); return; }
    const others = bookingHosts(mates[0].id).filter((h) => h.id !== owner.id);
    const lead = mates[0];
    const ev = await google.saveEvent(owner, eventId, {
      summary: `${t.name}: ${t.kind === 'group' ? company() : [lead.name, lead.company].filter(Boolean).join('، ')}`,
      description: t.kind === 'group' ? t.about : [t.about, ...JSON.parse(lead.answers).map((a) => `${a.q}: ${a.a}`), lead.phone].filter(Boolean).join('\n'),
      start: lead.start, end: lead.end, location: t.location === 'place' ? t.place : t.location === 'phone' ? lead.phone : '',
      attendees: [...mates.map((m) => ({ email: m.email, name: m.name })), ...others.map((o) => ({ email: o.google_email || o.email, name: o.name }))],
      hideGuests: t.kind === 'group',
    }, t.location === 'meet');
    const waiting = t.location === 'meet' && !ev.hangoutLink;
    for (const m of mates) db.run('UPDATE bookings SET event_id=?, meet_url=?, sync=? WHERE id=?', ev.id, ev.hangoutLink || '', waiting ? 'pending' : 'done', m.id);
    google.forget();
  }

  function sync(id) {
    return run(async () => {
      const b = db.get('SELECT * FROM bookings WHERE id=?', id);
      if (!b || b.sync !== 'pending') return;
      const owner = bookingHosts(id).find((h) => h.google_token);
      if (!owner) { db.run("UPDATE bookings SET sync='failed' WHERE id=?", id); return; }
      db.run('UPDATE bookings SET sync_tries=sync_tries+1 WHERE id=?', id);
      try {
        await settle(b, type(b.type_id), owner);
        if (b.status === 'cancelled') db.run("UPDATE bookings SET sync='done', event_id=NULL WHERE id=?", id);
      } catch {
        if (b.sync_tries + 1 >= 6) db.run("UPDATE bookings SET sync='failed' WHERE id=?", id);
      }
    });
  }

  // ---- what a booking looks like to the outside
  function view(b) {
    const t = type(b.type_id), hosts = bookingHosts(b.id);
    const join = t.location === 'meet' ? b.meet_url || (hosts.find((h) => h.meet_link) || {}).meet_link || '' : '';
    return {
      token: b.token, uid: `${b.id}-${b.token.slice(0, 12)}@digitell-booking`, seq: b.seq, status: b.status, start: b.start, end: b.end, tz: b.tz, lang: b.lang,
      name: b.name, email: b.email, company: b.company, type: t.name, type_en: t.name_en || t.name, type_slug: t.slug, mins: t.mins, cover: t.cover, location: t.location,
      where: t.location === 'place' ? t.place : t.location === 'phone' ? b.phone : '', join, host_tz: hosts[0] ? hosts[0].tz : b.tz, past: b.start < now(),
      hosts: hosts.map((h) => h.name).join('، '), hosts_en: hosts.map((h) => h.name_en || h.name).join(', '),
      people: hosts.map((h) => ({ name: h.name, name_en: h.name_en, photo: h.photo })),
    };
  }
  function calendarFile(b) {
    const v = view(b), en = b.lang === 'en';
    return ics({ ...v, cancelled: b.status === 'cancelled', title: `${en ? v.type_en : v.type}: ${company()}`, where: v.join || v.where, description: `${en ? v.hosts_en : v.hosts}\n${baseUrl()}/m/${b.token}` });
  }

  async function deliver() {
    if (!mail.configured()) return 0;
    let sent = 0;
    for (const m of db.all("SELECT * FROM outbox WHERE state='waiting' AND due<=? ORDER BY due LIMIT 30", now())) {
      const b = db.get('SELECT * FROM bookings WHERE id=?', m.booking_id);
      const stale = m.kind === 'cancel' ? now() - m.due > DAY : b.status !== 'confirmed' || b.start !== m.for_start || b.start < now();
      if (stale) { db.run("UPDATE outbox SET state='dropped' WHERE id=?", m.id); continue; }
      if (b.sync === 'pending' && m.kind !== 'cancel') continue; // the Meet link is still on its way
      try {
        const msg = render(m.kind, view(b), { company: company(), baseUrl: baseUrl() });
        const to = m.kind === 'host' ? bookingHosts(b.id).filter((h) => h.notify).map((h) => h.email) : b.email;
        // Claimed before sending: a crash may lose one message but never repeats it.
        db.run("UPDATE outbox SET state='sending', tries=tries+1 WHERE id=?", m.id);
        await mail.send(to, msg, m.kind === 'host' ? null : calendarFile(b));
        db.run("UPDATE outbox SET state='sent', sent=?, error='' WHERE id=?", now(), m.id); sent++;
      } catch (e) {
        const last = m.tries + 1 >= 5;
        db.run('UPDATE outbox SET state=?, error=?, due=? WHERE id=?', last ? 'failed' : 'waiting', String(e.message).slice(0, 200), now() + 5 * MIN * (m.tries + 1), m.id);
      }
    }
    return sent;
  }

  async function tick() {
    for (const b of db.all("SELECT id FROM bookings WHERE sync='pending' ORDER BY id LIMIT 20")) await sync(b.id);
    await deliver();
    db.run('DELETE FROM sessions WHERE exp<?', now());
  }

  return { Refusal, type, parseType, typeHosts, bookingHosts, byToken, slots, book, move, cancel, view, calendarFile, deliver, tick, company, now, dateIn, addDays, wallToUtc };
};
