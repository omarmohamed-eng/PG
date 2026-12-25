// Projects and what belongs to them: people, types, statuses, workflow, board, fields, sprints and releases.
import { all, get, insert, J, rekey, run, tx, update, val } from './db.js';
import { ACTIONS, can, isAdmin, need, project, roleIn, visibleProjects, visibleSql } from './access.js';
import { audit } from './audit.js';
import { emit, metaChanged, touched } from './bus.js';
import { change, flowOf, log, notify, refreshSearch } from './items.js';
import { spoken, TEMPLATES } from './templates.js';
import ar from '../web/ar.js';
import { placeFlow } from '../shared/flow.js';
import { addDays, bad, day, denied, line, missing, norm, now, num, today, token, uniq } from './util.js';

const text = (v, max, code) => {
  const s = line(v, max);
  if (!s && code) throw bad(code);
  return s || null;
};
const count = (sql, ...p) => val(`SELECT count(*) FROM ${sql}`, ...p);
const own = (table, id, projectId, code = 'not_found') => {
  const r = get(`SELECT * FROM ${table} WHERE id=? AND project_id=?`, Number(id), projectId);
  if (!r) throw missing(code);
  return r;
};
const sortNext = (table, projectId) => (val(`SELECT max(sort) FROM ${table} WHERE project_id=?`, projectId) ?? -1) + 1;

// ---- reading
export const lightProject = (u, p) => ({
  id: p.id,
  key: p.key,
  name: p.name,
  kind: p.kind,
  color: p.color,
  icon: p.icon,
  leadId: p.lead_id,
  access: p.access,
  role: roleIn(u, p),
  estimate: p.estimate,
  archivedAt: p.archived_at,
  sandboxOf: p.sandbox_of,
  createdAt: p.created_at,
});
const flat = (r) =>
  Object.fromEntries(
    Object.entries(r)
      .filter(([k]) => k !== 'project_id')
      .map(([k, v]) => [k.replace(/_(\w)/g, (_, c) => c.toUpperCase()), v]),
  );
export const sprintOut = (s) => ({
  id: s.id,
  projectId: s.project_id,
  name: s.name,
  goal: s.goal,
  state: s.state,
  start: s.start_date,
  end: s.end_date,
  startedAt: s.started_at,
  closedAt: s.closed_at,
  sort: s.sort,
  retro: J(s.retro, null),
});
export const releaseOut = (v) => ({
  id: v.id,
  projectId: v.project_id,
  name: v.name,
  description: v.description,
  start: v.start_date,
  date: v.release_date,
  status: v.status,
  releasedAt: v.released_at,
  ownerId: v.owner_id,
  notes: v.notes,
  sort: v.sort,
});
export function meta(u, id) {
  const p = typeof id === 'object' ? id : project(id);
  const role = roleIn(u, p);
  if (!role) throw missing('no_project');
  const rows = (table, order = 'sort, id') => all(`SELECT * FROM ${table} WHERE project_id=? ORDER BY ${order}`, p.id);
  return {
    ...lightProject(u, p),
    description: p.description,
    defaultAssignee: p.default_assignee,
    options: J(p.options, {}),
    perms: { ...ACTIONS, ...J(p.perms, {}) },
    tabs: J(p.tabs, null),
    shareToken: role === 'admin' ? p.share_token : p.share_token ? true : null,
    can: Object.fromEntries(Object.keys(ACTIONS).map((a) => [a, can(u, p, a)])),
    types: rows('types').map(flat),
    statuses: rows('statuses').map(flat),
    workflows: rows('workflows', 'id').map((w) => ({
      id: w.id,
      name: w.name,
      types: J(w.types, []),
      doc: J(w.doc, {}),
      draft: role === 'admin' ? J(w.draft, null) : null,
    })),
    fields: rows('fields').map((f) => ({ ...flat(f), options: J(f.options, []), types: J(f.types, []), required: !!f.required })),
    components: rows('components', 'name').map(flat),
    releases: rows('versions', "CASE status WHEN 'open' THEN 0 WHEN 'released' THEN 1 ELSE 2 END, COALESCE(release_date,'9'), sort").map(
      releaseOut,
    ),
    sprints: rows('sprints', "CASE state WHEN 'active' THEN 0 WHEN 'future' THEN 1 ELSE 2 END, sort, id").map(sprintOut),
    boards: rows('boards').map((b) => ({ id: b.id, name: b.name, jql: b.jql, ...J(b.config, {}) })),
    levels: rows('security_levels', 'id').map((l) => ({ id: l.id, name: l.name, members: J(l.members, {}) })),
    members: all('SELECT user_id userId, role FROM project_members WHERE project_id=?', p.id),
    forms: rows('forms', 'id').map((f) => ({ id: f.id, name: f.name, open: !!f.open })),
    estimating:
      get(
        'SELECT id, lead_id AS leadId, json_array_length(items) AS n FROM estimations WHERE project_id=? AND ended_at IS NULL ORDER BY id DESC LIMIT 1',
        p.id,
      ) ?? null,
    welcome: !!get('SELECT 1 FROM welcomes WHERE project_id=? AND live=1', p.id),
    manual: all(
      "SELECT id, name FROM automations WHERE enabled=1 AND (project_id=? OR project_id IS NULL) AND json_extract(doc,'$.trigger.kind')='manual'",
      p.id,
    ),
  };
}

// ---- making one
const LETTERS =
  'ا A ب B ت T ث TH ج G ح H خ KH د D ذ Z ر R ز Z س S ش SH ص S ض D ط T ظ Z ع A غ GH ف F ق Q ك K ل L م M ن N ه H و W ي Y ى A ة H'.split(' ');
const LATIN = Object.fromEntries(LETTERS.flatMap((c, n) => (n % 2 ? [] : [[c, LETTERS[n + 1]]])));
/** A short key from the name of a project: "Clinics app" gives CA, "نظام المدارس" gives NM. */
export const suggestKey = (name) => {
  const words = String(name || '')
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .split(/\s+/)
    .map((w) =>
      w
        .replace(/^ال(?=..)/, '')
        .replace(/[ء-ي]/g, (c) => LATIN[c] || '')
        .toUpperCase(),
    )
    .filter((w) => /^[A-Z]/.test(w));
  let k =
    words.length > 1
      ? words
          .map((w) => w[0])
          .join('')
          .slice(0, 4)
      : (words[0] || 'PRJ').replace(/[^A-Z0-9]/g, '').slice(0, 3);
  if (k.length < 2) k = `${k}X`;
  let out = k,
    n = 2;
  while (get('SELECT 1 FROM projects WHERE key=?', out)) out = `${k}${n++}`;
  return out;
};
const checkKey = (key, id) => {
  const k = String(key || '')
    .toUpperCase()
    .trim();
  if (!/^[A-Z][A-Z0-9]{1,9}$/.test(k)) throw bad('bad_key');
  if (get('SELECT 1 FROM projects WHERE key=? AND id<>?', k, id || 0)) throw bad('key_taken');
  return k;
};
/** Everything about how a project works, with names in place of ids, so it can be a template or a copy. */
export function shapeOf(id) {
  const p = project(id),
    st = new Map(all('SELECT * FROM statuses WHERE project_id=? ORDER BY sort', id).map((s) => [s.id, s])),
    ty = new Map(all('SELECT * FROM types WHERE project_id=? ORDER BY sort', id).map((t) => [t.id, t])),
    nm = (x) => st.get(x)?.name;
  return {
    kind: p.kind,
    estimate: p.estimate,
    options: J(p.options, {}),
    perms: J(p.perms, {}),
    types: [...ty.values()].map(({ name, icon, color, level, template }) => ({ name, icon, color, level, template })),
    statuses: [...st.values()].map((s) => [s.name, s.cat]),
    workflows: all('SELECT * FROM workflows WHERE project_id=? ORDER BY id', id).map((w) => {
      const d = J(w.doc, {});
      return {
        name: w.name,
        types: J(w.types, [])
          .map((t) => ty.get(t)?.name)
          .filter(Boolean),
        start: nm(d.start),
        statuses: d.statuses.map((s) => ({
          name: nm(s.id),
          x: s.x,
          y: s.y,
          approval: s.approval ? { ...s.approval, yes: nm(s.approval.yes), no: nm(s.approval.no) } : undefined,
        })),
        transitions: d.transitions.map((t) => ({ ...t, from: t.from ? t.from.map(nm) : null, to: nm(t.to) })),
      };
    }),
    boards: all('SELECT * FROM boards WHERE project_id=? ORDER BY sort', id).map((b) => {
      const c = J(b.config, {});
      return { name: b.name, jql: b.jql, config: { ...c, columns: c.columns.map((x) => ({ ...x, statuses: x.statuses.map(nm) })) } };
    }),
    fields: all('SELECT * FROM fields WHERE project_id=? ORDER BY sort', id).map((f) => ({
      name: f.name,
      kind: f.kind,
      options: J(f.options, []),
      types: J(f.types, [])
        .map((t) => ty.get(t)?.name)
        .filter(Boolean),
      required: !!f.required,
      help: f.help,
    })),
    components: all('SELECT name, description FROM components WHERE project_id=?', id),
    forms: all('SELECT * FROM forms WHERE project_id=?', id).map((f) => ({
      name: f.name,
      intro: f.intro,
      thanks: f.thanks,
      type: ty.get(f.type_id)?.name,
      questions: J(f.questions, []).map((q) =>
        q.to?.startsWith('field:') ? { ...q, to: `field:${get('SELECT name FROM fields WHERE id=?', Number(q.to.slice(6)))?.name}` } : q,
      ),
    })),
    rules: all('SELECT name, doc FROM automations WHERE project_id=?', id).map((a) => ({ name: a.name, doc: J(a.doc, {}) })),
    welcome: get('SELECT live, title, body, steps FROM welcomes WHERE project_id=?', id) ?? null,
  };
}
export function build(projectId, shape, at = now()) {
  const types = new Map(
    shape.types.map((t, n) => [
      t.name,
      insert('types', { project_id: projectId, name: t.name, icon: t.icon, color: t.color, level: t.level, template: t.template, sort: n }),
    ]),
  );
  const st = new Map(shape.statuses.map(([name, cat], n) => [name, insert('statuses', { project_id: projectId, name, cat, sort: n })]));
  const s = (n) => st.get(n);
  if (shape.workflows)
    for (const w of shape.workflows)
      insert('workflows', {
        project_id: projectId,
        name: w.name,
        types: w.types.map((t) => types.get(t)),
        updated_at: at,
        doc: {
          start: s(w.start),
          statuses: w.statuses.map((x) => ({
            id: s(x.name),
            x: x.x,
            y: x.y,
            ...(x.approval ? { approval: { ...x.approval, yes: s(x.approval.yes), no: s(x.approval.no) } } : {}),
          })),
          transitions: w.transitions.map((t) => ({ ...t, from: t.from ? t.from.map(s) : null, to: s(t.to) })),
        },
      });
  else {
    const at_ = placeFlow(shape.statuses.length, !!shape.moves);
    const doc = {
      start: s(shape.statuses[0][0]),
      statuses: shape.statuses.map(([name, , ap], n) => ({
        id: s(name),
        ...at_[n],
        ...(ap ? { approval: { ...ap, yes: s(ap.yes), no: s(ap.no) } } : {}),
      })),
    };
    doc.transitions = shape.moves
      ? shape.moves.map(([name, from, to, rules], n) => ({
          id: `t${n + 1}`,
          name,
          from: from.map(s),
          to: s(to),
          ...(rules ? { rules } : {}),
        }))
      : shape.statuses.map(([name], n) => ({ id: `t${n + 1}`, name, from: null, to: s(name) }));
    insert('workflows', { project_id: projectId, name: 'Workflow', types: [], doc, updated_at: at });
  }
  if (shape.boards)
    shape.boards.forEach((b, n) =>
      insert('boards', {
        project_id: projectId,
        name: b.name,
        jql: b.jql,
        sort: n,
        config: { ...b.config, columns: b.config.columns.map((c) => ({ ...c, statuses: c.statuses.map(s).filter(Boolean) })) },
      }),
    );
  else
    insert('boards', {
      project_id: projectId,
      name: 'Board',
      config: {
        swimlane: 'none',
        quick: shape.quick || [],
        show: ['epic', 'priority', 'points', 'pr', 'assignee', 'kids', 'boxes', 'tests'],
        columns: shape.statuses
          .filter(([n]) => !(shape.kind === 'kanban' && n === 'Backlog'))
          .map(([name]) => ({ name, statuses: [s(name)], max: shape.max?.[name] ?? null })),
      },
    });
  const fields = new Map(
    (shape.fields || []).map((f, n) => [
      f.was || f.name,
      insert('fields', {
        project_id: projectId,
        name: f.name,
        kind: f.kind,
        options: f.options || [],
        types: (f.types || []).map((t) => types.get(t)).filter(Boolean),
        required: f.required ? 1 : 0,
        help: f.help,
        sort: n,
      }),
    ]),
  );
  for (const c of shape.components || []) insert('components', { project_id: projectId, name: c.name, description: c.description });
  for (const f of shape.forms || [])
    insert('forms', {
      project_id: projectId,
      name: f.name,
      intro: f.intro,
      thanks: f.thanks,
      type_id: types.get(f.type) ?? types.values().next().value,
      created_at: at,
      questions: f.questions.map((q, n) => ({
        id: q.id || `q${n + 1}`,
        kind: 'text',
        ...q,
        to: q.to?.startsWith('field:') ? `field:${fields.get(q.to.slice(6))}` : q.to,
      })),
    });
  if (shape.welcome) insert('welcomes', { ...shape.welcome, project_id: projectId, updated_at: at });
  return { types, statuses: st, fields };
}
export function createProject(ctx, { name, key, template = 'scrum', access = 'open', leadId, description, color, kind, lang }) {
  if (ctx.user && !isAdmin(ctx.user) && ctx.user.role !== 'member') throw denied();
  return tx(() => {
    const custom = /^c\d+$/.test(template) ? get('SELECT * FROM templates WHERE id=?', Number(template.slice(1))) : null;
    if (!custom && !Object.hasOwn(TEMPLATES, template)) throw bad('no_template');
    const shape = custom ? J(custom.doc, null) : spoken(TEMPLATES[template], lang === 'ar' ? (s) => ar[s] ?? s : undefined);
    if (!['open', 'limited', 'private'].includes(access)) throw bad('bad_access');
    const nm = text(name, 80, 'name_needed'),
      lead = leadId ?? ctx.user?.id ?? null;
    const id = insert('projects', {
      key: key ? checkKey(key) : suggestKey(nm),
      name: nm,
      kind: ['scrum', 'kanban'].includes(kind) ? kind : shape.kind,
      description: text(description, 2000),
      lead_id: lead,
      color: num(color) ?? count('projects') % 8,
      access,
      estimate: shape.estimate || 'points',
      perms: shape.perms || {},
      options: shape.options || {},
      created_at: ctx.at || now(),
      created_by: ctx.user?.id,
    });
    build(id, shape, ctx.at);
    for (const r of shape.rules || [])
      insert('automations', { project_id: id, name: r.name, doc: r.doc, owner_id: lead, created_at: ctx.at || now() });
    for (const u of uniq([ctx.user?.id, lead].filter(Boolean)))
      run('INSERT OR IGNORE INTO project_members (project_id,user_id,role) VALUES (?,?,?)', id, u, 'admin');
    audit(ctx, 'project', 'created', nm);
    metaChanged(id);
    return id;
  });
}
/** Open work, what was finished in two weeks and the last change, for the list of projects. */
export function numbers(u) {
  const ids = visibleProjects(u, { archived: true }).map((p) => p.id),
    out = {};
  if (!ids.length) return out;
  for (const r of all(
    `SELECT i.project_id p, sum(s.cat<>'done') open, sum(s.cat='done' AND i.resolved_at>=?) done, max(i.updated_at) at FROM items i JOIN statuses s ON s.id=i.status_id WHERE i.archived_at IS NULL AND i.project_id IN (${ids.join(',')}) AND ${visibleSql(u)} GROUP BY i.project_id`,
    addDays(today(), -14),
  ))
    out[r.p] = { open: r.open, done: r.done, at: r.at };
  return out;
}
/** A copy to try things in. Nothing done in it touches the real project. */
export function copyProject(ctx, id, { name, key, items = false, sandbox = false }) {
  const p = need(ctx.user, Number(id), 'manage');
  return tx(() => {
    const nid = insert('projects', {
      key: key ? checkKey(key) : suggestKey(name || `${p.name} copy`),
      name: text(name, 80) || `${p.name} (${sandbox ? 'sandbox' : 'copy'})`,
      kind: p.kind,
      description: p.description,
      lead_id: p.lead_id,
      color: p.color,
      icon: p.icon,
      access: sandbox ? 'private' : p.access,
      estimate: p.estimate,
      perms: p.perms,
      options: p.options,
      tabs: p.tabs,
      sandbox_of: sandbox ? p.id : null,
      created_at: now(),
      created_by: ctx.user.id,
    });
    const shape = shapeOf(p.id);
    if (sandbox && shape.welcome) shape.welcome = { ...shape.welcome, live: 0 };
    const made = build(nid, shape);
    for (const r of shape.rules)
      insert('automations', {
        project_id: nid,
        name: r.name,
        doc: r.doc,
        owner_id: ctx.user.id,
        enabled: sandbox ? 0 : 1,
        created_at: now(),
      });
    for (const m of all('SELECT * FROM project_members WHERE project_id=?', p.id))
      run('INSERT INTO project_members VALUES (?,?,?)', nid, m.user_id, m.role);
    run('INSERT OR REPLACE INTO project_members VALUES (?,?,?)', nid, ctx.user.id, 'admin');
    const covers = []; // [number of a test, id of the copied item]
    if (items) {
      const key2 = val('SELECT key FROM projects WHERE id=?', nid),
        sp = new Map(),
        vr = new Map(),
        map = new Map();
      const tn = new Map(all('SELECT id,name FROM types WHERE project_id=?', p.id).map((t) => [t.id, made.types.get(t.name)])),
        sn = new Map(all('SELECT id,name FROM statuses WHERE project_id=?', p.id).map((t) => [t.id, made.statuses.get(t.name)]));
      const fn = new Map(
          all('SELECT id,name FROM fields WHERE project_id=?', p.id).map((f) => [String(f.id), String(made.fields.get(f.name))]),
        ),
        cn = new Map(
          all(
            'SELECT c.id, n.id nid FROM components c JOIN components n ON n.name=c.name AND n.project_id=? WHERE c.project_id=?',
            nid,
            p.id,
          ).map((c) => [c.id, c.nid]),
        );
      for (const s of all('SELECT * FROM sprints WHERE project_id=?', p.id)) {
        const { id: old, ...r } = s;
        sp.set(old, insert('sprints', { ...r, project_id: nid }));
      }
      for (const v of all('SELECT * FROM versions WHERE project_id=?', p.id)) {
        const { id: old, ...r } = v;
        vr.set(old, insert('versions', { ...r, project_id: nid }));
      }
      const rows = all('SELECT * FROM items WHERE project_id=? AND archived_at IS NULL AND security_id IS NULL ORDER BY num', p.id);
      for (const r of rows) {
        const { id: old, ...x } = r;
        map.set(
          old,
          insert('items', {
            ...x,
            project_id: nid,
            key: `${key2}-${x.num}`,
            type_id: tn.get(x.type_id),
            status_id: sn.get(x.status_id),
            sprint_id: sp.get(x.sprint_id) ?? null,
            parent_id: null,
            fields: Object.fromEntries(Object.entries(J(x.fields, {})).map(([k, v]) => [fn.get(k) ?? k, v])),
            source: 'copy',
          }),
        );
      }
      for (const r of rows) {
        const n = map.get(r.id);
        if (r.parent_id) update('items', n, { parent_id: map.get(r.parent_id) ?? null });
        run('INSERT INTO item_labels SELECT ?, label FROM item_labels WHERE item_id=?', n, r.id);
        for (const c of all('SELECT component_id c FROM item_components WHERE item_id=?', r.id))
          if (cn.get(c.c)) run('INSERT INTO item_components VALUES (?,?)', n, cn.get(c.c));
        for (const v of all('SELECT * FROM item_versions WHERE item_id=?', r.id))
          if (vr.get(v.version_id)) run('INSERT INTO item_versions VALUES (?,?,?)', n, vr.get(v.version_id), v.kind);
        for (const v of all('SELECT sprint_id s FROM item_sprints WHERE item_id=?', r.id))
          if (sp.get(v.s)) run('INSERT INTO item_sprints VALUES (?,?)', n, sp.get(v.s));
        log(ctx, n, 'created', null, null);
        refreshSearch(n);
      }
      for (const l of all('SELECT * FROM links'))
        if (map.has(l.from_id) && map.has(l.to_id))
          insert('links', { kind: l.kind, from_id: map.get(l.from_id), to_id: map.get(l.to_id), created_at: now() });
      update('projects', nid, { seq: p.seq });
      for (const [old, n] of map)
        for (const x of all(
          'SELECT t.num FROM test_items x JOIN tests t ON t.id=x.test_id WHERE x.item_id=? AND t.archived_at IS NULL',
          old,
        ))
          covers.push([x.num, n]);
    }
    for (const t of all('SELECT * FROM tests WHERE project_id=? AND archived_at IS NULL', p.id))
      insert('tests', { ...t, id: undefined, project_id: nid, last: null, last_at: null });
    for (const [num_, n] of covers) run('INSERT INTO test_items SELECT id, ? FROM tests WHERE project_id=? AND num=?', n, nid, num_);
    update('projects', nid, { test_seq: p.test_seq });
    audit(ctx, 'project', sandbox ? 'sandbox made' : 'copied', p.name);
    metaChanged(nid);
    return nid;
  });
}
export function changeProject(ctx, id, b) {
  const p = need(ctx.user, Number(id), 'manage');
  const row = {};
  tx(() => {
    if (b.name !== undefined) row.name = text(b.name, 80, 'name_needed');
    if (b.description !== undefined) row.description = text(b.description, 2000);
    if (b.leadId !== undefined) row.lead_id = b.leadId;
    if (b.color !== undefined) row.color = num(b.color);
    if (b.icon !== undefined) row.icon = /^[a-z0-9-]{2,40}$/.test(b.icon || '') ? b.icon : null;
    if (b.kind !== undefined) {
      if (!['scrum', 'kanban'].includes(b.kind)) throw bad('bad_kind');
      row.kind = b.kind;
    }
    if (b.access !== undefined) {
      if (!['open', 'limited', 'private'].includes(b.access)) throw bad('bad_access');
      row.access = b.access;
      if (b.access !== p.access) audit(ctx, 'access', 'project access changed', p.name, `${p.access} > ${b.access}`);
    }
    if (b.estimate !== undefined) row.estimate = b.estimate === 'time' ? 'time' : 'points';
    if (b.defaultAssignee !== undefined) row.default_assignee = b.defaultAssignee === 'lead' ? 'lead' : 'none';
    if (b.perms) {
      const c = J(p.perms, {});
      for (const [k, v] of Object.entries(b.perms))
        if (k in ACTIONS && k !== 'manage' && ['viewer', 'member', 'admin'].includes(v)) c[k] = v;
      row.perms = c;
      audit(ctx, 'access', 'permissions changed', p.name, b.perms);
    }
    if (b.options) row.options = { ...J(p.options, {}), ...b.options };
    if (b.tabs !== undefined) row.tabs = b.tabs;
    if (b.key && b.key.toUpperCase() !== p.key) {
      row.key = checkKey(b.key, p.id);
      const o = row.options || J(p.options, {});
      row.options = { ...o, oldKeys: uniq([...(o.oldKeys || []), p.key]).filter((k) => k !== row.key) };
      update('projects', p.id, row);
      for (const i of all('SELECT id, num, key FROM items WHERE project_id=?', p.id)) {
        rekey(i.id, i.key, `${row.key}-${i.num}`);
        update('items', i.id, { key: `${row.key}-${i.num}` });
        refreshSearch(i.id);
      }
      audit(ctx, 'project', 'key changed', p.name, `${p.key} > ${row.key}`);
    }
    update('projects', p.id, row);
  });
  metaChanged(p.id);
}
export function archiveProject(ctx, id, on) {
  const p = need(ctx.user, Number(id), 'view');
  if (!isAdmin(ctx.user) && roleIn(ctx.user, p) !== 'admin') throw denied();
  update('projects', p.id, { archived_at: on ? now() : null });
  audit(ctx, 'project', on ? 'archived' : 'brought back', p.name);
  metaChanged(p.id);
}
export function removeProject(ctx, id, name) {
  const p = need(ctx.user, Number(id), 'view');
  if (!isAdmin(ctx.user) && !(p.sandbox_of && roleIn(ctx.user, p) === 'admin')) throw denied();
  if (norm(name) !== norm(p.name)) throw bad('name_mismatch');
  tx(() => {
    run('DELETE FROM projects WHERE id=?', p.id);
    run('UPDATE items SET parent_id=NULL WHERE parent_id IS NOT NULL AND parent_id NOT IN (SELECT id FROM items)');
    audit(ctx, 'project', 'deleted', p.name);
  });
  metaChanged(p.id);
}
export function setMember(ctx, id, userId, role) {
  const p = need(ctx.user, Number(id), 'manage'),
    u = get('SELECT * FROM users WHERE id=?', Number(userId));
  if (!u) throw bad('no_person');
  if (role && !['admin', 'member', 'viewer'].includes(role)) throw bad('bad_role');
  if (role) run('INSERT INTO project_members VALUES (?,?,?) ON CONFLICT DO UPDATE SET role=excluded.role', p.id, u.id, role);
  else run('DELETE FROM project_members WHERE project_id=? AND user_id=?', p.id, u.id);
  audit(ctx, 'access', role ? `role set to ${role}` : 'removed from project', p.name, u.name);
  metaChanged(p.id);
}

// ---- types, statuses and the workflow
export function saveType(ctx, pid, b, id) {
  const p = need(ctx.user, Number(pid), 'manage');
  const row = {};
  if (b.name !== undefined) row.name = text(b.name, 40, 'name_needed');
  if (b.icon !== undefined) row.icon = /^[a-z0-9-]{2,40}$/.test(b.icon) ? b.icon : 'square-check';
  if (b.color !== undefined) row.color = /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : '#2f6fd0';
  if (b.template !== undefined) row.template = b.template || null;
  if (b.sort !== undefined) row.sort = num(b.sort);
  if (row.name && get('SELECT 1 FROM types WHERE project_id=? AND lower(name)=lower(?) AND id<>?', p.id, row.name, id || 0))
    throw bad('name_taken');
  if (id) {
    own('types', id, p.id);
    update('types', id, row);
  } else {
    const level = Math.max(-1, Math.min(4, num(b.level) ?? 0));
    id = insert('types', { icon: 'square-check', color: '#2f6fd0', ...row, project_id: p.id, level, sort: sortNext('types', p.id) });
  }
  metaChanged(p.id);
  return id;
}
export function dropType(ctx, pid, id, to) {
  const p = need(ctx.user, Number(pid), 'manage'),
    t = own('types', id, p.id);
  const n = count('items WHERE type_id=?', t.id);
  tx(() => {
    if (n) {
      const o = own('types', to, p.id, 'pick_type');
      if (o.level !== t.level || o.id === t.id) throw bad('pick_same_level');
      run('UPDATE items SET type_id=? WHERE type_id=?', o.id, t.id);
    }
    if (t.level === 0 && count('types WHERE project_id=? AND level=0', p.id) < 2) throw bad('last_type');
    run('DELETE FROM types WHERE id=?', t.id);
    for (const w of all('SELECT * FROM workflows WHERE project_id=?', p.id))
      update('workflows', w.id, { types: J(w.types, []).filter((x) => x !== t.id) });
  });
  metaChanged(p.id);
}
/** Checks a workflow before it goes live. Statuses are given by id, or by name when new. */
function checkFlow(p, doc) {
  if (!Array.isArray(doc?.statuses) || !doc.statuses.length) throw bad('flow_empty');
  const ids = new Set(doc.statuses.map((s) => s.id));
  if (ids.size !== doc.statuses.length) throw bad('flow_twice');
  if (!ids.has(doc.start)) throw bad('flow_no_start');
  for (const t of doc.transitions || []) {
    if (!ids.has(t.to) || (t.from && t.from.some((f) => !ids.has(f)))) throw bad('flow_loose_arrow', { name: t.name });
    if (!text(t.name, 60)) throw bad('flow_name');
  }
  for (const s of doc.statuses) if (s.approval && (!ids.has(s.approval.yes) || !ids.has(s.approval.no))) throw bad('flow_approval');
  const seen = new Set([doc.start]);
  for (let grew = true; grew;) {
    grew = false;
    for (const t of doc.transitions || [])
      if (!seen.has(t.to) && (!t.from || t.from.some((f) => seen.has(f)))) {
        seen.add(t.to);
        grew = true;
      }
  }
  const lost = doc.statuses.filter((s) => !seen.has(s.id));
  if (lost.length) throw bad('flow_unreachable', { names: lost.map((s) => val('SELECT name FROM statuses WHERE id=?', s.id) || s.name) });
}
export function saveFlow(ctx, pid, id, { doc, name, types, draft, statuses = [], replace = {} }) {
  const p = need(ctx.user, Number(pid), 'manage'),
    w = id ? own('workflows', id, p.id) : null;
  if (draft) {
    update('workflows', w.id, { draft: draft === 'drop' ? null : doc });
    if (draft === 'drop') run('UPDATE workflows SET draft=NULL WHERE id=?', w.id);
    metaChanged(p.id);
    return w.id;
  }
  return tx(() => {
    const map = new Map(); // temporary ids of new statuses to real ones; changed names and colours too
    for (const s of statuses) {
      const nm = text(s.name, 40, 'name_needed');
      if (!['todo', 'prog', 'done'].includes(s.cat)) throw bad('bad_category');
      const twin = get('SELECT id FROM statuses WHERE project_id=? AND lower(name)=lower(?)', p.id, nm);
      if (typeof s.id === 'number' && s.id > 0) {
        own('statuses', s.id, p.id);
        if (twin && twin.id !== s.id) throw bad('name_taken');
        update('statuses', s.id, { name: nm, cat: s.cat });
      } else
        map.set(s.id, twin ? twin.id : insert('statuses', { project_id: p.id, name: nm, cat: s.cat, sort: sortNext('statuses', p.id) }));
    }
    const m = (x) => map.get(x) ?? x;
    const d = {
      start: m(doc.start),
      statuses: doc.statuses.map((s) => ({
        id: m(s.id),
        x: Math.round(s.x),
        y: Math.round(s.y),
        ...(s.approval ? { approval: { ...s.approval, yes: m(s.approval.yes), no: m(s.approval.no) } } : {}),
      })),
      transitions: (doc.transitions || []).map((t, n) => ({
        id: t.id || `t${n + 1}`,
        name: text(t.name, 60, 'flow_name'),
        from: t.from ? t.from.map(m) : null,
        to: m(t.to),
        ...(t.rules ? { rules: t.rules } : {}),
      })),
    };
    checkFlow(p, d);
    d.statuses.forEach((s, n) => {
      own('statuses', s.id, p.id);
      update('statuses', s.id, { sort: n });
    });
    const applies = (types ?? J(w?.types, [])).map(Number);
    const wid = w
      ? w.id
      : insert('workflows', { project_id: p.id, name: text(name, 60) || 'Workflow', types: applies, doc: d, updated_at: now() });
    if (w) {
      update('workflows', w.id, { doc: d, types: applies, updated_at: now(), ...(name ? { name: text(name, 60) } : {}) });
      run('UPDATE workflows SET draft=NULL WHERE id=?', w.id);
    }
    if (applies.length)
      for (const o of all('SELECT * FROM workflows WHERE project_id=? AND id<>?', p.id, wid)) {
        const left = J(o.types, []);
        if (left.some((t) => applies.includes(t))) update('workflows', o.id, { types: left.filter((t) => !applies.includes(t)) });
      }
    // Items in a status that left the workflow go where the person said, or to the nearest status of the same kind.
    for (const t of all('SELECT id FROM types WHERE project_id=?', p.id)) {
      const f = flowOf(p.id, t.id),
        inside = f.statuses.map((s) => s.id);
      for (const old of all(
        `SELECT DISTINCT i.status_id id, s.cat, s.name FROM items i JOIN statuses s ON s.id=i.status_id WHERE i.project_id=? AND i.type_id=? AND i.status_id NOT IN (${inside.join(',')})`,
        p.id,
        t.id,
      )) {
        const to = inside.includes(m(replace[old.id]))
          ? m(replace[old.id])
          : (inside.find((x) => val('SELECT cat FROM statuses WHERE id=?', x) === old.cat) ?? f.start);
        const s = get('SELECT * FROM statuses WHERE id=?', to);
        const ids = all('SELECT id FROM items WHERE project_id=? AND type_id=? AND status_id=?', p.id, t.id, old.id).map((x) => x.id);
        for (const i of ids) {
          update('items', i, {
            status_id: to,
            status_at: now(),
            ...(s.cat === 'done' && old.cat !== 'done' ? { resolved_at: now(), resolution: 'Done' } : {}),
          });
          if (s.cat !== 'done') run('UPDATE items SET resolved_at=NULL, resolution=NULL WHERE id=?', i);
          log({ ...ctx, via: 'workflow' }, i, 'status', old.id, to, old.name, s.name);
        }
        touched(ids);
      }
    }
    tidyStatuses(p.id);
    audit(ctx, 'workflow', 'published', p.name);
    metaChanged(p.id);
    return wid;
  });
}
export function dropFlow(ctx, pid, id) {
  const p = need(ctx.user, Number(pid), 'manage');
  own('workflows', id, p.id);
  if (count('workflows WHERE project_id=?', p.id) < 2) throw bad('last_flow');
  const rest = all('SELECT * FROM workflows WHERE project_id=? AND id<>? ORDER BY id', p.id, Number(id));
  tx(() => {
    run('DELETE FROM workflows WHERE id=?', Number(id));
    if (!rest.some((w) => !J(w.types, []).length)) update('workflows', rest[0].id, { types: [] });
    const w = rest[0];
    saveFlow(ctx, p.id, w.id, { doc: J(w.doc, {}) });
  });
}
/** Statuses no workflow uses any more go away; new ones get a column on every board. */
function tidyStatuses(projectId) {
  const used = new Set(
    all('SELECT doc FROM workflows WHERE project_id=?', projectId).flatMap((w) => J(w.doc, {}).statuses.map((s) => s.id)),
  );
  for (const s of all('SELECT id FROM statuses WHERE project_id=?', projectId))
    if (!used.has(s.id) && !count('items WHERE status_id=?', s.id)) run('DELETE FROM statuses WHERE id=?', s.id);
  const st = all('SELECT * FROM statuses WHERE project_id=? ORDER BY sort', projectId);
  for (const b of all('SELECT * FROM boards WHERE project_id=?', projectId)) {
    const c = J(b.config, {});
    const on = new Set(c.columns.flatMap((x) => x.statuses));
    c.columns.forEach((x) => {
      x.statuses = x.statuses.filter((s) => st.some((y) => y.id === s));
    });
    for (const s of st)
      if (!on.has(s.id) && !(c.hidden || []).includes(s.id)) {
        const twin = c.columns.find((x) => norm(x.name) === norm(s.name));
        if (twin) twin.statuses.push(s.id);
        else {
          const at = c.columns.findIndex((x) => x.statuses.some((y) => st.findIndex((z) => z.id === y) > st.indexOf(s)));
          c.columns.splice(at < 0 ? c.columns.length : at, 0, { name: s.name, statuses: [s.id], max: null });
        }
      }
    c.columns = c.columns.filter((x) => x.statuses.length);
    update('boards', b.id, { config: c });
  }
}
export function saveBoard(ctx, pid, b, id) {
  const p = need(ctx.user, Number(pid), 'manage');
  const ids = new Set(all('SELECT id FROM statuses WHERE project_id=?', p.id).map((s) => s.id));
  const cols = (b.columns || []).map((c) => ({
    name: text(c.name, 40, 'name_needed'),
    statuses: uniq(c.statuses.map(Number)).filter((s) => ids.has(s)),
    min: num(c.min),
    max: num(c.max),
  }));
  if (!cols.length) throw bad('board_empty');
  const on = cols.flatMap((c) => c.statuses);
  if (new Set(on).size !== on.length) throw bad('status_twice');
  const row = {
    name: text(b.name, 60) || 'Board',
    jql: text(b.jql, 2000),
    config: {
      columns: cols,
      hidden: [...ids].filter((s) => !on.includes(s)),
      swimlane: b.swimlane || 'none',
      quick: (b.quick || []).slice(0, 12).map((q) => ({ name: text(q.name, 40, 'name_needed'), jql: String(q.jql || '') })),
      show: b.show || [],
      colorBy: b.colorBy || 'none',
      hideDoneAfter: num(b.hideDoneAfter) ?? 14,
    },
  };
  if (id) {
    own('boards', id, p.id);
    update('boards', Number(id), row);
  } else id = insert('boards', { ...row, project_id: p.id, sort: sortNext('boards', p.id) });
  if (!row.jql) run('UPDATE boards SET jql=NULL WHERE id=?', id);
  metaChanged(p.id);
  return id;
}
export function dropBoard(ctx, pid, id) {
  const p = need(ctx.user, Number(pid), 'manage');
  own('boards', id, p.id);
  if (count('boards WHERE project_id=?', p.id) < 2) throw bad('last_board');
  run('DELETE FROM boards WHERE id=?', Number(id));
  metaChanged(p.id);
}

// ---- fields, components, who may see
const KINDS = ['text', 'long', 'number', 'date', 'select', 'multi', 'user', 'url', 'yes'];
export function saveField(ctx, pid, b, id) {
  const p = pid ? need(ctx.user, Number(pid), 'manage') : null;
  if (!p && !isAdmin(ctx.user)) throw denied();
  const row = {};
  if (b.name !== undefined) row.name = text(b.name, 60, 'name_needed');
  if (b.help !== undefined) row.help = text(b.help, 300) ?? '';
  if (b.required !== undefined) row.required = b.required ? 1 : 0;
  if (b.types !== undefined) row.types = b.types.map(Number);
  if (b.options !== undefined) row.options = uniq(b.options.map((o) => text(o, 80)).filter(Boolean));
  if (b.sort !== undefined) row.sort = num(b.sort);
  if (
    row.name &&
    get(
      'SELECT 1 FROM fields WHERE (project_id IS ? OR project_id IS NULL) AND lower(name)=lower(?) AND id<>?',
      p?.id ?? null,
      row.name,
      id || 0,
    )
  )
    throw bad('name_taken');
  if (id) {
    if (!get('SELECT 1 FROM fields WHERE id=? AND project_id IS ?', Number(id), p?.id ?? null)) throw missing();
    update('fields', Number(id), row);
  } else {
    if (!KINDS.includes(b.kind)) throw bad('bad_kind');
    if (['select', 'multi'].includes(b.kind) && !row.options?.length) throw bad('options_needed');
    id = insert('fields', { ...row, project_id: p?.id ?? null, kind: b.kind, sort: p ? sortNext('fields', p.id) : 0 });
  }
  metaChanged(p?.id);
  return id;
}
export function dropField(ctx, pid, id) {
  const p = pid ? need(ctx.user, Number(pid), 'manage') : null;
  if (!p && !isAdmin(ctx.user)) throw denied();
  if (!run('DELETE FROM fields WHERE id=? AND project_id IS ?', Number(id), p?.id ?? null).changes) throw missing();
  run(`UPDATE items SET fields=json_remove(fields,'$."${Number(id)}"') WHERE json_extract(fields,'$."${Number(id)}"') IS NOT NULL`);
  metaChanged(p?.id);
}
export function saveComponent(ctx, pid, b, id) {
  const p = need(ctx.user, Number(pid), 'manage');
  const row = {
    name: text(b.name, 60, 'name_needed'),
    description: text(b.description, 500) ?? '',
    lead_id: b.leadId ?? null,
    assign: b.assign === 'lead' ? 'lead' : 'project',
  };
  if (get('SELECT 1 FROM components WHERE project_id=? AND lower(name)=lower(?) AND id<>?', p.id, row.name, id || 0))
    throw bad('name_taken');
  if (id) {
    own('components', id, p.id);
    update('components', Number(id), row);
  } else id = insert('components', { ...row, project_id: p.id });
  metaChanged(p.id);
  return id;
}
export function dropComponent(ctx, pid, id) {
  const p = need(ctx.user, Number(pid), 'manage');
  own('components', id, p.id);
  tx(() => {
    run('DELETE FROM item_components WHERE component_id=?', Number(id));
    run('DELETE FROM components WHERE id=?', Number(id));
  });
  metaChanged(p.id);
}
export function saveLevel(ctx, pid, b, id) {
  const p = need(ctx.user, Number(pid), 'manage');
  const m = b.members || {};
  const row = {
    name: text(b.name, 60, 'name_needed'),
    members: {
      users: (m.users || []).map(Number),
      teams: (m.teams || []).map(Number),
      roles: (m.roles || []).filter((r) => ['admin', 'member', 'viewer'].includes(r)),
      reporter: !!m.reporter,
      assignee: !!m.assignee,
    },
  };
  if (id) {
    own('security_levels', id, p.id);
    update('security_levels', Number(id), row);
  } else id = insert('security_levels', { ...row, project_id: p.id });
  audit(ctx, 'access', 'who-can-see level saved', `${p.name}: ${row.name}`);
  metaChanged(p.id);
  return id;
}
export function dropLevel(ctx, pid, id) {
  const p = need(ctx.user, Number(pid), 'manage'),
    l = own('security_levels', id, p.id);
  if (count('items WHERE security_id=?', l.id)) throw bad('level_in_use');
  run('DELETE FROM security_levels WHERE id=?', l.id);
  audit(ctx, 'access', 'who-can-see level deleted', `${p.name}: ${l.name}`);
  metaChanged(p.id);
}

// ---- sprints
export function saveSprint(ctx, pid, b, id) {
  const p = need(ctx.user, Number(pid), 'sprint');
  const s = id ? own('sprints', id, p.id) : null;
  const row = {};
  if (b.name !== undefined || !s) row.name = text(b.name, 60) || `Sprint ${count('sprints WHERE project_id=?', p.id) + 1}`;
  if (b.goal !== undefined) row.goal = text(b.goal, 500) ?? '';
  if (b.start !== undefined) row.start_date = day(b.start);
  if (b.end !== undefined) row.end_date = day(b.end);
  if (b.retro !== undefined) row.retro = b.retro;
  if (b.sort !== undefined) row.sort = num(b.sort);
  const a = row.start_date ?? s?.start_date,
    z = row.end_date ?? s?.end_date;
  if (a && z && a > z) throw bad('start_after_due');
  if (s) update('sprints', s.id, row);
  else {
    id = insert('sprints', { ...row, project_id: p.id, sort: sortNext('sprints', p.id) });
    emit({ type: 'sprint.created', sprintId: id, projectId: p.id, userId: ctx.user.id, via: ctx.via || 'user', chain: ctx.chain || [] });
  }
  metaChanged(p.id);
  return Number(id);
}
export function startSprint(ctx, pid, id, b) {
  const p = need(ctx.user, Number(pid), 'sprint'),
    s = own('sprints', id, p.id);
  if (s.state !== 'future') throw bad('sprint_not_future');
  if (!J(p.options, {}).parallelSprints && count("sprints WHERE project_id=? AND state='active'", p.id)) throw bad('sprint_running');
  if (!count('items WHERE sprint_id=?', s.id)) throw bad('sprint_empty');
  const start = day(b.start) || s.start_date || today(),
    end = day(b.end) || s.end_date || addDays(start, 13);
  if (start > end) throw bad('start_after_due');
  update('sprints', s.id, {
    name: text(b.name, 60) || s.name,
    goal: b.goal === undefined ? s.goal : (text(b.goal, 500) ?? ''),
    state: 'active',
    start_date: start,
    end_date: end,
    started_at: ctx.at || now(),
  });
  emit({ type: 'sprint.started', sprintId: s.id, projectId: p.id, userId: ctx.user.id, via: ctx.via || 'user', chain: ctx.chain || [] });
  metaChanged(p.id);
  return s.id;
}
export function completeSprint(ctx, pid, id, { to = 'backlog' }) {
  const p = need(ctx.user, Number(pid), 'sprint'),
    s = own('sprints', id, p.id);
  if (s.state !== 'active') throw bad('sprint_not_active');
  let next = null;
  return tx(() => {
    if (to === 'new') next = saveSprint(ctx, p.id, {});
    else if (to !== 'backlog') {
      const t = own('sprints', to, p.id, 'no_sprint');
      if (t.state === 'closed' || t.id === s.id) throw bad('sprint_closed');
      next = t.id;
    }
    update('sprints', s.id, { state: 'closed', closed_at: ctx.at || now() });
    const left = all(
      "SELECT i.* FROM items i JOIN statuses st ON st.id=i.status_id WHERE i.sprint_id=? AND st.cat<>'done' AND i.archived_at IS NULL ORDER BY i.rank",
      s.id,
    );
    for (const i of left) change({ ...ctx, silent: true }, i, { sprintId: next });
    touched(left.map((i) => i.id));
    emit({
      type: 'sprint.completed',
      sprintId: s.id,
      projectId: p.id,
      userId: ctx.user.id,
      via: ctx.via || 'user',
      chain: ctx.chain || [],
    });
    metaChanged(p.id);
    return {
      moved: left.length,
      to: next,
      done: count("items i JOIN statuses st ON st.id=i.status_id WHERE i.sprint_id=? AND st.cat='done'", s.id),
    };
  });
}
export function reopenSprint(ctx, pid, id) {
  const p = need(ctx.user, Number(pid), 'sprint'),
    s = own('sprints', id, p.id);
  if (s.state !== 'closed') throw bad('sprint_not_closed');
  if (!J(p.options, {}).parallelSprints && count("sprints WHERE project_id=? AND state='active'", p.id)) throw bad('sprint_running');
  run("UPDATE sprints SET state='active', closed_at=NULL WHERE id=?", s.id);
  metaChanged(p.id);
}
export function dropSprint(ctx, pid, id) {
  const p = need(ctx.user, Number(pid), 'sprint'),
    s = own('sprints', id, p.id);
  if (s.state === 'closed') throw bad('sprint_closed');
  tx(() => {
    for (const i of all('SELECT * FROM items WHERE sprint_id=?', s.id)) {
      change({ ...ctx, silent: true }, i, { sprintId: null });
      touched([i.id]);
    }
    run('DELETE FROM sprints WHERE id=?', s.id);
  });
  metaChanged(p.id);
}

// ---- releases
export function saveRelease(ctx, pid, b, id) {
  const p = need(ctx.user, Number(pid), 'release'),
    v = id ? own('versions', id, p.id) : null;
  const row = {};
  if (b.name !== undefined || !v) row.name = text(b.name, 60, 'name_needed');
  if (b.description !== undefined) row.description = text(b.description, 1000) ?? '';
  if (b.start !== undefined) row.start_date = day(b.start);
  if (b.date !== undefined) row.release_date = day(b.date);
  if (b.ownerId !== undefined) row.owner_id = b.ownerId;
  if (b.notes !== undefined) row.notes = b.notes;
  if (b.sort !== undefined) row.sort = num(b.sort);
  if (b.status === 'archived' || (b.status === 'open' && v?.status === 'archived')) row.status = b.status;
  if (row.name && get('SELECT 1 FROM versions WHERE project_id=? AND lower(name)=lower(?) AND id<>?', p.id, row.name, id || 0))
    throw bad('name_taken');
  if (v) update('versions', v.id, row);
  else {
    id = insert('versions', { ...row, project_id: p.id, sort: sortNext('versions', p.id) });
    emit({ type: 'release.created', releaseId: id, projectId: p.id, userId: ctx.user.id, via: ctx.via || 'user', chain: ctx.chain || [] });
  }
  metaChanged(p.id);
  return Number(id);
}
export function release(ctx, pid, id, { to, undo }) {
  const p = need(ctx.user, Number(pid), 'release'),
    v = own('versions', id, p.id);
  return tx(() => {
    if (undo) {
      run("UPDATE versions SET status='open', released_at=NULL WHERE id=?", v.id);
      metaChanged(p.id);
      return { moved: 0 };
    }
    if (v.status === 'released') throw bad('already_released');
    const open = all(
      "SELECT i.id FROM items i JOIN statuses s ON s.id=i.status_id JOIN item_versions x ON x.item_id=i.id AND x.kind='fix' WHERE x.version_id=? AND s.cat<>'done' AND i.archived_at IS NULL",
      v.id,
    ).map((x) => x.id);
    if (to) {
      const t = own('versions', to, p.id, 'no_release');
      if (t.id === v.id) throw bad('no_release');
      for (const i of open) {
        run("DELETE FROM item_versions WHERE item_id=? AND version_id=? AND kind='fix'", i, v.id);
        run("INSERT OR IGNORE INTO item_versions VALUES (?,?,'fix')", i, t.id);
        log(ctx, i, 'release', v.id, t.id, v.name, t.name);
      }
      touched(open);
    }
    update('versions', v.id, { status: 'released', released_at: ctx.at || now(), release_date: v.release_date || today() });
    const who = all('SELECT DISTINCT w.user_id FROM watchers w JOIN item_versions x ON x.item_id=w.item_id WHERE x.version_id=?', v.id).map(
      (x) => x.user_id,
    );
    notify(ctx, who, 'released', null, { projectId: p.id, name: `${p.name} ${v.name}`, releaseId: v.id });
    emit({
      type: 'release.released',
      releaseId: v.id,
      projectId: p.id,
      userId: ctx.user.id,
      via: ctx.via || 'user',
      chain: ctx.chain || [],
    });
    metaChanged(p.id);
    return { moved: to ? open.length : 0, left: to ? 0 : open.length };
  });
}
export function dropRelease(ctx, pid, id, to) {
  const p = need(ctx.user, Number(pid), 'release'),
    v = own('versions', id, p.id);
  if (to) own('versions', to, p.id, 'no_release');
  const ids = all('SELECT item_id id FROM item_versions WHERE version_id=?', v.id).map((x) => x.id);
  tx(() => {
    if (to) run('INSERT OR IGNORE INTO item_versions SELECT item_id, ?, kind FROM item_versions WHERE version_id=?', Number(to), v.id);
    run('DELETE FROM item_versions WHERE version_id=?', v.id);
    run('DELETE FROM versions WHERE id=?', v.id);
  });
  touched(ids);
  metaChanged(p.id);
}
export function share(ctx, pid, on) {
  const p = need(ctx.user, Number(pid), 'manage');
  const t = on ? p.share_token || token(18) : null;
  run('UPDATE projects SET share_token=? WHERE id=?', t, p.id);
  audit(ctx, 'access', on ? 'client link opened' : 'client link closed', p.name);
  metaChanged(p.id);
  return t;
}
