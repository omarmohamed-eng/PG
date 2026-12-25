// Starting the server as it runs in its container: owners from the settings, the demo's limits, and the mark of a new version.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))),
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sprint-')),
  running = [];
let port = 3990;
/** Starts it and gives back its address, or what it said when it would not start. */
const start = (env) =>
  new Promise((ok) => {
    const at = ++port,
      p = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { PATH: process.env.PATH, PORT: String(at), ...env } });
    let out = '';
    running.push(p);
    p.stdout.on('data', (d) => {
      out += d;
      if (/is on http/.test(out)) setTimeout(() => ok({ p, url: `http://127.0.0.1:${at}`, out: () => out }), 50);
    });
    p.stderr.on('data', (d) => {
      out += d;
    });
    p.on('exit', (code) => ok({ code, out: () => out }));
  });
const stop = (x) =>
  new Promise((ok) => {
    x.p.once('exit', ok);
    x.p.kill('SIGTERM');
  });
const json = async (r) => (await r).json();
const post = (url, body, cookie) =>
  fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sprint': '1', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
after(() => {
  running.forEach((p) => p.kill('SIGKILL'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the owners named in the settings are there from the start, once', async () => {
  const env = { DB_FILE: path.join(dir, 'real.db'), OWNER_EMAIL: 'One@example.com, two@example.com', OWNER_NAME: 'Owner One' };
  let s = await start(env);
  assert.equal((await json(fetch(`${s.url}/api/hello`))).setup, false);
  assert.match(s.out(), /is on http/);
  await stop(s);
  s = await start(env);
  await stop(s);
  const { DatabaseSync } = await import('node:sqlite'),
    d = new DatabaseSync(env.DB_FILE, { readOnly: true });
  assert.deepEqual(
    d
      .prepare('SELECT email, name, role FROM users ORDER BY id')
      .all()
      .map((r) => Object.values(r)),
    [
      ['one@example.com', 'Owner One', 'owner'],
      ['two@example.com', 'two', 'owner'],
    ],
  );
  d.close();
});
test('the demo never opens a real database', async () => {
  const s = await start({ DB_FILE: path.join(dir, 'real.db'), DEMO: '1' });
  assert.equal(s.code, 1);
  assert.match(s.out(), /DEMO=1 would let anyone/);
});
test('the demo lets people in without a password, and neither calls other systems nor takes large files', async () => {
  const env = { DB_FILE: path.join(dir, 'demo.db'), DEMO: '1' };
  let s = await start(env);
  const hello = await json(fetch(`${s.url}/api/hello`));
  assert.ok(hello.demo.length > 3);
  const cookie = (await post(`${s.url}/api/demo`, { userId: hello.demo[0].id })).headers.get('set-cookie').split(';')[0],
    boot = await json(fetch(`${s.url}/api/boot`, { headers: { cookie } })),
    p = boot.projects[0];
  assert.equal(boot.build, hello.build);
  const big = await fetch(`${s.url}/api/files?name=big.bin`, {
    method: 'POST',
    headers: { cookie, 'x-sprint': '1', 'content-type': 'application/octet-stream' },
    body: Buffer.alloc(6 * 1024 * 1024),
  });
  assert.deepEqual([big.status, (await big.json()).error], [400, 'demo_file']);
  const rule = await json(
    post(
      `${s.url}/api/rules/${p.id}`,
      {
        name: 'Call',
        enabled: true,
        doc: { trigger: { kind: 'item.created' }, steps: [{ t: 'act', kind: 'request', url: 'https://example.com/x' }] },
      },
      cookie,
    ),
  );
  assert.ok(rule.id, JSON.stringify(rule));
  await post(`${s.url}/api/items`, { projectId: p.id, summary: 'Starts the rule' }, cookie);
  await new Promise((r) => {
    setTimeout(r, 400);
  });
  const runs = await json(fetch(`${s.url}/api/rules/${p.id}/${rule.id}/runs`, { headers: { cookie } }));
  assert.equal((runs.runs || runs)[0].log.at(-1).code, 'demo_sends_nothing');
  await stop(s);
  s = await start(env);
  assert.ok(s.url, 'its own data opens again');
  await stop(s);
});
test('someone who cannot sign in gets a link from the server, and it works once', async () => {
  const env = {
      DB_FILE: path.join(dir, 'link.db'),
      OWNER_EMAIL: 'owner@example.com',
      OWNER_NAME: 'Owner One',
      PUBLIC_URL: 'https://sprint.example.com/',
    },
    link = (...args) =>
      spawnSync(process.execPath, ['server/link.js', ...args], { cwd: root, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
  const none = link('owner@example.com');
  assert.equal(none.status, 1, 'no database yet, and it does not make one');
  assert.equal(fs.existsSync(env.DB_FILE), false);
  const s = await start(env),
    stranger = link('nobody@example.com');
  assert.equal(stranger.status, 1);
  assert.doesNotMatch(stranger.stdout + stranger.stderr, /owner@example\.com/, 'it does not tell who is here');
  const r = link('Owner@Example.com'),
    [, t] = r.stdout.match(/https:\/\/sprint\.example\.com\/#\/join\/([\w-]+)/) || [];
  assert.ok(t, r.stdout + r.stderr);
  assert.equal((await json(fetch(`${s.url}/api/join/${t}`))).name, 'Owner One');
  const inside = await post(`${s.url}/api/join/${t}`, { password: 'a new password' }),
    cookie = inside.headers.get('set-cookie').split(';')[0];
  assert.equal((await json(fetch(`${s.url}/api/boot`, { headers: { cookie } }))).me.role, 'owner');
  assert.equal((await post(`${s.url}/api/join/${t}`, { password: 'another password' })).status, 404);
  assert.equal((await post(`${s.url}/api/login`, { email: 'owner@example.com', password: 'a new password' })).status, 200);
  await stop(s);
});
