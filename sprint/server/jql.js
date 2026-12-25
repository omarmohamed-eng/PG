// The search language: status = "In review" AND assignee = currentUser() ORDER BY priority DESC
// Parses to a tree, then to parameterised SQL over items i. Names are matched without case.
import { all, idOfKey, J } from './db.js';
import { addDays, bad, dow, minutes, norm, startOf, today, weekStart, isDay } from './util.js';

const PRI = { highest: 1, critical: 1, blocker: 1, high: 2, major: 2, medium: 3, normal: 3, low: 4, minor: 4, lowest: 5, trivial: 5 };
const ALIAS = {
  issuetype: 'type',
  worktype: 'type',
  'work type': 'type',
  key: 'key',
  issue: 'key',
  issuekey: 'key',
  item: 'key',
  id: 'key',
  workitem: 'key',
  duedate: 'due',
  'due date': 'due',
  startdate: 'start',
  'start date': 'start',
  createddate: 'created',
  updateddate: 'updated',
  resolutiondate: 'resolved',
  'story points': 'points',
  'story point estimate': 'points',
  estimate: 'points',
  fixversion: 'release',
  'fix version': 'release',
  fixversions: 'release',
  version: 'release',
  affectedversion: 'affects',
  affectsversion: 'affects',
  'epic link': 'epic',
  parentepic: 'epic',
  originalestimate: 'time',
  'original estimate': 'time',
  remainingestimate: 'remaining',
  timespent: 'spent',
  timetracking: 'spent',
  statuscategory: 'category',
  'status category': 'category',
  creator: 'creator',
  label: 'labels',
  components: 'component',
  space: 'project',
  title: 'summary',
  name: 'summary',
  level: 'security',
  attachments: 'files',
  'pull request': 'pr',
};
export const FIELDS = {
  project: 'project',
  key: 'key',
  type: 'type',
  status: 'status',
  category: 'category',
  priority: 'priority',
  assignee: 'person',
  reporter: 'person',
  creator: 'person',
  watcher: 'person',
  voter: 'person',
  approver: 'person',
  updatedby: 'person',
  sprint: 'sprint',
  release: 'version',
  affects: 'version',
  component: 'component',
  labels: 'label',
  parent: 'item',
  epic: 'item',
  team: 'team',
  goal: 'goal',
  resolution: 'resolution',
  security: 'security',
  flagged: 'yes',
  blocked: 'yes',
  archived: 'yes',
  form: 'yes',
  created: 'time',
  updated: 'time',
  resolved: 'time',
  statuschanged: 'time',
  lastviewed: 'time',
  due: 'day',
  start: 'day',
  workdate: 'day',
  text: 'text',
  summary: 'text',
  description: 'text',
  comment: 'text',
  points: 'number',
  votes: 'number',
  watchers: 'number',
  comments: 'number',
  files: 'number',
  time: 'minutes',
  remaining: 'minutes',
  spent: 'minutes',
  workauthor: 'person',
  approval: 'approval',
  tests: 'tests',
  checklist: 'checklist',
  pr: 'pr',
  branch: 'yes',
  rank: 'number',
};
export const FUNCS = [
  'currentUser()',
  'membersOf("")',
  'openSprints()',
  'futureSprints()',
  'closedSprints()',
  'releasedVersions()',
  'unreleasedVersions()',
  'latestReleasedVersion()',
  'linkedItems("")',
  'childrenOf("")',
  'now()',
  'startOfDay()',
  'endOfDay()',
  'startOfWeek()',
  'endOfWeek()',
  'startOfMonth()',
  'endOfMonth()',
  'startOfYear()',
  'endOfYear()',
];

/** How the check list of a description stands. */
const BOXED = { none: 'i.boxes=0', open: 'i.ticked<i.boxes', done: '(i.boxes>0 AND i.ticked=i.boxes)' };
const NONE = {
  project: 'There is no project called "{word}"',
  type: 'There is no type called "{word}"',
  status: 'There is no status called "{word}"',
  sprint: 'There is no sprint called "{word}"',
  component: 'There is no component called "{word}"',
  team: 'There is no team called "{word}"',
  goal: 'There is no goal called "{word}"',
  release: 'There is no release called "{word}"',
  'security level': 'There is no level called "{word}"',
};
/** Stops with a mistake in words. The page gets the text and its values apart, so that it can show it in the person's language. */
const fail = (text, pos, v = {}) => {
  throw bad('bad_query', { message: text.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m), text, v, pos });
};

function lex(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i],
      at = i;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      let s = '';
      i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === '\\' && i + 1 < src.length) i++;
        s += src[i++];
      }
      if (i >= src.length) fail('A quote is not closed', at);
      i++;
      out.push({ t: 'str', v: s, at });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['!=', '>=', '<=', '!~', '&&', '||'].includes(two)) {
      out.push(two === '&&' ? { t: 'word', v: 'and', at } : two === '||' ? { t: 'word', v: 'or', at } : { t: 'op', v: two, at });
      i += 2;
      continue;
    }
    if ('=~<>'.includes(c)) {
      out.push({ t: 'op', v: c, at });
      i++;
      continue;
    }
    if ('(),'.includes(c)) {
      out.push({ t: c, at });
      i++;
      continue;
    }
    if (c === '!') {
      out.push({ t: 'word', v: 'not', at });
      i++;
      continue;
    }
    let s = '';
    while (i < src.length && !/[\s=~<>!(),"']/.test(src[i])) s += src[i++];
    out.push({ t: 'word', v: s, at });
  }
  return out;
}

export function parse(src) {
  const tk = lex(String(src || ''));
  let p = 0;
  let order = [];
  const peek = (v) => tk[p]?.t === 'word' && tk[p].v.toLowerCase() === v;
  const eat = (v) => {
    if (peek(v)) {
      p++;
      return true;
    }
    return false;
  };
  const want = (t) => {
    if (tk[p]?.t !== t) fail('A closing bracket is missing', tk[p]?.at ?? src.length);
    return tk[p++];
  };
  const value = () => {
    const x = tk[p++];
    if (!x) fail('A value is missing', src.length);
    if (x.t === '(') {
      const list = [];
      if (tk[p]?.t !== ')')
        do list.push(value());
        while (tk[p]?.t === ',' && ++p);
      want(')');
      return { list };
    }
    if (x.t === 'word' && tk[p]?.t === '(') {
      p++;
      const args = [];
      if (tk[p]?.t !== ')')
        do {
          const a = tk[p++];
          if (!a || !['str', 'word'].includes(a.t)) fail('A value is missing inside the brackets', a?.at ?? src.length);
          args.push(a.v);
        } while (tk[p]?.t === ',' && ++p);
      want(')');
      return { fn: x.v.toLowerCase(), args, at: x.at };
    }
    if (x.t === 'str' || x.t === 'word') return { v: x.v, at: x.at, quoted: x.t === 'str' };
    fail('A value is missing', x.at);
  };
  const clause = () => {
    if (eat('not')) return { not: unit() };
    const f = tk[p++];
    if (!f) fail('The name of a field is missing', src.length);
    if (!['word', 'str'].includes(f.t)) fail('The name of a field is missing', f.at);
    const name = f.v.toLowerCase();
    const field = ALIAS[name] || name;
    const n = { field, name: f.v, at: f.at };
    if (tk[p]?.t === 'op') {
      n.op = tk[p++].v;
      if (peek('empty') || peek('null')) {
        p++;
        n.op = n.op === '!=' ? 'is not' : 'is';
        return n;
      }
      n.value = value();
      return n;
    }
    if (eat('is')) {
      n.op = eat('not') ? 'is not' : 'is';
      if (!eat('empty') && !eat('null')) fail('After IS comes EMPTY', tk[p]?.at ?? src.length);
      return n;
    }
    if (eat('not')) {
      if (!eat('in')) fail('After NOT comes IN', tk[p]?.at ?? src.length);
      n.op = 'not in';
      n.value = value();
      return n;
    }
    if (eat('in')) {
      n.op = 'in';
      n.value = value();
      return n;
    }
    if (eat('was')) {
      n.op = eat('not') ? 'was not' : 'was';
      eat('in');
      n.value = value();
      n.when = preds();
      return n;
    }
    if (eat('changed')) {
      n.op = 'changed';
      n.when = preds();
      return n;
    }
    fail('After {name} comes something like =, IN or IS EMPTY', tk[p]?.at ?? src.length, { name: f.v });
  };
  const preds = () => {
    const w = {};
    for (;;) {
      const k = ['from', 'to', 'by', 'after', 'before', 'on', 'during'].find(peek);
      if (!k) return w;
      p++;
      w[k] = value();
    }
  };
  const unit = () => {
    if (tk[p]?.t === '(') {
      p++;
      const e = or();
      want(')');
      return e;
    }
    return clause();
  };
  const and = () => {
    const a = [unit()];
    while (eat('and')) a.push(unit());
    return a.length > 1 ? { and: a } : a[0];
  };
  const or = () => {
    const a = [and()];
    while (eat('or')) a.push(and());
    return a.length > 1 ? { or: a } : a[0];
  };
  let where = null;
  if (tk.length && !peek('order')) where = or();
  if (eat('order')) {
    if (!eat('by')) fail('After ORDER comes BY', tk[p]?.at ?? src.length);
    do {
      const f = tk[p++];
      if (!f || !['word', 'str'].includes(f.t)) fail('The field to sort by is missing', f?.at ?? src.length);
      const nm = f.v.toLowerCase();
      const dir = eat('desc') ? 'DESC' : (eat('asc'), 'ASC');
      order.push({ field: ALIAS[nm] || nm, name: f.v, dir, at: f.at });
    } while (tk[p]?.t === ',' && ++p);
  }
  if (p < tk.length) fail('"{word}" does not fit here', tk[p].at, { word: tk[p].v ?? tk[p].t });
  return { where, order };
}

const shift = (s, unit) => {
  const m = /^([+-]?\d+)([smhdwMy])?$/.exec(s || '');
  if (!m) return null;
  return { n: Number(m[1]), u: m[2] || unit };
};
const addMonths = (d, n) => {
  const [y, m, dd] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(dd, last));
  return t.toISOString().slice(0, 10);
};
function periodDay(fn, arg) {
  const [, side, unit] = /^(startof|endof)(day|week|month|year)$/.exec(fn);
  let d = today();
  const n = arg ? shift(arg, { day: 'd', week: 'w', month: 'M', year: 'y' }[unit]) : null;
  if (arg && !n) fail('"{word}" is not a period like -1w', undefined, { word: arg });
  if (n)
    d =
      n.u === 'd'
        ? addDays(d, n.n)
        : n.u === 'w'
          ? addDays(d, n.n * 7)
          : n.u === 'M'
            ? addMonths(d, n.n)
            : n.u === 'y'
              ? addMonths(d, n.n * 12)
              : d;
  if (unit === 'week') d = addDays(d, -((dow(d) - weekStart() + 7) % 7));
  if (unit === 'month') d = `${d.slice(0, 7)}-01`;
  if (unit === 'year') d = `${d.slice(0, 4)}-01-01`;
  if (side === 'endof')
    d =
      unit === 'day'
        ? d
        : unit === 'week'
          ? addDays(d, 6)
          : unit === 'month'
            ? addDays(addMonths(d, 1), -1)
            : addDays(addMonths(d, 12), -1);
  return { day: d, end: side === 'endof' };
}
/** A value as a calendar day, for due and start dates. */
function asDay(v) {
  if (v.fn === 'now') return today();
  if (v.fn) {
    if (!/^(start|end)of(day|week|month|year)$/.test(v.fn)) fail('{name}() does not work with dates', v.at, { name: v.fn });
    return periodDay(v.fn, v.args[0]).day;
  }
  const s = String(v.v).replace(/\//g, '-');
  if (/^\d{4}-\d{1,2}-\d{1,2}/.test(s)) {
    const d = s
      .split(/[ T]/)[0]
      .split('-')
      .map((x) => x.padStart(2, '0'))
      .join('-');
    if (isDay(d)) return d;
  }
  const n = shift(s, 'd');
  if (n && /[dwMy]$|^[+-]?\d+$/.test(s))
    return n.u === 'w'
      ? addDays(today(), n.n * 7)
      : n.u === 'M'
        ? addMonths(today(), n.n)
        : n.u === 'y'
          ? addMonths(today(), n.n * 12)
          : addDays(today(), n.n);
  fail('"{word}" is not a date. Use 2027-01-15 or -7d', v.at, { word: v.v });
}
/** A value as a moment, for created, updated and history. */
function asTime(v, endOfDay) {
  if (v.fn === 'now') return new Date().toISOString();
  if (v.fn) {
    const r = periodDay(v.fn, v.args[0]);
    return startOf(r.end ? addDays(r.day, 1) : r.day);
  }
  const s = String(v.v);
  const n = shift(s);
  if (n && n.u && /[smh]$/.test(s)) return new Date(Date.now() + n.n * { s: 1e3, m: 6e4, h: 36e5 }[n.u]).toISOString();
  if (n && n.u && /[dw]$/.test(s)) return new Date(Date.now() + n.n * (n.u === 'w' ? 7 : 1) * 864e5).toISOString();
  const m = /^(\d{4}[-/]\d{1,2}[-/]\d{1,2})[ T](\d{1,2}):(\d{2})/.exec(s);
  if (m) return new Date(Date.parse(startOf(asDay({ v: m[1] }))) + (m[2] * 60 + Number(m[3])) * 6e4).toISOString();
  const d = asDay(v);
  return startOf(endOfDay ? addDays(d, 1) : d);
}

export function compile(src, user) {
  const { where, order } = parse(src);
  const args = [];
  const q = (v) => {
    args.push(v);
    return '?';
  };
  const users = () => all('SELECT id, name, email FROM users');
  const vals = (v) => (v.list ? v.list : [v]);
  const ids = (rows, v, what, pick = (r) => [r.name]) => {
    const k = norm(v.v);
    const hit = rows.filter((r) => pick(r).some((x) => norm(x) === k) || String(r.id) === String(v.v));
    if (!hit.length) fail(NONE[what], v.at, { word: v.v });
    return hit.map((r) => r.id);
  };
  const people = (v) => {
    if (v.fn === 'currentuser') return [user.id];
    if (v.fn === 'membersof') {
      const t = all('SELECT id, name FROM teams').filter((x) => norm(x.name) === norm(v.args[0]));
      if (!t.length) fail(NONE.team, v.at, { word: v.args[0] });
      return all(`SELECT user_id FROM team_members WHERE team_id=?`, t[0].id).map((r) => r.user_id);
    }
    if (v.fn) fail('{name}() does not give people', v.at, { name: v.fn });
    const k = norm(v.v);
    const exact = users().filter((u) => norm(u.name) === k || norm(u.email) === k || norm(u.email.split('@')[0]) === k);
    if (exact.length) return exact.map((u) => u.id);
    const part = users().filter((u) => norm(u.name).split(' ').includes(k));
    if (part.length) return part.map((u) => u.id);
    fail('Nobody is called "{word}"', v.at, { word: v.v });
  };
  const inList = (col, list) => (list.length ? `${col} IN (${list.map(Number).join(',')})` : '0');
  const itemIds = (v) => {
    if (v.fn === 'linkeditems' || v.fn === 'linkedissues' || v.fn === 'linkedworkitems') {
      const it = one({ v: v.args[0], at: v.at });
      const k = LINKS[norm(v.args[1] || '')];
      return all(`SELECT from_id AS a, to_id AS b, kind FROM links WHERE from_id=? OR to_id=?`, it, it)
        .filter((l) => !v.args[1] || (k && l.kind === k[0] && (k[1] === 'out' ? l.a === it : l.b === it)))
        .map((l) => (l.a === it ? l.b : l.a));
    }
    if (v.fn === 'childrenof') {
      const seen = [],
        go = (id) => {
          for (const r of all('SELECT id FROM items WHERE parent_id=?', id)) {
            seen.push(r.id);
            go(r.id);
          }
        };
      go(one({ v: v.args[0], at: v.at }));
      return seen;
    }
    if (v.fn) fail('{name}() does not give items', v.at, { name: v.fn });
    return [one(v)];
  };
  const one = (v) => idOfKey(v.v) ?? fail('There is no item {word}', v.at, { word: v.v });
  const cmp = (col, op, x, n) => {
    if (!['=', '!=', '>', '<', '>=', '<='].includes(op)) fail('{name} does not work with {op}', n.at, { name: n.name, op });
    return op === '!=' ? `(${col} IS NULL OR ${col}<>${q(x)})` : `${col}${op}${q(x)}`;
  };
  const test = (is) => `i.id IN (SELECT x.item_id FROM checked x JOIN tests t ON t.id=x.test_id WHERE t.archived_at IS NULL AND ${is})`;
  const failing = test("t.last IN ('fail','blocked')"),
    covered = {
      none: `NOT ${test('1')}`,
      failing: failing,
      waiting: `(${test('t.last IS NULL')} AND NOT ${failing})`,
      passing: `(${test('1')} AND NOT ${test("t.last IS NOT 'pass'")})`,
    };
  // For set-like fields: which items have any of the values.
  const sets = {
    project: (l) =>
      inList(
        'i.project_id',
        l.flatMap((v) =>
          ids(all('SELECT id, name, key, options FROM projects'), v, 'project', (r) => [
            r.name,
            r.key,
            ...(J(r.options, {}).oldKeys || []),
          ]),
        ),
      ),
    type: (l) =>
      inList(
        'i.type_id',
        l.flatMap((v) =>
          v.fn === 'standardissuetypes'
            ? all('SELECT id FROM types WHERE level>=0').map((r) => r.id)
            : v.fn === 'subtaskissuetypes'
              ? all('SELECT id FROM types WHERE level<0').map((r) => r.id)
              : ids(all('SELECT id, name FROM types'), v, 'type'),
        ),
      ),
    status: (l) =>
      inList(
        'i.status_id',
        l.flatMap((v) => ids(all('SELECT id, name FROM statuses'), v, 'status')),
      ),
    category: (l) =>
      `s.cat IN (${l
        .map((v) => {
          const c = {
            'to do': 'todo',
            todo: 'todo',
            new: 'todo',
            'in progress': 'prog',
            prog: 'prog',
            indeterminate: 'prog',
            done: 'done',
          }[norm(v.v)];
          if (!c) fail('Use "To Do", "In Progress" or Done', v.at);
          return `'${c}'`;
        })
        .join(',')})`,
    priority: (l) =>
      inList(
        'i.priority',
        l.map((v) => PRI[norm(v.v)] || fail('There is no priority called "{word}"', v.at, { word: v.v })),
      ),
    assignee: (l) => inList('i.assignee_id', l.flatMap(people)),
    reporter: (l) => inList('i.reporter_id', l.flatMap(people)),
    creator: (l) => inList('i.created_by', l.flatMap(people)),
    watcher: (l) => `EXISTS (SELECT 1 FROM watchers w WHERE w.item_id=i.id AND ${inList('w.user_id', l.flatMap(people))})`,
    voter: (l) => `EXISTS (SELECT 1 FROM votes w WHERE w.item_id=i.id AND ${inList('w.user_id', l.flatMap(people))})`,
    updatedby: (l) => `EXISTS (SELECT 1 FROM history h WHERE h.item_id=i.id AND ${inList('h.user_id', l.flatMap(people))})`,
    workauthor: (l) => `EXISTS (SELECT 1 FROM worklogs w WHERE w.item_id=i.id AND ${inList('w.user_id', l.flatMap(people))})`,
    approver: (l) => {
      const p = l.flatMap(people);
      return `EXISTS (SELECT 1 FROM approvals a, json_each(a.approvers) j WHERE a.item_id=i.id AND a.state='pending' AND ${inList('j.value', p)} AND NOT EXISTS (SELECT 1 FROM approval_votes v WHERE v.approval_id=a.id AND v.user_id=j.value))`;
    },
    approval: (l) =>
      `EXISTS (SELECT 1 FROM approvals a WHERE a.item_id=i.id AND a.state IN (${l.map((v) => q(norm(v.fn || v.v))).join(',')}))`,
    sprint: (l) => {
      const list = l.flatMap((v) =>
        v.fn
          ? all(
              'SELECT id FROM sprints WHERE state=?',
              { opensprints: 'active', futuresprints: 'future', closedsprints: 'closed' }[v.fn] ||
                fail('{name}() does not give sprints', v.at, { name: v.fn }),
            ).map((r) => r.id)
          : ids(all('SELECT id, name FROM sprints'), v, 'sprint'),
      );
      return `(${inList('i.sprint_id', list)} OR EXISTS (SELECT 1 FROM item_sprints x WHERE x.item_id=i.id AND ${inList('x.sprint_id', list)}))`;
    },
    release: (l) => version(l, 'fix'),
    affects: (l) => version(l, 'affects'),
    component: (l) =>
      `EXISTS (SELECT 1 FROM item_components x WHERE x.item_id=i.id AND ${inList(
        'x.component_id',
        l.flatMap((v) => ids(all('SELECT id, name FROM components'), v, 'component')),
      )})`,
    labels: (l) => `EXISTS (SELECT 1 FROM item_labels x WHERE x.item_id=i.id AND x.label IN (${l.map((v) => q(v.v)).join(',')}))`,
    team: (l) =>
      inList(
        'i.team_id',
        l.flatMap((v) => ids(all('SELECT id, name FROM teams'), v, 'team')),
      ),
    goal: (l) =>
      `EXISTS (SELECT 1 FROM goal_items g WHERE g.item_id=i.id AND ${inList(
        'g.goal_id',
        l.flatMap((v) => ids(all('SELECT id, name FROM goals'), v, 'goal')),
      )})`,
    security: (l) =>
      inList(
        'i.security_id',
        l.flatMap((v) => ids(all('SELECT id, name FROM security_levels'), v, 'security level')),
      ),
    resolution: (l) =>
      l
        .map((v) => (norm(v.v) === 'unresolved' ? 'i.resolution IS NULL' : `lower(i.resolution)=${q(String(v.v).toLowerCase())}`))
        .join(' OR '),
    key: (l) => inList('i.id', l.flatMap(itemIds)),
    parent: (l) => inList('i.parent_id', l.flatMap(itemIds)),
    epic: (l) => {
      const e = l.flatMap(itemIds);
      return `(${inList('i.parent_id', e)} OR i.parent_id IN (SELECT id FROM items WHERE ${inList('parent_id', e)}))`;
    },
    tests: (l) => l.map((v) => covered[norm(v.v)] || fail('Use none, waiting, failing or passing', v.at)).join(' OR '),
    checklist: (l) => l.map((v) => BOXED[norm(v.v)] || fail('Use none, open or done', v.at)).join(' OR '),
    pr: (l) =>
      `EXISTS (SELECT 1 FROM dev_items x JOIN dev d ON d.id=x.dev_id WHERE x.item_id=i.id AND d.kind='pr' AND d.state IN (${l.map((v) => q(norm(v.v))).join(',')}))`,
  };
  const version = (l, kind) => {
    const list = l.flatMap((v) =>
      v.fn === 'releasedversions'
        ? all("SELECT id FROM versions WHERE status='released'").map((r) => r.id)
        : v.fn === 'unreleasedversions'
          ? all("SELECT id FROM versions WHERE status='open'").map((r) => r.id)
          : v.fn === 'latestreleasedversion'
            ? all("SELECT id FROM versions WHERE status='released' ORDER BY released_at DESC LIMIT 1").map((r) => r.id)
            : v.fn
              ? fail('{name}() does not give releases', v.at, { name: v.fn })
              : ids(all('SELECT id, name FROM versions'), v, 'release'),
    );
    return `EXISTS (SELECT 1 FROM item_versions x WHERE x.item_id=i.id AND x.kind='${kind}' AND ${inList('x.version_id', list)})`;
  };
  const empty = {
    assignee: 'i.assignee_id IS NULL',
    reporter: 'i.reporter_id IS NULL',
    creator: 'i.created_by IS NULL',
    sprint: 'i.sprint_id IS NULL AND NOT EXISTS (SELECT 1 FROM item_sprints x WHERE x.item_id=i.id)',
    parent: 'i.parent_id IS NULL',
    epic: 'NOT EXISTS (SELECT 1 FROM items e JOIN types et ON et.id=e.type_id WHERE et.level=1 AND (e.id=i.parent_id OR e.id=(SELECT parent_id FROM items WHERE id=i.parent_id)))',
    team: 'i.team_id IS NULL',
    resolution: 'i.resolution IS NULL',
    security: 'i.security_id IS NULL',
    release: "NOT EXISTS (SELECT 1 FROM item_versions x WHERE x.item_id=i.id AND x.kind='fix')",
    affects: "NOT EXISTS (SELECT 1 FROM item_versions x WHERE x.item_id=i.id AND x.kind='affects')",
    component: 'NOT EXISTS (SELECT 1 FROM item_components x WHERE x.item_id=i.id)',
    labels: 'NOT EXISTS (SELECT 1 FROM item_labels x WHERE x.item_id=i.id)',
    goal: 'NOT EXISTS (SELECT 1 FROM goal_items x WHERE x.item_id=i.id)',
    due: 'i.due_date IS NULL',
    start: 'i.start_date IS NULL',
    resolved: 'i.resolved_at IS NULL',
    points: 'i.points IS NULL',
    time: 'i.estimate IS NULL',
    remaining: 'i.remaining IS NULL',
    spent: 'i.spent=0',
    description: "i.description=''",
    files: 'NOT EXISTS (SELECT 1 FROM files x WHERE x.item_id=i.id)',
    watcher: 'NOT EXISTS (SELECT 1 FROM watchers x WHERE x.item_id=i.id)',
    voter: 'NOT EXISTS (SELECT 1 FROM votes x WHERE x.item_id=i.id)',
    comment: 'NOT EXISTS (SELECT 1 FROM comments x WHERE x.item_id=i.id)',
    approval: 'NOT EXISTS (SELECT 1 FROM approvals x WHERE x.item_id=i.id)',
    tests: covered.none,
    checklist: BOXED.none,
    pr: "NOT EXISTS (SELECT 1 FROM dev_items x JOIN dev d ON d.id=x.dev_id WHERE x.item_id=i.id AND d.kind='pr')",
    priority: '0',
    status: '0',
    type: '0',
    project: '0',
  };
  const yes = {
    flagged: 'i.flagged=1',
    archived: 'i.archived_at IS NOT NULL',
    blocked:
      "EXISTS (SELECT 1 FROM links l JOIN items b ON b.id=l.from_id JOIN statuses bs ON bs.id=b.status_id WHERE l.kind='blocks' AND l.to_id=i.id AND bs.cat<>'done' AND b.archived_at IS NULL)",
    form: "i.source='form'",
    branch: "EXISTS (SELECT 1 FROM dev_items x JOIN dev d ON d.id=x.dev_id WHERE x.item_id=i.id AND d.kind='branch')",
  };
  const numbers = {
    points: 'i.points',
    time: 'i.estimate',
    remaining: 'i.remaining',
    spent: 'i.spent',
    votes: '(SELECT count(*) FROM votes x WHERE x.item_id=i.id)',
    watchers: '(SELECT count(*) FROM watchers x WHERE x.item_id=i.id)',
    comments: '(SELECT count(*) FROM comments x WHERE x.item_id=i.id)',
    files: '(SELECT count(*) FROM files x WHERE x.item_id=i.id)',
    rank: 'i.rank',
  };
  const times = {
    created: 'i.created_at',
    updated: 'i.updated_at',
    resolved: 'i.resolved_at',
    statuschanged: 'i.status_at',
    lastviewed: `(SELECT at FROM visits x WHERE x.kind='item' AND x.ref_id=i.id AND x.user_id=${user.id})`,
  };
  const custom = new Map(
    all('SELECT * FROM fields')
      .map((f) => [norm(f.name), f])
      .reverse(),
  );
  let usesArchived = false;

  const like = (col, v) =>
    norm(v.v)
      .split(' ')
      .filter(Boolean)
      .map((w) => `${col} LIKE ${q(`%${w.replace(/[\\%_]/g, '\\$&')}%`)} ESCAPE '\\'`)
      .join(' AND ') || '1';
  const history = (n) => {
    const field = {
      status: 'status',
      assignee: 'assignee',
      priority: 'priority',
      sprint: 'sprint',
      release: 'release',
      resolution: 'resolution',
      reporter: 'reporter',
      points: 'points',
      due: 'due',
      type: 'type',
      parent: 'parent',
    }[n.field];
    if (!field) fail('{name} has no history to search', n.at, { name: n.name });
    const names = (v) =>
      vals(v)
        .flatMap((x) =>
          x.fn || ['assignee', 'reporter'].includes(field) ? people(x).map((id) => users().find((u) => u.id === id).name) : [x.v],
        )
        .map((x) => norm(x));
    const w = n.when || {};
    const c = ['h.item_id=i.id', `h.field='${field}'`];
    if (w.from) c.push(`norm(h.from_text) IN (${names(w.from).map(q).join(',')})`);
    if (w.to) c.push(`norm(h.to_text) IN (${names(w.to).map(q).join(',')})`);
    if (w.by) c.push(inList('h.user_id', vals(w.by).flatMap(people)));
    if (w.after) c.push(`h.at>=${q(asTime(w.after))}`);
    if (w.before) c.push(`h.at<${q(asTime(w.before))}`);
    if (w.on) {
      c.push(`h.at>=${q(asTime(w.on))}`, `h.at<${q(asTime(w.on, true))}`);
    }
    if (w.during) {
      const [a, b] = vals(w.during);
      if (!b) fail('DURING needs two dates', n.at);
      c.push(`h.at>=${q(asTime(a))}`, `h.at<${q(asTime(b, true))}`);
    }
    if (n.op === 'changed') return `EXISTS (SELECT 1 FROM history h WHERE ${c.join(' AND ')})`;
    const list = names(n.value);
    const m = list.map(q).join(','),
      m2 = list.map(q).join(',');
    const had = `EXISTS (SELECT 1 FROM history h WHERE ${c.join(' AND ')} AND (norm(h.to_text) IN (${m}) OR norm(h.from_text) IN (${m2})))`;
    const cur = Object.keys(w).length ? '0' : sets[n.field] ? sets[n.field](vals(n.value)) : '0';
    return n.op === 'was' ? `(${had} OR (${cur}))` : `NOT (${had} OR (${cur}))`;
  };
  const node = (n) => {
    if (n.and) return `(${n.and.map(node).join(' AND ')})`;
    if (n.or) return `(${n.or.map(node).join(' OR ')})`;
    if (n.not) return `NOT COALESCE(${node(n.not)},0)`;
    if (['was', 'was not', 'changed'].includes(n.op)) return history(n);
    if (n.field === 'archived') usesArchived = true;
    if (yes[n.field]) {
      if (n.op === 'is') return `NOT ${yes[n.field]}`;
      if (n.op === 'is not') return yes[n.field];
      const t = ['yes', 'true', '1', 'impediment'].includes(norm(vals(n.value)[0].v));
      return t === (n.op !== '!=') ? yes[n.field] : `NOT ${yes[n.field]}`;
    }
    if (n.op === 'is' || n.op === 'is not') {
      const c = custom.get(norm(n.name));
      const e = empty[n.field] || (!FIELDS[n.field] && c ? `COALESCE(json_extract(i.fields,'$."${c.id}"'),'') IN ('','[]')` : null);
      if (!e) fail(FIELDS[n.field] ? '{word} cannot be empty' : 'There is no field called "{word}"', n.at, { word: n.name });
      return n.op === 'is' ? `(${e})` : `NOT (${e})`;
    }
    const list = vals(n.value),
      first = list[0];
    if (!first) fail('The list is empty', n.at);
    const pos = ['=', 'in'].includes(n.op),
      neg = ['!=', 'not in'].includes(n.op);
    if (['text', 'summary', 'description', 'comment'].includes(n.field)) {
      const c =
        n.field === 'comment'
          ? (v) => `EXISTS (SELECT 1 FROM comments x WHERE x.item_id=i.id AND ${like('norm(x.body)', v)})`
          : n.field === 'text'
            ? (v) => like('i.search', v)
            : (v) => like(`norm(i.${n.field})`, v);
      if (['~', '='].includes(n.op)) return `(${c(first)})`;
      if (['!~', '!='].includes(n.op)) return `NOT (${c(first)})`;
      fail('Use ~ to search inside {name}', n.at, { name: n.name });
    }
    if (n.field === 'priority' && ['>', '<', '>=', '<='].includes(n.op)) {
      const x = PRI[norm(first.v)] || fail('There is no priority called "{word}"', first.at, { word: first.v });
      return `i.priority${{ '>': '<', '<': '>', '>=': '<=', '<=': '>=' }[n.op]}${x}`;
    }
    if (n.field === 'key' && ['>', '<', '>=', '<='].includes(n.op)) {
      const it = one(first);
      const r = all('SELECT project_id, num FROM items WHERE id=?', it)[0];
      return `(i.project_id=${r.project_id} AND i.num${n.op}${r.num})`;
    }
    if (n.field === 'labels' && n.op === '~')
      return `EXISTS (SELECT 1 FROM item_labels x WHERE x.item_id=i.id AND ${like('norm(x.label)', first)})`;
    if (sets[n.field]) {
      if (pos) return `(${sets[n.field](list)})`;
      if (neg) return `NOT COALESCE((${sets[n.field](list)}),0)`;
      fail('{name} does not work with {op}', n.at, { name: n.name, op: n.op });
    }
    if (times[n.field]) {
      const c = times[n.field];
      const isDayValue = !first.fn && /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(first.v);
      if (n.op === '=') return `(${c}>=${q(asTime(first))} AND ${c}<${q(asTime(first, true))})`;
      if (n.op === '!=') return `NOT COALESCE((${c}>=${q(asTime(first))} AND ${c}<${q(asTime(first, true))}),0)`;
      if (n.op === '>') return `${c}>=${q(asTime(first, isDayValue))}`;
      if (n.op === '<=') return `${c}<${q(asTime(first, isDayValue))}`;
      return cmp(c, n.op, asTime(first), n);
    }
    if (n.field === 'due' || n.field === 'start')
      return neg && list.length > 1
        ? list.map((v) => cmp(`i.${n.field}_date`, '!=', asDay(v), n)).join(' AND ')
        : n.op === 'in'
          ? `(${list.map((v) => cmp(`i.${n.field}_date`, '=', asDay(v), n)).join(' OR ')})`
          : cmp(`i.${n.field}_date`, n.op, asDay(first), n);
    if (n.field === 'workdate') return `EXISTS (SELECT 1 FROM worklogs w WHERE w.item_id=i.id AND ${cmp('w.day', n.op, asDay(first), n)})`;
    if (numbers[n.field]) {
      const x = (v) => {
        try {
          const k = FIELDS[n.field] === 'minutes' ? minutes(v.v) : Number(v.v);
          if (!Number.isFinite(k)) throw 0;
          return k;
        } catch {
          fail('"{word}" is not a number', v.at, { word: v.v });
        }
      };
      return n.op === 'in'
        ? `(${list.map((v) => cmp(numbers[n.field], '=', x(v), n)).join(' OR ')})`
        : cmp(numbers[n.field], n.op, x(first), n);
    }
    const c = custom.get(norm(n.name));
    if (c) {
      const col = `json_extract(i.fields,'$."${c.id}"')`;
      if (c.kind === 'user') {
        const p = list.flatMap(people);
        return neg ? `NOT COALESCE(${inList(col, p)},0)` : inList(col, p);
      }
      if (c.kind === 'multi') {
        const s = `EXISTS (SELECT 1 FROM json_each(${col}) j WHERE lower(j.value) IN (${list.map((v) => q(String(v.v).toLowerCase())).join(',')}))`;
        return neg ? `NOT ${s}` : s;
      }
      if (c.kind === 'number') return cmp(col, n.op, Number(first.v), n);
      if (c.kind === 'date') return cmp(col, n.op, asDay(first), n);
      if (c.kind === 'yes') return `COALESCE(${col},0)${neg ? '<>' : '='}${['yes', 'true', '1'].includes(norm(first.v)) ? 1 : 0}`;
      if (n.op === '~') return like(`norm(${col})`, first);
      if (n.op === '!~') return `NOT COALESCE((${like(`norm(${col})`, first)}),0)`;
      const s = `lower(${col}) IN (${list.map((v) => q(String(v.v).toLowerCase())).join(',')})`;
      if (pos) return s;
      if (neg) return `NOT COALESCE(${s},0)`;
      fail('{name} does not work with {op}', n.at, { name: n.name, op: n.op });
    }
    fail('There is no field called "{word}"', n.at, { word: n.name });
  };
  const sql = where ? node(where) : '1';
  const SORT = {
    ...numbers,
    ...times,
    key: 'i.project_id {d}, i.num',
    due: 'i.due_date',
    start: 'i.start_date',
    priority: null,
    status: 's.sort',
    type: '(SELECT name FROM types t WHERE t.id=i.type_id)',
    assignee: '(SELECT name FROM users u WHERE u.id=i.assignee_id)',
    reporter: '(SELECT name FROM users u WHERE u.id=i.reporter_id)',
    project: '(SELECT name FROM projects x WHERE x.id=i.project_id)',
    summary: 'lower(i.summary)',
    sprint: '(SELECT start_date FROM sprints x WHERE x.id=i.sprint_id)',
    resolution: 'i.resolution',
    category: "CASE s.cat WHEN 'todo' THEN 0 WHEN 'prog' THEN 1 ELSE 2 END",
    team: '(SELECT name FROM teams x WHERE x.id=i.team_id)',
    release: "(SELECT min(v.name) FROM item_versions x JOIN versions v ON v.id=x.version_id WHERE x.item_id=i.id AND x.kind='fix')",
    parent: '(SELECT key FROM items x WHERE x.id=i.parent_id)',
    tests: `CASE WHEN ${covered.failing} THEN 0 WHEN ${covered.waiting} THEN 1 WHEN ${covered.passing} THEN 2 END`,
    checklist: 'CASE WHEN i.boxes>0 THEN 1.0*i.ticked/i.boxes END',
  };
  const by = order.map((o) => {
    if (o.field === 'priority') return `i.priority ${o.dir === 'DESC' ? 'ASC' : 'DESC'}`;
    const c = custom.get(norm(o.name));
    const col = SORT[o.field] || (c && `json_extract(i.fields,'$."${c.id}"')`);
    if (!col) fail('Items cannot be sorted by {name}', o.at, { name: o.name });
    return col.includes('{d}') ? `${col.replace('{d}', o.dir)} ${o.dir}` : `${col} IS NULL, ${col} ${o.dir}`;
  });
  return {
    sql: usesArchived ? sql : `i.archived_at IS NULL AND ${sql}`,
    args,
    order: by.length ? by.join(', ') + ', i.id' : 'i.rank, i.id',
  };
}
export const LINKS = {
  blocks: ['blocks', 'out'],
  'is blocked by': ['blocks', 'in'],
  relates: ['relates', 'out'],
  'relates to': ['relates', 'out'],
  duplicates: ['duplicates', 'out'],
  'is duplicated by': ['duplicates', 'in'],
  clones: ['clones', 'out'],
  'is cloned by': ['clones', 'in'],
  causes: ['causes', 'out'],
  'is caused by': ['causes', 'in'],
};
