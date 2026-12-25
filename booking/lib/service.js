// Booking rules: availability, assignment, changes, calendar sync and messages.
const { MIN, DAY, wallToUtc, dateIn, minutesIn, addDays } = require('./time');
const { openSlots, hostFree, seatsLeft, cut, windows } = require('./slots');
const { token } = require('./secure');
const { render, ics } = require('./mail');
const makeRules = require('./rules');
const { HOME, byZone } = require('./country');

class Refusal extends Error { constructor(code, status = 409) { super(code); this.code = code; this.status = status; } }

module.exports = function service({ db, google, mail, vault, baseUrl, demo, openHooks, now = Date.now }) {
  const company = () => db.setting('company', 'DigiTell');
  const type = (id) => parseType(db.get('SELECT * FROM types WHERE id=?', id));
  const json = (v, fallback) => { try { return JSON.parse(v) ?? fallback; } catch { return fallback; } };
  const parseType = (t) => {
    if (!t) return t;
    const places = json(t.places, []);
    return { ...t, questions: JSON.parse(t.questions), reminders: JSON.parse(t.reminders), places: places.length ? places : [{ kind: t.location, detail: t.place }],
      durations: json(t.durations, []), design: json(t.design, {}), thanks: json(t.thanks, {}), form: json(t.form, {}), hours: json(t.hours, null) };
  };
  const placeOf = (b, t) => ({ kind: b.place_kind || t.location, detail: b.place_detail || (b.place_kind ? '' : t.place) });
  // The company's own country sets the defaults. Each person may work from another one.
  const country = () => (HOME[db.setting('country')] ? db.setting('country') : 'sa');
  const homeTz = () => HOME[country()].tz;
  const countryOf = (u) => u.country || byZone(u.tz) || country();
  const wording = () => json(db.setting('messages'), {});
  const accent = () => json(db.setting('design'), {}).accent;
  // Free text from the address bar must not fill the table: past 60 names a day, new ones count as one.
  const knownSource = (typeId, name) => (!name || db.get('SELECT 1 FROM visits WHERE day=? AND type_id=? AND source=?', dateIn(now(), homeTz()), typeId, name) || db.get('SELECT count(*) n FROM visits WHERE day=? AND type_id=?', dateIn(now(), homeTz()), typeId).n < 60 ? name : 'other');
  const typeHosts = (id) => db.all('SELECT u.* FROM users u JOIN type_hosts h ON h.user_id=u.id WHERE h.type_id=? AND u.active=1 ORDER BY u.id', id);
  const bookingHosts = (id) => db.all('SELECT u.* FROM users u JOIN booking_hosts h ON h.user_id=u.id WHERE h.booking_id=? ORDER BY u.id', id);
  const byToken = (t) => db.get('SELECT * FROM bookings WHERE token=?', String(t));

  // Everything openSlots needs to know about one person. `skip` is a booking being moved.
  function hostState(u, from, to, skip) {
    const overrides = {};
    for (const c of db.all("SELECT date FROM holidays WHERE country='' OR country=?", countryOf(u))) overrides[c.date] = [];
    for (const o of db.all('SELECT date,hours FROM overrides WHERE user_id=?', u.id)) overrides[o.date] = JSON.parse(o.hours);
    const bookings = db.all(`SELECT b.id,b.start,b.end,b.before,b.after,b.type_id FROM bookings b JOIN booking_hosts h ON h.booking_id=b.id
      WHERE h.user_id=? AND b.status='confirmed' AND b.end>? AND b.start<?`, u.id, from - 2 * DAY, to + 2 * DAY).filter((b) => b.id !== skip);
    return { id: u.id, tz: u.tz, weekly: JSON.parse(u.weekly), overrides, bookings, external: [],
      seasons: db.all('SELECT from_date,to_date,weekly FROM seasons WHERE user_id=? ORDER BY id DESC', u.id).map((x) => ({ ...x, weekly: JSON.parse(x.weekly) })) };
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

  // Days of a month when someone works but every time is gone. Only these offer the waiting list.
  function fullDays(t, month, tz, open) {
    const from = Math.max(now() + t.notice_mins * MIN, wallToUtc(`${month}-01`, 0, tz)), to = Math.min(now() + t.horizon_days * DAY, wallToUtc(`${month}-01`, 0, tz) + 32 * DAY), out = new Set();
    if (from < to) for (const u of typeHosts(t.id)) for (const [a, b] of windows(hostState(u, from, to), from, to, t)) if (b > from && a < to) { const d = dateIn(Math.max(a, from), tz); if (d.startsWith(month) && !open[d]) out.add(d); }
    return [...out].sort();
  }

  // Round robin: whoever has the fewest recent and coming bookings for their share of this type goes first.
  function assign(t, ids) {
    const share = new Map(db.all('SELECT user_id,weight FROM type_hosts WHERE type_id=?', t.id).map((x) => [x.user_id, x.weight]));
    const load = (id) => db.get(`SELECT count(*) n, coalesce(max(b.created),0) last FROM bookings b JOIN booking_hosts h ON h.booking_id=b.id
      WHERE h.user_id=? AND b.type_id=? AND b.status!='cancelled' AND b.start>?`, id, t.id, now() - 30 * DAY);
    return ids.map((id) => ({ id, ...load(id) })).sort((x, y) => x.n / (share.get(x.id) || 1) - y.n / (share.get(y.id) || 1) || x.n - y.n || x.last - y.last || x.id - y.id)[0].id;
  }

  // `force` is for the team: it ignores working hours and notice, but never books anyone twice.
  async function check(t, users, start, { moving, force } = {}) {
    const a = Math.floor(start / DAY) * DAY - DAY, b = a + 4 * DAY;
    const busy = await readBusy(users, a, b, true);
    return () => {
      if (force) {
        const free = users.filter((u) => {
          const h = { ...hostState(u, start, start + DAY, moving && moving.id), external: busy.get(u.id) || [] };
          return busy.get(u.id) && hostFree({ ...h }, { ...t, daily_max: 0, weekly_max: 0 }, start, start + t.mins * MIN) && seatsLeft(h, t, start) > 0;
        });
        if (!free.length || (t.kind === 'collective' && free.length < users.length) || start < now()) throw new Refusal('taken');
        return { start, hosts: free.map((u) => u.id) };
      }
      const slot = pick(t, users, busy, start, start + 1, moving && moving.id).find((s) => s.start === start);
      if (!slot) throw new Refusal('taken');
      return slot;
    };
  }

  function queue(b, t, kinds, remind = kinds.includes('confirm') || kinds.includes('moved')) {
    const add = (kind, due) => db.run('INSERT INTO outbox(booking_id,kind,due,for_start) VALUES(?,?,?,?)', b.id, kind, due, b.start);
    const guests = json(b.guests, []).length > 0;
    for (const k of kinds) { add(k, now()); if (guests && ['confirm', 'moved', 'cancel'].includes(k)) add(`g:${k}`, now()); }
    if (!remind) return;
    for (const m of t.reminders) if (b.start - m * MIN > now() + 10 * MIN) add(`remind:${m}`, b.start - m * MIN);
    if (t.rating) add('rate', b.end + 30 * MIN);
  }
  const drop = (id) => {
    db.run("UPDATE outbox SET state='dropped' WHERE booking_id=? AND state='waiting'", id);
    db.run("UPDATE runs SET state='dropped' WHERE booking_id=? AND state='waiting' AND rule_id IN (SELECT id FROM rules WHERE trigger IN ('before','after'))", id);
  };
  const notice = (users, kind, b, text) => { for (const u of users) db.run('INSERT INTO notices(user_id,kind,booking_id,text,start,created) VALUES(?,?,?,?,?,?)', u.id, kind, b ? b.id : null, text, b ? b.start : null, now()); };
  const read = (id) => db.get('SELECT * FROM bookings WHERE id=?', id);

  const syncNeeded = (hosts) => (hosts.some((h) => h.google_token) ? 'pending' : 'none');
  // The same weekday and wall-clock time in the client's zone, whatever daylight saving does.
  const weekly = (start, tz, n) => Array.from({ length: n }, (_, i) => wallToUtc(addDays(dateIn(start, tz), 7 * i), minutesIn(start, tz), tz));

  // Returns {first, made, skipped}. Only the first time of a series has to be free.
  async function book(base, input) {
    const t = { ...base, mins: input.mins || base.mins };
    let users = candidates(t, input.withSlug);
    if (input.host) users = users.filter((u) => u.id === input.host);
    if (!users.length) throw new Refusal('taken');
    const starts = weekly(input.start, input.tz, input.repeat || 1), confirms = [];
    for (const s of starts) confirms.push(await check(t, users, s, { force: input.force }));
    const out = db.tx(() => {
      const fresh = type(t.id);
      if (!fresh.active && !input.force) throw new Refusal('closed');
      if ((db.get('SELECT blocked FROM clients WHERE email=?', input.email) || {}).blocked) throw new Refusal('blocked', 403);
      if (t.client_max && !input.force && db.get("SELECT count(*) n FROM bookings WHERE type_id=? AND email=? COLLATE NOCASE AND status='confirmed' AND start>?", t.id, input.email, now()).n + starts.length > t.client_max) throw new Refusal('client_max');
      if (input.link) {
        const used = db.run('UPDATE links SET uses=uses+1 WHERE id=? AND (max_uses=0 OR uses<max_uses) AND (exp IS NULL OR exp>?)', input.link, now());
        if (!used.changes) throw new Refusal('link_used', 410);
      }
      const waiting = base.approval && !input.force ? 1 : 0, series = starts.length > 1 ? token(9) : null, made = [], skipped = [];
      let lead = 0;
      starts.forEach((start, i) => {
        let slot;
        try { slot = confirms[i](); } catch (e) { if (!i) throw e; skipped.push(start); return; }
        if (t.kind === 'group' && db.get("SELECT 1 FROM bookings WHERE type_id=? AND start=? AND status='confirmed' AND email=? COLLATE NOCASE", t.id, start, input.email)) { if (!i) throw new Refusal('already'); skipped.push(start); return; }
        const hosts = t.kind === 'collective' ? slot.hosts : [slot.hosts.includes(lead) ? lead : assign(t, slot.hosts)]; lead = lead || hosts[0];
        const mine = users.filter((u) => hosts.includes(u.id)), p = input.place || t.places[0];
        const row = db.run(`INSERT INTO bookings(token,type_id,start,end,before,after,name,email,phone,company,tz,lang,answers,source,sync,created,place_kind,place_detail,guests,waiting,series)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, token(), t.id, start, start + t.mins * MIN, t.buffer_before, t.buffer_after,
        input.name, input.email, input.phone, input.company, input.tz, input.lang, JSON.stringify(input.answers), input.source || '',
        waiting ? 'none' : syncNeeded(mine), now(), p.kind, p.detail || '', JSON.stringify(input.guests || []), waiting, series);
        for (const h of hosts) db.run('INSERT INTO booking_hosts VALUES(?,?)', row.lastInsertRowid, h);
        made.push(row.lastInsertRowid);
        const b = read(row.lastInsertRowid);
        if (!i) {
          queue(b, t, [waiting ? 'request' : 'confirm', ...(mine.some((u) => u.notify) ? ['host'] : [])]);
          if (!input.by) notice(mine, waiting ? 'request' : 'booked', b, b.name);
        } else if (!waiting) queue(b, t, [], true);
        rules.fire(waiting ? 'requested' : 'booked', b, i);
      });
      return { made, skipped };
    });
    for (const id of out.made) await sync(id);
    return { first: read(out.made[0]), made: out.made, skipped: out.skipped };
  }

  // A request keeps its time blocked until someone answers it.
  async function approve(b) {
    const t = type(b.type_id);
    db.tx(() => {
      const r = db.run("UPDATE bookings SET waiting=0, sync=? WHERE id=? AND waiting=1 AND status='confirmed'", syncNeeded(bookingHosts(b.id)), b.id);
      if (!r.changes || b.start < now()) throw new Refusal('closed');
      const first = !b.series || !db.get('SELECT 1 FROM bookings WHERE series=? AND id<? AND waiting=0', b.series, b.id);
      queue(read(b.id), t, first ? ['confirm'] : [], true); rules.fire('booked', read(b.id));
    });
    await sync(b.id); return read(b.id);
  }

  async function move(b, start, { force, by } = {}) {
    const t = { ...type(b.type_id), mins: (b.end - b.start) / MIN }, hosts = bookingHosts(b.id);
    if (b.status !== 'confirmed' || b.start < now()) throw new Refusal('closed');
    if (start === b.start) throw new Refusal('same');
    const confirm = await check(t, hosts, start, { moving: b, force });
    const old = db.tx(() => {
      const cur = read(b.id);
      if (cur.status !== 'confirmed') throw new Refusal('closed');
      confirm();
      // A shared group event stays with the people who did not move.
      db.run('UPDATE bookings SET start=?, end=?, seq=seq+1, sync=?, sync_tries=0, event_id=?, meet_url=? WHERE id=?',
        start, start + t.mins * MIN, cur.waiting ? 'none' : syncNeeded(hosts), t.kind === 'group' ? null : cur.event_id, t.kind === 'group' ? '' : cur.meet_url, b.id);
      drop(b.id);
      const moved = read(b.id);
      queue(moved, t, [cur.waiting ? 'request' : 'moved']);
      if (by !== 'host') notice(hosts, 'moved', moved, moved.name);
      if (!cur.waiting) rules.fire('moved', moved);
      return cur;
    });
    if (t.kind === 'group' && old.event_id) await run(() => settle(old, t, hosts[0]));
    await sync(b.id);
    return read(b.id);
  }

  async function cancel(b, reason, by) {
    if (b.status !== 'confirmed') throw new Refusal('closed');
    db.tx(() => {
      const r = db.run("UPDATE bookings SET status='cancelled', seq=seq+1, cancel_reason=?, cancelled_by=?, sync=CASE WHEN event_id IS NULL THEN 'none' ELSE 'pending' END, sync_tries=0 WHERE id=? AND status='confirmed'", reason, by, b.id);
      if (!r.changes) throw new Refusal('closed');
      drop(b.id);
      queue(b, type(b.type_id), [b.waiting ? 'declined' : 'cancel']);
      if (by === 'client') notice(bookingHosts(b.id), 'cancelled', b, b.name);
      rules.fire('cancelled', read(b.id));
    });
    await sync(b.id);
  }

  // Hands a meeting to a colleague who is free at that time.
  async function reassign(b, user) {
    const t = { ...type(b.type_id), mins: (b.end - b.start) / MIN }, old = bookingHosts(b.id);
    if (b.status !== 'confirmed' || b.start < now() || ['collective', 'group'].includes(t.kind)) throw new Refusal('closed');
    if (old.some((h) => h.id === user.id)) throw new Refusal('same_host');
    const confirm = await check(t, [user], b.start, { force: true });
    db.tx(() => {
      confirm();
      db.run('DELETE FROM booking_hosts WHERE booking_id=?', b.id); db.run('INSERT INTO booking_hosts VALUES(?,?)', b.id, user.id);
      db.run("UPDATE bookings SET event_id=NULL, meet_url='', sync=?, sync_tries=0, seq=seq+1 WHERE id=?", b.waiting ? 'none' : syncNeeded([user]), b.id);
      queue(b, t, [...(b.waiting ? [] : ['assigned']), ...(user.notify ? ['host'] : [])], false);
      notice([user], 'assigned', b, b.name);
    });
    const owner = old.find((h) => h.google_token);
    if (b.event_id && owner) await run(async () => { try { await google.deleteEvent(owner, b.event_id); } catch { /* the calendar error is shown on that person's page */ } google.forget(); });
    await sync(b.id); return read(b.id);
  }

  function result(b, status) {
    db.tx(() => {
      db.run('UPDATE bookings SET status=? WHERE id=?', status, b.id);
      if (status === 'no_show') db.run("UPDATE outbox SET state='dropped' WHERE booking_id=? AND kind='rate' AND state='waiting'", b.id);
      if (status !== b.status && status !== 'confirmed') rules.fire(status, read(b.id));
    });
  }
  function rate(b, stars, note) {
    if (b.status === 'cancelled' || b.status === 'no_show' || b.end > now()) throw new Refusal('closed');
    db.tx(() => {
      db.run('UPDATE bookings SET rating=?, rating_note=? WHERE id=?', stars, note, b.id);
      if (b.rating) return;
      notice(bookingHosts(b.id), 'rated', b, `${b.name}: ${stars}/5`);
      if (stars <= 3) rules.fire('rated_low', read(b.id));
    });
  }

  // ---- calendar sync, one at a time so that two seats of a group never create two events
  let chain = Promise.resolve();
  const run = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };

  // Makes the calendar event at b's time match the confirmed bookings that share it.
  async function settle(b, t, owner) {
    const mates = t.kind === 'group'
      ? db.all(`SELECT b.* FROM bookings b JOIN booking_hosts h ON h.booking_id=b.id WHERE b.type_id=? AND b.start=? AND h.user_id=? AND b.status='confirmed' AND b.waiting=0`, t.id, b.start, owner.id)
      : db.all("SELECT * FROM bookings WHERE id=? AND status='confirmed' AND waiting=0", b.id);
    const eventId = b.event_id || (mates.find((m) => m.event_id) || {}).event_id;
    if (!mates.length) { if (eventId) await google.deleteEvent(owner, eventId); google.forget(); return; }
    const others = bookingHosts(mates[0].id).filter((h) => h.id !== owner.id);
    const lead = mates[0], p = placeOf(lead, t), extra = t.kind === 'group' ? [] : json(lead.guests, []);
    const ev = await google.saveEvent(owner, eventId, {
      summary: `${t.name}: ${t.kind === 'group' ? company() : [lead.name, lead.company].filter(Boolean).join('، ')}`,
      description: t.kind === 'group' ? t.about : [t.about, ...JSON.parse(lead.answers).map((a) => `${a.q}: ${a.a}`), lead.phone].filter(Boolean).join('\n'),
      start: lead.start, end: lead.end, location: p.kind === 'meet' ? '' : ['phone', 'whatsapp'].includes(p.kind) ? lead.phone : p.detail,
      attendees: [...mates.map((m) => ({ email: m.email, name: m.name })), ...extra.map((email) => ({ email })), ...others.map((o) => ({ email: o.google_email || o.email, name: o.name }))],
      hideGuests: t.kind === 'group',
    }, p.kind === 'meet');
    const waiting = p.kind === 'meet' && !ev.hangoutLink;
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
    const t = type(b.type_id), hosts = bookingHosts(b.id), p = placeOf(b, t);
    const join = p.kind === 'meet' ? b.meet_url || (hosts.find((h) => h.meet_link) || {}).meet_link || '' : p.kind === 'link' ? p.detail : '';
    return {
      token: b.token, uid: `${b.id}-${b.token.slice(0, 12)}@digitell-booking`, seq: b.seq, status: b.status, waiting: !!b.waiting, start: b.start, end: b.end, tz: b.tz, lang: b.lang,
      name: b.name, email: b.email, company: b.company, type: t.name, type_en: t.name_en || t.name, type_slug: t.slug, secret: t.secret, mins: (b.end - b.start) / MIN, cover: t.cover, location: p.kind,
      where: p.kind === 'place' ? p.detail : ['phone', 'whatsapp'].includes(p.kind) ? b.phone : '', join: b.waiting ? '' : join, host_tz: hosts[0] ? hosts[0].tz : b.tz, past: b.start < now(), ended: b.end < now(),
      hosts: hosts.map((h) => h.name).join('، '), hosts_en: hosts.map((h) => h.name_en || h.name).join(', '),
      people: hosts.map((h) => ({ id: h.id, name: h.name, name_en: h.name_en, photo: h.photo, color: h.color })),
      guests: json(b.guests, []), rating: b.rating, rating_note: b.rating_note, ask_rating: !!t.rating, design: t.design, thanks: t.thanks,
      series: b.series ? db.all("SELECT token,start,status FROM bookings WHERE series=? ORDER BY start", b.series) : [],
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
      const b = read(m.booking_id), guest = m.kind.startsWith('g:'), kind = guest ? m.kind.slice(2) : m.kind;
      const stale = ['cancel', 'declined'].includes(kind) ? now() - m.due > DAY
        : kind === 'rate' ? ['cancelled', 'no_show'].includes(b.status) || b.rating || now() - m.due > 3 * DAY || b.start !== m.for_start
          : b.status !== 'confirmed' || b.start !== m.for_start || b.start < now();
      if (stale) { db.run("UPDATE outbox SET state='dropped' WHERE id=?", m.id); continue; }
      if (b.sync === 'pending' && !['cancel', 'declined', 'rate'].includes(kind)) continue; // the Meet link is still on its way
      try {
        const msg = render(kind, { ...view(b), guest }, { company: company(), baseUrl: baseUrl(), wording: wording(), accent: accent() });
        const to = kind === 'host' ? bookingHosts(b.id).filter((h) => h.notify).map((h) => h.email) : guest ? json(b.guests, []) : b.email;
        // Claimed before sending: a crash may lose one message but never repeats it.
        db.run("UPDATE outbox SET state='sending', tries=tries+1 WHERE id=?", m.id);
        await mail.send(to, msg, ['host', 'request', 'declined', 'rate'].includes(kind) ? null : calendarFile(b), guest);
        db.run("UPDATE outbox SET state='sent', sent=?, error='' WHERE id=?", now(), m.id); sent++;
      } catch (e) {
        const last = m.tries + 1 >= 5;
        db.run('UPDATE outbox SET state=?, error=?, due=? WHERE id=?', last ? 'failed' : 'waiting', String(e.message).slice(0, 200), now() + 5 * MIN * (m.tries + 1), m.id);
      }
    }
    return sent;
  }

  // Tells people on the waiting list when their day has a free time again.
  async function openings() {
    db.run("UPDATE waitlist SET state='over' WHERE state='waiting' AND date<?", dateIn(now(), homeTz()));
    for (const w of db.all("SELECT * FROM waitlist WHERE state='waiting' AND tries<5 ORDER BY id LIMIT 50")) {
      const t = type(w.type_id); if (!t.active) continue;
      const free = await slots(t, { from: wallToUtc(w.date, 0, w.tz), to: wallToUtc(addDays(w.date, 1), 0, w.tz) });
      if (!free.length) continue;
      db.run("UPDATE waitlist SET state='told', tries=tries+1 WHERE id=?", w.id);
      if (mail.configured()) {
        const v = { lang: w.lang, tz: w.tz, start: free[0].start, name: w.name, type: t.name, type_en: t.name_en || t.name, type_slug: t.slug, hosts: '', hosts_en: '', location: '', join: '', where: '' };
        try { await mail.send(w.email, render('waitlist', v, { company: company(), baseUrl: baseUrl(), wording: wording(), accent: accent() })); }
        catch { db.run("UPDATE waitlist SET state='waiting' WHERE id=?", w.id); continue; }
      }
      notice(typeHosts(t.id), 'waitlist', null, `${w.name} (${w.date})`);
    }
  }

  async function tick() {
    for (const b of db.all("SELECT * FROM bookings WHERE waiting=1 AND status='confirmed' AND start<?", now())) db.run("UPDATE bookings SET status='cancelled', cancelled_by='expired' WHERE id=?", b.id);
    for (const b of db.all("SELECT id FROM bookings WHERE sync='pending' ORDER BY id LIMIT 20")) await sync(b.id);
    await deliver(); await rules.work(); await openings();
    db.run('DELETE FROM sessions WHERE exp<?', now()); db.run('DELETE FROM notices WHERE created<?', now() - 60 * DAY);
  }
  const rules = makeRules({ db, mail, vault, view, read, bookingHosts, notice, homeTz, company, baseUrl, accent, demo, open: openHooks, now });

  return { Refusal, type, parseType, typeHosts, country, homeTz, countryOf, bookingHosts, byToken, slots, book, approve, move, cancel, reassign, result, rate, view, read, rules, notice, wording, accent, placeOf, json, knownSource, fullDays, calendarFile, deliver, openings, tick, company, now, dateIn, addDays, wallToUtc };
};
