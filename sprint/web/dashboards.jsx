// Dashboards: pages of live gadgets that people arrange themselves. Every viewer sees only the items they may see.
import { createContext } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import {
  S,
  T,
  api,
  attempt,
  bump,
  cx,
  dots,
  fmtDay,
  fmtMin,
  go,
  num,
  plural,
  projects,
  reboot,
  setQ,
  t,
  toast,
  today,
  use,
  useChanges,
  useGet,
  user,
} from './lib.js';
import {
  Area,
  Avatar,
  Bar,
  Bones,
  Btn,
  Dialog,
  Empty,
  Ib,
  Icon,
  Input,
  Menu,
  Oops,
  Person,
  Pick,
  Pill,
  Row,
  Seg,
  Switch,
  confirm,
  copy,
  prompt,
  show,
} from './ui.jsx';
import { Square, TypeIcon, fmtSizeOf, lateItem, unitName } from './bits.jsx';
import { Bars, Columns, Figure } from './charts.jsx';
import { Breakdown, BurnChart, CreatedChart, Heat, barName, byOpts } from './reports.jsx';
import { GOAL, GoalState } from './goals.jsx';
import { MiniTable } from './table.jsx';
import { Query } from './settings.jsx';
import { Recent } from './summary.jsx';
import { useSearch } from './search.jsx';
import { drag } from './dnd.js';
import { starred, toggleStar } from './shell.jsx';
import { addDays } from '../shared/dates.js';
import { errText } from './errors.js';
import { leftOf } from './zig.jsx';

// ---- what a gadget reads
const enc = encodeURIComponent,
  ORDER = /\s*\bORDER BY\b[\s\S]*$/i,
  Tick = createContext(0);
/** The search of a gadget: its own words or a saved filter, inside one project if it has one. */
export function jqlOf(g) {
  const own = (g.filterId && S.filters.find((f) => f.id === g.filterId)?.jql) || g.jql || '',
    p = g.projectId && S.projects.get(g.projectId);
  if (!p) return own;
  const order = ORDER.exec(own)?.[0].trim() || '',
    body = own.replace(ORDER, '').trim();
  return [[`project = ${p.key}`, body && `(${body})`].filter(Boolean).join(' AND '), order].filter(Boolean).join(' ');
}
const plain = (g) => jqlOf(g).replace(ORDER, '').trim();
function useLive(url) {
  const tick = useContext(Tick),
    r = useGet(url),
    seen = useRef(tick);
  useEffect(() => {
    if (seen.current !== tick) {
      seen.current = tick;
      r[2]();
    }
  }, [tick]);
  return r;
}
const Box = ({ title, about, end, children }) => (
  <>
    <header class="gadh">
      <div>
        <h3 dir="auto">{title}</h3>
        {about && <p>{about}</p>}
      </div>
      <span class="sp" />
      {end}
    </header>
    {children}
  </>
);
const Sad = ({ e, again }) =>
  e?.code === 'bad_query' ? (
    <Empty small icon="search-x" title={t('The search has a mistake')} text={errText(e, t)} />
  ) : (
    <Oops e={e} again={again} />
  );
const Wait = ({ d, e, again, n = 5, children, title, end, about }) =>
  e ? (
    <Box title={title} end={end}>
      <Sad e={e} again={again} />
    </Box>
  ) : !d ? (
    <Box title={title} about={about} end={end}>
      <Bones n={n} h={24} />
    </Box>
  ) : (
    children()
  );
const from = (g) => addDays(today(), 1 - (g.days || 28));

function SprintG({ g, title, end }) {
  const p = use(() => S.projects.get(g.projectId)),
    s = p?.sprints.find((x) => x.state === 'active'),
    [d, e, again] = useLive(s && `/reports/sprint/${s.id}`);
  if (!p || !s)
    return (
      <Box title={title} end={end}>
        <Empty small icon="repeat" title={p ? t('No sprint is running') : t('This project is not open to you')} />
      </Box>
    );
  const left = leftOf(s),
    f = (x) => fmtSizeOf(x, d.unit);
  return (
    <Wait d={d} e={e} again={again} title={title} end={end}>
      {() => (
        <BurnChart
          d={d}
          h={g.w > 6 ? 260 : 210}
          title={
            <>
              {title}
              <small class="gsub">
                {dots(
                  p.name,
                  s.name,
                  left?.text,
                  t('{a} of {b} finished', { a: f(d.completed), b: f(d.days.findLast((x) => x.scope != null)?.scope ?? d.committed) }),
                )}
              </small>
            </>
          }
          end={end}
        />
      )}
    </Wait>
  );
}
function VelocityG({ g, title, end }) {
  const p = use(() => S.projects.get(g.projectId)),
    [d, e, again] = useLive(p && `/projects/${p.id}/reports/velocity?n=8`),
    series = [
      { name: t('Taken on'), color: 'var(--b-todo)' },
      { name: t('Finished'), color: 'var(--c1)' },
    ];
  if (!p)
    return (
      <Box title={title} end={end}>
        <Empty small icon="lock" title={t('This project is not open to you')} />
      </Box>
    );
  return (
    <Wait d={d} e={e} again={again} title={title} end={end}>
      {() =>
        !d.sprints.length ? (
          <Box title={title} end={end}>
            <Empty small icon="gauge" title={t('No finished sprints yet')} />
          </Box>
        ) : (
          <Figure
            title={title}
            about={dots(p.name, t('{n} a sprint on average', { n: `${num(d.average)} ${unitName(d.unit, d.average)}` }))}
            end={end}
            series={series}
            table={{
              head: [t('Sprint'), ...series.map((x) => x.name)],
              rows: d.sprints.map((x) => [x.name, num(x.committed), num(x.completed)]),
            }}
          >
            <Columns
              h={210}
              series={series}
              rows={d.sprints.map((x) => ({
                key: x.id,
                label: x.name.replace(/^\D+(?=\d+$)/, ''),
                sub: x.name,
                vs: [x.committed, x.completed],
              }))}
              label={t('Velocity')}
            />
          </Figure>
        )
      }
    </Wait>
  );
}
function CountG({ g, title, end }) {
  const jql = jqlOf(g),
    [d, e, again] = useLive(`/search?limit=1&jql=${enc(jql)}`),
    n = d?.total,
    tone = g.alert == null || n == null ? null : n > g.alert ? 'bad' : 'ok';
  return (
    <Wait d={d} e={e} again={again} n={2} title={title} end={end}>
      {() => (
        <Box title={title} end={end}>
          <a class={cx('bign', tone)} href={`#/search?jql=${enc(jql)}`} aria-label={`${title}: ${num(n)}`}>
            <b>{num(n)}</b>
            {tone && (
              <span>
                <Icon n={tone === 'ok' ? 'circle-check' : 'triangle-alert'} s={16} />
                {tone === 'ok' ? t('Fine up to {n}', { n: num(g.alert) }) : t('Should be {n} at most', { n: num(g.alert) })}
              </span>
            )}
          </a>
        </Box>
      )}
    </Wait>
  );
}
function CreatedG({ g, title, end }) {
  const [d, e, again] = useLive(`/reports/created?from=${from(g)}&jql=${enc(plain(g))}`);
  return (
    <Wait d={d} e={e} again={again} title={title} end={end}>
      {() => <CreatedChart d={d} title={title} about={about(g)} h={g.w > 6 ? 240 : 210} end={end} />}
    </Wait>
  );
}
function BreakdownG({ g, title, end }) {
  const jql = plain(g),
    by = g.by || 'n',
    [d, e, again] = useLive(`/reports/breakdown?field=${enc(g.field || 'status')}&sum=${by === 'points' ? 'points' : 'n'}&jql=${enc(jql)}`),
    name = byOpts(null).find((o) => o.id === (g.field || 'status'))?.label;
  return (
    <Wait d={d} e={e} again={again} title={title} end={end}>
      {() => (
        <Figure
          title={title}
          about={about(g)}
          end={end}
          table={{ head: [name, t('Items'), t('Points')], rows: d.rows.map((r) => [barName(d.field, r), num(r.n), num(r.points)]) }}
        >
          {d.rows.length ? (
            <Breakdown
              rows={by === 'points' ? d.rows.filter((r) => r.points) : d.rows}
              field={d.field}
              by={by}
              scope={jql && `(${jql})`}
              max={g.w > 6 ? 14 : 9}
            />
          ) : (
            <Empty small icon="chart-bar" title={t('Nothing to count here')} />
          )}
        </Figure>
      )}
    </Wait>
  );
}
function TableG({ g, title, end }) {
  const jql = plain(g),
    r = g.rows || 'assignee',
    c = g.cols || 'status',
    [d, e, again] = useLive(`/reports/table?rows=${enc(r)}&cols=${enc(c)}&jql=${enc(jql)}`);
  return (
    <Wait d={d} e={e} again={again} title={title} end={end}>
      {() => (
        <Box title={title} about={about(g)} end={end}>
          {d.rows.length ? (
            <div class="scrollx">
              <Heat d={d} r={r} c={c} scope={jql && `(${jql})`} />
            </div>
          ) : (
            <Empty small icon="table-2" title={t('Nothing to count here')} />
          )}
        </Box>
      )}
    </Wait>
  );
}
function ListG({ g, title, end }) {
  const jql = jqlOf(g),
    n = g.n || 8,
    { d, items, load } = useSearch(jql, n);
  return (
    <Wait d={d} e={d?.e} again={load} title={title} end={end}>
      {() => (
        <Box title={title} about={about(g)} end={end}>
          {items.length ? (
            <div class="scrollx">
              <MiniTable
                items={items}
                cols={g.w > 6 ? ['key', 'summary', 'status', 'due', 'assignee'] : ['key', 'summary', 'status', 'assignee']}
              />
            </div>
          ) : (
            <Empty small icon="circle-check" title={t('Nothing here now')} />
          )}
          {d.total > items.length && (
            <a class="gmore" href={`#/search?jql=${enc(jql)}`}>
              {t('All {n} items', { n: num(d.total) })}
            </a>
          )}
        </Box>
      )}
    </Wait>
  );
}
function EpicsG({ g, title, end }) {
  const p = use(() => S.projects.get(g.projectId)),
    { d, items, load } = useSearch(
      [p && `project = ${p.key}`, 'type = Epic', 'statusCategory != Done'].filter(Boolean).join(' AND ') + ' ORDER BY due',
      g.n || 8,
    );
  return (
    <Wait d={d} e={d?.e} again={load} title={title} end={end}>
      {() => (
        <Box title={title} about={about(g)} end={end}>
          {items.length ? (
            <div class="gitems glist">
              {items.map((i) => (
                <div key={i.id}>
                  <TypeIcon id={i.typeId} s={16} />
                  <a class="cut" dir="auto" href={`#/i/${i.key}`} data-tip={i.key}>
                    {i.summary}
                  </a>
                  <Bar done={i.kids?.done || 0} prog={i.kids?.prog || 0} n={i.kids?.n || 0} h={8} />
                  <b class="gpct">{i.kids?.n ? Math.round((i.kids.done / i.kids.n) * 100) : 0}%</b>
                  <span class={cx('gdate', lateItem(i) ? 'bad-ink' : 'mut')}>{i.due ? fmtDay(i.due) : ''}</span>
                </div>
              ))}
            </div>
          ) : (
            <Empty small icon="layers" title={t('No open epics')} />
          )}
        </Box>
      )}
    </Wait>
  );
}
function ReleasesG({ g, title, end }) {
  const l = use(() =>
    (g.projectId ? [S.projects.get(g.projectId)].filter(Boolean) : projects())
      .flatMap((p) => p.releases.filter((r) => r.status === 'open').map((r) => ({ p, r })))
      .sort((a, b) => (a.r.date || '9').localeCompare(b.r.date || '9'))
      .slice(0, g.n || 5),
  );
  return (
    <Box title={title} about={about(g)} end={end}>
      {l.length ? (
        <div class="gitems glist">
          {l.map(({ p, r }) => (
            <OneRelease key={r.id} p={p} r={r} />
          ))}
        </div>
      ) : (
        <Empty small icon="package" title={t('No open releases')} />
      )}
    </Box>
  );
}
function OneRelease({ p, r }) {
  const [d] = useLive(`/reports/progress?release=${r.id}`),
    f = d?.forecast?.likely,
    late = d && r.date && d.left > 0 && (r.date < today() || (f && f > r.date));
  return (
    <div>
      <Square p={p} s={20} />
      <a class="cut" href={`#/p/${p.key}/releases/${r.id}`} dir="auto">
        <b>{r.name}</b> <span class="mut">{p.name}</span>
      </a>
      <Bar done={d?.done || 0} n={d?.total || 1} h={8} />
      {d && d.total > 0 ? (
        <Pill tone={late ? 'warn' : 'done'} icon={late ? 'triangle-alert' : 'circle-check'}>
          {late ? (f ? t('Likely {day}', { day: fmtDay(f) }) : t('Late')) : t('On time')}
        </Pill>
      ) : (
        <Pill>{t('Empty')}</Pill>
      )}
      <span class="gdate mut">{r.date ? fmtDay(r.date) : t('No date')}</span>
    </div>
  );
}
function GoalsG({ g, title, end }) {
  const [d, e, again] = useLive('/goals'),
    l = (d || []).filter((x) => !x.archived && x.status !== 'done').slice(0, g.n || 6);
  return (
    <Wait d={d} e={e} again={again} title={title} end={end}>
      {() => (
        <Box title={title} end={end}>
          {l.length ? (
            <div class="gitems glist">
              {l.map((x) => (
                <div key={x.id}>
                  <Icon n={GOAL[x.status][1]} s={17} c="mut" />
                  <a class="cut" href={`#/goals/${x.id}`} dir="auto">
                    {x.name}
                  </a>
                  <span class="gmeter" style={{ height: 8 }}>
                    <i
                      style={{
                        width: `${x.progress}%`,
                        background: { on: 'var(--s-good)', risk: 'var(--s-warn)', off: 'var(--s-crit)' }[x.status],
                      }}
                    />
                  </span>
                  <b class="gpct">{num(x.progress)}%</b>
                  <GoalState s={x.status} />
                </div>
              ))}
            </div>
          ) : (
            <Empty small icon="goal" title={t('No goals yet')} />
          )}
        </Box>
      )}
    </Wait>
  );
}
function ProjectsG({ title, end }) {
  const [d, e, again] = useLive('/projects/numbers'),
    l = use(() => projects());
  return (
    <Wait d={d} e={e} again={again} title={title} end={end}>
      {() => (
        <Box title={title} end={end}>
          <div class="scrollx">
            <table class="tbl mini gproj">
              <thead>
                <tr>
                  <th>{t('Project')}</th>
                  <th>{t('Sprint')}</th>
                  <th class="n">{t('Open')}</th>
                  <th class="n">{t('Done in 14 days')}</th>
                </tr>
              </thead>
              <tbody>
                {l.map((p) => {
                  const s = p.sprints.find((x) => x.state === 'active'),
                    left = leftOf(s),
                    x = d[p.id] || {};
                  return (
                    <tr key={p.id} class="act" onClick={() => go(`/p/${p.key}`)}>
                      <td>
                        <span class="person">
                          <Square p={p} s={20} />
                          <a href={`#/p/${p.key}`} class="cut" dir="auto">
                            {p.name}
                          </a>
                        </span>
                      </td>
                      <td class="mut nowrap">{s ? dots(s.name, left?.text) : '–'}</td>
                      <td class="n">{num(x.open || 0)}</td>
                      <td class="n">{num(x.done || 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Box>
      )}
    </Wait>
  );
}
function HoursG({ g, title, end }) {
  const [d, e, again] = useLive(`/reports/time?from=${from(g)}${g.projectId ? `&projectId=${g.projectId}` : ''}`);
  return (
    <Wait d={d} e={e} again={again} title={title} end={end}>
      {() => {
        const m = new Map();
        for (const r of d.rows) m.set(r.userId, (m.get(r.userId) || 0) + r.minutes);
        const l = [...m].sort((a, b) => b[1] - a[1]).slice(0, 12),
          all = l.reduce((a, x) => a + x[1], 0);
        return (
          <Figure
            title={title}
            about={l.length ? dots(g.projectId ? S.projects.get(g.projectId)?.name : t('All projects'), daysOf(g), fmtMin(all)) : about(g)}
            end={end}
            table={{ head: [t('Person'), t('Hours')], rows: l.map(([u, x]) => [user(u)?.name, num(x / 60, 1)]) }}
          >
            {l.length ? (
              <Bars
                rows={l.map(([u, x]) => ({
                  key: u,
                  label: <Person id={u} />,
                  parts: [{ v: x, color: 'var(--c1)', name: t('Hours') }],
                  value: fmtMin(x),
                }))}
                fmt={fmtMin}
              />
            ) : (
              <Empty small icon="timer" title={t('No hours were logged')} />
            )}
          </Figure>
        );
      }}
    </Wait>
  );
}
const ActivityG = ({ g, title, end }) => (
  <Box title={title} about={about(g)} end={end}>
    <Recent p={g.projectId ? S.projects.get(g.projectId) : undefined} n={g.n || 7} />
  </Box>
);
const TextG = ({ g, title, end }) => (
  <Box title={title} end={end}>
    <p class={cx('gtext', (g.text || '').length < 90 && 'big')} dir="auto">
      {g.text}
    </p>
  </Box>
);
/** One line under the title: which project and how far back. */
const daysOf = (g) => KINDS[g.kind].need.includes('days') && plural(g.days || 28, 'day', 'days');
const about = (g) => dots(g.projectId && S.projects.get(g.projectId)?.name, daysOf(g)) || undefined;

// ---- the gallery
const OPEN = 'statusCategory != Done';
const KINDS = {
  sprint: { icon: 'chart-line', w: 6, need: ['project'], Body: SprintG },
  velocity: { icon: 'gauge', w: 6, need: ['project'], Body: VelocityG },
  count: { icon: 'hash', w: 3, need: ['project?', 'search', 'alert'], Body: CountG },
  created: { icon: 'chart-column', w: 6, need: ['project?', 'search', 'days'], Body: CreatedG },
  breakdown: { icon: 'chart-bar', w: 6, need: ['project?', 'search', 'field', 'by'], Body: BreakdownG },
  table: { icon: 'table-2', w: 8, need: ['project?', 'search', 'two'], Body: TableG },
  list: { icon: 'list', w: 6, need: ['project?', 'search', 'n'], Body: ListG },
  epics: { icon: 'layers', w: 6, need: ['project?', 'n'], Body: EpicsG },
  releases: { icon: 'package', w: 6, need: ['project?', 'n'], Body: ReleasesG },
  goals: { icon: 'goal', w: 6, need: ['n'], Body: GoalsG },
  projects: { icon: 'folder', w: 6, need: [], Body: ProjectsG },
  hours: { icon: 'timer', w: 6, need: ['project?', 'days'], Body: HoursG },
  activity: { icon: 'activity', w: 4, need: ['project?', 'n'], Body: ActivityG },
  text: { icon: 'sticky-note', w: 4, need: ['text'], Body: TextG },
};
const GALLERY = [
  [
    T('The team'),
    [
      ['sprint', T('Sprint burndown'), T('What is left each day, against an even pace')],
      ['velocity', T('Velocity'), T('What each sprint took on and finished')],
      [
        'breakdown',
        T('Work for each person'),
        T('Who carries how much in this sprint'),
        { field: 'assignee', jql: 'sprint in openSprints() AND statusCategory != Done', by: 'points' },
        'users',
      ],
      ['epics', T('Epics'), T('How far each open epic is')],
      ['hours', T('Hours'), T('Time logged by each person')],
      ['activity', T('What happened lately'), T('The last changes and comments')],
    ],
  ],
  [
    T('Any search'),
    [
      ['count', T('One big number'), T('How many items match, with a limit that turns it red'), { jql: `type = Bug AND ${OPEN}` }],
      ['list', T('A list of items'), T('The first items of any search'), { jql: `due <= endOfWeek() AND ${OPEN} ORDER BY due` }],
      ['breakdown', T('Count by anything'), T('Bars by status, person, label or any field'), { jql: OPEN, field: 'status' }],
      ['table', T('Two-way table'), T('One field against another, darker where there is more'), { jql: OPEN }],
      ['created', T('Created and finished'), T('Is the list growing or shrinking?'), { days: 91 }],
    ],
  ],
  [
    T('The company'),
    [
      ['projects', T('All projects'), T('Sprints, open work and what was finished')],
      ['releases', T('Releases'), T('What goes out next, and will it make its date')],
      ['goals', T('Goals'), T('Where each goal stands')],
      ['text', T('A note'), T('A message everyone should see')],
    ],
  ],
];
const NAMES = Object.fromEntries(
  GALLERY.flatMap(([, l]) => l)
    .reverse()
    .map(([k, name]) => [k, name]),
);
const titleOf = (g) =>
  g.title
    ? t(g.title)
    : ['count', 'list'].includes(g.kind) && readyName(g)
      ? readyName(g)
      : g.kind === 'breakdown'
        ? t('Items by {field}', { field: (byOpts(null).find((o) => o.id === (g.field || 'status'))?.label || '').toLowerCase() })
        : t(NAMES[g.kind] || '');
const READY = [
  [T('Every item'), ''],
  [T('Open items'), OPEN],
  [T('Open bugs'), `type = Bug AND ${OPEN}`],
  [T('Late'), `due < startOfDay() AND ${OPEN}`],
  [T('Blocked'), `blocked = yes AND ${OPEN}`],
  [T('Due this week'), `due <= endOfWeek() AND ${OPEN} ORDER BY due`],
  [T('In this sprint'), 'sprint in openSprints()'],
  [T('Nobody has it'), `assignee is EMPTY AND ${OPEN}`],
  [T('High priority'), `priority >= High AND ${OPEN} ORDER BY priority DESC`],
  [T('Finished in 7 days'), 'resolved >= -7d ORDER BY resolved DESC'],
  [T('Created in 7 days'), 'created >= -7d ORDER BY created DESC'],
  [T('Not touched for 30 days'), `updated < -30d AND ${OPEN} ORDER BY updated`],
];
/** A number or a list of a ready search or a saved filter carries its name. */
const readyName = (g) => {
  const f = g.filterId && S.filters.find((x) => x.id === g.filterId)?.name,
    r = READY.find(([, j]) => j === g.jql)?.[0];
  return f || (r && t(r));
};
const WIDTHS = [
  [3, T('Quarter')],
  [4, T('Third')],
  [6, T('Half')],
  [8, T('Two thirds')],
  [12, T('Full')],
];
let made = 0;
const newId = () => `g${Date.now().toString(36)}${(made++).toString(36)}`;

function Gadget({ g, end }) {
  const k = KINDS[g.kind];
  if (!k)
    return (
      <Box title={g.kind} end={end}>
        <Empty small icon="circle-help" title={t('This gadget is not known here')} />
      </Box>
    );
  return <k.Body g={g} title={titleOf(g)} end={end} />;
}

/** Choose what to add, then set it up beside a live preview. */
function GadgetForm({ g, where, done }) {
  const [v, set] = useState(g),
    [dash, setDash] = useState(where?.[0]?.id ?? 'new');
  if (!v)
    return (
      <Dialog title={t('Add a gadget')} width={900} onClose={() => done()}>
        <div class="gallery">
          {GALLERY.map(([group, l]) => (
            <section key={group}>
              <h3>{t(group)}</h3>
              <div>
                {l.map(([kind, name, info, preset, icon]) => (
                  <button
                    type="button"
                    key={name}
                    onClick={() => {
                      const p = projects().find((x) => x.sprints.some((s) => s.state === 'active')) || projects()[0];
                      set({
                        id: newId(),
                        kind,
                        w: KINDS[kind].w,
                        ...preset,
                        ...(preset?.field === 'assignee' ? { title: name } : {}),
                        ...(KINDS[kind].need.includes('project') ? { projectId: p?.id } : {}),
                      });
                    }}
                  >
                    <span class="tile">
                      <Icon n={icon || KINDS[kind].icon} s={18} />
                    </span>
                    <span>
                      <b>{t(name)}</b>
                      <small>{t(info)}</small>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </Dialog>
    );
  const k = KINDS[v.kind],
    has = (x) => k.need.includes(x),
    put = (key) => (x) => set((o) => ({ ...o, [key]: x })),
    opts = byOpts(null),
    ready = READY.findIndex(([, j]) => j === (v.jql || '')),
    src = v.filterId ? `f${v.filterId}` : v.free || ready < 0 ? 'own' : `r${ready}`;
  const pick = (id) => {
    if (id === 'own') set({ ...v, filterId: null, free: true, jql: jqlOf({ ...v, projectId: null }) });
    else if (id[0] === 'f')
      set({ ...v, filterId: Number(id.slice(1)), free: false, jql: S.filters.find((f) => f.id === Number(id.slice(1)))?.jql || '' });
    else set({ ...v, filterId: null, free: false, jql: READY[Number(id.slice(1))][1] });
  };
  const save = () => {
      const { free, ...x } = v;
      if (x.title !== undefined && !x.title?.trim()) delete x.title;
      done(x, dash);
    },
    okay = !has('text') || v.text?.trim();
  return (
    <Dialog
      title={where ? t('Chart these results') : g ? t('Edit the gadget') : t('Add a gadget')}
      width={1020}
      onClose={() => done()}
      foot={
        <>
          {!g && (
            <Btn icon="arrow-left" onClick={() => set(null)}>
              {t('Back')}
            </Btn>
          )}
          <span class="sp" />
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn kind="hot" disabled={!okay} onClick={save}>
            {g && !where ? t('Save') : t('Add')}
          </Btn>
        </>
      }
    >
      <div class="gform">
        <div>
          <Row label={t('Title')}>
            <Input
              value={v.title ? t(v.title) : ''}
              onInput={put('title')}
              placeholder={titleOf({ ...v, title: null })}
              maxLength={80}
              dir="auto"
            />
          </Row>
          {(has('project') || has('project?')) && (
            <Row label={t('Project')}>
              <Pick
                search
                value={v.projectId ?? 'all'}
                options={[
                  ...(has('project?') ? [{ id: 'all', label: t('All projects') }] : []),
                  ...projects().map((p) => ({ id: p.id, label: p.name, node: <Square p={p} s={18} /> })),
                ]}
                onChange={(x) => put('projectId')(x === 'all' ? null : x)}
              />
            </Row>
          )}
          {has('search') && (
            <Row label={t('Which items')}>
              <Pick
                search
                value={src}
                options={[
                  ...READY.map(([l], i) => ({ id: `r${i}`, label: t(l) })),
                  ...S.filters.map((f) => ({ id: `f${f.id}`, label: f.name, group: t('Saved filters') })),
                  { id: 'own', label: t('A search I write'), group: t('Your own') },
                ]}
                onChange={pick}
              />
              {src === 'own' && (
                <div class="mt8">
                  <Query value={v.jql} onChange={put('jql')} placeholder={'status = "In review"'} />
                </div>
              )}
            </Row>
          )}
          {has('field') && (
            <Row label={t('Count by')}>
              <Pick search value={v.field || 'status'} options={opts} onChange={put('field')} />
            </Row>
          )}
          {has('two') && (
            <div class="two">
              <Row label={t('Rows')}>
                <Pick search value={v.rows || 'assignee'} options={opts} onChange={put('rows')} />
              </Row>
              <Row label={t('Columns')}>
                <Pick search value={v.cols || 'status'} options={opts} onChange={put('cols')} />
              </Row>
            </div>
          )}
          {has('by') && (
            <Row label={t('Measure')}>
              <Seg
                value={v.by || 'n'}
                options={[
                  { id: 'n', label: t('Items') },
                  { id: 'points', label: t('Points') },
                ]}
                onChange={put('by')}
                label={t('Measure')}
              />
            </Row>
          )}
          {has('days') && (
            <Row label={t('How far back')}>
              <Seg
                value={v.days || 28}
                options={[
                  [7, t('Week')],
                  [28, t('4 weeks')],
                  [91, t('3 months')],
                  [365, t('Year')],
                ].map(([id, label]) => ({ id, label }))}
                onChange={put('days')}
                label={t('How far back')}
              />
            </Row>
          )}
          {has('alert') && (
            <Row label={t('Turn red above')} help={t('Leave it empty for a plain number.')}>
              <Input
                type="number"
                min="0"
                value={v.alert ?? ''}
                onInput={(x) => put('alert')(x === '' ? null : Math.max(0, Number(x)))}
                class="short"
              />
            </Row>
          )}
          {has('n') && (
            <Row label={t('How many lines')}>
              <Seg
                value={v.n || (v.kind === 'list' ? 8 : 6)}
                options={[4, 6, 8, 12, 20].map((x) => ({ id: x, label: num(x) }))}
                onChange={put('n')}
                label={t('How many lines')}
              />
            </Row>
          )}
          {has('text') && (
            <Row label={t('Text')} need>
              <Area rows={5} value={v.text} onInput={put('text')} maxLength={2000} dir="auto" autofocus />
            </Row>
          )}
          <Row label={t('Width')}>
            <Seg value={v.w} options={WIDTHS.map(([id, l]) => ({ id, label: t(l) }))} onChange={put('w')} label={t('Width')} />
          </Row>
          {where && (
            <Row label={t('Dashboard')}>
              <Pick
                value={dash}
                options={[...where.map((d) => ({ id: d.id, label: d.name })), { id: 'new', label: t('A new dashboard') }]}
                onChange={setDash}
              />
            </Row>
          )}
        </div>
        <aside aria-label={t('Preview')}>
          <section class="panel gad">
            <Gadget g={v} />
          </section>
        </aside>
      </div>
    </Dialog>
  );
}

// ---- one dashboard
const store = (d, layout, said, undo) => {
  S.dashboards = S.dashboards.map((x) => (x.id === d.id ? { ...x, layout } : x));
  bump();
  return attempt(
    async () => {
      await api.patch(`/dashboards/${d.id}`, { layout });
      if (undo) toast(said, { undo });
      return true;
    },
    undo ? undefined : said,
  );
};
function One({ d }) {
  const [live, setLive] = useState(null),
    [held, setHeld] = useState(null),
    [tick, setTick] = useState(0),
    tm = useRef(),
    grid = useRef(),
    now = useRef();
  const tv = use(() => S.route.q.tv === '1'),
    star = starred('dashboard', d.id),
    list = live || d.layout;
  now.current = list;
  useChanges(
    () => true,
    () => {
      if (!tm.current)
        tm.current = setTimeout(() => {
          tm.current = null;
          setTick((x) => x + 1);
        }, 4000);
    },
  );
  useEffect(() => {
    const i = setInterval(() => !document.hidden && setTick((x) => x + 1), 120000);
    return () => {
      clearInterval(i);
      clearTimeout(tm.current);
    };
  }, []);
  useEffect(() => {
    if (!tv) return undefined;
    document.documentElement.dataset.tv = '1';
    const out = () => !document.fullscreenElement && setQ({ tv: null }, true);
    document.addEventListener('fullscreenchange', out);
    const esc = (e) => e.key === 'Escape' && setQ({ tv: null }, true);
    addEventListener('keydown', esc);
    return () => {
      delete document.documentElement.dataset.tv;
      document.removeEventListener('fullscreenchange', out);
      removeEventListener('keydown', esc);
      if (document.fullscreenElement) document.exitFullscreen?.();
    };
  }, [tv]);
  const put = (g) =>
      store(
        d,
        d.layout.map((x) => (x.id === g.id ? g : x)),
      ),
    edit = (g) =>
      show((done) => (
        <GadgetForm
          g={g}
          done={(x) => {
            done();
            if (x) put(x);
          }}
        />
      )),
    add = () =>
      show((done) => (
        <GadgetForm
          done={(x) => {
            done();
            if (x)
              store(d, [...d.layout, x]).then(() =>
                document.querySelector(`.gad[data-id="${x.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
              );
          }}
        />
      ));
  const shift = (g, by) => {
      const l = [...d.layout],
        i = l.indexOf(g);
      l.splice(i, 1);
      l.splice(i + by, 0, g);
      store(d, l);
    },
    drop = (g) => {
      const old = d.layout;
      store(
        d,
        old.filter((x) => x !== g),
        t('The gadget was removed'),
        () => store(d, old),
      );
    };
  const finish = () => {
    const l = now.current;
    setLive(null);
    setHeld(null);
    if (JSON.stringify(l) !== JSON.stringify(d.layout)) store(d, l);
  };
  const carry = (e, g) =>
    drag(e, {
      free: true,
      handle: true,
      el: e.currentTarget.closest('.gad'),
      start: () => {
        setHeld(g.id);
        setLive(d.layout);
      },
      move: (x, y) => {
        const el = document.elementFromPoint(x, y)?.closest('.gad');
        if (!el || el.dataset.id === g.id || !grid.current?.contains(el)) return;
        const l = now.current,
          a = l.findIndex((i) => i.id === g.id),
          b = l.findIndex((i) => i.id === el.dataset.id),
          r = el.getBoundingClientRect(),
          px = (document.dir === 'rtl' ? r.right - x : x - r.left) / r.width,
          py = (y - r.top) / r.height;
        if (a < 0 || b < 0 || !(b > a ? px > 0.5 || py > 0.6 : px < 0.5 || py < 0.4)) return;
        const n = [...l];
        n.splice(b, 0, n.splice(a, 1)[0]);
        now.current = n;
        setLive(n);
      },
      end: finish,
    });
  const size = (e, g) => {
    const box = e.currentTarget.closest('.gad');
    drag(e, {
      free: true,
      handle: true,
      slop: 2,
      el: box,
      start: () => {
        setHeld(g.id);
        setLive(d.layout);
      },
      move: (x) => {
        const r = box.getBoundingClientRect(),
          col = grid.current.clientWidth / 12,
          w = Math.min(12, Math.max(3, Math.round((document.dir === 'rtl' ? r.right - x : x - r.left) / col)));
        if (w !== now.current.find((i) => i.id === g.id)?.w) {
          const n = now.current.map((i) => (i.id === g.id ? { ...i, w } : i));
          now.current = n;
          setLive(n);
        }
      },
      end: finish,
    });
  };
  const tools = (g, i) =>
    d.mine &&
    !tv && (
      <span class="gtools">
        <Ib n="grip-vertical" s={16} class="grab" label={t('Drag to move')} onPointerDown={(e) => carry(e, g)} />
        <Menu
          align="end"
          button={(b) => <Ib n="ellipsis" s={17} label={t('More for {name}', { name: titleOf(g) })} {...b} />}
          items={[
            { icon: 'pencil', label: t('Edit'), onClick: () => edit(g) },
            {
              icon: 'copy',
              label: t('Duplicate'),
              onClick: () =>
                store(
                  d,
                  d.layout.flatMap((x) => (x === g ? [x, { ...g, id: newId() }] : [x])),
                ),
            },
            {
              icon: 'move-horizontal',
              label: t('Width'),
              sub: WIDTHS.map(([w, l]) => ({ label: t(l), on: g.w === w, onClick: () => put({ ...g, w }) })),
            },
            i > 0 && { icon: 'arrow-up', label: t('Move it earlier'), onClick: () => shift(g, -1) },
            i < list.length - 1 && { icon: 'arrow-down', label: t('Move it later'), onClick: () => shift(g, 1) },
            { icon: 'trash-2', label: t('Remove'), bad: true, onClick: () => drop(g) },
          ]}
        />
      </span>
    );
  const screen = () => {
    document.documentElement.requestFullscreen?.().catch(() => {});
    setQ({ tv: '1' });
  };
  return (
    <div class={cx('page dashp', tv && 'tvp')}>
      <header class="phead">
        {!tv && (
          <a class="ib" href="#/dashboards" aria-label={t('Back')}>
            <Icon n="arrow-left" s={18} />
          </a>
        )}
        <div>
          <h1 dir="auto">{d.name}</h1>
        </div>
        {!tv && (
          <>
            <Ib
              n="star"
              s={17}
              on={star}
              class={star && 'gold'}
              label={star ? t('Remove from starred') : t('Add to starred')}
              onClick={() => toggleStar('dashboard', d.id)}
            />
            {!d.shared && <Pill icon="lock">{t('Only me')}</Pill>}
          </>
        )}
        <span class="sp" />
        {tv ? (
          <>
            <Clock />
            <Btn icon="minimize" class="tvout" onClick={() => setQ({ tv: null }, true)}>
              {t('Close')}
            </Btn>
          </>
        ) : (
          <>
            <Btn icon="maximize" class="nophone" onClick={screen}>
              {t('Full screen')}
            </Btn>
            {d.mine && (
              <Btn kind="hot" icon="plus" onClick={add}>
                {t('Add a gadget')}
              </Btn>
            )}
            <Menu align="end" button={(b) => <Btn icon="ellipsis" label={t('More')} {...b} />} items={menuOf(d, true)} />
          </>
        )}
      </header>
      {!list.length ? (
        <Empty
          icon="layout-dashboard"
          title={t('This dashboard is empty')}
          text={t('Add numbers, charts and lists from any project or search.')}
        >
          {d.mine && (
            <Btn kind="hot" icon="plus" onClick={add}>
              {t('Add a gadget')}
            </Btn>
          )}
        </Empty>
      ) : (
        <Tick.Provider value={tick}>
          <div class={cx('dash', held && 'moving')} ref={grid}>
            {list.map((g, i) => (
              <section
                key={g.id}
                data-id={g.id}
                class={cx('panel gad', `g-${g.kind}`, held === g.id && 'held')}
                style={{ '--w': g.w || 6 }}
              >
                <Gadget g={g} end={tools(d.layout.find((x) => x.id === g.id) || g, i)} />
                {d.mine && !tv && <i class="gsize" onPointerDown={(e) => size(e, g)} aria-hidden="true" />}
              </section>
            ))}
          </div>
        </Tick.Provider>
      )}
    </div>
  );
}
function Clock() {
  const [, set] = useState(0);
  useEffect(() => {
    const i = setInterval(() => set((x) => x + 1), 10000);
    return () => clearInterval(i);
  }, []);
  return (
    <time class="tvclock">
      {new Date().toLocaleTimeString(document.documentElement.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      })}
    </time>
  );
}
const menuOf = (d, inside) =>
  [
    d.mine && {
      icon: 'pencil',
      label: t('Rename'),
      onClick: async () => {
        const name = await prompt(t('Rename'), { value: d.name, yes: t('Save') });
        if (name)
          attempt(async () => {
            await api.patch(`/dashboards/${d.id}`, { name });
            await reboot();
          });
      },
    },
    S.me.role !== 'guest' && {
      icon: 'copy',
      label: t('Make a copy'),
      onClick: async () => {
        const r = await attempt(() =>
          api.post('/dashboards', { name: t('{name} (copy)', { name: d.name }).slice(0, 80), shared: false, layout: d.layout }),
        );
        if (r) {
          await reboot();
          go(`/dashboards/${r.id}`);
        }
      },
    },
    d.mine && {
      icon: d.shared ? 'lock' : 'users',
      label: d.shared ? t('Only for me') : t('Show it to everyone'),
      onClick: () =>
        attempt(
          async () => {
            await api.patch(`/dashboards/${d.id}`, { shared: !d.shared });
            await reboot();
          },
          d.shared ? t('Only you see it now') : t('Everyone can see it now'),
        ),
    },
    {
      icon: 'link',
      label: t('Copy link'),
      onClick: () => copy(`${location.origin}/#/dashboards/${d.id}`).then(() => toast(t('Link copied'))),
    },
    d.mine && {
      icon: 'trash-2',
      label: t('Delete'),
      bad: true,
      onClick: async () => {
        if (
          (await confirm(t('Delete {name}?', { name: d.name }), t('Only the page goes away. The items stay as they are.'), t('Delete'), {
            bad: true,
          })) &&
          (await attempt(() => api.del(`/dashboards/${d.id}`)))
        ) {
          await reboot();
          if (inside) go('/dashboards');
        }
      },
    },
  ].filter(Boolean);

// ---- the list, and starting a new one
const SETS = [
  [
    'team',
    'users',
    T('For the team'),
    T('The sprint, who carries what, what is late or blocked'),
    (p) => [
      { kind: 'sprint', w: 8, projectId: p },
      {
        kind: 'breakdown',
        w: 4,
        title: T('Work for each person'),
        projectId: p,
        field: 'assignee',
        jql: 'sprint in openSprints() AND statusCategory != Done',
        by: 'points',
      },
      { kind: 'count', w: 3, title: T('Late'), projectId: p, jql: `due < startOfDay() AND ${OPEN}`, alert: 0 },
      { kind: 'count', w: 3, title: T('Blocked'), projectId: p, jql: `blocked = yes AND ${OPEN}`, alert: 0 },
      { kind: 'count', w: 3, title: T('Open bugs'), projectId: p, jql: `type = Bug AND ${OPEN}` },
      { kind: 'count', w: 3, title: T('Nobody has it'), projectId: p, jql: `assignee is EMPTY AND ${OPEN}` },
      { kind: 'list', w: 8, title: T('Due this week'), projectId: p, jql: `due <= endOfWeek() AND ${OPEN} ORDER BY due` },
      { kind: 'activity', w: 4, projectId: p },
    ],
  ],
  [
    'company',
    'building-2',
    T('For managers'),
    T('Every project, the next releases, the goals and the hours'),
    () => [
      { kind: 'projects', w: 6 },
      { kind: 'releases', w: 6 },
      { kind: 'goals', w: 6 },
      { kind: 'created', w: 6, days: 91 },
      { kind: 'breakdown', w: 6, title: T('Open work by project'), field: 'project', jql: `${OPEN} AND type != Epic` },
      { kind: 'hours', w: 6, days: 28 },
    ],
  ],
  [
    'quality',
    'bug',
    T('For quality'),
    T('Bugs by priority and place, and whether they shrink'),
    (p) => [
      { kind: 'count', w: 3, title: T('Open bugs'), projectId: p, jql: `type = Bug AND ${OPEN}` },
      { kind: 'count', w: 3, title: T('Urgent bugs'), projectId: p, jql: `type = Bug AND priority >= High AND ${OPEN}`, alert: 0 },
      { kind: 'count', w: 3, title: T('New this week'), projectId: p, jql: 'type = Bug AND created >= -7d' },
      { kind: 'count', w: 3, title: T('Fixed this week'), projectId: p, jql: 'type = Bug AND resolved >= -7d' },
      { kind: 'created', w: 8, title: T('Bugs created and finished'), projectId: p, jql: 'type = Bug', days: 91 },
      { kind: 'breakdown', w: 4, title: T('Open bugs by part'), projectId: p, jql: `type = Bug AND ${OPEN}`, field: 'component' },
      {
        kind: 'list',
        w: 12,
        title: T('The most urgent bugs'),
        projectId: p,
        jql: `type = Bug AND ${OPEN} ORDER BY priority DESC, created`,
        n: 8,
      },
    ],
  ],
  ['empty', 'square-dashed', T('Empty'), T('Start from a blank page'), () => []],
];
function NewDash({ done }) {
  const [v, set] = useState({
      name: '',
      set: 'team',
      p: (projects().find((p) => p.sprints.some((s) => s.state === 'active')) || projects()[0])?.id ?? null,
      shared: true,
    }),
    s = SETS.find((x) => x[0] === v.set);
  const name =
    v.name.trim() ||
    (v.set === 'empty'
      ? ''
      : [t({ team: 'Team', company: 'Company', quality: 'Quality' }[v.set]), v.set !== 'company' && S.projects.get(v.p)?.name]
          .filter(Boolean)
          .join(t(', ')));
  const send = async (e) => {
    e?.preventDefault();
    if (!name) return;
    const r = await attempt(() =>
      api.post('/dashboards', { name, shared: v.shared, layout: s[4](v.p).map((g) => ({ id: newId(), ...g })) }),
    );
    if (r) {
      await reboot();
      done();
      go(`/dashboards/${r.id}`);
    }
  };
  return (
    <Dialog
      title={t('New dashboard')}
      width={640}
      onClose={() => done()}
      foot={
        <>
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn kind="hot" disabled={!name} onClick={send}>
            {t('Create')}
          </Btn>
        </>
      }
    >
      <form onSubmit={send}>
        <Row label={t('Start from')}>
          <div class="choice3 two_" role="radiogroup" aria-label={t('Start from')}>
            {SETS.map(([id, icon, l, info]) => (
              <button
                type="button"
                role="radio"
                key={id}
                aria-checked={v.set === id}
                class={cx(v.set === id && 'on')}
                onClick={() => set({ ...v, set: id })}
              >
                <Icon n={icon} s={19} />
                <b>{t(l)}</b>
                <small>{t(info)}</small>
              </button>
            ))}
          </div>
        </Row>
        {['team', 'quality'].includes(v.set) && (
          <Row label={t('Project')}>
            <Pick
              search
              value={v.p}
              options={projects().map((p) => ({ id: p.id, label: p.name, node: <Square p={p} s={18} /> }))}
              onChange={(p) => set({ ...v, p })}
            />
          </Row>
        )}
        <Row label={t('Name')} need={v.set === 'empty'}>
          <Input value={v.name} onInput={(x) => set({ ...v, name: x })} placeholder={name} maxLength={80} dir="auto" />
        </Row>
        <Switch
          on={v.shared}
          onChange={(x) => set({ ...v, shared: x })}
          label={t('Everyone can see it')}
          about={t('Each person still sees only the items they may see.')}
        />
      </form>
    </Dialog>
  );
}
function List() {
  const l = use(() => S.dashboards),
    stars = use(() => S.me.stars.filter((s) => s.kind === 'dashboard').map((s) => s.id)),
    can = S.me.role !== 'guest',
    add = () => show((done) => <NewDash done={done} />);
  const all = [...l].sort((a, b) => stars.includes(b.id) - stars.includes(a.id) || a.name.localeCompare(b.name));
  return (
    <div class="page mid">
      <header class="phead">
        <div>
          <h1>{t('Dashboards')}</h1>
          <p>{t('Live numbers on one page, for the team, the managers or the screen on the wall.')}</p>
        </div>
        <span class="sp" />
        {can && (
          <Btn kind="hot" icon="plus" onClick={add}>
            {t('New dashboard')}
          </Btn>
        )}
      </header>
      {!all.length ? (
        <Empty icon="layout-dashboard" title={t('No dashboards yet')} text={t('Start from a ready one, then change it.')}>
          {can && (
            <Btn kind="hot" icon="plus" onClick={add}>
              {t('New dashboard')}
            </Btn>
          )}
        </Empty>
      ) : (
        <div class="rlist">
          {all.map((d) => (
            <div class="rrow" key={d.id}>
              <span class="tile">
                <Icon n="layout-dashboard" s={18} />
              </span>
              <a class="rmain" href={`#/dashboards/${d.id}`}>
                <b dir="auto">{d.name}</b>
                <small class="mut">
                  {plural(d.layout.length, 'gadget', 'gadgets')} · {d.shared ? t('Everyone') : t('Only me')}
                </small>
              </a>
              <span class="kinds" aria-hidden="true">
                {[...new Set(d.layout.map((g) => KINDS[g.kind]?.icon).filter(Boolean))].slice(0, 6).map((n) => (
                  <Icon key={n} n={n} s={16} />
                ))}
              </span>
              <Avatar id={d.ownerId} size={26} />
              <Ib
                n="star"
                s={16}
                on={stars.includes(d.id)}
                class={stars.includes(d.id) && 'gold'}
                label={stars.includes(d.id) ? t('Remove from starred') : t('Add to starred')}
                onClick={() => toggleStar('dashboard', d.id)}
              />
              <Menu
                align="end"
                button={(b) => <Ib n="ellipsis" label={t('More for {name}', { name: d.name })} {...b} />}
                items={menuOf(d)}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
/** Search results that become a gadget, from "Chart these results". */
function useChart() {
  const jql = use(() => S.route.q.chart);
  useEffect(() => {
    if (jql === undefined) return;
    setQ({ chart: null }, true);
    show((done) => (
      <GadgetForm
        g={{ id: newId(), kind: 'breakdown', w: 6, field: 'status', jql }}
        where={S.dashboards.filter((d) => d.mine)}
        done={async (g, to) => {
          done();
          if (!g) return;
          if (to === 'new') {
            const r = await attempt(() => api.post('/dashboards', { name: t('My dashboard'), shared: false, layout: [g] }));
            if (r) {
              await reboot();
              go(`/dashboards/${r.id}`);
            }
          } else {
            const d = S.dashboards.find((x) => x.id === to);
            if (await store(d, [...d.layout, g])) go(`/dashboards/${to}`);
          }
        }}
      />
    ));
  }, [jql]);
}
export function Dashboards({ id }) {
  const d = use(() => S.dashboards.find((x) => x.id === Number(id)));
  useChart();
  if (id && !d)
    return (
      <div class="page">
        <Empty icon="layout-dashboard" title={t('This dashboard is not here')} text={t('It was deleted, or its owner keeps it private.')}>
          <a class="btn" href="#/dashboards">
            {t('All dashboards')}
          </a>
        </Empty>
      </div>
    );
  return d ? <One key={d.id} d={d} /> : <List />;
}
