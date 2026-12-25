// Automation: rules that start by themselves, check, then act. The list, the ready-made ones, and the page where a rule is built.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  S,
  T,
  ago,
  api,
  attempt,
  commas,
  cx,
  dirOf,
  field,
  fmtFull,
  go,
  num,
  plural,
  project,
  projects,
  reboot,
  setQ,
  t,
  team,
  toast,
  uniq,
  use,
  useGet,
  usePhone,
  user,
} from './lib.js';
import {
  Area,
  Avatar,
  Bones,
  Btn,
  Copy,
  Dialog,
  Drop,
  Empty,
  Ib,
  Icon,
  Inline,
  Input,
  Menu,
  Note,
  Oops,
  Pick,
  PickList,
  Pill,
  Row,
  Seg,
  Switch,
  confirm,
  show,
} from './ui.jsx';
import { FieldInput, RES, Square, labelOpts, priOpts, projectOpts, userOpts } from './bits.jsx';
import { FIELD } from './panels.jsx';
import { FindItem } from './find.jsx';
import { JqlBox } from './search.jsx';
import { errText } from './errors.js';

// ---- what a rule can start with, and what it can do
const TRIG = {
  'item.created': ['square-plus', T('An item is created'), 0],
  'item.moved': ['arrow-right-left', T('The status changes'), 0],
  'item.updated': ['pencil', T('A field changes'), 0],
  'item.assigned': ['user-round-check', T('The assignee changes'), 0],
  'item.commented': ['message-square', T('Someone comments'), 0],
  'item.linked': ['link', T('A link is added'), 0],
  'item.worked': ['timer', T('Time is logged'), 0],
  'boxes.done': ['square-check', T('Its check list is finished'), 0],
  'approval.done': ['stamp', T('An approval is answered'), 0],
  'form.answered': ['clipboard-list', T('A form is sent'), 0],
  'test.failed': ['flask-conical', T('A test fails'), 0],
  'sprint.created': ['repeat', T('A sprint is created'), 1],
  'sprint.started': ['play', T('A sprint starts'), 1],
  'sprint.completed': ['flag', T('A sprint is completed'), 1],
  'release.created': ['package-plus', T('A release is created'), 1],
  'release.released': ['package-check', T('A release goes out'), 1],
  'round.closed': ['clipboard-check', T('A round of tests is finished'), 1],
  'branch.created': ['git-branch', T('A branch is made'), 2],
  'commit.pushed': ['git-commit-horizontal', T('A commit is pushed'), 2],
  'pr.opened': ['git-pull-request', T('A pull request is opened'), 2],
  'pr.merged': ['git-merge', T('A pull request is merged'), 2],
  'pr.closed': ['git-pull-request-closed', T('A pull request is closed without merging'), 2],
  'build.done': ['hammer', T('A build finishes'), 2],
  'deploy.done': ['rocket', T('A deployment finishes'), 2],
  schedule: ['calendar-clock', T('On a schedule'), 3],
  webhook: ['webhook', T('Another program calls it'), 3],
  manual: ['mouse-pointer-click', T('Someone runs it from an item'), 3],
};
const TGROUPS = [T('Items'), T('Sprints and releases'), T('Code'), T('Time and other programs')];
const DO = {
  move: ['arrow-right', T('Change the status')],
  edit: ['pencil', T('Change fields')],
  assign: ['user-round-check', T('Assign it')],
  comment: ['message-square', T('Add a comment')],
  create: ['square-plus', T('Create an item')],
  subtasks: ['list-checks', T('Add subtasks')],
  link: ['link', T('Link it to another item')],
  notify: ['bell', T('Notify people')],
  request: ['webhook', T('Call another program')],
  archive: ['archive', T('Archive it')],
  log: ['scroll-text', T('Write in the history of the rule')],
};
const CHECKS = {
  jql: ['filter', T('Only if the item matches a search')],
  compare: ['equal', T('Only if a value is what you expect')],
  who: ['user', T('Only if certain people did it')],
};
const FRESH = {
  jql: () => ({ t: 'cond', jql: '' }),
  compare: () => ({ t: 'cond', kind: 'compare', left: '{{item.status}}', op: 'is', right: '' }),
  who: () => ({ t: 'cond', kind: 'who', is: [] }),
  if: () => ({ t: 'if', cond: [{ t: 'cond', jql: '' }], yes: [], no: [] }),
  each: () => ({ t: 'each', of: 'children', steps: [] }),
  move: () => ({ t: 'act', kind: 'move', to: '' }),
  edit: () => ({ t: 'act', kind: 'edit', set: {} }),
  assign: () => ({ t: 'act', kind: 'assign', how: 'balanced' }),
  comment: () => ({ t: 'act', kind: 'comment', text: '' }),
  create: () => ({ t: 'act', kind: 'create', type: 'Task', summary: '', under: '' }),
  subtasks: () => ({ t: 'act', kind: 'subtasks', list: [], same: true }),
  link: () => ({ t: 'act', kind: 'link', link: 'relates to', to: '' }),
  notify: () => ({ t: 'act', kind: 'notify', to: ['assignee'], text: '' }),
  request: () => ({ t: 'act', kind: 'request', method: 'POST', url: '', body: '' }),
  archive: () => ({ t: 'act', kind: 'archive' }),
  log: () => ({ t: 'act', kind: 'log', text: '' }),
};
const OF = {
  children: T('each item under it'),
  parent: T('the item above it'),
  siblings: T('the other items beside it'),
  blocked: T('each item it blocks'),
  linked: T('each item linked to it'),
  sprint: T('each item in the sprint'),
  release: T('each item in the release'),
  search: T('each item a search finds'),
};
const OPS = {
  is: T('is'),
  isnot: T('is not'),
  has: T('contains'),
  hasnot: T('does not contain'),
  more: T('is more than'),
  less: T('is less than'),
  empty: T('is empty'),
  filled: T('is filled'),
};
const HOW = {
  balanced: T('whoever has the least open work'),
  round: T('each person in turn'),
  actor: T('whoever started the rule'),
  reporter: T('the reporter'),
  lead: T('the project lead'),
  user: T('one person'),
  none: T('nobody'),
};
const WHO = {
  assignee: T('Assignee'),
  reporter: T('Reporter'),
  watchers: T('Everyone watching it'),
  actor: T('Whoever started the rule'),
  lead: T('Project lead'),
  project: T('Everyone in the project'),
};
/** The same people inside a sentence. */
const WHOS = {
  assignee: T('the assignee'),
  reporter: T('the reporter'),
  watchers: T('everyone watching it'),
  actor: T('whoever started the rule'),
  lead: T('the project lead'),
  project: T('everyone in the project'),
};
const LINKS = [T('relates to'), T('blocks'), T('is blocked by'), T('duplicates'), T('causes'), T('is caused by')];
const WD = [T('Sunday'), T('Monday'), T('Tuesday'), T('Wednesday'), T('Thursday'), T('Friday'), T('Saturday')];
const VARS = [
  ['item.key', T('Key'), 'i'],
  ['item.summary', T('Title'), 'i'],
  ['item.status', T('Status'), 'i'],
  ['item.type', T('Type'), 'i'],
  ['item.priority', T('Priority'), 'i'],
  ['item.assignee.first', T('First name of the assignee'), 'i'],
  ['item.assignee', T('Assignee'), 'i'],
  ['item.reporter', T('Reporter'), 'i'],
  ['item.points', T('Story points'), 'i'],
  ['item.due', T('Due date'), 'i'],
  ['item.sprint', T('Sprint'), 'i'],
  ['item.release', T('Release'), 'i'],
  ['item.labels', T('Labels'), 'i'],
  ['item.component', T('Components'), 'i'],
  ['item.team', T('Team'), 'i'],
  ['item.parent.key', T('Key of the item above it'), 'i'],
  ['item.parent.summary', T('Title of the item above it'), 'i'],
  ['item.checklist', T('How much of its check list is ticked, like 3/5'), 'i'],
  ['item.children', T('How many items are under it'), 'i'],
  ['item.openChildren', T('How many items under it are not finished'), 'i'],
  ['item.url', T('Link to the item'), 'i'],
  ['item.project', T('Project'), 'i'],
  ['trigger.key', T('Key of the item that started it'), 'e'],
  ['trigger.summary', T('Title of the item that started it'), 'e'],
  ['change.from', T('Value before the change'), ['item.moved', 'item.updated', 'item.assigned']],
  ['change.to', T('Value after the change'), ['item.moved', 'item.updated', 'item.assigned']],
  ['comment', T('Text of the comment'), ['item.commented']],
  ['state', T('Result'), ['approval.done', 'build.done', 'deploy.done']],
  ['pr.title', T('Title of the pull request'), ['pr.opened', 'pr.merged', 'pr.closed']],
  ['pr.url', T('Link to the pull request'), ['pr.opened', 'pr.merged', 'pr.closed']],
  ['pr.author', T('Who opened the pull request'), ['pr.opened', 'pr.merged', 'pr.closed']],
  ['branch.name', T('Name of the branch'), ['branch.created']],
  ['commit.message', T('Text of the commit'), ['commit.pushed']],
  ['build.name', T('Name of the build'), ['build.done']],
  ['build.url', T('Link to the build'), ['build.done']],
  ['deploy.env', T('Where it was deployed'), ['deploy.done']],
  ['sprint.name', T('Name of the sprint'), ['sprint.created', 'sprint.started', 'sprint.completed']],
  ['sprint.goal', T('Goal of the sprint'), ['sprint.created', 'sprint.started', 'sprint.completed']],
  ['release.name', T('Name of the release'), ['release.created', 'release.released']],
  ['test.name', T('Name of the test'), ['test.failed']],
  ['test.note', T('What the tester wrote'), ['test.failed']],
  ['round.name', T('Name of the round'), ['test.failed', 'round.closed']],
  ['round.pass', T('How many tests passed'), ['round.closed']],
  ['round.fail', T('How many tests failed'), ['round.closed']],
  ['round.left', T('How many tests were not run'), ['round.closed']],
  ['body', T('What the other program sent'), ['webhook']],
  ['user', T('Who did it'), 'u'],
  ['user.first', T('First name of who did it'), 'u'],
  ['today', T('Today'), 'a'],
  ['today+7', T('Today plus 7 days'), 'a'],
  ['rule.name', T('Name of the rule'), 'a'],
];
const VNAME = new Map(VARS.map(([k, l]) => [k, l]));

// ---- in words
const iso = (s) => `\u2068${s}\u2069`;
/** A text with {{values}} as people read it. Its direction follows its own words, not the names of the values in it. */
const human = (s, max) => {
  const raw = String(s || ''),
    x = raw.replace(
      /\{\{\s*([^}|]+?)\s*(?:\|[^}]*)?\}\}/g,
      (_, k) => `[${VNAME.has(k) ? t(VNAME.get(k)) : k.replace(/^(item\.field|body)\./, '')}]`,
    ),
    d = dirOf(raw.replace(/\{\{[^}]*\}\}/g, ''));
  const text = max && x.length > max ? `${x.slice(0, max).trimEnd()}…` : x;
  return d ? `${d === 'ltr' ? '\u2066' : '\u2067'}${text}\u2069` : text;
};
const listed = (l, or) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(t(', '))} ${or ? t('or') : t('and')} ${l.at(-1)}`);
export function sayTrigger(x) {
  if (!x?.kind) return t('Choose what starts it');
  const k = x.kind;
  if (k === 'item.moved') {
    const cats = { todo: t('to do'), prog: t('in progress'), done: t('finished') };
    if (x.toCat) return t('An item becomes {state}', { state: cats[x.toCat] });
    if (x.from?.length && x.to?.length) return t('The status goes from {a} to {b}', { a: listed(x.from, true), b: listed(x.to, true) });
    if (x.to?.length) return t('The status becomes {b}', { b: listed(x.to, true) });
    if (x.from?.length) return t('The status leaves {a}', { a: listed(x.from, true) });
  }
  if (k === 'item.updated' && x.fields?.length)
    return t('{fields} changes', {
      fields: listed(
        x.fields.map((f) => t(FIELD[f] || f)),
        true,
      ),
    });
  if (k === 'approval.done' && x.state) return x.state === 'approved' ? t('An approval is given') : t('An approval is declined');
  if (k === 'build.done' && x.state) return x.state === 'failed' ? t('A build fails') : t('A build passes');
  if (k === 'deploy.done') {
    const e = [].concat(x.env || [])[0];
    return x.state === 'failed' ? t('A deployment fails') : e ? t('It is live on {env}', { env: iso(e) }) : t(TRIG[k][1]);
  }
  if (k === 'schedule') {
    const at = iso(x.at || '09:00');
    return x.every === 'minutes'
      ? t('Every {n} minutes', { n: x.n || 60 })
      : x.every === 'day'
        ? t('Every day at {at}', { at })
        : x.every === 'week'
          ? t('Every {days} at {at}', { days: listed((x.days?.length ? x.days : [0]).map((d) => t(WD[d]))), at })
          : x.every === 'month'
            ? t('On day {n} of every month at {at}', { n: x.dom || 1, at })
            : t('Every workday at {at}', { at });
  }
  return t(TRIG[k]?.[1] || k);
}
const whoName = (w) =>
  WHOS[w] ? t(WHOS[w]) : String(w).startsWith('team:') ? team(Number(String(w).slice(5)))?.name || '' : user(Number(w))?.name || '';
export function sayStep(s, max) {
  if (s.t === 'cond') {
    if (s.kind === 'compare')
      return t('Only if {a} {op} {b}', {
        a: human(s.left),
        op: t(OPS[s.op] || s.op),
        b: s.op === 'empty' || s.op === 'filled' ? '' : human(s.right),
      }).trim();
    if (s.kind === 'who')
      return s.not
        ? t('Only if it was not {names}', { names: listed((s.is || []).map(whoName), true) })
        : t('Only if it was {names}', { names: listed((s.is || []).map(whoName), true) });
    return s.jql ? t('Only if it matches {q}', { q: iso(s.jql) }) : t(CHECKS.jql[1]);
  }
  if (s.t === 'if') return t('If this is true, do one thing, otherwise another');
  if (s.t === 'each') return t('For {which}', { which: t(OF[s.of] || s.of) });
  const a = s;
  switch (a.kind) {
    case 'move':
      return a.to ? t('Move it to {status}', { status: human(a.to) }) : t(DO.move[1]);
    case 'edit': {
      const k = Object.keys(a.set || {});
      return k.length ? t('Change {fields}', { fields: listed(k.map(setName)) }) : t(DO.edit[1]);
    }
    case 'assign':
      return t('Assign it to {who}', { who: a.how === 'user' ? user(Number(a.userId))?.name || t('one person') : t(HOW[a.how] || a.how) });
    case 'comment':
      return a.text ? t('Comment: {text}', { text: human(a.text, max) }) : t(DO.comment[1]);
    case 'create':
      return a.summary ? t('Create a {type}: {title}', { type: a.type, title: human(a.summary, max) }) : t(DO.create[1]);
    case 'subtasks':
      return a.list?.length ? t('Add subtasks: {list}', { list: commas(a.list) }) : t(DO.subtasks[1]);
    case 'link':
      return a.to ? t('Link it: {how} {key}', { how: t(a.link), key: human(a.to) }) : t(DO.link[1]);
    case 'notify':
      return a.to?.length ? t('Tell {names}: {text}', { names: listed(a.to.map(whoName)), text: human(a.text, max) }) : t(DO.notify[1]);
    case 'request':
      return a.url ? t('Call {url}', { url: iso(human(a.url)) }) : t(DO.request[1]);
    case 'log':
      return a.text ? t('Write in the history: {text}', { text: human(a.text, max) }) : t(DO.log[1]);
    default:
      return t(DO[a.kind]?.[1] || a.kind);
  }
}
const SETS = {
  priority: T('Priority'),
  points: T('Story points'),
  due: T('Due date'),
  start: T('Start date'),
  sprint: T('Sprint'),
  release: T('Release'),
  addLabels: T('Add labels'),
  removeLabels: T('Remove labels'),
  component: T('Component'),
  team: T('Team'),
  flagged: T('Flag'),
  summary: T('Title'),
  description: T('Description'),
  security: T('Who can see it'),
};
const setName = (k) => (k.startsWith('field:') ? field(k.slice(6))?.name || t('A removed field') : t(SETS[k] || k));
const stepIcon = (s) =>
  s.t === 'cond' ? CHECKS[s.kind || 'jql']?.[0] : s.t === 'if' ? 'split' : s.t === 'each' ? 'repeat-2' : DO[s.kind]?.[0];
/** Says what is still missing in a step, or nothing. */
function lacks(s) {
  if (s.t === 'cond')
    return s.kind === 'who'
      ? !s.is?.length && t('Choose who')
      : s.kind === 'compare'
        ? !s.left && t('Choose a value')
        : !s.jql?.trim() && t('Write what it has to match');
  if (s.t === 'if') return s.cond.some((c) => lacks(c)) && t('Write what it has to match');
  if (s.t === 'each') return !s.steps.length ? t('Add what to do for each one') : s.of === 'search' && !s.jql && t('Write the search');
  switch (s.kind) {
    case 'move':
      return !s.to && t('Choose a status');
    case 'edit':
      return !Object.keys(s.set || {}).length && t('Choose a field');
    case 'assign':
      return s.how === 'user' && !s.userId && t('Choose who');
    case 'comment':
    case 'log':
      return !s.text?.trim() && t('Write the text');
    case 'create':
      return !s.summary?.trim() && t('Give it a title first.');
    case 'subtasks':
      return !s.list?.length && t('Write at least one');
    case 'link':
      return !s.to?.trim() && t('Write a key');
    case 'notify':
      return !s.to?.length ? t('Choose who') : !s.text?.trim() && t('Write the text');
    case 'request':
      return !s.url?.trim() && t('Write the address');
    default:
      return '';
  }
}
const each = (l, f) =>
  (l || []).forEach((s) => {
    f(s);
    each(s.steps, f);
    each(s.yes, f);
    each(s.no, f);
  });
const missing = (doc) => {
  let n = doc.trigger?.kind ? 0 : 1;
  each(doc.steps, (s) => {
    if (lacks(s)) n++;
  });
  return n;
};
/** The ready-made rules are written in English. Their texts are shown, and kept, in the person's language. */
const speak = (x) =>
  Array.isArray(x)
    ? x.map(speak)
    : x && typeof x === 'object'
      ? Object.fromEntries(
          Object.entries(x).map(([k, v]) => [
            k,
            ['text', 'summary', 'description'].includes(k) && typeof v === 'string' ? t(v) : k === 'list' ? v.map((y) => t(y)) : speak(v),
          ]),
        )
      : x;
const LOG = {
  already: ([k, s]) => t('{key} is already in {to}', { key: k, to: s }),
  moved: ([k, s]) => t('{key} goes to {to}', { key: k, to: s }),
  edited: ([k, f]) => t('{key} gets a new {fields}', { key: k, fields: commas(f.split(', ').map(setName)) }),
  assigned: ([k, n]) => t('{key} is assigned to {name}', { key: k, name: n === '-' ? t('Nobody') : n }),
  commented: ([k]) => t('A comment is written on {key}', { key: k }),
  created: ([k]) => t('{key} is created', { key: k }),
  subtasks: ([k, n]) => t('{n} subtasks are added under {key}', { n, key: k }),
  linked: ([k, x]) => t('{key} is linked to {to}', { key: k, to: x }),
  notified: ([n]) => t('{names} are told', { names: n === '-' ? t('Nobody') : n }),
  would_send: ([u]) => t('It would call {url}', { url: iso(u) }),
  sending: ([u]) => t('Calling {url}', { url: iso(u) }),
  sent: ([u, c]) => t('Called {url}, the answer was {code}', { url: iso(u), code: c }),
  not_sent: ([u, w]) => t('{url} did not answer: {why}', { url: iso(u), why: w }),
  blocked_address: ([u]) => t('{url} is a private address, so it was not called', { url: iso(u) }),
  demo_sends_nothing: ([u]) => t('This is the demo, so {url} was not called', { url: iso(u) }),
  archived: ([k]) => t('{key} is archived', { key: k }),
  note: ([x]) => x,
  stopped: ([q]) => t('Stopped here: it does not match {q}', { q: iso(human(q)) }),
  owner_gone: () => t('The person who owns this rule has left. Save it again to take it over.'),
  needs_item: () => t('This step needs an item, and nothing here gives it one.'),
  broken: ([w]) => w,
};
const sayLog = (l) => LOG[l.code]?.(l.args || []) || errText({ code: l.code, name: l.args?.[1], to: l.args?.[1], message: l.args?.[1] }, t);
const Log = ({ log }) => (
  <ol class="rlog">
    {log.map((l, n) => (
      <li key={n} class={l.ok === false ? 'bad' : l.ok === null ? 'stop' : ''}>
        <Icon n={l.ok === false ? 'circle-x' : l.ok === null ? 'circle-minus' : 'circle-check'} s={16} />
        <span dir="auto">{sayLog(l)}</span>
      </li>
    ))}
    {!log.length && (
      <li class="stop">
        <Icon n="circle-minus" s={16} />
        {t('Nothing happened')}
      </li>
    )}
  </ol>
);
const RUN = {
  done: ['done', T('Worked'), 'circle-check'],
  partial: ['warn', T('Worked in part'), 'circle-alert'],
  failed: ['bad', T('Failed'), 'circle-x'],
  nothing: ['', T('Nothing to do'), 'circle-minus'],
};
const RunState = ({ s }) =>
  RUN[s] ? (
    <Pill tone={RUN[s][0]} icon={RUN[s][2]}>
      {t(RUN[s][1])}
    </Pill>
  ) : null;

// ---- the list
export function Rules({ p }) {
  const q = use(() => S.route.q.rule);
  if (!p.can.automate)
    return (
      <Empty
        icon="zap"
        title={t('Rules are for the admins of this project')}
        text={t('Ask one of them if you need the project to do something by itself.')}
      />
    );
  return q ? <Builder key={q} p={p} id={q} back={() => setQ({ rule: null, from: null }, false)} /> : <Listed p={p} />;
}
export function RulesAll({ id }) {
  if (id && S.admin)
    return (
      <div class="page">
        <Builder key={id} id={id} back={() => go('/rules')} />
      </div>
    );
  const mine = projects().filter((p) => p.can.automate);
  return (
    <div class="page mid">
      <header class="phead">
        <div>
          <h1>{t('Rules')}</h1>
          <p>{t('A rule here works in every project. A rule for one project is on the page of that project.')}</p>
        </div>
      </header>
      {S.admin && <Listed />}
      <h3 class="mt mb">{t('Rules of one project')}</h3>
      {mine.length ? (
        <div class="cards">
          {mine.map((p) => (
            <a key={p.id} class="pcard" href={`#/p/${p.key}/rules`}>
              <header>
                <Square p={p} s={28} />
                <b class="cut">{p.name}</b>
                <Icon n="chevron-right" s={16} />
              </header>
            </a>
          ))}
        </div>
      ) : (
        <p class="mut">{t('You are not an admin of any project.')}</p>
      )}
    </div>
  );
}
const urlOf = (p, id, from) =>
  p ? `/p/${p.key}/rules?rule=${id}${from != null ? `&from=${from}` : ''}` : `/rules/${id}${from != null ? `?from=${from}` : ''}`;
function Listed({ p }) {
  const base = `/rules/${p?.id || 'all'}`,
    [list, e, again] = useGet(base),
    [lib] = useGet('/rules/library');
  if (e) return <Oops e={e} again={again} />;
  const make = () =>
    show((done) => (
      <Library
        lib={lib || []}
        done={(n) => {
          done();
          if (n !== undefined) go(urlOf(p, 'new', n));
        }}
      />
    ));
  const flip = async (r, on) => {
    if (await attempt(() => api.patch(`${base}/${r.id}`, { enabled: on }), on ? t('The rule is on') : t('The rule is off'))) again();
  };
  return (
    <section class={p ? 'mt' : ''}>
      <header class="phead">
        <div>
          <h2>{p ? t('Automation') : t('Rules for all projects')}</h2>
          <p>{t('Rules do the repeated work for the team. There is no limit on how many you have or how often they run.')}</p>
        </div>
        <span class="sp" />
        <Btn kind="hot" icon="plus" onClick={make}>
          {t('Create a rule')}
        </Btn>
      </header>
      {!list ? (
        <Bones n={5} h={46} />
      ) : !list.length ? (
        <>
          <Empty icon="zap" title={t('No rules yet')} text={t('Start with one of these, then change it as you like.')} />
          <Ready lib={(lib || []).slice(0, 6)} onPick={(n) => go(urlOf(p, 'new', n))} />
        </>
      ) : (
        <div class="rlist">
          {list.map((r) => {
            const acts = r.doc.steps.flatMap((s) => (s.t === 'each' ? [s, ...s.steps] : [s])).filter((s) => s.t !== 'cond');
            return (
              <div class={cx('rrow rule_', !r.enabled && 'off')} key={r.id}>
                <Switch on={r.enabled} onChange={(v) => flip(r, v)} aria={r.name} />
                <button type="button" class="rmain" onClick={() => go(urlOf(p, r.id))}>
                  <b class="cut" dir="auto">
                    {t(r.name)}
                  </b>
                  <span class="chain">
                    <span class="rchip when">
                      <Icon n={TRIG[r.doc.trigger.kind]?.[0]} s={14} />
                      {sayTrigger(r.doc.trigger)}
                    </span>
                    {acts.slice(0, 3).map((s, n) => (
                      <>
                        <Icon key={`a${n}`} n="arrow-right" s={13} />
                        <span class="rchip" key={n}>
                          <Icon n={stepIcon(s)} s={14} />
                          <span class="cut">{sayStep(s, 42)}</span>
                        </span>
                      </>
                    ))}
                    {acts.length > 3 && <span class="mut">+{acts.length - 3}</span>}
                  </span>
                </button>
                <span class="rend">
                  {r.lastState && <RunState s={r.lastState} />}
                  <small class="mut">
                    {r.runs ? t('{n}, last {when}', { n: plural(r.runs, 'run', 'runs'), when: ago(r.lastRunAt) }) : t('Has not run yet')}
                  </small>
                </span>
                <Avatar id={r.ownerId} size={26} />
                <Menu
                  align="end"
                  button={(b) => <Ib n="ellipsis" label={t('More actions')} {...b} />}
                  items={[
                    { icon: 'pencil', label: t('Edit'), onClick: () => go(urlOf(p, r.id)) },
                    {
                      icon: 'copy',
                      label: t('Make a copy'),
                      onClick: async () => {
                        if (
                          await attempt(
                            () => api.post(base, { name: `${t(r.name)} (${t('copy')})`, doc: r.doc, enabled: false }),
                            t('The copy is off until you turn it on'),
                          )
                        )
                          again();
                      },
                    },
                    '-',
                    {
                      icon: 'trash-2',
                      bad: true,
                      label: t('Delete'),
                      onClick: async () => {
                        if (
                          (await confirm(
                            t('Delete the rule "{name}"?', { name: t(r.name) }),
                            t('Its history goes with it. What it already did stays.'),
                            t('Delete'),
                            { bad: true },
                          )) &&
                          (await attempt(() => api.del(`${base}/${r.id}`), t('The rule is deleted')))
                        )
                          again();
                      },
                    },
                  ]}
                />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
const GROUPS = {
  Code: [T('Code'), 'git-pull-request'],
  Flow: [T('Flow'), 'arrow-right-left'],
  People: [T('People'), 'users-round'],
  Time: [T('Time'), 'calendar-clock'],
};
const Ready = ({ lib, onPick }) => (
  <div class="ready">
    {lib.map((r, n) => (
      <button type="button" key={n} class="pcard" onClick={() => onPick(r.n ?? n)}>
        <header>
          <span class="tile">
            <Icon n={TRIG[r.doc.trigger.kind]?.[0]} s={18} />
          </span>
          <b>{t(r.name)}</b>
        </header>
      </button>
    ))}
  </div>
);
function Library({ lib, done }) {
  const all = lib.map((r, n) => ({ ...r, n }));
  return (
    <Dialog
      title={t('Create a rule')}
      width={860}
      onClose={() => done()}
      foot={
        <>
          <span class="mut">{t('You can change everything in it before it starts.')}</span>
          <span class="sp" />
          <Btn icon="plus" onClick={() => done('blank')}>
            {t('Start from nothing')}
          </Btn>
        </>
      }
    >
      {Object.entries(GROUPS).map(([g, [l, icon]]) => (
        <section key={g} class="mb">
          <h4 class="rgroup">
            <Icon n={icon} s={16} />
            {t(l)}
          </h4>
          <Ready lib={all.filter((r) => r.group === g)} onPick={(n) => done(n)} />
        </section>
      ))}
    </Dialog>
  );
}

// ---- building one
const at = (o, path) => path.reduce((x, k) => x?.[k], o);
const put = (o, path, f) => {
  if (!path.length) return f(o);
  const [k, ...r] = path,
    c = Array.isArray(o) ? [...o] : { ...o };
  c[k] = put(c[k], r, f);
  return c;
};
const same = (a, b) => a.length === b.length && a.every((x, n) => x === b[n]);
function Builder({ p, id, back }) {
  const base = `/rules/${p?.id || 'all'}`,
    isNew = id === 'new',
    from = use(() => S.route.q.from),
    [list, e] = useGet(base),
    [lib] = useGet(isNew && from !== undefined && from !== 'blank' ? '/rules/library' : null),
    [v, set] = useState(null),
    [was, setWas] = useState(null),
    [sel, setSel] = useState(['trigger']),
    [tab, setTab] = useState('rule'),
    [busy, setBusy] = useState(false),
    phone = usePhone(),
    [open, setOpen] = useState(false);
  useEffect(() => {
    if (v) return;
    let x;
    if (isNew) {
      const r = from !== undefined && from !== 'blank' ? lib?.[Number(from)] : { name: '', doc: { trigger: { kind: null }, steps: [] } };
      if (!r) return;
      x = { name: r.name ? t(r.name) : '', enabled: true, doc: speak(r.doc) };
    } else {
      const r = list?.find((y) => y.id === Number(id));
      if (!r) return;
      x = { name: t(r.name), enabled: r.enabled, doc: r.doc, token: r.token, runs: r.runs };
      setWas(JSON.stringify([x.name, x.doc]));
    }
    set(x);
  }, [list, lib]);
  if (e) return <Oops e={e} />;
  if (list && !isNew && !list.some((r) => r.id === Number(id)))
    return (
      <Empty icon="zap" title={t('This rule is gone')}>
        <Btn onClick={back}>{t('All rules')}</Btn>
      </Empty>
    );
  if (!v) return <Bones n={6} h={50} />;
  const doc = v.doc,
    setDoc = (f) => set((o) => ({ ...o, doc: f(o.doc) })),
    choose = (path) => {
      setSel(path);
      setOpen(true);
    },
    dirty = isNew || JSON.stringify([v.name, v.doc]) !== was,
    left = missing(doc);
  const cur = sel[0] === 'trigger' ? doc.trigger : at(doc, sel);
  const save = async () => {
    if (!v.name.trim()) return toast(t('Give it a name first.'), { bad: true });
    setBusy(true);
    const r = await attempt(
      () => (isNew ? api.post(base, { name: v.name, doc, enabled: true }) : api.patch(`${base}/${id}`, { name: v.name, doc })),
      isNew ? t('The rule is on') : t('Saved'),
    );
    setBusy(false);
    if (r) {
      reboot();
      if (isNew) go(urlOf(p, r.id), true);
      else {
        setWas(JSON.stringify([v.name, v.doc]));
      }
    }
    return undefined;
  };
  const leave = async () => {
    if (
      !dirty ||
      (isNew && !doc.steps.length) ||
      (await confirm(t('Leave without saving?'), t('The changes in this rule are lost.'), t('Leave'), { bad: true }))
    )
      back();
  };
  const add = (path, n, kind) => {
    setDoc((d) => put(d, path, (l) => [...l.slice(0, n), FRESH[kind](), ...l.slice(n)]));
    choose([...path, n]);
  };
  const drop = (path) => {
    setDoc((d) => put(d, path.slice(0, -1), (l) => l.filter((_, k) => k !== path.at(-1))));
    setSel(['trigger']);
    setOpen(false);
  };
  const shift = (path, by) => {
    const n = path.at(-1),
      to = n + by;
    setDoc((d) =>
      put(d, path.slice(0, -1), (l) => {
        const c = [...l];
        [c[n], c[to]] = [c[to], c[n]];
        return c;
      }),
    );
    setSel([...path.slice(0, -1), to]);
  };
  const twice = (path) => {
    const n = path.at(-1);
    setDoc((d) => put(d, path.slice(0, -1), (l) => [...l.slice(0, n + 1), structuredClone(l[n]), ...l.slice(n + 1)]));
    setSel([...path.slice(0, -1), n + 1]);
  };
  const flow = { doc, sel, choose, add, drop, shift, twice },
    form =
      cur &&
      (sel[0] === 'trigger' ? (
        <TriggerForm
          t_={doc.trigger}
          p={p}
          token={v.token}
          saved={!isNew && !dirty}
          onChange={(x) => setDoc((d) => ({ ...d, trigger: x }))}
        />
      ) : (
        <StepForm s={cur} p={p} doc={doc} path={sel} onChange={(x) => setDoc((d) => put(d, sel, () => x))} />
      ));
  return (
    <section class="rb">
      <header class="rbhead">
        <Ib n="arrow-left" label={t('All rules')} onClick={leave} />
        <Inline
          tag="h2"
          value={v.name}
          edit={isNew && !v.name}
          placeholder={t('Name of the rule')}
          label={t('Name of the rule')}
          onSave={(name) => set({ ...v, name })}
        />
        {!isNew && (
          <Seg
            value={tab}
            options={[
              { id: 'rule', label: t('The rule') },
              { id: 'runs', label: t('What it did') },
            ]}
            onChange={setTab}
          />
        )}
        <span class="sp" />
        {!isNew && (
          <Switch
            on={v.enabled}
            label={v.enabled ? t('On@rule') : t('Off')}
            onChange={async (on) => {
              if (await attempt(() => api.patch(`${base}/${id}`, { enabled: on }))) set({ ...v, enabled: on });
            }}
          />
        )}
        <Btn
          icon="flask-conical"
          disabled={left > 0}
          onClick={() => show((done) => <Try base={base} id={isNew ? 0 : id} doc={doc} p={p} done={done} />)}
        >
          {t('Try it')}
        </Btn>
        <Btn kind="hot" busy={busy} disabled={left > 0 || !dirty} onClick={save}>
          {isNew ? t('Turn it on') : t('Save')}
        </Btn>
      </header>
      {tab === 'runs' ? (
        <Runs url={`${base}/${id}/runs`} />
      ) : (
        <div class="rbcols">
          <div class="rflow">
            <Card
              icon={TRIG[doc.trigger.kind]?.[0] || 'zap'}
              tone="when"
              label={t('When')}
              text={sayTrigger(doc.trigger)}
              on={sel[0] === 'trigger'}
              lack={!doc.trigger.kind && t('Choose what starts it')}
              onClick={() => choose(['trigger'])}
            />
            <Steps path={['steps']} flow={flow} root />
          </div>
          {phone ? (
            open && (
              <Dialog
                title={sel[0] === 'trigger' ? t('When') : cur && t(stepTitle(cur))}
                onClose={() => setOpen(false)}
                foot={
                  <Btn kind="hot" onClick={() => setOpen(false)}>
                    {t('Done@do')}
                  </Btn>
                }
              >
                {form}
              </Dialog>
            )
          ) : (
            <aside class="rside" key={sel.join('.')}>
              <h3>
                <Icon n={sel[0] === 'trigger' ? TRIG[doc.trigger.kind]?.[0] || 'zap' : cur && stepIcon(cur)} s={18} />
                {sel[0] === 'trigger' ? t('What starts the rule') : cur && t(stepTitle(cur))}
              </h3>
              {form}
            </aside>
          )}
        </div>
      )}
    </section>
  );
}
const stepTitle = (s) =>
  s.t === 'cond'
    ? CHECKS[s.kind || 'jql'][1]
    : s.t === 'if'
      ? T('If, otherwise')
      : s.t === 'each'
        ? T('For each related item')
        : DO[s.kind][1];
function Card({ icon, tone, label, text, on, lack, onClick, menu }) {
  return (
    <div class={cx('rcard', tone, on && 'on', lack && 'lack')}>
      <button type="button" onClick={onClick}>
        <span class="tile">
          <Icon n={icon} s={18} />
        </span>
        <span>
          <small>{label}</small>
          <b dir="auto">{text}</b>
          {lack && (
            <em>
              <Icon n="circle-alert" s={13} />
              {lack}
            </em>
          )}
        </span>
      </button>
      {menu && <Menu align="end" button={(b) => <Ib n="ellipsis" s={17} label={t('More actions')} {...b} />} items={menu} />}
    </div>
  );
}
function Steps({ path, flow, root }) {
  const l = at(flow.doc, path) || [];
  return (
    <div class="rsteps">
      {l.map((s, n) => {
        const me = [...path, n],
          first = n === 0,
          last = n === l.length - 1;
        return (
          <div key={n} class="rstep">
            <Plus small onAdd={(k) => flow.add(path, n, k)} />
            <Card
              icon={stepIcon(s)}
              tone={s.t === 'act' ? 'then' : 'check'}
              label={s.t === 'cond' ? t('Check') : s.t === 'if' ? t('Split') : s.t === 'each' ? t('Repeat') : t('Then')}
              text={sayStep(s)}
              on={same(flow.sel, me)}
              lack={lacks(s)}
              onClick={() => flow.choose(me)}
              menu={[
                { icon: 'copy', label: t('Copy the step'), onClick: () => flow.twice(me) },
                !first && { icon: 'arrow-up', label: t('Move up'), onClick: () => flow.shift(me, -1) },
                !last && { icon: 'arrow-down', label: t('Move down'), onClick: () => flow.shift(me, 1) },
                '-',
                { icon: 'trash-2', bad: true, label: t('Remove'), onClick: () => flow.drop(me) },
              ]}
            />
            {s.t === 'each' && (
              <div class="rnest">
                <Steps path={[...me, 'steps']} flow={flow} />
              </div>
            )}
            {s.t === 'if' && (
              <div class="rfork">
                <div>
                  <h5 class="yes">
                    <Icon n="check" s={14} w={2.6} />
                    {t('If it is true')}
                  </h5>
                  <Steps path={[...me, 'yes']} flow={flow} />
                </div>
                <div>
                  <h5>
                    <Icon n="x" s={14} w={2.6} />
                    {t('Otherwise')}
                  </h5>
                  <Steps path={[...me, 'no']} flow={flow} />
                </div>
              </div>
            )}
          </div>
        );
      })}
      <Plus big={root && !l.length} onAdd={(k) => flow.add(path, l.length, k)} deep={path.length > 7} />
    </div>
  );
}
function Plus({ onAdd, small, big, deep }) {
  const opts = useMemo(
    () => [
      ...Object.entries(DO).map(([id, [n, l]]) => ({ id, label: t(l), node: <Icon n={n} s={17} />, group: t('Do something') })),
      ...Object.entries(CHECKS).map(([id, [n, l]]) => ({
        id,
        label: t(l),
        node: <Icon n={n} s={17} />,
        group: t('Check something first'),
      })),
      ...(deep
        ? []
        : [
            { id: 'if', label: t('If, otherwise'), node: <Icon n="split" s={17} />, group: t('Split and repeat') },
            { id: 'each', label: t('For each related item'), node: <Icon n="repeat-2" s={17} />, group: t('Split and repeat') },
          ]),
    ],
    [deep],
  );
  return (
    <div class={cx('rplus', small && 'sm')}>
      <Drop
        width={330}
        button={(b) =>
          big ? (
            <Btn icon="plus" {...b}>
              {t('Add what it does')}
            </Btn>
          ) : (
            <button type="button" class="plusdot" aria-label={t('Add a step')} data-tip={t('Add a step')} {...b}>
              <Icon n="plus" s={15} w={2.4} />
            </button>
          )
        }
      >
        {(close) => <PickList options={opts} value={null} onChange={onAdd} close={close} search={false} />}
      </Drop>
    </div>
  );
}

// ---- the settings of a step
const vars = (doc, path) => {
  const k = doc?.trigger?.kind,
    each_ = path?.some((x, n) => x === 'steps' && n > 0),
    noItem = /^(sprint|release)\./.test(k || '') || (['schedule', 'webhook'].includes(k) && !doc.trigger.jql && k === 'schedule');
  return VARS.filter(
    ([, , g]) =>
      g === 'a' ||
      (g === 'u' && k !== 'schedule' && k !== 'webhook') ||
      (g === 'i' && (!noItem || each_)) ||
      (g === 'e' && each_ && !noItem) ||
      (Array.isArray(g) && g.includes(k)),
  ).map(([id, l]) => ({ id, label: t(l), hint: <code dir="ltr">{id}</code>, words: `${t(l)} ${id}` }));
};
/** A text box that can take values from the item, like its key or its title. */
function Text({ value, onChange, long, doc, path, ...rest }) {
  const box = useRef();
  const add = (k) => {
    const el = box.current.querySelector('input,textarea'),
      s = value || '',
      a = el.selectionStart ?? s.length,
      z = el.selectionEnd ?? a,
      x = `{{${k}}}`;
    onChange(s.slice(0, a) + x + s.slice(z));
    setTimeout(() => {
      el.focus();
      el.setSelectionRange?.(a + x.length, a + x.length);
    }, 30);
  };
  return (
    <div class={cx('vtext', long && 'long')} ref={box}>
      {long ? (
        <Area rows={3} value={value} onInput={onChange} dir="auto" {...rest} />
      ) : (
        <Input value={value} onInput={onChange} dir="auto" {...rest} />
      )}
      <Drop align="end" width={340} button={(b) => <Ib n="braces" s={17} label={t('Insert a value')} {...b} />}>
        {(close) => <PickList options={vars(doc, path)} value={null} onChange={add} close={close} search />}
      </Drop>
    </div>
  );
}
const names = (p, k) => uniq((p ? [p] : projects()).flatMap((x) => x[k].map((y) => y.name))).map((n) => ({ id: n, label: n }));
const own = (list, v) => (v && !list.some((o) => o.id === v) ? [...list, { id: v, label: v }] : list);
function TriggerForm({ t_: x, onChange, p, token, saved }) {
  const put_ = (y) => onChange({ ...x, ...y }),
    opts = Object.entries(TRIG).map(([id, [n, l, g]]) => ({ id, label: t(l), node: <Icon n={n} s={17} />, group: t(TGROUPS[g]) })),
    sts = names(p, 'statuses'),
    k = x.kind;
  return (
    <>
      <Row label={t('It starts when')}>
        <Pick
          value={k}
          options={opts}
          placeholder={t('Choose what starts it')}
          onChange={(kind) => onChange(kind === 'schedule' ? { kind, every: 'workday', at: '09:00' } : { kind })}
          width={360}
        />
      </Row>
      {k === 'item.moved' && (
        <>
          <Row label={t('From')}>
            <Pick multi value={x.from || []} options={sts} placeholder={t('Any status')} onChange={(from) => put_({ from })} />
          </Row>
          <Row label={t('To')}>
            <Pick
              multi
              value={x.to || []}
              options={sts}
              disabled={!!x.toCat}
              placeholder={x.toCat ? '' : t('Any status')}
              onChange={(to) => put_({ to })}
            />
          </Row>
          <Row label={t('Or to a group of statuses')}>
            <Pick
              value={x.toCat || null}
              options={[
                { id: null, label: t('Not used') },
                { id: 'todo', label: t('Anything in To do') },
                { id: 'prog', label: t('Anything in progress') },
                { id: 'done', label: t('Anything finished') },
              ]}
              onChange={(toCat) => put_({ toCat, ...(toCat ? { to: [] } : {}) })}
            />
          </Row>
        </>
      )}
      {k === 'item.updated' && (
        <Row label={t('Which fields')}>
          <Pick
            multi
            value={x.fields || []}
            placeholder={t('Any field')}
            options={[
              'summary',
              'description',
              'priority',
              'points',
              'estimate',
              'due',
              'start',
              'sprint',
              'release',
              'labels',
              'component',
              'parent',
              'team',
              'flagged',
              'type',
              'reporter',
              'security',
            ]
              .map((f) => ({ id: f, label: t(FIELD[f]) }))
              .concat([...S.fields, ...(p?.fields || [])].map((f) => ({ id: f.name, label: f.name })))}
            onChange={(fields) => put_({ fields })}
          />
        </Row>
      )}
      {k === 'approval.done' && (
        <Row label={t('Answer')}>
          <Seg
            value={x.state || ''}
            options={[
              { id: '', label: t('Any') },
              { id: 'approved', label: t('Approved') },
              { id: 'declined', label: t('Declined') },
            ]}
            onChange={(state) => put_({ state })}
          />
        </Row>
      )}
      {k === 'form.answered' && (
        <Row label={t('Which form')}>
          <Pick
            value={x.formId || null}
            options={[
              { id: null, label: t('Any form') },
              ...(p ? [p] : projects()).flatMap((q) => q.forms.map((f) => ({ id: f.id, label: p ? f.name : `${q.name}: ${f.name}` }))),
            ]}
            onChange={(formId) => put_({ formId })}
          />
        </Row>
      )}
      {(k === 'build.done' || k === 'deploy.done') && (
        <Row label={t('Result')}>
          <Seg
            value={x.state || ''}
            options={[
              { id: '', label: t('Any') },
              { id: 'success', label: t('Passed') },
              { id: 'failed', label: t('Failed') },
            ]}
            onChange={(state) => put_({ state })}
          />
        </Row>
      )}
      {k === 'deploy.done' && (
        <Row label={t('Where')} help={t('Like production or staging. Leave it empty for all.')}>
          <Input value={[].concat(x.env || [])[0]} onInput={(env) => put_({ env })} dir="ltr" placeholder="production" />
        </Row>
      )}
      {k === 'schedule' && (
        <>
          <Row label={t('How often')}>
            <Pick
              value={x.every}
              options={[
                { id: 'workday', label: t('Every workday') },
                { id: 'day', label: t('Every day') },
                { id: 'week', label: t('On days of the week') },
                { id: 'month', label: t('Once a month') },
                { id: 'minutes', label: t('Every few minutes') },
              ]}
              onChange={(every) => put_({ every })}
            />
          </Row>
          {x.every === 'week' && (
            <Row label={t('Which days')}>
              <Pick
                multi
                value={x.days || [0]}
                options={WD.map((l, id) => ({ id, label: t(l) }))}
                onChange={(days) => put_({ days: [...days].sort() })}
              />
            </Row>
          )}
          {x.every === 'month' && (
            <Row label={t('Day of the month')}>
              <Input type="number" min="1" max="31" value={x.dom ?? 1} onInput={(dom) => put_({ dom: Number(dom) })} />
            </Row>
          )}
          {x.every === 'minutes' ? (
            <Row label={t('Minutes')} help={t('5 or more')}>
              <Input type="number" min="5" value={x.n ?? 60} onInput={(n) => put_({ n: Number(n) })} />
            </Row>
          ) : (
            <Row label={t('At')}>
              <Input type="time" value={x.at || '09:00'} onInput={(at_) => put_({ at: at_ })} />
            </Row>
          )}
          <Row
            label={t('For items that match')}
            help={t('The rule runs once for each item found. Leave it empty to run once, without an item.')}
          >
            <JqlBox value={x.jql || ''} onChange={(jql) => put_({ jql })} onRun={(jql) => put_({ jql })} />
          </Row>
        </>
      )}
      {k === 'webhook' &&
        (token && saved ? (
          <>
            <Row
              label={t('Address to call')}
              help={t('Send a POST with JSON. Put "item": "CLN-12" in it to name the item. Everything you send can be used in the steps.')}
            >
              <div class="copyrow">
                <Input readOnly dir="ltr" value={`${location.origin}/api/hooks/in/${token}`} />
                <Copy text={`${location.origin}/api/hooks/in/${token}`} />
              </div>
            </Row>
          </>
        ) : (
          <Note>{t('Save the rule first. Then its address shows here.')}</Note>
        ))}
      {k === 'manual' && <Note>{t('It shows in the menu of every item, under its own name.')}</Note>}
      {/^(branch|commit|pr|build|deploy)\./.test(k || '') && (
        <Note icon="git-pull-request">
          {t('It works when GitHub is connected and the key of the item is in the branch, the commit or the title of the pull request.')}
        </Note>
      )}
    </>
  );
}
const EX = ['type = Bug', 'priority = Highest', 'assignee is EMPTY', 'statusCategory != Done', 'sprint in openSprints()'];
function CondForm({ c, onChange, doc, path, onDrop }) {
  const k = c.kind || 'jql';
  return (
    <div class="condbox">
      <Row label={t('Check')}>
        <div class="copyrow">
          <Pick
            value={k}
            options={[
              { id: 'jql', label: t('The item matches a search') },
              { id: 'compare', label: t('A value is what you expect') },
              { id: 'who', label: t('Certain people did it') },
            ]}
            onChange={(x) => onChange(FRESH[x]())}
          />
          {onDrop && <Ib n="x" s={16} label={t('Remove')} onClick={onDrop} />}
        </div>
      </Row>
      {k === 'jql' && (
        <Row label={t('It has to match')}>
          <JqlBox value={c.jql} onChange={(jql) => onChange({ ...c, jql })} onRun={(jql) => onChange({ ...c, jql })} />
          <div class="chips exs">
            {EX.map((q) => (
              <button
                type="button"
                class="chip mono"
                dir="ltr"
                key={q}
                onClick={() => onChange({ ...c, jql: c.jql?.trim() ? `${c.jql.trim()} AND ${q}` : q })}
              >
                {q}
              </button>
            ))}
          </div>
        </Row>
      )}
      {k === 'compare' && (
        <>
          <Row label={t('Value')}>
            <Text value={c.left} onChange={(left) => onChange({ ...c, left })} doc={doc} path={path} />
          </Row>
          <Row label={t('Compare')}>
            <Pick
              value={c.op}
              options={Object.entries(OPS).map(([id, l]) => ({ id, label: t(l) }))}
              onChange={(op) => onChange({ ...c, op })}
            />
          </Row>
          {c.op !== 'empty' && c.op !== 'filled' && (
            <Row label={t('With')}>
              <Text value={c.right} onChange={(right) => onChange({ ...c, right })} doc={doc} path={path} />
            </Row>
          )}
        </>
      )}
      {k === 'who' && (
        <>
          <Row label={t('People')}>
            <Pick
              multi
              search
              value={c.is || []}
              placeholder={t('Choose people')}
              options={[
                { id: 'assignee', label: t('Assignee'), node: <Icon n="user-round-check" s={18} /> },
                { id: 'reporter', label: t('Reporter'), node: <Icon n="user-round-pen" s={18} /> },
                ...userOpts(null, false),
              ]}
              onChange={(is) => onChange({ ...c, is })}
            />
          </Row>
          <Switch on={!!c.not} label={t('Anyone except them')} onChange={(not) => onChange({ ...c, not })} />
        </>
      )}
    </div>
  );
}
function StepForm({ s, onChange, p, doc, path }) {
  const f = (x) => onChange({ ...s, ...x }),
    tx = { doc, path };
  if (s.t === 'cond')
    return (
      <>
        <CondForm c={s} onChange={onChange} {...tx} />
        <p class="help">{t('When it does not match, the rule stops here.')}</p>
      </>
    );
  if (s.t === 'if')
    return (
      <>
        {s.cond.map((c, n) => (
          <CondForm
            key={n}
            c={c}
            {...tx}
            onChange={(x) => f({ cond: s.cond.map((y, k) => (k === n ? x : y)) })}
            onDrop={s.cond.length > 1 ? () => f({ cond: s.cond.filter((_, k) => k !== n) }) : undefined}
          />
        ))}
        <Btn small icon="plus" onClick={() => f({ cond: [...s.cond, FRESH.jql()] })}>
          {t('And also')}
        </Btn>
      </>
    );
  if (s.t === 'each')
    return (
      <>
        <Row label={t('Which items')}>
          <Pick value={s.of} options={Object.entries(OF).map(([id, l]) => ({ id, label: t(l) }))} onChange={(of) => f({ of })} />
        </Row>
        <Row
          label={s.of === 'search' ? t('The search') : t('Only the ones that match')}
          help={s.of === 'search' ? undefined : t('Leave it empty for all of them.')}
        >
          <JqlBox value={s.jql || ''} onChange={(jql) => f({ jql })} onRun={(jql) => f({ jql })} />
        </Row>
        <p class="help">{t('The steps inside work on each of these items, not on the one that started the rule.')}</p>
      </>
    );
  switch (s.kind) {
    case 'move':
      return (
        <>
          <Row label={t('To')}>
            <Pick
              value={s.to || null}
              options={own(names(p, 'statuses'), s.to)}
              placeholder={t('Choose a status')}
              onChange={(to) => f({ to })}
            />
          </Row>
          <Row label={t('How it ended')} help={t('Only when the status is a finished one.')}>
            <Pick
              value={s.resolution || null}
              options={[{ id: null, label: t('Done') }, ...RES.slice(1).map((r) => ({ id: r, label: t(r) }))]}
              onChange={(resolution) => f({ resolution })}
            />
          </Row>
          <Note>{t('It follows the workflow. If there is no step to that status, the rule says so in its history.')}</Note>
        </>
      );
    case 'edit':
      return <SetForm s={s} f={f} p={p} tx={tx} />;
    case 'assign':
      return (
        <>
          <Row label={t('To')}>
            <Pick value={s.how} options={Object.entries(HOW).map(([id, l]) => ({ id, label: t(l) }))} onChange={(how) => f({ how })} />
          </Row>
          {s.how === 'user' && (
            <Row label={t('Who')}>
              <Pick
                search
                value={Number(s.userId) || null}
                options={userOpts(p?.id, false)}
                placeholder={t('Choose who')}
                onChange={(userId) => f({ userId })}
              />
            </Row>
          )}
          {(s.how === 'balanced' || s.how === 'round') && (
            <Row label={t('From')}>
              <Pick
                value={s.teamId ? Number(s.teamId) : null}
                options={[{ id: null, label: t('Everyone in the project') }, ...S.teams.map((x) => ({ id: x.id, label: x.name }))]}
                onChange={(teamId) => f({ teamId })}
              />
            </Row>
          )}
        </>
      );
    case 'comment':
      return (
        <>
          <Row label={t('Comment')}>
            <Text long value={s.text} onChange={(text) => f({ text })} {...tx} />
          </Row>
          <Switch
            on={!!s.teamOnly}
            label={t('For the team only')}
            about={t('Guests do not see it.')}
            onChange={(teamOnly) => f({ teamOnly })}
          />
        </>
      );
    case 'create': {
      const q = s.projectId ? project(Number(s.projectId)) : p;
      return (
        <>
          <Row label={t('Project')}>
            <Pick
              value={s.projectId ? Number(s.projectId) : null}
              options={[{ id: null, label: t('The same project') }, ...projectOpts()]}
              onChange={(projectId) => f({ projectId })}
            />
          </Row>
          <div class="two">
            <Row label={t('Type')}>
              <Pick value={s.type} options={own(names(q, 'types'), s.type)} onChange={(type) => f({ type })} />
            </Row>
            <Row label={t('Priority')}>
              <Pick value={s.priority || 3} options={priOpts()} onChange={(priority) => f({ priority })} />
            </Row>
          </div>
          <Row label={t('Title')} need>
            <Text value={s.summary} onChange={(summary) => f({ summary })} {...tx} />
          </Row>
          <Row label={t('Description')}>
            <Text long value={s.description} onChange={(description) => f({ description })} {...tx} />
          </Row>
          <div class="two">
            <Row label={t('Assignee')}>
              <Pick
                search
                value={s.assignee === 'same' ? 'same' : Number(s.assignee) || null}
                options={[{ id: null, label: t('Nobody') }, { id: 'same', label: t('The same person') }, ...userOpts(q?.id, false)]}
                onChange={(assignee) => f({ assignee })}
              />
            </Row>
            <Row label={t('Put it under')}>
              <Pick
                value={s.under || ''}
                options={[
                  { id: '', label: t('Nothing') },
                  { id: 'this', label: t('This item') },
                  { id: 'same', label: t('The same parent') },
                ]}
                onChange={(under) => f({ under })}
              />
            </Row>
          </div>
          <Row label={t('Link it to this item')}>
            <Pick
              value={s.link || null}
              options={[{ id: null, label: t('No link') }, ...LINKS.map((l) => ({ id: l, label: t(l) }))]}
              onChange={(link) => f({ link })}
            />
          </Row>
          <Row label={t('Labels')}>
            <Pick
              multi
              value={s.labels || []}
              options={labelOpts(s.labels || [])}
              create={(x) => f({ labels: [...(s.labels || []), x] })}
              onChange={(labels) => f({ labels })}
            />
          </Row>
        </>
      );
    }
    case 'subtasks':
      return (
        <>
          <Row label={t('Subtasks')} help={t('One on each line. The ones that are already there are not added again.')}>
            <Area
              rows={5}
              value={(s.list || []).join('\n')}
              dir="auto"
              onInput={(x) => f({ list: x.split('\n') })}
              onBlur={() => f({ list: (s.list || []).map((x) => x.trim()).filter(Boolean) })}
            />
          </Row>
          <Switch on={!!s.same} label={t('Give them to the same person')} onChange={(same_) => f({ same: same_ })} />
        </>
      );
    case 'link':
      return (
        <>
          <Row label={t('How')}>
            <Pick value={s.link} options={LINKS.map((l) => ({ id: l, label: t(l) }))} onChange={(link) => f({ link })} />
          </Row>
          <Row label={t('Key of the other item')}>
            <Text value={s.to} onChange={(to) => f({ to })} {...tx} placeholder="CLN-12" />
          </Row>
        </>
      );
    case 'notify':
      return (
        <>
          <Row label={t('Who')}>
            <Pick
              multi
              search
              value={s.to || []}
              placeholder={t('Choose who')}
              options={[
                ...Object.entries(WHO).map(([id, l]) => ({ id, label: t(l) })),
                ...S.teams.map((x) => ({ id: `team:${x.id}`, label: t('Team {name}', { name: x.name }) })),
                ...userOpts(p?.id, false),
              ]}
              onChange={(to) => f({ to })}
            />
          </Row>
          <Row label={t('Text')}>
            <Text long value={s.text} onChange={(text) => f({ text })} {...tx} />
          </Row>
        </>
      );
    case 'request':
      return (
        <>
          <Row label={t('Address')} need>
            <Text value={s.url} onChange={(url) => f({ url })} {...tx} dir="ltr" placeholder="https://" />
          </Row>
          <Row label={t('Method')}>
            <Seg
              value={s.method || 'POST'}
              options={['POST', 'GET', 'PUT', 'DELETE'].map((m) => ({ id: m, label: m }))}
              onChange={(method) => f({ method })}
            />
          </Row>
          {s.method !== 'GET' && (
            <Row label={t('What to send (JSON)')}>
              <Text
                long
                value={s.body}
                onChange={(body) => f({ body })}
                {...tx}
                dir="ltr"
                class="mono"
                placeholder={'{"key": "{{item.key}}"}'}
              />
            </Row>
          )}
          <Note>{t('For safety, only public addresses are called, never something inside our own server.')}</Note>
        </>
      );
    case 'log':
      return (
        <Row label={t('Text')}>
          <Text long value={s.text} onChange={(text) => f({ text })} {...tx} />
        </Row>
      );
    default:
      return <p class="mut">{t('The item leaves every list, and it can be brought back at any time.')}</p>;
  }
}
function SetForm({ s, f, p, tx }) {
  const set = s.set || {},
    one = (k, v) => f({ set: { ...set, [k]: v } }),
    defs = [...S.fields, ...(p?.fields || [])],
    left = [...Object.keys(SETS), ...defs.map((d) => `field:${d.id}`)].filter((k) => !(k in set));
  const start = { priority: 2, flagged: true, addLabels: [], removeLabels: [], sprint: 'current', team: null };
  const box = (k, v) => {
    switch (k) {
      case 'priority':
        return <Pick value={Number(v)} options={priOpts()} onChange={(x) => one(k, x)} />;
      case 'due':
      case 'start':
        return (
          <>
            <Text value={String(v ?? '')} onChange={(x) => one(k, x)} {...tx} placeholder="3" />
            <p class="help">{t('Days from today, like 3, or a date like 2027-01-31.')}</p>
          </>
        );
      case 'addLabels':
      case 'removeLabels':
        return (
          <Pick
            multi
            value={v || []}
            options={labelOpts(v || [])}
            create={(x) => one(k, [...(v || []), x.replace(/\s+/g, '-')])}
            onChange={(x) => one(k, x)}
          />
        );
      case 'sprint':
        return (
          <Pick
            value={v}
            options={own(
              [
                { id: 'current', label: t('The running sprint') },
                { id: 'next', label: t('The next sprint') },
                { id: 'none', label: t('Back to the backlog') },
                ...(p?.sprints || []).filter((x) => x.state !== 'closed').map((x) => ({ id: x.name, label: x.name })),
              ],
              v,
            )}
            onChange={(x) => one(k, x)}
          />
        );
      case 'release':
        return (
          <Pick value={v || null} options={own([{ id: null, label: t('None') }, ...names(p, 'releases')], v)} onChange={(x) => one(k, x)} />
        );
      case 'component':
        return (
          <Pick
            value={v || null}
            options={own([{ id: null, label: t('None') }, ...names(p, 'components')], v)}
            onChange={(x) => one(k, x)}
          />
        );
      case 'security':
        return (
          <Pick
            value={v || null}
            options={own([{ id: null, label: t('Everyone in the project') }, ...names(p, 'levels')], v)}
            onChange={(x) => one(k, x)}
          />
        );
      case 'team':
        return (
          <Pick
            value={v ? Number(v) : null}
            options={[{ id: null, label: t('None') }, ...S.teams.map((x) => ({ id: x.id, label: x.name }))]}
            onChange={(x) => one(k, x)}
          />
        );
      case 'flagged':
        return (
          <Seg
            value={!!v}
            options={[
              { id: true, label: t('Flag it') },
              { id: false, label: t('Remove the flag') },
            ]}
            onChange={(x) => one(k, x)}
          />
        );
      case 'description':
        return <Text long value={v} onChange={(x) => one(k, x)} {...tx} />;
      default: {
        const d = k.startsWith('field:') && field(k.slice(6));
        return d && ['select', 'multi', 'user', 'yes', 'date'].includes(d.kind) ? (
          <FieldInput f={d} value={v || null} projectId={p?.id} onChange={(x) => one(k, x)} />
        ) : (
          <Text value={String(v ?? '')} onChange={(x) => one(k, x)} {...tx} />
        );
      }
    }
  };
  return (
    <>
      {Object.entries(set).map(([k, v]) => (
        <div class="setrow" key={k}>
          <Row label={setName(k)}>{box(k, v)}</Row>
          <Ib
            n="x"
            s={16}
            label={t('Remove')}
            onClick={() => {
              const n = { ...set };
              delete n[k];
              f({ set: n });
            }}
          />
        </div>
      ))}
      <Drop
        width={280}
        button={(b) => (
          <Btn icon="plus" small {...b}>
            {t('Add a field')}
          </Btn>
        )}
      >
        {(close) => (
          <PickList
            options={left.map((k) => ({ id: k, label: setName(k) }))}
            value={null}
            close={close}
            onChange={(k) => one(k, start[k] ?? '')}
          />
        )}
      </Drop>
    </>
  );
}

// ---- trying it, and what it did
function Try({ base, id, doc, p, done }) {
  const none = /^(sprint|release)\./.test(doc.trigger.kind) || (doc.trigger.kind === 'schedule' && !doc.trigger.jql),
    [i, setI] = useState(null),
    [r, setR] = useState(null),
    [busy, setBusy] = useState(false);
  const run = async (x) => {
    setBusy(true);
    setR(null);
    const got = await attempt(() => api.post(`${base}/try`, { doc, key: x?.key }));
    setBusy(false);
    if (got) setR(got);
  };
  return (
    <Dialog
      title={t('Try it')}
      width={560}
      onClose={() => done()}
      foot={
        <Btn kind="hot" onClick={() => done()}>
          {t('Done@do')}
        </Btn>
      }
    >
      <p class="say">{t('This shows what the rule would do. Nothing is changed and nobody is told.')}</p>
      <div class="copyrow">
        {none ? (
          <span class="mut grow">{t('This rule runs without an item.')}</span>
        ) : (
          <FindItem
            only={p ? (x) => x.projectId === p.id : undefined}
            onPick={(x) => {
              setI(x);
              run(x);
            }}
            button={(b) => (
              <button type="button" class={cx('sel grow', !i && 'empty')} {...b}>
                <Icon n="search" s={15} />
                <span class="cut" dir="auto">
                  {i ? `${i.key} ${i.summary}` : t('Choose an item to try it on')}
                </span>
              </button>
            )}
          />
        )}
        <Btn icon="play" busy={busy} disabled={!none && !i} onClick={() => run(i)}>
          {t('Run')}
        </Btn>
      </div>
      {r && (
        <div class="tryout">
          <RunState s={r.state} />
          <Log log={r.log} />
        </div>
      )}
    </Dialog>
  );
}
function Runs({ url }) {
  const [l, e, again] = useGet(url),
    [open, setOpen] = useState(null);
  if (e) return <Oops e={e} again={again} />;
  if (!l) return <Bones n={6} h={34} />;
  if (!l.length)
    return (
      <Empty icon="history" title={t('It has not run yet')} text={t('Every run shows here, with what it changed and what went wrong.')} />
    );
  return (
    <div class="runs">
      <header class="flex">
        <span class="mut">{t('The last {n} runs', { n: num(l.length) })}</span>
        <span class="sp" />
        <Btn small icon="rotate-cw" onClick={again}>
          {t('Refresh')}
        </Btn>
      </header>
      {l.map((r) => (
        <div key={r.id} class="runrow">
          <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
            <Icon n={open === r.id ? 'chevron-down' : 'chevron-right'} s={15} />
            <RunState s={r.state} />
            {r.key && <b class="key">{r.key}</b>}
            <span class="cut mut grow" dir="auto">
              {r.log[0] ? sayLog(r.log.find((x) => x.ok === false) || r.log.at(-1)) : ''}
            </span>
            <small class="mut nowrap" data-tip={fmtFull(r.at)}>
              {ago(r.at)}
            </small>
          </button>
          {open === r.id && <Log log={r.log} />}
        </div>
      ))}
    </div>
  );
}
