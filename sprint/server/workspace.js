// Shared pages: saved filters, dashboards, goals, teams, forms, notifications and each person's own settings.
import { all, get, insert, J, run, tx, update, val } from './db.js';
import { can, isAdmin, need, project, seeItem, visibleSql } from './access.js';
import { brand } from './admin.js';
import { limit, userOut } from './auth.js';
import { audit } from './audit.js';
import { emit, metaChanged, poke } from './bus.js';
import * as items from './items.js';
import { compile } from './jql.js';
import { plans } from './plans.js';
import { bad, day, denied, esc, missing, norm, now, num, textHtml, token, uniq } from './util.js';

const text = (v, max, code) => {
  const s = String(v ?? '')
    .replace(/[\u2066-\u2069]/g, '')
    .trim()
    .slice(0, max);
  if (!s && code) throw bad(code);
  return s;
};

// ---- each person
export function me(u) {
  const p = J(u.prefs, {});
  return {
    ...userOut(u),
    email: u.email,
    lang: u.lang,
    prefs: p,
    onboarded: !!u.onboarded,
    hasPassword: !!u.password_hash,
    unread: val('SELECT count(*) FROM notifications WHERE user_id=? AND read_at IS NULL', u.id),
    stars: all('SELECT kind, ref_id id FROM stars WHERE user_id=? ORDER BY sort', u.id),
    timer:
      get(
        'SELECT t.item_id itemId, t.started_at at, i.key, i.summary FROM timers t JOIN items i ON i.id=t.item_id WHERE t.user_id=?',
        u.id,
      ) || null,
  };
}
export function saveMe(u, b) {
  const row = {};
  if (b.name !== undefined) row.name = text(b.name, 80, 'name_needed');
  if (b.title !== undefined) row.title = text(b.title, 80);
  if (b.color !== undefined) row.color = Math.abs(num(b.color)) % 8;
  if (b.lang !== undefined) row.lang = b.lang === 'ar' ? 'ar' : 'en';
  if (b.onboarded !== undefined) row.onboarded = b.onboarded ? 1 : 0;
  if (b.avatarId !== undefined) {
    if (b.avatarId !== null) {
      const f = get('SELECT * FROM files WHERE id=? AND user_id=? AND item_id IS NULL', Number(b.avatarId), u.id);
      if (!f || !/^image\/(png|jpe?g|webp|gif)$/.test(f.mime)) throw bad('bad_picture');
      run('UPDATE users SET avatar_id=? WHERE id=?', f.id, u.id);
    } else run('UPDATE users SET avatar_id=NULL WHERE id=?', u.id);
  }
  if (b.prefs) {
    const p = { ...J(u.prefs, {}), ...b.prefs };
    if (JSON.stringify(p).length > 20000) throw bad('too_big');
    row.prefs = p;
  }
  update('users', u.id, row);
  if (b.name !== undefined || b.color !== undefined || b.avatarId !== undefined || b.title !== undefined) metaChanged();
}
function sees(u, kind, id) {
  if (kind === 'project') need(u, id, 'view');
  else if (kind === 'item') seeItem(u, id);
  else if (!(kind === 'filter' ? filters(u) : kind === 'dashboard' ? dashboards(u) : plans(u)).some((x) => x.id === id)) throw missing();
}
export function star(u, kind, id) {
  if (!['project', 'filter', 'dashboard', 'plan', 'item'].includes(kind)) throw bad('bad_kind');
  const on = get('SELECT 1 FROM stars WHERE user_id=? AND kind=? AND ref_id=?', u.id, kind, Number(id));
  if (!on) sees(u, kind, Number(id));
  if (on) run('DELETE FROM stars WHERE user_id=? AND kind=? AND ref_id=?', u.id, kind, Number(id));
  else insert('stars', { user_id: u.id, kind, ref_id: Number(id), sort: val('SELECT count(*) FROM stars WHERE user_id=?', u.id) });
  return !on;
}
export const visit = (u, kind, id) =>
  run(
    'INSERT INTO visits (user_id,kind,ref_id,at) VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET at=excluded.at',
    u.id,
    kind,
    Number(id),
    now(),
  );
/** The For you page: what this person was doing, and what waits for them. */
export function home(u) {
  const see = (sql, ...a) =>
    items.byIds(
      u,
      all(sql, ...a).map((r) => r.id),
    );
  const order = (l, ids) => ids.map((id) => l.find((i) => i.id === id)).filter(Boolean);
  const at = (sql, ...a) => {
    const r = all(sql, ...a),
      l = items.byIds(
        u,
        r.map((x) => x.id),
      );
    return order(
      l,
      r.map((x) => x.id),
    ).map((i) => ({ ...i, at: r.find((x) => x.id === i.id).at }));
  };
  return {
    worked: at(
      'SELECT item_id id, max(at) at FROM (SELECT item_id, at FROM history WHERE user_id=? AND via IS NULL UNION ALL SELECT item_id, created_at FROM comments WHERE user_id=? UNION ALL SELECT item_id, created_at FROM worklogs WHERE user_id=?) GROUP BY item_id ORDER BY at DESC LIMIT 30',
      u.id,
      u.id,
      u.id,
    ),
    viewed: at("SELECT ref_id id, at FROM visits WHERE user_id=? AND kind='item' ORDER BY at DESC LIMIT 30", u.id),
    assigned: items.search(u, 'assignee = currentUser() AND statusCategory != Done ORDER BY due ASC, priority DESC, rank', { limit: 200 })
      .items,
    approvals: items.search(u, 'approver = currentUser()', { limit: 50 }).items,
    starred: see("SELECT ref_id id FROM stars WHERE user_id=? AND kind='item'", u.id),
    projects: all("SELECT ref_id id, at FROM visits WHERE user_id=? AND kind='project' ORDER BY at DESC LIMIT 6", u.id).map((x) => x.id),
    mentions: notes(u, { kinds: ['mention'], limit: 10 }),
    rounds: all(
      `SELECT o.id, o.project_id projectId, o.name, sum(r.result IS NULL) "left", count(*) n FROM rounds o JOIN round_tests r ON r.round_id=o.id JOIN projects p ON p.id=o.project_id
      WHERE r.user_id=? AND o.closed_at IS NULL AND p.archived_at IS NULL GROUP BY o.id HAVING "left">0 ORDER BY o.id`,
      u.id,
    )
      .filter((x) => can(u, project(x.projectId), 'view'))
      .map((x) => ({ ...x })),
  };
}
export function startTimer(u, itemId) {
  const i = seeItem(u, itemId);
  need(u, i.project_id, 'log');
  run(
    'INSERT INTO timers VALUES (?,?,?) ON CONFLICT DO UPDATE SET item_id=excluded.item_id, started_at=excluded.started_at',
    u.id,
    i.id,
    now(),
  );
  poke(u.id, { kind: 'me' });
}
export function stopTimer(ctx, { save = true, note } = {}) {
  const t = get('SELECT * FROM timers WHERE user_id=?', ctx.user.id);
  if (!t) throw missing('no_timer');
  const m = Math.max(1, Math.round((Date.now() - Date.parse(t.started_at)) / 6e4));
  run('DELETE FROM timers WHERE user_id=?', ctx.user.id);
  if (save) items.work(ctx, t.item_id, { minutes: Math.min(m, 60 * 24), note });
  poke(ctx.user.id, { kind: 'me' });
  return { minutes: m };
}

// ---- notifications
export function notes(u, { unread, kinds, before, limit: n = 40 } = {}) {
  const w = ['n.user_id=?'],
    a = [u.id];
  if (unread) w.push('n.read_at IS NULL');
  if (kinds?.length) {
    w.push(`n.kind IN (${kinds.map(() => '?').join(',')})`);
    a.push(...kinds);
  }
  if (before) {
    w.push('n.id<?');
    a.push(Number(before));
  }
  return all(
    `SELECT n.id, n.kind, n.item_id itemId, n.actor_id actorId, n.data, n.read_at readAt, n.at, i.key, i.summary, i.type_id typeId, i.status_id statusId, i.project_id projectId FROM notifications n LEFT JOIN items i ON i.id=n.item_id WHERE ${w.join(' AND ')} ORDER BY n.id DESC LIMIT ?`,
    ...a,
    Math.min(100, n),
  ).map((x) => ({ ...x, data: J(x.data, {}) }));
}
export function readNotes(u, ids, on = true) {
  if (ids === 'all') run('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL', now(), u.id);
  else
    for (const id of [].concat(ids || []))
      run('UPDATE notifications SET read_at=? WHERE id=? AND user_id=?', on ? now() : null, Number(id), u.id);
  poke(u.id);
}

// ---- saved filters
export const filterOut = (f) => ({
  id: f.id,
  name: f.name,
  jql: f.jql,
  ownerId: f.owner_id,
  shared: !!f.shared,
  columns: J(f.columns, null),
  description: f.description,
});
export const filters = (u) =>
  all('SELECT * FROM filters WHERE owner_id=? OR shared=1 ORDER BY name', u.id)
    .filter((f) => u.role !== 'guest' || f.owner_id === u.id)
    .map(filterOut);
export function saveFilter(ctx, b, id) {
  const f = id ? get('SELECT * FROM filters WHERE id=?', Number(id)) : null;
  if (id && (!f || (f.owner_id !== ctx.user.id && !isAdmin(ctx.user)))) throw denied();
  const row = {};
  if (b.name !== undefined || !f) row.name = text(b.name, 80, 'name_needed');
  if (b.jql !== undefined || !f) {
    row.jql = String(b.jql || '');
    compile(row.jql, ctx.user);
  }
  if (b.shared !== undefined) row.shared = b.shared ? 1 : 0;
  if (b.columns !== undefined) row.columns = b.columns;
  if (b.description !== undefined) row.description = text(b.description, 300);
  if (f) update('filters', f.id, row);
  else id = insert('filters', { ...row, owner_id: ctx.user.id, created_at: now() });
  metaChanged();
  return Number(id);
}
export function dropFilter(ctx, id) {
  const f = get('SELECT * FROM filters WHERE id=?', Number(id));
  if (!f || (f.owner_id !== ctx.user.id && !isAdmin(ctx.user))) throw denied();
  run('DELETE FROM filters WHERE id=?', f.id);
  metaChanged();
}

// ---- dashboards
export const dashboards = (u) =>
  all('SELECT * FROM dashboards WHERE owner_id=? OR shared=1 ORDER BY name', u.id)
    .filter((d) => u.role !== 'guest' || d.owner_id === u.id)
    .map((d) => ({
      id: d.id,
      name: d.name,
      ownerId: d.owner_id,
      shared: !!d.shared,
      layout: J(d.layout, []),
      mine: d.owner_id === u.id || isAdmin(u),
    }));
export function saveDashboard(ctx, b, id) {
  if (ctx.user.role === 'guest') throw denied();
  const d = id ? get('SELECT * FROM dashboards WHERE id=?', Number(id)) : null;
  if (id && (!d || (d.owner_id !== ctx.user.id && !isAdmin(ctx.user)))) throw denied();
  const row = {};
  if (b.name !== undefined || !d) row.name = text(b.name, 80, 'name_needed');
  if (b.shared !== undefined) row.shared = b.shared ? 1 : 0;
  if (b.layout !== undefined || !d) {
    row.layout = (b.layout || []).slice(0, 40);
    if (JSON.stringify(row.layout).length > 100000) throw bad('too_big');
  }
  if (d) update('dashboards', d.id, row);
  else id = insert('dashboards', { ...row, owner_id: ctx.user.id, created_at: now() });
  metaChanged();
  return Number(id);
}
export function dropDashboard(ctx, id) {
  const d = get('SELECT * FROM dashboards WHERE id=?', Number(id));
  if (!d || (d.owner_id !== ctx.user.id && !isAdmin(ctx.user))) throw denied();
  run('DELETE FROM dashboards WHERE id=?', d.id);
  metaChanged();
}

// ---- teams
export const teams = () =>
  all('SELECT * FROM teams ORDER BY name').map((t) => ({
    id: t.id,
    name: t.name,
    color: t.color,
    leadId: t.lead_id,
    capacity: t.capacity,
    description: t.description,
    members: all('SELECT user_id FROM team_members WHERE team_id=?', t.id).map((m) => m.user_id),
  }));
/** Someone comes in with their Tasks account for the first time: their picture and team come along, unless they have them here. */
export function arrive(u, { team, photo }) {
  if (!team && !photo) return;
  tx(() => {
    if (photo && !u.avatar_id && /^image\/(png|jpeg|webp)$/.test(photo.mime) && photo.data.length < 5e6)
      saveMe(u, { avatarId: items.saveFile({ user: u, via: 'user' }, null, { name: 'photo', ...photo }).id });
    if (team && !get('SELECT 1 FROM team_members WHERE user_id=?', u.id)) {
      const t = get('SELECT id FROM teams WHERE lower(name)=lower(?)', team);
      const id = t ? t.id : insert('teams', { name: team.slice(0, 60), color: val('SELECT count(*) FROM teams') % 8 });
      run('INSERT INTO team_members (team_id,user_id) VALUES (?,?)', id, u.id);
    }
    metaChanged();
  });
}
export function saveTeam(ctx, b, id) {
  const t = id ? get('SELECT * FROM teams WHERE id=?', Number(id)) : null;
  if (id && !t) throw missing();
  if (!isAdmin(ctx.user) && t?.lead_id !== ctx.user.id) throw denied();
  const row = {};
  if (b.name !== undefined || !t) {
    row.name = text(b.name, 60, 'name_needed');
    if (get('SELECT 1 FROM teams WHERE lower(name)=lower(?) AND id<>?', row.name, id || 0)) throw bad('name_taken');
  }
  if (b.color !== undefined) row.color = num(b.color);
  if (b.leadId !== undefined) row.lead_id = b.leadId;
  if (b.capacity !== undefined) {
    row.capacity = num(b.capacity) ?? 0;
    if (row.capacity < 0 || row.capacity > 10000) throw bad('bad_number');
  }
  if (b.description !== undefined) row.description = text(b.description, 500);
  return tx(() => {
    if (t) update('teams', t.id, row);
    else id = insert('teams', { color: val('SELECT count(*) FROM teams') % 8, ...row });
    if (b.members) {
      run('DELETE FROM team_members WHERE team_id=?', Number(id));
      for (const m of uniq(b.members.map(Number)))
        run('INSERT OR IGNORE INTO team_members SELECT ?, id FROM users WHERE id=?', Number(id), m);
    }
    metaChanged();
    return Number(id);
  });
}
export function dropTeam(ctx, id) {
  if (!isAdmin(ctx.user)) throw denied();
  tx(() => {
    run('UPDATE items SET team_id=NULL WHERE team_id=?', Number(id));
    run('DELETE FROM teams WHERE id=?', Number(id));
  });
  audit(ctx, 'people', 'team deleted');
  metaChanged();
}

// ---- goals
export function goalOut(u, g) {
  const l = all(
    `SELECT i.id, i.key, i.summary, s.cat, i.type_id typeId, i.project_id projectId, i.points, i.status_id statusId, (SELECT count(*) FROM items c WHERE c.parent_id=i.id AND c.archived_at IS NULL) kids, (SELECT count(*) FROM items c JOIN statuses cs ON cs.id=c.status_id WHERE c.parent_id=i.id AND cs.cat='done' AND c.archived_at IS NULL) kidsDone FROM goal_items x JOIN items i ON i.id=x.item_id JOIN statuses s ON s.id=i.status_id WHERE x.goal_id=? AND ${visibleSql(u)}`,
    g.id,
  );
  const part = l.reduce((n, i) => n + (i.cat === 'done' ? 1 : i.kids ? i.kidsDone / i.kids : i.cat === 'prog' ? 0.3 : 0), 0);
  const under =
      g.measure === 'number'
        ? []
        : all('SELECT * FROM goals WHERE parent_id=? AND archived_at IS NULL', g.id).map((x) => goalOut(u, x).progress / 100),
    subs = val('SELECT count(*) FROM goals WHERE parent_id=? AND archived_at IS NULL', g.id),
    n = l.length + under.length;
  const p =
    g.measure === 'number'
      ? g.target
        ? Math.max(0, Math.min(1, (g.current || 0) / g.target))
        : 0
      : n
        ? (part + under.reduce((a, b) => a + b, 0)) / n
        : 0;
  return {
    id: g.id,
    name: g.name,
    ownerId: g.owner_id,
    parentId: g.parent_id,
    teamId: g.team_id,
    description: g.description,
    start: g.start_date,
    due: g.due_date,
    status: g.status,
    measure: g.measure,
    current: g.current,
    target: g.target,
    unit: g.unit,
    archived: !!g.archived_at,
    progress: Math.round(p * 100),
    items: l,
    subs,
    updates: all('SELECT id, user_id userId, status, body, progress, at FROM goal_updates WHERE goal_id=? ORDER BY id DESC LIMIT 20', g.id),
  };
}
export const goals = (u) =>
  u.role === 'guest'
    ? []
    : all('SELECT * FROM goals ORDER BY archived_at IS NOT NULL, due_date IS NULL, due_date').map((g) => goalOut(u, g));
const myGoal = (u, id) => {
  const g = get('SELECT * FROM goals WHERE id=?', Number(id));
  if (!g) throw missing();
  if (g.owner_id !== u.id && !isAdmin(u)) throw denied();
  return g;
};
export function saveGoal(ctx, b, id) {
  if (ctx.user.role === 'guest') throw denied();
  const g = id ? myGoal(ctx.user, id) : null;
  const row = {};
  if (b.name !== undefined || !g) row.name = text(b.name, 160, 'name_needed');
  for (const [k, c, f] of [
    ['ownerId', 'owner_id'],
    ['teamId', 'team_id'],
    ['description', 'description', (v) => text(v, 4000)],
    ['start', 'start_date', day],
    ['due', 'due_date', day],
    ['current', 'current', num],
    ['target', 'target', num],
    ['unit', 'unit', (v) => text(v, 20)],
  ])
    if (b[k] !== undefined) row[c] = f ? f(b[k]) : b[k];
  if (b.measure !== undefined) row.measure = b.measure === 'number' ? 'number' : 'items';
  if (b.status !== undefined) {
    if (!['on', 'risk', 'off', 'done'].includes(b.status)) throw bad('bad_status');
    row.status = b.status;
  }
  if (b.parentId !== undefined) {
    for (let p = b.parentId; p; p = get('SELECT parent_id p FROM goals WHERE id=?', p)?.p) if (p === g?.id) throw bad('parent_loop');
    row.parent_id = b.parentId;
  }
  if (b.archived !== undefined) row.archived_at = b.archived ? now() : null;
  return tx(() => {
    if (g) update('goals', g.id, row);
    else id = insert('goals', { owner_id: ctx.user.id, ...row, created_at: now() });
    if (b.items) {
      run('DELETE FROM goal_items WHERE goal_id=?', Number(id));
      for (const i of uniq(b.items.map(Number))) {
        seeItem(ctx.user, i);
        run('INSERT INTO goal_items VALUES (?,?)', Number(id), i);
      }
    }
    return Number(id);
  });
}
export function linkGoal(ctx, id, itemId, on) {
  const g = get('SELECT * FROM goals WHERE id=?', Number(id));
  if (!g) throw missing();
  const i = seeItem(ctx.user, itemId);
  need(ctx.user, i.project_id, 'edit');
  if (on) run('INSERT OR IGNORE INTO goal_items VALUES (?,?)', g.id, i.id);
  else run('DELETE FROM goal_items WHERE goal_id=? AND item_id=?', g.id, i.id);
}
export function goalUpdate(ctx, id, b) {
  const g = myGoal(ctx.user, id);
  if (!['on', 'risk', 'off', 'done'].includes(b.status)) throw bad('bad_status');
  const body = text(b.body, 4000, 'text_needed');
  tx(() => {
    update('goals', g.id, {
      status: b.status,
      ...(b.current !== undefined && b.current !== null && b.current !== '' ? { current: num(b.current) } : {}),
    });
    insert('goal_updates', {
      goal_id: g.id,
      user_id: ctx.user.id,
      status: b.status,
      body,
      progress: goalOut(ctx.user, get('SELECT * FROM goals WHERE id=?', g.id)).progress,
      at: now(),
    });
  });
}
export function dropGoal(ctx, id) {
  const g = myGoal(ctx.user, id);
  tx(() => {
    run('UPDATE goals SET parent_id=? WHERE parent_id=?', g.parent_id, g.id);
    run('DELETE FROM goals WHERE id=?', g.id);
  });
}

// ---- forms
const KIND = ['text', 'long', 'number', 'date', 'select', 'multi', 'yes', 'url', 'email', 'file'];
export const formOut = (f, admin) => ({
  id: f.id,
  projectId: f.project_id,
  name: f.name,
  intro: f.intro,
  typeId: f.type_id,
  questions: J(f.questions, []),
  thanks: f.thanks,
  open: !!f.open,
  token: admin ? f.public_token : undefined,
  answers: admin ? val('SELECT count(*) FROM form_answers WHERE form_id=?', f.id) : undefined,
});
export function forms(u, pid) {
  const p = need(u, Number(pid), 'view'),
    a = need1(u, p);
  return all('SELECT * FROM forms WHERE project_id=? ORDER BY name', p.id).map((f) => formOut(f, a));
}
const need1 = (u, p) => {
  try {
    need(u, p, 'manage');
    return true;
  } catch {
    return false;
  }
};
export function saveForm(ctx, pid, b, id) {
  const p = need(ctx.user, Number(pid), 'manage'),
    f = id ? get('SELECT * FROM forms WHERE id=? AND project_id=?', Number(id), p.id) : null;
  if (id && !f) throw missing();
  const row = {};
  if (b.name !== undefined || !f) row.name = text(b.name, 100, 'name_needed');
  if (b.intro !== undefined) row.intro = text(b.intro, 2000);
  if (b.thanks !== undefined) row.thanks = text(b.thanks, 1000);
  if (b.open !== undefined) row.open = b.open ? 1 : 0;
  if (b.typeId !== undefined || !f) {
    const t = get('SELECT id FROM types WHERE id=? AND project_id=? AND level>=0', Number(b.typeId), p.id);
    if (!t) throw bad('no_type');
    row.type_id = t.id;
  }
  if (b.questions || !f) {
    const own = new Map(all('SELECT * FROM fields WHERE project_id=? OR project_id IS NULL', p.id).map((x) => [x.id, x]));
    const q = (b.questions || []).slice(0, 60).map((x, n) => {
      if (!KIND.includes(x.kind)) throw bad('bad_kind');
      const to =
        ['summary', 'description', 'due', 'start', 'priority', 'labels', 'component', 'file', 'none'].includes(x.to) ||
        (/^field:\d+$/.test(x.to) && own.has(Number(x.to.slice(6))))
          ? x.to
          : 'none';
      const fld = to.startsWith('field:') ? own.get(Number(to.slice(6))) : null;
      return {
        id: x.id || `q${n + 1}`,
        label: text(x.label, 300, 'label_needed'),
        help: text(x.help, 500),
        kind: fld && ['select', 'multi'].includes(fld.kind) ? fld.kind : x.kind,
        to,
        required: !!x.required,
        options:
          fld && ['select', 'multi'].includes(fld.kind) ? J(fld.options, []) : (x.options || []).map((o) => text(o, 120)).filter(Boolean),
        showIf: x.showIf?.q ? { q: x.showIf.q, is: String(x.showIf.is ?? '') } : undefined,
      };
    });
    if (!q.some((x) => x.to === 'summary')) throw bad('form_needs_title');
    row.questions = q;
  }
  if (b.public !== undefined) {
    run('UPDATE forms SET public_token=? WHERE id=?', b.public ? f?.public_token || token(15) : null, f?.id ?? 0);
    audit(ctx, 'access', b.public ? 'form opened to anyone with the link' : 'form link closed', `${p.name}: ${f?.name}`);
  }
  if (f) update('forms', f.id, row);
  else id = insert('forms', { ...row, project_id: p.id, created_at: now() });
  metaChanged(p.id);
  return Number(id);
}
export function dropForm(ctx, pid, id) {
  const p = need(ctx.user, Number(pid), 'manage');
  run('DELETE FROM forms WHERE id=? AND project_id=?', Number(id), p.id);
  metaChanged(p.id);
}
/** Whose page it is, for people outside. */
const sender = () => {
  const { company, logo } = brand();
  return { company, logo };
};
export function publicForm(tok) {
  const f = get('SELECT * FROM forms WHERE public_token=? AND open=1', String(tok));
  if (!f || project(f.project_id).archived_at) throw missing('form_closed');
  return {
    ...formOut(f, false),
    id: undefined,
    projectId: undefined,
    typeId: undefined,
    ...sender(),
    color: project(f.project_id).color,
  };
}
export function answer(ctx, f, { answers = {}, name, email }, files = []) {
  const q = J(f.questions, []),
    shown = q.filter(
      (x) =>
        !x.showIf ||
        []
          .concat(answers[x.showIf.q] ?? '')
          .map(norm)
          .includes(norm(x.showIf.is)),
    );
  const input = { projectId: f.project_id, typeId: f.type_id, fields: {}, labels: [], formId: f.id },
    rest = [];
  let desc = '';
  for (const x of shown) {
    let v = answers[x.id];
    if (x.to === 'file' || x.kind === 'file') continue;
    if (typeof v === 'string') v = v.trim();
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) {
      if (x.required) throw bad('answer_needed', { q: x.id, label: x.label });
      continue;
    }
    if (typeof v === 'string' && v.length > 20000) throw bad('too_big');
    if (x.kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw bad('bad_email', { q: x.id });
    if (x.kind === 'url' && !/^https?:\/\/\S+$/i.test(v)) throw bad('bad_url', { q: x.id });
    if (x.kind === 'number') v = num(v);
    if (x.kind === 'date') v = day(v);
    if (['select', 'multi'].includes(x.kind) && [].concat(v).some((o) => !x.options.includes(o))) throw bad('bad_option', { q: x.id });
    if (x.to === 'summary') input.summary = String(v).slice(0, 255);
    else if (x.to === 'description') desc += textHtml(v);
    else if (x.to === 'due' || x.to === 'start') input[x.to] = v;
    else if (x.to === 'priority') {
      const n = items.PRIORITIES.findIndex((y) => norm(y) === norm(v));
      input.priority = n >= 0 ? n + 1 : x.options.length === 5 ? x.options.indexOf(v) + 1 || 3 : 3;
    } else if (x.to === 'labels') input.labels.push(...[].concat(v));
    else if (x.to === 'component') {
      const c = get('SELECT id FROM components WHERE project_id=? AND lower(name)=lower(?)', f.project_id, String(v));
      if (c) input.components = [c.id];
    } else if (x.to.startsWith('field:')) input.fields[x.to.slice(6)] = v;
    else rest.push([x.label, x.kind === 'yes' ? (v ? '✓' : '✗') : [].concat(v).join(', ')]);
  }
  if (rest.length) desc += `<ul>${rest.map(([a, b]) => `<li><p><strong>${esc(a)}</strong>: ${esc(b)}</p></li>`).join('')}</ul>`;
  if (!ctx.user && (name || email)) desc += `<p><em>${esc([name, email].filter(Boolean).join(' · ')).slice(0, 300)}</em></p>`;
  input.description = desc;
  input.reporterId = ctx.user ? ctx.user.id : null;
  const by =
    ctx.user ||
    get('SELECT * FROM users WHERE id=? AND active=1', project(f.project_id).lead_id ?? 0) ||
    get("SELECT * FROM users WHERE role='owner' AND active=1 ORDER BY id");
  return tx(() => {
    const id = items.create({ ...ctx, user: { ...by, role: by.role === 'guest' ? 'member' : by.role }, via: 'form', loose: true }, input);
    if (!ctx.user) run('UPDATE items SET created_by=NULL WHERE id=?', id);
    for (const x of files.slice(0, 5)) items.saveFile({ user: by, via: 'form' }, id, x);
    insert('form_answers', { form_id: f.id, item_id: id, name: text(name, 120), email: text(email, 200), answers, at: now() });
    const i = get('SELECT * FROM items WHERE id=?', id);
    emit({
      type: 'form.answered',
      itemId: id,
      projectId: i.project_id,
      userId: ctx.user?.id ?? null,
      via: 'form',
      chain: [],
      formId: f.id,
      form: { name: f.name, answers },
    });
    return i.key;
  });
}
export function answerPublic(tok, body, files, ip) {
  const f = get('SELECT * FROM forms WHERE public_token=? AND open=1', String(tok));
  if (!f || project(f.project_id).archived_at) throw missing('form_closed');
  if (body.website) return 'ok';
  limit(`form:${ip}`, 12, 60);
  return answer({ user: null, ip }, f, body, files);
}
export function answerForm(ctx, id, body, files) {
  const f = get('SELECT * FROM forms WHERE id=? AND open=1', Number(id));
  if (!f) throw missing('form_closed');
  need(ctx.user, f.project_id, 'view');
  return answer(ctx, f, body, files);
}

// ---- the page a client can open without an account: progress only, no names, comments or hidden items
export function clientPage(tok) {
  const p = get('SELECT * FROM projects WHERE share_token=? AND archived_at IS NULL', String(tok));
  if (!p) throw missing('link_closed');
  const o = J(p.options, {}).client || {};
  const base = `i.project_id=${p.id} AND i.archived_at IS NULL AND i.security_id IS NULL`;
  const count = (c) =>
    val(
      `SELECT count(*) FROM items i JOIN statuses s ON s.id=i.status_id JOIN types t ON t.id=i.type_id WHERE ${base} AND t.level=0 AND s.cat=?`,
      c,
    );
  const pick = (sql, ...a) => all(sql, ...a);
  return {
    name: p.name,
    key: p.key,
    color: p.color,
    note: o.note || '',
    ...sender(),
    updated: val(`SELECT max(i.updated_at) FROM items i WHERE ${base}`),
    counts: { todo: count('todo'), prog: count('prog'), done: count('done') },
    epics: pick(
      `SELECT i.summary, i.color, i.start_date start, i.due_date due, s.cat, (SELECT count(*) FROM items c WHERE c.parent_id=i.id AND c.archived_at IS NULL) n, (SELECT count(*) FROM items c JOIN statuses cs ON cs.id=c.status_id WHERE c.parent_id=i.id AND cs.cat='done' AND c.archived_at IS NULL) done FROM items i JOIN statuses s ON s.id=i.status_id JOIN types t ON t.id=i.type_id WHERE ${base} AND t.level=1 ORDER BY i.rank LIMIT 60`,
    ),
    releases: pick(
      "SELECT name, description, release_date date, status, released_at releasedAt FROM versions WHERE project_id=? AND status<>'archived' ORDER BY COALESCE(release_date,'9') LIMIT 30",
      p.id,
    ),
    doing:
      o.titles === false
        ? []
        : pick(
            `SELECT i.summary, s.name status FROM items i JOIN statuses s ON s.id=i.status_id JOIN types t ON t.id=i.type_id WHERE ${base} AND t.level=0 AND s.cat='prog' ORDER BY i.rank LIMIT 30`,
          ),
    done:
      o.titles === false
        ? []
        : pick(
            `SELECT i.summary, i.resolved_at at FROM items i JOIN statuses s ON s.id=i.status_id JOIN types t ON t.id=i.type_id WHERE ${base} AND t.level=0 AND s.cat='done' ORDER BY i.resolved_at DESC LIMIT 15`,
          ),
  };
}
/** Quick find for the search box and the command list. */
export function find(u, q) {
  const s = norm(q),
    like = `%${s.replace(/[\\%_]/g, '\\$&')}%`;
  if (!s) return { items: [] };
  const words = s.split(' ').filter(Boolean);
  const l = all(
    `SELECT i.id FROM items i WHERE ${visibleSql(u)} AND (${words.map(() => "i.search LIKE ? ESCAPE '\\'").join(' AND ')}) ORDER BY (lower(i.key)=?) DESC, (norm(i.summary) LIKE ? ESCAPE '\\') DESC, i.archived_at IS NOT NULL, i.updated_at DESC LIMIT 12`,
    ...words.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`),
    s,
    like,
  ).map((r) => r.id);
  const b = items.byIds(u, l);
  return { items: l.map((id) => b.find((x) => x.id === id)).filter(Boolean) };
}
