// One SQLite file (WAL). Times are ISO strings in UTC, calendar dates are YYYY-MM-DD, durations are minutes.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { counted, norm } from './util.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, title TEXT,
  password_hash TEXT, role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member','guest')),
  color INTEGER NOT NULL DEFAULT 0, avatar_id INTEGER, lang TEXT NOT NULL DEFAULT '', prefs TEXT NOT NULL DEFAULT '{}',
  active INTEGER NOT NULL DEFAULT 1, onboarded INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, last_seen_at TEXT);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, ip TEXT, ua TEXT);
CREATE TABLE IF NOT EXISTS invites (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL, used_at TEXT);
CREATE TABLE IF NOT EXISTS api_tokens (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, last_used_at TEXT);
CREATE TABLE IF NOT EXISTS teams (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, color INTEGER NOT NULL DEFAULT 0, lead_id INTEGER, capacity REAL NOT NULL DEFAULT 20, description TEXT);
CREATE TABLE IF NOT EXISTS team_members (team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (team_id, user_id));

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('scrum','kanban')),
  description TEXT, lead_id INTEGER, color INTEGER NOT NULL DEFAULT 0, icon TEXT,
  access TEXT NOT NULL DEFAULT 'open' CHECK (access IN ('open','limited','private')), seq INTEGER NOT NULL DEFAULT 0,
  estimate TEXT NOT NULL DEFAULT 'points' CHECK (estimate IN ('points','time')), default_assignee TEXT NOT NULL DEFAULT 'none',
  perms TEXT NOT NULL DEFAULT '{}', options TEXT NOT NULL DEFAULT '{}', tabs TEXT, test_seq INTEGER NOT NULL DEFAULT 0, share_token TEXT UNIQUE, sandbox_of INTEGER, archived_at TEXT, created_at TEXT NOT NULL, created_by INTEGER);
CREATE TABLE IF NOT EXISTS project_members (project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin','member','viewer')), PRIMARY KEY (project_id, user_id));
CREATE TABLE IF NOT EXISTS types (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, icon TEXT NOT NULL, color TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, template TEXT);
CREATE TABLE IF NOT EXISTS statuses (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL,
  cat TEXT NOT NULL CHECK (cat IN ('todo','prog','done')), sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS workflows (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL,
  types TEXT NOT NULL DEFAULT '[]', doc TEXT NOT NULL, draft TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS fields (id INTEGER PRIMARY KEY, project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, kind TEXT NOT NULL,
  options TEXT NOT NULL DEFAULT '[]', types TEXT NOT NULL DEFAULT '[]', required INTEGER NOT NULL DEFAULT 0, help TEXT, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS components (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, description TEXT, lead_id INTEGER, assign TEXT NOT NULL DEFAULT 'project');
CREATE TABLE IF NOT EXISTS versions (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, description TEXT,
  start_date TEXT, release_date TEXT, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','released','archived')), released_at TEXT, owner_id INTEGER, notes TEXT, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sprints (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, goal TEXT,
  state TEXT NOT NULL DEFAULT 'future' CHECK (state IN ('future','active','closed')), start_date TEXT, end_date TEXT, started_at TEXT, closed_at TEXT, sort INTEGER NOT NULL DEFAULT 0, retro TEXT);
CREATE TABLE IF NOT EXISTS boards (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, jql TEXT, config TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS security_levels (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, members TEXT NOT NULL DEFAULT '{}');

CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, num INTEGER NOT NULL, key TEXT NOT NULL UNIQUE COLLATE NOCASE,
  type_id INTEGER NOT NULL, parent_id INTEGER, summary TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status_id INTEGER NOT NULL,
  priority INTEGER NOT NULL DEFAULT 3, assignee_id INTEGER, reporter_id INTEGER, sprint_id INTEGER, points REAL, estimate INTEGER, remaining INTEGER, spent INTEGER NOT NULL DEFAULT 0,
  start_date TEXT, due_date TEXT, rank REAL NOT NULL, resolution TEXT, resolved_at TEXT, team_id INTEGER, security_id INTEGER, flagged INTEGER NOT NULL DEFAULT 0,
  color INTEGER, fields TEXT NOT NULL DEFAULT '{}', search TEXT NOT NULL DEFAULT '', status_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, created_by INTEGER, archived_at TEXT, source TEXT,
  boxes INTEGER NOT NULL DEFAULT 0, ticked INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS items_project ON items (project_id, status_id); CREATE INDEX IF NOT EXISTS items_parent ON items (parent_id);
CREATE INDEX IF NOT EXISTS items_sprint ON items (sprint_id); CREATE INDEX IF NOT EXISTS items_assignee ON items (assignee_id);
CREATE TABLE IF NOT EXISTS item_sprints (item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, sprint_id INTEGER NOT NULL, PRIMARY KEY (item_id, sprint_id));
CREATE TABLE IF NOT EXISTS item_labels (item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, label TEXT NOT NULL COLLATE NOCASE, PRIMARY KEY (item_id, label));
CREATE TABLE IF NOT EXISTS item_components (item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, component_id INTEGER NOT NULL, PRIMARY KEY (item_id, component_id));
CREATE TABLE IF NOT EXISTS item_versions (item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, version_id INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'fix', PRIMARY KEY (item_id, version_id, kind));
CREATE TABLE IF NOT EXISTS old_keys (key TEXT PRIMARY KEY COLLATE NOCASE, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS links (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, from_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, to_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, created_at TEXT NOT NULL, UNIQUE (kind, from_id, to_id));
CREATE INDEX IF NOT EXISTS links_to ON links (to_id);
CREATE TABLE IF NOT EXISTS web_links (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, title TEXT NOT NULL, url TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, user_id INTEGER, author TEXT, body TEXT NOT NULL, team_only INTEGER NOT NULL DEFAULT 0, reactions TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, edited_at TEXT);
CREATE INDEX IF NOT EXISTS comments_item ON comments (item_id);
CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, user_id INTEGER, at TEXT NOT NULL, field TEXT NOT NULL, from_val TEXT, to_val TEXT, from_text TEXT, to_text TEXT, via TEXT);
CREATE INDEX IF NOT EXISTS history_item ON history (item_id, field); CREATE INDEX IF NOT EXISTS history_at ON history (at);
CREATE TABLE IF NOT EXISTS worklogs (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, user_id INTEGER, minutes INTEGER NOT NULL, day TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS timers (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, started_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY, item_id INTEGER REFERENCES items(id) ON DELETE CASCADE, user_id INTEGER, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, path TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS watchers (item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (item_id, user_id));
CREATE TABLE IF NOT EXISTS votes (item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (item_id, user_id));
CREATE TABLE IF NOT EXISTS approvals (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, status_id INTEGER NOT NULL, approvers TEXT NOT NULL, need INTEGER NOT NULL,
  yes_id INTEGER, no_id INTEGER, state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','approved','declined','cancelled')), created_at TEXT NOT NULL, closed_at TEXT);
CREATE TABLE IF NOT EXISTS approval_votes (approval_id INTEGER NOT NULL REFERENCES approvals(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, vote TEXT NOT NULL CHECK (vote IN ('yes','no')), note TEXT, at TEXT NOT NULL, PRIMARY KEY (approval_id, user_id));

-- A search as an address that a sheet reads by itself. It can do nothing else, so the address is kept as it is, to be copied again.
CREATE TABLE IF NOT EXISTS live (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, token TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  jql TEXT NOT NULL, filter_id INTEGER, cols TEXT NOT NULL, hits INTEGER NOT NULL DEFAULT 0, last_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS filters (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, name TEXT NOT NULL, jql TEXT NOT NULL, shared INTEGER NOT NULL DEFAULT 0, columns TEXT, description TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS stars (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, sort INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, kind, ref_id));
CREATE TABLE IF NOT EXISTS welcomes (project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, live INTEGER NOT NULL DEFAULT 0, title TEXT, body TEXT, steps TEXT NOT NULL DEFAULT '[]', by_id INTEGER, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS welcomed (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, done TEXT NOT NULL DEFAULT '[]', hidden INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL, PRIMARY KEY (user_id, project_id));
CREATE TABLE IF NOT EXISTS visits (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (user_id, kind, ref_id));
CREATE TABLE IF NOT EXISTS dashboards (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, name TEXT NOT NULL, shared INTEGER NOT NULL DEFAULT 1, layout TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS automations (id INTEGER PRIMARY KEY, project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, doc TEXT NOT NULL, owner_id INTEGER, token TEXT, next_at TEXT,
  runs INTEGER NOT NULL DEFAULT 0, last_run_at TEXT, last_state TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS automation_runs (id INTEGER PRIMARY KEY, automation_id INTEGER NOT NULL REFERENCES automations(id) ON DELETE CASCADE, at TEXT NOT NULL, state TEXT NOT NULL, item_id INTEGER, log TEXT NOT NULL, ms INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS runs_rule ON automation_runs (automation_id, at);
CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, item_id INTEGER, actor_id INTEGER, data TEXT NOT NULL DEFAULT '{}', read_at TEXT, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, read_at, at);
CREATE TABLE IF NOT EXISTS plans (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, name TEXT NOT NULL, config TEXT NOT NULL, access TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS promises (id INTEGER PRIMARY KEY, plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE, name TEXT NOT NULL, by_id INTEGER, dates TEXT NOT NULL, releases TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS scenarios (id INTEGER PRIMARY KEY, plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE, name TEXT NOT NULL, color INTEGER NOT NULL DEFAULT 0, changes TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS goals (id INTEGER PRIMARY KEY, name TEXT NOT NULL, owner_id INTEGER, parent_id INTEGER, team_id INTEGER, description TEXT, start_date TEXT, due_date TEXT, status TEXT NOT NULL DEFAULT 'on', measure TEXT NOT NULL DEFAULT 'items',
  current REAL, target REAL, unit TEXT, archived_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS goal_items (goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, PRIMARY KEY (goal_id, item_id));
CREATE TABLE IF NOT EXISTS goal_updates (id INTEGER PRIMARY KEY, goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE, user_id INTEGER, status TEXT NOT NULL, body TEXT NOT NULL, progress REAL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS forms (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, intro TEXT, type_id INTEGER NOT NULL, questions TEXT NOT NULL, thanks TEXT, public_token TEXT UNIQUE, open INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS form_answers (id INTEGER PRIMARY KEY, form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE CASCADE, item_id INTEGER REFERENCES items(id) ON DELETE CASCADE, name TEXT, email TEXT, answers TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS repos (id INTEGER PRIMARY KEY, name TEXT NOT NULL, url TEXT, token TEXT NOT NULL UNIQUE, secret TEXT NOT NULL, last_event_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dev (id INTEGER PRIMARY KEY, repo_id INTEGER NOT NULL REFERENCES repos(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK (kind IN ('branch','commit','pr','build','deploy')), ref TEXT NOT NULL, title TEXT, url TEXT, state TEXT, author TEXT, data TEXT NOT NULL DEFAULT '{}', at TEXT NOT NULL, UNIQUE (repo_id, kind, ref));
CREATE TABLE IF NOT EXISTS dev_items (dev_id INTEGER NOT NULL REFERENCES dev(id) ON DELETE CASCADE, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, PRIMARY KEY (dev_id, item_id));
CREATE INDEX IF NOT EXISTS dev_items_item ON dev_items (item_id);
CREATE TABLE IF NOT EXISTS templates (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT, doc TEXT NOT NULL, user_id INTEGER, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS estimations (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, lead_id INTEGER NOT NULL, unit TEXT NOT NULL, items TEXT NOT NULL, item_id INTEGER,
  shown INTEGER NOT NULL DEFAULT 0, votes TEXT NOT NULL DEFAULT '{}', watching TEXT NOT NULL DEFAULT '[]', results TEXT NOT NULL DEFAULT '{}', rev INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, ended_at TEXT);
CREATE TABLE IF NOT EXISTS tests (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, num INTEGER NOT NULL, name TEXT NOT NULL, folder TEXT NOT NULL DEFAULT '', ready TEXT NOT NULL DEFAULT '',
  steps TEXT NOT NULL DEFAULT '[]', priority INTEGER NOT NULL DEFAULT 3, last TEXT, last_at TEXT, created_by INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, archived_at TEXT, UNIQUE (project_id, num));
CREATE TABLE IF NOT EXISTS test_items (test_id INTEGER NOT NULL REFERENCES tests(id) ON DELETE CASCADE, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, PRIMARY KEY (test_id, item_id));
CREATE INDEX IF NOT EXISTS test_items_item ON test_items (item_id);
CREATE TABLE IF NOT EXISTS rounds (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '', version_id INTEGER, sprint_id INTEGER,
  created_by INTEGER, created_at TEXT NOT NULL, closed_by INTEGER, closed_at TEXT);
CREATE TABLE IF NOT EXISTS round_tests (id INTEGER PRIMARY KEY, round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE, test_id INTEGER NOT NULL REFERENCES tests(id) ON DELETE CASCADE, user_id INTEGER, sort INTEGER NOT NULL DEFAULT 0,
  result TEXT CHECK (result IN ('pass','fail','blocked','skip')), marks TEXT NOT NULL DEFAULT '[]', said TEXT, note TEXT NOT NULL DEFAULT '', by_id INTEGER, at TEXT, UNIQUE (round_id, test_id));
CREATE INDEX IF NOT EXISTS round_tests_test ON round_tests (test_id, at);
CREATE TABLE IF NOT EXISTS round_bugs (run_id INTEGER NOT NULL REFERENCES round_tests(id) ON DELETE CASCADE, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, PRIMARY KEY (run_id, item_id));
CREATE INDEX IF NOT EXISTS round_bugs_item ON round_bugs (item_id);
-- The tests that speak for an item: those that cover it, and for a bug those that found it.
CREATE VIEW IF NOT EXISTS checked AS SELECT item_id, test_id FROM test_items UNION SELECT b.item_id, r.test_id FROM round_bugs b JOIN round_tests r ON r.id=b.run_id JOIN tests t ON t.id=r.test_id JOIN items i ON i.id=b.item_id AND i.project_id=t.project_id;
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, user_id INTEGER, ip TEXT, area TEXT NOT NULL, action TEXT NOT NULL, target TEXT, detail TEXT);
CREATE INDEX IF NOT EXISTS audit_at ON audit (at);
`;

export let db;
export let dataDir;
const cache = new Map();

const bind = (v) =>
  v === undefined
    ? null
    : typeof v === 'boolean'
      ? v
        ? 1
        : 0
      : v instanceof Date
        ? v.toISOString()
        : v !== null && typeof v === 'object' && !(v instanceof Uint8Array)
          ? JSON.stringify(v)
          : v;
const st = (sql) => {
  let s = cache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    if (cache.size > 900) cache.clear();
    cache.set(sql, s);
  }
  return s;
};
export const all = (sql, ...p) => st(sql).all(...p.map(bind));
export const get = (sql, ...p) => st(sql).get(...p.map(bind));
export const run = (sql, ...p) => st(sql).run(...p.map(bind));
export const val = (sql, ...p) => {
  const r = get(sql, ...p);
  return r ? Object.values(r)[0] : undefined;
};

export function insert(table, row) {
  const k = Object.keys(row).filter((x) => row[x] !== undefined);
  return Number(
    run(`INSERT INTO ${table} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`, ...k.map((x) => row[x])).lastInsertRowid,
  );
}
export function update(table, id, row) {
  const k = Object.keys(row).filter((x) => row[x] !== undefined);
  if (k.length) run(`UPDATE ${table} SET ${k.map((x) => `${x}=?`).join(',')} WHERE id=?`, ...k.map((x) => row[x]), id);
}

let depth = 0;
let waiting = [];
/** Runs fn once the current transaction is saved, or at once outside one. Dropped if it is rolled back. */
export const afterCommit = (fn) => {
  if (depth) waiting.push(fn);
  else fn();
};
/** Runs fn in a transaction; nested calls use savepoints. fn must be synchronous. */
export function tx(fn) {
  const name = `s${depth}`,
    mark = waiting.length;
  db.exec(depth ? `SAVEPOINT ${name}` : 'BEGIN IMMEDIATE');
  depth++;
  try {
    const r = fn();
    depth--;
    db.exec(depth ? `RELEASE ${name}` : 'COMMIT');
    if (!depth && waiting.length) {
      const w = waiting;
      waiting = [];
      for (const f of w) f();
    }
    return r;
  } catch (e) {
    depth--;
    waiting.length = mark;
    db.exec(depth ? `ROLLBACK TO ${name}; RELEASE ${name}` : 'ROLLBACK');
    throw e;
  }
}

export const J = (s, d) => {
  if (s == null || s === '') return d;
  try {
    return JSON.parse(s);
  } catch {
    return d;
  }
};
/** The item with this key. A key it had before a move or a rename still finds it. */
export const idOfKey = (key) =>
  val('SELECT id FROM items WHERE key=?', String(key)) ?? val('SELECT item_id FROM old_keys WHERE key=?', String(key)) ?? null;
export const rekey = (id, from, to) => {
  run('INSERT OR REPLACE INTO old_keys VALUES (?,?)', from, id);
  run('DELETE FROM old_keys WHERE key=?', to);
};
export const setting = (key, d) => J(val('SELECT value FROM settings WHERE key=?', key), d);
export const setSetting = (key, v) =>
  run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT (key) DO UPDATE SET value=excluded.value', key, JSON.stringify(v));

export function open(file) {
  dataDir =
    file === ':memory:'
      ? path.join(process.env.TMPDIR || '/tmp', `sprint-${process.pid}-${Math.random().toString(36).slice(2)}`)
      : path.dirname(path.resolve(file));
  fs.mkdirSync(path.join(dataDir, 'files'), { recursive: true });
  cache.clear();
  depth = 0;
  waiting = [];
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.function('norm', { deterministic: true }, (s) => norm(s));
  db.exec(SCHEMA);
  grow();
  return db;
}
/** Adds the columns a newer version brought, so a database from an older one opens as it is. */
function grow() {
  const fresh = new DatabaseSync(':memory:');
  fresh.exec(SCHEMA);
  const cols = (d, table) => d.prepare(`PRAGMA table_info(${table})`).all();
  for (const { name } of fresh.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) {
    const have = new Set(cols(db, name).map((c) => c.name));
    for (const c of cols(fresh, name))
      if (!have.has(c.name)) {
        db.exec(
          `ALTER TABLE ${name} ADD COLUMN ${c.name} ${c.type}${c.dflt_value == null ? '' : `${c.notnull ? ' NOT NULL' : ''} DEFAULT ${c.dflt_value}`}`,
        );
        ONCE[`${name}.${c.name}`]?.();
      }
  }
  fresh.close();
}
/** Cards that show only some things show this new one too. */
const onCards = (what) =>
  run("UPDATE boards SET config=json_insert(config,'$.show[#]',?) WHERE json_array_length(config,'$.show')>0", what);
/** What rows that are already there need on the day their new column comes. */
const ONCE = {
  'projects.test_seq': () => onCards('tests'),
  'items.ticked': () => {
    onCards('boxes');
    for (const i of all("SELECT id, description FROM items WHERE description LIKE '%data-checked=%'"))
      update('items', i.id, counted(i.description));
  },
};
