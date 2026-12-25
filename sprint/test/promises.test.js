// The promised dates of a plan: kept as they are on one day, then compared with how things stand.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { get, run, update, val } from '../server/db.js';
import * as Plans from '../server/plans.js';
import * as Promises from '../server/promises.js';
import * as P from '../server/projects.js';
import { addDays, startOf, today } from '../server/util.js';
import { barsOf, standing } from '../shared/plan.js';
import { add, as, code, fresh, items, person, project } from './helpers.js';

let owner, nour, karim, p, plan;
const D = (n) => addDays(today(), n),
  at = (n) => new Date(Date.parse(startOf(D(n))) + 10 * 36e5).toISOString(),
  move = (user, id, patch) => items.change(as(user), id, patch),
  finish = (id, day) => {
    items.move(as(owner), id, { to: p.s.Done });
    update('items', id, { resolved_at: at(day) });
  };
beforeEach(() => {
  ({ owner, nour, karim } = fresh());
  p = project(owner);
  plan = Plans.savePlan(as(nour), { name: 'Next quarter', config: { projects: [p.id] } });
});

test('a promise keeps the end of every item: its own date, its sprint, or what is under it', () => {
  const sp = P.saveSprint(as(owner), p.id, { name: 'Sprint 1', start: D(1), end: D(14) });
  const epic = add(owner, p, 'Online booking', { typeId: p.t.Epic }),
    a = add(owner, p, 'Own dates', { parentId: epic, start: D(2), due: D(9) }),
    b = add(owner, p, 'Dates of the sprint', { parentId: epic, sprintId: sp }),
    c = add(owner, p, 'No dates'),
    d = add(owner, p, 'Only a start', { start: D(3) }),
    e = add(owner, p, 'Finished already', { start: D(-9), due: D(-2) });
  finish(e, -3);
  const id = Promises.keep(as(nour), plan, { name: ' First promise ' }),
    r = Promises.read(nour, plan, id);
  assert.equal(r.name, 'First promise');
  assert.equal(r.byId, nour.id);
  assert.deepEqual(r.dates, { [a]: [D(2), D(9)], [b]: [D(1), D(14)], [epic]: [D(1), D(14), 1] });
  assert.deepEqual(
    [c, d, e].filter((x) => r.dates[x]),
    [],
  );
  assert.deepEqual({ ...Plans.openPlan(nour, plan).promises[0] }, { id, name: 'First promise', byId: nour.id, at: r.at });
});

test('what was promised is compared with where it stands today', () => {
  const was = { 1: ['2027-01-03', '2027-01-10'], 2: ['2027-01-03', '2027-01-20'], 3: ['2027-01-03', '2027-01-10'] };
  for (const n of [4, 5, 6, 9]) was[n] = ['2027-01-03', '2027-01-10'];
  const now_ = new Map([
    [1, { due: '2027-01-15' }],
    [2, { due: '2027-01-20' }],
    [3, { due: '2027-01-30', done: '2027-01-08' }],
    [4, { due: null }],
    [6, { due: '2027-01-10' }],
    [7, { due: '2027-02-01' }],
    [8, { due: '2027-01-02', done: '2027-01-01' }],
    [9, { due: '2027-01-10', done: '2027-01-11', dropped: true }],
    [10, { due: null }],
  ]);
  const r = standing(was, now_, { today: '2027-01-12', since: '2027-01-02' });
  assert.deepEqual(Object.fromEntries(r), {
    1: { state: 'later', by: 5, was: '2027-01-10', end: '2027-01-15' },
    2: { state: 'same', by: 0, was: '2027-01-20', end: '2027-01-20' },
    3: { state: 'early', by: -2, was: '2027-01-10', end: '2027-01-08' },
    4: { state: 'none', was: '2027-01-10' },
    5: { state: 'out', was: '2027-01-10' },
    6: { state: 'later', by: 2, was: '2027-01-10', end: '2027-01-12', open: true },
    7: { state: 'new', end: '2027-02-01' },
    9: { state: 'out', was: '2027-01-10' },
  });
});

test('what an epic was promised comes from what was under it that day, also after its items moved away', () => {
  const look = { big: (i) => i.big, sprint: () => null };
  const list = [
    { id: 1, big: true },
    { id: 2, parentId: 1, start: '2027-01-03', due: '2027-01-08' },
    { id: 3, parentId: 1, start: '2027-01-01', due: '2027-01-20' },
    { id: 4, parentId: 3, due: '2027-01-25' },
    { id: 5, big: true, parentId: 5 },
  ];
  const b = barsOf(list, look);
  assert.deepEqual(b.get(1), { start: '2027-01-01', due: '2027-01-20', soft: 'kids' });
  assert.deepEqual(b.get(2), { start: '2027-01-03', due: '2027-01-08' });
  assert.equal(b.get(4).soft, 'start');
  assert.equal(b.get(5), null);
});

test('it knows who moved a date last, and how often it moved since', () => {
  const a = add(owner, p, 'Payments', { start: D(1), due: D(9) }),
    b = add(owner, p, 'Never moved', { start: D(1), due: D(9) });
  move(karim, a, { due: D(10) });
  run('UPDATE history SET at=?', at(-3));
  const id = Promises.keep(as(nour), plan, { name: 'One' });
  update('promises', id, { created_at: at(-2) });
  move(owner, a, { due: D(12) });
  move(karim, a, { due: D(20) });
  move(karim, b, { points: 3 });
  const r = Promises.read(owner, plan, id);
  assert.deepEqual(Object.keys(r.moves), [String(a)]);
  assert.equal(r.moves[a].n, 2);
  assert.equal(r.moves[a].byId, karim.id);
});

test('promised work that left the plan is told apart from work finished long ago', () => {
  const [a, b, c, d] = ['Stays', 'Finished long ago', 'Put away', 'Another project'].map((x) =>
    add(owner, p, x, { start: D(-60), due: D(-50) }),
  );
  const id = Promises.keep(as(nour), plan, { name: 'One' });
  finish(b, -45);
  items.archive(as(owner), c, true);
  const q = project(owner, { name: 'Gym app', key: 'GYM' });
  update('items', d, { project_id: q.id });
  const r = Promises.read(nour, plan, id);
  assert.deepEqual(
    r.rest.map((i) => [i.id, i.out]).sort((x, y) => x[0] - y[0]),
    [
      [b, false],
      [c, true],
      [d, true],
    ],
  );
  assert.ok(!r.rest.some((i) => i.id === a));
});

test('release dates are promised too', () => {
  const r1 = P.saveRelease(as(owner), p.id, { name: '1.4', date: D(20) }),
    r2 = P.saveRelease(as(owner), p.id, { name: 'No date' }),
    r3 = P.saveRelease(as(owner), p.id, { name: 'Out already', date: D(-20) });
  P.release(as(owner), p.id, r3, {});
  const id = Promises.keep(as(nour), plan, { name: 'One' });
  assert.deepEqual(Promises.read(nour, plan, id).releases, { [r1]: D(20) });
  assert.ok(r2);
});

test('nobody gets the dates of an item or a project they may not see', () => {
  const hidden = project(owner, { name: 'Quiet', key: 'QUI', access: 'private' }),
    level = P.saveLevel(as(owner), p.id, { name: 'Only the owner', members: { users: [owner.id] } });
  Plans.savePlan(as(owner), { config: { projects: [p.id, hidden.id] } }, plan);
  const open = add(owner, p, 'Everybody', { due: D(9) }),
    shut = add(owner, p, 'Only the owner', { due: D(9), securityId: level }),
    far = add(owner, hidden, 'Another project', { due: D(9) }),
    rel = P.saveRelease(as(owner), hidden.id, { name: '9.9', date: D(20) });
  const id = Promises.keep(as(owner), plan, { name: 'All of it' });
  assert.deepEqual(Object.keys(Promises.read(owner, plan, id).dates).map(Number), [open, shut, far]);
  assert.ok(Promises.read(owner, plan, id).releases[rel]);
  move(owner, shut, { due: D(30) });
  const r = Promises.read(karim, plan, id);
  assert.deepEqual(Object.keys(r.dates).map(Number), [open]);
  assert.deepEqual([r.releases, r.moves, r.rest], [{}, {}, []]);
  assert.throws(() => Promises.read(person('Client', 'guest'), plan, id), code('no_plan'));
  update('plans', plan, { access: 'private' });
  assert.throws(() => Promises.read(karim, plan, id), code('no_plan'));
});

test('only who may change the plan keeps, renames or drops a promise', () => {
  add(owner, p, 'Payments', { due: D(9) });
  assert.throws(() => Promises.keep(as(karim), plan, { name: 'x' }), code('no_permission'));
  const id = Promises.keep(as(nour), plan, { name: 'One' });
  assert.throws(() => Promises.keep(as(nour), plan, { name: '  ' }), code('name_needed'));
  assert.throws(() => Promises.rename(as(karim), plan, id, { name: 'x' }), code('no_permission'));
  assert.throws(() => Promises.drop(as(karim), plan, id), code('no_permission'));
  Promises.rename(as(nour), plan, id, { name: 'To the client' });
  assert.equal(get('SELECT name FROM promises WHERE id=?', id).name, 'To the client');
  const other = Plans.savePlan(as(nour), { name: 'Other', config: { projects: [p.id] } });
  assert.throws(() => Promises.read(nour, other, id), code('not_found'));
  for (let n = 1; n < 12; n++) Promises.keep(as(nour), plan, { name: `P${n}` });
  assert.throws(() => Promises.keep(as(nour), plan, { name: 'One too many' }), code('too_many_promises'));
  Promises.drop(as(nour), plan, id);
  assert.equal(val('SELECT count(*) FROM promises WHERE plan_id=?', plan), 11);
  Plans.dropPlan(as(nour), plan);
  assert.equal(val('SELECT count(*) FROM promises WHERE plan_id=?', plan), 0);
});

test('a plan where nothing has a date has nothing to promise', () => {
  add(owner, p, 'No dates');
  assert.throws(() => Promises.keep(as(nour), plan, { name: 'One' }), code('nothing_to_promise'));
});
