import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { get, run, update, val } from '../server/db.js';
import * as Plans from '../server/plans.js';
import * as P from '../server/projects.js';
import * as R from '../server/reports.js';
import { addDays, isWorkday, startOf, today } from '../server/util.js';
import { saveTeam } from '../server/workspace.js';
import { capacity, blocks, clashes, schedule } from '../shared/plan.js';
import { add, as, code, fresh, items, one, person, project, shift } from './helpers.js';

let owner, nour, karim, p;
const D = (n) => addDays(today(), n),
  at = (n, h = 10) => new Date(Date.parse(startOf(D(n))) + h * 36e5).toISOString();
beforeEach(() => {
  ({ owner, nour, karim } = fresh());
  p = project(owner);
});
/** A sprint that began 5 days ago: two items planned, one added later, one taken out, one finished. */
function sprint() {
  const s = P.saveSprint(as(nour), p.id, { name: 'Sprint 1', start: D(-5), end: D(6) });
  const a = add(nour, p, 'A', { points: 5, sprintId: s, at: at(-9) }),
    b = add(nour, p, 'B', { points: 3, sprintId: s, at: at(-9) }),
    c = add(nour, p, 'C', { points: 2, at: at(-8) }),
    d = add(nour, p, 'D', { points: 8, sprintId: s, at: at(-9) });
  for (const i of [a, b, d]) run("UPDATE history SET at=? WHERE item_id=? AND field='sprint'", at(-9), i);
  P.startSprint(as(nour, { at: at(-5) }), p.id, s, { start: D(-5), end: D(6) });
  items.move(as(nour, { at: at(-4) }), a, { to: p.s['In progress'] });
  items.move(as(nour, { at: at(-3) }), a, { to: p.s.Done });
  items.change(as(nour), c, { sprintId: s });
  shift(c, 'sprint', at(-2));
  items.change(as(nour), d, { sprintId: null });
  shift(d, 'sprint', at(-1));
  return { s, a, b, c, d };
}
test('a sprint report knows what was planned, added, removed and finished', () => {
  const { s, a, b, c, d } = sprint(),
    r = R.sprintReport(nour, s);
  assert.equal(r.committed, 16);
  assert.equal(r.completed, 5);
  assert.deepEqual(
    r.lists.finished.map((i) => i.id),
    [a],
  );
  assert.deepEqual(r.lists.open.map((i) => i.id).sort(), [b, c].sort());
  assert.deepEqual(
    r.lists.added.map((i) => i.id),
    [c],
  );
  assert.deepEqual(
    r.lists.removed.map((i) => i.id),
    [d],
  );
  const day = (n) => r.days.find((x) => x.day === D(n));
  assert.equal(day(-5).left, 16);
  assert.equal(day(-3).left, 11);
  assert.equal(day(-2).left, 13);
  assert.equal(day(-1).left, 5);
  assert.equal(day(1).left, undefined);
  assert.deepEqual(
    r.events.map((e) => [e.what, e.delta]),
    [
      ['done', -5],
      ['added', 2],
      ['removed', -8],
    ],
  );
});
test('finishing a sprint moves what is left and keeps a true record for velocity', () => {
  const { s, a, b, c } = sprint();
  assert.throws(() => P.startSprint(as(nour), p.id, P.saveSprint(as(nour), p.id, {}), {}), code('sprint_running'));
  const r = P.completeSprint(as(nour), p.id, s, { to: 'new' });
  assert.equal(r.moved, 2);
  assert.equal(one(b).sprint_id, r.to);
  assert.equal(one(a).sprint_id, s);
  const v = R.velocity(nour, p.id);
  assert.deepEqual(
    v.sprints.map((x) => [x.committed, x.completed]),
    [[16, 5]],
  );
  assert.equal(v.average, 5);
  assert.deepEqual(
    R.sprintReport(nour, s)
      .lists.open.map((i) => i.id)
      .sort(),
    [b, c].sort(),
  );
  assert.deepEqual(items.search(nour, 'sprint = "Sprint 1"').total, 3);
  assert.throws(() => items.change(as(nour), b, { sprintId: s }), code('sprint_closed'));
});
test('the sprint room says whether the sprint will make it and what needs a person', () => {
  const { b, c } = sprint();
  items.link(as(nour), c, { kind: 'blocks', to: b });
  const r = R.room(nour, p.id);
  assert.equal(r.sprint.done, 5);
  assert.equal(r.sprint.total, 10);
  assert.ok(['ok', 'watch', 'late'].includes(r.sprint.risk));
  assert.deepEqual(
    r.needs.map((n) => [n.id, n.why]),
    [
      [b, 'blocked'],
      [c, 'nobody'],
    ],
  );
});
test('the stand-up tells what each person got done since the last working day began', () => {
  let y = -1;
  while (!isWorkday(D(y))) y--;
  const mk = (n, who) => add(nour, p, n, { assigneeId: who?.id ?? null, at: at(-20) }),
    a = mk('Finished', nour),
    b = mk('Moved by someone else', karim),
    c = mk('Long ago', karim),
    d = mk('There and back', nour),
    e = mk('Nobody owns it');
  const go = (i, to, day, h = 10, who = nour) => items.move(as(who, { at: at(day, h) }), i, { to: p.s[to] });
  go(a, 'In progress', y - 6);
  go(a, 'In review', y, 9);
  go(a, 'Done', y, 12);
  go(b, 'In progress', y, 9, nour);
  go(c, 'In progress', y - 8);
  go(d, 'In progress', y, 9);
  go(d, 'To do', y, 10);
  go(e, 'In progress', y, 9, karim);
  items.comment(as(karim), a, { body: '<p>Good</p>' });
  items.work(as(karim), b, { minutes: 120, day: D(y) });
  items.work(as(karim), b, { minutes: 300, day: D(y - 1) });
  const r = R.standup(nour, p.id);
  assert.equal(r.since, D(y));
  assert.deepEqual(
    r.people[nour.id].done.map((i) => i.id),
    [a],
  );
  assert.deepEqual(r.people[nour.id].moved, [], 'a card that went back where it was is no news');
  assert.deepEqual(
    r.people[karim.id].moved.map((i) => [i.id, i.from, i.to]),
    [b, e].map((i) => [i, p.s['To do'], p.s['In progress']]),
    'work belongs to who it is given to, or to who moved it when nobody owns it',
  );
  assert.equal(r.people[karim.id].comments, 1);
  assert.equal(r.people[karim.id].minutes, 120);
  assert.throws(() => R.standup(person('Guest', 'guest'), p.id));
});
test('flow, cycle time and created against resolved', () => {
  const { a } = sprint();
  const f = R.flow(nour, p.id, { from: D(-9) });
  const row = (n) => Object.fromEntries(f.statuses.map((s, k) => [s.name, f.days.find((d) => d.day === D(n)).n[k]]));
  assert.equal(row(-9)['To do'], 3);
  assert.equal(row(-4)['In progress'], 1);
  assert.equal(row(-3).Done, 1);
  assert.equal(row(-3)['To do'], 3);
  const c = R.cycle(nour, p.id, {});
  assert.equal(c.dots.length, 1);
  assert.equal(c.dots[0].id, a);
  assert.ok(Math.abs(c.dots[0].cycle - 1) < 0.1);
  assert.ok(Math.abs(c.dots[0].lead - 6) < 0.1);
  const cr = R.createdResolved(nour, { projectId: p.id });
  assert.equal(
    cr.rows.reduce((n, x) => n + x.created, 0),
    4,
  );
  assert.equal(
    cr.rows.reduce((n, x) => n + x.resolved, 0),
    1,
  );
});
test('a release shows progress and a forecast, moves what is not ready and records the day', () => {
  const v = P.saveRelease(as(nour), p.id, { name: '2.4', date: D(20) }),
    w = P.saveRelease(as(nour), p.id, { name: '2.5' });
  const a = add(nour, p, 'A', { points: 4, releases: [v], at: at(-20) }),
    b = add(nour, p, 'B', { points: 4, releases: [v], at: at(-20) });
  items.move(as(nour, { at: at(-2) }), a, { to: p.s.Done });
  const r = R.progress(nour, { releaseId: v });
  assert.equal(r.total, 8);
  assert.equal(r.done, 4);
  assert.ok(r.forecast.likely > today());
  assert.ok(r.forecast.early <= r.forecast.late);
  assert.deepEqual(P.release(as(nour), p.id, v, { to: w }), { moved: 1, left: 0 });
  assert.deepEqual(items.byIds(nour, [b])[0].releases, [w]);
  assert.equal(get('SELECT status FROM versions WHERE id=?', v).status, 'released');
  assert.throws(() => P.release(as(nour), p.id, v, {}), code('already_released'));
  assert.throws(() => P.saveRelease(as(nour), p.id, { name: '2.5' }), code('name_taken'));
});
test('counting by a field and by two', () => {
  add(nour, p, 'A', { assigneeId: nour.id, labels: ['x', 'y'], points: 2 });
  add(nour, p, 'B', { assigneeId: nour.id, labels: ['x'] });
  add(nour, p, 'C', {});
  const b = R.breakdown(nour, { field: 'assignee', projectId: p.id });
  assert.deepEqual(
    b.rows.map((r) => [r.name, r.n]),
    [
      ['Nour Hassan', 2],
      [null, 1],
    ],
  );
  assert.equal(R.breakdown(nour, { field: 'label', jql: 'assignee = nour' }).rows.find((r) => r.name === 'x').n, 2);
  const t = R.table2(nour, { rows: 'assignee', cols: 'label' });
  assert.deepEqual(t.rows[0].n, [2, 1, 0]);
  assert.throws(() => R.breakdown(nour, { field: 'nope' }), code('bad_field'));
});
test('duplicate titles are found before they are made', () => {
  add(nour, p, 'Double booking when two receptionists save at once', { points: 3 });
  assert.equal(R.alike(nour, p.id, 'double booking when receptionists save').length, 1);
  assert.equal(R.alike(nour, p.id, 'Print the invoice').length, 0);
  assert.equal(R.guessPoints(nour, p.id, 'Double booking when two receptionists save again').points, 3);
});
test('a schedule respects dependencies, days off and what a team can take', () => {
  const t = [{ id: 1, capacity: 20, size: 2 }],
    l = [
      { id: 1, points: 5, teamId: 1, blocks: [2], order: 1, level: 0 },
      { id: 2, points: 5, teamId: 1, blocks: [], order: 0, level: 0 },
      { id: 3, points: 4, teamId: 1, blocks: [], order: 2, level: 0, parentId: 9 },
      { id: 4, points: 4, teamId: 1, blocks: [], order: 3, level: 0, parentId: 9 },
      { id: 9, level: 1, order: 0, blocks: [] },
    ];
  const r = schedule(l, t, { from: '2027-01-03' });
  assert.ok(r[2].start > r[1].due);
  assert.equal(r[9].start, r[3].start);
  assert.equal(r[9].due, r[4].due);
  for (const x of Object.values(r)) assert.ok(![5, 6].includes(new Date(x.start).getUTCDay()));
  const done = l.map((i) => ({ ...i, ...r[i.id] }));
  assert.deepEqual(clashes(done), []);
  assert.ok(capacity(done, t, blocks('2027-01-03', 2))[0].load.every((x) => x <= 20.001));
  assert.deepEqual(
    clashes([
      { id: 1, blocks: [2], start: '2027-01-03', due: '2027-01-08' },
      { id: 2, start: '2027-01-05', due: '2027-01-09' },
    ]),
    [{ from: 1, to: 2 }],
  );
});
test('plan changes stay in their scenario until they are saved to the items', () => {
  const team = saveTeam(as(owner), { name: 'Mobile', members: [karim.id], capacity: 20 }),
    a = add(nour, p, 'A'),
    b = add(nour, p, 'B');
  const id = Plans.savePlan(as(nour), { name: 'Q1', config: { projects: [p.id], teams: [team] } });
  const pl = Plans.openPlan(nour, id);
  assert.equal(pl.items.length, 2);
  const s = pl.scenarios[0].id;
  Plans.stage(as(nour), id, s, { [a]: { start: '2027-01-03', due: '2027-01-09', teamId: team }, [b]: { due: '2027-01-20' } });
  assert.equal(one(a).due_date, null);
  const s2 = Plans.saveScenario(as(nour), id, { name: 'Later', from: s });
  Plans.stage(as(nour), id, s2, { [a]: { due: '2027-02-09' }, [b]: null });
  const r = Plans.commit(as(nour), id, s, [a]);
  assert.deepEqual(r.ok, [a]);
  assert.equal(one(a).due_date, '2027-01-09');
  assert.equal(one(b).due_date, null);
  assert.deepEqual(
    Plans.openPlan(nour, id).scenarios.map((x) => Object.keys(x.changes)),
    [[String(b)], [String(a)]],
  );
  assert.throws(() => Plans.stage(as(karim), id, s, {}), code('no_permission'));
  assert.equal(val("SELECT via FROM history WHERE item_id=? AND field='due'", a), 'plan');
  update('plans', id, { access: 'private' });
  assert.throws(() => Plans.openPlan(karim, id), code('no_plan'));
});
