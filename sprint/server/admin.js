// Company settings, the audit log, health checks, exports and backups.
import fs from 'node:fs';
import path from 'node:path';
import { all, dataDir, db, get, insert, J, run, setSetting, setting, val } from './db.js';
import { isAdmin, need, visibleSql } from './access.js';
import { audit } from './audit.js';
import { sessionHours, setLength } from './auth.js';
import { metaChanged } from './bus.js';
import { home } from './from.js';
import * as items from './items.js';
import { shapeOf } from './projects.js';
import { bad, csvCell, denied, missing, now, today } from './util.js';

const must = (u) => {
  if (!isAdmin(u)) throw denied();
};
const LOOKS = {
  look: ['classic', 'digitell'],
  theme: ['light', 'dark', 'auto'],
  accent: ['', 'blue', 'teal', 'green', 'purple', 'pink', 'orange', 'grey'],
  lang: ['', 'ar', 'en'],
};
export const logoFile = () => get('SELECT * FROM files WHERE id=?', setting('logo', 0));
/** What someone sees before signing in as well: whose program this is, and how it looks until they choose for themselves. */
export const brand = () => {
  const logo = logoFile();
  return {
    company: setting('company', 'DigiTell'),
    app: setting('app', 'Sprint'),
    logo: logo ? `/api/logo?v=${logo.id}` : null,
    defaults: setting('defaults', {}),
  };
};
export const publicSettings = () => ({
  ...brand(),
  tz: setting('tz', process.env.TZ_NAME || 'Africa/Cairo'),
  weekStart: setting('week_start', 0),
  weekend: setting('weekend', [5, 6]),
  welcome: setting('welcome', null),
  tasksUrl: process.env.TASKS_URL || null,
  url: home() || null,
  digitell: !!process.env.DIGITELL_LOGIN_URL,
  live: setting('live', true),
});
export const adminSettings = (u) => {
  must(u);
  return {
    ...publicSettings(),
    autoJoin: setting('auto_join', true),
    ipAllow: setting('ip_allow', []),
    sessionHours: sessionHours(),
    rulesPaused: setting('rules_paused', false),
  };
};
export function saveSettings(ctx, b) {
  must(ctx.user);
  if (b.sessionHours !== undefined) setLength(ctx, Number(b.sessionHours));
  if (b.company !== undefined) setSetting('company', String(b.company).trim().slice(0, 80) || 'DigiTell');
  if (b.app !== undefined) setSetting('app', String(b.app).trim().slice(0, 30) || 'Sprint');
  if (b.logoId !== undefined) {
    const f = b.logoId && get('SELECT * FROM files WHERE id=? AND user_id=? AND item_id IS NULL', Number(b.logoId), ctx.user.id);
    if (b.logoId && (!f || !/^image\/(png|jpeg|webp)$/.test(f.mime) || f.size > 1024 * 1024)) throw bad('bad_logo');
    setSetting('logo', f ? f.id : null);
  }
  if (b.defaults !== undefined)
    setSetting(
      'defaults',
      Object.fromEntries(
        Object.entries(LOOKS)
          .filter(([k, l]) => l.includes(b.defaults?.[k]))
          .map(([k]) => [k, b.defaults[k]]),
      ),
    );
  if (b.tz !== undefined) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: b.tz });
    } catch {
      throw bad('bad_timezone');
    }
    setSetting('tz', b.tz);
  }
  if (b.weekStart !== undefined) setSetting('week_start', [0, 1, 6].includes(Number(b.weekStart)) ? Number(b.weekStart) : 0);
  if (b.weekend !== undefined)
    setSetting(
      'weekend',
      b.weekend
        .map(Number)
        .filter((d) => d >= 0 && d < 7)
        .slice(0, 3),
    );
  if (b.autoJoin !== undefined) setSetting('auto_join', !!b.autoJoin);
  if (b.rulesPaused !== undefined) setSetting('rules_paused', !!b.rulesPaused);
  if (b.live !== undefined) setSetting('live', !!b.live);
  if (b.welcome !== undefined)
    setSetting(
      'welcome',
      b.welcome ? { title: String(b.welcome.title || '').slice(0, 120), body: String(b.welcome.body || '').slice(0, 4000) } : null,
    );
  const rest = Object.keys(b).filter((k) => k !== 'sessionHours');
  if (rest.length) audit(ctx, 'settings', 'settings changed', null, rest.join(', '));
  metaChanged();
}
export function auditLog(ctx, { area, userId, q, before, from, to, limit = 100, save } = {}) {
  must(ctx.user);
  if (save) audit(ctx, 'export', 'log exported');
  const w = ['1'],
    a = [];
  if (area) {
    w.push('area=?');
    a.push(area);
  }
  if (userId) {
    w.push('user_id=?');
    a.push(Number(userId));
  }
  if (q) {
    w.push('(target LIKE ? OR detail LIKE ? OR action LIKE ?)');
    a.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (before) {
    w.push('id<?');
    a.push(Number(before));
  }
  if (from) {
    w.push('at>=?');
    a.push(from);
  }
  if (to) {
    w.push('at<=?');
    a.push(`${to}T23:59:59Z`);
  }
  return all(
    `SELECT id, at, user_id userId, ip, area, action, target, detail FROM audit WHERE ${w.join(' AND ')} ORDER BY id DESC LIMIT ?`,
    ...a,
    Math.min(5000, Number(limit)),
  );
}

// ---- how the system is being used, and what is worth cleaning
export function insights(u) {
  must(u);
  const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
  const size = (p) => {
    try {
      return fs.statSync(p).size;
    } catch {
      return 0;
    }
  };
  const people = all('SELECT id, name, last_seen_at seen, created_at FROM users WHERE active=1');
  const weeks = Array.from({ length: 12 }, (_, n) => ({ from: ago((12 - n) * 7), to: ago((11 - n) * 7) })).map((w) => ({
    week: w.from.slice(0, 10),
    people: val('SELECT count(DISTINCT user_id) FROM history WHERE at>=? AND at<?', w.from, w.to),
    created: val('SELECT count(*) FROM items WHERE created_at>=? AND created_at<?', w.from, w.to),
    done: val('SELECT count(*) FROM items WHERE resolved_at>=? AND resolved_at<?', w.from, w.to),
  }));
  const tips = [];
  const tip = (kind, n, list, extra) => {
    if (n) tips.push({ kind, n, list: list.slice(0, 8), ...extra });
  };
  const quiet = people.filter((p) => (p.seen || p.created_at) < ago(60));
  tip(
    'quiet_people',
    quiet.length,
    quiet.map((p) => ({ id: p.id, name: p.name })),
  );
  const unused = all('SELECT f.id, f.name, f.project_id, p.name project FROM fields f LEFT JOIN projects p ON p.id=f.project_id').filter(
    (f) => !get(`SELECT 1 FROM items WHERE json_extract(fields,'$."${f.id}"') IS NOT NULL LIMIT 1`),
  );
  tip(
    'unused_fields',
    unused.length,
    unused.map((f) => ({ id: f.id, name: f.name, project: f.project })),
  );
  const idle = all(
    'SELECT p.id, p.name, (SELECT max(updated_at) FROM items i WHERE i.project_id=p.id) at, p.created_at c FROM projects p WHERE p.archived_at IS NULL',
  ).filter((p) => (p.at || p.c) < ago(90));
  tip(
    'idle_projects',
    idle.length,
    idle.map((p) => ({ id: p.id, name: p.name })),
  );
  const stale = all(
    "SELECT p.id, p.name, p.key, count(*) n FROM items i JOIN projects p ON p.id=i.project_id JOIN statuses s ON s.id=i.status_id WHERE i.archived_at IS NULL AND s.cat='todo' AND i.updated_at<? AND p.archived_at IS NULL GROUP BY p.id ORDER BY n DESC",
    ago(120),
  );
  tip(
    'stale_items',
    stale.reduce((n, p) => n + p.n, 0),
    stale.map((p) => ({ id: p.id, name: p.name, key: p.key, n: p.n })),
  );
  const broken = all("SELECT id, name, project_id projectId FROM automations WHERE enabled=1 AND last_state='failed'");
  tip('failing_rules', broken.length, broken);
  const orphan = all(
    'SELECT p.id, p.name FROM projects p LEFT JOIN users u ON u.id=p.lead_id AND u.active=1 WHERE u.id IS NULL AND p.archived_at IS NULL',
  );
  tip('no_lead', orphan.length, orphan);
  const sand = all('SELECT id, name FROM projects WHERE sandbox_of IS NOT NULL AND created_at<? AND archived_at IS NULL', ago(30));
  tip('old_sandboxes', sand.length, sand);
  return {
    people: {
      total: people.length,
      week: people.filter((p) => p.seen > ago(7)).length,
      month: people.filter((p) => p.seen > ago(30)).length,
    },
    items: {
      total: val('SELECT count(*) FROM items'),
      open: val("SELECT count(*) FROM items i JOIN statuses s ON s.id=i.status_id WHERE s.cat<>'done' AND i.archived_at IS NULL"),
    },
    projects: val('SELECT count(*) FROM projects WHERE archived_at IS NULL'),
    rules: {
      total: val('SELECT count(*) FROM automations WHERE enabled=1'),
      runs: val('SELECT count(*) FROM automation_runs WHERE at>?', ago(30)),
      failed: val("SELECT count(*) FROM automation_runs WHERE at>? AND state IN ('failed','partial')", ago(30)),
    },
    storage: {
      db: size(path.join(dataDir, 'sprint.db')),
      files: val('SELECT COALESCE(sum(size),0) FROM files'),
      count: val('SELECT count(*) FROM files'),
      biggest: all('SELECT f.id, f.name, f.size, i.key FROM files f LEFT JOIN items i ON i.id=f.item_id ORDER BY f.size DESC LIMIT 6'),
    },
    weeks,
    tips,
  };
}

// ---- project templates made from a project
export const templates = () => all('SELECT id, name, description FROM templates ORDER BY name').map((t) => ({ ...t, id: `c${t.id}` }));
export function saveTemplate(ctx, projectId, b) {
  const p = need(ctx.user, Number(projectId), 'manage');
  const name = String(b.name || '')
    .trim()
    .slice(0, 80);
  if (!name) throw bad('name_needed');
  const id = insert('templates', {
    name,
    description: String(b.description || '').slice(0, 300),
    doc: shapeOf(p.id),
    user_id: ctx.user.id,
    created_at: now(),
  });
  audit(ctx, 'project', 'template saved', name);
  return `c${id}`;
}
export function dropTemplate(ctx, id) {
  must(ctx.user);
  run('DELETE FROM templates WHERE id=?', Number(String(id).replace(/^c/, '')));
}

// ---- taking data out
/** What the columns of a list say in a file. */
const COLS = {
  key: (i) => i.key,
  type: (i, n) => n('types', i.typeId),
  summary: (i) => i.summary,
  status: (i, n) => n('statuses', i.statusId),
  priority: (i) => items.PRIORITIES[i.priority - 1],
  assignee: (i, n) => n('users', i.assigneeId),
  reporter: (i, n) => n('users', i.reporterId),
  points: (i) => i.points,
  sprint: (i, n) => n('sprints', i.sprintId),
  release: (i, n) => i.releases.map((x) => n('versions', x)).join(', '),
  component: (i, n) => i.components.map((x) => n('components', x)).join(', '),
  labels: (i) => i.labels.join(' '),
  parent: (i) => (i.parentId ? get('SELECT key FROM items WHERE id=?', i.parentId)?.key : ''),
  start: (i) => i.start,
  due: (i) => i.due,
  estimate: (i) => i.estimate,
  spent: (i) => i.spent,
  remaining: (i) => i.remaining,
  checklist: (i) => (i.boxes ? `${Math.round((i.boxes.done / i.boxes.n) * 100)}%` : ''),
  tests: (i) => (!i.tests ? '' : i.tests.fail ? 'failing' : i.tests.pass < i.tests.n ? 'waiting' : 'passing'),
  resolution: (i) => i.resolution,
  team: (i, n) => n('teams', i.teamId),
  project: (i, n) => n('projects', i.projectId),
  created: (i) => i.createdAt,
  updated: (i) => i.updatedAt,
  resolved: (i) => i.resolvedAt,
};
export const isColumn = (c) => Object.hasOwn(COLS, c) || /^field:\d+$/.test(c);
/** One row of values for each item. `other` says some columns in another way. */
export function cells(list, cols, other = {}) {
  const names = new Map(),
    n = (t, id) => {
      if (id == null) return '';
      const k = `${t}${id}`;
      if (!names.has(k)) names.set(k, get(`SELECT name FROM ${t} WHERE id=?`, id)?.name ?? '');
      return names.get(k);
    };
  const fields = new Map(all('SELECT id, kind FROM fields').map((f) => [String(f.id), f.kind]));
  return list.map((i) =>
    cols.map((c) => {
      const f = other[c] || (Object.hasOwn(COLS, c) && COLS[c]);
      if (f) return f(i, n);
      const v = i.fields[c.slice(6)];
      return fields.get(c.slice(6)) === 'user' ? n('users', v) : [].concat(v ?? '').join(', ');
    }),
  );
}
export const csvOf = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
export function exportCsv(ctx, jql, cols) {
  const use = (
    cols?.length
      ? cols
      : [
          'key',
          'type',
          'summary',
          'status',
          'priority',
          'assignee',
          'reporter',
          'points',
          'sprint',
          'release',
          'component',
          'labels',
          'parent',
          'start',
          'due',
          'estimate',
          'spent',
          'created',
          'updated',
          'resolved',
        ]
  ).filter(isColumn);
  const head = use.map((c) =>
    c.startsWith('field:') ? get('SELECT name FROM fields WHERE id=?', Number(c.slice(6)))?.name || c : c[0].toUpperCase() + c.slice(1),
  );
  const l = items.search(ctx.user, jql, { limit: 5000 }).items;
  audit(ctx, 'export', 'items exported', null, jql ? `${l.length}: ${jql}` : String(l.length));
  return `\uFEFF${csvOf([head, ...cells(l, use)])}`;
}
export function exportProject(ctx, id) {
  const u = ctx.user,
    p = need(u, Number(id), 'manage');
  audit(ctx, 'export', 'project exported', p.name);
  const rows = (t) => all(`SELECT x.* FROM ${t} x JOIN items i ON i.id=x.item_id WHERE i.project_id=? AND ${visibleSql(u)}`, p.id);
  return {
    made: now(),
    project: { ...p, share_token: undefined },
    shape: shapeOf(p.id),
    sprints: all('SELECT * FROM sprints WHERE project_id=?', p.id),
    releases: all('SELECT * FROM versions WHERE project_id=?', p.id),
    components: all('SELECT * FROM components WHERE project_id=?', p.id),
    people: all('SELECT id, name FROM users'),
    items: all(`SELECT i.* FROM items i WHERE i.project_id=? AND ${visibleSql(u)}`, p.id).map(({ search, ...i }) => ({
      ...i,
      fields: J(i.fields, {}),
    })),
    comments: rows('comments'),
    worklogs: rows('worklogs'),
    labels: rows('item_labels'),
    itemReleases: rows('item_versions'),
    itemComponents: rows('item_components'),
    links: all('SELECT l.* FROM links l JOIN items i ON i.id=l.from_id WHERE i.project_id=?', p.id),
    files: rows('files').map(({ path: _, ...f }) => f),
    history: rows('history'),
    tests: all('SELECT * FROM tests WHERE project_id=?', p.id).map((t) => ({ ...t, steps: J(t.steps, []) })),
    testItems: rows('test_items'),
    rounds: all('SELECT * FROM rounds WHERE project_id=?', p.id),
    roundTests: all('SELECT r.* FROM round_tests r JOIN rounds o ON o.id=r.round_id WHERE o.project_id=?', p.id),
    roundBugs: rows('round_bugs'),
  };
}

// ---- a copy of the database every day
const dir = () => path.join(dataDir, 'backups');
export function backup(name = `sprint-${today()}`) {
  fs.mkdirSync(dir(), { recursive: true });
  const f = path.join(dir(), `${name.replace(/[^\w-]/g, '')}.db`),
    t = `${f}.part`;
  fs.rmSync(t, { force: true });
  db.exec(`VACUUM INTO '${t.replace(/'/g, "''")}'`);
  fs.renameSync(t, f);
  const l = fs
    .readdirSync(dir())
    .filter((x) => /^sprint-\d{4}-\d{2}-\d{2}\.db$/.test(x))
    .sort();
  for (const x of l.slice(0, -14)) fs.rmSync(path.join(dir(), x));
  return path.basename(f);
}
export const backups = (u) => {
  must(u);
  try {
    return fs
      .readdirSync(dir())
      .filter((x) => x.endsWith('.db'))
      .sort()
      .reverse()
      .map((x) => ({ name: x, size: fs.statSync(path.join(dir(), x)).size, at: fs.statSync(path.join(dir(), x)).mtime.toISOString() }));
  } catch {
    return [];
  }
};
export function backupFile(ctx, name) {
  if (ctx.user.role !== 'owner') throw denied();
  if (!/^[\w-]+\.db$/.test(name)) throw missing();
  const f = path.join(dir(), name);
  if (!fs.existsSync(f)) throw missing();
  audit(ctx, 'export', 'backup downloaded', name);
  return f;
}
export const dailyBackup = () => {
  if (!fs.existsSync(path.join(dir(), `sprint-${today()}.db`))) {
    try {
      backup();
    } catch (e) {
      console.error('[backup]', e.message);
    }
  }
};
