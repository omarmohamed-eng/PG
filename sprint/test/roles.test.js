// Every address the server answers, tried by people who must not use it. A new address without a line here fails the first test.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { all, dataDir, get, insert, open, run } from '../server/db.js';
import { settle } from '../server/automation.js';
import { makeApp } from '../server/index.js';
import { now } from '../server/util.js';

process.env.DEMO = '1';
let server, base, app;
const jar = {},
  id = {};
const call = async (as, method, url, body = {}) => {
  const r = await fetch(base + url, {
    method,
    headers: { 'x-sprint': '1', 'content-type': 'application/json', ...(jar[as] ? { cookie: jar[as] } : {}) },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  });
  const cookie = r.headers.get('set-cookie');
  if (cookie && !jar[as]) jar[as] = cookie.split(';')[0];
  const text = await r.text();
  try {
    return { status: r.status, body: JSON.parse(text) };
  } catch {
    return { status: r.status, body: text };
  }
};

before(async () => {
  open(':memory:');
  (await import('../server/seed.js')).seed();
  app = makeApp();
  server = app.listen(0);
  await new Promise((r) => {
    server.once('listening', r);
  });
  base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [name, like] of [
    ['guest', 'Rana%'],
    ['member', 'Nour%'],
    ['owner', 'Laila%'],
  ]) {
    id[name] = get('SELECT id FROM users WHERE name LIKE ?', like).id;
    await call(name, 'POST', '/demo', { userId: id[name] });
  }
  run("UPDATE projects SET access='private' WHERE key='SCH'");
  run("DELETE FROM project_members WHERE user_id=? AND project_id=(SELECT id FROM projects WHERE key='SCH')", id.member); // a private project the member is not named in
  run("UPDATE plans SET config=json_set(config,'$.teamEdits',json('false')) WHERE id=1");
  await settle();
});
after(() => {
  server.close();
  server.closeAllConnections();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** Real things inside a project, so that a refusal is about the person and not about a wrong number. */
function inside(key) {
  const p = get('SELECT * FROM projects WHERE key=?', key),
    one = (sql) => get(sql, p.id)?.id,
    owner = id.owner,
    at = now();
  const item = get('SELECT i.* FROM items i JOIN types t ON t.id=i.type_id WHERE i.project_id=? AND t.level=0 ORDER BY i.id LIMIT 1', p.id);
  const made = (table, sql, row) => one(sql) ?? insert(table, row);
  return {
    p: p.id,
    key: item.key,
    item: item.id,
    other: get('SELECT key FROM items WHERE project_id=? AND id<>? ORDER BY id DESC LIMIT 1', p.id, item.id).key,
    comment: made('comments', `SELECT c.id FROM comments c JOIN items i ON i.id=c.item_id WHERE i.project_id=? AND c.user_id=${owner}`, {
      item_id: item.id,
      user_id: owner,
      body: '<p>Hello</p>',
      created_at: at,
    }),
    file: made('files', 'SELECT f.id FROM files f JOIN items i ON i.id=f.item_id WHERE i.project_id=?', {
      item_id: item.id,
      user_id: owner,
      name: 'a.txt',
      mime: 'text/plain',
      size: 1,
      path: 'none',
      created_at: at,
    }),
    web: made('web_links', 'SELECT w.id FROM web_links w JOIN items i ON i.id=w.item_id WHERE i.project_id=?', {
      item_id: item.id,
      url: 'https://example.com',
      title: 'x',
      created_at: at,
    }),
    link:
      one('SELECT l.id FROM links l JOIN items i ON i.id=l.from_id WHERE i.project_id=?') ??
      insert('links', {
        from_id: item.id,
        to_id: get('SELECT id FROM items WHERE project_id=? AND id<>? LIMIT 1', p.id, item.id).id,
        kind: 'blocks',
        created_at: at,
      }),
    work:
      one('SELECT w.id FROM worklogs w JOIN items i ON i.id=w.item_id WHERE i.project_id=?') ??
      insert('worklogs', { item_id: item.id, user_id: owner, minutes: 30, day: at.slice(0, 10), created_at: at }),
  };
}
/** The parts of a project that its settings change. */
function parts(p) {
  const at = now(),
    type = get('SELECT id FROM types WHERE project_id=?', p).id,
    row = {
      types: ['types', { name: 'Extra', icon: 'bookmark', color: 'blue' }],
      boards: ['boards', { name: 'Extra', config: '{}' }],
      fields: ['fields', { name: 'Extra', kind: 'text' }],
      components: ['components', { name: 'Extra' }],
      levels: ['security_levels', { name: 'Extra' }],
      sprints: ['sprints', { name: 'Extra', created_at: at }],
      releases: ['versions', { name: 'Extra', created_at: at }],
      forms: ['forms', { name: 'Extra', type_id: type, questions: '[]', created_at: at }],
      workflows: ['workflows', { name: 'Extra', doc: '{}' }],
      tests: ['tests', { name: 'Extra', num: 900, created_at: at, updated_at: at }],
      rounds: ['rounds', { name: 'Extra', created_by: id.owner, created_at: at }],
    };
  return Object.fromEntries(
    Object.entries(row).map(([k, [table, more]]) => {
      const has = new Set(all(`PRAGMA table_info(${table})`).map((c) => c.name));
      return [
        k,
        get(`SELECT id FROM ${table} WHERE project_id=? ORDER BY id DESC`, p)?.id ??
          insert(table, { project_id: p, ...Object.fromEntries(Object.entries(more).filter(([c]) => has.has(c))) }),
      ];
    }),
  );
}

/** What each address asks for: a permission in the project, or
    view (sees the project), self (one's own things), staff (not a guest), theirs (only the person who made it), company (the company's admins), open (anyone signed in). */
const RULES = {
  'GET /boot': 'open',
  'GET /events': 'open',
  'GET /home': 'open',
  'GET /find': 'open',
  'PATCH /me': 'self',
  'POST /me/password': 'self',
  'GET /me/sessions': 'self',
  'DELETE /me/sessions': 'self',
  'DELETE /me/sessions/:id': 'self',
  'GET /me/keys': 'self',
  'GET /me/live': 'self',
  'POST /me/live': ['staff', null, { name: 'New', jql: '', cols: [['key', 'Key']] }],
  'PATCH /me/live/:id': ['theirs', () => `/me/live/${id.live}`, { name: 'Changed' }],
  'DELETE /me/live/:id': ['theirs', () => `/me/live/${id.live}`],
  'POST /me/keys': 'self',
  'DELETE /me/keys/:id': 'self',
  'POST /logout': 'self',
  'POST /files': 'self',
  'GET /notes': 'self',
  'POST /notes/read': 'self',
  'DELETE /timer': 'self',
  'GET /search': 'open',
  'POST /search/check': 'open',
  'GET /export.csv': 'open',
  'GET /items': 'open',
  'GET /templates': 'open',
  'GET /projects/numbers': 'open',
  'GET /projects/key': 'open',
  'GET /reports/breakdown': 'open',
  'GET /reports/table': 'open',
  'GET /reports/created': 'open',
  'GET /reports/time': 'open',
  'POST /time/saved': 'self',
  'GET /activity': 'open',
  'GET /reviews': 'open',
  'GET /minutes': 'open',
  'GET /rules/library': 'open',
  'GET /goals': 'open',
  'POST /items/bulk': 'open',
  'POST /filters': 'open',
  'POST /stars/:kind/:id': ['view', (x) => `/stars/project/${x.p}`],
  'POST /visits/project/:id': ['view', (x) => `/visits/project/${x.p}`],
  'GET /welcome/:id': ['view', (x) => `/welcome/${x.p}`],
  'POST /welcome/:id': ['view', (x) => `/welcome/${x.p}`, { hidden: true }],
  'PATCH /welcome/:id': ['manage', (x) => `/welcome/${x.p}`, { live: false, steps: [] }],
  'POST /timer/:id': ['log', (x) => `/timer/${x.item}`],
  'POST /items': ['create', '/items', (x) => ({ projectId: x.p, summary: 'Not mine to add' })],
  'GET /items/:key': 'view',
  'PATCH /items/:key': ['edit', null, { summary: 'Changed' }],
  'DELETE /items/:key': 'remove',
  'POST /items/:key/files': 'comment',
  'POST /items/:key/move': ['move', null, (x) => ({ to: x.to })],
  'POST /items/:key/place': ['edit', null, (x) => ({ before: x.item })],
  'POST /items/:key/comments': ['comment', null, { body: '<p>Hi</p>' }],
  'POST /items/:key/work': ['log', null, { spent: '1h' }],
  'POST /items/:key/links': ['edit', null, (x) => ({ kind: 'blocks', to: x.other })],
  'POST /items/:key/watch': 'view',
  'POST /items/:key/vote': 'view',
  'POST /items/:key/approval': ['approver', null, { vote: 'yes' }],
  'POST /items/:key/archive': ['edit', null, { on: true }],
  'POST /items/:key/run/:rule': ['edit', (x) => `/items/${x.key}/run/1`],
  'POST /items/:key/goals': ['staff', null, { goalId: 1 }],
  'POST /items/:key/clone': ['create', null, {}],
  'POST /items/:key/transfer': ['edit', null, () => ({ projectId: get("SELECT id FROM projects WHERE key='LOG'").id })],
  'POST /items/:key/web': ['edit', null, { url: 'https://example.com' }],
  'POST /items/:key/watchers': ['edit', null, () => ({ userId: id.owner })],
  'DELETE /web/:id': ['edit', (x) => `/web/${x.web}`],
  'PATCH /comments/:id': ['theirs', (x) => `/comments/${x.comment}`, { body: '<p>Changed</p>' }],
  'DELETE /comments/:id': ['theirs', (x) => `/comments/${x.comment}`],
  'POST /comments/:id/react': ['comment', (x) => `/comments/${x.comment}/react`, { emoji: '👍' }],
  'DELETE /links/:id': ['edit', (x) => `/links/${x.link}`],
  'DELETE /work/:id': ['theirs', (x) => `/work/${x.work}`],
  'DELETE /files/:id': ['theirs', (x) => `/files/${x.file}`],
  'GET /files/:id/:name': ['view', (x) => `/files/${x.file}/a.txt`],
  'DELETE /templates/:id': 'company',
  'POST /projects': ['staff', null, { name: 'New', key: 'NEW', template: 'scrum' }],
  'GET /projects/:id': 'view',
  'PATCH /projects/:id': ['manage', null, { name: 'Changed' }],
  'GET /projects/:id/items': 'view',
  'POST /projects/:id/copy': ['manage', null, { name: 'Copy', key: 'CPY' }],
  'POST /projects/:id/archive': 'manage',
  'DELETE /projects/:id': 'manage',
  'POST /projects/:id/members': ['manage', null, () => ({ userId: id.guest, role: 'admin' })],
  'POST /projects/:id/share': 'manage',
  'POST /projects/:id/template': ['manage', null, { name: 'Mine' }],
  'GET /projects/:id/export.json': 'manage',
  'GET /projects/:id/forms': 'view',
  'GET /projects/:id/dev': 'view',
  'GET /projects/:id/reports/:name': ['view', (x) => `/projects/${x.p}/reports/velocity`],
  'GET /projects/:id/standup': 'edit',
  'GET /projects/:id/alike': 'view',
  'GET /projects/:id/tests': 'view',
  'GET /projects/:id/tests.csv': 'view',
  'POST /projects/:id/tests': ['edit', null, { name: 'New' }],
  'POST /projects/:id/tests/many': ['edit', null, (x) => ({ nums: [x.parts.tests], priority: 1 })],
  'POST /projects/:id/tests/bring': ['edit', null, { tests: [{ name: 'New' }] }],
  'GET /projects/:id/tests/:x': 'view',
  'PATCH /projects/:id/tests/:x': ['edit', null, { name: 'Changed' }],
  'DELETE /projects/:id/tests/:x': 'remove',
  'POST /projects/:id/rounds': ['edit', null, (x) => ({ name: 'New', tests: [x.parts.tests] })],
  'GET /projects/:id/rounds/:x': 'view',
  'PATCH /projects/:id/rounds/:x': ['edit', null, { name: 'Changed' }],
  'DELETE /projects/:id/rounds/:x': 'remove',
  'POST /projects/:id/rounds/:x/result': ['edit', null, (x) => ({ num: x.parts.tests, result: 'pass' })],
  'POST /projects/:id/rounds/:x/bug': ['edit', null, (x) => ({ num: x.parts.tests, item: x.key })],
  'POST /items/:key/tests': ['edit', null, { name: 'New' }],
  'GET /projects/:id/estimate': 'view',
  'POST /projects/:id/estimate': ['edit', null, (x) => ({ items: [x.item] })],
  'DELETE /projects/:id/estimate': 'edit',
  'POST /projects/:id/estimate/here': 'view',
  'POST /projects/:id/estimate/vote': ['edit', null, (x) => ({ item: x.item, card: 5 })],
  'POST /projects/:id/estimate/watch': ['edit', null, { on: true }],
  'POST /projects/:id/estimate/lead': 'edit',
  'POST /projects/:id/estimate/show': ['edit', null, (x) => ({ item: x.item })],
  'POST /projects/:id/estimate/again': ['edit', null, (x) => ({ item: x.item })],
  'POST /projects/:id/estimate/save': ['edit', null, (x) => ({ item: x.item, value: 5 })],
  'POST /projects/:id/estimate/go': ['edit', null, (x) => ({ item: x.item })],
  'POST /projects/:id/sprints/:x/start': 'sprint',
  'POST /projects/:id/sprints/:x/complete': 'sprint',
  'POST /projects/:id/sprints/:x/reopen': 'sprint',
  'POST /projects/:id/releases/:x/release': 'release',
  'POST /fields': ['company', null, { name: 'F', kind: 'text' }],
  'PATCH /fields/:x': ['company', '/fields/1', { name: 'F' }],
  'DELETE /fields/:x': ['company', '/fields/1'],
  'GET /reports/sprint/:x': ['view', (x) => `/reports/sprint/${x.parts.sprints}`],
  'GET /reports/progress': ['view', (x) => `/reports/progress?release=${x.parts.releases}`],
  'GET /rules/:id': 'automate',
  'POST /rules/:id': ['automate', null, { name: 'R', doc: {} }],
  'POST /rules/:id/try': ['automate', null, (x) => ({ doc: {}, key: x.key })],
  'PATCH /rules/:id/:x': ['automate', null, { enabled: false }],
  'DELETE /rules/:id/:x': 'automate',
  'GET /rules/:id/:x/runs': 'automate',
  'PATCH /filters/:id': ['theirs', () => `/filters/${id.filter}`, { name: 'Changed' }],
  'DELETE /filters/:id': ['theirs', () => `/filters/${id.filter}`],
  'POST /dashboards': ['staff', null, { name: 'New' }],
  'PATCH /dashboards/:id': ['theirs', '/dashboards/1', { name: 'Changed' }],
  'DELETE /dashboards/:id': ['theirs', '/dashboards/1'],
  'POST /goals': ['staff', null, { name: 'New' }],
  'PATCH /goals/:id': ['theirs', () => `/goals/${id.goal}`, { name: 'Changed' }],
  'DELETE /goals/:id': ['theirs', () => `/goals/${id.goal}`],
  'POST /goals/:id/updates': ['theirs', () => `/goals/${id.goal}/updates`, { status: 'on', body: 'x' }],
  'POST /teams': ['company', null, { name: 'New' }],
  'PATCH /teams/:id': ['theirs', () => `/teams/${id.team}`, { name: 'Changed' }],
  'DELETE /teams/:id': ['company', () => `/teams/${id.team}`],
  'POST /plans': ['staff', null, { name: 'New', config: {} }],
  'GET /plans/:id': ['staff', '/plans/1'],
  'PATCH /plans/:id': ['theirs', '/plans/1', { name: 'Changed' }],
  'DELETE /plans/:id': ['theirs', '/plans/1'],
  'POST /plans/:id/scenarios': ['staff', '/plans/1/scenarios', { name: 'New' }],
  'PATCH /plans/:id/scenarios/:s': ['staff', '/plans/1/scenarios/1', { name: 'Changed' }],
  'DELETE /plans/:id/scenarios/:s': ['staff', '/plans/1/scenarios/1'],
  'POST /plans/:id/scenarios/:s/stage': ['staff', '/plans/1/scenarios/1/stage', { changes: {} }],
  'POST /plans/:id/scenarios/:s/commit': ['staff', '/plans/1/scenarios/1/commit', { ids: [] }],
  'POST /plans/:id/promises': ['theirs', '/plans/1/promises', { name: 'New' }],
  'GET /plans/:id/promises/:n': ['staff', '/plans/1/promises/1'],
  'PATCH /plans/:id/promises/:n': ['theirs', '/plans/1/promises/1', { name: 'Changed' }],
  'DELETE /plans/:id/promises/:n': ['theirs', '/plans/1/promises/1'],
  'POST /import': 'company',
  'POST /import/preview': 'company',
  'GET /admin/settings': 'company',
  'PATCH /admin/settings': 'company',
  'POST /admin/ips': ['company', null, { list: [] }],
  'POST /admin/signout': ['company', null, { userId: 0 }],
  'GET /admin/live': 'company',
  'GET /admin/people': 'company',
  'POST /admin/people': ['company', null, { name: 'X', email: 'x@example.com', role: 'owner' }],
  'POST /admin/people/many': ['company', null, { text: 'x@example.com' }],
  'PATCH /admin/people/:id': ['company', () => `/admin/people/${id.owner}`, { role: 'member' }],
  'POST /admin/people/:id/link': ['company', () => `/admin/people/${id.owner}/link`],
  'GET /admin/audit': 'company',
  'GET /admin/insights': 'company',
  'GET /admin/repos': 'company',
  'POST /admin/repos': ['company', null, { name: 'x' }],
  'DELETE /admin/repos/:id': 'company',
  'GET /admin/backups': 'company',
  'POST /admin/backups': 'company',
  'GET /admin/backups/:name': 'company',
  'POST /forms/:id/answer': ['view', (x) => `/forms/${x.parts.forms}/answer`],
};
for (const k of ['types', 'boards', 'fields', 'components', 'levels', 'sprints', 'releases', 'forms', 'workflows']) {
  const need = k === 'sprints' ? 'sprint' : k === 'releases' ? 'release' : 'manage';
  RULES[`POST /projects/:id/${k}`] = [need, null, { name: 'New' }];
  RULES[`PATCH /projects/:id/${k}/:x`] = [need, null, { name: 'Changed' }];
  RULES[`DELETE /projects/:id/${k}/:x`] = need;
}
const BEFORE_SIGN_IN = [
  'GET /hello',
  'GET /logo',
  'POST /login',
  'POST /setup',
  'GET /join/:t',
  'POST /join/:t',
  'POST /demo',
  'GET /public/forms/:token',
  'POST /public/forms/:token',
  'GET /public/share/:token',
];
const rows = () =>
  Object.entries(RULES).map(([route, r]) => {
    const [need, url, body] = [].concat(r),
      [method, path] = route.split(' ');
    return {
      route,
      need,
      method,
      url: (x) =>
        typeof url === 'function'
          ? url(x)
          : url ||
            path
              .replace(':key', x.key)
              .replace(':id', path.startsWith('/projects') || path.startsWith('/rules') ? x.p : 1)
              .replace(':x', path.startsWith('/rules') ? x.rule : (x.parts[path.split('/')[3]] ?? 1))
              .replace(':name', 'x.db'),
      body: (x) => (typeof body === 'function' ? body(x) : body),
    };
  });

test('every address has a line in this file', () => {
  const api = app._router.stack.find((l) => l.name === 'router' && l.regexp.test('/api/x')).handle,
    real = api.stack.filter((l) => l.route).flatMap((l) => Object.keys(l.route.methods).map((m) => `${m.toUpperCase()} ${l.route.path}`));
  assert.deepEqual(
    real.filter((r) => !RULES[r] && !BEFORE_SIGN_IN.includes(r)),
    [],
    'addresses nobody decided on',
  );
  assert.deepEqual(
    Object.keys(RULES).filter((r) => !real.includes(r)),
    [],
    'lines for addresses that are gone',
  );
});
/** Everything stored, without the marks of who was here last. */
const print = () => {
  const h = crypto.createHash('sha1');
  for (const { name } of all(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts%' AND name<>'sessions' ORDER BY name",
  ))
    h.update(name + JSON.stringify(all(`SELECT * FROM ${name}`).map((r) => ({ ...r, last_seen_at: 0 }))));
  return h.digest('hex');
};
/** Tries every address that fits as one person. Each must be refused with one of the given answers, and nothing may change. */
async function refused(who, x, fits, answers) {
  const wrong = [];
  let was = print(),
    n = 0;
  for (const r of rows().filter((y) => fits(y.need, y))) {
    const a = await call(who, r.method, r.url(x), r.body(x));
    n++;
    await settle();
    const is = print();
    if (!(answers.includes(a.status) || (a.status === 400 && a.body.error === 'no_approval')) || is !== was)
      wrong.push(
        `${r.route} (${r.need}) -> ${a.status} ${JSON.stringify(a.body).slice(0, 90)}${is !== was ? ', and something changed' : ''}`,
      );
    was = is;
  }
  assert.deepEqual(wrong, [], `${who} got through`);
  return n;
}
const IN = ['view', 'comment', 'create', 'edit', 'move', 'log', 'sprint', 'release', 'remove', 'automate', 'manage', 'approver'];
let open_, closed;
const bound = (need, r) => IN.includes(need) || (need === 'theirs' && /^\S+ \/(comments|work|files)/.test(r.route));
test('the examples are ready', () => {
  const make = (key) => {
    const x = inside(key);
    x.parts = parts(x.p);
    x.rule =
      get('SELECT id FROM automations WHERE project_id=?', x.p)?.id ??
      insert('automations', { project_id: x.p, name: 'Extra', doc: '{}', owner_id: id.owner, created_at: now() });
    x.parts.tests = get('SELECT num FROM tests WHERE id=?', x.parts.tests).num; // a test goes by its number in the project
    x.to = get('SELECT id FROM statuses WHERE project_id=? ORDER BY id DESC', x.p).id;
    return x;
  };
  open_ = make('CLN');
  closed = make('SCH');
  id.goal = get('SELECT id FROM goals WHERE owner_id=?', id.owner).id;
  id.filter =
    get('SELECT id FROM filters WHERE owner_id=?', id.owner)?.id ??
    insert('filters', { owner_id: id.owner, name: 'Hers', jql: '', shared: 1, created_at: now() });
  id.live = insert('live', { user_id: id.owner, token: 'x', name: 'Hers', jql: '', cols: '[]', created_at: now() });
  id.team = get('SELECT id FROM teams WHERE lead_id IS NOT ? ORDER BY id DESC', id.member).id;
});
test('a guest who may only look cannot change a project, or open company pages', async () => {
  const n = await refused('guest', open_, (need) => !['view', 'comment', 'open', 'self'].includes(need), [403, 404]);
  assert.ok(n > 90, `${n} tried`);
});
test('a guest cannot tell that another project exists', async () => {
  await refused('guest', closed, bound, [404]);
});
test('a team member cannot tell that a private project exists', async () => {
  await refused('member', closed, bound, [404]);
});
test('a team member cannot run the project or the company', async () => {
  const n = await refused(
    'member',
    open_,
    (need) => ['remove', 'automate', 'manage', 'approver', 'company', 'theirs'].includes(need),
    [403, 404],
  );
  assert.ok(n > 60, `${n} tried`);
});
test('nobody gets anything without signing in', async () => {
  await refused('nobody', open_, () => true, [401]);
});
test('people who may change a plan cannot change who opens it, or drop a project they do not see', async () => {
  run(
    "UPDATE plans SET config=json_set(config,'$.teamEdits',json('true'),'$.projects',json(?)) WHERE id=1",
    JSON.stringify([open_.p, closed.p]),
  );
  const r = await call('member', 'PATCH', '/plans/1', {
    name: 'Next half',
    access: 'private',
    config: { projects: [open_.p, closed.p], people: [id.member], teamEdits: false },
  });
  assert.equal(r.status, 200);
  const now_ = get('SELECT name, access, config FROM plans WHERE id=1'),
    c = JSON.parse(now_.config);
  assert.deepEqual([now_.name, now_.access, c.teamEdits, c.people, c.projects], ['Next half', 'open', true, [], [open_.p, closed.p]]);
});
test('only what a person can see can be starred', async () => {
  for (const u of [`/stars/project/${closed.p}`, `/stars/item/${closed.item}`, '/stars/plan/99', '/stars/dashboard/99'])
    assert.equal((await call('member', 'POST', u)).status, 404, u);
  assert.deepEqual((await call('member', 'POST', '/stars/plan/1')).body, { on: true });
  assert.equal((await call('guest', 'POST', '/stars/plan/1')).status, 404);
});
