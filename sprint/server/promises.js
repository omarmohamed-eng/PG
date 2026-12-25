// Promised dates: what a plan said on one day, kept to compare with where things stand later.
import { all, get, insert, J, run, update } from './db.js';
import { visibleProjects } from './access.js';
import { metaChanged } from './bus.js';
import * as items from './items.js';
import { covered, doneSince, load, own, shown } from './plans.js';
import { bad, missing, now } from './util.js';
import { barsOf } from '../shared/plan.js';

const LIMIT = 12;
const named = (b) => {
  const name = String(b.name || '')
    .trim()
    .slice(0, 80);
  if (!name) throw bad('name_needed');
  return name;
};
const promise = (plan, id) => {
  const r = get('SELECT * FROM promises WHERE id=? AND plan_id=?', Number(id), plan.id);
  if (!r) throw missing();
  return r;
};
const finished = () => new Set(all("SELECT id FROM statuses WHERE cat='done'").map((s) => s.id));

/** Keeps the end of everything in the plan that is not finished. The third value 1 says the dates came from what is under it. */
export function keep(ctx, pid, b) {
  const p = own(ctx.user, pid),
    c = J(p.config, {}),
    name = named(b);
  if (get('SELECT count(*) n FROM promises WHERE plan_id=?', p.id).n >= LIMIT) throw bad('too_many_promises');
  const level = new Map(all('SELECT id, level FROM types').map((t) => [t.id, t.level])),
    sprints = new Map(all('SELECT id, start_date AS start, end_date AS end FROM sprints').map((s) => [s.id, s])),
    over = finished();
  const open = shown(ctx.user, c).filter((i) => !over.has(i.statusId)),
    dates = {};
  for (const [id, at] of barsOf(open, { big: (i) => level.get(i.typeId) > 0, sprint: (x) => sprints.get(x) }))
    if (at && at.soft !== 'due') dates[id] = at.soft === 'kids' ? [at.start, at.due, 1] : [at.start, at.due];
  const releases = Object.fromEntries(
    all(
      `SELECT id, release_date d FROM versions WHERE status='open' AND release_date IS NOT NULL AND project_id IN (${c.projects.join(',') || 0})`,
    ).map((r) => [r.id, r.d]),
  );
  if (!Object.keys(dates).length && !Object.keys(releases).length) throw bad('nothing_to_promise');
  const id = insert('promises', { plan_id: p.id, name, by_id: ctx.user.id, dates, releases, created_at: now() });
  metaChanged();
  return id;
}
/** One promise, as far as this person may see its items. rest: promised items that the page of the plan does not show any more. */
export function read(u, pid, id) {
  const p = load(u, pid),
    c = J(p.config, {}),
    r = promise(p, id),
    was = J(r.dates, {}),
    seen = items.byIds(u, Object.keys(was).map(Number)),
    ids = JSON.stringify(seen.map((i) => i.id));
  const inside = new Set(covered(u, c, '').map((i) => i.id)),
    lately = doneSince(c),
    over = finished();
  const mine = visibleProjects(u).map((x) => x.id);
  const kept = J(r.releases, {}),
    rel = all(
      `SELECT id FROM versions WHERE id IN (SELECT value FROM json_each(?)) AND project_id IN (${mine.join(',') || 0})`,
      JSON.stringify(Object.keys(kept).map(Number)),
    );
  return {
    id: r.id,
    name: r.name,
    byId: r.by_id,
    at: r.created_at,
    dates: Object.fromEntries(seen.map((i) => [i.id, was[i.id]])),
    releases: Object.fromEntries(rel.map((x) => [x.id, kept[x.id]])),
    rest: seen
      .filter((i) => !inside.has(i.id) || (over.has(i.statusId) && i.resolvedAt <= lately))
      .map((i) => ({ ...i, out: !inside.has(i.id) })),
    moves: Object.fromEntries(
      all(
        "SELECT item_id id, count(*) n, max(id), user_id, at, via FROM history WHERE field IN ('due','sprint') AND at>? AND item_id IN (SELECT value FROM json_each(?)) GROUP BY item_id",
        r.created_at,
        ids,
      ).map((h) => [h.id, { n: h.n, byId: h.user_id, at: h.at, via: h.via }]),
    ),
  };
}
export function rename(ctx, pid, id, b) {
  const r = promise(own(ctx.user, pid), id);
  update('promises', r.id, { name: named(b) });
  metaChanged();
}
export function drop(ctx, pid, id) {
  const r = promise(own(ctx.user, pid), id);
  run('DELETE FROM promises WHERE id=?', r.id);
  metaChanged();
}
