import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { makeServer } from '../server.js';

const sheet = (c) => `https://docs.google.com/spreadsheets/d/${c.repeat(24)}/edit`;
const config = {
  staff_domain: 'x.co', managers: ['boss@x.co'],
  teams: [{ id: 'data', name: 'D', names: ['Data'], icon: 'chart-line', color: '#111111' }, { id: 'ads', name: 'A', names: ['Ads'], icon: 'megaphone', color: '#222222' }, { id: 'top', name: 'T', names: ['Top'], icon: 'shield', color: '#333333', locked: true }],
  clients: [{ id: 'one', name: 'One', color: '#444444' }],
  tools: [{ key: 'plan', team: 'data', name: 'Plan', client: 'one', url: sheet('a'), main: true, parts: [{ name: 'Tab', url: `${sheet('a')}#gid=1` }] }, { key: 'sprint', team: 'ads', app: 'sprint' }, { key: 'hours', team: 'top', app: 'gym', name: 'Hours' }],
};
const people = { 'boss@x.co': 'Top', 'full@x.co': '', 'dana@x.co': 'Data', 'adam@x.co': 'Ads', 'guest@other.co': 'Data', 'nobody@x.co': '', 'top@x.co': 'Top' };
let tasks, google, app, base, dir, env, boot = true, asked = [];
const up = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));
before(async () => {
  tasks = http.createServer(async (q, r) => {
    let b = '';
    for await (const c of q) b += c;
    if (q.url === '/api/login') return r.writeHead(200, { 'set-cookie': `tid=${Buffer.from(JSON.parse(b).email).toString('hex')}` }).end('{}');
    if (q.url === '/api/boot') return boot ? r.end(JSON.stringify({ me: { name: 'P', team: people[Buffer.from(q.headers.cookie.slice(4), 'hex').toString()] } })) : r.writeHead(500).end();
    r.end('{}');
  });
  google = http.createServer((q, r) => { asked.push(q.url); q.url.includes('bbbb') ? r.end('<html><head><title>Ads &amp; plan - B - Google Sheets</title>') : r.writeHead(302, { location: '/login' }).end(); });
  dir = mkdtempSync(join(tmpdir(), 'teams-'));
  writeFileSync(join(dir, 'teams.json'), JSON.stringify(config));
  env = { DATA_DIR: dir, DIGITELL_LOGIN_URL: `${await up(tasks)}/api/login`, TITLES_URL: await up(google), ALLOWED_EMAILS: 'boss@x.co,full@x.co', CHECK_APPS: '0' };
  base = await up(app = makeServer(env));
});
const stop = (s) => { s.close(); s.closeAllConnections(); };
after(() => [app, tasks, google].forEach(stop));
const post = (p, b, cookie = '') => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(b) });
const get = (p, cookie = '') => fetch(base + p, { headers: { cookie } });
const login = (email) => post('/api/login', { email, password: 'x' });
const enter = async (email) => (await login(email)).headers.get('set-cookie').split(';')[0];
const see = async (c) => (await get('/api/teams', c)).json();

test('who comes in: the company by team, nobody else', async () => {
  assert.equal((await get('/api/teams')).status, 401);
  for (const [email, want] of [['dana@x.co', 200], ['full@x.co', 200], ['guest@other.co', 403], ['nobody@x.co', 403]]) assert.equal((await login(email)).status, want, email);
  const c = await enter('dana@x.co');
  boot = false;
  assert.equal((await login('dana@x.co')).status, 503);
  boot = true;
  people['dana@x.co'] = '';
  assert.equal((await login('dana@x.co')).status, 403);
  assert.equal((await get('/api/teams', c)).status, 401, 'an open session ends when the person leaves the team');
  people['dana@x.co'] = 'Data';
});
test('staff see the team tools only, and the locked team is for managers', async () => {
  const d = await enter('dana@x.co'), t = await see(d);
  assert.deepEqual([t.teams.map((x) => [x.id, x.edit]), t.tools.map((x) => x.name)], [[['data', true], ['ads', false]], ['Plan', 'DigiTell Sprint']]);
  for (const p of ['/api/apps', '/covers/clinic.jpg', '/covers/gym.jpg', '/like/jira.svg']) assert.equal((await get(p, d)).status, 403, p);
  assert.equal((await get('/covers/sprint.jpg', d)).status, 200);
  for (const other of ['full@x.co', 'top@x.co']) assert.ok(!(await see(await enter(other))).teams.some((x) => x.id === 'top'), other);
  assert.deepEqual((await see(await enter('boss@x.co'))).teams.map((x) => x.edit), [true, true, true]);
});
test('add, change, remove and bring back', async () => {
  const d = await enter('dana@x.co'), a = await enter('adam@x.co'), one = { url: sheet('c'), name: ' New  sheet ', team: 'data', client: 'one' };
  const { id } = await (await post('/api/tools', one, d)).json(), find = async () => (await see(d)).tools.find((t) => t.id === id);
  assert.deepEqual([(await find()).name, (await find()).kind, (await find()).by], ['New sheet', 'sheet', 'P']);
  assert.equal((await post('/api/tools', one, d)).status, 409);
  await post('/api/tools', { ...one, id, name: 'Main one', main: true }, d);
  assert.deepEqual((await see(d)).tools.filter((t) => t.main).map((t) => t.name), ['Main one']);
  for (const [p, b] of [['/api/tools', { ...one, id }], ['/api/tools', { ...one, url: sheet('d') }], ['/api/tools/remove', { id }]]) assert.equal((await post(p, b, a)).status, 403, p);
  assert.equal((await post('/api/tools', { ...one, id, team: 'ads' }, d)).status, 403);
  const hidden = (await see(await enter('boss@x.co'))).tools.find((t) => t.name === 'Hours').id;
  assert.equal((await post('/api/tools/remove', { id: hidden }, d)).status, 404);
  await post('/api/tools/remove', { id }, d);
  assert.equal(await find(), undefined);
  await post('/api/tools/remove', { id, back: true }, d);
  assert.ok(await find());
});
test('links that are not safe are refused', async () => {
  const d = await enter('dana@x.co');
  for (const url of ['javascript:alert(1)', 'http://a.co', 'https://me:secret@a.co', 'https://localhost/x', 'nothing', '']) assert.equal((await post('/api/tools', { url, name: 'N', team: 'data' }, d)).status, 400, url);
});
test('a link fills in its own name, and only Google files are asked', async () => {
  const d = await enter('dana@x.co'), look = async (url) => (await post('/api/tools/look', { url }, d)).json();
  asked = [];
  assert.deepEqual(await look(sheet('b')), { kind: 'sheet', name: 'Ads & plan - B', about: '' });
  assert.equal((await look(sheet('z'))).name, '');
  assert.equal((await look('https://sprint.digi-tell.co/')).name, 'DigiTell Sprint');
  assert.deepEqual([(await look('https://docs.google.com.evil.co/spreadsheets/d/bbbbbbbbbbbbbbbbbbbbbbbb')).kind, asked.length], ['site', 2]);
});
test('a restart keeps what people changed, and a broken file leaves the apps page as it was', async () => {
  const b = await enter('boss@x.co'), plan = (await see(b)).tools.find((t) => t.name === 'Plan').id;
  await post('/api/tools/remove', { id: plan }, b);
  const again = makeServer(env), u = await up(again);
  assert.ok(!(await (await fetch(`${u}/api/teams`, { headers: { cookie: b } })).json()).tools.some((t) => t.name === 'Plan'));
  stop(again);
  const d2 = mkdtempSync(join(tmpdir(), 'teams-'));
  writeFileSync(join(d2, 'teams.json'), JSON.stringify({ ...config, tools: [...config.tools, { key: 'x', team: 'none', name: 'X', url: sheet('a') }] }));
  const s = makeServer({ DATA_DIR: d2, DEMO: '1', CHECK_APPS: '0' }), v = await up(s);
  assert.deepEqual((await (await fetch(`${v}/api/teams`)).json()).teams, []);
  assert.ok((await (await fetch(`${v}/api/apps`)).json()).apps.length);
  stop(s);
});
