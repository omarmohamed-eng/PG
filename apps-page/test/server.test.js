import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { makeServer } from '../server.js';

let tasks, app, base, closed = 0, mode = 'ok';
const up = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));
before(async () => {
  tasks = http.createServer(async (q, r) => {
    let b = '';
    for await (const c of q) b += c;
    if (q.url === '/api/login') {
      if (mode === 'down') return r.writeHead(502).end();
      const ok = JSON.parse(b).password === 'right';
      return r.writeHead(ok ? 200 : 401, ok ? { 'set-cookie': 'tid=abc-1; HttpOnly' } : {}).end('{}');
    }
    if (q.url === '/api/boot') return r.end(JSON.stringify({ me: { name: 'Test Person' } }));
    if (q.url === '/api/logout' && q.headers.cookie === 'tid=abc-1') closed++;
    r.end('{}');
  });
  const t = await up(tasks);
  app = makeServer({ DATA_DIR: mkdtempSync(join(tmpdir(), 'apps-')), DIGITELL_LOGIN_URL: `${t}/api/login`, ALLOWED_EMAILS: 'a@x.co, B@x.co', PUBLIC_URL: 'https://apps.x.co', CHECK_APPS: '0' });
  base = await up(app);
});
after(() => { app.close(); tasks.close(); app.closeAllConnections(); tasks.closeAllConnections(); });
const post = (p, b, cookie = '') => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(b) });
const get = (p, cookie = '') => fetch(base + p, { headers: { cookie } });
const enter = async (email) => (await post('/api/login', { email, password: 'right' })).headers.get('set-cookie').split(';')[0];

test('nothing is shown before a sign-in', async () => {
  assert.equal((await get('/')).status, 200);
  for (const p of ['/api/apps', '/covers/clinic.jpg']) assert.equal((await get(p)).status, 401);
  assert.equal((await post('/api/open', { app: 'clinic' })).status, 401);
});
test('sign-in: right, wrong, not on the list, Tasks down', async () => {
  assert.equal((await post('/api/login', { email: 'a@x.co', password: 'no' })).status, 401);
  assert.equal((await post('/api/login', { email: 'c@x.co', password: 'right' })).status, 403);
  mode = 'down';
  assert.equal((await post('/api/login', { email: 'a@x.co', password: 'right' })).status, 503);
  mode = 'ok';
  const r = await post('/api/login', { email: 'A@X.co ', password: 'right' });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Lax; .*Secure/);
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(closed >= 1, 'the session opened on Tasks is closed');
});
test('what one person opens and pins is theirs only', async () => {
  const a = await enter('a@x.co'), b = await enter('b@x.co');
  await post('/api/open', { app: 'clinic' }, a);
  await post('/api/open', { app: 'gym' }, a);
  await post('/api/pin', { app: 'tasks', on: true }, a);
  const d = await (await get('/api/apps', a)).json(), e = await (await get('/api/apps', b)).json();
  assert.equal(d.me.name, 'Test Person');
  assert.deepEqual([new Set(d.recent), d.pins], [new Set(['gym', 'clinic']), ['tasks']]);
  assert.deepEqual([e.recent, e.pins], [[], []]);
  await post('/api/pin', { app: 'tasks', on: false }, a);
  assert.deepEqual((await (await get('/api/apps', a)).json()).pins, []);
  assert.equal((await post('/api/open', { app: 'nope' }, a)).status, 404);
  assert.equal((await get('/covers/clinic.jpg', a)).status, 200);
  await post('/api/logout', {}, a);
  assert.equal((await get('/api/apps', a)).status, 401);
});
test('a password is not tried without end', async () => {
  let last;
  for (let i = 0; i < 9; i++) last = await post('/api/login', { email: 'z@x.co', password: 'no' });
  assert.equal(last.status, 429);
});
test('files outside public stay closed', async () => {
  for (const p of ['/..%2fserver.js', '/%2e%2e/apps.json', '/covers/..%2f..%2fapps.json', '/%zz']) assert.ok((await get(p)).status >= 400, p);
});
test('the list is complete', async () => {
  const c = JSON.parse(readFileSync(new URL('../apps.json', import.meta.url))), { icons } = await import('../public/icons.js');
  assert.equal(new Set(c.apps.map((a) => a.id)).size, c.apps.length);
  for (const a of c.apps) {
    assert.ok(icons[a.icon], a.icon);
    assert.ok(c.groups.some((g) => g.id === a.group));
    assert.match(a.url, /^https:\/\//);
    assert.match(a.id, /^[a-z]+$/);
    assert.ok(existsSync(new URL(`../public/covers/${a.id}.jpg`, import.meta.url)), `${a.id} has a picture`);
  }
});
test('the list on the server is added, and a broken one does not stop the page', async () => {
  const start = async (text) => {
    const dir = mkdtempSync(join(tmpdir(), 'apps-'));
    writeFileSync(join(dir, 'extra.json'), text);
    const s = makeServer({ DATA_DIR: dir, DEMO: '1', CHECK_APPS: '0' }), d = await (await fetch(`${await up(s)}/api/apps`)).json();
    s.close();
    s.closeAllConnections();
    return d;
  };
  const one = { id: 'qca', group: 'client', name: 'Client page', about: '', icon: 'tags', color: '#333333', url: 'https://example.com' };
  const good = await start(JSON.stringify({ groups: [{ id: 'client', name: 'Client' }], apps: [one] }));
  assert.ok(good.apps.some((a) => a.id === 'qca' && a.cover));
  assert.ok(good.groups.findIndex((g) => g.id === 'client') < good.groups.findIndex((g) => g.id === 'sell'));
  for (const bad of ['{', JSON.stringify({ groups: [], apps: [one] })]) assert.ok(!(await start(bad)).apps.some((a) => a.id === 'qca'));
});
test('logos come from the server folder, after a sign-in only', async () => {
  assert.equal((await get('/like/jira.svg')).status, 401);
  const dir = mkdtempSync(join(tmpdir(), 'apps-'));
  mkdirSync(join(dir, 'like'));
  writeFileSync(join(dir, 'like/jira.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const s = makeServer({ DATA_DIR: dir, DEMO: '1', CHECK_APPS: '0' }), u = await up(s);
  const by = Object.fromEntries((await (await fetch(`${u}/api/apps`)).json()).apps.map((a) => [a.id, a]));
  assert.deepEqual([by.sprint.logo, by.docs.logo, by.gym.logo], [true, false, false]);
  const r = await fetch(`${u}/like/jira.svg`);
  assert.deepEqual([r.status, r.headers.get('content-type')], [200, 'image/svg+xml']);
  for (const p of ['/like/notion.svg', '/like/..%2fapps.db', '/like/other.svg']) assert.equal((await fetch(u + p)).status, 404);
  s.close();
  s.closeAllConnections();
});
