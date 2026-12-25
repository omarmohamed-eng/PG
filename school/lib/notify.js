// الإشعارات: تتسجل جوه السيستم فوراً، والإشعار على الموبايل يستنى للصبح لو مش مستعجل ووقته هدوء
const webpush = require('web-push');
const words = require('./words');
const PUSH_HOSTS = /(^|\.)(googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

module.exports = function notifier({ q, clock, send = webpush.sendNotification }) {
  let keys = q("SELECT v FROM kv WHERE k = 'vapid'").get();
  if (!keys) { keys = { v: JSON.stringify(webpush.generateVAPIDKeys()) }; q("INSERT INTO kv (k, v) VALUES ('vapid', ?)").run(keys.v); }
  keys = JSON.parse(keys.v);
  const vapidDetails = { subject: process.env.PUSH_CONTACT || 'mailto:admin@example.com', ...keys };
  const notify = (s, uid, title, body = '', link = '', urgent = false) => { if (uid) q('INSERT INTO notes (school_id, user_id, title, body, link, urgent, at) VALUES (?,?,?,?,?,?,?)').run(s.id, uid, title, body, link, urgent ? 1 : 0, new Date(clock()).toISOString()); };
  function allowed(endpoint) { try { const u = new URL(endpoint); return u.protocol === 'https:' && PUSH_HOSTS.test(u.hostname); } catch { return false; } }
  let running = false;
  async function flush(isQuiet) {
    if (running) return; running = true;
    try {
      for (const n of q('SELECT n.*, s.country FROM notes n JOIN schools s ON s.id = n.school_id WHERE n.pushed = 0 ORDER BY n.id LIMIT 300').all()) {
        if (!n.urgent && isQuiet(n.school_id)) continue;
        q('UPDATE notes SET pushed = 1 WHERE id = ?').run(n.id);
        for (const p of q('SELECT * FROM push_subs WHERE user_id = ?').all(n.user_id)) {
          try { await send(JSON.parse(p.sub), JSON.stringify({ title: words(n.country, n.title), body: words(n.country, n.body), link: n.link }), { vapidDetails, TTL: 3600, timeout: 8000, urgency: n.urgent ? 'high' : 'normal' }); }
          catch (e) { if (e.statusCode === 404 || e.statusCode === 410) q('DELETE FROM push_subs WHERE endpoint = ?').run(p.endpoint); }
        }
      }
    } finally { running = false; }
  }
  return { notify, flush, allowed, publicKey: keys.publicKey };
};
