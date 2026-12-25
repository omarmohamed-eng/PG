// A search as a private address that Google Sheets and Excel read again and again.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import * as D from '../server/admin.js';
import { get, run, setSetting, update } from '../server/db.js';
import * as L from '../server/live.js';
import * as P from '../server/projects.js';
import * as W from '../server/workspace.js';
import { parseCsv } from '../shared/sheet.js';
import { add, as, code, fresh, items, person, project } from './helpers.js';

let owner, nour, karim, p;
const COLS = [
  ['key', 'Key'],
  ['summary', 'Title'],
  ['status', 'Status'],
];
const make = (who, more = {}) => L.make(as(who), { name: 'Open work', jql: 'project = CLN ORDER BY key', cols: COLS, ...more });
const read = (link) => parseCsv(L.csv(link.token));
beforeEach(() => {
  ({ owner, nour, karim } = fresh());
  p = project(owner);
  setSetting('tz', 'Africa/Cairo');
});

test('a live link always gives the search as it is now, in the chosen columns', () => {
  const a = add(nour, p, 'Pay online');
  const l = make(nour);
  assert.deepEqual(read(l), [
    ['Key', 'Title', 'Status'],
    ['CLN-1', 'Pay online', 'To do'],
  ]);
  items.move(as(nour), a, { to: p.s['In review'] });
  add(nour, p, 'Say "yes", then stop');
  assert.deepEqual(read(l).slice(1), [
    ['CLN-1', 'Pay online', 'In review'],
    ['CLN-2', 'Say "yes", then stop', 'To do'],
  ]);
  const { hits, lastAt } = L.mine(nour)[0];
  assert.equal(hits, 2);
  assert.ok(lastAt);
});
test('numbers and dates come in a form that a sheet can count with', () => {
  const epic = add(nour, p, 'Payments', { typeId: p.t.Epic }),
    f = P.saveField(as(owner), p.id, { name: 'Users hit', kind: 'number' }),
    a = add(nour, p, 'Pay online', {
      at: '2026-12-25T15:08:43.000Z',
      estimate: '1d 4h',
      points: 3,
      due: '2026-12-30',
      parentId: epic,
      description: '<ul data-type="taskList"><li data-checked="true"><p>One</p></li><li data-checked="false"><p>Two</p></li></ul>',
      fields: { [f]: 40 },
    });
  const cols = ['estimate', 'points', 'due', 'created', 'parent', 'checklist', `field:${f}`].map((id) => [id, id]);
  assert.deepEqual(read(make(nour, { jql: `key = CLN-2`, cols }))[1], [
    '12',
    '3',
    '2026-12-30',
    '2026-12-25 17:08',
    'Payments',
    '50%',
    '40',
  ]);
  assert.ok(a);
});
test('it shows what its maker may see, and never what only some people may see', () => {
  const level = P.saveLevel(as(owner), p.id, { name: 'Leads', members: { users: [nour.id] } });
  add(nour, p, 'Open');
  add(owner, p, 'For leads', { securityId: level });
  const l = make(nour);
  assert.equal(items.search(nour, 'project = CLN').total, 2, 'nour can open both here');
  assert.deepEqual(read(l).slice(1), [['CLN-1', 'Open', 'To do']]);
  P.changeProject(as(owner), p.id, { access: 'private' });
  assert.deepEqual(read(l), [['Key', 'Title', 'Status']], 'nour is not in the project any more');
  update('users', nour.id, { active: 0 });
  assert.throws(() => read(l), code('not_found'));
});
test('the title of an epic that only some people may see stays out of the sheet', () => {
  const level = P.saveLevel(as(owner), p.id, { name: 'Leads', members: { users: [nour.id] } }),
    epic = add(owner, p, 'Secret plan', { typeId: p.t.Epic, securityId: level });
  add(nour, p, 'Pay online', { parentId: epic });
  const l = make(nour, { cols: ['key', 'parent'].map((id) => [id, id]) });
  assert.deepEqual(read(l).slice(1), [['CLN-2', '']]);
});
test('a link on a saved filter follows the filter', () => {
  add(nour, p, 'Pay online');
  add(nour, p, 'Crash', { typeId: p.t.Bug });
  const id = W.saveFilter(as(nour), { name: 'Mine', jql: 'type = Bug' }),
    l = make(nour, { filterId: id });
  assert.deepEqual(
    read(l)
      .slice(1)
      .map((r) => r[0]),
    ['CLN-2'],
  );
  W.saveFilter(as(nour), { jql: 'type = Story' }, id);
  assert.deepEqual(
    read(l)
      .slice(1)
      .map((r) => r[0]),
    ['CLN-1'],
  );
  run('DELETE FROM filters WHERE id=?', id);
  assert.equal(read(l).length, 2, 'and keeps its last search when the filter is gone');
});
test('guests cannot make one, and it can be turned off by its maker, an admin or the company', () => {
  const guest = person('Rana Zaki', 'guest'),
    admin = person('Admin One', 'admin');
  assert.throws(() => make(guest), code('no_permission'));
  assert.throws(() => make(nour, { jql: 'project = ' }), code('bad_query'));
  assert.throws(() => make(nour, { cols: [['password', 'x']] }), code('no_columns'));
  const a = make(nour),
    b = make(nour),
    c = make(nour);
  assert.throws(() => L.drop(as(karim), a.id), code('not_found'));
  L.drop(as(nour), a.id);
  L.drop(as(admin), b.id);
  assert.throws(() => L.csv(a.token), code('not_found'));
  assert.throws(() => L.csv(b.token), code('not_found'));
  assert.equal(read(c).length, 1);
  assert.throws(() => L.everyone(nour), code('no_permission'));
  assert.deepEqual(
    L.everyone(admin).map((x) => [x.id, x.userId, x.name, x.token]),
    [[c.id, nour.id, 'Open work', undefined]],
    'an admin sees that it is there, not its address',
  );
  D.saveSettings(as(owner), { live: false });
  assert.throws(() => L.csv(c.token), code('not_found'));
  assert.throws(() => make(nour), code('live_off'));
  D.saveSettings(as(owner), { live: true });
  assert.equal(read(c).length, 1);
  assert.deepEqual(
    D.auditLog(as(owner), { area: 'security' }).map((x) => x.action),
    ['live link turned off', 'live link turned off', 'live link made', 'live link made', 'live link made'],
  );
});
test('its name and columns can change while the address stays', () => {
  add(nour, p, 'Pay online');
  const l = make(nour);
  L.change(as(nour), l.id, { name: 'For the client', cols: [['summary', 'What']] });
  assert.deepEqual(read(l), [['What'], ['Pay online']]);
  assert.equal(L.mine(nour)[0].name, 'For the client');
  assert.throws(() => L.change(as(karim), l.id, { name: 'x' }), code('not_found'));
  assert.ok(get('SELECT 1 FROM live'));
});
