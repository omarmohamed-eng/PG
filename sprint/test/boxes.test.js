// The boxes of a description: counted on the item, ticked one by one, asked for by a workflow, and found by the search.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { settle } from '../server/automation.js';
import * as Rules from '../server/automation.js';
import { all, get, run } from '../server/db.js';
import { wiki } from '../server/importer.js';
import { call } from '../server/mcp.js';
import * as P from '../server/projects.js';
import { boxes, plain, textHtml } from '../server/util.js';
import { add, as, code, fresh, items, one, person, project } from './helpers.js';

let owner, nour, karim, p;
/** A list as the editor writes it. A box that is already ticked starts with "x ". */
const list = (...l) =>
  `<ul data-type="taskList">${l
    .map((x) => {
      const on = x.startsWith('x ');
      return `<li data-checked="${on}" data-type="taskItem"><label><input type="checkbox"${on ? ' checked="checked"' : ''}><span></span></label><div><p>${on ? x.slice(2) : x}</p></div></li>`;
    })
    .join('')}</ul>`;
const light = (id) => items.byIds(owner, [id])[0].boxes;
const now = (id) => boxes(one(id).description).map((b) => (b.on ? 'x ' : '') + b.text);
const told = (id) =>
  all("SELECT field, from_text a, to_text b FROM history WHERE item_id=? AND field<>'created' ORDER BY id", id).map((h) => [
    h.field,
    h.a,
    h.b,
  ]);
const tick = (who, id, n, text, on = true) => items.change(as(who), id, { ticks: [{ n, text, on }] });
beforeEach(() => {
  ({ owner, nour, karim } = fresh());
  p = project(owner);
});

test('an item knows how many boxes its description has, and how many are ticked', () => {
  const a = add(nour, p, 'Pay online', {
      description: `<p>Before it goes out</p>${list('x Works with mada', 'Works in Arabic', 'Shown to reception')}`,
    }),
    b = add(nour, p, 'No boxes', { description: '<ul><li><p>Only a list</p></li></ul>' });
  assert.deepEqual(light(a), { n: 3, done: 1 });
  assert.equal(light(b), null);
  items.change(as(nour), a, { description: `${list('x Works with mada')}<p>Then</p>${list('x Shown to reception')}` });
  assert.deepEqual(light(a), { n: 2, done: 2 });
  items.change(as(nour), a, { description: '<p>Nothing to tick</p>' });
  assert.equal(light(a), null);
});
test('a tick changes that box and no other, and the history says which one', () => {
  const a = add(nour, p, 'Pay online', { description: `<p>Before it goes out</p>${list('Works with mada', 'Works in Arabic')}` });
  tick(nour, a, 1, 'Works in Arabic');
  assert.deepEqual(now(a), ['Works with mada', 'x Works in Arabic']);
  assert.match(one(a).description, /<p>Before it goes out<\/p>/);
  assert.equal(one(a).description.match(/checked="checked"/g).length, 1, 'what the page draws is ticked too');
  tick(nour, a, 1, 'Works in Arabic', false);
  assert.deepEqual(now(a), ['Works with mada', 'Works in Arabic']);
  assert.doesNotMatch(one(a).description, /checked="checked"/);
  tick(nour, a, 1, 'Works in Arabic', false);
  assert.deepEqual(told(a), [
    ['box', null, 'Works in Arabic'],
    ['box', 'Works in Arabic', null],
  ]);
});
test('two people who tick at the same time do not undo each other', () => {
  const a = add(nour, p, 'Pay online', { description: list('One', 'Two', 'Two', 'Three') });
  tick(nour, a, 0, 'One');
  tick(karim, a, 3, 'Three');
  tick(karim, a, 2, 'Two');
  assert.deepEqual(now(a), ['x One', 'Two', 'x Two', 'x Three']);
  // Someone put a box above and took one away while the page was open.
  items.change(as(nour), a, { description: list('Zero', 'x One', 'Four', 'Five') });
  tick(karim, a, 2, 'Five');
  assert.deepEqual(now(a), ['Zero', 'x One', 'Four', 'x Five']);
  assert.throws(() => tick(karim, a, 3, 'Three'), code('no_box'));
  assert.throws(
    () => tick(person('Rana Zaki', 'guest'), a, 0, 'Zero'),
    (e) => ['no_permission', 'no_item'].includes(e.code),
  );
});
test('ticks made in the editor are told as ticks, and new words as a change of the description', () => {
  const a = add(nour, p, 'Pay online', { description: `<p>Text</p>${list('One', 'x Two')}` });
  items.change(as(nour), a, { description: `<p>Text</p>${list('x One', 'Two')}` });
  assert.deepEqual(told(a), [
    ['box', null, 'One'],
    ['box', 'Two', null],
  ]);
  items.change(as(nour), a, { description: `<p>Other text</p>${list('x One', 'x Two')}` });
  assert.deepEqual(told(a).slice(2), [['description', null, null]]);
});
test('a workflow can ask for every box, and they can be ticked on the way', () => {
  const flow = p.workflows[0];
  P.saveFlow(as(owner), p.id, flow.id, {
    doc: {
      ...flow.doc,
      transitions: flow.doc.transitions.map((t) => (t.to === p.s.Done ? { ...t, rules: { ...t.rules, require: ['boxes'] } } : t)),
    },
  });
  const a = add(nour, p, 'Pay online', { description: list('x One', 'Two', 'Three') }),
    b = add(nour, p, 'No boxes');
  assert.throws(
    () => items.move(as(nour), a, { to: p.s.Done }),
    (e) => {
      assert.equal(e.code, 'transition_needs');
      assert.deepEqual(e.extra.need, ['boxes']);
      assert.deepEqual(e.extra.boxes, [
        { n: 1, text: 'Two' },
        { n: 2, text: 'Three' },
      ]);
      return true;
    },
  );
  const two = { n: 1, text: 'Two', on: true };
  assert.throws(() => items.move(as(nour), a, { to: p.s.Done, fields: { ticks: [two] } }), code('transition_needs'));
  assert.deepEqual(now(a), ['x One', 'Two', 'Three'], 'a refused move leaves the boxes as they were');
  items.move(as(nour), a, { to: p.s.Done, fields: { ticks: [two, { n: 2, text: 'Three', on: true }] } });
  items.move(as(nour), b, { to: p.s.Done });
  assert.deepEqual([one(a).status_id, one(b).status_id, light(a).done], [p.s.Done, p.s.Done, 3]);
});
test('the search finds what still has open boxes', () => {
  const none = add(nour, p, 'None'),
    open = add(nour, p, 'Open', { description: list('x One', 'Two') }),
    fresh_ = add(nour, p, 'Fresh', { description: list('One', 'Two') }),
    done = add(nour, p, 'Done', { description: list('x One') });
  const found = (q) => items.search(owner, `project = CLN AND ${q}`).items.map((i) => i.id);
  assert.deepEqual(found('checklist = open ORDER BY key'), [open, fresh_]);
  assert.deepEqual(found('checklist = done'), [done]);
  assert.deepEqual(found('checklist = none'), [none]);
  assert.deepEqual(found('checklist IS EMPTY'), [none]);
  assert.deepEqual(found('checklist IN (open, done) ORDER BY checklist'), [fresh_, open, done]);
  assert.throws(() => found('checklist = many'), code('bad_query'));
});
test('a rule can start when the last box is ticked', async () => {
  Rules.saveRule(as(owner), p.id, {
    name: 'All ticked',
    doc: { trigger: { kind: 'boxes.done' }, steps: [{ t: 'act', kind: 'comment', text: '{{item.key}}: {{item.checklist}}' }] },
  });
  const a = add(nour, p, 'Pay online', { description: list('One', 'Two') }),
    said = () => all('SELECT body FROM comments WHERE item_id=? ORDER BY id', a).map((c) => plain(c.body));
  tick(nour, a, 0, 'One');
  await settle();
  assert.deepEqual(said(), []);
  tick(nour, a, 1, 'Two');
  await settle();
  assert.deepEqual(said(), ['CLN-1: 2/2']);
  items.change(as(nour), a, { description: `<p>Why</p>${list('x One', 'x Two')}` });
  await settle();
  assert.equal(said().length, 1, 'nothing new was ticked');
});
test('a line that starts with [ ] is a box, from a rule, an assistant or a Jira file', () => {
  const text = 'Before it goes out:\n[ ] Works with mada\n- [x] Works in Arabic\nThen tell reception.';
  assert.deepEqual(
    boxes(textHtml(text)).map((b) => [b.text, b.on]),
    [
      ['Works with mada', false],
      ['Works in Arabic', true],
    ],
  );
  assert.equal(plain(textHtml(text)), 'Before it goes out:\n[ ] Works with mada\n[x] Works in Arabic\nThen tell reception.');
  assert.deepEqual(
    boxes(wiki('h3. Ready\n* [ ] One\n* [x] *Two*\n* Three')).map((b) => [b.text, b.on]),
    [
      ['One', false],
      ['Two', true],
    ],
  );
  assert.match(textHtml('Costs [x] <b>'), /^<p>Costs \[x\] &lt;b&gt;<\/p>$/);
});
test('an assistant reads the boxes and ticks them by their words', () => {
  const cx = as(nour);
  call(cx, 'create_item', { project: 'CLN', summary: 'Pay online', description: '[ ] Works with mada\n[ ] Works in Arabic' });
  assert.equal(call(cx, 'get_item', { key: 'CLN-1' }).description, '[ ] Works with mada\n[ ] Works in Arabic');
  call(cx, 'update_item', { key: 'CLN-1', done_boxes: ['Works in Arabic'] });
  assert.deepEqual(now(get("SELECT id FROM items WHERE key='CLN-1'").id), ['Works with mada', 'x Works in Arabic']);
});
test('a copy of an item starts with nothing ticked, and a copy of the project keeps its boxes', () => {
  const a = add(nour, p, 'Every release', { description: list('x One', 'x Two') });
  const b = items.clone(as(nour), a);
  assert.deepEqual([now(b), light(b), light(a)], [['One', 'Two'], { n: 2, done: 0 }, { n: 2, done: 2 }]);
  run('UPDATE items SET archived_at=? WHERE id=?', '2026-01-01', b);
  const copy = P.copyProject(as(owner), p.id, { name: 'Copy', key: 'CPY', items: true });
  assert.deepEqual(
    items.search(owner, 'project = CPY').items.map((i) => i.boxes),
    [{ n: 2, done: 2 }],
    String(copy),
  );
});
