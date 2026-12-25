import { get, insert, open, run, update } from '../server/db.js';
import { createProject, meta } from '../server/projects.js';
import * as items from '../server/items.js';
import { now } from '../server/util.js';

let n = 0;
export function fresh() {
  open(':memory:');
  n = 0;
  return { owner: person('Owner One', 'owner'), nour: person('Nour Hassan'), karim: person('Karim Adel') };
}
export function person(name, role = 'member') {
  const id = insert('users', { email: `p${++n}@example.com`, name, role, created_at: now() });
  return get('SELECT * FROM users WHERE id=?', id);
}
export const as = (user, more = {}) => ({ user, via: 'user', ip: '10.0.0.1', ...more });
export function project(owner, over = {}) {
  const id = createProject(as(owner), { name: 'Clinics app', key: 'CLN', template: 'scrum', ...over });
  const m = meta(owner, id);
  return { ...m, s: Object.fromEntries(m.statuses.map((s) => [s.name, s.id])), t: Object.fromEntries(m.types.map((t) => [t.name, t.id])) };
}
export const add = (user, p, summary, more = {}) =>
  items.create(as(user, more.at ? { at: more.at } : {}), { projectId: p.id, typeId: p.t.Story ?? p.t.Task, summary, ...more });
export const one = (id) => get('SELECT * FROM items WHERE id=?', id);
export const code = (c) => (e) => e.code === c;
/** Move history back in time, so that reports have a past to look at. */
export function shift(itemId, field, at) {
  run('UPDATE history SET at=? WHERE id=(SELECT max(id) FROM history WHERE item_id=? AND field=?)', at, itemId, field);
  if (field === 'status') update('items', itemId, { status_at: at });
}
export { items };
