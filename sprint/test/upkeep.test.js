// What keeps working when things change around it: keys, pages, and databases from an older version.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db, get, open, val } from '../server/db.js';
import { seeItem } from '../server/access.js';
import { changeProject, copyProject, createProject, meta } from '../server/projects.js';
import { textHtml } from '../server/util.js';
import { add, as, fresh, items, one, project } from './helpers.js';

test('the pages of a project keep the order they were put in, also in a copy', () => {
  const { owner } = fresh(),
    p = project(owner);
  changeProject(as(owner), p.id, { tabs: ['board', 'summary'] });
  assert.deepEqual(meta(owner, p.id).tabs, ['board', 'summary']);
  const copy = copyProject(as(owner), p.id, { name: 'Second' });
  assert.deepEqual(meta(owner, copy).tabs, ['board', 'summary']);
});

test('an old key finds the item after the project gets another key', () => {
  const { owner } = fresh(),
    p = project(owner),
    id = add(owner, p, 'First');
  changeProject(as(owner), p.id, { key: 'APP' });
  assert.equal(one(id).key, 'APP-1');
  assert.equal(seeItem(owner, 'CLN-1').id, id);
  assert.equal(seeItem(owner, 'cln-1').id, id);
  assert.equal(items.search(owner, 'project = CLN').total, 1);
  changeProject(as(owner), p.id, { key: 'CLN' });
  assert.equal(seeItem(owner, 'CLN-1').id, id);
  assert.equal(seeItem(owner, 'APP-1').id, id);
});

test('an old key finds the item after it moves to another project', () => {
  const { owner } = fresh(),
    p = project(owner),
    id = add(owner, p, 'First');
  const other = createProject(as(owner), { name: 'Gym', key: 'GYM', template: 'scrum' });
  items.transfer(as(owner), id, { projectId: other });
  assert.equal(one(id).key, 'GYM-1');
  assert.equal(seeItem(owner, 'CLN-1').id, id);
});

test('boards from before the tests show them on their cards, unless they show everything anyway', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sprint-old-')),
    file = path.join(dir, 'a.db');
  open(file);
  db.exec("INSERT INTO users (email,name,role,created_at) VALUES ('a@example.com','A','owner','2026-01-01')");
  const owner = get('SELECT * FROM users'),
    id = createProject(as(owner), { name: 'Old one', key: 'OLD' }),
    show = () => meta(owner, id).boards.map((b) => b.show);
  db.exec(`UPDATE boards SET config=json_set(config,'$.show',json('["epic","pr"]'))`);
  db.exec("INSERT INTO boards (project_id,name,config) SELECT project_id,'All',json_set(config,'$.show',json('[]')) FROM boards");
  db.exec('ALTER TABLE projects DROP COLUMN test_seq');
  for (const time of ['first', 'second']) {
    db.close();
    open(file);
    assert.deepEqual(show(), [['epic', 'pr', 'tests'], []], `${time} start`);
  }
  db.close();
  fs.rmSync(dir, { recursive: true });
});
test('boxes written before they were counted are counted once, and show on the cards', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sprint-old-')),
    file = path.join(dir, 'a.db');
  open(file);
  db.exec("INSERT INTO users (email,name,role,created_at) VALUES ('a@example.com','A','owner','2026-01-01')");
  const owner = get('SELECT * FROM users'),
    projectId = createProject(as(owner), { name: 'Old one', key: 'OLD' }),
    make = (description) => items.create(as(owner), { projectId, summary: 'x', description }),
    ids = [make('<p>No boxes</p>'), make(textHtml('[x] One\n[ ] Two'))];
  db.exec(`UPDATE boards SET config=json_set(config,'$.show',json('["epic"]'))`);
  db.exec('ALTER TABLE items DROP COLUMN boxes');
  db.exec('ALTER TABLE items DROP COLUMN ticked');
  db.close();
  open(file);
  assert.deepEqual(
    ids.map((id) => items.byIds(owner, [id])[0].boxes),
    [null, { n: 2, done: 1 }],
  );
  assert.deepEqual(meta(owner, projectId).boards[0].show, ['epic', 'boxes']);
  db.close();
  fs.rmSync(dir, { recursive: true });
});
test('a database from an older version gets the new columns and keeps its data', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sprint-old-')),
    file = path.join(dir, 'a.db');
  open(file);
  db.exec("INSERT INTO users (email,name,role,created_at) VALUES ('a@example.com','A','owner','2026-01-01')");
  const id = createProject(as(get('SELECT * FROM users')), { name: 'Old one', key: 'OLD' });
  db.exec('ALTER TABLE projects DROP COLUMN tabs');
  db.close();
  open(file);
  assert.equal(val('SELECT name FROM projects WHERE id=?', id), 'Old one');
  assert.equal(val('SELECT tabs FROM projects WHERE id=?', id), null);
  db.close();
  fs.rmSync(dir, { recursive: true });
});
