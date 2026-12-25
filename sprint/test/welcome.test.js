// The welcome of a project: shown to someone who opens it the first time, with first steps that each person ticks alone.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { update } from '../server/db.js';
import * as P from '../server/projects.js';
import * as Welcome from '../server/welcome.js';
import { as, code, fresh, person, project } from './helpers.js';

let owner, nour, karim, p;
const STEPS = [
  { text: 'Look at the board', to: 'page:board' },
  { text: 'Read how we write a story', to: 'https://example.com/stories' },
];
const write = (more = {}, by = owner) =>
  Welcome.write(as(by), p.id, { live: true, title: 'Welcome', body: '<p>Hello</p>', steps: STEPS, ...more });
beforeEach(() => {
  ({ owner, nour, karim } = fresh());
  p = project(owner);
});

test('someone new gets the welcome on the first visit, and later only what is left of the steps', () => {
  write();
  assert.deepEqual(Welcome.arrive(nour, p.id), { first: true, left: 2, n: 2 });
  assert.deepEqual(Welcome.arrive(nour, p.id), { first: false, left: 2, n: 2 });
  const w = Welcome.page(nour, p.id);
  assert.equal(w.title, 'Welcome');
  assert.deepEqual(
    w.steps.map((s) => [s.text, s.to]),
    STEPS.map((s) => [s.text, s.to]),
  );
  assert.deepEqual(w.done, []);
});

test('who knew the project before is not told, but can still read it', () => {
  assert.equal(Welcome.arrive(karim, p.id), null);
  write();
  assert.equal(Welcome.arrive(karim, p.id), null);
  assert.equal(Welcome.page(karim, p.id).title, 'Welcome');
});

test('a project says whether there is a welcome to read', () => {
  assert.equal(P.meta(nour, p.id).welcome, false);
  write({ live: false });
  assert.equal(P.meta(nour, p.id).welcome, false);
  write();
  assert.equal(P.meta(nour, p.id).welcome, true);
});

test('each person ticks alone, and hiding it ends it', () => {
  write();
  Welcome.arrive(nour, p.id);
  Welcome.arrive(karim, p.id);
  const [a, b] = Welcome.page(nour, p.id).steps;
  assert.deepEqual(Welcome.mark(nour, p.id, { step: a.id, on: true }), { first: false, left: 1, n: 2 });
  assert.deepEqual(Welcome.page(nour, p.id).done, [a.id]);
  assert.deepEqual(Welcome.page(karim, p.id).done, []);
  Welcome.mark(nour, p.id, { step: a.id, on: false });
  Welcome.mark(nour, p.id, { step: b.id, on: true });
  assert.deepEqual(Welcome.page(nour, p.id).done, [b.id]);
  assert.throws(() => Welcome.mark(nour, p.id, { step: 'nothing', on: true }), code('not_found'));
  assert.equal(Welcome.mark(nour, p.id, { hidden: true }), null);
  assert.equal(Welcome.arrive(nour, p.id), null);
  assert.deepEqual(Welcome.arrive(karim, p.id), { first: false, left: 2, n: 2 });
});

test('changing the words keeps what people ticked, and a new step waits for them', () => {
  write();
  Welcome.arrive(nour, p.id);
  const [a, b] = Welcome.page(nour, p.id).steps;
  Welcome.mark(nour, p.id, { step: a.id, on: true });
  Welcome.mark(nour, p.id, { step: b.id, on: true });
  assert.deepEqual(Welcome.arrive(nour, p.id), { first: false, left: 0, n: 2 });
  write({ steps: [{ ...a, text: 'Look at our board' }, { text: 'Say hello to the team' }] });
  const w = Welcome.page(nour, p.id);
  assert.deepEqual(w.done, [a.id]);
  assert.equal(w.steps[0].text, 'Look at our board');
  assert.deepEqual(Welcome.arrive(nour, p.id), { first: false, left: 1, n: 2 });
});

test('what is written is cleaned, and a link is a page, an address or an item', () => {
  write({
    title: '  Hi  ',
    body: '<p onclick="x()">Hello<script>alert(1)</script></p>',
    steps: [
      { text: ' A ', to: 'page:board' },
      { text: 'B', to: 'cln-12' },
      { text: 'C', to: '#/me/notifications' },
      { text: '   ' },
      { text: 'D' },
    ],
  });
  const w = Welcome.page(owner, p.id);
  assert.equal(w.title, 'Hi');
  assert.equal(w.body, '<p>Hello</p>');
  assert.deepEqual(
    w.steps.map((s) => [s.text, s.to]),
    [
      ['A', 'page:board'],
      ['B', 'CLN-12'],
      ['C', '#/me/notifications'],
      ['D', null],
    ],
  );
  assert.equal(new Set(w.steps.map((s) => s.id)).size, 4);
  for (const to of ['javascript:alert(1)', 'data:text/html,x', 'page:<b>', 'what is this', '//evil.example'])
    assert.throws(() => write({ steps: [{ text: 'X', to }] }), code('bad_url'), to);
  assert.throws(() => write({ steps: Array.from({ length: 11 }, (_, n) => ({ text: `S${n}` })) }), code('too_many_steps'));
  assert.throws(() => write({ body: '', steps: [] }), code('nothing_to_show'));
  write({ live: false, body: '', steps: [] });
});

test('an address is kept the way it still works in a copy of the project, and without https:// it gets it', () => {
  const to = (x) => {
    write({ steps: [{ text: 'X', to: x }] });
    return Welcome.page(owner, p.id).steps[0].to;
  };
  assert.equal(to(`#/p/${p.key}/board`), 'page:board');
  assert.equal(to(`#/p/${p.key.toLowerCase()}/tests/cover`), `#/p/${p.key.toLowerCase()}/tests/cover`);
  assert.equal(to('#/p/OTHER/board'), '#/p/OTHER/board');
  assert.equal(to('docs.example.com/how-we-work?x=1'), 'https://docs.example.com/how-we-work?x=1');
  assert.equal(to('example.com'), 'https://example.com');
});

test('only who runs the project writes it, and who cannot see the project gets nothing', () => {
  assert.throws(() => write({}, nour), code('no_permission'));
  write({ live: false });
  assert.equal(Welcome.arrive(nour, p.id), null);
  assert.deepEqual(Welcome.page(nour, p.id), { live: false });
  assert.equal(Welcome.page(owner, p.id).body, '<p>Hello</p>');
  write();
  update('projects', p.id, { access: 'private' });
  const guest = person('Client', 'guest');
  for (const f of ['arrive', 'page', 'mark']) assert.throws(() => Welcome[f](guest, p.id, { hidden: true }), code('no_project'), f);
});

test('a copy of the project and a template take the welcome with them, a sandbox keeps quiet', () => {
  write();
  const copy = P.copyProject(as(owner), p.id, { name: 'Second app' });
  assert.deepEqual(Welcome.arrive(nour, copy), { first: true, left: 2, n: 2 });
  assert.deepEqual(
    Welcome.page(nour, copy).steps.map((s) => s.to),
    ['page:board', 'https://example.com/stories'],
  );
  assert.equal(Welcome.arrive(owner, copy), null, 'nobody is greeted in a project they made');
  const box = P.copyProject(as(owner), p.id, { name: 'Box', sandbox: true });
  assert.equal(Welcome.arrive(owner, box), null);
  assert.equal(Welcome.page(owner, box).title, 'Welcome');
});
