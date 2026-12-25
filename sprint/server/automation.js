// Rules: when something happens, check, then act. A rule works with the rights of the person who owns it.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { all, get, insert, J, run, setSetting, setting, tx, update, val } from './db.js';
import { can, isAdmin, need, project, visibleSql } from './access.js';
import { audit } from './audit.js';
import { metaChanged, on } from './bus.js';
import * as items from './items.js';
import { compile } from './jql.js';
import { roundScope } from './quality.js';
import {
  addDays,
  bad,
  dayOf,
  denied,
  dow,
  isDay,
  isWorkday,
  missing,
  norm,
  now,
  plain,
  startOf,
  textHtml,
  today,
  token,
  uniq,
} from './util.js';
import { firstName } from '../shared/names.js';

export const TRIGGERS = [
  'item.created',
  'item.moved',
  'item.updated',
  'item.assigned',
  'item.commented',
  'item.linked',
  'item.worked',
  'boxes.done',
  'approval.done',
  'form.answered',
  'sprint.created',
  'sprint.started',
  'sprint.completed',
  'release.created',
  'release.released',
  'test.failed',
  'round.closed',
  'branch.created',
  'commit.pushed',
  'pr.opened',
  'pr.merged',
  'pr.closed',
  'build.done',
  'deploy.done',
  'schedule',
  'webhook',
  'manual',
];
export const ACTS = ['move', 'edit', 'assign', 'comment', 'create', 'subtasks', 'link', 'notify', 'request', 'archive', 'log'];
const base = () => (process.env.PUBLIC_URL || '').replace(/\/$/, '');

// ---- values that rules can use: {{item.key}}, {{today+3}}, {{change.to}}
const person = (id) => {
  const u = id ? get('SELECT id, name FROM users WHERE id=?', id) : null;
  return u ? { name: u.name, first: firstName(u.name), toString: () => u.name } : { name: '', first: '', toString: () => '' };
};
function itemScope(id) {
  const i = get('SELECT * FROM items WHERE id=?', id);
  if (!i) return null;
  const name = (t, x) => (x ? (get(`SELECT name FROM ${t} WHERE id=?`, x)?.name ?? '') : '');
  const list = (sql) =>
    all(sql, i.id)
      .map((r) => r.name)
      .join(', ');
  const p = i.parent_id && get('SELECT key, summary FROM items WHERE id=?', i.parent_id);
  const pr = project(i.project_id);
  const fields = {};
  for (const f of all('SELECT id, name, kind FROM fields WHERE project_id=? OR project_id IS NULL', i.project_id)) {
    const v = J(i.fields, {})[f.id];
    fields[norm(f.name)] = f.kind === 'user' ? person(v).name : [].concat(v ?? '').join(', ');
  }
  return {
    id: i.id,
    key: i.key,
    summary: i.summary,
    description: plain(i.description),
    url: `${base()}/#/i/${i.key}`,
    type: name('types', i.type_id),
    status: name('statuses', i.status_id),
    priority: items.PRIORITIES[i.priority - 1],
    assignee: person(i.assignee_id),
    reporter: person(i.reporter_id),
    points: i.points ?? '',
    due: i.due_date ?? '',
    start: i.start_date ?? '',
    created: dayOf(i.created_at),
    resolution: i.resolution ?? '',
    sprint: name('sprints', i.sprint_id),
    team: name('teams', i.team_id),
    labels: all('SELECT label FROM item_labels WHERE item_id=?', i.id)
      .map((l) => l.label)
      .join(', '),
    component: list('SELECT c.name FROM item_components x JOIN components c ON c.id=x.component_id WHERE x.item_id=?'),
    release: list("SELECT v.name FROM item_versions x JOIN versions v ON v.id=x.version_id WHERE x.kind='fix' AND x.item_id=?"),
    parent: { key: p?.key ?? '', summary: p?.summary ?? '', toString: () => p?.key ?? '' },
    project: { key: pr.key, name: pr.name, toString: () => pr.name },
    checklist: `${i.ticked}/${i.boxes}`,
    children: String(val('SELECT count(*) FROM items WHERE parent_id=? AND archived_at IS NULL', i.id)),
    openChildren: String(
      val(
        "SELECT count(*) FROM items c JOIN statuses s ON s.id=c.status_id WHERE c.parent_id=? AND s.cat<>'done' AND c.archived_at IS NULL",
        i.id,
      ),
    ),
    field: fields,
  };
}
export function fill(text, scope, as = 'text') {
  const safe = {
    text: (s) => s,
    jql: (s) => s.replace(/["\\]/g, '\\$&'),
    json: (s) => JSON.stringify(s).slice(1, -1),
    url: encodeURIComponent,
  }[as];
  return String(text ?? '').replace(/\{\{\s*([^{}|]+?)\s*(?:\|([^{}]*))?\}\}/g, (_, path, other) => {
    const m = /^(.*?)([+-]\d+)?$/.exec(path);
    let v =
      m[1].trim() === 'today'
        ? today()
        : m[1].trim() === 'now'
          ? now()
          : m[1]
              .trim()
              .split('.')
              .reduce(
                (o, k, n, a) =>
                  o == null
                    ? undefined
                    : a[n - 1] === 'field'
                      ? (o[norm(a.slice(n).join('.'))] ?? o[k])
                      : typeof o === 'object' && Object.hasOwn(o, k)
                        ? o[k]
                        : typeof o === 'object' && Object.hasOwn(o, norm(k))
                          ? o[norm(k)]
                          : undefined,
                scope,
              );
    if (m[2] && isDay(String(v))) v = addDays(String(v), Number(m[2]));
    else if (m[2]) v = path.split('.').reduce((o, k) => o?.[k], scope);
    const s =
      v == null || v === '' ? (other ?? '') : typeof v === 'object' && !Object.hasOwn(v, 'toString') ? JSON.stringify(v) : String(v);
    return safe(s);
  });
}

// ---- checks
const matches = (st, jql) => {
  const c = compile(fill(jql, st.scope, 'jql'), st.ctx.user);
  return !!get(`SELECT 1 FROM items i JOIN statuses s ON s.id=i.status_id WHERE i.id=? AND ${c.sql}`, st.item, ...c.args);
};
function test(c, st) {
  if (c.kind === 'compare') {
    const a = norm(fill(c.left, st.scope)),
      b = norm(fill(c.right, st.scope)),
      x = Number(a),
      y = Number(b),
      both = a !== '' && b !== '' && !Number.isNaN(x) && !Number.isNaN(y);
    return (
      {
        is: () => a === b,
        isnot: () => a !== b,
        has: () => a.includes(b),
        hasnot: () => !a.includes(b),
        more: () => (both ? x > y : a > b),
        less: () => (both ? x < y : a < b),
        empty: () => !a,
        filled: () => !!a,
      }[c.op]?.() ?? false
    );
  }
  if (c.kind === 'who') {
    const u = st.scope.actorId,
      i = st.item && get('SELECT assignee_id, reporter_id FROM items WHERE id=?', st.item);
    const hit = (c.is || []).some((w) =>
      w === 'assignee' ? i?.assignee_id === u : w === 'reporter' ? i?.reporter_id === u : Number(w) === u,
    );
    return c.not ? !hit : hit;
  }
  if (!c.jql) return true;
  if (!st.item) return false;
  return matches(st, c.jql);
}
function related(s, st) {
  const u = st.ctx.user,
    see = (rows) => rows.filter((r) => get(`SELECT 1 FROM items i WHERE i.id=? AND ${visibleSql(u)}`, r.id)).map((r) => r.id);
  const i = st.item && get('SELECT * FROM items WHERE id=?', st.item);
  let ids = [];
  if (s.of === 'search') ids = items.search(u, fill(s.jql || '', st.scope, 'jql'), { limit: 200 }).items.map((x) => x.id);
  else if (s.of === 'sprint')
    ids = see(all('SELECT id FROM items WHERE sprint_id=? AND archived_at IS NULL', st.sprintId ?? i?.sprint_id ?? 0));
  else if (s.of === 'release') ids = see(all("SELECT item_id id FROM item_versions WHERE version_id=? AND kind='fix'", st.releaseId ?? 0));
  else if (i)
    ids = see(
      s.of === 'parent'
        ? all('SELECT id FROM items WHERE id=?', i.parent_id || 0)
        : s.of === 'children'
          ? all('SELECT id FROM items WHERE parent_id=? AND archived_at IS NULL', i.id)
          : s.of === 'siblings'
            ? all('SELECT id FROM items WHERE parent_id=? AND id<>? AND archived_at IS NULL', i.parent_id || 0, i.id)
            : s.of === 'blocked'
              ? all("SELECT to_id id FROM links WHERE kind='blocks' AND from_id=?", i.id)
              : all('SELECT CASE WHEN from_id=? THEN to_id ELSE from_id END id FROM links WHERE from_id=? OR to_id=?', i.id, i.id, i.id),
    );
  if (s.of !== 'search' && s.jql) ids = ids.filter((id) => matches({ ...st, item: id }, s.jql));
  return uniq(ids).slice(0, 200);
}

// ---- actions
const byName = (table, projectId, name, code) => {
  const r = all(`SELECT * FROM ${table} WHERE project_id=?`, projectId).find((x) => norm(x.name) === norm(name));
  if (!r) throw bad(code, { name });
  return r;
};
const openLoad = (userId) =>
  val(
    "SELECT COALESCE(sum(COALESCE(i.points,1)),0) FROM items i JOIN statuses s ON s.id=i.status_id WHERE i.assignee_id=? AND s.cat<>'done' AND i.archived_at IS NULL",
    userId,
  );
function pick(a, i, st) {
  const p = project(i.project_id);
  if (a.how === 'reporter') return i.reporter_id;
  if (a.how === 'lead') return p.lead_id;
  if (a.how === 'none') return null;
  if (a.how === 'actor') return st.scope.actorId ?? null;
  if (a.how === 'user') return Number(a.userId);
  const pool = all(
    a.teamId
      ? 'SELECT u.id FROM team_members m JOIN users u ON u.id=m.user_id WHERE m.team_id=? AND u.active=1 ORDER BY u.id'
      : "SELECT u.id FROM project_members m JOIN users u ON u.id=m.user_id WHERE m.project_id=? AND m.role<>'viewer' AND u.active=1 ORDER BY u.id",
    a.teamId ? Number(a.teamId) : p.id,
  ).map((u) => u.id);
  if (!pool.length) throw bad('nobody_to_assign');
  if (a.how === 'balanced') return pool.map((u) => [openLoad(u), u]).sort((x, y) => x[0] - y[0])[0][1];
  const k = `round:${st.rule.id}`,
    last = setting(k, null),
    next = pool[(pool.indexOf(last) + 1) % pool.length];
  setSetting(k, next);
  return next;
}
function patchOf(set, i, st) {
  const out = {},
    p = i.project_id,
    f = (v) => fill(v, st.scope);
  for (const [k, v] of Object.entries(set || {})) {
    if (k === 'priority') out.priority = Number(v);
    else if (k === 'points') out.points = v === '' ? null : Number(f(v));
    else if (k === 'due' || k === 'start') out[k] = /^[+-]?\d+$/.test(v) ? addDays(today(), Number(v)) : f(v) || null;
    else if (k === 'addLabels' || k === 'removeLabels') {
      const cur = out.labels || all('SELECT label FROM item_labels WHERE item_id=?', i.id).map((l) => l.label),
        l = [].concat(v).map(f);
      out.labels = k === 'addLabels' ? uniq([...cur, ...l]) : cur.filter((x) => !l.map(norm).includes(norm(x)));
    } else if (k === 'sprint')
      out.sprintId =
        v === 'none'
          ? null
          : v === 'current'
            ? (get("SELECT id FROM sprints WHERE project_id=? AND state='active'", p)?.id ??
              (() => {
                throw bad('no_active_sprint');
              })())
            : v === 'next'
              ? (get("SELECT id FROM sprints WHERE project_id=? AND state='future' ORDER BY sort, id", p)?.id ??
                (() => {
                  throw bad('no_next_sprint');
                })())
              : byName('sprints', p, f(v), 'no_sprint').id;
    else if (k === 'release') out.releases = v ? [byName('versions', p, f(v), 'no_release').id] : [];
    else if (k === 'team') out.teamId = v ? Number(v) : null;
    else if (k === 'flagged') out.flagged = !!v;
    else if (k === 'summary') out.summary = f(v);
    else if (k === 'description') out.description = textHtml(f(v));
    else if (k === 'component') out.components = v ? [byName('components', p, f(v), 'no_component').id] : [];
    else if (k === 'security') out.securityId = v ? byName('security_levels', p, v, 'no_level').id : null;
    else if (k.startsWith('field:')) out.fields = { ...out.fields, [k.slice(6)]: typeof v === 'string' ? f(v) : v };
  }
  return out;
}
function act(a, st) {
  const i = st.item ? get('SELECT * FROM items WHERE id=?', st.item) : null;
  const { ctx } = st,
    say = (code, ...args) => st.log.push({ ok: true, code, args }),
    refresh = () => {
      if (st.item) st.scope.item = itemScope(st.item);
    };
  if (['move', 'edit', 'assign', 'comment', 'subtasks', 'link', 'archive'].includes(a.kind) && !i) throw bad('needs_item');
  if (a.kind === 'move') {
    const to = byName('statuses', i.project_id, fill(a.to, st.scope), 'no_status');
    if (to.id === i.status_id) return say('already', i.key, to.name);
    items.move(ctx, i.id, { to: to.id, resolution: a.resolution });
    say('moved', i.key, to.name);
  } else if (a.kind === 'edit') {
    const p = patchOf(a.set, i, st);
    items.change(ctx, i.id, p);
    say('edited', i.key, Object.keys(a.set || {}).join(', '));
  } else if (a.kind === 'assign') {
    const u = pick(a, i, st);
    items.change(ctx, i.id, { assigneeId: u });
    say('assigned', i.key, person(u).name || '-');
  } else if (a.kind === 'comment') {
    items.comment(ctx, i.id, { body: textHtml(fill(a.text, st.scope)), teamOnly: a.teamOnly });
    say('commented', i.key);
  } else if (a.kind === 'create') {
    const pid = a.projectId ? Number(a.projectId) : (i?.project_id ?? st.projectId);
    const t = byName('types', pid, a.type || 'Task', 'no_type');
    const id = items.create(
      { ...ctx, loose: true },
      {
        projectId: pid,
        typeId: t.id,
        summary: fill(a.summary, st.scope),
        description: textHtml(fill(a.description, st.scope)),
        priority: a.priority ? Number(a.priority) : 3,
        parentId: a.under === 'this' ? i?.id : a.under === 'same' ? i?.parent_id : null,
        assigneeId: a.assignee === 'same' ? i?.assignee_id : a.assignee ? Number(a.assignee) : null,
        labels: a.labels || [],
      },
    );
    if (a.link && i) items.link(ctx, id, { kind: a.link, to: i.id });
    say('created', val('SELECT key FROM items WHERE id=?', id));
  } else if (a.kind === 'subtasks') {
    const t = get('SELECT * FROM types WHERE project_id=? AND level=-1 ORDER BY sort', i.project_id);
    if (!t) throw bad('no_type');
    const have = all('SELECT summary FROM items WHERE parent_id=?', i.id).map((x) => norm(x.summary));
    const list = [];
    for (const x of (a.list || []).map((y) => fill(y, st.scope).trim()))
      if (x && !have.includes(norm(x))) {
        list.push(x);
        have.push(norm(x));
      }
    for (const s of list)
      items.create(
        { ...ctx, loose: true },
        { projectId: i.project_id, typeId: t.id, parentId: i.id, summary: s, assigneeId: a.same ? i.assignee_id : null },
      );
    say('subtasks', i.key, list.length);
  } else if (a.kind === 'link') {
    items.link(ctx, i.id, { kind: a.link, to: fill(a.to, st.scope) });
    say('linked', i.key, fill(a.to, st.scope));
  } else if (a.kind === 'notify') {
    const p = i ? project(i.project_id) : st.projectId ? project(st.projectId) : null;
    const to = uniq(
      (a.to || [])
        .flatMap((w) =>
          w === 'assignee'
            ? i?.assignee_id
            : w === 'reporter'
              ? i?.reporter_id
              : w === 'lead'
                ? p?.lead_id
                : w === 'watchers' && i
                  ? all('SELECT user_id FROM watchers WHERE item_id=?', i.id).map((x) => x.user_id)
                  : w === 'actor'
                    ? st.scope.actorId
                    : w === 'project' && p
                      ? all('SELECT user_id FROM project_members WHERE project_id=?', p.id).map((x) => x.user_id)
                      : String(w).startsWith('team:')
                        ? all('SELECT user_id FROM team_members WHERE team_id=?', Number(w.slice(5))).map((x) => x.user_id)
                        : Number(w) || [],
        )
        .filter(Boolean),
    );
    items.notify(ctx, to, 'rule', i?.id ?? null, { text: fill(a.text, st.scope).slice(0, 1000), rule: st.rule.name, projectId: p?.id });
    say('notified', to.map((u) => person(u).name).join(', ') || '-');
  } else if (a.kind === 'request') {
    const url = fill(a.url, st.scope, 'url').replace(/^https?%3A%2F%2F/i, (m) => decodeURIComponent(m)),
      body = a.body ? fill(a.body, st.scope, 'json') : null;
    if (st.dry) return say('would_send', url);
    const line = { ok: true, code: 'sending', args: [url] };
    st.log.push(line);
    st.later.push(() =>
      send(url, a.method || 'POST', body, a.headers).then(
        (r) => {
          line.code = 'sent';
          line.args = [url, r];
          line.ok = r < 400;
        },
        (e) => {
          line.ok = false;
          line.code = ['blocked_address', 'demo_sends_nothing'].includes(e.code) ? e.code : 'not_sent';
          line.args = [url, e.message];
        },
      ),
    );
  } else if (a.kind === 'archive') {
    items.archive(ctx, i.id, true);
    say('archived', i.key);
  } else if (a.kind === 'log') say('note', fill(a.text, st.scope).slice(0, 500));
  else throw bad('no_action');
  st.did = true;
  refresh();
}
// Rules may only call public addresses, so nobody can reach other systems on the server through one.
export const isPrivate = (ip) => {
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    const v4 = /::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(l);
    return v4 ? isPrivate(v4[1]) : l === '::1' || l === '::' || /^f[cd]|^fe[89ab]|^ff|^64:ff9b|^2002:/.test(l) || l.startsWith('::ffff:');
  }
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b < 128) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b < 32) ||
    (a === 192 && (b === 168 || b === 0)) ||
    (a === 198 && (b === 18 || b === 19))
  );
};
export function send(url, method, body, headers = {}) {
  return new Promise((ok, no) => {
    if (process.env.DEMO === '1') return no(bad('demo_sends_nothing'));
    let u;
    try {
      u = new URL(url);
    } catch {
      return no(bad('bad_url'));
    }
    if (!['http:', 'https:'].includes(u.protocol)) return no(bad('bad_url'));
    const open = process.env.ALLOW_LOCAL_REQUESTS === '1';
    const blocked = () => Object.assign(new Error('blocked_address'), { code: 'blocked_address' });
    if (!open && net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && isPrivate(u.hostname.replace(/^\[|\]$/g, ''))) return no(blocked());
    const lookup = (h, o, cb) =>
      dns.lookup(h, { ...o, all: true }, (e, l) => {
        if (e) return cb(e);
        if (!open && l.some((x) => isPrivate(x.address))) return cb(blocked());
        o.all ? cb(null, l) : cb(null, l[0].address, l[0].family);
      });
    const r = (u.protocol === 'https:' ? https : http).request(
      u,
      {
        method,
        lookup,
        timeout: 10000,
        headers: {
          'user-agent': 'DigiTell-Sprint',
          ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}),
          ...headers,
        },
      },
      (res) => {
        res.resume();
        ok(res.statusCode);
      },
    );
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.on('error', no);
    r.end(body || undefined);
  });
}

// ---- running
function steps(list, st) {
  for (const s of list || []) {
    if (s.t === 'cond') {
      if (!test(s, st)) {
        st.log.push({ ok: null, code: 'stopped', args: [s.jql || `${s.left ?? ''} ${s.op ?? ''} ${s.right ?? ''}`.trim()] });
        return;
      }
    } else if (s.t === 'if') steps((s.cond || []).every((c) => test(c, st)) ? s.yes : s.no, st);
    else if (s.t === 'each')
      for (const id of related(s, st)) {
        const inner = { ...st, item: id, scope: { ...st.scope, item: itemScope(id), trigger: st.scope.item } };
        steps(s.steps, inner);
        st.did = st.did || inner.did;
        st.failed = st.failed || inner.failed;
      }
    else if (s.t === 'act')
      try {
        tx(() => act(s, st));
      } catch (e) {
        if (!e.code) throw e;
        st.failed = true;
        st.log.push({ ok: false, code: e.code, args: [s.kind, ...Object.values(e.extra || {}).filter((x) => typeof x !== 'object')] });
      }
  }
}
/** Runs one rule. With dry, everything is undone at the end and only the log is kept. */
export async function runRule(
  rule,
  { item = null, scope = {}, chain = [], dry = false, sprintId, releaseId, projectId = rule.project_id } = {},
) {
  const t0 = performance.now(),
    user = get('SELECT * FROM users WHERE id=? AND active=1', rule.owner_id ?? 0),
    doc = typeof rule.doc === 'string' ? J(rule.doc, {}) : rule.doc;
  const st = {
    rule,
    item,
    projectId,
    sprintId,
    releaseId,
    dry,
    log: [],
    later: [],
    ctx: { user, via: 'automation', chain: [...chain, rule.id] },
    scope: { ...scope, rule: { name: rule.name } },
  };
  try {
    if (!user) throw bad('owner_gone');
    if (item) {
      st.scope.item = itemScope(item);
      if (!st.scope.item || !get(`SELECT 1 FROM items i WHERE i.id=? AND ${visibleSql(user)}`, item)) throw bad('no_item');
    }
    const undo = {};
    try {
      tx(() => {
        steps(doc.steps, st);
        if (dry) throw undo;
      });
    } catch (e) {
      if (e !== undo) throw e;
    }
    for (const f of st.later) await f();
    if (st.log.some((l) => l.ok === false)) st.failed = true;
  } catch (e) {
    st.failed = true;
    st.log.push({
      ok: false,
      code: e.code || 'broken',
      args: e.code ? Object.values(e.extra || {}).filter((x) => typeof x !== 'object') : [e.message],
    });
    if (!e.code) console.error('[rule]', rule.id, e);
  }
  const state = st.failed ? (st.did ? 'partial' : 'failed') : st.did ? 'done' : 'nothing';
  if (dry) return { state, log: st.log };
  if (get('SELECT 1 FROM automations WHERE id=?', rule.id)) {
    insert('automation_runs', {
      automation_id: rule.id,
      at: now(),
      state,
      item_id: item,
      log: st.log,
      ms: Math.round(performance.now() - t0),
    });
    run('UPDATE automations SET runs=runs+1, last_run_at=?, last_state=? WHERE id=?', now(), state, rule.id);
    run(
      'DELETE FROM automation_runs WHERE automation_id=? AND id NOT IN (SELECT id FROM automation_runs WHERE automation_id=? ORDER BY id DESC LIMIT 200)',
      rule.id,
      rule.id,
    );
  }
  if (state === 'failed' && user && rule.last_state !== 'failed')
    items.notify({ via: 'automation' }, [user.id], 'rule_failed', item, { rule: rule.name, ruleId: rule.id, projectId: rule.project_id });
  return { state, log: st.log };
}
const queue = [];
let busy = null;
const work = async () => {
  while (queue.length) {
    const j = queue.shift();
    try {
      await j();
    } catch (e) {
      console.error('[rules]', e);
    }
    await new Promise((r) => {
      setImmediate(r);
    });
  }
  busy = null;
};
const later = (job) => {
  queue.push(job);
  busy ||= new Promise((r) => {
    setImmediate(r);
  }).then(work);
};
/** Resolves when no rule is waiting to run. */
export const settle = async () => {
  while (busy) await busy;
};
const inList = (list, v) => !list?.length || list.some((x) => norm(x) === norm(v));
function fits(t, e) {
  if (t.kind !== e.type) return false;
  if (t.kind === 'item.moved') return inList(t.from, e.from) && inList(t.to, e.to) && (!t.toCat || t.toCat === e.toCat);
  if (t.kind === 'item.updated')
    // The history calls the estimate "time".
    return !t.fields?.length || e.changes.some((c) => inList(t.fields, c.field === 'time' ? 'estimate' : c.field));
  if (t.kind === 'approval.done' || t.kind === 'build.done' || t.kind === 'deploy.done')
    return (!t.state || t.state === e.state) && inList(t.env ? [].concat(t.env) : [], e.env ?? '');
  if (t.kind === 'form.answered') return !t.formId || Number(t.formId) === e.formId;
  return true;
}
export function scopeOf(e) {
  const s = {
    actorId: e.userId,
    user: person(e.userId),
    change: {
      from: e.from ?? e.changes?.[0]?.fromText ?? '',
      to: e.to ?? e.changes?.[0]?.toText ?? '',
      field: e.changes?.[0]?.field ?? '',
    },
    comment: e.comment ?? '',
    state: e.state ?? '',
    pr: e.pr,
    branch: e.branch,
    commit: e.commit,
    build: e.build,
    deploy: e.deploy,
    form: e.form,
    test: e.test,
  };
  if (e.roundId) s.round = roundScope(e.roundId);
  if (e.sprintId) {
    const x = get('SELECT * FROM sprints WHERE id=?', e.sprintId);
    s.sprint = { name: x?.name, goal: x?.goal, start: x?.start_date, end: x?.end_date };
  }
  if (e.releaseId) {
    const x = get('SELECT * FROM versions WHERE id=?', e.releaseId);
    s.release = { name: x?.name, date: x?.release_date };
  }
  if (e.projectId) {
    const p = get('SELECT key, name FROM projects WHERE id=?', e.projectId);
    s.project = { key: p?.key, name: p?.name, toString: () => p?.name };
  }
  return s;
}
on((e) => {
  if (setting('rules_paused', false)) return;
  const chain = e.chain || [];
  if (chain.length >= 6) return;
  for (const r of all('SELECT * FROM automations WHERE enabled=1 AND (project_id=? OR project_id IS NULL)', e.projectId ?? 0))
    if (!chain.includes(r.id) && fits(J(r.doc, {}).trigger || {}, e))
      later(() =>
        runRule(r, {
          item: e.itemId ?? null,
          scope: scopeOf(e),
          chain,
          sprintId: e.sprintId,
          releaseId: e.releaseId,
          projectId: e.projectId,
        }),
      );
});

// ---- on a timetable
export function nextTime(t, from = Date.now()) {
  if (t.every === 'minutes') return new Date(from + Math.max(5, Number(t.n) || 60) * 6e4).toISOString();
  const [h, m] = String(t.at || '09:00')
    .split(':')
    .map(Number);
  for (let d = dayOf(from), n = 0; n < 400; d = addDays(d, 1), n++) {
    const okDay =
      t.every === 'workday'
        ? isWorkday(d)
        : t.every === 'week'
          ? (t.days?.length ? t.days.map(Number) : [0]).includes(dow(d))
          : t.every === 'month'
            ? Number(d.slice(8)) ===
              Math.min(Number(t.dom) || 1, new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate())
            : true;
    const at = Date.parse(startOf(d)) + (h * 60 + m) * 6e4;
    if (okDay && at > from) return new Date(at).toISOString();
  }
  return null;
}
async function overItems(rule, scope) {
  const t = J(rule.doc, {}).trigger;
  if (!t.jql) return runRule(rule, { scope });
  const u = get('SELECT * FROM users WHERE id=? AND active=1', rule.owner_id ?? 0);
  if (!u) return runRule(rule, {});
  let ids;
  try {
    ids = items
      .search(u, rule.project_id ? `project = ${project(rule.project_id).key} AND (${t.jql.split(/\border\s+by\b/i)[0]})` : t.jql, {
        limit: 500,
      })
      .items.map((x) => x.id);
  } catch (e) {
    return runRule({ ...rule, doc: { steps: [{ t: 'cond', jql: t.jql }] } }, {});
  }
  for (const id of ids) await runRule(rule, { item: id, scope: { ...scope, items: { count: ids.length } } });
}
export function tick(at = Date.now()) {
  if (setting('rules_paused', false)) return;
  for (const r of all('SELECT * FROM automations WHERE enabled=1 AND next_at IS NOT NULL AND next_at<=?', new Date(at).toISOString())) {
    run('UPDATE automations SET next_at=? WHERE id=?', nextTime(J(r.doc, {}).trigger, at), r.id);
    later(() => overItems(r, { user: person(null) }));
  }
}
export function hook(tok, body) {
  const r = get('SELECT * FROM automations WHERE token=? AND enabled=1', String(tok));
  if (!r || J(r.doc, {}).trigger?.kind !== 'webhook') throw missing();
  const key = body && typeof body === 'object' ? body.item || body.key : null;
  later(async () => {
    const i = key && get('SELECT id, project_id FROM items WHERE key=?', String(key));
    if (i && (!r.project_id || i.project_id === r.project_id)) return runRule(r, { item: i.id, scope: { body } });
    return overItems(r, { body });
  });
  return r;
}
export async function runManual(user, ruleId, itemId, { dry = false } = {}) {
  const r = get('SELECT * FROM automations WHERE id=?', Number(ruleId));
  if (!r) throw missing();
  const p = r.project_id ? project(r.project_id) : project(get('SELECT project_id FROM items WHERE id=?', itemId)?.project_id);
  if (!can(user, p, dry ? 'automate' : 'edit')) throw denied();
  if (!dry && J(r.doc, {}).trigger?.kind !== 'manual') throw bad('not_manual');
  return runRule(r, { item: itemId, scope: { actorId: user.id, user: person(user.id) }, dry });
}

// ---- keeping rules
function check(doc) {
  const t = doc?.trigger;
  if (!TRIGGERS.includes(t?.kind)) throw bad('no_trigger');
  let n = 0;
  const u = { id: 0 };
  const jql = (q) => {
    if (q && !q.includes('{{')) compile(q, u);
  };
  jql(t.jql);
  if (t.kind === 'schedule' && !nextTime(t)) throw bad('bad_schedule');
  const walk = (l, d) => {
    if (d > 5) throw bad('too_deep');
    for (const s of l || []) {
      if (s.t === 'cond') {
        if (!s.kind || s.kind === 'jql') jql(s.jql);
      } else if (s.t === 'if') {
        (s.cond || []).forEach((c) => jql(c.jql));
        walk(s.yes, d + 1);
        walk(s.no, d + 1);
      } else if (s.t === 'each') {
        if (s.of !== 'search') jql(s.jql);
        walk(s.steps, d + 1);
      } else if (s.t === 'act') {
        if (!ACTS.includes(s.kind)) throw bad('no_action');
        n++;
      } else throw bad('bad_step');
    }
  };
  walk(doc.steps, 0);
  if (!n) throw bad('rule_does_nothing');
}
const mayKeep = (user, pid) => {
  if (pid) need(user, Number(pid), 'automate');
  else if (!isAdmin(user)) throw denied();
};
export const ruleOut = (r) => ({
  id: r.id,
  projectId: r.project_id,
  name: r.name,
  enabled: !!r.enabled,
  doc: J(r.doc, {}),
  ownerId: r.owner_id,
  token: r.token,
  nextAt: r.next_at,
  runs: r.runs,
  lastRunAt: r.last_run_at,
  lastState: r.last_state,
});
export function rules(user, pid) {
  mayKeep(user, pid);
  return all(`SELECT * FROM automations WHERE project_id IS ? ORDER BY name`, pid ? Number(pid) : null).map(ruleOut);
}
export function saveRule(ctx, pid, b, id) {
  mayKeep(ctx.user, pid);
  const old = id ? get('SELECT * FROM automations WHERE id=? AND project_id IS ?', Number(id), pid ? Number(pid) : null) : null;
  if (id && !old) throw missing();
  const row = {};
  if (b.name !== undefined || !old) {
    row.name = String(b.name || '')
      .trim()
      .slice(0, 120);
    if (!row.name) throw bad('name_needed');
  }
  if (b.doc) {
    check(b.doc);
    row.doc = b.doc;
    row.owner_id = ctx.user.id;
  } else if (!old) throw bad('no_trigger');
  if (b.enabled !== undefined) row.enabled = b.enabled ? 1 : 0;
  const t = (b.doc || J(old?.doc, {})).trigger;
  if (t.kind === 'webhook' && !old?.token) row.token = token(18);
  if (old) update('automations', old.id, row);
  else id = insert('automations', { ...row, project_id: pid ? Number(pid) : null, created_at: now() });
  run(
    'UPDATE automations SET next_at=? WHERE id=?',
    t.kind === 'schedule' && (b.enabled ?? old?.enabled ?? 1) ? nextTime(t) : null,
    Number(id),
  );
  audit(
    ctx,
    'automation',
    old ? (b.enabled === undefined || b.doc ? 'rule changed' : b.enabled ? 'rule turned on' : 'rule turned off') : 'rule made',
    row.name || old.name,
  );
  metaChanged(pid ? Number(pid) : null);
  return Number(id);
}
export function dropRule(ctx, pid, id) {
  mayKeep(ctx.user, pid);
  const r = get('SELECT * FROM automations WHERE id=? AND project_id IS ?', Number(id), pid ? Number(pid) : null);
  if (!r) throw missing();
  run('DELETE FROM automations WHERE id=?', r.id);
  audit(ctx, 'automation', 'rule deleted', r.name);
  metaChanged(r.project_id);
}
export function runsOf(user, pid, id) {
  mayKeep(user, pid);
  if (!get('SELECT 1 FROM automations WHERE id=? AND project_id IS ?', Number(id), pid ? Number(pid) : null)) throw missing();
  return all(
    'SELECT r.id, r.at, r.state, r.log, r.ms, i.key FROM automation_runs r LEFT JOIN items i ON i.id=r.item_id WHERE r.automation_id=? ORDER BY r.id DESC LIMIT 100',
    Number(id),
  ).map((r) => ({ ...r, log: J(r.log, []) }));
}
export async function tryRule(ctx, pid, doc, key) {
  mayKeep(ctx.user, pid);
  check(doc);
  const i = key ? items.byIds(ctx.user, [val('SELECT id FROM items WHERE key=?', key)].filter(Boolean))[0] : null;
  if (key && !i) throw missing('no_item');
  return runRule(
    { id: 0, name: 'Test', owner_id: ctx.user.id, project_id: pid ? Number(pid) : null, doc },
    { item: i?.id ?? null, dry: true, scope: { actorId: ctx.user.id, user: person(ctx.user.id) } },
  );
}

export const LIBRARY = [
  {
    group: 'Code',
    name: 'Pull request opened: move to In review',
    doc: {
      trigger: { kind: 'pr.opened' },
      steps: [
        { t: 'cond', jql: 'statusCategory != Done' },
        { t: 'act', kind: 'move', to: 'In review' },
      ],
    },
  },
  {
    group: 'Code',
    name: 'Branch made: start the item',
    doc: {
      trigger: { kind: 'branch.created' },
      steps: [
        { t: 'cond', jql: 'statusCategory = "To Do"' },
        { t: 'act', kind: 'move', to: 'In progress' },
      ],
    },
  },
  {
    group: 'Code',
    name: 'Build failed: open a bug and tell the assignee',
    doc: {
      trigger: { kind: 'build.done', state: 'failed' },
      steps: [
        {
          t: 'act',
          kind: 'create',
          type: 'Bug',
          summary: 'Build failed: {{build.name}}',
          description: 'The build for {{item.key}} failed.\n\n{{build.url}}',
          priority: 2,
          assignee: 'same',
          link: 'relates to',
        },
        { t: 'act', kind: 'notify', to: ['assignee'], text: 'The build for {{item.key}} failed.' },
      ],
    },
  },
  {
    group: 'Code',
    name: 'Live on production: comment on the item',
    doc: {
      trigger: { kind: 'deploy.done', state: 'success', env: 'production' },
      steps: [{ t: 'act', kind: 'comment', text: 'This is live on production now.' }],
    },
  },
  {
    group: 'Flow',
    name: 'All subtasks finished: finish the parent',
    doc: {
      trigger: { kind: 'item.moved', toCat: 'done' },
      steps: [
        {
          t: 'each',
          of: 'parent',
          steps: [
            { t: 'cond', kind: 'compare', left: '{{item.openChildren}}', op: 'is', right: '0' },
            { t: 'act', kind: 'move', to: 'Done' },
          ],
        },
      ],
    },
  },
  {
    group: 'Flow',
    name: 'First child started: start the parent',
    doc: {
      trigger: { kind: 'item.moved', toCat: 'prog' },
      steps: [
        {
          t: 'each',
          of: 'parent',
          steps: [
            { t: 'cond', jql: 'statusCategory = "To Do"' },
            { t: 'act', kind: 'move', to: 'In progress' },
          ],
        },
      ],
    },
  },
  {
    group: 'Flow',
    name: 'Blocker finished: tell who was waiting',
    doc: {
      trigger: { kind: 'item.moved', toCat: 'done' },
      steps: [
        {
          t: 'each',
          of: 'blocked',
          jql: 'statusCategory != Done',
          steps: [{ t: 'act', kind: 'notify', to: ['assignee'], text: '{{trigger.key}} is finished, so {{item.key}} can go on.' }],
        },
      ],
    },
  },
  {
    group: 'Flow',
    name: 'Bug sent back from Testing: raise the priority',
    doc: {
      trigger: { kind: 'item.moved', from: ['Testing'], to: ['In progress'] },
      steps: [
        { t: 'cond', jql: 'type = Bug' },
        { t: 'act', kind: 'edit', set: { priority: 2, addLabels: ['came-back'] } },
      ],
    },
  },
  {
    group: 'Flow',
    name: 'Check list finished: send the item to review',
    doc: {
      trigger: { kind: 'boxes.done' },
      steps: [
        { t: 'cond', jql: 'status = "In progress"' },
        { t: 'act', kind: 'move', to: 'In review' },
      ],
    },
  },
  {
    group: 'Flow',
    name: 'A test failed: send the item back and tell its person',
    doc: {
      trigger: { kind: 'test.failed' },
      steps: [
        { t: 'cond', jql: 'status in ("In review", "Testing")' },
        { t: 'act', kind: 'move', to: 'In progress' },
        { t: 'act', kind: 'notify', to: ['assignee'], text: '{{item.key}} came back: "{{test.name}}" failed in {{round.name}}.' },
      ],
    },
  },
  {
    group: 'People',
    name: 'New item without a person: give it to who has the least',
    doc: {
      trigger: { kind: 'item.created' },
      steps: [
        { t: 'cond', jql: 'assignee is EMPTY AND type != Epic' },
        { t: 'act', kind: 'assign', how: 'balanced' },
      ],
    },
  },
  {
    group: 'People',
    name: 'Highest priority bug: tell the project lead',
    doc: {
      trigger: { kind: 'item.created' },
      steps: [
        { t: 'cond', jql: 'type = Bug AND priority = Highest' },
        { t: 'act', kind: 'notify', to: ['lead'], text: 'Urgent: {{item.key}} {{item.summary}}' },
      ],
    },
  },
  {
    group: 'People',
    name: 'Started with nobody on it: assign who started it',
    doc: {
      trigger: { kind: 'item.moved', toCat: 'prog' },
      steps: [
        { t: 'cond', jql: 'assignee is EMPTY' },
        { t: 'act', kind: 'assign', how: 'actor' },
      ],
    },
  },
  {
    group: 'Time',
    name: 'Every workday: remind about items due tomorrow',
    doc: {
      trigger: { kind: 'schedule', every: 'workday', at: '09:00', jql: 'due = 1d AND statusCategory != Done' },
      steps: [{ t: 'act', kind: 'notify', to: ['assignee'], text: '{{item.key}} is due tomorrow: {{item.summary}}' }],
    },
  },
  {
    group: 'Time',
    name: 'In review for 2 days: ask about it',
    doc: {
      trigger: { kind: 'schedule', every: 'workday', at: '10:00', jql: 'status = "In review" AND statusChanged < -2d' },
      steps: [{ t: 'act', kind: 'notify', to: ['assignee', 'watchers'], text: '{{item.key}} has waited for review for 2 days.' }],
    },
  },
  {
    group: 'Time',
    name: 'Nothing happened for 90 days: archive from the backlog',
    doc: {
      trigger: {
        kind: 'schedule',
        every: 'week',
        days: [0],
        at: '08:00',
        jql: 'statusCategory = "To Do" AND updated < -90d AND sprint is EMPTY',
      },
      steps: [{ t: 'act', kind: 'archive' }],
    },
  },
  {
    group: 'Time',
    name: 'New story: add the usual subtasks',
    doc: {
      trigger: { kind: 'item.created' },
      steps: [
        { t: 'cond', jql: 'type = Story' },
        { t: 'act', kind: 'subtasks', list: ['Build it', 'Write the tests', 'Update the help page'], same: true },
      ],
    },
  },
];
