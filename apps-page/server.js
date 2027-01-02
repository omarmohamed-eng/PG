// DigiTell Apps: one page that opens every app. Sign-in is checked by DigiTell Tasks; no password is kept or logged here.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { makeTeams } from './teams.js';

const here = dirname(fileURLToPath(import.meta.url));
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const DAYS = 30, STAFF_DAYS = 7;
const sha = (s) => createHash('sha256').update(s).digest('hex');
const DEMO_PERSON = { email: 'demo@example.com', name: 'عمر' };

export function makeServer(env = process.env) {
  const catalog = JSON.parse(readFileSync(env.APPS_FILE || join(here, 'apps.json'), 'utf8'));
  const dataDir = env.DATA_DIR || join(here, 'data');
  mkdirSync(dataDir, { recursive: true });
  // Client dashboards are listed in a file on the server only, because this code is public. Their groups come before what we sell.
  const extra = join(dataDir, 'extra.json');
  if (existsSync(extra)) {
    try {
      const x = JSON.parse(readFileSync(extra, 'utf8')), at = catalog.groups.findIndex((g) => g.id === 'sell');
      const groups = catalog.groups.toSpliced(at < 0 ? catalog.groups.length : at, 0, ...x.groups), known = new Set(catalog.apps.map((a) => a.id));
      for (const a of x.apps) {
        if (!/^[a-z]+$/.test(a.id) || known.has(a.id) || !a.name || !/^https:\/\//.test(a.url) || !groups.some((g) => g.id === a.group)) throw new Error(`bad entry: ${a.id}`);
        known.add(a.id);
      }
      catalog.groups = groups;
      catalog.apps.push(...x.apps);
    } catch (e) {
      console.error('[extra.json] left out:', e.message);
    }
  }
  const ids = new Set(catalog.apps.map((a) => a.id));
  const db = new DatabaseSync(join(dataDir, 'apps.db'));
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS opens(email TEXT, app TEXT, at INTEGER NOT NULL, PRIMARY KEY(email, app));
    CREATE TABLE IF NOT EXISTS pins(email TEXT, app TEXT, at INTEGER NOT NULL, PRIMARY KEY(email, app));`);
  // Nobody comes in until their email is on the list.
  const allowed = new Set(String(env.ALLOWED_EMAILS || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean));
  const demo = env.DEMO === '1';
  if (demo) allowed.add(DEMO_PERSON.email);
  const teams = makeTeams({ db, dataDir, catalog, allowed, titlesUrl: env.TITLES_URL || undefined });
  const secure = String(env.PUBLIC_URL || '').startsWith('https:');

  const tries = new Map();
  const tooMany = (key, n) => {
    const t = Date.now(), l = (tries.get(key) || []).filter((x) => t - x < 9e5);
    if (l.length >= n) return true;
    l.push(t);
    tries.set(key, l);
    if (tries.size > 10000) for (const [k, v] of tries) if (t - v.at(-1) > 9e5) tries.delete(k);
    return false;
  };

  /** Asks Tasks. Gives { name } when the password is right, null when it is wrong. */
  async function askTasks(email, password) {
    const url = env.DIGITELL_LOGIN_URL, ask = (to, o = {}, ms = 4000) => fetch(new URL(to, url), { redirect: 'manual', signal: AbortSignal.timeout(ms), ...o });
    if (!url) throw new Error('DIGITELL_LOGIN_URL is not set');
    const r = await ask(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) }, 8000);
    if (r.status === 429) return { wait: true };
    if (r.status === 401) return null;
    const cookie = r.status === 200 && /(?:^|[\s,;])(tid=[\w-]+)/.exec(r.headers.get('set-cookie') || '')?.[1];
    if (!cookie) throw new Error(`unexpected answer ${r.status}`);
    const headers = { cookie };
    let name = '', team = '', known = false;
    try {
      const me = (await (await ask('/api/boot', { headers })).json()).me;
      name = String(me?.name || '').trim().slice(0, 80);
      team = me?.team || '';
      known = !!me;
    } catch { /* they come in without the name */ }
    ask('/api/logout', { method: 'POST', headers }).catch(() => {}); // the session it opened over there is not needed
    return { name, team, known };
  }

  const cookieOf = (req) => /(?:^|;\s*)apps_sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
  const whoIs = (req) => {
    if (demo) return DEMO_PERSON;
    const c = cookieOf(req), s = c && db.prepare('SELECT * FROM sessions WHERE token_hash=?').get(sha(c));
    return s && s.expires_at > Date.now() && (allowed.has(s.email) || (teams.isStaff(s.email) && teams.teamOf(s.email))) ? s : null;
  };
  const setCookie = (v, age) => `apps_sid=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;

  // An app counts as down after two failed checks in a row, so one slow answer does not raise a flag.
  const fails = new Map();
  async function check() {
    await Promise.all(catalog.apps.filter((a) => !a.soon).map(async (a) => {
      let ok = false;
      try {
        const r = await fetch(a.url, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
        ok = r.status < 500 && r.status !== 404;
        await r.body?.cancel();
      } catch { /* no answer */ }
      fails.set(a.id, ok ? 0 : (fails.get(a.id) || 0) + 1);
    }));
  }
  const down = (id) => (fails.get(id) || 0) >= 2;
  let timer;
  if (env.CHECK_APPS !== '0') {
    check();
    timer = setInterval(check, 12e4);
    timer.unref();
  }

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };
  const file = (req, res, path, cache = 'no-cache') => {
    const body = readFileSync(path), etag = `"${sha(body).slice(0, 20)}"`;
    const headers = { etag, 'cache-control': cache, 'content-type': MIME[extname(path)] || 'application/octet-stream' };
    if (req.headers['if-none-match'] === etag) return res.writeHead(304, headers).end();
    res.writeHead(200, headers).end(req.method === 'HEAD' ? undefined : body);
  };
  const readBody = async (req) => {
    let s = '';
    for await (const c of req) if ((s += c).length > 5000) throw Object.assign(new Error('too big'), { status: 413 });
    try { return JSON.parse(s) || {}; } catch { throw Object.assign(new Error('bad json'), { status: 400 }); }
  };
  const coverOf = (id) => [join(dataDir, 'covers', `${id}.jpg`), join(here, 'public/covers', `${id}.jpg`)].find(existsSync);

  // Logos of the products our apps replace: files on the server only, seen after a sign-in.
  const logoOf = (a) => a.like && [join(dataDir, 'like', `${a.like.toLowerCase()}.svg`)].find(existsSync);

  async function handle(req, res) {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname), get = req.method === 'GET' || req.method === 'HEAD';
    if (path === '/healthz') return send(res, 200, { ok: true });
    if (path.startsWith('/api/')) {
      if (!get && !/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'json_only' });
      if (path === '/api/login' && req.method === 'POST') {
        const b = await readBody(req), email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
        const ip = env.TRUST_PROXY === '1' ? String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim() : req.socket.remoteAddress;
        if (!email || !password) return send(res, 400, { error: 'bad_login' });
        if (tooMany(`ip:${ip}`, 30) || tooMany(`e:${email}`, 8)) return send(res, 429, { error: 'wait' });
        let who;
        try { who = await askTasks(email, password); } catch (e) {
          console.error('[login] Tasks did not answer:', e.message);
          return send(res, 503, { error: 'tasks_down' });
        }
        if (who?.wait) return send(res, 429, { error: 'wait' });
        if (!who) return send(res, 401, { error: 'bad_login' });
        const full = allowed.has(email), team = teams.teamFrom(who.team);
        if (who.known) team ? teams.remember(email, team) : teams.forget(email);
        // The rest of the company comes in by the team they have in Tasks, and sees the team tools only.
        if (!full && teams.isStaff(email) && !who.known) return send(res, 503, { error: 'tasks_down' });
        if (!full && !(teams.isStaff(email) && team)) return send(res, 403, { error: 'not_allowed' });
        tries.delete(`e:${email}`);
        const t = randomBytes(32).toString('base64url');
        db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());
        db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(sha(t), email, who.name, Date.now() + (full ? DAYS : STAFF_DAYS) * 864e5);
        return send(res, 200, { ok: true }, { 'set-cookie': setCookie(t, (full ? DAYS : STAFF_DAYS) * 86400) });
      }
      const me = whoIs(req);
      if (!me) return send(res, 401, { error: 'sign_in' });
      if (path === '/api/logout' && req.method === 'POST') {
        db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(cookieOf(req) || ''));
        return send(res, 200, { ok: true }, { 'set-cookie': setCookie('', 0) });
      }
      if (path === '/api/teams' && get) return send(res, 200, teams.list(me, { cover: (id) => !!coverOf(id), down }));
      if (path.startsWith('/api/tools') && req.method === 'POST') {
        const b = await readBody(req);
        try {
          if (path === '/api/tools') return send(res, 200, teams.save(me, b));
          if (path === '/api/tools/remove') return send(res, 200, teams.remove(me, b));
          if (path === '/api/tools/look') return tooMany(`look:${me.email}`, 60) ? send(res, 429, { error: 'wait' }) : send(res, 200, await teams.look(me, b));
        } catch (e) {
          if (!e.public) throw e;
          return send(res, e.status, { error: e.public });
        }
      }
      if (!allowed.has(me.email)) return send(res, 403, { error: 'not_allowed' });
      if (path === '/api/apps' && get)
        return send(res, 200, {
          me: { name: me.name, email: me.email },
          groups: catalog.groups,
          apps: catalog.apps.map((a) => ({ ...a, cover: !!coverOf(a.id), logo: !!logoOf(a), down: down(a.id) })),
          recent: db.prepare('SELECT app FROM opens WHERE email=? ORDER BY at DESC').all(me.email).map((x) => x.app).filter((x) => ids.has(x)),
          pins: db.prepare('SELECT app FROM pins WHERE email=? ORDER BY at').all(me.email).map((x) => x.app).filter((x) => ids.has(x)),
        });
      if ((path === '/api/open' || path === '/api/pin') && req.method === 'POST') {
        const b = await readBody(req);
        if (!ids.has(b.app)) return send(res, 404, { error: 'no_app' });
        if (path === '/api/open') db.prepare('INSERT INTO opens VALUES(?,?,?) ON CONFLICT DO UPDATE SET at=excluded.at').run(me.email, b.app, Date.now());
        else if (b.on) db.prepare('INSERT OR IGNORE INTO pins VALUES(?,?,?)').run(me.email, b.app, Date.now());
        else db.prepare('DELETE FROM pins WHERE email=? AND app=?').run(me.email, b.app);
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'not_found' });
    }
    if (!get) return send(res, 405, { error: 'method' });
    if (path.startsWith('/like/')) {
      const me = whoIs(req);
      if (!me || !allowed.has(me.email)) return send(res, me ? 403 : 401, { error: me ? 'not_allowed' : 'sign_in' });
      const a = catalog.apps.find((x) => x.like && path === `/like/${x.like.toLowerCase()}.svg`), f = a && logoOf(a);
      return f ? file(req, res, f, 'private, no-cache') : send(res, 404, { error: 'not_found' });
    }
    const cover = /^\/covers\/([a-z]+)\.jpg$/.exec(path);
    if (path.startsWith('/covers')) {
      // Pictures show what is inside the apps, so they need a sign-in too.
      const me = whoIs(req);
      if (!me) return send(res, 401, { error: 'sign_in' });
      if (cover && !allowed.has(me.email) && !teams.seesCover(me, cover[1])) return send(res, 403, { error: 'not_allowed' });
      const f = cover && ids.has(cover[1]) && coverOf(cover[1]);
      return f ? file(req, res, f, 'private, no-cache') : send(res, 404, { error: 'not_found' });
    }
    const root = join(here, 'public'), full = normalize(join(root, path === '/' ? 'index.html' : path));
    if (!full.startsWith(root + '/') || !extname(full) || !existsSync(full)) return send(res, 404, { error: 'not_found' });
    file(req, res, full);
  }

  const server = http.createServer((req, res) => {
    res.setHeader('content-security-policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('x-robots-tag', 'noindex');
    handle(req, res).catch((e) => {
      const status = e.status || (e instanceof URIError ? 400 : 500);
      if (status === 500) console.error(e);
      if (!res.headersSent) send(res, status, { error: 'failed' });
      else res.end();
    });
  });
  server.on('close', () => { clearInterval(timer); db.close(); });
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = makeServer(), port = Number(process.env.PORT || 3000);
  s.listen(port, () => console.log(`DigiTell Apps on ${port}`));
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { s.close(() => process.exit(0)); s.closeAllConnections(); });
}
