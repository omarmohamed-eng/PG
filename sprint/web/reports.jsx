// Reports: the list of them on one side, the chosen one beside it.
import { useMemo, useState } from 'preact/hooks';
import {
  S,
  T,
  api,
  attempt,
  cat,
  cx,
  fmtDay,
  fmtFull,
  fmtMin,
  fmtMonth,
  go,
  num,
  openItem,
  plural,
  setQ,
  sprint as sprintOf,
  t,
  today,
  uniq,
  use,
  useGet,
  useLocal,
  useProjectItems,
  user,
} from './lib.js';
import { Area, Avatar, Bones, Empty, Ib, Icon, Note, Oops, Person, Pick, Pill, Seg } from './ui.jsx';
import { Status, TypeIcon, epicOpts, fmtSizeOf, releaseOpts, typeOpts, unitName } from './bits.jsx';
import { create } from './create.jsx';
import { Bands, Bars, Columns, Dots, Figure, Stat, Trend, stepColors } from './charts.jsx';
import { Hours, Sheet } from './hours.jsx';
import { addDays, daysBetween, dow } from '../shared/dates.js';

export const REPORTS = [
  [
    T('Sprints'),
    'scrum',
    [
      ['burndown', T('Burndown'), 'trending-down', T('What is left in the sprint, day by day, against an even pace.')],
      ['sprint', T('Sprint report'), 'repeat', T('What the sprint finished, what it did not, and what came in after it started.')],
      [
        'velocity',
        T('Velocity'),
        'gauge',
        T('How much each sprint took on and how much it finished. The average is what the team can plan with.'),
      ],
    ],
  ],
  [
    T('Flow'),
    null,
    [
      [
        'flow',
        T('Cumulative flow'),
        'layers',
        T('How many items sat in each step on each day. A band that gets wider is where work piles up.'),
      ],
      ['cycle', T('Cycle time'), 'timer', T('How many days each item took from the first day of work to done.')],
      ['created', T('Created and finished'), 'arrow-left-right', T('Whether the list of work grows or shrinks.')],
      ['age', T('Age of open work'), 'hourglass', T('How many items are open and how long they have waited.')],
    ],
  ],
  [
    T('Planning'),
    null,
    [
      ['epic', T('Epic progress'), 'zap', T('How far an epic is, and when it will end at the pace of the last weeks.')],
      ['release', T('Release progress'), 'package', T('Whether a release is on the way to its date.')],
      ['workload', T('Workload'), 'users', T('Who has how much open work.')],
    ],
  ],
  [
    T('Time'),
    null,
    [
      ['time', T('Time spent'), 'clock', T('Hours written on the items of this project.')],
      ['estimates', T('Estimates and reality'), 'scale', T('The time each item was thought to need, and the time it took.')],
    ],
  ],
  [
    T('Counting'),
    null,
    [
      ['breakdown', T('Count by anything'), 'chart-bar', T('Items counted by any field, yours too.')],
      ['table', T('Two-way table'), 'table-2', T('Two fields against each other.')],
    ],
  ],
  [T('Code'), null, [['delivery', T('Delivery speed'), 'rocket', T('How long pull requests wait, and how often the team ships.')]]],
];
const off = (d) => (S.settings.weekend || [5, 6]).includes(dow(d));
const SPANS = [
  [28, T('4 weeks')],
  [91, T('3 months')],
  [182, T('6 months')],
  [365, T('A year')],
];
/** How far back to look. */
export function useSpan(k, d = 91) {
  const [n, set] = useLocal(`span.${k}`, d);
  return [
    addDays(today(), 1 - n),
    <Seg key="span" value={n} label={t('How far back')} options={SPANS.map(([id, l]) => ({ id, label: t(l) }))} onChange={set} />,
  ];
}
const Wait = ({ d, e, again, children }) =>
  e ? (
    <Oops e={e} again={again} />
  ) : d ? (
    children()
  ) : (
    <div class="panel">
      <Bones n={7} h={28} />
    </div>
  );
const fmtFor = (unit) => (v) => fmtSizeOf(v, unit);

export function Reports({ p }) {
  const at = use(() => S.route.parts[3]);
  const groups = REPORTS.filter(([, kind]) => !kind || p.kind === kind),
    all = groups.flatMap((g) => g[2]),
    cur = all.find((x) => x[0] === at) || all[0],
    Body = PAGES[cur[0]];
  return (
    <div class="reps">
      <nav class="replist" aria-label={t('Reports')}>
        {groups.map(([h, , l]) => (
          <>
            {<h4 key={h}>{t(h)}</h4>}
            {l.map(([id, name, icon]) => (
              <a
                key={id}
                href={`#/p/${p.key}/reports/${id}`}
                class={cur[0] === id ? 'on' : ''}
                aria-current={cur[0] === id ? 'page' : undefined}
              >
                <Icon n={icon} s={16} />
                {t(name)}
              </a>
            ))}
          </>
        ))}
      </nav>
      <section class="rep">
        <Pick
          class="reppick"
          value={cur[0]}
          options={groups.flatMap(([h, , l]) =>
            l.map(([id, name, icon]) => ({ id, label: t(name), group: t(h), node: <Icon n={icon} s={16} /> })),
          )}
          onChange={(id) => go(`/p/${p.key}/reports/${id}`)}
          label={t('Report')}
        />
        <Body p={p} key={cur[0]} title={t(cur[1])} about={t(cur[3])} />
      </section>
    </div>
  );
}
const Head = ({ title, about, children }) => (
  <header class="rephead">
    <h2>{title}</h2>
    <span class="sp" />
    {children}
    <p>{about}</p>
  </header>
);
/** Rows of items in a report. */
export function Rows({ list, unit = 'points', end, empty }) {
  return list.length ? (
    <table class="tbl">
      <tbody>
        {list.map((i) => (
          <tr key={i.id} class="act" onClick={(e) => !e.target.closest('a') && openItem(i.key)}>
            <td class="nowrap" style={{ width: 112 }}>
              <a
                class="rowkey key"
                href={`#/i/${i.key}`}
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey) return;
                  e.preventDefault();
                  openItem(i.key);
                }}
              >
                <TypeIcon id={i.typeId} />
                {i.key}
              </a>
            </td>
            <td class="su">
              <span class="cut" dir="auto">
                {i.summary}
              </span>
            </td>
            <td>
              <Status id={i.statusId} />
            </td>
            {end && <td class="n nowrap">{end(i)}</td>}
            <td class="n nowrap">{i.points != null ? fmtSizeOf(i.points, unit) : ''}</td>
            <td style={{ width: 40 }}>
              <Avatar id={i.assigneeId} size={22} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  ) : (
    empty || <p class="mut">{t('None.')}</p>
  );
}
const Fold = ({ title, n, children, open }) => (
  <details class="fold panel" open={open}>
    <summary>
      <Icon n="chevron-right" s={16} />
      {title}
      <em>{num(n)}</em>
    </summary>
    {children}
  </details>
);

// ---- sprints
const past = (p) =>
  p.sprints
    .filter((s) => s.state !== 'future')
    .sort((a, b) => (b.state === 'active') - (a.state === 'active') || (a.start < b.start ? 1 : -1));
const SprintPick = ({ p, id }) => (
  <Pick
    value={id}
    label={t('Sprint')}
    options={past(p).map((s) => ({
      id: s.id,
      label: s.name,
      hint: s.state === 'active' ? t('Running') : fmtDay(s.end),
      node: <Icon n="repeat" s={16} />,
    }))}
    onChange={(v) => setQ({ s: v })}
  />
);
const useSprint = (p) => {
  const q = use(() => Number(S.route.q.s)),
    l = past(p);
  return (l.find((s) => s.id === q) || l[0])?.id;
};
const NoSprint = ({ p }) => (
  <Empty icon="repeat" title={t('No sprint has started yet')} text={t('Start one from the backlog and its report fills itself.')}>
    <a class="btn hot" href={`#/p/${p.key}/backlog`}>
      {t('Open the backlog')}
    </a>
  </Empty>
);
/** What is left each day against an even pace that rests on days off. */
export function burn(d) {
  const w = d.days.filter((x) => x.work).length || 1;
  let k = 0;
  const even = d.days.map((x) => {
    if (x.work) k++;
    return Math.round(d.committed * (1 - k / w) * 10) / 10;
  });
  return {
    xs: d.days.map((x) => x.day),
    left: d.days.map((x) => x.left),
    done: d.days.map((x) => x.done),
    scope: d.days.map((x) => x.scope),
    even,
  };
}
export function BurnChart({ d, up, h, title, end }) {
  const b = useMemo(() => burn(d), [d]),
    f = fmtFor(d.unit);
  const series = up
    ? [
        { name: t('Finished'), color: 'var(--c1)', ys: b.done, area: true },
        { name: t('In the sprint'), color: 'var(--ink2)', ys: b.scope, step: false },
      ]
    : [
        { name: t('Left'), color: 'var(--c1)', ys: b.left, area: true },
        { name: t('Even pace'), color: 'var(--mut)', ys: b.even, dash: true },
      ];
  return (
    <Figure
      title={title}
      end={end}
      series={series}
      table={{
        head: [t('Day'), ...series.map((s) => s.name)],
        rows: b.xs.map((x, i) => [fmtDay(x), ...series.map((s) => (s.ys[i] == null ? null : f(s.ys[i])))]),
      }}
    >
      <Trend
        xs={b.xs}
        series={series}
        off={off}
        h={h}
        fmt={f}
        label={title}
        marks={b.xs.includes(today()) ? [{ day: today(), label: t('Today') }] : []}
      />
    </Figure>
  );
}
const WHAT = {
  added: ['plus', T('Came into the sprint')],
  removed: ['minus', T('Left the sprint')],
  estimate: ['pencil', T('New estimate')],
  done: ['check', T('Finished')],
  reopened: ['undo-2', T('Opened again')],
};
function Burndown({ p, title, about }) {
  const id = useSprint(p),
    [d, e, again] = useGet(id && `/reports/sprint/${id}`),
    [up, setUp] = useLocal('burnup', false);
  if (!id) return <NoSprint p={p} />;
  let left = d?.committed;
  return (
    <>
      <Head title={title} about={about}>
        <SprintPick p={p} id={id} />
        <Seg
          value={up}
          options={[
            { id: false, label: t('What is left') },
            { id: true, label: t('What is done') },
          ]}
          onChange={setUp}
        />
      </Head>
      <Wait d={d} e={e} again={again}>
        {() => (
          <>
            <section class="panel">
              <BurnChart d={d} up={up} title={`${d.sprint.name}: ${up ? t('finished so far') : t('what is left')} (${unitName(d.unit)})`} />
              {d.noEstimate > 0 && (
                <Note tone="warn" icon="ruler">
                  {t('{n} open items have no estimate, so they do not show here.', { n: d.noEstimate })}
                </Note>
              )}
            </section>
            <Fold title={t('What moved the line')} n={d.events.length}>
              <table class="tbl">
                <thead>
                  <tr>
                    <th>{t('When')}</th>
                    <th>{t('Item')}</th>
                    <th>{t('What happened')}</th>
                    <th class="n">{t('Change')}</th>
                    <th class="n">{t('Left')}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.events.map((x, i) => {
                    left = Math.round((left + x.delta) * 10) / 10;
                    return (
                      <tr key={i} class="act" onClick={() => openItem(x.key)}>
                        <td class="nowrap mut">{fmtFull(x.at)}</td>
                        <td class="su">
                          <span class="cut" dir="auto">
                            <b class="key">{x.key}</b> {x.summary}
                          </span>
                        </td>
                        <td class="nowrap">
                          <span class="rowkey">
                            <Icon n={WHAT[x.what][0]} s={15} />
                            {t(WHAT[x.what][1])}
                          </span>
                        </td>
                        <td class={cx('n delta', x.delta > 0 ? 'up' : x.delta < 0 && 'down')}>
                          {x.delta > 0 ? '+' : ''}
                          {x.delta ? fmtSizeOf(x.delta, d.unit) : '0'}
                        </td>
                        <td class="n">{fmtSizeOf(left, d.unit)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Fold>
          </>
        )}
      </Wait>
    </>
  );
}
function SprintReport({ p, title, about }) {
  const id = useSprint(p),
    [d, e, again] = useGet(id && `/reports/sprint/${id}`);
  if (!id) return <NoSprint p={p} />;
  return (
    <>
      <Head title={title} about={about}>
        <SprintPick p={p} id={id} />
      </Head>
      <Wait d={d} e={e} again={again}>
        {() => {
          const s = d.sprint,
            l = d.lists,
            share = d.committed ? Math.round((d.completed / d.committed) * 100) : null,
            f = fmtFor(d.unit);
          return (
            <>
              <section class="panel">
                <header>
                  <h3>{s.name}</h3>
                  <Pill tone={s.state === 'active' ? 'prog' : 'done'}>{s.state === 'active' ? t('Running') : t('Finished')}</Pill>
                  <span class="mut">
                    {fmtDay(s.start)} – {fmtDay(s.end)}
                  </span>
                </header>
                {s.goal && (
                  <p class="say" dir="auto">
                    <b>{t('Goal')}:</b> {s.goal}
                  </p>
                )}
                <div class="stats">
                  <Stat label={t('Taken on')} value={f(d.committed)} note={unitName(d.unit, d.committed)} />
                  <Stat label={t('Finished')} value={f(d.completed)} note={share != null && t('{n}% of what was taken on', { n: share })} />
                  <Stat
                    label={t('Came in later')}
                    value={num(l.added.length)}
                    note={l.added.length ? `${f(l.added.reduce((a, i) => a + (i.points || 0), 0))} ${unitName(d.unit)}` : t('nothing')}
                  />
                  <Stat
                    label={t('Not finished')}
                    value={num(l.open.length)}
                    note={l.open.length ? `${f(l.open.reduce((a, i) => a + (i.points || 0), 0))} ${unitName(d.unit)}` : t('nothing')}
                  />
                </div>
              </section>
              <section class="panel">
                <BurnChart d={d} h={230} title={t('What is left')} />
              </section>
              <Fold open title={t('Finished')} n={l.finished.length}>
                <Rows list={l.finished} unit={d.unit} />
              </Fold>
              <Fold open={l.open.length > 0} title={t('Not finished')} n={l.open.length}>
                <Rows list={l.open} unit={d.unit} />
              </Fold>
              {l.added.length > 0 && (
                <Fold title={t('Came in after it started')} n={l.added.length}>
                  <Rows list={l.added} unit={d.unit} />
                </Fold>
              )}
              {l.removed.length > 0 && (
                <Fold title={t('Taken out')} n={l.removed.length}>
                  <Rows list={l.removed} unit={d.unit} />
                </Fold>
              )}
              <Retro p={p} id={id} />
            </>
          );
        }}
      </Wait>
    </>
  );
}
const COLS = [
  ['good', T('What went well'), 'smile'],
  ['bad', T('What to do better'), 'wrench'],
  ['next', T('Next steps'), 'footprints'],
];
/** The team's notes at the end of a sprint. A next step can become an item. */
export function Retro({ p, id }) {
  const s = use(() => sprintOf(id)),
    r = s?.retro || {};
  const put = (f) => attempt(() => api.patch(`/projects/${p.id}/sprints/${id}`, { retro: f(sprintOf(id)?.retro || {}) }));
  const may = p.can.sprint;
  return (
    <section class="panel">
      <h3>{t('Looking back')}</h3>
      <div class="retro">
        {COLS.map(([k, name, icon]) => (
          <section key={k}>
            <h4>
              <Icon n={icon} s={16} />
              {t(name)}
            </h4>
            {(r[k] || []).map((x) => (
              <div class="rnote" key={x.id}>
                <div dir="auto">
                  {x.text}
                  <br />
                  <small>
                    {user(x.by)?.name}
                    {x.key && (
                      <>
                        {' '}
                        · <a href={`#/i/${x.key}`}>{x.key}</a>
                      </>
                    )}
                  </small>
                </div>
                {may && k === 'next' && !x.key && (
                  <Ib
                    n="square-plus"
                    s={15}
                    label={t('Make an item of it')}
                    onClick={async () => {
                      const i = await create({ projectId: p.id, summary: x.text });
                      if (i?.key) put((v) => ({ ...v, next: (v.next || []).map((y) => (y.id === x.id ? { ...y, key: i.key } : y)) }));
                    }}
                  />
                )}
                {may && (x.by === S.me.id || p.can.manage) && (
                  <Ib
                    n="x"
                    s={14}
                    label={t('Remove')}
                    onClick={() => put((v) => ({ ...v, [k]: (v[k] || []).filter((y) => y.id !== x.id) }))}
                  />
                )}
              </div>
            ))}
            {may && (
              <Jot
                onAdd={(text) =>
                  put((v) => ({ ...v, [k]: [...(v[k] || []), { id: Math.random().toString(36).slice(2, 9), text, by: S.me.id }] }))
                }
              />
            )}
          </section>
        ))}
      </div>
    </section>
  );
}
function Jot({ onAdd }) {
  const [v, set] = useState('');
  const done = () => {
    if (v.trim()) {
      onAdd(v.trim());
      set('');
    }
  };
  return (
    <Area
      rows={1}
      value={v}
      onInput={set}
      placeholder={t('Write a note, then Enter')}
      aria-label={t('New note')}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          done();
        }
      }}
    />
  );
}
function Velocity({ p, title, about }) {
  const [d, e, again] = useGet(`/projects/${p.id}/reports/velocity?n=12`),
    f = fmtFor(d?.unit);
  const series = [
    { name: t('Taken on'), color: 'var(--b-todo)' },
    { name: t('Finished'), color: 'var(--c1)' },
  ];
  return (
    <>
      <Head title={title} about={about} />
      <Wait d={d} e={e} again={again}>
        {() =>
          !d.sprints.length ? (
            <Empty
              icon="gauge"
              title={t('No finished sprints yet')}
              text={t('After the first sprint ends, this shows what the team can finish.')}
            />
          ) : (
            <>
              <section class="panel">
                <div class="stats">
                  <Stat label={t('Average of the last 3 sprints')} value={f(d.average)} note={unitName(d.unit)} />
                  <Stat label={t('For each working day')} value={num(d.perDay, 2)} note={unitName(d.unit)} />
                  <Stat
                    label={t('Kept its promise')}
                    value={`${Math.round((d.sprints.reduce((a, s) => a + Math.min(1, s.committed ? s.completed / s.committed : 1), 0) / d.sprints.length) * 100)}%`}
                    note={t('of what was taken on, on average')}
                  />
                </div>
              </section>
              <section class="panel">
                <Figure
                  title={t('Each sprint')}
                  about={t('Click a sprint to open its report.')}
                  series={series}
                  table={{
                    head: [t('Sprint'), t('Dates'), t('Taken on'), t('Finished')],
                    rows: d.sprints.map((s) => [s.name, `${fmtDay(s.start)} – ${fmtDay(s.end)}`, f(s.committed), f(s.completed)]),
                  }}
                >
                  <Columns
                    h={320}
                    values
                    fmt={f}
                    series={series}
                    refs={d.average ? [{ y: d.average, label: t('Average {n}', { n: f(d.average) }) }] : []}
                    rows={d.sprints.map((s) => ({
                      label: s.name,
                      sub: `${s.name} · ${fmtDay(s.start)} – ${fmtDay(s.end)}`,
                      vs: [s.committed, s.completed],
                      on: () => go(`/p/${p.key}/reports/sprint?s=${s.id}`),
                    }))}
                    label={title}
                  />
                </Figure>
              </section>
            </>
          )
        }
      </Wait>
    </>
  );
}

// ---- flow
function Flow({ p, title, about }) {
  const [from, span] = useSpan('flow', 28),
    [d, e, again] = useGet(`/projects/${p.id}/reports/flow?from=${from}`);
  return (
    <>
      <Head title={title} about={about}>
        {span}
      </Head>
      <Wait d={d} e={e} again={again}>
        {() => {
          const used = d.statuses.map((s, i) => i).filter((i) => d.days.some((r) => r.n[i])),
            steps = used.map((i) => d.statuses[i]),
            rows = d.days.map((r) => ({ day: r.day, n: used.map((i) => r.n[i]) })),
            c = stepColors(steps);
          if (!steps.length) return <Empty icon="layers" title={t('Nothing to show yet')} />;
          const a = rows[0],
            z = rows.at(-1),
            grew = steps
              .map((s, i) => ({ s, by: z.n[i] - a.n[i] }))
              .filter((x) => x.s.cat === 'prog')
              .sort((x, y) => y.by - x.by)[0];
          return (
            <>
              <section class="panel">
                <Figure
                  title={t('Items in each step')}
                  series={steps.map((s, i) => ({ name: s.name, color: c[i] }))}
                  table={{
                    head: [t('Day'), ...steps.map((s) => s.name)],
                    rows: rows
                      .filter((_, i) => (rows.length - 1 - i) % Math.ceil(rows.length / 40) === 0)
                      .map((r) => [fmtDay(r.day), ...r.n]),
                  }}
                >
                  <Bands rows={rows} steps={steps} label={title} h={360} />
                </Figure>
              </section>
              {grew?.by > 2 && (
                <Note tone="warn" icon="traffic-cone">
                  {t('{step} grew by {n} items in this time. Work comes in faster than it leaves.', { step: grew.s.name, n: grew.by })}
                </Note>
              )}
            </>
          );
        }}
      </Wait>
    </>
  );
}
function Cycle({ p, title, about }) {
  const [from, span] = useSpan('cycle', 91),
    [type, setType] = useState(null),
    [d, e, again] = useGet(`/projects/${p.id}/reports/cycle?from=${from}${type ? `&typeId=${type}` : ''}`);
  const day = (n) => plural(n, 'day', 'days');
  return (
    <>
      <Head title={title} about={about}>
        <Pick
          value={type}
          placeholder={t('All types')}
          options={[{ id: null, label: t('All types') }, ...typeOpts(p, 0)]}
          onChange={setType}
        />
        {span}
      </Head>
      <Wait d={d} e={e} again={again}>
        {() =>
          !d.dots.length ? (
            <Empty icon="timer" title={t('Nothing was finished in this time')} />
          ) : (
            <>
              <section class="panel">
                <div class="stats">
                  <Stat label={t('Items finished')} value={num(d.stats.n)} />
                  <Stat label={t('Half of them within')} value={day(d.stats.median)} note={t('of work')} />
                  <Stat label={t('85% of them within')} value={day(d.stats.p85)} note={t('a safe promise to a client')} />
                  <Stat label={t('From request to done')} value={day(d.stats.leadMedian)} note={t('for half of them')} />
                </div>
              </section>
              <section class="panel">
                <Figure
                  title={t('Days for each item')}
                  series={[
                    { name: t('A finished item'), color: 'var(--c1)' },
                    { name: t('Average of the last 10'), color: 'var(--c2)', line: true },
                  ]}
                  table={{
                    head: [t('Item'), t('Finished on'), t('Days of work'), t('Days since it was asked for')],
                    rows: [...d.dots].reverse().map((x) => [`${x.key} ${x.summary}`, fmtDay(x.day), num(x.cycle), num(x.lead)]),
                  }}
                >
                  <Dots
                    dots={d.dots.map((x) => ({ ...x, v: x.cycle }))}
                    line="rolling"
                    refs={[
                      { y: d.stats.median, label: t('Half: {n} days', { n: num(d.stats.median) }) },
                      { y: d.stats.p85, label: t('85%: {n} days', { n: num(d.stats.p85) }) },
                    ]}
                    onPick={(x) => openItem(x.key)}
                    label={title}
                  />
                </Figure>
              </section>
              <section class="panel">
                <Figure
                  title={t('Where the days go')}
                  about={t('Average days that an item spends in each step before it is done.')}
                  table={{ head: [t('Status'), t('Days'), t('Items')], rows: d.inStatus.map((s) => [s.name, num(s.days, 2), s.items]) }}
                >
                  <Bars
                    rows={d.inStatus.map((s) => ({
                      key: s.id,
                      label: <span class="cut">{s.name}</span>,
                      parts: [{ v: s.days, color: s.cat === 'todo' ? 'var(--b-todo)' : 'var(--c1)', name: s.name }],
                      value: day(s.days),
                    }))}
                  />
                </Figure>
              </section>
            </>
          )
        }
      </Wait>
    </>
  );
}
const bucketName = (by, d) =>
  by === 'month' ? fmtMonth(d, 'short') : by === 'week' ? t('Week of {day}', { day: fmtDay(d) }) : fmtDay(d, true);
export function CreatedChart({ d, title, about, h, end }) {
  const series = [
    { name: t('Finished'), color: 'var(--c1)' },
    { name: t('Created'), color: 'var(--c2)' },
  ];
  return (
    <Figure
      title={title}
      about={about}
      end={end}
      series={series}
      table={{ head: [t('When'), t('Finished'), t('Created')], rows: d.rows.map((r) => [bucketName(d.by, r.day), r.resolved, r.created]) }}
    >
      <Columns
        h={h}
        series={series}
        rows={d.rows.map((r) => ({
          label: d.by === 'month' ? fmtMonth(r.day, 'short') : fmtDay(r.day),
          sub: bucketName(d.by, r.day),
          vs: [r.resolved, r.created],
        }))}
        label={title}
      />
    </Figure>
  );
}
function Created({ p, title, about }) {
  const [from, span] = useSpan('created', 91),
    [d, e, again] = useGet(`/projects/${p.id}/reports/created?from=${from}`);
  return (
    <>
      <Head title={title} about={about}>
        {span}
      </Head>
      <Wait d={d} e={e} again={again}>
        {() => {
          const c = d.rows.reduce((a, r) => a + r.created, 0),
            z = d.rows.reduce((a, r) => a + r.resolved, 0);
          return (
            <>
              <section class="panel">
                <div class="stats">
                  <Stat label={t('Created')} value={num(c)} />
                  <Stat label={t('Finished')} value={num(z)} />
                  <Stat
                    label={c > z ? t('The list grew by') : t('The list shrank by')}
                    value={num(Math.abs(c - z))}
                    tone={c > z ? 'warn' : 'ok'}
                    icon={c > z ? 'trending-up' : 'trending-down'}
                  />
                </div>
              </section>
              <section class="panel">
                <CreatedChart d={d} title={d.by === 'month' ? t('Each month') : d.by === 'week' ? t('Each week') : t('Each day')} />
              </section>
            </>
          );
        }}
      </Wait>
    </>
  );
}
function Age({ p, title, about }) {
  const [from, span] = useSpan('age', 91),
    [d, e, again] = useGet(`/projects/${p.id}/reports/age?from=${from}`);
  const xs = d?.rows.map((r) => r.day);
  return (
    <>
      <Head title={title} about={about}>
        {span}
      </Head>
      <Wait d={d} e={e} again={again}>
        {() => (
          <>
            <div class="cols2">
              <section class="panel">
                <Figure title={t('Open items')} table={{ head: [t('Day'), t('Open')], rows: d.rows.map((r) => [fmtDay(r.day), r.open]) }}>
                  <Trend
                    h={220}
                    xs={xs}
                    series={[{ name: t('Open items'), color: 'var(--c1)', ys: d.rows.map((r) => r.open), area: true }]}
                    label={t('Open items')}
                  />
                </Figure>
              </section>
              <section class="panel">
                <Figure
                  title={t('Their average age in days')}
                  table={{ head: [t('Day'), t('Days')], rows: d.rows.map((r) => [fmtDay(r.day), r.age]) }}
                >
                  <Trend
                    h={220}
                    xs={xs}
                    series={[{ name: t('Average age in days'), color: 'var(--c1)', ys: d.rows.map((r) => r.age), area: true }]}
                    label={t('Their average age in days')}
                  />
                </Figure>
              </section>
            </div>
            <section class="panel">
              <h3>{t('Waiting the longest')}</h3>
              <Rows list={d.oldest} end={(i) => <b>{plural(i.days, 'day', 'days')}</b>} />
            </section>
          </>
        )}
      </Wait>
    </>
  );
}

// ---- planning
const nearest = (xs, d) => xs.find((x) => x >= d) || xs.at(-1);
/** Progress and where it leads: days so far, then on to the expected end. */
export function Forecast({ d, h = 300, title }) {
  const f = fmtFor(d.unit);
  const v = useMemo(() => {
    const xs = d.rows.map((r) => r.day),
      gap = xs.length > 1 ? Math.max(1, daysBetween(xs.at(-2), xs.at(-1))) : 1,
      far = [d.left > 0 && d.forecast?.late, d.date].filter(Boolean).sort().at(-1);
    const room = Math.max(10, Math.round(xs.length * 0.7));
    const ahead =
      far && far > xs.at(-1)
        ? Array.from({ length: Math.min(room, Math.ceil(daysBetween(xs.at(-1), far) / gap) + 1) }, (_, i) =>
            addDays(xs.at(-1), gap * (i + 1)),
          )
        : [];
    const all = [...xs, ...ahead],
      n = xs.length - 1,
      likely = d.left > 0 && d.forecast?.likely;
    const pace = likely
      ? all.map((x, i) =>
          i < n ? null : Math.min(d.total, d.done + ((d.total - d.done) * daysBetween(xs[n], x)) / Math.max(1, daysBetween(xs[n], likely))),
        )
      : null;
    return { all, pace, scope: all.map((_, i) => d.rows[Math.min(i, n)].scope), done: all.map((_, i) => d.rows[i]?.done) };
  }, [d]);
  const series = [
    { name: t('Finished'), color: 'var(--c1)', ys: v.done, area: true },
    { name: t('All of it'), color: 'var(--ink2)', ys: v.scope },
    v.pace && { name: t('At this pace'), color: 'var(--c1)', ys: v.pace, dash: true },
  ].filter(Boolean);
  const marks = [
    { day: nearest(v.all, today()), label: t('Today') },
    d.date &&
      d.date <= v.all.at(-1) &&
      d.date >= v.all[0] && { day: nearest(v.all, d.date), label: t('Due {day}', { day: fmtDay(d.date) }) },
  ].filter(Boolean);
  if (marks[1] && Math.abs(v.all.indexOf(marks[0].day) - v.all.indexOf(marks[1].day)) < v.all.length * 0.14) marks.shift();
  return (
    <Figure
      title={title}
      series={series}
      table={{ head: [t('Day'), t('Finished'), t('All of it')], rows: d.rows.map((r) => [fmtDay(r.day), f(r.done), f(r.scope)]) }}
    >
      <Trend h={h} xs={v.all} series={series} fmt={f} marks={marks} label={title} />
    </Figure>
  );
}
function Progress({ d, what }) {
  const f = fmtFor(d.unit),
    un = d.unit === 'items' ? t('items') : unitName(d.unit),
    fc = d.forecast,
    late = d.date && fc?.likely && d.left > 0 && fc.likely > d.date;
  if (!d.items.length)
    return (
      <Empty
        icon="package-open"
        title={what === 'epic' ? t('Nothing is under this epic yet') : t('Nothing is planned for this release yet')}
      />
    );
  return (
    <>
      <section class="panel">
        <div class="stats">
          <Stat
            label={t('Finished')}
            value={`${Math.round((d.done / Math.max(d.total, 0.01)) * 100)}%`}
            note={t('{a} of {b} {unit}', { a: f(d.done), b: f(d.total), unit: un })}
          />
          <Stat label={t('Left')} value={f(d.left)} note={un} />
          {d.left > 0 ? (
            <Stat
              label={t('Likely end')}
              value={fc ? fmtDay(fc.likely) || t('Far away') : t('Not known yet')}
              note={
                fc?.early && fc.late
                  ? t('between {a} and {b}', { a: fmtDay(fc.early), b: fmtDay(fc.late) })
                  : fc
                    ? undefined
                    : t('Nothing was finished lately')
              }
              tone={late ? 'bad' : undefined}
              icon={late ? 'triangle-alert' : undefined}
            />
          ) : (
            <Stat label={t('Likely end')} value={t('All done')} tone="ok" icon="circle-check" />
          )}
          <Stat
            label={t('Due date')}
            value={d.date ? fmtDay(d.date) : t('None')}
            note={
              late
                ? t('{n} days late at this pace', { n: daysBetween(d.date, fc.likely) })
                : d.date && d.left > 0 && fc?.likely
                  ? t('It will make it')
                  : undefined
            }
          />
        </div>
      </section>
      <section class="panel">
        <Forecast d={d} title={t('Progress and where it leads')} />
        {d.noEstimate > 0 && (
          <Note tone="warn" icon="ruler">
            {t('{n} items have no estimate, so it may take longer.', { n: d.noEstimate })}
          </Note>
        )}
      </section>
      <Fold open title={t('Still to finish')} n={d.items.filter((i) => i.cat !== 'done').length}>
        <Rows list={d.items.filter((i) => i.cat !== 'done')} unit={d.unit} />
      </Fold>
      <Fold title={t('Finished')} n={d.items.filter((i) => i.cat === 'done').length}>
        <Rows list={d.items.filter((i) => i.cat === 'done')} unit={d.unit} />
      </Fold>
    </>
  );
}
function EpicReport({ p, title, about }) {
  const { ready } = useProjectItems(p.id),
    q = use(() => Number(S.route.q.epic)),
    opts = use(() => epicOpts(p).map((o) => o.id)),
    all = epicOpts(p),
    id = opts.includes(q)
      ? q
      : (
          all.find((o) => {
            const i = S.items.get(o.id);
            return cat(i) === 'prog';
          }) || all[0]
        )?.id;
  const [d, e, again] = useGet(id && `/reports/progress?epic=${id}`);
  return (
    <>
      <Head title={title} about={about}>
        {id && <Pick value={id} options={all} search onChange={(v) => setQ({ epic: v })} label={t('Epic')} />}
      </Head>
      {!ready ? (
        <Bones n={6} />
      ) : !id ? (
        <Empty icon="zap" title={t('This project has no epics yet')} />
      ) : (
        <Wait d={d} e={e} again={again}>
          {() => <Progress d={d} what="epic" />}
        </Wait>
      )}
    </>
  );
}
function ReleaseReport({ p, title, about }) {
  const q = use(() => Number(S.route.q.release)),
    l = p.releases.filter((r) => r.status !== 'archived'),
    id = (l.find((r) => r.id === q) || l.find((r) => r.status === 'open') || l[0])?.id;
  const [d, e, again] = useGet(id && `/reports/progress?release=${id}`);
  return (
    <>
      <Head title={title} about={about}>
        {id && <Pick value={id} options={releaseOpts(p)} onChange={(v) => setQ({ release: v })} label={t('Release')} />}
      </Head>
      {!id ? (
        <Empty icon="package" title={t('This project has no releases yet')}>
          <a class="btn" href={`#/p/${p.key}/releases`}>
            {t('Plan a release')}
          </a>
        </Empty>
      ) : (
        <Wait d={d} e={e} again={again}>
          {() => <Progress d={d} what="release" />}
        </Wait>
      )}
    </>
  );
}
function Workload({ p, title, about }) {
  const [d, e, again] = useGet(`/projects/${p.id}/reports/workload`),
    hasSprint = p.sprints.some((s) => s.state === 'active'),
    [only, setOnly] = useState(hasSprint);
  return (
    <>
      <Head title={title} about={about}>
        {hasSprint && (
          <Seg
            value={only}
            options={[
              { id: true, label: t('This sprint') },
              { id: false, label: t('All open work') },
            ]}
            onChange={setOnly}
          />
        )}
      </Head>
      <Wait d={d} e={e} again={again}>
        {() => {
          const size = (r) => (only ? r.sprintSize : r.size) || 0,
            rows = d.rows.filter((r) => !only || r.sprint).sort((a, b) => size(b) - size(a)),
            avg = rows.filter((r) => r.userId).reduce((a, r) => a + size(r), 0) / Math.max(1, rows.filter((r) => r.userId).length);
          return !rows.length ? (
            <Empty icon="users" title={t('No open work')} />
          ) : (
            <section class="panel">
              <Figure
                title={t('Open work for each person ({unit})', { unit: unitName(d.unit) })}
                table={{
                  head: [t('Person'), t('Items'), unitName(d.unit), t('Late')],
                  rows: rows.map((r) => [
                    user(r.userId)?.name || t('Nobody'),
                    only ? r.sprint : r.items,
                    fmtSizeOf(size(r), d.unit),
                    r.late,
                  ]),
                }}
              >
                <Bars
                  refs={avg ? [{ y: avg, label: 'avg' }] : []}
                  rows={rows.map((r) => ({
                    key: r.userId ?? 0,
                    label: <Person id={r.userId} />,
                    parts: [{ v: size(r), color: r.userId && size(r) > avg * 1.35 ? 'var(--c2)' : 'var(--c1)', name: unitName(d.unit) }],
                    value: (
                      <>
                        {fmtSizeOf(size(r), d.unit)} <small>{plural(only ? r.sprint : r.items, 'item', 'items')}</small>
                      </>
                    ),
                    on: () =>
                      go(
                        `/search?jql=${encodeURIComponent(`project = ${p.key} AND ${r.userId ? `assignee = "${user(r.userId)?.name}"` : 'assignee is EMPTY'} AND statusCategory != Done${only ? ' AND sprint in openSprints()' : ''}`)}`,
                      ),
                  }))}
                />
                <p class="help">{t('The dashed line is the average. People far above it are in orange.')}</p>
              </Figure>
            </section>
          );
        }}
      </Wait>
    </>
  );
}

// ---- time
function Time({ p, title, about }) {
  const [from, span] = useSpan('time', 28),
    [d, e, again] = useGet(`/projects/${p.id}/reports/time?from=${from}`),
    [by, setBy] = useState('person');
  return (
    <>
      <Head title={title} about={about}>
        <Seg
          value={by}
          options={[
            { id: 'person', label: t('People') },
            { id: 'item', label: t('Items') },
          ]}
          onChange={setBy}
        />
        {span}
      </Head>
      <Wait d={d} e={e} again={again}>
        {() => {
          const sum = (l) => l.reduce((a, r) => a + r.minutes, 0),
            total = sum(d.rows);
          if (!total)
            return (
              <Empty
                icon="clock"
                title={t('No time was written in these days')}
                text={t('Open an item and write the time you spent on it, or use the timer.')}
              />
            );
          const weeks = d.days.length > 31;
          const cols = weeks ? uniq(d.days.map((x) => addDays(x, -((dow(x) - (S.settings.weekStart ?? 0) + 7) % 7)))) : d.days;
          const key = (x) => (weeks ? addDays(x, -((dow(x) - (S.settings.weekStart ?? 0) + 7) % 7)) : x);
          const m = new Map(cols.map((c) => [c, 0]));
          for (const r of d.rows) m.set(key(r.day), (m.get(key(r.day)) || 0) + r.minutes);
          return (
            <>
              <section class="panel">
                <div class="stats">
                  <Stat label={t('Time spent')} value={fmtMin(total)} />
                  <Stat label={t('People')} value={num(uniq(d.rows.map((r) => r.userId)).length)} />
                  <Stat label={t('Items')} value={num(uniq(d.rows.map((r) => r.itemId)).length)} />
                </div>
              </section>
              <section class="panel">
                <Figure
                  title={weeks ? t('Hours each week') : t('Hours each day')}
                  table={{ head: [t('When'), t('Hours')], rows: cols.map((c) => [fmtDay(c), num(m.get(c) / 60)]) }}
                >
                  <Columns
                    h={230}
                    series={[{ name: t('Hours'), color: 'var(--c1)' }]}
                    rows={cols.map((c) => ({
                      label: fmtDay(c),
                      sub: weeks ? t('Week of {day}', { day: fmtDay(c) }) : fmtDay(c, true),
                      vs: [Math.round(m.get(c) / 6) / 10],
                    }))}
                    label={title}
                  />
                </Figure>
              </section>
              <Sheet rows={d.rows} days={d.days.slice(-14)} by={by} />
            </>
          );
        }}
      </Wait>
    </>
  );
}
function Estimates({ p, title, about }) {
  const [d, e, again] = useGet(`/projects/${p.id}/reports/time?from=${today()}`);
  return (
    <>
      <Head title={title} about={about} />
      <Wait d={d} e={e} again={again}>
        {() => {
          const l = d.estimates.filter((i) => i.estimate && i.spent),
            fin = l.filter((i) => cat({ statusId: i.statusId }) === 'done'),
            ratio = fin.length ? fin.reduce((a, i) => a + i.spent, 0) / fin.reduce((a, i) => a + i.estimate, 0) : null;
          if (!d.estimates.length) return <Empty icon="scale" title={t('No item has a time estimate or time spent yet')} />;
          const max = Math.max(...d.estimates.map((i) => Math.max(i.estimate || 0, i.spent || 0)));
          return (
            <>
              {ratio && (
                <section class="panel">
                  <div class="stats">
                    <Stat
                      label={t('Finished work took')}
                      value={t('{n} times its estimate', { n: num(ratio, 2) })}
                      tone={ratio > 1.25 ? 'warn' : undefined}
                      note={t('from {n} items that have both', { n: fin.length })}
                    />
                    {ratio > 1.1 && (
                      <Stat
                        label={t('A good rule')}
                        value={t('Add {n}%', { n: Math.round((ratio - 1) * 100) })}
                        note={t('to new estimates')}
                      />
                    )}
                  </div>
                </section>
              )}
              <section class="panel">
                <table class="tbl">
                  <thead>
                    <tr>
                      <th>{t('Item')}</th>
                      <th />
                      <th>{t('Status')}</th>
                      <th class="n">{t('Estimate')}</th>
                      <th class="n">{t('Spent')}</th>
                      <th style={{ width: '24%' }} />
                    </tr>
                  </thead>
                  <tbody>
                    {d.estimates.map((i) => {
                      const over = i.estimate && i.spent > i.estimate;
                      return (
                        <tr key={i.id} class="act" onClick={() => openItem(i.key)}>
                          <td class="nowrap">
                            <span class="rowkey key">
                              <TypeIcon id={i.typeId} />
                              {i.key}
                            </span>
                          </td>
                          <td class="su">
                            <span class="cut" dir="auto">
                              {i.summary}
                            </span>
                          </td>
                          <td>
                            <Status id={i.statusId} />
                          </td>
                          <td class="n nowrap">{i.estimate ? fmtMin(i.estimate) : '–'}</td>
                          <td class={cx('n nowrap', over && 'bad-ink')}>{i.spent ? fmtMin(i.spent) : '–'}</td>
                          <td>
                            <span
                              class="twin"
                              data-tip={over ? t('{n} over the estimate', { n: fmtMin(i.spent - i.estimate) }) : undefined}
                            >
                              <i style={{ width: `${((i.estimate || 0) / max) * 100}%`, background: 'var(--b-todo)' }} />
                              <i style={{ width: `${((i.spent || 0) / max) * 100}%`, background: over ? 'var(--s-crit)' : 'var(--c1)' }} />
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
            </>
          );
        }}
      </Wait>
    </>
  );
}

// ---- counting
export const byOpts = (p) =>
  [
    ['status', T('Status')],
    ['type', T('Type')],
    ['assignee', T('Assignee')],
    ['priority', T('Priority')],
    ['epic', T('Epic')],
    ['sprint', T('Sprint')],
    ['release', T('Release')],
    ['component', T('Component')],
    ['label', T('Label')],
    ['team', T('Team')],
    ['reporter', T('Reporter')],
    ['category', T('Kind of status')],
    ['resolution', T('How it ended')],
    ...(p ? [] : [['project', T('Project')]]),
  ]
    .map(([id, l]) => ({ id, label: t(l) }))
    .concat(
      [...S.fields, ...(p?.fields || [])]
        .filter((f) => ['select', 'yes', 'text', 'user', 'multi'].includes(f.kind))
        .map((f) => ({ id: `field:${f.id}`, label: f.name, group: t('Your fields') })),
    );
const CATS = { todo: T('To do'), prog: T('In progress'), done: T('Done') };
const q = (s) => `"${String(s).replace(/"/g, '\\"')}"`;
/** The search that shows what is behind one bar. */
export function behind(field, r, scope) {
  const f =
    { category: 'statusCategory', label: 'labels', release: 'fixVersion', epic: 'parent' }[field] ||
    (field.startsWith('field:') ? q(S.idx.fields.get(Number(field.slice(6)))?.name) : field);
  const v =
    r.name === null
      ? `${f} is EMPTY`
      : field === 'epic'
        ? `${f} = ${String(r.name).split(' ')[0]}`
        : field === 'category'
          ? `${f} = ${{ todo: '"To Do"', prog: '"In Progress"', done: 'Done' }[r.name]}`
          : `${f} = ${q(r.name)}`;
  return `/search?jql=${encodeURIComponent([scope, v].filter(Boolean).join(' AND '))}`;
}
export const barName = (field, r) =>
  r.name === null
    ? { assignee: t('Nobody'), sprint: t('Backlog'), epic: t('No epic'), resolution: t('Not finished') }[field] || t('None')
    : field === 'category'
      ? t(CATS[r.name])
      : field === 'priority'
        ? t(r.name)
        : r.name;
export function Breakdown({ rows, field, by = 'n', scope, max = 14 }) {
  const l =
    rows.length > max
      ? [
          ...rows.slice(0, max - 1),
          {
            name: '\0',
            key: '\0',
            n: rows.slice(max - 1).reduce((a, r) => a + r.n, 0),
            points: rows.slice(max - 1).reduce((a, r) => a + r.points, 0),
          },
        ]
      : rows;
  const color = (r) => (r.cat ? { todo: 'var(--b-todo)', prog: 'var(--c1)', done: 'var(--b-done)' }[r.cat] : 'var(--c1)');
  return (
    <Bars
      rows={l.map((r) => ({
        key: r.key ?? 'none',
        label:
          r.name === '\0' ? (
            t('Everything else')
          ) : field === 'assignee' || field === 'reporter' ? (
            <Person id={r.key} />
          ) : (
            <span class="cut" dir="auto">
              {barName(field, r)}
            </span>
          ),
        parts: [{ v: r[by], color: color(r), name: r.name === '\0' ? t('Everything else') : barName(field, r) }],
        on: r.name === '\0' ? undefined : () => go(behind(field, r, scope)),
      }))}
    />
  );
}
const SCOPES = (p) => [
  { id: 'open', label: t('Open items'), jql: 'statusCategory != Done' },
  { id: 'all', label: t('Everything'), jql: '' },
  ...(p.sprints.some((s) => s.state === 'active') ? [{ id: 'sprint', label: t('This sprint'), jql: 'sprint in openSprints()' }] : []),
  { id: 'month', label: t('Finished in 30 days'), jql: 'resolved >= -30d' },
  ...use(() => S.filters).map((f) => ({
    id: `f${f.id}`,
    label: f.name,
    jql: f.jql.replace(/\s+order\s+by[\s\S]*$/i, ''),
    group: t('Saved filters'),
  })),
];
function CountBy({ p, title, about }) {
  const [f, setF] = useLocal(`by.${p.id}`, 'status'),
    [by, setBy] = useLocal('bywhat', 'n'),
    scopes = SCOPES(p),
    [sc, setSc] = useState('open'),
    s = scopes.find((x) => x.id === sc) || scopes[0],
    [d, e, again] = useGet(`/projects/${p.id}/reports/breakdown?field=${encodeURIComponent(f)}&jql=${encodeURIComponent(s.jql)}`);
  const scope = [`project = ${p.key}`, s.jql && `(${s.jql})`].filter(Boolean).join(' AND ');
  return (
    <>
      <Head title={title} about={about}>
        <Pick value={f} options={byOpts(p)} onChange={setF} label={t('Count by')} icon="chart-bar" />
        <Pick value={s.id} options={scopes} onChange={setSc} label={t('Which items')} icon="list-filter" />
        <Seg
          value={by}
          options={[
            { id: 'n', label: t('Items') },
            { id: 'points', label: t('Points') },
          ]}
          onChange={setBy}
        />
      </Head>
      <Wait d={d} e={e} again={again}>
        {() =>
          !d.rows.length ? (
            <Empty icon="chart-bar" title={t('Nothing to count here')} />
          ) : (
            <section class="panel">
              <Figure
                title={t('{n} items', { n: num(d.total) })}
                about={t('Click a bar to see the items behind it.')}
                table={{
                  head: [byOpts(p).find((o) => o.id === f)?.label, t('Items'), t('Points')],
                  rows: d.rows.map((r) => [barName(f, r), num(r.n), num(r.points)]),
                }}
              >
                <Breakdown
                  rows={by === 'n' ? d.rows : [...d.rows].sort((a, b) => b.points - a.points)}
                  field={f}
                  by={by}
                  scope={scope}
                  max={24}
                />
              </Figure>
            </section>
          )
        }
      </Wait>
    </>
  );
}
function TwoWay({ p, title, about }) {
  const [r, setR] = useLocal(`tr.${p.id}`, 'assignee'),
    [c, setC] = useLocal(`tc.${p.id}`, 'status'),
    scopes = SCOPES(p),
    [sc, setSc] = useState('open'),
    s = scopes.find((x) => x.id === sc) || scopes[0],
    [d, e, again] = useGet(
      `/reports/table?rows=${encodeURIComponent(r)}&cols=${encodeURIComponent(c)}&jql=${encodeURIComponent([`project = ${p.key}`, s.jql && `(${s.jql})`].filter(Boolean).join(' AND '))}`,
    );
  const scope = [`project = ${p.key}`, s.jql && `(${s.jql})`].filter(Boolean).join(' AND ');
  return (
    <>
      <Head title={title} about={about}>
        <Pick value={r} options={byOpts(p)} onChange={setR} label={t('Rows')} icon="rows-3" />
        <Ib
          n="arrow-left-right"
          label={t('Swap rows and columns')}
          onClick={() => {
            setR(c);
            setC(r);
          }}
        />
        <Pick value={c} options={byOpts(p)} onChange={setC} label={t('Columns')} icon="columns-3" />
        <Pick value={s.id} options={scopes} onChange={setSc} label={t('Which items')} icon="list-filter" />
      </Head>
      <Wait d={d} e={e} again={again}>
        {() =>
          !d.rows.length ? (
            <Empty icon="table-2" title={t('Nothing to count here')} />
          ) : (
            <section class="panel" style={{ overflow: 'auto' }}>
              <Heat d={d} r={r} c={c} scope={scope} />
            </section>
          )
        }
      </Wait>
    </>
  );
}
/** A table whose cells get darker as the numbers grow. */
export function Heat({ d, r, c, scope }) {
  const top = Math.max(...d.rows.flatMap((x) => x.n), 1);
  return (
    <table class="heat">
      <thead>
        <tr>
          <th />
          {d.cols.map((x, i) => (
            <th key={i} class="n">
              {barName(c, x)}
            </th>
          ))}
          <th class="n">{t('Total')}</th>
        </tr>
      </thead>
      <tbody>
        {d.rows.map((x, i) => (
          <tr key={i}>
            <th>{barName(r, x)}</th>
            {x.n.map((n, k) => (
              <td
                key={k}
                style={
                  n ? { background: `color-mix(in srgb,var(--c1) ${8 + (n / top) * 46}%,var(--panel))` } : { background: 'var(--sub)' }
                }
              >
                {n ? (
                  <button type="button" onClick={() => go(behind(c, d.cols[k], decodeURIComponent(behind(r, x, scope).slice(12))))}>
                    {num(n)}
                  </button>
                ) : (
                  ''
                )}
              </td>
            ))}
            <td>
              <b>{num(x.total)}</b>
            </td>
          </tr>
        ))}
        <tr>
          <th class="mut">{t('Total')}</th>
          {d.cols.map((x, i) => (
            <td key={i}>
              <b>{num(x.total)}</b>
            </td>
          ))}
          <td>
            <b>{num(d.rows.reduce((a, x) => a + x.total, 0))}</b>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

// ---- code
const hours = (h) => (h == null ? '–' : h >= 48 ? `${num(h / 24)} ${t('days')}` : `${num(h)} ${t('hours')}`);
function Delivery({ p, title, about }) {
  const [from, span] = useSpan('delivery', 91),
    [d, e, again] = useGet(`/projects/${p.id}/reports/delivery?from=${from}`);
  const two = [
      { name: t('First review'), color: 'var(--c2)' },
      { name: t('Merged'), color: 'var(--c1)' },
    ],
    ship = [
      { name: t('Worked'), color: 'var(--s-good)' },
      { name: t('Failed'), color: 'var(--s-crit)' },
    ];
  const lab = (r) => ({ label: fmtDay(r.week), sub: t('Week of {day}', { day: fmtDay(r.week) }) });
  return (
    <>
      <Head title={title} about={about}>
        {span}
      </Head>
      <Wait d={d} e={e} again={again}>
        {() =>
          !d.stats.merged && !d.stats.deploys ? (
            <Empty
              icon="git-pull-request"
              title={t('No code is linked yet')}
              text={t('Connect a GitHub repository and this fills itself from the pull requests and deployments.')}
            >
              <a class="btn" href={`#/p/${p.key}/dev`}>
                {t('Development')}
              </a>
            </Empty>
          ) : (
            <>
              <section class="panel">
                <div class="stats">
                  <Stat label={t('Pull requests merged')} value={num(d.stats.merged)} />
                  <Stat label={t('Wait for the first review')} value={hours(d.stats.review)} note={t('half are faster')} />
                  <Stat label={t('Opened to merged')} value={hours(d.stats.merge)} note={t('half are faster')} />
                  <Stat label={t('Deployments a week')} value={num(d.stats.perWeek)} />
                  <Stat
                    label={t('Deployments that failed')}
                    value={d.stats.failRate == null ? '–' : `${d.stats.failRate}%`}
                    tone={d.stats.failRate > 15 ? 'bad' : undefined}
                  />
                </div>
              </section>
              <section class="panel">
                <Figure
                  title={t('Hours that pull requests wait')}
                  series={two}
                  table={{
                    head: [t('Week'), t('First review'), t('Merged')],
                    rows: d.rows.map((r) => [fmtDay(r.week), num(r.review), num(r.merge)]),
                  }}
                >
                  <Columns
                    h={260}
                    series={two}
                    rows={d.rows.map((r) => ({ ...lab(r), vs: [r.review, r.merge] }))}
                    label={t('Hours that pull requests wait')}
                  />
                </Figure>
              </section>
              <section class="panel">
                <Figure
                  title={t('Deployments to production')}
                  series={ship}
                  table={{ head: [t('Week'), t('Worked'), t('Failed')], rows: d.rows.map((r) => [fmtDay(r.week), r.ok, r.failed]) }}
                >
                  <Columns
                    h={220}
                    stacked
                    series={ship}
                    rows={d.rows.map((r) => ({ ...lab(r), vs: [r.ok, r.failed] }))}
                    label={t('Deployments to production')}
                  />
                </Figure>
              </section>
              {d.slow.length > 0 && (
                <section class="panel">
                  <h3>{t('Open now, oldest first')}</h3>
                  <table class="tbl">
                    <tbody>
                      {d.slow.map((x) => (
                        <tr key={x.ref}>
                          <td class="nowrap">
                            <a href={x.url} target="_blank" rel="noreferrer">
                              #{x.ref}
                            </a>
                          </td>
                          <td class="su">
                            <span class="cut">{x.title}</span>
                          </td>
                          <td class="mut nowrap">{x.author}</td>
                          <td class="n nowrap">{hours(x.hours)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}
            </>
          )
        }
      </Wait>
    </>
  );
}
const PAGES = {
  burndown: Burndown,
  sprint: SprintReport,
  velocity: Velocity,
  flow: Flow,
  cycle: Cycle,
  created: Created,
  age: Age,
  epic: EpicReport,
  release: ReleaseReport,
  workload: Workload,
  time: Time,
  estimates: Estimates,
  breakdown: CountBy,
  table: TwoWay,
  delivery: Delivery,
};
export { Hours as TimePage };
