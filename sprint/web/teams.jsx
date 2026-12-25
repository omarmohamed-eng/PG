// Teams and people: who works with whom, what each one carries, and how much a team can take on.
import { useState } from 'preact/hooks';
import { S, T, api, attempt, cat, dots, finds, fmtMin, go, num, plural, reboot, t, today, use, useGet, user } from './lib.js';
import {
  Area,
  Avatar,
  Bones,
  Btn,
  Colors,
  Dialog,
  Empty,
  Faces,
  HUES,
  Ib,
  Icon,
  Input,
  Menu,
  Pick,
  Pill,
  Row,
  Seg,
  confirm,
  show,
  userOpt,
} from './ui.jsx';
import { TeamDot, people } from './bits.jsx';
import { useSearch } from './search.jsx';
import { MiniTable } from './table.jsx';
import { Recent } from './summary.jsx';
import { Bars, Stat } from './charts.jsx';
import { create } from './create.jsx';
import { errText } from './errors.js';
import { addDays } from '../shared/dates.js';
import { firstName } from '../shared/names.js';

const OPEN = 'statusCategory != Done AND archived = no',
  find = (jql) => `/search?jql=${encodeURIComponent(jql)}`,
  q = (s) => `"${s.replace(/["\\]/g, '\\$&')}"`;
const by = (d) => new Map((d?.rows || []).map((r) => [r.key, r]));
const count = (jql, field) => `/reports/breakdown?field=${field}&jql=${encodeURIComponent(jql)}`;
const mayEdit = (x) => S.admin || x.leadId === S.me.id,
  ROLE = { owner: T('Owner'), admin: T('Admin@role'), member: T('Member'), guest: T('Guest') };
export const roleName = (r) => t(ROLE[r]);

export function Teams({ id }) {
  const x = use(() => id && S.teams.find((y) => y.id === Number(id)));
  return x ? <Team key={x.id} x={x} /> : <All at="teams" />;
}
export function People({ id }) {
  const u = use(() => S.users.get(Number(id)));
  if (!id) return <All at="people" />;
  return u ? (
    <Profile key={u.id} u={u} />
  ) : (
    <div class="page">
      <Empty icon="user-round-search" title={t('There is no such person')}>
        <a class="btn" href="#/people">
          {t('Everyone')}
        </a>
      </Empty>
    </div>
  );
}

function All({ at }) {
  const teams = use(() => S.teams),
    everyone = use(() => [...S.users.values()].filter((u) => u.active).sort((a, b) => a.name.localeCompare(b.name))),
    [s, setS] = useState(''),
    [a] = useGet(count(OPEN, at === 'teams' ? 'team' : 'assignee')),
    [b] = useGet(count('statusCategory = "In Progress" AND archived = no', at === 'teams' ? 'team' : 'assignee')),
    open = by(a),
    prog = by(b),
    hit = (x) => !s || finds(`${x.name} ${x.title || ''}`, s);
  return (
    <div class="page">
      <header class="phead">
        <h1>{at === 'teams' ? t('Teams') : t('People')}</h1>
        <span class="sp" />
        <Seg
          value={at}
          onChange={(x) => go(`/${x}`)}
          label={t('What to show')}
          options={[
            { id: 'teams', label: t('Teams') },
            { id: 'people', label: t('People') },
          ]}
        />
        {S.admin &&
          (at === 'teams' ? (
            <Btn kind="hot" icon="plus" onClick={() => edit()}>
              {t('New team')}
            </Btn>
          ) : (
            <a class="btn hot" href="#/admin/people">
              <Icon n="user-round-plus" s={16} />
              {t('Invite people')}
            </a>
          ))}
      </header>
      {at === 'teams' ? (
        !teams.length ? (
          <Empty
            icon="users"
            title={t('No teams yet')}
            text={t('A team has people, a lead, and an amount of work it can finish in two weeks. Plans use that amount.')}
          >
            {S.admin && (
              <Btn kind="hot" icon="plus" onClick={() => edit()}>
                {t('New team')}
              </Btn>
            )}
          </Empty>
        ) : (
          <div class="cards teams_">
            {teams.map((x) => {
              const o = open.get(x.id),
                weeks = x.capacity && o?.points ? Math.round((o.points / x.capacity) * 2) : null;
              return (
                <a key={x.id} class="pcard" href={`#/teams/${x.id}`}>
                  <header>
                    <TeamDot x={x} s={30} />
                    <b class="cut" dir="auto">
                      {x.name}
                    </b>
                  </header>
                  <div class="flex">
                    <Faces ids={[x.leadId, ...x.members.filter((m) => m !== x.leadId)].filter(Boolean)} max={7} />
                    <span class="mut">
                      {x.leadId
                        ? t('{name} leads', { name: firstName(user(x.leadId)?.name) })
                        : plural(x.members.length, 'person', 'people')}
                    </span>
                  </div>
                  <div class="tnums">
                    <span>
                      <b>{num(o?.n || 0)}</b>
                      {t('open')}
                    </span>
                    <span>
                      <b>{num(prog.get(x.id)?.n || 0)}</b>
                      {t('in progress')}
                    </span>
                    <span>
                      <b>{num(x.capacity || 0)}</b>
                      {t('points in 2 weeks')}
                    </span>
                  </div>
                  <footer>
                    {weeks
                      ? t('About {n} of estimated work', { n: plural(weeks, 'week', 'weeks') })
                      : x.capacity
                        ? t('No estimated work')
                        : t('Capacity is not set')}
                  </footer>
                </a>
              );
            })}
          </div>
        )
      ) : (
        <>
          <div class="filters">
            <label class="find box wide">
              <Icon n="search" s={16} />
              <input
                value={s}
                onInput={(e) => setS(e.currentTarget.value)}
                placeholder={t('Search people')}
                aria-label={t('Search people')}
              />
            </label>
          </div>
          <div class="tablebox">
            <table class="tbl projs peop">
              <thead>
                <tr>
                  <th>{t('Name')}</th>
                  <th>{t('Teams')}</th>
                  <th class="n">{t('Open')}</th>
                  <th class="n">{t('In progress')}</th>
                  <th class="n">{t('Points')}</th>
                  <th>{t('Role')}</th>
                </tr>
              </thead>
              <tbody>
                {everyone.filter(hit).map((u) => (
                  <tr key={u.id} class="act" onClick={(e) => !e.target.closest('a') && go(`/people/${u.id}`)}>
                    <td class="su">
                      <a class="person" href={`#/people/${u.id}`}>
                        <Avatar u={u} size={32} tip={false} />
                        <span class="cut">
                          <b>{u.name}</b>
                          {u.title && <small>{u.title}</small>}
                        </span>
                      </a>
                    </td>
                    <td>
                      {teams
                        .filter((x) => x.members.includes(u.id))
                        .map((x) => (
                          <a key={x.id} class="tag_" href={`#/teams/${x.id}`}>
                            {x.name}
                          </a>
                        ))}
                    </td>
                    <td class="n">{num(open.get(u.id)?.n || 0)}</td>
                    <td class="n">{num(prog.get(u.id)?.n || 0)}</td>
                    <td class="n">{num(open.get(u.id)?.points || 0)}</td>
                    <td class="mut">{roleName(u.role)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

const edit = (x) => show((done) => <Form x={x} done={done} />);
function Form({ x, done }) {
  const [v, set] = useState({ name: '', description: '', leadId: null, capacity: 20, color: S.teams.length % 8, members: [], ...x }),
    [err, setErr] = useState(null),
    put = (k) => (y) => {
      set((o) => ({ ...o, [k]: y }));
      setErr(null);
    };
  const all = people().filter((u) => u.role !== 'guest');
  const send = async () => {
    try {
      const { id, ...b } = v;
      const r = await (x
        ? api.patch(`/teams/${x.id}`, { ...b, capacity: Number(b.capacity) || 0 })
        : api.post('/teams', { ...b, capacity: Number(b.capacity) || 0 }));
      await reboot();
      done(true);
      go(`/teams/${r.id}`);
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Dialog
      title={x ? t('Edit team') : t('New team')}
      width={520}
      onClose={() => done()}
      foot={
        <>
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn kind="hot" disabled={!v.name.trim()} onClick={send}>
            {x ? t('Save') : t('Create')}
          </Btn>
        </>
      }
    >
      <Row label={t('Name')} need err={err && errText(err, t)}>
        <Input autofocus value={v.name} onInput={put('name')} maxLength={60} dir="auto" />
      </Row>
      <Row label={t('People')}>
        <Pick
          multi
          search
          value={v.members}
          options={all.map((u) => userOpt(u.id))}
          onChange={(members) => put('members')(members)}
          placeholder={t('Choose people')}
        />
      </Row>
      <div class="two">
        <Row label={t('Lead')}>
          <Pick
            search
            clear
            value={v.leadId}
            options={all.map((u) => userOpt(u.id))}
            onChange={(y) => put('leadId')(y || null)}
            placeholder={t('Nobody')}
          />
        </Row>
        <Row label={t('Points it finishes in 2 weeks')} help={t('Plans use it to show when the team is full.')}>
          <Input type="number" min="0" value={v.capacity} onInput={put('capacity')} class="short" />
        </Row>
      </div>
      <Row label={t('What the team does')}>
        <Area rows={2} value={v.description} onInput={put('description')} dir="auto" />
      </Row>
      <Row label={t('Colour')}>
        <Colors value={v.color} list={HUES} onChange={put('color')} />
      </Row>
    </Dialog>
  );
}

function Team({ x }) {
  const may = mayEdit(x),
    jql = `team = ${q(x.name)} AND ${OPEN}`,
    [d] = useGet(count(jql, 'assignee')),
    [p] = useGet(count(`team = ${q(x.name)} AND statusCategory = "In Progress" AND archived = no`, 'assignee')),
    [pr] = useGet(count(jql, 'project')),
    [goals] = useGet(S.me.role === 'guest' ? null : '/goals'),
    now = useSearch(`team = ${q(x.name)} AND statusCategory = "In Progress" AND archived = no ORDER BY due, priority`, 12),
    prog = by(p),
    rows = (d?.rows || []).map((r) => ({ ...r, doing: prog.get(r.key)?.n || 0 })),
    size = (d?.rows || []).reduce((a, r) => a + r.points, 0),
    mine = (goals || []).filter((g) => g.teamId === x.id && !g.archived);
  const save = (members) =>
      attempt(async () => {
        await api.patch(`/teams/${x.id}`, { members });
        await reboot();
      }),
    drop = async () => {
      if (await confirm(t('Delete {name}?', { name: x.name }), t('Its people and items stay, without a team.'), t('Delete'), { bad: true }))
        attempt(async () => {
          await api.del(`/teams/${x.id}`);
          await reboot();
          go('/teams');
        });
    };
  return (
    <div class="page">
      <nav class="bc" aria-label={t('Where you are')}>
        <a href="#/teams">{t('Teams')}</a>
      </nav>
      <header class="phead">
        <TeamDot x={x} s={38} />
        <div>
          <h1 dir="auto">{x.name}</h1>
          {x.description && <p dir="auto">{x.description}</p>}
        </div>
        <span class="sp" />
        <a class="btn" href={`#${find(jql)}`}>
          <Icon n="list" s={16} />
          {t('All its work')}
        </a>
        {may && (
          <Btn icon="pencil" onClick={() => edit(x)}>
            {t('Edit')}
          </Btn>
        )}
        {S.admin && (
          <Menu
            align="end"
            button={(b) => <Ib n="ellipsis" label={t('More')} {...b} />}
            items={[{ icon: 'trash-2', label: t('Delete'), bad: true, onClick: drop }]}
          />
        )}
      </header>
      <div class="relcols">
        <div class="stackwide">
          <section class="panel">
            <div class="stats">
              <Stat label={t('Open items')} value={num(d?.total || 0)} />
              <Stat label={t('In progress')} value={num(p?.total || 0)} />
              <Stat label={t('Points left')} value={num(size)} />
              <Stat label={t('Points in 2 weeks')} value={num(x.capacity || 0)} />
              {x.capacity > 0 && size > 0 && (
                <Stat label={t('At this speed')} value={plural(Math.max(1, Math.round((size / x.capacity) * 2)), 'week', 'weeks')} />
              )}
            </div>
          </section>
          <section class="panel">
            <header>
              <h3>{t('Who carries what')}</h3>
            </header>
            {!d ? (
              <Bones n={3} />
            ) : !rows.length ? (
              <Empty small icon="inbox" title={t('No open work')} />
            ) : (
              <>
                <Bars
                  h={14}
                  rows={rows.map((r) => ({
                    key: r.key ?? 0,
                    label: (
                      <span class="person">
                        <Avatar id={r.key} size={22} tip={false} />
                        <span class="cut">{r.name || t('Nobody')}</span>
                      </span>
                    ),
                    parts: [
                      { v: r.doing, color: 'var(--c1)', name: t('In progress') },
                      { v: r.n - r.doing, color: 'var(--b-todo)', name: t('To do') },
                    ],
                    value: num(r.n),
                    on: () => go(find(`${jql} AND ${r.key ? `assignee = ${q(r.name)}` : 'assignee IS EMPTY'}`)),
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
                </ul>
              </>
            )}
          </section>
          <section class="panel">
            <header>
              <h3>{t('Being worked on now')}</h3>
            </header>
            {now.wait ? (
              <Bones n={4} />
            ) : now.items.length ? (
              <MiniTable items={now.items} cols={['key', 'summary', 'status', 'due', 'assignee']} />
            ) : (
              <Empty small icon="coffee" title={t('Nothing is in progress')} />
            )}
          </section>
        </div>
        <div class="stackwide">
          <section class="panel">
            <header>
              <h3>{t('People')}</h3>
              <span class="count">{num(x.members.length)}</span>
              <span class="sp" />
              {may && (
                <Pick
                  multi
                  small
                  search
                  show={() => (
                    <>
                      <Icon n="plus" s={15} />
                      {t('Add')}
                    </>
                  )}
                  label={t('Add people')}
                  value={x.members}
                  options={people()
                    .filter((u) => u.role !== 'guest')
                    .map((u) => userOpt(u.id))}
                  onChange={save}
                />
              )}
            </header>
            <div class="gitems">
              {x.members
                .map((id) => user(id))
                .filter(Boolean)
                .sort((a, b) => (b.id === x.leadId) - (a.id === x.leadId) || a.name.localeCompare(b.name))
                .map((u) => (
                  <div key={u.id}>
                    <Avatar u={u} size={28} tip={false} />
                    <a class="cut" href={`#/people/${u.id}`}>
                      {u.name}
                      {u.title && <small class="mut under">{u.title}</small>}
                    </a>
                    {u.id === x.leadId && <Pill tone="info">{t('Lead')}</Pill>}
                    {may && (
                      <Ib
                        n="x"
                        s={14}
                        label={t('Remove {name}', { name: u.name })}
                        onClick={() => save(x.members.filter((m) => m !== u.id))}
                      />
                    )}
                  </div>
                ))}
              {!x.members.length && <p class="mut">{t('Nobody is in the team yet.')}</p>}
            </div>
          </section>
          {(pr?.rows || []).length > 0 && (
            <section class="panel">
              <h3>{t('Projects')}</h3>
              <div class="gitems">
                {pr.rows.map((r) => {
                  const P = [...S.projects.values()].find((y) => y.name === r.name);
                  return (
                    P && (
                      <div key={P.id}>
                        <a class="cut" href={`#/p/${P.key}`}>
                          {P.name}
                        </a>
                        <span class="mut">{t('{n} open', { n: num(r.n) })}</span>
                      </div>
                    )
                  );
                })}
              </div>
            </section>
          )}
          {mine.length > 0 && (
            <section class="panel">
              <h3>{t('Goals')}</h3>
              <div class="gitems">
                {mine.map((g) => (
                  <div key={g.id}>
                    <a class="cut" href={`#/goals/${g.id}`} dir="auto">
                      {g.name}
                    </a>
                    <b class="pct">{num(g.progress)}%</b>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function Profile({ u }) {
  const me = u.id === S.me.id,
    who = `assignee = ${q(u.name)}`,
    a = useSearch(`${who} AND ${OPEN} ORDER BY due, priority`, 60),
    since = addDays(today(), -30),
    b = useSearch(`${who} AND resolved >= ${since} AND archived = no ORDER BY resolved DESC`, 8),
    [h] = useGet(`/reports/time?userId=${u.id}&from=${addDays(today(), -6)}&to=${today()}`),
    teams = use(() => S.teams.filter((x) => x.members.includes(u.id))),
    doing = a.items.filter((i) => cat(i) === 'prog'),
    next = a.items.filter((i) => cat(i) === 'todo'),
    late = a.items.filter((i) => i.due && i.due < today()).length,
    spent = (h?.rows || []).reduce((n, r) => n + r.minutes, 0);
  const Part = ({ title, l, wait, empty, cols }) => (
    <section class="panel">
      <header>
        <h3>{title}</h3>
      </header>
      {wait ? <Bones n={3} /> : l.length ? <MiniTable items={l} cols={cols} /> : <p class="mut">{empty}</p>}
    </section>
  );
  return (
    <div class="page">
      <nav class="bc" aria-label={t('Where you are')}>
        <a href="#/people">{t('People')}</a>
      </nav>
      <header class="phead who_">
        <Avatar u={u} size={64} tip={false} />
        <div>
          <h1>{u.name}</h1>
          <p>{dots(u.title, u.role === 'guest' && t('Guest'), !u.active && t('Not active'))}</p>
          {teams.length > 0 && (
            <div class="flex">
              {teams.map((x) => (
                <a key={x.id} class="tag_" href={`#/teams/${x.id}`}>
                  {x.name}
                </a>
              ))}
            </div>
          )}
        </div>
        <span class="sp" />
        {!me && u.active && S.me.role !== 'guest' && (
          <Btn icon="plus" onClick={() => create({ assigneeId: u.id })}>
            {t('Give an item')}
          </Btn>
        )}
        {me ? (
          <a class="btn" href="#/me">
            <Icon n="pencil" s={16} />
            {t('Edit profile')}
          </a>
        ) : (
          S.admin && (
            <a class="btn" href={`#/admin/people?u=${u.id}`}>
              <Icon n="settings-2" s={16} />
              {t('Manage')}
            </a>
          )
        )}
      </header>
      <div class="relcols">
        <div class="stackwide">
          <section class="panel">
            <div class="stats">
              <Stat label={t('In progress')} value={num(doing.length)} />
              <Stat label={t('Waiting')} value={num(next.length)} />
              <Stat label={t('Late')} value={num(late)} tone={late ? 'bad-ink' : undefined} />
              <Stat label={t('Finished in 30 days')} value={num(b.d?.total || 0)} />
              {spent > 0 && <Stat label={t('Hours in 7 days')} value={fmtMin(spent)} />}
            </div>
          </section>
          <Part
            title={t('Working on now')}
            l={doing}
            wait={a.wait}
            empty={t('Nothing is in progress')}
            cols={['key', 'summary', 'status', 'due']}
          />
          <Part
            title={t('Next')}
            l={next.slice(0, 12)}
            wait={a.wait}
            empty={t('Nothing is waiting')}
            cols={['key', 'summary', 'priority', 'due']}
          />
          <Part
            title={t('Finished lately')}
            l={b.items}
            wait={b.wait}
            empty={t('Nothing in the last 30 days')}
            cols={['key', 'summary', 'status']}
          />
        </div>
        <div class="stackwide">
          <Recent userId={u.id} limit={40} n={10} title={t('Lately')} />
        </div>
      </div>
    </div>
  );
}
