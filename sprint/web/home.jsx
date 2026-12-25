// For you: what waits for this person, and the way back to what they were doing.
import { useState } from 'preact/hooks';
import {
  S,
  ago,
  fmtDay,
  fmtWeekday,
  isDone,
  mayAdd,
  openItem,
  plural,
  setPref,
  t,
  today,
  use,
  useGet,
  useLocal,
  user,
  num,
} from './lib.js';
import { Bones, Btn, Empty, Icon, Note, Oops } from './ui.jsx';
import { Due, Line, Square, lateItem } from './bits.jsx';
import { create } from './create.jsx';
import { addDays } from '../shared/dates.js';
import { firstName } from '../shared/names.js';

/** Nothing is here yet: the ways to begin. */
function Start() {
  const ways = [
    [
      'folder-plus',
      t('Start a project'),
      t('Pick a way of working that is ready: Scrum, Kanban, bugs, release approvals, requests or simple tasks.'),
      '#/new',
    ],
    ...(S.admin
      ? [
          [
            'file-up',
            t('Bring your work from Jira'),
            t('Drop in the CSV file that Jira exports. Comments, sprints, links and subtasks come along.'),
            '#/admin/import',
          ],
          [
            'user-round-plus',
            t('Invite the team'),
            S.settings.digitell
              ? t('Everyone with a DigiTell account can come in already. Add someone first only to choose their role.')
              : t('Add people by email, and each one gets a link to come in.'),
            '#/admin/people',
          ],
          [
            'git-branch',
            t('Connect GitHub'),
            t('Branches, pull requests and deployments show up on the items they belong to.'),
            '#/admin/repos',
          ],
        ]
      : []),
  ];
  return (
    <section class="start">
      <h2>{t('Start here')}</h2>
      {ways.map(([icon, title, about, to]) => (
        <a key={to} href={to}>
          <Icon n={icon} s={20} />
          <span>
            <b>{title}</b>
            <small>{about}</small>
          </span>
          <Icon n="chevron-right" s={18} />
        </a>
      ))}
    </section>
  );
}

export function Home() {
  const [d, err, load] = useGet('/home', [use(() => S.me.unread)]),
    [tab, setTab] = useLocal('home', 'assigned'),
    [hid, setHid] = useState(false),
    w = S.settings.welcome,
    mark = w && `${w.title}|${w.body}`.slice(0, 160),
    seen = use(() => S.me.prefs.welcome === mark),
    empty = use(() => S.me.role !== 'guest' && ![...S.projects.values()].some((p) => !p.archivedAt));
  if (err)
    return (
      <div class="page">
        <Oops e={err} again={load} />
      </div>
    );
  const first = firstName(S.me.name),
    hour = new Date().getHours(),
    hello = hour < 12 ? t('Good morning, {name}', { name: first }) : t('Good evening, {name}', { name: first });
  const mine = (d?.assigned || []).filter((i) => !isDone(S.items.get(i.id) || i));
  const wk = addDays(today(), 7);
  const groups = [
    [t('Late'), mine.filter(lateItem)],
    [t('This week'), mine.filter((i) => i.due && i.due >= today() && i.due <= wk)],
    [t('Being worked on'), mine.filter((i) => S.idx.statuses.get(i.statusId)?.cat === 'prog' && !(i.due && i.due <= wk))],
    [t('Next'), mine.filter((i) => S.idx.statuses.get(i.statusId)?.cat !== 'prog' && !(i.due && i.due <= wk))],
  ].filter(([, l]) => l.length);
  const tabs = [
      ['assigned', t('Assigned to me'), mine.length],
      ['worked', t('Worked on')],
      ['viewed', t('Viewed')],
      ['starred', t('Starred')],
    ],
    ps = (d?.projects.length ? d.projects.map((i) => S.projects.get(i)) : [...S.projects.values()].slice(0, 4))
      .filter((p) => p && !p.archivedAt)
      .slice(0, 5);
  return (
    <div class="page home">
      <header class="phead">
        <div>
          <h1>{hello}</h1>
          <p>
            {fmtWeekday(today(), 'long')} {fmtDay(today())}
          </p>
        </div>
      </header>
      {w?.title && !seen && !hid && (
        <Note
          end={
            <button
              type="button"
              class="link"
              onClick={() => {
                setHid(true);
                setPref('welcome', mark);
              }}
            >
              {t('Hide')}
            </button>
          }
        >
          <b dir="auto">{w.title}</b>
          <p dir="auto">{w.body}</p>
        </Note>
      )}
      {empty ? (
        <Start />
      ) : !d ? (
        <Bones n={8} h={30} />
      ) : (
        <>
          <div class="homeps">
            {ps.map((p) => (
              <a key={p.id} class="hp" href={`#/p/${p.key}`}>
                <Square p={p} s={34} />
                <div>
                  <b class="cut">{p.name}</b>
                  <small>
                    {mine.some((i) => i.projectId === p.id)
                      ? plural(mine.filter((i) => i.projectId === p.id).length, 'item for you', 'items for you')
                      : t('Nothing for you now')}
                  </small>
                </div>
              </a>
            ))}
            <a class="hp all" href="#/projects">
              <Icon n="layout-grid" s={18} />
              <b>{t('All projects')}</b>
            </a>
          </div>
          {d.approvals.length > 0 && (
            <section class="panel tight">
              <header>
                <Icon n="stamp" s={18} />
                <h2>{t('Waiting for your approval')}</h2>
              </header>
              {d.approvals.map((i) => (
                <Line key={i.id} i={i} project />
              ))}
            </section>
          )}
          {d.rounds.length > 0 && (
            <section class="panel tight">
              <header>
                <Icon n="flask-conical" s={18} />
                <h2>{t('Tests waiting for you')}</h2>
              </header>
              {d.rounds.map((r) => {
                const p = S.projects.get(r.projectId);
                return (
                  p && (
                    <a class="line" key={r.id} href={`#/p/${p.key}/tests/rounds/${r.id}`}>
                      <Icon n="play" s={16} />
                      <span class="cut sum" dir="auto">
                        {r.name}
                      </span>
                      <span class="mut cut nowrap">{p.name}</span>
                      <span class="pill info">{t('{n} for you', { n: num(r.left) })}</span>
                    </a>
                  )
                );
              })}
            </section>
          )}
          <div class="homecols">
            <section>
              <nav class="tabs small">
                {tabs.map(([id, l, n]) => (
                  <button type="button" key={id} class={id === tab ? 'on' : ''} onClick={() => setTab(id)}>
                    {l}
                    {n > 0 && <em>{n}</em>}
                  </button>
                ))}
              </nav>
              {tab === 'assigned' ? (
                groups.length ? (
                  groups.map(([h, l]) => (
                    <div class="hgroup" key={h}>
                      <h3>
                        {h}
                        <small>{l.length}</small>
                      </h3>
                      {l.map((i) => (
                        <Line key={i.id} i={i} project face={false} end={<Due i={i} />} />
                      ))}
                    </div>
                  ))
                ) : mayAdd() ? (
                  <Empty
                    icon="party-popper"
                    title={t('Nothing is waiting for you')}
                    text={t('Pick something from a board, or write down what you are about to do.')}
                  >
                    <Btn icon="plus" onClick={() => create({ assigneeId: S.me.id })}>
                      {t('Create an item')}
                    </Btn>
                  </Empty>
                ) : (
                  <Empty
                    icon="party-popper"
                    title={t('Nothing is waiting for you')}
                    text={t('What is given to you, or asks for your answer, shows here.')}
                  />
                )
              ) : d[tab].length ? (
                <div class="hgroup">
                  {d[tab].map((i) => (
                    <Line key={i.id} i={i} project end={i.at && <small class="mut nowrap">{ago(i.at)}</small>} />
                  ))}
                </div>
              ) : (
                <Empty small icon="clock" title={t('Nothing here yet')} />
              )}
            </section>
            {d.mentions.length > 0 && (
              <aside>
                <h3>{t('You were mentioned')}</h3>
                {d.mentions.slice(0, 6).map((n) => (
                  <button type="button" class="mrow" key={n.id} onClick={() => n.key && openItem(n.key)}>
                    <b>{user(n.actorId)?.name}</b> <small>{ago(n.at)}</small>
                    <q dir="auto">{n.data.text || n.summary}</q>
                    <span class="key">{n.key}</span>
                  </button>
                ))}
              </aside>
            )}
          </div>
        </>
      )}
    </div>
  );
}
