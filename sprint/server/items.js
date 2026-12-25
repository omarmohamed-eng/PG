// Items: everything that can happen to one, with permission checks, history, notifications and events.
import fs from 'node:fs';
import path from 'node:path';
import { all, dataDir, get, insert, J, run, tx, update, val, rekey } from './db.js';
import { can, isAdmin, need, project, roleIn, seeItem, visibleSql } from './access.js';
import { emit, poke, touched } from './bus.js';
import {
  bad,
  boxes,
  cleanHtml,
  counted,
  day,
  denied,
  line,
  mentions,
  minutes,
  missing,
  norm,
  now,
  num,
  plain,
  setBoxes,
  tick,
  today,
  uniq,
} from './util.js';
import { compile, LINKS } from './jql.js';

export const PRIORITIES = ['Highest', 'High', 'Medium', 'Low', 'Lowest'];
export const RESOLUTIONS = ['Done', "Won't do", 'Duplicate', 'Cannot reproduce'];
const inIds = (col) => `${col} IN (SELECT value FROM json_each(?))`;
const group = (rows, key = 'item_id') => {
  const m = new Map();
  for (const r of rows) {
    if (!m.has(r[key])) m.set(r[key], []);
    m.get(r[key]).push(r);
  }
  return m;
};

// ---- reading
export function light(rows) {
  if (!rows.length) return [];
  const ids = JSON.stringify(rows.map((r) => r.id));
  const labels = group(all(`SELECT * FROM item_labels WHERE ${inIds('item_id')} ORDER BY label`, ids)),
    comps = group(all(`SELECT * FROM item_components WHERE ${inIds('item_id')}`, ids)),
    vers = group(all(`SELECT * FROM item_versions WHERE ${inIds('item_id')}`, ids));
  const cc = group(all(`SELECT item_id, count(*) n FROM comments WHERE ${inIds('item_id')} GROUP BY item_id`, ids)),
    fc = group(all(`SELECT item_id, count(*) n FROM files WHERE ${inIds('item_id')} GROUP BY item_id`, ids));
  const kids = group(
    all(
      `SELECT i.parent_id item_id, count(*) n, sum(s.cat='done') d, sum(COALESCE(i.points,0)) p, sum(CASE WHEN s.cat='done' THEN COALESCE(i.points,0) ELSE 0 END) pd, sum(s.cat='prog') w FROM items i JOIN statuses s ON s.id=i.status_id WHERE ${inIds('i.parent_id')} AND i.archived_at IS NULL GROUP BY i.parent_id`,
      ids,
    ),
  );
  const block = group(
    all(
      `SELECT l.to_id item_id, b.key, b.id FROM links l JOIN items b ON b.id=l.from_id JOIN statuses s ON s.id=b.status_id WHERE l.kind='blocks' AND ${inIds('l.to_id')} AND s.cat<>'done' AND b.archived_at IS NULL`,
      ids,
    ),
  );
  const blocks = group(all(`SELECT from_id item_id, to_id FROM links WHERE kind='blocks' AND ${inIds('from_id')}`, ids));
  const dev = group(
    all(
      `SELECT x.item_id, d.kind, d.ref, d.title, d.state, d.url, d.data, d.at FROM dev_items x JOIN dev d ON d.id=x.dev_id WHERE ${inIds('x.item_id')} AND d.kind IN ('pr','branch','build') ORDER BY d.at`,
      ids,
    ),
  );
  const appr = group(all(`SELECT item_id, id, need, approvers FROM approvals WHERE state='pending' AND ${inIds('item_id')}`, ids));
  const tests = group(
    all(
      `SELECT x.item_id, count(*) n, sum(COALESCE(t.last='pass',0)) pass, sum(COALESCE(t.last IN ('fail','blocked'),0)) fail FROM checked x JOIN tests t ON t.id=x.test_id WHERE ${inIds('x.item_id')} AND t.archived_at IS NULL GROUP BY x.item_id`,
      ids,
    ),
  );
  return rows.map((r) => {
    const v = vers.get(r.id) || [],
      k = kids.get(r.id)?.[0],
      d = dev.get(r.id) || [],
      q = tests.get(r.id)?.[0],
      pr = d.filter((x) => x.kind === 'pr'),
      open = pr.filter((x) => x.state === 'open' || x.state === 'draft');
    const p = open.at(-1) || pr.at(-1);
    return {
      id: r.id,
      key: r.key,
      num: r.num,
      projectId: r.project_id,
      typeId: r.type_id,
      parentId: r.parent_id,
      summary: r.summary,
      statusId: r.status_id,
      priority: r.priority,
      assigneeId: r.assignee_id,
      reporterId: r.reporter_id,
      sprintId: r.sprint_id,
      points: r.points,
      estimate: r.estimate,
      remaining: r.remaining,
      spent: r.spent,
      start: r.start_date,
      due: r.due_date,
      rank: r.rank,
      resolution: r.resolution,
      resolvedAt: r.resolved_at,
      teamId: r.team_id,
      securityId: r.security_id,
      flagged: !!r.flagged,
      color: r.color,
      labels: (labels.get(r.id) || []).map((x) => x.label),
      components: (comps.get(r.id) || []).map((x) => x.component_id),
      releases: v.filter((x) => x.kind === 'fix').map((x) => x.version_id),
      affects: v.filter((x) => x.kind === 'affects').map((x) => x.version_id),
      fields: J(r.fields, {}),
      boxes: r.boxes ? { n: r.boxes, done: r.ticked } : null,
      comments: cc.get(r.id)?.[0].n || 0,
      files: fc.get(r.id)?.[0].n || 0,
      kids: k ? { n: k.n, done: k.d, prog: k.w, points: k.p, pointsDone: k.pd } : null,
      blockedBy: (block.get(r.id) || []).map((x) => x.key),
      blockedIds: (block.get(r.id) || []).map((x) => x.id),
      blocks: (blocks.get(r.id) || []).map((x) => x.to_id),
      branch: d.some((x) => x.kind === 'branch'),
      pr: p
        ? {
            num: p.ref,
            state: p.state,
            url: p.url,
            title: p.title,
            checks: J(p.data, {}).checks || null,
            reviews: J(p.data, {}).approvals || 0,
            at: p.at,
          }
        : null,
      tests: q ? { n: q.n, pass: q.pass, fail: q.fail } : null,
      approval: appr.has(r.id) ? { need: appr.get(r.id)[0].need, approvers: J(appr.get(r.id)[0].approvers, []) } : null,
      statusAt: r.status_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      archivedAt: r.archived_at,
    };
  });
}
/** What a search finds for a person. `open` leaves out what only some people may see. */
export function search(user, jql, { limit = 100, offset = 0, idsOnly = false, open = false } = {}) {
  const c = compile(jql, user);
  const from = `FROM items i JOIN statuses s ON s.id=i.status_id WHERE ${visibleSql(user)} AND ${c.sql}${open ? ' AND i.security_id IS NULL' : ''}`;
  const total = val(`SELECT count(*) ${from}`, ...c.args);
  if (idsOnly) return { total, ids: all(`SELECT i.id ${from} ORDER BY ${c.order} LIMIT 10000`, ...c.args).map((r) => r.id) };
  return { total, items: light(all(`SELECT i.* ${from} ORDER BY ${c.order} LIMIT ? OFFSET ?`, ...c.args, Math.min(limit, 5000), offset)) };
}
export const byIds = (user, ids) =>
  light(all(`SELECT i.* FROM items i WHERE ${inIds('i.id')} AND ${visibleSql(user)}`, JSON.stringify(ids)));
/** What a project's pages keep in memory: open work, and anything finished lately or in a running sprint. */
export const projectItems = (user, projectId) =>
  light(
    all(
      `SELECT i.* FROM items i JOIN statuses s ON s.id=i.status_id LEFT JOIN sprints sp ON sp.id=i.sprint_id JOIN types t ON t.id=i.type_id
  WHERE i.project_id=? AND i.archived_at IS NULL AND ${visibleSql(user)} AND (s.cat<>'done' OR t.level>0 OR sp.state='active' OR i.resolved_at>? OR i.parent_id IN (SELECT id FROM items WHERE project_id=? AND resolved_at IS NULL)) ORDER BY i.rank, i.id`,
      projectId,
      new Date(Date.now() - 60 * 864e5).toISOString(),
      projectId,
    ),
  );

export function full(user, key) {
  const i = seeItem(user, key),
    base = light([i])[0],
    p = project(i.project_id);
  const links = all(
    `SELECT l.id, l.kind, l.from_id, i.id iid FROM links l JOIN items i ON i.id=CASE WHEN l.from_id=? THEN l.to_id ELSE l.from_id END WHERE (l.from_id=? OR l.to_id=?) AND ${visibleSql(user)}`,
    i.id,
    i.id,
    i.id,
  );
  const rel = new Map(byIds(user, uniq([...links.map((l) => l.iid), i.parent_id].filter(Boolean))).map((x) => [x.id, x]));
  run(
    'INSERT INTO visits (user_id,kind,ref_id,at) VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET at=excluded.at',
    user.id,
    'item',
    i.id,
    now(),
  );
  const parents = [];
  let up = i.parent_id;
  while (up && parents.length < 6) {
    const x = byIds(user, [up])[0];
    if (!x) break;
    parents.unshift(x);
    up = x.parentId;
  }
  return {
    ...base,
    description: i.description,
    createdBy: i.created_by,
    source: i.source,
    role: roleIn(user, p),
    can: Object.fromEntries(['comment', 'edit', 'move', 'assign', 'log', 'remove', 'create', 'manage'].map((a) => [a, can(user, p, a)])),
    parents,
    children: light(
      all(`SELECT i.* FROM items i WHERE i.parent_id=? AND i.archived_at IS NULL AND ${visibleSql(user)} ORDER BY i.rank, i.id`, i.id),
    ),
    boxTexts: i.boxes ? boxes(i.description).map((b) => b.text) : [],
    linkList: links.map((l) => ({ id: l.id, kind: l.kind, out: l.from_id === i.id, item: rel.get(l.iid) })).filter((l) => l.item),
    webLinks: all('SELECT id, title, url FROM web_links WHERE item_id=?', i.id),
    fileList: all('SELECT id, name, mime, size, user_id userId, created_at at FROM files WHERE item_id=? ORDER BY id', i.id),
    commentList: all(
      'SELECT id, user_id userId, author, body, team_only teamOnly, reactions, created_at at, edited_at editedAt FROM comments WHERE item_id=? ORDER BY id',
      i.id,
    )
      .filter((c) => !c.teamOnly || user.role !== 'guest')
      .map((c) => ({ ...c, teamOnly: !!c.teamOnly, reactions: J(c.reactions, {}) })),
    history: all(
      'SELECT id, user_id userId, at, field, from_text a, to_text b, via FROM history WHERE item_id=? ORDER BY id DESC LIMIT 300',
      i.id,
    ),
    worklogs: all(
      'SELECT id, user_id userId, minutes, day, note, created_at at FROM worklogs WHERE item_id=? ORDER BY day DESC, id DESC',
      i.id,
    ),
    dev: all(
      'SELECT d.id, d.kind, d.ref, d.title, d.url, d.state, d.author, d.data, d.at, r.name repo FROM dev_items x JOIN dev d ON d.id=x.dev_id JOIN repos r ON r.id=d.repo_id WHERE x.item_id=? ORDER BY d.at DESC LIMIT 200',
      i.id,
    ).map((d) => ({ ...d, data: J(d.data, {}) })),
    watchers: all('SELECT user_id FROM watchers WHERE item_id=?', i.id).map((x) => x.user_id),
    votes: all('SELECT user_id FROM votes WHERE item_id=?', i.id).map((x) => x.user_id),
    goals: all('SELECT g.id, g.name, g.status FROM goal_items x JOIN goals g ON g.id=x.goal_id WHERE x.item_id=?', i.id),
    approvals: all('SELECT * FROM approvals WHERE item_id=? ORDER BY id DESC LIMIT 10', i.id).map((a) => ({
      id: a.id,
      statusId: a.status_id,
      need: a.need,
      state: a.state,
      approvers: J(a.approvers, []),
      at: a.created_at,
      votes: all('SELECT user_id userId, vote, note, at FROM approval_votes WHERE approval_id=?', a.id),
    })),
    // The tests that speak for it, each with a running round where it still waits, and for a bug the round it came from.
    testList: all(
      `SELECT t.num, t.name, t.folder, t.last, t.last_at lastAt,
        (SELECT o.id FROM round_tests r JOIN rounds o ON o.id=r.round_id WHERE r.test_id=t.id AND r.result IS NULL AND o.closed_at IS NULL ORDER BY o.id DESC LIMIT 1) roundId,
        f.id foundIn, f.name found, EXISTS (SELECT 1 FROM test_items c WHERE c.test_id=t.id AND c.item_id=x.item_id) covers
      FROM checked x JOIN tests t ON t.id=x.test_id
        LEFT JOIN rounds f ON f.id=(SELECT max(r.round_id) FROM round_bugs b JOIN round_tests r ON r.id=b.run_id WHERE b.item_id=x.item_id AND r.test_id=t.id)
      WHERE x.item_id=? AND t.archived_at IS NULL ORDER BY t.num`,
      i.id,
    ),
    transitions: transitionsFor(user, i).map((t) => ({ id: t.id, name: t.name, to: t.to, need: t.rules?.require || [] })),
    pastSprints: all(
      "SELECT s.id, s.name FROM item_sprints x JOIN sprints s ON s.id=x.sprint_id WHERE x.item_id=? AND s.state='closed' ORDER BY s.id",
      i.id,
    ),
  };
}

// ---- helpers for writing
export const flowOf = (projectId, typeId) => {
  const w = all('SELECT * FROM workflows WHERE project_id=? ORDER BY id', projectId);
  const hit = w.find((x) => J(x.types, []).includes(typeId)) || w.find((x) => !J(x.types, []).length) || w[0];
  return { id: hit.id, name: hit.name, ...J(hit.doc, {}) };
};
const status = (id) => get('SELECT * FROM statuses WHERE id=?', id);
const typeOf = (id) => get('SELECT * FROM types WHERE id=?', id);
const nameOf = (table, id) => (id ? (get(`SELECT name FROM ${table} WHERE id=?`, id)?.name ?? null) : null);
export function log(ctx, itemId, field, a, b, at_, bt) {
  insert('history', {
    item_id: itemId,
    user_id: ctx.user?.id ?? null,
    at: ctx.at || now(),
    field,
    from_val: a == null ? null : String(a),
    to_val: b == null ? null : String(b),
    from_text: at_ ?? (a == null ? null : String(a)),
    to_text: bt ?? (b == null ? null : String(b)),
    via: ctx.via && ctx.via !== 'user' ? ctx.via : null,
  });
}
export function refreshSearch(id) {
  const i = get('SELECT key, summary, description FROM items WHERE id=?', id);
  if (!i) return;
  update('items', id, {
    search: norm(
      [
        i.key,
        i.summary,
        plain(i.description),
        all('SELECT label FROM item_labels WHERE item_id=?', id)
          .map((x) => x.label)
          .join(' '),
        all('SELECT body FROM comments WHERE item_id=?', id)
          .map((x) => plain(x.body))
          .join(' '),
      ].join(' '),
    ).slice(0, 60000),
  });
}
const watch = (itemId, userId) => userId && run('INSERT OR IGNORE INTO watchers (item_id,user_id) VALUES (?,?)', itemId, userId);
export function notify(ctx, userIds, kind, itemId, data = {}) {
  for (const id of uniq(userIds)) {
    if (!id || (id === ctx.user?.id && ctx.via !== 'automation')) continue;
    const u = get('SELECT * FROM users WHERE id=? AND active=1', id);
    if (!u) continue;
    if (J(u.prefs, {}).notify?.[kind] === false) continue;
    if (itemId && !get(`SELECT 1 FROM items i WHERE i.id=? AND ${visibleSql(u)}`, itemId)) continue;
    insert('notifications', {
      user_id: id,
      kind,
      item_id: itemId,
      actor_id: ctx.via === 'automation' ? null : ctx.user?.id,
      data,
      at: ctx.at || now(),
    });
    poke(id);
  }
}
const watchersOf = (id) => all('SELECT user_id FROM watchers WHERE item_id=?', id).map((x) => x.user_id);
const fire = (ctx, type, item, more = {}) => {
  if (!ctx.silent)
    emit({
      type,
      itemId: item?.id,
      projectId: item?.project_id,
      userId: ctx.user?.id ?? null,
      via: ctx.via || 'user',
      chain: ctx.chain || [],
      ...more,
    });
};
const inProject = (table, id, projectId, code) => {
  if (id == null) return null;
  const r = get(`SELECT * FROM ${table} WHERE id=? AND project_id=?`, id, projectId);
  if (!r) throw bad(code);
  return r;
};
const person = (id) => {
  if (id == null) return null;
  const u = get('SELECT * FROM users WHERE id=? AND active=1', id);
  if (!u) throw bad('no_person');
  return u;
};

function checkParent(item, type, parentId) {
  if (parentId == null) {
    if (type.level < 0) throw bad('subtask_needs_parent');
    return null;
  }
  const p = get('SELECT i.*, t.level FROM items i JOIN types t ON t.id=i.type_id WHERE i.id=?', parentId);
  if (!p) throw bad('no_parent');
  if (p.level <= type.level || (type.level < 0 && p.level !== 0)) throw bad('wrong_parent_level');
  if (type.level < 0 && item && p.project_id !== item.project_id) throw bad('subtask_same_project');
  for (let up = p, n = 0; up && n < 20; up = up.parent_id && get('SELECT id, parent_id FROM items WHERE id=?', up.parent_id), n++)
    if (item && up.id === item.id) throw bad('parent_loop');
  return p;
}
function checkField(f, v) {
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return null;
  const opts = J(f.options, []);
  if (f.kind === 'number') return num(v);
  if (f.kind === 'date') return day(v);
  if (f.kind === 'yes') return v ? 1 : 0;
  if (f.kind === 'user') return person(num(v)).id;
  if (f.kind === 'select') {
    if (!opts.includes(v)) throw bad('bad_option', { field: f.name });
    return v;
  }
  if (f.kind === 'multi') {
    const l = [].concat(v);
    if (l.some((x) => !opts.includes(x))) throw bad('bad_option', { field: f.name });
    return l;
  }
  if (f.kind === 'url' && !/^https?:\/\/\S+$/i.test(v)) throw bad('bad_url', { field: f.name });
  return String(v).slice(0, 5000);
}
const fieldsFor = (projectId, typeId) =>
  all('SELECT * FROM fields WHERE project_id=? OR project_id IS NULL', projectId).filter((f) => {
    const t = J(f.types, []);
    return !t.length || t.includes(typeId);
  });

// ---- create
export function create(ctx, input) {
  return tx(() => {
    const p = need(ctx.user, Number(input.projectId), 'create');
    const type = inProject(
      'types',
      Number(input.typeId) || val('SELECT id FROM types WHERE project_id=? AND level=0 ORDER BY sort LIMIT 1', p.id),
      p.id,
      'no_type',
    );
    const summary = line(input.summary, 255);
    if (!summary) throw bad('summary_needed');
    const parent = checkParent(null, type, input.parentId ?? null);
    if (type.level < 0 && parent.project_id !== p.id) throw bad('subtask_same_project');
    const flow = flowOf(p.id, type.id);
    let st = flow.start;
    if (input.statusId && flow.statuses.some((s) => s.id === Number(input.statusId))) st = Number(input.statusId);
    const fields = {};
    const defs = fieldsFor(p.id, type.id);
    for (const f of defs) {
      const v = checkField(f, input.fields?.[f.id]);
      if (v !== null) fields[f.id] = v;
      else if (f.required && !ctx.loose) throw bad('field_needed', { field: f.name });
    }
    const comps = uniq((input.components || []).map(Number));
    comps.forEach((c) => inProject('components', c, p.id, 'no_component'));
    let assignee = input.assigneeId === undefined ? undefined : (person(input.assigneeId)?.id ?? null);
    if (assignee === undefined || (assignee === null && input.autoAssign)) {
      const c = comps.map((id) => get('SELECT * FROM components WHERE id=?', id)).find((x) => x.assign === 'lead' && x.lead_id);
      assignee = c ? c.lead_id : p.default_assignee === 'lead' ? p.lead_id : null;
    }
    const at = ctx.at || now(),
      n = p.seq + 1,
      s = status(st);
    if (input.sprintId) {
      const sp = inProject('sprints', Number(input.sprintId), p.id, 'no_sprint');
      if (sp.state === 'closed') throw bad('sprint_closed');
      if (type.level !== 0) throw bad('not_in_sprint');
    }
    const estimate = minutes(input.estimate),
      description = cleanHtml(input.description);
    const id = insert('items', {
      project_id: p.id,
      num: n,
      key: `${p.key}-${n}`,
      type_id: type.id,
      parent_id: parent?.id,
      summary,
      description,
      ...counted(description),
      status_id: st,
      priority: PRIORITIES[(input.priority || 3) - 1] ? Number(input.priority || 3) : 3,
      assignee_id: assignee,
      reporter_id: input.reporterId === null ? null : person(input.reporterId ?? ctx.user?.id)?.id,
      sprint_id: input.sprintId || null,
      points: num(input.points),
      estimate,
      remaining: estimate,
      start_date: day(input.start),
      due_date: day(input.due),
      rank: (val('SELECT max(rank) FROM items WHERE project_id=?', p.id) || 0) + 1024,
      resolution: s.cat === 'done' ? 'Done' : null,
      resolved_at: s.cat === 'done' ? at : null,
      team_id: input.teamId || (parent?.team_id ?? null),
      security_id: input.securityId ? inProject('security_levels', Number(input.securityId), p.id, 'no_level').id : null,
      color: input.color ?? (type.level > 0 ? n % 8 : null),
      fields,
      status_at: at,
      created_at: at,
      updated_at: at,
      created_by: ctx.user?.id,
      source: ctx.via && ctx.via !== 'user' ? ctx.via : null,
    });
    run('UPDATE projects SET seq=? WHERE id=?', n, p.id);
    for (const l of uniq((input.labels || []).map((x) => String(x).trim().replace(/\s+/g, '-').slice(0, 60)).filter(Boolean)))
      run('INSERT OR IGNORE INTO item_labels VALUES (?,?)', id, l);
    comps.forEach((c) => run('INSERT INTO item_components VALUES (?,?)', id, c));
    for (const [k, kind] of [
      ['releases', 'fix'],
      ['affects', 'affects'],
    ])
      for (const v of uniq((input[k] || []).map(Number))) {
        inProject('versions', v, p.id, 'no_release');
        run('INSERT INTO item_versions VALUES (?,?,?)', id, v, kind);
      }
    if (input.sprintId) run('INSERT INTO item_sprints VALUES (?,?)', id, input.sprintId);
    log(ctx, id, 'created', null, null);
    if (input.sprintId) log(ctx, id, 'sprint', null, input.sprintId, null, nameOf('sprints', input.sprintId));
    const it = get('SELECT * FROM items WHERE id=?', id);
    watch(id, it.reporter_id);
    watch(id, it.assignee_id);
    refreshSearch(id);
    claimFiles(ctx, id, it.description);
    const said = mentions(it.description).filter((m) => get('SELECT 1 FROM users WHERE id=?', m));
    said.forEach((m) => watch(id, m));
    if (!ctx.silent) {
      notify(ctx, said, 'mention', id, {});
      notify(
        ctx,
        [it.assignee_id].filter((x) => !said.includes(x)),
        'assigned',
        id,
        {},
      );
      openApproval(ctx, it);
      touched([id, it.parent_id].filter(Boolean), p.id);
    }
    fire(ctx, 'item.created', it, { formId: input.formId });
    return id;
  });
}
const claimFiles = (ctx, id, html) => {
  for (const m of String(html).matchAll(/\/api\/files\/(\d+)/g))
    run('UPDATE files SET item_id=? WHERE id=? AND item_id IS NULL AND user_id=?', id, Number(m[1]), ctx.user?.id);
};

// ---- change
const sameWords = (a, b) => setBoxes(a, () => false) === setBoxes(b, () => false);
const SIMPLE = {
  // column, how to clean the value, how to name it in history
  summary: [
    'summary',
    (v) => {
      const s = line(v, 255);
      if (!s) throw bad('summary_needed');
      return s;
    },
  ],
  description: ['description', cleanHtml, () => null],
  priority: [
    'priority',
    (v) => {
      if (!PRIORITIES[v - 1]) throw bad('bad_priority');
      return Number(v);
    },
    (v) => PRIORITIES[v - 1],
  ],
  assigneeId: ['assignee_id', (v) => person(v)?.id ?? null, (v) => nameOf('users', v), 'assignee'],
  reporterId: ['reporter_id', (v) => person(v)?.id ?? null, (v) => nameOf('users', v), 'reporter'],
  points: [
    'points',
    (v) => {
      const n = num(v);
      if (n !== null && (n < 0 || n > 1000)) throw bad('bad_number');
      return n;
    },
  ],
  estimate: ['estimate', minutes, null, 'time'],
  remaining: ['remaining', minutes],
  start: ['start_date', day],
  due: ['due_date', day],
  teamId: [
    'team_id',
    (v) =>
      v == null
        ? null
        : (get('SELECT id FROM teams WHERE id=?', v)?.id ??
          (() => {
            throw bad('no_team');
          })()),
    (v) => nameOf('teams', v),
    'team',
  ],
  flagged: ['flagged', (v) => (v ? 1 : 0), (v) => (v ? 'Yes' : 'No')],
  resolution: ['resolution', (v) => v || null],
  color: ['color', (v) => (v == null ? null : Number(v) % 8), () => null],
};
export function change(ctx, idOrRow, patch) {
  return tx(() => {
    const it =
      typeof idOrRow === 'object' ? idOrRow : ctx.user ? seeItem(ctx.user, idOrRow) : get('SELECT * FROM items WHERE id=?', idOrRow);
    const p = project(it.project_id);
    if (ctx.user) {
      const keys = Object.keys(patch);
      if (
        !(keys.length === 1 && keys[0] === 'assigneeId' ? can(ctx.user, p, 'assign') || can(ctx.user, p, 'edit') : can(ctx.user, p, 'edit'))
      )
        throw denied(p.archived_at ? 'archived' : 'no_permission');
    }
    if (patch.ticks) patch = { ...patch, description: tick(patch.description ?? it.description, patch.ticks) };
    const row = {},
      changes = [];
    const note = (field, a, b, x, y) => {
      log(ctx, it.id, field, a, b, x, y);
      changes.push({ field, from: a, to: b, fromText: x ?? a, toText: y ?? b });
    };
    if (patch.typeId !== undefined && Number(patch.typeId) !== it.type_id) {
      const t = inProject('types', Number(patch.typeId), p.id, 'no_type'),
        old = typeOf(it.type_id);
      if (t.level !== old.level && get('SELECT 1 FROM items WHERE parent_id=?', it.id)) throw bad('has_children');
      const parentId =
        patch.parentId !== undefined
          ? patch.parentId
          : t.level === old.level
            ? it.parent_id
            : (() => {
                try {
                  checkParent(it, t, it.parent_id);
                  return it.parent_id;
                } catch {
                  return null;
                }
              })();
      checkParent(it, t, parentId);
      row.type_id = t.id;
      if (parentId !== it.parent_id) patch = { ...patch, parentId };
      if (t.level !== 0 && it.sprint_id) patch = { ...patch, sprintId: null };
      note('type', it.type_id, t.id, old.name, t.name);
      const f = flowOf(p.id, t.id);
      if (!f.statuses.some((s) => s.id === it.status_id)) {
        const cat = status(it.status_id).cat;
        const next = f.statuses.map((s) => status(s.id)).find((s) => s.cat === cat) || status(f.start);
        row.status_id = next.id;
        row.status_at = now();
        note('status', it.status_id, next.id, status(it.status_id).name, next.name);
      }
    }
    for (const [k, [col, clean, show, name]] of Object.entries(SIMPLE)) {
      if (patch[k] === undefined) continue;
      const v = clean(patch[k]);
      if (v === it[col]) continue;
      row[col] = v;
      if (k === 'description') {
        Object.assign(row, counted(v));
        if (sameWords(v, it.description)) {
          const was = boxes(it.description);
          boxes(v).forEach((b, n) => b.on !== was[n].on && note('box', null, null, b.on ? null : b.text, b.on ? b.text : null));
          continue;
        }
      }
      note(
        name || k,
        k === 'description' ? null : it[col],
        k === 'description' ? null : v,
        show ? show(it[col]) : undefined,
        show ? show(v) : undefined,
      );
    }
    if (row.estimate !== undefined && (it.remaining == null || it.remaining === it.estimate)) row.remaining = row.estimate;
    if (
      (row.start_date ?? it.start_date) &&
      (row.due_date ?? it.due_date) &&
      (row.start_date !== undefined || row.due_date !== undefined) &&
      (row.start_date === undefined ? it.start_date : row.start_date) > (row.due_date === undefined ? it.due_date : row.due_date)
    )
      throw bad('start_after_due');
    if (patch.parentId !== undefined && (patch.parentId ?? null) !== it.parent_id) {
      const np = checkParent(it, typeOf(row.type_id ?? it.type_id), patch.parentId ?? null);
      row.parent_id = np?.id ?? null;
      note(
        'parent',
        it.parent_id,
        row.parent_id,
        it.parent_id ? get('SELECT key FROM items WHERE id=?', it.parent_id)?.key : null,
        np?.key ?? null,
      );
    }
    if (patch.sprintId !== undefined && (patch.sprintId ?? null) !== it.sprint_id) {
      const sp = patch.sprintId ? inProject('sprints', Number(patch.sprintId), p.id, 'no_sprint') : null;
      if (sp?.state === 'closed') throw bad('sprint_closed');
      if (sp && typeOf(row.type_id ?? it.type_id).level !== 0) throw bad('not_in_sprint');
      row.sprint_id = sp?.id ?? null;
      const prev = it.sprint_id && get('SELECT * FROM sprints WHERE id=?', it.sprint_id);
      if (prev && prev.state !== 'closed') run('DELETE FROM item_sprints WHERE item_id=? AND sprint_id=?', it.id, prev.id);
      if (sp) run('INSERT OR IGNORE INTO item_sprints VALUES (?,?)', it.id, sp.id);
      note('sprint', it.sprint_id, row.sprint_id, prev?.name ?? null, sp?.name ?? null);
    }
    if (patch.securityId !== undefined && (patch.securityId ?? null) !== it.security_id) {
      const l = inProject('security_levels', patch.securityId ?? null, p.id, 'no_level');
      row.security_id = l?.id ?? null;
      note('security', it.security_id, row.security_id, nameOf('security_levels', it.security_id), l?.name ?? null);
    }
    const set = (k, table, col, check, field, extra = '') => {
      if (patch[k] === undefined) return;
      const next = uniq((patch[k] || []).map(check)).filter((x) => x !== ''),
        cur = all(`SELECT ${col} v FROM ${table} WHERE item_id=? ${extra ? `AND kind='${extra}'` : ''}`, it.id).map((x) => x.v);
      const same = (a, b) => (typeof a === 'string' ? a.toLowerCase() === b.toLowerCase() : a === b);
      if (next.length === cur.length && next.every((x) => cur.some((y) => same(x, y)))) return;
      run(`DELETE FROM ${table} WHERE item_id=? ${extra ? `AND kind='${extra}'` : ''}`, it.id);
      for (const x of next)
        extra ? run(`INSERT INTO ${table} VALUES (?,?,?)`, it.id, x, extra) : run(`INSERT OR IGNORE INTO ${table} VALUES (?,?)`, it.id, x);
      const nm = (l) =>
        l.map((x) => (field === 'labels' ? x : nameOf(field === 'component' ? 'components' : 'versions', x))).join(', ') || null;
      note(field, cur.join(',') || null, next.join(',') || null, nm(cur), nm(next));
      row.updated_at = now();
    };
    set('labels', 'item_labels', 'label', (x) => String(x).trim().replace(/\s+/g, '-').slice(0, 60), 'labels');
    set('components', 'item_components', 'component_id', (x) => inProject('components', Number(x), p.id, 'no_component').id, 'component');
    set('releases', 'item_versions', 'version_id', (x) => inProject('versions', Number(x), p.id, 'no_release').id, 'release', 'fix');
    set('affects', 'item_versions', 'version_id', (x) => inProject('versions', Number(x), p.id, 'no_release').id, 'affects', 'affects');
    if (patch.fields) {
      const cur = J(it.fields, {}),
        defs = fieldsFor(p.id, row.type_id ?? it.type_id);
      let touchedField = false;
      for (const [fid, v] of Object.entries(patch.fields)) {
        const f = defs.find((x) => x.id === Number(fid));
        if (!f) throw bad('no_field');
        const c = checkField(f, v);
        if (JSON.stringify(c) === JSON.stringify(cur[fid] ?? null)) continue;
        if (c === null && f.required) throw bad('field_needed', { field: f.name });
        const show = (x) =>
          x == null ? null : f.kind === 'user' ? nameOf('users', x) : f.kind === 'yes' ? (x ? 'Yes' : 'No') : [].concat(x).join(', ');
        note(f.name, null, null, show(cur[fid]), show(c));
        if (c === null) delete cur[fid];
        else cur[fid] = c;
        touchedField = true;
      }
      if (touchedField) row.fields = cur;
    }
    if (!changes.length) return it.id;
    row.updated_at = ctx.at || now();
    update('items', it.id, row);
    const next = get('SELECT * FROM items WHERE id=?', it.id);
    if (row.summary !== undefined || row.description !== undefined || patch.labels) refreshSearch(it.id);
    if (row.description !== undefined) {
      claimFiles(ctx, it.id, row.description);
      const old = mentions(it.description),
        fresh = mentions(row.description).filter((m) => !old.includes(m));
      fresh.forEach((m) => get('SELECT 1 FROM users WHERE id=?', m) && watch(it.id, m));
      notify(ctx, fresh, 'mention', it.id, {});
    }
    if (row.assignee_id) {
      watch(it.id, row.assignee_id);
      notify(ctx, [row.assignee_id], 'assigned', it.id, {});
    }
    const quiet = ['description', 'remaining', 'color'];
    const loud = changes.filter((c) => ['due', 'priority', 'sprint', 'release'].includes(c.field) && !quiet.includes(c.field));
    if (loud.length)
      notify(
        ctx,
        watchersOf(it.id).filter((u) => u !== row.assignee_id),
        'updated',
        it.id,
        { changes: loud.map((c) => [c.field, c.fromText, c.toText]) },
      );
    touched([it.id, it.parent_id, row.parent_id].filter(Boolean), p.id);
    fire(ctx, 'item.updated', next, { changes });
    if (next.boxes && next.ticked === next.boxes && it.ticked < it.boxes) fire(ctx, 'boxes.done', next, { changes });
    if (row.assignee_id !== undefined) fire(ctx, 'item.assigned', next, { changes });
    return it.id;
  });
}

// ---- status changes
const inWho = (user, it, p, who) =>
  !who ||
  (!who.roles?.length && !who.users?.length && !who.assignee && !who.reporter) ||
  (!!user &&
    ((who.roles || []).includes(roleIn(user, p)) ||
      (who.users || []).includes(user.id) ||
      (who.assignee && it.assignee_id === user.id) ||
      (who.reporter && it.reporter_id === user.id) ||
      user.role === 'owner'));
export function transitionsFor(user, it) {
  const p = project(it.project_id),
    f = flowOf(p.id, it.type_id);
  if (user && !can(user, p, 'move')) return [];
  return f.transitions.filter(
    (t) => (!t.from || t.from.includes(it.status_id)) && t.to !== it.status_id && (!user || inWho(user, it, p, t.rules?.who)),
  );
}
function missingFor(it, t, input, p) {
  const have = {
    assignee: it.assignee_id,
    points: it.points != null,
    time: it.estimate != null,
    due: it.due_date,
    release: get("SELECT 1 FROM item_versions WHERE item_id=? AND kind='fix'", it.id),
    description: it.description,
    component: get('SELECT 1 FROM item_components WHERE item_id=?', it.id),
    worklog: get('SELECT 1 FROM worklogs WHERE item_id=?', it.id),
    comment: input.comment && plain(input.comment),
    children: !get(
      "SELECT 1 FROM items c JOIN statuses s ON s.id=c.status_id WHERE c.parent_id=? AND s.cat<>'done' AND c.archived_at IS NULL",
      it.id,
    ),
    unblocked: !get(
      "SELECT 1 FROM links l JOIN items b ON b.id=l.from_id JOIN statuses s ON s.id=b.status_id WHERE l.kind='blocks' AND l.to_id=? AND s.cat<>'done' AND b.archived_at IS NULL",
      it.id,
    ),
    boxes: it.ticked >= it.boxes,
    tests: !get(
      "SELECT 1 FROM checked x JOIN tests t ON t.id=x.test_id WHERE x.item_id=? AND t.archived_at IS NULL AND t.last IS NOT 'pass'",
      it.id,
    ),
    merged:
      !!get("SELECT 1 FROM dev_items x JOIN dev d ON d.id=x.dev_id WHERE x.item_id=? AND d.kind='pr' AND d.state='merged'", it.id) &&
      !get("SELECT 1 FROM dev_items x JOIN dev d ON d.id=x.dev_id WHERE x.item_id=? AND d.kind='pr' AND d.state='open'", it.id),
    resolution: input.resolution,
  };
  return (t.rules?.require || []).filter((r) => (r.startsWith('field:') ? J(it.fields, {})[r.slice(6)] == null : !have[r]));
}
export function move(ctx, id, input) {
  return tx(() => {
    let it = ctx.user ? seeItem(ctx.user, id) : get('SELECT * FROM items WHERE id=?', id);
    const p = project(it.project_id);
    if (ctx.user) need(ctx.user, p, 'move');
    const to = Number(input.to);
    if (to === it.status_id) return it.id;
    const target = inProject('statuses', to, p.id, 'no_status');
    let t = null;
    if (!ctx.force) {
      const open = transitionsFor(ctx.via === 'automation' ? null : ctx.user, it).filter((x) =>
        input.transitionId ? x.id === input.transitionId : x.to === to,
      );
      t = open[0];
      if (!t) throw bad('no_transition', { to: target.name });
      const flow = flowOf(p.id, it.type_id),
        ap = flow.statuses.find((s) => s.id === it.status_id)?.approval;
      if (ap && ap.yes === to && !ctx.approved) throw bad('needs_approval');
      if (input.fields && Object.keys(input.fields).length) {
        change({ ...ctx, silent: true }, it.id, input.fields);
        it = get('SELECT * FROM items WHERE id=?', it.id);
      }
      const miss = ctx.via === 'automation' ? [] : missingFor(it, t, input, p);
      if (miss.length)
        throw bad('transition_needs', {
          need: miss,
          to,
          transitionId: t.id,
          boxes: miss.includes('boxes') ? boxes(it.description).flatMap((b, n) => (b.on ? [] : [{ n, text: b.text }])) : undefined,
        });
    }
    const from = status(it.status_id),
      at = ctx.at || now(),
      row = { status_id: to, status_at: at, updated_at: at };
    if (target.cat === 'done') {
      row.resolution = input.resolution || (it.resolution ?? 'Done');
      if (from.cat !== 'done') row.resolved_at = at;
    } else if (from.cat === 'done') {
      row.resolution = null;
      row.resolved_at = null;
    }
    update('items', it.id, row);
    log(ctx, it.id, 'status', from.id, to, from.name, target.name);
    if ((row.resolution ?? it.resolution) !== it.resolution && row.resolution !== undefined)
      log(ctx, it.id, 'resolution', it.resolution, row.resolution);
    run("UPDATE approvals SET state='cancelled', closed_at=? WHERE item_id=? AND state='pending'", at, it.id);
    for (const s of t?.rules?.set || []) {
      const cx = { ...ctx, user: null, via: 'workflow', silent: true };
      if (s.field === 'assignee')
        change(cx, it.id, {
          assigneeId:
            s.value === 'reporter'
              ? it.reporter_id
              : s.value === 'lead'
                ? p.lead_id
                : s.value === 'me'
                  ? (ctx.user?.id ?? null)
                  : s.value === 'none'
                    ? null
                    : Number(s.value),
        });
      else if (s.field === 'flagged') change(cx, it.id, { flagged: s.value });
      else if (s.field === 'priority') change(cx, it.id, { priority: Number(s.value) });
      else if (s.field === 'remaining') change(cx, it.id, { remaining: 0 });
      else if (s.field === 'resolution') update('items', it.id, { resolution: s.value });
      else if (s.field === 'comment')
        insert('comments', { item_id: it.id, user_id: ctx.user?.id, body: cleanHtml(`<p>${s.value}</p>`), created_at: at });
    }
    if (input.comment && plain(input.comment)) comment({ ...ctx, silent: true }, it.id, { body: input.comment });
    const next = get('SELECT * FROM items WHERE id=?', it.id);
    if (!ctx.silent) {
      notify(ctx, watchersOf(it.id), 'status', it.id, { from: from.name, to: target.name });
      openApproval(ctx, next);
      touched(
        [it.id, it.parent_id, ...all("SELECT to_id FROM links WHERE from_id=? AND kind='blocks'", it.id).map((x) => x.to_id)].filter(
          Boolean,
        ),
        p.id,
      );
    }
    fire(ctx, 'item.moved', next, { from: from.name, to: target.name, fromCat: from.cat, toCat: target.cat });
    return it.id;
  });
}

// ---- approvals (an approval can sit on any status of a workflow)
function openApproval(ctx, it) {
  const s = flowOf(it.project_id, it.type_id).statuses.find((x) => x.id === it.status_id),
    a = s?.approval;
  if (!a) return;
  const p = project(it.project_id);
  const list = uniq(
    [
      ...(a.users || []),
      ...(a.teams || []).flatMap((t) => all('SELECT user_id FROM team_members WHERE team_id=?', t).map((x) => x.user_id)),
      a.lead ? p.lead_id : null,
      a.reporter ? it.reporter_id : null,
    ].filter(Boolean),
  ).filter((u) => get('SELECT 1 FROM users WHERE id=? AND active=1', u));
  if (!list.length) return;
  insert('approvals', {
    item_id: it.id,
    status_id: it.status_id,
    approvers: list,
    need: a.need ? Math.min(a.need, list.length) : list.length,
    yes_id: a.yes,
    no_id: a.no,
    created_at: ctx.at || now(),
  });
  list.forEach((u) => watch(it.id, u));
  notify(ctx, list, 'approval', it.id, {});
}
export function vote(ctx, id, { vote: v, note }) {
  return tx(() => {
    const it = seeItem(ctx.user, id),
      a = get("SELECT * FROM approvals WHERE item_id=? AND state='pending' ORDER BY id DESC", it.id);
    if (!a) throw bad('no_approval');
    if (!J(a.approvers, []).includes(ctx.user.id)) throw denied('not_approver');
    if (!['yes', 'no'].includes(v)) throw bad('bad_vote');
    run(
      'INSERT INTO approval_votes VALUES (?,?,?,?,?) ON CONFLICT DO UPDATE SET vote=excluded.vote, note=excluded.note, at=excluded.at',
      a.id,
      ctx.user.id,
      v,
      String(note || '').slice(0, 2000) || null,
      ctx.at || now(),
    );
    const yes = val("SELECT count(*) FROM approval_votes WHERE approval_id=? AND vote='yes'", a.id),
      done = v === 'no' ? 'declined' : yes >= a.need ? 'approved' : null;
    log(ctx, it.id, 'approval', null, null, null, v === 'yes' ? 'Approved' : 'Declined');
    if (note) comment({ ...ctx, silent: true }, it.id, { body: `<p>${plain(note)}</p>` });
    if (done) {
      update('approvals', a.id, { state: done, closed_at: ctx.at || now() });
      const to = done === 'approved' ? a.yes_id : a.no_id;
      notify(ctx, [it.reporter_id, it.assignee_id], 'approval_done', it.id, { state: done });
      if (to && to !== it.status_id) move({ ...ctx, force: true, approved: true }, it.id, { to });
      fire(ctx, 'approval.done', get('SELECT * FROM items WHERE id=?', it.id), { state: done });
    }
    touched([it.id]);
    return { state: done || 'pending' };
  });
}

// ---- order
export function place(ctx, id, { before, after, ...rest }) {
  return tx(() => {
    const it = seeItem(ctx.user, id);
    need(ctx.user, it.project_id, 'edit');
    const patch = {};
    if (rest.sprintId !== undefined) patch.sprintId = rest.sprintId;
    if (rest.parentId !== undefined) patch.parentId = rest.parentId;
    if (rest.assigneeId !== undefined) patch.assigneeId = rest.assigneeId;
    if (rest.priority !== undefined) patch.priority = rest.priority;
    if (Object.keys(patch).length) change(ctx, it.id, patch);
    if (before || after) {
      const rk = (x) => get('SELECT rank FROM items WHERE id=? AND project_id=?', x, it.project_id)?.rank;
      let hi = before ? rk(before) : undefined,
        lo = after ? rk(after) : undefined;
      if (hi === undefined && lo !== undefined)
        hi = val('SELECT min(rank) FROM items WHERE project_id=? AND rank>? AND id<>?', it.project_id, lo, it.id) ?? lo + 2048;
      if (lo === undefined && hi !== undefined)
        lo = val('SELECT max(rank) FROM items WHERE project_id=? AND rank<? AND id<>?', it.project_id, hi, it.id) ?? hi - 2048;
      if (hi !== undefined) {
        if (Math.abs(hi - lo) < 1e-6) {
          all('SELECT id FROM items WHERE project_id=? ORDER BY rank, id', it.project_id).forEach((r, n) =>
            run('UPDATE items SET rank=? WHERE id=?', (n + 1) * 1024, r.id),
          );
          return place(ctx, id, { before, after });
        }
        run('UPDATE items SET rank=? WHERE id=?', (hi + lo) / 2, it.id);
      }
    }
    touched([it.id]);
    return it.id;
  });
}

// ---- comments, links, work, files
export function comment(ctx, id, { body, teamOnly }) {
  return tx(() => {
    const it = ctx.user ? seeItem(ctx.user, id) : get('SELECT * FROM items WHERE id=?', id);
    if (ctx.user && ctx.via !== 'automation') need(ctx.user, it.project_id, 'comment');
    const html = cleanHtml(body);
    if (!plain(html) && !/<img/.test(html)) throw bad('empty_comment');
    const at = ctx.at || now(),
      cid = insert('comments', {
        item_id: it.id,
        user_id: ctx.via === 'automation' ? null : ctx.user?.id,
        author: ctx.via === 'automation' ? 'Automation' : ctx.author,
        body: html,
        team_only: teamOnly ? 1 : 0,
        created_at: at,
      });
    update('items', it.id, { updated_at: at });
    refreshSearch(it.id);
    claimFiles(ctx, it.id, html);
    const said = mentions(html).filter((m) => get('SELECT 1 FROM users WHERE id=?', m));
    said.forEach((m) => watch(it.id, m));
    if (ctx.user && ctx.via !== 'automation') watch(it.id, ctx.user.id);
    if (!ctx.silent) {
      notify(ctx, said, 'mention', it.id, { text: plain(html).slice(0, 200) });
      notify(
        ctx,
        watchersOf(it.id).filter((u) => !said.includes(u) && (!teamOnly || get('SELECT role FROM users WHERE id=?', u).role !== 'guest')),
        'comment',
        it.id,
        { text: plain(html).slice(0, 200) },
      );
      touched([it.id]);
    }
    fire(ctx, 'item.commented', it, { comment: plain(html) });
    return cid;
  });
}
const ownComment = (ctx, id) => {
  const c = get('SELECT * FROM comments WHERE id=?', id);
  if (!c) throw missing();
  const it = seeItem(ctx.user, c.item_id);
  if (c.user_id !== ctx.user.id && !can(ctx.user, project(it.project_id), 'manage')) throw denied();
  return [c, it];
};
export function editComment(ctx, id, { body }) {
  const [c, it] = ownComment(ctx, id);
  const html = cleanHtml(body);
  if (!plain(html) && !/<img/.test(html)) throw bad('empty_comment');
  update('comments', c.id, { body: html, edited_at: now() });
  claimFiles(ctx, it.id, html);
  const fresh = mentions(html).filter((m) => !mentions(c.body).includes(m));
  notify(ctx, fresh, 'mention', it.id, { text: plain(html).slice(0, 200) });
  refreshSearch(it.id);
  touched([it.id]);
}
export function dropComment(ctx, id) {
  const [c, it] = ownComment(ctx, id);
  run('DELETE FROM comments WHERE id=?', c.id);
  refreshSearch(it.id);
  touched([it.id]);
}
export function react(ctx, id, emoji) {
  const c = get('SELECT * FROM comments WHERE id=?', id);
  if (!c) throw missing();
  const it = seeItem(ctx.user, c.item_id);
  if (!/^\p{Extended_Pictographic}/u.test(emoji || '') || emoji.length > 12) throw bad('bad_emoji');
  const r = J(c.reactions, {});
  const l = r[emoji] || [];
  r[emoji] = l.includes(ctx.user.id) ? l.filter((x) => x !== ctx.user.id) : [...l, ctx.user.id];
  if (!r[emoji].length) delete r[emoji];
  update('comments', c.id, { reactions: r });
  touched([it.id]);
}
export function link(ctx, id, { kind, to }) {
  const it = seeItem(ctx.user, id),
    o = seeItem(ctx.user, to);
  need(ctx.user, it.project_id, 'edit');
  if (o.id === it.id) throw bad('link_self');
  const k = LINKS[norm(kind)];
  if (!k) throw bad('bad_link');
  const [a, b] = k[1] === 'out' ? [it.id, o.id] : [o.id, it.id];
  if (k[0] === 'blocks') {
    const seen = new Set(),
      walk = (x) => {
        if (x === a) throw bad('block_loop');
        if (seen.has(x)) return;
        seen.add(x);
        all("SELECT to_id FROM links WHERE kind='blocks' AND from_id=?", x).forEach((r) => walk(r.to_id));
      };
    walk(b);
  }
  if (k[0] === 'relates' && get("SELECT 1 FROM links WHERE kind='relates' AND from_id=? AND to_id=?", b, a)) return;
  run('INSERT OR IGNORE INTO links (kind,from_id,to_id,created_at) VALUES (?,?,?,?)', k[0], a, b, ctx.at || now());
  log(ctx, it.id, 'link', null, o.id, null, `${norm(kind)} ${o.key}`);
  touched([it.id, o.id]);
  fire(ctx, 'item.linked', it, { link: norm(kind), other: o.id });
}
export function unlink(ctx, linkId) {
  const l = get('SELECT * FROM links WHERE id=?', linkId);
  if (!l) throw missing();
  const it = seeItem(ctx.user, l.from_id);
  need(ctx.user, it.project_id, 'edit');
  const o = get('SELECT key FROM items WHERE id=?', l.to_id);
  run('DELETE FROM links WHERE id=?', l.id);
  log(ctx, it.id, 'link', l.to_id, null, `${l.kind} ${o.key}`, null);
  touched([l.from_id, l.to_id]);
}
function respend(itemId) {
  const spent = val('SELECT COALESCE(sum(minutes),0) FROM worklogs WHERE item_id=?', itemId);
  update('items', itemId, { spent, updated_at: now() });
}
export function work(ctx, id, { minutes: m, day: d, note, remaining, userId }) {
  return tx(() => {
    const it = seeItem(ctx.user, id),
      p = need(ctx.user, it.project_id, 'log');
    const n = minutes(m);
    if (!n || n < 1 || n > 60 * 24 * 31) throw bad('bad_duration');
    const who = userId && userId !== ctx.user.id && can(ctx.user, p, 'manage') ? person(userId).id : ctx.user.id;
    const wid = insert('worklogs', {
      item_id: it.id,
      user_id: who,
      minutes: n,
      day: day(d) || today(),
      note: String(note || '').slice(0, 2000) || null,
      created_at: now(),
    });
    respend(it.id);
    const left =
      remaining !== undefined && remaining !== '' && remaining !== null
        ? minutes(remaining)
        : it.remaining != null
          ? Math.max(0, it.remaining - n)
          : null;
    if (left !== null) update('items', it.id, { remaining: left });
    log(ctx, it.id, 'spent', it.spent, it.spent + n);
    touched([it.id], p.id);
    fire(ctx, 'item.worked', it, { minutes: n });
    return wid;
  });
}
export function dropWork(ctx, id) {
  const w = get('SELECT * FROM worklogs WHERE id=?', id);
  if (!w) throw missing();
  const it = seeItem(ctx.user, w.item_id);
  if (w.user_id !== ctx.user.id && !can(ctx.user, project(it.project_id), 'manage')) throw denied();
  run('DELETE FROM worklogs WHERE id=?', id);
  respend(it.id);
  if (it.remaining != null) update('items', it.id, { remaining: it.remaining + w.minutes });
  touched([it.id]);
}
export function saveFile(ctx, itemId, { name, mime, data }) {
  if (itemId) need(ctx.user, seeItem(ctx.user, itemId).project_id, 'comment');
  if (!data?.length) throw bad('empty_file');
  if (data.length > 100 * 1024 * 1024) throw bad('file_too_big');
  if (process.env.DEMO === '1' && data.length > 5 * 1024 * 1024) throw bad('demo_file');
  const rel = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  fs.writeFileSync(path.join(dataDir, 'files', rel), data);
  const clean = String(name || 'file')
    .replace(/[\\/\0-\x1f]/g, '_')
    .slice(0, 180);
  const id = insert('files', {
    item_id: itemId || null,
    user_id: ctx.user.id,
    name: clean,
    mime: /^[\w.+-]+\/[\w.+-]+$/.test(mime || '') ? mime : 'application/octet-stream',
    size: data.length,
    path: rel,
    created_at: now(),
  });
  if (itemId) {
    log(ctx, itemId, 'file', null, id, null, clean);
    update('items', itemId, { updated_at: now() });
    touched([itemId]);
  }
  return { id, name: clean, url: `/api/files/${id}/${encodeURIComponent(clean)}` };
}
export function dropFile(ctx, id) {
  const f = get('SELECT * FROM files WHERE id=?', id);
  if (!f?.item_id) throw missing();
  const it = seeItem(ctx.user, f.item_id);
  if (f.user_id !== ctx.user.id) need(ctx.user, it.project_id, 'manage');
  else need(ctx.user, it.project_id, 'comment');
  run('DELETE FROM files WHERE id=?', id);
  fs.rmSync(path.join(dataDir, 'files', f.path), { force: true });
  log(ctx, it.id, 'file', id, null, f.name, null);
  touched([it.id]);
}
export function toggle(ctx, table, id) {
  const it = seeItem(ctx.user, id);
  const on = get(`SELECT 1 FROM ${table} WHERE item_id=? AND user_id=?`, it.id, ctx.user.id);
  if (on) run(`DELETE FROM ${table} WHERE item_id=? AND user_id=?`, it.id, ctx.user.id);
  else run(`INSERT INTO ${table} VALUES (?,?)`, it.id, ctx.user.id);
  touched([it.id]);
  return !on;
}

// ---- whole items
export function clone(ctx, id, { summary, children, links: keepLinks } = {}) {
  return tx(() => {
    const it = seeItem(ctx.user, id),
      b = light([it])[0];
    const nid = create(ctx, {
      projectId: b.projectId,
      typeId: b.typeId,
      summary: summary || b.summary,
      description: setBoxes(it.description, () => false),
      priority: b.priority,
      assigneeId: b.assigneeId,
      points: b.points,
      estimate: b.estimate,
      parentId: b.parentId,
      labels: b.labels,
      components: b.components,
      releases: b.releases,
      start: b.start,
      due: b.due,
      teamId: b.teamId,
      fields: b.fields,
      securityId: b.securityId,
      sprintId: b.sprintId && get('SELECT state FROM sprints WHERE id=?', b.sprintId).state !== 'closed' ? b.sprintId : null,
    });
    run('INSERT INTO links (kind,from_id,to_id,created_at) VALUES (?,?,?,?)', 'clones', nid, it.id, now());
    if (children)
      for (const c of all('SELECT * FROM items WHERE parent_id=? AND archived_at IS NULL ORDER BY rank', it.id))
        create(
          { ...ctx, loose: true },
          {
            projectId: c.project_id,
            typeId: c.type_id,
            summary: c.summary,
            description: setBoxes(c.description, () => false),
            priority: c.priority,
            assigneeId: c.assignee_id,
            points: c.points,
            estimate: c.estimate,
            parentId: nid,
          },
        );
    if (keepLinks)
      for (const l of all("SELECT * FROM links WHERE (from_id=? OR to_id=?) AND kind<>'clones'", it.id, it.id))
        run(
          'INSERT OR IGNORE INTO links (kind,from_id,to_id,created_at) VALUES (?,?,?,?)',
          l.kind,
          l.from_id === it.id ? nid : l.from_id,
          l.to_id === it.id ? nid : l.to_id,
          now(),
        );
    return nid;
  });
}
/** Move an item (and its sub-tasks) to another project. Names are matched; what has no match there is cleared. */
export function transfer(ctx, id, { projectId, typeId, statusId }) {
  return tx(() => {
    const it = seeItem(ctx.user, id);
    need(ctx.user, it.project_id, 'edit');
    const to = need(ctx.user, Number(projectId), 'create');
    if (to.id === it.project_id) return it.id;
    const type = typeOf(it.type_id);
    if (type.level < 0) throw bad('move_parent');
    const go = (x, parentId) => {
      const t = typeOf(x.type_id),
        nt =
          (x.id === it.id && typeId && inProject('types', Number(typeId), to.id, 'no_type')) ||
          get(
            'SELECT * FROM types WHERE project_id=? AND level=? ORDER BY lower(name)=lower(?) DESC, sort LIMIT 1',
            to.id,
            t.level,
            t.name,
          );
      if (!nt) throw bad('no_type_there');
      const f = flowOf(to.id, nt.id),
        st = status(x.status_id);
      const ns =
        (x.id === it.id && statusId && inProject('statuses', Number(statusId), to.id, 'no_status')) ||
        f.statuses.map((s) => status(s.id)).find((s) => norm(s.name) === norm(st.name)) ||
        f.statuses.map((s) => status(s.id)).find((s) => s.cat === st.cat) ||
        status(f.start);
      const n = val('SELECT seq FROM projects WHERE id=?', to.id) + 1;
      run('UPDATE projects SET seq=? WHERE id=?', n, to.id);
      const match = (table, link, col) => {
        const names = all(`SELECT t.name FROM ${link} x JOIN ${table} t ON t.id=x.${col} WHERE x.item_id=?`, x.id).map((r) => norm(r.name));
        run(`DELETE FROM ${link} WHERE item_id=?`, x.id);
        return all(`SELECT id, name FROM ${table} WHERE project_id=?`, to.id)
          .filter((r) => names.includes(norm(r.name)))
          .map((r) => r.id);
      };
      match('components', 'item_components', 'component_id').forEach((c) => run('INSERT INTO item_components VALUES (?,?)', x.id, c));
      match('versions', 'item_versions', 'version_id').forEach((v) => run("INSERT INTO item_versions VALUES (?,?,'fix')", x.id, v));
      run('DELETE FROM test_items WHERE item_id=?', x.id); // a test stays with the project it was written in
      const keep = J(x.fields, {});
      for (const fid of Object.keys(keep)) if (get('SELECT project_id FROM fields WHERE id=?', Number(fid))?.project_id) delete keep[fid];
      const key = `${to.key}-${n}`;
      log(ctx, x.id, 'project', x.project_id, to.id, x.key, key);
      rekey(x.id, x.key, key);
      update('items', x.id, {
        project_id: to.id,
        num: n,
        key,
        type_id: nt.id,
        status_id: ns.id,
        sprint_id: null,
        security_id: null,
        parent_id: parentId,
        fields: keep,
        rank: n * 1024,
        updated_at: now(),
      });
      refreshSearch(x.id);
      for (const c of all('SELECT * FROM items WHERE parent_id=?', x.id)) if (typeOf(c.type_id).level < 0) go(c, x.id);
    };
    go(it, it.parent_id);
    touched([it.id], to.id);
    fire(ctx, 'item.transferred', get('SELECT * FROM items WHERE id=?', it.id));
    return it.id;
  });
}
export function archive(ctx, id, on) {
  const it = seeItem(ctx.user, id);
  need(ctx.user, it.project_id, 'remove');
  const at = on ? now() : null;
  tx(() => {
    for (const x of [it, ...all('SELECT * FROM items WHERE parent_id=?', it.id).filter((c) => typeOf(c.type_id).level < 0)]) {
      update('items', x.id, { archived_at: at });
      log(ctx, x.id, 'archived', null, null, on ? 'No' : 'Yes', on ? 'Yes' : 'No');
    }
  });
  touched([it.id, it.parent_id].filter(Boolean));
}
export function remove(ctx, id) {
  const it = seeItem(ctx.user, id);
  need(ctx.user, it.project_id, 'remove');
  const gone = [it.id];
  tx(() => {
    for (const c of all('SELECT i.id, t.level FROM items i JOIN types t ON t.id=i.type_id WHERE i.parent_id=?', it.id))
      if (c.level < 0) {
        gone.push(c.id);
        run('DELETE FROM items WHERE id=?', c.id);
      } else run('UPDATE items SET parent_id=NULL WHERE id=?', c.id);
    fire(ctx, 'item.deleted', it, { key: it.key, summary: it.summary });
    run('DELETE FROM items WHERE id=?', it.id);
  });
  touched(gone);
  return { key: it.key, summary: it.summary, projectId: it.project_id };
}
/** One change for many items. Items that cannot take it are reported, the rest go through. */
export function bulk(ctx, ids, op) {
  const ok = [],
    failed = [];
  if (!Array.isArray(ids) || !ids.length || ids.length > 1000) throw bad('bad_selection');
  for (const id of ids.map(Number))
    try {
      const it = seeItem(ctx.user, id);
      need(ctx.user, it.project_id, 'bulk');
      tx(() => {
        if (op.patch) {
          const p = { ...op.patch };
          if (p.addLabels) {
            p.labels = uniq([...light([it])[0].labels, ...p.addLabels]);
            delete p.addLabels;
          }
          if (p.removeLabels) {
            const r = p.removeLabels.map(norm);
            p.labels = light([it])[0].labels.filter((l) => !r.includes(norm(l)));
            delete p.removeLabels;
          }
          change(ctx, id, p);
        }
        if (op.status) {
          const s = get('SELECT id FROM statuses WHERE project_id=? AND lower(name)=lower(?)', it.project_id, op.status);
          if (!s) throw bad('no_status');
          move(ctx, id, { to: s.id });
        }
        if (op.watch) run('INSERT OR IGNORE INTO watchers VALUES (?,?)', id, ctx.user.id);
        if (op.archive) archive(ctx, id, true);
        if (op.remove) remove(ctx, id);
        if (op.projectId) transfer(ctx, id, { projectId: op.projectId });
      });
      ok.push(id);
    } catch (e) {
      if (!e.code) throw e;
      failed.push({ id, key: get('SELECT key FROM items WHERE id=?', id)?.key, code: e.code, extra: e.extra });
    }
  return { ok, failed };
}
export { isAdmin, norm };
