// Who may see and do what. Site roles: owner, admin, member, guest. Project roles: admin, member, viewer.
import { all, get, J, idOfKey } from './db.js';
import { denied, missing } from './util.js';

const RANK = { viewer: 1, member: 2, admin: 3 };
/** The lowest project role allowed to do each thing. A project can change any of these. */
export const ACTIONS = {
  comment: 'viewer',
  create: 'member',
  edit: 'member',
  move: 'member',
  assign: 'member',
  log: 'member',
  bulk: 'member',
  sprint: 'member',
  release: 'member',
  remove: 'admin',
  automate: 'admin',
  manage: 'admin',
};

export const isAdmin = (u) => u.role === 'owner' || u.role === 'admin';

export function roleIn(u, project) {
  if (isAdmin(u)) return 'admin';
  const m = get('SELECT role FROM project_members WHERE project_id=? AND user_id=?', project.id, u.id)?.role;
  if (u.role === 'guest') return m || null;
  const base = project.access === 'open' ? 'member' : project.access === 'limited' ? 'viewer' : null;
  return m || base; // a role given by name always wins, up or down
}
export function can(u, project, action) {
  const r = roleIn(u, project);
  if (!r) return false;
  if (project.archived_at && action !== 'view') return false;
  if (action === 'view') return true;
  const p = J(project.perms, {});
  return RANK[r] >= RANK[action === 'manage' ? 'admin' : p[action] || ACTIONS[action]];
}
export function project(id) {
  const p = get('SELECT * FROM projects WHERE id=?', id);
  if (!p) throw missing('no_project');
  return p;
}
export function need(u, projectId, action) {
  const p = typeof projectId === 'object' ? projectId : project(projectId);
  if (!can(u, p, 'view')) throw missing('no_project');
  if (!can(u, p, action)) throw denied(p.archived_at ? 'archived' : 'no_permission');
  return p;
}
export const visibleProjects = (u, { archived = false } = {}) =>
  all(`SELECT * FROM projects ${archived ? '' : 'WHERE archived_at IS NULL'} ORDER BY name`).filter((p) => can(u, p, 'view'));

/** Security levels this person is inside, and those open to an item's reporter or assignee. */
export function levels(u) {
  const inside = [],
    reporter = [],
    assignee = [];
  if (u.role === 'owner') return { every: true };
  const teams = new Set(all('SELECT team_id FROM team_members WHERE user_id=?', u.id).map((t) => t.team_id));
  for (const l of all(
    'SELECT l.id, l.members, p.id AS pid, p.access, p.perms, p.archived_at FROM security_levels l JOIN projects p ON p.id=l.project_id',
  )) {
    const m = J(l.members, {});
    const role =
      get('SELECT role FROM project_members WHERE project_id=? AND user_id=?', l.pid, u.id)?.role || (isAdmin(u) ? 'admin' : null);
    if ((m.users || []).includes(u.id) || (m.teams || []).some((t) => teams.has(t)) || (role && (m.roles || []).includes(role)))
      inside.push(l.id);
    if (m.reporter) reporter.push(l.id);
    if (m.assignee) assignee.push(l.id);
  }
  return { inside, reporter, assignee };
}
/** SQL that keeps only the items a person may see (alias i). Ids are integers from the database, so they are safe to inline. */
export function visibleSql(u) {
  const ids = visibleProjects(u, { archived: true }).map((p) => p.id);
  const l = levels(u);
  const sec = l.every
    ? '1'
    : `(i.security_id IS NULL OR i.security_id IN (${l.inside.join(',') || 0}) OR (i.reporter_id=${u.id} AND i.security_id IN (${l.reporter.join(',') || 0})) OR (i.assignee_id=${u.id} AND i.security_id IN (${l.assignee.join(',') || 0})))`;
  return `(i.project_id IN (${ids.join(',') || 0}) AND ${sec})`;
}
export function seeItem(u, idOrKey) {
  const i =
    typeof idOrKey === 'number' || /^\d+$/.test(idOrKey)
      ? get('SELECT * FROM items WHERE id=?', Number(idOrKey))
      : get('SELECT * FROM items WHERE id=?', idOfKey(idOrKey));
  if (!i || !get(`SELECT 1 FROM items i WHERE i.id=? AND ${visibleSql(u)}`, i.id)) throw missing('no_item');
  return i;
}
