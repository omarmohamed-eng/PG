// How long a sign-in lasts, signing people out, and the log of data that leaves the program.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import * as Auth from '../server/auth.js';
import { all, get, run, val } from '../server/db.js';
import { serve } from './web.js';

const HOUR = 36e5,
  PW = 'a long password';
let base, jar, call, ok, close, p;
const people = {};
const left = (as) => {
  const h = get('SELECT max(expires_at) x FROM sessions WHERE user_id=?', people[as]).x;
  return (Date.parse(h) - Date.now()) / HOUR;
};
/** Moves the last use of someone's sign-in back in time. */
const rest = (as, hours) =>
  run(
    "UPDATE sessions SET expires_at=strftime('%Y-%m-%dT%H:%M:%fZ', expires_at, ?) WHERE user_id=?",
    `-${Math.round(hours * 3600)} seconds`,
    people[as],
  );
const enter = async (as) => {
  const { link } = await ok('POST', `/api/admin/people/${people[as]}/link`);
  await ok('POST', `/api/join/${link.split('/').pop()}`, { password: PW }, { as });
};
before(async () => {
  ({ base, jar, call, ok, close } = await serve());
  await ok('POST', '/api/setup', { name: 'Owner', email: 'owner@example.com', password: PW, code: Auth.setupCode });
  people.owner = 1;
  for (const [as, role] of [
    ['nour', 'member'],
    ['karim', 'admin'],
  ]) {
    people[as] = (await ok('POST', '/api/admin/people', { name: as, email: `${as}@example.com`, role })).id;
    await enter(as);
  }
  p = (await ok('POST', '/api/projects', { name: 'Clinics app', key: 'CLN', template: 'scrum' })).id;
  await ok('POST', '/api/items', {
    projectId: p,
    summary: 'One',
    typeId: val("SELECT id FROM types WHERE project_id=? AND name='Story'", p),
  });
});
after(() => close());

test('a sign-in lasts 30 days without use, and every use starts them again', async () => {
  assert.ok(Math.abs(left('nour') - 720) < 0.1, left('nour'));
  const r = await call('POST', '/api/login', { email: 'nour@example.com', password: PW }, { as: 'nour' });
  assert.ok(/Max-Age=(\d+)/.exec(r.headers.get('set-cookie'))[1] > 90 * 86400, 'the browser does not drop it before the server does');
  rest('nour', 100);
  await ok('GET', '/api/home', undefined, { as: 'nour' });
  assert.ok(Math.abs(left('nour') - 720) < 0.1, left('nour'));
});

test('the company chooses how long, and the ones already signed in follow', async () => {
  assert.equal((await call('PATCH', '/api/admin/settings', { sessionHours: 8 }, { as: 'nour' })).status, 403);
  assert.equal((await call('PATCH', '/api/admin/settings', { sessionHours: 5 })).body.error, 'bad_length');
  rest('nour', 10);
  await ok('PATCH', '/api/admin/settings', { sessionHours: 8 });
  assert.equal((await ok('GET', '/api/admin/settings')).sessionHours, 8);
  const l = all('SELECT area, action, detail FROM audit ORDER BY id DESC LIMIT 2').map((x) => Object.values(x));
  assert.deepEqual(l[0], ['security', 'length of a sign-in changed', '720 h > 8 h']);
  assert.notEqual(l[1][0], 'settings', 'one line is enough');
  assert.equal((await call('GET', '/api/home', undefined, { as: 'nour' })).status, 401, 'away for ten hours already');
  assert.ok(Math.abs(left('owner') - 8) < 0.1, `${left('owner')} hours for who is here now`);
  await enter('nour');
  assert.ok(Math.abs(left('nour') - 8) < 0.1);
  rest('nour', 7);
  await ok('GET', '/api/home', undefined, { as: 'nour' });
  assert.ok(Math.abs(left('nour') - 8) < 0.1, 'still in, and the eight hours start again');
});

test('a page that refreshes by itself while nobody is there does not count as use', async () => {
  rest('nour', 3);
  await ok('GET', '/api/home', undefined, { as: 'nour', headers: { 'x-idle': '1' } });
  assert.ok(left('nour') < 5.1, left('nour'));
  rest('nour', 6);
  assert.equal((await call('GET', '/api/home', undefined, { as: 'nour', headers: { 'x-idle': '1' } })).status, 401);
  await ok('PATCH', '/api/admin/settings', { sessionHours: 720 });
  await enter('nour');
});

/** An open page of someone. last() gives what it hears until the server ends it. */
const listen = async (as) => {
  const r = await fetch(`${base}/api/events`, { headers: { cookie: jar[as] } }),
    rd = r.body.getReader();
  await rd.read();
  const all = async (s = '') => {
    const { done, value } = await rd.read();
    return done ? s : all(s + new TextDecoder().decode(value));
  };
  return { last: () => Promise.race([all(), new Promise((f) => setTimeout(f, 1500, 'still open'))]) };
};
test('an admin signs one person out everywhere, and the open pages of that person end', async () => {
  const page = await listen('nour');
  assert.equal((await call('POST', '/api/admin/signout', { userId: people.karim }, { as: 'nour' })).status, 403);
  assert.equal(
    (await call('POST', '/api/admin/signout', { userId: people.owner }, { as: 'karim' })).status,
    403,
    'an owner only by an owner',
  );
  await ok('POST', '/api/admin/signout', { userId: people.nour }, { as: 'karim' });
  assert.equal(await page.last(), 'data: {"kind":"out"}\n\n', 'told, and then the line ends');
  assert.equal((await call('GET', '/api/home', undefined, { as: 'nour' })).status, 401);
  assert.equal((await call('GET', '/api/home', undefined, { as: 'karim' })).status, 200);
  const l = get("SELECT * FROM audit WHERE action='signed out everywhere'");
  assert.deepEqual([l.area, l.user_id, l.target], ['security', people.karim, 'nour']);
  await enter('nour');
});

test('signing everyone out leaves only who pressed it', async () => {
  for (const b of [{}, { userId: 0 }, { userId: '' }]) assert.equal((await call('POST', '/api/admin/signout', b)).status, 404);
  assert.equal((await call('GET', '/api/home', undefined, { as: 'nour' })).status, 200, 'nobody by accident');
  await ok('POST', '/api/admin/signout', { everyone: true });
  assert.equal((await call('GET', '/api/home', undefined, { as: 'nour' })).status, 401);
  assert.equal((await call('GET', '/api/home', undefined, { as: 'karim' })).status, 401);
  assert.equal((await call('GET', '/api/home')).status, 200);
  assert.equal(val("SELECT count(*) FROM audit WHERE action='everyone signed out'"), 1);
  await enter('nour');
  await enter('karim');
});

test('the list of sign-ins says when each was last used', async () => {
  rest('nour', 5);
  const [s] = await ok('GET', '/api/me/sessions', undefined, { as: 'nour', headers: { 'x-idle': '1' } });
  assert.ok(Math.abs((Date.now() - Date.parse(s.used)) / HOUR - 5) < 0.1, s.used);
});

test('someone signs out everywhere but here', async () => {
  await ok('POST', '/api/login', { email: 'nour@example.com', password: PW }, { as: 'phone' });
  const page = await listen('phone');
  assert.equal((await ok('GET', '/api/me/sessions', undefined, { as: 'nour' })).length, 2);
  await ok('DELETE', '/api/me/sessions', undefined, { as: 'nour' });
  assert.equal(await page.last(), 'data: {"kind":"out"}\n\n');
  assert.deepEqual(
    (await ok('GET', '/api/me/sessions', undefined, { as: 'nour' })).map((s) => s.here),
    [true],
  );
  assert.equal((await call('GET', '/api/home', undefined, { as: 'karim' })).status, 200);
});

test('taking data out of the program is written in the log', async () => {
  await ok('GET', `/api/export.csv?jql=${encodeURIComponent('project = CLN')}`, undefined, { as: 'nour' });
  await ok('GET', `/api/projects/${p}/tests.csv`, undefined, { as: 'nour' });
  await ok('GET', `/api/projects/${p}/export.json`);
  const { name } = await ok('POST', '/api/admin/backups');
  await ok('GET', `/api/admin/backups/${name}`);
  await ok('GET', '/api/admin/audit?save=1&limit=5000');
  await ok('POST', '/api/time/saved', { from: '2026-12-01', to: '2026-12-31' }, { as: 'nour' });
  assert.equal((await call('POST', '/api/time/saved', { from: '<b>', to: 'x' }, { as: 'nour' })).body.error, 'bad_date');
  const l = all("SELECT user_id, action, target, detail FROM audit WHERE area='export' ORDER BY id").map((x) => [
    x.user_id,
    x.action,
    x.target,
    x.detail,
  ]);
  assert.deepEqual(l, [
    [people.nour, 'items exported', null, '1: project = CLN'],
    [people.nour, 'tests exported', 'Clinics app', null],
    [1, 'project exported', 'Clinics app', null],
    [1, 'backup downloaded', name, null],
    [1, 'log exported', null, null],
    [people.nour, 'time sheet exported', null, '2026-12-01 > 2026-12-31'],
  ]);
});
