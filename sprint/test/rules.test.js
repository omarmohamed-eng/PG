import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { beforeEach, test } from 'node:test';
import { all, get, run, setSetting, val } from '../server/db.js';
import * as A from '../server/automation.js';
import * as Dev from '../server/dev.js';
import * as P from '../server/projects.js';
import { addDays, dow, today } from '../server/util.js';
import { saveTeam } from '../server/workspace.js';
import { add, as, code, fresh, items, one, person, project } from './helpers.js';

let owner, nour, karim, p;
const rule = (doc, name = 'Rule', by = owner) => A.saveRule(as(by), p.id, { name, doc });
const act = (kind, more = {}) => ({ t: 'act', kind, ...more });
const st = (id) => Object.entries(p.s).find(([, v]) => v === one(id).status_id)[0];
beforeEach(() => {
  ({ owner, nour, karim } = fresh());
  p = project(owner);
  run('DELETE FROM automations');
});

test('trigger, condition, then actions, with values filled in', async () => {
  rule({
    trigger: { kind: 'item.moved', to: ['In review'] },
    steps: [
      { t: 'cond', jql: 'type = Bug' },
      act('assign', { how: 'user', userId: karim.id }),
      act('comment', { text: '{{item.key}} came from {{change.from}}, by {{user.first}}. Due {{today+2}}' }),
      act('edit', { set: { priority: '1', due: '3', addLabels: ['hot'] } }),
    ],
  });
  const a = add(nour, p, 'Crash', { typeId: p.t.Bug }),
    b = add(nour, p, 'Story');
  for (const i of [a, b]) items.move(as(nour), i, { to: p.s['In review'] });
  await A.settle();
  assert.equal(one(a).assignee_id, karim.id);
  assert.equal(one(a).priority, 1);
  assert.equal(one(a).due_date, addDays(today(), 3));
  assert.deepEqual(items.byIds(nour, [a])[0].labels, ['hot']);
  const c = get('SELECT * FROM comments WHERE item_id=?', a);
  assert.equal(c.body, `<p>CLN-1 came from To do, by Nour. Due ${addDays(today(), 2)}</p>`);
  assert.equal(c.author, 'Automation');
  assert.equal(one(b).assignee_id, null);
  assert.deepEqual(
    all('SELECT state FROM automation_runs ORDER BY id').map((r) => r.state),
    ['done', 'nothing'],
  );
});
test('a rule can watch every field that the page offers', async () => {
  const a = add(nour, p, 'S'),
    team = saveTeam(as(owner), { name: 'Phone app' }),
    epic = add(nour, p, 'E', { typeId: p.t.Epic }),
    to = {
      summary: { summary: 'T' },
      description: { description: '<p>Why</p>' },
      priority: { priority: 1 },
      points: { points: 3 },
      estimate: { estimate: '3h' },
      due: { due: '2026-12-30' },
      start: { start: '2026-12-20' },
      sprint: { sprintId: P.saveSprint(as(owner), p.id, { name: 'S1' }) },
      release: { releases: [P.saveRelease(as(owner), p.id, { name: '1.0' })] },
      labels: { labels: ['hot'] },
      component: { components: [P.saveComponent(as(owner), p.id, { name: 'API' })] },
      parent: { parentId: epic },
      team: { teamId: team },
      flagged: { flagged: true },
      type: { typeId: p.t.Bug },
      reporter: { reporterId: karim.id },
    };
  for (const f of Object.keys(to)) rule({ trigger: { kind: 'item.updated', fields: [f] }, steps: [act('comment', { text: f })] }, f);
  for (const patch of Object.values(to)) items.change(as(nour), a, patch);
  await A.settle();
  assert.deepEqual(
    all('SELECT body FROM comments ORDER BY id').map((c) => c.body.replace(/<.*?>/g, '')),
    Object.keys(to),
  );
});
test('finishing the last subtask finishes the parent, and rules do not run in circles', async () => {
  const lib = A.LIBRARY.find((l) => l.name.startsWith('All subtasks finished'));
  rule(lib.doc);
  rule({ trigger: { kind: 'item.updated', fields: ['priority'] }, steps: [act('edit', { set: { points: '5' } })] });
  rule({ trigger: { kind: 'item.updated', fields: ['points'] }, steps: [act('edit', { set: { priority: '2' } })] });
  const s = add(nour, p, 'S'),
    x = add(nour, p, 'x', { typeId: p.t.Subtask, parentId: s }),
    y = add(nour, p, 'y', { typeId: p.t.Subtask, parentId: s });
  items.move(as(nour), x, { to: p.s.Done });
  await A.settle();
  assert.equal(st(s), 'To do');
  items.move(as(nour), y, { to: p.s.Done });
  await A.settle();
  assert.equal(st(s), 'Done');
  items.change(as(nour), s, { priority: 1 });
  await A.settle();
  assert.equal(one(s).priority, 2);
  assert.equal(one(s).points, 5);
  assert.ok(val('SELECT count(*) FROM automation_runs') < 12);
});
test('if and else, related items, new items and links', async () => {
  rule({
    trigger: { kind: 'item.created' },
    steps: [
      { t: 'cond', jql: 'type = Story' },
      {
        t: 'if',
        cond: [{ kind: 'compare', left: '{{item.points}}', op: 'more', right: '5' }],
        yes: [act('subtasks', { list: ['Design', 'Build', 'Design'] })],
        no: [act('create', { type: 'Task', summary: 'Check {{item.summary}}', link: 'relates to' })],
      },
    ],
  });
  const big = add(nour, p, 'Big', { points: 8 }),
    small = add(nour, p, 'Small', { points: 2 });
  await A.settle();
  assert.deepEqual(
    items.full(nour, big).children.map((c) => c.summary),
    ['Design', 'Build'],
  );
  assert.equal(items.full(nour, small).linkList[0].item.summary, 'Check Small');
});
test('sharing work out: in turns, and to who has the least', async () => {
  const t = saveTeam(as(owner), { name: 'Web', members: [nour.id, karim.id] });
  const r = rule({ trigger: { kind: 'item.created' }, steps: [act('assign', { how: 'round', teamId: t })] });
  const l = [1, 2, 3].map((n) => add(owner, p, `i${n}`));
  await A.settle();
  assert.deepEqual(
    l.map((i) => one(i).assignee_id),
    [nour.id, karim.id, nour.id],
  );
  A.dropRule(as(owner), p.id, r);
  rule({ trigger: { kind: 'item.created' }, steps: [act('assign', { how: 'balanced', teamId: t })] });
  const n = add(owner, p, 'next');
  await A.settle();
  assert.equal(one(n).assignee_id, karim.id);
});
test('a failing action is reported, the others still happen, and the owner hears of a rule that broke', async () => {
  const r = rule({ trigger: { kind: 'item.created' }, steps: [act('move', { to: 'Nowhere' }), act('edit', { set: { points: '1' } })] });
  const a = add(nour, p, 'x');
  await A.settle();
  assert.equal(one(a).points, 1);
  const x = A.runsOf(owner, p.id, r)[0];
  assert.equal(x.state, 'partial');
  assert.equal(x.log[0].code, 'no_status');
  run('UPDATE users SET active=0 WHERE id=?', owner.id);
  add(nour, p, 'y');
  await A.settle();
  assert.equal(val('SELECT last_state FROM automations WHERE id=?', r), 'failed');
});
test('rules act with the rights of their owner only', async () => {
  const q = project(owner, { name: 'Secret', key: 'SEC', access: 'private' });
  const boss = person('Lead');
  P.setMember(as(owner), p.id, boss.id, 'admin');
  const s = add(owner, q, 'Hidden');
  rule(
    {
      trigger: { kind: 'item.created' },
      steps: [
        { t: 'each', of: 'search', jql: 'project = SEC', steps: [act('edit', { set: { priority: '1' } })] },
        act('link', { link: 'relates to', to: 'SEC-1' }),
      ],
    },
    'x',
    boss,
  );
  add(nour, p, 'x');
  await A.settle();
  assert.equal(one(s).priority, 3);
  assert.equal(val('SELECT count(*) FROM links'), 0);
  assert.throws(() => A.saveRule(as(nour), p.id, { name: 'n', doc: {} }), code('no_permission'));
});
test('trying a rule leaves nothing behind', async () => {
  const a = add(nour, p, 'x');
  const r = await A.tryRule(
    as(owner),
    p.id,
    {
      trigger: { kind: 'item.created' },
      steps: [act('move', { to: 'Done' }), act('create', { summary: 'New' }), act('request', { url: 'https://example.com/{{item.key}}' })],
    },
    'CLN-1',
  );
  assert.equal(r.state, 'done');
  assert.deepEqual(
    r.log.map((l) => l.code),
    ['moved', 'created', 'would_send'],
  );
  assert.equal(st(a), 'To do');
  assert.equal(val('SELECT count(*) FROM items'), 1);
});
test('timetables', async () => {
  const from = Date.parse('2027-01-06T05:00:00Z'); // a Wednesday, 07:00 in Cairo
  assert.equal(A.nextTime({ every: 'day', at: '09:00' }, from), '2027-01-06T07:00:00.000Z');
  assert.equal(A.nextTime({ every: 'day', at: '06:00' }, from), '2027-01-07T04:00:00.000Z');
  assert.equal(dow(A.nextTime({ every: 'workday', at: '09:00' }, Date.parse('2027-01-07T12:00:00Z')).slice(0, 10)), 0);
  assert.equal(A.nextTime({ every: 'month', dom: 31, at: '09:00' }, Date.parse('2027-02-01T00:00:00Z')).slice(0, 10), '2027-02-28');
  const r = rule({
    trigger: { kind: 'schedule', every: 'day', at: '09:00', jql: 'points is EMPTY' },
    steps: [act('edit', { set: { points: '1' } })],
  });
  const a = add(nour, p, 'x'),
    b = add(nour, p, 'y', { points: 3 });
  run('UPDATE automations SET next_at=? WHERE id=?', '2020-01-01T00:00:00Z', r);
  A.tick();
  await A.settle();
  assert.equal(one(a).points, 1);
  assert.equal(one(b).points, 3);
  assert.ok(val('SELECT next_at FROM automations WHERE id=?', r) > new Date().toISOString());
  setSetting('rules_paused', true);
  run('UPDATE automations SET next_at=? WHERE id=?', '2020-01-01T00:00:00Z', r);
  add(nour, p, 'z');
  A.tick();
  await A.settle();
  assert.equal(one(3).points, null);
});
test('web requests: private addresses are refused, incoming ones start a rule', async () => {
  for (const ip of [
    '127.0.0.1',
    '10.1.1.1',
    '172.18.0.2',
    '192.168.1.1',
    '169.254.169.254',
    '::1',
    'fd00::1',
    '::ffff:127.0.0.1',
    '100.64.0.1',
  ])
    assert.ok(A.isPrivate(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.ok(!A.isPrivate(ip), ip);
  await assert.rejects(A.send('http://localhost:1/x', 'POST', '{}'), code('blocked_address'));
  await assert.rejects(A.send('http://[::1]:1/x', 'POST', '{}'), code('blocked_address'));
  await assert.rejects(A.send('file:///etc/passwd', 'GET'), code('bad_url'));
  let got;
  const s = http
    .createServer((q, r) => {
      let b = '';
      q.on('data', (d) => {
        b += d;
      }).on('end', () => {
        got = [q.url, JSON.parse(b)];
        r.end();
      });
    })
    .listen(0);
  await new Promise((r) => {
    s.once('listening', r);
  });
  process.env.ALLOW_LOCAL_REQUESTS = '1';
  rule({
    trigger: { kind: 'item.created' },
    steps: [act('request', { url: `http://127.0.0.1:${s.address().port}/hit?q={{item.summary}}`, body: '{"t":"{{item.summary}}"}' })],
  });
  add(nour, p, 'Say "hi" & go');
  await A.settle();
  delete process.env.ALLOW_LOCAL_REQUESTS;
  s.close();
  assert.deepEqual(got, ['/hit?q=Say%20%22hi%22%20%26%20go', { t: 'Say "hi" & go' }]);
  run('DELETE FROM automations');
  const r = rule({ trigger: { kind: 'webhook' }, steps: [act('comment', { text: 'Client said {{body.msg}}' })] });
  A.hook(get('SELECT token FROM automations WHERE id=?', r).token, { item: 'CLN-1', msg: 'ok <b>' });
  await A.settle();
  assert.equal(val('SELECT body FROM comments ORDER BY id DESC'), '<p>Client said ok &lt;b&gt;</p>');
  assert.throws(() => A.hook('nope', {}), code('not_found'));
});
test('GitHub: only signed calls count; branches, commits, pull requests, reviews, builds and releases find their items', async () => {
  const repo = Dev.addRepo(as(owner), { name: 'https://github.com/acme/clinics' }),
    tok = repo.hook.split('/').pop();
  const send = (ev, body, sig) => {
    const raw = JSON.stringify({ repository: { full_name: 'acme/clinics', html_url: 'https://github.com/acme/clinics' }, ...body });
    return Dev.github(tok, ev, raw, sig ?? `sha256=${crypto.createHmac('sha256', repo.secret).update(raw).digest('hex')}`);
  };
  rule({ trigger: { kind: 'pr.opened' }, steps: [act('move', { to: 'In review' })] }, 'a');
  rule({ trigger: { kind: 'pr.merged' }, steps: [act('move', { to: 'Testing' }), act('comment', { text: 'Merged: {{pr.title}}' })] }, 'b');
  const a = add(nour, p, 'Double booking', { estimate: '4h' });
  assert.throws(() => send('push', {}, 'sha256=00'), code('bad_signature'));
  send('push', {
    ref: 'refs/heads/cln-1-fix',
    commits: [
      {
        id: 'abc',
        message: 'CLN-1 #in-progress #time 1h 30m wrote the lock #comment Looks right',
        url: 'u',
        author: { name: 'N', email: nour.email },
        timestamp: new Date().toISOString(),
        added: ['x'],
      },
    ],
  });
  await A.settle();
  assert.equal(st(a), 'In progress');
  assert.equal(one(a).spent, 90);
  assert.equal(val('SELECT body FROM comments WHERE item_id=?', a), '<p>Looks right</p>');
  const pr = (more) => ({
    number: 87,
    title: 'CLN-1 Lock the slot',
    html_url: 'https://github.com/acme/clinics/pull/87',
    state: 'open',
    head: { ref: 'cln-1-fix', sha: 's1' },
    base: { ref: 'main' },
    user: { login: 'nour-dev' },
    created_at: '2026-12-20T10:00:00Z',
    updated_at: '2026-12-20T10:00:00Z',
    ...more,
  });
  send('pull_request', { action: 'opened', pull_request: pr() });
  await A.settle();
  assert.equal(st(a), 'In review');
  send('workflow_run', {
    workflow_run: {
      id: 5,
      name: 'Tests',
      head_sha: 's1',
      head_branch: 'cln-1-fix',
      status: 'completed',
      conclusion: 'success',
      run_number: 3,
      html_url: 'b',
    },
  });
  send('pull_request_review', {
    action: 'submitted',
    review: { state: 'approved', user: { login: 'karim' }, submitted_at: '2026-12-20T14:00:00Z' },
    pull_request: pr(),
  });
  const l = items.byIds(nour, [a])[0];
  assert.deepEqual([l.pr.num, l.pr.state, l.pr.checks, l.pr.reviews], ['87', 'open', 'success', 1]);
  send('pull_request', { action: 'closed', pull_request: pr({ state: 'closed', merged_at: '2026-12-21T10:00:00Z' }) });
  await A.settle();
  assert.equal(st(a), 'Testing');
  send('deployment_status', {
    deployment: { id: 9, environment: 'Production', sha: 's1', ref: 'main', created_at: '2026-12-21T12:00:00Z' },
    deployment_status: { state: 'success', created_at: '2026-12-21T12:01:00Z' },
  });
  const d = items.full(nour, a).dev;
  assert.deepEqual(d.map((x) => x.kind).sort(), ['branch', 'build', 'commit', 'deploy', 'pr']);
  assert.equal(d.find((x) => x.kind === 'deploy').state, 'success');
  assert.deepEqual(items.search(nour, 'pr = merged and branch = yes').total, 1);
  send('push', { ref: 'refs/heads/main', commits: [{ id: 'z', message: 'CLN-1 #done', author: { email: 'stranger@example.com' } }] });
  assert.equal(st(a), 'Testing');
});
