// سيرفر فكرني: بيخزن بيانات متشفرة بس، ومفيش عنده أي مفتاح يفكها.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { startRates } from './rates.js';
import { startPush, goodEndpoint } from './push.js';

const scrypt = promisify(crypto.scrypt);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DAY = 86400e3;
const SESSION_DAYS = 90;
const MAX_BODY = 6 * 1024 * 1024;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.apk': 'application/vnd.android.package-archive' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const b64 = (min, max) => (v) => typeof v === 'string' && v.length >= min && v.length <= max && /^[A-Za-z0-9+/=]+$/.test(v);
const isSalt = b64(20, 64), isAuth = b64(40, 64), isWrap = b64(60, 200), isVault = b64(20, MAX_BODY), isPush = b64(120, 4000), isWidget = b64(40, 12000);
const isEmail = (v) => typeof v === 'string' && v.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

class HttpError extends Error { constructor(status, code, extra) { super(code); this.status = status; this.code = code; this.extra = extra; } }

export function createApp({ dataDir = path.join(ROOT, 'data'), rates = true, push = true, site = 'http://localhost', fetcher = fetch, secure = false, trustProxy = false } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'fakkarni.db'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, auth TEXT NOT NULL, wrap TEXT NOT NULL, rec_auth TEXT NOT NULL, rec_wrap TEXT NOT NULL, vault TEXT, version INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS widgets(id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
  const kv = {
    get: (k) => { const r = db.prepare('SELECT v FROM kv WHERE k=?').get(k); return r ? JSON.parse(r.v) : null; },
    set: (k, v) => db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v)),
  };
  if (!kv.get('pepper')) kv.set('pepper', crypto.randomBytes(32).toString('hex'));
  const pepper = kv.get('pepper');
  const feed = startRates(kv, rates);
  const pusher = startPush(db, kv, { site, on: push, fetcher });

  const hash = async (secret, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${(await scrypt(secret, salt, 32)).toString('hex')}`;
  const verify = async (secret, stored) => {
    const h = await hash(secret, stored.split(':')[0]);
    return crypto.timingSafeEqual(Buffer.from(h), Buffer.from(stored));
  };
  const DUMMY = `${'0'.repeat(32)}:${'0'.repeat(64)}`;

  // حد للمحاولات: لكل حساب ولكل عنوان
  const hits = new Map();
  const limit = (key, max, windowMs) => {
    const now = Date.now(), h = hits.get(key);
    if (!h || h.until < now) { hits.set(key, { n: 1, until: now + windowMs }); return; }
    if (++h.n > max) throw new HttpError(429, 'too_many');
  };
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, h] of hits) if (h.until < now) hits.delete(k);
    db.prepare('DELETE FROM sessions WHERE expires<?').run(now);
  }, 600e3);
  sweep.unref();

  const ipOf = (req) => (trustProxy && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;
  const cookie = (token, age) => `fk=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${secure ? '; Secure' : ''}`;
  const tokenOf = (req) => (/(?:^|;\s*)fk=([a-f0-9]{64})/.exec(req.headers.cookie || '') || [])[1];
  const login = (res, uid) => {
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(sha(token), uid, Date.now() + SESSION_DAYS * DAY);
    res.setHeader('Set-Cookie', cookie(token, SESSION_DAYS * 86400));
  };
  const userOf = (req) => {
    const t = tokenOf(req);
    const u = t && db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?').get(sha(t), Date.now());
    if (!u) throw new HttpError(401, 'login');
    return u;
  };
  const body = async (req) => {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new HttpError(415, 'json_only');
    const parts = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > MAX_BODY) throw new HttpError(413, 'too_big'); parts.push(c); }
    try { const b = JSON.parse(Buffer.concat(parts).toString('utf8')); if (b && typeof b === 'object') return b; } catch { /* below */ }
    throw new HttpError(400, 'bad_json');
  };
  const need = (ok) => { if (!ok) throw new HttpError(400, 'bad_input'); };
  const mail = (b) => { need(isEmail(b.email)); return b.email.trim().toLowerCase(); };
  const byEmail = (e) => db.prepare('SELECT * FROM users WHERE email=?').get(e);
  const checkPassword = async (req, u, auth) => {
    limit(`pw:${u.id}`, 10, 900e3); need(isAuth(auth));
    if (!await verify(auth, u.auth)) throw new HttpError(403, 'wrong_password');
  };

  const routes = {
    'GET /api/meta': () => ({ apk: fs.existsSync(path.join(dataDir, 'fakkarni.apk')) }),
    'GET /api/rates': () => feed.current(),
    'GET /api/push/key': () => ({ key: pusher.key }),
    'POST /api/push': async (req) => {
      const u = userOf(req), b = await body(req), now = Date.now();
      limit(`push:${u.id}`, 120, 3600e3);
      need(goodEndpoint(b.endpoint) && Array.isArray(b.jobs) && b.jobs.length <= 60);
      need(b.jobs.every((j) => j && Number.isInteger(j.at) && j.at > now - DAY && j.at < now + 400 * DAY && isPush(j.body)));
      pusher.save(u.id, b.endpoint, b.jobs);
      return { ok: true };
    },
    // ملخص الويدجت متشفر بمفتاح مش عندنا. الرابط بيتعرف برقم سري بنحفظ بصمته بس.
    'GET /api/widget': (req) => {
      limit(`wid:${ipOf(req)}`, 600, 900e3);
      const w = db.prepare('SELECT body FROM widgets WHERE id=?').get(sha((/^Bearer ([a-f0-9]{48})$/.exec(req.headers.authorization || '') || [])[1] || ''));
      if (!w) throw new HttpError(404, 'no_widget');
      return { body: w.body };
    },
    'POST /api/widget': async (req) => {
      const u = userOf(req), b = await body(req);
      limit(`widp:${u.id}`, 200, 3600e3);
      need(b.id === '' || (typeof b.id === 'string' && /^[a-f0-9]{48}$/.test(b.id) && isWidget(b.body)));
      if (b.id && db.prepare('SELECT 1 FROM widgets WHERE id=? AND user_id<>?').get(sha(b.id), u.id)) throw new HttpError(409, 'conflict');
      db.prepare('DELETE FROM widgets WHERE user_id=?').run(u.id);
      if (b.id) db.prepare('INSERT INTO widgets VALUES(?,?,?)').run(sha(b.id), u.id, b.body);
      return { ok: true };
    },
    'POST /api/salt': async (req) => {
      limit(`ip:${ipOf(req)}`, 60, 900e3);
      const email = mail(await body(req)), u = byEmail(email);
      // حساب مش موجود بياخد رد شكله عادي، عشان محدش يعرف مين مسجل
      return { salt: u ? u.salt : crypto.createHmac('sha256', pepper).update(email).digest().subarray(0, 16).toString('base64') };
    },
    'POST /api/register': async (req, res) => {
      limit(`reg:${ipOf(req)}`, 20, 3600e3);
      const b = await body(req), email = mail(b);
      need(isSalt(b.salt) && isAuth(b.auth) && isWrap(b.wrap) && isAuth(b.recAuth) && isWrap(b.recWrap) && isVault(b.vault));
      const [a, r] = [await hash(b.auth), await hash(b.recAuth)];
      if (byEmail(email)) throw new HttpError(409, 'email_taken');
      const { lastInsertRowid } = db.prepare('INSERT INTO users(email,salt,auth,wrap,rec_auth,rec_wrap,vault,version,created) VALUES(?,?,?,?,?,?,?,1,?)')
        .run(email, b.salt, a, b.wrap, r, b.recWrap, b.vault, new Date().toISOString());
      login(res, lastInsertRowid);
      return { version: 1 };
    },
    'POST /api/login': async (req, res) => {
      const b = await body(req), email = mail(b);
      limit(`ip:${ipOf(req)}`, 60, 900e3); limit(`login:${email}`, 10, 900e3); need(isAuth(b.auth));
      const u = byEmail(email);
      if (!await verify(b.auth, u ? u.auth : DUMMY) || !u) throw new HttpError(401, 'wrong_login');
      hits.delete(`login:${email}`); login(res, u.id);
      return { wrap: u.wrap, vault: u.vault, version: u.version };
    },
    'POST /api/recover': async (req, res) => {
      const b = await body(req), email = mail(b);
      limit(`ip:${ipOf(req)}`, 60, 900e3); limit(`rec:${email}`, 10, 900e3); need(isAuth(b.recAuth));
      const u = byEmail(email);
      if (!await verify(b.recAuth, u ? u.rec_auth : DUMMY) || !u) throw new HttpError(401, 'wrong_code');
      if (!b.auth) return { recWrap: u.rec_wrap };
      need(isSalt(b.salt) && isAuth(b.auth) && isWrap(b.wrap));
      const a = await hash(b.auth);
      db.prepare('UPDATE users SET salt=?,auth=?,wrap=? WHERE id=?').run(b.salt, a, b.wrap, u.id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id); pusher.clear(u.id);
      login(res, u.id);
      return { vault: u.vault, version: u.version };
    },
    'POST /api/logout': async (req, res) => {
      await body(req); const t = tokenOf(req);
      if (t) db.prepare('DELETE FROM sessions WHERE token=?').run(sha(t));
      res.setHeader('Set-Cookie', cookie('', 0));
      return { ok: true };
    },
    'GET /api/vault': (req, _res, url) => {
      const u = userOf(req);
      return Number(url.searchParams.get('have')) === u.version ? { version: u.version } : { version: u.version, vault: u.vault };
    },
    'PUT /api/vault': async (req) => {
      const u = userOf(req), b = await body(req);
      need(isVault(b.vault) && Number.isInteger(b.version));
      const { changes } = db.prepare('UPDATE users SET vault=?,version=version+1 WHERE id=? AND version=?').run(b.vault, u.id, b.version);
      if (!changes) { const c = db.prepare('SELECT vault,version FROM users WHERE id=?').get(u.id); throw new HttpError(409, 'conflict', c); }
      return { version: b.version + 1 };
    },
    'POST /api/unwrap': async (req) => {
      const u = userOf(req), b = await body(req);
      await checkPassword(req, u, b.auth);
      return { wrap: u.wrap };
    },
    'POST /api/password': async (req, res) => {
      const u = userOf(req), b = await body(req);
      await checkPassword(req, u, b.old);
      need(isSalt(b.salt) && isAuth(b.auth) && isWrap(b.wrap));
      const a = await hash(b.auth);
      db.prepare('UPDATE users SET salt=?,auth=?,wrap=? WHERE id=?').run(b.salt, a, b.wrap, u.id);
      if (b.recAuth) { need(isAuth(b.recAuth) && isWrap(b.recWrap)); db.prepare('UPDATE users SET rec_auth=?,rec_wrap=? WHERE id=?').run(await hash(b.recAuth), b.recWrap, u.id); }
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id); pusher.clear(u.id);
      login(res, u.id);
      return { ok: true };
    },
    'POST /api/delete': async (req, res) => {
      const u = userOf(req), b = await body(req);
      await checkPassword(req, u, b.auth);
      db.prepare('DELETE FROM users WHERE id=?').run(u.id);
      // من غير دي النسخة الممسوحة بتفضل في ملف الـWAL
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      res.setHeader('Set-Cookie', cookie('', 0));
      return { ok: true };
    },
  };

  const send = (res, status, obj) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  };
  const file = (res, full, head) => {
    let st; try { st = fs.statSync(full); } catch { /* 404 */ }
    if (!st?.isFile()) { res.writeHead(404); return res.end(); }
    const long = /[\\/](fonts|emoji|img)[\\/]/.test(full);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': long ? 'public, max-age=2592000' : 'no-cache' });
    if (head) return res.end();
    fs.createReadStream(full).pipe(res);
  };

  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const url = new URL(req.url, 'http://x');
      const route = routes[`${req.method} ${url.pathname}`];
      if (route) return send(res, 200, await route(req, res, url));
      if (url.pathname.startsWith('/api/') || !['GET', 'HEAD'].includes(req.method)) throw new HttpError(404, 'not_found');
      const head = req.method === 'HEAD';
      if (url.pathname === '/download/fakkarni.apk') return file(res, path.join(dataDir, 'fakkarni.apk'), head);
      const full = path.join(PUBLIC, path.normalize(decodeURIComponent(url.pathname)));
      if (full !== PUBLIC && !full.startsWith(PUBLIC + path.sep)) throw new HttpError(404, 'not_found');
      return file(res, url.pathname === '/' ? path.join(PUBLIC, 'index.html') : full, head);
    } catch (e) {
      if (!(e instanceof HttpError) && !(e instanceof URIError)) console.error(e);
      if (!res.headersSent) send(res, e.status || (e instanceof URIError ? 400 : 500), { error: e.code && e.status ? e.code : 'server', ...e.extra });
      else res.destroy();
    }
  });
  server.on('close', () => { clearInterval(sweep); feed.stop(); pusher.stop(); db.close(); });
  server.pusher = pusher;
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const prod = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT || 3000);
  createApp({ dataDir: process.env.DATA_DIR, secure: prod, trustProxy: prod, site: process.env.SITE_URL || 'http://localhost' }).listen(port, () => console.log(`فكرني شغال على ${port}`));
}
