// The tests people do by hand: the library, a round before a release, and what a result says about the items it covers.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { settle } from '../server/automation.js';
import * as Rules from '../server/automation.js';
import { all, get, run, val } from '../server/db.js';
import { compile } from '../server/jql.js';
import { call } from '../server/mcp.js';
import * as P from '../server/projects.js';
import * as Q from '../server/quality.js';
import * as W from '../server/workspace.js';
import { parseCsv, testsOf } from '../shared/sheet.js';
import { add, as, code, fresh, items, one, person, project } from './helpers.js';

let owner, nour, karim, p, book, pay;
const steps = (...l) => l.map((x) => ({ do: x, see: `${x} works` }));
/** A new test of the library, by its number. */
const make = (name, more = {}) => Q.save(as(nour), p.id, { name, folder: 'Booking', steps: steps('Open', 'Press'), ...more });
const start = (tests, more = {}) => Q.start(as(nour), p.id, { name: 'Before 2.4', tests, ...more });
const mark = (id, num, more, who = nour) => Q.result(as(who), p.id, id, { num, ...more });
const light = (id) => items.byIds(owner, [id])[0].tests;
const found = (q) => items.search(owner, `project = CLN AND ${q}`).items.map((i) => i.id);
beforeEach(() => {
  ({ owner, nour, karim } = fresh());
  p = project(owner);
  book = add(nour, p, 'Doctor picks a free slot');
  pay = add(nour, p, 'Patient pays online');
});

test('a test keeps its steps, its folder and the items it covers', () => {
  const n = make('  Book a visit ', {
    folder: ' Booking / From the phone /',
    ready: 'A clinic with one doctor',
    steps: [{ do: 'Open the page', see: 'The free times' }, { do: ' ', see: '' }, { do: 'Press 10:00' }],
    items: ['CLN-1'],
    priority: 2,
  });
  const t = Q.one(karim, p.id, n);
  assert.equal(n, 1);
  assert.deepEqual([t.name, t.folder, t.ready, t.priority], ['Book a visit', 'Booking/From the phone', 'A clinic with one doctor', 2]);
  assert.deepEqual(t.steps, [
    { do: 'Open the page', see: 'The free times' },
    { do: 'Press 10:00', see: '' },
  ]);
  assert.deepEqual(t.items, [book]);
  Q.save(as(karim), p.id, { items: [pay], name: 'Pay for a visit' }, n);
  assert.deepEqual(
    [Q.one(nour, p.id, n).name, Q.one(nour, p.id, n).items, Q.one(nour, p.id, n).steps.length],
    ['Pay for a visit', [pay], 2],
  );
  assert.throws(() => make(' '), code('name_needed'));
  assert.throws(
    () => make('Far', { items: [add(nour, project(owner, { key: 'OTH', name: 'Other' }), 'Elsewhere')] }),
    code('other_project'),
  );
  assert.equal(make('The next one'), 2, 'a refused one takes no number');
});
test('the library lists every test with its newest result, and the archive apart', () => {
  const a = make('A', { items: [book] }),
    b = make('B'),
    c = make('C', { folder: '' });
  const r = start([a, b]);
  mark(r, a, { result: 'fail' });
  mark(r, b, { result: 'skip' });
  Q.many(as(nour), p.id, { nums: [c], archived: true });
  const l = Q.library(karim, p.id);
  assert.deepEqual(
    l.tests.map((t) => [t.num, t.folder, t.steps, t.last, !!t.archivedAt, t.items]),
    [
      [a, 'Booking', 2, 'fail', false, [book]],
      [b, 'Booking', 2, null, false, []],
      [c, '', 2, null, true, []],
    ],
    'a skipped test says nothing',
  );
  assert.deepEqual(
    l.rounds.map((x) => [x.name, x.n, x.pass, x.fail, x.blocked, x.skip, x.closedAt]),
    [['Before 2.4', 2, 0, 1, 0, 1, null]],
  );
});
test('several tests move together, and a folder is renamed with everything in it', () => {
  const [a, b, c] = [make('A'), make('B', { folder: 'Booking/Phone' }), make('C', { folder: 'Bookings' })];
  const folders = () => Q.library(nour, p.id).tests.map((t) => t.folder);
  assert.equal(Q.many(as(nour), p.id, { from: 'Booking', folder: 'Visits' }).n, 2);
  assert.deepEqual(folders(), ['Visits', 'Visits/Phone', 'Bookings'], 'a name that only begins the same stays');
  Q.many(as(nour), p.id, { nums: [a, c], folder: 'Old', priority: 1 });
  assert.deepEqual(folders(), ['Old', 'Visits/Phone', 'Old']);
  Q.many(as(nour), p.id, { nums: [b, c], item: book });
  assert.equal(light(book).n, 2);
  assert.throws(() => Q.many(as(nour), p.id, { nums: [a], remove: true }), code('no_permission'), 'deleting is for project admins');
  assert.equal(Q.many(as(owner), p.id, { nums: [a, b], remove: true }).n, 2);
  assert.equal(Q.library(nour, p.id).tests.length, 1);
  assert.equal(light(book).n, 1);
});
test('tests come in from a sheet in one go', () => {
  const nums = Q.bring(as(nour), p.id, {
    tests: [{ name: 'Sign in', folder: 'Accounts', steps: steps('Type') }, { name: '' }, { name: 'Sign out', folder: 'Accounts' }],
  });
  assert.deepEqual(nums, { n: 2, left: 1 });
  assert.deepEqual(
    Q.library(nour, p.id).tests.map((t) => [t.num, t.name, t.folder]),
    [
      [1, 'Sign in', 'Accounts'],
      [2, 'Sign out', 'Accounts'],
    ],
  );
  assert.throws(() => Q.bring(as(nour), p.id, { tests: [] }), code('nothing_to_add'));
});
test('a round is shared out in the order of the folders, and people hear about it', () => {
  const l = ['B/1', 'A/1', 'A/2', 'B/2', 'C/1'].map((x) => make(x, { folder: x[0] }));
  const id = start(l, { people: [karim.id, nour.id], place: ' Test server, iPhone ' }),
    r = Q.round(nour, p.id, id);
  assert.deepEqual(
    r.tests.map((t) => [t.name, t.userId]),
    [
      ['A/1', karim.id],
      ['A/2', karim.id],
      ['B/1', karim.id],
      ['B/2', nour.id],
      ['C/1', nour.id],
    ],
  );
  assert.deepEqual([r.name, r.place, r.n, r.createdBy], ['Before 2.4', 'Test server, iPhone', 5, nour.id]);
  const heard = all("SELECT user_id, data FROM notifications WHERE kind='round'");
  assert.deepEqual(
    heard.map((n) => [n.user_id, JSON.parse(n.data).n, JSON.parse(n.data).roundId]),
    [[karim.id, 3, id]],
    'not the one who started it',
  );
  const guest = person('Rana', 'guest');
  run("INSERT INTO project_members (project_id, user_id, role) VALUES (?,?,'viewer')", p.id, guest.id);
  assert.throws(() => start(l, { people: [guest.id] }), code('no_person'), 'someone who may only look cannot test');
  assert.throws(() => start([]), code('no_tests'));
  assert.throws(() => start([99]), code('no_tests'));
});
test('steps decide the result, and the whole test can be decided at once', () => {
  const n = make('Book', { steps: steps('One', 'Two', 'Three') }),
    id = start([n]);
  assert.equal(mark(id, n, { steps: ['pass'] }).result, null, 'not finished');
  assert.equal(mark(id, n, { steps: ['pass', 'fail'], note: 'It stays empty' }).result, 'fail');
  assert.equal(mark(id, n, { steps: ['pass', 'blocked', 'pass'] }).result, 'blocked');
  assert.equal(mark(id, n, { steps: ['pass', 'skip', 'pass'] }).result, 'pass');
  const x = mark(id, n, { result: 'pass' });
  assert.deepEqual([x.result, x.marks, x.note, x.byId], ['pass', ['pass', 'pass', 'pass'], 'It stays empty', nour.id]);
  const none = mark(id, n, { result: null, note: '' });
  assert.deepEqual([none.result, none.marks, none.at, none.byId, none.note], [null, [], null, null, '']);
  assert.throws(() => mark(id, n, { result: 'maybe' }), code('bad_result'));
  assert.throws(() => mark(id, 77, { result: 'pass' }), code('no_test'));
});
test('whoever begins a test that nobody has takes it', () => {
  const n = make('Book'),
    id = start([n]);
  assert.equal(Q.round(nour, p.id, id).tests[0].userId, null);
  assert.equal(mark(id, n, { steps: ['pass'] }, karim).userId, karim.id);
  assert.equal(mark(id, n, { result: 'pass' }, nour).userId, karim.id, 'it stays theirs when someone else decides');
  assert.equal(Q.round(nour, p.id, id).tests[0].byId, nour.id);
});
test('a result belongs to the steps as they were when it was tried', () => {
  const n = make('Book'),
    id = start([n]);
  mark(id, n, { result: 'fail' });
  Q.save(as(nour), p.id, { steps: steps('Something new', 'More', 'And more') }, n);
  const t = () => Q.round(nour, p.id, id).tests[0];
  assert.deepEqual([t().steps.map((s) => s.do), t().changed], [['Open', 'Press'], true]);
  mark(id, n, { result: null });
  assert.deepEqual([t().steps.map((s) => s.do), t().changed], [['Something new', 'More', 'And more'], false]);
});
test('an item shows how its tests are doing, and can be found by it', () => {
  const a = make('A', { items: [book] }),
    b = make('B', { items: [book] }),
    id = start([a, b]);
  assert.deepEqual(light(book), { n: 2, pass: 0, fail: 0 });
  assert.equal(light(pay), null);
  assert.deepEqual([found('tests = waiting'), found('tests is EMPTY'), found('tests = passing')], [[book], [pay], []]);
  mark(id, a, { result: 'pass' });
  mark(id, b, { result: 'blocked' });
  assert.deepEqual(light(book), { n: 2, pass: 1, fail: 1 });
  assert.deepEqual([found('tests = failing'), found('tests != failing')], [[book], [pay]]);
  mark(id, b, { result: 'pass' });
  assert.deepEqual([found('tests = passing'), found('tests is not EMPTY')], [[book], [book]]);
  assert.deepEqual(
    items.full(nour, 'CLN-1').testList.map((t) => [t.num, t.name, t.last]),
    [
      [a, 'A', 'pass'],
      [b, 'B', 'pass'],
    ],
  );
  Q.many(as(nour), p.id, { nums: [a, b], archived: true });
  assert.equal(light(book), null, 'archived tests do not count');
  assert.throws(() => compile('tests = green', owner), code('bad_query'));
});
test('a list can be put in order by how the tests are doing', () => {
  const more = ['Third', 'Fourth'].map((x) => add(nour, p, x)),
    nums = [make('A', { items: [book] }), make('B', { items: [pay] }), make('C', { items: [more[0]] })],
    id = start(nums);
  mark(id, nums[0], { result: 'pass' });
  mark(id, nums[2], { result: 'fail' });
  const order = (dir) => found(`type is not EMPTY ORDER BY tests ${dir}`);
  assert.deepEqual(order('ASC'), [more[0], pay, book, more[1]], 'failing, waiting, passing, and last the ones without');
  assert.deepEqual(order('DESC'), [book, pay, more[0], more[1]]);
});
test('a workflow can ask that the tests passed', () => {
  const flow = p.workflows[0];
  const doc = {
    ...flow.doc,
    transitions: flow.doc.transitions.map((t) => (t.to === p.s.Done ? { ...t, rules: { ...t.rules, require: ['tests'] } } : t)),
  };
  P.saveFlow(as(owner), p.id, flow.id, { doc });
  const n = make('A', { items: [book] }),
    id = start([n]),
    finish = (x) => items.move(as(nour), x, { to: p.s.Done });
  assert.throws(
    () => finish(book),
    (e) => e.code === 'transition_needs' && e.extra.need[0] === 'tests',
  );
  finish(pay);
  mark(id, n, { result: 'pass' });
  finish(book);
  assert.equal(one(book).status_id, p.s.Done);
});
test('a bug found in a round hangs on the result and on the item, and says when to try again', () => {
  const n = make('A', { items: [book] }),
    id = start([n]);
  mark(id, n, { result: 'fail' });
  const bug = add(nour, p, 'The list stays empty', { typeId: p.t.Bug });
  const t = Q.bug(as(nour), p.id, id, { num: n, item: bug });
  assert.deepEqual([t.bugs.map((b) => b.id), t.again], [[bug], false]);
  assert.deepEqual({ ...get('SELECT kind, from_id, to_id FROM links') }, { kind: 'relates', from_id: bug, to_id: book });
  items.move(as(nour), bug, { to: p.s.Done });
  assert.equal(Q.round(nour, p.id, id).tests[0].again, true);
  mark(id, n, { result: 'pass' });
  assert.equal(Q.round(nour, p.id, id).tests[0].again, false);
  assert.deepEqual(Q.bug(as(nour), p.id, id, { num: n, item: bug, on: false }).bugs, []);
});
test('the test that found a bug is the one that shows it is gone', () => {
  const n = make('A', { items: [book] }),
    id = start([n]),
    bug = add(nour, p, 'The list stays empty', { typeId: p.t.Bug }),
    other = add(nour, p, 'And the page is slow', { typeId: p.t.Bug });
  mark(id, n, { result: 'fail' });
  for (const x of [bug, other]) Q.bug(as(nour), p.id, id, { num: n, item: x });
  assert.deepEqual([light(bug), found('tests = failing')], [{ n: 1, pass: 0, fail: 1 }, [book, bug, other]]);
  assert.equal(all('SELECT 1 FROM links WHERE from_id=? AND to_id=?', other, bug).length, 0, 'two bugs of one test are two things');
  const [t] = items.full(nour, one(bug).key).testList;
  assert.deepEqual([t.num, t.name, t.last, t.foundIn, t.found, t.covers], [n, 'A', 'fail', id, 'Before 2.4', 0]);
  const [c] = items.full(nour, 'CLN-1').testList;
  assert.deepEqual([c.found, c.covers], [null, 1], 'this one was only covered');
  assert.deepEqual(Q.library(nour, p.id).tests[0].bugs, [bug, other]);
  const again = start([n], { name: 'Second' });
  assert.equal(items.full(nour, one(bug).key).testList[0].roundId, again, 'it waits in the round that runs');
  mark(again, n, { result: 'pass' });
  assert.deepEqual([light(bug), found('tests = passing')], [{ n: 1, pass: 1, fail: 0 }, [book, bug, other]]);
  Q.save(as(nour), p.id, { items: [book, bug] }, n);
  assert.equal(light(bug).n, 1, 'covered and found is still one test');
  Q.save(as(nour), p.id, { items: [book] }, n);
  Q.bug(as(nour), p.id, id, { num: n, item: bug, on: false });
  assert.equal(light(bug), null);
  const far = add(nour, project(owner, { key: 'OTH', name: 'Other' }), 'The library behind it');
  assert.ok(Q.bug(as(nour), p.id, id, { num: n, item: far }).bugs.some((b) => b.id === far));
  assert.equal(light(far), null, 'tests speak only for items of their own project');
});
test('a finished round stays as it is until it is opened again', () => {
  const [a, b, c] = [make('A'), make('B'), make('C')],
    id = start([a, b]);
  mark(id, a, { result: 'pass' });
  Q.change(as(nour), p.id, id, { closed: true });
  const r = Q.round(nour, p.id, id);
  assert.deepEqual([!!r.closedAt, r.closedBy, r.pass, r.n], [true, nour.id, 1, 2]);
  assert.throws(() => mark(id, b, { result: 'pass' }), code('round_closed'));
  assert.throws(() => Q.change(as(nour), p.id, id, { add: [c] }), code('round_closed'));
  Q.change(as(nour), p.id, id, { closed: false });
  Q.change(as(nour), p.id, id, { add: [c, a], drop: [b], name: 'Round 2', give: { nums: [c], userId: karim.id } });
  assert.deepEqual(
    Q.round(nour, p.id, id).tests.map((t) => [t.name, t.result, t.userId]),
    [
      ['A', 'pass', nour.id],
      ['C', null, karim.id],
    ],
    'what is in it already keeps its result',
  );
});
test('the newest result counts, also after it is taken back or its round is deleted', () => {
  const n = make('A', { items: [book] }),
    one_ = start([n]),
    two = start([n], { name: 'Second' }),
    last = () => Q.one(nour, p.id, n).last;
  Q.result(as(nour, { at: '2026-01-01T10:00:00.000Z' }), p.id, one_, { num: n, result: 'pass' });
  Q.result(as(nour, { at: '2026-01-02T10:00:00.000Z' }), p.id, two, { num: n, result: 'fail' });
  assert.equal(last(), 'fail');
  assert.deepEqual(
    Q.one(nour, p.id, n).runs.map((r) => [r.round, r.result]),
    [
      ['Second', 'fail'],
      ['Before 2.4', 'pass'],
    ],
  );
  mark(two, n, { result: null });
  assert.equal(last(), 'pass');
  Q.result(as(nour, { at: '2026-01-03T10:00:00.000Z' }), p.id, two, { num: n, result: 'fail' });
  assert.throws(() => Q.dropRound(as(karim), p.id, two), code('no_permission'));
  Q.dropRound(as(owner), p.id, two);
  assert.deepEqual([last(), light(book)], ['pass', { n: 1, pass: 1, fail: 0 }]);
  const empty = start([n], { name: 'By mistake' });
  Q.dropRound(as(nour), p.id, empty);
  assert.equal(val('SELECT count(*) FROM rounds'), 1, 'whoever began a round may drop it while nothing is in it');
});
test('only what a person may see or do', () => {
  const guest = person('Rana', 'guest');
  run("INSERT INTO project_members (project_id, user_id, role) VALUES (?,?,'viewer')", p.id, guest.id);
  const secret = P.saveLevel(as(owner), p.id, { name: 'Team', members: { roles: ['admin', 'member'] } }),
    n = make('A', { items: [book, pay] }),
    id = start([n]);
  mark(id, n, { result: 'fail' });
  Q.bug(as(nour), p.id, id, { num: n, item: pay });
  items.change(as(owner), pay, { securityId: secret });
  assert.deepEqual(Q.library(guest, p.id).tests[0].items, [book]);
  assert.deepEqual([Q.one(guest, p.id, n).items, Q.round(guest, p.id, id).tests[0].bugs], [[book], []]);
  assert.throws(() => Q.save(as(guest), p.id, { name: 'X' }), code('no_permission'));
  assert.throws(() => mark(id, n, { result: 'pass' }, guest), code('no_permission'));
  assert.throws(() => Q.library(person('Nobody', 'guest'), p.id), code('no_project'));
});
test('changing what a test covers does not drop an item this person cannot see', () => {
  const only = P.saveLevel(as(owner), p.id, { name: 'Admins', members: { roles: ['admin'] } }),
    n = make('A', { items: [book, pay] });
  items.change(as(owner), pay, { securityId: only });
  Q.save(as(karim), p.id, { items: [] }, n);
  assert.deepEqual(Q.one(owner, p.id, n).items, [pay]);
});
test('an item takes a test along from its own page, and leaves it when it moves away', () => {
  const n = make('A');
  Q.cover(as(nour), 'CLN-1', { num: n });
  assert.deepEqual(Q.one(nour, p.id, n).items, [book]);
  assert.equal(Q.cover(as(nour), 'CLN-2', { name: 'Pay with a card', steps: steps('Pay') }), 2, 'a new one');
  assert.deepEqual([Q.one(nour, p.id, 2).items, Q.one(nour, p.id, 2).folder], [[pay], '']);
  Q.cover(as(nour), 'CLN-1', { num: n, on: false });
  assert.deepEqual(Q.one(nour, p.id, n).items, []);
  const other = project(owner, { key: 'OTH', name: 'Other' });
  items.transfer(as(nour), pay, { projectId: other.id });
  assert.deepEqual(Q.one(nour, p.id, 2).items, []);
});
test('rules hear about a test that failed and a round that ended', async () => {
  const say = (kind, text) =>
    Rules.saveRule(as(owner), p.id, {
      name: kind,
      doc: { trigger: { kind }, steps: [{ t: 'act', kind: 'notify', to: [owner.id], text }] },
    });
  Rules.saveRule(as(owner), p.id, {
    name: 'Back to work',
    doc: {
      trigger: { kind: 'test.failed' },
      steps: [{ t: 'act', kind: 'comment', text: '{{test.name}} failed in {{round.name}}: {{test.note}}' }],
    },
  });
  say('round.closed', '{{round.name}}: {{round.pass}} of {{round.n}}, {{round.fail}} failed');
  const n = make('A', { items: [book, pay] }),
    id = start([n]);
  mark(id, n, { result: 'fail', note: 'It stays empty' });
  mark(id, n, { note: 'It stays empty, also on Android' });
  Q.change(as(nour), p.id, id, { closed: true });
  await settle();
  assert.deepEqual(
    all('SELECT item_id, body FROM comments ORDER BY item_id').map((c) => [c.item_id, c.body]),
    [book, pay].map((i) => [i, '<p>A failed in Before 2.4: It stays empty</p>']),
    'once for each item it covers',
  );
  assert.equal(JSON.parse(get("SELECT data FROM notifications WHERE kind='rule'").data).text, 'Before 2.4: 0 of 1, 1 failed');
});
test('a copy of the project has the same tests, and the start page says what waits for me', () => {
  const n = make('A', { items: [book] }),
    b = make('B'),
    id = start([n, b], { people: [karim.id] });
  mark(id, n, { result: 'pass' }, karim);
  assert.deepEqual(W.home(karim).rounds, [{ id, projectId: p.id, name: 'Before 2.4', left: 1, n: 2 }]);
  assert.deepEqual(W.home(nour).rounds, []);
  const copy = P.copyProject(as(owner), p.id, { name: 'Trial', items: true, sandbox: true }),
    l = Q.library(owner, copy);
  assert.deepEqual(
    l.tests.map((t) => [t.name, t.folder, t.last, t.items.length]),
    [
      ['A', 'Booking', null, 1],
      ['B', 'Booking', null, 0],
    ],
  );
  assert.notDeepEqual(l.tests[0].items, [book]);
  assert.deepEqual(l.rounds, []);
});
test('an assistant reads the tests of a project and writes new ones', () => {
  const ctx = as(nour, { via: 'api' });
  make('Old one');
  const r = call(ctx, 'create_tests', {
    project: 'cln',
    tests: [
      {
        name: 'Pay by card',
        folder: 'Payments',
        ready: 'A visit that is not paid',
        steps: [{ do: 'Press pay', see: 'The card form' }],
        covers: ['CLN-2'],
      },
      { name: 'Pay in cash' },
    ],
  });
  assert.deepEqual(r, { created: ['T2', 'T3'] });
  assert.deepEqual(call(ctx, 'list_tests', { project: 'CLN', item: 'CLN-2' }), [
    {
      test: 'T2',
      name: 'Pay by card',
      folder: 'Payments',
      priority: 'Medium',
      last_result: null,
      covers: ['CLN-2'],
      ready: 'A visit that is not paid',
      steps: [{ do: 'Press pay', see: 'The card form' }],
    },
  ]);
  assert.equal(call(ctx, 'list_tests', { project: 'CLN' }).length, 3);
  assert.throws(() => call(ctx, 'create_tests', { project: 'CLN', tests: [{ name: 'Far', covers: ['NOPE-1'] }] }), code('no_item'));
  assert.equal(Q.library(nour, p.id).tests.length, 3, 'all of them or none');
});
test('the library goes out as a sheet, and the same sheet comes back in elsewhere', () => {
  make('Pay "now"', {
    folder: 'Money/Cards',
    ready: 'A card\nand a visit',
    priority: 1,
    steps: [
      { do: 'Open', see: '=1+1' },
      { do: 'Press', see: '' },
    ],
    items: [pay],
  });
  make('No steps yet', { folder: '', steps: [] });
  Q.save(as(nour), p.id, { archived: true }, make('Old'));
  const sheet = Q.asCsv(as(karim), p.id),
    far = project(owner, { key: 'OTH', name: 'Other' });
  assert.ok(sheet.includes('CLN-2') && !sheet.includes('Old') && sheet.includes("'=1+1"), 'a cell never becomes a formula');
  assert.deepEqual(Q.bring(as(owner), far.id, { tests: testsOf(parseCsv(sheet)) }), { n: 2, left: 0 });
  const [b, a] = [1, 2].map((n) => Q.one(owner, far.id, n)); // what is in no folder stands first
  assert.deepEqual(
    [a.name, a.folder, a.ready, a.priority, a.steps.length, a.steps[0].do],
    ['Pay "now"', 'Money/Cards', 'A card\nand a visit', 1, 2, 'Open'],
  );
  assert.deepEqual([b.name, b.folder, b.steps], ['No steps yet', '', []]);
});
