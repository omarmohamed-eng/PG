import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { dataDir, get, open, run, setSetting, update, val } from '../server/db.js';
import * as Auth from '../server/auth.js';
import { settle } from '../server/automation.js';
import { makeApp } from '../server/index.js';
import { today } from '../server/util.js';

let server, base;
const jar = {};
const call = async (method, url, body, { as = 'owner', headers = {}, raw } = {}) => {
  const r = await fetch(base + url, {
    method,
    redirect: 'manual',
    headers: {
      ...(method === 'GET' ? {} : { 'x-sprint': '1' }),
      ...(body !== undefined && !raw ? { 'content-type': 'application/json' } : {}),
      ...(jar[as] ? { cookie: jar[as] } : {}),
      ...headers,
    },
    body: raw ? body : body === undefined ? undefined : JSON.stringify(body),
  });
  const c = r.headers.get('set-cookie');
  if (c && as) jar[as] = c.split(';')[0];
  const t = await r.text();
  let j = t;
  try {
    j = JSON.parse(t);
  } catch {
    /* not JSON */
  }
  return { status: r.status, body: j, headers: r.headers };
};
const ok = async (...a) => {
  const r = await call(...a);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
let nour, p, m;
before(async () => {
  open(':memory:');
  server = makeApp().listen(0);
  await new Promise((r) => {
    server.once('listening', r);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  server.closeAllConnections();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('first run needs the code from the server log, then nobody can do it again', async () => {
  assert.equal((await ok('GET', '/api/hello')).setup, true);
  const who = { name: 'Owner', email: 'Owner@Example.com', password: 'a long password' };
  assert.equal((await call('POST', '/api/setup', { ...who, code: 'guess' })).status, 403);
  assert.equal((await call('POST', '/api/setup', { ...who, code: Auth.setupCode, password: 'short' })).body.error, 'short_password');
  await ok('POST', '/api/setup', { ...who, code: Auth.setupCode });
  assert.equal((await ok('GET', '/api/boot')).me.role, 'owner');
  assert.equal((await call('POST', '/api/setup', { ...who, code: Auth.setupCode }, { as: 'x' })).status, 403);
});
test('nothing opens without signing in, and changes need the page header', async () => {
  for (const u of ['/api/boot', '/api/items/CLN-1', '/api/files/1/a', '/api/admin/people', '/api/export.csv', '/api/events'])
    assert.equal((await call('GET', u, undefined, { as: null })).status, 401, u);
  const r = await fetch(`${base}/api/projects`, {
    method: 'POST',
    headers: { cookie: jar.owner, 'content-type': 'application/json' },
    body: '{"name":"x"}',
  });
  assert.equal(r.status, 403);
});
test('inviting someone, who sets a password and signs in', async () => {
  const r = await ok('POST', '/api/admin/people', { name: 'Nour Hassan', email: 'nour@example.com', invite: true });
  nour = r.id;
  const t = r.link.split('/').pop();
  assert.equal((await ok('GET', `/api/join/${t}`, undefined, { as: null })).email, 'nour@example.com');
  await ok('POST', `/api/join/${t}`, { password: 'another password' }, { as: 'nour' });
  assert.equal((await call('POST', `/api/join/${t}`, { password: 'third password' }, { as: 'x' })).status, 404);
  assert.equal((await ok('GET', '/api/boot', undefined, { as: 'nour' })).me.name, 'Nour Hassan');
  assert.equal((await call('GET', '/api/admin/people', undefined, { as: 'nour' })).status, 403);
  delete jar.nour;
  assert.equal((await call('POST', '/api/login', { email: 'nour@example.com', password: 'wrong' }, { as: 'nour' })).status, 401);
  await ok('POST', '/api/login', { email: 'NOUR@example.com', password: 'another password' }, { as: 'nour' });
  for (let n = 0; n < 8; n++) await call('POST', '/api/login', { email: 'someone@example.com', password: 'x' }, { as: 'x' });
  assert.equal((await call('POST', '/api/login', { email: 'someone@example.com', password: 'x' }, { as: 'x' })).status, 429);
});
test('a DigiTell password works, a wrong one does not, and the sign-in page being down is said', async () => {
  const s = http
    .createServer((q, r) => {
      let b = '';
      q.on('data', (d) => {
        b += d;
      }).on('end', () => {
        const f = new URLSearchParams(b);
        if (f.get('password') === 'digi pass') r.writeHead(302, { 'set-cookie': 'sid=abc; Path=/', location: '/' });
        else r.writeHead(200);
        r.end();
      });
    })
    .listen(0);
  await new Promise((r) => {
    s.once('listening', r);
  });
  process.env.DIGITELL_LOGIN_URL = `http://127.0.0.1:${s.address().port}/login`;
  assert.equal((await call('POST', '/api/login', { email: 'salma.fathy@example.com', password: 'no' }, { as: 'salma' })).status, 401);
  await ok('POST', '/api/login', { email: 'salma.fathy@example.com', password: 'digi pass' }, { as: 'salma' });
  assert.equal((await ok('GET', '/api/boot', undefined, { as: 'salma' })).me.name, 'Salma Fathy');
  s.close();
  s.closeAllConnections();
  await new Promise((r) => {
    s.once('close', r);
    if (!s.listening) r();
  });
  assert.equal((await call('POST', '/api/login', { email: 'x2@example.com', password: 'p' }, { as: 'x' })).body.error, 'digitell_down');
  delete process.env.DIGITELL_LOGIN_URL;
});
test('the first sign-in with a Tasks account brings the name, the team and the picture', async (tt) => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
    seen = [];
  const s = http
    .createServer((q, r) => {
      let b = '';
      q.on('data', (d) => {
        b += d;
      }).on('end', () => {
        const mine = q.headers.cookie === 'tid=abc-123';
        seen.push(q.url);
        if (q.url === '/api/login') {
          const f = JSON.parse(b);
          if (f.email === 'busy@example.com') r.writeHead(429);
          else if (f.password === 'tasks pass')
            r.writeHead(200, { 'set-cookie': `tid=${f.email[0] === 'o' ? 'old-1' : 'abc-123'}; Path=/; HttpOnly` });
          else r.writeHead(401);
          r.end('{}');
        } else if (q.url === '/api/boot' && mine)
          r.end(JSON.stringify({ me: { id: 7, name: 'Hana Samir', team: 'Technical', photo: '2026-12-01' } }));
        else if (q.url === '/photo/7' && mine) r.writeHead(200, { 'content-type': 'image/png' }).end(png);
        else if (q.url === '/api/logout') r.end('{}');
        else r.writeHead(500).end('{}');
      });
    })
    .listen(0);
  await new Promise((r) => {
    s.once('listening', r);
  });
  process.env.DIGITELL_LOGIN_URL = `http://127.0.0.1:${s.address().port}/api/login`;
  tt.after(() => {
    delete process.env.DIGITELL_LOGIN_URL;
    s.close();
    s.closeAllConnections();
  });
  const try_ = (email, password, as) => call('POST', '/api/login', { email, password }, { as });
  assert.equal((await try_('hana@example.com', 'no', 'hana')).body.error, 'bad_login');
  assert.equal((await try_('busy@example.com', 'x', 'busy')).body.error, 'too_many_tries');
  assert.equal((await try_('hana@example.com', 'tasks pass', 'hana')).status, 200);
  const b = await ok('GET', '/api/boot', undefined, { as: 'hana' }),
    me = b.users.find((u) => u.id === b.me.id),
    team = b.teams.find((x) => x.name === 'Technical');
  assert.equal(me.name, 'Hana Samir');
  assert.deepEqual(team.members, [me.id]);
  assert.ok(me.avatar);
  await new Promise((r) => {
    setTimeout(r, 50);
  });
  assert.equal(seen.at(-1), '/api/logout', 'the check leaves no session behind in Tasks');
  // the second time only the password is asked about
  seen.length = 0;
  assert.equal((await try_('hana@example.com', 'tasks pass', 'hana')).status, 200);
  assert.ok(!seen.includes('/api/boot'));
  // Tasks lets them in but does not answer the rest: they still come in
  assert.equal((await try_('old.friend@example.com', 'tasks pass', 'old')).status, 200);
  assert.equal((await ok('GET', '/api/boot', undefined, { as: 'old' })).me.name, 'Old Friend');
});
test('a project, items and the board over the API', async () => {
  p = (await ok('POST', '/api/projects', { name: 'Clinics app', key: 'CLN' })).id;
  m = await ok('GET', `/api/projects/${p}`);
  assert.equal(m.types.length, 5);
  const i = await ok(
    'POST',
    '/api/items',
    { projectId: p, summary: 'Pay with mada', description: '<p>ok<script>1</script></p>' },
    { as: 'nour' },
  );
  assert.equal(i.key, 'CLN-1');
  const to = m.statuses.find((s) => s.name === 'In review').id;
  assert.equal((await ok('POST', '/api/items/CLN-1/move', { to }, { as: 'nour' })).item.statusId, to);
  assert.equal((await call('PATCH', '/api/items/CLN-1', { priority: 9 }, { as: 'nour' })).body.error, 'bad_priority');
  assert.equal((await ok('GET', '/api/items/CLN-1')).description, '<p>ok</p>');
  assert.equal((await ok('GET', `/api/search?jql=${encodeURIComponent('status = "In review"')}`)).total, 1);
  assert.deepEqual((await call('GET', `/api/search?jql=${encodeURIComponent('status = ')}`)).body.pos, 9);
  assert.equal((await ok('GET', '/api/find?q=MADA')).items[0].key, 'CLN-1');
});
test('files keep to who may see the item, and dangerous types are only downloads', async () => {
  const f = await ok('POST', '/api/items/CLN-1/files?name=page.html', '<script>1</script>', {
    raw: true,
    headers: { 'content-type': 'text/html' },
  });
  const r = await call('GET', f.url);
  assert.equal(r.headers.get('content-type'), 'application/octet-stream');
  assert.match(r.headers.get('content-disposition'), /^attachment/);
  await ok('PATCH', `/api/projects/${p}`, { access: 'private' });
  assert.equal((await call('GET', f.url, undefined, { as: 'nour' })).status, 404);
  assert.equal((await call('GET', '/api/items/CLN-1', undefined, { as: 'nour' })).status, 404);
  await ok('PATCH', `/api/projects/${p}`, { access: 'open' });
  assert.equal((await call('GET', '/api/files/1/..%2f..%2fsprint.db')).status, 200);
});
test('live updates arrive', async () => {
  const c = new AbortController();
  const r = await fetch(`${base}/api/events`, { headers: { cookie: jar.nour }, signal: c.signal });
  const rd = r.body.getReader();
  let s = '';
  await ok('PATCH', '/api/items/CLN-1', { points: 5 });
  while (!s.includes('"items"')) s += new TextDecoder().decode((await rd.read()).value);
  assert.match(s, /"ids":\[1\]/);
  c.abort();
});
test('a public form makes an item without an account, and traps robots', async () => {
  const id = (
    await ok('POST', `/api/projects/${p}/forms`, {
      name: 'Report',
      typeId: m.types.find((t) => t.name === 'Bug').id,
      questions: [
        { id: 'a', label: 'What?', kind: 'text', to: 'summary', required: true },
        { id: 'b', label: 'Device', kind: 'select', to: 'none', options: ['Phone', 'Web'] },
        { id: 'c', label: 'Model', kind: 'text', to: 'none', required: true, showIf: { q: 'b', is: 'Phone' } },
      ],
    })
  ).id;
  await ok('PATCH', `/api/projects/${p}/forms/${id}`, { public: true });
  const t = (await ok('GET', `/api/projects/${p}/forms`))[0].token;
  assert.equal((await ok('GET', `/api/public/forms/${t}`, undefined, { as: null })).name, 'Report');
  assert.equal(
    (await call('POST', `/api/public/forms/${t}`, { answers: { a: 'Broken', b: 'Phone' } }, { as: null })).body.error,
    'answer_needed',
  );
  await ok(
    'POST',
    `/api/public/forms/${t}`,
    {
      answers: { a: 'Broken', b: 'Phone', c: '<b>X</b>' },
      name: 'Client',
      files: [{ name: 's.png', mime: 'image/png', data: Buffer.from('png').toString('base64') }],
    },
    { as: null },
  );
  const i = await ok('GET', '/api/items/CLN-2');
  assert.equal(i.summary, 'Broken');
  assert.equal(i.reporterId, null);
  assert.match(i.description, /Device<\/strong>: Phone/);
  assert.ok(!i.description.includes('<b>X'));
  assert.equal(i.fileList.length, 1);
  const n = val('SELECT count(*) FROM items');
  await ok('POST', `/api/public/forms/${t}`, { website: 'spam', answers: { a: 'x' } }, { as: null });
  assert.equal(val('SELECT count(*) FROM items'), n);
  await ok('PATCH', `/api/projects/${p}/forms/${id}`, { public: false });
  assert.equal((await call('GET', `/api/public/forms/${t}`, undefined, { as: null })).status, 404);
});
test('the client page shows progress and nothing private', async () => {
  const t = (await ok('POST', `/api/projects/${p}/share`, {})).token;
  const l = (await ok('POST', `/api/projects/${p}/levels`, { name: 'Managers', members: {} })).id;
  await ok('PATCH', '/api/items/CLN-1', { securityId: l });
  const r = await ok('GET', `/api/public/share/${t}`, undefined, { as: null });
  assert.equal(r.counts.todo, 1);
  assert.ok(!JSON.stringify(r).includes('mada'));
  assert.ok(!JSON.stringify(r).includes('Nour'));
  await ok('PATCH', '/api/items/CLN-1', { securityId: null });
  await ok('POST', `/api/projects/${p}/share`, { on: false });
  assert.equal((await call('GET', `/api/public/share/${t}`, undefined, { as: null })).status, 404);
});
test('the company puts its own name, logo and first look on the program', async () => {
  const up = async (name, type, body, as) =>
    (await ok('POST', `/api/files?name=${name}`, body, { raw: true, headers: { 'content-type': type }, as })).id;
  assert.equal((await call('GET', '/api/logo', undefined, { as: null })).status, 404);
  const png = await up('logo.png', 'image/png', 'not really a picture'),
    save = (b, as) => call('PATCH', '/api/admin/settings', b, { as });
  assert.equal((await save({ logoId: await up('logo.svg', 'image/svg+xml', '<svg/>') })).body.error, 'bad_logo');
  assert.equal((await save({ logoId: await up('big.png', 'image/png', 'x'.repeat(1024 * 1024 + 1)) })).body.error, 'bad_logo');
  assert.equal((await save({ logoId: await up('hers.png', 'image/png', 'x', 'nour') })).body.error, 'bad_logo', 'only a file of your own');
  assert.equal((await save({ app: 'Mine' }, 'nour')).status, 403);
  assert.equal(
    (await save({ app: '  Runway  ', logoId: png, defaults: { look: 'digitell', theme: 'neon', accent: 'teal', lang: 'ar', x: 1 } }))
      .status,
    200,
  );
  const h = await ok('GET', '/api/hello', undefined, { as: null });
  assert.deepEqual([h.app, h.logo, h.defaults], ['Runway', `/api/logo?v=${png}`, { look: 'digitell', accent: 'teal', lang: 'ar' }]);
  const r = await call('GET', h.logo, undefined, { as: null });
  assert.equal(r.status, 200);
  assert.equal(r.body, 'not really a picture');
  assert.equal(r.headers.get('content-type'), 'image/png');
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
  assert.equal((await ok('GET', '/api/boot')).settings.app, 'Runway');
  assert.equal((await save({ app: '', logoId: null, defaults: {} })).status, 200);
  const x = await ok('GET', '/api/hello', undefined, { as: null });
  assert.deepEqual([x.app, x.logo, x.defaults], ['Sprint', null, {}]);
});
test('API keys work for programs and assistants, and stop when removed', async () => {
  const { token } = await ok('POST', '/api/me/keys', { name: 'Script' }, { as: 'nour' });
  const h = { authorization: `Bearer ${token}` };
  assert.equal((await call('GET', '/api/items/CLN-1', undefined, { as: null, headers: h })).status, 200);
  const rpc = async (method, params, id = 1) =>
    (await call('POST', '/mcp', { jsonrpc: '2.0', id, method, params }, { as: null, headers: h })).body;
  assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion, '2025-06-18');
  assert.ok((await rpc('tools/list')).result.tools.length >= 8);
  const made = JSON.parse(
    (
      await rpc('tools/call', {
        name: 'create_item',
        arguments: { project: 'CLN', type: 'Bug', summary: 'From an assistant', assignee: 'me', priority: 'High' },
      })
    ).result.content[0].text,
  );
  assert.equal(made.assignee, 'Nour Hassan');
  const moved = JSON.parse(
    (await rpc('tools/call', { name: 'update_item', arguments: { key: made.key, status: 'In progress', points: 3 } })).result.content[0]
      .text,
  );
  assert.equal(moved.status, 'In progress');
  assert.equal((await rpc('tools/call', { name: 'get_item', arguments: { key: 'NOPE-1' } })).result.isError, true);
  assert.equal((await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' }, { as: null })).status, 401);
  await ok('DELETE', '/api/me/keys/1', undefined, { as: 'nour' });
  assert.equal((await call('GET', '/api/items/CLN-1', undefined, { as: null, headers: h })).status, 401);
});
test('allowed networks cannot lock out the person setting them', async () => {
  assert.equal((await call('POST', '/api/admin/ips', { list: ['10.0.0.0/8'] })).body.error, 'would_lock_you_out');
  assert.equal((await call('POST', '/api/admin/ips', { list: ['999.1.1.1'] })).body.error, 'bad_ip');
  await ok('POST', '/api/admin/ips', { list: ['127.0.0.0/8', '::1'] });
  assert.ok(Auth.allowedIp('::ffff:127.0.0.1'));
  assert.ok(!Auth.allowedIp('8.8.8.8'));
  await ok('POST', '/api/admin/ips', { list: [] });
});
test('a Jira file comes in with its people, sprints, comments, links and dates', async () => {
  const csv = [
    'Summary,Issue key,Issue id,Issue Type,Status,Status Category,Priority,Assignee,Reporter,Created,Updated,Resolved,Due date,Description,Labels,Labels,Sprint,Sprint,Custom field (Story Points),Parent key,Comment,Outward issue link (Blocks),Fix versions,Original estimate',
    'Payments,APP-1,1,Epic,Open,To Do,High,Nour Hassan,Gone Person,12/Oct/26 9:05 AM,12/Oct/26 9:05 AM,,,"h2. Why\n* faster",,,,,,,,,,',
    'Pay with mada,APP-2,2,Story,Closed,Done,Medium,Nour Hassan,Nour Hassan,13/Oct/26 9:05 AM,20/Oct/26 9:05 AM,20/Oct/26 6:30 PM,2026-10-25,"Say ""hi""",mada,web,S 1,S 2,5,APP-1,"14/Oct/26 8:00 AM;x;Looks *good*",APP-5,1.0,7200',
    'Broken,APP-5,5,Bug,Code Review,In Progress,Highest,,,14/Oct/26 9:05 AM,15/Oct/26 9:05 AM,,,,,,S 2,,,APP-1,,,,',
  ].join('\n');
  const pv = await ok('POST', '/api/import/preview', { text: csv });
  assert.equal(pv.rows, 3);
  assert.equal(pv.key, 'APP');
  assert.deepEqual(
    pv.statuses.map((s) => s.cat),
    ['todo', 'done', 'prog'],
  );
  assert.deepEqual(pv.people, [
    { name: 'Nour Hassan', userId: nour },
    { name: 'Gone Person', userId: null },
  ]);
  const r = await ok('POST', '/api/import', { text: csv, map: pv.map, project: { name: 'App', key: 'APP' } });
  assert.equal(r.items, 3);
  assert.deepEqual(r.unknown, ['Gone Person']);
  const a = await ok('GET', '/api/items/APP-2');
  const mm = await ok('GET', `/api/projects/${r.projectId}`);
  assert.equal(a.points, 5);
  assert.equal(a.estimate, 120);
  assert.deepEqual(a.labels, ['mada', 'web']);
  assert.equal(a.parents[0].key, 'APP-1');
  assert.equal(a.due, '2026-10-25');
  assert.equal(a.resolvedAt, '2026-10-20T15:30:00.000Z');
  assert.equal(a.commentList[0].body, '<p>Looks <strong>good</strong></p>');
  assert.deepEqual(a.blocks, [(await ok('GET', '/api/items/APP-5')).id]);
  assert.deepEqual(
    mm.statuses.map((s) => s.name),
    ['Open', 'Code Review', 'Closed'],
  );
  assert.equal((await ok('POST', '/api/items', { projectId: r.projectId, summary: 'Next' })).key, 'APP-6');
  assert.equal((await call('POST', '/api/import', { text: 'a,b\n1,2', project: { name: 'x' } })).body.error, 'title_needed');
});
test('a picture in the welcome of a project opens for whoever may see the project, and for nobody else', async () => {
  const f = await ok('POST', '/api/files?name=map.png', 'png', { raw: true, headers: { 'content-type': 'image/png' } }),
    see = async (as) => (await call('GET', f.url, undefined, { as })).status;
  assert.equal(await see('nour'), 404);
  await ok('PATCH', `/api/welcome/${p}`, { live: true, title: 'Hello', body: `<p>Where things are</p><img src="${f.url}">` });
  assert.equal(await see('nour'), 200);
  assert.equal((await ok('GET', `/api/welcome/${p}`, undefined, { as: 'nour' })).title, 'Hello');
  await ok('PATCH', `/api/projects/${p}`, { access: 'private' });
  assert.equal(await see('nour'), 404);
  await ok('PATCH', `/api/projects/${p}`, { access: 'open' });
  await ok('PATCH', `/api/welcome/${p}`, { live: false });
  assert.equal(await see('nour'), 404);
});
test('a parent named by its number, as newer Jira files do, is found', async () => {
  const csv = [
    'Summary,Issue key,Issue id,Issue Type,Status,Parent',
    'Pay,PAR-1,101,Story,To Do,',
    'Write the form,PAR-2,102,Sub-task,To Do,101',
  ].join('\n');
  const pv = await ok('POST', '/api/import/preview', { text: csv });
  const r = await ok('POST', '/api/import', { text: csv, map: pv.map, project: { name: 'Parents', key: 'PAR' } });
  assert.equal(r.items, 2);
  const c = await ok('GET', '/api/items/PAR-2');
  assert.equal(c.parents[0].key, 'PAR-1');
});
test('an assistant can use a key at the end of the address', async () => {
  const { token } = await ok('POST', '/api/me/keys', { name: 'Connector' });
  const ask = (path) => call('POST', path, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { as: null });
  assert.ok((await ask(`/mcp/${token}`)).body.result.tools.length >= 8);
  assert.equal((await ask('/mcp/spr_wrong')).status, 401);
});
test('the projects page gets how much is open and done', async () => {
  const n = await ok('GET', '/api/projects/numbers');
  assert.ok(n[p].open >= 1);
  assert.equal(typeof n[p].done, 'number');
});
test('CSV out is safe to open in a spreadsheet', async () => {
  await ok('POST', '/api/items', { projectId: p, summary: '=HYPERLINK("http://x","y")' });
  const r = await call('GET', '/api/export.csv?jql=&cols=key,summary');
  assert.match(r.body, /"'=HYPERLINK\(""http/);
});
test('a sandbox copy is separate from the real project', async () => {
  const { id } = await ok('POST', `/api/projects/${p}/copy`, { sandbox: true, items: true });
  const c = await ok('GET', `/api/projects/${id}`);
  assert.equal(c.sandboxOf, p);
  assert.equal(c.access, 'private');
  const l = await ok('GET', `/api/projects/${id}/items`),
    orig = await ok('GET', `/api/projects/${p}/items`);
  assert.equal(l.length, orig.length);
  await ok('PATCH', `/api/items/${c.key}-1`, { summary: 'Changed' });
  assert.equal((await ok('GET', '/api/items/CLN-1')).summary, 'Pay with mada');
  assert.equal((await call('DELETE', `/api/projects/${id}?name=nope`)).body.error, 'name_mismatch');
  await ok('DELETE', `/api/projects/${id}?name=${encodeURIComponent(c.name)}`);
});
test('a link made for someone is written in the log, and only an owner makes one for an owner', async () => {
  await ok('PATCH', `/api/admin/people/${nour}`, { role: 'admin' });
  assert.equal((await call('POST', '/api/admin/people/1/link', {}, { as: 'nour' })).status, 403);
  assert.match((await ok('POST', `/api/admin/people/${nour}/link`, {})).link, /^\/#\/join\//);
  const [last] = await ok('GET', '/api/admin/audit');
  assert.deepEqual([last.action, last.target], ['made a sign-in link', 'Nour Hassan']);
  await ok('PATCH', `/api/admin/people/${nour}`, { role: 'member' });
});
test('turning an account off ends it everywhere; the last owner stays', async () => {
  assert.equal((await call('PATCH', '/api/admin/people/1', { active: false })).body.error, 'last_owner');
  await ok('PATCH', `/api/admin/people/${nour}`, { active: false });
  assert.equal((await call('GET', '/api/boot', undefined, { as: 'nour' })).status, 401);
  assert.equal((await call('POST', '/api/login', { email: 'nour@example.com', password: 'another password' }, { as: 'x' })).status, 403);
  assert.ok((await ok('GET', '/api/admin/audit')).some((a) => a.action === 'account turned off'));
});
test('a test, a round and its result over the API', async () => {
  const at = `/api/projects/${p}`,
    { key } = await ok('POST', '/api/items', { projectId: p, summary: 'The list stays empty' }),
    { num } = await ok('POST', `${at}/tests`, { name: 'Book a visit', folder: 'Booking', steps: [{ do: 'Open', see: 'The times' }] });
  await ok('POST', '/api/items/CLN-1/tests', { num });
  assert.equal((await ok('PATCH', `${at}/tests/${num}`, { priority: 1 })).priority, 1);
  await ok('POST', `${at}/tests/bring`, { tests: [{ name: 'From a sheet' }] });
  await ok('POST', `${at}/tests/many`, { nums: [num + 1], folder: 'Accounts' });
  const { id } = await ok('POST', `${at}/rounds`, { name: 'Before 2.4', tests: [num, num + 1] });
  assert.equal((await ok('POST', `${at}/rounds/${id}/result`, { num, steps: ['fail'], note: 'Empty' })).result, 'fail');
  assert.equal((await ok('POST', `${at}/rounds/${id}/bug`, { num, item: key })).bugs[0].key, key);
  await ok('PATCH', `${at}/rounds/${id}`, { closed: true });
  assert.equal((await call('POST', `${at}/rounds/${id}/result`, { num, result: 'pass' })).body.error, 'round_closed');
  const r = await ok('GET', `${at}/rounds/${id}`),
    l = await ok('GET', `${at}/tests`),
    i = await ok('GET', '/api/items/CLN-1');
  assert.deepEqual([r.n, r.fail, l.rounds.length, l.tests.map((t) => t.folder), i.tests.fail], [2, 1, 1, ['Booking', 'Accounts'], 1]);
  await ok('DELETE', `${at}/rounds/${id}`);
  await ok('DELETE', `${at}/tests/${num}`);
  assert.equal((await call('GET', `${at}/tests/${num}`)).body.error, 'no_test');
});
test('backup and health checks', async () => {
  const { name } = await ok('POST', '/api/admin/backups', {});
  assert.ok(fs.statSync(path.join(dataDir, 'backups', name)).size > 1000);
  assert.equal((await call('GET', '/api/admin/backups/..%2Fsprint.db')).status, 404);
  const i = await ok('GET', '/api/admin/insights');
  assert.ok(i.items.total > 3);
  assert.ok(Array.isArray(i.tips));
  await settle();
  update('users', 1, { title: crypto.randomUUID() });
  assert.equal(get('SELECT 1 x').x, 1);
  assert.ok(today());
  run('SELECT 1');
});
test('every path of the page and every unknown API path answers sensibly', async () => {
  assert.equal((await call('GET', '/api/nope')).status, 404);
  assert.equal((await call('GET', '/healthz', undefined, { as: null })).body, 'ok');
  assert.equal((await call('GET', '/server/index.js', undefined, { as: null })).status, 404);
  assert.match((await call('GET', '/healthz', undefined, { as: null })).headers.get('content-security-policy'), /frame-ancestors/);
});
test('a live link opens from anywhere without signing in, and only that link', async () => {
  const l = await ok('POST', '/api/me/live', { name: 'Open', jql: '', cols: [['key', 'Key']] }),
    at = `/live/${l.token}.csv`;
  setSetting('ip_allow', ['10.9.9.9']);
  assert.equal((await call('GET', '/api/hello')).body.error, 'ip_blocked');
  const r = await call('GET', at, undefined, { as: null });
  setSetting('ip_allow', []);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/csv/);
  assert.match(r.body, /^\uFEFF?Key\r\n/);
  const sheets = await call('GET', at, undefined, {
    as: null,
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; GoogleDocs; apps-spreadsheets)' },
  });
  assert.match(sheets.body, /^Key\r\n/);
  assert.equal((await call('GET', '/live/nothing.csv', undefined, { as: null })).status, 404);
  assert.equal((await call('GET', '/api/me/live', undefined, { as: null })).status, 401);
  assert.equal((await ok('GET', '/api/me/live'))[0].hits, 2);
  assert.equal((await ok('GET', '/api/admin/live'))[0].token, undefined);
  await ok('DELETE', `/api/me/live/${l.id}`);
  assert.equal((await call('GET', at, undefined, { as: null })).status, 404);
});
