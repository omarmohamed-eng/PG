// The example company: each page has something true to show, and nothing in it is dated later than now.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { all, get, open } from '../server/db.js';
import * as items from '../server/items.js';
import * as Q from '../server/quality.js';

let laila, p, lib;
before(async () => {
  open(':memory:');
  (await import('../server/seed.js')).seed();
  laila = get("SELECT * FROM users WHERE name LIKE 'Laila%'");
  p = get("SELECT * FROM projects WHERE key='CLN'");
  lib = Q.library(laila, p.id);
});
const byName = (l) => Object.fromEntries(l.map((x) => [x.name, x]));

test('the clinics app has a library in folders, and most tests cover an item', () => {
  assert.ok(lib.tests.length >= 14, `${lib.tests.length} tests`);
  assert.ok(new Set(lib.tests.map((x) => x.folder.split('/')[0])).size >= 4);
  assert.ok(lib.tests.filter((x) => x.items.length).length >= 12);
  assert.ok(lib.tests.every((x) => x.steps >= 2));
  for (const s of ['pass', 'fail', 'blocked', null])
    assert.ok(
      lib.tests.some((x) => x.last === s),
      `one that is ${s}`,
    );
});
test('one round is over and one runs, with a bug it found and some tests left for the person who looks', () => {
  const [runs, over] = lib.rounds;
  assert.deepEqual([lib.rounds.length, runs.closedAt, !!over.closedAt], [2, null, true]);
  assert.equal(over.pass, over.n, 'the last release went out with every test passed');
  const r = Q.round(laila, p.id, runs.id);
  assert.ok(r.mine >= 2 && r.pass >= 4 && r.fail >= 1 && r.blocked >= 1);
  const bugs = r.tests.flatMap((x) => x.bugs);
  assert.ok(bugs.length >= 1);
  const full = items.full(laila, bugs.find((b) => b.key === 'CLN-238').id);
  assert.equal(full.testList[0].foundIn, runs.id);
  assert.ok(full.createdAt > runs.createdAt, 'found after the round began');
  assert.equal(get("SELECT count(*) n FROM notifications WHERE user_id=? AND kind='round'", laila.id).n, 1);
});
test('cards on the board tell of their tests', () => {
  const l = byName(items.search(laila, 'project = CLN AND sprint in openSprints()').items.map((i) => ({ ...i, name: i.key })));
  assert.deepEqual([l['CLN-229'].tests.pass, l['CLN-231'].tests.fail, l['CLN-228'].tests], [2, 1, null]);
});
test('nothing is later than now', () => {
  const now = new Date().toISOString();
  for (const [table, col] of [
    ['items', 'created_at'],
    ['tests', 'created_at'],
    ['rounds', 'created_at'],
    ['rounds', 'closed_at'],
    ['round_tests', 'at'],
    ['history', 'at'],
    ['notifications', 'at'],
  ])
    assert.equal(all(`SELECT 1 FROM ${table} WHERE ${col}>?`, now).length, 0, `${table}.${col}`);
});
