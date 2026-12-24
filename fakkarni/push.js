// بيبعت التذكيرات في معادها. المحتوى جاي متشفر من جهاز المستخدم، والسيرفر مابيقدرش يقراه.
import crypto from 'node:crypto';
const b64u = (b) => Buffer.from(b).toString('base64url');
// بنبعت لخدمات الإشعارات المعروفة بس، عشان محدش يستخدم السيرفر يكلم عناوين تانية
export const goodEndpoint = (s) => { try { const u = new URL(s); return s.length < 1000 && u.protocol === 'https:' && !u.port && !u.username && (u.hostname === 'fcm.googleapis.com' || u.hostname === 'updates.push.services.mozilla.com' || /^[\w.-]+\.(push\.apple\.com|notify\.windows\.com|push\.services\.mozilla\.com)$/.test(u.hostname)); } catch { return false; } };

export function vapidKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), j = publicKey.export({ format: 'jwk' });
  return { pub: b64u(Buffer.concat([Buffer.of(4), Buffer.from(j.x, 'base64url'), Buffer.from(j.y, 'base64url')])), priv: privateKey.export({ format: 'jwk' }) };
}
export function vapidHeader(endpoint, keys, site, now = Date.now()) {
  const head = `${b64u('{"typ":"JWT","alg":"ES256"}')}.${b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: site }))}`;
  const sig = crypto.sign('sha256', Buffer.from(head), { key: crypto.createPrivateKey({ key: keys.priv, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${b64u(sig)}, k=${keys.pub}`;
}

export function startPush(db, kv, { site, on = true, fetcher = fetch }) {
  db.exec(`CREATE TABLE IF NOT EXISTS push_subs(endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS push_jobs(id INTEGER PRIMARY KEY, endpoint TEXT NOT NULL REFERENCES push_subs(endpoint) ON DELETE CASCADE, at INTEGER NOT NULL, body BLOB NOT NULL);
    CREATE INDEX IF NOT EXISTS push_at ON push_jobs(at);`);
  if (!kv.get('vapid')) kv.set('vapid', vapidKeys());
  const keys = kv.get('vapid');
  const one = async (j) => {
    const done = () => db.prepare('DELETE FROM push_jobs WHERE id=?').run(j.id);
    try {
      const r = await fetcher(j.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15e3), headers: { TTL: '43200', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: vapidHeader(j.endpoint, keys, site) }, body: j.body });
      await r.body?.cancel?.();
      if (r.ok) return done();
      if (r.status === 404 || r.status === 410) return db.prepare('DELETE FROM push_subs WHERE endpoint=?').run(j.endpoint);
      console.error('push', new URL(j.endpoint).hostname, r.status);
      if (r.status < 500 && r.status !== 429) done();
    } catch (e) { console.error('push', e.message); }
  };
  let busy = false;
  const tick = async () => {
    if (busy) return; busy = true;
    try {
      const now = Date.now();
      db.prepare('DELETE FROM push_jobs WHERE at<?').run(now - 12 * 3600e3);
      const due = db.prepare('SELECT * FROM push_jobs WHERE at<=? ORDER BY at LIMIT 200').all(now);
      for (let i = 0; i < due.length; i += 10) await Promise.all(due.slice(i, i + 10).map(one));
    } finally { busy = false; }
  };
  const timer = on ? setInterval(() => tick().catch((e) => console.error('push', e)), 30e3) : null; timer?.unref();
  return {
    key: keys.pub, tick, stop: () => clearInterval(timer),
    save(uid, endpoint, jobs) {
      db.exec('BEGIN');
      try {
        db.prepare('DELETE FROM push_subs WHERE endpoint=?').run(endpoint);
        const n = db.prepare('SELECT count(*) n FROM push_subs WHERE user_id=?').get(uid).n;
        if (n >= 10) db.prepare('DELETE FROM push_subs WHERE rowid IN (SELECT rowid FROM push_subs WHERE user_id=? ORDER BY rowid LIMIT ?)').run(uid, n - 9);
        if (jobs.length) { db.prepare('INSERT INTO push_subs VALUES(?,?)').run(endpoint, uid); const q = db.prepare('INSERT INTO push_jobs(endpoint,at,body) VALUES(?,?,?)'); for (const j of jobs) q.run(endpoint, j.at, Buffer.from(j.body, 'base64')); }
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    clear: (uid) => db.prepare('DELETE FROM push_subs WHERE user_id=?').run(uid),
  };
}
