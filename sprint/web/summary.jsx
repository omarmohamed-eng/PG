// The first page of a project: will the sprint make it, what waits for a person, and who carries how much.
import { useMemo, useRef } from 'preact/hooks';
import {
  appName,
  S,
  ago,
  cat,
  commas,
  cx,
  dots,
  fmtDay,
  go,
  itemByKey,
  num,
  openItem,
  plural,
  st,
  t,
  today,
  ty,
  use,
  useChanges,
  useGet,
  useProjectItems,
  user,
} from './lib.js';
import { Avatar, Bar, Bones, Btn, Drop, Empty, Icon, Oops, Person, PickList, Pill, hue } from './ui.jsx';
import { PointsPick, fmtSizeOf, save, sizeOf, unitName, unitOf, userOpts } from './bits.jsx';
import { Change } from './item.jsx';
import { Zig } from './zig.jsx';
import { Bars, Stat, stepColors } from './charts.jsx';
import { completeSprint, startSprint } from './board.jsx';
import { addDays, daysBetween } from '../shared/dates.js';
import { firstName } from '../shared/names.js';

const RISK = { ok: ['done', 'circle-check'], watch: ['warn', 'eye'], late: ['bad', 'triangle-alert'] };
export function Summary({ p }) {
  const { items, ready, err } = useProjectItems(p.id),
    [d, e, again] = useGet(`/projects/${p.id}/reports/room`),
    tm = useRef();
  useChanges(
    (i) => S.items.get(i)?.projectId === p.id,
    () => {
      clearTimeout(tm.current);
      tm.current = setTimeout(again, 900);
    },
  );
  if (e || err) return <Oops e={e || err} again={again} />;
  if (!d || !ready)
    return (
      <div class="mt">
        <Bones n={9} h={34} />
      </div>
    );
  const s = d.sprint,
    open = items.filter((i) => ty(i.typeId)?.level === 0),
    inIt = s
      ? open.filter((i) => i.sprintId === s.id)
      : open.filter((i) => cat(i) !== 'done' || (i.resolvedAt && i.resolvedAt > addDays(today(), -14)));
  if (!items.length)
    return (
      <Empty
        icon="rocket"
        title={t('This project is empty')}
        text={t('Create the first item, or bring your items in from Jira or a file.')}
      >
        <a class="btn hot" href={`#/p/${p.key}/${p.kind === 'scrum' ? 'backlog' : 'board'}`}>
          {t('Start adding work')}
        </a>
      </Empty>
    );
  return (
    <div class="room">
      {s ? <SprintHero p={p} d={d} s={s} /> : <FlowHero p={p} items={open} />}
      <StepStrip p={p} items={inIt} unit={d.unit} />
      <div class="roomcols">
        <Needs p={p} d={d} />
        <Load p={p} d={d} items={inIt} />
      </div>
      <div class="roomcols">
        <Epics p={p} items={items} />
        <div class="stackwide">
          <Ahead p={p} items={items} />
          <Recent p={p} />
        </div>
      </div>
    </div>
  );
}

function SprintHero({ p, d, s }) {
  const u = d.unit,
    f = (n) => fmtSizeOf(n, u),
    un = (n) => unitName(u, n),
    left = Math.round((s.total - s.done) * 10) / 10,
    risky = s.reach == null ? null : Math.round(Math.max(0, s.total - s.reach) * 10) / 10,
    will = s.reach == null ? null : Math.round((s.reach - s.done) * 10) / 10;
  const marks = useMemo(() => {
    let was = 0;
    return s.series
      .filter((x) => x.done !== undefined)
      .map((x) => {
        const n = Math.round((x.done - was) * 10) / 10;
        was = x.done;
        return { day: x.day, n };
      })
      .filter((x) => x.n > 0)
      .map((x) => ({ day: x.day, label: `+${f(x.n)}` }));
  }, [s]);
  const head =
    left <= 0
      ? t('Everything in this sprint is finished')
      : s.over
        ? t('{n} {unit} are left, and the sprint is over', { n: f(left), unit: un(left) })
        : t('{n} {unit} left in {days}', { n: f(left), unit: un(left), days: plural(s.left, 'working day', 'working days') });
  const say =
    left <= 0
      ? t('You can close it, or bring in the next items.')
      : s.over
        ? t('Close it and choose where the open items go.')
        : risky == null
          ? t('After one finished sprint, this will say whether the rest will fit.')
          : risky < 0.5
            ? t('At the usual speed of the team, all of it will be finished.')
            : t('At the usual speed of the team, about {a} of them will be finished, so {b} are at risk.', {
                a: f(u === 'time' ? will : Math.round(left) - Math.round(risky)),
                b: f(u === 'time' ? risky : Math.round(risky)),
              });
  return (
    <section class="hero">
      <header>
        <b>{s.name}</b>
        {s.goal && (
          <span class="cut" dir="auto">
            {s.goal}
          </span>
        )}
        {s.risk && left > 0 && !s.over && (
          <Pill tone={RISK[s.risk][0]} icon={RISK[s.risk][1]}>
            {{ ok: t('On its way'), watch: t('Needs watching'), late: t('Will not fit') }[s.risk]}
          </Pill>
        )}
        <span class="sp" />
        {p.can.sprint && (s.over || left <= 0) ? (
          <Btn kind="hot" onClick={() => completeSprint(p, S.idx.sprints.get(s.id))}>
            {t('Complete sprint')}
          </Btn>
        ) : (
          <a class="link" href={`#/p/${p.key}/reports/burndown`}>
            {t('Burndown')}
          </a>
        )}
      </header>
      <div class="big">
        <div>
          <h2>{head}</h2>
          <p>{say}</p>
        </div>
        <div class="stats">
          <Stat
            label={t('Finished')}
            value={
              <>
                {f(s.done)} <small class="of">{t('of {n}', { n: f(s.total) })}</small>
              </>
            }
          />
          <Stat label={t('Came in later')} value={num(s.added)} />
          {d.velocity != null && <Stat label={t('Average of 3 sprints')} value={f(d.velocity)} />}
        </div>
      </div>
      <Zig big start={s.start} end={s.end} w={1100} marks={marks} />
    </section>
  );
}
function FlowHero({ p, items }) {
  const since = addDays(today(), -14),
    prog = items.filter((i) => cat(i) === 'prog'),
    done = items.filter((i) => cat(i) === 'done' && i.resolvedAt && i.resolvedAt.slice(0, 10) >= since),
    came = items.filter((i) => i.createdAt.slice(0, 10) >= since),
    next = p.sprints.filter((x) => x.state === 'future')[0];
  const [c] = useGet(`/projects/${p.id}/reports/cycle?from=${addDays(today(), -60)}`);
  return (
    <section class="hero">
      <header>
        <b>{p.kind === 'scrum' ? t('No sprint is running') : t('The last two weeks')}</b>
        <span class="sp" />
        {p.kind === 'scrum' && p.can.sprint && next ? (
          <Btn kind="hot" onClick={() => startSprint(p, next)}>
            {t('Start {name}', { name: next.name })}
          </Btn>
        ) : p.kind === 'scrum' ? (
          <a class="btn" href={`#/p/${p.key}/backlog`}>
            {t('Plan a sprint')}
          </a>
        ) : (
          <a class="link" href={`#/p/${p.key}/reports/flow`}>
            {t('Cumulative flow')}
          </a>
        )}
      </header>
      <div class="big">
        <div>
          <h2>{t('{n} being worked on now', { n: plural(prog.length, 'item', 'items') })}</h2>
          <p>
            {done.length
              ? came.length > done.length
                ? t('{a} were finished and {b} came in, so the list grew by {c}.', {
                    a: num(done.length),
                    b: num(came.length),
                    c: num(came.length - done.length),
                  })
                : t('{a} were finished and {b} came in.', { a: num(done.length), b: num(came.length) })
              : t('Nothing was finished in two weeks.')}
          </p>
        </div>
        <div class="stats">
          <Stat label={t('Finished')} value={num(done.length)} />
          <Stat label={t('Came in')} value={num(came.length)} />
          {c?.stats.median != null && <Stat label={t('Half take less than')} value={plural(c.stats.median, 'day', 'days')} />}
        </div>
      </div>
    </section>
  );
}
/** How the work is spread over the steps, as one bar with its numbers. */
function StepStrip({ p, items, unit }) {
  const list = p.statuses
      .map((s) => {
        const l = items.filter((i) => i.statusId === s.id);
        return {
          ...s,
          n: l.length,
          size: l.reduce((a, i) => a + sizeOf(i, unitOf(p)), 0),
          days:
            l.length && s.cat === 'prog'
              ? l.reduce((a, i) => a + Math.max(0, (Date.now() - Date.parse(i.statusAt)) / 864e5), 0) / l.length
              : null,
        };
      })
      .filter((x) => x.n),
    c = stepColors(list),
    all = items.length;
  if (!all) return null;
  return (
    <section class="panel strip">
      <span class="stepbar">
        {list.map((s, i) => (
          <i key={s.id} style={{ flexGrow: s.n, background: c[i] }} data-tip={`${s.name}: ${plural(s.n, 'item', 'items')}`} />
        ))}
      </span>
      <ul>
        {list.map((s, i) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() =>
                go(
                  `/search?jql=${encodeURIComponent(`project = ${p.key} AND status = "${s.name}"${p.kind === 'scrum' ? ' AND sprint in openSprints()' : ''}`)}`,
                )
              }
            >
              <i style={{ background: c[i] }} />
              <b>{num(s.n)}</b>
              <span>
                {s.name}
                <small>
                  {dots(
                    s.size && `${fmtSizeOf(s.size, unit)} ${unitName(unit, s.size)}`,
                    s.days && t('{n} days on average', { n: num(s.days) }),
                  )}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const ICONS = {
  approval: ['stamp', 'purple'],
  blocked: ['ban', 'bad'],
  flagged: ['flag', 'bad'],
  review: ['git-pull-request', 'purple'],
  stuck: ['hourglass', 'warn'],
  nobody: ['user-round-x', 'info'],
  estimate: ['ruler', 'info'],
  heavy: ['scale', 'warn'],
};
function Needs({ p, d }) {
  const move = useMemo(() => balance(d, p), [d]),
    n = d.needsTotal + (move ? 1 : 0);
  return (
    <section class="panel needs">
      <header>
        <h3>{t('Waiting for someone')}</h3>
        {n > 0 && <span class="count">{n}</span>}
      </header>
      {!n ? (
        <Empty
          small
          icon="circle-check-big"
          title={t('Nothing is stuck')}
          text={t('Blocked items, late reviews and approvals show up here.')}
        />
      ) : (
        <>
          {move && (
            <Need
              icon="heavy"
              title={t('{a} carries {x} {unit}, and {b} carries {y}', {
                a: user(move.from).name,
                b: user(move.to).name,
                x: num(move.fromLoad),
                y: num(move.toLoad),
                unit: unitName(d.unit, move.fromLoad),
              })}
              text={t('{key} is not started: {name}', { key: move.item.key, name: move.item.summary })}
              act={
                <Btn small onClick={() => save(move.item, { assigneeId: move.to })}>
                  {t('Give it to {name}', { name: firstName(user(move.to).name) })}
                </Btn>
              }
            />
          )}
          {d.needs.map((x) => (
            <One key={x.id} x={x} p={p} />
          ))}
          {d.needsTotal > d.needs.length && (
            <a class="link morelink" href={`#/p/${p.key}/board`}>
              {t('{n} more on the board', { n: d.needsTotal - d.needs.length })}
            </a>
          )}
        </>
      )}
    </section>
  );
}
const Need = ({ icon, title, text, act, onOpen }) => (
  <div class="need">
    <span class={cx('tile', ICONS[icon][1])}>
      <Icon n={ICONS[icon][0]} s={18} />
    </span>
    <div class="grow">
      {onOpen ? (
        <button type="button" class="nt cut" dir="auto" onClick={onOpen}>
          {title}
        </button>
      ) : (
        <b class="nt">{title}</b>
      )}
      <small>{text}</small>
    </div>
    {act}
  </div>
);
function One({ x, p }) {
  const i = use(() => S.items.get(x.id)),
    who = user(x.assigneeId)?.name,
    open = () => openItem(x.key);
  const other = x.why === 'blocked' && itemByKey(x.x[0]);
  const say = {
    approval: () =>
      t('{key} waits for approval from {who}', { key: x.key, who: commas((x.x || []).map((u) => user(u)?.name)) || t('somebody') }),
    blocked: () =>
      other?.assigneeId
        ? t('{key} waits for {other}, which is with {who}', { key: x.key, other: x.x[0], who: user(other.assigneeId)?.name })
        : t('{key} waits for {other}', { key: x.key, other: commas(x.x) }),
    flagged: () => (who ? t('{key} with {who} is flagged as stuck', { key: x.key, who }) : t('{key} is flagged as stuck', { key: x.key })),
    review: () => t('The pull request of {key} has waited {n} for a review', { key: x.key, n: plural(Math.max(1, x.x), 'day', 'days') }),
    stuck: () => t('{key} has been in {step} for {n}', { key: x.key, step: st(i?.statusId)?.name || '', n: plural(x.x, 'day', 'days') }),
    nobody: () => t('{key} is in the sprint but nobody has taken it', { key: x.key }),
    estimate: () => t('{key} has no estimate', { key: x.key }),
  }[x.why]();
  const act =
    x.why === 'nobody' && i && p.can.assign ? (
      <Drop
        align="end"
        button={(b) => (
          <Btn small icon="user-round-plus" {...b}>
            {t('Assign')}
          </Btn>
        )}
      >
        {(close) => (
          <PickList search options={userOpts(p.id, false)} value={null} close={close} onChange={(v) => save(i, { assigneeId: v })} />
        )}
      </Drop>
    ) : x.why === 'estimate' && i && p.can.edit ? (
      <PointsPick i={i} />
    ) : x.why === 'blocked' ? (
      <Btn small onClick={() => openItem(x.x[0])}>
        {t('Open {key}', { key: x.x[0] })}
      </Btn>
    ) : x.why === 'review' && i?.pr ? (
      <a class="btn sm" href={i.pr.url} target="_blank" rel="noreferrer">
        {t('Open the review')}
      </a>
    ) : (
      <Btn small onClick={open}>
        {x.why === 'approval' && x.x?.includes(S.me.id) ? t('Decide') : t('Open@do')}
      </Btn>
    );
  return <Need icon={x.why} title={x.summary} text={say} act={act} onOpen={open} />;
}
/** One item that is not started and would fit better with somebody who has less to do. */
function balance(d, p) {
  if (!d.sprint || !p.can.assign || d.sprint.over) return null;
  const l = d.people.filter((x) => x.userId && user(x.userId)?.active).map((x) => ({ ...x, load: x.todo + x.prog }));
  if (l.length < 2) return null;
  const top = [...l].sort((a, b) => b.load - a.load)[0],
    low = [...l].sort((a, b) => a.load - b.load)[0],
    gap = top.load - low.load;
  if (gap < 5) return null;
  const item = [...S.items.values()]
    .filter(
      (i) =>
        i.sprintId === d.sprint.id &&
        i.assigneeId === top.userId &&
        cat(i) === 'todo' &&
        !i.blockedBy.length &&
        ty(i.typeId)?.level === 0 &&
        sizeOf(i, unitOf(p)) > 0 &&
        sizeOf(i, unitOf(p)) < gap,
    )
    .sort((a, b) => Math.abs(sizeOf(a, unitOf(p)) - gap / 2) - Math.abs(sizeOf(b, unitOf(p)) - gap / 2))[0];
  return item ? { from: top.userId, to: low.userId, fromLoad: top.load, toLoad: low.load, item } : null;
}
function Load({ p, d, items }) {
  const s = d.sprint,
    u = d.unit,
    people = s
      ? d.people
      : Object.values(
          items
            .filter((i) => cat(i) !== 'done')
            .reduce((m, i) => {
              const r = (m[i.assigneeId || 0] ||= { userId: i.assigneeId, todo: 0, prog: 0, done: 0 });
              r[cat(i)] += sizeOf(i, unitOf(p)) || 0;
              return m;
            }, {}),
        );
  const rows = people
    .map((x) => ({ ...x, left: Math.round((x.todo + x.prog) * 10) / 10 }))
    .filter((x) => x.left > 0)
    .sort((a, b) => (a.userId ? 0 : 1) - (b.userId ? 0 : 1) || b.left - a.left);
  const n = rows.filter((x) => x.userId).length,
    each = s?.pace && s.left && n ? Math.round(((s.pace * s.left) / n) * 10) / 10 : null,
    f = (x) => fmtSizeOf(x, u);
  return (
    <section class="panel">
      <header>
        <h3>{s ? t('What each person has left') : t('Open work for each person')}</h3>
      </header>
      {!rows.length ? (
        <Empty small icon="users" title={t('No open work with an estimate')} />
      ) : (
        <>
          <Bars
            refs={each ? [{ y: each, label: 'each' }] : []}
            h={14}
            rows={rows.map((x) => ({
              key: x.userId ?? 0,
              label: <Person id={x.userId} />,
              parts: [
                { v: x.prog, color: 'var(--c1)', name: t('In progress') },
                { v: x.todo, color: 'var(--b-todo)', name: t('To do') },
              ],
              value: f(x.left),
              on: () => go(`/p/${p.key}/board`),
            }))}
          />
          <ul class="legend mt">
            <li>
              <i style={{ background: 'var(--c1)' }} />
              {t('In progress')}
            </li>
            <li>
              <i style={{ background: 'var(--b-todo)' }} />
              {t('To do')}
            </li>
            {each && (
              <li>
                <svg width="3" height="13" aria-hidden="true">
                  <line x1="1.5" x2="1.5" y1="0" y2="13" stroke="var(--ink2)" stroke-width="1.5" stroke-dasharray="3 2" />
                </svg>
                {t('About {n}: what one person usually finishes in the days left', { n: f(each) })}
              </li>
            )}
          </ul>
        </>
      )}
    </section>
  );
}
function Epics({ p, items }) {
  const l = items
    .filter((i) => ty(i.typeId)?.level > 0 && cat(i) !== 'done' && i.kids?.n)
    .sort((a, b) => (cat(b) === 'prog') - (cat(a) === 'prog') || (a.due || '9').localeCompare(b.due || '9') || a.rank - b.rank)
    .slice(0, 7);
  return (
    <section class="panel">
      <header>
        <h3>{t('Epics')}</h3>
        <span class="sp" />
        <a class="link" href={`#/p/${p.key}/timeline`}>
          {t('Timeline')}
        </a>
      </header>
      {!l.length ? (
        <Empty small icon="zap" title={t('No epics are open')} text={t('An epic groups the items of one big goal.')} />
      ) : (
        <div class="eplist">
          {l.map((i) => {
            const k = i.kids,
              late = i.due && i.due < today();
            return (
              <button type="button" key={i.id} onClick={() => openItem(i.key)}>
                <i class="dot" style={{ background: hue(i.color) }} />
                <span class="cut" dir="auto">
                  {i.summary}
                </span>
                <span class={cx('nowrap', late ? 'bad-ink' : 'mut')}>{i.due ? fmtDay(i.due) : ''}</span>
                <Bar done={k.done} prog={k.prog} n={k.n} h={7} />
                <b>{Math.round((k.done / k.n) * 100)}%</b>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
function Ahead({ p, items }) {
  const l = p.releases
    .filter((r) => r.status === 'open')
    .sort((a, b) => (a.date || '9').localeCompare(b.date || '9'))
    .slice(0, 3);
  if (!l.length) return null;
  return (
    <section class="panel">
      <header>
        <h3>{t('Next releases')}</h3>
        <span class="sp" />
        <a class="link" href={`#/p/${p.key}/releases`}>
          {t('All releases')}
        </a>
      </header>
      <div class="eplist">
        {l.map((r) => {
          const x = items.filter((i) => i.releases.includes(r.id) && ty(i.typeId)?.level === 0),
            done = x.filter((i) => cat(i) === 'done').length,
            prog = x.filter((i) => cat(i) === 'prog').length,
            n = r.date && daysBetween(today(), r.date);
          return (
            <button type="button" key={r.id} onClick={() => go(`/p/${p.key}/reports/release?release=${r.id}`)}>
              <Icon n="package" s={16} />
              <span class="cut">{r.name}</span>
              <span class={cx('nowrap', n < 0 ? 'bad-ink' : 'mut')}>
                {r.date ? (n < 0 ? t('{n} days late', { n: -n }) : n === 0 ? t('Today') : t('in {n} days', { n })) : t('No date')}
              </span>
              <Bar done={done} prog={prog} n={x.length} h={7} />
              <b>{x.length ? Math.round((done / x.length) * 100) : 0}%</b>
            </button>
          );
        })}
      </div>
    </section>
  );
}
/** What people did lately, with changes of one item by one person in one line. */
export function Recent({ p, userId, limit = 30, n = 9, title }) {
  const [d, e, again] = useGet(`/activity?limit=${limit}${p ? `&projectId=${p.id}` : ''}${userId ? `&userId=${userId}` : ''}`),
    tm = useRef();
  useChanges(
    (i) => !p || S.items.get(i)?.projectId === p.id,
    () => {
      clearTimeout(tm.current);
      tm.current = setTimeout(again, 1500);
    },
  );
  if (e) return null;
  const out = [];
  for (const h of d || []) {
    const last = out.at(-1);
    if (last && last.key === h.key && last.userId === h.userId && h.field !== 'comment' && last.field !== 'comment') continue;
    out.push(h);
  }
  return (
    <section class="panel">
      <header>
        <h3>{title || t('What happened lately')}</h3>
      </header>
      {!d ? (
        <Bones n={4} h={22} />
      ) : !out.length ? (
        <Empty small icon="activity" title={t('Nothing happened yet')} />
      ) : (
        <div class="recent">
          {out.slice(0, n).map((h) => (
            <div key={h.id}>
              <Avatar id={h.userId} size={26} />
              <div class="grow">
                <p>
                  {h.field === 'comment' ? (
                    <>
                      <b>{user(h.userId)?.name || h.author || t('Somebody')}</b> {t('wrote on')}{' '}
                      <a
                        href={`#/i/${h.key}`}
                        onClick={(x) => {
                          x.preventDefault();
                          openItem(h.key);
                        }}
                      >
                        {h.key}
                      </a>{' '}
                      <q dir="auto">{h.b}</q>
                    </>
                  ) : (
                    <>
                      <b>{user(h.userId)?.name || appName()}</b> <Change h={h} />{' '}
                      <a
                        href={`#/i/${h.key}`}
                        onClick={(x) => {
                          x.preventDefault();
                          openItem(h.key);
                        }}
                      >
                        {h.key}
                      </a>
                    </>
                  )}
                </p>
                <small class="mut">{ago(h.at)}</small>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
