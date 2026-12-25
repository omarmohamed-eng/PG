// Automation: when something happens to a booking, do something else.
const https = require('https');
const http = require('http');
const dns = require('dns');
const net = require('net');
const crypto = require('crypto');
const { MIN, DAY, dateIn, addDays } = require('./time');
const { plain, vars, fill } = require('./mail');

const TRIGGERS = ['booked', 'requested', 'moved', 'cancelled', 'attended', 'no_show', 'rated_low', 'before', 'after'];
const ACTIONS = ['email_client', 'email_team', 'notice', 'tag', 'webhook', 'task'];

// Addresses inside the server's own network must never be reachable from a rule.
const inner = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) inner.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 96], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) inner.addSubnet(a, n, 'ipv6');
const isInner = (ip) => /^::ffff:/i.test(ip) || inner.check(ip, net.isIP(ip) === 6 ? 'ipv6' : 'ipv4');
// Checked on the address that is actually dialled, so a name cannot change between check and use.
function safeLookup(host, options, done) {
  dns.lookup(host, { ...options, all: true }, (err, list) => {
    if (err) return done(err);
    if (list.some((x) => isInner(x.address))) return done(new Error('private address'));
    return options.all ? done(null, list) : done(null, list[0].address, list[0].family);
  });
}
function post(url, body, headers, open) {
  return new Promise((ok, no) => {
    const u = new URL(url), host = u.hostname.replace(/^\[|\]$/g, '');
    if (!open && (u.protocol !== 'https:' || (net.isIP(host) && isInner(host)))) return no(new Error('address not allowed'));
    const data = Buffer.from(JSON.stringify(body));
    const req = (u.protocol === 'https:' ? https : http).request(u, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': data.length, ...headers }, ...(open ? {} : { lookup: safeLookup }), timeout: 10_000 }, (res) => {
      let n = 0, text = ''; res.on('data', (c) => { n += c.length; if (n < 20_000) text += c; else req.destroy(); });
      res.on('end', () => (res.statusCode < 300 ? ok(text) : no(new Error(`HTTP ${res.statusCode}`))));
    });
    req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', no); req.end(data);
  });
}

module.exports = function rules({ db, mail, vault, view, read, bookingHosts, notice, homeTz, company, baseUrl, accent, demo, open, now }) {
  const dueFor = (rule, b) => (rule.trigger === 'before' ? b.start - rule.delay * MIN : rule.trigger === 'after' ? b.end + rule.delay * MIN : now() + rule.delay * MIN);
  const add = (rule, b) => {
    const due = dueFor(rule, b);
    if (rule.trigger === 'before' && due < now()) return;
    db.run('INSERT INTO runs(rule_id,booking_id,due,for_start) VALUES(?,?,?,?)', rule.id, b.id, due, b.start);
  };
  // later: the place of this booking in a series. One-off events run for the first only.
  function fire(event, b, later = 0) {
    const names = ['booked', 'moved'].includes(event) ? [event, 'before', 'after'] : [event];
    for (const rule of db.all('SELECT * FROM rules WHERE active=1 AND (type_id IS NULL OR type_id=?)', b.type_id)) {
      if (names.includes(rule.trigger) && !(later && rule.trigger === event)) add(rule, b);
    }
  }
  // A new timed rule also covers meetings that are already booked.
  function backfill(rule) {
    db.run("UPDATE runs SET state='dropped' WHERE rule_id=? AND state='waiting'", rule.id);
    if (!rule.active || !['before', 'after'].includes(rule.trigger)) return;
    for (const b of db.all("SELECT * FROM bookings WHERE status='confirmed' AND waiting=0 AND start>? AND (? IS NULL OR type_id=?)", now(), rule.type_id, rule.type_id)) add(rule, b);
  }

  async function act(rule, b) {
    const c = JSON.parse(rule.config), v = view(b), values = vars(v, { company: company(), baseUrl: baseUrl() });
    const outward = ['email_client', 'email_team', 'webhook', 'task'].includes(rule.action);
    if (demo && outward) return 'demo';
    if (rule.action === 'notice') notice(bookingHosts(b.id), 'rule', b, fill(c.body, values));
    if (rule.action === 'tag') {
      const tags = JSON.parse((db.get('SELECT tags FROM clients WHERE email=?', b.email) || {}).tags || '[]');
      if (!tags.includes(c.tag)) db.run('INSERT INTO clients(email,tags) VALUES(?,?) ON CONFLICT(email) DO UPDATE SET tags=excluded.tags', b.email, JSON.stringify([...tags, c.tag].slice(-12)));
    }
    if (rule.action === 'email_client' || rule.action === 'email_team') {
      if (!mail.configured()) throw new Error('mail is not set up');
      const to = rule.action === 'email_client' ? b.email : c.to || bookingHosts(b.id).map((h) => h.email);
      await mail.send(to, plain(fill(c.subject, values).replace(/[\r\n]+/g, ' '), fill(c.body, values), { company: company(), accent: accent() }));
    }
    if (rule.action === 'webhook') {
      const body = { event: rule.trigger, id: b.id, status: b.status, start: new Date(b.start).toISOString(), end: new Date(b.end).toISOString(), time_zone: b.tz, meeting: v.type, meeting_link: v.type_slug, client: { name: b.name, email: b.email, phone: b.phone, company: b.company },
        hosts: bookingHosts(b.id).map((h) => ({ name: h.name, email: h.email })), answers: JSON.parse(b.answers), source: b.source, rating: b.rating, join: v.join, manage: values.link };
      const stamp = String(Math.floor(now() / 1000)), secret = c.secret ? vault.open(c.secret) : '';
      await post(c.url, body, secret ? { 'x-booking-time': stamp, 'x-booking-signature': crypto.createHmac('sha256', secret).update(`${stamp}.${JSON.stringify(body)}`).digest('hex') } : {}, open);
    }
    if (rule.action === 'task') {
      const token = vault.open(db.setting('tasks_token')), base = db.setting('tasks_url', 'https://tasks.digi-tell.co');
      if (!token) throw new Error('Tasks is not connected');
      const host = bookingHosts(b.id)[0], today = dateIn(now(), host ? host.tz : homeTz());
      await post(`${base}/api/v1/create_task`, { title: fill(c.title, values), description: fill(c.body || '', values), assignee: c.assignee || (host && (host.tasks_name || host.name_en || host.name)) || undefined, client: b.company || undefined, due_on: addDays(today, c.days || 0) }, { authorization: `Bearer ${token}` }, open);
    }
    return 'done';
  }

  async function work() {
    for (const r of db.all("SELECT * FROM runs WHERE state='waiting' AND due<=? ORDER BY due LIMIT 40", now())) {
      const rule = db.get('SELECT * FROM rules WHERE id=?', r.rule_id), b = read(r.booking_id);
      const timed = ['before', 'after'].includes(rule.trigger);
      if (!rule.active || now() - r.due > DAY || (timed && (b.start !== r.for_start || ['cancelled', 'no_show'].includes(b.status)))) { db.run("UPDATE runs SET state='dropped' WHERE id=?", r.id); continue; }
      // Claimed first: a crash may lose one run but never repeats it.
      db.run("UPDATE runs SET state='working', tries=tries+1 WHERE id=?", r.id);
      try { db.run("UPDATE runs SET state=?, done=?, error='' WHERE id=?", await act(rule, b), now(), r.id); }
      catch (e) { const last = r.tries + 1 >= 4; db.run('UPDATE runs SET state=?, error=?, due=?, done=? WHERE id=?', last ? 'failed' : 'waiting', String(e.message).slice(0, 200), now() + 5 * MIN * (r.tries + 1), now(), r.id); }
    }
  }
  return { TRIGGERS, ACTIONS, fire, backfill, work };
};
module.exports.post = post;
module.exports.isInner = isInner;
