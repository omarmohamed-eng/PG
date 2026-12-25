// Reports. The past is worked out from each item's history, so numbers stay right after items change.
import { all, get, val } from './db.js';
import { need, project, visibleSql } from './access.js';
import { deploysOf, prTimes } from './dev.js';
import * as items from './items.js';
import { compile } from './jql.js';
import { addDays, bad, dayOf, daysBetween, isWorkday, median, missing, now, pct, range, round, startOf, today, uniq } from './util.js';

const endOf = (d) => {
  const e = startOf(addDays(d, 1)),
    n = now();
  return e < n ? e : n;
};
const catOf = () => new Map(all('SELECT id, cat FROM statuses').map((s) => [s.id, s.cat]));
/** Items with enough of their history to know what they were at any moment. */
function tracks(u, where, ...args) {
  const rows = all(
    `SELECT i.id, i.key, i.summary, i.type_id, i.status_id, i.sprint_id, i.points, i.estimate, i.assignee_id, i.parent_id, i.priority, i.created_at, i.resolved_at, i.archived_at, t.level FROM items i JOIN types t ON t.id=i.type_id WHERE ${where} AND ${visibleSql(u)}`,
    ...args,
  );
  const m = new Map(rows.map((r) => [r.id, { ...r, h: { status: [], sprint: [], points: [], time: [] } }]));
  if (rows.length)
    for (const h of all(
      "SELECT item_id, at, field, from_val f, to_val t FROM history WHERE field IN ('status','sprint','points','time') AND item_id IN (SELECT value FROM json_each(?)) ORDER BY id",
      JSON.stringify([...m.keys()]),
    ))
      m.get(h.item_id).h[h.field].push(h);
  return [...m.values()];
}
const COL = { status: 'status_id', sprint: 'sprint_id', points: 'points', time: 'estimate' };
const was = (i, f, at) => {
  const n = i.h[f].find((h) => h.at > at);
  const v = n ? n.f : i[COL[f]];
  return v == null ? null : Number(v);
};
const sizer = (p) => (p.estimate === 'time' ? (i, at) => was(i, 'time', at) || 0 : (i, at) => was(i, 'points', at) || 0);
const brief = (i, pts) => ({
  id: i.id,
  key: i.key,
  summary: i.summary,
  typeId: i.type_id,
  statusId: i.status_id,
  assigneeId: i.assignee_id,
  priority: i.priority,
  points: pts,
});

// ---- sprints
function sprintFacts(u, s) {
  const p = project(s.project_id),
    size = sizer(p),
    cats = catOf(),
    t0 = s.started_at || now(),
    t1 = s.closed_at || now();
  const list = tracks(
    u,
    "t.level=0 AND i.id IN (SELECT item_id FROM item_sprints WHERE sprint_id=? UNION SELECT item_id FROM history WHERE field='sprint' AND (from_val=? OR to_val=?))",
    s.id,
    String(s.id),
    String(s.id),
  );
  const inside = (i, at) => i.created_at <= at && was(i, 'sprint', at) === s.id,
    done = (i, at) => cats.get(was(i, 'status', at)) === 'done';
  return { p, size, cats, t0, t1, list, inside, done };
}
export function sprintReport(u, id) {
  const s = get('SELECT * FROM sprints WHERE id=?', Number(id));
  if (!s) throw missing();
  need(u, s.project_id, 'view');
  const { p, size, t0, t1, list, inside, done } = sprintFacts(u, s);
  const end = s.closed_at ? new Date(Date.parse(t1) - 1).toISOString() : t1;
  const start = list.filter((i) => inside(i, t0)),
    at1 = list.filter((i) => inside(i, end)),
    sum = (l, at) =>
      round(
        l.reduce((n, i) => n + size(i, at), 0),
        1,
      );
  const committed = start.filter((i) => !done(i, t0)),
    early = start.filter((i) => done(i, t0)),
    added = at1.filter((i) => !start.includes(i)),
    removed = start.filter((i) => !at1.includes(i));
  const finished = at1.filter((i) => done(i, end) && !early.includes(i)),
    open = at1.filter((i) => !done(i, end));
  const events = [];
  const push = (i, at, what, delta) => events.push({ at, id: i.id, key: i.key, summary: i.summary, what, delta: round(delta, 1) });
  for (const i of list) {
    for (const h of i.h.sprint)
      if (h.at > t0 && h.at < end) {
        if (Number(h.t) === s.id && Number(h.f) !== s.id) push(i, h.at, 'added', done(i, h.at) ? 0 : size(i, h.at));
        else if (Number(h.f) === s.id && Number(h.t) !== s.id) push(i, h.at, 'removed', done(i, h.at) ? 0 : -size(i, h.at));
      }
    for (const h of i.h[p.estimate === 'time' ? 'time' : 'points'])
      if (h.at > t0 && h.at < end && inside(i, h.at) && !done(i, h.at)) push(i, h.at, 'estimate', (Number(h.t) || 0) - (Number(h.f) || 0));
    let prev = done(i, t0);
    for (const h of i.h.status)
      if (h.at > t0 && h.at <= end) {
        const d = done(i, h.at);
        if (d !== prev && inside(i, h.at)) push(i, h.at, d ? 'done' : 'reopened', d ? -size(i, h.at) : size(i, h.at));
        prev = d;
      }
  }
  events.sort((a, b) => (a.at < b.at ? -1 : 1));
  const first = dayOf(t0) < s.start_date ? dayOf(t0) : s.start_date || dayOf(t0),
    last = s.closed_at ? (dayOf(t1) > s.end_date ? dayOf(t1) : s.end_date) : s.end_date > today() ? s.end_date : today();
  const begin = sum(committed, t0);
  const days = range(first, last).map((d) => {
    if (d > dayOf(t1)) return { day: d, work: isWorkday(d) };
    const at = endOf(d) < t0 ? t0 : endOf(d) > end ? end : endOf(d),
      l = list.filter((i) => inside(i, at));
    return {
      day: d,
      work: isWorkday(d),
      left: sum(
        l.filter((i) => !done(i, at)),
        at,
      ),
      done: sum(
        l.filter((i) => done(i, at) && !early.includes(i)),
        at,
      ),
      scope: sum(
        l.filter((i) => !early.includes(i)),
        at,
      ),
    };
  });
  const out = (l, at) => l.map((i) => brief(i, size(i, at)));
  return {
    sprint: {
      id: s.id,
      name: s.name,
      goal: s.goal,
      state: s.state,
      start: s.start_date,
      end: s.end_date,
      startedAt: s.started_at,
      closedAt: s.closed_at,
    },
    unit: p.estimate,
    committed: begin,
    completed: sum(finished, end),
    days,
    events,
    lists: { finished: out(finished, end), open: out(open, end), added: out(added, end), removed: out(removed, t0), early: out(early, t0) },
    noEstimate: open.filter((i) => !size(i, end)).length,
  };
}
export function velocity(u, projectId, n = 8) {
  const p = need(u, projectId, 'view');
  const list = all(
    "SELECT * FROM sprints WHERE project_id=? AND state='closed' AND started_at IS NOT NULL ORDER BY closed_at DESC LIMIT ?",
    p.id,
    n,
  ).reverse();
  const rows = list.map((s) => {
    const f = sprintFacts(u, s),
      end = new Date(Date.parse(f.t1) - 1).toISOString(),
      sum = (l, at) =>
        round(
          l.reduce((x, i) => x + f.size(i, at), 0),
          1,
        );
    const early = f.list.filter((i) => f.inside(i, f.t0) && f.done(i, f.t0));
    return {
      id: s.id,
      name: s.name,
      start: s.start_date,
      end: s.end_date,
      committed: sum(
        f.list.filter((i) => f.inside(i, f.t0) && !early.includes(i)),
        f.t0,
      ),
      completed: sum(
        f.list.filter((i) => f.inside(i, end) && f.done(i, end) && !early.includes(i)),
        end,
      ),
      days: range(dayOf(f.t0), dayOf(f.t1)).filter(isWorkday).length || 1,
    };
  });
  const last = rows.slice(-3);
  return {
    unit: p.estimate,
    sprints: rows,
    average: last.length ? round(last.reduce((x, r) => x + r.completed, 0) / last.length, 1) : null,
    perDay: last.length ? round(last.reduce((x, r) => x + r.completed, 0) / last.reduce((x, r) => x + r.days, 0), 2) : null,
  };
}

// ---- flow
export function flow(u, projectId, { from, to = today() }) {
  const p = need(u, projectId, 'view');
  from ||= addDays(to, -29);
  const st = all('SELECT id, name, cat FROM statuses WHERE project_id=? ORDER BY sort', p.id),
    ix = new Map(st.map((s, n) => [s.id, n])),
    list = tracks(u, 'i.project_id=? AND t.level=0 AND i.archived_at IS NULL', p.id);
  const days = range(from, to),
    ends = days.map(endOf),
    rows = days.map((d) => ({ day: d, n: st.map(() => 0) }));
  for (const i of list) {
    const cuts = i.h.status;
    let k = 0;
    for (let x = 0; x < days.length; x++) {
      const at = ends[x];
      if (i.created_at > at) continue;
      while (k < cuts.length && cuts[k].at <= at) k++;
      const s = k < cuts.length ? Number(cuts[k].f) : i.status_id;
      const c = ix.get(s);
      if (c !== undefined) rows[x].n[c]++;
    }
  }
  return { statuses: st, days: rows };
}
export function cycle(u, projectId, { from, to = today(), typeId }) {
  const p = need(u, projectId, 'view');
  from ||= addDays(to, -89);
  const cats = catOf(),
    names = new Map(all('SELECT id, name, cat FROM statuses WHERE project_id=? ORDER BY sort', p.id).map((s) => [s.id, s]));
  const list = tracks(
    u,
    `i.project_id=? AND t.level=0 AND i.resolved_at>=? AND i.resolved_at<?${typeId ? ' AND i.type_id=?' : ''}`,
    p.id,
    startOf(from),
    endOf(to),
    ...(typeId ? [Number(typeId)] : []),
  );
  const spent = new Map();
  const dots = list
    .map((i) => {
      const h = i.h.status;
      const s0 = h.length ? Number(h[0].f) : i.status_id;
      let at = i.created_at,
        s = s0,
        first = cats.get(s0) === 'prog' ? i.created_at : null;
      for (const x of [...h.filter((y) => y.at <= i.resolved_at), null]) {
        const e = x ? x.at : i.resolved_at;
        if (names.has(s) && cats.get(s) !== 'done') {
          const c = spent.get(s) || { ms: 0, items: new Set() };
          c.ms += Math.max(0, Date.parse(e) - Date.parse(at));
          c.items.add(i.id);
          spent.set(s, c);
        }
        if (x) {
          s = Number(x.t);
          at = x.at;
          if (!first && cats.get(s) === 'prog') first = x.at;
        }
      }
      return {
        ...brief(i, i.points),
        day: dayOf(i.resolved_at),
        at: i.resolved_at,
        cycle: round((Date.parse(i.resolved_at) - Date.parse(first || i.created_at)) / 864e5, 2),
        lead: round((Date.parse(i.resolved_at) - Date.parse(i.created_at)) / 864e5, 2),
      };
    })
    .sort((a, b) => (a.at < b.at ? -1 : 1));
  dots.forEach((d, n) => {
    const w = dots.slice(Math.max(0, n - 9), n + 1);
    d.rolling = round(w.reduce((x, y) => x + y.cycle, 0) / w.length, 2);
  });
  const c = dots.map((d) => d.cycle),
    l = dots.map((d) => d.lead);
  return {
    dots,
    stats: { n: dots.length, median: round(median(c)), p85: round(pct(c, 85)), leadMedian: round(median(l)) },
    inStatus: [...names.values()]
      .filter((s) => spent.has(s.id))
      .map((s) => ({
        id: s.id,
        name: s.name,
        cat: s.cat,
        days: round(spent.get(s.id).ms / 864e5 / dots.length, 2),
        items: spent.get(s.id).items.size,
      })),
  };
}
const bucket = (d, by) =>
  by === 'month' ? `${d.slice(0, 7)}-01` : by === 'week' ? addDays(d, -(new Date(`${d}T00:00:00Z`).getUTCDay() % 7)) : d;
export function createdResolved(u, { projectId, jql, from, to = today() }) {
  const days = from ? daysBetween(from, to) : 29;
  from ||= addDays(to, -29);
  const by = days > 200 ? 'month' : days > 45 ? 'week' : 'day';
  const [w, a] = scopeSql(u, projectId, jql);
  const keys = uniq(range(from, to).map((d) => bucket(d, by))),
    out = new Map(keys.map((k) => [k, { day: k, created: 0, resolved: 0 }]));
  const add = (iso, f) => {
    const r = out.get(bucket(dayOf(iso), by));
    if (r) r[f]++;
  };
  for (const r of all(
    `SELECT i.created_at c FROM items i JOIN statuses s ON s.id=i.status_id WHERE ${w} AND i.created_at>=? AND i.created_at<?`,
    ...a,
    startOf(from),
    startOf(addDays(to, 1)),
  ))
    add(r.c, 'created');
  for (const r of all(
    `SELECT i.resolved_at c FROM items i JOIN statuses s ON s.id=i.status_id WHERE ${w} AND i.resolved_at>=? AND i.resolved_at<?`,
    ...a,
    startOf(from),
    startOf(addDays(to, 1)),
  ))
    add(r.c, 'resolved');
  return { by, rows: [...out.values()] };
}
function scopeSql(u, projectId, jql) {
  const c = compile(jql || '', u);
  return [`${visibleSql(u)} AND ${c.sql}${projectId ? ` AND i.project_id=${need(u, Number(projectId), 'view').id}` : ''}`, c.args];
}
export function age(u, projectId, { from, to = today() }) {
  const p = need(u, projectId, 'view');
  from ||= addDays(to, -59);
  const l = all(
    `SELECT i.id, i.key, i.summary, i.type_id, i.status_id, i.assignee_id, i.priority, i.points, i.created_at c, i.resolved_at r FROM items i JOIN types t ON t.id=i.type_id WHERE i.project_id=? AND t.level=0 AND i.archived_at IS NULL AND ${visibleSql(u)}`,
    p.id,
  ).map((i) => ({ ...i, from: Date.parse(i.c), till: i.r ? Date.parse(i.r) : Infinity }));
  const rows = range(from, to)
    .filter((d, n, a) => (a.length - 1 - n) % Math.ceil(a.length / 60) === 0)
    .map((d) => {
      const at = Date.parse(endOf(d)),
        o = l.filter((i) => i.from <= at && i.till > at);
      return { day: d, open: o.length, age: o.length ? round(o.reduce((n, i) => n + (at - i.from) / 864e5, 0) / o.length) : 0 };
    });
  return {
    rows,
    oldest: l
      .filter((i) => !i.r)
      .sort((a, b) => (a.c < b.c ? -1 : 1))
      .slice(0, 15)
      .map((i) => ({ ...brief(i, i.points), days: Math.floor((Date.now() - i.from) / 864e5) })),
  };
}

// ---- progress of an epic, a release or a goal, with a forecast
export function progress(u, { epicId, releaseId }) {
  let p,
    title,
    date = null,
    where,
    arg;
  if (epicId) {
    const e = items.byIds(u, [Number(epicId)])[0];
    if (!e) throw missing();
    p = project(e.projectId);
    title = `${e.key} ${e.summary}`;
    date = e.due;
    where = 'i.archived_at IS NULL AND t.level=0 AND (i.parent_id=? OR i.parent_id IN (SELECT id FROM items WHERE parent_id=?))';
    arg = [e.id, e.id];
  } else {
    const v = get('SELECT * FROM versions WHERE id=?', Number(releaseId));
    if (!v) throw missing();
    p = need(u, v.project_id, 'view');
    title = v.name;
    date = v.release_date;
    where = "i.archived_at IS NULL AND t.level=0 AND i.id IN (SELECT item_id FROM item_versions WHERE version_id=? AND kind='fix')";
    arg = [v.id];
  }
  const list = tracks(u, where, ...arg),
    size = sizer(p),
    cats = catOf();
  const sized = list.some((i) => size(i, now()) > 0),
    w = sized ? size : () => 1;
  if (!list.length) return { title, unit: 'items', rows: [], total: 0, done: 0, date, items: [], forecast: null };
  const first = list.reduce((d, i) => (i.created_at < d ? i.created_at : d), now());
  const from = dayOf(first) < addDays(today(), -179) ? addDays(today(), -179) : dayOf(first);
  const rows = range(from, today())
    .filter((d, n, a) => (a.length - 1 - n) % Math.ceil(a.length / 90) === 0)
    .map((d) => {
      const at = endOf(d),
        l = list.filter((i) => i.created_at <= at);
      return {
        day: d,
        scope: round(l.reduce((n, i) => n + w(i, at), 0)),
        done: round(l.filter((i) => cats.get(was(i, 'status', at)) === 'done').reduce((n, i) => n + w(i, at), 0)),
      };
    });
  const total = rows.at(-1).scope,
    done = rows.at(-1).done,
    left = round(total - done);
  const back = Math.min(42, daysBetween(from, today()));
  const at0 = endOf(addDays(today(), -back)),
    then = list.filter((i) => i.created_at <= at0 && cats.get(was(i, 'status', at0)) === 'done').reduce((n, i) => n + w(i, at0), 0);
  const pace = back >= 5 ? (done - then) / range(addDays(today(), -back + 1), today()).filter(isWorkday).length : 0;
  const reach = (rate) => {
    if (left <= 0) return today();
    if (rate <= 0) return null;
    let d = today(),
      k = left / rate;
    if (k > 1500) return null;
    while (k > 0) {
      d = addDays(d, 1);
      if (isWorkday(d)) k--;
    }
    return d;
  };
  return {
    title,
    unit: sized ? p.estimate : 'items',
    rows,
    total,
    done,
    left,
    date,
    pace: round(pace, 2),
    forecast: pace > 0 || left <= 0 ? { likely: reach(pace), early: reach(pace * 1.3), late: reach(pace * 0.7) } : null,
    noEstimate: sized ? list.filter((i) => !size(i, now())).length : 0,
    items: list.map((i) => ({ ...brief(i, i.points), cat: cats.get(i.status_id) })),
  };
}

// ---- people
export function workload(u, projectId) {
  const p = need(u, projectId, 'view'),
    t = p.estimate === 'time';
  const rows = all(
    `SELECT i.assignee_id a, count(*) n, sum(s.cat='prog') prog, round(sum(COALESCE(${t ? 'i.remaining' : 'i.points'},0)),1) size, sum(i.due_date<?) late, sum(sp.state='active') sprint, round(sum(CASE WHEN sp.state='active' THEN COALESCE(${t ? 'i.remaining' : 'i.points'},0) ELSE 0 END),1) sprintSize FROM items i JOIN statuses s ON s.id=i.status_id JOIN types ty ON ty.id=i.type_id LEFT JOIN sprints sp ON sp.id=i.sprint_id WHERE i.project_id=? AND s.cat<>'done' AND ty.level=0 AND i.archived_at IS NULL AND ${visibleSql(u)} GROUP BY i.assignee_id ORDER BY size DESC`,
    today(),
    p.id,
  );
  return {
    unit: p.estimate,
    rows: rows.map((r) => ({
      userId: r.a,
      items: r.n,
      prog: r.prog,
      size: r.size,
      late: r.late || 0,
      sprint: r.sprint || 0,
      sprintSize: r.sprintSize,
    })),
  };
}
export function timesheet(u, { projectId, userId, teamId, from, to = today() }) {
  from ||= addDays(to, -6);
  const cond = [visibleSql(u), 'w.day>=?', 'w.day<=?'],
    a = [from, to];
  if (projectId) cond.push(`i.project_id=${Number(projectId)}`);
  if (userId) cond.push(`w.user_id=${Number(userId)}`);
  if (teamId) cond.push(`w.user_id IN (SELECT user_id FROM team_members WHERE team_id=${Number(teamId)})`);
  const rows = all(
    `SELECT w.id, w.user_id userId, w.day, w.minutes, w.note, i.key, i.summary, i.id itemId, i.project_id projectId, i.type_id typeId FROM worklogs w JOIN items i ON i.id=w.item_id WHERE ${cond.join(' AND ')} ORDER BY w.day, w.id`,
    ...a,
  );
  const est = projectId
    ? all(
        `SELECT i.id, i.key, i.summary, i.type_id typeId, i.status_id statusId, i.assignee_id assigneeId, i.estimate, i.spent, i.remaining FROM items i JOIN types t ON t.id=i.type_id WHERE i.project_id=? AND t.level<=0 AND (i.spent>0 OR i.estimate>0) AND i.archived_at IS NULL AND ${visibleSql(u)} ORDER BY i.updated_at DESC LIMIT 200`,
        Number(projectId),
      )
    : [];
  return { from, to, days: range(from, to), rows, estimates: est };
}

// ---- code to customers
export function delivery(u, projectId, { from, to = today() }) {
  const p = need(u, projectId, 'view');
  from ||= addDays(to, -83);
  const weeks = uniq(range(from, to).map((d) => bucket(d, 'week')));
  const prs = prTimes(u, p.id, startOf(from)),
    dep = deploysOf(u, p.id, startOf(from)).filter((d) => d.data.env === 'production');
  const h = (a, b) => Math.max(0, Date.parse(b) - Date.parse(a)) / 36e5;
  const merged = prs.filter((x) => x.data.mergedAt),
    reviewed = prs.filter((x) => x.data.firstReviewAt && x.data.openedAt);
  const wk = (iso) => bucket(dayOf(iso), 'week');
  const rows = weeks.map((w) => {
    const m = merged.filter((x) => wk(x.data.mergedAt) === w),
      r = reviewed.filter((x) => wk(x.data.firstReviewAt) === w),
      d = dep.filter((x) => wk(x.at) === w);
    return {
      week: w,
      merge: round(median(m.map((x) => h(x.data.openedAt, x.data.mergedAt)))),
      review: round(median(r.map((x) => h(x.data.openedAt, x.data.firstReviewAt)))),
      merged: m.length,
      ok: d.filter((x) => x.state === 'success').length,
      failed: d.filter((x) => x.state === 'failed').length,
    };
  });
  return {
    rows,
    stats: {
      merged: merged.length,
      merge: round(median(merged.map((x) => h(x.data.openedAt, x.data.mergedAt)))),
      review: round(median(reviewed.map((x) => h(x.data.openedAt, x.data.firstReviewAt)))),
      deploys: dep.length,
      perWeek: round(dep.length / Math.max(1, weeks.length)),
      failRate: dep.length ? Math.round((dep.filter((x) => x.state === 'failed').length / dep.length) * 100) : null,
    },
    slow: prs
      .filter((x) => ['open', 'draft'].includes(x.state))
      .map((x) => ({ ref: x.ref, title: x.title, url: x.url, author: x.author, hours: round(h(x.data.openedAt, now())) }))
      .sort((a, b) => b.hours - a.hours)
      .slice(0, 10),
  };
}

// ---- counting by any field, for dashboards and the summary page
const GROUP = {
  status: ['i.status_id', 'statuses'],
  type: ['i.type_id', 'types'],
  assignee: ['i.assignee_id', 'users'],
  reporter: ['i.reporter_id', 'users'],
  priority: ['i.priority', null],
  project: ['i.project_id', 'projects'],
  team: ['i.team_id', 'teams'],
  sprint: ['i.sprint_id', 'sprints'],
  category: ['s.cat', null],
  resolution: ['i.resolution', null],
  label: ['x.label', null, 'LEFT JOIN item_labels x ON x.item_id=i.id'],
  component: ['x.component_id', 'components', 'LEFT JOIN item_components x ON x.item_id=i.id'],
  release: ['x.version_id', 'versions', "LEFT JOIN item_versions x ON x.item_id=i.id AND x.kind='fix'"],
  epic: ['i.parent_id', 'items'],
};
function groupOf(f, alias = '') {
  if (/^field:\d+$/.test(f)) return [`json_extract(i.fields,'$."${f.slice(6)}"')`, null, ''];
  const g = GROUP[f];
  if (!g) throw bad('bad_field');
  return [g[0].replace(/^x\./, `x${alias}.`), g[1], (g[2] || '').replace(/\bx\b/g, `x${alias}`)];
}
/** Statuses, types and so on with the same name in different projects count as one. */
const labelOf = (f, table, k) =>
  k == null
    ? null
    : table === 'items'
      ? (() => {
          const r = get('SELECT key, summary FROM items WHERE id=?', k);
          return r ? `${r.key} ${r.summary}` : null;
        })()
      : table
        ? (get(`SELECT name FROM ${table} WHERE id=?`, k)?.name ?? null)
        : f === 'priority'
          ? items.PRIORITIES[k - 1]
          : String(k);
export function breakdown(u, { jql, field, projectId, sum }) {
  const [col, table, join] = groupOf(field),
    [w, a] = scopeSql(u, projectId, jql);
  const rows = all(
    `SELECT ${col} k, count(*) n, round(sum(COALESCE(i.points,0)),1) p FROM items i JOIN statuses s ON s.id=i.status_id ${join} WHERE ${w} GROUP BY 1`,
    ...a,
  );
  const out = new Map();
  for (const r of rows) {
    const name = labelOf(field, table, r.k),
      id = field === 'assignee' || field === 'reporter' ? r.k : name;
    const e = out.get(id) || {
      key: r.k,
      name,
      n: 0,
      points: 0,
      cat: field === 'status' ? val('SELECT cat FROM statuses WHERE id=?', r.k) : undefined,
      color: field === 'type' ? val('SELECT color FROM types WHERE id=?', r.k) : undefined,
    };
    e.n += r.n;
    e.points = round(e.points + r.p);
    out.set(id, e);
  }
  const l = [...out.values()];
  const by = sum === 'points' ? 'points' : 'n';
  return {
    field,
    rows:
      field === 'priority'
        ? l.sort((x, y) => x.key - y.key)
        : l.sort((x, y) => (x.name === null) - (y.name === null) || y[by] - x[by] || String(x.name).localeCompare(String(y.name))),
    total: val(`SELECT count(*) FROM items i JOIN statuses s ON s.id=i.status_id WHERE ${w}`, ...a),
  };
}
export function table2(u, { jql, rows: rf, cols: cf, projectId }) {
  const [c1, t1, j1] = groupOf(rf, 1),
    [c2, t2, j2] = groupOf(cf, 2),
    [w, a] = scopeSql(u, projectId, jql);
  const d = all(
    `SELECT ${c1} r, ${c2} c, count(*) n FROM items i JOIN statuses s ON s.id=i.status_id ${j1} ${j2} WHERE ${w} GROUP BY 1,2`,
    ...a,
  ).map((x) => ({ r: labelOf(rf, t1, x.r), c: labelOf(cf, t2, x.c), n: x.n }));
  const tot = (k) => {
    const m = new Map();
    d.forEach((x) => m.set(x[k], (m.get(x[k]) || 0) + x.n));
    return [...m].sort((x, y) => (x[0] === null) - (y[0] === null) || y[1] - x[1] || String(x[0]).localeCompare(String(y[0]))).slice(0, 30);
  };
  const R = tot('r'),
    C = tot('c');
  return {
    rows: R.map(([name, total]) => ({
      name,
      total,
      n: C.map(([c]) => d.filter((x) => x.r === name && x.c === c).reduce((s, x) => s + x.n, 0)),
    })),
    cols: C.map(([name, total]) => ({ name, total })),
  };
}

// ---- the sprint room: is the sprint going to make it, and what needs a person now?
export function room(u, projectId) {
  const p = need(u, projectId, 'view'),
    t = today();
  const active = all("SELECT * FROM sprints WHERE project_id=? AND state='active' ORDER BY end_date", p.id)[0];
  const v = velocity(u, p.id, 6);
  const list = items
    .search(u, active ? `sprint = ${active.id} AND project = ${p.key}` : `project = ${p.key} AND statusCategory = "In Progress"`, {
      limit: 500,
    })
    .items.filter((i) => get('SELECT level FROM types WHERE id=?', i.typeId).level === 0);
  const cats = catOf(),
    size = (i) => (p.estimate === 'time' ? i.estimate : i.points) || 0,
    sum = (l) => round(l.reduce((n, i) => n + size(i), 0));
  const daysIn = (i) => Math.floor((Date.now() - Date.parse(i.statusAt)) / 864e5);
  const need1 = [];
  const add = (i, why, x) => need1.push({ id: i.id, key: i.key, summary: i.summary, assigneeId: i.assigneeId, typeId: i.typeId, why, x });
  for (const i of list) {
    if (cats.get(i.statusId) === 'done') continue;
    if (i.approval) add(i, 'approval', i.approval.approvers);
    else if (i.blockedBy.length) add(i, 'blocked', i.blockedBy);
    else if (i.flagged) add(i, 'flagged');
    else if (i.pr?.state === 'open' && Date.now() - Date.parse(i.statusAt) > 864e5 * 1.5) add(i, 'review', daysIn(i));
    else if (cats.get(i.statusId) === 'prog' && daysIn(i) >= 4) add(i, 'stuck', daysIn(i));
    else if (!i.assigneeId) add(i, 'nobody');
    else if (active && !size(i)) add(i, 'estimate');
  }
  const order = ['approval', 'blocked', 'flagged', 'review', 'stuck', 'nobody', 'estimate'];
  need1.sort((a, b) => order.indexOf(a.why) - order.indexOf(b.why));
  const people = new Map();
  for (const i of list) {
    const r = people.get(i.assigneeId) || { userId: i.assigneeId, todo: 0, prog: 0, done: 0, items: 0 };
    r[cats.get(i.statusId)] += size(i);
    if (cats.get(i.statusId) !== 'done') r.items++;
    people.set(i.assigneeId, r);
  }
  let s = null;
  if (active) {
    const r = sprintReport(u, active.id),
      days = range(active.start_date, active.end_date).filter(isWorkday),
      past = days.filter((d) => d < t).length,
      today1 = days.includes(t),
      left = days.filter((d) => d >= t).length;
    const done = r.completed,
      total = r.days.filter((d) => d.scope !== undefined).at(-1)?.scope ?? r.committed,
      pace = v.perDay ?? (past ? done / past : null),
      reach = pace == null ? null : round(Math.min(total, done + pace * left));
    const share = total ? (total - (reach ?? total)) / total : 0;
    s = {
      ...r.sprint,
      days: days.length,
      day: Math.min(days.length, past + (today1 ? 1 : 0)),
      left,
      over: t > active.end_date,
      total,
      done,
      prog: sum(list.filter((i) => cats.get(i.statusId) === 'prog')),
      todo: sum(list.filter((i) => cats.get(i.statusId) === 'todo')),
      pace: round(pace, 2),
      reach,
      risk: pace == null ? null : share <= 0.05 ? 'ok' : share <= 0.25 ? 'watch' : 'late',
      added: r.lists.added.length,
      series: r.days,
      committed: r.committed,
    };
  }
  return {
    unit: p.estimate,
    sprint: s,
    velocity: v.average,
    needs: need1.slice(0, 12),
    needsTotal: need1.length,
    people: [...people.values()]
      .map((r) => ({ ...r, todo: round(r.todo), prog: round(r.prog), done: round(r.done) }))
      .sort((a, b) => b.todo + b.prog + b.done - a.todo - a.prog - a.done),
  };
}
export function activity(u, { projectId, userId, limit = 40, before }) {
  const w = [visibleSql(u), "h.field NOT IN ('sprint','remaining','created') OR h.field='created'"];
  const rows = all(
    `SELECT h.id, h.at, h.user_id userId, h.field, h.from_text a, h.to_text b, h.via, i.id itemId, i.key, i.summary, i.type_id typeId, i.project_id projectId FROM history h JOIN items i ON i.id=h.item_id WHERE ${w[0]} AND (${w[1]}) ${projectId ? `AND i.project_id=${Number(projectId)}` : ''} ${userId ? `AND h.user_id=${Number(userId)}` : ''} ${before ? `AND h.id<${Number(before)}` : ''} ORDER BY h.id DESC LIMIT ?`,
    Math.min(200, Number(limit)),
  );
  const c = before
    ? []
    : all(
        `SELECT c.id, c.created_at at, c.user_id userId, c.author, c.body, i.id itemId, i.key, i.summary, i.type_id typeId, i.project_id projectId FROM comments c JOIN items i ON i.id=c.item_id WHERE ${visibleSql(u)} ${u.role === 'guest' ? 'AND c.team_only=0' : ''} ${projectId ? `AND i.project_id=${Number(projectId)}` : ''} ${userId ? `AND c.user_id=${Number(userId)}` : ''} ORDER BY c.id DESC LIMIT 20`,
      ).map((x) => ({
        ...x,
        id: `c${x.id}`,
        field: 'comment',
        b: x.body
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/g, ' ')
          .trim()
          .slice(0, 160),
        body: undefined,
      }));
  return [...rows, ...c].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, limit);
}
/** What each person got done since the last working day began, for the daily stand-up. Work belongs to who it is given to, whoever moved the card. */
export function standup(u, projectId) {
  const p = need(u, projectId, 'edit'),
    cats = catOf(),
    people = {},
    of = (id) => (people[id] ||= { done: [], moved: [], comments: 0, minutes: 0 });
  let day = addDays(today(), -1);
  for (let n = 0; n < 14 && !isWorkday(day); n++) day = addDays(day, -1);
  const since = startOf(day),
    seen = `i.project_id=${p.id} AND i.archived_at IS NULL AND ${visibleSql(u)}`,
    m = new Map();
  for (const r of all(
    `SELECT i.id, i.key, i.summary, i.type_id typeId, i.assignee_id a, h.user_id who, h.from_val f, h.to_val t FROM history h JOIN items i ON i.id=h.item_id JOIN types y ON y.id=i.type_id WHERE h.field='status' AND h.at>=? AND y.level<=0 AND ${seen} ORDER BY h.id`,
    since,
  )) {
    const x = m.get(r.id);
    if (x) Object.assign(x, { t: r.t, who: r.who });
    else m.set(r.id, r);
  }
  for (const { a, who, f, t, ...i } of m.values()) {
    if (!(a ?? who) || f === t) continue;
    if (cats.get(Number(t)) !== 'done') of(a ?? who).moved.push({ ...i, from: Number(f), to: Number(t) });
    else if (cats.get(Number(f)) !== 'done') of(a ?? who).done.push(i);
  }
  for (const r of all(
    `SELECT c.user_id who, count(*) n FROM comments c JOIN items i ON i.id=c.item_id WHERE c.user_id IS NOT NULL AND c.created_at>=? AND ${seen} GROUP BY c.user_id`,
    since,
  ))
    of(r.who).comments = r.n;
  for (const r of all(
    `SELECT w.user_id who, sum(w.minutes) n FROM worklogs w JOIN items i ON i.id=w.item_id WHERE w.user_id IS NOT NULL AND w.day>=? AND ${seen} GROUP BY w.user_id`,
    day,
  ))
    of(r.who).minutes = r.n;
  return { since: day, people };
}
const wordsOf = (title) =>
  uniq(
    items
      .norm(title)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((x) => x.length > 2),
  );
/** How much two titles say the same, from 0 to 1. */
export function overlap(a, b) {
  const x = wordsOf(a),
    y = wordsOf(b);
  if (!x.length || !y.length) return 0;
  const same = x.filter((w) => y.some((z) => z === w || (w.length > 4 && (z.startsWith(w) || (w.startsWith(z) && z.length > 4))))).length;
  return same / Math.max(x.length, y.length);
}
/** What a new item might be a copy of: titles that share most of their words. */
export function alike(u, projectId, title) {
  const words = wordsOf(title);
  if (words.length < 2) return [];
  return all(
    `SELECT i.id, i.key, i.summary, i.type_id typeId, i.status_id statusId FROM items i WHERE i.project_id=? AND i.archived_at IS NULL AND ${visibleSql(u)} AND (${words.map(() => 'norm(i.summary) LIKE ?').join(' OR ')}) LIMIT 400`,
    projectId,
    ...words.map((w) => `%${w}%`),
  )
    .map((r) => ({ ...r, score: overlap(title, r.summary) }))
    .filter((r) => r.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
}
/** Points people here gave to items like this one. */
export function guessPoints(u, projectId, title) {
  const near = alike(u, projectId, title)
    .map((r) => get('SELECT points FROM items WHERE id=?', r.id).points)
    .filter((x) => x != null);
  return near.length >= 1 ? { points: median(near), from: near.length } : null;
}
