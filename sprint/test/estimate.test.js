// Estimating together: who sees what, who leads, and where the number goes.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { get, run, val } from '../server/db.js';
import * as E from '../server/estimate.js';
import * as P from '../server/projects.js';
import { add, as, code, fresh, items, one, person, project } from './helpers.js';

const { again, go, here, save, show, vote, watch } = E.steps;
let owner, nour, karim, p, a, b, c;
beforeEach(() => {
  ({ owner, nour, karim } = fresh());
  p = project(owner);
  a = add(nour, p, 'Doctor picks a free slot');
  b = add(nour, p, 'Patient pays online', { points: 3 });
  c = add(nour, p, 'Send a reminder');
});
afterEach(() => E.end(as(owner), p.id)); // who sits where is only in memory, and outlives the test's data
const seat = (x, id) => x.people.find((y) => y.id === id);

test('nobody sees a card before all of them are shown', () => {
  E.start(as(nour), p.id, { items: [a, b] });
  here(as(karim), p.id, {});
  vote(as(karim), p.id, { item: a, card: 8 });
  const mine = vote(as(nour), p.id, { item: a, card: 5 });
  assert.equal(mine.mine, 5);
  assert.deepEqual([seat(mine, karim.id).chose, seat(mine, karim.id).card, mine.sum], [true, undefined, null]);
  assert.ok(!JSON.stringify(E.open(owner, p.id)).includes('"card":8'));
  const shown = show(as(nour), p.id, { item: a });
  assert.deepEqual([seat(shown, karim.id).card, seat(shown, nour.id).card], [8, 5]);
  assert.deepEqual(shown.sum, { low: 5, high: 8, average: 6.5, same: false, value: 8 });
  assert.equal(
    vote(as(karim), p.id, { item: a, card: 5 }).people.find((x) => x.id === karim.id).card,
    8,
    'a card does not change once it is shown',
  );
});
test('the number they agreed on goes to the item, with who and how in its history, and the next one comes up', () => {
  E.start(as(nour), p.id, { items: [a, b] });
  vote(as(nour), p.id, { item: a, card: 5 });
  show(as(nour), p.id, { item: a });
  const next = save(as(nour), p.id, { item: a, value: 5 });
  assert.equal(one(a).points, 5);
  assert.deepEqual(
    { ...get("SELECT user_id, to_val, via FROM history WHERE item_id=? AND field='points'", a) },
    { user_id: nour.id, to_val: '5', via: 'estimate' },
  );
  assert.deepEqual([next.at, next.shown, next.mine, next.items[0].agreed], [b, false, undefined, 5]);
  assert.equal(save(as(nour), p.id, { item: a, value: 13 }).at, b);
  assert.equal(one(a).points, 5, 'a second press that comes too late changes nothing');
  assert.equal(E.start(as(karim), p.id, { items: [a, c] }).items.length, 3, 'more items join the same table');
  assert.equal(go(as(nour), p.id, { item: c }).at, c);
  assert.equal(save(as(nour), p.id, { item: c, value: 1 }).at, b, 'an item that was passed over comes back');
  const done = save(as(nour), p.id, { item: b, value: 0.5 });
  assert.equal(done.on, false, 'after the last one it is over');
  assert.deepEqual(
    E.open(karim, p.id).last.items.map((i) => [i.id, i.agreed]),
    [
      [a, 5],
      [b, 0.5],
      [c, 1],
    ],
  );
});
test('whoever began it leads, until a project admin takes over or the leader has left', () => {
  const { lead } = E.steps;
  E.start(as(nour), p.id, { items: [a, b] });
  vote(as(karim), p.id, { item: a, card: 3 });
  assert.deepEqual([E.open(karim, p.id).lead, E.open(karim, p.id).mayLead, E.open(owner, p.id).mayLead], [false, false, true]);
  for (const f of [show, go, lead]) assert.throws(() => f(as(karim), p.id, { item: f === go ? b : a }), code('not_leading'));
  assert.throws(() => save(as(karim), p.id, { item: a, value: 3 }), code('not_leading'));
  assert.throws(() => E.end(as(karim), p.id), code('not_leading'));
  assert.throws(() => show(as(owner), p.id, { item: a }), code('not_leading'), 'one leader at a time');
  assert.equal(lead(as(owner), p.id, {}).lead, true);
  assert.equal(show(as(owner), p.id, { item: a }).shown, true);
  assert.equal(E.open(nour, p.id).lead, false);
  assert.equal(lead(as(karim), p.id, {}).leadId, karim.id, 'the owner is not at the table');
  assert.equal(go(as(karim), p.id, { item: b }).at, b);
  assert.equal(E.end(as(karim), p.id).on, false);
  assert.equal(E.open(nour, p.id).on, false);
});
test('choosing again clears the table, and people may only watch', () => {
  E.start(as(nour), p.id, { items: [a] });
  assert.throws(() => show(as(nour), p.id, { item: a }), code('no_cards'));
  assert.throws(() => vote(as(nour), p.id, { item: a, card: 4 }), code('bad_card'));
  vote(as(karim), p.id, { item: a, card: '?' });
  vote(as(nour), p.id, { item: a, card: 5 });
  assert.equal(vote(as(nour), p.id, { item: a, card: null }).mine, undefined, 'a card can be taken back');
  const x = watch(as(karim), p.id, { on: true });
  assert.deepEqual([x.watching, seat(x, karim.id).chooses, seat(x, karim.id).chose], [true, false, false]);
  assert.equal(vote(as(karim), p.id, { item: a, card: 'break' }).watching, false, 'whoever picks a card takes part again');
  assert.deepEqual(show(as(nour), p.id, { item: a }).sum, { low: null, high: null, average: null, same: false, value: null });
  const y = again(as(nour), p.id, { item: a });
  assert.deepEqual([y.shown, y.people.some((s) => s.chose)], [false, false]);
});
test('someone who may only look watches, and an item they may not see stays hidden', () => {
  const guest = person('Rana', 'guest');
  run("INSERT INTO project_members (project_id, user_id, role) VALUES (?,?,'viewer')", p.id, guest.id);
  items.change(as(owner), b, { securityId: P.saveLevel(as(owner), p.id, { name: 'Team', members: { roles: ['admin', 'member'] } }) });
  E.start(as(owner), p.id, { items: [b, a] });
  const x = here(as(guest), p.id, {});
  assert.deepEqual([x.can, x.lead, seat(x, guest.id).chooses], [false, false, false]);
  assert.deepEqual([x.items.map((i) => i.id), x.hidden, x.at], [[a], 1, null]);
  assert.throws(() => vote(as(guest), p.id, { item: b, card: 1 }), code('no_permission'));
  assert.throws(() => E.open(person('Nobody', 'guest'), p.id), code('no_project'));
});
test('only open items are estimated, and a project that counts time agrees on time', () => {
  const epic = add(nour, p, 'Payments', { typeId: p.t.Epic }),
    other = project(owner, { key: 'OTH', name: 'Other' }),
    far = add(nour, other, 'Elsewhere');
  items.move(as(nour), b, { to: p.s.Done });
  assert.throws(() => E.start(as(nour), p.id, { items: [epic, b, far, 'x', null] }), code('nothing_to_estimate'));
  run("UPDATE projects SET estimate='time' WHERE id=?", p.id);
  const x = E.start(as(nour), p.id, { items: [epic, b, c, c, far] });
  assert.deepEqual([x.items.map((i) => i.id), x.unit], [[c], 'time']);
  vote(as(nour), p.id, { item: c, card: 240 });
  vote(as(karim), p.id, { item: c, card: 480 });
  assert.equal(show(as(nour), p.id, { item: c }).sum.value, 480);
  assert.throws(() => save(as(nour), p.id, { item: c, value: 'soon' }), code('bad_duration'));
  save(as(nour), p.id, { item: c, value: '1d 2h' });
  assert.equal(one(c).estimate, 600);
});
test('the cards point to one number', () => {
  const s = (...v) => E.summary(Object.fromEntries(v.map((x, n) => [n, x])), E.CARDS.points);
  assert.equal(s(3, 3, 3, 8).value, 3, 'most of them');
  assert.equal(s(2, 3, 5, 8).value, 5, 'nearest to the average');
  assert.equal(s(3, 5).value, 5, 'the bigger one of two');
  assert.equal(s(1, '?', 'break').value, 1);
  assert.deepEqual([s(5, 5, 5).same, s(5, 5, '?').same, s(5).same], [true, false, false]);
});
test('a session everybody left ends by itself, and a running one is known on the project', () => {
  E.start(as(nour), p.id, { items: [a, b] });
  assert.deepEqual([P.meta(karim, p.id).estimating.leadId, P.meta(karim, p.id).estimating.n], [nour.id, 2]);
  run("UPDATE estimations SET updated_at='2026-01-01T00:00:00.000Z'");
  E.tidy();
  assert.equal(E.open(nour, p.id).on, true, 'someone is still there');
  here(as(nour), p.id, { on: false });
  E.tidy();
  assert.equal(E.open(nour, p.id).on, false);
  assert.equal(P.meta(karim, p.id).estimating, null);
  assert.equal(val('SELECT count(*) FROM estimations'), 1);
});
test('it is compared with items of the same epic or with the same words, in different sizes', () => {
  const epic = add(nour, p, 'Booking', { typeId: p.t.Epic });
  items.change(as(nour), a, { parentId: epic });
  const near = [
    ['Doctor picks a free slot for a child', 3],
    ['Block the leave days', 8, epic],
    ['Cancel from the link', 8, epic],
    ['Nothing in common', 1],
    ['Change the time of a visit', 1, epic],
  ].map(([name, points, parentId]) => add(nour, p, name, { points, parentId }));
  add(nour, p, 'Doctor picks a free slot without a size');
  const { near: shown } = E.start(as(nour), p.id, { items: [a] });
  assert.deepEqual(
    shown.map((i) => i.points),
    [1, 3, 8],
  );
  assert.ok(!shown.some((i) => i.id === near[3]));
});
test('someone with two pages open leaves when the last one closes', () => {
  const x = (page, on) => here(as(karim), p.id, { page, on }).people.some((y) => y.id === karim.id);
  E.start(as(nour), p.id, { items: [a] });
  assert.deepEqual([x('one'), x('two'), x('one', false), x('two', false)], [true, true, true, false]);
});
