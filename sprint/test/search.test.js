import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { insert, run } from '../server/db.js';
import { compile } from '../server/jql.js';
import * as P from '../server/projects.js';
import { saveTeam } from '../server/workspace.js';
import { add, as, fresh, items, project } from './helpers.js';

let owner, nour, karim, p, ids;
const keys = (q, u = nour) => items.search(u, q).items.map((i) => i.key);
beforeEach(() => {
  ({ owner, nour, karim } = fresh());
  p = project(owner);
  const e = add(nour, p, 'Payments', { typeId: p.t.Epic });
  ids = [
    e,
    add(nour, p, 'Pay with mada', { parentId: e, priority: 1, assigneeId: nour.id, points: 8, labels: ['mada'], due: '2027-01-10' }),
    add(nour, p, 'حجز موعد أونلاين', { assigneeId: karim.id, points: 3 }),
    add(karim, p, 'Crash on save', { typeId: p.t.Bug, priority: 2 }),
  ];
  items.move(as(nour), ids[1], { to: p.s['In progress'] });
  items.move(as(karim), ids[3], { to: p.s.Done });
});
test('comparing fields, lists and empty values', () => {
  assert.deepEqual(keys('status = "In progress"'), ['CLN-2']);
  assert.deepEqual(keys('type in (Bug, Epic) order by key desc'), ['CLN-4', 'CLN-1']);
  assert.deepEqual(keys('assignee is empty and type = bug'), ['CLN-4']);
  assert.deepEqual(keys('assignee = currentUser()'), ['CLN-2']);
  assert.deepEqual(keys('assignee != nour and points > 2'), ['CLN-3']);
  assert.deepEqual(keys('labels = MADA'), ['CLN-2']);
  assert.deepEqual(keys('priority >= High order by priority desc'), ['CLN-2', 'CLN-4']);
  assert.deepEqual(keys('parent = CLN-1'), ['CLN-2']);
  assert.deepEqual(keys('statusCategory != Done and not type = Epic'), ['CLN-2', 'CLN-3']);
  assert.deepEqual(keys('due <= 2027-01-31'), ['CLN-2']);
  assert.deepEqual(keys('resolution = Unresolved and "story points" = 3'), ['CLN-3']);
  assert.deepEqual(keys('project = "Clinics app" and key > CLN-2'), ['CLN-3', 'CLN-4']);
});
test('text search ignores case and Arabic letter forms', () => {
  assert.deepEqual(keys('text ~ "PAY mada"'), ['CLN-2']);
  assert.deepEqual(keys('summary ~ "اونلاين"'), ['CLN-3']);
  assert.deepEqual(keys('text ~ "حجز"'), ['CLN-3']);
  items.comment(as(nour), ids[2], { body: '<p>السعر ٢٥٠</p>' });
  assert.deepEqual(keys('comment ~ "250"'), ['CLN-3']);
});
test('looking into the past', () => {
  assert.deepEqual(keys('status was "To do"'), ['CLN-1', 'CLN-2', 'CLN-3', 'CLN-4']);
  assert.deepEqual(keys('status was "In progress"'), ['CLN-2']);
  assert.deepEqual(keys('status changed to Done by karim'), ['CLN-4']);
  assert.deepEqual(keys('status changed to Done before -1d'), []);
  assert.deepEqual(keys('status changed after startOfDay()'), ['CLN-2', 'CLN-4']);
  assert.deepEqual(keys('created >= -1h and created <= now()').length, 4);
  assert.deepEqual(keys('updated < -7d'), []);
});
test('functions for people, sprints, links and children', () => {
  saveTeam(as(owner), { name: 'Mobile', members: [karim.id] });
  const s = P.saveSprint(as(nour), p.id, { name: 'Sprint 1' });
  items.change(as(nour), ids[1], { sprintId: s });
  P.startSprint(as(nour), p.id, s, {});
  items.link(as(nour), ids[1], { kind: 'blocks', to: ids[2] });
  assert.deepEqual(keys('assignee in membersOf("Mobile")'), ['CLN-3']);
  assert.deepEqual(keys('sprint in openSprints()'), ['CLN-2']);
  assert.deepEqual(keys('sprint = "sprint 1"'), ['CLN-2']);
  assert.deepEqual(keys('sprint is empty and type != Epic'), ['CLN-3', 'CLN-4']);
  assert.deepEqual(keys('key in linkedItems(CLN-2, "blocks")'), ['CLN-3']);
  assert.deepEqual(keys('blocked = yes'), ['CLN-3']);
  assert.deepEqual(keys('key in childrenOf(CLN-1)'), ['CLN-2']);
});
test('mistakes say where they are', () => {
  const err = (q) => {
    try {
      compile(q, nour);
    } catch (e) {
      return [e.code, e.extra.pos];
    }
  };
  assert.deepEqual(err('status = "Nope"'), ['bad_query', 9]);
  assert.deepEqual(err('status ='), ['bad_query', 8]);
  assert.deepEqual(err('colour = red'), ['bad_query', 0]);
  assert.deepEqual(err('a = "x'), ['bad_query', 4]);
  assert.deepEqual(err('(status = Done'), ['bad_query', 14]);
  assert.deepEqual(err('status = Done order priority'), ['bad_query', 20]);
});
test('values never reach the database as code', () => {
  assert.deepEqual(keys(`summary ~ "x') OR 1=1 --"`), []);
  assert.throws(() => compile(`status = "x' OR '1'='1"`, nour));
  assert.deepEqual(keys('text ~ "100%"'), []);
  assert.deepEqual(keys('labels = "a\\" OR 1=1"'), []);
});
test('archived items show only when asked for', () => {
  items.archive(as(owner), ids[2], true);
  assert.equal(items.search(nour, '').total, 3);
  assert.deepEqual(keys('archived = yes'), ['CLN-3']);
});
test('names shared by two projects match in both', () => {
  const q = project(owner, { name: 'Gym', key: 'GYM' });
  add(nour, q, 'Entry gate');
  assert.equal(items.search(nour, 'status = "To do" and type = Story').total, 2);
  insert('stars', { user_id: nour.id, kind: 'project', ref_id: q.id });
  run('DELETE FROM stars');
});
