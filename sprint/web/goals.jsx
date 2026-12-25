// Goals of the company: where each one stands, what moves it, and what its owner says about it.
import { useMemo, useState } from 'preact/hooks';
import { S, ago, api, attempt, cx, fmtDay, go, num, openItem, plural, t, today, useGet, user } from './lib.js';
import {
  Area,
  Avatar,
  Bar,
  Bones,
  Btn,
  Check,
  DatePick,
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
  confirm,
  show,
  userOpt,
} from './ui.jsx';
import { TypeIcon, people } from './bits.jsx';
import { FindItem } from './find.jsx';
import { Figure, Trend } from './charts.jsx';
import { errText } from './errors.js';
import { daysBetween } from '../shared/dates.js';

export const GOAL = {
  on: ['done', 'trending-up', 'On track'],
  risk: ['warn', 'eye', 'At risk'],
  off: ['bad', 'triangle-alert', 'Off track'],
  done: ['info', 'flag', 'Reached'],
};
export const GoalState = ({ s }) => (
  <Pill tone={GOAL[s][0]} icon={GOAL[s][1]}>
    {t(GOAL[s][2])}
  </Pill>
);
const COLOR = { on: 'var(--s-good)', risk: 'var(--s-warn)', off: 'var(--s-crit)', done: 'var(--c1)' };
const mine = (g) => g.ownerId === S.me.id || S.admin;
const Meter = ({ g, h = 8 }) => (
  <span class="gmeter" style={{ height: h }}>
    <i style={{ width: `${g.progress}%`, background: COLOR[g.status] }} />
  </span>
);
const reach = (g) =>
  g.measure === 'number'
    ? t('{a} of {b}', { a: num(g.current || 0), b: `${num(g.target || 0)}${g.unit === '%' ? '' : ' '}${g.unit || ''}`.trim() })
    : null;

export function Goals({ id }) {
  const [d, err, again] = useGet('/goals');
  if (err)
    return (
      <div class="page">
        <Oops e={err} again={again} />
      </div>
    );
  if (!d)
    return (
      <div class="page">
        <Bones n={7} h={44} />
      </div>
    );
  const g = id && d.find((x) => x.id === Number(id));
  return g ? <One key={g.id} g={g} all={d} again={again} /> : <List d={d} again={again} />;
}

function List({ d, again }) {
  const [who, setWho] = useState('all'),
    [old, setOld] = useState(false),
    live = d.filter((g) => (old ? g.archived : !g.archived)),
    pass = (g) => who === 'all' || g.ownerId === S.me.id;
  const tree = useMemo(() => {
      const out = [],
        add = (p, k) => {
          for (const g of live.filter((x) => (live.some((y) => y.id === x.parentId) ? x.parentId : null) === p)) {
            out.push([g, k]);
            add(g.id, k + 1);
          }
        };
      add(null, 0);
      return out;
    }, [d, old]),
    l = who === 'all' ? tree : live.filter(pass).map((g) => [g, 0]),
    n = Object.keys(GOAL)
      .map((k) => [k, live.filter((g) => pass(g) && g.status === k).length])
      .filter((x) => x[1]);
  return (
    <div class="page">
      <header class="phead">
        <div>
          <h1>{t('Goals')}</h1>
          <p>{t('What the company wants to reach, and the work that moves it.')}</p>
        </div>
        <span class="sp" />
        {d.some((g) => g.archived) && <Check on={old} onChange={setOld} label={t('Archived')} />}
        <Seg
          value={who}
          onChange={setWho}
          label={t('Whose goals')}
          options={[
            { id: 'all', label: t('Everyone') },
            { id: 'me', label: t('Mine') },
          ]}
        />
        {S.me.role !== 'guest' && (
          <Btn kind="hot" icon="plus" onClick={() => edit(null, d, again)}>
            {t('New goal')}
          </Btn>
        )}
      </header>
      {!l.length ? (
        <Empty
          icon="goal"
          title={who === 'me' ? t('You own no goal') : t('No goals yet')}
          text={t('Write one thing to reach this quarter, then link the epics that lead to it.')}
        >
          {S.me.role !== 'guest' && (
            <Btn kind="hot" icon="plus" onClick={() => edit(null, d, again)}>
              {t('New goal')}
            </Btn>
          )}
        </Empty>
      ) : (
        <>
          <section class="gsum">
            <span class="stepbar">
              {n.map(([k, x]) => (
                <i key={k} style={{ flexGrow: x, background: COLOR[k] }} />
              ))}
            </span>
            <ul>
              {n.map(([k, x]) => (
                <li key={k}>
                  <i style={{ background: COLOR[k] }} />
                  <b>{num(x)}</b>
                  {t(GOAL[k][2])}
                </li>
              ))}
            </ul>
          </section>
          <div class="rlist">
            {l.map(([g, k]) => (
              <a key={g.id} class="rrow goal" href={`#/goals/${g.id}`} style={{ '--k': k }}>
                <span class="rmain">
                  <b>
                    {k > 0 && <Icon n="corner-down-right" s={15} />}
                    <span class="cut" dir="auto">
                      {g.name}
                    </span>
                  </b>
                  {g.updates[0] ? (
                    <small class="mut cut">
                      {ago(g.updates[0].at)}: <bdi>{g.updates[0].body}</bdi>
                    </small>
                  ) : (
                    <small class="mut">{t('No update yet')}</small>
                  )}
                </span>
                <GoalState s={g.status} />
                <span class="gprog">
                  <Meter g={g} />
                  <small class="mut">
                    {reach(g) ||
                      (g.items.length
                        ? plural(g.items.length, 'item', 'items')
                        : g.subs
                          ? plural(g.subs, 'goal under it', 'goals under it')
                          : t('Nothing linked yet'))}
                  </small>
                </span>
                <b class="pct">{num(g.progress)}%</b>
                <span class={cx('nowrap', 'gdue', g.due && g.due < today() && g.status !== 'done' ? 'bad-ink' : 'mut')}>
                  {g.due ? fmtDay(g.due) : t('No date')}
                </span>
                <Avatar id={g.ownerId} size={28} />
              </a>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
const edit = (g, d, again) =>
  show((done) => (
    <Form
      g={g}
      d={d}
      done={(id) => {
        done();
        if (id) {
          again();
          if (!g?.id) go(`/goals/${id}`);
        }
      }}
    />
  ));
function Form({ g, d, done }) {
  const [v, set] = useState({
      name: '',
      description: '',
      ownerId: S.me.id,
      teamId: null,
      parentId: null,
      start: null,
      due: null,
      measure: 'items',
      current: 0,
      target: '',
      unit: '',
      ...g,
    }),
    [err, setErr] = useState(null),
    put = (k) => (x) => {
      set((o) => ({ ...o, [k]: x }));
      setErr(null);
    };
  const under = new Set([g?.id]);
  for (let n = -1; n !== under.size;) {
    n = under.size;
    for (const x of d) if (under.has(x.parentId)) under.add(x.id);
  }
  const send = async () => {
    const { items, updates, progress, subs, id, ...b } = v;
    try {
      const r = await (g?.id ? api.patch(`/goals/${g.id}`, b) : api.post('/goals', b));
      done(r.id || g.id);
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Dialog
      title={g?.id ? t('Edit goal') : t('New goal')}
      width={600}
      onClose={() => done()}
      foot={
        <>
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn kind="hot" disabled={!v.name.trim() || (v.measure === 'number' && !Number(v.target))} onClick={send}>
            {g?.id ? t('Save') : t('Create')}
          </Btn>
        </>
      }
    >
      <Row label={t('What do we want to reach?')} need err={err && errText(err, t)}>
        <Input
          autofocus
          value={v.name}
          onInput={put('name')}
          maxLength={160}
          placeholder={t('For example: 60 clinics use reminders')}
          dir="auto"
        />
      </Row>
      <Row label={t('Why it matters')}>
        <Area rows={2} value={v.description} onInput={put('description')} dir="auto" />
      </Row>
      <Row label={t('How it is measured')}>
        <div class="choice3 two_" role="radiogroup" aria-label={t('How it is measured')}>
          {[
            ['items', 'list-checks', t('By the work'), t('Moves on its own as the linked items and goals are finished.')],
            ['number', 'gauge', t('By a number'), t('Clinics, minutes, percent. You write the new value in each update.')],
          ].map(([id, icon, l, about]) => (
            <button
              type="button"
              role="radio"
              key={id}
              aria-checked={v.measure === id}
              class={cx(v.measure === id && 'on')}
              onClick={() => put('measure')(id)}
            >
              <Icon n={icon} s={19} />
              <b>{l}</b>
              <small>{about}</small>
            </button>
          ))}
        </div>
      </Row>
      {v.measure === 'number' && (
        <div class="three">
          <Row label={t('Today')}>
            <Input type="number" step="any" value={v.current} onInput={put('current')} />
          </Row>
          <Row label={t('Target')} need>
            <Input type="number" step="any" value={v.target} onInput={put('target')} />
          </Row>
          <Row label={t('Of what')}>
            <Input value={v.unit} onInput={put('unit')} maxLength={20} placeholder={t('clinics')} dir="auto" />
          </Row>
        </div>
      )}
      <div class="two">
        <Row label={t('Owner')}>
          <Pick
            search
            value={v.ownerId}
            options={people()
              .filter((u) => u.role !== 'guest')
              .map((u) => userOpt(u.id))}
            onChange={put('ownerId')}
          />
        </Row>
        <Row label={t('Until')}>
          <DatePick value={v.due} onChange={put('due')} />
        </Row>
        <Row label={t('Team')}>
          <Pick
            clear
            value={v.teamId}
            options={S.teams.map((x) => ({ id: x.id, label: x.name }))}
            onChange={(x) => put('teamId')(x || null)}
            placeholder={t('No team')}
          />
        </Row>
        <Row label={t('Part of')}>
          <Pick
            clear
            search
            value={v.parentId}
            options={d.filter((x) => !x.archived && !under.has(x.id)).map((x) => ({ id: x.id, label: x.name }))}
            onChange={(x) => put('parentId')(x || null)}
            placeholder={t('No other goal')}
          />
        </Row>
      </div>
    </Dialog>
  );
}

function One({ g, all, again }) {
  const can = mine(g),
    subs = all.filter((x) => x.parentId === g.id && !x.archived),
    up = all.find((x) => x.id === g.parentId),
    put = (row, said) =>
      attempt(async () => {
        await api.patch(`/goals/${g.id}`, row);
        again();
      }, said),
    link = async (i, on) => {
      await attempt(() => api.post(`/items/${i.key}/goals`, { goalId: g.id, on }));
      again();
    };
  const marks = [...g.updates].reverse().filter((u) => u.progress != null),
    left = g.due ? daysBetween(today(), g.due) : null;
  const drop = async () => {
    if (
      (await confirm(t('Delete this goal?'), t('The linked items stay. Goals under it move one level up.'), t('Delete'), { bad: true })) &&
      (await attempt(() => api.del(`/goals/${g.id}`)))
    ) {
      again();
      go('/goals');
    }
  };
  return (
    <div class="page">
      <nav class="bc" aria-label={t('Where you are')}>
        <a href="#/goals">{t('Goals')}</a>
        {up && (
          <>
            <Icon n="chevron-right" s={13} />
            <a href={`#/goals/${up.id}`} class="cut">
              {up.name}
            </a>
          </>
        )}
      </nav>
      <header class="phead goalh">
        <h1 dir="auto">{g.name}</h1>
        <GoalState s={g.status} />
        <span class="sp" />
        {can && (
          <>
            <Btn icon="pencil" onClick={() => edit(g, all, again)}>
              {t('Edit')}
            </Btn>
            <Menu
              align="end"
              button={(b) => <Ib n="ellipsis" label={t('More')} {...b} />}
              items={[
                { icon: 'plus', label: t('Add a goal under it'), onClick: () => edit({ parentId: g.id, teamId: g.teamId }, all, again) },
                {
                  icon: g.archived ? 'archive-restore' : 'archive',
                  label: g.archived ? t('Bring it back') : t('Archive'),
                  onClick: () => put({ archived: !g.archived }),
                },
                { icon: 'trash-2', label: t('Delete'), bad: true, onClick: drop },
              ]}
            />
          </>
        )}
      </header>
      <div class="relcols">
        <div class="stackwide">
          <section class="panel ghero">
            <div class="gbig">
              <b>{num(g.progress)}%</b>
              <span>{reach(g) || t('of the linked work is finished')}</span>
            </div>
            <Meter g={g} h={12} />
            {g.description && <p dir="auto">{g.description}</p>}
            {marks.length > 1 && (
              <Figure title={t('Progress so far')}>
                <Trend
                  xs={marks.map((u) => fmtDay(u.at.slice(0, 10)))}
                  series={[{ name: t('Progress'), color: 'var(--c1)', ys: marks.map((u) => u.progress), area: true }]}
                  h={180}
                  fmt={(x) => `${num(x)}%`}
                  label={t('Progress so far')}
                />
              </Figure>
            )}
          </section>
          <section class="panel">
            <header>
              <h3>{t('Updates')}</h3>
            </header>
            {can && <Say g={g} again={again} />}
            {g.updates.length ? (
              <div class="recent gups">
                {g.updates.map((u) => (
                  <div key={u.id}>
                    <Avatar id={u.userId} size={30} />
                    <div class="grow">
                      <p>
                        <b>{user(u.userId)?.name}</b> <GoalState s={u.status} />{' '}
                        {u.progress != null && <span class="mut">{num(u.progress)}%</span>}
                      </p>
                      <p class="gsay" dir="auto">
                        {u.body}
                      </p>
                      <small class="mut">{ago(u.at)}</small>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              !can && <p class="mut">{t('No update yet')}</p>
            )}
          </section>
        </div>
        <div class="stackwide">
          {(g.measure === 'items' || g.items.length > 0) && (
            <section class="panel">
              <header>
                <h3>{t('Linked work')}</h3>
                <span class="sp" />
                {S.me.role !== 'guest' && (
                  <FindItem
                    many
                    button={(b) => (
                      <Btn small icon="plus" {...b}>
                        {t('Link@do')}
                      </Btn>
                    )}
                    skip={g.items.map((i) => i.id)}
                    onPick={(i) => link(i, true)}
                  />
                )}
              </header>
              {g.items.length ? (
                <div class="gitems">
                  {g.items.map((i) => (
                    <div key={i.id}>
                      <TypeIcon id={i.typeId} />
                      <button type="button" class="cut" dir="auto" onClick={() => openItem(i.key)} data-tip={i.key}>
                        {i.summary}
                      </button>
                      {i.kids > 0 ? (
                        <Bar done={i.kidsDone} n={i.kids} h={6} />
                      ) : (
                        <span class={cx('pill', i.cat)}>{{ todo: t('To do'), prog: t('In progress'), done: t('Done') }[i.cat]}</span>
                      )}
                      <Ib n="x" s={14} label={t('Remove {key}', { key: i.key })} onClick={() => link(i, false)} />
                    </div>
                  ))}
                </div>
              ) : (
                <p class="mut">{t('Link the epics or items that lead to it, and the progress moves on its own.')}</p>
              )}
            </section>
          )}
          {(subs.length > 0 || can) && (
            <section class="panel">
              <header>
                <h3>{t('Goals under it')}</h3>
                <span class="sp" />
                {can && (
                  <Btn small icon="plus" onClick={() => edit({ parentId: g.id, teamId: g.teamId }, all, again)}>
                    {t('Add')}
                  </Btn>
                )}
              </header>
              {subs.length ? (
                <div class="gitems">
                  {subs.map((x) => (
                    <div key={x.id}>
                      <i class="dot" style={{ background: COLOR[x.status] }} />
                      <a class="cut" href={`#/goals/${x.id}`} dir="auto">
                        {x.name}
                      </a>
                      <Meter g={x} h={6} />
                      <b class="pct">{num(x.progress)}%</b>
                    </div>
                  ))}
                </div>
              ) : (
                <p class="mut">{t('Split a big goal into smaller ones with their own owners.')}</p>
              )}
            </section>
          )}
          <section class="panel gfacts">
            <h3>{t('Details')}</h3>
            <dl>
              <dt>{t('Owner')}</dt>
              <dd>
                <Person id={g.ownerId} />
              </dd>
              <dt>{t('Team')}</dt>
              <dd>{S.teams.find((x) => x.id === g.teamId)?.name || <span class="mut">{t('No team')}</span>}</dd>
              <dt>{t('Until')}</dt>
              <dd>
                {g.due ? (
                  <>
                    {fmtDay(g.due)}{' '}
                    <small class={left < 0 && g.status !== 'done' ? 'bad-ink' : 'mut'}>
                      {left < 0 ? t('{n} late', { n: plural(-left, 'day', 'days') }) : t('{n} left', { n: plural(left, 'day', 'days') })}
                    </small>
                  </>
                ) : (
                  <span class="mut">{t('No date')}</span>
                )}
              </dd>
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
function Say({ g, again }) {
  const [open, setOpen] = useState(false),
    [v, set] = useState({ status: g.status, body: '', current: g.current ?? '' }),
    [busy, setBusy] = useState(false);
  if (!open)
    return (
      <button type="button" class="saybox" onClick={() => setOpen(true)}>
        <Avatar id={S.me.id} size={28} />
        {t('How is it going? Write a short update.')}
      </button>
    );
  const send = async () => {
    setBusy(true);
    const ok = await attempt(
      () =>
        api.post(`/goals/${g.id}/updates`, { status: v.status, body: v.body, ...(g.measure === 'number' ? { current: v.current } : {}) }),
      t('Update sent'),
    );
    setBusy(false);
    if (ok) {
      setOpen(false);
      set({ ...v, body: '' });
      again();
    }
  };
  return (
    <form
      class="sayform"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <Seg
        value={v.status}
        onChange={(status) => set({ ...v, status })}
        label={t('Where it stands')}
        options={Object.entries(GOAL).map(([id, x]) => ({ id, label: t(x[2]), icon: x[1] }))}
      />
      {g.measure === 'number' && (
        <label class="flex">
          {t('Now at')}
          <Input type="number" step="any" class="short" value={v.current} onInput={(current) => set({ ...v, current })} />
          <span class="mut">{t('of {n}', { n: `${num(g.target)} ${g.unit || ''}` })}</span>
        </label>
      )}
      <Area
        autofocus
        rows={3}
        value={v.body}
        onInput={(body) => set({ ...v, body })}
        placeholder={t('What moved, what is in the way, what happens next')}
        dir="auto"
      />
      <div class="flex">
        <Btn kind="hot" type="submit" busy={busy} disabled={!v.body.trim()}>
          {t('Send update')}
        </Btn>
        <Btn kind="quiet" onClick={() => setOpen(false)}>
          {t('Cancel')}
        </Btn>
      </div>
    </form>
  );
}
