// Plans: one timeline over several projects, with changes tried in scenarios before they touch real items.
import { all, get, insert, J, run, tx, update } from './db.js';
import { isAdmin, visibleProjects, visibleSql } from './access.js';
import { audit } from './audit.js';
import { metaChanged } from './bus.js';
import * as items from './items.js';
import { compile } from './jql.js';
import { bad, day, denied, missing, now, uniq } from './util.js';

const STAGE = ['start', 'due', 'teamId', 'sprintId', 'parentId', 'points', 'assigneeId', 'priority'];
const mine = (u, p) => isAdmin(u) || p.owner_id === u.id;
const sees = (u, p) => u.role !== 'guest' && (mine(u, p) || p.access === 'open' || (J(p.config, {}).people || []).includes(u.id));
export const load = (u, id) => {
  const p = get('SELECT * FROM plans WHERE id=?', Number(id));
  if (!p || !sees(u, p)) throw missing('no_plan');
  return p;
};
export const own = (u, id) => {
  const p = load(u, id);
  if (!mine(u, p) && !J(p.config, {}).teamEdits) throw denied();
  return p;
};
const brief = (u, p) => ({
  id: p.id,
  name: p.name,
  ownerId: p.owner_id,
  access: p.access,
  config: J(p.config, {}),
  updatedAt: p.updated_at,
  mine: mine(u, p),
  canEdit: mine(u, p) || !!J(p.config, {}).teamEdits,
});
export const plans = (u) =>
  all('SELECT * FROM plans ORDER BY name')
    .filter((p) => sees(u, p))
    .map((p) => brief(u, p));
function clean(u, b, old = {}) {
  const seen = visibleProjects(u).map((p) => p.id),
    c = { ...old, ...b.config };
  const projects = uniq((c.projects || []).map(Number)).filter((x) => seen.includes(x) || old.projects?.includes(x));
  if (!projects.length) throw bad('pick_projects');
  if (c.jql) compile(c.jql, u);
  return {
    projects,
    jql: String(c.jql || ''),
    teams: uniq((c.teams || []).map(Number)),
    people: uniq((c.people || []).map(Number)),
    teamEdits: !!c.teamEdits,
    blockDays: [7, 14, 21, 28].includes(Number(c.blockDays)) ? Number(c.blockDays) : 14,
    blockFrom: day(c.blockFrom),
    doneDays: Math.min(365, Number(c.doneDays ?? 30)),
  };
}
export function savePlan(ctx, b, id) {
  if (ctx.user.role === 'guest') throw denied();
  const p = id ? own(ctx.user, id) : null;
  const row = { updated_at: now() };
  if (b.name !== undefined || !p) {
    row.name = String(b.name || '')
      .trim()
      .slice(0, 80);
    if (!row.name) throw bad('name_needed');
  }
  const was = J(p?.config, {});
  if (b.config || !p) {
    row.config = clean(ctx.user, b, was);
    if (p && !mine(ctx.user, p))
      Object.assign(row.config, {
        people: was.people || [],
        teamEdits: was.teamEdits,
      }); /* who may open or change it stays with the person who made it */
  }
  if (b.access !== undefined && (!p || mine(ctx.user, p))) row.access = b.access === 'private' ? 'private' : 'open';
  if (p) update('plans', p.id, row);
  else
    tx(() => {
      id = insert('plans', { ...row, owner_id: ctx.user.id, created_at: now() });
      insert('scenarios', { plan_id: id, name: '', changes: {}, created_at: now() });
    });
  metaChanged();
  return Number(id);
}
export function dropPlan(ctx, id) {
  const p = load(ctx.user, id);
  if (!mine(ctx.user, p)) throw denied();
  run('DELETE FROM plans WHERE id=?', p.id);
  audit(ctx, 'plan', 'deleted', p.name);
  metaChanged();
}
/** Finished work leaves the page of a plan after so many days. */
export const doneSince = (c) => new Date(Date.now() - c.doneDays * 864e5).toISOString();
/** The items a plan covers, those finished before `since` left out. */
export function covered(u, c, since) {
  const f = c.jql ? compile(c.jql, u) : { sql: '1', args: [] };
  return all(
    `SELECT i.* FROM items i JOIN statuses s ON s.id=i.status_id JOIN types t ON t.id=i.type_id WHERE i.project_id IN (${c.projects.join(',') || 0}) AND t.level>=0 AND i.archived_at IS NULL AND (s.cat<>'done' OR i.resolved_at>?) AND ${visibleSql(u)} AND ${f.sql} ORDER BY t.level DESC, i.project_id, i.rank`,
    since,
    ...f.args,
  );
}
/** What the page of a plan shows: its items, and everything above them. */
export function shown(u, c) {
  const list = items.light(covered(u, c, doneSince(c)));
  const have = new Set(list.map((i) => i.id));
  let up = uniq(list.map((i) => i.parentId).filter((x) => x && !have.has(x)));
  for (let n = 0; up.length && n < 5; n++) {
    const more = items.byIds(u, up);
    more.forEach((m) => {
      have.add(m.id);
      list.push(m);
    });
    up = uniq(more.map((i) => i.parentId).filter((x) => x && !have.has(x)));
  }
  return list;
}
export function openPlan(u, id) {
  const p = load(u, id);
  return {
    ...brief(u, p),
    items: shown(u, J(p.config, {})),
    promises: all('SELECT id, name, by_id AS byId, created_at AS at FROM promises WHERE plan_id=? ORDER BY id DESC', p.id),
    scenarios: all('SELECT * FROM scenarios WHERE plan_id=? ORDER BY id', p.id).map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      changes: J(s.changes, {}),
    })),
  };
}
const scen = (u, pid, sid) => {
  const p = own(u, pid),
    s = get('SELECT * FROM scenarios WHERE id=? AND plan_id=?', Number(sid), p.id);
  if (!s) throw missing();
  return s;
};
export function saveScenario(ctx, pid, b, sid) {
  if (sid) {
    const s = scen(ctx.user, pid, sid);
    update('scenarios', s.id, { name: b.name === undefined ? s.name : String(b.name).trim().slice(0, 60), color: b.color ?? s.color });
    return s.id;
  }
  const p = own(ctx.user, pid);
  if (all('SELECT 1 FROM scenarios WHERE plan_id=?', p.id).length >= 10) throw bad('too_many_scenarios');
  const from = b.from ? scen(ctx.user, pid, b.from) : null;
  return insert('scenarios', {
    plan_id: p.id,
    name: String(b.name || '')
      .trim()
      .slice(0, 60),
    color: b.color ?? 1,
    changes: from ? from.changes : '{}',
    created_at: now(),
  });
}
export function dropScenario(ctx, pid, sid) {
  const s = scen(ctx.user, pid, sid);
  if (all('SELECT 1 FROM scenarios WHERE plan_id=?', s.plan_id).length < 2) throw bad('last_scenario');
  run('DELETE FROM scenarios WHERE id=?', s.id);
}
/** Keep a change in the scenario only. null in place of a patch forgets the changes to that item. */
export function stage(ctx, pid, sid, changes) {
  const s = scen(ctx.user, pid, sid),
    c = J(s.changes, {});
  const real = new Map(items.byIds(ctx.user, Object.keys(changes || {}).map(Number)).map((i) => [i.id, i]));
  for (const [id, patch] of Object.entries(changes || {})) {
    const i = real.get(Number(id));
    if (patch === null || !i) {
      delete c[id];
      continue;
    }
    const n = { ...c[id] };
    for (const k of STAGE) if (k in patch) n[k] = k === 'start' || k === 'due' ? day(patch[k]) : (patch[k] ?? null);
    for (const k of Object.keys(n)) if ((n[k] ?? null) === (i[k] ?? null)) delete n[k];
    if (Object.keys(n).length) c[id] = n;
    else delete c[id];
  }
  update('scenarios', s.id, { changes: c });
  run('UPDATE plans SET updated_at=? WHERE id=?', now(), s.plan_id);
  return c;
}
/** Write the chosen changes to the real items. What cannot be written stays in the scenario and is reported. */
export function commit(ctx, pid, sid, ids) {
  const s = scen(ctx.user, pid, sid),
    c = J(s.changes, {}),
    ok = [],
    failed = [];
  for (const id of (ids || Object.keys(c)).map(String)) {
    if (!c[id]) continue;
    try {
      items.change({ ...ctx, via: 'plan' }, Number(id), c[id]);
      ok.push(Number(id));
      delete c[id];
    } catch (e) {
      if (!e.code) throw e;
      failed.push({ id: Number(id), key: get('SELECT key FROM items WHERE id=?', Number(id))?.key, code: e.code });
    }
  }
  update('scenarios', s.id, { changes: c });
  return { ok, failed, changes: c };
}
