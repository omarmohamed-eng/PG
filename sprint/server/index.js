// The web server: sign-in, the API, live updates, files and the page itself.
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { all, dataDir, db, get, insert, open, run, setSetting, setting, val } from './db.js';
import { isAdmin, need, seeItem, visibleProjects } from './access.js';
import * as A from './auth.js';
import * as D from './admin.js';
import { audit } from './audit.js';
import * as Rules from './automation.js';
import { closeAll, online, subscribe, touched } from './bus.js';
import * as Dev from './dev.js';
import { person } from './from.js';
import * as I from './items.js';
import * as Live from './live.js';
import { importCsv, preview } from './importer.js';
import { FIELDS, FUNCS, compile } from './jql.js';
import { rpc } from './mcp.js';
import * as Est from './estimate.js';
import * as Plans from './plans.js';
import * as Promises from './promises.js';
import * as Welcome from './welcome.js';
import * as P from './projects.js';
import * as Q from './quality.js';
import * as R from './reports.js';
import { TEMPLATES } from './templates.js';
import * as W from './workspace.js';
import { bad, day, denied, minutes, missing, now, Oops } from './util.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BUILD = path.join(root, 'web', 'build');
const demo = () => process.env.DEMO === '1';
/** Which build of the page this server gives out. Open pages compare it with their own, and load again after an update. */
const buildId = (() => {
  try {
    return crypto
      .createHash('sha1')
      .update(fs.readFileSync(path.join(BUILD, 'index.html')))
      .digest('hex')
      .slice(0, 12);
  } catch {
    return '';
  }
})();
const cookie = (req) => /(?:^|;\s*)sprint=([^;]+)/.exec(req.headers.cookie || '')?.[1];
/** The browser keeps the cookie as long as it may. How long it counts is decided here, by its last use. */
const setCookie = (req, res, t) =>
  res.append(
    'set-cookie',
    `sprint=${t || ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${t ? 400 * 86400 : 0}${req.secure ? '; Secure' : ''}`,
  );
function reply(req, res, data) {
  if (res.headersSent) return;
  const s = JSON.stringify(data ?? { ok: true });
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  if (s.length > 2000 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    res.setHeader('content-encoding', 'gzip');
    res.setHeader('vary', 'accept-encoding');
    res.end(zlib.gzipSync(s, { level: 4 }));
  } else res.end(s);
}
const wrap = (fn) => async (req, res) => {
  try {
    reply(req, res, await fn(req.ctx || { ip: req.ip }, req, res));
  } catch (e) {
    fail(req, res, e);
  }
};
/** Files that came inside a form, at most five. */
const sent = (b) =>
  (b.files || []).slice(0, 5).map((f) => ({ name: f.name, mime: f.mime, data: Buffer.from(String(f.data || ''), 'base64') }));
function fail(req, res, e) {
  if (res.headersSent) return res.end();
  if (e instanceof Oops) return res.status(e.status).json({ error: e.code, ...e.extra });
  if (e.type === 'entity.too.large') return res.status(413).json({ error: 'too_big' });
  if (e.type === 'entity.parse.failed') return res.status(400).json({ error: 'bad_json' });
  console.error('[error]', req.method, req.path, e);
  return res.status(500).json({ error: 'server' });
}

export function boot(u) {
  const guest = u.role === 'guest',
    projects = visibleProjects(u, { archived: true }),
    ids = projects.map((p) => p.id);
  const people = all('SELECT * FROM users ORDER BY name').filter(
    (x) => !guest || x.id === u.id || ids.some((p) => get('SELECT 1 FROM project_members WHERE project_id=? AND user_id=?', p, x.id)),
  );
  return {
    me: W.me(u),
    users: people.map((x) => ({ ...A.userOut(x), github: guest ? undefined : JSON.parse(x.prefs || '{}').github || undefined })),
    teams: guest ? [] : W.teams(),
    projects: projects.map((p) => P.meta(u, p)),
    fields: all('SELECT * FROM fields WHERE project_id IS NULL ORDER BY sort, id').map((f) => ({
      ...f,
      project_id: undefined,
      options: JSON.parse(f.options),
      types: JSON.parse(f.types),
      required: !!f.required,
    })),
    filters: W.filters(u),
    dashboards: W.dashboards(u),
    plans: guest ? [] : Plans.plans(u),
    settings: D.publicSettings(),
    build: buildId,
    demo: demo(),
    jql: { fields: FIELDS, funcs: FUNCS },
    online: online(),
    admin: isAdmin(u),
  };
}

export function makeApp() {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
  app.use((req, res, next) => {
    if (process.env.TRUST_PROXY) Object.defineProperty(req, 'ip', { value: person(req) });
    res.set({
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
      'x-frame-options': 'SAMEORIGIN',
      'x-robots-tag': 'noindex, nofollow',
      'permissions-policy': 'camera=(), geolocation=(), microphone=(self)',
      'content-security-policy':
        "default-src 'self'; img-src 'self' https: data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'",
    });
    if (req.secure) res.set('strict-transport-security', 'max-age=31536000');
    next();
  });
  app.get('/healthz', (_, res) => {
    val('SELECT 1');
    res.type('text').send('ok');
  });
  // Calls from other systems: they carry their own proof, so no sign-in.
  app.post(
    '/hooks/github/:token',
    express.raw({ type: () => true, limit: '25mb' }),
    wrap((c, q) => Dev.github(q.params.token, q.get('x-github-event'), q.body.toString('utf8'), q.get('x-hub-signature-256'))),
  );
  app.post(
    '/hooks/in/:token',
    express.json({ limit: '1mb' }),
    wrap((c, q) => {
      A.limit(`hook:${q.params.token}`, 600, 10);
      Rules.hook(q.params.token, q.body);
      return { ok: true };
    }),
  );

  // A search that Google Sheets or Excel reads by itself. Its address is the proof.
  app.get('/live/:token.csv', (req, res) => {
    res.set({ 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'private, max-age=60' });
    try {
      A.limit(`live:${req.ip}`, 600);
      const text = Live.csv(req.params.token);
      // Excel needs the mark that says the text is UTF-8. Google shows it as a letter in the first cell.
      res.end(/google/i.test(req.get('user-agent') || '') ? text : `\uFEFF${text}`);
    } catch (e) {
      if (!e.status) console.error(e);
      res
        .status(e.status || 500)
        .type('text')
        .send(e.status === 429 ? 'Too many requests. Try again in a few minutes.' : 'This link is turned off.');
    }
  });

  const json = express.json({ limit: '2mb' }),
    big = express.json({ limit: '60mb' }),
    raw = express.raw({ type: () => true, limit: '101mb' });
  const api = express.Router();
  app.use('/api', api);
  api.use((req, res, next) => {
    req.ctx = { ip: req.ip, via: 'user' };
    next();
  });
  const guard = (req, res, next) => (A.allowedIp(req.ip) ? next() : fail(req, res, denied('ip_blocked')));
  // ---- before signing in
  api.get(
    '/public/forms/:token',
    wrap((c, q) => W.publicForm(q.params.token)),
  );
  api.post(
    '/public/forms/:token',
    express.json({ limit: '22mb' }),
    wrap((c, q) => {
      W.answerPublic(q.params.token, q.body, sent(q.body), q.ip);
      return { ok: true };
    }),
  );
  api.get(
    '/public/share/:token',
    wrap((c, q) => {
      A.limit(`share:${q.ip}`, 200);
      return W.clientPage(q.params.token);
    }),
  );
  api.use(guard);
  api.get(
    '/hello',
    wrap(() => ({
      build: buildId,
      setup: A.needsSetup(),
      ...D.brand(),
      digitell: !!process.env.DIGITELL_LOGIN_URL,
      demo: demo()
        ? all(
            "SELECT * FROM users WHERE active=1 ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'member' THEN 2 ELSE 3 END, id LIMIT 12",
          ).map(A.userOut)
        : null,
    })),
  );
  api.get('/logo', (req, res) => {
    const f = D.logoFile();
    if (!f) return res.status(404).end();
    res.set({
      'content-type': f.mime,
      'cache-control': 'public, max-age=31536000, immutable',
      'content-security-policy': "default-src 'none'; sandbox",
    });
    return res.sendFile(f.path, { root: path.join(dataDir, 'files'), dotfiles: 'deny', cacheControl: false }, (e) => {
      if (e && !res.headersSent) res.status(404).end();
    });
  });
  const enter = (q, res, t) => {
    setCookie(q, res, t);
    return { ok: true };
  };
  const proof = (req, res, next) => (req.get('x-sprint') || req.bearer ? next() : fail(req, res, denied('no_header')));
  api.post(
    '/login',
    json,
    proof,
    wrap(async (c, q, res) => {
      const { user, who, token } = await A.login({ ...q.body, ip: q.ip, ua: q.get('user-agent') });
      if (who) W.arrive(user, who);
      return enter(q, res, token);
    }),
  );
  api.post(
    '/setup',
    json,
    proof,
    wrap(async (c, q, res) => enter(q, res, await A.setup(q.body, q.ip, q.get('user-agent')))),
  );
  api.get(
    '/join/:t',
    wrap((c, q) => {
      const i = A.invited(q.params.t);
      return { name: i.user.name, email: i.user.email };
    }),
  );
  api.post(
    '/join/:t',
    json,
    proof,
    wrap(async (c, q, res) => enter(q, res, await A.join(q.params.t, q.body, q.ip, q.get('user-agent')))),
  );
  api.post(
    '/demo',
    json,
    proof,
    wrap((c, q, res) => {
      if (!demo()) throw missing();
      const u = get('SELECT * FROM users WHERE id=? AND active=1', Number(q.body.userId));
      if (!u) throw missing();
      return enter(q, res, A.session(u.id, q.ip, q.get('user-agent')));
    }),
  );
  // ---- from here on, someone is signed in
  api.use((req, res, next) => {
    const b = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '')?.[1];
    const u = b ? A.whoHas(b) : A.whoIs(cookie(req), req.path === '/events' || !!req.get('x-idle'));
    if (!u) return fail(req, res, new Oops(401, 'sign_in'));
    req.bearer = b;
    req.ctx.user = u;
    if (b) req.ctx.via = 'api';
    next();
  });
  api.use((req, res, next) => (['GET', 'HEAD'].includes(req.method) ? next() : proof(req, res, next)));
  api.post(
    '/logout',
    wrap((c, q, res) => {
      A.logout(cookie(q));
      setCookie(q, res, null);
    }),
  );
  api.post(
    '/files',
    raw,
    wrap((c, q) => I.saveFile(c, null, { name: q.query.name, mime: q.get('content-type'), data: q.body })),
  );
  api.post(
    '/items/:key/files',
    raw,
    wrap((c, q) => I.saveFile(c, seeItem(c.user, q.params.key).id, { name: q.query.name, mime: q.get('content-type'), data: q.body })),
  );
  api.post(
    '/forms/:id/answer',
    big,
    wrap((c, q) => ({ key: W.answerForm(c, q.params.id, q.body, sent(q.body)) })),
  );
  api.post(
    '/import/preview',
    big,
    wrap((c, q) => {
      adm(c);
      return preview(q.body.text);
    }),
  );
  api.post(
    '/import',
    big,
    wrap((c, q) => {
      adm(c);
      return importCsv(c, q.body);
    }),
  );
  api.use(json);
  const G = (p, f) => api.get(p, wrap(f)),
    S = (p, f) => api.post(p, wrap(f)),
    U = (p, f) => api.patch(p, wrap(f)),
    X = (p, f) => api.delete(p, wrap(f));
  const adm = (c) => {
    if (!isAdmin(c.user)) throw denied();
  };

  G('/boot', (c) => boot(c.user));
  G('/events', (c, q, res) => {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    subscribe(res, c.user.id, () => A.stillIn(cookie(q), q.bearer));
  });
  G('/home', (c) => W.home(c.user));
  G('/find', (c, q) => W.find(c.user, q.query.q));
  U('/me', (c, q) => {
    W.saveMe(c.user, q.body);
    return W.me(get('SELECT * FROM users WHERE id=?', c.user.id));
  });
  S('/me/password', async (c, q) => {
    await A.setPassword(c.user, q.body, cookie(q));
  });
  G('/me/sessions', (c, q) => A.sessions(c.user, cookie(q)));
  X('/me/sessions', (c, q) => {
    A.endOthers(c.user, cookie(q));
  });
  X('/me/sessions/:id', (c, q) => {
    A.endSession(c.user, q.params.id);
  });
  G('/me/keys', (c) => A.keys(c.user));
  S('/me/keys', (c, q) => A.addKey(c, q.body.name));
  X('/me/keys/:id', (c, q) => {
    A.dropKey(c, q.params.id);
  });
  G('/me/live', (c) => Live.mine(c.user));
  S('/me/live', (c, q) => Live.make(c, q.body));
  U('/me/live/:id', (c, q) => Live.change(c, q.params.id, q.body));
  X('/me/live/:id', (c, q) => {
    Live.drop(c, q.params.id);
  });
  S('/stars/:kind/:id', (c, q) => ({ on: W.star(c.user, q.params.kind, q.params.id) }));
  S('/visits/project/:id', (c, q) => ({ welcome: Welcome.arrive(c.user, q.params.id) }));
  G('/welcome/:id', (c, q) => Welcome.page(c.user, q.params.id));
  S('/welcome/:id', (c, q) => ({ welcome: Welcome.mark(c.user, q.params.id, q.body) }));
  U('/welcome/:id', (c, q) => {
    Welcome.write(c, q.params.id, q.body);
  });
  G('/notes', (c, q) =>
    W.notes(c.user, {
      unread: q.query.unread === '1',
      kinds: q.query.kinds ? String(q.query.kinds).split(',') : null,
      before: q.query.before,
    }),
  );
  S('/notes/read', (c, q) => {
    W.readNotes(c.user, q.body.ids, q.body.on !== false);
  });
  S('/timer/:id', (c, q) => {
    W.startTimer(c.user, Number(q.params.id));
  });
  // The browser makes the file of a time sheet from what is on the page, and says so here.
  S('/time/saved', (c, q) => {
    audit(c, 'export', 'time sheet exported', null, `${day(q.body.from)} > ${day(q.body.to)}`);
  });
  X('/timer', (c, q) => W.stopTimer(c, { save: q.query.save !== '0', note: q.query.note }));

  // ---- items
  G('/search', (c, q) =>
    I.search(c.user, String(q.query.jql || ''), {
      limit: Number(q.query.limit) || 100,
      offset: Number(q.query.offset) || 0,
      idsOnly: q.query.ids === '1',
    }),
  );
  S('/search/check', (c, q) => {
    compile(String(q.body.jql || ''), c.user);
    return { ok: true };
  });
  const sheet = (res, name, text) => {
    res.set({
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${name}-${now().slice(0, 10)}.csv"`,
    });
    res.end(text);
  };
  G('/export.csv', (c, q, res) =>
    sheet(res, 'sprint', D.exportCsv(c, String(q.query.jql || ''), q.query.cols ? String(q.query.cols).split(',') : null)),
  );
  G('/items', (c, q) =>
    I.byIds(
      c.user,
      String(q.query.ids || '')
        .split(',')
        .map(Number)
        .filter(Boolean)
        .slice(0, 1000),
    ),
  );
  S('/items', (c, q) => {
    const id = I.create(c, q.body);
    return I.byIds(c.user, [id])[0];
  });
  S('/items/bulk', (c, q) => I.bulk(c, q.body.ids, q.body));
  const one = (c, k) => I.byIds(c.user, [seeItem(c.user, k).id])[0];
  const act = (p, f) =>
    S(`/items/:key${p}`, async (c, q) => {
      const r = await f(c, q.params.key, q.body, q);
      return {
        item: (() => {
          try {
            return one(c, q.params.key);
          } catch {
            return null;
          }
        })(),
        result: r,
      };
    });
  G('/items/:key', (c, q) => I.full(c.user, q.params.key));
  U('/items/:key', (c, q) => {
    I.change(c, q.params.key, q.body);
    return one(c, q.params.key);
  });
  X('/items/:key', (c, q) => I.remove(c, q.params.key));
  act('/move', (c, k, b) => I.move(c, k, b));
  act('/place', (c, k, b) => I.place(c, k, b));
  act('/comments', (c, k, b) => I.comment(c, k, b));
  act('/work', (c, k, b) => I.work(c, k, b));
  act('/links', (c, k, b) => I.link(c, k, b));
  act('/watch', (c, k) => I.toggle(c, 'watchers', k));
  act('/vote', (c, k) => I.toggle(c, 'votes', k));
  act('/approval', (c, k, b) => I.vote(c, k, b));
  act('/archive', (c, k, b) => I.archive(c, k, b.on !== false));
  act('/run/:rule', (c, k, b, q) => Rules.runManual(c.user, q.params.rule, seeItem(c.user, k).id));
  act('/goals', (c, k, b) => W.linkGoal(c, b.goalId, seeItem(c.user, k).id, b.on !== false));
  S('/items/:key/clone', (c, q) => I.byIds(c.user, [I.clone(c, q.params.key, q.body)])[0]);
  S('/items/:key/transfer', (c, q) => {
    const id = seeItem(c.user, q.params.key).id;
    I.transfer(c, id, q.body);
    return I.byIds(c.user, [id])[0];
  });
  act('/web', (c, k, b) => {
    const i = seeItem(c.user, k);
    need(c.user, i.project_id, 'edit');
    if (!/^https?:\/\/\S+$/i.test(b.url || '')) throw bad('bad_url');
    insert('web_links', { item_id: i.id, url: b.url.slice(0, 2000), title: String(b.title || b.url).slice(0, 200), created_at: now() });
    touched([i.id]);
  });
  X('/web/:id', (c, q) => {
    const w = get('SELECT * FROM web_links WHERE id=?', Number(q.params.id));
    if (!w) throw missing();
    need(c.user, seeItem(c.user, w.item_id).project_id, 'edit');
    run('DELETE FROM web_links WHERE id=?', w.id);
    touched([w.item_id]);
  });
  act('/watchers', (c, k, b) => {
    const i = seeItem(c.user, k);
    need(c.user, i.project_id, 'edit');
    run(
      b.on === false
        ? 'DELETE FROM watchers WHERE item_id=? AND user_id=?'
        : 'INSERT OR IGNORE INTO watchers (item_id,user_id) VALUES (?,?)',
      i.id,
      Number(b.userId),
    );
    touched([i.id]);
  });
  U('/comments/:id', (c, q) => {
    I.editComment(c, Number(q.params.id), q.body);
  });
  X('/comments/:id', (c, q) => {
    I.dropComment(c, Number(q.params.id));
  });
  S('/comments/:id/react', (c, q) => {
    I.react(c, Number(q.params.id), q.body.emoji);
  });
  X('/links/:id', (c, q) => {
    I.unlink(c, Number(q.params.id));
  });
  X('/work/:id', (c, q) => {
    I.dropWork(c, Number(q.params.id));
  });
  X('/files/:id', (c, q) => {
    I.dropFile(c, Number(q.params.id));
  });
  G('/files/:id/:name', (c, q, res) => {
    const f = get('SELECT * FROM files WHERE id=?', Number(q.params.id));
    if (!f) throw missing();
    if (f.item_id) seeItem(c.user, f.item_id);
    else if (f.user_id !== c.user.id && !get('SELECT 1 FROM users WHERE avatar_id=?', f.id) && !Welcome.shows(c.user, f.id))
      throw missing();
    const show =
      /^(image\/(png|jpe?g|gif|webp|avif)|video\/(mp4|webm)|audio\/|application\/pdf|text\/plain)/.test(f.mime) && q.query.dl !== '1';
    res.set({
      'content-type': show ? f.mime : 'application/octet-stream',
      'content-disposition': `${show ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'cache-control': 'private, max-age=31536000, immutable',
      ...(f.mime === 'application/pdf'
        ? {}
        : { 'content-security-policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox" }),
    });
    return new Promise((ok) => {
      res.sendFile(f.path, { root: path.join(dataDir, 'files'), dotfiles: 'deny', cacheControl: false }, (e) => {
        if (e && !res.headersSent) res.status(404).end();
        ok();
      });
    });
  });

  // ---- projects
  G('/templates', () => ({
    ready: Object.entries(TEMPLATES).map(([id, t]) => ({
      id,
      name: t.name,
      about: t.about,
      kind: t.kind,
      icon: t.icon,
      statuses: t.statuses.map((s) => s[0]),
      types: t.types.map((x) => ({ name: x.name, icon: x.icon, color: x.color })),
    })),
    own: D.templates(),
  }));
  X('/templates/:id', (c, q) => {
    D.dropTemplate(c, q.params.id);
  });
  G('/projects/numbers', (c) => P.numbers(c.user));
  G('/projects/key', (c, q) => ({ key: P.suggestKey(q.query.name) }));
  S('/projects', (c, q) => ({ id: P.createProject(c, q.body) }));
  const pid = (q) => Number(q.params.id);
  G('/projects/:id', (c, q) => P.meta(c.user, pid(q)));
  U('/projects/:id', (c, q) => {
    P.changeProject(c, pid(q), q.body);
    return P.meta(c.user, pid(q));
  });
  G('/projects/:id/items', (c, q) => {
    need(c.user, pid(q), 'view');
    return I.projectItems(c.user, pid(q));
  });
  S('/projects/:id/copy', (c, q) => ({ id: P.copyProject(c, pid(q), q.body) }));
  S('/projects/:id/archive', (c, q) => {
    P.archiveProject(c, pid(q), q.body.on !== false);
  });
  X('/projects/:id', (c, q) => {
    P.removeProject(c, pid(q), q.query.name);
  });
  S('/projects/:id/members', (c, q) => {
    P.setMember(c, pid(q), q.body.userId, q.body.role);
  });
  S('/projects/:id/share', (c, q) => ({ token: P.share(c, pid(q), q.body.on !== false) }));
  S('/projects/:id/template', (c, q) => ({ id: D.saveTemplate(c, pid(q), q.body) }));
  G('/projects/:id/export.json', (c, q, res) => {
    const d = D.exportProject(c, pid(q));
    res.set({ 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="${d.project.key}.json"` });
    res.end(JSON.stringify(d));
  });
  const kinds = {
    types: [P.saveType, (c, p, id, q) => P.dropType(c, p, id, q.query.to)],
    boards: [P.saveBoard, P.dropBoard],
    fields: [P.saveField, P.dropField],
    components: [P.saveComponent, P.dropComponent],
    levels: [P.saveLevel, P.dropLevel],
    sprints: [P.saveSprint, P.dropSprint],
    releases: [P.saveRelease, (c, p, id, q) => P.dropRelease(c, p, id, q.query.to)],
    forms: [W.saveForm, W.dropForm],
    workflows: [(c, p, b, id) => P.saveFlow(c, p, id, b), P.dropFlow],
  };
  for (const [k, [save, drop]] of Object.entries(kinds)) {
    S(`/projects/:id/${k}`, (c, q) => ({ id: save(c, pid(q), q.body) }));
    U(`/projects/:id/${k}/:x`, (c, q) => ({ id: save(c, pid(q), q.body, Number(q.params.x)) }));
    X(`/projects/:id/${k}/:x`, (c, q) => {
      drop(c, pid(q), Number(q.params.x), q);
    });
  }
  S('/projects/:id/sprints/:x/start', (c, q) => ({ id: P.startSprint(c, pid(q), q.params.x, q.body) }));
  S('/projects/:id/sprints/:x/complete', (c, q) => P.completeSprint(c, pid(q), q.params.x, q.body));
  S('/projects/:id/sprints/:x/reopen', (c, q) => {
    P.reopenSprint(c, pid(q), q.params.x);
  });
  S('/projects/:id/releases/:x/release', (c, q) => P.release(c, pid(q), q.params.x, q.body));
  G('/projects/:id/forms', (c, q) => W.forms(c.user, pid(q)));
  S('/fields', (c, q) => ({ id: P.saveField(c, null, q.body) }));
  U('/fields/:x', (c, q) => ({ id: P.saveField(c, null, q.body, Number(q.params.x)) }));
  X('/fields/:x', (c, q) => {
    P.dropField(c, null, Number(q.params.x));
  });
  G('/projects/:id/dev', (c, q) => {
    need(c.user, pid(q), 'view');
    return Dev.projectDev(c.user, pid(q));
  });
  // ---- reports
  const reps = {
    room: (u, p) => R.room(u, p),
    velocity: (u, p, q) => R.velocity(u, p, Number(q.n) || 8),
    flow: R.flow,
    cycle: R.cycle,
    age: R.age,
    workload: R.workload,
    delivery: R.delivery,
    created: (u, p, q) => R.createdResolved(u, { ...q, projectId: p }),
    time: (u, p, q) => R.timesheet(u, { ...q, projectId: p }),
    breakdown: (u, p, q) => R.breakdown(u, { ...q, projectId: p }),
  };
  G('/projects/:id/reports/:name', (c, q) => {
    const f = Object.hasOwn(reps, q.params.name) && reps[q.params.name];
    if (!f) throw missing();
    need(c.user, pid(q), 'view');
    return f(c.user, pid(q), q.query);
  });
  G('/reports/sprint/:x', (c, q) => R.sprintReport(c.user, q.params.x));
  G('/reports/progress', (c, q) => R.progress(c.user, { epicId: q.query.epic, releaseId: q.query.release }));
  G('/reports/breakdown', (c, q) => R.breakdown(c.user, q.query));
  G('/reports/table', (c, q) => R.table2(c.user, q.query));
  G('/reports/created', (c, q) => R.createdResolved(c.user, q.query));
  G('/reports/time', (c, q) => R.timesheet(c.user, q.query));
  G('/activity', (c, q) => R.activity(c.user, q.query));
  G('/projects/:id/standup', (c, q) => R.standup(c.user, pid(q)));
  G('/projects/:id/estimate', (c, q) => Est.open(c.user, pid(q)));
  S('/projects/:id/estimate', (c, q) => Est.start(c, pid(q), q.body));
  X('/projects/:id/estimate', (c, q) => Est.end(c, pid(q)));
  for (const [name, f] of Object.entries(Est.steps)) S(`/projects/:id/estimate/${name}`, (c, q) => f(c, pid(q), q.body));
  // ---- tests by hand, by their number in the project, and the rounds they are done in
  G('/projects/:id/tests', (c, q) => Q.library(c.user, pid(q)));
  G('/projects/:id/tests.csv', (c, q, res) => sheet(res, 'tests', Q.asCsv(c, pid(q))));
  S('/projects/:id/tests', (c, q) => ({ num: Q.save(c, pid(q), q.body) }));
  S('/projects/:id/tests/many', (c, q) => Q.many(c, pid(q), q.body));
  S('/projects/:id/tests/bring', (c, q) => Q.bring(c, pid(q), q.body));
  G('/projects/:id/tests/:x', (c, q) => Q.one(c.user, pid(q), q.params.x));
  U('/projects/:id/tests/:x', (c, q) => {
    Q.save(c, pid(q), q.body, q.params.x);
    return Q.one(c.user, pid(q), q.params.x);
  });
  X('/projects/:id/tests/:x', (c, q) => Q.drop(c, pid(q), q.params.x));
  S('/projects/:id/rounds', (c, q) => ({ id: Q.start(c, pid(q), q.body) }));
  G('/projects/:id/rounds/:x', (c, q) => Q.round(c.user, pid(q), q.params.x));
  U('/projects/:id/rounds/:x', (c, q) => {
    Q.change(c, pid(q), q.params.x, q.body);
    return Q.round(c.user, pid(q), q.params.x);
  });
  X('/projects/:id/rounds/:x', (c, q) => Q.dropRound(c, pid(q), q.params.x));
  S('/projects/:id/rounds/:x/result', (c, q) => Q.result(c, pid(q), q.params.x, q.body));
  S('/projects/:id/rounds/:x/bug', (c, q) => Q.bug(c, pid(q), q.params.x, q.body));
  S('/items/:key/tests', (c, q) => ({ num: Q.cover(c, q.params.key, q.body) }));
  G('/projects/:id/alike', (c, q) => {
    need(c.user, pid(q), 'view');
    return { items: R.alike(c.user, pid(q), q.query.title), points: R.guessPoints(c.user, pid(q), q.query.title) };
  });
  G('/reviews', (c) => Dev.myReviews(c.user));
  G('/minutes', (c, q) => ({ minutes: minutes(q.query.v) }));
  // ---- rules, for one project or for all of them
  const rp = (q) => (q.params.id === 'all' ? null : Number(q.params.id));
  G('/rules/library', () => Rules.LIBRARY);
  G('/rules/:id', (c, q) => Rules.rules(c.user, rp(q)));
  S('/rules/:id', (c, q) => ({ id: Rules.saveRule(c, rp(q), q.body) }));
  S('/rules/:id/try', (c, q) => Rules.tryRule(c, rp(q), q.body.doc, q.body.key));
  U('/rules/:id/:x', (c, q) => ({ id: Rules.saveRule(c, rp(q), q.body, q.params.x) }));
  X('/rules/:id/:x', (c, q) => {
    Rules.dropRule(c, rp(q), q.params.x);
  });
  G('/rules/:id/:x/runs', (c, q) => Rules.runsOf(c.user, rp(q), q.params.x));
  // ---- pages shared by everyone
  S('/filters', (c, q) => ({ id: W.saveFilter(c, q.body) }));
  U('/filters/:id', (c, q) => ({ id: W.saveFilter(c, q.body, q.params.id) }));
  X('/filters/:id', (c, q) => {
    W.dropFilter(c, q.params.id);
  });
  S('/dashboards', (c, q) => ({ id: W.saveDashboard(c, q.body) }));
  U('/dashboards/:id', (c, q) => ({ id: W.saveDashboard(c, q.body, q.params.id) }));
  X('/dashboards/:id', (c, q) => {
    W.dropDashboard(c, q.params.id);
  });
  G('/goals', (c) => W.goals(c.user));
  S('/goals', (c, q) => ({ id: W.saveGoal(c, q.body) }));
  U('/goals/:id', (c, q) => ({ id: W.saveGoal(c, q.body, q.params.id) }));
  X('/goals/:id', (c, q) => {
    W.dropGoal(c, q.params.id);
  });
  S('/goals/:id/updates', (c, q) => {
    W.goalUpdate(c, q.params.id, q.body);
  });
  S('/teams', (c, q) => ({ id: W.saveTeam(c, q.body) }));
  U('/teams/:id', (c, q) => ({ id: W.saveTeam(c, q.body, q.params.id) }));
  X('/teams/:id', (c, q) => {
    W.dropTeam(c, q.params.id);
  });
  S('/plans', (c, q) => ({ id: Plans.savePlan(c, q.body) }));
  G('/plans/:id', (c, q) => Plans.openPlan(c.user, q.params.id));
  U('/plans/:id', (c, q) => ({ id: Plans.savePlan(c, q.body, q.params.id) }));
  X('/plans/:id', (c, q) => {
    Plans.dropPlan(c, q.params.id);
  });
  S('/plans/:id/scenarios', (c, q) => ({ id: Plans.saveScenario(c, q.params.id, q.body) }));
  U('/plans/:id/scenarios/:s', (c, q) => ({ id: Plans.saveScenario(c, q.params.id, q.body, q.params.s) }));
  X('/plans/:id/scenarios/:s', (c, q) => {
    Plans.dropScenario(c, q.params.id, q.params.s);
  });
  S('/plans/:id/scenarios/:s/stage', (c, q) => Plans.stage(c, q.params.id, q.params.s, q.body.changes));
  S('/plans/:id/scenarios/:s/commit', (c, q) => Plans.commit(c, q.params.id, q.params.s, q.body.ids));
  S('/plans/:id/promises', (c, q) => ({ id: Promises.keep(c, q.params.id, q.body) }));
  G('/plans/:id/promises/:n', (c, q) => Promises.read(c.user, q.params.id, q.params.n));
  U('/plans/:id/promises/:n', (c, q) => {
    Promises.rename(c, q.params.id, q.params.n, q.body);
  });
  X('/plans/:id/promises/:n', (c, q) => {
    Promises.drop(c, q.params.id, q.params.n);
  });
  // ---- running the company account
  G('/admin/settings', (c) => D.adminSettings(c.user));
  U('/admin/settings', (c, q) => {
    D.saveSettings(c, q.body);
    return D.adminSettings(c.user);
  });
  G('/admin/live', (c) => Live.everyone(c.user));
  S('/admin/ips', (c, q) => {
    adm(c);
    A.setAllowed(c, q.body.list);
  });
  G('/admin/people', (c) => {
    adm(c);
    return all('SELECT id, email, last_seen_at seen, created_at at, password_hash IS NOT NULL pw FROM users').map((u) => ({
      ...u,
      pw: !!u.pw,
    }));
  });
  S('/admin/people', (c, q) => {
    adm(c);
    const id = A.savePerson(c, q.body);
    return { id, link: q.body.invite ? A.invite(id) : null };
  });
  S('/admin/people/many', (c, q) => {
    adm(c);
    return A.addMany(c, q.body.text);
  });
  U('/admin/people/:id', (c, q) => {
    adm(c);
    A.savePerson(c, q.body, q.params.id);
  });
  S('/admin/people/:id/link', (c, q) => {
    adm(c);
    const u = get('SELECT * FROM users WHERE id=?', Number(q.params.id));
    if (!u) throw missing();
    if (u.role === 'owner' && c.user.role !== 'owner') throw denied();
    audit(c, 'people', 'made a sign-in link', u.name);
    return { link: A.invite(u.id) };
  });
  S('/admin/signout', (c, q) => {
    adm(c);
    A.signOut(c, q.body, cookie(q));
  });
  G('/admin/audit', (c, q) => D.auditLog(c, q.query));
  G('/admin/insights', (c) => D.insights(c.user));
  G('/admin/repos', (c) => Dev.repos(c.user));
  S('/admin/repos', (c, q) => Dev.addRepo(c, q.body));
  X('/admin/repos/:id', (c, q) => {
    Dev.dropRepo(c, q.params.id);
  });
  G('/admin/backups', (c) => D.backups(c.user));
  S('/admin/backups', (c) => {
    adm(c);
    return { name: D.backup(`sprint-${now().slice(0, 16).replace(/[:T]/g, '-')}`) };
  });
  G('/admin/backups/:name', (c, q, res) => {
    const f = D.backupFile(c, q.params.name);
    res.set('content-disposition', `attachment; filename="${q.params.name}"`);
    return new Promise((ok) => {
      res.sendFile(f, { dotfiles: 'deny' }, () => ok());
    });
  });
  api.use((req, res) => fail(req, res, missing()));
  api.use((e, req, res, next) => {
    fail(req, res, e);
  });
  // Claude and ChatGPT take only an address for a private connector, so the key may also be the last part of it.
  app.post(
    ['/mcp', '/mcp/:key'],
    guard,
    express.json({ limit: '1mb' }),
    wrap((c, q, res) => {
      const b = q.params.key || /^Bearer\s+(\S+)$/i.exec(q.get('authorization') || '')?.[1],
        u = b && A.whoHas(b);
      if (!u) {
        res.set('www-authenticate', 'Bearer');
        throw new Oops(401, 'sign_in');
      }
      const out = []
        .concat(q.body)
        .map((m) => rpc({ user: u, ip: q.ip, via: 'api' }, m))
        .filter(Boolean);
      if (!out.length) {
        res.status(202).end();
        return;
      }
      return Array.isArray(q.body) ? out : out[0];
    }),
  );
  app.all(['/mcp', '/mcp/:key'], (_, res) => res.status(405).set('allow', 'POST').end());
  // ---- the page. Built files carry a hash in their name, so browsers may keep them.
  app.get(/^\/(assets|fonts)\/[\w.-]+$/, (req, res, next) => {
    const f = path.join(BUILD, req.path);
    const br = /\bbr\b/.test(req.headers['accept-encoding'] || '') && fs.existsSync(`${f}.br`);
    if (br) {
      res.set({ 'content-encoding': 'br', vary: 'accept-encoding' });
      res.type(path.extname(f));
    }
    res.set('cache-control', 'public, max-age=31536000, immutable');
    res.sendFile(br ? `${f}.br` : f, { cacheControl: false }, (e) => {
      if (e && !res.headersSent) {
        res.removeHeader('content-encoding');
        next();
      }
    });
  });
  app.use(express.static(BUILD, { index: false, maxAge: '1h' }));
  app.get(['/', '/f/:token', '/s/:token'], (_, res) => {
    res.set('cache-control', 'no-cache');
    res.sendFile(path.join(BUILD, 'index.html'));
  });
  app.use((_, res) => res.status(404).type('text').send('Not found'));
  app.use((e, req, res, next) => {
    fail(req, res, e);
  });
  return app;
}
export async function start({
  port = Number(process.env.PORT) || 3000,
  file = process.env.DB_FILE || path.join(root, 'data', 'sprint.db'),
} = {}) {
  open(file);
  // In a demo anyone comes in as anyone, so it only runs on data it made itself.
  if (demo() && A.needsSetup()) {
    const { seed } = await import('./seed.js');
    seed();
    setSetting('demo', true);
  } else if (demo() && !setting('demo'))
    throw new Error(
      'DEMO=1 would let anyone into this database without a password. It is only for data the demo made. Take DEMO out, or use another DB_FILE.',
    );
  const list = (v) =>
      String(v || '')
        .split(',')
        .map((x) => x.trim()),
    names = list(process.env.OWNER_NAME);
  list(process.env.OWNER_EMAIL?.toLowerCase()).forEach((email, n) => {
    if (email && !get('SELECT 1 FROM users WHERE email=?', email))
      insert('users', { email, name: names[n] || email.split('@')[0], role: 'owner', created_at: now() });
  });
  const app = makeApp(),
    server = app.listen(port, () => {
      console.log(`DigiTell Sprint is on http://localhost:${port}`);
      if (A.needsSetup()) console.log(`First run: open the page and use this code to make the owner account: ${A.setupCode}`);
    });
  const every = [
    setInterval(() => Rules.tick(), 30000),
    setInterval(() => {
      A.tidy();
      Est.tidy();
      D.dailyBackup();
    }, 36e5),
  ];
  if (!demo()) D.dailyBackup();
  const stop = () => {
    every.forEach(clearInterval);
    closeAll();
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  if (demo() && Number(process.env.DEMO_HOURS)) setTimeout(stop, Number(process.env.DEMO_HOURS) * 36e5).unref(); // Docker starts it again, with new example data
  return server;
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
