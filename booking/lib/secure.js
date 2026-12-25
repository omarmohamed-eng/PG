const crypto = require('crypto');

const token = (n = 24) => crypto.randomBytes(n).toString('base64url');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

function hashPass(p) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(p, salt, 32).toString('hex')}`;
}
function checkPass(p, stored) {
  const [salt, key] = (stored || `${'0'.repeat(32)}:${'0'.repeat(64)}`).split(':');
  const got = crypto.scryptSync(String(p), Buffer.from(salt, 'hex'), 32);
  return crypto.timingSafeEqual(got, Buffer.from(key, 'hex')) && !!stored;
}

// Encrypts stored credentials (Google tokens, the mail password) with APP_SECRET.
function box(secret) {
  const key = crypto.createHash('sha256').update(secret).digest();
  return {
    seal(text) {
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
    },
    open(data) {
      if (!data) return '';
      const b = Buffer.from(data, 'base64');
      const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    },
  };
}

function limiter(max, windowMs) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
    const h = hits.get(key);
    if (!h || h.until < now) { hits.set(key, { n: 1, until: now + windowMs }); return true; }
    return ++h.n <= max;
  };
}
module.exports = { token, sha, hashPass, checkPass, box, limiter };
