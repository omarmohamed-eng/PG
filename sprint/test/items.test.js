import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { all, get, run, val } from '../server/db.js';
import { seeItem } from '../server/access.js';
import * as P from '../server/projects.js';
import { forms } from '../server/workspace.js';
import { minutes } from '../server/util.js';
import { add, as, code, fresh, items, one, person, project } from './helpers.js';

let owner, nour, karim, p;
beforeEach(() => {
  ({ owner, nour, karim } = fresh());
  p = project(owner);
});

test('an item gets the next key, the first status and a creator in its history', () => {
  const a = add(nour, p, '  Book   a visit '),
    b = add(nour, p, 'Pay');
  assert.equal(one(a).key, 'CLN-1');
  assert.equal(one(b).key, 'CLN-2');
  assert.equal(one(a).summary, 'Book a visit');
  assert.equal(one(a).status_id, p.s['To do']);
  assert.equal(get("SELECT user_id FROM history WHERE item_id=? AND field='created'", a).user_id, nour.id);
  assert.throws(() => add(nour, p, '   '), code('summary_needed'));
});
test('the hierarchy is kept: subtasks sit under items, items under epics, and never in a circle', () => {
  const epic = add(nour, p, 'Payments', { typeId: p.t.Epic }),
    story = add(nour, p, 'Pay', { parentId: epic }),
    sub = add(nour, p, 'Test it', { typeId: p.t.Subtask, parentId: story });
  assert.throws(() => add(nour, p, 'x', { typeId: p.t.Subtask }), code('subtask_needs_parent'));
  assert.throws(() => add(nour, p, 'x', { typeId: p.t.Subtask, parentId: epic }), code('wrong_parent_level'));
  assert.throws(() => items.change(as(nour), epic, { parentId: story }), code('wrong_parent_level'));
  assert.equal(items.byIds(nour, [epic])[0].kids.n, 1);
  assert.deepEqual(
    items.full(nour, sub).parents.map((x) => x.key),
    ['CLN-1', 'CLN-2'],
  );
});
test('changes are written to history once, and only when something changed', () => {
  const a = add(nour, p, 'Pay');
  items.change(as(nour), a, { priority: 2, assigneeId: karim.id, points: 5, labels: ['mada', 'MADA', 'apple pay'] });
  const n = val('SELECT count(*) FROM history WHERE item_id=?', a);
  items.change(as(nour), a, { priority: 2, points: 5, labels: ['apple-pay', 'mada'] });
  assert.equal(val('SELECT count(*) FROM history WHERE item_id=?', a), n);
  assert.deepEqual(items.byIds(nour, [a])[0].labels, ['apple-pay', 'mada']);
  const h = get("SELECT from_text f, to_text t FROM history WHERE item_id=? AND field='assignee'", a);
  assert.deepEqual({ ...h }, { f: null, t: 'Karim Adel' });
  assert.throws(() => items.change(as(nour), a, { start: '2027-02-01', due: '2027-01-01' }), code('start_after_due'));
  assert.throws(() => items.change(as(nour), a, { due: '2027-02-30' }), code('bad_date'));
  assert.equal(one(a).due_date, null);
});
test('a workflow lets only named moves through, asks for what is needed and does its own changes', () => {
  const w = p.workflows[0],
    d = structuredClone(w.doc);
  d.transitions = [
    {
      id: 'a',
      name: 'Start',
      from: [p.s['To do']],
      to: p.s['In progress'],
      rules: { require: ['assignee'], set: [{ field: 'priority', value: 1 }] },
    },
    { id: 'b', name: 'Review', from: [p.s['In progress']], to: p.s['In review'], rules: { who: { assignee: true } } },
    { id: 'c', name: 'Test', from: [p.s['In review']], to: p.s.Testing },
    { id: 'd', name: 'Finish', from: [p.s.Testing], to: p.s.Done },
  ];
  P.saveFlow(as(owner), p.id, w.id, { doc: d });
  const a = add(nour, p, 'Pay');
  assert.throws(() => items.move(as(nour), a, { to: p.s.Done }), code('no_transition'));
  assert.throws(
    () => items.move(as(nour), a, { to: p.s['In progress'] }),
    (e) => e.code === 'transition_needs' && e.extra.need[0] === 'assignee',
  );
  items.move(as(nour), a, { to: p.s['In progress'], fields: { assigneeId: nour.id }, comment: '<p>On it</p>' });
  assert.equal(one(a).priority, 1);
  assert.equal(val('SELECT count(*) FROM comments WHERE item_id=?', a), 1);
  assert.throws(() => items.move(as(karim), a, { to: p.s['In review'] }), code('no_transition'));
  items.move(as(nour), a, { to: p.s['In review'] });
  assert.throws(
    () => P.saveFlow(as(owner), p.id, w.id, { doc: { ...d, transitions: d.transitions.slice(0, 2) } }),
    (e) => e.code === 'flow_unreachable' && e.extra.names.includes('Done'),
  );
});
test('finishing sets a resolution and a date, going back clears them', () => {
  const a = add(nour, p, 'Pay');
  items.move(as(nour), a, { to: p.s.Done });
  assert.equal(one(a).resolution, 'Done');
  assert.ok(one(a).resolved_at);
  items.move(as(nour), a, { to: p.s['In progress'] });
  assert.equal(one(a).resolution, null);
  assert.equal(one(a).resolved_at, null);
  items.move(as(nour), a, { to: p.s.Done, resolution: "Won't do" });
  assert.equal(one(a).resolution, "Won't do");
});
test('an approval holds the item until enough named people say yes', () => {
  const r = project(owner, { name: 'Releases', key: 'REL', template: 'release' });
  const d = structuredClone(r.workflows[0].doc);
  d.statuses.find((s) => s.id === r.s['Waiting for approval']).approval = {
    yes: r.s.Approved,
    no: r.s.Draft,
    users: [nour.id, karim.id],
    need: 2,
  };
  P.saveFlow(as(owner), r.id, r.workflows[0].id, { doc: d });
  const a = items.create(as(owner), { projectId: r.id, typeId: r.t.Change, summary: 'New price list', description: '<p>All prices</p>' });
  items.move(as(owner), a, { to: r.s['Waiting for approval'] });
  assert.throws(() => items.move(as(owner), a, { to: r.s.Approved }), code('needs_approval'));
  assert.throws(() => items.vote(as(owner), a, { vote: 'yes' }), code('not_approver'));
  assert.equal(items.vote(as(nour), a, { vote: 'yes' }).state, 'pending');
  assert.equal(one(a).status_id, r.s['Waiting for approval']);
  assert.equal(items.vote(as(karim), a, { vote: 'yes', note: 'Fine' }).state, 'approved');
  assert.equal(one(a).status_id, r.s.Approved);
  const b = items.create(as(owner), { projectId: r.id, typeId: r.t.Change, summary: 'Second', description: 'x' });
  items.move(as(owner), b, { to: r.s['Waiting for approval'] });
  items.vote(as(nour), b, { vote: 'no', note: 'Not now' });
  assert.equal(one(b).status_id, r.s.Draft);
  assert.equal(items.search(nour, 'approver = currentUser()').total, 0);
});
test('links know their direction, blocked items know why, and blocking cannot go in a circle', () => {
  const a = add(nour, p, 'Account'),
    b = add(nour, p, 'Pay');
  items.link(as(nour), b, { kind: 'is blocked by', to: 'CLN-1' });
  assert.deepEqual(items.byIds(nour, [b])[0].blockedBy, ['CLN-1']);
  assert.throws(() => items.link(as(nour), b, { kind: 'blocks', to: a }), code('block_loop'));
  items.move(as(nour), a, { to: p.s.Done });
  assert.deepEqual(items.byIds(nour, [b])[0].blockedBy, []);
});
test('time spent lowers what remains, and comes back when removed', () => {
  const a = add(nour, p, 'Pay', { estimate: '1d' });
  const w = items.work(as(nour), a, { minutes: '2h 30m' });
  assert.equal(one(a).spent, 150);
  assert.equal(one(a).remaining, 330);
  items.dropWork(as(nour), w);
  assert.equal(one(a).remaining, 480);
  assert.throws(() => items.work(as(nour), a, { minutes: 'soon' }), code('bad_duration'));
});
test('a length of time is understood in English and in Arabic', () => {
  for (const [said, is] of [
    ['90', 90],
    ['1h 30m', 90],
    ['2.5h', 150],
    ['1w 2d', 3360],
    ['3 hours', 180],
    ['1ي 4س', 720],
    ['٢س ٣٠د', 150],
    ['1أ', 2400],
    ['3 ساعات و20 دقيقة', 200],
    ['ساعة ونصف', 90],
    ['ساعة ونص', 90],
    ['ساعة وربع', 75],
    ['ساعتين', 120],
    ['نص ساعة', 30],
    ['يومين و3 ساعات', 1140],
    ['يوم', 480],
    ['أسبوعين', 4800],
    ['10 دقائق', 10],
    ['2.5 يوم', 1200],
  ])
    assert.equal(minutes(said), is, said);
  for (const said of ['soon', 'ساعات كثيرة', '3 تفاحات', '0h', 'مساعدة']) assert.throws(() => minutes(said), code('bad_duration'), said);
  assert.equal(minutes(''), null);
});
test('comments are cleaned, mentions tell people, and team notes stay hidden from guests', () => {
  const g = person('Client', 'guest');
  P.setMember(as(owner), p.id, g.id, 'viewer');
  const a = add(nour, p, 'Pay');
  items.comment(as(nour), a, {
    body: `<p onclick="x()">Hi <span data-type="mention" data-id="${karim.id}">@Karim</span><script>alert(1)</script></p>`,
  });
  const c = get('SELECT body FROM comments WHERE item_id=?', a).body;
  assert.ok(!/script|onclick/.test(c));
  assert.equal(get('SELECT kind FROM notifications WHERE user_id=?', karim.id).kind, 'mention');
  items.comment(as(nour), a, { body: 'secret', teamOnly: true });
  assert.equal(items.full(g, a).commentList.length, 1);
  assert.equal(items.full(nour, a).commentList.length, 2);
});
test('order can be changed without touching the others, even many times in the same gap', () => {
  const ids = ['A', 'B', 'C'].map((x) => add(nour, p, x));
  const order = () => all('SELECT id FROM items ORDER BY rank').map((x) => ids.indexOf(x.id));
  items.place(as(nour), ids[2], { before: ids[0] });
  assert.deepEqual(order(), [2, 0, 1]);
  for (let n = 0; n < 80; n++) items.place(as(nour), n % 2 ? ids[2] : ids[1], { after: ids[0] });
  assert.equal(order()[0], 0);
});
test('cloning keeps details and children, moving to another project maps names and changes keys', () => {
  const q = project(owner, { name: 'Gym', key: 'GYM', template: 'kanban' });
  const a = add(nour, p, 'Pay', { points: 5, labels: ['mada'] });
  add(nour, p, 'Test', { typeId: p.t.Subtask, parentId: a });
  const c = items.clone(as(nour), a, { children: true });
  assert.equal(items.full(nour, c).children.length, 1);
  assert.equal(items.full(nour, c).linkList[0].kind, 'clones');
  items.move(as(nour), a, { to: p.s['In review'] });
  items.transfer(as(nour), a, { projectId: q.id });
  assert.equal(one(a).key, 'GYM-1');
  assert.equal(one(a).status_id, q.s['In review']);
  assert.equal(items.full(nour, a).children[0].key, 'GYM-2');
});
test('bulk changes report what could not change and keep the rest', () => {
  const a = add(nour, p, 'A'),
    e = add(nour, p, 'Big', { typeId: p.t.Epic }),
    s = P.saveSprint(as(nour), p.id, {});
  const r = items.bulk(as(nour), [a, e], { patch: { sprintId: s, addLabels: ['x'] } });
  assert.deepEqual(r.ok, [a]);
  assert.equal(r.failed[0].code, 'not_in_sprint');
  assert.deepEqual(items.byIds(nour, [e])[0].labels, []);
});
test('who may see and do what', () => {
  const guest = person('Client', 'guest'),
    viewer = person('Looker'),
    admin = person('Boss', 'admin');
  const a = add(nour, p, 'Pay');
  assert.throws(() => seeItem(guest, a), code('no_item'));
  P.changeProject(as(owner), p.id, { access: 'private' });
  assert.throws(() => seeItem(nour, a), code('no_item'));
  P.setMember(as(owner), p.id, viewer.id, 'viewer');
  assert.throws(() => items.change(as(viewer), a, { priority: 1 }), code('no_permission'));
  items.comment(as(viewer), a, { body: 'ok' });
  P.setMember(as(owner), p.id, nour.id, 'member');
  const l = P.saveLevel(as(owner), p.id, { name: 'Managers', members: { users: [], assignee: true } });
  items.change(as(nour), a, { securityId: l, assigneeId: nour.id });
  assert.throws(() => seeItem(admin, a), code('no_item'));
  assert.throws(() => seeItem(viewer, a), code('no_item'));
  assert.equal(items.search(viewer, '').total, 0);
  assert.ok(seeItem(nour, a));
  assert.ok(seeItem(owner, a));
  assert.throws(() => items.remove(as(nour), a), code('no_permission'));
  P.archiveProject(as(owner), p.id, true);
  assert.throws(() => items.change(as(owner), a, { priority: 1 }), code('archived'));
});
test('fields made by the project are checked', () => {
  const f = P.saveField(as(owner), p.id, { name: 'Severity', kind: 'select', options: ['High', 'Low'], required: true }),
    n = P.saveField(as(owner), p.id, { name: 'Users hit', kind: 'number' });
  assert.throws(() => add(nour, p, 'x'), code('field_needed'));
  assert.throws(() => add(nour, p, 'x', { fields: { [f]: 'Big' } }), code('bad_option'));
  const a = add(nour, p, 'x', { fields: { [f]: 'High', [n]: '40' } });
  assert.equal(items.search(nour, 'severity = high AND "users hit" > 30').total, 1);
  assert.throws(() => items.change(as(nour), a, { fields: { [f]: null } }), code('field_needed'));
  P.dropField(as(owner), p.id, n);
  assert.deepEqual(items.byIds(nour, [a])[0].fields, { [f]: 'High' });
});
test('a changed workflow moves items out of statuses that are gone', () => {
  const a = add(nour, p, 'x');
  items.move(as(nour), a, { to: p.s.Testing });
  const w = p.workflows[0],
    d = structuredClone(w.doc);
  d.statuses = d.statuses.filter((s) => s.id !== p.s.Testing);
  d.statuses.push({ id: -1, x: 0, y: 0 });
  d.transitions = d.transitions.filter((t) => t.to !== p.s.Testing);
  d.transitions.push({ id: 'n', name: 'QA', from: null, to: -1 });
  P.saveFlow(as(owner), p.id, w.id, { doc: d, statuses: [{ id: -1, name: 'QA', cat: 'prog' }], replace: { [p.s.Testing]: -1 } });
  const m = P.meta(owner, p.id);
  const qa = m.statuses.find((s) => s.name === 'QA');
  assert.equal(one(a).status_id, qa.id);
  assert.ok(!m.statuses.some((s) => s.name === 'Testing'));
  assert.ok(m.boards[0].columns.some((c) => c.statuses.includes(qa.id)));
  assert.ok(!m.boards[0].columns.some((c) => c.statuses.includes(p.s.Testing)));
});
test('deleting an item keeps its epic children and drops its subtasks', () => {
  const e = add(nour, p, 'E', { typeId: p.t.Epic }),
    s = add(nour, p, 'S', { parentId: e }),
    t = add(nour, p, 'T', { typeId: p.t.Subtask, parentId: s });
  items.remove(as(owner), e);
  assert.equal(one(s).parent_id, null);
  items.remove(as(owner), s);
  assert.equal(one(t), undefined);
  assert.equal(run('DELETE FROM items WHERE 0').changes, 0);
});

test('a project started in Arabic has its form, fields, filters and messages in Arabic', () => {
  const { owner } = fresh();
  const id = P.createProject(as(owner), { name: 'تطبيق العيادات', template: 'bugs', lang: 'ar' }),
    m = P.meta(owner, id),
    f = m.fields.find((x) => x.kind === 'select'),
    [form] = forms(owner, id);
  assert.equal(m.key, 'TA');
  assert.equal(f.name, 'مدى التأثير');
  assert.equal(form.name, 'الإبلاغ عن خطأ');
  assert.ok(form.questions.some((q) => q.to === `field:${f.id}`));
  assert.equal(m.boards[0].quick[0].name, 'مهامي');
  assert.deepEqual(m.statuses[0].name, P.meta(owner, P.createProject(as(owner), { name: 'Bugs', template: 'bugs' })).statuses[0].name);
  const i = items.create(as(owner), { projectId: id, summary: 'x', fields: { [f.id]: f.options[0] } });
  assert.deepEqual(
    items.search(owner, `"مدى التأثير" = "${f.options[0]}"`).items.map((x) => x.id),
    [i],
  );
});
test('a short key comes from the name, in Arabic too', () => {
  fresh();
  const say = (n) => P.suggestKey(n);
  assert.equal(say('Clinics app'), 'CA');
  assert.equal(say('Logistics'), 'LOG');
  assert.equal(say('العيادات'), 'AYA');
  assert.equal(say('نظام المدارس الجديد'), 'NMG');
  assert.equal(say('مشروع Raha'), 'MR');
  assert.equal(say('123'), 'PRJ');
});
